import { Budget, SLOW_OPERATION, STEPS_OF_FAILURE } from '../base/budget';
import { limitFailure, limitsOf } from '../base/limits';
import { failureOf, invalidInput } from '../base/failure';
import { isPlainObject, keysOf, type PlainObject } from '../base/plain-data';
import type { ErrorReason, Problem } from '../base/reasons';
import type { PathStep } from '../syntax/ast';
import type { ValueKind } from '../values/kinds';
import { pathText } from '../syntax/print';
import { failedRead } from '../evaluation/value-source';
import { sortedKeysOf } from '../evaluation/walk';
import { ValuesAround, type ValuesOptions } from '../context/json-values';
import { Surroundings } from '../context/surroundings';
import type { EvaluationError } from '../formula/outcome';
import { formulasIn, type Loop, type PlacedFormula, type Plan } from './plan';

export interface RowFailure extends Problem<ErrorReason> {
  /**
   * The field that could not be computed, such as `items[0].total`; absent when the whole row
   * could not be.
   */
  readonly place?: string;
  /** The same as the names, indexes and keys on the way from the row: `['items', 0, 'total']`. */
  readonly pointer?: readonly (string | number)[];
}

export interface RowOutcome {
  /**
   * A new row with every computed value in it, null for one that failed. Null when the whole row
   * could not be computed: it is no plain object, or over a limit.
   */
  readonly row: Record<string, unknown> | null;
  /** In the order of computing. */
  readonly failures: readonly RowFailure[];
}

export function evaluateRow(
  plan: Plan,
  row: unknown,
  options?: ValuesOptions,
): RowOutcome {
  try {
    if (!isPlainObject(row)) {
      throw invalidInput('The row must be a plain object');
    }
    const budget = new Budget(limitsOf(options), 'rowWork');
    return new RowEvaluation(row, budget, options).evaluate(plan);
  } catch (thrown) {
    return { row: null, failures: [failureOf(thrown).describe('')] };
  }
}

type Container = Record<string | number, unknown>;

/** A place in the row: what it is in, and under which name, index or key. */
interface Slot {
  readonly steps: readonly KnownStep[];
  readonly container: Container;
  readonly key: string | number;
}

type KnownStep =
  | Extract<PathStep, { kind: 'field' }>
  | { readonly kind: 'entry'; readonly at: number | string };

class RowEvaluation {
  private readonly root: Slot;
  /** Everything on the way to a computed value is copied, once. */
  private readonly copies = new Set<unknown>();
  private computed = 0;
  private readonly failed: Slot[] = [];
  private readonly failures: RowFailure[] = [];

  constructor(
    row: PlainObject,
    private readonly budget: Budget,
    private readonly options: ValuesOptions | undefined,
  ) {
    this.root = { steps: [], container: { row }, key: 'row' };
  }

  evaluate(plan: Plan): RowOutcome {
    const row = this.open(this.root, 'object') as Container;
    this.follow(plan, this.root);
    for (const { container, key } of this.failed) {
      container[key] = null;
    }
    return { row, failures: this.failures };
  }

  private follow(plan: Plan, from: Slot): void {
    for (const step of plan) {
      if ('body' in step) {
        this.goRound(step, from);
      } else {
        for (const slot of this.slotsAt(step, from, step.containers.length)) {
          this.compute(step, slot);
        }
      }
    }
  }

  private goRound({ depth, isBackward, body }: Loop, from: Slot): void {
    const [first] = formulasIn(body) as [PlacedFormula];
    for (const list of this.slotsAt(first, from, depth)) {
      for (const item of this.slotsIn(first, list, isBackward)) {
        this.follow(body, item);
      }
    }
  }

  /** Every place there is in the row for the first steps of the place of a formula. */
  private *slotsAt(
    formula: PlacedFormula,
    from: Slot,
    depth: number,
  ): Generator<Slot> {
    if (from.steps.length === depth) {
      yield from;
      return;
    }
    for (const slot of this.slotsIn(formula, from)) {
      yield* this.slotsAt(formula, slot, depth);
    }
  }

  private *slotsIn(
    { around, containers }: PlacedFormula,
    slot: Slot,
    isBackward = false,
  ): Generator<Slot> {
    const depth = slot.steps.length;
    const container = this.open(slot, containers[depth]);
    const step = around.field[depth];
    if (!container || !step) {
      return;
    }
    if (step.kind === 'field') {
      yield this.slotOf(slot, container, step);
      return;
    }
    const keys = Array.isArray(container)
      ? indexesOf(container, isBackward)
      : sortedKeysOf(container, this.budget);
    for (const at of keys) {
      yield this.slotOf(slot, container, { kind: 'entry', at });
    }
  }

  private slotOf(around: Slot, container: Container, step: KnownStep): Slot {
    this.budget.spend(SLOW_OPERATION + around.steps.length);
    const steps = [...around.steps, step];
    return { steps, container, key: keyOf(step) };
  }

  /** What is there, as a copy to write to, when it is of the declared kind. */
  private open(
    { container, key }: Slot,
    kind: ValueKind | undefined,
  ): Container | undefined {
    const value = Object.hasOwn(container, key) ? container[key] : undefined;
    const isFit = kind === 'list' ? Array.isArray(value) : isPlainObject(value);
    if (!isFit || this.copies.has(value)) {
      return isFit ? (value as Container) : undefined;
    }
    const copy = this.copyOf(value as PlainObject | unknown[]);
    this.copies.add(copy);
    container[key] = copy;
    return copy;
  }

  private copyOf(value: PlainObject | unknown[]): Container {
    if (Array.isArray(value)) {
      this.budget.spend(value.length);
      return value.slice() as unknown as Container;
    }
    keysOf(value, (steps) => this.budget.spend(steps));
    return { ...value };
  }

  private compute({ compute, exits }: PlacedFormula, slot: Slot): void {
    const { limits } = this.budget;
    if (this.computed === limits.rowValues) {
      throw limitFailure('rowValues', limits);
    }
    this.computed++;
    const around = new Surroundings(slot.steps);
    const { row } = this.root.container;
    const values = new ValuesAround(row, () => around, this.options);
    const budget = this.budget.forFormula();
    const outcome = compute(values, budget);
    this.budget.spend(budget.spent + SLOW_OPERATION);
    if (outcome.ok) {
      slot.container[slot.key] = outcome.value;
    } else {
      const exit = outcome.reason === 'upstream' && exits.get(outcome.offset);
      this.fail(slot, outcome, exit ? exit(around) : undefined);
    }
  }

  /**
   * Whoever reads the value fails too, with the cause where it all began. `through` is where the
   * formula left the row, when it did.
   */
  private fail(slot: Slot, error: EvaluationError, through?: string): void {
    const { steps, container, key } = slot;
    const place = pathText(steps);
    this.budget.spend(STEPS_OF_FAILURE);
    this.budget.spendOnCharacters(place.length + (through?.length ?? 0));
    const { reason, message, offset, cause: told } = error;
    const cause =
      through === undefined
        ? told
        : { through, ...(told !== undefined && { cause: told }) };
    const isPassedOn = cause !== undefined;
    container[key] = failedRead(isPassedOn ? cause : { place, reason });
    this.failed.push(slot);
    this.failures.push({
      place,
      pointer: steps.map(keyOf),
      reason,
      message,
      offset,
      ...(isPassedOn && { cause }),
    });
  }
}

// eslint-disable-next-line sonarjs/function-return-type -- a key is a number or a text
function keyOf(step: KnownStep): string | number {
  return step.kind === 'field' ? step.name : step.at;
}

function* indexesOf(
  { length }: readonly unknown[],
  isBackward: boolean,
): Generator<number> {
  for (let index = 0; index < length; index++) {
    yield isBackward ? length - 1 - index : index;
  }
}

import { Budget } from '../base/budget';
import { Failure, invalidInput } from '../base/failure';
import {
  limitFailure,
  limitsOf,
  type FormulaLimits,
  type LimitOptions,
} from '../base/limits';
import { MESSAGES, type Problem, type ProblemReason } from '../base/reasons';
import { shorten } from '../base/visible';
import type { Origin } from '../syntax/ast';
import { pathText } from '../syntax/print';
import type { ValueKind } from '../values/kinds';
import { SCALAR } from '../language/parameters';
import type { TypeSource } from '../check/type-source';
import { typeAt } from '../context/field-types';
import type { ValuesOptions } from '../context/json-values';
import { exitsOf, type Read } from '../context/reads';
import { parsePath, Surroundings, type Steps } from '../context/surroundings';
import { compileWithin, type Formula } from '../formula/compile';
import { MOST_PROBLEMS, refusalOf, type OrRefusal } from '../formula/outcome';
import { evaluateRow, type RowOutcome } from './evaluate';
import {
  formulasIn,
  Planner,
  type ComputedRead,
  type PlacedFormula,
  type Plan,
} from './plan';

export interface PlacedProblem extends Problem<ProblemReason> {
  /** The field the formula is of; absent when the whole call is refused. */
  readonly place?: string;
}

/** The formulas of a row, ready to be computed over any number of rows. */
export interface RowDocument {
  /** The places of the formulas, each after those it reads. */
  readonly order: readonly string[];
  /** What each formula reads, by its place. */
  readonly reads: ReadonlyMap<string, readonly Read[]>;
  /** What each formula gives, by its place: a kind that fits the field, and whether it may be null. */
  readonly results: ReadonlyMap<string, Pick<Formula, 'kind' | 'nullable'>>;
  /** Computes them all. The row given is not changed: the outcome has a new one. */
  readonly evaluate: (
    row: Readonly<Record<string, unknown>>,
    options?: ValuesOptions,
  ) => RowOutcome;
}

export type RowCompileOutcome =
  | { readonly ok: true; readonly document: RowDocument }
  /** By place, then those that wait for one another; no more than the first hundred. */
  | { readonly ok: false; readonly problems: readonly PlacedProblem[] };

type TypesAt = (place: string) => TypeSource;

/**
 * Reads and checks all the formulas of a row, and finds the order to compute them in.
 * `sources` has the text of each by its place, such as `items[*].total`; `typesAt` gives the
 * types of the fields for a formula at a place, the computed fields too.
 */
export function compileRow(
  sources: ReadonlyMap<string, string>,
  typesAt: (place: string) => TypeSource,
  options?: LimitOptions,
): RowCompileOutcome {
  try {
    const budget = new Budget(limitsOf(options), 'rowWork');
    return new RowCompiler(typesAt, budget).compile(sources);
  } catch (thrown) {
    return refusalOf('', [thrown]);
  }
}

/** A step of a check, with the reading of its text, takes as long as so many of an evaluation. */
const STEP_OF_CHECK = 30;

class RowCompiler {
  private readonly placed = new Map<string, PlacedFormula>();
  private readonly problems: PlacedProblem[] = [];

  constructor(
    private readonly typesAt: TypesAt,
    private readonly budget: Budget,
  ) {}

  compile(sources: ReadonlyMap<string, string>): RowCompileOutcome {
    for (const [place, source] of inOrder(sources, this.budget.limits)) {
      if (this.problems.length < MOST_PROBLEMS) {
        this.take(place, source);
      }
    }
    const plan = this.planned();
    if (this.problems.length > 0) {
      return { ok: false, problems: this.problems.slice(0, MOST_PROBLEMS) };
    }
    const planned = formulasIn(plan);
    const document: RowDocument = {
      order: Object.freeze(planned.map(({ place }) => place)),
      reads: new Map(
        planned.map(({ place, formula }) => [place, formula.reads]),
      ),
      results: new Map(
        planned.map(({ place, formula: { kind, nullable } }) => [
          place,
          { kind, nullable },
        ]),
      ),
      evaluate: (row, options) => evaluateRow(plan, row, options),
    };
    return { ok: true, document: Object.freeze(document) };
  }

  private take(given: string, source: string): void {
    const budget = new Budget(this.budget.limits);
    const outcome = this.compileAt(given, source, budget);
    this.budget.spend(budget.spent * STEP_OF_CHECK);
    if (outcome.ok) {
      this.placed.set(outcome.placed.place, outcome.placed);
    } else {
      this.refuse(given, outcome.problems);
    }
  }

  private compileAt(
    given: string,
    source: string,
    budget: Budget,
  ): OrRefusal<{ readonly placed: PlacedFormula }> {
    try {
      const steps = placeInSchema(given, budget.limits);
      const place = pathText(steps);
      if (this.placed.has(place)) {
        throw invalidInput('There is another formula for the same place');
      }
      const declared = this.typesAt(place);
      const { kind, containers } = declaredAt(steps, declared);
      const types: TypeSource = {
        field: place,
        typeOf: (origin, facts) => {
          const type = declared.typeOf(origin, facts);
          const isNowhere =
            origin.kind === 'referrers' && type?.outside === undefined;
          return isNowhere ? undefined : type;
        },
      };
      const outcome = compileWithin(source, types, budget, kind);
      if (!outcome.ok) {
        return outcome;
      }
      const { formula, compute, crossings } = outcome;
      const exits = exitsOf(crossings);
      const around = new Surroundings(steps);
      const placed = { place, around, containers, formula, compute, exits };
      return { ok: true, placed };
    } catch (thrown) {
      return refusalOf(source, [thrown]);
    }
  }

  private planned(): Plan {
    const planner = new Planner(this.budget);
    const formulas = [...this.placed.values()];
    const reads = formulas.flatMap((reader) => this.computedReadsOf(reader));
    const plan = planner.planOf(formulas, reads);
    planner.circles.forEach((circle) => this.refuseCircle(circle));
    return plan;
  }

  private computedReadsOf(from: PlacedFormula): ComputedRead[] {
    return from.formula.reads.flatMap(({ place = '', origin, start, end }) => {
      this.budget.spend(1);
      this.budget.spendOnCharacters(place.length);
      const to = this.placed.get(place);
      const sharing = sharingOf(from, origin);
      return to ? [{ from, to, start, end, ...sharing }] : [];
    });
  }

  private refuseCircle(circle: readonly ComputedRead[]): void {
    const places = circle.map(({ from }) => from.place);
    const way = shorten([...places, places[0]].join(' -> '), LONGEST_WAY);
    const message =
      circle.length > 1
        ? `The fields depend on one another, ${way}`
        : MESSAGES.cycle;
    for (const { from, start, end } of circle) {
      const failure = new Failure('cycle', message, { span: { start, end } });
      const { source } = from.formula.tree;
      this.refuse(from.place, refusalOf(source, [failure]).problems);
    }
  }

  private refuse(
    place: string,
    problems: readonly Problem<ProblemReason>[],
  ): void {
    this.problems.push(...problems.map((problem) => ({ place, ...problem })));
  }
}

const LONGEST_WAY = 500;

/** By place, so that nothing depends on the order the formulas are given in. */
function inOrder(
  sources: ReadonlyMap<string, string>,
  limits: FormulaLimits,
): [place: string, source: string][] {
  if (typeof sources?.entries !== 'function') {
    throw invalidInput('The formulas must be a map from places to texts');
  }
  const given: [string, string][] = [];
  let characters = 0;
  for (const entry of sources.entries()) {
    if (given.length === limits.rowFormulas) {
      throw limitFailure('rowFormulas', limits);
    }
    characters += lengthOf(entry[0]) + lengthOf(entry[1]);
    if (characters > limits.rowSourceLength) {
      throw limitFailure('rowSourceLength', limits);
    }
    given.push(entry);
  }
  return given.sort(([one], [other]) => (one < other ? -1 : 1));
}

/** Nothing is known yet of what is given: it may be no text. */
function lengthOf(text: unknown): number {
  return typeof text === 'string' ? text.length : 0;
}

function placeInSchema(given: string, limits: FormulaLimits): Steps {
  const steps = parsePath(given, limits);
  if (steps.some(({ kind }) => kind === 'entry')) {
    throw invalidInput(
      'The place of a formula must have `[*]` for every item: `items[*].total`',
    );
  }
  return steps;
}

/** The kind a computed field is declared of, and those of everything it is in. */
function declaredAt(steps: Steps, types: TypeSource) {
  const containers: (ValueKind | undefined)[] = [];
  let type = types.typeOf({ kind: 'row' }, new Set());
  for (const step of steps) {
    containers.push(type?.kind);
    type = type && typeAt(type, [step]);
    if (type?.outside !== undefined) {
      throw invalidInput('The field is not in this row');
    }
  }
  const kind = SCALAR.kinds.find((each) => each === type?.kind);
  if (!kind) {
    throw invalidInput(`The types must declare the field as ${SCALAR.name}`);
  }
  return { kind, containers };
}

/** How far a read stays in the same items as its reader, and where it goes then. */
function sharingOf(
  { around }: PlacedFormula,
  origin: Origin,
): Pick<ComputedRead, 'shared' | 'shift'> {
  const { containers } = around;
  if (origin.kind === 'neighbour') {
    const shared = containers.length - 1 - origin.outer;
    return { shared, shift: origin.offset };
  }
  const start = around.pathTo(origin)?.length ?? 0;
  const shared = containers.filter((index) => index < start).length;
  return { shared, shift: undefined };
}

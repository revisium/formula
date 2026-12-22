import { SLOW_OPERATION, type Budget } from '../base/budget';
import { invalidInput, type Fragment } from '../base/failure';
import type { Origin } from '../syntax/ast';
import { FailedRead, type ValueSource } from './value-source';

/** One evaluation of one formula. */
export class Evaluation {
  /** Where the innermost walk stands: an item, and its key in a dictionary. */
  item: unknown = null;
  key: string | null = null;
  /** What is being computed: a failure is reported there. */
  place: Fragment | undefined;
  /** The value so far of a chain such as `a + b + c`. */
  carried: unknown = null;
  private readonly known = new Map<Evaluator, unknown>();
  private readonly starts = new Map<string, unknown>();

  constructor(
    readonly values: ValueSource,
    readonly budget: Budget,
  ) {}

  enter(place: Fragment, steps: number): void {
    this.place = place;
    this.budget.spend(steps);
  }

  /** What reads of one origin start from; the text of the origin tells it from others. */
  startOf(origin: Origin, text: string, via?: unknown): unknown {
    let start = this.starts.get(text);
    if (start === undefined && !this.starts.has(text)) {
      start = this.outside(
        via,
        this.values.read(origin, (steps) => this.spendOfHost(steps)),
      );
      this.starts.set(text, start);
    }
    return start;
  }

  /** What the host has for a mark. What has no mark, or no host to ask, stays as it is. */
  outside(via: unknown, value: unknown): unknown {
    const isAsked = via !== undefined && !(value instanceof FailedRead);
    if (!isAsked || !this.values.outside) {
      return value;
    }
    this.budget.spend(SLOW_OPERATION);
    const given = this.values.outside(via, value, (steps) =>
      this.spendOfHost(steps),
    );
    if (given === undefined) {
      throw invalidInput('The host gave no answer for what is outside the row');
    }
    return given;
  }

  /** Charging what is no number, or less than nothing, would lift the limit. */
  private spendOfHost(steps: unknown): void {
    if (!(typeof steps === 'number' && steps >= 0)) {
      throw invalidInput('The work of a read must be a number of steps');
    }
    this.budget.spend(steps);
  }

  /** What does not depend on the item is computed once for all the items. */
  once(evaluate: Evaluator): unknown {
    if (!this.known.has(evaluate)) {
      this.known.set(evaluate, evaluate(this));
    }
    return this.known.get(evaluate);
  }
}

export type Evaluator = (evaluation: Evaluation) => unknown;

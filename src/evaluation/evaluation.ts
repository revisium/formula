import type { Budget } from '../base/budget';
import type { Fragment } from '../base/failure';
import type { Origin } from '../syntax/ast';
import type { ValueSource } from './value-source';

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
  startOf(origin: Origin, text: string): unknown {
    let start = this.starts.get(text);
    if (start === undefined && !this.starts.has(text)) {
      start = this.values.read(origin, (steps) => this.budget.spend(steps));
      this.starts.set(text, start);
    }
    return start;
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

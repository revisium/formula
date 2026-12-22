import type { Origin } from '../syntax/ast';
import type { Place } from '../syntax/failure';
import { Budget, type FormulaLimits } from '../syntax/limits';
import { compareTexts } from '../values/characters';
import type { ValueSource } from '../values/types';
import { keysOf, readField, readItem, type PlainObject } from './data';

/** One evaluation of one formula. */
export class Evaluation extends Budget {
  /** Where the innermost walk stands: an item, and its key in a dictionary. */
  item: unknown = null;
  key: string | null = null;
  /** What is being computed: a failure is reported there. */
  place: Place | undefined;
  /** The value so far of a chain such as `a + b + c`. */
  carried: unknown = null;
  private readonly known = new Map<Evaluator, unknown>();
  private readonly starts = new Map<string, unknown>();

  constructor(
    readonly values: ValueSource,
    limits: FormulaLimits,
  ) {
    super(limits);
  }

  enter(place: Place, steps: number): void {
    this.place = place;
    this.spend(steps);
  }

  /** What reads of one origin start from; the text of the origin tells it from others. */
  startOf(origin: Origin, text: string): unknown {
    let start = this.starts.get(text);
    if (start === undefined && !this.starts.has(text)) {
      start = this.values.read(origin, (steps) => this.spend(steps));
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

/** The way through every item of a list or a dictionary, and of those they are in. */
export interface Walk {
  /** As it is written: equal for two reads of the same list. */
  readonly text: string;
  readonly depth: number;
  /** Puts the evaluation at each item in turn. */
  readonly each: (evaluation: Evaluation, visit: () => void) => void;
}

export function walkInto(
  text: string,
  containerOf: Evaluator,
  outer: Walk | undefined,
): Walk {
  const walkHere: Walk['each'] = (evaluation, visit) => {
    const container = containerOf(evaluation);
    if (Array.isArray(container)) {
      walkList(evaluation, container, visit);
    } else if (container !== null) {
      walkDictionary(evaluation, container as PlainObject, visit);
    }
  };
  return {
    text,
    depth: (outer?.depth ?? 0) + 1,
    each: outer
      ? (evaluation, visit) => {
          outer.each(evaluation, () => walkHere(evaluation, visit));
        }
      : walkHere,
  };
}

function walkList(
  evaluation: Evaluation,
  list: readonly unknown[],
  visit: () => void,
): void {
  for (let index = 0; index < list.length; index++) {
    evaluation.spend(1);
    evaluation.item = readItem(list, index);
    visit();
  }
}

/** In the order of the keys: no database keeps the order of the data. */
function walkDictionary(
  evaluation: Evaluation,
  dictionary: PlainObject,
  visit: () => void,
): void {
  const keys = keysOf(dictionary, (steps) => evaluation.spend(steps));
  keys.sort((one, other) => {
    evaluation.spend(1);
    return compareTexts(evaluation, one, other);
  });
  for (const key of keys) {
    evaluation.item = readField(dictionary, key);
    evaluation.key = key;
    visit();
  }
}

/** The values an expression has along a walk, but for null; the walk around it goes on after. */
export function itemsAlong(walk: Walk, evaluate: Evaluator): Evaluator {
  return (evaluation) => {
    const { item, key } = evaluation;
    const values: unknown[] = [];
    walk.each(evaluation, () => {
      const value = evaluate(evaluation);
      if (value !== null) {
        values.push(value);
      }
    });
    evaluation.item = item;
    evaluation.key = key;
    return values;
  };
}

import {
  keysOf,
  readField,
  readItem,
  type PlainObject,
} from '../base/plain-data';
import { compareTexts } from '../values/characters';
import type { Evaluation, Evaluator } from './evaluation';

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
    evaluation.budget.spend(1);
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
  const keys = keysOf(dictionary, (steps) => evaluation.budget.spend(steps));
  keys.sort((one, other) => {
    evaluation.budget.spend(1);
    return compareTexts(evaluation.budget, one, other);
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

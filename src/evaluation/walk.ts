import { STEPS_OF_FAILURE, type Budget } from '../base/budget';
import { failureOf, type Failure } from '../base/failure';
import {
  keysOf,
  readField,
  readItem,
  type PlainObject,
} from '../base/plain-data';
import { compareTexts } from '../values/characters';
import type { Evaluation, Evaluator } from './evaluation';

/** Computes something at an item, and tells whether nothing more is wanted after it. */
type Visit = () => boolean;

/** The way through every item of a list or a dictionary, and of those they are in. */
export interface Walk {
  /** As it is written: equal for two reads of the same list. */
  readonly text: string;
  readonly depth: number;
  /** Puts the evaluation at each item in turn, and tells whether a visit ended it. */
  readonly each: (evaluation: Evaluation, visit: Visit) => boolean;
}

export function walkInto(
  text: string,
  containerOf: Evaluator,
  outer: Walk | undefined,
): Walk {
  const walkHere: Walk['each'] = (evaluation, visit) => {
    const container = containerOf(evaluation);
    const walkThrough = (visitItem: Visit): boolean =>
      Array.isArray(container)
        ? walkList(evaluation, container, visitItem)
        : container !== null &&
          walkDictionary(evaluation, container as PlainObject, visitItem);
    return evaluation.values.outside
      ? askingForAll(evaluation, walkThrough, visit)
      : walkThrough(visit);
  };
  return {
    text,
    depth: (outer?.depth ?? 0) + 1,
    each: outer
      ? (evaluation, visit) =>
          outer.each(evaluation, () => walkHere(evaluation, visit))
      : walkHere,
  };
}

/**
 * What the host has not got does not end a walk, or it would be told of one item at a time. The
 * walk fails after it, with the first failure.
 */
function askingForAll(
  evaluation: Evaluation,
  walkThrough: (visit: Visit) => boolean,
  visit: Visit,
): boolean {
  let first: Failure | undefined;
  const visitOrNote: Visit = () => {
    try {
      return visit();
    } catch (thrown) {
      const failure = failureOf(thrown);
      if (failure.reason !== 'upstream') {
        throw failure;
      }
      failure.locate(evaluation.place);
      first ??= failure;
      evaluation.budget.spend(STEPS_OF_FAILURE);
      return false;
    }
  };
  let isEnded = false;
  try {
    isEnded = walkThrough(visitOrNote);
  } catch (thrown) {
    throw first ?? thrown;
  }
  if (first) {
    throw first;
  }
  return isEnded;
}

function walkList(
  evaluation: Evaluation,
  list: readonly unknown[],
  visit: Visit,
): boolean {
  for (let index = 0; index < list.length; index++) {
    evaluation.budget.spend(1);
    evaluation.item = readItem(list, index);
    if (visit()) {
      return true;
    }
  }
  return false;
}

/** In the order of the keys: no database keeps the order of the data. */
export function sortedKeysOf(dictionary: PlainObject, budget: Budget) {
  const keys = keysOf(dictionary, (steps) => budget.spend(steps));
  return keys.sort((one, other) => {
    budget.spend(1);
    return compareTexts(budget, one, other);
  });
}

function walkDictionary(
  evaluation: Evaluation,
  dictionary: PlainObject,
  visit: Visit,
): boolean {
  return sortedKeysOf(dictionary, evaluation.budget).some((key) => {
    evaluation.item = readField(dictionary, key);
    evaluation.key = key;
    return visit();
  });
}

/** Gives the values up to the last one that is wanted, or all of them. */
export type Items = (
  evaluation: Evaluation,
  isLast?: (value: unknown) => boolean,
) => unknown[];

const never = () => false;

/** The values an expression has along a walk, but for null; the walk around it goes on after. */
export function itemsAlong(walk: Walk, evaluate: Evaluator): Items {
  return (evaluation, isLast = never) => {
    const { item, key } = evaluation;
    const values: unknown[] = [];
    walk.each(evaluation, () => {
      const value = evaluate(evaluation);
      if (value === null) {
        return false;
      }
      values.push(value);
      return isLast(value);
    });
    evaluation.item = item;
    evaluation.key = key;
    return values;
  };
}

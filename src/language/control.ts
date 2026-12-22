import { isEqual } from '../values/comparison';
import type { Evaluator } from '../evaluation/evaluation';
import type { Items } from '../evaluation/walk';
import type { Build } from './form';

/** Stops at the first argument that decides; a null leaves the result open. */
function decidedBy(decisive: boolean): Build {
  return (args) => (evaluation) => {
    evaluation.budget.spend(args.length);
    let hasNull = false;
    for (const valueOf of args) {
      const value = valueOf(evaluation);
      if (value === decisive) {
        return decisive;
      }
      hasNull ||= value === null;
    }
    return hasNull ? null : !decisive;
  };
}

export const conjunction = decidedBy(false);
export const disjunction = decidedBy(true);

/** Of conditions and values in turn, with the last value for when no condition is true. */
export const choose: Build = (args) => (evaluation) => {
  const last = args.length - 1;
  for (let index = 0; index < last; index += 2) {
    evaluation.budget.spend(1);
    const isChosen = args[index]?.(evaluation);
    if (isChosen !== false) {
      return isChosen === null ? null : args[index + 1]?.(evaluation);
    }
  }
  return args[last]?.(evaluation);
};

export const firstPresent: Build = (args) => (evaluation) => {
  for (const valueOf of args) {
    evaluation.budget.spend(1);
    const value = valueOf(evaluation);
    if (value !== null) {
      return value;
    }
  }
  return null;
};

export const isNull: Build =
  ([valueOf]) =>
  (evaluation) => {
    evaluation.budget.spend(1);
    return (valueOf as Evaluator)(evaluation) === null;
  };

export const keyOfItem: Build = () => (evaluation) => evaluation.key;

/** Stops at the first item that is equal, so the value is computed before the items. */
export const includesValue: Build =
  ([itemsOf, valueOf], _finish, place) =>
  (evaluation) => {
    const { budget } = evaluation;
    const value = (valueOf as Evaluator)(evaluation);
    let isFound = false;
    (itemsOf as Items)(evaluation, (item) => {
      evaluation.place = place;
      isFound = value !== null && isEqual(budget, item, value);
      return isFound;
    });
    evaluation.enter(place, 3);
    return value === null ? null : isFound;
  };

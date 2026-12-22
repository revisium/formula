import type { Budget } from '../base/budget';
import { compareTexts } from './characters';

export function isEqual(budget: Budget, one: unknown, other: unknown): boolean {
  if (typeof one === 'string') {
    budget.spendOnText(one.length);
  }
  return one === other;
}

/** Negative when the first value comes first. */
export function compare(
  budget: Budget,
  one: number | string,
  other: number | string,
): number {
  return typeof one === 'string'
    ? compareTexts(budget, one, other as string)
    : one - (other as number);
}

import { limitFailure, type Budget } from './limits';

const FIRST_HALF = 0xd800 >> 10;
const SECOND_HALF = 0xdc00 >> 10;

/** An unpaired half counts as a character of its own, as iterating the text would tell. */
function isPairAt(text: string, index: number): boolean {
  return (
    text.charCodeAt(index) >> 10 === FIRST_HALF &&
    text.charCodeAt(index + 1) >> 10 === SECOND_HALF
  );
}

export function countCharacters(budget: Budget, text: string): number {
  budget.spendOnCharacters(text.length);
  let count = 0;
  let index = 0;
  while (index < text.length) {
    index += isPairAt(text, index) ? 2 : 1;
    count++;
  }
  return count;
}

export function firstCharacters(
  budget: Budget,
  text: string,
  count: number,
): string {
  if (count >= text.length) {
    return text;
  }
  budget.spendOnCharacters(count);
  let end = 0;
  for (let taken = 0; taken < count && end < text.length; taken++) {
    end += isPairAt(text, end) ? 2 : 1;
  }
  return text.slice(0, end);
}

export function lastCharacters(
  budget: Budget,
  text: string,
  count: number,
): string {
  if (count >= text.length) {
    return text;
  }
  budget.spendOnCharacters(count);
  let start = text.length;
  for (let taken = 0; taken < count && start > 0; taken++) {
    start -= isPairAt(text, start - 2) ? 2 : 1;
  }
  return text.slice(start);
}

/**
 * To be asked before a text of that many UTF-16 units is built. Its characters are at least
 * half as many, so they are counted only when the units alone do not decide.
 */
export function allowText(
  budget: Budget,
  units: number,
  countBuilt: () => number,
): void {
  const { limits } = budget;
  const isTooLong =
    units > limits.stringLength &&
    (units > 2 * limits.stringLength || countBuilt() > limits.stringLength);
  if (isTooLong) {
    throw limitFailure('stringLength', limits);
  }
  budget.spendOnCharacters(units);
}

import type { Budget } from '../syntax/limits';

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

/** So many characters from a position, all the rest without a count. */
export function substring(
  budget: Budget,
  text: string,
  position: number,
  count = Infinity,
): string {
  const start = skipCharacters(budget, text, 0, position);
  return text.slice(start, skipCharacters(budget, text, start, count));
}

/** The last characters of a text. */
export function right(budget: Budget, text: string, count: number): string {
  return substring(budget, text, countCharacters(budget, text) - count);
}

function skipCharacters(
  budget: Budget,
  text: string,
  start: number,
  count: number,
): number {
  budget.spendOnCharacters(Math.min(Math.max(count, 0), text.length));
  let index = start;
  for (let skipped = 0; skipped < count && index < text.length; skipped++) {
    index += isPairAt(text, index) ? 2 : 1;
  }
  return index;
}

/** So many characters are charged at a time, for the budget to stop a long comparison. */
const BLOCK = 1_024;

/** Negative when the first text comes before the second in the order of Unicode characters. */
export function compareTexts(
  budget: Budget,
  first: string,
  second: string,
): number {
  const shared = Math.min(first.length, second.length);
  let index = 0;
  while (
    index < shared &&
    first.charCodeAt(index) === second.charCodeAt(index)
  ) {
    index++;
    if (index % BLOCK === 0) {
      budget.spendOnCharacters(BLOCK);
    }
  }
  budget.spendOnCharacters(index % BLOCK);
  return index === shared
    ? first.length - second.length
    : rankOf(first.charCodeAt(index)) - rankOf(second.charCodeAt(index));
}

/** Halves of pairs stand for characters after all the others. */
function rankOf(unit: number): number {
  const isHalf = unit >= 0xd800 && unit <= 0xdfff;
  return isHalf ? unit + 0x10000 : unit;
}

import { SLOW_OPERATION, type Budget } from '../base/budget';
import { limitFailure } from '../base/limits';
import { countCharacters } from './characters';

/** A search takes for a character the time of building so many. */
const LOOKS = 4;

/**
 * Finds a pattern in time linear in the text, whatever they are (Knuth, Morris and Pratt): a
 * mismatch resumes from the longest prefix still matched.
 */
function finderOf(budget: Budget, pattern: string) {
  budget.spendOnCharacters(LOOKS * pattern.length);
  const fallbacks = new Uint32Array(pattern.length);
  const extend = (matched: number, code: number): number => {
    let length = matched;
    while (length > 0 && pattern.charCodeAt(length) !== code) {
      length = fallbacks[length - 1] ?? 0;
    }
    return pattern.charCodeAt(length) === code ? length + 1 : length;
  };
  for (let i = 1; i < pattern.length; i++) {
    fallbacks[i] = extend(fallbacks[i - 1] ?? 0, pattern.charCodeAt(i));
  }

  return (text: string, from: number): number => {
    let matched = 0;
    for (let i = from; i < text.length; i++) {
      matched = extend(matched, text.charCodeAt(i));
      if (matched === pattern.length) {
        return i + 1 - pattern.length;
      }
    }
    return -1;
  };
}

function positionOf(budget: Budget, text: string, pattern: string): number {
  if (pattern === '' || pattern.length > text.length) {
    return pattern === '' ? 0 : -1;
  }
  budget.spendOnCharacters(LOOKS * text.length);
  return finderOf(budget, pattern)(text, 0);
}

export function contains(
  budget: Budget,
  text: string,
  pattern: string,
): boolean {
  return positionOf(budget, text, pattern) !== -1;
}

/** How many characters stand before the first occurrence; null when there is none. */
export function find(
  budget: Budget,
  text: string,
  pattern: string,
): number | null {
  const at = positionOf(budget, text, pattern);
  return at === -1 ? null : countCharacters(budget, text.slice(0, at));
}

export function replaceEvery(
  budget: Budget,
  text: string,
  pattern: string,
  replacement: string,
): string {
  if (pattern === '' || pattern.length > text.length) {
    return text;
  }
  budget.spendOnCharacters(LOOKS * text.length);
  const find = finderOf(budget, pattern);
  const pieces: string[] = [];
  let start = 0;
  for (let at = find(text, 0); at !== -1; at = find(text, start)) {
    budget.spend(1);
    pieces.push(text.slice(start, at));
    start = at + pattern.length;
  }
  return joined(budget, [...pieces, text.slice(start)], replacement);
}

/**
 * The only way a long text is built, checked before it is. Its characters are at least half as
 * many as its UTF-16 units, so they are counted only when the units alone do not decide.
 */
export function joined(
  budget: Budget,
  parts: readonly string[],
  separator = '',
): string {
  const { limits } = budget;
  const gaps = Math.max(parts.length - 1, 0);
  const sizeBy = (measure: (part: string) => number) =>
    parts.reduce((sum, part) => sum + measure(part), gaps * measure(separator));
  const units = sizeBy((part) => part.length);
  const isTooLong =
    units > limits.stringLength &&
    (units > 2 * limits.stringLength ||
      sizeBy((part) => countCharacters(budget, part)) > limits.stringLength);
  if (isTooLong) {
    throw limitFailure('stringLength', limits);
  }
  budget.spendOnCharacters(units);
  return parts.join(separator);
}

/** A number is written with the fewest digits that read back as the same number. */
export function textOf(budget: Budget, value: unknown): string {
  if (typeof value === 'number') {
    budget.spend(SLOW_OPERATION);
  }
  return String(value);
}

const changingCase =
  (change: (text: string) => string) =>
  (budget: Budget, text: string): string =>
    joined(budget, [change(joined(budget, [text]))]);

export const upper = changingCase((text) => text.toUpperCase());
export const lower = changingCase((text) => text.toLowerCase());

export function trim(budget: Budget, text: string): string {
  budget.spendOnText(text.length);
  return text.trim();
}

export function startsWith(
  budget: Budget,
  text: string,
  part: string,
): boolean {
  budget.spendOnText(part.length);
  return text.startsWith(part);
}

export function endsWith(budget: Budget, text: string, part: string): boolean {
  budget.spendOnText(part.length);
  return text.endsWith(part);
}

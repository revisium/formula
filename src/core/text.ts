import { allowText, countCharacters } from './characters';
import { SLOW_OPERATION, type Budget } from './limits';

const NATIVE_SEARCH_LENGTH = 16;

type Finder = (text: string, from: number) => number;

/**
 * Finds a pattern in time linear in the text: the native search may compare every character
 * of the pattern at every position, which only short patterns can afford.
 */
function finderOf(pattern: string): Finder {
  return pattern.length <= NATIVE_SEARCH_LENGTH
    ? (text, from) => text.indexOf(pattern, from)
    : prefixFinderOf(pattern);
}

/** Knuth, Morris and Pratt: a mismatch resumes from the longest prefix still matched. */
function prefixFinderOf(pattern: string): Finder {
  const fallbacks = new Int32Array(pattern.length);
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

  return (text, from) => {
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

function spendOnSearch(budget: Budget, text: string, pattern: string): void {
  const passes = Math.min(Math.max(pattern.length, 1), NATIVE_SEARCH_LENGTH);
  budget.spendOnText(passes * (text.length + pattern.length));
}

export function contains(
  budget: Budget,
  text: string,
  pattern: string,
): boolean {
  if (pattern.length > text.length) {
    return false;
  }
  spendOnSearch(budget, text, pattern);
  return finderOf(pattern)(text, 0) !== -1;
}

export function replaceFirst(
  budget: Budget,
  text: string,
  pattern: string,
  replacement: string,
): string {
  if (pattern === '' || pattern.length > text.length) {
    return text;
  }
  spendOnSearch(budget, text, pattern);
  const at = finderOf(pattern)(text, 0);
  if (at === -1) {
    return text;
  }
  allowReplacing(budget, text, pattern, replacement, 1);
  return text.slice(0, at) + replacement + text.slice(at + pattern.length);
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
  spendOnSearch(budget, text, pattern);
  const pieces = piecesBetween(budget, text, pattern);
  allowReplacing(budget, text, pattern, replacement, pieces.length - 1);
  return pieces.join(replacement);
}

function allowReplacing(
  budget: Budget,
  text: string,
  pattern: string,
  replacement: string,
  times: number,
): void {
  const built = (measure: (part: string) => number) =>
    measure(text) + times * (measure(replacement) - measure(pattern));
  allowText(
    budget,
    built((part) => part.length),
    () => built((part) => countCharacters(budget, part)),
  );
}

function piecesBetween(
  budget: Budget,
  text: string,
  pattern: string,
): string[] {
  const find = finderOf(pattern);
  const pieces: string[] = [];
  let start = 0;
  for (let at = find(text, 0); at !== -1; at = find(text, start)) {
    budget.spend(1);
    pieces.push(text.slice(start, at));
    start = at + pattern.length;
  }
  pieces.push(text.slice(start));
  return pieces;
}

export function concatenate(budget: Budget, parts: readonly string[]): string {
  const total = (measure: (part: string) => number) =>
    parts.reduce((sum, part) => sum + measure(part), 0);
  allowText(
    budget,
    total((part) => part.length),
    () => total((part) => countCharacters(budget, part)),
  );
  return parts.join('');
}

/** A number is written with the fewest digits that read back as the same number. */
export function textOf(budget: Budget, value: unknown): string {
  if (typeof value === 'number') {
    budget.spend(SLOW_OPERATION);
  }
  return String(value);
}

export function changeCase(
  budget: Budget,
  text: string,
  change: (text: string) => string,
): string {
  allowText(budget, text.length, () => countCharacters(budget, text));
  const changed = change(text);
  allowText(budget, changed.length, () => countCharacters(budget, changed));
  return changed;
}

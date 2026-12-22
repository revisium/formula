import { describe, expect, it } from '@jest/globals';
import { parse } from '../core';
import { hostileTexts } from './support/any-formulas';

const SLOW_MS = 1_000;

function problemOf(source: string): string {
  const parsed = parse(source);
  return parsed.ok
    ? ''
    : `${parsed.problems[0]?.offset}: ${parsed.problems[0]?.message}`;
}

describe('syntax problems', () => {
  it.each([
    ['', '0: The formula is empty'],
    ['price *', '7: Unexpected end of the formula, expected a value'],
    ['(1 + 2', '0: Unclosed `(`, expected `)`'],
    ['if(a, 1', '2: Unclosed `(`, expected `)`'],
    ['"a {b', '3: Unclosed `{`, expected `}`'],
    ["'a", "0: Missing closing `'`"],
    [
      'a b',
      '2: Unexpected `b`, expected an operator or the end of the formula',
    ],
    [
      'a && b',
      '2: Unexpected `&`, expected an operator or the end of the formula; write `and`',
    ],
    ['!a', '0: Unexpected `!`, expected a value; write `not`'],
    [
      'a ? 1 : 2',
      '2: Unexpected `?`, expected an operator or the end of the formula; write `if(condition, a, b)`',
    ],
    [
      'a = 1',
      '2: Unexpected `=`, expected an operator or the end of the formula; write `==`',
    ],
    [
      '-a ^ b',
      '0: The order of `^` must be shown; write `(-a) ^ b` or `-(a ^ b)`',
    ],
    [
      'a ^ b ^ -(c)',
      '0: The order of `^` must be shown; write `(a ^ b) ^ -(c)` or `a ^ (b ^ -(c))`',
    ],
    [
      'a < b < c',
      '6: A comparison cannot be compared again; join two comparisons with `and`',
    ],
    [
      '"{}"',
      '1: The braces are empty; braces themselves are written `\\{` and `\\}`',
    ],
    ['"}"', '1: A closing brace without an opening one; write `\\}`'],
    ['"\\d"', '1: There is no such escape; a backslash is written `\\\\`'],
    [
      'is + 1',
      '0: The word `is` is reserved; a field of that name is written in backticks',
    ],
    ['1e999', '0: The number is too large: `1e999`'],
    ['@now', '0: There is no such word with `@`: `@now`'],
    ['😀', '0: Unexpected `😀`, expected a value'],
  ])('should explain %j', (source, message) => {
    expect(problemOf(source)).toBe(message);
  });
});

describe('a formula of any size', () => {
  it.each([
    ['a chain', `1${'+1'.repeat(2_499)}`],
    ['a chain of steps', `a${'.b'.repeat(4_900)}`],
    ['a list of arguments', `min(${'1,'.repeat(4_900)}1)`],
  ])('should take %s', (_name, source) => {
    expect(problemOf(source)).toBe('');
  });

  it.each(['(', '-', 'not ', 'a[', 'abs(', '"{', '@outer.', 'if(1,'])(
    'should refuse %s inside itself many times',
    (text) => {
      expect(problemOf(text.repeat(9_000 / text.length))).not.toBe('');
    },
  );

  it('should answer to any text in time', () => {
    for (const text of hostileTexts(5, 3_000)) {
      const startedAt = performance.now();
      problemOf(text);

      expect(performance.now() - startedAt).toBeLessThan(SLOW_MS);
    }
  });
});

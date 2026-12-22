import { describe, expect, it } from '@jest/globals';
import { hostileTexts } from '../support/any-formulas';
import { parse } from '../../index';

const SLOW_MS = 1_000;

describe('a formula of any size', () => {
  it.each([
    ['a chain', `1${'+1'.repeat(2_499)}`],
    ['a chain of steps', `a${'.b'.repeat(4_900)}`],
    ['a list of arguments', `min(${'1,'.repeat(4_900)}1)`],
  ])('should take %s', (_name, source) => {
    expect(parse(source).ok).toBe(true);
  });

  it.each(['(', '-', 'not ', 'a[', 'abs(', '"{', '@outer.', 'if(1,'])(
    'should refuse %s inside itself many times',
    (text) => {
      expect(parse(text.repeat(9_000 / text.length)).ok).toBe(false);
    },
  );

  it('should answer to any text in time', () => {
    const slow = [...hostileTexts(5, 3_000)].filter((text) => {
      const startedAt = performance.now();
      parse(text);
      return performance.now() - startedAt > SLOW_MS;
    });

    expect(slow).toEqual([]);
  });
});

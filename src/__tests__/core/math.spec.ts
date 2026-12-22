import { describe, expect, it } from '@jest/globals';
import { run } from '../../core';
import {
  decimalLog,
  naturalExp,
  naturalLog,
} from '../../core/math/exponentials';
import { power } from '../../core/math/power';

function valueOf(expression: string, data: Record<string, unknown>): unknown {
  const outcome = run(expression, data);

  return outcome.ok ? outcome.value : outcome.reason;
}

/**
 * The values `exp`, `log`, `log10` and `pow` give, bit for bit, on every runtime: they are
 * computed by fdlibm's algorithms in IEEE 754 arithmetic, never by the runtime's `Math`, which
 * ECMAScript lets approximate.
 */
describe('the values of the mathematical functions, the same on every runtime', () => {
  it.each([
    [1e-300, 1],
    [-700, 9.85967654375977e-305],
    [-0.0001, 0.9999000049998333],
    [0.1, 1.1051709180756477],
    [1, 2.7182818284590455],
    [2.5, 12.182493960703473],
    [100, 2.6881171418161356e43],
    [700, 1.0142320547350045e304],
  ])('exp(%s) is %s', (x, expected) => {
    expect(valueOf('exp(x)', { x })).toBe(expected);
  });

  it.each([
    [5e-324, -744.4400719213812, -323.3062153431158],
    [1e-200, -460.51701859880916, -200],
    [0.3, -1.2039728043259361, -0.5228787452803376],
    [1.0000001, 9.999999505838704e-8, 4.3429446044209946e-8],
    [7.5, 2.0149030205422647, 0.8750612633917001],
    [1e100, 230.25850929940458, 100],
    [1.7976931348623157e308, 709.782712893384, 308.25471555991675],
  ])('log(%s) is %s and log10 %s', (x, natural, decimal) => {
    expect(valueOf('log(x)', { x })).toBe(natural);
    expect(valueOf('log10(x)', { x })).toBe(decimal);
  });

  it.each([
    [10, 2.5, 316.2277660168379],
    [2, 0.1, 1.0717734625362931],
    [1.5, -7.25, 0.05288571397442164],
    [0.3, 41.7, 1.5702048765705698e-22],
    [123.456, 3.3, 7979768.005690384],
    [7, -0.3333, 0.5227918676750024],
    [1.0000001, 3e9, 1.9423975992963885e130],
    [0.9, 7000, 4.985e-321],
    [1e-300, 0.9, 9.999999999999847e-271],
    [5, 0.00001, 1.0000160945086396],
    [2, 1023.5, 1.2711610061536462e308],
  ])('pow(%s, %s) is %s', (x, y, expected) => {
    expect(valueOf('pow(x, y)', { x, y })).toBe(expected);
  });
});

describe('the edges of their range', () => {
  it.each([
    [709.8, 'non-finite'],
    [-745.2, 0],
    [0, 1],
  ])('exp(%s) is %s', (x, expected) => {
    expect(valueOf('exp(x)', { x })).toBe(expected);
  });

  it.each([
    [0, -1, 'non-finite'],
    [-1, 0.5, 'non-finite'],
    [-8, 1 / 3, 'non-finite'],
    [-2, 3, -8],
    [-2, -2, 0.25],
    [10, 309, 'non-finite'],
    [10, -400, 0],
    [2, -1074, 5e-324],
    [9, 0.5, 3],
    [-1, 1e300, 1],
  ])('pow(%s, %s) is %s', (x, y, expected) => {
    expect(valueOf('pow(x, y)', { x, y })).toBe(expected);
  });

  it('the logarithm of 0 and of a negative number is no finite number', () => {
    expect(valueOf('log(x)', { x: 0 })).toBe('non-finite');
    expect(valueOf('log10(x)', { x: -1 })).toBe('non-finite');
  });
});

describe('their accuracy', () => {
  it('an integer power of an integer is exact while it is a safe integer', () => {
    const inexact: string[] = [];

    for (let base = -40; base <= 40; base += 1) {
      for (let exponent = 0; exponent <= 60; exponent += 1) {
        const exact = BigInt(base) ** BigInt(exponent);
        const safe =
          exact <= BigInt(Number.MAX_SAFE_INTEGER) &&
          -exact <= BigInt(Number.MAX_SAFE_INTEGER);

        if (
          safe &&
          valueOf('pow(x, y)', { x: base, y: exponent }) !== Number(exact)
        ) {
          inexact.push(`${base}^${exponent}`);
        }
      }
    }

    expect(inexact).toEqual([]);
  });
});

describe('rounding is decimal and the same everywhere', () => {
  it.each([
    ['round(a)', 2.5, 3],
    ['round(a)', -2.5, -3],
    ['round(a, 2)', 1.005, 1.01],
    ['round(a, 1)', 1.45, 1.5],
  ])('%s of %s is %s', (expression, a, expected) => {
    expect(valueOf(expression, { a })).toBe(expected);
  });
});

describe('the functions behind them, for a caller computing the same bits', () => {
  it('give what an expression gives', () => {
    expect(power(1.1, 10)).toBe(valueOf('pow(1.1, 10)', {}));
    expect(naturalExp(-2.5)).toBe(valueOf('exp(-2.5)', {}));
    expect(naturalLog(7)).toBe(valueOf('log(7)', {}));
    expect(decimalLog(2)).toBe(valueOf('log10(2)', {}));
  });
});

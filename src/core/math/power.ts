import { highWord, withoutLowWord } from './float-words';
import { exp2Of } from './power-exp2';
import { log2NearOne, log2Of } from './power-log2';
import type { Split } from './power-log2';

/**
 * `x^y` by the algorithm of fdlibm 5.3 (`e_pow.c`), in IEEE 754 double arithmetic, which
 * ECMAScript specifies exactly: every runtime gives the same bits, within one unit in the last
 * place of the true value. `log2 |x|` is computed to about 64 bits, multiplied by `y` exactly
 * split, and raised back by `2^z`. Both operands are finite; a result past the finite range is
 * infinite, and one of no real value (a negative base to a power that is no integer, zero to a
 * negative power) NaN or infinite, for the caller to refuse.
 */
export function power(x: number, y: number): number {
  const simple = simplePowerOf(x, y);

  if (simple !== undefined) {
    return simple;
  }

  const sign = signOf(x, y);

  if (sign === undefined) {
    return Number.NaN;
  }

  return sign * powerOfMagnitude(Math.abs(x), y);
}

/** `ax^y` of a positive `ax`: past `|y| > 2^31` it overflows or underflows unless `ax` is near one. */
function powerOfMagnitude(ax: number, y: number): number {
  const huge = (highWord(y) & 0x7fffffff) > 0x41e00000;

  if (!huge) {
    return exp2Of(productOf(y, log2Of(ax)));
  }

  return boundOfHugeExponent(ax, y) ?? exp2Of(productOf(y, log2NearOne(ax)));
}

/** Infinity or 0 of a base not within `2^-20` of one, or past `|y| > 2^64` not one itself. */
function boundOfHugeExponent(ax: number, y: number): number | undefined {
  const base = highWord(ax);
  const beyond64 = (highWord(y) & 0x7fffffff) > 0x43f00000;
  const below = beyond64 ? base <= 0x3fefffff : base < 0x3fefffff;
  const above = beyond64 ? base >= 0x3ff00000 : base > 0x3ff00000;

  if (below) {
    return y < 0 ? Number.POSITIVE_INFINITY : 0;
  }

  if (!above) {
    return undefined;
  }

  return y > 0 ? Number.POSITIVE_INFINITY : 0;
}

/** The powers fdlibm gives without a logarithm: of 0, 1 and -1, and to the powers 0, ±1, 2, 1/2. */
function simplePowerOf(x: number, y: number): number | undefined {
  if (y === 0 || x === 1) {
    return 1;
  }

  const byExponent = byExponentOf(x, y);

  if (byExponent !== undefined) {
    return byExponent;
  }

  const ax = Math.abs(x);
  const plain = ax === 0 || ax === 1;

  return plain ? plainBasePower(x, y) : undefined;
}

function byExponentOf(x: number, y: number): number | undefined {
  if (y === 1) {
    return x;
  }

  if (y === -1) {
    return 1 / x;
  }

  if (y === 2) {
    return x * x;
  }

  const rootOfNonNegative = y === 0.5 && (x > 0 || Object.is(x, 0));

  return rootOfNonNegative ? Math.sqrt(x) : undefined;
}

/** `(±0)^y` and `(-1)^y`: `|x|^y` with the sign of an odd integer power, NaN for -1 to no integer. */
function plainBasePower(x: number, y: number): number {
  const magnitude = y < 0 ? 1 / Math.abs(x) : Math.abs(x);
  const negative = x < 0 || Object.is(x, -0);

  if (!negative) {
    return magnitude;
  }

  const parity = integerParityOf(y);

  if (parity === 'none') {
    return x === -1 ? Number.NaN : magnitude;
  }

  return parity === 'odd' ? -magnitude : magnitude;
}

/** The sign of a positive base's power, of a negative one to an integer power, or none. */
function signOf(x: number, y: number): 1 | -1 | undefined {
  if (x > 0) {
    return 1;
  }

  const parity = integerParityOf(y);

  if (parity === 'none') {
    return undefined;
  }

  return parity === 'odd' ? -1 : 1;
}

/** Whether `y` is an odd or an even integer, or no integer. */
function integerParityOf(y: number): 'odd' | 'even' | 'none' {
  if (!Number.isInteger(y)) {
    return 'none';
  }

  const beyondOdd = Math.abs(y) >= two53;

  return beyondOdd || y % 2 === 0 ? 'even' : 'odd';
}

const two53 = 9007199254740992;

/** `y · (t1 + t2)` as `p_h + p_l`, `y` split so that `y1 · t1` is exact. */
function productOf(y: number, { t1, t2 }: Split): Split {
  const y1 = withoutLowWord(y);
  const low = (y - y1) * t1 + y * t2;
  const high = y1 * t1;

  return { t1: high, t2: low };
}

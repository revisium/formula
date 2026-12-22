import { fromWords, highWord, lowWord, scaled } from './float-words';

/**
 * `e^x`, `ln x` and `log10 x` by the algorithms of fdlibm 5.3 (`e_exp.c`, `e_log.c`,
 * `e_log10.c`), step by step in IEEE 754 double arithmetic, which ECMAScript specifies exactly:
 * every runtime gives the same bits, within one unit in the last place of the true value. The
 * operand is a finite number; a result past the finite range is infinite and one of no real value
 * (`ln` of a negative number) is NaN, for the caller to refuse.
 */
export function naturalExp(x: number): number {
  if (x > overflowThreshold) {
    return Number.POSITIVE_INFINITY;
  }

  if (x < underflowThreshold) {
    return 0;
  }

  const magnitude = highWord(x) & absoluteMask;

  if (magnitude < tinyExpMagnitude) {
    return 1 + x;
  }

  return expOfReduced(reducedByLn2(x, magnitude));
}

export function naturalLog(x: number): number {
  if (x <= 0) {
    return x === 0 ? Number.NEGATIVE_INFINITY : Number.NaN;
  }

  return logOfNormalised(normalised(x));
}

export function decimalLog(x: number): number {
  if (x <= 0) {
    return x === 0 ? Number.NEGATIVE_INFINITY : Number.NaN;
  }

  const { high, low, exponent } = exponentOf(x);
  const negativeExponent = exponent < 0 ? 1 : 0;
  const reduced = fromWords(
    (high & fractionMask) | ((0x3ff - negativeExponent) << 20),
    low,
  );
  const scale = exponent + negativeExponent;
  const z = scale * log10Of2Low + inverseLn10 * naturalLog(reduced);

  return z + scale * log10Of2High;
}

const absoluteMask = 0x7fffffff;

const fractionMask = 0x000fffff;

const overflowThreshold = 7.09782712893383973096e2;

const underflowThreshold = -7.4513321910194110842e2;

const tinyExpMagnitude = 0x3e300000;

const ln2High = 6.9314718036912381649e-1;

const ln2Low = 1.90821492927058770002e-10;

const inverseLn2 = Math.LOG2E;

const expP1 = 1.66666666666666019037e-1;

const expP2 = -2.77777777770155933842e-3;

const expP3 = 6.61375632143793436117e-5;

const expP4 = -1.6533902205465251539e-6;

const expP5 = 4.13813679705723846039e-8;

/** `x = k·ln2 + (hi - lo)`, `|hi - lo| ≤ ln2 / 2`, `hi - lo` carried as `hi` and `lo`. */
interface Reduced {
  readonly k: number;
  readonly hi: number;
  readonly lo: number;
}

function reducedByLn2(x: number, magnitude: number): Reduced {
  if (magnitude <= 0x3fd62e42) {
    return { k: 0, hi: x, lo: 0 };
  }

  const negative = x < 0;

  if (magnitude < 0x3ff0a2b2) {
    return negative
      ? { k: -1, hi: x + ln2High, lo: -ln2Low }
      : { k: 1, hi: x - ln2High, lo: ln2Low };
  }

  const k = Math.trunc(inverseLn2 * x + (negative ? -0.5 : 0.5));

  return { k, hi: x - k * ln2High, lo: k * ln2Low };
}

/** `r - r²·P(r²)`, the rational approximation of `e^r` on `|r| ≤ ln2 / 2` both `exp` and `pow` use. */
export function expRemainderOf(r: number): number {
  const t = r * r;

  return r - t * (expP1 + t * (expP2 + t * (expP3 + t * (expP4 + t * expP5))));
}

function expOfReduced({ k, hi, lo }: Reduced): number {
  const r = hi - lo;
  const c = expRemainderOf(r);

  if (k === 0) {
    return 1 - ((r * c) / (c - 2) - r);
  }

  const y = 1 - (lo - (r * c) / (2 - c) - hi);

  return scaled(y, k);
}

const two54 = 1.8014398509481984e16;

/** The high and low words of a positive number made normal, and its unbiased exponent. */
function exponentOf(x: number): {
  high: number;
  low: number;
  exponent: number;
} {
  const subnormal = x < minNormal;
  const normal = subnormal ? x * two54 : x;
  const high = highWord(normal);
  const exponent = (high >> 20) - 1023 - (subnormal ? 54 : 0);

  return { high, low: lowWord(normal), exponent };
}

const minNormal = 2.2250738585072014e-308;

/**
 * `x = 2^k · (1 + f)`, `1 + f` within `[sqrt(2)/2, sqrt(2))`, `bits` the top 20 bits of the
 * fraction of `x` the algorithm tells its intervals by.
 */
interface Normalised {
  readonly k: number;
  readonly f: number;
  readonly bits: number;
}

function normalised(x: number): Normalised {
  const { high, low, exponent } = exponentOf(x);
  const bits = high & fractionMask;
  const half = (bits + 0x95f64) & 0x100000;
  const reduced = fromWords(bits | (half ^ 0x3ff00000), low);

  return { k: exponent + (half >> 20), f: reduced - 1, bits };
}

const lg1 = 6.66666666666673513e-1;

const lg2 = 3.999999999940941908e-1;

const lg3 = 2.857142874366239149e-1;

const lg4 = 2.222219843214978396e-1;

const lg5 = 1.818357216161805012e-1;

const lg6 = 1.531383769920937332e-1;

const lg7 = 1.479819860511658591e-1;

function logOfNormalised({ k, f, bits }: Normalised): number {
  if ((fractionMask & (2 + bits)) < 3) {
    return logNearOne(k, f);
  }

  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (lg2 + w * (lg4 + w * lg6));
  const t2 = z * (lg1 + w * (lg3 + w * (lg5 + w * lg7)));
  const r = t2 + t1;
  const far = ((bits - 0x6147a) | (0x6b851 - bits)) > 0;

  if (far) {
    const halfSquare = 0.5 * f * f;

    return k * ln2High - (halfSquare - (s * (halfSquare + r) + k * ln2Low) - f);
  }

  return k * ln2High - (s * (f - r) - k * ln2Low - f);
}

function logNearOne(k: number, f: number): number {
  if (f === 0) {
    return k * ln2High + k * ln2Low;
  }

  const r = f * f * (0.5 - 0.3333333333333333 * f);

  return k * ln2High - (r - k * ln2Low - f);
}

const inverseLn10 = Math.LOG10E;

const log10Of2High = 3.01029995663611771306e-1;

const log10Of2Low = 3.69423907715893078616e-13;

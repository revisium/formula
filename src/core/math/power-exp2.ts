import { expRemainderOf } from './exponentials';
import {
  fromWords,
  highWord,
  lowWord,
  scaled,
  withoutLowWord,
} from './float-words';
import type { Split } from './power-log2';

/**
 * `2^(t1 + t2)` as fdlibm's `e_pow.c` raises the product of the exponent and the logarithm:
 * infinite past the largest double, 0 below the least, else `2^n · e^(r)` with `n` the nearest
 * integer and `r` the remainder times `ln 2`.
 */
export function exp2Of(z: Split): number {
  const bound = boundOf(z);

  if (bound !== undefined) {
    return bound;
  }

  const { n, rest } = nearestIntegerOf(z);

  return scaled(expOfRemainder(rest), n);
}

/** `-(1024 - log2(ovfl + 0.5 ulp))`: how far below 1024 the sum may round and still overflow. */
const overflowTail = 8.008566259537294e-17;

const highestHalf = 0x40900000;

/** The high word of -1075 and of 1075 in magnitude. */
const lowestUnsigned = 0xc090cc00;

const lowestMagnitude = 0x4090cc00;

function boundOf({ t1: ph, t2: pl }: Split): number | undefined {
  const z = pl + ph;
  const high = highWord(z);

  if (high >= highestHalf) {
    const beyond =
      high !== highestHalf || !isWhole(z) || pl + overflowTail > z - ph;

    return beyond ? Number.POSITIVE_INFINITY : undefined;
  }

  return (high & 0x7fffffff) >= lowestMagnitude
    ? underflowOf(z, ph, pl)
    : undefined;
}

/** 0 below -1075, or at -1075 when the sum rounds to it from below. */
function underflowOf(z: number, ph: number, pl: number): number | undefined {
  const below =
    highWord(z) >>> 0 !== lowestUnsigned || !isWhole(z) || pl <= z - ph;

  return below ? 0 : undefined;
}

function isWhole(z: number): boolean {
  return lowWord(z) === 0;
}

/** `t1 + t2 = n + rest`, `n` the integer nearest the sum when it is past one half. */
function nearestIntegerOf({ t1: ph, t2: pl }: Split): {
  n: number;
  rest: Split;
} {
  const high = highWord(pl + ph);
  const magnitude = high & 0x7fffffff;

  if (magnitude <= 0x3fe00000) {
    return { n: 0, rest: { t1: ph, t2: pl } };
  }

  const exponent = (magnitude >> 20) - 0x3ff;
  const rounded = high + (0x00100000 >> (exponent + 1));
  const roundedExponent = ((rounded & 0x7fffffff) >> 20) - 0x3ff;
  const integer = fromWords(rounded & ~(0x000fffff >> roundedExponent), 0);
  const count = ((rounded & 0x000fffff) | 0x00100000) >> (20 - roundedExponent);

  return { n: high < 0 ? -count : count, rest: { t1: ph - integer, t2: pl } };
}

const ln2 = Math.LN2;

const ln2High = 6.93147182464599609375e-1;

const ln2Low = -1.90465429995776804525e-9;

/** `e^(r · ln 2)` of a remainder within one half, `r · ln 2` carried as `z + w`. */
function expOfRemainder({ t1: ph, t2: pl }: Split): number {
  const t = withoutLowWord(pl + ph);
  const u = t * ln2High;
  const v = (pl - (t - ph)) * ln2 + t * ln2Low;
  const z = u + v;
  const w = v - (z - u);
  const t1 = expRemainderOf(z);
  const r = (z * t1) / (t1 - 2) - (w + z * w);

  return 1 - (r - z);
}

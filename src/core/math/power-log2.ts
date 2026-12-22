import {
  fromWords,
  highWord,
  withHighWord,
  withoutLowWord,
} from './float-words';

/** A value carried as the sum of two doubles, `t1` holding its leading 32 bits. */
export interface Split {
  readonly t1: number;
  readonly t2: number;
}

/**
 * `log2 x` of a positive finite `x` to about 64 bits, as fdlibm's `e_pow.c` computes it: `x` is
 * reduced to `2^n · ax`, `ax` near 1 or 1.5, and `log ax` taken through `s = (ax - b) / (ax + b)`.
 */
export function log2Of(x: number): Split {
  return log2OfInterval(intervalOf(x));
}

/** `log2 x` of an `x` within `2^-20` of one, by its series to the fourth power. */
export function log2NearOne(x: number): Split {
  const t = x - 1;
  const w = t * t * (0.5 - t * (third - t * 0.25));
  const u = inverseLn2High * t;
  const v = t * inverseLn2Low - w * inverseLn2;
  const t1 = withoutLowWord(u + v);

  return { t1, t2: v - (t1 - u) };
}

const third = 3.3333333333333331e-1;

const inverseLn2 = Math.LOG2E;

const inverseLn2High = 1.44269502162933349609;

const inverseLn2Low = 1.92596299112661746887e-8;

const two53 = 9007199254740992;

/** `x = 2^n · ax`, `ax` within `[1, sqrt(3/2))` (`k` 0) or `[sqrt(3/2), sqrt(3))` (`k` 1). */
interface Interval {
  readonly n: number;
  readonly k: 0 | 1;
  readonly ax: number;
  readonly high: number;
}

function intervalOf(x: number): Interval {
  const subnormal = highWord(x) < 0x00100000;
  const normal = subnormal ? x * two53 : x;
  const word = highWord(normal);
  const n = (word >> 20) - 0x3ff - (subnormal ? 53 : 0);
  const fraction = word & 0x000fffff;
  const high = fraction | 0x3ff00000;

  if (fraction <= 0x3988e) {
    return { n, k: 0, ax: withHighWord(normal, high), high };
  }

  if (fraction < 0xbb67a) {
    return { n, k: 1, ax: withHighWord(normal, high), high };
  }

  const halved = high - 0x00100000;

  return { n: n + 1, k: 0, ax: withHighWord(normal, halved), high: halved };
}

const intervalBase = [1, 1.5] as const;

const intervalLog2High = [0, 5.84962487220764160156e-1] as const;

const intervalLog2Low = [0, 1.35003920212974897128e-8] as const;

/** `s = (ax - b) / (ax + b)` as `ss`, and as `sh + sl`, `sh` its leading 32 bits. */
interface Ratio {
  readonly ss: number;
  readonly sh: number;
  readonly sl: number;
}

function ratioOf({ k, ax, high }: Interval): Ratio {
  const base = intervalBase[k];
  const u = ax - base;
  const v = 1 / (ax + base);
  const ss = u * v;
  const sh = withoutLowWord(ss);
  const th = fromWords(((high >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0);
  const tl = ax - (th - base);

  return { ss, sh, sl: v * (u - sh * th - sh * tl) };
}

const l1 = 5.99999999999994648725e-1;

const l2 = 4.28571428578550184252e-1;

const l3 = 3.33333329818377432918e-1;

const l4 = 2.72728123808534006489e-1;

const l5 = 2.30660745775561754067e-1;

const l6 = 2.06975017800338417784e-1;

/** `(3/2) · log ax` over `2s`, as `p_h + p_l`. */
function scaledLogOf({ ss, sh, sl }: Ratio): Split {
  const square = ss * ss;
  const series =
    square *
    square *
    (l1 +
      square *
        (l2 + square * (l3 + square * (l4 + square * (l5 + square * l6)))));
  const r = series + sl * (sh + ss);
  const s2 = sh * sh;
  const th = withoutLowWord(3 + s2 + r);
  const tl = r - (th - 3 - s2);
  const u = sh * th;
  const v = sl * th + tl * ss;
  const ph = withoutLowWord(u + v);

  return { t1: ph, t2: v - (ph - u) };
}

const twoOverThreeLn2 = 9.61796693925975554329e-1;

const twoOverThreeLn2High = 9.61796700954437255859e-1;

const twoOverThreeLn2Low = -7.02846165095275826516e-9;

function log2OfInterval(interval: Interval): Split {
  const { t1: ph, t2: pl } = scaledLogOf(ratioOf(interval));
  const { n, k } = interval;
  const zh = twoOverThreeLn2High * ph;
  const zl =
    twoOverThreeLn2Low * ph + pl * twoOverThreeLn2 + intervalLog2Low[k];
  const t1 = withoutLowWord(zh + zl + intervalLog2High[k] + n);

  return { t1, t2: zl - (t1 - n - intervalLog2High[k] - zh) };
}

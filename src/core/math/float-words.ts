/**
 * The two 32-bit words of an IEEE 754 double, read and written in one byte order whatever the
 * platform's: the high word holds the sign, the exponent and the top 20 bits of the fraction.
 */
const view = new DataView(new ArrayBuffer(8));

/** The high word as a signed 32-bit integer, as the fdlibm sources read it. */
export function highWord(value: number): number {
  view.setFloat64(0, value);

  return view.getInt32(0);
}

/** The low word as an unsigned 32-bit integer. */
export function lowWord(value: number): number {
  view.setFloat64(0, value);

  return view.getUint32(4);
}

export function fromWords(high: number, low: number): number {
  view.setInt32(0, high);
  view.setUint32(4, low);

  return view.getFloat64(0);
}

export function withHighWord(value: number, high: number): number {
  return fromWords(high, lowWord(value));
}

/** The value with its low word cleared: its leading 21 bits of fraction alone. */
export function withoutLowWord(value: number): number {
  return fromWords(highWord(value), 0);
}

const exponentBias = 1023;

const fractionBits = 20;

const minNormalExponent = -1022;

const maxExponent = 1023;

/** Scaling first by `2^-969` keeps the last product the only rounding in the subnormal range. */
const subnormalShift = -969;

/** `value × 2^exponent`, rounded once, for a value near one and an exponent of the double range. */
export function scaled(value: number, exponent: number): number {
  if (exponent > maxExponent) {
    return value * powerOfTwo(maxExponent) * powerOfTwo(exponent - maxExponent);
  }

  if (exponent >= minNormalExponent) {
    return value * powerOfTwo(exponent);
  }

  return (
    value * powerOfTwo(subnormalShift) * powerOfTwo(exponent - subnormalShift)
  );
}

function powerOfTwo(exponent: number): number {
  return fromWords((exponent + exponentBias) << fractionBits, 0);
}

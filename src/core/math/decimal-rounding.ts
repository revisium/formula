/** The most decimals `round(n, digits)` keeps, and the most digits before the point it rounds away. */
const maxRoundingDigits = 15;

/**
 * A number as its shortest round-trip decimal writes it: its digits, without sign or point, and
 * how many of them stand before the decimal point (negative or past the digits for a number
 * written with an exponent).
 */
interface Decimal {
  readonly negative: boolean;
  readonly digits: string;
  readonly point: number;
}

/**
 * The number rounded to `digits` decimals, or to tens, hundreds and so on for negative digits,
 * exactly on its shortest round-trip decimal (as JSON writes it), never through a binary
 * scaling: a half rounds toward positive infinity, as `round(n)` does. None when `digits` is not
 * an integer from -15 to 15.
 */
export function roundedToDigits(
  value: number,
  digits: number,
): number | undefined {
  const takesDigits =
    Number.isInteger(digits) && Math.abs(digits) <= maxRoundingDigits;

  if (!takesDigits) {
    return undefined;
  }

  const decimal = decimalOf(value);
  const kept = decimal.point + digits;

  if (kept >= decimal.digits.length) {
    return value;
  }

  const rounded = roundedDigits(decimal, kept);
  const sign = decimal.negative ? '-' : '';
  const result = Number(`${sign}${rounded}e${-digits}`);

  return result === 0 ? 0 : result;
}

function decimalOf(value: number): Decimal {
  const text = String(Math.abs(value));
  const [mantissa = '', exponent = '0'] = text.split('e');
  const [whole = '', fraction = ''] = mantissa.split('.');

  return {
    negative: value < 0,
    digits: whole + fraction,
    point: whole.length + Number(exponent),
  };
}

/** The first `kept` digits as an integer, plus one when the digits dropped round it up. */
function roundedDigits(decimal: Decimal, kept: number): string {
  if (kept < 0) {
    return '0';
  }

  const integer = decimal.digits.slice(0, kept);
  const dropped = decimal.digits.slice(kept);

  return roundsUp(dropped, decimal.negative)
    ? incremented(integer)
    : integer || '0';
}

/**
 * Toward positive infinity: a positive number rounds up from a half, a negative one (its
 * magnitude rounding down at a half) only past it.
 */
function roundsUp(dropped: string, negative: boolean): boolean {
  const first = dropped.charAt(0);
  const pastHalf =
    first > '5' || (first === '5' && /[1-9]/.test(dropped.slice(1)));

  if (negative) {
    return pastHalf;
  }

  return first >= '5';
}

function incremented(integer: string): string {
  return (BigInt(integer || '0') + 1n).toString();
}

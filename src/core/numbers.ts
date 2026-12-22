import { Failure } from '../syntax';

const NUMBER = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const MOST_DIGITS = 15;

/** Adding 0 makes a minus zero a zero. */
export function finite(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Failure('non-finite');
  }
  return value + 0;
}

export function exact(value: number): number {
  if (!Number.isSafeInteger(finite(value))) {
    throw new Failure('out-of-range');
  }
  return value + 0;
}

export function divide(dividend: number, divisor: number): number {
  return dividend / nonZero(divisor);
}

/** Takes the sign of the divisor. */
export function remainder(dividend: number, divisor: number): number {
  const rest = dividend % nonZero(divisor);
  return rest !== 0 && rest < 0 !== divisor < 0 ? rest + divisor : rest;
}

function nonZero(divisor: number): number {
  if (divisor === 0) {
    throw new Failure('division-by-zero');
  }
  return divisor;
}

/** Half away from zero, on the decimal digits the number is written with. */
export function round(value: number, digits = 0): number {
  requireDigits(digits, -MOST_DIGITS);
  const magnitude = Number(`${wholeOf(Math.abs(value), digits)}e${-digits}`);
  return value < 0 ? -magnitude : magnitude;
}

/** The rounded number with exactly so many digits after the point, never with an exponent. */
export function format(value: number, digits: number): string {
  requireDigits(digits, 0);
  const rounded = round(value, digits);
  const sign = rounded < 0 ? '-' : '';
  const written = wholeOf(Math.abs(rounded), digits).padStart(digits + 1, '0');
  const point = written.length - digits;
  const fraction = digits > 0 ? `.${written.slice(point)}` : '';
  return sign + written.slice(0, point) + fraction;
}

function requireDigits(digits: number, least: number): void {
  if (digits < least || digits > MOST_DIGITS) {
    throw new Failure(
      'invalid-value',
      `The number of digits must be from ${least} to ${MOST_DIGITS}`,
    );
  }
}

/** The digits of a number of 0 or more with the point moved right, a half rounded up. */
function wholeOf(value: number, digits: number): string {
  const [mantissa = '', exponent = '0'] = String(value).split('e');
  const [whole = '', fraction = ''] = mantissa.split('.');
  const written = whole + fraction;
  const kept = whole.length + Number(exponent) + digits;
  if (kept < 0) {
    return '0';
  }
  const isRoundedUp = written.charAt(kept) >= '5';
  const integer = BigInt(written.slice(0, kept).padEnd(kept, '0'));
  return String(isRoundedUp ? integer + 1n : integer);
}

/** Zeros may stand first, as in a part of a date. */
export function parseNumber(text: string): number {
  if (!NUMBER.test(text)) {
    throw new Failure(
      'invalid-value',
      'The text is not a number: only digits, with a minus before, a fraction and an exponent after, are read, as in `-12.5` or `1e3`',
    );
  }
  return finite(Number(text));
}

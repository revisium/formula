import { Failure } from '../syntax';
import { roundedToDigits } from './math/decimal-rounding';

const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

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
  const magnitude = roundedToDigits(Math.abs(value), digits);
  if (magnitude === undefined) {
    throw new Failure(
      'invalid-value',
      'The number of digits must be from -15 to 15',
    );
  }
  return value < 0 ? -magnitude : magnitude;
}

export function parseNumber(text: string): number {
  if (!JSON_NUMBER.test(text)) {
    throw new Failure(
      'invalid-value',
      'The text is not a number written like -12.5',
    );
  }
  return finite(Number(text));
}

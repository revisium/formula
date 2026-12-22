import { finite } from './data';
import { Failure } from './failure';
import { roundedToDigits } from './math/decimal-rounding';

const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export function divide(dividend: number, divisor: number): number {
  return dividend / nonZero(divisor);
}

export function remainder(dividend: number, divisor: number): number {
  return dividend % nonZero(divisor);
}

function nonZero(divisor: number): number {
  if (divisor === 0) {
    throw new Failure('division-by-zero', 'Division by zero');
  }
  return divisor;
}

/** Half away from zero, on the decimal digits the number is written with. */
export function round(value: number, digits = 0): number {
  const magnitude = roundedToDigits(Math.abs(value), digits);
  if (magnitude === undefined) {
    throw new Failure(
      'invalid-value',
      'The number of digits must be a whole number from -15 to 15',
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

export function wholeNumber(value: number, what: string): number {
  if (!Number.isInteger(value)) {
    throw new Failure('invalid-value', `${what} must be a whole number`);
  }
  return value;
}

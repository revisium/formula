import { Failure, invalidInput } from '../base/failure';
import { isPlainObject } from '../base/plain-data';
import { nameOfKind, type ValueKind } from '../values/kinds';
import { FailedRead } from './value-source';

/** A minus zero in the data is read as a zero. */
const WITHOUT_SIGN = 0;

const FITS: Readonly<Record<ValueKind, (value: unknown) => boolean>> = {
  integer: Number.isSafeInteger,
  number: Number.isFinite,
  text: (value) => typeof value === 'string',
  boolean: (value) => typeof value === 'boolean',
  list: Array.isArray,
  object: isPlainObject,
  dictionary: isPlainObject,
  null: () => false,
  unsupported: () => false,
};

/** Gives a value back when it is of the declared kind, and null when it is missing. */
export type Conversion = (value: unknown) => unknown;

export function conversionTo(kind: ValueKind): Conversion {
  if (!Object.hasOwn(FITS, kind)) {
    throw invalidInput('The type source gave no known kind');
  }
  const fits = FITS[kind];

  return (value) => {
    if (value === null || value === undefined) {
      return null;
    }
    if (value instanceof FailedRead) {
      throw new Failure('upstream', undefined, { origin: value.origin });
    }
    if (!fits(value)) {
      const message = `The value in the data is not ${nameOfKind(kind)}`;
      throw new Failure('data-mismatch', message);
    }
    return value === 0 ? WITHOUT_SIGN : value;
  };
}

import { Failure, invalidInput } from '../syntax/failure';
import { SLOW_OPERATION, type Spend } from '../syntax/limits';
import { nameOfKind, type ValueKind } from '../values/types';

/**
 * The only reads of the caller's data. A field is an own enumerable property of a plain
 * object, never `__proto__`, so nothing inherited is reachable.
 */
export type PlainObject = Readonly<Record<string, unknown>>;

export function isPlainObject(value: unknown): value is PlainObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return (
    prototype === Object.prototype ||
    prototype === null ||
    Object.getPrototypeOf(prototype) === null
  );
}

export function readField(object: PlainObject, name: string): unknown {
  const isField =
    name !== '__proto__' &&
    Object.prototype.propertyIsEnumerable.call(object, name);
  return isField ? object[name] : undefined;
}

/** There is nothing before the first item. */
export function readItem(list: readonly unknown[], index: number): unknown {
  return Object.hasOwn(list, index) ? list[index] : undefined;
}

/** The runtime lists every key at once, so each of them is charged here and by nobody else. */
export function keysOf(object: PlainObject, spend: Spend): string[] {
  const keys = Object.keys(object).filter((name) => name !== '__proto__');
  spend(keys.length * SLOW_OPERATION);
  return keys;
}

class FailedRead {
  constructor(readonly origin: unknown) {}
}

/** Stands in the data for a value that is itself an error; the origin comes with the outcome. */
export function failedRead(origin?: unknown): unknown {
  return new FailedRead(origin);
}

export function isMissing(value: unknown): boolean {
  return value === null || value === undefined || value instanceof FailedRead;
}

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

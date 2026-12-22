import { Failure } from './failure';
import { nameOfKind, type ValueKind } from './types';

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

/** A negative index counts from the end. */
export function readItem(list: readonly unknown[], index: number): unknown {
  const position = index < 0 ? list.length + index : index;
  return Object.hasOwn(list, position) ? list[position] : undefined;
}

export function fieldNames(object: PlainObject): string[] {
  return Object.keys(object).filter((name) => name !== '__proto__');
}

/** Gives the value back when it is of the declared kind, and null when it is missing. */
export type Conversion = (value: unknown) => unknown;

const CONVERSIONS: Readonly<Record<ValueKind, Conversion>> = {
  number: (value) =>
    typeof value === 'number' ? finite(value) : nullOr('number', value),
  string: (value) =>
    typeof value === 'string' ? value : nullOr('string', value),
  boolean: (value) =>
    typeof value === 'boolean' ? value : nullOr('boolean', value),
  array: (value) => (Array.isArray(value) ? value : nullOr('array', value)),
  object: (value) => (isPlainObject(value) ? value : nullOr('object', value)),
  null: (value) => nullOr('null', value),
};

export function conversionTo(kind: ValueKind): Conversion {
  if (!Object.hasOwn(CONVERSIONS, kind)) {
    throw new Failure('invalid-input', 'The type source gave no known kind');
  }
  return CONVERSIONS[kind];
}

function nullOr(kind: ValueKind, value: unknown): null {
  if (value === null || value === undefined) {
    return null;
  }
  throw new Failure(
    'type-mismatch',
    `The value in the data is not ${nameOfKind(kind)}`,
  );
}

export function finite(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Failure('non-finite', 'The result is not a finite number');
  }
  return value;
}

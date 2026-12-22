import { SLOW_OPERATION, type Spend } from './budget';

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

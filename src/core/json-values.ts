import { isPlainObject, readField, readItem, type PlainObject } from './data';
import { Failure } from './failure';
import { readFrom, surroundingsOf, type Surroundings } from './places';
import type { Place, ValueSource } from './types';

export interface ArrayLevel {
  readonly index: number;
  readonly length: number;
  readonly prev?: unknown;
  readonly next?: unknown;
}

export interface JsonContext {
  readonly rootData: unknown;
  /** The object the formula belongs to; read from the root by `currentPath` when absent. */
  readonly itemData?: unknown;
  /** Where that object is, such as `orders[0].items[1]`; directly in the root when absent. */
  readonly currentPath?: string;
  /** The arrays around it, from the innermost. */
  readonly arrayContext?: { readonly levels: readonly ArrayLevel[] };
}

type ContextPlace = Extract<Place, { origin: 'context' }>;

/** Reads plain JSON data; whatever is wrong with the context is reported by the first read. */
export function jsonValues(context: JsonContext): ValueSource {
  let surroundings: Surroundings<PlainObject> | undefined;

  return {
    read: (place) => {
      if (place.origin === 'context') {
        return readContext(context, place);
      }
      surroundings ??= surroundingsOfData(context);
      return readFrom(surroundings, place, readField);
    },
  };
}

function surroundingsOfData(context: JsonContext): Surroundings<PlainObject> {
  const { rootData, itemData, currentPath } = context;
  requireObject(rootData, 'The data');
  const { levels } = surroundingsOf<unknown>(rootData, currentPath, {
    field: fieldOf,
    item: (list, index) =>
      Array.isArray(list) && index !== '*' ? readItem(list, index) : undefined,
  });
  const objects = levels.map((level) =>
    isPlainObject(level) ? level : undefined,
  );
  if (itemData !== undefined) {
    requireObject(itemData, 'The current item');
    objects.splice(currentPath ? -1 : objects.length, 1, itemData);
  }
  return { levels: objects, items: [] };
}

function requireObject(
  value: unknown,
  what: string,
): asserts value is PlainObject {
  if (!isPlainObject(value)) {
    throw new Failure('invalid-input', `${what} must be a plain object`);
  }
}

function fieldOf(container: unknown, name: string): unknown {
  return isPlainObject(container) ? readField(container, name) : undefined;
}

function readContext(context: JsonContext, place: ContextPlace): unknown {
  const levels = context.arrayContext?.levels;
  const level = levels?.at(place.level === 'root' ? -1 : place.level);
  if (!level) {
    return undefined;
  }
  const { index, length } = level;
  const isFirst = index === 0;
  const isLast = index === length - 1;
  switch (place.token) {
    case 'index':
      return index;
    case 'length':
      return length;
    case 'first':
      return isFirst;
    case 'last':
      return isLast;
    case 'prev':
      return isFirst ? null : (level.prev ?? null);
    case 'next':
      return isLast ? null : (level.next ?? null);
  }
}

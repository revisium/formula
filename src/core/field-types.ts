import { isPlainObject, readField } from './data';
import { Failure } from './failure';
import { readFrom, surroundingsOf, type Surroundings } from './places';
import type { Place, ScalarKind, TypeSource, ValueType } from './types';

/**
 * The types of fields as plain data:
 * `{ price: 'number', note: 'string?', tags: ['string'], size: { width: 'number' },
 * rates: { '{*}': 'number' } }`. A `?` marks a field that may be null.
 */
export type FieldDescription =
  | ScalarKind
  | `${ScalarKind}?`
  | readonly [FieldDescription]
  | { readonly [name: string]: FieldDescription };

const DICTIONARY_KEY = '{*}';

const SCALAR = /^(number|string|boolean)(\?)?$/;

/**
 * `currentPath` tells where the formula belongs, such as `orders[*].items[*]`; without it the
 * formula belongs to the root object.
 */
export function fieldTypes(
  fields: { readonly [name: string]: FieldDescription },
  currentPath?: string,
): TypeSource {
  let surroundings: Surroundings<ValueType> | undefined;

  return {
    typeOf: (place) => {
      surroundings ??= surroundingsOf(typeOfField(fields), currentPath, {
        field: fieldOf,
        item: (type) => (type.kind === 'array' ? type.item() : undefined),
      });
      return place.origin === 'context'
        ? contextType(surroundings, place)
        : readFrom(surroundings, place, fieldOf);
    },
  };
}

function fieldOf(type: ValueType, name: string): ValueType | undefined {
  return type.kind === 'object' ? type.field(name) : undefined;
}

function contextType(
  { items }: Surroundings<ValueType>,
  { token, level }: Extract<Place, { origin: 'context' }>,
): ValueType | undefined {
  const item = items.at(level === 'root' ? 0 : -1 - level);
  if (!item) {
    return undefined;
  }
  switch (token) {
    case 'index':
    case 'length':
      return { kind: 'number', nullable: false };
    case 'first':
    case 'last':
      return { kind: 'boolean', nullable: false };
    case 'prev':
    case 'next':
      return { ...item, nullable: true } as ValueType;
  }
}

function typeOfField(description: unknown): ValueType {
  if (typeof description === 'string') {
    return scalarType(description);
  }
  if (Array.isArray(description)) {
    const [item] = description as unknown[];
    return { kind: 'array', nullable: false, item: () => typeOfField(item) };
  }
  if (isPlainObject(description)) {
    const values = readField(description, DICTIONARY_KEY);
    return values === undefined
      ? objectType(description)
      : dictionaryType(values);
  }
  throw invalidDescription();
}

function scalarType(description: string): ValueType {
  const [, kind, optional] = SCALAR.exec(description) ?? [];
  if (!kind) {
    throw invalidDescription();
  }
  return { kind: kind as ScalarKind, nullable: optional !== undefined };
}

function objectType(fields: Readonly<Record<string, unknown>>): ValueType {
  return {
    kind: 'object',
    nullable: false,
    field: (name) => {
      const description = readField(fields, name);
      return description === undefined ? undefined : typeOfField(description);
    },
  };
}

/** Any key may be asked for, so a single value may always be missing. */
function dictionaryType(description: unknown): ValueType {
  const values = () => typeOfField(description);
  return {
    kind: 'object',
    nullable: false,
    field: () => ({ ...values(), nullable: true }) as ValueType,
    values,
  };
}

function invalidDescription(): Failure {
  return new Failure(
    'invalid-input',
    'A field type must be like `number`, `string?`, a list of one type or an object',
  );
}

import { invalidInput, type Failure } from '../base/failure';
import { limitsOf, type LimitOptions } from '../base/limits';
import { isPlainObject, readField } from '../base/plain-data';
import type { Origin } from '../syntax/ast';
import type { ScalarKind, ValueType } from '../values/kinds';
import type { TypeSource } from '../check/type-source';
import { oncePerOrigin, Surroundings, type Steps } from './surroundings';

/**
 * The types of fields as plain data:
 * `{ price: 'number', note: 'text?', tags: ['text'], size: { width: 'integer' },
 * rates: { '[*]': 'number' }, customer: { '?': { name: 'text' } } }`.
 * A `?` marks what may be null or absent, `[*]` the values of a dictionary, `unsupported` a
 * field that is there but cannot be read by a formula.
 */
export type FieldDescription =
  | ScalarKind
  | `${ScalarKind}?`
  | 'unsupported'
  | readonly [FieldDescription]
  | { readonly [name: string]: FieldDescription };

const DICTIONARY = '[*]';
const NULLABLE = '?';

const SCALAR = /^(integer|number|text|boolean)(\?)?$/;

/** `field` tells where the formula is, such as `orders[*].total`; in the row when absent. */
export function fieldTypes(
  fields: { readonly [name: string]: FieldDescription },
  field?: string,
  options?: LimitOptions,
): TypeSource {
  return typesIn(() => typeFrom(fields), field, options);
}

export interface TypesOptions extends LimitOptions {
  /**
   * The type of `@referrers(table.path)`: a list marked `outside`, or `undefined` when no such link
   * leads to this row. With `sort` they are wanted by that field: the mark has to tell it to
   * `outside`.
   */
  referrers?(table: string, path: Steps, sort?: string): ValueType | undefined;
}

/** The same for a row that the host describes itself, with links to other rows in it. */
export function typesOf(
  row: ValueType,
  field?: string,
  options?: TypesOptions,
): TypeSource {
  return typesIn(() => row, field, options);
}

function typesIn(
  rowType: () => ValueType,
  field: string | undefined,
  options: TypesOptions | undefined,
): TypeSource {
  let around: Surroundings | undefined;
  const typeOf = oncePerOrigin((origin) => {
    around ??= Surroundings.at(field, limitsOf(options));
    return origin.kind === 'referrers'
      ? options?.referrers?.(origin.table, origin.path, origin.sort)
      : typeIn(rowType(), around, origin);
  });

  return { field, typeOf };
}

function typeIn(
  row: ValueType,
  around: Surroundings,
  origin: Origin,
): ValueType | undefined {
  if (origin.kind === 'position') {
    return positionType(row, around, origin);
  }
  if (origin.kind === 'neighbour') {
    const list = typeAt(row, around.enclosing(origin)?.container);
    return list?.kind === 'list' ? list.item?.() : undefined;
  }
  const type = typeAt(row, around.pathTo(origin));
  return type && { ...type, nullable: false };
}

export function typeAt(
  row: ValueType,
  path: Steps | undefined,
): ValueType | undefined {
  return path?.reduce<ValueType | undefined>(
    (type, step) =>
      step.kind === 'field' ? type?.field?.(step.name) : type?.item?.(),
    row,
  );
}

function positionType(
  row: ValueType,
  around: Surroundings,
  origin: Extract<Origin, { kind: 'position' }>,
): ValueType | undefined {
  const container = typeAt(row, around.enclosing(origin)?.container)?.kind;
  switch (origin.word) {
    case 'index':
      return container === 'list' ? scalar('integer') : undefined;
    case 'key':
      return container === 'dictionary' ? scalar('text') : undefined;
    case 'count':
      return container && scalar('integer');
  }
}

function scalar(kind: ScalarKind): ValueType {
  return { kind, nullable: false };
}

function typeFrom(description: unknown): ValueType {
  if (description === 'unsupported') {
    return { kind: 'unsupported', nullable: false };
  }
  if (typeof description === 'string') {
    const [, kind, optional] = SCALAR.exec(description) ?? [];
    if (!kind) {
      throw invalidDescription();
    }
    return { kind: kind as ScalarKind, nullable: optional !== undefined };
  }
  if (Array.isArray(description)) {
    const [item] = description as unknown[];
    return { kind: 'list', nullable: false, item: () => typeFrom(item) };
  }
  if (!isPlainObject(description)) {
    throw invalidDescription();
  }
  const present = readField(description, NULLABLE);
  if (present !== undefined) {
    return { ...typeFrom(present), nullable: true };
  }
  const values = readField(description, DICTIONARY);
  return values === undefined
    ? objectType(description)
    : { kind: 'dictionary', nullable: false, item: () => typeFrom(values) };
}

function objectType(fields: Readonly<Record<string, unknown>>): ValueType {
  return {
    kind: 'object',
    nullable: false,
    field: (name) => {
      const description = readField(fields, name);
      return description === undefined ? undefined : typeFrom(description);
    },
  };
}

function invalidDescription(): Failure {
  return invalidInput(
    'A field type must be like `number`, `text?`, a list of one type or an object',
  );
}

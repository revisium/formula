export type ScalarKind = 'integer' | 'number' | 'text' | 'boolean';

export type ValueKind =
  | ScalarKind
  | 'object'
  | 'list'
  | 'dictionary'
  | 'null'
  /** There is such a field, but formulas cannot read it. */
  | 'unsupported';

export interface ValueType {
  /** `null` for what is always null: it fits wherever a value may be missing. */
  readonly kind: ValueKind;
  readonly nullable: boolean;
  /**
   * The data here is not in the row: the host gives it. Any value of the host, such as the table a
   * link leads to; it comes back in the legs of a read and in the calls of `outside`.
   */
  readonly outside?: unknown;
  /** Given by an object; `undefined` when there is no such field. */
  field?(name: string): ValueType | undefined;
  /** Given by a list and a dictionary: the type of their every item. */
  item?(): ValueType;
}

const KIND_NAMES: Readonly<Record<ValueKind, string>> = {
  integer: 'a whole number',
  number: 'a number',
  text: 'text',
  boolean: 'a true/false value',
  object: 'an object',
  list: 'a list',
  dictionary: 'a dictionary',
  null: 'null',
  unsupported: 'of a type formulas cannot read',
};

export function nameOfKind(kind: ValueKind): string {
  return KIND_NAMES[kind];
}

export const NULL_TYPE: ValueType = { kind: 'null', nullable: true };

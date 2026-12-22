import type { Origin } from '../syntax/ast';
import type { Spend } from '../syntax/limits';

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
  /** Given by an object; `undefined` when there is no such field. */
  field?(name: string): ValueType | undefined;
  /** Given by a list and a dictionary: the type of their every item. */
  item?(): ValueType;
}

/** What a formula has made sure of, as formulas: `coupon` is not null, `@index != 0` is true. */
export type Facts = ReadonlySet<string>;

export interface TypeSource {
  /** Where the formula is, such as `orders[*].total`: tells the paths of its reads. */
  readonly field?: string;
  /** `undefined` when there is no such place around the formula. */
  typeOf(origin: Origin, facts: Facts): ValueType | undefined;
}

export interface ValueSource {
  /**
   * Asked once for each origin in an evaluation. `undefined` and null both read as null;
   * `failedRead` tells of a value that is an error. `spend` takes the steps of work that a read
   * needs beyond a constant time.
   */
  read(origin: Origin, spend?: Spend): unknown;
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

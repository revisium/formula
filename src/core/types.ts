export type ScalarKind = 'number' | 'string' | 'boolean';

export const SCALAR_KINDS: readonly ScalarKind[] = [
  'number',
  'string',
  'boolean',
];

export interface ScalarType {
  readonly kind: ScalarKind;
  readonly nullable: boolean;
}

/** The type of what is always null; it fits wherever a value may be missing. */
export interface NullType {
  readonly kind: 'null';
  readonly nullable: true;
}

export interface ArrayType {
  readonly kind: 'array';
  readonly nullable: boolean;
  item(): ValueType;
}

export interface ObjectType {
  readonly kind: 'object';
  readonly nullable: boolean;
  /** `undefined` when there is no such field. */
  field(name: string): ValueType | undefined;
  /** Given by a dictionary: the type of its every value, read by `{*}`. */
  values?(): ValueType;
}

export type ValueType = ScalarType | NullType | ArrayType | ObjectType;

export type ValueKind = ValueType['kind'];

export type ContextTokenName =
  | 'index'
  | 'length'
  | 'first'
  | 'last'
  | 'prev'
  | 'next';

/** Where a read of a formula starts; the steps after it follow from the value there. */
export type Place =
  | { readonly origin: 'current' | 'root'; readonly name: string }
  | {
      readonly origin: 'parent';
      /** How many `../` stand before the name. */
      readonly levels: number;
      readonly name: string;
    }
  | {
      readonly origin: 'context';
      readonly token: ContextTokenName;
      /** How many `parent.` stand before the token, or the outermost array. */
      readonly level: number | 'root';
    };

export interface TypeSource {
  /** `undefined` when nothing can be read there. */
  typeOf(place: Place): ValueType | undefined;
}

export interface ValueSource {
  /** `undefined` and null both read as an empty value. */
  read(place: Place): unknown;
}

const KIND_NAMES: Readonly<Record<ValueKind, string>> = {
  number: 'a number',
  string: 'text',
  boolean: 'a true/false value',
  null: 'null',
  array: 'a list',
  object: 'an object',
};

export function nameOfKind(kind: ValueKind): string {
  return KIND_NAMES[kind];
}

export const NULL_TYPE: NullType = { kind: 'null', nullable: true };

export function isScalar(type: ValueType): type is ScalarType {
  return isScalarKind(type.kind);
}

export function isScalarKind(kind: string): kind is ScalarKind {
  return (SCALAR_KINDS as readonly string[]).includes(kind);
}

/** Below what is always null there is nothing but null. */
export function itemTypeOf(type: ValueType): ValueType {
  return type.kind === 'array' ? type.item() : NULL_TYPE;
}

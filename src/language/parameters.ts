import type { ValueKind } from '../values/kinds';

export interface Parameter {
  readonly kinds: readonly ValueKind[];
  /** As a message calls it. */
  readonly name: string;
  /** Takes a value for each item, written with `[*]`. */
  readonly isList?: true;
  /** All such arguments of one call are of one kind. */
  readonly isShared?: true;
  /** Whether `null` may be written there. */
  readonly takesNull?: true;
  readonly range?: readonly [least: number, most: number];
  /** What to do about an argument of another kind. */
  readonly hints?: Partial<Readonly<Record<ValueKind, string>>>;
}

const takes = (name: string, ...kinds: ValueKind[]): Parameter => ({
  name,
  kinds,
});

export const NUMBER = takes('a number', 'integer', 'number');
export const INTEGER = takes('a whole number', 'integer');
export const TEXT = takes('text', 'text');
export const BOOLEAN = takes('a true/false value', 'boolean');
export const SCALAR = takes(
  'a number, text or true/false',
  ...(['integer', 'number', 'text', 'boolean'] as const),
);
export const SAME: Parameter = { ...SCALAR, isShared: true };
export const ORDERED: Parameter = {
  ...takes('a number or text', 'integer', 'number', 'text'),
  isShared: true,
};
export const RESULT: Parameter = { ...SAME, takesNull: true };
export const ROUNDED: Parameter = { ...INTEGER, range: [-15, 15] };
export const DECIMALS: Parameter = { ...INTEGER, range: [0, 15] };
const CONTAINERS = ['object', 'list', 'dictionary'] as const;
export const DICTIONARY = takes('a dictionary', 'dictionary');
export const ANYTHING = takes('a value', ...SCALAR.kinds, ...CONTAINERS);
export const COUNTABLE: Parameter = {
  ...takes(
    'items of a list that are not true/false',
    ...ORDERED.kinds,
    ...CONTAINERS,
  ),
  isList: true,
};

export const TEMPLATE_HINT = 'text is joined in a template: `"{a}{b}"`';

function listOf(parameter: Parameter, name: string): Parameter {
  return { ...parameter, isList: true, name };
}

export const NUMBERS = listOf(NUMBER, 'numbers of a list');
export const TEXTS = listOf(TEXT, 'texts of a list');
export const PAIR = [TEXT, TEXT];
export const VALUES = listOf(SAME, 'values of a list');

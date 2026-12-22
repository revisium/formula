import { nameOfKind, type ValueKind } from '../values/kinds';
import { MOST_DIGITS } from '../values/numbers';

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

/** Takes values of one kind; a whole number is a number too. */
export function parameterOf(kind: ValueKind): Parameter {
  const kinds: ValueKind[] = kind === 'number' ? ['integer', kind] : [kind];
  return takes(nameOfKind(kind), ...kinds);
}

export const NUMBER = parameterOf('number');
export const INTEGER = parameterOf('integer');
export const TEXT = parameterOf('text');
export const BOOLEAN = parameterOf('boolean');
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
export const ROUNDED: Parameter = {
  ...INTEGER,
  range: [-MOST_DIGITS, MOST_DIGITS],
};
export const DECIMALS: Parameter = { ...INTEGER, range: [0, MOST_DIGITS] };
const CONTAINERS = ['object', 'list', 'dictionary'] as const;
export const DICTIONARY = parameterOf('dictionary');
export const ANYTHING = takes('a value', ...SCALAR.kinds, ...CONTAINERS);
export const COUNTABLE: Parameter = {
  ...takes(
    'items of a list that are not true/false',
    ...ORDERED.kinds,
    ...CONTAINERS,
  ),
  isList: true,
};

function listOf(parameter: Parameter, name: string): Parameter {
  return { ...parameter, isList: true, name };
}

export const NUMBERS = listOf(NUMBER, 'numbers of a list');
export const TEXTS = listOf(TEXT, 'texts of a list');
export const PAIR = [TEXT, TEXT];
export const VALUES = listOf(SAME, 'values of a list');

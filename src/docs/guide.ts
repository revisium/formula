import type { Example } from './sample';

export interface GuideSection {
  readonly title: string;
  /** A word for programs that read the specification. */
  readonly name: string;
  readonly text: string;
  readonly examples: readonly Example[];
  /** The examples belong to an item of `items`, not to the root. */
  readonly isInItem?: true;
}

export const operators = {
  arithmetic: {
    '+': 'Adds numbers; joins text when either side is text',
    '-': 'Subtracts, or changes the sign',
    '*': 'Multiplies',
    '/': 'Divides',
    '%': 'The remainder',
    '^': 'Raises to a power, from the right',
  },
  comparison: {
    '==': 'Equal: values of one kind, or anything with `null`',
    '!=': 'Not equal',
    '>': 'Greater: two numbers or two texts',
    '<': 'Less',
    '>=': 'Greater or equal',
    '<=': 'Less or equal',
  },
  logical: {
    '&&': 'And',
    '||': 'Or',
    '!': 'Not',
  },
} as const;

/** The language in one page; the examples are run by the tests. */
export const guide: readonly GuideSection[] = [
  {
    title: 'Kinds of values',
    name: 'kinds',
    text: 'A value is a number, text, true/false, a list or an object. Kinds are never converted silently: `tonumber`, `tostring` and `toboolean` do it in the open. A formula gives a single value, never a list or an object.',
    examples: [
      ['price * quantity', '300'],
      ['price * name', 'type-mismatch'],
      ['name == 5', 'type-mismatch'],
      ['tags', 'not-scalar'],
    ],
  },
  {
    title: 'Joining text',
    name: 'text',
    text: '`+` joins when either side is text; numbers and true/false are written as text there.',
    examples: [
      ['name + " x" + quantity', '"Ann x3"'],
      ['price + quantity + " in all"', '"103 in all"'],
    ],
  },
  {
    title: 'Empty gives empty',
    name: 'empty_values',
    text: 'A computation with an empty value (`null`) gives an empty value. `coalesce`, `isnull` and `== null` are the ways out. Functions of lists skip empty items.',
    examples: [
      ['note + "!"', 'null'],
      ['coalesce(note, "none")', '"none"'],
      ['note == null', 'true'],
    ],
  },
  {
    title: 'Problems and errors',
    name: 'problems',
    text: 'What is wrong is returned, never thrown: a reason code, a message for the author and the offset in the text. Reasons such as `syntax`, `unknown-field`, `unknown-function`, `arity` and `type-mismatch` are found before any row is read; `division-by-zero`, `non-finite`, `invalid-value` and `limit` depend on the row.',
    examples: [
      ['price * colour', 'unknown-field'],
      ['price / stock', 'division-by-zero'],
      ['round(price', 'syntax'],
    ],
  },
  {
    title: 'Fields and paths',
    name: 'paths',
    text: 'A bare name reads the object the formula belongs to. A name that is not a plain word is quoted in brackets. An index counts from 0, a negative one from the end.',
    examples: [
      ['size.width', '2'],
      ['["unit-price"] * 2', '10'],
      ['items[0].price', '10'],
      ['items[-1].price', '20'],
    ],
  },
  {
    title: 'Lists and dictionaries',
    name: 'collections',
    text: '`[*]` goes through every item of a list and `{*}` through every value of a dictionary. Operators work item by item along one list; a function takes the whole.',
    examples: [
      ['sum(items[*].price)', '30'],
      ['max(items[*].price * 2)', '40'],
      ['sum(rates{*})', '3'],
    ],
  },
  {
    title: 'Formulas inside a list',
    name: 'list_context',
    text: '`/name` reads from the root and `../name` from the enclosing object. `#index`, `#length`, `#first` and `#last` tell the position; `@prev` and `@next` are the neighbours, empty at the ends. `parent.` before a token goes one list out, `root.` to the outermost one.',
    isInItem: true,
    examples: [
      ['price * /quantity', '60'],
      ['price * ../quantity', '60'],
      ['#index + 1', '2'],
      ['#first ? price : @prev.price + price', '30'],
      ['@next.price', 'null'],
    ],
  },
];

export const schemaUsage = {
  structure:
    '{ "x-formula": { "version": 1, "expression": "..." }, "readOnly": true }',
  fieldTypes: ['string', 'number', 'boolean'],
  rules: [
    'Add x-formula to string, number or boolean fields',
    'A field with x-formula is computed, so it must be readOnly: true',
    'The formula must give the kind of its field',
    'A formula must not depend on itself, directly or through other formulas',
  ],
};

import type { Example } from './sample';

export interface GuideSection {
  readonly title: string;
  /** A word for programs that read the specification. */
  readonly name: string;
  readonly text: string;
  readonly examples: readonly Example[];
  /** The examples belong to an item of `items`, not to the row. */
  readonly isInItem?: true;
}

export const operators = {
  arithmetic: {
    '+': 'Adds numbers; text is joined by a template: `"{a} {b}"`',
    '-': 'Subtracts, or changes the sign',
    '*': 'Multiplies',
    '/': 'Divides; always gives a number, never a whole one',
    '%': 'The remainder, with the sign of the divisor',
    '^': 'Raises to a power; two in a row need parentheses',
  },
  comparison: {
    '==': 'Equal: two values of one kind',
    '!=': 'Not equal',
    '<': 'Less: two numbers or two texts',
    '<=': 'Less or equal',
    '>': 'Greater',
    '>=': 'Greater or equal',
  },
  logical: {
    and: 'Whether all are true',
    or: 'Whether any is true',
    not: 'The opposite',
  },
} as const;

/** From the loosest to the tightest. */
export const precedence = [
  'or',
  'and',
  'not',
  '== != < <= > >=',
  '+ -',
  '* / %',
  '- (sign)',
  '^',
];

export const contextWords = {
  '@row': 'The whole row',
  '@parent': 'The object one level up; repeated for more: `@parent.@parent.x`',
  '@index': 'The position in the list, from 0',
  '@count': 'The size of the list or dictionary',
  '@key': 'The key in the dictionary',
  '@prev': 'The item before, null for the first one',
  '@next': 'The item after, null for the last one',
  '@outer':
    'Before the five words above: the same about the next list or dictionary out',
  '@referrers':
    'Rows of another table that link here: `@referrers(orders.customer)`; refused unless the host has them; `@referrers(orders.customer, paidAt)`: sorted by a field of theirs',
} as const;

/** The language in one page; the examples are run by the tests. */
export const guide: readonly GuideSection[] = [
  {
    title: 'Values',
    name: 'values',
    text: 'A formula computes one value from the row it belongs to: a whole number `12`, a number `1.5` or `1e-7`, text in `"…"` or `\'…\'`, `true` or `false`, or null. Nothing converts, except a value placed in a text; `number(text)` converts back.',
    examples: [
      ['price * qty', '37.5'],
      ['price * title', 'type-mismatch'],
      ['title == 5', 'type-mismatch'],
      ['number("2.5") * 2', '5'],
    ],
  },
  {
    title: 'Text',
    name: 'text',
    text: 'A text may hold values in braces, and any formula may stand there. This is the only way to join text. A number is written as short as it can be; `format(x, 2)` gives it two decimals. Literal braces are `\\{` and `\\}`; the other escapes are `\\"`, `\\\'`, `\\\\`, `\\n`, `\\t`, `\\r` and `\\u{1F600}`.',
    examples: [
      ['"{title}: {price * qty}"', '"Lamp: 37.5"'],
      ['"{upper(title)} \\{{qty}\\}"', '"LAMP {3}"'],
      ['"${format(price, 2)}"', '"$12.50"'],
      ['title + "!"', 'type-mismatch'],
    ],
  },
  {
    title: 'Fields',
    name: 'fields',
    text: '`price` is a field of the object the formula is in, `owner.name` goes inside an object. A name that is not a plain word goes in backticks. A link to another row is an object too: `customer.discount`, when the host has such rows.',
    examples: [
      ['owner.name', '"Ann Lee"'],
      ['`unit-price` * 2', '10'],
      ['owner.`first name`', '"Ann"'],
      ['colour', 'unknown-field'],
    ],
  },
  {
    title: 'Lists and dictionaries',
    name: 'collections',
    text: '`items[0]` is the first item, `items[-1]` the last one. An index may be computed; below 0 or past the end it is null and never counts from the end. `rates["USD"]` or `rates[currency]` is the entry of a dictionary with that key, null when there is none.',
    examples: [
      ['items[-1].price', '20'],
      ['rates[currency]', '1.5'],
      ['items[5].price', 'null'],
      ['items[stock - 1].price', 'null'],
    ],
  },
  {
    title: 'Each item',
    name: 'each_item',
    text: 'An expression that reads `[*]` is computed for each item, and an aggregate folds the results into one value. All `[*]` in one such expression must walk the same list. To pick a value use `first`, `min` or `max`, never `sum`.',
    examples: [
      ['sum(items[*].price * items[*].qty)', '40'],
      ['sum(if(items[*].gift, 0, items[*].price))', '10'],
      ['join("{items[*].sku} ×{items[*].qty}", ", ")', '"A1 ×2, B2 ×1"'],
      ['first(if(items[*].gift, items[*].sku, null))', '"B2"'],
      ['tags[*]', 'not-scalar'],
      ['sum(items[*].price * scores[*])', 'mixed-lists'],
    ],
  },
  {
    title: 'Where the formula is',
    name: 'place',
    text: '`@row.x` reads a field of the whole row and `@parent.x` one of the object a level up; lists and dictionaries are not levels. Inside a list, `@index` counts from 0, `@count` is the size, `@prev` and `@next` are the neighbours, null at the ends. Inside a dictionary there is `@key`. `@outer.@index` asks the same about the next list or dictionary out.',
    isInItem: true,
    examples: [
      ['price * @row.qty', '60'],
      ['price * @parent.qty', '60'],
      ['"{@index + 1} of {@count}"', '"2 of 2"'],
      ['if(@index == 0, price, price - @prev.price)', '10'],
      ['@next.price', 'null'],
    ],
  },
  {
    title: 'Operators',
    name: 'operators',
    text: 'Loosest first: `or`; `and`; `not`; `==` `!=` `<` `<=` `>` `>=`; `+` `-`; `*` `/` `%`; the minus sign; `^`. Where people disagree about the order, parentheses are asked for.',
    examples: [
      ['active and not (stock > 0)', 'true'],
      ['-7 % 3', '2'],
      ['-2 ^ 2', 'syntax'],
      ['(-2) ^ 2', '4'],
    ],
  },
  {
    title: 'Null',
    name: 'null_values',
    text: 'A missing or null value makes the result null. `isnull(x)` tests for it, `coalesce(x, y, …)` replaces it, `nullif(x, y)` makes a null of a value that means nothing. `false and x` is false and `true or x` is true whatever `x` is. Aggregates skip null items; of no items `sum` and `count` are 0, `join` is an empty text and the others are null.',
    examples: [
      ['"{note}!"', 'null'],
      ['coalesce(note, "none")', '"none"'],
      ['isnull(note)', 'true'],
      ['price / nullif(stock, 0)', 'null'],
      ['note == null', 'type-mismatch'],
    ],
  },
  {
    title: 'Problems and errors',
    name: 'problems',
    text: 'What is wrong is returned, never thrown: a reason code, a message that quotes the fragment and says what to write, and the offset in the text. Problems are found before any row is read; errors such as `division-by-zero` depend on the row, and `if` guards against them.',
    examples: [
      ['round(price', 'syntax'],
      ['price / stock', 'division-by-zero'],
      ['if(stock == 0, 0, price / stock)', '0'],
    ],
  },
];

export const schemaUsage = {
  structure:
    '{ "x-formula": { "version": 1, "expression": "..." }, "readOnly": true }',
  fieldTypes: ['string', 'number', 'integer', 'boolean'],
  rules: [
    'Add x-formula to string, number, integer or boolean fields',
    'A field with x-formula is computed, so it must be readOnly: true',
    'The formula must give the kind of its field; a whole number fits a number',
    'A formula must not depend on itself, directly or through other formulas',
  ],
};

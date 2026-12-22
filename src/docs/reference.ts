import type { ErrorReason, FormulaLimits, ProblemReason } from '../index';
import type { Example } from './sample';

export interface ReasonDoc {
  readonly meaning: string;
  /** Computed over the sample row; absent for what a formula alone cannot cause. */
  readonly example?: string;
}

const eitherWhen = {
  'invalid-value': {
    meaning: 'A value outside of what is allowed',
    example: 'format(price, 16)',
  },
  limit: {
    meaning: 'A limit is exceeded; the message names it',
  },
  'invalid-input': {
    meaning:
      'An argument of the call is wrong: the types, the values, `field` or the options',
  },
} satisfies Partial<Record<ProblemReason, ReasonDoc>>;

/** Found in the formula itself, before any row is read. */
export const problemReasons: Readonly<Record<ProblemReason, ReasonDoc>> = {
  syntax: { meaning: 'The text is not a formula', example: 'round(price' },
  'unknown-field': {
    meaning: 'No such field at that place',
    example: 'colour',
  },
  'unknown-function': { meaning: 'No such function', example: 'uper(title)' },
  'unknown-context': {
    meaning: 'An `@` word that does not exist or means nothing here',
    example: '@index',
  },
  arity: {
    meaning: 'A wrong number of arguments',
    example: 'if(active, 1)',
  },
  'unsupported-type': {
    meaning: 'A field declared `unsupported` is read',
  },
  'type-mismatch': {
    meaning: 'A value of the wrong kind',
    example: 'price * title',
  },
  'mixed-lists': {
    meaning: 'One expression walks two different lists',
    example: 'sum(items[*].price * scores[*])',
  },
  'not-scalar': {
    meaning: 'The formula gives an object, a list or a value for each item',
    example: 'owner',
  },
  unreachable: {
    meaning:
      'Only from `rename`: the moved field cannot be read from where the formula is',
  },
  cycle: {
    meaning: 'Only from `compileRow`: the formulas wait for one another',
  },
  ...eitherWhen,
};

/** Found when the formula is computed for a row. */
export const errorReasons: Readonly<Record<ErrorReason, ReasonDoc>> = {
  'division-by-zero': {
    meaning: '`/` or `%` by zero',
    example: 'price / stock',
  },
  'non-finite': {
    meaning: 'The result is not a finite number',
    example: 'ln(stock)',
  },
  'out-of-range': {
    meaning: 'A whole number beyond ±9,007,199,254,740,991',
    example: '9007199254740991 + qty',
  },
  'data-mismatch': {
    meaning: 'The row holds a value of another kind than declared',
  },
  upstream: {
    meaning:
      'The value read is itself an error: of another formula of the row, or given by `failedRead`',
  },
  ...eitherWhen,
  'invalid-value': {
    meaning: 'A value outside of what is allowed',
    example: 'number(title)',
  },
};

export const limitMeanings: Readonly<Record<keyof FormulaLimits, string>> = {
  sourceLength: 'Characters of a formula',
  nestingDepth:
    'Parentheses, brackets, calls, placeholders and prefix operators inside one another',
  treeNodes: 'Parts of a formula',
  stringLength: 'Characters of any text a formula builds',
  work: 'Steps of one check, evaluation or rename',
  fieldSegments:
    'Steps of a place given as `field`, or in the `moves` of `rename`',
  moves: 'Places moved by one `rename`',
  rowFormulas: 'Formulas given to one `compileRow`',
  rowSourceLength:
    'Characters of all the formulas given to one `compileRow`, with their places',
  rowValues: 'Values computed in one row',
  rowWork:
    'Steps of all the formulas of a row together, in one `compileRow` or one evaluation of the row',
};

const ofFormula = ['sourceLength', 'nestingDepth', 'treeNodes'] as const;

/** Which limits a call keeps; a test exceeds each of them in each call. */
export const limitsOfCalls = {
  parse: ofFormula,
  check: [...ofFormula, 'work', 'fieldSegments'],
  compile: [...ofFormula, 'work', 'fieldSegments'],
  'formula.evaluate': ['stringLength', 'work'],
  run: [...ofFormula, 'stringLength', 'work', 'fieldSegments'],
  fieldTypes: ['fieldSegments'],
  typesOf: ['fieldSegments'],
  jsonValues: ['fieldSegments'],
  dependencies: [...ofFormula, 'fieldSegments'],
  rename: [...ofFormula, 'work', 'fieldSegments', 'moves'],
  compileRow: [
    ...ofFormula,
    'work',
    'fieldSegments',
    'rowFormulas',
    'rowSourceLength',
    'rowWork',
  ],
  'document.evaluate': ['stringLength', 'work', 'rowValues', 'rowWork'],
} satisfies Record<string, readonly (keyof FormulaLimits)[]>;

export interface Price {
  readonly what: string;
  readonly steps: string;
  /** A formula over `pricedRow`, and all the steps of its evaluation. */
  readonly example: readonly [formula: string, steps: number];
  /** Where the formula of the example is, when not in the row. */
  readonly field?: string;
}

export const pricedFields = {
  n: 'integer',
  s: 'text',
  l: ['integer'],
  d: { '[*]': 'integer' },
} as const;

const TEXT_LENGTH = 640;
const LIST_LENGTH = 10;

export const pricedRow = {
  n: 7,
  s: 'x'.repeat(TEXT_LENGTH),
  l: Array.from({ length: LIST_LENGTH }, () => 1),
  d: { a: 1 },
};

export const prices: readonly Price[] = [
  {
    what: 'A field',
    steps: '1, and 1 for each name or bracket of its path',
    example: ['n', 2],
  },
  {
    what: 'The place of the formula, `field`',
    steps:
      '1 for each of its steps, once for each start of a path: own, `@row`, `@prev`',
    example: ['n', 4],
    field: 'l[0]',
  },
  {
    what: 'An operator, a function, a text with values',
    steps:
      '1, and 1 for each operand, argument or part of the text, plain or a value',
    example: ['1 + 1', 3],
  },
  {
    what: '`if`, `coalesce`, `isnull`',
    steps: '1 for each condition or value tried',
    example: ['if(true, n, n + n)', 3],
  },
  {
    what: '`and`, `or`',
    steps: '1 for each operand, also for one that is skipped',
    example: ['true and true', 2],
  },
  {
    what: 'An item of a list, by `[*]`',
    steps:
      '1, and the expression for the item; `includes` stops at the first that is equal',
    example: ['sum(l[*])', 24],
  },
  {
    what: 'A key of a dictionary, by `[*]`, `keys` or `@count`',
    steps: '10, and 1 for each comparison of two keys in sorting',
    example: ['sum(d[*])', 15],
  },
  {
    what: 'A number placed in a text',
    steps: '10',
    example: ['"{n}"', 14],
  },
  {
    what: 'A text built, or its characters counted',
    steps: '1 for 16 characters',
    example: ['length(s)', 44],
  },
  {
    what: '`upper`, `lower`',
    steps: '1 for 8 characters',
    example: ['upper(s)', 84],
  },
  {
    what: '`contains`, `find`, `replace`',
    steps:
      '1 for 4 characters of the text and of the part; `replace` also for each occurrence and the text built',
    example: ['contains(s, "y")', 165],
  },
  {
    what: '`==`, `!=`, `includes`, `trim`, `startswith`, `endswith`',
    steps: '1 for 64 characters',
    example: ['s == s', 17],
  },
  {
    what: '`<`, `<=`, `>`, `>=` of two texts',
    steps: '1 for 16 characters that are the same in both',
    example: ['s < s', 47],
  },
  { what: '`round`', steps: '20', example: ['round(1.5)', 22] },
  {
    what: '`format`',
    steps: '30, and the text built',
    example: ['format(1.5, 2)', 33],
  },
  {
    what: '`number`',
    steps: '10, and 1 for 64 characters',
    example: ['number("12")', 12],
  },
];

export interface Mistake {
  readonly written: string;
  readonly meant: Example;
}

/** What is refused with a message that helps; the message is taken from the library. */
export const mistakes: readonly Mistake[] = [
  { written: 'title + "!"', meant: ['"{title}!"', '"Lamp!"'] },
  { written: 'unit-price * 2', meant: ['`unit-price` * 2', '10'] },
  { written: 'title = "Lamp"', meant: ['title == "Lamp"', 'true'] },
  { written: 'note == null', meant: ['isnull(note)', 'true'] },
  { written: 'note ?? "none"', meant: ['coalesce(note, "none")', '"none"'] },
  {
    written: 'active ? "yes" : "no"',
    meant: ['if(active, "yes", "no")', '"yes"'],
  },
  {
    written: 'active && qty > 2',
    meant: ['active and qty > 2', 'true'],
  },
  { written: '1 < qty < 5', meant: ['1 < qty and qty < 5', 'true'] },
  { written: '-qty ^ 2', meant: ['-(qty ^ 2)', '-9'] },
  { written: 'count(items)', meant: ['count(items[*])', '2'] },
  { written: 'sum(items.price)', meant: ['sum(items[*].price)', '30'] },
  { written: 'tags[*]', meant: ['join(tags[*], ", ")', '"new, sale"'] },
  { written: 'length(tags)', meant: ['count(tags[*])', '2'] },
  {
    written: 'count(items[*].gift)',
    meant: ['sum(if(items[*].gift, 1, 0))', '1'],
  },
  { written: 'rates.EUR', meant: ['rates["EUR"]', '1.5'] },
  { written: 'owner["name"]', meant: ['owner.name', '"Ann Lee"'] },
  { written: 'tags[qty / 3]', meant: ['tags[floor(qty / 3)]', '"sale"'] },
  { written: 'Upper(title)', meant: ['upper(title)', '"LAMP"'] },
  { written: 'left(title, 2)', meant: ['substring(title, 0, 2)', '"La"'] },
];

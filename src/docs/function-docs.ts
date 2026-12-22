import type { Example } from './sample';

export type FunctionGroup =
  | 'string'
  | 'numeric'
  | 'boolean'
  | 'array'
  | 'conversion'
  | 'conditional';

export interface FunctionDoc {
  readonly group: FunctionGroup;
  readonly description: string;
  readonly examples: readonly Example[];
}

const inGroup =
  (group: FunctionGroup) =>
  (description: string, ...examples: Example[]): FunctionDoc => ({
    group,
    description,
    examples,
  });

const string = inGroup('string');
const numeric = inGroup('numeric');
const boolean = inGroup('boolean');
const array = inGroup('array');
const conversion = inGroup('conversion');
const conditional = inGroup('conditional');

/** What the function table cannot tell: what each function is for. */
export const functionDocs: Readonly<Record<string, FunctionDoc>> = {
  concat: string('Joins values into one text', [
    'concat(name, " x", quantity)',
    '"Ann x3"',
  ]),
  upper: string('Writes a text in upper case', ['upper(name)', '"ANN"']),
  lower: string('Writes a text in lower case', ['lower(name)', '"ann"']),
  trim: string('Removes the spaces around a text', ['trim("  a ")', '"a"']),
  left: string('The first characters of a text', [
    'left("formula", 4)',
    '"form"',
  ]),
  right: string('The last characters of a text', [
    'right("formula", 3)',
    '"ula"',
  ]),
  replace: string('Replaces the first occurrence, taken literally', [
    'replace("a-b-c", "-", "+")',
    '"a+b-c"',
  ]),
  replaceall: string('Replaces every occurrence, taken literally', [
    'replaceall("a-b-c", "-", "+")',
    '"a+b+c"',
  ]),
  join: string('Joins the texts of a list, with `,` between them by default', [
    'join(tags, " | ")',
    '"new | sale"',
  ]),
  contains: string('Whether a text has another one inside', [
    'contains(name, "nn")',
    'true',
  ]),
  startswith: string('Whether a text begins with another one', [
    'startswith(name, "A")',
    'true',
  ]),
  endswith: string('Whether a text ends with another one', [
    'endswith(name, "A")',
    'false',
  ]),
  length: string(
    'Counts the characters of a text or the items of a list, empty items too',
    ['length(name)', '3'],
    ['length(items)', '2'],
  ),
  round: numeric(
    'Rounds to so many decimal digits, 0 by default; a half goes away from zero',
    ['round(1.005, 2)', '1.01'],
    ['round(-2.5)', '-3'],
    ['round(1234, -2)', '1200'],
  ),
  floor: numeric('The whole number below', ['floor(-1.5)', '-2']),
  ceil: numeric('The whole number above', ['ceil(1.2)', '2']),
  abs: numeric('The number without its sign', ['abs(-5)', '5']),
  sign: numeric('-1, 0 or 1', ['sign(-5)', '-1']),
  sqrt: numeric(
    'The square root',
    ['sqrt(16)', '4'],
    ['sqrt(-1)', 'non-finite'],
  ),
  pow: numeric('A power, the same as `^`', ['pow(2, 10)', '1024']),
  exp: numeric('The power of e', ['exp(0)', '1']),
  log: numeric(
    'The natural logarithm',
    ['log(1)', '0'],
    ['log(0)', 'non-finite'],
  ),
  log10: numeric('The decimal logarithm', ['log10(1000)', '3']),
  min: numeric(
    'The least of the numbers, or of the items of a list',
    ['min(price, quantity)', '3'],
    ['min(scores)', '3'],
  ),
  max: numeric(
    'The greatest of the numbers, or of the items of a list',
    ['max(price, quantity)', '100'],
    ['max(items[*].price)', '20'],
  ),
  and: boolean('Whether all the values are true, the same as `&&`', [
    'and(active, stock > 0)',
    'false',
  ]),
  or: boolean('Whether any of the values is true, the same as `||`', [
    'or(active, stock > 0)',
    'true',
  ]),
  not: boolean('The opposite, the same as `!`', ['not(active)', 'false']),
  includes: array('Whether a list has the value among its items', [
    'includes(tags, "sale")',
    'true',
  ]),
  sum: array(
    'Adds the items up, empty ones skipped; 0 for an empty list',
    ['sum(scores)', '8'],
    ['sum(items[*].price * items[*].quantity)', '40'],
  ),
  avg: array('The average of the items, empty ones skipped', [
    'avg(scores)',
    '4',
  ]),
  count: array('How many items are not empty', ['count(tags)', '2']),
  first: array('The first item', ['first(items).price', '10']),
  last: array('The last item', ['last(tags)', '"sale"']),
  tostring: conversion('Writes a value as text', ['tostring(price)', '"100"']),
  tonumber: conversion(
    'Reads a number written as text',
    ['tonumber("1.5")', '1.5'],
    ['tonumber("abc")', 'invalid-value'],
  ),
  toboolean: conversion(
    'Reads the text `true` or `false`',
    ['toboolean("false")', 'false'],
    ['toboolean("yes")', 'invalid-value'],
  ),
  if: conditional('Chooses one of two values, the same as `? :`', [
    'if(stock > 0, "in stock", "sold out")',
    '"sold out"',
  ]),
  coalesce: conditional('The first value that is not empty', [
    'coalesce(note, "none")',
    '"none"',
  ]),
  isnull: conditional('Whether the value is empty', ['isnull(note)', 'true']),
};

/** Where the table alone would mislead. */
export const emptyRules: Readonly<Record<string, string>> = {
  and: 'null when no value is false and any is null',
  or: 'null when no value is true and any is null',
  if: 'null when the condition or the chosen value is null',
};

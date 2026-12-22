import type { Form } from '../language/form';
import { functionTable } from '../language/functions';
import type { Example } from './sample';

export type FunctionGroup =
  | 'text'
  | 'numbers'
  | 'lists'
  | 'choice'
  | 'conversion';

interface FunctionDoc {
  readonly group: FunctionGroup;
  readonly description: string;
  readonly examples: readonly Example[];
  /** Said here when the way to call it does not tell. */
  readonly empty?: string;
}

const inGroup =
  (group: FunctionGroup) =>
  (description: string, ...examples: Example[]): FunctionDoc => ({
    group,
    description,
    examples,
  });

const text = inGroup('text');
const numbers = inGroup('numbers');
const lists = inGroup('lists');
const choice = inGroup('choice');
const conversion = inGroup('conversion');

/** What the function table cannot tell: what each function is for. */
export const functionDocs: Readonly<Record<string, FunctionDoc>> = {
  if: {
    ...choice(
      'The value after the first condition that is true, or the last one',
      ['if(qty > 2, "many", "few")', '"many"'],
      ['if(qty > 5, "many", qty > 2, "some", "few")', '"some"'],
    ),
    empty: 'null when a condition reached or the value chosen is null',
  },
  isnull: choice('Whether a value is missing', ['isnull(note)', 'true']),
  coalesce: choice('The first value that is not null', [
    'coalesce(note, title)',
    '"Lamp"',
  ]),
  nullif: {
    ...choice(
      'The value, or null when it equals the second one',
      ['nullif(title, "")', '"Lamp"'],
      ['price / nullif(stock, 0)', 'null'],
    ),
    empty: 'null when any argument is null',
  },
  round: numbers(
    'Rounds to a whole number, or to so many decimal digits; a half goes away from zero',
    ['round(-2.5)', '-3'],
    ['round(1.005, 2)', '1.01'],
    ['round(1234, -2)', '1200'],
  ),
  floor: numbers('The whole number below', ['floor(-1.5)', '-2']),
  ceil: numbers('The whole number above', ['ceil(1.2)', '2']),
  abs: numbers('The number without its sign', ['abs(-5)', '5']),
  sqrt: numbers(
    'The square root',
    ['sqrt(16)', '4'],
    ['sqrt(-1)', 'non-finite'],
  ),
  exp: numbers('The power of e', ['exp(0)', '1']),
  ln: numbers('The natural logarithm', ['ln(1)', '0'], ['ln(0)', 'non-finite']),
  log10: numbers('The decimal logarithm', ['log10(1000)', '3']),
  min: numbers(
    'The least of the items, or of the numbers given',
    ['min(scores[*])', '3'],
    ['min(price, qty)', '3'],
  ),
  max: numbers(
    'The greatest of the items, or of the numbers given',
    ['max(items[*].price)', '20'],
    ['max(price, qty)', '12.5'],
  ),
  length: text('Counts the characters', ['length(title)', '4']),
  upper: text('Writes in upper case', ['upper(title)', '"LAMP"']),
  lower: text('Writes in lower case', ['lower(title)', '"lamp"']),
  trim: text('Removes the spaces around', ['trim("  a ")', '"a"']),
  substring: text(
    'So many characters from a position counted from 0, or all to the end; a position below 0 is taken for 0',
    ['substring(title, 0, 2)', '"La"'],
    ['substring(title, 1)', '"amp"'],
  ),
  right: text('So many last characters', ['right(title, 2)', '"mp"']),
  find: {
    ...text(
      'The position of the first occurrence, counted from 0',
      ['find(title, "m")', '2'],
      ['find(title, "x")', 'null'],
    ),
    empty: 'null when any argument is null, and when there is no occurrence',
  },
  replace: text('Replaces every occurrence, taken literally', [
    'replace("a-b-c", "-", "+")',
    '"a+b+c"',
  ]),
  contains: text('Whether a text has another one inside', [
    'contains(title, "am")',
    'true',
  ]),
  startswith: text('Whether a text begins with another one', [
    'startswith(title, "La")',
    'true',
  ]),
  endswith: text('Whether a text ends with another one', [
    'endswith(title, "La")',
    'false',
  ]),
  number: conversion(
    'Reads a number written like `-12.5`, `007` or `1e3`',
    ['number("-12.5")', '-12.5'],
    ['number("abc")', 'invalid-value'],
  ),
  format: conversion(
    'Writes a number with exactly so many decimal digits, from 0 to 15, rounded as by `round`',
    ['format(price, 2)', '"12.50"'],
    ['format(1234.5, 0)', '"1235"'],
  ),
  sum: lists('Adds the items', ['sum(items[*].price)', '30']),
  avg: lists('The mean of the items', ['avg(scores[*])', '4']),
  count: lists('Counts the items that are not null', ['count(items[*])', '2']),
  join: lists('Joins the texts of the items, the separator between them', [
    'join(tags[*], ", ")',
    '"new, sale"',
  ]),
  includes: lists('Whether any item equals the value', [
    'includes(tags[*], "sale")',
    'true',
  ]),
  first: lists(
    'The first item that is not null',
    ['first(tags[*])', '"new"'],
    ['first(if(items[*].price > 10, items[*].sku, null))', '"B2"'],
  ),
  keys: lists('The keys of a dictionary, in the order of their characters', [
    'join(keys(rates), " ")',
    '"EUR USD"',
  ]),
};

const RESULTS: Readonly<Record<'numeric' | 'shared', string>> = {
  numeric: 'integer when all the numbers are, else number',
  shared: 'the kind of the values',
};

/** What a function gives, for each way to call it. */
export function resultOf(forms: readonly Form[]): string {
  return distinct(
    forms.map(({ result }) =>
      result === 'numeric' || result === 'shared' ? RESULTS[result] : result,
    ),
  );
}

export function signatureOf(forms: readonly Form[]): string {
  return distinct(forms.map((form) => form.text));
}

/** What a function makes of null values. */
export function emptyRuleOf(name: string, forms: readonly Form[]): string {
  return functionDocs[name]?.empty ?? distinct(forms.map(nullRuleOf));
}

function nullRuleOf({ nullable, parameterAt, takes }: Form): string {
  const isOverItems = parameterAt(0, 1).isList === true;
  if (nullable([false])) {
    return 'null items are skipped, null when there are no others';
  }
  if (isOverItems) {
    return takes(2)
      ? 'null items are skipped, null when the other argument is null'
      : 'null items are skipped';
  }
  if (!nullable([true])) {
    return 'never null';
  }
  return nullable([true, false])
    ? 'null when any argument is null'
    : 'null when every argument is null';
}

function distinct(texts: readonly string[]): string {
  return [...new Set(texts)].join(' or ');
}

export function functionsIn(group: FunctionGroup) {
  return [...functionTable]
    .filter(([name]) => functionDocs[name]?.group === group)
    .map(([name, forms]) => ({ name, forms }));
}

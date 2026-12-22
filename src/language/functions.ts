import { SLOW_OPERATION, type Budget } from '../base/budget';
import { frozen } from '../base/frozen';
import { countCharacters, right, substring } from '../values/characters';
import { isEqual } from '../values/comparison';
import { format, parseNumber, round } from '../values/numbers';
import {
  contains,
  endsWith,
  find,
  joined,
  lower,
  replaceEvery,
  startsWith,
  trim,
  upper,
} from '../values/text';
import { choose, firstPresent, isNull, keyOfItem } from './control';
import {
  ALWAYS_NULLABLE,
  form,
  NEVER_NULLABLE,
  strict,
  strictForm,
  type Build,
  type Form,
} from './form';
import {
  ANYTHING,
  BOOLEAN,
  COUNTABLE,
  DECIMALS,
  DICTIONARY,
  INTEGER,
  NUMBER,
  NUMBERS,
  PAIR,
  RESULT,
  ROUNDED,
  SAME,
  TEXT,
  TEXTS,
  VALUES,
} from './parameters';

/** Every partial sum is checked: beyond the exact numbers a later one cannot be right. */
const sum: Build = (args, finish, place) =>
  strict((_, items: number[]) =>
    items.reduce((total, item) => finish(total + item), 0),
  )(args, finish, place);

const average = (_: Budget, items: number[]) =>
  items.length === 0
    ? null
    : items.reduce((total, item) => total + item, 0) / items.length;

type Calculation = (...values: number[]) => number;

function extreme(name: string, choice: Calculation): Form[] {
  const best = (_: Budget, [first, ...others]: number[]) =>
    others.reduce<number | null>(
      (chosen, value) => choice(chosen as number, value),
      first ?? null,
    );
  return [
    strictForm(`${name}(list)`, [NUMBERS], 'numeric', best, ALWAYS_NULLABLE),
    strictForm(
      `${name}(a, b, …)`,
      [NUMBER, NUMBER],
      'numeric',
      (budget, ...values: number[]) => best(budget, values),
    ),
  ];
}

function ofNumber(
  text: string,
  result: Form['result'],
  calculate: Calculation,
): Form {
  return strictForm(text, [NUMBER], result, (_, value: number) =>
    calculate(value),
  );
}

/** The decimal digits of a number take the time of so many reads. */
const ROUNDING = 20;

function rounded(budget: Budget, value: number, digits?: number): number {
  budget.spend(ROUNDING);
  return round(value, digits);
}

function formatted(budget: Budget, value: number, digits: number): string {
  budget.spend(ROUNDING + SLOW_OPERATION);
  return joined(budget, [format(value, digits)]);
}

function numberIn(budget: Budget, text: string): number {
  budget.spend(SLOW_OPERATION);
  budget.spendOnText(text.length);
  return parseNumber(text);
}

const forms: readonly Form[] = [
  {
    ...form('if(condition, then, …, else)', [BOOLEAN], 'shared', choose),
    takes: (count) => count >= 3 && count % 2 === 1,
    parameterAt: (index, count) =>
      index % 2 === 0 && index < count - 1 ? BOOLEAN : RESULT,
  },
  form('isnull(x)', [ANYTHING], 'boolean', isNull, NEVER_NULLABLE),
  form('coalesce(a, b, …)', [SAME, SAME], 'shared', firstPresent, {
    nullable: (args) => args.every(Boolean),
  }),
  strictForm(
    'nullif(value, nothing)',
    [SAME, SAME],
    'shared',
    (budget, value, nothing) =>
      isEqual(budget, value, nothing) ? null : value,
    ALWAYS_NULLABLE,
  ),

  strictForm('round(x)', [NUMBER], 'integer', rounded),
  strictForm('round(x, digits)', [NUMBER, ROUNDED], 'number', rounded),
  ofNumber('floor(x)', 'integer', Math.floor),
  ofNumber('ceil(x)', 'integer', Math.ceil),
  ofNumber('abs(x)', 'numeric', Math.abs),
  ofNumber('sqrt(x)', 'number', Math.sqrt),
  ofNumber('exp(x)', 'number', Math.exp),
  ofNumber('ln(x)', 'number', Math.log),
  ofNumber('log10(x)', 'number', Math.log10),
  ...extreme('min', Math.min),
  ...extreme('max', Math.max),

  strictForm('length(text)', [TEXT], 'integer', countCharacters),
  strictForm('upper(text)', [TEXT], 'text', upper),
  strictForm('lower(text)', [TEXT], 'text', lower),
  strictForm('trim(text)', [TEXT], 'text', trim),
  strictForm('substring(text, start)', [TEXT, INTEGER], 'text', substring),
  strictForm(
    'substring(text, start, n)',
    [TEXT, INTEGER, INTEGER],
    'text',
    substring,
  ),
  strictForm('right(text, n)', [TEXT, INTEGER], 'text', right),
  strictForm('find(text, part)', PAIR, 'integer', find, ALWAYS_NULLABLE),
  strictForm(
    'replace(text, find, with)',
    [...PAIR, TEXT],
    'text',
    replaceEvery,
  ),
  strictForm('contains(text, part)', PAIR, 'boolean', contains),
  strictForm('startswith(text, part)', PAIR, 'boolean', startsWith),
  strictForm('endswith(text, part)', PAIR, 'boolean', endsWith),
  strictForm('number(text)', [TEXT], 'number', numberIn),
  strictForm('format(x, digits)', [NUMBER, DECIMALS], 'text', formatted),

  form('sum(list)', [NUMBERS], 'numeric', sum),
  strictForm('avg(list)', [NUMBERS], 'number', average, ALWAYS_NULLABLE),
  strictForm(
    'count(list)',
    [COUNTABLE],
    'integer',
    (_, items: unknown[]) => items.length,
  ),
  strictForm('join(list, separator)', [TEXTS, TEXT], 'text', joined),
  strictForm(
    'includes(list, value)',
    [VALUES, SAME],
    'boolean',
    (budget, items: unknown[], value) =>
      items.some((item) => isEqual(budget, item, value)),
  ),
  strictForm(
    'first(list)',
    [VALUES],
    'shared',
    (_, [first = null]: unknown[]) => first,
    ALWAYS_NULLABLE,
  ),
  form('keys(dictionary)', [DICTIONARY], 'text', keyOfItem, {
    ...NEVER_NULLABLE,
    isWalk: true,
  }),
];

const nameOf = ({ text }: Form) => text.slice(0, text.indexOf('('));

/** Every function by its name, with the ways to call it. */
export const functionTable: ReadonlyMap<string, readonly Form[]> = new Map(
  forms.map((each) => {
    const name = nameOf(each);
    return [name, frozen(forms.filter((other) => nameOf(other) === name))];
  }),
);

/** The table for hosts: whatever becomes of this copy, formulas keep their functions. */
export const formulaFunctions: ReadonlyMap<string, readonly Form[]> = new Map(
  functionTable,
);

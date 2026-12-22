import { frozen } from '../base/frozen';
import { SLOW_OPERATION, type Budget } from '../syntax/limits';
import {
  compareTexts,
  countCharacters,
  right,
  substring,
} from '../values/characters';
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
import type { ValueKind } from '../values/types';
import type { Evaluator } from '../evaluation/evaluation';
import { strict, type Build, type Form, type Parameter } from './operation';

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
const RESULT: Parameter = { ...SAME, takesNull: true };
const ROUNDED: Parameter = { ...INTEGER, range: [-15, 15] };
const DECIMALS: Parameter = { ...INTEGER, range: [0, 15] };
const CONTAINERS = ['object', 'list', 'dictionary'] as const;
const DICTIONARY = takes('a dictionary', 'dictionary');
const ANYTHING = takes('a value', ...SCALAR.kinds, ...CONTAINERS);
const COUNTABLE: Parameter = {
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

const NUMBERS = listOf(NUMBER, 'numbers of a list');
const TEXTS = listOf(TEXT, 'texts of a list');
const PAIR = [TEXT, TEXT];
const VALUES = listOf(SAME, 'values of a list');

type Options = Partial<Pick<Form, 'nullable' | 'isWalk'>>;

const ALWAYS_NULLABLE: Options = { nullable: () => true };
const NEVER_NULLABLE: Options = { nullable: () => false };

/** A `…` in the text of a form lets the last parameter take any number of arguments. */
export function form(
  text: string,
  parameters: readonly Parameter[],
  result: Form['result'],
  build: Build,
  options: Options = {},
): Form {
  const last = parameters.length - 1;
  const isOpen = text.includes('…');
  return {
    text,
    takes: (count) => (isOpen ? count > last : count === last + 1),
    parameterAt: (index) => parameters[Math.min(index, last)] as Parameter,
    result,
    nullable: (args) => args.some(Boolean),
    isWalk: false,
    build,
    ...options,
  };
}

/** A form that is computed from its values, and gives null when one of them is null. */
export function strictForm<Values extends unknown[]>(
  text: string,
  parameters: readonly Parameter[],
  result: Form['result'],
  apply: (budget: Budget, ...values: Values) => unknown,
  options?: Options,
): Form {
  return form(text, parameters, result, strict(apply), options);
}

/** Stops at the first argument that decides; a null leaves the result open. */
function decidedBy(decisive: boolean): Build {
  return (args) => (evaluation) => {
    evaluation.spend(args.length);
    let hasNull = false;
    for (const valueOf of args) {
      const value = valueOf(evaluation);
      if (value === decisive) {
        return decisive;
      }
      hasNull ||= value === null;
    }
    return hasNull ? null : !decisive;
  };
}

/** Of conditions and values in turn, with the last value for when no condition is true. */
const choose: Build = (args) => (evaluation) => {
  const last = args.length - 1;
  for (let index = 0; index < last; index += 2) {
    evaluation.spend(1);
    const isChosen = args[index]?.(evaluation);
    if (isChosen !== false) {
      return isChosen === null ? null : args[index + 1]?.(evaluation);
    }
  }
  return args[last]?.(evaluation);
};

const firstPresent: Build = (args) => (evaluation) => {
  for (const valueOf of args) {
    evaluation.spend(1);
    const value = valueOf(evaluation);
    if (value !== null) {
      return value;
    }
  }
  return null;
};

const isNull: Build =
  ([valueOf]) =>
  (evaluation) => {
    evaluation.spend(1);
    return (valueOf as Evaluator)(evaluation) === null;
  };

const keyOfItem: Build = () => (evaluation) => evaluation.key;

/** Every partial sum is checked: beyond the exact numbers a later one cannot be right. */
const sum: Build = (args, finish, place) =>
  strict((_, items: number[]) =>
    items.reduce((total, item) => finish(total + item), 0),
  )(args, finish, place);

const average = (_: Budget, items: number[]) =>
  items.length === 0
    ? null
    : items.reduce((total, item) => total + item, 0) / items.length;

export function isEqual(budget: Budget, one: unknown, other: unknown): boolean {
  if (typeof one === 'string') {
    budget.spendOnText(one.length);
  }
  return one === other;
}

/** Negative when the first value comes first. */
export function compare(
  budget: Budget,
  one: number | string,
  other: number | string,
): number {
  return typeof one === 'string'
    ? compareTexts(budget, one, other as string)
    : one - (other as number);
}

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

export const conjunction = decidedBy(false);
export const disjunction = decidedBy(true);

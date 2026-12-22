import { SLOW_OPERATION, type Budget } from '../syntax';
import { changeCase, contains, joined, replaceEvery } from './text';
import { compareTexts, countCharacters, substring } from './characters';
import type { Evaluator } from './evaluation';
import { decimalLog, naturalExp, naturalLog } from './math/exponentials';
import { parseNumber, round } from './numbers';
import { strict, type Build, type Form, type Parameter } from './operation';

export const NUMBER: Parameter = {
  kinds: ['integer', 'number'],
  name: 'a number',
};
export const INTEGER: Parameter = {
  kinds: ['integer'],
  name: 'a whole number',
};
export const TEXT: Parameter = { kinds: ['text'], name: 'text' };
export const BOOLEAN: Parameter = {
  kinds: ['boolean'],
  name: 'a true/false value',
};
export const SCALAR: Parameter = {
  kinds: ['integer', 'number', 'text', 'boolean'],
  name: 'a number, text or true/false',
};
export const SAME: Parameter = { ...SCALAR, isShared: true };
export const ORDERED: Parameter = {
  kinds: ['integer', 'number', 'text'],
  name: 'a number or text',
  isShared: true,
};
const RESULT: Parameter = { ...SAME, takesNull: true };
const DIGITS: Parameter = { ...INTEGER, range: [-15, 15] };
const DICTIONARY: Parameter = { kinds: ['dictionary'], name: 'a dictionary' };
const ANYTHING: Parameter = {
  kinds: [...SCALAR.kinds, 'object', 'list', 'dictionary'],
  name: 'a value',
};
const COUNTABLE: Parameter = {
  kinds: ['integer', 'number', 'text', 'object', 'list', 'dictionary'],
  name: 'items of a list that are not true/false',
  isList: true,
  hint: 'to count where a condition holds write `sum(if(…, 1, 0))`',
};

function listOf(parameter: Parameter, name: string): Parameter {
  return { ...parameter, isList: true, name };
}

const NUMBERS = listOf(NUMBER, 'numbers of a list');
const TEXTS = listOf(TEXT, 'texts of a list');
const VALUES = listOf(SAME, 'values of a list');

type Options = Partial<Pick<Form, 'nullable' | 'isWalk'>>;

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

function extreme(name: string, choice: (...values: number[]) => number) {
  const choose = ([first = 0, ...others]: number[]) =>
    others.reduce((best, value) => choice(best, value), first);
  const ofItems = (_: Budget, items: number[]) =>
    items.length === 0 ? null : choose(items);
  return [
    form(`${name}(list)`, [NUMBERS], 'numeric', strict(ofItems), {
      nullable: () => true,
    }),
    form(
      `${name}(a, b, …)`,
      [NUMBER, NUMBER],
      'numeric',
      strict((_, ...values: number[]) => choose(values)),
    ),
  ];
}

/** Slow ones are charged for the time they take. */
export function charged<Values extends unknown[]>(
  steps: number,
  calculate: (...values: Values) => unknown,
): Build {
  return strict((budget: Budget, ...values: Values) => {
    budget.spend(steps);
    return calculate(...values);
  });
}

function ofNumber(
  text: string,
  result: Form['result'],
  calculate: (value: number) => number,
  steps = 0,
): Form {
  return form(text, [NUMBER], result, charged(steps, calculate));
}

function ofTexts(
  text: string,
  result: Form['result'],
  apply: (budget: Budget, ...texts: string[]) => unknown,
): Form {
  const [, names = ''] = text.split('(');
  return form(
    text,
    names.split(',').map(() => TEXT),
    result,
    strict(apply),
  );
}

const forms: readonly Form[] = [
  {
    ...form('if(condition, then, …, else)', [BOOLEAN], 'shared', choose),
    takes: (count) => count >= 3 && count % 2 === 1,
    parameterAt: (index, count) =>
      index % 2 === 0 && index < count - 1 ? BOOLEAN : RESULT,
  },
  form('isnull(x)', [ANYTHING], 'boolean', isNull, { nullable: () => false }),
  form('coalesce(a, b, …)', [SAME, SAME], 'shared', firstPresent, {
    nullable: (args) => args.every(Boolean),
  }),

  ofNumber('round(x)', 'integer', (value) => round(value), 20),
  form('round(x, digits)', [NUMBER, DIGITS], 'number', charged(20, round)),
  ofNumber('floor(x)', 'integer', Math.floor),
  ofNumber('ceil(x)', 'integer', Math.ceil),
  ofNumber('abs(x)', 'numeric', Math.abs),
  ofNumber('sqrt(x)', 'number', Math.sqrt),
  ofNumber('exp(x)', 'number', naturalExp, SLOW_OPERATION),
  ofNumber('ln(x)', 'number', naturalLog, SLOW_OPERATION),
  ofNumber('log10(x)', 'number', decimalLog, SLOW_OPERATION),
  ...extreme('min', Math.min),
  ...extreme('max', Math.max),

  ofTexts('length(text)', 'integer', countCharacters),
  ofTexts(
    'upper(text)',
    'text',
    changeCase((text) => text.toUpperCase()),
  ),
  ofTexts(
    'lower(text)',
    'text',
    changeCase((text) => text.toLowerCase()),
  ),
  ofTexts('trim(text)', 'text', (budget, text = '') => {
    budget.spendOnText(text.length);
    return text.trim();
  }),
  form(
    'substring(text, start, n)',
    [TEXT, INTEGER, INTEGER],
    'text',
    strict(substring),
  ),
  ofTexts('replace(text, find, with)', 'text', replaceEvery),
  ofTexts('contains(text, part)', 'boolean', contains),
  ofTexts(
    'startswith(text, part)',
    'boolean',
    (budget, text = '', part = '') => {
      budget.spendOnText(part.length);
      return text.startsWith(part);
    },
  ),
  ofTexts('endswith(text, part)', 'boolean', (budget, text = '', part = '') => {
    budget.spendOnText(part.length);
    return text.endsWith(part);
  }),
  ofTexts('number(text)', 'number', (budget, text = '') => {
    budget.spend(SLOW_OPERATION);
    budget.spendOnText(text.length);
    return parseNumber(text);
  }),

  form('sum(list)', [NUMBERS], 'numeric', sum),
  form('avg(list)', [NUMBERS], 'number', strict(average), {
    nullable: () => true,
  }),
  form(
    'count(list)',
    [COUNTABLE],
    'integer',
    strict((_, items: unknown[]) => items.length),
  ),
  form('join(list, separator)', [TEXTS, TEXT], 'text', strict(joined)),
  form(
    'includes(list, value)',
    [VALUES, SAME],
    'boolean',
    strict((budget, items: unknown[], value) =>
      items.some((item) => isEqual(budget, item, value)),
    ),
  ),
  form(
    'keys(dictionary)',
    [DICTIONARY],
    'text',
    () => (evaluation) => evaluation.key,
    { nullable: () => false, isWalk: true },
  ),
];

function byName(all: readonly Form[]): ReadonlyMap<string, readonly Form[]> {
  const found = new Map<string, Form[]>();
  for (const each of all) {
    const name = each.text.slice(0, each.text.indexOf('('));
    found.set(name, [...(found.get(name) ?? []), each]);
  }
  return found;
}

/** Every function by its name, with the ways to call it. */
export const formulaFunctions = byName(forms);

export const conjunction = decidedBy(false);
export const disjunction = decidedBy(true);

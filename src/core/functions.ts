import {
  allowText,
  countCharacters,
  firstCharacters,
  lastCharacters,
} from './characters';
import { finite } from './data';
import { Failure } from './failure';
import { SLOW_OPERATION, type Budget } from './limits';
import { decimalLog, naturalExp, naturalLog } from './math/exponentials';
import { power } from './math/power';
import { divide, parseNumber, round, wholeNumber } from './numbers';
import type { Items } from './program';
import {
  takes,
  type Operation,
  type Parameter,
  type Signature,
  type SignatureEvaluator,
} from './signature';
import {
  changeCase,
  concatenate,
  contains,
  replaceEvery,
  replaceFirst,
  textOf,
} from './text';
import { SCALAR_KINDS, type ScalarKind, type ValueKind } from './types';

const ANY_KIND: readonly ValueKind[] = [...SCALAR_KINDS, 'array', 'object'];

function one(...kinds: ValueKind[]): Parameter {
  return { kinds, isList: false, takesNull: false };
}

function listOf(...kinds: ValueKind[]): Parameter {
  return { kinds, isList: true, takesNull: false };
}

function orNull(parameter: Parameter): Parameter {
  return { ...parameter, takesNull: true };
}

export const number = one('number');
export const text = one('string');
export const boolean = one('boolean');
export const printable = one(...SCALAR_KINDS);
export const anything = orNull(one(...ANY_KIND));
const numbers = listOf('number');
const texts = listOf('string');
const items = listOf(...ANY_KIND);

export function forEachKind(
  signatureOf: (kind: ScalarKind) => Signature,
): readonly Signature[] {
  return SCALAR_KINDS.map(signatureOf);
}

/** Stops at the first argument that decides; a null leaves the result open. */
function decidedBy(decisive: boolean): SignatureEvaluator {
  return (evaluation, first, others) => {
    let value = first;
    let hasNull = value === null;
    for (const valueOf of others) {
      if (value === decisive) {
        return decisive;
      }
      value = valueOf(evaluation);
      hasNull ||= value === null;
    }
    if (value === decisive) {
      return decisive;
    }
    return hasNull ? null : !decisive;
  };
}

export const evaluateAnd = decidedBy(false);
export const evaluateOr = decidedBy(true);

const evaluateIf: SignatureEvaluator = (evaluation, condition, branches) => {
  const chosen = condition ? branches[0] : branches[1];
  return condition === null ? null : chosen?.(evaluation);
};

const evaluateCoalesce: SignatureEvaluator = (evaluation, first, others) => {
  let value = first;
  for (let index = 0; value === null && index < others.length; index++) {
    value = others[index]?.(evaluation);
  }
  return value;
};

export function joinValues(budget: Budget, ...values: unknown[]): string {
  const texts = values.map((value) => textOf(budget, value));
  return concatenate(budget, texts);
}

function join(budget: Budget, list: Items, separator = ','): string {
  const parts: string[] = [];
  forEachPresent(list, (part: string) => parts.push(part));
  const separators = Math.max(parts.length - 1, 0) * separator.length;
  const length = parts.reduce((sum, part) => sum + part.length, separators);
  allowText(budget, length, () => {
    const texts = parts.map((part) => countCharacters(budget, part));
    const gaps = Math.max(parts.length - 1, 0);
    const gap = countCharacters(budget, separator);
    return texts.reduce((sum, text) => sum + text, gaps * gap);
  });
  return parts.join(separator);
}

function parseBoolean(value: string): boolean {
  if (value !== 'true' && value !== 'false') {
    throw new Failure('invalid-value', 'The text is not `true` or `false`');
  }
  return value === 'true';
}

function takenCharacters(count: number): number {
  return Math.max(wholeNumber(count, 'The number of characters'), 0);
}

function forEachPresent<Item>(list: Items, visit: (item: Item) => void): void {
  list((item) => {
    if (item !== null) {
      visit(item as Item);
    }
  });
}

function sum(_: Budget, list: Items): number {
  let total = 0;
  forEachPresent(list, (item: number) => (total += item));
  return finite(total);
}

function count(_: Budget, list: Items): number {
  let present = 0;
  forEachPresent(list, () => present++);
  return present;
}

function average(budget: Budget, list: Items): number | null {
  const present = count(budget, list);
  return present === 0 ? null : divide(sum(budget, list), present);
}

function length(_: Budget, list: Items): number {
  let all = 0;
  list(() => {
    all++;
  });
  return all;
}

function first(_: Budget, list: Items): unknown {
  let found: unknown = null;
  list((item) => {
    found = item;
    return true;
  });
  return found;
}

function last(_: Budget, list: Items): unknown {
  let found: unknown = null;
  list((item) => {
    found = item;
  });
  return found;
}

function includes(budget: Budget, list: Items, value: unknown): boolean {
  const characters = typeof value === 'string' ? value.length : 0;
  let isFound = false;
  list((item) => {
    budget.spendOnText(characters);
    isFound = item === value;
    return isFound;
  });
  return isFound;
}

function extreme(choose: (...values: number[]) => number): Signature[] {
  const ofItems = (_: Budget, list: Items) => {
    let best: number | null = null;
    forEachPresent(list, (item: number) => {
      best = best === null ? item : choose(best, item);
    });
    return best;
  };
  const ofValues = (_: Budget, ...values: number[]) =>
    values.reduce((best, value) => choose(best, value), choose());
  return [
    takes(numbers).gives('number', ofItems, { nullable: 'always' }),
    takes(number, number).gives('number', ofValues, { repeats: true }),
  ];
}

function numeric(calculate: (value: number) => number, steps = 0): Signature {
  return takes(number).gives('number', (budget, value: number) => {
    budget.spend(steps);
    return finite(calculate(value));
  });
}

/** Works also item by item when it is written as an operator. */
export function numericPair(
  calculate: (left: number, right: number) => number,
  { steps = 0, ...options }: { steps?: number; isItemWise?: boolean } = {},
): Signature {
  const apply = (budget: Budget, left: number, right: number) => {
    budget.spend(steps);
    return finite(calculate(left, right));
  };
  return takes(number, number).gives('number', apply, options);
}

const definitions: Readonly<Record<string, Signature | readonly Signature[]>> =
  {
    and: takes(boolean).decides('boolean', evaluateAnd, { repeats: true }),
    or: takes(boolean).decides('boolean', evaluateOr, { repeats: true }),
    not: takes(boolean).gives('boolean', (_, value: boolean) => !value),
    if: forEachKind((kind) =>
      takes(boolean, orNull(one(kind)), orNull(one(kind))).decides(
        kind,
        evaluateIf,
      ),
    ),
    coalesce: forEachKind((kind) =>
      takes(orNull(one(kind))).decides(kind, evaluateCoalesce, {
        repeats: true,
        nullable: 'every-argument',
      }),
    ),
    isnull: takes(anything).decides('boolean', (_, value) => value === null, {
      nullable: 'never',
    }),

    concat: takes(printable).gives('string', joinValues, { repeats: true }),
    upper: takes(text).gives('string', (budget, value: string) =>
      changeCase(budget, value, (original) => original.toUpperCase()),
    ),
    lower: takes(text).gives('string', (budget, value: string) =>
      changeCase(budget, value, (original) => original.toLowerCase()),
    ),
    trim: takes(text).gives('string', (budget, value: string) => {
      budget.spendOnText(value.length);
      return value.trim();
    }),
    left: takes(text, number).gives(
      'string',
      (budget, value: string, size: number) =>
        firstCharacters(budget, value, takenCharacters(size)),
    ),
    right: takes(text, number).gives(
      'string',
      (budget, value: string, size: number) =>
        lastCharacters(budget, value, takenCharacters(size)),
    ),
    replace: takes(text, text, text).gives('string', replaceFirst),
    replaceall: takes(text, text, text).gives('string', replaceEvery),
    join: takes(texts, text).gives('string', join, { optional: 1 }),
    contains: takes(text, text).gives('boolean', contains),
    startswith: takes(text, text).gives(
      'boolean',
      (budget, value: string, prefix: string) => {
        budget.spendOnText(prefix.length);
        return value.startsWith(prefix);
      },
    ),
    endswith: takes(text, text).gives(
      'boolean',
      (budget, value: string, suffix: string) => {
        budget.spendOnText(suffix.length);
        return value.endsWith(suffix);
      },
    ),
    length: [
      takes(text).gives('number', countCharacters),
      takes(items).gives('number', length),
    ],

    tostring: takes(printable).gives('string', textOf),
    tonumber: takes(text).gives('number', (budget, value: string) => {
      budget.spend(SLOW_OPERATION);
      budget.spendOnText(value.length);
      return parseNumber(value);
    }),
    toboolean: takes(text).gives('boolean', (_, value: string) =>
      parseBoolean(value),
    ),

    round: takes(number, number).gives(
      'number',
      (budget, value: number, digits?: number) => {
        budget.spend(2 * SLOW_OPERATION);
        return round(value, digits);
      },
      { optional: 1 },
    ),
    floor: numeric(Math.floor),
    ceil: numeric(Math.ceil),
    abs: numeric(Math.abs),
    sign: numeric(Math.sign),
    sqrt: numeric(Math.sqrt),
    exp: numeric(naturalExp, SLOW_OPERATION),
    log: numeric(naturalLog, SLOW_OPERATION),
    log10: numeric(decimalLog, SLOW_OPERATION),
    pow: numericPair(power, { steps: SLOW_OPERATION }),
    min: extreme(Math.min),
    max: extreme(Math.max),

    sum: takes(numbers).gives('number', sum),
    avg: takes(numbers).gives('number', average, { nullable: 'always' }),
    count: takes(items).gives('number', count),
    first: takes(items).gives('item', first, { nullable: 'always' }),
    last: takes(items).gives('item', last, { nullable: 'always' }),
    includes: forEachKind((kind) =>
      takes(listOf(kind), one(kind)).gives('boolean', includes),
    ),
  };

export function operationsOf(
  signaturesByName: Readonly<Record<string, Signature | readonly Signature[]>>,
): ReadonlyMap<string, Operation> {
  return new Map(
    Object.entries(signaturesByName).map(([name, signatures]) => [
      name,
      { name, signatures: [signatures].flat() as readonly Signature[] },
    ]),
  );
}

export const formulaFunctions = operationsOf(definitions);

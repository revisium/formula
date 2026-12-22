import { SLOW_OPERATION, type Budget } from '../syntax';
import {
  BOOLEAN,
  charged,
  compare,
  conjunction,
  disjunction,
  form,
  isEqual,
  NUMBER,
  ORDERED,
  SAME,
  SCALAR,
} from './functions';
import { power } from './math/power';
import { divide, remainder } from './numbers';
import { strict, type Form } from './operation';
import { joined, textOf } from './text';

function arithmetic(
  op: string,
  result: Form['result'],
  calculate: (left: number, right: number) => number,
  steps = 0,
): [string, Form] {
  const build = charged(steps, calculate);
  return [op, form(`a ${op} b`, [NUMBER, NUMBER], result, build)];
}

function ordering(
  op: string,
  isInOrder: (difference: number) => boolean,
): [string, Form] {
  const apply = (
    budget: Budget,
    left: number | string,
    right: number | string,
  ) => isInOrder(compare(budget, left, right));
  return [op, form(`a ${op} b`, [ORDERED, ORDERED], 'boolean', strict(apply))];
}

export const binaryOperators: ReadonlyMap<string, Form> = new Map([
  ['or', form('a or b …', [BOOLEAN], 'boolean', disjunction)],
  ['and', form('a and b …', [BOOLEAN], 'boolean', conjunction)],
  ['==', form('a == b', [SAME, SAME], 'boolean', strict(isEqual))],
  [
    '!=',
    form(
      'a != b',
      [SAME, SAME],
      'boolean',
      strict((budget, left, right) => !isEqual(budget, left, right)),
    ),
  ],
  ordering('<', (difference) => difference < 0),
  ordering('<=', (difference) => difference <= 0),
  ordering('>', (difference) => difference > 0),
  ordering('>=', (difference) => difference >= 0),
  arithmetic('+', 'numeric', (left, right) => left + right),
  arithmetic('-', 'numeric', (left, right) => left - right),
  arithmetic('*', 'numeric', (left, right) => left * right),
  arithmetic('/', 'number', divide),
  arithmetic('%', 'numeric', remainder),
  arithmetic('^', 'number', power, SLOW_OPERATION),
]);

export const unaryOperators: Readonly<Record<'-' | 'not', Form>> = {
  '-': form(
    '-a',
    [NUMBER],
    'numeric',
    strict((_, value: number) => -value),
  ),
  not: form(
    'not a',
    [BOOLEAN],
    'boolean',
    strict((_, value) => !value),
  ),
};

/** Joins the values placed in a text with the plain parts between them. */
export const template = form(
  '"{a} {b} …"',
  [SCALAR],
  'text',
  strict((budget, ...parts) =>
    joined(
      budget,
      parts.map((part) => textOf(budget, part)),
    ),
  ),
);

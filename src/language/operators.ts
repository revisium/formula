import type { Budget } from '../base/budget';
import { TEMPLATE_HINT } from '../syntax/scanner';
import { compare, isEqual } from '../values/comparison';
import { divide, remainder } from '../values/numbers';
import { joined, textOf } from '../values/text';
import { conjunction, disjunction } from './control';
import { form, strictForm, type Form } from './form';
import { BOOLEAN, NUMBER, ORDERED, SAME, SCALAR } from './parameters';

function arithmetic(
  op: string,
  result: Form['result'],
  calculate: (left: number, right: number) => number,
  operand = NUMBER,
): Form {
  return strictForm(
    `a ${op} b`,
    [operand, operand],
    result,
    (_, left: number, right: number) => calculate(left, right),
  );
}

function ordering(
  op: string,
  isInOrder: (difference: number) => boolean,
): Form {
  return strictForm(
    `a ${op} b`,
    [ORDERED, ORDERED],
    'boolean',
    (budget, left: number | string, right: number | string) =>
      isInOrder(compare(budget, left, right)),
  );
}

const ADDEND = { ...NUMBER, hints: { text: TEMPLATE_HINT } };

const forms: readonly Form[] = [
  form('a or b …', [BOOLEAN], 'boolean', disjunction),
  form('a and b …', [BOOLEAN], 'boolean', conjunction),
  strictForm('a == b', [SAME, SAME], 'boolean', isEqual),
  strictForm(
    'a != b',
    [SAME, SAME],
    'boolean',
    (budget, left, right) => !isEqual(budget, left, right),
  ),
  ordering('<', (difference) => difference < 0),
  ordering('<=', (difference) => difference <= 0),
  ordering('>', (difference) => difference > 0),
  ordering('>=', (difference) => difference >= 0),
  arithmetic('+', 'numeric', (left, right) => left + right, ADDEND),
  arithmetic('-', 'numeric', (left, right) => left - right),
  arithmetic('*', 'numeric', (left, right) => left * right),
  arithmetic('/', 'number', divide),
  arithmetic('%', 'numeric', remainder),
  arithmetic('^', 'number', Math.pow),
];

export const binaryOperators: ReadonlyMap<string, Form> = new Map(
  forms.map((each) => [each.text.split(' ')[1] ?? '', each]),
);

export const unaryOperators: Readonly<Record<'-' | 'not', Form>> = {
  '-': strictForm('-a', [NUMBER], 'numeric', (_, value: number) => -value),
  not: strictForm('not a', [BOOLEAN], 'boolean', (_, value) => !value),
};

/** Joins the values placed in a text with the plain parts between them. */
export const template = strictForm(
  '"{a} {b} …"',
  [SCALAR],
  'text',
  (budget: Budget, ...parts) =>
    joined(
      budget,
      parts.map((part) => textOf(budget, part)),
    ),
);

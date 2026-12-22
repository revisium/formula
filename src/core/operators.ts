import { finite } from './data';
import {
  anything,
  boolean,
  evaluateAnd,
  evaluateOr,
  formulaFunctions,
  joinValues,
  number,
  operationsOf,
  printable,
  text,
} from './functions';
import type { Budget } from './limits';
import { power } from './math/power';
import { divide, remainder } from './numbers';
import {
  takes,
  type Operation,
  type Parameter,
  type Signature,
  type SignatureEvaluator,
} from './signature';

const literalNull: Parameter = { kinds: [], isList: false, takesNull: true };

function arithmetic(
  calculate: (left: number, right: number) => number,
): Signature {
  return takes(number, number).gives(
    'number',
    (_, left: number, right: number) => finite(calculate(left, right)),
    { isItemWise: true },
  );
}

type Ordered = string | number;

function ordering(
  compare: (left: Ordered, right: Ordered) => boolean,
): Signature[] {
  return [number, text].map((side) =>
    takes(side, side).gives(
      'boolean',
      (budget, left: Ordered, right: Ordered) => {
        spendOnComparison(budget, left, right);
        return compare(left, right);
      },
    ),
  );
}

/** Values of one kind, or anything with the literal `null`; the answer is never null. */
function equality(expected: boolean): Signature[] {
  const evaluate: SignatureEvaluator = (evaluation, left, [rightOf]) => {
    const right = rightOf?.(evaluation);
    spendOnComparison(evaluation, left, right);
    return (left === right) === expected;
  };
  const pairs = [
    ...[number, text, boolean].map((side) => [side, side]),
    [anything, literalNull],
    [literalNull, anything],
  ];
  return pairs.map((pair) =>
    takes(...pair).decides('boolean', evaluate, { nullable: 'never' }),
  );
}

function spendOnComparison(budget: Budget, left: unknown, right: unknown) {
  if (typeof left === 'string' && typeof right === 'string') {
    budget.spendOnText(Math.min(left.length, right.length));
  }
}

const joining = [takes(text, printable), takes(printable, text)].map((sides) =>
  sides.gives('string', joinValues, { isItemWise: true }),
);

export const binaryOperators = operationsOf({
  '||': takes(boolean, boolean).decides('boolean', evaluateOr),
  '&&': takes(boolean, boolean).decides('boolean', evaluateAnd),
  '==': equality(true),
  '!=': equality(false),
  '>': ordering((left, right) => left > right),
  '<': ordering((left, right) => left < right),
  '>=': ordering((left, right) => left >= right),
  '<=': ordering((left, right) => left <= right),
  '+': [arithmetic((left, right) => left + right), ...joining],
  '-': arithmetic((left, right) => left - right),
  '*': arithmetic((left, right) => left * right),
  '/': arithmetic(divide),
  '%': arithmetic(remainder),
  /** Chains to the right, so its exponent is computed first. */
  '^': arithmetic((exponent, base) => power(base, exponent)),
});

export const unaryOperators = operationsOf({
  '-': takes(number).gives('number', (_, value: number) => -value, {
    isItemWise: true,
  }),
  '!': takes(boolean).gives('boolean', (_, value: boolean) => !value),
});

export const conditional: Operation = {
  name: '? :',
  signatures: formulaFunctions.get('if')?.signatures ?? [],
};

export const indexing: Operation = {
  name: '[ ]',
  signatures: [takes(number).gives('number', (_, value) => value)],
};

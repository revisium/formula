import {
  Failure,
  failureOf,
  partsOf,
  type Budget,
  type Call,
  type Chain,
  type Node,
  type Path,
  type Template,
  type Unary,
} from '../syntax';
import { itemsAlong, type Evaluator, type Walk } from './evaluation';
import { factsAlong } from './facts';
import { formulaFunctions } from './functions';
import { hintForUnknown, refuseHabits } from './hints';
import { isNullLiteral, match, type Checked, type Form } from './operation';
import { binaryOperators, template, unaryOperators } from './operators';
import { PathChecker } from './path-checker';
import {
  nameOfKind,
  type Facts,
  type TypeSource,
  type ValueKind,
} from './types';

const NO_FACTS: Facts = new Set();

/**
 * Types a formula and builds its evaluator in one pass from the leaves up. A part with a
 * problem is `undefined`: the problem is noted, the rest of the formula is checked still.
 */
export class Checker {
  readonly problems: Failure[] = [];

  constructor(
    private readonly types: TypeSource,
    private readonly budget: Budget,
  ) {}

  check(root: Node): Checked | undefined {
    const formula = this.part(root, NO_FACTS);
    return formula && this.noting(root, () => requireSingle(formula));
  }

  private part(node: Node, facts: Facts): Checked | undefined {
    this.budget.spend(1);
    return this.noting(node, () => this.typed(node, facts));
  }

  private noting<Result>(
    node: Node,
    attempt: () => Result,
  ): Result | undefined {
    try {
      return attempt();
    } catch (thrown) {
      const failure = failureOf(thrown);
      failure.locate(node);
      if (failure.isFatal) {
        throw failure;
      }
      this.problems.push(failure);
      return undefined;
    }
  }

  private typed(node: Node, facts: Facts): Checked | undefined {
    if (node.type === 'Literal') {
      return constant(node, node.kind, node.value);
    }
    if (node.type === 'Path') {
      return this.path(node, facts);
    }
    const operands = this.operands(node, facts);
    if (node.type === 'Call') {
      const form = formOf(node);
      return operands && apply(form, operands, node);
    }
    return operands && combine(node, operands);
  }

  /** Every part of an operation, when there is nothing wrong with any of them. */
  private operands(
    node: Template | Unary | Chain | Call,
    facts: Facts,
  ): readonly Checked[] | undefined {
    const parts = partsOf(node);
    const known = factsAlong(node, facts);
    const checked = parts.map((part, index) =>
      this.part(part, known[index] ?? facts),
    );
    return checked.every((part) => part !== undefined) ? checked : undefined;
  }

  private path(node: Path, facts: Facts): Checked | undefined {
    const path = new PathChecker(node, this.types, facts, this.budget.limits);
    for (const step of node.steps) {
      const inside = step.inside && this.part(step.inside, facts);
      if (step.inside && !inside) {
        return undefined;
      }
      path.take(step, inside);
    }
    return path.finish();
  }
}

function combine(
  node: Template | Unary | Chain,
  operands: readonly Checked[],
): Checked {
  switch (node.type) {
    case 'Template': {
      const values = operands.values();
      const parts = node.parts.map((part) =>
        typeof part === 'string'
          ? constant(node, 'text', part)
          : (values.next().value as Checked),
      );
      return apply(template, parts, node);
    }
    case 'Unary':
      return apply(unaryOperators[node.op], operands, node);
    case 'Chain':
      refuseHabits(node, operands);
      return foldChain(node, operands);
  }
}

function requireSingle(formula: Checked): Checked {
  const { node, type, walk } = formula;
  if (isNullLiteral(node)) {
    throw new Failure(
      'type-mismatch',
      'A formula must give a value, `null` is only a result of `if`',
    );
  }
  if (walk || type.item || type.field) {
    const given = walk ? 'one for each item' : nameOfKind(type.kind);
    throw new Failure(
      'not-scalar',
      `A formula must give a single value, not ${given}`,
    );
  }
  return formula;
}

function constant(node: Node, kind: ValueKind, value: unknown): Checked {
  const nullable = value === null;
  return { node, type: { kind, nullable }, nullable, evaluate: () => value };
}

function formOf({ name, args, start }: Call): Form {
  const span = { start, end: start + name.length };
  const forms = formulaFunctions.get(name);
  if (!forms) {
    const hint = hintForUnknown(name.toLowerCase());
    throw new Failure('unknown-function', undefined, { hint, span });
  }
  const form = forms.find(({ takes }) => takes(args.length));
  if (!form) {
    const ways = forms.map(({ text }) => `\`${text}\``).join(' or ');
    throw new Failure(
      'arity',
      `Call it as ${ways}, not with ${args.length} arguments`,
      { span },
    );
  }
  return form;
}

/** Computes the arguments as the form asks for them. */
function apply(form: Form, args: readonly Checked[], node: Node): Checked {
  const { finish, ...result } = match(form, args);
  const evaluators = args.map((argument, index) =>
    form.parameterAt(index, args.length).isList
      ? itemsAlong(argument.walk as Walk, argument.evaluate)
      : besideWalk(argument, result.walk),
  );
  return { ...result, node, evaluate: form.build(evaluators, finish, node) };
}

/** What is not computed for each item is computed once for all of them. */
function besideWalk(
  { node, walk, evaluate }: Checked,
  common: Walk | undefined,
): Evaluator {
  const isSimple = node.type === 'Literal' || node.type === 'Path';
  return common && !walk && !isSimple
    ? (evaluation) => evaluation.once(evaluate)
    : evaluate;
}

/** Computes from the left in a loop, so that a long chain needs no deep call stack. */
function foldChain(node: Chain, parts: readonly Checked[]): Checked {
  const [{ op } = { op: '' }] = node.rest;
  if (op === 'and' || op === 'or') {
    return apply(binaryOperators.get(op) as Form, parts, node);
  }
  let left = parts[0] as Checked;
  let steps: Evaluator[] = [];
  let first = left.evaluate;
  node.rest.forEach(({ op, at, end }, index) => {
    const right = parts[index + 1] as Checked;
    const form = binaryOperators.get(op) as Form;
    const { finish, ...result } = match(form, [left, right]);
    if (result.walk && !left.walk) {
      const evaluate = inTurn(first, steps);
      first = besideWalk({ ...left, evaluate }, result.walk);
      steps = [];
    }
    const operands = [carried, besideWalk(right, result.walk)];
    steps.push(form.build(operands, finish, { start: node.start, end, at }));
    left = { ...result, node, evaluate: first };
  });
  return { ...left, evaluate: inTurn(first, steps) };
}

const carried: Evaluator = (evaluation) => evaluation.carried;

function inTurn(first: Evaluator, steps: readonly Evaluator[]): Evaluator {
  return (evaluation) => {
    let value = first(evaluation);
    for (const step of steps) {
      evaluation.carried = value;
      value = step(evaluation);
    }
    return value;
  };
}

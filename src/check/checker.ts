import type { Budget } from '../base/budget';
import { Failure, failureOf } from '../base/failure';
import {
  partsOf,
  type Call,
  type Chain,
  type Node,
  type Path,
  type Template,
  type Unary,
} from '../syntax/ast';
import { parseFormula } from '../syntax/parser';
import { printInPlace } from '../syntax/print';
import { spliced, type Replacement } from '../syntax/splice';
import { nameOfKind, type ValueKind } from '../values/kinds';
import type { Evaluator } from '../evaluation/evaluation';
import { itemsAlong, type Walk } from '../evaluation/walk';
import type { Form } from '../language/form';
import { functionTable } from '../language/functions';
import {
  binaryOperators,
  template,
  unaryOperators,
} from '../language/operators';
import { factsAlong } from './facts';
import { FOLD_HINT, isNullLiteral, match, type Checked } from './fit';
import { PathChecker } from './path-checker';
import { hintForUnknown, insteadOf } from './suggestions';
import type { Crossing, Facts, TypeSource } from './type-source';

type Operation = Template | Unary | Chain | Call;

/**
 * Types a formula and builds its evaluator in one pass from the leaves up. A part with a
 * problem is `undefined`: the problem is noted, the rest of the formula is checked still.
 */
export class Checker {
  readonly problems: Failure[] = [];
  /** Where each path that leaves the row does so. */
  readonly crossings = new Map<Path, readonly Crossing[]>();
  private root: Node | undefined;
  /** Hosts are given the facts: a set of its own keeps the next formula apart. */
  private readonly noFacts: Facts = new Set();

  constructor(
    private readonly types: TypeSource,
    private readonly budget: Budget,
    /** A trial is not advised about: one wrong guess after another would never end. */
    private readonly isTrial = false,
  ) {}

  check(root: Node, source: string): Checked | undefined {
    this.root = root;
    const formula = this.part(root, this.noFacts);
    if (!formula) {
      this.withdrawUnfit(source);
      return undefined;
    }
    try {
      return requireSingle(formula);
    } catch (thrown) {
      this.note(thrown, root);
      return undefined;
    }
  }

  private part(node: Node, facts: Facts, parent?: Node): Checked | undefined {
    this.budget.spend(1);
    try {
      return this.typed(node, facts);
    } catch (thrown) {
      this.advise(this.note(thrown, node), node, facts, parent);
      return undefined;
    }
  }

  private note(thrown: unknown, node: Node): Failure {
    const failure = failureOf(thrown);
    failure.locate(node);
    if (failure.isFatal) {
      throw failure;
    }
    this.problems.push(failure);
    return failure;
  }

  /** Shows what may have been meant only when there is nothing wrong with it. */
  private advise(
    failure: Failure,
    node: Node,
    facts: Facts,
    parent: Node | undefined,
  ): void {
    const { instead } = failure;
    const meant = !this.isTrial && instead && this.tried(instead, facts);
    const isRoot = node === this.root;
    if (!meant || (isRoot && !meant.walk && !isSingle(meant))) {
      return;
    }
    const note = isRoot && meant.walk ? `; ${FOLD_HINT}` : undefined;
    failure.suggest(printInPlace(meant.node, parent, node), node, note);
  }

  /** What is suggested must fit what is around it: the formula has to compile with it. */
  private withdrawUnfit(source: string): void {
    const suggested = this.problems.flatMap((each) => each.suggested ?? []);
    const isComplete = suggested.length === this.problems.length;
    if (this.isTrial || !isComplete) {
      return;
    }
    const replacements = suggested
      .map(({ text, whole: { start, end } }) => ({ text, start, end }))
      .sort((one, other) => one.start - other.start);
    if (!this.compiles(source, replacements)) {
      this.problems.forEach((each) => each.withdrawSuggestion());
    }
  }

  private compiles(
    source: string,
    replacements: readonly Replacement[],
  ): boolean {
    const whole = { start: 0, end: source.length };
    try {
      const { limits } = this.budget;
      const text = spliced(source, whole, replacements, limits);
      return this.tried(text, this.noFacts) !== undefined;
    } catch {
      return false;
    }
  }

  private tried(text: string, facts: Facts): Checked | undefined {
    try {
      const trial = new Checker(this.types, this.budget, true);
      return trial.part(parseFormula(text, this.budget.limits), facts);
    } catch {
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
    if (operands) {
      return combine(node, operands);
    }
    if (node.type === 'Call') {
      formOf(node);
    }
    return undefined;
  }

  /** Every part of an operation, when there is nothing wrong with any of them. */
  private operands(
    node: Operation,
    facts: Facts,
  ): readonly Checked[] | undefined {
    const parts = partsOf(node);
    const known = factsAlong(node, facts);
    const checked = parts.map((part, index) =>
      this.part(part, known[index] ?? facts, node),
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
    if (path.crossings.length > 0) {
      this.crossings.set(node, path.crossings);
    }
    return path.finish();
  }
}

function combine(node: Operation, operands: readonly Checked[]): Checked {
  try {
    return combined(node, operands);
  } catch (thrown) {
    const failure = failureOf(thrown);
    failure.instead = insteadOf(node, operands);
    throw failure;
  }
}

function combined(node: Operation, operands: readonly Checked[]): Checked {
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
      return foldChain(node, operands);
    case 'Call':
      return apply(formOf(node), operands, node);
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
  if (!isSingle(formula)) {
    const given = walk ? 'one for each item' : nameOfKind(type.kind);
    throw new Failure(
      'not-scalar',
      `A formula must give a single value, not ${given}`,
      { hint: type.kind === 'object' && !walk ? undefined : FOLD_HINT },
    );
  }
  return formula;
}

function isSingle({ type, walk }: Checked): boolean {
  return !walk && !type.item && !type.field;
}

function constant(node: Node, kind: ValueKind, value: unknown): Checked {
  const nullable = value === null;
  return { node, type: { kind, nullable }, nullable, evaluate: () => value };
}

function formOf({ name, args, start }: Call): Form {
  const span = { start, end: start + name.length };
  const forms = functionTable.get(name);
  if (!forms) {
    const hint = hintForUnknown(name);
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

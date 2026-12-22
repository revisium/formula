import { shorten } from '../base/visible';
import { constantOf, type Node } from '../syntax/ast';
import { Failure, type Place } from '../syntax/failure';
import type { Budget } from '../syntax/limits';
import { printNode } from '../syntax/print';
import { exact, finite } from '../values/numbers';
import {
  nameOfKind,
  type ScalarKind,
  type ValueKind,
  type ValueType,
} from '../values/types';
import { walkInto, type Evaluator, type Walk } from '../evaluation/evaluation';

/** A checked part of a formula: what it gives and how to compute it. */
export interface Checked {
  readonly node: Node;
  readonly type: ValueType;
  readonly nullable: boolean;
  /** Present when there is a value for every item of a list, not a single value. */
  readonly walk?: Walk;
  readonly evaluate: Evaluator;
}

export interface Parameter {
  readonly kinds: readonly ValueKind[];
  /** As a message calls it. */
  readonly name: string;
  /** Takes a value for each item, written with `[*]`. */
  readonly isList?: true;
  /** All such arguments of one call are of one kind. */
  readonly isShared?: true;
  /** Whether `null` may be written there. */
  readonly takesNull?: true;
  readonly range?: readonly [least: number, most: number];
  /** What to do about an argument of another kind. */
  readonly hints?: Partial<Readonly<Record<ValueKind, string>>>;
}

/** Applied to every number a form computes. */
export type Finish = (value: number) => number;

/** One way to call a function or to use an operator. */
export interface Form {
  /** `round(x, digits)` */
  readonly text: string;
  readonly takes: (count: number) => boolean;
  readonly parameterAt: (index: number, count: number) => Parameter;
  /**
   * `numeric`: whole when every number given is whole; `shared`: the one kind of the
   * arguments that share it.
   */
  readonly result: ScalarKind | 'numeric' | 'shared';
  /** Whether the result may be null, by whether each single argument may be. */
  readonly nullable: (args: readonly boolean[]) => boolean;
  /** Gives a value for each entry of a dictionary, for `keys`. */
  readonly isWalk: boolean;
  readonly build: Build;
}

export type Build = (
  args: readonly Evaluator[],
  finish: Finish,
  place: Place,
) => Evaluator;

interface Match extends Omit<Checked, 'node' | 'evaluate'> {
  readonly finish: Finish;
}

/** Empty gives empty: one null argument makes the result null, but every one is computed. */
export function strict<Values extends unknown[]>(
  apply: (budget: Budget, ...values: Values) => unknown,
): Build {
  const applyTo = apply as (budget: Budget, ...values: unknown[]) => unknown;

  return (args, finish, place) => (evaluation) => {
    const values = args.map((valueOf) => valueOf(evaluation));
    evaluation.enter(place, args.length + 1);
    const value = values.includes(null) ? null : applyTo(evaluation, ...values);
    return value === null ? null : finish(value as number);
  };
}

/** Checks the arguments of a form, and tells what it gives for them. */
export function match(form: Form, args: readonly Checked[]): Match {
  const parameters = args.map((_, index) =>
    form.parameterAt(index, args.length),
  );
  const isAggregate = parameters.some(({ isList }) => isList);
  args.forEach((argument, index) => {
    requireFit(parameters[index] as Parameter, argument, isAggregate);
  });
  const shared = args.filter((_, index) => parameters[index]?.isShared);
  const kind = resultKindOf(form, args, sharedKindOf(shared));
  const walk = isAggregate
    ? undefined
    : args.reduce<Walk | undefined>(commonWalk, undefined);
  const singles = args.filter((_, index) => !parameters[index]?.isList);
  return {
    type: { kind, nullable: true },
    nullable: form.nullable(singles.map(({ nullable }) => nullable)),
    walk: form.isWalk ? walkOfKeys(args[0] as Checked) : walk,
    finish: FINISHES[kind] ?? asItIs,
  };
}

const asItIs: Finish = (value) => value;

const FINISHES: Partial<Record<ValueKind, Finish>> = {
  integer: exact,
  number: finite,
};

/** Two reads can be paired only along one list. */
export function commonWalk(
  walk: Walk | undefined,
  { walk: other, node }: Pick<Checked, 'walk' | 'node'>,
): Walk | undefined {
  if (walk && other && walk.text !== other.text) {
    throw new Failure(
      'mixed-lists',
      `One expression cannot walk both \`${shorten(walk.text)}\` and \`${shorten(other.text)}\``,
      { span: node },
    );
  }
  return walk ?? other;
}

function walkOfKeys({ node, evaluate, walk }: Checked): Walk {
  return walkInto(`${printNode(node)}[*]`, evaluate, walk);
}

const OR_DECLARE = ' or declare the field a whole number';
export const ITEMS_HINT = 'the items of a list are written with `[*]`';
export const FOLD_HINT =
  'a list is not a value; fold it with `count`, `sum`, `avg`, `min`, `max`, `join`, `includes` or `first`';

const HINTS: NonNullable<Parameter['hints']> = {
  list: FOLD_HINT,
  dictionary: FOLD_HINT,
};

export function requireFit(
  parameter: Parameter,
  argument: Checked,
  isAggregate = false,
): void {
  const { node, type, walk } = argument;
  const refuse = (given: string, hint?: string) =>
    new Failure(
      'type-mismatch',
      `Expected ${parameter.name}, this is ${given}`,
      {
        hint,
        span: node,
      },
    );

  if (isNullLiteral(node)) {
    if (parameter.takesNull) {
      return;
    }
    throw refuse('null', '`null` is only a result of `if`');
  }
  if (walk && isAggregate && !parameter.isList) {
    throw refuse('a value for each item', FOLD_HINT);
  }
  if (parameter.isList && !walk) {
    throw type.item
      ? refuse(nameOfKind(type.kind), ITEMS_HINT)
      : refuse('a single value');
  }
  if (!isOfKind(type, parameter.kinds)) {
    const hint = parameter.hints?.[type.kind] ?? HINTS[type.kind];
    throw withFloor(refuse(nameOfKind(type.kind), hint), parameter, argument);
  }
  requireRange(parameter, node);
}

/** A number stands for a whole one only when the author says how. */
function withFloor(
  failure: Failure,
  { kinds }: Parameter,
  { node, type }: Checked,
): Failure {
  if (type.kind === 'number' && kinds.includes('integer')) {
    const note = node.type === 'Path' ? OR_DECLARE : undefined;
    failure.suggest(`floor(${printNode(node)})`, node, note);
  }
  return failure;
}

export function isNullLiteral(node: Node): boolean {
  return node.type === 'Literal' && node.kind === 'null';
}

/** An object of plain data may be a dictionary as well. */
function isOfKind(type: ValueType, kinds: readonly ValueKind[]): boolean {
  const { kind } = type;
  const isDictionary = kind === 'object' && type.item !== undefined;
  return (
    kind === 'null' ||
    kinds.includes(kind) ||
    (isDictionary && kinds.includes('dictionary'))
  );
}

function requireRange({ range, name }: Parameter, node: Node): void {
  const value = constantOf(node);
  if (!range || typeof value !== 'number') {
    return;
  }
  const [least, most] = range;
  if (value < least || value > most) {
    throw new Failure(
      'invalid-value',
      `Expected ${name} from ${least} to ${most}`,
      { span: node },
    );
  }
}

function resultKindOf(
  { result }: Form,
  args: readonly Checked[],
  shared: ValueKind,
): ValueKind {
  switch (result) {
    case 'shared':
      return shared;
    case 'numeric': {
      const isWhole = args.every(({ type }) => type.kind !== 'number');
      return isWhole ? 'integer' : 'number';
    }
    default:
      return result;
  }
}

/** What is null everywhere in the data goes with any kind. */
function sharedKindOf(args: readonly Checked[]): ValueKind {
  return args.reduce<ValueKind>((shared, { type: { kind }, node }) => {
    if (kind === 'null' || kind === shared) {
      return shared;
    }
    if (shared === 'null') {
      return kind;
    }
    if (isNumeric(kind) && isNumeric(shared)) {
      return 'number';
    }
    throw new Failure(
      'type-mismatch',
      `Expected ${nameOfKind(shared)} as before, this is ${nameOfKind(kind)}`,
      { span: node },
    );
  }, 'null');
}

function isNumeric(kind: ValueKind): boolean {
  return kind === 'integer' || kind === 'number';
}

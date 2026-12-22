import { Budget } from '../base/budget';
import { invalidInput } from '../base/failure';
import {
  limitsOf,
  type FormulaLimits,
  type LimitOptions,
} from '../base/limits';
import type { Node } from '../syntax/ast';
import type { ScalarKind, ValueKind } from '../values/kinds';
import { Evaluation } from '../evaluation/evaluation';
import type { ValueSource } from '../evaluation/value-source';
import { parameterOf, SCALAR } from '../language/parameters';
import { Checker } from '../check/checker';
import { requireFit, type Checked } from '../check/fit';
import type { TypeSource } from '../check/type-source';
import { readsOf, type Read } from '../context/reads';
import { Surroundings } from '../context/surroundings';
import {
  errorOf,
  refusalOf,
  type FormulaValue,
  type OrRefusal,
  type ValueOutcome,
} from './outcome';
import {
  parseText,
  rootWithin,
  sourceOf,
  treeOf,
  type FormulaTree,
} from './tree';

/** A formula ready to be computed over any number of rows. */
export interface Formula {
  readonly tree: FormulaTree;
  /** `null` when the formula can give nothing but null. */
  readonly kind: ScalarKind | 'null';
  readonly nullable: boolean;
  readonly reads: readonly Read[];
  readonly evaluate: (
    values: ValueSource,
    options?: LimitOptions,
  ) => ValueOutcome;
}

export interface CheckOptions extends LimitOptions {
  /** The kind of value wanted: a formula that gives another one is refused. */
  readonly result?: ScalarKind;
}

export type CompileOutcome = OrRefusal<{ readonly formula: Formula }>;

/** Types a formula against the fields it may read; no row is needed or read. */
export function check(
  tree: FormulaTree,
  types: TypeSource,
  options?: CheckOptions,
): CompileOutcome {
  try {
    return checkWithin(tree, types, limitsOf(options), options?.result);
  } catch (thrown) {
    return refusalOf(sourceOf(tree), [thrown]);
  }
}

function checkWithin(
  tree: FormulaTree,
  types: TypeSource,
  limits: FormulaLimits,
  result: unknown,
): CompileOutcome {
  const root = rootWithin(tree, limits);
  const budget = new Budget(limits);
  const outcome = typed(root, tree.source, types, budget, result);
  if (!outcome.ok) {
    return outcome;
  }
  const { checked } = outcome;
  const formula: Formula = {
    tree,
    kind: checked.type.kind as Formula['kind'],
    nullable: checked.nullable,
    reads: readsOf(root, Surroundings.at(types.field, limits)),
    evaluate: evaluationOf(tree, checked),
  };
  return { ok: true, formula: Object.freeze(formula) };
}

/** Reads a formula and checks it against the types of the fields, once for all the rows. */
export function compile(
  source: string,
  types: TypeSource,
  options?: CheckOptions,
): CompileOutcome {
  try {
    const limits = limitsOf(options);
    const tree = treeOf(source, { root: parseText(source, limits), limits });
    return checkWithin(tree, types, limits, options?.result);
  } catch (thrown) {
    return refusalOf(source, [thrown]);
  }
}

/** The one way through the checker, for a formula to keep and for one computed at once. */
export function typed(
  root: Node,
  source: string,
  types: TypeSource,
  budget: Budget,
  result?: unknown,
): OrRefusal<{ readonly checked: Checked }> {
  const checker = new Checker(types, budget);
  const checked = checker.check(root, source);
  if (!checked) {
    return refusalOf(source, checker.problems);
  }
  if (result !== undefined) {
    requireFit(parameterOf(scalarKind(result)), checked);
  }
  return { ok: true, checked };
}

function scalarKind(wanted: unknown): ValueKind {
  const kind = SCALAR.kinds.find((each) => each === wanted);
  if (!kind) {
    throw invalidInput('There is no such kind of a result');
  }
  return kind;
}

/** Apart from `check`, so that a formula keeps nothing but its evaluator. */
function evaluationOf(
  { source }: FormulaTree,
  { evaluate }: Checked,
): Formula['evaluate'] {
  return (values, options) => {
    let evaluation: Evaluation | undefined;
    try {
      evaluation = new Evaluation(values, new Budget(limitsOf(options)));
      return { ok: true, value: evaluate(evaluation) as FormulaValue };
    } catch (thrown) {
      return errorOf(thrown, source, evaluation);
    }
  };
}

import { Checker, type CheckedFormula } from './checker';
import { isPlainObject } from './data';
import { typesOfData } from './data-types';
import {
  Failure,
  failureOf,
  type FailureReason,
  type Problem,
  type ProblemReason,
} from './failure';
import { FormulaCache } from './formula-cache';
import { FormulaTree, parseTree } from './formula-tree';
import { jsonValues, type JsonContext } from './json-values';
import { Budget, limitsOf, type LimitOptions } from './limits';
import { Evaluation } from './program';
import type { ScalarKind, TypeSource, ValueSource } from './types';

export type FormulaValue = number | string | boolean | null;

export type ParseOutcome =
  | { readonly ok: true; readonly tree: FormulaTree }
  | {
      readonly ok: false;
      readonly problems: readonly Problem<ProblemReason>[];
    };

export type CheckOutcome =
  | { readonly ok: true; readonly typed: TypedFormula }
  | {
      readonly ok: false;
      readonly problems: readonly Problem<ProblemReason>[];
    };

export type EvaluateOutcome<Reason = FailureReason> =
  | { readonly ok: true; readonly value: FormulaValue }
  | ({ readonly ok: false } & Problem<Reason>);

export type RunOutcome = EvaluateOutcome<ProblemReason | FailureReason>;

export type RunOptions = LimitOptions & Omit<JsonContext, 'rootData'>;

const typedFormulas = new WeakSet<object>();

/** A formula that passed the check. Only `check` makes one. */
export class TypedFormula {
  readonly tree: FormulaTree;
  /** `null` when the formula can give nothing but null. */
  readonly kind: ScalarKind | 'null';
  readonly nullable: boolean;
  private readonly checked: CheckedFormula;

  constructor(tree: FormulaTree, checked: CheckedFormula) {
    this.tree = tree;
    this.kind = checked.type.kind;
    this.nullable = checked.type.nullable;
    this.checked = checked;
    Object.freeze(this);
    typedFormulas.add(this);
  }

  static isTyped(value: unknown): value is TypedFormula {
    return typedFormulas.has(value as object);
  }

  /** A scalar or null; `-0` is given as 0, as JSON writes it. */
  evaluate(evaluation: Evaluation): unknown {
    const value = this.checked.evaluate(evaluation);
    return value === 0 ? 0 : value;
  }
}

export function parse(source: string, options?: LimitOptions): ParseOutcome {
  try {
    return { ok: true, tree: parseTree(source, limitsOf(options)) };
  } catch (thrown) {
    return { ok: false, problems: [describe(thrown, source)] };
  }
}

/** Types a formula against the fields it may read; no row is needed or read. */
export function check(
  tree: FormulaTree,
  types: TypeSource,
  options?: LimitOptions,
): CheckOutcome {
  try {
    if (!FormulaTree.isTree(tree)) {
      throw new Failure('invalid-input', 'The tree must come from `parse`');
    }
    return checkTree(tree, types, new Budget(limitsOf(options)));
  } catch (thrown) {
    return { ok: false, problems: [describe(thrown, sourceOf(tree))] };
  }
}

function checkTree(
  tree: FormulaTree,
  types: TypeSource,
  budget: Budget,
): CheckOutcome {
  const checker = new Checker(tree, types, budget);
  const checked = checker.check();
  if (checked) {
    return { ok: true, typed: new TypedFormula(tree, checked) };
  }
  const problems = checker.problems
    .map((problem) => problem.describe<ProblemReason>(tree.source))
    .sort((a, b) => a.offset - b.offset);
  return { ok: false, problems };
}

export function evaluate(
  typed: TypedFormula,
  values: ValueSource,
  options?: LimitOptions,
): EvaluateOutcome {
  try {
    if (!TypedFormula.isTyped(typed)) {
      throw new Failure('invalid-input', 'The formula must come from `check`');
    }
    const evaluation = new Evaluation(values, limitsOf(options));
    return { ok: true, value: typed.evaluate(evaluation) as FormulaValue };
  } catch (thrown) {
    const source = TypedFormula.isTyped(typed) ? typed.tree.source : '';
    return { ok: false, ...describe<FailureReason>(thrown, source) };
  }
}

const cache = new FormulaCache();

/**
 * Computes a formula over plain JSON data, with the types of the fields taken from the data.
 * One budget covers the check and the evaluation.
 */
export function run(
  source: string,
  data: Readonly<Record<string, unknown>>,
  options?: RunOptions,
): RunOutcome {
  try {
    const limits = limitsOf(options);
    const tree = cache.get(source, limits);
    if (!isPlainObject(data)) {
      throw new Failure('invalid-input', 'The data must be a plain object');
    }
    const values = jsonValues({ ...options, rootData: data });
    const evaluation = new Evaluation(values, limits);
    const types = typesOfData(values, evaluation);
    const outcome = checkTree(tree, types, evaluation);
    return outcome.ok
      ? { ok: true, value: outcome.typed.evaluate(evaluation) as FormulaValue }
      : { ok: false, ...(outcome.problems[0] as Problem) };
  } catch (thrown) {
    return { ok: false, ...describe(thrown, source) };
  }
}

function describe<Reason = ProblemReason>(
  thrown: unknown,
  source: unknown,
): Problem<Reason> {
  const text = typeof source === 'string' ? source : '';
  return failureOf(thrown).describe(text);
}

function sourceOf(tree: unknown): string {
  return FormulaTree.isTree(tree) ? tree.source : '';
}

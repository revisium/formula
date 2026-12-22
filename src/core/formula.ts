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
import { Evaluation, type Evaluator } from './program';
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

  static evaluatorOf(typed: unknown): Evaluator {
    if (!TypedFormula.isTyped(typed)) {
      throw new Failure('invalid-input', 'The formula must come from `check`');
    }
    return typed.checked.evaluate;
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
    const checker = new Checker(tree, types, new Budget(limitsOf(options)));
    const checked = checker.check();
    return checked
      ? { ok: true, typed: new TypedFormula(tree, checked) }
      : { ok: false, problems: problemsFound(checker, tree) };
  } catch (thrown) {
    return { ok: false, problems: [describe(thrown, sourceOf(tree))] };
  }
}

function problemsFound(
  { problems }: Checker,
  { source }: FormulaTree,
): Problem<ProblemReason>[] {
  return problems
    .map((problem) => problem.describe<ProblemReason>(source))
    .sort((a, b) => a.offset - b.offset);
}

export function evaluate(
  typed: TypedFormula,
  values: ValueSource,
  options?: LimitOptions,
): EvaluateOutcome {
  try {
    const evaluator = TypedFormula.evaluatorOf(typed);
    const evaluation = new Evaluation(values, limitsOf(options));
    return { ok: true, value: evaluator(evaluation) as FormulaValue };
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
    const checker = new Checker(tree, types, evaluation);
    const checked = checker.check();
    return checked
      ? { ok: true, value: checked.evaluate(evaluation) as FormulaValue }
      : { ok: false, ...(problemsFound(checker, tree)[0] as Problem) };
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

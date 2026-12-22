import type { Node, Origin, PathStep } from '../syntax/ast';
import {
  failureOf,
  invalidInput,
  MOST_PROBLEMS,
  type ErrorReason,
  type Problem,
  type ProblemReason,
  type Reason,
} from '../syntax/failure';
import {
  Budget,
  limitsOf,
  type FormulaLimits,
  type LimitOptions,
} from '../syntax/limits';
import { parseFormula } from '../syntax/parser';
import { pathText as textOfPath, printNode } from '../syntax/print';
import type { ScalarKind, TypeSource, ValueSource } from '../values/types';
import { Evaluation } from '../evaluation/evaluation';
import { BOOLEAN, INTEGER, NUMBER, TEXT } from '../language/functions';
import {
  requireFit,
  type Checked,
  type Parameter,
} from '../language/operation';
import { Checker } from '../check/checker';
import { dataTypes } from '../context/data-types';
import { jsonValues, type JsonContext } from '../context/json-values';
import { readsOf, type Read } from '../context/reads';
import { parseAs, Renaming, type SchemaChange } from '../context/renaming';
import { Surroundings } from '../context/surroundings';

export type FormulaValue = number | string | boolean | null;

/** A parsed formula: only `parse` and `rename` make one. */
export interface FormulaTree {
  readonly source: string;
}

/** A formula ready to be computed over any number of rows. */
export interface Formula {
  readonly tree: FormulaTree;
  /** `null` when the formula can give nothing but null. */
  readonly kind: ScalarKind | 'null';
  readonly nullable: boolean;
  readonly reads: readonly Read[];
  readonly evaluate: (values: ValueSource, options?: LimitOptions) => Outcome;
}

export interface CheckOptions extends LimitOptions {
  /** The kind of value wanted: a formula that gives another one is refused. */
  readonly result?: ScalarKind;
}

export interface Refusal {
  readonly ok: false;
  /** In the order of the text, no more than the first hundred. */
  readonly problems: readonly Problem<ProblemReason>[];
}

type OrRefusal<Success> = ({ readonly ok: true } & Success) | Refusal;

export type ParseOutcome = OrRefusal<{ readonly tree: FormulaTree }>;
export type CompileOutcome = OrRefusal<{ readonly formula: Formula }>;
export type DependenciesOutcome = OrRefusal<{
  readonly reads: readonly Read[];
}>;

export interface EvaluationError<Known = ErrorReason> extends Problem<Known> {
  readonly ok: false;
}

export type Outcome<Known = ErrorReason> =
  | { readonly ok: true; readonly value: FormulaValue }
  | EvaluationError<Known>;

export type RunOptions = LimitOptions & Pick<JsonContext, 'field'>;

/** What a tree stands for, with the limits it is known to keep. */
interface Parsed {
  readonly root: Node;
  readonly limits: FormulaLimits;
}

const parsedTrees = new WeakMap<FormulaTree, Parsed>();

function treeOf(source: string, parsed: Parsed): FormulaTree {
  const tree = Object.freeze({ source });
  parsedTrees.set(tree, parsed);
  return tree;
}

const LIMITS_OF_TREES = ['sourceLength', 'nestingDepth', 'treeNodes'] as const;

/** A tree that was parsed with looser limits has to keep the limits of this call too. */
function rootWithin(tree: FormulaTree, limits: FormulaLimits): Node {
  const parsed = parsedTrees.get(tree);
  if (!parsed) {
    throw invalidInput('The tree must come from `parse` or `rename`');
  }
  const isStricter = LIMITS_OF_TREES.some(
    (name) => limits[name] < parsed.limits[name],
  );
  return isStricter ? parseFormula(tree.source, limits) : parsed.root;
}

function refusalOf(source: unknown, failures: readonly unknown[]): Refusal {
  const problems = failures
    .map((thrown) => failureOf(thrown).describe<ProblemReason>(source))
    .sort((one, other) => one.offset - other.offset)
    .slice(0, MOST_PROBLEMS);
  return { ok: false, problems };
}

function sourceOf(tree: FormulaTree): string {
  return parsedTrees.has(tree) ? tree.source : '';
}

export function parse(source: string, options?: LimitOptions): ParseOutcome {
  try {
    const limits = limitsOf(options);
    const root = parseText(source, limits);
    return { ok: true, tree: treeOf(source, { root, limits }) };
  } catch (thrown) {
    return refusalOf(source, [thrown]);
  }
}

function parseText(source: unknown, limits: FormulaLimits): Node {
  if (typeof source !== 'string') {
    throw invalidInput('The formula must be a string');
  }
  return parseFormula(source, limits);
}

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
  const checker = new Checker(types, new Budget(limits));
  const checked = checker.check(root, tree.source);
  if (!checked) {
    return refusalOf(tree.source, checker.problems);
  }
  requireResult(checked, result);
  const formula: Formula = {
    tree,
    kind: checked.type.kind as Formula['kind'],
    nullable: checked.nullable,
    reads: readsOf(root, new Surroundings(types.field, limits)),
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

const RESULTS: ReadonlyMap<unknown, Parameter> = new Map([
  ['integer', INTEGER],
  ['number', NUMBER],
  ['text', TEXT],
  ['boolean', BOOLEAN],
]);

function requireResult(formula: Checked, wanted: unknown): void {
  const result = RESULTS.get(wanted);
  if (result) {
    requireFit(result, formula);
  } else if (wanted !== undefined) {
    throw invalidInput('There is no such kind of a result');
  }
}

/** Apart from `check`, so that a formula keeps nothing but its evaluator. */
function evaluationOf(
  { source }: FormulaTree,
  { evaluate }: Checked,
): Formula['evaluate'] {
  return (values, options) => {
    let evaluation: Evaluation | undefined;
    try {
      evaluation = new Evaluation(values, limitsOf(options));
      return { ok: true, value: evaluate(evaluation) as FormulaValue };
    } catch (thrown) {
      return errorOf(thrown, source, evaluation);
    }
  };
}

function errorOf<Known extends Reason>(
  thrown: unknown,
  source: unknown,
  evaluation?: Evaluation,
): EvaluationError<Known> {
  const failure = failureOf(thrown);
  failure.locate(evaluation?.place);
  return { ok: false, ...failure.describe<Known>(source) };
}

/**
 * Computes a formula over plain JSON data in one call, with the types of the fields taken from
 * the data. One budget covers the check and the evaluation.
 */
export function run(
  source: string,
  data: Readonly<Record<string, unknown>>,
  options?: RunOptions,
): Outcome<Reason> {
  let evaluation: Evaluation | undefined;
  try {
    const limits = limitsOf(options);
    const root = parseText(source, limits);
    const field = options?.field;
    const values = jsonValues({ rootData: data, field, limits });
    evaluation = new Evaluation(values, limits);
    const checker = new Checker(dataTypes(evaluation), evaluation);
    const checked = checker.check(root, source);
    if (!checked) {
      const { problems } = refusalOf(source, checker.problems);
      return { ok: false, ...(problems[0] as Problem) };
    }
    return { ok: true, value: checked.evaluate(evaluation) as FormulaValue };
  } catch (thrown) {
    return errorOf(thrown, source, evaluation);
  }
}

/**
 * Everything a formula reads, in the order of the text. `field` tells where the formula is, such
 * as `orders[0].total`, and so the paths of the reads.
 */
export function dependencies(
  tree: FormulaTree,
  field?: string,
  options?: LimitOptions,
): DependenciesOutcome {
  try {
    const limits = limitsOf(options);
    const root = rootWithin(tree, limits);
    return { ok: true, reads: readsOf(root, new Surroundings(field, limits)) };
  } catch (thrown) {
    return refusalOf(sourceOf(tree), [thrown]);
  }
}

/**
 * Writes a formula in the canonical way; `parse` reads the same formula again. The text may be
 * longer than the source, and so than the limit of `parse`.
 */
export function print(tree: FormulaTree): string {
  const parsed = parsedTrees.get(tree);
  if (!parsed) {
    throw new TypeError('The tree must come from `parse` or `rename`');
  }
  return printNode(parsed.root);
}

/** The text of a path such as `orders[0].price`; an empty one for what is no path. */
export function pathText(steps: readonly PathStep[], origin?: Origin): string {
  try {
    return textOfPath(steps, origin);
  } catch {
    return '';
  }
}

/**
 * The formula that reads the same values after places of the schema were renamed or moved; the
 * rest of its text stays as it is. The tree itself is given back when nothing changes.
 */
export function rename(
  tree: FormulaTree,
  change: SchemaChange,
  options?: LimitOptions,
): ParseOutcome {
  try {
    const limits = limitsOf(options);
    const root = rootWithin(tree, limits);
    const renaming = new Renaming(tree.source, change, new Budget(limits));
    const source = renaming.rewrite(root);
    if (renaming.failures.length > 0) {
      return refusalOf(tree.source, renaming.failures);
    }
    if (source === tree.source) {
      return { ok: true, tree };
    }
    const meant = renaming.meant(root);
    const parsed = { root: parseAs(meant, source, limits), limits };
    return { ok: true, tree: treeOf(source, parsed) };
  } catch (thrown) {
    return refusalOf(sourceOf(tree), [thrown]);
  }
}

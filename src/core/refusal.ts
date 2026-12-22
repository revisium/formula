import {
  Failure,
  failureOf,
  type Problem,
  type ProblemReason,
} from './failure';
import { FormulaTree } from './formula-tree';

export interface Refusal {
  readonly ok: false;
  readonly problems: readonly Problem<ProblemReason>[];
}

/** What a public function answers about anything thrown while it worked. */
export function refusalOf(thrown: unknown, source: unknown): Refusal {
  const text = typeof source === 'string' ? source : '';
  return { ok: false, problems: [failureOf(thrown).describe(text)] };
}

/** The problems in the order of the text. */
export function refusalOfAll(
  failures: readonly Failure[],
  source: string,
): Refusal {
  const inOrder = [...failures].sort((a, b) => a.offset - b.offset);
  return {
    ok: false,
    problems: inOrder.map((failure) => failure.describe(source)),
  };
}

export function sourceOf(tree: unknown): string {
  return FormulaTree.isTree(tree) ? tree.source : '';
}

export function requireTree(tree: unknown): asserts tree is FormulaTree {
  if (!FormulaTree.isTree(tree)) {
    throw new Failure('invalid-input', 'The tree must come from `parse`');
  }
}

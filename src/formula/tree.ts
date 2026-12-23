import { Budget } from '../base/budget';
import { invalidInput } from '../base/failure';
import {
  limitsOf,
  type FormulaLimits,
  type LimitOptions,
} from '../base/limits';
import type { Node, Origin, PathStep } from '../syntax/ast';
import { parseFormula } from '../syntax/parser';
import { pathText as textOfPath, printNode } from '../syntax/print';
import { readsOf, type Read } from '../context/reads';
import { parseAs, Renaming, type SchemaChange } from '../context/renaming';
import { stepsOf, Surroundings } from '../context/surroundings';
import { refusalOf, type OrRefusal } from './outcome';

/** A parsed formula: only `parse` and `rename` make one. */
export interface FormulaTree {
  readonly source: string;
}

export type ParseOutcome = OrRefusal<{ readonly tree: FormulaTree }>;

export type DependenciesOutcome = OrRefusal<{
  readonly reads: readonly Read[];
}>;

/** What a tree stands for, with the limits it is known to keep. */
interface Parsed {
  readonly root: Node;
  readonly limits: FormulaLimits;
}

const NO_TREE = 'The tree must come from `parse` or `rename`';

const parsedTrees = new WeakMap<FormulaTree, Parsed>();

export function treeOf(source: string, parsed: Parsed): FormulaTree {
  const tree = Object.freeze({ source });
  parsedTrees.set(tree, parsed);
  return tree;
}

const LIMITS_OF_TREES = ['sourceLength', 'nestingDepth', 'treeNodes'] as const;

/** A tree that was parsed with looser limits has to keep the limits of this call too. */
export function rootWithin(tree: FormulaTree, limits: FormulaLimits): Node {
  const parsed = parsedTrees.get(tree);
  if (!parsed) {
    throw invalidInput(NO_TREE);
  }
  const isStricter = LIMITS_OF_TREES.some(
    (name) => limits[name] < parsed.limits[name],
  );
  return isStricter ? parseFormula(tree.source, limits) : parsed.root;
}

export function sourceOf(tree: FormulaTree): string {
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

export function parseText(source: unknown, limits: FormulaLimits): Node {
  if (typeof source !== 'string') {
    throw invalidInput('The formula must be a string');
  }
  return parseFormula(source, limits);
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
    return { ok: true, reads: readsOf(root, Surroundings.at(field, limits)) };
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
    throw new TypeError(NO_TREE);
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
 * The steps of a place such as `lines[*].price`, none for the row as such, whose place is empty;
 * `undefined` for what is no place.
 */
export function placeSteps(place: string): PathStep[] | undefined {
  try {
    return stepsOf(place);
  } catch {
    return undefined;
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

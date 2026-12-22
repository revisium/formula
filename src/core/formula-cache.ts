import { parseTree, type FormulaTree } from './formula-tree';
import type { FormulaLimits } from './limits';

/** Parsed formulas by their text, the least recently used forgotten first. */
export class FormulaCache {
  private readonly trees = new Map<string, FormulaTree>();
  private sourceLength = 0;

  get size(): { formulas: number; source: number } {
    return { formulas: this.trees.size, source: this.sourceLength };
  }

  get(source: unknown, limits: FormulaLimits): FormulaTree {
    const known = this.trees.get(source as string);
    if (!known?.fits(limits)) {
      const tree = parseTree(source, limits);
      this.remember(tree, limits);
      return tree;
    }
    this.trees.delete(known.source);
    this.trees.set(known.source, known);
    return known;
  }

  private remember(tree: FormulaTree, limits: FormulaLimits): void {
    this.forget(tree.source);
    this.trees.set(tree.source, tree);
    this.sourceLength += tree.source.length;
    for (const source of this.trees.keys()) {
      const isFull =
        this.trees.size > limits.cachedFormulas ||
        this.sourceLength > limits.cachedSource;
      if (!isFull) {
        return;
      }
      this.forget(source);
    }
  }

  private forget(source: string): void {
    if (this.trees.delete(source)) {
      this.sourceLength -= source.length;
    }
  }
}

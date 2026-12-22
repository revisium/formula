import { parseTree } from './formula-tree';
import type { FormulaLimits } from './limits';
import { UntypedFormula } from './untyped-formula';

/** Formulas by their text, the least recently used forgotten first. */
export class FormulaCache {
  private readonly formulas = new Map<string, UntypedFormula>();
  private sourceLength = 0;

  get size(): { formulas: number; source: number } {
    return { formulas: this.formulas.size, source: this.sourceLength };
  }

  get(source: unknown, limits: FormulaLimits): UntypedFormula {
    const known = this.formulas.get(source as string);
    if (!known?.tree.fits(limits)) {
      const formula = new UntypedFormula(parseTree(source, limits));
      this.remember(formula, limits);
      return formula;
    }
    this.formulas.delete(known.tree.source);
    this.formulas.set(known.tree.source, known);
    return known;
  }

  private remember(formula: UntypedFormula, limits: FormulaLimits): void {
    const { source } = formula.tree;
    this.forget(source);
    this.formulas.set(source, formula);
    this.sourceLength += source.length;
    for (const oldest of this.formulas.keys()) {
      const isFull =
        this.formulas.size > limits.cachedFormulas ||
        this.sourceLength > limits.cachedSource;
      if (!isFull) {
        return;
      }
      this.forget(oldest);
    }
  }

  private forget(source: string): void {
    if (this.formulas.delete(source)) {
      this.sourceLength -= source.length;
    }
  }
}

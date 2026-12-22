import { Checker } from './checker';
import { DataTypes, areAnsweredAlike } from './data-types';
import type { Failure } from './failure';
import type { FormulaTree } from './formula-tree';
import type { FormulaLimits } from './limits';
import { Evaluation, type Evaluator } from './program';
import type { ValueSource } from './types';

interface Typing {
  readonly evaluate: Evaluator;
  readonly questions: DataTypes['questions'];
  readonly steps: number;
  readonly nestingDepth: number;
}

/**
 * A formula whose types come from the rows. It is typed again only for a row of other kinds,
 * and a row never gives another outcome because of the rows before it.
 */
export class UntypedFormula {
  private typing: Typing | undefined;

  constructor(readonly tree: FormulaTree) {}

  evaluate(values: ValueSource, limits: FormulaLimits): unknown {
    const known = new Evaluation(values, limits);
    if (this.typing && isFor(this.typing, known)) {
      return this.typing.evaluate(known);
    }
    const evaluation = new Evaluation(values, limits);
    this.typing = this.typeFor(evaluation);
    return this.typing.evaluate(evaluation);
  }

  private typeFor(row: Evaluation): Typing {
    const types = new DataTypes(row);
    const checker = new Checker(this.tree, types, row);
    const checked = checker.check();
    if (!checked) {
      throw checker.problems[0] as Failure;
    }
    return {
      evaluate: checked.evaluate,
      questions: types.questions,
      steps: types.stepsOfCheck,
      nestingDepth: row.limits.nestingDepth,
    };
  }
}

/** Charges the check it replaces, so that the limits do not depend on the rows before. */
function isFor(typing: Typing, row: Evaluation): boolean {
  if (typing.nestingDepth !== row.limits.nestingDepth) {
    return false;
  }
  try {
    row.spend(typing.steps);
    return areAnsweredAlike(typing.questions, row);
  } catch {
    return false;
  }
}

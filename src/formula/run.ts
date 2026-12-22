import { Budget } from '../base/budget';
import { limitsOf, type LimitOptions } from '../base/limits';
import type { Problem, Reason } from '../base/reasons';
import { Evaluation } from '../evaluation/evaluation';
import { dataTypes } from '../context/data-types';
import { jsonValues } from '../context/json-values';
import { typed } from './compile';
import { errorOf, type FormulaValue, type ValueOutcome } from './outcome';
import { parseText } from './tree';

export interface RunOptions extends LimitOptions {
  /** Where the formula is, such as `orders[0].lines[1].total`; in the row when absent. */
  readonly field?: string;
}

/**
 * Computes a formula over plain JSON data in one call, with the types of the fields taken from
 * the data. One budget covers the check and the evaluation.
 */
export function run(
  source: string,
  data: Readonly<Record<string, unknown>>,
  options?: RunOptions,
): ValueOutcome<Reason> {
  let evaluation: Evaluation | undefined;
  try {
    const limits = limitsOf(options);
    const root = parseText(source, limits);
    const field = options?.field;
    const values = jsonValues(data, field, { limits });
    const budget = new Budget(limits);
    evaluation = new Evaluation(values, budget);
    const outcome = typed(root, source, dataTypes(evaluation), budget);
    if (!outcome.ok) {
      return { ok: false, ...(outcome.problems[0] as Problem) };
    }
    const value = outcome.checked.evaluate(evaluation) as FormulaValue;
    return { ok: true, value };
  } catch (thrown) {
    return errorOf(thrown, source, evaluation);
  }
}

import { Budget } from '../base/budget';
import { limitsOf, type LimitOptions } from '../base/limits';
import type { Problem, Reason } from '../base/reasons';
import { Evaluation } from '../evaluation/evaluation';
import { Checker } from '../check/checker';
import { dataTypes } from '../context/data-types';
import { jsonValues, type JsonContext } from '../context/json-values';
import { errorOf, refusalOf, type FormulaValue, type Outcome } from './outcome';
import { parseText } from './tree';

export type RunOptions = LimitOptions & Pick<JsonContext, 'field'>;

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
    const budget = new Budget(limits);
    evaluation = new Evaluation(values, budget);
    const checker = new Checker(dataTypes(evaluation), budget);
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

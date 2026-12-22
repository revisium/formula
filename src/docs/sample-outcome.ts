import {
  compile,
  fieldTypes,
  jsonValues,
  type FormulaValue,
  type Problem,
} from '../index';
import { sampleFields, sampleRow } from './sample';

export type SampleOutcome =
  | { readonly ok: true; readonly value: FormulaValue }
  | ({ readonly ok: false } & Problem);

/** What a formula gives for the sample row, or the first thing that is wrong with it. */
export function sampleOutcome(source: string, field?: string): SampleOutcome {
  const compiled = compile(source, fieldTypes(sampleFields, field));
  if (!compiled.ok) {
    return { ok: false, ...(compiled.problems[0] as Problem) };
  }
  return compiled.formula.evaluate(jsonValues({ rootData: sampleRow, field }));
}

export function sampleProblem(source: string): Problem {
  const outcome = sampleOutcome(source);
  if (outcome.ok) {
    throw new Error(`Nothing is wrong with \`${source}\``);
  }
  return outcome;
}

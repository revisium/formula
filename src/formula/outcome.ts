import { failureOf } from '../base/failure';
import type {
  ErrorReason,
  Problem,
  ProblemReason,
  Reason,
} from '../base/reasons';
import type { Evaluation } from '../evaluation/evaluation';

export type FormulaValue = number | string | boolean | null;

export interface Refusal {
  readonly ok: false;
  /** In the order of the text, no more than the first hundred. */
  readonly problems: readonly Problem<ProblemReason>[];
}

export type OrRefusal<Success> = ({ readonly ok: true } & Success) | Refusal;

export interface EvaluationError<Known = ErrorReason> extends Problem<Known> {
  readonly ok: false;
}

export type ValueOutcome<Known = ErrorReason> =
  | { readonly ok: true; readonly value: FormulaValue }
  | EvaluationError<Known>;

/** How many problems one refusal tells of. */
export const MOST_PROBLEMS = 100;

export function refusalOf(
  source: unknown,
  failures: readonly unknown[],
): Refusal {
  const problems = failures
    .map((thrown) => failureOf(thrown).describe<ProblemReason>(source))
    .sort((one, other) => one.offset - other.offset)
    .slice(0, MOST_PROBLEMS);
  return { ok: false, problems };
}

export function errorOf<Known extends Reason>(
  thrown: unknown,
  source: unknown,
  evaluation?: Evaluation,
): EvaluationError<Known> {
  const failure = failureOf(thrown);
  failure.locate(evaluation?.place);
  return { ok: false, ...failure.describe<Known>(source) };
}

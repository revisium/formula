const PROBLEMS = {
  syntax: 'This is not a formula',
  'unknown-field': 'There is no such field',
  'unknown-function': 'There is no such function',
  'unknown-context': 'There is no such place around the formula',
  arity: 'The number of arguments is wrong',
  'unsupported-type': 'Formulas cannot read a field of this type',
  'type-mismatch': 'The kind of the value does not fit',
  'mixed-lists': 'One expression cannot walk two different lists',
  'not-scalar': 'A formula must give a single value',
  unreachable: 'The field cannot be read in the same way at its new place',
  /** Reserved for formulas that read one another; nothing gives it yet. */
  cycle: 'The field depends on itself',
};

const ERRORS = {
  'division-by-zero': 'Division by zero',
  'non-finite': 'The result is not a finite number',
  'out-of-range': 'The whole number is too large to be exact',
  'data-mismatch': 'The value in the data is not of the declared kind',
  upstream: 'The value read is itself an error',
};

const EITHER = {
  'invalid-value': 'The value is outside of what is allowed',
  limit: 'The formula exceeds a limit',
  'invalid-input': 'The given arguments could not be read',
};

/** What a failure says when nothing more is known of it. */
export const MESSAGES = { ...PROBLEMS, ...ERRORS, ...EITHER };

/** Found when a formula is saved. */
export type ProblemReason = keyof typeof PROBLEMS | keyof typeof EITHER;

/** Found when a formula is computed for a row. */
export type ErrorReason = keyof typeof ERRORS | keyof typeof EITHER;

export type Reason = ProblemReason | ErrorReason;

export interface Problem<Known = Reason> {
  readonly reason: Known;
  /** For the author of the formula: never holds a value of the row. */
  readonly message: string;
  /** Where in the source of the formula the offending fragment starts. */
  readonly offset: number;
  /** What the host told about a value it could not give, for `upstream`. */
  readonly cause?: unknown;
}

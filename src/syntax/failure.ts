import { isShowable, messageText, shorten } from '../base/visible';
import type { Span } from './ast';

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

const MESSAGES = { ...PROBLEMS, ...ERRORS, ...EITHER };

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
  readonly origin?: unknown;
}

export interface FailureDetails {
  /** What to do about it, in words. */
  readonly hint?: string;
  readonly span?: Span;
  /** The same expression as it may have been meant. */
  readonly instead?: string;
  /** What a host told about a value it could not give. */
  readonly origin?: unknown;
}

/** A fragment, and the operator in it that the offset should point at. */
export type Place = Span & { readonly at?: number };

/** The text to write in place of a whole expression, and what else to say of it. */
export interface Suggestion {
  readonly text: string;
  readonly whole: Span;
  readonly note: string;
}

/** How many problems one refusal tells of. */
export const MOST_PROBLEMS = 100;

const failures = new WeakSet<object>();

/** Carries a problem to the public function that returns it; never leaves the library. */
export class Failure extends Error {
  /** The expression as it may have been meant: a guess, shown only by `suggest`. */
  instead: string | undefined;
  private place: Place | undefined;
  private suggestion: Suggestion | undefined;

  constructor(
    readonly reason: Reason,
    message: string = MESSAGES[reason],
    private readonly details: FailureDetails = {},
  ) {
    super(message);
    this.place = details.span;
    this.instead = details.instead;
    failures.add(this);
  }

  /** Reads no property of a foreign value: it may be a proxy with throwing traps. */
  static isFailure(value: unknown): value is Failure {
    return failures.has(value as object);
  }

  /** Whether nothing more can be found out about the formula. */
  get isFatal(): boolean {
    return this.reason === 'limit' || this.reason === 'invalid-input';
  }

  /** The innermost place wins: an outer expression only passes the failure on. */
  locate(place: Place | undefined): void {
    this.place ??= place;
  }

  /** For a failure in another text than the source its author sees. */
  forgetPlace(): void {
    this.place = { start: 0, end: 0 };
  }

  /** What to write for a whole expression, the failed one or one around it. */
  suggest(text: string, whole: Span, note = ''): void {
    this.suggestion = { text, whole, note };
  }

  get suggested(): Suggestion | undefined {
    return this.suggestion;
  }

  withdrawSuggestion(): void {
    this.suggestion = undefined;
  }

  describe<Known>(given: unknown): Problem<Known> {
    const source = typeof given === 'string' ? given : '';
    const { start = 0, end = 0, at = start } = this.place ?? {};
    const fragment = shorten(source.slice(start, end));
    const quoted = fragment && `: \`${fragment}\``;
    const { origin } = this.details;
    const hint = this.hintAfter(fragment, source);
    return {
      reason: this.reason as Known,
      message: messageText(this.message + quoted + (hint ? `; ${hint}` : '')),
      offset: at,
      ...(origin !== undefined && { origin }),
    };
  }

  private hintAfter(fragment: string, source: string): string | undefined {
    if (!this.suggestion || !isShowable(this.suggestion.text)) {
      return this.details.hint;
    }
    const { text, whole, note } = this.suggestion;
    const replaced = shorten(source.slice(whole.start, whole.end));
    const place = replaced === fragment ? '' : `instead of \`${replaced}\` `;
    return `${place}write \`${text}\`${note}`;
  }
}

/** Turns anything thrown, by this library or by the data of the caller, into a failure. */
export function failureOf(thrown: unknown): Failure {
  if (Failure.isFailure(thrown)) {
    return thrown;
  }
  return isStackExhaustion(thrown)
    ? new Failure('limit', 'The call stack has no room for this formula')
    : new Failure('invalid-input');
}

export function invalidInput(message: string): Failure {
  return new Failure('invalid-input', message);
}

function isStackExhaustion(thrown: unknown): boolean {
  try {
    return (
      thrown instanceof Error &&
      /call stack size exceeded|too much recursion/i.test(thrown.message)
    );
  } catch {
    return false;
  }
}

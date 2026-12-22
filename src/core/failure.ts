import type { SourceSpan } from '../syntax';

export type ProblemReason =
  | 'syntax'
  | 'unknown-field'
  | 'unknown-function'
  | 'arity'
  | 'type-mismatch'
  | 'not-scalar'
  | 'mixed-collections'
  | 'unreachable'
  | 'non-finite'
  | 'invalid-value'
  | 'limit'
  | 'invalid-input';

export type FailureReason =
  | 'division-by-zero'
  | 'non-finite'
  | 'invalid-value'
  | 'type-mismatch'
  | 'limit'
  | 'invalid-input';

export interface Problem<Reason = ProblemReason | FailureReason> {
  readonly reason: Reason;
  /** For the author of the formula: never holds a value of the row. */
  readonly message: string;
  /** Where in the source text the offending fragment starts. */
  readonly offset: number;
}

const LONGEST_FRAGMENT = 80;

const failures = new WeakSet<object>();

/** Carries a problem to the public function that returns it; never leaves `src/core`. */
export class Failure extends Error {
  private readonly reason: ProblemReason | FailureReason;
  private span: SourceSpan | undefined;

  constructor(
    reason: ProblemReason | FailureReason,
    message: string,
    span?: SourceSpan,
  ) {
    super(message);
    this.reason = reason;
    this.span = span;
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

  get offset(): number {
    return this.span?.start ?? 0;
  }

  /** The innermost place wins: an outer expression only passes the failure on. */
  locate(span: SourceSpan): void {
    this.span ??= span;
  }

  describe<Reason>(source: string): Problem<Reason> {
    const reason = this.reason as Reason;
    if (!this.span) {
      return { reason, message: this.message, offset: 0 };
    }
    const { start, end } = this.span;
    const fragment = shorten(source.slice(start, end));
    const message = fragment
      ? `${this.message}: \`${fragment}\``
      : this.message;
    return { reason, message, offset: start };
  }
}

function shorten(fragment: string): string {
  return fragment.length > LONGEST_FRAGMENT
    ? `${fragment.slice(0, LONGEST_FRAGMENT)}…`
    : fragment;
}

/** Turns anything thrown, by this module or by the caller's data, into a failure. */
export function failureOf(thrown: unknown): Failure {
  if (Failure.isFailure(thrown)) {
    return thrown;
  }
  return isStackExhaustion(thrown)
    ? new Failure('limit', 'The call stack has no room for this formula')
    : new Failure('invalid-input', 'The given arguments could not be read');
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

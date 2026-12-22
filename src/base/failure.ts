import { MESSAGES, type Problem, type Reason } from './reasons';
import { isShowable, messageText, shorten } from './visible';

/** Where something is written: offsets in the source of the formula. */
export interface Span {
  readonly start: number;
  readonly end: number;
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
export type Fragment = Span & { readonly at?: number };

/** The text to write in place of a whole expression, and what else to say of it. */
export interface Suggestion {
  readonly text: string;
  readonly whole: Span;
  readonly note: string;
}

const failures = new WeakSet<object>();

/** Carries a problem to the public function that returns it; never leaves the library. */
export class Failure extends Error {
  /** The expression as it may have been meant: a guess, shown only by `suggest`. */
  instead: string | undefined;
  private place: Fragment | undefined;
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
  locate(place: Fragment | undefined): void {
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

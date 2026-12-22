import { Failure } from './failure';

const SPACES = /[ \t\n\r]*/y;
const OPERATOR = /(?:or|and|not)(?!\w)|[=!<>]=|[-+*/%^<>]/y;

/** What is written out of habit from other languages. */
const HABITS: readonly (readonly [written: string, hint: string])[] = [
  ['&&', 'write `and`'],
  ['||', 'write `or`'],
  ['??', 'write `coalesce(a, b)`'],
  ['?', 'write `if(condition, a, b)`'],
  ['!', 'write `not`'],
  ['=', 'write `==`'],
];

/** Goes through the source token by token, spaces after a token taken with it. */
export class Scanner {
  private offset = 0;
  private tokenEnd = 0;
  private operator = { at: -1, text: '' };

  constructor(readonly source: string) {
    this.match(SPACES);
  }

  get position(): number {
    return this.offset;
  }

  /** Where the last token ended, before the spaces after it. */
  get lastTokenEnd(): number {
    return this.tokenEnd;
  }

  get next(): string {
    return this.source.charAt(this.offset);
  }

  match(token: RegExp): string | undefined {
    const text = this.matchExactly(token);
    if (text !== undefined) {
      this.tokenEnd = this.offset;
      this.matchExactly(SPACES);
    }
    return text;
  }

  /** Leaves the spaces after it, which belong to a text. */
  matchExactly(token: RegExp): string | undefined {
    token.lastIndex = this.offset;
    if (!token.test(this.source)) {
      return undefined;
    }
    const start = this.offset;
    this.offset = token.lastIndex;
    return this.source.slice(start, this.offset);
  }

  take(symbol: string): boolean {
    if (!this.source.startsWith(symbol, this.offset)) {
      return false;
    }
    this.offset += symbol.length;
    this.tokenEnd = this.offset;
    this.matchExactly(SPACES);
    return true;
  }

  peekOperator(): string {
    if (this.operator.at !== this.offset) {
      const at = this.offset;
      const text = this.matchExactly(OPERATOR) ?? '';
      this.offset = at;
      this.operator = { at, text };
    }
    return this.operator.text;
  }

  takeOperator(operator: string): boolean {
    return this.peekOperator() === operator && this.take(operator);
  }

  requireGapAfterNumber(): void {
    if (this.offset === this.tokenEnd && /\w/.test(this.next)) {
      throw this.unexpected('an operator after a number');
    }
  }

  /** An opening that is not closed before the end is reported where it is. */
  expectClosing(symbol: string, openedAt: number, end = ''): void {
    if (this.next === '' || this.next === end) {
      const opening = this.source.charAt(openedAt);
      throw syntaxFailure(
        `Unclosed \`${opening}\`, expected \`${symbol}\``,
        openedAt,
      );
    }
    if (!this.take(symbol)) {
      throw this.unexpected(`\`${symbol}\``);
    }
  }

  unexpected(expected: string): Failure {
    const found = this.source.codePointAt(this.offset);
    const given =
      found === undefined
        ? 'end of the formula'
        : `\`${String.fromCodePoint(found)}\``;
    const [, hint] =
      HABITS.find(([written]) =>
        this.source.startsWith(written, this.offset),
      ) ?? [];
    const message = `Unexpected ${given}, expected ${expected}`;
    return syntaxFailure(message, this.offset, hint);
  }
}

export function syntaxFailure(
  message: string,
  at: number,
  hint?: string,
): Failure {
  return new Failure('syntax', message, { hint, span: { start: at, end: at } });
}

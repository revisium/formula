import { Failure } from '../base/failure';
import { shorten } from '../base/visible';

const SPACES = /[ \t\n\r]*/y;
const WORD_OR_CHARACTER = /\w+|[^]/uy;
const OPERATOR = /(?:or|and|not)(?!\w)|[=!<>]=|[-+*/%^<>]/y;

/** Text is joined by nothing else. */
export const TEMPLATE = '"{a}{b}"';
export const TEMPLATE_HINT = `text is joined in a template: \`${TEMPLATE}\``;

/** What is written out of habit from other languages. */
const HABITS: readonly (readonly [written: string, hint: string])[] = [
  ['&&', 'the word for it is `and`'],
  ['&', TEMPLATE_HINT],
  ['||', 'the word for it is `or`'],
  ['??', 'a value instead of null is given by `coalesce`'],
  ['?', 'a choice is made by `if`'],
  ['!', 'the word for it is `not`'],
  ['=', 'values are compared by `==`'],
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
    const at = this.offset;
    const found = this.matchExactly(WORD_OR_CHARACTER);
    const given = found ? `\`${shorten(found)}\`` : 'end of the formula';
    const [, hint] =
      HABITS.find(([written]) => this.source.startsWith(written, at)) ?? [];
    const message = `Unexpected ${given}, expected ${expected}`;
    return syntaxFailure(message, at, hint);
  }
}

export function syntaxFailure(
  message: string,
  at: number,
  hint?: string,
): Failure {
  return new Failure('syntax', message, { hint, span: { start: at, end: at } });
}

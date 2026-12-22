import { FormulaSyntaxError } from './syntax-error';

const LAST_SPACE_CODE = 0x20;

export const NUMBER = /\d+(?:\.\d+)?/y;
export const WORD = /[\p{L}_][\p{L}\d_]*/uy;
export const ROOT_PATH = /\/[\p{L}\d_]+/uy;
export const RELATIVE_PATH = /(?:\.\.\/)+[\p{L}\d_]+/uy;
export const CONTEXT_TOKEN = /[@#](?:parent\.)*(?:root\.)?[\p{L}\d_]+/uy;

const STRING = /"[^"\\]*(?:\\[^][^"\\]*)*"|'[^'\\]*(?:\\[^][^'\\]*)*'/y;

export class Scanner {
  private offset = 0;
  private tokenEnd = 0;

  constructor(private readonly source: string) {
    this.skipSpaces();
  }

  get position(): number {
    return this.offset;
  }

  /** Where the last taken token ended, before the spaces after it. */
  get lastTokenEnd(): number {
    return this.tokenEnd;
  }

  get atEnd(): boolean {
    return this.offset >= this.source.length;
  }

  peek(length: number): string {
    return this.source.slice(this.offset, this.offset + length);
  }

  textSince(start: number): string {
    return this.source.slice(start, this.tokenEnd);
  }

  take(symbol: string): boolean {
    if (!this.source.startsWith(symbol, this.offset)) {
      return false;
    }
    this.advanceTo(this.offset + symbol.length);
    return true;
  }

  match(token: RegExp): string | null {
    token.lastIndex = this.offset;
    if (!token.test(this.source)) {
      return null;
    }
    const start = this.offset;
    this.advanceTo(token.lastIndex);
    return this.textSince(start);
  }

  matchString(): string | null {
    const quote = this.peek(1);
    if (quote !== '"' && quote !== "'") {
      return null;
    }
    const literal = this.match(STRING);
    if (literal === null) {
      throw new FormulaSyntaxError(`Missing closing \`${quote}\``, this.offset);
    }
    return literal.slice(1, -1).replaceAll(/\\(.)/g, '$1');
  }

  expect(symbol: string): void {
    if (!this.take(symbol)) {
      throw this.unexpected(`\`${symbol}\``);
    }
  }

  expectClosing(symbol: string, openedAt: number): void {
    if (this.atEnd) {
      const opening = this.source.charAt(openedAt);
      throw new FormulaSyntaxError(
        `Unclosed \`${opening}\`, expected \`${symbol}\``,
        openedAt,
      );
    }
    this.expect(symbol);
  }

  unexpected(expected: string): FormulaSyntaxError {
    return new FormulaSyntaxError(
      `Unexpected ${this.describeNext()}, expected ${expected}`,
      this.offset,
    );
  }

  private describeNext(): string {
    const codePoint = this.source.codePointAt(this.offset);
    if (codePoint === undefined) {
      return 'end of input';
    }
    return `\`${String.fromCodePoint(codePoint)}\``;
  }

  private advanceTo(end: number): void {
    this.tokenEnd = end;
    this.offset = end;
    this.skipSpaces();
  }

  private skipSpaces(): void {
    while (this.source.charCodeAt(this.offset) <= LAST_SPACE_CODE) {
      this.offset++;
    }
  }
}

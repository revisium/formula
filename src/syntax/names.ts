import { syntaxFailure, type Scanner } from './scanner';

const WORD = /[A-Za-z_]\w*/y;
const RESERVED_WITH_AT = /@sys(?!\w)/y;
const QUOTED = /`(?:(?![`\\])[ -\uffff]|\\[`\\])+`/y;

const RESERVED: ReadonlySet<string> = new Set([
  'true',
  'false',
  'null',
  'and',
  'or',
  'not',
  'in',
  'is',
  'where',
  '@sys',
]);

const PLAIN_NAME = /^[A-Za-z_]\w*$/;

/** A name as it is written in a formula: in backticks when it is no plain word. */
export function nameText(name: string): string {
  if (PLAIN_NAME.test(name) && !RESERVED.has(name)) {
    return name;
  }
  const inside = name.replaceAll(/[`\\]/g, String.raw`\$&`);
  return `\`${inside}\``;
}

export function readWord(scanner: Scanner): string | undefined {
  return scanner.match(WORD);
}

export function readQuotedName(scanner: Scanner): string | undefined {
  const quoted = scanner.match(QUOTED);
  if (quoted === undefined && scanner.next === '`') {
    throw syntaxFailure(
      'This is not a name in backticks',
      scanner.position,
      'a backtick and a backslash in a name are written after a backslash',
    );
  }
  return quoted?.slice(1, -1).replaceAll(/\\(.)/g, '$1');
}

export function requireName(scanner: Scanner): string {
  const at = scanner.position;
  const word = readWord(scanner) ?? scanner.match(RESERVED_WITH_AT);
  if (word !== undefined) {
    requireUnreserved(word, at);
    return word;
  }
  const quoted = readQuotedName(scanner);
  if (quoted === undefined) {
    throw scanner.unexpected('a field name');
  }
  return quoted;
}

export function requireUnreserved(word: string, at: number): void {
  if (RESERVED.has(word)) {
    throw syntaxFailure(
      `The word \`${word}\` is reserved`,
      at,
      `a field of that name is written in backticks`,
    );
  }
}

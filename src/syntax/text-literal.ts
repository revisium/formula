import type { Node } from './ast';
import { syntaxFailure, type Scanner } from './scanner';

/** Control characters come before the space: none of them is plain. */
const PLAIN: Readonly<Record<string, RegExp>> = {
  '"': /(?:(?!["\\{}])[ -\uffff])+/y,
  "'": /(?:(?!['\\{}])[ -\uffff])+/y,
};
const ESCAPE = /\\(?:[\\"'ntr{}]|u\{[0-9A-Fa-f]{1,6}\})/y;
const CLOSING_BRACE = /\}/y;

const CONTROLS: Readonly<Record<string, string>> = {
  n: '\n',
  t: '\t',
  r: '\r',
};
const CONTROL_NAMES = new Map(
  Object.entries(CONTROLS).map(([name, character]) => [character, name]),
);

export function isQuote(character: string): boolean {
  return Object.hasOwn(PLAIN, character);
}

/** Reads a text from its opening quote to the closing one. */
export function readTemplate(
  scanner: Scanner,
  readExpression: () => Node,
): (string | Node)[] {
  const start = scanner.position;
  const quote = scanner.next;
  scanner.matchExactly(quote === '"' ? /"/y : /'/y);
  const parts: (string | Node)[] = [];
  let text = '';
  while (scanner.next !== quote) {
    if (scanner.next === '{') {
      parts.push(
        ...(text ? [text] : []),
        readPlaceholder(scanner, quote, readExpression),
      );
      text = '';
    } else {
      text += readCharacters(scanner, quote, start);
    }
  }
  scanner.take(quote);
  return text ? [...parts, text] : parts;
}

function readPlaceholder(
  scanner: Scanner,
  quote: string,
  readExpression: () => Node,
): Node {
  const openedAt = scanner.position;
  scanner.take('{');
  if (scanner.next === '}') {
    throw syntaxFailure(
      'The braces are empty',
      openedAt,
      'braces themselves are written `\\{` and `\\}`',
    );
  }
  const expression = readExpression();
  if (scanner.matchExactly(CLOSING_BRACE) === undefined) {
    scanner.expectClosing('}', openedAt, quote);
  }
  return expression;
}

function readCharacters(
  scanner: Scanner,
  quote: string,
  start: number,
): string {
  const plain = scanner.matchExactly(PLAIN[quote] as RegExp);
  if (plain !== undefined) {
    return plain;
  }
  const at = scanner.position;
  switch (scanner.next) {
    case '':
      throw syntaxFailure(`Missing closing \`${quote}\``, start);
    case '\\':
      return readEscape(scanner, at);
    case '}':
      throw syntaxFailure(
        'A closing brace without an opening one',
        at,
        'the brace itself is written `\\}`',
      );
    default:
      throw syntaxFailure(
        'A text cannot hold a line break or a control character',
        at,
        'it is written `\\n`, `\\t`, `\\r` or `\\u{…}`',
      );
  }
}

function readEscape(scanner: Scanner, at: number): string {
  const [, name = '', ...digits] = scanner.matchExactly(ESCAPE) ?? '';
  const code = Number.parseInt(digits.slice(1, -1).join(''), 16);
  const isSurrogate = code >= 0xd800 && code <= 0xdfff;
  if (name === '' || isSurrogate || code > 0x10ffff) {
    throw syntaxFailure(
      'There is no such escape',
      at,
      'a backslash is written `\\\\`',
    );
  }
  return name === 'u' ? String.fromCodePoint(code) : (CONTROLS[name] ?? name);
}

/** Writes plain text so that it can stand between quotes. */
export function escaped(text: string): string {
  return text.replaceAll(/["\\{}]|[^ -\uffff]/g, (character) => {
    if (character >= ' ') {
      return `\\${character}`;
    }
    const code = character.charCodeAt(0).toString(16);
    const name = CONTROL_NAMES.get(character) ?? `u{${code}}`;
    return `\\${name}`;
  });
}

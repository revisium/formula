import { CONTEXT_TOKEN, PATH_NAME, WORD } from './tokens';

export const KEYWORDS: ReadonlySet<string> = new Set(['true', 'false', 'null']);

export function quoted(text: string): string {
  const escaped = text.replaceAll(/["\\]/g, String.raw`\$&`);
  return `"${escaped}"`;
}

export function unquoted(literal: string): string {
  return literal.slice(1, -1).replaceAll(/\\(.)/g, '$1');
}

/** Whether a field may be written by its bare name, alone or after a dot. */
export function isPlainName(name: string): boolean {
  return isWhole(WORD, name) && !KEYWORDS.has(name);
}

/** Whether a field may be written by its bare name after `/` or `../`. */
export function isPlainPathName(name: string): boolean {
  return isWhole(PATH_NAME, name);
}

/** `#parent` followed by `.index` would be read as another token. */
export function isLongerToken(token: string, property: string): boolean {
  return lengthOf(CONTEXT_TOKEN, `${token}.${property}`) > token.length;
}

function isWhole(token: RegExp, text: string): boolean {
  return text !== '' && lengthOf(token, text) === text.length;
}

/** How much of the start of a text one token takes. */
function lengthOf(token: RegExp, text: string): number {
  token.lastIndex = 0;
  return token.exec(text)?.[0].length ?? 0;
}

const CONTROL_NAMES: ReadonlyMap<string, string> = new Map([
  ['\n', 'n'],
  ['\t', 't'],
  ['\r', 'r'],
]);

/** Controls, invisible and direction-changing characters, line separators, halves of pairs. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;

/** A character as an escape of the language, such as `\n` or `\u{1b}`. */
export function escapeOf(character: string): string {
  const code = (character.codePointAt(0) ?? 0).toString(16);
  const name = CONTROL_NAMES.get(character) ?? `u{${code}}`;
  return `\\${name}`;
}

/** The text with everything that would not be seen in it shown as an escape. */
export function visible(text: string): string {
  return text.replaceAll(UNSEEN, escapeOf);
}

const LONGEST_FRAGMENT = 80;

export function shorten(text: string, longest = LONGEST_FRAGMENT): string {
  return text.length > longest
    ? `${text.slice(0, longest).replace(/[\ud800-\udbff]$/, '')}…`
    : text;
}

const LONGEST_SUGGESTION = 200;

/** Whether a message can show a formula so that it may be copied from there. */
export function isShowable(formula: string): boolean {
  return formula.length <= LONGEST_SUGGESTION && visible(formula) === formula;
}

export const LONGEST_MESSAGE = 1_000;

/** Plain text of a bounded length, safe for a log or a terminal but not escaped for HTML. */
export function messageText(text: string): string {
  return shorten(visible(text), LONGEST_MESSAGE - 1);
}

import type { Span } from '../base/failure';
import { limitFailure, type FormulaLimits } from '../base/limits';

/** What to write instead of a fragment. */
export interface Replacement extends Span {
  readonly text: string;
}

/** The source between two offsets with other fragments in it, none grown into its neighbour. */
export function spliced(
  source: string,
  { start, end }: Span,
  replacements: Iterable<Replacement>,
  limits: FormulaLimits,
): string {
  let text = '';
  let at = start;
  for (const { text: put, start: from, end: to } of replacements) {
    text += source.slice(at, from);
    text += gap(source.charAt(from - 1), put.charAt(0)) + put;
    text += gap(put.charAt(put.length - 1), source.charAt(to));
    at = to;
    if (text.length > limits.sourceLength) {
      throw limitFailure('sourceLength', limits);
    }
  }
  return text + source.slice(at, end);
}

function gap(before: string, after: string): string {
  return /\w/.test(before) && /\w/.test(after) ? ' ' : '';
}

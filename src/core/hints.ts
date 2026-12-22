import {
  Failure,
  partsOf,
  printNode,
  templateText,
  type Chain,
  type Node,
} from '../syntax';
import { formulaFunctions } from './functions';
import { isNullLiteral, type Checked } from './operation';

/** What replaces the functions that people look for. */
const REPLACEMENTS: ReadonlyMap<string, string> = new Map([
  ['text', '"{x}"'],
  ['concat', '"{a}{b}"'],
  ['left', 'substring(text, 0, n)'],
  ['right', 'substring(text, -n, n)'],
  ['sign', 'if(x > 0, 1, x < 0, -1, 0)'],
]);

/** What to call instead of a function there is not; the name comes in lowercase. */
export function hintForUnknown(name: string): string | undefined {
  const known = [...formulaFunctions.keys()];
  const instead =
    REPLACEMENTS.get(name) ??
    known.find((each) => each === name) ??
    known.find((each) => isMisspelled(name, each));
  return instead && `write \`${instead}\``;
}

/** Whether one letter is missing, extra or wrong, or two are swapped. */
function isMisspelled(name: string, wanted: string): boolean {
  const near = new Set([name, ...withoutOneLetter(name)]);
  return [wanted, ...withoutOneLetter(wanted)].some((each) => near.has(each));
}

function withoutOneLetter(word: string): string[] {
  return [...word].map((_, i) => word.slice(0, i) + word.slice(i + 1));
}

/** Refuses what other languages have, and says what to write here. */
export function refuseHabits(node: Chain, parts: readonly Checked[]): void {
  const [{ op } = { op: '' }] = node.rest;
  const text = parts.find(({ type }) => type.kind === 'text');
  if (text && node.rest.every((link) => link.op === '+')) {
    const joined = partsOf(node).flatMap(textPartsOf);
    throw new Failure('type-mismatch', '`+` adds numbers, this is text', {
      hint: `write \`${templateText(joined)}\``,
      span: text.node,
    });
  }
  const tested = parts.find((part) => !isNullLiteral(part.node));
  const isNullTest = parts.some((part) => isNullLiteral(part.node));
  if (isNullTest && tested && (op === '==' || op === '!=')) {
    const test = `isnull(${printNode(tested.node)})`;
    const wanted = op === '==' ? test : `not ${test}`;
    throw new Failure('type-mismatch', 'Nothing equals null', {
      hint: `use \`${wanted}\``,
    });
  }
}

function textPartsOf(node: Node): readonly (string | Node)[] {
  if (node.type === 'Template') {
    return node.parts;
  }
  const text = node.type === 'Literal' && node.value;
  return typeof text === 'string' ? [text] : [node];
}

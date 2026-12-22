import { FROM_END } from './ast';
import type { Literal, Node, Origin, WrittenStep, PathStep } from './ast';
import { nameText } from './names';
import { escaped } from './text-literal';
import { LOOSEST, NEGATION, NOT, POWER, TIGHTNESS, VALUE } from './tightness';

/** Writes a formula in one canonical way: read again, it is the same formula. */
export function printNode(node: Node): string {
  switch (node.type) {
    case 'Literal':
      return literalText(node);
    case 'Template':
      return templateText(node.parts);
    case 'Unary':
      return node.op === 'not'
        ? `not ${inside(node.operand, NOT)}`
        : `-${signed(node.operand)}`;
    case 'Chain': {
      const own = tightnessOf(node);
      const links = node.rest.map(
        ({ op, operand }) =>
          ` ${op} ${own === POWER ? signed(operand) : inside(operand, own + 1)}`,
      );
      return inside(node.first, own + 1) + links.join('');
    }
    case 'Call':
      return `${node.name}(${node.args.map(printNode).join(', ')})`;
    case 'Path':
      return pathText(node.steps, node.origin);
  }
}

/** After a minus or `^` another minus needs no parentheses. */
function signed(operand: Node): string {
  const isNegation = operand.type === 'Unary' && operand.op === '-';
  return inside(operand, isNegation ? NEGATION : VALUE);
}

function inside(node: Node, expected: number): string {
  const text = printNode(node);
  return tightnessOf(node) < expected ? `(${text})` : text;
}

function tightnessOf(node: Node): number {
  switch (node.type) {
    case 'Unary':
      return node.op === 'not' ? NOT : NEGATION;
    case 'Chain':
      return TIGHTNESS.get(node.rest[0]?.op ?? '') ?? LOOSEST;
    default:
      return VALUE;
  }
}

/** `1.0` is a number, `1` is a whole one. */
function literalText({ kind, value }: Literal): string {
  const text = String(value);
  if (kind === 'text') {
    return templateText([text]);
  }
  return kind === 'number' && /^\d+$/.test(text) ? `${text}.0` : text;
}

export function templateText(parts: readonly (string | Node)[]): string {
  const texts = parts.map((part) =>
    typeof part === 'string' ? escaped(part) : `{${printNode(part)}}`,
  );
  return `"${texts.join('')}"`;
}

/** Writes a path as a formula has it, such as `orders[0].lines[*].price`. */
export function pathText(
  steps: readonly PathStep[],
  origin: Origin = { kind: 'own' },
): string {
  const texts = [originText(origin), ...steps.map(stepText)];
  return texts.join('').replace(/^\./, '');
}

export function stepText(step: WrittenStep | PathStep): string {
  if (step.kind === 'field') {
    return `.${nameText(step.name)}`;
  }
  if (step.kind === 'each') {
    return '[*]';
  }
  if ('inside' in step && step.inside) {
    const text = printNode(step.inside);
    const isComputed = step.at === null && FROM_END.test(text);
    return isComputed ? `[(${text})]` : `[${text}]`;
  }
  const { at } = step;
  return `[${typeof at === 'string' ? templateText([at]) : (at ?? '*')}]`;
}

const NEIGHBOURS = { [-1]: '@prev', 1: '@next' } as const;

export function originText(origin: Origin): string {
  switch (origin.kind) {
    case 'own':
      return '';
    case 'row':
      return '@row';
    case 'parent':
      return Array(origin.levels).fill('@parent').join('.');
    case 'neighbour':
      return '@outer.'.repeat(origin.outer) + NEIGHBOURS[origin.offset];
    case 'position':
      return `${'@outer.'.repeat(origin.outer)}@${origin.word}`;
    case 'referrers':
      return `@referrers(${nameText(origin.table)}${origin.path.map(stepText).join('')})`;
  }
}

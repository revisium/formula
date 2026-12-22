import {
  FROM_END,
  type Literal,
  type Node,
  type Origin,
  type PathStep,
  type WrittenStep,
} from './ast';
import { nameText } from './names';
import { escaped } from './text-literal';
import { LOOSEST, NEGATION, NOT, TIGHTNESS, VALUE } from './tightness';

/** Writes a formula in one canonical way: read again, it is the same formula. */
export function printNode(node: Node): string {
  switch (node.type) {
    case 'Literal':
      return literalText(node);
    case 'Template':
      return templateText(node.parts);
    case 'Unary':
      return node.op === 'not'
        ? `not ${printInPlace(node.operand, node)}`
        : `-${printInPlace(node.operand, node)}`;
    case 'Chain': {
      const links = node.rest.map(
        ({ op, operand }) => ` ${op} ${printInPlace(operand, node)}`,
      );
      return printInPlace(node.first, node) + links.join('');
    }
    case 'Call':
      return `${node.name}(${node.args.map(printNode).join(', ')})`;
    case 'Path':
      return pathText(node.steps, node.origin);
  }
}

/** Writes a part of an operation, or what stands there instead of it, in parentheses if needed. */
export function printInPlace(
  node: Node,
  parent: Node | undefined,
  replaced = node,
): string {
  const text = printNode(node);
  const isLoose = tightnessOf(node) < tightnessWanted(node, parent, replaced);
  return isLoose ? `(${text})` : text;
}

/** After a minus or `^` another minus needs no parentheses. */
function tightnessWanted(
  node: Node,
  parent: Node | undefined,
  replaced: Node,
): number {
  if (parent?.type !== 'Unary' && parent?.type !== 'Chain') {
    return LOOSEST;
  }
  const own = tightnessOf(parent);
  if (own < NEGATION) {
    return parent.type === 'Unary' ? own : own + 1;
  }
  const isBase = parent.type === 'Chain' && replaced === parent.first;
  const isNegation = node.type === 'Unary' && node.op === '-';
  return isNegation && !isBase ? NEGATION : VALUE;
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
    case 'referrers': {
      const { table, path, sort } = origin;
      const link = nameText(table) + path.map(stepText).join('');
      const order = sort === undefined ? '' : `, ${nameText(sort)}`;
      return `@referrers(${link}${order})`;
    }
  }
}

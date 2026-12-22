import type { ASTNode, CallExpression } from '../syntax';
import { ITEMS, VALUES, type PathStep } from './path';
import { placeOf } from './places';
import { childrenOf } from './tree-walk';
import type { Place } from './types';

/** One step of a read, with the node that makes it; `first(list)` steps into the list too. */
export interface ReadStep {
  readonly step: PathStep;
  readonly node: ASTNode;
}

/** A path as it is written: the place it starts from and every step after it. */
export interface WrittenRead {
  /** The whole path. */
  readonly node: ASTNode;
  readonly place: Place;
  readonly steps: readonly ReadStep[];
  /** The calls of `first` and `last` that take one of the values along the steps before them. */
  readonly choices: readonly Choice[];
}

export interface Choice {
  readonly call: ASTNode;
  /** How many of the steps are inside of the call. */
  readonly after: number;
}

/** Every path a formula reads, the paths inside of its computed indexes included. */
export function readsOf(root: ASTNode): WrittenRead[] {
  const reads: WrittenRead[] = [];
  const pending = [root];
  for (let node = pending.pop(); node; node = pending.pop()) {
    const links = linksOf(node);
    const start = links[0] as ASTNode;
    const place = placeOf(start);
    if (place) {
      reads.push(writtenRead(node, place, links.slice(1)));
    }
    pending.push(...partsBeside(links));
  }
  return reads;
}

/** From the start of a path to its whole; a node that is no path is alone. */
function linksOf(node: ASTNode): ASTNode[] {
  const links = [node];
  let inner = objectOf(node);
  while (inner) {
    links.push(inner);
    inner = objectOf(inner) ?? listOfChoice(inner);
  }
  return links.reverse();
}

function partsBeside([start, ...others]: readonly ASTNode[]): ASTNode[] {
  const indexes = others.flatMap((link) =>
    link.type === 'IndexExpression' ? [link.index] : [],
  );
  const parts = childrenOf(start as ASTNode);
  const isNamedCall =
    start?.type === 'CallExpression' && start.callee.type === 'Identifier';
  return [...indexes, ...(isNamedCall ? parts.slice(1) : parts)];
}

function objectOf(node: ASTNode): ASTNode | undefined {
  switch (node.type) {
    case 'MemberExpression':
    case 'BracketedMemberExpression':
    case 'IndexExpression':
    case 'WildcardExpression':
    case 'DictionaryValuesExpression':
      return node.object;
    default:
      return undefined;
  }
}

/** The list of `first(list)`: a path goes on through these calls. */
function listOfChoice(node: ASTNode): ASTNode | undefined {
  const isChoice =
    node.type === 'CallExpression' &&
    (isCallOf('first', node) || isCallOf('last', node)) &&
    node.arguments.length === 1;
  return isChoice ? node.arguments[0] : undefined;
}

function writtenRead(
  node: ASTNode,
  place: Place,
  links: readonly ASTNode[],
): WrittenRead {
  const steps: ReadStep[] = [];
  const choices: Choice[] = [];
  let isAlongList = false;
  for (const link of links) {
    if (link.type === 'CallExpression' && isAlongList) {
      choices.push({ call: link, after: steps.length });
      isAlongList = false;
      continue;
    }
    const step = stepOf(link);
    steps.push({ step, node: link });
    isAlongList ||= step.kind === 'items' || step.kind === 'values';
  }
  return { node, place, steps, choices };
}

function stepOf(link: ASTNode): PathStep {
  switch (link.type) {
    case 'MemberExpression':
    case 'BracketedMemberExpression':
      return { kind: 'field', name: link.property };
    case 'IndexExpression':
      return { kind: 'index', index: writtenIndex(link.index) };
    case 'DictionaryValuesExpression':
      return VALUES;
    case 'CallExpression':
      return { kind: 'index', index: isCallOf('first', link) ? 0 : -1 };
    default:
      return ITEMS;
  }
}

function writtenIndex(node: ASTNode): number | null {
  if (node.type === 'UnaryOp' && node.op === '-') {
    const index = writtenIndex(node.argument);
    return index === null ? null : 0 - index;
  }
  return node.type === 'NumberLiteral' && Number.isSafeInteger(node.value)
    ? node.value
    : null;
}

function isCallOf(name: string, { callee }: CallExpression): boolean {
  return callee.type === 'Identifier' && callee.name.toLowerCase() === name;
}

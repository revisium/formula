import type { Span } from '../base/failure';

/** The place a path starts from. */
export type Origin =
  | { readonly kind: 'own' | 'row' }
  | { readonly kind: 'parent'; readonly levels: number }
  | {
      readonly kind: 'neighbour';
      /** How many `@outer.` stand before the word. */
      readonly outer: number;
      readonly offset: -1 | 1;
    }
  | {
      readonly kind: 'position';
      readonly outer: number;
      readonly word: 'index' | 'count' | 'key';
    }
  | {
      readonly kind: 'referrers';
      readonly table: string;
      readonly path: readonly PathStep[];
      /** The field of those rows that they are sorted by; otherwise the host has an order for them. */
      readonly sort?: string;
    };

export type PathStep =
  | { readonly kind: 'field'; readonly name: string }
  | { readonly kind: 'each' }
  /**
   * An item by its index, one from the end by a negative number, or an entry by its key; null
   * when it is computed.
   */
  | { readonly kind: 'entry'; readonly at: number | string | null };

/** A step with the expression in its brackets, when there is one. */
export type WrittenStep = Span & PathStep & { readonly inside?: Node };

export interface Literal extends Span {
  readonly type: 'Literal';
  readonly kind: 'integer' | 'number' | 'text' | 'boolean' | 'null';
  readonly value: number | string | boolean | null;
}

/** A text with values in braces; plain parts never stand next to each other. */
export interface Template extends Span {
  readonly type: 'Template';
  readonly parts: readonly (string | Node)[];
}

export interface Unary extends Span {
  readonly type: 'Unary';
  readonly op: '-' | 'not';
  readonly operand: Node;
}

export interface ChainLink {
  readonly op: string;
  /** Where the operator is written. */
  readonly at: number;
  /** Where the operand ends, with the parentheses around it. */
  readonly end: number;
  readonly operand: Node;
}

/** Operators of one level, such as `a + b - c`: a long formula is wide, never deep. */
export interface Chain extends Span {
  readonly type: 'Chain';
  readonly first: Node;
  readonly rest: readonly ChainLink[];
}

export interface Call extends Span {
  readonly type: 'Call';
  readonly name: string;
  readonly args: readonly Node[];
}

export interface Path extends Span {
  readonly type: 'Path';
  readonly origin: Origin;
  readonly steps: readonly WrittenStep[];
}

export type Node = Literal | Template | Unary | Chain | Call | Path;

export function operandsOf({ first, rest }: Chain): readonly Node[] {
  return [first, ...rest.map(({ operand }) => operand)];
}

/** Without its place in the text and what computes it. */
export function asPlainStep(step: PathStep): PathStep {
  switch (step.kind) {
    case 'field':
      return { kind: 'field', name: step.name };
    case 'each':
      return { kind: 'each' };
    case 'entry':
      return { kind: 'entry', at: step.at };
  }
}

/** The expressions a node is made of, those in the brackets of a path included. */
export function partsOf(node: Node): readonly Node[] {
  switch (node.type) {
    case 'Literal':
      return [];
    case 'Template':
      return node.parts.filter((part) => typeof part !== 'string');
    case 'Unary':
      return [node.operand];
    case 'Chain':
      return operandsOf(node);
    case 'Call':
      return node.args;
    case 'Path':
      return node.steps.flatMap(({ inside }) => inside ?? []);
  }
}

/** In the order of the text, with the paths in the brackets of other ones or without. */
export function pathsIn(node: Node, nested: boolean): Path[] {
  if (node.type === 'Path' && !nested) {
    return [node];
  }
  const inside = partsOf(node).flatMap((part) => pathsIn(part, nested));
  return node.type === 'Path' ? [node, ...inside] : inside;
}

/** The same formula with other paths in the place of its own. */
export function withPaths(node: Node, change: (path: Path) => Path): Node {
  const changed = (part: Node) => withPaths(part, change);
  switch (node.type) {
    case 'Literal':
      return node;
    case 'Template': {
      const parts = node.parts.map((part) =>
        typeof part === 'string' ? part : changed(part),
      );
      return { ...node, parts };
    }
    case 'Unary':
      return { ...node, operand: changed(node.operand) };
    case 'Chain': {
      const rest = node.rest.map((link) => ({
        ...link,
        operand: changed(link.operand),
      }));
      return { ...node, first: changed(node.first), rest };
    }
    case 'Call':
      return { ...node, args: node.args.map(changed) };
    case 'Path':
      return change(node);
  }
}

/** What is written in brackets to count from the end; a computed index never does. */
export const FROM_END = /^-[ \t\n\r]*[1-9]\d*$/;

/** The number or the text written there, or null. */
// eslint-disable-next-line sonarjs/function-return-type -- a key is a number or a text
export function constantOf(node: Node): number | string | null {
  const isNegated = node.type === 'Unary' && node.op === '-';
  const written = isNegated ? node.operand : node;
  let value = written.type === 'Literal' ? written.value : null;
  if (isNegated) {
    value = typeof value === 'number' ? 0 - value : null;
  }
  return typeof value === 'boolean' ? null : value;
}

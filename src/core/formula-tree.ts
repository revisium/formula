import {
  FormulaSizeError,
  FormulaSyntaxError,
  parseSyntax,
  type ASTNode,
  type ParsedSyntax,
  type SourceSpan,
} from '../syntax';
import { Failure } from './failure';
import { limitFailure, type FormulaLimits } from './limits';

const trees = new WeakSet<object>();

/** A parsed formula. Only `parse` makes one, and its nodes are frozen, so it can be trusted. */
export class FormulaTree {
  readonly source: string;
  readonly root: ASTNode;
  private readonly syntax: ParsedSyntax;

  constructor(source: string, syntax: ParsedSyntax) {
    this.source = source;
    this.root = syntax.ast;
    this.syntax = syntax;
    for (const node of syntax.spans.keys()) {
      freeze(node);
    }
    Object.freeze(this);
    trees.add(this);
  }

  static isTree(value: unknown): value is FormulaTree {
    return trees.has(value as object);
  }

  spanOf(node: ASTNode): SourceSpan {
    return this.syntax.spans.get(node) as SourceSpan;
  }

  fits(limits: FormulaLimits): boolean {
    return (
      this.source.length <= limits.sourceLength &&
      this.syntax.depth <= limits.nestingDepth &&
      this.syntax.spans.size <= limits.treeNodes
    );
  }
}

function freeze(node: ASTNode): void {
  if (node.type === 'CallExpression') {
    Object.freeze(node.arguments);
  }
  Object.freeze(node);
}

export function parseTree(source: unknown, limits: FormulaLimits): FormulaTree {
  if (typeof source !== 'string') {
    throw new Failure('invalid-input', 'The formula must be a string');
  }
  if (source.length > limits.sourceLength) {
    throw limitFailure('sourceLength', limits);
  }
  try {
    return new FormulaTree(source, parseSyntax(source, limits));
  } catch (error) {
    throw syntaxFailureOf(error, limits);
  }
}

function syntaxFailureOf(error: unknown, limits: FormulaLimits): unknown {
  if (!(error instanceof FormulaSyntaxError)) {
    return error;
  }
  const failure =
    error instanceof FormulaSizeError
      ? limitFailure(error.limit, limits)
      : new Failure('syntax', error.message);
  failure.locate({ start: error.position, end: error.position });
  return failure;
}

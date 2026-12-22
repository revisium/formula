import type { ASTNode, SourceSpan } from '../syntax';
import { Program, type Evaluator, type Walk } from './program';
import type { ValueType } from './types';

/** A checked part of a formula: what it gives and how to compute it. */
export interface Expression {
  readonly node: ASTNode;
  readonly span: SourceSpan;
  readonly type: ValueType;
  readonly isNullable: boolean;
  readonly program: Program;
  /** Present when there is a value for every item of a list, not a single value. */
  readonly walk?: Walk;
  /** Equal for two paths that lead to the same place. */
  readonly path: string;
}

export function startingAt(
  node: ASTNode,
  span: SourceSpan,
  path: string,
  type: ValueType,
  evaluate: Evaluator,
): Expression {
  const program = new Program(evaluate, span);
  return { node, span, type, isNullable: type.nullable, program, path };
}

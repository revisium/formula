import type { ASTNode, SourceSpan } from '../syntax';
import { matchCall, parameterAt, type MatchedCall } from './calls';
import { conversionTo } from './data';
import { startingAt, type Expression } from './expression';
import { Failure, failureOf } from './failure';
import type { FormulaTree } from './formula-tree';
import { formulaFunctions } from './functions';
import { limitFailure, type Budget } from './limits';
import {
  everyItemOf,
  everyValueOf,
  fieldOf,
  itemOf,
  unknownField,
} from './paths';
import { binaryOperators, conditional, unaryOperators } from './operators';
import { keyOf, placeOf } from './places';
import { itemsAlong, type Evaluator, type Walk } from './program';
import type { Operation, Parameter, Signature } from './signature';
import {
  isScalar,
  nameOfKind,
  NULL_TYPE,
  type NullType,
  type ScalarType,
  type TypeSource,
  type ValueType,
} from './types';

type NodeOf<Type extends ASTNode['type']> = Extract<ASTNode, { type: Type }>;

export interface CheckedFormula {
  readonly type: ScalarType | NullType;
  /** Gives a scalar or null, and 0 for minus zero, as JSON writes it. */
  readonly evaluate: Evaluator;
}

interface Arm {
  readonly node: ASTNode;
  readonly condition: Expression | undefined;
  readonly value: Expression | undefined;
}

/**
 * Types a formula and builds its evaluator in one pass from the leaves up. A part with a
 * problem is `undefined`: the problem is noted, the rest of the formula is checked still.
 */
export class Checker {
  private readonly found: Failure[] = [];

  constructor(
    private readonly tree: FormulaTree,
    private readonly types: TypeSource,
    private readonly budget: Budget,
  ) {}

  check(): CheckedFormula | undefined {
    const formula = this.expression(this.tree.root);
    return formula && this.noting(formula.node, () => this.finish(formula));
  }

  /** In the order of the text. */
  get problems(): readonly Failure[] {
    return [...this.found].sort((a, b) => a.offset - b.offset);
  }

  private finish(formula: Expression): CheckedFormula {
    const { type, isNullable, walk, program, span } = formula;
    const isSingle = !walk && type.kind !== 'array' && type.kind !== 'object';
    if (!isSingle) {
      const given = nameOfKind(walk ? 'array' : type.kind);
      const message = `A formula must give a single value, not ${given}`;
      throw new Failure('not-scalar', message);
    }
    return {
      type: isScalar(type) ? { ...type, nullable: isNullable } : type,
      evaluate: program.then(withoutMinusZero, span).build(),
    };
  }

  private noting<Result>(
    node: ASTNode,
    attempt: () => Result,
  ): Result | undefined {
    try {
      return attempt();
    } catch (thrown) {
      const failure = failureOf(thrown);
      failure.locate(this.tree.spanOf(node));
      if (failure.isFatal) {
        throw failure;
      }
      this.found.push(failure);
      return undefined;
    }
  }

  /** Goes along a chain in a loop, so that only brackets make the stack deeper. */
  private expression(node: ASTNode): Expression | undefined {
    const chain: ASTNode[] = [];
    let start = node;
    let inner = chainedPartOf(start);
    while (inner) {
      chain.push(start);
      start = inner;
      inner = chainedPartOf(start);
    }
    this.budget.spend(chain.length + 1);
    return chain.reduceRight<Expression | undefined>(
      (part, outer) => this.noting(outer, () => this.extend(outer, part)),
      this.noting(start, () => this.start(start)),
    );
  }

  private start(node: ASTNode): Expression | undefined {
    switch (node.type) {
      case 'NumberLiteral':
        return this.number(node);
      case 'StringLiteral':
        return this.constant(node, 'string', node.value);
      case 'BooleanLiteral':
        return this.constant(node, 'boolean', node.value);
      case 'NullLiteral':
        return this.starting(node, NULL_TYPE, () => null);
      case 'CallExpression':
        return this.call(node);
      case 'TernaryOp':
        return this.ternary(node);
      default:
        return this.read(node);
    }
  }

  private extend(
    node: ASTNode,
    part: Expression | undefined,
  ): Expression | undefined {
    if (node.type === 'BinaryOp') {
      return this.binary(node, part);
    }
    if (node.type === 'IndexExpression') {
      return this.item(node, part);
    }
    return part && this.extendOne(node, part, this.tree.spanOf(node));
  }

  private extendOne(
    node: ASTNode,
    part: Expression,
    span: SourceSpan,
  ): Expression | undefined {
    switch (node.type) {
      case 'UnaryOp':
        return this.unary(node, part);
      case 'MemberExpression':
      case 'BracketedMemberExpression':
        return fieldOf(part, node, span, node.property);
      case 'WildcardExpression':
        return this.walkable(everyItemOf(part, node, span));
      case 'DictionaryValuesExpression':
        return this.walkable(everyValueOf(part, node, span));
      default:
        return undefined;
    }
  }

  private starting(
    node: ASTNode,
    type: ValueType,
    evaluate: Evaluator,
    path?: string,
  ): Expression {
    const span = this.tree.spanOf(node);
    const written = this.tree.source.slice(span.start, span.end);
    return startingAt(node, span, path ?? written, type, evaluate);
  }

  private constant(
    node: ASTNode,
    kind: ScalarType['kind'],
    value: unknown,
  ): Expression {
    return this.starting(node, { kind, nullable: false }, () => value);
  }

  private number(node: NodeOf<'NumberLiteral'>): Expression {
    if (!Number.isFinite(node.value)) {
      throw new Failure('non-finite', 'The number is too large');
    }
    return this.constant(node, 'number', node.value);
  }

  private read(node: ASTNode): Expression {
    const place = placeOf(node);
    const type = place && this.types.typeOf(place);
    if (!place || !type) {
      throw unknownField();
    }
    const convert = conversionTo(type.kind);
    const evaluate: Evaluator = ({ values }) => convert(values.read(place));
    return this.starting(node, type, evaluate, keyOf(place));
  }

  private item(
    node: NodeOf<'IndexExpression'>,
    list: Expression | undefined,
  ): Expression | undefined {
    const index = this.expression(node.index);
    return list && index && itemOf(list, node, this.tree.spanOf(node), index);
  }

  private walkable(expression: Expression): Expression {
    const { limits } = this.budget;
    const depth = expression.walk?.nested.length ?? 0;
    if (depth >= limits.nestingDepth) {
      throw limitFailure('nestingDepth', limits);
    }
    return expression;
  }

  private call(node: NodeOf<'CallExpression'>): Expression | undefined {
    const { callee } = node;
    const definition =
      callee.type === 'Identifier'
        ? formulaFunctions.get(callee.name.toLowerCase())
        : undefined;
    if (!definition) {
      const span = this.tree.spanOf(callee);
      const message = 'There is no such function';
      throw new Failure('unknown-function', message, span);
    }
    const given = node.arguments.map((argument) => this.expression(argument));
    if (!areChecked(given)) {
      return undefined;
    }
    const { signature, type, isNullable } = matchCall(definition, given);
    const evaluators = given.map((argument, index) =>
      argumentOf(parameterAt(signature, index), argument),
    );
    const evaluate = applying(signature, evaluators);
    return { ...this.starting(node, type, evaluate), isNullable };
  }

  private unary(node: NodeOf<'UnaryOp'>, operand: Expression): Expression {
    const operator = unaryOperators.get(node.op) as Operation;
    const call = matchCall(operator, [operand]);
    return this.operate(node, call, operand, []);
  }

  private binary(
    node: NodeOf<'BinaryOp'>,
    chained: Expression | undefined,
  ): Expression | undefined {
    const operator = binaryOperators.get(node.op) as Operation;
    const isChainedRight = chainedPartOf(node) === node.right;
    const other = this.expression(isChainedRight ? node.left : node.right);
    if (!chained || !other) {
      return undefined;
    }
    const given = isChainedRight ? [other, chained] : [chained, other];
    const call = matchCall(operator, given);
    return this.operate(node, call, chained, [other.program.build()]);
  }

  private operate(
    node: ASTNode,
    { signature, type, isNullable, walk }: MatchedCall,
    chained: Expression,
    others: readonly Evaluator[],
  ): Expression {
    const span = this.tree.spanOf(node);
    const program = chained.program.then(
      (value, evaluation) => signature.evaluate(evaluation, value, others),
      span,
    );
    return { ...chained, node, span, type, isNullable, program, walk };
  }

  /** `a ? b : c ? d : e` is one list of arms, for a chain of any length. */
  private ternary(node: ASTNode): Expression | undefined {
    const arms: Arm[] = [];
    let rest = node;
    while (rest.type === 'TernaryOp') {
      const condition = this.expression(rest.condition);
      const value = this.expression(rest.consequent);
      arms.push({ node: rest, condition, value });
      rest = rest.alternate;
    }
    const otherwise = this.expression(rest);
    const evaluate = chooseBetween(arms, otherwise);
    return arms.reduceRight<Expression | undefined>(
      (alternate, arm) =>
        this.noting(arm.node, () => this.arm(arm, alternate, evaluate)),
      otherwise,
    );
  }

  private arm(
    { node, condition, value }: Arm,
    alternate: Expression | undefined,
    evaluate: Evaluator,
  ): Expression | undefined {
    const given = [condition, value, alternate];
    if (!areChecked(given)) {
      return undefined;
    }
    const { type, isNullable } = matchCall(conditional, given);
    return { ...this.starting(node, type, evaluate), isNullable };
  }
}

function argumentOf({ isList }: Parameter, argument: Expression): Evaluator {
  if (!isList) {
    return argument.program.build();
  }
  const { walk, program } = argument.walk
    ? argument
    : everyItemOf(argument, argument.node, argument.span);
  return itemsAlong(walk as Walk, program.build());
}

/** Apart from the checker, which an evaluator must not keep in memory with a row it has seen. */
function applying(
  signature: Signature,
  evaluators: readonly Evaluator[],
): Evaluator {
  const [firstOf, ...others] = evaluators as [Evaluator, ...Evaluator[]];
  return (evaluation) =>
    signature.evaluate(evaluation, firstOf(evaluation), others);
}

function withoutMinusZero(value: unknown): unknown {
  return value === 0 ? 0 : value;
}

function areChecked(parts: (Expression | undefined)[]): parts is Expression[] {
  return parts.every((part) => part !== undefined);
}

function chooseBetween(
  arms: readonly Arm[],
  otherwise: Expression | undefined,
): Evaluator {
  const choices = arms.map(({ condition, value }) => ({
    conditionOf: condition?.program.build(),
    valueOf: value?.program.build(),
  }));
  const otherwiseOf = otherwise?.program.build();

  return (evaluation) => {
    for (const { conditionOf, valueOf } of choices) {
      const isChosen = conditionOf?.(evaluation);
      if (isChosen !== false) {
        return isChosen ? valueOf?.(evaluation) : null;
      }
    }
    return otherwiseOf?.(evaluation);
  };
}

/** The part a chain of any length goes on in; every other part is bounded by brackets. */
function chainedPartOf(node: ASTNode): ASTNode | undefined {
  switch (node.type) {
    case 'UnaryOp':
      return node.argument;
    case 'BinaryOp':
      return node.op === '^' ? node.right : node.left;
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

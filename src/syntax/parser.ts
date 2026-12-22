import type { ASTNode } from './ast';
import { BINARY_PRECEDENCE } from './binary-precedence';
import {
  CONTEXT_TOKEN,
  NUMBER,
  RELATIVE_PATH,
  ROOT_PATH,
  Scanner,
  WORD,
} from './scanner';
import {
  FormulaSizeError,
  FormulaSyntaxError,
  TOO_DEEP_MESSAGE,
  type SyntaxLimits,
} from './syntax-error';

/** Brackets are parsed by recursion, so their nesting is bounded for any caller. */
export const MAX_BRACKET_NESTING = 200;

const KEYWORDS: ReadonlyMap<string, ASTNode> = new Map<string, ASTNode>([
  ['true', { type: 'BooleanLiteral', value: true }],
  ['false', { type: 'BooleanLiteral', value: false }],
  ['null', { type: 'NullLiteral' }],
]);

const UNLIMITED: SyntaxLimits = {
  nestingDepth: Number.POSITIVE_INFINITY,
  treeNodes: Number.POSITIVE_INFINITY,
};

export interface SourceSpan {
  readonly start: number;
  readonly end: number;
}

export interface ParsedSyntax {
  readonly ast: ASTNode;
  /** Where each node is written, brackets around the whole node excluded. */
  readonly spans: ReadonlyMap<ASTNode, SourceSpan>;
  /** The most brackets and ternaries open around one place. */
  readonly depth: number;
  /** Source text of the nodes that hold a quoted name: the tree drops quotes. */
  readonly quotedNameSources: ReadonlyMap<ASTNode, string>;
}

interface PendingTernary {
  readonly start: number;
  readonly condition: ASTNode;
  consequent?: ASTNode;
}

interface UnaryOperator {
  readonly op: string;
  readonly start: number;
}

interface PendingPower {
  readonly operators: readonly UnaryOperator[];
  readonly start: number;
  readonly base: ASTNode;
}

export function parseSyntax(
  source: string,
  limits: SyntaxLimits = UNLIMITED,
): ParsedSyntax {
  return new Parser(source, limits).parse();
}

class Parser {
  private readonly scanner: Scanner;
  private readonly spans = new Map<ASTNode, SourceSpan>();
  private readonly quotedNameSources = new Map<ASTNode, string>();
  private brackets = 0;
  private openTernaries = 0;
  private depth = 0;

  constructor(
    source: string,
    private readonly limits: SyntaxLimits,
  ) {
    this.scanner = new Scanner(source);
  }

  parse(): ParsedSyntax {
    if (this.scanner.atEnd) {
      throw new FormulaSyntaxError('Empty expression', 0);
    }
    const ast = this.parseExpression();
    if (!this.scanner.atEnd) {
      throw this.scanner.unexpected('an operator or end of input');
    }
    const { spans, depth, quotedNameSources } = this;
    return { ast, spans, depth, quotedNameSources };
  }

  private parseExpression(): ASTNode {
    const pending: PendingTernary[] = [];
    for (;;) {
      const start = this.scanner.position;
      const operand = this.parseBinary(0);
      if (this.scanner.take('?')) {
        pending.push({ start, condition: operand });
        this.openTernaries++;
        this.recordDepth();
        continue;
      }
      const value = this.completeTernaries(pending, operand);
      const enclosing = pending.at(-1);
      if (!enclosing) {
        return value;
      }
      this.scanner.expect(':');
      this.openTernaries--;
      enclosing.consequent = value;
    }
  }

  private completeTernaries(
    pending: PendingTernary[],
    lastOperand: ASTNode,
  ): ASTNode {
    let value = lastOperand;
    for (;;) {
      const { start = 0, condition, consequent } = pending.at(-1) ?? {};
      if (!condition || !consequent) {
        return value;
      }
      pending.pop();
      value = this.node(start, {
        type: 'TernaryOp',
        condition,
        consequent,
        alternate: value,
      });
    }
  }

  private parseBinary(minPrecedence: number): ASTNode {
    const start = this.scanner.position;
    let left = this.parseUnary();
    for (;;) {
      const op = this.peekBinaryOperator();
      const precedence = BINARY_PRECEDENCE.get(op);
      if (precedence === undefined || precedence < minPrecedence) {
        return left;
      }
      this.scanner.take(op);
      const right = this.parseBinary(precedence + 1);
      left = this.node(start, { type: 'BinaryOp', op, left, right });
    }
  }

  private peekBinaryOperator(): string {
    const pair = this.scanner.peek(2);
    return BINARY_PRECEDENCE.has(pair) ? pair : pair.charAt(0);
  }

  /** `-a ^ -b ^ c` is `-(a ^ (-(b ^ c)))`: a power binds its base first, its exponent last. */
  private parseUnary(): ASTNode {
    const pending: PendingPower[] = [];
    for (;;) {
      const operators = this.takeUnaryOperators();
      const start = this.scanner.position;
      const base = this.parsePostfix();
      if (!this.scanner.take('^')) {
        return this.completePowers(pending, this.applyUnary(operators, base));
      }
      pending.push({ operators, start, base });
    }
  }

  private takeUnaryOperators(): UnaryOperator[] {
    const operators: UnaryOperator[] = [];
    for (;;) {
      const op = this.scanner.peek(1);
      if (op !== '-' && op !== '!') {
        return operators;
      }
      operators.push({ op, start: this.scanner.position });
      this.scanner.take(op);
    }
  }

  private applyUnary(
    operators: readonly UnaryOperator[],
    operand: ASTNode,
  ): ASTNode {
    return operators.reduceRight(
      (argument, { op, start }) =>
        this.node(start, { type: 'UnaryOp', op, argument }),
      operand,
    );
  }

  private completePowers(
    pending: readonly PendingPower[],
    lastExponent: ASTNode,
  ): ASTNode {
    return pending.reduceRight((right, { operators, start, base }) => {
      const power = this.node(start, {
        type: 'BinaryOp',
        op: '^',
        left: base,
        right,
      });
      return this.applyUnary(operators, power);
    }, lastExponent);
  }

  private parsePostfix(): ASTNode {
    const start = this.scanner.position;
    let node = this.parsePrimary();
    for (;;) {
      const extended = this.parsePostfixStep(node, start);
      if (extended === null) {
        return node;
      }
      node = extended;
    }
  }

  private parsePostfixStep(object: ASTNode, start: number): ASTNode | null {
    const openedAt = this.scanner.position;
    if (this.scanner.take('.')) {
      const property = this.fieldName();
      return this.node(start, { type: 'MemberExpression', object, property });
    }
    if (this.scanner.take('(')) {
      const args = this.parseArguments(openedAt);
      return this.node(start, {
        type: 'CallExpression',
        callee: object,
        arguments: args,
      });
    }
    if (this.scanner.take('[')) {
      return this.parseBracketStep(object, start, openedAt);
    }
    if (this.scanner.take('{')) {
      this.scanner.expect('*');
      this.scanner.expectClosing('}', openedAt);
      return this.node(start, { type: 'DictionaryValuesExpression', object });
    }
    return null;
  }

  private fieldName(): string {
    const position = this.scanner.position;
    const name = this.scanner.match(WORD);
    if (name === null) {
      throw this.scanner.unexpected('a field name');
    }
    if (KEYWORDS.has(name)) {
      throw new FormulaSyntaxError(
        `Reserved word \`${name}\` cannot be a field name after \`.\``,
        position,
      );
    }
    return name;
  }

  private parseArguments(openedAt: number): ASTNode[] {
    if (this.scanner.take(')')) {
      return [];
    }
    const args: ASTNode[] = [];
    do {
      args.push(this.parseNested());
    } while (this.scanner.take(','));
    this.scanner.expectClosing(')', openedAt);
    return args;
  }

  private parseBracketStep(
    object: ASTNode,
    start: number,
    openedAt: number,
  ): ASTNode {
    if (this.scanner.take('*')) {
      this.scanner.expectClosing(']', openedAt);
      return this.node(start, { type: 'WildcardExpression', object });
    }
    const index = this.parseNested();
    this.scanner.expectClosing(']', openedAt);
    if (index.type !== 'StringLiteral') {
      return this.node(start, { type: 'IndexExpression', object, index });
    }
    return this.withSource(start, {
      type: 'BracketedMemberExpression',
      object,
      property: index.value,
    });
  }

  private parsePrimary(): ASTNode {
    return (
      this.parseWord() ??
      this.parseLiteral() ??
      this.parsePath() ??
      this.parseBracketedPrimary()
    );
  }

  private parseWord(): ASTNode | null {
    const start = this.scanner.position;
    const name = this.scanner.match(WORD);
    if (name === null) {
      return null;
    }
    const keyword = KEYWORDS.get(name);
    return this.node(
      start,
      keyword ? { ...keyword } : { type: 'Identifier', name },
    );
  }

  private parseLiteral(): ASTNode | null {
    const start = this.scanner.position;
    const digits = this.scanner.match(NUMBER);
    if (digits !== null) {
      const value = Number.parseFloat(digits);
      return this.node(start, { type: 'NumberLiteral', value });
    }
    const value = this.scanner.matchString();
    return value === null
      ? null
      : this.node(start, { type: 'StringLiteral', value });
  }

  private parsePath(): ASTNode | null {
    const start = this.scanner.position;
    const rootPath = this.scanner.match(ROOT_PATH);
    if (rootPath !== null) {
      return this.node(start, { type: 'RootPath', path: rootPath });
    }
    const relativePath = this.scanner.match(RELATIVE_PATH);
    if (relativePath !== null) {
      return this.node(start, { type: 'RelativePath', path: relativePath });
    }
    const name = this.scanner.match(CONTEXT_TOKEN);
    return name === null
      ? null
      : this.node(start, { type: 'ContextToken', name });
  }

  private parseBracketedPrimary(): ASTNode {
    const openedAt = this.scanner.position;
    if (this.scanner.take('(')) {
      const inner = this.parseNested();
      this.scanner.expectClosing(')', openedAt);
      return inner;
    }
    if (this.scanner.take('[')) {
      return this.parseBracketedIdentifier(openedAt);
    }
    throw this.scanner.unexpected('a value');
  }

  private parseBracketedIdentifier(openedAt: number): ASTNode {
    const name = this.scanner.matchString();
    if (name === null) {
      throw this.scanner.unexpected('a quoted field name');
    }
    this.scanner.expectClosing(']', openedAt);
    return this.withSource(openedAt, { type: 'BracketedIdentifier', name });
  }

  private parseNested(): ASTNode {
    if (this.brackets === MAX_BRACKET_NESTING) {
      throw new FormulaSyntaxError(TOO_DEEP_MESSAGE, this.scanner.position);
    }
    this.brackets++;
    this.recordDepth();
    const expression = this.parseExpression();
    this.brackets--;
    return expression;
  }

  private recordDepth(): void {
    this.depth = Math.max(this.depth, this.brackets + this.openTernaries);
    if (this.depth > this.limits.nestingDepth) {
      throw new FormulaSizeError('nestingDepth', this.scanner.position);
    }
  }

  private withSource(start: number, node: ASTNode): ASTNode {
    this.quotedNameSources.set(node, this.scanner.textSince(start));
    return this.node(start, node);
  }

  private node(start: number, node: ASTNode): ASTNode {
    this.spans.set(node, { start, end: this.scanner.lastTokenEnd });
    if (this.spans.size > this.limits.treeNodes) {
      throw new FormulaSizeError('treeNodes', start);
    }
    return node;
  }
}

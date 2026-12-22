import { TOO_DEEP_MESSAGE } from '../ohm/core/limits';
import type { ASTNode } from '../ohm/core/types';
import { BINARY_PRECEDENCE } from './binary-precedence';
import {
  CONTEXT_TOKEN,
  NUMBER,
  RELATIVE_PATH,
  ROOT_PATH,
  Scanner,
  WORD,
} from './scanner';
import { FormulaSyntaxError } from './syntax-error';

const MAX_BRACKET_NESTING = 200;

const KEYWORDS: ReadonlyMap<string, ASTNode> = new Map<string, ASTNode>([
  ['true', { type: 'BooleanLiteral', value: true }],
  ['false', { type: 'BooleanLiteral', value: false }],
  ['null', { type: 'NullLiteral' }],
]);

export interface ParsedSyntax {
  readonly ast: ASTNode;
  /** Source text of the nodes that hold a quoted name: the tree drops quotes. */
  readonly quotedNameSources: ReadonlyMap<ASTNode, string>;
}

interface PendingTernary {
  readonly condition: ASTNode;
  consequent?: ASTNode;
}

export function parseSyntax(source: string): ParsedSyntax {
  return new Parser(source).parse();
}

class Parser {
  private readonly scanner: Scanner;
  private readonly quotedNameSources = new Map<ASTNode, string>();
  private nesting = 0;

  constructor(source: string) {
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
    return { ast, quotedNameSources: this.quotedNameSources };
  }

  private parseExpression(): ASTNode {
    const pending: PendingTernary[] = [];
    for (;;) {
      const operand = this.parseBinary(0);
      if (this.scanner.take('?')) {
        pending.push({ condition: operand });
        continue;
      }
      const value = completeTernaries(pending, operand);
      const enclosing = pending.at(-1);
      if (!enclosing) {
        return value;
      }
      this.scanner.expect(':');
      enclosing.consequent = value;
    }
  }

  private parseBinary(minPrecedence: number): ASTNode {
    let left = this.parseUnary();
    for (;;) {
      const op = this.peekBinaryOperator();
      const precedence = BINARY_PRECEDENCE.get(op);
      if (precedence === undefined || precedence < minPrecedence) {
        return left;
      }
      this.scanner.take(op);
      const right = this.parseBinary(precedence + 1);
      left = { type: 'BinaryOp', op, left, right };
    }
  }

  private peekBinaryOperator(): string {
    const pair = this.scanner.peek(2);
    return BINARY_PRECEDENCE.has(pair) ? pair : pair.charAt(0);
  }

  private parseUnary(): ASTNode {
    const operators: string[] = [];
    for (;;) {
      const op = this.scanner.peek(1);
      if (op !== '-' && op !== '!') {
        break;
      }
      this.scanner.take(op);
      operators.push(op);
    }
    return operators.reduceRight<ASTNode>(
      (argument, op) => ({ type: 'UnaryOp', op, argument }),
      this.parsePostfix(),
    );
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
      return { type: 'MemberExpression', object, property: this.fieldName() };
    }
    if (this.scanner.take('(')) {
      const args = this.parseArguments(openedAt);
      return { type: 'CallExpression', callee: object, arguments: args };
    }
    if (this.scanner.take('[')) {
      return this.parseBracketStep(object, start, openedAt);
    }
    if (this.scanner.take('{')) {
      this.scanner.expect('*');
      this.scanner.expectClosing('}', openedAt);
      return { type: 'DictionaryValuesExpression', object };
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
      return { type: 'WildcardExpression', object };
    }
    const index = this.parseNested();
    this.scanner.expectClosing(']', openedAt);
    if (index.type !== 'StringLiteral') {
      return { type: 'IndexExpression', object, index };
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
    const name = this.scanner.match(WORD);
    if (name === null) {
      return null;
    }
    const keyword = KEYWORDS.get(name);
    return keyword ? { ...keyword } : { type: 'Identifier', name };
  }

  private parseLiteral(): ASTNode | null {
    const digits = this.scanner.match(NUMBER);
    if (digits !== null) {
      return { type: 'NumberLiteral', value: Number.parseFloat(digits) };
    }
    const value = this.scanner.matchString();
    return value === null ? null : { type: 'StringLiteral', value };
  }

  private parsePath(): ASTNode | null {
    const rootPath = this.scanner.match(ROOT_PATH);
    if (rootPath !== null) {
      return { type: 'RootPath', path: rootPath };
    }
    const relativePath = this.scanner.match(RELATIVE_PATH);
    if (relativePath !== null) {
      return { type: 'RelativePath', path: relativePath };
    }
    const name = this.scanner.match(CONTEXT_TOKEN);
    return name === null ? null : { type: 'ContextToken', name };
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
    if (this.nesting === MAX_BRACKET_NESTING) {
      throw new FormulaSyntaxError(TOO_DEEP_MESSAGE, this.scanner.position);
    }
    this.nesting++;
    const expression = this.parseExpression();
    this.nesting--;
    return expression;
  }

  private withSource(start: number, node: ASTNode): ASTNode {
    this.quotedNameSources.set(node, this.scanner.textSince(start));
    return node;
  }
}

function completeTernaries(
  pending: PendingTernary[],
  lastOperand: ASTNode,
): ASTNode {
  let value = lastOperand;
  for (;;) {
    const { condition, consequent } = pending.at(-1) ?? {};
    if (!condition || !consequent) {
      return value;
    }
    pending.pop();
    value = { type: 'TernaryOp', condition, consequent, alternate: value };
  }
}

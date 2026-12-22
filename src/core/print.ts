import {
  BINARY_PRECEDENCE,
  isLongerToken,
  isPlainPathName,
  quoted,
  type ASTNode,
} from '../syntax';
import { FormulaTree } from './formula-tree';
import { childrenFirst } from './tree-walk';

/** How tightly a node holds together; a looser one needs brackets where a tighter is expected. */
const TERNARY = 0;
const LOOSEST_OPERATOR = 1;
const UNARY = BINARY_PRECEDENCE.get('^') as number;
const VALUE = UNARY + 1;

const DIGITS_OF_INFINITY = 309;

/** Writes a formula so that `parse` reads the same tree again. */
export function print(tree: FormulaTree): string {
  if (!FormulaTree.isTree(tree)) {
    throw new TypeError('The tree must come from `parse` or `rename`');
  }
  return printNode(tree.root);
}

export function printNode(root: ASTNode): string {
  const printer = new Printer();
  for (const node of childrenFirst(root)) {
    printer.add(node);
  }
  return printer.textOf(root, TERNARY);
}

class Printer {
  private readonly texts = new Map<ASTNode, string>();

  /** To be called for the children of a node before the node. */
  add(node: ASTNode): void {
    this.texts.set(node, this.write(node));
  }

  textOf(node: ASTNode, expected: number): string {
    const text = this.texts.get(node) as string;
    return tightnessOf(node) < expected ? `(${text})` : text;
  }

  private write(node: ASTNode): string {
    switch (node.type) {
      case 'NumberLiteral':
        return numberText(node.value);
      case 'StringLiteral':
        return quoted(node.value);
      case 'BooleanLiteral':
        return String(node.value);
      case 'NullLiteral':
        return 'null';
      case 'Identifier':
      case 'ContextToken':
        return node.name;
      case 'BracketedIdentifier':
        return bracketed(node.name);
      case 'RootPath':
        return `/${pathName(node.name)}`;
      case 'RelativePath':
        return '../'.repeat(node.levels) + pathName(node.name);
      default:
        return this.writeOperation(node);
    }
  }

  private writeOperation(node: ASTNode): string {
    switch (node.type) {
      case 'BinaryOp':
        return this.writeBinary(node.op, node.left, node.right);
      case 'UnaryOp':
        return node.op + this.textOf(node.argument, UNARY);
      case 'TernaryOp': {
        const condition = this.textOf(node.condition, LOOSEST_OPERATOR);
        const consequent = this.textOf(node.consequent, TERNARY);
        const alternate = this.textOf(node.alternate, TERNARY);
        return `${condition} ? ${consequent} : ${alternate}`;
      }
      case 'CallExpression': {
        const given = node.arguments.map((each) => this.textOf(each, TERNARY));
        return `${this.textOf(node.callee, VALUE)}(${given.join(', ')})`;
      }
      default:
        return this.writeStep(node);
    }
  }

  private writeBinary(op: string, left: ASTNode, right: ASTNode): string {
    const own = BINARY_PRECEDENCE.get(op) as number;
    const [ofLeft, ofRight] = op === '^' ? [VALUE, UNARY] : [own, own + 1];
    return `${this.textOf(left, ofLeft)} ${op} ${this.textOf(right, ofRight)}`;
  }

  private writeStep(node: ASTNode): string {
    switch (node.type) {
      case 'MemberExpression': {
        const { object, property } = node;
        const isToken = object.type === 'ContextToken';
        const gap = isToken && isLongerToken(object.name, property) ? ' ' : '';
        return `${this.textOf(object, VALUE)}${gap}.${property}`;
      }
      case 'BracketedMemberExpression':
        return this.textOf(node.object, VALUE) + bracketed(node.property);
      case 'IndexExpression': {
        const index = this.textOf(node.index, TERNARY);
        return `${this.textOf(node.object, VALUE)}[${index}]`;
      }
      case 'WildcardExpression':
        return `${this.textOf(node.object, VALUE)}[*]`;
      case 'DictionaryValuesExpression':
        return `${this.textOf(node.object, VALUE)}{*}`;
      default:
        throw new TypeError(`There is no node \`${node.type}\``);
    }
  }
}

function tightnessOf(node: ASTNode): number {
  switch (node.type) {
    case 'TernaryOp':
      return TERNARY;
    case 'BinaryOp':
      return BINARY_PRECEDENCE.get(node.op) as number;
    case 'UnaryOp':
      return UNARY;
    default:
      return VALUE;
  }
}

function bracketed(name: string): string {
  return `[${quoted(name)}]`;
}

function pathName(name: string): string {
  return isPlainPathName(name) ? name : bracketed(name);
}

/** The shortest digits that give the number, with no exponent: the language has none. */
function numberText(value: number): string {
  if (value === Infinity) {
    return '1'.padEnd(DIGITS_OF_INFINITY + 1, '0');
  }
  const [digits = '', exponent] = String(value).split('e');
  if (exponent === undefined) {
    return digits;
  }
  const [whole = '', fraction = ''] = digits.split('.');
  const point = whole.length + Number(exponent);
  return point <= 0
    ? `0.${'0'.repeat(-point)}${whole}${fraction}`
    : (whole + fraction).padEnd(point, '0');
}

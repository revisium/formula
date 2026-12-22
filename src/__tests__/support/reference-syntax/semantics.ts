import type { NonterminalNode, TerminalNode, IterationNode } from 'ohm-js';
import { grammar } from './grammar';
import type { ASTNode } from '../../../syntax';

type OhmNode = NonterminalNode | TerminalNode | IterationNode;

function childrenToAST(children: OhmNode[]): ASTNode[] {
  return children
    .filter((c): c is NonterminalNode => 'toAST' in c)
    .map((c) => c.toAST() as ASTNode);
}

function nameOf(pathName: OhmNode): string {
  return (pathName.toAST() as { value: string }).value;
}

export const semantics = grammar.createSemantics();

// ============ toAST Operation ============
semantics.addOperation<ASTNode>('toAST', {
  Expression(e) {
    return e.toAST();
  },

  Ternary_ternary(cond, _q, cons, _c, alt) {
    return {
      type: 'TernaryOp',
      condition: cond.toAST(),
      consequent: cons.toAST(),
      alternate: alt.toAST(),
    };
  },
  Ternary(e) {
    return e.toAST();
  },

  LogicalOr_or(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '||',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  LogicalOr(e) {
    return e.toAST();
  },

  LogicalAnd_and(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '&&',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  LogicalAnd(e) {
    return e.toAST();
  },

  Equality_eq(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '==',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Equality_neq(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '!=',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Equality(e) {
    return e.toAST();
  },

  Comparison_gte(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '>=',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Comparison_lte(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '<=',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Comparison_gt(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '>',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Comparison_lt(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '<',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Comparison(e) {
    return e.toAST();
  },

  Additive_plus(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '+',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Additive_minus(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '-',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Additive(e) {
    return e.toAST();
  },

  Multiplicative_times(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '*',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Multiplicative_div(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '/',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Multiplicative_mod(left, _op, right) {
    return {
      type: 'BinaryOp',
      op: '%',
      left: left.toAST(),
      right: right.toAST(),
    };
  },
  Multiplicative(e) {
    return e.toAST();
  },

  Unary_neg(_op, expr) {
    return { type: 'UnaryOp', op: '-', argument: expr.toAST() };
  },
  Unary_not(_op, expr) {
    return { type: 'UnaryOp', op: '!', argument: expr.toAST() };
  },
  Unary(e) {
    return e.toAST();
  },

  Postfix_call(callee, _lp, args, _rp) {
    const firstArg = args.children[0];
    const argList = firstArg ? firstArg.toAST() : [];
    return {
      type: 'CallExpression',
      callee: callee.toAST(),
      arguments: Array.isArray(argList) ? argList : [argList],
    };
  },
  Postfix_property(obj, _dot, prop) {
    return {
      type: 'MemberExpression',
      object: obj.toAST(),
      property: prop.sourceString,
    };
  },
  Postfix_index(obj, _lb, index, _rb) {
    const indexAST = index.toAST() as ASTNode;
    if (indexAST.type === 'StringLiteral') {
      return {
        type: 'BracketedMemberExpression',
        object: obj.toAST(),
        property: indexAST.value,
      };
    }
    return {
      type: 'IndexExpression',
      object: obj.toAST(),
      index: indexAST,
    };
  },
  Postfix_wildcard(obj, _lb, _star, _rb) {
    return {
      type: 'WildcardExpression',
      object: obj.toAST(),
    };
  },
  Postfix(e) {
    return e.toAST();
  },

  // Returns an array of arguments, not a single ASTNode
  // @ts-expect-error - intentionally returns array for function arguments
  Arguments(first, _comma, rest) {
    return [first.toAST(), ...rest.children.map((c) => c.toAST())];
  },

  Primary_paren(_lp, expr, _rp) {
    return expr.toAST();
  },
  Primary_bracketedField(_lb, str, _rb) {
    const strAST = str.toAST() as { type: 'StringLiteral'; value: string };
    return { type: 'BracketedIdentifier', name: strAST.value };
  },
  Primary(e) {
    return e.toAST();
  },

  number_float(_neg, _int, _dot, _frac) {
    return {
      type: 'NumberLiteral',
      value: Number.parseFloat(this.sourceString),
    };
  },
  number_int(_neg, _digits) {
    return {
      type: 'NumberLiteral',
      value: Number.parseInt(this.sourceString, 10),
    };
  },

  string(_open, chars, _close) {
    const raw = chars.sourceString;
    return { type: 'StringLiteral', value: raw.replaceAll(/\\(.)/g, '$1') };
  },

  boolean_true(_) {
    return { type: 'BooleanLiteral', value: true };
  },
  boolean_false(_) {
    return { type: 'BooleanLiteral', value: false };
  },

  null(_) {
    return { type: 'NullLiteral' };
  },

  identifier(_start, _rest) {
    return { type: 'Identifier', name: this.sourceString };
  },

  rootPath(_slash, name) {
    return { type: 'RootPath', name: nameOf(name) };
  },

  relativePath(toParents, name) {
    const levels = toParents.children.length;
    return { type: 'RelativePath', levels, name: nameOf(name) };
  },

  pathName_plain(_characters) {
    return { type: 'StringLiteral', value: this.sourceString };
  },
  pathName_quoted(_lb, _before, name, _after, _rb) {
    return name.toAST();
  },

  contextToken_at(_at, _path) {
    return { type: 'ContextToken', name: this.sourceString };
  },
  contextToken_hash(_hash, _path) {
    return { type: 'ContextToken', name: this.sourceString };
  },

  // @ts-expect-error - _iter returns array for iteration nodes
  _iter(...children) {
    return childrenToAST(children);
  },

  _terminal() {
    return { type: 'Identifier', name: this.sourceString };
  },
});

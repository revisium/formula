import { describe, expect, it } from '@jest/globals';
import type { ASTNode } from '../ohm';
import {
  evaluate,
  inferFormulaType,
  parseFormula,
  serializeAst,
  replaceDependencies,
  validateSyntax,
} from '../ohm';
import { BINARY_PRECEDENCE, FormulaSyntaxError, parseSyntax } from '../syntax';
import { hostileTexts } from './support/syntax-corpus';

const NESTING_LIMIT = 200;
const TOO_DEEP = 'Expression is too deeply nested';
const CHAIN_LENGTH = 5_000;
const TIME_BOUND_MS = 1_000;

function syntaxErrorOf(expression: string): FormulaSyntaxError {
  try {
    parseSyntax(expression);
  } catch (error) {
    if (error instanceof FormulaSyntaxError) {
      return error;
    }
    throw error;
  }
  throw new Error(`expected a syntax error in ${expression}`);
}

function countAlong(ast: ASTNode, next: (node: ASTNode) => unknown): number {
  let count = 0;
  let node = next(ast) as ASTNode | undefined;
  while (node) {
    count++;
    node = next(node) as ASTNode | undefined;
  }
  return count;
}

describe('syntax errors', () => {
  it.each([
    ['', 0, 'Empty expression'],
    ['price *', 7, 'Unexpected end of input, expected a value'],
    ['a + * b', 4, 'Unexpected `*`, expected a value'],
    ['a b', 2, 'Unexpected `b`, expected an operator or end of input'],
    ['a = b', 2, 'Unexpected `=`, expected an operator or end of input'],
    ['1.1)', 3, 'Unexpected `)`, expected an operator or end of input'],
    ['2 * (1.1', 4, 'Unclosed `(`, expected `)`'],
    ['(a b)', 3, 'Unexpected `b`, expected `)`'],
    ['f(a, b', 1, 'Unclosed `(`, expected `)`'],
    ['f(a,)', 4, 'Unexpected `)`, expected a value'],
    ['items[0', 5, 'Unclosed `[`, expected `]`'],
    ['items[*', 5, 'Unclosed `[`, expected `]`'],
    ['items[]', 6, 'Unexpected `]`, expected a value'],
    ['items{0}', 6, 'Unexpected `0`, expected `*`'],
    ['items{*', 5, 'Unclosed `{`, expected `}`'],
    ['[a]', 1, 'Unexpected `a`, expected a quoted field name'],
    ['a + "b', 4, 'Missing closing `"`'],
    ["'b", 0, "Missing closing `'`"],
    ['a.', 2, 'Unexpected end of input, expected a field name'],
    ['a.1', 2, 'Unexpected `1`, expected a field name'],
    ['a.true', 2, 'Reserved word `true` cannot be a field name after `.`'],
    ['a ? b', 5, 'Unexpected end of input, expected `:`'],
    ['1 + 😀', 4, 'Unexpected `😀`, expected a value'],
  ])('%j fails at %d: %s', (expression, position, message) => {
    const error = syntaxErrorOf(expression);

    expect(error.message).toBe(message);
    expect(error.position).toBe(position);
  });

  it('should be reported by validateSyntax with the position', () => {
    expect(validateSyntax('price * (1.1')).toEqual({
      isValid: false,
      error: 'Unclosed `(`, expected `)`',
      position: 8,
    });
  });
});

describe('dictionary values', () => {
  it('should parse as a postfix step', () => {
    expect(parseSyntax('prices{ * }.amount').ast).toEqual({
      type: 'MemberExpression',
      object: {
        type: 'DictionaryValuesExpression',
        object: { type: 'Identifier', name: 'prices' },
      },
      property: 'amount',
    });
  });

  it('should survive analysis, serialization and replacement', () => {
    const { ast, dependencies } = parseFormula('sum(prices{*}.amount)');

    expect(dependencies).toEqual(['prices{*}.amount']);
    expect(serializeAst(replaceDependencies(ast, { prices: 'costs' }))).toBe(
      'sum(costs{*}.amount)',
    );
  });

  it('should be refused by evaluation', () => {
    expect(() => evaluate('prices{*}', { prices: { a: 1 } })).toThrow(
      'Evaluation of `{*}` is not supported yet',
    );
  });
});

describe('the power operator', () => {
  it.each([
    ['-2 ^ 2', '-(2 ^ 2)'],
    ['2 ^ 3 ^ 2', '2 ^ (3 ^ 2)'],
    ['2 ^ -3 ^ 2', '2 ^ (-(3 ^ 2))'],
    ['!-2 ^ -!3', '!(-(2 ^ (-(!3))))'],
    ['2 * 3 ^ 2 * 4', '(2 * (3 ^ 2)) * 4'],
    ['a.b ^ f(c)[0] - 1', '((a.b) ^ (f(c)[0])) - 1'],
    ['2 ^ 2 == 4', '(2 ^ 2) == 4'],
    ['a ? 2 ^ 1 : 3 ^ 1 + 1', 'a ? (2 ^ 1) : ((3 ^ 1) + 1)'],
  ])('should read %s as %s', (text, bracketed) => {
    expect(parseSyntax(text).ast).toEqual(parseSyntax(bracketed).ast);
  });

  it.each([
    '-2 ^ 2',
    '(-2) ^ 2',
    '2 ^ 3 ^ 2',
    '(2 ^ 3) ^ 2',
    '2 ^ -3',
    '2 ^ (3 * 2)',
    '(2 * 3) ^ 2',
    '(a ? 1 : 2) ^ (b ? 1 : 2)',
    '-(2 ^ 3) ^ 2',
    '(2 ^ 3).a',
  ])('should print %s so that it reads back the same', (text) => {
    const { ast } = parseSyntax(text);

    expect(parseSyntax(serializeAst(ast)).ast).toEqual(ast);
  });

  it('should be evaluated and typed as a number', () => {
    expect(evaluate('-a ^ 2', { a: 3 })).toBe(-9);
    expect(inferFormulaType('a ^ 2', {})).toBe('number');
  });
});

describe('source spans', () => {
  it('should cover each node as it is written', () => {
    const text = ' ( a+ b ) * -c.d [ 0 ]  ? f( 1 ) : @prev["x"] ^ 2 ';
    const { spans } = parseSyntax(text);
    const written = [...spans].map(([node, { start, end }]) => [
      node.type,
      text.slice(start, end),
    ]);

    expect(written).toEqual([
      ['Identifier', 'a'],
      ['Identifier', 'b'],
      ['BinaryOp', 'a+ b'],
      ['Identifier', 'c'],
      ['MemberExpression', 'c.d'],
      ['NumberLiteral', '0'],
      ['IndexExpression', 'c.d [ 0 ]'],
      ['UnaryOp', '-c.d [ 0 ]'],
      ['BinaryOp', '( a+ b ) * -c.d [ 0 ]'],
      ['Identifier', 'f'],
      ['NumberLiteral', '1'],
      ['CallExpression', 'f( 1 )'],
      ['ContextToken', '@prev'],
      ['StringLiteral', '"x"'],
      ['BracketedMemberExpression', '@prev["x"]'],
      ['NumberLiteral', '2'],
      ['BinaryOp', '@prev["x"] ^ 2'],
      ['TernaryOp', text.trim()],
    ]);
  });
});

describe('caller limits', () => {
  const limits = { nestingDepth: 3, treeNodes: 7 };

  it.each([
    '((1))',
    '(a ? 1 : 2)',
    'a ? b ? 1 : 2 : 3',
    '((1)) + ((1))',
    'a?1:b?1:2',
  ])('should accept %s', (text) => {
    expect(() => parseSyntax(text, limits)).not.toThrow();
  });

  it.each([
    ['((((1))))', 'nestingDepth'],
    ['a ? b ? c ? d ? 1 : 2 : 3 : 4 : 5', 'nestingDepth'],
    ['a[f((b ? 1 : 2))]', 'nestingDepth'],
    ['1+1+1+1+1', 'treeNodes'],
  ])('should refuse %s by %s', (text, limit) => {
    const refusal = () => {
      try {
        return parseSyntax(text, limits);
      } catch (error) {
        return error;
      }
    };

    expect(refusal()).toMatchObject({ limit });
  });
});

describe('bracket nesting', () => {
  const nestings: [string, (depth: number) => string][] = [
    ['parentheses', (n) => `${'('.repeat(n)}1${')'.repeat(n)}`],
    ['calls', (n) => `${'f(1, '.repeat(n)}1${')'.repeat(n)}`],
    ['indexes', (n) => `${'a['.repeat(n)}1${']'.repeat(n)}`],
    [
      'every precedence level',
      (n) => `${'1||1&&1==1<1+1*-('.repeat(n)}1${')'.repeat(n)}`,
    ],
  ];

  it.each(nestings)('should accept %s up to the limit', (_name, nest) => {
    const expression = nest(NESTING_LIMIT);

    expect(() => parseSyntax(expression)).not.toThrow();
    expect(validateSyntax(expression)).toEqual({ isValid: true });
  });

  it.each(nestings)('should refuse %s over the limit', (_name, nest) => {
    expect(syntaxErrorOf(nest(NESTING_LIMIT + 1)).message).toBe(TOO_DEEP);
  });

  it('should not count brackets that are side by side', () => {
    const expression = Array(1000).fill('(a[0])').join('+');

    expect(() => parseSyntax(expression)).not.toThrow();
  });
});

describe('flat chains', () => {
  const leftAssociative = [...BINARY_PRECEDENCE.keys()].filter(
    (op) => op !== '^',
  );

  it.each(leftAssociative)('should parse a long %s', (op) => {
    const { ast } = parseSyntax(Array(CHAIN_LENGTH).fill('1').join(op));

    expect(countAlong(ast, (node) => 'left' in node && node.left)).toBe(
      CHAIN_LENGTH - 1,
    );
  });

  it('should parse a long ^ to the right', () => {
    const { ast } = parseSyntax(Array(CHAIN_LENGTH).fill('1').join('^'));

    expect(countAlong(ast, (node) => 'right' in node && node.right)).toBe(
      CHAIN_LENGTH - 1,
    );
  });

  it.each(['.b', '[0]', '["b"]', '[*]', '{*}', '()'])(
    'should parse many %s steps',
    (step) => {
      const { ast } = parseSyntax(`a${step.repeat(CHAIN_LENGTH)}`);
      const inner = (node: ASTNode) =>
        ('object' in node && node.object) || ('callee' in node && node.callee);

      expect(countAlong(ast, inner)).toBe(CHAIN_LENGTH);
    },
  );

  it.each(['-', '!'])('should parse a long run of unary %s', (op) => {
    const { ast } = parseSyntax(`${op.repeat(CHAIN_LENGTH)}1`);

    expect(countAlong(ast, (node) => 'argument' in node && node.argument)).toBe(
      CHAIN_LENGTH,
    );
  });

  it.each([
    ['alternates', `${'a?1:'.repeat(CHAIN_LENGTH)}2`],
    [
      'consequents',
      `${'a?'.repeat(CHAIN_LENGTH)}1${':2'.repeat(CHAIN_LENGTH)}`,
    ],
  ])('should parse a long run of ternary %s', (branch, expression) => {
    const { ast } = parseSyntax(expression);
    const next = (node: ASTNode) =>
      node.type === 'TernaryOp' &&
      (branch === 'alternates' ? node.alternate : node.consequent);

    expect(countAlong(ast, next)).toBe(CHAIN_LENGTH);
  });
});

describe('tree depth', () => {
  it('should evaluate a chain of 2000 operators and refuse a longer one', () => {
    const chain = (operators: number) => `1${'+1'.repeat(operators)}`;

    expect(evaluate(chain(2000), {})).toBe(2001);
    expect(() => evaluate(chain(2001), {})).toThrow(new Error(TOO_DEEP));
    expect(validateSyntax(chain(2001))).toEqual({
      isValid: false,
      error: TOO_DEEP,
    });
  });
});

describe('hostile texts', () => {
  it('should only ever parse or raise a syntax error, quickly', () => {
    const slow: string[] = [];
    let rejected = 0;

    for (const text of hostileTexts(1, 20_000)) {
      const startedAt = performance.now();
      try {
        parseSyntax(text);
      } catch (error) {
        if (!(error instanceof FormulaSyntaxError)) {
          throw error;
        }
        expect(error.position).toBeLessThanOrEqual(text.length);
        rejected++;
      }
      if (performance.now() - startedAt > TIME_BOUND_MS) {
        slow.push(text);
      }
    }

    expect(slow).toEqual([]);
    expect(rejected).toBeGreaterThan(0);
  }, 60_000);
});

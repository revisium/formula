import { describe, expect, it } from '@jest/globals';
import {
  compareSyntaxWithReference,
  type SyntaxComparison,
} from './support/syntax-comparison';
import {
  generateExpressions,
  mutateExpressions,
  probeExpressions,
  specificationExpressions,
  testFileStrings,
  withPowers,
} from './support/syntax-corpus';

const GENERATED = 50_000;
const MUTATED = 50_000;
const TIMEOUT = 600_000;

const NODE_KINDS = [
  ...[
    '||',
    '&&',
    '==',
    '!=',
    '>',
    '<',
    '>=',
    '<=',
    '+',
    '-',
    '*',
    '/',
    '%',
  ].map((op) => `BinaryOp ${op}`),
  'BooleanLiteral',
  'BracketedIdentifier',
  'BracketedMemberExpression',
  'CallExpression',
  'ContextToken',
  'Identifier',
  'IndexExpression',
  'MemberExpression',
  'NullLiteral',
  'NumberLiteral',
  'RelativePath',
  'RootPath',
  'StringLiteral',
  'TernaryOp',
  'UnaryOp !',
  'UnaryOp -',
  'WildcardExpression',
];

function report(source: string, comparison: SyntaxComparison): void {
  const { accepted, rejected, dictionaryExtension, powerExtension } =
    comparison;
  console.log(
    `${source}: accepted ${accepted}, rejected ${rejected}, ` +
      `{*} ${dictionaryExtension}, ^ ${powerExtension}, ` +
      `disagreements ${comparison.disagreements.length}`,
  );
}

describe('the parser agrees with the reference Ohm grammar', () => {
  it.each([
    ['specification examples', specificationExpressions],
    ['probe expressions', probeExpressions],
    ['strings of the test files', testFileStrings],
  ])('on %s', (name, expressions) => {
    const comparison = compareSyntaxWithReference(expressions());
    report(name, comparison);

    expect(comparison.disagreements).toEqual([]);
    expect(comparison.accepted).toBeGreaterThan(50);
  });

  it(
    `on ${GENERATED} generated expressions covering every production`,
    () => {
      const comparison = compareSyntaxWithReference(
        generateExpressions(1, GENERATED),
      );
      report('generated', comparison);

      expect(comparison.disagreements).toEqual([]);
      expect(comparison.accepted).toBeGreaterThan(GENERATED / 2);
      expect(comparison.acceptedNodeKinds).toEqual(new Set(NODE_KINDS));
    },
    TIMEOUT,
  );

  it(
    'on formulas where some products are powers',
    () => {
      const comparison = compareSyntaxWithReference(
        withPowers(generateExpressions(4, 20_000)),
      );
      report('powers', comparison);

      expect(comparison.disagreements).toEqual([]);
      expect(comparison.powerExtension).toBeGreaterThan(5_000);
    },
    TIMEOUT,
  );

  it(
    `on ${MUTATED} damaged expressions`,
    () => {
      const originals = [
        ...specificationExpressions(),
        ...probeExpressions().filter((text) => text.length < 200),
        ...generateExpressions(2, 5_000),
      ];
      const comparison = compareSyntaxWithReference(
        mutateExpressions(3, MUTATED, originals),
      );
      report('damaged', comparison);

      expect(comparison.disagreements).toEqual([]);
      expect(comparison.rejected).toBeGreaterThan(MUTATED / 4);
      expect(comparison.accepted).toBeGreaterThan(MUTATED / 10);
    },
    TIMEOUT,
  );
});

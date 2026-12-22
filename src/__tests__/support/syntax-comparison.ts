import { isDeepStrictEqual } from 'node:util';
import { FormulaSyntaxError, parseSyntax, type ASTNode } from '../../syntax';
import { grammar } from './reference-syntax/grammar';
import { semantics } from './reference-syntax/semantics';

interface ReferenceAdapter {
  toAST(): ASTNode;
}

const REJECTED = null;

type Verdict = ASTNode | typeof REJECTED;

export interface SyntaxComparison {
  accepted: number;
  rejected: number;
  dictionaryExtension: number;
  powerExtension: number;
  readonly disagreements: {
    readonly expression: string;
    readonly actual: Verdict;
    readonly expected: Verdict;
  }[];
  readonly acceptedNodeKinds: Set<string>;
}

// The new parser accepts two forms beyond the reference grammar. Written as `[*]`
// instead, `{*}` must be accepted by both with the same meaning.
const DICTIONARY_VALUES = /\{([\0- ]*\*[\0- ]*)\}/g;

function analyzeWithReference(expression: string): Verdict {
  const match = grammar.match(expression);
  if (match.failed()) {
    return REJECTED;
  }
  return (semantics(match) as ReferenceAdapter).toAST();
}

function analyze(expression: string): Verdict {
  try {
    return parseSyntax(expression).ast;
  } catch (error) {
    if (error instanceof FormulaSyntaxError) {
      return REJECTED;
    }
    throw error;
  }
}

function nodeKindsOf(value: unknown, kinds: Set<string>): Set<string> {
  if (typeof value === 'object' && value !== null) {
    const { type, op } = value as { type?: string; op?: string };
    if (type !== undefined) {
      kinds.add(op === undefined ? type : `${type} ${op}`);
    }
    Object.values(value).forEach((child) => nodeKindsOf(child, kinds));
  }
  return kinds;
}

function isDictionaryExtension(expression: string, actual: Verdict): boolean {
  if (actual === REJECTED) {
    return false;
  }
  const kinds = nodeKindsOf(actual, new Set());
  if (!kinds.has('DictionaryValuesExpression')) {
    return false;
  }
  const asWildcard = expression.replaceAll(DICTIONARY_VALUES, '[$1]');
  const expected = analyzeWithReference(asWildcard);
  return (
    expected !== REJECTED &&
    isDeepStrictEqual(analyze(asWildcard), expected) &&
    nodeKindsOf(expected, new Set()).has('WildcardExpression')
  );
}

const STRINGS_AND_POWERS = /"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|\^/g;

function withProducts(expression: string): string {
  return expression.replaceAll(STRINGS_AND_POWERS, (token) =>
    token === '^' ? '*' : token,
  );
}

/** `^` takes the operands `*` takes, so either operator makes the text a formula. */
function isWronglyRejectedPower(expression: string): boolean {
  const asProduct = withProducts(expression);
  return asProduct !== expression && analyze(asProduct) !== REJECTED;
}

function isPowerExtension(expression: string, actual: Verdict): boolean {
  if (
    actual === REJECTED ||
    !nodeKindsOf(actual, new Set()).has('BinaryOp ^')
  ) {
    return false;
  }
  const asProduct = withProducts(expression);
  const withProduct = analyze(asProduct);
  return (
    withProduct !== REJECTED &&
    (isDeepStrictEqual(withProduct, analyzeWithReference(asProduct)) ||
      isDictionaryExtension(asProduct, withProduct))
  );
}

export function compareSyntaxWithReference(
  expressions: Iterable<string>,
): SyntaxComparison {
  const comparison: SyntaxComparison = {
    accepted: 0,
    rejected: 0,
    dictionaryExtension: 0,
    powerExtension: 0,
    disagreements: [],
    acceptedNodeKinds: new Set(),
  };
  for (const text of expressions) {
    const expression = text.trim();
    const expected = analyzeWithReference(expression);
    const actual = analyze(expression);
    const isWronglyRejected =
      actual === REJECTED && isWronglyRejectedPower(expression);
    if (isDeepStrictEqual(actual, expected) && !isWronglyRejected) {
      if (expected === REJECTED) {
        comparison.rejected++;
      } else {
        comparison.accepted++;
        nodeKindsOf(expected, comparison.acceptedNodeKinds);
      }
    } else if (
      expected === REJECTED &&
      isDictionaryExtension(expression, actual)
    ) {
      comparison.dictionaryExtension++;
    } else if (expected === REJECTED && isPowerExtension(expression, actual)) {
      comparison.powerExtension++;
    } else {
      comparison.disagreements.push({ expression, actual, expected });
    }
  }
  return comparison;
}

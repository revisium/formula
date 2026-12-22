import { isDeepStrictEqual } from 'node:util';
import { collectDependencies } from '../../ohm/core/ast-dependencies';
import { collectFeatures } from '../../ohm/core/ast-features';
import type { ASTNode } from '../../ohm/core/types';
import { FormulaSyntaxError, parseSyntax } from '../../syntax';
import { grammar } from './reference-syntax/grammar';
import { semantics } from './reference-syntax/semantics';

interface Analysis {
  readonly ast: ASTNode;
  readonly dependencies: readonly string[];
  readonly features: readonly string[];
}

interface ReferenceAdapter {
  toAST(): ASTNode;
  dependencies(): string[];
  features(): string[];
}

const REJECTED = null;

type Verdict = Analysis | typeof REJECTED;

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
  const adapter = semantics(match) as ReferenceAdapter;
  return {
    ast: adapter.toAST(),
    dependencies: [...new Set(adapter.dependencies())],
    features: [...new Set(adapter.features())],
  };
}

function analyze(expression: string): Verdict {
  try {
    const { ast, quotedNameSources } = parseSyntax(expression);
    return {
      ast,
      dependencies: collectDependencies(ast, quotedNameSources),
      features: collectFeatures(ast),
    };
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
  const kinds = nodeKindsOf(actual.ast, new Set());
  if (!kinds.has('DictionaryValuesExpression')) {
    return false;
  }
  const asWildcard = expression.replaceAll(DICTIONARY_VALUES, '[$1]');
  const expected = analyzeWithReference(asWildcard);
  return (
    expected !== REJECTED &&
    isDeepStrictEqual(analyze(asWildcard), expected) &&
    nodeKindsOf(expected.ast, new Set()).has('WildcardExpression')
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
    !nodeKindsOf(actual.ast, new Set()).has('BinaryOp ^')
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
        nodeKindsOf(expected.ast, comparison.acceptedNodeKinds);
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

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
  readonly disagreements: {
    readonly expression: string;
    readonly actual: Verdict;
    readonly expected: Verdict;
  }[];
  readonly acceptedNodeKinds: Set<string>;
}

// The only text the new parser accepts beyond the reference grammar. Written as
// `[*]` instead, it must be accepted by both with the same meaning.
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

export function compareSyntaxWithReference(
  expressions: Iterable<string>,
): SyntaxComparison {
  const comparison: SyntaxComparison = {
    accepted: 0,
    rejected: 0,
    dictionaryExtension: 0,
    disagreements: [],
    acceptedNodeKinds: new Set(),
  };
  for (const text of expressions) {
    const expression = text.trim();
    const expected = analyzeWithReference(expression);
    const actual = analyze(expression);
    if (isDeepStrictEqual(actual, expected)) {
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
    } else {
      comparison.disagreements.push({ expression, actual, expected });
    }
  }
  return comparison;
}

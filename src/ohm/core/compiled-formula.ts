import {
  FormulaSyntaxError,
  parseSyntax,
  type ParsedSyntax,
} from '../../syntax';
import { collectDependencies } from './ast-dependencies';
import { collectFeatures } from './ast-features';
import { BoundedMemo } from './bounded-memo';
import { compileEvaluator, type FormulaEvaluator } from './formula-evaluator';
import {
  MAX_TREE_DEPTH,
  TOO_DEEP_MESSAGE,
  findInputError,
  rejectDeepNesting,
} from './limits';
import type { ASTNode } from './types';
import type { FormulaFeature, FormulaMinorVersion } from '../../types';

export interface CompiledFormula {
  readonly ast: ASTNode;
  readonly dependencies: readonly string[];
  readonly features: readonly FormulaFeature[];
  readonly minVersion: FormulaMinorVersion;
  readonly evaluate: FormulaEvaluator;
}

type Compilation =
  | { readonly formula: CompiledFormula }
  | { readonly syntaxError: FormulaSyntaxError };

const COMPILED_FORMULA_CAPACITY = 1000;

const compiledFormulas = new BoundedMemo<string, Compilation>(
  COMPILED_FORMULA_CAPACITY,
  compileFormula,
);

export function getCompiledFormula(expression: string): CompiledFormula {
  const inputError = findInputError(expression);
  if (inputError !== null) {
    throw new Error(inputError);
  }

  const compilation = rejectDeepNesting(() =>
    compiledFormulas.get(expression.trim()),
  );
  if ('syntaxError' in compilation) {
    const { message, position } = compilation.syntaxError;
    throw new FormulaSyntaxError(message, position);
  }
  return compilation.formula;
}

function compileFormula(trimmedExpression: string): Compilation {
  const parsed = parseOrSyntaxError(trimmedExpression);
  if (parsed instanceof FormulaSyntaxError) {
    return { syntaxError: parsed };
  }

  const { ast, quotedNameSources } = parsed;
  freezeTree(ast);
  const features = collectFeatures(ast);

  const formula: CompiledFormula = Object.freeze({
    ast,
    dependencies: Object.freeze(collectDependencies(ast, quotedNameSources)),
    features: Object.freeze(features),
    minVersion: detectMinVersion(features),
    evaluate: compileEvaluator(ast),
  });

  return { formula };
}

function parseOrSyntaxError(
  expression: string,
): ParsedSyntax | FormulaSyntaxError {
  try {
    return parseSyntax(expression);
  } catch (error) {
    if (error instanceof FormulaSyntaxError) {
      return error;
    }
    throw error;
  }
}

function freezeTree(value: unknown, depth = 0): void {
  if (typeof value !== 'object' || value === null) {
    return;
  }
  if (depth > MAX_TREE_DEPTH) {
    throw new Error(TOO_DEEP_MESSAGE);
  }
  for (const child of Object.values(value)) {
    freezeTree(child, depth + 1);
  }
  Object.freeze(value);
}

function detectMinVersion(features: FormulaFeature[]): FormulaMinorVersion {
  if (features.includes('context_token')) {
    return '1.2';
  }
  if (features.length > 0) {
    return '1.1';
  }
  return '1.0';
}

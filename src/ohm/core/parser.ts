import type { MatchResult } from 'ohm-js';
import { grammar } from '../grammar';
import { semantics } from '../semantics';
import {
  TOO_DEEP_MESSAGE,
  findLengthError,
  isStackExhaustion,
  rejectDeepNesting,
} from './limits';
import { readOwn } from './own-property';
import type { ASTNode } from './types';
import type {
  ArrayContext,
  ArrayLevelContext,
  FormulaFeature,
  FormulaMinorVersion,
} from '../../types';

function detectMinVersion(features: FormulaFeature[]): FormulaMinorVersion {
  if (features.includes('context_token')) {
    return '1.2';
  }
  if (features.length > 0) {
    return '1.1';
  }
  return '1.0';
}

export interface ParseResult {
  ast: ASTNode;
  dependencies: string[];
  features: FormulaFeature[];
  minVersion: FormulaMinorVersion;
}

function findInputError(expression: string): string | null {
  const lengthError = findLengthError(expression);
  if (lengthError !== null) {
    return lengthError;
  }

  return expression.trim() ? null : 'Empty expression';
}

function matchExpression(expression: string): MatchResult {
  const inputError = findInputError(expression);
  if (inputError !== null) {
    throw new Error(inputError);
  }

  const matchResult = grammar.match(expression.trim());
  if (matchResult.failed()) {
    throw new Error(matchResult.message ?? 'Parse error');
  }

  return matchResult;
}

function analyzeExpression(expression: string): ParseResult {
  const adapter = semantics(matchExpression(expression));
  const ast = adapter.toAST() as ASTNode;
  const dependencies = [...new Set(adapter.dependencies() as string[])];
  const allFeatures = adapter.features() as FormulaFeature[];
  const features = [...new Set(allFeatures)];
  const minVersion: FormulaMinorVersion = detectMinVersion(features);

  return { ast, dependencies, features, minVersion };
}

export function parseFormula(expression: string): ParseResult {
  return rejectDeepNesting(() => analyzeExpression(expression));
}

type SyntaxCheck =
  | { isValid: true }
  | { isValid: false; error: string; position?: number };

function checkSyntax(expression: string): SyntaxCheck {
  const inputError = findInputError(expression);
  if (inputError !== null) {
    return { isValid: false, error: inputError };
  }

  const matchResult = grammar.match(expression.trim());
  if (matchResult.failed()) {
    const pos = matchResult.getRightmostFailurePosition?.();
    return {
      isValid: false,
      error: matchResult.message ?? 'Parse error',
      position: pos,
    };
  }

  return { isValid: true };
}

export function validateSyntax(
  expression: string,
): { isValid: true } | { isValid: false; error: string; position?: number } {
  try {
    return checkSyntax(expression);
  } catch (error) {
    if (isStackExhaustion(error)) {
      return { isValid: false, error: TOO_DEEP_MESSAGE };
    }
    throw error;
  }
}

function createEvaluationContext(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const context = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(data)) {
    if (typeof value !== 'function') {
      context[key] = value;
    }
  }

  return context;
}

export function evaluate(
  expression: string,
  context: Record<string, unknown>,
): unknown {
  return rejectDeepNesting(
    () =>
      semantics(matchExpression(expression)).eval(
        createEvaluationContext(context),
      ) as unknown,
  );
}

export interface EvaluateContextOptions {
  rootData: Record<string, unknown>;
  itemData?: Record<string, unknown>;
  currentPath?: string;
  arrayContext?: ArrayContext;
}

function parseCurrentPath(currentPath: string): string[] {
  const segments: string[] = [];
  let current = '';
  let inBracket = false;

  for (const char of currentPath) {
    if (char === '[') {
      inBracket = true;
      current += char;
    } else if (char === ']') {
      inBracket = false;
      current += char;
    } else if (char === '.' && !inBracket) {
      if (current) {
        segments.push(current);
        current = '';
      }
    } else {
      current += char;
    }
  }

  if (current) {
    segments.push(current);
  }

  return segments;
}

function getValueByPath(data: Record<string, unknown>, path: string): unknown {
  const segments = parseCurrentPath(path);
  let current: unknown = data;

  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current !== 'object') {
      return undefined;
    }

    const bracketMatch = /^([^[]+)\[(\d+)\]$/.exec(segment);
    if (bracketMatch?.[1] && bracketMatch[2]) {
      const fieldName = bracketMatch[1];
      const index = Number.parseInt(bracketMatch[2], 10);
      const arr = readOwn(current, fieldName);
      if (!Array.isArray(arr)) {
        return undefined;
      }
      current = readOwn(arr, index);
    } else {
      current = readOwn(current, segment);
    }
  }

  return current;
}

function extractRootField(fieldPath: string): string {
  const dotIndex = fieldPath.indexOf('.');
  const bracketIndex = fieldPath.indexOf('[');

  if (dotIndex === -1 && bracketIndex === -1) {
    return fieldPath;
  }
  if (dotIndex === -1) {
    return fieldPath.slice(0, bracketIndex);
  }
  if (bracketIndex === -1) {
    return fieldPath.slice(0, dotIndex);
  }
  return fieldPath.slice(0, Math.min(dotIndex, bracketIndex));
}

function countParentLevels(path: string): number {
  let count = 0;
  let remaining = path;
  while (remaining.startsWith('../')) {
    count++;
    remaining = remaining.slice(3);
  }
  return count;
}

function getPathAfterParents(path: string): string {
  return path.replace(/^(\.\.\/)+/, '');
}

function resolveRelativePath(
  rootData: Record<string, unknown>,
  currentPath: string | undefined,
  relativePath: string,
): unknown {
  const parentLevels = countParentLevels(relativePath);
  const fieldPath = getPathAfterParents(relativePath);

  if (!currentPath) {
    return getValueByPath(rootData, fieldPath);
  }

  const pathSegments = parseCurrentPath(currentPath);
  const targetLevel = pathSegments.length - parentLevels;

  if (targetLevel <= 0) {
    return getValueByPath(rootData, fieldPath);
  }

  const basePath = pathSegments.slice(0, targetLevel).join('.');
  const fullPath = basePath ? `${basePath}.${fieldPath}` : fieldPath;

  return getValueByPath(rootData, fullPath);
}

function extractRelativeBase(relativePath: string): string {
  const pathAfterParents = getPathAfterParents(relativePath);
  const baseField = extractRootField(pathAfterParents);
  const prefix = relativePath.slice(
    0,
    relativePath.length - pathAfterParents.length,
  );
  return prefix + baseField;
}

function buildArrayContextTokens(
  arrayContext: ArrayContext | undefined,
): Record<string, unknown> {
  if (!arrayContext || arrayContext.levels.length === 0) {
    return {};
  }

  const tokens: Record<string, unknown> = {};
  const levels = arrayContext.levels;

  const buildLevelTokens = (level: ArrayLevelContext, prefix: string): void => {
    tokens[`${prefix}index`] = level.index;
    tokens[`${prefix}length`] = level.length;
    tokens[`${prefix}first`] = level.index === 0;
    tokens[`${prefix}last`] = level.index === level.length - 1;
  };

  const buildNeighborTokens = (
    level: ArrayLevelContext,
    prefix: string,
  ): void => {
    tokens[`${prefix}prev`] = level.prev;
    tokens[`${prefix}next`] = level.next;
  };

  if (levels[0]) {
    buildLevelTokens(levels[0], '#');
    buildNeighborTokens(levels[0], '@');
  }

  let parentPrefix = '#parent.';
  let atParentPrefix = '@parent.';
  for (let i = 1; i < levels.length; i++) {
    const level = levels[i];
    if (level) {
      buildLevelTokens(level, parentPrefix);
      buildNeighborTokens(level, atParentPrefix);
    }
    parentPrefix = '#parent.' + parentPrefix.slice(1);
    atParentPrefix = '@parent.' + atParentPrefix.slice(1);
  }

  const rootLevel = levels.at(-1);
  if (rootLevel) {
    tokens['#root.index'] = rootLevel.index;
    tokens['#root.length'] = rootLevel.length;
    tokens['#root.first'] = rootLevel.index === 0;
    tokens['#root.last'] = rootLevel.index === rootLevel.length - 1;
    tokens['@root.prev'] = rootLevel.prev;
    tokens['@root.next'] = rootLevel.next;
  }

  return tokens;
}

function buildPathReferences(
  rootData: Record<string, unknown>,
  dependencies: string[],
  currentPath?: string,
): Record<string, unknown> {
  const refs: Record<string, unknown> = {};

  for (const dep of dependencies) {
    if (dep.startsWith('/')) {
      const fieldPath = dep.slice(1);
      const rootField = extractRootField(fieldPath);
      const contextKey = '/' + rootField;
      if (!Object.hasOwn(refs, contextKey)) {
        refs[contextKey] = getValueByPath(rootData, rootField);
      }
    } else if (dep.startsWith('../')) {
      const contextKey = extractRelativeBase(dep);
      if (!Object.hasOwn(refs, contextKey)) {
        refs[contextKey] = resolveRelativePath(
          rootData,
          currentPath,
          contextKey,
        );
      }
    }
  }

  return refs;
}

export function evaluateWithContext(
  expression: string,
  options: EvaluateContextOptions,
): unknown {
  const { rootData, itemData, currentPath, arrayContext } = options;
  const parsed = parseFormula(expression);
  const pathRefs = buildPathReferences(
    rootData,
    parsed.dependencies,
    currentPath,
  );
  const arrayTokens = buildArrayContextTokens(arrayContext);

  const context: Record<string, unknown> = {
    ...rootData,
    ...itemData,
    ...pathRefs,
    ...arrayTokens,
  };

  return evaluate(expression, context);
}

export type InferredType = 'number' | 'boolean' | 'string' | 'unknown';

export interface FieldTypes {
  [fieldName: string]: 'number' | 'string' | 'boolean' | 'object' | 'array';
}

const ARITHMETIC_OPS = new Set(['+', '-', '*', '/', '%']);
const COMPARISON_OPS = new Set(['<', '>', '<=', '>=', '==', '!=']);
const LOGICAL_OPS = new Set(['&&', '||', '!']);
const NUMERIC_FUNCTIONS = new Set([
  'round',
  'floor',
  'ceil',
  'abs',
  'sqrt',
  'pow',
  'min',
  'max',
  'log',
  'log10',
  'exp',
  'sign',
  'sum',
  'avg',
  'count',
  'tonumber',
  'length',
]);
const STRING_FUNCTIONS = new Set([
  'concat',
  'upper',
  'lower',
  'trim',
  'left',
  'right',
  'replace',
  'tostring',
  'join',
]);
const BOOLEAN_FUNCTIONS = new Set([
  'and',
  'or',
  'not',
  'contains',
  'startswith',
  'endswith',
  'isnull',
  'toboolean',
  'includes',
]);

function getFieldType(path: string, fieldTypes: FieldTypes): InferredType {
  const rootField = path.split('.')[0]?.split('[')[0] || path;
  const schemaType = readOwn(fieldTypes, rootField);
  if (schemaType === 'number') return 'number';
  if (schemaType === 'string') return 'string';
  if (schemaType === 'boolean') return 'boolean';
  return 'unknown';
}

function inferLiteralType(node: ASTNode): InferredType | null {
  switch (node.type) {
    case 'NumberLiteral':
      return 'number';
    case 'BooleanLiteral':
      return 'boolean';
    case 'StringLiteral':
      return 'string';
    case 'NullLiteral':
      return 'unknown';
    default:
      return null;
  }
}

function inferBinaryOpType(
  node: ASTNode & { type: 'BinaryOp' },
  fieldTypes: FieldTypes,
): InferredType {
  const { op } = node;
  if (op === '+') {
    const leftType = inferTypeFromAST(node.left, fieldTypes);
    const rightType = inferTypeFromAST(node.right, fieldTypes);
    if (leftType === 'string' || rightType === 'string') return 'string';
    if (leftType === 'unknown' || rightType === 'unknown') return 'unknown';
    return 'number';
  }
  if (ARITHMETIC_OPS.has(op)) return 'number';
  if (COMPARISON_OPS.has(op)) return 'boolean';
  if (LOGICAL_OPS.has(op)) return 'boolean';
  return 'unknown';
}

function inferCallExpressionType(
  node: ASTNode & { type: 'CallExpression' },
  fieldTypes: FieldTypes,
): InferredType {
  const funcName =
    node.callee.type === 'Identifier' ? node.callee.name.toLowerCase() : '';
  if (NUMERIC_FUNCTIONS.has(funcName)) return 'number';
  if (STRING_FUNCTIONS.has(funcName)) return 'string';
  if (BOOLEAN_FUNCTIONS.has(funcName)) return 'boolean';
  if (funcName === 'if' && node.arguments.length >= 3) {
    const thenArg = node.arguments[1];
    const elseArg = node.arguments[2];
    if (thenArg && elseArg) {
      const thenType = inferTypeFromAST(thenArg, fieldTypes);
      const elseType = inferTypeFromAST(elseArg, fieldTypes);
      if (thenType === elseType) return thenType;
    }
  }
  return 'unknown';
}

function inferTypeFromAST(node: ASTNode, fieldTypes: FieldTypes): InferredType {
  const literalType = inferLiteralType(node);
  if (literalType !== null) return literalType;

  switch (node.type) {
    case 'Identifier':
      return getFieldType(node.name, fieldTypes);
    case 'RootPath':
    case 'RelativePath':
    case 'ContextToken':
    case 'IndexExpression':
    case 'WildcardExpression':
      return 'unknown';
    case 'MemberExpression': {
      const objectType = inferTypeFromAST(node.object, fieldTypes);
      if (objectType !== 'unknown') return objectType;
      if (node.object.type === 'Identifier') {
        return getFieldType(`${node.object.name}.${node.property}`, fieldTypes);
      }
      return 'unknown';
    }
    case 'BinaryOp':
      return inferBinaryOpType(node, fieldTypes);
    case 'UnaryOp': {
      if (node.op === '-') return 'number';
      if (node.op === '!') return 'boolean';
      return 'unknown';
    }
    case 'TernaryOp': {
      const thenType = inferTypeFromAST(node.consequent, fieldTypes);
      const elseType = inferTypeFromAST(node.alternate, fieldTypes);
      return thenType === elseType ? thenType : 'unknown';
    }
    case 'CallExpression':
      return inferCallExpressionType(node, fieldTypes);
    default:
      return 'unknown';
  }
}

export function inferFormulaType(
  expression: string,
  fieldTypes: FieldTypes = {},
): InferredType {
  const trimmed = expression.trim();
  if (!trimmed) {
    return 'unknown';
  }

  try {
    const { ast } = parseFormula(trimmed);
    return inferTypeFromAST(ast, fieldTypes);
  } catch {
    return 'unknown';
  }
}

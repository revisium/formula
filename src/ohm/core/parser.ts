import { grammar } from '../grammar';
import { getCompiledFormula, type CompiledFormula } from './compiled-formula';
import {
  buildArrayContextTokens,
  buildPathReferences,
  createEvaluationContext,
} from './evaluation-context';
import {
  TOO_DEEP_MESSAGE,
  findInputError,
  isStackExhaustion,
  rejectDeepNesting,
} from './limits';
import { readOwn } from './own-property';
import { createParseResult, type ParseResult } from './parse-result';
import type { ASTNode } from './types';
import type { ArrayContext } from '../../types';

export type { ParseResult } from './parse-result';

export function parseFormula(expression: string): ParseResult {
  return rejectDeepNesting(() =>
    createParseResult(getCompiledFormula(expression)),
  );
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

export function evaluate(
  expression: string,
  context: Record<string, unknown>,
): unknown {
  return evaluateCompiled(getCompiledFormula(expression), context);
}

function evaluateCompiled(
  formula: CompiledFormula,
  data: Record<string, unknown>,
): unknown {
  return rejectDeepNesting(() =>
    formula.evaluate(createEvaluationContext(data)),
  );
}

export interface EvaluateContextOptions {
  rootData: Record<string, unknown>;
  itemData?: Record<string, unknown>;
  currentPath?: string;
  arrayContext?: ArrayContext;
}

export function evaluateWithContext(
  expression: string,
  options: EvaluateContextOptions,
): unknown {
  const { rootData, itemData, currentPath, arrayContext } = options;
  const formula = getCompiledFormula(expression);

  const pathRefs = buildPathReferences(
    rootData,
    formula.dependencies,
    currentPath,
  );
  const arrayTokens = buildArrayContextTokens(arrayContext);

  const context: Record<string, unknown> = {
    ...rootData,
    ...itemData,
    ...pathRefs,
    ...arrayTokens,
  };

  return evaluateCompiled(formula, context);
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
    const { ast } = getCompiledFormula(trimmed);
    return inferTypeFromAST(ast, fieldTypes);
  } catch {
    return 'unknown';
  }
}

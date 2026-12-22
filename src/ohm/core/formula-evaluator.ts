import { findBuiltin } from './builtin-functions';
import type { EvaluationContext } from './evaluation-context';
import { readOwn } from './own-property';
import type {
  ASTNode,
  BinaryOp,
  CallExpression,
  MemberExpression,
  RelativePath,
  RootPath,
  TernaryOp,
  UnaryOp,
  WildcardExpression,
} from './types';

export type FormulaEvaluator = (context: EvaluationContext) => unknown;

type ArgumentsEvaluator = (context: EvaluationContext) => unknown[];

function getByPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce(readOwn, obj);
}

function readProperty(target: unknown, name: string): unknown {
  if (Array.isArray(target)) {
    return target.map((item) => readOwn(item, name));
  }

  return readOwn(target, name);
}

function readIndex(target: unknown, index: unknown): unknown {
  if (typeof index !== 'string' && (index as number) < 0) {
    const length = readOwn(target, 'length') as number;
    return readOwn(target, length + (index as number));
  }

  return readOwn(target, index);
}

export function compileEvaluator(node: ASTNode): FormulaEvaluator {
  switch (node.type) {
    case 'NumberLiteral':
    case 'StringLiteral':
    case 'BooleanLiteral':
      return compileConstant(node.value);
    case 'NullLiteral':
      return compileConstant(null);
    case 'Identifier':
    case 'ContextToken':
    case 'BracketedIdentifier':
      return compileContextLookup(node.name);
    case 'RootPath':
      return compileRootPath(node);
    case 'RelativePath':
      return compileRelativePath(node);
    case 'UnaryOp':
      return compileUnaryOp(node);
    case 'BinaryOp':
      return compileBinaryOp(node);
    case 'TernaryOp':
      return compileTernaryOp(node);
    case 'CallExpression':
      return compileCall(node);
    case 'MemberExpression':
      return compileMemberExpression(node);
    case 'BracketedMemberExpression':
      return compileIndexedRead(node.object, compileConstant(node.property));
    case 'IndexExpression':
      return compileIndexedRead(node.object, compileEvaluator(node.index));
    case 'WildcardExpression':
      return compileWildcardExpression(node);
    case 'DictionaryValuesExpression':
      return rejectDictionaryValues;
  }
}

function compileConstant(value: unknown): FormulaEvaluator {
  return () => value;
}

function compileContextLookup(name: string): FormulaEvaluator {
  return (context) => readOwn(context, name);
}

function compileRootPath(node: RootPath): FormulaEvaluator {
  const fullPath = node.path;
  const parts = fullPath.slice(1).split('.');
  const firstPart = parts[0];

  return (context) => {
    if (Object.hasOwn(context, fullPath)) {
      return readOwn(context, fullPath);
    }
    if (!firstPart) {
      return undefined;
    }
    let value = readOwn(context, '/' + firstPart);
    for (let i = 1; i < parts.length; i++) {
      if (value === null || value === undefined) {
        return undefined;
      }
      const part = parts[i];
      if (part) {
        value = readOwn(value, part);
      }
    }
    return value;
  };
}

function compileRelativePath(node: RelativePath): FormulaEvaluator {
  const fullPath = node.path;
  const pathAfterParents = fullPath.replace(/^(\.\.\/)+/, '');

  return (context) => {
    if (Object.hasOwn(context, fullPath)) {
      return readOwn(context, fullPath);
    }
    return getByPath(context, pathAfterParents);
  };
}

function compileUnaryOp(node: UnaryOp): FormulaEvaluator {
  const argument = compileEvaluator(node.argument);

  switch (node.op) {
    case '-':
      return (context) => -(argument(context) as number);
    case '!':
      return (context) => !argument(context);
    default:
      throw new Error(`Unsupported unary operator: ${node.op}`);
  }
}

function compileBinaryOp(node: BinaryOp): FormulaEvaluator {
  const left = compileEvaluator(node.left);
  const right = compileEvaluator(node.right);

  switch (node.op) {
    case '||':
      return (context) => left(context) || right(context);
    case '&&':
      return (context) => left(context) && right(context);
    case '==':
      return (context) => left(context) == right(context);
    case '!=':
      return (context) => left(context) != right(context);
    case '>=':
      return (context) =>
        (left(context) as number) >= (right(context) as number);
    case '<=':
      return (context) =>
        (left(context) as number) <= (right(context) as number);
    case '>':
      return (context) =>
        (left(context) as number) > (right(context) as number);
    case '<':
      return (context) =>
        (left(context) as number) < (right(context) as number);
    case '+':
      return (context) => add(left(context), right(context));
    case '-':
      return (context) =>
        (left(context) as number) - (right(context) as number);
    case '*':
      return (context) =>
        (left(context) as number) * (right(context) as number);
    case '/':
      return (context) =>
        (left(context) as number) / (right(context) as number);
    case '%':
      return (context) =>
        (left(context) as number) % (right(context) as number);
    case '^':
      return (context) =>
        (left(context) as number) ** (right(context) as number);
    default:
      throw new Error(`Unsupported binary operator: ${node.op}`);
  }
}

function add(left: unknown, right: unknown): unknown {
  if (typeof left === 'string' || typeof right === 'string') {
    return String(left) + String(right);
  }
  return (left as number) + (right as number);
}

function compileTernaryOp(node: TernaryOp): FormulaEvaluator {
  const condition = compileEvaluator(node.condition);
  const consequent = compileEvaluator(node.consequent);
  const alternate = compileEvaluator(node.alternate);

  return (context) =>
    condition(context) ? consequent(context) : alternate(context);
}

function compileArguments(nodes: ASTNode[]): ArgumentsEvaluator {
  const evaluators = nodes.map(compileEvaluator);
  return (context) =>
    evaluators.map((evaluateArgument) => evaluateArgument(context));
}

function compileCall(node: CallExpression): FormulaEvaluator {
  const { callee } = node;
  if (callee.type !== 'Identifier') {
    return () => rejectCall('expression');
  }

  return compileBuiltinCall(callee.name, compileArguments(node.arguments));
}

function compileBuiltinCall(
  name: string,
  evaluateArguments: ArgumentsEvaluator,
): FormulaEvaluator {
  return (context) => {
    const builtin = findBuiltin(name);
    if (!builtin) {
      return rejectCall(name);
    }

    return builtin(...evaluateArguments(context));
  };
}

function rejectDictionaryValues(): never {
  throw new Error('Evaluation of `{*}` is not supported yet');
}

function rejectCall(calleeName: string): never {
  throw new Error(`'${calleeName}' is not a function`);
}

function compileMemberExpression(node: MemberExpression): FormulaEvaluator {
  const evaluateObject = compileEvaluator(node.object);

  return (context) => readProperty(evaluateObject(context), node.property);
}

function compileIndexedRead(
  object: ASTNode,
  evaluateIndex: FormulaEvaluator,
): FormulaEvaluator {
  const evaluateObject = compileEvaluator(object);

  return (context) =>
    readIndex(evaluateObject(context), evaluateIndex(context));
}

// `objVal` is observable: V8 puts it into "objVal.flat is not a function" for an
// array whose own `flat` is not a function.
function compileWildcardExpression(node: WildcardExpression): FormulaEvaluator {
  const evaluateObject = compileEvaluator(node.object);

  return (context) => {
    const objVal = evaluateObject(context);
    if (
      Array.isArray(objVal) &&
      objVal.length > 0 &&
      Array.isArray(objVal[0])
    ) {
      return (objVal as unknown[]).flat();
    }
    return objVal;
  };
}

import type { FormulaFeature } from '../../types';
import type { ASTNode, CallExpression } from './types';

const ARRAY_FUNCTIONS = new Set([
  'sum',
  'avg',
  'count',
  'first',
  'last',
  'join',
  'includes',
]);

export function collectFeatures(ast: ASTNode): FormulaFeature[] {
  const features = new Set<FormulaFeature>();

  const visit = (node: ASTNode): void => {
    switch (node.type) {
      case 'BracketedIdentifier':
        features.add('bracket_notation');
        break;
      case 'RootPath':
        features.add('root_path');
        break;
      case 'RelativePath':
        features.add('relative_path');
        break;
      case 'ContextToken':
        features.add('context_token');
        break;
      case 'UnaryOp':
        visit(node.argument);
        break;
      case 'BinaryOp':
        visit(node.left);
        visit(node.right);
        break;
      case 'TernaryOp':
        visit(node.condition);
        visit(node.consequent);
        visit(node.alternate);
        break;
      case 'CallExpression':
        node.arguments.forEach(visit);
        if (isArrayFunctionCall(node)) {
          features.add('array_function');
        }
        break;
      case 'MemberExpression':
        visit(node.object);
        features.add('nested_path');
        break;
      case 'BracketedMemberExpression':
        visit(node.object);
        features.add('bracket_notation');
        break;
      case 'IndexExpression':
        visit(node.object);
        visit(node.index);
        features.add('array_index');
        break;
      case 'WildcardExpression':
        visit(node.object);
        features.add('array_wildcard');
        break;
      case 'DictionaryValuesExpression':
        visit(node.object);
        break;
    }
  };

  visit(ast);
  return [...features];
}

function isArrayFunctionCall({ callee }: CallExpression): boolean {
  return (
    callee.type === 'Identifier' &&
    ARRAY_FUNCTIONS.has(callee.name.toLowerCase())
  );
}

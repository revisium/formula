import type { ASTNode } from './types';

/** Source text of the nodes that hold a quoted name, as the parser saw it. */
export type QuotedNameSources = ReadonlyMap<ASTNode, string>;

export function collectDependencies(
  ast: ASTNode,
  sources: QuotedNameSources,
): string[] {
  const dependenciesOf = (node: ASTNode): string[] => {
    switch (node.type) {
      case 'NumberLiteral':
      case 'StringLiteral':
      case 'BooleanLiteral':
      case 'NullLiteral':
      case 'ContextToken':
        return [];
      case 'Identifier':
        return [node.name];
      case 'BracketedIdentifier':
        return [sources.get(node) ?? `["${node.name}"]`];
      case 'RootPath':
      case 'RelativePath':
        return [node.path];
      case 'UnaryOp':
        return dependenciesOf(node.argument);
      case 'BinaryOp':
        return [...dependenciesOf(node.left), ...dependenciesOf(node.right)];
      case 'TernaryOp':
        return [
          ...dependenciesOf(node.condition),
          ...dependenciesOf(node.consequent),
          ...dependenciesOf(node.alternate),
        ];
      case 'CallExpression': {
        const args = node.arguments.flatMap(dependenciesOf);
        return node.callee.type === 'Identifier'
          ? args
          : [...dependenciesOf(node.callee), ...args];
      }
      case 'MemberExpression':
        return extendPath(dependenciesOf(node.object), `.${node.property}`);
      case 'BracketedMemberExpression': {
        const quote = sources.get(node)?.includes('"') === false ? "'" : '"';
        const step = `[${quote}${node.property}${quote}]`;
        return extendPath(dependenciesOf(node.object), step);
      }
      case 'WildcardExpression':
        return extendPath(dependenciesOf(node.object), '[*]');
      case 'DictionaryValuesExpression':
        return extendPath(dependenciesOf(node.object), '{*}');
      case 'IndexExpression': {
        const object = dependenciesOf(node.object);
        const index = getNumericIndex(node.index);
        return index === null
          ? [...object, ...dependenciesOf(node.index)]
          : extendPath(object, `[${index}]`);
      }
    }
  };

  return [...new Set(dependenciesOf(ast))];
}

export function getNumericIndex(node: ASTNode): number | null {
  if (node.type === 'NumberLiteral') {
    return node.value;
  }
  if (
    node.type === 'UnaryOp' &&
    node.op === '-' &&
    node.argument.type === 'NumberLiteral'
  ) {
    return -node.argument.value;
  }
  return null;
}

function extendPath(dependencies: string[], step: string): string[] {
  const [path] = dependencies;
  if (path === undefined || dependencies.length > 1) {
    return dependencies;
  }
  return [path + step];
}

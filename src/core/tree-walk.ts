import type { ASTNode } from '../syntax';

export function childrenOf(node: ASTNode): readonly ASTNode[] {
  switch (node.type) {
    case 'BinaryOp':
      return [node.left, node.right];
    case 'UnaryOp':
      return [node.argument];
    case 'TernaryOp':
      return [node.condition, node.consequent, node.alternate];
    case 'CallExpression':
      return [node.callee, ...node.arguments];
    case 'IndexExpression':
      return [node.object, node.index];
    case 'MemberExpression':
    case 'BracketedMemberExpression':
    case 'WildcardExpression':
    case 'DictionaryValuesExpression':
      return [node.object];
    default:
      return [];
  }
}

/** Every node after all of its children, found without recursion: a chain may be long. */
export function childrenFirst(root: ASTNode): ASTNode[] {
  const nodes = [root];
  for (const node of nodes) {
    nodes.push(...childrenOf(node));
  }
  return nodes.reverse();
}

/** The same node with other children. */
export function withChildren(
  node: ASTNode,
  other: (child: ASTNode) => ASTNode,
): ASTNode {
  switch (node.type) {
    case 'BinaryOp':
      return { ...node, left: other(node.left), right: other(node.right) };
    case 'UnaryOp':
      return { ...node, argument: other(node.argument) };
    case 'TernaryOp':
      return {
        ...node,
        condition: other(node.condition),
        consequent: other(node.consequent),
        alternate: other(node.alternate),
      };
    case 'CallExpression':
      return {
        ...node,
        callee: other(node.callee),
        arguments: node.arguments.map(other),
      };
    case 'IndexExpression':
      return { ...node, object: other(node.object), index: other(node.index) };
    case 'MemberExpression':
    case 'BracketedMemberExpression':
    case 'WildcardExpression':
    case 'DictionaryValuesExpression':
      return { ...node, object: other(node.object) };
    default:
      return node;
  }
}

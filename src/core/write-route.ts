import { isPlainName, type ASTNode } from '../syntax';
import { contextToken } from './places';
import {
  levelEnd,
  listPosition,
  unreachable,
  type ContextPlace,
  type Route,
  type RouteStep,
} from './route';
import type { Place } from './types';

/**
 * Writes the path of a route for a formula at the end of `container`. It starts from where the
 * formula started before when that still leads there, or else from the nearest object above.
 */
export function writeRoute(
  route: Route,
  container: Route,
  { place, movedOf }: { place: Place; movedOf: (node: ASTNode) => ASTNode },
): ASTNode {
  const [start, taken] = writeStart(route, container, place);
  return route
    .slice(taken)
    .reduce(
      (object, each) => chosen(each, writeStep(object, each, movedOf)),
      start,
    );
}

/** The first node, and how many steps it takes. */
function writeStart(
  route: Route,
  container: Route,
  place: Place,
): [node: ASTNode, taken: number] {
  if (place.origin === 'context') {
    const position = route.findIndex(({ token }) => token);
    if (sharedSteps(route, container) < position) {
      throw unreachable();
    }
    return [writeToken(container, route[position], place), position + 1];
  }
  if (place.origin === 'root') {
    return [{ type: 'RootPath', name: nameOf(route[0]) }, 1];
  }
  const before = place.origin === 'parent' ? place.levels : 0;
  const levels = nearestLevel(route, container, before);
  const end = levelEnd(container, levels) as number;
  const first = route[end];
  const name = nameOf(first);
  if (levels > 0) {
    return [{ type: 'RelativePath', levels, name }, end + 1];
  }
  const type = isBracketed(first, name) ? 'BracketedIdentifier' : 'Identifier';
  return [{ type, name }, end + 1];
}

function nearestLevel(
  route: Route,
  container: Route,
  preferred: number,
): number {
  const shared = Math.min(sharedSteps(route, container), route.length - 1);
  const leadsThere = (levels: number) => {
    const end = levelEnd(container, levels);
    return (
      end !== undefined && end <= shared && route.slice(end).every(isWritten)
    );
  };
  if (leadsThere(preferred)) {
    return preferred;
  }
  let levels = 0;
  while (!leadsThere(levels)) {
    if (levelEnd(container, levels) === undefined) {
      throw unreachable();
    }
    levels++;
  }
  return levels;
}

function isWritten({ step, node, enclosing }: RouteStep): boolean {
  return (
    step.kind === 'field' || (node !== undefined && enclosing === undefined)
  );
}

/** How far a route goes the way of the formula itself, into the same items. */
function sharedSteps(route: Route, container: Route): number {
  const parting = container.findIndex(
    (own, index) => !isSameStep(route[index], own),
  );
  return parting < 0 ? container.length : parting;
}

function isSameStep(taken: RouteStep | undefined, own: RouteStep): boolean {
  if (!taken) {
    return false;
  }
  if (taken.step.kind === 'field') {
    return own.step.kind === 'field' && own.step.name === taken.step.name;
  }
  const isAnyItem = !taken.node && taken.enclosing === undefined;
  const isOwnItem =
    taken.enclosing !== undefined && taken.enclosing === own.enclosing;
  return own.step.kind === taken.step.kind && (isAnyItem || isOwnItem);
}

/** The token about the same list around the formula as before, however deep it is now. */
function writeToken(
  container: Route,
  item: RouteStep | undefined,
  { token, level }: ContextPlace,
): ASTNode {
  const isSameList = (depth: number | 'root') => {
    const position = listPosition(container, depth);
    return (
      position !== undefined &&
      container[position]?.enclosing === item?.enclosing
    );
  };
  if (level === 'root' && isSameList(level)) {
    return contextToken(token, level);
  }
  let parents = 0;
  while (!isSameList(parents)) {
    if (listPosition(container, parents) === undefined) {
      throw unreachable();
    }
    parents++;
  }
  return contextToken(token, parents);
}

function writeStep(
  object: ASTNode,
  routeStep: RouteStep,
  movedOf: (node: ASTNode) => ASTNode,
): ASTNode {
  const { step, node } = routeStep;
  if (step.kind === 'field') {
    const { name } = step;
    return isBracketed(routeStep, name)
      ? { type: 'BracketedMemberExpression', object, property: name }
      : { type: 'MemberExpression', object, property: name };
  }
  if (!node || !isWritten(routeStep)) {
    throw unreachable();
  }
  switch (node.type) {
    case 'IndexExpression':
      return { type: 'IndexExpression', object, index: movedOf(node.index) };
    case 'CallExpression':
      return { ...node, arguments: [object] };
    case 'DictionaryValuesExpression':
      return { type: 'DictionaryValuesExpression', object };
    default:
      return { type: 'WildcardExpression', object };
  }
}

function chosen({ choice }: RouteStep, value: ASTNode): ASTNode {
  return choice?.type === 'CallExpression'
    ? { ...choice, arguments: [value] }
    : value;
}

function isBracketed(step: RouteStep | undefined, name: string): boolean {
  return (
    step?.node?.type === 'BracketedIdentifier' ||
    step?.node?.type === 'BracketedMemberExpression' ||
    !isPlainName(name)
  );
}

function nameOf(routeStep: RouteStep | undefined): string {
  if (routeStep?.step.kind !== 'field') {
    throw unreachable();
  }
  return routeStep.step.name;
}

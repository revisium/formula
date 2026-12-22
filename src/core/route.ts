import type { ASTNode } from '../syntax';
import { Failure } from './failure';
import { isAt, ITEMS, levelEndsOf, type PathStep } from './path';
import type { WrittenRead } from './reads';
import type { ContextTokenName, Place } from './types';

/**
 * One step from the root down to what is read. A step into a list tells which item it takes: the
 * one written in the formula, or the one around the formula, or, with neither, any.
 */
export interface RouteStep {
  /** The place in the schema: an index is `[*]` here. */
  readonly step: PathStep;
  /** The part of the formula that makes the step. */
  readonly node?: ASTNode;
  /** Which of the lists around the formula it goes into, from the outermost. */
  readonly enclosing?: number;
  /** Set for what a token reads there: the item before or after, or a position. */
  readonly token?: ContextTokenName;
  /** The call of `first` or `last` that takes one of the values up to this step. */
  readonly choice?: ASTNode;
}

export type Route = readonly RouteStep[];

export interface PlaceMove {
  readonly from: readonly PathStep[];
  readonly to: readonly PathStep[];
}

export type ContextPlace = Extract<Place, { origin: 'context' }>;

export function unreachable(): Failure {
  return new Failure(
    'unreachable',
    'The field cannot be read in the same way at its new place',
  );
}

/** The route to the field of a formula, through the lists around it. */
export function routeOfField(steps: readonly PathStep[]): Route {
  let lists = 0;
  return steps.map((step) =>
    step.kind === 'field' ? { step } : { step, enclosing: lists++ },
  );
}

/** `undefined` for a read that leads nowhere from the object of the formula. */
export function routeOfRead(
  { place, node, steps, choices }: WrittenRead,
  container: Route,
): Route | undefined {
  const start = startOf(place, container);
  if (!start) {
    return undefined;
  }
  const first: Route =
    place.origin === 'context'
      ? []
      : [{ step: { kind: 'field', name: place.name }, node }];
  const inside = [...start, ...first].length;
  const callAfter = new Map(
    choices.map(({ call, after }) => [inside + after - 1, call]),
  );
  const written = steps.map(({ step, node: link }) => ({
    step: step.kind === 'index' ? ITEMS : step,
    node: link,
  }));
  return [...start, ...first, ...written].map((each, index) => {
    const choice = callAfter.get(index);
    return choice ? { ...each, choice } : each;
  });
}

function startOf(place: Place, container: Route): Route | undefined {
  switch (place.origin) {
    case 'root':
      return [];
    case 'current':
      return container;
    case 'parent': {
      const end = levelEnd(container, place.levels);
      return end === undefined ? undefined : container.slice(0, end);
    }
    case 'context':
      return routeOfToken(place, container);
  }
}

function routeOfToken(
  { token, level }: ContextPlace,
  container: Route,
): Route | undefined {
  const position = listPosition(container, level);
  if (position === undefined) {
    return undefined;
  }
  const item = { ...(container[position] as RouteStep), token };
  return [...container.slice(0, position), item];
}

/** Where the object so many levels above the last one ends. */
export function levelEnd(route: Route, levels: number): number | undefined {
  return levelEndsOf(route.map(({ step }) => step)).at(-1 - levels);
}

/** Where a route goes into the list that a token such as `#parent.index` is about. */
export function listPosition(
  route: Route,
  level: number | 'root',
): number | undefined {
  const lists = route.flatMap(({ step }, index) =>
    step.kind === 'items' ? [index] : [],
  );
  return lists.at(level === 'root' ? 0 : -1 - level);
}

/** The longest `from` decides: a field moved out of a moved object goes its own way. */
export function moveRoute(route: Route, moves: readonly PlaceMove[]): Route {
  const [move] = moves
    .filter(({ from }) => isWithin(route, from))
    .sort((a, b) => b.from.length - a.from.length);
  if (!move) {
    return route;
  }
  const { from, to } = move;
  const head = route.slice(0, from.length);
  return [...moveHead(head, from, to), ...route.slice(from.length)];
}

function isWithin(route: Route, place: readonly PathStep[]): boolean {
  return (
    place.length <= route.length &&
    place.every((pattern, index) =>
      isAt((route[index] as RouteStep).step, pattern),
    )
  );
}

/** Items are taken from the same lists as before, matched from the outermost. */
function moveHead(
  head: Route,
  from: readonly PathStep[],
  to: readonly PathStep[],
): Route {
  const isAligned =
    from.length === to.length &&
    from.every(({ kind }, index) => kind === to[index]?.kind);
  const passed = head.flatMap((each, index) => {
    if (from[index]?.kind === 'field') {
      return [];
    }
    return [isAligned ? each : choosingAtOnce(each, head.slice(index + 1))];
  });
  const kept = to.filter(({ kind }) => kind !== 'field').length;
  if (!passed.slice(kept).every(canBeLeft)) {
    throw unreachable();
  }
  const collections = passed.values();
  return to.map((step, index) => {
    if (step.kind !== 'field') {
      return sameItem(collections.next().value, step);
    }
    const choice = isAligned ? head[index]?.choice : undefined;
    return choice ? { step, choice } : { step };
  });
}

/** `first(list[*].a).b` reads what `first(list[*]).a.b` reads. */
function choosingAtOnce(collection: RouteStep, later: Route): RouteStep {
  const next = later.findIndex(({ step }) => step.kind !== 'field');
  const fields = next < 0 ? later : later.slice(0, next);
  const choice = fields.find((each) => each.choice)?.choice;
  return choice ? { ...collection, choice } : collection;
}

function sameItem(taken: RouteStep | undefined, step: PathStep): RouteStep {
  if (taken && !isAt(taken.step, step)) {
    throw unreachable();
  }
  return taken ?? { step };
}

/** Outside of a list there is one value to read instead of the one of an item. */
function canBeLeft({ node, enclosing, token }: RouteStep): boolean {
  return enclosing === undefined
    ? node?.type === 'IndexExpression' || node?.type === 'CallExpression'
    : token === undefined;
}

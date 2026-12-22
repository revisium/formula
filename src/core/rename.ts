import {
  Failure,
  failureOf,
  invalidInput,
  originText,
  partsOf,
  pathText,
  stepText,
  type Node,
  type Origin,
  type Path,
  type PathStep,
  type Span,
} from '../syntax';
import { isPlainObject } from './data';
import { placeOf } from './dependencies';
import { parsePath, Surroundings, type Steps } from './surroundings';

/** A place of the schema, such as `items[*].price`, and the place it is at now. */
export interface FieldMove {
  readonly from: string;
  readonly to: string;
}

export interface SchemaChange {
  /** The field the formula belongs to, where it was before the change. */
  readonly field: string;
  /** All at once: every `from` is a place before the change, every `to` one after it. */
  readonly moves: readonly FieldMove[];
}

/** One step from the row down to what is read, or down to the formula. */
interface RouteStep {
  readonly step: PathStep;
  /** Written in brackets in the formula. */
  readonly written?: string;
  /** Which of the lists and dictionaries around the formula it goes into. */
  readonly around?: number;
}

type Route = readonly RouteStep[];

interface Move {
  readonly from: Steps;
  readonly to: Steps;
}

/** Rewrites the reads of moved places in the text of a formula, and nothing else in it. */
export class Renaming {
  readonly failures: Failure[] = [];
  private readonly moves: readonly Move[];
  private readonly before: Surroundings;
  private readonly after: Surroundings;
  private readonly container: Route;

  constructor(
    private readonly source: string,
    change: unknown,
  ) {
    if (!isPlainObject(change) || !Array.isArray(change['moves'])) {
      throw invalidInput(
        'The change must look like `{ field, moves: [{ from, to }] }`',
      );
    }
    this.moves = change['moves'].map((move: unknown) => {
      const { from, to } = isPlainObject(move) ? move : {};
      return { from: placeOf(parsePath(from)), to: placeOf(parsePath(to)) };
    });
    const field = placeOf(parsePath(change['field']));
    const moved = this.moved(routeAround(field));
    this.before = new Surroundings(pathText(field));
    this.after = new Surroundings(pathText(moved.map(({ step }) => step)));
    this.container = moved;
  }

  rewrite(root: Node): string {
    const { length } = this.source;
    return this.textOf(0, length, [root]);
  }

  /** The source between two offsets, the paths inside of it rewritten. */
  private textOf(start: number, end: number, nodes: readonly Node[]): string {
    const paths = nodes.flatMap(outerPathsIn);
    return this.replaced(
      { start, end },
      paths.map((path) => ({ ...path, text: this.pathText(path) })),
    );
  }

  private replaced(
    { start, end }: Span,
    changes: readonly (Span & { readonly text: string })[],
  ): string {
    let text = '';
    let at = start;
    for (const change of changes) {
      text += this.source.slice(at, change.start) + change.text;
      at = change.end;
    }
    return text + this.source.slice(at, end);
  }

  private pathText(path: Path): string {
    try {
      return this.movedPath(path);
    } catch (thrown) {
      const failure = failureOf(thrown);
      failure.locate(path);
      this.failures.push(failure);
      return '';
    }
  }

  /** A path that leads to the same place keeps the way it is written. */
  private movedPath(path: Path): string {
    const { origin, steps } = path;
    const written = steps.map((step): RouteStep => {
      const { start, end, inside } = step;
      return step.kind === 'field'
        ? { step }
        : { step, written: this.textOf(start, end, inside ? [inside] : []) };
    });
    const asWritten = textOfSteps(written);
    const start = this.startOf(origin);
    if (start) {
      const route = this.moved([...start, ...written]);
      const [newOrigin, taken] = this.startIn(route, origin);
      const text = originText(newOrigin) + textOfSteps(route.slice(taken));
      if (text !== originText(origin) + asWritten) {
        return text.replace(/^\./, '');
      }
    }
    const brackets = steps.flatMap((step, index) => {
      const text = written[index]?.written;
      return step.kind === 'entry' && text ? [{ ...step, text }] : [];
    });
    return this.replaced(path, brackets);
  }

  private startOf(origin: Origin): Route | undefined {
    if (origin.kind === 'position') {
      const enclosing = this.before.enclosing(origin);
      return enclosing && routeAround([...enclosing.container, enclosing.step]);
    }
    const path = this.before.pathTo(origin);
    return path && routeAround(path);
  }

  /** The longest `from` decides: a field moved out of a moved object goes its own way. */
  private moved(route: Route): Route {
    const [move] = this.moves
      .filter(({ from }) => isWithin(route, from))
      .sort((one, other) => other.from.length - one.from.length);
    if (!move) {
      return route;
    }
    const { from, to } = move;
    const brackets = route
      .slice(0, from.length)
      .filter(({ step }) => step.kind !== 'field')
      .values();
    const head = to.map(
      (step): RouteStep =>
        step.kind === 'field' ? { step } : (brackets.next().value ?? { step }),
    );
    if (
      [...brackets].some(({ step, written }) => step.kind === 'each' && written)
    ) {
      throw new Failure('unreachable');
    }
    return [...head, ...route.slice(from.length)];
  }

  /** The place to start from now, and how many steps lead to it. */
  private startIn(route: Route, origin: Origin): [Origin, taken: number] {
    if ('outer' in origin) {
      return this.wordIn(route, origin);
    }
    const shared = this.sharedSteps(route);
    const isWritten = (steps: Route) =>
      steps.every(({ step, written }) => step.kind === 'field' || written);
    if (origin.kind === 'row' && isWritten(route)) {
      return [origin, 0];
    }
    const { objects } = this.after;
    const preferred = origin.kind === 'parent' ? origin.levels : 0;
    for (const levels of [preferred, ...objects.keys()]) {
      const end = objects.at(-1 - levels) ?? Infinity;
      const isNamed = levels > 0 || route[end]?.step.kind === 'field';
      if (end <= shared && isNamed && isWritten(route.slice(end))) {
        return [levels > 0 ? { kind: 'parent', levels } : { kind: 'own' }, end];
      }
    }
    throw new Failure('unreachable');
  }

  /** The word about the same list around the formula as before, however deep it is now. */
  private wordIn(
    route: Route,
    origin: Extract<Origin, { outer: number }>,
  ): [Origin, taken: number] {
    const list = this.before.containers.length - 1 - origin.outer;
    const index = route.findIndex(({ around }) => around === list);
    const { containers } = this.after;
    const isAround =
      this.container[index]?.around === list &&
      this.sharedSteps(route) >= index;
    if (index < 0 || !isAround) {
      throw new Failure('unreachable');
    }
    const outer = containers.length - 1 - containers.indexOf(index);
    return [{ ...origin, outer }, index + 1];
  }

  /** How far a route goes the way of the formula itself, into the same items. */
  private sharedSteps(route: Route): number {
    const parting = this.container.findIndex((own, index) => {
      const taken = route[index];
      return !taken || !isSameStep(taken, own);
    });
    return parting < 0 ? this.container.length : parting;
  }
}

function isSameStep(taken: RouteStep, own: RouteStep): boolean {
  if (taken.step.kind === 'field' || own.step.kind === 'field') {
    return isAt(taken, own.step);
  }
  const isOwnItem = taken.around === undefined || taken.around === own.around;
  return !taken.written && isOwnItem;
}

/** The first list or dictionary around the formula is the outermost. */
function routeAround(steps: Steps): Route {
  let around = 0;
  return steps.map((step) =>
    step.kind === 'field' ? { step } : { step, around: around++ },
  );
}

function isWithin(route: Route, place: Steps): boolean {
  return (
    place.length <= route.length &&
    place.every((step, index) => isAt(route[index] as RouteStep, step))
  );
}

function isAt({ step }: RouteStep, place: PathStep): boolean {
  return step.kind === 'field' && place.kind === 'field'
    ? step.name === place.name
    : (step.kind === 'field') === (place.kind === 'field');
}

function textOfSteps(route: Route): string {
  return route
    .map(({ step, written }) => {
      if (step.kind !== 'field' && written === undefined) {
        throw new Failure('unreachable');
      }
      return step.kind === 'field' ? stepText(step) : written;
    })
    .join('');
}

function outerPathsIn(node: Node): Path[] {
  return node.type === 'Path' ? [node] : partsOf(node).flatMap(outerPathsIn);
}

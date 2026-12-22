import { SLOW_OPERATION, type Budget } from '../base/budget';
import { Failure, failureOf, invalidInput, type Span } from '../base/failure';
import { limitFailure, type FormulaLimits } from '../base/limits';
import { isPlainObject } from '../base/plain-data';
import {
  partsOf,
  withPaths,
  type Node,
  type Origin,
  type Path,
  type PathStep,
  type WrittenStep,
} from '../syntax/ast';
import { parseFormula } from '../syntax/parser';
import { originText, pathText, printNode, stepText } from '../syntax/print';
import { spliced, type Replacement } from '../syntax/splice';
import { placeOf } from './reads';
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
  readonly step: PathStep | WrittenStep;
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

/** A path where it leads now, as it is read and as it is written. */
interface MovedPath {
  readonly path: Path;
  readonly text: string;
}

/** The moves by the steps of their `from`, so that a route meets only those on its way. */
class MoveIndex {
  private readonly next = new Map<string, MoveIndex>();
  private move: Move | undefined;

  add(move: Move): void {
    const last = move.from.reduce<MoveIndex>(
      (index, step) => index.enter(keyOf(step)),
      this,
    );
    last.move ??= move;
  }

  /** The longest `from` decides: a field moved out of a moved object goes its own way. */
  longestFor(route: Route): Move | undefined {
    let index = this.next.get(keyOf(route[0]?.step));
    let found = index?.move;
    for (let at = 1; index && at < route.length; at++) {
      index = index.next.get(keyOf(route[at]?.step));
      found = index?.move ?? found;
    }
    return found;
  }

  private enter(key: string): MoveIndex {
    const index = this.next.get(key) ?? new MoveIndex();
    this.next.set(key, index);
    return index;
  }
}

function keyOf(step: PathStep | undefined): string {
  return step?.kind === 'field' ? `.${step.name}` : '[*]';
}

/** Rewrites the reads of moved places in the text of a formula, and nothing else in it. */
export class Renaming {
  readonly failures: Failure[] = [];
  private readonly moves = new MoveIndex();
  private readonly known = new Map<Path, MovedPath>();
  private readonly before: Surroundings;
  private readonly after: Surroundings;
  private readonly container: Route;

  constructor(
    private readonly source: string,
    change: unknown,
    private readonly budget: Budget,
  ) {
    const { field, moves } = isPlainObject(change) ? change : {};
    if (!Array.isArray(moves)) {
      throw invalidInput(
        'The change must look like `{ field, moves: [{ from, to }] }`',
      );
    }
    this.addMoves(moves);
    const { limits } = budget;
    const place = this.placeAt(field);
    const moved = this.moved(routeAround(place));
    this.before = new Surroundings(pathText(place), limits);
    this.after = new Surroundings(
      pathText(moved.map(({ step }) => step)),
      limits,
    );
    this.container = moved;
  }

  private addMoves(moves: readonly unknown[]): void {
    const { limits } = this.budget;
    if (moves.length > limits.moves) {
      throw limitFailure('moves', limits);
    }
    for (const move of moves) {
      const { from, to } = isPlainObject(move) ? move : {};
      this.moves.add({ from: this.placeAt(from), to: this.placeAt(to) });
    }
  }

  private placeAt(text: unknown): Steps {
    const { length } = typeof text === 'string' ? text : '';
    this.budget.spend(SLOW_OPERATION + length);
    return placeOf(parsePath(text, this.budget.limits));
  }

  rewrite(root: Node): string {
    const { length } = this.source;
    return this.textOf(0, length, root);
  }

  /** The formula that the rewritten text has to be. */
  meant(root: Node): Node {
    return withPaths(root, (path) => this.pathNow(path).path);
  }

  /** The source between two offsets, the paths inside of it rewritten. */
  private textOf(start: number, end: number, node: Node): string {
    return this.replaced({ start, end }, this.changesIn(node));
  }

  /** One at a time: a text that is too long is given up before the rest is built. */
  private *changesIn(node: Node): Iterable<Replacement> {
    for (const path of outerPathsIn(node)) {
      const { start, end } = path;
      yield { start, end, text: this.pathNow(path).text };
    }
  }

  private replaced(span: Span, changes: Iterable<Replacement>): string {
    return spliced(this.source, span, changes, this.budget.limits);
  }

  private pathNow(path: Path): MovedPath {
    let now = this.known.get(path);
    if (!now) {
      now = this.movedOrNoted(path);
      this.known.set(path, now);
    }
    return now;
  }

  private movedOrNoted(path: Path): MovedPath {
    const depth = this.before.field.length + path.steps.length;
    this.budget.spend(SLOW_OPERATION + depth);
    try {
      return this.movedPath(path);
    } catch (thrown) {
      const failure = failureOf(thrown);
      if (failure.isFatal) {
        throw failure;
      }
      failure.locate(path);
      this.failures.push(failure);
      return { path, text: '' };
    }
  }

  private writtenStep(step: WrittenStep): RouteStep {
    const { start, end, inside } = step;
    if (step.kind === 'field') {
      return { step };
    }
    if (!inside) {
      return { step, written: this.source.slice(start, end) };
    }
    return {
      step: { ...step, inside: this.meant(inside) },
      written: this.textOf(start, end, inside),
    };
  }

  /** A path that leads to the same place keeps the way it is written. */
  private movedPath(path: Path): MovedPath {
    const { origin, steps } = path;
    const written = steps.map((step) => this.writtenStep(step));
    const asWritten = textOfSteps(written);
    const start = this.startOf(origin);
    if (start) {
      const route = this.moved([...start, ...written]);
      const [newOrigin, taken] = this.startIn(route, origin);
      const rest = route.slice(taken);
      const text = originText(newOrigin) + textOfSteps(rest);
      if (text !== originText(origin) + asWritten) {
        return {
          path: pathOf(newOrigin, rest),
          text: text.replace(/^\./, ''),
        };
      }
    }
    const brackets = steps.flatMap((step, index) => {
      const text = written[index]?.written;
      return step.kind === 'entry' && text ? [{ ...step, text }] : [];
    });
    return {
      path: pathOf(origin, written),
      text: this.replaced(path, brackets),
    };
  }

  private startOf(origin: Origin): Route | undefined {
    if (origin.kind === 'position') {
      const enclosing = this.before.enclosing(origin);
      return enclosing && routeAround([...enclosing.container, enclosing.step]);
    }
    const path = this.before.pathTo(origin);
    return path && routeAround(path);
  }

  private moved(route: Route): Route {
    const move = this.moves.longestFor(route);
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
  return !taken.written;
}

/** The first list or dictionary around the formula is the outermost. */
function routeAround(steps: Steps): Route {
  let around = 0;
  return steps.map((step) =>
    step.kind === 'field' ? { step } : { step, around: around++ },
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

/** Only what is read of it matters, not where it is written. */
function pathOf(origin: Origin, route: Route): Path {
  const nowhere = { start: 0, end: 0 };
  const steps = route.map(({ step }) => ({ ...nowhere, ...step }));
  return { type: 'Path', origin, steps, ...nowhere };
}

/** Reads the text and makes sure that it is the formula meant, not one that looks like it. */
export function parseAs(
  meant: Node,
  source: string,
  limits: FormulaLimits,
): Node {
  const root = parseAgain(source, limits);
  if (printNode(root) !== printNode(meant)) {
    throw new Failure('unreachable', 'The formula cannot take the new names');
  }
  return root;
}

function parseAgain(source: string, limits: FormulaLimits): Node {
  try {
    return parseFormula(source, limits);
  } catch (thrown) {
    const failure = failureOf(thrown);
    failure.forgetPlace();
    throw failure;
  }
}

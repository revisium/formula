import { SLOW_OPERATION, type Budget } from '../base/budget';
import { Failure, failureOf, invalidInput, type Span } from '../base/failure';
import { limitFailure, type FormulaLimits } from '../base/limits';
import { isPlainObject } from '../base/plain-data';
import {
  pathsIn,
  withPaths,
  type Node,
  type Origin,
  type Path,
  type PathStep,
  type WrittenStep,
} from '../syntax/ast';
import { parseFormula } from '../syntax/parser';
import { originText, printNode, stepText } from '../syntax/print';
import { spliced, type Replacement } from '../syntax/splice';
import { placeOf } from './reads';
import {
  parsePath,
  parsePlace,
  Surroundings,
  withinLimit,
  type Steps,
} from './surroundings';

/**
 * A place of the schema, such as `items[*].price`, and the place it is at now. In the rows that link
 * here it is `@referrers(orders.customer)[*].amount`; the list alone moves the table and the link.
 */
export interface FieldMove {
  readonly from: string;
  readonly to: string;
}

export interface SchemaChange {
  /**
   * The field the formula belongs to, where it was before the change. It may be left out when every
   * move is of the rows that link here.
   */
  readonly field?: string;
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

interface Place {
  readonly origin: Origin;
  readonly steps: Steps;
}

interface Move {
  readonly from: Place;
  readonly to: Place;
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
    const last = move.from.steps.reduce<MoveIndex>(
      (index, step) => index.enter(keyOf(step)),
      this,
    );
    last.move ??= move;
  }

  /** The longest `from` decides: a field moved out of a moved object goes its own way. */
  longestFor(route: Route, at = 0): Move | undefined {
    const taken = route[at];
    const inside = taken && this.next.get(keyOf(taken.step));
    return inside?.longestFor(route, at + 1) ?? this.move;
  }

  private enter(key: string): MoveIndex {
    const index = this.next.get(key) ?? new MoveIndex();
    this.next.set(key, index);
    return index;
  }
}

type Referrers = Extract<Origin, { kind: 'referrers' }>;

const OWN = { kind: 'own' } as const;

function keyOf(step: PathStep): string {
  return step.kind === 'field' ? `.${step.name}` : '[*]';
}

/** Rewrites the reads of moved places in the text of a formula, and nothing else in it. */
export class Renaming {
  readonly failures: Failure[] = [];
  /** By the text of the origin: the row, and each list of the rows that link here. */
  private readonly moves = new Map<string, MoveIndex>();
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
    this.spendOnText(field);
    const place = placeOf(this.stepsTo(field));
    this.container = this.moved(routeAround(place));
    const placeNow = this.container.map(({ step }) => step);
    this.before = new Surroundings(place);
    this.after = new Surroundings(withinLimit(placeNow, budget.limits));
  }

  private stepsTo(field: unknown): Steps {
    if (field !== undefined) {
      return parsePath(field, this.budget.limits);
    }
    const movesInRow = this.moves.has(originText(OWN));
    if (movesInRow) {
      throw invalidInput(
        'To move fields of the row itself, the change must tell the `field` of the formula',
      );
    }
    return [];
  }

  private addMoves(moves: readonly unknown[]): void {
    const { limits } = this.budget;
    if (moves.length > limits.moves) {
      throw limitFailure('moves', limits);
    }
    for (const move of moves) {
      const { from, to } = isPlainObject(move) ? move : {};
      this.addMove({ from: this.placeAt(from), to: this.placeAt(to) });
    }
  }

  private addMove(move: Move): void {
    const { from, to } = move;
    const isSorted = 'sort' in from.origin || 'sort' in to.origin;
    if (from.origin.kind !== to.origin.kind || isSorted) {
      throw invalidInput(
        'A move must stay in the row, or in the rows that link here, without an order',
      );
    }
    const text = originText(from.origin);
    const index = this.moves.get(text) ?? new MoveIndex();
    this.moves.set(text, index);
    index.add(move);
  }

  private placeAt(text: unknown): Place {
    this.spendOnText(text);
    const { origin, steps } = parsePlace(text, this.budget.limits);
    return { origin, steps: placeOf(steps) };
  }

  private spendOnText(text: unknown): void {
    const { length } = typeof text === 'string' ? text : '';
    this.budget.spend(SLOW_OPERATION + length);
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
    for (const path of pathsIn(node, false)) {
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
    const now =
      origin.kind === 'referrers'
        ? this.movedReferrers(origin, written)
        : this.movedInRow(origin, written);
    if (now) {
      const [newOrigin, rest] = now;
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

  private movedInRow(
    origin: Origin,
    written: Route,
  ): [Origin, Route] | undefined {
    const isFieldUnknown = this.before.field.length === 0;
    const start = isFieldUnknown ? undefined : this.startOf(origin);
    if (!start) {
      return undefined;
    }
    const route = this.moved([...start, ...written]);
    const [newOrigin, taken] = this.startIn(route, origin);
    return [newOrigin, route.slice(taken)];
  }

  private movedReferrers(origin: Referrers, written: Route): [Origin, Route] {
    const { sort, ...list } = origin;
    const [newList, route] = this.movedFrom(list, written);
    if (sort === undefined) {
      return [newList, route];
    }
    const [sorted, [, field, ...deeper]] = this.movedFrom(list, [
      { step: { kind: 'each' } },
      { step: { kind: 'field', name: sort } },
    ]);
    const isSortedByField =
      originText(sorted) === originText(newList) &&
      field?.step.kind === 'field' &&
      deeper.length === 0;
    if (!isSortedByField) {
      throw new Failure('unreachable');
    }
    return [{ ...newList, sort: field.step.name }, route];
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
    return this.movedFrom(OWN, route)[1];
  }

  private movedFrom<From extends Origin>(
    origin: From,
    route: Route,
  ): [From, Route] {
    const move = this.moves.get(originText(origin))?.longestFor(route);
    if (!move) {
      return [origin, route];
    }
    const from = move.from.steps;
    const to = move.to.steps;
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
    return [move.to.origin as From, [...head, ...route.slice(from.length)]];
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

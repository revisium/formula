import { frozen } from '../base/frozen';
import {
  asPlainStep,
  pathsIn,
  type Node,
  type Origin,
  type Path,
  type PathStep,
} from '../syntax/ast';
import { originText, pathText, stepText } from '../syntax/print';
import type { Crossing } from '../check/type-source';
import { oncePerOrigin, type Steps, type Surroundings } from './surroundings';

export interface Read {
  readonly origin: Origin;
  readonly steps: Steps;
  /**
   * From the row to what is read, `[*]` standing also for a computed index. Absent when
   * nothing is there, and for a position such as `@index`.
   */
  readonly path?: string;
  /** The place of it in the schema: the same path with `[*]` for every item. */
  readonly place?: string;
  /**
   * Only for a read of a checked formula that leaves the row: what is read in each row on the way,
   * in order.
   */
  readonly legs?: readonly Leg[];
  /** Where it is written. */
  readonly start: number;
  readonly end: number;
}

export interface Leg {
  /** The mark `outside` that leads to this row; absent for the row of the formula. */
  readonly via?: unknown;
  /** The place in the schema of that row, such as `lines[*].product`; empty for the row as such. */
  readonly place: string;
  /** The field that the rows that link here are sorted by, when the formula tells one. */
  readonly sortedBy?: string;
}

export type Crossings = ReadonlyMap<Path, readonly Crossing[]>;

/** Everything a formula reads, in the order of the text, for every time it is written. */
export function readsOf(
  root: Node,
  around: Surroundings,
  crossings: Crossings = new Map(),
): readonly Read[] {
  const startOf = oncePerOrigin((origin) => startIn(around, origin));
  return frozen(
    pathsIn(root, true).map((path) => {
      const start = startOf(path.origin);
      const crossed = crossings.get(path);
      return {
        ...readOf(path, start),
        ...(crossed && { legs: legsOf(path, start, crossed) }),
      };
    }),
  );
}

/** A mark of the host is given back as it is: only the legs themselves are frozen. */
function legsOf(
  { origin, steps }: Path,
  { place = '' }: Start,
  crossings: readonly Crossing[],
): Leg[] {
  const taken = placeOf(steps.map(asPlainStep));
  const stretch = (from: number, next: Crossing | undefined) =>
    taken.slice(from, next ? next.after : taken.length);
  const own = { place: textAfter(place, stretch(0, crossings[0])) };
  const sort = 'sort' in origin && { sortedBy: origin.sort };
  const beyond = crossings.map(({ type, after }, index) => {
    const from = type.kind === 'list' ? after + 1 : after;
    const inside = stretch(from, crossings[index + 1]);
    const order = after === 0 && sort;
    return { via: type.outside, place: pathText(inside), ...order };
  });
  const legs = origin.kind === 'referrers' ? beyond : [own, ...beyond];
  return legs.map((leg) => Object.freeze(leg));
}

/** Where each path first leaves the row, by where the path is written. */
export function exitsOf(
  crossings: Crossings,
): ReadonlyMap<number, (around: Surroundings) => string> {
  return new Map(
    [...crossings].map(([{ origin, steps, start }, [exit]]) => {
      const taken = steps.slice(0, exit?.after);
      const textFrom = (around: Surroundings) => {
        const from = around.pathTo(origin);
        return from ? pathText([...from, ...taken]) : originText(origin);
      };
      return [start, textFrom];
    }),
  );
}

type Start = Pick<Read, 'path' | 'place'>;

function startIn(around: Surroundings, origin: Origin): Start {
  const from = around.pathTo(origin);
  if (!from) {
    return {};
  }
  const last = from.at(-1);
  const isBeforeFirst = last?.kind === 'entry' && last.at === -1;
  return {
    ...(!isBeforeFirst && { path: pathText(from) }),
    place: pathText(placeOf(from)),
  };
}

function readOf({ origin, steps, start, end }: Path, from: Start): Read {
  const taken = steps.map(asPlainStep);
  const { path, place } = from;
  return {
    origin,
    steps: taken,
    ...(path !== undefined && { path: textAfter(path, taken) }),
    ...(place !== undefined && { place: textAfter(place, placeOf(taken)) }),
    start,
    end,
  };
}

function textAfter(start: string, steps: Steps): string {
  return start === '' ? pathText(steps) : start + steps.map(stepText).join('');
}

/** A place in the schema: `items[0]` and `items[*]` are the same one. */
export function placeOf(steps: Steps): PathStep[] {
  return steps.map((step) => (step.kind === 'entry' ? { kind: 'each' } : step));
}

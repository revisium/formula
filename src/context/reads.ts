import { frozen } from '../base/frozen';
import {
  asPlainStep,
  partsOf,
  type Node,
  type Origin,
  type Path,
  type PathStep,
} from '../syntax/ast';
import { pathText, stepText } from '../syntax/print';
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
  readonly field?: string;
  /** Where it is written. */
  readonly start: number;
  readonly end: number;
}

/** Everything a formula reads, in the order of the text, for every time it is written. */
export function readsOf(root: Node, around: Surroundings): readonly Read[] {
  const startOf = oncePerOrigin((origin) => startIn(around, origin));
  return frozen(
    pathsIn(root).map((path) => readOf(path, startOf(path.origin))),
  );
}

function pathsIn(node: Node): Path[] {
  const inside = partsOf(node).flatMap(pathsIn);
  return node.type === 'Path' ? [node, ...inside] : inside;
}

type Start = Pick<Read, 'path' | 'field'>;

function startIn(around: Surroundings, origin: Origin): Start {
  const from = around.pathTo(origin);
  if (!from) {
    return {};
  }
  const last = from.at(-1);
  const isBeforeFirst = last?.kind === 'entry' && last.at === -1;
  return {
    ...(!isBeforeFirst && { path: pathText(from) }),
    field: pathText(placeOf(from)),
  };
}

function readOf({ origin, steps, start, end }: Path, from: Start): Read {
  const taken = steps.map(asPlainStep);
  const { path, field } = from;
  return {
    origin,
    steps: taken,
    ...(path !== undefined && { path: textAfter(path, taken) }),
    ...(field !== undefined && { field: textAfter(field, placeOf(taken)) }),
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

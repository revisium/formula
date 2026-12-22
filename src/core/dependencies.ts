import {
  asPlainStep,
  partsOf,
  pathText,
  type Node,
  type Origin,
  type Path,
  type PathStep,
} from '../syntax';
import { Surroundings, type Steps } from './surroundings';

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

/** Everything a formula at `field` reads, in the order of the text, for every time it is written. */
export function readsOf(root: Node, field: string | undefined): Read[] {
  const around = new Surroundings(field);
  return pathsIn(root).map((path) => readOf(path, around));
}

function pathsIn(node: Node): Path[] {
  const inside = partsOf(node).flatMap(pathsIn);
  return node.type === 'Path' ? [node, ...inside] : inside;
}

function readOf(path: Path, around: Surroundings): Read {
  const { origin, start, end } = path;
  const steps = path.steps.map(asPlainStep);
  const from = around.pathTo(origin);
  const read = { origin, steps, start, end };
  if (!from) {
    return read;
  }
  const last = from.at(-1);
  const isBeforeFirst = last?.kind === 'entry' && last.at === -1;
  const whole = [...from, ...steps];
  return {
    ...read,
    ...(!isBeforeFirst && { path: pathText(whole) }),
    field: pathText(placeOf(whole)),
  };
}

/** A place in the schema: `items[0]` and `items[*]` are the same one. */
export function placeOf(steps: Steps): PathStep[] {
  return steps.map((step) => (step.kind === 'entry' ? { kind: 'each' } : step));
}

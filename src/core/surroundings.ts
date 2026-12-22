import {
  asPlainStep,
  defaultLimits,
  invalidInput,
  parseFormula,
  type Node,
  type Origin,
  type PathStep,
} from '../syntax';

export type Steps = readonly PathStep[];

type EnclosingOrigin = Extract<Origin, { outer: number }>;

/** What is around a formula, told by the path of its field, such as `orders[0].lines[1].total`. */
export class Surroundings {
  readonly field: Steps;
  /** How many first steps lead to the row, and to each object around the formula. */
  readonly objects: readonly number[];
  /** Which steps go into a list or a dictionary around the formula. */
  readonly containers: readonly number[];

  constructor(field: string | undefined) {
    this.field = field === undefined ? [] : parsePath(field);
    this.objects = [...this.field.keys()].filter((index) =>
      isField(this.field[index]),
    );
    this.containers = [...this.field.keys()].filter(
      (index) => !isField(this.field[index]),
    );
  }

  /** From the row to where a read starts; `undefined` when there is no such place. */
  pathTo(origin: Origin): Steps | undefined {
    switch (origin.kind) {
      case 'row':
        return [];
      case 'own':
        return this.field.slice(0, this.objects.at(-1) ?? 0);
      case 'parent': {
        const end = this.objects.at(-1 - origin.levels);
        return end === undefined ? undefined : this.field.slice(0, end);
      }
      case 'neighbour':
        return this.pathToNeighbour(origin);
      default:
        return undefined;
    }
  }

  /** The step into the list or dictionary that a word such as `@index` is about. */
  enclosing({ outer }: EnclosingOrigin) {
    const index = this.containers.at(-1 - outer);
    return index === undefined
      ? undefined
      : {
          container: this.field.slice(0, index),
          step: this.field[index] as PathStep,
        };
  }

  private pathToNeighbour(
    origin: Extract<Origin, { kind: 'neighbour' }>,
  ): Steps | undefined {
    const enclosing = this.enclosing(origin);
    if (!enclosing) {
      return undefined;
    }
    const { container, step } = enclosing;
    const isKnown = step.kind === 'entry' && typeof step.at === 'number';
    return [
      ...container,
      isKnown
        ? { kind: 'entry', at: step.at + origin.offset }
        : { kind: 'each' },
    ];
  }
}

export function isField(
  step: PathStep | undefined,
): step is Extract<PathStep, { kind: 'field' }> {
  return step?.kind === 'field';
}

/** Reads a path from the row, written as in a formula of the row. */
export function parsePath(text: unknown): Steps {
  const path = typeof text === 'string' ? pathNodeOf(text) : undefined;
  if (path?.type !== 'Path' || path.origin.kind !== 'own') {
    throw invalidInput('A path must look like `orders[0].lines[*].price`');
  }
  return path.steps.map(asPlainStep);
}

function pathNodeOf(text: string): Node | undefined {
  try {
    return parseFormula(text, defaultLimits);
  } catch {
    return undefined;
  }
}

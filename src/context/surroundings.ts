import { failureOf, invalidInput, type Failure } from '../base/failure';
import {
  defaultLimits,
  limitFailure,
  type FormulaLimits,
} from '../base/limits';
import { shorten } from '../base/visible';
import {
  asPlainStep,
  type Node,
  type Origin,
  type PathStep,
} from '../syntax/ast';
import { parseFormula } from '../syntax/parser';
import { originText } from '../syntax/print';

export type Steps = readonly PathStep[];

type EnclosingOrigin = Extract<Origin, { outer: number }>;

/** What is around a formula, told by the path of its field, such as `orders[0].lines[1].total`. */
export class Surroundings {
  /** How many first steps lead to the row, and to each object around the formula. */
  readonly objects: readonly number[];
  /** Which steps go into a list or a dictionary around the formula. */
  readonly containers: readonly number[];

  constructor(readonly field: Steps) {
    const isField = (index: number) => field[index]?.kind === 'field';
    const indexes = [...field.keys()];
    this.objects = indexes.filter(isField);
    this.containers = indexes.filter((index) => !isField(index));
  }

  /** In the row itself when no field is given. */
  static at(field: string | undefined, limits: FormulaLimits): Surroundings {
    return new Surroundings(
      field === undefined ? [] : parsePath(field, limits),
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
      case 'neighbour': {
        const { container, step } = this.enclosing(origin) ?? {};
        const at = step?.kind === 'entry' ? step.at : null;
        const isKnown = typeof at === 'number';
        const next: PathStep = isKnown
          ? { kind: 'entry', at: at + origin.offset }
          : { kind: 'each' };
        return container && [...container, next];
      }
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
}

/** Finds what all the reads of one origin share, and finds it once. */
export function oncePerOrigin<Found>(
  find: (origin: Origin) => Found,
): (origin: Origin) => Found {
  const found = new Map<string, Found>();
  return (origin) => {
    const text = originText(origin);
    if (!found.has(text)) {
      found.set(text, find(origin));
    }
    return found.get(text) as Found;
  };
}

/** What is wrong with a place is not shown at a fragment of the formula. */
function outsideOfFormula(failure: Failure): Failure {
  failure.forgetPlace();
  return failure;
}

/** Reads a path from the row, written as in a formula of the row. */
export function parsePath(text: unknown, limits = defaultLimits): Steps {
  const { origin, steps } = parsePlace(text, limits);
  if (origin.kind !== 'own') {
    throw noPlace(text);
  }
  return steps;
}

/** A place in the row, or in the rows that link here. */
export function parsePlace(text: unknown, limits: FormulaLimits) {
  const path = typeof text === 'string' ? pathNodeOf(text) : undefined;
  const isPlace =
    path?.type === 'Path' &&
    (path.origin.kind === 'own' || path.origin.kind === 'referrers');
  if (!isPlace) {
    throw noPlace(text);
  }
  const steps = withinLimit(path.steps.map(asPlainStep), limits);
  return { origin: path.origin, steps };
}

/** The library may write a place longer than a formula or its field may be. */
const LIMITS_OF_WRITTEN: FormulaLimits = {
  ...defaultLimits,
  sourceLength: Infinity,
  treeNodes: Infinity,
};

/** Reads back any place the library writes; one inside of a list or a dictionary starts with `[*]`. */
export function stepsOf(place: string): PathStep[] | undefined {
  if (place === '') {
    return [];
  }
  const fromRow = place.startsWith('[') ? `@row${place}` : `@row.${place}`;
  const path = pathNodeOf(fromRow, LIMITS_OF_WRITTEN);
  return path?.type === 'Path' ? path.steps.map(asPlainStep) : undefined;
}

function noPlace(text: unknown): Failure {
  const place = typeof text === 'string' ? ` \`${shorten(text)}\`` : '';
  const message = `The place${place} must be like \`orders[0].lines[*].price\`, from a field of the row`;
  return outsideOfFormula(invalidInput(message));
}

/** The place, when it has no more steps than a place may have. */
export function withinLimit(place: Steps, limits: FormulaLimits): Steps {
  if (place.length > limits.fieldSegments) {
    throw outsideOfFormula(limitFailure('fieldSegments', limits));
  }
  return place;
}

function pathNodeOf(text: string, limits = defaultLimits): Node | undefined {
  try {
    return parseFormula(text, limits);
  } catch (thrown) {
    const failure = failureOf(thrown);
    if (failure.isFatal) {
      throw outsideOfFormula(failure);
    }
    return undefined;
  }
}

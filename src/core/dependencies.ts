import type { FormulaTree } from './formula-tree';
import { TypedFormula } from './formula';
import {
  itemPositionsOf,
  ITEMS,
  levelEndsOf,
  parseCurrentPath,
  pathText,
  placeOfSteps,
  type PathStep,
} from './path';
import { readsOf, type WrittenRead } from './reads';
import { refusalOf, requireTree, sourceOf, type Refusal } from './refusal';
import type { ContextTokenName, Place } from './types';

/** Where a read starts; its steps follow from there. */
export type ReadOrigin =
  | { readonly kind: 'current' | 'root' }
  | { readonly kind: 'parent'; readonly levels: number }
  | {
      readonly kind: 'context';
      readonly token: ContextTokenName;
      readonly level: number | 'root';
    };

export interface Read {
  readonly origin: ReadOrigin;
  readonly steps: readonly PathStep[];
  /** Whether it goes through every item of a list or every value of a dictionary. */
  readonly isMany: boolean;
  /**
   * From the root to what is read by a formula at the given current path; `[*]` stands also for
   * a computed index. Absent when nothing is there, and for a position such as `#index`.
   */
  readonly path?: string;
  /** The place of it in the schema: the same path with `[*]` for every index. */
  readonly field?: string;
  /** Where it is written. */
  readonly start: number;
  readonly end: number;
}

export type DependenciesOutcome =
  | { readonly ok: true; readonly reads: readonly Read[] }
  | Refusal;

/**
 * Everything a formula reads, in the order of the text, one entry for every time it is written.
 * `currentPath` tells where the object of the formula is, as for `fieldTypes` and `run`.
 */
export function dependencies(
  formula: FormulaTree | TypedFormula,
  currentPath?: string,
): DependenciesOutcome {
  const tree = TypedFormula.isTyped(formula) ? formula.tree : formula;
  try {
    requireTree(tree);
    const current = parseCurrentPath(currentPath);
    const reads = readsOf(tree.root)
      .map((read) => describeRead(read, tree, current))
      .sort((a, b) => a.start - b.start || b.end - a.end);
    return { ok: true, reads };
  } catch (thrown) {
    return refusalOf(thrown, sourceOf(tree));
  }
}

const NEIGHBOURS: Partial<Record<ContextTokenName, number>> = {
  prev: -1,
  next: 1,
};

function describeRead(
  { node, place, steps: written }: WrittenRead,
  tree: FormulaTree,
  current: readonly PathStep[],
): Read {
  const steps = [...firstStepOf(place), ...written.map(({ step }) => step)];
  const container = containerOf(place, current);
  const schemaContainer = containerOf(place, placeOfSteps(current));
  const { start, end } = tree.spanOf(node);
  return {
    origin: originOf(place),
    steps,
    isMany: steps.some(({ kind }) => kind === 'items' || kind === 'values'),
    ...(container && { path: pathText([...container, ...steps]) }),
    ...(schemaContainer && {
      field: pathText(placeOfSteps([...schemaContainer, ...steps])),
    }),
    start,
    end,
  };
}

function originOf(place: Place): ReadOrigin {
  switch (place.origin) {
    case 'parent':
      return { kind: 'parent', levels: place.levels };
    case 'context':
      return { kind: 'context', token: place.token, level: place.level };
    default:
      return { kind: place.origin };
  }
}

function firstStepOf(place: Place): PathStep[] {
  return place.origin === 'context'
    ? []
    : [{ kind: 'field', name: place.name }];
}

/** The path to the value a read starts from, or `undefined` when there is none. */
function containerOf(
  place: Place,
  current: readonly PathStep[],
): readonly PathStep[] | undefined {
  switch (place.origin) {
    case 'root':
      return [];
    case 'current':
      return current;
    case 'parent': {
      const end = levelEndsOf(current).at(-1 - place.levels);
      return end === undefined ? undefined : current.slice(0, end);
    }
    case 'context':
      return neighbourOf(place, current);
  }
}

function neighbourOf(
  { token, level }: Extract<Place, { origin: 'context' }>,
  current: readonly PathStep[],
): readonly PathStep[] | undefined {
  const offset = NEIGHBOURS[token];
  const position = itemPositionsOf(current).at(
    level === 'root' ? 0 : -1 - level,
  );
  const item = position === undefined ? undefined : current[position];
  if (!offset || !item) {
    return undefined;
  }
  const neighbour = stepBeside(item, offset);
  return neighbour && [...current.slice(0, position), neighbour];
}

function stepBeside(item: PathStep, offset: number): PathStep | undefined {
  if (item.kind !== 'index' || item.index === null) {
    return ITEMS;
  }
  const index = item.index + offset;
  return index < 0 ? undefined : { kind: 'index', index };
}

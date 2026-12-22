import { quoted, unquoted } from '../syntax';
import { Failure } from './failure';

/** One step of a path down from an object. */
export type PathStep =
  | { readonly kind: 'field'; readonly name: string }
  /** Counted from the end when negative; null when it is computed. */
  | { readonly kind: 'index'; readonly index: number | null }
  /** `[*]`, every item of a list. */
  | { readonly kind: 'items' }
  /** `{*}`, every value of a dictionary. */
  | { readonly kind: 'values' };

export const ITEMS: PathStep = Object.freeze({ kind: 'items' });
export const VALUES: PathStep = Object.freeze({ kind: 'values' });

const NAME = /[^.[\]{}]+/y;
const STEP =
  /\.([^.[\]{}]+)|\[(-?\d+)\]|(\[\*\])|(\{\*\})|\[("(?:[^"\\]|\\[^])*")\]/y;

/** Writes steps as `orders[0].lines[*].price`; a name that would be misread is quoted. */
export function pathText(steps: readonly PathStep[]): string {
  return steps.map(stepText).join('').replace(/^\./, '');
}

function stepText(step: PathStep): string {
  switch (step.kind) {
    case 'field':
      return isPlain(step.name) ? `.${step.name}` : `[${quoted(step.name)}]`;
    case 'index':
      return `[${step.index ?? '*'}]`;
    case 'items':
      return '[*]';
    case 'values':
      return '{*}';
  }
}

function isPlain(name: string): boolean {
  NAME.lastIndex = 0;
  return NAME.test(name) && NAME.lastIndex === name.length;
}

/** Reads what `pathText` writes: the empty text is the root. */
export function parsePath(text: unknown): PathStep[] {
  if (typeof text !== 'string') {
    throw invalidPath();
  }
  const steps: PathStep[] = [];
  NAME.lastIndex = 0;
  const [first] = NAME.exec(text) ?? [];
  if (first !== undefined) {
    steps.push({ kind: 'field', name: first });
  }
  STEP.lastIndex = first?.length ?? 0;
  while (STEP.lastIndex < text.length) {
    const found = STEP.exec(text);
    if (!found) {
      throw invalidPath();
    }
    steps.push(stepOf(found));
  }
  if (steps.length > 0 && (steps[0]?.kind !== 'field' || text[0] === '.')) {
    throw invalidPath();
  }
  return steps;
}

function stepOf(found: RegExpExecArray): PathStep {
  const [, name, index, items, values, literal = ''] = found;
  if (name !== undefined) {
    return { kind: 'field', name };
  }
  if (index !== undefined) {
    return { kind: 'index', index: Number(index) };
  }
  if (items) {
    return ITEMS;
  }
  return values ? VALUES : { kind: 'field', name: unquoted(literal) };
}

function invalidPath(): Failure {
  return new Failure(
    'invalid-input',
    'A path must look like `orders[0].items[*].price`',
  );
}

/** Where the object of a formula is: by names and positions only. */
export function parseCurrentPath(text: string | undefined): PathStep[] {
  const steps = text === undefined ? [] : parsePath(text);
  const isPosition = steps.every(
    (step) =>
      step.kind !== 'values' &&
      (step.kind !== 'index' || positionOf(step) !== undefined),
  );
  if (!isPosition) {
    throw new Failure(
      'invalid-input',
      'The current path must look like `orders[0].items[1]`',
    );
  }
  return steps;
}

/** How many first steps lead to the root, to each object inside of it, and to the last one. */
export function levelEndsOf(steps: readonly PathStep[]): number[] {
  const ends = steps.flatMap(({ kind }, index) =>
    kind === 'field' ? [index] : [],
  );
  return [...ends, steps.length];
}

/** Which steps go into a list, from the outermost. */
export function itemPositionsOf(steps: readonly PathStep[]): number[] {
  return steps.flatMap((step, index) => (isItem(step) ? [index] : []));
}

/** A place in the schema: `items[0]` and `items[*]` are the same one. */
export function placeOfSteps(steps: readonly PathStep[]): PathStep[] {
  return steps.map((step) => (step.kind === 'index' ? ITEMS : step));
}

/** Whether a path is at a place that may stand for many: `items[2].price` is at `items[*].price`. */
export function matchesPath(path: string, place: string): boolean {
  try {
    const steps = parsePath(path);
    const pattern = parsePath(place);
    return (
      steps.length === pattern.length &&
      steps.every((step, index) => isAt(step, pattern[index]))
    );
  } catch {
    return false;
  }
}

export function isAt(step: PathStep, pattern: PathStep | undefined): boolean {
  switch (pattern?.kind) {
    case 'field':
      return step.kind === 'field' && step.name === pattern.name;
    case 'values':
      return step.kind === 'values' || step.kind === 'field';
    case 'items':
      return isItem(step);
    case 'index':
      return isItem(step) && mayBeSameItem(step, pattern);
    default:
      return false;
  }
}

type ItemStep = Extract<PathStep, { kind: 'items' | 'index' }>;

function isItem(step: PathStep): step is ItemStep {
  return step.kind === 'items' || step.kind === 'index';
}

function mayBeSameItem(one: ItemStep, other: ItemStep): boolean {
  const [first, second] = [positionOf(one), positionOf(other)];
  return first === undefined || second === undefined || first === second;
}

/** `undefined` when it is known only with the data. */
function positionOf(step: ItemStep): number | undefined {
  const index = step.kind === 'index' ? step.index : null;
  return index === null || index < 0 ? undefined : index;
}

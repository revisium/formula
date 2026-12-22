import { invalidInput, type Origin, type PathStep } from '../syntax';
import { isPlainObject, keysOf, readField, readItem } from './data';
import { Surroundings, type Steps } from './surroundings';
import type { ValueSource } from './types';

export interface JsonContext {
  /** The whole row. */
  readonly rootData: unknown;
  /** Where the formula is, such as `orders[0].lines[1].total`; in the row when absent. */
  readonly field?: string;
}

/** Reads plain JSON data; whatever is wrong with the context is reported by the first read. */
export function jsonValues({ rootData, field }: JsonContext): ValueSource {
  let around: Surroundings | undefined;

  return {
    read: (origin) => {
      if (!isPlainObject(rootData)) {
        throw invalidInput('The data must be a plain object');
      }
      around ??= placeInData(field);
      if (origin.kind === 'position') {
        return positionIn(rootData, around, origin);
      }
      const path = around.pathTo(origin);
      return path && (valueAt(rootData, path) ?? null);
    },
  };
}

const IN_ROW = new Surroundings(undefined);

function placeInData(field: string | undefined): Surroundings {
  if (field === undefined) {
    return IN_ROW;
  }
  const around = new Surroundings(field);
  const isKnown = (step: PathStep) =>
    step.kind === 'field' ||
    (step.kind === 'entry' && step.at !== null && !isBeforeStart(step.at));
  if (!around.field.every(isKnown)) {
    throw invalidInput(
      'The field must be a place in the data: `items[0].total`',
    );
  }
  return around;
}

function isBeforeStart(at: number | string): boolean {
  return typeof at === 'number' && at < 0;
}

function valueAt(row: unknown, path: Steps): unknown {
  let value = row;
  for (const step of path) {
    const at = step.kind === 'entry' ? step.at : null;
    if (typeof at === 'number') {
      value = Array.isArray(value) ? readItem(value, at) : undefined;
    } else {
      const name = step.kind === 'field' ? step.name : String(at);
      value = isPlainObject(value) ? readField(value, name) : undefined;
    }
  }
  return value;
}

function positionIn(
  row: unknown,
  around: Surroundings,
  origin: Extract<Origin, { kind: 'position' }>,
): unknown {
  const enclosing = around.enclosing(origin);
  if (enclosing?.step.kind !== 'entry') {
    return undefined;
  }
  const { at } = enclosing.step;
  if (origin.word === 'count') {
    return sizeOf(valueAt(row, enclosing.container));
  }
  const wanted = origin.word === 'index' ? 'number' : 'string';
  return typeof at === wanted ? at : undefined;
}

function sizeOf(container: unknown): number | undefined {
  if (Array.isArray(container)) {
    return container.length;
  }
  return isPlainObject(container) ? keysOf(container).length : undefined;
}

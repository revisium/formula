import type { Spend } from '../base/budget';
import { invalidInput } from '../base/failure';
import { limitsOf, type LimitOptions } from '../base/limits';
import { isPlainObject, keysOf, readField, readItem } from '../base/plain-data';
import type { Origin, PathStep } from '../syntax/ast';
import type { ValueSource } from '../evaluation/value-source';
import { Surroundings, type Steps } from './surroundings';

export interface JsonContext extends LimitOptions {
  /** The whole row. */
  readonly rootData: unknown;
  /** Where the formula is, such as `orders[0].lines[1].total`; in the row when absent. */
  readonly field?: string;
}

/** Reads plain JSON data; whatever is wrong with the context is reported by the first read. */
export function jsonValues(context: JsonContext): ValueSource {
  const { rootData, field, limits } = copyOf(context);
  let around: Surroundings | undefined;

  return {
    read: (origin, spend = unlimited) => {
      if (!isPlainObject(rootData)) {
        throw invalidInput('The data must be a plain object');
      }
      around ??= placeInData(field, limits);
      spend(around.field.length);
      if (origin.kind === 'position') {
        return positionIn(rootData, around, origin, spend);
      }
      const path = around.pathTo(origin);
      return path && (valueAt(rootData, path) ?? null);
    },
  };
}

const unlimited: Spend = () => undefined;

function copyOf(context: JsonContext): Partial<JsonContext> {
  try {
    const { rootData, field, limits } = context;
    return { rootData, field, limits };
  } catch {
    return {};
  }
}

const IN_ROW = new Surroundings(undefined, limitsOf());

function placeInData(
  field: string | undefined,
  limits: LimitOptions['limits'],
): Surroundings {
  if (field === undefined) {
    return IN_ROW;
  }
  const around = new Surroundings(field, limitsOf({ limits }));
  const isKnown = (step: PathStep) => {
    const at = step.kind === 'entry' ? step.at : null;
    const isNamed = step.kind === 'field' || typeof at === 'string';
    return isNamed || (typeof at === 'number' && at >= 0);
  };
  if (!around.field.every(isKnown)) {
    throw invalidInput(
      'The field must be a place in the data: `items[0].total`',
    );
  }
  return around;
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
  spend: Spend,
): unknown {
  const enclosing = around.enclosing(origin);
  if (enclosing?.step.kind !== 'entry') {
    return undefined;
  }
  const { at } = enclosing.step;
  if (origin.word === 'count') {
    return sizeOf(valueAt(row, enclosing.container), spend);
  }
  const wanted = origin.word === 'index' ? 'number' : 'string';
  return typeof at === wanted ? at : undefined;
}

function sizeOf(container: unknown, spend: Spend): number | undefined {
  if (Array.isArray(container)) {
    return container.length;
  }
  return isPlainObject(container) ? keysOf(container, spend).length : undefined;
}

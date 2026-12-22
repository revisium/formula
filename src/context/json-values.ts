import type { Spend } from '../base/budget';
import { invalidInput } from '../base/failure';
import { limitsOf, type LimitOptions } from '../base/limits';
import { isPlainObject, keysOf, readField, readItem } from '../base/plain-data';
import type { Origin, PathStep } from '../syntax/ast';
import type { Outside, ValueSource } from '../evaluation/value-source';
import { Surroundings, type Steps } from './surroundings';

export interface ValuesOptions extends LimitOptions {
  /** Gives what is not in the row: what a link leads to, the rows that link here. */
  readonly outside?: Outside;
}

/**
 * Reads plain JSON data. `field` tells where the formula is, such as `orders[0].lines[1].total`;
 * in the row when absent. Whatever is wrong with the arguments is reported by the first read.
 */
export function jsonValues(
  row: unknown,
  field?: string,
  options?: ValuesOptions,
): ValueSource {
  let around: Surroundings | undefined;
  const placeOf = () => (around ??= placeInData(field, options));
  return new ValuesAround(row, placeOf, options);
}

/** The same for a place that may be known without its text. */
export class ValuesAround implements ValueSource {
  constructor(
    private readonly row: unknown,
    private readonly placeOf: () => Surroundings,
    private readonly options: ValuesOptions | undefined,
  ) {}

  get outside(): Outside | undefined {
    return this.options?.outside;
  }

  read(origin: Origin, spend = unlimited): unknown {
    const { row } = this;
    if (!isPlainObject(row)) {
      throw invalidInput('The data must be a plain object');
    }
    const around = this.placeOf();
    spend(around.field.length);
    if (origin.kind === 'position') {
      return positionIn(row, around, origin, spend);
    }
    const path = around.pathTo(origin);
    return path && (valueAt(row, path) ?? null);
  }
}

const unlimited: Spend = () => undefined;

const IN_ROW = new Surroundings([]);

function placeInData(
  field: string | undefined,
  options: LimitOptions | undefined,
): Surroundings {
  if (field === undefined) {
    return IN_ROW;
  }
  const around = Surroundings.at(field, limitsOf(options));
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

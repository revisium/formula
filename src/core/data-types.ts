import { fieldNames, isPlainObject, readField, type PlainObject } from './data';
import { Failure } from './failure';
import { SLOW_OPERATION, type Budget } from './limits';
import {
  isScalarKind,
  NULL_TYPE,
  type TypeSource,
  type ValueSource,
  type ValueType,
} from './types';

/** The one value a read meets, or a way to go through the many it meets along a list. */
type Samples = readonly [unknown] | (() => Iterable<unknown>);

/**
 * Types taken from the data itself: of the items of a list, the first that is not null decides.
 * What is absent everywhere is unknown, and what is null everywhere fits any kind.
 */
export function typesOfData(values: ValueSource, budget: Budget): TypeSource {
  return { typeOf: (place) => typeOfSamples([values.read(place)], budget) };
}

function typeOfSamples(
  samples: Samples,
  budget: Budget,
): ValueType | undefined {
  let isPresent = false;
  for (const sample of each(samples)) {
    budget.spend(1);
    if (sample !== null && sample !== undefined) {
      return typeOfValue(sample, samples, budget);
    }
    isPresent ||= sample === null;
  }
  return isPresent ? NULL_TYPE : undefined;
}

function each(samples: Samples): Iterable<unknown> {
  return typeof samples === 'function' ? samples() : samples;
}

function typeOfValue(
  value: unknown,
  samples: Samples,
  budget: Budget,
): ValueType {
  const isLone = typeof samples !== 'function';
  const typeWithin = (partsOf: (sample: unknown) => Iterable<unknown>) =>
    typeOfSamples(() => within(samples, partsOf, budget), budget);

  if (Array.isArray(value)) {
    const item = () => typeWithin(itemsOf) ?? NULL_TYPE;
    return { kind: 'array', nullable: true, item };
  }
  if (isPlainObject(value)) {
    return {
      kind: 'object',
      nullable: true,
      field: (name) =>
        isLone
          ? typeOfSamples([readField(value, name)], budget)
          : typeWithin((sample) => fieldOf(sample, name)),
      values: () =>
        typeWithin((sample) => valuesOf(sample, budget)) ?? NULL_TYPE,
    };
  }
  const kind = typeof value;
  if (isScalarKind(kind)) {
    return { kind, nullable: true };
  }
  throw new Failure('type-mismatch', 'The value in the data is not JSON');
}

function* within(
  samples: Samples,
  partsOf: (sample: unknown) => Iterable<unknown>,
  budget: Budget,
): Iterable<unknown> {
  for (const sample of each(samples)) {
    budget.spend(1);
    yield* partsOf(sample);
  }
}

function itemsOf(sample: unknown): Iterable<unknown> {
  return Array.isArray(sample) ? (sample as unknown[]) : [];
}

function fieldOf(sample: unknown, name: string): Iterable<unknown> {
  return isPlainObject(sample) ? [readField(sample, name)] : [];
}

function valuesOf(sample: unknown, budget: Budget): Iterable<unknown> {
  const names = isPlainObject(sample) ? fieldNames(sample) : [];
  budget.spend(names.length * SLOW_OPERATION);
  return names.map((name) => readField(sample as PlainObject, name));
}

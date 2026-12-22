import type { Budget } from '../base/budget';
import { Failure } from '../base/failure';
import { isPlainObject, keysOf, readField, readItem } from '../base/plain-data';
import { originText } from '../syntax/print';
import { NULL_TYPE, type ValueKind, type ValueType } from '../values/kinds';
import type { Evaluation } from '../evaluation/evaluation';
import { isMissing } from '../evaluation/value-source';
import type { TypeSource } from '../check/type-source';

/**
 * Types taken from the data itself: the first value that is not null decides, and numbers are
 * whole when all of them are. What is null everywhere fits any kind.
 */
export function dataTypes(evaluation: Evaluation): TypeSource {
  return {
    typeOf: (origin) => {
      const start = evaluation.startOf(origin, originText(origin));
      return typeOfAll([start], evaluation.budget);
    },
  };
}

/** The type of all the values met at one place; `undefined` when it is absent everywhere. */
function typeOfAll(
  values: readonly unknown[],
  budget: Budget,
): ValueType | undefined {
  budget.spend(values.length);
  const kind = commonKind(values);
  if (kind !== 'object' && kind !== 'list') {
    return kind && { kind, nullable: true };
  }
  const item = () =>
    typeOfAll(
      values.flatMap((value) => itemsOf(value, budget)),
      budget,
    ) ?? NULL_TYPE;
  const field = (name: string) =>
    typeOfAll(
      values.map((value) =>
        isPlainObject(value) ? readField(value, name) : undefined,
      ),
      budget,
    );
  return { kind, nullable: true, item, ...(kind === 'object' && { field }) };
}

function commonKind(values: readonly unknown[]): ValueKind | undefined {
  const present = values.find((value) => !isMissing(value));
  if (present === undefined) {
    return values.some((value) => value !== undefined) ? 'null' : undefined;
  }
  const isFraction = (value: unknown) =>
    typeof value === 'number' && !Number.isSafeInteger(value);
  return typeof present === 'number' && values.some(isFraction)
    ? 'number'
    : kindOf(present);
}

function kindOf(value: unknown): ValueKind {
  if (isPlainObject(value)) {
    return 'object';
  }
  const kind = Array.isArray(value) ? 'list' : KINDS.get(typeof value);
  if (!kind) {
    throw new Failure('data-mismatch', 'The value in the data is not JSON');
  }
  return kind;
}

const KINDS: ReadonlyMap<string, ValueKind> = new Map([
  ['number', 'integer'],
  ['string', 'text'],
  ['boolean', 'boolean'],
]);

function itemsOf(container: unknown, budget: Budget): unknown[] {
  if (Array.isArray(container)) {
    budget.spend(container.length);
    return Array.from(container.keys(), (index) => readItem(container, index));
  }
  if (!isPlainObject(container)) {
    return [];
  }
  const keys = keysOf(container, (steps) => budget.spend(steps));
  return keys.map((key) => readField(container, key));
}

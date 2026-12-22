import type { Spend } from '../base/budget';
import type { Origin } from '../syntax/ast';

export interface ValueSource {
  /**
   * Asked once for each origin in an evaluation. `undefined` and null both read as null;
   * `failedRead` tells of a value that is an error. `spend` takes the steps of work that a read
   * needs beyond a constant time.
   */
  read(origin: Origin, spend?: Spend): unknown;
}

export class FailedRead {
  constructor(readonly cause: unknown) {}
}

/** Stands in the data for a value that is itself an error; the cause comes with the outcome. */
export function failedRead(cause?: unknown): unknown {
  return new FailedRead(cause);
}

export function isMissing(value: unknown): boolean {
  return value === null || value === undefined || value instanceof FailedRead;
}

import type { Spend } from '../base/budget';
import type { Origin } from '../syntax/ast';

/**
 * Gives what a type marked `outside` stands for, from what the host has at hand. `via` is the mark,
 * `value` what the data holds at that place: the stored value of a link, `undefined` where nothing
 * is stored. The answer is plain data: an object for a link, a list of objects for the rows that
 * link here, null for a row that is not there, `failedRead` for what cannot be had. `undefined` is no
 * answer, and an error. `spend` takes the steps of work beyond a constant time.
 */
export type Outside = (via: unknown, value: unknown, spend: Spend) => unknown;

export interface ValueSource {
  /**
   * Asked once for each origin in an evaluation. `undefined` and null both read as null;
   * `failedRead` tells of a value that is an error. `spend` takes the steps of work that a read
   * needs beyond a constant time.
   */
  read(origin: Origin, spend?: Spend): unknown;
  /** Asked where a path comes to a marked type; without it the data is used as it is. */
  readonly outside?: Outside;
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

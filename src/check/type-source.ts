import type { Origin } from '../syntax/ast';
import type { ValueType } from '../values/kinds';

/** What a formula has made sure of, as formulas: `coupon` is not null, `@index != 0` is true. */
export type Facts = ReadonlySet<string>;

/** Where a path leaves a row: a type marked `outside`, met after so many of its steps. */
export interface Crossing {
  readonly type: ValueType;
  readonly after: number;
}

export interface TypeSource {
  /** Where the formula is, such as `orders[*].total`: tells the paths of its reads. */
  readonly field?: string;
  /** `undefined` when there is no such place around the formula. */
  typeOf(origin: Origin, facts: Facts): ValueType | undefined;
}

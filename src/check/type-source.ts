import type { Origin } from '../syntax/ast';
import type { ValueType } from '../values/kinds';

/** What a formula has made sure of, as formulas: `coupon` is not null, `@index != 0` is true. */
export type Facts = ReadonlySet<string>;

export interface TypeSource {
  /** Where the formula is, such as `orders[*].total`: tells the paths of its reads. */
  readonly field?: string;
  /** `undefined` when there is no such place around the formula. */
  typeOf(origin: Origin, facts: Facts): ValueType | undefined;
}

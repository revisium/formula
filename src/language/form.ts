import type { Budget } from '../base/budget';
import type { Fragment } from '../base/failure';
import type { ScalarKind } from '../values/kinds';
import type { Evaluator } from '../evaluation/evaluation';
import type { Parameter } from './parameters';

/** Applied to every number a form computes. */
export type Finish = (value: number) => number;

/** One way to call a function or to use an operator. */
export interface Form {
  /** `round(x, digits)` */
  readonly text: string;
  readonly takes: (count: number) => boolean;
  readonly parameterAt: (index: number, count: number) => Parameter;
  /**
   * `numeric`: whole when every number given is whole; `shared`: the one kind of the
   * arguments that share it.
   */
  readonly result: ScalarKind | 'numeric' | 'shared';
  /** Whether the result may be null, by whether each single argument may be. */
  readonly nullable: (args: readonly boolean[]) => boolean;
  /** Gives a value for each entry of a dictionary, for `keys`. */
  readonly isWalk: boolean;
  readonly build: Build;
}

export type Build = (
  args: readonly Evaluator[],
  finish: Finish,
  place: Fragment,
) => Evaluator;

type Options = Partial<Pick<Form, 'nullable' | 'isWalk'>>;

export const ALWAYS_NULLABLE: Options = { nullable: () => true };
export const NEVER_NULLABLE: Options = { nullable: () => false };

/** A `…` in the text of a form lets the last parameter take any number of arguments. */
export function form(
  text: string,
  parameters: readonly Parameter[],
  result: Form['result'],
  build: Build,
  options: Options = {},
): Form {
  const last = parameters.length - 1;
  const isOpen = text.includes('…');
  return {
    text,
    takes: (count) => (isOpen ? count > last : count === last + 1),
    parameterAt: (index) => parameters[Math.min(index, last)] as Parameter,
    result,
    nullable: (args) => args.some(Boolean),
    isWalk: false,
    build,
    ...options,
  };
}

/** Empty gives empty: one null argument makes the result null, but every one is computed. */
export function strict<Values extends unknown[]>(
  apply: (budget: Budget, ...values: Values) => unknown,
): Build {
  const applyTo = apply as (budget: Budget, ...values: unknown[]) => unknown;

  return (args, finish, place) => (evaluation) => {
    const values = args.map((valueOf) => valueOf(evaluation));
    evaluation.enter(place, args.length + 1);
    const value = values.includes(null)
      ? null
      : applyTo(evaluation.budget, ...values);
    return value === null ? null : finish(value as number);
  };
}

/** A form that is computed from its values, and gives null when one of them is null. */
export function strictForm<Values extends unknown[]>(
  text: string,
  parameters: readonly Parameter[],
  result: Form['result'],
  apply: (budget: Budget, ...values: Values) => unknown,
  options?: Options,
): Form {
  return form(text, parameters, result, strict(apply), options);
}

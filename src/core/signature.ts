import type { Budget } from './limits';
import type { Evaluation, Evaluator } from './program';
import type { ScalarKind, ValueKind } from './types';

export interface Parameter {
  /** The kinds taken, of the value itself or of the items of a list. */
  readonly kinds: readonly ValueKind[];
  readonly isList: boolean;
  /** Whether the literal `null` may be written there. */
  readonly takesNull: boolean;
}

/** One way to call a function or to use an operator. */
export interface Signature {
  readonly parameters: readonly Parameter[];
  /** How many of the last parameters may be left out. */
  readonly optional: number;
  /** The last parameter takes any number of further arguments. */
  readonly repeats: boolean;
  /** Works on values paired along one list, giving a value for each item. */
  readonly isItemWise: boolean;
  /** `item`: whatever the list holds. */
  readonly result: ScalarKind | 'item';
  /** When the result may be null. */
  readonly nullable: 'any-argument' | 'every-argument' | 'always' | 'never';
  readonly evaluate: SignatureEvaluator;
}

/** The first argument is always needed, so it comes computed; the others may not be. */
export type SignatureEvaluator = (
  evaluation: Evaluation,
  first: unknown,
  others: readonly Evaluator[],
) => unknown;

/** A function or an operator; where several signatures fit, the first one computes. */
export interface Operation {
  readonly name: string;
  readonly signatures: readonly Signature[];
}

type Options = Partial<
  Pick<Signature, 'optional' | 'repeats' | 'isItemWise' | 'nullable'>
>;

export function takes(...parameters: Parameter[]) {
  const gives = (
    result: Signature['result'],
    evaluate: SignatureEvaluator,
    options: Options = {},
  ): Signature => ({
    parameters,
    optional: 0,
    repeats: false,
    isItemWise: false,
    nullable: 'any-argument',
    result,
    evaluate,
    ...options,
  });

  return {
    /** Computes from the values of all the arguments. */
    gives: <Values extends unknown[]>(
      result: Signature['result'],
      apply: (budget: Budget, ...values: Values) => unknown,
      options?: Options,
    ) => gives(result, strict(apply), options),
    /** Decides itself which arguments to compute and what null means. */
    decides: gives,
  };
}

/** Empty gives empty: one null argument makes the result null, but every one is computed. */
function strict<Values extends unknown[]>(
  apply: (budget: Budget, ...values: Values) => unknown,
): SignatureEvaluator {
  const applyTo = apply as (budget: Budget, ...values: unknown[]) => unknown;

  return (evaluation, first, others) => {
    const [secondOf] = others;
    if (!secondOf) {
      return first === null ? null : applyTo(evaluation, first);
    }
    if (others.length === 1) {
      const second = secondOf(evaluation);
      const hasNull = first === null || second === null;
      return hasNull ? null : applyTo(evaluation, first, second);
    }
    const values = [first, ...others.map((valueOf) => valueOf(evaluation))];
    return values.includes(null) ? null : applyTo(evaluation, ...values);
  };
}

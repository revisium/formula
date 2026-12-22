import type { SourceSpan } from '../syntax';
import { readItem } from './data';
import { failureOf } from './failure';
import { Budget, type FormulaLimits } from './limits';
import type { ValueSource } from './types';

/** One evaluation of one formula. */
export class Evaluation extends Budget {
  /** The item the innermost walk stands at. */
  item: unknown = null;

  constructor(
    readonly values: ValueSource,
    limits: FormulaLimits,
  ) {
    super(limits);
  }
}

export type Evaluator = (evaluation: Evaluation) => unknown;

type Step = (value: unknown, evaluation: Evaluation) => unknown;

/**
 * A chain such as `a + b + c` or `a.b.c` is one program of many steps, not nested calls: the
 * depth of the stack follows the brackets of a formula, never its length.
 */
export class Program {
  private readonly steps: Step[] = [];
  private readonly spans: SourceSpan[];

  constructor(
    private readonly start: Evaluator,
    span: SourceSpan,
  ) {
    this.spans = [span];
  }

  then(step: Step, span: SourceSpan): this {
    this.steps.push(step);
    this.spans.push(span);
    return this;
  }

  build(): Evaluator {
    const { start, steps, spans } = this;
    const count = steps.length;

    return (evaluation) => {
      let done = 0;
      try {
        evaluation.spend(count + 1);
        let value = start(evaluation);
        while (done < count) {
          const step = steps[done++] as Step;
          value = step(value, evaluation);
        }
        return value;
      } catch (thrown) {
        const failure = failureOf(thrown);
        failure.locate(spans[done] as SourceSpan);
        throw failure;
      }
    };
  }
}

/** Hands over the items one by one until the visitor answers that it needs no more. */
export type Items = (visit: (item: unknown) => boolean | void) => void;

/** The lists a path with `[*]` or `{*}` goes through, from the outermost one. */
export interface Walk {
  /** Equal for two reads that go through the same lists. */
  readonly path: string;
  /** Whether the outermost list itself may be null. */
  readonly isNullable: boolean;
  readonly outermost: Evaluator;
  /** Each evaluated at an item of the list before it. */
  readonly nested: readonly Evaluator[];
}

/** Gives the items an expression has along a walk, or null when there is no list at all. */
export function itemsAlong(walk: Walk, itemOf: Evaluator): Evaluator {
  return (evaluation) => {
    const list = walk.outermost(evaluation) as readonly unknown[] | null;
    if (list === null) {
      return null;
    }
    const items: Items = (visit) => {
      const outerItem = evaluation.item;
      const visitItem = () => visit(itemOf(evaluation)) === true;
      visitList(evaluation, list, walk.nested, visitItem);
      evaluation.item = outerItem;
    };
    return items;
  };
}

function visitList(
  evaluation: Evaluation,
  list: readonly unknown[],
  nested: readonly Evaluator[],
  visitItem: () => boolean,
): boolean {
  const [next, ...deeper] = nested;
  for (let index = 0; index < list.length; index++) {
    evaluation.spend(1);
    evaluation.item = readItem(list, index);
    const isDone = next
      ? visitNested(evaluation, next, deeper, visitItem)
      : visitItem();
    if (isDone) {
      return true;
    }
  }
  return false;
}

function visitNested(
  evaluation: Evaluation,
  listOf: Evaluator,
  nested: readonly Evaluator[],
  visitItem: () => boolean,
): boolean {
  const list = listOf(evaluation) as readonly unknown[] | null;
  return list !== null && visitList(evaluation, list, nested, visitItem);
}

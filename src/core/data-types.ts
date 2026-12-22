import { fieldNames, isPlainObject, readField, readItem } from './data';
import { Failure } from './failure';
import { SLOW_OPERATION } from './limits';
import type { Evaluation } from './program';
import {
  isScalarKind,
  NULL_TYPE,
  type Place,
  type TypeSource,
  type ValueKind,
  type ValueType,
} from './types';

/** Hands over what a read meets in a row: one value, or many along a list, until told `true`. */
type Samples = (
  row: Evaluation,
  visit: (sample: unknown) => boolean,
) => boolean;

type Answer = ValueKind | undefined;

/** What the check wanted to know about the data. It holds on to no row. */
interface Question {
  readonly samples: Samples;
  /** The answer when there are no samples: the values of an empty list are always null. */
  readonly ofNone: 'null' | undefined;
  /** The question about what the values are in; below a null nothing is asked. */
  readonly container: Question | undefined;
}

export interface AnsweredQuestion extends Question {
  readonly answer: Answer;
}

/**
 * Types taken from the data itself: of the items of a list, the first that is not null decides.
 * What is absent everywhere is unknown, and what is null everywhere fits any kind.
 */
export class DataTypes implements TypeSource {
  readonly questions: AnsweredQuestion[] = [];
  private stepsOfAnswers = 0;

  constructor(private readonly row: Evaluation) {}

  /** The work of the check itself, the same for any row. */
  get stepsOfCheck(): number {
    return this.row.spent - this.stepsOfAnswers;
  }

  typeOf(place: Place): ValueType | undefined {
    const samples: Samples = (row, visit) => visit(row.values.read(place));
    return this.ask({ samples, ofNone: undefined, container: undefined });
  }

  private ask(question: Question): ValueType | undefined {
    const spentBefore = this.row.spent;
    const answer = answerTo(question, this.row);
    this.stepsOfAnswers += this.row.spent - spentBefore;
    const answered = { ...question, answer };
    this.questions.push(answered);
    return answer && this.typeFrom(answer, answered);
  }

  private typeFrom(kind: ValueKind, container: AnsweredQuestion): ValueType {
    const ofEvery = (samples: Samples) => () =>
      this.ask({ samples, ofNone: 'null', container }) as ValueType;

    switch (kind) {
      case 'null':
        return NULL_TYPE;
      case 'array':
        return { kind, nullable: true, item: ofEvery(itemsOf(container)) };
      case 'object':
        return {
          kind,
          nullable: true,
          field: (name) =>
            this.ask({
              samples: fieldOf(container, name),
              ofNone: undefined,
              container,
            }),
          values: ofEvery(valuesOf(container)),
        };
      default:
        return { kind, nullable: true };
    }
  }
}

/**
 * Whether the check would end the same for this row. A null where there was a value does not
 * matter: it fits wherever the value did, and nothing below it is asked about.
 */
export function areAnsweredAlike(
  questions: readonly AnsweredQuestion[],
  row: Evaluation,
): boolean {
  const empty: Question[] = [];
  for (const question of questions) {
    const { answer, container } = question;
    const isBelowNull = container !== undefined && empty.includes(container);
    const current = isBelowNull ? 'null' : answerTo(question, row);
    if (current === 'null' && answer !== undefined) {
      empty.push(question);
    } else if (current !== answer) {
      return false;
    }
  }
  return true;
}

function answerTo({ samples, ofNone }: Question, row: Evaluation): Answer {
  let answer: Answer = ofNone;
  samples(row, (sample) => {
    row.spend(1);
    if (sample !== undefined) {
      answer = sample === null ? 'null' : kindOf(sample);
    }
    return sample !== undefined && sample !== null;
  });
  return answer;
}

function kindOf(value: unknown): ValueKind {
  const kind = typeof value;
  if (isScalarKind(kind)) {
    return kind;
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  if (isPlainObject(value)) {
    return 'object';
  }
  throw new Failure('type-mismatch', 'The value in the data is not JSON');
}

function fieldOf({ samples }: Question, name: string): Samples {
  return (row, visit) =>
    samples(
      row,
      (object) => isPlainObject(object) && visit(readField(object, name)),
    );
}

function itemsOf({ samples }: Question): Samples {
  return (row, visit) =>
    samples(row, (list) => {
      row.spend(1);
      const length = Array.isArray(list) ? list.length : 0;
      for (let index = 0; index < length; index++) {
        if (visit(readItem(list as unknown[], index))) {
          return true;
        }
      }
      return false;
    });
}

function valuesOf({ samples }: Question): Samples {
  return (row, visit) =>
    samples(row, (dictionary) => {
      row.spend(1);
      if (!isPlainObject(dictionary)) {
        return false;
      }
      const names = fieldNames(dictionary);
      row.spend(names.length * SLOW_OPERATION);
      return names.some((name) => visit(readField(dictionary, name)));
    });
}

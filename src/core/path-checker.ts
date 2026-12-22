import {
  Failure,
  limitFailure,
  nameText,
  originText,
  stepText,
  type FormulaLimits,
  type Origin,
  type Path,
  type WrittenStep,
} from '../syntax';
import {
  conversionTo,
  readField,
  readItem,
  type Conversion,
  type PlainObject,
} from './data';
import {
  walkInto,
  type Evaluation,
  type Evaluator,
  type Walk,
} from './evaluation';
import { INTEGER, TEXT } from './functions';
import { commonWalk, requireFit, type Checked } from './operation';
import {
  nameOfKind,
  type Facts,
  type TypeSource,
  type ValueType,
} from './types';

type Read = (container: unknown, evaluation: Evaluation) => unknown;

const NOWHERE: Readonly<Record<Origin['kind'], string>> = {
  own: 'The formula is not in an object',
  row: 'There is no row',
  parent: 'There is no object that far above',
  neighbour: 'The formula is not in so many lists',
  position: 'The formula is not in such a list or dictionary',
  referrers: 'Rows of other tables cannot be read here',
};

/** Follows a path step by step, through the types and through the values at once. */
export class PathChecker {
  private type: ValueType;
  private isNullable: boolean;
  private walk: Walk | undefined;
  private text: string;
  private start: Evaluator;
  private reads: Read[] = [];

  constructor(
    private readonly path: Path,
    private readonly types: TypeSource,
    private readonly facts: Facts,
    private readonly limits: FormulaLimits,
  ) {
    const { origin } = path;
    const type = types.typeOf(origin, facts);
    this.text = originText(origin);
    if (!type) {
      throw new Failure('unknown-context', NOWHERE[origin.kind]);
    }
    const convert = conversionTo(type.kind);
    this.start = ({ values }) => convert(values.read(origin));
    this.type = type;
    this.isNullable = type.nullable && !facts.has(this.text);
  }

  /** What is in the brackets of a step comes checked. */
  take(step: WrittenStep, inside: Checked | undefined): void {
    if (step.kind === 'field') {
      this.takeField(step, step.name);
    } else if (inside) {
      this.takeEntry(step, inside);
    } else {
      this.takeEach(step);
    }
  }

  finish(): Checked {
    const { path: node, type, isNullable: nullable, walk } = this;
    return { node, type, nullable, walk, evaluate: this.evaluator() };
  }

  private takeField(step: WrittenStep, name: string): void {
    const container = this.type;
    const { kind } = container;
    if (kind !== 'null' && !container.field) {
      const hint = `write \`${this.text}["${name}"]\``;
      throw this.refusal(
        step,
        'A field is read from an object',
        kind === 'dictionary' ? hint : undefined,
      );
    }
    const type = kind === 'null' ? container : container.field?.(name);
    if (!type) {
      const hint = this.isFieldOfRow(name)
        ? `the row has one: \`@row${stepText(step)}\``
        : undefined;
      throw new Failure('unknown-field', undefined, { hint, span: step });
    }
    this.go(step, type, (object) => readField(object as PlainObject, name));
  }

  private isFieldOfRow(name: string): boolean {
    const isFirst = this.path.origin.kind === 'own' && this.text === '';
    const row = isFirst && this.types.typeOf({ kind: 'row' }, this.facts);
    return !!row && row.field?.(name) !== undefined;
  }

  private takeEntry(step: WrittenStep, at: Checked): void {
    const type = this.itemType(step);
    const isList = this.type.kind === 'list';
    if (this.type.kind !== 'null') {
      requireFit(isList ? INTEGER : TEXT, at);
    }
    this.walk = commonWalk(this.walk, at);
    const nullable = { ...type, nullable: true };
    this.go(step, nullable, (container, evaluation) => {
      const key = at.evaluate(evaluation);
      evaluation.place = this.path;
      if (key === null) {
        return null;
      }
      return Array.isArray(container)
        ? readItem(container, fromEnd(container, key as number))
        : readField(container as PlainObject, key as string);
    });
  }

  private takeEach(step: WrittenStep): void {
    const type = this.itemType(step);
    this.text += stepText(step);
    this.walk = walkInto(this.text, this.evaluator(), this.walk);
    if (this.walk.depth > this.limits.nestingDepth) {
      throw limitFailure('nestingDepth', this.limits);
    }
    const convert = conversionTo(type.kind);
    this.start = ({ item }) => convert(item);
    this.reads = [];
    this.type = type;
    this.isNullable = type.nullable && !this.facts.has(this.text);
  }

  private itemType(step: WrittenStep): ValueType {
    if (this.type.kind === 'null') {
      return this.type;
    }
    if (!this.type.item) {
      const name = step.kind === 'entry' ? step.at : null;
      const isField = this.type.kind === 'object' && typeof name === 'string';
      throw this.refusal(
        step,
        'Brackets take an item of a list or a dictionary',
        isField ? `write \`${this.text}.${nameText(name)}\`` : undefined,
      );
    }
    return this.type.item();
  }

  private refusal(
    { end }: WrittenStep,
    message: string,
    hint: string | undefined,
  ): Failure {
    return new Failure(
      'type-mismatch',
      `${message}, this is ${nameOfKind(this.type.kind)}`,
      { hint, span: { start: this.path.start, end } },
    );
  }

  /** A step down from null gives null. */
  private go(step: WrittenStep, type: ValueType, read: Read): void {
    const convert: Conversion = conversionTo(type.kind);
    this.reads.push((container, evaluation) =>
      convert(read(container, evaluation)),
    );
    this.text = (this.text + stepText(step)).replace(/^\./, '');
    this.isNullable =
      (this.isNullable || type.nullable) && !this.facts.has(this.text);
    this.type = type;
  }

  private evaluator(): Evaluator {
    const { start, reads, path } = this;
    return (evaluation) => {
      evaluation.enter(path, reads.length + 1);
      let value = start(evaluation);
      for (const read of reads) {
        if (value === null) {
          return null;
        }
        value = read(value, evaluation);
      }
      return value;
    };
  }
}

function fromEnd(list: readonly unknown[], index: number): number {
  return index < 0 ? list.length + index : index;
}

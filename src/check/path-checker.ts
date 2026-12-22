import {
  Failure,
  invalidInput,
  type Fragment,
  type Span,
} from '../base/failure';
import { limitFailure, type FormulaLimits } from '../base/limits';
import { readField, readItem, type PlainObject } from '../base/plain-data';
import { shorten } from '../base/visible';
import type { Origin, Path, PathStep, WrittenStep } from '../syntax/ast';
import { originText, pathText, stepText } from '../syntax/print';
import { nameOfKind, type ValueType } from '../values/kinds';
import { conversionTo, type Conversion } from '../evaluation/conversion';
import type { Evaluation, Evaluator } from '../evaluation/evaluation';
import { walkInto, type Walk } from '../evaluation/walk';
import { INTEGER, SCALAR, TEXT } from '../language/parameters';
import { isKnownToExist } from './facts';
import { commonWalk, ITEMS_HINT, requireFit, type Checked } from './fit';
import type { Crossing, Facts, TypeSource } from './type-source';

type Read = (container: unknown, evaluation: Evaluation) => unknown;

const NOWHERE: Readonly<Record<Origin['kind'], string>> = {
  own: 'The formula is not in an object',
  row: 'There is no row',
  parent: 'There is no object that far above',
  neighbour: 'The formula is not in so many lists',
  position: 'The formula is not in such a list or dictionary',
  referrers: 'Rows of other tables cannot be read here',
};

/** What is read of a marked type is only what the host is asked about. */
function asking(via: unknown, read: Read): Read {
  return via === undefined
    ? read
    : (container, evaluation) =>
        evaluation.outside(via, read(container, evaluation));
}

/** Without rows the list is empty: null can only be rows that nobody gave. */
function neverNull(convert: Conversion): Conversion {
  return (value) => {
    const rows = convert(value);
    if (rows === null) {
      throw invalidInput('The rows that link here were not given');
    }
    return rows;
  };
}

/** Follows a path step by step, through the types and through the values at once. */
export class PathChecker {
  readonly crossings: Crossing[] = [];
  private taken = 0;
  private type: ValueType;
  private isNullable: boolean;
  private walk: Walk | undefined;
  private text: string;
  private start: Evaluator;
  private reads: Read[] = [];

  constructor(
    private readonly path: Path,
    types: TypeSource,
    private readonly facts: Facts,
    private readonly limits: FormulaLimits,
  ) {
    const { origin } = path;
    const type = types.typeOf(origin, facts);
    this.text = originText(origin);
    if (!type) {
      throw new Failure('unknown-context', NOWHERE[origin.kind]);
    }
    if (origin.kind === 'referrers' && origin.sort !== undefined) {
      this.requireSortable(type, origin.sort);
    }
    const convert = this.conversionTo(type, path);
    const start = origin.kind === 'referrers' ? neverNull(convert) : convert;
    const text = this.text;
    const via = type.outside;
    this.start = (evaluation) => start(evaluation.startOf(origin, text, via));
    this.type = type;
    const isNullable = type.nullable || !isKnownToExist(origin, facts);
    this.isNullable = isNullable && !facts.has(this.text);
  }

  /** What is in the brackets of a step comes checked. */
  take(step: WrittenStep, inside: Checked | undefined): void {
    this.taken++;
    if (step.kind === 'field') {
      this.takeField(step, step.name);
    } else if (step.kind === 'entry' && inside) {
      this.takeEntry(step, step.at, inside);
    } else {
      this.takeEach(step);
    }
  }

  finish(): Checked {
    const { path: node, type, isNullable: nullable, walk } = this;
    return { node, type, nullable, walk, evaluate: this.evaluator() };
  }

  private requireSortable(rows: ValueType, name: string): void {
    const { start, steps, end } = this.path;
    const span = { start, end: steps[0]?.start ?? end };
    const type = rows.item?.().field?.(name);
    if (!type) {
      const message = `The rows have no field \`${shorten(name)}\` to be sorted by`;
      throw new Failure('unknown-field', message, { span });
    }
    if (type.kind === 'unsupported') {
      throw new Failure('unsupported-type', undefined, { span });
    }
    if (!SCALAR.kinds.includes(type.kind)) {
      const message = `Rows are sorted by a single value, \`${shorten(name)}\` is ${nameOfKind(type.kind)}`;
      throw new Failure('type-mismatch', message, { span });
    }
  }

  private takeField(step: WrittenStep, name: string): void {
    const container = this.type;
    const { kind } = container;
    if (kind !== 'null' && !container.field) {
      const each = { kind: 'each' } as const;
      const entry = { kind: 'entry', at: name } as const;
      const instead = kind === 'dictionary' ? [entry] : [each, step];
      throw this.refusal(step, 'fields', instead);
    }
    const type = kind === 'null' ? container : container.field?.(name);
    if (!type) {
      const isFirst = step === this.path.steps[0];
      const isOwn = isFirst && this.path.origin.kind === 'own';
      const instead = pathText(this.path.steps, { kind: 'row' });
      throw new Failure('unknown-field', undefined, {
        span: this.upTo(step),
        ...(isOwn && { instead }),
      });
    }
    this.go(step, type, (object) => readField(object as PlainObject, name));
  }

  private takeEntry(
    step: WrittenStep,
    written: string | number | null,
    at: Checked,
  ): void {
    const type = this.itemType(step);
    const isList = this.type.kind === 'list';
    if (this.type.kind !== 'null') {
      requireFit(isList ? INTEGER : TEXT, at);
    }
    this.walk = commonWalk(this.walk, at);
    const nullable = { ...type, nullable: true };
    const isFromEnd = typeof written === 'number' && written < 0;
    this.go(step, nullable, (container, evaluation) => {
      const key = at.evaluate(evaluation);
      evaluation.place = this.path;
      if (key === null) {
        return null;
      }
      if (!Array.isArray(container)) {
        return readField(container as PlainObject, key as string);
      }
      const before = isFromEnd ? container.length : 0;
      return readItem(container, before + (key as number));
    });
  }

  private takeEach(step: WrittenStep): void {
    const type = this.itemType(step);
    this.text += stepText(step);
    this.walk = walkInto(this.text, this.evaluator(), this.walk);
    if (this.walk.depth > this.limits.nestingDepth) {
      throw limitFailure('nestingDepth', this.limits);
    }
    const convert = this.conversionTo(type, step);
    const read = asking(type.outside, (_, { item }) => item);
    this.start = (evaluation) => convert(read(null, evaluation));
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
      const instead = isField ? [{ kind: 'field', name } as const] : [step];
      throw this.refusal(step, 'items', instead);
    }
    return this.type.item();
  }

  /** The path to the end of a step, reported at the step itself. */
  private upTo({ start: at, end }: Span): Fragment {
    return { start: this.path.start, end, at };
  }

  private refusal(
    step: WrittenStep,
    wanted: 'fields' | 'items',
    meant: readonly PathStep[],
  ): Failure {
    const { origin, steps } = this.path;
    const message = `There are no ${wanted} in \`${shorten(this.text)}\`, it is ${nameOfKind(this.type.kind)}`;
    return new Failure('type-mismatch', message, {
      span: { start: this.path.start, end: step.end },
      hint: this.type.kind === 'list' ? ITEMS_HINT : undefined,
      instead: pathText(
        steps.flatMap((each) => (each === step ? meant : [each])),
        origin,
      ),
    });
  }

  private conversionTo(type: ValueType, step: Span): Conversion {
    if (type.kind === 'unsupported') {
      throw new Failure('unsupported-type', undefined, {
        span: this.upTo(step),
      });
    }
    if (type.outside !== undefined) {
      this.crossings.push({ type, after: this.taken });
    }
    return conversionTo(type.kind);
  }

  /** A step down from null gives null. */
  private go(step: WrittenStep, type: ValueType, read: Read): void {
    const convert = this.conversionTo(type, step);
    const given = asking(type.outside, read);
    this.reads.push((container, evaluation) =>
      convert(given(container, evaluation)),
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

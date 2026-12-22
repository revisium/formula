import type { ScalarKind } from '../../index';
import { pickFrom, type Random } from './random';
import { noTexts, type Subject, type TextsByKind } from './random-row';

const KINDS: readonly ScalarKind[] = ['integer', 'number', 'text', 'boolean'];
const MAX_DEPTH = 4;

const LITERALS: Readonly<Record<ScalarKind, readonly string[]>> = {
  integer: ['0', '1', '2', '10'],
  number: ['0.5', '1.005', '2.0', '1e3'],
  text: ['""', '"a"', '"12"', String.raw`"\{a\}"`, "'$&'"],
  boolean: ['true', 'false'],
};

type Choices = readonly (() => string)[];

/** Writes formulas that are mostly well typed, so that the evaluation is reached. */
export class TypedFormulas {
  private depth = 0;
  private walk: TextsByKind | undefined;

  constructor(
    private readonly random: Random,
    private readonly subject: Subject,
  ) {}

  next(): string {
    return this.of(pickFrom(this.random, KINDS));
  }

  private of(wanted: ScalarKind): string {
    const kind = this.random() < 0.004 ? pickFrom(this.random, KINDS) : wanted;
    if (this.depth >= MAX_DEPTH || this.random() < 0.3) {
      return this.leaf(kind);
    }
    this.depth++;
    const choices = this.random() < 0.2 ? this.shared(kind) : this.own(kind);
    const text = pickFrom(this.random, choices)();
    this.depth--;
    return text;
  }

  private any(): string {
    return this.of(pickFrom(this.random, KINDS));
  }

  private pick(...texts: string[]): string {
    return pickFrom(this.random, texts);
  }

  private leaf(kind: ScalarKind): string {
    const source =
      this.walk && this.random() < 0.7 ? this.walk : this.subject.reads;
    const reads = source[kind];
    return reads.length > 0 && this.random() < 0.8
      ? pickFrom(this.random, reads)
      : pickFrom(this.random, LITERALS[kind]);
  }

  /** An expression computed for each item of one list. */
  private each(kind: ScalarKind): string {
    const outer = this.walk;
    const walks = [...this.subject.walks.values(), noTexts()];
    const fitting = walks.filter((texts) => texts[kind].length > 0);
    this.walk = pickFrom(this.random, fitting.length > 0 ? fitting : walks);
    const { [kind]: items } = this.walk;
    const text = this.random() < 0.5 ? this.leaf(kind) : this.of(kind);
    this.walk = outer;
    const isEach = items.some((item) => text.includes(item));
    return isEach || items.length === 0 ? text : pickFrom(this.random, items);
  }

  private shared(kind: ScalarKind): Choices {
    const value = () => this.of(kind);
    const test = () => this.of('boolean');
    const read = () => this.leaf(kind);
    return [
      () => `if(${test()}, ${value()}, ${value()})`,
      () => `if(${test()}, ${value()}, ${test()}, null, ${value()})`,
      () => `coalesce(${value()}, ${value()})`,
      () => `nullif(${value()}, ${value()})`,
      () => `first(${this.each(kind)})`,
      () => {
        const tested = read();
        return `if(isnull(${tested}), ${value()}, ${tested})`;
      },
    ];
  }

  private own(kind: ScalarKind): Choices {
    switch (kind) {
      case 'integer':
        return this.integers();
      case 'number':
        return [...this.integers(), ...this.numbers()];
      case 'text':
        return this.texts();
      case 'boolean':
        return this.booleans();
    }
  }

  private integers(): Choices {
    const n = () => this.of('integer');
    const list = () => this.each('integer');
    return [
      () => `(${n()} ${this.pick('+', '-', '*', '%')} ${n()})`,
      () => `(-(${n()}))`,
      () => `abs(${n()})`,
      () => `${this.pick('round', 'floor', 'ceil')}(${this.of('number')})`,
      () => `${this.pick('min', 'max')}(${n()}, ${n()})`,
      () => `length(${this.of('text')})`,
      () => `find(${this.of('text')}, ${this.of('text')})`,
      () => `count(${this.each(this.pick('text', 'integer') as ScalarKind)})`,
      () => `${this.pick('sum', 'min', 'max')}(${list()})`,
      () => `sum(if(${this.each('boolean')}, 1, 0))`,
    ];
  }

  private numbers(): Choices {
    const n = () => this.of('number');
    return [
      () => `(${n()} ${this.pick('+', '-', '*', '/', '%', '^')} (${n()}))`,
      () => `${this.pick('sqrt', 'exp', 'ln', 'log10')}(abs(${n()}))`,
      () => `round(${n()}, ${this.pick('2', '-1', '15', this.of('integer'))})`,
      () => `number("{${n()}}")`,
      () => `number(${this.of('text')})`,
      () => `${this.pick('sum', 'avg', 'min', 'max')}(${this.each('number')})`,
    ];
  }

  private texts(): Choices {
    const s = () => this.of('text');
    const n = () => this.of('integer');
    return [
      () => `"{${this.any()}} and {${this.any()}}"`,
      () => `'{${s()}}'`,
      () => `${this.pick('upper', 'lower', 'trim')}(${s()})`,
      () => `substring(${s()}, ${n()}, ${n()})`,
      () => `${this.pick('substring', 'right')}(${s()}, ${n()})`,
      () => `format(${this.of('number')}, ${this.pick('0', '2', '15', n())})`,
      () => `replace(${s()}, ${s()}, ${s()})`,
      () => `join(${this.each('text')}, ${s()})`,
    ];
  }

  private booleans(): Choices {
    const b = () => this.of('boolean');
    const s = () => this.of('text');
    const kind = pickFrom(this.random, KINDS);
    const ordered = pickFrom<ScalarKind>(this.random, ['number', 'text']);
    return [
      () => `(${b()} ${this.pick('and', 'or')} ${b()})`,
      () => `(${b()} and ${b()} and ${b()})`,
      () => `(not (${b()}))`,
      () => `(${this.of(kind)} ${this.pick('==', '!=')} ${this.of(kind)})`,
      () =>
        `(${this.of(ordered)} ${this.pick('<', '<=', '>', '>=')} ${this.of(ordered)})`,
      () => `isnull(${this.any()})`,
      () =>
        `${this.pick('contains', 'startswith', 'endswith')}(${s()}, ${s()})`,
      () => `includes(${this.each(kind)}, ${this.of(kind)})`,
    ];
  }
}

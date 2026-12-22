import { isDeepStrictEqual } from 'node:util';
import {
  check,
  dependencies,
  evaluate,
  fieldTypes,
  jsonValues,
  parse,
  print,
  rename,
  run,
  type FieldDescription,
  type FormulaTree,
  type JsonContext,
  type ScalarKind,
} from '../../core';
import { childrenFirst, childrenOf } from '../../core/tree-walk';
import type { ASTNode } from '../../syntax';
import { pickFrom, randomInteger, type Random } from './random';
import { FIELD_NAMES } from './syntax-corpus';

export type Fields = Readonly<Record<string, FieldDescription>>;
export type Data = Record<string, unknown>;

/** A formula with everything it needs: the fields, a row, and its place in the row. */
export interface FuzzSubject {
  readonly fields: Fields;
  readonly path?: string;
  readonly context: JsonContext & { readonly rootData: Data };
  /** What can be read at that place, by the kind of the value. */
  readonly reads: Readonly<Record<ScalarKind, readonly string[]>>;
  /** What gives a value for each item of a list, by the kind of the item. */
  readonly lists: Readonly<Record<ScalarKind, readonly string[]>>;
}

const KINDS: readonly ScalarKind[] = ['number', 'string', 'boolean'];

const NUMBERS = [
  0, 1, -1, 2, 3, 0.5, -0, 1.005, 1e-7, 1e21, 1e300, -2.5, 123456789.125, 15,
  16,
];

const TEXTS = [
  '',
  'a',
  'ab',
  'Ann',
  '12',
  '-1.5e3',
  'true',
  'false',
  '$&',
  "$'$`$$",
  '😀',
  '\ud800',
  'x'.repeat(200),
  'constructor',
];

const MAX_FIELD_DEPTH = 3;

const SCALAR_FIELDS = KINDS.flatMap(
  (kind) => [kind, kind, `${kind}?`] as const,
);

function randomFields(random: Random, depth = 1): Fields {
  const scalar = () => pickFrom(random, SCALAR_FIELDS);
  const object = () => randomFields(random, depth + 1);
  const scalars = [scalar, () => [scalar()] as const];
  const containers = [
    object,
    () => [object()] as const,
    () => [object()] as const,
    () => [[scalar()]] as const,
    () => ({ '{*}': scalar() }),
    () => ({ '{*}': object() }),
  ];
  const fields: Record<string, FieldDescription> = {};
  for (let i = randomInteger(random, 5) + 1; i > 0; i--) {
    const isContainer = depth < MAX_FIELD_DEPTH && random() < 0.45;
    const choices: readonly (() => FieldDescription)[] = isContainer
      ? containers
      : scalars;
    fields[pickFrom(random, FIELD_NAMES)] = pickFrom(random, choices)();
  }
  return fields;
}

const SCALARS: Readonly<Record<ScalarKind, readonly unknown[]>> = {
  number: NUMBERS,
  string: TEXTS,
  boolean: [true, false],
};

function randomScalar(random: Random, kind: string): unknown {
  return pickFrom(random, SCALARS[kind as ScalarKind]);
}

/** A value the description allows. */
function randomValue(random: Random, description: FieldDescription): unknown {
  if (typeof description === 'string') {
    const isEmpty = description.endsWith('?') && random() < 0.4;
    return isEmpty ? null : randomScalar(random, description.replace('?', ''));
  }
  if (isList(description)) {
    const [item] = description;
    return Array.from({ length: randomInteger(random, 4) }, () =>
      randomValue(random, item),
    );
  }
  const values = description['{*}'];
  return values === undefined
    ? randomObject(random, description)
    : Object.fromEntries(
        ['k', 'b', '10'].map((key) => [key, randomValue(random, values)]),
      );
}

function randomObject(random: Random, fields: Fields): Data {
  return Object.fromEntries(
    Object.entries(fields)
      .map(([name, field]) => [name, randomValue(random, field)] as const)
      .filter(([, value]) => value !== null || random() < 0.5),
  );
}

export function isList(
  description: FieldDescription,
): description is readonly [FieldDescription] {
  return Array.isArray(description);
}

type Texts = Record<ScalarKind, string[]>;

const noTexts = (): Texts => ({ number: [], string: [], boolean: [] });

/** Collects the text of every read below a field. */
function collect(
  text: string,
  description: FieldDescription,
  isManyValues: boolean,
  reads: Texts,
  lists: Texts,
): void {
  if (typeof description === 'string') {
    const kind = description.replace('?', '') as ScalarKind;
    (isManyValues ? lists : reads)[kind].push(text);
    return;
  }
  if (isList(description)) {
    const [item] = description;
    collect(`${text}[*]`, item, true, reads, lists);
    collect(`${text}[0]`, item, isManyValues, reads, lists);
    collect(`${text}[-1]`, item, isManyValues, reads, lists);
    return;
  }
  for (const [name, field] of Object.entries(description)) {
    const step = name === '{*}' ? name : `[${JSON.stringify(name)}]`;
    collect(text + step, field, isManyValues || name === '{*}', reads, lists);
  }
}

function collectFields(
  prefix: string,
  fields: Fields,
  reads: Texts,
  lists: Texts,
): void {
  for (const [name, field] of Object.entries(fields)) {
    const isWord = /^[\p{L}_$][\p{L}\d_$]*$/u.test(name);
    if (isWord || prefix === '') {
      const text = isWord ? prefix + name : `[${JSON.stringify(name)}]`;
      collect(text, field, false, reads, lists);
    }
  }
}

export function randomSubject(random: Random): FuzzSubject {
  const fields = randomFields(random);
  const rootData = randomObject(random, fields);
  const reads = noTexts();
  const lists = noTexts();
  collectFields('/', fields, reads, lists);

  for (const [name, field] of Object.entries(fields)) {
    const list = rootData[name];
    const isPlace = isList(field) && Array.isArray(list) && list.length > 0;
    if (isPlace && typeof field[0] === 'object' && !isList(field[0])) {
      const itemFields = field[0] as Fields;
      const index = randomInteger(random, list.length);
      collectFields('', itemFields, reads, lists);
      collectFields('../', fields, reads, lists);
      reads.number.push('#index', '#length', '#root.index');
      reads.boolean.push('#first', '#last');
      collect('@prev', itemFields, false, reads, lists);
      return {
        fields,
        path: `${name}[*]`,
        context: positionIn(rootData, name, list, index),
        reads,
        lists,
      };
    }
  }
  collectFields('', fields, reads, lists);
  return { fields, context: { rootData }, reads, lists };
}

export function positionIn(
  rootData: Data,
  name: string,
  list: readonly unknown[],
  index: number,
) {
  const level = {
    index,
    length: list.length,
    prev: list[index - 1],
    next: list[index + 1],
  };
  return {
    rootData,
    currentPath: `${name}[${index}]`,
    arrayContext: { levels: [level] },
  };
}

const MAX_DEPTH = 4;

/** Writes formulas that are mostly well typed, so that the evaluator is reached. */
export class TypedExpressionGenerator {
  constructor(
    private readonly random: Random,
    private readonly subject: FuzzSubject,
  ) {}

  expression(): string {
    return this.of(pickFrom(this.random, KINDS), 0);
  }

  private of(wanted: ScalarKind, depth: number): string {
    const kind = this.random() < 0.004 ? pickFrom(this.random, KINDS) : wanted;
    if (depth >= MAX_DEPTH || this.random() < 0.3) {
      return this.leaf(kind);
    }
    const next = (other: ScalarKind) => this.of(other, depth + 1);
    const any = () => next(pickFrom(this.random, KINDS));
    const shared = [
      () => `(${next('boolean')} ? ${next(kind)} : ${next(kind)})`,
      () => `if(${next('boolean')}, ${next(kind)}, null)`,
      () => `coalesce(${next(kind)}, ${next(kind)})`,
      () => `${this.pick('first', 'last')}(${this.list(kind)})`,
    ];
    const own = {
      number: () => this.number(next),
      string: () => this.text(next, any),
      boolean: () => this.boolean(next, any),
    };
    return this.random() < 0.2 ? pickFrom(this.random, shared)() : own[kind]();
  }

  private number(next: (kind: ScalarKind) => string): string {
    const n = () => next('number');
    const list = () => this.list('number');
    return pickFrom(this.random, [
      () => `(${n()} ${this.pick('+', '-', '*', '/', '%', '^')} ${n()})`,
      () => `-${n()}`,
      () => `${this.pick('abs', 'floor', 'ceil', 'sign', 'round')}(${n()})`,
      () => `${this.pick('sqrt', 'exp', 'log', 'log10')}(abs(${n()}))`,
      () => `round(${n()}, ${this.pick('2', '-1', '15', n())})`,
      () => `${this.pick('min', 'max', 'pow')}(${n()}, ${n()})`,
      () => `${this.pick('sum', 'avg', 'min', 'max', 'count')}(${list()})`,
      () => `sum(${list()} ${this.pick('*', '+', '-', '/')} ${n()})`,
      () => {
        const same = list();
        return `sum(${same} ${this.pick('*', '+', '-', '/')} ${same})`;
      },
      () => `length(${next('string')})`,
      () => `tonumber(tostring(${n()}))`,
      () => `tonumber(${next('string')})`,
    ])();
  }

  private text(next: (kind: ScalarKind) => string, any: () => string): string {
    const s = () => next('string');
    return pickFrom(this.random, [
      () => `(${s()} + ${any()})`,
      () => `(${any()} + ${s()})`,
      () => `concat(${any()}, ${any()})`,
      () => `${this.pick('upper', 'lower', 'trim')}(${s()})`,
      () => `${this.pick('left', 'right')}(${s()}, ${next('number')})`,
      () => `${this.pick('replace', 'replaceall')}(${s()}, ${s()}, ${s()})`,
      () => `tostring(${any()})`,
      () => `join(${this.list('string')}, ${s()})`,
    ])();
  }

  private boolean(
    next: (kind: ScalarKind) => string,
    any: () => string,
  ): string {
    const b = () => next('boolean');
    const s = () => next('string');
    const kind = pickFrom(this.random, KINDS);
    const ordered = pickFrom<ScalarKind>(this.random, ['number', 'string']);
    return pickFrom(this.random, [
      () => `(${b()} ${this.pick('&&', '||')} ${b()})`,
      () => `!${b()}`,
      () => `${this.pick('and', 'or')}(${b()}, ${b()}, ${b()})`,
      () => `(${next(kind)} ${this.pick('==', '!=')} ${next(kind)})`,
      () => `(${any()} == null)`,
      () =>
        `(${next(ordered)} ${this.pick('<', '<=', '>', '>=')} ${next(ordered)})`,
      () => `isnull(${any()})`,
      () =>
        `${this.pick('contains', 'startswith', 'endswith')}(${s()}, ${s()})`,
      () => `includes(${this.list(kind)}, ${next(kind)})`,
      () => `toboolean(${this.pick('"true"', next('string'))})`,
    ])();
  }

  private leaf(kind: ScalarKind): string {
    const reads = this.subject.reads[kind];
    return reads.length > 0 && this.random() < 0.75
      ? pickFrom(this.random, reads)
      : this.literal(kind);
  }

  private list(kind: ScalarKind): string {
    const lists = this.subject.lists[kind];
    return lists.length > 0 ? pickFrom(this.random, lists) : this.leaf(kind);
  }

  private literal(kind: ScalarKind): string {
    return {
      number: () => this.pick('0', '1', '2', '0.5', '10', '1.005'),
      string: () => this.pick('""', '"a"', '"12"', '"$&"', '"true"'),
      boolean: () => this.pick('true', 'false'),
    }[kind]();
  }

  private pick(...texts: string[]): string {
    return pickFrom(this.random, texts);
  }
}

class Inherited {
  readonly own = 1;
}

const failing = () => {
  throw new RangeError('hostile');
};

const HOSTILE_VALUES: readonly (() => unknown)[] = [
  () => Number.NaN,
  () => Infinity,
  () => undefined,
  () => failing,
  () => Symbol('hostile'),
  () => 10n,
  () => new Date(0),
  () => new Map([[1, 2]]),
  () => new Inherited(),
  () => Object.create({ inherited: 1 }) as unknown,
  () => new Proxy({}, { get: failing, getPrototypeOf: failing }),
  () => new Proxy([], { get: failing, has: failing }),
  () => new Proxy({}, { ownKeys: failing, getOwnPropertyDescriptor: failing }),
  () => Object.defineProperty({}, 'a', { get: failing, enumerable: true }),
  () => JSON.parse('{"__proto__": {"a": 1}, "constructor": 1}') as unknown,
  () => {
    const cycle: Data = {};
    cycle['a'] = cycle;
    return cycle;
  },
  () => new Array<unknown>(3),
  () => 'text',
  () => 1,
  () => [],
  () => ({}),
];

/** Puts values no JSON has, or of another kind than declared, into some places. */
export function spoil(random: Random, value: unknown): unknown {
  if (random() < 0.15) {
    return pickFrom(random, HOSTILE_VALUES)();
  }
  if (Array.isArray(value)) {
    return value.map((item) => spoil(random, item));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, part]) => [name, spoil(random, part)]),
    );
  }
  return value;
}

export type FuzzVerdict = 'syntax' | 'problem' | 'value' | 'null' | 'failure';

const LIMITS = { work: 100_000, stringLength: 100_000 };

function assert(condition: boolean, what: string, details: unknown): void {
  if (!condition) {
    throw new Error(`${what}: ${JSON.stringify(details)}`);
  }
}

/** What the tools that only look at the tree must keep for any formula. */
function examineTree(tree: FormulaTree, path: string | undefined): void {
  const { source } = tree;
  const limits = { sourceLength: 1_000_000, treeNodes: 100_000 };
  const printed = print(tree);
  const again = parse(printed, { limits });
  const isSame =
    again.ok && isDeepStrictEqual(nodesOf(again.tree), nodesOf(tree));
  assert(isSame, 'print gives another formula', { source, printed });

  const found = dependencies(tree, path);
  assert(found.ok, 'dependencies refuses a tree', source);
  const moves = (found.ok ? found.reads : []).flatMap(({ field }) =>
    field === undefined || path?.startsWith(field)
      ? []
      : [{ from: field, to: `${field}["it's"]` }],
  );
  const field = path === undefined ? 'total' : `${path}.total`;
  moves.push({ from: field, to: field });
  const there = rename(tree, { field, moves }, { limits });
  const places = moves.map(({ from, to }) => ({ from: to, to: from }));
  const back = there.ok
    ? rename(there.tree, { field, moves: places }, { limits })
    : there;
  const isBack =
    back.ok && isDeepStrictEqual(shapeOf(back.tree), shapeOf(tree));
  assert(isBack, 'rename does not lead back', {
    source,
    moves,
    there: there.ok ? there.tree.source : there,
    back: back.ok ? back.tree.source : back,
  });
}

/** The whole tree as a flat list: a long chain is too deep to be compared as it is. */
function nodesOf({ root }: FormulaTree): unknown[] {
  return childrenFirst(root).map((node) => {
    const children = childrenOf(node);
    const own = Object.entries(node).filter(
      ([, part]) => !children.includes(part as ASTNode) && !Array.isArray(part),
    );
    return [own, children.length];
  });
}

/** Everything read, whatever the names are quoted with. */
function shapeOf(tree: FormulaTree): unknown {
  const found = dependencies(tree);
  return found.ok && found.reads.map(({ origin, steps }) => [origin, steps]);
}

/** Puts one formula through the whole core and asserts what must always hold. */
export function examine(
  source: string,
  { fields, path, context }: FuzzSubject,
  isFaithful: boolean,
): FuzzVerdict {
  const { rootData, ...position } = context;
  const limits = LIMITS;
  const untyped = run(source, rootData, { ...position, limits });
  const parsed = parse(source);
  if (!parsed.ok) {
    assert(!untyped.ok, 'run accepts what parse refuses', source);
    return 'syntax';
  }
  examineTree(parsed.tree, path);
  const checked = check(parsed.tree, fieldTypes(fields, path));
  if (!checked.ok) {
    return 'problem';
  }
  const { typed } = checked;
  const outcome = evaluate(typed, jsonValues(context), { limits });
  if (!outcome.ok) {
    const isPromised = isFaithful && outcome.reason === 'type-mismatch';
    assert(!isPromised, 'an accepted formula meets a wrong kind', {
      source,
      fields,
      outcome,
    });
    return 'failure';
  }
  const { value } = outcome;
  const details = { source, fields, value, kind: typed.kind };
  if (value === null) {
    assert(!isFaithful || typed.nullable, 'null was not announced', details);
  } else {
    assert(typeof value === typed.kind, 'the kind was not announced', details);
  }
  if (isFaithful && untyped.ok) {
    const isEqual = Object.is(value, untyped.value);
    assert(isEqual, 'typed and untyped values differ', { details, untyped });
  }
  return value === null ? 'null' : 'value';
}

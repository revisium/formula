import {
  pathText,
  type FieldDescription,
  type PathStep,
  type ScalarKind,
} from '../../index';
import { pickFrom, randomInteger, type Random } from './random';

export type Fields = Readonly<Record<string, FieldDescription>>;
export type Data = Record<string, unknown>;
export type TextsByKind = Record<ScalarKind, string[]>;

/** A place for a formula in a random row, with everything it can read there. */
export interface Subject {
  readonly fields: Fields;
  readonly row: Data;
  /** The field the formula computes, such as `orders[0].total`. */
  readonly field: string;
  readonly reads: TextsByKind;
  /** What gives a value for each item, by the list it walks. */
  readonly walks: ReadonlyMap<string, TextsByKind>;
}

const KINDS: readonly ScalarKind[] = ['integer', 'number', 'text', 'boolean'];

export const FIELD_NAMES = [
  'a',
  'price',
  '_x1',
  'sum',
  'nullable',
  'index',
  'unit-price',
  'a b',
  'in',
  'цена',
  'q`r',
  'x.y',
];

const VALUES: Readonly<Record<ScalarKind, readonly unknown[]>> = {
  integer: [0, 1, -1, 2, 3, 15, 1_000_000, Number.MAX_SAFE_INTEGER],
  number: [0, 1, 0.5, -0, 1.005, 1e-7, 1e21, 1e300, -2.5, 123456789.125],
  text: [
    ...['', 'a', 'ab', 'Ann', '12', '-1.5e3', '$&', '{a}', '😀', '\ud800'],
    'x'.repeat(200),
    'k',
  ],
  boolean: [true, false],
};

const KEYS = ['k', 'b', '10', 'a key'];
const LAST_LEVEL = 4;

export function noTexts(): TextsByKind {
  return { integer: [], number: [], text: [], boolean: [] };
}

export function isList(
  description: FieldDescription,
): description is readonly [FieldDescription] {
  return Array.isArray(description);
}

const NULLABLE_KINDS = KINDS.map((kind) => `${kind}?` as const);

export function randomFields(random: Random, level = 1): Fields {
  // eslint-disable-next-line sonarjs/function-return-type -- a description is a union
  const scalar = () => {
    const kinds = random() < 0.3 ? NULLABLE_KINDS : KINDS;
    return pickFrom<FieldDescription>(random, kinds);
  };
  const object = () => randomFields(random, level + 1);
  const choices: readonly (() => FieldDescription)[] =
    level < LAST_LEVEL && random() < 0.7
      ? [
          object,
          () => ({ '?': object() }),
          () => [object()],
          () => [object()],
          () => [[scalar()]],
          () => ({ '[*]': scalar() }),
          () => ({ '[*]': object() }),
        ]
      : [scalar, scalar, () => [scalar()]];
  return Object.fromEntries(
    Array.from({ length: 1 + randomInteger(random, 5) }, () => [
      pickFrom(random, FIELD_NAMES),
      pickFrom(random, choices)(),
    ]),
  );
}

/** A value the description allows. */
export function randomValue(
  random: Random,
  description: FieldDescription,
): unknown {
  if (typeof description === 'string') {
    const isEmpty = description.endsWith('?') && random() < 0.4;
    const kind = description.replace('?', '') as ScalarKind;
    return isEmpty ? null : pickFrom(random, VALUES[kind]);
  }
  if (isList(description)) {
    return Array.from({ length: randomInteger(random, 4) }, () =>
      randomValue(random, description[0]),
    );
  }
  const { '?': present, '[*]': values } = description;
  if (present !== undefined) {
    return random() < 0.3 ? null : randomValue(random, present);
  }
  const entries = values
    ? KEYS.slice(randomInteger(random, KEYS.length)).map(
        (key) => [key, values] as const,
      )
    : Object.entries(description);
  return Object.fromEntries(
    entries.map(([name, field]) => [name, randomValue(random, field)]),
  );
}

/** An object of the row, and what it is in, the nearest first. */
interface Place {
  readonly path: readonly PathStep[];
  readonly objects: readonly Fields[];
  readonly containers: readonly {
    readonly isList: boolean;
    readonly item: FieldDescription;
  }[];
}

function* placesIn(
  description: FieldDescription,
  value: unknown,
  place: Place,
): Generator<Place> {
  if (typeof description === 'string' || typeof value !== 'object' || !value) {
    return;
  }
  const { '?': present, '[*]': values } = description as Fields;
  if (present !== undefined) {
    yield* placesIn(present, value, place);
    return;
  }
  const item = isList(description) ? description[0] : values;
  if (item === undefined) {
    const objects = [description as Fields, ...place.objects];
    yield { ...place, objects };
    for (const [name, field] of Object.entries(description)) {
      const path = [...place.path, { kind: 'field', name } as const];
      yield* placesIn(field, (value as Data)[name], {
        ...place,
        path,
        objects,
      });
    }
    return;
  }
  const container = { isList: isList(description), item };
  const containers = [container, ...place.containers];
  for (const [key, entry] of Object.entries(value)) {
    const at = container.isList ? Number(key) : key;
    const path = [...place.path, { kind: 'entry', at } as const];
    yield* placesIn(item, entry, { ...place, path, containers });
  }
}

class Collector {
  readonly reads = noTexts();
  readonly walks = new Map<string, TextsByKind>();

  /** Every way to read something from a value written as `text`. */
  collect(text: string, description: FieldDescription, walk?: string): void {
    if (typeof description === 'string') {
      this.textsOf(walk)[description.replace('?', '') as ScalarKind].push(text);
      return;
    }
    const { '?': present, '[*]': values } = description as Fields;
    if (present !== undefined) {
      this.collect(text, present, walk);
      return;
    }
    const item = isList(description) ? description[0] : values;
    if (item === undefined) {
      this.collectFields(`${text}.`, description as Fields, walk);
      return;
    }
    const each = `${text}[*]`;
    this.collect(each, item, each);
    const keys = isList(description) ? ['[0]', '[-1]', '[1]'] : ['["k"]'];
    keys.forEach((key) => {
      this.collect(text + key, item, walk);
    });
    if (!isList(description)) {
      this.textsOf(each).text.push(`keys(${text})`);
    }
  }

  collectFields(prefix: string, fields: Fields, walk?: string): void {
    for (const [name, field] of Object.entries(fields)) {
      const text = pathText([{ kind: 'field', name }]);
      this.collect(prefix + text, field, walk);
    }
  }

  private textsOf(walk: string | undefined): TextsByKind {
    if (walk === undefined) {
      return this.reads;
    }
    const texts = this.walks.get(walk) ?? noTexts();
    this.walks.set(walk, texts);
    return texts;
  }
}

function collectAround(fields: Fields, place: Place): Collector {
  const collector = new Collector();
  collector.collectFields('@row.', fields);
  place.objects.forEach((object, level) => {
    collector.collectFields('@parent.'.repeat(level), object);
  });
  place.containers.forEach(({ isList: hasIndex, item }, level) => {
    const outer = '@outer.'.repeat(level);
    collector.reads.integer.push(`${outer}@count`);
    if (hasIndex) {
      collector.reads.integer.push(`${outer}@index`);
      collector.collect(`${outer}@prev`, item);
      collector.collect(`${outer}@next`, item);
    } else {
      collector.reads.text.push(`${outer}@key`);
    }
  });
  return collector;
}

export function randomSubject(random: Random): Subject {
  const fields = randomFields(random);
  const row = randomValue(random, fields) as Data;
  const start = { path: [], objects: [], containers: [] };
  const place = pickFrom(random, [...placesIn(fields, row, start)]);
  const { reads, walks } = collectAround(fields, place);
  const field = pathText([...place.path, { kind: 'field', name: 'total' }]);
  return { fields, row, field, reads, walks };
}

const failing = () => {
  throw new RangeError('hostile');
};

class Inherited {
  readonly own = 1;
}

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
  () => 1.5,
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

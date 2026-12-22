import { describe, expect, it } from '@jest/globals';
import {
  compileRow,
  compile,
  dependencies,
  failedRead,
  fieldTypes,
  jsonValues,
  parse,
  pathText,
  type FieldDescription,
  type FormulaLimits,
  type PathStep,
  type RowDocument,
  type RowOutcome,
} from '../../index';
import { createRandom, pickFrom, type Random } from '../support/random';

type Fields = Readonly<Record<string, FieldDescription>>;
type Sources = Readonly<Record<string, string>>;
type Row = Readonly<Record<string, unknown>>;
type Computed = [string, Fields, Sources, Row, Row];
type NotThere = [string, Fields, Sources, Row];

const compiledIn = (
  fields: Fields,
  sources: Sources,
  limits?: Partial<FormulaLimits>,
) =>
  compileRow(
    new Map(Object.entries(sources)),
    (place) => fieldTypes(fields, place),
    { limits },
  );

function documentOf(fields: Fields, sources: Sources): RowDocument {
  const compiled = compiledIn(fields, sources);
  if (!compiled.ok) {
    throw new Error(compiled.problems[0]?.message);
  }
  return compiled.document;
}

const orderIn = (fields: Fields, sources: Sources) =>
  documentOf(fields, sources).order.join(' ');

const evaluated = (fields: Fields, sources: Sources, row: Row) =>
  documentOf(fields, sources).evaluate(row);

function problemsIn(
  fields: Fields,
  sources: Sources,
  limits?: Partial<FormulaLimits>,
): string[] {
  const compiled = compiledIn(fields, sources, limits);
  return compiled.ok
    ? []
    : compiled.problems.map(({ place, reason }) => `${place}: ${reason}`);
}

const errorsOf = ({ failures }: RowOutcome) =>
  failures.map(({ place, reason }) => `${place}: ${reason}`);

function stepsOf(place: string): readonly PathStep[] {
  const parsed = parse(place);
  const found = parsed.ok ? dependencies(parsed.tree) : parsed;
  return found.ok ? (found.reads[0]?.steps ?? []) : [];
}

/** What is in the row at a place of the schema, by path. */
function valuesAt(
  [step, ...rest]: readonly PathStep[],
  value: unknown,
  taken: readonly PathStep[] = [],
): [path: string, value: unknown][] {
  if (!step) {
    return [[pathText(taken), value]];
  }
  const container = value as Row;
  if (step.kind === 'field') {
    return valuesAt(rest, container[step.name], [...taken, step]);
  }
  return Object.keys(container).flatMap((key) => {
    const at = Array.isArray(container) ? Number(key) : key;
    return valuesAt(rest, container[key], [...taken, { kind: 'entry', at }]);
  });
}

/** Each value of the finished row is what its formula gives by itself over that row. */
function expectAgreement(fields: Fields, sources: Sources, row: unknown) {
  for (const [place, source] of Object.entries(sources)) {
    const compiled = compile(source, fieldTypes(fields, place));
    for (const [path, value] of valuesAt(stepsOf(place), row)) {
      const outcome =
        compiled.ok && compiled.formula.evaluate(jsonValues(row, path));

      expect({ sources, path, outcome }).toEqual({
        sources,
        path,
        outcome: { ok: true, value },
      });
    }
  }
}

const NUMBERS = {
  n: 'number',
  a: 'number',
  b: 'number',
  c: 'number',
  d: 'number',
} as const;

const ITEMS = {
  rate: 'number',
  total: 'number',
  items: [{ n: 'number', v: 'number', w: 'number' }],
} as const;

const DAYS = {
  days: [
    {
      start: 'number',
      end: 'number',
      lines: [{ n: 'number', sum: 'number' }],
    },
  ],
} as const;

const items = (...numbers: number[]) => numbers.map((n) => ({ n }));

describe('the formulas of a row', () => {
  it.each<Computed>([
    ['nothing', NUMBERS, {}, { n: 1 }, {}],
    [
      'two apart',
      NUMBERS,
      { a: 'n + 1', b: 'n + 2' },
      { n: 1 },
      { a: 2, b: 3 },
    ],
    [
      'a chain, whatever is stored',
      NUMBERS,
      { a: 'b * 2', b: 'c * 2', c: 'n * 2' },
      { n: 1, a: 'old', b: 70, c: 70 },
      { a: 8, b: 4, c: 2 },
    ],
    [
      'an item that reads the row',
      ITEMS,
      { rate: '1 + 1', 'items[*].v': 'n * @row.rate' },
      { items: items(1, 2) },
      {
        rate: 2,
        items: [
          { n: 1, v: 2 },
          { n: 2, v: 4 },
        ],
      },
    ],
    [
      'a total of computed items',
      ITEMS,
      { total: 'sum(items[*].v)', 'items[*].v': 'n * 2' },
      { items: items(1, 2) },
      {
        total: 6,
        items: [
          { n: 1, v: 2 },
          { n: 2, v: 4 },
        ],
      },
    ],
    [
      'items read by an index',
      ITEMS,
      { total: 'items[-1].v + items[floor(rate)].v', 'items[*].v': 'n * 2' },
      { rate: 1, items: items(1, 2, 3) },
      {
        total: 10,
        items: [
          { n: 1, v: 2 },
          { n: 2, v: 4 },
          { n: 3, v: 6 },
        ],
      },
    ],
    [
      'a running total',
      ITEMS,
      { 'items[*].v': 'coalesce(@prev.v, 0) + n' },
      { items: items(1, 2, 3) },
      {
        items: [
          { n: 1, v: 1 },
          { n: 2, v: 3 },
          { n: 3, v: 6 },
        ],
      },
    ],
    [
      'a running total from the end',
      ITEMS,
      { 'items[*].v': 'coalesce(@next.v, 0) + n' },
      { items: items(1, 2, 3) },
      {
        items: [
          { n: 1, v: 6 },
          { n: 2, v: 5 },
          { n: 3, v: 3 },
        ],
      },
    ],
    [
      'a running total of two fields, and what reads it',
      ITEMS,
      {
        total: 'items[-1].v',
        'items[*].v': 'n + coalesce(@prev.w, 0) * 2',
        'items[*].w': 'v / 2',
      },
      { items: items(1, 2) },
      {
        total: 3,
        items: [
          { n: 1, v: 1, w: 0.5 },
          { n: 2, v: 3, w: 1.5 },
        ],
      },
    ],
    [
      'a running total of values that are no objects',
      { steps: ['integer'], last: 'integer' },
      { 'steps[*]': 'coalesce(@prev, 0) + @index', last: 'steps[-1]' },
      { steps: [5, 7, 9] },
      { steps: [0, 1, 3], last: 3 },
    ],
    [
      'a running total through the lists inside of items',
      DAYS,
      {
        'days[*].start': 'coalesce(@prev.end, 0)',
        'days[*].lines[*].sum': 'coalesce(@prev.sum, @parent.start) + n',
        'days[*].end': 'max(lines[*].sum)',
      },
      { days: [{ lines: items(1, 5) }, { lines: items(2) }] },
      {
        days: [
          {
            start: 0,
            end: 6,
            lines: [
              { n: 1, sum: 1 },
              { n: 5, sum: 6 },
            ],
          },
          { start: 6, end: 8, lines: [{ n: 2, sum: 8 }] },
        ],
      },
    ],
    [
      'a running total along the outer list',
      { a: [{ b: [{ v: 'integer' }] }] },
      { 'a[*].b[*].v': 'coalesce(@outer.@prev.b[@index].v, 0) + 1' },
      { a: [{ b: [{}, {}] }, { b: [{}] }] },
      { a: [{ b: [{ v: 1 }, { v: 1 }] }, { b: [{ v: 2 }] }] },
    ],
    [
      'a running total along the outer list from its end',
      { a: [{ b: [{ v: 'integer' }] }] },
      { 'a[*].b[*].v': 'coalesce(@outer.@next.b[@index].v, 0) + 1' },
      { a: [{ b: [{}, {}] }, { b: [{}] }] },
      { a: [{ b: [{ v: 2 }, { v: 1 }] }, { b: [{ v: 1 }] }] },
    ],
    [
      'nested lists, empty ones too',
      { a: [{ b: [{ c: 'integer' }] }] },
      { 'a[*].b[*].c': '@outer.@index * 10 + @index' },
      { a: [{ b: [{}, {}] }, { b: [] }, { b: [{}] }] },
      { a: [{ b: [{ c: 0 }, { c: 1 }] }, { b: [] }, { b: [{ c: 20 }] }] },
    ],
    [
      'the entries of a dictionary',
      {
        prices: { '[*]': { gross: 'number', net: 'number', key: 'text' } },
        total: 'number',
      },
      {
        total: 'sum(prices[*].net)',
        'prices[*].net': 'gross / 2',
        'prices[*].key': '@key',
      },
      { prices: { b: { gross: 2 }, 'a "b"': { gross: 4 } } },
      {
        total: 3,
        prices: {
          b: { gross: 2, net: 1, key: 'b' },
          'a "b"': { gross: 4, net: 2, key: 'a "b"' },
        },
      },
    ],
    [
      'names that are no plain words',
      { 'unit price': 'number', constructor: 'number' as const },
      { '`unit price`': 'constructor * 2', constructor: '1 + 1' },
      {},
      { 'unit price': 4, constructor: 2 },
    ],
  ])('should compute %s', (_name, fields, sources, row, values) => {
    const outcome = evaluated(fields, sources, row);

    expect(outcome).toEqual({ row: { ...row, ...values }, failures: [] });
    expectAgreement(fields, sources, outcome.row);
  });

  it.each<NotThere>([
    ['an object', { box: { v: 'integer' } }, { 'box.v': '1' }, {}],
    [
      'a null object',
      { box: { v: 'integer' } },
      { 'box.v': '1' },
      { box: null },
    ],
    ['a list', ITEMS, { 'items[*].v': '1.0' }, { items: { a: {} } }],
    ['an item', ITEMS, { 'items[*].v': '1.0' }, { items: [null, 5, []] }],
    [
      'a dictionary',
      { d: { '[*]': 'integer' } },
      { 'd[*]': '1' },
      { d: [1, 2] },
    ],
    [
      'an inherited object',
      { constructor: { name: 'text' as const } },
      { 'constructor.name': '"x"' },
      {},
    ],
  ])(
    'should be none where there is no such container: %s',
    (_name, fields, sources, row) => {
      expect(evaluated(fields, sources, row)).toEqual({
        row,
        failures: [],
      });
    },
  );

  it('should leave the row of the caller as it is, and share the rest', () => {
    const shared = Object.freeze({ n: 1 });
    const row = Object.freeze({
      items: Object.freeze([shared, shared]),
      other: Object.freeze({}),
    });
    const sources = { 'items[*].v': 'n + @index', 'items[*].w': '1 / 0' };
    const outcome = evaluated(ITEMS, sources, row);

    expect(shared).toEqual({ n: 1 });
    expect(outcome.row).toEqual({
      items: [
        { n: 1, v: 1, w: null },
        { n: 1, v: 2, w: null },
      ],
      other: {},
    });
    expect(outcome.row?.other).toBe(row.other);
  });

  it('should tell what each formula reads', () => {
    const { reads } = documentOf(ITEMS, {
      total: 'sum(items[*].v) * rate',
      ' items[*] . v ': 'n',
    });
    const places = [...reads].map(([place, all]) => [
      place,
      ...all.map((read) => read.place),
    ]);

    expect(places).toEqual([
      ['items[*].v', 'items[*].n'],
      ['total', 'items[*].v', 'rate'],
    ]);
  });

  it('should take types of any source, whatever it tells of the place', () => {
    const typesAt = (place: string) => ({
      typeOf: fieldTypes(ITEMS, place).typeOf,
    });
    const sources = new Map([
      ['items[*].v', 'w'],
      ['items[*].w', 'n'],
    ]);

    expect(compileRow(sources, typesAt)).toMatchObject({
      document: { order: ['items[*].w', 'items[*].v'] },
    });
  });

  it('should write nothing into what an object only inherits', () => {
    const inherited = { configurable: true, value: {} };
    Object.defineProperty(Object.prototype, 'box', inherited);
    try {
      const fields = { box: { v: 'integer' } } as const;

      expect(evaluated(fields, { 'box.v': '1' }, {}).row).toEqual({});
    } finally {
      delete (Object.prototype as { box?: unknown }).box;
    }
  });

  it('should keep the order it gives', () => {
    expect(Object.isFrozen(documentOf(NUMBERS, { a: 'n' }).order)).toBe(true);
  });
});

describe('the order of the formulas', () => {
  const sources = { d: 'n', a: 'c + b', c: 'b', b: 'n' };

  it('should have each formula after what it reads', () => {
    expect(orderIn(NUMBERS, sources)).toBe('b c a d');
    expect(
      orderIn(DAYS, {
        'days[*].end': 'max(lines[*].sum)',
        'days[*].lines[*].sum': '@parent.start + n',
        'days[*].start': 'coalesce(@prev.end, 0)',
      }),
    ).toBe('days[*].start days[*].lines[*].sum days[*].end');
  });

  it('should not depend on the order they are given in', () => {
    const reversed = Object.fromEntries(Object.entries(sources).reverse());

    expect(orderIn(NUMBERS, reversed)).toBe(orderIn(NUMBERS, sources));
  });
});

describe('random formulas that read one another', () => {
  const READS = {
    'days[*].start': [
      '@prev.start',
      '@prev.end',
      '@next.end',
      'end',
      '@row.total',
      'sum(lines[*].sum)',
      'sum(@prev.lines[*].sum)',
    ],
    'days[*].end': ['start', '@prev.end', 'max(lines[*].n)', 'lines[-1].sum'],
    'days[*].lines[*].sum': [
      'n',
      '@prev.sum',
      '@next.sum',
      '@parent.start',
      '@outer.@prev.end',
      '@row.days[0].start',
    ],
    total: ['sum(days[*].end)', 'days[0].start', 'sum(days[*].lines[*].sum)'],
  };
  const fields = { ...DAYS, total: 'number' } as const;
  const row = {
    days: [{ lines: items(1, 2) }, { lines: [] }, { lines: items(3, 4, 5) }],
  };
  const sourcesOf = (random: Random) =>
    Object.fromEntries(
      Object.entries(READS).map(([place, reads]) => {
        const chosen = [pickFrom(random, reads), pickFrom(random, reads)];
        const terms = chosen.map((read) => `coalesce(${read}, 1)`);
        return [place, terms.join(' + ')];
      }),
    );

  it('should be refused, or agree with one another in the finished row', () => {
    let accepted = 0;
    for (let seed = 1; seed <= 1_500; seed++) {
      const sources = sourcesOf(createRandom(seed));
      const compiled = compiledIn(fields, sources);
      if (compiled.ok) {
        const outcome = compiled.document.evaluate(row);
        accepted++;
        expect(outcome.failures).toEqual([]);
        expectAgreement(fields, sources, outcome.row);
      }
    }

    expect(accepted).toBeGreaterThan(300);
  });
});

describe('formulas that wait for one another', () => {
  it.each<[string, Fields, Sources, string[]]>([
    ['itself', NUMBERS, { a: 'a + 1' }, ['a']],
    [
      'a circle of three, but not its reader',
      NUMBERS,
      { a: 'b', b: 'c', c: 'a', d: 'a' },
      ['a', 'b', 'c'],
    ],
    ['two circles', NUMBERS, { a: 'b', b: 'a', c: 'd', d: 'c' }, [...'abcd']],
    [
      'the total of the list it is in',
      ITEMS,
      { total: 'sum(items[*].v)', 'items[*].v': '@row.total' },
      ['items[*].v', 'total'],
    ],
    [
      'the same through a running total',
      ITEMS,
      {
        total: 'sum(items[*].v)',
        'items[*].v': 'coalesce(@prev.v, 0) + @row.total',
      },
      ['items[*].v', 'total'],
    ],
    [
      'every item',
      ITEMS,
      { 'items[*].v': 'sum(@row.items[*].v)' },
      ['items[*].v'],
    ],
    ['one item', ITEMS, { 'items[*].v': '@row.items[0].v' }, ['items[*].v']],
    [
      'an item by its index, a neighbour too',
      ITEMS,
      { 'items[*].v': '@row.items[@index - 1].v' },
      ['items[*].v'],
    ],
    [
      'both neighbours',
      ITEMS,
      { 'items[*].v': 'coalesce(@prev.v, @next.v)' },
      ['items[*].v'],
    ],
    [
      'both neighbours through another field',
      ITEMS,
      { 'items[*].v': '@prev.w', 'items[*].w': '@next.v' },
      ['items[*].v', 'items[*].w'],
    ],
    [
      'a field of the same item beside a running total',
      ITEMS,
      { 'items[*].v': 'w + coalesce(@prev.v, 0)', 'items[*].w': 'v' },
      ['items[*].v', 'items[*].w'],
    ],
    [
      'both ways in the list inside of a running total',
      DAYS,
      {
        'days[*].start': '@prev.end',
        'days[*].lines[*].sum': '@prev.sum + @next.sum + @parent.start',
        'days[*].end': 'sum(lines[*].sum)',
      },
      ['days[*].lines[*].sum'],
    ],
  ])('should be refused for %s', (_name, fields, sources, places) => {
    expect(problemsIn(fields, sources)).toEqual(
      places.map((place) => `${place}: cycle`),
    );
  });

  it('should be named, and shown where one reads the next', () => {
    expect(compiledIn(NUMBERS, { a: '1 + b', b: 'a' })).toEqual({
      ok: false,
      problems: [
        {
          place: 'a',
          reason: 'cycle',
          message: 'The fields depend on one another, a -> b -> a: `b`',
          offset: 4,
        },
        {
          place: 'b',
          reason: 'cycle',
          message: 'The fields depend on one another, a -> b -> a: `a`',
          offset: 0,
        },
      ],
    });
    expect(compiledIn(NUMBERS, { a: 'n + a' })).toMatchObject({
      problems: [{ message: 'The field depends on itself: `a`', offset: 4 }],
    });
  });

  it('should be shown where it is read also in a long circle', () => {
    const names = Array.from({ length: 500 }, (_, index) => `f${index}`);
    const fields = Object.fromEntries(names.map((name) => [name, 'number']));
    const sources = Object.fromEntries(
      names.map((name, index) => [name, names[(index + 1) % 500] ?? '']),
    );
    const compiled = compiledIn(fields as Fields, sources);

    expect(compiled.ok || compiled.problems[0]?.message).toMatch(/…: `f1`$/);
  });
});

describe('a formula that cannot be computed', () => {
  it('should fail its readers with the cause, and no one else', () => {
    const outcome = evaluated(
      NUMBERS,
      { a: 'n / 0', b: 'a + 1', c: 'coalesce(b, 0)', d: 'n' },
      { n: 1 },
    );
    const cause = { place: 'a', reason: 'division-by-zero' };
    const upstream = (place: string, read: string, offset: number) => ({
      place,
      reason: 'upstream',
      message: `The value read is itself an error: \`${read}\``,
      offset,
      cause,
    });

    expect(outcome).toEqual({
      row: { n: 1, a: null, b: null, c: null, d: 1 },
      failures: [
        { ...cause, message: 'Division by zero: `n / 0`', offset: 2 },
        upstream('b', 'a', 0),
        upstream('c', 'b', 9),
      ],
    });
  });

  it.each<[string, FieldDescription, object, string]>([
    ['item', [{ n: 'number', v: 'number' }], items(1, 0), 'items[1].v'],
    [
      'key',
      { '[*]': { n: 'number', v: 'number' } },
      { a: { n: 1 }, 'b "c"': { n: 0 } },
      String.raw`items["b \"c\""].v`,
    ],
  ])('should be named by its %s', (_name, type, given, place) => {
    const outcome = evaluated(
      { total: 'number', items: type },
      { total: 'sum(items[*].v)', 'items[*].v': '1 / n' },
      { items: given },
    );

    expect(outcome.row?.total).toBeNull();
    expect(outcome.failures).toMatchObject([
      { place, reason: 'division-by-zero' },
      { place: 'total', reason: 'upstream', cause: { place } },
    ]);
  });

  it('should end a running total', () => {
    const sources = { 'items[*].v': 'coalesce(@prev.v, 0) + 1 / n' };

    expect(
      errorsOf(evaluated(ITEMS, sources, { items: items(1, 0, 1) })),
    ).toEqual(['items[1].v: division-by-zero', 'items[2].v: upstream']);
  });

  it('should pass on the cause that the row came with', () => {
    const sources = { b: 'a', c: 'b' };
    const causes = (a: unknown) =>
      evaluated(NUMBERS, sources, { a }).failures.map(({ cause }) => cause);

    expect(causes(failedRead('elsewhere'))).toEqual(['elsewhere', 'elsewhere']);
    expect(causes(failedRead())).toEqual([
      undefined,
      { place: 'b', reason: 'upstream' },
    ]);
  });

  it('should tell of data of another kind only where it is read', () => {
    const sources = { b: 'a + 1', c: 'n + 1' };

    expect(errorsOf(evaluated(NUMBERS, sources, { a: 'x', n: 1 }))).toEqual([
      'b: data-mismatch',
    ]);
  });
});

describe('formulas that are refused', () => {
  it.each<[string, Fields, Sources, string[]]>([
    [
      'all that is wrong, by place',
      NUMBERS,
      { d: 'c', c: 'd', b: 'n +', a: 'x + y' },
      [
        'a: unknown-field',
        'a: unknown-field',
        'b: syntax',
        'c: cycle',
        'd: cycle',
      ],
    ],
    [
      'a value of another kind than the field',
      { a: 'integer', b: 'text?' },
      { a: '1 / 2', b: '1' },
      ['a: type-mismatch', 'b: type-mismatch'],
    ],
    [
      'a place that is no field with a value',
      { list: ['number'], o: { v: 'number' }, u: 'unsupported' },
      { list: '1', none: '1', 'o.v.x': '1', o: '1', u: '1', __proto__x: '1' },
      ['__proto__x', 'list', 'none', 'o', 'o.v.x', 'u'].map(
        (place) => `${place}: invalid-input`,
      ),
    ],
    [
      'a place in a row and not in the schema',
      { l: ['number'], d: { '[*]': 'number' } },
      { 'l[0]': '1', 'd["k"]': '1', 'l[n]': '1' },
      ['d["k"]', 'l[0]', 'l[n]'].map((place) => `${place}: invalid-input`),
    ],
    [
      'what is no place',
      NUMBERS,
      { '': '1', '@row.a': '1', 'a +': '1' },
      ['', '@row.a', 'a +'].map((place) => `${place}: invalid-input`),
    ],
    [
      'one place written twice',
      NUMBERS,
      { a: '1', ' a': '2' },
      ['a: invalid-input'],
    ],
  ])('should have %s', (_name, fields, sources, problems) => {
    expect(problemsIn(fields, sources)).toEqual(problems);
  });

  it('should be told of up to a hundred problems', () => {
    const names = Array.from({ length: 101 }, (_, index) => `f${index}`);
    const fields = Object.fromEntries(names.map((name) => [name, 'number']));
    const sources = Object.fromEntries(names.map((name) => [name, 'x']));

    expect(problemsIn(fields as Fields, sources)).toHaveLength(100);
  });
});

describe('arguments of any kind', () => {
  const throwing = () => {
    throw new Error('secret');
  };
  const hostile = new Proxy({}, { get: throwing, ownKeys: throwing });
  const junk = [null, undefined, 5, 'ab', {}, [], ['1'], hostile, throwing];

  it.each(junk)('should not make `compileRow` throw: %#', (given) => {
    const sources = new Map([['a', 'n']]);
    const typesAt = (place: string) => fieldTypes(NUMBERS, place);
    const reasonsOf = (...args: unknown[]) => {
      const outcome = compileRow(...(args as Parameters<typeof compileRow>));
      return outcome.ok ? [] : outcome.problems.map(({ reason }) => reason);
    };
    const isEmpty = Array.isArray(given) && given.length === 0;

    expect(reasonsOf(given, typesAt)).toEqual(isEmpty ? [] : ['invalid-input']);
    expect(reasonsOf(sources, given)).toEqual(['invalid-input']);
    expect(reasonsOf(sources, () => given)).toEqual(['invalid-input']);
    expect(reasonsOf(sources, typesAt, { limits: given })).toEqual(
      given === undefined || isEmpty || Object.is(given, junk[4])
        ? []
        : ['invalid-input'],
    );
    expect(reasonsOf(new Map([['a', given]]), typesAt)).toHaveLength(1);
    expect(reasonsOf(new Map([[given, '1']]), typesAt)).toEqual([
      'invalid-input',
    ]);
  });

  it('should tell of the whole call without a place', () => {
    const outcome = compileRow({ a: '1' } as never, () => fieldTypes(NUMBERS));

    expect(outcome).toEqual({
      ok: false,
      problems: [
        {
          reason: 'invalid-input',
          message: 'The formulas must be a map from places to texts',
          offset: 0,
        },
      ],
    });
  });

  it('should tell of a row that is none without a place', () => {
    expect(documentOf(NUMBERS, { a: 'n' }).evaluate([] as never)).toEqual({
      row: null,
      failures: [
        {
          reason: 'invalid-input',
          message: 'The row must be a plain object',
          offset: 0,
        },
      ],
    });
  });

  it.each(junk)('should not make `evaluate` throw: %#', (given) => {
    const { evaluate } = documentOf(ITEMS, { 'items[*].v': 'n' });
    const isObject = Object.is(given, junk[4]);
    const reason = 'undefined: invalid-input';

    expect(errorsOf(evaluate(given as never))).toEqual(
      isObject ? [] : [reason],
    );
    expect(evaluate({ items: [given] })).toHaveProperty('failures');
    expect(errorsOf(evaluate({}, { limits: given } as never))).toEqual(
      given === undefined || isObject || (Array.isArray(given) && !given.length)
        ? []
        : [reason],
    );
  });
});

describe('the limits of a row', () => {
  const LONG = 'k'.repeat(320);

  const compiled = (sources: Sources, limits: Partial<FormulaLimits>) =>
    problemsIn({ ...NUMBERS, [LONG]: 'number' }, sources, limits);

  const evaluate = (limits: Partial<FormulaLimits>) =>
    documentOf(ITEMS, {
      'items[*].v': 'n * 2',
      total: 'sum(items[*].v)',
    }).evaluate({ items: items(1, 2, 3) }, { limits });

  it('should bound the number of formulas', () => {
    const sources = { a: 'n', b: 'a' };

    expect(compiled(sources, { rowFormulas: 2 })).toEqual([]);
    expect(compiled(sources, { rowFormulas: 1 })).toEqual(['undefined: limit']);
  });

  it('should bound the characters of all the formulas and their places', () => {
    const sources = { a: 'n', b: 'a + 1' };

    expect(compiled(sources, { rowSourceLength: 8 })).toEqual([]);
    expect(compiled(sources, { rowSourceLength: 7 })).toEqual([
      'undefined: limit',
    ]);
  });

  it('should bound the number of values', () => {
    expect(errorsOf(evaluate({ rowValues: 4 }))).toEqual([]);
    expect(evaluate({ rowValues: 3 })).toEqual({
      row: null,
      failures: [
        {
          reason: 'limit',
          message: 'The row exceeds the limit `rowValues` of 3',
          offset: 0,
        },
      ],
    });
  });

  it.each<[string, Sources, number]>([
    ['each step of a check as 30', { a: '1.0' }, 31],
    ['the reads too', { a: 'n' }, 32],
    ['a long name', { a: LONG }, 52],
    ['a read of another formula, in each part', { a: 'n', b: 'a' }, 65],
  ])('should charge a compilation for %s', (_name, sources, work) => {
    expect(compiled(sources, { rowWork: work })).toEqual([]);
    expect(compiled(sources, { rowWork: work - 1 })).toEqual([
      'undefined: limit',
    ]);
  });

  it.each<[string, Sources, Row, number]>([
    ['the row', {}, { a: 1, b: 2 }, 20],
    ['a value: its place, itself and the formula', { total: '1.0' }, {}, 20],
    [
      'items and what they hold, deeper ones more',
      { 'items[*].v': '1.0' },
      { items: items(1) },
      64,
    ],
    [
      'no item twice',
      { 'items[*].v': '1.0', 'items[*].w': '1.0' },
      { items: items(1) },
      107,
    ],
    ['a failure', { total: '1 / 0' }, {}, 173],
    [
      'a failure with a long place',
      { 'd[*]': '1 / 0' },
      { d: { [LONG]: 0 } },
      234,
    ],
  ])('should charge an evaluation for %s', (_name, sources, row, rowWork) => {
    const fields = { ...ITEMS, d: { '[*]': 'number' } } as const;
    const { evaluate: within } = documentOf(fields, sources);

    expect(within(row, { limits: { rowWork } }).row).not.toBeNull();
    expect(within(row, { limits: { rowWork: rowWork - 1 } })).toMatchObject({
      row: null,
      failures: [
        {
          message: `The row exceeds the limit \`rowWork\` of ${rowWork - 1}`,
        },
      ],
    });
  });

  it('should stop a formula at what is left for the row', () => {
    let read = 0;
    const list = new Proxy(Array<number>(100_000).fill(1), {
      get: (target, key) => {
        read++;
        return Reflect.get(target, key) as unknown;
      },
    });
    const fields = { list: ['number'], a: 'number' } as const;
    const { evaluate: within } = documentOf(fields, { a: 'sum(list[*])' });

    expect(within({ list }, { limits: { rowWork: 100 } }).row).toBeNull();
    expect(read).toBeLessThan(1_000);
  });

  it('should fail one formula that is over a limit for a formula', () => {
    expect(errorsOf(evaluate({ work: 9 }))).toEqual(['total: limit']);
    expect(compiled({ a: 'n+1', b: 'n' }, { sourceLength: 1 })).toEqual([
      'a: limit',
    ]);
    expect(
      problemsIn(ITEMS, { 'items[*].v': 'n' }, { fieldSegments: 2 }),
    ).toEqual(['items[*].v: limit']);
  });
});

describe('the time of a row', () => {
  /** Far above what is measured: tests share the machine. */
  const SLOW_MS = 1_500;
  const COUNT = 1_000;
  const names = Array.from({ length: COUNT }, (_, index) => `f${index}`);
  const typesOf = (type: FieldDescription) =>
    Object.fromEntries(names.map((name) => [name, type]));
  const sourcesOf = (sourceAt: (index: number) => string) =>
    Object.fromEntries(names.map((name, index) => [name, sourceAt(index)]));

  function endingInTime<Result>(measured: () => Result): Result {
    const startedAt = performance.now();
    const result = measured();

    expect(performance.now() - startedAt).toBeLessThan(SLOW_MS);
    return result;
  }

  it.each<[string, (index: number) => string, number]>([
    ['a chain', (index) => (index ? `f${index - 1}` : '1.0'), 0],
    ['one circle', (index) => `f${(index + 1) % COUNT}`, 100],
    ['unknown fields', () => Array(COUNT).fill('zz').join('+'), 1],
    ['short unknown fields', () => 'zz + zz', 100],
    ['texts that are no formulas', () => '1+'.repeat(4_999), 1],
    ['the longest formulas', () => Array(2_400).fill('1.0').join('+'), 1],
    [
      'reads of all before',
      (index) => ['1.0', ...names.slice(0, index)].join('+'),
      1,
    ],
  ])('should be bounded for a thousand of %s', (_name, sourceAt, count) => {
    const problems = endingInTime(() =>
      problemsIn(typesOf('number'), sourcesOf(sourceAt)),
    );

    expect(problems).toHaveLength(count);
  });

  it('should be bounded where there is nothing to compute', () => {
    const { evaluate } = documentOf(
      { a: [{ b: [typesOf('number')] }] },
      Object.fromEntries(names.map((name) => [`a[*].b[*].${name}`, '1.0'])),
    );
    const row = { a: Array.from({ length: 100_000 }, () => ({ b: [] })) };

    expect(errorsOf(endingInTime(() => evaluate(row)))).toEqual([
      'undefined: limit',
    ]);
  });

  /** One that is read further than it should be fails at once: a test never hangs. */
  function endless(most: number): unknown[] {
    let read = 0;
    return new Proxy(new Array<unknown>(4e9), {
      get: (list, key) => {
        read++;
        if (read > most) {
          throw new Error('Read too far');
        }
        return Reflect.get(list, key) as unknown;
      },
    });
  }

  it('should be bounded for a list longer than its items', () => {
    const { evaluate } = documentOf(ITEMS, { 'items[*].v': '1.0' });

    expect(errorsOf(evaluate({ items: endless(100) }))).toEqual([
      'undefined: limit',
    ]);
  });

  it.each<[string, number, Sources]>([
    ['values', 50_000, { 'items[*].v': 'n + 1' }],
    ['failures', 10_000, { 'items[*].v': 'n / 0' }],
  ])('should leave room for many %s', (_name, count, sources) => {
    const { evaluate } = documentOf(ITEMS, sources);
    const row = { items: Array.from({ length: count }, () => ({ n: 1 })) };

    expect(endingInTime(() => evaluate(row)).row).not.toBeNull();
  });

  it('should be bounded for failures of every item', () => {
    const { evaluate } = documentOf(ITEMS, { 'items[*].v': 'n / 0' });
    const row = { items: Array.from({ length: 49_000 }, () => ({ n: 1 })) };

    expect(errorsOf(endingInTime(() => evaluate(row)))).toEqual([
      'undefined: limit',
    ]);
  });

  it('should leave room for a large schema', () => {
    const large = names.slice(0, 300).map((name, index) => {
      const [one, other] = [`f${index - 1}`, `f${index - 2}`];
      const source = `round(coalesce(${one}, 0) * ${other} / 100, 2) + if(${one} > 10, f0, 0)`;
      return [name, index > 1 ? source : '1.0'];
    });

    expect(
      endingInTime(() =>
        problemsIn(typesOf('number'), Object.fromEntries(large) as Sources),
      ),
    ).toEqual([]);
  });
});

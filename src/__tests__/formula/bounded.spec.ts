import { describe, expect, it } from '@jest/globals';
import { treeOf } from '../support/tree-of';
import {
  check,
  compile,
  defaultLimits,
  dependencies,
  fieldTypes,
  jsonValues,
  parse,
  rename,
  run,
  type FieldDescription,
  type FormulaLimits,
  type LimitOptions,
  type Outcome,
  type Reason,
  type ValueSource,
} from '../../index';

/** Far above what is measured: tests share the machine. */
const SLOW_MS = 1_000;

function endingInTime<Result>(measured: () => Result): Result {
  const startedAt = performance.now();
  const result = measured();

  expect(performance.now() - startedAt).toBeLessThan(SLOW_MS);
  return result;
}

const times = <Item>(count: number, itemAt: (index: number) => Item): Item[] =>
  Array.from({ length: count }, (_, index) => itemAt(index));

const summed = (read: string, count: number) =>
  Array(count).fill(read).join('+');

const reasonOf = (outcome: {
  ok: boolean;
  reason?: unknown;
  problems?: readonly { reason: unknown }[];
}) => (outcome.ok ? 'ok' : (outcome.reason ?? outcome.problems?.[0]?.reason));

const messageOf = (outcome: Outcome<Reason>) =>
  outcome.ok ? '' : outcome.message;

/** Evaluates where the types are known, so that only the reads of the row are charged. */
function evaluated(
  source: string,
  fields: Readonly<Record<string, FieldDescription>>,
  rootData: object,
  field: string,
  limits: Partial<FormulaLimits> = {},
): Outcome {
  const place = field.replaceAll(/\["\w+"\]|\[\d+\]/g, '[*]');
  const compiled = compile(source, fieldTypes(fields, place));
  if (!compiled.ok) {
    throw new Error(compiled.problems[0]?.message);
  }
  return compiled.formula.evaluate(jsonValues({ rootData, field }), { limits });
}

/** The least work a formula can be computed with. */
function workOf(compute: (work: number) => { ok: boolean }): number {
  let [refused, passed] = [0, 1_000_000];
  while (passed - refused > 1) {
    const work = Math.floor((refused + passed) / 2);
    [refused, passed] = compute(work).ok ? [refused, work] : [work, passed];
  }
  return passed;
}

describe('the size of what is around the formula', () => {
  const fields = {
    items: ['integer'],
    d: { '[*]': { t: 'integer', a: [{ t: 'integer' }] } },
  } as const;
  const rowOf = (items: number, keys: number) => ({
    items: Array(items).fill(1),
    d: Object.fromEntries(
      times(keys, (index) => [`k${index}`, { t: 1, a: [{ t: 1 }] }]),
    ),
  });
  const workFor = (source: string, keys: number, field = 'd["k1"].t') =>
    workOf((work) =>
      evaluated(source, fields, rowOf(1, keys), field, { work }),
    );

  it.each([
    ['@count', 'd["k1"].t'],
    ['@outer.@count', 'd["k1"].a[0].t'],
  ])('should charge %s for every key once', (word, field) => {
    const once = workFor(word, 1_000, field) - workFor(word, 0, field);
    const again = workFor(`${word} + ${word}`, 1_000, field);

    expect(once).toBe(10_000);
    expect(again - workFor(word, 1_000, field)).toBeLessThan(10);
  });

  it('should list the keys once for all the reads', () => {
    const { items, d } = rowOf(20_000, 2_000);
    let listed = 0;
    const counted = new Proxy(d, {
      ownKeys: (target) => {
        listed++;
        return Reflect.ownKeys(target);
      },
    });
    const outcome = endingInTime(() =>
      evaluated(
        'sum(@row.items[*] * @count)',
        fields,
        { items, d: counted },
        'd["k1"].t',
      ),
    );

    expect(outcome).toEqual({ ok: true, value: 40_000_000 });
    expect(listed).toBe(1);
  });

  it('should stop at a small limit after one listing', () => {
    const outcome = endingInTime(() =>
      evaluated(
        'sum(@row.items[*] * @count)',
        fields,
        rowOf(3_000, 20_000),
        'd["k1"].t',
        { work: 10_000 },
      ),
    );

    expect(messageOf(outcome)).toBe(
      'The formula exceeds the limit `work` of 10000: `@count`',
    );
  });

  it('should charge `run` in the same way while it finds the types', () => {
    const options = { field: 'd["k1"].t', limits: { work: 5_000 } };
    const outcome = run(summed('@count', 100), rowOf(1, 1_000), options);

    expect(reasonOf(outcome)).toBe('limit');
  });

  it('should tell the size of now in the next evaluation', () => {
    const rootData = rowOf(1, 3);
    const values = jsonValues({ rootData, field: 'd["k1"].t' });
    const compiled = compile('@count', fieldTypes(fields, 'd[*].t'));
    const size = () => compiled.ok && compiled.formula.evaluate(values);

    expect(size()).toEqual({ ok: true, value: 3 });
    rootData.d['more'] = { t: 1, a: [] };
    expect(size()).toEqual({ ok: true, value: 4 });
  });

  it('should charge a host for the keys it lets the row list', () => {
    const charged: number[] = [];
    const values = jsonValues({ rootData: rowOf(1, 3), field: 'd["k1"].t' });
    const word = { kind: 'position', outer: 0, word: 'count' } as const;

    expect(values.read(word, (steps) => charged.push(steps))).toBe(3);
    expect(charged).toEqual([3, 30]);
    expect(values.read(word)).toBe(3);
  });
});

describe('two texts with a long common start', () => {
  it('should be compared only as far as the work allows', () => {
    const start = 'x'.repeat(4_096);
    const texts = { s: `${start}a`, t: `${start}b` };
    const passes = (work: number) => run('s < t', texts, { limits: { work } });

    expect(workOf(passes)).toBeGreaterThan(256);
    expect(reasonOf(passes(200))).toBe('limit');
  });
});

describe('the place of the formula', () => {
  it('should be found once for all the reads of an evaluation', () => {
    const asked: string[] = [];
    const values: ValueSource = {
      read: ({ kind }) => {
        asked.push(kind);
        return { x: 2, l: [1, 2, 3] };
      },
    };
    const types = fieldTypes({ x: 'integer', l: ['integer'] });
    const compiled = compile('sum(l[*] * x) + x + @row.x', types);

    expect(compiled.ok && compiled.formula.evaluate(values)).toEqual({
      ok: true,
      value: 16,
    });
    expect(asked).toEqual(['own', 'row']);
  });

  it('should be charged for its depth once', () => {
    const workAt = (depth: number, source: string) => {
      const wrap = (value: object) =>
        times(depth, () => 0).reduce<object>((inner) => ({ a: inner }), value);
      const fields = wrap({ x: 'integer' }) as Record<string, FieldDescription>;
      const field = `${'a.'.repeat(depth)}y`;
      return workOf((work) =>
        evaluated(source, fields, wrap({ x: 1 }), field, { work }),
      );
    };

    expect(workAt(50, 'x') - workAt(0, 'x')).toBe(50);
    expect(workAt(50, 'x + x') - workAt(0, 'x + x')).toBe(50);
  });

  it('should be read from the described types once', () => {
    let steps = 0;
    const inner = { x: 'integer', y: 'integer' } as const;
    const fields = {
      get a() {
        steps++;
        return inner;
      },
    };
    const outcome = compile(summed('x', 1_000), fieldTypes(fields, 'a.y'));

    expect(outcome.ok).toBe(true);
    expect(steps).toBeLessThan(5);
  });

  const deep = `${'b.'.repeat(64)}y`;
  const allowed = `${'b.'.repeat(63)}y`;
  const tree = treeOf('@row.a');
  const typesAt = (field: string) => ({
    field,
    typeOf: () => ({
      kind: 'object' as const,
      nullable: false,
      field: () => ({ kind: 'integer' as const, nullable: false }),
    }),
  });

  it.each<[string, (field: string, limits?: Partial<FormulaLimits>) => object]>(
    [
      [
        'compile',
        (field, limits) => compile('@row.a', typesAt(field), { limits }),
      ],
      ['check', (field, limits) => check(tree, typesAt(field), { limits })],
      [
        'dependencies',
        (field, limits) => dependencies(tree, field, { limits }),
      ],
      [
        'rename',
        (field, limits) => rename(tree, { field, moves: [] }, { limits }),
      ],
      [
        'rename, a move',
        (from, limits) =>
          rename(
            tree,
            { field: 'y', moves: [{ from: 'q', to: from }] },
            { limits },
          ),
      ],
      [
        'fieldTypes',
        (field, limits) =>
          compile('@row.a', {
            typeOf: fieldTypes({ a: 'integer' }, field, { limits }).typeOf,
          }),
      ],
      [
        'jsonValues',
        (field, limits) => {
          const values = jsonValues({ rootData: { a: 1 }, field, limits });
          const compiled = compile('@row.a', typesAt('y'));
          return compiled.ok ? compiled.formula.evaluate(values) : compiled;
        },
      ],
      ['run', (field, limits) => run('@row.a', { a: 1 }, { field, limits })],
    ],
  )('should have no more segments than allowed: %s', (_name, given) => {
    const outcomes = [
      given(allowed),
      given(deep),
      given(deep, { fieldSegments: 65 }),
      given('b.y', { fieldSegments: 1 }),
    ];

    expect(outcomes.map((outcome) => reasonOf(outcome as never))).toEqual([
      'ok',
      'limit',
      'ok',
      'limit',
    ]);
  });

  it('should be refused by a limit when it is too long to be read', () => {
    const outcome = dependencies(tree, 'b.'.repeat(6_000) + 'y');

    expect(outcome).toMatchObject({
      problems: [{ reason: 'limit', offset: 0 }],
    });
  });
});

describe('rename', () => {
  const tree = treeOf(summed('a', 2_000));
  const movesOf = (count: number) =>
    times(count, (index) => ({ from: `q${index}`, to: `r${index}` }));
  const renamed = (count: number, options?: LimitOptions) =>
    rename(tree, { field: 'y', moves: movesOf(count) }, options);

  it('should not look at every move for every read', () => {
    expect(endingInTime(() => renamed(5_000)).ok).toBe(true);
  });

  it('should refuse more moves than allowed', () => {
    const { moves } = defaultLimits;

    expect(renamed(3, { limits: { moves: 3 } }).ok).toBe(true);
    expect(reasonOf(renamed(4, { limits: { moves: 3 } }))).toBe('limit');
    expect(reasonOf(endingInTime(() => renamed(moves + 1)))).toBe('limit');
  });

  it('should rewrite a read inside of brackets once', () => {
    const nested = (name: string) =>
      `${name}[`.repeat(40) + '0' + ']'.repeat(40);
    const change = { field: 'y', moves: [{ from: 'a', to: 'b' }] };
    const outcome = rename(treeOf(nested('a')), change, {
      limits: { work: 1_000 },
    });

    expect(outcome).toMatchObject({ ok: true, tree: { source: nested('b') } });
  });

  it('should charge the reads and the moves', () => {
    const work = (reads: number, moves: number) =>
      workOf((limit) =>
        rename(
          treeOf(summed('a', reads)),
          { field: 'y', moves: movesOf(moves) },
          { limits: { work: limit } },
        ),
      );
    const least = work(1, 1);

    expect(work(1, 10) - least).toBe(9 * 24);
    expect(work(11, 1) - least).toBe(10 * 12);
    expect(work(11, 10) - least).toBe(9 * 24 + 10 * 12);
  });

  it('should stop before it builds a text that is too long', () => {
    const to = 'x'.repeat(9_000);
    const outcome = endingInTime(() =>
      rename(tree, { field: 'y', moves: [{ from: 'a', to }] }),
    );

    expect(outcome).toMatchObject({
      ok: false,
      problems: [{ reason: 'limit', offset: 0 }],
    });
  });
});

describe('the limits of a call', () => {
  const answering = (name: string, ...answers: unknown[]) => {
    let asked = 0;
    const limits = Object.defineProperty({}, name, {
      enumerable: true,
      get: () => answers[Math.min(asked++, answers.length - 1)],
    });
    return { limits };
  };
  const row = { l: Array(100).fill(1) };

  it('should be read once', () => {
    const types = fieldTypes({ l: ['integer'] });
    const changing = () => answering('work', 10, Number.NaN);
    const long = `1${' '.repeat(100)}`;

    expect(reasonOf(run('sum(l[*])', row, changing()))).toBe('limit');
    expect(reasonOf(compile(summed('1', 20), types, changing()))).toBe('limit');
    expect(reasonOf(parse(long, answering('sourceLength', 5, Infinity)))).toBe(
      'limit',
    );
    expect(
      reasonOf(compile(long, types, answering('sourceLength', 200, Infinity))),
    ).toBe('ok');
  });

  it.each([Number.NaN, -1, 0, 1.5, Infinity, '5', null, undefined, {}])(
    'should not be %p',
    (work) => {
      const options = { limits: { work } } as unknown as LimitOptions;

      expect(reasonOf(run('1', {}, options))).toBe('invalid-input');
    },
  );

  it('should not be found on a prototype', () => {
    const limits = Object.create({ work: 1 }) as object;

    expect(run('1 + 1', {}, { limits })).toEqual({ ok: true, value: 2 });
  });

  it.each<[keyof FormulaLimits, number]>([
    ['sourceLength', 5],
    ['treeNodes', 2],
    ['nestingDepth', 1],
  ])('should hold for a tree parsed before: %s', (name, limit) => {
    const tree = treeOf('((a + a))');
    const options = { limits: { [name]: limit } };
    const change = { field: 'y', moves: [{ from: 'a', to: 'b' }] };
    const types = fieldTypes({ a: 'integer' });

    expect(reasonOf(check(tree, types, options))).toBe('limit');
    expect(reasonOf(dependencies(tree, 'y', options))).toBe('limit');
    expect(reasonOf(rename(tree, change, options))).toBe('limit');
    expect(reasonOf(check(tree, types))).toBe('ok');
  });
});

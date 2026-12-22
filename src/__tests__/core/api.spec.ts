import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from '@jest/globals';
import {
  check,
  defaultLimits,
  evaluate,
  fieldTypes,
  jsonValues,
  parse,
  run,
  type CheckOutcome,
  type FormulaTree,
  type Place,
  type TypedFormula,
  type TypeSource,
  type ValueSource,
} from '../../core';
import { FormulaCache } from '../../core/formula-cache';

function treeOf(source: string): FormulaTree {
  const outcome = parse(source);
  if (!outcome.ok) {
    throw new Error(outcome.problems[0]?.message);
  }
  return outcome.tree;
}

function typedOf(source: string, types: TypeSource): TypedFormula {
  const outcome = check(treeOf(source), types);
  if (!outcome.ok) {
    throw new Error(outcome.problems[0]?.message);
  }
  return outcome.typed;
}

const reasonsOf = (outcome: CheckOutcome) =>
  outcome.ok ? [] : outcome.problems.map(({ reason }) => reason);

const noFields = fieldTypes({});
const noData = jsonValues({ rootData: {} });

const failing = () => {
  throw new Error('hostile');
};

const HOSTILE_ARGUMENTS: readonly (readonly [string, unknown])[] = [
  ['undefined', undefined],
  ['null', null],
  ['a number', 5],
  ['text', 'a'],
  ['an array', []],
  ['a function', failing],
  ['a symbol', Symbol('a')],
  ['a class instance', new Date(0)],
  ['a proxy that throws', new Proxy({}, { get: failing, has: failing })],
  [
    'a proxy that hides its prototype',
    new Proxy({}, { getPrototypeOf: failing, ownKeys: failing }),
  ],
];

describe('check', () => {
  it('should tell the kind of the result and whether it may be null', () => {
    const types = fieldTypes({ n: 'number', s: 'string?', nothing: 'number?' });

    expect(typedOf('n + 1', types)).toMatchObject({
      kind: 'number',
      nullable: false,
    });
    expect(typedOf('s + n', types)).toMatchObject({
      kind: 'string',
      nullable: true,
    });
    expect(typedOf('null', types)).toMatchObject({
      kind: 'null',
      nullable: true,
    });
    expect(typedOf('coalesce(s, "")', types).nullable).toBe(false);
  });

  it('should report every problem in the order of the text', () => {
    const outcome = check(treeOf('a + upper(1) * foo(2)'), noFields);

    expect(outcome).toEqual({
      ok: false,
      problems: [
        {
          reason: 'unknown-field',
          message: 'There is no such field: `a`',
          offset: 0,
        },
        {
          reason: 'type-mismatch',
          message: '`upper` takes text, this is a number: `1`',
          offset: 10,
        },
        {
          reason: 'unknown-function',
          message: 'There is no such function: `foo`',
          offset: 15,
        },
      ],
    });
  });

  it('should quote the fragment as written, shortened when long', () => {
    const [field] = [`x${'y'.repeat(200)}`];
    const outcome = check(treeOf(`1 + /${field}`), noFields);

    expect(outcome.ok ? '' : outcome.problems[0]?.message).toBe(
      `There is no such field: \`/x${'y'.repeat(78)}…\``,
    );
  });

  it('should ask the types of the caller about places', () => {
    const asked: Place[] = [];
    const types: TypeSource = {
      typeOf: (place) => {
        asked.push(place);
        return { kind: 'number', nullable: false };
      },
    };
    typedOf('a + /b + ../../c + ["d e"] + #parent.index + #root.length', types);

    expect(asked).toEqual([
      { origin: 'current', name: 'a' },
      { origin: 'root', name: 'b' },
      { origin: 'parent', levels: 2, name: 'c' },
      { origin: 'current', name: 'd e' },
      { origin: 'context', token: 'index', level: 1 },
      { origin: 'context', token: 'length', level: 'root' },
    ]);
  });

  it.each(HOSTILE_ARGUMENTS)('should refuse %s as a tree', (_name, tree) => {
    expect(reasonsOf(check(tree as FormulaTree, noFields))).toEqual([
      'invalid-input',
    ]);
  });

  it('should refuse a tree that did not come from parse', () => {
    const forged = { ...treeOf('1') } as FormulaTree;

    expect(reasonsOf(check(forged, noFields))).toEqual(['invalid-input']);
  });

  it.each(HOSTILE_ARGUMENTS)('should refuse %s as types', (_name, types) => {
    const outcome = check(treeOf('a'), types as TypeSource);

    expect(reasonsOf(outcome)).toEqual(['invalid-input']);
  });

  it.each([
    ['a failing one', { typeOf: failing }],
    ['one that gives a type without a kind', { typeOf: () => 5 }],
  ])('should refuse types from %s', (_name, types) => {
    const outcome = check(treeOf('a'), types as unknown as TypeSource);

    expect(outcome.ok).toBe(false);
  });

  it.each([
    ['an unknown kind', { a: 'date' }],
    ['a number', { a: 5 }],
    ['an empty list', { a: [] }],
    ['a class instance', { a: new Date(0) }],
  ])('should refuse fields described by %s', (_name, fields) => {
    const types = fieldTypes(fields as Parameters<typeof fieldTypes>[0]);

    expect(reasonsOf(check(treeOf('a[0]'), types))).toEqual(['invalid-input']);
  });

  it.each(['items[', 'items[x]', '.a', 'a..b', '[0]'])(
    'should refuse the path %s',
    (path) => {
      const types = fieldTypes({ items: [{ a: 'number' }] }, path);

      expect(reasonsOf(check(treeOf('a'), types))).toEqual(['invalid-input']);
    },
  );

  it('should not follow a type that never ends deeper than the limit', () => {
    const endless = {
      kind: 'array' as const,
      nullable: false,
      item: () => endless,
    };
    const source = `count(a${'[*]'.repeat(80)})`;
    const outcome = check(treeOf(source), { typeOf: () => endless });

    expect(reasonsOf(outcome)).toEqual(['limit']);
  });
});

describe('evaluate', () => {
  const typed = typedOf('a * 2', fieldTypes({ a: 'number?' }));

  it('should read the values of the caller', () => {
    const values: ValueSource = {
      read: (place) => (place.origin === 'current' ? 21 : undefined),
    };

    expect(evaluate(typed, values)).toEqual({ ok: true, value: 42 });
  });

  it('should take one typed formula over many rows', () => {
    const results = [1, null, 3].map((a) =>
      evaluate(typed, jsonValues({ rootData: { a } })),
    );

    expect(results).toEqual([
      { ok: true, value: 2 },
      { ok: true, value: null },
      { ok: true, value: 6 },
    ]);
  });

  it('should never put a value of the row into a message', () => {
    const outcome = evaluate(typed, jsonValues({ rootData: { a: 'secret' } }));

    expect(outcome).toEqual({
      ok: false,
      reason: 'type-mismatch',
      message: 'The value in the data is not a number: `a`',
      offset: 0,
    });
  });

  it.each(HOSTILE_ARGUMENTS)(
    'should refuse %s as a formula',
    (_name, given) => {
      expect(evaluate(given as TypedFormula, noData)).toMatchObject({
        ok: false,
        reason: 'invalid-input',
      });
    },
  );

  it.each(HOSTILE_ARGUMENTS)('should refuse %s as values', (_name, values) => {
    expect(evaluate(typed, values as ValueSource)).toMatchObject({
      ok: false,
      reason: 'invalid-input',
    });
  });

  it('should return a failure of the values as an error', () => {
    expect(evaluate(typed, { read: failing })).toEqual({
      ok: false,
      reason: 'invalid-input',
      message: 'The given arguments could not be read: `a`',
      offset: 0,
    });
  });

  it('should return an error when the caller has exhausted the stack', () => {
    const endless = (): unknown => endless();

    expect(evaluate(typed, { read: endless })).toMatchObject({
      ok: false,
      reason: 'limit',
    });
  });
});

describe('run', () => {
  it.each(HOSTILE_ARGUMENTS.filter(([name]) => name !== 'text'))(
    'should refuse %s as the text',
    (_name, source) => {
      expect(run(source as string, {})).toMatchObject({
        ok: false,
        reason: 'invalid-input',
      });
      expect(parse(source as string).ok).toBe(false);
    },
  );

  it.each(HOSTILE_ARGUMENTS)('should refuse %s as data', (_name, data) => {
    const outcome = run('a', data as Record<string, unknown>);

    expect(outcome.ok).toBe(false);
  });

  it.each(HOSTILE_ARGUMENTS)(
    'should never throw for options %s',
    (_n, given) => {
      const options = given as Parameters<typeof run>[2];

      expect(() => run('a', { a: 1 }, options)).not.toThrow();
      expect(() => run('#index', { a: 1 }, options)).not.toThrow();
    },
  );

  it('should refuse a current item that is not an object', () => {
    const options = { itemData: 5 };

    expect(run('a', { a: 1 }, options)).toMatchObject({
      reason: 'invalid-input',
    });
  });

  it('should give one problem, the first in the text', () => {
    expect(run('b + c', { a: 1 })).toMatchObject({
      reason: 'unknown-field',
      offset: 0,
    });
  });

  it('should take the type of a list from its first item that is not null', () => {
    const rows = [{ x: null }, {}, { x: 2 }, { x: 3 }];

    expect(run('sum(l[*].x)', { l: rows })).toEqual({ ok: true, value: 5 });
    expect(run('sum(l[*].x)', { l: [{ x: null }] })).toEqual({
      ok: true,
      value: 0,
    });
    expect(run('sum(l)', { l: [1, 'a'] })).toMatchObject({
      reason: 'type-mismatch',
    });
  });

  it('should take data that is null everywhere for any kind', () => {
    const data = { nothing: null };

    expect(run('nothing.x[0] + 1', data)).toEqual({ ok: true, value: null });
    expect(run('upper(nothing)', data)).toEqual({ ok: true, value: null });
    expect(run('sum(nothing)', data)).toEqual({ ok: true, value: null });
    expect(run('isnull(nothing)', data)).toEqual({ ok: true, value: true });
  });

  it('should charge the check and the evaluation to one budget', () => {
    const data = { l: [...Array<null>(20).fill(null), 1] };

    expect(run('sum(l)', data, { limits: { work: 200 } }).ok).toBe(true);
    expect(run('sum(l)', data, { limits: { work: 80 } })).toMatchObject({
      reason: 'limit',
    });
  });
});

describe('limits', () => {
  it('should name the limit and its value', () => {
    const limits = { sourceLength: 3 };

    expect(parse('1 + 1', { limits })).toEqual({
      ok: false,
      problems: [
        {
          reason: 'limit',
          message: 'The formula exceeds the limit `sourceLength` of 3',
          offset: 0,
        },
      ],
    });
  });

  it('should be the documented ones by default', () => {
    expect(defaultLimits).toEqual({
      sourceLength: 10_000,
      nestingDepth: 64,
      treeNodes: 5_000,
      stringLength: 1_000_000,
      work: 1_000_000,
      cachedFormulas: 1_000,
      cachedSource: 400_000,
    });
    expect(Object.isFrozen(defaultLimits)).toBe(true);
  });

  it.each([
    ['NaN', { work: Number.NaN }],
    ['a negative number', { work: -1 }],
    ['zero', { treeNodes: 0 }],
    ['a fraction', { stringLength: 1.5 }],
    ['infinity', { work: Infinity }],
    ['undefined', { work: undefined }],
    ['null', { work: null }],
    ['text', { work: '10' }],
    ['more nesting than the parser has', { nestingDepth: 201 }],
    ['an unknown name', { wrok: 10 }],
    ['an inherited name', { constructor: 10 }],
    ['not an object', 5],
    ['null instead of limits', null],
  ])('should refuse %s', (_name, limits) => {
    const options = { limits } as Parameters<typeof parse>[1];

    expect(reasonsOf(check(treeOf('1'), noFields, options))).toEqual([
      'invalid-input',
    ]);
    expect(parse('1', options).ok).toBe(false);
    expect(run('1', {}, options).ok).toBe(false);
    expect(evaluate(typedOf('1', noFields), noData, options)).toMatchObject({
      reason: 'invalid-input',
    });
  });

  it('should hold for a formula remembered under wider ones', () => {
    const source = '1 + 2 + 3 + 4 + 5 + 6';

    expect(run(source, {}).ok).toBe(true);
    expect(run(source, {}, { limits: { treeNodes: 5 } })).toMatchObject({
      reason: 'limit',
    });
  });
});

describe('a parsed tree', () => {
  it('should not be changeable', () => {
    const tree = treeOf('max(a, 1)');
    const { root } = tree;

    expect(Object.isFrozen(tree)).toBe(true);
    expect(Object.isFrozen(root)).toBe(true);
    expect(
      root.type === 'CallExpression' && Object.isFrozen(root.arguments),
    ).toBe(true);
  });
});

describe('what run remembers', () => {
  it('should not keep a row in memory', async () => {
    setFlagsFromString('--expose-gc');
    const collectGarbage = runInNewContext('gc') as () => void;
    const source =
      'sum(l[*].x * l[*].x) + sum(d{*}) + max(o.p, first(l).x) + (o.p > 1 ? l[0].x : -o.p)';
    const runOverNewRow = () => {
      const row = { l: [{ x: 1 }], d: { a: 1 }, o: { p: 2 } };
      expect(run(source, row)).toEqual({ ok: true, value: 5 });
      return new WeakRef(row);
    };
    const row = runOverNewRow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    collectGarbage();

    expect(row.deref()).toBeUndefined();
  });
});

describe('the cache of run', () => {
  const limitsOf = (changes: Partial<typeof defaultLimits>) => ({
    ...defaultLimits,
    ...changes,
  });

  it('should give the same tree for the same text', () => {
    const cache = new FormulaCache();

    expect(cache.get('1 + 1', defaultLimits)).toBe(
      cache.get('1 + 1', defaultLimits),
    );
    expect(cache.size).toEqual({ formulas: 1, source: 5 });
  });

  it('should forget the formula not used for the longest time', () => {
    const cache = new FormulaCache();
    const limits = limitsOf({ cachedFormulas: 2 });
    const first = cache.get('1', limits);
    const second = cache.get('2', limits);
    cache.get('1', limits);
    cache.get('3', limits);

    expect(cache.get('1', limits)).toBe(first);
    expect(cache.get('2', limits)).not.toBe(second);
    expect(cache.size.formulas).toBe(2);
  });

  it('should be bounded by the size of the texts too', () => {
    const cache = new FormulaCache();
    const limits = limitsOf({ cachedSource: 100 });
    for (let i = 10; i < 60; i++) {
      cache.get(`"${'a'.repeat(16)}${i}"`, limits);
    }

    expect(cache.size).toEqual({ formulas: 5, source: 100 });

    cache.get(`"${'a'.repeat(200)}"`, limits);

    expect(cache.size).toEqual({ formulas: 0, source: 0 });
  });

  it('should not keep what cannot be parsed', () => {
    const cache = new FormulaCache();

    expect(() => cache.get('1 +', defaultLimits)).toThrow();
    expect(cache.size.formulas).toBe(0);
  });
});

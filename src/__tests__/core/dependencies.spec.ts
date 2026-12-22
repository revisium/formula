import { describe, expect, it } from '@jest/globals';
import {
  check,
  dependencies,
  fieldTypes,
  matchesPath,
  parse,
  type FormulaTree,
  type Read,
} from '../../core';

function treeOf(source: string): FormulaTree {
  const parsed = parse(source);
  if (!parsed.ok) {
    throw new Error(parsed.problems[0]?.message);
  }
  return parsed.tree;
}

function readsOf(source: string, currentPath?: string): readonly Read[] {
  const outcome = dependencies(treeOf(source), currentPath);
  if (!outcome.ok) {
    throw new Error(outcome.problems[0]?.message);
  }
  return outcome.reads;
}

const field = (name: string) => ({ kind: 'field', name });
const at = (index: number | null) => ({ kind: 'index', index });
const items = { kind: 'items' };
const values = { kind: 'values' };

describe('dependencies', () => {
  it.each<[string, object, object[], boolean]>([
    ['price', { kind: 'current' }, [field('price')], false],
    ['["unit-price"]', { kind: 'current' }, [field('unit-price')], false],
    ['/config.tax', { kind: 'root' }, [field('config'), field('tax')], false],
    ['../../a', { kind: 'parent', levels: 2 }, [field('a')], false],
    [
      'items[0].price',
      { kind: 'current' },
      [field('items'), at(0), field('price')],
      false,
    ],
    ['items[-1]', { kind: 'current' }, [field('items'), at(-1)], false],
    ['items[1.5]', { kind: 'current' }, [field('items'), at(null)], false],
    [
      'sum(items[*].price)',
      { kind: 'current' },
      [field('items'), items, field('price')],
      true,
    ],
    [
      'max(prices{*}.amount)',
      { kind: 'current' },
      [field('prices'), values, field('amount')],
      true,
    ],
    [
      '@prev.v',
      { kind: 'context', token: 'prev', level: 0 },
      [field('v')],
      false,
    ],
    [
      '@parent.next["v"][0]',
      { kind: 'context', token: 'next', level: 1 },
      [field('v'), at(0)],
      false,
    ],
    ['#index', { kind: 'context', token: 'index', level: 0 }, [], false],
    [
      '#root.length',
      { kind: 'context', token: 'length', level: 'root' },
      [],
      false,
    ],
    [
      'first(items).price',
      { kind: 'current' },
      [field('items'), at(0), field('price')],
      false,
    ],
    [
      'LAST(LAST(m))[0].x',
      { kind: 'current' },
      [field('m'), at(-1), at(-1), at(0), field('x')],
      false,
    ],
    [
      'first(first(o[*].l)).x',
      { kind: 'current' },
      [field('o'), items, field('l'), at(0), field('x')],
      true,
    ],
    [
      'first(items[*].size).w',
      { kind: 'current' },
      [field('items'), items, field('size'), field('w')],
      true,
    ],
  ])(
    'should tell where %s starts and goes',
    (source, origin, steps, isMany) => {
      expect(readsOf(source)).toEqual([
        expect.objectContaining({ origin, steps, isMany }),
      ]);
    },
  );

  it('should not depend on the spelling', () => {
    const [plain] = readsOf('a.b[0]');
    const [spelled] = readsOf(`[ 'a' ][ "b" ] [ 0 ]`);

    expect({ ...spelled, start: 0, end: 0 }).toEqual({
      ...plain,
      start: 0,
      end: 0,
    });
  });

  it('should list every read in the order of the text, with its place', () => {
    const source = 'if(#first, 0, @prev.v) + items[ i + /n ].x * items[0].x';
    const found = readsOf(source).map(({ start, end }) =>
      source.slice(start, end),
    );

    expect(found).toEqual([
      '#first',
      '@prev.v',
      'items[ i + /n ].x',
      'i',
      '/n',
      'items[0].x',
    ]);
  });

  it.each([
    ['1 + 2'],
    ['"a" + true'],
    ['upper("a")'],
    ['price()'],
    ['#prev + @index + @now'],
  ])('should find none in %s', (source) => {
    expect(readsOf(source)).toEqual([]);
  });

  it('should look into what cannot be typed', () => {
    const texts = (source: string) =>
      readsOf(source).map(({ field: place }) => place);

    expect(texts('(a + b).c')).toEqual(['a', 'b']);
    expect(texts('upper(a).b[c]')).toEqual(['a', 'c']);
    expect(texts('o.f(a)')).toEqual(['o.f', 'a']);
  });

  it.each<[string, string, string | undefined, string | undefined]>([
    ['price', '', 'price', 'price'],
    ['price', 'items[2]', 'items[2].price', 'items[*].price'],
    ['price', 'items[*]', 'items[*].price', 'items[*].price'],
    ['size.w', 'items[2]', 'items[2].size.w', 'items[*].size.w'],
    ['../tax', 'items[2]', 'tax', 'tax'],
    ['../id', 'orders[1].lines[2]', 'orders[1].id', 'orders[*].id'],
    ['../../id', 'orders[1].lines[2]', 'id', 'id'],
    ['../../../id', 'orders[1].lines[2]', undefined, undefined],
    ['../x', 'm[0][1]', 'x', 'x'],
    ['/items[0].v', 'items[2]', 'items[0].v', 'items[*].v'],
    ['/items[-1].v', 'items[2]', 'items[-1].v', 'items[*].v'],
    ['/items[i].v + 0', 'items[2]', 'items[*].v', 'items[*].v'],
    ['@prev.v', 'items[2]', 'items[1].v', 'items[*].v'],
    ['@next.v', 'items[2]', 'items[3].v', 'items[*].v'],
    ['@prev.v', 'items[0]', undefined, 'items[*].v'],
    ['@prev.v', 'items[*]', 'items[*].v', 'items[*].v'],
    ['@parent.prev.v', 'a[3].b[2].c', 'a[2].v', 'a[*].v'],
    ['@root.next.v', 'a[3].b[2].c', 'a[4].v', 'a[*].v'],
    ['@prev', 'm[0][1]', 'm[0][0]', 'm[*][*]'],
    ['@parent.prev', 'm[1][1]', 'm[0]', 'm[*]'],
    ['@prev.v', '', undefined, undefined],
    ['@parent.prev.v', 'items[2]', undefined, undefined],
    ['#index', 'items[2]', undefined, undefined],
    ['["a.b"]["c[0]"]', '', '["a.b"]["c[0]"]', '["a.b"]["c[0]"]'],
    ['["a b"]["unit-price"]', '', 'a b.unit-price', 'a b.unit-price'],
  ])('should lead %s at %j to %s, a place of %s', (source, at, path, place) => {
    expect(readsOf(source, at)[0]).toMatchObject({
      ...(path !== undefined && { path }),
      ...(place !== undefined && { field: place }),
    });
    expect(readsOf(source, at)[0]?.path).toBe(path);
    expect(readsOf(source, at)[0]?.field).toBe(place);
  });

  it('should take a checked formula too', () => {
    const checked = check(treeOf('a + 1'), fieldTypes({ a: 'number' }));
    const outcome = dependencies(checked.ok ? checked.typed : treeOf('b'));

    expect(outcome).toMatchObject({ ok: true, reads: [{ path: 'a' }] });
  });

  it.each([null, undefined, 1, 'a', {}, []])(
    'should refuse %j as a tree',
    (tree) => {
      expect(dependencies(tree as unknown as FormulaTree)).toMatchObject({
        ok: false,
        problems: [{ reason: 'invalid-input' }],
      });
    },
  );

  it.each(['items[', 'items[x]', '.a', 'a..b', '[0]', 'd{*}', 'a.', 1, null])(
    'should refuse the current path %j',
    (path) => {
      expect(dependencies(treeOf('a'), path as string)).toMatchObject({
        ok: false,
        problems: [{ reason: 'invalid-input' }],
      });
    },
  );
});

describe('matchesPath', () => {
  it.each([
    ['items[3].x', 'items[*].x'],
    ['items[*].x', 'items[*].x'],
    ['items[3].x', 'items[3].x'],
    ['items[3].x', 'items[-1].x'],
    ['d.key.x', 'd{*}.x'],
    ['["a"].b', 'a["b"]'],
  ])('should find %s at %s', (path, place) => {
    expect(matchesPath(path, place)).toBe(true);
  });

  it.each([
    ['items[3].x', 'items[*]'],
    ['items', 'items[*]'],
    ['items[3].x', 'items[2].x'],
    ['items[3].x', 'items[*].y'],
    ['["a.b"]', 'a.b'],
    ['items[', 'items['],
  ])('should not find %s at %s', (path, place) => {
    expect(matchesPath(path, place)).toBe(false);
  });
});

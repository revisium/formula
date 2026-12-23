import { describe, expect, it } from '@jest/globals';
import { treeOf } from '../support/tree-of';
import {
  compile,
  defaultLimits,
  dependencies,
  fieldTypes,
  pathText,
  placeSteps,
  typesOf,
  type FormulaTree,
  type PathStep,
  type Read,
  type ValueType,
} from '../../index';

function readsOf(source: string, field?: string): readonly Read[] {
  const outcome = dependencies(treeOf(source), field);
  if (!outcome.ok) {
    throw new Error(outcome.problems[0]?.message);
  }
  return outcome.reads;
}

const field = (name: string) => ({ kind: 'field', name });
const at = (key: number | string | null) => ({ kind: 'entry', at: key });
const each = { kind: 'each' };
const own = { kind: 'own' };

describe('dependencies', () => {
  it.each<[string, object, object[]]>([
    ['price', own, [field('price')]],
    ['`unit-price`', own, [field('unit-price')]],
    ['@row.config.tax', { kind: 'row' }, [field('config'), field('tax')]],
    ['@parent.@parent.a', { kind: 'parent', levels: 2 }, [field('a')]],
    ['items[0].price', own, [field('items'), at(0), field('price')]],
    ['items[-1]', own, [field('items'), at(-1)]],
    ['rates["USD"]', own, [field('rates'), at('USD')]],
    ['items[1 + 1]', own, [field('items'), at(null)]],
    ['sum(items[*].price)', own, [field('items'), each, field('price')]],
    ['keys(rates)', own, [field('rates')]],
    ['@prev.v', { kind: 'neighbour', outer: 0, offset: -1 }, [field('v')]],
    [
      '@outer.@next.v[0]',
      { kind: 'neighbour', outer: 1, offset: 1 },
      [field('v'), at(0)],
    ],
    ['@index', { kind: 'position', outer: 0, word: 'index' }, []],
    ['@outer.@key', { kind: 'position', outer: 1, word: 'key' }, []],
    [
      'count(@referrers(orders.lines[*].product)[*])',
      {
        kind: 'referrers',
        table: 'orders',
        path: [field('lines'), each, field('product')],
      },
      [each],
    ],
    [
      'count(@referrers(orders.customer, paid)[*])',
      {
        kind: 'referrers',
        table: 'orders',
        path: [field('customer')],
        sort: 'paid',
      },
      [each],
    ],
  ])('should tell where %s starts and goes', (source, origin, steps) => {
    expect(readsOf(source)).toEqual([
      expect.objectContaining({ origin, steps }),
    ]);
  });

  it('should list every read in the order of the text, with its place', () => {
    const source = '"{@prev.v}: {items[ i + @row.n ].x * `a b`[0]}" == t';
    const found = readsOf(source).map(({ start, end }) =>
      source.slice(start, end),
    );

    expect(found).toEqual([
      '@prev.v',
      'items[ i + @row.n ].x',
      'i',
      '@row.n',
      '`a b`[0]',
      't',
    ]);
  });

  it('should find none where nothing is read', () => {
    expect(readsOf('"a" == upper("{1 + 2}")')).toEqual([]);
  });

  it.each<[string, string, string | undefined, string | undefined]>([
    ['price', 'total', 'price', 'price'],
    ['price', 'items[2].total', 'items[2].price', 'items[*].price'],
    ['price', 'items[*].total', 'items[*].price', 'items[*].price'],
    ['w', 'items[2].size.area', 'items[2].size.w', 'items[*].size.w'],
    ['@parent.price', 'items[2].size.area', 'items[2].price', 'items[*].price'],
    ['@parent.tax', 'items[2].total', 'tax', 'tax'],
    ['@parent.id', 'orders[1].lines[2].t', 'orders[1].id', 'orders[*].id'],
    ['@parent.@parent.id', 'orders[1].lines[2].t', 'id', 'id'],
    [
      '@parent.@parent.@parent.id',
      'orders[1].lines[2].t',
      undefined,
      undefined,
    ],
    ['@row.items[0].v', 'items[2].t', 'items[0].v', 'items[*].v'],
    ['@row.items[-1].v', 'items[2].t', 'items[-1].v', 'items[*].v'],
    ['@row.items[i].v', 'items[2].t', 'items[*].v', 'items[*].v'],
    ['rates["USD"]', 't', 'rates["USD"]', 'rates[*]'],
    ['qty', 'stock["riga"].t', 'stock["riga"].qty', 'stock[*].qty'],
    ['@prev.v', 'items[2].t', 'items[1].v', 'items[*].v'],
    ['@next.v', 'items[2].t', 'items[3].v', 'items[*].v'],
    ['@prev.v', 'items[0].t', undefined, 'items[*].v'],
    ['@prev.v', 'items[*].t', 'items[*].v', 'items[*].v'],
    ['@outer.@prev.v', 'a[3].b[2].c.t', 'a[2].v', 'a[*].v'],
    ['@prev', 'm[0][1]', 'm[0][0]', 'm[*][*]'],
    ['@outer.@prev[0]', 'm[1][1]', 'm[0][0]', 'm[*][*]'],
    ['@prev.v', 't', undefined, undefined],
    ['@index', 'items[2].t', undefined, undefined],
    ['`a.b`.`c d`', 't', '`a.b`.`c d`', '`a.b`.`c d`'],
    ['@referrers(a.b)[0]', 't', undefined, undefined],
  ])(
    'should lead %s of %s to %s, a place of %s',
    (source, from, path, place) => {
      const [read] = readsOf(source, from);

      expect(read?.path).toBe(path);
      expect(read?.place).toBe(place);
    },
  );

  it('should come with a compiled formula', () => {
    const types = fieldTypes({ items: [{ a: 'number' }] }, 'items[*].b');
    const compiled = compile('a + 1', types);

    expect(compiled.ok && compiled.formula.reads).toMatchObject([
      { path: 'items[*].a', start: 0, end: 1 },
    ]);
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

  it.each([
    'items[',
    '.a',
    'a..b',
    '[0]',
    'a.',
    '',
    'a + b',
    '@row.a',
    1,
    null,
  ])('should refuse the field %j', (path) => {
    expect(dependencies(treeOf('a'), path as string)).toMatchObject({
      ok: false,
      problems: [{ reason: 'invalid-input' }],
    });
  });
});

describe('placeSteps', () => {
  const printedAgain = (place: string) => pathText(placeSteps(place) ?? []);

  it.each<[string, object[]]>([
    ['price', [field('price')]],
    ['lines[*].`unit price`', [field('lines'), each, field('unit price')]],
    ['rates["USD"][-1]', [field('rates'), at('USD'), at(-1)]],
    ['[*].name', [each, field('name')]],
    ['', []],
  ])('should read the steps of `%s`', (place, steps) => {
    expect(placeSteps(place)).toEqual(steps);
  });

  it.each([
    'a.',
    '.a',
    'a..b',
    'a[',
    'a + b',
    '5',
    ' ',
    '@row.a',
    '@parent.a',
    '@index',
    '@referrers(orders.customer)[*].amount',
  ])('should give nothing for `%s`, which is no place', (text) => {
    expect(placeSteps(text)).toBeUndefined();
  });

  it.each<[string, string, string | undefined]>([
    ['a field in backticks', '@parent.`unit price`', 'lines[*].total'],
    ['an item of a list that is the row', '@row[0].name', undefined],
    [
      'more steps than the place of a formula may have',
      `a${'.b'.repeat(defaultLimits.fieldSegments)}`,
      'total',
    ],
    [
      'a place longer than a formula may be',
      'a'.repeat(defaultLimits.sourceLength),
      `${'b'.repeat(100)}[*].total`,
    ],
  ])('should read back the place of a read: %s', (_name, source, from) => {
    const [read] = readsOf(source, from);

    expect(read?.place).toBeDefined();
    expect(printedAgain(read?.place ?? '')).toBe(read?.place);
  });

  it('should read back the places of the legs, the row as such too', () => {
    const text: ValueType = { kind: 'text', nullable: false };
    const tag: ValueType = {
      kind: 'object',
      nullable: false,
      field: () => text,
    };
    const tags: ValueType = {
      kind: 'dictionary',
      nullable: false,
      item: () => tag,
      outside: 'tags',
    };
    const referrers = (): ValueType => ({
      kind: 'list',
      nullable: false,
      item: () => ({ ...tag, field: () => tags }),
      outside: 'orders',
    });
    const compiled = compile(
      'count(@referrers(orders.customer)[*]) + count(@referrers(orders.customer)[0].`all tags`[*].name)',
      typesOf(tag, 'total', { referrers }),
    );
    const legs = compiled.ok
      ? compiled.formula.reads.flatMap((read) => read.legs ?? [])
      : [];
    const places = legs.map(({ place }) => place);

    expect(places).toEqual(['', '`all tags`', '[*].name']);
    expect(places.map(printedAgain)).toEqual(places);
  });

  it('should give steps of its own every time', () => {
    const steps = placeSteps('price') as PathStep[];
    steps.pop();

    expect(placeSteps('price')).toEqual([field('price')]);
  });
});

import { describe, expect, it } from '@jest/globals';
import { parseFormula } from '../../syntax/parser';
import { parseAs } from '../../context/renaming';
import { treeOf } from '../support/tree-of';
import {
  defaultLimits,
  dependencies,
  rename,
  type FieldMove,
  type FormulaTree,
} from '../../index';

type Moves = Readonly<Record<string, string>>;

const movesOf = (moves: Moves): FieldMove[] =>
  Object.entries(moves).map(([from, to]) => ({ from, to }));

/** The formula of a field after some places of the schema were moved. */
function renamed(
  source: string,
  field: string | undefined,
  moves: Moves,
): string {
  const outcome = rename(treeOf(source), { field, moves: movesOf(moves) });
  return outcome.ok
    ? outcome.tree.source
    : outcome.problems.map(({ reason }) => reason).join(' ');
}

describe('a field with another name', () => {
  it.each<[string, string, Moves, string]>([
    ['a + b * a', 'total', { a: 'x' }, 'x + b * x'],
    ['a.b + a', 'total', { a: 'x' }, 'x.b + x'],
    ['a.b + b', 'total', { 'a.b': 'a.c' }, 'a.c + b'],
    ['x.a.b', 'total', { 'x.a': 'x.c', x: 'y' }, 'x.c.b'],
    ['x.a.b', 'total', { x: 'y', 'x.a': 'y.c' }, 'y.c.b'],
    ['a + b', 'total', { a: 'b', b: 'a' }, 'b + a'],
    ['price * 2', 'total', { price: '`unit-price`' }, '`unit-price` * 2'],
    ['`x y` + 1', 'total', { '`x y`': 'z' }, 'z + 1'],
    ['a', 'total', { a: '`in`' }, '`in`'],
    ['sum(sum)', 'total', { sum: 'x' }, 'sum(x)'],
    ['"a {a} {"{a}"}"', 'total', { a: 'x' }, '"a {x} {"{x}"}"'],
    ['sum(items[*].p)', 'total', { items: 'lines' }, 'sum(lines[*].p)'],
    ['items[0].p', 'total', { 'items[*].p': 'items[*].q' }, 'items[0].q'],
    ['items[i].p', 'total', { i: 'j', items: 'l' }, 'l[j].p'],
    [
      'items[items[0].n].p',
      'total',
      { 'items[*].n': 'items[*].m' },
      'items[items[0].m].p',
    ],
    ['d[key].p', 'total', { 'd[*].p': 'd[*].q', key: 'k' }, 'd[k].q'],
    ['count(keys(d))', 'total', { d: 'e' }, 'count(keys(e))'],
    ['p', 'items[*].t', { 'items[*].p': 'items[*].q' }, 'q'],
    ['p', 'items[*].t', { p: 'q' }, 'p'],
    ['@row.config.tax', 'items[*].t', { 'config.tax': 'vat' }, '@row.vat'],
    ['p * @parent.rate', 'items[*].t', { rate: 'vat' }, 'p * @parent.vat'],
    [
      '@parent.@parent.a + @parent.b',
      'o[*].l[*].t',
      { a: 'x', 'o[*].b': 'o[*].y' },
      '@parent.@parent.x + @parent.y',
    ],
    ['p * @parent.rate', 'items[*].t', { items: 'l' }, 'p * @parent.rate'],
    ['@parent.items[0].p', 'items[*].t', { items: 'l' }, '@parent.l[0].p'],
    ['@prev.v', 'items[*].t', { 'items[*].v': 'items[*].w' }, '@prev.w'],
    [
      '@outer.@next.id',
      'o[*].l[*].t',
      { 'o[*].id': 'o[*].key' },
      '@outer.@next.key',
    ],
    ['@outer.@prev + @index', 'm[*][*]', { m: 'n' }, '@outer.@prev + @index'],
    ['w', 'items[*].size.area', { 'items[*].size.w': 'items[*].size.v' }, 'v'],
    [
      '@parent.size.w',
      'items[*].size.area',
      { 'items[*].size.w': 'items[*].size.v' },
      '@parent.size.v',
    ],
  ])('%s of %s', (source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
  });

  it('should keep the text the author wrote around it', () => {
    const source = ` sum( items[ * ].p\n* `.concat(`items[*] . q ) / 'n'`);

    expect(renamed(source, 'total', { n: 'x' })).toBe(source);
    expect(renamed(source, 'total', { 'items[*].p': 'items[*].x' })).toBe(
      ` sum( items[ * ].x\n* items[*] . q ) / 'n'`,
    );
  });
});

describe('a new name beside a word', () => {
  it.each<[string, string, Moves, string]>([
    ['not`x y`', 'total', { '`x y`': 'c' }, 'not c'],
    ['a or`x y`', 'total', { '`x y`': 'c' }, 'a or c'],
    ['`x y`or(a)', 'total', { '`x y`': 'flo' }, 'flo or(a)'],
    ['`x y`or a', 'total', { '`x y`': 'c' }, 'c or a'],
    ['`x y`and`x y`', 'total', { '`x y`': 'c' }, 'c and c'],
    ['not`x y`.b', 'total', { '`x y`.b': 'c' }, 'not c'],
    ['l[0]or`x`', 'total', { 'l[*]': 'c' }, 'c or`x`'],
    ['l[`a b`or`c d`]', 'total', { '`a b`': 'x', '`c d`': 'y' }, 'l[x or y]'],
    ['"{not`x y`}"', 'total', { '`x y`': 'c' }, '"{not c}"'],
    ['not@parent.b', 'o.p.y', { 'o.p': 'p' }, 'not@parent.o.b'],
    ['not@parent.b', 'o.p.y', { 'o.b': 'o.p.b' }, 'not@parent.p.b'],
    ['not`x y`', 'total', { '`x y`': '`z z`' }, 'not`z z`'],
    ['`x y`*2', 'total', { '`x y`': 'c' }, 'c*2'],
  ])('%s of %s', (source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
  });

  it.each([
    ['another name', 'notc', 'not c'],
    ['another function', 'floor(a)', 'flo or (a)'],
  ])('should never pass for %s', (_name, text, meant) => {
    const formula = parseFormula(meant, defaultLimits);

    expect(() => parseAs(formula, text, defaultLimits)).toThrow(
      'The formula cannot take the new names',
    );
    expect(parseAs(formula, meant, defaultLimits)).toEqual(formula);
  });
});

describe('a field in another place', () => {
  it.each<[string, string, string, Moves, string]>([
    ['into an object', 'price', 'total', { price: 'size.price' }, 'size.price'],
    ['out of an object', 'o.price', 'total', { 'o.price': 'price' }, 'price'],
    [
      'up from an item',
      'rate * 2',
      'items[*].t',
      { 'items[*].rate': 'rate' },
      '@parent.rate * 2',
    ],
    [
      'up two levels',
      'rate',
      'o[*].l[*].t',
      { 'o[*].l[*].rate': 'rate' },
      '@parent.@parent.rate',
    ],
    [
      'beside the formula',
      '@parent.rate',
      'o[*].l[*].t',
      { 'o[*].rate': 'o[*].l[*].rate' },
      'rate',
    ],
    [
      'out of a list read by index',
      'items[0].x',
      'total',
      { 'items[*].x': 'x' },
      'x',
    ],
    [
      'out of a list read whole',
      'sum(items[*].x)',
      'total',
      { 'items[*].x': 'x' },
      'unreachable',
    ],
    [
      'to another list',
      'sum(items[*].x)',
      'total',
      { 'items[*].x': 'lines[*].x' },
      'sum(lines[*].x)',
    ],
    ['into a list', 'x + 1', 'total', { x: 'items[*].x' }, 'unreachable'],
    [
      'from the current item to another list',
      'x',
      'items[*].t',
      { 'items[*].x': 'lines[*].x' },
      'unreachable',
    ],
    [
      'out of the list of a neighbour',
      '@prev.x',
      'items[*].t',
      { 'items[*].x': 'x' },
      'unreachable',
    ],
    [
      'within the item of a neighbour',
      '@prev.x',
      'items[*].t',
      { 'items[*].x': 'items[*].s.x' },
      '@prev.s.x',
    ],
  ])('%s', (_name, source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
  });
});

describe('the formula in another place', () => {
  it.each<[string, string, string, Moves, string]>([
    ['another name', 'a + b', 'total', { total: 'sum' }, 'a + b'],
    [
      'into an object',
      'a + @row.b',
      'total',
      { total: 'o.total' },
      '@parent.a + @row.b',
    ],
    [
      'beside what it reads',
      'o.a + b',
      'total',
      { total: 'o.total' },
      'a + @parent.b',
    ],
    [
      'out of an object',
      '@parent.a + b',
      'o.total',
      { 'o.total': 'total' },
      'a + o.b',
    ],
    [
      'out of a list',
      'a + @parent.b',
      'l[*].t',
      { 'l[*].t': 't' },
      'unreachable',
    ],
    [
      'into a list with what it reads',
      'a * b',
      't',
      { t: 'l[*].t', a: 'l[*].a' },
      'a * @parent.b',
    ],
    [
      'deeper, reading positions',
      '@index + @prev.v',
      'l[*].t',
      { 'l[*].t': 'l[*].m[*].t' },
      '@outer.@index + @outer.@prev.v',
    ],
    [
      'less deep, reading positions',
      '@outer.@index',
      'l[*].m[*].t',
      { 'l[*].m[*].t': 'l[*].t' },
      '@index',
    ],
    [
      'the list around it',
      'a + @index + @prev.a',
      'l[*].t',
      { l: 'o.k' },
      'a + @index + @prev.a',
    ],
    [
      'out of the list of its position',
      '@index',
      'l[*].t',
      { 'l[*].t': 't' },
      'unreachable',
    ],
  ])('%s', (_name, source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
  });
});

describe('a change that does not tell the field of the formula', () => {
  const table = {
    '@referrers(orders.customer)': '@referrers(purchases.customer)',
  };

  it.each<[string, string, Moves, string]>([
    [
      'a table',
      'sum(@referrers(orders.customer)[*].amount)',
      table,
      'sum(@referrers(purchases.customer)[*].amount)',
    ],
    [
      'a field of the rows that link here',
      'sum(@referrers(orders.customer)[*].amount)',
      {
        '@referrers(orders.customer)[*].amount':
          '@referrers(orders.customer)[*].total',
      },
      'sum(@referrers(orders.customer)[*].total)',
    ],
    [
      'a table beside fields of the row',
      'price*count(@referrers(orders.customer)[*]) + o.`a b`[ 0 ] + @row.c',
      table,
      'price*count(@referrers(purchases.customer)[*]) + o.`a b`[ 0 ] + @row.c',
    ],
    [
      'a table beside words about the place of the formula',
      '@parent.a + @prev.b + @index + count(@referrers(orders.customer)[*])',
      table,
      '@parent.a + @prev.b + @index + count(@referrers(purchases.customer)[*])',
    ],
    [
      'a table inside of the index of a field',
      'items[count(@referrers(orders.customer)[*])].price',
      table,
      'items[count(@referrers(purchases.customer)[*])].price',
    ],
  ])('should move %s', (_name, source, moves, expected) => {
    expect(renamed(source, undefined, moves)).toBe(expected);
  });

  it('should be refused when it moves a field of the row', () => {
    const moves = movesOf({ ...table, price: 'unitPrice' });

    expect(rename(treeOf('price'), { moves })).toEqual({
      ok: false,
      problems: [
        {
          reason: 'invalid-input',
          message:
            'To move fields of the row itself, the change must tell the `field` of the formula',
          offset: 0,
        },
      ],
    });
  });

  it('should give the same tree when nothing changes', () => {
    const tree = treeOf('price * 2');
    const outcome = rename(tree, { moves: movesOf(table) });

    expect(outcome.ok && outcome.tree).toBe(tree);
  });
});

describe('rename', () => {
  it('should give the same tree when nothing changes', () => {
    const tree = treeOf(' price*  @row.tax ');
    const outcome = rename(tree, {
      field: 'items[*].total',
      moves: movesOf({ price: 'cost', other: 'x', items: 'lines' }),
    });

    expect(outcome.ok && outcome.tree).toBe(tree);
  });

  it('should give a tree of its own text', () => {
    const outcome = rename(treeOf('price*2'), {
      field: 'total',
      moves: [{ from: 'price', to: '`unit-price`' }],
    });

    expect(outcome.ok && dependencies(outcome.tree)).toMatchObject({
      reads: [{ path: '`unit-price`', start: 0, end: 12 }],
    });
  });

  it('should tell every read that cannot follow, by the source given', () => {
    const outcome = rename(treeOf('a * 2 + a + b'), {
      field: 'items[*].total',
      moves: [{ from: 'items[*].a', to: 'lines[*].a' }],
    });

    expect(outcome).toEqual({
      ok: false,
      problems: [
        {
          reason: 'unreachable',
          message:
            'The field cannot be read in the same way at its new place: `a`',
          offset: 0,
        },
        expect.objectContaining({ offset: 8 }),
      ],
    });
  });

  it('should leave what is outside of the row', () => {
    const source = 'sum(@referrers(orders.customer)[*].a) + @parent.a';

    expect(renamed(source, 'total', { a: 'x', orders: 'y' })).toBe(source);
  });

  it.each<[string, string, Moves, string]>([
    [
      'a table',
      'count(@referrers(orders.customer)[*])',
      { '@referrers(orders.customer)': '@referrers(purchases.customer)' },
      'count(@referrers(purchases.customer)[*])',
    ],
    [
      'a link in a list',
      'count( @referrers( orders.lines[*].product )[*] )',
      {
        '@referrers(orders.lines[*].product)':
          '@referrers(orders.items[*].`the product`)',
      },
      'count( @referrers(orders.items[*].`the product`)[*] )',
    ],
    [
      'a field of the rows',
      '@referrers(orders.customer)[*].amount + @referrers(orders.customer)[ -1 ].amount',
      {
        '@referrers(orders.customer)[*].amount':
          '@referrers(orders.customer)[*].money.total',
      },
      '@referrers(orders.customer)[*].money.total + @referrers(orders.customer)[ -1 ].money.total',
    ],
    [
      'everything at once',
      'sum(@referrers(orders.customer, amount)[*].amount) + @referrers(orders.customer)[0].paid',
      {
        '@referrers(orders.customer)': '@referrers(sales.buyer)',
        '@referrers(orders.customer)[*].amount':
          '@referrers(sales.buyer)[*].total',
      },
      'sum(@referrers(sales.buyer, total)[*].total) + @referrers(sales.buyer)[0].paid',
    ],
    [
      'the field they are sorted by',
      '@referrers(orders.customer, `at time`)[-1].amount',
      {
        '@referrers(orders.customer)[*].`at time`':
          '@referrers(orders.customer)[*].at',
      },
      '@referrers(orders.customer, at)[-1].amount',
    ],
    [
      'only what is in the index',
      '@referrers(orders.customer)[a].b',
      { a: 'x', b: 'y', '@referrers(orders.owner)': '@referrers(z.owner)' },
      '@referrers(orders.customer)[x].b',
    ],
    [
      'a field behind a link',
      'customer.discount',
      { 'customer.discount': 'customer.rebate' },
      'customer.rebate',
    ],
    [
      'nothing of the row under a name like that',
      '`@referrers(a.b)` + count(@referrers(a.b)[*])',
      { '`@referrers(a.b)`': 'x' },
      'x + count(@referrers(a.b)[*])',
    ],
    [
      'to where they cannot be sorted by it',
      '@referrers(orders.customer, amount)[0].paid',
      {
        '@referrers(orders.customer)[*].amount':
          '@referrers(orders.customer)[*].money.amount',
      },
      'unreachable',
    ],
    [
      'to rows that are not the ones sorted',
      '@referrers(orders.customer, amount)[0].paid',
      {
        '@referrers(orders.customer)[*].amount':
          '@referrers(sales.customer)[*].amount',
      },
      'unreachable',
    ],
    [
      'to where all the rows would be needed',
      '@referrers(orders.customer)[0].paid',
      {
        '@referrers(orders.customer)[*].paid':
          '@referrers(orders.customer)[*].payments[*].paid',
      },
      'unreachable',
    ],
  ])(
    'should follow the rows that link here: %s',
    (_name, source, moves, expected) => {
      expect(renamed(source, 'total', moves)).toBe(expected);
    },
  );

  it('should keep to the limits', () => {
    const outcome = rename(
      treeOf('a + a'),
      { field: 'total', moves: [{ from: 'a', to: 'x'.repeat(100) }] },
      { limits: { sourceLength: 200 } },
    );

    expect(outcome).toMatchObject({ problems: [{ reason: 'limit' }] });
  });

  it('should follow the first of two moves of one place', () => {
    const moves = [
      { from: 'a', to: 'b' },
      { from: 'a', to: 'c' },
    ];
    const outcome = rename(treeOf('a'), { field: 'y', moves });

    expect(outcome).toMatchObject({ ok: true, tree: { source: 'b' } });
  });

  it('should show no place of a text that is not given back', () => {
    const change = {
      field: 'y',
      moves: movesOf({ a: 'a_much_longer_name', '`x y`': 'c.d' }),
    };
    const outcome = rename(treeOf('a or`x y`'), change, {
      limits: { treeNodes: 3 },
    });

    expect(outcome).toEqual({
      ok: false,
      problems: [
        {
          reason: 'limit',
          message: 'The formula exceeds the limit `treeNodes` of 3',
          offset: 0,
        },
      ],
    });
  });

  it('should take a path of the data for its place', () => {
    expect(
      renamed('a + @row.items[1].b', 'items[3].t', {
        'items[0].b': 'items[0].c',
      }),
    ).toBe('a + @row.items[1].c');
  });

  it.each<[string, unknown, unknown]>([
    ['tree', {}, { field: 'a', moves: [] }],
    ['change', treeOf('a'), null],
    ['field', treeOf('a'), { field: '', moves: [] }],
    ['field of null', treeOf('a'), { field: null, moves: [] }],
    ['field of a number', treeOf('a'), { field: 1, moves: [] }],
    ['moves', treeOf('a'), { field: 't', moves: 'a' }],
    ['move', treeOf('a'), { field: 't', moves: [null] }],
    ['from', treeOf('a'), { field: 't', moves: [{ from: 'a[', to: 'b' }] }],
    ['to', treeOf('a'), { field: 't', moves: [{ from: 'a', to: '' }] }],
    ...[
      ['@referrers(a.b)', 'c'],
      ['c', '@referrers(a.b)'],
      ['@referrers(a.b, c)', '@referrers(a.b, d)'],
      ['@referrers(a.b)', '@referrers(a.b, d)'],
      ['@row', 'a'],
    ].map(([from, to]): [string, unknown, unknown] => [
      `move of ${from} to ${to}`,
      treeOf('a'),
      { field: 't', moves: [{ from, to }] },
    ]),
  ])('should refuse a wrong %s', (_name, tree, change) => {
    expect(
      rename(tree as FormulaTree, change as Parameters<typeof rename>[1]),
    ).toMatchObject({ ok: false, problems: [{ reason: 'invalid-input' }] });
  });
});

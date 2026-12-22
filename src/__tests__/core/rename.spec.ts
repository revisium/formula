import { describe, expect, it } from '@jest/globals';
import {
  dependencies,
  parse,
  print,
  rename,
  type FieldMove,
  type FormulaTree,
} from '../../core';

function treeOf(source: string): FormulaTree {
  const parsed = parse(source);
  if (!parsed.ok) {
    throw new Error(`${source}: ${parsed.problems[0]?.message}`);
  }
  return parsed.tree;
}

type Moves = Readonly<Record<string, string>>;

const movesOf = (moves: Moves): FieldMove[] =>
  Object.entries(moves).map(([from, to]) => ({ from, to }));

/** The formula of a field after some places of the schema were moved. */
function renamed(source: string, field: string, moves: Moves): string {
  const outcome = rename(treeOf(source), { field, moves: movesOf(moves) });
  return outcome.ok
    ? print(outcome.tree)
    : outcome.problems.map(({ reason }) => reason).join(' ');
}

describe('the defects of the rename before', () => {
  it.each<[string, string, string, Moves, string]>([
    [
      'a root path became a division',
      'p * /config.tax',
      'items[*].total',
      { 'config.tax': 'config.vat' },
      'p * /config.vat',
    ],
    [
      'an index became a wildcard',
      'items[0].p * 2',
      'total',
      { 'items[*].p': 'items[*].q' },
      'items[0].q * 2',
    ],
    [
      'a neighbour was forgotten',
      'if(#first, 0, @prev.v)',
      'items[*].total',
      { 'items[*].v': 'items[*].w' },
      'if(#first, 0, @prev.w)',
    ],
    [
      'a name became a subtraction',
      'price * 2',
      'total',
      { price: 'unit-price' },
      '["unit-price"] * 2',
    ],
    [
      'control characters of a text were lost',
      'a + "v\t|\n"',
      'total',
      { a: 'z' },
      'z + "v\t|\n"',
    ],
    [
      'a small number got an exponent',
      'a * 0.0000001',
      'total',
      { a: 'z' },
      'z * 0.0000001',
    ],
    [
      'a large number got an exponent',
      'a * 1000000000000000000000',
      'total',
      { a: 'z' },
      'z * 1000000000000000000000',
    ],
    [
      'a called expression lost its brackets',
      '(a ? 1 : upper)("q")',
      'total',
      { a: 'z' },
      '(z ? 1 : upper)("q")',
    ],
    [
      'a quoted name was not found',
      "['x y'] + 1",
      'total',
      { 'x y': 'z' },
      'z + 1',
    ],
    [
      'a quoted name after another was not found',
      "o['x y'] + 1",
      'total',
      { 'o["x y"]': 'o.z' },
      'o.z + 1',
    ],
    [
      'a name with a quote was not found',
      '["q\\"r"] + 1',
      'total',
      { 'q"r': 'z' },
      'z + 1',
    ],
    [
      'a name looked like a path',
      '["a\\"][\\"b"] + 1',
      'total',
      { '["a"]["b"]': 'z' },
      '["a\\"][\\"b"] + 1',
    ],
    [
      'an inherited name was taken for a move',
      'constructor + valueOf + toString',
      'total',
      {},
      'constructor + valueOf + toString',
    ],
  ])('%s', (_defect, source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
  });
});

describe('a field with another name', () => {
  it.each<[string, string, Moves, string]>([
    ['a + b * a', 'total', { a: 'x' }, 'x + b * x'],
    ['a.b + a', 'total', { a: 'x' }, 'x.b + x'],
    ['a.b + b', 'total', { 'a.b': 'a.c' }, 'a.c + b'],
    ['a["b"].c', 'total', { a: 'x' }, 'x["b"].c'],
    ['x.a.b', 'total', { 'x.a': 'x.c', x: 'y' }, 'x.c.b'],
    ['x.a.b', 'total', { x: 'y', 'x.a': 'x.c' }, 'x.c.b'],
    ['a + b', 'total', { a: 'b', b: 'a' }, 'b + a'],
    ['sum(items[*].p)', 'total', { items: 'lines' }, 'sum(lines[*].p)'],
    ['items[i].p', 'total', { i: 'j', items: 'l' }, 'l[j].p'],
    [
      'items[items[0].n].p',
      'total',
      { 'items[*].n': 'items[*].m' },
      'items[items[0].m].p',
    ],
    ['max(d{*}.p)', 'total', { 'd{*}.p': 'd{*}.q' }, 'max(d{*}.q)'],
    ['d.key.p', 'total', { 'd{*}.p': 'd{*}.q' }, 'd.key.q'],
    [
      'first(items).p',
      'total',
      { 'items[*].p': 'items[*].q' },
      'first(items).q',
    ],
    [
      'last(items[*].s).w',
      'total',
      { 'items[*].s': 'items[*].t' },
      'last(items[*].t).w',
    ],
    ['sum(price)', 'total', { sum: 'x' }, 'sum(price)'],
    ['["a"](1)', 'total', { a: 'sum' }, '["sum"](1)'],
    ['a', 'total', { a: 'true' }, '["true"]'],
    ['o.a', 'total', { 'o.a': 'o.null' }, 'o["null"]'],
    ['o.a', 'total', { 'o.a': 'o["x.y"]' }, 'o["x.y"]'],
    ['/a', 'total', { a: 'x y' }, '/["x y"]'],
    ['a', 'total', { a: '1st' }, '["1st"]'],
    ['/a', 'total', { a: '1st' }, '/1st'],
    ['a', 'total', { a: 'say "\\"' }, '["say \\"\\\\\\""]'],
    [
      'price * 2',
      'items[*].total',
      { 'items[*].price': 'items[*].cost' },
      'cost * 2',
    ],
    ['price * 2', 'items[*].total', { price: 'cost' }, 'price * 2'],
    ['price * ../rate', 'items[*].total', { rate: 'vat' }, 'price * ../vat'],
    [
      '../../a + ../b',
      'o[*].l[*].t',
      { a: 'x', 'o[*].b': 'o[*].y' },
      '../../x + ../y',
    ],
    [
      'price * ../rate',
      'items[*].total',
      { items: 'lines' },
      'price * ../rate',
    ],
    [
      '../items[0].price',
      'items[*].total',
      { items: 'lines' },
      '../lines[0].price',
    ],
    [
      '@parent.prev.id',
      'o[*].l[*].t',
      { 'o[*].id': 'o[*].key' },
      '@parent.prev.key',
    ],
    [
      '@root.next.id',
      'o[*].l[*].t',
      { 'o[*].id': 'o[*].key' },
      '@root.next.key',
    ],
    [
      '@prev["v"].x',
      'items[*].t',
      { 'items[*].v': 'items[*].a-b' },
      '@prev["a-b"].x',
    ],
    ['@parent.prev + #index', 'm[*][*].t', { m: 'n' }, '@parent.prev + #index'],
  ])('%s of %s', (source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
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
      '../rate * 2',
    ],
    [
      'up two levels',
      'rate',
      'o[*].l[*].t',
      { 'o[*].l[*].rate': 'rate' },
      '../../rate',
    ],
    [
      'beside a parent',
      '../rate',
      'o[*].l[*].t',
      { 'o[*].rate': 'o[*].l[*].rate' },
      'rate',
    ],
    ['from the root path', '/a.b', 'items[*].t', { 'a.b': 'c' }, '/c'],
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
    [
      'out of the closed walk',
      'first(items[*].s.a).b',
      'total',
      { 'items[*].s.a': 'items[*].a' },
      'first(items[*]).a.b',
    ],
  ])('%s', (_name, source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
  });
});

describe('the formula in another place', () => {
  it.each<[string, string, string, Moves, string]>([
    ['another name', 'a + b', 'total', { total: 'sum' }, 'a + b'],
    ['into an object', 'a + /b', 'total', { total: 'o.total' }, '../a + /b'],
    [
      'beside what it reads',
      'o.a + b',
      'total',
      { total: 'o.total' },
      'a + ../b',
    ],
    [
      'out of an object',
      '../a + b',
      'o.total',
      { 'o.total': 'total' },
      'a + o.b',
    ],
    ['out of a list', 'a + ../b', 'l[*].t', { 'l[*].t': 't' }, 'unreachable'],
    [
      'out of a list, reading the root',
      '../b',
      'l[*].t',
      { 'l[*].t': 't' },
      'b',
    ],
    [
      'with what it reads',
      'a + ../b',
      'o.t',
      { 'o.t': 't', 'o.a': 'a' },
      'a + b',
    ],
    [
      'into a list with what it reads',
      'a * b',
      't',
      { t: 'l[*].t', a: 'l[*].a' },
      'a * ../b',
    ],
    [
      'deeper, reading positions',
      '#index + @prev.v',
      'l[*].t',
      { 'l[*].t': 'l[*].m[*].t' },
      '#parent.index + @parent.prev.v',
    ],
    [
      'the list around it',
      'a + #index + @prev.a',
      'l[*].t',
      { l: 'o.k' },
      'a + #index + @prev.a',
    ],
    [
      'out of the list of its position',
      '#index',
      'l[*].t',
      { 'l[*].t': 't' },
      'unreachable',
    ],
    [
      'positions of the outermost list',
      '#root.index',
      'l[*].m[*].t',
      { 'l[*].m[*].t': 'l[*].t' },
      '#root.index',
    ],
  ])('%s', (_name, source, field, moves, expected) => {
    expect(renamed(source, field, moves)).toBe(expected);
  });
});

describe('rename', () => {
  it('should give the same tree when nothing changes', () => {
    const tree = treeOf(' price*  /tax ');
    const outcome = rename(tree, {
      field: 'items[*].total',
      moves: movesOf({ price: 'cost', other: 'x', items: 'lines' }),
    });

    expect(outcome.ok && outcome.tree).toBe(tree);
  });

  it('should give a tree of its own text, that can be used as any other', () => {
    const outcome = rename(treeOf('price*2'), {
      field: 'total',
      moves: [{ from: 'price', to: 'unit-price' }],
    });

    expect(outcome.ok && outcome.tree.source).toBe('["unit-price"] * 2');
    expect(outcome.ok && dependencies(outcome.tree)).toMatchObject({
      reads: [{ path: 'unit-price', start: 0, end: 14 }],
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

  it('should keep to the limits', () => {
    const long = 'x'.repeat(100);
    const outcome = rename(
      treeOf('a + a'),
      { field: 'total', moves: [{ from: 'a', to: long }] },
      { limits: { sourceLength: 200 } },
    );

    expect(outcome).toMatchObject({ problems: [{ reason: 'limit' }] });
  });

  it('should take a path of the data for its place', () => {
    expect(
      renamed('a + /items[1].b', 'items[3].t', { 'items[0].b': 'items[0].c' }),
    ).toBe('a + /items[1].c');
  });

  it.each<[string, unknown, unknown]>([
    ['tree', {}, { field: 'a', moves: [] }],
    ['change', treeOf('a'), null],
    ['field', treeOf('a'), { moves: [] }],
    ['field that is an item', treeOf('a'), { field: 'a[*]', moves: [] }],
    ['moves', treeOf('a'), { field: 't', moves: 'a' }],
    ['move', treeOf('a'), { field: 't', moves: [null] }],
    ['from', treeOf('a'), { field: 't', moves: [{ from: 'a[', to: 'b' }] }],
    ['to', treeOf('a'), { field: 't', moves: [{ from: 'a', to: '' }] }],
  ])('should refuse a wrong %s', (_name, tree, change) => {
    expect(
      rename(tree as FormulaTree, change as Parameters<typeof rename>[1]),
    ).toMatchObject({ ok: false, problems: [{ reason: 'invalid-input' }] });
  });
});

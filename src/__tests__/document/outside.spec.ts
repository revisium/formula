import { describe, expect, it } from '@jest/globals';
import {
  check,
  compile,
  compileRow,
  failedRead,
  jsonValues,
  parse,
  typesOf,
  type FormulaLimits,
  type Outside,
  type RowDocument,
  type RowOutcome,
  type ScalarKind,
  type ValueType,
} from '../../index';
import {
  LinkedTables,
  linkTo,
  type Columns,
  type Row,
} from '../support/linked-tables';
import { shop, shopWithCap } from '../support/shop';
import { createRandom, pickFrom } from '../support/random';
import { expectValuesOfFormulas, valuesAt } from '../support/row-agreement';

type Kind = ScalarKind | `${ScalarKind}?`;
type Values = Readonly<Record<string, unknown>>;
type Sources = Readonly<Record<string, string>>;
type Computed = [table: string, source: string, kind: Kind, values: Values];

/** Computed fields of any kind are declared by their formulas in the tests. */
const RESULT: Columns = { result: 'number', label: 'text', flag: 'boolean' };

const fieldFor = (kind: string) =>
  ({ text: 'label', boolean: 'flag' })[kind.replace('?', '')] ?? 'result';

const compiledIn = (table: string, sources: Sources) =>
  compileRow(new Map(Object.entries(sources)), shop.typesAt(table, RESULT));

function documentOf(table: string, sources: Sources): RowDocument {
  const compiled = compiledIn(table, sources);
  if (!compiled.ok) {
    throw new Error(compiled.problems[0]?.message);
  }
  return compiled.document;
}

const evaluatedIn = (
  table: string,
  id: string,
  sources: Sources,
  outside: Outside | undefined = shop.around(id),
  limits?: Partial<FormulaLimits>,
): RowOutcome =>
  documentOf(table, sources).evaluate(shop.row(table, id), {
    outside,
    limits,
  });

describe('a formula that reads beyond its row', () => {
  it.each<Computed>([
    [
      'orders',
      'amount * (1 - customer.discount / 100)',
      'number?',
      { o1: 90, o3: null },
    ],
    [
      'orders',
      'amount * (1 - coalesce(customer.discount, 0) / 100)',
      'number',
      { o3: 70 },
    ],
    ['orders', 'customer.tier.bonus', 'number?', { o1: 5, o3: null }],
    [
      'orders',
      'sum(lines[*].product.price * lines[*].qty)',
      'number',
      { o1: 40, o2: 0 },
    ],
    [
      'orders',
      'join(lines[*].product.title, ", ")',
      'text',
      { o1: 'Pen, Cup' },
    ],
    [
      'orders',
      '"{customer.name}: {format(amount, 2)}"',
      'text?',
      { o1: 'Ann: 100.00', o3: null },
    ],
    ['orders', 'isnull(customer)', 'boolean', { o1: false, o3: true }],
    [
      'customers',
      'sum(@referrers(orders.customer)[*].amount)',
      'number',
      { c1: 150, c2: 0 },
    ],
    [
      'customers',
      'count(@referrers(orders.customer)[*])',
      'integer',
      { c1: 2, c2: 0 },
    ],
    [
      'customers',
      'sum(if(@referrers(orders.customer)[*].paid, @referrers(orders.customer)[*].amount, 0))',
      'number',
      { c1: 100 },
    ],
    [
      'customers',
      'max(@referrers(orders.customer)[*].amount)',
      'number?',
      { c1: 100, c2: null },
    ],
    [
      'products',
      'count(@referrers(orders.lines[*].product)[*])',
      'integer',
      { p1: 1 },
    ],
    [
      'customers',
      'first(@referrers(orders.customer)[*].amount)',
      'number?',
      { c1: 100 },
    ],
    [
      'customers',
      'sum(@referrers(orders.customer)[*].lines[*].qty)',
      'integer',
      { c1: 3 },
    ],
    [
      'customers',
      'sum(@referrers(orders.customer)[*].lines[*].product.price)',
      'number',
      { c1: 30 },
    ],
    [
      'customers',
      '@referrers(orders.customer)[-1].amount',
      'number?',
      { c1: 50, c2: null },
    ],
    ['orders', 'lines[-1].product.title', 'text?', { o1: 'Cup', o2: null }],
    ['orders', 'customer.discount', 'number?', { lost: null }],
    ['orders', 'isnull(customer)', 'boolean', { lost: true }],
  ])('in %s: %s', (table, source, kind, values) => {
    const field = fieldFor(kind);
    const document = documentOf(table, { [field]: source });
    const compiled = compile(source, shop.typesAt(table)());

    expect(document.results.get(field)).toEqual({
      kind: kind.replace('?', ''),
      nullable: kind.endsWith('?'),
    });
    for (const [id, value] of Object.entries(values)) {
      const outside = shop.around(id);
      const row = shop.row(table, id);

      expect(document.evaluate(row, { outside })).toEqual({
        row: { ...row, [field]: value },
        failures: [],
      });
      expect(
        compiled.ok &&
          compiled.formula.evaluate(jsonValues(row, undefined, { outside })),
      ).toEqual({ ok: true, value });
    }
  });

  it('should be computed for the items of a list too', () => {
    const outcome = evaluatedIn('orders', 'o1', {
      'lines[*].total':
        'product.price * qty * (1 - coalesce(product.category.discount, 0))',
      result: 'sum(lines[*].total)',
    });

    expect(outcome).toMatchObject({
      row: {
        lines: [
          { product: 'p1', total: 10 },
          { product: 'p2', total: 20 },
        ],
        result: 30,
      },
      failures: [],
    });
  });

  it.each([
    ['orders', 'customer', 'not-scalar'],
    ['orders', 'customer.nope', 'unknown-field'],
    ['orders', 'customer.tier', 'not-scalar'],
    ['orders', '"{customer}"', 'type-mismatch'],
    ['customers', '@referrers(orders.customer).amount', 'type-mismatch'],
    [
      'customers',
      'sum(@referrers(orders.amount)[*].amount)',
      'unknown-context',
    ],
    [
      'customers',
      'sum(@referrers(nope.customer)[*].amount)',
      'unknown-context',
    ],
    [
      'products',
      'sum(@referrers(orders.customer)[*].amount)',
      'unknown-context',
    ],
    ['customers', '@referrers(orders.customer)', 'not-scalar'],
  ])('in %s should refuse %s', (table, source, reason) => {
    expect(compiledIn(table, { result: source })).toMatchObject({
      ok: false,
      problems: [{ place: 'result', reason }],
    });
  });

  it('should be told to write `[*]` for the rows that link here', () => {
    const source = '@referrers(orders.customer).amount';
    const compiled = compiledIn('customers', { result: `sum(${source})` });

    expect(!compiled.ok && compiled.problems[0]?.message).toContain(
      '`@referrers(orders.customer)[*].amount`',
    );
  });
});

describe('the rows that link here in an order', () => {
  const ranked = (kind: Columns[string], ranks: readonly unknown[]) =>
    new LinkedTables(
      { a: {}, b: { a: linkTo('a'), id: 'integer', rank: kind, on: 'text' } },
      {
        a: { x: {} },
        b: Object.fromEntries(
          ranks.map((rank, id) => [`b${id}`, { a: 'x', id, rank }]),
        ),
      },
    );
  const ORDER = 'join("{@referrers(b.a, rank)[*].id}", "")';

  it.each<[string, Columns[string], unknown[], string]>([
    ['numbers', 'number?', [2.5, null, -1, 10], '"2031"'],
    ['whole numbers', 'integer', [2, 1, 10], '"102"'],
    ['texts', 'text', ['b', 'a', 'c'], '"102"'],
    ['booleans', 'boolean', [true, false, true], '"102"'],
    ['equal values', 'integer?', [1, 1, null, 1, null], '"01324"'],
  ])('should be taken from the host by %s', (_name, kind, ranks, expected) => {
    expect(ranked(kind, ranks).resultOf(ORDER, 'a', 'x')).toBe(expected);
  });

  it.each([
    ['[-1]', 'delivered', '100'],
    ['[0]', 'delivered', '50'],
    ['[-1]', 'amount', '100'],
  ])('should be read by an index: %s by %s', (index, sort, expected) => {
    const source = `@referrers(orders.customer, ${sort})${index}.amount`;

    expect(shop.resultOf(source, 'customers', 'c1')).toBe(expected);
  });

  const unsortable = (sort: string) => {
    const compiled = compile(
      `1 + count(@referrers(orders.customer, ${sort})[*])`,
      shop.typesAt('customers')(),
    );
    return compiled.ok ? [] : compiled.problems;
  };

  it('should be by a field of the rows', () => {
    expect(unsortable('nope')).toEqual([
      {
        reason: 'unknown-field',
        message:
          'The rows have no field `nope` to be sorted by: `@referrers(orders.customer, nope)`',
        offset: 10,
      },
    ]);
  });

  it.each([
    ['lines', 'a list'],
    ['customer', 'an object'],
  ])('should be by a single value, not %s', (sort, kind) => {
    expect(unsortable(sort)).toEqual([
      {
        reason: 'type-mismatch',
        message: `Rows are sorted by a single value, \`${sort}\` is ${kind}: \`@referrers(orders.customer, ${sort})\``,
        offset: 10,
      },
    ]);
  });

  it('should not be by what formulas cannot read', () => {
    const tables = ranked('unsupported' as never, []);
    const compiled = compile(ORDER, tables.typesAt('a')());

    expect(compiled).toMatchObject({
      problems: [{ reason: 'unsupported-type', offset: 7 }],
    });
  });

  it('should make another list of them', () => {
    const source = (sort: string) =>
      `sum(@referrers(orders.customer, delivered)[*].amount * @referrers(orders.customer${sort})[*].amount)`;

    expect(shop.resultOf(source(', delivered'), 'customers', 'c1')).toBe(
      '12500',
    );
    expect(shop.resultOf(source(''), 'customers', 'c1')).toBe('mixed-lists');
  });

  it('should be told in the mark and in the legs', () => {
    const compiled = compile(
      '@referrers(orders.customer, `delivered`)[-1].amount',
      shop.typesAt('customers')(),
    );
    const via = {
      from: 'orders',
      path: [{ kind: 'field', name: 'customer' }],
      sort: 'delivered',
    };

    expect(compiled.ok && compiled.formula.reads[0]?.legs).toEqual([
      { via, place: 'amount', sortedBy: 'delivered' },
    ]);
  });
});

describe('a list of links', () => {
  const tables = new LinkedTables(
    { posts: { tags: [linkTo('tags')] }, tags: { name: 'text' } },
    {
      posts: { p: { tags: ['t2', 't1'] } },
      tags: { t1: { name: 'Old' }, t2: { name: 'New' } },
    },
  );

  it.each([
    ['join(tags[*].name, ", ")', '"New, Old"'],
    ['tags[-1].name', '"Old"'],
    ['count(tags[*])', '2'],
    ['tags[5].name', 'null'],
  ])('should be read by %s', (source, expected) => {
    expect(tables.resultOf(source, 'posts', 'p')).toBe(expected);
  });

  it('should be read from the other side', () => {
    const source = 'count(@referrers(posts.tags[*])[*])';

    expect(tables.resultOf(source, 'tags', 't1')).toBe('1');
  });

  it('should have a mark in each item', () => {
    const compiled = compile(
      'join(tags[*].name, "")',
      tables.typesAt('posts')(),
    );

    expect(compiled.ok && compiled.formula.reads[0]?.legs).toEqual([
      { place: 'tags[*]' },
      { via: { to: 'tags' }, place: 'name' },
    ]);
  });
});

describe('the legs of a read', () => {
  const legsIn = (table: string, source: string, place = 'result') => {
    const { reads } = documentOf(table, { [place]: source });
    return reads.get(place)?.map(({ legs }) => legs);
  };
  const orders = {
    from: 'orders',
    path: [{ kind: 'field', name: 'customer' }],
  };

  it.each<[string, string, unknown[]]>([
    ['orders', 'amount', [undefined]],
    [
      'orders',
      'customer.tier.bonus * amount',
      [
        [
          { place: 'customer' },
          { via: { to: 'customers' }, place: 'tier' },
          { via: { to: 'tiers' }, place: 'bonus' },
        ],
        undefined,
      ],
    ],
    [
      'orders',
      'sum(lines[*].product.price)',
      [
        [
          { place: 'lines[*].product' },
          { via: { to: 'products' }, place: 'price' },
        ],
      ],
    ],
    [
      'orders',
      'if(isnull(lines[0].product), 0, 1)',
      [[{ place: 'lines[*].product' }, { via: { to: 'products' }, place: '' }]],
    ],
    [
      'customers',
      'sum(@referrers(orders.customer)[*].amount)',
      [[{ via: orders, place: 'amount' }]],
    ],
    [
      'customers',
      'count(@referrers(orders.customer)[*])',
      [[{ via: orders, place: '' }]],
    ],
    [
      'customers',
      '@referrers(orders.customer)[0].lines[1].product.category.discount',
      [
        [
          { via: orders, place: 'lines[*].product' },
          { via: { to: 'products' }, place: 'category' },
          { via: { to: 'categories' }, place: 'discount' },
        ],
      ],
    ],
  ])('in %s: %s', (table, source, legs) => {
    expect(legsIn(table, source)).toEqual(legs);
  });

  it('should start at the place of the formula in the row', () => {
    expect(legsIn('orders', 'product.price', 'lines[*].total')).toEqual([
      [
        { place: 'lines[*].product' },
        { via: { to: 'products' }, place: 'price' },
      ],
    ]);
    expect(
      legsIn('orders', '@row.customer.discount', 'lines[*].total'),
    ).toEqual([
      [{ place: 'customer' }, { via: { to: 'customers' }, place: 'discount' }],
    ]);
  });

  it('should come with `compile` and `check`, with those in brackets', () => {
    const types = shop.typesAt('orders')();
    const source = 'lines[lines[0].product.price > 5].qty';
    const parsed = parse('lines[floor(customer.discount)].product.price');
    const refused = compile(source, types);
    const checked = parsed.ok && check(parsed.tree, types);

    expect(refused.ok).toBe(false);
    expect(
      checked && checked.ok && checked.formula.reads.map(({ legs }) => legs),
    ).toEqual([
      [
        { place: 'lines[*].product' },
        { via: { to: 'products' }, place: 'price' },
      ],
      [{ place: 'customer' }, { via: { to: 'customers' }, place: 'discount' }],
    ]);
  });

  it('should leave the mark of the host as it is', () => {
    const mark = { table: { rows: [] } };
    const row: ValueType = {
      kind: 'object',
      nullable: false,
      field: () => ({ kind: 'number', nullable: false, outside: mark }),
    };
    const compiled = compile('rate', typesOf(row));
    const legs = compiled.ok ? compiled.formula.reads[0]?.legs : undefined;

    expect(legs?.[1]?.via).toBe(mark);
    expect(Object.isFrozen(mark)).toBe(false);
    expect(Object.isFrozen(legs) && legs?.every(Object.isFrozen)).toBe(true);
  });
});

describe('what is asked of the host', () => {
  const asked = (table: string, id: string, sources: Sources) => {
    const calls: unknown[][] = [];
    const answer = shop.around(id);
    evaluatedIn(table, id, sources, (via, value, spend) => {
      calls.push([via, value]);
      return answer(via, value, spend);
    });
    return calls;
  };

  it('should have the mark and what is stored there', () => {
    expect(asked('orders', 'o1', { result: 'customer.tier.bonus' })).toEqual([
      [{ to: 'customers' }, 'c1'],
      [{ to: 'tiers' }, 't1'],
    ]);
    expect(asked('orders', 'o3', { result: 'customer.discount' })).toEqual([
      [{ to: 'customers' }, null],
    ]);
  });

  it('should be the rows that link here only once in a formula', () => {
    const source =
      'sum(@referrers(orders.customer)[*].amount) / count(@referrers(orders.customer)[*])';

    expect(asked('customers', 'c1', { result: source })).toEqual([
      [expect.objectContaining({ from: 'orders' }), undefined],
    ]);
  });

  it('should be nothing that a branch does not reach', () => {
    const source = 'if(amount > 0, amount, customer.discount)';

    expect(asked('orders', 'o1', { result: source })).toEqual([]);
  });

  it('should be nothing for a value that is itself an error', () => {
    const { evaluate } = documentOf('orders', { result: 'customer.discount' });
    const outside = () => {
      throw new Error('asked');
    };
    const row = { customer: failedRead('lost') };

    expect(evaluate(row, { outside }).failures).toMatchObject([
      { reason: 'upstream' },
    ]);
  });
});

describe('a value that the data holds', () => {
  const discount = (row: Row) =>
    documentOf('orders', { result: 'customer.discount' }).evaluate(row);

  it('should be used as it is without a host to ask', () => {
    expect(discount({ customer: { discount: 7 } }).row?.result).toBe(7);
    expect(discount({ customer: null }).row?.result).toBeNull();
    expect(discount({ customer: 'c1' }).failures).toMatchObject([
      { reason: 'data-mismatch' },
    ]);
  });

  it('should never be an empty list instead of rows nobody gave', () => {
    const sources = { result: 'count(@referrers(orders.customer)[*])' };
    const { evaluate } = documentOf('customers', sources);
    const failure = { reason: 'invalid-input', place: 'result' };

    expect(evaluate({}).failures).toMatchObject([failure]);
    expect(evaluate({}, { outside: () => null }).failures).toMatchObject([
      failure,
    ]);
    expect(evaluate({}, { outside: () => [] }).row).toEqual({ result: 0 });
  });
});

describe('a host that cannot answer', () => {
  it.each([
    [2, '150'],
    [1, 'upstream'],
  ])('should fail a sum over more rows than its cap of %s', (cap, expected) => {
    const source = 'coalesce(sum(@referrers(orders.customer)[*].amount), 0)';

    expect(shopWithCap(cap).resultOf(source, 'customers', 'c1')).toBe(expected);
  });

  const sources = {
    result: 'coalesce(customer.discount, 0)',
    flag: 'isnull(customer)',
    label: '"{amount}"',
  };
  const failuresWith = (outside: unknown) =>
    evaluatedIn('orders', 'o1', sources, outside as Outside);

  it('should fail the readers, and never give null for them', () => {
    const outcome = failuresWith(() => failedRead({ reason: 'pending' }));

    expect(outcome.failures).toMatchObject([
      { place: 'flag', reason: 'upstream' },
      { place: 'result', reason: 'upstream' },
    ]);
    expect(outcome.row).toMatchObject({ label: '100', flag: null });
  });

  it.each<[string, unknown, string]>([
    [
      'throws',
      () => {
        throw new Error('secret');
      },
      'invalid-input',
    ],
    [
      'throws what cannot be looked at',
      () => {
        throw new Proxy(new Error('secret'), {
          getPrototypeOf: () => {
            throw new Error('secret');
          },
        });
      },
      'invalid-input',
    ],
    ['gives no answer', () => undefined, 'invalid-input'],
    ['is no function', 5, 'invalid-input'],
    ['gives a text', () => 'c1', 'data-mismatch'],
    ['gives a list', () => [], 'data-mismatch'],
    ['gives a promise', () => Promise.resolve({}), 'data-mismatch'],
    ['gives a map', () => new Map(), 'data-mismatch'],
    ['gives a function', () => () => 1, 'data-mismatch'],
  ])(
    'should be told of in the outcome when it %s',
    (_name, outside, reason) => {
      const { failures } = failuresWith(outside);

      expect(failures).toMatchObject([
        { place: 'flag', reason },
        { place: 'result', reason },
      ]);
      expect(failures.map(({ cause }) => cause)).toEqual([
        undefined,
        undefined,
      ]);
      expect(JSON.stringify(failures)).not.toContain('secret');
    },
  );

  it('should fail the whole aggregate for one failed value', () => {
    const rows = [{ amount: 1 }, { amount: failedRead('why') }, { amount: 2 }];
    const { evaluate } = documentOf('customers', {
      result: 'sum(@referrers(orders.customer)[*].amount)',
      flag: 'count(@referrers(orders.customer)[*]) == 3',
    });
    const outcome = evaluate({}, { outside: () => rows });

    expect(outcome).toMatchObject({
      row: { result: null, flag: true },
      failures: [{ place: 'result', reason: 'upstream' }],
    });
  });

  it('should be found out by a place without rows of other tables', () => {
    const list: ValueType = {
      kind: 'list',
      nullable: false,
      item: () => ({ kind: 'number', nullable: false }),
    };
    const types = (place?: string) =>
      typesOf(
        {
          kind: 'object',
          nullable: false,
          field: () => ({ kind: 'number', nullable: false }),
        },
        place,
        { referrers: () => list },
      );
    const source = 'sum(@referrers(a.b)[*])';

    expect(compile(source, types()).ok).toBe(true);
    expect(compileRow(new Map([['result', source]]), types)).toMatchObject({
      problems: [{ reason: 'unknown-context' }],
    });
  });

  it('should have no formula of a field in another row', () => {
    expect(compiledIn('orders', { 'customer.discount': '1.0' })).toMatchObject({
      problems: [
        { reason: 'invalid-input', message: 'The field is not in this row' },
      ],
    });
  });
});

describe('the cause of a failure that began outside of the row', () => {
  const cause = { reason: 'pending' };
  const failed = () => failedRead(cause);
  const line = { product: 'p1', qty: 1 };

  it.each<[string, string, string, Row, string]>([
    ['a link', 'result', 'customer.discount', {}, 'customer'],
    ['two links', 'result', 'customer.tier.bonus', {}, 'customer'],
    [
      'a link of an item',
      'result',
      'lines[-1].product.price',
      { lines: [line] },
      'lines[-1].product',
    ],
    [
      'a computed index',
      'result',
      'lines[qty - 1].product.price',
      { lines: [line], qty: 1 },
      'lines[qty - 1].product',
    ],
    [
      'links of a walk',
      'result',
      '1 + sum(lines[*].product.price)',
      { lines: [line] },
      'lines[*].product',
    ],
    [
      'a link beside the formula',
      'lines[*].total',
      'product.price * qty',
      { lines: [{}, line] },
      'lines[1].product',
    ],
    [
      'a link of a neighbour',
      'lines[*].total',
      '@next.product.price',
      { lines: [{}, line] },
      'lines[1].product',
    ],
    [
      'a link of the row',
      'lines[*].total',
      'qty + @row.customer.discount',
      { lines: [line] },
      'customer',
    ],
  ])('should tell of %s', (_name, place, source, row, through) => {
    const compiled = compileRow(
      new Map([[place, source]]),
      shop.typesAt('orders', { ...RESULT, qty: 'integer' }),
    );
    const outcome =
      compiled.ok &&
      compiled.document.evaluate(
        { customer: 'c1', ...row },
        {
          outside: (_via, value) => (value === undefined ? null : failed()),
        },
      );

    expect(outcome).toMatchObject({
      failures: [{ reason: 'upstream', cause: { through, cause } }],
    });
  });

  it('should tell of the rows that link here', () => {
    const source = 'sum(@referrers( orders . customer )[*].amount)';
    const { evaluate } = documentOf('customers', { result: source });
    const through = '@referrers(orders.customer)';

    expect(evaluate({}, { outside: failed }).failures).toMatchObject([
      { cause: { through, cause } },
    ]);
    expect(
      evaluate({}, { outside: () => [{ amount: failed() }] }).failures,
    ).toMatchObject([{ cause: { through, cause } }]);
  });

  it('should tell of a stored value that is itself an error', () => {
    const { evaluate } = documentOf('orders', { result: 'customer.discount' });
    const customer = { discount: failedRead('division') };

    expect(evaluate({}, { outside: () => customer }).failures).toEqual([
      {
        place: 'result',
        pointer: ['result'],
        reason: 'upstream',
        message: expect.any(String),
        offset: 0,
        cause: { through: 'customer', cause: 'division' },
      },
    ]);
  });

  it('should be told of without anything from the host', () => {
    const { evaluate } = documentOf('orders', { result: 'customer.discount' });
    const { failures } = evaluate({}, { outside: () => failedRead() });

    expect(failures[0]?.cause).toEqual({ through: 'customer' });
  });

  it('should be the same for all that read the failed value', () => {
    const { evaluate } = documentOf('orders', {
      'lines[*].total': 'product.price * qty',
      result: 'sum(lines[*].total)',
      label: '"{result} {customer.name}"',
    });
    const { failures } = evaluate({ lines: [line] }, { outside: failed });
    const through = 'lines[0].product';

    expect(failures.map(({ place, cause: told }) => [place, told])).toEqual([
      ['lines[0].total', { through, cause }],
      ['result', { through, cause }],
      ['label', { through, cause }],
    ]);
  });

  it('should be only what the host said for a formula by itself', () => {
    const compiled = compile('customer.discount', shop.typesAt('orders')());
    const values = jsonValues({}, undefined, { outside: failed });

    expect(compiled.ok && compiled.formula.evaluate(values)).toMatchObject({
      reason: 'upstream',
      cause,
    });
  });

  it('should be the one of the row for what fails in the row', () => {
    const { evaluate } = documentOf('orders', {
      result: 'amount / 0',
      label: '"{result}"',
      flag: 'amount > 0',
    });
    const amount = failedRead('stored');

    expect(evaluate({ amount: 1 }).failures).toMatchObject([
      { reason: 'division-by-zero' },
      { cause: { place: 'result', reason: 'division-by-zero' } },
    ]);
    expect(evaluate({ amount }).failures).toMatchObject([
      { place: 'flag', cause: 'stored' },
      { place: 'result', cause: 'stored' },
      { place: 'label', cause: 'stored' },
    ]);
  });
});

describe('the types of a row that a host describes', () => {
  it('should be found from the place of the formula', () => {
    const types = shop.typesAt('orders')('lines[*].total');
    const kindOf = (source: string) => {
      const compiled = compile(source, types);
      return compiled.ok ? compiled.formula.kind : compiled.problems[0]?.reason;
    };

    expect(
      ['qty', '@parent.amount', '@prev.product.price', '@index', 'amount'].map(
        kindOf,
      ),
    ).toEqual(['integer', 'number', 'number', 'integer', 'unknown-field']);
  });

  it.each([null, undefined, 5, {}, () => 1])(
    'should not throw for %p',
    (given) => {
      const refused = (types: unknown) =>
        compile('a + sum(@referrers(a.b)[*])', types as never).ok;

      expect(refused(typesOf(given as never))).toBe(false);
      expect(refused(typesOf(given as never, given as never))).toBe(false);
      expect(refused(typesOf({} as never, 'a', given as never))).toBe(false);
      expect(
        refused(typesOf({} as never, 'a', { referrers: given } as never)),
      ).toBe(false);
    },
  );
});

describe('the work of reads beyond the row', () => {
  const steps = (table: string, id: string, source: string) => {
    let work = 1;
    const isEnough = () =>
      evaluatedIn(table, id, { result: source }, undefined, { work }).failures
        .length === 0;
    while (!isEnough() && work < 100) {
      work++;
    }
    return work;
  };

  it('should be 10 for each answer, and 1 for each item walked', () => {
    expect(steps('orders', 'o1', 'customer.discount')).toBe(4 + 10);
    expect(steps('orders', 'o1', 'customer.tier.bonus')).toBe(5 + 20);
    expect(
      steps('customers', 'c1', 'count(@referrers(orders.customer)[*])'),
    ).toBe(18);
  });

  const discount = (outside: Outside) =>
    evaluatedIn('orders', 'o1', { result: 'customer.discount' }, outside);

  it('should have what the host charges', () => {
    const outcome = discount((_via, _value, spend) => {
      spend(2_000_000);
      return null;
    });

    expect(outcome.failures).toMatchObject([
      { place: 'result', reason: 'limit' },
    ]);
  });

  it.each([-1, NaN, undefined, '5', '5x', {}])(
    'should not grow by a charge of %p',
    (steps) => {
      const outcome = discount((_via, _value, spend) => {
        spend(steps as number);
        return null;
      });

      expect(outcome.failures).toMatchObject([
        { place: 'result', reason: 'invalid-input' },
      ]);
    },
  );
});

describe('the work of a row that reads others', () => {
  it('should have the length of the way to a failure', () => {
    const name = 'x'.repeat(400);
    const types = (place?: string) =>
      typesOf(
        {
          kind: 'object',
          nullable: false,
          field: (field) => ({
            kind: field === 'v' ? 'number' : 'object',
            nullable: false,
            field: () => ({ kind: 'number', nullable: false }),
            ...(field !== 'v' && { outside: 'link' }),
          }),
        },
        place,
      );
    const workOf = (link: string) => {
      const compiled = compileRow(new Map([['v', `${link}.a`]]), types);
      const isEnough = (rowWork: number) =>
        compiled.ok &&
        compiled.document.evaluate(
          {},
          { outside: () => failedRead(), limits: { rowWork } },
        ).row !== null;
      let work = 1;
      while (!isEnough(work) && work < 1_000) {
        work++;
      }
      return work;
    };

    expect(workOf(name) - workOf('x')).toBe(400 / 16);
  });
});

describe('a host that fetches what it lacks', () => {
  /** Evaluates, notes what is lacking, fetches it, evaluates again. */
  function computed(table: string, sources: Sources, ids: readonly string[]) {
    const document = documentOf(table, sources);
    const cache = new Map<string, unknown>();
    for (let fetches = 0; fetches < 10; fetches++) {
      const lacking = new Map<string, () => unknown>();
      const outcomes = ids.map((id) =>
        document.evaluate(shop.row(table, id), {
          outside: (via, value) => {
            if (value === null) {
              return null;
            }
            const key = JSON.stringify([via, value ?? id]);
            if (cache.has(key)) {
              return cache.get(key);
            }
            lacking.set(key, () => shop.answer(via as never, value, id));
            return failedRead('pending');
          },
        }),
      );
      if (lacking.size === 0) {
        return { outcomes, fetches };
      }
      lacking.forEach((fetch, key) => cache.set(key, fetch()));
    }
    throw new Error('It never has enough');
  }

  it('should ask for all the items of a list at once', () => {
    const asked: unknown[] = [];
    const { evaluate } = documentOf('orders', {
      result: 'sum(lines[*].product.price * lines[*].qty)',
      flag: 'includes(lines[*].product.title, "Pen")',
    });
    const lines = ['a', 'b', 'c'].map((product) => ({ product, qty: 1 }));
    const outside: Outside = (_via, value) => {
      asked.push(value);
      return value === 'b' ? { title: 'Pen' } : failedRead(value);
    };
    const { failures } = evaluate({ lines }, { outside });

    expect(asked).toEqual(['a', 'b', 'a', 'b', 'c']);
    expect(failures).toMatchObject([
      { place: 'flag', reason: 'upstream', offset: 9 },
      { place: 'result', reason: 'upstream', offset: 4 },
    ]);
  });

  it.each<[string, unknown, number]>([
    ['another error', 'c1', 2],
    ['the limit of work', failedRead(2), 6],
  ])(
    'should tell of the first failure when it meets %s after it',
    (_name, second, calls) => {
      const answers = [failedRead(1), second];
      let asked = 0;
      const { evaluate } = documentOf('orders', {
        result: 'sum(lines[*].product.price)',
      });
      const outside = () => answers[Math.min(asked++, 1)];
      const lines = Array.from({ length: 100 }, () => ({}));
      const { failures } = evaluate(
        { lines },
        { outside, limits: { work: 1_000 } },
      );

      expect(failures).toMatchObject([
        { reason: 'upstream', offset: 4, cause: { cause: 1 } },
      ]);
      expect(asked).toBe(calls);
    },
  );

  it.each<[string, Sources, string[], unknown[], number]>([
    ['orders', { result: 'amount' }, ['o1', 'o2'], [100, 50], 0],
    [
      'orders',
      { result: 'coalesce(customer.tier.bonus, 0) + amount' },
      ['o1', 'o2', 'o3', 'lost'],
      [105, 55, 70, 1],
      2,
    ],
    [
      'customers',
      {
        result:
          'sum(@referrers(orders.customer)[*].lines[*].product.price) + coalesce(tier.bonus, 0)',
      },
      ['c1', 'c2'],
      [35, 0],
      3,
    ],
  ])('in %s: %j', (table, sources, ids, values, fetches) => {
    const found = computed(table, sources, ids);

    expect(found.fetches).toBe(fetches);
    expect(found.outcomes.flatMap(({ failures }) => failures)).toEqual([]);
    expect(found.outcomes.map(({ row }) => row?.result)).toEqual(values);
  });
});

describe('random formulas that read other rows and one another', () => {
  const READS = {
    'lines[*].total': [
      ...['qty', 'product.price', 'product.category.discount'],
      ...['@prev.total', '@prev.product.price', '@next.product.price'],
      ...['@parent.result', '@row.customer.discount', '@row.lines[0].total'],
      'sum(@parent.lines[*].product.price)',
    ],
    result: [
      ...['amount', 'customer.discount', 'customer.tier.bonus'],
      ...['sum(lines[*].total)', 'lines[-1].product.price', 'lines[0].total'],
      'sum(lines[*].product.price * lines[*].qty)',
    ],
    label: [
      ...['result', 'customer.name', 'lines[0].total', 'customer.tier.name'],
      'join(lines[*].product.title, "+")',
      'max(lines[*].product.category.discount)',
    ],
  };

  /** The row itself in the place of a link to it, and of the link it has. */
  const embedded = (table: string, id: unknown, link: string, to: string) => {
    const row = shop.row(table, String(id));
    return row ? { ...row, [link]: shop.row(to, String(row[link])) } : null;
  };

  it('should be as over rows that hold the linked ones', () => {
    let accepted = 0;
    const typesAt = shop.typesAt('orders', RESULT);
    for (let seed = 1; seed <= 1_500; seed++) {
      const random = createRandom(seed);
      const read = (reads: readonly string[]) =>
        `coalesce(${pickFrom(random, reads)}, 1)`;
      const sources = {
        'lines[*].total': `${read(READS['lines[*].total'])} + ${read(READS['lines[*].total'])}`,
        result: `${read(READS.result)} * ${read(READS.result)}`,
        label: `"{${pickFrom(random, READS.label)}}/{${pickFrom(random, READS.label)}}"`,
      };
      const compiled = compiledIn('orders', sources);
      if (!compiled.ok) {
        continue;
      }
      accepted++;
      const customer = pickFrom(random, ['c1', 'c2', 'gone', null]);
      const products = [1, 2, 3].map(() =>
        pickFrom(random, ['p1', 'p2', 'no']),
      );
      const options = { outside: shop.around('new') };
      const outcome = compiled.document.evaluate(
        {
          amount: seed,
          customer,
          lines: products.map((product, qty) => ({ product, qty })),
        },
        options,
      );
      const whole = compiled.document.evaluate({
        amount: seed,
        customer: embedded('customers', customer, 'tier', 'tiers'),
        lines: products.map((id, qty) => ({
          product: embedded('products', id, 'category', 'categories'),
          qty,
        })),
      });

      expect(outcome.failures).toEqual([]);
      expectValuesOfFormulas(sources, typesAt, outcome.row, options);
      for (const place of Object.keys(sources)) {
        expect(valuesAt(place, outcome.row)).toEqual(
          valuesAt(place, whole.row),
        );
      }
    }

    expect(accepted).toBeGreaterThan(500);
  });
});

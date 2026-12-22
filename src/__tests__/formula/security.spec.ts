import { afterEach, describe, expect, it } from '@jest/globals';
import { run, type ValueOutcome, type Reason } from '../../index';

const PWN = '"globalThis.__pwned = true"';

const INHERITED_NAMES = [
  'constructor',
  '__proto__',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
  '__defineGetter__',
  '__lookupGetter__',
  'map',
  'at',
  'flat',
];

const HOLDERS = [
  '',
  '@row.',
  '@parent.',
  'object.',
  'text.',
  'number.',
  'list.',
  'nothing.',
  'item[0].',
  'item[*].',
  'dictionary["a"].',
  '(1).',
  '("a").',
  '(true).',
  '@prev.',
  '@index.',
  '@',
  '@outer.',
];

const data = () => ({
  object: { a: 1 },
  text: 'text',
  number: 5,
  list: [1, 2],
  nothing: null,
  item: [{ a: 1 }, { a: 2 }],
  dictionary: { a: { a: 1 } },
  names: ['constructor'],
  name: 'constructor',
});

const position = { field: 'item[1].total' };

function isPlainOutcome(outcome: ValueOutcome<Reason>): boolean {
  return outcome.ok
    ? outcome.value === null ||
        ['number', 'string', 'boolean'].includes(typeof outcome.value)
    : typeof outcome.reason === 'string' && Number.isInteger(outcome.offset);
}

describe('only the functions of the table can be called', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__pwned');
  });

  it.each([
    `constructor.constructor(${PWN})()`,
    `"".constructor.constructor(${PWN})()`,
    `(1).constructor.constructor(${PWN})()`,
    `number.constructor.constructor(${PWN})()`,
    `object["constructor"]["constructor"](${PWN})()`,
    `\`constructor\`(${PWN})`,
    `"{constructor.constructor(${PWN})()}"`,
    `upper("a").constructor.constructor(${PWN})()`,
    `list["map"]["constructor"](${PWN})()`,
    `calls[0](${PWN})`,
    `call(${PWN})`,
    `object.call(${PWN})`,
    `isnull(call) and calls[0] == ${PWN}`,
  ])('should refuse %s', (source) => {
    let isCalled = false;
    const call = () => {
      isCalled = true;
    };
    const outcome = run(source, {
      ...data(),
      call,
      calls: [call],
      object: { call },
    });

    expect(outcome.ok).toBe(false);
    expect(isCalled).toBe(false);
    expect(Reflect.get(globalThis, '__pwned')).toBeUndefined();
  });

  it.each(INHERITED_NAMES)('should not know a function %s', (name) => {
    expect(run(`${name}(1)`, {})).toMatchObject({
      reason: 'unknown-function',
    });
  });
});

describe('nothing inherited can be read', () => {
  const reads = HOLDERS.flatMap((holder) =>
    INHERITED_NAMES.flatMap((name) => [
      `${holder}${name}`,
      `${holder.replace(/\.$/, '')}["${name}"]`,
      `isnull(${holder}${name})`,
      `count(${holder}${name})`,
    ]),
  );

  /** Below a null there is nothing but null, so `isnull` may be true, never false. */
  it.each([
    ['at the root', undefined],
    ['in an item', position],
  ])('should refuse every read of an inherited name %s', (_name, options) => {
    const accepted = reads.filter((source) => {
      const outcome = run(source, data(), options);
      const givesNothing =
        outcome.ok && (outcome.value === null || outcome.value === true);
      return outcome.ok && !givesNothing;
    });

    expect(accepted).toEqual([]);
  });

  it('should find nothing by a computed name', () => {
    for (const key of ['name', '"construct{"or"}"', 'names[0]']) {
      const inObject = run(`isnull(object[${key}])`, data());

      expect(inObject).toEqual({ ok: true, value: true });
      expect(run(`list[${key}]`, data()).ok).toBe(false);
    }
  });

  it('should not see the fields of a prototype', () => {
    const inheriting = Object.create({ secret: 'leak' }) as object;
    const row = { ...data(), object: inheriting };

    expect(run('object.secret', row).ok).toBe(false);
    expect(run('secret', inheriting as Record<string, unknown>).ok).toBe(false);
  });

  it('should not see the items of a prototype', () => {
    const list = [1];
    Object.setPrototypeOf(
      list,
      Object.create(Array.prototype, { 1: { value: 'leak' } }) as object,
    );

    expect(run('l[1]', { l: list })).toEqual({ ok: true, value: null });
  });

  it('should not see an own __proto__, nor a field that is not enumerable', () => {
    const row = JSON.parse('{"o":{"__proto__":{"a":1},"b":2}}') as {
      o: object;
    };
    Object.defineProperty(row.o, 'hidden', { value: 1 });

    expect(run('isnull(o["__proto__"])', row)).toEqual({
      ok: true,
      value: true,
    });
    expect(run('o.hidden', row).ok).toBe(false);
    expect(run('count(keys(o))', row)).toEqual({ ok: true, value: 1 });
  });

  it('should give plain outcomes for all of them', () => {
    const outcomes = reads.map((source) => run(source, data(), position));

    expect(outcomes.every(isPlainOutcome)).toBe(true);
  });
});

describe('the row stays as it is', () => {
  it('should not be changed or frozen', () => {
    const row = data();
    run('sum(item[*].a) + number', row);

    expect(row).toEqual(data());
    expect(Object.isFrozen(row.item)).toBe(false);
  });
});

/** Far above the 50 ms measured by `scripts/measure-limits.ts`: tests share the machine. */
const SLOW_MS = 1_000;

const xs = (length: number) => 'x'.repeat(length);

const doubled = (pattern: string, replacement: string, depth: number) => {
  let source = '"xx"';
  for (let i = 0; i < depth; i++) {
    source = `replace(${source}, "${pattern}", "${replacement}")`;
  }
  return `length(${source})`;
};

const repeated = (text: string, count: number, separator: string) =>
  Array.from({ length: count }, () => text).join(separator);

describe('the attacks of the audit end in time', () => {
  it.each<[string, string, Record<string, unknown>, unknown]>([
    [
      'A1: literal replacement',
      `length(replace("xx", "x", "${repeated("$'", 20, '')}"))`,
      {},
      80,
    ],
    ['A1: doubling', doubled('x', 'xx', 40), {}, 'limit'],
    [
      'A2: quadratic search',
      'contains(s, t)',
      { s: xs(400_000), t: `y${xs(200_000)}` },
      false,
    ],
    [
      'A2: huge texts',
      'contains(s, t)',
      { s: xs(8e6), t: `y${xs(4e6)}` },
      'limit',
    ],
    [
      'A2: quadratic replacing',
      'length(replace(s, t, ""))',
      { s: xs(400_000), t: `${xs(200_000)}y` },
      400_000,
    ],
    [
      'A3: one long text many times',
      `length("${repeated('{a}', 2_000, '')}")`,
      { a: xs(100_000) },
      'limit',
    ],
    [
      'A3: joins of joins',
      'length(join(i[*],join(i[*],join(i[*],join(i[*],"xx")))))',
      { i: Array(100).fill('ab') },
      'limit',
    ],
    [
      'B1: many reads of a long list',
      `min(${repeated('count(i[*])', 330, ',')})`,
      { i: Array(100_000).fill(1) },
      'limit',
    ],
    [
      'B2: long keys',
      `min(${repeated('count(d[*])', 330, ',')})`,
      {
        d: Object.fromEntries(
          Array.from({ length: 5_000 }, (_, i) => [`${xs(200)}${i}`, 1]),
        ),
      },
      'limit',
    ],
    [
      'B3: brackets',
      `${repeated('(', 4_999, '')}1${repeated(')', 4_999, '')}`,
      {},
      'limit',
    ],
    ['B3: unary operators', `${repeated('-', 4_990, '')}1`, {}, 'limit'],
    ['B3: texts in texts', repeated('"{', 4_990, ''), {}, 'limit'],
    [
      'an arm that is not chosen',
      `if(true, 1, min(${repeated('count(i[*])', 20, ',')}))`,
      { i: Array(20_000).fill(1) },
      1,
    ],
  ])('%s', (_name, source, row, expected) => {
    const startedAt = performance.now();
    const outcome = run(source, row);
    const elapsed = performance.now() - startedAt;

    expect(outcome.ok ? outcome.value : outcome.reason).toBe(expected);
    expect(elapsed).toBeLessThan(SLOW_MS);
  });
});

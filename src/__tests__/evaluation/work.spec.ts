import { expect, it } from '@jest/globals';
import { compile, fieldTypes, jsonValues, run } from '../../index';

const types = fieldTypes({
  n: 'integer',
  s: 'text',
  l: ['integer'],
  d: { '[*]': 'integer' },
});

const values = jsonValues({
  n: 7,
  s: 'x'.repeat(640),
  l: Array(10).fill(1),
  d: { a: 1 },
});

/** The least work that each charge lets pass: one step less is refused. */
it.each([
  ['a field', 'n', 2],
  ['an operator', '1 + 1', 3],
  ['only the branch chosen', 'if(true, n, n + n)', 3],
  ['every item of a list', 'sum(l[*])', 24],
  ['every item when none is equal', 'includes(l[*], 2)', 25],
  ['the items up to an equal one', 'includes(l[*], 1)', 7],
  ['every key of a dictionary', 'sum(d[*])', 15],
  ['once what does not depend on the item', 'sum(l[*] * (n + 1))', 59],
  ['a number written', '"{n}"', 14],
  ['a text built', '"{s}"', 44],
  ['a text compared', 's == s', 17],
  ['a text ordered', 's < s', 47],
  ['characters counted', 'length(s)', 44],
  ['a part found', 'find(s, "y")', 165],
  ['a part replaced', 'replace(s, "y", "")', 206],
  ['a text searched', 'contains(s, "y")', 165],
  ['a number rounded', 'round(1.5)', 22],
  ['a number formatted', 'format(1.5, 2)', 33],
  ['a number read', 'number("12")', 12],
])('should charge for %s: %s', (_what, source, work) => {
  const compiled = compile(source, types);
  const passes = (limit: number) =>
    compiled.ok &&
    compiled.formula.evaluate(values, { limits: { work: limit } }).ok;

  expect([passes(work), passes(work - 1)]).toEqual([true, false]);
});

it.each<[string, Readonly<Record<string, unknown>>, unknown]>([
  ['includes(1 / l[*], 1)', { l: [2, 1, 0] }, true],
  ['includes(1 / l[*], 1)', { l: [2, 0, 1] }, 'division-by-zero'],
  ['includes(1 / l[*], none)', { l: [1, 0], none: null }, 'division-by-zero'],
  ['includes(1 / d[*], 1)', { d: { a: 1, b: 0 } }, true],
  ['includes(1 / l[*].m[*], 1)', { l: [{ m: [1, 0] }, { m: [0] }] }, true],
  ['includes(l[*], 1 / 0)', { l: [] }, 'division-by-zero'],
])(
  'should compute nothing after an equal item: %s of %j',
  (source, row, gives) => {
    const outcome = run(source, row);

    expect(outcome.ok ? outcome.value : outcome.reason).toBe(gives);
  },
);

it.each([
  ['round(1.2345678901234e300, 15)', 1.2345678901234e300],
  ['round(1.2345e300, -15)', 1.2345e300],
  ['round(1.2345e21, -15)', 1.2345e21],
  ['round(-123456789012345680000.0, -15)', -123457000000000000000],
  ['round(9007199254740991.0, 15)', 9007199254740991],
  ['round(0.0, 3)', 0],
  ['round(1e-300, 15)', 0],
  ['format(1.5e21, 2)', '1500000000000000000000.00'],
  ['format(0.5, 15)', '0.500000000000000'],
  ['format(1.5e-7, 15)', '0.000000150000000'],
  ['format(0, 2)', '0.00'],
])('should round the largest and the smallest numbers: %s', (source, value) => {
  expect(run(source, {})).toEqual({ ok: true, value });
});

const SLOW_MS = 1_000;

/** Every case took from 160 to 190 ms, and is bounded by the work alone. */
it.each<[string, string, () => unknown]>([
  ['round', 'sum(round(l[*], 15))', () => 1.2345678901234e300],
  ['round to the left', 'sum(round(l[*], -1))', () => 1.2345678901234e300],
  ['format', 'count(format(l[*], 15))', () => 1.7976931348623157e308],
])('should stop many of %s in time', (_name, source, item) => {
  const startedAt = performance.now();
  const outcome = run(source, { l: Array.from({ length: 45_000 }, item) });

  expect(outcome).toMatchObject({ reason: 'limit' });
  expect(performance.now() - startedAt).toBeLessThan(SLOW_MS);
});

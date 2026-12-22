import { expect, it } from '@jest/globals';
import { compile, fieldTypes, jsonValues } from '../../core';

const types = fieldTypes({
  n: 'integer',
  s: 'text',
  l: ['integer'],
  d: { '[*]': 'integer' },
});

const values = jsonValues({
  rootData: { n: 7, s: 'x'.repeat(640), l: Array(10).fill(1), d: { a: 1 } },
});

/** The least work that each charge lets pass: one step less is refused. */
it.each([
  ['a field', 'n', 2],
  ['an operator', '1 + 1', 3],
  ['only the branch chosen', 'if(true, n, n + n)', 3],
  ['every item of a list', 'sum(l[*])', 24],
  ['every key of a dictionary', 'sum(d[*])', 15],
  ['once what does not depend on the item', 'sum(l[*] * (n + 1))', 59],
  ['a number written', '"{n}"', 14],
  ['a text built', '"{s}"', 44],
  ['a text compared', 's == s', 17],
  ['a text ordered', 's < s', 47],
  ['characters counted', 'length(s)', 44],
  ['a text searched', 'contains(s, "y")', 85],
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

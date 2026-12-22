import { describe, expect, it } from '@jest/globals';
import {
  compile,
  failedRead,
  fieldTypes,
  jsonValues,
  parse,
  rename,
  type FieldDescription,
  type Problem,
} from '../../core';
import { treeOf } from '../support/tree-of';

const fields: Readonly<Record<string, FieldDescription>> = {
  price: 'number',
  qty: 'integer',
  title: 'text',
  tags: ['text'],
  scores: ['integer'],
  owner: { name: 'text' },
  file: 'unsupported',
};

const row = {
  price: 1e300,
  qty: 9007199254740991,
  title: 5,
  tags: [],
  owner: failedRead(),
};

/** What is wrong with a formula, or with its value over the row above. */
function problemOf(source: string, field?: string): Problem | undefined {
  const compiled = compile(source, fieldTypes(fields, field));
  if (!compiled.ok) {
    return compiled.problems[0];
  }
  const outcome = compiled.formula.evaluate(jsonValues({ rootData: row }));
  return outcome.ok ? undefined : outcome;
}

describe('a message names what is wrong and shows the fragment', () => {
  it.each([
    [
      'syntax',
      'price price',
      'Unexpected `price`, expected an operator or the end of the formula',
    ],
    ['unknown-field', 'owner.age', 'There is no such field: `owner.age`'],
    ['unknown-field', '@row.rate', 'There is no such field: `@row.rate`'],
    [
      'unknown-function',
      'map(tags[*])',
      'There is no such function: `map`; here it is an expression with `[*]` for each item, with `if` to choose',
    ],
    [
      'unknown-context',
      '1 + @prev',
      'The formula is not in so many lists: `@prev`',
    ],
    [
      'arity',
      'round()',
      'Call it as `round(x)` or `round(x, digits)`, not with 0 arguments: `round`',
    ],
    [
      'unsupported-type',
      'isnull(file)',
      'Formulas cannot read a field of this type: `file`',
    ],
    [
      'type-mismatch',
      'price * title',
      'Expected a number, this is text: `title`',
    ],
    [
      'type-mismatch',
      'title.name',
      'There are no fields in `title`, it is text: `title.name`',
    ],
    [
      'mixed-lists',
      'join("{tags[*]}{scores[*]}", "")',
      'One expression cannot walk both `tags[*]` and `scores[*]`: `scores[*]`',
    ],
    [
      'not-scalar',
      'owner',
      'A formula must give a single value, not an object: `owner`',
    ],
    ['division-by-zero', '1 / 0', 'Division by zero: `1 / 0`'],
    [
      'non-finite',
      'price * price',
      'The result is not a finite number: `price * price`',
    ],
    [
      'out-of-range',
      'qty + 1',
      'The whole number is too large to be exact: `qty + 1`',
    ],
    [
      'data-mismatch',
      'upper(title)',
      'The value in the data is not text: `title`',
    ],
    [
      'upstream',
      '"{owner.name}"',
      'The value read is itself an error: `owner.name`',
    ],
    [
      'invalid-value',
      'format(price, 16)',
      'Expected a whole number from 0 to 15: `16`',
    ],
    [
      'limit',
      `"${'{title}'.repeat(5000)}"`,
      'The formula exceeds the limit `sourceLength` of 10000',
    ],
  ])('%s: %s', (reason, source, message) => {
    expect(problemOf(source)).toMatchObject({ reason, message });
  });

  it('unreachable: a read that cannot follow its field', () => {
    const moves = [{ from: 'items[*].a', to: 'lines[*].a' }];
    const outcome = rename(treeOf('1 + a'), { field: 'items[*].t', moves });

    expect(outcome).toEqual({
      ok: false,
      problems: [
        {
          reason: 'unreachable',
          message:
            'The field cannot be read in the same way at its new place: `a`',
          offset: 4,
        },
      ],
    });
  });

  it('invalid-input: a place of the formula that is none', () => {
    expect(problemOf('price * 2', '[*].total')).toMatchObject({
      reason: 'invalid-input',
      message:
        'The place `[*].total` must be like `orders[0].lines[*].price`, from a field of the row',
    });
  });

  it('should shorten a long fragment', () => {
    const longest = `a${'y'.repeat(79)}`;

    expect(problemOf(longest)?.message).toBe(
      `There is no such field: \`${longest}\``,
    );
    expect(problemOf(`${longest}y`)?.message).toBe(
      `There is no such field: \`${longest}…\``,
    );
  });
});

describe('a message of a text that is no formula', () => {
  it.each([
    ['', '0: The formula is empty'],
    ['price *', '7: Unexpected end of the formula, expected a value'],
    ['if(a, 1', '2: Unclosed `(`, expected `)`'],
    ['"a {b', '3: Unclosed `{`, expected `}`'],
    ["'a", "0: Missing closing `'`"],
    ['😀', '0: Unexpected `😀`, expected a value'],
    [
      'a && b',
      '2: Unexpected `&`, expected an operator or the end of the formula; the word for it is `and`',
    ],
    [
      'a & b',
      '2: Unexpected `&`, expected an operator or the end of the formula; text is joined in a template: `"{a}{b}"`',
    ],
    ['!a', '0: Unexpected `!`, expected a value; the word for it is `not`'],
    [
      'a ?? 1',
      '2: Unexpected `?`, expected an operator or the end of the formula; a value instead of null is given by `coalesce`',
    ],
    [
      'a ? 1 : 2',
      '2: Unexpected `?`, expected an operator or the end of the formula; a choice is made by `if`',
    ],
    [
      'a = 1',
      '2: Unexpected `=`, expected an operator or the end of the formula; values are compared by `==`',
    ],
    [
      'a < b < c',
      '6: A comparison cannot be compared again; join two comparisons with `and`',
    ],
    [
      '"{}"',
      '1: The braces are empty; braces themselves are written `\\{` and `\\}`',
    ],
    [
      '"}"',
      '1: A closing brace without an opening one; the brace itself is written `\\}`',
    ],
    ['"\\d"', '1: There is no such escape; a backslash is written `\\\\`'],
    [
      'is + 1',
      '0: The word `is` is reserved; a field of that name is written in backticks',
    ],
    ['1e999', '0: The number is too large: `1e999`'],
    [
      '-a ^ b',
      '0: The order of `^` must be shown; write `(-a) ^ b` or `-(a ^ b)`',
    ],
    [
      'a ^ b ^ -c',
      '0: The order of `^` must be shown; write `(a ^ b) ^ -c` or `a ^ (b ^ -c)`',
    ],
    ['@now', '0: There is no such word with `@`: `@now`'],
  ])('%j', (source, message) => {
    const parsed = parse(source);
    const [first] = parsed.ok ? [] : parsed.problems;

    expect(`${first?.offset}: ${first?.message}`).toBe(message);
  });
});

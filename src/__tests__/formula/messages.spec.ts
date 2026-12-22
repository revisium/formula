import { describe, expect, it } from '@jest/globals';
import { treeOf } from '../support/tree-of';
import {
  compile,
  failedRead,
  fieldTypes,
  jsonValues,
  parse,
  rename,
  run,
  type FieldDescription,
  type Problem,
} from '../../index';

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
  const outcome = compiled.formula.evaluate(jsonValues(row));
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
    [
      'customer.@sys.id',
      '9: The word `@sys` is reserved; a field of that name is written in backticks',
    ],
    ['customer.@system', '9: Unexpected `@`, expected a field name'],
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

describe('a message is safe to log and bounded', () => {
  const messagesOf = (outcome: {
    ok: boolean;
    message?: string;
    problems?: readonly Problem[];
  }) =>
    outcome.problems?.map(({ message }) => message) ?? [outcome.message ?? ''];
  const change = (from: string) => ({ field: 'y', moves: [{ from, to: 'b' }] });
  const red = '\u001b[31m';

  it.each<[string, () => Parameters<typeof messagesOf>[0], string]>([
    ['bidi', () => run('`\u202egnp`', {}), '`\\u{202e}gnp`'],
    ['C1', () => run('`\u009b31m`', {}), '`\\u{9b}31m`'],
    ['ESC', () => run('a \u001b', { a: 1 }), '`\\u{1b}`'],
    ['NUL', () => run('\0', {}), '`\\u{0}`'],
    ['a zero width', () => run('`a\u200b`', {}), '`a\\u{200b}`'],
    ['a line separator', () => run('`a\u2028`', {}), '`a\\u{2028}`'],
    ['line breaks', () => run('b\n.c', { b: 1 }), '`b\\n.c`'],
    ['half a pair', () => run('a', {}, { field: '\ud83d' }), '\\u{d83d}'],
    [
      'a field',
      () => run('a', { a: 1 }, { field: `${red}\nFAKE` }),
      '\\u{1b}[31m\\nFAKE',
    ],
    ['a move', () => rename(treeOf('a'), change(red)), '\\u{1b}[31m'],
    [
      'an option',
      () => run('1', {}, { limits: { [red]: 1 } as object }),
      '\\u{1b}[31m',
    ],
    ['markup, as it is', () => run('`<b>`', {}), '`<b>`'],
  ])('should show %s', (_name, refused, shown) => {
    const [message = ''] = messagesOf(refused());

    expect(message).toContain(shown);
    expect(message).not.toMatch(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u);
  });

  it('should not cut a character in half', () => {
    const [message = ''] = messagesOf(run(`\`${'a'.repeat(78)}😀b\``, {}));

    expect(message).toBe(`There is no such field: \`\`${'a'.repeat(78)}…\``);
  });

  const LONGEST = 1_000;
  const types = fieldTypes({
    n: 'number',
    s: 'text',
    ['x'.repeat(4_900)]: ['integer'],
    ['y'.repeat(4_900)]: ['integer'],
  });

  it.each([
    ['two ways to order', `(${'1e20+'.repeat(1_990)}1)^2^2`],
    ['a suggestion', `substring(s, n${'+n'.repeat(4_900)})`],
    ['two lists', `sum(${'x'.repeat(4_900)}[*]+${'y'.repeat(4_900)}[*])`],
    ['no fields', `${'x'.repeat(4_900)}.b`],
    ['an unknown function', `${'z'.repeat(9_000)}()`],
    ['invisible characters', `\`${'\u202e'.repeat(9_000)}\``],
  ])('should be short for %s', (_name, source) => {
    const [message = ''] = messagesOf(compile(source, types));

    expect(message).not.toBe('');
    expect(message.length).toBeLessThanOrEqual(LONGEST);
  });

  it('should be cut when it shows several fragments of invisible characters', () => {
    const [one, other] = ['\u202e', '\u202d'].map((c) => c.repeat(90)) as [
      string,
      string,
    ];
    const lists = fieldTypes({ [one]: ['number'], [other]: ['number'] });
    const source = `sum(\`${one}\`[*] * \`${other}\`[*])`;
    const [message = ''] = messagesOf(compile(source, lists));

    expect(message).toHaveLength(LONGEST);
    expect(message.endsWith('…')).toBe(true);
  });

  it('should be short for a place and for a limit', () => {
    const long = 'z'.repeat(9_000);
    const limits = { [long]: 1 } as object;

    expect(messagesOf(run('1', {}, { limits }))[0]?.length).toBeLessThan(200);
    expect(
      messagesOf(run('a', {}, { field: `${long} +` }))[0]?.length,
    ).toBeLessThan(200);
  });

  it('should suggest nothing that cannot be copied from the message', () => {
    const unseen = fieldTypes({ 'a\u202e': 'text' });

    expect(messagesOf(compile('`a\u202e` + "!"', unseen))).toEqual([
      'Expected a number, this is text: ``a\\u{202e}``; text is joined in a template: `"{a}{b}"`',
    ]);
  });

  it('should come with the first hundred problems of the text', () => {
    const outcome = compile(`max(${'z(),'.repeat(2_490)}1)`, types);
    const offsets = outcome.ok
      ? []
      : outcome.problems.map((each) => each.offset);

    expect(offsets).toEqual(Array.from({ length: 100 }, (_, i) => 4 + 4 * i));
  });
});

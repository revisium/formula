import { describe, expect, it } from '@jest/globals';
import {
  compile,
  fieldTypes,
  jsonValues,
  type FieldDescription,
  type FormulaValue,
} from '../../index';
import { functionTable } from '../../language/functions';

const fields: Readonly<Record<string, FieldDescription>> = {
  qty: 'integer',
  price: 'number',
  flag: 'boolean',
  title: 'text',
  note: 'text?',
  tags: ['text'],
  flags: ['boolean'],
  numbers: ['integer'],
  items: [{ price: 'number', index: 'integer' }],
  orders: [{ items: [{ price: 'number' }] }],
  lists: [['integer']],
  titles: { '[*]': 'text' },
  products: { '[*]': { price: 'number' } },
  owner: { name: 'text' },
};

const row = {
  qty: 3,
  price: 2.5,
  flag: true,
  title: 'Lamp',
  note: null,
  tags: ['a', 'b'],
  flags: [true, false, true],
  numbers: [4, 5, 6],
  items: [{ price: 1 }, { price: 2 }],
  orders: [],
  titles: { en: 'Hi' },
  products: { pen: { price: 5 } },
  owner: { name: 'Ann' },
};

const IN_ITEM = 'items[1].index';

function problemIn(source: string, field?: string) {
  const compiled = compile(source, fieldTypes(fields, field));
  const [first] = compiled.ok ? [] : compiled.problems;
  return first ?? { message: '', offset: 0 };
}

function outcomeOf(source: string, field?: string): object {
  const compiled = compile(source, fieldTypes(fields, field));
  return compiled.ok
    ? compiled.formula.evaluate(jsonValues(row, field))
    : compiled;
}

const SUGGESTION =
  /(?:: `(?<fragment>[^]*?)`)?; (?:instead of `(?<whole>[^]*)` )?write `(?<text>[^]*?)`(?: or declare the field a whole number| or `[^]*`|; a list is not a value.*)?$/;

/** The formula with the suggestion of its message put in, just as an author would do. */
function corrected(source: string, field?: string): string {
  const { message, offset } = problemIn(source, field);
  const { fragment, whole, text } = SUGGESTION.exec(message)?.groups ?? {};
  const wrong = whole ?? fragment ?? source;
  if (text === undefined) {
    throw new Error(`Nothing to put in: ${message}`);
  }
  const at = source.startsWith(wrong, offset) ? offset : source.indexOf(wrong);
  return source.slice(0, at) + text + source.slice(at + wrong.length);
}

type Slip = readonly [
  wrong: string,
  right: string,
  value: FormulaValue,
  field?: string,
];

const SLIPS: readonly Slip[] = [
  ['qty + 1 + "."', '"{qty + 1}."', '4.'],
  ['price * 2 + 1 + " USD"', '"{price * 2 + 1} USD"', '6 USD'],
  ['@index + 1 + "."', '"{@index + 1}."', '2.', IN_ITEM],
  ['title + "!"', '"{title}!"', 'Lamp!'],
  ['"{price}" + "x" + qty', '"{price}x{qty}"', '2.5x3'],
  ['"\\{" + title', '"\\{{title}"', '{Lamp'],
  ['upper(title + "!")', 'upper("{title}!")', 'LAMP!'],
  ['count(items)', 'count(items[*])', 2],
  ['count(tags) + 1', 'count(tags[*]) + 1', 3],
  ['join(tags, "-")', 'join(tags[*], "-")', 'a-b'],
  ['first(tags)', 'first(tags[*])', 'a'],
  ['length(tags)', 'count(tags[*])', 2],
  ['contains(tags, "a")', 'includes(tags[*], "a")', true],
  ['count(flags[*])', 'sum(if(flags[*], 1, 0))', 2],
  ['count(items[*].price > 1)', 'sum(if(items[*].price > 1, 1, 0))', 1],
  ['sum(items.price)', 'sum(items[*].price)', 3],
  ['titles.en', 'titles["en"]', 'Hi'],
  ['products.pen.price', 'products["pen"].price', 5],
  ['products.pen.price * 2', 'products["pen"].price * 2', 10],
  ['owner["name"]', 'owner.name', 'Ann'],
  ['title', '@row.title', 'Lamp', IN_ITEM],
  ['note == null', 'isnull(note)', true],
  ['null != note', 'not isnull(note)', false],
  ['pow(qty, 2)', 'qty ^ 2', 9],
  ['pow(qty + 1, 2) * 2', '(qty + 1) ^ 2 * 2', 32],
  ['round(log(qty), 2)', 'round(ln(qty), 2)', 1.1],
  ['tostring(qty)', '"{qty}"', '3'],
  ['text(qty)', '"{qty}"', '3'],
  ['concat(title, "-", qty)', '"{title}-{qty}"', 'Lamp-3'],
  ['tonumber("4")', 'number("4")', 4],
  ['last(tags)', 'tags[-1]', 'b'],
  ['left(title, 2)', 'substring(title, 0, 2)', 'La'],
  ['sign(qty - 5)', 'if(qty - 5 > 0, 1, qty - 5 < 0, -1, 0)', -1],
  ['len(title)', 'length(title)', 4],
  ['len(tags)', 'count(tags[*])', 2],
  ['average(items[*].price)', 'avg(items[*].price)', 1.5],
  ['ifnull(note, "-")', 'coalesce(note, "-")', '-'],
  ['Upper(title)', 'upper(title)', 'LAMP'],
  ['SUM(items[*].price)', 'sum(items[*].price)', 3],
  ['round(price, price)', 'round(price, floor(price))', 2.5],
  ['tags[price - 2]', 'tags[floor(price - 2)]', 'a'],
  ['-qty ^ 2', '(-qty) ^ 2', 9],
];

describe('a suggestion is put in the place of what is wrong', () => {
  const slips = SLIPS.map(([wrong, right, value, field]) => ({
    wrong,
    right,
    value,
    field,
  }));

  it.each(slips)('$wrong -> $right', ({ wrong, right, value, field }) => {
    const formula = corrected(wrong, field);

    expect(formula).toBe(right);
    expect(outcomeOf(formula, field)).toEqual({ ok: true, value });
  });
});

/** A suggestion is put where it was made, whatever is around it. */
describe('a suggestion fits what is around it', () => {
  const wrongAndRight = {
    number: [
      ['pow(qty, 2)', 'qty ^ 2'],
      ['pow(-qty, 2)', '(-qty) ^ 2'],
      ['pow(qty + 1, 2)', '(qty + 1) ^ 2'],
      ['last(numbers)', 'numbers[-1]'],
      ['sign(qty - 5)', 'if(qty - 5 > 0, 1, qty - 5 < 0, -1, 0)'],
      ['count(tags)', 'count(tags[*])'],
      ['log(price)', 'ln(price)'],
    ],
    text: [
      ['qty + "t"', '"{qty}t"'],
      ['qty * 2 + "t" + title', '"{qty * 2}t{title}"'],
      ['concat(title, qty)', '"{title}{qty}"'],
      ['left(title, 1)', 'substring(title, 0, 1)'],
    ],
    condition: [
      ['note == null', 'isnull(note)'],
      ['null != note', 'not isnull(note)'],
      ['contains(tags, "a")', 'includes(tags[*], "a")'],
    ],
  };
  const around = {
    number: [
      ...['-#', '- #', '#^2', '2^#', '2^-#', '2*#', '#%3', '8-#', '#-1+qty'],
      ...['round(#, 1)', '"{#}"', 'if(# > 1, 1, 2)', '-#*2', '2/#', '(#)^2'],
      ...['# == qty', 'coalesce(numbers[floor(#)], 7)', 'sum(numbers[*] * #)'],
    ],
    text: [
      ...['#', '(#)', 'length(#)', '# == "3t"', '"x{#}y"', "'{#}'"],
      ...['if(flag, #, title)', '# < "z"', 'join(tags[*], #)'],
    ],
    condition: [
      ...['not #', 'not(#)', '# and flag', 'flag or #', 'not # and flag'],
      ...['if(#, 1, 2)', '(#) == flag', 'flag != (#)', '"{#}"'],
    ],
  };
  const kinds = ['number', 'text', 'condition'] as const;

  it.each(kinds)('a %s', (kind) => {
    const outcomes = wrongAndRight[kind].flatMap(([wrong = '', right = '']) =>
      around[kind].map((surroundings) => {
        const put = (text: string) => surroundings.replace('#', () => text);
        const isOperation = !surroundings.includes('(#)') && kind !== 'text';
        const meant = put(isOperation ? `(${right})` : right);
        const formula = corrected(put(wrong));
        return {
          formula,
          given: outcomeOf(formula),
          meant: outcomeOf(meant),
        };
      }),
    );

    expect(outcomes.filter(({ given }) => !('value' in given))).toEqual([]);
    expect(outcomes.map(({ formula, given }) => [formula, given])).toEqual(
      outcomes.map(({ formula, meant }) => [formula, meant]),
    );
  });
});

const FOLD =
  'a list is not a value; fold it with `count`, `sum`, `avg`, `min`, `max`, `join`, `includes` or `first`';
const WITH_STAR = 'the items of a list are written with `[*]`';
const TEMPLATE = 'text is joined in a template: `"{a}{b}"`';

/** Where no single formula is meant, the form is named and nothing is filled in. */
describe('a hint in words', () => {
  it.each([
    ['items[*].price', FOLD],
    ['if(flag, items, null)', FOLD],
    ['if(flag, tags[*], null)', FOLD],
    ['upper(tags)', FOLD],
    ['tags * 2', FOLD],
    ['join(tags[*], tags[*])', FOLD],
    ['sum(tags)', WITH_STAR],
    ['count(orders.items.price)', WITH_STAR],
    ['"x" + tags', TEMPLATE],
    ['1 - title', undefined],
    ['tags - 1', FOLD],
    ['pow(qty)', 'here it is `a ^ b`'],
    ['pow(qty, 2, 3)', 'here it is `a ^ b`'],
    ['last(items)', 'here it is `a[-1]`'],
    ['sort(tags)', /^here it is nothing: `min`/],
    ['filter(tags)', /^here it is an expression with `\[\*\]`/],
    ['uper(none)', 'did you mean `upper`?'],
    ['uper(title)', 'did you mean `upper`?'],
    ['upperr(title)', 'did you mean `upper`?'],
    ['uppar(title)', 'did you mean `upper`?'],
    ['sin(qty, 1)', 'did you mean `min`?'],
    ['text(price, "0.00")', `here it is ${TEMPLATE.slice(-10)}`],
    ['last(lists[*])', 'here it is `a[-1]`'],
    ['tags[qty - average(items[*].price)]', 'here it is `avg`'],
    ['none(1)', `there are \`${[...functionTable.keys()].join('`, `')}\``],
    ['qty.x', undefined],
    ['owner', undefined],
    ['1 + null', '`null` is only a result of `if`'],
  ])('%s: %s', (source, hint) => {
    const [, ...given] = problemIn(source).message.split('; ');

    expect(given.join('; ')).toEqual(
      hint instanceof RegExp ? expect.stringMatching(hint) : (hint ?? ''),
    );
  });

  it('should show the step into a list and still tell to fold it', () => {
    expect(problemIn('items.price').message).toBe(
      `There are no fields in \`items\`, it is a list: \`items.price\`; write \`items[*].price\`; ${FOLD}`,
    );
  });
});

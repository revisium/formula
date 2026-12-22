import { describe, expect, it } from '@jest/globals';
import { shapeOf } from '../support/examine';
import { createRandom, randomInteger } from '../support/random';
import { treeOf } from '../support/tree-of';
import { pathText, print, type FormulaTree } from '../../index';

const printed = (source: string) => print(treeOf(source));

function expectSameFormula(source: string): void {
  const text = printed(source);

  expect(shapeOf(text)).toEqual(shapeOf(source));
  expect(printed(text)).toBe(text);
}

describe('print', () => {
  it.each([
    ['a+b*c', 'a + b * c'],
    ['((a+b))*c', '(a + b) * c'],
    ['a-(b-c)', 'a - (b - c)'],
    ['(a-b)-c', '(a - b) - c'],
    ['a and (b or c)', 'a and (b or c)'],
    ['(not a)==b', '(not a) == b'],
    ['not(a==b)', 'not a == b'],
    ['not (a) and b', 'not a and b'],
    ['-(a+b)', '-(a + b)'],
    ['-(a^b)', '-(a ^ b)'],
    ['(-a)^b', '(-a) ^ b'],
    ['a^(b^c)', 'a ^ (b ^ c)'],
    ['(a^b)^c', '(a ^ b) ^ c'],
    ['a^-b', 'a ^ -b'],
    ['a^(-(b+c))', 'a ^ -(b + c)'],
    ['a - -b', 'a - -b'],
    ['--a', '--a'],
    ['not not a', 'not not a'],
    ['(a==b)==c', '(a == b) == c'],
    ['if(a,b , 1)', 'if(a, b, 1)'],
    ['items [ 0 ] . price', 'items[0].price'],
    ['items[ * ].a[ -1 ]', 'items[*].a[-1]'],
    ['items[( -1 )]', 'items[(-1)]'],
    ["rates['US']", 'rates["US"]'],
    ['`unit-price`', '`unit-price`'],
    ['`price`.`in`', 'price.`in`'],
    ['`q\\`r\\\\`', '`q\\`r\\\\`'],
    ['@row . a', '@row.a'],
    ['@parent . @parent.a', '@parent.@parent.a'],
    ['@parent.parent', '@parent.parent'],
    ['@outer . @outer . @prev . x', '@outer.@outer.@prev.x'],
    ['@outer . @key', '@outer.@key'],
    ['@referrers( a . b [ * ] . `c d` )[*]', '@referrers(a.b[*].`c d`)[*]'],
    ['@referrers( a . b ,`c d` )[*]', '@referrers(a.b, `c d`)[*]'],
    [`'say "hi"'`, String.raw`"say \"hi\""`],
    [`"it's"`, `"it's"`],
    [String.raw`"\u{1}\u{41}\n\t\r\\"`, String.raw`"\u{1}A\n\t\r\\"`],
    [`'{ a }: {"b"}'`, '"{a}: {"b"}"'],
    [String.raw`"\{{a}\}"`, String.raw`"\{{a}\}"`],
    ['1.50', '1.5'],
    ['1e3', '1000.0'],
    ['1.0', '1.0'],
    ['2E+21', '2e+21'],
    ['1e-7', '1e-7'],
    ['0.0000001', '1e-7'],
    ['true', 'true'],
    ['if(a, null, 1)', 'if(a, null, 1)'],
  ])('should write %s as %s', (source, expected) => {
    expect(printed(source)).toBe(expected);
    expectSameFormula(source);
  });

  it.each(['\u2028', '\u00a0', '😀', '\ufeff'])(
    'should keep the character %j of a text and of a name as it is',
    (character) => {
      expectSameFormula(`"v${character}|"`);
      expectSameFormula(`\`v${character}|\` + a.\`${character}\``);
    },
  );

  it('should read every number back as the same one', () => {
    const random = createRandom(31);
    for (let i = 0; i < 2_000; i++) {
      const value = random() * 10 ** (randomInteger(random, 600) - 300);
      expectSameFormula(value.toExponential());
      expectSameFormula(value.toFixed(1 + randomInteger(random, 99)));
    }
  });

  it('should write a long chain and deep brackets', () => {
    const chain = `a${' + 1'.repeat(1_500)}`;
    const nested = `${'('.repeat(64)}a + b${')'.repeat(64)}`;

    expect(printed(chain)).toBe(chain);
    expect(printed(nested)).toBe('a + b');
  });

  it('should take only a tree', () => {
    const copy = { ...treeOf('a') };

    expect(() => print(copy as FormulaTree)).toThrow(TypeError);
  });
});

describe('pathText', () => {
  it('should write a path as a formula of the row reads it', () => {
    expect(
      pathText([
        { kind: 'field', name: 'unit prices' },
        { kind: 'entry', at: 'US' },
        { kind: 'entry', at: -1 },
        { kind: 'each' },
        { kind: 'field', name: 'a' },
      ]),
    ).toBe('`unit prices`["US"][-1][*].a');
  });
});

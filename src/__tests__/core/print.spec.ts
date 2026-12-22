import { describe, expect, it } from '@jest/globals';
import { parse, print, type FormulaTree } from '../../core';
import {
  generateExpressions,
  olderExpressions,
  probeExpressions,
  withPowers,
} from '../support/syntax-corpus';
import { createRandom, pickFrom, randomInteger } from '../support/random';

function treeOf(source: string): FormulaTree {
  const parsed = parse(source, { limits: { sourceLength: 1_000_000 } });
  if (!parsed.ok) {
    throw new Error(`${source}: ${parsed.problems[0]?.message}`);
  }
  return parsed.tree;
}

const printed = (source: string) => print(treeOf(source));

function expectSameTree(source: string): void {
  const tree = treeOf(source);
  const text = print(tree);

  expect(treeOf(text).root).toEqual(tree.root);
  expect(printed(text)).toBe(text);
}

describe('print', () => {
  it.each([
    ['a+b*c', 'a + b * c'],
    ['((a+b))*c', '(a + b) * c'],
    ['a-(b-c)', 'a - (b - c)'],
    ['(a-b)-c', 'a - b - c'],
    ['a && (b || c)', 'a && (b || c)'],
    ['-(a+b)', '-(a + b)'],
    ['-(a^b)', '-a ^ b'],
    ['(-a)^b', '(-a) ^ b'],
    ['a^(b^c)', 'a ^ b ^ c'],
    ['(a^b)^c', '(a ^ b) ^ c'],
    ['a^-b^c', 'a ^ -b ^ c'],
    ['(a^b).c', '(a ^ b).c'],
    ['!-a', '!-a'],
    ['a - -b', 'a - -b'],
    ['a?b:c?d:e', 'a ? b : c ? d : e'],
    ['(a?b:c)?d:e', '(a ? b : c) ? d : e'],
    ['a?(b?1:2):3', 'a ? b ? 1 : 2 : 3'],
    ['f(a,b , 1)', 'f(a, b, 1)'],
    ['(a ? 1 : upper)("q")', '(a ? 1 : upper)("q")'],
    ['(a+b)(c)', '(a + b)(c)'],
    ['(-a)[0]', '(-a)[0]'],
    ['items [ 0 ] . price', 'items[0].price'],
    ['items[-1]', 'items[-1]'],
    ['items[ * ].a{ * }', 'items[*].a{*}'],
    ["['unit-price']", '["unit-price"]'],
    ["a['b']", 'a["b"]'],
    ['a["it\\"s"]', 'a["it\\"s"]'],
    ['/a.b', '/a.b'],
    ['/["a"]', '/a'],
    ['/["a b"]', '/["a b"]'],
    ['/2', '/2'],
    ["../../['x.y']", '../../["x.y"]'],
    ['#parent.index', '#parent.index'],
    ['(#parent).index', '#parent .index'],
    ['(@prev).price', '@prev.price'],
    ['TRUE', 'TRUE'],
    ['true', 'true'],
    ['null', 'null'],
    ['\'say "hi"\'', '"say \\"hi\\""'],
    ['"back\\\\slash"', '"back\\\\slash"'],
    ['007', '7'],
    ['0.10', '0.1'],
    ['0.0000001', '0.0000001'],
    ['0.00000012345', '0.00000012345'],
    ['1000000000000000000000', '1000000000000000000000'],
    ['123400000000000000000000000', '123400000000000000000000000'],
  ])('should write %s as %s', (source, expected) => {
    expect(printed(source)).toBe(expected);
    expectSameTree(source);
  });

  it.each(['\t', '\n', '\r', '\0', '\u001f', '\u2028', '\ud800', '\\\n'])(
    'should keep the character %j of a text and of a name as it is',
    (character) => {
      expectSameTree(`a + "v${character}|"`);
      expectSameTree(`["v${character}|"] + a["${character}"]`);
    },
  );

  it.each(['1.7976931348623157', '5'])(
    'should write the largest and the smallest number of digits %s',
    (digits) => {
      const [whole = '', part = ''] = digits.split('.');
      expectSameTree(`${whole}${part}${'0'.repeat(308 - part.length)}`);
      expectSameTree(`0.${'0'.repeat(323)}${whole}`);
    },
  );

  it('should keep a number too large to be one', () => {
    expectSameTree('9'.repeat(400));
  });

  it('should never write an exponent for a number', () => {
    const random = createRandom(31);
    const digits = '0123456789';
    for (let i = 0; i < 2_000; i++) {
      const text = () =>
        Array.from({ length: 1 + randomInteger(random, 40) }, () =>
          pickFrom(random, [...digits]),
        ).join('');
      const source = randomInteger(random, 2) ? text() : `${text()}.${text()}`;
      const { root } = treeOf(source);

      expect(treeOf(print(treeOf(source))).root).toEqual(root);
      expect(print(treeOf(source))).toMatch(/^\d+(\.\d+)?$/);
    }
  });

  it('should need no deeper brackets than the source', () => {
    const nested = `${'('.repeat(64)}a + b${')'.repeat(64)}`;
    const powers = `${'-2 ^ '.repeat(1_000)}2`;

    expect(printed(nested)).toBe('a + b');
    expect(printed(powers)).toBe(powers);
  });

  it('should write long chains of every kind', () => {
    const chains = [
      `a${' + 1'.repeat(1_500)}`,
      `a${'.b'.repeat(2_000)}`,
      `${'a ? 1 : '.repeat(1_000)}2`,
      `${'!'.repeat(4_000)}a`,
    ];

    for (const chain of chains) {
      expect(parse(chain, { limits: { nestingDepth: 1 } }).ok).toBe(true);
      expect(printed(chain)).toBe(chain);
    }
  });

  it('should be read back as the same tree', () => {
    const sources = [
      ...probeExpressions(),
      ...olderExpressions(),
      ...withPowers(generateExpressions(32, 5_000)),
      ...generateExpressions(33, 15_000),
    ];
    let printedTrees = 0;
    for (const source of sources) {
      const parsed = parse(source);
      if (parsed.ok) {
        const again = parse(print(parsed.tree));

        expect(again.ok && again.tree.root).toEqual(parsed.tree.root);
        printedTrees++;
      }
    }

    expect(printedTrees).toBeGreaterThan(15_000);
  });

  it('should take only a tree', () => {
    const copy = { ...treeOf('a') };

    expect(() => print(copy as FormulaTree)).toThrow(TypeError);
  });
});

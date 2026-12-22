import { describe, expect, it } from '@jest/globals';
import { orderOf } from '../../index';

type Dependencies = Readonly<Record<string, readonly string[]>>;

const orderIn = (dependencies: Dependencies) =>
  orderOf(new Map(Object.entries(dependencies)));

describe('the order of what depends on one another', () => {
  it.each<[string, Dependencies, string]>([
    ['nothing', {}, ''],
    ['what depends on nothing', { a: [] }, 'a'],
    ['a chain', { c: ['b'], b: ['a'] }, 'a b c'],
    ['two ways to one', { d: ['b', 'c'], b: ['a'], c: ['a'] }, 'a b c d'],
    ['two that are apart', { b: ['a'], d: ['c'] }, 'a b c d'],
    ['one named twice', { b: ['a', 'a'] }, 'a b'],
  ])('should have %s from its end', (_name, dependencies, order) => {
    expect(orderIn(dependencies)).toEqual({
      ok: true,
      order: order.split(' ').filter(Boolean),
    });
  });

  it.each<[string, Dependencies, string[]]>([
    ['itself', { a: ['a'] }, ['a', 'a']],
    ['two others', { a: ['b'], b: ['c'], c: ['a'] }, ['a', 'b', 'c', 'a']],
    ['a way into it', { x: ['a'], a: ['b'], b: ['a'] }, ['a', 'b', 'a']],
  ])('should be a cycle through %s', (_name, dependencies, cycle) => {
    expect(orderIn(dependencies)).toEqual({ ok: false, cycle });
  });

  it('should take any names and any iterable of them', () => {
    const dependencies = new Map([
      ['constructor', new Set(['__proto__'])],
      ['__proto__', new Set<string>()],
    ]);

    expect(orderOf(dependencies)).toEqual({
      ok: true,
      order: ['__proto__', 'constructor'],
    });
  });

  it.each([null, undefined, 5, {}, ['a'], new Map([['a', 5]])])(
    'should not be asked of %p',
    (given) => {
      expect(() => orderOf(given as never)).toThrow(TypeError);
    },
  );
});

describe('a chain too long for the call stack', () => {
  const LENGTH = 100_000;
  const chain = (last: string[]) =>
    orderOf(
      new Map(
        Array.from({ length: LENGTH + 1 }, (_, i) => [
          `f${i}`,
          i < LENGTH ? [`f${i + 1}`] : last,
        ]),
      ),
    );

  it('should be ordered from its end', () => {
    const outcome = chain([]);
    const order = outcome.ok ? outcome.order : [];

    expect([order.length, order[0], order.at(-1)]).toEqual([
      LENGTH + 1,
      `f${LENGTH}`,
      'f0',
    ]);
  });

  it('should be found when it is a cycle', () => {
    const outcome = chain(['f0']);

    expect(outcome.ok ? [] : outcome.cycle).toHaveLength(LENGTH + 2);
  });
});

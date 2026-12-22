import { describe, expect, it } from '@jest/globals';
import {
  buildDependencyGraph,
  detectCircularDependencies,
  getTopologicalOrder,
} from '../dependency-graph';

type Dependencies = Readonly<Record<string, readonly string[]>>;

describe('buildDependencyGraph', () => {
  it('should have what is depended on among the nodes', () => {
    expect(buildDependencyGraph({ tax: ['price'], fee: [] })).toEqual({
      nodes: new Set(['tax', 'price', 'fee']),
      edges: new Map([
        ['tax', new Set(['price'])],
        ['fee', new Set()],
      ]),
    });
  });
});

describe('getTopologicalOrder', () => {
  it.each<[string, Dependencies, string]>([
    ['nothing', {}, ''],
    ['a chain', { c: ['b'], b: ['a'] }, 'a b c'],
    ['two ways to one', { d: ['b', 'c'], b: ['a'], c: ['a'] }, 'a b c d'],
    ['two that are apart', { b: ['a'], d: ['c'] }, 'a b c d'],
  ])('should order %s', (_name, dependencies, order) => {
    expect(getTopologicalOrder(buildDependencyGraph(dependencies))).toEqual({
      success: true,
      order: order.split(' ').filter(Boolean),
    });
  });

  it('should tell of a cycle', () => {
    const graph = buildDependencyGraph({ a: ['b'], b: ['a'] });

    expect(getTopologicalOrder(graph)).toEqual({
      success: false,
      order: [],
      error: 'Circular dependency detected: a -> b -> a',
    });
  });
});

describe('detectCircularDependencies', () => {
  it.each<[string, Dependencies, string[] | null]>([
    ['itself', { a: ['a'] }, ['a', 'a']],
    ['two others', { a: ['b'], b: ['c'], c: ['a'] }, ['a', 'b', 'c', 'a']],
    ['a way into it', { x: ['a'], a: ['b'], b: ['a'] }, ['a', 'b', 'a']],
    ['two ways to one', { d: ['b', 'c'], b: ['a'], c: ['a'] }, null],
  ])('should follow %s', (_name, dependencies, cycle) => {
    expect(
      detectCircularDependencies(buildDependencyGraph(dependencies)),
    ).toEqual({ hasCircular: cycle !== null, cycle });
  });
});

describe('a chain too long for the call stack', () => {
  const LENGTH = 100_000;
  const chain = (last: string[]) =>
    buildDependencyGraph({
      ...Object.fromEntries(
        Array.from({ length: LENGTH }, (_, i) => [`f${i}`, [`f${i + 1}`]]),
      ),
      [`f${LENGTH}`]: last,
    });

  it('should be ordered from its end', () => {
    const { order } = getTopologicalOrder(chain([]));

    expect([order.length, order[0], order.at(-1)]).toEqual([
      LENGTH + 1,
      `f${LENGTH}`,
      'f0',
    ]);
  });

  it('should be found when it is a cycle', () => {
    const { cycle } = detectCircularDependencies(chain(['f0']));

    expect(cycle).toHaveLength(LENGTH + 2);
  });
});

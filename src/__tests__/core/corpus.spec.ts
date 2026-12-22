import { describe, expect, it } from '@jest/globals';
import {
  probeExpressions,
  specificationExpressions,
} from '../support/syntax-corpus';
import {
  compare,
  MODES,
  publishedOutcomeOf,
  type Comparison,
  type Mode,
} from './corpus-comparison';

function countBy<T>(
  items: readonly T[],
  keyOf: (item: T) => string | undefined,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = keyOf(item);
    if (key !== undefined) {
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}

const comparisons: Record<Mode, Comparison[]> = {
  context: [],
  item: [],
  root: [],
};
for (const mode of MODES) {
  comparisons[mode] = probeExpressions().map((source) => compare(source, mode));
}

describe('the 749 inventory expressions against the old evaluator', () => {
  it.each(MODES)('should differ only by a named rule, mode %s', (mode) => {
    const unexplained = comparisons[mode].filter(
      ({ bucket }) => bucket === 'unexplained',
    );

    expect(unexplained).toEqual([]);
  });

  it.each(MODES)('should keep the known counts, mode %s', (mode) => {
    expect({
      buckets: countBy(comparisons[mode], ({ bucket }) => bucket),
      bothRefuse: comparisons[mode].filter(
        ({ old, current }) => 'throws' in old && !current.ok,
      ).length,
      rules: countBy(comparisons[mode], ({ rule }) => rule),
    }).toMatchSnapshot();
  });
});

describe('the published examples', () => {
  const examples = [
    ...new Set(
      specificationExpressions().map((text) =>
        text.replace(/\/\/.*$/, '').trim(),
      ),
    ),
  ];

  it('should give a value, except the known ones', () => {
    const refused = examples.flatMap((source) => {
      const outcome = publishedOutcomeOf(source);
      return outcome.ok
        ? []
        : [`${source} => ${outcome.reason}: ${outcome.message}`];
    });

    expect({ examples: examples.length, refused }).toMatchSnapshot();
  });
});

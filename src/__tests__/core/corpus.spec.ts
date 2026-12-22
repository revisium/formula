import { describe, expect, it } from '@jest/globals';
import { run } from '../../core';
import { itemFormulas, rowFormulas } from './corpus';
import { probeData } from './corpus-row';

function resultsOf(formulas: readonly string[], field?: string): string {
  const lines = formulas.map((source) => {
    const outcome = run(source, probeData(), { field });
    const result = outcome.ok
      ? JSON.stringify(outcome.value)
      : `${outcome.reason} at ${outcome.offset}`;
    return `${source}  ->  ${result}`;
  });
  return lines.join('\n');
}

describe('the corpus', () => {
  it('should give the same over the row', () => {
    expect(resultsOf(rowFormulas)).toMatchSnapshot();
  });

  it('should give the same over an item of a list', () => {
    expect(resultsOf(itemFormulas, 'items[1].total')).toMatchSnapshot();
  });
});

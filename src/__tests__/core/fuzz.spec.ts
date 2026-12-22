import { describe, expect, it } from '@jest/globals';
import {
  examine,
  randomSubject,
  spoil,
  TypedExpressionGenerator,
} from '../support/core-fuzz';
import { createRandom } from '../support/random';
import { generateExpressions, withPowers } from '../support/syntax-corpus';

const CASES = 4_000;

// `pnpm exec tsx scripts/fuzz-core.ts` runs the same checks over many more cases.
describe('random formulas over random rows', () => {
  it('should keep the announced kinds when the row matches its types', () => {
    const random = createRandom(11);
    const verdicts = new Set<string>();
    for (let i = 0; i < CASES; i++) {
      const subject = randomSubject(random);
      const generator = new TypedExpressionGenerator(random, subject);
      verdicts.add(examine(generator.expression(), subject, true));
    }

    expect(verdicts).toEqual(new Set(['failure', 'null', 'problem', 'value']));
  });

  it('should never throw over a hostile row', () => {
    const random = createRandom(12);
    const grammar = withPowers(generateExpressions(12, Infinity));
    const verdicts = new Set<string>();
    for (let i = 0; i < CASES; i++) {
      const subject = randomSubject(random);
      const generator = new TypedExpressionGenerator(random, subject);
      const { context } = subject;
      const rootData = spoil(random, context.rootData);
      const source =
        i % 2 === 0 ? generator.expression() : (grammar.next().value as string);
      const spoilt = {
        ...subject,
        context: { ...context, rootData },
      } as typeof subject;
      verdicts.add(examine(source, spoilt, false));
    }

    expect(verdicts).toContain('failure');
    expect(verdicts).toContain('value');
  });
});

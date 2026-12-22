// Usage: pnpm exec tsx scripts/fuzz-core.ts [count] [seed]
import {
  examine,
  randomSubject,
  spoil,
  TypedExpressionGenerator,
  type FuzzSubject,
} from '../src/__tests__/support/core-fuzz';
import { createRandom } from '../src/__tests__/support/random';
import {
  generateExpressions,
  hostileTexts,
  withPowers,
} from '../src/__tests__/support/syntax-corpus';

const count = Number(process.argv[2] ?? 200_000);
const seed = Number(process.argv[3] ?? 1);
const SLOW_MS = 100;

const random = createRandom(seed);
const grammar = withPowers(generateExpressions(seed, Infinity));
const texts = hostileTexts(seed, Infinity);

const sources: Record<string, (subject: FuzzSubject) => string> = {
  typed: (subject) =>
    new TypedExpressionGenerator(random, subject).expression(),
  grammar: () => grammar.next().value as string,
  text: () => texts.next().value as string,
};

const verdicts: Record<string, Record<string, number>> = {};
let slowest = { ms: 0, source: '' };

function fuzz(kind: string, isFaithful: boolean): void {
  const counts = (verdicts[`${kind}, ${isFaithful ? 'JSON' : 'hostile'}`] ??=
    {});
  const subject = randomSubject(random);
  const { context } = subject;
  const rootData = isFaithful
    ? context.rootData
    : (spoil(random, context.rootData) as typeof context.rootData);
  const source = sources[kind]?.(subject) ?? '';

  const startedAt = performance.now();
  const verdict = examine(
    source,
    { ...subject, context: { ...context, rootData } },
    isFaithful,
  );
  const ms = performance.now() - startedAt;

  counts[verdict] = (counts[verdict] ?? 0) + 1;
  if (ms > slowest.ms) {
    slowest = { ms, source };
  }
}

for (let i = 0; i < count; i++) {
  const isFaithful = i % 4 !== 0;
  const kind = ['typed', 'grammar', 'typed', 'grammar', 'text'][i % 5] ?? '';
  fuzz(kind, isFaithful);
}

console.log({ count, seed });
console.table(verdicts);
console.log(
  `slowest: ${slowest.ms.toFixed(1)} ms, ${slowest.source.length} characters`,
  JSON.stringify(slowest.source.slice(0, 120)),
);
if (slowest.ms > SLOW_MS) {
  process.exitCode = 1;
}

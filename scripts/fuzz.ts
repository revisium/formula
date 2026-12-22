// Usage: pnpm exec tsx scripts/fuzz.ts [count] [seed]
import {
  anyFormulas,
  hostileTexts,
  mutated,
} from '../src/__tests__/support/any-formulas';
import { examine } from '../src/__tests__/support/examine';
import { createRandom } from '../src/__tests__/support/random';
import {
  randomSubject,
  spoil,
  type Data,
  type Subject,
} from '../src/__tests__/support/random-row';
import { TypedFormulas } from '../src/__tests__/support/typed-formulas';
import { parse, run } from '../src';

const count = Number(process.argv[2] ?? 200_000);
const seed = Number(process.argv[3] ?? 1);
const SLOW_MS = 100;

const random = createRandom(seed);
const formulas = anyFormulas(seed);
const texts = hostileTexts(seed);

const typed = (subject: Subject) => new TypedFormulas(random, subject).next();

const SOURCES: Record<string, (subject: Subject) => string> = {
  typed,
  'any formula': () => formulas.next().value as string,
  'typed again': typed,
  mutated: (subject) => mutated(random, typed(subject)),
  text: () => texts.next().value as string,
};

const verdicts: Record<string, Record<string, number>> = {};
let slowest = { ms: 0, source: '' };

for (let i = 0; i < count; i++) {
  const kind = Object.keys(SOURCES)[i % 5] as string;
  const isFaithful = i % 4 !== 0;
  const faithful = randomSubject(random);
  const row = (isFaithful ? faithful.row : spoil(random, faithful.row)) as Data;
  const subject = { ...faithful, row };
  const source = SOURCES[kind]?.(subject) ?? '';

  const startedAt = performance.now();
  parse(source);
  run(source, row, { field: subject.field });
  const ms = performance.now() - startedAt;
  if (ms > slowest.ms) {
    slowest = { ms, source };
  }

  const verdict = examine(source, subject, isFaithful);
  const counts = (verdicts[`${kind}, ${isFaithful ? 'JSON' : 'hostile'}`] ??=
    {});
  counts[verdict] = (counts[verdict] ?? 0) + 1;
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

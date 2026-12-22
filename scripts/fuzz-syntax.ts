// Usage: pnpm exec tsx scripts/fuzz-syntax.ts [count] [seed]
import { hostileTexts } from '../src/__tests__/support/syntax-corpus';
import { FormulaSyntaxError, parseSyntax } from '../src/syntax';

const count = Number(process.argv[2] ?? 200_000);
const seed = Number(process.argv[3] ?? 1);

let accepted = 0;
let rejected = 0;
let longest = 0;
let slowest = { ms: 0, text: '' };
const rejections = new Map<string, number>();

for (const text of hostileTexts(seed, count)) {
  longest = Math.max(longest, text.length);
  const startedAt = performance.now();
  try {
    parseSyntax(text);
    accepted++;
  } catch (error) {
    if (!(error instanceof FormulaSyntaxError)) {
      console.error('Unexpected exception for', JSON.stringify(text));
      throw error;
    }
    rejected++;
    const kind = error.message.replace(/`[^]*?`/g, '`…`');
    rejections.set(kind, (rejections.get(kind) ?? 0) + 1);
  }
  const ms = performance.now() - startedAt;
  if (ms > slowest.ms) {
    slowest = { ms, text };
  }
}

console.log({ count, seed, accepted, rejected, longest });
console.log(rejections);
console.log(
  `slowest: ${slowest.ms.toFixed(2)} ms, ${slowest.text.length} chars, starts with`,
  JSON.stringify(slowest.text.slice(0, 80)),
);

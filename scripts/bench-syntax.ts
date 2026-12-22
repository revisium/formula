// Usage: pnpm run build && pnpm exec tsx scripts/bench-syntax.ts <old dist/index.cjs>
// Compares parsing with the reference Ohm grammar, and evaluate() with an older build.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { grammar } from '../src/__tests__/support/reference-syntax/grammar';
import { semantics } from '../src/__tests__/support/reference-syntax/semantics';
import { parseSyntax } from '../src/syntax';

type Evaluate = (expression: string, data: Record<string, unknown>) => unknown;

const ROUNDS = 15;
const ROUND_MS = 40;

const FORMULAS = [
  'price * quantity * (1 + taxRate) - 5',
  'round(max(abs(b), min(a, 10), sqrt(16)) * 1.5, 2)',
  'price * quantity * (1 - ../discount)',
  'sum(items[*].price)',
];

const DATA = {
  price: 100,
  quantity: 3,
  taxRate: 0.2,
  discount: 0.1,
  a: 1,
  b: 2,
  items: [{ price: 10 }, { price: 20 }],
};

function formulaOfLength(length: number): string {
  const block = `if(price > 10 && quantity != 0, round(price * quantity, 2), items[0].price)`;
  let text = block;
  while (text.length + block.length + 3 <= length) {
    text += ` + ${block}`;
  }
  return text;
}

function parseWithOhm(expression: string): unknown {
  return semantics(grammar.match(expression)).toAST();
}

function medianMicroseconds(run: (iteration: number) => unknown): number {
  let iteration = 0;
  const round = (): number => {
    const startedAt = performance.now();
    let runs = 0;
    while (performance.now() - startedAt < ROUND_MS) {
      run(iteration++);
      runs++;
    }
    return ((performance.now() - startedAt) * 1000) / runs;
  };
  round();
  const times = Array.from({ length: ROUNDS }, round).sort((x, y) => x - y);
  return times[Math.floor(ROUNDS / 2)]!;
}

function row(
  name: string,
  runOld: (iteration: number) => unknown,
  runNew: (iteration: number) => unknown,
) {
  const before = medianMicroseconds(runOld);
  const after = medianMicroseconds(runNew);
  return {
    name,
    'old, µs': before.toFixed(2),
    'new, µs': after.toFixed(2),
    ratio: (before / after).toFixed(1),
  };
}

const load = createRequire(import.meta.url);
const evaluateOf = (path: string) =>
  (load(resolve(path)) as { evaluate: Evaluate }).evaluate;

const oldBuild = process.argv[2];
const long = [formulaOfLength(1000), formulaOfLength(9900)];

console.log('Text to tree');
console.table(
  [...FORMULAS, ...long].map((text) =>
    row(
      text.length > 60 ? `${text.length} chars` : text,
      () => parseWithOhm(text),
      () => parseSyntax(text),
    ),
  ),
);

if (oldBuild) {
  const before = evaluateOf(oldBuild);
  const after = evaluateOf('dist/index.cjs');

  console.log('evaluate(), new text on every call');
  console.table(
    [...FORMULAS, long[0]!].map((text) =>
      row(
        text.length > 60 ? `${text.length} chars` : text,
        (i) => before(`${text} + ${i}`, DATA),
        (i) => after(`${text} + ${i}`, DATA),
      ),
    ),
  );

  console.log('evaluate(), cached formula');
  console.table(
    FORMULAS.map((text) =>
      row(
        text,
        () => before(text, DATA),
        () => after(text, DATA),
      ),
    ),
  );
}

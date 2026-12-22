// Usage: pnpm exec tsx scripts/bench.ts
// Microseconds of every stage, medians of several rounds.
import { compile, fieldTypes, jsonValues, parse, run } from '../src';

const ROUNDS = 11;
const ROUND_MS = 30;

const FORMULAS = [
  'price * quantity * (1 + taxRate) - 5',
  'round(max(abs(b), min(a, 10), sqrt(16)) * 1.5, 2)',
  'price * quantity * (1 - /discount)',
  'sum(items[*].price)',
];

const rootData = {
  price: 100,
  quantity: 3,
  taxRate: 0.2,
  discount: 0.1,
  a: 1,
  b: 2,
  items: Array.from({ length: 20 }, (_, index) => ({ price: index + 1 })),
};

const types = fieldTypes({
  price: 'number',
  quantity: 'number',
  taxRate: 'number',
  discount: 'number',
  a: 'number',
  b: 'number',
  items: [{ price: 'number' }],
});

function median(measured: (iteration: number) => unknown): string {
  let iteration = 0;
  const round = (): number => {
    const startedAt = performance.now();
    let calls = 0;
    while (performance.now() - startedAt < ROUND_MS) {
      measured(iteration++);
      calls++;
    }
    return ((performance.now() - startedAt) * 1000) / calls;
  };
  round();
  const times = Array.from({ length: ROUNDS }, round).sort((a, b) => a - b);
  return times[Math.floor(ROUNDS / 2)]!.toFixed(2);
}

console.table(
  FORMULAS.map((source) => {
    const compiled = compile(source, types);
    if (!compiled.ok) {
      throw new Error(compiled.problems[0]?.message);
    }
    const { formula } = compiled;
    return {
      source,
      parse: median(() => parse(source)),
      compile: median(() => compile(source, types)),
      evaluate: median(() => formula.evaluate(jsonValues({ rootData }))),
      'run, cached': median(() => run(source, rootData)),
      'run, cold': median((i) => run(`${source} + ${i}`, rootData)),
    };
  }),
);

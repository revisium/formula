// Usage: pnpm exec tsx scripts/bench.ts
// Microseconds of every stage, medians of several rounds.
import { compile, fieldTypes, jsonValues, parse, run } from '../src';

const ROUNDS = 11;
const ROUND_MS = 30;

const FORMULAS = [
  'price * quantity * (1 + taxRate) - 5',
  'round(max(abs(b), min(a, 10), sqrt(16)) * 1.5, 2)',
  'price * quantity * (1 - @parent.discount)',
  'sum(items[*].price)',
  'sum(if(items[*].gift, 0, items[*].price * items[*].qty))',
];

/** Every formula is computed in the object `order`. */
const field = 'order.total';

const rootData = {
  discount: 0.1,
  order: {
    price: 100,
    quantity: 3,
    taxRate: 0.2,
    a: 1,
    b: 2,
    items: Array.from({ length: 20 }, (_, index) => ({
      price: index + 1,
      qty: 2,
      gift: index % 4 === 0,
    })),
  },
};

const types = fieldTypes(
  {
    discount: 'number',
    order: {
      price: 'number',
      quantity: 'number',
      taxRate: 'number',
      a: 'number',
      b: 'number',
      items: [{ price: 'number', qty: 'integer', gift: 'boolean' }],
    },
  },
  field,
);

function median(measured: () => unknown): string {
  const round = (): number => {
    const startedAt = performance.now();
    let calls = 0;
    while (performance.now() - startedAt < ROUND_MS) {
      measured();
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
      evaluate: median(() => formula.evaluate(jsonValues({ rootData, field }))),
      run: median(() => run(source, rootData, { field })),
    };
  }),
);

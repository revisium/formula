// Usage: pnpm exec tsx scripts/bench.ts
// Microseconds of every stage, medians of several rounds.
import {
  compile,
  compileRow,
  fieldTypes,
  jsonValues,
  parse,
  run,
} from '../src';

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
      evaluate: median(() => formula.evaluate(jsonValues(rootData, field))),
      run: median(() => run(source, rootData, { field })),
    };
  }),
);

/** A whole row: five formulas of its own and three for each of its hundred items. */
const rowFormulas = new Map([
  ['subtotal', 'sum(items[*].net)'],
  ['tax', 'round(subtotal * taxRate, 2)'],
  ['total', 'subtotal + tax'],
  ['average', 'total / count(items[*])'],
  ['label', '"{format(total, 2)} for {count(items[*])}"'],
  ['items[*].gross', 'price * qty'],
  ['items[*].net', 'gross * (1 - @parent.discount)'],
  ['items[*].running', 'coalesce(@prev.running, 0) + net'],
]);

const rowFields = {
  taxRate: 'number',
  discount: 'number',
  subtotal: 'number',
  tax: 'number',
  total: 'number',
  average: 'number',
  label: 'text',
  items: [
    {
      price: 'number',
      qty: 'integer',
      gross: 'number',
      net: 'number',
      running: 'number',
    },
  ],
} as const;

const typesAt = (place: string) => fieldTypes(rowFields, place);

const row = {
  taxRate: 0.2,
  discount: 0.1,
  items: Array.from({ length: 100 }, (_, index) => ({
    price: index + 1,
    qty: 2,
  })),
};

const compiledRow = compileRow(rowFormulas, typesAt);
if (!compiledRow.ok) {
  throw new Error(compiledRow.problems[0]?.message);
}
const { document } = compiledRow;
const alone = document.order.flatMap((place) => {
  const compiled = compile(rowFormulas.get(place)!, typesAt(place));
  if (!compiled.ok) {
    throw new Error(place);
  }
  const { formula } = compiled;
  const paths = place.includes('[*]')
    ? row.items.map((_, index) => place.replace('*', String(index)))
    : [place];
  return paths.map((path) => ({ formula, path }));
});

console.table({
  '5 formulas of a row and 3 for each of 100 items': {
    compile: median(() => compileRow(rowFormulas, typesAt)),
    evaluate: median(() => document.evaluate(row)),
    'one by one, without the writing': median(() =>
      alone.map(({ formula, path }) => formula.evaluate(jsonValues(row, path))),
    ),
  },
});

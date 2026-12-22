// Usage: pnpm exec tsx scripts/measure-limits.ts
// Runs the worst input found for each default limit in a process of its own.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, type FormulaLimits } from '../src/core';

type Data = Record<string, unknown>;

interface Attack {
  readonly limit: string;
  readonly source: string;
  readonly data?: () => Data;
  readonly limits?: Partial<FormulaLimits>;
  /** How many different formulas to compute, for the cache. */
  readonly formulas?: number;
}

const times = (text: string, count: number, separator = '') =>
  Array.from({ length: count }, () => text).join(separator);

const list = (length: number, item: (index: number) => unknown = () => 1.5) =>
  Array.from({ length }, (_, index) => item(index));

const wide = (length: number) => 'ж'.repeat(length);

const doubled = (depth: number) => {
  let source = '"xxxxxxxx"';
  for (let i = 0; i < depth; i++) {
    source = `replaceall(${source}, "x", "xxxxxxxx")`;
  }
  return `length(${source})`;
};

const million = () => ({ l: list(1_000_000), x: 1.23456789, s: wide(1e6) });

const attacks: Record<string, Attack> = {
  'longest chain': { limit: 'sourceLength', source: `1${times('+1', 2_499)}` },
  'longest text': { limit: 'sourceLength', source: `"${times('a', 9_998)}"` },
  'too long': { limit: 'sourceLength', source: times('a+', 500_000) },
  'unknown fields': { limit: 'treeNodes', source: times('b', 2_500, '+') },
  'unary chain': { limit: 'treeNodes', source: `${times('-', 4_998)}1` },
  'many calls': { limit: 'treeNodes', source: times('abs(1)', 1_250, '+') },
  brackets: {
    limit: 'nestingDepth',
    source: `${times('(', 64)}1${times(')', 64)}`,
  },
  'nested calls': {
    limit: 'nestingDepth',
    source: `${times('abs(', 64)}1${times(')', 64)}`,
  },
  'nested ternaries': {
    limit: 'nestingDepth',
    source: `${times('true ? ', 64)}1${times(' : 2', 64)}`,
  },
  'doubling text (A1)': { limit: 'stringLength', source: doubled(8) },
  'longest text produced': {
    limit: 'stringLength',
    source: 'length(replaceall(s, "ж", "ы"))',
    data: () => ({ s: wide(950_000) }),
  },
  'texts held at once': {
    limit: 'work',
    source: `concat(${times('upper(s)', 60, ', ')})`,
    data: () => ({ s: wide(1e6) }),
  },
  'long search (A2)': {
    limit: 'work',
    source: 'contains(s, t)',
    data: () => ({ s: 'x'.repeat(4e6), t: `${'x'.repeat(1e6)}y` }),
  },
  'short search': {
    limit: 'work',
    source: 'contains(s, "xxxxxxxxxxxxxxxy")',
    data: () => ({ s: 'x'.repeat(3.9e6) }),
  },
  'repeated search': {
    limit: 'work',
    source: times('contains(s, t)', 200, '||'),
    data: () => ({ s: 'x'.repeat(65_000), t: `y${'x'.repeat(32_000)}` }),
  },
  'joins of joins (A3)': {
    limit: 'work',
    source: 'length(join(i, join(i, join(i, join(i, "xx")))))',
    data: () => ({ i: list(100, () => 'ab') }),
  },
  'sum of a list': { limit: 'work', source: 'sum(l)', data: million },
  'sum of products': {
    limit: 'work',
    source: 'sum(l[*].a * l[*].a)',
    data: () => ({ l: list(400_000, () => ({ a: 1 })) }),
  },
  'power of items': { limit: 'work', source: 'sum(l[*] ^ x)', data: million },
  'round for every item': {
    limit: 'work',
    source: 'sum(l[*] * round(x, 7))',
    data: million,
  },
  'logarithm for every item': {
    limit: 'work',
    source: 'sum(l[*] * log(x))',
    data: million,
  },
  'numbers as text': {
    limit: 'work',
    source: 'length(join("" + l[*], ""))',
    data: () => ({ l: list(500_000, (index) => index / 7) }),
  },
  'tonumber for every item': {
    limit: 'work',
    source: 'sum(l[*] * tonumber(t))',
    data: () => ({ ...million(), t: '1234567890.123456789e-5' }),
  },
  'many sums (B1)': {
    limit: 'work',
    source: `min(${times('count(l)', 330, ',')})`,
    data: million,
  },
  'dictionary keys (B2)': {
    limit: 'work',
    source: `min(${times('count(d{*})', 330, ',')})`,
    data: () => ({
      d: Object.fromEntries(
        list(5_000, (index) => [`${'k'.repeat(200)}${index}`, 1]) as [
          string,
          number,
        ][],
      ),
    }),
  },
  'huge dictionary': {
    limit: 'work',
    source: 'count(d{*})',
    data: () => ({
      d: Object.fromEntries(
        list(2_000_000, (index) => [`k${index}`, 1]) as [string, number][],
      ),
    }),
  },
  'deep brackets (B3)': { limit: 'nestingDepth', source: times('(', 9_999) },
  'arm not chosen': {
    limit: 'work',
    source: `true ? 1 : min(${times('count(l)', 20, ',')})`,
    data: million,
  },
  'full cache': {
    limit: 'cachedSource',
    source: times('1', 990, '+'),
    formulas: 1_000,
  },
  'full cache of 400,000 characters': {
    limit: 'cachedSource',
    source: times('1', 990, '+'),
    formulas: 1_000,
    limits: { cachedSource: 400_000 },
  },
};

function measure({ source, data, limits, formulas = 1 }: Attack) {
  const row = data?.() ?? {};
  run('1 + 1', { a: 1 });
  globalThis.gc?.();
  const before = process.memoryUsage();
  const peakBefore = process.resourceUsage().maxRSS;
  const startedAt = performance.now();
  let outcome = run(source, row, limits ? { limits } : undefined);
  const ms = performance.now() - startedAt;
  const peak = process.resourceUsage().maxRSS - peakBefore;
  for (let i = 1; i < formulas; i++) {
    outcome = run(`${source}+${i}`, row, limits ? { limits } : undefined);
  }
  globalThis.gc?.();
  const kept = process.memoryUsage().heapUsed - before.heapUsed;
  const warm = performance.now();
  run(source, row, limits ? { limits } : undefined);
  return {
    ms: Number(ms.toFixed(1)),
    warmMs: Number((performance.now() - warm).toFixed(1)),
    peakMB: Number((peak / 1024).toFixed(1)),
    keptMB: Number((kept / 1024 / 1024).toFixed(1)),
    outcome: outcome.ok
      ? String(outcome.value).slice(0, 24)
      : `${outcome.reason}: ${outcome.message.slice(0, 60)}`,
  };
}

const [chosen] = process.argv.slice(2);
if (chosen) {
  console.log(JSON.stringify(measure(attacks[chosen] as Attack)));
} else {
  const rows: Record<string, unknown> = {};
  for (const [name, { limit }] of Object.entries(attacks)) {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      [
        '--expose-gc',
        '--no-warnings',
        '--import',
        'tsx',
        fileURLToPath(import.meta.url),
        name,
      ],
      { encoding: 'utf8' },
    );
    rows[name] = stdout
      ? { limit, ...(JSON.parse(stdout) as object) }
      : { limit, outcome: stderr.slice(-200) };
  }
  console.table(rows);
}

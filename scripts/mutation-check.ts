// Usage: pnpm exec tsx scripts/mutation-check.ts [part of an area or of a file name]
// Plants the defects of `mutants.ts` one at a time and tells which of them the tests let live.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mutants, type Mutant } from './mutants';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TIMEOUT_MS = 120_000;

/** The generated documents repeat the code, so they would notice what no test asserts. */
const NOT_COUNTED = 'docs.spec';
const FIRST =
  '__tests__/(?:language/(?:language|worked)|formula/(?:api|bounded|messages)|check|context|document|evaluation|syntax)';

type Verdict = 'killed' | 'killed by random formulas' | 'hung' | 'survived';

interface Report {
  readonly testResults: readonly {
    readonly name: string;
    readonly status: string;
    readonly assertionResults: readonly unknown[];
  }[];
}

/** The suites that failed; a suite that could not even be loaded proves nothing. */
function failedSuites(args: readonly string[]): string[] | undefined {
  const { stdout, error } = spawnSync(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- a developer's own pnpm
    'pnpm',
    ['exec', 'jest', '--json', '--silent', '--maxWorkers=4', ...args],
    {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '--experimental-vm-modules' },
      maxBuffer: 1e9,
      timeout: TIMEOUT_MS,
    },
  );
  if (error) {
    return undefined;
  }
  const report = JSON.parse(stdout.slice(stdout.indexOf('{"'))) as Report;
  const failed = report.testResults.filter(({ status }) => status === 'failed');
  const broken = failed.filter(
    ({ assertionResults }) => assertionResults.length === 0,
  );
  if (broken.length > 0) {
    throw new Error(`Not loaded: ${broken.map(({ name }) => name).join()}`);
  }
  return failed.map(({ name }) => name);
}

function verdictOf(): Verdict {
  const quick = failedSuites(['--testPathPattern', FIRST]);
  if (!quick) {
    return 'hung';
  }
  if (quick.length > 0) {
    return 'killed';
  }
  const all = failedSuites(['--testPathIgnorePatterns', NOT_COUNTED]);
  if (!all) {
    return 'hung';
  }
  const isOnlyRandom = all.every((name) => name.includes('fuzz.spec'));
  if (all.length === 0) {
    return 'survived';
  }
  return isOnlyRandom ? 'killed by random formulas' : 'killed';
}

function plantAndTest({ file, find, put }: Mutant): Verdict {
  const path = `${ROOT}${file}`;
  const source = readFileSync(path, 'utf8');
  try {
    writeFileSync(
      path,
      source.replace(find, () => put),
    );
    return verdictOf();
  } finally {
    writeFileSync(path, source);
  }
}

function requirePlantable({ file, find }: Mutant): void {
  const count = readFileSync(`${ROOT}${file}`, 'utf8').split(find).length - 1;
  if (count !== 1) {
    throw new Error(`Found ${count} times in ${file}: ${find}`);
  }
}

const wanted = process.argv[2] ?? '';
const chosen = mutants.filter(({ area, file }) =>
  `${area} ${file}`.includes(wanted),
);
chosen.forEach(requirePlantable);
if (failedSuites([])?.length !== 0) {
  throw new Error('The tests must pass before a defect is planted');
}

const counts = new Map<string, Record<Verdict | 'equivalent', number>>();
let gaps = 0;
for (const mutant of chosen) {
  const verdict = plantAndTest(mutant);
  const isEquivalent = verdict === 'survived' && mutant.equivalent;
  const row = counts.get(mutant.area) ?? {
    killed: 0,
    'killed by random formulas': 0,
    hung: 0,
    survived: 0,
    equivalent: 0,
  };
  row[isEquivalent ? 'equivalent' : verdict]++;
  counts.set(mutant.area, row);
  if (verdict !== 'killed') {
    const why = isEquivalent ? `, equivalent: ${mutant.equivalent}` : '';
    console.log(
      `${verdict}${why}\n  ${mutant.file}\n  - ${mutant.find}\n  + ${mutant.put}`,
    );
  }
  gaps += verdict === 'survived' && !isEquivalent ? 1 : 0;
}

console.table(Object.fromEntries(counts));
console.log(`${chosen.length} defects planted, ${gaps} not noticed`);
process.exitCode = gaps > 0 ? 1 : 0;

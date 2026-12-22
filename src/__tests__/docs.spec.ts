import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from '@jest/globals';
import {
  formulaExamplesIn,
  namesDeclaredIn,
  programsIn,
  resultOf,
  runProgram,
  typeErrorsIn,
} from './support/document-examples';
import { generatedFiles, ROOT } from './support/generated-files';
import { treeOf } from './support/tree-of';
import { functionDocs } from '../docs/function-docs';
import { guide } from '../docs/guide';
import { readPublicApi } from '../docs/public-api';
import {
  limitsOfCalls,
  pricedFields,
  pricedRow,
  prices,
} from '../docs/reference';
import { sampleField, type Example } from '../docs/sample';
import { sampleOutcome } from '../docs/sample-outcome';
import { formulaSpec } from '../formula-spec';
import { functionTable } from '../language/functions';
import * as api from '../index';

const read = (name: string) => readFileSync(new URL(name, ROOT), 'utf8');

const SLOW_MS = 60_000;

const compare = (a: string, b: string) => a.localeCompare(b);

const DOCUMENTS = [
  'README.md',
  'docs/language.md',
  'docs/integration.md',
  'docs/architecture.md',
];

const FILES = [...DOCUMENTS, 'docs/specification.md', 'src/formula-spec.ts'];

function sampleResult(source: string, isInItem = false): string {
  const outcome = sampleOutcome(source, isInItem ? sampleField : undefined);
  return outcome.ok ? JSON.stringify(outcome.value) : outcome.reason;
}

describe('the generated files', () => {
  let generated: Record<string, string>;

  beforeAll(async () => {
    generated = await generatedFiles();
  }, SLOW_MS);

  it('should be all there are', () => {
    expect(Object.keys(generated)).toEqual(FILES);
  });

  it.each(FILES)('%s should be what `pnpm run generate:spec` gives', (name) => {
    expect(read(name)).toBe(generated[name]);
  });

  it('should describe every function and no other', () => {
    expect(Object.keys(functionDocs).sort(compare)).toEqual(
      [...functionTable.keys()].sort(compare),
    );
  });
});

describe('the examples of the specification', () => {
  it.each(
    Object.values(functionDocs).flatMap(({ examples }): Example[] => [
      ...examples,
    ]),
  )('%s is %s', (source, result) => {
    expect(sampleResult(source)).toBe(result);
  });

  it.each(
    guide.flatMap(({ examples, isInItem }) =>
      examples.map((example) => [...example, isInItem] as const),
    ),
  )('%s gives %s', (source, result, isInItem) => {
    expect(sampleResult(source, isInItem)).toBe(result);
  });
});

describe('the formulas in the tables of the documents', () => {
  const examples = DOCUMENTS.flatMap((name) =>
    formulaExamplesIn(read(name)).map((example) => ({ name, ...example })),
  );

  it.each(examples)('$name: $source gives $gives', (example) => {
    expect(resultOf(example)).toBe(example.gives);
  });

  it.each([
    ['README.md', 15],
    ['docs/language.md', 140],
  ])('should be found in %s', (name, least) => {
    const found = examples.filter((example) => example.name === name);

    expect(found.length).toBeGreaterThanOrEqual(least);
  });
});

describe('the code of the documents', () => {
  const programs = DOCUMENTS.flatMap((name) =>
    programsIn(read(name)).map((program) => ({ name, program })),
  );

  it.each(programs)('$name: $program', ({ program }) => {
    const values = runProgram(program);

    expect(values.length).toBeGreaterThan(0);
    expect(values.map(({ given }) => given)).toEqual(
      values.map(({ shown }) => shown),
    );
  });

  it(
    'should be accepted by the compiler',
    () => {
      expect(typeErrorsIn(programs.map(({ program }) => program))).toEqual([]);
    },
    SLOW_MS,
  );
});

describe('the reference', () => {
  it(
    'should declare everything that is exported, once',
    async () => {
      const { values, types } = await readPublicApi();
      const declared = namesDeclaredIn(read('docs/integration.md'));

      expect([...values.keys()].sort(compare)).toEqual(
        Object.keys(api).sort(compare),
      );
      expect([...declared].sort(compare)).toEqual(
        [...values.keys(), ...types.keys()].sort(compare),
      );
    },
    SLOW_MS,
  );

  const types = api.fieldTypes(pricedFields);

  function evaluated(source: string, work: number, field?: string) {
    const compiled = api.compile(source, api.fieldTypes(pricedFields, field));
    const values = api.jsonValues(pricedRow, field);
    return (
      compiled.ok && compiled.formula.evaluate(values, { limits: { work } }).ok
    );
  }

  it.each(prices)('should tell the work of $what', ({ example, field }) => {
    const [source, steps] = example;

    expect(evaluated(source, steps, field)).toBe(true);
    expect(evaluated(source, steps - 1, field)).toBe(false);
  });

  it('should tell the work of a check: one step for each part', () => {
    const checked = (work: number) =>
      api.check(treeOf('n + n'), types, { limits: { work } }).ok;

    expect([checked(3), checked(2)]).toEqual([true, false]);
  });

  /** Longer than 1 in everything, so that a limit of 1 refuses it. */
  const source = '"{(n)}{s}"';
  const field = 'o.total';
  const data = { o: { n: 1, s: 'a' } };
  const typesWithin = (options?: api.LimitOptions) =>
    api.fieldTypes({ o: { n: 'integer', s: 'text' } }, field, options);
  const moves = [
    { from: 'o.n', to: 'o.m' },
    { from: 'o.s', to: 'o.t' },
  ];
  const rowOfAny: api.ValueType = {
    kind: 'object',
    nullable: false,
    field: (name) =>
      name === 'o' ? rowOfAny : { kind: 'text', nullable: false },
  };
  const calls: Record<
    keyof typeof limitsOfCalls,
    (options: api.LimitOptions) => { ok: boolean }
  > = {
    parse: (options) => api.parse(source, options),
    check: (options) => api.check(treeOf(source), typesWithin(), options),
    compile: (options) => api.compile(source, typesWithin(), options),
    'formula.evaluate': (options) =>
      formula().evaluate(api.jsonValues(data, field), options),
    run: (options) => api.run(source, data, { field, ...options }),
    fieldTypes: (options) => api.compile(source, typesWithin(options)),
    typesOf: (options) =>
      api.compile('@row.o.n', api.typesOf(rowOfAny, field, options)),
    jsonValues: (options) =>
      formula().evaluate(api.jsonValues(data, field, options)),
    dependencies: (options) => api.dependencies(treeOf(source), field, options),
    rename: (options) => api.rename(treeOf(source), { field, moves }, options),
    compileRow: (options) => compiledRow(options),
    'document.evaluate': (options) => {
      const compiled = compiledRow();
      const outcome = compiled.ok && compiled.document.evaluate(data, options);
      return { ok: outcome && outcome.failures.length === 0 };
    },
  };

  function compiledRow(options?: api.LimitOptions) {
    const formulas = new Map([
      [field, source],
      ['o.again', source],
    ]);
    const fields = {
      n: 'integer',
      s: 'text',
      total: 'text',
      again: 'text',
    } as const;
    return api.compileRow(
      formulas,
      (place) => api.fieldTypes({ o: fields }, place),
      options,
    );
  }

  function formula(): api.Formula {
    const compiled = api.compile(source, typesWithin());
    if (!compiled.ok) {
      throw new Error(compiled.problems[0]?.message);
    }
    return compiled.formula;
  }

  it.each(Object.entries(calls))(
    'should tell which limits %s keeps',
    (call, within) => {
      const names = Object.keys(api.defaultLimits);
      const kept = names.filter(
        (name) => !within({ limits: { [name]: 1 } }).ok,
      );

      expect(within({}).ok).toBe(true);
      expect(kept).toEqual(
        names.filter((name) =>
          (
            limitsOfCalls[call as keyof typeof limitsOfCalls] as string[]
          ).includes(name),
        ),
      );
    },
  );
});

describe('the links of the documents', () => {
  const anchorOf = (heading: string) =>
    heading
      .toLowerCase()
      .replaceAll(/[^\w\- ]/g, '')
      .replaceAll(' ', '-');
  const anchorsIn = (document: string) =>
    [...document.matchAll(/^#+ (.*)$/gm)].map(([, text = '']) =>
      anchorOf(text),
    );

  it.each([...DOCUMENTS, 'docs/specification.md'])('of %s', (name) => {
    const links = [...read(name).matchAll(/\]\(([^)\s]+)\)/g)]
      .map(([, link = '']) => link)
      .filter((link) => /^[.#]/.test(link));
    const broken = links.filter((link) => {
      const [path = '', anchor] = link.split('#');
      const target = path ? new URL(path, new URL(name, ROOT)) : undefined;
      if (target && !existsSync(target)) {
        return true;
      }
      const document = readFileSync(target ?? new URL(name, ROOT), 'utf8');
      return anchor !== undefined && !anchorsIn(document).includes(anchor);
    });

    expect(broken).toEqual([]);
  });

  it('of the architecture to files', () => {
    const named = read('docs/architecture.md').matchAll(/`([\w./-]+\.ts)`/g);
    const files = [...named].map(([, file = '']) => file);
    const missing = files.filter(
      (file) =>
        !existsSync(new URL(file, ROOT)) &&
        !existsSync(new URL(`src/${file}`, ROOT)),
    );

    expect(files.length).toBeGreaterThan(20);
    expect(missing).toEqual([]);
  });
});

describe('the specification as data', () => {
  it('should have the parts its readers take', () => {
    expect(Object.keys(formulaSpec)).toEqual([
      'version',
      'description',
      'syntax',
      'functions',
      'features',
      'schemaUsage',
      'examples',
    ]);
    expect(JSON.parse(JSON.stringify(formulaSpec))).toEqual(formulaSpec);
  });

  it('should not be changed by one reader for another', () => {
    const isFrozenThrough = (value: unknown): boolean =>
      typeof value !== 'object' ||
      value === null ||
      (Object.isFrozen(value) && Object.values(value).every(isFrozenThrough));

    expect(isFrozenThrough(formulaSpec)).toBe(true);
  });

  it('should tell how each function is called', () => {
    const signatures = Object.values(formulaSpec.functions)
      .flat()
      .map(({ signature, returnType, empty }) =>
        [signature, returnType, empty].join(' -> '),
      );

    expect(signatures).toMatchSnapshot();
  });
});

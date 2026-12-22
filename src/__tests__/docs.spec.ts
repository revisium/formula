import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@jest/globals';
import ts from 'typescript';
import * as api from '../index';
import { functionDocs } from '../docs/function-docs';
import { guide } from '../docs/guide';
import {
  sampleFields,
  sampleItem,
  sampleRow,
  type Example,
} from '../docs/sample';
import { formulaSpec } from '../formula-spec';
import { generatedFiles, ROOT } from './support/generated-files';

const read = (name: string) => readFileSync(new URL(name, ROOT), 'utf8');

function resultOf(source: string, isInItem = false): string {
  const currentPath = isInItem ? sampleItem : undefined;
  const compiled = api.compile(
    source,
    api.fieldTypes(sampleFields, currentPath),
  );
  if (!compiled.ok) {
    return compiled.problems[0]?.reason ?? '';
  }
  const { items } = sampleRow;
  const outcome = compiled.formula.evaluate(
    api.jsonValues({
      rootData: sampleRow,
      ...(currentPath && {
        currentPath,
        arrayContext: {
          levels: [{ index: 1, length: items.length, prev: items[0] }],
        },
      }),
    }),
  );
  return outcome.ok ? JSON.stringify(outcome.value) : outcome.reason;
}

/** Runs the code of a document as it is written, and gives the variables asked for. */
function runCode(code: string, variables: readonly string[]): unknown[] {
  const { outputText } = ts.transpileModule(
    `${code}\nreturn [${variables.join(', ')}];`,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval
  const execute = new Function('require', 'exports', outputText) as (
    require: () => unknown,
    exports: object,
  ) => unknown[];
  return execute(() => api, {});
}

describe('the generated files', () => {
  it.each(['README.md', 'SPEC.md', 'src/formula-spec.ts'])(
    '%s should be what `pnpm run generate:spec` gives',
    async (name) => {
      expect(read(name)).toBe((await generatedFiles())[name]);
    },
  );

  it('should describe every function and no other', () => {
    expect(Object.keys(functionDocs).sort(compare)).toEqual(
      [...api.formulaFunctions.keys()].sort(compare),
    );
  });
});

const compare = (a: string, b: string) => a.localeCompare(b);

describe('the examples of the documents', () => {
  it.each(
    Object.values(functionDocs).flatMap(({ examples }): Example[] => [
      ...examples,
    ]),
  )('%s is %s', (source, result) => {
    expect(resultOf(source)).toBe(result);
  });

  it.each(
    guide.flatMap(({ examples, isInItem }) =>
      examples.map((example) => [...example, isInItem] as const),
    ),
  )('%s gives %s', (source, result, isInItem) => {
    expect(resultOf(source, isInItem)).toBe(result);
  });

  it.each(
    [
      ...read('MIGRATION.md').matchAll(/^\| `(.+?)` \| .+? \| `(.+?)` \|$/gm),
    ].map(([, source = '', result = '']) => [source, result] as const),
  )('the new result in MIGRATION.md: %s is %s', (source, result) => {
    expect(resultOf(source)).toBe(result);
  });

  it('should run the code of the README', () => {
    const [, code = ''] = /```ts\n([^]*?)```/.exec(read('README.md')) ?? [];
    const [fields, totals] = runCode(code, ['fields', 'totals']);

    expect(fields).toEqual(['price', 'quantity', 'discount']);
    expect(totals).toEqual([
      { ok: true, value: 30 },
      { ok: true, value: 10 },
    ]);
  });

  it('should name only what is exported', () => {
    const [table = ''] =
      /\| Function \|[^]*?\n\n/.exec(read('README.md')) ?? [];
    const named = [...table.matchAll(/^\| (.*?) \| /gm)].flatMap(([, cell]) =>
      [...(cell ?? '').matchAll(/`(\w+)/g)].map(([, name]) => name),
    );

    expect(named.map(String).sort(compare)).toEqual(
      Object.keys(api).sort(compare),
    );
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

  it('should tell how each function is called', () => {
    const signatures = Object.values(formulaSpec.functions)
      .flat()
      .map(({ signature, returnType, empty }) =>
        [signature, returnType, empty].join(' -> '),
      );

    expect(signatures).toMatchSnapshot();
  });
});

import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { compilerOptions } from '../../docs/public-api';
import { sampleRow } from '../../docs/sample';
import { sampleOutcome } from '../../docs/sample-outcome';
import { sampleTables } from '../../docs/sample-tables';
import * as spec from '../../formula-spec';
import * as api from '../../index';
import { ROOT } from './generated-files';
import { shop } from './shop';

export interface FormulaExample {
  readonly source: string;
  readonly gives: string;
  readonly row: Readonly<Record<string, unknown>>;
  readonly field: string | undefined;
}

const FORMULA_COLUMNS = ['Formula', 'Example'];

/**
 * Every row of a table that has a formula and what it gives. The row of data is the first JSON of
 * the document, or another one shown in the section before the table; the place of the formula
 * stands above the table: "In `items[1].total`:".
 */
export function formulaExamplesIn(document: string): FormulaExample[] {
  const examples: FormulaExample[] = [];
  let common: object | undefined;
  let row = {};
  let field: string | undefined;

  for (const block of blocksOf(document)) {
    const [, json] = /^```json\n([^]*)\n```$/.exec(block) ?? [];
    if (json) {
      row = JSON.parse(json) as object;
      common ??= row;
    }
    if (block.startsWith('#')) {
      row = common ?? {};
    }
    if (block.startsWith('| ')) {
      examples.push(
        ...examplesInTable(block).map((each) => ({ ...each, row, field })),
      );
    }
    field = /^In `([^`]+)`:$/.exec(block)?.[1];
  }
  return examples;
}

/** Paragraphs, tables and whole blocks of code. */
function blocksOf(document: string): string[] {
  return document.match(/^```[^]*?^```$|^\S.*(?:\n.+)*/gm) ?? [];
}

function examplesInTable(
  block: string,
): Pick<FormulaExample, 'source' | 'gives'>[] {
  const [header = [], , ...rows] = block.split('\n').map(cellsOf);
  const formula = header.findIndex((cell) => FORMULA_COLUMNS.includes(cell));
  const gives = header.indexOf('Gives');
  return formula < 0 || gives < 0
    ? []
    : rows.map((cells) => ({
        source: codeIn(cells[formula]),
        gives: codeIn(cells[gives]),
      }));
}

function cellsOf(line: string): string[] {
  return line
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((cell) => cell.trim().replaceAll(String.raw`\|`, '|'));
}

function codeIn(cell = ''): string {
  const text = /^(`+)( ?)([^]*)\2\1$/.exec(cell)?.[3];
  if (text === undefined) {
    throw new Error(`Not code: ${cell}`);
  }
  return text;
}

export function resultOf({ source, row, field = '' }: FormulaExample): string {
  const isOver = (data: object) => JSON.stringify(row) === JSON.stringify(data);
  if (isOver(sampleTables)) {
    const [table = '', id = ''] = field.split('.');
    return shop.resultOf(source, table, id);
  }
  const place = field || undefined;
  const outcome = isOver(sampleRow)
    ? sampleOutcome(source, place)
    : api.run(source, row, { field: place });
  return outcome.ok ? JSON.stringify(outcome.value) : outcome.reason;
}

function typescriptIn(document: string): string[] {
  return [...document.matchAll(/^```ts\n([^]*?)^```$/gm)].map(
    ([, code = '']) => code,
  );
}

const isProgram = (code: string) => code.startsWith('import ');

/** The blocks of code that can be copied and run: those that import the library. */
export function programsIn(document: string): string[] {
  return typescriptIn(document).filter(isProgram);
}

/** The names in the other blocks, which show how the exports are declared. */
export function namesDeclaredIn(document: string): string[] {
  return typescriptIn(document)
    .filter((code) => !isProgram(code))
    .flatMap((code) => [
      ...code.matchAll(/^(?:function|const|interface|type) (\w+)/gm),
    ])
    .map(([, name = '']) => name);
}

export interface ShownValue {
  readonly given: unknown;
  readonly shown: unknown;
}

const MODULES: Readonly<Record<string, unknown>> = {
  '@revisium/formula': api,
  '@revisium/formula/spec': spec,
};

/** Runs a block as it is written, and gives each value shown after `// =>` with the real one. */
export function runProgram(program: string): ShownValue[] {
  const { outputText } = ts.transpileModule(withShownValues(program), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval
  const execute = new Function('require', 'exports', 'show', outputText) as (
    require: (name: string) => unknown,
    exports: object,
    show: (given: unknown, shown: unknown) => void,
  ) => void;
  const values: ShownValue[] = [];
  execute(
    (name) => MODULES[name],
    {},
    (given, shown) => values.push({ given, shown }),
  );
  return values;
}

const SHOWN = /^\s*\/\/ => ([^\n]*(?:\n\s*\/\/ {3,}[^\n]*)*)/;

function withShownValues(program: string): string {
  const source = ts.createSourceFile(
    'program.ts',
    program,
    ts.ScriptTarget.ES2022,
    true,
  );
  const edits: { start: number; end: number; text: string }[] = [];
  const visit = (node: ts.Node) => {
    const [, comment] = SHOWN.exec(program.slice(node.end)) ?? [];
    if (comment && ts.isExpressionStatement(node)) {
      const shown = comment.replaceAll(/\n\s*\/\//g, '\n');
      const given = node.expression.getText();
      const text = `show(${given}, ${shown});`;
      edits.push({ start: node.getStart(), end: node.end, text });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  const isComplete = edits.length === program.split('// =>').length - 1;
  if (!isComplete) {
    throw new Error(`A value is shown after no expression:\n${program}`);
  }
  return edits.reduceRight(
    (text, { start, end, text: call }) =>
      text.slice(0, start) + call + text.slice(end),
    program,
  );
}

/** What the compiler says of the blocks, each of them a module that imports the library. */
export function typeErrorsIn(programs: readonly string[]): string[] {
  const root = fileURLToPath(ROOT);
  const options: ts.CompilerOptions = {
    ...compilerOptions(),
    noEmit: true,
    noUnusedLocals: false,
    baseUrl: root,
    paths: {
      '@revisium/formula': ['src/index.ts'],
      '@revisium/formula/spec': ['src/formula-spec.ts'],
    },
  };
  const files = new Map(
    programs.map((text, index) => [`${root}src/example-${index}.ts`, text]),
  );
  const host = ts.createCompilerHost(options);
  const { fileExists, getSourceFile } = host;
  host.fileExists = (name) => files.has(name) || fileExists(name);
  host.getSourceFile = (name, language) => {
    const text = files.get(name);
    return text === undefined
      ? getSourceFile(name, language)
      : ts.createSourceFile(name, text, language);
  };
  const program = ts.createProgram([...files.keys()], options, host);
  return ts.getPreEmitDiagnostics(program).map(({ file, messageText }) => {
    const text = ts.flattenDiagnosticMessageText(messageText, '\n');
    return `${file && files.get(file.fileName)}: ${text}`;
  });
}

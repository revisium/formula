import { readFileSync } from 'node:fs';
import { LONGEST_MESSAGE } from '../base/visible';
import { MOST_PROBLEMS } from '../formula/outcome';
import { defaultLimits, type FormulaLimits } from '../index';
import { functionTable } from '../language/functions';
import { functionDocs, functionsIn } from './function-docs';
import { contextWords, operators, precedence } from './guide';
import { code, codeBlock, table, withCommas } from './markdown';
import type { PublicApi } from './public-api';
import {
  errorReasons,
  limitMeanings,
  limitsOfCalls,
  mistakes,
  prices,
  problemReasons,
  type ReasonDoc,
} from './reference';
import { GENERATED, GROUPS, groupNames, rowBlock } from './render';
import { sampleRow } from './sample';
import { sampleTables } from './sample-tables';
import { sampleProblem } from './sample-outcome';

type Part = (...names: string[]) => string;

/** Fills the places marked in a template, such as `{{row}}` or `{{limit work}}`. */
export function renderDocument(template: string, api: PublicApi): string {
  const parts: Readonly<Record<string, Part>> = {
    ...PARTS,
    signature: (...names) => declarations(api.values, names),
    types: (...names) => declarations(api.types, names),
  };
  return template.replaceAll(
    /\{\{(\w+)((?: \w+)*)\}\}/g,
    (_, name: string, names: string) => {
      const part = parts[name];
      if (!part) {
        throw new Error(`The template asks for an unknown part \`${name}\``);
      }
      return part(...names.split(' ').filter(Boolean));
    },
  );
}

const PARTS: Readonly<Record<string, Part>> = {
  generated: () => `<!-- ${GENERATED} -->`,
  row: rowBlock,
  layers: renderLayers,
  packedRow: renderPackedRow,
  tables: renderTables,
  functionCount: () => String(functionTable.size),
  functions: renderFunctions,
  contextWords: () => table(['Word', 'Means'], described(contextWords)),
  operators: renderOperators,
  mistakes: renderMistakes,
  problemReasons: () => renderReasons(problemReasons),
  errorReasons: () => renderReasons(errorReasons),
  limit: (name) => withCommas(defaultLimits[name as keyof FormulaLimits]),
  limits: renderLimits,
  limitsOfCalls: renderLimitsOfCalls,
  prices: renderPrices,
  mostProblems: () => String(MOST_PROBLEMS),
  longestMessage: () => withCommas(LONGEST_MESSAGE),
};

function declarations(
  known: ReadonlyMap<string, string>,
  names: readonly string[],
): string {
  const texts = names.map((name) => {
    const text = known.get(name);
    if (!text) {
      throw new Error(`Nothing exported is called \`${name}\``);
    }
    return text;
  });
  return codeBlock('ts', texts.join('\n\n'));
}

const LONGEST_LINE = 100;

function renderTables(): string {
  const tables = Object.entries(sampleTables).map(([name, rows]) => {
    const lines = Object.entries(rows).map(
      ([id, row]) => `    ${JSON.stringify(id)}: ${JSON.stringify(row)}`,
    );
    return `  ${JSON.stringify(name)}: {\n${lines.join(',\n')}\n  }`;
  });
  return codeBlock('json', `{\n${tables.join(',\n')}\n}`);
}

/** The sample row on few lines. */
function renderPackedRow(): string {
  const fields = Object.entries(sampleRow).map(
    ([name, value]) => `${JSON.stringify(name)}: ${JSON.stringify(value)}`,
  );
  const lines = fields.reduce<string[]>((packed, field) => {
    const last = packed.at(-1);
    const joined = `${last}, ${field}`;
    return last !== undefined && joined.length <= LONGEST_LINE
      ? [...packed.slice(0, -1), joined]
      : [...packed, field];
  }, []);
  return codeBlock('json', `{\n  ${lines.join(',\n  ')}\n}`);
}

function described(words: Readonly<Record<string, string>>): string[][] {
  return Object.entries(words).map(([word, meaning]) => [code(word), meaning]);
}

function renderLayers(): string {
  const file = new URL('../../layers.json', import.meta.url);
  const layers = JSON.parse(readFileSync(file, 'utf8')) as Record<
    string,
    string
  >;
  return table(['Layer', 'What it holds'], described(layers));
}

function renderOperators(): string {
  const meanings: Readonly<Record<string, string>> = Object.assign(
    {},
    ...Object.values(operators),
  ) as Record<string, string>;
  const rows = precedence.map((level) => {
    const names = level.split(' ').filter((name) => name in meanings);
    const isSign = level.includes('(sign)');
    return [
      names.map(code).join(' '),
      isSign
        ? 'Changes the sign'
        : names.map((name) => meanings[name]).join('. '),
    ];
  });
  return table(['Operators', 'What they do'], rows);
}

function renderFunctions(): string {
  return groupNames()
    .map((group) => {
      const rows = functionsIn(group).map(({ name, forms }) => {
        const { description = '', examples = [] } = functionDocs[name] ?? {};
        const [source, result] = examples[0] ?? ['', ''];
        return [
          forms.map(({ text }) => code(text)).join(' or '),
          description,
          code(source),
          code(result),
        ];
      });
      return `### ${GROUPS[group]}\n\n${table(['Function', 'What it does', 'Example', 'Gives'], rows)}`;
    })
    .join('\n\n');
}

function renderMistakes(): string {
  const rows = mistakes.map(({ written, meant: [source, result] }) => [
    code(written),
    sampleProblem(written).message,
    code(source),
    code(result),
  ]);
  return table(['Written', 'Message', 'Example', 'Gives'], rows);
}

function renderReasons(reasons: Readonly<Record<string, ReasonDoc>>): string {
  const rows = Object.entries(reasons).map(([reason, doc]) => {
    const { meaning, example } = doc;
    if (example === undefined) {
      return [code(reason), meaning, '', ''];
    }
    const problem = sampleProblem(example);
    if (problem.reason !== reason) {
      throw new Error(`\`${example}\` gives ${problem.reason}, not ${reason}`);
    }
    return [code(reason), meaning, code(example), problem.message];
  });
  return table(['Reason', 'Meaning', 'Formula', 'Message'], rows);
}

function renderLimits(): string {
  const rows = Object.entries(limitMeanings).map(([name, meaning]) => [
    code(name),
    withCommas(defaultLimits[name as keyof FormulaLimits]),
    meaning,
  ]);
  return table(['Limit', 'Default', 'What it bounds'], rows);
}

function renderLimitsOfCalls(): string {
  const rows = Object.entries(limitsOfCalls).map(([call, limits]) => [
    code(call),
    limits.map(code).join(', '),
  ]);
  return table(['Call', 'Limits'], rows);
}

function renderPrices(): string {
  const rows = prices.map(({ what, steps, example, field }) => {
    const [source, total] = example;
    const place = field ? ` in ${code(field)}` : '';
    return [what, steps, code(source) + place, String(total)];
  });
  return table(['What', 'Steps', 'Formula', 'Steps in all'], rows);
}

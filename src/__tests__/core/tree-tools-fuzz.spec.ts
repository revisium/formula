import { describe, expect, it } from '@jest/globals';
import {
  dependencies,
  parse,
  print,
  rename,
  run,
  type FieldMove,
  type FormulaTree,
  type JsonContext,
  type Read,
} from '../../core';
import {
  positionIn,
  randomSubject,
  TypedExpressionGenerator,
  type Data,
} from '../support/core-fuzz';
import { createRandom, pickFrom } from '../support/random';
import { keepOnly, transformSchema } from '../support/schema-change';
import {
  generateExpressions,
  mutateExpressions,
  withPowers,
} from '../support/syntax-corpus';

const CASES = 6_000;

const TARGETS = [
  'z',
  'o.z',
  'unit-price',
  'l[*]',
  'a[*].z',
  'a[*].b[*].z',
  '["a.b"].z',
];

interface Position {
  readonly name: string;
  readonly index: number;
}

function positionOf(path = ''): Position | undefined {
  const [, name = '', index] = /^(.*)\[(\d+)\]$/.exec(path) ?? [];
  return index === undefined ? undefined : { name, index: Number(index) };
}

function contextOf(
  rootData: Data,
  position: Position | undefined,
): JsonContext {
  return position
    ? positionIn(
        rootData,
        position.name,
        rootData[position.name] as unknown[],
        position.index,
      )
    : { rootData };
}

function outcomeOf(source: string, context: JsonContext): unknown {
  const { rootData, ...position } = context;
  const outcome = run(source, rootData as Data, position);
  return outcome.ok ? outcome.value : outcome.reason;
}

function treeOf(source: string): FormulaTree | undefined {
  const parsed = parse(source);
  return parsed.ok ? parsed.tree : undefined;
}

function readsOf(tree: FormulaTree, path?: string): readonly Read[] {
  const outcome = dependencies(tree, path);
  if (!outcome.ok) {
    throw new Error(outcome.problems[0]?.message);
  }
  return outcome.reads;
}

function* subjects(seed: number) {
  const random = createRandom(seed);
  for (let i = 0; i < CASES; i++) {
    const subject = randomSubject(random);
    const source = new TypedExpressionGenerator(random, subject).expression();
    yield { random, subject, source };
  }
}

describe('dependencies of random formulas', () => {
  it('should name everything the value depends on', () => {
    let changedRows = 0;
    for (const { subject, source } of subjects(41)) {
      const tree = treeOf(source) as FormulaTree;
      const { rootData, currentPath } = subject.context;
      const paths = readsOf(tree, currentPath).flatMap(
        ({ path }) => path ?? [],
      );
      const row = keepOnly(paths, rootData);
      const context = contextOf(row, positionOf(subject.context.currentPath));

      expect({ source, value: outcomeOf(source, context) }).toEqual({
        source,
        value: outcomeOf(source, subject.context),
      });
      changedRows += JSON.stringify(row) === JSON.stringify(rootData) ? 0 : 1;
    }

    expect(changedRows).toBeGreaterThan(CASES / 2);
  });
});

describe('rename of random formulas', () => {
  it('should keep the value over a row changed the same way', () => {
    let renamed = 0;
    let values = 0;
    for (const { random, subject, source } of subjects(42)) {
      const { fields, context } = subject;
      const position = positionOf(subject.context.currentPath);
      const { moves, carry } = transformSchema(random, fields);
      const field = position ? `${position.name}[*].total` : 'total';
      const outcome = rename(treeOf(source) as FormulaTree, { field, moves });
      if (!outcome.ok) {
        throw new Error(JSON.stringify({ source, field, moves, outcome }));
      }
      const row = carry(context.rootData);
      const moved = movedContext(row, carry, context, moves);
      const given = outcomeOf(outcome.tree.source, moved);
      const expected = outcomeOf(source, context);

      expect({
        source,
        field,
        moves,
        to: outcome.tree.source,
        value: given,
      }).toEqual({
        source,
        field,
        moves,
        to: outcome.tree.source,
        value: expected,
      });
      renamed += outcome.tree.source === source ? 0 : 1;
      values += typeof expected === 'number' ? 1 : 0;
    }

    expect(renamed).toBeGreaterThan(CASES / 2);
    expect(values).toBeGreaterThan(CASES / 10);
  });
});

/** The place of the formula, in the row carried over. */
function movedContext(
  row: Data,
  carry: (row: Data) => Data,
  { rootData, currentPath }: JsonContext & { readonly rootData: Data },
  moves: readonly FieldMove[],
): JsonContext {
  const position = positionOf(currentPath);
  if (!position) {
    return { rootData: row };
  }
  const { name, index } = position;
  const list = onlyListIn(carry({ [name]: rootData[name] })) as unknown[];
  const path = moves.find(({ from }) => from === name)?.to ?? name;
  return {
    ...positionIn(row, name, list, index),
    currentPath: `${path}[${index}]`,
  };
}

function onlyListIn(value: unknown): unknown {
  return Array.isArray(value)
    ? value
    : Object.values(value as Data)
        .map(onlyListIn)
        .find((found) => found !== undefined);
}

describe('any formula of the grammar', () => {
  it('should go through the tree tools without an exception', () => {
    const random = createRandom(43);
    const originals = [...withPowers(generateExpressions(43, 4_000))];
    const sources = [...originals, ...mutateExpressions(44, 8_000, originals)];
    const outcomes = { refused: 0, renamed: 0, same: 0 };

    for (const source of sources) {
      const tree = treeOf(source);
      if (!tree) {
        continue;
      }
      const field = pickFrom(random, ['t', 'a[*].t', 'a[*].b[*].t', 'o.t']);
      const reads = readsOf(tree, field.replace(/\.?t$/, ''));
      const moves = reads.flatMap(({ field: from }) =>
        from !== undefined && random() < 0.5
          ? [{ from, to: pickFrom(random, TARGETS) }]
          : [],
      );
      const outcome = rename(tree, { field, moves });

      for (const { start, end } of reads) {
        expect(treeOf(source.slice(start, end))).toBeDefined();
      }
      if (!outcome.ok) {
        const reasons = new Set(outcome.problems.map(({ reason }) => reason));
        expect([...reasons]).toEqual(['unreachable']);
        outcomes.refused++;
        continue;
      }
      expect(treeOf(print(outcome.tree))?.root).toEqual(outcome.tree.root);
      outcomes[outcome.tree === tree ? 'same' : 'renamed']++;
    }

    expect(outcomes.refused).toBeGreaterThan(100);
    expect(outcomes.renamed).toBeGreaterThan(1_000);
    expect(outcomes.same).toBeGreaterThan(1_000);
  });
});

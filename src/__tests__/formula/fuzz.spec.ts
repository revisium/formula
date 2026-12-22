import { describe, expect, it } from '@jest/globals';
import { anyFormulas, mutated } from '../support/any-formulas';
import { examine, shapeOf, WIDE } from '../support/examine';
import { createRandom, pickFrom } from '../support/random';
import {
  randomSubject,
  spoil,
  type Data,
  type Subject,
} from '../support/random-row';
import { keepOnly, transformSchema } from '../support/schema-change';
import { treeOf } from '../support/tree-of';
import { TypedFormulas } from '../support/typed-formulas';
import {
  compile,
  dependencies,
  fieldTypes,
  jsonValues,
  parse,
  print,
  rename,
  run,
  type FormulaTree,
} from '../../index';

const CASES = 2_000;

function* subjects(seed: number) {
  const random = createRandom(seed);
  for (let i = 0; i < CASES; i++) {
    const subject = randomSubject(random);
    const source = new TypedFormulas(random, subject).next();
    yield { random, subject, source };
  }
}

// `pnpm exec tsx scripts/fuzz.ts` runs the same checks over many more cases.
describe('random formulas over random rows', () => {
  it('should keep the announced kinds when the row matches its types', () => {
    const verdicts = new Set<string>();
    for (const { subject, source } of subjects(11)) {
      verdicts.add(examine(source, subject));
    }

    expect(verdicts).toContain('value');
    expect(verdicts).toContain('null');
    expect(verdicts).toContain('error');
  });

  it('should never throw over a hostile row', () => {
    const verdicts = new Set<string>();
    for (const { random, subject, source } of subjects(12)) {
      const row = spoil(random, subject.row) as Data;
      verdicts.add(examine(source, { ...subject, row }, false));
    }

    expect(verdicts).toContain('value');
    expect(verdicts).toContain('error');
  });
});

function valueOf(source: string, { row, field }: Subject): unknown {
  const outcome = run(source, row, { field, limits: WIDE });
  return outcome.ok ? outcome.value : outcome.reason;
}

/** With declared types: a part of the row does not tell the types of the rest. */
function checkedValueOf(source: string, subject: Subject): unknown {
  const { fields, row, field } = subject;
  const options = { limits: WIDE };
  const compiled = compile(source, fieldTypes(fields, field), options);
  if (!compiled.ok) {
    return compiled.problems;
  }
  const values = jsonValues({ rootData: row, field });
  const outcome = compiled.formula.evaluate(values, options);
  return outcome.ok ? outcome.value : outcome.reason;
}

describe('dependencies of random formulas', () => {
  it('should name everything the value depends on', () => {
    let changedRows = 0;
    for (const { subject, source } of subjects(41)) {
      const outcome = dependencies(treeOf(source), subject.field);
      const reads = outcome.ok ? outcome.reads : [];
      const paths = reads.flatMap(({ path }) => path ?? []);
      const row = keepOnly([...paths, subject.field], subject.row);

      expect({
        source,
        value: checkedValueOf(source, { ...subject, row }),
      }).toEqual({
        source,
        value: checkedValueOf(source, subject),
      });
      changedRows +=
        JSON.stringify(row) === JSON.stringify(subject.row) ? 0 : 1;
    }

    expect(changedRows).toBeGreaterThan(CASES / 2);
  });
});

describe('rename of random formulas', () => {
  it('should keep the value over a row changed the same way', () => {
    let renamed = 0;
    for (const { random, subject, source } of subjects(42)) {
      const { moves, carry, carryPath } = transformSchema(
        random,
        subject.fields,
      );
      const change = { field: subject.field, moves };
      const outcome = rename(treeOf(source), change, { limits: WIDE });
      if (!outcome.ok) {
        throw new Error(JSON.stringify({ source, change, outcome }));
      }
      const { source: to } = outcome.tree;
      const row = carry(subject.row);
      const field = carryPath(subject.field);

      expect({
        source,
        change,
        to,
        value: valueOf(to, { ...subject, row, field }),
      }).toEqual({ source, change, to, value: valueOf(source, subject) });
      renamed += to === source ? 0 : 1;
    }

    expect(renamed).toBeGreaterThan(CASES / 2);
  });
});

const NEW_NAMES = [
  ...['c', 'or_', 'flo', 'not', 'in', 'unit-price', 'x y', '}"', 'q`r', '1st'],
  ...['z9', '_', 'sum', 'имя', '\u202e'],
];

/** The shape of a formula with the first steps from the row renamed, by the shape alone. */
function shapeWith(
  names: ReadonlyMap<string, string>,
  shape: unknown,
): unknown {
  if (Array.isArray(shape)) {
    return shape.map((part) => shapeWith(names, part));
  }
  if (typeof shape !== 'object' || shape === null) {
    return shape;
  }
  const { type, origin } = shape as Record<string, unknown>;
  const parts = Object.fromEntries(
    Object.entries(shape).map(([key, part]) => [key, shapeWith(names, part)]),
  );
  const { kind } = (origin ?? {}) as { kind?: string };
  const isFromRow = type === 'Path' && (kind === 'own' || kind === 'row');
  const [first, ...others] = (isFromRow ? parts['steps'] : []) as object[];
  if (!first || !('name' in first)) {
    return parts;
  }
  const name = names.get(first.name as string) ?? first.name;
  return { ...parts, steps: [{ ...first, name }, ...others] };
}

function inBackticks(name: string): string {
  const inside = name.replaceAll(/[`\\]/g, String.raw`\$&`);
  return `\`${inside}\``;
}

/** Without the spaces that only a word next to them would need. */
const tight = (source: string) =>
  source.replaceAll(/(?<=[`)\]"]) +| +(?=[`("@])/g, '');

describe('rename beside words', () => {
  it('should change the names meant and nothing else', () => {
    const random = createRandom(44);
    let renamed = 0;
    let glued = 0;
    for (const formula of anyFormulas(44, 12_000)) {
      const source = tight(formula);
      const parsed = parse(source);
      if (!parsed.ok) {
        continue;
      }
      const names = new Map(
        ['a', 'a b', 'unit-price', 'price', 'in'].map((from) => [
          from,
          `${pickFrom(random, NEW_NAMES)}${pickFrom(random, ['', '', '1'])}`,
        ]),
      );
      const moves = [...names].map(([from, to]) => ({
        from: inBackticks(from),
        to: inBackticks(to),
      }));
      const outcome = rename(parsed.tree, { field: 'zzz', moves });
      const to = outcome.ok ? outcome.tree.source : JSON.stringify(outcome);

      expect({ source, moves, to, shape: shapeOf(to) }).toEqual({
        source,
        moves,
        to,
        shape: shapeWith(names, shapeOf(source)),
      });
      renamed += to === source ? 0 : 1;
      glued += /(?:or|and|not)`|`(?:or|and)/.test(source) ? 1 : 0;
    }

    expect(renamed).toBeGreaterThan(1_500);
    expect(glued).toBeGreaterThan(300);
  });
});

const PLACES = ['z', 'o.z', '`unit-price`', 'a[*].z', 'a[*].price[*].z'];
const FIELDS = ['t', 'a[*].t', 'a[*].price[*].t', 'price.t', 'sum[*]'];

describe('any formula of the grammar', () => {
  it('should go through the tree tools without an exception', () => {
    const random = createRandom(43);
    const outcomes = { refused: 0, renamed: 0, same: 0 };
    const examineTree = (tree: FormulaTree) => {
      const field = pickFrom(random, FIELDS);
      const found = dependencies(tree, field);
      const reads = found.ok ? found.reads : [];
      const moves = reads
        .flatMap(({ field: from }) => from ?? [])
        .filter((from) => /^[^[]/.test(from) && random() < 0.5)
        .map((from) => ({ from, to: pickFrom(random, PLACES) }));
      const outcome = rename(tree, { field, moves });
      if (!outcome.ok) {
        const reasons = new Set(outcome.problems.map(({ reason }) => reason));
        expect([...reasons]).toEqual(['unreachable']);
        outcomes.refused++;
        return;
      }
      const { source } = outcome.tree;
      expect(shapeOf(print(outcome.tree))).toEqual(shapeOf(source));
      outcomes[outcome.tree === tree ? 'same' : 'renamed']++;
    };

    for (const formula of anyFormulas(43, 4_000)) {
      for (const source of [formula, mutated(random, formula)]) {
        const parsed = parse(source);
        if (parsed.ok) {
          examineTree(parsed.tree);
        }
      }
    }

    expect(outcomes.refused).toBeGreaterThan(100);
    expect(outcomes.renamed).toBeGreaterThan(600);
    expect(outcomes.same).toBeGreaterThan(600);
  });
});

import { describe, expect, it } from '@jest/globals';
import { run, type RunOptions } from '../../core';
import {
  randomSubject,
  spoil,
  TypedExpressionGenerator,
} from '../support/core-fuzz';
import { createRandom, randomInteger } from '../support/random';

type Row = Record<string, unknown>;

let spaces = 0;

/** A text never seen before, so that nothing is remembered about it. */
function runAfresh(source: string, row: Row, options?: RunOptions) {
  spaces = (spaces + 1) % 2_000;
  return run(source + ' '.repeat(spaces), row, options);
}

function differences(source: string, rows: Row[], options?: RunOptions) {
  return rows.flatMap((row) => {
    const outcome = run(source, row, options);
    const afresh = runAfresh(source, row, options);
    return JSON.stringify(outcome) === JSON.stringify(afresh)
      ? []
      : [{ source, row, outcome, afresh }];
  });
}

describe('run over many rows', () => {
  it.each<[string, string, Row[]]>([
    [
      'another kind',
      'a + b',
      [
        { a: 1, b: 2 },
        { a: 'x', b: 2 },
        { a: 1, b: 2 },
      ],
    ],
    ['a missing field', 'a', [{ a: 1 }, {}, { a: null }, { a: 2 }]],
    [
      'another kind where it is not computed',
      'f ? a * 2 : 0',
      [
        { f: true, a: 1 },
        { f: false, a: 'x' },
        { f: false, a: 1 },
      ],
    ],
    [
      'a null container',
      'o.a.b + 1',
      [{ o: { a: { b: 1 } } }, { o: null }, { o: { a: null } }, { o: {} }],
    ],
    [
      'lists without items',
      'sum(l[*].x)',
      [
        { l: [{ x: 1 }] },
        { l: [] },
        { l: [null, { x: 2 }] },
        { l: [{}] },
        { l: ['x'] },
        { l: [{ x: null }] },
      ],
    ],
    [
      'dictionaries',
      'sum(d{*})',
      [{ d: { a: 1 } }, { d: {} }, { d: { a: 'x' } }, { d: [1] }],
    ],
    [
      'null first',
      'a == b',
      [
        { a: null, b: null },
        { a: 1, b: null },
        { a: 1, b: 'x' },
        { a: 'x', b: 'x' },
      ],
    ],
  ])('should not depend on the rows before: %s', (_name, source, rows) => {
    const backwards = [...rows].reverse();

    expect(differences(source, [...rows, ...backwards])).toEqual([]);
  });

  it('should charge the same work whatever was remembered', () => {
    const source = 'sum(l[*].x) + o.a';
    const rows: Row[] = [
      { l: [{ x: 1 }, { x: 2 }], o: { a: 1 } },
      { l: [{ x: null }, { x: 2 }], o: { a: 1 } },
      { l: [], o: null },
    ];
    for (let work = 1; work < 60; work++) {
      expect(differences(source, rows, { limits: { work } })).toEqual([]);
    }
  });

  it('should hold for random formulas and rows', () => {
    const random = createRandom(21);
    const found: unknown[] = [];
    let values = 0;
    for (let i = 0; i < 1_500; i++) {
      const subject = randomSubject(random);
      const source = new TypedExpressionGenerator(random, subject).expression();
      const { rootData, ...position } = subject.context;
      const rows = Array.from({ length: 4 }, () => {
        const row = randomInteger(random, 2)
          ? withNulls(random, rootData)
          : spoil(random, rootData);
        return row as Row;
      });
      values += run(source, rootData, position).ok ? 1 : 0;
      found.push(
        ...differences(source, [rootData, ...rows, rootData], position),
      );
    }

    expect(found).toEqual([]);
    expect(values).toBeGreaterThan(500);
  });
});

function withNulls(random: () => number, value: unknown): unknown {
  if (random() < 0.15) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => withNulls(random, item));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, part]) => [
        name,
        withNulls(random, part),
      ]),
    );
  }
  return value;
}

import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@jest/globals';
import { run, type RunOptions, type RunOutcome } from '../../core';
import { probeData, probeItemContext } from '../support/probe-data';
import { probeExpressions } from '../support/syntax-corpus';

function fixture<Content>(name: string): Content {
  const url = new URL(`../fixtures/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Content;
}

interface Result {
  readonly gives: string;
  /** What the evaluator before this one gave, when it differs, and the rule behind it. */
  readonly gave?: string;
  readonly rule?: string;
}

type Mode = 'root' | 'context' | 'item';

const results = fixture<Record<Mode, Record<string, Result>>>('corpus-results');

function outcomeIn(mode: Mode, source: string): RunOutcome {
  if (mode !== 'item') {
    return run(source, probeData());
  }
  const { rootData, ...position } = probeItemContext();
  return run(source, rootData, position);
}

function textOf(outcome: RunOutcome): string {
  if (!outcome.ok) {
    return outcome.reason;
  }
  const { value } = outcome;
  return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

describe('the 749 expressions of the feature inventory', () => {
  it.each(['root', 'context', 'item'] as const)(
    'should give the recorded results, %s',
    (mode) => {
      const recorded = { ...results.root, ...results[mode] };
      const given = Object.keys(recorded).map((source) => [
        source,
        textOf(outcomeIn(mode, source)),
      ]);

      expect(Object.keys(recorded)).toHaveLength(749);
      expect(new Set(Object.keys(results.root))).toEqual(
        new Set(probeExpressions()),
      );
      expect(Object.fromEntries(given)).toEqual(
        Object.fromEntries(
          Object.entries(recorded).map(([source, { gives }]) => [
            source,
            gives,
          ]),
        ),
      );
    },
  );

  it('should differ from the evaluator before only by a named rule', () => {
    const unexplained = Object.values(results).flatMap((mode) =>
      Object.entries(mode).filter(
        ([, { gave, rule }]) => (gave === undefined) !== (rule === undefined),
      ),
    );

    expect(unexplained).toEqual([]);
  });
});

interface Scenario {
  readonly source: string;
  readonly data: Record<string, unknown>;
  readonly position?: RunOptions;
  readonly gives?: unknown;
  readonly refused?: string;
}

describe('the scenarios both evaluators agree on', () => {
  it.each(fixture<Scenario[]>('old-test-scenarios'))(
    '$source over $data',
    ({ source, data, position, gives, refused }) => {
      const expected = refused
        ? { ok: false, reason: refused }
        : { ok: true, value: gives };

      expect(run(source, data, position)).toMatchObject(expected);
    },
  );
});

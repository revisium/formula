import { describe, expect, it } from '@jest/globals';
import {
  check,
  evaluate,
  fieldTypes,
  formulaFunctions,
  jsonValues,
  parse,
  run,
  type FailureReason,
  type ProblemReason,
} from '../../core';
import { languageRules, type LanguageRule } from './language-spec';

interface Refusal {
  readonly reason: ProblemReason | FailureReason;
  readonly offset: number;
}

const problemOf = ([first]: readonly Refusal[]) => ({
  problem: first?.reason,
  at: first?.offset,
});

function outcomeOf(source: string, rule: LanguageRule): unknown {
  const { fields = {}, data = {}, path, context, limits = {} } = rule;
  const parsed = parse(source, { limits });
  if (!parsed.ok) {
    return problemOf(parsed.problems);
  }
  const types = fieldTypes(fields, path);
  const checked = check(parsed.tree, types, { limits });
  if (!checked.ok) {
    return problemOf(checked.problems);
  }
  const values = jsonValues({ ...context, rootData: data });
  const outcome = evaluate(checked.typed, values, { limits });
  return outcome.ok
    ? outcome.value
    : { error: outcome.reason, at: outcome.offset };
}

/** Only declared types can tell a missing field from a misspelt one. */
const readsMissingField = (source: string) =>
  /\babsent\b|rates\.none/.test(source);

const shorten = (text: string) =>
  text.length > 70 ? `${text.slice(0, 70)}… (${text.length} characters)` : text;

describe('the language specification', () => {
  describe.each(languageRules)('$rule', (rule) => {
    it.each(
      rule.cases.map(
        ([source, expected]) => [shorten(source), source, expected] as const,
      ),
    )('%s', (_name, source, expected) => {
      expect(outcomeOf(source, rule)).toEqual(expected);
    });
  });

  it('should have a case for every function', () => {
    const texts = languageRules.flatMap(({ cases }) =>
      cases.map(([text]) => text),
    );
    const isCovered = (name: string) =>
      texts.some((text) => text.toLowerCase().includes(`${name}(`));

    expect(
      [...formulaFunctions.keys()].filter((name) => !isCovered(name)),
    ).toEqual([]);
    expect(formulaFunctions.size).toBe(40);
    expect(texts.length).toBeGreaterThan(600);
  });

  it('should give the same values with types taken from the data', () => {
    const differences: unknown[] = [];
    const rules = languageRules.filter(
      ({ rule }) => rule !== 'Data that does not match its types',
    );
    for (const rule of rules) {
      const { data = {}, context, limits = {} } = rule;
      for (const [source, expected] of rule.cases) {
        const isValue =
          (expected === null || typeof expected !== 'object') &&
          !readsMissingField(source);
        const outcome = run(source, data, { ...context, limits });
        if (isValue && !(outcome.ok && Object.is(outcome.value, expected))) {
          differences.push([rule.rule, shorten(source), outcome]);
        }
      }
    }
    expect(differences).toEqual([]);
  });
});

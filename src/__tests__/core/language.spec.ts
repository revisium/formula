import { describe, expect, it } from '@jest/globals';
import {
  compile,
  fieldTypes,
  formulaFunctions,
  jsonValues,
  run,
  type Formula,
} from '../../core';
import {
  languageRules,
  type Expected,
  type ExpectedKind,
  type LanguageRule,
} from './language-spec';

type Given = Pick<LanguageRule, 'fields' | 'data' | 'field' | 'limits'>;

interface Outcome {
  readonly value: Expected;
  readonly kind?: ExpectedKind;
}

const kindOf = ({ kind, nullable }: Formula) =>
  `${kind}${nullable ? '?' : ''}` as ExpectedKind;

function outcomeOf(source: string, given: Given): Outcome {
  const { fields = {}, data = {}, field, limits } = given;
  const compiled = compile(source, fieldTypes(fields, field), { limits });
  if (!compiled.ok) {
    const [{ reason, offset } = { reason: 'syntax', offset: -1 } as const] =
      compiled.problems;
    return { value: { problem: reason, at: offset } };
  }
  const { formula } = compiled;
  const values = jsonValues({ rootData: data, field });
  const outcome = formula.evaluate(values, { limits });
  const value = outcome.ok
    ? outcome.value
    : { error: outcome.reason, at: outcome.offset };
  return { value, kind: kindOf(formula) };
}

const named = (cases: LanguageRule['cases']) =>
  cases.map(([source, expected, kind]) => ({ source, expected, kind }));

describe.each(languageRules)('$rule', ({ cases, ...given }) => {
  it.each(named(cases))('$source', ({ source, expected, kind }) => {
    const outcome = outcomeOf(source, given);

    expect(outcome.value).toEqual(expected);
    expect(outcome.kind).toBe(kind ?? outcome.kind);
  });
});

/** These fields are declared and absent: without a declaration they do not exist. */
const ABSENT = /absent|lostList/;

/** Types taken from the data must not change what a formula gives. */
describe('run', () => {
  const computed = languageRules
    .filter(({ rule, limits }) => rule !== 'Data of another kind' && !limits)
    .flatMap(({ cases, ...given }) =>
      cases.map(([source, expected]) => ({ source, expected, given })),
    )
    .filter(({ expected }) => !isProblem(expected))
    .filter(({ source }) => !ABSENT.test(source));

  it.each(computed)('$source', ({ source, expected, given }) => {
    const { data = {}, field } = given;
    const outcome = run(source, data, { field });

    expect(
      outcome.ok
        ? outcome.value
        : { error: outcome.reason, at: outcome.offset },
    ).toEqual(expected);
  });
});

function isProblem(expected: Expected): boolean {
  return typeof expected === 'object' && !!expected && 'problem' in expected;
}

describe('the specification', () => {
  const sources = languageRules.flatMap(({ cases }) =>
    cases.map(([source]) => source),
  );

  it.each([...formulaFunctions.keys()])('should call `%s`', (name) => {
    expect(sources.some((source) => source.includes(`${name}(`))).toBe(true);
  });

  it('should show every reason but those a formula alone cannot give', () => {
    const shown = languageRules
      .flatMap(({ cases }) => cases)
      .flatMap(([, expected]) =>
        typeof expected === 'object' && expected
          ? (Object.values(expected) as unknown[])
          : [],
      )
      .filter((value) => typeof value === 'string');

    expect([...new Set(shown)].sort((a, b) => a.localeCompare(b))).toEqual([
      'arity',
      'data-mismatch',
      'division-by-zero',
      'invalid-value',
      'limit',
      'mixed-lists',
      'non-finite',
      'not-scalar',
      'out-of-range',
      'syntax',
      'type-mismatch',
      'unknown-context',
      'unknown-field',
      'unknown-function',
    ]);
  });
});

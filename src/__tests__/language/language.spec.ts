import { describe, expect, it } from '@jest/globals';
import {
  compile,
  fieldTypes,
  jsonValues,
  run,
  type Formula,
} from '../../index';
import { functionTable } from '../../language/functions';
import {
  languageRules,
  type Expected,
  type ExpectedKind,
  type LanguageRule,
} from './language-spec';

type Given = Required<Pick<LanguageRule, 'fields' | 'data'>> &
  Pick<LanguageRule, 'field' | 'limits'>;

interface Outcome {
  readonly value: Expected;
  readonly kind?: ExpectedKind;
}

/** A field given without a value is absent from the row. */
function givenBy({ given = {}, ...rule }: Omit<LanguageRule, 'cases'>): Given {
  const entries = Object.entries(given);
  const present = entries.filter(([, field]) => field.length > 1);
  return {
    fields: Object.fromEntries(entries.map(([name, [type]]) => [name, type])),
    data: Object.fromEntries(present.map(([name, [, value]]) => [name, value])),
    ...rule,
  };
}

const kindOf = ({ kind, nullable }: Formula) =>
  `${kind}${nullable ? '?' : ''}` as ExpectedKind;

function outcomeOf(source: string, given: Given): Outcome {
  const { fields, data, field, limits } = given;
  const compiled = compile(source, fieldTypes(fields, field), { limits });
  if (!compiled.ok) {
    const [{ reason, offset } = { reason: 'syntax', offset: -1 } as const] =
      compiled.problems;
    return { value: { problem: reason, at: offset } };
  }
  const { formula } = compiled;
  const values = jsonValues(data, field);
  const outcome = formula.evaluate(values, { limits });
  const value = outcome.ok
    ? outcome.value
    : { error: outcome.reason, at: outcome.offset };
  return { value, kind: kindOf(formula) };
}

const named = (cases: LanguageRule['cases']) =>
  cases.map(([source, expected, kind]) => ({ source, expected, kind }));

describe.each(languageRules)('$rule', ({ cases, ...rule }) => {
  const given = givenBy(rule);

  it.each(named(cases))('$source', ({ source, expected, kind }) => {
    const outcome = outcomeOf(source, given);

    expect(outcome.value).toEqual(expected);
    expect(outcome.kind).toBe(kind ?? outcome.kind);
  });
});

/** Without a declaration a field that is absent from the data does not exist. */
function readsAbsent(source: string, { fields, data }: Given): boolean {
  return Object.keys(fields).some(
    (name) => !(name in data) && source.includes(name),
  );
}

/** Types taken from the data must not change what a formula gives. */
describe('run', () => {
  const computed = languageRules
    .filter(({ rule, limits }) => rule !== 'Data of another kind' && !limits)
    .flatMap(({ cases, ...rule }) =>
      cases.map(([source, expected]) => ({
        source,
        expected,
        given: givenBy(rule),
      })),
    )
    .filter(({ expected }) => !isProblem(expected))
    .filter(({ source, given }) => !readsAbsent(source, given));

  it.each(computed)('$source', ({ source, expected, given }) => {
    const { data, field } = given;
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

  it.each([...functionTable.keys()])('should call `%s`', (name) => {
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
      'invalid-input',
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
      'unsupported-type',
    ]);
  });
});

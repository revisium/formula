import { describe, expect, it } from '@jest/globals';
import {
  compile,
  fieldTypes,
  jsonValues,
  type TypeSource,
  type ValueSource,
} from '../../index';
import type { Expected } from './language-spec';
import { modellingTasks } from './modelling-tasks';
import { productExamples, type ExampleGroup } from './product-examples';

type Given = Pick<ExampleGroup, 'fields' | 'data' | 'field' | 'referrers'>;

const REFERRERS = 'rows';

/** The rows of the other table are kept beside those of the host, which reads them as a list. */
function typesOf({ fields, field, referrers }: Given): TypeSource {
  const own = fieldTypes(fields, field);
  if (!referrers) {
    return own;
  }
  const other = fieldTypes({ [REFERRERS]: [referrers.fields] });
  return {
    field,
    typeOf: (origin, facts) =>
      origin.kind === 'referrers'
        ? other.typeOf({ kind: 'row' }, facts)?.field?.(REFERRERS)
        : own.typeOf(origin, facts),
  };
}

function valuesOf({ data, field, referrers }: Given): ValueSource {
  const own = jsonValues({ rootData: data, field });
  return {
    read: (origin) =>
      origin.kind === 'referrers' ? referrers?.rows : own.read(origin),
  };
}

function outcomeOf(source: string, given: Given): { value: Expected } {
  const compiled = compile(source, typesOf(given));
  if (!compiled.ok) {
    const [{ reason, offset } = { reason: 'syntax', offset: -1 } as const] =
      compiled.problems;
    return { value: { problem: reason, at: offset } };
  }
  const outcome = compiled.formula.evaluate(valuesOf(given));
  const value = outcome.ok
    ? outcome.value
    : { error: outcome.reason, at: outcome.offset };
  return { value };
}

type Helper = NonNullable<
  NonNullable<ExampleGroup['examples'][number][3]>['helper']
>;

/** Computes a field of every item, in the order of the list, as a host does. */
function withHelper(given: Given, { list, name, formula }: Helper): Given {
  const items = structuredClone(given.data[list]) as Record<string, unknown>[];
  const data = { ...given.data, [list]: items };
  items.forEach((item, index) => {
    const field = `${list}[${index}].${name}`;
    item[name] = outcomeOf(formula, { ...given, data, field }).value;
  });
  return { ...given, data };
}

const all = [...productExamples, ...modellingTasks];

describe.each(all)('$group', ({ examples, data, ...group }) => {
  const written = examples.flatMap(([name, formula, gives, note]) =>
    formula === null ? [] : [{ name, formula, gives, note }],
  );

  it.each(written)('$name -> $formula', ({ formula, gives, note }) => {
    const given = { ...group, data: { ...data, ...note?.given } };

    const outcome = outcomeOf(
      formula,
      note?.helper ? withHelper(given, note.helper) : given,
    );

    expect(outcome.value).toEqual(gives);
  });
});

describe('the examples', () => {
  const countOf = (groups: readonly ExampleGroup[]) =>
    new Set(groups.flatMap(({ examples }) => examples.map(([name]) => name)))
      .size;

  it('should be all there, each of them once', () => {
    expect(countOf(productExamples)).toBe(376);
    expect(countOf(modellingTasks)).toBe(40);
  });

  it('should name what is missing where nothing can be written', () => {
    const silent = all
      .flatMap(({ examples }) => examples)
      .filter(([, formula, , note]) => formula === null && !note?.missing);

    expect(silent).toEqual([]);
  });
});

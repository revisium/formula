import { describe, expect, it } from '@jest/globals';
import {
  compile,
  fieldTypes,
  jsonValues,
  type CompiledFormula,
  type CompileOptions,
} from '../../core';

const types = fieldTypes(
  { rate: 'number', items: [{ price: 'number', note: 'string?' }] },
  'items[*]',
);

function compiled(source: string, options?: CompileOptions): CompiledFormula {
  const outcome = compile(source, types, options);
  if (!outcome.ok) {
    throw new Error(outcome.problems[0]?.message);
  }
  return outcome.formula;
}

describe('compile', () => {
  it('should give one formula for many rows', () => {
    const formula = compiled('price * ../rate');
    const rootData = { rate: 2, items: [{ price: 1 }, { price: 5 }] };
    const given = rootData.items.map((_, index) =>
      formula.evaluate(
        jsonValues({ rootData, currentPath: `items[${index}]` }),
      ),
    );

    expect(given).toEqual([
      { ok: true, value: 2 },
      { ok: true, value: 10 },
    ]);
  });

  it('should tell what it gives and reads', () => {
    expect(compiled('note', { currentPath: 'items[*]' })).toMatchObject({
      kind: 'string',
      nullable: true,
      tree: { source: 'note' },
      reads: [{ path: 'items[*].note', start: 0, end: 4 }],
    });
  });

  it.each<[string, string, CompileOptions, object]>([
    ['syntax', 'price *', {}, { reason: 'syntax', offset: 7 }],
    ['types', '1 + none', {}, { reason: 'unknown-field', offset: 4 }],
    [
      'the kind wanted',
      'price',
      { result: 'string' },
      {
        reason: 'type-mismatch',
        message: 'The formula must give text, not a number',
        offset: 0,
      },
    ],
    [
      'an unknown kind',
      'price',
      { result: 'integer' as 'number' },
      { reason: 'invalid-input' },
    ],
    [
      'the limits',
      '1 + 1',
      { limits: { sourceLength: 2 } },
      { reason: 'limit' },
    ],
    ['the path', 'price', { currentPath: 'a[' }, { reason: 'invalid-input' }],
    [
      'options that are none',
      'price',
      null as unknown as CompileOptions,
      { reason: 'invalid-input' },
    ],
  ])('should refuse by %s', (_name, source, options, problem) => {
    expect(compile(source, types, options)).toMatchObject({
      ok: false,
      problems: [problem],
    });
  });

  it('should take null and the wanted kind', () => {
    expect(compiled('price + 1', { result: 'number' }).kind).toBe('number');
    expect(compiled('null', { result: 'number' }).kind).toBe('null');
  });

  it('should keep the limits of an evaluation', () => {
    const values = jsonValues({ rootData: {}, itemData: { price: 1 } });

    expect(
      compiled('price + 1').evaluate(values, { limits: { work: 1 } }),
    ).toMatchObject({ ok: false, reason: 'limit' });
  });
});

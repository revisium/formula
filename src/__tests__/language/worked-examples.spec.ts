import { describe, expect, it } from '@jest/globals';
import { compile, fieldTypes, jsonValues } from '../../index';
import { exampleFields, workedExamples } from './worked-examples';

describe('the worked examples of LANGUAGE.md', () => {
  it('should be all there: 75 of section 7, 13 of Amendment 1 and 6 of Amendment 2', () => {
    const ids = new Set(workedExamples.map(({ id }) => id.split(' ')[0]));

    expect(ids.size).toBe(94);
  });

  it.each(workedExamples)(
    '$id: $formula',
    ({ formula, field, kind, value, row }) => {
      const compiled = compile(formula, fieldTypes(exampleFields, field));
      if (!compiled.ok) {
        const [first] = compiled.problems;
        expect({ problem: first?.reason, at: first?.offset }).toEqual(value);
        return;
      }
      const { formula: ready } = compiled;
      const outcome = ready.evaluate(jsonValues({ rootData: row, field }));
      const given = outcome.ok
        ? outcome.value
        : { error: outcome.reason, at: outcome.offset };

      expect(given).toEqual(value);
      expect(ready.kind + (ready.nullable ? '?' : '')).toBe(kind);
    },
  );
});

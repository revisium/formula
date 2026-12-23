import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from '@jest/globals';
import { treeOf } from '../support/tree-of';
import {
  check,
  compile,
  defaultLimits,
  dependencies,
  failedRead,
  fieldTypes,
  jsonValues,
  parse,
  pathText,
  placeSteps,
  print,
  run,
  type CheckOptions,
  type CompileOutcome,
  type Facts,
  type Formula,
  type FormulaTree,
  type Origin,
  type TypeSource,
  type ValueSource,
  type ValueType,
} from '../../index';
import { functionTable } from '../../language/functions';

function compiled(
  source: string,
  types: TypeSource,
  options?: CheckOptions,
): Formula {
  const outcome = compile(source, types, options);
  if (!outcome.ok) {
    throw new Error(outcome.problems[0]?.message);
  }
  return outcome.formula;
}

const reasonsOf = (outcome: CompileOutcome) =>
  outcome.ok ? [] : outcome.problems.map(({ reason }) => reason);

const noFields = fieldTypes({});

const failing = () => {
  throw new Error('hostile');
};

const HOSTILE_ARGUMENTS: readonly (readonly [string, unknown])[] = [
  ['undefined', undefined],
  ['null', null],
  ['a number', 5],
  ['text', 'a'],
  ['an array', []],
  ['a function', failing],
  ['a symbol', Symbol('a')],
  ['a class instance', new Date(0)],
  ['a proxy that throws', new Proxy({}, { get: failing, has: failing })],
  [
    'a proxy that hides its prototype',
    new Proxy({}, { getPrototypeOf: failing, ownKeys: failing }),
  ],
];

describe('compile', () => {
  const fields = { rate: 'number', items: [{ price: 'number' }] } as const;

  it('should give one formula for many rows', () => {
    const types = fieldTypes(fields, 'items[*].total');
    const formula = compiled('price * @parent.rate', types);
    const rootData = { rate: 2, items: [{ price: 1 }, { price: 5 }] };
    const given = rootData.items.map((_, index) =>
      formula.evaluate(jsonValues(rootData, `items[${index}].total`)),
    );

    expect(given).toEqual([
      { ok: true, value: 2 },
      { ok: true, value: 10 },
    ]);
  });

  it('should tell what the formula gives and reads', () => {
    const types = fieldTypes({ note: 'text?' });

    expect(compiled('"{note}!"', types)).toMatchObject({
      kind: 'text',
      nullable: true,
      tree: { source: '"{note}!"' },
      reads: [{ path: 'note', start: 2, end: 6 }],
    });
  });

  it('should report every problem in the order of the text', () => {
    expect(compile('a + upper(1) * foo(2)', noFields)).toEqual({
      ok: false,
      problems: [
        {
          reason: 'unknown-field',
          message: 'There is no such field: `a`',
          offset: 0,
        },
        {
          reason: 'type-mismatch',
          message: 'Expected text, this is a whole number: `1`',
          offset: 10,
        },
        {
          reason: 'unknown-function',
          message: expect.stringMatching(
            /^There is no such function: `foo`; there are `if`,/,
          ) as unknown,
          offset: 15,
        },
      ],
    });
  });

  it.each<[string, CheckOptions['result'], boolean]>([
    ['1', 'integer', true],
    ['1', 'number', true],
    ['1 / 2', 'number', true],
    ['1 / 2', 'integer', false],
    ['round(1 / 2)', 'integer', true],
    ['"a"', 'text', true],
    ['"a"', 'number', false],
    ['1 == 1', 'boolean', true],
    ['1', 'text', false],
    ['if(true, null, null)', 'boolean', true],
  ])('should let %s into a field of %s: %s', (source, result, fits) => {
    const outcome = compile(source, noFields, { result });

    expect(reasonsOf(outcome)).toEqual(fits ? [] : ['type-mismatch']);
  });

  it('should tell why the result does not fit', () => {
    expect(compile('1 / 2', noFields, { result: 'integer' })).toMatchObject({
      problems: [
        {
          message:
            'Expected a whole number, this is a number: `1 / 2`; write `floor(1 / 2)`',
        },
      ],
    });
  });

  it.each<[string, unknown]>([
    ['an unknown kind', { result: 'date' }],
    ['options that are none', null],
    ['limits that are none', { limits: 5 }],
    ['an unknown limit', { limits: { size: 5 } }],
    ['a limit of nothing', { limits: { work: 0 } }],
    ['a limit of no number', { limits: { work: Number.NaN } }],
    ['nesting too deep for the stack', { limits: { nestingDepth: 201 } }],
  ])('should refuse %s', (_name, options) => {
    const outcome = compile('1', noFields, options as CheckOptions);

    expect(reasonsOf(outcome)).toEqual(['invalid-input']);
  });

  it('should refuse options of an evaluation too', () => {
    const compiled = compile('1', noFields);
    const outcome =
      compiled.ok &&
      compiled.formula.evaluate(jsonValues({}), { limits: { work: 0 } });

    expect(outcome).toMatchObject({ ok: false, reason: 'invalid-input' });
  });

  it('should keep a type that never ends within the limit of nesting', () => {
    const endless: ValueType = {
      kind: 'list',
      nullable: false,
      item: () => endless,
    };
    const source = `count(a${'[*]'.repeat(80)})`;
    const row: ValueType = {
      kind: 'object',
      nullable: false,
      field: () => endless,
    };

    expect(reasonsOf(compile(source, { typeOf: () => row }))).toEqual([
      'limit',
    ]);
  });
});

describe('the types of a host', () => {
  const row: ValueType = {
    kind: 'object',
    nullable: false,
    field: () => ({ kind: 'number', nullable: true }),
  };

  it('should be asked for the start of every read, with what is known there', () => {
    const asked: [Origin, Facts][] = [];
    const typeOf = (origin: Origin, facts: Facts) => {
      asked.push([origin, new Set(facts)]);
      return row;
    };
    compiled('if(isnull(@row.a), 1, @parent.b)', { typeOf });

    expect(asked).toEqual([
      [{ kind: 'row' }, new Set()],
      [{ kind: 'parent', levels: 1 }, new Set(['@row.a'])],
    ]);
  });

  it('should be free to be objects of classes', () => {
    class NumberFields implements ValueType {
      readonly kind = 'object';
      readonly nullable = false;
      private readonly known: ValueType = { kind: 'number', nullable: false };

      field(): ValueType {
        return this.known;
      }
    }
    const formula = compiled('a.b', {
      typeOf: () => ({ ...row, field: () => new NumberFields() }),
    });

    expect(formula.kind).toBe('number');
  });

  it('should make a link an object that may be null', () => {
    const customer: ValueType = {
      kind: 'object',
      nullable: true,
      field: (name) =>
        name === 'discount' ? { kind: 'integer', nullable: false } : undefined,
    };
    const orders = { ...row, field: () => customer };
    const formula = compiled('coalesce(customer.discount, 0)', {
      typeOf: () => orders,
    });

    expect(formula).toMatchObject({ kind: 'integer', nullable: false });
  });

  it('should not have to know that a neighbour may be absent', () => {
    const nullableOf = (source: string) =>
      compiled(source, {
        typeOf: ({ kind }) =>
          kind === 'position'
            ? { kind: 'integer', nullable: false }
            : { ...row, field: () => ({ kind: 'number', nullable: false }) },
      }).nullable;

    expect(nullableOf('a')).toBe(false);
    expect(nullableOf('@prev.a')).toBe(true);
    expect(nullableOf('if(@index == 0, 0, @prev.a)')).toBe(false);
  });

  it('should give rows of other tables when it can', () => {
    const list: ValueType = { kind: 'list', nullable: false, item: () => row };
    const source = 'sum(@referrers(orders.customer)[*].amount)';
    const formula = compiled(source, {
      typeOf: ({ kind }) => (kind === 'referrers' ? list : undefined),
    });
    const values: ValueSource = {
      read: () => [{ amount: 2 }, { amount: 3 }],
    };

    expect(formula.evaluate(values)).toEqual({ ok: true, value: 5 });
    expect(formula.reads).toMatchObject([
      { origin: { kind: 'referrers', table: 'orders' } },
    ]);
  });

  it.each([
    ['a failing one', { typeOf: failing }],
    ['one that gives a type without a kind', { typeOf: () => 5 }],
    ['one that gives an unknown kind', { typeOf: () => ({ kind: 'date' }) }],
  ])('should be refused from %s', (_name, types) => {
    expect(compile('@prev', types as unknown as TypeSource).ok).toBe(false);
  });

  it.each(HOSTILE_ARGUMENTS)('should not be %s', (_name, types) => {
    expect(reasonsOf(compile('a', types as TypeSource))).toEqual([
      'invalid-input',
    ]);
  });
});

describe('fieldTypes', () => {
  it.each([
    ['an unknown kind', { a: 'date' }],
    ['a number', { a: 5 }],
    ['an empty list', { a: [] }],
    ['a class instance', { a: new Date(0) }],
  ])('should refuse fields described by %s', (_name, fields) => {
    const types = fieldTypes(fields as Parameters<typeof fieldTypes>[0]);

    expect(reasonsOf(compile('a[0]', types))).toEqual(['invalid-input']);
  });

  it.each(['items[', 'items[0]x', '.a', 'a..b', '[0]', '@row.a', 'a + b'])(
    'should refuse the field %s',
    (field) => {
      const types = fieldTypes({ items: [{ a: 'number' }] }, field);

      expect(reasonsOf(compile('a', types))).toEqual(['invalid-input']);
    },
  );
});

describe('check', () => {
  it.each(HOSTILE_ARGUMENTS)('should refuse %s as a tree', (_name, tree) => {
    expect(reasonsOf(check(tree as FormulaTree, noFields))).toEqual([
      'invalid-input',
    ]);
  });

  it('should refuse a tree that did not come from parse', () => {
    expect(reasonsOf(check({ ...treeOf('1') }, noFields))).toEqual([
      'invalid-input',
    ]);
  });
});

describe('evaluate', () => {
  const formula = compiled('a * 2', fieldTypes({ a: 'number?' }));

  it('should read the values of a host', () => {
    expect(formula.evaluate({ read: () => ({ a: 21 }) })).toEqual({
      ok: true,
      value: 42,
    });
  });

  it('should never put a value of the row into a message', () => {
    const values = jsonValues({ a: 'secret' });

    expect(formula.evaluate(values)).toEqual({
      ok: false,
      reason: 'data-mismatch',
      message: 'The value in the data is not a number: `a`',
      offset: 0,
    });
  });

  it('should pass on an error the host read, with its cause', () => {
    const cause = { field: 'a', reason: 'division-by-zero' };
    const rootData = { a: failedRead(cause) };

    expect(formula.evaluate(jsonValues(rootData))).toEqual({
      ok: false,
      reason: 'upstream',
      message: 'The value read is itself an error: `a`',
      offset: 0,
      cause,
    });
    expect(run('1 + a', { a: failedRead() })).toEqual({
      ok: false,
      reason: 'upstream',
      message: 'The value read is itself an error: `a`',
      offset: 4,
    });
  });

  it('should not meet an error that is not read', () => {
    const rootData = { a: failedRead('a'), l: [1, failedRead('l')] };

    expect(run('if(true, 1, a)', rootData)).toEqual({ ok: true, value: 1 });
    expect(run('l[0]', rootData)).toEqual({ ok: true, value: 1 });
    expect(run('sum(l[*])', rootData)).toMatchObject({ cause: 'l' });
  });

  it('should keep the limits of each evaluation', () => {
    const values = jsonValues({ a: 1 });

    expect(formula.evaluate(values, { limits: { work: 1 } })).toMatchObject({
      reason: 'limit',
      message: 'The formula exceeds the limit `work` of 1: `a`',
    });
    expect(formula.evaluate(values)).toEqual({ ok: true, value: 2 });
  });

  it.each(HOSTILE_ARGUMENTS)('should refuse %s as values', (_name, values) => {
    expect(formula.evaluate(values as ValueSource)).toMatchObject({
      ok: false,
      reason: 'invalid-input',
    });
  });

  it('should return a failure of the values as an error', () => {
    expect(formula.evaluate({ read: failing })).toEqual({
      ok: false,
      reason: 'invalid-input',
      message: 'The given arguments could not be read: `a`',
      offset: 0,
    });
  });

  it('should return an error for whatever the host throws', () => {
    const hostile = new Proxy({}, { getPrototypeOf: failing, get: failing });
    const read = () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw hostile;
    };

    expect(formula.evaluate({ read })).toMatchObject({
      ok: false,
      reason: 'invalid-input',
    });
  });

  it('should return an error when the host has exhausted the stack', () => {
    const endless = (): unknown => endless();

    expect(formula.evaluate({ read: endless })).toMatchObject({
      ok: false,
      reason: 'limit',
    });
  });

  it('should keep nothing of a row', async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const each = compiled(
      'sum(l[*] * (2 + 1))',
      fieldTypes({ l: ['integer'] }),
    );
    const weak = (() => {
      const rootData = { l: [1, 2, 3] };
      each.evaluate(jsonValues(rootData));
      return new WeakRef(rootData);
    })();
    await new Promise((resolve) => setTimeout(resolve, 0));
    collect();

    expect(weak.deref()).toBeUndefined();
  });
});

describe('run', () => {
  it.each(HOSTILE_ARGUMENTS.filter(([name]) => name !== 'text'))(
    'should refuse %s as the text',
    (_name, source) => {
      expect(run(source as string, {})).toMatchObject({
        ok: false,
        reason: 'invalid-input',
      });
      expect(parse(source as string).ok).toBe(false);
    },
  );

  it.each(HOSTILE_ARGUMENTS)('should refuse %s as data', (_name, data) => {
    expect(run('a', data as Record<string, unknown>).ok).toBe(false);
  });

  it.each(HOSTILE_ARGUMENTS)(
    'should never throw for options %s',
    (_name, given) => {
      const options = given as Parameters<typeof run>[2];

      expect(() => run('a', { a: 1 }, options)).not.toThrow();
      expect(() => run('@index', { a: 1 }, options)).not.toThrow();
    },
  );

  it.each(['items', 'items[*].a', 'items[-1].a', 'items[i].a'])(
    'should tell whether %s is a place in the data',
    (field) => {
      const outcome = run('1 + @count', { items: [{ a: 1 }] }, { field });

      expect(outcome).toMatchObject({
        reason: field === 'items' ? 'unknown-context' : 'invalid-input',
      });
    },
  );

  it('should give one problem, the first in the text', () => {
    expect(run('b + c', { a: 1 })).toMatchObject({
      reason: 'unknown-field',
      offset: 0,
    });
  });

  it('should take the type of a list from all of its items', () => {
    const l = [{ x: null }, {}, { x: 2 }, { x: 3.5 }];

    expect(run('sum(l[*].x)', { l })).toEqual({ ok: true, value: 5.5 });
    expect(run('l[floor(l[3].x) - 1].x', { l })).toEqual({
      ok: true,
      value: 2,
    });
    expect(run('sum(l[*])', { l: [1, 'a'] })).toMatchObject({
      reason: 'data-mismatch',
    });
    expect(run('sum(l[*])', { l: ['a', 1] })).toMatchObject({
      reason: 'type-mismatch',
    });
  });

  it('should take data that is null everywhere for any kind', () => {
    const data = { nothing: null };

    expect(run('nothing.x[0] + 1', data)).toEqual({ ok: true, value: null });
    expect(run('upper(nothing["a"])', data)).toEqual({ ok: true, value: null });
    expect(run('sum(nothing[*])', data)).toEqual({ ok: true, value: 0 });
    expect(run('isnull(nothing)', data)).toEqual({ ok: true, value: true });
    expect(run('l[0] == "a"', { l: [] })).toEqual({ ok: true, value: null });
  });

  it('should take an object of the data for a dictionary too', () => {
    const data = { rates: { b: 2, a: 1 } };

    expect(run('rates.b', data)).toEqual({ ok: true, value: 2 });
    expect(run('rates["b"]', data)).toEqual({ ok: true, value: 2 });
    expect(run('join(keys(rates), "")', data)).toEqual({
      ok: true,
      value: 'ab',
    });
  });

  it('should charge the check and the evaluation to one budget', () => {
    const l = [...Array<null>(20).fill(null), 1];

    expect(run('sum(l[*])', { l }, { limits: { work: 60 } }).ok).toBe(false);
    expect(run('sum(l[*])', { l }, { limits: { work: 100 } }).ok).toBe(true);
  });
});

describe('what is exported', () => {
  it('should have 34 functions', () => {
    expect([...functionTable.keys()]).toHaveLength(34);
  });

  it('should not let the limits be changed for everyone', () => {
    expect(Object.isFrozen(defaultLimits)).toBe(true);
  });
});

describe('what is given out', () => {
  const types = fieldTypes(
    { a: 'integer', o: { a: 'integer', y: 'integer' } },
    'o.y',
  );
  const values = jsonValues({ a: 1, o: { a: 666 } }, 'o.y');
  const isFrozenThrough = (value: unknown): boolean =>
    typeof value !== 'object' ||
    value === null ||
    (Object.isFrozen(value) && Object.values(value).every(isFrozenThrough));
  const readsOf = (tree: FormulaTree) => {
    const found = dependencies(tree);
    return found.ok ? found.reads : [];
  };

  it('should be frozen where it is still used', () => {
    const formula = compiled('@row.a', types);
    const referrers = treeOf('count(@referrers(orders.lines[*].a)[*])');

    expect(formula.reads).toHaveLength(1);
    expect(isFrozenThrough(formula.reads)).toBe(true);
    expect(isFrozenThrough(readsOf(formula.tree))).toBe(true);
    expect(isFrozenThrough(readsOf(referrers))).toBe(true);
    expect(isFrozenThrough(defaultLimits)).toBe(true);
    expect([...functionTable.values()].every(isFrozenThrough)).toBe(true);
    expect(Object.isFrozen(formula) && Object.isFrozen(formula.tree)).toBe(
      true,
    );
  });

  it('should not change a formula through the origin of a read', () => {
    const formula = compiled('@row.a', types);
    const [read] = formula.reads;

    expect(Reflect.set(read?.origin ?? {}, 'kind', 'own')).toBe(false);
    expect(formula.evaluate(values)).toEqual({ ok: true, value: 1 });
    expect(print(formula.tree)).toBe('@row.a');
  });

  it('should not let a host change the origins it is asked for', () => {
    const tree = treeOf('@row.a');
    const typeOf = (origin: Origin) => {
      Reflect.set(origin, 'kind', 'own');
      return undefined;
    };
    check(tree, { typeOf });

    expect(print(tree)).toBe('@row.a');
  });

  it('should not let a host tell the next formula what is known', () => {
    const typeOf = (_origin: Origin, facts: Facts) => {
      (facts as Set<string>).add('a');
      return undefined;
    };
    compile('a', { typeOf });

    expect(compiled('a', fieldTypes({ a: 'integer?' })).nullable).toBe(true);
  });

  it('should be new every time where it may be changed', () => {
    const formula = compiled('1 / a', types);
    const refused = () => compile('x', types);
    const failing = jsonValues({ o: { a: 0 } }, 'o.y');
    const [first, error, value] = [
      refused(),
      formula.evaluate(failing),
      formula.evaluate(values),
    ];
    const copies = structuredClone([first, error, value]);
    Object.assign(first, { ok: true, problems: [] });
    Object.assign(error, { ok: true, message: '' });
    Object.assign(value, { value: 5 });

    expect([
      refused(),
      formula.evaluate(failing),
      formula.evaluate(values),
    ]).toEqual(copies);
  });
});

describe('helpers with arguments that are none', () => {
  const read = compiled('a', fieldTypes({ a: 'text' }));

  it.each(HOSTILE_ARGUMENTS)(
    'should not throw for %s as a row',
    (name, row) => {
      const outcome = read.evaluate(jsonValues(row));

      expect(compiled('1', noFields).evaluate(jsonValues(row)).ok).toBe(true);
      // No trap is called for a field, so this one is a row with nothing in it.
      expect(outcome).toMatchObject(
        name === 'a proxy that throws'
          ? { ok: true, value: null }
          : { reason: 'invalid-input' },
      );
    },
  );

  it.each(
    HOSTILE_ARGUMENTS.filter(([name]) => !['undefined', 'text'].includes(name)),
  )('should not throw for %s as a field', (_name, field) => {
    const values = jsonValues({ a: 'x' }, field as string);

    expect(read.evaluate(values)).toMatchObject({ reason: 'invalid-input' });
  });

  it.each(HOSTILE_ARGUMENTS)(
    'should not throw for %s as steps',
    (_name, given) => {
      const steps = given as Parameters<typeof pathText>[0];

      expect(pathText(steps)).toBe('');
      expect(pathText([given] as unknown as typeof steps)).toEqual(
        expect.any(String),
      );
    },
  );

  it.each(HOSTILE_ARGUMENTS.filter(([name]) => name !== 'text'))(
    'should give no steps for %s as a place',
    (_name, place) => {
      expect(placeSteps(place as string)).toBeUndefined();
    },
  );
});

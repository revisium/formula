import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  MAX_EXPRESSION_LENGTH,
  evaluate,
  evaluateWithContext,
  inferFormulaType,
  parseFormula,
  validateSyntax,
} from '../index';
import { grammar } from '../ohm/grammar';

const MEMO_CAPACITY = 1000;
const TOO_LONG = `Expression exceeds the maximum length of ${MAX_EXPRESSION_LENGTH} characters`;
const TOO_DEEP = 'Expression is too deeply nested';
const PWN = '"globalThis.__pwned = true"';

function watchParsing(): (expression: string) => number {
  const match = jest.spyOn(grammar, 'match');
  return (expression) =>
    match.mock.calls.filter(([input]) => input === expression).length;
}

function tooLongExpression(id: number): string {
  return `${id} + "${'a'.repeat(MAX_EXPRESSION_LENGTH)}"`;
}

function padBeyondLimit(expression: string): string {
  return expression + ' '.repeat(MAX_EXPRESSION_LENGTH);
}

function runNearStackLimit(run: () => void): void {
  try {
    runNearStackLimit(run);
  } catch {
    run();
  }
}

describe('security rules hold for cached formulas', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, '__pwned');
  });

  describe('an attack payload evaluated twice is rejected both times', () => {
    it.each([
      [`price.constructor.constructor(${PWN})()`, 'expression'],
      [`["constructor"]["constructor"](${PWN})()`, 'expression'],
      ['nested.run()', 'expression'],
      ['constructor(1)', 'constructor'],
      ['__proto__(1)', '__proto__'],
    ])('calling %s', (payload, calleeName) => {
      const parsesOf = watchParsing();
      const run = jest.fn();
      const data = { price: 1, nested: { run } };
      const rejection = new Error(`'${calleeName}' is not a function`);

      expect(() => evaluate(payload, data)).toThrow(rejection);
      expect(() => evaluate(payload, data)).toThrow(rejection);
      expect(() => evaluateWithContext(payload, { rootData: data })).toThrow(
        rejection,
      );

      expect(parsesOf(payload)).toBe(1);
      expect(run).not.toHaveBeenCalled();
      expect(Reflect.get(globalThis, '__pwned')).toBeUndefined();
    });

    it.each(['x.constructor', 'x["__proto__"]', '/x.toString', '../valueOf'])(
      'reading %s',
      (payload) => {
        const parsesOf = watchParsing();
        const data = { x: { a: 1 }, '/x': { a: 1 } };

        expect(evaluate(payload, data)).toBeUndefined();
        expect(evaluate(payload, data)).toBeUndefined();
        expect(parsesOf(payload)).toBe(1);
      },
    );
  });

  it('should apply the rules to the data of each call, not to the first data seen', () => {
    const expression = 'cachedRow[cachedKey]';
    const read = (cachedKey: string, cachedRow: unknown) =>
      evaluate(expression, { cachedKey, cachedRow });

    expect(read('a', { a: 1 })).toBe(1);
    expect(read('constructor', { a: 1 })).toBeUndefined();
    expect(read('__proto__', { a: 1 })).toBeUndefined();
    expect(read('constructor', { constructor: 'own' })).toBe('own');
    expect(read('a', Object.create({ a: 'leak' }))).toBeUndefined();
    expect(read('a', { a: 2 })).toBe(2);
  });

  describe('an over-long expression', () => {
    it.each([
      ['parseFormula', (expression: string) => parseFormula(expression)],
      ['evaluate', (expression: string) => evaluate(expression, {})],
      [
        'evaluateWithContext',
        (expression: string) =>
          evaluateWithContext(expression, { rootData: {} }),
      ],
    ])('should be rejected by %s on every call, unparsed', (_name, run) => {
      const match = jest.spyOn(grammar, 'match');

      expect(() => run(tooLongExpression(1))).toThrow(new Error(TOO_LONG));
      expect(() => run(tooLongExpression(1))).toThrow(new Error(TOO_LONG));
      expect(match).not.toHaveBeenCalled();
    });

    it('should be rejected when its trimmed form is already cached', () => {
      const cached = 'cachedPadded + 1';
      const padded = padBeyondLimit(cached);
      evaluate(cached, { cachedPadded: 1 });

      expect(() => parseFormula(padded)).toThrow(new Error(TOO_LONG));
      expect(() => evaluate(padded, {})).toThrow(new Error(TOO_LONG));
      expect(validateSyntax(padded)).toEqual({
        isValid: false,
        error: TOO_LONG,
      });
      expect(inferFormulaType(padded, { cachedPadded: 'number' })).toBe(
        'number',
      );
    });

    it('should not take a place in the cache', () => {
      const parsesOf = watchParsing();
      const expression = 'cachedBeforeOverLong + 1';
      parseFormula(expression);

      for (let id = 0; id < MEMO_CAPACITY; id++) {
        expect(() => parseFormula(tooLongExpression(id))).toThrow(TOO_LONG);
      }
      parseFormula(expression);

      expect(parsesOf(expression)).toBe(1);
    });
  });

  describe('a nesting failure', () => {
    it('should be the same on repeated calls', () => {
      const expression = '-'.repeat(MAX_EXPRESSION_LENGTH - 1) + '1';

      expect(() => evaluate(expression, {})).toThrow(new Error(TOO_DEEP));
      expect(() => evaluate(expression, {})).toThrow(new Error(TOO_DEEP));
      expect(() => parseFormula(expression)).toThrow(new Error(TOO_DEEP));
    });

    it('should not be remembered when the caller had little stack left', () => {
      const expression = '((cachedNearLimit + 1) * 2)';
      const failures: unknown[] = [];

      runNearStackLimit(() => {
        try {
          evaluate(expression, { cachedNearLimit: 1 });
        } catch (error) {
          failures.push(error);
          throw error;
        }
      });

      expect(failures.length).toBeGreaterThan(0);
      expect(evaluate(expression, { cachedNearLimit: 1 })).toBe(4);
    });
  });
});

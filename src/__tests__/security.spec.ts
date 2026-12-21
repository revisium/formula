import { afterEach, describe, expect, it } from '@jest/globals';
import * as formula from '../index';
import {
  evaluate,
  evaluateWithContext,
  parseFormula,
  replaceDependencies,
  serializeAst,
  validateSyntax,
} from '../index';

const MAX_LENGTH = 10000;
const TOO_LONG = /exceeds the maximum length of 10000 characters/;
const TOO_DEEP = 'Expression is too deeply nested';

const PWN = '"globalThis.__pwned = true"';

function pwnedFlag(): unknown {
  return Reflect.get(globalThis, '__pwned');
}

function stringLiteralOfLength(length: number): string {
  return `"${'a'.repeat(length - 2)}"`;
}

function dataWithInheritedField(): Record<string, unknown> {
  return Object.create({ inherited: 'leak' }) as Record<string, unknown>;
}

describe('security', () => {
  describe('only built-in functions are callable', () => {
    afterEach(() => {
      Reflect.deleteProperty(globalThis, '__pwned');
    });

    it.each([
      ['context constructor', `constructor.constructor(${PWN})()`],
      ['string literal', `"".constructor.constructor(${PWN})()`],
      ['number literal', `(1).constructor.constructor(${PWN})()`],
      ['data field', `price.constructor.constructor(${PWN})()`],
      [
        'bracketed names',
        `["constructor"]["constructor"]["constructor"](${PWN})()`,
      ],
      ['built-in result', `upper("a").constructor.constructor(${PWN})()`],
      ['array method', `items["map"]["constructor"](${PWN})()`],
    ])('should not execute code reached through %s', (_name, payload) => {
      expect(() => evaluate(payload, { price: 1, items: [1] })).toThrow(
        "'expression' is not a function",
      );
      expect(pwnedFlag()).toBeUndefined();
    });

    it('should not execute code through evaluateWithContext', () => {
      expect(() =>
        evaluateWithContext(`price.constructor.constructor(${PWN})()`, {
          rootData: { price: 1 },
        }),
      ).toThrow("'expression' is not a function");
      expect(pwnedFlag()).toBeUndefined();
    });

    it.each(['constructor', 'hasOwnProperty', 'valueOf', '__proto__'])(
      'should not treat inherited %s as a built-in',
      (name) => {
        expect(() => evaluate(`${name}()`, {})).toThrow(
          `'${name}' is not a function`,
        );
      },
    );

    it('should reject a method call when data holds nothing callable', () => {
      expect(() => evaluate('a.b()', { a: { b: 1 } })).toThrow(
        "'expression' is not a function",
      );
    });

    it('should not invoke a function stored in nested data', () => {
      let invoked = false;
      const a = {
        b: () => {
          invoked = true;
        },
      };

      expect(() => evaluate('a.b()', { a })).toThrow(
        "'expression' is not a function",
      );
      expect(invoked).toBe(false);
    });

    it('should not invoke the result of a built-in call', () => {
      expect(() => evaluate('first(items)()', { items: [() => 1] })).toThrow(
        "'expression' is not a function",
      );
    });

    it('should resolve toString() to the built-in conversion', () => {
      expect(evaluate('toString()', {})).toBe('');
      expect(evaluate('toString(1)', {})).toBe('1');
    });

    it('should keep built-in names case-insensitive', () => {
      expect(evaluate('UPPER("a")', {})).toBe('A');
    });
  });

  describe('reads see only own properties', () => {
    it.each([
      ['identifier', 'constructor'],
      ['__proto__ identifier', '__proto__'],
      ['bracketed field', '["constructor"]'],
      ['property', 'x.constructor'],
      ['__proto__ property', 'x.__proto__'],
      ['string index', 'x["constructor"]'],
      ['computed string index', 'x["construct" + "or"]'],
      ['index coerced from an array', 'x[names]'],
      ['property of a string', 's.constructor'],
      ['method of a string', 's["slice"]'],
      ['method of an array', 'items["map"]'],
      ['missing root path', '/constructor'],
      ['root path property', '/x.constructor'],
      ['relative path', '../constructor'],
      ['relative path property', '../x.constructor'],
      ['missing context token', '@prev'],
    ])('should return undefined for inherited %s', (_name, expression) => {
      const context = {
        x: { a: 1 },
        '/x': { a: 1 },
        s: 'text',
        items: [1],
        names: ['constructor'],
      };

      expect(evaluate(expression, context)).toBeUndefined();
    });

    it('should not read inherited properties when mapping over an array', () => {
      expect(evaluate('items.constructor', { items: [{ a: 1 }] })).toEqual([
        undefined,
      ]);
    });

    it('should not read an inherited numeric index', () => {
      const x = Object.create({ 0: 'leak' }) as unknown;

      expect(evaluate('x[0]', { x })).toBeUndefined();
    });

    it.each(['/constructor', '../constructor', '/inherited', '../inherited'])(
      'should not resolve %s from inherited root data',
      (expression) => {
        expect(
          evaluateWithContext(expression, {
            rootData: dataWithInheritedField(),
            currentPath: 'items[0]',
          }),
        ).toBeUndefined();
      },
    );

    it('should not resolve a relative path through inherited properties', () => {
      expect(
        evaluateWithContext('../inherited', {
          rootData: { group: dataWithInheritedField() },
          currentPath: 'group.item',
        }),
      ).toBeUndefined();
    });

    it('should not resolve a relative path through an inherited array', () => {
      const rootData = Object.create({ rows: [{ name: 'leak' }] }) as Record<
        string,
        unknown
      >;

      expect(
        evaluateWithContext('../name', {
          rootData,
          currentPath: 'rows[0].item',
        }),
      ).toBeUndefined();
    });

    it('should not take replacements from inherited properties', () => {
      const { ast } = parseFormula('constructor + a');

      expect(serializeAst(replaceDependencies(ast, { a: 'b' }))).toBe(
        'constructor + b',
      );
    });

    it('should read own fields that share a name with inherited ones', () => {
      expect(
        evaluate('x.constructor + toString', {
          x: { constructor: 'own ' },
          toString: 'field',
        }),
      ).toBe('own field');
    });

    it('should keep own length and indexes of strings and arrays', () => {
      const context = { s: 'abc', items: [1, 2, 3] };

      expect(evaluate('s.length', context)).toBe(3);
      expect(evaluate('items["length"]', context)).toBe(3);
      expect(evaluate('s[0] + s[-1]', context)).toBe('ac');
      expect(evaluate('items[-1]', context)).toBe(3);
    });
  });

  describe('__proto__ data key', () => {
    const POLLUTED = '{"__proto__": {"injected": 1}}';

    function pollutedData(): Record<string, unknown> {
      return JSON.parse(POLLUTED) as Record<string, unknown>;
    }

    it('should not inject fields into evaluate', () => {
      expect(evaluate('injected', pollutedData())).toBeUndefined();
    });

    it('should not inject fields through root data', () => {
      expect(
        evaluateWithContext('injected', { rootData: pollutedData() }),
      ).toBeUndefined();
    });

    it('should not inject fields through item data', () => {
      expect(
        evaluateWithContext('injected', {
          rootData: {},
          itemData: pollutedData(),
        }),
      ).toBeUndefined();
    });

    it.each(['__proto__', '["__proto__"]', 'x.__proto__', 'x["__proto__"]'])(
      'should not be readable as %s',
      (expression) => {
        const context = { ...pollutedData(), x: pollutedData() };

        expect(evaluate(expression, context)).toBeUndefined();
      },
    );

    it('should leave Object.prototype untouched', () => {
      evaluate('injected', pollutedData());
      evaluateWithContext('/injected', { rootData: pollutedData() });

      expect(Reflect.get({}, 'injected')).toBeUndefined();
    });
  });

  describe('limits', () => {
    const tooLong = stringLiteralOfLength(MAX_LENGTH + 1);

    it('should export the length limit', () => {
      expect(formula).toHaveProperty('MAX_EXPRESSION_LENGTH', MAX_LENGTH);
    });

    it('should accept an expression of exactly the maximum length', () => {
      const expression = stringLiteralOfLength(MAX_LENGTH);

      expect(validateSyntax(expression)).toEqual({ isValid: true });
      expect(evaluate(expression, {})).toHaveLength(MAX_LENGTH - 2);
    });

    it('should reject a too long expression in parseFormula', () => {
      expect(() => parseFormula(tooLong)).toThrow(TOO_LONG);
    });

    it('should reject a too long expression in validateSyntax', () => {
      expect(validateSyntax(tooLong)).toEqual({
        isValid: false,
        error: expect.stringMatching(TOO_LONG),
      });
    });

    it('should reject a too long expression in evaluate', () => {
      expect(() => evaluate(tooLong, {})).toThrow(TOO_LONG);
    });

    it('should reject a too long expression in evaluateWithContext', () => {
      expect(() => evaluateWithContext(tooLong, { rootData: {} })).toThrow(
        TOO_LONG,
      );
    });

    describe.each([
      ['unary operators', '-'.repeat(MAX_LENGTH - 1) + '1'],
      ['parentheses', '('.repeat(4999) + '1' + ')'.repeat(4999)],
      ['unclosed parentheses', '('.repeat(MAX_LENGTH)],
    ])('deeply nested %s', (_name, expression) => {
      it('should be reported as invalid by validateSyntax', () => {
        expect(validateSyntax(expression)).toEqual({
          isValid: false,
          error: TOO_DEEP,
        });
      });

      it.each([
        ['parseFormula', () => parseFormula(expression)],
        ['evaluate', () => evaluate(expression, {})],
        [
          'evaluateWithContext',
          () => evaluateWithContext(expression, { rootData: {} }),
        ],
      ])('should throw a clear error from %s', (_fn, run) => {
        expect(run).toThrow(new Error(TOO_DEEP));
      });
    });

    it('should throw a clear error for a too long operator chain', () => {
      const chain = '1' + '+1'.repeat(4999);

      expect(() => evaluate(chain, {})).toThrow(new Error(TOO_DEEP));
    });

    it('should evaluate normally after a nesting failure', () => {
      expect(() => evaluate('-'.repeat(MAX_LENGTH), {})).toThrow();

      expect(evaluate('1 + 2', {})).toBe(3);
    });
  });
});

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { formulaSpec } from '../../formula-spec';
import { createRandom, pickFrom, type Random, randomInteger } from './random';

const TESTS_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

export function specificationExpressions(): string[] {
  const examples = [
    ...Object.values(formulaSpec.functions).flatMap((group) =>
      group.flatMap((fn) => fn.examples),
    ),
    ...formulaSpec.features.flatMap((feature) => feature.examples),
    ...formulaSpec.examples.map((example) => example.expression),
  ];
  return examples.flatMap((example) => [
    example,
    example.replace(/\/\/.*$/, ''),
  ]);
}

export function probeExpressions(): string[] {
  const path = `${TESTS_DIRECTORY}fixtures/probe-expressions.json`;
  return JSON.parse(readFileSync(path, 'utf8')) as string[];
}

/** Every string literal of every test file, formulas and other texts alike. */
export function testFileStrings(): string[] {
  const files = ['', 'support/'].flatMap((directory) =>
    readdirSync(TESTS_DIRECTORY + directory)
      .filter((name) => name.endsWith('.ts'))
      .map((name) => TESTS_DIRECTORY + directory + name),
  );
  return [...new Set(files.flatMap(stringLiteralsOf))];
}

function stringLiteralsOf(path: string): string[] {
  const literals: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) {
      literals.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  const text = readFileSync(path, 'utf8');
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.ES2022));
  return literals;
}

const IDENTIFIERS = [
  'a',
  'price',
  '_x1',
  'sum',
  'COUNT',
  'join',
  'trueish',
  'nullable',
  'false_',
  'parent',
  'root',
  'цена',
  'ǅ',
  'ʰ',
  '中文',
  'ª',
  '𝒳y',
  '𐐀',
];

/** Names of fields for formulas made of `generateExpressions`, and two that need brackets. */
export const FIELD_NAMES = [...IDENTIFIERS, 'unit-price', 'a b'];

const RARE_IDENTIFIERS = ['true', 'false', 'null', '1a', 'e\u0301', '٣', 'Ⅷ'];

const NUMBERS = [
  '0',
  '1',
  '007',
  '1.5',
  '0.10',
  '99999999999999999999',
  '1234567890123456789012345.678901234567890123456789',
  '9'.repeat(400),
];

const RARE_NUMBERS = ['1.', '.5', '1e3', '1.2.3', '1 .5', '-1'];

const STRINGS = [
  '"a"',
  "'a'",
  '""',
  "''",
  '"it\'s"',
  '\'say "hi"\'',
  String.raw`"a\"b"`,
  String.raw`'a\'b'`,
  String.raw`"a\\"`,
  String.raw`"\n"`,
  '"line\nbreak"',
  '"\\\n"',
  '"\\\u2028"',
  '"\\😀"',
  '"\ud800"',
  '"[*] {x} // ? :"',
];

const CONTEXT_PATHS = [
  'index',
  'parent',
  'root',
  'parent.index',
  'parent.parent.length',
  'root.index',
  'root.parent',
  'parent.root.index',
  'root.root.x',
  'parentx.y',
  'rootx.y',
  '1',
  'parent.1',
  'parent.true',
  'parent. x',
  'root .x',
  'parent.',
];

const SPACES = ['', '', '', '', '', ' ', ' ', '\n', '\t', '\0', '\u001f '];

const RARE_SPACES = ['\u00a0', '\u2028', '\ufeff', '\u007f'];

const BINARY_OPERATORS = [
  '||',
  '&&',
  '==',
  '!=',
  '>',
  '<',
  '>=',
  '<=',
  '+',
  '-',
  '*',
  '/',
  '%',
];

const MAX_DEPTH = 4;

class SyntaxExpressionGenerator {
  constructor(private readonly random: Random) {}

  expression(depth = 0): string {
    if (this.chance(0.12) && depth < MAX_DEPTH) {
      return this.tokens(
        this.expression(depth + 1),
        '?',
        this.expression(depth + 1),
        ':',
        this.expression(depth + 1),
      );
    }
    let result = this.unary(depth);
    while (this.chance(0.35)) {
      const operator = pickFrom(this.random, BINARY_OPERATORS);
      result = this.tokens(result, operator, this.unary(depth));
    }
    return result;
  }

  private unary(depth: number): string {
    let result = this.postfix(depth);
    while (this.chance(0.15)) {
      result = this.tokens(pickFrom(this.random, ['-', '!']), result);
    }
    return result;
  }

  private postfix(depth: number): string {
    let result = this.primary(depth);
    while (this.chance(0.3)) {
      result = this.tokens(result, ...this.postfixStep(depth + 1));
    }
    return result;
  }

  private postfixStep(depth: number): string[] {
    const steps: (() => string[])[] = [
      () => ['.', this.identifier()],
      () => ['[', '*', ']'],
      () => ['[', pickFrom(this.random, STRINGS), ']'],
      () => ['[', '-', '1', ']'],
      () => ['[', this.nested(depth), ']'],
      () => ['(', ...this.callArguments(depth), ')'],
      () => (this.chance(0.2) ? ['{', '*', '}'] : ['.', this.identifier()]),
    ];
    return pickFrom(this.random, steps)();
  }

  private callArguments(depth: number): string[] {
    const count = Math.floor(this.random() * 4);
    return Array.from({ length: count }, () => this.nested(depth)).flatMap(
      (argument, index) => (index === 0 ? [argument] : [',', argument]),
    );
  }

  private primary(depth: number): string {
    const primaries: (() => string)[] = [
      () => this.identifier(),
      () => this.identifier(),
      () => this.number(),
      () => pickFrom(this.random, STRINGS),
      () => pickFrom(this.random, ['true', 'false', 'null']),
      () => `/${this.pathName()}`,
      () => `${'../'.repeat(this.random() * 3 + 1)}${this.pathName()}`,
      () =>
        pickFrom(this.random, ['@', '#']) +
        pickFrom(this.random, CONTEXT_PATHS),
      () => this.tokens('[', pickFrom(this.random, STRINGS), ']'),
      () => this.tokens('(', this.nested(depth + 1), ')'),
    ];
    return pickFrom(this.random, primaries)();
  }

  private nested(depth: number): string {
    return depth < MAX_DEPTH ? this.expression(depth) : this.identifier();
  }

  private identifier(): string {
    const names = this.chance(0.02) ? RARE_IDENTIFIERS : IDENTIFIERS;
    return pickFrom(this.random, names);
  }

  private pathName(): string {
    return pickFrom(this.random, [...IDENTIFIERS, '1abc', '2', 'true']);
  }

  private number(): string {
    return pickFrom(this.random, this.chance(0.05) ? RARE_NUMBERS : NUMBERS);
  }

  private tokens(first: string, ...rest: string[]): string {
    return rest.reduce((text, token) => text + this.space() + token, first);
  }

  private space(): string {
    return pickFrom(this.random, this.chance(0.003) ? RARE_SPACES : SPACES);
  }

  private chance(probability: number): boolean {
    return this.random() < probability;
  }
}

export function* generateExpressions(
  seed: number,
  count: number,
): Generator<string> {
  const generator = new SyntaxExpressionGenerator(createRandom(seed));
  for (let i = 0; i < count; i++) {
    yield generator.expression();
  }
}

const STRINGS_AND_OPERATORS =
  /"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|[[{][\0- ]*\*|\*|%/g;

/** The same formulas with the products and remainders outside strings as powers. */
export function* withPowers(expressions: Iterable<string>): Generator<string> {
  for (const expression of expressions) {
    yield expression.replaceAll(STRINGS_AND_OPERATORS, (token) =>
      token === '*' || token === '%' ? '^' : token,
    );
  }
}

const INSERTED = [
  ...' \t\n\0"\'\\.,:?()[]{}*/%^+-!=<>&|@#_019aZя',
  '\u00a0',
  '\u0301',
  '٣',
  '𝒳',
  '😀',
  '\ud83d',
  '../',
  '{*}',
  '[*]',
  'true',
  'null',
  'parent.',
  'root.',
  '//',
];

type Mutation = (text: string, at: number, random: Random) => string;

const MUTATIONS: readonly Mutation[] = [
  (text, at) => text.slice(0, at) + text.slice(at + 1),
  (text, at) => text.slice(0, at + 1) + text.slice(at),
  (text, at) =>
    text.slice(0, at) +
    text.charAt(at + 1) +
    text.charAt(at) +
    text.slice(at + 2),
  (text, at, random) =>
    text.slice(0, at) + pickFrom(random, INSERTED) + text.slice(at),
];

export function* mutateExpressions(
  seed: number,
  count: number,
  originals: readonly string[],
): Generator<string> {
  const random = createRandom(seed);
  for (let i = 0; i < count; i++) {
    let text = pickFrom(random, originals);
    do {
      const at = Math.floor(random() * (text.length + 1));
      text = pickFrom(random, MUTATIONS)(text, at, random);
    } while (random() < 0.3);
    yield text;
  }
}

const MAX_TEXT_LENGTH = 10_000;

const TOKEN_ALPHABET = [
  ...INSERTED,
  ...BINARY_OPERATORS,
  ...STRINGS,
  ...NUMBERS,
  ...IDENTIFIERS,
];

type TextShape = (length: number, random: Random) => string;

const charactersBelow =
  (limit: number): TextShape =>
  (length, random) =>
    String.fromCharCode(
      ...Array.from({ length }, () => randomInteger(random, limit)),
    );

const tokenSoup: TextShape = (length, random) => {
  let text = '';
  while (text.length < length) {
    text += pickFrom(random, TOKEN_ALPHABET);
  }
  return text;
};

const repeatedFragment: TextShape = (length, random) => {
  const fragment = tokenSoup(1 + randomInteger(random, 6), random);
  const head = fragment.repeat(Math.ceil(length / fragment.length));
  return head + tokenSoup(randomInteger(random, 10), random);
};

const nestedBrackets: TextShape = (length, random) => {
  const [open, close] = pickFrom(random, [
    ['(', ')'],
    ['a[', ']'],
    ['f(1,', ')'],
    ['a?(', '):1'],
    ['1||1&&1==1<1+1*-(', ')'],
  ] as const);
  const depth = Math.floor(length / (open.length + close.length));
  const closed = randomInteger(random, 2) === 0 ? depth : depth - 1;
  return `${open.repeat(depth)}1${close.repeat(Math.max(closed, 0))}`;
};

const TEXT_SHAPES: readonly TextShape[] = [
  charactersBelow(0x80),
  charactersBelow(0x100),
  charactersBelow(0x10000),
  tokenSoup,
  tokenSoup,
  repeatedFragment,
  repeatedFragment,
  nestedBrackets,
];

/** Texts of any shape up to the length limit, half of them short. */
export function* hostileTexts(seed: number, count: number): Generator<string> {
  const random = createRandom(seed);
  for (let i = 0; i < count; i++) {
    const limit = random() < 0.5 ? 100 : MAX_TEXT_LENGTH;
    const length = randomInteger(random, limit + 1);
    yield pickFrom(random, TEXT_SHAPES)(length, random).slice(0, limit);
  }
}

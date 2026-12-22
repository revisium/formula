import { createRandom, pickFrom, randomInteger, type Random } from './random';

const NAMES = [
  ...['a', 'price', '_x1', 'sum', 'trueish', 'not_a', 'index', 'A1'],
  ...['`unit-price`', '`a b`', '`in`', '`a`', '`цена`', '`x.y`', '`q\\`r\\\\`'],
];
const RARE_NAMES = ['true', 'in', 'where', '1a', 'цена', '``', '`a', '`\\d`'];

const LITERALS = [
  ...['0', '1', '1.5', '0.10', '1e3', '2.5E-7', '9007199254740991'],
  ...['true', 'false', 'null', '""', "''", '"a"', `'say "hi"'`, `"it's"`],
  ...[String.raw`"\"\\\n\{\}\u{1F600}"`, '"[*] // ? :"', '"цена"'],
];
const RARE_LITERALS = [
  ...['007', '1.', '.5', '1abc', '1e999', '9'.repeat(400), '9007199254740992'],
  ...[String.raw`"\d"`, '"\n"', '"\ud800"', '"{}"', '"}"'],
];

const FUNCTIONS = ['sum', 'if', 'round', 'first', 'find', 'keys', 'nope'];
const OPERATORS = [
  ...['or', 'and', '==', '!=', '<', '<=', '>', '>='],
  ...['+', '-', '*', '/', '%', '^'],
];
const WORDS = ['@index', '@count', '@key', '@prev', '@next'];
const SPACES = ['', '', '', '', ' ', ' ', '\n', '\t\r'];
const RARE_SPACES = ['\u00a0', '\u2028', '\ufeff', '\0'];

const MAX_DEPTH = 4;

/** Writes anything the grammar allows, whether it makes sense or not, and rarely a bit more. */
class AnyFormulas {
  constructor(private readonly random: Random) {}

  expression(depth = 0): string {
    let text = this.prefixed(depth);
    while (this.chance(0.35)) {
      const operand = this.prefixed(depth);
      text += ` ${this.space()}${pickFrom(this.random, OPERATORS)} ${operand}`;
    }
    return text;
  }

  private prefixed(depth: number): string {
    const prefix = this.chance(0.15)
      ? pickFrom(this.random, ['-', 'not '])
      : '';
    return prefix + this.primary(depth);
  }

  private primary(depth: number): string {
    if (depth >= MAX_DEPTH) {
      return this.name();
    }
    return pickFrom(this.random, [
      () => this.path(depth),
      () => this.path(depth),
      () => this.path(depth),
      () => pickFrom(this.random, this.rarely(LITERALS, RARE_LITERALS)),
      () => this.template(depth),
      () => this.tokens('(', this.expression(depth + 1), ')'),
      () => this.tokens('(', this.expression(depth + 1), ')'),
      () => this.call(depth),
    ])();
  }

  private template(depth: number): string {
    const quote = pickFrom(this.random, ['"', "'"]);
    const value = this.tokens('{', this.expression(depth + 1), '}');
    return `${quote}a ${value}${this.chance(0.3) ? value : ' b'}${quote}`;
  }

  private call(depth: number): string {
    const args = Array.from({ length: randomInteger(this.random, 4) }, () =>
      this.expression(depth + 1),
    );
    return this.tokens(
      `${pickFrom(this.random, FUNCTIONS)}(`,
      args.join(`${this.space()},${this.space()}`),
      ')',
    );
  }

  private path(depth: number): string {
    let text = this.start();
    while (this.chance(0.4)) {
      text += this.space() + this.step(depth);
    }
    return text;
  }

  private start(): string {
    return pickFrom(this.random, [
      () => this.name(),
      () => this.name(),
      () => '@row',
      () => this.tokens('@parent', ...this.repeated('.', '@parent')),
      () =>
        this.tokens(
          ...this.repeated('@outer', '.'),
          pickFrom(this.random, WORDS),
        ),
      () => this.tokens('@referrers(', this.name(), '.', this.name(), ')'),
      () => {
        const link = this.tokens(this.name(), '.', this.name());
        return this.tokens('@referrers(', link, ',', this.name(), ')');
      },
    ])();
  }

  private repeated(...tokens: string[]): string[] {
    const count = randomInteger(this.random, 3);
    return Array.from({ length: count }, () => tokens).flat();
  }

  private step(depth: number): string {
    return pickFrom(this.random, [
      () => this.tokens('.', this.name()),
      () => this.tokens('.', this.name()),
      () => this.tokens('[', '*', ']'),
      () =>
        this.tokens(
          '[',
          pickFrom(this.random, ['0', '-1', '(-1)', '"k"']),
          ']',
        ),
      () => this.tokens('[', this.expression(depth + 1), ']'),
    ])();
  }

  private name(): string {
    return pickFrom(this.random, this.rarely(NAMES, RARE_NAMES));
  }

  private rarely(usual: string[], rare: string[]): string[] {
    return this.chance(0.02) ? rare : usual;
  }

  private tokens(...tokens: string[]): string {
    const [first = '', ...others] = tokens;
    return others.reduce((text, token) => text + this.space() + token, first);
  }

  private space(): string {
    return pickFrom(this.random, this.chance(0.002) ? RARE_SPACES : SPACES);
  }

  private chance(probability: number): boolean {
    return this.random() < probability;
  }
}

export function* anyFormulas(seed: number, count = Infinity) {
  const formulas = new AnyFormulas(createRandom(seed));
  for (let i = 0; i < count; i++) {
    yield formulas.expression();
  }
}

const FRAGMENTS = [
  ...' \t\n\0"\'`\\.,:?()[]{}*/%^+-!=<>&|@#_019aZя',
  ...['\u00a0', '😀', '\ud83d', '[*]', '"{', '}"', '@row.', '@outer.'],
  ...['@parent.', 'not ', 'null', 'if(', '\\u{'],
];

type Mutation = (text: string, at: number, random: Random) => string;

const MUTATIONS: readonly Mutation[] = [
  (text, at) => text.slice(0, at) + text.slice(at + 1),
  (text, at) => text.slice(0, at + 1) + text.slice(at),
  (text, at, random) =>
    text.slice(0, at) + pickFrom(random, FRAGMENTS) + text.slice(at),
];

/** A few characters lost, doubled or added. */
export function mutated(random: Random, original: string): string {
  let text = original;
  do {
    const at = randomInteger(random, text.length + 1);
    text = pickFrom(random, MUTATIONS)(text, at, random);
  } while (random() < 0.3);
  return text;
}

const LONGEST = 10_000;
const TOKENS = [...FRAGMENTS, ...OPERATORS, ...NAMES, ...LITERALS];

type Shape = (length: number, random: Random) => string;

const charactersBelow =
  (limit: number): Shape =>
  (length, random) =>
    String.fromCharCode(
      ...Array.from({ length }, () => randomInteger(random, limit)),
    );

const tokenSoup: Shape = (length, random) => {
  let text = '';
  while (text.length < length) {
    text += pickFrom(random, TOKENS);
  }
  return text;
};

const repeatedFragment: Shape = (length, random) => {
  const fragment = tokenSoup(1 + randomInteger(random, 6), random);
  return fragment.repeat(Math.ceil(length / fragment.length));
};

const nested: Shape = (length, random) => {
  const [open, close] = pickFrom(random, [
    ['(', ')'],
    ['a[', ']'],
    ['if(1,', ')'],
    ['"{', '}"'],
    ['-', ''],
    ['not ', ''],
    ['1 or 1 and 1 == 1 + 1 * -(', ')'],
  ] as const);
  const depth = Math.floor(length / (open.length + close.length));
  return `${open.repeat(depth)}1${close.repeat(depth)}`;
};

const SHAPES: readonly Shape[] = [
  charactersBelow(0x80),
  charactersBelow(0x10000),
  tokenSoup,
  repeatedFragment,
  repeatedFragment,
  nested,
];

/** Texts of any shape up to the length limit, half of them short. */
export function* hostileTexts(seed: number, count = Infinity) {
  const random = createRandom(seed);
  for (let i = 0; i < count; i++) {
    const longest = random() < 0.5 ? 100 : LONGEST;
    const length = randomInteger(random, longest + 1);
    yield pickFrom(random, SHAPES)(length, random).slice(0, longest);
  }
}

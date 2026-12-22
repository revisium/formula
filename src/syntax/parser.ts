import {
  constantOf,
  type ChainLink,
  type Node,
  type Origin,
  type PathStep,
  type Span,
  type WrittenStep,
} from './ast';
import { Failure } from './failure';
import { limitFailure, type FormulaLimits } from './limits';
import {
  readQuotedName,
  readWord,
  requireName,
  requireUnreserved,
} from './names';
import { Scanner, syntaxFailure } from './scanner';
import { isQuote, readTemplate } from './text-literal';
import { COMPARISON, LOOSEST, NEGATION, NOT, TIGHTNESS } from './tightness';

const NUMBER = /(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const CONTEXT_WORDS = /@[A-Za-z]*(?:[ \t\n\r]*\.[ \t\n\r]*@[A-Za-z]*)*/y;
const NEIGHBOURS: ReadonlyMap<string, -1 | 1> = new Map([
  ['@prev', -1],
  ['@next', 1],
]);
const POSITIONS: ReadonlySet<string> = new Set(['@index', '@count', '@key']);
const LONE_SURROGATE = /\p{Surrogate}/u;

const LITERALS: ReadonlyMap<string, boolean | null> = new Map([
  ['true', true],
  ['false', false],
  ['null', null],
]);

type WithoutSpan<Part> = Part extends Span ? Omit<Part, keyof Span> : never;

export function parseFormula(source: string, limits: FormulaLimits): Node {
  if (source.length > limits.sourceLength) {
    throw limitFailure('sourceLength', limits);
  }
  const surrogateAt = source.search(LONE_SURROGATE);
  if (surrogateAt >= 0) {
    throw syntaxFailure('Half of a character', surrogateAt);
  }
  return new Parser(source, limits).parse();
}

class Parser {
  private readonly scanner: Scanner;
  private depth = 0;
  private nodes = 0;

  constructor(
    source: string,
    private readonly limits: FormulaLimits,
  ) {
    this.scanner = new Scanner(source);
  }

  parse(): Node {
    if (this.scanner.next === '') {
      throw syntaxFailure('The formula is empty', 0);
    }
    const formula = this.chain(LOOSEST);
    if (this.scanner.next !== '') {
      throw this.scanner.unexpected('an operator or the end of the formula');
    }
    return formula;
  }

  /** One level of operators; the operands are of the tighter levels. */
  private chain(level: number): Node {
    if (level === NOT) {
      return this.not();
    }
    if (level === NEGATION) {
      return this.power();
    }
    const start = this.scanner.position;
    const first = this.chain(level + 1);
    const rest = this.links(level);
    return rest.length === 0
      ? first
      : this.node(start, { type: 'Chain', first, rest });
  }

  private links(level: number): ChainLink[] {
    const links: ChainLink[] = [];
    for (;;) {
      const at = this.scanner.position;
      const op = this.scanner.peekOperator();
      if (TIGHTNESS.get(op) !== level) {
        return links;
      }
      if (level === COMPARISON && links.length > 0) {
        const message = 'A comparison cannot be compared again';
        throw syntaxFailure(message, at, 'join two comparisons with `and`');
      }
      this.scanner.takeOperator(op);
      const operand = this.chain(level + 1);
      links.push({ op, at, end: this.scanner.lastTokenEnd, operand });
    }
  }

  private not(): Node {
    const start = this.scanner.position;
    if (!this.scanner.takeOperator('not')) {
      return this.chain(COMPARISON);
    }
    const operand = this.nested(() => this.not());
    return this.node(start, { type: 'Unary', op: 'not', operand });
  }

  private power(): Node {
    const start = this.scanner.position;
    const first = this.signed();
    const base = this.textFrom(start);
    const at = this.scanner.position;
    if (!this.scanner.takeOperator('^')) {
      return first;
    }
    const exponentStart = this.scanner.position;
    const operand = this.signed();
    const end = this.scanner.lastTokenEnd;
    const exponent = this.textFrom(exponentStart);
    if (base.startsWith('-')) {
      const negated = base.slice(1).trimStart();
      throw ambiguous(
        start,
        `(${base}) ^ ${exponent}`,
        `-(${negated} ^ ${exponent})`,
      );
    }
    if (this.scanner.takeOperator('^')) {
      const lastStart = this.scanner.position;
      this.signed();
      const last = this.textFrom(lastStart);
      throw ambiguous(
        start,
        `(${base} ^ ${exponent}) ^ ${last}`,
        `${base} ^ (${exponent} ^ ${last})`,
      );
    }
    const rest = [{ op: '^', at, end, operand }];
    return this.node(start, { type: 'Chain', first, rest });
  }

  private signed(): Node {
    const start = this.scanner.position;
    if (!this.scanner.takeOperator('-')) {
      return this.primary();
    }
    const operand = this.nested(() => this.signed());
    return this.node(start, { type: 'Unary', op: '-', operand });
  }

  private primary(): Node {
    const { scanner } = this;
    const start = scanner.position;
    if (isQuote(scanner.next)) {
      const parts = readTemplate(scanner, () => this.expression());
      const [value = '', ...others] = parts;
      return typeof value === 'string' && others.length === 0
        ? this.node(start, { type: 'Literal', kind: 'text', value })
        : this.node(start, { type: 'Template', parts });
    }
    const digits = scanner.match(NUMBER);
    if (digits !== undefined) {
      return this.number(digits, start);
    }
    if (scanner.take('(')) {
      const inner = this.expression();
      scanner.expectClosing(')', start);
      return inner;
    }
    return this.word(start) ?? this.path(start);
  }

  private number(digits: string, start: number): Node {
    this.scanner.requireGapAfterNumber();
    const value = Number(digits);
    const kind = /^\d+$/.test(digits) ? 'integer' : 'number';
    const isKept = kind === 'integer' ? Number.isSafeInteger : Number.isFinite;
    if (!isKept(value)) {
      const span = { start, end: this.scanner.lastTokenEnd };
      throw new Failure('invalid-value', 'The number is too large', { span });
    }
    return this.node(start, { type: 'Literal', kind, value });
  }

  /** A literal, a call, or a path that starts with a plain name. */
  private word(start: number): Node | undefined {
    const word = readWord(this.scanner);
    if (word === undefined) {
      return undefined;
    }
    const value = LITERALS.get(word);
    if (value !== undefined) {
      const kind = value === null ? 'null' : 'boolean';
      return this.node(start, { type: 'Literal', kind, value });
    }
    if (word === 'not') {
      const message = '`not` cannot follow another operator';
      throw syntaxFailure(message, start, 'write `(not …)`');
    }
    requireUnreserved(word, start);
    const openedAt = this.scanner.position;
    if (!this.scanner.take('(')) {
      return this.ownPath(start, word);
    }
    const args = this.args(openedAt);
    return this.node(start, { type: 'Call', name: word, args });
  }

  private args(openedAt: number): Node[] {
    if (this.scanner.take(')')) {
      return [];
    }
    const args: Node[] = [];
    do {
      args.push(this.expression());
    } while (this.scanner.take(','));
    this.scanner.expectClosing(')', openedAt);
    return args;
  }

  private path(start: number): Node {
    const name = readQuotedName(this.scanner);
    if (name !== undefined) {
      return this.ownPath(start, name);
    }
    const words = this.scanner.match(CONTEXT_WORDS);
    if (words === undefined) {
      throw this.scanner.unexpected('a value');
    }
    const origin = this.origin(words.split(/\s*\.\s*/), start);
    return this.node(start, { type: 'Path', origin, steps: this.steps() });
  }

  private ownPath(start: number, name: string): Node {
    const end = this.scanner.lastTokenEnd;
    const first: WrittenStep = { kind: 'field', name, start, end };
    const steps = [first, ...this.steps()];
    return this.node(start, { type: 'Path', origin: { kind: 'own' }, steps });
  }

  private origin(words: readonly string[], start: number): Origin {
    const last = words.at(-1) ?? '';
    const outer = words.length - 1;
    const isAfterOuter = words.slice(0, -1).every((word) => word === '@outer');
    if (words.every((word) => word === '@parent')) {
      return { kind: 'parent', levels: words.length };
    }
    if (isAfterOuter && NEIGHBOURS.has(last)) {
      const offset = NEIGHBOURS.get(last) as -1 | 1;
      return { kind: 'neighbour', outer, offset };
    }
    if (isAfterOuter && POSITIONS.has(last)) {
      const word = last.slice(1) as 'index' | 'count' | 'key';
      return { kind: 'position', outer, word };
    }
    if (outer === 0 && last === '@row') {
      return { kind: 'row' };
    }
    if (outer === 0 && last === '@referrers') {
      return this.referrers();
    }
    const span = { start, end: this.scanner.lastTokenEnd };
    const message = 'There is no such word with `@`';
    const hint =
      last === '@outer' ? 'write `@outer.@index` or such' : undefined;
    throw new Failure('unknown-context', message, { hint, span });
  }

  private referrers(): Origin {
    const { scanner } = this;
    const openedAt = scanner.position;
    if (!scanner.take('(')) {
      throw scanner.unexpected('`(` and a link such as `orders.customer`');
    }
    const table = requireName(scanner);
    const path: PathStep[] = [];
    while (path.length === 0 || scanner.next !== ')') {
      path.push(this.linkStep(openedAt));
    }
    scanner.take(')');
    return { kind: 'referrers', table, path };
  }

  private linkStep(openedAt: number): PathStep {
    this.count();
    if (this.scanner.take('[')) {
      this.scanner.expectClosing('*', openedAt);
      this.scanner.expectClosing(']', openedAt);
      return { kind: 'each' };
    }
    this.scanner.expectClosing('.', openedAt);
    return { kind: 'field', name: requireName(this.scanner) };
  }

  private steps(): WrittenStep[] {
    const steps: WrittenStep[] = [];
    for (;;) {
      const openedAt = this.scanner.position;
      if (this.scanner.take('.')) {
        const start = this.scanner.position;
        const name = requireName(this.scanner);
        const end = this.scanner.lastTokenEnd;
        steps.push({ kind: 'field', name, start, end });
      } else if (this.scanner.take('[')) {
        steps.push(this.bracketStep(openedAt));
      } else {
        return steps;
      }
      this.count();
    }
  }

  private bracketStep(start: number): WrittenStep {
    const inside = this.scanner.take('*') ? undefined : this.expression();
    this.scanner.expectClosing(']', start);
    const end = this.scanner.lastTokenEnd;
    return inside
      ? { kind: 'entry', at: constantOf(inside), inside, start, end }
      : { kind: 'each', start, end };
  }

  private expression(): Node {
    return this.nested(() => this.chain(LOOSEST));
  }

  private nested(parse: () => Node): Node {
    this.depth++;
    if (this.depth > this.limits.nestingDepth) {
      throw this.overLimit('nestingDepth');
    }
    const node = parse();
    this.depth--;
    return node;
  }

  private node(start: number, node: WithoutSpan<Node>): Node {
    this.count();
    return { ...node, start, end: this.scanner.lastTokenEnd };
  }

  private count(): void {
    this.nodes++;
    if (this.nodes > this.limits.treeNodes) {
      throw this.overLimit('treeNodes');
    }
  }

  private overLimit(limit: 'nestingDepth' | 'treeNodes'): Failure {
    const failure = limitFailure(limit, this.limits);
    const { position } = this.scanner;
    failure.locate({ start: position, end: position });
    return failure;
  }

  private textFrom(start: number): string {
    return this.scanner.source.slice(start, this.scanner.lastTokenEnd);
  }
}

function ambiguous(start: number, one: string, other: string): Failure {
  return syntaxFailure(
    'The order of `^` must be shown',
    start,
    `write \`${one}\` or \`${other}\``,
  );
}

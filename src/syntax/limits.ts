import { shorten } from '../base/visible';
import { Failure, invalidInput } from './failure';

export interface FormulaLimits {
  /** Characters of source text. */
  readonly sourceLength: number;
  /** Parentheses, brackets, calls, placeholders and prefix operators inside one another. */
  readonly nestingDepth: number;
  readonly treeNodes: number;
  /** Unicode characters of any text a formula produces. */
  readonly stringLength: number;
  /** Steps: a node computed, an item read, 16 characters built; slow ones count more. */
  readonly work: number;
  /** Steps of the place a formula is at, and of a place given to `rename`. */
  readonly fieldSegments: number;
  /** Places moved by one `rename`. */
  readonly moves: number;
}

export interface LimitOptions {
  readonly limits?: Partial<FormulaLimits>;
}

export const defaultLimits: FormulaLimits = Object.freeze({
  sourceLength: 10_000,
  nestingDepth: 64,
  treeNodes: 5_000,
  stringLength: 1_000_000,
  work: 1_000_000,
  fieldSegments: 64,
  moves: 10_000,
});

/** Nesting is parsed by recursion, so it is bounded for any caller. */
const DEEPEST_NESTING = 200;

/** A copy that is read once: a getter of the caller may answer in another way the next time. */
export function limitsOf(options: LimitOptions = {}): FormulaLimits {
  const { limits } = objectOf(options);
  if (limits === undefined) {
    return defaultLimits;
  }
  const given = { ...objectOf(limits) };
  for (const [name, value] of Object.entries(given)) {
    requireLimit(name, value);
  }
  return { ...defaultLimits, ...given };
}

function objectOf<Value>(value: Value | null): Value {
  if (typeof value !== 'object' || value === null) {
    throw invalidInput(
      'The options must look like `{ limits: { work: 1000 } }`',
    );
  }
  return value;
}

function requireLimit(name: string, value: number): void {
  if (!Object.hasOwn(defaultLimits, name)) {
    throw invalidInput(`There is no limit \`${shorten(name)}\``);
  }
  const highest =
    name === 'nestingDepth' ? DEEPEST_NESTING : Number.MAX_SAFE_INTEGER;
  if (!Number.isInteger(value) || value < 1 || value > highest) {
    throw invalidInput(
      `The limit \`${name}\` must be a whole number from 1 to ${highest}`,
    );
  }
}

export function limitFailure(
  name: keyof FormulaLimits,
  limits: FormulaLimits,
): Failure {
  return new Failure(
    'limit',
    `The formula exceeds the limit \`${name}\` of ${limits[name]}`,
  );
}

/** Steps charged for what takes as long as reading that many fields. */
export const SLOW_OPERATION = 10;

const CHARACTERS_READ_IN_STEP = 64;
const CHARACTERS_BUILT_IN_STEP = 16;

/** Takes the work done, in steps, and throws when there is more of it than allowed. */
export type Spend = (steps: number) => void;

/** What one check, evaluation or rename may still do. */
export class Budget {
  private remaining: number;

  constructor(readonly limits: FormulaLimits) {
    this.remaining = limits.work;
  }

  spend(steps: number): void {
    this.remaining -= steps;
    if (this.remaining < 0) {
      throw limitFailure('work', this.limits);
    }
  }

  /** For a native search or comparison. */
  spendOnText(characters: number): void {
    this.spend(Math.floor(characters / CHARACTERS_READ_IN_STEP));
  }

  /** For what looks at characters one by one, or builds a text of them. */
  spendOnCharacters(characters: number): void {
    this.spend(Math.floor(characters / CHARACTERS_BUILT_IN_STEP));
  }
}

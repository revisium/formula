import { MAX_BRACKET_NESTING } from '../syntax';
import { Failure } from './failure';

export interface FormulaLimits {
  /** Characters of source text. */
  readonly sourceLength: number;
  /** Brackets, call arguments and ternaries open around one place. */
  readonly nestingDepth: number;
  readonly treeNodes: number;
  /** Unicode characters of any text a formula produces. */
  readonly stringLength: number;
  /** Steps: a node visited, an item read, 64 characters read or 16 built; slow ones count more. */
  readonly work: number;
  /** Formulas `run` remembers. */
  readonly cachedFormulas: number;
  /** Characters of source text `run` remembers in total. */
  readonly cachedSource: number;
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
  cachedFormulas: 1_000,
  cachedSource: 400_000,
});

const HIGHEST: Partial<FormulaLimits> = { nestingDepth: MAX_BRACKET_NESTING };

export function limitsOf(options: LimitOptions | undefined): FormulaLimits {
  if (options === undefined) {
    return defaultLimits;
  }
  if (!isObject(options)) {
    throw new Failure('invalid-input', 'The options must be an object');
  }
  const { limits } = options;
  if (limits === undefined) {
    return defaultLimits;
  }
  if (!isObject(limits)) {
    throw new Failure('invalid-input', 'The limits must be an object');
  }
  return withDefaults(limits);
}

function isObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function withDefaults(limits: Partial<FormulaLimits>): FormulaLimits {
  const resolved = { ...defaultLimits };
  for (const [name, value] of Object.entries(limits)) {
    if (!isLimitName(name)) {
      throw new Failure('invalid-input', `There is no limit \`${name}\``);
    }
    const highest = HIGHEST[name] ?? Number.MAX_SAFE_INTEGER;
    if (!Number.isInteger(value) || value < 1 || value > highest) {
      throw new Failure(
        'invalid-input',
        `The limit \`${name}\` must be a whole number from 1 to ${highest}`,
      );
    }
    resolved[name] = value;
  }
  return resolved;
}

function isLimitName(name: string): name is keyof FormulaLimits {
  return Object.hasOwn(defaultLimits, name);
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

/** What one check or one evaluation may still do. */
export class Budget {
  private remaining: number;

  constructor(readonly limits: FormulaLimits) {
    this.remaining = limits.work;
  }

  get spent(): number {
    return this.limits.work - this.remaining;
  }

  spend(steps: number): void {
    this.remaining -= steps;
    if (this.remaining < 0) {
      throw limitFailure('work', this.limits);
    }
  }

  spendOnText(characters: number): void {
    this.spend(Math.floor(characters / CHARACTERS_READ_IN_STEP));
  }

  /** For what looks at characters one by one, or builds a text of them. */
  spendOnCharacters(characters: number): void {
    this.spend(Math.floor(characters / CHARACTERS_BUILT_IN_STEP));
  }
}

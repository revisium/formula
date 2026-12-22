import { Failure, invalidInput } from './failure';
import { shorten } from './visible';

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
  /** Formulas given to one `compileRow`. */
  readonly rowFormulas: number;
  /** Characters of all those formulas together, with their places. */
  readonly rowSourceLength: number;
  /** Values computed in one row. */
  readonly rowValues: number;
  /** Steps of all the formulas of a row together, in one check or evaluation. */
  readonly rowWork: number;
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
  rowFormulas: 1_000,
  rowSourceLength: 100_000,
  rowValues: 50_000,
  rowWork: 3_000_000,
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
  const subject = name.startsWith('row') ? 'row' : 'formula';
  return new Failure(
    'limit',
    `The ${subject} exceeds the limit \`${name}\` of ${limits[name]}`,
  );
}

import { limitFailure, type FormulaLimits } from './limits';

/** Steps charged for what takes as long as reading that many fields. */
export const SLOW_OPERATION = 10;

/** Steps charged for a failure that is not the end: the runtime keeps where each one was. */
export const STEPS_OF_FAILURE = 150;

const CHARACTERS_READ_IN_STEP = 64;
const CHARACTERS_BUILT_IN_STEP = 16;

/** Takes the work done, in steps, and throws when there is more of it than allowed. */
export type Spend = (steps: number) => void;

/** What one check, evaluation or rename may still do. */
export class Budget {
  private remaining: number;

  constructor(
    readonly limits: FormulaLimits,
    private readonly name: 'work' | 'rowWork' = 'work',
    private readonly allowed = limits[name],
  ) {
    this.remaining = allowed;
  }

  /** For one formula of a row: no more than is left for the row. */
  forFormula(): Budget {
    const allowed = Math.min(this.limits.work, this.remaining);
    return new Budget(this.limits, 'work', allowed);
  }

  get spent(): number {
    return this.allowed - this.remaining;
  }

  spend(steps: number): void {
    this.remaining -= steps;
    if (this.remaining < 0) {
      throw limitFailure(this.name, this.limits);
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

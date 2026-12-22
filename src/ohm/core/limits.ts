import { TOO_DEEP_MESSAGE } from '../../syntax';

export const MAX_EXPRESSION_LENGTH = 10000;

// The passes over the tree recurse. A fixed bound keeps the verdict on a formula
// independent of how much stack the caller happens to have left.
export const MAX_TREE_DEPTH = 2000;

export { TOO_DEEP_MESSAGE };

function findLengthError(expression: string): string | null {
  if (expression.length <= MAX_EXPRESSION_LENGTH) {
    return null;
  }

  return `Expression exceeds the maximum length of ${MAX_EXPRESSION_LENGTH} characters`;
}

export function findInputError(expression: string): string | null {
  const lengthError = findLengthError(expression);
  if (lengthError !== null) {
    return lengthError;
  }

  return expression.trim() ? null : 'Empty expression';
}

// Engines disagree on the error class (V8 and JavaScriptCore throw RangeError,
// SpiderMonkey throws InternalError), so the message is the common ground.
function isStackExhaustion(error: unknown): boolean {
  return (
    error instanceof Error &&
    /call stack size exceeded|too much recursion/i.test(error.message)
  );
}

export function rejectDeepNesting<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (isStackExhaustion(error)) {
      throw new Error(TOO_DEEP_MESSAGE);
    }
    throw error;
  }
}

export function isTooDeep(error: unknown): boolean {
  return error instanceof Error && error.message === TOO_DEEP_MESSAGE;
}

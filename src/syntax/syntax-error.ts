export const TOO_DEEP_MESSAGE = 'Expression is too deeply nested';

export class FormulaSyntaxError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
    this.name = 'FormulaSyntaxError';
  }
}

/** The text is well formed so far, but larger than the caller allows. */
export class FormulaSizeError extends FormulaSyntaxError {
  constructor(
    readonly limit: keyof SyntaxLimits,
    position: number,
  ) {
    super(TOO_DEEP_MESSAGE, position);
    this.name = 'FormulaSizeError';
  }
}

export interface SyntaxLimits {
  /** Open brackets and ternaries around one place. */
  readonly nestingDepth: number;
  readonly treeNodes: number;
}

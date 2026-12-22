import type { FunctionGroup } from './function-docs';

export interface OperatorSpec {
  readonly operator: string;
  readonly description: string;
}

export interface ExampleSpec {
  readonly expression: string;
  /** The value as JSON, or the reason code of what is wrong. */
  readonly result: string;
}

export interface FunctionSpec {
  readonly name: string;
  readonly signature: string;
  readonly description: string;
  /** What it gives. */
  readonly returnType: string;
  /** What it makes of null values. */
  readonly empty: string;
  readonly examples: readonly ExampleSpec[];
}

export interface FeatureSpec {
  readonly name: string;
  readonly description: string;
  readonly examples: readonly ExampleSpec[];
}

/** The language as plain data, for programs and models that write formulas. */
export interface FormulaSpec {
  readonly version: string;
  readonly description: string;
  readonly syntax: {
    readonly fieldReferences: readonly string[];
    readonly arithmeticOperators: readonly OperatorSpec[];
    readonly comparisonOperators: readonly OperatorSpec[];
    readonly logicalOperators: readonly OperatorSpec[];
    readonly texts: readonly string[];
    readonly contextWords: readonly OperatorSpec[];
    /** The operators of each line hold tighter than those of the line before. */
    readonly precedence: readonly string[];
  };
  readonly functions: Readonly<Record<FunctionGroup, readonly FunctionSpec[]>>;
  readonly features: readonly FeatureSpec[];
  readonly schemaUsage: {
    readonly structure: string;
    readonly fieldTypes: readonly string[];
    readonly rules: readonly string[];
  };
  /** What the examples are computed over. */
  readonly examples: {
    readonly row: Readonly<Record<string, unknown>>;
    /** Where the formula of the examples about an item is. */
    readonly field: string;
  };
}

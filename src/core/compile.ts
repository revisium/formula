import {
  check,
  evaluate,
  parse,
  type EvaluateOutcome,
  type TypedFormula,
} from './formula';
import { dependencies, type Read } from './dependencies';
import { Failure } from './failure';
import type { FormulaTree } from './formula-tree';
import type { LimitOptions } from './limits';
import { refusalOf, type Refusal } from './refusal';
import {
  isScalarKind,
  nameOfKind,
  type ScalarKind,
  type TypeSource,
  type ValueSource,
} from './types';

export interface CompileOptions extends LimitOptions {
  /** Where the object of the formula is, as for `fieldTypes`; tells the paths of the reads. */
  readonly currentPath?: string;
  /** The kind of value wanted: a formula that gives another one is refused. */
  readonly result?: ScalarKind;
}

/** A formula ready to be computed over any number of rows. */
export interface CompiledFormula {
  readonly tree: FormulaTree;
  /** `null` when the formula can give nothing but null. */
  readonly kind: ScalarKind | 'null';
  readonly nullable: boolean;
  readonly reads: readonly Read[];
  readonly evaluate: (
    values: ValueSource,
    options?: LimitOptions,
  ) => EvaluateOutcome;
}

export type CompileOutcome =
  | { readonly ok: true; readonly formula: CompiledFormula }
  | Refusal;

/** Reads a formula and checks it against the types of the fields, once for all the rows. */
export function compile(
  source: string,
  types: TypeSource,
  options?: CompileOptions,
): CompileOutcome {
  const parsed = parse(source, options);
  if (!parsed.ok) {
    return parsed;
  }
  const { tree } = parsed;
  const checked = check(tree, types, options);
  if (!checked.ok) {
    return checked;
  }
  const { typed } = checked;
  const read = dependencies(tree, options?.currentPath);
  if (!read.ok) {
    return read;
  }
  try {
    requireResult(typed, options?.result);
  } catch (thrown) {
    return refusalOf(thrown, source);
  }
  const formula: CompiledFormula = {
    tree,
    kind: typed.kind,
    nullable: typed.nullable,
    reads: read.reads,
    evaluate: (values, limits) => evaluate(typed, values, limits),
  };
  return { ok: true, formula: Object.freeze(formula) };
}

function requireResult(
  { kind }: TypedFormula,
  wanted: ScalarKind | undefined,
): void {
  if (wanted === undefined || kind === wanted) {
    return;
  }
  if (!isScalarKind(wanted)) {
    throw new Failure('invalid-input', 'There is no such kind of a result');
  }
  if (kind !== 'null') {
    const message = `The formula must give ${nameOfKind(wanted)}, not ${nameOfKind(kind)}`;
    throw new Failure('type-mismatch', message);
  }
}

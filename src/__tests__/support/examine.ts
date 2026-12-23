import { isDeepStrictEqual } from 'node:util';
import { parseFormula } from '../../syntax/parser';
import {
  check,
  defaultLimits,
  dependencies,
  fieldTypes,
  jsonValues,
  parse,
  pathText,
  placeSteps,
  print,
  rename,
  run,
  type Formula,
  type FormulaTree,
  type FormulaValue,
} from '../../index';
import type { Subject } from './random-row';

export type Verdict = 'syntax' | 'problem' | 'value' | 'null' | 'error';

const LIMITS = { work: 100_000, stringLength: 100_000 };

/** A formula written by the library may be longer than the author's. */
export const WIDE = { sourceLength: 1_000_000, treeNodes: 100_000 };

function assert(condition: boolean, what: string, details: unknown): void {
  if (!condition) {
    throw new Error(`${what}: ${JSON.stringify(details)}`);
  }
}

/** The tree without the places in the text. */
export function shapeOf(source: string): unknown {
  const root = parseFormula(source, { ...defaultLimits, ...WIDE });
  const withoutPlaces = (name: string, value: unknown) =>
    name === 'start' || name === 'end' ? undefined : value;
  return JSON.parse(JSON.stringify(withoutOperatorPlaces(root), withoutPlaces));
}

/** `at` is a place in a link of operators, but an expression in a step of a path. */
function withoutOperatorPlaces(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withoutOperatorPlaces);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) => name !== 'at' || !('op' in value))
      .map(([name, part]) => [name, withoutOperatorPlaces(part)]),
  );
}

function examinePrint({ source }: FormulaTree, printed: string): void {
  assert(
    isDeepStrictEqual(shapeOf(printed), shapeOf(source)),
    'print gives another formula',
    { source, printed },
  );
}

function examinePlaces(tree: FormulaTree, field: string): void {
  const found = dependencies(tree, field);
  const reads = found.ok ? found.reads : [];
  for (const { place = '' } of reads) {
    const steps = placeSteps(place);
    assert(
      steps !== undefined && pathText(steps) === place,
      'the steps of a place give another one',
      { source: tree.source, field, place, steps },
    );
  }
}

/** A path given to `rename` is bounded like any source, wide limits or not. */
const LONGEST_PATH = 9_000;

/** Everything read is moved one object deeper, and back again. */
function examineRename(tree: FormulaTree, field: string): void {
  const found = dependencies(tree, field);
  const reads = found.ok ? found.reads : [];
  assert(found.ok, 'dependencies refuses a tree', tree.source);
  const place = field.replaceAll(/\[(?:\d+|"[^"]*")\]/g, '[*]');
  const moved = [...new Set(reads.flatMap((read) => read.place ?? []))]
    .filter((from) => /^[^[]/.test(from) && !place.startsWith(from))
    .filter((from) => !from.endsWith('[*]') && from.length < LONGEST_PATH);
  const moves = moved.map((from) => ({ from, to: `${from}.\`it's\`` }));
  const limits = WIDE;
  const there = rename(tree, { field, moves }, { limits });
  const back = there.ok
    ? rename(
        there.tree,
        { field, moves: moves.map(({ from, to }) => ({ from: to, to: from })) },
        { limits },
      )
    : there;
  assert(
    back.ok && print(back.tree) === print(tree),
    'rename does not lead back',
    { source: tree.source, field, moves, there, back },
  );
}

function isOfKind(value: FormulaValue, { kind, nullable }: Formula): boolean {
  switch (kind) {
    case 'integer':
      return value === null ? nullable : Number.isSafeInteger(value);
    case 'number':
      return value === null ? nullable : Number.isFinite(value);
    case 'text':
      return value === null ? nullable : typeof value === 'string';
    case 'boolean':
      return value === null ? nullable : typeof value === 'boolean';
    case 'null':
      return value === null;
  }
}

/** Puts one formula through the whole core and asserts what must always hold. */
export function examine(
  source: string,
  { fields, field, row }: Subject,
  isFaithful = true,
): Verdict {
  const limits = LIMITS;
  const untyped = run(source, row, { field, limits });
  const parsed = parse(source);
  if (!parsed.ok) {
    assert(!untyped.ok, 'run accepts what parse refuses', source);
    return 'syntax';
  }
  examinePrint(parsed.tree, print(parsed.tree));
  examinePlaces(parsed.tree, field);
  examineRename(parsed.tree, field);
  const checked = check(parsed.tree, fieldTypes(fields, field));
  if (!checked.ok) {
    return 'problem';
  }
  const { formula } = checked;
  const values = jsonValues(row, field);
  const outcome = formula.evaluate(values, { limits });
  const details = { source, fields, field, row, outcome, untyped };
  if (!outcome.ok) {
    const isMismatch = outcome.reason === 'data-mismatch';
    assert(!isFaithful || !isMismatch, 'a declared kind is refused', details);
    return 'error';
  }
  if (isFaithful) {
    assert(isOfKind(outcome.value, formula), 'another kind', details);
    assert(
      !untyped.ok || Object.is(untyped.value, outcome.value),
      'typed and untyped values differ',
      details,
    );
  }
  return outcome.value === null ? 'null' : 'value';
}

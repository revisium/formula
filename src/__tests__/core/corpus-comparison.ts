import { parse, run, type RunOutcome } from '../../core';
import { evaluate, evaluateWithContext } from '../../index';
import type { ASTNode } from '../../syntax';
import { probeData, probeItemContext } from '../support/probe-data';

export const MODES = ['context', 'item', 'root'] as const;
export type Mode = (typeof MODES)[number];

export type OldOutcome =
  | { readonly gives: unknown }
  | { readonly throws: string };

export type Bucket = 'same' | 'explained' | 'unexplained';

export interface Comparison {
  readonly source: string;
  readonly mode: Mode;
  readonly old: OldOutcome;
  readonly current: RunOutcome;
  readonly bucket: Bucket;
  readonly rule?: string;
}

export function compare(source: string, mode: Mode): Comparison {
  const old = oldOutcomeOf(source, mode);
  const current = currentOutcomeOf(source, mode);
  const base = { source, mode, old, current };
  if (isSame(old, current)) {
    return { ...base, bucket: 'same' };
  }
  const rule = ruleOf(base);
  return rule
    ? { ...base, bucket: 'explained', rule }
    : { ...base, bucket: 'unexplained' };
}

function oldOutcomeOf(source: string, mode: Mode): OldOutcome {
  try {
    return { gives: oldValueOf(source, mode) };
  } catch (error) {
    return { throws: (error as Error).message };
  }
}

function oldValueOf(source: string, mode: Mode): unknown {
  switch (mode) {
    case 'context':
      return evaluate(source, probeData());
    case 'item':
      return evaluateWithContext(source, probeItemContext());
    case 'root':
      return evaluateWithContext(source, { rootData: probeData() });
  }
}

export function currentOutcomeOf(source: string, mode: Mode): RunOutcome {
  if (mode !== 'item') {
    return run(source, probeData());
  }
  const { rootData, ...position } = probeItemContext();
  return run(source, rootData, position as Parameters<typeof run>[2]);
}

function isSame(old: OldOutcome, current: RunOutcome): boolean {
  return 'gives' in old
    ? current.ok && Object.is(old.gives, current.value)
    : !current.ok;
}

type Difference = Pick<Comparison, 'source' | 'mode' | 'old' | 'current'>;

/** A rule applies only when the values or the formula itself show what it is about. */
function ruleOf(difference: Difference): string | undefined {
  const { source, old, current } = difference;
  if (current.ok) {
    return 'gives' in old
      ? ruleOfOtherValue(old.gives, current.value, source)
      : ruleOfNewAbility(source);
  }
  const { reason, message } = current;
  const fragment = /: `([^]*)`$/.exec(message)?.[1] ?? '';
  return ruleOfRefusal(reason, message, fragment, difference);
}

interface OtherValue {
  readonly old: unknown;
  readonly current: unknown;
  readonly source: string;
  readonly callsWith: (names: readonly string[], given?: number) => boolean;
}

/** The first rule whose traces are seen both in the formula and in the two values. */
const RULES_OF_OTHER_VALUES: Readonly<
  Record<string, (seen: OtherValue) => boolean>
> = {
  'minus zero is given as 0': ({ old, current }) =>
    Object.is(old, -0) && current === 0,
  'numbers are the same on every engine': ({ old, current, callsWith }) =>
    areNeighbours(old, current) && callsWith(['exp', 'pow', 'log', 'log10']),
  'round takes a half away from zero, on the decimal digits': ({
    current,
    callsWith,
  }) => callsWith(['round']) && typeof current === 'number',
  'min and max take a list': ({ old, callsWith }) =>
    Number.isNaN(old) && callsWith(['min', 'max'], 1),
  'min, max and avg of no items are null': ({ old, current, callsWith }) =>
    old === 0 && current === null && callsWith(['min', 'max', 'avg'], 1),
  'and, or take any number of values': ({ callsWith }) =>
    callsWith(['and', 'or'], 1) || callsWith(['and', 'or'], 3),
  'replace is literal, and empty text is not found': ({ callsWith }) =>
    callsWith(['replace'], 3),
  'a character is a Unicode code point': ({ source, callsWith }) =>
    callsWith(['length', 'left', 'right']) &&
    /[\u{10000}-\u{10ffff}]/u.test(source),
  'toboolean reads "false" as false': ({ old, current, callsWith }) =>
    old === true && current === false && callsWith(['toboolean']),
  'count skips null items': ({ old, current, callsWith }) =>
    Number(old) > Number(current) && callsWith(['count'], 1),
  '/name reads the root everywhere': ({ old, source }) =>
    (old === undefined || Number.isNaN(old) || old === 0) &&
    /(^|[(*/+]) ?\/\w/.test(source),
  'nothing there is null, not undefined': ({ old, current }) =>
    old === undefined && current === null,
};

function ruleOfOtherValue(
  old: unknown,
  current: unknown,
  source: string,
): string | undefined {
  const calls = callsOf(source);
  const callsWith: OtherValue['callsWith'] = (names, given) =>
    names.some((name) =>
      calls.get(name)?.some((count) => given === undefined || count === given),
    );
  const seen = { old, current, source, callsWith };
  return Object.entries(RULES_OF_OTHER_VALUES).find(([, applies]) =>
    applies(seen),
  )?.[0];
}

function areNeighbours(old: unknown, current: unknown): boolean {
  return (
    typeof old === 'number' &&
    typeof current === 'number' &&
    Math.abs(old - current) <= Math.abs(old) * 2 * Number.EPSILON
  );
}

function ruleOfNewAbility(source: string): string | undefined {
  return source.includes('{*}') || source.includes('{ * }')
    ? 'dictionary values can be read'
    : undefined;
}

function ruleOfRefusal(
  reason: string,
  message: string,
  fragment: string,
  { source, mode }: Difference,
): string | undefined {
  const seen = oldOutcomeOf(fragment, mode);
  const value = 'gives' in seen ? seen.gives : undefined;
  switch (reason) {
    case 'unknown-field':
      return ruleOfUnknownField(fragment, value, mode);
    case 'type-mismatch':
      return ruleOfMismatch(message, fragment, value);
    case 'not-scalar':
      return ruleOfManyValues(fragment, value);
    case 'arity':
      return callsOf(source).size > 0
        ? 'arguments are counted exactly'
        : undefined;
    case 'division-by-zero':
      return Number.isFinite(value)
        ? undefined
        : 'division by zero is an error';
    case 'non-finite':
      return Number.isFinite(value)
        ? undefined
        : 'a result that is not finite is an error';
    case 'invalid-value':
      return ruleOfInvalidValue(source);
    default:
      return undefined;
  }
}

function ruleOfManyValues(
  fragment: string,
  value: unknown,
): string | undefined {
  if (!isScalarValue(value)) {
    return 'a result is a single value';
  }
  return fragment.includes('[*][')
    ? 'an index after [*] is taken of every item'
    : undefined;
}

function ruleOfUnknownField(
  fragment: string,
  value: unknown,
  mode: Mode,
): string | undefined {
  if (fragment.startsWith('../')) {
    return '../ above the root is a problem';
  }
  if (/^[#@]/.test(fragment)) {
    return 'positions exist only inside a list, by their exact names';
  }
  if (value === undefined || value === null) {
    return 'a field that does not exist is a problem';
  }
  if (
    Array.isArray(value) &&
    value.every((item) => item === null || item === undefined)
  ) {
    return 'a field that does not exist is a problem';
  }
  const isOutside = mode === 'item' && currentOutcomeOf(fragment, 'root');
  return isOutside && (isOutside.ok || isOutside.reason === 'not-scalar')
    ? 'a bare name reads the current object only'
    : undefined;
}

const NAMES: Readonly<Record<string, string>> = {
  number: 'a number',
  string: 'text',
  boolean: 'a true/false value',
  object: 'an object',
};

/** The message says what kind was found: the old evaluator must have seen the same one. */
function ruleOfMismatch(
  message: string,
  fragment: string,
  value: unknown,
): string | undefined {
  if (fragment === 'null') {
    return 'null stands only where it has a meaning';
  }
  if (message.startsWith('The value in the data')) {
    return 'the items of a list are of one kind';
  }
  const name = Array.isArray(value) ? 'a list' : NAMES[typeof value];
  if (name === undefined || !message.includes(`this is ${name}`)) {
    return /\[\*\]/.test(fragment) ? 'lists are taken item by item' : undefined;
  }
  const isRead = /^(A field|An item|`\[)/.test(message);
  return isRead
    ? 'fields are read from objects, items from lists'
    : 'kinds are never converted';
}

function ruleOfInvalidValue(source: string): string | undefined {
  if (/tonumber|toboolean/i.test(source)) {
    return 'tonumber and toboolean read exact text only';
  }
  return /left|right|round|\[\d\.\d\]/.test(source)
    ? 'indexes, lengths and digits are whole numbers'
    : undefined;
}

function isScalarValue(value: unknown): boolean {
  return value !== undefined && value !== null && typeof value !== 'object';
}

/** The argument counts of every call, by function name. */
function callsOf(source: string): Map<string, number[]> {
  const calls = new Map<string, number[]>();
  const parsed = parse(source);
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) {
      return;
    }
    const node = value as ASTNode;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
      const name = node.callee.name.toLowerCase();
      calls.set(name, [...(calls.get(name) ?? []), node.arguments.length]);
    }
    Object.values(value).forEach(visit);
  };
  if (parsed.ok) {
    visit(parsed.tree.root);
  }
  return calls;
}

/** The example at a place deep enough for the paths and positions it shows. */
export function publishedOutcomeOf(source: string): RunOutcome {
  const atRoot = currentOutcomeOf(source, 'root');
  if (atRoot.ok || !/[#@]|\.\.\//.test(source)) {
    return atRoot;
  }
  return currentOutcomeOf(source, 'item');
}

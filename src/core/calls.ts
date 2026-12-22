import type { Expression } from './expression';
import { Failure } from './failure';
import type { Walk } from './program';
import type { Operation, Parameter, Signature } from './signature';
import {
  itemTypeOf,
  nameOfKind,
  NULL_TYPE,
  type ValueKind,
  type ValueType,
} from './types';

export interface MatchedCall {
  readonly signature: Signature;
  readonly type: ValueType;
  readonly isNullable: boolean;
  readonly walk: Walk | undefined;
}

/** Finds the signature the arguments fit, or says what is wrong with them. */
export function matchCall(
  { name, signatures }: Operation,
  given: readonly Expression[],
): MatchedCall {
  const fitting = signatures.filter((each) => fits(each, given));
  const [signature] = fitting;
  if (!signature) {
    throw mismatchOf(name, signatures, given);
  }
  const isNullable = isResultNullable(signature, given);
  return {
    signature,
    type: resultTypeOf(fitting, given, isNullable),
    isNullable,
    walk: signature.isItemWise ? commonWalkOf(given) : undefined,
  };
}

export function parameterAt(
  { parameters }: Signature,
  index: number,
): Parameter {
  return (parameters[index] ?? parameters.at(-1)) as Parameter;
}

function fits(signature: Signature, given: readonly Expression[]): boolean {
  return (
    hasArity(signature, given.length) &&
    given.every((argument, index) => accepts(signature, index, argument))
  );
}

function hasArity(signature: Signature, given: number): boolean {
  return (
    given >= fewestArguments(signature) && given <= mostArguments(signature)
  );
}

function accepts(
  signature: Signature,
  index: number,
  { node, type, walk }: Expression,
): boolean {
  const { kinds, isList, takesNull } = parameterAt(signature, index);
  if (node.type === 'NullLiteral') {
    return takesNull;
  }
  if (walk && !isList && !signature.isItemWise) {
    return false;
  }
  if (isList && !walk) {
    return isKindOf(['array'], type) && isKindOf(kinds, itemTypeOf(type));
  }
  return isKindOf(kinds, type);
}

/** What is always null in the data fits any kind; the literal `null` is another matter. */
function isKindOf(kinds: readonly ValueKind[], { kind }: ValueType): boolean {
  return kinds.length > 0 && (kind === 'null' || kinds.includes(kind));
}

/** Signatures that fit with different results only differ on what is always null. */
function resultTypeOf(
  fitting: readonly Signature[],
  given: readonly Expression[],
  isNullable: boolean,
): ValueType {
  const [list] = given;
  const result = fitting[0]?.result;
  if (result === 'item' && list) {
    return list.walk ? list.type : itemTypeOf(list.type);
  }
  const isDecided = fitting.every((each) => each.result === result);
  return isDecided && result && result !== 'item'
    ? { kind: result, nullable: isNullable }
    : NULL_TYPE;
}

function isResultNullable(
  { nullable, isItemWise }: Signature,
  given: readonly Expression[],
): boolean {
  const mayBeNull = ({ walk, isNullable }: Expression) =>
    walk && !isItemWise ? walk.isNullable : isNullable;
  switch (nullable) {
    case 'any-argument':
      return given.some(mayBeNull);
    case 'every-argument':
      return given.every(mayBeNull);
    case 'always':
      return true;
    case 'never':
      return false;
  }
}

function commonWalkOf(given: readonly Expression[]): Walk | undefined {
  let common: Walk | undefined;
  for (const { walk } of given) {
    if (common && walk && walk.path !== common.path) {
      const message = 'Values of two different lists cannot be paired';
      throw new Failure('mixed-collections', message);
    }
    common ??= walk;
  }
  return common;
}

/** Explains by the signature that comes closest: the one that takes the most arguments. */
function mismatchOf(
  name: string,
  signatures: readonly Signature[],
  given: readonly Expression[],
): Failure {
  const sized = signatures.filter((each) => hasArity(each, given.length));
  if (sized.length === 0) {
    return arityFailure(name, signatures, given.length);
  }
  const firstRefused = sized.map((each) =>
    given.findIndex((argument, index) => !accepts(each, index, argument)),
  );
  const refused = Math.max(...firstRefused);
  const closest = sized[firstRefused.indexOf(refused)] as Signature;
  const argument = given[refused] as Expression;
  return kindFailure(name, parameterAt(closest, refused), argument);
}

function arityFailure(
  name: string,
  signatures: readonly Signature[],
  given: number,
): Failure {
  const least = Math.min(...signatures.map(fewestArguments));
  const most = Math.max(...signatures.map(mostArguments));
  const taken = rangeOf(least, most);
  const message = `\`${name}\` takes ${taken}, not ${given}`;
  return new Failure('arity', message);
}

function fewestArguments({ parameters, optional }: Signature): number {
  return parameters.length - optional;
}

function mostArguments({ parameters, repeats }: Signature): number {
  return repeats ? Infinity : parameters.length;
}

function rangeOf(least: number, most: number): string {
  const noun = least === 1 && (most === 1 || most === Infinity) ? '' : 's';
  if (most === Infinity) {
    return `at least ${least} argument${noun}`;
  }
  return least === most
    ? `${least} argument${noun}`
    : `${least} to ${most} arguments`;
}

function kindFailure(
  name: string,
  parameter: Parameter,
  { type, walk, span }: Expression,
): Failure {
  const isPerItem = walk !== undefined;
  const isWholeList = parameter.isList && !isPerItem && type.kind === 'array';
  const givenKind = nameOfKind(isWholeList ? type.item().kind : type.kind);
  const given =
    parameter.isList && (isPerItem || isWholeList)
      ? `a list where an item is ${givenKind}`
      : givenKind;
  const message =
    isPerItem && !parameter.isList
      ? `\`${name}\` takes a single value, this is one for each item`
      : `\`${name}\` takes ${nameOfParameter(parameter)}, this is ${given}`;
  return new Failure('type-mismatch', message, span);
}

function nameOfParameter({ kinds, isList }: Parameter): string {
  const names = kinds.map(nameOfKind).join(' or ') || nameOfKind('null');
  if (!isList) {
    return names;
  }
  const isAnyItem = kinds.includes('object');
  return isAnyItem ? nameOfKind('array') : `a list where an item is ${names}`;
}

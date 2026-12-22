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

function hasArity(
  { parameters, optional, repeats }: Signature,
  given: number,
): boolean {
  const isEnough = given >= parameters.length - optional;
  return isEnough && (repeats || given <= parameters.length);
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
  const results = new Set(fitting.map(({ result }) => result));
  const [result] = results;
  const [list] = given;
  if (result === 'item' && list) {
    return list.walk ? list.type : itemTypeOf(list.type);
  }
  return result === undefined || result === 'item' || results.size > 1
    ? NULL_TYPE
    : { kind: result, nullable: isNullable };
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
  const walks = given.flatMap(({ walk }) => walk ?? []);
  const [walk] = walks;
  if (walks.some(({ path }) => path !== walk?.path)) {
    const message = 'Values of two different lists cannot be paired';
    throw new Failure('mixed-collections', message);
  }
  return walk;
}

/** Explains by the signature that comes closest: the one that takes the most arguments. */
function mismatchOf(
  name: string,
  signatures: readonly Signature[],
  given: readonly Expression[],
): Failure {
  const sized = signatures.filter((each) => hasArity(each, given.length));
  if (sized.length === 0) {
    return arityFailure(name, signatures[0] as Signature, given.length);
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
  { parameters, optional, repeats }: Signature,
  given: number,
): Failure {
  const most = parameters.length;
  const least = most - optional;
  const range = optional > 0 ? `${least} to ${most}` : `${least}`;
  const taken = repeats ? `at least ${least}` : range;
  const message = `\`${name}\` takes ${taken} argument(s), not ${given}`;
  return new Failure('arity', message);
}

function kindFailure(
  name: string,
  { kinds, isList }: Parameter,
  { type, walk, span }: Expression,
): Failure {
  const isPerItem = walk !== undefined;
  const isWholeList = isList && !isPerItem && type.kind === 'array';
  const itemType = isWholeList ? type.item() : type;
  const taken = kinds.map(nameOfKind).join(' or ') || nameOfKind('null');
  const given = nameOfKind(itemType.kind);

  let message = `\`${name}\` takes ${taken}, this is ${given}`;
  if (isList) {
    const isListGiven = isPerItem || isWholeList;
    message =
      `\`${name}\` takes a list where an item is ${taken}, ` +
      (isListGiven ? `here it is ${given}` : `this is ${given}`);
  } else if (isPerItem) {
    message = `\`${name}\` takes a single value, this is one for each item`;
  }
  return new Failure('type-mismatch', message, span);
}

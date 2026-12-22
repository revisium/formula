import type { Operation, Parameter, Signature, ScalarKind } from '../core';

const NAMES: Readonly<Record<string, string>> = { string: 'text' };

/** `round(number, number?)`, as the function table has it. */
export function signatureText({ name, signatures }: Operation): string {
  const texts = signatures.map(
    (signature) => `${name}(${parametersText(signature, signatures)})`,
  );
  return [...new Set(texts)].join(' or ');
}

function parametersText(
  { parameters, optional, repeats }: Signature,
  all: readonly Signature[],
): string {
  const texts = parameters.map((parameter, index) => {
    const isOptional = index >= parameters.length - optional;
    const kinds = kindsAt(index, all, parameter);
    const taken = parameter.isList ? `list of ${kinds}` : kinds;
    return isOptional ? `${taken}?` : taken;
  });
  return [...texts, ...(repeats ? ['...'] : [])].join(', ');
}

/** A function of any one kind has a signature for each: they read as one. */
function kindsAt(
  index: number,
  all: readonly Signature[],
  { kinds, isList }: Parameter,
): string {
  const isForAnyKind =
    all.length > 2 &&
    new Set(all.map(({ parameters }) => parameters[index]?.kinds[0])).size > 1;
  if (isForAnyKind || kinds.length > 3) {
    return 'any';
  }
  return kinds.length > 1 && !isList
    ? 'value'
    : kinds.map((kind) => NAMES[kind] ?? kind).join(' or ');
}

export type ReturnType = ScalarKind | 'any';

export function returnTypeOf({ signatures }: Operation): ReturnType {
  const [first, ...others] = new Set(signatures.map(({ result }) => result));
  return !first || first === 'item' || others.length > 0 ? 'any' : first;
}

const NULL_RULES: Readonly<Record<Signature['nullable'], string>> = {
  'any-argument': 'null when any argument is null',
  'every-argument': 'null when every argument is null',
  always: 'null when there is nothing to take',
  never: 'never null',
};

/** What a function makes of empty values. */
export function nullRuleOf({ signatures }: Operation): string {
  const rules = new Set(signatures.map(({ nullable }) => nullable));
  return [...rules].map((rule) => NULL_RULES[rule]).join('; ');
}

import { expect } from '@jest/globals';
import {
  compile,
  dependencies,
  jsonValues,
  parse,
  pathText,
  type ParseOutcome,
  type PathStep,
  type Read,
  type TypeSource,
  type ValuesOptions,
} from '../../index';

function stepsOf(place: string): readonly PathStep[] {
  const { tree } = parse(place) as Extract<ParseOutcome, { ok: true }>;
  const [read] = (dependencies(tree) as { reads: readonly Read[] }).reads;
  return (read as Read).steps;
}

/** What is in the row at a place of the schema, by path. */
export function valuesAt(
  place: string,
  row: unknown,
): [path: string, value: unknown][] {
  return valuesAlong(stepsOf(place), row, []);
}

function valuesAlong(
  [step, ...rest]: readonly PathStep[],
  value: unknown,
  taken: readonly PathStep[],
): [path: string, value: unknown][] {
  if (!step) {
    return [[pathText(taken), value]];
  }
  const container = value as Readonly<Record<string, unknown>>;
  if (step.kind === 'field') {
    return valuesAlong(rest, container[step.name], [...taken, step]);
  }
  return Object.keys(container).flatMap((key) => {
    const at = Array.isArray(container) ? Number(key) : key;
    const entry = { kind: 'entry', at } as const;
    return valuesAlong(rest, container[key], [...taken, entry]);
  });
}

/** Each value of the finished row is what its formula gives by itself over that row. */
export function expectValuesOfFormulas(
  sources: Readonly<Record<string, string>>,
  typesAt: (place: string) => TypeSource,
  row: unknown,
  options?: ValuesOptions,
): void {
  for (const [place, source] of Object.entries(sources)) {
    const compiled = compile(source, typesAt(place));
    for (const [path, value] of valuesAt(place, row)) {
      const outcome =
        compiled.ok &&
        compiled.formula.evaluate(jsonValues(row, path, options));

      expect({ sources, path, outcome }).toEqual({
        sources,
        path,
        outcome: { ok: true, value },
      });
    }
  }
}

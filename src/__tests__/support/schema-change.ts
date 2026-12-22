import {
  matchesPath,
  pathText,
  type FieldDescription,
  type FieldMove,
  type PathStep,
} from '../../core';
import { isList, type Data, type Fields } from './core-fuzz';
import { pickFrom, randomInteger, type Random } from './random';

const NEW_NAMES = [
  'renamed',
  'unit-price',
  'x y',
  'a.b',
  'a[0]',
  'q"r',
  'back\\slash',
  "it's",
  'true',
  '1st',
  '',
  'constructor',
  '/root',
  'имя',
  '𐐀',
];

const BOX = 'box';

type Transformation = (value: unknown) => unknown;

/** The same fields under other names or one object deeper, and how to carry a row over. */
export interface SchemaTransformation {
  readonly fields: Fields;
  readonly moves: readonly FieldMove[];
  readonly carry: (row: Data) => Data;
}

export function transformSchema(
  random: Random,
  fields: Fields,
): SchemaTransformation {
  const moves: FieldMove[] = [];
  const [described, carry] = transformObject(random, fields, [], [], moves);
  return { fields: described, moves, carry: carry as (row: Data) => Data };
}

function transform(
  random: Random,
  description: FieldDescription,
  from: readonly PathStep[],
  to: readonly PathStep[],
  moves: FieldMove[],
): [FieldDescription, Transformation] {
  if (typeof description === 'string') {
    return [description, (value) => value];
  }
  if (isList(description)) {
    const items: PathStep = { kind: 'items' };
    const [item, carry] = transform(
      random,
      description[0],
      [...from, items],
      [...to, items],
      moves,
    );
    return [[item], (list) => (Array.isArray(list) ? list.map(carry) : list)];
  }
  const values = description['{*}'];
  if (values !== undefined) {
    const step: PathStep = { kind: 'values' };
    const [value, carry] = transform(
      random,
      values,
      [...from, step],
      [...to, step],
      moves,
    );
    return [
      { '{*}': value },
      ifObject((d) => mapEntries(d, (k, v) => [k, carry(v)])),
    ];
  }
  return transformObject(random, description as Fields, from, to, moves);
}

function transformObject(
  random: Random,
  fields: Fields,
  from: readonly PathStep[],
  to: readonly PathStep[],
  moves: FieldMove[],
): [Fields, Transformation] {
  const names = newNames(random, Object.keys(fields));
  const boxed = new Set([...names.values()].filter(() => random() < 0.15));
  const described: [string, FieldDescription][] = [];
  const carries = new Map<string, Transformation>();
  for (const [name, field] of Object.entries(fields)) {
    const newName = names.get(name) as string;
    const steps = boxed.has(newName) ? [BOX, newName] : [newName];
    const own = [...from, { kind: 'field', name } as const];
    const moved = [
      ...to,
      ...steps.map((each) => ({ kind: 'field', name: each }) as const),
    ];
    if (pathText(own) !== pathText(moved)) {
      moves.push({ from: pathText(own), to: pathText(moved) });
    }
    const [description, carry] = transform(random, field, own, moved, moves);
    described.push([newName, description]);
    carries.set(name, carry);
  }
  const inBox = <Value>(entries: readonly (readonly [string, Value])[]) =>
    Object.fromEntries<Value | Record<string, Value>>([
      ...entries.filter(([name]) => !boxed.has(name)),
      [BOX, Object.fromEntries(entries.filter(([name]) => boxed.has(name)))],
    ]);
  return [
    inBox(described) as Fields,
    ifObject((object) =>
      inBox(
        Object.entries(object).map(
          ([name, value]) =>
            [names.get(name) ?? name, carries.get(name)?.(value)] as const,
        ),
      ),
    ),
  ];
}

/** Some fields keep their name, some take the name of another one. */
function newNames(random: Random, names: string[]): Map<string, string> {
  const taken = new Set<string>();
  return new Map(
    names.map((name) => {
      const wanted = pickFrom(random, [
        name,
        pickFrom(random, NEW_NAMES),
        pickFrom(random, names),
      ]);
      let newName = wanted;
      while (taken.has(newName) || newName === BOX) {
        newName = `${wanted}${randomInteger(random, 100)}`;
      }
      taken.add(newName);
      return [name, newName];
    }),
  );
}

function ifObject(carry: (object: Data) => unknown): Transformation {
  return (value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? carry(value as Data)
      : value;
}

function mapEntries(
  object: Data,
  change: (name: string, value: unknown) => [string, unknown],
): Data {
  return Object.fromEntries(
    Object.entries(object).map(([name, value]) => change(name, value)),
  );
}

/** The row without any single value that no path of the given ones covers. */
export function keepOnly(paths: readonly string[], row: Data): Data {
  const keep = (value: unknown, steps: readonly PathStep[]): unknown => {
    const isCovered = steps.some((_, index) =>
      paths.some((path) =>
        matchesPath(pathText(steps.slice(0, index + 1)), path),
      ),
    );
    if (isCovered) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item, index) =>
        keep(item, [...steps, { kind: 'index', index }]),
      );
    }
    if (typeof value === 'object' && value !== null) {
      return mapEntries(value as Data, (name, part) => [
        name,
        keep(part, [...steps, { kind: 'field', name }]),
      ]);
    }
    return null;
  };
  return keep(row, []) as Data;
}

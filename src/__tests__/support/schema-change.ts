import { parsePath } from '../../context/surroundings';
import {
  pathText,
  type FieldDescription,
  type FieldMove,
  type PathStep,
} from '../../index';
import { pickFrom, randomInteger, type Random } from './random';
import { isList, type Data, type Fields } from './random-row';

const NEW_NAMES = [
  ...['renamed', 'unit-price', 'x y', 'a.b', 'a[0]', 'q`r', 'back\\slash'],
  ...["it's", 'true', '1st', 'constructor', '@row', 'имя', '😀'],
];

const BOX = 'box';

type Steps = readonly PathStep[];

/** The same fields under other names or one object deeper, and how to carry a row over. */
export interface SchemaTransformation {
  readonly moves: readonly FieldMove[];
  readonly carry: (row: Data) => Data;
  readonly carryPath: (field: string) => string;
}

interface Renamed {
  readonly from: Steps;
  readonly to: Steps;
}

const EACH: PathStep = { kind: 'each' };
const fieldStep = (name: string): PathStep => ({ kind: 'field', name });

const placeOf = (steps: Steps) =>
  steps.map((step) => (step.kind === 'field' ? step : EACH));

export function transformSchema(
  random: Random,
  fields: Fields,
): SchemaTransformation {
  const renamed = new Map<string, Renamed>();
  addMoves(random, fields, { from: [], to: [] }, renamed);

  /** Where a path of the data leads after the change. */
  const carrySteps = (steps: Steps): Steps => {
    for (let length = steps.length; length > 0; length--) {
      const found = renamed.get(pathText(placeOf(steps.slice(0, length))));
      if (found) {
        const entries = steps.filter(({ kind }) => kind !== 'field').values();
        const to = [...found.to, ...steps.slice(length)];
        return to.map((step) =>
          step.kind === 'field' ? step : (entries.next().value ?? step),
        );
      }
    }
    return steps;
  };

  return {
    moves: [...renamed.values()]
      .map(({ from, to }) => ({ from: pathText(from), to: pathText(to) }))
      .filter(({ from, to }) => from !== to),
    carry: (row) => carryRow(row, carrySteps),
    carryPath: (field) => pathText(carrySteps(parsePath(field))),
  };
}

function addMoves(
  random: Random,
  description: FieldDescription,
  { from, to }: Renamed,
  renamed: Map<string, Renamed>,
): void {
  if (typeof description === 'string') {
    return;
  }
  const { '?': present, '[*]': values } = description as Fields;
  const item = isList(description) ? description[0] : values;
  if (present !== undefined || item !== undefined) {
    const step = present === undefined ? [EACH] : [];
    const inside = { from: [...from, ...step], to: [...to, ...step] };
    addMoves(random, (present ?? item) as FieldDescription, inside, renamed);
    return;
  }
  const taken = new Set([BOX]);
  for (const [name, field] of Object.entries(description)) {
    const newName = freeName(random, Object.keys(description), name, taken);
    const box = random() < 0.15 ? [fieldStep(BOX)] : [];
    const own = {
      from: [...from, fieldStep(name)],
      to: [...to, ...box, fieldStep(newName)],
    };
    renamed.set(pathText(own.from), own);
    addMoves(random, field, own, renamed);
  }
}

/** Some fields keep their name, some take the name of another one. */
function freeName(
  random: Random,
  names: string[],
  name: string,
  taken: Set<string>,
): string {
  const wanted = pickFrom(random, [
    name,
    pickFrom(random, NEW_NAMES),
    pickFrom(random, names),
  ]);
  let free = wanted;
  while (taken.has(free)) {
    free = `${wanted}${randomInteger(random, 100)}`;
  }
  taken.add(free);
  return free;
}

type Containers = Record<string | number, unknown>;

function carryRow(row: Data, carrySteps: (steps: Steps) => Steps): Data {
  const carried: Data = {};
  const put = (steps: Steps, value: unknown) => {
    let object: Containers = carried;
    steps.forEach((step, index) => {
      const key = keyOf(step);
      if (index === steps.length - 1) {
        object[key] = value;
        return;
      }
      object[key] ??= {};
      object = object[key] as Containers;
    });
  };
  const carry = (value: unknown, steps: Steps): void => {
    if (steps.length > 0) {
      const empty = Array.isArray(value) ? [] : {};
      const isContainer = typeof value === 'object' && value !== null;
      put(carrySteps(steps), isContainer ? empty : value);
    }
    for (const [step, part] of partsOf(value)) {
      carry(part, [...steps, step]);
    }
  };
  carry(row, []);
  return carried;
}

function keyOf(step: PathStep): string {
  if (step.kind === 'field') {
    return step.name;
  }
  return step.kind === 'entry' ? String(step.at ?? '') : '';
}

const KEYS_OF_DATA = /^(?:k|b|10|a key)$/;

/** Only a dictionary of `random-row` has such keys. */
function partsOf(value: unknown): [PathStep, unknown][] {
  if (Array.isArray(value)) {
    return value.map((item, at) => [{ kind: 'entry', at }, item]);
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).map(([name, part]) => [
    KEYS_OF_DATA.test(name) ? { kind: 'entry', at: name } : fieldStep(name),
    part,
  ]);
}

/** The row without any single value that no path of the given ones covers. */
export function keepOnly(paths: readonly string[], row: Data): Data {
  const kept = paths.map((path) => parsePath(path));
  const isCovered = (steps: Steps) =>
    kept.some(
      (path) =>
        path.length <= steps.length &&
        path.every((step, index) => matches(steps[index] as PathStep, step)),
    );
  const keep = (value: unknown, steps: Steps): unknown => {
    if (isCovered(steps)) {
      return value;
    }
    const parts = partsOf(value);
    if (Array.isArray(value)) {
      return parts.map(([step, part]) => keep(part, [...steps, step]));
    }
    return typeof value === 'object' && value !== null
      ? Object.fromEntries(
          parts.map(([step, part]) => [
            keyOf(step),
            keep(part, [...steps, step]),
          ]),
        )
      : null;
  };
  return keep(row, []) as Data;
}

/** An index from the end stands for any item. */
function matches(step: PathStep, wanted: PathStep): boolean {
  const isAny =
    wanted.kind === 'each' ||
    (wanted.kind === 'entry' &&
      (typeof wanted.at === 'number' ? wanted.at < 0 : wanted.at === null));
  return isAny
    ? step.kind !== 'field'
    : step.kind === wanted.kind && keyOf(step) === keyOf(wanted);
}

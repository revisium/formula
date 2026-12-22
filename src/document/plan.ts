import type { Budget } from '../base/budget';
import type { ValueKind } from '../values/kinds';
import type { exitsOf } from '../context/reads';
import type { Surroundings } from '../context/surroundings';
import type { Compute, Formula } from '../formula/compile';
import { orderOf } from './order';

/** A formula with where it is in the schema. */
export interface PlacedFormula {
  readonly place: string;
  readonly around: Surroundings;
  /** What each step of the place goes into: an object, a list or a dictionary. */
  readonly containers: readonly (ValueKind | undefined)[];
  readonly formula: Formula;
  readonly compute: Compute;
  /** Names the place in a row where a read first leaves it, by where the read is written. */
  readonly exits: ReturnType<typeof exitsOf>;
}

/** One computed field reads another one, or itself. */
export interface ComputedRead {
  readonly from: PlacedFormula;
  readonly to: PlacedFormula;
  /** In how many lists and dictionaries around the reader the read stays in the same item. */
  readonly shared: number;
  /** Which neighbour of the item it goes to in the next list, when it goes to one. */
  readonly shift: -1 | 1 | undefined;
  /** Where it is written. */
  readonly start: number;
  readonly end: number;
}

/** Computes some formulas for one item after another, as a running total needs. */
export interface Loop {
  /** How many steps from the row lead to the list, in the place of every formula inside. */
  readonly depth: number;
  readonly isBackward: boolean;
  readonly body: Plan;
}

/** Formulas to compute, each for all of its items at once, and loops: each after what it reads. */
export type Plan = readonly (PlacedFormula | Loop)[];

type Formulas = readonly PlacedFormula[];
type Reads = readonly ComputedRead[];

export class Planner {
  /** The reads that lead from a field back to it, for each group that has no order. */
  readonly circles: Reads[] = [];

  constructor(private readonly budget: Budget) {}

  planOf(formulas: Formulas, reads: Reads): Plan {
    this.budget.spend(formulas.length + reads.length);
    const readsBy = byReader(reads);
    return groupsOf(formulas, readsBy).flatMap((group) => {
      const members = new Set(group);
      const mutual = group
        .flatMap((reader) => readsBy.get(reader) ?? [])
        .filter(({ to }) => members.has(to));
      return mutual.length === 0 ? group : this.loopOver(group, mutual);
    });
  }

  /**
   * When some reads go one way along a list and all the others stay in its item, going round
   * never comes back to the same item: only the others can make a circle.
   */
  private loopOver(group: Formulas, reads: Reads): Plan {
    const list = reads.reduce(
      (least, { shared }) => Math.min(least, shared),
      Infinity,
    );
    const leaving = reads.filter(({ shared }) => shared === list);
    const shift = leaving[0]?.shift;
    const isOneWay = leaving.every((read) => read.shift === shift);
    if (shift === undefined || !isOneWay) {
      this.circles.push(circleIn(reads));
      return [];
    }
    const staying = reads.filter(({ shared }) => shared > list);
    const depth = group[0]?.around.containers[list] ?? 0;
    return [
      { depth, isBackward: shift === 1, body: this.planOf(group, staying) },
    ];
  }
}

export function formulasIn(plan: Plan): PlacedFormula[] {
  return plan.flatMap((step) =>
    'body' in step ? formulasIn(step.body) : step,
  );
}

type ReadsBy = ReadonlyMap<PlacedFormula, Reads>;

function byReader(reads: Reads): ReadsBy {
  const readsBy = new Map<PlacedFormula, ComputedRead[]>();
  for (const read of reads) {
    const known = readsBy.get(read.from);
    if (known) {
      known.push(read);
    } else {
      readsBy.set(read.from, [read]);
    }
  }
  return readsBy;
}

/**
 * Formulas that depend on one another are in one group, and a group is after all it reads: the
 * algorithm of Tarjan.
 */
function groupsOf(formulas: Formulas, readsBy: ReadsBy): Formulas[] {
  const groups: Formulas[] = [];
  const waiting: PlacedFormula[] = [];
  /** When each was met; those already in a group lead back to nothing. */
  const met = new Map<PlacedFormula, number>();

  const earliestFrom = (formula: PlacedFormula): number => {
    const own = met.size;
    const position = waiting.length;
    let earliest = own;
    met.set(formula, own);
    waiting.push(formula);
    for (const { to } of readsBy.get(formula) ?? []) {
      earliest = Math.min(earliest, met.get(to) ?? earliestFrom(to));
    }
    if (earliest === own) {
      const group = waiting.splice(position);
      group.forEach((member) => met.set(member, Infinity));
      groups.push(group);
    }
    return earliest;
  };

  formulas.forEach((formula) => met.has(formula) || earliestFrom(formula));
  return groups;
}

/** One without neighbours when there is one: the others may be a running total. */
function circleIn(reads: Reads): Reads {
  const circle = circleAlong(reads.filter(({ shift }) => shift === undefined));
  return circle.length > 0 ? circle : circleAlong(reads);
}

function circleAlong(reads: Reads): Reads {
  const targets = new Map(
    [...byReader(reads)].map(([{ place }, own]) => [
      place,
      new Map(own.map((read) => [read.to.place, read])),
    ]),
  );
  const order = orderOf(
    new Map([...targets].map(([place, own]) => [place, own.keys()])),
  );
  const cycle = order.ok ? [] : order.cycle;
  return cycle
    .slice(1)
    .flatMap((to, index) => targets.get(String(cycle[index]))?.get(to) ?? []);
}

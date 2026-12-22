import {
  compile,
  failedRead,
  jsonValues,
  typesOf,
  type Outside,
  type PathStep,
  type ScalarKind,
  type TypeSource,
  type ValueType,
} from '../../index';

/** A field of a table: a value, a link to a row, a list or an object. */
export type Column =
  | ScalarKind
  | `${ScalarKind}?`
  | { readonly to: string; readonly isNullable: boolean }
  | readonly [Column]
  | { readonly fields: Columns };

export type Columns = Readonly<Record<string, Column>>;
export type Row = Readonly<Record<string, unknown>>;

/** By id, in the order of creation; a link is stored as the id. */
export type Rows = Readonly<Record<string, Row>>;

/** The marks of this host: a link to a table, or the rows of a table that link here. */
export type Via =
  | { readonly to: string }
  | {
      readonly from: string;
      readonly path: readonly PathStep[];
      readonly sort?: string;
    };

export const linkTo = (to: string) => ({ to, isNullable: false });
export const mayLinkTo = (to: string) => ({ to, isNullable: true });

/** A small host with everything in memory. */
export class LinkedTables {
  constructor(
    private readonly columns: Readonly<Record<string, Columns>>,
    private readonly tables: Readonly<Record<string, Rows>>,
    private readonly cap = 1_000,
  ) {}

  row(table: string, id: string): Row {
    return (this.tables[table] as Rows)[id] as Row;
  }

  /** The types for the formulas of a table, with fields that are only computed. */
  typesAt(table: string, computed: Columns = {}) {
    const fields = { ...this.columns[table], ...computed };
    const row = this.typeOf({ fields });
    return (place?: string): TypeSource =>
      typesOf(row, place, {
        referrers: (from, path, sort) =>
          this.referrersType(table, { from, path, sort }),
      });
  }

  /** What there is outside of one row. */
  around(id: string): Outside {
    return (via, value) => this.answer(via as Via, value ?? null, id);
  }

  /** The value as JSON, or the reason of what is wrong. */
  resultOf(source: string, table: string, id: string): string {
    const compiled = compile(source, this.typesAt(table)());
    if (!compiled.ok) {
      return compiled.problems.map(({ reason }) => reason).join();
    }
    const options = { outside: this.around(id) };
    const values = jsonValues(this.row(table, id), undefined, options);
    const outcome = compiled.formula.evaluate(values);
    return outcome.ok ? JSON.stringify(outcome.value) : outcome.reason;
  }

  answer(via: Via, value: unknown, id: string): unknown {
    if ('from' in via) {
      return this.referrers(via, id);
    }
    return (this.tables[via.to] as Rows)[String(value)] ?? null;
  }

  private referrers(via: Extract<Via, { from: string }>, id: string): unknown {
    const rows = Object.values(this.tables[via.from] as Rows).filter((row) =>
      valuesAlong(via.path, row).includes(id),
    );
    if (rows.length > this.cap) {
      return failedRead({ reason: 'limit' });
    }
    return via.sort === undefined ? rows : sortedBy(via.sort, rows);
  }

  private referrersType(
    table: string,
    via: Extract<Via, { from: string }>,
  ): ValueType | undefined {
    const fields = this.columns[via.from] as Columns;
    const link = via.path.reduce<Column | undefined>(columnIn, { fields });
    const isLinkHere =
      typeof link === 'object' && 'to' in link && link.to === table;
    return isLinkHere
      ? {
          kind: 'list',
          nullable: false,
          outside: via,
          item: () => this.typeOf({ fields }),
        }
      : undefined;
  }

  private typeOf(column: Column): ValueType {
    if (typeof column === 'string') {
      const kind = column.replace('?', '') as ScalarKind;
      return { kind, nullable: kind !== column };
    }
    if ('to' in column) {
      const fields = this.columns[column.to] as Columns;
      const outside: Via = { to: column.to };
      return {
        ...this.typeOf({ fields }),
        nullable: column.isNullable,
        outside,
      };
    }
    if ('fields' in column) {
      const { fields } = column;
      return {
        kind: 'object',
        nullable: false,
        field: (name) => {
          const inside = fields[name];
          return inside && this.typeOf(inside);
        },
      };
    }
    return {
      kind: 'list',
      nullable: false,
      item: () => this.typeOf(column[0]),
    };
  }
}

// eslint-disable-next-line sonarjs/function-return-type -- a column is a union
function columnIn(
  column: Column | undefined,
  step: PathStep,
): Column | undefined {
  const { fields = {}, 0: item } = Object(column) as Partial<{
    readonly fields: Columns;
    readonly 0: Column;
  }>;
  return step.kind === 'field' ? fields[step.name] : item;
}

/** The rows without a value go last; equal ones stay in the order of creation. */
function sortedBy(name: string, rows: readonly Row[]): Row[] {
  const isMissing = (row: Row) => (row[name] ?? null) === null;
  const known = rows.filter((row) => !isMissing(row));
  known.sort((one, other) => {
    const [value, next] = [one[name] as number, other[name] as number];
    return Number(value > next) - Number(value < next);
  });
  return [...known, ...rows.filter(isMissing)];
}

function valuesAlong(path: readonly PathStep[], row: unknown): unknown[] {
  return path.reduce<unknown[]>(
    (values, step) =>
      step.kind === 'field'
        ? values.map((value) => (value as Row)[step.name])
        : values.flat(),
    [row],
  );
}

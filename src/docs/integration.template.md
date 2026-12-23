{{generated}}

# Integrating @revisium/formula

- [The whole way](#the-whole-way)
- [Outcomes](#outcomes)
- [Reasons](#reasons)
- [Compute](#compute): `compile`, `parse`, `check`, `run`
- [Types and values](#types-and-values): `fieldTypes`, `jsonValues`, `failedRead`, sources of your own
- [Dependencies, rename, print](#dependencies-rename-print): `dependencies`, `pathText`, `placeSteps`, `rename`, `print`
- [All the formulas of a row](#all-the-formulas-of-a-row): `compileRow`
- [Reads beyond the row](#reads-beyond-the-row): `typesOf`, `outside`, legs, the duties of a host
- [Order of formulas](#order-of-formulas): `orderOf`
- [Data](#data): `defaultLimits`, `formulaSpec`
- [Limits](#limits)
- [Work](#work)
- [What the caller must do](#what-the-caller-must-do)

The language itself is described in [language.md](./language.md).

## The whole way

When a schema is saved, compile each formula once. For every row, evaluate it.

```ts
import { compile, fieldTypes, jsonValues } from '@revisium/formula';

const fields = { rate: 'number', items: [{ price: 'number', qty: 'integer' }] } as const;

const types = fieldTypes(fields, 'items[*].total');
const compiled = compile('price * qty * @row.rate', types, { result: 'number' });
if (!compiled.ok) {
  throw new Error(compiled.problems.map(({ message }) => message).join('\n'));
}
const { formula } = compiled;

const row = { rate: 2, items: [{ price: 10, qty: 1 }, { price: 5, qty: 3 }] };
row.items.map((_, index) =>
  formula.evaluate(jsonValues(row, `items[${index}].total`)),
);
// => [{ ok: true, value: 20 }, { ok: true, value: 30 }]
```

`field` is the place of the formula. It is `items[*].total` in the schema, `items[1].total` in a row, and is
left out for a field of the row itself. `@parent`, `@index` and `@prev` depend on it.

## Outcomes

Every call that takes a formula returns `{ ok: true, … }` or what is wrong; check `ok` first. A wrong formula,
type, value or option is never thrown. Two programming errors throw a `TypeError`: [`print`](#print) of what is no tree and
[`orderOf`](#order-of-formulas) of what is no map.

{{types ValueOutcome EvaluationError Problem FormulaValue}}

{{types Refusal ParseOutcome CompileOutcome DependenciesOutcome}}

```ts
import { compile, fieldTypes, run } from '@revisium/formula';

compile('price * colour + upper(1)', fieldTypes({ price: 'number' }));
// => {
//      ok: false,
//      problems: [
//        { reason: 'unknown-field', message: 'There is no such field: `colour`', offset: 8 },
//        { reason: 'type-mismatch', message: 'Expected text, this is a whole number: `1`', offset: 23 },
//      ],
//    }

run('1 / stock', { stock: 0 });
// => { ok: false, reason: 'division-by-zero', message: 'Division by zero: `1 / stock`', offset: 2 }
```

- `reason` is for programs, `message` for the author of the formula.
- `message` is plain text of at most {{longestMessage}} characters. It quotes the formula and never holds a value of the row.
- `offset` is where the wrong part starts, or its operator. It counts from 0, as the indexes of a JavaScript string do.
- `problems` come in the order of the text, the first {{mostProblems}} of them.
- `cause` is there only for `upstream`: what was given to [`failedRead`](#failedread), or where in the row
  [the failure began](#compilerow).

## Reasons

{{types Reason ProblemReason ErrorReason}}

Problems, found in the formula before any row is read. The examples are computed over
[the row of the language guide](./language.md):

{{problemReasons}}

Errors, found when a row is computed:

{{errorReasons}}

`run` does both, so it may give any reason of the two tables but `unreachable` and `cycle`.

## Compute

### compile

{{signature compile}}

{{types CheckOptions LimitOptions Formula FormulaTree}}

Reads and checks a formula. No row is needed.

- `types` tells the types of the fields: [`fieldTypes`](#fieldtypes) or a source of your own.
- `result` is the kind of the field the value goes to. Another kind is refused with `type-mismatch`; a whole
  number fits `number`.
- `formula.kind` and `formula.nullable` tell what comes out, `formula.reads` [what is read](#dependencies).
- `formula.evaluate` computes one row. The formula holds nothing of a row: use it for any number of them.

```ts
import { compile, fieldTypes, jsonValues } from '@revisium/formula';

const types = fieldTypes({ qty: 'integer', note: 'text?' });

const label = compile('"{qty}: {note}"', types);
if (label.ok) {
  label.formula.kind; // => 'text'
  label.formula.nullable; // => true
  label.formula.reads.map(({ path }) => path); // => ['qty', 'note']
  label.formula.evaluate(jsonValues({ qty: 2, note: 'new' })); // => { ok: true, value: '2: new' }
}

const half = compile('qty / 2', types, { result: 'integer' });
if (!half.ok) {
  half.problems[0]?.message;
  // => 'Expected a whole number, this is a number: `qty / 2`; write `floor(qty / 2)`'
}
```

### parse

{{signature parse}}

Only reads the text, for when the types are not known: to list what a formula reads, to rename or to print.
A tree is opaque: only `parse` and `rename` make one, and a copy of it is refused.

```ts
import { parse } from '@revisium/formula';

parse('price * 2'); // => { ok: true, tree: { source: 'price * 2' } }
parse('price *');
// => {
//      ok: false,
//      problems: [
//        { reason: 'syntax', message: 'Unexpected end of the formula, expected a value', offset: 7 },
//      ],
//    }
```

### check

{{signature check}}

The second half of `compile`, for a tree there already is.

```ts
import { check, fieldTypes, parse } from '@revisium/formula';

const parsed = parse('price * 2');
if (parsed.ok) {
  const checked = check(parsed.tree, fieldTypes({ price: 'number' }));
  checked.ok && checked.formula.kind; // => 'number'
}
```

### run

{{signature run}}

{{types RunOptions}}

Computes a formula over plain data in one call, with the types taken from the data. It reads and checks the
formula every time, so for many rows use `compile`.

```ts
import { run } from '@revisium/formula';

const data = { rate: 2, items: [{ price: 10 }, { price: 5 }] };

run('sum(items[*].price) * rate', data); // => { ok: true, value: 30 }
run('price * @row.rate', data, { field: 'items[1].total' }); // => { ok: true, value: 10 }
run('price + 1', { price: null }); // => { ok: true, value: null }
run('price + 1', {});
// => { ok: false, reason: 'unknown-field', message: 'There is no such field: `price`', offset: 0 }
```

- The first value that is not null decides the kind; numbers are whole when all of them at that place are.
- A field that is absent from the data is `unknown-field`, not null.
- An object may be read as a dictionary too.
- Of several problems only the first is given.

## Types and values

### fieldTypes

{{signature fieldTypes}}

{{types FieldDescription ScalarKind}}

| Description | Field |
| --- | --- |
| `'integer'`, `'number'`, `'text'`, `'boolean'` | A value |
| `'text?'` | A value that may be null or absent |
| `['text']` | A list |
| `{ width: 'number' }` | An object |
| `{ '[*]': 'number' }` | A dictionary |
| `{ '?': { width: 'number' } }` | An object, a list or a dictionary that may be null |
| `'unsupported'` | A field that is there, but formulas cannot read |

`field` is the place of the formula in the schema. A wrong description or place is not thrown: the call that
uses the types gives `invalid-input`.

```ts
import { compile, fieldTypes } from '@revisium/formula';

const types = fieldTypes({
  title: 'text',
  tags: ['text'],
  rates: { '[*]': 'number' },
  owner: { '?': { name: 'text' } },
  photo: 'unsupported',
});

const compiled = compile('owner.name', types);
compiled.ok && compiled.formula.nullable; // => true

const refused = compile('"{photo}"', types);
!refused.ok && refused.problems[0]?.reason; // => 'unsupported-type'
```

### jsonValues

{{signature jsonValues}}

Gives the values of one row to `formula.evaluate`. `row` is the whole row, also for a formula inside a
list. `field` is the place in this row, with real indexes and keys: `items[0].total`, `stock["riga"].label`.

| Declared | Value in the row |
| --- | --- |
| `integer` | A number without a fraction, up to ±9,007,199,254,740,991 |
| `number` | A finite number |
| `text` | A string |
| `boolean` | `true` or `false` |
| list | An array |
| object, dictionary | A plain object; only its own enumerable fields, never `__proto__` |

Another value gives `data-mismatch`, but only when the formula reads it. `null`, `undefined` and an absent
field read as null, also where the type has no `?`: the types are a promise of the caller.

```ts
import { compile, fieldTypes, jsonValues } from '@revisium/formula';

const compiled = compile('price * 2', fieldTypes({ price: 'number' }));
if (compiled.ok) {
  const { evaluate, nullable } = compiled.formula;
  nullable; // => false
  evaluate(jsonValues({})); // => { ok: true, value: null }
  evaluate(jsonValues({ price: '5' }));
  // => { ok: false, reason: 'data-mismatch', message: 'The value in the data is not a number: `price`', offset: 0 }
}
```

### failedRead

{{signature failedRead}}

Put it in the row in place of a value that could not be computed. A formula that reads it fails with
`upstream` and gives `cause` back.

```ts
import { failedRead, run } from '@revisium/formula';

const row = { price: 5, tax: failedRead({ field: 'tax', reason: 'division-by-zero' }) };

run('price * 2', row); // => { ok: true, value: 10 }
run('price + tax', row);
// => {
//      ok: false,
//      reason: 'upstream',
//      message: 'The value read is itself an error: `tax`',
//      offset: 8,
//      cause: { field: 'tax', reason: 'division-by-zero' },
//    }
```

### Sources of your own

`compile` takes any object with `typeOf`, `evaluate` any object with `read`. Both are asked where a path
starts; the steps after it are followed by the library.

{{types TypeSource ValueType ValueKind Facts}}

{{types ValueSource}}

For links to other tables there is a ready source, [`typesOf`](#reads-beyond-the-row). A source of your own may hold the
linked rows itself. A link is an object that may be null:

```ts
import { compile, type ValueType } from '@revisium/formula';

const discount: ValueType = { kind: 'number', nullable: false };
const customer: ValueType = {
  kind: 'object',
  nullable: true,
  field: (name) => (name === 'discount' ? discount : undefined),
};
const row: ValueType = {
  kind: 'object',
  nullable: false,
  field: (name) => (name === 'customer' ? customer : undefined),
};

const compiled = compile('coalesce(customer.discount, 0)', {
  typeOf: ({ kind }) => (kind === 'own' || kind === 'row' ? row : undefined),
});
if (compiled.ok) {
  compiled.formula.evaluate({ read: () => ({ customer: { discount: 5 } }) }); // => { ok: true, value: 5 }
  compiled.formula.evaluate({ read: () => ({ customer: null }) }); // => { ok: true, value: 0 }
}
```

- `typeOf` answers `undefined` when there is no such place: the formula is refused with `unknown-context`.
- `facts` are what the formula has made sure of there, as formulas in the text that `print` gives: `note` after
  `not isnull(note)`, `@index != 0` where `@index == 0` is false.
- For `@prev` and `@next` answer the type of an item as it is. That there may be none is added by the checker.
- `@referrers(orders.customer)[*].amount` reads rows of another table. It is refused until your sources
  answer the origin `referrers` with a list. The rows must be given: null for them is `invalid-input`.
- What a source throws becomes `invalid-input`.
- `read` may call `spend(steps)` to charge its own work.

## Dependencies, rename, print

### dependencies

{{signature dependencies}}

{{types Read Origin PathStep}}

Everything a formula reads, in the order of the text; the same list is `formula.reads`. Give `field`, the place
of the formula, to get paths from the row.

```ts
import { dependencies, parse } from '@revisium/formula';

const parsed = parse('price * @parent.rate + @prev.total');
if (parsed.ok) {
  const found = dependencies(parsed.tree, 'items[2].total');
  found.ok && found.reads.map(({ path, place }) => [path, place]);
  // => [['items[2].price', 'items[*].price'], ['rate', 'rate'], ['items[1].total', 'items[*].total']]
}
```

`path` is in the row, `place` in the schema. Neither is there for `@index`, `@count` and `@key`. A computed index
is `[*]` in `path`.

### pathText

{{signature pathText}}

The text of a path, with backticks where they are needed. It gives `''` for what is not a path.

```ts
import { pathText } from '@revisium/formula';

pathText([{ kind: 'field', name: 'items' }, { kind: 'entry', at: 0 }, { kind: 'field', name: 'unit price' }]);
// => 'items[0].`unit price`'
```

### placeSteps

{{signature placeSteps}}

The way back from `pathText`: the steps of a `place` of a read or of a [leg](#typesof), to find the field in a schema of
your own. The empty place, the row as such, has no steps: `[]`. It gives `undefined` for what is not a place.

```ts
import { placeSteps } from '@revisium/formula';

placeSteps('lines[*].`unit price`');
// => [{ kind: 'field', name: 'lines' }, { kind: 'each' }, { kind: 'field', name: 'unit price' }]
placeSteps(''); // => []
placeSteps('price +'); // => undefined
```

### rename

{{signature rename}}

{{types SchemaChange FieldMove}}

The formula after fields were renamed or moved. Only the paths that lead to moved fields change; the rest of
the text stays as it was written.

- `field` is the place of the formula before the change. It may be left out when every move is of `@referrers(…)`: such
  a change is the same wherever the formula is. With a move of the row's own fields it is `invalid-input` without `field`.
- `moves` happen all at once: `from` is a place before the change, `to` one after it. `[*]` stands for any item.
- When nothing changes, the same tree is given back.
- `unreachable` means that the field cannot be read from where the formula is now.
- A change of another table is told by the paths that lead there: `customer.discount` through a link, and for the rows
  that link here `@referrers(orders.customer)[*].amount`, also when they are only sorted by it. A move of
  `@referrers(orders.customer)` alone gives the table or the link another name.

```ts
import { parse, rename } from '@revisium/formula';

const parsed = parse('price*qty + @row.config.fee');
if (parsed.ok) {
  const moves = [
    { from: 'items[*].price', to: 'items[*].`unit price`' },
    { from: 'config.fee', to: 'fee' },
  ];
  rename(parsed.tree, { field: 'items[*].total', moves });
  // => { ok: true, tree: { source: '`unit price`*qty + @row.fee' } }
}

const latest = parse('@referrers(orders.customer, paid)[-1].amount');
if (latest.ok) {
  const moves = [
    { from: '@referrers(orders.customer)', to: '@referrers(sales.buyer)' },
    { from: '@referrers(orders.customer)[*].paid', to: '@referrers(sales.buyer)[*].paidAt' },
  ];
  rename(latest.tree, { field: 'latest', moves });
  // => { ok: true, tree: { source: '@referrers(sales.buyer, paidAt)[-1].amount' } }
}

const spent = parse('sum(@referrers(orders.customer)[*].amount)');
if (spent.ok) {
  const moves = [{ from: '@referrers(orders.customer)', to: '@referrers(purchases.customer)' }];
  rename(spent.tree, { moves });
  // => { ok: true, tree: { source: 'sum(@referrers(purchases.customer)[*].amount)' } }
}
```

### print

{{signature print}}

The formula in the canonical form: one space around operators, only the parentheses that are needed, double
quotes. `parse` reads the same formula from it. The text may be longer than the source. `print` throws a
`TypeError` for a tree that did not come from `parse` or `rename`.

```ts
import { parse, print } from '@revisium/formula';

const parsed = parse("( price*qty )+ round( fee,2 ) ");
parsed.ok && print(parsed.tree); // => 'price * qty + round(fee, 2)'
```

## All the formulas of a row

### compileRow

{{signature compileRow}}

{{types RowCompileOutcome PlacedProblem RowDocument RowOutcome RowFailure}}

A formula may read a field that another formula computes. Give all of them at once, each by the place of its
field. Do it once for a schema; then one call computes a row.

```ts
import { compileRow, fieldTypes } from '@revisium/formula';

const fields = {
  total: 'number',
  average: 'number',
  items: [{ price: 'number', qty: 'integer', sum: 'number', running: 'number' }],
} as const;

const sources = new Map([
  ['average', 'total / count(items[*])'],
  ['total', 'sum(items[*].sum)'],
  ['items[*].sum', 'price * qty'],
  ['items[*].running', 'coalesce(@prev.running, 0) + sum'],
]);

const compiled = compileRow(sources, (place) => fieldTypes(fields, place));
if (!compiled.ok) {
  throw new Error(compiled.problems.map(({ place, message }) => `${place}: ${message}`).join('\n'));
}
const { document } = compiled;
document.order; // => ['items[*].sum', 'total', 'average', 'items[*].running']
document.reads.get('average')?.map(({ place }) => place); // => ['total', 'items[*]']

document.evaluate({ items: [{ price: 10, qty: 1 }, { price: 5, qty: 4 }] });
// => {
//      row: {
//        items: [{ price: 10, qty: 1, sum: 10, running: 10 }, { price: 5, qty: 4, sum: 20, running: 30 }],
//        total: 30,
//        average: 15,
//      },
//      failures: [],
//    }
```

- A place is written as in the schema, with `[*]` for the items of a list and the values of a dictionary.
- `typesAt` gives the types for a formula at a place: [`fieldTypes`](#fieldtypes) or a source of your own that answers
  the origin `row`. The computed fields must be among them, as values, and each formula must give that kind.
- A formula is computed for every item there is in the row. Where the object or the list it belongs to is absent,
  nothing is computed.
- `row` is new, and the one given is never changed. What no computed field is in is shared by the two.
- When the row as a whole cannot be computed, `row` is null and the only failure has no `place`: it is no plain
  object, or it is over [a limit](#limits).
- `order` does not depend on the order of the map.
- `results` tells the kind each formula gives and whether it may be null, to refuse one that may in a field that may not.

A field that fails is null in `row`, and the others go on. Those that read it fail with `upstream`; `cause` tells
where it began:

```ts
import { compileRow, fieldTypes } from '@revisium/formula';

const fields = { price: 'number', parts: 'integer', share: 'number', label: 'text', double: 'number' } as const;
const sources = new Map([['share', 'price / parts'], ['label', '"{share} each"'], ['double', 'price * 2']]);

const compiled = compileRow(sources, (place) => fieldTypes(fields, place));
if (compiled.ok) {
  const { row, failures } = compiled.document.evaluate({ price: 9, parts: 0 });
  row; // => { price: 9, parts: 0, share: null, label: null, double: 18 }
  failures;
  // => [
  //      {
  //        place: 'share',
  //        pointer: ['share'],
  //        reason: 'division-by-zero',
  //        message: 'Division by zero: `price / parts`',
  //        offset: 6,
  //      },
  //      {
  //        place: 'label',
  //        pointer: ['label'],
  //        reason: 'upstream',
  //        message: 'The value read is itself an error: `share`',
  //        offset: 2,
  //        cause: { place: 'share', reason: 'division-by-zero' },
  //      },
  //    ]
}
```

Formulas that wait for one another are refused with `cycle`:

```ts
import { compileRow, fieldTypes } from '@revisium/formula';

const fields = { a: 'number', b: 'number' } as const;

compileRow(new Map([['a', 'b + 1'], ['b', 'a']]), (place) => fieldTypes(fields, place));
// => {
//      ok: false,
//      problems: [
//        { place: 'a', reason: 'cycle', message: 'The fields depend on one another, a -> b -> a: `b`', offset: 0 },
//        { place: 'b', reason: 'cycle', message: 'The fields depend on one another, a -> b -> a: `a`', offset: 0 },
//      ],
//    }
```

There is one exception: a field of an item may read itself in the item before by `@prev`, or in the one after by
`@next`, but not both. Such items are computed one after another. Fields may do so through one another, and through
lists inside of the item. An item found by an index, as `@parent.items[@index - 1]`, may be any item: use `@prev`.

## Reads beyond the row

`customer.discount` reads a row that this one links to, `@referrers(orders.customer)[*].amount` the rows that link here.
The library knows neither tables nor how to fetch: the host, your program, describes them once and answers from memory.

### typesOf

{{signature typesOf}}

{{types TypesOptions}}

The same as [`fieldTypes`](#fieldtypes) for a row that you describe as a [`ValueType`](#sources-of-your-own). A type with
the mark `outside` tells that its data is not in the row. Mark the type of a link, an object with the fields of the other
table, and the type you answer for `@referrers`, a list of such objects. The mark is any value of yours but `undefined`.
It is all that `outside` is told of the read, so put in it what your code needs: the table, the link, the field to sort by.

{{types Leg}}

`legs` of a [read](#dependencies) are the places it passes, row by row, each with the mark that led there. From them you
know which fields of which tables a formula depends on.

### outside

{{types ValuesOptions Outside}}

One function answers for all the marks, in [`document.evaluate`](#compilerow) and [`jsonValues`](#jsonvalues). It is
called when a path comes to a marked type, and the path goes on in the answer. It cannot wait: for a row you have not
got, answer [`failedRead`](#failedread) and note what was lacking; fetch it and evaluate again.

| Answer | Means |
| --- | --- |
| An object, a list of objects | The linked row, the rows that link here |
| `null` | There is no such row: what is read through the link is null |
| `failedRead(cause)` | It cannot be had, or not yet: whoever reads it fails with `upstream`, never with null |
| `undefined`, null for the rows that link here, or an error thrown | A defect of the host: `invalid-input` |

In [`compileRow`](#compilerow) the `cause` of such a failure tells also through which place of this row it came:
`{ through: 'lines[1].product', cause }`, or `{ through: '@referrers(orders.customer)', cause }`. Where all the items are
read, it is `lines[*].product`. A field that fails for another field of the row has the cause of that one, as always.

### An example of a host

Customers may have a tier, and orders belong to a customer. When the schema is saved, `legs` tell what to watch for
changes; when rows are saved, all of them are computed at once:

```ts
import {
  compileRow,
  failedRead,
  pathText,
  typesOf,
  type PathStep,
  type RowOutcome,
  type ValueType,
} from '@revisium/formula';

const text: ValueType = { kind: 'text', nullable: false };
const number: ValueType = { kind: 'number', nullable: false };
const rowOf = (fields: Record<string, ValueType>): ValueType => ({
  kind: 'object',
  nullable: false,
  field: (name) => (Object.hasOwn(fields, name) ? fields[name] : undefined),
});

type Mark = { linkTo: string } | { linksFrom: string; link: string };
const marked = (mark: Mark) => ({ outside: mark });

const tier = { ...rowOf({ name: text }), nullable: true, ...marked({ linkTo: 'tiers' }) };
const customers = rowOf({ name: text, tier, debt: number, label: text });
const orders = rowOf({ amount: number });

const referrers = (table: string, path: readonly PathStep[]): ValueType | undefined => {
  const link = pathText(path);
  return table === 'orders' && link === 'customer'
    ? { kind: 'list', nullable: false, item: () => orders, ...marked({ linksFrom: table, link }) }
    : undefined;
};

const sources = new Map([
  ['debt', 'sum(@referrers(orders.customer)[*].amount)'],
  ['label', '"{name}: {coalesce(tier.name, "no tier")}"'],
]);
const compiled = compileRow(sources, (place) => typesOf(customers, place, { referrers }));
if (!compiled.ok) {
  throw new Error(compiled.problems[0]?.message);
}
const { document } = compiled;

document.reads.get('debt')?.map(({ legs }) => legs);
// => [[{ via: { linksFrom: 'orders', link: 'customer' }, place: 'amount' }]]
document.reads.get('label')?.map(({ legs }) => legs);
// => [undefined, [{ place: 'tier' }, { via: { linkTo: 'tiers' }, place: 'name' }]]

const rows = [
  { id: 'c1', data: { name: 'Ann', tier: 't1' } },
  { id: 'c2', data: { name: 'Bob', tier: null } },
];
const queries: string[] = [];

/** Stands for the database: one query for each table, for all the ids at once. */
function fetchInto(cache: Map<string, unknown>, lacking: ReadonlyMap<string, readonly [Mark, string]>) {
  queries.push([...lacking.keys()].join(' '));
  for (const [key, [mark, id]] of lacking) {
    const linked = id === 't1' ? { name: 'Gold' } : null;
    const linking = id === 'c1' ? [{ amount: 100 }, { amount: 50 }] : [];
    cache.set(key, 'linkTo' in mark ? linked : linking);
  }
}

function evaluateAll(): RowOutcome[] {
  const cache = new Map<string, unknown>();
  for (;;) {
    const lacking = new Map<string, readonly [Mark, string]>();
    const outcomes = rows.map(({ id: ownId, data }) =>
      document.evaluate(data, {
        outside: (via, value) => {
          const mark = via as Mark;
          if ('linkTo' in mark && value === null) {
            return null;
          }
          const id = 'linkTo' in mark ? String(value) : ownId;
          const key = `${'linkTo' in mark ? mark.linkTo : mark.linksFrom}:${id}`;
          if (cache.has(key)) {
            return cache.get(key);
          }
          lacking.set(key, [mark, id]);
          return failedRead('not fetched yet');
        },
      }),
    );
    if (lacking.size === 0) {
      return outcomes;
    }
    fetchInto(cache, lacking);
  }
}

evaluateAll().map(({ row }) => row);
// => [
//      { name: 'Ann', tier: 't1', debt: 150, label: 'Ann: Gold' },
//      { name: 'Bob', tier: null, debt: 0, label: 'Bob: no tier' },
//    ]
queries; // => ['orders:c1 tiers:t1 orders:c2']
```

A row without outside reads is evaluated once. For the others the number of rounds depends on the formulas, on the links
one after another in them, and not on the number of rows or items: where a list is walked, the host is asked for all of its
items although the first one has failed already.

### Who does what

| Matter | The library | The host |
| --- | --- | --- |
| Reading, typing and computing a formula over given data | All of it | |
| Order and circles among the formulas of one row | All of it: `compileRow`, `cycle` | |
| Types of other tables, and which links there are | Asks | Answers with `ValueType` and `referrers` |
| What a formula reads outside | Lists it: `reads` with `legs` | Keeps it, to find what to compute again |
| Circles across rows and tables | None; [`orderOf`](#order-of-formulas) is there to use | Refuses them when a schema is saved |
| Fetching rows | Never | Between evaluations, many at once |
| The order of the rows that link here | Reads `@referrers(orders.customer, paidAt)`, checks that the rows have such a field with a single value | Sorts by that field, equal ones by creation, rows without a value last; by creation when no field is told |
| Too many of them | Fails the read, never a part of the sum | Answers `failedRead({ reason: 'limit' })` above its cap |
| Computing again after a change in another row | None | All of it |
| Storing values and failures | Gives null and the failure | Stores them, or a value of its own instead |

What the host must keep to:

- **Answer the same** for the same row through all the evaluations of one round trip.
- **Sort by the field that was asked for.** The library does not see that the rows came in another order.
- **Tell what is missing from what is not fetched.** `null` is stored as a result; `failedRead` never is.
- **Find circles by field, not by table.** A field that reads itself through a link to its own table depends on itself.
- **Bound the rows it gives.** They are in memory before the library sees them. An answer costs 10 steps of `work`, each
  item walked 1 more; charge more by `spend`.
- **Give plain data.** An answer is only read, as a row is: nothing in it is called or changed. A getter or a proxy is
  code of the host and runs as such.

## Order of formulas

When you compute formulas yourself, with [sources of your own](#sources-of-your-own) for one, `orderOf` tells the order.

{{signature orderOf}}

{{types OrderOutcome}}

It takes what each field depends on, and puts every field after all it depends on, the plain fields too.

```ts
import { orderOf } from '@revisium/formula';

orderOf(new Map([['total', ['net', 'tax']], ['tax', ['net']], ['net', ['price']]]));
// => { ok: true, order: ['price', 'net', 'tax', 'total'] }

orderOf(new Map([['a', ['b']], ['b', ['a']]])); // => { ok: false, cycle: ['a', 'b', 'a'] }
```

## Data

{{signature defaultLimits}}

{{types FormulaLimits}}

`formulaSpec` of `@revisium/formula/spec` is the language as plain data: syntax, functions with examples and rules for
a schema. It is made to be given to a program or a model.

```ts
import { formulaSpec } from '@revisium/formula/spec';

Object.keys(formulaSpec);
// => ['version', 'description', 'syntax', 'functions', 'features', 'schemaUsage', 'examples']
formulaSpec.functions.numbers[0]?.signature; // => 'round(x) or round(x, digits)'
```

## Limits

{{limits}}

Pass `limits` with the ones to change; the others keep their defaults. A limit is a whole number from 1,
`nestingDepth` at most 200; anything else is `invalid-input`. What is over a limit is refused with the reason
`limit`.

```ts
import { run } from '@revisium/formula';

run('price * qty', { price: 5, qty: 2 }, { limits: { work: 5 } });
// => { ok: false, reason: 'limit', message: 'The formula exceeds the limit `work` of 5: `qty`', offset: 8 }
```

A call keeps only the limits it needs:

{{limitsOfCalls}}

`print`, `pathText`, `placeSteps` and `orderOf` have no limits.

Limits are not remembered. A tree parsed with a higher limit needs it again:

```ts
import { dependencies, parse } from '@revisium/formula';

const limits = { nestingDepth: 100 };
const parsed = parse(`${'('.repeat(80)}price${')'.repeat(80)}`, { limits });
if (parsed.ok) {
  dependencies(parsed.tree).ok; // => false
  dependencies(parsed.tree, undefined, { limits }).ok; // => true
}
```

What no option changes:

- A refusal has at most {{mostProblems}} problems, a message at most {{longestMessage}} characters.
- `field`, `from` and `to` are read with the default limits for a formula.
- `stringLength` is about texts a formula builds. A text of the row given back as it is is not measured.
- `rename` refuses a result longer than `sourceLength`.

## Work

`work` counts steps, so that a formula is stopped after the same amount of work on any machine. In the examples `n`
is a whole number, `s` a text of 640 characters, `l` a list of 10 whole numbers and `d` a dictionary with one key.

{{prices}}

An operation that does not depend on the item is computed once for all of them. What `if`, `coalesce`
and `includes` do not reach costs nothing. A check takes 1 step for each part of the formula, more when it looks for a suggestion. `run` pays for the
types, the check and the evaluation from one budget.

`rowWork` counts the same steps for a whole row. An evaluation of a row adds 10 steps for each value computed; 10 for
each object, list and item on the way to it, and 1 for each step from the row to there; 10 for each key and 1 for each
item of what is copied; 150 for each value that fails. `compileRow` counts a step of a check as 30, for the text is read
too.

With the default limits the longest call of `compileRow` and of `document.evaluate` found so far takes about 0.2 seconds
on a desktop.

## What the caller must do

- **Bound the row.** `work` stops an evaluation in a time proportional to the limit, with one exception: the
  runtime lists all the keys of a dictionary before they can be counted, about a third of a second for a million
  keys. Bound the number of keys, or the size of a row.
- **Bound the number of evaluations.** Limits are for one call: formulas times rows multiply the time. `compileRow` has
  limits for all the formulas of one row; the number of rows is still yours.
- **Bound the dependencies.** `orderOf` takes a time proportional to the names it is given.
- **Pass the same raised limits to every call** that a formula goes through.
- **Escape messages.** A message is text, not markup. Control, invisible and direction-changing characters are shown as
  escapes such as `\u{202e}`; HTML and markdown are left as they are.
- **Round where the last digit matters.** Numbers from `^`, `exp`, `ln` and `log10` may differ in the last digit
  between versions of the runtime. `upper` and `lower` follow its version of Unicode.
- **Watch for names that look alike.** `` `рrice` `` with a Cyrillic letter is another field than `price`. An editor
  may warn of mixed alphabets in backticks.
- **Trust only your own sources.** A type of the kind `object`, `list` or `dictionary` must have `field` or `item`:
  without them a formula could give the object itself as its value.
- **Keep some call stack.** With almost none left, any call may throw an error of the runtime, such as `RangeError`.

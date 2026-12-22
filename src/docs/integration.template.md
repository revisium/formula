{{generated}}

# Integrating @revisium/formula

- [The whole way](#the-whole-way)
- [Outcomes](#outcomes)
- [Reasons](#reasons)
- [Compute](#compute): `compile`, `parse`, `check`, `run`
- [Types and values](#types-and-values): `fieldTypes`, `jsonValues`, `failedRead`, sources of your own
- [Dependencies, rename, print](#dependencies-rename-print): `dependencies`, `pathText`, `rename`, `print`
- [Order of formulas](#order-of-formulas): `buildDependencyGraph`, `detectCircularDependencies`, `getTopologicalOrder`
- [Tables](#tables): `formulaFunctions`, `defaultLimits`, `formulaSpec`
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

const rootData = { rate: 2, items: [{ price: 10, qty: 1 }, { price: 5, qty: 3 }] };
rootData.items.map((_, index) =>
  formula.evaluate(jsonValues({ rootData, field: `items[${index}].total` })),
);
// => [{ ok: true, value: 20 }, { ok: true, value: 30 }]
```

`field` is the place of the formula. It is `items[*].total` in the schema, `items[1].total` in a row, and is
left out for a field of the row itself. `@parent`, `@index` and `@prev` depend on it.

## Outcomes

Every call that takes a formula returns `{ ok: true, … }` or what is wrong; check `ok` first. A wrong formula,
type, value or option is never thrown. Only [`print`](#print) throws, for a tree that is none.

{{types Outcome EvaluationError Problem FormulaValue}}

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
- `origin` is there only for `upstream`: what was given to [`failedRead`](#failedread).

## Reasons

{{types Reason ProblemReason ErrorReason}}

Problems, found in the formula before any row is read. The examples are computed over
[the row of the language guide](./language.md):

{{problemReasons}}

Errors, found when a row is computed:

{{errorReasons}}

`run` does both, so it may give any reason of the two tables but `unreachable`.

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
  label.formula.evaluate(jsonValues({ rootData: { qty: 2, note: 'new' } })); // => { ok: true, value: '2: new' }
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

{{types JsonContext}}

Gives the values of one row to `formula.evaluate`. `rootData` is the whole row, also for a formula inside a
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
  evaluate(jsonValues({ rootData: {} })); // => { ok: true, value: null }
  evaluate(jsonValues({ rootData: { price: '5' } }));
  // => { ok: false, reason: 'data-mismatch', message: 'The value in the data is not a number: `price`', offset: 0 }
}
```

### failedRead

{{signature failedRead}}

Put it in the row in place of a value that could not be computed. A formula that reads it fails with
`upstream` and gives `origin` back.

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
//      origin: { field: 'tax', reason: 'division-by-zero' },
//    }
```

### Sources of your own

`compile` takes any object with `typeOf`, `evaluate` any object with `read`. Both are asked where a path
starts; the steps after it are followed by the library.

{{types TypeSource ValueType ValueKind Facts}}

{{types ValueSource}}

A link to another table is an object that may be null:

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
- `facts` are what the formula has made sure of there, such as `note` after `not isnull(note)`.
- `@referrers(orders.customer)[*].amount` reads rows of another table. It is refused until your sources
  answer the origin `referrers` with a list.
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
  found.ok && found.reads.map(({ path, field }) => [path, field]);
  // => [['items[2].price', 'items[*].price'], ['rate', 'rate'], ['items[1].total', 'items[*].total']]
}
```

`path` is in the row, `field` in the schema. Neither is there for `@index`, `@count` and `@key`. A computed index
is `[*]` in `path`.

### pathText

{{signature pathText}}

The text of a path, with backticks where they are needed. It gives `''` for what is not a path.

```ts
import { pathText } from '@revisium/formula';

pathText([{ kind: 'field', name: 'items' }, { kind: 'entry', at: 0 }, { kind: 'field', name: 'unit price' }]);
// => 'items[0].`unit price`'
```

### rename

{{signature rename}}

{{types SchemaChange FieldMove}}

The formula after fields were renamed or moved. Only the paths that lead to moved fields change; the rest of
the text stays as it was written.

- `field` is the place of the formula before the change.
- `moves` happen all at once: `from` is a place before the change, `to` one after it. `[*]` stands for any item.
- When nothing changes, the same tree is given back.
- `unreachable` means that the field cannot be read from where the formula is now.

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

## Order of formulas

A formula may read a field that is computed by another formula. The library computes one formula at a time; the
order and the row between them are yours.

{{signature buildDependencyGraph detectCircularDependencies getTopologicalOrder}}

{{types DependencyGraph CircularDependencyResult TopologicalOrderResult}}

`buildDependencyGraph` takes what each field depends on. `getTopologicalOrder` puts every field after all it depends
on, the plain fields too. The three never throw; what is wrong is in `error`.

```ts
import { buildDependencyGraph, detectCircularDependencies, getTopologicalOrder } from '@revisium/formula';

const graph = buildDependencyGraph({ total: ['net', 'tax'], tax: ['net'], net: ['price'] });
detectCircularDependencies(graph); // => { hasCircular: false, cycle: null }
getTopologicalOrder(graph); // => { success: true, order: ['price', 'net', 'tax', 'total'] }

const wrong = buildDependencyGraph({ a: ['b'], b: ['a'] });
detectCircularDependencies(wrong); // => { hasCircular: true, cycle: ['a', 'b', 'a'] }
getTopologicalOrder(wrong);
// => { success: false, order: [], error: 'Circular dependency detected: a -> b -> a' }
```

All the formulas of a row:

```ts
import {
  buildDependencyGraph,
  compile,
  failedRead,
  fieldTypes,
  getTopologicalOrder,
  jsonValues,
  type Formula,
} from '@revisium/formula';

const types = fieldTypes({ price: 'number', parts: 'integer', share: 'number', label: 'text', double: 'number' });
const sources = { label: '"{share} each"', share: 'price / parts', double: 'price * 2' };

const formulas = new Map<string, Formula>();
const readsOf: Record<string, string[]> = {};
for (const [name, source] of Object.entries(sources)) {
  const compiled = compile(source, types);
  if (compiled.ok) {
    formulas.set(name, compiled.formula);
    readsOf[name] = compiled.formula.reads.flatMap(({ field }) => field ?? []);
  }
}
const { order } = getTopologicalOrder(buildDependencyGraph(readsOf));

const computeRow = (given: Record<string, unknown>) => {
  const rootData = { ...given };
  const errors: string[] = [];
  for (const name of order) {
    const outcome = formulas.get(name)?.evaluate(jsonValues({ rootData }));
    if (outcome?.ok) {
      rootData[name] = outcome.value;
    } else if (outcome) {
      errors.push(`${name}: ${outcome.reason}`);
      rootData[name] = failedRead(name);
    }
  }
  return { double: rootData.double, errors };
};

order; // => ['price', 'parts', 'share', 'label', 'double']
computeRow({ price: 9, parts: 3 }); // => { double: 18, errors: [] }
computeRow({ price: 9, parts: 0 });
// => { double: 18, errors: ['share: division-by-zero', 'label: upstream'] }
```

A running total such as `coalesce(@prev.total, 0) + price` reads its own field in the item before, so in the graph
the field depends on itself. Leave out the reads whose `origin.kind` is `neighbour` and whose `field` is the
formula's own, and compute the items one after another: from the first for `@prev`, from the last for `@next`.

## Tables

{{signature formulaFunctions defaultLimits}}

{{types Form Parameter FormulaLimits}}

`formulaFunctions` holds every function with the ways to call it, for an editor or a linter. `text` is the
signature; `build` is for the library itself. A change to this map does not reach formulas.

```ts
import { defaultLimits, formulaFunctions } from '@revisium/formula';

formulaFunctions.size; // => {{functionCount}}
formulaFunctions.get('round')?.map(({ text }) => text); // => ['round(x)', 'round(x, digits)']
defaultLimits.nestingDepth; // => {{limit nestingDepth}}
```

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

`print`, `pathText` and the graph functions have no limits.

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

An operation that does not depend on the item is computed once for all of them. A branch of `if` that is not chosen costs
nothing. A check takes 1 step for each part of the formula, more when it looks for a suggestion. `run` pays for the
types, the check and the evaluation from one budget.

## What the caller must do

- **Bound the row.** `work` stops an evaluation in a time proportional to the limit, with one exception: the
  runtime lists all the keys of a dictionary before they can be counted, about a third of a second for a million
  keys. Bound the number of keys, or the size of a row.
- **Bound the number of evaluations.** Limits are for one call: formulas times rows multiply the time.
- **Bound the dependency graph.** The graph functions take a time proportional to its nodes and edges.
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

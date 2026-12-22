{{generated}}

# @revisium/formula

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=revisium_formula&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=revisium_formula)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=revisium_formula&metric=coverage)](https://sonarcloud.io/summary/new_code?id=revisium_formula)
[![GitHub License](https://img.shields.io/badge/License-MIT-green.svg)](https://github.com/revisium/formula/blob/master/LICENSE)
[![GitHub Release](https://img.shields.io/github/v/release/revisium/formula)](https://github.com/revisium/formula/releases)

Formulas of computed fields for [Revisium](https://revisium.io): checked against the types of the
fields before any row is read, then computed the same way everywhere. No dependencies.

[Specification](./SPEC.md)

```bash
npm install @revisium/formula
```

## Use

```ts
import { compile, fieldTypes, jsonValues } from '@revisium/formula';

const types = fieldTypes({ price: 'number', quantity: 'integer', discount: 'number?' });
const compiled = compile('price * quantity * (1 - coalesce(discount, 0))', types, {
  result: 'number',
});

if (!compiled.ok) {
  throw new Error(compiled.problems.map((problem) => problem.message).join('\n'));
}
const { formula } = compiled;
const fields = formula.reads.map((read) => read.path); // price, quantity, discount

const rows = [{ price: 10, quantity: 3 }, { price: 20, quantity: 1, discount: 0.5 }];
const totals = rows.map((rootData) => formula.evaluate(jsonValues({ rootData }))); // 30, 10
```

`compile` once, `evaluate` for every row. Nothing is thrown: an outcome is `{ ok: true, value }` or
`{ ok: false, reason, message, offset }`, and `compile` gives a list of `problems`. What is given out is
frozen or a copy.

| Function | What it does |
| --- | --- |
| `compile(source, types, options?)` | Reads and checks a formula, for any number of rows |
| `run(source, data, options?)` | Computes a formula over plain data in one call, with the types taken from the data |
| `parse(source, options?)`, `check(tree, types, options?)` | The two stages `compile` consists of |
| `fieldTypes(fields, field?, options?)`, `jsonValues({ rootData, field?, limits? })` | Types and values from plain data; any object with `typeOf` or `read` will do instead. `field` tells where the formula is: `orders[0].total` |
| `failedRead(origin?)` | Stands in the data for a value that is itself an error: the formula fails with `upstream` |
| `dependencies(tree, field?, options?)` | What a formula reads: origin, steps, path, place in the text |
| `pathText(steps)` | The text of a path |
| `rename(tree, { field, moves }, options?)` | The formula after fields were renamed or moved; the rest of its text stays |
| `print(tree)` | The formula in the canonical form |
| `buildDependencyGraph`, `detectCircularDependencies`, `getTopologicalOrder` | Order the fields that depend on each other |
| `formulaFunctions`, `defaultLimits` | The function table and the limits |

The language as data for programs is `formulaSpec` of `@revisium/formula/spec`.

## The language

Every example is computed over this row:

{{row}}

{{guide}}

### Functions

{{functionCount}} functions, described in the [specification](./SPEC.md#functions):

{{functionNames}}

## Limits

{{limits}}

Any of them is changed by a call: `run(source, data, { limits: { work: 10_000 } })`. A formula over a
limit is refused with the reason `limit`. Every call keeps its own limits: a tree parsed with a higher
one needs it again in `check`, `dependencies` and `rename`.

- A refusal tells of the first {{mostProblems}} problems, a message has at most {{longestMessage}} characters.
- `rename` refuses a result longer than `sourceLength`. `print` has no limit: its text may be longer than
  the source, in proportion to it.
- `stringLength` is about texts a formula builds; a text of the row or a literal given back as it is is
  not measured.

## Security

- A formula is data: it is never turned into code.
- Only the functions of the table can be called, never a function found in a row.
- Only own enumerable fields of plain objects are read, never `__proto__` or anything inherited.
- The row is never changed, and no message holds a value of it.
- Length, nesting and work are bounded, so a formula of any text ends: `work` stops it after a time
  proportional to that limit, however large the row is, with one exception. The runtime lists all the
  keys of a dictionary at once, before they can be charged: that takes a time proportional to the number
  of keys, a third of a second for a million, once for each evaluation or walk that is then refused.

For the caller to bound and to know:

- The number of keys in one dictionary of a row, and the size of a dependency graph: the time of the
  graph functions is proportional to its nodes and edges.
- The number of evaluations: the limits are for one call, so formulas times rows multiply the time.
- A message is plain text. Control, invisible and direction-changing characters are shown in it as
  escapes such as `\u{202e}`; HTML and markdown are not escaped, so do it for the place it is shown in.
- Names are compared character by character: `` `рrice` `` with a Cyrillic letter is another field that
  looks the same. An editor may warn of names in backticks with mixed alphabets.
- A type or value source of your own is trusted. A type of the kind `object`, `list` or `dictionary` has
  to have `field` or `item`: without them a formula could give the object itself as its value.
- With almost no call stack left, any call may throw an error of the runtime, such as `RangeError`. `print` throws for a
  tree that did not come from `parse` or `rename`.

## The same result everywhere

Everything but four forms gives the same result to the last digit on every server and browser: `+`,
`-`, `*`, `/`, `%`, `sqrt`, `round`, `format`, comparisons, numbers in a text. `^`, `exp`, `ln` and
`log10` use the `Math` of the runtime, so their last digit may differ between two runtimes: where it
matters, round the result. `upper` and `lower` follow the Unicode version of the runtime.

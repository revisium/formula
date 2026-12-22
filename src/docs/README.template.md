{{generated}}

<div align="center">

# @revisium/formula

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=revisium_formula&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=revisium_formula)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=revisium_formula&metric=coverage)](https://sonarcloud.io/summary/new_code?id=revisium_formula)
[![GitHub License](https://img.shields.io/badge/License-MIT-green.svg)](https://github.com/revisium/formula/blob/master/LICENSE)
[![GitHub Release](https://img.shields.io/github/v/release/revisium/formula)](https://github.com/revisium/formula/releases)

Formula expression parser and evaluator for [Revisium](https://revisium.io).

[**Specification**](./docs/specification.md) • [**API Reference**](./docs/integration.md)

</div>

## Overview

A formula computes one field of a row from its other fields: `price * qty`. The library checks it
against the types of the fields before any row is read, then computes it for every row. What is wrong
comes back as a value with a reason, a message and an offset. A formula is never turned into code.

## Features

- Types checked before the first row
- Paths through objects, lists and dictionaries, to the row, the parent and the neighbours of an item
- Aggregates over an expression for each item: `sum(items[*].price * items[*].qty)`
- {{functionCount}} functions, texts with values in braces, messages that say what to write instead
- All the formulas of a row in one call: computed in the order they read one another, running totals too
- Fields of linked rows, `customer.discount`, and of the rows that link here: your code has the rows, no waiting inside
- What a formula reads, and its text after fields are renamed or moved
- Limits on length, nesting and work; no dependencies; ESM and CommonJS

## Installation

```bash
npm install @revisium/formula
```

## Usage

Compile once, evaluate for every row:

```ts
import { compile, fieldTypes, jsonValues } from '@revisium/formula';

const types = fieldTypes({ price: 'number', qty: 'integer', discount: 'number?' });
const compiled = compile('price * qty * (1 - coalesce(discount, 0))', types);
if (!compiled.ok) {
  throw new Error(compiled.problems.map(({ message }) => message).join('\n'));
}

const rows = [{ price: 10, qty: 3 }, { price: 20, qty: 1, discount: 0.5 }];
rows.map((row) => compiled.formula.evaluate(jsonValues(row)));
// => [{ ok: true, value: 30 }, { ok: true, value: 10 }]
```

Or give all the formulas of a row at once. They are computed in the order they need, for every item:

```ts
import { compileRow, fieldTypes } from '@revisium/formula';

const fields = { total: 'number', items: [{ price: 'number', qty: 'integer', sum: 'number' }] } as const;
const sources = new Map([['total', 'sum(items[*].sum)'], ['items[*].sum', 'price * qty']]);

const compiled = compileRow(sources, (place) => fieldTypes(fields, place));
if (compiled.ok) {
  compiled.document.evaluate({ items: [{ price: 10, qty: 3 }, { price: 5, qty: 1 }] });
  // => {
  //      row: { items: [{ price: 10, qty: 3, sum: 30 }, { price: 5, qty: 1, sum: 5 }], total: 35 },
  //      failures: [],
  //    }
}
```

Or compute over plain data in one call. An error is a value too:

```ts
import { run } from '@revisium/formula';

run('price * qty', { price: 10, qty: 3 }); // => { ok: true, value: 30 }

const outcome = run('price / stock', { price: 10, stock: 0 });
if (!outcome.ok) {
  outcome.reason; // => 'division-by-zero'
  outcome.message; // => 'Division by zero: `price / stock`'
}
```

## Language at a glance

Over this row:

{{packedRow}}

| Formula | Gives |
| --- | --- |
| `price * qty` | `37.5` |
| `` `unit-price` * 2 `` | `10` |
| `"{title}: {price * qty}"` | `"Lamp: 37.5"` |
| `"{format(price, 2)} {currency}"` | `"12.50 EUR"` |
| `if(qty > 2, "many", "few")` | `"many"` |
| `active and not (stock > 0 or qty > 5)` | `true` |
| `items[0].price` | `10` |
| `sum(items[*].price * items[*].qty)` | `40` |
| `join(tags[*], ", ")` | `"new, sale"` |
| `rates[currency]` | `1.5` |
| `"{title} {note}"` | `null` |
| `coalesce(note, "none")` | `"none"` |

In `items[1].total`:

| Formula | Gives |
| --- | --- |
| `price * @parent.qty` | `60` |
| `price - @prev.price` | `10` |
| `"{@index + 1} of {@count}"` | `"2 of 2"` |

## Guarantees

What is wrong with a formula, a row, a type or an option is returned, never thrown. Two programming errors throw a
`TypeError`: `print` of what is no tree and `orderOf` of what is no map.

The library bounds each call, by [limits](./docs/integration.md#limits) you can change:

- a formula to {{limit sourceLength}} characters, {{limit nestingDepth}} levels of nesting and {{limit treeNodes}} parts;
- a text it builds to {{limit stringLength}} characters;
- a check, an evaluation or a rename to {{limit work}} steps of work, with one exception below;
- a row to {{limit rowFormulas}} formulas of {{limit rowSourceLength}} characters together, {{limit rowValues}} values and
  {{limit rowWork}} steps of work in all.

It calls only its own functions, reads only own fields of plain objects, never changes the row, and puts
no value of the row into a message.

You bound:

- the keys of a dictionary: the runtime lists all of them before they are counted as work, about a
  third of a second for a million keys;
- the number of evaluations: the limits are for one call;
- the number of names given to `orderOf`.

`^`, `exp`, `ln` and `log10` may differ in the last digit between versions of the runtime, and `upper`
and `lower` follow its version of Unicode. Everything else gives the same result everywhere.

## Reference

- [Language](./docs/language.md): how to write a formula
- [Integration](./docs/integration.md): every export, reasons, limits, what the caller must do
- [Architecture](./docs/architecture.md): how the source is laid out, and where a change goes
- [Specification](./docs/specification.md): every rule with its cases
- `formulaSpec` of `@revisium/formula/spec`: the language as data for programs

## License

MIT

# What the engine's formula plugin would change

Read from `plugins/formulas/src/formulas.ts`; nothing here was run against the engine.

## Calls

| Earlier local line | This library |
| --- | --- |
| `analyzeFormula(text)` | `parse(text)`: `{ ok, tree }` or `{ ok: false, problems }` |
| `typeFormula(tree, types)` | `check(tree, types, { result })`, or `compile(text, types, { result })` for both |
| `typed.value.type` | `formula.kind`, `formula.nullable` |
| `evaluateTyped(typed, values)` | `formula.evaluate(values)`: `{ ok, value }` or `{ ok: false, reason, message, offset, origin? }` |
| `formulaDependencies(text)` | `formula.reads`, or `dependencies(tree, field)` |
| read `origin` `root`, `up`, `token` with an offset | `row`; `own` or `parent` with `levels`; `neighbour`, `position` with `outer` |
| read `steps` `key`, `index`, `each` | `field`; `entry` with `at` (`null` when computed); `each`, for dictionaries too |
| read `text`, `at`; `placeOf(tree, at)` | `start` and `end` of the read; `offset` of a problem |
| `TypeSource.read(read, use, facts)` | `typeOf(origin, facts)`: the start only; the type found answers the steps by `field(name)`, `item()` |
| `ValueSource.read`, `items`, `reference`, `position` | `read(origin, spend?)`, asked once for each origin in an evaluation; the steps are followed in the plain data given |
| `parseFormula`, `replaceDependencies`, `serializeAst` | `parse`, `rename`, `print` |

| Reason before | Now |
| --- | --- |
| `unknown-field`, `not-scalar`, `invalid-value`, `non-finite`, `upstream` | the same; division by zero is `division-by-zero` |
| `size`, `budget` | `limit` |
| `needs-narrowing` | none: null gives null |
| `absent` | none: a missing item or neighbour is null |
| — | `unsupported-type`: a field whose type the source gives as `unsupported` is read |

Links fit without a change of the library as long as rows are fetched first: `customer.discount` asks
`typeOf` for the row and that type for `customer`, then `discount`. `@referrers(orders.customer)[*].amount`
is parsed, printed and reported as a read; it is refused with `unknown-context` until the type source
of the host answers `typeOf` for the origin `referrers`, and then `read` gives the rows.

## Requirements of the engine, part A

| # | Requirement | State | How, or what is missing |
| --- | --- | --- | --- |
| 1 | Two phases | met | `compile` once, `formula.evaluate` per row, synchronous |
| 2 | Host-resolved reads | partly | Types and values come from the host, but it is asked for the start of a path and not for the whole of it. Missing: a hook for whole reads and for lists given one item at a time; problems of the host at check; the host's payload kept on a read |
| 3 | Static analysis | met | `formula.reads`: origin, steps, `path`, `field`, `start`, `end` |
| 4 | Rewrite and print | met | `rename` rewrites the moved paths in the text of the author and nothing else; several moves at once. A rename by callback is not offered |
| 5 | Outcomes, no throws | met | `failedRead(origin)` in the data fails the formula with `upstream` and gives the origin back. An exception of the host's own source is `invalid-input`, without its text |
| 6 | Narrowing facts | met | `isnull`, `and`, `or`, `not`, `if` and `@index != 0` narrow what may be null; the facts are given to `typeOf` |
| 7 | Strict, integer apart | met | `integer` is a kind: `/` gives a number, `+ - * %` of whole numbers a whole one, beyond the exact range is `out-of-range`. `{ result: 'integer' }` refuses a number |
| 8 | Deterministic and pure | met, but for four forms | `^`, `exp`, `ln` and `log10` use the `Math` of the runtime: identical within one runtime version, the last digit may differ between versions. Everything else is bit-identical everywhere. `upper` and `lower` follow the Unicode version of the runtime |
| 9 | Safe | met | Table functions only, own enumerable data of plain objects only, bounded length, nesting and work |
| 10 | Small, typed, ESM | met | No runtime dependencies; ESM and CommonJS |

What remains, then, is requirement 2, and telling a value that is absent from one that is null.

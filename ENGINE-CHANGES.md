# What the engine's formula plugin would change

Read from `plugins/formulas/src/formulas.ts`; nothing here was run against the engine.

## Calls

| Earlier local line | This library |
| --- | --- |
| `analyzeFormula(text)` | `parse(text)`: `{ ok, tree }` or `{ ok: false, problems }` |
| `typeFormula(tree, types)` | `check(tree, types)`, or `compile(text, types, { result })` for both |
| `typed.value.type` | `formula.kind`, `formula.nullable` |
| `evaluateTyped(typed, values)` | `formula.evaluate(values)`: `{ ok, value }` or `{ ok: false, reason, message, offset }` |
| `formulaDependencies(text)` | `formula.reads`, or `dependencies(tree)` |
| read `origin` `root`, `up`, `token` with an offset | `root`; `current` or `parent` with `levels`; `context` with `token` and `level` |
| read `steps` `key`, `index`, `each` | `field`, `index` (`null` when computed), `items`, and `values` for `{*}` |
| read `text`, `at`; `placeOf(tree, at)` | `start` and `end` of the read; `offset` of a problem |
| `problemMessageOf(problem)` | `problem.message` |
| `TypeSource.read(read, use, facts)` | `typeOf(place)`: the first name only; the type found answers the steps by `field(name)`, `item()`, `values()` |
| `TypeSource.position` | none: positions are always numbers and true/false |
| `ValueSource.read`, `items`, `reference`, `position` | `read(place)`: the first name or token; the steps are followed in the plain data given |
| `parseFormula`, `replaceDependencies`, `serializeAst` | `parse`, `rename`, `print` |
| `buildDependencyGraph`, `getTopologicalOrder` | the same |

| Reason before | Now |
| --- | --- |
| `unknown-field`, `not-scalar`, `invalid-value`, `non-finite` | the same; division by zero is `division-by-zero` |
| `size`, `budget` | `limit` |
| `needs-narrowing` | none: empty gives empty |
| `absent` | none: a missing item or neighbour is `null` |
| `upstream` | none, see below |

Links fit without a change of the library as long as rows are fetched first: `customer.discount` asks
`typeOf` for `customer` and that type for `discount`; `sum(orders.customer[*].amount)` needs `orders`
to be an object type with a list `customer`, and plain data of that shape.

## What the plugin uses and this library lacks

- a failure with an origin, given by the host for a value (`upstream`);
- a list whose items the host gives one at a time, and its refusal by size;
- `absentable` apart from `nullable`, and facts for narrowing;
- the host's own payload kept on a read between the check and the evaluation;
- renaming inside the author's text: `rename` with `print` writes the whole formula in canonical form.

## Requirements of the engine, part A

Sizes are estimates of non-test lines.

| # | Requirement | State | How, or what is missing |
| --- | --- | --- | --- |
| 1 | Two phases | met | `compile` once, `formula.evaluate` per row, synchronous; no parsing or checking on a row |
| 2 | Host-resolved reads | partly | Types and values come from the host, but it is asked for the first name and not for the whole path. Missing: a hook for whole reads and lists by `count` and `item(i)`, about 150–250; host problems at check, about 30; absentability, about 100 |
| 3 | Static analysis | met | `formula.reads`: origin, steps, path, `start` and `end`; line and column are for the caller to count |
| 4 | Rewrite and print | partly | `rename` and `print` keep the meaning. Missing: replacing only the renamed reads in the author's text, about 60; a rename by callback, about 40 |
| 5 | Outcomes, no throws | partly | Problems have a code, a message and an offset. An exception thrown by the host's own source is caught too and reported as `invalid-input`, without its text. Missing: `failed` values with an origin, about 60; `absent` apart from null, with 2 |
| 6 | Narrowing facts | not met | Not needed while empty gives empty: `nullable` of the result tells what may be empty, and `coalesce` clears it. Facts of conditions: about 200–300 |
| 7 | Strict, integer apart | partly | Nothing is converted silently, except numbers and true/false joined to text by `+`. Missing: the kind `integer` in types, signatures and results, about 80–120; until then the engine checks the value |
| 8 | Deterministic and pure | met | No time, random or environment; own powers, exponents and logarithms. `upper` and `lower` follow the Unicode version of the runtime |
| 9 | Safe | met | Table functions only, own enumerable data of plain objects only, bounded length, nesting and work |
| 10 | Small, typed, ESM | met | No runtime dependencies; types for `nodenext` and `bundler`; ESM and CommonJS |

## Why `compile` is the main entry

The plugin and schema-toolkit both parse, check, take the reads and keep the result for many rows.
`compile` is that sequence in one call, with the result kind checked where both check it by hand, and
the formula holds everything later additions need: a source may gain optional methods and an outcome
optional fields without a new entry. `parse`, `check` and `evaluate` stay for a caller that has only a
tree (a rename) or no types yet (an editor). `run` stays for a single call over plain data.

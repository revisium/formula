# @revisium/formula: what the new Revisium engine needs from the language and its API

## Purpose
The owner and the formula agent decided to **rewrite the formula language's syntax and API**. This file is the input
from the new Revisium engine (the consumer): part A is what the engine **must** have; part B is a proposed API; part C
is an opinion on syntax **from the ideal, most convenient design — not from how it was**. Parts B and C are proposals
to discuss with the owner; part A is binding unless the owner says otherwise.

Related task: `20261222-formula-kernel-rebase` in this folder (rebase of the old version-1 branch). If the rewrite
replaces that branch, that task's rebase becomes moot; its decisions still hold: release as a **minor** version
(0.11.0, no consumer of the current line to protect), keep the security rule of #22 (only built-in functions, only
own data properties), and nothing is pushed or published without the owner's word.

The consumer today: `/home/anton/revisium/research/poc/08-assembly/engine/plugins/formulas/src/formulas.ts`
(~780 lines) on the local build `1.0.0-kernel.2`; its tests `test/chains/*formula*`, `test/chains/kinds.test.ts`,
`test/chains/parity*.test.ts` in the same engine folder. Background: `research/poc/05-formulas`, `11-cross-formulas`,
`18-row-formulas` (QUESTION/RESULT/DECISION files).

## How the engine uses formulas (context)
A schema field `{ "$ref": "builtin:Formula", "x-with": { "result": { "type": "number" }, "expression": "price * qty" } }`
holds a value **computed** from its row and **stored** like any value (so old revisions read what was computed then).
The engine compiles each expression **once per schema version**, then evaluates it **per row** — on every write, after
renames/migrations/merges for every dependent row, in batches of up to millions of rows. Formulas can read:
- fields of the same row, nested objects and array items (`items[*].price`, `../rate`, `/root.field`);
- the array context: index, first/last, previous/next item (running totals: `#first ? qty : @prev.run + qty`);
- **forward across rows** through a link field (`customer.discount`, `product.category.discount`);
- **backward across rows**: aggregate over the rows of another table whose link points here
  (`sum(orders.customer[*].amount)`, `count(kids.parent[*])`).
The library does not know tables, links or storage: the engine resolves every read.

## A. Hard requirements (the engine needs exactly this)
1. **Two phases.** `compile` (parse + type-check against host-provided types) once; `evaluate` per row many times,
   **synchronous**, no I/O, no allocation-heavy reparsing (a compiled program is reused; #21's cached AST idea).
2. **Host-resolved reads.** Every path in an expression is a *read* the library hands to the host:
   - at compile time the host answers its **type** (JSON types `string | number | integer | boolean | null`, arrays,
     objects) with **nullability** and **absentability** (an `[n]` index or `@prev` at the edge may be absent), or a
     problem (`unknown-field`, `not-scalar`, …);
   - at evaluation the host answers its **value**, lazily; for a collection it answers `count` and `item(i)` lazily
     (aggregates over up to 1,000 rows; the host may answer `failed: size`).
   The read describes: its **origin** (current object, `n` levels up, row root, a neighbour item at an offset for an
   array level) and its **steps** (key, index, each-item `[*]`). Links and backlinks are the host's business: a
   backward read is a read whose steps the host recognises (today `orders.customer[*]`); see C for a clearer form.
3. **Static analysis without evaluation.** From the compiled program: the list of reads with their source positions
   (for the dependency graph, cross-table edges, cycle detection, and error messages), and the dependencies as paths.
4. **Rewrite and print.** Rename a read path (field moved/renamed, table renamed) in the AST and print the expression
   back as text, leaving everything else unchanged (stable, canonical printing). Round-trip `print(parse(x))` must
   keep meaning; ideally it keeps the user's text except the renamed part.
5. **Outcomes, never throws on data.** `evaluate` returns `value | absent | failed { reason, origin? }`; a failure
   carries the origin the host gave (so the engine can say "upstream row X failed"). Compile problems carry a stable
   code, a message and a place (line/column or offset). Only programmer errors throw.
6. **Narrowing facts.** The type checker knows conditions: after `isnull(x) ? … : x`, or `x ?? 0`, `x` is non-null;
   `#first ? … : @prev.y` proves `@prev` exists. The host is told which facts hold when typing a read (today `facts`).
7. **Strict and explicit.** No implicit coercion (`name * 2` with a string `name` is a compile error); integer vs
   number kept apart (the engine refuses a non-integer result for an integer field — the library should type `/` as
   number, `+ - *` of integers as integer).
8. **Deterministic and pure.** Same result on every platform and every run: deterministic math (`power`, `exp`,
   `ln`, `log10`, rounding) — no `Math.*` differences across engines; no time (`now`), no random, no environment.
9. **Safe.** Only built-in functions; only own data properties (never `__proto__`, `constructor`, getters); bounded
   expression length and nesting depth; evaluation cost linear in the data read.
10. **Small, typed, ESM.** TypeScript types shipped for `nodenext` consumers; no runtime dependencies beyond what the
    parser needs; tree-shakeable.

## B. Proposed API (ideal, for discussion)
```ts
import { compile, parse, print, rename } from '@revisium/formula';

// once per schema version
const program = compile('price * (1 - customer.discount / 100)', {
  types: {                         // host: types of reads
    read(read, facts) { return { ok: true, type: { kind: 'number', nullable: false } }; },
  },
  result: { kind: 'number' },      // expected result type: a mismatch is a compile problem
});
if (!program.ok) program.problems; // [{ code, message, at: { offset, line, column } }]

program.value.type;                // the result type
program.value.reads;               // [{ origin, steps, at }] — for dependencies, edges, cycles
// per row, synchronous, reused
const out = program.value.evaluate({
  read(read) { return { kind: 'value', value: 42 }; },
  items(read) { return { kind: 'items', count: 3, item: (i) => ({ kind: 'value', value: i }) }; },
});
// out: { kind: 'value', value } | { kind: 'absent' } | { kind: 'failed', reason, origin? }

// rewriting
const text2 = rename(text, (read) => /* new steps or undefined */ undefined);
print(parse(text).value);          // canonical text
```
- One entry (`compile`) instead of today's `analyzeFormula` + `typeFormula` + `evaluateTyped` + `formulaDependencies`
  + `buildDependencyGraph` + `getTopologicalOrder`. Dependency ordering across fields belongs to the host (the engine
  already orders across tables); the library may export a tiny helper but should not own the graph.
- Results are plain discriminated unions (`ok`/`kind`), no classes, no exceptions for data.

## C. Syntax opinion (ideal, not legacy)
- **One sigil for context, readable words**: `@row.total`, `@parent.rate`, `@prev.run`, `@next.qty`, `@index`,
  `@first`, `@last`, `@parent.index` — instead of today's mix of `/`, `../`, `@prev`, `#first`, `#index`. Plain
  names are always fields of the current object.
- **Null handling as operators**: `a ?? 0` instead of `coalesce(a, 0)`; `isnull(x)` becomes `x == null`; optional
  read `a?.b` only if the type checker can keep it simple.
- **Conditionals**: `cond ? a : b` (keep) and `and`/`or`/`not` as words (readable for non-programmers); `==`/`!=`
  with no type coercion.
- **Collections explicit**: `lines[*].amount` stays the only way to map over an array; aggregates `sum`, `count`,
  `min`, `max`, `avg`, `join(xs, sep = ", ")`, plus `any(xs, cond)`/`all(xs, cond)` only if cheap.
- **Backward reads explicit**: replace `orders.customer[*]` (looks like a forward path) with a named form, e.g.
  `sum(@referrers(orders.customer).amount)` or `sum(orders where customer = @row, amount)` — pick the one the
  type checker handles simplest; the point is that a reader sees "rows of another table pointing here".
- **Functions**: math `round(x, digits)`, `floor`, `ceil`, `abs`, `min`, `max`, `power`, `sqrt`, `exp`, `ln`,
  `log10`; text `concat`/`+` for strings (pick one: recommend `concat` and `&`, not overloaded `+`), `length`,
  `lower`, `upper`, `trim`, `contains`, `startsWith`, `endsWith`, `substring`, `replace`; conversion `number(x)`,
  `text(x)` explicit. Dates as ISO strings with `date(…)`, `addDays`, `diffDays` only if the owner wants dates now
  (no `now()`: not deterministic).
- **Case**: function names case-insensitive is friendly but makes printing ambiguous — prefer one canonical case
  (lower camel) and a clear error suggesting it.
- **No** user functions, loops, assignment, regex (cost and safety).

## Deliverable for the formula agent
Use A as acceptance criteria; discuss B and C with the owner before fixing them. Provide a migration note for the
engine's formulas plugin (what each current call becomes) so the engine can switch in one step once the new minor
is published; the engine's whole suite (`cd research/poc/08-assembly/engine && npm test`, needs PostgreSQL in a
container) must pass on it before the switch.

## Boundaries
- No push, PR, tag or publish without the owner's explicit word at that moment.
- Commits and PRs: plain messages, no AI attribution, no Co-Authored-By, no "Generated with".
- Talk to the owner in Russian, top level.

# Formula next: requirements for the from-scratch implementation

Local proof of concept. Goals, in the owner's words: better, more reliable, much less code, faster.
One evaluator, one tree, one function table. No legacy mode. Ships as a new minor version (0.11.0);
breaking changes are accepted because formulas have no real users yet.

## Owner decisions (2026-12-22)

1. **Types: strict, with text joining.** Types are checked against the table schema when the formula is
   saved, never against row data. No implicit conversion, with one exception: `+` where either side is a
   string, and `concat()`, accept numbers and booleans and turn them into text.
   `title + " — $" + price` works; `1 == "1"`, `"a" < 1`, `upper(1)`, `null + 1` are type errors.
2. **Missing values: empty gives empty; errors are returned with details.** An absent or null operand
   makes the result null (as in SQL). `avg`/`min`/`max`/`first`/`last` over an empty array give null;
   `sum` and `count` give 0. `coalesce` and `isnull` handle null explicitly. A computation that cannot
   be done (division by zero, non-finite result, invalid `tonumber` text, limits) is an error returned as
   a value with details: reason code, human message, position in the source. Nothing throws.
3. **Language scope.** Fix what is wrong today: `min`/`max` accept an array; `and`/`or` are variadic;
   `count`/`length`/`first`/`last` work over arrays of objects; nested wildcards
   (`sum(orders[*].items[*].amount)`); element-wise arithmetic inside an aggregate
   (`sum(items[*].qty * items[*].price)`). Add: dictionary values `d{*}`; replace-all in a string;
   the power operator `^`. Not in this version: filtered aggregates, dates, lookups across rows.
4. **Delivery.** The library plus the adaptation of `schema-toolkit`, both local, not pushed, not
   published. The new engine PoC is not touched; it gets a list of what to change.

## Design constraints (orchestrator)

- **Parser:** hand-written, no runtime dependency; ohm grammar stays in tests as the reference.
- **Staged API, one tree:** `parse(text) -> tree | error`; `check(tree, types) -> typed | problems`
  where `types` is a caller-supplied source answering "what is the type of this read here"
  (optional, nullable, array of, dictionary of); `evaluate(typed, values) -> outcome` where `values` is
  a caller-supplied source. Convenience wrappers over JSON data and a JSON-schema-like field map for
  the simple case. The typed tree is what callers cache; a built-in bounded cache keyed by source text
  serves the convenience wrappers.
- **Errors as values everywhere:** `{ ok: true, value } | { ok: false, reason, message, offset }`.
  Stable reason codes. Thin throwing wrappers only if `schema-toolkit` adaptation is cheaper with them.
- **Dependencies and rename on the tree:** reads listed precisely (origin: own object, root, relative
  depth, array context token; steps; whether through a wildcard); renaming a field rewrites the tree
  and prints it back, so `unit-price` becomes `["unit-price"]`, never a subtraction, an index stays an
  index, and a root path stays a root path. `@prev`/`@next` reads are dependencies.
- **Printing a tree back is exact:** parse(print(tree)) equals tree for every tree, including strings
  with control characters, very small and very large numbers, and calls on parenthesised expressions.
- **Security by construction:** the evaluator can only read own keys of plain data through the value
  source and call functions from the table. No property access on host objects.
- **Bounded work (audit findings A1–A4, B1–B3):** one work budget covers parsing, checking and
  evaluation, including reads of large arrays and dictionaries and arms that are never selected;
  a cap on the length of any string produced; `replace` treats the replacement literally (no `$&`,
  `` $` ``, `$'`); substring search and joins are charged to the budget; the cache is bounded by total
  source size, not only by entry count; no input may raise `RangeError` or exhaust memory.
- **Deterministic numbers:** `pow`, `exp`, `log`, `log10` and `round` give the same bits on every
  runtime (the fdlibm-based module of the earlier local line may be reused as is, as a separate module).
- **Identifiers:** as the current grammar (Unicode letters) unless the schema's field-name rule is
  narrower; bracketed names `["any text"]` are always available and validation accepts them.
- **Speed targets:** first parse of a short formula at least 10x faster than ohm; repeated evaluation
  no slower than current master (1–2 µs); bundle smaller than master's 43 KB main chunk.
- **Size target:** 1,500–2,500 non-test lines excluding the spec data file and the math module.
- **Docs:** README, SPEC.md and the spec object for agents regenerated from one source and executed
  as tests; every documented example runs.

## Default limits (owner, 2026-12-22: "reasonable limits by default are needed")

On by default, every one overridable by the caller, each violation a returned error naming the limit
and its value. Chosen so that no realistic formula or row meets them, and the worst case stays in the
low milliseconds and a few megabytes.

| Limit | Default | Reason |
|---|---|---|
| Source length | 10,000 characters | as today; the meta-schema already caps it |
| Nesting depth (parentheses, brackets, call arguments, ternaries) | 64 | no realistic formula nests deeper; flat chains of any length within the source limit do not count |
| Tree nodes | 5,000 | a 10,000-character source cannot usefully hold more |
| Length of any string produced | 1,000,000 characters | larger than any text field value; stops doubling attacks at once |
| Work per evaluation | 1,000,000 steps | one step per node visited, item read, key read and per 64 characters of string work; about 10 ms worst case |
| Cache | 1,000 formulas and 2 MB of source text in total | bounded by size, not only by count |

Overriding is part of the public API at every level: each entry point of the library takes an optional
`limits` object (any subset; missing keys keep their defaults; invalid values such as `NaN`, negative
or `undefined` are rejected, never treated as "no limit"), and `schema-toolkit` passes a caller's
`limits` through its formula functions so that core or any other consumer can set its own.

The exact numbers are verified by measurement in the last stage: worst-case time and memory at each
limit are reported, and a number is lowered if its worst case exceeds 50 ms or 50 MB.

## Inputs

- Feature inventory: scratchpad `formula-inventory/INVENTORY.md` (749-expression corpus with results).
- Consumers and product needs: scratchpad `formula-consumers/REPORT.md`.
- Security audit: scratchpad `formula-audit2/REPORT.md` and probes.

## Rulings after stage 2 (orchestrator, 2026-12-22)

- Work is charged by cost weights, not a flat step: 1 per node and item, 1 per 16 characters of text
  built, 10 for `pow`/`exp`/`log`, number-to-text, `tonumber` and each dictionary key, 20 for `round`.
  The `work` default stays 1,000,000.
- Cache default: 1,000 formulas and 400,000 characters of source in total.
- Text is measured in code points, not UTF-16 units, in `length`, `left`, `right` and the string-length
  limit, so a result never contains half of a character and matches what the database counts.
- `run` without a schema keeps the typed formula of the previous call for the same source and reuses it
  while the data keeps the same kinds; a mismatch falls back to deriving types again. Repeated
  evaluation through `run` must cost about what typed evaluation costs.
- Size: the 1,300-line target for the core was missed (2,349). Accepted for now; a reduction pass
  comes after all behaviour is in place (stage 5), not before.
- A dictionary with millions of keys cannot be bounded by the work budget (the runtime lists the keys
  first). Documented as the caller's row-size concern.

## Rulings after stage 3 and the language design (orchestrator, 2026-12-22)

- The language is redesigned: `LANGUAGE.md` (the Fable proposal, chosen over the Astra one where they
  differ, by the owner's rule) is the authority for syntax, paths, kinds, null rules, functions and
  reason codes. It replaces the language rules listed for stage 2. The owner's decisions above stay.
- The library ships as a major version, 1.0.0.
- `compile` is the main entry; `./editor` is removed; non-enumerable fields stay invisible.
- Cache default: 1,000 formulas and 100,000 characters of source in total.
- Errors: the library returns them as values; a consumer stores null plus the error for the field and
  does not reject the row; a formula that depends on a failed field fails with reason `upstream`.
- Size is now a hard goal, measured as non-blank non-comment lines: master has about 2,000 lines of
  real code (3,076 with its spec data); after stage 3 the new library has 4,382 in `src/core` and
  `src/syntax` (math excluded). Target after stage 4: 3,000 or fewer for `src/core` + `src/syntax`
  + `src/dependency-graph.ts`, math and generated/docs data excluded.

## Rulings after stage 4 (owner, 2026-12-22)

- No legacy: nothing of the old language, no migration helper, no hints kept only for old habits unless
  they name the right new form.
- `format(value, digits)` is added (`LANGUAGE.md`, Amendment 2).
- `exp`, `ln`, `log10` and `^` use the runtime's built-in math; the own fdlibm copy is removed. Results
  are the same within one runtime version; a last-digit difference between engines is accepted.
- The cache defaults above no longer apply: `run` has no cache, `compile` once is the fast path.

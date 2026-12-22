# Moving to the new formula core

The old evaluator is gone. One implementation checks a formula against the types of the fields,
then computes it over rows. Nothing throws on a formula or on data: outcomes are values.

## What gives another result

Over the row of the [README](./README.md#the-language). A refusal is its reason code; the tests run
the last column.

| Formula | Before | Now |
| --- | --- | --- |
| `price / stock` | `Infinity` | `division-by-zero` |
| `sqrt(-1)` | `NaN` | `non-finite` |
| `note + 1` | `1` | `null` |
| `note + "!"` | `"null!"` | `null` |
| `upper(note)` | `"NULL"` | `null` |
| `concat(name, note)` | `"Annnull"` | `null` |
| `sum(note)` | `0` | `type-mismatch` |
| `name * 2` | `NaN` | `type-mismatch` |
| `price == "100"` | `true` | `type-mismatch` |
| `name && active` | `true` | `type-mismatch` |
| `length(price)` | `3` | `type-mismatch` |
| `if(active, 1, "x")` | `1` | `type-mismatch` |
| `size.none * 2` | `NaN` | `unknown-field` |
| `items[5].price + 1` | `NaN` | `null` |
| `tags` | the list | `not-scalar` |
| `sum(items[*].price * items[*].quantity)` | `0` | `40` |
| `max(scores)` | `NaN` | `5` |
| `and(active, active, stock > 0)` | `true` | `false` |
| `round(1.005, 2)` | `1` | `1.01` |
| `round(-2.5)` | `-2` | `-3` |
| `tonumber("abc")` | `NaN` | `invalid-value` |
| `toboolean("false")` | `true` | `false` |
| `length("😀")` | `2` | `1` |
| `sum(rates{*})` | throws | `3` |

The result over a corpus of 749 expressions, with the rule behind each difference, is in
`src/__tests__/fixtures/corpus-results.json`.

## Exports

| Old export | Now |
| --- | --- |
| `parseFormula` | replaced: `parse` gives the tree, `dependencies` what it reads |
| `parseExpression` | replaced: `dependencies`; `minVersion` and `features` are removed |
| `validateFormulaSyntax`, `validateSyntax` | replaced: `parse`, or `compile` to check the fields too |
| `evaluate(expression, context)` | replaced: `run(source, data)`; the name `evaluate` is now the last stage |
| `evaluateWithContext` | replaced: `run(source, rootData, { itemData, currentPath, arrayContext })`, or `compile` once and `evaluate` per row |
| `inferFormulaType` | replaced: `compile(source, fieldTypes(...))` gives `kind` and `nullable` |
| `serializeAst` | replaced: `print` |
| `replaceDependencies` | replaced: `rename` |
| `buildDependencyGraph`, `detectCircularDependencies`, `getTopologicalOrder` | kept; no recursion |
| `DependencyGraph`, `CircularDependencyResult`, `TopologicalOrderResult` | kept |
| `ASTNode` | kept as a type; a root or a relative path is `{ name }` and `{ levels, name }`; nodes are frozen |
| `ArrayContext`, `ArrayLevelContext` | replaced: `JsonContext['arrayContext']`, `ArrayLevel` |
| `FieldTypes`, `InferredType` | replaced: `FieldDescription`, `ScalarKind \| 'null'` |
| `MAX_EXPRESSION_LENGTH` | replaced: `defaultLimits.sourceLength` |
| `FormulaContext`, `FormulaResult`, `EvaluateContextOptions`, `ParseResult`, `ParsedExpression`, `SyntaxValidationResult`, `FormulaAnalysis`, `FormulaFeature`, `FormulaMinorVersion`, `XFormula`, `ParsedPath`, `PathSegment`, `PathValidationResult` | removed: no consumer |
| `./spec` | kept: `version`, `description`, `syntax`, `functions`, `features`, `schemaUsage`, `examples`; `versionDetection`, `parseResult`, `astUtilities`, `apiExamples` are removed |
| `./editor` | removed: no consumer |

## Code

### Validating a formula against a table

```ts
// before
const { dependencies } = parseExpression(expression);
const type = inferFormulaType(expression, fieldTypes);
```

```ts
// after: unknown fields, wrong kinds, `../` and `@prev` in one call
const outcome = compile(expression, fieldTypes(fields, 'items[*]'), {
  result: 'number',
  currentPath: 'items[*]',
});
const error = outcome.ok ? undefined : outcome.problems[0];
// error.reason, error.message, error.offset
```

`fields` describes the root of the table: `{ rate: 'number', items: [{ price: 'number', note: 'string?' }] }`.
Any object with `typeOf` can answer from a schema instead.

### Computing

```ts
// before
try {
  value = evaluateWithContext(expression, { rootData, itemData, currentPath, arrayContext });
} catch (error) {
  fail(error.message);
}
```

```ts
// after
const outcome = run(expression, rootData, { itemData, currentPath, arrayContext, limits });
if (outcome.ok) {
  value = outcome.value;
} else {
  fail(outcome.message);
}
```

`undefined` is no longer a result: a missing value is `null`. With `compile`, the row goes to
`formula.evaluate(jsonValues({ rootData, itemData, currentPath, arrayContext }))`.

### Ordering computed fields

```ts
// before: strings such as `../price` or `items[*].price`, parsed by hand
const { dependencies } = parseFormula(expression);
```

```ts
// after: paths from the root, whatever way the formula spells them
const found = dependencies(tree, 'items[0]');
const needed = found.ok ? found.reads.map((read) => read.path) : [];
const isNeeded = needed.some((path) => path !== undefined && matchesPath(path, 'items[0].price'));
```

`items[*].price` matches `items[0].price`. A read that ends at a list or an object, such as
`count(items)`, matches that place only and not the fields below it.

### Renaming and moving fields

```ts
// before: a map from dependency strings, one per spelling
serializeAst(replaceDependencies(ast, { '../tax': '../vat' }));
```

```ts
// after: places in the schema; the formula itself is at `field`
const renamed = rename(tree, {
  field: 'items[*].total',
  moves: [{ from: 'config.tax', to: 'config.vat' }],
});
const text = renamed.ok ? print(renamed.tree) : expression;
```

All moves apply at once. A field whose name is not a plain word is written with `pathText`. When the
formula moves too, its own move is one more entry. A read that cannot be written from the new place is
refused with the reason `unreachable`.

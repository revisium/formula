# What changed from 0.10

The language and the API are new, and nothing of the old ones is kept. This note is for a person who
knows 0.10; the language itself is in the [README](./README.md) and the [specification](./SPEC.md).

## Behaviour

- A formula is checked against the types of the fields before any row is read. Nothing is thrown:
  outcomes are values with a reason code, a message and an offset.
- Null gives null, text and numbers never mix silently, a division by zero is an error.
- `sum(items[*].price * items[*].qty)` works item by item.
- Results are the same on every runtime, but for the last digit of `^`, `exp`, `ln` and `log10`.

## Language

| 0.10 | Now |
| --- | --- |
| `a + "text"`, `concat(a, b)`, `tostring(x)` | a template: `"{a}text"`, `"{a}{b}"`, `"{x}"` |
| `["unit-price"]`, `a["b c"]` | `` `unit-price` ``, `` a.`b c` `` |
| `a["name"]` of an object | `a.name` |
| `d.key` of a dictionary | `d["key"]`, `d[expression]` |
| `d{*}` | `d[*]` |
| `/config.tax` | `@row.config.tax` |
| `../rate`, `../../rate` | `@parent.rate`, `@parent.@parent.rate` |
| `#index`, `#length` | `@index`, `@count` |
| `#first`, `#last` | `@index == 0`, `@index == @count - 1` |
| `#parent.index`, `@parent.prev` | `@outer.@index`, `@outer.@prev` |
| `#root.index`, `@root.prev` | the right number of `@outer.` |
| `c ? a : b` | `if(c, a, b)`, `if(c1, a, c2, b, d)` |
| `&&`, `\|\|`, `!`, `and()`, `or()`, `not()` | the operators `and`, `or`, `not` |
| `x == null`, `x != null` | `isnull(x)`, `not isnull(x)` |
| `pow(a, b)` | `a ^ b` |
| `-a ^ b`, `a ^ b ^ c` | parentheses are asked for |
| `log(x)` | `ln(x)` |
| `sum(scores)` | `sum(scores[*])`, for every aggregate |
| `length(list)` | `count(list[*])` |
| `first(l)`, `last(l)` | `l[0]`, `l[-1]`; `first(l[*])` skips null items |
| `l[i - 1]` with a negative index | null: only a written `l[-1]` counts from the end |
| `join(l)` | `join(l[*], ",")` |
| `replace` of the first occurrence, `replaceall` | `replace` replaces all |
| `left(t, n)`, `right(t, n)` | `substring(t, 0, n)`, `right(t, n)` |
| `tonumber(t)` | `number(t)` |
| `toboolean(t)` | `t == "true"` |
| `sign(x)` | `if(x > 0, 1, x < 0, -1, 0)` |
| `MAX`, `Upper` | lower case only |
| — | `format(x, 2)`, `find(t, part)`, `nullif(x, y)` |
| — | `@key`, `keys(d)`, `rates[currency]`, whole numbers apart from numbers |

## API

| 0.10 | Now |
| --- | --- |
| `parseFormula`, `parseExpression` | `parse` gives the tree, `dependencies` what it reads |
| `validateFormulaSyntax`, `validateSyntax` | `parse`, or `compile` to check the fields too |
| `evaluate(expression, context)` | `run(source, data)` |
| `evaluateWithContext` | `run(source, rootData, { field })`, or `compile` once and `formula.evaluate` per row |
| `itemData`, `currentPath`, `arrayContext` | `field: 'orders[0].lines[1].total'`, the rest is found in the row |
| `inferFormulaType` | `compile(source, fieldTypes(...))` gives `kind` and `nullable` |
| `serializeAst` | `print` |
| `replaceDependencies` | `rename`: only the paths that change are rewritten |
| `ASTNode` | none: a tree is opaque |
| `FieldTypes`, `InferredType` | `FieldDescription`, `ScalarKind`; `string` is `text` |
| `MAX_EXPRESSION_LENGTH` | `defaultLimits.sourceLength` |
| `buildDependencyGraph`, `detectCircularDependencies`, `getTopologicalOrder` | the same |
| `./spec` | another shape: `syntax`, `functions`, `features`, `schemaUsage`, `examples` |

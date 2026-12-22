# Formula language, version 1 — design proposal (Fable)

One proposal. Everything below is the language as I would ship it; alternatives are only in section 8
and the open questions in section 10.

Three ideas carry the whole design:

1. **Three ways to address data, and they never overlap.** A *name* is a declared field of an object
   (`price`, `owner.name`). *Brackets* take an element of a container — a list by number, a dictionary
   by text key, `[*]` for every element. An *`@` word* is the place of the formula (`@row`, `@parent`,
   `@index`, `@prev`). A word without `@` is always a field; a word with `@` is never a field.
2. **One null rule and one each-item rule.** Null in, null out — for every operator and function except
   the five forms made to deal with null (`isnull`, `coalesce`, `and`, `or`, `if`). An expression that
   reads `[*]` is computed once for each item and must end in an aggregate.
3. **One spelling per meaning.** Every duplicate named in the brief is decided, and the two traps where
   spreadsheet people and programmers silently disagree (`-2 ^ 2`, `2 ^ 3 ^ 2`) are syntax errors that
   ask for parentheses.

---

## 1. The language in one page

> A formula computes one value — a number, a text, true/false, or null — from the row it belongs to.
>
> **Values.** `12`, `1.5`, `1e-7`; `"text"` or `'text'` (escapes `\"` `\'` `\\` `\n` `\t` `\r` `\u{1F600}`);
> `true`, `false`; `null`.
>
> **Fields.** `price` is a field of the object the formula is in. `owner.name` goes inside an object.
> A name that is not a plain word goes in braces: `{unit-price}`, `owner.{first name}`.
>
> **Lists and dictionaries.** `items[0]` is the first item, `items[-1]` the last, `items[n]` the n-th.
> `rates["USD"]` or `rates[currency]` is the entry of a dictionary with that key. A missing item or key
> is null. `items[*]` means *each item*: `items[*].price` is the price of each item,
> `orders[*].lines[*].qty` the quantity of each line of each order, `rates[*]` each value of a dictionary.
>
> **Where the formula is.** `@row.x` reads field `x` of the whole row. `@parent.x` reads the object
> one level up, `@parent.@parent.x` two levels up (lists and dictionaries are not levels: the parent of
> an item is the object that holds the list). Inside a list: `@index` (from 0), `@count`, and the
> neighbouring items `@prev`, `@next` (null at the ends). `@outer.@index` asks the same about the next
> list out. Inside a dictionary: `@key`.
>
> **Operators**, loosest first: `or`; `and`; `not`; `== != < <= > >=`; `+ -`; `* / %`; unary `-`; `^`.
> Use parentheses freely. `+` also joins text with text, numbers or true/false: `title + " — $" + price`.
> Nothing else converts: `"1" == 1` is refused when the formula is saved.
>
> **Each item.** An expression that reads `[*]` is computed for each item, and an aggregate folds the
> results into one value: `sum(items[*].price * items[*].qty)`,
> `sum(if(items[*].gift, 0, items[*].price))`, `join(upper(tags[*]), ", ")`. All `[*]` in one such
> expression must walk the same list. A list field can be given to an aggregate as it is: `sum(scores)`.
>
> **Null.** A missing or null value makes the result null. `isnull(x)` tests, `coalesce(x, y, …)`
> replaces. `false and x` is false and `true or x` is true even when `x` is null. `if` with a null
> condition gives null. Aggregates skip null items; of no items `sum` and `count` are 0, the others null.
>
> **Errors.** Division by zero, a number that is not finite, text that is not a number, a limit
> exceeded: the result is an error with a reason, not a value. Guard with `if`.
>
> **Functions** (lowercase only): `if(cond, a, b)` · `if(c1, a, c2, b, …, else)` · `isnull` · `coalesce`
> · `round(x, digits)` `floor` `ceil` `abs` `sign` `sqrt` `exp` `ln` `log10` `min` `max`
> · `length` `upper` `lower` `trim` `left` `right` `substring` `replace` `contains` `startswith` `endswith`
> · `text(x)` `number(text)` · aggregates `sum` `avg` `min` `max` `count` `join(list, separator)`
> `includes(list, value)` · `keys(dictionary)`.

That is the whole language: 12 binary operators, 2 prefix operators, 8 context words, 33 functions.

---

## 2. Paths

### 2.1 The model

A path is a **start** followed by **steps**.

| Start | Reads |
|---|---|
| `name` or `{any name}` | a declared field of the **current object** |
| `@row` | the root object of the row |
| `@parent`, `@parent.@parent`, … | the object 1, 2, … levels above the current object |
| `@prev`, `@next` | the item before / after, in the nearest enclosing list |
| `@index`, `@count` | position in, and size of, the nearest enclosing list (integers, index from 0) |
| `@key` | the key of the nearest enclosing dictionary entry (text) |
| `@outer.` before any of the five words above | the same question about the next enclosing list or dictionary; repeatable |

| Step | Applies to | Reads | Kind of the result |
|---|---|---|---|
| `.name`, `.{any name}` | object | a declared field | the field's kind; nullable if the field is optional or nullable, or the object may be null |
| `[integer expression]` | list | the item at that index, negative from the end | item kind, always nullable (out of range is null) |
| `[text expression]` | dictionary | the entry with that key | value kind, always nullable (missing key is null) |
| `[*]` | list or dictionary | each item / each value | makes the expression *per-item* (section 3.3) |

The split mirrors JSON Schema exactly: `properties` are reached with a dot, `items` and
`additionalProperties` with brackets. Consequences that keep the rules small:

- A dot step is always static: the name is checked against the schema when the formula is saved, it is
  listed as a dependency, and a rename rewrites it. There is no computed field name.
- A bracket step is always a lookup in a container whose contents the schema does not enumerate; its
  result is always nullable; the dependency is the container.
- `owner["name"]` (object with brackets) and `rates.USD` (dictionary with a dot) are refused at save
  time with a message that shows the right form. Each read has exactly one spelling.
- A quoted name is just a name: `{unit-price}` may stand wherever `name` may, at the start or after a
  dot. `{price}` and `price` are the same name; the canonical printer writes the bare form whenever the
  name is a plain word and not a reserved word.

### 2.2 The current object, parents, and the two ladders

**The current object** is the object that directly holds the computed field. If the computed value is
itself a list item or a dictionary value (a formula on the items of a list of numbers), the current
object is the nearest enclosing object.

**`@parent`** is the nearest object above the current object. Lists and dictionaries are skipped: for
an item of `lines`, the parent is the order that holds `lines`, not the list. For an object nested in
an item (`lines[*].size`), the parent is the item. `@parent` above the row is refused at save time.

**Position words** (`@index`, `@count`, `@prev`, `@next`, `@key`) describe the **nearest enclosing
container the formula sits in**, however many plain objects are in between. `@outer.` moves the question
one container out. `@index`, `@prev`, `@next` need that container to be a list; `@key` needs a
dictionary; `@count` takes either. A wrong or missing container is refused at save time
(`unknown-context`).

So there are two ladders, with two different words, because they count different things:

- `@parent` climbs **objects** — it answers "whose field do I read";
- `@outer` climbs **lists and dictionaries** — it answers "where do I stand".

Today both ladders are spelled `parent` (`../` and `#parent.index`) although `../` from `lines[*].size`
is the line while `#parent.index` from the same place is the order's index. Two words remove that.
Wrapping a field in an extra object changes its `@parent` paths and none of its position words.

Three levels deep — the schema `orders[*].lines[*].size`, formula in `size`, evaluated at
`orders[0].lines[1].size`:

| Formula | Reads |
|---|---|
| `w * h` | `orders[0].lines[1].size.w`, `.h` — the current object is `size` |
| `@parent.price` | `orders[0].lines[1].price` — the line |
| `@parent.@parent.discount` | `orders[0].discount` — the order (the list `lines` is not a level) |
| `@parent.@parent.@parent.taxRate` | the row; the same value as `@row.taxRate` |
| `@row.taxRate` | the row, from any depth |
| `@index` | `1` — the line's index: `lines` is the nearest list |
| `@outer.@index` | `0` — the order's index |
| `@outer.@outer.@index` | refused: there is no third list |
| `@prev.size.w` | `orders[0].lines[0].size.w` — `@prev` is the previous *item*, a line |
| `@outer.@prev.id` | null — order 0 has no previous order |
| `price` | refused (`unknown-field`): `size` has no `price`; bare names never fall back to outer objects |

In a formula of the row itself, `@row.a` is accepted and equals `a`; it differs in intent (it stays
correct when the formula's field is moved into a nested object) and the rename tool never needs to
convert one into the other.

A computed field may read itself through `@prev` (`coalesce(@prev.running, 0) + amount`) or through
`@next`, not both: the host computes items in list order or reverse order accordingly.

### 2.3 Every JSON shape

Kinds: `integer`, `number`, `text`, `boolean`; `K?` = may be null; `list of K`; `each K` = per-item
(must be inside an aggregate).

| Shape (schema) | Read | Kind |
|---|---|---|
| scalar field `price: number` | `price` | number |
| optional field (may be absent) `note?: string` | `note` | text? — absent reads as null |
| nullable field `coupon: string \| null` | `coupon` | text? |
| object `owner: { name }` | `owner.name` | text; the object itself is not a value, only `isnull(owner)` takes it |
| nullable object `customer: {…} \| null` | `customer.name` | text? — a step through null gives null |
| name with dash, space, dot | `{unit-price}`, `{ship to}.{zip.code}` | as declared |
| list of scalars `tags: string[]` | `tags[0]`, `tags[-1]`, `tags[i]` | text? |
| | `tags` in an aggregate, or `tags[*]` | each text |
| list of nullable scalars `scores: (number \| null)[]` | `scores[*]` | each number? — aggregates skip the nulls |
| list of objects `items: {price, qty}[]` | `items[0].price` | number? |
| | `items[*].price` | each number |
| | `count(items)` | integer |
| list of lists `matrix: number[][]` | `matrix[1][0]` | number? |
| | `matrix[*][0]` | each number? (first of every row) |
| | `matrix[*][*]` | each number (all cells, flattened) |
| | `count(matrix)` | integer (rows) |
| objects in lists in objects in lists | `orders[*].lines[*].qty`, `orders[0].lines[*].qty`, `orders[*].lines[0].qty` | each integer; each integer; each integer? |
| list in object in list | `orders[*].customer.tags[*]` | each text (flattened) |
| dictionary of scalars `rates: { [key]: number }` | `rates["USD"]`, `rates[currency]` | number? |
| | `rates[*]` | each number, in key order |
| | `keys(rates)` | each text, in key order, the same entries as `rates[*]` |
| dictionary of objects `stock: { [key]: {qty} }` | `stock["riga"].qty` | integer? |
| | `stock[*].qty` | each integer |
| dictionary in a list, list in a dictionary | `items[*].rates[*]`, `stock[*].batches[*].qty`, `stock["riga"].batches[0].qty` | each number; each integer; integer? |
| dictionary of lists, dictionary of dictionaries | `groups["a"][0]`, `groups[*][*]`, `i18n["en"]["title"]`, `i18n[*][*]` | K?; each K; K?; each K |
| optional or nullable list or dictionary | `tags[0]` → null; `tags[*]` → no items | a missing container has no items |

**Dictionary order.** `[*]` and `keys()` visit entries in ascending order of the key by Unicode code
point. Data order is not used: the database does not keep it (PostgreSQL `jsonb` reorders keys), and a
sum of fractions depends on order, so only a defined order gives the same bits everywhere. Sorting is
charged to the work budget.

### 2.4 Current forms: kept, renamed, merged, dropped

| Current | Becomes | Why |
|---|---|---|
| `price`, `address.city` | kept | |
| `["unit-price"]`, `a["b c"]` | `{unit-price}`, `a.{b c}` | one name syntax usable in every position; no leading-bracket primary; brackets mean one thing; no quote-in-quote when the formula sits in a JSON string |
| `a["name"]` with a plain name | `a.name` | merged |
| `items[0]`, `items[-1]`, `items[i]`, `items[*]` | kept | index must be of kind integer, checked at save time |
| `d{*}` | `d[*]` | merged: "each element of a container"; the schema says which container |
| `d.key`, `d["key"]` on a dictionary | `d["key"]` only; `d[expr]` added | a dictionary key is data, not a declared name; lookup by a key held in a field (`rates[currency]`) is the main use of a dictionary |
| `/config.tax` | `@row.config.tax` | resolves the `/` ambiguity: `/` is division and nothing else |
| `../rate`, `../../rate` | `@parent.rate`, `@parent.@parent.rate` | no second separator inside a path (the rename bug `../../config / vat` cannot be printed) |
| `#index`, `#length` | `@index`, `@count` | one sigil; `count` is also the function that counts a list |
| `#first`, `#last` | dropped: `@index == 0`, `@index == @count - 1` | duplicates |
| `@prev`, `@next` | kept | |
| `#parent.index`, `@parent.prev` | `@outer.@index`, `@outer.@prev` | the list ladder gets its own word |
| `#root.index`, `@root.prev` | dropped: the right number of `@outer.` | a shortcut that is a second spelling; the outermost list is always reachable |
| `first(items).price`, `last(items)` | `items[0].price`, `items[-1]` | duplicates of the index; steps after a call disappear from the grammar |
| — | `@key`, `keys(d)` | the key half of a dictionary was unreachable |

The awkward spots listed in the brief: `1//2`, `/1abc`, `/true` are syntax errors (no root prefix).
`@parent. x` and `@parent.x` are the same (three tokens; white space never changes meaning). `1.x`,
`true.a`, `null(1)` do not parse (steps follow only a path start; calls need a function name). White
space is space, tab, line feed, carriage return and nothing else. `-1` is still a unary minus applied to
`1` — invisible to the user, `items[-1]` works because an index is an expression. One prefix, `@`.

### 2.5 Reads across rows (host capability; the syntax is fixed now)

The library does not know tables. Every path is handed to the host as a *read* — an origin and steps
(2.6) — and the host answers its kind at save time and its value at evaluation.

**Forward through a link** needs no syntax. A link field is, for the formula, an object that may be
null: the host answers `customer` as "object with these fields, nullable".

```
price * (1 - coalesce(customer.discount, 0) / 100)      one hop
product.category.discount                                two hops
sum(lines[*].product.price * lines[*].qty)               a hop in each item
```

A host without links answers `unknown-field` or "text" for the link field; nothing in the language
changes when links arrive.

**Backward — the rows of another table whose link points to this row** — is a path start of its own:

```
@referrers(orders.customer)                 list of rows of table `orders` whose field `customer` links here
sum(@referrers(orders.customer)[*].amount)
count(@referrers(kids.parent))
sum(if(@referrers(orders.customer)[*].paid, @referrers(orders.customer)[*].amount, 0))
```

The argument is not an expression: it is a table name, a dot, and the path of the link field inside
that table (names, braces allowed; `[*]` allowed where the link sits inside a list:
`@referrers(orders.lines[*].product)`). The result is a list of row objects; everything after it is
ordinary (`[*]`, fields, aggregates, the each-item rule). It is in the grammar from the first version;
the plain-JSON host refuses it with `unknown-context`, so enabling it in the engine breaks no formula.
The form reads as what it is, cannot be confused with a field path, and its argument is a static,
renameable reference to a table and a field.

Room kept for later, each addable without breaking a saved formula: new `@` words (the set is closed,
so an unknown `@word` is an error today); new functions (a field may share a function's name, a call
needs `(`); a filter step `list[? condition]` (`?` is unused today); date functions over text or a new
kind; the reserved words `in`, `is`, `where`.

### 2.6 What a read looks like to the host

| Part | Values |
|---|---|
| origin | `own` · `parent(n)` · `row` · `neighbour(outer: k, offset: -1 \| +1)` · `position(outer: k, word: index \| count \| key)` · `referrers(table, fieldPath)` |
| steps | `field(name)` · `index(expression)` · `key(expression)` · `each` |
| place | start and end offset in the source |

Every path is exactly one read; the list of reads with places is available without evaluation
(dependencies, cross-table edges, cycles). A rename replaces names inside reads and the text is
rewritten in place by offsets, so the author's formatting survives; the canonical printer is used only
when a whole formula is generated. A name that stops being a plain word is printed in braces — a rename
to `unit-price` can never become a subtraction.

### 2.7 Compared with what people know

| Notation | Borrowed | Deliberately different |
|---|---|---|
| JSONPath (RFC 9535) | `.name`, `[0]`, `[-1]`, `[*]` over arrays and objects alike; `[? ]` reserved for filters | no `$` (it is `@row`: one sigil, words); no `..` descendant, slices or unions — they cannot be typed to one scalar kind cheaply; `['name']` is not a field (names use braces) |
| JSON Pointer | — | `/a/0/b` does not tell a key from an index and `/` is division |
| jq | `[]`-style iteration with implicit flattening of nested each-steps | no pipes, no leading dot, `[*]` instead of `[]` |
| JMESPath | projections `a[*].b`, flattening, functions over projections | no `[]` flatten operator (a second `[*]` does it), no multiselect |
| XPath | parent and sibling axes as named steps (`@parent`, `@prev`), `position()`/`last()` as `@index`/`@count` | `..` and `/` are not used; indexes start at 0, as JSON |
| Spreadsheets | function-call style, `if(cond, a, b)`, `^`, text in double quotes | names instead of cell addresses; `==` not `=`; lowercase function names only |
| Airtable / Notion | `{Field Name}` for names with spaces; fields referenced by bare name | no implicit conversion; null propagates instead of becoming `0` or `""` |

---

## 3. Kinds and conversion

### 3.1 Kinds

| Kind | Notes |
|---|---|
| `integer` | a number known to be whole; accepted wherever `number` is |
| `number` | finite IEEE double; never NaN, infinity or minus zero |
| `text` | well-formed Unicode; measured and compared by code point |
| `boolean` | |
| `null` | only the literal `null`, allowed only as a result branch of `if` |
| object, list, dictionary | exist only inside paths; an object can be given to `isnull`, a list to an aggregate or `isnull` |

Every kind is known when the formula is saved, from the schema, never from row data. Each expression
also carries "may be null", computed conservatively and reported with the result kind (section 4.3).

### 3.2 What combines

| Form | Operands | Result |
|---|---|---|
| `a + b`, `a - b`, `a * b`, `-a` | integer, integer | integer |
| the same, `a % b` | at least one number | number (`%` of integers is an integer) |
| `a / b`, `a ^ b` | numbers (integers included) | number |
| `a + b` | text with text, number, integer or boolean, on either side | text |
| `< <= > >=` | number with number, or text with text | boolean |
| `== !=` | two numbers, two texts or two booleans | boolean |
| `and`, `or`, `not` | booleans | boolean |
| `if(c, a, b, …)` | conditions boolean; results of one kind, or `null`; integer with number gives number | that kind |
| `coalesce(a, b, …)` | one kind | that kind |
| everything else of mixed kinds | | refused at save time, `type-mismatch` |

- The only conversion is text joining with `+`. A number becomes the shortest decimal text that reads
  back as the same number (ECMAScript number-to-text: `1.5`, `0.1`, `1e+21`, `1e-7`); booleans become
  `true` / `false`. `+` computes from the left: `1 + 2 + "x"` is `"3x"`, `"x" + 1 + 2` is `"x12"`.
- `text(x)` and `number(text)` convert explicitly. There is no conversion to boolean (`x == "true"`).
- Integer exists so that a formula for an integer field is known to be whole at save time: `qty * 2`
  is integer, `qty / 2` is number, `round(qty / 2)` is integer. `@index`, `@count`, `count`, `length`,
  `floor`, `ceil`, `round(x)` (without digits), `sign` give integers; `abs`, `min`, `max`, `sum` keep
  integer when all inputs are integer; an integer literal has no fraction and no exponent. An index,
  the count of `left`/`right`/`substring` and the digits of `round` must be integers.
- `%` is the remainder with the sign of the divisor (`-7 % 2` is `1`), as in spreadsheets and Python,
  so `x % n` is always within `0 … n-1` for a positive `n`.
- Text orders by code point (`"B" < "a"`, `"10" < "9"`); no locale, no normalisation.
- `upper` / `lower` use Unicode default case mapping without locale (`upper("ß")` is `"SS"`); `trim`
  removes the fixed ECMAScript white-space set. Case mapping of characters newer than the runtime's
  Unicode tables is the one place where two runtimes may differ; the specification names it.

### 3.3 Lists and the each-item rule

1. A **list read** is a path with at least one `[*]`, or `keys(d)`. Its **list** is the path up to and
   including its last `[*]`, compared as written after normalisation (`keys(d)` walks the same list as
   `d[*]`). Several `[*]` in one path flatten: `orders[*].lines[*].qty` is every line of every order.
2. An expression that contains a list read is **per-item**: it is computed once for each item of the
   list, with every other part of it (fields, constants, whole aggregates) computed once.
   Every operator and every non-aggregate function works this way — arithmetic, comparisons, `and`,
   `if`, `coalesce`, `isnull`, `upper`, `round`, an index (`matrix[*][pick]`).
3. All list reads in one per-item expression must have the **same list**. Otherwise: `mixed-lists`.
   `items[*].qty * items[*].price` pairs item with item; `items[*].qty * scores[*]`,
   `orders[*].no * orders[*].lines[*].qty` and `lines[*].qty * @row.orders[0].lines[*].qty` are refused.
4. A per-item expression may stand only as the list argument of an **aggregate** (`sum`, `avg`, `min`,
   `max`, `count`, `join`, `includes`), which folds it to one value. An aggregate call is an ordinary
   scalar again: `sum(items[*].qty * sum(items[*].qty))` is fine. A per-item formula result is refused
   (`not-scalar`).
5. An aggregate given a plain list field takes its items: `sum(scores)` is `sum(scores[*])`,
   `count(items)` is `count(items[*])`. Outside an aggregate argument a list is one value and is not
   computed with: `scores * 2` is refused with "write `scores[*] * 2`"; `isnull(tags)` asks whether the
   list is missing, `isnull(tags[*])` asks it of each item.
6. Items are visited in list order, dictionary entries in key order. A missing (null) list or dictionary
   on the way has no items. Aggregates skip null results.

Conditional aggregates need nothing more: "sum where" is `sum(if(cond, x, 0))`, "count where" is
`sum(if(cond, 1, 0))`, "average / min / max where" is `avg(if(cond, x, null))`, because nulls are
skipped. A dedicated filter step (`items[? qty > 1].price`) can be added later as a shorter spelling.

`count` does not take true/false items: `count(items[*].price > 10)` would count the items that *have*
a price, which is never what the author means. It is refused with the message "to count where a
condition holds write `sum(if(…, 1, 0))`".

---

## 4. Null and errors

### 4.1 Rules

1. A field that is null, an optional field that is absent, a step through a null object, an index out
   of range, a dictionary key that is not there, a neighbour beyond the end of the list: all read as
   **null**. The language has one empty value.
2. **Null in, null out**: an operator or function with a null operand gives null. The exceptions are
   exactly `isnull`, `coalesce`, `and`, `or`, `if`, and aggregates (which skip null items).
3. The literal `null` is not an operand. It may stand only as a result branch of `if`. `x == null` is
   refused at save time: "use `isnull(x)`".
4. **Errors are values.** A computation that cannot be done gives an error `{ reason, message, offset }`
   and the whole formula's result is that error. Nothing throws.
5. Operands are computed left to right, **all of them**, so an error in one is reported even when
   another is null (`noNumber + 1 / zero` is `division-by-zero`). Only `and`, `or`, `if`, `coalesce`
   and `includes` stop early, and what they skip is not computed: `false and 1 / zero > 1` is false.
   Nor is it charged, but for `and` and `or`, which cost 1 for each operand, skipped or not.
   `includes` computes its second argument first, then the items up to the first equal one.
   In a per-item expression this holds for each item.

### 4.2 Null behaviour of every form

| Form | With a null |
|---|---|
| `+ - * / % ^`, unary `-`, text joining | null |
| `== != < <= > >=` | null (comparison with something unknown is unknown) |
| `not x` | null |
| `a and b` | false if either side is false; otherwise null |
| `a or b` | true if either side is true; otherwise null |
| `if(c, a, b, …)` | conditions are tried in order; a null condition gives null at once; the chosen branch is returned as it is |
| `isnull(x)` | true / false, never null |
| `coalesce(a, b, …)` | the first non-null; null only if all are |
| `.field` on a null object, `[i]` on a null list, `[k]` on a null dictionary | null |
| `[i]` with a null index, `[k]` with a null key | null |
| `[*]` over a null list or dictionary | no items |
| scalar functions (`round`, `upper`, `replace`, `min(a, b)`, `text`, `number`, …) | null if any argument is null |
| `sum`, `count` | null items skipped; no items: `0` |
| `avg`, `min(list)`, `max(list)` | null items skipped; no items: null |
| `join(list, sep)` | null items skipped; no items: `""`; null separator: null |
| `includes(list, v)` | null items never match; null `v`: null |
| `keys(d)` | no items for a null dictionary |
| `@prev`, `@next` at the end of the list | null; `@prev.x` null |

A missing list is treated as a list without items (so `sum` is 0), not as a null operand: the owner's
rule already says that the sum of nothing is 0, and `isnull(list)` tells the two apart when it matters.

### 4.3 Nullability of the result, and narrowing

Null handling is never mandatory: any formula that type-checks is saved. The checker still reports
whether the result **may be null**, so a host can refuse a nullable formula for a field that must not
be null. To keep that report useful it narrows, without ever refusing: inside `coalesce(x, …)` the
result is non-null if any argument is; in `if(isnull(p), a, b)` the path `p` is non-null in `b` (and
with `not isnull(p)`, in `a`); in `if(@index == 0, a, b)` `@prev` exists in `b`; `a and b` passes the
facts of `a` to `b`. The facts in force are passed to the host with each read at type time.

### 4.4 Reason codes

Found when the formula is saved (*problems*; each has message and offset):

| Code | Meaning |
|---|---|
| `syntax` | the text is not a formula; includes targeted hints for `&&`, `\|\|`, `!x`, `=`, `? :`, `/x`, `../x`, `#x`, `a ^ b ^ c`, `-a ^ b`, an unknown escape |
| `limit` | source length, nesting or node count exceeded; names the limit |
| `unknown-field` | a name the schema does not have at that place |
| `unknown-function` | a call of a name that is not in the function table (the message suggests the lowercase or nearest name) |
| `unknown-context` | an `@` word that does not exist, or has no meaning here (`@parent` in the row, `@index` outside a list, `@key` outside a dictionary, `@referrers` without host support) |
| `arity` | wrong number of arguments |
| `type-mismatch` | kinds do not fit the operator, function or step |
| `mixed-lists` | list reads of different lists in one per-item expression |
| `not-scalar` | the formula's result is an object, a list or per-item |
| `invalid-value` | a constant outside its domain: a number literal that is not finite, `round(x, 16)` |

Found when a row is computed (*errors*; each has message and offset, and the origin the host gave):

| Code | Meaning |
|---|---|
| `division-by-zero` | `/` or `%` by zero |
| `non-finite` | a result that is not a finite number: overflow, `sqrt(-1)`, `ln(0)`, `0 ^ -1` |
| `out-of-range` | an integer result beyond ±(2^53 − 1), where whole numbers stop being exact |
| `invalid-value` | an argument outside its domain: `number("12a")`, `round(x, 16)` computed |
| `limit` | produced text too long, or the work budget spent; names the limit |
| `data-mismatch` | the row holds a value of another kind than the schema declares (only if it is actually read) |
| `upstream` | a value the formula reads is itself an error (another computed field, a row behind a link) |

---

## 5. Operators and functions

### 5.1 Operators

`or` · `and` · `not` · `==` `!=` `<` `<=` `>` `>=` · `+` `-` · `*` `/` `%` · unary `-` · `^`.
Semantics in 3.2 and 4.2; precedence in 6.3.

### 5.2 Functions (33)

K = any one scalar kind; `list` = a list field or a per-item expression.

| Signature | Meaning |
|---|---|
| `if(cond, then, else)` · `if(c1, v1, c2, v2, …, else)` | the value after the first true condition, otherwise the last argument; only the chosen value is computed |
| `isnull(x)` → boolean | whether `x` — a scalar, an object or a list — is null |
| `coalesce(a, b, …)` → K | the first argument that is not null; later ones are not computed |
| `round(x)` → integer · `round(x, digits)` → number | half away from zero, exact on decimal digits; digits −15 … 15 |
| `floor(x)`, `ceil(x)` → integer | |
| `abs(x)` → number/integer | |
| `sign(x)` → integer | −1, 0, 1 |
| `sqrt(x)`, `exp(x)`, `ln(x)`, `log10(x)` → number | natural logarithm is `ln`; same bits on every runtime |
| `min(a, b, …)`, `max(a, b, …)` → number/integer | of two or more numbers |
| `length(text)` → integer | code points |
| `upper(text)`, `lower(text)`, `trim(text)` → text | |
| `left(text, n)`, `right(text, n)` → text | first / last `n` code points; all of a shorter text; none for `n ≤ 0` |
| `substring(text, start, n)` → text | `n` code points from position `start` (from 0, negative from the end, as an index); clipped to the text |
| `replace(text, find, with)` → text | every occurrence, literally; an empty `find` changes nothing |
| `contains(text, part)`, `startswith(text, part)`, `endswith(text, part)` → boolean | case-sensitive; the empty text is contained in everything |
| `text(x)` → text | a number or boolean as `+` would write it |
| `number(text)` → number | text in JSON number form, otherwise `invalid-value` |
| `sum(list)` → number/integer | |
| `avg(list)` → number | |
| `min(list)`, `max(list)` → number/integer | the same names as the scalar forms: one list instead of two or more numbers |
| `count(list)` → integer | items that are not null; items of any kind except boolean |
| `join(list, separator)` → text | texts of the list with the separator between |
| `includes(list, value)` → boolean | whether an item equals the value; same scalar kind |
| `keys(dictionary)` → each text | the keys, in key order; pairs with `dictionary[*]` |

Function names are lowercase and case-sensitive. A field may have the name of a function: `max(max, 0)`.

### 5.3 Removed or renamed

| Current | Replacement | Why |
|---|---|---|
| `c ? a : b` | `if(c, a, b)` | one conditional; the form every spreadsheet user knows; chains become `if(c1, a, c2, b, d)`; frees `?` for filters |
| `&&`, `\|\|`, `!`, `and()`, `or()`, `not()` | `and`, `or`, `not` operators | one logic form, readable aloud; `not(x)` still parses |
| `concat(a, b, …)` | `a + b + …` | the owner fixed `+` for text; `text()` covers the all-numbers case |
| `pow(a, b)` | `a ^ b` | one power |
| `length(list)` | `count(list)` | `length` measures text, `count` counts items |
| `first(l)`, `last(l)` | `l[0]`, `l[-1]` | duplicates |
| `replace` (first only), `replaceall` | `replace` replaces all | SQL, Python and spreadsheet `SUBSTITUTE` behave so; the documented slug example needs it; nobody asked for first-only |
| `tostring`, `tonumber` | `text`, `number` | named after the kind they give |
| `toboolean(t)` | `t == "true"` | no demand; one comparison does it |
| `log` | `ln` | `LOG` is base 10 in spreadsheets and natural in programming: the name was a trap |
| `x == null`, `x != null` | `isnull(x)`, `not isnull(x)` | one null test; `==` follows the null rule like every operator |
| `join(l)` with the default `","` | `join(l, ",")` | no hidden default |
| `#first`, `#last` | `@index == 0`, `@index == @count - 1` | duplicates |
| case-insensitive names (`MAX`, `Upper`) | lowercase only | one spelling, exact printing; the error names the right spelling |

### 5.4 Added now, and what waits

Added, with evidence:

- `^` and replace-all — asked for in the product documents (CONSUMERS section 4: ADR-0017, UC-0002,
  the slug example).
- element-wise expressions inside aggregates, generalised from arithmetic to every operator and
  function — `sum(items[*].qty * items[*].price)` is in three product documents; the conditional
  aggregates of BR-0004 and formula-v1.spec (`COUNT(items WHERE …)`) become expressible with `if`
  without new syntax.
- multi-branch `if` — nested conditionals are 44 of the 376 documented examples; comparable products
  have `IFS`/`SWITCH`. It is the same function with more arguments, not a new one.
- `substring` — every comparable product has it and the engine team lists it; `left`/`right` alone
  cannot cut from the middle.
- `keys`, `@key`, `d[expr]` — without them half of a dictionary is unreachable.
- `integer` kind — the engine refuses a fractional value for an integer field and needs to know at
  save time.

Waiting (no written demand found; each fits later as a function or the reserved filter step):
`any`/`all`, `median`, text `min`/`max`, `find`/position, `split`, `pad`/`repeat`, regular expressions,
number formatting, date and time functions, `xor`, catching errors (`iferror`), `switch`, a filter step,
`in`. Never: `now()`, `random()` (the UI story using `random()` contradicts reproducibility), user
functions, loops, assignment.

---

## 6. Grammar

### 6.1 Lexical rules

```
source      = well-formed Unicode text; no lone surrogates
whitespace  = U+0020 | U+0009 | U+000A | U+000D          (between any two tokens; never changes meaning)
identifier  = [A-Za-z_] [A-Za-z0-9_]*                    (not a reserved word)
braced      = "{" ( name-char | "\}" | "\\" )+ "}"       name-char = any character except "}", "\", U+0000–U+001F
context     = "@" [a-z]+                                 (one token; the set is closed)
number      = int [ "." digit+ ] [ ("e"|"E") ["+"|"-"] digit+ ]
int         = "0" | [1-9] digit*
string      = '"' ( char | escape )* '"'  |  "'" ( char | escape )* "'"
char        = any character except the quote in use, "\", U+0000–U+001F
escape      = "\\" | "\"" | "\'" | "\n" | "\t" | "\r" | "\u{" hex{1,6} "}"     (a code point that is not a surrogate)
punctuation = ( ) [ ] , . *  + - / % ^  == != < <= > >=
```

- Reserved words: `true false null and or not in is where`. A field with such a name is written in
  braces: `{in}`.
- Context words: `@row @parent @outer @index @count @key @prev @next @referrers`.
- Plain names are ASCII so that "what is a letter" never depends on a runtime's Unicode version;
  any other name is written in braces (`{цена}`); text literals hold any Unicode.
- A number is written as JSON writes it, without the sign: `007`, `.5`, `5.` are errors; `1e3` is 1000.
  A literal with neither fraction nor exponent is an `integer`. A letter or digit right after a number
  (`1abc`) is an error. A literal that is not finite, or an integer literal beyond 2^53 − 1, is
  `invalid-value`.
- An unknown escape (`\d`) is an error, never "the letter itself". A line break inside a text is
  written `\n`. Both quote styles exist because formulas are stored inside JSON strings (single quotes
  need no escaping there) while people type double quotes; the printer writes double quotes.
- Any other character outside a text or braces is a `syntax` problem.

### 6.2 Syntax (EBNF)

```
formula     = expr ;
expr        = or ;
or          = and { "or" and } ;
and         = not { "and" not } ;
not         = "not" not | comparison ;
comparison  = sum [ ( "==" | "!=" | "<" | "<=" | ">" | ">=" ) sum ] ;
sum         = product { ( "+" | "-" ) product } ;
product     = unary { ( "*" | "/" | "%" ) unary } ;
unary       = "-" negated | power ;
negated     = "-" negated | primary ;
power       = primary [ "^" exponent ] ;
exponent    = "-" exponent | primary ;
primary     = number | string | "true" | "false" | "null"
            | call | path | "(" expr ")" ;
call        = identifier "(" [ expr { "," expr } ] ")" ;
path        = start { step } ;
start       = name
            | "@row"
            | "@parent" { "." "@parent" }
            | { "@outer" "." } ( "@index" | "@count" | "@key" | "@prev" | "@next" )
            | "@referrers" "(" name "." linkpath ")" ;
linkpath    = name { "." name | "[" "*" "]" } ;
step        = "." name | "[" "*" "]" | "[" expr "]" ;
name        = identifier | braced ;
```

- An identifier followed by `(` is a call; otherwise it is a field. Calls take no steps and literals
  take no steps or calls, so `1.x`, `true.a`, `null(1)`, `f(x).y`, `f(x)()` and `{max}(1)` do not parse.
- `[` `*` `]` is three tokens: `items[ * ]` is fine; `[*` not followed by `]` is an error.
- `"@parent" "." "@parent"`: after `@parent`, a `.` followed by `@parent` climbs again and a `.`
  followed by a name reads a field, so a field called `parent` is never confused with a level.

### 6.3 Precedence and associativity

| Level (loosest first) | Operators | Associativity |
|---|---|---|
| 1 | `or` | left |
| 2 | `and` | left |
| 3 | `not` | prefix |
| 4 | `==` `!=` `<` `<=` `>` `>=` | none: `a < b < c` and `a == b == c` are syntax errors |
| 5 | `+` `-` | left |
| 6 | `*` `/` `%` | left |
| 7 | unary `-` | prefix |
| 8 | `^` | none: `a ^ b ^ c` is a syntax error |
| 9 | `.name` `[…]` call | postfix |

`-a ^ b` is a syntax error too: mathematics and Python read it as `-(a ^ b)`, spreadsheets as
`(-a) ^ b`, and the two audiences of this language are exactly those. The message says "write
`(-a) ^ b` or `-(a ^ b)`". The exponent may carry its own minus: `2 ^ -1`. `not a == b` is
`not (a == b)`.

### 6.4 Limits (unchanged defaults, all overridable)

Source 10,000 characters; nesting 64 (parentheses, brackets, call arguments); 5,000 nodes; any produced
text 1,000,000 code points; work 1,000,000 units per evaluation, charged per node, per item and key
visited (per-item expressions cost items × nodes), per 16 characters of text built or searched, with
weights for the slow operations and for sorting dictionary keys. A branch that is not chosen costs
nothing. Without the ternary, flat chains and `if` nesting are the only shapes and both are bounded by
the node and nesting limits.

---

## 7. Worked examples

Schema (`?` = optional, `| null` = nullable, `{ [key]: T }` = dictionary):

```
title: string            currency: string        taxRate: number
note?: string            coupon: string | null   unit-price: number
ship to: { city: string, zip.code: string }
config: { rounding: integer, labels: { [key]: string } }
rates: { [key]: number }
stock: { [key]: { qty: integer, reserved: integer | null } }
tags: string[]           scores: (number | null)[]        matrix: integer[][]
steps: integer[]
orders: [ { id: string, discount?: number,
            customer: { name: string, vip: boolean } | null,
            lines: [ { sku: string, price: number, qty: integer, gift: boolean,
                       size: { w: integer, h: integer }, tags: string[] } ] } ]
```

Row:

```json
{ "title": "Spring sale", "currency": "USD", "taxRate": 0.25, "coupon": null, "unit-price": 9.5,
  "ship to": { "city": "Riga", "zip.code": "LV-1010" },
  "config": { "rounding": 2, "labels": { "en": "Total", "lv": "Kopā" } },
  "rates": { "USD": 1.25, "EUR": 1, "GBP": 0.75 },
  "stock": { "riga": { "qty": 10, "reserved": null }, "oslo": { "qty": 4, "reserved": 1 } },
  "tags": ["new", "sale"], "scores": [3, null, 5], "matrix": [[1, 2], [3]], "steps": [5, 7, 9],
  "orders": [
    { "id": "A", "discount": 0.25, "customer": { "name": "Ann", "vip": true }, "lines": [
      { "sku": "pen", "price": 10, "qty": 2, "gift": false, "size": { "w": 2, "h": 3 }, "tags": ["x", "y"] },
      { "sku": "cup", "price": 20, "qty": 1, "gift": true,  "size": { "w": 4, "h": 5 }, "tags": [] },
      { "sku": "bag", "price": 30, "qty": 3, "gift": false, "size": { "w": 1, "h": 1 }, "tags": ["z"] } ] },
    { "id": "B", "customer": null, "lines": [
      { "sku": "ink", "price": 5, "qty": 4, "gift": false, "size": { "w": 1, "h": 2 }, "tags": ["x"] } ] } ] }
```

**A. Formula in the row**

| # | Formula | Reads | Kind | Value |
|---|---|---|---|---|
| 1 | `title + " — " + currency` | two texts | text | `"Spring sale — USD"` |
| 2 | `title + " (" + count(orders) + " orders)"` | text, list | text | `"Spring sale (2 orders)"` |
| 3 | `{unit-price} * 2` | name with a dash | number | `19` |
| 4 | `{ship to}.city + ", " + {ship to}.{zip.code}` | names with space and dot | text | `"Riga, LV-1010"` |
| 5 | `rates["USD"]` | dictionary by key | number? | `1.25` |
| 6 | `rates[currency] * {unit-price}` | dictionary by a key held in a field | number? | `11.875` |
| 7 | `rates["JPY"]` | missing key | number? | null |
| 8 | `coalesce(rates["JPY"], 1)` | | number | `1` |
| 9 | `sum(rates[*])` | every value (order EUR, GBP, USD) | number | `3` |
| 10 | `join(keys(rates), ", ")` | keys | text | `"EUR, GBP, USD"` |
| 11 | `join(keys(rates) + "=" + rates[*], "; ")` | keys paired with values | text | `"EUR=1; GBP=0.75; USD=1.25"` |
| 12 | `stock["riga"].qty` | dictionary of objects | integer? | `10` |
| 13 | `stock["rome"].qty` | step through a missing entry | integer? | null |
| 14 | `sum(stock[*].qty - coalesce(stock[*].reserved, 0))` | per-item over a dictionary, null replaced | integer | `13` |
| 15 | `config.labels["lv"]` | dictionary in an object | text? | `"Kopā"` |
| 16 | `tags[0] + "/" + tags[-1]` | index from both ends | text? | `"new/sale"` |
| 17 | `tags[5]` | out of range | text? | null |
| 18 | `includes(tags, "sale") and count(tags) == 2` | aggregates on a plain list | boolean | `true` |
| 19 | `avg(scores)` | nullable items skipped | number? | `4` |
| 20 | `sum(if(isnull(scores[*]), 1, 0))` | count the missing ones | integer | `1` |
| 21 | `matrix[1][0]` | list of lists | integer? | `3` |
| 22 | `sum(matrix[*][*])` | flattened | integer | `6` |
| 23 | `sum(matrix[*][0])` | first of each row | integer | `4` |
| 24 | `orders[0].lines[-1].sku` | nested index | text? | `"bag"` |
| 25 | `sum(orders[*].lines[*].price * orders[*].lines[*].qty)` | nested each, element-wise | number | `150` |
| 26 | `sum(if(orders[*].lines[*].gift, 0, orders[*].lines[*].price * orders[*].lines[*].qty))` | conditional sum | number | `130` |
| 27 | `round(sum(orders[*].lines[*].price * orders[*].lines[*].qty) * (1 + taxRate), config.rounding)` | aggregate inside arithmetic | number | `187.5` |
| 28 | `join(orders[*].customer.name, ", ")` | step through a null object in each item | text | `"Ann"` |
| 29 | `count(orders[*].customer)` | objects that are not null | integer | `1` |
| 30 | `note` | optional, absent | text? | null |
| 31 | `if(isnull(coupon), "no coupon", "coupon " + coupon)` | nullable | text | `"no coupon"` |
| 32 | `length(coalesce(coupon, ""))` | | integer | `0` |
| 33 | `upper(coupon) + "!"` | null in, null out | text? | null |
| 34 | `lower(replace(title, " ", "-"))` | | text | `"spring-sale"` |
| 35 | `1 / (count(tags) - 2)` | | number | error `division-by-zero` at 2 |
| 36 | `if(count(tags) == 2, 0, 1 / (count(tags) - 2))` | the other branch is not computed | number | `0` |
| 37 | `number("12a")` | | number | error `invalid-value` |

**B. Formula in an order** (`orders[*]`), at `orders[0]` unless said

| # | Formula | Reads | Kind | Value |
|---|---|---|---|---|
| 38 | `sum(lines[*].price * lines[*].qty)` | own list | number | `130` (order B: `20`) |
| 39 | `sum(lines[*].price * lines[*].qty) * (1 - coalesce(discount, 0))` | optional field | number | `97.5` (order B: `20`) |
| 40 | `id + "/" + @row.currency` | the row from inside a list | text | `"A/USD"` |
| 41 | `@index + 1` | position | integer | `1` |
| 42 | `@prev.id` | neighbour | text? | null (order B: `"A"`) |
| 43 | `if(customer.vip, "VIP", "regular")` | null condition | text? | `"VIP"` (order B: null) |
| 44 | `if(coalesce(customer.vip, false), "VIP", "regular")` | | text | `"VIP"` (order B: `"regular"`) |
| 45 | `count(tags)` | | — | refused, `unknown-field`: an order has no `tags`; the row's are `@row.tags` |

**C. Formula in a line** (`orders[*].lines[*]`), at `orders[0].lines[1]` (cup)

| # | Formula | Reads | Kind | Value |
|---|---|---|---|---|
| 46 | `price * qty` | current object | number | `20` |
| 47 | `price * qty * (1 - coalesce(@parent.discount, 0))` | the order | number | `15` |
| 48 | `price * qty * (1 + @row.taxRate)` | the row | number | `25` |
| 49 | `(@outer.@index + 1) + "." + (@index + 1)` | outer list position, text joining | text | `"1.2"` |
| 50 | `price - @prev.price` | neighbour | number? | `10` (first line: null) |
| 51 | `coalesce(@prev.running, 0) + price * qty` — the field `running` itself | running total | number | `40` (lines: 20, 40, 130) |
| 52 | `price / sum(@parent.lines[*].price)` | sibling items through the parent | number | `0.3333333333333333` |
| 53 | `@parent.id + "-" + sku + if(gift, " (gift)", "")` | | text | `"A-cup (gift)"` |
| 54 | `@index == @count - 1` | "is last" | boolean | `false` |
| 55 | `@index % 2 == 0` | | boolean | `false` |
| 56 | `count(tags)` | the line's own `tags`, not the row's | integer | `0` |
| 57 | `includes(@row.tags, "sale") and not gift` | | boolean | `false` |
| 58 | `@outer.@prev.id` | the previous order | text? | null |
| 59 | `@outer.@count` | number of orders | integer | `2` |
| 60 | `sum(@parent.lines[*].qty * @row.orders[*].lines[*].qty)` | two different lists | — | refused, `mixed-lists` |

**D. Formula in `size`** (`orders[*].lines[*].size`), at `orders[0].lines[1].size`

| # | Formula | Reads | Kind | Value |
|---|---|---|---|---|
| 61 | `w * h` | current object | integer | `20` |
| 62 | `w * h * @parent.qty` | the line | integer | `20` |
| 63 | `@parent.@parent.id` | the order | text | `"A"` |
| 64 | `@parent.@parent.@parent.title` | the row, three levels up | text | `"Spring sale"` |
| 65 | `@index` | the line's index: nearest list | integer | `1` |
| 66 | `@prev.size.w` | previous line's size | integer? | `2` |
| 67 | `w * h / sum(@parent.@parent.lines[*].size.w * @parent.@parent.lines[*].size.h)` | deep relative, element-wise | number | `0.7407407407407407` |

**E. Other places**

| # | Place | Formula | Kind | Value |
|---|---|---|---|---|
| 68 | each item of `steps` (a computed scalar item), at index 1 | `coalesce(@prev, 0) + @index` | integer | `1` (the items are computed in order: 0, 1, 3; the stored 5, 7, 9 are replaced) |
| 69 | a field of each `stock` entry, at `riga` | `@key + ": " + (qty - coalesce(reserved, 0))` | text | `"riga: 10"` |
| 70 | the same | `qty / sum(@parent.stock[*].qty)` | number | `0.7142857142857143` |
| 71 | row | `orders[*].lines[*].price` | — | refused, `not-scalar` |
| 72 | row | `count(orders[*].lines[*].price > 10)` | — | refused, `type-mismatch`: "write `sum(if(…, 1, 0))`" |
| 73 | row | `coupon == null` | — | refused, `type-mismatch`: "use `isnull(coupon)`" |
| 74 | row | `-2 ^ 2` | — | refused, `syntax`: "write `(-2) ^ 2` or `-(2 ^ 2)`" |
| 75 | engine row with links (2.5) | `sum(@referrers(orders.customer)[*].amount)` | number | host capability |

---

## 8. What I rejected

- **`$` for the root, `../` for parents** (JSONPath plus file paths). Familiar to developers only; two
  punctuation systems inside one path; `../../config.tax` mixes separators (the source of a real rename
  bug). One sigil with words is self-explaining to all three audiences.
- **`@parent.parent.x`** — ambiguous with a field named `parent` (common: categories). Repeating the
  sigil costs seven characters in a rare case and removes the ambiguity.
- **Position hung on the object ladder (`@parent.@index`)** — simplest to say, but a wrapper object
  changes the answer, a formula on a scalar item cannot reach its line's index, and the outer index of
  a list of lists is unreachable. The list ladder (`@outer`) reaches everything.
- **`["unit-price"]` for names** — overloads brackets (field, index and key), needs a leading-bracket
  primary, collides with a future list literal, and needs escaped quotes inside JSON. **Backticks**
  break every Markdown inline code span, where agents and documents put formulas. Braces are what
  Airtable users already write.
- **Hyphens or Unicode letters in plain names** — `unit-price` versus `unit - price` is a meaning that
  depends on spaces; "letter" depends on the runtime's Unicode version.
- **`d{*}` and `d.key`** — a second each-step and a second key form for something the schema already
  distinguishes.
- **Keeping `? :`, `&&`, `||`, `!`** — the second spellings. Words and `if()` are readable by a content
  person; an agent or developer needs one sentence to switch.
- **`=` for equality** — friendlier to spreadsheet users, but every existing example and every agent
  writes `==`; the syntax error for a single `=` says so.
- **`&` for joining text** (and no overloaded `+`) — arguably cleaner typing, but the owner decided
  that `title + " — $" + price` works, and a second operator would be a second way.
- **`??` instead of `coalesce`, `x == null` instead of `isnull`** — `??` adds a symbol operator to a
  language whose non-arithmetic operators are words, with a precedence people must look up, for a call
  that already reads well with several fallbacks. `x == null` would be the only comparison that does not
  follow "null in, null out", and `x == y` with a null `y` would then differ from `x == null`.
  `?.` is not needed: a step through null is null.
- **Equality that never returns null** (the current rule) — then `status == "done"` and `price > 100`
  behave differently for the same missing value. One rule for all comparisons.
- **`if` with a null condition taking the else branch** (SQL `CASE`) — gives a confident wrong answer
  (`if(price > 100, "expensive", "cheap")` says "cheap" for an unknown price). Empty gives empty.
- **A missing list making `sum` null** — the owner's rule says the sum of nothing is 0; one rule for
  "no items", whether the list is empty, missing, or missing inside an outer item.
- **Element-wise only for arithmetic** (the current rule) — an irregular list of what works per item.
  "Everything that is not an aggregate works per item" is shorter and yields conditional aggregates.
- **Implicit element-wise on plain lists** (`scores * 2`) — then `isnull(tags)` and
  `contains(tags, "a")` would be ambiguous between the list and its items. `[*]` marks per-item; the
  only shorthand is a plain list as an aggregate argument.
- **Merging `includes` into `contains`** — `contains(tags[*], "a")` (substring in each tag) and
  `contains(tags, "a")` (membership) would differ by a `[*]` that aggregates otherwise ignore.
- **Dictionary values in data order** — not reproducible in the database.
- **`-a ^ b` and `a ^ b ^ c` with a fixed reading** — either reading is silently wrong for half of the
  users; a syntax error costs two parentheses.
- **Case-insensitive function names** — many spellings of one call, and printing cannot be exact.
  Lower camel case (`startsWith`) was the engine team's preference; all-lowercase means there is no
  capital letter anywhere in the language to remember.
- **Mandatory narrowing** (the earlier strict line: a nullable read must be guarded) — contradicts
  "empty gives empty" and refused most documented examples. Nullability is reported instead (4.3).
- **Computed lists or objects as results** — see open question 8.

### The engine team's input, point by point

Part A (requirements):

| Requirement | How it is met |
|---|---|
| compile once, evaluate per row, synchronous | nothing in the language needs row data to type or parse; each path is one read |
| host-resolved reads with origin and steps; lazy collections | 2.6; `[*]` and aggregates need only `count` and `item(i)`; `includes` and `if` stop early |
| forward and backward reads across rows | 2.5: forward is a plain field path; backward is `@referrers(table.field)` |
| static list of reads with positions | every path is a read with offsets; computed indexes and keys add the container as the dependency |
| rename and print | names are tokens with offsets; braces make every name printable; in-place rewrite keeps the author's text |
| outcomes, failure origin | `value \| null \| error`; `upstream` carries the host's origin. The engine's `absent` is null in the language — the checker reports "may be null" so the host can refuse it |
| narrowing facts | not mandatory (the owner's rule wins); facts are still derived and passed to the host (4.3) |
| strict, integer apart from number | 3.1–3.2: `integer` kind, `/` gives number, `+ - * %` of integers give integer |
| deterministic, safe, bounded | unchanged: no time, no random, function table only, own keys only, limits in 6.4; dictionary order defined |

Part C (opinion):

| Point | Verdict |
|---|---|
| one sigil, readable words; `@row` | adopted, including the name `@row` instead of `@root` |
| `@first`, `@last` | rejected: second spellings of `@index == 0`, `@index == @count - 1` |
| `@parent.index` | adapted to `@outer.@index`: lists and objects are different ladders (2.2) |
| `a ?? 0`, `x == null`, `a?.b` | rejected (above); `coalesce`, `isnull`, and null-propagating steps cover them with one rule |
| `cond ? a : b` | rejected: `if()` is the one conditional |
| `and` / `or` / `not` words; `==` / `!=` without coercion | adopted |
| `[*]` as the only way to map; the aggregate set | adopted; a plain list is accepted as an aggregate argument; `join` has no default separator; `any`/`all` wait |
| explicit backward reads | adopted as `@referrers(table.field)[*]`; the `where` form waits with filters |
| `concat` and `&` instead of `+` | rejected: the owner's decision; one way to join |
| `power` | `^` only |
| `ln`, `substring`, `number(x)`, `text(x)` | adopted |
| lower camel case | adapted: one canonical case, all lowercase |
| dates only if wanted; no `now`, user functions, loops, regex | agreed: none in this version |

---

## 9. Migration from the current forms

"Mechanical" = a tree rewrite without schema knowledge; "with types" = needs the kinds the checker
already has; "review" = the meaning changes and a person or agent must decide.

| Old | New | How |
|---|---|---|
| `/a.b` | `@row.a.b` | mechanical |
| `../x`, `../../x` | `@parent.x`, `@parent.@parent.x` | mechanical |
| `["a-b"]`, `x["a b"]`, `/["a"]` | `{a-b}`, `x.{a b}`, `@row.a` | with types (object → name; dictionary → stays `x["a b"]`) |
| `d.key` on a dictionary | `d["key"]` | with types |
| `d{*}` | `d[*]` | mechanical |
| `#index`, `#length` | `@index`, `@count` | mechanical |
| `#first`, `#last` | `@index == 0`, `@index == @count - 1` (parenthesised where needed) | mechanical |
| `#parent.index`, `@parent.prev` | `@outer.@index`, `@outer.@prev` | mechanical |
| `#root.x`, `@root.x` | `@outer.` repeated (depth − 1) times | with the formula's place |
| `c ? a : b`, nested | `if(c, a, b)`; `if(c1, a, c2, b, d)` | mechanical |
| `a && b`, `a \|\| b`, `!a` | `a and b`, `a or b`, `not a` | mechanical (parentheses by the new precedence) |
| `and(a, b, …)`, `or(…)`, `not(a)` | `a and b and …`, `a or b or …`, `not a` | mechanical |
| `concat(a, b, …)` | `a + b + …` | with types: wrap the first argument in `text()` when the first two are not text |
| `pow(a, b)` | `a ^ b` (parenthesised) | mechanical |
| `-a ^ b`, `a ^ b ^ c` | `-(a ^ b)`, `a ^ (b ^ c)` | mechanical |
| `a % b` | `a % b` | review if an operand can be negative |
| `length(list)` | `count(list)` | with types; review for lists of nullable scalars (`count` skips nulls) |
| `count(booleans)` | — | review |
| `first(l)`, `last(l)`, `first(l).x` | `l[0]`, `l[-1]`, `l[0].x` | mechanical for a list field; review for `first(a[*].b[*].c)` |
| `replaceall(…)` | `replace(…)` | mechanical |
| `replace(…)` (first only) | `replace(…)` (all) | review |
| `tostring`, `tonumber` | `text`, `number` | mechanical |
| `toboolean(t)` | `t == "true"` | review (other text was an error, becomes false) |
| `log(x)` | `ln(x)` | mechanical |
| `x == null`, `x != null` | `isnull(x)`, `not isnull(x)` | mechanical |
| `a == b` with nullable operands | same text | review: gives null instead of true/false |
| `isnull(@prev)`, `coalesce` | unchanged | — |
| `join(l)` | `join(l, ",")` | mechanical |
| `includes(l, v)` | unchanged | — |
| `MAX(…)`, `Upper(…)` | lowercase | mechanical |
| `1.50`, `007` | `1.50`, `7` | mechanical |
| `"a\nb"` meaning `anb`, `'\x'` | `"anb"`, `"x"` | mechanical |
| unicode bare names (`цена`) | `{цена}` | mechanical |
| `scores[half]` with a number index | `scores[round(half)]` | review |
| `sum(lostList)` giving null | gives `0` | review |

For the engine's formulas plugin: `/x` → `@row.x`; `../x` → `@parent.x`; `#first ? qty : @prev.run + qty`
→ `coalesce(@prev.run, 0) + qty`; `orders.customer[*].amount` → `@referrers(orders.customer)[*].amount`;
`absent` outcomes → null with "may be null" in the result type.

---

## 10. Open questions for the owner

1. **Element-wise for everything, or only arithmetic as today?** Recommended: everything. One rule
   instead of a list of exceptions, and "sum / count / average where a condition holds" works in this
   version through `if`, with no new syntax. Cost: more work in the checker and evaluator.
2. **Words (`and`, `or`, `not`, `if()`, `coalesce`) or symbols (`&&`, `? :`, `??`)?** Recommended: words
   only. The engine team asked for `??` and `? :`; I would not keep two styles. If one symbol is
   wanted back, `??` is the least harmful.
3. **A comparison with a missing value gives null, and `if` with a null condition gives null.**
   Recommended: yes — it is "empty gives empty" without exceptions. The alternative (a missing value is
   "not equal", an unknown condition takes the else branch) is friendlier in simple cases and gives
   confident wrong answers in others.
4. **Names with dashes and spaces in braces: `{unit-price}`.** Recommended: yes. The alternative is
   keeping `["unit-price"]`, which programmers know from JavaScript but which makes brackets mean three
   things.
5. **Lowercase-only function names** (`SUM(…)` is an error that suggests `sum`). Recommended: yes; the
   editor can correct on typing. The alternative is accepting any case and printing lowercase.
6. **A missing list counts as an empty list** (`sum` gives 0, not null). Recommended: yes.
7. **`%` follows spreadsheets and Python** (`-7 % 2` is 1), not JavaScript (−1). Recommended: yes.
8. **Computed lists as results** (a field of type "list of numbers" with the formula
   `lines[*].price * lines[*].qty`). The language can already express it — a per-item expression is
   exactly a list — and allowing it later breaks nothing. Recommended: not in this version: it needs
   decisions outside the language (lists of objects, formulas inside computed items, storage).
9. **`count` refuses true/false items** to stop `count(x > 10)` from silently counting everything.
   Recommended: yes; the price is that the items of a list of booleans cannot be counted directly.
10. **Reserve `@referrers(table.field)` now** as the form of backward reads, switched on by the engine.
    Recommended: yes — the spelling is then settled before any formula uses the old path-like form.

---

## Amendments

### Amendment 1 — text templates; names in backticks; nothing kept for habit

Framing applied: no legacy; formulas are written mostly by agents and read by people; simpler wins.
Where this amendment and sections 1–10 disagree, the amendment holds. Section 9 (migration) and the
"hints for old syntax" in 4.4 no longer serve a purpose and are only a record.

#### A1. Ruling: yes, templates — and they are the only way to join text

Every text literal is a template: `"{title} — ${price}"`. `+` becomes numeric only. `text()` is cut.
The language then has **no conversion operator and no overloaded operator**: a value becomes text in
exactly one visible place, a placeholder. This removes the only exception in the kind rules (3.2), the
`1 + 2 + "x"` / `"x" + 1 + 2` order trap, and the choice between `+`, `concat` and `&`.

#### A2. Syntax and lexical rules

- **Which literals:** all of them. There is one kind of text literal; one without placeholders is
  plain text. No marked form (`f"…"`), so there are not two kinds of strings to choose between.
- **Delimiter:** `{` expression `}`. `$` is an ordinary character: `"${price}"` is a dollar sign
  followed by the price. (`${…}` as the delimiter would make exactly the currency case — the owner's
  own example — the awkward one.)
- **Literal braces:** `\{` and `\}`. An unescaped `}` outside a placeholder and an empty placeholder
  `{}` are `syntax` problems. Escapes are now `\\ \" \' \n \t \r \{ \} \u{…}`.
- **Inside a placeholder:** any expression of the language, with white space allowed around it —
  including calls, text literals and therefore nested templates:
  `"{sku}{if(gift, " (gift)", "")}"`. The parser is recursive: a quote inside a placeholder opens a new
  literal, whichever quote the outer one uses. Each placeholder counts as one level of nesting (limit
  64). There is no format suffix (`{x:.2f}`); rounding is `round`.
- **Each-item:** a template is an ordinary operation over its placeholders, so the each-item rule
  applies unchanged: `join("{lines[*].sku} ×{lines[*].qty}", ", ")`. All `[*]` reads in one template
  must walk the same list; a per-item template must be inside an aggregate.
- **Tree and printing:** one node, `Template { parts: (text | expression)[] }`, text parts never
  adjacent. The printer writes text parts with escapes and each placeholder as `{` canonical expression
  `}`; `parse(print(t))` equals `t`. A rename rewrites the source in place by offsets, as elsewhere.
- **Positions:** every token inside a placeholder has its offset in the whole formula source, so a
  problem or error points at the exact place inside the literal; a bad escape points at its backslash,
  an unclosed placeholder at its `{`.

Grammar, replacing the `string`, `char`, `escape`, `braced` and `name` rules of 6.1/6.2:

```
string       = '"' { char | escape | placeholder } '"'  |  "'" { char | escape | placeholder } "'" ;
placeholder  = "{" expr "}" ;
char         = any character except the quote in use, "\", "{", "}", U+0000–U+001F ;
escape       = "\\" | "\"" | "\'" | "\n" | "\t" | "\r" | "\{" | "\}" | "\u{" hex{1,6} "}" ;
name         = identifier | quoted-name ;
quoted-name  = "`" ( name-char | "\`" | "\\" )+ "`" ;     name-char: any character except "`", "\", U+0000–U+001F
```

`{` and `}` are no longer tokens outside a text literal.

#### A3. Braced names → backticks

With `{…}` meaning "expression" inside text, `{unit-price}` outside text (a name) and `"{unit-price}"`
inside (a subtraction) would be the same characters with different meanings, and a quoted name in a
placeholder would be `{{unit-price}}`. One of the two has to move, and the placeholder is the more
frequent and the more read. Names that are not plain words are now written in backticks:
`` `unit-price` ``, `` `ship to`.`zip.code` ``, `` @parent.`tax rate` ``, `` "{`unit-price` * 2} USD" ``.
My earlier objection (backticks break Markdown inline code) weighed human typing in documents; formulas
live in JSON, where a backtick needs no escaping, and documents use fenced blocks. Everything else about
names stands (2.1): a quoted name is just a name, usable wherever a name is.

#### A4. `+`, `text()`, `join()`

- `+` takes numbers only. Text with `+` is `type-mismatch`: "write `"{a}{b}"`".
- `text(x)` is cut: `"{x}"`.
- `join(list, separator)` stays — it is an aggregate (many items to one text), not a second way to
  join two values. `number(text)` stays.
- There is no operator on text at all; `"{a}{b}"` is how two texts are put together.

#### A5. Kinds and null

- A placeholder takes `text`, `number`, `integer` or `boolean`. An object, a list or the literal `null`
  is `type-mismatch`. The template's kind is `text`.
- Text is inserted as it is; a number as the shortest decimal that reads back the same (ECMAScript
  form: `9.5`, `0.1`, `1e+21`); an integer as its digits; a boolean as `true` / `false`.
- **A null placeholder makes the whole template null** — the null rule, with no sixth exception. For
  labels this is the more useful behaviour, because it composes:
  - a fallback for the whole label: `coalesce("{price} {currency}", "price on request")`;
  - an optional fragment: `"{first}{coalesce(" {middle}", "")} {last}"` — the inner template is null
    when `middle` is, and `coalesce` turns the fragment into nothing, separator included;
  - the "empty string" behaviour for one value: `"{coalesce(note, "")}"`.
  An empty-string default would print half-labels ("Order  for ") silently and leave no short way to
  say "no label when a part is missing".
- Placeholders are computed left to right, all of them, so an error outweighs a null (rule 4.1.5).

#### A6. Limits and cost

A template costs 1 unit as a node and 1 for each of its parts, plain or a placeholder, its placeholders their own cost, 1 unit per 16 characters built,
and the number-to-text weight (10) per number inserted. The result is subject to the produced-text cap
(1,000,000 code points), checked before the text is built. A per-item template costs items × that.
Source length, node count and nesting limits apply to the source as a whole; a placeholder is a nesting
level.

#### A7. Engine requirements

Unchanged. A read inside a placeholder is an ordinary read with origin, steps and offsets; it appears in
the static list of reads; a rename rewrites it in place; the checker types the template as non-null
`text` only if every placeholder is non-null, and passes narrowing facts into placeholders as into any
argument. Nothing in a template needs row data to parse or type.

#### A8. What else existed for habit or typing convenience

| Item | Ruling |
|---|---|
| A plain list as an aggregate argument (`sum(scores)` for `sum(scores[*])`) | **Cut.** Aggregates take a per-item expression, always written with `[*]`: `sum(scores[*])`, `count(items[*])`, `includes(tags[*], "a")`. A list without `[*]` is one value, usable only with an index, `[*]` and `isnull`. The last double spelling in the language goes. |
| `text(x)` | **Cut** (A4). |
| `left(t, n)`, `right(t, n)` | **Cut**: `substring(t, 0, n)`, `substring(t, -n, n)`. Spreadsheet names for what `substring` does. |
| `sign(x)` | **Cut**: no demand anywhere; a three-branch `if`. |
| Syntax-error hints for the old forms (`/x`, `../x`, `#x`, `d{*}`) | **Cut.** Hints stay for what an agent writes out of habit from other languages: `&&`, `\|\|`, `!x`, `? :`, `??`, `=`, text with `+`, an uppercase function name. |
| Section 9, migration table | **Cut** as a deliverable; no formulas exist to migrate. |
| Two quote styles | **Keep.** Not habit: formulas are stored in JSON strings (single quotes need no escaping there) and labels contain apostrophes (double quotes need none). The printer writes double quotes. |
| `sum(scores)`-style shorthand aside, `min`/`max` with two or more numbers under the same name as the aggregates | **Keep**: different arity, no double spelling. |
| `@row.x` accepted in a formula of the row | **Keep**: it states intent and survives a move. |
| `-a ^ b` and `a ^ b ^ c` as syntax errors | **Keep**: people read formulas, and readers disagree about both. |
| `sqrt`, `log10`, exponent in number literals | **Keep**: exactness (`sqrt`, `log10` are not reproducible bit for bit through `^` and `ln`), and `1e-7` is how such a number prints. |
| Multi-branch `if`, `coalesce`, `isnull`, lowercase-only names, `==`, reserved `in is where`, `count` refusing booleans, required `join` separator | **Keep**: each is the single spelling of something needed. |

The function table is now 29: `if` `isnull` `coalesce` · `round` `floor` `ceil` `abs` `sqrt` `exp` `ln`
`log10` `min` `max` · `length` `upper` `lower` `trim` `substring` `replace` `contains` `startswith`
`endswith` `number` · `sum` `avg` `count` `join` `includes` `keys`.

#### A9. Exactly what this replaces

**Section 1 (one page).** Replace the "Values", "Fields", "Operators", "Each item" and "Functions"
paragraphs with:

> **Values.** `12`, `1.5`, `1e-7`; `true`, `false`; `null`; text in `"…"` or `'…'`.
> **Text.** A text may hold values in braces: `"{title} — ${price}"`, `"{round(rate * 100)}%"`. Any
> formula may stand in the braces. Literal braces are `\{` `\}`; other escapes `\" \' \\ \n \t \r \u{1F600}`.
> This is the only way to join text; a null value makes the whole text null.
> **Fields.** `price` is a field of the object the formula is in; `owner.name` goes inside an object.
> A name that is not a plain word goes in backticks: `` `unit-price` ``, `` owner.`first name` ``.
> **Operators**, loosest first: `or`; `and`; `not`; `== != < <= > >=`; `+ -`; `* / %`; unary `-`; `^`.
> Arithmetic takes numbers only. Nothing converts, except a value placed in a text.
> **Each item.** An expression that reads `[*]` is computed for each item, and an aggregate folds the
> results: `sum(items[*].price * items[*].qty)`, `count(items[*])`, `join("{items[*].sku} ×{items[*].qty}", ", ")`.
> All `[*]` in one such expression must walk the same list.
> **Functions** (lowercase only): the 29 names of A8.

**Section 2.** `{any name}` → `` `any name` `` everywhere (2.1 start and step tables, 2.3 rows, 2.4, 2.5
"braces allowed", 2.6 "printed in braces", 2.7 Airtable row: only bare-name references are borrowed).
In 2.3, `tags` "in an aggregate, or `tags[*]`" → `tags[*]` only; `count(items)` → `count(items[*])`;
`count(matrix)` → `count(matrix[*])`. In 2.5, `count(@referrers(kids.parent))` →
`count(@referrers(kids.parent)[*])`.

**Section 3.** 3.1: `null` may also not stand in a placeholder. 3.2: delete the row "`a + b` — text
with …"; add the row "`"…{x}…"` — placeholders text, number, integer or boolean — text". Replace the
first two bullets with: "The only place a value becomes text is a placeholder (formats in A5).
`number(text)` converts back. There is no conversion to boolean." Delete `sign` from the integer
bullet; "the count of `left`/`right`/`substring`" → "the start and count of `substring`". 3.3: delete
rule 5 except its second sentence, which becomes: "A list without `[*]` is one value: `scores * 2` and
`sum(scores)` are refused with 'write `scores[*]`'; `isnull(tags)` asks whether the list is missing,
`isnull(tags[*])` asks it of each item."

**Section 4.** 4.2: "text joining" in the first row → a new row "`"…{x}…"` — null if any placeholder is
null". 4.4 `syntax`: hints as in A8; add unclosed placeholder, empty placeholder, unescaped `}`.
`unknown-function` also answers `text`, `left`, `right`, `sign`, `concat` with the replacement. No new
reason codes.

**Section 5.** 5.2: delete `sign`, `left`/`right`, `text`; `substring(text, start, n)` unchanged;
"`list` = a list field or a per-item expression" → "a per-item expression". 5.3 `concat` → a template.

**Section 6.** 6.1: rules as in A2; reserved-word and non-ASCII names are written in backticks
(`` `in` ``, `` `цена` ``); "A line break inside a text is written `\n`" stands. 6.2: `name` as in A2;
`primary`'s `string` is the template. 6.4: a placeholder is a nesting level.

**Section 7, replaced examples** (same row, same places):

| # | Formula | Kind | Value |
|---|---|---|---|
| 1 | `"{title} — {currency}"` | text | `"Spring sale — USD"` |
| 2 | `"{title} ({count(orders[*])} orders)"` | text | `"Spring sale (2 orders)"` |
| 3 | `` `unit-price` * 2 `` | number | `19` |
| 4 | `` "{`ship to`.city}, {`ship to`.`zip.code`}" `` | text | `"Riga, LV-1010"` |
| 6 | `` rates[currency] * `unit-price` `` | number? | `11.875` |
| 11 | `join("{keys(rates)}={rates[*]}", "; ")` | text | `"EUR=1; GBP=0.75; USD=1.25"` |
| 16 | `"{tags[0]}/{tags[-1]}"` | text? | `"new/sale"` |
| 18 | `includes(tags[*], "sale") and count(tags[*]) == 2` | boolean | `true` |
| 19 | `avg(scores[*])` | number? | `4` |
| 31 | `if(isnull(coupon), "no coupon", "coupon {coupon}")` | text | `"no coupon"` |
| 33 | `"{upper(coupon)}!"` | text? | null |
| 35 | `1 / (count(tags[*]) - 2)` | number | error `division-by-zero` at 2 |
| 36 | `if(count(tags[*]) == 2, 0, 1 / (count(tags[*]) - 2))` | number | `0` |
| 40 | `"{id}/{@row.currency}"` | text | `"A/USD"` |
| 45 | `count(tags[*])` in an order | — | refused, `unknown-field` |
| 49 | `"{@outer.@index + 1}.{@index + 1}"` | text | `"1.2"` |
| 53 | `"{@parent.id}-{sku}{if(gift, " (gift)", "")}"` | text | `"A-cup (gift)"` |
| 56 | `count(tags[*])` in a line | integer | `0` |
| 57 | `includes(@row.tags[*], "sale") and not gift` | boolean | `false` |
| 69 | `"{@key}: {qty - coalesce(reserved, 0)}"` | text | `"riga: 10"` |

**Section 8.** The rejections of backticks, of "`&` for joining text" (now: both `+` and `&` lose to
templates) and the Part C row "`concat` and `&` instead of `+`" (now: adapted — `+` is numeric only, as
the engine team asked; joining is a template, not `&`/`concat`) are superseded; `text(x)` in the Part C
"adopted" row is withdrawn.

**Section 10.** Question 4 becomes: "Unusual names in backticks, text values in braces" — recommended.
No other question changes.

#### A10. Twelve examples of joining text (sample row of section 7)

| # | Place | Formula | Value |
|---|---|---|---|
| T1 | row | `` "{title} — ${`unit-price`}" `` | `"Spring sale — $9.5"` |
| T2 | row | `"{round(taxRate * 100)}% tax"` | `"25% tax"` |
| T3 | row | `"1 {currency} = {rates["EUR"] / rates[currency]} EUR"` | `"1 USD = 0.8 EUR"` |
| T4 | row | `"Coupon: {coupon}"` | null |
| T5 | row | `coalesce("Coupon: {coupon}", "No coupon")` | `"No coupon"` |
| T6 | row | `"{title}{coalesce(" ({note})", "")}"` | `"Spring sale"` |
| T7 | row | `"\{{title}\}"` | `"{Spring sale}"` |
| T8 | row | `join("{orders[*].id}: {orders[*].customer.name}", "; ")` | `"A: Ann"` — order B's text is null and is skipped |
| T9 | row | `"{count(orders[*].lines[*])} lines, {sum(orders[*].lines[*].qty)} pcs"` | `"4 lines, 10 pcs"` |
| T10 | order A | `"VIP: {customer.vip}"` | `"VIP: true"` (order B: null) |
| T11 | order A | `join("{lines[*].sku} ×{lines[*].qty}", ", ")` | `"pen ×2, cup ×1, bag ×3"` |
| T12 | line (cup) | `"{@parent.id}{sku}"` | `"Acup"` — two texts put together |
| — | row | `title + "!"` | refused, `type-mismatch`: "write `"{title}!"`" |

### Amendment 2 — `format(number, digits)`

One function is added. The function table is now **30**.

#### Rule

`format(value, digits)` → `text`: the value as plain decimal text with exactly `digits` digits after the
point.

- **Name:** `format`. Kept: it does one thing, and the name leaves room for nothing else by design.
- **Arguments:** `value` is `number` or `integer`; `digits` is `integer`. `digits` may be any integer
  expression, not only a literal (`format(total, config.rounding)`).
- **Range of `digits`:** 0 … 15. Outside it the reason is `invalid-value` — found at save time when
  `digits` is a literal, when the row is computed otherwise. Negative digits are refused (rounding to
  tens is `round(x, -1)`; it has no fixed-decimal text). A non-integer `digits` is `type-mismatch` at
  save time.
- **Rounding:** exactly the rule of `round` — half away from zero, exact on the decimal digits the
  number is written with. By definition
  **`format(x, d)` is `round(x, d)` printed without an exponent and padded with zeros to `d` digits
  after the point**; no second rounding rule exists. With `d = 0` there is no point: `format(2.5, 0)`
  is `"3"`.
- **Sign and zero:** a minus sign is written only when the rounded value is below zero. A result is
  never minus zero (rule of section 3.1), so `format(-0.001, 2)` is `"0.00"`, and `format(-0.005, 2)`
  is `"-0.01"`.
- **Large and small numbers:** never exponent notation. The integer part is the digits of the
  shortest decimal that reads back as the same number — the digits a placeholder prints — written out
  in full: `format(1e21, 0)` is `"1000000000000000000000"`. A number too small for the digits asked is
  zeros: `format(1e-7, 2)` is `"0.00"`. The longest possible result is 326 characters (309 integer
  digits, a sign, a point, 15 digits), so no cap of its own is needed; the produced-text limit applies
  as to any text.
- **Null:** null in, null out, for either argument.
- **Result:** `text`; "may be null" only if an argument may be.
- **Each-item:** an ordinary non-aggregate function, so it works per item:
  `join(format(lines[*].price, 2), ", ")`.
- **Cost:** the weight of `round` (20) plus the number-to-text weight (10), plus 1 per 16 characters
  produced.
- **Not included, deliberately:** thousands separators, currency, locale, percent, padding of the
  integer part. Currency signs and `%` are written in the template around the call.

A placeholder still prints a number in its shortest form (`{price}` gives `1.5`); `format` is how a fixed
number of decimals is asked for.

#### What this changes in earlier sections

Section 1 (as amended in A9) and A8: add `format` to the function list after `number`. Section 5.2: add
the row "`format(x, digits)` → text — `round(x, digits)` as plain decimal text with exactly `digits`
decimals; digits 0 … 15". Section 3.2, integer bullet: the digits of `format` must be an integer, as for
`round`. Section 4.2: `format` belongs to the row "scalar functions". Section 4.4: no new reason code.
Section 5.4 "waiting": "number formatting" now means only separators, currency and locale.

#### Worked examples (sample row of section 7)

| # | Place | Formula | Value |
|---|---|---|---|
| F1 | row | `` "{title} — ${format(`unit-price`, 2)}" `` | `"Spring sale — $9.50"` |
| F2 | row | `"{format(taxRate * 100, 0)}% tax"` | `"25% tax"` |
| F3 | order A | `format(sum(lines[*].price * lines[*].qty), 2)` | `"130.00"` — an integer-valued number is padded |
| F4 | line (cup) | `format(price / sum(@parent.lines[*].price), @row.config.rounding)` | `"0.33"` — computed digits (2) |
| F5 | order A | `join(format(lines[*].price, 2), ", ")` | `"10.00, 20.00, 30.00"` — per item |
| F6 | row | `format(rates["JPY"], 2)` | null — null in, null out |
| F7 | any | `format(1.005, 2)` · `format(2.5, 0)` · `format(-2.5, 0)` | `"1.01"` · `"3"` · `"-3"` — halves away from zero, as `round` |
| F8 | any | `format(-0.001, 2)` · `format(-0.005, 2)` | `"0.00"` · `"-0.01"` — no minus zero |
| F9 | any | `format(1e21, 2)` · `format(1e-7, 2)` · `format(1e-7, 10)` | `"1000000000000000000000.00"` · `"0.00"` · `"0.0000001000"` — never an exponent |
| F10 | any | `format(1.5, 16)` · `format(1.5, -1)` · `format(1.5, 0.5)` | refused at save time: `invalid-value` · `invalid-value` · `type-mismatch` |

### Amendment 3 — rulings after the coverage check

Input: `next-inputs/COVERAGE.md` (416 formulas). The function table goes from 30 to **34**
(`nullif`, `first`, `find`, `right` added; `substring` gains a short form).

#### A3.1 Determinism (owner's decision)

`^`, `exp`, `ln`, `log10` use the runtime's built-in math. Their last digit may differ between
JavaScript engines and from a recomputation in the database; where that matters the formula rounds.
Everything else stays bit-identical everywhere: `+ - * / %`, `sqrt` (correctly rounded by IEEE), `round`,
`format`, `floor`, `ceil`, comparisons, number-to-text. This replaces: "same bits on every runtime" in
the 5.2 row of `sqrt`/`exp`/`ln`/`log10` (now only `sqrt`); the A8 reason for keeping `sqrt` and
`log10` (now: `sqrt` is exact, `log10` is the runtime's more accurate form); "deterministic" in the
Part A table of section 8 (now: no time, no random, no environment; four functions exact to the last
digit but one). The extra work weight of `^`/`exp`/`ln` is dropped.

#### A3.2 Traps

**(a) A computed index must not wrap.** Counting from the end becomes its own step, written only with
a literal; an index expression never counts from the end.

| Step | Meaning |
|---|---|
| `[-n]` — a minus and an integer literal, nothing else | the n-th item from the end |
| `[expr]` | the item at that index from 0; **below 0 or past the end: null** |

`items[-1]` is the last item. `@parent.items[@index - 1]` in the first item is null (as `@prev`),
no longer the last item. Grammar: `step = "." name | "[" "*" "]" | "[" "-" int "]" | "[" expr "]"`;
the read step is `from-end(n)`. The same holds for `substring`: a start below 0 is clipped to 0, it
does not count from the end (A3.3).

**(b) `number("09")`.** `number` accepts leading zeros: an optional `-`, digits, an optional fraction,
an optional exponent — nothing else (no spaces, no `+`, no hex). `number("09")` is `9`. Number literals
in a formula stay in JSON form. The `invalid-value` message lists what is accepted.

**(c) Blank text.** `coalesce` keeps its meaning: `""` is a value, not null. One function is added for
"this value means nothing here":

`nullif(value, nothing)` → the value, or null when it equals `nothing` (same kind; null in, null out).

```
coalesce(nullif(nickname, ""), name, "Anonymous")         fallback over text fields that default to ""
"{first}{coalesce(" {nullif(middle, "")}", "")} {last}"   optional fragment
total / nullif(count, 0)                                  null instead of division-by-zero
```

**(d) Picking one value with `sum(if(…))`.** No rule changes: `sum` of nothing is 0 by the owner's rule.
The one-page text says: *to pick a value use `first`, `min` or `max`, never `sum`*.
`first(if(rates[*].code == code, rates[*].rate, null))` is null when nothing matches.

#### A3.3 Missing capabilities

| Capability | Ruling | Exact rule |
|---|---|---|
| First of many, or the item meeting a condition | **Add** `first(list)` | Aggregate: the first item that is not null, in list or key order; null if none. Any scalar kind. Not a second spelling of `[0]`: it takes a per-item expression and skips nulls. `coalesce(titles["en"], first(titles[*]), "")`; `first(if(variants[*].active, variants[*].name, null))`. No `last` until asked for. |
| `substring(text, start)` | **Add** as a short form | Without the count: to the end of the text. `start` below 0 is clipped to 0, past the end gives `""`. |
| Tail of a text | **Restore** `right(text, n)` | The last `n` code points; all of a shorter text; `""` for `n ≤ 0`. Needed because a start no longer counts from the end. `left` stays cut (`substring(t, 0, n)`). |
| Position in a text | **Add** `find(text, part)` | → integer: the position (from 0, in code points) of the first occurrence; **null** if there is none; `0` for an empty part. `substring(email, find(email, "@") + 1)`. Last occurrence (`findlast`) waits. |
| Date arithmetic | **Reserve** | The name `days` (day number of an ISO date text) is kept free; dates stay postponed as a whole. |
| Item position inside `[*]` | **Reserve** | `list[*].@index` and `dict[*].@key` — a context word as a step after `[*]` — is the form it will take. Today: a computed field on the item. |
| Thousands separators | **Reserve** | A third argument of `format`. |
| Padding | **Wait** | `pad`; one formula, and the template workaround is exact for a known width. |
| Count of distinct values | **Wait** | An ordinary aggregate later. |
| Joining a few values, skipping empty ones | **Refuse** | `coalesce(", {nullif(x, "")}", "")` fragments do it without a new exception to the null rule. |
| Word count, slug of any title | **Refuse** | Both need character classes, i.e. a decision on regular expressions. |
| Aggregate per outer item | **Refuse** | A computed field on the outer item is the answer and keeps the each-item rule whole. |
| List or object as a result, first-only `replace`, `sign`, `null` as an argument, current date, random | **Unchanged** | Postponed, cut or excluded as before. |

#### A3.4 What a message may suggest

1. A hint may show formula text only if that text is **equivalent to the whole flagged expression and
   compiles**; hints are printed from a rewritten tree, never pasted from pieces, and a test compiles
   every one. Otherwise the hint names the form without filling it in.
2. `+` with text: everything before the first text operand is one number and becomes **one**
   placeholder; each later operand its own. `qty + 1 + "."` → `"{qty + 1}."`;
   `price * 2 + 1 + " USD"` → `"{price * 2 + 1} USD"`.
3. A list without `[*]` given to an aggregate: the corrected call — `count(items)` → "write
   `count(items[*])`".
4. A list given to a text function that has an aggregate twin: the twin — `length(tags)` → "write
   `count(tags[*])`"; `contains(tags, "a")` → "write `includes(tags[*], "a")`".
5. A list or per-item expression anywhere else (a result, an `if` branch): no rewrite — "a list is not
   a value; fold it with `count`, `sum`, `avg`, `min`, `max`, `join`, `includes` or `first`".
   `items.price` → "write `items[*].price`"; `a & b` → "text is joined in a template: `"{a}{b}"`".
6. Unknown function: first a fixed table of names from other languages with their form here (`pow` →
   `^`; `log` → `ln`; `tostring`, `text`, `concat` → a template; `tonumber` → `number`; `last` →
   `[-1]`; `left` → `substring`; `sign` → `if`; `map`, `filter` → a `[*]` expression with `if`;
   `len` → `length`; `average` → `avg`; `ifnull` → `coalesce`); then a name that differs only by case
   or by one character; otherwise nothing but "there is no such function" and the list of functions.

#### A3.5 Never used by the 40 new tasks

- `sqrt`, `ln`, `log10`, `abs`, `upper`, `contains`, `startswith`, `endswith`: **keep.** All are used by
  the product examples, each is the only spelling of what it does, none costs a rule.
- `@key`, `@outer.@key`, three-level `@parent`, lists of lists, an index together with `[*]`: **keep.**
  None is a feature of its own: each follows from the general rules, and removing one would add an
  exception.

#### A3.6 What this replaces

Section 1 (as amended): `items[-1]` stays; add "an index below 0 or past the end is null"; functions:
the 34 names — `if` `isnull` `coalesce` `nullif` · `round` `floor` `ceil` `abs` `sqrt` `exp` `ln` `log10`
`min` `max` · `length` `upper` `lower` `trim` `substring` `right` `find` `replace` `contains`
`startswith` `endswith` `number` `format` · `sum` `avg` `count` `join` `includes` `first` `keys`.
Section 2.1 step table: the row `[integer expression]` loses "negative from the end" and the row `[-n]`
is added. Section 4.2: "`[i]` below 0" joins "out of range"; `first` joins `avg`/`min`/`max`; `nullif`
and `find` are scalar functions. Section 5.2 `substring`: "negative from the end, as an index" →
"below 0 is clipped to 0; the count is optional". A8: `right` is no longer cut. Section 5.3:
`first(l)` → `l[0]` holds for a plain list; `first` now exists as the null-skipping aggregate.
Section 7 and A9 examples: none changes value (every `[-1]` there is a literal).

### Amendment 4 — rulings after the security audit

Input: `next-inputs/audit-v1/AUDIT-V1.md`. The syntax, the kinds and the functions do not change.

1. **Limits** (6.4): two more, `fieldSegments` 64 (steps of a place given as `field` or in `moves`) and
   `moves` 10,000 (places moved by one `rename`). `work` covers `rename` too. The keys of a dictionary
   cost 10 each time they are listed, for `@count` as for `[*]`; `@count` lists them once in an
   evaluation. The place of the formula costs its number of steps once for each origin read.
2. **Suggestions** (A3.4, point 1): the text shown also has to compile where it is put, with
   parentheses where the operators around it need them; otherwise only the form is named.
3. **Unknown function** (A3.4, point 6): a name that differs by one letter is only asked about — "did
   you mean `min`?" — because `sin(x, 1)` is not `min(x, 1)`. A corrected call is written only for the
   fixed table and for a name in another case.
4. **Messages** are plain text of a bounded length with unseen characters shown as escapes.

### Amendment 5 — rows of other tables

Input: `next-inputs/cross-row-design/DECISION.md`. `@referrers`, only reserved so far, gets its meaning when
the host has the rows; plain data still refuses it with `unknown-context`.

1. **A link** is an object that may be null, so there is no new syntax: `customer.discount`,
   `lines[*].product.price`. The link as such is not a value: as a result it is `not-scalar`, and
   `isnull(customer)` asks whether there is a row. A link that is null, and one whose row is not there,
   read as null.
2. **`@referrers(table.link)`** is the list of the rows whose link leads to this row, always the whole row.
   It is an ordinary list and starts a path; it cannot follow one. `[*]` inside of the parentheses tells
   that the link is in a list. A row that links here several times is in it once. It is never null: without
   rows it is an empty list.
3. **`@referrers(table.link, field)`** is the same list sorted by one plain field of its rows: a number, a
   text or true/false. There is only the ascending order, and no expression; the latest is `[-1]`. Equal
   values keep the order of creation, which is also the order when no field is told; rows without a value go
   last. The lists of two orders are two lists: one expression cannot walk both (`mixed-lists`). A field that
   is not there is `unknown-field`, one that is no single value `type-mismatch`.
4. **What cannot be had is not null.** A linked value that is itself an error, a row that the host could not
   give, and more rows than it allows make the formula fail with `upstream`; `coalesce` and `isnull` do not
   take it for null, and no aggregate is computed over a part of the rows.
5. **`@sys`** is a reserved word, refused with `syntax` wherever a name or a word with `@` may stand. It is
   kept for the system fields of a row. A field of that name is written in backticks.

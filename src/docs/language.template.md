{{generated}}

# Formula language

A formula is one expression. It reads fields of the row it belongs to and gives one value: `price * qty`.

- [Values](#values)
- [Fields and paths](#fields-and-paths)
- [Where the formula is](#where-the-formula-is)
- [Operators](#operators)
- [Text](#text)
- [Each item and aggregates](#each-item-and-aggregates)
- [Other rows](#other-rows)
- [Null](#null)
- [Errors](#errors)
- [Functions](#functions)
- [Common mistakes](#common-mistakes)

The examples are computed over this row, unless another one is shown:

{{row}}

A result such as `type-mismatch` is a reason: the formula is refused, or fails for this row. All of them
are listed in [Reasons](./integration.md#reasons).

## Values

| Kind | Written | Notes |
| --- | --- | --- |
| whole number | `12` | Exact up to ±9,007,199,254,740,991; fits wherever a number does |
| number | `1.5`, `1e-7` | A digit on both sides of the point, no leading zeros |
| text | `"Lamp"`, `'Lamp'` | Both quotes mean the same |
| true/false | `true`, `false` | |
| null | `null` | Written only as a result of `if` |

An object, a list and a dictionary are not values: a path goes through them to a value.

Nothing converts by itself, except a value placed in a text.

| Formula | Gives |
| --- | --- |
| `qty * 2` | `6` |
| `qty / 2` | `1.5` |
| `price * title` | `type-mismatch` |
| `title == 5` | `type-mismatch` |
| `number("2.5") * 2` | `5` |
| `"{qty}"` | `"3"` |

`/`, `^`, `sqrt`, `avg`, `number` and `round(x, digits)` give a number even when it is whole, and a number does not fit
where a whole one is wanted. `floor`, `ceil` and `round(x)` give a whole number.

| Formula | Gives |
| --- | --- |
| `tags[qty / 3]` | `type-mismatch` |
| `tags[floor(qty / 3)]` | `"sale"` |

## Fields and paths

A plain name has letters `a`–`z` and `A`–`Z`, digits and `_`, and does not begin with a digit. Any other name goes in
backticks, and so do the reserved words `true`, `false`, `null`, `and`, `or`, `not`, `in`, `is`, `where`.
`@sys` is reserved too, for a later use. In backticks, a backtick is written `` \` `` and a backslash `\\`.

| Formula | Gives | Reads |
| --- | --- | --- |
| `price` | `12.5` | A field |
| `owner.name` | `"Ann Lee"` | A field of an object |
| `` `unit-price` `` | `5` | A name that is not a plain word |
| `` owner.`first name` `` | `"Ann"` | The same inside an object |
| `tags[0]` | `"new"` | The first item of a list |
| `tags[-1]` | `"sale"` | The last item: a minus and a written number count from the end |
| `tags[qty - 2]` | `"sale"` | An item by a computed index |
| `tags[stock - 1]` | `null` | A computed index below 0 does not count from the end |
| `tags[5]` | `null` | There is no such item |
| `items[1].sku` | `"B2"` | A field of an item |
| `rates["USD"]` | `1` | An entry of a dictionary by its key |
| `rates[currency]` | `1.5` | An entry by a computed key |
| `rates["GBP"]` | `null` | There is no such key |
| `sum(items[*].qty)` | `3` | Every item, see [Each item](#each-item-and-aggregates) |
| `colour` | `unknown-field` | A name the schema does not have |

An object has declared fields and is read with a dot. A dictionary has any keys and is read with brackets.

## Where the formula is

A name is a field of the object the formula is in, never of an object further out. Words with `@` lead
elsewhere:

{{contextWords}}

In `items[1].total`:

| Formula | Gives |
| --- | --- |
| `price` | `20` |
| `title` | `unknown-field` |
| `@row.title` | `"Lamp"` |
| `price * @parent.qty` | `60` |
| `"{@index + 1} of {@count}"` | `"2 of 2"` |
| `price - @prev.price` | `10` |
| `@next.price` | `null` |
| `price / sum(@parent.items[*].price) * 100 > 50` | `true` |

`@parent` climbs objects: lists and dictionaries are not levels. `@outer.` climbs lists and dictionaries.
Over another row, to the end of this section:

```json
{
  "orders": [
    { "no": "A", "lines": [{ "sku": "pen", "size": { "w": 2 } }, { "sku": "cup", "size": { "w": 4 } }] },
    { "no": "B", "lines": [{ "sku": "ink", "size": { "w": 1 } }] }
  ],
  "stock": { "oslo": { "qty": 4 }, "riga": { "qty": 10 } }
}
```

In `orders[0].lines[1].size.label`:

| Formula | Gives |
| --- | --- |
| `w` | `4` |
| `@parent.sku` | `"cup"` |
| `@parent.@parent.no` | `"A"` |
| `@prev.size.w` | `2` |
| `"{@outer.@index + 1}.{@index + 1}"` | `"1.2"` |
| `@outer.@next.no` | `"B"` |

In `stock["riga"].label`:

| Formula | Gives |
| --- | --- |
| `"{@key}: {qty}"` | `"riga: 10"` |
| `@index` | `unknown-context` |

## Operators

From the loosest to the tightest:

{{operators}}

| Formula | Gives |
| --- | --- |
| `1 + 2 * 3` | `7` |
| `(1 + 2) * 3` | `9` |
| `7 % 3` | `1` |
| `-7 % 3` | `2` |
| `2 ^ 10` | `1024` |
| `(-2) ^ 2` | `4` |
| `-2 ^ 2` | `syntax` |
| `2 ^ 3 ^ 2` | `syntax` |
| `not active or qty > 2` | `true` |
| `1 < qty and qty < 5` | `true` |
| `1 < qty < 5` | `syntax` |
| `"B" < "a"` | `true` |
| `"10" < "9"` | `true` |

Texts are compared character by character in the order of Unicode, so capital letters come first and
digits are not read as numbers.

## Text

Text is joined in one way: values go in braces, and any formula may stand there.

| Formula | Gives |
| --- | --- |
| `"{title}: {price * qty}"` | `"Lamp: 37.5"` |
| `"${format(price, 2)}"` | `"$12.50"` |
| `"{title}{if(active, " (on sale)", "")}"` | `"Lamp (on sale)"` |
| `"in stock: {stock > 0}"` | `"in stock: false"` |
| `"\{{qty}\}"` | `"{3}"` |
| `'say "{title}"'` | `"say \"Lamp\""` |
| `title + "!"` | `type-mismatch` |

A number is written as short as it can be: `12.5`, not `12.50`. Use `format` for a fixed number of decimals.
Escapes: `\"`, `\'`, `\\`, `\{`, `\}`, `\n`, `\t`, `\r`, `\u{1F600}`. A line break must be written `\n`.

## Each item and aggregates

`[*]` means every item of a list or every value of a dictionary. An expression that reads `[*]` is computed
for each item, and an aggregate folds the results into one value.

| Formula | Gives |
| --- | --- |
| `sum(items[*].price * items[*].qty)` | `40` |
| `sum(items[*].price * qty)` | `90` |
| `count(items[*])` | `2` |
| `max(items[*].price)` | `20` |
| `join("{items[*].sku} ×{items[*].qty}", ", ")` | `"A1 ×2, B2 ×1"` |
| `includes(tags[*], "sale")` | `true` |
| `sum(rates[*])` | `2.5` |
| `join("{keys(rates)}={rates[*]}", "; ")` | `"EUR=1.5; USD=1"` |

A condition goes inside, with `if`:

| Formula | Gives | Asks |
| --- | --- | --- |
| `sum(if(items[*].gift, 0, items[*].price))` | `10` | The sum where |
| `sum(if(items[*].price > 5, 1, 0))` | `2` | How many |
| `avg(if(items[*].gift, null, items[*].price))` | `10` | The mean where |
| `first(if(items[*].gift, items[*].sku, null))` | `"B2"` | The first one where |

The aggregates are `sum`, `avg`, `count`, `join`, `includes`, `first`, and `min` and `max` of one list. The rules:

- All `[*]` in one expression walk the same list.
- `includes` stops at the first equal item: nothing after it is computed.
- What is given for each item must end in an aggregate.
- A list is always written with `[*]` in an aggregate.
- `[*]` twice in one path walks lists in lists: `orders[*].lines[*].sku` is every line of every order.
- A dictionary is walked in the order of its keys.

| Formula | Gives |
| --- | --- |
| `sum(items[*].price * scores[*])` | `mixed-lists` |
| `items[*].price * 2` | `not-scalar` |
| `sum(scores)` | `type-mismatch` |

## Other rows

A formula may read rows of other tables when the program that runs it has them; a program that has none refuses such
a formula. These are the tables of a shop. An order links to a customer, a line of it to a product:

{{tables}}

A link is an object: name the field of the row it leads to. There may be any number of links on the way.

In `orders.o1`:

| Formula | Gives | Reads |
| --- | --- | --- |
| `amount * (1 - customer.discount / 100)` | `90` | A field of the customer |
| `customer.tier.bonus` | `5` | Two links |
| `sum(lines[*].product.price * lines[*].qty)` | `40` | A link of each line |
| `join(lines[*].product.title, ", ")` | `"Pen, Cup"` | |
| `customer` | `not-scalar` | A link is not a value: read a field of the row, or ask `isnull` |
| `customer.nope` | `unknown-field` | |

A link that is null, or leads to a row that is not there, is null, and so is all that is read through it.

In `orders.o3`:

| Formula | Gives |
| --- | --- |
| `customer.discount` | `null` |
| `isnull(customer)` | `true` |
| `amount * (1 - coalesce(customer.discount, 0) / 100)` | `70` |

`@referrers(table.link)` is the list of the rows of a table that link here. It is always about the whole row, wherever
the formula is. It is read as any list, with `[*]` or an index, and a condition goes inside with `if`.

In `customers.c1`:

| Formula | Gives | Reads |
| --- | --- | --- |
| `sum(@referrers(orders.customer)[*].amount)` | `150` | The orders of this customer |
| `count(@referrers(orders.customer)[*])` | `2` | How many there are |
| `sum(if(@referrers(orders.customer)[*].paid, @referrers(orders.customer)[*].amount, 0))` | `100` | Only the paid ones |
| `sum(@referrers(orders.customer)[*].lines[*].qty)` | `3` | A list in each of them |
| `@referrers(orders.customer)[-1].amount` | `50` | The one created last |
| `@referrers(orders.customer).amount` | `type-mismatch` | A list is read with `[*]` |
| `sum(@referrers(orders.amount)[*].amount)` | `unknown-context` | `amount` is no link to a customer |

The rows are in the order of creation. For another order name one plain field of theirs, a number, a text or true/false,
after a comma: the least value is first, equal ones stay in the order of creation, and rows without a value go last.

In `customers.c1`:

| Formula | Gives | Reads |
| --- | --- | --- |
| `@referrers(orders.customer, delivered)[0].amount` | `50` | The order delivered first |
| `@referrers(orders.customer, delivered)[-1].amount` | `100` | The one delivered last, or not yet |
| `@referrers(orders.customer, nope)[-1].amount` | `unknown-field` | |
| `@referrers(orders.customer, lines)[-1].amount` | `type-mismatch` | |
| `@referrers(orders.customer, delivered desc)[0].amount` | `syntax` | From the end, read `[-1]` |

It is never null: without such rows it is an empty list.

In `customers.c2`:

| Formula | Gives |
| --- | --- |
| `sum(@referrers(orders.customer)[*].amount)` | `0` |
| `max(@referrers(orders.customer)[*].amount)` | `null` |

A link in a list is written with `[*]`. A row that links here several times is in the list once.

In `products.p1`:

| Formula | Gives |
| --- | --- |
| `count(@referrers(orders.lines[*].product)[*])` | `1` |

What cannot be had, such as a value that is itself an error or rows that are too many, makes the formula fail with
`upstream`. `coalesce` and `isnull` do not take it for null, and a sum is never one of a part of the rows.

## Null

A field that is null or absent, an item or a key that is not there and a neighbour past the end are all null.
Null in, null out: an operator or a function given a null gives null.

| Formula | Gives |
| --- | --- |
| `"{title} {note}"` | `null` |
| `length(note)` | `null` |
| `note == "x"` | `null` |
| `if(note == "x", 1, 2)` | `null` |
| `isnull(note)` | `true` |
| `coalesce(note, "none")` | `"none"` |
| `"{title}{coalesce(" ({note})", "")}"` | `"Lamp"` |

The exceptions:

- `isnull(x)` tells whether `x` is null, `coalesce(a, b, …)` gives the first value that is not.
- `nullif(value, nothing)` makes a null of a value that means nothing.
- `false and x` is false and `true or x` is true, whatever `x` is.
- Aggregates skip null items. Of no items `sum` and `count` give 0, `join` an empty text, `includes` false, the
  others null.

| Formula | Gives |
| --- | --- |
| `price / nullif(stock, 0)` | `null` |
| `coalesce(nullif("", ""), title)` | `"Lamp"` |
| `stock > 0 and note == "x"` | `false` |
| `sum(if(items[*].qty > 9, items[*].price, null))` | `0` |
| `max(if(items[*].qty > 9, items[*].price, null))` | `null` |

## Errors

Some things show only when a row is computed. The formula then gives an error with a reason, not a value.
Guard with `if`: what it does not choose is not computed.

| Formula | Gives |
| --- | --- |
| `price / stock` | `division-by-zero` |
| `if(stock == 0, 0, price / stock)` | `0` |
| `number(title)` | `invalid-value` |
| `sqrt(-qty)` | `non-finite` |

## Functions

Names are written in lower case. A field may have the name of a function. Positions count from 0. Unless
another rule is given, a null argument makes the result null.

{{functions}}

The kind each function gives and its rule for null are in the [specification](./specification.md#functions).

## Common mistakes

Refused, with a message that says what to do:

{{mistakes}}

Accepted, but maybe not what was meant:

| Formula | Gives | Why |
| --- | --- | --- |
| `if(note == "x", "yes", "no")` | `null` | The condition is null. Write `coalesce(note, "") == "x"` |
| `coalesce("", title)` | `""` | An empty text is a value. Write `coalesce(nullif("", ""), title)` |
| `sum(if(items[*].sku == "C3", items[*].price, null))` | `0` | `sum` of no items is 0. Pick a value with `first`, `min` or `max` |
| `rates["usd"]` | `null` | Keys and texts differ by case |
| `items[stock - 1].sku` | `null` | A computed index never counts from the end |
| `length(" a ")` | `3` | Spaces count. Use `trim` |

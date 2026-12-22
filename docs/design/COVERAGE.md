# Coverage of the new formula language

Library: `poc/formula-next`. Fixtures: `src/__tests__/language/product-examples.ts`, `modelling-tasks.ts`; test: `product-examples.spec.ts` (412 tests: 410 formulas and 2 checks of completeness).
Every formula in the tables at the end was compiled against a schema and evaluated; "Gives" is asserted by the test. The two `@referrers` formulas ran against a small test host that supplies the rows; the plain host refuses them with `unknown-context`.
The input file has 376 expressions, not 375 (its last line has no line break).

## Counts after amendments 2 and 3

| Class | Product examples | New tasks | Total |
|---|---|---|---|
| Written | 349 | 28 | 377 |
| Written, different shape | 4 | 6 | 10 |
| Written with one helper field | – | 3 | 3 |
| Meaning changed on purpose | 13 | – | 13 |
| Cannot be written | – | 3 | 3 |
| Never a formula | 10 | – | 10 |
| **Total** | **376** | **40** | **416** |

Cannot be written: a slug of any title, a description cut at the end of a word, "overdue today".
Everything below describes the language before those amendments.

## Counts

| Class | Product examples | New tasks | Total |
|---|---|---|---|
| Written | 344 | 23 | 367 |
| Written, different shape | 8 | 6 | 14 |
| Written with one helper field | – | 4 | 4 |
| Meaning changed on purpose | 13 | – | 13 |
| Cannot be written today, covered by approved `format` | 0 | 3 | 3 |
| Cannot be written | 1 | 4 | 5 |
| Never a formula, intent can be written (one is a deliberate mistake) | 9 | – | 9 |
| Never a formula, intent cannot be written | 1 | – | 1 |
| **Total** | **376** | **40** | **416** |

Cross-check (ran, not part of the committed test): the old library 0.10.0 evaluated all 376 old expressions on the same data. 348 results are identical to the new ones. The other 28 are: 11 of the 13 changed on purpose (the other 2 agree on this data); all 10 "never a formula" entries; 5 written ones where the old library gave 0 or a syntax error (`sum(items[*].qty * items[*].price)`, the `ingredients` sum, two `count(/list)`, `count(titles{*})`); `exp(1)`, which differs in the last digit as `SPEC.md` documents; and the one that cannot be written, whose `{*}` the old library could not parse.

## Waiting for `format(number, digits)`

Not writable today in a form fit for use; the fixture holds an arithmetic workaround that passes on its sample. The money workaround was also run on -12.5 and gives `-13.50`, so it is wrong below zero.

| Need | With `format` (reasoned, it does not exist yet) | Narrow form enough? |
|---|---|---|
| `$12.50` | `"{symbols[currency]}{format(price, 2)}"` | yes |
| `4.0 (3)` average rating | `"{format(avg(ratings[*]), 1)} ({count(ratings[*])})"` | yes |
| `1,204,050` | – | no: thousands separators |

None of the 376 product examples needs `format` to be equivalent. Four of them are money labels that print `$12.5` as the old library did and would read better with it; the narrow form is enough for all four: `concat("Price: ", price, " ", currency)`, `concat("Price: ", price, " USD")`, `concat(price, " ", /config.currency)`, `title + " — $" + price`.
No formula wanted a percent format: `"{round(x * 100)}%"` does it. One wanted padding (`ORD-000042`), which `format` does not give.

## Missing capabilities, by how often they occur

"Counts" are formulas of the 416. Estimates of additions are reasoned, not tried.

| Capability | Count | Status | Example | Smallest addition | Conflict with LANGUAGE.md |
|---|---|---|---|---|---|
| A list as the result | 6 changed + 2 pseudo | closest formula differs | `items[*].price` | none in the grammar: allow a per-item result | Reverses rule 3.3.4 for results; section 10, question 8 postpones it |
| The first of many values, or the item that meets a condition | 4 | 1 cannot, 2 longer, 1 helper | `coalesce(titles.en, first(titles{*}), "")`; name of the first active variant | `first(list)`: first item that is not null, `first(if(items[*].active, items[*].name, null))` | `first` was cut as a second spelling of `[0]`; for a plain list it would be one again. The reserved filter step `[? …]` avoids that and costs more |
| `right(text, n)` | 4 | longer | `right(text, 3)` -> `substring(text, -3, 3)` | `substring(text, start)`: to the end | None; an optional argument like `round` has |
| `sign(x)` | 4 | longer | `sign(value)` -> `if(value > 0, 1, value < 0, -1, 0)` | none needed: 3 of the 4 are `sign(constant)` in reference documents | Cut on purpose in A8 |
| An object as the result | 3 changed | closest formula differs | `first(items)` | none | Section 3.1: objects are only inside paths |
| Replace only the first occurrence | 3 changed | closest formula differs | `replace(name, "o", "0")` | none needed | Section 5.3 |
| Rows of other tables | 2 pseudo | syntax there, host decides | `COUNT(items WHERE category = $id)` -> `count(@referrers(items.category)[*])` | none | None |
| Position of a part in a text | 2 | cannot | domain of an email; cut a description at the end of a word | `find(text, part)` -> position or null. Covers the email; the word cut needs the last occurrence, so also `findlast` | None; on the waiting list of 5.4 |
| Date arithmetic | 1 | longer: 1,147 characters, right on 3,000 random pairs of dates | days between two dates | `days(text)` -> day number of an ISO date; the difference is `-` | None; 2.5 keeps room for it |
| Different values of a list | 1 | helper | number of different colors | `countunique(list)` | None, it is an ordinary aggregate |
| An aggregate for each outer item | 1 | helper | weight of the heaviest parcel | none cheap: a computed field on the outer item is the answer | An inner aggregate breaks the each-item rule 3.3.4 |
| Position of an item inside `[*]` | 1 | helper | `1. Pen; 2. Cup` in one text | none cheap: a computed field on the item | `@index` means the place of the formula |
| Joining a few values, skipping the empty | 1 | longer | address line | `joinof(separator, a, b, …)` | Null in, null out: it would be one more exception |
| Padding | 1 | longer | `ORD-000042` | `pad(text, length, fill)` | None; waiting list of 5.4 |
| Thousands separators | 1 | with `format` | `1,204,050` | a third argument `format(number, digits, separator)` | None |
| Number of words | 1 | longer, miscounts double spaces | reading time | `words(text)` | None |
| Cleaning a text by kinds of characters | 1 | cannot | slug of any title | `slug(text)` | None; regular expressions stay out |
| The current date | 1 | cannot | overdue today | none: the host stores or passes the date as a field | Excluded in 5.4 |
| Random numbers | 1 pseudo | cannot | `round(random() * 5)` | none | Excluded in 5.4 |
| A `null` literal as an argument | 1 changed | closest formula differs | `coalesce(null, 5)` | none | Section 4.1, rule 3 |

"Cannot" means no general formula. For a fixed bound brute force works: `if(substring(email, 0, 1) == "@", …, substring(email, 1, 1) == "@", …)` with one branch per position, and the same for the first active item by index (both ran).

## Where writing went wrong or was awkward

No new formula was refused or gave a wrong value on its first run. That says little about an agent that has not read the language: I had read `LANGUAGE.md` in full just before. My one failing expectation was `exp(1)`, where I expected the last digit of `Math.E`.

What I had to work around or would expect others to trip on (all ran):

- `number("09")` is `invalid-value`, so the month of an ISO date needs `number("1{…}") - 100`. The message says "not a number written like -12.5" and does not mention the leading zero.
- `coalesce(name, "x")` gives `""` for an empty text. Where fields default to `""` instead of null, every fallback and optional fragment needs `if(name != "", name, null)` inside.
- `if(nickname == "", …)` is null when `nickname` is null; with a field that may be both, `coalesce(nickname, "") != ""` is needed.
- `@parent.items[@index - 1]` in the first item reads the last item, because -1 counts from the end. Averages over neighbours need the `@index` guard, and nothing warns.
- `sum(if(rates[*].code == code, rates[*].rate, null))` is 0 when no rate matches; `max` gives null. Using `sum` to pick one value hides a missing one.

## Defects

No wrong value, crash or unstable printing (`print` of every formula parses and prints to the same text again). The defects are in hints. Row for the examples: `qty` integer, `price` number, `flag` boolean, `tags` list of text, `items` list of objects.

| # | Formula | Message | Problem |
|---|---|---|---|
| 1 | `qty + 1 + "."` | write `"{qty}{1}."` | Following it is accepted and gives `31.` instead of `4.` for `qty` 3. Should be `"{qty + 1}."`. Same for `price * 2 + 1 + " USD"` and `@index + 1 + "."` |
| 2 | `count(items)`, `count(tags)` | Expected items of a list that are not true/false, this is a list: `items`; to count where a condition holds write `sum(if(…, 1, 0))` | The likeliest slip of all; the hint is about something else and never says `items[*]` |
| 3 | `length(tags)` | write `tags[*]` | Leads to `length(tags[*])`, refused as `not-scalar`. Should say `count(tags[*])` |
| 4 | `contains(tags, "a")` | write `tags[*]` | Leads to `not-scalar`. Should say `includes(tags[*], "a")` |
| 5 | `if(flag, items, null)` | write `items[*]` | Leads to another refusal |
| 6 | `map(…)`, `sort(…)` | write `max`; write `sqrt` | A near name with another meaning |
| 7 | `pow`, `log`, `first`, `last`, `tostring`, `tonumber` | There is no such function | No hint, while `left`, `right`, `sign`, `concat` have one |
| 8 | `items[*].price`; `items.price`; `title & "x"` | the problem is named | No hint: an aggregate; `items[*].price`; a template |

Helpful messages: `titles.en` (write `titles["en"]`), `? :`, `&&`, `=`, `??`, `left`, `right`, `sign`, `"{price}" + "x"`, a field of the row read from an item (`@row.title`).

## Never needed

Functions: every one of the 29 is used at least once. `exp`, `log10`, `sqrt`, `ln`, `abs`, `upper`, `contains`, `startswith`, `endswith` are used only by the product examples, not by the 40 tasks; `exp` only as `exp(1)`. `keys` is used once.

Path forms no formula used: `@key`; `@outer.@next`; `@outer.@key`; `@parent` three levels up; a field of a dictionary entry (`stock["riga"].qty`); lists of lists and dictionaries of dictionaries; an index together with `[*]` in one path (`matrix[*][0]`, `orders[0].lines[*].qty`); `isnull` of an object or a list. Also the escapes `\{` and `\}`.

Used once: `@outer.@prev`, a constant key `titles["en"]`, a computed index.

## Product examples: complete list

### A flat product

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `price` | `price` | `120` | written |  |
| `quantity` | `quantity` | `5` | written |  |
| `price * quantity` | `price * quantity` | `600` | written |  |
| `quantity * price` | `quantity * price` | `600` | written |  |
| `price * qty` | `price * qty` | `600` | written |  |
| `qty * unitPrice` | `qty * unitPrice` | `62.5` | written |  |
| `quantity > 0` | `quantity > 0` | `true` | written |  |
| `quantity >= 5` | `quantity >= 5` | `true` | written |  |
| `price > 100` | `price > 100` | `true` | written |  |
| `price <= 1000` | `price <= 1000` | `true` | written |  |
| `quantity > 0 && price < 1000` | `quantity > 0 and price < 1000` | `true` | written |  |
| `price * 0.05` | `price * 0.05` | `6` | written |  |
| `price * 1.1` | `price * 1.1` | `132` | written |  |
| `price * 1.2` | `price * 1.2` | `144` | written |  |
| `total + tax` | `total + tax` | `120` | written |  |
| `price + tax` | `price + tax` | `140` | written |  |
| `price - discount` | `price - discount` | `119.9` | written |  |
| `total / count` | `total / count` | `25` | written |  |
| `amount / units` | `amount / units` | `2.25` | written |  |
| `subtotal + tax` | `subtotal + tax` | `100` | written |  |
| `subtotal * 0.1` | `subtotal * 0.1` | `8` | written |  |
| `subtotal * 0.2` | `subtotal * 0.2` | `16` | written |  |
| `subtotal * discount / 100` | `subtotal * discount / 100` | `8` | written | with `{"discount":10}` |
| `subtotal - discountAmount` | `subtotal - discountAmount` | `72` | written |  |
| `basePrice - discountAmount` | `basePrice - discountAmount` | `192` | written |  |
| `basePrice * category.priceMultiplier` | `basePrice * category.priceMultiplier` | `300` | written |  |
| `item.price * item.quantity` | `item.price * item.quantity` | `30` | written |  |
| `item.metadata.category` | `item.metadata.category` | `"light"` | written |  |
| `monthlyPrice * 12` | `monthlyPrice * 12` | `120` | written |  |
| `price * (1 + taxRate)` | `price * (1 + taxRate)` | `144` | written |  |
| `round(basePrice * quantity * (1 - discount), 2)` | `round(basePrice * quantity * (1 - discount), 2)` | `900` | written |  |
| `round(costPrice * markup, 2)` | `round(costPrice * markup, 2)` | `75` | written |  |
| `round(basePrice * discountPercent / 100, 2)` | `round(basePrice * discountPercent / 100, 2)` | `30` | written |  |
| `round(priceBeforeTax * taxRate, 2)` | `round(priceBeforeTax * taxRate, 2)` | `20` | written |  |
| `priceBeforeTax + taxAmount` | `priceBeforeTax + taxAmount` | `119.99` | written |  |
| `if(finalPrice > 0, round((finalPrice - costPrice) / finalPrice * 100, 1), 0)` | `if(finalPrice > 0, round((finalPrice - costPrice) / finalPrice * 100, 1), 0)` | `33.3` | written |  |
| `if(price > 100, price * 0.9, price)` | `if(price > 100, price * 0.9, price)` | `108` | written |  |
| `if(isPremium, price * quantity * (1 - discount) * 0.9, price * quantity * (1 - discount))` | `price * quantity * (1 - discount) * if(isPremium, 0.9, 1)` | `486` | written |  |
| `quantity >= 100 ? 0.20 : (quantity >= 50 ? 0.15 : (quantity >= 10 ? 0.10 : 0))` | `if(quantity >= 100, 0.20, quantity >= 50, 0.15, quantity >= 10, 0.10, 0)` | `0.15` | written | with `{"quantity":60}` |
| `if(stock > 0, "In Stock", "Out of Stock")` | `if(stock > 0, "In Stock", "Out of Stock")` | `"In Stock"` | written |  |
| `if(stock > 0, "Available", "Out of Stock")` | `if(stock > 0, "Available", "Out of Stock")` | `"Out of Stock"` | written | with `{"stock":0}` |
| `if(stock > 0, concat(tostring(stock)), concat(tostring(stock)))` | `if(stock > 0, "{stock}", "{stock}")` | `"8"` | written |  |
| `payment.kind == "card" ? payment.fee : 0` | `if(payment.kind == "card", payment.fee, 0)` | `2.5` | written |  |
| `concat("Order: ", id)` | `"Order: {id}"` | `"Order: A-7"` | written |  |
| `concat("Price: ", price, " ", currency)` | `"Price: {price} {currency}"` | `"Price: 120 USD"` | written |  |
| `concat("Price: ", price, " USD")` | `"Price: {price} USD"` | `"Price: 120 USD"` | written |  |
| `title + " — $" + price` | `"{title} — ${price}"` | `"Lamp — $120"` | written |  |
| `concat(round(discount * 100), "%")` | `"{round(discount * 100)}%"` | `"10%"` | written |  |
| `unknownField * 2` | `unknownField * 2` | `{"problem":"unknown-field","at":0}` | never a formula | a story that shows the message of a mistake |
| `round(random() * 5)` | – | – | never a formula, cannot be written | missing: random numbers: excluded, a formula gives the same every time |

### Scores and stats

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `baseDamage` | `baseDamage` | `40` | written |  |
| `baseDamage * attackSpeed` | `baseDamage * attackSpeed` | `60` | written |  |
| `baseDamage * attackSpeed * (1 + critChance * critMultiplier)` | `baseDamage * attackSpeed * (1 + critChance * critMultiplier)` | `90` | written |  |
| `baseDamage / attackSpeed` | `baseDamage / attackSpeed` | `26.666666666666668` | written |  |
| `damage * speed` | `damage * speed` | `60` | written |  |
| `baseDamage * speed` | `baseDamage * speed` | `80` | written |  |
| `stats.damage` | `stats.damage` | `20` | written |  |
| `stats.base.damage * stats.multiplier` | `stats.base.damage * stats.multiplier` | `15` | written |  |
| `stats.damage * stats.multiplier` | `stats.damage * stats.multiplier` | `30` | written |  |
| `stats.baseDamage + stats.bonusDamage` | `stats.baseDamage + stats.bonusDamage` | `15` | written |  |
| `stats.damage * multiplier` | `stats.damage * multiplier` | `60` | written |  |
| `confidence * 100` | `confidence * 100` | `93` | written |  |
| `if(dps >= 500, "S", if(dps >= 300, "A", if(dps >= 100, "B", "C")))` | `if(dps >= 500, "S", dps >= 300, "A", dps >= 100, "B", "C")` | `"A"` | written |  |
| `score >= passingScore ? "Pass" : "Fail"` | `if(score >= passingScore, "Pass", "Fail")` | `"Pass"` | written |  |
| `score >= 90 ? "A" : (score >= 80 ? "B" : (score >= 70 ? "C" : (score >= 60 ? "D" : "F")))` | `if(score >= 90, "A", score >= 80, "B", score >= 70, "C", score >= 60, "D", "F")` | `"B"` | written |  |
| `if(not(isPassing), "F", if(score >= 90, "A", if(score >= 80, "B", if(score >= 70, "C", if(score >= 60, "D", "F")))))` | `if(not isPassing or score < 60, "F", score >= 90, "A", score >= 80, "B", score >= 70, "C", "D")` | `"F"` | written | with `{"isPassing":false}` |
| `if(isPassing and score >= 60, "Passed", "Failed")` | `if(isPassing and score >= 60, "Passed", "Failed")` | `"Passed"` | never a formula | the draft syntax is the syntax now |

### Numbers

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `a + b` | `a + b` | `9` | written |  |
| `a - b` | `a - b` | `5` | written |  |
| `a * b` | `a * b` | `14` | written |  |
| `a / b` | `a / b` | `3.5` | written |  |
| `a % b` | `a % b` | `1` | written |  |
| `a + 1` | `a + 1` | `8` | written |  |
| `b * 2` | `b * 2` | `4` | written |  |
| `a + b * c` | `a + b * c` | `13` | written |  |
| `(a + b) * c` | `(a + b) * c` | `27` | written |  |
| `a + b - c` | `a + b - c` | `6` | written |  |
| `-a + b` | `-a + b` | `-5` | written |  |
| `a == b` | `a == b` | `false` | written |  |
| `a != b` | `a != b` | `true` | written |  |
| `a > b` | `a > b` | `true` | written |  |
| `a < b` | `a < b` | `false` | written |  |
| `a >= b` | `a >= b` | `true` | written |  |
| `a <= b` | `a <= b` | `false` | written |  |
| `x == y` | `x == y` | `false` | written |  |
| `x != y` | `x != y` | `true` | written |  |
| `x < y` | `x < y` | `true` | written |  |
| `x <= y` | `x <= y` | `true` | written |  |
| `x > y` | `x > y` | `false` | written |  |
| `x >= y` | `x >= y` | `false` | written |  |
| `x == 10` | `x == 10` | `true` | written |  |
| `min(a, b, c)` | `min(a, b, c)` | `2` | written |  |
| `max(a, b, c)` | `max(a, b, c)` | `7` | written |  |
| `max(min(a, 20), 0)` | `max(min(a, 20), 0)` | `7` | written |  |
| `if(x > 0, x, 0)` | `if(x > 0, x, 0)` | `10` | written |  |
| `-value` | `-value` | `-2.25` | written |  |
| `value % 3` | `value % 3` | `2.25` | written |  |
| `value % 2 == 0` | `value % 2 == 0` | `false` | written |  |
| `(value + 3) * 2` | `(value + 3) * 2` | `10.5` | written |  |
| `value + -3` | `value + -3` | `-0.75` | written |  |
| `value / divisor` | `value / divisor` | `0.5625` | written |  |
| `round(value)` | `round(value)` | `2` | written |  |
| `round(value, 2)` | `round(value, 2)` | `2.35` | written | with `{"value":2.345}` |
| `round(value, decimals)` | `round(value, decimals)` | `2.3` | written |  |
| `floor(value)` | `floor(value)` | `2` | written |  |
| `ceil(value)` | `ceil(value)` | `3` | written |  |
| `abs(value)` | `abs(value)` | `2.25` | written | with `{"value":-2.25}` |
| `sqrt(abs(value))` | `sqrt(abs(value))` | `1.5` | written | with `{"value":-2.25}` |
| `pow(abs(value), 2)` | `abs(value) ^ 2` | `5.0625` | written |  |
| `sign(value)` | `if(value > 0, 1, value < 0, -1, 0)` | `-1` | different shape | no `sign`; with `{"value":-2.25}` |
| `round(log(value), 4)` | `round(ln(value), 4)` | `0.8109` | written |  |
| `log10(value)` | `log10(value)` | `2` | written | with `{"value":100}` |
| `isNull(value)` | `isnull(value)` | `false` | written |  |
| `base * multiplier` | `base * multiplier` | `15` | written |  |
| `input * 2` | `input * 2` | `10` | written |  |
| `step1 + 10` | `step1 + 10` | `20` | written |  |
| `step2 * 3` | `step2 * 3` | `60` | written |  |
| `step3 / 2` | `step3 / 2` | `30` | written |  |
| `rootValue * 2` | `rootValue * 2` | `8` | written |  |
| `sourceValue * 2` | `sourceValue * 2` | `12` | written |  |
| `tostring(numValue)` | `"{numValue}"` | `"42"` | written |  |
| `toboolean(numValue)` | `numValue != 0` | `true` | written |  |
| `coalesce(primary, secondary, fallback)` | `coalesce(primary, secondary, fallback)` | `8` | written |  |
| `max(max, 0)` | `max(max, 0)` | `120` | written |  |
| `min(min, 100)` | `min(min, 100)` | `40` | written |  |
| `max(max - field.min, 0)` | `max(max - field.min, 0)` | `100` | written |  |
| `round(round * 2)` | `round(round * 2)` | `5` | written |  |

### Constants

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `round(3.14159, 2)` | `round(3.14159, 2)` | `3.14` | written |  |
| `round(3.5)` | `round(3.5)` | `4` | written |  |
| `floor(3.9)` | `floor(3.9)` | `3` | written |  |
| `floor(3.7)` | `floor(3.7)` | `3` | written |  |
| `ceil(3.1)` | `ceil(3.1)` | `4` | written |  |
| `ceil(3.2)` | `ceil(3.2)` | `4` | written |  |
| `abs(-5)` | `abs(-5)` | `5` | written |  |
| `sqrt(16)` | `sqrt(16)` | `4` | written |  |
| `pow(2, 3)` | `2 ^ 3` | `8` | written |  |
| `min(1, 5, 3)` | `min(1, 5, 3)` | `1` | written |  |
| `max(1, 5, 3)` | `max(1, 5, 3)` | `5` | written |  |
| `log(2.718)` | `ln(2.718)` | `0.999896315728952` | written |  |
| `log(10)` | `ln(10)` | `2.302585092994046` | written |  |
| `log10(100)` | `log10(100)` | `2` | written |  |
| `exp(1)` | `exp(1)` | `2.7182818284590455` | written |  |
| `round(exp(1), 4)` | `round(exp(1), 4)` | `2.7183` | written |  |
| `sign(-5)` | `if(-5 > 0, 1, -5 < 0, -1, 0)` | `-1` | different shape | no `sign` |
| `sign(0)` | `if(0 > 0, 1, 0 < 0, -1, 0)` | `0` | different shape | no `sign` |
| `sign(5)` | `if(5 > 0, 1, 5 < 0, -1, 0)` | `1` | different shape | no `sign` |
| `and(true, false)` | `true and false` | `false` | written |  |
| `or(true, false)` | `true or false` | `true` | written |  |
| `not(true)` | `not true` | `false` | written |  |
| `coalesce(null, 5)` | `coalesce(optional, 5)` | `5` | changed on purpose | `null` is written only as a result of `if` |
| `concat("a", "b")` | `"{"a"}{"b"}"` | `"ab"` | written |  |
| `upper("hello")` | `upper("hello")` | `"HELLO"` | written |  |
| `lower("HELLO")` | `lower("HELLO")` | `"hello"` | written |  |
| `length("hello")` | `length("hello")` | `5` | written |  |
| `trim(" hi ")` | `trim(" hi ")` | `"hi"` | written |  |
| `left("hello", 2)` | `substring("hello", 0, 2)` | `"he"` | written |  |
| `right("hello", 2)` | `substring("hello", -2, 2)` | `"lo"` | different shape | no `right`: the count is written twice |
| `replace("hello", "l", "L")` | `replace("hello", "l", "L")` | `"heLLo"` | changed on purpose | `replace` changes every occurrence, not only the first |
| `contains("hello", "ell")` | `contains("hello", "ell")` | `true` | written |  |
| `startsWith("hello", "he")` | `startswith("hello", "he")` | `true` | written |  |
| `endsWith("hello", "lo")` | `endswith("hello", "lo")` | `true` | written |  |
| `toString(42)` | `"{42}"` | `"42"` | written |  |
| `tostring(42)` | `"{42}"` | `"42"` | written |  |
| `toNumber("42")` | `number("42")` | `42` | written |  |
| `tonumber("42")` | `number("42")` | `42` | written |  |
| `toBoolean(1)` | `1 != 0` | `true` | written |  |
| `toboolean(1)` | `1 != 0` | `true` | written |  |
| `toboolean(0)` | `0 != 0` | `false` | written |  |

### Texts

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `concat(a, b)` | `"{a}{b}"` | `"foobar"` | written |  |
| `concat(firstName, " ", lastName)` | `"{firstName} {lastName}"` | `"Ann Lee"` | written |  |
| `concat(firstName, ' ', lastName)` | `"{firstName} {lastName}"` | `"Ann Lee"` | written |  |
| `firstName + " " + lastName` | `"{firstName} {lastName}"` | `"Ann Lee"` | written |  |
| `concat(firstName, lastName)` | `"{firstName}{lastName}"` | `"AnnLee"` | written |  |
| `first + " " + last` | `"{first} {last}"` | `"Ann Lee"` | written |  |
| `concat(user.profile.firstName, " ", user.profile.lastName)` | `"{user.profile.firstName} {user.profile.lastName}"` | `"Ann Lee"` | written |  |
| `user.profile.name` | `user.profile.name` | `"ann"` | written |  |
| `upper(firstName)` | `upper(firstName)` | `"ANN"` | written |  |
| `lower(lastName)` | `lower(lastName)` | `"lee"` | written |  |
| `upper(text)` | `upper(text)` | `"HELLO WORLD"` | written |  |
| `lower(text)` | `lower(text)` | `"hello world"` | written |  |
| `trim(text)` | `trim(text)` | `"Hello"` | written | with `{"text":"  Hello "}` |
| `left(text, 3)` | `substring(text, 0, 3)` | `"Hel"` | written |  |
| `left(trim(text), 3)` | `substring(trim(text), 0, 3)` | `"Hel"` | written | with `{"text":"  Hello "}` |
| `right(text, 3)` | `substring(text, -3, 3)` | `"rld"` | different shape | no `right`: the count is written twice |
| `right(trim(text), 3)` | `substring(trim(text), -3, 3)` | `"llo"` | different shape | no `right`: the count is written twice; with `{"text":"  Hello "}` |
| `replace(trim(text), "o", "0")` | `replace(trim(text), "o", "0")` | `"Hell0 W0rld"` | changed on purpose | `replace` changes every occurrence, not only the first |
| `length(text)` | `length(text)` | `11` | written |  |
| `length(value) == 0` | `length(value) == 0` | `true` | written |  |
| `length(nickname) > 0 ? nickname : (length(name) > 0 ? name : "Anonymous")` | `if(length(nickname) > 0, nickname, length(name) > 0, name, "Anonymous")` | `"hello"` | written |  |
| `isnull(text)` | `isnull(text)` | `false` | written |  |
| `contains(text, search)` | `contains(text, search)` | `true` | written |  |
| `startswith(text, search)` | `startswith(text, search)` | `false` | written |  |
| `endswith(text, search)` | `endswith(text, search)` | `true` | written |  |
| `startswith(text, "Hello")` | `startswith(text, "Hello")` | `true` | written |  |
| `endswith(text, "World")` | `endswith(text, "World")` | `true` | written |  |
| `upper(name)` | `upper(name)` | `"HELLO"` | written |  |
| `lower(name)` | `lower(name)` | `"hello"` | written |  |
| `trim(name)` | `trim(name)` | `"hello"` | written |  |
| `left(name, 3)` | `substring(name, 0, 3)` | `"hel"` | written |  |
| `right(name, 3)` | `substring(name, -3, 3)` | `"llo"` | different shape | no `right`: the count is written twice |
| `replace(name, "o", "0")` | `replace(name, "o", "0")` | `"hell0"` | changed on purpose | `replace` changes every occurrence, not only the first |
| `length(name)` | `length(name)` | `5` | written |  |
| `contains(name, "ell")` | `contains(name, "ell")` | `true` | written |  |
| `startswith(name, "hel")` | `startswith(name, "hel")` | `true` | written |  |
| `endswith(name, "llo")` | `endswith(name, "llo")` | `true` | written |  |
| `tonumber(strValue)` | `number(strValue)` | `42` | written |  |
| `status == "active"` | `status == "active"` | `true` | written |  |
| `role != "guest"` | `role != "guest"` | `true` | written |  |
| `role == "admin" \|\| role == "editor"` | `role == "admin" or role == "editor"` | `true` | written |  |
| `length(trim(content)) / 5` | `length(trim(content)) / 5` | `2` | written |  |
| `ceil(wordCount / wordsPerMinute)` | `ceil(wordCount / wordsPerMinute)` | `3` | written |  |
| `concat(toString(readingTimeMinutes), " min read")` | `"{readingTimeMinutes} min read"` | `"3 min read"` | written |  |
| `["field-name"]` | `` `field-name` `` | `"dash"` | written |  |
| `['field-name']` | `` `field-name` `` | `"dash"` | written |  |
| `obj["field-name"].value` | `` obj.`field-name`.value `` | `"inside"` | written |  |
| `["field-one"]["field-two"]` | `` `field-one`.`field-two` `` | `"two"` | written |  |
| `["items-list"][0]["val"]` | `` `items-list`[0].val `` | `"zero"` | written |  |
| `["price-new"] * 2` | `` `price-new` * 2 `` | `42` | written |  |

### Fields that may be empty

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `coalesce(nickname, name, "Anonymous")` | `coalesce(nickname, name, "Anonymous")` | `"Ann"` | written |  |
| `isnull(optionalField)` | `isnull(optionalField)` | `true` | written |  |

### True and false

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `isActive && hasPermission` | `isActive and hasPermission` | `false` | written |  |
| `isActive \|\| hasPermission` | `isActive or hasPermission` | `true` | written |  |
| `!isActive` | `not isActive` | `false` | written |  |
| `and(isActive, hasPermission)` | `isActive and hasPermission` | `false` | written |  |
| `or(isActive, hasPermission)` | `isActive or hasPermission` | `true` | written |  |
| `not(isActive)` | `not isActive` | `false` | written |  |
| `a && b` | `a and b` | `false` | written |  |
| `a \|\| b` | `a or b` | `true` | written |  |
| `!a` | `not a` | `false` | written |  |
| `and(a, b)` | `a and b` | `false` | written |  |
| `or(isAdmin, isOwner)` | `isAdmin or isOwner` | `true` | written |  |
| `not(isDeleted)` | `not isDeleted` | `true` | written |  |
| `enabled && rollout >= 100` | `enabled and rollout >= 100` | `true` | written |  |

### An order with items

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `count(items) > 0 ? items[0].value : 0` | `coalesce(items[0].value, 0)` | `10` | written |  |
| `count(items) > 0 ? items[-1].value : 0` | `coalesce(items[-1].value, 0)` | `30` | written |  |
| `count(items) > 0 ? first(items).value : 0` | `coalesce(items[0].value, 0)` | `10` | written |  |
| `count(items) > 0 ? last(items).value : 0` | `coalesce(items[-1].value, 0)` | `30` | written |  |
| `count(items) > 1 ? items[1].value : 0` | `coalesce(items[1].value, 0)` | `20` | written |  |
| `count(items) > 1 ? items[-2].value : 0` | `coalesce(items[-2].value, 0)` | `20` | written |  |
| `(count(items) > 0 ? items[0].value : 0) + (count(items) > 1 ? items[1].value : 0)` | `coalesce(items[0].value, 0) + coalesce(items[1].value, 0)` | `30` | written |  |
| `count(items) > 0 ? items[0].subtotal + (count(items) > 1 ? items[1].subtotal : 0) + (count(items) > 2 ? items[2].subtotal : 0) : 0` | `coalesce(items[0].subtotal, 0) + coalesce(items[1].subtotal, 0) + coalesce(items[2].subtotal, 0)` | `115` | written |  |
| `count(items) > 0 ? round(avg(items[*].price), 2) : 0` | `coalesce(round(avg(items[*].price), 2), 0)` | `25` | written |  |
| `sum(items[*].price)` | `sum(items[*].price)` | `75` | written |  |
| `sum(items[*].quantity)` | `sum(items[*].quantity)` | `5` | written |  |
| `sum(items[*].subtotal)` | `sum(items[*].subtotal)` | `115` | written |  |
| `sum(items[*].qty * items[*].price)` | `sum(items[*].qty * items[*].price)` | `115` | written |  |
| `avg(items[*].unitPrice)` | `avg(items[*].unitPrice)` | `25` | written |  |
| `avg(items[*].rating)` | `avg(items[*].rating)` | `4` | written |  |
| `count(items)` | `count(items[*])` | `3` | written |  |
| `count(items[*])` | `count(items[*])` | `3` | written |  |
| `length(items)` | `count(items[*])` | `3` | written |  |
| `items[0].price` | `items[0].price` | `10` | written |  |
| `items[-1].name` | `items[-1].name` | `"Bag"` | written |  |
| `items[-2].price` | `items[-2].price` | `30` | written |  |
| `items[0].price + items[1].price` | `items[0].price + items[1].price` | `40` | written |  |
| `first(items[*].name)` | `items[0].name` | `"Pen"` | written |  |
| `last(items[*].name)` | `items[-1].name` | `"Bag"` | written |  |
| `items[*].price` | `join("{items[*].price}", ", ")` | `"10, 30, 35"` | changed on purpose | a formula gives one value, never a list or an object |
| `first(items)` | `items[0].name` | `"Pen"` | changed on purpose | a formula gives one value, never a list or an object |
| `last(items)` | `items[-1].name` | `"Bag"` | changed on purpose | a formula gives one value, never a list or an object |
| `filter(items[*], @current.active)` | `join(if(items[*].active, items[*].name, null), ", ")` | `"Pen, Bag"` | never a formula | a formula gives one value, never a list or an object |
| `map(items[*], @current.price * 1.1)` | `join("{round(items[*].price * 1.1, 2)}", ", ")` | `"11, 33, 38.5"` | never a formula | a formula gives one value, never a list or an object |
| `count(filter(items[*], @current.active))` | `sum(if(items[*].active, 1, 0))` | `2` | never a formula |  |
| `sum(map(items[*], @current.qty * @current.price))` | `sum(items[*].qty * items[*].price)` | `115` | never a formula |  |
| `sum(lines[*].net)` | `sum(lines[*].net)` | `12` | written |  |
| `inventory[0].price` | `inventory[0].price` | `3` | written |  |
| `inventory[-1].price` | `inventory[-1].price` | `4` | written |  |
| `inventory[1].quantity` | `inventory[1].quantity` | `6` | written |  |
| `COUNT(inventory[*] WHERE equipped = true)` | `sum(if(inventory[*].equipped, 1, 0))` | `1` | never a formula |  |
| `SUM(ingredients[*].count)` | `sum(ingredients[*].count)` | `5` | written |  |
| `SUM(ingredients[*].count * ingredients[*].item.price)` | `sum(ingredients[*].count * ingredients[*].item.price)` | `15` | written |  |
| `equipment[*].slot` | `join(equipment[*].slot, ", ")` | `"head, hand"` | changed on purpose | a formula gives one value, never a list or an object |
| `avg(ratings[*].score)` | `avg(ratings[*].score)` | `4.5` | written |  |

### Lists and a dictionary

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `sum(values)` | `sum(values[*])` | `19` | written |  |
| `count(values)` | `count(values[*])` | `3` | written |  |
| `count(values) > 0 ? round(avg(values), 2) : 0` | `coalesce(round(avg(values[*]), 2), 0)` | `6.33` | written |  |
| `values[0]` | `values[0]` | `4` | written |  |
| `values[-1]` | `values[-1]` | `7` | written |  |
| `sum(numbers)` | `sum(numbers[*])` | `9` | written |  |
| `avg(numbers)` | `avg(numbers[*])` | `3` | written |  |
| `count(numbers)` | `count(numbers[*])` | `3` | written |  |
| `first(numbers)` | `numbers[0]` | `1` | written |  |
| `last(numbers)` | `numbers[-1]` | `6` | written |  |
| `includes(numbers, searchNum)` | `includes(numbers[*], searchNum)` | `true` | written |  |
| `sum(prices)` | `sum(prices[*])` | `15` | written |  |
| `avg(scores)` | `avg(scores[*])` | `4` | written |  |
| `avg(scores[*])` | `avg(scores[*])` | `4` | written |  |
| `sum(weights[*])` | `sum(weights[*])` | `0.75` | written |  |
| `tags[0]` | `tags[0]` | `"new"` | written |  |
| `includes(tags, searchTag)` | `includes(tags[*], searchTag)` | `true` | written |  |
| `includes(tags, "featured")` | `includes(tags[*], "featured")` | `false` | written |  |
| `includes(tags[*], "vip")` | `includes(tags[*], "vip")` | `true` | written |  |
| `join(tags)` | `join(tags[*], ",")` | `"new,vip"` | written |  |
| `join(tags, " \| ")` | `join(tags[*], " \| ")` | `"new \| vip"` | written |  |
| `join(tags[*], ", ")` | `join(tags[*], ", ")` | `"new, vip"` | written |  |
| `environments[0]` | `environments[0]` | `"dev"` | written |  |
| `count(tasksCompleted)` | `count(tasksCompleted[*])` | `2` | written |  |
| `count(/tasksCompleted)` | `count(@row.tasksCompleted[*])` | `2` | written |  |
| `tasksCompleted[0].taskId` | `tasksCompleted[0].taskId` | `"t1"` | written |  |
| `count(localizedAnswers)` | `count(localizedAnswers[*])` | `3` | written |  |
| `count(/localizedAnswers)` | `count(@row.localizedAnswers[*])` | `3` | written |  |
| `sum(localizedAnswers[*].score)` | `sum(localizedAnswers[*].score)` | `9` | written |  |
| `ctas[0].label` | `ctas[0].label` | `"Buy"` | written |  |
| `count(ctas)` | `count(ctas[*])` | `1` | written |  |
| `count(features)` | `count(features[*])` | `2` | written |  |
| `sum(features[*].weight)` | `sum(features[*].weight)` | `3` | written |  |
| `sum(rules[*].weight)` | `sum(rules[*].weight)` | `5` | written |  |
| `count(titles{*})` | `count(titles[*])` | `2` | written |  |
| `coalesce(titles.en, first(titles{*}), "")` | – | – | cannot be written | missing: the first of many values: an entry of a dictionary |

### Lists in lists

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `sum(orders[*].items[*].amount)` | `sum(orders[*].items[*].amount)` | `7` | written |  |
| `count(orders[*].items[*])` | `count(orders[*].items[*])` | `3` | written |  |
| `sum(data[*].nested.values[*].score)` | `sum(data[*].nested.values[*].score)` | `8` | written |  |
| `count(data[*].nested.values[*]) > 0 ? round(avg(data[*].nested.values[*].score), 2) : 0` | `coalesce(round(avg(data[*].nested.values[*].score), 2), 0)` | `2.67` | written |  |
| `orders[*].items[*].amount` | `join("{orders[*].items[*].amount}", ", ")` | `"1, 2, 4"` | changed on purpose | a formula gives one value, never a list or an object |
| `values[*].nested.value` | `join("{values[*].nested.value}", ", ")` | `"1, 2"` | changed on purpose | a formula gives one value, never a list or an object |
| `orders[*].items` | `count(orders[*].items[*])` | `3` | changed on purpose | a formula gives one value, never a list or an object |
| `orders[*].items[*]` | `join(orders[*].items[*].name, ", ")` | `"Pen, Cup, Bag"` | changed on purpose | a formula gives one value, never a list or an object |

### An item of an order (`items[1].result`)

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `upper(../id)` | `upper(@parent.id)` | `"A-7"` | written |  |
| `../isActive` | `@parent.isActive` | `true` | written |  |
| `../discount` | `@parent.discount` | `0.1` | written |  |
| `../config.multiplier` | `@parent.config.multiplier` | `2` | written |  |
| `../total - fee` | `@parent.total - fee` | `97.5` | written |  |
| `/discount` | `@row.discount` | `0.1` | written |  |
| `/taxRate` | `@row.taxRate` | `0.2` | written |  |
| `/config.tax` | `@row.config.tax` | `0.25` | written |  |
| `/name + " plan"` | `"{@row.name} plan"` | `"Pro plan"` | written |  |
| `ownerSegmentId + ":" + /owner` | `"{ownerSegmentId}:{@row.owner}"` | `"s1:ann"` | written |  |
| `concat(price, " ", /config.currency)` | `"{price} {@row.config.currency}"` | `"30 USD"` | written |  |
| `price * /taxRate` | `price * @row.taxRate` | `6` | written |  |
| `price * (1 + /taxRate)` | `price * (1 + @row.taxRate)` | `36` | written |  |
| `round(price * (1 + /taxRate), 2)` | `round(price * (1 + @row.taxRate), 2)` | `36` | written |  |
| `round(subtotal * (1 + /taxRate), 2)` | `round(subtotal * (1 + @row.taxRate), 2)` | `72` | written |  |
| `price * /config.multiplier` | `price * @row.config.multiplier` | `60` | written |  |
| `unitPrice * /config.multiplier` | `unitPrice * @row.config.multiplier` | `50` | written |  |
| `unitPrice * (1 - /discount)` | `unitPrice * (1 - @row.discount)` | `22.5` | written |  |
| `price * (1 - ../discount)` | `price * (1 - @parent.discount)` | `27` | written |  |
| `round(price * (1 - ../discount), 2)` | `round(price * (1 - @parent.discount), 2)` | `27` | written |  |
| `round(net * ../taxRate, 2)` | `round(net * @parent.taxRate, 2)` | `10` | written |  |
| `price * ../settings.tax.rate` | `price * @parent.settings.tax.rate` | `15` | written |  |
| `/value + round(log(#index * 10), 1)` | `@row.value + round(ln(@index * 10), 1)` | `7.3` | written |  |
| `#index` | `@index` | `1` | written |  |
| `#index + 1` | `@index + 1` | `2` | written |  |
| `#length` | `@count` | `3` | written |  |
| `#index < #length / 2` | `@index < @count / 2` | `true` | written |  |
| `#first` | `@index == 0` | `false` | written |  |
| `#last` | `@index == @count - 1` | `false` | written |  |
| `#first ? ">> " : "   "` | `if(@index == 0, ">> ", "   ")` | `"   "` | written |  |
| `#last ? " (end)" : ""` | `if(@index == @count - 1, " (end)", "")` | `""` | written |  |
| `concat(#index + 1, ". ", name)` | `"{@index + 1}. {name}"` | `"2. Cup"` | written |  |
| `price * (#index + 1)` | `price * (@index + 1)` | `60` | written |  |
| `if(#first, 0, @prev.value)` | `if(@index == 0, 0, @prev.value)` | `10` | written |  |
| `if(#first, 0, value - @prev.value)` | `if(@index == 0, 0, value - @prev.value)` | `10` | written |  |
| `if(#first, null, value - @prev.value)` | `value - @prev.value` | `10` | written |  |
| `if(#last, 0, @next.value)` | `if(@index == @count - 1, 0, @next.value)` | `30` | written |  |
| `if(#last, false, @next.value > value)` | `if(@index == @count - 1, false, @next.value > value)` | `true` | written |  |
| `#first ? amount : @prev.balance + amount` | `coalesce(@prev.balance, 0) + amount` | `8` | written |  |
| `if(#first, value, @prev.runningTotal + value)` | `coalesce(@prev.runningTotal, 0) + value` | `30` | written |  |
| `if(#first, subtotal, @prev.runningTotal + subtotal)` | `coalesce(@prev.runningTotal, 0) + subtotal` | `70` | written |  |
| `if(#first, value, @prev.total + value)` | `coalesce(@prev.total, 0) + value` | `24` | written |  |

### An item of a list of numbers (`steps[1]`)

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `@prev` | `@prev` | `5` | written |  |
| `@next` | `@next` | `9` | written |  |

### An item in a list of a list (`orders[1].items[0].result`)

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `../../rootRate` | `@parent.@parent.rootRate` | `0.3` | written |  |
| `price * ../../taxRate` | `price * @parent.@parent.taxRate` | `2` | written |  |
| `price * ../../globalRate` | `price * @parent.@parent.globalRate` | `5` | written |  |
| `#parent.index` | `@outer.@index` | `1` | written |  |
| `#parent.length` | `@outer.@count` | `2` | written |  |
| `concat("Order ", #parent.index + 1, " - Item ", #index + 1)` | `"Order {@outer.@index + 1} - Item {@index + 1}"` | `"Order 2 - Item 1"` | written |  |
| `concat("Group ", #parent.index + 1, " of ", #parent.length)` | `"Group {@outer.@index + 1} of {@outer.@count}"` | `"Group 2 of 2"` | written |  |
| `concat(#parent.index + 1, ".", #index + 1)` | `"{@outer.@index + 1}.{@index + 1}"` | `"2.1"` | written |  |
| `@root.prev` | `@outer.@prev.id` | `"O1"` | changed on purpose | a formula gives one value, never a list or an object |

### An item three lists deep (`buildings[1].floors[0].rooms[2].result`)

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `#root.index` | `@outer.@outer.@index` | `1` | written |  |
| `#parent.parent.index` | `@outer.@outer.@index` | `1` | written |  |
| `concat(#root.index + 1, ".", #parent.index + 1, ".", #index + 1)` | `"{@outer.@outer.@index + 1}.{@outer.@index + 1}.{@index + 1}"` | `"2.1.3"` | written |  |
| `concat("B", #parent.parent.index + 1, "-F", #parent.index + 1, "-R", #index + 1)` | `"B{@outer.@outer.@index + 1}-F{@outer.@index + 1}-R{@index + 1}"` | `"B2-F1-R3"` | written |  |

### Rows of another table, given by a host that has them

| Old | New | Gives | Class | Note |
|---|---|---|---|---|
| `COUNT(items WHERE category = $id)` | `count(@referrers(items.category)[*])` | `2` | never a formula | missing: rows of other tables: reserved for the host |
| `AVG(items.price WHERE items.category = $id)` | `avg(@referrers(items.category)[*].price)` | `20` | never a formula | missing: rows of other tables: reserved for the host |

## New tasks: complete list

### A product of a shop

| Task | New | Gives | Class | Note |
|---|---|---|---|---|
| price with an optional discount and tax | `round(price * (1 - coalesce(discount, 0)) * (1 + taxRate), 2)` | `72` | written |  |
| discount badge | `if(coalesce(compareAt, 0) > price, "-{round((1 - price / compareAt) * 100)}%", "")` | `"-20%"` | written |  |
| price label with two decimals: $12.50 | `"{symbols[currency]}{floor(round(price * 100) / 100)}.{substring("0{round(price * 100) % 100}", -2, 2)}"` | `"$12.50"` | waits for `format` | `"{symbols[currency]}{format(price, 2)}"` is enough; this fails below zero; with `{"price":12.5}` |
| average rating with one decimal: 4.0 (3) | `"{floor(round(avg(ratings[*]) * 10) / 10)}.{round(avg(ratings[*]) * 10) % 10} ({count(ratings[*])})"` | `"4.0 (3)"` | waits for `format` | `"{format(avg(ratings[*]), 1)} ({count(ratings[*])})"` is enough |
| number with thousands separators: 1,204,050 | `if(revenue >= 1000000, "{floor(revenue / 1000000)},{substring("00{floor(revenue / 1000) % 1000}", -3, 3)},{substring("00{revenue % 1000}", -3, 3)}", revenue >= 1000, "{floor(revenue / 1000)},{substring("00{revenue % 1000}", -3, 3)}", "{revenue}")` | `"1,204,050"` | waits for `format` | `format` is not enough: it wants separators; this ends at 999,999,999; missing: thousands separators |
| price in another currency, or a note that there is no rate | `coalesce("{round(price / rates[currency], 2)} EUR", "No rate for {currency}")` | `"64 EUR"` | written |  |
| slug of a title with known punctuation | `lower(replace(replace(trim(title), " & ", " "), " ", "-"))` | `"desk-floor-lamp"` | written |  |
| slug of any title: only letters, digits and single dashes | – | – | cannot be written | missing: cleaning a text by kinds of characters |
| SEO title: own or the title, at most 60 characters | `if(length(coalesce(seoTitle, title)) > 60, "{trim(substring(coalesce(seoTitle, title), 0, 59))}…", coalesce(seoTitle, title))` | `"An unusually long title that no search engine would show in…"` | written | with `{"title":"An unusually long title that no search engine would show in full on a page"}` |
| SEO description cut at the end of a word | – | – | cannot be written | missing: position of a part in a text |
| status label from several flags | `if(isArchived, "Archived", not isPublished, "Draft", stock <= reserved, "Sold out", stock - reserved < 5, "Low stock", "In stock")` | `"Low stock"` | written |  |
| price for a quantity from a list of price breaks | `min(if(tiers[*].minQty <= qty, tiers[*].price, null))` | `72` | written |  |
| label of the price break that a quantity reaches | `join(if(tiers[*].minQty == max(if(tiers[*].minQty <= qty, tiers[*].minQty, null)), tiers[*].label, null), "")` | `"Trade"` | different shape | `join` stands in for taking one text; two matches would run together; missing: the first of many values |
| name of the cheapest active variant | `join(if(variants[*].active and variants[*].price == min(if(variants[*].active, variants[*].price, null)), variants[*].name, null), ", ")` | `"M"` | different shape | the condition is written twice, and equal prices give several names; missing: the first of many values |
| name of the first active variant | `join(if(variants[*].active and variants[*].nth == 1, variants[*].name, null), "")` | `"M"` | with a helper field | missing: the first of many values; helper `variants[*].nth` = `coalesce(@prev.nth, 0) + if(active, 1, 0)` |
| number of different colors | `round(sum(1 / variants[*].alike))` | `2` | with a helper field | missing: different values of a list; helper `variants[*].alike` = `sum(if(@parent.variants[*].color == color, 1, 0))` |
| any variant out of stock | `includes(variants[*].stock, 0)` | `true` | written |  |
| names of the warehouses with stock | `join(if(warehouses[*].qty > 0, keys(warehouses), null), ", ")` | `"bern, riga"` | written |  |
| completeness score of a card, in percent | `round((if(isnull(description), 0, 1) + if(isnull(image), 0, 1) + if(isnull(category), 0, 1) + if(count(variants[*]) > 0, 1, 0)) / 4 * 100)` | `75` | written |  |
| title in the language of the reader, else in English, else the main one | `coalesce(titles[locale], titles["en"], title)` | `"Lamp"` | written |  |

### An order with a customer

| Task | New | Gives | Class | Note |
|---|---|---|---|---|
| full name with an optional middle name | `"{customer.first} {coalesce("{customer.middle} ", "")}{customer.last}"` | `"Ann Lee"` | written |  |
| address line where any part may be missing | `substring("{coalesce(", {address.company}", "")}{coalesce(", {address.street}", "")}{coalesce(", {address.unit}", "")}{coalesce(", {address.city}", "")}", 2, 1000)` | `"Main st. 1, Riga"` | different shape | every part brings its separator and the first one is cut off; missing: joining a few values with a separator |
| the first contact there is | `coalesce("Phone: {customer.phone}", "Email: {customer.email}", "No contact")` | `"Email: ann@example.com"` | written |  |
| domain of an email | – | – | cannot be written | missing: position of a part in a text |
| order number padded with zeros: ORD-000042 | `"ORD-{substring("00000{number}", -6, 6)}"` | `"ORD-000042"` | different shape | the zeros are written out; a longer number would lose digits; missing: padding |
| all items shipped | `count(lines[*]) > 0 and not includes(lines[*].shipped, false)` | `false` | written |  |
| how many items are shipped: 2 of 3 items | `"{sum(if(lines[*].shipped, 1, 0))} of {count(lines[*])} item{if(count(lines[*]) == 1, "", "s")}"` | `"2 of 3 items"` | written |  |
| numbered list of the items in one text | `join(lines[*].label, "; ")` | `"1. Pen; 2. Cup; 3. Bag"` | with a helper field | missing: position of each item inside `[*]`; helper `lines[*].label` = `"{@index + 1}. {name}"` |
| lightest, heaviest and average box over all parcels | `"{min(parcels[*].boxes[*].weight)}–{max(parcels[*].boxes[*].weight)} kg, {round(avg(parcels[*].boxes[*].weight), 1)} on average"` | `"1–2.5 kg, 1.8 on average"` | written |  |
| weight of the heaviest parcel, a sum of its boxes | `max(parcels[*].total)` | `3` | with a helper field | missing: an aggregate for each outer item; helper `parcels[*].total` = `sum(boxes[*].weight)` |
| date as 09.03.2024 | `"{substring(dueOn, 8, 2)}.{substring(dueOn, 5, 2)}.{substring(dueOn, 0, 4)}"` | `"09.03.2024"` | written |  |
| days between two dates | `365 * (number(substring(dueOn, 0, 4)) - if((number("1{substring(dueOn, 5, 2)}") - 100) <= 2, 1, 0)) + floor((number(substring(dueOn, 0, 4)) - if((number("1{substring(dueOn, 5, 2)}") - 100) <= 2, 1, 0)) / 4) - floor((number(substring(dueOn, 0, 4)) - if((number("1{substring(dueOn, 5, 2)}") - 100) <= 2, 1, 0)) / 100) + floor((number(substring(dueOn, 0, 4)) - if((number("1{substring(dueOn, 5, 2)}") - 100) <= 2, 1, 0)) / 400) + floor((((number("1{substring(dueOn, 5, 2)}") - 100) + 9) % 12 * 306 + 5) / 10) + (number("1{substring(dueOn, 8, 2)}") - 100) - (365 * (number(substring(createdOn, 0, 4)) - if((number("1{substring(createdOn, 5, 2)}") - 100) <= 2, 1, 0)) + floor((number(substring(createdOn, 0, 4)) - if((number("1{substring(createdOn, 5, 2)}") - 100) <= 2, 1, 0)) / 4) - floor((number(substring(createdOn, 0, 4)) - if((number("1{substring(createdOn, 5, 2)}") - 100) <= 2, 1, 0)) / 100) + floor((number(substring(createdOn, 0, 4)) - if((number("1{substring(createdOn, 5, 2)}") - 100) <= 2, 1, 0)) / 400) + floor((((number("1{substring(createdOn, 5, 2)}") - 100) + 9) % 12 * 306 + 5) / 10) + (number("1{substring(createdOn, 8, 2)}") - 100))` | `10` | different shape | the calendar is computed in the formula; missing: date arithmetic |
| overdue today | – | – | cannot be written | missing: the current date: excluded, a formula gives the same every time |

### A line of a report (`lines[2].result`)

| Task | New | Gives | Class | Note |
|---|---|---|---|---|
| share of the total, in percent | `round(price * qty / sum(@parent.lines[*].price * @parent.lines[*].qty) * 100, 1)` | `40` | written |  |
| running total | `coalesce(@prev.running, 0) + price * qty` | `80` | written |  |
| change from the previous line, in percent | `round((value - @prev.value) / @prev.value * 100, 1)` | `50` | written |  |
| rank by value: 1 of 4 | `"{1 + sum(if(@parent.lines[*].value > value, 1, 0))} of {@count}"` | `"1 of 4"` | written |  |
| average of this line and the two before | `if(@index < 2, null, (value + @prev.value + @parent.lines[@index - 2].value) / 3)` | `100` | written |  |

### A lesson of a course (`sections[1].lessons[2].result`)

| Task | New | Gives | Class | Note |
|---|---|---|---|---|
| number in a nested list: 2.3 Paths | `"{@outer.@index + 1}.{@index + 1} {title}"` | `"2.3 Paths"` | written |  |
| reading time from the text | `"{ceil((length(trim(content)) - length(replace(trim(content), " ", "")) + 1) / 200)} min read"` | `"1 min read"` | different shape | words are counted by spaces: double spaces and line breaks miscount; missing: number of words |


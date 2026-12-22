{{generated}}

# Architecture

How the source is laid out, and where a change goes. For using the library see [Integration](./integration.md).

## Layers

From the lowest to the highest. Each layer is a folder of `src`.

{{layers}}

A file imports only from its own layer and the layers below it. There is one exception: `context` takes only
`type-source` from `check`, so a place of a formula is found without the checker. A file is imported directly: a
layer has no index of its own. The layers are listed in `layers.json`, and the linter refuses any other import.

Outside the layers:

- `src/index.ts` is the list of what is exported;
- `src/formula-spec.ts` is the language as data, a generated file;
- `src/docs` holds the texts and templates the documents are generated from by `pnpm run generate:spec`.

## The way of one formula

`total` of every item of an order is `round(price * @parent.rate)`:

```ts
import { compile, fieldTypes, jsonValues } from '@revisium/formula';

const types = fieldTypes({ rate: 'number', items: [{ price: 'number' }] }, 'items[*].total');
const compiled = compile('round(price * @parent.rate)', types);
if (compiled.ok) {
  const { formula } = compiled;
  const row = { rate: 1.5, items: [{ price: 10 }, { price: 5 }] };

  formula.reads.map(({ place }) => place); // => ['items[*].price', 'rate']
  formula.evaluate(jsonValues(row, 'items[1].total')); // => { ok: true, value: 8 }
}
```

`compile`, once for all rows:

1. `formula/compile.ts` takes the call: it settles the limits and returns every failure as an outcome.
2. `syntax/parser.ts` makes the tree: a call of `round` with the chain `price * @parent.rate` in it. `price` starts from
   the origin `own`, `@parent.rate` from `parent`.
3. `check/checker.ts` goes through the tree. `check/path-checker.ts` asks the types for each origin;
   `context/field-types.ts` answers, as `context/surroundings.ts` knows that `items[*].total` has the item around it and
   the row around the item.
4. `check/fit.ts` finds the form of `*` in `language/operators.ts` and of `round` in `language/functions.ts`, and
   compares the arguments with its parameters. The form builds the evaluator: a function from an evaluation to a value.
5. `context/reads.ts` tells what the formula reads.

`formula.evaluate`, for each row:

1. `evaluation/evaluation.ts` holds the values and the budget of this one evaluation.
2. The evaluator asks the values for `own` and `parent`. `context/json-values.ts` gives the second item and the row;
   `evaluation/conversion.ts` makes sure that `price` and `rate` are numbers.
3. `values/numbers.ts` rounds 7.5 to 8. Every step is charged to `base/budget.ts`.
4. `formula/outcome.ts` makes the outcome, of a value or of a failure from `base/failure.ts`.

## The way of a row

`compileRow` takes all the formulas of a row, once for all rows:

1. `document/compile.ts` compiles each formula in the way above, with the kind its field is declared of, and finds which
   of its reads are of other computed fields.
2. `document/plan.ts` puts together the formulas that wait for one another. A group that goes one way along a list, as a
   running total does, becomes a loop over its items; any other is refused with `cycle`, and `document/order.ts` names the
   circle. The plan has the formulas and the loops, each after what it reads.

`document.evaluate`, for each row:

1. `document/evaluate.ts` follows the plan. It turns the place of a formula, `items[*].total`, into the places there are
   in this row, and copies the objects and lists on the way to them.
2. Each value is computed in the way above and written into the copy, where the next formulas read it. A failed one is
   written as `failedRead`, so that its readers fail with its cause, and becomes null at the end.
3. Each formula has its own `base/budget.ts`, no larger than what is left of the budget of the row.

## The way out of a row

`customer.discount` goes on in another row, which only the host has:

1. The type of `customer` has the mark `outside` of `values/kinds.ts`. `check/path-checker.ts` notes each such crossing;
   `context/reads.ts` makes the legs of the read from them.
2. When the path comes there, `evaluation/evaluation.ts` asks the host for what is behind the mark. The path goes on in
   the answer, as in any other data.
3. `evaluation/walk.ts` goes through all the items of a list although the host has not got one of them, so that it is
   asked for all at once. The walk fails after that.
4. `document/evaluate.ts` tells in the cause of a failure where the formula left the row.

## Where to add

Start with the cases in `src/__tests__/language/language-spec.ts`: they are the tests of the language and the text of
the [Specification](./specification.md). End with `pnpm run generate:spec`.

**A function**, such as `upper(text)`:

- one line in `src/language/functions.ts`, with what it takes, what it gives and what computes it:
  `strictForm('upper(text)', [TEXT], 'text', upper)`. Strict means null for null;
- the computation in `src/values/text.ts`; it charges the budget when its work grows with the value;
- a description with examples in `src/docs/function-docs.ts`.

A function that decides itself which arguments to compute, such as `if`, is in `src/language/control.ts`.

**A context word**, such as `@index`:

- its origin in `src/syntax/ast.ts`, the word in `src/syntax/parser.ts`, its text in `src/syntax/print.ts`;
- its type in `src/context/field-types.ts` and its value in `src/context/json-values.ts`;
- when it leads to a place in the row, as `@prev` does, the way there in `src/context/surroundings.ts`;
- a description in `src/docs/guide.ts`.

**A reason**, such as `division-by-zero`:

- its name and message in `src/base/reasons.ts`: with the problems when it is found in the formula, with the errors when
  it is found in a row;
- a `Failure` with it where it is found;
- a description with an example in `src/docs/reference.ts`.

/** A defect to plant: the text to find, once, in a file of `src`, and what to put there. */
export interface Mutant {
  readonly area: string;
  readonly file: string;
  readonly find: string;
  readonly put: string;
  /** Why no formula can tell the difference. */
  readonly equivalent?: string;
}

type Change = readonly [find: string, put: string, equivalent?: string];

const plant =
  (area: string) =>
  (file: string, ...changes: Change[]): Mutant[] =>
    changes.map(([find, put, equivalent]) => ({
      area,
      file: `src/${file}.ts`,
      find,
      put,
      equivalent,
    }));

const parsing = plant('parser: precedence, associativity, `^`');
const texts = plant('templates and escapes');
const names = plant('names and backticks');
const literals = plant('number literals');
const kinds = plant('kinds of operands');
const numbers = plant('whole and other numbers, range');
const nulls = plant('null in, null out');
const logic = plant('and, or, not');
const comparison = plant('comparison');
const branches = plant('if, coalesce, nullif');
const each = plant('each item');
const aggregates = plant('aggregates: null and empty');
const indexes = plant('index of a list');
const dictionaries = plant('dictionaries');
const around = plant('words around the formula');
const characters = plant('text functions');
const rounding = plant('round and format');
const limits = plant('limits');
const safety = plant('own properties, failures of the host');
const places = plant('offsets and messages');
const hints = plant('suggestions');
const facts = plant('what is known not to be null');
const reads = plant('dependencies');
const renaming = plant('rename');
const printing = plant('print');
const graph = plant('dependency graph');
const rows = plant('formulas of a row');
const beyond = plant('reads beyond the row');

export const mutants: readonly Mutant[] = [
  ...parsing(
    'syntax/tightness',
    ["['and', 2]", "['and', 1]"],
    ["['-', 5]", "['-', 6]"],
  ),
  ...parsing(
    'syntax/parser',
    [
      'const operand = this.chain(level + 1);\n      links',
      'const operand = this.chain(level);\n      links',
    ],
    ['level === COMPARISON && links.length > 0', 'false'],
    ["isNegated && base.type === 'Unary'", 'false'],
    ['const next = this.exponent();', 'const next = undefined;'],
    [
      'const operand = this.nested(() => this.not());',
      'const operand = this.nested(() => this.chain(LOOSEST));',
    ],
    [
      'throw ambiguous(start, raised(power, next), fromRight)',
      'throw ambiguous(start, fromRight, raised(power, next))',
    ],
  ),
  ...texts(
    'syntax/text-literal',
    ["case '}':\n      throw", "case '\\u0000':\n      throw"],
    ["if (scanner.next === '}') {", 'if (false) {'],
    ['...(text ? [text] : []),', '...[],'],
    ['const isSurrogate = code >= 0xd800', 'const isSurrogate = code > 0xd800'],
    ['code > 0x10ffff', 'code > 0x110000'],
    ["  t: '\\t',", "  t: ' ',"],
    ['scanner.matchExactly(quote ===', 'scanner.match(quote ==='],
    [
      'if (scanner.matchExactly(CLOSING_BRACE) === undefined)',
      'if (scanner.match(CLOSING_BRACE) === undefined)',
    ],
  ),
  ...names(
    'syntax/names',
    ["  'where',\n", ''],
    ['PLAIN_NAME.test(name) && !RESERVED.has(name)', 'PLAIN_NAME.test(name)'],
    ["replaceAll(/\\\\(.)/g, '$1')", "replace(/\\\\(.)/, '$1')"],
    ['replaceAll(/[`\\\\]/g', 'replace(/[`\\\\]/'],
    ['    requireUnreserved(word, at);\n', ''],
  ),
  ...literals(
    'syntax/parser',
    ['(?:0|[1-9]\\d*)', '\\d+'],
    ['? Number.isSafeInteger', '? Number.isFinite'],
    ["/^\\d+$/.test(digits) ? 'integer'", "/^\\d/.test(digits) ? 'integer'"],
    ['    this.scanner.requireGapAfterNumber();\n', ''],
  ),
  ...kinds(
    'language/operators',
    [
      "'numeric', (left, right) => left + right, ADDEND",
      "'numeric', (left, right) => left + right, SCALAR",
    ],
    ["not: strictForm('not a', [BOOLEAN]", "not: strictForm('not a', [SCALAR]"],
    ["'-': strictForm('-a', [NUMBER]", "'-': strictForm('-a', [SCALAR]"],
    ["form('a or b …', [BOOLEAN]", "form('a or b …', [SCALAR]"],
    ['[ORDERED, ORDERED]', '[SAME, SAME]'],
    ['\'"{a} {b} …"\',\n  [SCALAR]', '\'"{a} {b} …"\',\n  [NUMBER]'],
  ),
  ...kinds(
    'check/fit',
    ["kind === 'null' ||\n    kinds", 'kinds'],
    ['if (parameter.takesNull)', 'if (true)'],
    [
      "if (shared === 'null') {\n      return kind;",
      "if (shared === 'null') {\n      return shared;",
    ],
  ),
  ...numbers(
    'language/operators',
    ["arithmetic('/', 'number'", "arithmetic('/', 'numeric'"],
    ["arithmetic('^', 'number'", "arithmetic('^', 'numeric'"],
    [
      "arithmetic('%', 'numeric', remainder)",
      "arithmetic('%', 'numeric', (a, b) => a % b)",
    ],
  ),
  ...numbers(
    'check/fit',
    [
      "every(({ type }) => type.kind !== 'number')",
      "some(({ type }) => type.kind !== 'number')",
    ],
    ['  integer: exact,', '  integer: finite,'],
    ['  number: finite,\n', ''],
  ),
  ...nulls(
    'language/form',
    ['const value = values.includes(null)', 'const value = values[0] === null'],
    ['return value === null ? null : finish', 'return finish'],
  ),
  ...nulls('language/form', [
    'nullable: (args) => args.some(Boolean)',
    'nullable: (args) => args[0] === true',
  ]),
  ...logic(
    'language/control',
    ['hasNull ||= value === null;', ''],
    ['return hasNull ? null : !decisive;', 'return !decisive;'],
    [
      'if (value === decisive) {',
      'if (value === decisive || value === null) {',
    ],
    ['conjunction = decidedBy(false)', 'conjunction = decidedBy(true)'],
  ),
  ...comparison(
    'language/operators',
    ['difference < 0', 'difference <= 0'],
    ['difference >= 0', 'difference > 0'],
    ['!isEqual(budget, left, right)', 'isEqual(budget, left, right)'],
  ),
  ...comparison('values/characters', [
    'return isHalf ? unit + 0x10000 : unit;',
    'return unit;',
  ]),
  ...comparison('values/characters', [
    '? first.length - second.length',
    '? second.length - first.length',
  ]),
  ...branches(
    'language/control',
    [
      'return isChosen === null ? null : args[index + 1]',
      'return args[index + 1]',
    ],
    [
      '    if (value !== null) {\n      return value;',
      '    if (value) {\n      return value;',
    ],
  ),
  ...branches(
    'language/functions',
    [
      'index % 2 === 0 && index < count - 1 ? BOOLEAN',
      'index % 2 === 0 && index < count - 2 ? BOOLEAN',
      'a call has an odd number of arguments, so the one before the last is a value',
    ],
    ['count >= 3 && count % 2 === 1', 'count >= 3'],
    [
      'isEqual(budget, value, nothing) ? null : value',
      'isEqual(budget, value, nothing) ? value : null',
    ],
    ['nullable: (args) => args.every(Boolean)', 'nullable: () => false'],
  ),
  ...each(
    'check/fit',
    ['walk.text !== other.text', 'walk.depth !== other.depth'],
    ['if (walk && isAggregate && !parameter.isList)', 'if (false)'],
    [
      'return walk ?? other;',
      'return other ?? walk;',
      'both are the same list, or only one is there',
    ],
  ),
  ...each(
    'check/checker',
    ['common && !walk && !isSimple', 'false'],
    ['if (!isSingle(formula)) {', 'if (false) {'],
  ),
  ...each(
    'evaluation/walk',
    ['      if (value === null) {', '      if (value === undefined) {'],
    ['    evaluation.item = item;\n    evaluation.key', '    evaluation.key'],
    ['    evaluation.key = key;\n    return values;', '    return values;'],
  ),
  ...each('evaluation/evaluation', [
    'if (!this.known.has(evaluate)) {',
    'if (true) {',
  ]),
  ...aggregates(
    'language/functions',
    [
      'items.length === 0\n    ? null\n    : items.reduce((total, item) => total + item, 0) / items.length',
      'items.reduce((total, item) => total + item, 0) / items.length',
    ],
    ['first ?? null,', 'first ?? 0,'],
    ['[first = null]: unknown[]) => first', '[first = 0]: unknown[]) => first'],
    ['finish(total + item), 0)', 'finish(total + item), 1)'],
    [
      "'avg(list)', [NUMBERS], 'number', average, ALWAYS_NULLABLE",
      "'avg(list)', [NUMBERS], 'number', average",
    ],
    [
      'items.reduce((total, item) => finish(total + item), 0)',
      'finish(items.reduce((total, item) => total + item, 0))',
    ],
  ),
  ...aggregates(
    'language/control',
    ['      return isFound;\n', '      return false;\n'],
    ['evaluation.enter(place, 3);', 'evaluation.enter(place, 2);'],
  ),
  ...aggregates('language/parameters', [
    '    ...ORDERED.kinds,\n    ...CONTAINERS',
    '    ...SCALAR.kinds,\n    ...CONTAINERS',
  ]),
  ...indexes(
    'check/path-checker',
    ['written < 0;', 'written <= 0;'],
    [
      'const before = isFromEnd ? container.length : 0;',
      'const before = Number(key) < 0 ? container.length : 0;',
    ],
    ['const nullable = { ...type, nullable: true };', 'const nullable = type;'],
    ['if (key === null) {', 'if (key === undefined) {'],
    [
      'requireFit(isList ? INTEGER : TEXT, at)',
      'requireFit(isList ? NUMBER : TEXT, at)',
    ],
  ),
  ...indexes('syntax/parser', [
    'value < 0 && !FROM_END.test(written)',
    'false',
  ]),
  ...dictionaries(
    'evaluation/walk',
    ['return compareTexts(budget, one, other);', 'return 0;'],
    ['    evaluation.key = key;\n    return visit();', '    return visit();'],
  ),
  ...dictionaries('check/path-checker', [
    "const instead = kind === 'dictionary' ? [entry] : [each, step];",
    'const instead = [each, step];',
  ]),
  ...dictionaries('language/control', [
    '(evaluation) => evaluation.key',
    '(evaluation) => evaluation.item',
  ]),
  ...around(
    'context/surroundings',
    ['this.objects.at(-1 - origin.levels)', 'this.objects.at(-origin.levels)'],
    ['this.containers.at(-1 - outer)', 'this.containers.at(-1)'],
    ['at: at + origin.offset', 'at: at + 1'],
    ['this.field.slice(0, this.objects.at(-1) ?? 0)', '[]'],
  ),
  ...around(
    'context/json-values',
    ["if (origin.word === 'count') {", 'if (false) {'],
    ["origin.word === 'index' ? 'number' : 'string'", "'number'"],
    ["typeof at === 'number' && at >= 0", "typeof at === 'number'"],
  ),
  ...around(
    'context/field-types',
    [
      "return container === 'list' ? scalar('integer')",
      "return container ? scalar('integer')",
    ],
    [
      "return container === 'dictionary' ? scalar('text')",
      "return container ? scalar('text')",
    ],
  ),
  ...around('check/facts', ['offset === -1 && facts.has', 'facts.has']),
  ...around('check/path-checker', [
    'type.nullable || !isKnownToExist(origin, facts)',
    'type.nullable',
  ]),
  ...characters(
    'values/characters',
    [
      'const start = skipCharacters(budget, text, 0, position);',
      'const start = Math.max(position, 0);',
    ],
    [
      'countCharacters(budget, text) - count',
      'countCharacters(budget, text) - count - 1',
    ],
    [
      '    index += isPairAt(text, index) ? 2 : 1;\n    count++;',
      '    index += 1;\n    count++;',
    ],
  ),
  ...characters(
    'values/text',
    ["pattern === '' ? 0 : -1", '-1'],
    ['at === -1 ? null :', 'at === -1 ? -1 :'],
    ['countCharacters(budget, text.slice(0, at))', 'at'],
    [
      "  if (pattern === '' || pattern.length > text.length) {\n    return text;",
      '  if (pattern.length > text.length) {\n    return text;',
    ],
    ['start = at + pattern.length;', 'start = at + 1;'],
    ['length = fallbacks[length - 1] ?? 0;', 'length = 0;'],
    ['return text.trim();', 'return text.trimStart();'],
    ['return text.endsWith(part);', 'return text.includes(part);'],
    ['return text.startsWith(part);', 'return text.includes(part);'],
  ),
  ...rounding(
    'values/numbers',
    ["written.charAt(kept) >= '5'", "written.charAt(kept) > '5'"],
    ['return value < 0 ? -magnitude : magnitude;', 'return magnitude;'],
    ['const sign = rounded < 0', 'const sign = value < 0'],
    ['padStart(\n    digits + 1,', 'padStart(\n    digits,'],
    [
      'decimal.point + digits >= decimal',
      'decimal.point + digits > decimal',
      'nothing is cut then either',
    ],
    ["return written.padEnd(kept, '0');", 'return written;'],
    ['digits > MOST_DIGITS', 'digits >= MOST_DIGITS'],
    ['if (kept < 0) {', 'if (kept <= 0) {'],
    ['const fraction = digits > 0 ?', 'const fraction = digits >= 0 ?'],
    ['requireDigits(digits, 0);', 'requireDigits(digits, -MOST_DIGITS);'],
    ['const NUMBER = /^-?\\d+', 'const NUMBER = /^-?(?:0|[1-9]\\d*)'],
  ),
  ...rounding('language/parameters', [
    'range: [0, MOST_DIGITS]',
    'range: [-MOST_DIGITS, MOST_DIGITS]',
  ]),
  ...limits('base/budget', [
    'if (this.remaining < 0)',
    'if (this.remaining <= 0)',
  ]),
  ...limits(
    'base/limits',
    ['value < 1 ||', 'value < 0 ||'],
    ['const DEEPEST_NESTING = 200;', 'const DEEPEST_NESTING = 201;'],
  ),
  ...limits(
    'syntax/parser',
    [
      'source.length > limits.sourceLength',
      'source.length >= limits.sourceLength',
    ],
    [
      'this.depth > this.limits.nestingDepth',
      'this.depth >= this.limits.nestingDepth',
    ],
    [
      'this.nodes > this.limits.treeNodes',
      'this.nodes >= this.limits.treeNodes',
    ],
    [
      '        steps.push(this.bracketStep(openedAt));\n      } else {\n        return steps;\n      }\n      this.count();',
      '        steps.push(this.bracketStep(openedAt));\n      } else {\n        return steps;\n      }',
    ],
  ),
  ...limits(
    'values/text',
    [
      'units > limits.stringLength &&',
      'units >= limits.stringLength &&',
      'the exact count of characters decides then',
    ],
    [
      'sizeBy((part) => countCharacters(budget, part)) > limits.stringLength',
      'true',
    ],
    ['gaps * measure(separator)', '0'],
    ['  budget.spendOnCharacters(units);\n', ''],
    [
      '  budget.spendOnCharacters(LOOKS * text.length);\n  return finderOf',
      '  return finderOf',
    ],
  ),
  ...limits('evaluation/walk', [
    '  for (let index = 0; index < list.length; index++) {\n    evaluation.budget.spend(1);',
    '  for (let index = 0; index < list.length; index++) {',
  ]),
  ...limits(
    'evaluation/evaluation',
    ['      this.starts.set(text, start);\n', ''],
    [
      '    this.place = place;\n    this.budget.spend(steps);\n',
      '    this.place = place;\n',
    ],
  ),
  ...limits(
    'language/functions',
    ['  budget.spend(ROUNDING);\n', ''],
    ['  budget.spend(ROUNDING + SLOW_OPERATION);\n', ''],
  ),
  ...limits('check/path-checker', [
    'this.walk.depth > this.limits.nestingDepth',
    'false',
  ]),
  ...safety(
    'base/plain-data',
    [
      'return Object.hasOwn(list, index) ? list[index] : undefined;',
      'return list[index];',
    ],
    ["(name) => name !== '__proto__'", '() => true'],
  ),
  ...safety(
    'evaluation/conversion',
    ['value === 0 ? WITHOUT_SIGN : value', 'value'],
    ['{ cause: value.cause }', '{}'],
  ),
  ...safety('base/failure', [
    'return failures.has(value as object);',
    'return value instanceof Failure;',
  ]),
  ...places(
    'check/checker',
    ['{ start: node.start, end, at }', '{ start: node.start, end }'],
    [
      'const span = { start, end: start + name.length };',
      'const span = { start, end: start };',
    ],
    ['    failure.locate(node);\n', ''],
    ['      this.withdrawUnfit(source);\n', ''],
  ),
  ...places(
    'check/path-checker',
    [
      'return { start: this.path.start, end, at };',
      'return { start: this.path.start, end };',
    ],
    ['      evaluation.place = this.path;\n', ''],
    [
      "if (type.kind === 'unsupported') {\n      throw new Failure('unsupported-type', undefined, {\n",
      "if (false) {\n      throw new Failure('unsupported-type', undefined, {\n",
    ],
  ),
  ...places('base/failure', ['this.place ??= place;', 'this.place = place;']),
  ...places('formula/outcome', [
    'one.offset - other.offset',
    'other.offset - one.offset',
  ]),
  ...places(
    'context/surroundings',
    ['  failure.forgetPlace();\n', ''],
    ['if (!found.has(text)) {', 'if (find) {'],
  ),
  ...safety(
    'base/visible',
    ['text.length > longest', 'text.length >= longest'],
    [".replace(/[\\ud800-\\udbff]$/, '')", ''],
    [
      'return shorten(visible(text), LONGEST_MESSAGE - 1);',
      'return visible(text);',
    ],
    [
      'return shorten(visible(text), LONGEST_MESSAGE - 1);',
      'return shorten(text, LONGEST_MESSAGE - 1);',
    ],
    [' && visible(formula) === formula', ''],
  ),
  ...safety('base/frozen', ['      frozen(part);\n', '']),
  ...safety('base/plain-data', [
    '  spend(keys.length * SLOW_OPERATION);\n',
    '',
  ]),
  ...safety('base/limits', [
    'const given = { ...objectOf(limits) };',
    'const given = objectOf(limits);',
  ]),
  ...hints(
    'check/suggestions',
    ['const added = Math.max(firstText - 1, 0);', 'const added = 0;'],
    [
      "arg.type === 'Path' ? printNode(arg) : `(${printNode(arg)})`",
      'printNode(arg)',
    ],
    ['TWINS.get(meant) ?? meant', 'meant'],
    ['rewrite?.length === args.length', 'rewrite'],
  ),
  ...hints(
    'check/checker',
    ['!meant || (isRoot && !meant.walk && !isSingle(meant))', '!meant'],
    ['isRoot && meant.walk ? `; ${FOLD_HINT}` : undefined', 'undefined'],
  ),
  ...hints('check/fit', [
    "type.kind === 'number' && kinds.includes('integer')",
    'false',
  ]),
  ...facts(
    'check/facts',
    [
      "const isPresent = node.name === 'isnull' && !outcome;",
      "const isPresent = node.name === 'isnull';",
    ],
    [
      "withFacts(known, part, op === 'and')",
      "withFacts(known, part, op === 'or')",
    ],
    ['known = withFacts(known, condition, false);', ''],
    [
      "link?.op === (outcome ? 'and' : 'or')",
      "link?.op === 'and' || link?.op === 'or'",
    ],
    ['factsWhen(node.operand, !outcome)', 'factsWhen(node.operand, outcome)'],
  ),
  ...reads('syntax/ast', ['[node, ...inside]', '[...inside, node]']),
  ...reads(
    'context/reads',
    ['last.at === -1', 'false'],
    ['path: pathText(from)', 'path: pathText(placeOf(from))'],
    ["step.kind === 'entry' ? { kind: 'each' } : step", 'step'],
  ),
  ...renaming(
    'context/renaming',
    [
      'inside?.longestFor(route, at + 1) ?? this.move',
      'this.move ?? inside?.longestFor(route, at + 1)',
    ],
    ['last.move ??= move;', 'last.move = move;'],
    ['printNode(root) !== printNode(meant)', 'false'],
    ["throw limitFailure('moves', limits);", 'return;'],
    ['      this.known.set(path, now);\n', ''],
    ["step.kind === 'each' && written", 'false'],
    [
      "const preferred = origin.kind === 'parent' ? origin.levels : 0;",
      'const preferred = 0;',
    ],
    ['end <= shared && isNamed', 'isNamed'],
    ['if (index < 0 || !isAround) {', 'if (index < 0) {'],
    ['containers.length - 1 - containers.indexOf(index)', 'origin.outer'],
    ["origin.kind === 'row' && isWritten(route)", 'isWritten(route) && false'],
    ['  return !taken.written;', '  return true;'],
    [
      '[...start, ...written]',
      '[...start, ...written.map(({ step }) => ({ step, written: undefined }))]',
    ],
    [
      "return step.kind === 'entry' && text ?",
      "return step.kind === 'entry' && false ?",
    ],
  ),
  ...printing(
    'syntax/print',
    [
      'tightnessOf(node) < tightnessWanted',
      'tightnessOf(node) <= tightnessWanted',
    ],
    ['? own : own + 1', '? own : own'],
    ["kind === 'number' && /^\\d+$/.test(text)", 'false'],
    ['return isNegation && !isBase ? NEGATION : VALUE;', 'return NEGATION;'],
    ['isNegation && !isBase', 'isNegation'],
    ['step.at === null && FROM_END.test(text)', 'false'],
    ['}@${origin.word}`', '}@index`'],
  ),
  ...safety('syntax/splice', [
    "/\\w/.test(before) && /\\w/.test(after) ? ' ' : ''",
    "''",
  ]),
  ...printing('syntax/text-literal', [
    '/["\\\\{}]|[^ -\\uffff]/g',
    '/["\\\\]|[^ -\\uffff]/g',
  ]),
  ...graph(
    'document/order',
    ['        order.push(node);\n', '        order.unshift(node);\n'],
    ['trail.slice(trail.indexOf(next.value))', 'trail'],
    ['        path.delete(node);\n', ''],
    ['visited.has(start) ? [] : [enter(start)]', '[enter(start)]'],
  ),
  ...rows(
    'document/plan',
    ['Math.min(least, shared)', 'Math.max(least, shared)'],
    ['shift === undefined || !isOneWay', '!isOneWay'],
    ['shift === undefined || !isOneWay', 'shift === undefined'],
    ['isBackward: shift === 1', 'isBackward: shift === -1'],
    ['({ shared }) => shared > list', '({ shared }) => shared >= list'],
    ['({ shared }) => shared > list', '() => false'],
    ['.filter(({ to }) => members.has(to))', ''],
    ['return mutual.length === 0 ? group', 'return group.length === 1 ? group'],
    ['containers[list] ?? 0', 'containers[0] ?? 0'],
    ['met.set(member, Infinity)', 'met.set(member, own)'],
    ['met.set(member, Infinity)', 'met.delete(member)'],
    ['met.get(to) ?? earliestFrom(to)', 'earliestFrom(to)'],
    ['waiting.splice(position)', 'waiting.splice(0)'],
    [
      'return circle.length > 0 ? circle : circleAlong(reads)',
      'return circleAlong(reads)',
    ],
    ['return circle.length > 0 ? circle : circleAlong(reads)', 'return circle'],
    ['this.budget.spend(formulas.length + reads.length);', ''],
  ),
  ...rows(
    'document/compile',
    ['this.problems.length < MOST_PROBLEMS', 'true'],
    ['this.problems.slice(0, MOST_PROBLEMS)', 'this.problems'],
    ['if (this.problems.length > 0) {', 'if (this.problems.length > 1) {'],
    ['budget.spent * STEP_OF_CHECK', 'budget.spent'],
    ['if (this.placed.has(place)) {', 'if (false) {'],
    [
      'compileWithin(source, types, budget, kind)',
      'compileWithin(source, types, budget, undefined)',
    ],
    ['if (!kind) {', 'if (type === undefined) {'],
    ['        field: place,\n', '        field: declared.field,\n'],
    ['planner.circles.forEach((circle) => this.refuseCircle(circle));', ''],
    ['      this.budget.spend(1);\n', ''],
    ['this.budget.spendOnCharacters(place.length);', ''],
    ['circle.length > 1', 'true'],
    ['[...places, places[0]]', 'places'],
    ['LONGEST_WAY);', '1e9);'],
    ['{ span: { start, end } }', '{}'],
    ['given.length === limits.rowFormulas', 'false'],
    ['characters > limits.rowSourceLength', 'characters < 0'],
    ['lengthOf(entry[0]) + lengthOf(entry[1])', 'lengthOf(entry[1])'],
    ['.sort(([one], [other]) => (one < other ? -1 : 1))', ''],
    ["steps.some(({ kind }) => kind === 'entry')", 'false'],
    ['containers.length - 1 - origin.outer', 'containers.length - 1'],
    ['shift: origin.offset', 'shift: -1'],
    ['(index) => index < start', '() => true'],
    ['(index) => index < start', '() => false'],
    [
      'Object.freeze(planned.map(({ place }) => place))',
      'planned.map(({ place }) => place)',
    ],
  ),
  ...rows(
    'document/evaluate',
    ['      container[key] = null;\n', ''],
    [
      'return isFit ? (value as Container) : undefined;',
      'return value as Container;',
    ],
    ['this.copies.has(value)', 'false'],
    ['this.copies.has(value)', 'true'],
    [
      "kind === 'list' ? Array.isArray(value) : isPlainObject(value)",
      "typeof value === 'object' && value !== null",
    ],
    [
      'Object.hasOwn(container, key) ? container[key] : undefined',
      'container[key]',
    ],
    ['      this.budget.spend(value.length);\n', ''],
    ['    keysOf(value, (steps) => this.budget.spend(steps));\n', ''],
    ['SLOW_OPERATION + around.steps.length', 'SLOW_OPERATION'],
    ['SLOW_OPERATION + around.steps.length', 'around.steps.length'],
    ['spend(STEPS_OF_FAILURE)', 'spend(STEPS_OF_FAILURE * 0)'],
    ['spendOnCharacters(place.length + ', 'spendOnCharacters('],
    ['this.computed === limits.rowValues', 'false'],
    ['budget.spent + SLOW_OPERATION', 'SLOW_OPERATION'],
    ['budget.spent + SLOW_OPERATION', 'budget.spent'],
    [
      'const budget = this.budget.forFormula();',
      'const budget = new Budget(limits);',
    ],
    ['isPassedOn ? cause : { place, reason }', 'cause'],
    ['isPassedOn ? cause : { place, reason }', '{ place, reason }'],
    ['failedRead(isPassedOn ? cause : { place, reason })', 'null'],
    ['      slot.container[slot.key] = outcome.value;\n', ''],
    ['length - 1 - index : index', 'index : index'],
    ['length - 1 - index : index', 'length - 1 - index : length - 1 - index'],
    ['if (!isPlainObject(row)) {', 'if (false) {'],
  ),
  ...rows('document/compile', [
    '{ kind, nullable },\n',
    '{ kind, nullable: !nullable },\n',
  ]),
  ...beyond(
    'document/compile',
    ["origin.kind === 'referrers' && type?.outside === undefined", 'false'],
    ['if (type?.outside !== undefined) {', 'if (false) {'],
  ),
  ...beyond(
    'evaluation/evaluation',
    [
      'via !== undefined && !(value instanceof FailedRead)',
      'via !== undefined',
    ],
    [
      'via !== undefined && !(value instanceof FailedRead)',
      'via === undefined',
    ],
    [
      '    this.budget.spend(SLOW_OPERATION);\n    const given',
      '    void SLOW_OPERATION;\n    const given',
    ],
    ['if (given === undefined) {', 'if (false) {'],
    ["typeof steps === 'number' && steps >= 0", "typeof steps === 'number'"],
    ["typeof steps === 'number' && steps >= 0", '(steps as number) >= 0'],
    [
      "number of steps');\n    }\n    this.budget.spend(steps);",
      "number of steps');\n    }",
    ],
  ),
  ...beyond(
    'evaluation/walk',
    [
      'return evaluation.values.outside\n',
      'return evaluation.values.outside && false\n',
    ],
    ["if (failure.reason !== 'upstream') {", 'if (false) {'],
    ['      failure.locate(evaluation.place);\n', ''],
    ['first ??= failure;', 'first = failure;'],
    ['spend(STEPS_OF_FAILURE)', 'spend(STEPS_OF_FAILURE * 0)'],
    ['throw first ?? thrown;', 'throw thrown;'],
    ['  if (first) {\n    throw first;\n  }\n', ''],
  ),
  ...beyond(
    'check/path-checker',
    ["origin.kind === 'referrers' ? neverNull(convert) : convert", 'convert'],
    ['return via === undefined\n    ? read', 'return via === via\n    ? read'],
    ['if (type.outside !== undefined) {', 'if (false) {'],
    ['    this.taken++;\n', ''],
    [
      'asking(type.outside, (_, { item }) => item)',
      'asking(undefined, (_, { item }) => item)',
    ],
    ['asking(type.outside, read)', 'asking(undefined, read)'],
    ['const via = type.outside;', 'const via = undefined;'],
  ),
  ...beyond(
    'context/reads',
    [
      "origin.kind === 'referrers' ? beyond : [own, ...beyond]",
      '[own, ...beyond]',
    ],
    ["type.kind === 'list' ? after + 1 : after", 'after'],
    [
      'textAfter(place, stretch(0, crossings[0]))',
      'pathText(stretch(0, crossings[0]))',
    ],
    ['stretch(from, crossings[index + 1])', 'stretch(from, undefined)'],
    ['legs.map((leg) => Object.freeze(leg))', 'legs'],
  ),
  ...beyond('context/field-types', [
    "origin.kind === 'referrers'\n",
    'false\n',
  ]),
  ...beyond(
    'context/reads',
    ['steps.slice(0, exit?.after)', 'steps.slice()'],
    ['[...from, ...taken]', 'taken'],
  ),
  ...beyond(
    'document/evaluate',
    ["outcome.reason === 'upstream' && exits", 'exits'],
    ['(through?.length ?? 0)', '0'],
    [
      '{ through, ...(told !== undefined && { cause: told }) }',
      '{ through, cause: told }',
    ],
    ['pointer: steps.map(keyOf),', 'pointer: [place],'],
  ),
  ...beyond(
    'check/path-checker',
    [
      "if (type.kind === 'unsupported') {\n      throw new Failure('unsupported-type', undefined, { span });",
      "if (false) {\n      throw new Failure('unsupported-type', undefined, { span });",
    ],
    ['!SCALAR.kinds.includes(type.kind)', 'false'],
    ['steps[0]?.start ?? end', 'end'],
  ),
  ...beyond('context/reads', ['after === 0 && sort', 'false']),
  ...beyond(
    'context/renaming',
    ['from.origin.kind !== to.origin.kind || isSorted', 'isSorted'],
    [
      'from.origin.kind !== to.origin.kind || isSorted',
      'from.origin.kind !== to.origin.kind',
    ],
    ['originText(sorted) === originText(newList) &&', ''],
    ['deeper.length === 0;', 'true;'],
    ['{ ...newList, sort: field.step.name }', 'newList'],
  ),
  ...beyond(
    'syntax/names',
    ["  '@sys',\n", ''],
    ['?? scanner.match(RESERVED_WITH_AT)', ''],
    ['(?!\\w)/y;', '/y;'],
  ),
  ...beyond('syntax/parser', [
    'words.forEach((word) => requireUnreserved(word, start));',
    '',
  ]),
  ...beyond('syntax/print', [
    "sort === undefined ? ''",
    "sort !== undefined ? ''",
  ]),
  ...beyond('context/field-types', ['origin.sort)', 'undefined)']),
  ...limits(
    'base/budget',
    ['Math.min(this.limits.work, this.remaining)', 'this.limits.work'],
    [
      'limitFailure(this.name, this.limits)',
      "limitFailure('work', this.limits)",
    ],
  ),
  ...limits('base/limits', [
    "name.startsWith('row') ? 'row' : 'formula'",
    "'formula'",
  ]),
];

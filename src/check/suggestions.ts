import { partsOf, type Call, type Chain, type Node } from '../syntax/ast';
import { printNode, templateText } from '../syntax/print';
import { TEMPLATE } from '../syntax/scanner';
import { functionTable } from '../language/functions';
import { isNullLiteral, type Checked } from './fit';

/** What to write for the arguments, so many of them as it has parameters. */
type Rewrite = (...args: string[]) => string;

const asTemplate: Rewrite = () => TEMPLATE;
const asLastItem: Rewrite = (a) => `${a}[-1]`;

/** Functions of other languages that have another name here. */
const NAMES: ReadonlyMap<string, string> = new Map([
  ['log', 'ln'],
  ['tonumber', 'number'],
  ['len', 'length'],
  ['average', 'avg'],
  ['ifnull', 'coalesce'],
]);

/** Functions of other languages that are written in another way here. */
const REWRITES: ReadonlyMap<string, Rewrite> = new Map<string, Rewrite>([
  ['pow', (a, b) => `${a} ^ ${b}`],
  ['tostring', asTemplate],
  ['text', asTemplate],
  ['concat', asTemplate],
  ['last', asLastItem],
  ['left', (a, b) => `substring(${a}, 0, ${b})`],
  ['sign', (a) => `if(${a} > 0, 1, ${a} < 0, -1, 0)`],
]);

const EACH_ITEM = 'an expression with `[*]` for each item, with `if` to choose';

/** What no single form replaces. */
const WORDS: ReadonlyMap<string, string> = new Map([
  ['map', EACH_ITEM],
  ['filter', EACH_ITEM],
  ['sort', 'nothing: `min`, `max` and `first` take one item of a list'],
]);

/** What tells of the items of a list what a function of a text tells of its characters. */
const TWINS: ReadonlyMap<string, string> = new Map([
  ['length', 'count'],
  ['contains', 'includes'],
]);

const NULL_TESTS: ReadonlyMap<string, Rewrite> = new Map<string, Rewrite>([
  ['==', (a) => `isnull(${a})`],
  ['!=', (a) => `not isnull(${a})`],
]);

const countWhere: Rewrite = (a) => `sum(if(${a}, 1, 0))`;

/** What to know about a function there is not. */
export function hintForUnknown(name: string): string {
  const lowerCase = name.toLowerCase();
  const form = NAMES.get(lowerCase) ?? REWRITES.get(lowerCase)?.('a', 'b');
  const words = WORDS.get(lowerCase) ?? (form && `\`${form}\``);
  if (words) {
    return `here it is ${words}`;
  }
  const near = nearestTo(lowerCase);
  if (near) {
    return `did you mean \`${near}\`?`;
  }
  const all = [...functionTable.keys()].map((each) => `\`${each}\``);
  return `there are ${all.join(', ')}`;
}

function nearestTo(name: string): string | undefined {
  return functionTable.has(name)
    ? name
    : [...functionTable.keys()].find((each) => isMisspelled(name, each));
}

/** Whether one letter is missing, extra or wrong. */
function isMisspelled(name: string, wanted: string): boolean {
  const [shorter = '', longer = ''] =
    name.length < wanted.length ? [name, wanted] : [wanted, name];
  const isSameLength = shorter.length === longer.length;
  return [...longer].some((_, at) => {
    const isStartSame = shorter.slice(0, at) === longer.slice(0, at);
    const rest = shorter.slice(isSameLength ? at + 1 : at);
    return isStartSame && rest === longer.slice(at + 1);
  });
}

/** What a wrong operation may have been meant to be; nobody has checked it yet. */
export function insteadOf(
  node: Node,
  operands: readonly Checked[],
): string | undefined {
  if (node.type === 'Chain') {
    return nullTestOf(node) ?? templateOf(node, operands);
  }
  return node.type === 'Call' ? callInsteadOf(node, operands) : undefined;
}

function nullTestOf(node: Chain): string | undefined {
  const tested = partsOf(node).filter((part) => !isNullLiteral(part));
  return filled(NULL_TESTS.get(node.rest[0]?.op ?? ''), tested);
}

/** Everything before the first text is one number, everything after it is joined. */
function templateOf(
  node: Chain,
  operands: readonly Checked[],
): string | undefined {
  const firstText = operands.findIndex(({ type }) => type.kind === 'text');
  const added = Math.max(firstText - 1, 0);
  const isJoined = node.rest.slice(added).every(({ op }) => op === '+');
  if (firstText < 0 || !isJoined) {
    return undefined;
  }
  const number = added
    ? { ...node, rest: node.rest.slice(0, added) }
    : node.first;
  const texts = partsOf(node).slice(firstText);
  return joined(firstText > 0 ? [number, ...texts] : texts);
}

function joined(values: readonly Node[]): string {
  const parts = values.flatMap((value) => {
    const text = value.type === 'Literal' && value.value;
    return value.type === 'Template'
      ? value.parts
      : [typeof text === 'string' ? text : value];
  });
  return templateText(parts);
}

/** Another function may be meant only by a name of the tables, never by a similar spelling. */
function callInsteadOf(
  call: Call,
  [first]: readonly Checked[],
): string | undefined {
  const { name, args } = call;
  const isKnown = functionTable.has(name);
  const lowerCase = name.toLowerCase();
  const rewrite = isKnown ? undefined : REWRITES.get(lowerCase);
  if (rewrite) {
    return rewritten(rewrite, call, first);
  }
  const meant = isKnown ? name : (NAMES.get(lowerCase) ?? lowerCase);
  if (!functionTable.has(meant)) {
    return undefined;
  }
  if (first?.type.item && !first.walk) {
    return overItems(TWINS.get(meant) ?? meant, args);
  }
  if (meant === 'count' && first?.type.kind === 'boolean') {
    return filled(countWhere, args);
  }
  return isKnown ? undefined : callOf(meant, args.map(printNode));
}

function rewritten(
  rewrite: Rewrite,
  { name, args }: Call,
  first: Checked | undefined,
): string | undefined {
  if (rewrite === asTemplate) {
    const isFormat = name.toLowerCase() !== 'concat' && args.length > 1;
    return isFormat ? undefined : joined(args);
  }
  const isOfEachItem = rewrite === asLastItem && first?.walk;
  return isOfEachItem ? undefined : filled(rewrite, args);
}

/** `count(tags[*])` for `count(tags)`; only an aggregate takes items. */
function overItems(name: string, args: readonly Node[]): string | undefined {
  const [list = '', ...others] = args.map(printNode);
  const forms = functionTable.get(name) ?? [];
  const isAggregate = forms.some((form) => form.parameterAt(0, 1).isList);
  return isAggregate ? callOf(name, [`${list}[*]`, ...others]) : undefined;
}

function callOf(name: string, args: readonly string[]): string {
  return `${name}(${args.join(', ')})`;
}

function filled(
  rewrite: Rewrite | undefined,
  args: readonly Node[],
): string | undefined {
  return rewrite?.length === args.length
    ? rewrite(...args.map(inRewrite))
    : undefined;
}

function inRewrite(arg: Node): string {
  return arg.type === 'Path' ? printNode(arg) : `(${printNode(arg)})`;
}

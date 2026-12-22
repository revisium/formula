import { partsOf, type Call, type Chain, type Node } from '../syntax/ast';
import { printNode, templateText } from '../syntax/print';
import { functionTable } from '../language/functions';
import { isNullLiteral, type Checked } from '../language/operation';

const TEMPLATE = '"{a}{b}"';
const LAST_ITEM = 'a[-1]';

/** Functions of other languages: another name, or a form of the arguments `a` and `b`. */
const FORMS: ReadonlyMap<string, string> = new Map([
  ['pow', 'a ^ b'],
  ['log', 'ln'],
  ['tostring', TEMPLATE],
  ['text', TEMPLATE],
  ['concat', TEMPLATE],
  ['tonumber', 'number'],
  ['last', LAST_ITEM],
  ['left', 'substring(a, 0, b)'],
  ['sign', 'if(a > 0, 1, a < 0, -1, 0)'],
  ['len', 'length'],
  ['average', 'avg'],
  ['ifnull', 'coalesce'],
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

const NULL_TESTS: ReadonlyMap<string, string> = new Map([
  ['==', 'isnull(a)'],
  ['!=', 'not isnull(a)'],
]);

/** What to know about a function there is not. */
export function hintForUnknown(name: string): string {
  const form = FORMS.get(name.toLowerCase());
  const words = WORDS.get(name.toLowerCase()) ?? (form && `\`${form}\``);
  if (words) {
    return `here it is ${words}`;
  }
  const near = nearestTo(name.toLowerCase());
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
  const form = NULL_TESTS.get(node.rest[0]?.op ?? '');
  return form && tested.length === 1 ? filled(form, tested) : undefined;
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

/** Another function may be meant only by a name of `FORMS`, never by a similar spelling. */
function callInsteadOf(
  { name, args }: Call,
  [first]: readonly Checked[],
): string | undefined {
  const isKnown = functionTable.has(name);
  const lowerCase = name.toLowerCase();
  const form = isKnown ? name : (FORMS.get(lowerCase) ?? lowerCase);
  if (form === TEMPLATE) {
    const isFormat = lowerCase !== 'concat' && args.length > 1;
    return isFormat ? undefined : joined(args);
  }
  if (!functionTable.has(form)) {
    const isOfEachItem = form === LAST_ITEM && first?.walk;
    return FORMS.has(lowerCase) && !isOfEachItem
      ? filled(form, args)
      : undefined;
  }
  if (first?.type.item && !first.walk) {
    return overItems(TWINS.get(form) ?? form, args);
  }
  if (form === 'count' && first?.type.kind === 'boolean') {
    return filled('sum(if(a, 1, 0))', args);
  }
  return isKnown ? undefined : callOf(form, args.map(printNode));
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

function filled(form: string, args: readonly Node[]): string | undefined {
  const names = ['a', 'b'].filter((name) => RegExp(`\\b${name}\\b`).test(form));
  if (names.length !== args.length) {
    return undefined;
  }
  return form.replaceAll(/\b[ab]\b/g, (name) => {
    const arg = args[names.indexOf(name)] as Node;
    return arg.type === 'Path' ? printNode(arg) : `(${printNode(arg)})`;
  });
}

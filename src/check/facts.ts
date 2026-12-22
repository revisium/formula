import { partsOf, type Node } from '../syntax/ast';
import { printNode } from '../syntax/print';
import type { Facts } from '../values/types';

const IS_FIRST = /^(?:@outer\.)*@index == 0$/;

/** What holds for each argument because of the arguments computed before it. */
export function factsAlong(node: Node, facts: Facts): Facts[] {
  if (node.type === 'Call' && node.name === 'if') {
    return factsOfBranches(node.args, facts);
  }
  const op = node.type === 'Chain' && node.rest[0]?.op;
  if (op !== 'and' && op !== 'or') {
    return [];
  }
  let known = facts;
  return partsOf(node).map((part) => {
    const own = known;
    known = withFacts(known, part, op === 'and');
    return own;
  });
}

/** A value knows its condition is true, everything after it that the condition is false. */
function factsOfBranches(args: readonly Node[], facts: Facts): Facts[] {
  let known = facts;
  return args.map((_, index) => {
    const condition = args[index - 1];
    if (index % 2 === 0 || !condition) {
      return known;
    }
    const own = withFacts(known, condition, true);
    known = withFacts(known, condition, false);
    return own;
  });
}

function withFacts(facts: Facts, condition: Node, outcome: boolean): Facts {
  const found = factsWhen(condition, outcome);
  return found.length === 0 ? facts : new Set([...facts, ...found]);
}

/** What must be true for a condition to have that outcome, or to be null. */
function factsWhen(node: Node, outcome: boolean): string[] {
  if (node.type === 'Unary') {
    return node.op === 'not' ? factsWhen(node.operand, !outcome) : [];
  }
  if (node.type === 'Call') {
    const [tested] = node.args;
    const isPresent = node.name === 'isnull' && !outcome;
    return isPresent && tested?.type === 'Path' ? [printNode(tested)] : [];
  }
  if (node.type !== 'Chain') {
    return [];
  }
  const [link] = node.rest;
  if (link?.op === (outcome ? 'and' : 'or')) {
    return partsOf(node).flatMap((operand) => factsWhen(operand, outcome));
  }
  const isNotFirst =
    !outcome && link?.op === '==' && IS_FIRST.test(printNode(node));
  return isNotFirst ? [printNode(node).replace('==', '!=')] : [];
}

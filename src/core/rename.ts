import type { ASTNode } from '../syntax';
import { isPlainObject } from './data';
import { Failure, failureOf } from './failure';
import type { ParseOutcome } from './formula';
import { parseTree, type FormulaTree } from './formula-tree';
import { limitsOf, type LimitOptions } from './limits';
import { parsePath, placeOfSteps } from './path';
import { print, printNode } from './print';
import { readsOf, type WrittenRead } from './reads';
import { refusalOf, refusalOfAll, requireTree, sourceOf } from './refusal';
import {
  moveRoute,
  routeOfField,
  routeOfRead,
  type PlaceMove,
  type Route,
} from './route';
import { childrenFirst, withChildren } from './tree-walk';
import { writeRoute } from './write-route';

/** A place of the schema, such as `items[*].price`, and the place it is at now. */
export interface FieldMove {
  readonly from: string;
  readonly to: string;
}

export interface SchemaChange {
  /** The field the formula belongs to, where it was before the change. */
  readonly field: string;
  /** All at once: every `from` is a place before the change, every `to` one after it. */
  readonly moves: readonly FieldMove[];
}

/**
 * The formula that reads the same values after places of the schema were renamed or moved. What
 * lies inside of a moved place moves with it. The tree itself is given back when nothing changes.
 */
export function rename(
  tree: FormulaTree,
  change: SchemaChange,
  options?: LimitOptions,
): ParseOutcome {
  try {
    requireTree(tree);
    const limits = limitsOf(options);
    const mover = new ReadMover(tree, change);
    const source = printNode(mover.move());
    if (mover.failures.length > 0) {
      return refusalOfAll(mover.failures, tree.source);
    }
    const isSame = source === print(tree);
    return { ok: true, tree: isSame ? tree : parseTree(source, limits) };
  } catch (thrown) {
    return refusalOf(thrown, sourceOf(tree));
  }
}

class ReadMover {
  readonly failures: Failure[] = [];
  private readonly moves: readonly PlaceMove[];
  private readonly before: Route;
  private readonly after: Route;
  private readonly moved = new Map<ASTNode, ASTNode>();

  constructor(
    private readonly tree: FormulaTree,
    change: SchemaChange,
  ) {
    const { field, moves } = requireChange(change);
    const route = routeOfField(placeAt(field));
    this.moves = moves.map(parseMove);
    this.before = containerOf(route);
    this.after = containerOf(moveRoute(route, this.moves));
  }

  move(): ASTNode {
    const { root } = this.tree;
    const reads = new Map(readsOf(root).map((read) => [read.node, read]));
    for (const node of childrenFirst(root)) {
      const read = reads.get(node);
      const moved = read
        ? this.attempt(read)
        : withoutNewCall(
            node,
            withChildren(node, (child) => this.movedOf(child)),
          );
      this.moved.set(node, moved);
    }
    return this.movedOf(root);
  }

  private movedOf(node: ASTNode): ASTNode {
    return this.moved.get(node) as ASTNode;
  }

  private attempt(read: WrittenRead): ASTNode {
    try {
      return this.moveRead(read);
    } catch (thrown) {
      const failure = failureOf(thrown);
      failure.locate(this.tree.spanOf(read.node));
      this.failures.push(failure);
      return read.node;
    }
  }

  private moveRead(read: WrittenRead): ASTNode {
    const movedOf = (node: ASTNode) => this.movedOf(node);
    const route = routeOfRead(read, this.before);
    return route
      ? writeRoute(moveRoute(route, this.moves), this.after, {
          place: read.place,
          movedOf,
        })
      : withChildren(read.node, movedOf);
  }
}

/** `["a"](1)` calls no function, and must not begin to: `sum(1)` would. */
function withoutNewCall(before: ASTNode, after: ASTNode): ASTNode {
  const wasCall =
    before.type !== 'CallExpression' || before.callee.type === 'Identifier';
  if (
    wasCall ||
    after.type !== 'CallExpression' ||
    after.callee.type !== 'Identifier'
  ) {
    return after;
  }
  const { name } = after.callee;
  return { ...after, callee: { type: 'BracketedIdentifier', name } };
}

function containerOf(field: Route): Route {
  if (field.at(-1)?.step.kind !== 'field') {
    throw new Failure('invalid-input', 'A formula must belong to a field');
  }
  return field.slice(0, -1);
}

function requireChange(change: unknown): SchemaChange {
  if (!isPlainObject(change) || !Array.isArray(change['moves'])) {
    throw new Failure(
      'invalid-input',
      'The change must look like `{ field, moves: [{ from, to }] }`',
    );
  }
  return change as unknown as SchemaChange;
}

function parseMove(move: unknown): PlaceMove {
  const { from, to } = isPlainObject(move) ? move : {};
  return { from: placeAt(from), to: placeAt(to) };
}

function placeAt(path: unknown) {
  const steps = placeOfSteps(parsePath(path));
  if (steps.length === 0) {
    throw new Failure('invalid-input', 'The root is not a field');
  }
  return steps;
}

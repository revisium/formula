import type { ASTNode } from '../syntax';
import { Failure } from './failure';
import type { ContextTokenName, Place } from './types';

const CONTEXT_TOKEN = /^([#@])((?:parent\.)*)(root\.)?([a-z]+)$/;

const TOKENS: Readonly<Record<string, readonly string[]>> = {
  '#': ['index', 'length', 'first', 'last'],
  '@': ['prev', 'next'],
};

/** Where a node starts to read, or `undefined` when nothing can be there. */
export function placeOf(node: ASTNode): Place | undefined {
  switch (node.type) {
    case 'Identifier':
    case 'BracketedIdentifier':
      return { origin: 'current', name: node.name };
    case 'RootPath':
      return { origin: 'root', name: node.path.slice('/'.length) };
    case 'RelativePath': {
      const nameStart = node.path.lastIndexOf('/') + 1;
      const levels = nameStart / '../'.length;
      return { origin: 'parent', levels, name: node.path.slice(nameStart) };
    }
    case 'ContextToken':
      return contextPlaceOf(node.name);
    default:
      return undefined;
  }
}

/** Text that two places share only when they are the same place. */
export function keyOf(place: Place): string {
  switch (place.origin) {
    case 'context':
      return `${place.token} ${place.level}`;
    case 'parent':
      return `parent ${place.levels} ${place.name}`;
    default:
      return `${place.origin} ${place.name}`;
  }
}

function contextPlaceOf(text: string): Place | undefined {
  const [, sigil = '', parents = '', root, token = ''] =
    CONTEXT_TOKEN.exec(text) ?? [];
  const isKnown = TOKENS[sigil]?.includes(token) ?? false;
  if (!isKnown || (root && parents)) {
    return undefined;
  }
  return {
    origin: 'context',
    token: token as ContextTokenName,
    level: root ? 'root' : parents.length / 'parent.'.length,
  };
}

/** One step down from a container: a value in the data, or a type in its description. */
export interface Descent<Container> {
  readonly field: (container: Container, name: string) => Container | undefined;
  /** `*` stands for any item. */
  readonly item: (
    container: Container,
    index: number | '*',
  ) => Container | undefined;
}

/** What encloses the current object: `items[0].size` has two levels below the root. */
export interface Surroundings<Container> {
  /** From the root to the current object, `undefined` for a level that is missing. */
  readonly levels: readonly (Container | undefined)[];
  /** The array items on the way, from the outermost. */
  readonly items: readonly (Container | undefined)[];
}

const LEVEL = /^([^[\]]+)((?:\[(?:\d+|\*)\])*)$/;

export function surroundingsOf<Container>(
  root: Container,
  currentPath: string | undefined,
  { field, item }: Descent<Container>,
): Surroundings<Container> {
  const levels: (Container | undefined)[] = [root];
  const items: (Container | undefined)[] = [];
  let container: Container | undefined = root;

  for (const level of currentPath ? currentPath.split('.') : []) {
    const [, name, indexes = ''] = LEVEL.exec(level) ?? [];
    if (name === undefined) {
      throw new Failure(
        'invalid-input',
        'The current path must look like `orders[0].items[1]`',
      );
    }
    container = descend(container, (parent) => field(parent, name));
    for (const [index] of indexes.matchAll(/\d+|\*/g)) {
      const position = index === '*' ? index : Number(index);
      container = descend(container, (list) => item(list, position));
      items.push(container);
    }
    levels.push(container);
  }
  return { levels, items };
}

export function readFrom<Container, Value>(
  { levels }: Surroundings<Container>,
  place: Exclude<Place, { origin: 'context' }>,
  field: (container: Container, name: string) => Value | undefined,
): Value | undefined {
  const container = levels[levelOf(place, levels.length - 1)];
  return descend(container, (parent) => field(parent, place.name));
}

function descend<Container, Value>(
  container: Container | undefined,
  step: (container: Container) => Value | undefined,
): Value | undefined {
  return container === undefined ? undefined : step(container);
}

function levelOf(
  place: Exclude<Place, { origin: 'context' }>,
  current: number,
): number {
  switch (place.origin) {
    case 'root':
      return 0;
    case 'current':
      return current;
    case 'parent':
      return current - place.levels;
  }
}

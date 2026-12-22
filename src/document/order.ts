import { messageText } from '../base/visible';

export interface DependencyGraph {
  nodes: Set<string>;
  edges: Map<string, Set<string>>;
  /** What is wrong with the dependencies given: there is nothing in the graph then. */
  error?: string;
}

export interface CircularDependencyResult {
  hasCircular: boolean;
  cycle: string[] | null;
  /** Why nothing is known of a cycle. */
  error?: string;
}

export interface TopologicalOrderResult {
  success: boolean;
  order: string[];
  error?: string;
}

/** `{ total: ['price', 'tax'] }` tells what each node depends on. */
export function buildDependencyGraph(
  dependencies: Readonly<Record<string, readonly string[]>>,
): DependencyGraph {
  try {
    return graphOf(dependencies);
  } catch {
    const error = 'The dependencies must look like `{ total: ["price"] }`';
    return { nodes: new Set(), edges: new Map(), error };
  }
}

function graphOf(
  dependencies: Readonly<Record<string, readonly string[]>>,
): DependencyGraph {
  if (typeof dependencies !== 'object') {
    throw new TypeError('Not an object');
  }
  const nodes = new Set<string>();
  const edges = new Map<string, Set<string>>();

  for (const [node, deps] of Object.entries(dependencies)) {
    nodes.add(node);
    edges.set(node, new Set(deps));

    for (const dep of deps) {
      nodes.add(dep);
    }
  }

  return { nodes, edges };
}

/** Finds a cycle, such as `['a', 'b', 'a']`. */
export function detectCircularDependencies(
  graph: DependencyGraph,
): CircularDependencyResult {
  const { cycle, error } = follow(graph);
  return { hasCircular: cycle !== null, cycle, ...(error && { error }) };
}

/** Puts every node after all the nodes it depends on. */
export function getTopologicalOrder(
  graph: DependencyGraph,
): TopologicalOrderResult {
  const { order, cycle, error } = follow(graph);
  if (cycle) {
    const message = `Circular dependency detected: ${cycle.join(' -> ')}`;
    return { success: false, order: [], error: messageText(message) };
  }
  return error ? { success: false, order, error } : { success: true, order };
}

interface Followed {
  readonly order: string[];
  readonly cycle: string[] | null;
  readonly error: string | undefined;
}

function follow(graph: DependencyGraph): Followed {
  try {
    return followInDepth(graph);
  } catch {
    const error = 'The graph must come from `buildDependencyGraph`';
    return { order: [], cycle: null, error };
  }
}

/** Goes over a path of its own, so that a long chain needs no deep call stack. */
function followInDepth({ nodes, edges, error }: DependencyGraph): Followed {
  const order: string[] = [];
  const visited = new Set<string>();
  const path = new Map<string, Iterator<string>>();
  const enter = (node: string) => {
    visited.add(node);
    path.set(node, (edges.get(node) ?? new Set<string>()).values());
    return node;
  };

  for (const start of nodes) {
    const trail = visited.has(start) ? [] : [enter(start)];
    for (let node = trail.at(-1); node !== undefined; node = trail.at(-1)) {
      const next = path.get(node)?.next();
      if (!next || next.done) {
        path.delete(node);
        order.push(node);
        trail.pop();
      } else if (path.has(next.value)) {
        const cycle = [...trail.slice(trail.indexOf(next.value)), next.value];
        return { order, cycle, error };
      } else if (!visited.has(next.value)) {
        trail.push(enter(next.value));
      }
    }
  }
  return { order, cycle: null, error };
}

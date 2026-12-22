export interface DependencyGraph {
  nodes: Set<string>;
  edges: Map<string, Set<string>>;
}

export interface CircularDependencyResult {
  hasCircular: boolean;
  cycle: string[] | null;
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
  const { cycle } = follow(graph);
  return { hasCircular: cycle !== null, cycle };
}

/** Puts every node after all the nodes it depends on. */
export function getTopologicalOrder(
  graph: DependencyGraph,
): TopologicalOrderResult {
  const { order, cycle } = follow(graph);
  return cycle
    ? {
        success: false,
        order: [],
        error: `Circular dependency detected: ${cycle.join(' -> ')}`,
      }
    : { success: true, order };
}

/** Goes depth first over a path of its own, so that a long chain needs no deep call stack. */
function follow({ nodes, edges }: DependencyGraph) {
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
        return { order, cycle };
      } else if (!visited.has(next.value)) {
        trail.push(enter(next.value));
      }
    }
  }
  return { order, cycle: null };
}

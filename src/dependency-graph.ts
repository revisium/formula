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

/**
 * Build a dependency graph from a dependencies map
 *
 * @param dependencies - Map of node names to their dependencies
 * @returns Dependency graph with nodes and edges
 *
 * @example
 * const graph = buildDependencyGraph({
 *   tax: ['price'],
 *   total: ['price', 'tax']
 * });
 * // graph.edges.get('tax') = Set(['price'])
 * // graph.edges.get('total') = Set(['price', 'tax'])
 */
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

/**
 * Detect first circular dependency in a dependency graph
 *
 * @param graph - Dependency graph
 * @returns Result with detected cycle (null if no cycle)
 *
 * @example
 * detectCircularDependencies(graph)
 * // { hasCircular: true, cycle: ['a', 'b', 'c', 'a'] }
 */
export function detectCircularDependencies(
  graph: DependencyGraph,
): CircularDependencyResult {
  const visited = new Set<string>();
  for (const node of graph.nodes) {
    const cycle = visited.has(node) ? null : cycleFrom(node, graph, visited);
    if (cycle) {
      return { hasCircular: true, cycle };
    }
  }
  return { hasCircular: false, cycle: null };
}

/** Goes depth first over a path of its own, so that a long chain needs no deep call stack. */
function cycleFrom(
  start: string,
  { edges }: DependencyGraph,
  visited: Set<string>,
): string[] | null {
  const path = new Map<string, Iterator<string>>();
  const nodes: string[] = [];
  const enter = (node: string) => {
    visited.add(node);
    nodes.push(node);
    path.set(node, (edges.get(node) ?? new Set<string>()).values());
  };
  enter(start);

  for (let node = nodes.at(-1); node !== undefined; node = nodes.at(-1)) {
    const next = path.get(node)?.next();
    if (!next || next.done) {
      path.delete(node);
      nodes.pop();
    } else if (path.has(next.value)) {
      return [...nodes.slice(nodes.indexOf(next.value)), next.value];
    } else if (!visited.has(next.value)) {
      enter(next.value);
    }
  }
  return null;
}

/**
 * Get topological order for formula evaluation
 *
 * @param graph - Dependency graph
 * @returns Ordered list of field names for evaluation
 *
 * @example
 * getTopologicalOrder(graph)
 * // { success: true, order: ['price', 'tax', 'total'] }
 */
export function getTopologicalOrder(
  graph: DependencyGraph,
): TopologicalOrderResult {
  const circularCheck = detectCircularDependencies(graph);
  if (circularCheck.hasCircular && circularCheck.cycle) {
    return {
      success: false,
      order: [],
      error: `Circular dependency detected: ${circularCheck.cycle.join(' -> ')}`,
    };
  }

  const inDegree = initializeInDegree(graph);
  const queue = findZeroInDegreeNodes(inDegree);
  const order = processQueue(queue, graph, inDegree);

  order.reverse();
  return { success: true, order };
}

function initializeInDegree(graph: DependencyGraph): Map<string, number> {
  const inDegree = new Map<string, number>();

  for (const node of graph.nodes) {
    inDegree.set(node, 0);
  }

  for (const deps of graph.edges.values()) {
    for (const dep of deps) {
      inDegree.set(dep, (inDegree.get(dep) ?? 0) + 1);
    }
  }

  return inDegree;
}

function findZeroInDegreeNodes(inDegree: Map<string, number>): string[] {
  const result: string[] = [];
  for (const [node, degree] of inDegree) {
    if (degree === 0) {
      result.push(node);
    }
  }
  return result;
}

function processQueue(
  queue: string[],
  graph: DependencyGraph,
  inDegree: Map<string, number>,
): string[] {
  const order: string[] = [];
  let head = 0;

  while (head < queue.length) {
    const node = queue[head]!;
    head++;
    order.push(node);

    const deps = graph.edges.get(node);
    if (deps) {
      for (const dep of deps) {
        const newDegree = (inDegree.get(dep) ?? 0) - 1;
        inDegree.set(dep, newDegree);
        if (newDegree === 0) {
          queue.push(dep);
        }
      }
    }
  }

  return order;
}

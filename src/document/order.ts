export type OrderOutcome =
  | { readonly ok: true; readonly order: readonly string[] }
  /** The way back to the node it starts from, such as `['a', 'b', 'a']`. */
  | { readonly ok: false; readonly cycle: readonly string[] };

/**
 * Puts every node after all it depends on, the nodes that are only depended on too. It goes over a
 * path of its own, so that a long chain needs no deep call stack.
 */
export function orderOf(
  dependencies: ReadonlyMap<string, Iterable<string>>,
): OrderOutcome {
  const order: string[] = [];
  const visited = new Set<string>();
  const path = new Map<string, Iterator<string>>();
  const enter = (node: string) => {
    visited.add(node);
    path.set(node, (dependencies.get(node) ?? [])[Symbol.iterator]());
    return node;
  };

  for (const start of dependencies.keys()) {
    const trail = visited.has(start) ? [] : [enter(start)];
    for (let node = trail.at(-1); node !== undefined; node = trail.at(-1)) {
      const next = path.get(node)?.next();
      if (!next || next.done) {
        path.delete(node);
        order.push(node);
        trail.pop();
      } else if (path.has(next.value)) {
        const cycle = [...trail.slice(trail.indexOf(next.value)), next.value];
        return { ok: false, cycle };
      } else if (!visited.has(next.value)) {
        trail.push(enter(next.value));
      }
    }
  }
  return { ok: true, order };
}

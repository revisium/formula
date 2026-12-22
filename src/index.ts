export * from './core';
export {
  buildDependencyGraph,
  detectCircularDependencies,
  getTopologicalOrder,
  type CircularDependencyResult,
  type DependencyGraph,
  type TopologicalOrderResult,
} from './dependency-graph';

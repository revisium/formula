import { parse, type FormulaTree } from '../../index';
import { WIDE } from './examine';

export function treeOf(source: string): FormulaTree {
  const parsed = parse(source, { limits: WIDE });
  if (!parsed.ok) {
    throw new Error(`${source}: ${parsed.problems[0]?.message}`);
  }
  return parsed.tree;
}

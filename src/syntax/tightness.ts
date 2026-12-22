/** How tightly operators hold their operands; the parser and the printer share the levels. */
export const TIGHTNESS: ReadonlyMap<string, number> = new Map([
  ['or', 1],
  ['and', 2],
  ['not', 3],
  ['==', 4],
  ['!=', 4],
  ['<', 4],
  ['<=', 4],
  ['>', 4],
  ['>=', 4],
  ['+', 5],
  ['-', 5],
  ['*', 6],
  ['/', 6],
  ['%', 6],
  ['^', 8],
]);

export const LOOSEST = 1;
export const NOT = 3;
export const COMPARISON = 4;
export const NEGATION = 7;
export const POWER = 8;
export const VALUE = 9;

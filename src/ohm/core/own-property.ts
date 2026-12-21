export function readOwn(target: unknown, key: unknown): unknown {
  if (target === null || target === undefined) {
    return undefined;
  }

  const name = String(key);
  if (name === '__proto__' || !Object.hasOwn(target, name)) {
    return undefined;
  }

  return (target as Record<string, unknown>)[name];
}

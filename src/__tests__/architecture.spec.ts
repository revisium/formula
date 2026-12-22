import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from '@jest/globals';
import { ROOT } from './support/generated-files';

const layers = Object.keys(
  JSON.parse(readFileSync(new URL('layers.json', ROOT), 'utf8')) as object,
);

const inFolder = (path: string) =>
  readdirSync(new URL(path, ROOT), { withFileTypes: true });

describe('the folders of the source', () => {
  it('should be the layers, so that no code escapes the rule of imports', () => {
    const folders = inFolder('src')
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name);

    expect(new Set(folders)).toEqual(new Set([...layers, 'docs', '__tests__']));
  });

  it.each(layers)('should hold only files, and no barrel: %s', (layer) => {
    const entries = inFolder(`src/${layer}`);

    expect(entries.every((entry) => entry.isFile())).toBe(true);
    expect(entries.map(({ name }) => name)).not.toContain('index.ts');
  });
});

import { readFileSync } from 'node:fs';
import prettier from 'prettier';
import {
  renderReadme,
  renderSpecification,
  renderSpecModule,
} from '../../docs/render';
import { languageRules } from '../core/language-spec';

export const ROOT = new URL('../../../', import.meta.url);

const TEMPLATE = 'src/docs/README.template.md';

/** Every generated file by its name, as it must be in the repository. */
export async function generatedFiles(): Promise<Record<string, string>> {
  const options = await prettier.resolveConfig(new URL(TEMPLATE, ROOT));
  const module = 'src/formula-spec.ts';
  return {
    'README.md': renderReadme(readFileSync(new URL(TEMPLATE, ROOT), 'utf8')),
    'SPEC.md': renderSpecification(languageRules),
    [module]: await prettier.format(renderSpecModule(), {
      ...options,
      parser: 'typescript',
    }),
  };
}

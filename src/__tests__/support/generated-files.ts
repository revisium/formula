import { readFileSync } from 'node:fs';
import prettier from 'prettier';
import { languageRules } from '../language/language-spec';
import { readPublicApi } from '../../docs/public-api';
import { renderSpecification, renderSpecModule } from '../../docs/render';
import { renderDocument } from '../../docs/render-document';

export const ROOT = new URL('../../../', import.meta.url);

const TEMPLATES = {
  'README.md': 'src/docs/README.template.md',
  'docs/language.md': 'src/docs/language.template.md',
  'docs/integration.md': 'src/docs/integration.template.md',
  'docs/architecture.md': 'src/docs/architecture.template.md',
};

const SPEC_MODULE = 'src/formula-spec.ts';

/** Every generated file by its name, as it must be in the repository. */
export async function generatedFiles(): Promise<Record<string, string>> {
  const api = await readPublicApi();
  const documents = Object.entries(TEMPLATES).map(([name, template]) => {
    const text = readFileSync(new URL(template, ROOT), 'utf8');
    return [name, renderDocument(text, api)];
  });
  const options = await prettier.resolveConfig(new URL(SPEC_MODULE, ROOT));
  return {
    ...(Object.fromEntries(documents) as Record<string, string>),
    'docs/specification.md': renderSpecification(languageRules),
    [SPEC_MODULE]: await prettier.format(renderSpecModule(), {
      ...options,
      parser: 'typescript',
    }),
  };
}

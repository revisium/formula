// Usage: pnpm run generate:spec
import { writeFileSync } from 'node:fs';
import { generatedFiles, ROOT } from '../src/__tests__/support/generated-files';

for (const [name, text] of Object.entries(await generatedFiles())) {
  writeFileSync(new URL(name, ROOT), text);
}

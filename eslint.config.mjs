// @ts-check
import { readFileSync } from 'node:fs';
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** From the lowest to the highest: a file imports from its own layer and the ones below. */
const LAYERS = Object.keys(JSON.parse(readFileSync(new URL('layers.json', import.meta.url), 'utf8')));
const ABOVE_LAYERS = ['docs', '__tests__', 'index', 'formula-spec'];

/** What a layer may not take even from below: a place of a formula is found without the checker. */
const HIDDEN = {
  context: [
    {
      regex: '^(?:\\.\\.?/)+check/(?!type-source$)',
      message: '`context` takes only `type-source` from `check`',
    },
  ],
};

const layerRules = LAYERS.map((layer, index) => {
  const above = [...LAYERS.slice(index + 1), ...ABOVE_LAYERS].join('|');
  return {
    files: [`src/${layer}/**/*.ts`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: `^(?:\\.\\.?/)+(?:${above})(?:/|$)`,
              message: `\`${layer}\` imports only from itself and the layers below it`,
            },
            ...(HIDDEN[layer] ?? []),
          ],
        },
      ],
    },
  };
});

export default tseslint.config(
  {
    ignores: ['eslint.config.mjs', 'dist/**', 'coverage/**', 'jest.config.js', 'tsdown.config.ts', 'scripts/**'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  sonarjs.configs.recommended,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
      sourceType: 'module',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
      'sonarjs/regex-complexity': ['error', { threshold: 25 }],
      'sonarjs/slow-regex': 'off',
    },
  },
  {
    files: ['**/__tests__/**/*.ts', '**/*.spec.ts'],
    rules: {
      'sonarjs/no-hardcoded-passwords': 'off',
      'sonarjs/no-clear-text-protocols': 'off',
      'sonarjs/no-nested-functions': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  ...layerRules,
);

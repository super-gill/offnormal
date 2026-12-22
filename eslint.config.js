import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const simPurityMessage = 'The sim must be deterministic: no clock and no outside randomness.';

export default defineConfig(
  eslint.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: simPurityMessage },
        { name: 'performance', message: simPurityMessage },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: simPurityMessage },
      ],
    },
  },
);

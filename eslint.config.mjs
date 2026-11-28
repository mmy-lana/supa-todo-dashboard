import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

/**
 * Flat ESLint config.
 *
 * `next lint` is deprecated in Next 15.5 (it will be removed in Next 16) and
 * prompts interactively when no config exists, which made linting impossible
 * in CI. This file runs `next/core-web-vitals` through the ESLint 9 flat-config
 * bridge so `eslint .` is a non-interactive gate.
 */
const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'blob-report/**',
      'repomix-output.xml',
      'tsconfig.tsbuildinfo',
      'next-env.d.ts',
      'audit.md',
      'plan.md',
    ],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'tests/e2e/**/*.mjs'],
    languageOptions: { sourceType: 'module' },
    rules: { 'no-console': 'off' },
  },
];

export default config;

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * REL-001 — unit-test configuration for the pure `lib/utils/*` logic.
 *
 * Kept inside `tests/` so the repository root stays untouched; run with
 * `pnpm test:unit`. The `@/` alias mirrors `tsconfig.json` paths, and the
 * `env` block supplies the two required `NEXT_PUBLIC_*` values because
 * `lib/utils/env.ts` validates them eagerly at module load.
 */
const projectRoot = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': projectRoot,
    },
  },
  test: {
    root: projectRoot,
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    env: {
      NEXT_PUBLIC_SUPABASE_URL: 'https://unit-test.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'unit-test-anon-key',
    },
  },
});

import path from 'node:path';
import { defineConfig } from '@playwright/test';

/**
 * REL-001 — Playwright smoke configuration (auth redirect, CRUD, filters,
 * XSS payload, security headers, axe-core scan).
 *
 * The suite runs the production build (`next build && next start`) against a
 * local contract-shaped mock of the Supabase API (`mock-supabase.mjs`), because
 * the live project host is unreachable (INFRA-001). The mock URL is injected
 * via `NEXT_PUBLIC_SUPABASE_URL` for both the build (client bundle inlining)
 * and the server (middleware/SSR reads at runtime).
 *
 * Browsers: by default Playwright resolves its managed Chromium. For sandboxed
 * verification runs set `PW_CHROMIUM_EXECUTABLE` to an explicit binary path
 * (e.g. one installed under /tmp/pw-browsers via PLAYWRIGHT_BROWSERS_PATH);
 * `--no-sandbox` is always passed (required in containers/CI).
 */

const projectRoot = path.resolve(__dirname, '../..');
const APP_PORT = 4321;
const MOCK_PORT = 45454;

const executablePath = process.env.PW_CHROMIUM_EXECUTABLE;

export default defineConfig({
  testDir: __dirname,
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 720 },
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox'],
    },
  },
  webServer: [
    {
      command: 'node tests/e2e/mock-supabase.mjs',
      cwd: projectRoot,
      url: `http://127.0.0.1:${MOCK_PORT}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'pnpm exec next build && pnpm exec next start -p 4321',
      cwd: projectRoot,
      url: `http://127.0.0.1:${APP_PORT}/login`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
      },
    },
  ],
});

/**
 * playwright.config.mjs — PR-A12 browser/E2E release gate (slice 1).
 * =================================================================
 * Runs real-browser coverage against the BUILT frontend (public/) served
 * by the minimal e2e/harness.mjs (no MongoDB, no legacy render pipeline —
 * see the harness header for the contract and its deliberate limits).
 *
 * Gate philosophy (PR-A12):
 *   - `npm test` remains the fast unit/integration/audit baseline.
 *     Browser coverage is a SEPARATE command: `npm run test:e2e`.
 *   - The harness is a fixture, not a backend substitute; slices that need
 *     real RPC/database behavior must extend the harness deliberately.
 *   - Artifacts (traces/screenshots on failure) land in test-results/ —
 *     gitignored output, not committed.
 */

import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 4873);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  // Harness state is per-request and stateless; workers are capped anyway
  // so trace artifacts and port use stay predictable in CI.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: 'test-results',

  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium-mobile',
      testMatch: /mobile\.spec\.mjs/,
      use: { ...devices['iPhone 13'] },
    },
  ],

  webServer: {
    command: `node e2e/harness.mjs`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: { ...process.env, E2E_PORT: String(PORT) },
  },
});
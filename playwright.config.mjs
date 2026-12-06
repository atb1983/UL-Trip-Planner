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
    // Optional escape hatch for a machine whose Playwright browser cache is a
    // different revision than the installed package expects (this checkout's
    // cache holds chromium-1234 while `@playwright/test` 1.62.1 wants 1243, so
    // `chromium.launch()` cannot find its binary without a download). CI leaves
    // it unset and installs the pinned browsers, so this is inert there.
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH }
      : undefined,
  },

  projects: [
    {
      name: 'chromium-desktop',
      use: {
        ...devices['Desktop Chrome'],
        // The rail now DEFAULTS to auto-hide (a slide-over revealed on hover /
        // focus of the 22px peek strip), so on a fresh browser `.rail-tab` is
        // `visibility:hidden` at rest — every spec that waits for or clicks a
        // rail tab used to sit out its whole timeout (the 22s failures). Those
        // specs are about the panel behind the tab, not the reveal affordance,
        // so this project pins the persisted preference to 'fixed'. The reveal
        // path keeps its own coverage in e2e/shell.spec.mjs (`rail can be
        // revealed`).
        storageState: {
          cookies: [],
          origins: [{
            origin: BASE_URL,
            localStorage: [{ name: 'td_sidebar_behavior', value: 'fixed' }],
          }],
        },
      },
    },
    {
      name: 'chromium-mobile',
      testMatch: /mobile\.spec\.mjs/,
      // The iPhone 13 profile is a WEBKIT descriptor (`defaultBrowserType:
      // 'webkit'`), so this project launched WebKit while CI installs Chromium
      // only — every mobile test died at `browserType.launch: Executable doesn't
      // exist at …/webkit-2336/pw_run.sh`, in 4ms, before touching the app. The
      // slice checks layout, the 44px touch floor and 320px overflow, none of
      // which is engine-specific, so the project keeps the iPhone viewport /
      // DPR / touch emulation and rides the browser the job installs — which is
      // what its name says it does.
      use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' },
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
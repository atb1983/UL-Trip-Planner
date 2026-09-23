#!/usr/bin/env node
/**
 * e2e/harness.mjs — browser-contract harness for PR-A12 (browser/E2E release gate).
 * ================================================================================
 *
 * WHAT THIS IS
 * ------------
 * A deliberately minimal Express server that lets Playwright load the REAL
 * built frontend (`public/` — run `npm run build` first) and exercise real
 * browser behavior: shell boot, CSRF/cookie contract through the browser,
 * mobile layout at phone widths, per-context session isolation.
 *
 * WHAT THIS IS NOT
 * ----------------
 * - NOT a reimplementation of server/server.js. There is no database, no
 *   business logic, no RPC executor, no rate limiting.
 * - NOT a deployment topology. It runs on plain HTTP on 127.0.0.1; the
 *   secure-cookie/proxy behaviors of production are covered separately by
 *   the server integration tests (server/security-baseline.integration.tests.js).
 * - The stub `/api/auth/check` returns an authenticated demo user so the
 *   shell mounts (the real shell redirects anonymous visitors to
 *   `/login.html`, which needs the request-time legacy template pipeline).
 *   This makes the harness a LOGGED-IN SHELL CONTRACT fixture, by design.
 *
 * WHY A HARNESS (vs booting server/server.js)
 * -------------------------------------------
 * The real server requires MongoDB and the legacy render pipeline. The
 * first E2E slice targets browser-contract behavior that must hold
 * regardless of backend details (shell mount, cookie flags, mobile rail
 * reflow, context isolation). Slices that need real RPC/database behavior
 * should extend this harness with focused stubs or boot the real server
 * against a test database — never mutate this file into a backend.
 */

import express from 'express';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');
const PORT = Number(process.env.E2E_PORT || 4873);

if (!existsSync(join(PUBLIC_DIR, 'index.html'))) {
  console.error('[e2e-harness] public/index.html not found. Run `npm run build` before `npm run test:e2e`.');
  process.exit(1);
}

const app = express();

// The demo identity returned by /api/auth/check. Shape matches
// server/user-dto.js toPublicUser() so browser consumers (window.__userIdentity)
// see the same field contract as production.
const DEMO_USER = {
  id: 'e2e-demo-user-1',
  username: 'e2e_demo',
  email: 'e2e@example.test',
  displayName: 'E2E Demo',
  photo: null,
  authType: 'local',
  isEmailVerified: true,
  // Pro tier: keeps the rail visible by default in the shell
  // (SidebarState.mjs: basic users get a canvas-first layout with the
  // rail hidden unless they explicitly re-enable it).
  isDeveloper: false,
  tier: 'pro',
};

app.use(express.json({ limit: '64kb' }));

// ── Auth/CSRF contract (subset of server/auth/auth.routes.mjs) ─────────
// Session-bound synchronizer token. The real server also mirrors the token
// into a non-HttpOnly cookie (td_csrf_token) for sendBeacon; the harness
// preserves both halves so the client's getCsrfToken()/beacon contract is
// exercised unchanged.
app.get('/api/auth/csrf', (_req, res) => {
  const token = randomBytes(32).toString('hex');
  res.cookie('td_e2e_sid', randomBytes(16).toString('hex'), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
  res.cookie('td_csrf_token', token, {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
  });
  res.json({ token });
});

// Logged-in demo identity so the shell chrome mounts without the legacy
// login pipeline. Browser consumers read window.__userIdentity from here.
  app.get('/api/auth/check', (_req, res) => {
  res.json({
    authenticated: true,
    user: DEMO_USER,
    // Mirrors the real /api/auth/check contract where shell boot syncs
    // server-side preferences into localStorage (globalSyncUserPreferences).
    // `user_tier` is the key that globalGetUserTier() / globalIsPluginEnabled
    // read (PluginsManager.html); `tier` alone never flips the Pro gate, so
    // pro-tier plugins (pitch, map, gearManager, …) stayed disabled.
    preferences: { tier: 'pro', user_tier: 'pro' },
  });
});

// Health probe used by the client boot (server/server.js exposes /api/health).
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Server-side user preferences. The shell syncs these into localStorage at
// boot (globalSyncUserPreferences → /api/auth/preferences). Seeding
// `user_tier` (the key SidebarState + globalGetUserTier read) makes the rail
// visible by default (SidebarState.mjs tier-aware default) and unlocks
// pro-tier plugins — without it every Pro plugin fails closed.
app.get('/api/auth/preferences', (_req, res) => {
  res.json({
    preferences: {
      tier: 'pro',
      user_tier: 'pro',
    },
  });
});

// Masked API-key status DTO (server/api-keys-dto.js contract) — the
// PreferencesPanel reads this; the harness returns the unconfigured state.
app.get('/api/auth/api-keys', (_req, res) => res.json({ configured: {} }));

// Profile stats used by component_stats.html (canonical endpoint).
app.get('/api/user/profile-stats', (_req, res) =>
  res.json({ trips: 0, gearItems: 0, savedLocations: 0, achievements: [] })
);

// ── RPC transport: honest fail-fast stub ────────────────────────────────
// The client throws on { error } and surfaces stateful loading/error
// surfaces; the shell chrome itself must mount without any RPC succeeding.
// Boot-critical reads that the shell must have (e.g. plugin tiers) are
// answered with their config-shaped result where the client parses
// `data.result`.
app.post('/api/rpc', (req, res) => {
  const method = req.body && typeof req.body.method === 'string' ? req.body.method : '';
  if (method === 'getPluginTiers') {
    // Plausible tier list so the rail renders its canonical tabs. The real
    // server derives this from PLUGIN_TIERS (src/utils/Config.mjs); the
    // harness keeps the same tier slugs the rail keys its sections on.
    return res.json({
      result: [
        { id: 'overview', tier: 'basic' },
        { id: 'gear', tier: 'basic' },
        { id: 'journal', tier: 'basic' },
        { id: 'ready', tier: 'basic' },
        { id: 'gear-optimizer', tier: 'pro' },
        { id: 'celestial', tier: 'pro' },
        { id: 'lunar', tier: 'pro' },
        { id: 'saved-routes', tier: 'pro' },
      ],
    });
  }
  if (method === 'getGearLibraryFull') {
    return res.json({ result: { items: [], categories: [] } });
  }
  res.json({
    error: `e2e harness has no implementation for RPC method "${method}"`,
    code: 'E2E_STUB',
  });
});

// ── Static frontend ────────────────────────────────────────────────────
// Everything the built index.html references (js/, styles/, fragments/,
// assets/, Config.mjs, Theme.mjs, ...) resolves from public/.
app.use(express.static(PUBLIC_DIR, { index: false, dotfiles: 'deny' }));

app.get('/', (_req, res) => res.sendFile(join(PUBLIC_DIR, 'index.html')));
app.get('/landing.html', (_req, res) => res.sendFile(join(PUBLIC_DIR, 'landing.html')));

// Anything else is 404 with JSON so fetch() failures stay parseable.
app.use((_req, res) => res.status(404).json({ error: 'not found', code: 'NOT_FOUND' }));

const server = createServer(app);
server.listen(PORT, '127.0.0.1', () => {
  console.log(`[e2e-harness] serving public/ at http://127.0.0.1:${PORT}`);
});
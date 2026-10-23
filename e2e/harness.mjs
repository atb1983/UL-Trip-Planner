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

// ── RPC transport: honest fail-fast stub, plus an in-memory gear library ─
// The client throws on { error } and surfaces stateful loading/error
// surfaces; the shell chrome itself must mount without any RPC succeeding.
// Boot-critical reads that the shell must have (e.g. plugin tiers) are
// answered with their config-shaped result where the client parses
// `data.result`.
//
// The gear library below is a FOCUSED stub (the file header allows exactly
// this): it exists so the Gear Closet journeys can run against real markup —
// notably select-all delete → reload → nothing returns. It deliberately
// implements the same atomic contract as the real handler (one guarded write
// removes every named row), because the server-side race that contract fixes
// is pinned by server/rpc/gear-items.delete-race.tests.js; what THIS fixture
// proves is the client wiring: one batch call, no per-item fan-out, and no
// resurrection on refetch.
const seedGearItems = () => Array.from(
  { length: Number(process.env.E2E_GEAR_SEED || 12) },
  (_, i) => ({
    name: `E2E Item ${i + 1}`, item: `E2E Item ${i + 1}`, brand: 'E2E',
    category: 'Other', weight: 100 + i, quantity: 1, unit: 'g', tags: ['e2e'],
  }),
);
const gearStore = { items: seedGearItems(), rpcCalls: [] };
const gearKey = (name) => String(name == null ? '' : name).toLowerCase().trim();
// While held, a delete RPC is recorded and NEVER answered — the request just
// hangs. That is the client-side equivalent of the app being closed mid-write
// (the delete is issued, the local prune has landed, and no answer will ever
// arrive), which is the state the closet's tombstones exist for: the next boot
// fetches rows whose delete is still owed. Off by default, so every other
// journey sees an ordinary server.
let gearHoldDeletes = false;

/** Remove every named item; `missing` = names that were not in the store. */
function gearDeleteNames(names) {
  const wanted = new Map(names.map((name) => [gearKey(name), name]));
  const keep = [];
  for (const item of gearStore.items) {
    const k = gearKey(item.name);
    if (wanted.has(k)) wanted.delete(k);
    else keep.push(item);
  }
  const removed = gearStore.items.length - keep.length;
  gearStore.items = keep;
  return { removed, missing: [...wanted.values()] };
}

app.get('/api/e2e/gear-state', (_req, res) => {
  res.json({ items: gearStore.items, rpcCalls: gearStore.rpcCalls });
});
app.post('/api/e2e/gear-reset', (_req, res) => {
  gearStore.items = seedGearItems();
  gearStore.rpcCalls = [];
  gearHoldDeletes = false;
  res.json({ items: gearStore.items.length });
});
// Hold / release the delete RPCs. Releasing does NOT replay anything the client
// never sent: the spec reloads so the queued intent is drained for real.
app.post('/api/e2e/gear-hold', (req, res) => {
  gearHoldDeletes = !!(req.body && req.body.hold);
  res.json({ hold: gearHoldDeletes });
});

// ── Favourites fixture (focused stub, same rationale as the gear library) ──
// Exists for the favourites delete journey: a delete whose request FAILED
// leaves a pending entry (`td_fav_pending_sync`) while the server still holds
// the row, and the panel must not paint it back on the next fetch. The stub
// can force the delete to fail so that state is reachable in a real browser.
const seedFavPlaces = () => [
  { id: 'fav-e2e-1', name: 'E2E Peak', lat: 40.1, lon: -3.1, category: 'Peak', saved: true },
  { id: 'fav-e2e-2', name: 'E2E Lake', lat: 40.2, lon: -3.2, category: 'Lake', saved: true },
  { id: 'fav-e2e-3', name: 'E2E Camp', lat: 40.3, lon: -3.3, category: 'Camp', saved: true },
];
const favStore = { items: seedFavPlaces(), rpcCalls: [] };
let favFailDeletes = false;

app.get('/api/e2e/fav-state', (_req, res) => {
  res.json({ items: favStore.items, rpcCalls: favStore.rpcCalls, failDeletes: favFailDeletes });
});
app.post('/api/e2e/fav-reset', (_req, res) => {
  favStore.items = seedFavPlaces();
  favStore.rpcCalls = [];
  favFailDeletes = false;
  res.json({ items: favStore.items.length });
});
// While on, every delete answers with an error — the client's rejection path
// (pending entry + toast), which is the state under test. Off on reset.
app.post('/api/e2e/fav-fail-deletes', (req, res) => {
  favFailDeletes = !!(req.body && req.body.fail);
  res.json({ failDeletes: favFailDeletes });
});

app.post('/api/rpc', (req, res) => {
  const method = req.body && typeof req.body.method === 'string' ? req.body.method : '';
  const args = Array.isArray(req.body && req.body.args) ? req.body.args : [];
  if (method === 'getGearLibraryFull') {
    // The real handler resolves an ARRAY (GearRepository.getGearLibraryFull);
    // an object here was discarded by the closet's Array.isArray guard, so the
    // panel always fell back to the local importer cache.
    // Recorded too, so a spec can wait for a RELOAD's fetch to have been
    // answered before asserting what the panel painted from it.
    gearStore.rpcCalls.push([method, ...args]);
    return res.json({ result: gearStore.items.slice() });
  }
  if (method === 'deleteGearItemServer') {
    gearStore.rpcCalls.push([method, ...args]);
    if (gearHoldDeletes) return undefined;
    const name = String(args[0] == null ? '' : args[0]);
    const { removed } = gearDeleteNames([name]);
    return res.json({
      result: { success: true, persisted: removed > 0, name, deletedCount: removed, sheetRemoved: removed > 0 },
    });
  }
  if (method === 'bulkModifyGearLibraryCsvServer') {
    gearStore.rpcCalls.push([method, ...args]);
    if (gearHoldDeletes) return undefined;
    const names = Array.isArray(args[0]) ? args[0].map((n) => String(n)) : [];
    const action = String(args[1] || '');
    if (action !== 'delete') {
      return res.json({ result: { success: true, persisted: false, count: names.length, action, note: 'harness implements the delete action only' } });
    }
    const { removed, missing } = gearDeleteNames(names);
    return res.json({
      result: {
        success: true, persisted: removed > 0, count: names.length, action,
        deletedCount: removed, sheetRemoved: removed > 0, missing,
      },
    });
  }
  if (method === 'getFavouritePlaces') {
    favStore.rpcCalls.push([method, ...args]);
    return res.json({ result: favStore.items.slice() });
  }
  if (method === 'saveFavouritePlace') {
    const place = args[0] || {};
    favStore.rpcCalls.push([method, place.id]);
    const idx = favStore.items.findIndex((p) => p.id === place.id);
    if (idx === -1) favStore.items.push(place); else favStore.items[idx] = place;
    return res.json({ result: { success: true, persisted: true, id: place.id } });
  }
  if (method === 'deleteFavouritePlace') {
    const id = String(args[0] == null ? '' : args[0]);
    favStore.rpcCalls.push([method, id]);
    if (favFailDeletes) {
      return res.json({ error: 'e2e: favourite delete forced to fail', code: 'E2E_STUB' });
    }
    const before = favStore.items.length;
    favStore.items = favStore.items.filter((p) => p.id !== id);
    return res.json({ result: { success: true, persisted: favStore.items.length < before, id } });
  }
  if (method === 'getLastMissionState') {
    // The dashboard calls this on EVERY boot (DashboardController, before the
    // shell hydrates). Without a stub the generic `error` body below was the
    // answer, and the client treats an `error` payload as fatal: it mounted the
    // "Something went wrong" overlay over the whole shell, so any spec that
    // spent a second reading a widget first then had its rail click intercepted
    // by that overlay. The no-trip shape is what the server itself returns when
    // there is no stored state, so nothing here invents a state to test.
    return res.json({ result: { params: { weatherMode: 'live' }, result: { weather: null, briefing: null } } });
  }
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
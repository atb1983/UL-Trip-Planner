'use strict';
/**
 * .freebuff/offline-app-audit.cjs — WHAT ACTUALLY WORKS OFFLINE, measured in the
 * real built app (headless Chromium + e2e/harness.mjs serving public/).
 *
 * User request: "i want the app works offline".
 *
 * This is the audit that has to come first: the repo already ships a service
 * worker (src/sw.js), an AppCache (js/app-cache.mjs), a cached-RPC layer, an
 * outbox and an offline readiness card, so "does it work offline" is not one
 * question. This probe answers the practical one — after a NORMAL online visit,
 * go offline and reload:
 *
 *   1. does the shell BOOT (window.CONFIG / MAP_CONFIG / APP_CONSTANTS / #shell)?
 *   2. which requests still fail (classified: shell doc, /js, /src, /api, tiles)?
 *   3. does an authenticated boot survive (the app is session-gated)?
 *   4. does the app SAY it is offline, or does it look broken?
 *   5. what did the worker actually cache (per-cache entry counts)?
 *
 * Run: node .freebuff/offline-app-audit.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4973;
const TILE_HOST = /(tile\.openstreetmap\.org|arcgisonline\.com|basemaps\.cartocdn\.com|tile\.opentopomap\.org|server\.arcgisonline|tiles\.stadia)/i;

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** Classify a failed URL so the report names the OWNER of the gap. */
function classify(url) {
  let p = url;
  try { p = new URL(url).pathname + (new URL(url).hostname !== '127.0.0.1' ? ' @' + new URL(url).hostname : ''); } catch (_) {}
  if (TILE_HOST.test(url)) return 'tile';
  if (p.startsWith('/api/')) return 'api';
  if (p === '/' || p.endsWith('.html')) return 'shell-doc';
  if (p.startsWith('/js/')) return 'js-module';
  if (p.startsWith('/src/')) return 'src-module';
  if (p.startsWith('/styles/') || /\.css/.test(p)) return 'css';
  if (/\/js\/widgets\//.test(p)) return 'widget-module';
  if (/\.(png|svg|jpg|ico|webp)$/.test(p)) return 'image';
  return 'other';
}

const BOOT_STATE = () => ({
  config: !!window.CONFIG,
  mapConfig: !!window.MAP_CONFIG,
  constants: !!window.APP_CONSTANTS,
  activities: Array.isArray(window.UNIFIED_ACTIVITIES) && window.UNIFIED_ACTIVITIES.length > 0,
  shellEl: !!document.getElementById('shell'),
  shellVisible: (() => {
    const s = document.getElementById('shell');
    if (!s) return false;
    return window.getComputedStyle(s).display !== 'none';
  })(),
  dashboardMounted: !!document.querySelector('#shell .dashboard-canvas-zone, #shell [data-widget]'),
  widgets: document.querySelectorAll('#shell [data-widget]').length,
  cards: document.querySelectorAll('#shell .widget').length,
  url: location.pathname,
  title: document.title,
  bodyText: (document.body ? (document.body.innerText || '').slice(0, 400) : ''),
  appCache: (() => {
    try {
      const keys = Object.keys(localStorage).filter((k) => /app.?cache/i.test(k));
      return { keys: keys.length, names: keys.slice(0, 6) };
    } catch (_) { return { keys: -1, names: [] }; }
  })(),
  outbox: (() => {
    try {
      const c = window.OfflineOutbox && typeof window.OfflineOutbox.count === 'function'
        ? window.OfflineOutbox.count() : null;
      return c;
    } catch (_) { return 'err'; }
  })(),
  controller: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
});

(async () => {
  let harness = null; let browser = null;
  const lines = [];
  const log = (s) => { lines.push(s); console.log(s); };
  try {
    harness = await startHarness();
    browser = await launchAny();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });

    // ── ONLINE PASS: a normal visit, then let the worker settle ──────────
    const page = await ctx.newPage();
    const onlineErrors = [];
    page.on('pageerror', (e) => onlineErrors.push(String(e.message || e)));

    // The e2e harness has no database, so the declared reads this probe needs
    // are fulfilled here — over the wire, exactly as the real server answers
    // them (`{ result }`), on the FIRST load only. The first load is
    // uncontrolled (no service worker yet), so Playwright's route can see it;
    // a worker-proxied fetch is invisible to `page.route`, which is why the
    // reads are exercised before the reload that hands the page to the worker.
    // Everything not listed falls through to the harness (fail-fast stub).
    const RPC_FIXTURES = {
      getCrewMembers: [{ id: 'c1', name: 'Ana', role: 'hiker' }],
      getTripDraft: { name: 'Probe Ridge Walk', distance: 12.4, stops: [{ name: 'Start' }] },
      getGearItems: [{ id: 'g1', name: 'Tent', packed: false }],
      listPois: [{ id: 'p1', name: 'Spring', lat: 38.98, lon: -3.93, pointType: 'water' }],
      getUserLogicRules: [{ id: 'r1', kind: 'sleep' }],
      getLastMissionState: { state: 'ready', deployedAt: null },
      getFavoritePlaces: [{ id: 'f1', name: 'Home', lat: 38.98, lon: -3.93 }],
      saveTripDraft: { ok: true },
    };
    const onlineStoreReads = [];
    await page.route('**/api/rpc', async (route) => {
      let method = '';
      try { method = JSON.parse(route.request().postData() || '{}').method || ''; } catch (_) {}
      if (Object.prototype.hasOwnProperty.call(RPC_FIXTURES, method)) {
        onlineStoreReads.push(method);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ result: RPC_FIXTURES[method] }),
        });
      }
      return route.continue();
    });

    // The non-RPC boot reads (js/api-endpoint-policy.mjs). The harness has no
    // database, so they are fulfilled here with the SHAPE the real server
    // answers — which is what decides whether the offline half has a copy to
    // serve. `/api/auth/check` is deliberately NOT stubbed: this page boots
    // signed-out, and that is the boot whose console noise we are measuring.
    const API_FIXTURES = {
      '/api/auth/csrf': { token: 'probe-csrf-token' },
      '/api/auth/preferences': { plugins: { gear: true, offline: true }, units: 'metric' },
      '/api/auth/api-key-status': { status: { openai: { configured: true, masked: 'sk-…probe', demo: false } } },
    };
    const onlineEndpointReads = [];
    for (const p of Object.keys(API_FIXTURES)) {
      await page.route('**' + p, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        onlineEndpointReads.push(p);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(API_FIXTURES[p]),
        });
      });
    }

    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && window.MAP_CONFIG && document.getElementById('shell')),
      null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(1500);

    const swState = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return { supported: false };
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      return {
        supported: true,
        scope: reg && reg.scope,
        active: !!(reg && reg.active),
        controlled: !!navigator.serviceWorker.controller,
      };
    });
    log('\n  [online] service worker: ' + JSON.stringify(swState));

    // A controlled SECOND load is what an offline reload actually is.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.CONFIG && document.getElementById('shell')), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const online = await page.evaluate(BOOT_STATE);
    const caches = await page.evaluate(async () => {
      if (!('caches' in window)) return [];
      const names = await caches.keys();
      const out = [];
      for (const n of names) {
        const c = await caches.open(n);
        const keys = await c.keys();
        out.push({ name: n, entries: keys.length });
      }
      return out;
    });
    log('  [online] boot: config=' + online.config + ' mapConfig=' + online.mapConfig
      + ' constants=' + online.constants + ' shell=' + online.shellEl
      + ' widgets=' + online.widgets + ' cards=' + online.cards
      + ' controller=' + online.controller);
    log('  [online] caches: ' + JSON.stringify(caches));

    // A normal online session does the app's own reads (the dashboard, the
    // trip designer, the crew) through `API.rpc`. This probe makes a few
    // explicitly so the offline half has something real to serve.
    //
    // NOTE: the scope is NOT handed to the store here. `scopeToUser` is
    // memory-only, so if the store is scoped during this load, the APP scoped
    // it (ModalsController, when identity resolved) — which is exactly the
    // rule under test: without it a private read is never stored and the
    // offline half has nothing to serve. Measured, not assumed.
    const prep = await page.evaluate(async () => {
      const tried = [];
      const methods = ['getCrewMembers', 'getTripDraft', 'getGearItems', 'listPois', 'getUserLogicRules', 'getLastMissionState', 'getFavoritePlaces'];
      const scopedBefore = !!(window.AppCache && window.AppCache.isUserScoped && window.AppCache.isUserScoped());
      for (const m of methods) {
        try { const d = await window.API.rpc(m); tried.push({ m: m, ok: true }); }
        catch (e) { tried.push({ m: m, ok: false, err: (e && e.code) || (e && e.message) }); }
      }
      // The ENDPOINT read that a SECOND signed-in visit makes. The first boot's
      // `/api/auth/api-key-status` lands before identity has scoped the store, so
      // it is (correctly) refused a place; this one happens with the scope live,
      // which is the state an ordinary boot reaches.
      const endpointTried = [];
      try { await window.API.apiGet('/api/auth/api-key-status'); endpointTried.push('api-key-status ok'); }
      catch (e) { endpointTried.push('api-key-status ' + ((e && e.code) || (e && e.message))); }
      try { await window.API.apiGet('/api/auth/preferences'); endpointTried.push('preferences ok'); }
      catch (e) { endpointTried.push('preferences ' + ((e && e.code) || (e && e.message))); }
      let stored = [];
      try {
        // Key shape (`AppCache._buildKey`): `method[::vN]::[scopeHash::]params`.
        const store = JSON.parse(localStorage.getItem('__app_cache') || '{}');
        stored = Object.keys(store).map((k) => k.split('::')[0]);
      } catch (_) {}
      return {
        tried: tried,
        scoped: !!(window.AppCache && window.AppCache.isUserScoped && window.AppCache.isUserScoped()),
        scopedBefore: scopedBefore,
        stored: stored,
        endpointTried: endpointTried,
      };
    });
    log('  [online] store scoped by the APP itself (no probe help): ' + prep.scopedBefore);
    log('  [online] declared reads attempted: ' + JSON.stringify(prep.tried));
    log('  [online] endpoint reads after identity scoped the store: ' + JSON.stringify(prep.endpointTried));
    log('  [online] entries now in AppCache: ' + JSON.stringify(prep.stored));
    // The endpoint half: did a normal visit leave the declared boot reads on the
    // device? `key.split('::')[0]` is the method/target — an `/api/...` entry is
    // an endpoint read served by `apiGet`, distinct from the RPC methods.
    const endpointStored = await page.evaluate(() => {
      try {
        const store = JSON.parse(localStorage.getItem('__app_cache') || '{}');
        return Object.keys(store).map((k) => k.split('::')[0]).filter((k) => k.indexOf('/api/') === 0);
      } catch (_) { return []; }
    });
    log('  [online] non-RPC endpoint reads that answered: ' + JSON.stringify(onlineEndpointReads));
    log('  [online] endpoint entries in AppCache: ' + JSON.stringify(endpointStored));
    log('  [online] routes answered by the probe fixture: ' + JSON.stringify(onlineStoreReads));

    // ── OFFLINE PASS ─────────────────────────────────────────────────────
    const offlineRequests = [];
    const offlineErrors = [];
    const offlineConsole = [];
    page.on('requestfailed', (r) => offlineRequests.push({ url: r.url(), kind: classify(r.url()), err: (r.failure() || {}).errorText }));
    page.on('pageerror', (e) => offlineErrors.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error') offlineConsole.push(m.text().slice(0, 200)); });
    await page.evaluate(() => { window.__beforeOffline = true; });

    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch((e) => log('  [offline] reload threw: ' + e.message));
    await page.waitForTimeout(6000);
    const off = await page.evaluate(BOOT_STATE).catch((e) => ({ error: String(e) }));
    const cachesOff = await page.evaluate(async () => {
      if (!('caches' in window)) return [];
      const names = await caches.keys();
      const out = [];
      for (const n of names) {
        const c = await caches.open(n);
        out.push({ name: n, entries: (await c.keys()).length });
      }
      return out;
    }).catch(() => []);

    const byKind = {};
    offlineRequests.forEach((r) => { byKind[r.kind] = (byKind[r.kind] || 0) + 1; });
    log('\n  [offline] boot: ' + JSON.stringify({
      config: off.config, mapConfig: off.mapConfig, constants: off.constants,
      activities: off.activities, shellEl: off.shellEl, shellVisible: off.shellVisible,
      dashboardMounted: off.dashboardMounted, widgets: off.widgets, cards: off.cards,
      url: off.url, title: off.title, controller: off.controller, outbox: off.outbox,
    }));
    log('  [offline] failed requests by kind: ' + JSON.stringify(byKind));
    // ── The non-RPC boot reads (this change) ──────────────────────────────
    // Before, every one of these was ATTEMPTED on an offline boot: the shell
    // hydrated from local fallbacks anyway, but each attempt logged a
    // browser-level network error. Declared `silent` endpoints must not appear
    // here at all; a `cache` one must not either, because the store answers it.
    const BOOT_READS = ['/api/auth/check', '/api/auth/csrf', '/api/auth/preferences',
      '/api/auth/api-key-status', '/api/health', '/api/user/profile-stats'];
    const attemptedBootReads = offlineRequests
      .filter((r) => BOOT_READS.indexOf((r.url.split('?')[0]).replace(/^https?:\/\/[^/]+/, '')) >= 0)
      .map((r) => r.url);
    log('  [offline] declared boot reads ATTEMPTED (want none): ' + JSON.stringify(attemptedBootReads));
    const bootReadConsole = offlineConsole.filter((m) => BOOT_READS.some((p) => m.indexOf(p) >= 0));
    log('  [offline] console errors naming a boot read (want none): ' + JSON.stringify(bootReadConsole));
    const uniq = [];
    offlineRequests.forEach((r) => { if (uniq.indexOf(r.url) === -1) uniq.push(r.url); });
    log('  [offline] first 25 distinct failed URLs:');
    uniq.slice(0, 25).forEach((u) => log('      ' + classify(u) + '  ' + u));
    log('  [offline] page errors: ' + JSON.stringify(offlineErrors.slice(0, 6)));
    log('  [offline] console errors: ' + JSON.stringify(offlineConsole.slice(0, 6)));
    log('  [offline] body text head: ' + JSON.stringify((off.bodyText || '').replace(/\s+/g, ' ').slice(0, 260)));
    log('  [offline] caches: ' + JSON.stringify(cachesOff));
    await page.screenshot({ path: path.join(ROOT, '.freebuff', 'offline-app-audit.png') }).catch(() => {});

    // ── An offline API read, called from the page (not a reload) ─────────
    const apiProbe = await page.evaluate(async () => {
      const out = {};
      try {
        const r = await fetch('/api/auth/check', { credentials: 'same-origin' });
        out.authCheck = r.status;
      } catch (e) { out.authCheck = 'threw: ' + e.message; }
      out.apiPresent = !!window.API;
      return out;
    });
    log('  [offline] raw fetch (by design network-only): ' + JSON.stringify(apiProbe));

    // ── The shared endpoint helper, called from the page ────────────────
    // The three behaviours in one block: `cache` answers from the store,
    // `silent` refuses with a tagged error (no request), and the store is the
    // only thing that answers — never a fabricated value.
    const endpointReads = await page.evaluate(async () => {
      const out = { apiGetPresent: !!(window.API && typeof window.API.apiGet === 'function'), reads: {}, staleEvents: [] };
      try {
        if (window.PluginEventBus && window.PluginEventBus.on) {
          window.PluginEventBus.on('cached-rpc', 'stale-data', (p) => out.staleEvents.push(p && p.endpoint));
        }
      } catch (_) {}
      const tryRead = async (p) => {
        try {
          const d = await window.API.apiGet(p);
          out.reads[p] = { ok: true, from: 'cache', body: JSON.stringify(d).slice(0, 90) };
        } catch (e) {
          out.reads[p] = { ok: false, code: e && e.code, offlineTag: !!(e && e.offline) };
        }
      };
      await tryRead('/api/auth/preferences');
      await tryRead('/api/auth/api-key-status');
      await tryRead('/api/auth/check');
      await tryRead('/api/health');
      return out;
    });
    log('  [offline] apiGet present: ' + endpointReads.apiGetPresent);
    log('  [offline] apiGet reads: ' + JSON.stringify(endpointReads.reads));
    log('  [offline] apiGet stale events: ' + JSON.stringify(endpointReads.staleEvents));

    // ── THE QUESTION THE USER ASKED: does the app's own DATA work offline? ──
    // A declared read is stored on success and served when the network is gone
    // (`API.rpc` cache-through). `getCrewMembers` / `getTripDraft` are the
    // user's own rows; `saveTripDraft` is a WRITE and must never fake success.
    const declared = await page.evaluate(async () => {
      const out = { scoped: null, reads: {}, write: null, staleEvents: [] };
      try { out.scoped = !!(window.AppCache && window.AppCache.isUserScoped && window.AppCache.isUserScoped()); } catch (_) {}
      try {
        if (window.PluginEventBus && window.PluginEventBus.on) {
          window.PluginEventBus.on('cached-rpc', 'stale-data', (p) => out.staleEvents.push(p && p.method));
        }
      } catch (_) {}
      const tryRead = async (m) => {
        try { const d = await window.API.rpc(m); out.reads[m] = { ok: true, kind: Array.isArray(d) ? 'array' : typeof d }; }
        catch (e) { out.reads[m] = { ok: false, err: e && e.code || (e && e.message) }; }
      };
      await tryRead('getCrewMembers');
      await tryRead('getTripDraft');
      try {
        await window.API.rpc('saveTripDraft', { __probe: true });
        out.write = 'RESOLVED (a write must NEVER look successful offline)';
      } catch (e) { out.write = 'rejected: ' + (e && e.code || e.message); }
      return out;
    });
    log('  [offline] API.rpc declared reads: ' + JSON.stringify(declared.reads));
    log('  [offline] user scope active: ' + declared.scoped + ' | stale events: ' + JSON.stringify(declared.staleEvents));
    log('  [offline] a WRITE offline: ' + declared.write);
    const cacheKeys = await page.evaluate(() => {
      try {
        const store = JSON.parse(localStorage.getItem('__app_cache') || '{}');
        return Object.keys(store).map((k) => k.split('::')[0]);
      } catch (_) { return []; }
    });
    log('  [offline] AppCache holds ' + cacheKeys.length + ' entries: ' + JSON.stringify(cacheKeys.slice(0, 14)));
  } catch (e) {
    log('  AUDIT CRASHED — ' + (e && e.stack || e));
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    try { if (harness) harness.kill(); } catch (_) {}
  }
})();

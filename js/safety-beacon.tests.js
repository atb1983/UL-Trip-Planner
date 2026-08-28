/**
 * js/safety-beacon.tests.js — SafetyBeacon client tests (PR-TF.18).
 * Pure Node (helpers) + window.API-mocked transport tests. The live-watch
 * geolocation path is exercised with a fake geolocation + fake API.
 * Run: node js/safety-beacon.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'safety-beacon.mjs'), 'utf8');

function load(custom = {}) {
  const calls = [];
  const sandbox = {
    window: Object.assign({
      API: {
        // apiRequest(endpoint, method, data) — positional, matches
        // js/api.service.mjs (the canonical window.API bridge).
        apiRequest: async (endpoint, method, data) => {
          calls.push({ endpoint, method, data });
          const fn = custom.apiRequest || (() => ({ ok: true }));
          return fn(endpoint, method, data);
        },
      },
    }, custom.window || {}),
    location: custom.location || { href: 'https://app.example.com/', origin: 'https://app.example.com' },
    navigator: custom.navigator || {},
    document: custom.document || {},
    URL,
    Date,
    JSON,
    fetch: custom.fetch || (() => Promise.reject(new Error('no fetch in sandbox'))),
    setInterval: custom.setInterval || (() => 1),
    clearInterval: custom.clearInterval || (() => {}),
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'safety-beacon.mjs' });
  return { SB: sandbox.window.SafetyBeacon, calls };
}

let passed = 0;
let failed = 0;
function t(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed++; })
    .catch((e) => {
      failed++;
      console.log(`  ✗ ${name} — ${e.message}`);
    });
}

(async () => {
  // ── Pure helpers ────────────────────────────────────────────────────
  const { SB } = load();
  await t('tokenFromUrl parses ?beacon= only', () => {
    assert.strictEqual(SB.tokenFromUrl('https://app.example.com/?beacon=abc123'), 'abc123');
    assert.strictEqual(SB.tokenFromUrl('https://app.example.com/?beacon=abc123&x=1'), 'abc123');
    assert.strictEqual(SB.tokenFromUrl('https://app.example.com/?other=1'), '');
    assert.strictEqual(SB.tokenFromUrl(''), '');
  });
  await t('beaconUrlFor builds a share URL on the origin', () => {
    assert.strictEqual(SB.beaconUrlFor('tok', 'https://app.example.com'), 'https://app.example.com/?beacon=tok');
    assert.strictEqual(SB.beaconUrlFor('tok', 'https://app.example.com/'), 'https://app.example.com/?beacon=tok');
    assert.strictEqual(SB.beaconUrlFor('a b', 'https://app.example.com'), 'https://app.example.com/?beacon=a%20b');
  });
  await t('formatExpiry countdown', () => {
    const now = 1_700_000_000_000;
    assert.strictEqual(SB.formatExpiry(new Date(now + 2 * 86400_000 + 3 * 3600_000).toISOString(), now), 'expires in 2d 3h');
    assert.strictEqual(SB.formatExpiry(new Date(now + 5 * 3600_000).toISOString(), now), 'expires in 5h');
    assert.strictEqual(SB.formatExpiry(new Date(now + 20 * 60000).toISOString(), now), 'expires in 20 min');
    assert.strictEqual(SB.formatExpiry(new Date(now - 1000).toISOString(), now), 'expired');
    assert.strictEqual(SB.formatExpiry('', now), '');
  });
  await t('formatUpdatedAt relative labels', () => {
    const now = 1_700_000_000_000;
    assert.strictEqual(SB.formatUpdatedAt(new Date(now).toISOString(), now), 'updated just now');
    assert.strictEqual(SB.formatUpdatedAt(new Date(now - 5 * 60000).toISOString(), now), 'updated 5 min ago');
    assert.strictEqual(SB.formatUpdatedAt(new Date(now - 2 * 3600_000).toISOString(), now), 'updated 2h 0m ago');
    assert.strictEqual(SB.formatUpdatedAt('', now), 'no location yet');
  });
  await t('renderViewerCard escapes label + builds coords / open-in-maps', () => {
    const html = SB.renderViewerCard({
      label: '<script>alert(1)</script>',
      lastLocation: { lat: 40.4168, lon: -3.7038, accuracy: 12 },
      lastUpdateAt: new Date(Date.now() - 60000).toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    }, { now: Date.now() });
    assert.ok(!html.includes('<script>'), 'label escaped');
    assert.ok(html.includes('40.41680, -3.70380'), 'coordinates formatted');
    assert.ok(html.includes('https://www.google.com/maps?q=40.4168,-3.7038'), 'open-in-maps link');
    assert.ok(html.includes('rel="noopener noreferrer"'), 'new-tab link hardening');
    assert.ok(html.includes('±12 m'), 'accuracy shown');
  });
  await t('renderViewerCard pending state when no location yet', () => {
    const html = SB.renderViewerCard({ label: 'Trip', lastLocation: null }, { now: Date.now() });
    assert.ok(html.includes('Waiting for the first location update'), 'pending copy');
  });

  // ── Transport via window.API ────────────────────────────────────────
  const { SB: SB2, calls } = load({
    apiRequest: async (endpoint, method, data) => {
      if (endpoint === '/' && method === 'POST') return { token: 'tok1', url: 'https://app.example.com/?beacon=tok1', expiresAt: 'x' };
      if (method === 'GET') return { active: true, label: 'Sierra' };
      if (String(endpoint).endsWith('/location')) return { ok: true, updatedAt: 'y' };
      if (method === 'DELETE') return { ok: true };
      return { ok: true };
    },
  });
  await t('createShare posts to /api/location-shares via window.API', async () => {
    const res = await SB2.createShare('Sierra');
    assert.strictEqual(res.token, 'tok1');
    // Cross-realm objects: compare JSON rather than deepStrictEqual.
    assert.strictEqual(JSON.stringify(calls[0]), JSON.stringify({ endpoint: '/', method: 'POST', data: { label: 'Sierra' } }));
  });
  await t('stopShare / fetchStatus / updateLocation hit the right endpoints', async () => {
    await SB2.stopShare('tok1');
    // GET/DELETE carry no body — the bridge receives undefined (dropped by JSON).
    assert.strictEqual(JSON.stringify(calls[1]), JSON.stringify({ endpoint: '/tok1', method: 'DELETE' }));
    const st = await SB2.fetchStatus('tok1');
    assert.strictEqual(st.label, 'Sierra');
    assert.strictEqual(JSON.stringify(calls[2]), JSON.stringify({ endpoint: '/tok1', method: 'GET' }));
    await SB2.updateLocation('tok1', { lat: 1, lon: 2 });
    assert.strictEqual(JSON.stringify(calls[3]), JSON.stringify({ endpoint: '/tok1/location', method: 'POST', data: { lat: 1, lon: 2 } }));
  });
  await t('transport surfaces API errors as thrown Errors', async () => {
    const { SB: SB3 } = load({
      apiRequest: async () => ({ error: 'Share not found or expired.' }),
    });
    let threw = null;
    try { await SB3.fetchStatus('nope'); } catch (e) { threw = e; }
    assert.ok(threw && /not found/i.test(threw.message), 'error propagated');
  });

  // ── Live watch (fake geolocation + API) ─────────────────────────────
  await t('startLiveWatch pushes on first fix and stops cleanly', async () => {
    const pushes = [];
    let watchClearCalls = 0;
    let intervalClearCalls = 0;
    const fakeGeo = {
      watchPosition: (onOk) => {
        // First fix arrives ~immediately.
        setTimeout(() => onOk({ coords: { latitude: 40, longitude: -3, accuracy: 10 } }), 0);
        return 7;
      },
      clearWatch: () => { watchClearCalls++; },
    };
    const { SB: SB4 } = load({
      window: {
        API: {
          apiRequest: async (endpoint, method, data) => {
            if (String(endpoint).endsWith('/location') && method === 'POST') {
              pushes.push(data);
              return { ok: true };
            }
            return { ok: true };
          },
        },
      },
      navigator: { geolocation: fakeGeo },
      setInterval: () => 42,
      clearInterval: () => { intervalClearCalls++; },
    });
    const states = [];
    const watch = SB4.startLiveWatch('tok1', {
      onState: (name, payload) => states.push({ name, payload }),
      pushMs: 1000,
      minDeltaM: 5,
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(states.some((s) => s.name === 'started'), 'started state emitted');
    assert.ok(pushes.length >= 1, 'first fix pushed');
    assert.strictEqual(pushes[0].lat, 40);
    watch.stop();
    assert.strictEqual(watchClearCalls, 1, 'geolocation watch cleared');
    assert.strictEqual(intervalClearCalls, 1, 'interval cleared');
    assert.ok(states.some((s) => s.name === 'stopped'), 'stopped state emitted');
  });
  await t('startLiveWatch reports GPS errors without crashing', async () => {
    const { SB: SB5 } = load({
      window: { API: { apiRequest: async () => ({ ok: true }) } },
      navigator: {
        geolocation: {
          watchPosition: (_ok, onErr) => { setTimeout(() => onErr({ message: 'denied' }), 0); return 1; },
          clearWatch: () => {},
        },
      },
      setInterval: () => 1,
      clearInterval: () => {},
    });
    const states = [];
    const watch = SB5.startLiveWatch('tok1', { onState: (n, p) => states.push({ n, p }) });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(states.some((s) => s.n === 'error' && /denied/.test(s.p.message)), 'GPS error surfaced');
    watch.stop();
  });

  // ── Viewer boot ─────────────────────────────────────────────────────
  await t('bootViewerIfNeeded returns false without a beacon token', () => {
    const { SB: SB6 } = load({ location: { href: 'https://app.example.com/', origin: 'https://app.example.com' } });
    assert.strictEqual(SB6.bootViewerIfNeeded({ pollMs: 1000 }), false);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();

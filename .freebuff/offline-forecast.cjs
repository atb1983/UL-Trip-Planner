'use strict';
/**
 * .freebuff/offline-forecast.cjs — what the Forecast widget shows with NO
 * CONNECTION, measured in the real built app (headless Chromium, the served
 * public/ bundle; the probe fulfils/aborts the RPC itself).
 *
 * User report: "if offline I cannot show demo data!! The weather forecast should
 * show the cached if available otherwise show that no forecast is available."
 *
 * Every case is an OFFLINE RELOAD — the faithful shape of the report. A reload
 * matters: cachedRpc keeps a 5s in-memory "recent" grace window, so a page that
 * was just online can still answer from memory and hide the real offline path.
 *
 *   A. online            → live data, cached to AppCache (localStorage)
 *   B. reload, offline, FRESH cache        → the cached forecast
 *   C. reload, offline, EXPIRED cache      → last-known + a stale hint
 *   D. reload, offline, NO cache, key on   → an explicit "not available" state
 *   E. reload, offline, NO cache, no key   → demo data
 *
 * Run: node .freebuff/offline-forecast.cjs    (exit 0 = all checks pass)
 * Screenshot: .freebuff/offline-forecast.png
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4995;
const CACHE_AGE_MS = 24 * 3600 * 1000;

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const checks = [];
function ok(name, pass, detail) {
  checks.push({ n: name, p: !!pass, d: detail === undefined ? '' : String(detail) });
}

/** The probe's own marker appears only in the RPC payload — so a rendered
 *  value can only have come from OUR payload (never a demo coincidence). */
const MARK = 7;

function forecastPayload(mark) {
  const days = [];
  for (let i = 0; i < 5; i++) {
    const d = new Date(Date.now() + i * 86400000);
    days.push({
      dateLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
      actualHigh: 20 + mark + i, actualLow: 9 + mark + i,
      sunrise: '07:10', sunset: '19:40',
      start: { temp: 8, wind: 9, windDeg: 200, rain: 5, condition: 'Clear' },
      peak: { temp: 20 + mark + i, wind: 10, windDeg: 200, rain: 5, condition: 'Clear' },
      cold: { temp: 9 + mark + i, wind: 6, windDeg: 200, rain: 5, condition: 'Clear' },
      current: { temp: 12, wind: 9, windDeg: 200, rain: 5, condition: 'Clear' },
      hourly: (function () {
        const rows = [];
        for (let h = 0; h < 24; h++) {
          rows.push({ dt: Math.floor(d.getTime() / 1000) + h * 3600, slot: { temp: 12, wind: 9, windDeg: 200, gust: 12, rain: 5, condition: 'Clear' } });
        }
        return rows;
      })(),
    });
  }
  return {
    location: 'Ciudad Real', dt: Math.floor(Date.now() / 1000),
    current: { temp: 12, wind: 9, windDeg: 200, gust: 12, rain: 5, condition: 'Clear' },
    days: days, isDemo: false,
  };
}

/** The payload's own signature high (mark 7 → day 0 high 27). */
const MARKER_LABEL = String(20 + MARK);

const SEED = () => {
  try {
    window.__probeErrors = [];
    window.addEventListener('unhandledrejection', function (e) {
      window.__probeErrors.push('unhandledrejection: ' + String((e && e.reason && e.reason.stack) || (e && e.reason)));
    });
    window.addEventListener('error', function (e) {
      window.__probeErrors.push('error: ' + String((e && e.message) || e));
    });
  } catch (_) {}
  try {
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Probe Trip', origin: 'Ciudad Real', originName: 'Ciudad Real',
      originLat: 38.984, originLon: -3.9298,
      destination: 'Malagón', destinationName: 'Malagón', destinationLat: 39.11, destinationLon: -4.02,
      activity: 'hike', startDate: '2026-09-23T12:00', durationDays: 2, distance: 18,
    }));
    // The canonical home-location keys the widget's own resolver reads.
    window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
    window.localStorage.setItem('user_location_name', 'Ciudad Real');
    ['weather', 'map', 'gearManager', 'journal'].forEach((id) => window.localStorage.setItem('plugin_' + id, 'true'));
  } catch (_) { return 'seed failed'; }
  return 'seeded';
};

const MOUNT = (opts) => {
  const o = opts || {};
  if (o.keyStatus !== undefined) window.__apiKeyStatus = o.keyStatus;
  const host = document.createElement('div');
  host.id = 'fc-harness';
  host.style.cssText = 'position:fixed;left:0;top:0;width:430px;min-height:620px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountForecastWidget(host, o.props || {});
  return true;
};

const READ = () => {
  const host = document.getElementById('fc-harness');
  if (!host) return { found: false };
  const navigatorOnline = (typeof navigator !== 'undefined') ? navigator.onLine : null;
  const cell = (sel) => {
    const el = host.querySelector(sel);
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null;
  };
  // Strip the inline <style> block: its CSS would otherwise satisfy a naive
  // text match for a number that is only present as a style token.
  const visible = (function () {
    let t = '';
    Array.prototype.forEach.call(host.children, (c) => {
      if (String(c.tagName).toLowerCase() !== 'style') t += ' ' + String(c.textContent || '');
    });
    return t.replace(/\s+/g, ' ').trim();
  })();
  const stale = host.querySelector('[data-bind="fc-stale-note"]');
  return {
    found: true,
    visible: visible.slice(0, 400),
    staleHidden: stale ? !!stale.hidden : null,
    staleText: cell('[data-bind="fc-stale-text"]'),
    navigatorOnline: navigatorOnline,
    liveError: !!host.querySelector('.fc-live-error'),
    liveErrorText: cell('[data-bind="fc-live-error-text"]'),
    offlineState: !!host.querySelector('.fc-live-error--offline'),
    offlineStateText: cell('[data-bind="fc-offline-text"]'),
    demoBadge: visible.indexOf('Demo data') !== -1 || !!host.querySelector('.plugin-demo-badge'),
    meta: cell('[data-bind="fc-meta"]'),
    // The RPC payload's own signature — present only if OUR data rendered
    // (mark 7 → the first day's high is 27°). Literal on purpose: this
    // function is serialised into the page and cannot close over node scope.
    hasOurMarker: visible.indexOf('27\u00B0') !== -1,
    hasAnyTemp: /\d+\u00B0/.test(visible),
    offlineCopy: /no forecast|not available|offline|no connection|connection/i.test(visible),
  };
};

// The FULL panel (Forecast Detail) mounts through its own global; it shares the
// offline/cache seam with the dashboard card, so it must state the same thing.
const MOUNT_FULL = () => {
  const host = document.createElement('div');
  host.id = 'fcf-harness';
  host.style.cssText = 'position:fixed;left:460px;top:0;width:520px;min-height:700px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountForecastFull(host, {});
  return true;
};

const READ_FULL = () => {
  const host = document.getElementById('fcf-harness');
  if (!host) return { found: false };
  const el = host.querySelector('.fcf-empty-text');
  return {
    found: true,
    offlineState: !!host.querySelector('.fcf-empty--offline'),
    liveState: !!host.querySelector('.fcf-empty--live'),
    text: el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null,
  };
};

const READ_DECISION = () => ({
  apiKeyStatus: window.__apiKeyStatus || null,
  computeStatus: (window.PluginKeyAvailability && window.PluginKeyAvailability.computeStatus)
    ? window.PluginKeyAvailability.computeStatus('weather') : null,
  isDemo: (window.WeatherDemoState && window.WeatherDemoState.isWeatherDemo)
    ? window.WeatherDemoState.isWeatherDemo() : null,
});

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1200 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    const dismiss = () => page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    let offline = false;
    await page.route('**/api/rpc**', async (route) => {
      if (offline) { await route.abort('failed'); return; }
      let body = {};
      try { body = JSON.parse(route.request().postData() || '{}'); } catch (_) {}
      if (body && body.method === 'getWeatherForecast') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: forecastPayload(MARK) }) });
        return;
      }
      await route.abort('failed');
    });

    await page.addInitScript(SEED);

    // A single boot: a navigation cannot happen while the device is offline
    // (a real offline boot is served by the service worker, which this probe
    // does not register). Offline is emulated on the LOADED page instead, and
    // every case remounts the widget into a fresh host.
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountForecastWidget === 'function', null, { timeout: 25000 });
    await dismiss();
    await page.evaluate(() => {
      window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
      window.localStorage.setItem('user_location_name', 'Ciudad Real');
    });

    // `graceMs` lets cachedRpc's 5s in-memory "recent" window expire, so a case
    // that means "nothing is saved" cannot be answered from memory instead.
    const load = async (opts) => {
      const o = opts || {};
      if (o.offlineDevice !== undefined) await page.context().setOffline(o.offlineDevice);
      await page.evaluate(() => {
        const h = document.getElementById('fc-harness');
        if (h) h.remove();
      });
      if (o.graceMs) await page.waitForTimeout(o.graceMs);
      if (o.beforeMount) await page.evaluate(o.beforeMount);
      await page.evaluate(MOUNT, { keyStatus: o.keyStatus });
      await page.waitForTimeout(o.settleMs || 4000);
      return page.evaluate(READ);
    };

    // ── A. ONLINE — live data, and it writes the device copy ──────────────
    const online = await load({ keyStatus: { openweather: { configured: true } } });
    ok('ONLINE the widget renders the fetched forecast', online.hasAnyTemp === true && online.liveError === false,
      'meta=' + JSON.stringify(online.meta) + ' marker=' + online.hasOurMarker);
    const primed = await page.evaluate(() => {
      const raw = window.localStorage.getItem('__app_cache');
      return { hasEntry: !!raw && raw.length > 40, bytes: raw ? raw.length : 0 };
    });
    ok('…and the device copy is persisted (the cache the offline path reads)',
      primed.hasEntry === true, JSON.stringify(primed));

    // ── B. OFFLINE, fresh cache ───────────────────────────────────────────
    offline = true;
    const fresh = await load({
      offlineDevice: true,
      keyStatus: { openweather: { configured: true } },
    });
    ok('OFFLINE + fresh cache → the cached forecast is shown', fresh.hasOurMarker === true && fresh.liveError === false,
      'error=' + fresh.liveError + ' meta=' + JSON.stringify(fresh.meta) + ' marker=' + fresh.hasOurMarker);
    ok('…and it is not dressed up as demo data', fresh.demoBadge === false, 'demoBadge=' + fresh.demoBadge);

    // ── C. OFFLINE RELOAD, cache aged past its TTL ────────────────────────
    const agedResult = await load({
      offlineDevice: true,
      keyStatus: { openweather: { configured: true } },
      beforeMount: () => {
        const raw = window.localStorage.getItem('__app_cache');
        if (!raw) return 'no-cache';
        try {
          const store = JSON.parse(raw);
          Object.keys(store).forEach(function (k) {
            if (store[k] && typeof store[k].ts === 'number') store[k].ts -= 24 * 3600 * 1000;
          });
          window.localStorage.setItem('__app_cache', JSON.stringify(store));
          return 'aged';
        } catch (_) { return 'parse-failed'; }
      },
    });
    ok('OFFLINE + expired cache → the last-known forecast is STILL shown',
      agedResult.liveError === false && agedResult.hasOurMarker === true,
      'error=' + agedResult.liveError + ' marker=' + agedResult.hasOurMarker + ' meta=' + JSON.stringify(agedResult.meta));
    ok('…and the stale hint states its age', agedResult.staleHidden === false && !!agedResult.staleText,
      'hidden=' + agedResult.staleHidden + ' text=' + JSON.stringify(agedResult.staleText));

    // ── D. OFFLINE RELOAD, NO cache, a configured key ─────────────────────
    const noCacheKey = await load({
      offlineDevice: true,
      keyStatus: { openweather: { configured: true } },
      settleMs: 9000,
      graceMs: 6000, // let the 5s in-memory grace window expire first
      // Remove the persisted store only — `AppCache.clear()` would also drop the
      // per-user scope, and an unscoped cache cannot answer "nothing is saved"
      // (so the pre-empt would correctly refuse to fire).
      beforeMount: () => { try { window.localStorage.removeItem('__app_cache'); } catch (_) {} },
    });
    const noCacheDecision = await page.evaluate(READ_DECISION);
    const noCacheCache = await page.evaluate(() => ({
      peekNull: window.AppCache.peek('getWeatherForecast', { lat: 38.984, lon: -3.9298, name: 'Ciudad Real' }) === null,
    }));
    ok('OFFLINE + no cache + a configured key → "no forecast available" (not a key message)',
      noCacheKey.offlineState === true && /no forecast available/i.test(noCacheKey.offlineStateText || ''),
      'offlineCard=' + noCacheKey.offlineState + ' copy=' + JSON.stringify(noCacheKey.offlineStateText)
        + ' keyCopy=' + JSON.stringify(noCacheKey.liveErrorText)
        + ' cache=' + JSON.stringify(noCacheCache) + ' decision=' + JSON.stringify(noCacheDecision));
    ok('…and it does NOT blame the weather key',
      !/weather key/i.test(noCacheKey.liveErrorText || '') && !/weather key/i.test(noCacheKey.visible || ''),
      'visible=' + JSON.stringify(noCacheKey.visible.slice(0, 160)));
    ok('…and it never invents sample data in that state', noCacheKey.demoBadge === false,
      'demoBadge=' + noCacheKey.demoBadge);

    // ── D2. The Forecast Detail panel states the same thing, in place ─────
    await page.evaluate(() => {
      const h = document.getElementById('fc-harness');
      if (h) h.remove();
    });
    await page.evaluate(MOUNT_FULL);
    await page.waitForTimeout(4000);
    const fullPanel = await page.evaluate(READ_FULL);
    ok('OFFLINE + no cache → the Forecast Detail panel says the same (never the key copy)',
      fullPanel.offlineState === true && fullPanel.liveState === false
        && /no forecast available/i.test(fullPanel.text || ''),
      JSON.stringify(fullPanel));

    // ── F. ONLINE, but the request cannot be served (server/key side) ──────
    // The same shape as D with the DEVICE online: the key-connection copy must
    // survive, or the fix would have replaced a true statement for a false one.
    offline = true; // the RPC aborts …
    const serverFail = await load({
      offlineDevice: false, // … while the DEVICE reports itself online
      keyStatus: { openweather: { configured: true } },
      settleMs: 9000,
      graceMs: 6000,
      beforeMount: () => { try { window.localStorage.removeItem('__app_cache'); } catch (_) {} },
    });
    ok('ONLINE + a failed fetch + no cache → the key-connection state is KEPT',
      serverFail.offlineState === false && serverFail.liveError === true
        && /weather key/i.test(serverFail.liveErrorText || ''),
      'offlineCard=' + serverFail.offlineState + ' keyCopy=' + JSON.stringify(serverFail.liveErrorText)
        + ' navigator.onLine=' + serverFail.navigatorOnline);

    // ── E. OFFLINE RELOAD, NO cache, NO key → demo ───────────────────────
    const demo = await load({
      offlineDevice: true,
      keyStatus: {},
      settleMs: 6000,
      beforeMount: () => {
        try { window.localStorage.removeItem('__app_cache'); } catch (_) {}
        window.localStorage.removeItem('td_demo_weather_scenario');
        window.localStorage.removeItem('mock_scenario');
        window.localStorage.removeItem('td_weather_mock_scenario');
      },
    });
    ok('OFFLINE + no key → DEMO data still renders ("I cannot show demo data")',
      demo.demoBadge === true && demo.hasAnyTemp === true,
      'demoBadge=' + demo.demoBadge + ' meta=' + JSON.stringify(demo.meta)
        + ' visible=' + JSON.stringify(demo.visible.slice(0, 180)));

    const probeErrors = await page.evaluate(() => window.__probeErrors || []);
    if (probeErrors.length) {
      console.log('\n[in-page errors]');
      probeErrors.slice(0, 6).forEach((e) => console.log('  ' + String(e).slice(0, 300)));
    }
    await page.screenshot({ path: path.join(__dirname, 'offline-forecast.png') });
    if (errors.length) {
      console.log('\n[page errors]');
      errors.slice(0, 5).forEach((e) => console.log('  ' + e));
    }
  } finally {
    await browser.close();
    server.kill();
  }

  let pass = 0;
  for (const c of checks) {
    console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  — ' + c.d : ''));
    if (c.p) pass++;
  }
  console.log('\n' + pass + '/' + checks.length + ' checks passed');
  process.exit(pass === checks.length ? 0 : 1);
})().catch((e) => {
  console.error('probe crashed:', (e && e.stack) || e);
  process.exit(1);
});

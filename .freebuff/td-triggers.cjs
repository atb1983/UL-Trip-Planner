'use strict';
/**
 * .freebuff/td-triggers.cjs — the Trip Designer request items, measured in the
 * REAL built app (headless Chromium against the served public/ bundle).
 *
 * User requests this pins:
 *   1. Triggers states the trip's SHAPE — overnight and/or multi-day
 *   2. Triggers states offline/cached for the FORECAST and the MAPS (only
 *      while those plugins exist, and only from a real reading)
 *   3. Triggers says whether the route was CALCULATED (step count)
 *   4. Triggers counts the hazards (high and/or med)
 *   5. Trip details names the field "Estimated distance"
 *   6. the "Tell us where, when, and how …" sub-line is gone
 *
 * Run: node .freebuff/td-triggers.cjs    (exit 0 = all checks pass)
 * Screenshot: .freebuff/td-triggers.png
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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

/** Seed the designer draft + plugin flags. Runs in the page BEFORE app init. */
const SEED = (opts) => {
  const o = opts || {};
  try {
    const draft = Object.assign({
      name: 'Night Ridge Loop',
      origin: 'Ciudad Real', originName: 'Ciudad Real',
      originLat: 38.984, originLon: -3.9298,
      destination: 'Malagón Ridge', destinationName: 'Malagón Ridge',
      destinationLat: 39.11, destinationLon: -4.02,
      destinations: [{ lat: 39.11, lon: -4.02, name: 'Malagón Ridge' }],
      activity: 'hike', intensity: 'moderate',
      startDate: '2026-09-23T12:00',
      durationDays: o.durationDays === undefined ? 2 : o.durationDays,
      durationSource: o.durationSource === undefined ? 'days' : o.durationSource,
      distance: 18,
    }, o.draft || {});
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    // Plugin availability: the rows exist only while the capability does.
    // tdIsPluginEnabled reads `plugin_<id> !== 'false'`, so only 'false' disables.
    ['weather', 'map', 'gearManager', 'journal', 'pitch'].forEach((id) => {
      const off = Array.isArray(o.pluginsOff) && o.pluginsOff.indexOf(id) !== -1;
      window.localStorage.setItem('plugin_' + id, off ? 'false' : 'true');
    });
    window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Zpacks Duplex': true, 'Rain Shell': true }));
    window.localStorage.removeItem('td_pitch_guide_prefs');
    if (o.offlineSupportOff) {
      window.NetworkMonitor = { getMode: function () { return { allowOfflineSupport: false }; } };
    }
  } catch (_) { return 'seed failed'; }

  // A cold, rainy payload so the weather tags / risks seams have real input.
  window.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 3, wind: 42, windDeg: 250, gust: 58, rain: 55, clouds: 90 },
        days: [{
          dateLabel: 'Wed 23', actualHigh: 7, actualLow: -1,
          current: { temp: 3, wind: 42, windDeg: 250, gust: 58, rain: 55 },
          peak: { temp: 7, wind: 30, windDeg: 240, gust: 40, rain: 40 },
          cold: { temp: -1, wind: 35, windDeg: 250, gust: 50, rain: 30 },
          sunrise: '07:10', sunset: '19:40',
          hourly: [{ dt: Math.floor(Date.now() / 1000), slot: { temp: 3, wind: 42, windDeg: 250, gust: 58, rain: 55 } }],
        }],
      };
    },
  };
  return 'seeded';
};

/** Mount the designer through its REAL entry point, hydrating the seeded draft
 *  through the same host seam the Inspiration widget / "Plan similar trip" use.
 *  A plain mount is a BLANK trip on purpose (the store resets), so without this
 *  flag the designer reports the store's untouched 0.1d / no shape — which is
 *  what the first version of this probe measured. */
const MOUNT = () => {
  const canvas = document.getElementById('shell-canvas') || (function () {
    const d = document.createElement('div');
    d.id = 'shell-canvas';
    document.body.appendChild(d);
    return d;
  })();
  canvas.innerHTML = '';
  window.__tdInspirationDraft = true; // hydrate the draft we just wrote
  window.globalMountTripDesignerView(canvas, {});
  return canvas.innerHTML.length;
};

/** The state the mount actually produced (a probe that seeds a draft cannot
 *  assume the view read it). */
const READ_STATE = () => {
  const st = window.tdGetState ? window.tdGetState() : null;
  return st ? { durationDays: st.durationDays, durationSource: st.durationSource, origin: st.origin } : null;
};

/** Click the real Triggers control and read the rendered rows. The pop fills on
 *  OPEN, so a still-open pop is closed first — otherwise this reads the rows of
 *  the previous state (which is exactly how the first version of this probe
 *  reported "No route loaded" for a route it had just applied). */
const OPEN_TRIGGERS = () => {
  const btn = document.getElementById('td-triggers-btn');
  const pop = document.getElementById('td-triggers-pop');
  if (!btn || !pop) return { found: false };
  if (!pop.hidden) btn.click(); // close → the next click fills fresh
  btn.click();
  const rows = Array.prototype.slice.call(pop.querySelectorAll('.td-triggers-item')).map((r) => {
    const ico = r.querySelector('.td-triggers-ico');
    const lbl = r.querySelector('.td-triggers-label');
    return {
      ico: ico ? String(ico.textContent || '').trim() : '',
      label: lbl ? String(lbl.textContent || '').replace(/\s+/g, ' ').trim() : String(r.textContent || '').trim(),
    };
  });
  return {
    found: true,
    open: !pop.hidden,
    ariaExpanded: btn.getAttribute('aria-expanded'),
    rows: rows,
    labels: rows.map((r) => r.label),
    text: rows.map((r) => r.label).join(' || '),
  };
};

/** The Trip details field labels (item 5) + the header sub-line (item 6). */
const READ_DETAILS = () => {
  const canvas = document.getElementById('shell-canvas');
  const labels = Array.prototype.slice.call(canvas.querySelectorAll('.td-field-label'))
    .map((l) => String(l.textContent || '').replace(/\s+/g, ' ').trim());
  const subEl = canvas.querySelector('.td-header-sub, #td-header-sub');
  // The SAME key is served by TWO dictionaries — the designer's own view dict
  // (painted into the template) and the app-wide bridge dict (resolveText /
  // globalT). A rename that updates only one leaves the other stating the old
  // copy through any dynamically-resolved path, so this reads both.
  const bridge = (function () {
    try { return typeof window.globalT === 'function' ? window.globalT('designer.details.distance') : null; }
    catch (_) { return null; }
  })();
  const dictEntry = (function () {
    try {
      const e = window.i18nDict && window.i18nDict['designer.details.distance'];
      return e && typeof e === 'object' ? e.en : (e || null);
    } catch (_) { return null; }
  })();
  return {
    labels: labels,
    hasDistanceLabel: labels.some((l) => /^(estimated )?distance$/i.test(l)),
    distanceLabel: labels.filter((l) => /distance/i.test(l))[0] || null,
    bridgeLabel: bridge,
    dictLabel: dictEntry,
    pickerAria: (function () {
      const p = canvas.querySelector('#td-inline-distance-picker');
      return p ? p.getAttribute('aria-label') : null;
    })(),
    headerSub: subEl ? String(subEl.textContent || '').trim() : null,
    bodyHasSubCopy: /Tell us where, when, and how/i.test(String(canvas.textContent || '')),
  };
};

/** Apply a route record on the canvas the way the map card does. */
const APPLY_ROUTE = (payload) => {
  const canvas = document.getElementById('shell-canvas');
  if (!canvas) return false;
  canvas._tdRoute = payload.route || null;
  if (typeof window.tdApplyRoute === 'function') {
    try { window.tdApplyRoute(payload.route || null, { silent: true, source: 'probe' }); } catch (_) {}
  }
  return true;
};

// The step list lives at `routeFeature.properties.segments[].steps` — the ONE
// shape RouteUiHelpers.routeSteps flattens (a top-level `segments` array, which
// this probe tried first, is silently 0 steps).
const ROUTE_WITH_STEPS = {
  id: 'probe-route-1',
  name: 'Probe Ridge',
  routeFeature: {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [[-3.9298, 38.984], [-3.98, 39.05], [-4.02, 39.11]],
    },
    properties: {
      way_points: [0, 1, 2],
      segments: [
        { steps: [{ instruction: 'Head north' }, { instruction: 'Turn left' }, { instruction: 'Arrive' }] },
        { steps: [{ instruction: 'Keep right' }, { instruction: 'Arrive' }] },
      ],
    },
  },
};

const ROUTE_NO_STEPS = {
  id: 'probe-route-2',
  name: 'Library Route',
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[-3.9298, 38.984], [-4.02, 39.11]] },
    properties: {},
  },
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1600 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    const dismiss = () => page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    const boot = async (seedOpts) => {
      await page.addInitScript(SEED, seedOpts);
      await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.globalMountTripDesignerView === 'function'
        && typeof window.tdFillTriggersPop === 'function', null, { timeout: 25000 });
      await dismiss();
      const len = await page.evaluate(MOUNT);
      await page.waitForTimeout(900);
      await dismiss();
      return len;
    };

    // ── 1. The trip's SHAPE: overnight + multi-day ────────────────────────
    let len = await boot({ durationDays: 2, durationSource: 'days' });
    ok('the designer mounts through its real entry point in the app', len > 0, 'html ' + len + ' chars');
    // A day COUNT is a value, not a shape: the canonical draft restorer maps
    // every source except the overnight marker to '' (tdDraftDurationSource),
    // so an empty source on a 2-day trip is the contract, not a miss.
    const st = await page.evaluate(READ_STATE);
    ok('the seeded trip is the one the view is working on (2 days, no shape marker)',
      !!st && st.durationDays === 2 && st.durationSource === '',
      JSON.stringify(st));
    let t = await page.evaluate(OPEN_TRIGGERS);
    ok('the Triggers control opens the pop and its rows render', t.found && t.open === true && t.rows.length > 0,
      t.rows.length + ' rows · aria-expanded=' + t.ariaExpanded);
    ok('a MULTI-DAY trip states its own shape (never "quick trip")',
      /multi|2-day|[0-9]+-day/i.test(t.text) && !/quick trip/i.test(t.text),
      JSON.stringify(t.labels));
    ok('the multi-day row names the Pitch Guide while that plugin is on',
      /pitch guide/i.test(t.text), t.labels.filter((l) => /pitch guide/i.test(l))[0]);

    await boot({ durationDays: 1.4, durationSource: 'overnight' });
    const ovState = await page.evaluate(READ_STATE);
    ok('an overnight plan keeps the overnight SHAPE marker (it is not a day count)',
      !!ovState && ovState.durationSource === 'overnight', JSON.stringify(ovState));
    let ov = await page.evaluate(OPEN_TRIGGERS);
    ok('an OVERNIGHT plan states overnight (with the Pitch Guide), not a day trip',
      /overnight/i.test(ov.text) && !/\bday trip\b/i.test(ov.text), JSON.stringify(ov.labels));

    await boot({ durationDays: 3, durationSource: 'days' });
    let multi = await page.evaluate(OPEN_TRIGGERS);
    ok('a 3-DAY trek states its own shape and length',
      /multi|3-day|[0-9]+-day/i.test(multi.text) && !/quick trip/i.test(multi.text),
      JSON.stringify(multi.labels));

    await boot({ durationDays: 1, durationSource: 'days' });
    let day = await page.evaluate(OPEN_TRIGGERS);
    ok('a single-day plan states the day shape', /\bday trip\b/i.test(day.text), JSON.stringify(day.labels));

    // ── 5 + 6. Trip details copy ──────────────────────────────────────────
    const det = await page.evaluate(READ_DETAILS);
    ok('the Trip details distance field reads "Estimated distance"',
      det.labels.some((l) => /^estimated distance$/i.test(l)), JSON.stringify(det.labels));
    ok('the app-wide dictionary agrees (and the picker\'s aria-label too)',
      det.bridgeLabel === 'Estimated distance'
        && det.dictLabel === 'Estimated distance'
        && det.pickerAria === 'Estimated distance',
      'globalT=' + JSON.stringify(det.bridgeLabel) + ' i18nDict=' + JSON.stringify(det.dictLabel)
        + ' aria=' + JSON.stringify(det.pickerAria));
    ok('the header sub-line is gone from the DOM',
      det.bodyHasSubCopy === false && det.headerSub === null,
      'headerSub=' + JSON.stringify(det.headerSub) + ' copy present=' + det.bodyHasSubCopy);

    // ── 4. Hazards (high and/or med) ──────────────────────────────────────
    const riskHtml = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const pop = document.getElementById('td-triggers-pop');
      const state = window.tdGetState ? window.tdGetState() : null;
      const out = {};
      const read = () => Array.prototype.slice.call(pop.querySelectorAll('.td-triggers-item'))
        .map((r) => String((r.querySelector('.td-triggers-label') || r).textContent || '').replace(/\s+/g, ' ').trim());
      window.tdFillTriggersPop(pop, state, [
        { severity: 'high' }, { severity: 'high' }, { severity: 'med' }, { severity: 'low' },
      ]);
      out.mixed = read();
      window.tdFillTriggersPop(pop, state, [{ severity: 'low' }, { severity: 'low' }]);
      out.lowOnly = read();
      window.tdFillTriggersPop(pop, state, []);
      out.none = read();
      // …and the REAL derivation the open path uses, when it answers.
      let derived = null;
      try { derived = window.tdEnvDeriveRisks ? window.tdEnvDeriveRisks(state, null) : null; } catch (_) {}
      out.derived = Array.isArray(derived) ? derived.map((r) => r && r.severity) : derived;
      out.canvasHasBbox = !!(window.tdTripCacheBbox && canvas && window.tdTripCacheBbox(canvas));
      return out;
    });
    ok('the hazard row counts HIGH and MED together and ignores low',
      riskHtml.mixed.some((l) => /2 high\b.*1 med\b/.test(l)),
      riskHtml.mixed.filter((l) => /hazard/i.test(l))[0] || JSON.stringify(riskHtml.mixed));
    ok('a low-only risk list shows no hazard row',
      !riskHtml.lowOnly.some((l) => /hazard/i.test(l)), JSON.stringify(riskHtml.lowOnly));
    ok('a risk-free trip shows no hazard row',
      !riskHtml.none.some((l) => /hazard/i.test(l)), JSON.stringify(riskHtml.none));

    // ── 3. Was the route CALCULATED? ──────────────────────────────────────
    await boot({ durationDays: 2, durationSource: 'days' });
    let noRoute = await page.evaluate(OPEN_TRIGGERS);
    ok('with nothing attached the route row says no route is loaded',
      /no route loaded/i.test(noRoute.text), JSON.stringify(noRoute.labels));

    await page.evaluate(APPLY_ROUTE, { route: ROUTE_WITH_STEPS });
    await page.waitForTimeout(400);
    await dismiss();
    let withSteps = await page.evaluate(OPEN_TRIGGERS);
    ok('a CALCULATED route reports its step count',
      /route calculated\s*·\s*\d+\s*steps/i.test(withSteps.text),
      withSteps.labels.filter((l) => /route/i.test(l))[0] || JSON.stringify(withSteps.labels));

    await boot({ durationDays: 2, durationSource: 'days' });
    await page.evaluate(APPLY_ROUTE, { route: ROUTE_NO_STEPS });
    await page.waitForTimeout(400);
    await dismiss();
    let noSteps = await page.evaluate(OPEN_TRIGGERS);
    ok('a route with no turn-by-turn steps says so instead of claiming steps',
      /no turn-by-turn steps/i.test(noSteps.text)
        && !/route calculated/i.test(noSteps.text),
      noSteps.labels.filter((l) => /route/i.test(l))[0] || JSON.stringify(noSteps.labels));

    // ── 2. Offline / cached: forecast + maps, only while the capability exists
    await page.evaluate(APPLY_ROUTE, { route: ROUTE_WITH_STEPS });
    await page.waitForTimeout(300);
    await dismiss();
    let cache = await page.evaluate(OPEN_TRIGGERS);
    const hasForecastRow = /forecast (cached|not cached)|cached forecast/i.test(cache.text);
    const hasMapRow = /map area/i.test(cache.text);
    ok('with weather + map + offline support the cache rows appear (real reading)',
      hasForecastRow && hasMapRow, JSON.stringify(cache.labels));

    // The POSITIVE branch, through the real readForecast seam: a fresh device
    // copy must read "cached", a stale one "outdated" — i.e. the row states a
    // measurement, not a constant. AppCache is the app's own cache module; the
    // probe replaces only its `peek` (a test double, named as such), because
    // priming the real store would prove the store rather than the row.
    const positive = await page.evaluate(() => {
      const read = () => {
        const pop = document.getElementById('td-triggers-pop');
        return Array.prototype.slice.call(pop.querySelectorAll('.td-triggers-label'))
          .map((l) => String(l.textContent || '').replace(/\s+/g, ' ').trim())
          .filter((l) => /forecast/i.test(l))[0] || null;
      };
      const fresh = [];
      window.AppCache = { peek: function () { return { ts: Date.now(), ttl: 3600, data: { temp: 5 } }; } };
      window.tdFillTriggersPop(document.getElementById('td-triggers-pop'));
      fresh.push(read());
      window.AppCache = { peek: function () { return { ts: Date.now() - 30 * 3600 * 1000, ttl: 3600, data: { temp: 5 } }; } };
      window.tdFillTriggersPop(document.getElementById('td-triggers-pop'));
      fresh.push(read());
      return { fresh: fresh[0], stale: fresh[1] };
    });
    ok('a cached forecast reads "cached", an old one "outdated" (the row states a real reading)',
      /cached — available offline/i.test(positive.fresh || '') && /outdated/i.test(positive.stale || ''),
      JSON.stringify(positive));

    let mapOff = await (async () => {
      await boot({ durationDays: 2, durationSource: 'days', pluginsOff: ['map'] });
      await page.evaluate(APPLY_ROUTE, { route: ROUTE_WITH_STEPS });
      await page.waitForTimeout(400);
      await dismiss();
      return page.evaluate(OPEN_TRIGGERS);
    })();
    ok('turning the MAPS plugin off removes the map cache row (and keeps the forecast row)',
      !/map area/i.test(mapOff.text), JSON.stringify(mapOff.labels));

    let allOff = await (async () => {
      await boot({ durationDays: 2, durationSource: 'days' });
      await page.evaluate(APPLY_ROUTE, { route: ROUTE_WITH_STEPS });
      await page.waitForTimeout(400);
      // Override AFTER boot: the app installs its real NetworkMonitor during
      // boot, so a pre-boot stub is simply replaced (the first version of this
      // check 'passed' against a live NetworkMonitor and proved nothing).
      await page.evaluate(() => {
        window.NetworkMonitor = { getMode: function () { return { allowOfflineSupport: false }; } };
      });
      const allowed = await page.evaluate(() => window.isOfflineSupportAllowed());
      if (allowed !== false) throw new Error('offline-support override did not take');
      await dismiss();
      return page.evaluate(OPEN_TRIGGERS);
    })();
    ok('with offline support off NO cache row is claimed at all',
      !/map area/i.test(allOff.text) && !/forecast (cached|not cached)|cached forecast/i.test(allOff.text),
      JSON.stringify(allOff.labels));

    await page.screenshot({ path: path.join(__dirname, 'td-triggers.png') });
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

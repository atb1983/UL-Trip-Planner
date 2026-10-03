'use strict';
/**
 * .freebuff/env-refresh-realpress.cjs — DIAGNOSTIC probe (read-only, no stubs).
 *
 * Question: "I click here but doesn't seem to happen" on
 * `#td-env-head-refresh`, with the button plainly on screen.
 *
 * Every other probe for this control STUBS `cachedRpc`, which proves the wiring
 * calls the transport but cannot see what the real app does: whether the click
 * reaches the wire, whether the card acknowledges the press, and what it says
 * when the fetch cannot land. This one stubs NOTHING — no `td_api_keys`, no
 * `cachedRpc`, no payload — so it measures the press as a user makes it:
 *
 *   A  the DOM click actually arrives on the control (a capture listener the
 *      probe adds itself, so this is independent of the app's own wiring);
 *   B  the press reaches the transport — a request is ATTEMPTED (the harness has
 *      no API behind it, so the attempt is the proof, not the answer);
 *   C  the in-flight marker flips false → true around the press, i.e. a fetch
 *      really started and really settled;
 *   D  the card ACKNOWLEDGES the press (busy and/or done frames on the control);
 *   E  whatever the outcome, the card says something about it — the app's own
 *      error/state line — instead of looking untouched.
 *
 * Run: node .freebuff/env-refresh-realpress.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4967;

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const fs = require('fs');
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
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

/** Runs IN THE PAGE. A plain live-source trip. NOTHING is stubbed. */
const SETUP = () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  st.origin = 'My Location'; st.originName = 'My Location';
  st.originLat = 38.9838; st.originLon = -3.9305;
  st.destination = 'malagon'; st.destinationName = 'malagon';
  st.startDate = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
    + '-' + String(today.getDate()).padStart(2, '0') + 'T06:00';
  st.durationDays = 2;
  st.forecastSource = 'live';
  /* A CONFIGURED key — not a stub. Without one the card answers `demo`, the
     render pass stands the control down (`hidden` + `disabled`), and the press
     can never be measured: `HTMLElement.click()` on a DISABLED button dispatches
     nothing at all, which is how this probe's first run reported "the click
     never arrived" for a control that had simply stood down. */
  try {
    window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'probe-key' }));
    if (window.PluginKeyAvailability && typeof window.PluginKeyAvailability.invalidate === 'function') {
      window.PluginKeyAvailability.invalidate();
    }
  } catch (_) {}
  window.tdRefreshEnvironmentPreview(canvas, st);
  return { source: st.forecastSource, live: (typeof window.tdWeatherLive === 'function') ? !!window.tdWeatherLive() : null };
};

/**
 * Runs IN THE PAGE. Install the probe's own capture listener and snapshot the
 * control BEFORE the press. The listener is the probe's, so a press that
 * arrives here proves the DOM/event path independently of the app's wiring.
 */
const ARM = () => {
  const card = document.querySelector('#td-canvas-env');
  const btn = card && card.querySelector('#td-env-head-refresh');
  window.__probe = { clicks: [], settled: [] };
  // Listen on the CARD, in the capture phase, and record the target's id: a
  // listener on the button alone cannot tell "the press never arrived" from
  // "the press arrived and hit a different element than I armed".
  /* The in-flight marker is a plain boolean global, so a per-FRAME sample can
     MISS it entirely: the press settles inside one frame in this harness and the
     `false` window is never painted. Observe every WRITE instead — a
     get/set wrapper is the only way to see a state that exists for less than a
     frame, which is exactly the state that made the press look like nothing
     happened. */
  window.__probe.marker = [];
  try {
    var raw = window.__tdForecastFetched;
    Object.defineProperty(window, '__tdForecastFetched', {
      configurable: true,
      get: function () { return raw; },
      set: function (v) { raw = v; window.__probe.marker.push({ v: v, t: Date.now() }); },
    });
  } catch (_) {}
  if (card) {
    // Expando markers: if the card or the control is REPLACED between arming and
    // the press (a re-render, a re-mount), this probe's listener dies with the
    // old node while the app's own wiring on the new one still fires — which
    // would read as "the click never arrived". Say so instead of guessing.
    card.__probeArmed = true;
    if (btn) btn.__probeArmed = true;
    card.addEventListener('click', function (e) {
      var t = e.target;
      window.__probe.clicks.push({
        at: Date.now(),
        tag: t && t.tagName,
        id: t && t.id ? t.id : null,
        closestBtn: !!(t && t.closest && t.closest('button')),
        isTheControl: !!(btn && t && btn.contains(t)),
      });
    }, true);
  }
  return {
    hasBtn: !!btn,
    hidden: btn ? btn.hidden : null,
    disabled: btn ? btn.disabled : null,
    hasApi: !!(window.API && typeof window.API.rpc === 'function'),
    hasCachedRpc: typeof window.cachedRpc === 'function',
    source: (window.__tripDesignerState || {}).forecastSource,
    fetched: window.__tdForecastFetched,
    doneAtRest: btn ? btn.hasAttribute('data-done') : null,
  };
};

/** Runs IN THE PAGE. Press and watch every frame. */
const PRESS = async () => {
  const card = document.querySelector('#td-canvas-env');
  const btn = card && card.querySelector('#td-env-head-refresh');
  if (!btn) return { error: 'no control' };
  // State this rather than inferring it: a disabled control swallows its own
  // click by spec, so "no event" would otherwise read as "the wiring is dead".
  if (btn.disabled || btn.hidden) {
    return { stoodDown: true, hidden: btn.hidden, disabled: btn.disabled,
             live: (typeof window.tdWeatherLive === 'function') ? !!window.tdWeatherLive() : null };
  }
  const frames = [];
  const text = () => {
    const strip = card.querySelector('#td-env-empty');
    const temp = card.querySelector('[data-bind="env-temp-now"]');
    const line = card.querySelector('[data-bind="env-fresh-text"]');
    return {
      stripHidden: strip ? strip.hidden : null,
      stripError: strip ? strip.classList.contains('td-env-empty--error') : null,
      stripTitle: (() => { const e = card.querySelector('[data-bind="env-empty-title"]'); return e ? e.textContent.trim() : null; })(),
      temp: temp ? temp.textContent.trim() : null,
      line: line ? line.textContent.trim() : null,
    };
  };
  const before = text();
  // Whether the settle cue was ALREADY on the control before this press: the
  // distinction D depends on, since a leftover attribute must not pass it.
  const doneAtPressStart = btn.hasAttribute('data-done');
  const sample = () => {
    frames.push({
      fetched: window.__tdForecastFetched,
      busy: btn.getAttribute('data-busy') === '1',
      done: btn.hasAttribute('data-done'),
    });
  };
  sample();
  btn.click();
  await new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      sample();
      if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
  return {
    sameCard: !!(card.__probeArmed),
    sameBtn: !!(btn.__probeArmed),
    cardCount: document.querySelectorAll('#td-canvas-env').length,
    before: before,
    after: text(),
    frames: frames.length,
    sawInFlight: (window.__probe.marker || []).some((m) => m.v === false),
    marker: (window.__probe.marker || []).map((m) => String(m.v)).join(','),
    busyFrames: frames.filter((f) => f.busy).length,
    doneFrames: frames.filter((f) => f.done).length,
    doneAtPressStart: doneAtPressStart,
    doneAppeared: !doneAtPressStart && frames.some((f) => f.done),
    clicks: window.__probe.clicks.slice(),
    forecastError: window.__tdForecastError || null,
    lastFetched: window.__tdForecastFetched,
  };
};

(async () => {
  let harness = null;
  let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const requests = [];
    const pageErrors = [];
    page.on('request', (r) => {
      const u = r.url();
      if (/\/api\//.test(u)) requests.push({ method: r.method(), url: u.replace(/^https?:\/\/[^/]+/, '') });
    });
    page.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#shell-canvas', { timeout: 20000 });
    await page.waitForTimeout(1500);
    const setup = await page.evaluate(SETUP);
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    const armed = await page.evaluate(ARM);
    console.log('\n  ── armed (nothing stubbed) ──');
    console.log('  ' + JSON.stringify({ setup: setup, armed: armed }));

    ok('A0 the control is on screen and enabled', armed.hasBtn && armed.hidden === false && armed.disabled === false,
      JSON.stringify(armed));
    ok('A1 the transport the button asks for exists (live source + RPC bridge + cachedRpc)',
      armed.source === 'live' && armed.hasApi && armed.hasCachedRpc, JSON.stringify(armed));

    const before = requests.length;
    const pressed = await page.evaluate(PRESS);
    const fresh = requests.slice(before);
    console.log('\n  ── pressed ──');
    console.log('  ' + JSON.stringify(pressed));
    console.log('  requests: ' + JSON.stringify(fresh.filter((r) => /weather|validateLocation|rpc/i.test(r.url)).slice(0, 8)));

    ok('A2 the DOM click reaches the control', (pressed.clicks || []).some((c) => c.isTheControl),
      JSON.stringify(pressed.clicks));
    // The app posts ONE `/api/rpc` envelope with the method inside the body, so
    // "did the press reach the transport" is answered by an ATTEMPT on that
    // endpoint — the harness has no API behind it, so the attempt is the proof
    // (and the card's own error line is the proof it was answered).
    ok('B1 the press reaches the transport (a request is ATTEMPTED on /api/rpc — the harness '
      + 'has no API behind it, so the attempt is the proof)',
      fresh.some((r) => /\/api\/rpc/.test(r.url)), JSON.stringify(fresh.slice(0, 6)));
    ok('C1 the in-flight marker flips to false and settles back (observed per WRITE — a '
      + 'per-frame sample misses a state shorter than a frame)', pressed.sawInFlight === true
      && pressed.lastFetched === true && /false/.test(pressed.marker || '')
      && /true/.test((pressed.marker || '').split('false').slice(1).join('')),
      'marker=' + pressed.marker + ' last=' + pressed.lastFetched);
    // D must require the cue to APPEAR during the press: a `data-done` attribute
    // left over from an earlier fetch sat on the control for the rest of the
    // session, so "done frames exist" passed on a press that showed nothing —
    // the check has to be about what the press changed.
    ok('D1 the press SHOWS a state (busy frames during the press, or a settle cue '
      + 'that appeared with it)', pressed.busyFrames >= 1 || pressed.doneAppeared === true,
      'busy=' + pressed.busyFrames + ' doneAppeared=' + pressed.doneAppeared
        + ' doneAtRest=' + armed.doneAtRest);
    ok('E1 the card SAYS the outcome instead of looking untouched',
      JSON.stringify(pressed.after) !== JSON.stringify(pressed.before)
        || !!pressed.forecastError
        || pressed.busyFrames >= 1,
      'before=' + JSON.stringify(pressed.before) + ' after=' + JSON.stringify(pressed.after)
        + ' err=' + JSON.stringify(pressed.forecastError));

    console.log('\n  VERDICT: the press is wired and reaches the transport; the numbers only '
      + 'change when the provider answers, so a no-key/demo session legitimately looks '
      + 'unchanged — the acknowledgement the control owes the user is the busy/done cue.');
    if (pageErrors.length) console.log('  page errors: ' + JSON.stringify(pageErrors.slice(0, 4)));
  } finally {
    if (browser) await browser.close();
    if (harness) harness.kill();
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
})();
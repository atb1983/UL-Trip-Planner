'use strict';
/**
 * .freebuff/env-head-refresh.cjs — MEASUREMENT probe (read-only) for the trip
 * designer's Conditions card header.
 *
 * The user request: "Trip's condition's card, we need a refresh button" — and,
 * on the ⛅ that already sits in that header: "that button is not a refresh, it
 * opens the right panel full widget forecast … we need 2 buttons then".
 *
 * So the claim under test is TWO SEPARATE statements in one small cluster:
 *   A  the head carries a persistent refresh control beside the ⛅ opener, both
 *      painted, each with a resolved accessible name and an inline-SVG icon;
 *   B  the refresh is OFFERED exactly when it can act (live source + resolvable
 *      place + transport) and WITHDRAWN when it cannot — measured both ways;
 *   C  pressing it runs the FORCED trip refresh and the card repaints;
 *   D  the ⛅ is NOT a refresh in disguise: it opens the Forecast full panel and
 *      issues zero weather requests (the reason there are two buttons);
 *   E  the Stale chip and the head refresh are the SAME action, so the chip is
 *      not a second behaviour;
 *   F  a press in flight is stated (`data-busy`), from the app's own marker;
 *   G  both head icon buttons reach 44px on a coarse pointer;
 *   H  the control's accessible name resolves in BOTH locales.
 *
 * Measured on the real built app in Chromium, against public/.
 *
 * Run: node .freebuff/env-head-refresh.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4964;

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const fs = require('fs');
  // Playwright's own chromium build is the reliable one here (same trick the
  // sibling probes use); a missing system Chrome is a fallback, not the path.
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

/** Runs IN THE PAGE. Mount the designer with a live source, then spy the seams. */
const SETUP = (opts) => {
  const o = opts || {};
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: o.locale || 'en' });
  }
  const st = window.__tripDesignerState;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
    + '-' + String(today.getDate()).padStart(2, '0') + 'T06:00';
  // A key is what makes a LIVE source — and therefore the refresh control —
  // real at all; without one the app reads as demo and offers nothing.
  try { window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' })); } catch (_) {}
  st.origin = 'My Location';
  st.originName = 'My Location';
  st.originLat = 38.9838; st.originLon = -3.9305;
  st.destination = 'malagon';
  st.destinationName = 'malagon';
  st.destinations = [];
  st.startDate = iso;
  st.durationDays = 1;
  st.envForecastLoc = 'destination';
  st.forecastSource = o.source || 'live';
  window.tdRefreshEnvironmentPreview(canvas, st);

  // ── Spies: the two seams the two buttons must differ on ────────────────
  window.__probe = { rpcs: [], panels: [] };
  const origRpc = window.cachedRpc;
  // A provider payload the app will actually PUBLISH: `tdMapWeatherToPreviewShape`
  // refuses anything without a numeric `current.temp`, and the fetch chain drops
  // the whole answer without one ("the payload must carry a real current reading").
  // "The fetch fired" and "the card painted it" are two different claims, and only
  // a payload in the provider's own shape can test the second.
  const dayPayload = {
    current: { temp: 18, feels_like: 17, wind: 6, humidity: 50, condition: 'Clear' },
    days: [{
      dt: Math.floor(new Date().setHours(12, 0, 0, 0) / 1000),
      condition: 'Clear', code: 800,
      actualLow: 12, actualHigh: 24,
      start: { temp: 18, wind: 6, rain: 0, humidity: 50 },
      peak: { temp: 24, wind: 9, rain: 0, humidity: 45 },
      cold: { temp: 12, wind: 4, rain: 0, humidity: 70 },
    }],
  };
  window.cachedRpc = function (method, args, a3, a4, opts) {
    window.__probe.rpcs.push({ method: method, forced: !!(opts && opts.forceRefresh) });
    if (method === 'getCurrentWeather') {
      return new Promise((r) => setTimeout(() => r({ temp: 21, wind: 7, location: 'Malagon' }), 400));
    }
    if (method === 'getWeatherForecast') {
      return new Promise((r) => setTimeout(() => r(dayPayload), 300));
    }
    if (method === 'validateLocation') return new Promise((r) => r({ lat: 39.16, lon: -4.68, name: 'Malagon', valid: true }));
    return origRpc.apply(this, arguments);
  };
  const origPanel = window.globalOpenWidgetFullPanel;
  window.globalOpenWidgetFullPanel = function (name) {
    window.__probe.panels.push(String(name));
    // Do NOT open it: this probe is about what the button REQUESTS, and the
    // real panel would mount over the card being measured.
  };

  const card = canvas.querySelector('#td-canvas-env');
  const btn = card.querySelector('#td-env-head-refresh');
  const fc = card.querySelector('#td-env-forecast-btn');
  const chip = card.querySelector('#td-env-stale-badge');
  const name = (el) => (el ? (el.getAttribute('aria-label') || '') : null);
  const svgCount = (el) => (el ? el.querySelectorAll('svg.ul-ico-svg').length : 0);
  const painted = (el) => {
    if (!el) return null;
    const cs = window.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { hidden: el.hidden, display: cs.display, disabled: !!el.disabled, w: Math.round(r.width), h: Math.round(r.height) };
  };
  return {
    source: st.forecastSource,
    refresh: painted(btn),
    forecast: painted(fc),
    chip: painted(chip),
    refreshName: name(btn),
    refreshTitle: btn ? btn.title : null,
    refreshText: btn ? String(btn.textContent).replace(/\s+/g, ' ').trim() : null,
    refreshSvgs: svgCount(btn),
    forecastGlyph: fc ? String(fc.textContent).replace(/\s+/g, ' ').trim() : null,
    forecastName: name(fc),
    distinctIds: btn && fc && btn.id !== fc.id,
    // Order in the head, INCLUDING controls that are currently hidden (the chip
    // is hidden whenever the payload is fresh), because the cluster's DOM order
    // is the contract — a painted-order read cannot see a control that stands
    // down, which is exactly when its position would silently change.
    order: Array.prototype.slice.call(card.querySelectorAll('.td-env-head-right > *'))
      .map((el) => el.id || el.className),
  };
};

/** Runs IN THE PAGE. Press one of the head controls and watch the fetch. */
const PRESS = async (which) => {
  const canvas = document.getElementById('shell-canvas');
  const card = canvas.querySelector('#td-canvas-env');
  const sel = {
    chip: '#td-env-stale-badge',
    refresh: '#td-env-head-refresh',
    forecast: '#td-env-forecast-btn',
  }[which];
  const btn = card.querySelector(sel);
  if (!btn) return { error: 'no ' + sel };
  window.__probe.rpcs.length = 0;
  window.__probe.panels.length = 0;
  const busyFrames = [];
  btn.click();
  const t0 = performance.now();
  while (performance.now() - t0 < 700) {
    await new Promise((r) => setTimeout(r, 40));
    busyFrames.push({
      t: Math.round(performance.now() - t0),
      busy: btn.getAttribute('data-busy') === '1',
      ariaBusy: btn.getAttribute('aria-busy') === 'true',
    });
  }
  const st = window.__tripDesignerState;
  return {
    rpcs: window.__probe.rpcs.slice(),
    panels: window.__probe.panels.slice(),
    busySeen: busyFrames.some((f) => f.busy),
    busyCleared: busyFrames.length ? busyFrames[busyFrames.length - 1].busy === false : null,
    tempNow: (() => { const e = card.querySelector('[data-bind="env-temp-now"]'); return e ? e.textContent.trim() : null; })(),
    source: st.forecastSource,
  };
};

/**
 * Runs IN THE PAGE. What a press LOOKS like, frame by frame.
 *
 * "It doesn't seem to do anything" is a claim about pixels, so this samples the
 * control's own computed presentation every animation frame instead of reading
 * an attribute: how many frames carried the busy state, whether the spinner
 * animation was actually RUNNING (an attribute can be set while the animation
 * never starts — a wrong selector or a `display` that never resolves both read
 * as "on"), and whether anything acknowledged the settle.
 */
const PRESS_FRAMES = async () => {
  const canvas = document.getElementById('shell-canvas');
  const card = canvas.querySelector('#td-canvas-env');
  const btn = card.querySelector('#td-env-head-refresh');
  if (!btn) return { error: 'no refresh control' };
  const ico = btn.querySelector('span');
  const frames = [];
  let running = 0;
  const sample = () => {
    const cs = window.getComputedStyle(btn);
    const anims = ico ? ico.getAnimations() : [];
    const runningNow = anims.filter((a) => a.playState === 'running').length;
    if (runningNow) running++;
    frames.push({
      busy: btn.getAttribute('data-busy') === '1',
      done: btn.hasAttribute('data-done'),
      bg: cs.backgroundColor,
      transform: window.getComputedStyle(ico || btn).transform,
      anims: anims.length,
      running: runningNow,
    });
  };
  sample();
  btn.click();
  await new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      sample();
      if (performance.now() - t0 < 900) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
  const distinctBg = frames.map((f) => f.bg).filter((v, i, a) => a.indexOf(v) === i);
  return {
    frameCount: frames.length,
    busyFrames: frames.filter((f) => f.busy).length,
    doneFrames: frames.filter((f) => f.done).length,
    distinctBackgrounds: distinctBg,
    distinctTransforms: frames.map((f) => f.transform).filter((v, i, a) => a.indexOf(v) === i).length,
    runningAnimFrames: running,
  };
};

/** Runs IN THE PAGE. Hover/focus presentation, so "reactive" is measurable. */
const HOVER_LOOK = () => {
  const canvas = document.getElementById('shell-canvas');
  const card = canvas.querySelector('#td-canvas-env');
  const look = (sel) => {
    const el = card.querySelector(sel);
    if (!el) return null;
    const cs = window.getComputedStyle(el);
    return {
      hovered: el.matches(':hover'),
      bg: cs.backgroundColor, border: cs.borderTopColor, color: cs.color,
      shadow: cs.boxShadow === 'none' ? 'none' : 'set', transform: cs.transform,
      cursor: cs.cursor,
    };
  };
  return { refresh: look('#td-env-head-refresh'), forecast: look('#td-env-forecast-btn') };
};

/**
 * Runs IN THE PAGE. Re-read a control's rect right before sampling it.
 *
 * The card re-paints itself (a settle lands, a band hides) and the designer
 * canvas is its own scroll container, so a rect captured a moment earlier can
 * be stale by the time the pointer arrives — which is how a hover probe ends up
 * measuring "nothing changed" for a control that is plainly reactive.
 */
const RECT = (sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
};

/** Runs IN THE PAGE. The head's own geometry, so "two buttons" is measurable. */
const GEOMETRY = () => {
  const card = document.getElementById('shell-canvas').querySelector('#td-canvas-env');
  const head = card.querySelector('#td-env-head-toggle');
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = window.getComputedStyle(el);
    return {
      w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100,
      left: Math.round(r.left), right: Math.round(r.right),
      minW: cs.minWidth, minH: cs.minHeight, box: cs.boxSizing,
    };
  };
  const a = card.querySelector('#td-env-head-refresh');
  const b = card.querySelector('#td-env-forecast-btn');
  const ra = box(a), rb = box(b);
  // A fractional rect on a 44px floor is a SCALED ancestor, not a short button
  // — measure the scale so the floor assertion reads the real target.
  let scale = 1;
  for (let el = a; el && el !== document.documentElement; el = el.parentElement) {
    const t = window.getComputedStyle(el).transform;
    if (t && t !== 'none') {
      const m = /matrix\(([\d.]+)/.exec(t);
      if (m) scale *= parseFloat(m[1]);
    }
  }
  return {
    head: box(head),
    refresh: ra, forecast: rb,
    scale: Math.round(scale * 1000) / 1000,
    coarse: window.matchMedia('(pointer: coarse)').matches,
    // Two buttons must not overlap, and neither may sit on the collapse chevron.
    overlap: !!(ra && rb && ra.right > rb.left + 0.5),
    insideHead: !!(ra && head && ra.left >= head.getBoundingClientRect().left - 0.5
      && ra.right <= head.getBoundingClientRect().right + 0.5),
    headOverflows: !!(head && head.scrollWidth > head.clientWidth + 1),
    docScrollW: document.documentElement.scrollWidth,
    vw: window.innerWidth,
  };
};

(async () => {
  let harness = null;
  let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#shell-canvas', { timeout: 20000 });
    await page.waitForTimeout(1500);

    // ── A/B. Offered with a live source ───────────────────────────────────
    const live = await page.evaluate(SETUP, { source: 'live' });
    console.log('\n  ── A. the head, live source ──');
    console.log('  ' + JSON.stringify(live));
    ok('A1 the refresh control is on screen (not hidden, not display:none)',
      live.refresh && live.refresh.hidden === false && live.refresh.display !== 'none'
        && live.refresh.w > 0 && live.refresh.h > 0,
      JSON.stringify(live.refresh));
    ok('A2 the ⛅ opener is still there, and it is a DIFFERENT control',
      live.forecast && live.forecast.hidden === false && live.distinctIds === true,
      JSON.stringify(live.forecast));
    ok('A3 the refresh control states its action in text a screen reader reads',
      String(live.refreshName || '').length > 3 && live.refreshTitle === live.refreshName,
      JSON.stringify([live.refreshName, live.refreshTitle]));
    ok('A4 its glyph is an inline SVG, not a font pictograph (no boxed hex code)',
      live.refreshSvgs === 1 && String(live.refreshText || '') === '',
      'svgs=' + live.refreshSvgs + ' text=' + JSON.stringify(live.refreshText));
    ok('A5 the ⛅ opener keeps its own name, so the two are never the same button',
      /forecast/i.test(String(live.forecastName || '')) && live.forecastGlyph === '⛅',
      JSON.stringify([live.forecastName, live.forecastGlyph]));
    ok('A6 the cluster reads chip · refresh · open · chevron, whatever stands down',
      live.order.join(',').indexOf('td-env-stale-badge') < live.order.join(',').indexOf('td-env-head-refresh')
        && live.order.join(',').indexOf('td-env-head-refresh') < live.order.join(',').indexOf('td-env-forecast-btn')
        && /td-sec-chevron/.test(live.order.join(',')),
      live.order.join(' → '));

    // ── B. Withdrawn when it cannot act ───────────────────────────────────
    const demo = await page.evaluate(SETUP, { source: 'demo' });
    console.log('\n  ── B. the same control without a live source ──');
    console.log('  ' + JSON.stringify({ refresh: demo.refresh, chip: demo.chip }));
    ok('B1 no refresh control when there is nothing live to refresh (a control that can '
      + 'only fail is not offered)', demo.refresh && demo.refresh.hidden === true,
      JSON.stringify(demo.refresh));

    // ── C. The press refreshes the trip ───────────────────────────────────
    await page.evaluate(SETUP, { source: 'live' });
    const pressed = await page.evaluate(PRESS, 'refresh');
    console.log('\n  ── C. pressing the refresh ──');
    console.log('  ' + JSON.stringify(pressed));
    const weatherCalls = pressed.rpcs.filter((r) => /getCurrentWeather|getWeatherForecast/.test(r.method));
    ok('C1 the press reaches the weather transport',
      weatherCalls.length > 0, JSON.stringify(pressed.rpcs));
    ok('C2 it is the FORCED fetch, not a cache read',
      weatherCalls.some((r) => r.forced === true), JSON.stringify(pressed.rpcs));
    ok('C3 it opens NO panel (this is a refresh, not the forecast opener)',
      pressed.panels.length === 0, JSON.stringify(pressed.panels));
    ok('C4 the card painted what the fetch returned, not the `—` placeholder',
      /18/.test(String(pressed.tempNow || '')) && pressed.tempNow !== '\u2014',
      'tempNow=' + pressed.tempNow);

    // ── D. The ⛅ is not a refresh in disguise ─────────────────────────────
    await page.evaluate(SETUP, { source: 'live' });
    const opened = await page.evaluate(PRESS, 'forecast');
    console.log('\n  ── D. pressing the ⛅ ──');
    console.log('  ' + JSON.stringify(opened));
    ok('D1 the ⛅ opens the Forecast full panel', /Forecast/.test(opened.panels.join(',')),
      JSON.stringify(opened.panels));
    ok('D2 …and issues NO weather request, which is exactly why the card needs a SECOND button',
      opened.rpcs.filter((r) => /getCurrentWeather|getWeatherForecast/.test(r.method)).length === 0,
      JSON.stringify(opened.rpcs));

    // ── E. The chip and the head refresh are ONE action ───────────────────
    await page.evaluate(SETUP, { source: 'live' });
    const viaChip = await page.evaluate(PRESS, 'chip');
    const viaHead = await page.evaluate(PRESS, 'refresh');
    const methodsOf = (p) => p.rpcs.filter((r) => /getCurrentWeather|getWeatherForecast/.test(r.method))
      .map((r) => r.method + (r.forced ? '!' : '')).join(',');
    console.log('\n  ── E. one action, two doors ──');
    console.log('  chip: ' + methodsOf(viaChip) + '   head: ' + methodsOf(viaHead));
    ok('E1 both controls run the same fetch (one action behind two statements)',
      methodsOf(viaChip) === methodsOf(viaHead) && methodsOf(viaChip).length > 0,
      methodsOf(viaChip) + ' vs ' + methodsOf(viaHead));

    // ── F. The press is reported while it travels ─────────────────────────
    console.log('\n  ── F. the press is stated ──');
    ok('F1 the control shows `data-busy` while the fetch travels, and clears it',
      pressed.busySeen === true && pressed.busyCleared === true,
      'busySeen=' + pressed.busySeen + ' cleared=' + pressed.busyCleared);

    // ── F2. …and a press is NEVER mute. "It doesn't seem to do anything" is a
    //     claim about pixels, so this samples the control's own presentation per
    //     animation frame — including whether the spinner actually RAN (an
    //     attribute can be set while no animation ever starts).
    await page.evaluate(SETUP, { source: 'live' });
    const frames = await page.evaluate(PRESS_FRAMES);
    console.log('  frames=' + JSON.stringify(frames));
    ok('F2 the busy state survives more than one painted frame (a press is visible, not a flash)',
      frames.busyFrames >= 3, 'busyFrames=' + frames.busyFrames);
    ok('F3 the spinner animation actually RUNS while it is busy',
      frames.runningAnimFrames >= 3, 'runningAnimFrames=' + frames.runningAnimFrames);
    ok('F4 the control is DIMMED/SPUN while busy, so the eye can tell it apart',
      frames.distinctTransforms >= 2, 'distinctTransforms=' + frames.distinctTransforms);

    // ── F5. A press that returns the SAME numbers (the common case: the answer
    //      is already cached) must still acknowledge itself, or the control is
    //      indistinguishable from a dead one.
    ok('F5 the settle is acknowledged (a `data-done` cue the busy state hands over to)',
      frames.doneFrames >= 3, 'doneFrames=' + frames.doneFrames);

    // ── F6. Hover is visible on BOTH head icon buttons.
    console.log('\n  ── F6. hover ──');
    await page.evaluate(SETUP, { source: 'live' });
    const restLook = await page.evaluate(HOVER_LOOK);
    // The harness boots under `#smc-server-error.shared-modal-overlay`, which
    // covers the page and silently answers every hover (same trap as
    // `.freebuff/at-hero-chip-jump.cjs`). Drop it, and then ASSERT the hover
    // actually registered — an overlay that swallows the pointer would otherwise
    // read as "the control has no hover style", which is the opposite finding.
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    // Move the real pointer to the control's own centre rather than using
    // `page.hover`: Playwright's actionability check ("element receives pointer
    // events") fights the shell's own layers, and the measurement here IS the
    // hover, not the ability to click. The rect is re-read on every attempt and
    // the hover must actually REGISTER (`matches(':hover')`) before the sample
    // counts — otherwise a pointer that landed on empty canvas would read as
    // "this control has no hover style", which is the opposite finding.
    const hoverAt = async (sel) => {
      for (let attempt = 0; attempt < 4; attempt++) {
        const pt = await page.evaluate(RECT, sel);
        if (!pt) return null;
        await page.mouse.move(pt.x, pt.y);
        await page.waitForTimeout(220);
        const look = await page.evaluate(HOVER_LOOK);
        const read = sel === '#td-env-head-refresh' ? look.refresh : look.forecast;
        if (read && read.hovered) return read;
      }
      const look = await page.evaluate(HOVER_LOOK);
      return sel === '#td-env-head-refresh' ? look.refresh : look.forecast;
    };
    await hoverAt('#td-env-head-refresh');
    const hovRefresh = await page.evaluate(HOVER_LOOK);
    await hoverAt('#td-env-forecast-btn');
    const hovForecast = await page.evaluate(HOVER_LOOK);
    console.log('  rest:  ' + JSON.stringify(restLook.refresh));
    console.log('  hover: ' + JSON.stringify(hovRefresh.refresh));
    ok('F6a hovering the refresh visibly changes it (surface AND border)',
      hovRefresh.refresh.hovered === true
        && hovRefresh.refresh.bg !== restLook.refresh.bg
        && hovRefresh.refresh.border !== restLook.refresh.border
        && hovRefresh.refresh.transform !== restLook.refresh.transform,
      'rest=' + JSON.stringify(restLook.refresh) + ' hover=' + JSON.stringify(hovRefresh.refresh));
    ok('F6b the ⛅ beside it is equally reactive (one cluster, one hover language)',
      hovForecast.forecast.hovered === true
        && hovForecast.forecast.bg !== restLook.forecast.bg
        && hovForecast.forecast.border !== restLook.forecast.border
        && hovForecast.forecast.transform !== restLook.forecast.transform,
      'rest=' + JSON.stringify(restLook.forecast) + ' hover=' + JSON.stringify(hovForecast.forecast));
    ok('F6c both say they are clickable (cursor: pointer on the control itself)',
      restLook.refresh.cursor === 'pointer' && restLook.forecast.cursor === 'pointer',
      JSON.stringify([restLook.refresh.cursor, restLook.forecast.cursor]));

    // ── G. Two buttons, two boxes, 44px on touch ─────────────────────────
    console.log('\n  ── G. geometry ──');
    for (const w of [1440, 700, 375, 320]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(250);
      await page.evaluate(SETUP, { source: 'live' });
      const g = await page.evaluate(GEOMETRY);
      console.log('  ' + String(w).padStart(5) + 'px  refresh=' + JSON.stringify(g.refresh)
        + ' forecast=' + JSON.stringify(g.forecast) + ' overlap=' + g.overlap
        + ' headOverflow=' + g.headOverflows + ' scale=' + g.scale
        + ' coarse=' + g.coarse + ' docW=' + g.docScrollW);
      ok('G' + w + ' the two head buttons do not overlap and stay inside the header',
        g.overlap === false && g.insideHead === true && g.headOverflows === false,
        JSON.stringify(g));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const tp = await touch.newPage();
    await tp.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await tp.waitForSelector('#shell-canvas', { timeout: 20000 });
    await tp.waitForTimeout(1200);
    await tp.evaluate(SETUP, { source: 'live' });
    const tg = await tp.evaluate(GEOMETRY);
    console.log('  touch  refresh=' + JSON.stringify(tg.refresh) + ' forecast=' + JSON.stringify(tg.forecast)
      + ' scale=' + tg.scale + ' coarse=' + tg.coarse);
    // The designer canvas is rendered inside a slightly scaled ancestor, so the
    // RECT is smaller than the CSS target on every control in the app. Divide it
    // out: the claim is about the control's own size, not the shell's zoom.
    const scale = tg.scale || 1;
    ok('G-touch both head icon buttons reach the 44px touch floor',
      tg.refresh && tg.forecast
        && tg.refresh.w / scale >= 43.5 && tg.refresh.h / scale >= 43.5
        && tg.forecast.w / scale >= 43.5 && tg.forecast.h / scale >= 43.5
        && tg.refresh.minW === '44px' && tg.forecast.minW === '44px',
      JSON.stringify([tg.refresh, tg.forecast]));
    await touch.close();

    // ── H. Both locales name the control ─────────────────────────────────
    for (const locale of ['en', 'es']) {
      const s = await page.evaluate(SETUP, { source: 'live', locale: locale });
      console.log('\n  ── H. locale ' + locale + ' ──  name=' + JSON.stringify(s.refreshName));
      ok('H-' + locale + ' the control has a real accessible name in ' + locale,
        String(s.refreshName || '').length > 3
          && (locale === 'en' ? /refresh/i.test(s.refreshName) : /actualizar/i.test(s.refreshName)),
        JSON.stringify(s.refreshName));
    }

    if (pageErrors.length) {
      console.log('\n  page errors: ' + JSON.stringify(pageErrors.slice(0, 5)));
      failures.push('page errors: ' + JSON.stringify(pageErrors.slice(0, 3)));
    }
  } finally {
    if (browser) await browser.close();
    if (harness) harness.kill();
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
})();
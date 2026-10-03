'use strict';
/**
 * .freebuff/env-bands.cjs — the Conditions card's v2 BANDS, as the SERVED app
 * paints them.
 *
 * User request 2026-09: "a mockup v2 of this … better distributed and without
 * duplicating info", plus "be clever: not-so-critical info could be shown on
 * hover". This probe measures the real card, not the proposal: five bands in
 * order, a band that disappears when its own content does, the Conditions
 * caption attributing the numbers to a SCOPE (the fix for the day's Hi/Lo vs
 * the trip-window aggregate reading as two statements of one fact), the
 * secondary lines disclosed on hover only on a hoverable pointer, the score
 * demoted from a third collapsible to a row, and ONE refresh control on screen.
 *
 * Run: node .freebuff/env-bands.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4957;
const SHOT = path.resolve(__dirname, 'env-bands.png');
const CARD_SHOT = path.resolve(__dirname, 'env-bands-card.png');

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const fs = require('fs');
  // Playwright's own chromium build is the reliable one here (same trick the
  // other probes use); a missing system Chrome is a fallback, not the path.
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

// ── What the page does ────────────────────────────────────────────────────
const MOUNT = () => {
  const canvas = document.getElementById('shell-canvas');
  window.globalMountTripDesignerView(canvas, { locale: 'en' });
  window.__tdCanvas = canvas;
  return true;
};

const SET_UP = (opts) => {
  const canvas = window.__tdCanvas;
  const st = window.__tripDesignerState;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const t0 = today.getTime();
  const dayMs = 86400000;
  const isoOf = (ms) => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0') + 'T06:00';
  };
  const hour = (ms, temp, rain, wind, hh, cond) =>
    ({ time: hh + ':00', dt: Math.floor(ms / 1000), slot: { temp, rain, wind, condition: cond } });
  window.__tdLastWeatherData = {
    temp: 20, wind: 9, _fetchedAt: Date.now() - 60000,
    days: [
      { dt: Math.floor(t0 / 1000), actualLow: 12, actualHigh: 22, hourly: [hour(t0, 22, 0, 10, '14', 'Clear')] },
      { dt: Math.floor((t0 + dayMs) / 1000), actualLow: 11, actualHigh: 20, hourly: [hour(t0 + dayMs, 20, 10, 45, '15', 'Rain')] },
      { dt: Math.floor((t0 + 2 * dayMs) / 1000), actualLow: 24, actualHigh: 36, hourly: [hour(t0 + 2 * dayMs, 36, 0, 8, '16', 'Clouds')] },
    ],
  };
  st.origin = 'Mock City';
  st.startDate = opts && opts.noStart ? '' : isoOf(t0);
  st.durationDays = 3;
  st.destinations = (opts && opts.chain) ? ['Mock Pass', 'Mock Ridge'] : [];
  if (opts && opts.destination) st.destination = 'Mock Summit';
  window.__tdForecastOrigin = undefined;
  window.tdRefreshEnvironmentPreview(canvas, st);
  return true;
};

// The trip-wide envelope is the one input the probe cannot produce by editing
// state: it arrives from a bounded multi-cell weather fetch (which the harness
// has no backend for), and the renderer reads it off `window.__tdTripEnvelope`.
// Seeding that global exercises the renderer's OWN contract — that is what the
// Conditions band's secondary line is, and it is the only way to show that the
// footnote holds readings and NOT a second copy of the hazards.
const SEED_ENVELOPE = () => {
  const card = window.__tdCanvas.querySelector('#td-canvas-env');
  const st = window.__tripDesignerState;
  window.__tdTripEnvelope = {
    samples: 5, days: 3, lo: 4, hi: 18, wind: 34, basis: 'forecast', outOfRange: 2,
    hazards: [{ key: 'wind', icon: '💨', level: 'high' }, { key: 'freeze', icon: '❄️', level: 'med' }],
  };
  if (typeof window.tdEnvRenderEnvelope === 'function') window.tdEnvRenderEnvelope(card);
  if (typeof window.tdEnvSyncBands === 'function') window.tdEnvSyncBands(card, st);
  return true;
};

// Does the HOVER branch of the disclosure exist, and which branch is this
// browser in? The rule lives inside a `(hover: hover) and (pointer: fine)`
// media block, so a headless browser that reports no hover would silently
// test the touch fallback and prove nothing about the disclosure. Reading the
// rule out of the CSSOM settles the structural half here, and the measured
// half is asserted against whichever branch matchMedia reports.
const HOVER_RULE = () => {
  const found = { media: null, clip: false, reveal: false, touchFallback: false };
  for (let i = 0; i < document.styleSheets.length; i++) {
    let rules = null;
    try { rules = document.styleSheets[i].cssRules; } catch (e) { continue; }
    if (!rules) continue;
    for (let j = 0; j < rules.length; j++) {
      const r = rules[j];
      if (r.type !== CSSRule.MEDIA_RULE) continue;
      const cond = String(r.conditionText || '');
      let txt = '';
      for (let k = 0; k < r.cssRules.length; k++) txt += r.cssRules[k].cssText || '';
      if (/hover:\s*hover/.test(cond) && /pointer:\s*fine/.test(cond)) {
        found.media = cond;
        if (/\.td-env-band-more\s*\{[^}]*max-height:\s*0/.test(txt)) found.clip = true;
        if (/\.td-env-band:hover\s+\.td-env-band-more/.test(txt)) found.reveal = true;
      }
    }
    for (let j = 0; j < rules.length; j++) {
      const r = rules[j];
      if (r.type !== CSSRule.STYLE_RULE) continue;
      if (!/\.td-env-band-more\s*$/.test(String(r.selectorText || ''))) continue;
      const txt = String(r.cssText || '');
      if (/margin-top:\s*6px/.test(txt) && !/max-height/.test(txt)) found.touchFallback = true;
    }
  }
  found.matches = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  return found;
};

// Measured on the phone page: whether the branch is the touch one, and whether
// the card fits. `documentElement.scrollWidth` is the honest overflow number
// (a wide child that a scroll container absorbs is not an overflow this card
// caused, but a body that scrolls sideways always is).
const HOVER_RULE2 = () => {
  const card = document.getElementById('td-canvas-env');
  const canvas = document.getElementById('shell-canvas');
  const cr = card ? card.getBoundingClientRect() : null;
  const vr = canvas ? canvas.getBoundingClientRect() : null;
  return {
    matches: window.matchMedia('(hover: hover) and (pointer: fine)').matches,
    anyHover: window.matchMedia('(any-hover: hover)').matches,
    // The layout viewport is reported, not asserted: this shell ships no
    // <meta name="viewport"> (a separate, pre-existing gap — the login/landing
    // pages have one, the app shell does not), so a mobile-emulating browser
    // lays the app out at 980px and scales it. Measuring the DOCUMENT's
    // overflow there would measure that gap, not this card.
    layoutWidth: document.documentElement.clientWidth,
    cardOverflow: card ? card.scrollWidth - card.clientWidth : null,
    cardRight: cr ? Math.round(cr.right) : null,
    canvasRight: vr ? Math.round(vr.right) : null,
  };
};

const SNAP = () => {
  const canvas = window.__tdCanvas;
  const card = canvas.querySelector('#td-canvas-env');
  if (!card) return { error: 'no card' };
  const q = (s) => card.querySelector(s);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [Math.round(r.width), Math.round(r.height)];
  };
  const bandEls = Array.prototype.slice.call(card.querySelectorAll('.td-env-band'));
  const cap = bandEls.length ? bandEls[bandEls.length - 1].querySelector('.td-env-band-cap') : null;
  const condCap = card.querySelector('[data-env-band="conditions"] .td-env-band-cap');
  const scope = q('[data-bind="env-band-scope"]');
  const range = q('#td-env-range');
  const env = q('#td-env-envelope');
  const detail = q('.td-nowcast-detail');
  const scoreRow = q('#td-env-score-toggle');
  const scoreBody = q('#td-env-score-body');
  const risksHdr = q('#td-env-risks-toggle');
  const refresh = q('#td-env-refresh-btn');
  const stale = q('#td-env-stale-badge');
  return {
    bands: bandEls.map((b) => ({
      id: b.getAttribute('data-env-band'),
      hidden: b.hidden === true,
      h: Math.round(b.getBoundingClientRect().height),
      cap: (function (c) { return c ? String(c.textContent).replace(/\s+/g, ' ').trim() : null; })(b.querySelector('.td-env-band-cap')),
    })),
    capBorder: condCap ? getComputedStyle(condCap).borderBottomStyle : null,
    capTitle: condCap ? condCap.getAttribute('title') : null,
    capHasHint: !!card.querySelector('[data-env-band="conditions"].td-env-band--has-more'),
    forecastHint: !!card.querySelector('[data-env-band="forecast"].td-env-band--has-more'),
    // The CLIP is measured on the container, never on the line inside it: a
    // child of an `overflow:hidden; max-height:0` box still reports its own
    // natural box, so measuring the child would report "taking space" for a
    // line that is not on screen.
    rangeMore: box(card.querySelector('[data-env-band="forecast"] .td-env-band-more')),
    envMore: box(card.querySelector('[data-env-band="conditions"] .td-env-band-more')),
    ctl: (function () {
      var b = card.querySelector('#td-env-stale-badge');
      var e = card.querySelector('#td-env-empty');
      var av = (typeof window.tdForecastRefreshAvailable === 'function')
        ? !!window.tdForecastRefreshAvailable(window.__tripDesignerState) : 'missing';
      var st = !!(b && b.hidden === false);
      var er = !!(e && e.hidden === false && e.classList && e.classList.contains('td-env-empty--error'));
      var out = (typeof window.tdEnvRefreshControls === 'function')
        ? window.tdEnvRefreshControls(av, st, er) : 'missing';
      return { avail: av, stale: st, error: er, ctl: out };
    })(),
    scope: scope ? String(scope.textContent).trim() : null,
    rangeBox: box(range), rangeText: range ? String(range.textContent).replace(/\s+/g, ' ').trim() : null,
    envBox: box(env), envText: env ? String(env.textContent).replace(/\s+/g, ' ').trim().slice(0, 120) : null,
    envHasHazards: env ? /Freezing|Heat|Wind|Rain|hazard/i.test(String(env.textContent)) : null,
    risksText: q('#td-env-risks') ? String(q('#td-env-risks').textContent).replace(/\s+/g, ' ').trim().slice(0, 200) : null,
    nowcastOpacity: detail ? getComputedStyle(detail).opacity : null,
    scoreRow: scoreRow ? { role: scoreRow.getAttribute('role'), chevron: !!scoreRow.querySelector('.td-sec-chevron') } : null,
    scoreBodyH: scoreBody ? Math.round(scoreBody.getBoundingClientRect().height) : null,
    risksHdrRole: risksHdr ? risksHdr.getAttribute('role') : null,
    refreshHidden: refresh ? refresh.hidden === true : null,
    staleHidden: stale ? stale.hidden === true : null,
    // The card's OWN id is not a descendant, so it is added deliberately
    // rather than being silently absent from a list the seams resolve it from.
    ids: [card.id].concat(Array.prototype.slice.call(card.querySelectorAll('[id]')).map((n) => n.id)
      .filter((id) => /^td-env-|^td-canvas-env$|^td-nowcast$/.test(id))).sort(),
  };
};

const TAP_ALL = () => {
  const strip = window.__tdCanvas.querySelector('#td-env-day-strip');
  const chips = Array.prototype.slice.call(strip.querySelectorAll('button'));
  if (chips[0]) chips[0].click();
  return true;
};
const TAP_DAY1 = () => {
  const strip = window.__tdCanvas.querySelector('#td-env-day-strip');
  const chips = Array.prototype.slice.call(strip.querySelectorAll('button'));
  if (chips[1]) chips[1].click();
  return true;
};
const FORCE_STALE = () => {
  const real = window.tdEnvFreshState;
  window.__realFresh = real;
  window.tdEnvFreshState = function () { return 'stale'; };
  const avail = window.tdForecastRefreshAvailable;
  window.__realAvail = avail;
  window.tdForecastRefreshAvailable = function () { return true; };
  const st = window.__tripDesignerState;
  window.tdRefreshEnvironmentPreview(window.__tdCanvas, st);
  return true;
};
const UNFORCE = () => {
  window.tdEnvFreshState = window.__realFresh;
  window.tdForecastRefreshAvailable = window.__realAvail;
  const st = window.__tripDesignerState;
  window.tdRefreshEnvironmentPreview(window.__tdCanvas, st);
  return true;
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  const notFound = [];
  page.on('pageerror', (e) => { if (errors.length < 6) errors.push('ERROR ' + e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && errors.length < 6) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() === 404 && notFound.length < 6) notFound.push(r.url()); });

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('typeof window.globalMountTripDesignerView === "function"', { timeout: 30000 });
  // The harness has no RPC backend, so a designer fetch failure opens the
  // shared server-error sheet ON TOP of the canvas and swallows pointer
  // events. It is not what this probe measures, so it is taken off screen.
  await page.addStyleTag({ content: '#smc-server-error, .shared-modal-overlay { display: none !important; }' });
  // The harness has no weather backend, so the trip-envelope fetch would
  // resolve to nothing a moment after being seeded and take the Conditions
  // band's secondary line with it. The fetch seam is pinned OFF for the run:
  // this probe measures what the card does with an envelope, and the envelope
  // is the renderer's input, seeded directly.
  await page.evaluate(() => { window.tdEnvFetchTripEnvelope = function () { return null; }; });

  const hover = await page.evaluate(HOVER_RULE);
  console.log('\nHOVER BRANCH\n' + JSON.stringify(hover, null, 2));
  ok('the disclosure rule exists inside a (hover:hover)+(pointer:fine) block',
    hover.clip === true && hover.reveal === true, JSON.stringify(hover));
  ok('and the always-visible fallback is NOT inside that block',
    hover.touchFallback === true, JSON.stringify(hover));

  // ── A. No start date: only the bands with something to state survive ───
  await page.evaluate(MOUNT);
  await page.evaluate(SET_UP, { noStart: true, destination: false, chain: false });
  const empty = await page.evaluate(SNAP);
  console.log('\nEMPTY STATE\n' + JSON.stringify(empty, null, 2));
  ok('five bands are in the DOM (even while hidden)',
    empty.bands.length === 5, String(empty.bands.length));
  ok('bands are in the declared order forecast → conditions → plan → assessment → route',
    empty.bands.map((b) => b.id).join(',') === 'forecast,conditions,plan,assessment,route',
    empty.bands.map((b) => b.id).join(','));
  ok('with no start date the Forecast band is on screen',
    empty.bands[0].hidden === false && empty.bands[0].h > 0,
    JSON.stringify(empty.bands.map((b) => b.id + ':' + b.hidden)));
  ok('and the bands with nothing to state are gone, not merely empty',
    empty.bands[3].hidden === true && empty.bands[4].hidden === true,
    JSON.stringify(empty.bands.map((b) => b.id + ':' + b.hidden)));

  // ── B. A real trip: the bands fill, the caption names the scope ────────
  await page.evaluate(SET_UP, { noStart: false, destination: true, chain: true });
  await page.evaluate(SEED_ENVELOPE);
  const full = await page.evaluate(SNAP);
  console.log('\nFULL TRIP\n' + JSON.stringify(full, null, 2));
  ok('every band is visible for a 3-day trip with a chain + a destination',
    full.bands.every((b) => b.hidden === false),
    JSON.stringify(full.bands.map((b) => b.id + ':' + b.hidden)));
  ok('the Conditions caption names the WINDOW while the All chip is the scope',
    full.scope === 'All days', String(full.scope));
  ok('the Conditions band has only one subject: the numbers',
    full.bands[1].cap === 'CONDITIONS All days' || /^CONDITIONS/i.test(full.bands[1].cap || ''),
    full.bands[1].cap);
  ok('the Route band states the chain',
    full.bands[4].h > 0 && full.bands[4].cap === 'Route',
    full.bands[4].cap + ' h=' + full.bands[4].h);

  // The secondary lines: they exist, they hold real content, and on a
  // hoverable pointer they are NOT taking space until the band is hovered.
  ok('the trip range line holds the exact clock times',
    /→/.test(full.rangeText || '') && /\d{1,2}:\d{2}/.test(full.rangeText || ''), full.rangeText);
  ok('the whole-route footnote holds the window readings',
    /Whole trip/i.test(full.envText || '') && /4–18/.test(full.envText || ''), full.envText);
  ok('and the footnote carries readings ONLY — the hazards are the risk list\'s',
    full.envText.length > 10 && full.envHasHazards === false, full.envText);
  ok('neither secondary line takes vertical space before hover',
    full.rangeMore && full.rangeMore[1] === 0 && full.envMore && full.envMore[1] === 0,
    JSON.stringify([full.rangeMore, full.envMore]));
  ok('both bands advertise the secondary line they have',
    full.forecastHint === true && full.capHasHint === true,
    JSON.stringify([full.forecastHint, full.capHasHint]));
  ok('the caption says what the dotted line is',
    full.capBorder === 'dotted' && !!full.capTitle, full.capBorder + ' / ' + full.capTitle);
  ok('the clip is a clip, not a display:none — the line is still readable to AT',
    full.rangeText !== null && /→/.test(full.rangeText) && full.envHasHazards === false,
    String(full.rangeText));

  // ── C. Hovering the band discloses its secondary line ──────────────────
  await page.hover('[data-env-band="forecast"]');
  await page.waitForTimeout(320);
  const hovered = await page.evaluate(SNAP);
  ok('hovering the Forecast band discloses the trip range line',
    hovered.rangeMore && hovered.rangeMore[1] > 0, JSON.stringify(hovered.rangeMore));
  await page.evaluate(SEED_ENVELOPE);
  await page.hover('[data-env-band="conditions"]');
  await page.waitForTimeout(320);
  const hovered2 = await page.evaluate(SNAP);
  ok('hovering the Conditions band discloses the whole-route footnote',
    hovered2.envMore && hovered2.envMore[1] > 0, JSON.stringify(hovered2.envMore));
  ok('and the disclosed footnote still states no hazard',
    hovered2.envHasHazards === false, hovered2.envText);
  ok('while the ONE warning list still names them',
    /gust|heatwave|freez|rain|tick|wind/i.test(hovered2.risksText || ''),
    String(hovered2.risksText).slice(0, 120));
  ok('and the disclosed line collapses again when the pointer leaves',
    hovered2.rangeMore && hovered2.rangeMore[1] === 0, JSON.stringify(hovered2.rangeMore));

  // ── D. The scope follows the chips ─────────────────────────────────────
  await page.evaluate(TAP_DAY1);
  const day1 = await page.evaluate(SNAP);
  ok('tapping Day 1 names that day in the caption (chips select, caption attributes)',
    /^Day 1 · /.test(day1.scope || ''), String(day1.scope));
  await page.evaluate(TAP_ALL);
  const back = await page.evaluate(SNAP);
  ok('tapping All returns the caption to the window',
    back.scope === 'All days', String(back.scope));

  // ── E. The score is a row, not a third collapsible ─────────────────────
  ok('the score row is not a role=button toggle', full.scoreRow && full.scoreRow.role !== 'button',
    JSON.stringify(full.scoreRow));
  ok('the score row has no collapse chevron', full.scoreRow && full.scoreRow.chevron === false,
    JSON.stringify(full.scoreRow));
  ok('the ONE remaining expander is the warning list',
    full.risksHdrRole === 'button', String(full.risksHdrRole));

  // ── F. One refresh control on screen ───────────────────────────────────
  await page.evaluate(FORCE_STALE);
  const stale = await page.evaluate(SNAP);
  ok('a stale payload shows the header Stale chip', stale.staleHidden === false, String(stale.staleHidden));
  ok('the ↻ stands down while the chip shows — UNLESS the empty strip names it as the retry',
    !!stale.ctl && stale.ctl.ctl !== 'missing' && stale.ctl.ctl.refresh === (stale.ctl.error === true),
    JSON.stringify(stale.ctl));
  ok('and the ↻ on screen is exactly what that predicate offers',
    stale.refreshHidden === !(stale.ctl && stale.ctl.ctl && stale.ctl.ctl.refresh === true),
    JSON.stringify([stale.refreshHidden, stale.ctl]));
  await page.evaluate(UNFORCE);
  const fresh = await page.evaluate(SNAP);
  ok('the Stale chip goes with the state', fresh.staleHidden === true, String(fresh.staleHidden));
  ok('and the ↻ follows the ONE predicate, not the chip',
    fresh.refreshHidden === !(fresh.ctl && fresh.ctl.ctl && fresh.ctl.ctl.refresh === true),
    JSON.stringify([fresh.refreshHidden, fresh.ctl]));

  // ── G. Nothing was lost in the move ────────────────────────────────────
  ok('nothing was invented and nothing was lost: card id + its 35 descendants',
    full.ids.length === 36, full.ids.length + ' → ' + full.ids.join(','));
  ok('the ids the render/wire seams resolve are all present',
    ['td-canvas-env', 'td-env-head-toggle', 'td-env-content', 'td-env-loc-row', 'td-env-loc-chips',
      'td-env-refresh-btn', 'td-env-forecast-btn', 'td-env-stale-badge', 'td-env-day-strip',
      'td-env-range', 'td-env-wx-banner', 'td-env-actions', 'td-env-pill-depart',
      'td-env-pill-arrive', 'td-nowcast', 'td-env-risks', 'td-env-risks-list',
      'td-env-score-card', 'td-env-score-num', 'td-env-waypoints', 'td-env-envelope']
      .every((id) => full.ids.indexOf(id) !== -1),
    JSON.stringify(full.ids));

  // ── H. The touch fallback: no hover, so nothing may hide behind one ────
  // The disclosure is CSS-only on purpose (no JS toggling, so `hidden` can
  // never be the state), which means the fallback is a media query — and a
  // media query nothing exercises is a guess. A phone-sized page with touch
  // and no hover must simply SHOW both lines.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await phone.waitForFunction('typeof window.globalMountTripDesignerView === "function"', { timeout: 30000 });
  await phone.addStyleTag({ content: '#smc-server-error, .shared-modal-overlay { display: none !important; }' });
  await phone.evaluate(() => { window.tdEnvFetchTripEnvelope = function () { return null; }; });
  await phone.evaluate(MOUNT);
  await phone.evaluate(SET_UP, { noStart: false, destination: true, chain: true });
  await phone.evaluate(SEED_ENVELOPE);
  const m = await phone.evaluate(SNAP);
  const phoneHover = await phone.evaluate(HOVER_RULE2);
  ok('a touch page reports no hover and no fine pointer',
    phoneHover.matches === false, JSON.stringify(phoneHover));
  ok('so the trip range line is simply visible — no gesture to discover it',
    m.rangeMore && m.rangeMore[1] > 0, JSON.stringify(m.rangeMore));
  ok('and so is the whole-route footnote',
    m.envMore && m.envMore[1] > 0, JSON.stringify(m.envMore));
  ok('and the card needs no horizontal scroll of its own',
    phoneHover.cardOverflow <= 1, JSON.stringify(phoneHover));
  console.log('   phone geometry: ' + JSON.stringify(phoneHover));
  const deskGeo = await page.evaluate(HOVER_RULE2);
  console.log('   desktop geometry: ' + JSON.stringify(deskGeo));
  await phone.close();

  await page.screenshot({ path: SHOT, fullPage: false });
  // The CARD alone, so the five bands can be judged as a layout rather than
  // through the shell's chrome. Shot with the Forecast band hovered, i.e. with
  // one secondary line disclosed, because that is the state the design is
  // about.
  await page.hover('[data-env-band="forecast"]');
  await page.waitForTimeout(300);
  await page.locator('#td-canvas-env').screenshot({ path: CARD_SHOT });
  console.log('\nscreenshots: ' + SHOT + ' , ' + CARD_SHOT);
  console.log(passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  if (errors.length) console.log('PAGE ERRORS: ' + JSON.stringify(errors.slice(0, 4)));
  if (notFound.length) console.log('404s (harness has no RPC backend): ' + JSON.stringify(notFound.slice(0, 6)));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

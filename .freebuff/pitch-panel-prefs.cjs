'use strict';
/**
 * .freebuff/pitch-panel-prefs.cjs — the Pitch Guide panel's new contracts in the
 * SERVED app (built public/), not in the module's own test sandbox.
 *
 * User requests pinned here:
 *   • "we need color gradient for the wind" + "show the wind related to the
 *     selected time and day" — `#pgHudWind` carries a colour from the ladder
 *     and follows the SELECTED hour's own reading, not the day's summary.
 *   • "class=\"pg-sim-container\" needs a collapsable / expandable toggle …
 *     persist it" — `#pgSimToggle` flips the container's `.collapsed` class
 *     and the state survives a close + reopen.
 *   • "class=\"pg-timeline-ribbon\" … show the location name instead of the
 *     coordinates" — the ribbon names the place.
 *
 * The panel reads its trip + weather from the app seams, so this seeds the
 * designer draft and a fake live weather service (`atWxService`) whose day
 * summary and hourly rows DISAGREE — that is what tells a HUD that follows the
 * selected hour apart from one that prints the day's number. Hourly rows carry
 * the provider's `dt` (epoch seconds), which is what the seam indexes by.
 *
 * Checks are computed IN THE PAGE (booleans come back), so this file needs no
 * regex escaping of its own.
 *
 * Run: node .freebuff/pitch-panel-prefs.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4995;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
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

let passed = 0;
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { console.log('  FAIL ' + label + (detail === undefined ? '' : '  → ' + detail)); }
}

const SEED = `(function () {
  var now = new Date();
  function isoOf(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dtAt(hour) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour % 24, 0, 0, 0);
    if (hour >= 24) d.setDate(d.getDate() + 1);
    return Math.floor(d.getTime() / 1000);
  }
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    name: 'Pitch Probe Trip', origin: 'Madrid', originLat: 40.4168, originLon: -3.7038,
    destination: 'Segovia', destinationLat: 40.9429, destinationLon: -4.1088,
    activity: 'hike', intensity: 'Moderate', startDate: isoOf(now), durationDays: 2,
    tripType: 'overnight', nights: 1
  }));
  window.localStorage.removeItem('td_pitch_guide_prefs');
  // The day summary says 30 km/h; the two hourly rows say 8 (evening) and 35
  // (night). Whichever hour the panel selects, the HUD must not print the
  // summary — and moving the time control must move the reading.
  var wx = {
    current: { temp: 18, condition: 'Clear', wind: 30, windDeg: 90, rain: 0 },
    days: [
      { dateLabel: 'Mon', dt: dtAt(12), current: { wind: 30, windDeg: 90, temp: 18, rain: 0 },
        tempMax: 22, tempMin: 9,
        hourly: [
          { dt: dtAt(19), wind: 8, windDeg: 100, gust: 11, temp: 16, rain: 0 },
          { dt: dtAt(23), wind: 35, windDeg: 110, gust: 44, temp: 12, rain: 5 }
        ] },
      { dateLabel: 'Tue', dt: dtAt(36), current: { wind: 12, windDeg: 200, temp: 20, rain: 1 },
        tempMax: 24, tempMin: 11,
        hourly: [ { dt: dtAt(25), wind: 12, windDeg: 200, gust: 15, temp: 20, rain: 1 } ] }
    ]
  };
  window.__tdFakeWx = { getWeatherData: function () { return wx; } };
  window.atWxService = function () { return window.__tdFakeWx; };
  return { ok: true };
}())`;

const READ = `(function () {
  // The LAST dialog is the live one: a reopen must not leave the previous
  // modal in the DOM, so reading the last body also reports that leak.
  var bodies = document.querySelectorAll('.pg-full-modal-body');
  var scope = bodies[bodies.length - 1] || document;
  var hud = scope.querySelector('#pgHudWind');
  var sim = scope.querySelector('.pg-sim-container');
  var toggle = scope.querySelector('#pgSimToggle');
  var body = scope.querySelector('#pgSimBody');
  var ribbon = scope.querySelector('.pg-timeline-ribbon');
  var cls = sim ? String(sim.className).split(/\\s+/) : [];
  var txt = ribbon ? String(ribbon.textContent).replace(/\\s+/g, ' ').trim() : null;
  var hudText = hud ? String(hud.textContent).trim() : null;
  return {
    modalCount: bodies.length,
    mounted: !!sim,
    hudText: hudText,
    hudColor: hud && hud.style ? hud.style.color : null,
    hudReadsHourly: !!hudText && (hudText.indexOf('8 km/h') !== -1 || hudText.indexOf('35 km/h') !== -1),
    hudPrintsSummary: !!hudText && hudText.indexOf('30 km/h') !== -1,
    hudIsNightReading: !!hudText && hudText.indexOf('35 km/h') !== -1,
    simClass: cls.join(' '),
    collapsed: cls.indexOf('collapsed') !== -1,
    expanded: toggle ? toggle.getAttribute('aria-expanded') : null,
    toggleTag: toggle ? toggle.tagName : null,
    bodyDisplay: body ? window.getComputedStyle(body).display : null,
    ribbonText: txt ? txt.slice(0, 200) : null,
    ribbonNamesPlace: txt ? txt.indexOf('Madrid') !== -1 : null,
    ribbonHasCoords: txt ? /\\d{1,3}\\.\\d{3,},\\s*-?\\d/.test(txt) : null
  };
}())`;

const OPEN = `(function () {
  if (typeof window.pitchGuideOpenFullPanel !== 'function') return { error: 'no-open-seam' };
  window.pitchGuideOpenFullPanel(document.body, {});
  return { opened: true };
}())`;

const CLICK_TOGGLE = `(function () {
  var bodies = document.querySelectorAll('.pg-full-modal-body');
  var scope = bodies[bodies.length - 1] || document;
  var toggle = scope.querySelector('#pgSimToggle');
  if (!toggle) return { error: 'no-toggle' };
  toggle.click();
  var prefs = null;
  try { prefs = JSON.parse(window.localStorage.getItem('td_pitch_guide_prefs') || 'null'); } catch (_) {}
  return { simOpenPref: prefs ? prefs.simOpen : 'no-prefs' };
}())`;

const CLOSE_REOPEN = `(function () {
  if (typeof window.pitchGuideCloseFullPanel === 'function') window.pitchGuideCloseFullPanel();
  window.pitchGuideOpenFullPanel(document.body, {});
  return { opened: true };
}())`;

// Night hour, hardcoded INSIDE the page expression on purpose: an IIFE (the
// shape the other blocks use) never receives Playwright's evaluate arg, and a
// range input handed the string 'undefined' snaps to its midpoint (12).
const NIGHT_HOUR = 23;
const SET_TIME = `(function () {
  var hour = 23;
  var bodies = document.querySelectorAll('.pg-full-modal-body');
  var scope = bodies[bodies.length - 1] || document;
  var sliders = scope.querySelectorAll('#pgTimeSlider');
  var seen = [];
  var slider = null;
  for (var s = 0; s < sliders.length; s++) {
    seen.push(sliders[s].getAttribute('min') + '-' + sliders[s].getAttribute('max') + '=' + sliders[s].value);
    // The TIME slider declares 0-24; act on that one, and report any duplicate.
    if (slider === null && sliders[s].getAttribute('max') === '24') slider = sliders[s];
  }
  if (!slider) slider = sliders[sliders.length - 1] || null;
  if (!slider) return { error: 'no-slider' };
  var beforeText = scope.querySelector('#pgTimeText');
  var before = beforeText ? String(beforeText.textContent) : null;
  slider.value = String(hour);
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  slider.dispatchEvent(new Event('change', { bubbles: true }));
  var afterText = scope.querySelector('#pgTimeText');
  return {
    hour: hour,
    sliders: seen.join(' | '),
    timeTextBefore: before,
    timeTextAfter: afterText ? String(afterText.textContent) : null
  };
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message)));
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.pitchGuideOpenFullPanel), { timeout: 30000 });
    await page.waitForTimeout(1200);

    await page.evaluate(SEED);
    await page.evaluate(OPEN);
    const open = await page.evaluate(READ);
    console.log('  open:', JSON.stringify(open));
    ok('the served panel mounts with live weather (its overnight gate opens)', open.mounted === true);
    ok('the wind HUD colour-grades its value', !!open.hudColor && /rgb|#/.test(String(open.hudColor)),
      JSON.stringify(open.hudColor));
    ok('and the HUD reads the SELECTED hour, not the day summary (8 or 35, never 30)',
      open.hudReadsHourly === true && open.hudPrintsSummary === false, open.hudText);
    ok('the simulator head is a real disclosure button', open.toggleTag === 'BUTTON' && open.expanded === 'true',
      JSON.stringify({ tag: open.toggleTag, expanded: open.expanded }));
    ok('the ribbon names the place instead of printing coordinates',
      open.ribbonNamesPlace === true && open.ribbonHasCoords === false,
      JSON.stringify({ text: open.ribbonText, coords: open.ribbonHasCoords }));

    const clicked = await page.evaluate(CLICK_TOGGLE);
    const collapsed = await page.evaluate(READ);
    console.log('  collapsed:', JSON.stringify({ clicked: clicked, collapsed: collapsed.collapsed, expanded: collapsed.expanded, bodyDisplay: collapsed.bodyDisplay }));
    ok('clicking it collapses the simulator (class + aria + hidden body)',
      collapsed.collapsed === true && collapsed.expanded === 'false' && collapsed.bodyDisplay === 'none',
      JSON.stringify(collapsed));
    ok('and the collapse is persisted', clicked.simOpenPref === false, String(clicked.simOpenPref));

    await page.evaluate(CLOSE_REOPEN);
    const reopened = await page.evaluate(READ);
    console.log('  reopened:', JSON.stringify({ modals: reopened.modalCount, collapsed: reopened.collapsed, expanded: reopened.expanded }));
    ok('reopening does not leak a second dialog', reopened.modalCount === 1, String(reopened.modalCount));
    ok('a closed + reopened guide remembers the collapsed simulator',
      reopened.collapsed === true && reopened.expanded === 'false',
      JSON.stringify(reopened));

    const beforeMove = await page.evaluate(READ);
    const moved = await page.evaluate(SET_TIME);
    const afterMove = await page.evaluate(READ);
    console.log('  time move:', JSON.stringify({ move: moved, before: beforeMove.hudText, after: afterMove.hudText }));
    ok('moving the time control moves the HUD wind (selected-time behaviour)',
      !!afterMove.hudText && afterMove.hudText !== beforeMove.hudText && afterMove.hudIsNightReading === true,
      JSON.stringify({ before: beforeMove.hudText, after: afterMove.hudText }));
    ok('the live guide declares ONE time slider (no duplicate id)',
      moved && moved.sliders && moved.sliders.split(' | ').length === 1, moved && moved.sliders);

    ok('no page error while the panel ran', errors.length === 0, errors.slice(0, 2).join(' | '));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  console.log('\n' + passed + ' checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
/**
 * .freebuff/td-wind-arrow-gap.cjs — does the wind tile separate "6 km/h" from
 * its direction arrow?
 *
 * User report (the tile markup pasted with "add a separation between the km/h
 * and teh wind arrow"):
 *   <span class="td-env-wx-tile-val td-env-wind-grad" data-bind="env-wind"
 *         data-wind-deg="67" …>6 km/h</span>
 *
 * The arrow is the element's rotated ::after box, so the separation has to be
 * a MARGIN on that box: a space inside `content` is trimmed at the start of
 * the inline-block (and a trailing one rotates with the glyph), so the shipped
 * version left the arrow touching the value. The probe paints the REAL tile in
 * the served app and measures the horizontal gap between the value's text end
 * and the rotated glyph.
 *
 * Run: node .freebuff/td-wind-arrow-gap.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4998;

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
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

/** The shipped wind tile, painted with a live reading (6 km/h from bearing 67°). */
const PAINT = `(function () {
  var host = document.getElementById('windgap-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'windgap-host';
    host.style.cssText = 'position:fixed;left:0;top:0;z-index:1;background:#0b1220;padding:24px;';
    document.body.appendChild(host);
  }
  host.innerHTML =
    '<div class="td-env-wx-tile"><span class="td-env-wx-tile-lbl">Wind</span>' +
    '<span class="td-env-wx-tile-val td-env-wind-grad" data-bind="env-wind" data-grad="wind"' +
    ' data-wind-deg="67" style="--wind-deg: 67deg; --gx: #6ee7b7;" title="6 km/h · 67°">6 km/h</span></div>';
  return true;
}())`;

/** Measure the text end of the value vs the rotated arrow glyph's own box. */
const MEASURE = `(function () {
  var el = document.querySelector('#windgap-host [data-bind="env-wind"]');
  if (!el) return { error: 'no-tile' };
  var cs = window.getComputedStyle(el, '::after');
  var r = el.getBoundingClientRect();
  // The value's own text ends after its last glyph; a Range measures it
  // exactly, so the gap can be read between text end and the element's right
  // edge (which is where the rotated ::after box sits, glyph centred in it).
  var range = document.createRange();
  range.selectNodeContents(el);
  var textRect = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
  var padRight = parseFloat(window.getComputedStyle(el).paddingRight) || 0;
  var boxRight = r.right - padRight;
  // The ::after box width is its glyph (1em) plus margins; the gap the user
  // sees is what the margin reserves, so read the computed margin + the
  // distance from the text end to the glyph.
  return {
    w: Math.round(r.width * 100) / 100,
    textRight: textRect ? Math.round(textRect.right * 100) / 100 : null,
    boxRight: Math.round(boxRight * 100) / 100,
    marginLeft: cs.marginLeft,
    content: cs.content,
    transform: cs.transform,
    text: (el.textContent || '').trim(),
  };
}())`;

/** What the gap measured BEFORE the fix: the retired rule re-applied. */
const APPLY_OLD = `(function () {
  var s = document.getElementById('windgap-old');
  if (!s) {
    s = document.createElement('style');
    s.id = 'windgap-old';
    s.textContent = '.td-env-wind-grad[data-wind-deg]::after { content: " \\\\2191"; margin-left: 2px; }';
    document.getElementById('windgap-host').appendChild(s);
  }
  return true;
}())`;
const DROP_OLD = `(function () { var s = document.getElementById('windgap-old'); if (s) s.remove(); return true; }())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.mountGearPackWidget, { timeout: 30000 });
    await page.evaluate(PAINT);

    const now = await page.evaluate(MEASURE);
    console.log('  shipped rule:', JSON.stringify(now));
    check(!now.error, 'the shipped wind tile paints');
    check(now.content.indexOf('\\u2191') !== -1 || /2191|↑/.test(now.content),
      'the arrow is still the pseudo-element glyph (content ' + now.content + ')');
    check(!/^["']\\s/.test(now.content.trim()),
      'the glyph box carries no leading space (it would be trimmed/rotated)');
    check(now.marginLeft === '6px',
      'the separation is a 6px margin on the arrow box (got ' + now.marginLeft + ')');
    // `boxRight - textRight` is everything after the value's last glyph: the
    // arrow's own advance PLUS the margin. The margin is the separation the
    // user asked for (the glyph's rotation eats into its box, never past it).
    const gap = (now.textRight !== null && now.boxRight !== null) ? now.boxRight - now.textRight : null;
    console.log('  value-text end → tile edge: ' + gap + 'px (arrow advance + margin)');

    // The retired rule, measured for the before/after: a 2px margin and a
    // leading space inside the glyph box — the arrow all but touches the value.
    await page.evaluate(APPLY_OLD);
    const old = await page.evaluate(MEASURE);
    console.log('  retired rule:', JSON.stringify(old));
    const oldGap = (old.textRight !== null && old.boxRight !== null) ? old.boxRight - old.textRight : null;
    console.log('  retired value-text end → tile edge: ' + oldGap + 'px');
    check(Math.abs((gap - oldGap) - 4) <= 0.5,
      'the separation grew by the margin delta itself, 2px → 6px ('
        + oldGap + 'px → ' + gap + 'px = +' + Math.round((gap - oldGap) * 100) / 100 + 'px)');
    check(old.textRight === now.textRight,
      'and the value text did not move — the space was added around it, not taken from it');
    await page.evaluate(DROP_OLD);

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();

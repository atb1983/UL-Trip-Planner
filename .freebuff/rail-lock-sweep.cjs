'use strict';
/**
 * .freebuff/rail-lock-sweep.cjs — measure + screenshot the rail's LOCK badge
 * for candidate corner offsets, against the REAL shipping stylesheet.
 *
 * The real app's rail is behind the auth gate in the e2e harness, so this page
 * reproduces the reported markup verbatim under src/shell/chrome/Rail.html
 * (pure CSS) + the _preamble baseline. Both rail modes, both breakpoints.
 *
 * Candidate offsets come in as argv so the value can be swept and eyeballed:
 *   node .freebuff/rail-lock-sweep.cjs -4 -4 12 14
 *      → (labelsTop labelsRight labelsSize compactTop compactRight compactSize)
 *
 * Run: node .freebuff/rail-lock-sweep.cjs
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const RAIL_CSS = fs.readFileSync(path.join(ROOT, 'src/shell/chrome/Rail.html'), 'utf8')
  .replace(/^[\s\S]*?<style>/, '').replace(/<\/style>[\s\S]*$/, '');
const PREAMBLE = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_preamble.css'), 'utf8');

const argv = process.argv.slice(2).map(Number);
const CAND = {
  labels: { top: argv[0], right: argv[1], size: argv[2] },
  compact: { top: argv[3], right: argv[4], size: argv[5] },
};
const LABEL = argv.length >= 6 ? ('cand-' + argv.join('_')) : 'current';

async function launchAny() {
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

const TAB = (id, glyph, label, locked, sub) =>
  '<li><button type="button" role="tab" class="rail-tab' + (locked ? ' rail-locked' : '')
  + '" data-tab="' + id + '" aria-selected="false" tabindex="-1" aria-label="' + label
  + '"' + (locked ? ' aria-disabled="true"' : '') + '>'
  + '<span class="rail-icon-wrap"><span aria-hidden="true">' + glyph + '</span>'
  + '<span class="rail-badge" data-badge-for="' + id + '" style="display:none">0</span></span>'
  + '<span class="rail-tab-copy"><span class="rail-tab-label">' + label + '</span>'
  + (sub ? '<span class="rail-tab-subtext">' + sub + '</span>' : '')
  + '</span></button></li>';

const MARKUP =
  '<ul class="rail-tablist rail-tablist-scroll" role="tablist" aria-label="Trip sections">'
  + '<li class="rail-section-label">Trip journey</li>'
  + TAB('briefing', '\u{1F324}', 'Briefing', false)
  + TAB('active', '\u{1F680}', 'Active', true)
  + TAB('summary', '\u{1F4CA}', 'Summary', true)
  + '<li class="rail-separator" role="separator" aria-orientation="horizontal"></li>'
  + '<li class="rail-section-label">Trip tools</li>'
  + TAB('gear-checklist', '\u{1F392}', 'Gear Pack', false)
  + TAB('pitch', '\u{26FA}', 'Pitch Guide', false, 'Wind-optimized campsite planner with a live simulator, surface scenarios, and staking advice.')
  + TAB('map', '\u{1F5FA}\u{FE0F}', 'Map', false, 'Explore your location with keyless tiles, overlays, saved routes and elevation profiles. A free OpenRouteService key is only needed for route lines.')
  + '</ul>';

// An override layer so a candidate can be judged without editing the source.
const OVERRIDE = (mode) => {
  if (!CAND[mode].top && CAND[mode].top !== 0) return '';
  const c = CAND[mode];
  const sel = mode === 'labels'
    ? '#shell.sidebar-labels #shell-rail .rail-tab.rail-locked .rail-icon-wrap > [aria-hidden="true"]::after,\n'
      + '#shell.sidebar-labels #shell-rail .rail-tab[aria-disabled="true"] .rail-icon-wrap > [aria-hidden="true"]::after'
    : '#shell-rail .rail-tab.rail-locked .rail-icon-wrap::after,\n'
      + '#shell-rail .rail-tab[aria-disabled="true"] .rail-icon-wrap::after';
  return sel + ' { top: ' + c.top + 'px !important; right: ' + c.right + 'px !important;'
    + ' width: ' + c.size + 'px !important; height: ' + c.size + 'px !important;'
    + ' line-height: ' + c.size + 'px !important; font-size: ' + Math.round(c.size * 0.58 * 10) / 10 + 'px !important; }';
};

const PAGE = (labels) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${PREAMBLE}
${RAIL_CSS}
${OVERRIDE(labels ? 'labels' : 'compact')}
#shell { height: 660px; display: flex; }
#shell #shell-rail { display: flex !important; }
</style></head><body>
<div id="shell" class="${labels ? 'sidebar-labels' : ''}">
  <div id="shell-rail">${MARKUP}</div>
  <div style="flex:1"></div>
</div>
</body></html>`;

const MEASURE = () => {
  const rail = document.getElementById('shell-rail');
  const rr = rail.getBoundingClientRect();
  const out = { rail: { left: rr.left, right: rr.right, width: rr.width, clientW: rail.clientWidth }, tabs: [] };
  for (const btn of rail.querySelectorAll('.rail-tab.rail-locked')) {
    const wrap = btn.querySelector('.rail-icon-wrap');
    const glyph = wrap.querySelector('[aria-hidden="true"]');
    const anchor = getComputedStyle(wrap).display === 'contents' ? glyph : wrap;
    const ar = anchor.getBoundingClientRect();
    const cs = getComputedStyle(anchor, '::after');
    const w = parseFloat(cs.width) || 0, h = parseFloat(cs.height) || 0;
    const top = parseFloat(cs.top) || 0, right = parseFloat(cs.right) || 0;
    const ring = 2;
    const b = {
      left: ar.right - right - w, right: ar.right - right,
      top: ar.top + top, bottom: ar.top + top + h,
    };
    const copy = btn.querySelector('.rail-tab-copy');
    const cr = getComputedStyle(copy).display !== 'none' ? copy.getBoundingClientRect() : null;
    out.tabs.push({
      id: btn.dataset.tab,
      tile: { l: ar.left, r: ar.right, t: ar.top, b: ar.bottom, w: ar.width, h: ar.height },
      badge: b,
      escapesTile: {
        right: +((b.right + ring) - ar.right).toFixed(2),
        top: +((ar.top) - (b.top - ring)).toFixed(2),
        left: +(ar.left - (b.left - ring)).toFixed(2),
        bottom: +((b.bottom + ring) - ar.bottom).toFixed(2),
      },
      fullyInsideTile: (b.left - ring) >= ar.left - 0.5 && (b.right + ring) <= ar.right + 0.5
        && (b.top - ring) >= ar.top - 0.5 && (b.bottom + ring) <= ar.bottom + 0.5,
      clippedByRail: +Math.max(0, (b.right + ring) - rr.right, rr.left - (b.left - ring)).toFixed(2),
      gapToCopy: cr ? +(cr.left - b.right).toFixed(2) : null,
      // how much of the glyph tile the badge covers
      coversGlyphPct: +(((Math.min(b.right, ar.right) - Math.max(b.left, ar.left))
        * (Math.min(b.bottom, ar.bottom) - Math.max(b.top, ar.top))) / (ar.width * ar.height) * 100).toFixed(1),
    });
  }
  return out;
};

function serve(html) {
  return new Promise((res) => {
    const srv = http.createServer((rq, r) => {
      r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      r.end(html);
    });
    srv.listen(0, '127.0.0.1', () => res({ srv, port: srv.address().port }));
  });
}

(async () => {
  const browser = await launchAny();
  const rows = [];
  for (const labels of [true, false]) {
    for (const width of [1280, 420]) {
      const { srv, port } = await serve(PAGE(labels));
      const page = await browser.newPage();
      await page.setViewportSize({ width, height: 800 });
      await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load' });
      const r = await page.evaluate(MEASURE);
      r.mode = labels ? 'labels' : 'compact';
      r.width = width;
      rows.push(r);
      const shot = path.join(ROOT, '.freebuff',
        'rail-lock-' + LABEL + '-' + r.mode + '-' + width + '.png');
      await page.locator('#shell-rail').screenshot({ path: shot });
      await page.close();
      srv.close();
    }
  }
  await browser.close();

  console.log('=== ' + LABEL + ' ' + JSON.stringify(CAND) + ' ===');
  for (const r of rows) {
    const t = r.tabs[0];
    if (!t) { console.log(r.mode + '/' + r.width + ': no locked tabs'); continue; }
    // Positive = room left before the rail's overflow:hidden would clip it.
    const marginToClip = +(r.rail.right - (t.badge.right + 2)).toFixed(2);
    console.log([
      (r.mode + '/' + r.width).padEnd(13),
      'railW=' + r.rail.width,
      'tile=' + t.tile.w + 'x' + t.tile.h,
      'badge=[' + t.badge.left + '..' + t.badge.right + ']',
      'escapes(T/R)=' + t.escapesTile.top + '/' + t.escapesTile.right,
      'insideTile=' + t.fullyInsideTile,
      'marginToClip=' + marginToClip,
      'gapToCopy=' + t.gapToCopy,
      'coversGlyph=' + t.coversGlyphPct + 'pct',
    ].join('  '));
  }
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

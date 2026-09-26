'use strict';
/**
 * .freebuff/rail-lock-badge.cjs — does the rail's LOCK badge fall outside its
 * component?
 *
 * User report: "some elements fall outside the component (locked icons needs
 * to be moved a bit further left so they are not offscreen)".
 *
 * The badge is a ::after pseudo, so it has no rect of its own. We measure the
 * ICON TILE it is positioned against, read the pseudo's used top/right/width,
 * and compute the badge rect geometrically — then compare it against every
 * clipping ancestor (#shell-rail has overflow: hidden !important, the icon
 * tile has a border-radius + border, .rail-tab-copy has overflow: hidden).
 *
 * Real stylesheet (src/shell/chrome/Rail.html is pure CSS) + the user's exact
 * markup, in BOTH rail modes and at the 480px mobile breakpoint.
 *
 * Run: node .freebuff/rail-lock-badge.cjs
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const RAIL_CSS = fs.readFileSync(path.join(ROOT, 'src/shell/chrome/Rail.html'), 'utf8')
  .replace(/^[\s\S]*?<style>/, '').replace(/<\/style>[\s\S]*$/, '');
const PREAMBLE = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_preamble.css'), 'utf8');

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

// The markup exactly as reported: briefing selected, Active + Summary locked.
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

const PAGE = (labels) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${PREAMBLE}
${RAIL_CSS}
/* The rail cascade keys off "#shell.sidebar-labels #shell-rail", so the
   wrapper MUST carry id="shell" — with any other id the labels-mode rules
   silently never apply and the probe measures compact geometry. */
#shell { height: 640px; display: flex; }
#shell #shell-rail { display: flex !important; }
</style></head><body>
<div id="shell" class="${labels ? 'sidebar-labels' : ''}">
  <div id="shell-rail">${MARKUP}</div>
  <div style="flex:1"></div>
</div>
</body></html>`;

function serve(html) {
  return new Promise((res) => {
    const srv = http.createServer((req, r) => {
      r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      r.end(html);
    });
    srv.listen(0, '127.0.0.1', () => res({ srv, port: srv.address().port }));
  });
}

// Compute the badge rect from the tile rect + the pseudo's used offsets.
const MEASURE = (labels) => {
  const out = { mode: labels ? 'labels' : 'compact', tabs: [] };
  const rail = document.getElementById('shell-rail');
  const rr = rail.getBoundingClientRect();
  out.rail = { left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom,
    clientW: rail.clientWidth, scrollW: rail.scrollWidth };
  out.railOverflows = rail.scrollWidth > rail.clientWidth + 1;
  out.shellHasLabelsClass = document.getElementById('shell').className;

  for (const btn of rail.querySelectorAll('.rail-tab')) {
    const isLocked = btn.classList.contains('rail-locked');
    if (!isLocked) continue;
    const wrap = btn.querySelector('.rail-icon-wrap');
    const glyph = wrap ? wrap.querySelector('[aria-hidden="true"]') : null;
    const wrapDisplay = wrap ? getComputedStyle(wrap).display : 'none';
    // In labels mode the wrapper is display:contents, so the ::after that
    // actually paints is the one on the GLYPH element, not the wrapper.
    const anchor = wrapDisplay === 'contents' ? glyph : wrap;
    if (!anchor) { out.tabs.push({ id: btn.dataset.tab, error: 'no anchor' }); continue; }
    const ar = anchor.getBoundingClientRect();
    const cs = getComputedStyle(anchor, '::after');
    const w = parseFloat(cs.width) || 0;
    const h = parseFloat(cs.height) || 0;
    const top = parseFloat(cs.top);
    const right = parseFloat(cs.right);
    const badge = {
      left: ar.right - (isNaN(right) ? 0 : right) - w,
      right: ar.right - (isNaN(right) ? 0 : right),
      top: ar.top + (isNaN(top) ? 0 : top),
      bottom: ar.top + (isNaN(top) ? 0 : top) + h,
    };
    // The 2px ring in the box-shadow paints outside the badge box.
    const ring = 2;
    // What sits next to the tile — if the badge lands on the copy, the lock is
    // painting over the tab label, which is what "falls outside the component"
    // looks like in the labels layout (icon | copy | badge, all in one row).
    const copy = btn.querySelector('.rail-tab-copy');
    const copyShown = copy && getComputedStyle(copy).display !== 'none';
    const cr = copyShown ? copy.getBoundingClientRect() : null;
    const overlapCopy = cr ? Math.max(0, Math.min(badge.right, cr.right) - Math.max(badge.left, cr.left)) : 0;
    const rowR = btn.getBoundingClientRect();
    out.tabs.push({
      id: btn.dataset.tab,
      anchor: wrapDisplay === 'contents' ? 'glyph (wrapper is display:contents)' : 'wrapper',
      tile: { left: ar.left, right: ar.right, w: ar.width, h: ar.height },
      pseudo: { content: cs.content, top: cs.top, right: cs.right, w: cs.width, h: cs.height },
      badge,
      copy: cr ? { left: cr.left, right: cr.right } : null,
      // horizontal overlap between the lock badge and the tab's own label text
      overlapCopy: +overlapCopy.toFixed(2),
      row: { left: rowR.left, right: rowR.right, top: rowR.top, bottom: rowR.bottom },
      // how far the badge (with its ring) escapes the tile, per side
      spill: {
        rightOfTile: +((badge.right + ring) - ar.right).toFixed(2),
        leftOfTile: +(ar.left - (badge.left - ring)).toFixed(2),
        aboveTile: +(ar.top - (badge.top - ring)).toFixed(2),
        belowTile: +((badge.bottom + ring) - ar.bottom).toFixed(2),
      },
      outsideRail: {
        left: badge.left - ring < rr.left,
        right: badge.right + ring > rr.right,
        top: badge.top - ring < rr.top,
        bottom: badge.bottom + ring > rr.bottom,
      },
      // does it escape the round-cornered tile's own rounded box?
      escapesTile: (badge.right + ring) > ar.right + 0.5 || (badge.top - ring) < ar.top - 0.5,
    });
  }
  return out;
};

(async () => {
  const browser = await launchAny();
  const results = [];
  for (const labels of [true, false]) {
    for (const width of [1280, 420]) {
      const { srv, port } = await serve(PAGE(labels));
      const page = await browser.newPage();
      await page.setViewportSize({ width, height: 800 });
      await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load' });
      const r = await page.evaluate(MEASURE, labels);
      r.width = width;
      results.push(r);
      await page.close();
      srv.close();
    }
  }
  await browser.close();
  console.log(JSON.stringify(results, null, 1));
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

'use strict';
/**
 * .freebuff/rail-lock-real.cjs — the REAL served rail, with the real widths.
 *
 * The synthetic probe showed the lock badge escaping its icon tile by 6-7px,
 * but reported "outside rail: no" — because the fixture rail is not the real
 * one. In the real app the rail is narrow, and #shell-rail has
 * `overflow: hidden !important`, so the deciding question is whether the badge
 * (plus its 2px ring) crosses the rail's own clip edge.
 *
 * Forces the locked state on Active + Summary exactly as RailMounts does
 * (`.rail-locked` + aria-disabled), then screenshots the rail and reports the
 * badge's geometry against the clip box.
 *
 * Run: node .freebuff/rail-lock-real.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5015;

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

function serve() {
  const p = spawn(process.execPath, [path.join(ROOT, 'e2e', 'harness.mjs')], {
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('harness did not start')), 20000);
    p.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); setTimeout(() => res(p), 600); }
    });
    p.stderr.on('data', (d) => process.stderr.write(String(d)));
  });
}

const MEASURE = () => {
  const shell = document.getElementById('shell');
  const rail = document.getElementById('shell-rail');
  if (!shell || !rail) return { error: 'shell/rail not mounted' };
  const labels = shell.classList.contains('sidebar-labels');
  // Force the locked state the way RailMounts.mjs does.
  for (const id of ['active', 'summary']) {
    const b = rail.querySelector('[data-tab="' + id + '"]');
    if (!b) continue;
    b.classList.add('rail-locked');
    b.setAttribute('aria-disabled', 'true');
  }
  const rr = rail.getBoundingClientRect();
  const rs = getComputedStyle(rail);
  const out = {
    mode: labels ? 'labels' : 'compact',
    rail: {
      left: +rr.left.toFixed(2), right: +rr.right.toFixed(2), width: +rr.width.toFixed(2),
      clientWidth: rail.clientWidth, scrollWidth: rail.scrollWidth,
      overflowX: rs.overflowX, overflowY: rs.overflowY,
      horizontalScroll: rail.scrollWidth > rail.clientWidth + 1,
    },
    tabs: [],
  };
  for (const btn of rail.querySelectorAll('.rail-tab.rail-locked')) {
    const wrap = btn.querySelector('.rail-icon-wrap');
    const glyph = wrap ? wrap.querySelector('[aria-hidden="true"]') : null;
    const wrapDisplay = wrap ? getComputedStyle(wrap).display : 'none';
    const anchor = wrapDisplay === 'contents' ? glyph : wrap;
    if (!anchor) { out.tabs.push({ id: btn.dataset.tab, error: 'no anchor' }); continue; }
    const ar = anchor.getBoundingClientRect();
    const cs = getComputedStyle(anchor, '::after');
    const w = parseFloat(cs.width) || 0, h = parseFloat(cs.height) || 0;
    const top = parseFloat(cs.top) || 0, right = parseFloat(cs.right) || 0;
    const ring = 2; // the 0 0 0 2px box-shadow ring
    const badge = {
      left: ar.right - right - w,
      right: ar.right - right,
      top: ar.top + top,
      bottom: ar.top + top + h,
    };
    const copy = btn.querySelector('.rail-tab-copy');
    const copyShown = copy && getComputedStyle(copy).display !== 'none';
    const cr = copyShown ? copy.getBoundingClientRect() : null;
    out.tabs.push({
      id: btn.dataset.tab,
      anchor: wrapDisplay === 'contents' ? 'glyph' : 'wrapper',
      tile: { left: +ar.left.toFixed(2), right: +ar.right.toFixed(2), w: +ar.width.toFixed(2) },
      badge: Object.keys(badge).reduce((a, k) => (a[k] = +badge[k].toFixed(2), a), {}),
      // how much of the badge+ring is PAST the rail's clip edge
      clippedRight: +Math.max(0, (badge.right + ring) - rr.right).toFixed(2),
      clippedLeft: +Math.max(0, rr.left - (badge.left - ring)).toFixed(2),
      clippedTop: +Math.max(0, rr.top - (badge.top - ring)).toFixed(2),
      escapedTile: +Math.max(0, (badge.right + ring) - ar.right).toFixed(2),
      copyLeft: cr ? +cr.left.toFixed(2) : null,
      gapToCopy: cr ? +(cr.left - badge.right).toFixed(2) : null,
    });
  }
  return out;
};

(async () => {
  const srv = await serve();
  const browser = await launchAny();
  const out = {};
  try {
    for (const [label, w] of [['desktop', 1440], ['tablet', 900], ['phone', 390]]) {
      const page = await browser.newPage();
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!document.getElementById('shell-rail'), null, { timeout: 20000 });
      await page.waitForTimeout(900);
      // Force labels mode too, so both layouts are measured on the real CSS.
      for (const mode of ['compact', 'labels']) {
        await page.evaluate((m) => {
          const s = document.getElementById('shell');
          s.classList.toggle('sidebar-labels', m === 'labels');
        }, mode);
        await page.waitForTimeout(250);
        const r = await page.evaluate(MEASURE);
        out[label + '/' + mode] = r;
        if (label === 'desktop') {
          await page.locator('#shell-rail').screenshot({
            path: path.join(ROOT, '.freebuff', 'rail-lock-' + mode + '.png'),
          }).catch(() => {});
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

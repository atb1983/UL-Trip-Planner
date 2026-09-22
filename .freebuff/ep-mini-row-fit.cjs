'use strict';
/**
 * .freebuff/ep-mini-row-fit.cjs — the Elevation Profile card's COLLAPSED
 * preview row, measured in the real built app.
 *
 * User report: "this shows offset or out of the main container a bit (top and
 * bottom)" — the row printed in the report is
 *   <div class="widget-mini-preview ep-mini-preview">
 *     <div class="ep-mini-ico">…</div><div class="ep-mini-body">…</div>
 *
 * The collapsed card is ONE box owned by the stylesheet: 84px =
 * 1px border + 12px padding + 30px header + 28px preview row + 12px padding
 * + 1px border, and the row is `flex: 1 1 auto; padding: 0; overflow: hidden`.
 * A widget may style its preview CONTENTS, but its contents have to FIT the
 * 28px band — a taller visual is clipped rather than allowed to move anything.
 * This widget's own CSS still declares the pre-contract design ("the icon
 * drives the height: 32px + tight 4px padding"), so the icon overflows the
 * band at the top and the bottom.
 *
 * What this measures, per card and per element: the row's own box, each
 * child's box, and how far any child's box crosses the row's edges.
 *
 * Run: node .freebuff/ep-mini-row-fit.cjs   (exit 1 on any failure)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Mount the card on a visible host, collapse it the way the AT/registry
 *  does, and measure the row + every child against the row's box. */
const MEASURE = () => {
  const prev = document.getElementById('ep-row-host');
  if (prev) prev.remove();
  const host = document.createElement('div');
  host.id = 'ep-row-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:420px;z-index:99999;background:#0b1220;padding:8px;';
  host.innerHTML = '<div id="ep-row-slot" data-widget="ElevationProfile" class="grid-span-1"></div>';
  document.body.appendChild(host);

  // A saved route with a real elevation series, so the preview is the FILLED
  // one (the reported card carries a route name + a gain figure).
  const pts = [];
  for (let i = 0; i < 40; i++) {
    pts.push({ lat: 39.1 + i * 0.001, lon: -4.6 + i * 0.001, elev: 600 + Math.round(120 * Math.sin(i / 4)) });
  }
  try {
    window.localStorage.setItem('td_saved_routes', JSON.stringify([{
      id: 'ep-probe-1', name: 'Outing in malagon', distance: 12.4,
      ascent: 131, descent: 118,
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) }, properties: { elevation: pts.map((p) => p.elev) } },
      elevationPoints: pts,
    }]));
  } catch (_) { /* best effort */ }

  const slot = document.getElementById('ep-row-slot');
  const reg = window.WidgetRegistry;
  try {
    if (reg && typeof reg.mountSlots === 'function') reg.mountSlots(host, { locale: 'en', dashboard: true });
  } catch (_) { /* fall through to the direct mount */ }
  if (!slot.querySelector('.widget') && typeof window.mountElevationProfileWidget === 'function') {
    window.mountElevationProfileWidget(slot, {});
  }
  if (!slot.querySelector('.widget')) return { error: 'the card did not mount' };

  // Collapse exactly like the registry does (slot + mirrored wrapper).
  if (reg && typeof reg.setWidgetState === 'function') {
    try { reg.setWidgetState(slot, 'mini'); } catch (_) {}
  }
  const wrap = slot.querySelector('.widget');
  if (wrap.getAttribute('data-widget-state') !== 'mini') wrap.setAttribute('data-widget-state', 'mini');

  const cs = window.getComputedStyle(wrap);
  const wr = wrap.getBoundingClientRect();
  const row = wrap.querySelector(':scope > .widget-mini-preview');
  if (!row) return { error: 'no direct-child preview row' };
  const rr = row.getBoundingClientRect();
  const rcs = window.getComputedStyle(row);
  const kids = Array.prototype.slice.call(row.children);
  const head = wrap.querySelector(':scope > .w-h');
  const hr = head ? head.getBoundingClientRect() : null;

  const round = (n) => Math.round(n * 100) / 100;
  return {
    card: { h: round(wr.height), padTop: cs.paddingTop, padBottom: cs.paddingBottom, minH: cs.minHeight, height: cs.height },
    header: hr ? { h: round(hr.height) } : null,
    row: {
      h: round(rr.height),
      top: round(rr.top), bottom: round(rr.bottom),
      padTop: rcs.paddingTop, padBottom: rcs.paddingBottom,
      marginTop: rcs.marginTop,
      gap: rcs.gap,
      overflow: rcs.overflow,
    },
    children: kids.map((el) => {
      const b = el.getBoundingClientRect();
      const s = window.getComputedStyle(el);
      return {
        cls: String(el.className),
        h: round(b.height), w: round(b.width),
        padTop: s.paddingTop, padBottom: s.paddingBottom,
        // how far this child's box crosses the row's own edges
        overTop: round(rr.top - b.top),
        overBottom: round(b.bottom - rr.bottom),
      };
    }),
    // the row's own content box vs the tallest child
    rowInner: round(rr.height - parseFloat(rcs.paddingTop) - parseFloat(rcs.paddingBottom)),
    clippedByCard: round(wrap.scrollHeight - wrap.clientHeight),
  };
};

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  let m = null;
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.WidgetRegistry && window.BaseWidget), null, { timeout: 45000 });
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
        window.WidgetRegistry._pluginUnavailable = function () { return false; };
      }
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    m = await page.evaluate(MEASURE);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(__dirname, 'ep-mini-row-fit.png') });
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) { /* noop */ }
  }

  console.log(JSON.stringify(m, null, 2));
  console.log('');

  ok('the card mounted and collapsed', m && !m.error, m && m.error);
  ok('the card is the one uniform collapsed height (84px)', m && m.card.h === 84, m && String(m.card.h));
  ok('the preview row is the shared 28px band', m && m.row.h === 28, m && String(m.row.h));
  ok('the card does not restate the row\'s box (row padding is 0/0)',
    m && m.row.padTop === '0px' && m.row.padBottom === '0px',
    m && (m.row.padTop + '/' + m.row.padBottom));
  ok('no preview child is taller than the row band',
    m && m.children.every((c) => c.h <= m.row.h), m && JSON.stringify(m.children.map((c) => c.cls + '=' + c.h)));
  ok('no preview child crosses the row\'s top edge',
    m && m.children.every((c) => c.overTop <= 0.5), m && JSON.stringify(m.children.map((c) => c.cls + ' overTop=' + c.overTop)));
  ok('no preview child crosses the row\'s bottom edge',
    m && m.children.every((c) => c.overBottom <= 0.5), m && JSON.stringify(m.children.map((c) => c.cls + ' overBottom=' + c.overBottom)));
  ok('nothing is clipped by the card box', m && m.clippedByCard <= 1, m && String(m.clippedByCard));
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

  let failed = 0;
  for (const c of checks) {
    console.log((c.p ? '  ok   ' : '  FAIL ') + c.n + (c.p ? '' : '   <-- ' + c.d));
    if (!c.p) failed++;
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });

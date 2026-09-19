'use strict';
/**
 * .freebuff/route-detail-dedupe.cjs — the applied-route detail row in the
 * SERVED designer (headless Chromium against public/), checked for repeats.
 *
 * User report: the `.td-route-applied-detail` row "is repeating data".
 * Before: an all-untyped route read "2 waypoints · 📍2" (the breakdown restated
 * the total), a tagged route read "2 stops 4 waypoints · …" (two counts of the
 * same list, two different numbers), and the cache state could appear on both
 * the status chip and the shared offline control in the same row.
 *
 * Checks: no stop counter, the count stated once, a tagged route keeping its
 * informative breakdown, one cache statement per row, and the map card's own
 * strip left alone.
 *
 * Run: node .freebuff/route-detail-dedupe.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4937;
const MADRID = { name: 'Madrid', lat: 38.9733, lon: -3.9198 };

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

const DUMP = () => {
  const canvas = document.getElementById('shell-canvas');
  const txt = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const chip = canvas.querySelector('#td-route-applied');
  const detail = chip ? chip.querySelector('.td-route-applied-detail') : null;
  const card = canvas.querySelector('#td-canvas-route-details');
  // Every VISIBLE descendant of the detail row that names a cache state — the
  // row must never say "Cached" twice.
  // A node counts only when IT and every ancestor are visible — a hidden
  // control's label still contributes textContent, which is exactly how a
  // duplicated line hides from a naive reading.
  const visible = (el) => {
    let n = el;
    while (n && n !== detail) {
      if (n.hidden) return false;
      n = n.parentElement;
    }
    return true;
  };
  const leaves = (sel) => Array.prototype.slice.call(detail ? detail.querySelectorAll(sel) : [])
    .filter(visible).map((el) => txt(el));
  const cacheChipTexts = leaves('.td-route-status-item.is-cache');
  const partialChipTexts = leaves('.td-route-status-item.is-partial');
  const cacheCtrlTexts = leaves('[data-bind="td-route-cache"], [data-bind="td-route-cache-hint"]');
  return {
    chipText: txt(chip),
    anyStopsEl: !!canvas.querySelector('#td-route-detail-stops'),
    waypoints: txt(canvas.querySelector('#td-route-detail-waypoints')),
    waypointsTitle: (() => {
      const el = canvas.querySelector('#td-route-detail-waypoints');
      return el ? (el.getAttribute('title') || '') : null;
    })(),
    detailText: txt(detail),
    cacheControls: {
      chips: cacheChipTexts.concat(partialChipTexts),
      control: cacheCtrlTexts,
      // Controls (not text nodes) that state a cache state in this row.
      stating: (cacheChipTexts.length ? 1 : 0) + (partialChipTexts.length ? 1 : 0)
        + (cacheCtrlTexts.length ? 1 : 0),
    },
    cache: {
      chipText: txt(canvas.querySelector('.td-route-status-item.is-cache')),
      chipHidden: !!((canvas.querySelector('.td-route-status-item.is-cache') || {}).hidden),
      partialHidden: !!((canvas.querySelector('.td-route-status-item.is-partial') || {}).hidden),
      btnText: txt(canvas.querySelector('[data-bind="td-route-cache"]')),
      btnHidden: !!((canvas.querySelector('[data-bind="td-route-cache"]') || {}).hidden),
      hintHidden: !!((canvas.querySelector('[data-bind="td-route-cache-hint"]') || {}).hidden),
    },
    mapCard: card ? { visible: !card.hidden, text: txt(card) } : null,
  };
};

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.evaluate((madrid) => {
    try {
      if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
        window.globalLocationStore.getHomeLocationFlat = function () { return madrid; };
      } else {
        window.globalLocationStore = { getHomeLocationFlat: function () { return madrid; } };
      }
    } catch (e) {}
  }, MADRID);
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });

  // The user's shape: two UNTYPED waypoints.
  const PLAIN = {
    id: 'r-plain', name: 'Ciudad Real → Camp', activity: 'hiking', transportMode: 'walk',
    distance: 7.7, duration: 5580, ascent: 74,
    waypoints: [{ name: 'Start', lat: 38.98, lon: -3.92 }, { name: 'Camp', lat: 39.05, lon: -3.99 }],
    routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.92, 38.98], [-3.99, 39.05]] } },
  };
  // Tagged waypoints: the breakdown carries real information and must stay.
  const TAGGED = Object.assign({}, PLAIN, {
    id: 'r-tagged', name: 'Tagged Loop',
    waypoints: [
      { name: 'Start', lat: 38.98, lon: -3.92 },
      { name: 'Spring', lat: 39.0, lon: -3.94, pointType: 'water' },
      { name: 'Cairn', lat: 39.02, lon: -3.96, pointType: 'summit' },
      { name: 'Camp', lat: 39.05, lon: -3.99 }
    ],
  });

  const mount = async (route) => {
    await page.evaluate((r) => {
      const canvas = document.getElementById('shell-canvas');
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { route: r });
      }
    }, route);
    await page.waitForSelector('#td-route-applied', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1600);
    return page.evaluate(DUMP);
  };

  const plain = await mount(PLAIN);
  const tagged = await mount(TAGGED);
  console.log('\nPLAIN  ' + JSON.stringify(plain, null, 2));
  console.log('\nTAGGED ' + JSON.stringify(tagged, null, 2));

  // ── No stop counter (the waypoint counter owns the count) ─────────────
  ok('the row carries no stop counter at all', !plain.anyStopsEl && !tagged.anyStopsEl,
    'plain=' + plain.anyStopsEl + ' tagged=' + tagged.anyStopsEl);

  // ── The count is stated once ─────────────────────────────────────────
  ok('an all-untyped route states the count once',
    plain.waypoints === '2 waypoints', JSON.stringify(plain.waypoints));
  ok('it does not restate the total as a 📍 bucket',
    !!plain.waypoints && plain.waypoints.indexOf('📍') === -1, JSON.stringify(plain.waypoints));
  ok('the types still travel in the accessible title',
    !!plain.waypointsTitle && plain.waypointsTitle.indexOf('2 waypoints') === 0
    && plain.waypointsTitle.indexOf('📍') !== -1, JSON.stringify(plain.waypointsTitle));

  // ── A tagged route keeps its informative breakdown ────────────────────
  ok('a tagged route keeps the per-type breakdown',
    !!tagged.waypoints && tagged.waypoints.indexOf('4 waypoints') === 0
    && tagged.waypoints.indexOf('💧1') !== -1, JSON.stringify(tagged.waypoints));

  // ── One cache statement per row ───────────────────────────────────────
  for (const [name, d] of [['plain', plain], ['tagged', tagged]]) {
    // ONE visible control states the cache state. "Partial" already means
    // cached, so the pair was the same fact twice.
    ok(name + ': one control states the cache state',
      d.cacheControls.stating <= 1,
      JSON.stringify({ stating: d.cacheControls.stating, chips: d.cacheControls.chips, control: d.cacheControls.control }));
    ok(name + ': the chips never say "Cached" and "Partial" together',
      !(d.cacheControls.chips.length === 2),
      JSON.stringify(d.cacheControls.chips));
  }
  ok('the offline control keeps its own state label when it is the visible one',
    plain.cache.btnHidden ? true : /Cached/i.test(String(plain.cache.btnText || '')),
    JSON.stringify(plain.cache.btnText));

  // ── The map card's strip is untouched (it owns the path + elevation pair) ─
  ok('the map card still carries the route strip',
    !!plain.mapCard && plain.mapCard.visible
    && /Ascent/i.test(String(plain.mapCard.text || ''))
    && /Descent/i.test(String(plain.mapCard.text || '')),
    plain.mapCard && plain.mapCard.text);
  ok('the detail row stops repeating the map card\u2019s path',
    !!plain.detailText && plain.detailText.indexOf('→') === -1, plain.detailText);

  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' dedupe checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

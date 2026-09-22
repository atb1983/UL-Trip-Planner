'use strict';
/**
 * .freebuff/water-radar-empty-copy.cjs — how many times the water-radar card
 * says "we don't have waypoints", read off the REAL served app (headless
 * Chromium against public/).
 *
 * User report: "we repeat that we don't have waypoints many times. remove
 * duplicated info." On the reported card the same fact appeared four times at
 * once: the header chip (`NO SOURCES TAGGED`), the mini capsule (hidden in the
 * expanded state, so it is not counted there), the hero's sub line
 * ("No water points on this route yet. Tag waypoints on the map.") and the
 * list's own line ("No water waypoints on this route yet.").
 *
 * Counted on VISIBLE text (innerText respects the CSS that hides the mini row
 * in the expanded card) as well as on the raw markup, for both widget states.
 *
 * Run: node .freebuff/water-radar-empty-copy.cjs    (exit 1 on any failure)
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Mount the widget on the dashboard slot when the shell rendered one, else
 * on a throwaway host — the card's own render is identical either way. */
const MOUNT = () => {
  let slot = document.getElementById('slot-water-radar');
  if (!slot) {
    slot = document.createElement('div');
    slot.id = 'slot-water-radar';
    slot.style.cssText = 'position:fixed;left:-9999px;top:0;width:420px;';
    document.body.appendChild(slot);
  }
  // A started trip with a route but no water/food/shelter waypoints tagged —
  // the reported state (the card says ROUTE DATA while listing nothing).
  try {
    window.localStorage.setItem('mission_deployed_at', new Date(Date.now() - 3600000).toISOString());
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Malagon', originLat: 39.16, originLon: -4.68,
      destination: 'Madrid', destLat: 40.41, destLon: -3.70,
      activity: 'hike', durationDays: 1, distance: 42.5,
    }));
  } catch (_) { /* storage is best-effort here */ }
  const mount = window.mountNearbyTrailsWidget || (window.WidgetRegistry && window.WidgetRegistry.mount);
  if (typeof window.mountNearbyTrailsWidget !== 'function') return { error: 'no mountNearbyTrailsWidget' };
  slot.innerHTML = '';
  window.mountNearbyTrailsWidget(slot);
  return { ok: true };
};

const READ = () => {
  const slot = document.getElementById('slot-water-radar');
  if (!slot) return { error: 'no slot' };
  const card = slot.querySelector('.nearby-trails-widget') || slot;
  const visible = String(card.innerText || card.textContent || '');
  const raw = String(card.textContent || '');
  const count = (hay, re) => (hay.match(re) || []).length;
  const state = (card.getAttribute && card.getAttribute('data-widget-state')) || '(expanded)';
  return {
    state: state,
    visibleText: visible.replace(/\s+/g, ' ').trim(),
    visibleEmptyHits: count(visible, /no water points|no water waypoints|no poi sources yet|no sources tagged/gi),
    rawEmptyHits: count(raw, /no water points|no water waypoints|no poi sources yet|no sources tagged/gi),
    metaText: (() => {
      const m = card.querySelector('.w-meta');
      return m ? String(m.textContent || '').trim() : null;
    })(),
    hasHero: !!card.querySelector('.wr-hero-carry'),
    hasPoiList: !!card.querySelector('.wr-poi-list'),
    hasEmptyBox: !!card.querySelector('.wr-empty-cat'),
    emptyBoxText: (() => {
      const b = card.querySelector('.wr-empty-cat');
      return b ? String(b.textContent || '').trim() : null;
    })(),
  };
};

async function main() {
  const child = await startHarness();
  const browser = await launchAny();
  let expanded = null;
  let mini = null;
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));

    await page.addInitScript((port) => {
      try {
        window.localStorage.clear();
        window.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.98, lon: -3.93 }));
        window.localStorage.setItem('user_location_name', 'Ciudad Real');
        window.localStorage.setItem('plugin_weather', 'true');
        window.localStorage.setItem('plugin_map', 'true');
        window.localStorage.setItem('td_weather_demo', 'false');
      } catch (_) { /* noop */ }
    }, PORT);

    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.globalShellMode !== 'undefined', null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('dashboard');
    });
    await page.waitForSelector('#slot-water-radar', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1200);

    const mounted = await page.evaluate(MOUNT);
    await page.waitForTimeout(600);
    expanded = await page.evaluate(READ);

    // The collapsed card is its own state: the head + the mini row, which must
    // still state the fact exactly once (the header badge is gone).
    mini = await page.evaluate(() => {
      const slot = document.getElementById('slot-water-radar');
      const card = slot && (slot.querySelector('.nearby-trails-widget') || slot);
      if (!card) return { error: 'no card' };
      card.setAttribute('data-widget-state', 'mini');
      return null;
    });
    await page.waitForTimeout(300);
    mini = await page.evaluate(READ);
    await page.screenshot({ path: path.join(__dirname, 'water-radar-empty-copy.png') });
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) { /* noop */ }
  }

  console.log('mounted:', JSON.stringify({})); // placeholder — details printed below
  console.log('expanded:', JSON.stringify(expanded, null, 2));
  console.log('mini:', JSON.stringify(mini, null, 2));

  ok('the card rendered', expanded && !expanded.error && expanded.visibleText.length > 0, JSON.stringify(expanded));
  ok('expanded: the empty fact is stated exactly ONCE in visible text',
    expanded && expanded.visibleEmptyHits === 1, expanded && String(expanded.visibleEmptyHits));
  ok('expanded: no header badge states it again', expanded && expanded.metaText === null, expanded && String(expanded.metaText));
  ok('expanded: no phantom hero (its label/value/badge all claim a source)',
    expanded && expanded.hasHero === false, expanded && String(expanded.hasHero));
  ok('expanded: no empty list box repeating the sentence',
    expanded && expanded.hasPoiList === false, expanded && String(expanded.hasPoiList));
  ok('expanded: the one statement lives in the body empty box',
    expanded && expanded.hasEmptyBox === true && /no water points/i.test(String(expanded.emptyBoxText)),
    expanded && String(expanded.emptyBoxText));
  ok('expanded: the statement carries the action',
    expanded && /tag waypoints on the map|mark sources on the route map/i.test(String(expanded.emptyBoxText)),
    expanded && String(expanded.emptyBoxText));
  ok('mini: the collapsed card states it once too',
    mini && mini.visibleEmptyHits === 1, mini && String(mini.visibleEmptyHits));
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

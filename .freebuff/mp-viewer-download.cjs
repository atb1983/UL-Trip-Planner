'use strict';
/**
 * .freebuff/mp-viewer-download.cjs — the Map panel's ⋮ "Download map" item in a
 * READ-ONLY route viewer, driven in the REAL built app (headless Chromium).
 *
 * Question: the Saved Routes CTA downloads a route's map offline, and the Map
 * panel's ⋮ menu carries the same item. In a viewer, is that item live (bound to
 * the shared OfflineMapAction) or a rendered-but-inert control?
 *
 * The item is painted by the shared controller: if it is bound at all, the price
 * of the area appears in its `[data-cache-hint]` sub-line and its label follows
 * the real cache state. So the harness reads those two nodes, clicks the item,
 * and watches the `[offline-map]` / `[tile-cache]` diagnostics I added for the
 * same flow — a click that reaches the shared action always narrates itself.
 *
 * Run: node .freebuff/mp-viewer-download.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4981;
// A deliberately TIGHT route whose record carries a custom window (zoom 12 only),
// so the warm is a handful of tiles instead of two thousand: the point is the
// WIRING, and the window doubles as the probe for "does the viewer warm what the
// record says Saved Routes measures?".
const ROUTE_WPS = [
  { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
  { lat: 40.004, lon: -3.004, name: 'Roadhead', type: 'dest' },
];
const ROUTE_ID = 'r-dl';
const SEED_ROUTE = {
  id: ROUTE_ID,
  name: 'Download probe',
  activity: 'hiking',
  transportMode: 'walk',
  distance: 0.6,
  duration: 600,
  waypoints: ROUTE_WPS,
  // The persisted window Saved Routes would measure this route with.
  mapCacheZoomMin: 12,
  mapCacheZoomMax: 12
};

async function launchAny() {
  const cached = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(cached)) tries.push({ executablePath: cached });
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

/** Mount the read-only route viewer and wait until its chrome + ⋮ exist. */
async function mountViewer(page) {
  return page.evaluate(async ([wps, RID]) => {
    const insp = window.globalRightInspector;
    if (typeof window.globalIsPluginEnabled === 'function') window.globalIsPluginEnabled = function () { return true; };
    const registered = insp && typeof insp.getPanel === 'function' ? !!insp.getPanel('map') : false;
    if (!registered && window.MapPanel) { try { insp.registerPanel('map', window.MapPanel); } catch (_) {} }
    try { insp.mountPanel('map', { readOnly: true, routeId: RID, routeName: 'Download probe', waypoints: wps }, { fullscreen: true }); }
    catch (e) { return { error: String((e && e.message) || e) }; }
    for (let i = 0; i < 60; i++) {
      const host = document.getElementById('map-inline-container');
      if (host && host.querySelector('.leaflet-container') && document.getElementById('mp-more-btn')) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    return {
      readOnly: !!document.querySelector('.mp-viewonly'),
      moreBtn: !!document.getElementById('mp-more-btn'),
      seam: typeof (window.OfflineMapAction && window.OfflineMapAction.attach) === 'function',
      savedRoutes: (window.SavedRoutesPanel && typeof window.SavedRoutesPanel.getRoutes === 'function')
        ? window.SavedRoutesPanel.getRoutes().length : -1,
    };
  }, [ROUTE_WPS, ROUTE_ID]);
}

/** Press the ⋮ Download item (the menu must be OPEN) and settle. */
async function clickDownload(page, logs) {
  logs.length = 0;
  await page.click('#mp-more-dlmap');
  await page.waitForTimeout(6000);   // a warm of a few tiles, then the verdict
  return { item: await page.evaluate(READ_ITEM),
    flow: logs.filter((l) => /\[offline-map\]|\[tile-cache\]/.test(l)) };
}

/** Read the ⋮ item exactly as a user sees it. */
const READ_ITEM = () => {
  const item = document.getElementById('mp-more-dlmap');
  if (!item) return null;
  const label = item.querySelector('[data-cache-label]');
  const hint = item.querySelector('[data-cache-hint]');
  return {
    present: true,
    visible: !item.hasAttribute('hidden') && item.offsetParent !== null,
    label: label ? String(label.textContent).trim() : null,
    hint: hint ? String(hint.textContent).trim() : null,
    hintHidden: hint ? hint.hasAttribute('hidden') : null,
    state: item.getAttribute('data-cache-state'),
    title: item.getAttribute('title'),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const logs = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => logs.push(String(m.text())));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });
  await page.evaluate((route) => {
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    // The viewer's route must EXIST as a saved record: that is what makes the
    // "does the download record its window on it?" assertion meaningful.
    window.localStorage.setItem('td_saved_routes', JSON.stringify([route]));
  }, SEED_ROUTE);
  await page.waitForTimeout(200);

  const mount = await mountViewer(page);
  console.log('MOUNT ' + JSON.stringify(mount));
  ok('a read-only route viewer offers the ⋮ menu', mount.readOnly && mount.moreBtn, JSON.stringify(mount));
  ok('the shared OfflineMapAction seam is up', mount.seam === true, String(mount.seam));

  // Give the controller's async estimate a chance to paint before reading it.
  await page.waitForTimeout(1500);
  const before = await page.evaluate(READ_ITEM);
  console.log('ITEM BEFORE ' + JSON.stringify(before));
  ok('the ⋮ menu renders a Download-map item in a viewer',
    !!(before && before.present), JSON.stringify(before));
  ok('the item is PAINTED BY the shared controller (its sub-line carries the area price)',
    !!(before && before.hint && /~?\s*[\d.,]+\s*(B|KB|MB|GB)/i.test(before.hint)),
    JSON.stringify(before));

  // ── Open the menu the way a user does, then press the item ──
  await page.click('#mp-more-btn');
  await page.waitForTimeout(200);
  const open = await page.evaluate(() => {
    const pop = document.getElementById('mp-more-popover');
    const btn = document.getElementById('mp-more-btn');
    return {
      popoverVisible: !!pop && !pop.hasAttribute('hidden'),
      ariaExpanded: btn ? btn.getAttribute('aria-expanded') : null,
    };
  });
  console.log('POPOVER ' + JSON.stringify(open));
  ok('the ⋮ menu opens in a viewer', open.popoverVisible && open.ariaExpanded === 'true', JSON.stringify(open));

  const first = await clickDownload(page, logs);
  const after = first.item;
  const flowLogs = first.flow;
  console.log('ITEM AFTER ' + JSON.stringify(after));
  console.log('FLOW LOGS ' + JSON.stringify(flowLogs, null, 1));
  ok('pressing the item STARTS the offline-map flow (it narrates itself)',
    flowLogs.some((l) => /download start/.test(l)),
    JSON.stringify(flowLogs.slice(0, 3)));
  ok('...and the flow reaches a verdict', flowLogs.some((l) => /verdict|warm result|warm done/.test(l)),
    JSON.stringify(flowLogs.slice(-3)));
  ok('the item reflects the new cache state after the click',
    !!(after && (after.label !== (before && before.label)
      || after.state !== (before && before.state)
      || after.hint !== (before && before.hint))),
    JSON.stringify({ before, after }));

  // ── The window the viewer warms is the window the ROUTE is measured in ──
  // The record says zoom 12 ONLY. Warming the panel's old fixed 12–16 window
  // over this bbox is ~48 000 tiles (measured: "missing": 47949); the recorded
  // window is single digits. So the coverage read — and the price the item
  // showed before the click — is what proves which window was used.
  const coverage = flowLogs.find((l) => /coverage read/.test(l)) || '';
  const total = (coverage.match(/"total":(\d+)/) || [])[1];
  ok('the viewer warms the window recorded on the route (zoom 12), not the panel default (12-16)',
    !!total && Number(total) <= 20, coverage);
  ok('...and the price it showed before the click was the small window\u2019s',
    !!(before && /KB|^~?\s*\d+\s*B/i.test(before.hint || '')), JSON.stringify(before && before.hint));

  // ── A viewer's download must be recorded on the route it is showing ──
  const recorded = await page.evaluate((id) => {
    const routes = (window.SavedRoutesPanel && typeof window.SavedRoutesPanel.getRoutes === 'function')
      ? window.SavedRoutesPanel.getRoutes() : [];
    const r = routes.filter((x) => String(x.id) === String(id))[0] || null;
    return r ? {
      id: r.id,
      mapCachedAt: r.mapCachedAt || null,
      tileId: r.mapCacheTileId || null,
      zoomMin: r.mapCacheZoomMin,
      zoomMax: r.mapCacheZoomMax
    } : null;
  }, ROUTE_ID);
  console.log('ROUTE RECORD ' + JSON.stringify(recorded));
  ok('the viewer\u2019s download marks the route it shows as downloaded (mapCachedAt)',
    !!(recorded && recorded.mapCachedAt), JSON.stringify(recorded));
  ok('...and records the window that was warmed, so every surface measures the same tiles',
    !!(recorded && recorded.zoomMax === 12 && recorded.zoomMin === 12 && recorded.tileId),
    JSON.stringify(recorded));
  // ── Phase 2: the area is ALREADY cached, and the route has no marker ──
  // The tile cache is shared with ordinary browsing, so an area can be 100%
  // stored while the route carries no download marker — the control then offers
  // "Download map" for something that is already offline. The warm has nothing
  // to fetch, and this used to be reported as a FAILURE ("Could not cache the
  // map — check your connection"), leaving the control stuck on "↻ Retry" and
  // never recording the marker that would have flipped it to Cached (user
  // report: `[offline-map] download verdict: FAILED … warm done {attempted: 0,
  // skipped: 834, verified 834, verifiedAll: true}`). Drop the marker, keep the
  // tiles — the SW cache survives the reload — and press again.
  await page.evaluate((route) => {
    const bare = Object.assign({}, route);
    delete bare.mapCachedAt;
    delete bare.mapCacheTileId;
    window.localStorage.setItem('td_saved_routes', JSON.stringify([bare]));
  }, SEED_ROUTE);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });
  await page.evaluate(() => {
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });
  await mountViewer(page);
  await page.waitForTimeout(1500);
  const before2 = await page.evaluate(READ_ITEM);
  console.log('ITEM BEFORE (marker dropped, tiles kept) ' + JSON.stringify(before2));
  ok('with the marker gone the control offers Download again (the tiles are still there)',
    !!(before2 && before2.label && /Download/i.test(before2.label)), JSON.stringify(before2));
  await page.click('#mp-more-btn');
  await page.waitForTimeout(200);
  const second = await clickDownload(page, logs);
  console.log('ITEM AFTER (already stored) ' + JSON.stringify(second.item));
  console.log('FLOW LOGS 2 ' + JSON.stringify(second.flow, null, 1));
  const coverage2 = second.flow.find((l) => /coverage read/.test(l)) || '';
  ok('the second press finds every tile already cached (nothing to fetch)',
    /"missing":0/.test(coverage2), coverage2);
  ok('a warm with nothing to fetch is NOT reported as a failure',
    !second.flow.some((l) => /verdict: FAILED/.test(l)), JSON.stringify(second.flow.filter((l) => /verdict/.test(l))));
  ok('...it reports success (the no-op is explained, not mistaken for a dead connection)',
    second.flow.some((l) => /verdict: OK \(nothing to fetch/.test(l)),
    JSON.stringify(second.flow.filter((l) => /verdict/.test(l))));
  ok('...and the control reaches Cached instead of sticking on Retry',
    !!(second.item && second.item.state === 'cached' && second.item.label && /Cached/.test(second.item.label)),
    JSON.stringify(second.item));
  const recorded2 = await page.evaluate((id) => {
    const routes = (window.SavedRoutesPanel && typeof window.SavedRoutesPanel.getRoutes === 'function')
      ? window.SavedRoutesPanel.getRoutes() : [];
    const r = routes.filter((x) => String(x.id) === String(id))[0] || null;
    return r ? { id: r.id, mapCachedAt: r.mapCachedAt || null, zoomMin: r.mapCacheZoomMin } : null;
  }, ROUTE_ID);
  ok('...and the marker the route was missing is now recorded (the state self-heals)',
    !!(recorded2 && recorded2.mapCachedAt), JSON.stringify(recorded2));
  ok('no page errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));

  console.log('');
  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log('  ' + (c.p ? '\u2713' : '\u2717') + ' ' + c.n + (c.d ? '  [' + c.d + ']' : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  await browser.close();
  harness.kill();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });

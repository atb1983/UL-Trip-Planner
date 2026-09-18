'use strict';
/**
 * .freebuff/viewer-map-tools.cjs — the map VIEWER's control set, measured on the
 * real rendered map in the built app.
 *
 * User request: "Map view only show the user's position and this button" — the
 * read-only full map (Saved Routes route preview, Map panel viewer, expanded
 * preview) keeps 📍 locate-me and hides the EDITING tools (🧭 reset view, 📏
 * measure) plus the right-click context menu; the 180px condensed thumbnail
 * still hides the whole stack, and the editable canvas is untouched.
 *
 * The probe mounts the Saved Routes panel over a seeded route (its preview IS a
 * read-only full map), then:
 *   1. measures the real computed display of locate / reset / measure,
 *   2. hit-tests the locate anchor so "visible" means clickable,
 *   3. clicks it with a stubbed geolocation API and checks the "You are here"
 *      position pin lands on the map (the user's POSITION, not just a button),
 *   4. toggles the host classes to prove the other two contracts (editable
 *      canvas keeps all three; a condensed thumbnail keeps none),
 *   5. proves the panel no longer draws its own duplicate locate chip.
 *
 * Run: node .freebuff/viewer-map-tools.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4953;
const ROUTE_ID = 'sr-viewer-tools';

function seededRoute() {
  return {
    id: ROUTE_ID,
    name: 'Viewer Tools Route',
    activity: 'hiking',
    transportMode: 'walk',
    distance: 12.4,
    duration: 5400,
    difficulty: 1,
    ascent: 320,
    descent: 300,
    createdAt: Date.now(),
    waypoints: [
      { name: 'Start', lat: 40.4168, lon: -3.7038 },
      { name: 'Mid', lat: 40.45, lon: -3.75 },
      { name: 'End', lat: 40.48, lon: -3.79 },
    ],
    routeFeature: {
      type: 'Feature',
      properties: {
        segments: [{ distance: 12400, duration: 5400, steps: [{ instruction: 'Head north', distance: 900 }] }],
      },
      geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-3.75, 40.45], [-3.79, 40.48]] },
    },
  };
}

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

/** Computed display of the three role anchors inside the shared control. */
const READ_TOOLS = () => {
  const host = document.getElementById('map-inline-container');
  if (!host) return { error: 'no preview host' };
  const ctrl = host.querySelector('.map-actions-ctrl');
  const pick = (cls) => {
    const el = host.querySelector('.map-actions-ctrl .' + cls) || host.querySelector('.' + cls);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      display: cs.display,
      visibility: cs.visibility,
      box: [Math.round(r.width), Math.round(r.height)],
      hidden: !(cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0),
      title: el.getAttribute('title'),
    };
  };
  return {
    hostClass: host.className,
    hasCtrl: !!ctrl,
    locate: pick('map-action-locate'),
    reset: pick('map-action-reset'),
    measure: pick('map-action-measure'),
    ctxPopoverDisplay: (() => {
      const p = host.querySelector('.map-ctx-popover');
      return p ? getComputedStyle(p).display : null;
    })(),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });

  // The harness page has no API, so the app raises its server-error overlay,
  // which owns a focus trap and would swallow pointer input.
  await page.evaluate(() => {
    try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });
  await page.waitForTimeout(200);

  // Stub geolocation so the locate button can be exercised headlessly, and let
  // the app think the map plugin is on (the harness boots it off).
  await page.evaluate(() => {
    window.__geo = { called: 0, opts: null };
    try {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: function (ok, err, opts) {
            window.__geo.called += 1;
            window.__geo.opts = opts || null;
            setTimeout(function () {
              ok({ coords: { latitude: 40.4168, longitude: -3.7038, accuracy: 25 } });
            }, 20);
          },
        },
      });
    } catch (e) { window.__geo.stubError = String(e && e.message); }
  });

  const mounted = await page.evaluate(async (cfg) => {
    try { localStorage.setItem('td_saved_routes', JSON.stringify([cfg.route])); } catch (_) {}
    const insp = window.globalRightInspector;
    if (typeof window.globalIsPluginEnabled === 'function') window.globalIsPluginEnabled = function () { return true; };
    const registered = insp && typeof insp.getPanel === 'function'
      ? !!insp.getPanel('saved-routes')
      : !!(insp && insp._panels && insp._panels.has && insp._panels.has('saved-routes'));
    if (!registered && window.SavedRoutesPanel) {
      try { insp.registerPanel('saved-routes', window.SavedRoutesPanel); } catch (_) {}
    }
    try { insp.mountPanel('saved-routes', { routeId: cfg.route.id }, { fullscreen: true }); } catch (_) {}
    // Wait for the preview's real Leaflet boot (the shared control arrives with it).
    for (let i = 0; i < 80; i++) {
      const host = document.getElementById('map-inline-container');
      if (host && host.querySelector('.leaflet-container') && host.querySelector('.map-actions-ctrl')) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const host = document.getElementById('map-inline-container');
    return {
      host: !!host,
      hostClass: host ? host.className : null,
      leaflet: !!(host && host.querySelector('.leaflet-container')),
      ctrl: !!(host && host.querySelector('.map-actions-ctrl')),
    };
  }, { route: seededRoute() });
  console.log('MOUNT ' + JSON.stringify(mounted));
  ok('the Saved Routes preview mounted a real Leaflet map with the shared control stack',
    mounted.host && mounted.leaflet && mounted.ctrl, JSON.stringify(mounted));
  ok('the preview host is the canonical read-only full-map host (map-readonly, not a thumbnail)',
    !!mounted.hostClass && /map-readonly/.test(mounted.hostClass) && !/mp-cond-map/.test(mounted.hostClass),
    mounted.hostClass);

  // ── 1. The viewer's control set, on the rendered element ──
  const viewer = await page.evaluate(READ_TOOLS);
  console.log('VIEWER ' + JSON.stringify(viewer));
  ok('📍 locate-me is visible in the viewer map',
    viewer.locate && !viewer.locate.hidden, JSON.stringify(viewer.locate));
  ok('🧭 reset view is hidden in the viewer map',
    viewer.reset && viewer.reset.display === 'none', JSON.stringify(viewer.reset));
  ok('📏 measure is hidden in the viewer map',
    viewer.measure && viewer.measure.display === 'none', JSON.stringify(viewer.measure));
  ok('the right-click context menu is hidden in the viewer map',
    viewer.ctxPopoverDisplay === 'none', String(viewer.ctxPopoverDisplay));
  ok('the navigation kit is untouched (zoom bar + the fit anchor are still there)',
    await page.evaluate(() => {
      const host = document.getElementById('map-inline-container');
      const zoom = host && host.querySelector('.leaflet-bar.leaflet-control-zoom');
      return !!zoom && getComputedStyle(zoom).display !== 'none' && !!zoom.querySelector('.map-fit-zoom-btn');
    }));

  // ── 2. "Visible" must mean clickable: hit-test the anchor's own centre ──
  const hit = await page.evaluate(() => {
    const el = document.querySelector('#map-inline-container .map-action-locate');
    if (!el) return { error: 'missing' };
    const r = el.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2);
    const cy = Math.round(r.top + r.height / 2);
    const top = document.elementFromPoint(cx, cy);
    return {
      cx: cx, cy: cy,
      topIsAnchor: top === el,
      topIsInsideAnchor: !!(top && el.contains(top)),
      topClass: top ? String(top.className) : null,
    };
  });
  console.log('HIT ' + JSON.stringify(hit));
  ok('the locate anchor is the topmost element at its own centre (a real click lands on it)',
    hit && (hit.topIsAnchor || hit.topIsInsideAnchor), JSON.stringify(hit));

  // ── 3. The button works: it must drop the user's position pin ──
  await page.click('#map-inline-container .map-action-locate');
  await page.waitForTimeout(600);
  const locateEffect = await page.evaluate(() => {
    const mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    const g = mi && mi._mvLocateGroup;
    let layers = 0;
    let latlng = null;
    if (g && typeof g.getLayers === 'function') {
      const ls = g.getLayers();
      layers = ls.length;
      for (let i = 0; i < ls.length; i++) {
        if (ls[i] && typeof ls[i].getLatLng === 'function') {
          const ll = ls[i].getLatLng();
          latlng = [Math.round(ll.lat * 1e4) / 1e4, Math.round(ll.lng * 1e4) / 1e4];
          break;
        }
      }
    }
    return {
      called: window.__geo ? window.__geo.called : null,
      opts: window.__geo ? window.__geo.opts : null,
      layers: layers,
      latlng: latlng,
      hasTooltip: !!(mi && mi.getContainer && /You are here/.test(mi.getContainer().innerHTML || '')),
    };
  });
  console.log('LOCATE ' + JSON.stringify(locateEffect));
  ok('clicking the viewer\'s locate button asks the browser for a position',
    locateEffect.called > 0, JSON.stringify(locateEffect.opts));
  ok('it drops the "You are here" position pin at the reported coordinates',
    locateEffect.layers >= 1 && locateEffect.latlng && locateEffect.latlng[0] === 40.4168
      && locateEffect.latlng[1] === -3.7038,
    JSON.stringify(locateEffect));

  // ── 4. The panel draws no duplicate locate affordance ──
  const duplicates = await page.evaluate(() => {
    const panel = document.querySelector('.rail-sheet-panel, #saved-routes-slot, .inspector-slot') || document;
    return {
      locateAnchors: document.querySelectorAll('#map-inline-container .map-action-locate').length,
      panelChips: panel.querySelectorAll('.sr-map-tool, #sr-map-locate, .sr-map-tools').length,
    };
  });
  console.log('DUPLICATES ' + JSON.stringify(duplicates));
  ok('exactly one locate control on the map (the shared one) — the panel chip is gone',
    duplicates.locateAnchors === 1 && duplicates.panelChips === 0, JSON.stringify(duplicates));

  // ── 5. The other two host contracts, proved by toggling the same host ──
  const contracts = await page.evaluate(() => {
    const host = document.getElementById('map-inline-container');
    const pick = (cls) => {
      const el = host.querySelector('.map-actions-ctrl .' + cls);
      return el ? getComputedStyle(el).display : null;
    };
    const orig = host.className;
    // Editable canvas: the class marker is the ONLY gate.
    host.className = orig.replace(/\bmap-readonly\b/g, '').replace(/\s+/g, ' ').trim();
    const editable = { locate: pick('map-action-locate'), reset: pick('map-action-reset'), measure: pick('map-action-measure') };
    // Condensed thumbnail: the whole stack goes.
    host.className = orig + ' mp-cond-map';
    const thumb = (() => {
      const ctrl = host.querySelector('.map-actions-ctrl');
      return { ctrl: ctrl ? getComputedStyle(ctrl).display : null };
    })();
    host.className = orig;
    return { editable: editable, thumb: thumb, restored: host.className };
  });
  console.log('CONTRACTS ' + JSON.stringify(contracts));
  ok('an editable canvas (no map-readonly marker) keeps all three tools',
    contracts.editable.locate !== 'none' && contracts.editable.reset !== 'none'
      && contracts.editable.measure !== 'none', JSON.stringify(contracts.editable));
  ok('a condensed thumbnail still hides the whole control stack',
    contracts.thumb.ctrl === 'none', JSON.stringify(contracts.thumb));

  await browser.close();
  harness.kill();

  const failed = checks.filter((c) => !c.p);
  console.log('\n── viewer map tools ──');
  for (const c of checks) console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.p ? '' : '  → ' + c.d));
  if (errors.length) console.log('  page errors: ' + JSON.stringify(errors.slice(0, 4)));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

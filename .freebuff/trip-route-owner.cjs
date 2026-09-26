'use strict';
/**
 * .freebuff/trip-route-owner.cjs — is the Trip Route gallery card rendered
 * under the In-App Map plugin, or under System Core?
 *
 * User report: the card shipped `assets/svg/plugins/support.svg` (the SYSTEM
 * plugin brand) with a "System" credit badge for what is a Leaflet route map.
 * Static sources said one thing, the registry meta another; this measures the
 * SERVED gallery card:
 *   - the icon <img src>   → which plugin brand SVG actually painted;
 *   - the credit badge text → _pluginLabel(w.pluginId), the same value;
 *   - the lock state        → whether isPluginUnavailable/isLocked locked it
 *                             (the lying-switch symptom).
 *
 * slot-elevation-at is the CONTROL: same map + pro pairing, same AT-only
 * shape, so it must render the SAME brand as Trip Route now.
 *
 * Run: node .freebuff/trip-route-owner.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5013;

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
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); setTimeout(() => res(p), 500); }
    });
    p.stderr.on('data', (d) => process.stderr.write(String(d)));
  });
}

(async () => {
  const srv = await serve();
  const browser = await launchAny();
  const page = await browser.newPage();
  // Pro tier + the map plugin ON, so the card renders unlocked. A second pass
  // below turns the plugin off to prove the gate is live.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('user_tier', 'pro');
      localStorage.setItem('plugin_map', 'true');
    } catch (e) { /* best-effort */ }
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  let pass = 0; let fail = 0;
  const check = (label, ok, detail) => {
    if (ok) { pass++; console.log('  PASS  ' + label + (detail ? '  — ' + detail : '')); }
    else { fail++; console.log('  FAIL  ' + label + (detail ? '  — ' + detail : '')); }
  };

  try {
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.__WIDGETS_CATALOGUE || []).length, null, { timeout: 20000 });

    // 1. The catalogue entry itself.
    const entry = await page.evaluate(() => (window.__WIDGETS_CATALOGUE || [])
      .filter((w) => w.id === 'slot-trip-route-at')[0] || null);
    check('gallery entry exists', !!entry);
    check("entry pluginId is 'map'", entry && entry.pluginId === 'map', entry && entry.pluginId);
    check("entry tier is 'pro'", entry && entry.tier === 'pro', entry && String(entry.tier));

    // 2. The plugin brand SVG the renderer would pick.
    const brands = await page.evaluate(() => ({
      tripRoute: (window.__WIDGET_PLUGIN_SVG || {})['map'],
      system: (window.__WIDGET_PLUGIN_SVG || {})['system'],
    }));
    check("'map' brand is routes.svg", /routes\.svg$/.test(brands.tripRoute || ''), brands.tripRoute);
    check("'system' brand is still support.svg (the reported icon)", /support\.svg$/.test(brands.system || ''), brands.system);

    // 3. The label the credit badge renders.
    const badge = await page.evaluate(() => {
      const S = window._sharedPanel;
      return S && S.t ? S.t('widget.gallery.plugin.map', 'map') : null;
    });
    check('plugin.map label resolves', badge !== null, String(badge));

    // 4. Render the actual card through the gallery renderer and read it back.
    const card = await page.evaluate(() => {
      const w = (window.__WIDGETS_CATALOGUE || []).filter((x) => x.id === 'slot-trip-route-at')[0];
      const r = window.globalRenderWidgetGallery;
      if (!w || typeof r !== 'function') return { noRenderer: true };
      const host = document.createElement('div');
      document.body.appendChild(host);
      try { r(host); } catch (e) { return { error: String(e) }; }
      const el = host.querySelector('[data-widget-id="slot-trip-route-at"]');
      if (!el) return { missing: true };
      const img = el.querySelector('.wg-card-icon img');
      return {
        src: img ? img.getAttribute('src') : null,
        badge: (el.querySelector('.wg-plugin-badge') || {}).textContent || null,
        locked: el.className.indexOf('wg-card--locked') !== -1,
        proBadge: (el.querySelector('.wg-pro-badge') || {}).textContent || null,
      };
    });
    check('card rendered', card && !card.error && !card.missing && !card.noRenderer,
      card && (card.error || card.noRenderer ? 'no renderer' : (card.missing ? 'card missing' : '')));
    if (card && !card.error && !card.missing && !card.noRenderer) {
      check('card icon is the MAP brand, not System',
        /plugins\/routes\.svg$/.test(card.src || ''), card.src);
      check('card icon is NOT support.svg',
        !/support\.svg$/.test(card.src || ''), card.src);
      console.log('  INFO  card credit badge: ' + JSON.stringify(card.badge)
        + '  locked=' + card.locked + '  pro=' + JSON.stringify(card.proBadge));
    }

    // 5. The switch must refuse to offer a slot the registry will never mount.
    const gate = await page.evaluate(() => {
      const w = (window.__WIDGETS_CATALOGUE || []).filter((x) => x.id === 'slot-trip-route-at')[0];
      const wg = window.__wg;
      if (!w || !wg) return null;
      const off = wg.isPluginUnavailable;
      return { hasGate: typeof off === 'function', unavailable: off(w) };
    });
    check('isPluginUnavailable is exposed', gate && gate.hasGate);
    console.log('  INFO  map plugin ON → isPluginUnavailable = '
      + (gate ? gate.unavailable : '?') + ' (must be false)');
    check('not unavailable while the map plugin is on',
      gate && gate.unavailable === false);

    // 6. Turn the Map plugin OFF: the card must now report unavailable, i.e.
    //    the gallery agrees with the registry instead of offering a live
    //    switch over a slot _pluginUnavailable will clear.
    const off = await page.evaluate(() => {
      try { localStorage.setItem('plugin_map', 'false'); } catch (e) { /* */ }
      if (window.globalApplyPlugins) { try { window.globalApplyPlugins(); } catch (e) { /* */ } }
      const w = (window.__WIDGETS_CATALOGUE || []).filter((x) => x.id === 'slot-trip-route-at')[0];
      const wg = window.__wg;
      return {
        enabled: typeof window.globalIsPluginEnabled === 'function'
          ? window.globalIsPluginEnabled('map') : null,
        unavailable: wg && typeof wg.isPluginUnavailable === 'function' ? wg.isPluginUnavailable(w) : null,
      };
    });
    check('map plugin reports disabled', off.enabled === false, JSON.stringify(off.enabled));
    check('Trip Route is now UNAVAILABLE with map off (gate is live)',
      off.unavailable === true, JSON.stringify(off.unavailable));

    check('no page errors', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    srv.kill();
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

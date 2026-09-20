'use strict';
/**
 * .freebuff/td-addstop-area.cjs — add a stop through the app's OWN writers
 * (tdAddExtraDestination + tdSetField, exactly what the stop picker calls) and
 * read the Offline & freshness card, with NO refresh call of our own — so what
 * is measured is the app's own wiring.
 *
 * User report: "it is not taking into account if multidestination".
 *
 * Run: node .freebuff/td-addstop-area.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const SEED = () => {
  const canvas = document.getElementById('shell-canvas');
  // The picker's own writes for a named start/end (name + coords), then a stop.
  window.tdSetField(canvas, 'origin', 'Start');
  window.tdSetField(canvas, 'origin', '38.9838, -3.9305');
  window.tdSetField(canvas, 'destination', 'Camp');
  window.tdSetField(canvas, 'destination', '38.9945, -3.86');
  return true;
};

const ADD_STOP = (coords) => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const before = (st.destinations || []).length;
  window.tdAddExtraDestination(canvas);          // the trigger's own append
  window.tdSetField(canvas, 'destination-' + (before + 1), coords);
  return { before: before, after: (st.destinations || []).length,
    dests: JSON.parse(JSON.stringify(st.destinations || [])),
    stopKeys: Object.keys(st).filter((k) => /^destination-\d+/.test(k)) };
};

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const bbox = window.tdTripCacheBbox(canvas);
  const est = bbox ? window.tdCacheEstimate(bbox) : null;
  const pts = window.RouteUiHelpers.orderedTripPoints(st);
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const chip = canvas.querySelector('[data-bind="td-off-map-state"]');
  return {
    chain: pts.map((p) => (p.name || '?') + '@' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3)),
    bbox: bbox && bbox.map((v) => Math.round(v * 1000) / 1000),
    tiles: est && est.count, kb: est && est.kb, win: est && (est.minZoom + '-' + est.maxZoom),
    chip: chip && (chip.getAttribute('data-state') + '/' + chip.textContent.trim()),
    sub: txt('[data-bind="td-off-map-sub"]'),
    subTitle: (() => {
      const el = canvas.querySelector('[data-bind="td-off-map-sub"]');
      return el ? el.getAttribute('title') : null;
    })(),
    notice: (() => { const n = canvas.querySelector('#td-cache-readiness'); return n ? n.hidden : null; })(),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
  });
  await page.waitForTimeout(700);

  await page.evaluate(SEED);
  await page.waitForTimeout(2000);
  console.log('\nBASELINE (start → end, both named + coords)\n  '
    + JSON.stringify(await page.evaluate(READ)));

  // Spanish, for the new row copy (the keys live in the designer's view dict).
  await page.evaluate(() => {
    if (typeof window.tdApplyI18n === 'function') window.tdApplyI18n(document.getElementById('shell-canvas'), 'es');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(document.getElementById('shell-canvas'), { locale: 'es' });
    }
  });
  await page.waitForTimeout(1500);
  console.log('\nES (locale es)\n  ' + JSON.stringify(await page.evaluate(READ)));
  await page.evaluate(() => {
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(document.getElementById('shell-canvas'), { locale: 'en' });
    }
  });
  await page.waitForTimeout(1200);

  const added = await page.evaluate(ADD_STOP, '38.99, -3.9');
  await page.waitForTimeout(2500);
  console.log('\nAFTER ADDING A NEAR STOP via tdSetField\n  wrote: ' + JSON.stringify(added)
    + '\n  ' + JSON.stringify(await page.evaluate(READ)));

  const far = await page.evaluate(ADD_STOP, '40.4168, -3.7038');
  await page.waitForTimeout(2500);
  console.log('\nAFTER ADDING A FAR STOP (Madrid)\n  wrote: ' + JSON.stringify(far)
    + '\n  ' + JSON.stringify(await page.evaluate(READ)));

  const named = await page.evaluate(ADD_STOP, 'Toledo');
  await page.waitForTimeout(2500);
  console.log('\nAFTER ADDING A NAME-ONLY STOP (Toledo)\n  wrote: ' + JSON.stringify(named)
    + '\n  ' + JSON.stringify(await page.evaluate(READ)));

  await browser.close();
  harness.kill();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
/**
 * .freebuff/td-settle-probe.cjs — why the post-download re-measure does not
 * happen: instrument the success path's two calls and see what each one does.
 *
 * Run: node .freebuff/td-settle-probe.cjs
 */
const { startHarness, launchAny, SET_WHERE, READ, PORT } = require('./td-area-settle.cjs');

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
  });
  await page.waitForTimeout(800);
  await page.evaluate(SET_WHERE, { originLabel: 'Start', oLat: 38.9838, oLon: -3.9305,
                                  destLabel: 'Camp', dLat: 38.9945, dLon: -3.86 });
  await page.waitForTimeout(2500);

  // Instrument the two settle calls so a throw is reported, not swallowed.
  const instrumented = await page.evaluate(() => {
    const out = {};
    const canvas = document.getElementById('shell-canvas');
    window.__settleLog = [];
    const ro = window.tdRefreshOfflineReadiness;
    window.tdRefreshOfflineReadiness = function () {
      try { const r = ro.apply(this, arguments); window.__settleLog.push({ call: 'offlineReadiness', ok: true }); return r; }
      catch (e) { window.__settleLog.push({ call: 'offlineReadiness', ok: false, err: String(e && (e.stack || e.message || e)) }); throw e; }
    };
    const rc = window.tdRefreshCacheReadiness;
    window.tdRefreshCacheReadiness = function () {
      try { const r = rc.apply(this, arguments); window.__settleLog.push({ call: 'cacheReadiness', ok: true, args: arguments.length }); return r; }
      catch (e) { window.__settleLog.push({ call: 'cacheReadiness', ok: false, err: String(e && (e.stack || e.message || e)) }); throw e; }
    };
    const rb = window.tdRefreshRouteCacheBadges;
    window.tdRefreshRouteCacheBadges = function () {
      try { const r = rb.apply(this, arguments); window.__settleLog.push({ call: 'routeBadges', ok: true }); return r; }
      catch (e) { window.__settleLog.push({ call: 'routeBadges', ok: false, err: String(e && (e.stack || e.message || e)) }); throw e; }
    };
    out.types = { ro: typeof ro, rc: typeof rc, rb: typeof rb };
    return out;
  });
  console.log('instrumented: ' + JSON.stringify(instrumented));

  await page.evaluate(() => {
    const b = document.getElementById('shell-canvas').querySelector('#td-cache-readiness-action');
    if (b) b.click();
  });
  await page.waitForTimeout(30000);

  const log = await page.evaluate(() => window.__settleLog);
  console.log('\nSETTLE CALL LOG:');
  for (const e of log) console.log('  ' + JSON.stringify(e));

  const after = await page.evaluate(READ);
  console.log('\nAFTER: ' + JSON.stringify(after));

  // Now ask directly: does a manual re-measure fix it?
  const manual = await page.evaluate(async () => {
    let err = null;
    try { window.tdRefreshOfflineReadiness(document.getElementById('shell-canvas')); }
    catch (e) { err = String(e && (e.stack || e.message || e)); }
    await new Promise((r) => setTimeout(r, 2500));
    return { err: err, read: null };
  });
  const afterManual = await page.evaluate(READ);
  console.log('\nMANUAL tdRefreshOfflineReadiness err: ' + JSON.stringify(manual.err));
  console.log('AFTER MANUAL: ' + JSON.stringify(afterManual));

  console.log('\nERRORS: ' + (errors.length ? JSON.stringify(errors.slice(0, 6)) : 'none'));
  await browser.close();
  harness.kill();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

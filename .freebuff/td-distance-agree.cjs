'use strict';
/**
 * .freebuff/td-distance-agree.cjs — the Trip Summary's Distance row and the
 * Details 📏 pill, read from the SERVED app after a plain chain edit.
 *
 * User report: «if I enter a start and destination I see the [summary row] with
 * the correct distance after I selected the destination, however [the Details
 * pill] it is not updated. we both need to always show the same».
 *
 * Both read one resolver (tdTripDistanceLabel); the bug was that they were
 * painted by different passes. So this sentinels the pill first and then makes
 * a plain chain edit: if the (debounced) summary pass is the one that paints
 * both, the sentinel is gone and the row and the pill read the same string.
 *
 * Run: node .freebuff/td-distance-agree.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const txt = (el) => (el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null);
  const row = document.querySelector('[data-bind="insp-sum-distance"]');
  const pill = canvas.querySelector('#td-distance-pill-val');
  return {
    row: txt(row),
    pill: txt(pill),
    rowExists: !!row,
    pillExists: !!pill,
    rowParentClass: row && row.parentNode && row.parentNode.className ? String(row.parentNode.className) : null,
    resolver: (typeof window.tdTripDistanceLabel === 'function') ? window.tdTripDistanceLabel(st) : null,
    state: { distance: st.distance, origin: st.origin, destination: st.destination,
      originLat: st.originLat, destinationLat: st.destinationLat },
  };
};

/** Agreement is on the MEANING, not the bytes: the resolver answers '' when the
 *  trip has no distance, and each surface owns its empty copy (the row says
 *  "Optional", the pill "No distance set"). Neither may claim a distance the
 *  other does not, which is what this checks. */
const AGREES = (r, rowEmpty, pillEmpty) => (r.row === r.pill)
  || (r.resolver === '' && r.row === rowEmpty && r.pill === pillEmpty);

async function main() {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { window.localStorage.clear(); } catch (_) {} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
    document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((o) => o.remove());
  });
  await page.waitForTimeout(900);

  console.log('══ 1. mounted designer (before any chain edit)');
  console.log(JSON.stringify(await page.evaluate(READ), null, 2));

  console.log('\n══ 2. a plain chain edit: start + destination (the picker write path)');
  const sentinel = await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    // Start from a pill that states something WRONG, so the pass that fixes it
    // is the thing being observed.
    const pill = canvas.querySelector('#td-distance-pill-val');
    if (pill) pill.textContent = 'SENTINEL';
    window.tdSetField(canvas, 'origin', 'Madrid');
    st.originLat = 40.4168; st.originLon = -3.7038;
    window.tdSetField(canvas, 'destination', 'Toledo');
    st.destinationLat = 39.8628; st.destinationLon = -4.0273;
    st.distance = 0;
    return { sentineled: !!pill };
  });
  console.log('pill sentinelled: ' + JSON.stringify(sentinel));
  await page.waitForTimeout(250);
  console.log('immediately after the edit (debounce pending):');
  console.log(JSON.stringify(await page.evaluate(READ), null, 2));
  await page.waitForTimeout(900);
  const settled = await page.evaluate(READ);
  console.log('\n══ 3. after the debounced inspector refresh');
  console.log(JSON.stringify(settled, null, 2));
  console.log('\nAGREE: ' + (AGREES(settled, 'Optional', 'No distance set')
    ? 'YES — both state ' + JSON.stringify(settled.pill)
    : 'NO — row=' + JSON.stringify(settled.row) + ' pill=' + JSON.stringify(settled.pill)));

  console.log('\n══ 4. remove the end point (the other direction of the same rule)');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const btn = canvas.querySelector('#td-pill-dest-clear');
    if (btn) btn.click();
  });
  await page.waitForTimeout(900);
  const afterClear = await page.evaluate(READ);
  console.log(JSON.stringify(afterClear, null, 2));
  console.log('\nAGREE: ' + (AGREES(afterClear, 'Optional', 'No distance set')
    ? 'YES — both state the empty answer (' + JSON.stringify(afterClear.row) + ' / '
      + JSON.stringify(afterClear.pill) + ', resolver ' + JSON.stringify(afterClear.resolver) + ')'
    : 'NO — row=' + JSON.stringify(afterClear.row) + ' pill=' + JSON.stringify(afterClear.pill)));

  console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
  await browser.close();
  if (harness && typeof harness.kill === 'function') harness.kill();
}

if (require.main === module) main();
module.exports = { READ };

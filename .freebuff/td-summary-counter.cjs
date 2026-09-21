'use strict';
/**
 * .freebuff/td-summary-counter.cjs — the Trip Summary's counter pill, read from
 * the SERVED app in both states.
 *
 * User request: «<span class="ic accent" data-bind="insp-summary-counter">3/3
 * REQ'D · 1 OPTIONAL</span> — do not show the optionals here».
 *
 * The optional count is a FIXED number, so naming it in the completeness
 * readout added a second number that never moves (and reads as work left). This
 * reads the pill while the trip is incomplete and again once every required
 * field is set, and reports the counts behind the string.
 *
 * Run: node .freebuff/td-summary-counter.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const READ = () => {
  const el = document.querySelector('[data-bind="insp-summary-counter"]');
  const st = window.__tripDesignerState;
  return {
    text: el ? String(el.textContent) : null,
    mentionsOptional: el ? /optional/i.test(String(el.textContent)) : null,
    done: (typeof window.tdRequiredComplete === 'function') ? window.tdRequiredComplete(st) : null,
    totalRequired: (typeof window.tdGetActiveRequiredFields === 'function')
      ? window.tdGetActiveRequiredFields().length : null,
  };
};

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

  console.log('══ 1. INCOMPLETE trip (only some required fields set)');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    window.tdSetField(canvas, 'origin', 'Madrid');
    st.originLat = 40.4168; st.originLon = -3.7038;
    window.tdSetField(canvas, 'destination', 'Toledo');
    st.destinationLat = 39.8628; st.destinationLon = -4.0273;
    window.tdRefreshTripSummary(canvas, st);
  });
  console.log(JSON.stringify(await page.evaluate(READ), null, 2));

  console.log('\n══ 2. every REQUIRED field set (the state the report was taken in)');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    st.activity = 'hike';
    st.crew = 'solo';
    var d = new Date();
    d.setDate(d.getDate() + 3);
    d.setHours(8, 0, 0, 0);
    st.startDate = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0') + 'T08:00';
    st.durationDays = 2;
    st.forecastSource = 'live';
    window.tdRefreshTripSummary(canvas, st);
  });
  await page.waitForTimeout(300);
  const full = await page.evaluate(READ);
  console.log(JSON.stringify(full, null, 2));
  console.log('\nCOUNTER: ' + JSON.stringify(full.text) + ' | mentions an optional count: ' + full.mentionsOptional);

  console.log('\n══ 3. remove one required field again (the count must fall back)');
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    const st = window.__tripDesignerState;
    st.activity = '';
    window.tdRefreshTripSummary(canvas, st);
  });
  await page.waitForTimeout(300);
  const partial = await page.evaluate(READ);
  console.log(JSON.stringify(partial, null, 2));

  console.log('\nPAGE ERRORS: ' + (errors.length ? errors.join(' | ') : 'none'));
  await browser.close();
  if (harness && typeof harness.kill === 'function') harness.kill();
}

if (require.main === module) main();
module.exports = { READ };

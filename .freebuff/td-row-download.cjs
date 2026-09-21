'use strict';
/**
 * .freebuff/td-row-download.cjs — the WHERE route action row's Download map
 * control, read out of the SERVED app.
 *
 * User request: «id="td-route-actions" we need to be able to download the map,
 * something similar to <td-cache-readiness-action>Download map».
 *
 * What is measured here, in the real app:
 *   1. with the Offline & freshness card EXPANDED the notice owns the download
 *      and the row control stays hidden (one control per action on screen);
 *   2. with the card COLLAPSED (the state this user keeps it in — the notice's
 *      body is then unreachable, which is how a trip ended up with no download
 *      path at all) the row offers it, with the cost in its name/title;
 *   3. a REAL pointer click on it runs the SAME warm the notice runs, and BOTH
 *      controls state the same running job while it is in flight;
 *   4. the verdict lands on both (toast + a re-measured area), and the control
 *      is never left disabled.
 *
 * Run: node .freebuff/td-row-download.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const txt = (el) => (el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null);
  const row = canvas.querySelector('#td-route-actions');
  const dl = canvas.querySelector('#td-route-download');
  const card = canvas.querySelector('#td-canvas-offline');
  const head = canvas.querySelector('#td-off-head-toggle');
  const notice = canvas.querySelector('#td-cache-readiness');
  const noticeBtn = canvas.querySelector('#td-cache-readiness-action');
  const chip = canvas.querySelector('[data-bind="td-off-map-state"]');
  const cs = dl ? window.getComputedStyle(dl) : null;
  const bbox = window.tdTripCacheBbox(canvas);
  return {
    row: row ? { hidden: row.hidden, children: Array.prototype.map.call(row.children, (c) => c.id) } : null,
    dl: dl ? {
      hidden: dl.hidden, text: txt(dl), title: dl.getAttribute('title'),
      aria: dl.getAttribute('aria-label'), disabled: !!dl.disabled,
      warming: dl.getAttribute('data-td-warming'),
      display: cs.display, opacity: cs.opacity, cursor: cs.cursor,
    } : null,
    calc: txt(canvas.querySelector('#td-route-calc')),
    save: txt(canvas.querySelector('#td-route-save')),
    card: card ? { hidden: card.hidden, expanded: head ? head.getAttribute('aria-expanded') : null } : null,
    notice: notice ? { hidden: notice.hidden, actionHidden: noticeBtn ? noticeBtn.hidden : null, actionText: txt(noticeBtn) } : null,
    chip: chip ? { state: chip.getAttribute('data-state'), label: txt(chip) } : null,
    bbox: bbox, estimate: bbox ? window.tdCacheEstimate(bbox) : null,
    toast: txt(document.getElementById('app-toast')),
    warmingCount: canvas.querySelectorAll('#td-cache-readiness-action[data-td-warming="1"], #td-route-download[data-td-warming="1"]').length,
  };
};

/** Seed a chain through the picker's own write path (label + coordinates). */
const SEED = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  window.tdSetField(canvas, 'origin', 'Madrid');
  st.originLat = 40.4168; st.originLon = -3.7038;
  window.tdSetField(canvas, 'destination', 'Alarcos');
  st.destinationLat = 38.9863; st.destinationLon = -3.9291;
  st.startDate = new Date().toISOString();
  if (typeof window.tdRefreshCacheReadiness === 'function') window.tdRefreshCacheReadiness(canvas);
  return true;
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
  const dropOverlays = () => page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((o) => o.remove());
  });
  // Expand the Where section so the action row is really on screen.
  await page.evaluate(() => {
    const sec = document.getElementById('td-sec-where');
    if (sec) {
      sec.classList.remove('collapsed');
      const hdr = sec.querySelector('.sec-h');
      if (hdr) hdr.setAttribute('aria-expanded', 'true');
    }
  });

  console.log('══ 1. a seeded chain (Madrid → Alarcos), card EXPANDED');
  await page.evaluate(SEED);
  await page.waitForTimeout(1400);
  console.log(JSON.stringify(await page.evaluate(READ), null, 2));

  console.log('\n══ 2. the card COLLAPSED — the notice body is unreachable, so the row owes it');
  console.log('(the collapse ALONE moves it: no refresh, no new coverage read)');
  await page.evaluate(() => { window.tdSetOfflineCard(document.getElementById('shell-canvas'), true); });
  await page.waitForTimeout(250);
  const collapsed = await page.evaluate(READ);
  console.log(JSON.stringify({ row: collapsed.row, dl: collapsed.dl, card: collapsed.card, chip: collapsed.chip }, null, 2));

  console.log('\n══ 2b. the card EXPANDED again — the notice takes it straight back');
  await page.evaluate(() => { window.tdSetOfflineCard(document.getElementById('shell-canvas'), false); });
  await page.waitForTimeout(250);
  const expanded = await page.evaluate(READ);
  console.log(JSON.stringify({ dl: expanded.dl, noticeAction: expanded.notice } , null, 2));
  await page.evaluate(() => { window.tdSetOfflineCard(document.getElementById('shell-canvas'), true); });
  await page.waitForTimeout(250);

  console.log('\n══ 3. a REAL click on the row control');
  await dropOverlays();
  await page.click('#td-route-download', { timeout: 4000 }).catch((e) => console.log('click threw: ' + e.message.split('\n')[0]));
  await page.waitForTimeout(120);
  const during = await page.evaluate(READ);
  console.log(JSON.stringify({ dl: during.dl, noticeAction: during.notice, warmingCount: during.warmingCount }, null, 2));

  console.log('\n══ 4. settle');
  await page.waitForFunction(() => {
    const c = document.getElementById('shell-canvas');
    const dl = c.querySelector('#td-route-download');
    const nb = c.querySelector('#td-cache-readiness-action');
    const busy = (el) => !!(el && el.getAttribute('data-td-warming') === '1');
    return !busy(dl) && !busy(nb);
  }, null, { timeout: 60000 }).catch(() => console.log('(warm did not settle within 60s)'));
  await page.waitForTimeout(1500);
  const settled = await page.evaluate(READ);
  console.log(JSON.stringify({ dl: settled.dl, noticeAction: settled.notice, chip: settled.chip, toast: settled.toast }, null, 2));
  console.log('\npage errors: ' + JSON.stringify(errors.slice(0, 5)));

  await browser.close();
  harness.kill();
}

main().catch((e) => { console.error(e); process.exit(1); });

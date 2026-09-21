'use strict';
/**
 * .freebuff/td-when-badge-fix.cjs — the When header's past-start Fix pill, read
 * out of the SERVED app: its PLACEMENT (left of the ⏰ In the past badge, by DOM
 * order AND by geometry), its visibility on the one `whenPast` predicate, the
 * real click's effect, and that the click does not double as the section's
 * disclosure.
 *
 * User request: «we need [the Fix button] here: [the ⏰ In the past badge] (to
 * the left of)».
 *
 * Run: node .freebuff/td-when-badge-fix.cjs
 */
const { startHarness, launchAny, PORT } = require('./td-area-settle.cjs');

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const txt = (el) => (el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null);
  const header = canvas.querySelector('#td-sec-when .sec-h');
  const fix = canvas.querySelector('#td-when-badge-fix');
  const badge = canvas.querySelector('[data-badge="when"]');
  const sec = canvas.querySelector('#td-sec-when');
  const rect = (el) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    const r = el.getBoundingClientRect();
    return r.width ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) } : null;
  };
  const st = window.__tripDesignerState;
  const fixCs = fix ? window.getComputedStyle(fix) : null;
  const kids = header ? Array.prototype.map.call(header.children, (c) => c.id || c.getAttribute('data-badge') || c.getAttribute('data-peek') || c.className) : [];
  return {
    headerKids: kids,
    fixBeforeBadge: !!(header && fix && badge && (header.children ? Array.prototype.indexOf.call(header.children, fix) < Array.prototype.indexOf.call(header.children, badge) : null)),
    fix: fix ? {
      hidden: fix.hidden, display: fixCs.display, visibility: fixCs.visibility,
      text: txt(fix), title: fix.getAttribute('title'), wired: !!fix._tdWired,
      rect: rect(fix),
    } : null,
    badge: badge ? { text: txt(badge), hidden: badge.hidden, display: window.getComputedStyle(badge).display, rect: rect(badge) } : null,
    sectionPastClass: sec ? sec.classList.contains('td-sec-past-start') : null,
    sectionCollapsed: sec ? sec.classList.contains('collapsed') : null,
    headerExpanded: header ? header.getAttribute('aria-expanded') : null,
    startDate: st ? st.startDate : null,
    startIsPast: (typeof window.tdWhenStartIsPast === 'function' && st) ? window.tdWhenStartIsPast(st) : null,
    toast: txt(document.getElementById('app-toast')),
  };
};

const SEED_PAST = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  st.origin = 'Lone Pine, CA';
  st.originLat = 36.6061; st.originLon = -118.0629;
  st.activity = 'hike';
  st.intensity = 'mod';
  st.crew = 'solo';
  st.durationDays = 2;
  st.startDate = new Date(Date.now() - 3600000).toISOString();
  if (typeof window.tdRefreshCompletion === 'function') window.tdRefreshCompletion(canvas, st);
  if (typeof window.tdRefreshRequiredAttention === 'function') window.tdRefreshRequiredAttention(canvas, st);
  return st.startDate;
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

  console.log('══ 1. a PAST start, section collapsed (the header is what the user reads)');
  const seeded = await page.evaluate(SEED_PAST);
  await page.waitForTimeout(400);
  const past = await page.evaluate(READ);
  console.log('seeded startDate: ' + seeded);
  console.log(JSON.stringify({
    headerKids: past.headerKids, fixBeforeBadge: past.fixBeforeBadge,
    fix: past.fix, badge: { text: past.badge && past.badge.text, rect: past.badge && past.badge.rect },
    sectionPastClass: past.sectionPastClass, sectionCollapsed: past.sectionCollapsed,
    headerExpanded: past.headerExpanded, startIsPast: past.startIsPast,
  }, null, 2));
  if (past.fix && past.fix.rect && past.badge && past.badge.rect) {
    console.log('geometry: fix.right=' + past.fix.rect.right + ' badge.left=' + past.badge.rect.x
      + ' → ' + (past.fix.rect.right <= past.badge.rect.x ? 'FIX IS LEFT OF THE BADGE' : 'NOT to the left'));
  }

  console.log('\n══ 2. a REAL click on the pill (must fix, must NOT toggle the section)');
  await dropOverlays();
  await page.click('#td-when-badge-fix', { timeout: 4000 }).catch((e) => console.log('click threw: ' + e.message.split('\n')[0]));
  await page.waitForTimeout(700);
  // Every Fix / adjust-times entry point shows the SAME compare dialog and
  // applies on confirm (tdFixPastStart), so the click is expected to ask first.
  const dialog = await page.evaluate(() => {
    const ov = document.querySelector('.shared-modal-overlay[data-open="true"]');
    const btn = document.getElementById('gconfirm-confirm-btn');
    return { open: !!ov, text: ov ? String(ov.textContent).replace(/\s+/g, ' ').trim().slice(0, 220) : null, hasConfirm: !!btn };
  });
  console.log('dialog: ' + JSON.stringify(dialog, null, 2));
  const toggled = await page.evaluate(READ);
  console.log('section while the dialog is up: collapsed=' + toggled.sectionCollapsed
    + ' | start still past=' + toggled.startIsPast);
  if (dialog.hasConfirm) {
    await page.click('#gconfirm-confirm-btn').catch((e) => console.log('confirm threw: ' + e.message.split('\n')[0]));
    await page.waitForTimeout(800);
  }
  const after = await page.evaluate(READ);
  console.log(JSON.stringify({
    startDate: after.startDate, startIsPast: after.startIsPast,
    fix: after.fix, badge: after.badge && after.badge.text,
    sectionCollapsed: after.sectionCollapsed, headerExpanded: after.headerExpanded,
    toast: after.toast,
  }, null, 2));
  console.log('\n══ 3. a Spanish boot must not wait for a language switch (the view dict resolves the pill)');
  await page.evaluate(() => {
    try { window.localStorage.setItem('td_locale', 'es'); } catch (_) {}
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'es' });
    }
    document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((o) => o.remove());
  });
  await page.waitForTimeout(700);
  await page.evaluate(SEED_PAST);
  await page.waitForTimeout(400);
  const es = await page.evaluate(READ);
  console.log(JSON.stringify({ fixText: es.fix && es.fix.text, fixTitle: es.fix && es.fix.title, badge: es.badge && es.badge.text, hidden: es.fix && es.fix.hidden }, null, 2));

  console.log('\npage errors: ' + JSON.stringify(errors.slice(0, 5)));

  await browser.close();
  harness.kill();
}

main().catch((e) => { console.error(e); process.exit(1); });

'use strict';
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;
async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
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
(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalMountActiveTripView || window.mountPitchWidget), { timeout: 30000 });
    await page.waitForTimeout(2000);

    // Seed a live trip so AT mounts with widgets
    const setup = await page.evaluate(() => {
      const ls = window.localStorage;
      ls.setItem('td_shell_designer_draft', JSON.stringify({
        tripName: 'Madrid Ridge Walk', name: 'Madrid Ridge Walk', activity: 'hike',
        intensity: 'Moderate', durationDays: 2, origin: 'malagon', originLat: 39.17, originLon: -3.93,
        destination: 'madrid', destinationLat: 40.42, destinationLon: -3.70,
      }));
      ls.setItem('td_active_trip_confirm_state', JSON.stringify({
        weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active',
      }));
      if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
        window.WidgetRegistry._pluginUnavailable = function () { return false; };
      }
      const canvas = document.getElementById('shell-canvas') || document.body;
      canvas.innerHTML = '';
      try { window.globalMountActiveTripView(canvas, {}); return { ok: true }; }
      catch (e) { return { ok: false, err: String(e && e.message) }; }
    });
    console.log('SETUP:', JSON.stringify(setup));
    await page.waitForTimeout(1500);

    // WITHOUT removing overlays: inspect AT pitch button
    const snap = await page.evaluate(() => {
      const overlays = [];
      document.querySelectorAll('#loader, .shared-modal-overlay').forEach((el) => {
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || el.hidden) return;
        if (r.width < 10) return;
        overlays.push({ id: el.id || String(el.className).slice(0, 50), z: cs.zIndex, pe: cs.pointerEvents,
          box: [Math.round(r.width), Math.round(r.height)] });
      });
      const slot = document.getElementById('slot-pitch-at');
      const btn = slot && slot.querySelector('#pwBtnCampChecklist');
      let info = null;
      if (btn) {
        const r = btn.getBoundingClientRect();
        const cs = getComputedStyle(btn);
        const hit = (r.width > 0) ? document.elementFromPoint(r.left + r.width/2, r.top + r.height/2) : null;
        const pwActions = btn.parentElement;
        const pac = pwActions ? getComputedStyle(pwActions) : null;
        const widget = btn.closest('.widget');
        info = {
          box: [Math.round(r.width), Math.round(r.height)],
          btnDisplay: cs.display,
          actionsDisplay: pac && pac.display,
          actionsInline: pwActions && pwActions.getAttribute('style'),
          widgetState: widget && widget.getAttribute('data-widget-state'),
          hiddenAnc: (function () {
            const h = []; let n = btn.parentElement;
            while (n && n !== document.documentElement) {
              const c = getComputedStyle(n);
              if (c.display === 'none') h.push((n.id || String(n.className) || n.tagName).slice(0, 50));
              n = n.parentElement;
            }
            return h;
          })(),
          hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
          hitIsBtn: !!(hit && (hit === btn || btn.contains(hit))),
        };
      }
      // Try expand secondary grid
      const sec = document.getElementById('ov-secondary-grid');
      const secCs = sec ? getComputedStyle(sec) : null;
      const secHead = document.getElementById('ov-secondary-head');
      return { overlays, hasSlot: !!slot, hasBtn: !!btn, info,
        secDisplay: secCs && secCs.display, secId: sec && sec.id,
        secHead: !!secHead };
    });
    console.log('AT SNAP:', JSON.stringify(snap, null, 1));

    // Hover / focus secondary grid to reveal it, then re-check
    await page.evaluate(() => {
      const sec = document.getElementById('ov-secondary-grid');
      const head = document.getElementById('ov-secondary-head');
      if (head) head.dispatchEvent(new Event('focusin', { bubbles: true }));
      if (sec) {
        sec.dispatchEvent(new Event('mouseenter', { bubbles: true }));
        sec.dispatchEvent(new Event('focusin', { bubbles: true }));
        sec.style.opacity = '1';
        sec.style.pointerEvents = 'auto';
      }
      // Force-show if CSS keeps it hidden
      if (sec && getComputedStyle(sec).display === 'none') {
        sec.style.setProperty('display', 'grid', 'important');
      }
    });
    await page.waitForTimeout(300);

    // Close ONLY onboarding if present (user would dismiss it), KEEP server-error to see its effect
    // First: try click WITH all overlays as-is
    const btnVisible = await page.evaluate(() => {
      const btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
      if (!btn) return { exists: false };
      // force into layout for measurement if needed
      const r = btn.getBoundingClientRect();
      const hit = (r.width > 0) ? document.elementFromPoint(r.left + r.width/2, r.top + r.height/2) : null;
      return {
        exists: true,
        box: [Math.round(r.width), Math.round(r.height)],
        hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        actionsDisplay: getComputedStyle(btn.parentElement).display,
        widgetState: (btn.closest('.widget')||{getAttribute:()=>null}).getAttribute('data-widget-state'),
      };
    });
    console.log('BTN AFTER REVEAL:', JSON.stringify(btnVisible, null, 1));

    // Dismiss onboarding (user would), leave server-error
    await page.evaluate(() => {
      try { window.globalCloseSharedModal && window.globalCloseSharedModal('smc-onboarding-welcome'); } catch (_) {}
      const ob = document.getElementById('smc-onboarding-welcome');
      if (ob) ob.remove();
    });
    await page.waitForTimeout(200);

    const afterOb = await page.evaluate(() => {
      const btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
      if (!btn) return { exists: false };
      const r = btn.getBoundingClientRect();
      const hit = (r.width > 0 && r.height > 0) ? document.elementFromPoint(r.left + r.width/2, r.top + r.height/2) : null;
      const se = document.getElementById('smc-server-error');
      return {
        box: [Math.round(r.width), Math.round(r.height)],
        hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        hitIsBtn: !!(hit && (hit === btn || btn.contains(hit))),
        serverErrorPresent: !!se,
        serverErrorOpen: se ? (function () {
          const cs = getComputedStyle(se); const r2 = se.getBoundingClientRect();
          return { z: cs.zIndex, pe: cs.pointerEvents, display: cs.display,
            box: [Math.round(r2.width), Math.round(r2.height)], hidden: se.hidden };
        })() : null,
        overlays: [...document.querySelectorAll('.shared-modal-overlay')].map((el) => ({
          id: el.id, z: getComputedStyle(el).zIndex, pe: getComputedStyle(el).pointerEvents,
          display: getComputedStyle(el).display, hidden: el.hidden,
          dataOpen: el.getAttribute('data-open'),
        })),
      };
    });
    console.log('AFTER ONBOARDING DISMISS:', JSON.stringify(afterOb, null, 1));

    // Try real click on AT button (force if needed to test handler)
    let clickErr = null;
    try {
      await page.locator('#slot-pitch-at #pwBtnCampChecklist').click({ timeout: 4000, force: false });
    } catch (e) { clickErr = String(e && e.message).split('\n')[0]; }
    console.log('NORMAL CLICK:', clickErr || 'ok');

    await page.waitForTimeout(200);
    const opened1 = await page.evaluate(() => {
      const m = document.getElementById('cc-modal-container');
      return { opened: !!m };
    });
    console.log('OPENED AFTER NORMAL:', JSON.stringify(opened1));

    // Force click (handler test even if covered)
    const forced = await page.evaluate(() => {
      const btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist') || document.querySelector('#pwBtnCampChecklist');
      if (!btn) return { error: 'no-btn' };
      btn.click();
      const m = document.getElementById('cc-modal-container');
      if (!m) return { opened: false };
      const bd = m.querySelector('#cc-modal-backdrop');
      const cs = bd ? getComputedStyle(bd) : null;
      const card = m.querySelector('.cc-modal');
      const cr = card ? card.getBoundingClientRect() : null;
      const hit = cr ? document.elementFromPoint(cr.left + cr.width/2, cr.top + 20) : null;
      return {
        opened: true,
        z: cs && cs.zIndex, pos: cs && cs.position, disp: cs && cs.display,
        box: cr ? [Math.round(cr.width), Math.round(cr.height)] : null,
        centerHit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        inModal: !!(hit && m.contains(hit)),
        styleTagsWithCC: [...document.querySelectorAll('style')].filter(s => (s.textContent||'').includes('.cc-modal-backdrop')).length,
      };
    });
    console.log('FORCED:', JSON.stringify(forced, null, 1));

    // Now remove server-error and try normal click again
    await page.evaluate(() => {
      document.querySelectorAll('#cc-modal-container').forEach((n) => n.remove());
      try { window.globalCloseSharedModal && window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((n) => n.remove());
      const l = document.getElementById('loader');
      if (l) { l.classList.add('hidden'); l.style.display = 'none'; }
    });
    await page.waitForTimeout(200);
    let click2 = null;
    try {
      await page.locator('#slot-pitch-at #pwBtnCampChecklist').click({ timeout: 4000 });
    } catch (e) { click2 = String(e && e.message).split('\n')[0]; }
    await page.waitForTimeout(200);
    const opened2 = await page.evaluate(() => {
      const m = document.getElementById('cc-modal-container');
      if (!m) return { opened: false };
      const card = m.querySelector('.cc-modal');
      const cr = card && card.getBoundingClientRect();
      const hit = cr ? document.elementFromPoint(cr.left + cr.width/2, cr.top + 20) : null;
      return { opened: true, box: cr ? [Math.round(cr.width), Math.round(cr.height)] : null,
        centerHit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        inModal: !!(hit && m.contains(hit)) };
    });
    console.log('CLICK AFTER OVERLAY CLEAR:', click2 || 'ok', JSON.stringify(opened2));
    console.log('PAGE_ERRORS:', errors);
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
})().catch((e) => { console.error(e); process.exit(1); });

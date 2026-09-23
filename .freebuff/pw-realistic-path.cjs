'use strict';
/** Realistic AT path: expand secondary section (default collapsed), expand pitch,
 *  clear harness-only overlays, trusted click Camp Checklist, measure modal. */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 4999;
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
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console:' + m.text().slice(0, 200)); });
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalMountActiveTripView || window.mountPitchWidget), { timeout: 30000 });
    await page.waitForTimeout(2000);

    // Seed live trip + force secondary expanded (clear the default collapse key)
    await page.evaluate(() => {
      localStorage.setItem('td_at_ov_section_collapse', JSON.stringify({ focus: false, secondary: false }));
      localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        tripName: 'Madrid Ridge Walk', name: 'Madrid Ridge Walk', activity: 'hike',
        intensity: 'Moderate', durationDays: 2, origin: 'malagon', originLat: 39.17, originLon: -3.93,
        destination: 'madrid', destinationLat: 40.42, destinationLon: -3.70,
      }));
      localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
        weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active',
      }));
      if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable)
        window.WidgetRegistry._pluginUnavailable = () => false;
      const canvas = document.getElementById('shell-canvas') || document.body;
      canvas.innerHTML = '';
      try { window.globalMountActiveTripView(canvas, {}); } catch (e) {}
    });
    await page.waitForTimeout(2000);

    // Report overlays BEFORE dismissing (is server-error a real issue here?)
    const before = await page.evaluate(() => {
      const overlays = [];
      document.querySelectorAll('#loader, .shared-modal-overlay, #smc-server-error, #smc-onboarding-welcome').forEach((el) => {
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || el.hidden) return;
        if (r.width < 10) return;
        overlays.push({ id: el.id || String(el.className).slice(0, 40), z: cs.zIndex, pe: cs.pointerEvents,
          box: [Math.round(r.width), Math.round(r.height)] });
      });
      const sec = document.getElementById('ov-secondary-section');
      const secHead = document.getElementById('ov-secondary-head');
      const slot = document.getElementById('slot-pitch-at');
      const btn = slot && slot.querySelector('#pwBtnCampChecklist');
      let btnInfo = null;
      if (btn) {
        const r = btn.getBoundingClientRect();
        const hit = (r.width > 0 && r.height > 0) ? document.elementFromPoint(r.left + r.width/2, r.top + r.height/2) : null;
        const hiddenAnc = []; let n = btn.parentElement;
        while (n && n !== document.documentElement) {
          const c = getComputedStyle(n);
          if (c.display === 'none') hiddenAnc.push((n.id || String(n.className) || n.tagName).slice(0, 50));
          n = n.parentElement;
        }
        btnInfo = {
          box: [Math.round(r.width), Math.round(r.height)],
          hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
          hitIsBtn: !!(hit && (hit === btn || btn.contains(hit))),
          hiddenAnc,
          widgetState: (btn.closest('.widget') || { getAttribute: () => null }).getAttribute('data-widget-state'),
          actionsDisplay: getComputedStyle(btn.parentElement).display,
        };
      }
      return {
        overlays,
        secCollapsed: sec ? sec.classList.contains('collapsed') : null,
        secAria: secHead && secHead.getAttribute('aria-expanded'),
        hasSlot: !!slot, hasBtn: !!btn, btnInfo,
        hasLiveDataBtn: !!btn,
        emptyState: !!(slot && slot.querySelector('.pw-empty')),
        slotHTMLSample: slot ? slot.innerHTML.slice(0, 120) : null,
      };
    });
    console.log('BEFORE:', JSON.stringify(before, null, 1));

    // User path: dismiss shared overlays (onboarding done / error closed),
    // expand secondary if still collapsed, expand pitch widget from mini.
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay, #smc-server-error, #smc-onboarding-welcome').forEach((n) => {
        try { window.globalCloseSharedModal && window.globalCloseSharedModal(n.id); } catch (_) {}
        n.remove();
      });
      const l = document.getElementById('loader');
      if (l) { l.classList.add('hidden'); l.style.display = 'none'; }

      const head = document.getElementById('ov-secondary-head');
      const sec = document.getElementById('ov-secondary-section');
      if (sec && sec.classList.contains('collapsed') && head) head.click();

      const slot = document.getElementById('slot-pitch-at');
      if (slot && window.WidgetRegistry && window.WidgetRegistry.setWidgetState)
        window.WidgetRegistry.setWidgetState(slot, 'expanded');
      const w = slot && slot.querySelector('.widget');
      if (w) w.setAttribute('data-widget-state', 'expanded');
    });
    await page.waitForTimeout(400);

    const preClick = await page.evaluate(() => {
      const btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
      if (!btn) return { exists: false };
      const r = btn.getBoundingClientRect();
      const hit = (r.width > 0 && r.height > 0) ? document.elementFromPoint(r.left + r.width/2, r.top + r.height/2) : null;
      const sec = document.getElementById('ov-secondary-section');
      const widget = btn.closest('.widget');
      return {
        exists: true,
        box: [Math.round(r.width), Math.round(r.height)],
        hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        hitIsBtn: !!(hit && (hit === btn || btn.contains(hit))),
        secCollapsed: sec && sec.classList.contains('collapsed'),
        widgetState: widget && widget.getAttribute('data-widget-state'),
        actionsDisplay: getComputedStyle(btn.parentElement).display,
        pageScrollY: window.scrollY,
        btnTop: Math.round(r.top),
      };
    });
    console.log('PRE_CLICK:', JSON.stringify(preClick, null, 1));

    let clickErr = null;
    try {
      await page.locator('#slot-pitch-at #pwBtnCampChecklist').click({ timeout: 5000, force: false });
    } catch (e) { clickErr = String(e && e.message).split('\n')[0]; }
    await page.waitForTimeout(300);

    const after = await page.evaluate(() => {
      const m = document.getElementById('cc-modal-container');
      if (!m) return { opened: false, bodyLast: document.body.lastElementChild && (document.body.lastElementChild.id || document.body.lastElementChild.tagName) };
      const bd = m.querySelector('#cc-modal-backdrop');
      const cs = bd && getComputedStyle(bd);
      const card = m.querySelector('.cc-modal');
      const cr = card && card.getBoundingClientRect();
      const hit = cr ? document.elementFromPoint(cr.left + cr.width/2, cr.top + 20) : null;
      const stack = [];
      if (cr) {
        let el = document.elementFromPoint(cr.left + cr.width/2, cr.top + 20);
        while (el && stack.length < 8) {
          const c = getComputedStyle(el);
          stack.push((el.id || String(el.className) || el.tagName).slice(0, 40) + '@z' + c.zIndex);
          el = el.parentElement;
        }
      }
      const ccZ = cs && cs.zIndex;
      // What shared modals / overlays still cover the viewport?
      const covering = [];
      document.querySelectorAll('.shared-modal-overlay, #loader, #smc-server-error').forEach((el) => {
        const c = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0 || el.hidden) return;
        if (r.width < 10) return;
        covering.push({ id: el.id || String(el.className).slice(0, 40), z: c.zIndex, pe: c.pointerEvents });
      });
      return {
        opened: true,
        z: ccZ, pos: cs && cs.position, disp: cs && cs.display,
        box: cr ? [Math.round(cr.width), Math.round(cr.height)] : null,
        visible: !!(cr && cr.width > 0 && cr.height > 0),
        centerHit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        inModal: !!(hit && m.contains(hit)),
        rows: m.querySelectorAll('.cc-row').length,
        stack, covering,
        containers: document.querySelectorAll('#cc-modal-container').length,
      };
    });
    console.log('CLICK:', clickErr || 'ok');
    console.log('AFTER:', JSON.stringify(after, null, 1));
    console.log('ERRORS:', JSON.stringify(errors));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
})().catch((e) => { console.error(e); process.exit(1); });

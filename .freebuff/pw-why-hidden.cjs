'use strict';
/** Why is #slot-pitch-at display:none? */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 5002;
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

    await page.evaluate(() => {
      localStorage.setItem('td_at_ov_section_collapse', JSON.stringify({ focus: false, secondary: false }));
      localStorage.setItem('plugin_pitch', 'true');
      localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        tripName: 'Ridge', name: 'Ridge', activity: 'hike', durationDays: 2,
        origin: 'a', originLat: 39.17, originLon: -3.93,
        destination: 'b', destinationLat: 40.42, destinationLon: -3.70,
      }));
      localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
        weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active',
      }));
      if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable)
        window.WidgetRegistry._pluginUnavailable = () => false;
      const canvas = document.getElementById('shell-canvas') || document.body;
      canvas.innerHTML = '';
      try { window.globalMountActiveTripView(canvas, {}); } catch (e) {}
      document.querySelectorAll('.shared-modal-overlay, #smc-server-error, #smc-onboarding-welcome').forEach((n) => n.remove());
      const l = document.getElementById('loader');
      if (l) { l.classList.add('hidden'); l.style.display = 'none'; }
    });
    await page.waitForTimeout(2500);

    const diag = await page.evaluate(() => {
      const slot = document.getElementById('slot-pitch-at');
      if (!slot) return { error: 'no-slot' };
      const draft = (typeof window.atReadTripDraft === 'function') ? window.atReadTripDraft() : null;
      let overnight = null;
      try {
        // reuse the view's private if exposed; else re-derive
        overnight = draft ? (draft.durationDays > 1 || draft.durationSource === 'overnight' || (typeof draft.nights === 'number' && draft.nights > 0)) : null;
      } catch (_) {}
      let pluginHidden = null;
      try {
        if (typeof window.atSlotPluginHidden === 'function') pluginHidden = window.atSlotPluginHidden('slot-pitch-at', {});
        else if (typeof window.atIsPluginEnabled === 'function') pluginHidden = !window.atIsPluginEnabled('pitch');
      } catch (e) { pluginHidden = String(e && e.message); }

      let step = null;
      try {
        if (typeof window.atResolveActiveStep === 'function') step = window.atResolveActiveStep();
        else if (window.AT_OV_COLLAPSE_KEY) step = 'unknown';
      } catch (_) {}

      // read confirm state / trip state for step resolution
      let confirm = null;
      try { confirm = JSON.parse(localStorage.getItem('td_active_trip_confirm_state') || 'null'); } catch (_) {}
      let vis = null;
      try { vis = JSON.parse(localStorage.getItem('td_widget_visibility') || 'null'); } catch (_) {}
      let pluginPitch = localStorage.getItem('plugin_pitch');
      let globalPlugin = typeof window.globalIsPluginEnabled === 'function' ? window.globalIsPluginEnabled('pitch') : 'n/a';

      // data attributes
      const parentGrid = slot.parentElement;
      return {
        display: slot.style.display || '(inline empty)',
        computedDisplay: getComputedStyle(slot).display,
        dataWidgetUnavailable: slot.getAttribute('data-widget-unavailable'),
        dataWidget: slot.getAttribute('data-widget'),
        parentGrid: parentGrid && parentGrid.id,
        draftDurationDays: draft && draft.durationDays,
        overnight,
        pluginHidden,
        step,
        confirm,
        visPitch: vis && vis['slot-pitch-at'],
        pluginPitch,
        globalPlugin,
        hasBtn: !!slot.querySelector('#pwBtnCampChecklist'),
        widgetState: (slot.querySelector('.widget') || { getAttribute: () => null }).getAttribute('data-widget-state'),
        // Is atSlotPluginHidden / atResolveActiveStep on window?
        exposed: {
          atSlotPluginHidden: typeof window.atSlotPluginHidden,
          atResolveActiveStep: typeof window.atResolveActiveStep,
          atIsPluginEnabled: typeof window.atIsPluginEnabled,
          globalIsPluginEnabled: typeof window.globalIsPluginEnabled,
          globalArrangeActiveTripWidgets: typeof window.globalArrangeActiveTripWidgets,
        },
        // force-show and see if button becomes clickable
      };
    });
    console.log('DIAG:', JSON.stringify(diag, null, 1));

    // Force-show slot + expand + real click
    await page.evaluate(() => {
      const slot = document.getElementById('slot-pitch-at');
      if (slot) slot.style.display = '';
      if (window.WidgetRegistry && window.WidgetRegistry.setWidgetState)
        window.WidgetRegistry.setWidgetState(slot, 'expanded');
      const w = slot && slot.querySelector('.widget');
      if (w) w.setAttribute('data-widget-state', 'expanded');
    });
    await page.waitForTimeout(400);

    const pre = await page.evaluate(() => {
      const btn = document.querySelector('#slot-pitch-at #pwBtnCampChecklist');
      if (!btn) return { exists: false };
      const r = btn.getBoundingClientRect();
      const hit = (r.width > 0 && r.height > 0) ? document.elementFromPoint(r.left + r.width/2, r.top + r.height/2) : null;
      return {
        box: [Math.round(r.width), Math.round(r.height), Math.round(r.top), Math.round(r.left)],
        hit: hit && (hit.id || hit.className || hit.tagName),
        hitIsBtn: !!(hit && (hit === btn || btn.contains(hit))),
        actionsDisplay: getComputedStyle(btn.parentElement).display,
        slotDisplay: getComputedStyle(document.getElementById('slot-pitch-at')).display,
        // scroll into view
        inViewport: r.top >= 0 && r.bottom <= window.innerHeight,
      };
    });
    console.log('PRE:', JSON.stringify(pre, null, 1));

    let clickErr = null;
    try {
      await page.locator('#slot-pitch-at #pwBtnCampChecklist').scrollIntoViewIfNeeded();
      await page.locator('#slot-pitch-at #pwBtnCampChecklist').click({ timeout: 5000 });
    } catch (e) { clickErr = String(e && e.message).split('\n')[0]; }
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => {
      const m = document.getElementById('cc-modal-container');
      if (!m) return { opened: false };
      const bd = m.querySelector('#cc-modal-backdrop');
      const cs = bd && getComputedStyle(bd);
      const card = m.querySelector('.cc-modal');
      const cr = card && card.getBoundingClientRect();
      const hit = cr ? document.elementFromPoint(cr.left + cr.width/2, cr.top + 20) : null;
      return {
        opened: true, z: cs && cs.zIndex,
        box: cr ? [Math.round(cr.width), Math.round(cr.height)] : null,
        centerHit: hit && (hit.id || String(hit.className).slice(0, 50)),
        inModal: !!(hit && m.contains(hit)),
        rows: m.querySelectorAll('.cc-row').length,
      };
    });
    console.log('CLICK:', clickErr || 'ok');
    console.log('AFTER:', JSON.stringify(after, null, 1));
    console.log('ERRORS:', errors);
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 4998;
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
    await page.waitForFunction(() => !!window.mountPitchWidget, { timeout: 30000 });
    await page.waitForTimeout(1500);

    // Seed trip + mount AT
    await page.evaluate(() => {
      const ls = localStorage;
      ls.setItem('td_shell_designer_draft', JSON.stringify({
        tripName: 'Ridge', name: 'Ridge', activity: 'hike', durationDays: 2,
        origin: 'a', originLat: 39.17, originLon: -3.93,
        destination: 'b', destinationLat: 40.42, destinationLon: -3.70,
      }));
      ls.setItem('td_active_trip_confirm_state', JSON.stringify({
        weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active',
      }));
      if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable)
        window.WidgetRegistry._pluginUnavailable = () => false;
      const canvas = document.getElementById('shell-canvas') || document.body;
      canvas.innerHTML = '';
      window.globalMountActiveTripView(canvas, {});
    });
    await page.waitForTimeout(1500);

    // Clear overlays (user dismisses error / completed onboarding)
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((n) => n.remove());
      const l = document.getElementById('loader');
      if (l) { l.classList.add('hidden'); l.style.display = 'none'; }
    });

    // Expand pitch widget + reveal secondary grid
    const prep = await page.evaluate(() => {
      const slot = document.getElementById('slot-pitch-at');
      if (!slot) return { error: 'no-slot' };
      if (window.WidgetRegistry && window.WidgetRegistry.setWidgetState)
        window.WidgetRegistry.setWidgetState(slot, 'expanded');
      const widget = slot.querySelector('.widget');
      if (widget) widget.setAttribute('data-widget-state', 'expanded');
      const sec = document.getElementById('ov-secondary-grid');
      if (sec) {
        sec.style.setProperty('display', 'grid', 'important');
        sec.style.setProperty('opacity', '1', 'important');
        sec.style.setProperty('pointer-events', 'auto', 'important');
      }
      const btn = slot.querySelector('#pwBtnCampChecklist');
      if (!btn) return { error: 'no-btn', slotHTML: slot.innerHTML.slice(0, 200) };
      const r = btn.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      const pac = getComputedStyle(btn.parentElement);
      const hit = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
      return {
        box: [Math.round(r.width), Math.round(r.height)],
        btnDisplay: cs.display, actionsDisplay: pac.display,
        widgetState: widget && widget.getAttribute('data-widget-state'),
        hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 50) : null,
        hitIsBtn: !!(hit && (hit === btn || btn.contains(hit))),
        secDisplay: sec && getComputedStyle(sec).display,
        // is handler wired? probe by checking if click opens
      };
    });
    console.log('PREP:', JSON.stringify(prep, null, 1));

    // Real click
    let clickErr = null;
    try {
      await page.locator('#slot-pitch-at #pwBtnCampChecklist').click({ timeout: 5000 });
    } catch (e) { clickErr = String(e && e.message).split('\n')[0]; }
    await page.waitForTimeout(250);
    const after = await page.evaluate(() => {
      const m = document.getElementById('cc-modal-container');
      if (!m) return { opened: false };
      const bd = m.querySelector('#cc-modal-backdrop');
      const cs = bd && getComputedStyle(bd);
      const card = m.querySelector('.cc-modal');
      const cr = card && card.getBoundingClientRect();
      const hit = cr ? document.elementFromPoint(cr.left + cr.width/2, cr.top + 20) : null;
      return {
        opened: true, z: cs && cs.zIndex, pos: cs && cs.position, disp: cs && cs.display,
        box: cr ? [Math.round(cr.width), Math.round(cr.height)] : null,
        centerHit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 50) : null,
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

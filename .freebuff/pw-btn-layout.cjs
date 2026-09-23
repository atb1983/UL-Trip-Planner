'use strict';
/** Deep-dive: why is #pwBtnCampChecklist box 0x0 after expanding the widget? */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 5001;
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
    await page.waitForTimeout(2000);

    const deep = await page.evaluate(() => {
      const slot = document.getElementById('slot-pitch-at');
      if (!slot) return { error: 'no-slot' };
      const widget = slot.querySelector('.widget');
      // Expand via registry
      if (window.WidgetRegistry && window.WidgetRegistry.setWidgetState)
        window.WidgetRegistry.setWidgetState(slot, 'expanded');
      if (widget) widget.setAttribute('data-widget-state', 'expanded');

      const btn = slot.querySelector('#pwBtnCampChecklist');
      if (!btn) return { error: 'no-btn', widgetState: widget && widget.getAttribute('data-widget-state'),
        empty: !!slot.querySelector('.pw-empty'), sample: slot.innerHTML.slice(0, 300) };

      // Force layout
      void document.body.offsetHeight;

      const chain = [];
      let n = btn;
      while (n && n !== document.documentElement) {
        const c = getComputedStyle(n);
        const r = n.getBoundingClientRect();
        chain.push({
          tag: n.tagName,
          id: n.id || null,
          cls: String(n.className || '').slice(0, 60),
          display: c.display,
          visibility: c.visibility,
          opacity: c.opacity,
          overflow: c.overflow,
          height: c.height,
          w: Math.round(r.width), h: Math.round(r.height),
          top: Math.round(r.top), left: Math.round(r.left),
          hidden: n.hidden,
        });
        n = n.parentElement;
      }

      // Stylesheets covering .pw-actions / .pw-btn
      const rules = [];
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            const t = rule.cssText || '';
            if (t.includes('.pw-actions') || t.includes('#pwBtnCampChecklist') ||
                (t.includes('.pw-btn') && t.includes('display'))) {
              rules.push(t.slice(0, 220));
              if (rules.length > 30) break;
            }
          }
        } catch (_) {}
        if (rules.length > 30) break;
      }

      // widget-body / container structure
      const bodyEl = btn.closest('.widget-body, .w-b, [class*="body"]') || btn.parentElement;
      const actions = btn.parentElement;
      return {
        widgetState: widget && widget.getAttribute('data-widget-state'),
        widgetAttr: widget && widget.getAttribute('data-widget-state'),
        widgetBox: widget && (function(){const r=widget.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];})(),
        bodyCls: bodyEl && String(bodyEl.className).slice(0, 80),
        bodyDisplay: bodyEl && getComputedStyle(bodyEl).display,
        bodyBox: bodyEl && (function(){const r=bodyEl.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height),Math.round(r.top)];})(),
        actionsDisplay: getComputedStyle(actions).display,
        actionsBox: (function(){const r=actions.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height),Math.round(r.top)];})(),
        btnDisplay: getComputedStyle(btn).display,
        btnBox: (function(){const r=btn.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height),Math.round(r.top),Math.round(r.left)];})(),
        offsetParent: btn.offsetParent && (btn.offsetParent.id || btn.offsetParent.className || btn.offsetParent.tagName),
        chain,
        rules,
        hasStyleTag: !!slot.querySelector('style'),
        pwActionsInStyle: [...slot.querySelectorAll('style')].map(s => (s.textContent||'').includes('.pw-actions')),
      };
    });
    console.log(JSON.stringify(deep, null, 1));
    console.log('ERRORS:', errors);
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
})().catch((e) => { console.error(e); process.exit(1); });

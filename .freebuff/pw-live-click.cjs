'use strict';
/** Real click on Camp Checklist WITHOUT pre-clearing overlays (user-report shape). */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const PORT = 4996;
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

    // 1) Report overlays + button hit-test WITHOUT removing anything
    const snap = await page.evaluate(() => {
      const overlays = [];
      document.querySelectorAll('#loader, .shared-modal-overlay, #smc-server-error, #webapp-modal-overlay').forEach((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0' || el.hidden) return;
        if (r.width < 10 || r.height < 10) return;
        overlays.push({ id: el.id || String(el.className).slice(0, 50), z: cs.zIndex, pe: cs.pointerEvents,
          box: [Math.round(r.width), Math.round(r.height)], top: Math.round(r.top) });
      });
      const btns = [...document.querySelectorAll('#pwBtnCampChecklist')].map((b) => {
        const r = b.getBoundingClientRect();
        const cs = getComputedStyle(b);
        const hit = (r.width > 0 && r.height > 0)
          ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
        // ancestor display:none chain
        const hiddenAnc = [];
        let n = b.parentElement;
        while (n && n !== document.documentElement) {
          const c = getComputedStyle(n);
          if (c.display === 'none') hiddenAnc.push((n.id || n.className || n.tagName).slice(0, 40));
          n = n.parentElement;
        }
        return {
          box: [Math.round(r.width), Math.round(r.height)], display: cs.display, visibility: cs.visibility,
          hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
          hitIsBtn: !!(hit && (hit === b || b.contains(hit))),
          hiddenAncestors: hiddenAnc,
          inSlot: !!(b.closest('[id^=slot-]') && b.closest('[id^=slot-]').id),
        };
      });
      // Does a .cc-modal-backdrop rule exist in any style tag / stylesheet?
      let ccRule = null;
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.selectorText && rule.selectorText.indexOf('.cc-modal-backdrop') !== -1) {
              ccRule = { z: rule.style.zIndex, pos: rule.style.position, href: sheet.href || 'inline' };
              break;
            }
          }
        } catch (_) {}
        if (ccRule) break;
      }
      // Also search style tags text
      let ccInTags = 0;
      document.querySelectorAll('style').forEach((s) => { if ((s.textContent || '').includes('.cc-modal-backdrop')) ccInTags++; });
      return { overlays, btns, ccRule, ccInTags, sharedOpen: document.querySelectorAll('.shared-modal-overlay').length };
    });
    console.log('SNAP:', JSON.stringify(snap, null, 1));

    // 2) Mount dashboard pitch widget into a visible host (same as real mount path)
    const mounted = await page.evaluate(() => {
      let host = document.getElementById('live-pw-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'live-pw-host';
        host.style.cssText = 'position:fixed;left:20px;top:40px;width:420px;z-index:50;background:#0b1220;';
        document.body.appendChild(host);
      }
      host.innerHTML = '';
      const slot = document.createElement('div');
      slot.id = 'live-pw-slot';
      host.appendChild(slot);
      window.mountPitchWidget(slot);
      const btn = slot.querySelector('#pwBtnCampChecklist');
      if (!btn) return { btn: false };
      const r = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        btn: true,
        box: [Math.round(r.width), Math.round(r.height)],
        hit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        hitIsBtn: !!(hit && (hit === btn || btn.contains(hit))),
        overlaysNow: [...document.querySelectorAll('#loader, .shared-modal-overlay')].filter((el) => {
          const cs = getComputedStyle(el); const rr = el.getBoundingClientRect();
          return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0 && rr.width > 10;
        }).map((el) => el.id || String(el.className).slice(0, 40)),
      };
    });
    console.log('MOUNTED:', JSON.stringify(mounted, null, 1));

    // 3) REAL trusted Playwright click — no overlay removal
    let clickErr = null;
    try {
      await page.locator('#live-pw-slot #pwBtnCampChecklist').click({ timeout: 5000, force: false });
    } catch (e) { clickErr = String(e && e.message).slice(0, 300); }
    console.log('CLICK_ERR:', clickErr);

    await page.waitForTimeout(200);
    const after = await page.evaluate(() => {
      const modal = document.getElementById('cc-modal-container');
      if (!modal) return { opened: false, bodyTail: document.body.lastElementChild && (document.body.lastElementChild.id || document.body.lastElementChild.tagName) };
      const backdrop = modal.querySelector('#cc-modal-backdrop');
      const cs = backdrop ? getComputedStyle(backdrop) : null;
      const m = modal.querySelector('.cc-modal');
      const mr = m ? m.getBoundingClientRect() : null;
      const hit = mr ? document.elementFromPoint(mr.left + mr.width / 2, mr.top + 20) : null;
      // stack at modal center
      const stack = [];
      if (mr) {
        let el = document.elementFromPoint(mr.left + mr.width / 2, mr.top + 20);
        while (el && stack.length < 10) {
          const c = getComputedStyle(el);
          stack.push((el.id || String(el.className) || el.tagName).slice(0, 40) + '@z' + c.zIndex + '@pe' + c.pointerEvents);
          el = el.parentElement;
        }
      }
      return {
        opened: true,
        z: cs && cs.zIndex, pos: cs && cs.position, disp: cs && cs.display,
        box: mr ? [Math.round(mr.width), Math.round(mr.height)] : null,
        visible: !!(mr && mr.width > 0 && mr.height > 0),
        centerHit: hit ? (hit.id || String(hit.className) || hit.tagName).slice(0, 60) : null,
        inModal: !!(hit && modal.contains(hit)),
        stack,
        rows: modal.querySelectorAll('.cc-row').length,
      };
    });
    console.log('AFTER:', JSON.stringify(after, null, 1));
    console.log('PAGE_ERRORS:', errors);
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
})().catch((e) => { console.error(e); process.exit(1); });

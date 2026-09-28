'use strict';
/**
 * .freebuff/trip-dialer-fonts.cjs — WHICH typeface actually paints each node of
 * the Trip Dialer card, measured in the REAL app.
 *
 * User report: "this is not using the cannonical font" (dashboard Trip Dialer).
 *
 * The static sources say the card declares `font-family:JetBrains Mono,monospace`
 * (8 rules) and `font-family:Sora,sans-serif` (3), while the app ships only
 * Inter + Sora woff2 (src/styles/styles/_fonts.css, assets/fonts/README.md).
 * That is a prediction, not a measurement: a family with no @font-face falls
 * back at PAINT time, and the cascade decides which declaration wins. So this
 * probe mounts the real dashboard and reads getComputedStyle().fontFamily for
 * every node the user pasted, plus document.fonts.check for each family the
 * sources name.
 *
 * Run: node .freebuff/trip-dialer-fonts.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;

async function launchAny() {
  const tries = [{}, { channel: 'chrome' },
    { executablePath: path.join(process.env.HOME || '', 'Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing') }];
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** Mount the real dashboard (plugin gate open) and hand back the widget names. */
const MOUNT = () => {
  if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
    window.WidgetRegistry._pluginUnavailable = function () { return false; };
  }
  const prev = document.getElementById('td-font-dash');
  if (prev) prev.remove();
  const dash = document.createElement('div');
  dash.id = 'td-font-dash';
  dash.style.cssText = 'position:fixed;left:0;top:0;width:1360px;z-index:99997;background:#0b1220';
  document.body.appendChild(dash);
  try { window.globalMountDashboardView(dash, {}); } catch (e) { return { error: String(e && e.message) }; }
  const names = [];
  Array.prototype.slice.call(dash.querySelectorAll('[data-widget]')).forEach(function (s) {
    const n = s.getAttribute('data-widget');
    if (n && names.indexOf(n) === -1) names.push(n);
  });
  return { names: names };
};

/** The Trip Dialer card can render nothing in the harness (no trip data, gated
 *  plugin), so mount it through its canonical seam into a VISIBLE host. The
 *  card installs its own <style> block on mount, so the families under test are
 *  the real ones either way. Done in its own step (not inside the measuring
 *  step) so the card has the 1.2s settle to render before anything is read. */
const MOUNT_DIRECT = () => {
  const prev = document.getElementById('td-font-host');
  if (prev) prev.remove();
  const host = document.createElement('div');
  host.id = 'td-font-host';
  host.style.cssText = 'position:fixed;left:0;top:600px;width:520px;z-index:99996;background:#0b1220';
  document.body.appendChild(host);
  const slot = document.createElement('div');
  slot.id = 'td-font-slot';
  slot.setAttribute('data-widget', 'TripDialer');
  host.appendChild(slot);
  if (typeof window.mountTripDialerWidget !== 'function') return { seam: false };
  try { window.mountTripDialerWidget(slot, {}); } catch (e) { return { error: String(e && e.message) }; }
  return { seam: true };
};

/** Every visible Trip Dialer slot, with the computed family of the node the
 *  user pasted plus a sibling for comparison. */
const MEASURE = () => {
  const out = { families: {}, cards: [], tokens: {} };
  // `document.fonts` enumerates ONLY the @font-face rules the document
  // declared and the browser resolved — the decisive list. `fonts.check()` is
  // NOT: it answers true for a family that merely FALLS BACK to a system font
  // (it reported JetBrains Mono available on a page that has no @font-face for
  // it at all), so it cannot distinguish "loaded" from "silently substituted".
  out.faceRules = [];
  try {
    document.fonts.forEach(function (f) { out.faceRules.push(f.family + ' ' + f.status); });
  } catch (e) { /* FontFaceSet not iterable */ }
  out.faceRules = Array.from(new Set(out.faceRules));
  // Width probe: a monospace family advances every glyph identically. Render
  // the same string in the family under test and in plain `monospace`; equal
  // widths to 0.01px mean the browser substituted rather than used the named
  // face (true JetBrains Mono has a different advance from the macOS default).
  var probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;left:-9999px;top:0;font-size:40px;white-space:pre';
  document.body.appendChild(probe);
  out.widths = {};
  ['JetBrains Mono, monospace', 'monospace', 'Inter, sans-serif', 'Sora, sans-serif'].forEach(function (fam) {
    probe.style.fontFamily = fam;
    probe.textContent = 'iiiiiiiiiiWWWWWWWWWW';
    out.widths[fam] = Math.round(probe.getBoundingClientRect().width * 100) / 100;
  });
  probe.remove();
  ['--font-sans', '--font-display', '--font-mono', '--font-inter'].forEach(function (t) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(t).trim();
    out.tokens[t] = v || '(undefined)';
  });
  out.bodyFont = getComputedStyle(document.body).fontFamily;

  const SEL = [
    '.w-title', '.tp-mini-preview', '.tp-sug-title', '.tp-sug-text', '.tp-sug-draft-meta',
    '.tp-btn-action', '.tele-cell-title', '.tele-cell-val', '.tp-metric-item strong',
    '.dial-pct-label', '.tp-cell-val', '.tp-compare-row', '.tp-sug-counter',
  ];
  const slots = Array.prototype.slice.call(
    document.querySelectorAll('#td-font-dash [data-widget], #td-font-slot'));
  slots.forEach(function (slot) {
    const name = slot.getAttribute('data-widget');
    if (!/tripdialer|TripDialer/i.test(name)) return;
    const rows = [];
    SEL.forEach(function (sel) {
      const el = slot.querySelector(sel);
      if (!el) return;
      const cs = getComputedStyle(el);
      rows.push({
        sel: sel,
        text: (el.textContent || '').trim().slice(0, 34),
        family: cs.fontFamily,
        size: cs.fontSize,
        weight: cs.fontWeight,
      });
    });
    out.cards.push({ widget: name, rows: rows });
    // SWEEP: the selector list above is a hand-picked sample, which can only
    // ever confirm what it already thought to look at. Walk EVERY element in
    // the card and report any node whose computed family is not one the app
    // ships (or the inherited body stack) — the real answer to "is this card
    // using the canonical font", including rules nobody remembered.
    const seen = {};
    const where = {};
    Array.prototype.slice.call(slot.querySelectorAll('*')).forEach(function (el) {
      if (!el.textContent || !el.textContent.trim()) return;
      const f = getComputedStyle(el).fontFamily;
      seen[f] = (seen[f] || 0) + 1;
      if (!where[f]) {
        where[f] = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
          ? '.' + el.className.trim().split(/\s+/).join('.') : '');
      }
    });
    out.cards[out.cards.length - 1].families = seen;
    out.cards[out.cards.length - 1].where = where;
  });
  return out;
};

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.globalMountDashboardView, { timeout: 30000 });
    await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay').forEach((m) => m.remove()));
    const mount = await page.evaluate(MOUNT);
    await page.waitForTimeout(1200);
    const direct = await page.evaluate(MOUNT_DIRECT);
    await page.waitForTimeout(1200);
    const res = await page.evaluate(MEASURE);

    console.log('\n  @font-face rules resolved by the browser: ' + JSON.stringify(res.faceRules));
    console.log('  width probe (equal widths => substituted, not the named face): '
      + JSON.stringify(res.widths));
    console.log('  body font: ' + res.bodyFont);
    console.log('  font tokens: ' + JSON.stringify(res.tokens, null, 0));
    if (mount.error) console.log('\n  mount error: ' + mount.error);
    if (direct && direct.error) console.log('  direct-mount error: ' + direct.error);
    if (direct && direct.seam === false) console.log('  window.mountTripDialerWidget is not defined — the module never loaded');
    console.log('  dashboard widget names (trip-ish): ' + JSON.stringify((mount.names || []).filter((n) => /trip/i.test(n))));
    if (!res.cards.length) {
      console.log('\n  NO Trip Dialer slot rendered (names seen: '
        + JSON.stringify((mount.names || []).filter((n) => /trip/i.test(n))) + ')');
    }
    for (const c of res.cards) {
      console.log('\n  === ' + c.widget + ' (' + c.rows.length + ' nodes) ===');
      for (const r of c.rows) {
        console.log('    ' + r.sel.padEnd(22) + r.size.padStart(7) + ' w' + r.weight.padEnd(4)
          + ' ' + r.family + '   « ' + r.text + ' »');
      }
      if (c.families) {
        console.log('    -- every distinct computed family in the card --');
        Object.keys(c.families).sort().forEach((f) => {
          // A computed font-family is the declared stack IN ORDER, so the FIRST
          // entry is the face the browser actually selects. If that first entry
          // is a monospace generic, the platform supplies the typeface — the
          // app ships none — which is the defect this probe exists to catch.
          const first = (f.split(',')[0] || '').trim().replace(/^['"]|['"]$/g, '');
          const off = /JetBrains/i.test(f) || /^(monospace|ui-monospace)$/.test(first);
          console.log('    ' + (off ? 'OFF  ' : 'ok   ') + String(c.families[f]).padStart(4)
            + ' node(s)  ' + f + '   first seen on: ' + c.where[f]);
        });
      }
    }
  } catch (e) {
    console.log('  ERROR: ' + String(e && e.message));
  } finally {
    await browser.close();
    child.kill();
  }
})();

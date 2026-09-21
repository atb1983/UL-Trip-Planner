'use strict';
/**
 * .freebuff/mini-uniform-heights.cjs — EVERY collapsed dashboard card, measured
 * in the REAL built app.
 *
 * User request: "Make every collapsed dashboard card the exact same height,
 * including the widgets that override it for their own reasons, and decide what
 * the one height should be. Check the mini versions so they don't offset."
 *
 * The uniform box is `.widget[data-widget-state="mini"] { height: 84px }` in
 * src/styles/styles/_widgets.css. What this probe answers, with numbers:
 *   · which cards are NOT 84px (per-widget overrides: min-height, padding, a
 *     preview row that does not fit),
 *   · whether any card's height depends on its CONTENT (the "offset" — a row
 *     taller than its peers pushing the card out of alignment),
 *   · whether anything is clipped (overflow) at the uniform height.
 *
 * Run: node .freebuff/mini-uniform-heights.cjs   (exit 0 = all cards uniform)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4989;
let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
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

/** Mount the real dashboard, collect the widget names it declares, then mount
 *  EVERY one of them into one VISIBLE host.
 *
 *  Measuring inside the dashboard itself is not possible: most cards live in a
 *  section the user collapsed, and a card in a display:none subtree renders
 *  0px — a fact about the section, not the card. A fresh visible host gives
 *  every card a real box (the mini height is the same rule either way). */
const MOUNT_AND_COLLAPSE = () => {
  // The plugin gate is not this probe's subject (the harness serves no plugin
  // catalogue, so every gate reads false and most cards never mount).
  if (window.WidgetRegistry && window.WidgetRegistry._pluginUnavailable) {
    window.WidgetRegistry._pluginUnavailable = function () { return false; };
  }
  const prev = document.getElementById('mini-uniform-host');
  if (prev) prev.remove();
  const dash = document.createElement('div');
  dash.id = 'mini-uniform-dash';
  dash.style.cssText = 'position:fixed;left:0;top:0;width:1360px;z-index:99997;background:#0b1220';
  document.body.appendChild(dash);
  try { window.globalMountDashboardView(dash, {}); } catch (e) { return { error: String(e && e.message) }; }
  const names = [];
  Array.prototype.slice.call(dash.querySelectorAll('[data-widget]')).forEach(function (s) {
    const n = s.getAttribute('data-widget');
    if (n && names.indexOf(n) === -1) names.push(n);
  });
  return { mounted: true, names: names };
};

/** Mount every collected widget name into one visible host (see above). */
const MOUNT_ALL_VISIBLE = (names) => {
  const prev = document.getElementById('mini-uniform-host');
  if (prev) prev.remove();
  const host = document.createElement('div');
  host.id = 'mini-uniform-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1360px;z-index:99998;'
    + 'background:#0b1220;padding:10px;box-sizing:border-box';
  host.innerHTML = names.map(function (n, i) {
    return '<div id="mini-slot-' + i + '" data-widget="' + n + '" class="grid-span-1"></div>';
  }).join('');
  document.body.appendChild(host);
  const reg = window.WidgetRegistry;
  let res = null;
  if (reg && typeof reg.mountSlots === 'function') res = reg.mountSlots(host, { locale: 'en', dashboard: true });
  // Anything the registry skipped (no catalogue entry) still has its canonical
  // mount seam — this probe is about CARD GEOMETRY, not the gate.
  const direct = [];
  names.forEach(function (n, i) {
    const slot = document.getElementById('mini-slot-' + i);
    if (!slot || slot.querySelector('.widget')) return;
    const fn = window['mount' + n + 'Widget'];
    if (typeof fn === 'function') { try { fn(slot, {}); direct.push(n); } catch (_) {} }
  });
  return { res: res, direct: direct };
};

/** Collapse every slot in the measurement host and measure the cards. */
const MEASURE_ALL = () => {
  const reg = window.WidgetRegistry;
  const slots = Array.prototype.slice.call(
    document.getElementById('mini-uniform-host').querySelectorAll('[data-widget]'));
  const out = [];
  slots.forEach(function (slot) {
    if (!slot.querySelector || !slot.querySelector('.widget')) return;
    if (reg && typeof reg.setWidgetState === 'function') {
      try { reg.setWidgetState(slot, 'mini'); } catch (_) {}
    }
  });
  slots.forEach(function (slot) {
    const wrap = slot.querySelector('.widget');
    if (!wrap) return;
    if (wrap.getAttribute('data-widget-state') !== 'mini') return;
    const cs = window.getComputedStyle(wrap);
    const r = wrap.getBoundingClientRect();
    const prev = wrap.querySelector(':scope > .widget-mini-preview');
    const pr = prev ? prev.getBoundingClientRect() : null;
    const kids = prev ? Array.prototype.slice.call(prev.children) : [];
    const contentH = kids.reduce(function (a, el) {
      return Math.max(a, el.getBoundingClientRect().height);
    }, 0);
    const head = wrap.querySelector(':scope > .w-h');
    out.push({
      slot: slot.id,
      widget: slot.getAttribute('data-widget'),
      h: Math.round(r.height * 100) / 100,
      headH: head ? Math.round(head.getBoundingClientRect().height * 100) / 100 : null,
      prevKids: kids.map(function (el) {
        return el.className + '=' + Math.round(el.getBoundingClientRect().height * 100) / 100;
      }),
      minH: cs.minHeight,
      height: cs.height,
      padTop: cs.paddingTop,
      padBottom: cs.paddingBottom,
      prevH: pr ? Math.round(pr.height * 100) / 100 : null,
      prevPadTop: prev ? window.getComputedStyle(prev).paddingTop : null,
      prevPadBottom: prev ? window.getComputedStyle(prev).paddingBottom : null,
      prevMarginTop: prev ? window.getComputedStyle(prev).marginTop : null,
      prevContentH: Math.round(contentH * 100) / 100,
      prevOverflow: pr ? Math.round((pr.bottom - r.bottom) * 100) / 100 : null,
      clipped: wrap.scrollHeight > wrap.clientHeight + 1,
      scrollH: wrap.scrollHeight,
      clientH: wrap.clientHeight,
      hasPreview: !!prev,
    });
  });
  return out;
};

(async () => {
  let harness = null; let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.WidgetRegistry && window.globalMountDashboardView),
      null, { timeout: 45000 });
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((m) => m.remove()));
    const mount = await page.evaluate(MOUNT_AND_COLLAPSE);
    console.log('  dashboard widgets declared: ' + JSON.stringify(mount.names));
    await page.waitForTimeout(1500);
    const mounted = await page.evaluate(MOUNT_ALL_VISIBLE, mount.names || []);
    console.log('  mounted into the measurement host: ' + JSON.stringify(mounted));
    await page.waitForTimeout(2500);
    const cards = await page.evaluate(MEASURE_ALL);
    console.log('\n  ' + cards.length + ' collapsed card(s) measured:\n');
    cards.forEach((c) => {
      console.log('   ' + String(c.widget).padEnd(22) + ' h=' + String(c.h).padStart(7)
        + ' head=' + String(c.headH).padStart(6)
        + ' minH=' + String(c.minH).padStart(8)
        + ' pad=' + c.padTop + '/' + c.padBottom
        + ' prev.row=' + String(c.prevH).padStart(7) + ' (content ' + c.prevContentH + ')'
        + ' prevPad=' + c.prevPadTop + '/' + c.prevPadBottom + ' prevMarginTop=' + c.prevMarginTop
        + (c.clipped ? '  CLIPPED(' + c.scrollH + '>' + c.clientH + ')' : '')
        + (c.prevOverflow > 0.5 ? '  ROW-PAST-CARD(' + c.prevOverflow + ')' : ''));
    });
    console.log('');

    ok('the real dashboard\u2019s widgets mounted collapsed cards to measure',
      cards.length >= 10, String(cards.length));
    // The height the ONE rule sets. Every card must be exactly this.
    const TARGET = 84;
    const offenders = cards.filter((c) => Math.abs(c.h - TARGET) > 1);
    ok('every collapsed card is the one uniform height (' + TARGET + 'px)',
      offenders.length === 0,
      offenders.map((c) => c.widget + '=' + c.h + (c.minH !== '0px' ? ' minH=' + c.minH : '')).join(', '));
    const noPreview = cards.filter((c) => !c.hasPreview);
    ok('every collapsed card ships a mini preview row', noPreview.length === 0,
      noPreview.map((c) => c.widget).join(', '));
    const tallRows = cards.filter((c) => c.prevH != null && Math.abs(c.prevH - (cards[0] && cards[0].prevH)) > 1);
    ok('every mini preview row is the same height (content cannot offset the card)',
      tallRows.length === 0,
      tallRows.map((c) => c.widget + ' row=' + c.prevH + ' vs ' + (cards[0] && cards[0].prevH)).join(', '));
    // The row eating the header is the visible "offset": the cards are all
    // 84px, but a 46px row squeezes the title row while a 27px one does not, so
    // the header sits at a different place in each card.
    const heads = cards.filter((c) => c.headH != null);
    const headValues = Array.from(new Set(heads.map((c) => Math.round(c.headH))));
    ok('every collapsed card\u2019s header is the same height too (the row cannot squeeze it)',
      headValues.length === 1,
      'headers=' + JSON.stringify(headValues) + ' — ' +
        heads.filter((c) => Math.round(c.headH) !== headValues[0])
          .map((c) => c.widget + '=' + c.headH + ' kids[' + (c.prevKids || []).join(' ') + ']').join(' | '));
    const bigContent = cards.filter((c) => c.prevContentH > c.prevH + 0.5);
    ok('no preview CONTENT is taller than its row (nothing pushes the layout)',
      bigContent.length === 0,
      bigContent.map((c) => c.widget + ' content=' + c.prevContentH + ' row=' + c.prevH).join(', '));
    const clipped = cards.filter((c) => c.clipped);
    ok('no collapsed card clips its own content', clipped.length === 0,
      clipped.map((c) => c.widget + ' ' + c.scrollH + '>' + c.clientH).join(', '));
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: path.join(ROOT, '.freebuff', 'mini-uniform-heights.png') });
  } catch (e) {
    failures.push('probe crashed — ' + (e && e.stack || e));
    console.log('  FAIL probe crashed — ' + (e && e.stack || e));
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    try { if (harness) harness.kill(); } catch (_) {}
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) { failures.forEach((f) => console.log('   - ' + f)); process.exit(1); }
})();

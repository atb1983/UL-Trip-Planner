'use strict';
/**
 * .freebuff/gp-mini-fit.cjs — does the Gear Pack mini card (the Active Trip /
 * dashboard collapsed card) keep its content INSIDE the 84px box?
 *
 * User report: "gear pack widget -> active trip mini. shows some elements
 * offscreen or cutoff".
 *
 * The contract (AGENTS.md §4.3, `src/styles/styles/_widgets.css`): a mini card
 * is 84px = 1px border + 12px padding + 30px header + 28px preview row + 12px
 * padding + 1px border, and the preview row is `flex: 1 1 auto; padding: 0`
 * with `overflow: hidden` — so a preview TALLER than 28px is clipped. A widget
 * styles its preview CONTENTS only.
 *
 * Run: node .freebuff/gp-mini-fit.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4996;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const checks = [];
function ok(label, pass, detail) {
  checks.push({ label, pass: !!pass });
  console.log((pass ? '  ok   ' : '  FAIL ') + label + (pass || detail === undefined ? '' : '  → ' + detail));
}

/** Seed a checklist with real rows so the mini preview paints its numbers. */
const SEED = `(function () {
  var ls = window.localStorage;
  ls.setItem('td_gear_closet', JSON.stringify([
    { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
    { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 }
  ]));
  ls.setItem('td_gear_checklist', JSON.stringify({ 'Sun Hoody': true, 'Puffy Jacket': true, 'Stove + Pot': false }));
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike' }));
  return true;
}())`;

const MOUNT = `(function () {
  var prev = document.getElementById('gpm-host');
  if (prev) prev.remove();
  var host = document.createElement('div');
  host.id = 'gpm-host';
  // A REAL dashboard-like grid cell: the card is 84px TALL and one column
  // wide, exactly as the AT grid / dashboard render it.
  host.style.cssText = 'position:fixed;left:0;top:0;z-index:99997;background:#0b1220;'
    + 'padding:10px;width:320px;box-sizing:border-box;display:grid;grid-template-columns:1fr;gap:10px;';
  host.innerHTML = '<div id="gpm-slot" data-widget="GearPack" class="grid-span-1"></div>';
  document.body.appendChild(host);
  var slot = document.getElementById('gpm-slot');
  if (typeof window.mountGearPackWidget !== 'function') return { error: 'no mount seam' };
  window.mountGearPackWidget(slot, {});
  var reg = window.WidgetRegistry;
  if (reg && typeof reg.setWidgetState === 'function') {
    try { reg.setWidgetState(slot, 'mini'); } catch (e) { return { error: 'collapse: ' + e.message }; }
  }
  return { mounted: true };
}())`;

/** Read the card box, the preview row box and every preview child's box. */
const MEASURE = `(function () {
  var slot = document.getElementById('gpm-slot');
  if (!slot) return { error: 'no slot' };
  var wrap = slot.querySelector('.widget');
  if (!wrap) return { error: 'no card', html: slot.innerHTML.slice(0, 200) };
  var cs = window.getComputedStyle(wrap);
  var r = wrap.getBoundingClientRect();
  var inner = {
    top: r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop),
    bottom: r.bottom - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom),
  };
  var prev = wrap.querySelector(':scope > .widget-mini-preview');
  var pr = prev ? prev.getBoundingClientRect() : null;
  var pcs = prev ? window.getComputedStyle(prev) : null;
  var kids = prev ? Array.prototype.slice.call(prev.children) : [];
  var deep = prev ? Array.prototype.slice.call(prev.querySelectorAll('*')) : [];
  var overBottom = deep.concat(kids).map(function (el) {
    return { cls: el.className, bottom: Math.round(el.getBoundingClientRect().bottom * 100) / 100 };
  }).filter(function (x) { return x.bottom > inner.bottom + 0.5; });
  var textEls = deep.filter(function (el) {
    return el.children.length === 0 && String(el.textContent || '').trim();
  });
  var clippedText = textEls.filter(function (el) {
    return el.scrollWidth > el.clientWidth + 1;
  }).map(function (el) { return String(el.textContent).trim() + ' (' + el.scrollWidth + '>' + el.clientWidth + ')'; });
  var head = wrap.querySelector(':scope > .w-h');
  return {
    cardH: Math.round(r.height * 100) / 100,
    cardMinH: cs.minHeight,
    headH: head ? Math.round(head.getBoundingClientRect().height * 100) / 100 : null,
    headCls: head ? head.className : null,
    headMarginBottom: head ? window.getComputedStyle(head).marginBottom : null,
    prevDisplay: pcs ? pcs.display : null,
    prevFlex: pcs ? pcs.flex : null,
    prevHeightComputed: pcs ? pcs.height : null,
    prevMarginTop: pcs ? pcs.marginTop : null,
    prevTop: pr ? Math.round(pr.top * 100) / 100 : null,
    prevBottom: pr ? Math.round(pr.bottom * 100) / 100 : null,
    innerH: Math.round((inner.bottom - inner.top) * 100) / 100,
    previewH: pr ? Math.round(pr.height * 100) / 100 : null,
    previewPadY: pcs ? (pcs.paddingTop + '/' + pcs.paddingBottom) : null,
    previewOverflowY: pcs ? pcs.overflowY : null,
    previewContentH: kids.reduce(function (a, el) { return Math.max(a, el.getBoundingClientRect().height); }, 0),
    previewBoxH: pr ? Math.round(
      (pr.bottom + parseFloat(pcs.paddingBottom)) - (pr.top - parseFloat(pcs.paddingTop))
    * 100) / 100 : null,
    kids: kids.map(function (el) {
      var b = el.getBoundingClientRect();
      return el.className + ' ' + Math.round(b.width) + 'x' + Math.round(b.height * 100) / 100;
    }),
    pastInnerBottom: overBottom,
    clippedText: clippedText,
    cardScrollOverflow: wrap.scrollHeight - wrap.clientHeight,
  };
}())`;

(async () => {
  let harness = null; let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => typeof window.mountGearPackWidget === 'function' && !!window.WidgetRegistry,
      null, { timeout: 45000 });
    await page.evaluate(SEED);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((m) => m.remove());
    });
    const mounted = await page.evaluate(MOUNT);
    if (mounted.error) { console.log('  mount error: ' + mounted.error); }
    await page.waitForTimeout(1200);
    const m = await page.evaluate(MEASURE);
    console.log('\n  measured: ' + JSON.stringify(m, null, 2) + '\n');

    ok('the Gear Pack card collapses to the uniform 84px mini box',
      m.cardH === 84 && m.cardMinH === '84px', JSON.stringify({ h: m.cardH, minH: m.cardMinH }));
    ok('the preview row fits inside the card (nothing painted past its padding box)',
      (m.pastInnerBottom || []).length === 0, JSON.stringify(m.pastInnerBottom));
    ok('the preview CONTENT fits the 28px row (no clipped rows)',
      m.previewContentH <= 28, 'content ' + m.previewContentH + 'px of a 28px row');
    ok('no preview text is cut off horizontally',
      (m.clippedText || []).length === 0, JSON.stringify(m.clippedText));
    ok('the card itself reports no vertical overflow',
      m.cardScrollOverflow <= 1, 'scrollH-clientH=' + m.cardScrollOverflow);
    // Falsify: restore the header's 16px lead-in the widget used to ship for
    // the mini state too, and the SAME measurement must show the squeeze back.
    await page.evaluate(() => {
      const s = document.createElement('style');
      s.id = 'gpm-falsify';
      s.textContent = '.widget[data-widget-state="mini"] .w-h.gp-main-header{margin-bottom:16px}'
        + '.gearpack-mini{padding:6px 0 2px !important}';
      document.head.appendChild(s);
    });
    await page.waitForTimeout(300);
    const back = await page.evaluate(MEASURE);
    ok('the measurement is causal: the retired header margin squeezes the row again',
      back.previewH < 28 || back.previewContentH > 28,
      JSON.stringify({ previewH: back.previewH, contentH: back.previewContentH }));

    ok('no page errors during the run', errors.length === 0, JSON.stringify(errors.slice(0, 2)));

    const failed = checks.filter((c) => !c.pass).length;
    console.log('\n  ' + checks.length + ' checks, ' + failed + ' failed\n');
    process.exitCode = failed ? 1 : 0;
  } catch (e) {
    console.log('  FAIL probe crashed — ' + (e && e.stack ? e.stack : e));
    process.exitCode = 1;
  } finally {
    if (browser) { try { await browser.close(); } catch (_) {} }
    if (harness) { try { harness.kill(); } catch (_) {} }
  }
})();

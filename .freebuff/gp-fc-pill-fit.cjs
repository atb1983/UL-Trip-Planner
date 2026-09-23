'use strict';
/**
 * .freebuff/gp-fc-pill-fit.cjs — are the Gear Pack trigger pills fitted to
 * their content?
 *
 * User report (screenshot of one pill):
 *   `<div class="gp-fc-pill" style="background:rgba(103,232,249,0.1);…">⚡
 *    Quick Trip ≤ 6 h</div>` — "this should be fit to content".
 *
 * The strip's base rule was `flex:1` inside a `display:flex` (nowrap) row, so a
 * pill took an EQUAL SHARE of the row: every pill ended up the same width
 * whatever it stated, and a trip whose only trigger was structure (⚡ Quick
 * Trip, no weather) stretched that one pill across the whole banner. The row
 * now wraps (`flex-wrap:wrap`) and a pill is `flex:0 1 auto`.
 *
 * The probe drives the REAL card — mounts the shipped widget, expands the
 * weather banner so the untruncated strip is measurable, and compares each
 * pill's rendered width with its own content box (children + gaps + padding +
 * border + child margins). It then re-applies the retired rule as a stylesheet
 * AFTER the widget's own so the "before" geometry is measured, not assumed, and
 * finally narrows the host to prove the row wraps instead of overflowing.
 *
 * Run: node .freebuff/gp-fc-pill-fit.cjs    (exit 0 = all checks pass)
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}
const px = (n) => Math.round(n * 100) / 100;

/** A QUICK TRIP (≤ 6 h): one structure trigger, which is the pill reported. */
const SEED = `(function () {
  var ls = window.localStorage;
  ls.setItem('td_gear_closet', JSON.stringify([
    { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
    { name: '2P Tent', category: 'Shelter', weight: 1800 },
    { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 }
  ]));
  ls.setItem('td_gear_checklist', JSON.stringify({ 'Sun Hoody': true, '2P Tent': false }));
  ls.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', destination: 'Sierra', durationHours: 4, durationSource: 'hours'
  }));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  return true;
}())`;

const mount = (width) => `(function () {
  var host = document.getElementById('gpf-fit-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gpf-fit-host';
    host.style.cssText = 'position:fixed;left:0;top:0;z-index:1;background:#0b1220;overflow:hidden;';
    document.body.appendChild(host);
  }
  host.style.width = ${JSON.stringify(width)} + 'px';
  host.style.height = '900px';
  var slot = document.createElement('div');
  slot.id = 'gpf-fit-slot';
  host.innerHTML = '';
  host.appendChild(slot);
  window.mountGearPackWidget(slot);
  // Expand the banner if it is collapsed (the full strip lives in .gp-wx-body,
  // and a hidden body measures 0). The collapse state persists, so this asks
  // the DOM rather than assuming a direction.
  var head = slot.querySelector('[data-gp-wx-toggle]');
  var expanded = function () { var b = slot.querySelector('#gp-wx-body'); return !!(b && b.getBoundingClientRect().height > 0); };
  if (head && !expanded()) head.click();
  if (head && !expanded()) head.click();
  return { head: !!head, banner: !!slot.querySelector('.gp-wx-banner'), expanded: expanded() };
}())`;

/** Collapse the banner so the condensed mini pill row is the visible one. */
const COLLAPSE = `(function () {
  var slot = document.getElementById('gpf-fit-slot');
  var head = slot.querySelector('[data-gp-wx-toggle]');
  var expanded = function () { var b = slot.querySelector('#gp-wx-body'); return !!(b && b.getBoundingClientRect().height > 0); };
  if (head && expanded()) head.click();
  return { collapsed: !expanded() };
}())`;

/** Re-apply the RETIRED rule: appended after the widget's own <style> so it
 *  wins by document order (that is exactly how the base rule used to read). */
const APPLY_OLD = `(function () {
  var s = document.getElementById('gpf-old-rule');
  if (!s) {
    s = document.createElement('style');
    s.id = 'gpf-old-rule';
    s.textContent = '.gp-fc-strip { flex-wrap: nowrap; } .gp-fc-pill { flex: 1; }';
    document.getElementById('gpf-fit-host').appendChild(s);
  }
  var p = document.querySelector('#gpf-fit-slot .gp-wx-body .gp-fc-pill');
  var cs = p ? window.getComputedStyle(p) : null;
  return {
    sheet: !!document.getElementById('gpf-old-rule'),
    sheetRules: (function () { try { return document.getElementById('gpf-old-rule').sheet.cssRules.length; } catch (e) { return -1; } })(),
    grow: cs ? cs.flexGrow : null, shrink: cs ? cs.flexShrink : null, basis: cs ? cs.flexBasis : null,
    stripWrap: (function () { var st = document.querySelector('#gpf-fit-slot .gp-wx-body .gp-fc-strip'); return st ? window.getComputedStyle(st).flexWrap : null; })(),
  };
}())`;
const DROP_OLD = `(function () { var s = document.getElementById('gpf-old-rule'); if (s) s.remove(); return true; }())`;

/** Full-strip pills: rendered width vs the pill's own content box. */
const MEASURE = `(function () {
  var host = document.getElementById('gpf-fit-host');
  var strip = document.querySelector('#gpf-fit-slot .gp-wx-body .gp-fc-strip');
  if (!strip) return { error: 'no-strip' };
  var all = strip.querySelectorAll('.gp-fc-pill');
  var pills = [].map.call(all, function (p) {
    var content = 0;
    for (var i = 0; i < p.children.length; i++) {
      var c = p.children[i];
      var ccs = window.getComputedStyle(c);
      content += c.getBoundingClientRect().width
        + (parseFloat(ccs.marginLeft) || 0) + (parseFloat(ccs.marginRight) || 0);
    }
    var cs = window.getComputedStyle(p);
    content += Math.max(0, p.children.length - 1) * (parseFloat(cs.columnGap) || 0);
    content += (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    content += (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    return {
      label: p.textContent.replace(/\\s+/g, ' ').trim(),
      w: Math.round(p.getBoundingClientRect().width * 100) / 100,
      content: Math.round(content * 100) / 100,
      flex: cs.flex,
    };
  });
  var tops = [];
  for (var i = 0; i < all.length; i++) {
    var t = Math.round(all[i].getBoundingClientRect().top);
    if (tops.indexOf(t) === -1) tops.push(t);
  }
  return {
    hostW: Math.round(host.getBoundingClientRect().width),
    stripW: Math.round(strip.getBoundingClientRect().width * 100) / 100,
    stripClient: strip.clientWidth, stripScroll: strip.scrollWidth,
    wrap: window.getComputedStyle(strip).flexWrap,
    rows: tops.length,
    pills: pills,
  };
}())`;

/** The condensed mini row (visible only while the banner is collapsed). */
const MEASURE_MINI = `(function () {
  var p = document.querySelector('#gpf-fit-slot .gp-wx-mini .gp-fc-pill');
  if (!p) return { error: 'no-mini-pill' };
  var strip = p.parentNode;
  return {
    w: Math.round(p.getBoundingClientRect().width * 100) / 100,
    stripW: Math.round(strip.getBoundingClientRect().width * 100) / 100,
    flex: window.getComputedStyle(p).flex,
    label: p.textContent.replace(/\\s+/g, ' ').trim(),
  };
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function', { timeout: 30000 });
    await page.evaluate((src) => window.eval(src), SEED);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    // ── WIDE (700px): content-sized, in both directions ──
    const mounted = await page.evaluate(mount(700));
    check(mounted.banner && mounted.expanded,
      'the shipped Gear Pack card mounts with its weather banner expanded');

    const wide = await page.evaluate(MEASURE);
    console.log('  wide host (' + wide.hostW + 'px):', JSON.stringify(wide.pills));
    check(!wide.error && wide.pills.length >= 1,
      'the strip renders its trigger pills', JSON.stringify(wide.pills && wide.pills.map((p) => p.label)));
    check(wide.pills.some((p) => p.label.indexOf('Quick Trip') !== -1),
      'including the structure pill from the report (⚡ Quick Trip)',
      JSON.stringify(wide.pills.map((p) => p.label)));
    check(wide.pills.every((p) => p.flex === '0 1 auto'),
      'every pill is content-sized (flex: ' + wide.pills.map((p) => p.flex).join(' / ') + ')');
    check(wide.wrap === 'wrap', 'the strip row wraps (flex-wrap: ' + wide.wrap + ')');
    check(wide.pills.every((p) => Math.abs(p.w - p.content) <= 1),
      'each pill IS its own content box ('
        + wide.pills.map((p) => p.w + ' vs ' + p.content).join(' / ') + ')');
    const qp = wide.pills.filter((p) => p.label.indexOf('Quick Trip') !== -1)[0] || wide.pills[0];
    check(qp.w < wide.stripW / 2,
      'the reported pill hugs its content, not the row (' + qp.w + 'px of a ' + wide.stripW + 'px strip)');
    check(wide.pills.length < 2 || wide.pills[0].w !== wide.pills[1].w,
      'and two pills stating different things render different widths ('
        + wide.pills.map((p) => p.w).join(' / ') + ')');

    // ── The RETIRED rule, measured: an equal share of the row ──
    const applied = await page.evaluate(APPLY_OLD);
    console.log('  override applied:', JSON.stringify(applied));
    // `.gp-fc-pill { transition: all 0.2s ease }` means flex-grow animates, so
    // the geometry must settle before it is read.
    await page.waitForTimeout(350);
    const old = await page.evaluate(MEASURE);
    console.log('  retired rule (' + old.stripW + 'px strip):', JSON.stringify(old.pills));
    check(old.pills.every((p) => p.flex.indexOf('1 1 0%') === 0 || p.flex.indexOf('1 1') === 0),
      'the override reproduces the retired flex:1 rule (flex: ' + old.pills.map((p) => p.flex).join(' / ') + ')');
    check(old.pills.every((p) => Math.abs(p.w - p.content) > 1),
      'which stretches every pill past its own content ('
        + old.pills.map((p) => p.w + ' vs ' + p.content).join(' / ') + ')');
    check(old.pills.every((p) => p.w > wide.stripW / 3),
      'filling the row instead of hugging content (' + old.pills.map((p) => p.w).join(' / ') + ')');
    await page.evaluate(DROP_OLD);
    await page.waitForTimeout(350);
    const restored = await page.evaluate(MEASURE);
    check(restored.pills.every((p) => p.flex === '0 1 auto' && Math.abs(p.w - p.content) <= 1),
      'dropping the override restores the content-sized geometry');

    // ── NARROW (200px): the row WRAPS instead of overflowing ──
    const narrowMounted = await page.evaluate(mount(200));
    const narrow = await page.evaluate(MEASURE);
    console.log('  narrow host (' + narrow.hostW + 'px):', JSON.stringify(narrow));
    check(narrowMounted.expanded && narrow.stripClient > 0,
      'the narrow mount has a measurable strip (' + narrow.stripClient + 'px of content box)');
    check(narrow.rows >= 2, 'the pills wrap onto more than one line (' + narrow.rows + ' row(s))');
    check(narrow.stripScroll <= narrow.stripClient + 1,
      'with no horizontal overflow (' + narrow.stripScroll + ' <= ' + narrow.stripClient + ')');
    check(narrow.pills.every((p) => p.w <= narrow.stripClient + 1),
      'each pill fits the narrow strip (' + narrow.pills.map((p) => p.w).join(' / ') + ' <= ' + narrow.stripClient + ')');
    check(narrow.pills.every((p) => Math.abs(p.w - p.content) <= 1),
      'and is still exactly its content ('
        + narrow.pills.map((p) => p.w + ' vs ' + p.content).join(' / ') + ')');

    // ── COLLAPSED: the condensed mini row keeps its own content-sized pills ──
    const collapsed = await page.evaluate(COLLAPSE);
    const mini = await page.evaluate(MEASURE_MINI);
    console.log('  mini row:', JSON.stringify(mini));
    check(collapsed.collapsed && !mini.error && mini.w > 0,
      'collapsing the banner reveals the mini trigger pill (' + JSON.stringify(mini) + ')');
    check(mini.w < mini.stripW && mini.flex === '0 0 auto',
      'the mini pill is content-sized, not stretched (' + mini.w + 'px of ' + mini.stripW + 'px, flex ' + mini.flex + ')');

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();

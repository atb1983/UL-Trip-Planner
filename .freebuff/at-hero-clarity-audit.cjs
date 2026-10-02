'use strict';
/**
 * .freebuff/at-hero-clarity-audit.cjs — what the Active Trip hero actually asks
 * of the user: its focus order, its accessible names, its touch targets, and the
 * complete inventory of text it shows.
 *
 * The code audit answers "what does each hydrator intend to write"; this answers
 * "what does a user meet", in a real browser, on the REAL template.
 *
 * Checks:
 *   1. Every focusable in the hero, in tab order, with its accessible name and
 *      its box — a control that cannot be named, or is a second tab stop for an
 *      action its parent already offers, is a finding.
 *   2. Nested interactive content (a focusable inside a focusable).
 *   3. Touch targets below 44x44 on a coarse pointer.
 *   4. The visible text inventory, region by region — the duplication audit.
 *
 * Run: node .freebuff/at-hero-clarity-audit.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4987;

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

const PAINT = (opts) => `(function () {
  var host = document.getElementById('athc-host');
  host.innerHTML = window.AT_HERO_TEMPLATE;
  var row = host.querySelector('#at-hero-chips');
  if (window.TripSummaryChips && window.TripSummaryChips.syncChips) {
    window.TripSummaryChips.syncChips(row, {
      location: 'Sierra de Gredos', activity: 'hike', crew: 'solo',
      startDate: '2026-09-21T08:00', durationDays: 2,
      activityIcon: '\\uD83C\\uDF32', durationType: true
    });
  }
  if (window.atSyncChipPairs) window.atSyncChipPairs(row);
  // Stand in for the state the hydrators write: some stats, a partly packed
  // gear pack, an unconfirmed forecast with one advisory.
  var put = function (sel, txt) { var el = host.querySelector(sel); if (el) el.textContent = txt; };
  put('[data-bind="at-hero-distance"]', '42.5 km');
  put('[data-bind="at-hero-elevation"]', '+1,240 m');
  put('[data-bind="at-hero-gear-packed"]', '3/8 packed');
  put('[data-bind="at-hero-gear-status"]', '3/8 packed \\u00b7 2 required');
  put('[data-bind="at-hero-sos"]', 'SOS: Maria');
  put('[data-bind="rm-step-state-weather"]', 'Review hazards');
  put('[data-bind="rm-step-state-ontrail"]', 'Locked');
  put('[data-bind="rm-step-state-summary"]', 'Ends at Gredos');
  put('[data-bind="at-footer-hint"]', '2 advisories need a look before you start.');
  put('[data-bind="at-header-wx-temp"] .wx-temp-val', '21\\u00b0C');
  put('[data-bind="at-header-wx-hi"]', '24\\u00b0');
  put('[data-bind="at-header-wx-lo"]', '11\\u00b0');
  put('[data-bind="at-hero-timer"]', '04:12:33');
  put('[data-bind="at-hero-timer-sub"]', 'Starts in');
  put('#rm-weather-badge', '\\uD83C\\uDEA9 1 \\u00b7 \\u26A0\\uFE0F 1');
  host.querySelector('#rm-weather-badge').hidden = false;
  // The advisory bell the capsule renders when advisories are pending.
  // A faithful mirror of the shipped markup: the id was missing until
  // 2026-10-02, which is why this audit used to report the hero's only hazard
  // affordance as a bare button#. Keep the id here or the report goes stale.
  // (No backticks in this comment: the whole PAINT body is a template literal.)
  var warn = host.querySelector('#at-hero-wx-warn');
  if (warn) warn.innerHTML = '<button type="button" id="at-wx-warn-bell" class="at-wx-warn-bell med" title="Strong wind \\u00b7 Cold morning"'
    + ' aria-label="1 severe and 1 caution weather advisories. Review Trip Insights &amp; Warnings."'
    + ' data-wx-warn-bell>\\u26A0\\uFE0F</button>';
  var gear = host.querySelector('#at-footer-gear-btn');
  if (gear) gear.hidden = ${opts.gearPill ? 'false' : 'true'};
  var wb = host.querySelector('#at-footer-warn-btn');
  if (wb) wb.hidden = ${opts.warnBtn ? 'false' : 'true'};
  var wrapHub = host.querySelector('#at-wrap-hub');
  if (wrapHub) wrapHub.hidden = true;
  var soc = host.querySelector('[data-stat="sos"]');
  if (soc) soc.hidden = ${opts.sos ? 'false' : 'true'};
  return true;
})()`;

const INSPECT = `(function () {
  var host = document.getElementById('athc-host');
  var hero = host.querySelector('.at-hero');
  var focusables = hero.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
  var name = function (el) {
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '')
      .replace(/\\s+/g, ' ').trim().slice(0, 64);
  };
  var list = [];
  for (var i = 0; i < focusables.length; i++) {
    var el = focusables[i];
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
    var r = el.getBoundingClientRect();
    list.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      cls: (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().slice(0, 40),
      name: name(el),
      w: Math.round(r.width), h: Math.round(r.height),
      role: el.getAttribute('role') || '',
      disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
      hidden: !!el.hidden,
    });
  }
  // Nested interactive: a focusable inside another focusable.
  var nested = [];
  for (var j = 0; j < focusables.length; j++) {
    var outer = focusables[j];
    for (var k = 0; k < focusables.length; k++) {
      if (k === j) continue;
      if (outer.contains(focusables[k])) nested.push(name(outer) + ' > ' + name(focusables[k]));
    }
  }
  // Visible text, region by region.
  function txt(sel) {
    var el = host.querySelector(sel);
    if (!el) return null;
    if (el.offsetParent === null) return null;
    return (el.textContent || '').replace(/\\s+/g, ' ').trim();
  }
  var chips = [];
  var row = host.querySelector('#at-hero-chips');
  for (var c = 0; c < row.children.length; c++) {
    var ch = row.children[c];
    if (ch.hidden || ch.offsetParent === null) continue;
    var t = (ch.textContent || '').replace(/\\s+/g, ' ').trim();
    if (t) chips.push(t);
  }
  return {
    heroH: Math.round(hero.getBoundingClientRect().height),
    focusables: list,
    nested: nested,
    regions: {
      title: txt('#at-trip-title'),
      stateBadge: txt('[data-bind="at-hero-state-badge"]'),
      start: txt('#at-hero-start'),
      chips: chips,
      wx: txt('#at-hero-weather'),
      timer: txt('.ha-timer-stack'),
      steps: Array.prototype.map.call(hero.querySelectorAll('.ha-step'), function (s) {
        return (s.querySelector('.ha-sl').textContent + ' / ' + s.querySelector('.ha-ss').textContent
          + ' [' + s.className + ']');
      }),
      footerHint: txt('#at-footer-hint'),
      tools: Array.prototype.map.call(hero.querySelectorAll('.ha-tool-chip'), function (b) {
        return (b.id + ': ' + (b.textContent || '').replace(/\\s+/g, ' ').trim());
      }),
      cta: txt('#at-deploy-btn'),
      warnBtn: host.querySelector('#at-footer-warn-btn') ? host.querySelector('#at-footer-warn-btn').textContent.replace(/\\s+/g,' ').trim() : null,
      gearBtn: host.querySelector('#at-footer-gear-btn') ? host.querySelector('#at-footer-gear-btn').textContent.replace(/\\s+/g,' ').trim() : null,
    },
  };
})()`;

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  NOTE ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    // A touch phone: the coarse-pointer media queries are the ones that decide
    // whether a control reaches the 44px floor, so they are measured, not assumed.
    const touchCtx = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });
    const touchPage = await touchCtx.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.AT_HERO_TEMPLATE === 'string', null, { timeout: 60000 });
    await page.evaluate(() => {
      const host = document.createElement('div');
      host.id = 'athc-host';
      document.body.appendChild(host);
    });

    for (const scenario of [
      { name: 'A — pre-deploy, one advisory, gear pill shown', gearPill: true, warnBtn: true, sos: false },
      { name: 'B — live, pack partly packed, no pill', gearPill: false, warnBtn: false, sos: true },
    ]) {
      await page.evaluate(PAINT(scenario));
      await page.waitForTimeout(250);
      const dbg = await page.evaluate(() => {
        var h = document.getElementById('athc-host');
        return { len: h.innerHTML.length, head: h.innerHTML.slice(0, 120), hasHero: !!h.querySelector('.at-hero') };
      });
      if (!dbg.hasHero) { console.log('DEBUG', JSON.stringify(dbg)); }
      const r = await page.evaluate(INSPECT);
      console.log('\n=== ' + scenario.name + ' (hero ' + r.heroH + 'px) ===');
      console.log('regions:', JSON.stringify(r.regions, null, 2));
      console.log('focusables:');
      for (const f of r.focusables) {
        console.log('  - ' + f.tag + '#' + f.id + (f.role ? '[' + f.role + ']' : '')
          + ' ' + f.w + 'x' + f.h + (f.disabled ? ' DISABLED' : '') + '  "' + f.name + '"');
      }
      if (r.nested.length) {
        console.log('NESTED INTERACTIVE:');
        for (const n of r.nested) console.log('  ! ' + n);
        check(false, scenario.name + ': no focusable inside a focusable', r.nested.join(' | '));
      } else {
        check(true, scenario.name + ': no nested interactive content');
      }
      // The 44x44 floor is a TOUCH rule (WCAG 2.5.5 target size), and the
      // hero's desktop density is a deliberate user decision — so the desktop
      // pass REPORTS the sizes instead of failing on them, and the touch pass
      // below is the one that gates. Measuring the wrong pointer made this probe
      // cry wolf on a design the user asked for.
      const small = r.focusables.filter((f) => f.w > 0 && (f.w < 44 || f.h < 44));
      console.log('  sizes under 44 on a FINE pointer (by design, reported): '
        + (small.map((f) => f.tag + '#' + f.id + ' ' + f.w + 'x' + f.h).join(', ') || 'none'));
      check(true, scenario.name + ': desktop sizes reported (the floor is asserted on touch, below)');
    }
    // ── Touch pass: the same hero on a phone, where `pointer: coarse` applies.
    await touchPage.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await touchPage.waitForFunction(() => typeof window.AT_HERO_TEMPLATE === 'string', null, { timeout: 60000 });
    await touchPage.evaluate(() => {
      const host = document.createElement('div');
      host.id = 'athc-host';
      document.body.appendChild(host);
    });
    await touchPage.evaluate(PAINT({ gearPill: false, warnBtn: true, sos: false }));
    await touchPage.waitForTimeout(250);
    const t = await touchPage.evaluate(INSPECT);
    console.log('\n=== C — 390px touch phone (coarse pointer) ===');
    console.log('chips:', JSON.stringify(t.regions.chips));
    console.log('focusables:');
    for (const f of t.focusables) {
      console.log('  - ' + f.tag + '#' + f.id + (f.role ? '[' + f.role + ']' : '')
        + ' ' + f.w + 'x' + f.h + (f.disabled ? ' DISABLED' : '') + '  "' + f.name + '"');
    }
    const tSmall = t.focusables.filter((f) => f.w > 0 && (f.w < 44 || f.h < 44));
    if (tSmall.length) {
      check(false, 'C — touch: every focusable reaches 44x44',
        tSmall.map((f) => f.tag + '#' + f.id + ' ' + f.w + 'x' + f.h).join(', '));
    } else {
      check(true, 'C — touch: every focusable reaches 44x44');
    }
  } finally {
    await browser.close();
    child.kill();
  }
  console.log('\n' + results.filter((x) => x.ok).length + ' ok, ' + results.filter((x) => !x.ok).length + ' findings');
})().catch((e) => { console.error(e); process.exit(1); });

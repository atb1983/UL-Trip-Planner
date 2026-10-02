'use strict';
/**
 * .freebuff/gp-strat-pop-space.cjs — the strategy popover's SPACING, measured.
 *
 * The card-local CSS for `.gp-strat-*` exists only inside a string in
 * GearPackWidget.mjs, so it cannot be found by grepping the built tree and cannot
 * be reasoned about by reading it — the two rules that matter (a base
 * `flex-direction:column` and a later `row`) are 20 lines apart with a comment
 * between them. Every claim here is therefore measured on the served app.
 *
 * What is checked, and why each one is a spacing defect rather than taste:
 *  1. The title and the hint are on SEPARATE lines. They are two bare `<span>`s
 *     inside `.gp-strat-radio-body` and neither declares `display`, so they are
 *     inline and run together on one line — the hint reads as a continuation of
 *     the label, which is exactly the "row reads as one run of text" complaint.
 *  2. There is a real, non-zero gap between the label and its hint.
 *  3. The three rows have EQUAL heights. A row that grows with its hint while its
 *     neighbours do not makes the group look accidental.
 *  4. The group gap and the row padding are on one rhythm, and the heading is
 *     aligned to the row TEXT rather than floating at the row's edge.
 *  5. Nothing overflows the popover, and every row is at least a 44px touch
 *     target on a coarse pointer.
 *  6. Long hint text wraps rather than being clipped.
 *
 * Run: node .freebuff/gp-strat-pop-space.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;
const CA = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
  + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

function start() {
  const c = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT, env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('harness did not start')), 20000);
    c.stdout.on('data', (d) => { if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); res(c); } });
  });
}

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  \u2192 ' + detail));
}

const SEED = `(function () {
  var C = [
    { name: 'Puffy Jacket', category: 'Clothing', weight: 450, layer: 'insulation' },
    { name: '2P Tent', category: 'Shelter', weight: 1500, layer: 'tent' },
    { name: 'Quilt 20F', category: 'Sleep', weight: 540, layer: 'bag' },
    { name: 'Stove', category: 'Cook & Hydration', weight: 90, layer: 'other' }
  ];
  var ls = window.localStorage;
  ls.setItem('td_gear_closet', JSON.stringify(C));
  ls.setItem('td_gear_checklist', JSON.stringify({ 'Puffy Jacket': true }));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('plugin_weather', 'true');
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', durationDays: 2, distance: 20 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  return 1;
}())`;

const OPEN = `(function () {
  var chip = document.querySelector('[data-gp-strat-menu]');
  if (!chip) return { error: 'no-strategy-chip' };
  chip.click();
  var pop = document.getElementById('gp-strat-pop');
  if (!pop) return { error: 'popover did not open' };
  var rows = Array.prototype.slice.call(pop.querySelectorAll('.gp-strat-radio'));
  function box(sel, el) { var e = el || pop.querySelector(sel); if (!e) return null;
    var r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }
  var out = {
    sheet: (function(){var out=[];for(var i=0;i<document.querySelectorAll('style').length;i++){var st=document.querySelectorAll('style')[i];var tc=st.textContent||'';if(tc.indexOf('gp-strat')!==-1||tc.indexOf('gp-pc-strat')!==-1)out.push({id:st.id||'(none)',len:tc.length,hasBlock:tc.indexOf('gp-strat-radio-t { display:block')!==-1,hasGroup:tc.indexOf('gp-strat-group')!==-1, samples:(function(){var out={};['.gp-main-header','.gp2-btn','.gp-qa-results','.gp-strat-chip','.gp-strat-group','.gp-strat-pop','.gp-strat-radio','.gp2-pack','.gp-summary','gp-widget-styles'].forEach(function(k){out[k]=tc.indexOf(k);});return out;})(), tail:tc.slice(-160),hasChip:tc.indexOf('gp-strat-chip')!==-1,len2:tc.length});}return out;})(), styleTags: document.querySelectorAll('style').length,
    visible: !!pop.offsetParent || pop.getClientRects().length > 0,
    pop: box(null, pop),
    heading: box('.gp-strat-pop-h'),
    rows: rows.map(function (r) {
      var t = r.querySelector('.gp-strat-radio-t');
      var hEl = r.querySelector('.gp-strat-radio-h');
      var rt = t ? t.getBoundingClientRect() : null;
      var rh = hEl ? hEl.getBoundingClientRect() : null;
      var rr = r.getBoundingClientRect();
      var cs = getComputedStyle(t || r);
      return {
        name: t ? t.textContent : '?',
        row: { x: Math.round(rr.left), y: Math.round(rr.top), w: Math.round(rr.width), h: Math.round(rr.height) },
        t: rt ? { y: Math.round(rt.top), h: Math.round(rt.height), display: cs.display } : null,
        hint: rh ? { y: Math.round(rh.top), h: Math.round(rh.height) } : null,
        titleLines: t ? Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight || 14)) : 0,
        hintClipped: hEl ? hEl.scrollHeight > hEl.clientHeight + 1 : null,
      };
    }),
    groupGap: (function () {
      var g = pop.querySelector('.gp-strat-group');
      if (!g) return null;
      var rs = g.getBoundingClientRect();
      var kids = Array.prototype.slice.call(g.children);
      if (kids.length < 2) return null;
      return Math.round(kids[1].getBoundingClientRect().top - kids[0].getBoundingClientRect().bottom);
    })(),
    rowPad: (function () {
      var r = pop.querySelector('.gp-strat-radio');
      if (!r) return null;
      var cs = getComputedStyle(r);
      return { top: cs.paddingTop, right: cs.paddingRight, bottom: cs.paddingBottom, left: cs.paddingLeft };
    })(),
    rowGap: (function () {
      var r = pop.querySelector('.gp-strat-radio');
      return r ? getComputedStyle(r).rowGap || getComputedStyle(r).gap : null;
    })(),
    titleHintGap: (function () {
      var r = pop.querySelector('.gp-strat-radio');
      if (!r) return null;
      var t = r.querySelector('.gp-strat-radio-t');
      var hEl = r.querySelector('.gp-strat-radio-h');
      if (!t || !hEl) return null;
      return Math.round(hEl.getBoundingClientRect().top - t.getBoundingClientRect().bottom);
    })(),
    headingAlign: (function () {
      var h = pop.querySelector('.gp-strat-pop-h');
      var r = pop.querySelector('.gp-strat-radio');
      var t = r && r.querySelector('.gp-strat-radio-t');
      var ico = r && r.querySelector('.gp-strat-radio-ico');
      if (!h || !t || !ico) return null;
      return {
        headingTextLeft: (function(){var n=h.firstChild;if(!n||n.nodeType!==3)return null;var rg=document.createRange();rg.selectNodeContents(n);return Math.round(rg.getBoundingClientRect().left);})(),rowTextLeft: (function(){var n=t.firstChild;if(!n||n.nodeType!==3)return null;var rg=document.createRange();rg.selectNodeContents(n);return Math.round(rg.getBoundingClientRect().left);})(),headingPadLeft: getComputedStyle(h).paddingLeft, headingVarIco: getComputedStyle(h).getPropertyValue('--gp-strat-ico'), headingToRowEdge: Math.round(h.getBoundingClientRect().left - r.getBoundingClientRect().left),
        headingToText: Math.round(h.getBoundingClientRect().left - t.getBoundingClientRect().left),
        textToRowEdge: Math.round(t.getBoundingClientRect().left - r.getBoundingClientRect().left),
      };
    })(),
    icoTopVsTitle: (function () {
      var r = pop.querySelector('.gp-strat-radio');
      var ico = r && r.querySelector('.gp-strat-radio-ico');
      var t = r && r.querySelector('.gp-strat-radio-t');
      if (!ico || !t) return null;
      return Math.round(ico.getBoundingClientRect().top - t.getBoundingClientRect().top);
    })(),
  };
  return out;
}())`;

(async () => {
  const child = await start();
  let browser = null;
  for (const a of (fs.existsSync(CA) ? [{ executablePath: CA }] : []).concat([{}, { channel: 'msedge' }, { channel: 'chrome' }])) {
    try { browser = await chromium.launch(Object.assign({ headless: true }, a)); break; } catch (e) { /* next */ }
  }
  /* serviceWorkers:'block' is REQUIRED for this probe to measure the build it was
     pointed at. The app registers a service worker that caches module URLs, so a
     re-run after a rebuild was served the PREVIOUS GearPackWidget.mjs: the
     injected sheet was 39KB and correct-looking, it simply did not contain the
     rule under test. A probe that silently measures a stale build is worse than
     no probe, because it reports the old numbers as the new finding. */
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountGearPackWidget), { timeout: 30000 });
    await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()));
    await page.evaluate(() => {
      if (window.PluginKeyAvailability) {
        window.PluginKeyAvailability.computeStatus = function () { return { available: true, demo: false }; };
      }
    });
    await page.evaluate(SEED);

    const m = await page.evaluate(`(function () {
      var host = document.getElementById('gpss-host');
      if (!host) {
        host = document.createElement('div'); host.id = 'gpss-host';
        host.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:1;background:#0b1220;';
        document.body.appendChild(host);
      }
      host.innerHTML = '';
      var slot = document.createElement('div'); host.appendChild(slot);
      window.mountGearPackWidget(slot);
      return { rows: slot.querySelectorAll('.gp-item').length };
    }())`);
    check(!m.error, 'the widget mounts', JSON.stringify(m));

    const r = await page.evaluate(OPEN);
    console.log('  measured: ' + JSON.stringify(r, null, 1));
    check(!r.error, 'the strategy popover opens', r.error);

    /* 1 + 2. title and hint on separate lines, with a real gap. */
    const row = r.rows[0];
    check(row.t && row.t.display === 'block',
      'the label is a BLOCK \u2014 as a bare inline span it runs into its hint', row.t && row.t.display);
    check(r.titleHintGap !== null && r.titleHintGap > 0,
      'there is a real gap between the label and its hint (' + r.titleHintGap + 'px)', r.titleHintGap);
    check(row.hint && row.hint.y >= row.t.y + row.t.h - 1,
      'the hint starts BELOW the label, not beside it', JSON.stringify({ t: row.t, hint: row.hint }));

    /* 3. equal row heights. */
    const heights = r.rows.map((x) => x.row.h);
    check(Math.max.apply(null, heights) - Math.min.apply(null, heights) <= 1,
      'the three rows are the same height (' + heights.join(', ') + ')', heights.join(','));

    /* 4. one rhythm + heading aligned to the text. */
    check(r.groupGap !== null && r.groupGap >= 2 && r.groupGap <= 8,
      'the gap between rows is on rhythm (' + r.groupGap + 'px)', r.groupGap);
    check(r.rowGap !== null,
      'the gap inside a row (icon \u2192 text \u2192 mark) is declared', r.rowGap);
    check(r.headingAlign && r.headingAlign.headingTextLeft !== null && Math.abs(r.headingAlign.headingTextLeft - r.headingAlign.rowTextLeft) <= 2,
      'the heading\u0027s own text lines up with the row text \u2014 the heading box sits at the row edge, its 34px indent is what has to match',
      JSON.stringify(r.headingAlign));

    /* optical icon alignment */
    check(r.icoTopVsTitle !== null && Math.abs(r.icoTopVsTitle) <= 3,
      'the glyph sits on the label\u0027s first line optically (delta ' + r.icoTopVsTitle + 'px)', r.icoTopVsTitle);

    /* 5 + 6. nothing clipped, nothing overflowing. */
    check(r.rows.every((x) => !x.hintClipped), 'no hint is clipped', JSON.stringify(r.rows.map((x) => x.hintClipped)));
    const widest = Math.max.apply(null, r.rows.map((x) => x.row.w));
    check(widest <= r.pop.w + 1, 'no row overflows the popover', widest + ' vs ' + r.pop.w);
    check(r.rows.every((x) => x.row.h >= 44), 'every row is at least a 44px target',
      JSON.stringify(r.rows.map((x) => x.row.h)));

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) { }
  }
  const failed = results.filter((x) => !x.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();
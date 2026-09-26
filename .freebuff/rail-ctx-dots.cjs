'use strict';
/**
 * .freebuff/rail-ctx-dots.cjs — are the three ⋯ dots vertically centred inside
 * the rail context trigger?
 *
 * The trigger sets `align-items: center` AND a bottom padding. Centring happens
 * in the CONTENT box, so any bottom padding rides the dots upward by half its
 * value. The padding is deliberate (it opens a gap to the Dashboard pill
 * below), so the fix belongs in the box model, not in an offset hack.
 *
 * The e2e harness's rail is behind the auth gate, so this reproduces the
 * trigger's real container (.rail-inner > .rail-options-row) under the real
 * shipping stylesheet (src/shell/chrome/Rail.html is pure CSS).
 *
 * Run: node .freebuff/rail-ctx-dots.cjs
 *      node .freebuff/rail-ctx-dots.cjs --override '<css>'
 * An override lets a candidate fix be judged without editing the source.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const OVI = argv.indexOf('--override');
const OVERRIDE = OVI !== -1 ? argv[OVI + 1] || '' : '';

const ROOT = path.resolve(__dirname, '..');
const RAIL_CSS = fs.readFileSync(path.join(ROOT, 'src/shell/chrome/Rail.html'), 'utf8')
  .replace(/^[\s\S]*?<style>/, '').replace(/<\/style>[\s\S]*$/, '');
const PREAMBLE = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_preamble.css'), 'utf8');

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

const TRIGGER =
  '<button type="button" class="rail-ctx-trigger" id="rail-ctx-trigger"'
  + ' aria-label="Customize sidebar buttons" title="Customize sidebar buttons"'
  + ' data-i18n-aria-label="sidebar.customize" data-i18n-title="sidebar.customize"'
  + ' aria-haspopup="true" aria-expanded="false">'
  + '<span class="rail-ctx-dots" aria-hidden="true"><span></span><span></span><span></span></span>'
  + '</button>';

const PAGE = (labels) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${PREAMBLE}
${RAIL_CSS}
${OVERRIDE}
#shell { height: 660px; display: flex; }
#shell #shell-rail { display: flex !important; }
</style></head><body>
<div id="shell" class="${labels ? 'sidebar-labels' : ''}">
  <div id="shell-rail">
    <div class="rail-inner">
      <div class="rail-options-row">${TRIGGER}</div>
      <div class="rail-pinned-top">
        <ul class="rail-tablist" role="tablist" aria-label="Dashboard home">
          <li><button type="button" role="tab" class="rail-tab" data-tab="overview" aria-selected="true" tabindex="0" aria-label="Overview">
            <span class="rail-icon-wrap"><span aria-hidden="true">🏠</span></span>
            <span class="rail-tab-copy"><span class="rail-tab-label">Overview</span></span>
          </button></li>
        </ul>
      </div>
    </div>
  </div>
  <div style="flex:1"></div>
</div>
</body></html>`;

const MEASURE = () => {
  const btn = document.getElementById('rail-ctx-trigger');
  const dots = btn.querySelector('.rail-ctx-dots');
  const br = btn.getBoundingClientRect();
  const dr = dots.getBoundingClientRect();
  const cs = getComputedStyle(btn);
  const dotRects = [...dots.children].map((d) => {
    const r = d.getBoundingClientRect();
    return { top: +r.top.toFixed(2), h: +r.height.toFixed(2), centre: +(r.top + r.height / 2).toFixed(2) };
  });
  const btnCentre = br.top + br.height / 2;
  // The paint box excludes the border; use the padding box (border-box minus
  // border) so we compare against where centring actually happens.
  const padTop = parseFloat(cs.paddingTop) || 0;
  const padBottom = parseFloat(cs.paddingBottom) || 0;
  const borderTop = parseFloat(cs.borderTopWidth) || 0;
  const borderBottom = parseFloat(cs.borderBottomWidth) || 0;
  const contentTop = br.top + borderTop + padTop;
  const contentBottom = br.bottom - borderBottom - padBottom;
  return {
    btn: { h: +br.height.toFixed(2), w: +br.width.toFixed(2), centre: +btnCentre.toFixed(2),
      bottom: +br.bottom.toFixed(2) },
    dots: { h: +dr.height.toFixed(2), centre: +(dr.top + dr.height / 2).toFixed(2),
      top: +dr.top.toFixed(2) },
    pad: { top: padTop, bottom: padBottom, left: cs.paddingLeft, right: cs.paddingRight },
    alignItems: cs.alignItems, justifyContent: cs.justifyContent,
    // Where align-items:center actually centres: the CONTENT box.
    contentBox: { top: +contentTop.toFixed(2), bottom: +contentBottom.toFixed(2),
      centre: +((contentTop + contentBottom) / 2).toFixed(2) },
    // Positive = dots sit ABOVE the button's visual centre.
    offVsButtonCentre: +(btnCentre - (dr.top + dr.height / 2)).toFixed(2),
    offVsContentCentre: +(((contentTop + contentBottom) / 2) - (dr.top + dr.height / 2)).toFixed(2),
    dotRects,
    // Gap from the button's bottom edge to whatever is below it.
    gapBelow: (() => {
      const row = btn.closest('.rail-options-row');
      const pinned = document.querySelector('.rail-pinned-top');
      return pinned ? +(pinned.getBoundingClientRect().top - br.bottom).toFixed(2) : null;
    })(),
  };
};

function serve(html) {
  return new Promise((res) => {
    const srv = http.createServer((rq, r) => {
      r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      r.end(html);
    });
    srv.listen(0, '127.0.0.1', () => res({ srv, port: srv.address().port }));
  });
}

(async () => {
  const browser = await launchAny();
  let fail = 0;
  for (const [label, labels, width] of [['labels', true, 1280], ['compact', false, 1280], ['mobile', false, 420]]) {
    const { srv, port } = await serve(PAGE(labels));
    const page = await browser.newPage();
    await page.setViewportSize({ width, height: 800 });
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load' });
    const r = await page.evaluate(MEASURE);
    const ok = Math.abs(r.offVsButtonCentre) <= 0.5;
    if (!ok) fail++;
    console.log((ok ? 'CENTERED  ' : 'OFF-CENTRE') + '  ' + label.padEnd(8)
      + 'btn ' + r.btn.h + 'px  dots ' + r.dots.h + 'px'
      + '  pad-bottom=' + r.pad.bottom
      + '  dots are ' + r.offVsButtonCentre + 'px above the button centre'
      + '  gapBelow=' + r.gapBelow);
    if (label === 'labels') {
      await page.locator('#rail-ctx-trigger').screenshot({
        path: path.join(ROOT, '.freebuff', 'rail-ctx-dots-' + label + '.png'),
      });
    }
    await page.close();
    srv.close();
  }
  await browser.close();
  console.log(fail ? '\n' + fail + ' mode(s) off-centre' : '\nall modes centred');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

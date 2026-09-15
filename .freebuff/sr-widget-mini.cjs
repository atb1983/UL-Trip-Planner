#!/usr/bin/env node
/**
 * .freebuff/sr-widget-mini.cjs — scratch harness for the Saved Routes widget's
 * COLLAPSED (mini) card. Uses the REAL shared widget stylesheet
 * (src/styles/styles/_widgets.css) plus the widget's own SR_CSS, extracted from
 * src/views/widgets/SavedRoutesWidget.mjs by evaluating its literal concat.
 *
 *   node .freebuff/sr-widget-mini.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const WIDGET_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_widgets.css'), 'utf8');
const SRC = fs.readFileSync(path.join(ROOT, 'src/views/widgets/SavedRoutesWidget.mjs'), 'utf8');

// Extract the `var SR_CSS = '' + '...' + '...';` statement (pure concatenation
// of single-quoted literals — no interpolation, so evaluating it is safe).
const lines = SRC.split(/\r?\n/);
let start = lines.findIndex((l) => /var SR_CSS\s*=/.test(l));
let decl = [];
for (let i = start; i < lines.length; i++) {
  const l = lines[i];
  // The statement is a chain of `+ '...'` segments with `// ...` section
  // comments between them, so both keep the chain alive; anything else ends it.
  if (i === start || /^\s*\+/.test(l) || /^\s*\/\//.test(l)) { decl.push(l.replace(/^\s*var SR_CSS\s*=\s*/, '')); continue; }
  break;
}
// eslint-disable-next-line no-eval
const SR_CSS = eval(decl.join('\n'));
if (!SR_CSS || SR_CSS.length < 200) { console.error('SR_CSS extraction failed'); process.exit(1); }

const HEADER =
  '<div class="w-h">' +
  '<span class="w-emoji" aria-hidden="true">🗺️</span>' +
  '<span class="w-title" id="saved-routes-widget-title">Routes</span>' +
  '<span class="widget-actions"><button type="button" class="widget-action-btn widget-collapse-toggle" role="switch" aria-checked="false" aria-label="Expand widget" title="Expand widget">▾</button></span>' +
  '</div>';

const MINI =
  '<div class="widget-mini-preview sr-mini-preview" id="sr-mini-preview">' +
  '<div class="sr-mp-ico" aria-hidden="true">🗺️</div>' +
  '<div><div class="sr-mp-count" data-bind="sr-mp-count">2 routes</div>' +
  '<div class="sr-mp-sub" data-bind="sr-mp-sub">25,0 km · 1 activities</div></div>' +
  '</div>';

const VERBOSE =
  '<div class="sr-widget-root">' +
  '<div class="sr-summary-strip">' +
  '<div class="sr-sum-chip"><div class="sr-sum-val" data-bind="sr-sum-routes">0</div><div class="sr-sum-lbl">routes</div></div>' +
  '<div class="sr-sum-chip"><div class="sr-sum-val accent" data-bind="sr-sum-km">0</div><div class="sr-sum-lbl">total km</div></div>' +
  '<div class="sr-sum-chip"><div class="sr-sum-val green" data-bind="sr-sum-act">0</div><div class="sr-sum-lbl">activities</div></div>' +
  '</div>' +
  '<div class="sr-route-list sr-card-strip" id="sr-cards"></div>' +
  '<button type="button" class="sr-view-all" id="sr-view-all">View all routes →</button>' +
  '</div>';

function card(state, w) {
  return '<div class="cell" style="width:' + w + 'px">' +
    '<div class="widget grid-span-1" data-widget-state="' + state + '" role="region" aria-labelledby="saved-routes-widget-title">' +
    HEADER + MINI + VERBOSE +
    '</div></div>';
}

const HEAD = '<!doctype html><html><head><meta charset="utf-8">' +
  '<style>/* The app reset (_preamble.css) — without it every border-box element\n' +
  '   measures 2-4px larger than in the app. */\n' +
  '*{box-sizing:border-box}\n' +
  ':root{--widget-font-xs:9px;--widget-font-sm:10px;--widget-font-xl:22px;--text-primary:#f8fafc;--text-secondary:#94a3b8;--text-tertiary:#64748b;--accent:#06b6d4;--success:#10b981;--radius-lg:16px}\n' +
  'html,body{margin:0;background:#0b0f19;color:#f8fafc;font-family:Inter,system-ui,sans-serif}\n' +
  '.cell{margin:12px;display:inline-block;vertical-align:top}\n' +
  '.widget-actions{margin-left:auto;display:inline-flex;gap:4px}\n' +
  '.widget-action-btn{background:none;border:none;color:#94a3b8;cursor:pointer;font-size:12px;min-width:24px;min-height:24px}\n' +
  '</style>' +
  '<style>' + WIDGET_CSS + '</style>' +
  '<style>' + SR_CSS + '</style>' +
  '</head><body>' +
  '<div>' + [300, 360, 430].map((w) => card('mini', w)).join('') + '</div>' +
  '<div>' + [300, 360, 430].map((w) => card('expanded', w)).join('') + '</div>' +
  '</body></html>';

fs.writeFileSync(path.join(__dirname, 'sr-widget-mini.html'), HEAD);
console.log('wrote .freebuff/sr-widget-mini.html (SR_CSS ' + SR_CSS.length + ' chars)');

(async () => {
  let browser;
  for (const a of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try { browser = await chromium.launch(Object.assign({ headless: true }, a)); break; } catch (_) {}
  }
  if (!browser) { console.error('no browser'); process.exit(1); }
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2 });
  await page.goto('file://' + path.join(__dirname, 'sr-widget-mini.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  const out = await page.evaluate(() => {
    const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: +b.top.toFixed(1), h: +b.height.toFixed(1), w: +b.width.toFixed(1) }; };
    return [...document.querySelectorAll('.cell')].map((cell) => {
      const widget = cell.querySelector('.widget');
      const cs = getComputedStyle(widget);
      const head = widget.querySelector('.w-h');
      const mini = widget.querySelector('.widget-mini-preview');
      const ico = widget.querySelector('.sr-mp-ico');
      const count = widget.querySelector('.sr-mp-count');
      const sub = widget.querySelector('.sr-mp-sub');
      const verbose = widget.querySelector('.sr-widget-root');
      const miniCs = getComputedStyle(mini);
      return {
        state: widget.getAttribute('data-widget-state'),
        cardW: box(widget).w, cardH: box(widget).h,
        pad: cs.padding, height: cs.height, just: cs.justifyContent, overflow: cs.overflow,
        contentBoxH: +(widget.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)).toFixed(1),
        header: box(head),
        headerMargins: getComputedStyle(head).marginBottom + ' / ' + getComputedStyle(head).paddingBottom,
        mini: box(mini),
        miniPad: miniCs.padding, miniMinH: miniCs.minHeight, miniMarginTop: miniCs.marginTop,
        miniVisible: miniCs.display,
        miniScrollH: mini.scrollHeight, miniClientH: mini.clientHeight,
        miniClipped: mini.scrollHeight > mini.clientHeight + 1,
        ico: box(ico), count: box(count), sub: box(sub),
        verboseH: box(verbose).h,
        widgetScrollH: widget.scrollHeight,
        widgetClipped: widget.scrollHeight > widget.clientHeight + 1,
        bottomGap: +((widget.getBoundingClientRect().bottom - parseFloat(cs.paddingBottom)) - mini.getBoundingClientRect().bottom).toFixed(1),
      };
    });
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();

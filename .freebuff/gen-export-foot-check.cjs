/* Scratch: renders the SHIPPING MapPanel CSS + the button system + the real
   Route Details foot markup, so the two stacked CTAs can be eyeballed and
   measured. Disposable (.freebuff/ is local scratch). */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const css = read('src/panels/MapPanel.css');
const tokens = read('src/styles/styles/_tokens.css');
const buttons = read('src/styles/styles/_buttons.css');

const ICO_DOWNLOAD = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"'
  + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<path d="M12 3v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 20h16"/></svg>';

const foot = '<div class="mp-route-page" id="mp-route-details-page">'
  + '<div class="mp-route-page-head">'
  + '<button type="button" class="panel-icon-btn-sm mp-route-page-back" id="mp-route-details-back">←</button>'
  + '<span class="mp-route-page-title"><span aria-hidden="true">📋</span> <span>Route Details</span>'
  + '<span class="mp-route-details-mode">· 🚶 Walk</span></span>'
  + '<button type="button" class="mp-step-toggle on" id="mp-step-toggle" aria-pressed="true">'
  + '<span class="mp-step-toggle-ico" aria-hidden="true">①②③</span> <span>Steps on map</span></button>'
  + '</div>'
  + '<div class="mp-route-page-body">'
  + '<div class="mp-route-step"><span class="mp-route-step-num" aria-hidden="true">①</span>'
  + '<span class="mp-route-step-icon" aria-hidden="true">↱</span>'
  + '<span class="mp-route-step-instr">Turn right onto the forestry track</span>'
  + '<span class="mp-route-step-dist">1.2 km</span></div>'
  + '</div>'
  + '<div class="mp-route-page-foot">'
  + '<button type="button" class="ul-cta mp-export-details-btn" id="mp-export-details-btn">'
  + ICO_DOWNLOAD + ' <span>Export route details</span></button>'
  + '<button type="button" class="ul-cta ul-cta--danger" id="mp-clear-route-btn">🗑️ Clear route</button>'
  + '</div>'
  + '</div>';

const shell = `
* { box-sizing: border-box; }
body { margin:0; background:#0b0f19; color:var(--text-primary,#f8fafc);
       font-family:'Inter',-apple-system,BlinkMacSystemFont,sans-serif; }
button, input, select, textarea, label, form { margin: 0; }
.panel-icon-btn-sm { display:inline-flex; align-items:center; justify-content:center;
  width:28px; height:28px; padding:0; border-radius:6px; border:1px solid rgba(255,255,255,0.12);
  background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); cursor:pointer; font-size:12px; }
.mp-sidebar { padding:10px; display:flex; flex-direction:column; background:rgba(9,10,15,0.75); }
.mp-route-page { container-type:inline-size; container-name:mp-route-page; }
`;

/* Two cases: the narrow column (page ≤272px → the chip is a full-width row and
   the page fills the column) and the wide one. */
const cases = [
  { vw: 900, col: 230, tag: 'desktop 900 · sidebar 230 (page ~210)' },
  { vw: 900, col: 320, tag: 'desktop 900 · sidebar 320 (page ~300)' },
  { vw: 375, col: 230, tag: 'phone 375 · sidebar 230 (page ~210)' },
];

const frames = cases.map(function (c, i) {
  const srcdoc = '<!doctype html><html><head><meta charset="utf-8"><style>'
    + shell + tokens + buttons + css + '</style></head><body>'
    + '<div class="mp-sidebar" style="width:' + c.col + 'px;height:520px">' + foot + '</div>'
    + '</body></html>';
  return '<div class="lbl">' + c.tag + '</div><iframe id="f' + i + '" width="' + (c.col + 20)
    + '" height="540" srcdoc="'
    + srcdoc.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    + '"></iframe>';
}).join('\n');

fs.writeFileSync(path.join(__dirname, 'export-foot-check.html'),
  '<!doctype html><html><head><meta charset="utf-8"><title>Route Details foot</title>'
  + '<style>body{margin:0;padding:8px;background:#111827;color:#e5e7eb;font:12px sans-serif}'
  + 'iframe{border:1px dashed #374151;display:inline-block;vertical-align:top;background:#0b0f19;margin-right:10px}'
  + '.lbl{color:#9ca3af;margin:8px 0 4px}</style></head><body>' + frames + '</body></html>');
console.log('wrote .freebuff/export-foot-check.html');

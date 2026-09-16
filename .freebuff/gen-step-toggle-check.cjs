/* Scratch: renders the SHIPPING MapPanel CSS + the real Route Details head
   markup inside width-accurate iframes, so the toggle's layout can be measured
   at each sidebar column width. Disposable (.freebuff/ is local scratch). */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'src', 'panels', 'MapPanel.css'), 'utf8');

const head = '<div class="mp-route-page" id="mp-route-details-page" role="region">'
  + '<div class="mp-route-page-head">'
  + '<button type="button" class="panel-icon-btn-sm mp-route-page-back" id="mp-route-details-back" aria-label="Back to sidebar">←</button>'
  + '<span class="mp-route-page-title" id="mp-route-page-title">'
  + '<span aria-hidden="true">📋</span> <span data-i18n="panel.map.routeDetails">Route Details</span>'
  + '<span class="mp-route-details-mode" id="mp-route-details-mode">· 🚶 Walk</span>'
  + '</span>'
  + '<button type="button" class="mp-step-toggle on" id="mp-step-toggle" aria-pressed="true" title="Hide the numbered steps on the map">'
  + '<span class="mp-step-toggle-ico" aria-hidden="true">①②③</span>'
  + ' <span data-i18n="panel.map.stepsOnMap">Steps on map</span></button>'
  + '</div>'
  + '<div class="mp-route-page-body">'
  + '<div class="mp-route-step" role="button" tabindex="0"><span class="mp-route-step-num" aria-hidden="true">①</span>'
  + '<span class="mp-route-step-icon" aria-hidden="true">↱</span>'
  + '<span class="mp-route-step-instr">Turn right onto the forestry track</span>'
  + '<span class="mp-route-step-dist">1.2 km</span></div>'
  + '</div></div>';

/* The panel's own icon-button primitive + the shared token/reset bits the head
   depends on. MapPanel.css assumes the app shell for those. */
const shell = `
:root { --text-secondary:#94a3b8; --text-tertiary:#64748b; --text-primary:#f8fafc;
        --accent:#06b6d4; --violet:#a78bfa; --radius-sm:8px; }
* { box-sizing: border-box; }
body { margin:0; background:#0b0f19; color:var(--text-primary);
       font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; }
button, input, select, textarea, label, form { margin: 0; }
.panel-icon-btn-sm { display:inline-flex; align-items:center; justify-content:center;
  width:28px; height:28px; padding:0; border-radius:6px; border:1px solid rgba(255,255,255,0.12);
  background:rgba(255,255,255,0.04); color:var(--text-secondary); cursor:pointer; font-size:12px; }
.mp-sidebar { padding: 10px; display:flex; flex-direction:column; background:rgba(9,10,15,0.75); }
.mp-route-page { container-type: inline-size; container-name: mp-route-page; }
`;

/* Two axes matter and they are NOT the same number: the viewport width drives
   the panel's @media rules, and the sidebar COLUMN width drives the page's
   @container rules. So every case is measured at a honest viewport with a
   fixed sidebar column inside it. */
const cases = [
  { vw: 900, col: 230, tag: 'desktop viewport 900 · sidebar 230 (content ~210)' },
  { vw: 900, col: 272, tag: 'desktop viewport 900 · sidebar 272 (content ~252)' },
  { vw: 900, col: 292, tag: 'desktop viewport 900 · sidebar 292 (content ~272)' },
  { vw: 900, col: 300, tag: 'desktop viewport 900 · sidebar 300 (content ~280)' },
  { vw: 900, col: 340, tag: 'desktop viewport 900 · sidebar 340 (content ~320)' },
  { vw: 375, col: 230, tag: 'phone viewport 375 · sidebar 230 (content ~210)' },
  { vw: 375, col: 320, tag: 'phone viewport 375 · sidebar 320 (content ~300)' },
];
const frames = cases.map(function (c, i) {
  const srcdoc = '<!doctype html><html><head><meta charset="utf-8"><style>'
    + shell + css + '</style></head><body>'
    + '<div class="mp-sidebar" id="sb" style="width:' + c.col + 'px">' + head + '</div></body></html>';
  return '<div class="wrap"><div class="lbl">' + c.tag + '</div>'
    + '<iframe id="f' + i + '" width="' + c.vw + '" height="200" srcdoc="'
    + srcdoc.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    + '"></iframe></div>';
}).join('\n');

fs.writeFileSync(path.join(__dirname, 'step-toggle-check.html'),
  '<!doctype html><html><head><meta charset="utf-8"><title>Steps-on-map toggle layout</title>'
  + '<style>body{margin:0;padding:6px;background:#111827;color:#e5e7eb;font:12px sans-serif}'
  + 'iframe{border:1px dashed #374151;display:block;background:#0b0f19}'
  + '.lbl{color:#9ca3af;margin:6px 0 2px}</style></head><body>' + frames + '</body></html>');
console.log('wrote .freebuff/step-toggle-check.html');

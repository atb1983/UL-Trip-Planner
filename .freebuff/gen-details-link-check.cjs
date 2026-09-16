/* Scratch: renders the SHIPPING Route Details link markup + the shipping
   .mp-details-link* CSS in a real layout engine, at the sidebar widths the
   panel actually has (210-300px) and with a deliberately long headline, so the
   two-line row can be measured (height, overflow, whether the arrow survives).
   Disposable (.freebuff/ is local scratch). */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const css = [read('src/styles/styles/_tokens.css'), read('src/styles/styles/_preamble.css'),
  read('src/panels/MapPanel.css')].join('\n');

const link = (meta) => '<button type="button" class="mp-details-link" id="mp-route-details-link">'
  + '<span class="mp-details-link-ico" aria-hidden="true">📋</span>'
  + '<span class="mp-details-link-body">'
  + '<span class="mp-details-link-label" data-i18n="panel.map.routeDetails">Route Details</span>'
  + '<span class="mp-details-link-meta">' + meta + '</span>'
  + '</span>'
  + '<span class="mp-details-link-arrow" aria-hidden="true">→</span>'
  + '</button>';

const cases = [
  { w: 210, meta: '8.2 km · ~2h 15m · 34 steps' },
  { w: 240, meta: '8.2 km · ~2h 15m · 34 steps' },
  { w: 300, meta: '8.2 km · ~2h 15m · 34 steps' },
  { w: 210, meta: '128.4 km · ~32h 45m · 412 steps' },
  { w: 300, meta: '128.4 km · ~32h 45m · 412 steps' },
  { w: 210, meta: '1.5 km · ~10m · 1 paso' },
  { w: 210, meta: '3 pasos' }
];

const html = `<!doctype html><html><head><meta charset="utf-8">
<title>Route Details link — check</title>
<style>${css}
  html, body { background:#0b0f19; color:var(--text-primary,#f8fafc);
    font-family:'Inter',-apple-system,BlinkMacSystemFont,sans-serif; margin:0; padding:16px; }
  .col { background:#111a2b; border:1px solid rgba(255,255,255,0.12); border-radius:10px;
         padding:8px; margin-bottom:14px; }
  .col h2 { font-size:11px; color:#94a3b8; margin:0 0 6px; font-weight:700; }
</style></head><body>
<div id="host"></div>
<div id="probe"></div>
<script>
  var cases = ${JSON.stringify(cases)};
  var host = document.getElementById('host');
  cases.forEach(function (c, i) {
    var col = document.createElement('div');
    col.className = 'col';
    col.id = 'col' + i;
    col.style.width = c.w + 'px';
    col.innerHTML = '<h2>' + c.w + 'px — ' + c.meta + '</h2>' + ${JSON.stringify(link(''))}.replace('></span>', '>' + c.meta + '</span>');
    host.appendChild(col);
  });
  var out = cases.map(function (c, i) {
    var col = document.getElementById('col' + i);
    var link = col.querySelector('.mp-details-link');
    var label = col.querySelector('.mp-details-link-label');
    var meta = col.querySelector('.mp-details-link-meta');
    var arrow = col.querySelector('.mp-details-link-arrow');
    var lr = link.getBoundingClientRect();
    var mr = meta.getBoundingClientRect();
    var ar = arrow.getBoundingClientRect();
    return {
      col: c.w,
      meta: c.meta,
      linkH: Math.round(lr.height),
      linkW: Math.round(lr.width),
      labelLines: Math.round(col.querySelector('.mp-details-link-label').getBoundingClientRect().height / 12),
      metaClipped: meta.scrollWidth > meta.clientWidth + 1,
      metaScrollW: meta.scrollWidth,
      metaBoxW: Math.round(mr.width),
      arrowInside: ar.right <= lr.right + 0.5,
      arrowRight: Math.round(lr.right - ar.right),
      linkOverflowX: link.scrollWidth > link.clientWidth + 1,
      colOverflowX: col.scrollWidth > col.clientWidth + 1
    };
  });
  window.__detailsProbe = out;
  document.getElementById('probe').textContent = JSON.stringify(out, null, 1);
</script>
</body></html>`;

fs.writeFileSync(path.join(__dirname, 'details-link-check.html'), html);
console.log('wrote .freebuff/details-link-check.html (' + html.length + ' bytes)');

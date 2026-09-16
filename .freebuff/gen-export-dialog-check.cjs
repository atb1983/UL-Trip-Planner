/* Scratch: renders the REAL export dialog (window.RouteExporter.start) with the
   shipping SavedRoutesPanel.css + tokens, so the new "In this export" rows can
   be measured in a real layout engine. Disposable (.freebuff/ is local scratch). */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const helpers = read('js/route-ui-helpers.mjs').replace(/^export /gm, '');
const exporter = read('js/route-exporter.mjs');
const css = [read('src/styles/styles/_tokens.css'), read('src/styles/styles/_preamble.css'),
  read('src/styles/styles/_buttons.css'), read('src/panels/SavedRoutesPanel.css')].join('\n');

const sample = {
  name: 'Green Valley Loop', activity: 'hiking', transportMode: 'walk',
  distance: 12.4, duration: 15600, ascent: 520, descent: 480,
  waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    { lat: 40.05, lon: -3.06, name: 'Camp Spring', type: 'waypt' },
    { lat: 40.2, lon: -3.2, name: 'Valley End', type: 'dest' }
  ]
};
const coords = [[-3.0, 40.0, 300], [-3.05, 40.05, 520], [-3.1, 40.12, 380], [-3.2, 40.2, 410]];
const steps = [];
for (let i = 0; i < 42; i++) steps.push({ instruction: 'Step ' + (i + 1) + ' along the ridge', distance: 400, type: 6 });

const html = `<!doctype html><html><head><meta charset="utf-8">
<title>Export dialog — check</title>
<style>${css}
  html, body { background:#0b0f19; color:var(--text-primary,#f8fafc);
    font-family:'Inter',-apple-system,BlinkMacSystemFont,sans-serif; margin:0; padding:16px; }
  #probe { font-size:12px; color:#94a3b8; white-space:pre-wrap; margin-top:12px; }
</style></head><body>
<div id="host"></div>
<div id="probe"></div>
<script>${helpers}</script>
<script>${exporter}</script>
<script>
  var route = ${JSON.stringify(sample)};
  route.routeFeature = {
    geometry: { coordinates: ${JSON.stringify(coords)} },
    properties: { segments: [{ steps: ${JSON.stringify(steps)} }] }
  };
  var flow = window.RouteExporter.start(route, { container: document.getElementById('host') });
  var overlay = document.querySelector('.sr-export-overlay');
  var card = document.querySelector('.sr-export-card');
  var rows = Array.prototype.map.call(document.querySelectorAll('.sr-export-include'), function (r) {
    var val = r.querySelector('.sr-export-include-val');
    r.setAttribute('data-probe', '1');
    return {
      kind: r.getAttribute('data-include'),
      cls: r.className,
      label: r.querySelector('.sr-export-include-lbl').textContent,
      value: val.textContent,
      valueOverflow: val.scrollWidth > val.clientWidth + 1,
      h: Math.round(r.getBoundingClientRect().height),
      y: Math.round(r.getBoundingClientRect().top)
    };
  });
  var note = document.querySelector('.sr-export-include-note');
  var cardRect = card.getBoundingClientRect();
  window.__dialogProbe = {
    rows: rows,
    card: { w: Math.round(cardRect.width), h: Math.round(cardRect.height), scrollable: card.scrollHeight > card.clientHeight + 1 },
    cardOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    noteLines: Math.round(note.getBoundingClientRect().height / parseFloat(getComputedStyle(note).lineHeight || '14')),
    note: note.textContent,
    rowGap: rows.length > 1 ? rows[1].y - rows[0].y : 0
  };
  document.getElementById('probe').textContent = JSON.stringify(window.__dialogProbe, null, 1);
</script>
</body></html>`;

fs.writeFileSync(path.join(__dirname, 'export-dialog-check.html'), html);
console.log('wrote .freebuff/export-dialog-check.html (' + html.length + ' bytes)');

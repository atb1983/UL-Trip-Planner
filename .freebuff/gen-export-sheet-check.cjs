/* Scratch: paints the REAL image-export sheet (js/route-exporter.mjs +
   js/route-ui-helpers.mjs, both inlined unchanged) with a synthetic basemap, so
   the picture the JPG format now writes can be eyeballed and measured.
   Disposable (.freebuff/ is local scratch). */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const helpers = read('js/route-ui-helpers.mjs').replace(/^export /gm, '');
const exporter = read('js/route-exporter.mjs');

const route = {
  name: 'Green Valley Loop',
  activity: 'hiking',
  transportMode: 'walk',
  distance: 12.4,
  duration: 15600,
  ascent: 520,
  descent: 480,
  waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    { lat: 40.05, lon: -3.06, name: 'Camp Spring', type: 'waypt', pointType: 'water' },
    { lat: 40.1, lon: -3.12, name: 'Ridge Saddle', type: 'waypt', pointType: 'camp' },
    { lat: 40.2, lon: -3.2, name: 'Valley End', type: 'dest' }
  ]
};

const steps = [];
for (let i = 0; i < 14; i++) {
  steps.push({
    instruction: i === 0
      ? 'Head north along the forestry track, following the river upstream past the old mill'
      : (i === 13 ? 'Arrive at your destination' : 'Turn right onto the singletrack and climb steadily ' + i),
    distance: i === 0 ? 1200 : 640,
    type: i === 13 ? 10 : 6
  });
}
const coords = [];
for (let i = 0; i <= 120; i++) {
  const t = i / 120;
  coords.push([-3.0 - 0.2 * t, 40.0 + 0.2 * t, 300 + 220 * Math.abs(Math.sin(t * Math.PI * 1.5))]);
}

const html = `<!doctype html><html><head><meta charset="utf-8">
<title>Export image sheet — check</title>
<style>
  * { box-sizing: border-box; }
  body { margin:0; padding:24px; background:#0b0f19; color:#f8fafc;
         font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; }
  h1 { font-size:15px; font-weight:800; margin:0 0 4px; }
  p.note { font-size:12px; color:#94a3b8; margin:0 0 16px; }
  #host { background:#0f1624; border:1px solid rgba(255,255,255,0.12); border-radius:12px; padding:12px; }
  canvas { width:100%; height:auto; display:block; border-radius:8px; }
  #probe { font-size:12px; color:#94a3b8; margin-top:12px; white-space:pre-wrap; }
</style></head><body>
<h1>Export image sheet (JPG format content)</h1>
<p class="note">Painted by the real painter with a synthetic basemap. The map band is replaced by a stand-in because tiles cannot load here.</p>
<div id="host"><canvas id="sheet"></canvas></div>
<div id="probe"></div>
<script>${helpers}</script>
<script>${exporter}</script>
<script>
  var route = ${JSON.stringify(route)};
  route.routeFeature = {
    geometry: { coordinates: ${JSON.stringify(coords)} },
    properties: { segments: [{ steps: ${JSON.stringify(steps)} }] }
  };

  // Stand-in basemap: a real decoded image so drawImage runs for real.
  var mapCanvas = document.createElement('canvas');
  mapCanvas.width = 1024; mapCanvas.height = 768;
  var mctx = mapCanvas.getContext('2d');
  var grad = mctx.createLinearGradient(0, 0, 1024, 768);
  grad.addColorStop(0, '#dbe7d3'); grad.addColorStop(1, '#cbd9c1');
  mctx.fillStyle = grad; mctx.fillRect(0, 0, 1024, 768);
  mctx.strokeStyle = 'rgba(120,140,110,0.5)'; mctx.lineWidth = 2;
  for (var g = 0; g < 12; g++) {
    mctx.beginPath(); mctx.moveTo(g * 90, 0); mctx.lineTo(g * 90 + 200, 768); mctx.stroke();
    mctx.beginPath(); mctx.moveTo(0, g * 70); mctx.lineTo(1024, g * 70 + 120); mctx.stroke();
  }
  mctx.strokeStyle = '#06b6d4'; mctx.lineWidth = 6; mctx.beginPath();
  for (var i = 0; i < ${coords.length}; i++) {
    var c = ${JSON.stringify(coords)}[i];
    var x = ((c[0] + 3.2) / 0.2) * 1024, y = 768 - ((c[1] - 40.0) / 0.2) * 768;
    if (i === 0) mctx.moveTo(x, y); else mctx.lineTo(x, y);
  }
  mctx.stroke();

  var mapImage = new Image();
  mapImage.onload = function () {
    var plan = window.RouteExporter.buildImageSheet(route, { now: new Date(2026, 8, 15) });
    var canvas = document.getElementById('sheet');
    var ok = window.RouteExporter._paintImageSheet(plan, mapImage, canvas);
    var cssW = canvas.getBoundingClientRect().width;
    document.getElementById('probe').textContent =
      'painted: ' + ok
      + ' | canvas: ' + canvas.width + 'x' + canvas.height
      + ' | displayed at ' + Math.round(cssW) + 'px (aspect ' + (canvas.height / canvas.width).toFixed(2) + ')'
      + ' | steps: ' + plan.directions.length + ' (+' + plan.truncated + ' hidden)'
      + ' | profile points: ' + (plan.profile ? plan.profile.points.length : 0)
      + ' | stats: ' + plan.stats.map(function (s) { return s.label + '=' + s.value; }).join(', ');
    window.__sheetProbe = { ok: ok, w: canvas.width, h: canvas.height, plan: plan };
  };
  mapImage.src = mapCanvas.toDataURL('image/png');
</script>
</body></html>`;

fs.writeFileSync(path.join(__dirname, 'export-sheet-check.html'), html);
console.log('wrote .freebuff/export-sheet-check.html (' + html.length + ' bytes)');

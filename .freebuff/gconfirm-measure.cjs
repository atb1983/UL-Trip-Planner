// Build a standalone preview of the gconfirm dialog from the REAL css block in
// ModalsController.html + the reported markup, so the sizing can be measured in
// a browser instead of reasoned about.
const fs = require('fs');
const ROOT = '/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner';
const src = fs.readFileSync(ROOT + '/src/controllers/ModalsController.html', 'utf8');

// Evaluate the real GCONFIRM_CSS array literal rather than re-deriving it with
// string surgery, so the preview carries the EXACT css the dialog ships.
const a = src.indexOf('const GCONFIRM_CSS = [');
if (a < 0) throw new Error('GCONFIRM_CSS not found');
const b = src.indexOf('].join("\\n");', a);
if (b < 0) throw new Error('GCONFIRM_CSS end not found');
const literal = src.slice(a + 'const GCONFIRM_CSS = '.length, b + 1);
const css = new Function('return ' + literal + ';')().join('\n');

// The markup exactly as reported, plus a 10-item variant to prove the list
// scrolls instead of pushing the actions off-screen.
const body = (n) => {
  const hazards = [
    ['🌧️', 'high', 'HIGH', 'High rain probability 100%', 'Waterproof layers essential. Expect wet conditions and reduced visibility.'],
    ['🕷️', 'med', 'MED', 'Tick season is active', 'Perform regular body checks. Treat clothing with Permethrin if passing through brush or tall grass.'],
    ['🌊', 'med', 'MED', 'Flash flood risk', 'Avoid camping in dry riverbeds or ravines. Storms upstream can cause sudden water surges.'],
  ];
  let items = '<div class="gconfirm-item">🎒  <span class="gconfirm-item-title">Gear pack not confirmed</span><span class="gconfirm-item-sub">No gear packed yet</span></div>';
  for (let k = 0; k < n; k++) {
    const h = hazards[k % hazards.length];
    items += '<div class="gconfirm-item">' + h[0] + ' <span class="gconfirm-item-sev ' + h[1] + '">' + h[2]
      + '</span> <span class="gconfirm-item-title">' + h[3] + (k >= hazards.length ? ' (day ' + (Math.floor(k / 3) + 2) + ')' : '')
      + '</span><span class="gconfirm-item-sub">' + h[4] + '</span></div>';
  }
  return '<div class="gconfirm-icon" aria-hidden="true">⚠️</div>'
    + '<h3 class="gconfirm-title" id="gconfirm-title">Review serious hazards</h3>'
    + '<p class="gconfirm-message" id="gconfirm-msg">These conditions may affect your route. Review and acknowledge them before continuing.<br><br><b>🎯 Trip Score 60/100 — Some caution needed</b><br><br>Mostly ready — but the serious hazards above need your attention before you start.</p>'
    + '<div class="gconfirm-items">' + items + '</div>'
    + '<div class="gconfirm-actions"><button type="button" class="gconfirm-cancel" id="gconfirm-cancel-btn">Cancel</button><button type="button" class="gconfirm-confirm" id="gconfirm-confirm-btn">Acknowledge &amp; Review Gear</button></div>';
};

const page = (n, rich) => '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + css
  + '\nbody{margin:0;background:#0b0f19;}</style></head><body>'
  + '<div class="gconfirm-overlay open"><div class="gconfirm-card' + (rich ? ' gconfirm-card--rich' : '')
  + '" style="--gconfirm-type:#ef4444;--gconfirm-glow:rgba(239,68,68,.15);--gconfirm-grad:linear-gradient(135deg,#ef4444 0%,#b91c1c 100%);--gconfirm-icon-bg:rgba(239,68,68,.15);--gconfirm-icon-border:rgba(239,68,68,.4);--gconfirm-icon-color:#ff7675;--gconfirm-shadow:rgba(239,68,68,.4);border-color:rgba(239,68,68,.45);">'
  + body(n) + '</div></div></body></html>';

fs.writeFileSync(ROOT + '/.freebuff/gc-rich-3.html', page(3, true));
fs.writeFileSync(ROOT + '/.freebuff/gc-rich-12.html', page(12, true));
fs.writeFileSync(ROOT + '/.freebuff/gc-compact-3.html', page(3, false));
fs.writeFileSync(ROOT + '/.freebuff/gc-compact-0.html', page(0, false));
console.log('previews written, css bytes', css.length);

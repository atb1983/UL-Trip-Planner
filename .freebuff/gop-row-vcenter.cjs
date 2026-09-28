#!/usr/bin/env node
/* Does EVERY cell in a `.gop-rule-row` centre on the row's own centre line?
 *
 * User: "make sure all the items in a row are vertically centered".
 *
 * Measured in real Chromium against the real panel stylesheet and the real row
 * markup (the row the user pasted: a 44px Anatomy trigger in the leading meta
 * cell, single-chip cells, empty ＋ cells, a reuse chip cell, and a `data-why`
 * cell). The tall variant repeats it with ONE cell carrying two chips, which
 * stretches the row to 68px — the case where top-aligned cells visibly break.
 *
 * Usage:  node .freebuff/gop-row-vcenter.cjs [path/to/GearOptimizerPanel.css]
 *         (default: the working-tree source — pass /tmp/gop-css-before.css to
 *          measure the previous behaviour)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const cssPath = process.argv.slice(2).filter((a) => !a.startsWith('--'))[0]
  || path.join(ROOT, 'src', 'panels', 'GearOptimizerPanel.css');
const css = fs.readFileSync(cssPath, 'utf8');

const CHIP = (layer, id, name, wt, ico, extra) =>
  `<span class="gop-chip${extra ? ' ' + extra : ''}" data-chip-id="${id}" data-chip-layer="${layer}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" title="${name} · click for item options">` +
  `<span class="chip-temp-bar" style="background:linear-gradient(90deg,#5eead4,#fcd34d,#fb923c);"></span>` +
  `<span class="gop-c-ico">${ico}</span><span class="gop-c-main"><span class="gop-c-name">${name}</span><span class="gop-c-wt">${wt}</span></span></span>`;

const cell = (layer, inner, opts) => {
  const o = opts || {};
  return `<td><div class="gop-cell${o.empty ? ' gop-cell-empty' : ''}" data-heat="${o.heat == null ? 1 : o.heat}"${o.attrs ? ' ' + o.attrs : ''}>` +
    `${o.why ? `<button type="button" class="cell-why-icon" data-gop-why="weather" aria-label="Extra layer">` +
      `<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.3"></circle></svg></button>` : ''}` +
    `${o.empty ? '' : '<span class="cell-req-indicator req-filled" title="Required layer (Equipped)">✓</span>'}` +
    (o.empty
      ? `<button type="button" class="gop-cell-add" data-m-add="1" title="Create a new gear item for this layer" aria-label="Create a new gear item for this layer">` +
        `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path></svg></button>`
      : `<div class="gop-cell-chips">${inner}</div>`) +
    `</div></td>`;
};

const ROW_META =
  `<td><div class="gop-row-meta"><div class="gop-cell-combo">` +
  `<span class="gop-row-state gop-row-state--covered" title="covered — 6/6 layers (1 by reuse)">✓</span>` +
  `<span class="gop-combo-temp">🔥 &gt;18°C</span></div>` +
  `<button type="button" class="btn-row-preview" data-open-anatomy-temp="gt18" data-open-anatomy-act="running" title="Preview Layering Anatomy">` +
  `<span aria-hidden="true">🥼</span></button></div></td>`;

// A cell taller than every other cell in the row is the case that decides
// whether the row centres: a chip whose label wraps to two lines (narrow
// column) or a cell carrying two lines of content. Modelled by growing one
// cell's box — the geometry is what matters, not which rule grows it.
function rowModel(mode) {
  const tallCell = mode === 'tall' ? ' style="min-height:68px"' : '';
  return (
    ROW_META +
    cell('acc', CHIP('acc', 27, 'Sun Hat / Cap', '45 g', '🧢'))
    + cell('gloves', '', { empty: true, heat: 0 })
    + cell('active', CHIP('active', 3, 'Sun Hoody', '180 g', '☀️'), { attrs: tallCell })
    + cell('static', '', { empty: true, heat: 0 })
    + cell('shell', CHIP('shell', 17, 'Softshell', '210 g', '👕', 'gop-chip-reuse'), { why: true })
    + cell('bottom', CHIP('bottom', 8, 'Trail Pants / Shorts', '220 g', '👖'))
    + cell('socks', CHIP('socks', 15, 'Ankle Liner Socks', '30 g', '🧦'))
    + cell('shoes', CHIP('shoes', 12, 'Trail Sandals', '420 g', '👕'))
  );
}

const html = (mode, bodyHtml) => `<!doctype html><html><head><meta charset="utf-8"><style>
:root { --text-primary:#e6edf3; --text-secondary:#9aa7b8; --text-tertiary:#64748b; --accent:#22d3ee;
        --success:#10b981; --gop-bg-card:#141b26; --gop-bg-surface:#141b26; --gop-row-border:rgba(255,255,255,.08);
        --gop-row-hover:rgba(255,255,255,.04); --gop-group-border:rgba(255,255,255,.08); --gop-border:rgba(255,255,255,.12);
        --gop-border-strong:rgba(255,255,255,.18); --gop-chip-bg:rgba(255,255,255,.05); --gop-chip-border:rgba(255,255,255,.12); }
body { background:#0b111a; margin:0; padding:40px; font-family:Inter,system-ui,sans-serif; }
table { border-collapse: collapse; }
</style><style id="go-css">${css}</style></head><body>
${bodyHtml || '<div class="gop-root"><table class="gop-matrix"><tbody><tr class="gop-rule-row" style="--tg-c:#fb923c">'
  + rowModel(mode) + '</tr></tbody></table></div>'}</body></html>`;

// The readiness card's own markup, mirroring what the panel builds — used to
// eyeball the "what this style leaves out" line (and its layout) as the user
// sees it, not only as a test asserts it.
const HIDE_CARD = `
<div class="gop-root"><div class="sim-hud-card sim-hud-env">
  <div class="sim-hud-head">
    <span class="sim-hud-title">🛡️ Gear readiness</span>
    <button type="button" class="sim-hud-score"><span class="metric-gauge-text" style="color:#34d399;">96%</span>
      <span class="sim-env-meta-item"><span class="sem-ico">🛡️</span><span class="sem-val" style="color:#34d399;">Dialed</span></span></button>
  </div>
  <div class="sim-readiness-summary">
    <span class="sim-readiness-summary-text">All required layers covered</span>
    <span class="sim-readiness-summary-hint">Change the scenario above to explore other conditions.</span>
    <div class="sim-readiness-why">
      <span class="sim-readiness-why-lead">Extra for this scenario:</span>
      <span class="sim-why-pill"><span class="sim-why-ico" aria-hidden="true">🌧️</span>Rain</span>
      <button type="button" class="sim-readiness-why-btn" aria-label="Why are these extra layers here?">
        <svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.3"></circle><path d="M7 6.3v3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"></path><circle cx="7" cy="4.3" r="0.8" fill="currentColor"></circle></svg>
      </button>
    </div>
    <div class="sim-readiness-hide">
      <span class="sim-readiness-hide-lead">Not planned for a Day Fastpack:</span>
      <span class="sim-hide-pill"><span class="sim-hide-ico" aria-hidden="true">🛌</span>Sleep</span>
      <span class="sim-hide-pill"><span class="sim-hide-ico" aria-hidden="true">⛺</span>Shelter</span>
      <span class="sim-hide-pill"><span class="sim-hide-ico" aria-hidden="true">🍳</span>Cook &amp; Hydration: Stove, Winter Fuel</span>
      <span class="sim-readiness-hide-why">No sleep/shelter or kitchen — water kit included</span>
    </div>
  </div>
</div></div>`;

if (process.argv.includes('--emit-hide')) {
  fs.writeFileSync(path.join(__dirname, 'gop-hide-line-demo.html'), html('flat', HIDE_CARD));
  console.log('wrote .freebuff/gop-hide-line-demo.html');
  process.exit(0);
}

if (process.argv.includes('--emit')) {
  // A viewable artefact: the real stylesheet + three real rows, so the fix can
  // be SEEN as well as measured. Writes beside this script (local state).
  const body = ['flat', 'tall', 'flat']
    .map((mode, i) => `<tr class="gop-rule-row" style="--tg-c:${['#fb923c', '#67e8f9', '#c4b5fd'][i]}">${rowModel(mode)}</tr>`)
    .join('\n');
  const out = html('flat', '<div class="gop-root"><table class="gop-matrix"><tbody>' + body + '</tbody></table></div>');
  fs.writeFileSync(path.join(__dirname, 'gop-row-demo.html'), out);
  console.log('wrote .freebuff/gop-row-demo.html (' + cssPath + ')');
  process.exit(0);
}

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

(async () => {
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1600, height: 700 } });
  const label = path.basename(cssPath);
  let worst = 0;

  for (const [mode, desc] of [['flat', 'every cell one chip (the row as pasted)'],
    ['tall', 'one cell grown to 68px — a chip whose label wraps']]) {
    await page.setContent(html(mode), { waitUntil: 'load' });
    const rows = await page.evaluate(() => {
      const tr = document.querySelector('tr.gop-rule-row');
      const r = tr.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      const out = [];
      for (const td of tr.querySelectorAll('td')) {
        const box = td.querySelector('.gop-chip, .gop-cell-add, .gop-row-meta');
        if (!box) { out.push({ what: '?', h: 0, off: null }); continue; }
        const b = box.getBoundingClientRect();
        out.push({
          what: (box.className.split(' ')[0] || 'cell') + (box.querySelector('.gop-c-name') ? ':' + box.querySelector('.gop-c-name').textContent.slice(0, 12) : ''),
          h: Math.round(b.height * 100) / 100,
          off: Math.round((b.top + b.height / 2 - mid) * 100) / 100,
        });
      }
      return { rowH: Math.round(r.height * 100) / 100, out };
    });
    const offs = rows.out.map((o) => o.off).filter((v) => v !== null);
    const spread = Math.max(...offs) - Math.min(...offs);
    worst = Math.max(worst, Math.abs(spread));
    console.log(`\n${label}  ·  ${desc}  ·  row ${rows.rowH}px`);
    for (const o of rows.out) {
      console.log(`   ${String(o.off).padStart(7)} px off centre   ${String(o.h).padStart(6)}px   ${o.what}`);
    }
    console.log(`   spread between cells: ${spread.toFixed(2)}px  ${spread < 1 ? '✅ centred' : '❌ mis-aligned'}`);
  }

  await browser.close();
  console.log(`\nworst spread: ${worst.toFixed(2)}px`);
  process.exit(worst < 1 ? 0 : 1);
})();

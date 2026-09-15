#!/usr/bin/env node
/**
 * .freebuff/sr-detail-check.cjs — scratch geometry harness for the Saved Routes
 * detail panel. Renders the REAL markup (transcribed from
 * src/panels/SavedRoutesPanel.mjs::_buildDetail) with the REAL stylesheet
 * (src/panels/SavedRoutesPanel.css, read at run time) inside a container of a
 * given width, then measures the stats row, the estimates note and the
 * elevation header. Screenshots each width to .freebuff/sr-<w>.png.
 *
 *   node .freebuff/sr-detail-check.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const CSS = fs.readFileSync(path.join(ROOT, 'src/panels/SavedRoutesPanel.css'), 'utf8');

const STAT = (ico, label, val, cls, est) =>
  '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">' + ico + '</span> ' +
  '<span class="sr-stat-label-text">' + label + '</span>' +
  (est ? '<span class="sr-stat-est">(est.)</span>' : '') +
  '</div><div class="sr-stat-val ' + cls + '">' + val + '</div></div>';

const NOTE_WHY = 'This route has no calculated route: the distance is straight-line between the points, and duration and elevation are estimates.';

const MARKUP = `
<div class="sr-detail">
  <div class="sr-detail-header">
    <button type="button" class="sr-detail-toggle" id="sr-detail-toggle" aria-label="Toggle route details" aria-expanded="true" aria-controls="sr-detail-body"><span class="sr-detail-toggle-chevron" aria-hidden="true">▾</span></button>
  </div>
  <div class="sr-detail-body" id="sr-detail-body">
    <div class="sr-detail-header">
      <div class="sr-detail-title" id="sr-detail-title">
        <span aria-hidden="true">⛰️</span> <span class="sr-title-text" id="sr-title-text">Camino del Cid</span>
        <button type="button" class="sr-title-rename" id="sr-title-rename" aria-label="Rename route" title="Rename route">✏️</button>
        <span class="route-id">#sr1789</span>
      </div>
      <div class="sr-detail-actions">
        <button type="button" class="ul-cta ul-cta--ghost" id="sr-cache-btn"><span data-cache-label>⬇️ Download map</span><span class="sr-cache-progress" data-cache-progress aria-hidden="true" hidden></span><span data-cache-hint hidden></span></button>
        <button type="button" class="ul-cta ul-cta--primary" id="sr-edit-btn">✏️ Edit Route</button>
        <button type="button" class="ul-cta ul-cta--success" id="sr-plan-btn">🧭 Plan Trip</button>
        <button type="button" class="sr-overflow-trigger sr-overflow-trigger--detail" aria-label="Route actions" aria-haspopup="true" aria-expanded="false">⋯</button>
      </div>
    </div>
    <div class="sr-stats is-estimated">
      ${STAT('📏', 'Distance', '25,0 km', 'accent')}
      ${STAT('⏱️', 'Duration', '7h 22m', '', true)}
      ${STAT('⛰️', 'Ascent', '+656m', 'green')}
      ${STAT('⛷️', 'Descent', '597m', 'pink')}
      <span class="sr-stats-warn" role="img" title="${NOTE_WHY}" aria-label="${NOTE_WHY}">⚠️</span>
    </div>
    <div class="sr-detail-group">
      <div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">🎯</span> Activity</span><span class="sr-badge hiking">Hiking</span></div>
      <div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">🚶</span> Transport</span><span>Walking</span></div>
      <div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">📅</span> Created</span><span>15 Sep 2026</span></div>
      <div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">📍</span> Waypoints</span><span>2 stops</span></div>
      <div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">⚡</span> Difficulty</span><span class="sr-intensity">●●○○</span></div>
    </div>
    <div class="sr-elev-wrap collapsed">
      <button type="button" class="sr-elev-wrap-header" aria-expanded="false" aria-controls="sr-elev-chart-sr1789237794268" aria-label="Toggle elevation profile">
        <span class="sr-elev-title">📈 Elevation Profile</span>
        <span class="sr-elev-minmax"><span>Min 597m</span><span>Max 656m</span><span class="gain">+3m gain</span></span>
        <span class="sr-elev-chev" aria-hidden="true">▸</span>
      </button>
      <div class="sr-elev-chart" id="sr-elev-chart-sr1789237794268">
        <svg viewBox="0 0 300 90" style="width:100%;height:100%;overflow:visible;"><path d="M10,60 L150,30 L290,55" fill="none" stroke="var(--accent, #06b6d4)" stroke-width="2"/></svg>
      </div>
    </div>
  </div>
</div>`;

/* Tokens the panel relies on + the canonical .ul-cta shell (the real CTA rules
   live in the app's _buttons.css, which this scratch page does not load). */
const TOKENS = `
  :root{--bg:#0b0f19;--text-primary:#f8fafc;--text-secondary:#94a3b8;--text-tertiary:#64748b;
    --accent:#06b6d4;--accent-blue:#3b82f6;--accent-purple:#a78bfa;--success:#10b981;
    --warning:#f59e0b;--critical:#ef4444;--rose:#f472b6;--border-mockup:rgba(255,255,255,0.08);
    --radius-sm:8px}
  html,body{margin:0;padding:0;background:#020617;color:#f8fafc;font-family:Inter,system-ui,sans-serif}
  #wrap{background:var(--bg);min-height:1100px}
  .ul-cta{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#f8fafc;font:800 10px/1 Inter,sans-serif;text-transform:uppercase;letter-spacing:.4px;cursor:pointer}
  .ul-cta--primary{background:rgba(6,182,212,.16);border-color:rgba(6,182,212,.4);color:#06b6d4}
  .ul-cta--success{background:rgba(16,185,129,.16);border-color:rgba(16,185,129,.4);color:#10b981}
  .ul-cta--ghost{background:transparent}
  .sr-badge.hiking{background:rgba(16,185,129,.12);color:#10b981;border:1px solid rgba(16,185,129,.25);font-size:8px;padding:2px 7px;border-radius:4px;font-weight:800}
  .sr-intensity{color:#f59e0b;letter-spacing:2px}
`;

function block(w) {
  return '<div class="col"><div class="cap">rail ' + w + 'px</div><div id="wrap" style="width:' + w + 'px">' + MARKUP + '</div></div>';
}

const HEAD = `<!doctype html><html><head><meta charset="utf-8">
<style>${TOKENS}</style>
<style>${CSS}</style>
<style>body{display:flex;gap:24px;padding:16px;align-items:flex-start} .cap{font:700 11px Inter,sans-serif;color:#64748b;margin-bottom:6px;text-transform:uppercase;letter-spacing:.6px}
/* The scratch page shows the detail UNCLIPPED: .sr-detail's 380px scroll box is a shell concern and hides what we are measuring. */
.sr-detail{max-height:none!important;overflow:visible!important}</style>
</head>`;

function pageHtml(widths) {
  return HEAD + '<body>' + widths.map(block).join('') + '</body></html>';
}

function pageHtmlSingle(w) {
  return HEAD + '<body>' + block(w) + '</body></html>';
}

(async () => {
  const widths = [300, 380, 700];
  fs.writeFileSync(path.join(__dirname, 'sr-detail-check.html'), pageHtml(widths));
  console.log('wrote .freebuff/sr-detail-check.html');
  let browser;
  for (const a of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try { browser = await chromium.launch(Object.assign({ headless: true }, a)); break; } catch (_) {}
  }
  if (!browser) { console.error('no browser'); process.exit(1); }
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
  const findings = [];
  for (const w of widths) {
    await page.setContent(pageHtmlSingle(w), { waitUntil: 'load' });
    const m = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
      const wrap = q('#wrap');
      const body = q('.sr-detail-body');
      const stats = q('.sr-stats');
      const statCells = [...document.querySelectorAll('.sr-stat')];
      const note = q('.sr-stats-warn');
      const elevWrap = q('.sr-elev-wrap');
      const elevBtn = q('.sr-elev-wrap-header');
      const title = q('.sr-elev-title');
      const minmax = q('.sr-elev-minmax');
      const chev = q('.sr-elev-chev');
      const chart = q('.sr-elev-chart');
      const cs = elevBtn ? getComputedStyle(elevBtn) : null;
      return {
        wrap: box(wrap), body: box(body), bodyPad: getComputedStyle(body).padding,
        stats: box(stats),
        statCells: statCells.map((c) => ({ w: +c.getBoundingClientRect().width.toFixed(1), val: c.querySelector('.sr-stat-val').textContent })),
        statCellsOverflow: statCells.map((c) => +(c.scrollWidth - c.clientWidth).toFixed(1)),
        note: box(note),
        elevWrap: box(elevWrap), elevBtn: box(elevBtn), chart: box(chart),
        elevBtnWidth: cs ? cs.width : null, elevBtnJustify: cs ? cs.justifyContent : null,
        elevBtnPad: cs ? cs.padding : null,
        elevBtnOverflow: elevBtn ? +(elevBtn.scrollWidth - elevBtn.clientWidth).toFixed(1) : null,
        elevContentSum: [box(title), box(minmax), box(chev)].filter(Boolean)
          .reduce((n, b) => n + b.w, 0),
        chevRight: chev ? +(elevBtn.getBoundingClientRect().right - chev.getBoundingClientRect().right).toFixed(1) : null,
        minmaxRight: minmax ? +(elevBtn.getBoundingClientRect().right - minmax.getBoundingClientRect().right).toFixed(1) : null,
        docOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        panelScrollH: q('.sr-panel') ? q('.sr-panel').scrollHeight : null,
      };
    });
    findings.push({ width: w, m });
    await page.screenshot({ path: path.join(__dirname, 'sr-' + w + '.png'), fullPage: true });
  }
  console.log(JSON.stringify(findings, null, 1));
  await browser.close();
})();

'use strict';
/**
 * .freebuff/gp-strat-row-line.cjs — is each strategy POPOVER ROW on ONE line?
 *
 * The user report: the three rows of `.gp-strat-pop` render their icon, their
 * text body and their switch on three separate lines, so each option reads as a
 * small stack instead of a row.
 *
 * The cause was a CASCADE, not markup: the base `.gp-strat-radio` rule declares
 * `flex-direction:column` and the later layout override that adds the icon/switch
 * declared `display:flex` WITHOUT ever resetting it. Both selectors have the same
 * specificity and the base comes first, so the override wins for `display` and
 * LOSES for `flex-direction` — the row stayed a column. A string assertion on the
 * CSS cannot see that, so this measures GEOMETRY in a real browser: the icon, the
 * body's two text lines and the switch must all share ONE line band.
 *
 * Run: node .freebuff/gp-strat-row-line.cjs
 */
const express = require('express');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5103;

function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  return (async () => {
    for (const a of tries) {
      try { return await chromium.launch(Object.assign({ headless: true }, a)); }
      catch (e) { last = e; }
    }
    throw last;
  })();
}

// The three icons this popover names, read from the REAL registry source
// (src/utils/UiKit.html). Read from source, not hand-copied, so the probe cannot
// drift from the shapes the widget actually ships.
const ICONS = (function () {
  const src = fs.readFileSync(path.join(ROOT, 'src/utils/UiKit.html'), 'utf8');
  const names = ['svgPencil', 'svgLayers', 'svgScale'];
  const out = {};
  names.forEach((n) => {
    const at = src.indexOf('    ' + n + ": '<svg");
    if (at < 0) throw new Error('icon not found in UiKit.html: ' + n);
    // The value is a JS string literal: '…' with no inner unescaped quote.
    const open = src.indexOf("'", at + 4 + n.length);
    const close = src.indexOf("',", open + 1);
    out[n] = src.slice(open + 1, close).replace(/\\'/g, "'");
  });
  return out;
})();

const PROBE_HTML = [
  '<!doctype html><html><head><meta charset="utf-8">',
  '<style>html,body{margin:0;background:#0b1220;color:#e2e8f0;font-family:Inter,system-ui,sans-serif;}',
  '#host{background:#0b1220;}</style></head><body>',
  '<div id="host"></div>',
  '</body></html>',
].join('');

// Open the popover and read each row's own geometry.
async function main() {
  const app = express();
  app.get('/probe.html', (req, res) => { res.type('html').send(PROBE_HTML); });
  app.use(express.static(path.join(ROOT, 'public')));
  const server = await new Promise((res) => { const s = app.listen(PORT, '127.0.0.1', () => res(s)); });

  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1200 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  let fails = 0;
  const check = (ok, label, detail) => {
    if (!ok) fails++;
    console.log((ok ? '  ✓ ' : '  ✗ ') + label + (detail ? '  ' + detail : ''));
  };
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/probe.html', { waitUntil: 'domcontentloaded' });

    const out = await page.evaluate(async (icons) => {
      const rect = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height }; };
      window.globalIsPluginEnabled = function () { return true; };
      window.PluginKeyAvailability = { computeStatus: function () { return { available: true, demo: false }; } };
      // UL_ICONS is published by a SHELL include (src/utils/UiKit.html), so a bare
      // widget mount has no registry and `_gpModalIcon` silently returns ''. Load
      // the REAL paths from the source, or this probe would measure a row with no
      // icons and call the layout correct.
      window.UL_ICONS = icons;
      try {
        window.localStorage.setItem('plugin_weather', 'true');
        window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Sun Hoody': true }));
      } catch (e) { /* ignore */ }
      await import('/js/widgets/GearPackWidget.mjs');
      if (typeof window.mountGearPackWidget !== 'function') return { error: 'no mountGearPackWidget' };

      const host = document.getElementById('host');
      host.style.cssText = 'width:420px;';
      const slot = document.createElement('div');
      host.appendChild(slot);
      window.mountGearPackWidget(slot, { showConfirm: true });

      const trigger = slot.querySelector('#gp-strat-trigger');
      const pop = slot.querySelector('#gp-strat-pop');
      if (!trigger || !pop) return { error: 'no chip/popover' };
      trigger.click();
      if (pop.hasAttribute('hidden')) pop.removeAttribute('hidden');

      const rows = Array.prototype.slice.call(pop.querySelectorAll('.gp-strat-radio')).map((row) => {
        const ico = row.querySelector('.gp-strat-radio-ico');
        const body = row.querySelector('.gp-strat-radio-body');
        const t = row.querySelector('.gp-strat-radio-t');
        const h = row.querySelector('.gp-strat-radio-h');
        const sw = row.querySelector('.gp-strat-radio-sw');
        return {
          strategy: row.getAttribute('data-gp-strategy'),
          row: rect(row),
          ico: ico ? rect(ico) : null,
          body: body ? rect(body) : null,
          t: t ? rect(t) : null,
          h: h ? rect(h) : null,
          sw: sw ? rect(sw) : null,
          // The reading that matters: how many DISTINCT vertical bands the row's
          // own flex children occupy. 1 = one line.
          //
          // Bands are decided by INTERVAL OVERLAP, not by centre proximity. A
          // top-aligned flex row deliberately gives a 15px switch and a 33px
          // body different centres on the SAME line, so a centre test reports a
          // correct one-line row as two lines — and it is exactly that mistake
          // that would have hidden this defect rather than found it.
          childBands: (function () {
            const kids = Array.prototype.slice.call(row.children)
              .filter((c) => c.getBoundingClientRect().height > 0)
              .map((c) => rect(c))
              .sort((a, b) => a.top - b.top);
            const bands = [];
            kids.forEach((r) => {
              const hit = bands.find((b) => r.top < b.bottom && b.top < r.bottom);
              if (hit) { hit.top = Math.min(hit.top, r.top); hit.bottom = Math.max(hit.bottom, r.bottom); }
              else bands.push({ top: r.top, bottom: r.bottom });
            });
            return bands.length;
          })(),
        };
      });
      return { rows: rows, popW: rect(pop).w };
    }, ICONS);

    if (out.error) { console.log('ERROR: ' + out.error); process.exitCode = 1; }
    else {
      console.log('popover width ' + Math.round(out.popW) + 'px\n');
      out.rows.forEach((r) => {
        console.log('[' + r.strategy + ']');
        console.log('  row  h=' + r.row.h.toFixed(1) + '  child bands=' + r.childBands
          + '  icon=' + (r.ico ? r.ico.h.toFixed(1) : '—')
          + '  body=' + (r.body ? r.body.h.toFixed(1) : '—')
          + '  title=' + (r.t ? r.t.h.toFixed(1) : '—')
          + '  hint=' + (r.h ? r.h.h.toFixed(1) : '—')
          + '  switch=' + (r.sw ? r.sw.h.toFixed(1) : 'none (base row)'));
        if (r.ico && r.sw) {
          console.log('  icon ' + r.ico.h.toFixed(1) + 'px @ x=' + r.ico.left.toFixed(0)
            + ' | switch @ x=' + r.sw.left.toFixed(0) + ' (right-aligned at ' + r.row.right.toFixed(0) + ')');
        }
      });
      console.log('');

      out.rows.forEach((r) => {
        check(r.childBands === 1, '[' + r.strategy + '] icon + body + switch share ONE line',
          'bands=' + r.childBands);
      });

      // The title and the hint are intentionally two lines INSIDE the body — the
      // body is the row's text column. What must not happen is the icon or the
      // switch taking a line of its own.
      out.rows.forEach((r) => {
        if (!r.ico || !r.body) return;
        const iconSharesTitle = Math.abs((r.ico.top + r.ico.bottom) / 2 - (r.t.top + r.t.bottom) / 2) <= 3;
        check(iconSharesTitle, '[' + r.strategy + '] the icon is on the title\'s line, not its own');
      });

      // Order left-to-right: icon, body, switch.
      out.rows.forEach((r) => {
        if (!r.ico || !r.sw) return;
        const ordered = r.ico.left < r.body.left && r.body.right <= r.sw.left + 1;
        check(ordered, '[' + r.strategy + '] icon → body → switch, left to right',
          'icon.x=' + r.ico.left.toFixed(0) + ' body.x=' + r.body.left.toFixed(0) + ' sw.x=' + r.sw.left.toFixed(0));
      });

      // The popover must not have grown taller than three rows + a header, which
      // is what stacking would have done (each row 3x its text height).
      const popH = out.rows.length ? out.rows[out.rows.length - 1].row.bottom - out.rows[0].row.top : 0;
      console.log('  rows stack height ' + popH.toFixed(1) + 'px');
      out.rows.forEach((r) => {
        check(r.row.h < 70, '[' + r.strategy + '] the row is not a tall stack',
          'h=' + r.row.h.toFixed(1) + 'px');
      });
    }
    console.log('\npage errors: ' + (errs.length ? errs.join(' | ') : 'none'));
    console.log(fails ? '\n✗ ' + fails + ' failed' : '\n✓ all ' + 'strategy row checks passed');
    if (fails) process.exitCode = 1;
  } catch (e) {
    console.error('PROBE ERROR', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

main();
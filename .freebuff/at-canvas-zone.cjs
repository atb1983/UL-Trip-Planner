'use strict';
/**
 * .freebuff/at-canvas-zone.cjs — does the Active Trip canvas clear the
 * auto-hide peek tab the way the dashboard's does?
 *
 * The peek tab is a 22px-wide hover strip pinned at left: 0 while the rail is
 * hidden, so anything the canvas paints in the first 22px is covered the moment
 * the sidebar slides in. The dashboard reserves 28px on .dashboard-canvas-zone;
 * the Active Trip had no wrapper and every canvas block started inside 22px.
 *
 * The e2e harness's rail sits behind the auth gate, but the AT template is
 * rendered by the real view code once a draft exists, so we mount the REAL
 * AT_CANVAS_TEMPLATE and measure its children's left insets.
 *
 * Run: node .freebuff/at-canvas-zone.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5018;
const PEEK_W = 22;

async function launchAny() {
  const fs = require('fs');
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

function serve() {
  const p = spawn(process.execPath, [path.join(ROOT, 'e2e', 'harness.mjs')], {
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('harness did not start')), 20000);
    p.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); setTimeout(() => res(p), 700); }
    });
    p.stderr.on('data', (d) => process.stderr.write(String(d)));
  });
}

(async () => {
  const srv = await serve();
  const browser = await launchAny();
  const page = await browser.newPage();
  let pass = 0; let fail = 0;
  const check = (label, ok, detail) => {
    if (ok) { pass++; console.log('  PASS  ' + label + (detail ? '  — ' + detail : '')); }
    else { fail++; console.log('  FAIL  ' + label + (detail ? '  — ' + detail : '')); }
  };
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 20000 });
    await page.waitForTimeout(900);

    // Mount the REAL AT canvas template into the real canvas.
    const mounted = await page.evaluate(() => {
      if (typeof window.AT_CANVAS_TEMPLATE !== 'string') return { error: 'AT_CANVAS_TEMPLATE not on window' };
      const canvas = document.getElementById('shell-canvas');
      canvas.innerHTML = window.AT_CANVAS_TEMPLATE;
      const zone = canvas.querySelector('.at-canvas-zone');
      if (!zone) return { error: 'at-canvas-zone wrapper missing from the mounted AT template' };
      return { ok: true, zoneChildren: zone.children.length };
    });
    check('the real AT template renders an .at-canvas-zone wrapper',
      mounted && mounted.ok, mounted && (mounted.error || (mounted.zoneChildren + ' children')));
    if (!mounted || !mounted.ok) throw new Error('cannot continue without the zone');

    // Measure each canvas block's left inset, per sidebar configuration.
    for (const [label, cls] of [
      ['auto-hide', 'sidebar-auto-hide'],
      ['fixed rail', ''],
      ['labels (fixed)', 'sidebar-labels'],
    ]) {
      await page.evaluate((c) => {
        const s = document.getElementById('shell');
        s.className = s.className.split(/\s+/).filter((x) => x
          && !/^sidebar-(labels|auto-hide|disabled)$/.test(x));
        // Keep the grid on + a real mode class: without .active-new-shell the
        // shell is not a grid and every rect measures 0, which makes the whole
        // probe meaningless. The AT mounts inside the deployed dashboard mode.
        s.classList.add('active-new-shell');
        if (!/^shell-mode-/.test(s.className)) s.classList.add('shell-mode-dashboard');
        if (c) c.split(/\s+/).forEach((x) => s.classList.add(x));
      }, cls);
      await page.waitForTimeout(150);

      const r = await page.evaluate(() => {
        const shell = document.getElementById('shell');
        const zone = document.querySelector('.at-canvas-zone');
        const zr = zone.getBoundingClientRect();
        // The deepest painted pixel of the first leaf in each block.
        const leaves = [...zone.querySelectorAll('.at-canvas-head, .at-hero, .canvas-filters-bar, #at-canvas-grid')]
          .map((el) => {
            const b = el.getBoundingClientRect();
            return { cls: (el.className || el.id).toString().split(/\s+/)[0], left: +b.left.toFixed(1) };
          });
        return {
          autoHide: shell.classList.contains('sidebar-auto-hide'),
          zoneLeft: +zr.left.toFixed(1),
          zoneWidth: +zr.width.toFixed(1),
          zonePadLeft: getComputedStyle(zone).paddingLeft,
          zoneDisplay: getComputedStyle(zone).display,
          canvasScrollLeft: document.getElementById('shell-canvas').scrollLeft,
          canvasWidth: +document.getElementById('shell-canvas').getBoundingClientRect().width.toFixed(1),
          canvasDisplay: getComputedStyle(document.getElementById('shell-canvas')).display,
          shellClass: shell.className,
          gridCols: getComputedStyle(shell).gridTemplateColumns,
          childCount: zone.children.length,
          firstChildRect: (() => {
            const b = zone.children[0].getBoundingClientRect();
            return { cls: zone.children[0].className, left: +b.left.toFixed(1), w: +b.width.toFixed(1) };
          })(),
          leaves,
        };
      });

      console.log('\n--- ' + label + ' ---');
      console.log('    zone.left=' + r.zoneLeft + ' w=' + r.zoneWidth + ' display=' + r.zoneDisplay
        + ' padding-left=' + r.zonePadLeft + ' canvasScrollLeft=' + r.canvasScrollLeft
        + ' children=' + r.childCount
        + ' [canvas w=' + r.canvasWidth + ' display=' + r.canvasDisplay
        + ' grid=' + r.gridCols + ' shell="' + r.shellClass + '"]');
      console.log('    firstChild=' + JSON.stringify(r.firstChildRect));
      const offenders = r.leaves.filter((l) => l.left < PEEK_W);
      for (const l of r.leaves) {
        const bad = l.left < PEEK_W;
        console.log('      ' + (bad ? 'UNDER  ' : 'clear  ') + l.cls + '  left=' + l.left
          + (bad ? '  (peek tab is ' + PEEK_W + 'px)' : ''));
      }
      if (label === 'auto-hide') {
        check('auto-hide: every AT canvas block clears the ' + PEEK_W + 'px peek tab',
          offenders.length === 0,
          offenders.length ? offenders.map((o) => o.cls + '@' + o.left).join(', ') : 'all clear');
        check('auto-hide: the zone reserves the dashboard\'s 28px', r.zonePadLeft === '28px', r.zonePadLeft);
      } else {
        check(label + ': the zone adds no left padding (rail is a real column)',
          r.zonePadLeft === '0px', r.zonePadLeft);
      }
    }

    check('no page errors', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

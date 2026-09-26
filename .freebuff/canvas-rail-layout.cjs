'use strict';
/**
 * .freebuff/canvas-rail-layout.cjs — where does #shell-canvas actually sit
 * relative to the rail, for every sidebar configuration?
 *
 * The grid is `var(--shell-rail-w) 1fr auto` (Shell.html). Auto-hide collapses
 * the rail column to 0 and makes the rail a fixed overlay, then a reveal rule
 * (`:has(#shell-rail:hover)` / the peek tab) hands the canvas its left track
 * back. The question is whether that reflow actually reaches the canvas in
 * every shell mode, or whether some mode wins the cascade and leaves the
 * canvas under the revealed sidebar.
 *
 * The e2e harness's rail has no content (it is behind the auth gate), but the
 * SHELL LAYOUT is real, so the geometry is measurable. The reveal state is
 * driven for real: we hover the focusable peek tab, which is exactly the
 * affordance a user uses.
 *
 * Run: node .freebuff/canvas-rail-layout.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5017;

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
const fs = require('fs');

function serve() {
  const p = spawn(process.execPath, [path.join(ROOT, 'e2e', 'harness.mjs')], {
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('harness did not start')), 20000);
    p.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); setTimeout(() => res(p), 600); }
    });
    p.stderr.on('data', (d) => process.stderr.write(String(d)));
  });
}

const READ = () => {
  const shell = document.getElementById('shell');
  const rail = document.getElementById('shell-rail');
  const canvas = document.getElementById('shell-canvas');
  if (!shell || !rail || !canvas) return { error: 'shell/rail/canvas missing' };
  const rr = rail.getBoundingClientRect();
  const cr = canvas.getBoundingClientRect();
  const rs = getComputedStyle(shell);
  return {
    shellClass: shell.className,
    gridCols: rs.gridTemplateColumns,
    railW: rs.getPropertyValue('--shell-rail-w').trim(),
    rail: { left: +rr.left.toFixed(1), right: +rr.right.toFixed(1), w: +rr.width.toFixed(1),
      position: getComputedStyle(rail).position, visibility: getComputedStyle(rail).visibility,
      transform: getComputedStyle(rail).transform },
    canvas: { left: +cr.left.toFixed(1), right: +cr.right.toFixed(1), w: +cr.width.toFixed(1) },
    // Does the rail's painted box sit ON TOP of the canvas box?
    railOverlapsCanvas: rr.right > cr.left + 0.5 && rr.left < cr.right - 0.5,
    overlapPx: +Math.max(0, Math.min(rr.right, cr.right) - Math.max(rr.left, cr.left)).toFixed(1),
    peekPresent: !!document.querySelector('.sidebar-edge-tab--peek'),
  };
};

(async () => {
  const srv = await serve();
  const browser = await launchAny();
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 20000 });
  await page.waitForTimeout(1000);

  const base = await page.evaluate(READ);
  console.log('=== as loaded ===');
  console.log(JSON.stringify(base, null, 1));

  // Drive the documented preference classes, then hover the peek tab for real.
  const CASES = [
    ['plain', ''],
    ['labels', 'sidebar-labels'],
    ['autohide', 'sidebar-auto-hide'],
    ['autohide+labels', 'sidebar-auto-hide sidebar-labels'],
    ['disabled', 'sidebar-disabled'],
  ];
  for (const mode of ['shell-mode-dashboard', 'shell-mode-active', '']) {
    for (const [name, cls] of CASES) {
      await page.evaluate(({ mode, cls }) => {
        const s = document.getElementById('shell');
        s.className = s.className.split(/\s+/).filter((c) => c
          && !/^sidebar-(labels|auto-hide|disabled)$/.test(c)
          && !/^shell-mode-/.test(c));
        if (mode) s.classList.add(mode);
        if (cls) cls.split(/\s+/).forEach((c) => s.classList.add(c));
        s.classList.add('active-new-shell');
      }, { mode, cls });
      await page.waitForTimeout(120);
      const collapsed = await page.evaluate(READ);
      // Real reveal: hover the focusable peek tab (what a user does).
      let revealed = null;
      const peek = await page.$('.sidebar-edge-tab--peek');
      if (peek) {
        try { await peek.hover({ timeout: 1500 }); await page.waitForTimeout(400); } catch (e) { /* not hittable */ }
        revealed = await page.evaluate(READ);
      }
      console.log('\n=== ' + (mode || '(no mode)') + ' + ' + name + ' ===');
      console.log('  collapsed : cols=' + collapsed.gridCols
        + '  canvas.left=' + collapsed.canvas.left
        + '  rail[L=' + collapsed.rail.left + ' R=' + collapsed.rail.right + ' w=' + collapsed.rail.w + ']'
        + '  overlaps=' + collapsed.railOverlapsCanvas + ' (' + collapsed.overlapPx + 'px)');
      if (revealed) {
        console.log('  revealed  : cols=' + revealed.gridCols
          + '  canvas.left=' + revealed.canvas.left
          + '  rail[L=' + revealed.rail.left + ' R=' + revealed.rail.right + ' w=' + revealed.rail.w
          + ' vis=' + revealed.rail.visibility + ']'
          + '  overlaps=' + revealed.railOverlapsCanvas + ' (' + revealed.overlapPx + 'px)');
      } else {
        console.log('  revealed  : (no peek tab in the served DOM)');
      }
    }
  }

  await browser.close();
  srv.kill();
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

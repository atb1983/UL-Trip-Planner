'use strict';
/**
 * .freebuff/offline-map-diag.cjs — the offline-map diagnostics, seen from the
 * REAL console of the BUILT app.
 *
 * Why this exists: the diagnostics use console.warn because Logger's info/debug
 * levels are suppressed once window.__APP_MODE is 'production' (resolveLevel()
 * → 'warn'), which is exactly what a user is running when they report "we are
 * getting some error". This harness proves BOTH halves in the built app:
 *
 *   1. window.__APP_MODE really is 'production' here,
 *   2. a Logger.info probe produces NO console output (the reason these lines
 *      cannot go through Logger),
 *   3. a REAL 2-tile warm through window.OfflineMapAction produces the
 *      [offline-map] / [tile-cache] lines in that same console.
 *
 * Run: node .freebuff/offline-map-diag.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4937;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const consoleLines = [];
  page.on('console', (msg) => {
    try { consoleLines.push({ type: msg.type(), text: msg.text() }); } catch (_) {}
  });

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.OfflineMapAction && !!window.mapLeaflet, null, { timeout: 40000 });

  const appMode = await page.evaluate(() => window.__APP_MODE || null);

  // The premise: a Logger.info() probe is silent in this build.
  await page.evaluate(() => { try { window._Logger.info('diag-probe-should-not-appear'); } catch (_) {} });
  await page.waitForTimeout(200);

  // A REAL warm: a two-waypoint target, capped to 2 tiles so it settles fast
  // against the live tile host.
  const started = await page.evaluate(() => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    const target = { id: 'diag-route', name: 'Diagnostics probe',
      waypoints: [{ lat: 40.4168, lon: -3.7038 }, { lat: 40.4350, lon: -3.7300 }] };
    window.__diagController = window.OfflineMapAction.create({
      button: button,
      width: 900,
      getTarget: () => target,
      optsFor: () => ({ tileId: window.mapLeaflet.activeTileId(), minZoom: 12, maxZoom: 12, maxTiles: 2 }),
      hasDownloadMarker: () => true,
    });
    window.__diagController.download();
    return true;
  });
  if (!started) throw new Error('could not start the warm');

  // Wait for the settle line (or give up — reported as a failed check below).
  await page.waitForFunction(
    () => false,
    null, { timeout: 1 }
  ).catch(() => {});
  const deadline = Date.now() + 45000;
  let sawSettle = false;
  while (Date.now() < deadline) {
    if (consoleLines.some((l) => l.text.includes('[offline-map] settled'))) { sawSettle = true; break; }
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(500);

  // Scope every assertion to the diagnostics under test: the page's console
  // also carries unrelated (pre-existing) subsystem logs.
  const diagLines = consoleLines.filter((l) => l.text.startsWith('[offline-map]')
    || l.text.startsWith('[tile-cache]'));
  const text = diagLines.map((l) => l.text).join('\n');
  const checks = [];
  const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

  ok('the built app really is a production build (__APP_MODE=production)',
    appMode === 'production', String(appMode));
  ok('a Logger.info() probe stays SILENT in that build (why warn is used)',
    !text.includes('diag-probe-should-not-appear'),
    'probe found in console: ' + text.includes('diag-probe-should-not-appear'));
  ok('[offline-map] download start reached the console',
    text.includes('[offline-map] download start'));
  ok('[offline-map] warm result reached the console',
    text.includes('[offline-map] warm result'));
  ok('[tile-cache] coverage read reached the console',
    text.includes('[tile-cache] coverage read'));
  ok('[tile-cache] warm queue reached the console',
    text.includes('[tile-cache] warm queue'));
  ok('[tile-cache] warm done reached the console',
    text.includes('[tile-cache] warm done'));
  ok('the action settled (the flow reports completion, not silence)',
    sawSettle && text.includes('[offline-map] settled'));
  ok('no diagnostic line carries coordinates',
    !/\b(lat|lon|latitude|longitude)\b/i.test(text) && !/40\.4[0-9]/.test(text),
    text.split('\n').filter((l) => /lat|lon/i.test(l)).slice(0, 2).join(' | '));

  const diag = diagLines;
  console.log('\n--- diagnostics captured from the page console (' + diag.length + ' lines) ---');
  diag.forEach((l) => console.log('  ' + l.type + ': ' + l.text.split('\n').join('\n    ')));
  const failed = checks.filter((c) => !c.p);
  console.log('');
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));

  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

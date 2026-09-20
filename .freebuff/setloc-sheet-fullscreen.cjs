'use strict';
/**
 * .freebuff/setloc-sheet-fullscreen.cjs — the Set Location sheet drops the ⛶
 * sheet-head toggle, verified in the REAL built app (public/, headless
 * Chromium against e2e/harness.mjs).
 *
 * User request: "in this case for set location, hide the full screen button
 * option". In a browser that means:
 *
 *   1. the REAL entry point (the topbar location badge, #topbar-location)
 *      mounts the set-location panel into the rail sheet,
 *   2. the sheet-head ⛶ is actually INVISIBLE (attribute AND computed
 *      display — the control carries `display: inline-flex`, so the [hidden]
 *      rule has to win, which is exactly the trap the unit test pins),
 *   3. it is hidden for that panel only: the next ordinary panel (Routes)
 *      shows it again, and the whole panel is untouched otherwise,
 *   4. the picker's OWN ⛶ — the affordance that made the sheet toggle
 *      redundant — is still there inside the panel.
 *
 * Run: node .freebuff/setloc-sheet-fullscreen.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4917;

async function launchAny() {
  const tries = [
    {},
    { channel: 'msedge' },
    { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  ];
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

/* The sheet head as the user meets it. */
const READ_HEAD = () => {
  const c = document.querySelector('#shell-inspector');
  const btn = c ? c.querySelector('[data-sheet-fullscreen]') : null;
  const wrap = c ? c.querySelector('.rail-sheet-wrapper') : null;
  const cs = btn ? window.getComputedStyle(btn) : null;
  const rect = btn ? btn.getBoundingClientRect() : null;
  return {
    inspectorOpen: !!(c && c.classList.contains('inspector-open')),
    panelId: window.globalRightInspector ? window.globalRightInspector._activePanelId : null,
    btnPresent: !!btn,
    hiddenAttr: !!(btn && btn.hidden),
    display: cs ? cs.display : '',
    visibility: cs ? cs.visibility : '',
    painted: !!(rect && rect.width > 0 && rect.height > 0),
    titleText: c && c.querySelector('.sheet-title-text')
      ? String(c.querySelector('.sheet-title-text').textContent).trim() : '',
    titleIcon: c && c.querySelector('.sheet-title-icon')
      ? String(c.querySelector('.sheet-title-icon').textContent).trim() : '',
    wrapperFullscreen: !!(wrap && wrap.classList.contains('fullscreen')),
    pickerOwnExpand: !!document.querySelector('#setloc-map-expand')
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });
  await page.waitForTimeout(1200);
  // The e2e harness has no backend, so the app's own server-error modal sits
  // over the chrome and would intercept the badge press. Clear the shared-modal
  // stack (same step the other probes take) before touching the UI.
  const clearModals = () => page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });
  await clearModals();
  // The harness boots with extensions disabled, so a plugin-owned panel would
  // be refused by mountPanel's dependency gate before it ever mounts — this
  // probe is about the sheet head, not about plugin gating.
  await page.evaluate(() => { window.globalIsPluginEnabled = function () { return true; }; });

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail || '' }); };

  // ── 1. The REAL entry point: the topbar location badge ───────────────
  const badge = await page.evaluate(() => {
    const el = document.querySelector('#topbar-location');
    return { present: !!el, label: el ? (el.getAttribute('aria-label') || '') : '' };
  });
  ok('the topbar carries the location badge (the real set-location entry point)',
    badge.present === true, JSON.stringify(badge));
  await clearModals();
  await page.click('#topbar-location');
  await page.waitForTimeout(1400);
  await clearModals();

  const loc = await page.evaluate(READ_HEAD);
  ok('the badge mounted the set-location panel into the sheet',
    loc.inspectorOpen === true && loc.panelId === 'set-location',
    JSON.stringify({ open: loc.inspectorOpen, panelId: loc.panelId, title: loc.titleText }));
  ok('the sheet head still carries the ⛶ toggle element (hidden, not removed)',
    loc.btnPresent === true, JSON.stringify(loc));
  ok('the ⛶ toggle is HIDDEN for the set-location panel',
    loc.hiddenAttr === true, 'hidden=' + loc.hiddenAttr);
  ok('the ⛶ toggle is really not painted (the [hidden] rule beats display:inline-flex)',
    loc.display === 'none' && loc.painted === false,
    'display=' + loc.display + ' painted=' + loc.painted);
  ok('the picker keeps its OWN ⛶ (the affordance that made the sheet toggle redundant)',
    loc.pickerOwnExpand === true, 'setloc-map-expand=' + loc.pickerOwnExpand);

  // ── 2. Hidden for THAT panel only ────────────────────────────────────
  await page.evaluate(() => { window.globalRightInspector.mountPanel('saved-routes'); });
  await page.waitForTimeout(900);
  const routes = await page.evaluate(READ_HEAD);
  ok('an ordinary panel (Routes) restores the ⛶ toggle',
    routes.panelId === 'saved-routes' && routes.hiddenAttr === false && routes.painted === true,
    JSON.stringify({ panelId: routes.panelId, hidden: routes.hiddenAttr, painted: routes.painted }));

  // Back to set-location, re-read: the rule re-applies on EVERY mount.
  await page.evaluate(() => { window.globalRightInspector.mountPanel('set-location'); });
  await page.waitForTimeout(900);
  const again = await page.evaluate(READ_HEAD);
  ok('re-mounting set-location hides it again (the rule is per mount, not sticky)',
    again.panelId === 'set-location' && again.hiddenAttr === true && again.display === 'none',
    JSON.stringify({ panelId: again.panelId, hidden: again.hiddenAttr, display: again.display }));

  ok('no page errors during the flow', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
  try { harness.kill(); } catch (_) { /* best-effort */ }

  const failed = checks.filter((c) => !c.pass);
  checks.forEach((c) => {
    console.log((c.pass ? '  ok   ' : '  FAIL ') + c.name + (c.detail ? '  [' + c.detail + ']' : ''));
  });
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('probe crashed: ' + (e && e.stack ? e.stack : e));
  process.exit(2);
});

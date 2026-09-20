'use strict';
/**
 * .freebuff/triggers-right.cjs — where the ✨ Triggers pill actually sits.
 *
 * User request: "justify right (so it falls to the left of the reset button)".
 * The head lays out label + pill + actions with space-between, so the markup
 * order alone parked the pill in the MIDDLE of the deploy bar. This measures
 * the built app's real geometry:
 *   • the pill is in the RIGHT HALF of the head (not centred),
 *   • its right edge meets the Reset button's left edge (adjacent, small gap),
 *   • the label is still hard left,
 *   • the pop still hangs off the pill (never off the screen edge).
 *
 * Run: node .freebuff/triggers-right.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4994;
let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  if (typeof window.globalMountTripDesignerView === 'function' && !window.__trMounted) {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
    window.__trMounted = true;
  }
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top),
      bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const head = box('.td-sticky-head');
  const label = box('.td-sticky-label');
  const pill = box('.td-triggers-wrap');
  const btn = box('#td-triggers-btn');
  const reset = box('#td-btn-reset');
  const actions = box('.td-sticky-actions');
  return {
    head, label, pill, btn, reset, actions,
    pillVisible: !!btn && btn.w > 8 && btn.h > 8,
    // right half of the head = the pill is justified right, not centred
    pillCentreIsRight: !!(pill && head && (pill.left + pill.w / 2) > (head.left + head.w / 2)),
    // adjacent to Reset: the pill's right edge reaches Reset's left edge
    gapToReset: (pill && reset) ? (reset.left - pill.right) : null,
    // the label is still hard left
    labelAtLeft: !!(label && head && Math.abs(label.left - head.left) < 24),
    // nothing overflows the head
    insideHead: !!(pill && head && reset && pill.right <= head.right + 1 && reset.right <= head.right + 1),
  };
};

const READ_POP = () => {
  const pop = document.getElementById('td-triggers-pop');
  const btn = document.getElementById('td-triggers-btn');
  if (!pop || !btn) return null;
  const pr = pop.getBoundingClientRect();
  const br = btn.getBoundingClientRect();
  return {
    hidden: pop.hasAttribute('hidden'),
    display: getComputedStyle(pop).display,
    // the pop hangs from the pill's own right edge (anchored, not detached)
    rightAligned: Math.abs(pr.right - br.right) < 12,
    belowPill: pr.top >= br.bottom - 2,
    onScreen: pr.left >= -1 && pr.right <= window.innerWidth + 1,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 45000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.waitForTimeout(600);
  const dropModals = () => page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((m) => m.remove());
  });
  await dropModals();

  const snap = await page.evaluate(READ);
  ok('the pill is mounted and visible', snap.pillVisible, JSON.stringify(snap.btn));
  ok('the pill sits in the RIGHT half of the head (not parked in the middle)',
    snap.pillCentreIsRight, 'pill=' + JSON.stringify(snap.pill) + ' head=' + JSON.stringify(snap.head));
  ok('the pill lands immediately LEFT of the Reset button',
    snap.gapToReset !== null && snap.gapToReset >= 0 && snap.gapToReset <= 14,
    'gap=' + snap.gapToReset + ' pill=' + JSON.stringify(snap.pill) + ' reset=' + JSON.stringify(snap.reset));
  ok('the label is still hard left (the auto margin took the free space, not the label)',
    snap.labelAtLeft, JSON.stringify(snap.label));
  ok('nothing overflows the head', snap.insideHead);
  await page.screenshot({ path: path.join(ROOT, '.freebuff', 'triggers-right.png') });

  // The pop must still hang off the pill it belongs to.
  await page.evaluate(() => {
    const b = document.getElementById('td-triggers-btn');
    if (b) b.click();
  });
  await page.waitForTimeout(250);
  const pop = await page.evaluate(READ_POP);
  ok('the pop opens (not hidden)', !!pop && !pop.hidden && pop.display !== 'none', JSON.stringify(pop));
  ok('the pop is anchored to the pill and opens below it', !!pop && pop.rightAligned && pop.belowPill,
    JSON.stringify(pop));
  ok('the pop stays on screen at 1440px', !!pop && pop.onScreen, JSON.stringify(pop));

  // A narrow viewport must not push the pill out of the bar.
  await page.setViewportSize({ width: 375, height: 780 });
  await page.waitForTimeout(300);
  const narrow = await page.evaluate(READ);
  ok('375px: the pill is still right of the head centre', narrow.pillCentreIsRight,
    'pill=' + JSON.stringify(narrow.pill) + ' head=' + JSON.stringify(narrow.head));
  ok('375px: the pill still lands left of Reset with no overflow',
    narrow.gapToReset !== null && narrow.gapToReset >= 0 && narrow.insideHead,
    'gap=' + narrow.gapToReset + ' inside=' + narrow.insideHead);
  await page.screenshot({ path: path.join(ROOT, '.freebuff', 'triggers-right-narrow.png') });

  ok('no page errors during the flow', errors.length === 0, errors.join(' | '));

  await browser.close();
  harness.kill();
  console.log('\n' + passed + '/' + (passed + failures.length) + ' checks passed');
  if (failures.length) { failures.forEach((f) => console.log('  FAILED: ' + f)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });

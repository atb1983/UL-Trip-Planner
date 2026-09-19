'use strict';
/**
 * .freebuff/td-route-trigger-met.cjs — the WHERE route trigger as the served app
 * renders it: its boxes, its visible copy, and the gaps around it, in BOTH modes
 * (empty chain = full call-to-action, committed chain = quiet link).
 *
 * Run: node .freebuff/td-route-trigger-met.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4955;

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

const READ = () => {
  const c = document.getElementById('shell-canvas');
  const q = (s) => c.querySelector(s);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      h: Math.round(r.height * 10) / 10,
      top: Math.round(r.top * 10) / 10,
      bottom: Math.round(r.bottom * 10) / 10,
      marginTop: cs.marginTop, marginBottom: cs.marginBottom,
      padding: cs.paddingTop + ' ' + cs.paddingBottom,
      display: cs.display,
    };
  };
  const trigger = q('#td-route-open');
  const bar = q('#td-route-bar');
  const chain = q('#td-route-chain');
  const pills = q('.td-route-pills-row');
  const lblFull = q('.td-route-lbl--full');
  const lblQuiet = q('.td-route-lbl--quiet');
  const hint = q('.td-route-hint');
  const vis = (el) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    return cs.display === 'none' ? null : (el.textContent || '').trim();
  };
  // The trigger's own TEXT box (what the eye reads as the control), plus the
  // next thing under the bar — so "bottom gap" means the space under the text,
  // not just the box's padding.
  let textBox = null;
  if (trigger) {
    const r = document.createRange();
    r.selectNodeContents(trigger.querySelector('.td-route-lbl--quiet') || trigger);
    const tb = r.getBoundingClientRect();
    textBox = { top: Math.round(tb.top * 10) / 10, bottom: Math.round(tb.bottom * 10) / 10, h: Math.round(tb.height * 10) / 10 };
  }
  const barBox = box(bar);
  const trgBox = box(trigger);
  const pillsBox = box(pills);
  const section = bar ? bar.parentElement : null;
  return {
    classes: bar ? bar.className : null,
    visibleLabel: vis(lblFull) || vis(lblQuiet),
    hint: vis(hint),
    icon: trigger ? (trigger.querySelector('svg') ? 'svg' : (trigger.querySelector('.td-route-ico') || {}).textContent) : null,
    ariaLabel: trigger ? trigger.getAttribute('aria-label') : null,
    accessibleName: trigger ? trigger.textContent.replace(/\s+/g, ' ').trim() : null,
    bar: barBox,
    trigger: trgBox,
    pills: pillsBox,
    chainH: chain ? Math.round(chain.getBoundingClientRect().height * 10) / 10 : null,
    triggerText: textBox,
    gapBarToPills: (barBox && pillsBox) ? Math.round((pillsBox.top - barBox.bottom) * 10) / 10 : null,
    gapTextToPills: (textBox && pillsBox) ? Math.round((pillsBox.top - textBox.bottom) * 10) / 10 : null,
    sectionTag: section ? (section.id || section.className) : null,
    sectionPadBottom: section ? getComputedStyle(section).paddingBottom : null,
    sectionMarginBottom: section ? getComputedStyle(section).marginBottom : null,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.evaluate(() => { window.globalMountTripDesignerView(document.getElementById('shell-canvas'), { locale: 'en' }); });
  await page.waitForTimeout(1200);

  // Force the EMPTY chain: the mount auto-origins from a saved home location,
  // so the full call-to-action needs the chain wiped explicitly.
  await page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    const st = tdGetState();
    st.origin = ''; st.originName = ''; st.originLat = null; st.originLon = null;
    st.destination = ''; st.destinations = [];
    c._tdRoute = null;
    tdRefreshRouteBarMode(c, st);
  });
  await page.waitForTimeout(400);
  console.log('\n── EMPTY CHAIN (full call-to-action)\n' + JSON.stringify(await page.evaluate(READ), null, 2));

  await page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    tdSetField(c, 'origin', '38.9838, -3.9305');
  });
  await page.waitForTimeout(700);
  console.log('\n── COMMITTED START (quiet link)\n' + JSON.stringify(await page.evaluate(READ), null, 2));

  await page.screenshot({ path: '/tmp/td-route-trigger.png', clip: await page.evaluate(() => {
    const r = document.getElementById('td-route-bar').getBoundingClientRect();
    return { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 40), width: Math.min(700, r.width + 24), height: r.height + 120 };
  }) });
  console.log('\nscreenshot: /tmp/td-route-trigger.png');

  // The same two states in Spanish — the labels are dict values, so the quiet
  // one has to read as an alternative there too.
  await page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    window.globalUnmountTripDesignerView && window.globalUnmountTripDesignerView();
    window.globalMountTripDesignerView(c, { locale: 'es' });
  });
  await page.waitForTimeout(900);
  const esQuiet = await page.evaluate(READ);
  await page.evaluate(() => {
    const c = document.getElementById('shell-canvas');
    const st = tdGetState();
    st.origin = ''; st.originName = ''; st.originLat = null; st.originLon = null;
    tdRefreshRouteBarMode(c, st);
  });
  await page.waitForTimeout(300);
  const esFull = await page.evaluate(READ);
  console.log('\n── ES quiet: label=' + JSON.stringify(esQuiet.visibleLabel) + ' aria=' + JSON.stringify(esQuiet.ariaLabel));
  console.log('── ES full : label=' + JSON.stringify(esFull.visibleLabel) + ' hint=' + JSON.stringify(esFull.hint));

  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });

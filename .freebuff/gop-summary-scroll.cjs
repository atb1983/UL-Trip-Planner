'use strict';
/**
 * .freebuff/gop-summary-scroll.cjs — why is the Gear Optimizer Pack Summary
 * modal (class="pack-summary-modal") still "not scrollable" after the flex
 * scroll-region fix (ac3930cd)?
 *
 * Opens the REAL modal in the served public/ bundle and measures the overlay /
 * shell / body boxes + computed flex values, whether the body actually scrolls
 * (scrollTop assignment) and whether each .summary-cat-section is being
 * SQUEEZED (rect < scrollHeight) — an `overflow: hidden` flex child has an
 * automatic minimum size of 0, so it shrinks into the body instead of
 * overflowing it (→ no scrollbar, clipped list).
 *
 * Run: node .freebuff/gop-summary-scroll.cjs   (exit 0 = modal body scrolls)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4998;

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

const SEED = () => {
  try {
    window.localStorage.setItem('td_gop_view', 'table');
    window.localStorage.setItem('td_gop_cat', 'Clothing');
    window.localStorage.setItem('td_gop_mode', 'recommended');
    window.localStorage.setItem('td_gop_sim', '1');
    window.localStorage.setItem('td_gop_temp', '25');
  } catch (_) {}
};

const MOUNT = () => {
  window.cachedGearItems = [
    { id: 'a', name: 'Tent', weight: 900, category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'b', name: 'Sleep Quilt', weight: 550, category: 'Sleep 😴', subcategory: 'Sleep 😴>Quilt', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'c', name: 'Merino Base Layer', weight: 180, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'd', name: 'Rain Jacket', weight: 210, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
    { id: 'e', name: 'T-Shirt', weight: 140, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
    { id: 'f', name: 'Long Sleeve', weight: 170, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range10_15', bestForActivity: 'hiking' },
    { id: 'g', name: 'Trail Runners', weight: 680, category: 'Footwear 👟', subcategory: 'Footwear 👟>Shoes', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
    { id: 'h', name: 'Pot 750ml', weight: 165, category: 'Cook & Hydration 🍳', subcategory: 'Cook & Hydration 🍳>Cookware', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'i', name: 'Headlamp', weight: 68, category: 'Electronics 📟', subcategory: 'Electronics 📟>Light', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'j', name: 'First Aid Kit', weight: 110, category: 'Safety 🆘', subcategory: 'Safety 🆘>Medical', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
  ];
  const host = document.createElement('div');
  host.id = 'gop-harness';
  host.className = 'rail-sheet-wrapper fullscreen';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1400px;height:1200px;overflow:auto;z-index:99998;background:#0b1220;';
  document.body.appendChild(host);
  window.GearOptimizerPanel.mount(host);
  const btn = host.querySelector('#btn-open-sim-pack');
  if (btn) btn.click();
  const ov = host.querySelector('#pack-summary-modal');
  return {
    mounted: host.innerHTML.length,
    openBtn: !!btn,
    opened: !!(ov && !ov.hasAttribute('hidden')),
  };
};

const READ = () => {
  const overlay = document.querySelector('#pack-summary-modal');
  if (!overlay) return { found: false };
  const shell = overlay.querySelector('.pack-summary-modal');
  const body = overlay.querySelector('.summary-modal-body');
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height) };
  };
  let scroll = null;
  if (body) {
    const y0 = body.scrollTop;
    body.scrollTop = 240;
    scroll = { before: y0, after: body.scrollTop };
    body.scrollTop = y0;
  }
  const sections = body ? Array.prototype.slice.call(body.children) : [];
  return {
    found: true,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    overlay: Object.assign(box(overlay), { position: cs(overlay).position, display: cs(overlay).display }),
    shell: shell ? Object.assign(box(shell), {
      maxH: cs(shell).maxHeight, overflow: cs(shell).overflow, display: cs(shell).display,
      flexDir: cs(shell).flexDirection,
    }) : null,
    header: box(overlay.querySelector('.summary-modal-header')),
    ribbon: box(overlay.querySelector('.summary-metrics-ribbon')),
    footer: box(overlay.querySelector('.summary-modal-footer')),
    body: body ? Object.assign(box(body), {
      clientH: body.clientHeight, scrollH: body.scrollHeight,
      overflowY: cs(body).overflowY, flex: cs(body).flex, minH: cs(body).minHeight,
      display: cs(body).display, flexDir: cs(body).flexDirection,
      canScroll: body.scrollHeight > body.clientHeight,
      scrollTried: scroll,
      scrolled: !!(scroll && scroll.after > 0),
    }) : null,
    sections: sections.map((s) => ({
      cls: String(s.className),
      h: Math.round(s.getBoundingClientRect().height),
      scrollH: s.scrollHeight,
      squeezed: s.scrollHeight > Math.round(s.getBoundingClientRect().height) + 1,
      flexShrink: cs(s).flexShrink, flexBasis: cs(s).flexBasis,
      overflow: cs(s).overflow, minH: cs(s).minHeight,
    })),
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  let exit = 1;
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.GearOptimizerPanel, null, { timeout: 25000 });
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    const m = await page.evaluate(MOUNT);
    console.log('mount: ' + JSON.stringify(m));
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      const btn = document.querySelector('#btn-open-sim-pack');
      const ov = document.querySelector('#pack-summary-modal');
      if (btn && ov && ov.hasAttribute('hidden')) btn.click();
    });
    await page.waitForTimeout(300);
    const r = await page.evaluate(READ);
    console.log(JSON.stringify(r, null, 2));
    if (errors.length) console.log('pageerrors: ' + JSON.stringify(errors.slice(0, 5)));
    const squeezed = (r.sections || []).filter((s) => s.squeezed);
    const pass = !!(r.found && r.body && r.body.scrolled && squeezed.length === 0);
    console.log(pass ? 'PASS: body scrolls and nothing is squeezed'
      : 'FAIL: scrolled=' + (r.body && r.body.scrolled)
      + ' canScroll=' + (r.body && r.body.canScroll)
      + ' squeezedSections=' + squeezed.length);
    exit = pass ? 0 : 1;
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }
  process.exit(exit);
})().catch((e) => { console.error(e); process.exit(1); });

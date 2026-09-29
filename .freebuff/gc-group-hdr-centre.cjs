'use strict';
/**
 * .freebuff/gc-group-hdr-centre.cjs — measure the Gear Closet TABLE view's
 * group header band in the served public/ bundle: is the label / count pill /
 * "+" on ONE centre line, is the band padded off the card edge, and does the
 * table card carry top padding (its column-header row off the card border)?
 *
 * Run: node .freebuff/gc-group-hdr-centre.cjs   (exit 0 = every header centred)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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
  try { window.localStorage.setItem('td_gc_view', 'table'); } catch (_) {}
};

const MOUNT = () => {
  window.cachedGearItems = [
    { id: 'c', name: 'Merino Base Layer', weight: 180, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'e', name: 'T-Shirt', weight: 140, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
    { id: 'd', name: 'Rain Jacket', weight: 210, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
    { id: 'g', name: 'Trail Runners', weight: 680, category: 'Footwear 👟', subcategory: 'Footwear 👟>Shoes', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
    { id: 'a', name: 'Tent', weight: 900, category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
  ];
  const host = document.createElement('div');
  host.id = 'gc-harness';
  host.className = 'rail-sheet-wrapper fullscreen';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1400px;height:1200px;overflow:auto;z-index:99998;background:#0b1220;';
  document.body.appendChild(host);
  window.GearClosetPanel.mount(host);
  return { mounted: host.innerHTML.length, view: !!host.querySelector('#gc-view-table.gc-table-shown') };
};

const READ = () => {
  const view = document.querySelector('#gc-view-table');
  if (!view) return { found: false };
  const vcs = getComputedStyle(view);
  const table = view.querySelector('table');
  const thead = view.querySelector('thead');
  const heads = Array.prototype.slice.call(view.querySelectorAll('.gc-group-hdr-cell'));
  const mid = (r) => Math.round((r.top + r.bottom) / 2 * 100) / 100;

  const rows = heads.map((cell) => {
    const inner = cell.querySelector('.gc-group-hdr-in');
    const cnt = cell.querySelector('.gc-group-count');
    const add = cell.querySelector('.gc-add-in-group');
    // The label is a bare text node — measure it with a Range.
    let labelRect = null;
    if (inner && inner.firstChild && inner.firstChild.nodeType === 3) {
      const r = document.createRange();
      r.selectNodeContents(inner.firstChild);
      labelRect = r.getBoundingClientRect();
    }
    const cellRect = cell.getBoundingClientRect();
    const cs = getComputedStyle(cell);
    return {
      depth: cell.getAttribute('data-gc-depth'),
      label: inner ? String(inner.textContent || '').trim().slice(0, 24) : null,
      hasInner: !!inner,
      innerDisplay: inner ? getComputedStyle(inner).display : null,
      alignItems: inner ? getComputedStyle(inner).alignItems : null,
      cellPad: cs.padding,
      // Distance from the card's inner edge to the LABEL (the td's own edge
      // sits at the collapsed table border, ~1px in).
      gapFromCard: inner ? Math.round(inner.getBoundingClientRect().left - view.getBoundingClientRect().left
        - parseFloat(cs.borderLeftWidth || '0')) : null,
      centres: {
        label: labelRect ? mid(labelRect) : null,
        count: cnt ? mid(cnt.getBoundingClientRect()) : null,
        add: add ? mid(add.getBoundingClientRect()) : null,
      },
      spread: (() => {
        const v = [labelRect && mid(labelRect), cnt && mid(cnt.getBoundingClientRect()), add && mid(add.getBoundingClientRect())]
          .filter((n) => typeof n === 'number');
        return v.length ? Math.round((Math.max.apply(null, v) - Math.min.apply(null, v)) * 100) / 100 : null;
      })(),
      cellH: Math.round(cellRect.height),
    };
  });

  return {
    found: true,
    viewPad: vcs.padding,
    theadGapFromCardTop: thead && table ? Math.round(thead.getBoundingClientRect().top - view.getBoundingClientRect().top - parseFloat(vcs.borderTopWidth || '0')) : null,
    heads: rows,
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  let exit = 1;
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.GearClosetPanel, null, { timeout: 25000 });
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    console.log('mount: ' + JSON.stringify(await page.evaluate(MOUNT)));
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    const r = await page.evaluate(READ);
    await page.screenshot({ path: path.join(ROOT, '.freebuff/gc-group-hdr-centre.png') });
    // A 2x crop of the column-header strip: the icons are 11px chrome, so the
    // full-page shot above cannot show whether they read.
    const clip = await page.evaluate(() => {
      const th = document.querySelector('#gc-view-table th[data-sort="name"]');
      if (!th) return null;
      const host = document.querySelector('#gc-harness').getBoundingClientRect();
      const r = th.closest('tr').getBoundingClientRect();
      return { x: host.left, y: r.top, width: Math.min(host.width, 1400), height: r.height + 4 };
    });
    if (clip) {
      await page.screenshot({ path: path.join(ROOT, '.freebuff/gc-th-icons.png'), clip, scale: 'css' });
    }
    console.log(JSON.stringify(r, null, 2));
    if (errors.length) console.log('pageerrors: ' + JSON.stringify(errors.slice(0, 5)));

    const heads = (r.heads || []);
    const centred = heads.length > 0 && heads.every((h) => h.hasInner && h.innerDisplay === 'inline-flex'
      && h.alignItems === 'center' && h.spread !== null && h.spread <= 1.5);
    const padded = heads.every((h) => (h.gapFromCard === 11 || h.gapFromCard === 19 || h.gapFromCard === 31));
    const viewPadOk = /^10px 0px 0px$/.test(String(r.viewPad || '').trim());
    const theadOk = r.theadGapFromCardTop === 10;
    const pass = centred && padded && viewPadOk && theadOk;
    console.log('centred=' + centred + ' padded=' + padded
      + ' viewPad=' + r.viewPad + ' theadGap=' + r.theadGapFromCardTop);
    console.log(pass ? 'PASS: header rows are centred, padded, and the table card has top padding'
      : 'FAIL');
    exit = pass ? 0 : 1;
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }
  process.exit(exit);
})().catch((e) => { console.error(e); process.exit(1); });

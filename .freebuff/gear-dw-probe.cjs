'use strict';
/**
 * .freebuff/gear-dw-probe.cjs — two gear requests, measured in the REAL built
 * app (headless Chromium against the served public/ bundle).
 *
 * User requests this pins:
 *   1. "if worn in body we don't need [Outside/Both/Inside] hide it" — the Pack
 *      Load Map's mode row is drawn in the BAG view and absent on the
 *      Worn-in-body tab, and it comes back (still on the reader's choice) when
 *      the bag view returns.
 *   2. "include the dead weight in the summary … so add if the user has an item
 *      marked as USED or NOT USED" — the Packed Items Summary carries a
 *      Dead-weight box once a packed row has been flagged, with the flagged
 *      row saying `Unused` beside its role.
 *
 * Both are driven through the REAL entry points the app uses
 * (`window.GearLoadMap.open({ rows })` and `window.mountGearWeightWidget`), so
 * the assertion is about the served module the browser actually loads rather
 * than about a source read.
 *
 * Run: node .freebuff/gear-dw-probe.cjs    (exit 0 = all checks pass)
 * Screenshot: .freebuff/gear-dw-probe.png
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4996;

async function launchAny() {
  const tries = [];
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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Seed BEFORE app init: locale, a packed checklist, and ONE row flagged unused. */
const SEED = () => {
  try {
    window.localStorage.setItem('td_locale', 'en');
    window.localStorage.setItem('plugin_gearManager', 'true');
    window.localStorage.setItem('td_gear_checklist', JSON.stringify({
      Tent: true, Stove: true, 'Merino Base Layer': true,
    }));
    // The pack's used/unused map. Tent is the dead weight; the others are simply
    // undecided, which is what makes the "only once a row is marked" rule real.
    window.localStorage.setItem('td_gear_used_state', JSON.stringify({ Tent: false }));
  } catch (_) { return 'seed failed'; }
  return 'seeded';
};

/** The bag view as the app draws it, from an EXPLICIT population so the probe
 *  does not depend on a trip record being present in the harness. */
const OPEN_MAP = async () => {
  const opened = window.GearLoadMap.open({
    rows: [
      { name: 'Tent', cat: 'Shelter', layer: 'tent', weightG: 1200 },
      { name: 'Merino Base Layer', cat: 'Clothing', layer: 'active', weightG: 150, role: 'worn' },
    ],
  });
  await new Promise((r) => setTimeout(r, 500));
  const modeRow = () => Array.from(document.querySelectorAll('.glm-modes'))
    .filter((g) => /What to show/.test(g.getAttribute('aria-label') || '')).length;
  const chips = () => document.querySelectorAll('.glm-mode[data-mode]').length;
  const read = () => ({ modeRow: modeRow(), chips: chips() });
  const out = { opened: opened === true, viewTabs: document.querySelectorAll('[data-view-tab]').length, before: read() };
  const lay = document.querySelector('[data-view-tab="layering"]');
  if (lay) { lay.click(); await new Promise((r) => setTimeout(r, 400)); }
  out.onLayering = read();
  out.layeringBody = !!document.querySelector('.glm-lay');
  const pack = document.querySelector('[data-view-tab="pack"]');
  if (pack) { pack.click(); await new Promise((r) => setTimeout(r, 400)); }
  out.backOnPack = read();
  return out;
};

/** The Summary modal, opened by the weight card's OWN button. */
const OPEN_SUMMARY = async () => {
  window.lastApiResult = {
    totalList: [
      { name: 'Tent', category: 'Shelter', weight: 1200 },
      { name: 'Stove', category: 'Cook', weight: 300 },
      { name: 'Merino Base Layer', category: 'Clothing', weight: 150 },
    ],
  };
  const host = document.createElement('div');
  host.id = 'gwp-probe';
  host.style.cssText = 'position:fixed;left:0;top:0;width:420px;min-height:600px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  if (typeof window.mountGearWeightWidget !== 'function') return { mounted: false };
  window.mountGearWeightWidget(host, {});
  await new Promise((r) => setTimeout(r, 600));
  const btn = host.querySelector('[data-gw-summary]');
  if (!btn) return { mounted: true, button: false };
  btn.click();
  await new Promise((r) => setTimeout(r, 400));
  const ov = document.querySelector('[data-gw-summary-overlay]');
  if (!ov) return { mounted: true, button: true, overlay: false };
  const out = {
    mounted: true, button: true, overlay: true,
    boxes: Array.from(ov.querySelectorAll('.summary-metric-box'))
      .map((b) => String(b.textContent || '').replace(/\s+/g, ' ').trim()),
    unusedChips: ov.querySelectorAll('.sum-role-badge.role-unused').length,
    rows: ov.querySelectorAll('.summary-item-row').length,
  };
  out.deadWtBoxAt = out.boxes.findIndex((b) => /Dead weight/.test(b));
  out.totalBoxAt = out.boxes.findIndex((b) => /Total/.test(b));
  return out;
};

(async () => {
  const server = await startHarness();
  let browser = null;
  try {
    browser = await launchAny();
    const page = await browser.newPage();
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.GearLoadMap === 'object', null, { timeout: 30000 });

    console.log('\n1. the Pack Load Map: the mode row belongs to the BAG view');
    const m = await page.evaluate(OPEN_MAP);
    ok('the dialog opened through its real entry point', m.opened);
    ok('both view tabs are drawn', m.viewTabs === 2, m.viewTabs);
    ok('the bag view states the mode once, three chips',
      m.before.modeRow === 1 && m.before.chips === 3, JSON.stringify(m.before));
    ok('the Worn-in-body view draws the body', m.layeringBody === true);
    ok('and draws NO mode row', m.onLayering.modeRow === 0, JSON.stringify(m.onLayering));
    ok('with no mode chips either', m.onLayering.chips === 0, JSON.stringify(m.onLayering));
    ok('switching back to the bag brings it back, unchanged',
      m.backOnPack.modeRow === 1 && m.backOnPack.chips === 3, JSON.stringify(m.backOnPack));

    console.log('\n2. the Packed Items Summary: the dead weight, once a row is marked');
    const s = await page.evaluate(OPEN_SUMMARY);
    ok('the weight card mounted', s.mounted === true, JSON.stringify(s));
    ok('its Summary button exists', s.button === true);
    ok('the shared summary overlay opened', s.overlay === true);
    ok('every packed row is listed', s.rows >= 3, s.rows);
    ok('the Dead-weight box is in the ribbon', s.deadWtBoxAt >= 0, JSON.stringify(s.boxes));
    ok('and it sits before Total', s.deadWtBoxAt >= 0 && s.deadWtBoxAt < s.totalBoxAt,
      s.deadWtBoxAt + ' < ' + s.totalBoxAt);
    // The label and the value are separate spans in a COLUMN flex box, so
    // `textContent` joins them with no separator ("Dead weight1.20 kg"). Assert
    // the figure, not the spacing the layout produces.
    ok('it reports the flagged row\'s weight',
      s.deadWtBoxAt >= 0 && /1\.20\s*kg/.test(s.boxes[s.deadWtBoxAt]), s.boxes[s.deadWtBoxAt]);
    ok('and the flagged row says Unused', s.unusedChips === 1, s.unusedChips);

    await page.screenshot({ path: path.join(__dirname, 'gear-dw-probe.png'), fullPage: false });
  } catch (e) {
    ok('probe ran without throwing', false, (e && e.stack) || String(e));
  } finally {
    if (browser) await browser.close().catch(() => {});
    try { server.kill(); } catch (_) {}
  }

  let failed = 0;
  for (const c of checks) {
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  [' + c.d + ']' : ''));
    if (!c.p) failed++;
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();

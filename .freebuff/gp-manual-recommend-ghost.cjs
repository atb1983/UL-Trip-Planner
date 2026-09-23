'use strict';
/**
 * .freebuff/gp-manual-recommend-ghost.cjs — two gear-pack reports, measured on
 * the served app.
 *
 * 1. "if I'm in manual mode with 1 unpacked element, I click on 'recommend
 *    mode' I see those same elements now packed" — closed for good by two
 *    rules: Recommended is a LIST action (it writes no checklist row, no
 *    ghost, no worn state — TODO: "recommended mode must not pack items
 *    automatically"), and the list it shows comes from the FULL closet
 *    universe narrowed to the user's own rows + this trip's recommendations
 *    (TODO: "recommended mode must list ONLY the user's manual (trip) items +
 *    the recommended ones"), so neither the manual rows alone nor the whole
 *    closet is what lands on screen.
 * 2. "we need to show also <button class=gp-qa-add-new
 *    data-gp-qa-add-ghost="dad">Pack "dad" as new (not in closet)</button>
 *    when at the gp-qa-results. place it at the top" — the ghost CTA used to
 *    exist only in the no-match state.
 *
 * Run: node .freebuff/gp-manual-recommend-ghost.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4995;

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

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

const CLOSET = [
  { name: 'Puffy Jacket', category: 'Clothing', weight: 450, bestForTemp: 'cold' },
  { name: 'Rain Shell', category: 'Clothing', weight: 320, bestForTemp: 'cold' },
  { name: 'Merino Beanie', category: 'Clothing', weight: 60, bestForTemp: 'cold' },
  { name: '2P Tent', category: 'Shelter', weight: 1500, bestForTemp: 'any' },
  { name: 'Quilt 20F', category: 'Sleep', weight: 540, bestForTemp: 'cold' },
];

const SEED = `(function () {
  var ls = window.localStorage;
  ls.setItem('td_gear_closet', JSON.stringify(${JSON.stringify(CLOSET)}));
  ls.setItem('td_gear_checklist', JSON.stringify({ 'Puffy Jacket': false }));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('plugin_weather', 'true');
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', durationDays: 2, distance: 20 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  return true;
}())`;

const MOUNT = `(function () {
  // The harness has no weather key, so the card correctly FORCES manual and
  // disables the auto modes. The strategy switch is what is under test here,
  // so the key-availability probe is stubbed to "available" (the same answer a
  // configured install gives) before the mount reads it.
  if (window.PluginKeyAvailability) {
    window.PluginKeyAvailability.computeStatus = function () { return { available: true, demo: false }; };
  }
  var host = document.getElementById('gmrg-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gmrg-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:860px;z-index:1;background:#0b1220;';
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  var slot = document.createElement('div');
  slot.id = 'gmrg-slot';
  host.appendChild(slot);
  window.mountGearPackWidget(slot);
  var rows = slot.querySelectorAll('.gp-item[data-gp-item]');
  var names = [];
  for (var i = 0; i < rows.length; i++) {
    names.push(rows[i].getAttribute('data-gp-item') + (rows[i].classList.contains('packed') ? ' [packed]' : ''));
  }
  var seg = slot.querySelector('[data-gp-strategy="recommended"]');
  return {
    names: names,
    segDisabled: seg ? (seg.disabled === true || seg.getAttribute('aria-disabled') === 'true') : null,
    strategy: window.localStorage.getItem('td_gear_pack_strategy'),
    weather: (window.PluginKeyAvailability && window.PluginKeyAvailability.computeStatus)
      ? window.PluginKeyAvailability.computeStatus('weather') : null,
  };
}())`;

const CLICK_RECOMMENDED = `(function () {
  var slot = document.getElementById('gmrg-slot');
  var seg = slot.querySelector('[data-gp-strategy="recommended"]');
  if (!seg) return { error: 'no-seg' };
  seg.click();
  var rows = slot.querySelectorAll('.gp-item[data-gp-item]');
  var names = [];
  for (var i = 0; i < rows.length; i++) {
    names.push(rows[i].getAttribute('data-gp-item') + (rows[i].classList.contains('packed') ? ' [packed]' : ''));
  }
  return {
    names: names,
    strategy: window.localStorage.getItem('td_gear_pack_strategy'),
    checklist: window.localStorage.getItem('td_gear_checklist'),
  };
}())`;

/** Type into the quick-add search and read the results box. */
const typeTerm = (term) => `(function () {
  var slot = document.getElementById('gmrg-slot');
  var inp = slot.querySelector('.gp-qa-input');
  if (!inp) return { error: 'no-input' };
  inp.value = ${JSON.stringify(term)};
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  var box = slot.querySelector('.gp-qa-results');
  if (!box || box.hidden) return { error: 'no-results' };
  var kids = box.children;
  var first = kids.length ? kids[0] : null;
  var ghost = box.querySelector('[data-gp-qa-add-ghost]');
  return {
    hidden: box.hidden,
    childCount: kids.length,
    firstCls: first ? first.className : null,
    firstTag: first ? first.tagName : null,
    firstText: first ? (first.textContent || '').replace(/\\s+/g, ' ').trim() : null,
    ghostTerm: ghost ? ghost.getAttribute('data-gp-qa-add-ghost') : null,
    ghostIsFirst: !!ghost && first === ghost,
    ghostIndex: (function () {
      for (var i = 0; i < kids.length; i++) { if (kids[i] === ghost) return i; }
      return -1;
    }()),
    rowNames: (function () {
      var rows = box.querySelectorAll('.gp-qa-result');
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        var n = rows[i].querySelector('.gp-qa-name');
        out.push(n ? n.textContent : '?');
      }
      return out;
    }()),
  };
}())`;

/** Click the ghost CTA and report what the pack now holds. */
const CLICK_GHOST = `(function () {
  var slot = document.getElementById('gmrg-slot');
  var btn = slot.querySelector('.gp-qa-results [data-gp-qa-add-ghost]');
  if (!btn) return { error: 'no-ghost-btn' };
  var term = btn.getAttribute('data-gp-qa-add-ghost');
  btn.click();
  var rows = slot.querySelectorAll('.gp-item[data-gp-item]');
  var names = [];
  for (var i = 0; i < rows.length; i++) names.push(rows[i].getAttribute('data-gp-item'));
  var ghosts = window.localStorage.getItem('td_gear_ghost_packed') || window.localStorage.getItem('td_gear_packed_missing');
  return { term: term, names: names, ghosts: ghosts };
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountGearPackWidget), { timeout: 30000 });
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.evaluate(SEED);

    // ── 1. Manual → Recommended ──
    const manual = await page.evaluate(MOUNT);
    console.log('  manual:', JSON.stringify(manual));
  check(manual.names.some((n) => /Puffy Jacket/.test(n))
      && !manual.names.some((n) => /Rain Shell|Merino Beanie|2P Tent|Quilt/.test(n)),
    'manual mode lists the checklist row and no other closet item', JSON.stringify(manual.names));
    check(manual.segDisabled === false,
      'the Recommended segment is live (weather available)', JSON.stringify(manual.segDisabled));

    const rec = await page.evaluate(CLICK_RECOMMENDED);
    console.log('  recommended:', JSON.stringify(rec));
    require('fs').writeFileSync(path.join(__dirname, '.gmrg-last.json'), JSON.stringify(rec, null, 1));
    check(rec.strategy === 'recommended', 'the click persists the mode');
    check(rec.names.length > 1,
      'Recommended lists the closet beyond the 1 manual row ('
        + rec.names.length + ' rows)', JSON.stringify(rec.names));
    check(rec.names.every((n) => !/ \[packed\]$/.test(n)),
      'and it PACKS nothing — no row comes back marked packed',
      JSON.stringify(rec.names.filter((n) => / \[packed\]$/.test(n))));
    const recChecklist = JSON.parse(rec.checklist || '{}');
    check(Object.keys(recChecklist).length === 1 && recChecklist['Puffy Jacket'] === false,
      'the manual checklist is left exactly as the user left it', rec.checklist);
    check(rec.names.some((n) => /2P Tent/.test(n)),
      'a closet row the manual pack never held is now listed (rated for every band)');
    check(rec.names.every((n) => !/Rain Shell|Merino Beanie|Quilt 20F/.test(n)),
      'and the rows this mild trip does not recommend are withheld (the LIST rule)',
      JSON.stringify(rec.names));

    // ── 2. The ghost CTA leads the quick-add results ──
    const subset = await page.evaluate(typeTerm('clo'));
    console.log('  term "clo":', JSON.stringify(subset));
    check(subset.childCount > 0 && subset.rowNames.length > 0,
      'a term that matches rows offers them', JSON.stringify(subset.rowNames));
    check(subset.ghostTerm === 'clo' && subset.ghostIsFirst === true,
      'and the \"Pack \"clo\" as new (not in closet)\" button leads the list', JSON.stringify(subset));
    check(/^Pack "clo" as new \(not in closet\)$/.test(subset.firstText || ''),
      'with the exact label the user asked for', JSON.stringify(subset.firstText));

    const exact = await page.evaluate(typeTerm('Rain Shell'));
    console.log('  term "Rain Shell":', JSON.stringify(exact));
    check(exact.ghostTerm === null,
      'an exact closet item is NOT offered as a \"not in closet\" ghost', JSON.stringify(exact.ghostTerm));

    const noMatch = await page.evaluate(typeTerm('dad'));
    console.log('  term "dad":', JSON.stringify(noMatch));
    check(noMatch.ghostTerm === 'dad' && noMatch.ghostIndex === 1,
      'a no-match term still offers the ghost pack action (below its message)',
      JSON.stringify(noMatch));

    const ghostClick = await page.evaluate(CLICK_GHOST);
    console.log('  ghost click:', JSON.stringify(ghostClick));
    check(!ghostClick.error && ghostClick.names.some((n) => /dad/i.test(n)),
      'clicking it packs the typed item as a ghost (not in closet)', JSON.stringify(ghostClick));

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();

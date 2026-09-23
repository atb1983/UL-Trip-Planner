'use strict';
/**
 * .freebuff/gp-checklist-unpack.cjs — does the Gear Checklist keep showing an
 * item you added but have NOT packed?
 *
 * User report: "Gear checklist should be able to show added items but unpacked.
 * right now we are removing elements when I unpack them." Then: "double check
 * the gear checklist screen."
 *
 * The probe drives the REAL Gear Checklist modal (the full-screen Edit Pack
 * surface, opened from the shipped card's ✏️ Edit Pack action) and uses real
 * pointer clicks:
 *   1. untick a packed row  → the row must STAY, unticked, and the checklist
 *      entry must survive as `false` (not be deleted);
 *   2. add an item through the quick-add search → it must appear UNTICKED
 *      (presence, not packed state, is what lists a row in manual mode);
 *   3. untick everything → every added row must still be on the list.
 *
 * Run: node .freebuff/gp-checklist-unpack.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4994;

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

/** Two checklist entries the user ADDED and PACKED; the closet holds more. */
const SEED = `(function () {
  var ls = window.localStorage;
  var closet = [
    { name: 'Sun Hoody',   category: 'Clothing',         subcategory: 'Clothing>Active Layer', weight: 180 },
    { name: 'Puffy Jacket',category: 'Clothing',         subcategory: 'Clothing>Camp Layer',   weight: 450 },
    { name: 'Rain Shell',  category: 'Clothing',         subcategory: 'Clothing>Shell',        weight: 320 },
    { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 },
    { name: '2P Tent',     category: 'Shelter',          weight: 1800 },
    { name: 'Map + Compass', category: 'Essentials',     weight: 120 }
  ];
  ls.setItem('td_gear_closet', JSON.stringify(closet));
  // Added AND packed. The quick add writes false for a row it adds unpacked,
  // which is the state step 2 produces through the real search.
  ls.setItem('td_gear_checklist', JSON.stringify({ 'Sun Hoody': true, 'Puffy Jacket': true }));
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', isOvernight: true }));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('plugin_weather', 'false');
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  return closet.length;
}())`;

const MOUNT = `(function () {
  var host = document.getElementById('gpcu-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gpcu-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:640px;z-index:1;background:#0b1220;overflow:hidden;';
    document.body.appendChild(host);
  }
  var slot = document.createElement('div');
  slot.id = 'gpcu-slot';
  host.innerHTML = '';
  host.appendChild(slot);
  window.mountGearPackWidget(slot, { mode: 'summary', readOnly: true });
  var btn = slot.querySelector('[data-gp-action="edit-pack"]');
  if (btn) btn.click();
  return { modal: !!document.querySelector('.gp-em'), btn: !!btn };
}())`;

/** Rows in the modal's checklist, with their tick state. */
const ROWS = `(function () {
  var out = [];
  var rows = document.querySelectorAll('.gp-em-main .gp-item');
  for (var i = 0; i < rows.length; i++) {
    out.push({
      name: rows[i].getAttribute('data-gp-item'),
      ticked: rows[i].classList.contains('gp-checked'),
      hasCb: !!rows[i].querySelector('.gp-cb')
    });
  }
  var raw = window.localStorage.getItem('td_gear_checklist');
  var pair = (typeof window.gearPackChecklistProgress === 'function') ? window.gearPackChecklistProgress() : null;
  // The MANUAL-EMPTY copy ("Your pack is empty — add gear from your closet"),
  // NOT the quick-add dropdown's own "No matches found".
  var emptyCopy = document.querySelector('.gp-em-main .gp-body > .gp-empty, .gp-em-main .gp-empty:not(.gp-qa-results *)');
  var emptyTxt = emptyCopy ? emptyCopy.textContent : null;
  if (emptyTxt && emptyTxt.indexOf('Your pack is empty') === -1) emptyTxt = null;
  return { rows: out, checklist: raw ? JSON.parse(raw) : null, pair: pair,
           manualEmpty: emptyTxt };
}())`;

const clickRowCheckbox = (name) => `(function () {
  var row = document.querySelector('.gp-em-main .gp-item[data-gp-item=' + JSON.stringify(${JSON.stringify(name)}) + ']');
  if (!row) return 'no-row';
  var cb = row.querySelector('.gp-cb');
  if (!cb) return 'no-checkbox';
  cb.click();
  return 'clicked';
}())`;

const quickAdd = (name) => `(function () {
  var input = document.querySelector('.gp-em-main .gp-qa-input');
  if (!input) return 'no-input';
  input.value = ${JSON.stringify(name)};
  input.dispatchEvent(new Event('input', { bubbles: true }));
  var btns = document.querySelectorAll('.gp-em-main .gp-qa-results [data-gp-qa-add]');
  for (var i = 0; i < btns.length; i++) {
    if (btns[i].getAttribute('data-gp-qa-add') === ${JSON.stringify(name)}) { btns[i].click(); return 'clicked'; }
  }
  return 'no-add-button:' + btns.length;
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function', { timeout: 30000 });

    await page.evaluate((src) => window.eval(src), SEED);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    const mounted = await page.evaluate(MOUNT);
    check(mounted.modal && mounted.btn, 'the real Gear Checklist modal opens', JSON.stringify(mounted));
    await page.waitForFunction(() => {
      var main = document.querySelector('.gp-em-main');
      return !!(main && main.querySelector('.gp-item'));
    }, { timeout: 10000 });

    // The screen also carries the plan's derived hydration rows (hydrator AUTO
    // mode owns them; they are not checklist entries). They are reported but
    // never counted against the seeded rows.
    const MINE = ['Sun Hoody', 'Puffy Jacket', 'Stove + Pot'];
    const mine = (read) => read.rows.filter((r) => MINE.indexOf(r.name) !== -1);
    const derived = (read) => read.rows.filter((r) => MINE.indexOf(r.name) === -1).map((r) => r.name);
    const manualEmpty = (read) => read.rows.length > 0 && !!read.manualEmpty;

    const base = await page.evaluate(ROWS);
    console.log('\n  baseline seeded rows:', JSON.stringify(mine(base)));
    console.log('  baseline plan rows:  ', JSON.stringify(derived(base)));
    check(mine(base).length === 2 && mine(base).every((r) => r.ticked),
      'baseline: the two added+packed items render ticked', JSON.stringify(mine(base)));
    check(base.pair && base.pair.packed === 2 && base.pair.total === 2,
      'baseline: the checklist pair is 2/2', JSON.stringify(base.pair));

    // ── 1. UNTICK a row: it must stay, unpacked ──
    const clicked = await page.evaluate(clickRowCheckbox('Sun Hoody'));
    check(clicked === 'clicked', 'the Sun Hoody checkbox is clickable', clicked);
    await page.waitForTimeout(400);
    const afterUnpack = await page.evaluate(ROWS);
    console.log('  after untick:', JSON.stringify(afterUnpack.rows));
    console.log('  checklist:', JSON.stringify(afterUnpack.checklist), ' pair:', JSON.stringify(afterUnpack.pair));

    const hoody = mine(afterUnpack).filter((r) => r.name === 'Sun Hoody')[0];
    const puffy = mine(afterUnpack).filter((r) => r.name === 'Puffy Jacket')[0];
    check(!!hoody, 'the unticked row is STILL on the checklist (not removed)',
      JSON.stringify(mine(afterUnpack).map((r) => r.name)));
    check(!!hoody && hoody.ticked === false, 'and it renders UNTICKED', JSON.stringify(hoody));
    check(!!hoody && hoody.hasCb, 'and it is still tickable (its checkbox survived)');
    check(mine(afterUnpack).length === 2 && afterUnpack.rows.length === base.rows.length,
      'the list still holds both added items (and no other row moved)',
      'seeded=' + mine(afterUnpack).length + ' total=' + afterUnpack.rows.length);
    check(!!puffy && puffy.ticked === true, 'the other row is untouched', JSON.stringify(puffy));
    check(afterUnpack.checklist && afterUnpack.checklist['Sun Hoody'] === false,
      'the checklist ENTRY survives as false (an unpack is not a delete)',
      JSON.stringify(afterUnpack.checklist));
    check(afterUnpack.pair && afterUnpack.pair.packed === 1 && afterUnpack.pair.total === 2,
      'the pair follows the tick (1/2)', JSON.stringify(afterUnpack.pair));
    check(!manualEmpty(afterUnpack), 'the empty-pack copy does NOT replace the list',
      String(afterUnpack.manualEmpty));

    // ── 2. ADD an item: it must appear UNTICKED ──
    const added = await page.evaluate(quickAdd('Stove + Pot'));
    check(added === 'clicked', 'the quick-add search adds a closet item', added);
    await page.waitForTimeout(400);
    const afterAdd = await page.evaluate(ROWS);
    console.log('  after add:', JSON.stringify(mine(afterAdd)));
    const stove = mine(afterAdd).filter((r) => r.name === 'Stove + Pot')[0];
    check(!!stove && stove.ticked === false,
      'the ADDED row appears immediately, unticked (adding is not packing)', JSON.stringify(stove));
    check(mine(afterAdd).length === 3, 'the added row joins the two existing rows',
      JSON.stringify(mine(afterAdd).map((r) => r.name)));
    check(afterAdd.checklist && afterAdd.checklist['Stove + Pot'] === false,
      'the added row is stored as present-but-unpacked',
      JSON.stringify(afterAdd.checklist));
    check(afterAdd.pair && afterAdd.pair.packed === 1 && afterAdd.pair.total === 3,
      'the pair counts the added item as an entry (1/3)', JSON.stringify(afterAdd.pair));

    // ── 3. UNTICK EVERYTHING: the added items must remain on the list ──
    await page.evaluate(clickRowCheckbox('Puffy Jacket'));
    await page.waitForTimeout(400);
    const nonePacked = await page.evaluate(ROWS);
    console.log('\n  nothing packed:', JSON.stringify(mine(nonePacked)));
    check(mine(nonePacked).length === 3 && mine(nonePacked).every((r) => r.ticked === false),
      'with NOTHING packed, every added item is still listed (and unticked)',
      JSON.stringify(mine(nonePacked)));
    check(nonePacked.pair && nonePacked.pair.packed === 0 && nonePacked.pair.total === 3,
      'the pair reads 0/3 (not a vacant 0/0)', JSON.stringify(nonePacked.pair));
    check(!manualEmpty(nonePacked),
      'an unpacked (but non-empty) checklist is not "empty"', String(nonePacked.manualEmpty));

    // Re-ticking from that state must work (the rows are live, not stale).
    await page.evaluate(clickRowCheckbox('Sun Hoody'));
    await page.waitForTimeout(400);
    const rePacked = await page.evaluate(ROWS);
    const hoody2 = mine(rePacked).filter((r) => r.name === 'Sun Hoody')[0];
    check(!!hoody2 && hoody2.ticked === true, 're-ticking an unpacked row works',
      JSON.stringify(mine(rePacked)));

    // The checklist survives a REOPEN (the entry, not just the DOM).
    await page.evaluate(() => { var c = document.querySelector('.gp-em [data-gp-em-close]'); if (c) c.click(); });
    await page.waitForTimeout(200);
    await page.evaluate(MOUNT);
    await page.waitForFunction(() => {
      var main = document.querySelector('.gp-em-main');
      return !!(main && main.querySelector('.gp-item'));
    }, { timeout: 10000 });
    const reopened = await page.evaluate(ROWS);
    console.log('\n  reopened:', JSON.stringify(mine(reopened)));
    check(mine(reopened).length === 3, 'a reopened checklist still lists all three added items (1 packed, 2 not)',
      JSON.stringify(mine(reopened)));
    check(mine(reopened).filter((r) => r.ticked).length === 1,
      'and keeps their individual tick states', JSON.stringify(mine(reopened)));

    check(errors.length === 0, 'no page errors during the run', errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
})();

'use strict';
/**
 * .freebuff/gp-empty-and-actions.cjs — two gear-card polish items, measured on
 * the served app.
 *
 * 1. User request: clicking
 *      <div class="gp-empty">Your pack is empty — add gear from your closet.</div>
 *    should show the gear closet search (the .gp-quick-add-bar) by scrolling to
 *    and highlighting that bar — "similar to what we do when we click on
 *    <span class="gp-add-icon" data-gp-focus-qa>. The message is now a real
 *    <button data-gp-qa-empty> riding the SAME seam as the group ✚
 *    (_focusQuickAdd: scroll → focus → flash).
 * 2. Todo item: disable `.gw-pp-actions` while the gear checklist is empty.
 *
 * The probe mounts BOTH shipped cards in a real scroll container, drives real
 * clicks, and reads focus + scroll + the flash class off the live DOM.
 *
 * Run: node .freebuff/gp-empty-and-actions.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4999;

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
  { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
  { name: '2P Tent', category: 'Shelter', weight: 1800 },
  { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 },
];

/** Seed: MANUAL mode + an empty checklist (the message's state). A closet is
 *  present, so the only thing missing is the pack itself. */
const SEED_EMPTY = (withEntry) => `(function () {
  var ls = window.localStorage;
  ls.setItem('td_gear_closet', JSON.stringify(${JSON.stringify(CLOSET)}));
  if (${withEntry ? 'true' : 'false'}) ls.setItem('td_gear_checklist', JSON.stringify({ 'Sun Hoody': false }));
  else ls.removeItem('td_gear_checklist');
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', durationDays: 1 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  return true;
}())`;

/** Mount the shipped Gear Pack card inside a short scroller, so the quick-add
 *  bar can be scrolled OUT of view and the click has something to fix. */
const MOUNT_PACK = `(function () {
  var host = document.getElementById('gpea-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gpea-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:760px;z-index:1;background:#0b1220;';
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  var scroller = document.createElement('div');
  scroller.id = 'gpea-scroller';
  scroller.style.cssText = 'height:420px;overflow-y:auto;';
  var slot = document.createElement('div');
  slot.id = 'gpea-slot';
  scroller.appendChild(slot);
  // Spacer BELOW the card, so scrolling down pushes the bar off the top.
  var spacer = document.createElement('div');
  spacer.style.cssText = 'height:1200px;';
  scroller.appendChild(spacer);
  host.appendChild(scroller);
  window.mountGearPackWidget(slot);
  var btn = slot.querySelector('[data-gp-qa-empty]');
  if (!btn) return { error: 'no-empty-message', html: slot.innerHTML.slice(0, 200) };
  scroller.scrollTop = scroller.scrollHeight;
  var br = document.querySelector('#gpea-slot .gp-quick-add-bar').getBoundingClientRect();
  var sr = scroller.getBoundingClientRect();
  return {
    btn: !!btn, tag: btn.tagName, cls: btn.className,
    text: (btn.textContent || '').replace(/\\s+/g, ' ').trim(),
    aria: btn.getAttribute('aria-label'),
    scrollBefore: Math.round(scroller.scrollTop),
    barTop: Math.round(br.top), barBottom: Math.round(br.bottom),
    scrollerTop: Math.round(sr.top), scrollerBottom: Math.round(sr.bottom),
    // Off-screen is off-screen in either direction: the bar sits ABOVE the
    // scroller once it is scrolled to the bottom.
    barVisibleBefore: br.bottom > sr.top && br.top < sr.bottom,
  };
}())`;

/** A real click on the message, then read focus + flash + scroll. */
const CLICK_EMPTY = `(function () {
  var btn = document.querySelector('#gpea-slot [data-gp-qa-empty]');
  if (!btn) return { error: 'no-empty-message' };
  var scroller = document.getElementById('gpea-scroller');
  var before = scroller.scrollTop;
  btn.click();
  var bar = document.querySelector('#gpea-slot .gp-quick-add-bar');
  var inp = document.querySelector('#gpea-slot .gp-qa-input');
  var r = bar.getBoundingClientRect();
  var sr = scroller.getBoundingClientRect();
  return {
    flashed: bar.classList.contains('gp-qa-flash'),
    focused: document.activeElement === inp,
    inputValue: inp.value,
    scrolled: Math.round(before) !== Math.round(scroller.scrollTop),
    scrollBefore: Math.round(before), scrollAfter: Math.round(scroller.scrollTop),
    barVisible: r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1,
    pillHidden: (function () { var p = document.querySelector('#gpea-slot .gp-qa-pill'); return !p || p.hidden; })(),
  };
}())`;

const FLASH_CLEARED = `(function () {
  var bar = document.querySelector('#gpea-slot .gp-quick-add-bar');
  return { flashed: bar ? bar.classList.contains('gp-qa-flash') : null };
}())`;

/** The same seam from the group ✚ (data-gp-focus-qa), for parity. */
const CLICK_ADD_ICON = `(function () {
  var icon = document.querySelector('#gpea-slot .gp-add-icon[data-gp-focus-qa]');
  if (!icon) return { error: 'no-add-icon' };
  icon.click();
  var bar = document.querySelector('#gpea-slot .gp-quick-add-bar');
  return { flashed: bar.classList.contains('gp-qa-flash'),
           focused: document.activeElement === document.querySelector('#gpea-slot .gp-qa-input') };
}())`;

/** The Gear Weight card's action row. */
const MOUNT_WEIGHT = `(function () {
  var host = document.getElementById('gpea-weight-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gpea-weight-host';
    host.style.cssText = 'position:fixed;left:0;top:600px;width:760px;z-index:1;background:#0b1220;';
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  var slot = document.createElement('div');
  slot.id = 'gpea-weight-slot';
  host.appendChild(slot);
  window.mountGearWeightWidget(slot);
  return true;
}())`;

const READ_ACTIONS = `(function () {
  var group = document.querySelector('#gpea-weight-slot .gw-pp-actions');
  if (!group) return { error: 'no-actions' };
  var btns = group.querySelectorAll('.gw-pack-btn');
  var out = [];
  for (var i = 0; i < btns.length; i++) {
    out.push({ label: (btns[i].textContent || '').replace(/\\s+/g, ' ').trim(),
               disabled: btns[i].disabled === true,
               aria: btns[i].getAttribute('aria-disabled') });
  }
  return {
    cls: group.className,
    title: group.getAttribute('title'),
    opacity: window.getComputedStyle(group).opacity,
    buttons: out,
    status: (function () { var s = document.querySelector('#gpea-weight-slot .gw-pp-status'); return s ? (s.textContent || '').replace(/\\s+/g, ' ').trim() : null; })(),
  };
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountGearPackWidget && window.mountGearWeightWidget), { timeout: 30000 });
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    // ── 1. The empty pack message → the gear search ──
    await page.evaluate(SEED_EMPTY(false));
    const mounted = await page.evaluate(MOUNT_PACK);
    console.log('  message:', JSON.stringify(mounted));
    check(!mounted.error && mounted.tag === 'BUTTON',
      'the empty pack message is a real <button> (keyboard-operable)', JSON.stringify(mounted));
    check(!mounted.error && !!(mounted.aria && mounted.aria.indexOf('Search your closet') !== -1),
      'and names the action in its accessible label');
    check(!mounted.error && mounted.barVisibleBefore === false,
      'precondition: the quick-add bar starts scrolled out of view (bar '
        + mounted.barTop + '–' + mounted.barBottom + ', scroller '
        + mounted.scrollerTop + '–' + mounted.scrollerBottom + ')');

    const clicked = await page.evaluate(CLICK_EMPTY);
    console.log('  after click:', JSON.stringify(clicked));
    check(clicked.flashed === true, 'clicking it flashes the quick-add bar');
    check(clicked.focused === true, 'and focuses its search input');
    check(clicked.pillHidden === true, 'with no category pill left over (a pristine search)');

    await page.waitForTimeout(1700);
    const cleared = await page.evaluate(FLASH_CLEARED);
    check(cleared.flashed === false, 'the flash clears itself (it is a pulse, not a state)');

    // Parity: the group ✚ goes to the same place the same way.
    const iconClick = await page.evaluate(CLICK_ADD_ICON);
    console.log('  add-icon click:', JSON.stringify(iconClick));
    check(iconClick.flashed === true && iconClick.focused === true,
      'the group ✚ (data-gp-focus-qa) still lands the same way — one seam, two affordances');

    // ── 2. The weight card's actions while the checklist is empty ──
    await page.evaluate(MOUNT_WEIGHT);
    const emptyActions = await page.evaluate(READ_ACTIONS);
    console.log('  empty checklist actions:', JSON.stringify(emptyActions));
    check(!emptyActions.error && emptyActions.buttons.length === 3,
      'the weight card paints its three actions');
    check(emptyActions.buttons.every((b) => b.disabled === true) && emptyActions.buttons.every((b) => b.aria === 'true'),
      'an empty checklist disables all three (real disabled + aria-disabled)');
    check(emptyActions.cls.indexOf('is-disabled') !== -1 && emptyActions.opacity !== '1',
      'and the group states the disabled look (opacity ' + emptyActions.opacity + ')');
    check(!!emptyActions.title && emptyActions.title.indexOf('Edit Pack') !== -1,
      'the group says what would enable them (got "' + emptyActions.title + '")');
    check(!!emptyActions.status && emptyActions.status.indexOf('No items in your checklist') !== -1,
      'the progress row names the same missing subject (got "' + emptyActions.status + '")');

    // One checklist entry (nothing packed yet) → the actions must be live:
    // that is exactly the state Pack All exists for.
    await page.evaluate(SEED_EMPTY(true));
    await page.evaluate(MOUNT_WEIGHT);
    const withEntry = await page.evaluate(READ_ACTIONS);
    console.log('  one entry actions:', JSON.stringify(withEntry));
    check(withEntry.buttons.every((b) => b.disabled === false),
      'one checklist entry leaves them clickable (Pack All has a subject again)');
    check(withEntry.cls.indexOf('is-disabled') === -1 && withEntry.opacity === '1',
      'and the group drops the disabled look');

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();

'use strict';
/**
 * .freebuff/pitch-camp-checklist-all.cjs — EVERY copy of the Pitch "Camp
 * Checklist" button in the served app, clicked for real.
 *
 * Why this exists: .freebuff/pitch-camp-checklist.cjs passes 13/13, but it only
 * covers the isolated mount, `#slot-pitch-at` and the full panel. The user
 * still reports the button "not working", and the Pitch widget is rendered in
 * more than one place (the Active Trip canvas AND the dashboard's own grid, plus
 * the full panel). A surface that was never probed is exactly where an
 * unfixed cause can hide.
 *
 * For EVERY `#pwBtnCampChecklist` in the document this reports: where it lives
 * (ancestor chain), whether it has a box, what the pointer actually hits at its
 * centre (an ancestor with a stopPropagation handler, or an overlay, is the
 * classic cause of a button that is present, visible and inert), whether the
 * slot that owns it has a delegated click listener bound, and then a REAL
 * (trusted) mouse click with the resulting modal state.
 *
 * Run: node .freebuff/pitch-camp-checklist-all.cjs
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

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

// Inventory every copy of the button and describe the chain it sits in.
const INVENTORY = `(function () {
  var out = [];
  var nodes = document.querySelectorAll('#pwBtnCampChecklist');
  for (var i = 0; i < nodes.length; i++) {
    var b = nodes[i];
    var r = b.getBoundingClientRect();
    var chain = [];
    for (var n = b; n && n !== document.body && chain.length < 8; n = n.parentElement) {
      var id = n.id ? '#' + n.id : '';
      var cls = (n.className && typeof n.className === 'string')
        ? '.' + n.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
      chain.push((n.tagName || '?').toLowerCase() + (id || '') + (cls || ''));
    }
    // The slot that owns the button, and whether IT has a click listener.
    var slot = b.closest('[id^="slot-"], .widget-slot, .ov-card, .at-card') || b.parentElement;
    var cs = window.getComputedStyle(b);
    // What the pointer hits at the button's centre.
    var hit = null;
    if (r.width > 0 && r.height > 0) {
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var el = document.elementFromPoint(cx, cy);
      hit = el ? (el.tagName || '?').toLowerCase() + (el.id ? '#' + el.id : '')
        + (el.className && typeof el.className === 'string'
          ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') : null;
    }
    out.push({
      index: i,
      chain: chain,
      slotId: slot ? slot.id : null,
      slotBound: slot ? !!slot._pwClickBound : null,
      box: [Math.round(r.width), Math.round(r.height)],
      display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
      inViewport: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight,
      hitAtCentre: hit,
      hitIsButtonOrChild: !!(hit && (b.id === (hit.split('#')[1] || '').split('.')[0] || b.contains(
        (function () { try { return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); } catch (e) { return null; } })() || b)))
    });
  }
  return out;
})()`;

async function clickCopy(page, index) {
  const pre = await page.evaluate(`(function () {
    document.querySelectorAll('#cc-modal-container').forEach(function (n) { n.remove(); });
    return true;
  }())`);
  if (!pre) return { error: 'cleanup failed' };
  const btn = page.locator('#pwBtnCampChecklist').nth(index);
  let box = null;
  try { box = await btn.boundingBox(); } catch (e) { box = null; }
  if (!box || box.width === 0 || box.height === 0) {
    return { clicked: false, why: 'no box (the surface is collapsed / display:none)' };
  }
  // A REAL trusted click: a handler gating on isTrusted, or a document-level
  // dismissal reacting to a real interaction, only shows up here.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(250);
  return await page.evaluate(`(function () {
    var box = document.getElementById('cc-modal-container');
    if (!box) return { opened: false, containers: 0 };
    var backdrop = box.querySelector('#cc-modal-backdrop');
    var cs = backdrop ? window.getComputedStyle(backdrop) : null;
    var r = backdrop ? backdrop.getBoundingClientRect() : null;
    var mr = box.querySelector('.cc-modal');
    var mr2 = mr ? mr.getBoundingClientRect() : null;
    var rows = box.querySelectorAll('.cc-row').length;
    var hitDescr = null;
    if (mr2 && mr2.width) {
      var el = document.elementFromPoint(mr2.left + mr2.width / 2, mr2.top + Math.min(40, mr2.height / 2));
      hitDescr = el ? (el.tagName || '?').toLowerCase() + '.' + String(el.className || '').split(' ')[0] : null;
    }
    return { opened: true, containers: document.querySelectorAll('#cc-modal-container').length,
             display: cs ? cs.display : null, position: cs ? cs.position : null, zIndex: cs ? cs.zIndex : null,
             backdropBox: r ? [Math.round(r.width), Math.round(r.height)] : null,
             modalBox: mr2 ? [Math.round(mr2.width), Math.round(mr2.height)] : null,
             rows: rows, hitAtModal: hitDescr };
  }())`);
}

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountPitchWidget && window.mountPitchFull), { timeout: 30000 });
    // The boot loader is not this probe's subject (it is 10000, above the
    // widget dialog band, and covers the page until boot settles).
    await page.evaluate(() => {
      const l = document.getElementById('loader');
      if (l) { l.classList.add('hidden'); l.style.display = 'none'; }
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    // Mount EVERY surface the Pitch widget appears on, so the inventory below
    // is the whole app and not just whichever one booted first.
    await page.evaluate(`(function () {
      // 1. The Active Trip canvas slot.
      try { window.globalMountActiveTripView && window.globalMountActiveTripView(document.body); } catch (e) {}
      // 2. The dashboard grid slot, if the shell exposes one.
      try {
        var s = document.getElementById('slot-pitch');
        if (s && window.mountPitchWidget && !s.querySelector('#pwBtnCampChecklist')) window.mountPitchWidget(s, {});
      } catch (e) {}
      // 3. The full panel.
      try {
        if (!document.getElementById('pcc-full-host')) {
          var home = document.createElement('div');
          home.id = 'pcc-full-host';
          document.body.appendChild(home);
        }
        window.mountPitchFull(document.getElementById('pcc-full-host'), {});
      } catch (e) {}
      return true;
    }())`);
    await page.waitForTimeout(400);

    const inv = await page.evaluate(INVENTORY);
    console.log('\n  inventory: ' + inv.length + ' copy/copies of #pwBtnCampChecklist in the document');
    for (const it of inv) {
      console.log('   #' + it.index + ' slot=' + it.slotId + ' bound=' + it.slotBound
        + ' box=' + JSON.stringify(it.box) + ' display=' + it.display
        + ' hit@centre=' + it.hitAtCentre);
      console.log('        chain: ' + it.chain.join(' < '));
    }
    check(inv.length > 0, 'at least one Camp Checklist button exists in the app', String(inv.length));

    for (const it of inv) {
      const res = await clickCopy(page, it.index);
      console.log('  click #' + it.index + ' (slot ' + it.slotId + '):', JSON.stringify(res));
      check(res.opened === true,
        'copy #' + it.index + ' in ' + it.slotId + ' opens the dialog on a REAL click', JSON.stringify(res));
      if (res.opened) {
        check(res.display === 'flex' && res.position === 'fixed',
          '  …and it is a styled fixed overlay', JSON.stringify(res));
        check(res.rows > 0, '  …listing its checklist rows', String(res.rows));
        check(/^cc-/.test(String(res.hitAtModal)),
          '  …and the modal is what the pointer hits', String(res.hitAtModal));
        check(res.containers === 1, '  …as exactly ONE dialog', String(res.containers));
      }
      await page.evaluate(`document.querySelectorAll('#cc-modal-container').forEach(function (n) { n.remove(); });`);
    }
    console.log('  page errors:', JSON.stringify(errors.slice(0, 4)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('probe failed:', e && e.message); process.exit(2); });

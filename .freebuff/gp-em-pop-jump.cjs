'use strict';
/**
 * .freebuff/gp-em-pop-jump.cjs — the Edit-Pack detail popover vs. the modal's
 * scroll view, measured on the served app.
 *
 * User report: "when hovering or clicking on the ... element on a class=gp-item
 * we show <div class="gp-detail-pop detail-hover gid-pop" style="inset: ...">.
 * However, this makes the show modal view or the class=gp-em-main to 'jump',
 * the scrollview gets a bit crazy. I think the issue is because we have 2
 * containers, class=gp-em-main and at-card widget gp-card."
 *
 * The popover is opened by adding .gp-pop-open to every shell on the way up,
 * and that rule sets `overflow: visible !important` on .gp-em-body — the
 * modal's ONE scroll container (.freebuff/gp-em-single-scroll.cjs). An element
 * with overflow:visible has no scrolling box, so its scroll position is
 * destroyed: the checklist jumps to the top and the rows past the viewport
 * become unreachable.
 *
 * Run: node .freebuff/gp-em-pop-jump.cjs    (exit 0 = all checks pass)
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

const NAMES = ['Sun Hoody', '2P Tent', 'Stove + Pot', 'Sleeping Bag', 'Trekking Poles',
  'Rain Shell', 'Headlamp', 'Water Filter', 'First Aid Kit', 'Trail Snacks',
  'Camp Shoes', 'Beanie'];
const CLOSET = NAMES.map((n, i) => ({ name: n, category: 'Clothing', weight: 200 + i * 10 }));
const CHECKLIST = {};
NAMES.forEach((n, i) => { CHECKLIST[n] = i < 2; });

const SEED = `(function () {
  var ls = window.localStorage;
  ls.setItem('td_gear_closet', JSON.stringify(${JSON.stringify(CLOSET)}));
  ls.setItem('td_gear_checklist', JSON.stringify(${JSON.stringify(CHECKLIST)}));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', durationDays: 1, distance: 12 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  return true;
}())`;

const MOUNT_AND_OPEN = `(function () {
  var host = document.getElementById('gpej-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gpej-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:700px;z-index:1;background:#0b1220;';
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  var slot = document.createElement('div');
  slot.id = 'gpej-slot';
  host.appendChild(slot);
  window.mountGearPackWidget(slot);
  var ok = window.gearPackOpenEditModal(slot, { showConfirm: true, compact: true });
  var rows = document.querySelectorAll('.gp-em-main .gp-item');
  return { ok: ok, rows: rows.length,
           segs: document.querySelectorAll('.gp-em-seg-btn').length };
}())`;

/** Scroll the modal body, then open a row's popover and read the scroll. */
const OPEN_POP = `(function () {
  var body = document.querySelector('.gp-em-body');
  var rows = document.querySelectorAll('.gp-em-main .gp-item');
  if (!body || rows.length < 4) return { error: 'no-body-or-rows', rows: rows.length };
  body.scrollTop = 160;
  var row = rows[Math.min(4, rows.length - 1)];
  var btn = row.querySelector('[data-gp-detail]');
  if (!btn) return { error: 'no-detail-btn' };
  var before = {
    scrollTop: Math.round(body.scrollTop),
    scrollHeight: body.scrollHeight, clientHeight: body.clientHeight,
    overflowY: window.getComputedStyle(body).overflowY,
    bodyH: Math.round(body.getBoundingClientRect().height),
  };
  var rr = row.getBoundingClientRect();
  // Which ancestor would the open-time flip pick as the clip box?
  var clipChain = [];
  var node = row.parentNode, guard = 0;
  while (node && node.nodeType === 1 && guard < 20) {
    guard++;
    var cs = window.getComputedStyle(node);
    clipChain.push(((node.className || node.tagName) + '').slice(0, 40) + ' ovY=' + cs.overflowY
      + ' bottom=' + Math.round(node.getBoundingClientRect().bottom));
    if (node === document.body) break;
    node = node.parentNode;
  }
  btn.click();
  var pop = document.querySelector('.gp-em-main .gp-item.popover-open .gp-detail-pop');
  var br = body.getBoundingClientRect();
  var pr = pop ? pop.getBoundingClientRect() : null;
  var after = {
    scrollTop: Math.round(body.scrollTop),
    scrollHeight: body.scrollHeight, clientHeight: body.clientHeight,
    overflowY: window.getComputedStyle(body).overflowY,
    bodyH: Math.round(body.getBoundingClientRect().height),
    popOpen: !!pop, popVisible: !!(pop && window.getComputedStyle(pop).display !== 'none'),
    popH: pr ? Math.round(pr.height) : null,
    popTop: pr ? Math.round(pr.top) : null,
    popBottom: pr ? Math.round(pr.bottom) : null,
    popInlineTop: pop ? pop.style.top : null,
    popInlineBottom: pop ? pop.style.bottom : null,
    rowTop: Math.round(rr.top), rowBottom: Math.round(rr.bottom),
    clipChain: clipChain,
    popOffsetH: pop ? pop.offsetHeight : null,
    rowBottomLeft: Math.round((window.innerHeight - rr.bottom) * 100) / 100,
    vpH: window.innerHeight,
    bodyBottom: Math.round(br.bottom),
    // Can the user still scroll the checklist?
    canScroll: body.scrollHeight > body.clientHeight + 1,
    shellOverflow: (function () {
      var main = document.querySelector('.gp-em-main');
      return { body: window.getComputedStyle(body).overflowY,
               main: main ? window.getComputedStyle(main).overflowY : null,
               bodyCls: body.className, mainCls: main ? main.className : null };
    }()),
  };
  return { before: before, after: after };
}())`;

/** With the body scrolled, does assigning scrollTop really move it? */
const SCROLL_ATTEMPT = `(function () {
  var body = document.querySelector('.gp-em-body');
  var before = body.scrollTop;
  body.scrollTop = 300;
  var after = body.scrollTop;
  return { overflowY: window.getComputedStyle(body).overflowY, before: Math.round(before), after: Math.round(after) };
}())`;

/** Closing the popover must hand the scroll view back untouched. */
const CLOSE_POP = `(function () {
  var body = document.querySelector('.gp-em-body');
  var closer = document.querySelector('.gp-em-main .gp-item.popover-open [data-gp-detail-close]');
  if (closer) closer.click();
  else {
    var row = document.querySelector('.gp-em-main .gp-item.popover-open');
    if (row) row.classList.remove('popover-open');
  }
  var anyOpen = document.querySelectorAll('.gp-em-main .gp-item.popover-open').length;
  return { scrollTop: Math.round(body.scrollTop), anyOpen: anyOpen,
           overflowY: window.getComputedStyle(body).overflowY,
           cls: body.className };
}())`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.mountGearPackWidget && window.gearPackOpenEditModal), { timeout: 30000 });
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.evaluate(SEED);

    const opened = await page.evaluate(MOUNT_AND_OPEN);
    console.log('  modal:', JSON.stringify(opened));
    check(opened.ok === true && opened.rows > 5, 'the Edit Pack modal mounts with checklist rows', JSON.stringify(opened));

    const r = await page.evaluate(OPEN_POP);
    if (r.error) { check(false, 'popover probe ran', JSON.stringify(r)); }
    else {
      console.log('  before:', JSON.stringify(r.before));
      console.log('  after: ', JSON.stringify(r.after));
      check(r.before.scrollTop === 160 && r.before.overflowY === 'auto',
        'precondition: the modal body scrolls and starts at scrollTop ' + r.before.scrollTop);
      check(r.after.popOpen === true && r.after.popVisible === true,
        'the popover opens on the row');
      check(r.after.scrollTop === r.before.scrollTop,
        'the scroll position SURVIVES the popover (was ' + r.before.scrollTop + ', now ' + r.after.scrollTop + ')');
      check(r.after.overflowY === 'auto',
        'the modal keeps its scrolling box (overflow-y ' + r.after.overflowY + ')');
      check(r.after.canScroll === true,
        'and the checklist is still scrollable with the popover open');
      check(r.after.popBottom <= r.after.bodyBottom + 1,
        'the popover is fully inside the modal body (pop ' + r.after.popTop + '–' + r.after.popBottom
          + ', body ends ' + r.after.bodyBottom + ', row ' + r.after.rowTop + '–' + r.after.rowBottom
          + ', inline top ' + r.after.popInlineTop + ' / bottom ' + r.after.popInlineBottom + ')');
      check(r.after.bodyH === r.before.bodyH,
        'the body box does not resize (' + r.before.bodyH + ' → ' + r.after.bodyH + ')');
    }

    const scrollAttempt = await page.evaluate(SCROLL_ATTEMPT);
    console.log('  scroll attempt:', JSON.stringify(scrollAttempt));
    check(scrollAttempt.after === 300,
      'the user can still scroll the checklist while the popover is open (scrollTop → ' + scrollAttempt.after + ')');

    const closed = await page.evaluate(CLOSE_POP);
    console.log('  closed:', JSON.stringify(closed));
    check(closed.anyOpen === 0 && closed.overflowY === 'auto',
      'closing the popover hands the scrolling box back', JSON.stringify(closed));
    check(closed.scrollTop === 300,
      'closing the popover leaves the scroll view exactly where it was', JSON.stringify(closed));

    // The full-panel consumer of the same popover: its body's ancestor chain
    // says which shells are scroll containers (removing the class from a
    // NON-scrolling shell is free; from a scrolling one it is this bug).
    const chain = await page.evaluate(`(function () {
      var host = document.createElement('div');
      host.id = 'gpej-full-host';
      document.body.appendChild(host);
      window.mountGearPackFull(host, {});
      var body = document.querySelector('#at-insp-gear-pack-body');
      if (!body) return null;
      var out = [];
      var n = body;
      var guard = 0;
      while (n && guard < 20) {
        guard++;
        if (n.nodeType === 1) {
          var cs = window.getComputedStyle(n);
          out.push(((n.className || n.tagName) + '').slice(0, 46) + ' | overflow-y:' + cs.overflowY
            + ' | scrollable:' + (n.scrollHeight > n.clientHeight + 1));
        }
        if (n === document.body) break;
        n = n.parentNode;
      }
      return out;
    }())`);
    console.log('  full-panel chain:\n    ' + (chain || []).join('\n    '));

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();

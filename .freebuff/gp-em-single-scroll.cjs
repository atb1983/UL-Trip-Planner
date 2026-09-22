'use strict';
/**
 * .freebuff/gp-em-single-scroll.cjs — does the Gear Checklist (Edit Pack modal)
 * scroll as ONE surface?
 *
 * User report: "Gear Checklist we have 2 columns, 1 with the main gear checklist
 * and a sidebar column with its own individual scroll. we need only 1 scroll for
 * the whole view."
 *
 * The probe drives the REAL widget: it mounts the shipped summary card into a
 * host, opens the REAL Edit Pack modal from its ✏️ Edit Pack action, then
 * enumerates every scroll container inside the modal by MEASUREMENT (computed
 * overflowY + scrollHeight > clientHeight), proves the body is the only one,
 * and proves the two columns move TOGETHER when it scrolls.
 *
 * Run: node .freebuff/gp-em-single-scroll.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;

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

/** A closet long enough that the modal's content overflows one screen. */
const SEED = `(function () {
  var ls = window.localStorage;
  var cats = [
    ['Clothing', 'Clothing>Active Layer'], ['Clothing', 'Clothing>Bottoms'],
    ['Clothing', 'Clothing>Camp Layer'], ['Cook & Hydration', ''],
    ['Shelter', ''], ['Essentials', ''], ['Navigation', ''], ['Sleep', '']
  ];
  var closet = [];
  for (var i = 1; i <= 40; i++) {
    var c = cats[i % cats.length];
    closet.push({ name: 'Gear Item ' + i, category: c[0], subcategory: c[1], weight: 100 + i * 7 });
  }
  var packed = {};
  for (var p = 0; p < closet.length; p++) packed[closet[p].name] = true;
  ls.setItem('td_gear_closet', JSON.stringify(closet));
  ls.setItem('td_gear_checklist', JSON.stringify(packed));
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', isOvernight: true }));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('plugin_weather', 'false');
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  return closet.length;
}())`;

const MOUNT = `(function () {
  var host = document.getElementById('gpss-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gpss-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:700px;z-index:1;background:#0b1220;overflow:hidden;';
    document.body.appendChild(host);
  }
  var slot = document.createElement('div');
  slot.id = 'gpss-slot';
  host.innerHTML = '';
  host.appendChild(slot);
  window.mountGearPackWidget(slot, { mode: 'summary', readOnly: true });
  var btn = slot.querySelector('[data-gp-action="edit-pack"]');
  if (btn) btn.click();
  var ov = document.querySelector('.gp-em');
  return { card: !!slot.querySelector('.gp-card'), btn: !!btn, modal: !!ov };
}())`;

/**
 * Every scrolling box inside the modal, NAMED by measurement: a container
 * (overflowY auto/scroll/overlay) whose content is taller than its client box.
 */
const SCAN = `(function () {
  var ov = document.querySelector('.gp-em');
  if (!ov) return { error: 'no modal' };
  var name = function (el) {
    if (!el) return 'none';
    if (el === ov) return '.gp-em';
    var cls = String(el.className || '').split(' ').filter(Boolean)[0];
    return cls ? '.' + cls : (el.tagName || '?');
  };
  var all = [ov].concat(Array.prototype.slice.call(ov.querySelectorAll('*')));
  var scrollers = [];
  var clipped = [];
  var visibleOverflow = [];
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    var cs = getComputedStyle(el);
    var oy = cs.overflowY;
    var canScroll = oy === 'auto' || oy === 'scroll' || oy === 'overlay';
    var overflows = el.scrollHeight - el.clientHeight > 1;
    if (canScroll) scrollers.push({ el: name(el), oy: oy, sh: el.scrollHeight, ch: el.clientHeight, over: overflows });
    else if (overflows && (oy === 'hidden' || oy === 'clip')) clipped.push({ el: name(el), oy: oy, sh: el.scrollHeight, ch: el.clientHeight });
    else if (overflows && oy === 'visible' && el.clientHeight < 40) visibleOverflow.push({ el: name(el), sh: el.scrollHeight, ch: el.clientHeight });
  }
  var main = document.querySelector('.gp-em-main');
  var side = document.querySelector('.gp-em-side');
  var head = document.querySelector('.gp-em-head');
  var foot = document.querySelector('.gp-em-foot');
  var body = document.querySelector('.gp-em-body');
  var box = function (el) { if (!el) return null; var b = el.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height) }; };
  var cs = body ? getComputedStyle(body) : {};
  var mainCs = main ? getComputedStyle(main) : {};
  var kids = main ? Array.prototype.slice.call(main.children) : [];
  var first = kids[0], last = kids[kids.length - 1];
  var diag = {
    display: cs.display, autoRows: cs.gridAutoRows, rows: cs.gridTemplateRows,
    alignContent: cs.alignContent, alignItems: cs.alignItems,
    mainHeight: mainCs.height, mainDisplay: mainCs.display, mainMinHeight: mainCs.minHeight,
    mainKids: kids.length,
    firstKid: box(first), lastKid: box(last)
  };
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    scrollers: scrollers,
    clipped: clipped,
    tinyVisibleOverflow: visibleOverflow,
    mainOverflowY: main ? getComputedStyle(main).overflowY : null,
    sideOverflowY: side ? getComputedStyle(side).overflowY : null,
    mainScrollTop: main ? main.scrollTop : null,
    sideScrollTop: side ? side.scrollTop : null,
    bodyBox: box(body),
    mainBox: box(main), sideBox: box(side), headBox: box(head), footBox: box(foot),
    diag: diag,
    rows: document.querySelectorAll('.gp-em-main .gp-item').length,
    sideCards: document.querySelectorAll('.gp-em-side-card').length
  };
})()`;

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountGearPackWidget === 'function', { timeout: 30000 });

    const seeded = await page.evaluate((src) => window.eval(src), SEED);
    check(seeded >= 30, 'seeded a closet long enough to overflow the modal', 'items=' + seeded);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    const mounted = await page.evaluate(MOUNT);
    check(mounted.card && mounted.btn && mounted.modal,
      'the shipped summary card opens the real Edit Pack modal', JSON.stringify(mounted));
    await page.waitForFunction(() => {
      var main = document.querySelector('.gp-em-main');
      return !!(main && main.querySelector('.gp-item'));
    }, { timeout: 10000 });

    const at = await page.evaluate(SCAN);
    console.log('\n  viewport', JSON.stringify(at.viewport));
    console.log('  rows', at.rows, ' side cards', at.sideCards);
    console.log('  scroll-capable boxes:', JSON.stringify(at.scrollers));
    console.log('  body', JSON.stringify(at.bodyBox), ' main', JSON.stringify(at.mainBox),
      ' side', JSON.stringify(at.sideBox));
    console.log('  head', JSON.stringify(at.headBox), ' foot', JSON.stringify(at.footBox));
    console.log('  diag', JSON.stringify(at.diag));

    const overflowers = at.scrollers.filter((s) => s.over);
    check(at.rows > 0 && at.sideCards === 2,
      'the modal renders the checklist rows AND the two sidebar cards', 'rows=' + at.rows + ' cards=' + at.sideCards);
    check(overflowers.length === 1,
      'exactly ONE box inside the modal actually scrolls',
      JSON.stringify(overflowers));
    check(overflowers.length === 1 && overflowers[0].el === '.gp-em-body',
      'the one scroller is the modal BODY (not a column)',
      overflowers.map((s) => s.el).join(','));
    check(at.mainOverflowY === 'visible' && at.sideOverflowY === 'visible',
      'neither column is a scroll container',
      'main=' + at.mainOverflowY + ' side=' + at.sideOverflowY);
    check(at.clipped.length === 0,
      'nothing inside the modal CLIPS overflow (hidden/clip) — every column grows with its content',
      JSON.stringify(at.clipped));

    // Scrolling the body must move BOTH columns by the same amount — one
    // surface, not two panes that can drift apart.
    const scrolled = await page.evaluate(`(function () {
      var body = document.querySelector('.gp-em-body');
      var main = document.querySelector('.gp-em-main');
      var side = document.querySelector('.gp-em-side');
      var before = { body: body.scrollTop, main: main.getBoundingClientRect().top, side: side.getBoundingClientRect().top,
                     head: document.querySelector('.gp-em-head').getBoundingClientRect().top };
      body.scrollTop = 180;
      var after = { body: body.scrollTop, main: main.getBoundingClientRect().top, side: side.getBoundingClientRect().top,
                    head: document.querySelector('.gp-em-head').getBoundingClientRect().top,
                    mainScrollTop: main.scrollTop, sideScrollTop: side.scrollTop };
      return { before: before, after: after };
    })()`);
    console.log('\n  body.scrollTop', scrolled.before.body, '→', scrolled.after.body);
    console.log('  main.top', scrolled.before.main, '→', scrolled.after.main,
      '  side.top', scrolled.before.side, '→', scrolled.after.side);

    const dMain = scrolled.before.main - scrolled.after.main;
    const dSide = scrolled.before.side - scrolled.after.side;
    check(scrolled.after.body > 0, 'the body really scrolls', 'scrollTop=' + scrolled.after.body);
    check(Math.abs(dMain - scrolled.after.body) <= 2 && Math.abs(dMain - dSide) <= 2,
      'both columns move together with the body (one scroll)',
      'delta main=' + dMain + ' side=' + dSide + ' body=' + scrolled.after.body);
    check(scrolled.after.mainScrollTop === 0 && scrolled.after.sideScrollTop === 0,
      'the columns never scroll on their own', 'main.st=' + scrolled.after.mainScrollTop + ' side.st=' + scrolled.after.sideScrollTop);
    check(scrolled.before.head === scrolled.after.head,
      'the modal head stays put while the body scrolls',
      scrolled.before.head + ' → ' + scrolled.after.head);

    // Narrow (<=900px): the same ONE scroller, not a second one.
    await page.evaluate(`(function () {
      var hosts = document.querySelectorAll('#gpss-host');
      for (var i = 0; i < hosts.length; i++) hosts[i].style.display = 'none';
      document.querySelector('.gp-em-body').scrollTop = 0;
      return true;
    }())`);
    await page.setViewportSize({ width: 420, height: 760 });
    await page.waitForTimeout(200);
    const narrow = await page.evaluate(SCAN);
    const narrowOver = narrow.scrollers.filter((s) => s.over);
    console.log('\n  [420x760] body', JSON.stringify(narrow.bodyBox), ' main', JSON.stringify(narrow.mainBox),
      ' side', JSON.stringify(narrow.sideBox));
    console.log('  [420x760] scroll-capable overflowing:', JSON.stringify(narrowOver));
    check(narrowOver.length === 1 && narrowOver[0].el === '.gp-em-body',
      'narrow viewport also has exactly ONE scroller — the body',
      JSON.stringify(narrowOver));
    check(narrow.mainOverflowY === 'visible' && narrow.sideOverflowY === 'visible' && narrow.clipped.length === 0,
      'narrow viewport: no column scrolls and nothing clips',
      'main=' + narrow.mainOverflowY + ' side=' + narrow.sideOverflowY + ' clipped=' + JSON.stringify(narrow.clipped));

    check(errors.length === 0, 'no page errors during the run', errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
})();

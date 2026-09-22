'use strict';
/**
 * .freebuff/gp-hover-jump.cjs — why does the Gear Pack `gp-group` MOVE when a
 * row's hover detail popover opens?
 *
 * User report: "class='gp-group' when we hover over a class='gp-item'. we show
 * the item details, but the gp-group 'jumps' when showing it. issue with the
 * scrollview I reckon".
 *
 * The probe drives the REAL widget: it mounts the shipped summary card into a
 * host, opens the REAL Edit Pack modal from its ✏️ Edit Pack action (the
 * `.gp-group` / `.gp-item` checklist only lives there), then moves a real
 * pointer onto a row's `.gp-info` and samples geometry across the transition.
 * Every scroll container between the row and <body> is dumped with its
 * scrollTop / scrollHeight / clientHeight / overflowY, so the culprit is named
 * by measurement rather than guessed at.
 *
 * Run: node .freebuff/gp-hover-jump.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4991;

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

/** Seed a closet whose items are ALL packed, so manual mode still lists rows. */
const SEED = `(function () {
  var ls = window.localStorage;
  var closet = [
    { name: 'Sun Hoody',        category: 'Clothing',  subcategory: 'Clothing>Active Layer', weight: 180 },
    { name: 'Hiking Pants',     category: 'Clothing',  subcategory: 'Clothing>Bottoms',      weight: 220 },
    { name: 'Trail Runners',    category: 'Clothing',  subcategory: 'Clothing>Shoes',        weight: 600 },
    { name: 'Merino Socks',     category: 'Clothing',  subcategory: 'Clothing>Socks',        weight: 60 },
    { name: 'Puffy Jacket',     category: 'Clothing',  subcategory: 'Clothing>Camp Layer',   weight: 450 },
    { name: 'Rain Shell',       category: 'Clothing',  subcategory: 'Clothing>Shell',        weight: 320 },
    { name: 'Stove + Pot',      category: 'Cook & Hydration', weight: 320 },
    { name: '2P Tent',          category: 'Shelter',   weight: 1800 },
    { name: 'Map + Compass',    category: 'Essentials', weight: 120 }
  ];
  var packed = {};
  for (var i = 0; i < closet.length; i++) packed[closet[i].name] = true;
  ls.setItem('td_gear_closet', JSON.stringify(closet));
  ls.setItem('td_gear_checklist', JSON.stringify(packed));
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', isOvernight: true }));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('plugin_weather', 'false');
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  return true;
}())`;

/** Mount the shipped SUMMARY card (it owns the ✏️ Edit Pack action). */
const MOUNT = `(function () {
  var host = document.getElementById('gpj-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gpj-host';
    // Out-rank every app overlay, and be a fixed box so the modal's own
    // scroll container is what we measure.
    host.style.cssText = 'position:fixed;left:0;top:0;width:820px;height:640px;'
      + 'z-index:2147483000;background:#0b1220;overflow:hidden;';
    document.body.appendChild(host);
  }
  var slot = document.createElement('div');
  slot.id = 'gpj-slot';
  host.innerHTML = '';
  host.appendChild(slot);
  window.mountGearPackWidget(slot, { mode: 'summary', readOnly: true });
  var btn = slot.querySelector('[data-gp-action="edit-pack"]');
  if (btn) btn.click();
  return { card: !!slot.querySelector('.gp-card'), btn: !!btn };
})()`;

/** One frame's geometry: the group, the hovered row, the popover, the chain. */
const SAMPLE = `(function () {
  var main = document.querySelector('.gp-em-main');
  var grp = document.querySelector('.gp-em-main .gp-group');
  var row = document.querySelector('.gp-em-main .gp-item');
  var pop = row ? row.querySelector('.gp-detail-pop') : null;
  var box = function (el) {
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { t: Math.round(b.top * 100) / 100, b: Math.round(b.bottom * 100) / 100,
             l: Math.round(b.left * 100) / 100, h: Math.round(b.height * 100) / 100 };
  };
  var chain = [];
  var n = row;
  var guard = 0;
  while (n && n !== document.body && guard < 10) {
    guard++;
    var cs = getComputedStyle(n);
    chain.push({
      el: (n.id ? '#' + n.id : (String(n.className || n.tagName).split(' ')[0] || n.tagName)),
      ov: cs.overflowY, pos: cs.position,
      st: Math.round(n.scrollTop), sh: n.scrollHeight, ch: n.clientHeight
    });
    n = n.parentElement;
  }
  return {
    grp: box(grp), row: box(row),
    popHidden: pop ? pop.hidden : null,
    popOpen: row ? row.classList.contains('popover-open') : null,
    pop: box(pop),
    cardPopOpen: !!(document.querySelector('.gp-card.gp-pop-open')),
    mainPopOpen: !!(main && main.classList.contains('gp-pop-open')),
    winScrollbar: window.innerWidth - document.documentElement.clientWidth,
    winScroll: { y: window.scrollY, h: document.documentElement.scrollHeight },
    chain: chain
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

    await page.evaluate((src) => { window.eval(src); }, SEED);
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    const mounted = await page.evaluate(MOUNT);
    check(mounted.card && mounted.btn, 'the shipped summary card mounts and offers ✏️ Edit Pack', JSON.stringify(mounted));

    await page.waitForFunction(() => {
      const row = document.querySelector('.gp-em-main .gp-item');
      return !!(row && row.querySelector('.gp-detail-pop'));
    }, { timeout: 10000 });
    const rows = await page.evaluate(() => document.querySelectorAll('.gp-em-main .gp-item').length);
    check(rows > 0, 'the Edit Pack modal lists rows to hover', 'rows=' + rows);

    // The pointer must land on the row's info column, not on an app overlay.
    const target = await page.evaluate(() => {
      const info = document.querySelector('.gp-em-main .gp-item .gp-info');
      if (!info) return null;
      const b = info.getBoundingClientRect();
      const x = Math.round(b.left + b.width / 2);
      const y = Math.round(b.top + b.height / 2);
      const top = document.elementFromPoint(x, y);
      return { x, y, inInfo: !!(top && top.closest && top.closest('.gp-info')),
               top: top ? (top.id ? '#' + top.id : String(top.className || top.tagName)) : 'none' };
    });
    check(!!target && target.inInfo, 'the pointer reaches the row info column', JSON.stringify(target));

    await page.mouse.move(4, 880);
    await page.waitForTimeout(250);
    const rest = await page.evaluate(SAMPLE);
    check(rest.popHidden === true, 'at rest the detail popover is closed');
    console.log('\n  rest   group', JSON.stringify(rest.grp), ' main chain:',
      JSON.stringify(rest.chain.filter((c) => c.ov !== 'visible')));
    console.log('         window scrollbar', rest.winScrollbar, 'px   page height', rest.winScroll.h);

    const series = [];
    for (const wait of [0, 30, 60, 120, 200, 320, 480]) {
      if (wait) await page.waitForTimeout(wait - series[series.length - 1].t);
      if (!series.length) await page.mouse.move(target.x, target.y);
      const s = await page.evaluate(SAMPLE);
      s.t = wait;
      series.push(s);
    }
    const hovered = series[series.length - 1];
    console.log('\n  t ms ->  group.top  group.h  row.top  popTop  main.st  main.ch  bar');
    series.forEach((s) => {
      const main = (s.chain || []).find((c) => c.el === '.gp-em-main') || { st: '?', ch: '?' };
      console.log('  ' + String(s.t).padStart(4) + 'ms   '
        + String(s.grp ? s.grp.t : '?').padEnd(10)
        + String(s.grp ? s.grp.h : '?').padEnd(9)
        + String(s.row ? s.row.t : '?').padEnd(9)
        + String(s.pop ? s.pop.t : '-').padEnd(8)
        + String(main.st).padEnd(9) + String(main.ch).padEnd(9)
        + s.winScrollbar);
    });

    check(hovered.popHidden === false && hovered.popOpen === true,
      'hovering the row opens its detail popover', JSON.stringify({ hidden: hovered.popHidden, open: hovered.popOpen }));

    const dt = Math.abs(hovered.grp.t - rest.grp.t);
    const dh = Math.abs(hovered.grp.h - rest.grp.h);
    const dr = Math.abs(hovered.row.t - rest.row.t);
    check(dt <= 1 && dh <= 1,
      'the gp-group does NOT move when the popover opens', 'top ' + rest.grp.t + ' → ' + hovered.grp.t
        + '  height ' + rest.grp.h + ' → ' + hovered.grp.h);
    check(dr <= 1, 'the hovered row itself does not move', rest.row.t + ' → ' + hovered.row.t);

    const restMain = (rest.chain || []).find((c) => c.el === '.gp-em-main') || {};
    const hovMain = (hovered.chain || []).find((c) => c.el === '.gp-em-main') || {};
    check(restMain.ch === hovMain.ch,
      'the modal scroll container keeps its client height (no scrollbar/layout swap)',
      'clientHeight ' + restMain.ch + ' → ' + hovMain.ch + '  overflowY ' + restMain.ov + ' → ' + hovMain.ov);
    check(rest.winScrollbar === hovered.winScrollbar,
      'the page scrollbar does not appear/disappear', rest.winScrollbar + ' → ' + hovered.winScrollbar);
    check(rest.winScroll.h === hovered.winScroll.h,
      'the page scroll height is unchanged (the popover adds no scrollable overflow)',
      rest.winScroll.h + ' → ' + hovered.winScroll.h);

    check(errors.length === 0, 'no page errors during the run', errors.join(' | '));
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed');
  process.exit(failed === 0 ? 0 : 1);
})();

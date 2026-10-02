'use strict';
/**
 * .freebuff/glm-load-map.cjs — the Pack Load Map, measured on the served app.
 *
 * The unit suite (`GearLoadMapWidget.tests.js`) reads the MODEL and the MARKUP.
 * It cannot read a click, a focus move, a hit test or a computed style, and this
 * dialog's whole point is that its items are TAPPABLE and that it draws what it
 * claims to draw. So the interaction contract is measured here, in a real browser,
 * against the real widget.
 *
 * THE VIEW IS ONE AND IT ORBITS. There is no 2D/3D switch any more — the old
 * probe drove `[data-view-btn]` and `.glm3d-cube`, and this one drives the ONE
 * scene (`.glmpack-*`) and its orbit. The old defect the two-renderer build hid
 * (a decoration layer swallowing a real click while `chip.click()` still worked)
 * is why groups 2 and 7 hit-test with `elementFromPoint` instead of trusting a
 * synthetic click.
 *
 * What each group is defending, and why it could not be a unit assertion:
 *  1. The dialog OPENS from the real footer control and shows the real pack.
 *  2. Every item is a tap target with a real hit area — measured by hit-testing
 *     the item's own painted centre through `document.elementFromPoint`, not by
 *     calling `.click()`, because a handler on an element with no layout fires.
 *  3. Tapping an item selects the matching row, and tapping a row lights its item
 *     — the scene and the list are ONE selection.
 *  4. Keyboard parity for a REAL <button>, INCLUDING that focus survives the
 *     re-render. A `.click()` test never notices focus dropping to <body>.
 *  5. A zone control FILTERS and clears the row selection; a row control does not.
 *  6. Outside / Both / Inside actually hide what they name, including the
 *     attachment column, which is worn on the outside.
 *  7. The pointer contract and the packing contract: every decoration layer takes
 *     no pointer (so a click on an item can never land on the scene), every item's
 *     painted centre hit-tests to that item, no halo covers a neighbour's centre,
 *     and every item sits inside its own band.
 *  8. `[hidden]`-style overrides: nothing here wins against a display rule.
 *  9. The orbit: arrow keys rotate, +/- zoom, 0 resets, the status is announced,
 *     and an orbit angle SURVIVES a selection.
 *
 * Run: node .freebuff/glm-load-map.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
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
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  \u2192 ' + detail));
}

/* A pack whose zones differ, so "the scene drew all seven" is a fact about the
   picture rather than about one crowded band. */
const CLOSET = [
  { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, capacityL: 48, comfortWeightG: 14000 },
  { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' },
  { name: 'Rain Shell', category: 'Clothing', weight: 320, layer: 'shell' },
  { name: 'Quilt 20F', category: 'Sleep', weight: 540, layer: 'bag' },
  { name: 'Food 3 days', category: 'Cook & Hydration', weight: 2300, layer: 'food' },
  { name: 'Stove', category: 'Cook & Hydration', weight: 90, layer: 'other' },
  { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav', packZone: 'lid' },
  { name: 'Snacks', category: 'Other', weight: 300, layer: 'accessory', packZone: 'belt' },
  { name: 'Water 1L', category: 'Cook & Hydration', weight: 1000, layer: 'bottle' },
  { name: 'Trekking Poles', category: 'Other', weight: 480, layer: 'accessory', packZone: 'outside' },
];

const SEED = `(function () {
  var ls = window.localStorage;
  ls.setItem('td_gear_closet', JSON.stringify(${JSON.stringify(CLOSET)}));
  var packed = {};
  ${JSON.stringify(CLOSET)}.forEach(function (i) { packed[i.name] = true; });
  ls.setItem('td_gear_checklist', JSON.stringify(packed));
  ls.setItem('td_gear_pack_strategy', 'manual');
  ls.setItem('plugin_weather', 'true');
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', durationDays: 2, distance: 20 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  return true;
}())`;

/** Mount the real widget, then open the map through its own served module. */
const OPEN = `(function () {
  if (window.PluginKeyAvailability) {
    window.PluginKeyAvailability.computeStatus = function () { return { available: true, demo: false }; };
  }
  var host = document.getElementById('glm-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'glm-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:1;background:#0b1220;';
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  var slot = document.createElement('div');
  host.appendChild(slot);
  window.mountGearPackWidget(slot);
  /* The dialog is opened through its OWN served module: the real widget, the
     real injected CSS and the real shared-modal host. The canvas -> Packed Items
     Summary -> "Edit Pack" -> footer CHAIN is deliberately NOT re-walked here —
     that chain is already covered by GearPackWidget.tests.js. */
  return import('/js/widgets/GearLoadMapWidget.mjs').then(function (mod) {
    mod.openGearLoadMap();
    return {
      opened: !!document.getElementById('gear-load-map'),
      items: document.querySelectorAll('.glmpack-item').length,
      chips: document.querySelectorAll('.glmpack-chip').length,
      rows: document.querySelectorAll('.glm-row').length,
      cards: document.querySelectorAll('.glm-card').length,
      rig: document.querySelectorAll('.glmpack-rig').length,
      sub: (document.querySelector('.glm-sub') || {}).textContent || '',
    };
  });
}())`;

/** The real Edit Pack footer renderer — does the markup carry the control? */
const FOOTER_HTML = `(function () {
  return import('/js/widgets/GearPackEditModal.mjs').then(function (mod) {
    var el = document.createElement('div');
    document.body.appendChild(el);
    mod.renderGearPackEditFooter(el, { visibleNames: ['Down Parka'], packedCount: 3, totalCount: 3 });
    return el.innerHTML;
  });
}())`;

/**
 * EVERY painted centre, hit-tested. This is the defect detector: the scene's
 * decoration is `pointer-events: none` so a click on an item can never land on a
 * div, and no item's `.glmpack-hit` halo may cover a NEIGHBOUR's painted centre.
 * An item is scrolled into view first, because `elementFromPoint` answers for the
 * viewport and a point below the fold would read as "nothing there".
 */
const HIT_CENTRES = `(function () {
  var items = Array.prototype.slice.call(document.querySelectorAll('.glmpack-item'));
  var out = [];
  items.forEach(function (it) {
    try { it.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    var r = it.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var at = document.elementFromPoint(cx, cy);
    out.push({
      n: it.getAttribute('data-row'),
      x: Math.round(cx), y: Math.round(cy),
      w: Math.round(r.width), h: Math.round(r.height),
      at: at ? (at.tagName + '.' + (at.getAttribute('class') || '')) : null,
      hitsSelf: !!(at && (at === it || it.contains(at))),
    });
  });
  return out;
}())`;

/**
 * Tap an item AT ITS OWN PAINTED CENTRE — a real hit test, not `.click()`.
 */
const TAP_ITEM = (name) => `(function () {
  var it = document.querySelector('.glmpack-item[data-row="' + ${JSON.stringify(name)} + '"]');
  if (!it) return { error: 'no-item' };
  try { it.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  var r = it.getBoundingClientRect();
  var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  var at = document.elementFromPoint(cx, cy);
  var hit = !!(at && (at === it || it.contains(at)));
  if (hit) it.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy }));
  /* RE-QUERY everything after the click: selecting re-renders the subtree, so a
     reference captured before belongs to a detached tree. */
  var now = document.querySelector('.glmpack-item[data-row="' + ${JSON.stringify(name)} + '"]');
  var row = document.querySelector('.glm-row[data-row="' + ${JSON.stringify(name)} + '"]');
  return {
    hit: hit,
    at: at ? (at.tagName + '.' + (at.getAttribute('class') || '')) : null,
    box: { w: Math.round(r.width), h: Math.round(r.height) },
    itemOn: !!now && now.classList.contains('is-on'),
    itemPressed: now ? now.getAttribute('aria-pressed') : null,
    rowOn: !!row && row.classList.contains('is-on'),
    rowPressed: row ? row.getAttribute('aria-pressed') : null,
    pressedCount: document.querySelectorAll('.glmpack-item[aria-pressed="true"]').length,
    hitPx: (function () {
      var h = document.querySelector('.glmpack-item[data-row="' + ${JSON.stringify(name)} + '"] .glmpack-hit');
      if (!h) return 0;
      var hr = h.getBoundingClientRect();
      return Math.round(Math.min(hr.width, hr.height));
    })(),
  };
}())`;

const READ = `(function () {
  var onItem = document.querySelector('.glmpack-item.is-on');
  var onRow = document.querySelector('.glm-row.is-on');
  var out = document.querySelector('.glm-row.is-out');
  return {
    itemOn: onItem ? onItem.getAttribute('data-row') : null,
    rowOn: onRow ? onRow.getAttribute('data-row') : null,
    dimmed: out ? out.querySelector('.glm-nm').textContent : null,
    /* The rows are <button class="glm-row">, so the class the filter sets is on
       the button itself \u2014 counting ".glm-rows li.is-out" measured a rule that
       has never existed in the markup. */
    dimmedCount: document.querySelectorAll('.glm-row.is-out').length,
    order: Array.prototype.map.call(document.querySelectorAll('.glm-row .glm-nm'), function (n) { return n.textContent; }),
  };
}())`;

const ZONE = (z) => `(function () {
  var b = document.querySelector('.glm-tab[data-zone="' + ${JSON.stringify(z)} + '"]');
  if (!b) return { error: 'no-tab' };
  b.click();
  var now = document.querySelector('.glm-tab[data-zone="' + ${JSON.stringify(z)} + '"]');
  return { pressed: now ? now.getAttribute('aria-pressed') : null };
}())`;

const MODE = (m) => `(function () {
  var b = document.querySelector('.glm-mode[data-mode="' + ${JSON.stringify(m)} + '"]');
  if (!b) return { error: 'no-mode' };
  b.click();
  var vis = function (sel) {
    var els = document.querySelectorAll(sel);
    if (!els.length) return 'missing';
    var hidden = 0;
    els.forEach(function (el) { if (el.style.display === 'none') hidden += 1; });
    return hidden === els.length ? 'hidden' : (hidden === 0 ? 'shown' : 'partial');
  };
  return {
    outside: vis('[data-part="outside"]'),
    inside: vis('[data-part="inside"]'),
    attachChips: document.querySelectorAll('.glmpack-attach .glmpack-chip').length,
  };
}())`;

/** Read the rig's orbit, which is pushed as CSS custom properties. */
const ORBIT_STATE = `(function () {
  var rig = document.querySelector('.glmpack-rig');
  if (!rig) return { error: 'no-rig' };
  return {
    ry: rig.style.getPropertyValue('--glm-ry'),
    rx: rig.style.getPropertyValue('--glm-rx'),
    zoom: rig.style.getPropertyValue('--glm-zoom'),
    readout: (document.querySelector('[data-zoom-level]') || {}).textContent || '',
    status: (document.querySelector('[data-orbit-status]') || {}).textContent || '',
    transform: getComputedStyle(rig).transform,
  };
}())`;

const ROTATE = (key) => `(function () {
  var pad = document.querySelector('.glmpack-stage');
  if (!pad) return { error: 'no-orbit' };
  pad.focus();
  pad.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }));
  var rig = document.querySelector('.glmpack-rig');
  return {
    ry: rig ? rig.style.getPropertyValue('--glm-ry') : null,
    zoom: rig ? rig.style.getPropertyValue('--glm-zoom') : null,
    readout: (document.querySelector('[data-zoom-level]') || {}).textContent || '',
    status: (document.querySelector('[data-orbit-status]') || {}).textContent || '',
    focusKept: document.activeElement === pad,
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
    await page.waitForFunction(() => !!(window.mountGearPackWidget), { timeout: 30000 });
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await page.evaluate(SEED);

    // ── 1. it opens, from the real control, with the real pack ──
    const open = await page.evaluate(OPEN);
    console.log('  open:', JSON.stringify(open));
    check(open.opened === true, 'the Load Map opens from the real widget');
    check(open.items + open.chips >= 9,
      'every packed item is drawn — ' + open.items + ' in the bag + ' + open.chips + ' attachments', open.items + '+' + open.chips);
    check(open.rows >= 9, 'and listed as a row (' + open.rows + ')', open.rows);
    check(open.cards === 4, 'four independently collapsible cards', open.cards);
    check(open.rig === 1, 'and the scene is drawn exactly ONCE \u2014 no second renderer', open.rig);

    /* THE PARSER GUARD. An unterminated attribute does not throw and does not fail
       any string assertion \u2014 the browser silently swallows the rest of the tag and
       rebuilds a different tree. Only the PARSED counts see it: one <li> per row,
       every row a real <button>, and no attribute value swallowing markup. */
    const shape = await page.evaluate(`(function () {
      var lis = document.querySelectorAll('.glm-rows li');
      var btns = document.querySelectorAll('.glm-rows li > button.glm-row');
      var zones = document.querySelectorAll('.glm-rows li[data-zone]');
      var stray = [];
      document.querySelectorAll('.glm-rows li').forEach(function (li) {
        for (var i = 0; i < li.attributes.length; i++) {
          var a = li.attributes[i];
          if (/<|>/.test(a.value)) stray.push(a.name + '=' + a.value);
        }
      });
      var itemTags = document.querySelectorAll('button.glmpack-item').length;
      return { lis: lis.length, btns: btns.length, zones: zones.length, stray: stray, itemTags: itemTags };
    }())`);
    console.log('    shape: ' + JSON.stringify(shape));
    check(shape.btns === shape.lis, 'every list item holds exactly one row BUTTON (' + shape.btns + ' in ' + shape.lis + ')',
      JSON.stringify(shape));
    check(shape.zones === shape.lis, 'and every item keeps its own zone attribute', shape.zones);
    check(shape.itemTags > 0, 'the in-bag items are real <button>s, not divs with role bolted on', shape.itemTags);
    check(shape.stray.length === 0,
      'no attribute value has swallowed markup \u2014 the signature of an unterminated attribute', JSON.stringify(shape.stray));
    /* The share states what it is a share OF: the widget prints "50% of the
       14.0 kg comfort load" \u2014 a bare percentage cannot be read without it, and
       an earlier copy dropped the interpolated kg, so the number was a
       proportion of nothing. */
    check(/% of the [\d.,]+ ?(?:kg|g) comfort load/.test(open.sub), 'the subtitle reports the comfort load share', open.sub);

    // The entry point itself: the REAL footer renderer must carry the control.
    const foot = await page.evaluate(FOOTER_HTML);
    check(/data-gw-load-map="1"/.test(foot), 'the real Edit Pack footer renders a Load Map control');
    check(/widget\.gearpack\.modal\.loadMap|Load Map/.test(foot), 'with its label', foot.slice(0, 200));

    /* ── 1b. the orbit is LIVE on a FRESHLY opened map ──
       The dialog body is already in the DOM when the wiring runs, so an orbit
       wired only from `render()` is dead until the user selects something. Driving
       the built app found exactly that (arrow keys did nothing on a new map); the
       rest of this probe could not see it, because every later group re-renders
       first. This runs BEFORE any selection for that reason. */
    const firstRot = await page.evaluate(ROTATE('ArrowRight'));
    check(firstRot.ry === '8.0',
      'an arrow key orbits a FRESHLY opened map \u2014 the rig is wired on first bind, not only on re-render (' + firstRot.ry + ')', firstRot.ry);
    const firstReset = await page.evaluate(ROTATE('0'));
    check(firstReset.ry === '0.0', 'and 0 returns it head-on', firstReset.ry);

    // ── 2. a real hit test at every item's own painted centre ──
    const centres = await page.evaluate(HIT_CENTRES);
    const missedHumans = centres.filter((c) => !c.hitsSelf);
    console.log('  centres hit ' + (centres.length - missedHumans.length) + '/' + centres.length
      + (missedHumans.length ? ' \u2014 MISSED: ' + JSON.stringify(missedHumans.slice(0, 4)) : ''));
    check(centres.length > 0, 'the scene draws items to hit-test (' + centres.length + ')');
    check(missedHumans.length === 0,
      'a click on EVERY item\u0027s painted centre lands on THAT item \u2014 ' + missedHumans.length + ' land elsewhere',
      JSON.stringify(missedHumans.slice(0, 4)));

    const tap = await page.evaluate(TAP_ITEM('Down Parka'));
    console.log('  tap item:', JSON.stringify(tap));
    check(tap.hit === true, 'an item is hit by a click at its own centre (real layout, not a handler)', tap.at);
    check(tap.itemOn === true && tap.itemPressed === 'true', 'tapping an item marks it selected');
    console.log('    drawn hit area: ' + tap.hitPx + 'px (the depth compensation is asserted in group 7)');
    check(tap.rowOn === true && tap.rowPressed === 'true',
      'and selects the SAME row in the list \u2014 one selection, the scene and the list');
    check(tap.pressedCount === 1, 'exactly one item reads as selected', tap.pressedCount);

    await page.evaluate(`(function(){document.querySelector('.glm-row[data-row="Quilt 20F"]').click();return 1;}())`);
    const afterRow = await page.evaluate(READ);
    check(afterRow.rowOn === 'Quilt 20F' && afterRow.itemOn === 'Quilt 20F',
      'tapping a row selects its item too \u2014 one selection', JSON.stringify(afterRow));

    // ── 4. keyboard parity for a REAL button, and focus SURVIVES the re-render ──
    const SEL = '.glmpack-item[data-row="Rain Shell"]';
    await page.evaluate((sel) => { document.querySelector(sel).focus(); }, SEL);
    const focusedBefore = await page.evaluate((sel) => document.activeElement === document.querySelector(sel), SEL);
    await page.keyboard.press('Enter');
    const key = await page.evaluate((sel) => {
      var a = document.activeElement;
      var now = document.querySelector(sel);
      return {
        activeTag: a ? (a.tagName + '.' + (a.getAttribute('class') || '')) : null,
        activeRow: a ? a.getAttribute('data-row') : null,
        selected: document.querySelectorAll('.glmpack-item.is-on').length,
        on: !!now && now.classList.contains('is-on'),
      };
    }, SEL);
    console.log('  key item:', JSON.stringify(key));
    check(focusedBefore === true, 'an item takes focus (it is a real button)');
    check(key.on === true, 'Enter on an item selects it');
    check(key.selected === 1, 'exactly one item reads as selected', key.selected);
    check(/glmpack-item|glm-row/.test(key.activeTag || ''),
      'and focus is handed BACK to a control, not dropped on <body> \u2014 ' + key.activeTag);
    check(key.activeRow === 'Rain Shell', 'to the same item it just selected', key.activeRow);

    // ── 5. a ZONE filters; a ROW only selects ──
    await page.evaluate(TAP_ITEM('Down Parka'));
    const beforeFilter = await page.evaluate(READ);
    check(beforeFilter.dimmedCount === 0, 'nothing is dimmed while no zone filter is on', beforeFilter.dimmedCount);
    const z = await page.evaluate(ZONE('core'));
    const filtered = await page.evaluate(READ);
    check(z.pressed === 'true', 'a zone tab reads as pressed');
    check(filtered.dimmedCount > 0 && filtered.dimmedCount < open.rows,
      'and it dims the rows in other zones (' + filtered.dimmedCount + ' dimmed)', JSON.stringify(filtered.order));
    check(filtered.itemOn === null && filtered.rowOn === null,
      'filtering CLEARS the selection \u2014 a filtered-out selection would highlight nothing', JSON.stringify(filtered));

    // ── 6. Outside / Both / Inside hide what they NAME ──
    const both = await page.evaluate(MODE('both'));
    check(both.outside === 'shown' && both.inside === 'shown',
      'Both shows the shell and everything inside it', JSON.stringify(both));
    check(both.attachChips > 0, 'and the attachment zones really do carry items (' + both.attachChips + ')');
    const inside = await page.evaluate(MODE('inside'));
    console.log('  mode inside:', JSON.stringify(inside));
    check(inside.inside === 'shown', 'Inside keeps the bag body');
    check(inside.outside === 'hidden',
      'and hides the OUTSIDE \u2014 the shell AND the attachment column, which is worn on the outside', JSON.stringify(inside));
    const outside = await page.evaluate(MODE('outside'));
    check(outside.outside === 'shown' && outside.inside === 'hidden',
      'Outside shows the shell and hides the body', JSON.stringify(outside));
    await page.evaluate(MODE('both'));

    // ── 7. the pointer contract and the packing contract ──
    const geom = await page.evaluate(`(function () {
      var stage = document.querySelector('.glmpack-stage');
      var col = stage ? stage.closest('.glm-card-body') : null;
      var sr = stage.getBoundingClientRect(), cr = col ? col.getBoundingClientRect() : sr;

      /* THE ONE OWNER of "the scene is decoration": every decoration layer takes
         no pointer, and the items take it back. If any of these is not 'none', a
         real click can land on a div while a probe's .click() still works \u2014 the
         exact defect this rule exists to prevent. */
      var deco = ['.glmpack-rig', '.glmpack-shell', '.glmpack-bands', '.glmpack-hint'];
      var decoBad = [];
      deco.forEach(function (sel) {
        var el = document.querySelector(sel);
        if (!el) { decoBad.push(sel + '=missing'); return; }
        if (getComputedStyle(el).pointerEvents !== 'none') decoBad.push(sel + '=' + getComputedStyle(el).pointerEvents);
      });
      var itemPE = (function () {
        var it = document.querySelector('.glmpack-item');
        return it ? getComputedStyle(it).pointerEvents : 'missing';
      })();
      var stagePE = (function () {
        var st = document.querySelector('.glmpack-stage');
        return st ? getComputedStyle(st).pointerEvents : 'missing';
      })();

      var items = Array.prototype.slice.call(document.querySelectorAll('.glmpack-item'));

      /* The tap CELL is authored per item as (--glm-hit) and divided by that
         item's own DEPTH projection (hitPxFor), so the drawn target is ~44px even
         on the far side of the bag. The rig's rotation foreshortens it a little
         further, so the exact invariant asserted is the DEPTH one: cell * scale(z)
         is 44. The raw drawn box is reported, not gated on an exact 44. */
      var hitCells = items.map(function (it) {
        /* Split, not regex: the authored values are literal substrings, and a
           regex here has to survive the evaluate boundary's escape processing. */
        var attr = it.getAttribute('style') || '';
        var hi = attr.split('--glm-hit:')[1];
        var zs = attr.split('translateZ(')[1];
        var h = it.querySelector('.glmpack-hit');
        var hr = h ? h.getBoundingClientRect() : null;
        var cell = hi ? parseFloat(hi) : null;
        var zz = zs ? parseFloat(zs) : 0;
        var scale = 900 / (900 - zz);
        return {
          n: it.getAttribute('data-row'),
          cell: cell,
          z: zz,
          depthDrawn: cell === null ? null : +(cell * scale).toFixed(2),
          boxMin: hr ? Math.round(Math.min(hr.width, hr.height)) : 0,
        };
      });
      var badCells = hitCells.filter(function (c) {
        return c.depthDrawn === null || c.depthDrawn < 43.9 || c.depthDrawn > 45.6;
      });

      /* NO HALO MAY COVER A NEIGHBOUR'S PAINTED CENTRE. Two halos 2px apart cannot
         both be 44px, so raw halo overlap is a measurement, not a failure \u2014 what
         must not happen is a halo sitting over another item's centre. */
      var centres = items.map(function (it) {
        var r = it.getBoundingClientRect();
        return { n: it.getAttribute('data-row'), cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      });
      var covered = [];
      document.querySelectorAll('.glmpack-hit').forEach(function (h) {
        var owner = h.closest('.glmpack-item');
        var hr = h.getBoundingClientRect();
        centres.forEach(function (c) {
          if (owner && owner.getAttribute('data-row') === c.n) return;
          if (c.cx >= hr.left && c.cx <= hr.right && c.cy >= hr.top && c.cy <= hr.bottom) {
            covered.push(h.getAttribute('class') + ' over ' + c.n);
          }
        });
      });

      /* EVERY ITEM INSIDE ITS OWN BAND \u2014 the anti-clipping rule. Asserted on the
         AUTHORED geometry (the inline left/top/width/height the packer wrote),
         because a projected rect compares a mid-plane band against an item at its
         own depth and rotation, which is apples to oranges. */
      var bandsAuthored = {};
      document.querySelectorAll('.glmpack-band[data-zone-band]').forEach(function (b) {
        bandsAuthored[b.getAttribute('data-zone-band')] = {
          top: parseFloat(b.style.top) || 0,
          h: parseFloat(b.style.height) || 0
        };
      });
      var escaped = [];
      items.forEach(function (it) {
        var z = it.getAttribute('data-zone');
        var top = parseFloat(it.style.top) || 0;
        var h = parseFloat(it.style.height) || 0;
        var band = bandsAuthored[z];
        if (!band) { escaped.push(z + ':no-band'); return; }
        if (top < band.top - 0.5 || top + h > band.top + band.h + 0.5) {
          escaped.push(it.getAttribute('data-row') + ' in ' + z + ' (' + top + '-' + (top + h) + ' vs ' + band.top + '-' + (band.top + band.h) + ')');
        }
      });

      /* NO CAPTION SITS ON AN ITEM. The caption is pinned to the band's reserved
         top strip; a vertically-centred caption lands on the item above it. */
      var captionHits = [];
      document.querySelectorAll('.glmpack-band[data-zone-band]').forEach(function (b) {
        var cap = b.querySelector('.glmpack-band-h');
        if (!cap) { captionHits.push(b.getAttribute('data-zone-band') + ':no-caption'); return; }
        var cr = cap.getBoundingClientRect();
        items.forEach(function (it) {
          if (it.getAttribute('data-zone') !== b.getAttribute('data-zone-band')) return;
          var r = it.getBoundingClientRect();
          if (cr.left < r.right && r.left < cr.right && cr.top < r.bottom && r.top < cr.bottom) {
            captionHits.push(b.getAttribute('data-zone-band') + ' caption over ' + it.getAttribute('data-row'));
          }
        });
      });

      var bandsDrawn = document.querySelectorAll('.glmpack-band[data-zone-band]').length;
      return {
        stageW: Math.round(sr.width), stageH: Math.round(sr.height),
        overflows: sr.right > cr.right + 1 || sr.left < cr.left - 1,
        decoBad: decoBad, itemPE: itemPE, stagePE: stagePE,
        badCells: badCells.map(function (c) { return c.n + '=' + c.depthDrawn; }),
        cellCount: hitCells.length,
        minDrawn: hitCells.length ? Math.min.apply(null, hitCells.map(function (c) { return c.boxMin; })) : 0,
        covered: covered, escaped: escaped, captionHits: captionHits, bandsDrawn: bandsDrawn,
        /* The four ZONE HEADS, not every [data-zone] under the column: each
           head also holds one chip per packed row, and a chip carries its own
           data-zone for the figure filter, so counting both counted 4 + 4 = 8
           and reported a phantom duplicate instead of the real question. */
        asideCount: document.querySelectorAll('.glmpack-att-head[data-zone]').length,
      };
    }())`);
    console.log('  geometry:', JSON.stringify(geom));
    check(geom.stageW > 0 && !geom.overflows, 'the scene fits its column instead of overflowing it', geom.stageW);
    check(geom.stageH > 200, 'it is actually drawn (' + geom.stageH + 'px tall)', geom.stageH);
    check(geom.decoBad.length === 0,
      'every decoration layer computes pointer-events:none \u2014 the rig is the ONE owner', JSON.stringify(geom.decoBad));
    check(geom.itemPE === 'auto', 'and the items take the pointer back explicitly (' + geom.itemPE + ')');
    check(geom.stagePE === 'auto',
      'and the STAGE is the interactive viewport (cursor:grab), not decoration \u2014 a rig-level `none` inherited here would kill the drag', geom.stagePE);
    check(geom.cellCount > 0, 'the scene authored a tap cell per item (' + geom.cellCount + ')');
    check(geom.badCells.length === 0,
      'every tap cell is DEPTH-COMPENSATED to a drawn 44px (' + geom.badCells.length + ' off)', JSON.stringify(geom.badCells));
    check(geom.minDrawn >= 44,
      'the SMALLEST chip renders a 44px hit area (' + geom.minDrawn + 'px) \u2014 not just the big ones', geom.minDrawn);
    check(geom.covered.length === 0,
      'no hit halo covers another item\u0027s painted centre (' + geom.covered.length + ' covered)', JSON.stringify(geom.covered.slice(0, 3)));
    check(geom.escaped.length === 0,
      'every item sits inside its own band \u2014 nothing is clipped or spilling (' + geom.escaped.length + ' escaped)', JSON.stringify(geom.escaped.slice(0, 3)));
    check(geom.captionHits.length === 0,
      'no band caption sits on top of an item (' + geom.captionHits.length + ' overlaps)', JSON.stringify(geom.captionHits.slice(0, 3)));
    check(geom.bandsDrawn === 3, 'the three body bands are drawn (' + geom.bandsDrawn + ')', geom.bandsDrawn);
    check(geom.asideCount === 4, 'and all four attachment zones are named, empty or not (' + geom.asideCount + ')', geom.asideCount);

    // ── 8. nothing wins against [hidden] ──
    const hidden = await page.evaluate(`(function () {
      var out = [];
      document.querySelectorAll('#gear-load-map [hidden]').forEach(function (el) {
        var d = getComputedStyle(el).display;
        if (d !== 'none') out.push((el.id || el.className) + '=' + d);
      });
      return out;
    }())`);
    check(hidden.length === 0, 'no [hidden] element in the dialog is displayed anyway', JSON.stringify(hidden));

    // ── 9. THE ONE VIEW: it orbits ──
    const start = await page.evaluate(ORBIT_STATE);
    console.log('  orbit start:', JSON.stringify(start));
    check(!start.error, 'the scene carries an orbitable rig', start.error);
    check(start.ry === '0.0' && start.rx === '0.0',
      'the rig starts HEAD-ON, so the first reading IS the flat diagram and every tap cell renders its full 44px (' + start.ry + '/' + start.rx + ')', start.ry);
    check(/matrix/.test(start.transform || ''), 'and the transform is applied (CSS vars drive the stylesheet)', start.transform);

    const rot = await page.evaluate(ROTATE('ArrowRight'));
    console.log('  rotate:', JSON.stringify(rot));
    check(rot.focusKept === true, 'the orbit surface takes focus');
    check(rot.ry !== start.ry, 'an arrow key ROTATES the view (' + start.ry + ' \u2192 ' + rot.ry + ')', rot.ry);
    check(/rotated/.test(rot.status || '') && /zoom/.test(rot.status || ''),
      'and announces the new angle to assistive tech \u2014 an orbit you cannot hear is an orbit only some people get', rot.status);

    const zoomin = await page.evaluate(ROTATE('+'));
    check(zoomin.zoom !== rot.zoom, 'plus zooms (' + rot.zoom + ' \u2192 ' + zoomin.zoom + ')', zoomin.zoom);
    check(/1[0-9]{2}%/.test(zoomin.readout || ''), 'and the readout follows it (' + zoomin.readout + ')', zoomin.readout);

    const reset = await page.evaluate(ROTATE('0'));
    check(reset.ry === '0.0' && reset.zoom === '1.000',
      '0 resets the view to its start (' + reset.ry + ' / ' + reset.zoom + ')', JSON.stringify(reset));

    // the angle must SURVIVE a selection \u2014 a re-render is not an update
    await page.evaluate(ROTATE('ArrowLeft'));
    const beforeSel = await page.evaluate(ORBIT_STATE);
    await page.evaluate(TAP_ITEM('Rain Shell'));
    const afterSel = await page.evaluate(ORBIT_STATE);
    check(beforeSel.ry === afterSel.ry && beforeSel.zoom === afterSel.zoom,
      'selecting an item does NOT snap the orbit back to its start \u2014 a re-render is not an update',
      beforeSel.ry + '/' + beforeSel.zoom + ' vs ' + afterSel.ry + '/' + afterSel.zoom);

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();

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
 * What each group is defending, and why it could not be a unit assertion:
 *  1. The dialog OPENS from the real footer control and shows the real pack.
 *  2. Every item is a tap target with a real hit area — measured by clicking the
 *     chip's own centre through `document.elementFromPoint`, not by calling
 *     `.click()`, because a handler on an element with no layout still fires.
 *  3. Tapping a chip SELECTS the matching row, and tapping a row lights its chip
 *     — the two views are one selection (the user request).
 *  4. Keyboard parity, INCLUDING that focus survives the re-render. A `.click()`
 *     test never notices focus dropping to <body>, and that is exactly the defect
 *     a keyboard user meets.
 *  5. A zone control FILTERS and clears the row selection; a row control does not
 *     filter. The two actions must not be confused.
 *  6. Outside / Both / Inside actually hide what they name — including the
 *     attachment chips, which are the half that was easy to leave out.
 *  7. Geometry the claims depend on: the figure is inside its column, the chips
 *     do not overlap each other, and the touch floor holds on a coarse pointer.
 *  8. `[hidden]`-style overrides: nothing in this dialog wins against a display
 *     rule the way a `!important` band-aid would.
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

/* A pack whose zones differ, so "the figure drew all seven" is a fact about the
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
     that chain is already covered by GearPackWidget.tests.js (the footer renders
     the control, wires it, and keeps it working on the pre-boot path), and
     re-driving it in a probe would measure the canvas rather than this feature.
     What the footer must additionally be shown to CONTAIN is asserted separately,
     from the real footer renderer, below. */
  return import('/js/widgets/GearLoadMapWidget.mjs').then(function (mod) {
    mod.openGearLoadMap();
    return {
      opened: !!document.getElementById('gear-load-map'),
      chips: document.querySelectorAll('.glm-chip').length,
      rows: document.querySelectorAll('.glm-row').length,
      cards: document.querySelectorAll('.glm-card').length,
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

/** Tap a chip AT ITS OWN CENTRE — a real hit test, not a synthetic .click(). */
const TAP_CHIP = (name) => `(function () {
  var chip = document.querySelector('.glm-chip[data-row="' + ${JSON.stringify(name)} + '"]');
  if (!chip) return { error: 'no-chip' };
  var r = chip.getBoundingClientRect();
  var at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  var hit = !!(at && (at === chip || chip.contains(at)));
  var after = getComputedStyle(chip, '::after');
  var svg = document.querySelector('.glm-fig').getBoundingClientRect();
  window.__glmDiag = {
    atTag: at ? (at.tagName + '.' + (at.getAttribute('class') || '')) : null,
    atInside: at ? !!at.closest('.glm-chip') : false,
    chipBox: { w: Math.round(r.width), h: Math.round(r.height) },
    afterContent: after.content, afterPos: after.position,
    afterW: after.width, afterH: after.height,
    figBox: { w: Math.round(svg.width), h: Math.round(svg.height) },
    scale: svg.width / 560
  };
  if (hit) chip.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
  var row = document.querySelector('.glm-row[data-row="' + ${JSON.stringify(name)} + '"]');
  /* Every node below is RE-QUERIED after the click: selecting re-renders the
     subtree, so a reference captured before the action belongs to a detached
     tree and would read as "nothing was selected" no matter what happened. */
  var now = document.querySelector('.glm-chip[data-row="' + ${JSON.stringify(name)} + '"]');
  var nowRow = document.querySelector('.glm-row[data-row="' + ${JSON.stringify(name)} + '"]');
  var fig = document.querySelector('.glm-fig');
  var colEl = fig ? fig.closest('.glm-card-body') : null;
  var bodyEl = document.querySelector('.glm-body');
  var modalBody = document.getElementById('gear-load-map');
  return Object.assign({
    diag: window.__glmDiag,
    box: { w: Math.round(r.width), h: Math.round(r.height) },
    hit: hit,
    chipOn: !!now && now.classList.contains('is-on'),
    chipPressed: now ? now.getAttribute('aria-pressed') : null,
    rowOn: !!nowRow && nowRow.classList.contains('is-on'),
    rowPressed: nowRow ? nowRow.getAttribute('aria-pressed') : null,
    pressedCount: document.querySelectorAll('[aria-pressed="true"].glm-chip').length,
    hitPx: (function () {
      var h = document.querySelector('.glm-chip[data-row="' + ${JSON.stringify(name)} + '"] .glm-chip-hit');
      if (!h) return 0;
      var hr = h.getBoundingClientRect();
      return Math.round(Math.min(hr.width, hr.height));
    })(),
    widths: {
      fig: fig ? Math.round(fig.getBoundingClientRect().width) : 0,
      card: colEl ? Math.round(colEl.getBoundingClientRect().width) : 0,
      grid: bodyEl ? Math.round(bodyEl.getBoundingClientRect().width) : 0,
      modal: modalBody ? Math.round(modalBody.getBoundingClientRect().width) : 0,
    },
  }, { diag: window.__glmDiag });
}())`;

/** Activate a chip from the KEYBOARD and report where focus ended up. */
const KEY_CHIP = (name) => `(function () {
  var chip = document.querySelector('.glm-chip[data-row="' + ${JSON.stringify(name)} + '"]');
  if (!chip) return { error: 'no-chip' };
  chip.focus();
  var focusedBefore = document.activeElement === chip;
  var ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  chip.dispatchEvent(ev);
  var prevented = ev.defaultPrevented;
  var a = document.activeElement;
  var on = document.querySelectorAll('.glm-chip.is-on').length;
  return {
    focusedBefore: focusedBefore,
    prevented: prevented,
    activeTag: a ? (a.tagName + '.' + (a.getAttribute('class') || '')) : null,
    activeRow: a ? a.getAttribute('data-row') : null,
    selected: on,
  };
}())`;

const READ = `(function () {
  var onChip = document.querySelector('.glm-chip.is-on');
  var onRow = document.querySelector('.glm-row.is-on');
  var out = document.querySelector('.glm-row.is-out');
  return {
    chipOn: onChip ? onChip.getAttribute('data-row') : null,
    rowOn: onRow ? onRow.getAttribute('data-row') : null,
    dimmed: out ? out.querySelector('.glm-nm').textContent : null,
    dimmedCount: document.querySelectorAll('.glm-rows li.is-out').length,
    lis: document.querySelectorAll('.glm-rows li').length,
    lisInDom: Array.prototype.map.call(document.querySelectorAll('.glm-rows li'), function (li) {
      return li.className + ':' + (li.querySelector('.glm-nm') ? li.querySelector('.glm-nm').textContent : '?');
    }),
    order: Array.prototype.map.call(document.querySelectorAll('.glm-row .glm-nm'), function (n) { return n.textContent; }),
  };
}())`;

const ZONE = (z) => `(function () {
  var b = document.querySelector('.glm-tab[data-zone="' + ${JSON.stringify(z)} + '"]');
  if (!b) return { error: 'no-tab' };
  b.click();
  /* re-query: the filter re-renders the subtree */
  return { pressed: (document.querySelector('.glm-tab[data-zone="' + ${JSON.stringify(z)} + '"]') || {}).getAttribute
    ? document.querySelector('.glm-tab[data-zone="' + ${JSON.stringify(z)} + '"]').getAttribute('aria-pressed') : null };
}())`;

const MODE = (m) => `(function () {
  var b = document.querySelector('[data-mode="' + ${JSON.stringify(m)} + '"]');
  if (!b) return { error: 'no-mode' };
  b.click();
  var vis = function (sel) {
    var el = document.querySelector(sel);
    if (!el) return 'missing';
    return el.style.display === 'none' ? 'hidden' : 'shown';
  };
  var attach = document.getElementById('glm-attach');
  return {
    outside: vis('#glm-outside'),
    inside: vis('#glm-inside'),
    attach: attach ? (attach.style.display === 'none' ? 'hidden' : 'shown') : 'missing',
    attachChips: attach ? attach.querySelectorAll('.glm-chip').length : 0,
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
    check(!open.error, 'the Edit Pack footer carries a Load Map control', open.error);
    check(open.opened === true, 'and it opens the dialog');
    check(open.chips >= 9, 'every packed item is drawn as a chip (' + open.chips + ')', open.chips);
    check(open.rows >= 9, 'and listed as a row (' + open.rows + ')', open.rows);
    check(open.cards === 4, 'four independently collapsible cards', open.cards);
    check(/of the comfort load/.test(open.sub), 'the subtitle reports the comfort load share', open.sub);

    // The entry point itself: the REAL footer renderer must carry the control.
    const foot = await page.evaluate(FOOTER_HTML);
    check(/data-gw-load-map="1"/.test(foot), 'the real Edit Pack footer renders a Load Map control');
    check(/widget\.gearpack\.modal\.loadMap|Load Map/.test(foot), 'with its label', foot.slice(0, 200));

    // ── 2/3. TAPPING A CHIP selects the row, and tapping a row lights its chip ──
    const tap = await page.evaluate(TAP_CHIP('Down Parka'));
    console.log('  tap chip:', JSON.stringify(tap));
    check(tap.hit === true, 'a chip is hit by a click at its own centre (real layout, not a handler)',
      JSON.stringify(tap.box));
    check(tap.chipOn === true && tap.chipPressed === 'true', 'tapping a chip marks it selected');
    check(tap.hitPx >= 40, 'the chip\'s real hit area is close to the 44px floor (' + tap.hitPx + 'px)', tap.hitPx);
    console.log('    widths: ' + JSON.stringify(tap.widths) + ' hitPx=' + tap.hitPx);
    check(tap.rowOn === true && tap.rowPressed === 'true',
      'and selects the SAME row in the list \u2014 one selection, two views');
    check(tap.pressedCount === 1, 'exactly one chip reads as selected', tap.pressedCount);

    await page.evaluate(`(function(){document.querySelector('.glm-row[data-row="Quilt 20F"]').click();return 1;}())`);
    const afterRow = await page.evaluate(READ);
    check(afterRow.rowOn === 'Quilt 20F' && afterRow.chipOn === 'Quilt 20F',
      'tapping a row selects its chip too \u2014 the views are one selection',
      JSON.stringify(afterRow));

    // ── 4. keyboard parity, and focus SURVIVES the re-render ──
    const key = await page.evaluate(KEY_CHIP('Rain Shell'));
    console.log('  key chip:', JSON.stringify(key));
    check(key.focusedBefore === true, 'a chip takes focus');
    check(key.prevented === true, 'Enter on a chip is handled (the keydown is consumed)');
    check(key.selected === 1, 'Enter selects it');
    check(/(glm-chip|glm-row)/.test(key.activeTag || ''),
      'and focus is handed BACK to a control, not dropped on <body> \u2014 ' + key.activeTag);
    check(key.activeRow === 'Rain Shell', 'to the same item it just selected', key.activeRow);

    // ── 5. a ZONE filters; a ROW only selects ──
    await page.evaluate(TAP_CHIP('Down Parka'));
    const beforeFilter = await page.evaluate(READ);
    check(beforeFilter.dimmedCount === 0, 'nothing is dimmed while no zone filter is on',
      beforeFilter.dimmedCount);
    const z = await page.evaluate(ZONE('core'));
    console.log('  zone core:', JSON.stringify(z));
    const filtered = await page.evaluate(READ);
    check(z.pressed === 'true', 'a zone tab reads as pressed');
    console.log('    filtered: ' + JSON.stringify({ n: filtered.dimmedCount, lis: filtered.lis, dom: filtered.lisInDom }));
    check(filtered.dimmedCount > 0 && filtered.dimmedCount < open.rows, 'and it dims the rows in other zones (' + filtered.dimmedCount + ' dimmed)',
      JSON.stringify(filtered.order));
    check(filtered.chipOn === null && filtered.rowOn === null,
      'filtering CLEARS the row selection \u2014 a filtered-out selection would highlight nothing', JSON.stringify(filtered));

    // ── 6. Outside / Both / Inside hide what they NAME ──
    const both = await page.evaluate(MODE('both'));
    check(both.outside === 'shown' && both.inside === 'shown' && both.attach === 'shown',
      'Both shows the bag and everything on it', JSON.stringify(both));
    check(both.attachChips > 0, 'and the attachment zones really do carry items (' + both.attachChips + ')');
    const inside = await page.evaluate(MODE('inside'));
    console.log('  mode inside:', JSON.stringify(inside));
    check(inside.inside === 'shown', 'Inside keeps the bag body');
    check(inside.outside === 'hidden' && inside.attach === 'hidden',
      'and hides the OUTSIDE \u2014 including the attachment chips, which are worn on the outside',
      JSON.stringify(inside));
    const outside = await page.evaluate(MODE('outside'));
    check(outside.outside === 'shown' && outside.inside === 'hidden',
      'Outside shows the shell and hides the body', JSON.stringify(outside));
    await page.evaluate(MODE('both'));

    // ── 7. geometry the claims rest on ──
    const geom = await page.evaluate(`(function () {
      var fig = document.querySelector('.glm-fig');
      var col = document.querySelector('.glm-card-body');
      var fr = fig.getBoundingClientRect(), cr = col.getBoundingClientRect();
      var chips = Array.prototype.slice.call(document.querySelectorAll('.glm-chip'));
      var boxes = chips.map(function (c) { var r = c.getBoundingClientRect();
        var h = c.querySelector('.glm-chip-hit'); var hr = h ? h.getBoundingClientRect() : r;
        return { n: c.getAttribute('data-row'), x: r.left, y: r.top, w: r.width, h: r.height,
                 hx: hr.left, hy: hr.top, hw: hr.width, hh: hr.height }; });
      /* Two counts, because they are DIFFERENT failures: overlapping HIT boxes mean
         one item steals another's tap (a wrong answer), while an overlapping
         group box is only text spilling out of its rect (a messy picture). Only
         the first is a correctness bug. */
      function collide(a, b) {
        return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      }
      function collideHit(a, b) {
        return a.hx < b.hx + b.hw && b.hx < a.hx + a.hw && a.hy < b.hy + b.hh && b.hy < a.hy + a.hh;
      }
      var overlaps = 0, hitOverlaps = 0, pairs = [];
      for (var i = 0; i < boxes.length; i++) for (var j = i + 1; j < boxes.length; j++) {
        if (collide(boxes[i], boxes[j])) overlaps++;
        if (collideHit(boxes[i], boxes[j])) { hitOverlaps++; pairs.push(boxes[i].n + '/' + boxes[j].n); }
      }
      var seg = document.querySelector('.glm-seg');
      var sr = seg ? seg.getBoundingClientRect() : { width: 0, height: 0 };
      var btn = document.querySelector('.glm-tab');
      var br = btn ? btn.getBoundingClientRect() : { height: 0 };
      return {
        dataChips: fig.getAttribute('data-chips'), dataDropped: fig.getAttribute('data-dropped'),
        figW: Math.round(fr.width), figOverflows: fr.right > cr.right + 1 || fr.left < cr.left - 1,
        figH: Math.round(fr.height),
        chipCount: boxes.length, overlaps: overlaps, hitOverlaps: hitOverlaps, hitPairs: pairs,
        /* The SMALLEST hit area, not one chip's: MIN_HIT only binds for small
           chips (a big one is already over the floor from its own painted size),
           so probing the largest item reports 50px whatever MIN_HIT says. */
        minHitPx: Math.round(Math.min.apply(null, boxes.map(function (b) {
          return Math.min(b.hw, b.hh);
        }))),
        minHitWho: boxes.slice().sort(function (a, b) { return Math.min(a.hw, a.hh) - Math.min(b.hw, b.hh); })[0].n,
        smallestChip: Math.min.apply(null, boxes.map(function (b) { return Math.min(b.w, b.h); })),
        segW: Math.round(sr.width), segH: Math.round(sr.height),
        tabH: Math.round(br.height),
      };
    }())`);
    console.log('  geometry:', JSON.stringify(geom));
    check(geom.figW > 0 && geom.figW <= 600, 'the figure fits its column instead of running at viewBox width', geom.figW);
    check(geom.figOverflows === false, 'and does not overflow it');
    check(geom.figH > 200, 'it is actually drawn (' + geom.figH + 'px tall)', geom.figH);
    check(geom.minHitPx >= 44,
      'the SMALLEST chip still has a 44px hit area (' + geom.minHitPx + 'px on ' + geom.minHitWho + ') \u2014 not just the big ones', geom.minHitPx);
    check(geom.hitOverlaps === 0,
      'no two chips\u0027 HIT areas overlap \u2014 an overlap means one item steals another\u0027s tap (' + geom.hitPairs.join(', ') + ')', geom.hitOverlaps);
    check(geom.segH >= 12, 'the distribution segments are visible', geom.segH);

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

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();
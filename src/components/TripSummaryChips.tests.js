/**
 * TripSummaryChips.tests.js — Canonical trip-summary chip row suite.
 * ==================================================================
 * SimpleTester pattern (mirrors src/components/TripMapPreviewCard.tests.js).
 * Loads src/components/TripSummaryChips.mjs via vm.runInContext with a
 * minimal DOM mock, then exercises:
 *
 *   1. CHIP_ORDER is the canonical Where → What → Who → When order
 *      (location · activity · crew · start · duration)
 *   2. buildChipList: present values only, canonical order
 *   3. format helpers (location coords → 2dp, duration → h/d, crew size,
 *      start date, activity display names incl. custom)
 *   4. syncChips: hydrates [data-chip] nodes in place (label + icon),
 *      hides empty chips, hides the whole row when nothing is set
 *   5. syncChips: reuses nodes (in-place targets keep working)
 *   6. window.TripSummaryChips API surface
 *
 * Run: `node src/components/TripSummaryChips.tests.js`
 */

// ─── SimpleTester harness ────────────────────────────────────────────────────

function makeTester() {
  const groups = [];
  let current = null;
  let pass = 0;
  let fail = 0;
  function group(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    fn();
  }
  function assert(cond, msg) {
    current.assertions.push({ ok: !!cond, msg });
    if (cond) pass++; else fail++;
  }
  function assertEq(actual, expected, msg) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    current.assertions.push({ ok, msg: (msg || 'eq') + ' — got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) });
    if (ok) pass++; else fail++;
  }
  function report() {
    console.log(`\nTripSummaryChips: ${pass} passed, ${fail} failed`);
    for (const g of groups) {
      const bad = g.assertions.filter((a) => !a.ok);
      if (bad.length) {
        console.log(`  ✗ ${g.name}`);
        for (const a of bad) console.log(`    - ${a.msg}`);
      }
    }
    return pass === 0 || fail === 0;
  }
  return { group, assert, assertEq, report, counts: function () { return { pass, fail }; } };
}

const tester = makeTester();

// ─── vm.runInContext load ────────────────────────────────────────────────────

const fs = require('fs');
const vm = require('vm');

const src = fs.readFileSync(__dirname + '/TripSummaryChips.mjs', 'utf8');
const sandbox = {
  window: {},
  console: console,
};
vm.createContext(sandbox);
vm.runInContext(src.replace(/^\s*export\s+/gm, ''), sandbox);
const TSC = sandbox.window.TripSummaryChips;

// ─── Minimal DOM node mock for syncChips ────────────────────────────────────
// A container holding one chip per canonical key. Each chip exposes the
// .trip-chip-ico / .trip-chip-txt children syncChips writes through, plus
// the hidden property syncChips toggles directly.
function makeChipNode(key) {
  const node = {
    hidden: true,
    _ico: '',
    _txt: '',
    querySelector: function (sel) {
      if (sel === '.trip-chip-ico') {
        return { set textContent(v) { node._ico = v; }, get textContent() { return node._ico; } };
      }
      if (sel === '.trip-chip-txt') {
        return { set textContent(v) { node._txt = v; }, get textContent() { return node._txt; } };
      }
      return null;
    },
  };
  return node;
}

function makeContainer(values) {
  values = values || {};
  const chips = {};
  TSC.CHIP_ORDER.forEach(function (key) {
    chips[key] = makeChipNode(key);
  });
  const container = {
    style: {},
    querySelector: function (sel) {
      const m = sel && sel.match(/data-chip="([^"]+)"/);
      if (m && chips[m[1]]) return chips[m[1]];
      return null;
    },
  };
  return { container, chips };
}

// ─── Group 1: canonical order ────────────────────────────────────────────────

tester.group('Group 1 — CHIP_ORDER follows the designer form (Where → What → Who → When)', function () {
  tester.assertEq(TSC.CHIP_ORDER, ['location', 'activity', 'crew', 'start', 'duration'], 'canonical five-chip order');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('data-chip="location"') !== -1, 'template has the location chip');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('data-chip="activity"') !== -1, 'template has the activity chip');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('data-chip="crew"') !== -1, 'template has the crew chip');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('data-chip="start"') !== -1, 'template has the start chip');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('data-chip="duration"') !== -1, 'template has the duration chip');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('trip-chip') !== -1, 'template chips use the shared .trip-chip chrome');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('hidden') !== -1, 'template chips ship hidden (no placeholder pills)');
});

// ─── Group 2: buildChipList ──────────────────────────────────────────────────

tester.group('Group 2 — buildChipList returns present values in canonical order', function () {
  const list = TSC.buildChipList({
    location: 'Mt. Whitney, CA',
    activity: 'hike',
    crew: 'solo',
    startDate: '2026-08-14T06:00',
    durationDays: 2,
  });
  tester.assertEq(list.map(function (i) { return i.key; }), ['location', 'activity', 'crew', 'start', 'duration'], 'all five chips in canonical order');
  tester.assertEq(list[0].label, 'Mt. Whitney, CA', 'location label is the origin');
  tester.assertEq(list[2].label, 'solo', 'crew label for one person');
  tester.assertEq(list[4].label, '2d', 'duration label');
  // Partial values → only present chips.
  const partial = TSC.buildChipList({ activity: 'run', durationDays: 0.5 });
  tester.assertEq(partial.map(function (i) { return i.key; }), ['activity', 'duration'], 'only present chips, order kept');
  // Empty values → empty list.
  tester.assertEq(TSC.buildChipList({}), [], 'no values → no chips');
  tester.assertEq(TSC.buildChipList(null), [], 'null values → no chips');
});

// ─── Group 3: format helpers ─────────────────────────────────────────────────

tester.group('Group 3 — shared display formatters', function () {
  tester.assertEq(TSC.formatLocation('38.9838, -3.9306'), '38.98, -3.93', 'raw coords shortened to 2dp');
  tester.assertEq(TSC.formatLocation('Barcelona'), 'Barcelona', 'named location passes through');
  tester.assertEq(TSC.formatLocation(''), '', 'empty location → empty');
  tester.assertEq(TSC.formatDuration(2), '2d', 'full days → Nd');
  tester.assertEq(TSC.formatDuration(0.5), '12h', 'sub-day → Nh');
  tester.assertEq(TSC.formatDuration(0), '', 'zero duration → empty');
  tester.assertEq(TSC.formatDuration(undefined), '', 'missing duration → empty');
  tester.assertEq(TSC.formatCrew('solo'), 'solo', 'single person → solo');
  tester.assertEq(TSC.formatCrew('solo,friend'), '2 people', 'two people → count');
  tester.assertEq(TSC.formatCrew(''), '', 'no crew → empty');
  tester.assertEq(TSC.formatActivity('walk'), 'walk', 'walk display name');
  tester.assertEq(TSC.formatActivity('run'), 'trail run', 'run display name');
  tester.assertEq(TSC.formatActivity('cycle'), 'bike ride', 'cycle display name');
  tester.assertEq(TSC.formatActivity('custom', 'My Quest'), 'My Quest', 'custom activity uses the custom name');
  tester.assertEq(TSC.formatActivity('custom', ''), 'adventure', 'nameless custom falls back to adventure');
  const start = TSC.formatStart('2026-08-14T06:00');
  tester.assert(start.indexOf('Aug') !== -1 && start.indexOf('14') !== -1, 'start date formats month + day');
  tester.assertEq(TSC.formatStart(''), '', 'no start → empty');
  // formatStartBadge — pretty Day + Time for the trip-name heroes. Use a
  // future date (10 days out) so the day always takes the weekday branch
  // (never the flaky Today/Tomorrow relative label).
  const future = new Date(Date.now() + 10 * 86400000);
  future.setHours(6, 30, 0, 0);
  const pad2 = function (n) { return String(n).padStart(2, '0'); };
  const iso = future.getFullYear() + '-' + pad2(future.getMonth() + 1) + '-' + pad2(future.getDate()) +
    'T' + pad2(future.getHours()) + ':' + pad2(future.getMinutes());
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][future.getDay()];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const badge = TSC.formatStartBadge(iso);
  tester.assertEq(badge.day, wd + ', ' + months[future.getMonth()] + ' ' + future.getDate(), 'badge day reads weekday + short date');
  tester.assertEq(badge.time, '6:30 AM', 'badge time is a friendly 12-hour clock');
  const pm = TSC.formatStartBadge('2026-08-14T18:45');
  tester.assertEq(pm.time, '6:45 PM', 'afternoon time shows PM');
  tester.assertEq(TSC.formatStartBadge(''), null, 'empty start → null');
  tester.assertEq(TSC.formatStartBadge(null), null, 'null start → null');
  tester.assertEq(TSC.formatStartBadge('not-a-date'), null, 'malformed start → null');
});

// ─── Group 4: syncChips hydration ────────────────────────────────────────────

tester.group('Group 4 — syncChips hydrates chips in place + hides empty ones', function () {
  const { container, chips } = makeContainer();
  TSC.syncChips(container, {
    location: '38.9838, -3.9306',
    activity: 'hike',
    crew: 'solo',
    startDate: '2026-08-14T06:00',
    durationDays: 2,
  });
  tester.assertEq(chips['location']._txt, '38.98, -3.93', 'location chip label written');
  tester.assert(chips['location'].hidden === false, 'location chip visible');
  tester.assertEq(chips['activity']._txt, 'hike', 'activity chip label written');
  tester.assertEq(chips['duration']._txt, '2d', 'duration chip label written');
  tester.assert(chips['crew'].hidden === false, 'crew chip visible');
  tester.assertEq(container.style.display, '', 'row shown when at least one chip is present');
  // Partial → missing chips hidden.
  const c2 = makeContainer();
  TSC.syncChips(c2.container, { activity: 'run' });
  tester.assert(c2.chips['activity'].hidden === false, 'activity chip visible');
  tester.assert(c2.chips['location'].hidden === true, 'location chip hidden when no location');
  tester.assert(c2.chips['crew'].hidden === true, 'crew chip hidden when no crew');
  // Empty values → whole row hidden.
  const c3 = makeContainer();
  TSC.syncChips(c3.container, {});
  tester.assertEq(c3.container.style.display, 'none', 'row hidden when every chip is empty');
});

// ─── Group 5: node reuse (in-place flash targets keep working) ───────────────

tester.group('Group 5 — syncChips reuses existing nodes (no recreation)', function () {
  const { container, chips } = makeContainer();
  const locationNode = chips['location'];
  TSC.syncChips(container, { location: 'Place A', activity: 'hike' });
  TSC.syncChips(container, { location: 'Place B', activity: 'hike' });
  tester.assert(chips['location'] === locationNode, 'same DOM node reused across syncs');
  tester.assertEq(chips['location']._txt, 'Place B', 'label updated in place');
  tester.assertEq(container.style.display, '', 'row stays visible');
});

// ─── Group 6: API surface ────────────────────────────────────────────────────

tester.group('Group 6 — window.TripSummaryChips API surface', function () {
  tester.assert(typeof TSC === 'object', 'TripSummaryChips exposed on window');
  tester.assert(typeof TSC.buildChipList === 'function', 'buildChipList exposed');
  tester.assert(typeof TSC.syncChips === 'function', 'syncChips exposed');
  tester.assert(typeof TSC.formatLocation === 'function', 'formatLocation exposed');
  tester.assert(typeof TSC.formatDuration === 'function', 'formatDuration exposed');
  tester.assert(typeof TSC.formatStartBadge === 'function', 'formatStartBadge exposed');
  tester.assert(Array.isArray(TSC.CHIP_ORDER), 'CHIP_ORDER exposed as array');
  tester.assert(typeof TSC.CHIP_TEMPLATE === 'string' && TSC.CHIP_TEMPLATE.length > 0, 'CHIP_TEMPLATE exposed');
});

// ─── Report ──────────────────────────────────────────────────────────────────

const ok = tester.report();
process.exit(ok ? 0 : 1);

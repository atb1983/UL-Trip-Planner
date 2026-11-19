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
 *   7. the crew chip counts PEOPLE only, and its label is TEXT not markup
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
// The icon kit the app ships before any chip renders. Seeded so the test can
// prove the marks are DRAWINGS, not the emoji glyphs a font may not carry.
const sandbox = {
  window: {
    UL_ICONS: {
      svgPin: '<svg data-ico="pin" class="ul-ico-svg"></svg>',
      svgUser: '<svg data-ico="user" class="ul-ico-svg"></svg>',
      svgCalendar: '<svg data-ico="cal" class="ul-ico-svg"></svg>',
      svgClock: '<svg data-ico="clock" class="ul-ico-svg"></svg>',
    },
  },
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
    _classes: {},
    classList: {
      add: function () { for (let i = 0; i < arguments.length; i++) node._classes[arguments[i]] = true; },
      remove: function () { for (let i = 0; i < arguments.length; i++) delete node._classes[arguments[i]]; },
      contains: function (c) { return !!node._classes[c]; },
    },
    querySelector: function (sel) {
      if (sel === '.trip-chip-ico') {
        return {
          set textContent(v) { node._ico = v; },
          get textContent() { return node._ico; },
          set innerHTML(v) { node._icoHtml = v; },
          get innerHTML() { return node._icoHtml || ''; },
        };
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

// ─── Group 1-B: canonical marks are stroke SVG, never a font glyph ──────────
// User report 2026-11-12: the calendar chip drew a boxed hex code ("01F 4C5")
// on a machine without an emoji font. An emoji-only codepoint needs a font that
// carries it; an inline SVG drawing does not, so the shared chip vocabulary now
// hydrates its marks with `UL_ICONS.svg*`.

tester.group('Group 1-B — canonical chip marks are inline SVG, not font glyphs', function () {
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('data-ico="cal"') !== -1, 'template start chip is inline SVG');
  tester.assert(TSC.CHIP_TEMPLATE.indexOf('data-ico="pin"') !== -1, 'template location chip is inline SVG');
  const { container, chips } = makeContainer();
  TSC.syncChips(container, { location: 'Sierra', startDate: '2026-08-14T06:00', durationDays: 1 });
  tester.assert((chips['start']._icoHtml || '').indexOf('data-ico="cal"') !== -1, 'hydrated start chip is inline SVG');
  tester.assert((chips['location']._icoHtml || '').indexOf('data-ico="pin"') !== -1, 'hydrated location chip is inline SVG');
  tester.assert((chips['duration']._icoHtml || '').indexOf('data-ico="clock"') !== -1, 'hydrated duration chip is inline SVG');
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
  // A one-person crew is COPY, not a state token: it used to print the raw
  // lowercase 'solo' next to 'Hike' / 'Aug 23' (user report: "Solo is not
  // shown"). It now reads the localized label.
  tester.assertEq(list[2].label, 'Solo', 'crew label for one person (localized, capitalized)');
  tester.assertEq(list[4].label, '2 days', 'duration label');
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
  // The ONE trip-length vocabulary: hours below a day, whole days above it.
  // A raw stored fraction is not copy — an overnight whose sunrise landed 25h
  // out printed "1.06d" and a picker range printed "2.24d" (user request:
  // "do not say 1.06d … we need a better format").
  tester.assertEq(TSC.formatDuration(2), '2 days', 'full days → N days');
  tester.assertEq(TSC.formatDuration(4), '4 days', 'a multi-day trek still counts in days');
  tester.assertEq(TSC.formatDuration(1), '1 day', 'one day is singular');
  tester.assertEq(TSC.formatDuration(1.06), '1 day', 'an overnight 25h out is ONE day, not 1.06d');
  tester.assertEq(TSC.formatDuration(2.24), '2 days', 'a fractional multi-day length rounds to its day count');
  tester.assertEq(TSC.formatDuration(0.5), '12h', 'sub-day → Nh');
  tester.assertEq(TSC.formatDuration(0.1), '2h', 'a quick loop stays in hours');
  tester.assertEq(TSC.formatDuration(0), '', 'zero duration → empty');
  tester.assertEq(TSC.formatDuration(undefined), '', 'missing duration → empty');
  tester.assertEq(TSC.formatDuration(NaN), '', 'NaN duration → empty');
  // The day count is the SAME one the trip's end date derives from
  // (tdTripEndDate rounds the length), so the length and the ending agree.
  tester.assertEq(TSC.formatDuration(1.5), '2 days', 'rounding matches the end-date rule');
  // Duration type labels mirror the Trip Designer vocabulary.
  tester.assertEq(TSC.formatDurationType(0.5).label, 'Quick Trip', 'sub-day → Quick Trip');
  tester.assertEq(TSC.formatDurationType(1).label, 'Day Trip', '1 day → Day Trip');
  tester.assertEq(TSC.formatDurationType(2).label, '2-Day Trip', '2 days → 2-Day Trip');
  tester.assertEq(TSC.formatDurationType(3).label, 'Multi-Day Trek', '3 days → Multi-Day Trek');
  tester.assertEq(TSC.formatDurationType(6).label, 'Extended Trek', '6 days → Extended Trek');
  tester.assertEq(TSC.formatDurationType(0), null, 'zero days → no type');
  tester.assertEq(TSC.formatDurationType(undefined), null, 'missing days → no type');
  tester.assertEq(TSC.formatCrew('solo'), 'Solo', 'single person → Solo (not the raw state value)');
  tester.assertEq(TSC.formatCrew('solo,friend'), '2 people', 'two people → count');
  tester.assertEq(TSC.formatCrew(''), '', 'no crew → empty');
  // ── Pets are not people ──────────────────────────────────────────────
  // User report: one hiker with a dog read "2 people". The crew id list mixes
  // humans with pet companions (CrewPanel files those as `type: 'partner'`,
  // with `prt-*` ids), and the chip counted every entry.
  const CREW = [
    { memberId: 'exp-self', name: 'Alex', type: 'explorer' },
    { memberId: 'prt-rex', name: 'Rex', type: 'partner' },
    { memberId: 'exp-sam', name: 'Sam', type: 'explorer' },
  ];
  tester.assertEq(TSC.countCrewHumans('exp-self,prt-rex', CREW), 1,
    'a solo hiker with a dog is ONE person (got ' + TSC.countCrewHumans('exp-self,prt-rex', CREW) + ')');
  tester.assertEq(TSC.countCrewPets('exp-self,prt-rex', CREW), 1,
    'and the dog is counted as a companion, not as a person');
  // User report: with one hiker and a pet the chip read "Solo" while the
  // designer's crew row showed BOTH of them — the surfaces disagreed about
  // whether the pet is in the crew. "Solo" now means one person and nobody
  // else; a companion is stated beside the people count.
  tester.assertEq(TSC.formatCrew('exp-self,prt-rex', CREW), '1 person + 1 pet',
    'one hiker with a dog is "1 person + 1 pet", never "Solo"');
  tester.assertEq(TSC.formatCrew('exp-self,exp-sam,prt-rex', CREW), '2 people + 1 pet',
    'two hikers with a dog read "2 people + 1 pet" (the dog never joins the people count)');
  tester.assertEq(TSC.formatCrew('exp-self,prt-a,prt-b', [
    { memberId: 'exp-self', name: 'Alex', type: 'explorer' },
    { memberId: 'prt-a', name: 'Rex', type: 'partner' },
    { memberId: 'prt-b', name: 'Luna', type: 'partner' },
  ]), '1 person + 2 pets', 'the pet tail pluralises');
  tester.assertEq(TSC.formatCrew('exp-self,exp-sam', CREW), '2 people',
    'and with no companions the label is the plain people count');
  tester.assertEq(TSC.formatCrew('exp-self', CREW), 'Solo',
    'one person and nobody else is still "Solo"');
  tester.assertEq(TSC.countCrewHumans('prt-rex', CREW), 0,
    'a crew of only pets has no people to report');
  tester.assertEq(TSC.formatCrew('prt-rex', CREW), '',
    'and no chip at all rather than a fabricated "Solo"');
  // A pet recognised only by its `prt-*` id still does not count as a person.
  tester.assertEq(TSC.countCrewHumans('exp-self,prt-rex', [{ id: 'exp-self' }, { id: 'prt-rex' }]), 1,
    'the prt- id prefix is honoured when `type` is absent');
  // An id with no member behind it came from the user's own selection, so it
  // still counts — we must not silently drop a person we cannot resolve.
  tester.assertEq(TSC.countCrewHumans('exp-self,ghost-id', CREW), 2,
    'an unresolvable crew id still counts as a person');
  // With no member list at all we keep the raw count (the old behaviour)
  // rather than reporting "Solo" for a two-person trip.
  tester.assertEq(TSC.formatCrew('a,b', []), '2 people',
    'an unresolvable roster falls back to the raw id count, never to "Solo"');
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

// ─── Group 3-B: start/range chip formatting ─────────────────────────────────
tester.group('Group 3-B — start chip shows the trip range when a duration is set', function () {
  // Multi-day trip (same month) → "Aug 14 – 16" (end day collapses the month).
  tester.assertEq(TSC.formatStartRange('2026-08-14T06:00', 2), 'Aug 14 – 15', '2-day trip same month → Aug 14 – 15');
  // Single-day / sub-day trip → collapses to just the start date.
  tester.assertEq(TSC.formatStartRange('2026-08-14T06:00', 1), 'Aug 14', '1-day trip collapses to start date');
  tester.assertEq(TSC.formatStartRange('2026-08-14T06:00', 0.5), 'Aug 14', 'sub-day trip collapses to start date');
  // Range crossing into the next month keeps its own month prefix.
  tester.assertEq(TSC.formatStartRange('2026-08-30T06:00', 3), 'Aug 30 – Sep 1', 'cross-month range keeps month prefix');
  // No duration → falls back to the plain start date.
  tester.assertEq(TSC.formatStartRange('2026-08-14T06:00'), 'Aug 14', 'no duration → plain start date');
  tester.assertEq(TSC.formatStartRange(''), '', 'no date → empty');
  // buildChipList feeds the start chip the range when durationDays is present.
  const list = TSC.buildChipList({ startDate: '2026-08-14T06:00', durationDays: 3 });
  const startChip = list.filter(function (i) { return i.key === 'start'; })[0];
  tester.assert(startChip && startChip.label.indexOf('–') !== -1, 'start chip carries a range when a duration is present (got "' + (startChip && startChip.label) + '")');
  // Without durationDays the start chip stays a single date.
  const plain = TSC.buildChipList({ startDate: '2026-08-14T06:00' });
  const plainStart = plain.filter(function (i) { return i.key === 'start'; })[0];
  tester.assertEq(plainStart.label, 'Aug 14', 'start chip is a single date without a duration');
});

// ─── Group 4: syncChips hydration ────────────────────────────────────────────

// ─── Group 3-C: the shared hero subline ──────────────────────────────────
// ONE builder feeds both trip heroes (Dashboard hero-sub + Active Trip
// .ha-sub). The route states the plan's SHAPE — one-way →, round trip ↔ — and
// a trip that has not started yet falls back to a countdown.

tester.group('Group 3-C — buildHeroSubline: daylight · route, round trips, countdown', function () {
  tester.assertEq(
    TSC.formatHeroRoute({ originName: 'Ciudad Real, ES', destinationName: 'Ermita de la Estrella' }),
    'Ciudad Real, ES → Ermita de la Estrella',
    'a one-way route reads origin → destination');
  tester.assertEq(
    TSC.formatHeroRoute({ originName: 'Ciudad Real, ES', destinationName: 'Ermita de la Estrella', roundTrip: true }),
    'Ciudad Real, ES ↔ Ermita de la Estrella',
    'a round trip reads origin ↔ destination');

  const NOON = new Date(2026, 10, 18, 12, 0, 0);
  const sub = TSC.buildHeroSubline({
    originName: 'Ciudad Real, ES',
    destinationName: 'Ermita de la Estrella'
  }, { now: NOON, lat: 0, lon: 0 });
  // The runner's timezone decides day vs pre-dawn, so assert the READING, not
  // an hour: the line must state the daylight window when coordinates exist.
  tester.assert(/of daylight left|Sunrise in|until sunrise/.test(sub),
    'the sub states the daylight window when coordinates are known (got: ' + sub + ')');
  tester.assert(/<svg[^>]*ul-ico-svg|at-hero-sub-ico/.test(sub),
    'the sub uses a stroke SVG icon (got: ' + sub + ')');
  tester.assert(sub.indexOf(' · Ciudad Real, ES → Ermita de la Estrella') !== -1,
    'and the route rides the same line (got: ' + sub + ')');

  const startDate = new Date(2026, 10, 18, 14, 15, 0).toISOString();
  const countdown = TSC.buildHeroSubline({
    originName: 'Ciudad Real, ES',
    destinationName: 'Ermita de la Estrella',
    startDate: startDate
  }, { now: NOON });
  tester.assert(countdown.indexOf('Starts in 2h 15m') !== -1,
    'before the start with no coordinates the sub counts down (got: ' + countdown + ')');
  tester.assert(/<svg[^>]*ul-ico-svg|at-hero-sub-ico/.test(countdown),
    'the countdown sub uses a stroke SVG icon (got: ' + countdown + ')');
  tester.assert(countdown.indexOf('Ciudad Real, ES → Ermita de la Estrella') !== -1,
    'and still names the route (got: ' + countdown + ')');
});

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
  tester.assertEq(chips['duration']._txt, '2 days', 'duration chip label written');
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

// ─── Group 4-B: combined trip-type duration chip ────────────────────────────
// User request: the AT hero duration chip carries the trip type with the
// designer's td-rng-type green treatment — '⛺ 2-Day Trip · 2d' instead of
// the plain '⏱ 2d' pill. Opt-in via values.durationType.

tester.group('Group 4-B — duration chip combines the trip type (td-rng-type)', function () {
  const { container, chips } = makeContainer();
  TSC.syncChips(container, {
    location: 'Sierra',
    activity: 'hike',
    startDate: '2026-08-14T06:00',
    durationDays: 2,
    durationType: true,
  });
  // '2-Day Trip · 2d' said the length twice (user request: the type label
  // already counts the days). The tail survives only where the type label
  // carries no number of its own (Quick Trip = hours, Multi-Day / Extended
  // Trek) — pinned in Group 4-C.
  tester.assertEq(chips['duration']._txt, '2-Day Trip', 'type label that already counts days drops the redundant tail (got "' + chips['duration']._txt + '")');
  tester.assertEq(chips['duration']._ico, '⛺', 'duration chip icon is the type icon (got "' + chips['duration']._ico + '")');
  tester.assert(chips['duration'].classList.contains('td-rng-chip') && chips['duration'].classList.contains('td-rng-type'),
    'duration chip carries the td-rng-chip td-rng-type classes');
  // Sub-day trips keep the same combined treatment.
  const c2 = makeContainer();
  TSC.syncChips(c2.container, { durationDays: 0.5, durationType: true });
  tester.assertEq(c2.chips['duration']._txt, 'Quick Trip · 12h', 'sub-day combined chip (got "' + c2.chips['duration']._txt + '")');
  tester.assertEq(c2.chips['duration']._ico, '⚡', 'sub-day type icon');
  // A round trip states its shape beside the length (user request 2026-11-17):
  // 'Quick Trip · 2h' alone reads as a one-way two hours.
  const round = makeContainer();
  TSC.syncChips(round.container, { durationDays: 0.5, durationType: true, roundTrip: true });
  tester.assertEq(round.chips['duration']._txt, 'Quick Trip · 12h · Round trip',
    'a round trip is named on the duration chip (got "' + round.chips['duration']._txt + '")');
  tester.assertEq(round.chips['duration']._ico, '⚡', 'round trip keeps the type icon');
  TSC.syncChips(round.container, { durationDays: 2, durationType: true, roundTrip: true });
  tester.assertEq(round.chips['duration']._txt, '2-Day Trip · Round trip',
    'a type label that already counts days still states the shape (got "' + round.chips['duration']._txt + '")');
  TSC.syncChips(round.container, { durationDays: 0.5, durationType: true });
  tester.assertEq(round.chips['duration']._txt, 'Quick Trip · 12h',
    'a one-way trip says nothing about a round trip (got "' + round.chips['duration']._txt + '")');
  // Without durationType the chip stays the plain duration pill.
  const c3 = makeContainer();
  TSC.syncChips(c3.container, { durationDays: 2 });
  tester.assertEq(c3.chips['duration']._txt, '2 days', 'no durationType → plain duration label');
  tester.assert(!c3.chips['duration'].classList.contains('td-rng-type'),
    'no durationType → no td-rng-type class');
  // Re-sync from combined back to plain removes the stale classes.
  TSC.syncChips(container, { durationDays: 2 });
  tester.assert(!chips['duration'].classList.contains('td-rng-type'),
    're-sync to plain duration removes the td-rng-type class');
});

// ─── Group 4-C: no double length on the combined chip ──────────────────────
// The rule is per LABEL, not per duration: a label that already states the
// length ('Day Trip', '2-Day Trip') shows it once, a label that does not
// ('Quick Trip', 'Multi-Day Trek', 'Extended Trek') keeps the duration tail —
// otherwise the pill would lose the only number it has.

tester.group('Group 4-C — combined duration chip never repeats the length', function () {
  const oneDay = makeContainer();
  TSC.syncChips(oneDay.container, { durationDays: 1, durationType: true });
  tester.assertEq(oneDay.chips['duration']._txt, 'Day Trip', '1 day → Day Trip (no "· 1d")');

  const twoDay = makeContainer();
  TSC.syncChips(twoDay.container, { durationDays: 2, durationType: true });
  tester.assertEq(twoDay.chips['duration']._txt, '2-Day Trip', '2 days → 2-Day Trip (no "· 2d")');

  const multi = makeContainer();
  TSC.syncChips(multi.container, { durationDays: 4, durationType: true });
  tester.assertEq(multi.chips['duration']._txt, 'Multi-Day Trek · 4 days', 'label without a number keeps the length');

  const extended = makeContainer();
  TSC.syncChips(extended.container, { durationDays: 6, durationType: true });
  tester.assertEq(extended.chips['duration']._txt, 'Extended Trek · 6 days', 'extended trek keeps the length');

  const quick = makeContainer();
  TSC.syncChips(quick.container, { durationDays: 0.5, durationType: true });
  tester.assertEq(quick.chips['duration']._txt, 'Quick Trip · 12h', 'quick trip keeps the hours');

  // The plain (non-combined) pill is untouched by the rule.
  const plain = makeContainer();
  TSC.syncChips(plain.container, { durationDays: 3 });
  tester.assertEq(plain.chips['duration']._txt, '3 days', 'plain duration pill uses the ONE vocabulary');
});

// ─── Group 4-D: the crew chip is localized copy ─────────────────────────────
tester.group('Group 4-D — crew chip reads localized copy (EN + ES keys)', function () {
  const en = makeContainer();
  TSC.syncChips(en.container, { crew: 'solo' });
  tester.assertEq(en.chips['crew']._txt, 'Solo', 'EN fallback for a one-person crew');

  // Spanish via the shell's globalT bridge (the dictionary the app ships).
  const prevT = sandbox.window.globalT;
  sandbox.window.globalT = function (key) {
    if (key === 'designer.chip.crewSolo') return 'En solitario';
    if (key === 'designer.chip.crewPeople') return '{n} personas';
    if (key === 'designer.chip.crewPerson') return '1 persona';
    if (key === 'designer.chip.crewPet') return '1 mascota';
    if (key === 'designer.chip.crewPets') return '{n} mascotas';
    if (key === 'designer.chip.crewWithPets') return '{people} y {pets}';
    return '';
  };
  const es = makeContainer();
  TSC.syncChips(es.container, { crew: 'solo' });
  tester.assertEq(es.chips['crew']._txt, 'En solitario', 'ES crew label through globalT');
  const esTwo = makeContainer();
  TSC.syncChips(esTwo.container, { crew: 'a,b' });
  tester.assertEq(esTwo.chips['crew']._txt, '2 personas', 'ES count label interpolates {n}');
  // The companion tail is translated too — both {people} and {pets} resolve
  // through the dictionary, so no locale leaks an English count into it.
  const esPet = makeContainer();
  TSC.syncChips(esPet.container, {
    crew: 'exp-self,prt-rex',
    _crewMembers: [
      { memberId: 'exp-self', name: 'Alex', type: 'explorer' },
      { memberId: 'prt-rex', name: 'Rex', type: 'partner' },
    ],
  });
  tester.assertEq(esPet.chips['crew']._txt, '1 persona y 1 mascota',
    'ES one person + one pet says both halves in Spanish (its own join, not "+")');
  sandbox.window.globalT = prevT;
});

// ─── Group 4-E: an overnight plan is a SHAPE, not a length ─────────────────
tester.group('Group 4-E — overnight durationSource beats the sub-day length ladder', function () {
  // A real overnight draft: 20:00 today → tomorrow's sunrise ≈ 0.5d, and that
  // FRACTION is what the designer stores. Read as a number alone it said
  // "⚡ Quick Trip · 12h" for a trip that camps (user report).
  const overnight = TSC.buildChipList({
    startDate: '2026-09-17T20:00', durationDays: 0.5, durationType: true, durationSource: 'overnight'
  });
  const dur = overnight.filter(function (c) { return c.key === 'duration'; })[0];
  tester.assert(!!dur, 'an overnight plan still renders a duration chip');
  // The moon is the chip's ICON (tinted svgMoon, plain 🌙 when the icon
  // registry is absent) and the LABEL is emoji-free dictionary copy. The
  // dictionary used to carry the 🌙 inside the string, which made the mark
  // part of translatable text and could double it beside an icon.
  tester.assertEq(dur.icon, '\u{1F319}', 'the overnight chip owns the moon in its icon slot');
  tester.assertEq(dur.label, 'Overnight · 12h',
    'shape label (emoji-free) + stored length, never "Quick Trip"');
  tester.assertEq(dur.typeClass, true, 'keeps the designer type-chip treatment');

  // The SAME numbers with NO marker: the ambiguous case, and the window is
  // what answers it. 20:00 + 12h lands at 08:00 TOMORROW — the overnight
  // shape — so a draft saved before the shape field existed (or written by a
  // path that dropped it) still reads Overnight instead of "⚡ Quick Trip ·
  // 12h". The dashboard hero chip was the surface that proved a caller could
  // pass the length and forget the shape entirely.
  const derived = TSC.buildChipList({ startDate: '2026-09-17T20:00', durationDays: 0.5, durationType: true });
  const ddur = derived.filter(function (c) { return c.key === 'duration'; })[0];
  tester.assertEq(ddur.icon, '\u{1F319}', 'a marker-less plan that crosses the night derives the overnight shape');
  tester.assertEq(ddur.label, 'Overnight · 12h', 'the derived shape carries the same copy as the stored one');

  // The derivation is narrow on purpose — a genuine evening loop is untouched:
  // 18:45 + 2h ends the SAME day.
  const loop = TSC.buildChipList({ startDate: '2026-09-17T18:45', durationDays: 0.1, durationType: true });
  const ldur = loop.filter(function (c) { return c.key === 'duration'; })[0];
  tester.assertEq(ldur.icon, '⚡', 'a same-day evening loop stays a quick trip');
  tester.assertEq(ldur.label, 'Quick Trip · 2h', 'and keeps the quick-trip copy');

  // …and a late finish is late, not a sunrise: 22:30 + 3h ends at 01:30.
  const lateNight = TSC.buildChipList({ startDate: '2026-09-17T22:30', durationDays: 0.125, durationType: true });
  tester.assertEq(lateNight.filter(function (c) { return c.key === 'duration'; })[0].icon, '⚡',
    'a 01:30 finish is not the overnight shape');

  // A multi-day draft needs no derivation at all (the ladder answers it).
  const plain = TSC.buildChipList({ startDate: '2026-09-17T08:00', durationDays: 2, durationType: true });
  tester.assertEq(plain.filter(function (c) { return c.key === 'duration'; })[0].icon, '⛺',
    'a shapeless multi-day draft keeps the ladder label');

  // The shape wins over a MULTI-day length too: below 1 is the common case,
  // not the definition.
  const long = TSC.buildChipList({ durationDays: 2, durationType: true, durationSource: 'overnight' });
  tester.assertEq(long.filter(function (c) { return c.key === 'duration'; })[0].label,
    'Overnight · 2 days', 'the shape wins for a multi-day overnight plan as well');

  // Spanish through the shell's globalT bridge — the label is dictionary copy,
  // not a hardcoded English string.
  const prevT = sandbox.window.globalT;
  sandbox.window.globalT = function (key) {
    return key === 'designer.when.duration.overnight' ? 'Pernocta' : '';
  };
  const es = TSC.buildChipList({ durationDays: 0.5, durationType: true, durationSource: 'overnight' });
  tester.assertEq(es.filter(function (c) { return c.key === 'duration'; })[0].label,
    'Pernocta · 12h', 'the overnight label resolves through the shared dictionary');
  sandbox.window.globalT = prevT;

  // ── The moon must SURVIVE the i18n walk (user report: "overnight needs an
  // icon") without living in the dictionary. `[data-i18n]` elements are
  // rewritten to textContent from the dictionary, so a 🌙 shipped inside the
  // VALUE is re-applied on every walk and doubles the mark once the icon slot
  // also draws one. The chip therefore owns the mark in its icon slot and both
  // dictionaries stay text-only — checked in both locales and in both homes
  // (`globalReapplyI18n` merges the view's inline dict, which Object.assigns
  // this key last, OVER the imported bridge dict).
  const MOON = '\u{1F319}';
  const bridgeDict = fs.readFileSync(__dirname + '/../../js/i18n-dict.mjs', 'utf8');
  const viewDict = fs.readFileSync(__dirname + '/../views/TripDesignerView.html', 'utf8');
  const bridgeHits = bridgeDict.match(new RegExp("'designer\\.when\\.duration\\.overnight':\\s*'[^']*'", 'g')) || [];
  tester.assert(bridgeHits.length === 2 && bridgeHits.every(function (line) { return line.indexOf(MOON) === -1; }),
    'js/i18n-dict.mjs: the overnight label is text-only in both locales (the icon owns the moon)');
  const viewHit = new RegExp("'designer\\.when\\.duration\\.overnight':\\s*\\{ en: '([^']*)', es: '([^']*)' \\}").exec(viewDict);
  tester.assert(!!viewHit && viewHit[1].indexOf(MOON) === -1 && viewHit[2].indexOf(MOON) === -1,
    'TripDesignerView.html: the view dict (which overrides the bridge) is text-only in both locales');
  // …and a boot with no dictionary at all still renders the shape, with the
  // moon in the icon and the plain fallback word in the label.
  const bare = TSC.buildChipList({ durationDays: 0.5, durationType: true, durationSource: 'overnight' });
  tester.assertEq(bare.filter(function (c) { return c.key === 'duration'; })[0].label,
    'Overnight · 12h', 'the key-less fallback states Overnight without the emoji');
  tester.assertEq(bare.filter(function (c) { return c.key === 'duration'; })[0].icon,
    '\u{1F319}', 'and its icon still wears the moon');
});

// ─── Group 4-E2: resolveHeroTripName — the ONE naming rule for both heroes ───

tester.group('Group 4-E2 — resolveHeroTripName names a trip the same way on both heroes', function () {
  // User request 2026-11-18: the Active Trip hero must name the trip exactly
  // like the Dashboard hero. ONE resolver, so a destination suffix or a
  // coordinate format cannot exist on one surface only.
  tester.assertEq(TSC.resolveHeroTripName({ tripName: 'Summer Sierra Trek', destination: 'Lone Pine' }),
    'Summer Sierra Trek', 'the stored name wins, with no destination suffix added');
  tester.assertEq(TSC.resolveHeroTripName({ origin: 'Yosemite', destination: 'Lone Pine' }),
    'Yosemite', 'no name → the origin names the trip');
  tester.assertEq(TSC.resolveHeroTripName({ destination: 'Lone Pine', activity: 'hike' }),
    'Lone Pine', 'no name or origin → the destination');
  tester.assertEq(TSC.resolveHeroTripName({ activity: 'hike' }), 'hike', 'then the activity');
  tester.assertEq(TSC.resolveHeroTripName({}), 'Your trip', 'and a generic last resort (EN)');
  tester.assertEq(TSC.resolveHeroTripName({ tripName: 'Sierra (no-server-geocoder)' }),
    'Sierra', 'the geocoder marker is storage noise, never part of the name');

  // Bare coordinates are rounded by the shared parser the rest of the app uses.
  const prevRU = sandbox.window.RouteUiHelpers;
  sandbox.window.RouteUiHelpers = {
    coordinatePair: function () { return { lat: 40.4168, lon: -3.7038 }; },
  };
  tester.assertEq(TSC.resolveHeroTripName({ origin: '40.4168,-3.7038' }),
    '40.42, -3.70', 'bare coordinates render through the shared coordinate parser');
  if (prevRU === undefined) delete sandbox.window.RouteUiHelpers;
  else sandbox.window.RouteUiHelpers = prevRU;

  // A value with no letters is not a name: the home label answers — the
  // dashboard has always done this, and now the rule is shared.
  const prevStore = sandbox.window.globalLocationStore;
  sandbox.window.globalLocationStore = { homeLabel: function () { return 'Basecamp'; } };
  tester.assertEq(TSC.resolveHeroTripName({ origin: '40.4168,-3.7038' }), 'Basecamp',
    'a letterless name falls back to the home label');
  tester.assertEq(TSC.resolveHeroTripName({ tripName: 'Sierra Loop' }), 'Sierra Loop',
    'a real name is never replaced by the home label');
  if (prevStore === undefined) delete sandbox.window.globalLocationStore;
  else sandbox.window.globalLocationStore = prevStore;
});

// ─── Group 4-F: resolveDurationSource — the ONE shape reader ────────────────
tester.group('Group 4-F — resolveDurationSource accepts every spelling a draft may carry', function () {
  const spellings = ['durationSource', 'tripType', 'duration', 'isOvernight', 'stayOvernight', 'overnight'];
  spellings.forEach(function (k) {
    const v = {};
    v[k] = (k === 'isOvernight' || k === 'stayOvernight' || k === 'overnight') ? true : 'overnight';
    tester.assertEq(TSC.resolveDurationSource(v), 'overnight', '"overnight" is recognised on ' + k);
  });

  // Explicit non-overnight shapes pass through untouched rather than being
  // flattened to '' (a future shape must not be swallowed by this reader).
  tester.assertEq(TSC.resolveDurationSource({ durationSource: 'recommended' }), 'recommended',
    'another explicit source survives');

  // Nothing to go on: an ordinary day trip, an empty draft, junk input.
  tester.assertEq(TSC.resolveDurationSource({ durationDays: 1 }), '', 'a day trip has no shape');
  tester.assertEq(TSC.resolveDurationSource({}), '', 'an empty draft has no shape');
  tester.assertEq(TSC.resolveDurationSource(null), '', 'null is handled');
  tester.assertEq(TSC.resolveDurationSource({ durationDays: 0.5 }), '',
    'a sub-day fraction with no start date cannot be derived — no invented shape');
  tester.assertEq(TSC.resolveDurationSource({ startDate: '2026-09-17T20:00', durationDays: 3 }), '',
    'a multi-day trip is not an overnight shape');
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

// ─── Group 7: the crew chip counts PEOPLE, and its label is TEXT ─────────────

tester.group('Group 7 — a pet is neither a person nor markup in the crew chip', function () {
  const ROSTER = [
    { memberId: 'exp-self', name: 'Alex', type: 'explorer' },
    { memberId: 'prt-rex', name: 'Rex', type: 'partner' },
    { memberId: 'exp-sam', name: 'Sam', type: 'explorer' },
  ];
  // The chip's label goes through textContent, so the formatter must hand back
  // TEXT for every crew shape. (Reverted regression: formatCrew once returned a
  // `td-crew-stack` avatar block, which interpolated a raw member name into a
  // `title=` attribute and replaced the people count with a pet-inclusive list.)
  ['exp-self,prt-rex', 'exp-self,exp-sam,prt-rex', 'prt-rex', 'exp-self'].forEach(function (crew) {
    const label = TSC.formatCrew(crew, ROSTER);
    tester.assert(label.indexOf('<') === -1,
      'crew label for "' + crew + '" is text, not markup — got ' + JSON.stringify(label));
  });
  // The icon pluralises on the human count — the same count as the label — so a
  // dog can never make a one-person trip wear the group icon.
  const solo = TSC.buildChipList({ crew: 'exp-self,prt-rex', _crewMembers: ROSTER });
  tester.assertEq(solo.length, 1, 'a hiker + their dog still renders one crew chip');
  tester.assertEq(solo[0].icon, '\u{1F464}', 'one hiker + dog keeps the singular icon (got ' + solo[0].icon + ')');
  // The brand robot is the SOLO glyph, and a trip with a companion is not solo:
  // the chip states the companion in its label instead.
  tester.assert(!solo[0].iconHtml, 'a trip with a dog wears no robot glyph (it is not solo)');
  tester.assertEq(solo[0].label, '1 person + 1 pet', 'and its label names both of them');
  const trulySolo = TSC.buildChipList({ crew: 'exp-self', _crewMembers: ROSTER });
  tester.assert(trulySolo[0].iconHtml && trulySolo[0].iconHtml.indexOf('robot.svg') !== -1,
    'the robot still rides a truly solo chip (one person, no companions)');
  tester.assertEq(trulySolo[0].label, 'Solo', 'which is the only shape that reads "Solo"');
  const pair = TSC.buildChipList({ crew: 'exp-self,exp-sam,prt-rex', _crewMembers: ROSTER });
  tester.assertEq(pair[0].icon, '\u{1F465}', 'two hikers + a dog are a group');
  tester.assert(!pair[0].iconHtml, 'group chips wear no robot glyph');
  tester.assertEq(pair[0].label, '2 people + 1 pet', 'and the dog is stated, not counted as a person');
  tester.assertEq(TSC.buildChipList({ crew: 'prt-rex', _crewMembers: ROSTER }).length, 0,
    'a crew of only pets renders no crew chip at all');
  // Unresolvable roster → the old raw-count fallback, never a fabricated "Solo".
  tester.assertEq(TSC.buildChipList({ crew: 'a,b' })[0].label, '2 people',
    'no member list → raw id count, not "Solo"');
});

// ─── Report ──────────────────────────────────────────────────────────────────

const ok = tester.report();
process.exit(ok ? 0 : 1);

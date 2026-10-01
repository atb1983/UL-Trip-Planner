/**
 * DebriefWidget.tests.js — Trip Summary overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks from draft.
 *   4. Unmount clears slot.
 *   5. Handles missing draft gracefully.
 *
 * Run:    node src/views/widgets/DebriefWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'DebriefWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        setAttribute() {},
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  const deriveTripState = opts.deriveTripState || null;
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    atDeriveTripState: deriveTripState,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // The ONE distance resolver (js/trip-distance.mjs), run into the sandbox BEFORE the
  // module under test. It is reached through its frozen bridge, not an import, because
  // its consumers are INLINED includes / GAS-shaped IIFEs (PR-SEP-91). Without it every
  // call site silently answers the caller's fallback and these assertions report
  // "no distance" against a record that HAS one. PR-SEP-15 / D26.
  vm.runInContext(stripEsm(require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', '..', 'js', 'trip-distance.mjs'), 'utf8')),
    sb, { filename: 'trip-distance.mjs' });
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('DebriefWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountDebriefWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountDebriefWidget\s*=/.test(mjsSrc), 'unmount attached');
  });

  await tester.group('mount renders debrief card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefWidget(slot);
    t.assert(slot._innerHTML.indexOf('ov-debrief-card') !== -1, 'renders debrief card');
    t.assert(slot._innerHTML.indexOf('Trip Summary') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-debrief-stats') !== -1, 'renders stats container');
  });

  await tester.group('mount populates data bindings from draft via props', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const draft = {
      distance: 120,
      ascent: 4500,
      durationDays: 10,
      gearPacked: 8,
      gearTotal: 12,
    };
    sb.sandbox.window.mountDebriefWidget(slot, { draft: draft });
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-dist"'] === '120 km', 'distance shows 120 km');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-asc"'] === '4500 m', 'ascent shows 4500 m');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-days"'] === '10', 'days shows 10');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-packed"'] === '8 / 12', 'packed shows 8 / 12');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-badge"'] === 'Not Started',
      'badge shows Not Started when no trip state');
  });

  await tester.group('mount uses fallback field names', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const draft = {
      tripDistance: 30,
      tripAscent: 800,
      tripDays: 2,
      gearPacked: 4,
      gearTotal: 6,
    };
    sb.sandbox.window.mountDebriefWidget(slot, { draft: draft });
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-dist"'] === '30 km', 'distance from tripDistance');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-asc"'] === '800 m', 'ascent from tripAscent');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-days"'] === '2', 'days from tripDays');
  });

  await tester.group('mount reads trip state when atDeriveTripState is available', (t) => {
    const deriveTripState = function () { return 'complete'; };
    const sb = buildSandbox({
      deriveTripState: deriveTripState,
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefWidget(slot, { draft: { distance: 50 } });
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-badge"'] === 'Completed',
      'badge shows Completed when trip state is complete');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountDebriefWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  await tester.group('handles empty draft gracefully', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefWidget(slot, { draft: {} });
    t.assert(slot._innerHTML.indexOf('ov-debrief-card') !== -1, 'card still renders');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-dist"'] === '-- km',
      'distance shows -- km when empty');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-asc"'] === '-- m',
      'ascent shows -- m when empty');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-days"'] === '--',
      'days shows -- when empty');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-packed"'] === '-- / --',
      'packed shows -- / -- when empty');
  });

  // User request: after a trip is completed the design draft key is cleared
  // (atClearActiveTripState) — the debrief must fall back to the most recent
  // ARCHIVED history entry (mission_history_logs) so the card shows the real
  // completed trip instead of "--" everywhere.
  await tester.group('mount falls back to the archived history entry when the draft is cleared', (t) => {
    const archive = [{ missionParams: { distance: 25.4, durationDays: 0.15, origin: 'Mock City', activity: 'hike' } }];
    const sb = buildSandbox({ storage: { mission_history_logs: JSON.stringify(archive) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-dist"'] === '25.4 km',
      'archive fallback: real distance shows (got ' + slot._textByFingerprint['data-bind="ov-debrief-dist"'] + ')');
    t.assert(slot._textByFingerprint['data-bind="ov-debrief-days"'] === '4h',
      'archive fallback: sub-day trip shows hours, not 0.15 days (got ' + slot._textByFingerprint['data-bind="ov-debrief-days"'] + ')');

    // Whole-day archived trip keeps the day count on the Days tile.
    const archiveDays = [{ missionParams: { distance: 60, durationDays: 3 } }];
    const sb2 = buildSandbox({ storage: { mission_history_logs: JSON.stringify(archiveDays) } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountDebriefWidget(slot2);
    t.assert(slot2._textByFingerprint['data-bind="ov-debrief-days"'] === '3',
      'archive fallback: whole-day trip shows the day count');

    // Archive entry with top-level elevation (mission-style logs).
    const archiveElev = [{ elevationGain: 450, missionParams: { distance: 12 } }];
    const sb3 = buildSandbox({ storage: { mission_history_logs: JSON.stringify(archiveElev) } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountDebriefWidget(slot3);
    t.assert(slot3._textByFingerprint['data-bind="ov-debrief-asc"'] === '450 m',
      'archive fallback: elevation gain from the archived entry top level');

    // Shell-finish archive shape (user request): atArchiveCompletedTrip
    // now copies the real facts (distance/ascent/days) onto the entry TOP
    // level while missionParams stays the server result — the debrief must
    // read the top-level facts, not render "--" because the result lacks
    // them.
    const archiveFacts = [{ distance: 25.4, ascent: 900, durationDays: 3, missionParams: { activity: 'Hike' } }];
    const sbF = buildSandbox({ storage: { mission_history_logs: JSON.stringify(archiveFacts) } });
    vm.runInContext(stripEsm(mjsSrc), sbF.sandbox);
    const slotF = buildMockSlot();
    sbF.sandbox.window.mountDebriefWidget(slotF);
    t.assert(slotF._textByFingerprint['data-bind="ov-debrief-dist"'] === '25.4 km',
      'archive fallback: top-level distance fills the Dist tile (got ' + slotF._textByFingerprint['data-bind="ov-debrief-dist"'] + ')');
    t.assert(slotF._textByFingerprint['data-bind="ov-debrief-asc"'] === '900 m',
      'archive fallback: top-level ascent fills the Ascent tile');
    t.assert(slotF._textByFingerprint['data-bind="ov-debrief-days"'] === '3',
      'archive fallback: top-level durationDays fills the Days tile');

    // props.draft still wins over the archive.
    const sb4 = buildSandbox({ storage: { mission_history_logs: JSON.stringify([{ missionParams: { distance: 99 } }]) } });
    vm.runInContext(stripEsm(mjsSrc), sb4.sandbox);
    const slot4 = buildMockSlot();
    sb4.sandbox.window.mountDebriefWidget(slot4, { draft: { distance: 5 } });
    t.assert(slot4._textByFingerprint['data-bind="ov-debrief-dist"'] === '5 km',
      'props.draft takes precedence over the archive fallback');
  });

  // User request: gearPacked/gearTotal are computed live on the canvas and
  // NEVER persisted, so the old debrief always read "-- / --" on the Packed
  // tile. The widget now counts packed/total from the trip's own packed
  // list (totalList — draft or archived entry) and, when the trip carries
  // no list, from the user's gear closet (window.appDataStore.getGearList).
  await tester.group('mount shows real gear counts from the trip list / closet', (t) => {
    // (a) Trip's own packed list on the draft → counted, not "-- / --".
    const sbA = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    const draftA = {
      distance: 18, totalList: [
        { name: 'Tent', packed: true }, { name: 'Bag', packed: true },
        { name: 'Stove', packed: true }, { name: 'Pad', packed: false },
        { name: 'Extra', packed: false },
      ],
    };
    sbA.sandbox.window.mountDebriefWidget(slotA, { draft: draftA });
    t.assert(slotA._textByFingerprint['data-bind="ov-debrief-packed"'] === '3 / 5',
      'packed counted from the trip totalList (got ' + slotA._textByFingerprint['data-bind="ov-debrief-packed"'] + ')');
    // (b) No draft list/counts → live gear closet counts (real data).
    const sbB = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.appDataStore = {
      getGearList: function () {
        return [
          { name: 'Tent', packed: true }, { name: 'Bag', packed: true },
          { name: 'Stove', packed: true }, { name: 'Pad', packed: true },
          { name: 'Poles', packed: false }, { name: 'Fuel', packed: false },
        ];
      },
    };
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountDebriefWidget(slotB, { draft: { distance: 8 } });
    t.assert(slotB._textByFingerprint['data-bind="ov-debrief-packed"'] === '4 / 6',
      'packed counted from the gear closet when the draft has no list (got ' + slotB._textByFingerprint['data-bind="ov-debrief-packed"'] + ')');
    // (c) Draft-carried counts still win when NO list exists anywhere.
    const sbC = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountDebriefWidget(slotC, { draft: { gearPacked: 8, gearTotal: 12 } });
    t.assert(slotC._textByFingerprint['data-bind="ov-debrief-packed"'] === '8 / 12',
      'draft-carried counts kept when no list is available');
    // (d) Archived entry list feeds the same count after a completed trip.
    const archive = [{ missionParams: { distance: 30, totalList: [
      { name: 'Tent', packed: true }, { name: 'Bag', packed: true },
      { name: 'Stove', packed: true }, { name: 'Pad', packed: true },
      { name: 'Rope', packed: false },
    ] } }];
    const sbD = buildSandbox({ storage: { mission_history_logs: JSON.stringify(archive) } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountDebriefWidget(slotD);
    t.assert(slotD._textByFingerprint['data-bind="ov-debrief-packed"'] === '4 / 5',
      'packed counted from the archived entry totalList (got ' + slotD._textByFingerprint['data-bind="ov-debrief-packed"'] + ')');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

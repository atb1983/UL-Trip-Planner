/**
 * HeroRing.tests.js — Canonical completion/mission ring suite.
 * ==================================================================
 * SimpleTester pattern (mirrors src/components/TripSummaryChips.tests.js).
 * Loads src/components/HeroRing.mjs via vm.runInContext with a minimal
 * DOM mock, then exercises:
 *
 *   1. window.HeroRing API surface (html / sync / svgMarkup / geometry)
 *   2. html(): canonical structure (svg + two circles + num + total +
 *      label), idPrefix ids, valueBind data-bind, aria/title/label opts
 *   3. html(): total rendering ("/5") and no-total mode
 *   4. sync(): dashoffset math (0 → full ring, 100% → empty ring),
 *      number text, stroke color, aria/title, .hr-complete toggle
 *   5. svgMarkup(): circumference dasharray + fill id
 *
 * Run: `node src/components/HeroRing.tests.js`
 */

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
    console.log(`\nHeroRing: ${pass} passed, ${fail} failed`);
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

const fs = require('fs');
const vm = require('vm');

const src = fs.readFileSync(__dirname + '/HeroRing.mjs', 'utf8');
const sandbox = {
  window: {},
  console: console,
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const HR = sandbox.window.HeroRing;

// ─── Minimal ring-element mock for sync ─────────────────────────────────────
function makeRingEl() {
  const el = {
    _attrs: {},
    _classes: {},
    _fillStyle: {},
    _numHtml: '',
    querySelector: function (sel) {
      if (sel === '.hr-fill') return { style: el._fillStyle };
      if (sel === '.hr-num') return { set innerHTML(v) { el._numHtml = v; }, get innerHTML() { return el._numHtml; } };
      return null;
    },
    setAttribute: function (name, value) { el._attrs[name] = value; },
    classList: {
      toggle: function (name, force) { el._classes[name] = force; },
    },
  };
  return el;
}

tester.group('Group 1 — window.HeroRing API surface', function () {
  tester.assert(HR && typeof HR === 'object', 'HeroRing attached to window');
  tester.assert(typeof HR.html === 'function', 'HeroRing.html is a function');
  tester.assert(typeof HR.sync === 'function', 'HeroRing.sync is a function');
  tester.assert(typeof HR.svgMarkup === 'function', 'HeroRing.svgMarkup is a function');
  tester.assert(typeof HR.RADIUS === 'number' && HR.RADIUS === 40, 'RADIUS is 40');
  tester.assert(typeof HR.CIRC === 'number' && Math.abs(HR.CIRC - 251.32741228718345) < 0.0001, 'CIRC is 2π·40');
});

tester.group('Group 2 — html() builds the canonical structure', function () {
  const h = HR.html({ idPrefix: 'td-hero-ring', value: 0, total: 5, label: 'required', ariaLabel: 'Completion progress', title: '0 of 5 required fields complete', valueBind: 'at-ov-score-value' });
  tester.assert(h.indexOf('class="hr-ring"') !== -1 && h.indexOf('id="td-hero-ring"') !== -1, 'root .hr-ring carries the idPrefix id');
  tester.assert(h.indexOf('class="hr-svg"') !== -1 && h.indexOf('viewBox="0 0 100 100"') !== -1, 'svg is the 100x100 canonical ring');
  tester.assert((h.match(/<circle/g) || []).length === 2, 'two circles: track + fill');
  tester.assert(h.indexOf('class="hr-fill"') !== -1 && h.indexOf('id="td-hero-ring-fill"') !== -1, 'fill circle has class + idPrefix fill id');
  tester.assert(h.indexOf('stroke-dasharray="' + HR.CIRC + '"') !== -1 && h.indexOf('stroke-dashoffset="' + HR.CIRC + '"') !== -1, 'fill starts fully empty (offset = circumference)');
  tester.assert(h.indexOf('class="hr-num"') !== -1 && h.indexOf('id="td-hero-ring-num"') !== -1, 'number node has class + idPrefix num id');
  tester.assert(h.indexOf('class="hr-total"') !== -1 && h.indexOf('/5') !== -1, 'total span renders /5');
  tester.assert(h.indexOf('class="hr-label"') !== -1 && h.indexOf('required') !== -1, 'label rendered');
  tester.assert(h.indexOf('aria-label="Completion progress"') !== -1 && h.indexOf('title="0 of 5 required fields complete"') !== -1, 'aria + title from opts');
  tester.assert(h.indexOf('data-bind="at-ov-score-value"') !== -1, 'valueBind becomes data-bind on the number node');
  tester.assert(h.indexOf('data-hr-ring="1"') !== -1, 'data-hr-ring marker present');
});

tester.group('Group 3 — html() total/label variants', function () {
  const noTotal = HR.html({ value: 83 });
  tester.assert(noTotal.indexOf('class="hr-total"') === -1, 'no total span when total omitted');
  tester.assert(noTotal.indexOf('>83<') !== -1, 'value rendered when provided');
  const noLabel = HR.html({ value: 1, total: 100 });
  tester.assert(noLabel.indexOf('hr-label') === -1, 'no label node when label omitted');
});

tester.group('Group 3-B — html() compact mode omits number + label', function () {
  const compact = HR.html({ idPrefix: 'at-ov-score', value: 95, total: 100, label: 'Mission Score', ariaLabel: 'Mission score 95 of 100', title: 'Mission score 95 of 100', valueBind: 'at-ov-score-value', compact: true });
  tester.assert(compact.indexOf('class="hr-num"') === -1, 'compact mode omits the number node');
  tester.assert(compact.indexOf('class="hr-label"') === -1, 'compact mode omits the label node');
  tester.assert(compact.indexOf('aria-label="Mission score 95 of 100"') !== -1, 'compact mode keeps aria-label for tooltip');
  tester.assert(compact.indexOf('title="Mission score 95 of 100"') !== -1, 'compact mode keeps title for tooltip');
  tester.assert(compact.indexOf('id="at-ov-score"') !== -1 && compact.indexOf('id="at-ov-score-fill"') !== -1, 'compact mode keeps idPrefix ids');
});

tester.group('Group 4 — sync() hydrates fill + number + state', function () {
  const el = makeRingEl();
  HR.sync(el, 50, { total: 100, color: '#10b981', ariaLabel: 'Mission score 50 of 100', title: 'Mission score 50 of 100', completeClass: false });
  tester.assert(Math.abs(parseFloat(el._fillStyle.strokeDashoffset) - (HR.CIRC - 0.5 * HR.CIRC)) < 0.0001, '50/100 → dashoffset = half circumference');
  tester.assert(el._fillStyle.stroke === '#10b981', 'stroke color applied from opts.color');
  tester.assert(el._numHtml === '50<span class="hr-total">/100</span>', 'number text set with total span');
  tester.assert(el._attrs['aria-label'] === 'Mission score 50 of 100', 'aria-label set');
  tester.assert(el._attrs.title === 'Mission score 50 of 100', 'title set');
  tester.assert(el._classes['hr-complete'] === undefined, 'completeClass:false leaves the complete class untouched');

  const full = makeRingEl();
  HR.sync(full, 5, { total: 5 });
  tester.assert(Math.abs(parseFloat(full._fillStyle.strokeDashoffset) - 0) < 0.0001, '5/5 → dashoffset 0 (ring full)');
  tester.assert(full._classes['hr-complete'] === true, 'complete ring toggles .hr-complete');

  const empty = makeRingEl();
  HR.sync(empty, 0, { total: 5 });
  tester.assert(Math.abs(parseFloat(empty._fillStyle.strokeDashoffset) - HR.CIRC) < 0.0001, '0/5 → dashoffset = circumference (empty)');
});

tester.group('Group 5 — sync() clamps + coerces', function () {
  const el = makeRingEl();
  HR.sync(el, 120, { total: 100 });
  tester.assert(Math.abs(parseFloat(el._fillStyle.strokeDashoffset) - 0) < 0.0001, 'value > total clamps to full ring');
  const el2 = makeRingEl();
  HR.sync(el2, -5, { total: 100 });
  tester.assert(Math.abs(parseFloat(el2._fillStyle.strokeDashoffset) - HR.CIRC) < 0.0001, 'negative value clamps to empty ring');
  const el3 = makeRingEl();
  HR.sync(el3, 'oops', { total: 100 });
  tester.assert(el3._numHtml === '0<span class="hr-total">/100</span>', 'non-numeric value coerces to 0');
  const el4 = makeRingEl();
  HR.sync(el4, 50, { total: 100, completeClass: true });
  tester.assert(el4._classes['hr-complete'] === false, '50/100 is not complete');
});

const ok = tester.report();
process.exit(ok ? 0 : 1);

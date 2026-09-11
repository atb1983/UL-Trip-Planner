/**
 * CelestialFullWidget.tests.js — Celestial & Sky inspector panel tests.
 *
 * Run:    node src/views/widgets/CelestialFullWidget.tests.js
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
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'CelestialFullWidget.mjs'), 'utf8');
// The widget imports the shared CelestialCatalogue service. In the real shell
// that is an ESM import; `stripEsm` removes the import line here, so the
// catalogue source is concatenated ahead of the widget in the same vm script —
// the same inlining the include pipeline performs — keeping the
// `CelestialCatalogue` binding in scope for the widget body.
const CATALOGUE_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'services', 'CelestialCatalogue.mjs'), 'utf8');

function runWidget(sb) {
  vm.runInContext(stripEsm(CATALOGUE_SRC) + '\n' + stripEsm(mjsSrc), sb.sandbox);
}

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
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    atComputeLunarPhase: opts.atComputeLunarPhase || function() { return { phaseName: 'Waxing Crescent', illumination: 35 }; },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('CelestialFullWidget.mjs: static source check', (t) => {
    t.assert(/import\s+\{\s*CelestialCatalogue\s*\}\s+from\s+'\/js\/services\/CelestialCatalogue\.mjs'/.test(mjsSrc),
      'imports the shared constellation catalogue');
    t.assert(!/CONSTELLATIONS_BY_MONTH\s*=\s*\[/.test(mjsSrc), 'no local month table (single source)');
    t.assert(!/_constGrade|_constByName/.test(mjsSrc), 'no local grade/name helpers (single source)');
    t.assert(/window\.mountCelestialFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountCelestialFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('CelestialFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialFull(slot);
    t.assert(slot._innerHTML.indexOf('Celestial &amp; Sky') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('at-insp-celestial-tiles') !== -1, 'renders tiles');
  });

  await tester.group('mount populates lunar/sun data from draft', (t) => {
    const draft = { startDate: '2026-07-20' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeLunarPhase: function() { return { phaseName: 'New Moon', illumination: 5 }; }
    });
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-celestial-badge"'] !== undefined, 'badge populated');
    t.assert(slot._textByFingerprint['data-bind="at-insp-celestial-sunrise"'] !== undefined, 'sunrise populated');
  });

  await tester.group('constellations & visibility section (user request)', (t) => {
    const draft = { startDate: '2026-07-20' };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atComputeLunarPhase: function() { return { phaseName: 'New Moon', illumination: 5 }; }
    });
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialFull(slot);
    t.assert(slot._innerHTML.indexOf('Constellations') !== -1,
      'constellation section header rendered');
    t.assert(slot._innerHTML.indexOf('at-insp-celestial-const-list') !== -1,
      'constellation list container rendered');
    t.assert(slot._textByFingerprint['data-bind="at-insp-celestial-const-grade"'] !== undefined,
      'visibility grade populated');
    t.assert(!/CONSTELLATIONS_BY_MONTH\s*=\s*\[/.test(mjsSrc),
      'constellation table comes from the shared catalogue, not a local copy');
    // New moon (5% illum) → Excellent grade.
    t.assert(slot._textByFingerprint['data-bind="at-insp-celestial-const-grade"'] === 'Excellent',
      'grade is Excellent for a new-moon trip night');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountCelestialFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

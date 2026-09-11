/**
 * CelestialWidget.tests.js — Celestial & Sky overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks from draft.
 *   4. Unmount clears slot.
 *   5. Handles missing draft gracefully.
 *
 * Run:    node src/views/widgets/CelestialWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'CelestialWidget.mjs'), 'utf8');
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
  const computeLunarPhase = opts.computeLunarPhase || null;
  // Mirrors the real BaseWidget.header/container (see NotesWidget.tests.js
  // for the same contract): metaHtml/actionsHtml take precedence over
  // the plain meta param; container wraps the body with a labelled region.
  const mockBaseWidget = {
    header: (emoji, title, meta, opts) => {
      opts = opts || {};
      let html = '<div class="w-h"><span class="w-emoji">' + emoji + '</span>' +
        '<span class="w-title" id="' + (opts.titleId || '') + '">' + title + '</span>';
      if (opts.metaHtml) html += opts.metaHtml;
      else if (meta != null && meta !== '') html += '<span class="w-meta">' + meta + '</span>';
      if (opts.actionsHtml) html += '<span class="widget-actions">' + opts.actionsHtml + '</span>';
      html += '</div>';
      return html;
    },
    container: (body, extraClass, opts) => {
      opts = opts || {};
      return '<div class="widget ' + (extraClass || '') + '" role="region" aria-labelledby="' +
        (opts.labelledBy || '') + '">' + body + '</div>';
    }
  };
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    BaseWidget: mockBaseWidget,
    atComputeLunarPhase: computeLunarPhase,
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
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('CelestialWidget.mjs: static source check', (t) => {
    t.assert(/import\s+\{\s*CelestialCatalogue\s*\}\s+from\s+'\/js\/services\/CelestialCatalogue\.mjs'/.test(mjsSrc),
      'imports the shared constellation catalogue');
    t.assert(!/CONSTELLATIONS_BY_MONTH\s*=\s*\[/.test(mjsSrc), 'no local month table (single source)');
    t.assert(!/_constGrade|_constByName/.test(mjsSrc), 'no local grade/name helpers (single source)');
    t.assert(/window\.mountCelestialWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountCelestialWidget\s*=/.test(mjsSrc), 'unmount attached');
  });

  await tester.group('mount renders celestial card markup', (t) => {
    const sb = buildSandbox({});
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialWidget(slot);
    t.assert(slot._innerHTML.indexOf('celestial-widget') !== -1, 'renders celestial card');
    t.assert(slot._innerHTML.indexOf('Celestial') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-celestial-tiles') !== -1, 'renders tiles container');
    t.assert(slot._innerHTML.indexOf('ov-celestial-expand') !== -1, 'renders expand button');
  });

  await tester.group('mount populates data bindings from draft', (t) => {
    const computeLunarPhase = function () {
      return { phaseName: 'Waxing Gibbous', illumination: 68 };
    };
    const sb = buildSandbox({
      computeLunarPhase: computeLunarPhase,
    });
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialWidget(slot, { draft: { startDate: '2026-06-15' } });
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-lunar"'].indexOf('Waxing Gibbous') !== -1,
      'lunar phase name populated');
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-lunar"'].indexOf('68%') !== -1,
      'lunar illumination populated');
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-badge"'].indexOf('Waxing Gibbous') !== -1,
      'badge shows phase name');
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-sun"'] === '05:30–19:30',
      'sunrise/sunset for June');
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-star"'] === 'Good ★★☆',
      'stargaze rating for gibbous moon');
  });

  await tester.group('mount populates sun times by season', (t) => {
    const sb = buildSandbox({});
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialWidget(slot, { draft: { startDate: '2026-12-25' } });
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-sun"'] === '07:30–16:45',
      'sunrise/sunset for December (winter)');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountCelestialWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  await tester.group('handles empty draft gracefully', (t) => {
    const sb = buildSandbox({});
    runWidget(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialWidget(slot, { draft: {} });
    t.assert(slot._innerHTML.indexOf('celestial-widget') !== -1, 'card still renders');
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-sun"'] === '05:30–19:30',
      'sun shows the default-month fallback (stable on every day of the year)');
    t.assert(slot._textByFingerprint['data-bind="ov-celestial-star"'] === 'Good ★★☆',
      'stargaze shows default rating (no lunar data)');
    // Lunar name and badge are only set when atComputeLunarPhase returns data,
    // so they stay empty with an empty draft — not a bug.
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

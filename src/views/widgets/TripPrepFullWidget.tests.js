/**
 * TripPrepFullWidget.tests.js — Mission Navigator full inspector tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders the inspector chrome + prep-phase pillars + badge pct.
 *   3. Phase detection via mission flags (wrap → dead-weight review).
 *   4. Plugin matrix marks disabled plugins (auto-gated).
 *   5. Restore button clears dismissed suggestions and re-renders.
 *
 * Run:    node src/views/widgets/TripPrepFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripPrepFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'at-insp-trip-prep',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    _classesByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._classesByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const fp = 'id="' + idMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    querySelectorAll() { return []; },
    _mkNode(fp) {
      const self = this;
      const node = {
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        // The full widget writes the section HTML onto #at-insp-trip-prep-body;
        // fold it into the slot string so string assertions see the content.
        set innerHTML(v) { self._innerHTML += String(v); },
        get innerHTML() { return ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        classList: {
          add: function (name) { self._classesByFingerprint[fp].add(name); },
          remove: function (name) { self._classesByFingerprint[fp].delete(name); },
          contains: function (name) { return self._classesByFingerprint[fp].has(name); },
        },
        style: {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const localStorageMock = (opts.overrides && opts.overrides.localStorage) || {
    getItem() { return null; }, setItem() {}, removeItem() {},
  };
  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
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

  await tester.group('TripPrepFullWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripPrepFullWidget.mjs has NO `import ...;` statements');
    t.assert(/window\.mountTripPrepFull\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripPrepFull');
    t.assert(/window\.unmountTripPrepFull\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripPrepFull');
    t.assert(/WidgetRegistry\.register\('TripPrepFull'/.test(mjsSrc),
      'TripPrepFull registered in the WidgetRegistry');
  });

  await tester.group('mount renders inspector chrome + prep radar pillars', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepFull(slot, {});
    t.assert(slot._innerHTML.includes('at-insp-trip-prep'),
      'inspector panel chrome mounted');
    t.assert(slot._innerHTML.includes('data-panel-name="trip-prep"'),
      'inspector panel exposes the AT inline-panel contract name');
    t.assert(slot._innerHTML.includes('Go / No-Go Radar'),
      'prep phase shows the pre-trail radar section head');
    // Prep with no data: route + weather + gear + pitch pending, crew done → 1/5
    var badge = slot.querySelector('[data-bind="at-insp-trip-prep-badge"]');
    t.assert(badge && badge.textContent === '20% Ready',
      'badge shows 20% Ready (1/5 applicable pillars done)');
  });

  await tester.group('phase detection via mission flags (wrap → dead-weight review)', (t) => {
    const lsMock = {
      getItem: function (key) { return key === 'mission_completed_at' ? '2026-08-22T10:00:00Z' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepFull(slot, {});
    t.assert(slot._innerHTML.includes('Dead-Weight'),
      'completed mission renders the dead-weight gear review section');
    var badge = slot.querySelector('[data-bind="at-insp-trip-prep-badge"]');
    t.assert(badge && badge.textContent === '✅ Complete',
      'wrap phase badge shows Complete');
  });

  await tester.group('active phase: Trailhead Departure milestone renders WITHOUT check button (user request)', (t) => {
    const lsMock = {
      getItem: function (key) { return key === 'mission_deployed_at' ? '2026-08-22T10:00:00Z' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepFull(slot, {});
    t.assert(slot._innerHTML.includes('Live Trail Milestones'),
      'deployed mission renders the live milestones section');
    t.assert(slot._innerHTML.includes('Trailhead Departure'),
      'Trailhead Departure milestone still present');
    t.assert(!/aria-label="[^"]*Trailhead Departure[^"]*done"/.test(slot._innerHTML) &&
      !/class="tp-full-check"[^>]*aria-label="[^"]*Trailhead Departure/.test(slot._innerHTML),
      'Trailhead Departure has NO tp-full-check button');
  });

  await tester.group('plugin matrix marks disabled plugins (auto-gated)', (t) => {
    const lsMock = {
      getItem: function (key) { return key === 'plugin_pitch' ? 'false' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepFull(slot, {});
    t.assert(slot._innerHTML.includes('tp-full-plugin-card disabled'),
      'pitch plugin card renders the disabled state');
    t.assert(slot._innerHTML.includes('Connected Plugins Matrix'),
      'plugin matrix section rendered');
  });

  await tester.group('restore button clears dismissed suggestions and re-renders', (t) => {
    const lsMock = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['weather_shift']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepFull(slot, {});
    t.assert(slot._innerHTML.includes('tp-full-restore'),
      'restore control rendered when suggestions are dismissed');
    t.assert(slot._innerHTML.includes('Restore (1)'),
      'restore control shows the dismissed count');
    var clicks = (slot._clickHandlers.click || []).slice();
    t.assert(clicks.length > 0, 'restore button wired a click handler');
    clicks.forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(lsMock.getItem('td_guide_dismissed_suggestions') === null,
      'restore clears the dismissed-suggestions storage key');
  });

  await tester.group('unmountTripPrepFull clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepFull(slot, {});
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTripPrepFull(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

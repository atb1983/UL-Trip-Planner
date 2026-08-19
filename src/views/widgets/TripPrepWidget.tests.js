/**
 * TripPrepWidget.tests.js — active-trip dashboard widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount with draft populates packing progress, countdown, trailhead.
 *   3. Mount without draft shows fallback values.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/TripPrepWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripPrepWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-trip-prep',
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
      const attrMatch = /^\[data-bind="([^\"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    querySelectorAll(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        const matches = [];
        let idx = 0;
        while (this._innerHTML.indexOf(fp, idx) !== -1) {
          matches.push(this._mkNode(fp));
          idx = this._innerHTML.indexOf(fp, idx) + fp.length;
        }
        return matches;
      }
      return [];
    },
    _mkNode(fp) {
      const self = this;
      const style = {};
      self._classesByFingerprint[fp] = self._classesByFingerprint[fp] || new Set();
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        classList: {
          add: function (name) { self._classesByFingerprint[fp].add(name); },
          remove: function (name) { self._classesByFingerprint[fp].delete(name); },
          contains: function (name) { return self._classesByFingerprint[fp].has(name); },
        },
        style: style,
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
  const openedFullPanels = [];
  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    globalOpenWidgetFullPanel: function (name) { openedFullPanels.push(name); return true; },
    _openedFullPanels: openedFullPanels,
    navigator: { language: locale + '-XX' },
    globalShellMode: opts.overrides && opts.overrides.shellMode ? opts.overrides.shellMode : { set() {} },
    addEventListener() {},
    BaseWidget: {
      header: function (icon, title, extra, opts) {
        opts = opts || {};
        var meta = opts.metaHtml ? opts.metaHtml : '';
        return '<div class="w-h"><span class="w-emoji" aria-hidden="true">' + icon + '</span>' +
          '<span class="w-title" id="' + (opts.titleId || '') + '">' + title + '</span>' + meta + '</div>';
      },
      container: function (body, feature, opts) {
        opts = opts || {};
        var labelledBy = opts.labelledBy ? ' aria-labelledby="' + opts.labelledBy + '"' : '';
        return '<div class="widget ' + (feature || '') + '" role="region"' + labelledBy + '>' + body + '</div>';
      },
    },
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

  function minimalI18nDict() {
    return {
      'dashboard.widget.tripPrep.title':     { en: 'Active Trip Prep',        es: 'Preparación del Viaje' },
      'dashboard.widget.tripPrep.departs':   { en: 'Departs',                 es: 'Sale' },
      'dashboard.widget.tripPrep.trailhead': { en: 'Trailhead',               es: 'Inicio del sendero' },
      'dashboard.widget.tripPrep.milestone': { en: 'Milestone',               es: 'Hito' },
      'dashboard.widget.tripPrep.gearCheck': { en: 'Gear Check',              es: 'Revisión de equipo' },
      'dashboard.widget.tripPrep.idleTitle':     { en: 'Trip Preparation',       es: 'Preparación del Viaje' },
      'dashboard.widget.tripPrep.idleSubtitle':  { en: 'No active trip — plan one to get started.', es: 'Sin viaje activo — planifica uno para empezar.' },
    };
  }

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripPrepWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripPrepWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TripPrepWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountTripPrepWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripPrepWidget');
    t.assert(/window\.unmountTripPrepWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripPrepWidget');
  });

  await tester.group('card background rides the shared widget contract (normalized)', (t) => {
    // User request: all widget cards must share the same bg color + opacity.
    // The shared .widget / --widget-card-bg system (src/styles/styles/_widgets.css)
    // is the single source; the old bespoke var(--glass) shell made TripPrep
    // render a solid (opaque) card while every other card is translucent glass.
    t.assert(!/\.tp-widget-shell\{[^}]*background:/.test(mjsSrc),
      '.tp-widget-shell no longer sets its own card background (rides --widget-card-bg)');
    t.assert(/\.tp-widget-shell\{border:1px solid rgba\(99,102,241,0\.22\)\}/.test(mjsSrc),
      'the indigo border accent is preserved as TripPrep identity');
  });

  await tester.group('mount with draft populates packing progress, countdown, trailhead', (t) => {
    const i18n = minimalI18nDict();
    // Provide a gear checklist with 3 packed out of 5 items
    const lsMock = {
      getItem: function (key) {
        if (key === 'td_gear_checklist') return JSON.stringify([
          { packed: true }, { packed: true }, { packed: true },
          { packed: false }, { packed: false },
        ]);
        return null;
      },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Future start date (keep full ISO with time so Date.parse in
    // daysUntil() compares timestamps at the same UTC offset, avoiding
    // timezone truncation from .slice(0,10) → midnight UTC).
    var futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    sb.sandbox.window.mountTripPrepWidget(slot, {
      draft: {
        origin: 'Yosemite Valley',
        destination: 'Half Dome',
        activity: 'Hiking',
        startDate: futureDate,
        durationDays: 4,
      },
    });
    t.assert(slot._innerHTML.includes('trip-prep-widget'),
      'populated template mounted');
    // Packing progress: 3/5 → 60%
    var progressPct = slot.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(progressPct && progressPct.textContent === '3/5 packed (60%)',
      'packing progress shows 3/5 packed (60%)');
    // Countdown: 5d in future shows "5d left"
    var departs = slot.querySelector('[data-bind="tp-departs"]');
    t.assert(departs && departs.textContent === '5d left',
      'departs countdown shows 5d left');
    // Trailhead: origin → destination
    var trailhead = slot.querySelector('[data-bind="tp-trailhead"]');
    t.assert(trailhead && trailhead.textContent === 'Yosemite Valley → Half Dome',
      'trailhead shows origin → destination');
    // Gear check: 2 items need attention
    var gearcheck = slot.querySelector('[data-bind="tp-gearcheck"]');
    t.assert(gearcheck && gearcheck.textContent === '2 items need attention',
      'gear check shows 2 items need attention');
  });

  await tester.group('canonical object-shaped checklist {name:true} drives packing progress', (t) => {
    const i18n = minimalI18nDict();
    // ActiveTripView / GearPackCore write the canonical OBJECT shape
    // ({name: true/false}); the widget previously only read legacy arrays
    // and silently showed "0 packed" / "All set".
    const lsMock = {
      getItem: function (key) {
        if (key === 'td_gear_checklist') return JSON.stringify({
          Tent: true, 'Puffy Jacket': true, Stove: true, Quilt: false, 'Water Filter': false,
        });
        if (key === 'user_location_name') return 'Yosemite';
        return null;
      },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    var futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    sb.sandbox.window.mountTripPrepWidget(slot, {
      draft: { origin: 'Yosemite Valley', destination: 'Half Dome', activity: 'Hiking', startDate: futureDate, durationDays: 4 },
    });
    var progressPct = slot.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(progressPct && progressPct.textContent === '3/5 packed (60%)',
      'canonical object checklist: packing progress shows 3/5 packed (60%)');
    var gearcheck = slot.querySelector('[data-bind="tp-gearcheck"]');
    t.assert(gearcheck && gearcheck.textContent === '2 items need attention',
      'canonical object checklist: gear check shows 2 items need attention');
    var base = slot.querySelector('[data-bind="tp-base"]');
    t.assert(base && base.textContent === 'Base: Yosemite',
      'base row populated with home base name from user_location_name');
    var gearCell = slot.querySelector('#tp-gearcell');
    t.assert(gearCell && gearCell.classList.contains('tp-attention'),
      'gear cell switches to attention tint when items are unpacked');
  });

  await tester.group('clicking the Active Trip card opens the Trip Prep full panel', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Test', destination: 'Peak' } });
    t.assert(Array.isArray(slot._clickHandlers.click) && slot._clickHandlers.click.length > 0,
      'mount wires a click handler on the card');
    var before = sb.sandbox.window._openedFullPanels || [];
    slot._clickHandlers.click[0]({ target: { closest: function () { return null; } } });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('TripPrep') !== -1,
      'clicking the card opens TripPrep full panel via globalOpenWidgetFullPanel');
  });

  await tester.group('mount without draft shows idle state without action buttons', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: null });
    t.assert(slot._innerHTML.includes('trip-prep-widget'),
      'template mounted even without draft');
    t.assert(slot._innerHTML.indexOf('tp-gearcheck-btn') === -1,
      'no gear-check button in idle state');
    t.assert(slot._innerHTML.indexOf('tp-discard-btn') === -1,
      'no discard button in idle state');
    t.assert(slot.querySelector('[data-bind="tp-departs"]').textContent === '—',
      'idle: departs shows —');
    t.assert(slot.querySelector('[data-bind="tp-trailhead"]').textContent === '—',
      'idle: trailhead shows —');
    t.assert(slot.querySelector('[data-bind="tp-milestone"]').textContent === '—',
      'idle: milestone shows —');
    t.assert(slot.querySelector('[data-bind="tp-gearcheck"]').textContent === '—',
      'idle: gear check shows —');
  });

  await tester.group('locale="es" renders Spanish translations', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepWidget(slot, { locale: 'es', draft: null });
    // Idle subtitle has data-i18n and should be translated.
    t.assert(slot._innerHTML.includes('Sin viaje activo'),
      'locale=es: idle subtitle renders Spanish');
    t.assert(slot._innerHTML.indexOf('No active trip') === -1,
      'locale=es does NOT leak English idle subtitle');
  });

  await tester.group('unmountTripPrepWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Test' } });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTripPrepWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

/**
 * TripDialerWidget.tests.js — Mission Guide & Trip Preparation widget tests.
 *
 * Coverage (9 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Card background rides the shared widget contract.
 *   3. Mount with draft populates readiness %, countdown, trailhead, gear bind.
 *   4. Canonical object-shaped checklist {name:true} drives packing progress.
 *   5. Clicking the card opens the Trip Prep full panel.
 *   6. Mount without draft shows the idle state (phase-specific binds).
 *   7. Locale folding — en vs es.
 *   8. Proactive suggestions are DATA-gated (weather service must provide
 *      real rain > 40% at the start hour before the weather rule fires).
 *   9. Dismissal + plugin gating.
 *  10. Unmount clears slot.
 *
 * Run:    node src/views/widgets/TripDialerWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripDialerWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-trip-dialer',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    _classesByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._classesByFingerprint = {}; this._nodeHandlers = {}; this._clickHandlers = {}; },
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
      self._classesByFingerprint = self._classesByFingerprint || {};
      self._classesByFingerprint[fp] = self._classesByFingerprint[fp] || new Set();
      self._nodeHandlers = self._nodeHandlers || {};
      self._nodeHandlers[fp] = self._nodeHandlers[fp] || {};
      const nodeHandlers = self._nodeHandlers[fp];
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        _handlers: nodeHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
          if (!nodeHandlers[type]) nodeHandlers[type] = [];
          nodeHandlers[type].push(fn);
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
  // Optional data-gated weather seam: when overrides.weatherData is supplied,
  // the widget's readWeatherData() resolves it (rain rule becomes testable).
  if (opts.overrides && opts.overrides.weatherData) {
    win.__tdWeatherService = { getWeatherData: function () { return opts.overrides.weatherData; } };
  }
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
    'dashboard.widget.tripDialer.title':        { en: 'Trip Dialer', es: 'Sintonizador de Viaje' },
    'dashboard.widget.tripDialer.idleSubtitle': { en: 'No active trip draft loaded. Open Trip Designer to begin.', es: 'Sin viaje activo — planifica uno para empezar.' },
    'dashboard.widget.tripDialer.readyPct':     { en: '{pct}% Ready', es: '{pct}% Listo' },
    'dashboard.widget.tripDialer.departDays':   { en: '{d}d left', es: 'quedan {d} d' },
    'dashboard.widget.tripDialer.gearPkd':      { en: '{packed}/{total} pkd', es: '{packed}/{total} empaq.' },
  };
}

// Rain > 40% at 08:00 local (start-hour default) so the weather rule fires.
function weatherDataWithRainAt8() {
  const hour8 = Math.floor(new Date(new Date().setHours(8, 0, 0, 0)).getTime() / 1000);
  return {
    days: [{ wind: 12, hourly: [{ dt: hour8, rain: 60, wind: 12, temp: 18 }] }],
    current: { wind: 8, rain: 60, temp: 18, condition: 'Partly cloudy' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripDialerWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripDialerWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TripDialerWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountTripDialerWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripDialerWidget');
    t.assert(/window\.unmountTripDialerWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripDialerWidget');
    // The dismiss ✕ must neutralize the legacy unscoped _forms.css leaks
    // (button { width:100%; margin-top:10px; padding:20px } + margin-top:25px)
    // that pushed it downwards (AGENTS.md §5.2 pattern: width:auto/margin:0).
    t.assert(/\.tp-btn-dismiss\{[^}]*width:auto;margin:0;box-sizing:border-box/.test(mjsSrc),
      '.tp-btn-dismiss neutralizes the _forms.css button leak (width:auto;margin:0;box-sizing:border-box)');
    t.assert(!/\.tp-btn-dismiss\{[^}]*margin-top/.test(mjsSrc),
      '.tp-btn-dismiss carries no residual margin-top from the _forms.css leak');
  });

  await tester.group('card background rides the shared widget contract (normalized)', (t) => {
    t.assert(!/\.tp-widget-shell\{[^}]*background:/.test(mjsSrc),
      '.tp-widget-shell no longer sets its own card background (rides --widget-card-bg)');
    t.assert(/\.tp-widget-shell\{border:1px solid rgba\(99,102,241,0\.22\)\}/.test(mjsSrc),
      'the indigo border accent is preserved as TripDialer identity');
    // Canonical chrome compliance (user request: the card must match its
    // grid siblings): no ::before top-line override, no custom .tp-header
    // styles — the shared .widget::before + .w-h header apply instead.
    t.assert(!/\.tp-widget-shell::before/.test(mjsSrc),
      'no ::before top-accent override — shared .widget::before applies');
    t.assert(!/\.tp-header\{/.test(mjsSrc),
      'no custom .tp-header CSS — canonical .w-h chrome is used');
    t.assert(/\.tp-widget-shell \.w-meta\.tp-badge-pulse\{animation:tp-pulse/.test(mjsSrc),
      'on-trail pulse survives as a .w-meta modifier (canonical badge chrome)');
  });

  await tester.group('mount with draft populates readiness %, countdown, trailhead', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      getItem: function (key) {
        if (key === 'td_gear_checklist') return JSON.stringify([
          { packed: true }, { packed: true }, { packed: true },
          { packed: false }, { packed: false },
        ]);
        // Emergency contact set → the Crew & SOS pillar is genuinely green.
        if (key === 'td_user_profile') return JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' });
        return null;
      },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    var futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: {
        origin: 'Yosemite Valley',
        destination: 'Half Dome',
        activity: 'Hiking',
        startDate: futureDate,
        durationDays: 4,
      },
    });
    t.assert(slot._innerHTML.includes('trip-dialer-widget'),
      'populated template mounted');
    // Canonical header chrome: .w-h row with the shared .w-meta pill
    // (separator line + title/icon scale + in-header ⋯ trigger all come
    // from the shared .widget .w-h rules, matching the grid siblings).
    t.assert(slot._innerHTML.includes('class="w-h"'),
      'header renders the canonical .w-h row');
    t.assert(slot._innerHTML.indexOf('class="w-meta warning" data-bind="tp-pill"') !== -1,
      'readiness pill renders as the canonical .w-meta.warning badge');
    // Readiness: 2/5 applicable pillars done (route + crew) → 40%
    var progressPct = slot.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(progressPct && progressPct.textContent === '40%',
      'readiness radar shows 40% (route + crew done, weather/gear/pitch pending)');
    // Countdown: 5d in future shows "5d left"
    var departs = slot.querySelector('[data-bind="tp-departs"]');
    t.assert(departs && departs.textContent === '5d left',
      'departs countdown shows 5d left');
    // Trailhead: origin → destination
    var trailhead = slot.querySelector('[data-bind="tp-trailhead"]');
    t.assert(trailhead && trailhead.textContent === 'Yosemite Valley → Half Dome',
      'trailhead shows origin → destination');
    // Gear check: 3 of 5 packed
    var gearcheck = slot.querySelector('[data-bind="tp-gearcheck"]');
    t.assert(gearcheck && gearcheck.textContent === '3/5 pkd',
      'gear check shows 3/5 pkd');
  });

  await tester.group('canonical object-shaped checklist {name:true} drives packing progress', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      getItem: function (key) {
        if (key === 'td_gear_checklist') return JSON.stringify({
          Tent: true, 'Puffy Jacket': true, Stove: true, Quilt: false, 'Water Filter': false,
        });
        if (key === 'user_location_name') return 'Yosemite';
        // Emergency contact set → the Crew & SOS pillar is genuinely green.
        if (key === 'td_user_profile') return JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' });
        return null;
      },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    var futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: { origin: 'Yosemite Valley', destination: 'Half Dome', activity: 'Hiking', startDate: futureDate, durationDays: 4 },
    });
    var progressPct = slot.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(progressPct && progressPct.textContent === '40%',
      'canonical object checklist: readiness radar shows 40%');
    var gearcheck = slot.querySelector('[data-bind="tp-gearcheck"]');
    t.assert(gearcheck && gearcheck.textContent === '3/5 pkd',
      'canonical object checklist: gear check shows 3/5 pkd');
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Test', destination: 'Peak' } });
    t.assert(Array.isArray(slot._clickHandlers.click) && slot._clickHandlers.click.length > 0,
      'mount wires a click handler on the card');
    var before = sb.sandbox.window._openedFullPanels || [];
    slot._clickHandlers.click[0]({ target: { closest: function () { return null; } } });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('TripDialer') !== -1,
      'clicking the card opens TripDialer full panel via globalOpenWidgetFullPanel');
  });

  await tester.group('mount without draft shows idle state without action buttons', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: null });
    t.assert(slot._innerHTML.includes('trip-dialer-widget'),
      'template mounted even without draft');
    t.assert(slot._innerHTML.indexOf('tp-gearcheck-btn') === -1,
      'no gear-check button in idle state');
    t.assert(slot._innerHTML.indexOf('tp-discard-btn') === -1,
      'no discard button in idle state');
    t.assert(slot._innerHTML.includes('tp-all-clear'),
      'idle: all-clear prompt shown');
    t.assert(slot.querySelector('[data-bind="tp-trailhead"]').textContent === '—',
      'idle: trailhead shows —');
    t.assert(slot.querySelector('[data-bind="tp-milestone"]').textContent === '—',
      'idle: milestone shows —');
    // Phase-specific metric binds: the prep-only binds must NOT render in idle.
    t.assert(slot.querySelector('[data-bind="tp-departs"]') === null,
      'idle: departs metric bind is prep-phase-specific (absent)');
    t.assert(slot.querySelector('[data-bind="tp-gearcheck"]') === null,
      'idle: gear metric bind is prep-phase-specific (absent)');
  });

  await tester.group('gear metric hidden when the gearManager plugin is off', (t) => {
    const i18n = minimalI18nDict();
    const futureDate = new Date(Date.now() + 5 * 86400000);
    // YYYY-MM-DDTHH:MM local, matching the draft convention.
    const pad = (n) => String(n).padStart(2, '0');
    const startDate = futureDate.getFullYear() + '-' + pad(futureDate.getMonth() + 1) + '-' + pad(futureDate.getDate())
      + 'T08:00';
    // (a) gearManager ON (default) → the 🎒 tp-gearcheck metric renders.
    const sbOn = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbOn.sandbox);
    const slotOn = buildMockSlot();
    sbOn.sandbox.window.mountTripDialerWidget(slotOn, {
      draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'Hiking', startDate: startDate, durationDays: 2 },
    });
    t.assert(slotOn.querySelector('[data-bind="tp-gearcheck"]') !== null,
      'gearManager on: tp-gearcheck metric renders');

    // (b) gearManager OFF → the tp-gearcheck metric is omitted, but the
    //     departs/weather metrics and the n/a gear pillar still show.
    const sbOff = buildSandbox({ overrides: {
      i18nDict: i18n,
      localStorage: {
        getItem: function (key) {
          if (key === 'plugin_gearManager') return 'false';
          // Emergency contact set → the Crew & SOS pillar is genuinely green.
          if (key === 'td_user_profile') return JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' });
          return null;
        },
        setItem: function () {}, removeItem: function () {},
      },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountTripDialerWidget(slotOff, {
      draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'Hiking', startDate: startDate, durationDays: 2 },
    });
    t.assert(slotOff.querySelector('[data-bind="tp-gearcheck"]') === null,
      'gearManager off: tp-gearcheck metric is omitted');
    t.assert(slotOff.querySelector('[data-bind="tp-departs"]') !== null,
      'gearManager off: departs metric still renders');
    // The gear pillar is excluded from the readiness radar when the plugin is
    // off: 2 applicable pillars done (route + crew) of 4 → 50% (vs 40% with
    // the gear pillar applicable).
    var progressPctOff = slotOff.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(progressPctOff && progressPctOff.textContent === '50%',
      'gearManager off: readiness radar skips the gear pillar (50%, got ' + (progressPctOff && progressPctOff.textContent) + ')');
  });

  await tester.group('locale="es" renders Spanish translations', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { locale: 'es', draft: null });
    t.assert(slot._innerHTML.includes('Sin viaje activo'),
      'locale=es: idle subtitle renders Spanish');
    t.assert(slot._innerHTML.indexOf('No active trip draft') === -1,
      'locale=es does NOT leak English idle subtitle');
    t.assert(slot._innerHTML.includes('Sintonizador de Viaje'),
      'locale=es: header title renders Spanish');
  });

  await tester.group('proactive suggestions are data-gated (weather rule needs real rain)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00:00Z' }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        // Contact set → crew_sos rule stays silent, keeping the count at 4.
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // span: 2 exercises the full 2-column suggestion feed (mock slots report
    // width 0 → 1-slot mode, which only shows the first suggestion).
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    t.assert(slot._innerHTML.includes('tp-sug-weather'),
      'weather rule fires when the service reports rain > 40% at the start hour');
    t.assert(slot._innerHTML.includes('tp-act-shift'),
      '1-tap shift action button is present');
    t.assert(slot._innerHTML.includes('1 of 4'),
      'carousel counter indicates 4 suggestions available');

    // Stepping to next suggestion in carousel reveals the gear suggestion
    const nextBtn = slot.querySelector('#tp-sug-next');
    (nextBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(slot._innerHTML.includes('tp-sug-gear'),
      'stepping to next suggestion reveals gear suggestion from real unpacked checklist');
  });

  await tester.group('weather rule stays silent WITHOUT a weather service (no fabricated facts)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    // NOTE: no weatherData override → readWeatherData() returns null.
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    t.assert(!slot._innerHTML.includes('tp-sug-weather'),
      'no weather suggestion when the weather seam provides no data');
    t.assert(slot._innerHTML.includes('tp-sug-gear'),
      'gear suggestion (real checklist data) still renders');
  });

  await tester.group('dismissing suggestion suppresses it from rendering', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        td_guide_dismissed_suggestions: JSON.stringify(['weather_shift'])
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    t.assert(!slot._innerHTML.includes('tp-sug-weather'),
      'dismissed weather suggestion is not rendered');
    t.assert(slot._innerHTML.includes('tp-sug-gear'),
      'un-dismissed gear pack suggestion is rendered next in priority');
  });

  await tester.group('disabled plugin suppresses its suggestions (plugin gating)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        td_gear_checklist: JSON.stringify({ Tent: true }),
        plugin_weather: 'false'
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    t.assert(!slot._innerHTML.includes('tp-sug-weather'),
      'disabled weather plugin does not render weather suggestion even with data');
  });

  await tester.group('Trip score suggestion is Insights-gated (no score without the insights plugin)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // Low score available: with insights ON the suggestion must render...
    sb.sandbox.window.atComputeTripScore = function () { return { score: 30 }; };
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotA._innerHTML.includes('tp-sug-score'),
      'insights ON + low score: score suggestion renders');
    // ...but with the insights plugin DISABLED the score must never appear
    // (user request: "Trip score 0/100 ... is showing even when trip
    // insights plugin is not enabled — don't show the Trip score").
    lsMock._store.plugin_insights = 'false';
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(!slotB._innerHTML.includes('tp-sug-score') && !slotB._innerHTML.includes('Trip score'),
      'insights OFF + low score: score suggestion suppressed (no Trip score mention)');
  });

  await tester.group('passed start time: countdown reads Start passed, not Xd left / Departed', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {},
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // (a) Start datetime in the past → "Start passed" (user request: it used
    //     to read "⏰ 1d left" even though the start time had passed, and
    //     later "Departed" — but the trip has NOT started yet, so it reads
    //     "Start passed" and the suggestion offers Update Start).
    const pastDate = new Date(Date.now() - 2 * 86400000).toISOString();
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', startDate: pastDate, durationDays: 3 }, span: 2 });
    const departsA = slotA.querySelector('[data-bind="tp-departs"]');
    t.assert(departsA && departsA.textContent === 'Start passed',
      'passed start: countdown reads Start passed (got ' + (departsA && departsA.textContent) + ')');
    // (b) Future start still counts down normally.
    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', startDate: futureDate, durationDays: 3 }, span: 2 });
    const departsB = slotB.querySelector('[data-bind="tp-departs"]');
    t.assert(departsB && departsB.textContent === '5d left',
      'future start: countdown still shows 5d left (got ' + (departsB && departsB.textContent) + ')');
  });

  await tester.group('prep phase: paperwork recommendation + What\'s next? hint', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    // (a) Pre-trip paperwork suggestion (docs/permissions/visa/physical map).
    //     Higher-priority rules (crew_sos, camp_pitch) are dismissed so the
    //     carousel shows the paperwork card.
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['crew_sos', 'camp_pitch']);
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotA._innerHTML.includes('tp-sug-docs')
      && slotA._innerHTML.includes('documentation, permits/visa')
      && slotA._innerHTML.includes('physical map'),
      'prep: paperwork + offline-map recommendation renders');
    // User request: the pre-trip checklist is gated to REAL trips — a
    // Quick Trip (2-3h, durationDays 0.1) must NOT get the paperwork
    // suggestion. The mount prefers the localStorage draft over props, so
    // the quick-trip duration goes into the store (mirrors production).
    lsMock._store.td_shell_designer_draft = JSON.stringify({ origin: 'Yosemite', durationDays: 0.1 });
    const slotQuick = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotQuick, { span: 2 });
    t.assert(slotQuick._innerHTML.indexOf('tp-sug-docs') === -1,
      'prep: quick trip (2h) does NOT render the pre-trip paperwork suggestion');
    // The quick-trip mount wrote a trip fingerprint + possibly reset
    // dismissals (identity change) — undo both so the (b) sub-case below
    // starts from the same clean state as before.
    lsMock._store.td_guide_dismissals_trip_key = '';
    lsMock._store.td_guide_dismissed_suggestions = '';
    lsMock._store.td_shell_designer_draft = JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' });
    // "What's next?" must NOT render while suggestions are showing (no
    // duplicate banners — spec §5).
    t.assert(slotA._innerHTML.indexOf('data-bind="tp-whats-next"') === -1,
      'prep: What\'s next hint is hidden while suggestions are showing');

    // (b) Dismiss every suggestion → the hint appears in the suggestion
    //     column (sibling of the suggestion area, BEFORE the tracker box).
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_sos']);
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    const hintIdx = slotB._innerHTML.indexOf('data-bind="tp-whats-next"');
    const trackerIdx = slotB._innerHTML.indexOf('class="tp-tracker-box"');
    t.assert(hintIdx !== -1 && hintIdx < trackerIdx,
      'prep: all dismissed → hint renders in the suggestion column before the tracker (got hint@' + hintIdx + ' tracker@' + trackerIdx + ')');
    // User request: "What's next?" is its own BOLD label on the first line
    // with the hint text BELOW it — the message element (data-bind) carries
    // only the hint, and the .tp-wn-title carries the bold label.
    const whatsNext = slotB.querySelector('[data-bind="tp-whats-next"]');
    const wnTitleIdx = slotB._innerHTML.indexOf('class="tp-wn-title"');
    const wnMsgIdx = slotB._innerHTML.indexOf('data-bind="tp-whats-next"');
    t.assert(wnTitleIdx !== -1 && wnMsgIdx !== -1 && wnMsgIdx > wnTitleIdx,
      'prep: What\'s next renders as its own bold label ABOVE the hint text (title@' + wnTitleIdx + ' msg@' + wnMsgIdx + ')');
    t.assert(whatsNext && whatsNext.textContent.indexOf('What\u2019s next') === -1 &&
      whatsNext.textContent.indexOf('briefing') !== -1,
      'prep: the hint text sits below the label without repeating it (got ' + (whatsNext && whatsNext.textContent) + ')');

    // (c) The paperwork action writes the checklist into My notes (user
    //     request: "Add to My notes — it adds the suggestion items to my
    //     notes") AND opens the My Notes widget (dismissing the suggestion).
    const docsBtn = slotA.querySelector('#tp-act-docs');
    (docsBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    const opened = sb.sandbox.window._openedFullPanels;
    t.assert(opened.indexOf('Notes') !== -1,
      'prep: paperwork action opens the My Notes widget');
    const storedNotes = lsMock._store.td_notes ? JSON.parse(lsMock._store.td_notes) : [];
    t.assert(Array.isArray(storedNotes) && storedNotes.length === 1 &&
      storedNotes[0].text.indexOf('documentation, permits/visa') !== -1,
      'prep: Add to My notes appends the suggestion text into td_notes (got ' + JSON.stringify(storedNotes) + ')');

    // (d) Briefing What's next buttons render and wire to confirm-weather & start-trip
    //     (all prep suggestions dismissed first, so the hint is visible).
    const sbD = buildSandbox({ overrides: { i18nDict: i18n, localStorage: {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_sos']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerWidget(slotD, { draft: { origin: 'Origin', destination: 'Dest' } });
    t.assert(slotD._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') !== -1,
      'prep: Confirm Forecast button renders in What\u2019s next hint');
    t.assert(slotD._innerHTML.indexOf('id="tp-act-wn-start-trip"') !== -1,
      'prep: Start Trip button renders in What\u2019s next hint');
    let deployed = false;
    sbD.sandbox.window.globalDeployActiveTrip = function () { deployed = true; };
    const startTripBtn = slotD.querySelector('#tp-act-wn-start-trip');
    (startTripBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(deployed === true, 'prep: Start Trip button triggers globalDeployActiveTrip');

    // (e) Freezing hazard: with gearManager ON, Check Gear button renders; with gearManager OFF, no button and advice text highlighted
    const sbE = buildSandbox({ overrides: { i18nDict: i18n, weatherData: { current: { temp: -8 } } } });
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    const slotE1 = buildMockSlot();
    sbE.sandbox.window.mountTripDialerWidget(slotE1, { draft: { origin: 'Origin' }, span: 2 });
    t.assert(slotE1._innerHTML.indexOf('id="tp-sug-freeze"') !== -1 && slotE1._innerHTML.indexOf('Check Gear') !== -1,
      'freezing hazard with gearManager ON: Check Gear button renders');

    const lsMockE2 = {
      _store: { plugin_gearManager: 'false' },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbE2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockE2, weatherData: { current: { temp: -8 } } } });
    vm.runInContext(stripEsm(mjsSrc), sbE2.sandbox);
    const slotE2 = buildMockSlot();
    sbE2.sandbox.window.mountTripDialerWidget(slotE2, { draft: { origin: 'Origin' }, span: 2 });
    t.assert(slotE2._innerHTML.indexOf('id="tp-sug-freeze"') !== -1,
      'freezing hazard with gearManager OFF: suggestion still renders');
    t.assert(slotE2._innerHTML.indexOf('Check Gear') === -1,
      'freezing hazard with gearManager OFF: Check Gear button is NOT rendered');
    t.assert(slotE2._innerHTML.indexOf('<strong>Pack thermal insulation & sub-zero gear.</strong>') !== -1 || slotE2._innerHTML.indexOf('Pack thermal insulation') !== -1,
      'freezing hazard with gearManager OFF: advice text is highlighted');
  });

  // Helper: mount the widget with all prep suggestions dismissed so the
  // "What's next?" briefing hint renders, then return the slot.
  function mountBriefingHint(sb) {
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Origin', destination: 'Dest' } });
    return slot;
  }

  await tester.group('What\'s next? briefing actions respect the hero CTA hazard mode', (t) => {
    const i18n = minimalI18nDict();

    // (a) Red-hazard mode (AT view's atHazardsNeedAcknowledgement true):
    //     Start Trip is hidden — no bypassing the review gate — and the
    //     confirm action matches the CTA's tint (tp-btn-red) + wording
    //     (REVIEW HAZARDS & CONTINUE), with the hint box switched to warn.
    const lsRed = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_sos']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbRed = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsRed } });
    sbRed.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    const slotRed = mountBriefingHint(sbRed);
    t.assert(slotRed._innerHTML.indexOf('id="tp-act-wn-start-trip"') === -1,
      'red hazards: Start Trip button is NOT rendered (no bypassing the review gate)');
    t.assert(slotRed._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') !== -1,
      'red hazards: confirm action still renders in What\'s next hint');
    t.assert(slotRed._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') !== -1,
      'red hazards: confirm action carries the warn-red CTA tint (tp-btn-red)');
    // The label is HTML-escaped in the rendered markup (& → &amp;).
    t.assert(slotRed._innerHTML.indexOf('REVIEW HAZARDS &amp; CONTINUE') !== -1,
      'red hazards: confirm action adopts the CTA wording (REVIEW HAZARDS & CONTINUE)');
    t.assert(slotRed._innerHTML.indexOf('tp-wn-warn') !== -1,
      'red hazards: What\'s next hint box switches to the warning tint');
    t.assert(slotRed._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') !== -1
      && slotRed._innerHTML.indexOf('🚩') !== -1,
      'red hazards: confirm action shows the hazard flag icon');
    // Red CTA stacks BELOW the text as a full-width row (user request): the
    // box carries tp-wn-stack and the button lives in .tp-wn-below, not in
    // the side-by-side actions row.
    t.assert(slotRed._innerHTML.indexOf('tp-wn-stack') !== -1,
      'red hazards: What\'s next box stacks vertically (tp-wn-stack)');
    t.assert(slotRed._innerHTML.indexOf('class="tp-wn-below"') !== -1
      && slotRed._innerHTML.indexOf('class="tp-wn-below"') < slotRed._innerHTML.indexOf('id="tp-act-wn-confirm-weather"'),
      'red hazards: red CTA renders BELOW the hint text inside .tp-wn-below');
    t.assert(slotRed._innerHTML.indexOf('class="tp-wn-actions"') === -1,
      'red hazards: no side-by-side actions row in stacked mode');
    // The hint text itself is bold (user request).
    t.assert(slotRed._innerHTML.indexOf('tp-wn-left{display:flex;align-items:center;gap:6px;min-width:0;flex:1;font-weight:800}') !== -1,
      'red hazards: What\'s next text is bold (font-weight:800 on tp-wn-left)');

    // (b) DOM-parity path: the hydrated CTA's own label is adopted verbatim
    //     (exact wording match, even if the AT view's copy changes).
    const lsDom = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_sos']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbDom = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsDom } });
    sbDom.sandbox.document = {
      getElementById: function (id) {
        if (id === 'at-confirm-weather-cta') {
          return {
            className: 'btn-step-action confirm-cta confirm-weather warn-red amber',
            querySelector: function (sel) {
              if (sel === '.cta-label') return { textContent: 'REVIEW HAZARDS & CONTINUE' };
              return null;
            },
          };
        }
        return null;
      },
    };
    const slotDom = mountBriefingHint(sbDom);
    t.assert(slotDom._innerHTML.indexOf('id="tp-act-wn-start-trip"') === -1,
      'DOM warn-red CTA: Start Trip hidden');
    t.assert(slotDom._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') !== -1
      && slotDom._innerHTML.indexOf('REVIEW HAZARDS &amp; CONTINUE') !== -1,
      'DOM warn-red CTA: confirm action matches the CTA tint + wording');

    // (c) No hazard mode (no AT global, no CTA in DOM): both actions render
    //     as before — Confirm Forecast + Start Trip, no red tint.
    const lsOk = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_sos']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbOk = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsOk } });
    const slotOk = mountBriefingHint(sbOk);
    t.assert(slotOk._innerHTML.indexOf('id="tp-act-wn-start-trip"') !== -1,
      'no hazards: Start Trip button still renders');
    t.assert(slotOk._innerHTML.indexOf('class="tp-wn-actions"') !== -1,
      'no hazards: actions row renders (Confirm Forecast + Start Trip)');
    // Actions row sits BELOW the "What's next?" text (user request) — the
    // box stacks: text first, then the action buttons on their own row.
    const wnTextIdx = slotOk._innerHTML.indexOf('data-bind="tp-whats-next"');
    const wnActionsIdx = slotOk._innerHTML.indexOf('class="tp-wn-actions"');
    t.assert(wnTextIdx !== -1 && wnActionsIdx !== -1 && wnActionsIdx > wnTextIdx,
      'no hazards: actions row renders BELOW the What\'s next text (got text@' + wnTextIdx + ' actions@' + wnActionsIdx + ')');
    t.assert(slotOk._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') !== -1
      && slotOk._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') === -1,
      'no hazards: Confirm Forecast renders without the red hazard tint');
  });

  await tester.group('hazard advice interpolates {temp} from the i18n dict (no literal placeholder)', (t) => {
    const i18n = Object.assign({}, minimalI18nDict(), {
      // Dict values carry the {temp} placeholder — the widget must interpolate
      // it with the real reading (this is the production path via globalT).
      'dashboard.widget.tripDialer.sugFreezeAdvice': {
        en: 'Freezing conditions expected ({temp}°C). <strong>Pack thermal insulation & sub-zero gear.</strong>',
        es: 'Condiciones gélidas esperadas ({temp}°C). <strong>Empaca aislamiento térmico y equipo bajo cero.</strong>',
      },
      'dashboard.widget.tripDialer.sugHeatAdvice': {
        en: 'High heat expected ({temp}°C). <strong>Pack extra hydration & sun protection.</strong>',
        es: 'Calor alto esperado ({temp}°C). <strong>Empaca hidratación extra y protección solar.</strong>',
      },
    });
    // gearManager OFF → the advice variant (with <strong>) is the one rendered.
    const lsMock = {
      _store: { plugin_gearManager: 'false' },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: { current: { temp: -8 } } } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Origin' }, span: 2 });
    t.assert(slot._innerHTML.indexOf('-8°C') !== -1,
      'freeze advice renders the real temperature (−8°C), not {temp}');
    t.assert(slot._innerHTML.indexOf('{temp}') === -1,
      'no literal {temp} placeholder leaks into the freeze advice');
    // The important instruction is emphasized in warning amber (not white).
    t.assert(slot._innerHTML.indexOf('<strong>Pack thermal insulation & sub-zero gear.</strong>') !== -1,
      'freeze advice keeps the <strong> emphasis on the critical instruction');
  });

  await tester.group('weather metric opens the Forecast full panel when tapped', (t) => {
    const i18n = minimalI18nDict();
    // (a) Weather plugin on → the 🌤️ metric is a button; tapping opens Forecast.
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: { current: { condition: 'Thunderstorm' } } } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    const metricBtn = slot.querySelector('#tp-metric-weather');
    t.assert(metricBtn !== null,
      'weather metric renders as a button when the weather plugin is on');
    t.assert(slot._innerHTML.includes('Thunderstorm'),
      'weather metric shows the live condition');
    t.assert(slot._innerHTML.indexOf('tp-metric-btn') !== -1,
      'weather metric carries the tappable .tp-metric-btn style');
    (metricBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Forecast') !== -1,
      'tapping the weather metric opens the Forecast full panel');

    // (b) Weather plugin off → static div, no dead tap target.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        plugin_weather: 'false',
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountTripDialerWidget(slot2, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slot2.querySelector('#tp-metric-weather') === null &&
      slot2._innerHTML.indexOf('id="tp-metric-weather"') === -1,
      'weather metric is NOT a button when the weather plugin is off');
  });

  await tester.group('suggestion carousel: 1-by-1 focused view with counter, navigation, and Maybe Later', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        // Contact set → crew_sos rule stays silent, keeping the count at 4.
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    // Initial state: slide 1 of 4 (Weather Window Shift)
    t.assert(slot._innerHTML.includes('1 of 4'), 'initial counter is 1 of 4');
    t.assert(slot._innerHTML.includes('WEATHER WINDOW SHIFT') || slot._innerHTML.includes('Weather Window Shift'),
      'initial slide title is Weather Window Shift');
    t.assert(slot._innerHTML.includes('tp-sug-later'), 'Maybe Later button is rendered');

    // Click Maybe Later -> advances to slide 2 of 4 (Gear Packing)
    const laterBtn = slot.querySelector('#tp-sug-later');
    (laterBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(slot._innerHTML.includes('2 of 4'), 'Maybe Later advances counter to 2 of 4');
    t.assert(slot._innerHTML.includes('GEAR PACKING') || slot._innerHTML.includes('Gear Packing'),
      'slide 2 is Gear Packing');

    // Requery prev button from re-rendered DOM
    const prevBtn = slot.querySelector('#tp-sug-prev');
    (prevBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(slot._innerHTML.includes('1 of 4'), 'Previous button wraps back to 1 of 4');

    // Requery next button from re-rendered DOM
    const nextBtn = slot.querySelector('#tp-sug-next');
    (nextBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(slot._innerHTML.includes('2 of 4'), 'Next button advances to 2 of 4');
  });

  await tester.group('priority_notes: surfaces open high/medium priority notes with Review Notes action', (t) => {
    const i18n = minimalI18nDict();
    const notesData = [
      { id: '1', text: 'Get backcountry permit', done: false, priority: 'high' },
      { id: '2', text: 'Pack extra water filter', done: false, priority: 'medium' },
      { id: '3', text: 'Downloaded offline maps', done: true, priority: 'high' }
    ];
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        td_notes: JSON.stringify(notesData)
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    t.assert(slot._innerHTML.includes('id="tp-sug-notes-prio"'),
      'priority notes suggestion renders when high/medium notes are open');
    t.assert(slot._innerHTML.includes('1 high &amp; 1 medium') || slot._innerHTML.includes('1 high & 1 medium') || slot._innerHTML.includes('priority note'),
      'suggestion mentions pending high and medium priority notes');
    t.assert(slot._innerHTML.includes('id="tp-act-review-notes"'),
      'Review Notes action button is rendered');

    // Click Review Notes -> opens Notes full widget panel
    const reviewBtn = slot.querySelector('#tp-act-review-notes');
    (reviewBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    const opened = sb.sandbox.window._openedFullPanels;
    t.assert(opened.indexOf('Notes') !== -1,
      'Review Notes button opens the Notes full widget modal panel');
  });

  await tester.group('active phase: What\'s next prompt with Check In and Finish Trip actions', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        mission_deployed_at: new Date().toISOString(),
        // Dismiss the on-trail suggestions so the "What's next?" hint shows.
        td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch', 'water_refill'])
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    sb.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });

    t.assert(slot._innerHTML.includes('id="tp-act-wn-checkin"'),
      'active phase: Check In button renders in What\'s next');
    t.assert(slot._innerHTML.includes('id="tp-act-wn-finish"'),
      'active phase: Finish Trip button renders in What\'s next');

    // Click Check In -> opens Map panel
    const checkinBtn = slot.querySelector('#tp-act-wn-checkin');
    (checkinBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Map') !== -1,
      'Check In button opens Map panel');
  });

  await tester.group('active phase: waypoint stepper reflects real destinations (no fabricated camps)', (t) => {
    const i18n = minimalI18nDict();
    function mountActive(draft) {
      const lsMock = {
        _store: { mission_deployed_at: new Date().toISOString() },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
      sb.sandbox.window.isMissionLocked = true;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft, span: 2 });
      return slot;
    }
    function pipCount(slot) {
      return (slot._innerHTML.match(/class="tp-pip /g) || []).length;
    }

    // (a) origin + destination only → exactly 2 pips, no fabricated 'Camp 1'.
    const slotA = mountActive({ origin: 'Trailhead', destination: 'Summit' });
    t.assert(pipCount(slotA) === 2,
      'origin + destination: exactly 2 waypoint pips (got ' + pipCount(slotA) + ')');
    t.assert(slotA._innerHTML.indexOf('Camp 1') === -1,
      'no fabricated Camp 1 pip when the route has a single destination');
    t.assert(slotA._innerHTML.indexOf('>Summit<') !== -1,
      'destination pip labeled from the draft destination');

    // (b) origin + middle stops + destination → one pip per stop.
    const slotB = mountActive({ origin: 'Trailhead', destinations: ['Camp One', 'Camp Two'], destination: 'Summit' });
    t.assert(pipCount(slotB) === 4,
      'origin + 2 stops + destination: exactly 4 waypoint pips (got ' + pipCount(slotB) + ')');
    t.assert(slotB._innerHTML.indexOf('>Camp One<') !== -1 && slotB._innerHTML.indexOf('>Camp Two<') !== -1,
      'middle stop pips labeled from the draft destinations array');

    // (c) No destination at all → readable 2-step fallback, never a bare pip.
    const slotC = mountActive({ origin: 'Trailhead' });
    t.assert(pipCount(slotC) === 2,
      'origin only: readable 2-step fallback (got ' + pipCount(slotC) + ')');

    // (d) V2 elevation stepper (trip_dialer_v2_mockup §13): the pips sit on
    // the terrain-contour track (aria-hidden SVG) and a non-current
    // destination pip carries the 🏕️ camp marker (the next goal stays ●).
    t.assert(slotA._innerHTML.includes('tp-elevation-track'),
      'active phase wraps the stepper in the elevation track');
    t.assert(slotA._innerHTML.includes('tp-contour-svg') && slotA._innerHTML.includes('<path d="M0,40'),
      'active phase renders the decorative terrain contour path');
    t.assert(slotA._innerHTML.includes('tp-live-metrics'),
      'active phase live metrics use the elevation-track metric row');
    // 2-stop trip: Summit is the CURRENT goal → glowing ●, no camp marker.
    const summitPipIdxA = slotA._innerHTML.indexOf('>Summit<');
    const summitDotA = slotA._innerHTML.lastIndexOf('<span class="tp-pip-dot">', summitPipIdxA);
    t.assert(summitDotA !== -1 && slotA._innerHTML.slice(summitDotA, summitDotA + 60).indexOf('●') !== -1,
      'next goal pip glows ● (current stop)');
    // 4-stop trip: Summit is a FUTURE stop → 🏕️ camp marker on its dot.
    const summitPipIdxB = slotB._innerHTML.indexOf('>Summit<');
    const summitDotB = slotB._innerHTML.lastIndexOf('<span class="tp-pip-dot">', summitPipIdxB);
    t.assert(summitDotB !== -1 && slotB._innerHTML.slice(summitDotB, summitDotB + 60).indexOf('🏕️') !== -1,
      'non-current destination pip dot shows the 🏕️ camp marker');
  });

  await tester.group('active phase: live metrics (pace from check-ins, sunset, water)', (t) => {
    const i18n = minimalI18nDict();
    // 10 km over 2 hours between two check-ins → 5.0 km/h; sunset at 20:15.
    const now = Date.now();
    const checkins = [
      { id: 'w1', timestamp: new Date(now - 2 * 3600000).toISOString() },
      { id: 'w2', timestamp: new Date(now).toISOString() }
    ];
    const sunsetTs = Math.floor(new Date(new Date().setHours(20, 15, 0, 0)).getTime() / 1000);
    const lsMock = {
      _store: {
        mission_deployed_at: new Date().toISOString(),
        td_waypoint_checkins: JSON.stringify(checkins)
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: lsMock,
      weatherData: { days: [{ sunsetRaw: sunsetTs }] },
    } });
    sb.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: { origin: 'Trailhead', destination: 'Summit', distance: 10, waterLiters: 2.5 }, span: 2,
    });

    const pace = slot.querySelector('[data-bind="tp-pace"]');
    t.assert(pace && pace.textContent === '5.0 km/h',
      'pace computed from check-ins + draft distance (got ' + (pace && pace.textContent) + ')');
    const sun = slot.querySelector('[data-bind="tp-sun"]');
    t.assert(sun && sun.textContent === '20:15',
      'sunset time from the weather timeline (got ' + (sun && sun.textContent) + ')');
    const water = slot.querySelector('[data-bind="tp-water"]');
    t.assert(water && water.textContent === '2.5 L',
      'water from the draft water field (got ' + (water && water.textContent) + ')');

    // No data at all → honest '—' fallbacks, never fabricated numbers.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountTripDialerWidget(slot2, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    const pace2 = slot2.querySelector('[data-bind="tp-pace"]');
    t.assert(pace2 && pace2.textContent === '—',
      'no check-ins: pace reads — (got ' + (pace2 && pace2.textContent) + ')');
  });

  await tester.group('wrap phase: What\'s next prompt with View Summary and New Trip actions', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: { mission_completed_at: new Date().toISOString() },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    sb.sandbox.window.isMissionCompleted = true;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });

    t.assert(slot._innerHTML.includes('id="tp-act-wn-summary"'),
      'wrap phase: View Summary button renders in What\'s next');
    t.assert(slot._innerHTML.includes('id="tp-act-wn-newtrip"'),
      'wrap phase: New Trip button renders in What\'s next');

    // Click View Summary -> opens Debrief panel
    const summaryBtn = slot.querySelector('#tp-act-wn-summary');
    (summaryBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Debrief') !== -1,
      'View Summary button opens Debrief panel');
  });

  await tester.group('crew_sos: solo trip without an emergency contact surfaces the SOS suggestion', (t) => {
    const i18n = minimalI18nDict();
    // (a) Solo + no contact → Satellite SOS suggestion with Configure SOS action.
    const lsMockA = {
      _store: {},
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbA = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockA } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotA._innerHTML.includes('id="tp-sug-sos"'),
      'solo trip without a contact: Satellite SOS suggestion renders');
    t.assert(slotA._innerHTML.includes('id="tp-act-sos"'),
      'solo trip without a contact: Configure SOS action renders');
    // Clicking Configure SOS opens Profile → Emergency section and dismisses.
    sbA.sandbox.window.globalRightInspector = {
      mountPanel: function (panel, opts) { this.calls = this.calls || []; this.calls.push([panel, opts]); return true; },
    };
    const sosBtn = slotA.querySelector('#tp-act-sos');
    (sosBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(sbA.sandbox.window.globalRightInspector.calls &&
      sbA.sandbox.window.globalRightInspector.calls[0][0] === 'profile' &&
      sbA.sandbox.window.globalRightInspector.calls[0][1].section === 'emergency',
      'Configure SOS opens the Profile panel at the Emergency section');
    t.assert(JSON.parse(lsMockA._store.td_guide_dismissed_suggestions).indexOf('crew_sos') !== -1,
      'Configure SOS dismisses crew_sos');

    // (b) Emergency contact configured → suppressed.
    const lsMockB = {
      _store: { td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbB = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockB } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(!slotB._innerHTML.includes('tp-sug-sos'),
      'emergency contact configured: Satellite SOS suggestion suppressed');

    // (c) Active human crew member → not solo → suppressed. (One explorer is
    //     the user themselves by canonical atComputeTripScore semantics, so
    //     "not solo" means 2+ active humans.)
    const lsMockC = {
      _store: { crew_explorers_list: JSON.stringify([
        { name: 'Alex', type: 'explorer', isActive: true },
        { name: 'Sam', type: 'explorer', isActive: true },
      ]) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbC = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockC } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerWidget(slotC, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(!slotC._innerHTML.includes('tp-sug-sos'),
      'crew member synced: Satellite SOS suggestion suppressed (not solo)');

    // (d) adventureTeam disabled → suppressed even solo + no contact.
    const lsMockD = {
      _store: { plugin_adventureTeam: 'false' },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbD = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockD } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerWidget(slotD, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(!slotD._innerHTML.includes('tp-sug-sos'),
      'adventureTeam plugin off: Satellite SOS suggestion suppressed');
  });

  await tester.group('crew-aware suggestions: active pets get packing advice, crews of 2+ get coordination', (t) => {
    const i18n = minimalI18nDict();
    // Isolate the crew cards: silence the other prep suggestions.
    const ISO = JSON.stringify(['crew_sos', 'pre_trip_check', 'camp_pitch', 'priority_notes']);
    const mkLs = (extra) => {
      const store = Object.assign({ td_guide_dismissed_suggestions: ISO }, extra || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
    };

    // (a) Active pet on the crew → Trail Partner Packing card names the pet
    //     and offers Manage Crew.
    const lsPet = mkLs({ crew_partners_list: JSON.stringify([
      { name: 'Koda', type: 'partner', petSize: 'medium', isActive: true },
    ]) });
    const sbPet = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsPet } });
    vm.runInContext(stripEsm(mjsSrc), sbPet.sandbox);
    sbPet.sandbox.window.globalRightInspector = {
      mountPanel: function (panel) { this.calls = this.calls || []; this.calls.push(panel); return true; },
    };
    const slotPet = buildMockSlot();
    sbPet.sandbox.window.mountTripDialerWidget(slotPet, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotPet._innerHTML.indexOf('id="tp-sug-pets"') !== -1
      && slotPet._innerHTML.indexOf('Trail Partner Packing') !== -1,
      'active pet on the crew: Trail Partner Packing card renders');
    t.assert(slotPet._innerHTML.indexOf('Koda') !== -1,
      'pet card names the trail partner (Koda)');
    t.assert(slotPet._innerHTML.indexOf('id="tp-act-pets"') !== -1
      && slotPet._innerHTML.indexOf('Manage Crew') !== -1,
      'pet card offers the Manage Crew action');
    const actPet = slotPet.querySelector('#tp-act-pets');
    t.assert(actPet && actPet._handlers && actPet._handlers.click && actPet._handlers.click.length > 0,
      'Manage Crew action is wired');
    (actPet._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(sbPet.sandbox.window.globalRightInspector.calls &&
      sbPet.sandbox.window.globalRightInspector.calls[0] === 'crew',
      'Manage Crew opens the Crew right-inspector panel');
    t.assert(JSON.parse(lsPet._store.td_guide_dismissed_suggestions).indexOf('crew_pets') !== -1,
      'Manage Crew dismisses crew_pets');

    // (b) Inactive pet → no pet card (data-gated on active crew).
    const lsInactive = mkLs({ crew_partners_list: JSON.stringify([
      { name: 'Koda', type: 'partner', isActive: false },
    ]) });
    const sbInactive = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsInactive } });
    vm.runInContext(stripEsm(mjsSrc), sbInactive.sandbox);
    const slotInactive = buildMockSlot();
    sbInactive.sandbox.window.mountTripDialerWidget(slotInactive, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotInactive._innerHTML.indexOf('tp-sug-pets') === -1,
      'inactive pet: Trail Partner Packing suppressed');

    // (c) 2+ active humans → Crew Coordination card with the crew count.
    const lsCrew = mkLs({ crew_explorers_list: JSON.stringify([
      { name: 'Alex', type: 'explorer', isActive: true },
      { name: 'Sam', type: 'explorer', isActive: true },
    ]) });
    const sbCrew = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsCrew } });
    vm.runInContext(stripEsm(mjsSrc), sbCrew.sandbox);
    const slotCrew = buildMockSlot();
    sbCrew.sandbox.window.mountTripDialerWidget(slotCrew, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotCrew._innerHTML.indexOf('id="tp-sug-crew"') !== -1
      && slotCrew._innerHTML.indexOf('Crew Coordination') !== -1,
      'crew of 2+: Crew Coordination card renders');
    t.assert(slotCrew._innerHTML.indexOf('Crew of 2') !== -1,
      'crew card carries the canonical crew count (Crew of 2)');
    t.assert(slotCrew._innerHTML.indexOf('id="tp-act-crew-size"') !== -1,
      'crew card offers the Manage Crew action');

    // (d) Solo (no crew lists) → neither crew card renders.
    const sbSolo = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs() } });
    vm.runInContext(stripEsm(mjsSrc), sbSolo.sandbox);
    const slotSolo = buildMockSlot();
    sbSolo.sandbox.window.mountTripDialerWidget(slotSolo, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotSolo._innerHTML.indexOf('tp-sug-pets') === -1
      && slotSolo._innerHTML.indexOf('tp-sug-crew') === -1,
      'solo trip: no crew packing or coordination cards');

    // (e) adventureTeam off → both crew cards suppressed even with crew.
    const lsOff = mkLs({ plugin_adventureTeam: 'false', crew_partners_list: JSON.stringify([
      { name: 'Koda', type: 'partner', isActive: true },
    ]) });
    const sbOff = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsOff } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountTripDialerWidget(slotOff, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotOff._innerHTML.indexOf('tp-sug-pets') === -1,
      'adventureTeam off: pet card suppressed');

    // (f) Dict path (production via globalT): {names}/{verb}/{n} interpolate —
    //     never a literal placeholder (same trap as the {temp} regression).
    const i18nDictPath = Object.assign({}, minimalI18nDict(), {
      'dashboard.widget.tripDialer.sugCrewPetsNamed': {
        en: '{names} {verb} on the trip — pack food, fresh water, and paw/heat protection.',
        es: '{names} {verb} en el viaje — empaca comida y agua fresca.',
      },
      'dashboard.widget.tripDialer.sugCrewSize': {
        en: 'Crew of {n} — scale water, food, and pack weight for everyone.',
        es: 'Tripulación de {n} — escala agua y comida para todos.',
      },
    });
    const lsDict = mkLs({ crew_partners_list: JSON.stringify([
      { name: 'Koda', type: 'partner', isActive: true },
    ]), crew_explorers_list: JSON.stringify([
      { name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true },
    ]) });
    const sbDict = buildSandbox({ overrides: { i18nDict: i18nDictPath, localStorage: lsDict } });
    vm.runInContext(stripEsm(mjsSrc), sbDict.sandbox);
    const slotDict = buildMockSlot();
    sbDict.sandbox.window.mountTripDialerWidget(slotDict, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotDict._innerHTML.indexOf('Koda is on the trip') !== -1 &&
      slotDict._innerHTML.indexOf('{names}') === -1 && slotDict._innerHTML.indexOf('{verb}') === -1,
      'dict path: pet card interpolates the pet name + verb (no literal {names}/{verb})');
    // Step the carousel to the crew card and verify the dict-driven count.
    const nextDict = slotDict.querySelector('#tp-sug-next');
    if (nextDict && nextDict._handlers && nextDict._handlers.click) {
      (nextDict._handlers.click || []).forEach(function (fn) { fn({}); });
    }
    t.assert(slotDict._innerHTML.indexOf('Crew of 2') !== -1 &&
      slotDict._innerHTML.indexOf('{n}') === -1,
      'dict path: crew card interpolates the crew count (Crew of 2, no literal {n})');
  });

  await tester.group('Crew & SOS pillar is data-driven (readiness caps without an emergency contact)', (t) => {
    const i18n = minimalI18nDict();
    const wData = weatherDataWithRainAt8(); // wind 12 km/h → pitch pillar done
    const lsMock = {
      _store: { td_gear_checklist: JSON.stringify({ Tent: true, Stove: true }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: wData } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    const draft = { origin: 'Yosemite', destination: 'Half Dome', startDate: futureDate };

    // (a) All other pillars green, but NO emergency contact → 4/5 = 80%, never 100%.
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: draft, span: 2 });
    const pctA = slotA.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(pctA && pctA.textContent === '80%',
      'all green except SOS: readiness caps at 80% (got ' + (pctA && pctA.textContent) + ')');

    // (b) Same + emergency contact → 5/5 = 100%.
    lsMock._store.td_user_profile = JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' });
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: draft, span: 2 });
    const pctB = slotB.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(pctB && pctB.textContent === '100%',
      'emergency contact set + all green: readiness reaches 100% (got ' + (pctB && pctB.textContent) + ')');
  });

  await tester.group('unacknowledged serious hazards cap readiness (weather pillar not green)', (t) => {
    const i18n = minimalI18nDict();
    const wData = weatherDataWithRainAt8(); // wind 12 km/h → pitch pillar done
    const lsMock = {
      _store: {
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: true }),
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: wData } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    const draft = { origin: 'Yosemite', destination: 'Half Dome', startDate: futureDate };

    // (a) Every pillar green BUT serious hazards are unacknowledged (hero CTA
    //     is warn-red) → weather pillar undone → 4/5 = 80%, amber pill.
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: draft, span: 2 });
    const pctA = slotA.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(pctA && pctA.textContent === '80%',
      'all green but hazards unacknowledged: readiness caps at 80% (got ' + (pctA && pctA.textContent) + ')');
    t.assert(slotA._innerHTML.indexOf('class="w-meta warning" data-bind="tp-pill"') !== -1,
      'hazards unacknowledged: pill is amber warning, never green success');

    // (b) Hazards acknowledged (or none) → 5/5 = 100% green again.
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: draft, span: 2 });
    const pctB = slotB.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(pctB && pctB.textContent === '100%',
      'hazards acknowledged: readiness returns to 100% (got ' + (pctB && pctB.textContent) + ')');
  });

  await tester.group('"What\'s next?" hint renders ONLY when no suggestions are showing', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // (a) Suggestions present → hint hidden (no duplicate banners).
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotA._innerHTML.includes('tp-sug-sos'),
      'precondition: at least one suggestion is showing');
    t.assert(slotA._innerHTML.indexOf('data-bind="tp-whats-next"') === -1,
      'suggestions present: What\'s next hint is hidden');

    // (b) All suggestions dismissed → hint appears (before the tracker box).
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_sos']);
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    const hintIdx = slotB._innerHTML.indexOf('data-bind="tp-whats-next"');
    const trackerIdx = slotB._innerHTML.indexOf('class="tp-tracker-box"');
    t.assert(hintIdx !== -1 && hintIdx < trackerIdx,
      'all suggestions dismissed: hint renders in the suggestion column before the tracker');
  });

  await tester.group('departure-window comparison dialog: Shift opens Original vs Recommended with Apply/Keep', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }, span: 2 });

    // (a) Shift opens the comparison (no immediate apply). V2 upgrade: with
    // hourly rain data the comparison renders as the interactive 12-hour
    // departure ribbon (bars + is-orig/is-rec markers), not the text diff.
    const shiftBtn = slot.querySelector('#tp-act-shift');
    (shiftBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(slot._innerHTML.includes('tp-ribbon') && slot._innerHTML.includes('tp-rslot'),
      'Shift opens the V2 departure-ribbon comparison');
    t.assert(slot._innerHTML.includes('is-orig'),
      'ribbon marks the original start hour');
    t.assert(slot._innerHTML.includes('is-rec'),
      'ribbon marks the recommended clear hour');
    t.assert(slot._innerHTML.includes('tp-act-compare-apply') && slot._innerHTML.includes('tp-act-compare-keep'),
      'comparison offers Apply Recommended and Keep Original');

    // (a2) Fallback: without hourly data the ribbon stays silent and the
    // text diff panel renders instead (data-gated, never a fake ribbon).
    const sbFallback = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: { current: { rain: 60, temp: 18 } } } });
    vm.runInContext(stripEsm(mjsSrc), sbFallback.sandbox);
    const slotFb = buildMockSlot();
    sbFallback.sandbox.window.mountTripDialerWidget(slotFb, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }, span: 2 });
    const shiftFb = slotFb.querySelector('#tp-act-shift');
    (shiftFb._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(slotFb._innerHTML.includes('Departure Window Diff') && slotFb._innerHTML.includes('Original Start'),
      'no hourly data: comparison falls back to the text diff panel');
    t.assert(slotFb._innerHTML.indexOf('class="tp-ribbon"') === -1,
      'no hourly data: ribbon is not rendered (no fabricated bars)');

    // (b) Keep Original → comparison closes, suggestion stays, draft untouched.
    //     (Fingerprint on the rendered panel `class="tp-compare"`, not the
    //     bare token — the CSS block always contains `.tp-compare`.)
    const keepBtn = slot.querySelector('#tp-act-compare-keep');
    (keepBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(slot._innerHTML.indexOf('class="tp-compare"') === -1,
      'Keep Original closes the comparison panel');
    t.assert(slot._innerHTML.includes('tp-sug-weather'),
      'Keep Original keeps the weather suggestion visible');
    const draftAfterKeep = JSON.parse(lsMock._store.td_shell_designer_draft);
    t.assert(draftAfterKeep.startDate === '2026-09-01T08:00' && !draftAfterKeep.startTime,
      'Keep Original does not mutate the draft');

    // (c) Apply Recommended → draft shifts to the recommended hour, suggestion dismissed.
    const shiftBtn2 = slot.querySelector('#tp-act-shift');
    (shiftBtn2._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    const applyBtn = slot.querySelector('#tp-act-compare-apply');
    (applyBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    const draftAfterApply = JSON.parse(lsMock._store.td_shell_designer_draft);
    t.assert(draftAfterApply.startTime === '06:00',
      'Apply Recommended shifts the draft start time to the recommended hour (06:00, got ' + draftAfterApply.startTime + ')');
    t.assert(!slot._innerHTML.includes('tp-sug-weather'),
      'Apply Recommended dismisses the weather suggestion');
  });

  await tester.group('hazard shimmer: warn-severity suggestions carry the pulsing glow (no undo toast)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }, span: 2 });

    // (a) Rain at the planned start hour → the weather suggestion is a
    // warn-severity hazard card (tp-sug-warn) with the shimmer animation.
    t.assert(slot._innerHTML.includes('tp-sug-weather'),
      'precondition: weather hazard suggestion rendered');
    const sugIdx = slot._innerHTML.indexOf('id="tp-sug-weather"');
    t.assert(sugIdx !== -1 && slot._innerHTML.slice(Math.max(0, sugIdx - 120), sugIdx).indexOf('tp-sug-warn') !== -1,
      'rain hazard card uses the tp-sug-warn severity class');
    t.assert(slot._innerHTML.includes('tpHazardShimmer'),
      'warn cards reference the hazard shimmer animation');
    t.assert(slot._innerHTML.includes('tp-sug-box.tp-sug-warn .tp-btn-action.tp-btn-warn{box-shadow'),
      'warn cards glow their primary action (hazard shimmer, no undo toast)');
    t.assert(slot._innerHTML.indexOf('undo-toast') === -1 && slot._innerHTML.indexOf('tp-undo') === -1,
      'no undo toast is rendered (user request: elevation + shimmer, no undo)');
  });

  await tester.group('V2 UI/UX: glow primary last + ghost secondaries + labelled telemetry cells', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }, span: 2 });

    // (a) Telemetry cells carry the V2 title label + value-state classes
    //     (mockup tele-cell): Gear Packed amber while items remain, Camp
    //     Wind green (12 km/h < 30), Emergency SOS amber (Not set).
    t.assert(slot._innerHTML.indexOf('Start Hour</span><strong class="tp-cell-val"') !== -1,
      'Start Hour cell has the label + value structure');
    t.assert(slot._innerHTML.indexOf('Gear Packed</span><strong class="tp-cell-val is-warn" data-bind="tp-gearcheck"') !== -1,
      'Gear Packed cell is amber while items remain (is-warn)');
    t.assert(slot._innerHTML.indexOf('Camp Wind</span><strong class="tp-cell-val is-succ" data-bind="tp-wind">12 km/h<') !== -1,
      'Camp Wind cell is green for calm wind (is-succ)');
    t.assert(slot._innerHTML.indexOf('Emergency SOS</span><strong class="tp-cell-val is-warn" data-bind="tp-sos">Not set<') !== -1,
      'Emergency SOS cell is amber when not configured (is-warn)');

    // (b) Action bar hierarchy: ghost secondaries render LEFT of the glow
    //     primary (Maybe Later ghost before the Shift glow action).
    const laterIdx = slot._innerHTML.indexOf('id="tp-sug-later"');
    const shiftIdx = slot._innerHTML.indexOf('id="tp-act-shift"');
    t.assert(laterIdx !== -1 && shiftIdx !== -1 && laterIdx < shiftIdx,
      'Maybe Later (ghost) renders before the Shift (glow) primary action');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-ghost" id="tp-sug-later"') !== -1,
      'Maybe Later uses the V2 ghost style');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-action tp-btn-warn" id="tp-act-shift"') !== -1,
      'primary action keeps the glow (warn) style');

    // (c) Comparison: Keep Original ghost LEFT, Apply Recommended glow RIGHT.
    const shiftBtn = slot.querySelector('#tp-act-shift');
    (shiftBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    const keepIdx = slot._innerHTML.indexOf('id="tp-act-compare-keep"');
    const applyIdx = slot._innerHTML.indexOf('id="tp-act-compare-apply"');
    t.assert(keepIdx !== -1 && applyIdx !== -1 && keepIdx < applyIdx,
      'Keep Original (ghost) renders before Apply Recommended (glow)');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-ghost" id="tp-act-compare-keep"') !== -1,
      'Keep Original uses the V2 ghost style');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-action tp-btn-warn" id="tp-act-compare-apply"') !== -1,
      'Apply Recommended keeps the glow (warn) style');

    // (d) Glow box-shadows are wired per variant (button colors from the
    //     mockup: cyan default, amber warn, green succ, red crit).
    t.assert(/tp-btn-action\{[^}]*box-shadow:0 4px 14px rgba\(6,182,212,0\.35\)/.test(slot._innerHTML),
      'primary action carries the cyan glow');
    t.assert(/tp-btn-succ\{[^}]*box-shadow:0 4px 14px rgba\(16,185,129,0\.35\)/.test(slot._innerHTML),
      'succ action carries the green glow');
    t.assert(/tp-btn-red\{[^}]*box-shadow:0 4px 14px rgba\(239,68,68,0\.4\)/.test(slot._innerHTML),
      'red/hazard action carries the critical glow');
  });

  // ── V2 upgrade group (trip_dialer_v2_mockup): 5-pillar readiness dial,
  // 4-cell telemetry strip (Start/Gear/Wind/SOS), and the hour-aware
  // ribbon Apply label. All data-driven — wind from the weather service,
  // SOS from the emergency contact, pillar states from buildReadiness.
  await tester.group('V2: readiness dial pips + telemetry cells render real pillar/data state', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: true })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }, span: 2 });

    // (a) 5 pillar pips — route/weather/gear/pitch done, crew warn (no
    //     emergency contact → SOS pillar pending, readiness caps at 80%).
    const pipCount = (slot._innerHTML.match(/class="tp-pip-mini /g) || []).length;
    t.assert(pipCount === 5, 'readiness dial renders 5 pillar pips (got ' + pipCount + ')');
    t.assert(slot._innerHTML.indexOf('class="tp-pip-mini done" data-tp-pillar="route"') !== -1,
      'route pillar pip is done (future start, route set)');
    t.assert(slot._innerHTML.indexOf('class="tp-pip-mini done" data-tp-pillar="weather"') !== -1,
      'weather pillar pip is done (forecast loaded, no unacknowledged red)');
    t.assert(slot._innerHTML.indexOf('class="tp-pip-mini done" data-tp-pillar="gear"') !== -1,
      'gear pillar pip is done (all items packed)');
    t.assert(slot._innerHTML.indexOf('class="tp-pip-mini warn" data-tp-pillar="crew"') !== -1,
      'crew pillar pip is warn (no emergency contact — data-driven, not fabricated green)');
    const pct = slot.querySelector('[data-bind="tp-progress-pct"]');
    t.assert(pct && pct.textContent === '80%',
      'readiness caps at 80% without an SOS contact (got ' + (pct && pct.textContent) + ')');

    // (b) Telemetry cells: Camp Wind reads the weather service (12 km/h),
    //     Emergency SOS reads the missing contact (markup-embedded values,
    //     so pinned via innerHTML like the other data-bind renders).
    t.assert(slot._innerHTML.indexOf('data-bind="tp-wind">12 km/h<') !== -1,
      'Camp Wind cell shows the service wind');
    t.assert(slot._innerHTML.indexOf('data-bind="tp-sos">Not set<') !== -1,
      'Emergency SOS cell shows Not set without a contact');

    // (c) With an emergency contact the SOS cell + crew pip flip to ready.
    lsMock._store.td_user_profile = JSON.stringify({ emergencyName: 'Ana', emergencyPhone: '+34 600 000 000' });
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot2, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00' }, span: 2 });
    t.assert(slot2._innerHTML.indexOf('data-bind="tp-sos">Configured ✓<') !== -1,
      'Emergency SOS cell shows Configured with a contact');
    t.assert(slot2._innerHTML.indexOf('class="tp-pip-mini done" data-tp-pillar="crew"') !== -1,
      'crew pillar pip flips to done once a contact exists');

    // (d) Ribbon Apply label names the resolved hour (mockup: Lock Start).
    const shiftBtn = slot2.querySelector('#tp-act-shift');
    (shiftBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(slot2._innerHTML.includes('⚡ Lock Start 06:00'),
      'ribbon Apply button locks the resolved hour (⚡ Lock Start 06:00)');
  });

  // ── Suggestion/action consistency audit regression group ──────────────
  // Covers the audit fixes: every rendered ✕ dismiss is wired, heat/water
  // actions dismiss their OWN rules, Update Start fires once, and the
  // weather rules read the REAL service shape (hourly[i].slot.rain and
  // cold/peak slots) instead of legacy fields.
  await tester.group('audit: every rendered dismiss button is wired', (t) => {
    const i18n = minimalI18nDict();
    const pastIso = (() => { const d = new Date(Date.now() - 86400000); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T08:00'; })();
    const hour8 = Math.floor(new Date(new Date().setHours(8, 0, 0, 0)).getTime() / 1000);
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: pastIso }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        td_notes: JSON.stringify([{ id: 'n1', text: 'Permits', priority: 'high', done: false }])
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: lsMock,
      weatherData: { days: [{ wind: 12, cold: { temp: -5 }, hourly: [{ dt: hour8, slot: { rain: 60, wind: 12, temp: -5 } }] }], current: { temp: -5, rain: 60 } },
    } });
    sb.sandbox.window.atComputeLunarPhase = function () { return { phaseName: 'New Moon' }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    // Every rendered ✕ dismiss button must have a wired click handler. The
    // carousel renders ONE suggestion at a time, so walk it via the next
    // button until we've visited every card in the set.
    const dsmIds = [];
    const seenIds = [];
    const unwired = [];
    let guard = 0;
    while (guard < 30) {
      guard++;
      const m = /id="(tp-dsm-[a-z0-9-]+)"/.exec(slot._innerHTML);
      if (m && dsmIds.indexOf(m[1]) === -1) dsmIds.push(m[1]);
      // Check THIS card's dismiss button while it is the live render (the
      // mock wipes handler registries on each re-render).
      if (m) {
        const node = slot.querySelector('#' + m[1]);
        if (!node || !node._handlers || !node._handlers.click || !node._handlers.click.length) {
          if (unwired.indexOf(m[1]) === -1) unwired.push(m[1]);
        }
        if (seenIds.indexOf(m[1]) !== -1) break; // wrapped back to start
        seenIds.push(m[1]);
      }
      const nextBtn = slot.querySelector('#tp-sug-next');
      if (!nextBtn || !nextBtn._handlers || !nextBtn._handlers.click) break;
      (nextBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    }
    t.assert(dsmIds.length >= 8,
      'audit fixture renders a broad suggestion set (' + dsmIds.length + ' dismiss buttons)');
    t.assert(unwired.length === 0,
      'every rendered dismiss button is wired (unwired: ' + unwired.join(', ') + ')');
  });

  await tester.group('audit: heat Hydration action dismisses heat (not water_refill)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        // Isolate the heat card: silence the other prep suggestions.
        td_guide_dismissed_suggestions: JSON.stringify(['crew_sos', 'pre_trip_check', 'camp_pitch'])
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: lsMock,
      weatherData: { days: [{ peak: { temp: 35 } }], current: { temp: 35 } },
    } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slot._innerHTML.includes('id="tp-sug-heat"')
      && slot._innerHTML.includes('id="tp-act-hydrate"'),
      'heat card renders with its dedicated Hydration action (tp-act-hydrate)');
    t.assert(slot._innerHTML.indexOf('id="tp-act-water"') === -1,
      'heat card does NOT reuse the water_refill action id');
    // The ✕ dismiss button must be wired (it resolves the heat rule).
    const dsm = slot.querySelector('#tp-dsm-heat');
    t.assert(dsm && dsm._handlers && dsm._handlers.click && dsm._handlers.click.length > 0,
      'heat ✕ dismiss button is wired');
    // Tap Hydration → dismisses heat_hazard and opens the tracker.
    const act = slot.querySelector('#tp-act-hydrate');
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Hydration') !== -1,
      'heat Hydration action opens the Hydration tracker');
    t.assert(!slot._innerHTML.includes('id="tp-sug-heat"'),
      'heat Hydration action dismisses the heat suggestion');
    const dismissed = JSON.parse(lsMock._store.td_guide_dismissed_suggestions || '[]');
    t.assert(dismissed.indexOf('heat_hazard') !== -1,
      'heat Hydration action persists the heat_hazard dismissal');
    t.assert(dismissed.indexOf('water_refill') === -1,
      'heat Hydration action does NOT touch the water_refill rule');
  });

  await tester.group('audit: water_refill Hydration action dismisses water_refill', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        mission_deployed_at: new Date().toISOString(),
        // Silence the on-trail sunset suggestion so water_refill shows.
        td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch'])
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    sb.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    t.assert(slot._innerHTML.includes('id="tp-sug-water"'),
      'active phase: water_refill suggestion renders');
    const act = slot.querySelector('#tp-act-water');
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Hydration') !== -1,
      'water action opens the Hydration tracker');
    const dismissed = JSON.parse(lsMock._store.td_guide_dismissed_suggestions || '[]');
    t.assert(dismissed.indexOf('water_refill') !== -1,
      'water action persists the water_refill dismissal');
  });

  await tester.group('audit: Update Start fires once (no double-wired handler)', (t) => {
    const i18n = minimalI18nDict();
    const pastIso = (() => { const d = new Date(Date.now() - 86400000); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T08:00'; })();
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: pastIso }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    let fixCalls = 0;
    sb.sandbox.window.tdFixPastStart = function () { fixCalls++; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    const act = slot.querySelector('#tp-act-update-start');
    t.assert(act && act._handlers && act._handlers.click && act._handlers.click.length === 1,
      'Update Start has exactly ONE wired handler (got ' + ((act && act._handlers && act._handlers.click) || []).length + ')');
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(fixCalls === 1,
      'Update Start triggers tdFixPastStart exactly once (got ' + fixCalls + ')');
  });

  await tester.group('audit: weather rules read the real service hourly shape (slot.rain / cold / peak)', (t) => {
    const i18n = minimalI18nDict();
    const hour8 = Math.floor(new Date(new Date().setHours(8, 0, 0, 0)).getTime() / 1000);
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    // (a) Real shape, rainy start hour (hourly[i].slot.rain) → fires.
    const sbA = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: Object.assign({}, lsMock._store),
      weatherData: { days: [{ wind: 12, hourly: [{ dt: hour8, slot: { rain: 60, wind: 12, temp: 18 } }] }], current: { rain: 60, temp: 18 } },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotA._innerHTML.includes('tp-sug-weather'),
      'weather_shift fires from the real hourly slot.rain shape');
    // (b) Start hour CLEAR but current rain high → must stay silent (the
    //     pre-fix code read current.rain for every hour and fired wrongly).
    const sbB = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: Object.assign({}, lsMock._store),
      weatherData: { days: [{ wind: 12, hourly: [{ dt: hour8, slot: { rain: 10, wind: 12, temp: 18 } }] }], current: { rain: 60, temp: 18 } },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(!slotB._innerHTML.includes('tp-sug-weather'),
      'clear start hour keeps weather_shift silent even when current rain is high');
    // (c) freezing reads the real cold slot; heat reads the real peak slot.
    const sbC = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: Object.assign({}, lsMock._store),
      weatherData: { days: [{ cold: { temp: -3 } }], current: {} },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerWidget(slotC, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotC._innerHTML.includes('tp-sug-freeze'),
      'freezing_hazard fires from the real day cold.slot.temp shape');
    const sbD = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: Object.assign({}, lsMock._store),
      weatherData: { days: [{ peak: { temp: 33 } }], current: {} },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerWidget(slotD, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotD._innerHTML.includes('tp-sug-heat'),
      'heat_hazard fires from the real day peak.slot.temp shape');
  });

  await tester.group('live sync: stays in sync when active trip draft is updated or discarded', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01', durationDays: 2 })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { span: 2 });

    t.assert(slot._innerHTML.includes('Half Dome') || slot._innerHTML.includes('Yosemite'),
      'initial mount reflects Yosemite -> Half Dome trip');

    // Dismiss a suggestion on Trip A
    sb.sandbox.window.localStorage.setItem('td_guide_dismissed_suggestions', JSON.stringify(['weather_shift']));

    // Update active trip to Trip B (e.g. user goes to designer and changes destination/duration or creates new trip)
    lsMock._store.td_shell_designer_draft = JSON.stringify({
      origin: 'Lake Tahoe', destination: 'Mt Tallac', startDate: '2026-09-10', durationDays: 5
    });

    // Refresh widget
    sb.sandbox.window.refreshTripDialerWidget(slot, { span: 2 });

    t.assert(slot._innerHTML.includes('Mt Tallac') || slot._innerHTML.includes('Lake Tahoe'),
      'refresh reflects updated Mt Tallac trip destination');
    t.assert(sb.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions') === null,
      'trip change restores dismissed suggestions for the new active trip');

    // Discard active trip (localStorage cleared)
    delete lsMock._store.td_shell_designer_draft;
    sb.sandbox.window.refreshTripDialerWidget(slot, { span: 2 });

    t.assert(slot._innerHTML.includes('No active trip draft loaded') || slot._innerHTML.includes('idle'),
      'discarding active trip returns Trip Prep widget to idle state');
  });

  await tester.group('suggestions reset on new trip / significant condition change (fresh mount)', (t) => {
    const i18n = minimalI18nDict();
    const baseDraft = { origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00', durationDays: 2, activity: 'hike' };
    function mkLs(draftJson) {
      return {
        _store: { td_shell_designer_draft: draftJson },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
    }
    // Mount Trip A, dismiss the weather suggestion, then FRESH-mount (new
    // slot = page reload / canvas remount) and check the reset contract.
    function firstMount(lsMock) {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slotA = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slotA, { draft: baseDraft, span: 2 });
      t.assert(slotA._innerHTML.includes('tp-sug-weather'), 'precondition: weather suggestion shows on Trip A');
      sb.sandbox.window.localStorage.setItem('td_guide_dismissed_suggestions', JSON.stringify(['weather_shift']));
      return sb;
    }
    function freshMount(sb, draft, tag) {
      // The real flow: the designer writes td_shell_designer_draft (the
      // widget prefers localStorage over props.draft), so write Trip B there
      // before the fresh mount.
      sb.sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      const slotB = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slotB, { span: 2 });
      const wiped = sb.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions') === null;
      t.assert(wiped, tag + ': fresh mount wipes the previous trip\'s dismissals');
      t.assert(slotB._innerHTML.includes('tp-sug-weather'),
        tag + ': the previously dismissed suggestion is shown again');
    }

    // (a) Brand-new trip (different activity) on a fresh mount → reset.
    let sbA = firstMount(mkLs(JSON.stringify(baseDraft)));
    freshMount(sbA, Object.assign({}, baseDraft, { activity: 'run' }), 'activity change');

    // (b) Duration change → reset.
    let sbB = firstMount(mkLs(JSON.stringify(baseDraft)));
    freshMount(sbB, Object.assign({}, baseDraft, { durationDays: 5 }), 'duration change');

    // (c) Start date change → reset.
    let sbC = firstMount(mkLs(JSON.stringify(baseDraft)));
    freshMount(sbC, Object.assign({}, baseDraft, { startDate: '2026-10-15T08:00' }), 'start date change');

    // (d) Same trip on a fresh mount → dismissals PRESERVED (no spurious
    //     reset on a plain reload of the same trip).
    const lsSame = mkLs(JSON.stringify(baseDraft));
    const sbSame = firstMount(lsSame);
    const slotSame = buildMockSlot();
    sbSame.sandbox.window.mountTripDialerWidget(slotSame, { span: 2 });
    const kept = sbSame.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions');
    t.assert(kept !== null && JSON.parse(kept).indexOf('weather_shift') !== -1,
      'same trip on a fresh mount keeps its dismissals');
    t.assert(!slotSame._innerHTML.includes('tp-sug-weather'),
      'same trip on a fresh mount keeps the weather suggestion dismissed');

    // (e) Time-of-day-only start change (same date) does NOT reset — the
    //     weather-window shift rewrites the hour and must not wipe dismissals.
    const lsTime = mkLs(JSON.stringify(baseDraft));
    const sbTime = firstMount(lsTime);
    sbTime.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify(Object.assign({}, baseDraft, { startDate: '2026-09-01T16:00' })));
    const slotTime = buildMockSlot();
    sbTime.sandbox.window.mountTripDialerWidget(slotTime, { span: 2 });
    const keptTime = sbTime.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions');
    t.assert(keptTime !== null && JSON.parse(keptTime).indexOf('weather_shift') !== -1,
      'same-date hour shift keeps dismissals (weather-window shift contract)');
  });

  await tester.group('unmountTripDialerWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Test' } });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTripDialerWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}


runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

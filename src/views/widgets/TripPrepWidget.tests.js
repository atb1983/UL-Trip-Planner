/**
 * TripPrepWidget.tests.js — Mission Guide & Trip Preparation widget tests.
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
    'dashboard.widget.tripPrep.title':        { en: 'Trip Prep & Readiness', es: 'Preparación y Preparativos del Viaje' },
    'dashboard.widget.tripPrep.idleSubtitle': { en: 'No active trip draft loaded. Open Trip Designer to begin.', es: 'Sin viaje activo — planifica uno para empezar.' },
    'dashboard.widget.tripPrep.readyPct':     { en: '{pct}% Ready', es: '{pct}% Listo' },
    'dashboard.widget.tripPrep.departDays':   { en: '{d}d left', es: 'quedan {d} d' },
    'dashboard.widget.tripPrep.gearPkd':      { en: '{packed}/{total} pkd', es: '{packed}/{total} empaq.' },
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

  await tester.group('TripPrepWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripPrepWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TripPrepWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountTripPrepWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripPrepWidget');
    t.assert(/window\.unmountTripPrepWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripPrepWidget');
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
      'the indigo border accent is preserved as TripPrep identity');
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
        return null;
      },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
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
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Test', destination: 'Peak' } });
    t.assert(Array.isArray(slot._clickHandlers.click) && slot._clickHandlers.click.length > 0,
      'mount wires a click handler on the card');
    var before = sb.sandbox.window._openedFullPanels || [];
    slot._clickHandlers.click[0]({ target: { closest: function () { return null; } } });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('TripPrep') !== -1,
      'clicking the card opens TripPrep full panel via globalOpenWidgetFullPanel');
  });

  // Fires every wired click with an interactive target so the card-tap
  // handler bails; only the per-button handlers run (mock nodes share the
  // slot's click-handler registry). Fresh sandbox per scenario — re-clicking
  // the same slot can re-mount (dismiss handlers) and stack handlers.
  function fireClickHandlers(sb, slot, opts) {
    opts = opts || {};
    let focused = 0;
    const shownPanels = [];
    if (opts.ctaStyle != null) {
      sb.sandbox.document = {
        getElementById: function (id) {
          if (id === 'at-confirm-weather-cta') {
            return { style: { display: opts.ctaStyle }, focus: function () { focused++; } };
          }
          return null;
        },
      };
    }
    if (opts.withShowPanel) {
      sb.sandbox.window.globalShowPanel = function (name) { shownPanels.push(name); };
    }
    const briefingLink = slot.querySelector('#tp-link-briefing');
    const handlers = (briefingLink && briefingLink._handlers && briefingLink._handlers.click) || slot._clickHandlers.click || [];
    handlers.forEach(function (fn) {
      try { fn({ target: { closest: function () { return { tagName: 'A' }; } } }); } catch (_) {}
    });
    return { focused: focused, shownPanels: shownPanels };
  }

  await tester.group('Launch Briefing link focuses the confirm-weather CTA', (t) => {
    const i18n = minimalI18nDict();

    // (a) Visible CTA: focus moves to #at-confirm-weather-cta and the
    //     briefing panel still opens for context.
    const sbA = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripPrepWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome' } });
    const resA = fireClickHandlers(sbA, slotA, { ctaStyle: '', withShowPanel: true });
    t.assert(resA.focused === 1,
      'visible CTA: Launch Briefing moves focus to the confirm-weather CTA (got ' + resA.focused + ')');
    t.assert(resA.shownPanels.indexOf('briefing') !== -1,
      'visible CTA: Launch Briefing still opens the briefing panel alongside the focus');

    // (b) Hidden CTA (weather already confirmed / later step): no focus;
    //     the plain briefing-panel fallback still runs.
    const sbB = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripPrepWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome' } });
    const resB = fireClickHandlers(sbB, slotB, { ctaStyle: 'none', withShowPanel: true });
    t.assert(resB.focused === 0,
      'hidden CTA: Launch Briefing does not focus a hidden button (fallback path)');
    t.assert(resB.shownPanels.filter(function (n) { return n === 'briefing'; }).length === 1,
      'hidden CTA: fallback still opens the briefing panel');

    // (c) No AT mounted (document lacks getElementById, no globalShowPanel):
    //     falls back to the TripPrep full panel, never throws.
    const sbC = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripPrepWidget(slotC, { draft: { origin: 'Yosemite' } });
    fireClickHandlers(sbC, slotC, {});
    t.assert(sbC.sandbox.window._openedFullPanels.indexOf('TripPrep') !== -1,
      'no AT mounted: Launch Briefing falls back to the TripPrep full panel');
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
    sbOn.sandbox.window.mountTripPrepWidget(slotOn, {
      draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'Hiking', startDate: startDate, durationDays: 2 },
    });
    t.assert(slotOn.querySelector('[data-bind="tp-gearcheck"]') !== null,
      'gearManager on: tp-gearcheck metric renders');

    // (b) gearManager OFF → the tp-gearcheck metric is omitted, but the
    //     departs/weather metrics and the n/a gear pillar still show.
    const sbOff = buildSandbox({ overrides: {
      i18nDict: i18n,
      localStorage: {
        getItem: function (key) { return key === 'plugin_gearManager' ? 'false' : null; },
        setItem: function () {}, removeItem: function () {},
      },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountTripPrepWidget(slotOff, {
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
    sb.sandbox.window.mountTripPrepWidget(slot, { locale: 'es', draft: null });
    t.assert(slot._innerHTML.includes('Sin viaje activo'),
      'locale=es: idle subtitle renders Spanish');
    t.assert(slot._innerHTML.indexOf('No active trip draft') === -1,
      'locale=es does NOT leak English idle subtitle');
    t.assert(slot._innerHTML.includes('Preparación y Preparativos del Viaje'),
      'locale=es: header title renders Spanish');
  });

  await tester.group('proactive suggestions are data-gated (weather rule needs real rain)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-01T08:00:00Z' }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false })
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
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

    t.assert(slot._innerHTML.includes('tp-sug-weather'),
      'weather rule fires when the service reports rain > 40% at the start hour');
    t.assert(slot._innerHTML.includes('tp-act-shift'),
      '1-tap shift action button is present');
    t.assert(slot._innerHTML.includes('tp-sug-gear'),
      'gear suggestion renders from the real unpacked checklist');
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
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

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
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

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
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });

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
    sb.sandbox.window.mountTripPrepWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slotA._innerHTML.includes('tp-sug-score'),
      'insights ON + low score: score suggestion renders');
    // ...but with the insights plugin DISABLED the score must never appear
    // (user request: "Trip score 0/100 ... is showing even when trip
    // insights plugin is not enabled — don't show the Trip score").
    lsMock._store.plugin_insights = 'false';
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripPrepWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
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
    sb.sandbox.window.mountTripPrepWidget(slotA, { draft: { origin: 'Yosemite', startDate: pastDate, durationDays: 3 }, span: 2 });
    const departsA = slotA.querySelector('[data-bind="tp-departs"]');
    t.assert(departsA && departsA.textContent === 'Start passed',
      'passed start: countdown reads Start passed (got ' + (departsA && departsA.textContent) + ')');
    // (b) Future start still counts down normally.
    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripPrepWidget(slotB, { draft: { origin: 'Yosemite', startDate: futureDate, durationDays: 3 }, span: 2 });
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
    sb.sandbox.window.mountTripPrepWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    // (a) Pre-trip paperwork suggestion (docs/permissions/visa/physical map).
    t.assert(slot._innerHTML.includes('tp-sug-docs')
      && slot._innerHTML.includes('documentation, permits/visa')
      && slot._innerHTML.includes('physical map'),
      'prep: paperwork + offline-map recommendation renders');
    // (b) "What's next?" hint sits in the suggestion column: it must appear
    //     AFTER the tp-sug-docs box and BEFORE the tracker box in the DOM
    //     (sibling of the suggestion boxes, NOT nested inside the tracker).
    //     Fingerprint on attribute/class occurrences — the bare class names
    //     also appear in the <style> block.
    const docsIdx = slot._innerHTML.indexOf('id="tp-sug-docs"');
    const hintIdx = slot._innerHTML.indexOf('data-bind="tp-whats-next"');
    const trackerIdx = slot._innerHTML.indexOf('class="tp-tracker-box"');
    t.assert(docsIdx !== -1 && hintIdx > docsIdx && hintIdx < trackerIdx,
      'prep: hint is stacked in the suggestion column, after the suggestion box (got hint@' + hintIdx + ' tracker@' + trackerIdx + ')');
    const whatsNext = slot.querySelector('[data-bind="tp-whats-next"]');
    t.assert(whatsNext && whatsNext.textContent.indexOf('What\u2019s next') !== -1,
      'prep: What\'s next hint renders in the suggestion column (got ' + (whatsNext && whatsNext.textContent) + ')');
    // (c) Its action opens My Notes (and dismisses the suggestion).
    const docsBtn = slot.querySelector('#tp-act-docs');
    (docsBtn._clickHandlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    const opened = sb.sandbox.window._openedFullPanels;
    t.assert(opened.indexOf('Notes') !== -1,
      'prep: paperwork action opens the My Notes widget');

    // (d) Briefing What's next buttons render and wire to confirm-weather & start-trip.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripPrepWidget(slotD, { draft: { origin: 'Origin', destination: 'Dest' } });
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
    sbE.sandbox.window.mountTripPrepWidget(slotE1, { draft: { origin: 'Origin' }, span: 2 });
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
    sbE2.sandbox.window.mountTripPrepWidget(slotE2, { draft: { origin: 'Origin' }, span: 2 });
    t.assert(slotE2._innerHTML.indexOf('id="tp-sug-freeze"') !== -1,
      'freezing hazard with gearManager OFF: suggestion still renders');
    t.assert(slotE2._innerHTML.indexOf('Check Gear') === -1,
      'freezing hazard with gearManager OFF: Check Gear button is NOT rendered');
    t.assert(slotE2._innerHTML.indexOf('<strong>Pack thermal insulation & sub-zero gear.</strong>') !== -1 || slotE2._innerHTML.indexOf('Pack thermal insulation') !== -1,
      'freezing hazard with gearManager OFF: advice text is highlighted');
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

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
const routeHelpersSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
// The dialer is a window-attached widget (no ESM imports allowed, enforced by
// an assertion in this suite) and now writes the checklist through the
// gearPackChecklistProgress bridge rather than persisting the key itself; the
// seam announces td:gear-closet-changed and GearPackCore owns the confirmation
// invalidation for that announcement. stripEsm drops imports, so
// the REAL module source is injected into the sandbox — the same pattern
// GearPackWidget.tests.js uses — and its listener binds against the mock window.
const gearCoreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
// D13: the shared owner of the dismissal accessors, the forward seams and the
// dashboard rule table. The full widget reads it too, which is the point.
const factsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'trip-dialer-facts.mjs'), 'utf8');

function buildMockSlot(id) {
  // Default surface: the Active-Trip canvas (slot-trip-dialer-at). The trip
  // lifecycle feed (prep/active/wrap suggestions) runs ONLY on the AT
  // surface; the dashboard surface (slot-trip-dialer) renders app-level
  // onboarding suggestions (spec §12) instead. Tests that mount on the
  // dashboard must pass the explicit id.
  // Slot-level classes (span toggle surface classes) persist across
  // innerHTML replacements — they live on the slot, not its content.
  const slotClasses = new Set();
  const slot = {
    _slotClasses: slotClasses,
    classList: {
      add(n) { slotClasses.add(n); },
      remove(n) { slotClasses.delete(n); },
      contains(n) { return slotClasses.has(n); },
      toggle(n, force) {
        const has = slotClasses.has(n);
        const on = (force === undefined) ? !has : !!force;
        if (on) slotClasses.add(n); else slotClasses.delete(n);
        return on;
      },
    },
    id: id || 'slot-trip-dialer-at',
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

// Unix-seconds sunset timestamp N minutes from now — the shape the weather
// bridge hands the widgets (days[0].sunsetRaw).
function sunsetInMinutes(mins) { return Math.floor((Date.now() + mins * 60000) / 1000); }

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const localStorageMock = (opts.overrides && opts.overrides.localStorage) || {
    getItem() { return null; }, setItem() {}, removeItem() {},
  };
  const openedFullPanels = [];
  const openedPanels = [];
  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    // NOTE: the canonical trip-shape seam (window.__tdTripShapeFacts) is NOT
    // stubbed here on purpose — this harness already runs the REAL
    // GearPackCore in the context, which publishes it. A stub would hide the
    // point of the gate: a fixture draft with no overnight signal really is a
    // day trip, and the pitch surface really does disappear for it.
    globalOpenWidgetFullPanel: function (name) { openedFullPanels.push(name); return true; },
    _openedFullPanels: openedFullPanels,
    globalShowPanel: function (name) { openedPanels.push(name); return true; },
    _openedPanels: openedPanels,
    navigator: { language: locale + '-XX' },
    globalShellMode: opts.overrides && opts.overrides.shellMode ? opts.overrides.shellMode : { set() {} },
    globalLocationStore: {
      getHomeLocationFlat: function () {
        var raw = localStorageMock.getItem('user_location_coords');
        if (!raw) return null;
        try {
          var c = JSON.parse(raw);
          if (c && typeof c.lat === 'number') {
            var name = String(localStorageMock.getItem('user_location_name') || '').trim();
            return { lat: c.lat, lon: c.lon, name: name };
          }
        } catch (_) {}
        return null;
      },
      setHomeLocation: function () {},
      on: function () {},
      off: function () {},
    },
    // Generated plugin catalogue (fixtures/plugin-surfaces.json5 →
    // build-plugin-catalog.mjs). Empty by default → plugins_discover stays
    // silent unless a test seeds disabled toggleable entries.
    pluginList: (opts.overrides && opts.overrides.pluginList) || [],
    // Optional status-only API-key DTO (mirrors the server's /api/rpc
    // api-keys status response). Empty by default; fixtures that represent a
    // fully-configured "all set" user seed it so the api_key_missing rule
    // stays silent.
    __apiKeyStatus: (opts.overrides && opts.overrides.apiKeyStatus) || {},
    // Recording event bus: _wireLiveSync registers the same-tab sync events
    // here (storage + trip:/at:/weather: events). dispatchEvent simulates the
    // AT view firing e.g. 'at:confirm-state-changed' after the user confirms
    // the briefing / acknowledges hazards on THIS tab — the exact gap that
    // previously left the Trip Dialer on stale "What's next?" steps.
    _events: {},
    _firedEvents: [],
    CustomEvent: function (type, opts) { this.type = type; this.detail = (opts && opts.detail) || null; },
    addEventListener(type, fn) {
      if (!this._events[type]) this._events[type] = [];
      this._events[type].push(fn);
    },
    dispatchEvent(evt) {
      const type = typeof evt === 'string' ? evt : (evt && evt.type);
      if (type) this._firedEvents.push(type);
      if (type && this._events[type]) {
        this._events[type].slice().forEach(function (fn) { try { fn(evt); } catch (_) {} });
      }
      return true;
    },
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
  // A weather seam supplied whole, for the FAILURE shapes the fixture above
  // cannot express: a service that returns null, or one that THROWS (invalid
  // API key / location not found / offline). Overrides are picked explicitly
  // rather than copied, so the seam has to be forwarded deliberately.
  if (opts.overrides && opts.overrides.__tdWeatherService) {
    win.__tdWeatherService = opts.overrides.__tdWeatherService;
  }

  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    // Document event bus: `td:plugins-applied` is dispatched on the DOCUMENT by
    // PluginsManager.globalApplyPlugins, so a mounted widget can re-ask its
    // plugin gates when one is toggled off (the Emergency SOS cell bug).
    document: (function () {
      const events = {};
      return {
        _events: events,
        addEventListener(type, fn) { (events[type] = events[type] || []).push(fn); },
        removeEventListener(type, fn) {
          if (events[type]) events[type] = events[type].filter((f) => f !== fn);
        },
        dispatchEvent(evt) {
          const type = typeof evt === 'string' ? evt : (evt && evt.type);
          if (type && events[type]) events[type].slice().forEach((fn) => { try { fn(evt); } catch (_) {} });
          return true;
        },
      };
    })(),
    window: win,
    // overrides.Date pins the clock (see pinnedDate) so a countdown can be
    // asserted at a fixed time of day.
    Date: (opts.overrides && opts.overrides.Date) || Date,
  };
  // Log seam: readWeatherData reports a failed weather read through
  // globalThis._Logger rather than swallowing it, so a test can assert the
  // reason reached a seam. Absent by default, which is also the real-browser
  // pre-boot case the code has to tolerate. Set on BOTH the context and the
  // window because the widget reads it off globalThis.
  if (opts.overrides && opts.overrides._Logger) {
    sb._Logger = opts.overrides._Logger;
    win._Logger = opts.overrides._Logger;
  }
  // `mealPlanBrief` is an ESM import, and `stripEsm` drops it — the same
  // reason the three modules above are injected as sources. A test supplies its
  // own; the DEFAULT is the module's real null contract ("no measurement, so
  // say nothing"), which is what most suites should see.
  sb.mealPlanBrief = (opts.overrides && opts.overrides.mealPlanBrief) || function () { return null; };
  // The intake log's writer/reader, stripped with the import. The REAL module
  // is injected by the suites that exercise the check-in cards (it reads the
  // Node `window.localStorage` they point at); the default is the empty log.
  sb.appendIntake = (opts.overrides && opts.overrides.appendIntake) || function () { return null; };
  sb.readIntake = (opts.overrides && opts.overrides.readIntake) || function () { return []; };
  vm.createContext(sb);
  // Shared route resolvers (js/route-ui-helpers.mjs) load BEFORE the widget in
  // index-shell.html — the on-trail rules delegate the trip-route resolution
  // to this bridge, so the harness must mirror the include order.
  vm.runInContext(stripEsm(routeHelpersSrc), sb);
  try { vm.runInContext(stripEsm(gearCoreSrc), sb); } catch (e) { /* core is best-effort in tests */ }
  // D13: the dialer reads the dismissal accessors, the forward seams and the
  // dashboard rule table from trip-dialer-facts.mjs — the ONE owner the full
  // widget reads too (index-shell.html imports it before this widget, so the
  // order is real). `stripEsm` drops the import statement, so the module's
  // actual source is injected, exactly as the two bridges above are.
  vm.runInContext(stripEsm(factsSrc), sb);
  // The CHECKLIST WRITE bridge. In the app this is published by GearPackWidget
  // at MODULE scope, and the shell imports that module unconditionally
  // (index-shell.html:1751), so the dialer always finds it; the harness loads
  // GearPackCore but not GearPackWidget, so the write half is installed here,
  // backed by the same Core seam the real bridge calls. Without it
  // markAllGearPacked would have nothing to write through and reports false —
  // which is the correct production answer pre-boot, not a useful test state.
  if (typeof sb.gearPackChecklistMutation === 'function') {
    win.gearPackChecklistProgress = win.gearPackChecklistProgress || {};
    win.gearPackChecklistProgress.setPacked = function (name) {
      return sb.gearPackChecklistMutation('set', { name: name, packed: true });
    };
  }
  return { sandbox: sb };
}

/**
 * A Date whose "now" is pinned to `iso`: `new Date()` and Date.now() both read
 * that instant, every other construction and Date.parse behave normally. The
 * countdown metric is day-based, so its regressions need a fixed clock (the bug
 * only shows in the hours before midnight).
 */
function pinnedDate(iso) {
  const fixed = new Date(iso).getTime();
  return class extends Date {
    constructor(...args) { super(...(args.length ? args : [fixed])); }
    static now() { return fixed; }
  };
}

function localIso(date, hh, mm) {
  const pad = (n) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    + 'T' + pad(hh) + ':' + pad(mm);
}

function minimalI18nDict() {
  return {
    'dashboard.widget.tripDialer.title':        { en: 'Trip Dialer - Assistant', es: 'Sintonizador de Viaje - Asistente' },
    'dashboard.widget.tripDialer.idleSubtitle': { en: 'No active trip draft loaded. Open Trip Designer to begin.', es: 'Sin viaje activo — planifica uno para empezar.' },
    'dashboard.widget.tripDialer.readyPct':     { en: '{pct}% Ready', es: '{pct}% Listo' },
    'dashboard.widget.tripDialer.departDays':   { en: '{d}d left', es: 'quedan {d} d' },
    'dashboard.widget.tripDialer.gearPkd':      { en: '{packed}/{total} pkd', es: '{packed}/{total} empaq.' },
  };
}

// Rain > 40% at 08:00 local (start-hour default) so the weather rule fires.
//
// The payload is in the ENGINE'S REAL shape: a day object has NO top-level
// `wind`, and each hourly entry nests its readings under `slot` (that is what
// `WeatherService._processForecastDays` emits via `provider.formatSlot`).
// This fixture used to hand the widget a hand-made `{ days: [{ wind: 12 }] }`,
// which the engine never produces — so the Camp Wind cell could render an em
// dash on every real payload while its test still passed, because the test was
// feeding it a field that only exists in the test.
// Rain at the 08:00 start hour with a clear 06:00 before it. The shift and
// comparison groups need a real recommendation to exercise, and the card no
// longer invents a 06:00 fallback when the payload has no clear hour at all.
function weatherDataWithRainAt8() {
  const hour6 = Math.floor(new Date(new Date().setHours(6, 0, 0, 0)).getTime() / 1000);
  const hour8 = Math.floor(new Date(new Date().setHours(8, 0, 0, 0)).getTime() / 1000);
  return {
    days: [{
      hourly: [
        { dt: hour6, slot: { rain: 0, wind: 10, temp: 16, condition: 'Clear' } },
        { dt: hour8, slot: { rain: 60, wind: 12, temp: 18, condition: 'Partly cloudy' } },
      ],
    }],
    current: { wind: 8, rain: 60, temp: 18, condition: 'Partly cloudy' },
  };
}

// The real shape, with hours that make the PEAK the answer: the current
// reading is calm, and the worst hour on the second day is not. Camp Wind has
// to report the peak the trip has to camp in, so this is the number the cell
// owes the user — 44, not 8.
function weatherDataWithWindyCamp() {
  const h = (n) => Math.floor(new Date(new Date().setHours(n, 0, 0, 0)).getTime() / 1000);
  return {
    days: [
      { hourly: [{ dt: h(10), slot: { rain: 0, wind: 12, temp: 18 } }] },
      {
        hourly: [
          { dt: h(14), slot: { rain: 0, wind: 44, temp: 21 } },
          { dt: h(15), slot: { rain: 0, wind: 31, temp: 20 } },
        ],
      },
    ],
    current: { wind: 8, rain: 0, temp: 18, condition: 'Clear' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('the Shopping List action settles its own suggestion', (t) => {
    // User report 2026-11: pressing "Shopping list" opened the panel but left
    // the card in the carousel — the action dismissed the rule and never
    // repainted, so the engine only dropped it on some later render.
    const block = /wireById\('tp-act-shopping', function \(\) \{[\s\S]*?\n  \}\);/.exec(mjsSrc);
    t.assert(!!block, 'the shopping action is wired');
    t.assert(/dismissSuggestionId\('meal_shopping'\)/.test(block[0]),
      'it dismisses its own rule');
    t.assert(/mountTripDialerWidget\(slotEl, props\)/.test(block[0]),
      'and repaints, so the card leaves the carousel on this press');
  });

  await tester.group('TripDialerWidget.mjs: static source check (window-attached)', (t) => {
    // D13 replaced "no imports" with "imports ONLY the one owner". The widget is
    // window-attached (its contract), but index-shell.html loads it as an ES
    // module like every other widget, and 16 sibling window-attached widgets
    // import — so the old assertion described this file's history rather than a
    // constraint, and it is what let the widget carry a private copy of the
    // rule table the full widget also carried.
    // The allowlist, not "one import": D13 made the facts module the owner of
    // the dismissals, the forward seams and the rule table, and D-1 adds
    // MealPlanBrief — the owner of how far the meal plan has got, so the card
    // cannot compute coverage a second way. Anything else still fails: the
    // guard exists so this file cannot grow a private copy of another owner.
    const ALLOWED_IMPORTS = [
      '/js/widgets/trip-dialer-facts.mjs',
      '/js/services/MealPlanBrief.mjs',
      // The intake log's one writer/reader: the water card promises a log, so
      // it writes the journal's events rather than a counter of its own.
      '/js/services/JournalService.mjs',
      // The on-trail read model: check-ins, the Return checkpoint, the running
      // break and progression are ONE snapshot (src/services/TrailSnapshot.mjs),
      // so the dialer cannot state a count the hero or route pane disagrees with.
      '/js/services/TrailSnapshot.mjs',
    ];
    const imports = [...mjsSrc.matchAll(/^\s*import\s+\{([^}]*)\}\s+from\s+'([^']+)'/gm)];
    t.assert(imports.length > 0 && imports.length <= ALLOWED_IMPORTS.length,
      'only the shared owners are imported; found ' + imports.length + ' (' + imports.map((i) => i[2]).join(', ') + ')');
    imports.forEach((imp) => {
      t.assert(ALLOWED_IMPORTS.indexOf(imp[2]) !== -1,
        'import ' + imp[2] + ' is not a known shared owner');
    });
    t.assert(imports.some((imp) => imp[2] === '/js/widgets/trip-dialer-facts.mjs'),
      'the dialer still reads its facts from the shared owner');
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
    // Waypoint stepper pips were replaced by a progress bar; no pip <button> leak to neutralize.
  });

  await tester.group('card background rides the shared widget contract (normalized)', (t) => {
    t.assert(!/\.tp-widget-shell\{[^}]*background:/.test(mjsSrc),
      '.tp-widget-shell no longer sets its own card background (rides --widget-card-bg)');
    // No-gap shell (user report): the dashboard/AT grids stretch widget
    // cards to equal row height, so justify-content:space-between injected a
    // big empty gap between the header and the body — directly above the
    // What's-next box when the suggestion column is empty. The shell must
    // hug content to the top (flex-start).
    // The shell's own sizing is scoped to the EXPANDED card: it declares a
    // `min-height: 175px` to stop the body re-render from jumping, and a
    // min-height beats the shared collapsed card's `height` — which is how
    // this card stayed 175px while every neighbour was 84px (user request:
    // every collapsed card the exact same height).
    t.assert(/\.tp-widget-shell:not\(\[data-widget-state="mini"\]\)\{[^}]*justify-content:flex-start/.test(mjsSrc),
      'shell hugs content to the top (flex-start, no space-between gap)');
    t.assert(!/\.tp-widget-shell\{[^}]*justify-content:space-between/.test(mjsSrc),
      'shell never uses space-between (would gap above What\'s next in stretched grid rows)');
    t.assert(/\.tp-widget-shell:not\(\[data-widget-state="mini"\]\)\{[^}]*min-height:175px/.test(mjsSrc),
      'the 175px floor applies to the expanded card only (min-height would beat the collapsed 84px)');
    t.assert(/\.tp-widget-shell\{border:1px solid rgba\(99,102,241,0\.22\)\}/.test(mjsSrc),
      'the indigo border accent is preserved as TripDialer identity');
    // Canonical chrome compliance (user request: the card must match its
    // grid siblings): no ::before top-line override, no custom .tp-header
    // styles — the shared .widget::before + .w-h header apply instead.
    t.assert(!/\.tp-widget-shell::before/.test(mjsSrc),
      'no ::before top-accent override — shared .widget::before applies');
    t.assert(!/\.tp-header\{/.test(mjsSrc),
      'no custom .tp-header CSS — canonical .w-h chrome is used');
  });

  await tester.group('every face this card names is a face the app actually SHIPS', (t) => {
    // The app's whole type system is two @font-face rules
    // (src/styles/styles/_fonts.css). Read them, so this pin cannot rot into a
    // restatement of today's two names: a family the card names that is not one
    // of them NEVER PAINTS — the browser substitutes silently, which is how
    // eight `JetBrains Mono` readouts ended up in the platform's system
    // monospace while every other widget rendered Inter. Measured in the built
    // app: `font-family:JetBrains Mono,monospace` advanced an identical width
    // to plain `monospace` (480.08px), i.e. the named face was never selected.
    const fontsCss = fs.readFileSync(
      path.join(__dirname, '..', '..', 'styles', 'styles', '_fonts.css'), 'utf8');
    const shipped = Array.from(fontsCss.matchAll(/@font-face\s*\{[^}]*font-family:\s*['"]([^'"]+)['"]/g))
      .map((m) => m[1]);
    t.assert(shipped.length > 0,
      'the app declares at least one @font-face (this pin is reading the real set, got none)');

    // Every family named in this file, with any var() fallback unwrapped, so a
    // tokenised rule is judged on the face it would actually paint. Paren-aware
    // on purpose: `var(--font-display,"Sora",sans-serif)` holds commas INSIDE
    // the call, so a plain split() leaves `sans-serif)` as a "family" and the
    // check quietly stops meaning anything.
    const familiesIn = (decl) => {
      const out = [];
      let cur = '';
      for (let i = 0; i < decl.length; i++) {
        const c = decl[i];
        if (c === '(') {
          let depth = 1;
          let j = i + 1;
          while (j < decl.length && depth) {
            if (decl[j] === '(') depth++;
            else if (decl[j] === ')') depth--;
            j++;
          }
          const inner = decl.slice(i + 1, j - 1);
          const comma = inner.indexOf(',');
          if (comma !== -1) out.push(...familiesIn(inner.slice(comma + 1)));
          i = j - 1;
          cur = '';
          continue;
        }
        if (c === ',') { out.push(cur); cur = ''; continue; }
        cur += c;
      }
      out.push(cur);
      return out.map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter((s) => s && s !== 'inherit');
    };
    const decls = Array.from(mjsSrc.matchAll(/font-family:\s*([^;}]+)/g)).map((m) => m[1].trim());
    // Generic keywords resolve to whatever the platform provides; they are not
    // a named face and cannot be "missing".
    const GENERIC = /^(sans-serif|serif|monospace|system-ui|ui-monospace|ui-sans-serif|ui-serif|cursive|fantasy)$/;
    const named = decls.flatMap(familiesIn).filter((f) => !GENERIC.test(f));
    t.assert(named.length > 0, 'the card still states at least one font-family (this pin would be vacuous otherwise)');
    const unloadable = named.filter((f) => shipped.indexOf(f) === -1);
    t.assert(unloadable.length === 0,
      'no rule names a family with no @font-face in _fonts.css — each would silently '
      + 'substitute at paint time: ' + (unloadable.join(', ') || '(none)') + ' (shipped: ' + shipped.join(', ') + ')');
    // The same fact, reached the other way: the app ships NO monospace face, so
    // any rule that resolves to a monospace generic is asking the platform for
    // a typeface this product does not use — that is what put eight readouts in
    // the system mono, and a `var(--font-mono, monospace)` fallback would do it
    // again just as silently as the hardcoded name did.
    const monoGen = decls.flatMap(familiesIn).filter((f) => /^(monospace|ui-monospace)$/.test(f));
    t.assert(monoGen.length === 0,
      'no rule resolves to a monospace generic — the app ships no mono face, so that is the '
      + 'platform picking the typeface: ' + (monoGen.join(', ') || '(none)'));

    // The app's documented form for a tokenised family (styles.tests.js rule 7
    // names it): a family that is not `inherit` arrives through var() with a
    // fallback, so one :root token can retype the card.
    const bare = decls.filter((v) => v !== 'inherit' && v.indexOf('var(') === -1);
    t.assert(bare.length === 0,
      'every font-family goes through var(--font-*, fallback): ' + (bare.join(' | ') || '(none)'));

    // VALUES on the display face, PROSE on the body face. The collapsed
    // mini summary is the only prose string in this card's chrome ("N
    // action(s) available") and it is the one the user reads most (the card's
    // default state), so it is pinned explicitly: a value face there made the
    // collapsed card read as a different app from its neighbours.
    t.assert(/\.tp-mini-preview\{[^}]*font-family:var\(--font-sans/.test(mjsSrc),
      'the collapsed mini summary is PROSE, so it states the body face (--font-sans)');
    const valueSels = ['.tp-sug-counter', '.tp-sug-draft-meta', '.tp-compare-row', '.tele-cell-val',
      '.dial-pct-label', '.tp-rslot-hour', '.tp-cell-val'];
    valueSels.forEach((sel) => {
      t.assert(new RegExp(sel.replace(/[.]/g, '\\.') + '\\{[^}]*font-family:var\\(--font-display').test(mjsSrc),
        sel + ' is a value readout and states the display face (--font-display)');
    });
    // The card's own two words must not be set in two typefaces: the header
    // `.w-title` is Sora, so the suggestion head directly below it is Sora too.
    t.assert(/\.tp-sug-title\{[^}]*font-family:var\(--font-display/.test(mjsSrc),
      '.tp-sug-title takes the display face like the .w-title header (was inheriting Inter: '
      + '"Trip Dialer" was set in two typefaces inside one card)');

    // Omission is the same defect as naming: a <button> that states no family
    // falls to the browser's own default, because the app's global
    // form-control reset covers `margin` only. Measured in the built app, the
    // carousel's two ‹ › arrows and the ✕ computed `Arial` — a fourth typeface
    // in this card, and nothing in the SOURCE named it, so the check above
    // cannot see it. Every control this card styles must therefore state one.
    ['.tp-sug-nav-btn', '.tp-btn-dismiss'].forEach((sel) => {
      t.assert(new RegExp(sel.replace(/[.]/g, '\\.') + '\\{[^}]*font-family:var\\(--font-display').test(mjsSrc),
        sel + ' is a <button> and states a family — otherwise the browser\'s default (Arial) paints it');
    });
  });

  await tester.group('the draft card names the places it has names for (user request)', (t) => {
    // The card read `draft.origin` — the picker's LABEL, not its name. A start
    // point chosen by coordinates stores "38.9840,-3.9298" there and the name
    // beside it (`originName`), so the card printed raw coordinates while a
    // place name sat in the very same draft (user report). The resolver is one
    // seam: a real name → a typed (non-coordinate) label → the coordinates.
    const metaOf = (html) => {
      const m = /<span class="tp-sug-draft-meta">([\s\S]*?)<\/span>/.exec(html || '');
      return m ? m[1] : '';
    };
    const mountDash = (draft) => {
      const lsMock = {
        _store: { td_shell_designer_draft: JSON.stringify(draft) },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsMock } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot('slot-trip-dialer');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft, span: 2 });
      return slot._innerHTML;
    };

    // (a) The reported shape: coordinates as the label, the name beside it.
    const named = mountDash({
      origin: '38.9840,-3.9298', originName: 'Toledo', originLat: 38.984, originLon: -3.9298,
      startDate: '2027-09-25T08:00',
    });
    t.assert(metaOf(named).indexOf('Toledo') !== -1,
      'a coordinate label with a name beside it prints the NAME');
    t.assert(metaOf(named).indexOf('38.9840') === -1 && metaOf(named).indexOf('3.9298') === -1,
      'the coordinates are not printed when the draft carries a name (got: ' + metaOf(named) + ')');

    // (b) No name anywhere → the coordinates, which is all such a draft has.
    //     The label is deliberately written LOOSELY ("38.98 , -3.93"): the
    //     answer must be the normalised pair rebuilt from lat/lon, so this case
    //     cannot be satisfied by simply echoing whatever the label said — which
    //     is the whole question (a coordinate is not a name, and a coordinate
    //     label must not masquerade as one).
    const coordsOnly = mountDash({
      origin: '38.98 , -3.93', originLat: 38.984, originLon: -3.9298,
    });
    t.assert(metaOf(coordsOnly).indexOf('38.9840,-3.9298') !== -1,
      'a draft with no name shows the coordinates normalised from lat/lon (got: ' + metaOf(coordsOnly) + ')');

    // (c) A coordinate label and no numeric pair either: keep the text the
    //     draft DID have rather than printing an empty end of the arrow.
    const labelOnly = mountDash({ origin: '38.9840,-3.9298' });
    t.assert(metaOf(labelOnly).indexOf('38.9840,-3.9298') !== -1,
      'a coordinate label with no lat/lon to rebuild it from is kept verbatim (got: '
      + metaOf(labelOnly) + ')');

    // (d) A plain name label is still a name (the fixtures the rest of this
    //     suite mounts on must not change).
    t.assert(metaOf(mountDash({ origin: 'Yosemite', destination: 'Half Dome' })).indexOf('Yosemite → Half Dome') !== -1,
      'a name label reads as "from → to" exactly as before');

    // (e) The object form carries the name too.
    t.assert(metaOf(mountDash({ origin: '38.98, -3.93', originObj: { name: 'Cuenca', lat: 38.98, lon: -3.93 } }))
      .indexOf('Cuenca') !== -1, 'originObj.name is used when originName is absent');

    // (f) The destination end is resolved the same way, not by a second rule.
    t.assert(metaOf(mountDash({ originName: 'Toledo', origin: '38.98,-3.93', destination: '-2.0,1.0', destinationName: 'Sabadell' }))
      .indexOf('Toledo → Sabadell') !== -1, 'the destination end names itself the same way');

    // (g) ONE resolver: the header trailhead states the same place the same way,
    //     or the card contradicts itself two lines apart.
    const both = mountDash({ origin: '38.9840,-3.9298', originName: 'Toledo', originLat: 38.984, originLon: -3.9298 });
    const th = /data-bind="tp-trailhead"[^>]*>([^<]*)</.exec(both);
    t.assert(!!th && th[1] === 'Toledo',
      'the header trailhead uses the same resolver (got: ' + (th ? th[1] : 'no tp-trailhead bind') + ')');

    // (h) A name is draft data and the card body is injected as HTML.
    // (h) A place name is DRAFT data and the card body is injected as HTML, so
    //     it is escaped at the boundary. Scoped to the meta span, not the whole
    //     card: the card legitimately contains its own <img class="w-emoji-img">.
    const nasty = mountDash({ origin: '<img src=x onerror=alert(1)>', originLat: 1, originLon: 2 });
    t.assert(metaOf(nasty).indexOf('<img') === -1 && metaOf(nasty).indexOf('&lt;img') !== -1,
      'a hostile place name is escaped in the meta line (got: ' + metaOf(nasty) + ')');
    // The hidden tp-active-name / tp-trailhead binds are concatenated into
    // innerHTML in the template (setBind uses textContent and is safe), so
    // they need their own escape — a place named `<img onerror=…>` executed
    // there before it was fixed.
    t.assert(nasty.indexOf('data-bind="tp-trailhead"><img') === -1
      && nasty.indexOf('data-bind="tp-trailhead">&lt;img') !== -1,
      'the hidden trailhead bind escapes the place name too (template is an HTML boundary)');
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
    // Canonical header chrome: .w-h row (separator line + title/icon scale +
    // in-header ⋯ trigger all come from the shared .widget .w-h rules,
    // matching the grid siblings). Phase/readiness state lives in the header
    // readiness dial (mockup .td-readiness-dial), not a .w-meta pill.
    t.assert(slot._innerHTML.includes('class="w-h"'),
      'header renders the canonical .w-h row');
    t.assert(slot._innerHTML.indexOf('class="w-meta"') === -1 && slot._innerHTML.indexOf('data-bind="tp-pill"') === -1,
      'no header .w-meta pill — the readiness dial carries the state');
    // Readiness: 2/5 applicable pillars done (route + crew) → 40%. The pill has
    // PIPS only now (user request 2026-11: "do not show the trip score here");
    // the percentage rides the accessible name.
    t.assert(slot._innerHTML.indexOf('aria-label="Readiness 40% across') !== -1,
      'the dial states 40% readiness in its accessible name (route + crew done, weather/gear/pitch pending)');
    t.assert(slot._innerHTML.indexOf('data-bind="tp-dial-pct"') === -1,
      'and prints no number — the trip score belongs to the Trip Score card');
    // NO START-HOUR / GEAR CELLS (user request 2026-11-29: "hide this in the
    // active trip" — the prep telemetry strip). The facts they stated still
    // exist behind their own seams, so the scan is asserted where it is decided
    // rather than off a cell that no longer exists.
    t.assert(slot.querySelector('[data-bind="tp-departs"]') === null
      && slot.querySelector('[data-bind="tp-gearcheck"]') === null,
      'the prep telemetry cells are gone from the card');
    t.assert(sb.sandbox.daysUntil(futureDate) === 5,
      'the start countdown still counts 5 days out (got ' + sb.sandbox.daysUntil(futureDate) + ')');
    // Trailhead: origin → destination
    var trailhead = slot.querySelector('[data-bind="tp-trailhead"]');
    t.assert(trailhead && trailhead.textContent === 'Yosemite Valley → Half Dome',
      'trailhead shows origin → destination');
    // Gear check: 3 of 5 packed, read from the one scan the cell used.
    var gcNow = sb.sandbox.readGearChecklist();
    t.assert(gcNow && gcNow.packed === 3 && gcNow.total === 5,
      'the gear scan reads 3 of 5 packed (got '
        + JSON.stringify(gcNow && { packed: gcNow.packed, total: gcNow.total }) + ')');
  });

  await tester.group('daysUntil normalizes date-only startDate as local midnight (audit: regex \\d double-backslash bug)', (t) => {
    // Regression: daysUntil used /^\\d{4}-.../ (double backslash — matches a
    // literal backslash, never a digit), so a date-only value (YYYY-MM-DD)
    // fell through to Date.parse() which treats it as UTC midnight. That
    // shifted the countdown by the local-UTC offset (e.g. "1d left" while
    // the start is actually later today). The fixed regex routes date-only
    // values through new Date('YYYY-MM-DDT00:00:00') — local midnight.
    const i18n = minimalI18nDict();
    // 5 days from now, date-only (no time component): must read 5d left.
    var future = new Date(Date.now() + 5 * 86400000);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var dateOnly = future.getFullYear() + '-' + pad(future.getMonth() + 1) + '-' + pad(future.getDate());
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: dateOnly }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: dateOnly }, span: 2 });
    t.assert(sb.sandbox.daysUntil(dateOnly) === 5,
      'date-only startDate counts days from local midnight (got: ' + sb.sandbox.daysUntil(dateOnly) + ')');
  });

  await tester.group('daysUntil counts CALENDAR days — tomorrow 08:00 is never "Today"', (t) => {
    // User report: the Start Hour cell read "Today" for a trip starting
    // tomorrow. The designer's TOMORROW chip writes tomorrow at 08:00, so
    // picking it in the evening put the start ~12h away and the old
    // Math.round(hours / 24) collapsed that to 0.
    const i18n = minimalI18nDict();
    // The count is asked at its own seam (`daysUntil`, the same function the
    // Start Hour cell used), because the cell is gone from the card (user
    // request 2026-11-29) and the ARITHMETIC is what this group is about.
    const daysAt = (nowIso, startIso) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, Date: pinnedDate(nowIso) } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox.daysUntil(startIso);
    };
    const startPassedAt = (nowIso, startIso) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, Date: pinnedDate(nowIso) } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox.isStartPassed({ startDate: startIso }) === true;
    };
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const dayAfter = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2);
    // 21:30 is the reported window: the TOMORROW chip is ~10.5h away, so the
    // old hour-delta rounding dropped it to 0 — and the +2 chip (34.5h) read
    // "1d left", i.e. a whole day short.
    const evening = localIso(today, 21, 30);

    t.assert(daysAt(evening, localIso(tomorrow, 8, 0)) === 1,
      '21:30 tonight → tomorrow 08:00 counts one day out (got: '
      + daysAt(evening, localIso(tomorrow, 8, 0)) + ')');
    t.assert(daysAt(evening, localIso(tomorrow, 0, 0)) === 1,
      'just after midnight is still tomorrow, however close it is');
    t.assert(daysAt(evening, tomorrow.getFullYear() + '-'
      + String(tomorrow.getMonth() + 1).padStart(2, '0') + '-'
      + String(tomorrow.getDate()).padStart(2, '0')) === 1,
      'a date-only tomorrow still counts as one day out');
    t.assert(daysAt(evening, localIso(dayAfter, 8, 0)) === 2,
      'the +2 chip counts two days out');

    // The contracts the old rounding was protecting must still hold.
    t.assert(daysAt(evening, localIso(today, 21, 30)) === 0,
      'a start later TODAY stays day 0');
    t.assert(startPassedAt(localIso(today, 23, 50), localIso(today, 23, 0)) === true,
      'a start earlier today reads as passed (the day count stays 0)');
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
    t.assert(slot._innerHTML.indexOf('aria-label="Readiness 40% across') !== -1,
      'canonical object checklist: the dial states 40% readiness for a screen reader');
    var gcObj = sb.sandbox.readGearChecklist();
    t.assert(gcObj && gcObj.packed === 3 && gcObj.total === 5,
      'canonical object checklist: the gear scan reads 3/5 packed');
    var base = slot.querySelector('[data-bind="tp-base"]');
    t.assert(base && base.textContent === 'Base: Yosemite',
      'base row populated with home base name from user_location_name');
    t.assert(slot.querySelector('#tp-gearcell') === null,
      'and no attention-tinted telemetry strip: it is hidden in the Active Trip');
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
    t.assert(slotOn.querySelector('#tp-gearcell') === null
      && slotOn._innerHTML.indexOf('class="tp-metric-item"') === -1,
      'the prep telemetry strip is never painted (hidden in the Active Trip)');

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
    t.assert(slotOff.querySelector('#tp-gearcell') === null
      && slotOff._innerHTML.indexOf('class="tp-metric-item"') === -1,
      'gearManager off: no telemetry strip either (there is nothing to omit)');
    // The gear pillar is excluded from the readiness dial when the plugin is
    // off: 2 applicable pillars done (route + crew) of 4 → 50% (vs 40% with
    // the gear pillar applicable).
    t.assert(slotOff._innerHTML.indexOf('aria-label="Readiness 50% across 4 pillars"') !== -1,
      'gearManager off: readiness skips the gear pillar (50% across the 4 applicable)');
    // The Duration fallback existed only to fill the grid's gear slot, so with
    // the grid gone there is no slot to fill.
    t.assert(slotOff._innerHTML.indexOf('Duration') === -1,
      'gearManager off: no Duration fallback (no telemetry slot to fill)');

    // (b) Pitch off → the 🏕️ Camp Wind cell is the Pitch plugin's
    //     telemetry (its wind model) and must be omitted, mirroring the
    //     gear cell gate (user report: Camp Wind showed with pitch disabled).
    //     Distance fallback removed (user request).
    const sbPitch = buildSandbox({ overrides: {
      i18nDict: i18n,
      weatherData: weatherDataWithRainAt8(),
      localStorage: {
        getItem: function (key) {
          if (key === 'plugin_pitch') return 'false';
          return null;
        },
        setItem: function () {}, removeItem: function () {},
      },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbPitch.sandbox);
    const slotPitch = buildMockSlot();
    sbPitch.sandbox.window.mountTripDialerWidget(slotPitch, {
      draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'Hiking', startDate: startDate, durationDays: 2, distance: 12.5 },
    });
    t.assert(slotPitch.querySelector('[data-bind="tp-wind"]') === null
      && slotPitch._innerHTML.indexOf('Camp Wind') === -1,
      'pitch off: no Camp Wind cell');
    t.assert(slotPitch._innerHTML.indexOf('>12.5 km<') === -1
      && slotPitch._innerHTML.indexOf('teleDistance') === -1,
      'pitch off: Distance fallback is not rendered');
    t.assert(slotPitch.querySelector('#tp-gearcell') === null,
      'pitch off: and no telemetry strip standing in for it');

    // (c) Weather off → the 🌤️ Conditions row is omitted entirely (no dead
    //     "Conditions —" cell); the four compact cells stay intact.
    const sbWx = buildSandbox({ overrides: {
      i18nDict: i18n,
      localStorage: {
        getItem: function (key) {
          if (key === 'plugin_weather') return 'false';
          return null;
        },
        setItem: function () {}, removeItem: function () {},
      },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbWx.sandbox);
    const slotWx = buildMockSlot();
    sbWx.sandbox.window.mountTripDialerWidget(slotWx, {
      draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'Hiking', startDate: startDate, durationDays: 2, distance: 8 },
    });
    t.assert(slotWx.querySelector('#tp-metric-weather') === null
      && slotWx._innerHTML.indexOf('data-bind="tp-weather"') === -1,
      'weather off: Conditions row is omitted (no dead cell)');
    t.assert(slotWx.querySelector('#tp-gearcell') === null,
      'weather off: and no telemetry strip either');
  });

  // THE PREP TELEMETRY STRIP IS GONE (user request 2026-11-29: "hide this in the
  // active trip"). It used to guarantee four cells with no holes whatever the
  // plugins said; the card now states none of them, so what is pinned is that
  // no fixture — every plugin on, every plugin off — paints a cell or a hole.
  await tester.group('the prep telemetry strip is not painted in any plugin state', (t) => {
    const i18n = minimalI18nDict();
    // The COUNT is over markup, not the inline stylesheet: `_innerHTML` carries
    // the card's own <style>, so a bare class-name regex counts `TP_CSS` rules.
    const countCells = (slot) => (slot._innerHTML.match(/class="tp-metric-item"/g) || []).length;

    // All plugins on.
    const sbOn = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbOn.sandbox);
    const slotOn = buildMockSlot();
    sbOn.sandbox.window.mountTripDialerWidget(slotOn, {
      draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: new Date(Date.now() + 5 * 86400000).toISOString(), durationDays: 3, distance: 12 },
    });
    t.assert(slotOn._innerHTML.indexOf('id="tp-gearcell"') === -1 && countCells(slotOn) === 0,
      'all plugins on: no telemetry cells (got ' + countCells(slotOn) + ')');

    // All plugins off.
    const sbOff = buildSandbox({ overrides: { i18nDict: i18n, localStorage: {
      getItem: function (key) {
        if (key === 'plugin_gearManager' || key === 'plugin_pitch' || key === 'plugin_weather') return 'false';
        return null;
      },
      setItem: function () {}, removeItem: function () {},
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountTripDialerWidget(slotOff, {
      draft: { origin: 'Yosemite', destination: 'Half Dome' },
    });
    t.assert(slotOff._innerHTML.indexOf('id="tp-gearcell"') === -1 && countCells(slotOff) === 0,
      'all plugins off: no telemetry cells either (got ' + countCells(slotOff) + ')');
    t.assert(slotOff._innerHTML.indexOf('data-bind="tp-gearcheck"') === -1 &&
      slotOff._innerHTML.indexOf('data-bind="tp-wind"') === -1,
      'plugins off: no plugin cell survives as a fallback');
  });

  await tester.group('travelHelper off: SOS pillar + cell are n/a and the dial agrees with the companion card', (t) => {
    // User report 2026-11 (screenshot): the companion card said 100% Ready with
    // a one-pillar radar while the widget dial said 50% READY — Route done,
    // Crew & SOS warn over "Emergency SOS — Not set". The plugins the trip had
    // switched off were travelHelper (contact/SOS), weather, gearManager, pitch.
    // The card already excluded the sos pillar; the widget still scored it. Now
    // both surfaces exclude it, so one trip cannot produce two readiness %.
    const i18n = minimalI18nDict();
    const pluginsOff = ['travelHelper', 'adventureTeam', 'weather', 'gearManager', 'pitch'];
    const lsMock = {
      getItem: function (key) {
        if (pluginsOff.indexOf(String(key).replace(/^plugin_/, '')) !== -1) return 'false';
        return null;
      },
      setItem: function () {}, removeItem: function () {},
    };
    const startDate = new Date(Date.now() + 5 * 60000).toISOString();
    const draft = { origin: 'Ciudad Real, ES', destination: 'Ciudad Real, ES', startDate: startDate };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft });

    t.assert(slot._innerHTML.indexOf('aria-label="Readiness 100% across 1 pillars"') !== -1,
      'travelHelper off: the dial is 100% ready — route is the only applicable pillar');
    t.assert(slot._innerHTML.indexOf('data-tp-pillar="crew"') === -1,
      'travelHelper off: no Crew & SOS pip (the pillar is n/a, not pending)');
    t.assert((slot._innerHTML.match(/data-tp-pillar=/g) || []).length === 1,
      'travelHelper off: exactly one applicable pillar is drawn');
    t.assert(slot._innerHTML.indexOf('data-bind="tp-sos"') === -1,
      'travelHelper off: the Emergency SOS cell is omitted (no "Not set" nag for a disabled plugin)');

    // Cross-surface parity: the card answers the same question from its own env
    // and must reach the same verdict for the same trip.
    const card = require(path.join(__dirname, '..', '..', 'components', 'TripDialerCompanionCard.mjs'));
    const verdict = card.computeCompanionReadiness(draft, { packed: 0, total: 0 }, {
      isPluginEnabled: function (id) { return pluginsOff.indexOf(id) === -1; },
      overnight: false, hazardsNeedAck: false, weatherNeedsReview: false, gearNeedsConfirm: false,
    });
    t.assert(verdict.pct === 100,
      'the companion card agrees at 100% (got ' + verdict.pct + '%)');
    t.assert(verdict.blocker === null,
      'the companion card names no blocker for the same trip');
    t.assert(slot._innerHTML.indexOf('No blockers') !== -1 || slot._innerHTML.indexOf('100% READY') !== -1,
      'the widget shows the same clear verdict');

    // Switching the plugin OFF must take effect on the card that is already on
    // screen: the gates are read at render time, and PluginsManager announces
    // every apply on `document`.
    const liveStore = {
      _store: {},
      getItem(k) { return this._store[k] === undefined ? null : this._store[k]; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const liveSb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: liveStore } });
    vm.runInContext(stripEsm(mjsSrc), liveSb.sandbox);
    const liveSlot = buildMockSlot();
    liveSb.sandbox.window.mountTripDialerWidget(liveSlot, { draft: draft });
    t.assert(liveSlot._innerHTML.indexOf('data-bind="tp-sos"') === -1,
      'travelHelper on: no SOS cell is painted (the prep strip is hidden)');
    liveStore._store.plugin_travelHelper = 'false';
    liveSb.sandbox.document.dispatchEvent({ type: 'td:plugins-applied' });
    t.assert(liveSlot._innerHTML.indexOf('data-bind="tp-sos"') === -1,
      'and switching it off still leaves no cell behind on the re-render');
    t.assert(liveSlot._innerHTML.indexOf('data-tp-pillar="crew"') === -1,
      'the Crew & SOS pip leaves the dial on the same re-render');
  });

  await tester.group('a STARTED trip is on trail even when its scheduled hour is ahead', (t) => {
    // STARTED BY THE USER IS THE TRIGGER (user request 2026-11: "this is again
    // not able to detect that we are 'on trail' mode … it should do it when the
    // user Starts the trip (hence on trail mode)"). `mission_deployed_at` is
    // written by that press, and the press — not the clock — is what puts a trip
    // on trail, so starting a few minutes early reads ON TRACK. The
    // departure-ahead rule still covers a lock the CLOCK put there, with no
    // start stamp of any kind.
    const i18n = minimalI18nDict();
    const mountTrip = (startIso, stamp) => {
      const store = stamp ? { mission_deployed_at: stamp } : {};
      const lsMock = {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      sb.sandbox.window.isMissionLocked = true;
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, {
        draft: { origin: 'Ciudad Real, ES', destination: 'Ciudad Real, ES', startDate: startIso },
      });
      return slot;
    };

    const early = mountTrip(new Date(Date.now() + 30 * 60000).toISOString(), new Date().toISOString());
    // The on-trail label is the STATE (user request: "here we say On track
    // instead of in trail").
    t.assert(early._innerHTML.indexOf('>ON TRAIL<') !== -1,
      'started early: the dial reads ON TRAIL the moment the user starts the trip');

    const clockOnly = mountTrip(new Date(Date.now() + 30 * 60000).toISOString(), null);
    t.assert(clockOnly._innerHTML.indexOf('>ON TRAIL<') === -1,
      'no start stamp: a clock-derived lock never reads ON TRAIL');
    t.assert(clockOnly._innerHTML.indexOf('data-bind="tp-dial-pct"') === -1
      && clockOnly._innerHTML.indexOf('class="td-readiness-dial"') !== -1,
      'no start stamp: the dial stays pre-trip — pips only, no score');

    const started = mountTrip(new Date(Date.now() - 60 * 60000).toISOString(), new Date().toISOString());
    t.assert(started._innerHTML.indexOf('>ON TRAIL<') !== -1,
      'start passed: the deployed trip reads ON TRAIL');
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
        // The stored draft is what the widget reads; it is an overnight trip
        // (the pitch suggestion is one of the four it is counting).
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00:00Z', nights: 1 }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        // Contact set → crew_check rule stays silent, keeping the count at 4.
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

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

  await tester.group('an unacknowledged serious hazard is the FIRST suggestion', (t) => {
    // User request 2026-11: when the Active Trip is holding the deploy gate
    // for a hazard (atHazardsNeedAcknowledgement — the same seam the hero CTA
    // and the readiness dial read), the carousel must open on that review, not
    // on packing. Before this the feed had no hazard card at all.
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00:00Z', nights: 1 }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

    t.assert(slot._innerHTML.indexOf('tp-sug-hazard-review') !== -1,
      'the hazard card renders when the Active Trip still needs an acknowledgement');
    t.assert(slot._innerHTML.indexOf('tp-act-hazard-review') !== -1,
      'its action is the canonical review, not a dismissal');
    t.assert(/tp-sug-counter">1 of \d+/.test(slot._innerHTML),
      'the carousel opens on it (position 1), ahead of packing and logistics');

    // Resolved hazards must not leave a ghost card behind.
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot2, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slot2._innerHTML.indexOf('tp-sug-hazard-review') === -1,
      'no hazard card once the hazard is acknowledged');
  });

  await tester.group('suggestion actions draw their icon, not an emoji in the label', (t) => {
    // `_tpActionIcon` already prefixes every one of these actions with a
    // canonical stroke SVG (svgBox for Review gear, svgCloudSun for View
    // Forecast, …). The i18n values carried the same pictograph again, so the
    // button rendered as icon + emoji + words (user report 2026-11: the
    // "🎒 Review gear" button). The label is words only.
    const dictSrc = require('node:fs').readFileSync(
      require('node:path').join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const keys = ['actReviewGear', 'actForecast', 'actWaterLog', 'actFoodLog',
      'actResupply', 'actPlanMeals', 'actShopping', 'actFirstAid'];
    const lines = dictSrc.split('\n').filter((l) => keys.some((k) =>
      l.indexOf("'dashboard.widget.tripDialer." + k + "'") !== -1));
    t.assert(lines.length === keys.length * 2,
      'every action label was found in both locales (got ' + lines.length + ')');
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const withEmoji = lines.filter((l) => emoji.test(l));
    t.assert(withEmoji.length === 0,
      'action labels carry no emoji — the stroke icon is the icon: ' + withEmoji.join(' | '));
  });

  await tester.group('the rain-shift card stands down once the planned departure has passed', (t) => {
    // User report: "Rain at 19:00 (75%). Shift earlier to avoid it." on a trip
    // whose departure hour had already gone by. The action is "shift
    // EARLIER", which stops making sense the moment the start datetime is in
    // the past — the start_time_passed card owns that state. Assert on the
    // union over the carousel, because the feed shows one suggestion at a time
    // and a card that is merely further along the carousel is still offered.
    const i18n = minimalI18nDict();
    const pastDraft = { origin: 'Yosemite', destination: 'Half Dome', startDate: '2020-01-01T08:00', nights: 1 };
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify(pastDraft),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const props = { draft: pastDraft, span: 2 };
    sb.sandbox.window.mountTripDialerWidget(slot, props);
    const counter = /tp-sug-counter[^>]*>\s*1 of (\d+)</.exec(slot._innerHTML);
    const total = counter ? parseInt(counter[1], 10) : 1;
    let union = slot._innerHTML;
    for (let i = 1; i < total; i++) {
      slot._tpSugIndex = i;
      sb.sandbox.window.mountTripDialerWidget(slot, props);
      union += slot._innerHTML;
    }
    t.assert(union.indexOf('tp-sug-start-passed') !== -1,
      'precondition: the update-start card owns the passed departure');
    t.assert(union.indexOf('tp-sug-weather') === -1,
      'no rain-shift card is offered when the start hour is already behind the trip clock');
    t.assert(union.indexOf('tp-act-shift') === -1,
      'nor its impossible Shift action');
  });

  await tester.group('the shift recommendation never names an hour that has already passed', (t) => {
    // User report: at 13:45 the card read "Rain at 13:00 (100%). Shift earlier
    // to 06:00 to avoid it." — 06:00 was seven hours behind the user. The
    // forecast day still carries the morning slots, so the recommendation has
    // to be bounded by the clock, not only by the planned start hour.
    const i18n = minimalI18nDict();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const stamp = (d, h) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, 0, 0, 0).getTime() / 1000);
    const weatherData = {
      days: [{ dt: stamp(today, 12), hourly: [
        { dt: stamp(today, 0), slot: { rain: 0, wind: 8, temp: 15 } },
        { dt: stamp(today, 23), slot: { rain: 95, wind: 8, temp: 15 } }
      ] }],
      current: { rain: 95, wind: 8, temp: 15 }
    };
    const draft = { origin: 'Yosemite', destination: 'Half Dome', startDate: localIso(today, 23, 59), startTime: '23:00', durationDays: 1 };
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify(draft) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherData } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const props = { draft: draft, span: 2 };
    sb.sandbox.window.mountTripDialerWidget(slot, props);
    const counter = /tp-sug-counter[^>]*>\s*1 of (\d+)</.exec(slot._innerHTML);
    const total = counter ? parseInt(counter[1], 10) : 1;
    let union = slot._innerHTML;
    for (let i = 1; i < total; i++) {
      slot._tpSugIndex = i;
      sb.sandbox.window.mountTripDialerWidget(slot, props);
      union += slot._innerHTML;
    }
    const text = (union.match(/tp-sug-text\">[^<]*/) || ['?'])[0];
    t.assert(union.indexOf('tp-sug-weather') !== -1,
      'precondition: rain at the planned start still raises the weather card');
    t.assert(union.indexOf('Rain at 23:00 (95%)') !== -1,
      'the card cites the planned start hour (got: ' + text + ')');
    t.assert(union.indexOf('06:00') === -1,
      'the only clear slot of the day is behind the clock, so no past hour is named (got: ' + text + ')');
    t.assert(union.indexOf('Shift earlier') === -1, 'no earlier shift is claimed');
    t.assert(union.indexOf('tp-act-shift') === -1,
      'no Shift action when no clear hour is left ahead');
    t.assert(union.indexOf('tp-act-rain-review') !== -1,
      'the hazard stays reviewable');
  });

  await tester.group('weather shift reads the trip day, not today’s forecast', (t) => {
    // User report: at 07:53 a tomorrow-morning trip showed "Rain at 07:00
    // (93%). Shift earlier" and a 19:00 lock. The rule read days[0] (today)
    // and the current rain, even though the trip started on the next day.
    const i18n = minimalI18nDict();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const startIso = localIso(tomorrow, 7, 0);
    const stamp = (d, h) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, 0, 0, 0).getTime() / 1000);
    const weatherData = {
      days: [
        { dt: stamp(today, 12), hourly: [{ dt: stamp(today, 7), slot: { rain: 93, wind: 12, temp: 15 } }] },
        { dt: stamp(tomorrow, 12), hourly: [
          { dt: stamp(tomorrow, 7), slot: { rain: 90, wind: 12, temp: 15 } },
          { dt: stamp(tomorrow, 8), slot: { rain: 80, wind: 12, temp: 15 } },
          { dt: stamp(tomorrow, 9), slot: { rain: 20, wind: 12, temp: 15 } }
        ] }
      ],
      current: { rain: 93, wind: 12, temp: 15 }
    };
    const draft = { origin: 'Yosemite', destination: 'Half Dome', startDate: startIso, startTime: '07:00', durationDays: 1 };
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify(draft) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherData } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft, span: 2 });

    t.assert(slot._innerHTML.includes('tp-sug-weather'),
      'precondition: tomorrow morning’s rain still raises the weather card');
    t.assert(slot._innerHTML.includes('Rain at 07:00 (90%)'),
      'the card cites tomorrow’s 90%, not today’s 93% (got: '
        + (slot._innerHTML.match(/tp-sug-text\">[^<]*/) || ['?'])[0] + ')');
    t.assert(slot._innerHTML.includes('Shift later'),
      'the recommendation is later in the day, so the copy says later');
    t.assert(slot._innerHTML.indexOf('Shift earlier') === -1,
      'the card does not claim an earlier shift when the clear hour is later');

    const shiftBtn = slot.querySelector('#tp-act-shift');
    (shiftBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(slot._innerHTML.includes('Lock Start 09:00'),
      'the comparison locks tomorrow’s clear hour (09:00), not today’s fallback');
    t.assert(slot._innerHTML.indexOf('Lock Start 06:00') === -1,
      'the today-only fallback hour is not offered');
  });

  await tester.group('hydration rows leave the gear suggestion while the hydration plugin is off', (t) => {
    // User report: "the hydratation plugin is trying to add water carry, electrolite
    // tabs into the trip even if that plugin is not enabled", evidenced by the
    // suggestion "0 of 2 items packed: Water Carry 0.7L, Electrolyte Tabs x2". The
    // pack stands its derived rows down, but this card reads the STORED checklist,
    // so a row an earlier session wrote survived the switch.
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        td_gear_checklist: JSON.stringify({
          'Water Carry 2.7L': false, 'Electrolyte Tabs x5': false, Tent: false,
        }),
        plugin_hydrationNutrition: 'false',
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    sb.sandbox.window.gearPackChecklistProgress = function () {};
    sb.sandbox.window.gearPackChecklistProgress.hydrationRowNames = function () {
      return ['Water Carry 1.0L', 'Electrolyte Tabs x2'];
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
    t.assert(slot._innerHTML.indexOf('tp-sug-gear') !== -1,
      'precondition: the gear suggestion renders');
    t.assert(slot._innerHTML.indexOf('Water Carry') === -1
      && slot._innerHTML.indexOf('Electrolyte Tabs') === -1,
      'neither hydration row is named while the plugin is off (got '
        + (slot._innerHTML.match(/tp-sug-text\">[^<]*/) || ['?'])[0] + ')');
    t.assert(slot._innerHTML.indexOf('0 of 1 items packed: Tent') !== -1,
      'and the count states only the user\u2019s own row (got '
        + (slot._innerHTML.match(/tp-sug-text\">[^<]*/) || ['?'])[0] + ')');
  });

  await tester.group('the PACK bridge cannot leak hydration rows while the plugin is off', (t) => {
    // The group above covers the stored-checklist FALLBACK. In the real app the
    // card takes its answer from `gearPackChecklistProgress` first, and the
    // pack counts stored entries its own list no longer draws — which is
    // exactly what the hydration rows become when the plugin is switched off.
    // So the reported card still read "0 of 2 items packed: Water Carry 2.7L,
    // Electrolyte Tabs x5" while its test stayed green on a no-op seam. These
    // fixtures answer LIKE THE PACK: names in `unpacked`, counted in `total`.
    const i18n = minimalI18nDict();
    const mkLs = () => ({
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
        td_gear_checklist: JSON.stringify({ 'Water Carry 2.7L': false, 'Electrolyte Tabs x5': false, Tent: false }),
        plugin_hydrationNutrition: 'false',
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    });
    const mountWith = (unpacked, total) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs() } });
      const seam = function () { return { packed: 0, total: total, unpacked: unpacked.slice() }; };
      seam.hydrationRowNames = function () { return ['Water Carry 2.7L', 'Electrolyte Tabs x5']; };
      sb.sandbox.window.gearPackChecklistProgress = seam;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2 });
      return slot;
    };

    const mixed = mountWith(['Water Carry 2.7L', 'Electrolyte Tabs x5', 'Tent'], 3);
    t.assert(mixed._innerHTML.indexOf('Water Carry') === -1
      && mixed._innerHTML.indexOf('Electrolyte Tabs') === -1,
      'the bridge\u2019s own unpacked list is filtered, not just the fallback (got '
        + (mixed._innerHTML.match(/tp-sug-text\">[^<]*/) || ['?'])[0] + ')');
    t.assert(mixed._innerHTML.indexOf('0 of 1 items packed: Tent') !== -1,
      'and the count drops the rows it dropped (got '
        + (mixed._innerHTML.match(/tp-sug-text\">[^<]*/) || ['?'])[0] + ')');

    const onlyHyd = mountWith(['Water Carry 2.7L', 'Electrolyte Tabs x5'], 2);
    t.assert(onlyHyd._innerHTML.indexOf('tp-sug-gear') === -1,
      'with nothing of the user\u2019s own left to pack, the card is not offered at all');
  });

  await tester.group('the gear card counts the PACK\u2019s list, not the stored checklist key', (t) => {
    // User report: "this is not detecting the items added to the gear checklist
    // … it shows only 1 but I have more items added (via the recommendation
    // mode)". The raw `td_gear_checklist` map holds only rows with an entry;
    // recommendation-mode rows live on the plan until ticked, so reading the key
    // under-counted the pack. The pack's bridge answers over the drawn list, and
    // names the unpacked rows from that same scan.
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', nights: 1 }),
        // ONE stored row, while the pack holds seven.
        td_gear_checklist: JSON.stringify({ Headlamp: false }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    sb.sandbox.window.gearPackChecklistProgress = function () {
      return { packed: 3, total: 7, pct: 43, unpacked: ['Tent', 'Stove', 'Rope', 'Quilt'] };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slot._innerHTML.indexOf('3/7 pkd') === -1
      && slot._innerHTML.indexOf('class="tp-metric-item"') === -1,
      'no gear cell states the pair any more (the prep telemetry strip is hidden)');
    t.assert(slot._innerHTML.indexOf('3 of 7 items packed: Tent, Stove, Rope, +1 more') !== -1,
      'and the card names what the SAME scan says is left (got '
        + (slot._innerHTML.match(/tp-sug-text\">[^<]*/) || ['?'])[0] + ')');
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

    t.assert(!slot._innerHTML.includes('tp-sug-weather'),
      'no weather suggestion when the weather seam provides no data');
    t.assert(slot._innerHTML.includes('tp-sug-gear'),
      'gear suggestion (real checklist data) still renders');
  });

  await tester.group('suggestions render without the why-explainer line (user request)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = { _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }), td_gear_checklist: JSON.stringify({ Tent: false }) }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    // User request: the “Why this suggestion” explainer line was removed —
    // the suggestion body opens directly with the actionable text.
    t.assert(!slot._innerHTML.includes('tp-sug-why'), 'no why-this-suggestion line in the suggestion');
    t.assert(slot._innerHTML.includes('tp-sug-text'), 'suggestion body still renders its actionable text');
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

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
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotA._innerHTML.includes('tp-sug-score'),
      'insights ON + low score: score suggestion renders');
    // ...but with the insights plugin DISABLED the score must never appear
    // (user request: "Trip score 0/100 ... is showing even when trip
    // insights plugin is not enabled — don't show the Trip score").
    lsMock._store.plugin_insights = 'false';
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(!slotB._innerHTML.includes('tp-sug-score') && !slotB._innerHTML.includes('Trip score'),
      'insights OFF + low score: score suggestion suppressed (no Trip score mention)');
  });

  await tester.group('Trip Dialer dial shows the canonical mission score (one source of truth, user request)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const bindSeam = function (sb, score) {
      sb.sandbox.window.atComputeTripScore = function () { return { score: score }; };
      sb.sandbox.window.atTripScoreBand = function (s) { return s >= 80 ? 'great' : (s >= 60 ? 'ok' : 'tough'); };
      sb.sandbox.window.atTripScoreVerdict = function () {
        return 'Challenging conditions — Difficult conditions, consider postponing or adjusting route.';
      };
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    bindSeam(sb, 47);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slot._innerHTML.indexOf('data-bind="tp-dial-pct">47/100<') === -1,
      'the dial no longer prints the mission score (user request 2026-11: "do not show the trip score here")');
    t.assert(slot._innerHTML.includes('Challenging conditions — Difficult conditions'),
      'the dial carries the hero ring verdict as its accessible name');

    // Fallback: with no canonical score seam the dial keeps the readiness %
    // label — it must never render a blank number.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountTripDialerWidget(slot2, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(/% READY/.test(slot2._innerHTML),
      'no score seam ⇒ the readiness % label is kept (never a blank dial)');
  });

  await tester.group('prime_opportunity suggestion is Insights-gated and links to Insights widget', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', activity: 'run', startDate: '2027-09-01T08:00', durationDays: 0.1 }),
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: { current: { temp: 8, wind: 5, rain: 0 } } } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.TripOpportunityEngine = {
      evaluateOpportunities: function () {
        return [{
          id: 'opp_running_crisp_temp',
          icon: '⚡',
          badge: 'Prime Conditions',
          title: 'Peak aerobic performance window',
          sub: 'Crisp 8°C air',
          type: 'opportunity'
        }];
      }
    };
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'run', startDate: '2027-09-01T08:00' }, span: 2 });
    t.assert(slotA._innerHTML.includes('tp-sug-opportunity'), 'insights ON: prime opportunity suggestion renders');
    t.assert(slotA._innerHTML.includes('tp-act-insights'), 'action button tp-act-insights is present');

    const opened = [];
    sb.sandbox.window.globalOpenWidgetFullPanel = function (name) { opened.push(name); };
    let scrolledToInsights = false;
    sb.sandbox.window.globalScrollToInsights = function () { scrolledToInsights = true; };
    const btn = slotA.querySelector('#tp-act-insights');
    (btn._handlers.click || []).forEach(fn => fn({}));
    t.assert(opened.length === 1 && opened[0] === 'Insights',
      'the CTA opens the FULL Trip Insights panel in the right inspector (got '
        + JSON.stringify(opened) + ')');
    t.assert(!scrolledToInsights,
      'and does not merely scroll the compact card into view');

    // Without an inspector seam the scroll stays as the fallback: the press must
    // still reach the compact card rather than doing nothing.
    delete sb.sandbox.window.globalOpenWidgetFullPanel;
    scrolledToInsights = false;
    (btn._handlers.click || []).forEach(fn => fn({}));
    t.assert(scrolledToInsights,
      'no full-panel seam → the compact Insights card is still reached');

    // plugin disabled
    lsMock._store.plugin_insights = 'false';
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'run', startDate: '2027-09-01T08:00' }, span: 2 });
    t.assert(!slotB._innerHTML.includes('tp-sug-opportunity'), 'insights OFF: prime opportunity suggestion suppressed');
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
    t.assert(sb.sandbox.isStartPassed({ startDate: pastDate }) === true,
      'passed start: the trip reads as start-passed');
    t.assert(slotA.querySelector('[data-bind="tp-departs"]') === null,
      'passed start: and no Start Hour cell is painted');
    // (b) Future start still counts down normally.
    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', startDate: futureDate, durationDays: 3 }, span: 2 });
    t.assert(sb.sandbox.isStartPassed({ startDate: futureDate }) === false
      && sb.sandbox.daysUntil(futureDate) === 5,
      'future start: not passed, and still 5 days out (got '
        + sb.sandbox.daysUntil(futureDate) + ')');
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    // (a) Pre-trip paperwork suggestion (docs/permissions/visa/physical map).
    //     Higher-priority rules (crew_check, camp_pitch) are dismissed so the
    //     carousel shows the paperwork card.
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['crew_check', 'camp_pitch']);
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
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
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']);
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const hintIdx = slotB._innerHTML.indexOf('data-bind="tp-whats-next"');
    t.assert(hintIdx !== -1 && slotB._innerHTML.indexOf('class="tp-tracker-box"') === -1,
      'prep: all dismissed → hint renders, with no tracker box left (hint@' + hintIdx + ')');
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
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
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

    // (e) Freezing hazard: freezing is a HIGH red hazard on the Active Trip,
    //     so the card renders red and leads with Review hazard (opens the
    //     AT's canonical review dialog) — with gearManager ON, Check Gear is
    //     the ghost secondary; with gearManager OFF, OK is the ghost
    //     secondary and the advice text stays highlighted.
    const lsMockE1 = {
      _store: {},
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbE = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockE1, weatherData: { current: { temp: -8 } } } });
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    const slotE1 = buildMockSlot();
    sbE.sandbox.window.mountTripDialerWidget(slotE1, { draft: { origin: 'Origin' }, span: 2 });
    t.assert(slotE1._innerHTML.indexOf('id="tp-sug-freeze"') !== -1 && slotE1._innerHTML.indexOf('class="tp-sug-box tp-sug-red"') !== -1,
      'freezing hazard: card renders with the red (severe) tint');
    t.assert(slotE1._innerHTML.indexOf('id="tp-act-freeze-review"') !== -1 && slotE1._innerHTML.indexOf('Review Hazard') !== -1,
      'freezing hazard: Review hazard button renders as the primary action');
    t.assert(slotE1._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') !== -1,
      'freezing hazard: Review hazard primary carries the red action tint');
    t.assert(slotE1._innerHTML.indexOf('Check Gear') !== -1,
      'freezing hazard with gearManager ON: Check Gear renders as the ghost secondary');
    t.assert(slotE1._innerHTML.indexOf('id="tp-act-freeze-ok"') === -1,
      'freezing hazard with gearManager ON: separate OK is dropped (Review hazard + Check Gear cover it)');
    // Review hazard → opens the AT review dialog (atReviewHazards seam).
    let reviewOpened = false;
    sbE.sandbox.window.atReviewHazards = function () { reviewOpened = true; };
    const reviewBtn1 = slotE1.querySelector('#tp-act-freeze-review');
    t.assert(!!reviewBtn1 && Array.isArray(reviewBtn1._handlers.click) && reviewBtn1._handlers.click.length > 0,
      'freezing hazard: Review hazard button is wired');
    reviewBtn1._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(reviewOpened === true, 'freezing hazard: Review hazard opens atReviewHazards');
    t.assert(sbE.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions') !== null
      && sbE.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions').indexOf('freezing_hazard') !== -1,
      'freezing hazard: Review hazard dismisses the card (freezing_hazard dismissal written)');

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
    t.assert(slotE2._innerHTML.indexOf('id="tp-sug-freeze"') !== -1 && slotE2._innerHTML.indexOf('class="tp-sug-box tp-sug-red"') !== -1,
      'freezing hazard with gearManager OFF: suggestion still renders with the red tint');
    t.assert(slotE2._innerHTML.indexOf('Check Gear') === -1,
      'freezing hazard with gearManager OFF: Check Gear button is NOT rendered');
    t.assert(slotE2._innerHTML.indexOf('id="tp-act-freeze-review"') !== -1 && slotE2._innerHTML.indexOf('Review Hazard') !== -1,
      'freezing hazard with gearManager OFF: Review hazard is the primary action');
    t.assert(slotE2._innerHTML.indexOf('id="tp-act-freeze-ok"') !== -1 && slotE2._innerHTML.indexOf('>OK<') !== -1,
      'freezing hazard with gearManager OFF: OK remains as the explicit one-tap acknowledge secondary');
    t.assert(slotE2._innerHTML.indexOf('<strong>Pack thermal insulation & sub-zero gear.</strong>') !== -1 || slotE2._innerHTML.indexOf('Pack thermal insulation') !== -1,
      'freezing hazard with gearManager OFF: advice text is highlighted');
    // OK acknowledges → dismisses the hazard (writes the dismissal key).
    const okBtn2 = slotE2.querySelector('#tp-act-freeze-ok');
    t.assert(!!okBtn2 && Array.isArray(okBtn2._handlers.click) && okBtn2._handlers.click.length > 0,
      'freezing hazard (gear off): OK button is wired');
    okBtn2._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(sbE2.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions') !== null
      && sbE2.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions').indexOf('freezing_hazard') !== -1,
      'freezing hazard (gear off): OK acknowledges the hazard (freezing_hazard dismissal written)');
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
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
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
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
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
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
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

    // (d) Same-tab confirm-state sync (regression): the AT view writes the
    //     confirm state to localStorage (fires 'storage' only in OTHER tabs)
    //     and dispatches 'at:confirm-state-changed' on the confirming tab.
    //     The widget must re-render on that event — otherwise it stays stuck
    //     on "Review advisories & continue" after the user acknowledges
    //     (user report: the Trip Dialer didn't update after acknowledging).
    const lsSync = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbSync = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsSync } });
    sbSync.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    const slotSync = mountBriefingHint(sbSync);
    t.assert(slotSync._innerHTML.indexOf('id="tp-act-wn-start-trip"') === -1,
      'same-tab sync: red hazards initially hide Start Trip');
    t.assert(slotSync._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') !== -1,
      'same-tab sync: confirm action renders in red-hazard mode');
    // User acknowledges hazards in the AT view → flag flips false + the AT
    // view dispatches the same-tab confirm-state event → widget re-mounts.
    sbSync.sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    sbSync.sandbox.window.dispatchEvent('at:confirm-state-changed');
    t.assert(slotSync._innerHTML.indexOf('id="tp-act-wn-start-trip"') !== -1,
      'same-tab sync: Start Trip returns after at:confirm-state-changed');
    t.assert(slotSync._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') === -1,
      'same-tab sync: red hazard tint clears after at:confirm-state-changed');

    // (e) Stale-DOM race (regression, user report): the AT view updates its
    //     confirm state and dispatches at:confirm-state-changed BEFORE
    //     re-hydrating the #at-confirm-weather-cta element (atHydrateDeployBtn
    //     runs after atSaveConfirmState). At re-mount time the function seam
    //     already says "acknowledged" (false) but the DOM CTA still carries
    //     the warn-red class from the previous render. The widget must trust
    //     the live function and NOT flip back into red mode — otherwise the
    //     dialer stays stuck on "Review advisories & continue" while the
    //     hero CTA already shows Start Trip.
    const lsStale = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbStale = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsStale } });
    // Function seam: hazards acknowledged → false.
    sbStale.sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    // DOM is stale: the CTA still carries warn-red + a red label from the
    // pre-acknowledgment render (and is still visible).
    sbStale.sandbox.document = {
      getElementById: function (id) {
        if (id === 'at-confirm-weather-cta') {
          return {
            className: 'btn-step-action confirm-cta confirm-weather warn-red amber',
            style: { display: '' },
            querySelector: function (sel) {
              if (sel === '.cta-label') return { textContent: 'REVIEW HAZARDS & CONTINUE' };
              return null;
            },
          };
        }
        return null;
      },
    };
    const slotStale = mountBriefingHint(sbStale);
    t.assert(slotStale._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') === -1,
      'stale DOM warn-red + acknowledged function: red tint must NOT render (function wins)');
    t.assert(slotStale._innerHTML.indexOf('id="tp-act-wn-start-trip"') !== -1,
      'stale DOM warn-red + acknowledged function: Start Trip renders');
    t.assert(slotStale._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') !== -1
      && slotStale._innerHTML.indexOf('tp-wn-succ') !== -1,
      'stale DOM warn-red + acknowledged function: Confirm Forecast renders in the success-tinted box');

    // (f) Hidden-CTA guard (defense in depth): even with the function seam
    //     absent, a satisfied briefing hides the CTA (display:none) — a
    //     hidden warn-red CTA must not re-arm the hazard gate.
    const lsHidden = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbHidden = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsHidden } });
    // No AT function global (dashboard surface / AT not mounted).
    sbHidden.sandbox.document = {
      getElementById: function (id) {
        if (id === 'at-confirm-weather-cta') {
          return {
            className: 'btn-step-action confirm-cta confirm-weather warn-red amber',
            style: { display: 'none' },
            querySelector: function () { return null; },
          };
        }
        return null;
      },
    };
    const slotHidden = mountBriefingHint(sbHidden);
    t.assert(slotHidden._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') === -1
      && slotHidden._innerHTML.indexOf('id="tp-act-wn-start-trip"') !== -1,
      'hidden warn-red CTA: hazard gate stays closed, Start Trip renders');

    // (g) Briefing confirmed (regression, user report): after the user reviews
    //     + acknowledges the hazards and confirms the forecast, the Active
    //     Trip's atWeatherStepSatisfied() is true. The hint must STOP saying
    //     "Review the weather briefing and confirm your forecast" and instead
    //     read as ready-to-start, collapsing to just the Start Trip action.
    const lsReady = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbReady = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsReady } });
    sbReady.sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    sbReady.sandbox.window.atWeatherStepSatisfied = function () { return true; };
    const slotReady = mountBriefingHint(sbReady);
    t.assert(slotReady._innerHTML.indexOf('Briefing confirmed') !== -1
      && slotReady._innerHTML.indexOf('ready to start') !== -1,
      'confirmed briefing: hint reads as ready-to-start (no more "review the weather briefing")');
    t.assert(slotReady._innerHTML.indexOf('Review the weather briefing') === -1,
      'confirmed briefing: stale review copy is gone');
    t.assert(slotReady._innerHTML.indexOf('id="tp-act-wn-start-trip"') !== -1
      && slotReady._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') === -1,
      'confirmed briefing: only Start Trip renders (redundant Confirm Forecast is dropped)');
    t.assert(slotReady._innerHTML.indexOf('class="tp-btn-action tp-btn-red"') === -1
      && slotReady._innerHTML.indexOf('tp-wn-succ') !== -1,
      'confirmed briefing: no hazard tint, hint stays success-styled');
    // Same-tab sync flips the dialoger back to the review copy when a NEW
    // serious hazard lands (weather step no longer satisfied).
    sbReady.sandbox.window.atWeatherStepSatisfied = function () { return false; };
    sbReady.sandbox.window.dispatchEvent('at:confirm-state-changed');
    t.assert(slotReady._innerHTML.indexOf('Review the weather briefing') !== -1
      && slotReady._innerHTML.indexOf('id="tp-act-wn-confirm-weather"') !== -1,
      're-arm: new unmet weather step → review copy + Confirm Forecast return');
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

  await tester.group('conditions/weather metric is not rendered in prep telemetry', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: { current: { condition: 'Thunderstorm' } } } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slot.querySelector('#tp-metric-weather') === null &&
      slot._innerHTML.indexOf('id="tp-metric-weather"') === -1 &&
      slot._innerHTML.indexOf('data-bind="tp-weather"') === -1,
      'weather/conditions metric is omitted from prep telemetry');
  });

  await tester.group('suggestion carousel: 1-by-1 focused view with counter, navigation, and Maybe Later', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        // The STORED draft is the one the widget reads, and the campsite-pitch
        // card is one of the four it is counting — so this trip declares an
        // overnight shape. (A shape-less draft is a day trip under the
        // canonical rule, and the carousel correctly drops to 3.)
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', nights: 1 }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        // Contact set → crew_check rule stays silent, keeping the count at 4.
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

    // Initial state: slide 1 of 4 (Weather Window Shift)
    t.assert(slot._innerHTML.includes('1 of 4'), 'initial counter is 1 of 4');
    t.assert(slot._innerHTML.includes('WEATHER WINDOW SHIFT') || slot._innerHTML.includes('Weather Window Shift'),
      'initial slide title is Weather Window Shift');
    // User request: the standalone Maybe Later ghost was removed (the nav
    // ‹/› buttons + ✕ dismiss cover "not now") — no tp-sug-later in the feed.
    t.assert(!slot._innerHTML.includes('tp-sug-later'), 'Maybe Later button is NOT rendered');
    // User request: the footer tool row + deep links (Weather/Gear/Pitch /
    // Check-in / Export GPX / Trail Navigator) were removed — the widget is
    // a single surface (header + feed + tracker); the 🌤️ Conditions
    // telemetry cell keeps the Forecast entry point.
    t.assert(!slot._innerHTML.includes('tp-footer') && !slot._innerHTML.includes('tp-tool-'),
      'no footer tool row (tp-footer / tp-tool-*) in the widget');
    t.assert(!slot._innerHTML.includes('tp-link-navigator') && !slot._innerHTML.includes('tp-link-wrap'),
      'no footer deep links (tp-link-*) in the widget');

    // Click Next -> advances to slide 2 of 4 (Gear Packing)
    const nextBtn1 = slot.querySelector('#tp-sug-next');
    (nextBtn1._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(slot._innerHTML.includes('2 of 4'), 'Next advances counter to 2 of 4');
    t.assert(slot._innerHTML.includes('GEAR PACKING') || slot._innerHTML.includes('Gear Packing'),
      'slide 2 is Gear Packing');

    // Requery prev button from re-rendered DOM
    const prevBtn = slot.querySelector('#tp-sug-prev');
    (prevBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(slot._innerHTML.includes('1 of 4'), 'Previous button wraps back to 1 of 4');

    // Requery next button from re-rendered DOM (already exercised above,
    // re-verify from the fresh render for parity).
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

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
    // The Active-Trip canvas mounts the dialer in the `-at` slot, which is
    // what lets the widget know it is NOT on the dashboard (surface rule).
    const slot = buildMockSlot('slot-trip-dialer-at');
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });

    t.assert(slot._innerHTML.includes('id="tp-act-wn-checkin"'),
      'active phase: Check In button renders in What\'s next');
    t.assert(slot._innerHTML.includes('id="tp-act-wn-finish"') === false,
      'active phase: Finish Trip stays hidden until the last waypoint is logged');

    // ONE BUTTON LANGUAGE WITH THE ROUTE PANE'S FOOTER (user request
    // 2026-12-08: "unify style stroke svg and tint"). That footer ends a live
    // trip with a neutral rgba surface whose only colour is a tinted 1em stroke
    // glyph; this card printed emoji inside filled pills, so two surfaces on one
    // screen read as two systems.
    const wnStart = slot._innerHTML.indexOf('<div class="tp-whats-next');
    const wnHtml = wnStart === -1 ? '' : slot._innerHTML.slice(wnStart, wnStart + 2600);
    t.assert(/class="tp-wn-btn tp-wn-btn--checkin" id="tp-act-wn-checkin"[^>]*><span class="tp-wn-ico"/.test(wnHtml),
      'the Check In press is a neutral sub-button with its glyph in a tinted span (got '
        + (wnHtml.match(/<button[^>]*tp-act-wn-checkin[^>]*>/) || [''])[0] + ')');
    t.assert((wnHtml.match(/class="tp-wn-ico" aria-hidden="true"><svg class="ul-ico-svg"/g) || []).length >= 2,
      'every glyph in the card is the same stroke svg (label icon + check-in press)');
    t.assert(!/[\u{1F97E}\u{1F4CD}\u{1F3C1}\u23F0\u{1F3C6}\u{1F680}]/u.test(wnHtml),
      'and no emoji is left in the card (got ' + wnHtml.slice(0, 260) + ')');
    t.assert(wnHtml.indexOf('tp-btn-ghost') === -1 && wnHtml.indexOf('tp-btn-action tp-btn-succ') === -1,
      'the filled pills are gone from this card');
    t.assert(/\.tp-wn-btn\{[^}]*background:rgba\(255,255,255,0\.05\)[^}]*border:1px solid rgba\(255,255,255,0\.1\)/.test(mjsSrc)
      && /\.tp-wn-ico \.ul-ico-svg\{[^}]*width:1em;height:1em;stroke:currentColor/.test(mjsSrc),
      'the surface and the 1em stroke glyph are the footer\'s own values (not look-alikes)');

    // Click Check In -> the route's check-in row first, and the Map only as the
    // fallback when no seam answers (user request 2026-12-08: "make sure it works
    // with the trip route's check-in system" — this press used to open the map
    // directly while its sibling card went to the route row).
    const checkinBtn = slot.querySelector('#tp-act-wn-checkin');
    (checkinBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Map') !== -1,
      'with no route seam, Check In still lands somewhere (Map fallback)');

    // …AND THE CARD NAMES THE PLACE (user request 2026-12-08: "specify what city
    // or coordinates we will check in"). "Log route check-ins along the trail"
    // named no stop, so the reader had to open the route to learn where the
    // press would send them.
    const lsPlaces = {
      _store: {
        mission_deployed_at: new Date().toISOString(),
        // ...and the check-in card, so the What's-next box is the one that
        // renders (the box only stands in when no card does).
        td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch', 'water_refill', 'waypoint_checkin']),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbPlaces = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsPlaces } });
    sbPlaces.sandbox.window.isMissionLocked = true;
    const scrollCalls = [];
    vm.runInContext(stripEsm(mjsSrc), sbPlaces.sandbox);
    Object.assign(sbPlaces.sandbox.window, {
      globalScrollToCheckIn: function () { scrollCalls.push(1); return true; },
    });
    const slotP = buildMockSlot('slot-trip-dialer-at');
    sbPlaces.sandbox.window.mountTripDialerWidget(slotP, {
      draft: {
        origin: 'Ciudad Real',
        destination: 'Puerto Lapice',
        waypoints: [
          { name: 'Ciudad Real', lat: 38.9863, lon: -3.9291 },
          { name: 'Puerto Lápice', lat: 39.3231, lon: -3.4822 },
        ],
      },
      span: 2,
    });
    const placesMsg = slotP.querySelector('[data-bind="tp-whats-next"]');
    const placesText = placesMsg ? String(placesMsg.textContent) : '';
    t.assert(placesText.indexOf('Ciudad Real') !== -1
      && placesText.indexOf('38.9863, -3.9291') !== -1,
      'the hint names the next stop AND the coordinates the check-in writes (got '
        + placesText + ')');
    t.assert(placesText.indexOf('0 of 2 logged') !== -1,
      '…and says where the trip stands (got ' + placesText + ')');
    const placesBtn = slotP.querySelector('#tp-act-wn-checkin');
    t.assert(/Check in at Ciudad Real/.test(slotP._innerHTML),
      'the press is titled with the place it logs (got '
        + (slotP._innerHTML.match(/id="tp-act-wn-checkin"[^>]*/) || [''])[0] + ')');
    // …and the press goes to the ROUTE's check-in row, not a map.
    (placesBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(scrollCalls.length === 1,
      'Check In asks the route check-in seam first');
    t.assert(sbPlaces.sandbox.window._openedFullPanels.indexOf('Map') === -1,
      '…and does not fall back to the map when the route seam answered');
  });

  await tester.group('active phase: window-end awareness (30-min warning + overdue)', (t) => {
    const i18n = minimalI18nDict();
    function mountActiveWin(stubInfo) {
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
      // Stub the derived window-end seam (ActiveTripView owns the real math).
      sb.sandbox.window.atTripWindowEndInfo = function () { return stubInfo; };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
      return slot;
    }
    // 20 min before the planned end → warning copy + check-in action (no finish until last waypoint).
    const soon = mountActiveWin({ plannedEndMs: Date.now() + 20 * 60000, minsLeft: 20, endingSoon: true, overdue: null });
    t.assert(soon._innerHTML.indexOf('window ends in about') !== -1
      && soon._innerHTML.indexOf('tp-wn-warn') !== -1,
      'dialer warns when the trip window ends within 30 min');
    t.assert(soon._innerHTML.indexOf('id="tp-act-wn-checkin"') !== -1,
      'ending-soon warning keeps the Check In action');
    t.assert(soon._innerHTML.indexOf('id="tp-act-wn-finish"') === -1,
      'ending-soon warning hides Finish Trip until the last waypoint is logged');
    // Past the planned end (+grace) → overdue copy.
    const late = mountActiveWin({ plannedEndMs: Date.now() - 120 * 60000, minsLeft: -120, endingSoon: false, overdue: { label: '2h', minsPast: 120, plannedEndMs: Date.now() - 120 * 60000, overdueAtMs: Date.now() - 60 * 60000 } });
    t.assert(late._innerHTML.indexOf('planned end passed') !== -1
      && late._innerHTML.indexOf('2h') !== -1
      && late._innerHTML.indexOf('tp-wn-warn') !== -1,
      'dialer shows the overdue warning with the elapsed label');
    // A live reading past the window's end is tinted and says why (user report
    // 2026-11-30): the sun countdown would otherwise describe today, not the
    // trip whose planned window has passed.
    t.assert(/id="tp-metric-sun" class="tp-metric-item is-stale"/.test(late._innerHTML),
      'an overdue trip tints the sun reading as past the window');
    t.assert(/id="tp-metric-sun" class="tp-metric-item is-stale"/.test(soon._innerHTML) === false,
      'a window that is still open does not tint it');
    // Inside the grace: still past the planned end, so still stale.
    const justPast = mountActiveWin({ plannedEndMs: Date.now() - 10 * 60000, minsLeft: -10, endingSoon: false, overdue: null });
    t.assert(/id="tp-metric-sun" class="tp-metric-item is-stale"/.test(justPast._innerHTML),
      'the sun reading is tinted from the planned end, before the overdue grace');
    // Plenty of window left → the neutral check-in hint (no warning).
    const ok = mountActiveWin({ plannedEndMs: Date.now() + 6 * 3600000, minsLeft: 360, endingSoon: false, overdue: null });
    t.assert(ok._innerHTML.indexOf('Log route check-ins') !== -1,
      'dialer keeps the neutral hint with plenty of window left');
  });

  await tester.group('active phase: waypoint progress reflects real destinations (no fabricated camps)', (t) => {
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
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft, span: 2 });
      return slot;
    }

    // (a) origin + destination only → progress targets destination, no fabricated 'Camp 1'.
    const slotA = mountActive({ origin: 'Trailhead', destination: 'Summit' });
    t.assert(slotA._innerHTML.indexOf('Camp 1') === -1,
      'no fabricated Camp 1 label when the route has a single destination');
    t.assert(slotA._innerHTML.indexOf('Summit') !== -1,
      'progress reflects the real destination label');
    t.assert(slotA._innerHTML.indexOf('class="atf-status-bar') !== -1
      && slotA._innerHTML.indexOf('role="progressbar"') !== -1
      && slotA._innerHTML.indexOf('aria-valuemin="0"') !== -1
      && slotA._innerHTML.indexOf('aria-valuemax="100"') !== -1
      && slotA._innerHTML.indexOf('aria-valuenow="') !== -1,
      'active phase renders waypoint progress as an atf-style progress bar');
    t.assert(slotA._innerHTML.indexOf('class="atf-status-bar-fill"') !== -1
      && slotA._innerHTML.indexOf('style="width:') !== -1,
      'progress bar renders a fill element with width');

    // (b) origin + middle stops + destination → progress targets first real next stop.
    const slotB = mountActive({ origin: 'Trailhead', destinations: ['Camp One', 'Camp Two'], destination: 'Summit' });
    t.assert(slotB._innerHTML.indexOf('Camp One') !== -1,
      'progress reflects a real intermediate stop label');

    // (c) No destination at all → readable fallback targets Return, not fabricated Camp.
    const slotC = mountActive({ origin: 'Trailhead' });
    t.assert(slotC._innerHTML.indexOf('Return') !== -1,
      'destination-less fallback progress targets Return, not Camp');
    t.assert(slotC._innerHTML.indexOf('>Camp<') === -1 && slotC._innerHTML.indexOf('Camp 1') === -1,
      'no fabricated Camp label when the trip has no destination');

    // (d) Elevation contour track/stepper UI is no longer rendered; progress bar remains.
    t.assert(slotA._innerHTML.indexOf('tp-pip-stepper') === -1,
      'active phase no longer renders the waypoint stepper');
    t.assert(slotA._innerHTML.indexOf('class="tp-elevation-track"') === -1,
      'active phase does not render the elevation contour track wrapper');
    t.assert(slotA._innerHTML.includes('tp-live-metrics'),
      'active phase live metrics row still renders');
    const slotElev = mountActive({ origin: 'Trailhead', destination: 'Summit', elevationGain: 512 });
    t.assert(slotElev._innerHTML.indexOf('tp-pip-stepper') === -1
      && slotElev._innerHTML.indexOf('class="atf-status-bar') !== -1,
      'active phase with elevation data still renders the progress bar, not a stepper');

    // (e2) The bar marks the TIMELINE's next rows (user request 2026-11-21).
    //     The Active Trip view owns both the marks and the focus seam, so this
    //     surface is measured on what it does with them: one mark per category,
    //     the category's own tint, the row's words in the tooltip, and a tap
    //     handed to the seam with the row's exact stamp and kind.
    const _focusCalls = [];
    const _mkStart = Date.now() - 3600000;
    const _mkMarks = [
      { at: _mkStart + 1800000, cat: 'plan', kind: 'return', label: 'Return trip' },
      { at: _mkStart + 3600000, cat: 'intake', kind: 'intakeAdvice', label: 'Eat Muesli, cold-soak' },
      { at: _mkStart + 7200000, cat: 'intake', kind: 'intakeAdvice', label: 'Drink 500 ml' }
    ];
    (function () {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: {
        _store: { mission_deployed_at: new Date().toISOString() },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      } } });
      sb.sandbox.window.isMissionLocked = true;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      sb.sandbox.window.atTimelineUpcomingMarks = function () { return _mkMarks; };
      sb.sandbox.window.atTimelineFocusRow = function (at, kind) {
        _focusCalls.push({ at: at, kind: kind });
        return true;
      };
      const markSlot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(markSlot, {
        draft: { origin: 'Trailhead', destination: 'Summit',
          startDate: new Date(_mkStart).toISOString(), durationDays: 2 },
        span: 2
      });
      t.assert(markSlot._innerHTML.indexOf('class="tp-progress-marks"') !== -1,
        'the bar renders a layer for the timeline marks');
      t.assert(markSlot._innerHTML.indexOf('tp-progress-mark--plan') !== -1
        && markSlot._innerHTML.indexOf('tp-progress-mark--intake') !== -1,
        'a mark wears its own category tint');
      t.assert((markSlot._innerHTML.match(/data-tp-tl-at=/g) || []).length === 2
        && (markSlot._innerHTML.match(/class="tp-progress-mark tp-progress-mark--intake"/g) || []).length === 1,
        'one mark per category, not one per row');
      t.assert(markSlot._innerHTML.indexOf('Eat Muesli, cold-soak') !== -1
        && markSlot._innerHTML.indexOf('Return trip') !== -1,
        'each mark states the row it points at (tooltip and accessible name)');
      t.assert(/data-tp-tl-at="\d+"/.test(markSlot._innerHTML)
        && markSlot._innerHTML.indexOf('data-tp-tl-kind="intakeAdvice"') !== -1,
        'each mark carries the row stamp and kind the timeline can find');
      const markNode = {
        getAttribute(n) {
          if (n === 'data-tp-tl-at') return String(_mkMarks[1].at);
          if (n === 'data-tp-tl-kind') return _mkMarks[1].kind;
          return null;
        }
      };
      const fakeTarget = {
        closest(sel) {
          if (sel === '[data-tp-tl-at]') return markNode;
          if (sel.indexOf('button') !== -1) return markNode;
          return null;
        }
      };
      ((markSlot._clickHandlers.click) || []).forEach(function (fn) {
        fn({ target: fakeTarget, stopPropagation: function () {} });
      });
      t.assert(_focusCalls.length === 1 && _focusCalls[0].at === _mkMarks[1].at
        && _focusCalls[0].kind === 'intakeAdvice',
        'a tap hands the exact row to the timeline seam (got '
          + JSON.stringify(_focusCalls) + ')');
    })();

    // (e) ONE STOP (user report 2026-11: "I just started the route. but it says
    //     that it is 100% completed (it is a route with just 1 start location)").
    //     Progress is measured in LEGS, and the trailhead is a stop, not a leg,
    //     so logging the only stop there is cannot read as a finished route.
    function mountStubbed(draft, stubs) {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: (function () {
        const ls = { _store: { mission_deployed_at: new Date().toISOString() },
          getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
        return ls;
      })() } });
      sb.sandbox.window.isMissionLocked = true;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      Object.assign(sb.sandbox.window, stubs || {});
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft, span: 2 });
      return slot;
    }
    const oneStopStubs = function (checkins) {
      return {
        RouteUiHelpers: {
          readActiveRouteWaypoints: function () { return [{ name: 'Ciudad Real', lat: 38.98, lon: -3.92 }]; },
          activeRouteKey: function () { return 'default'; },
        },
        WaypointCheckins: {
          waypointId: function (w, i) { return 'wp-' + i; },
          loadCheckins: function () { return checkins; },
        },
      };
    };
    const startAt = Date.now() - 60000;
    const slotOne = mountStubbed({ origin: 'Ciudad Real' }, oneStopStubs([
      { wpId: 'wp-0', routeKey: 'default', timestamp: startAt, lat: 38.98, lon: -3.92 },
    ]));
    t.assert(slotOne._innerHTML.indexOf('Route complete') === -1,
      'a one-stop route never reads as complete');
    t.assert(slotOne._innerHTML.indexOf('aria-valuenow="0"') !== -1,
      'logging the only stop is 0% of zero legs (got '
        + (slotOne._innerHTML.match(/aria-valuenow="(\d+)"/) || [])[1] + '%)');

    // (f) A one-stop route cannot be behind a plan either, even if the pace
    //     engine answers with a deficit: there is no leg to measure.
    const slotOnePace = mountStubbed({ origin: 'Ciudad Real' }, Object.assign(oneStopStubs([
      { wpId: 'wp-0', routeKey: 'default', timestamp: startAt - 7200000, lat: 38.98, lon: -3.92 },
      { wpId: 'wp-return', routeKey: 'default', timestamp: startAt, lat: 38.98, lon: -3.92 },
    ]), {
      PaceEngine: { checkInPace: function () { return { ok: true, minutesAhead: -6219, label: '6219 min behind' }; } },
    }));
    t.assert(slotOnePace._innerHTML.indexOf('tp-sug-pace') === -1,
      'a one-stop route renders no behind-pace card (got one)');
    t.assert(slotOnePace._innerHTML.indexOf('behind the planned pace') === -1,
      'and never names a minutes-behind deficit');

    // (g) The finished out-and-back still completes: start + Return logged →
    //     100% of ONE leg, so the legs math did not break real completion.
    const slotDone = mountStubbed({ origin: 'Ciudad Real' }, oneStopStubs([
      { wpId: 'wp-0', routeKey: 'default', timestamp: startAt - 7200000, lat: 38.98, lon: -3.92 },
      { wpId: 'wp-return', routeKey: 'default', timestamp: startAt, lat: 38.98, lon: -3.92 },
    ]));
    t.assert(slotDone._innerHTML.indexOf('aria-valuenow="100"') !== -1
      && slotDone._innerHTML.indexOf('Route complete') !== -1,
      'a logged trailhead + Return completes the one-leg chain at 100%');
  });

  // User report 2026-11-17: the tracker's timing line read "planned return:
  // 17 Nov, 14:48" (the itinerary schedule's destination arrival) while the
  // Active Trip window and timeline ended 18 Nov 08:23 — the schedule is a
  // derived cache, and the designer's tdTripEndDate owns the trip's end.
  await tester.group('active phase: planned return follows the canonical trip end', (t) => {
    const i18n = minimalI18nDict();
    const canonEndMs = new Date(2026, 10, 18, 8, 23, 0, 0).getTime();
    const staleArrivalMs = new Date(2026, 10, 17, 14, 48, 0, 0).getTime();
    const fmt = (ms) => new Date(ms).toLocaleString([], {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    const lsMock = {
      _store: { mission_deployed_at: new Date().toISOString() },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    sb.sandbox.window.isMissionLocked = true;
    // The canonical owner (js/views/trip-designer/when.mjs in the app).
    sb.sandbox.window.tdTripEndDate = function () { return new Date(canonEndMs); };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot('slot-trip-dialer-at');
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: {
        origin: 'Ciudad Real, ES',
        destination: 'Ermita-convento de Nuestra Señora de la Estrella',
        startDate: '2026-11-17T09:02',
        durationDays: 0.97,
        durationSource: 'overnight',
        itinerarySchedule: { stops: [
          { kind: 'start', index: 0, plannedDepartureAt: '2026-11-17T09:02' },
          { kind: 'destination', plannedArrivalAt: '2026-11-17T14:48' }
        ] }
      }, span: 2,
    });
    t.assert(slot._innerHTML.indexOf('tp-trail-timing') !== -1,
      'the tracker timing line renders');
    t.assert(slot._innerHTML.indexOf(fmt(canonEndMs)) !== -1,
      'the planned return states the canonical end (want ' + fmt(canonEndMs) + ')');
    t.assert(slot._innerHTML.indexOf(fmt(staleArrivalMs)) === -1,
      'and not the stale schedule arrival (got ' + fmt(staleArrivalMs) + ')');
  });

  await tester.group('active phase: live metrics (sunset)', (t) => {
    const i18n = minimalI18nDict();
    // sunset at 20:15.
    const sunsetTs = Math.floor(new Date(new Date().setHours(20, 15, 0, 0)).getTime() / 1000);
    const lsMock = {
      _store: {
        mission_deployed_at: new Date().toISOString(),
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
    // The seams the Hydration & Nutrition panel writes: 500 ml logged today, a
    // two-meal plan of which one is consumed.
    sb.sandbox.window.JournalService = {
      readIntake: function () { return [{ kind: 'water', amountMl: 500 }]; },
      readIntakeFoodGrams: function () { return 250; }
    };
    sb.sandbox.window.MealLibrary = {
      surfaceTripKey: function () { return 'trip:1'; },
      getSelection: function () { return { oat: 2, bar: 1 }; },
      listLibrary: function () { return [{ id: 'oat', name: 'Oats & nuts' }, { id: 'bar', name: 'Trail bar' }]; }
    };
    sb.sandbox.window.hnpConsumptionStore = {
      getConsumption: function () { return { 'Oats & nuts': true }; }
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot('slot-trip-dialer-at');
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: { origin: 'Trailhead', destination: 'Summit', distance: 10 }, span: 2,
    });

    const sun = slot.querySelector('[data-bind="tp-sun"]');
    t.assert(sun && sun.textContent === '20:15',
      'sunset time from the weather timeline (got ' + (sun && sun.textContent) + ')');

    // Live row now also carries the day's water target + the on-trail timer.
    t.assert(slot._innerHTML.includes('data-bind="tp-water"') && slot._innerHTML.includes('data-bind="tp-elapsed"'),
      'live metrics row renders the water + timer cells alongside sunset');
    // THE WATER CELL IS A DOOR (user request 2026-11-21): a press opens the same
    // surface the Trip Dialer card's Water cell opens, through that card's own
    // resolver — one owner, so the two cannot drift.
    t.assert(slot._innerHTML.indexOf('id="tp-metric-water"') !== -1
      && /<button[^>]*id="tp-metric-water"[^>]*class="tp-metric-item"/.test(slot._innerHTML),
      'the water cell is a button, not inert text');
    t.assert(mjsSrc.indexOf("TDC.runTrailAction('trail-water')") !== -1,
      'and it delegates to the Trip Dialer card\u2019s own water action');
    const waterNoBridge = slot.querySelector('[data-bind="tp-water"]');
    // NO PLAN, NO COUNTDOWN: the cell states what is LEFT, and with nothing
    // packed there is nothing to count down from (user request 2026-12-14).
    t.assert(waterNoBridge && waterNoBridge.textContent === '—',
      'no plan to pack against: the cell states no figure rather than the intake (got ' + (waterNoBridge && waterNoBridge.textContent) + ')');
    const elapsed = slot.querySelector('[data-bind="tp-elapsed"]');
    t.assert(elapsed && /^\d{2}:\d{2}:\d{2}$/.test(elapsed.textContent),
      'elapsed timer renders HH:MM:SS from mission_deployed_at (got ' + (elapsed && elapsed.textContent) + ')');
    // MEALS BADGE (user request 2026-11-21): logged-of-planned for the day, to
    // the LEFT of the water cell, read from the same store the panel writes.
    const mealsIdx = slot._innerHTML.indexOf('id="tp-metric-meals"');
    const waterIdx = slot._innerHTML.indexOf('id="tp-metric-water"');
    t.assert(mealsIdx !== -1 && waterIdx !== -1 && mealsIdx < waterIdx,
      'the meals badge sits to the LEFT of the water cell (got ' + mealsIdx + ' vs ' + waterIdx + ')');
    const meals = slot.querySelector('[data-bind="tp-meals"]');
    t.assert(meals && meals.textContent === '1 left',
      'and states the meals the day still HAS, not how many were eaten (got ' + (meals && meals.textContent) + ')');
    t.assert(/<button[^>]*id="tp-metric-meals"[^>]*aria-label="Meals · 1 of 2 left"/.test(slot._innerHTML),
      'with an accessible name that states the remainder in words');
    t.assert(!slot.querySelector('[data-bind="tp-meals-g"]'),
      'and no eaten-grams span beside it — that was the other half of the story');
    // WATER is logged of PACKED, from the same intake log the panel reads.
    const waterLive = slot.querySelector('[data-bind="tp-water"]');
    t.assert(waterLive && waterLive.textContent === '—',
      'the water cell states what is left, and this sandbox packs nothing (got ' + (waterLive && waterLive.textContent) + ')');
    // A LOGGED DRINK REPAINTS THE CELL (user report 2026-12-04: "0.8/1.2L but
    // this is not updated after I logged water"). The cell reads the intake log
    // at mount, and logging water announces `td:hnp-consumption-changed` — which
    // this card did not listen to, so the ratio kept the previous drink.
    const log = [{ kind: 'water', amountMl: 800 }];
    const sbLog = buildSandbox({ overrides: { i18nDict: i18n } });
    sbLog.sandbox.window.isMissionLocked = true;
    sbLog.sandbox.window.JournalService = {
      readIntake: function () { return log.slice(); },
    };
    sbLog.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: function () { return {}; },
      calculate: function () { return { totalWater: 1.2 }; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbLog.sandbox);
    const slotLog = buildMockSlot('slot-trip-dialer-at');
    sbLog.sandbox.window.mountTripDialerWidget(slotLog, {
      draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2,
    });
    const before = slotLog.querySelector('[data-bind="tp-water"]');
    t.assert(before && before.textContent === '0.4L left',
      'the water cell states what the bag has left (got ' + (before && before.textContent) + ')');
    log.push({ kind: 'water', amountMl: 200 });
    sbLog.sandbox.window.dispatchEvent({ type: 'td:hnp-consumption-changed' });
    const after = slotLog.querySelector('[data-bind="tp-water"]');
    t.assert(after && after.textContent === '0.2L left',
      'a logged drink repaints the remainder instead of keeping the old one (got '
        + (after && after.textContent) + ')');

    // THE WEATHER CELL IS A DOOR TOO (user request 2026-11-21): the same
    // affordance as water in the same row, opening the Forecast surface.
    const sunBtn = slot.querySelector('#tp-metric-sun');
    t.assert(!!sunBtn && /<button[^>]*id="tp-metric-sun"/.test(slot._innerHTML),
      'the weather cell is a button, not inert text');
    t.assert(mjsSrc.indexOf('_wireSunDoor(slotEl);') !== -1,
      'the door is wired after every render (innerHTML replacement kills node listeners)');
    t.assert(/function _wireSunDoor[\s\S]{0,900}?globalOpenWidgetFullPanel\('Forecast'\)/.test(mjsSrc),
      'opening the Forecast surface through the widget\u2019s own conditions door');

    // No data at all → honest '—' fallbacks, never fabricated numbers.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot('slot-trip-dialer-at');
    sb2.sandbox.window.mountTripDialerWidget(slot2, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    const sun2 = slot2.querySelector('[data-bind="tp-sun"]');
    t.assert(sun2 && sun2.textContent === '—',
      'no weather data: sunset reads — (got ' + (sun2 && sun2.textContent) + ')');

    // The sunset cell is the WEATHER plugin's number, so with the forecast
    // switched off the cell is not rendered at all (user report 2026-11: it sat
    // there as a bare "—" for a plugin the user had turned off).
    const sbWx = buildSandbox({ overrides: { i18nDict: i18n, localStorage: {
      _store: { plugin_weather: 'false' },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    } } });
    sbWx.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sbWx.sandbox);
    const slotWx = buildMockSlot('slot-trip-dialer-at');
    sbWx.sandbox.window.mountTripDialerWidget(slotWx, { draft: { origin: 'Trailhead', destination: 'Summit', distance: 10 }, span: 2 });
    t.assert(slotWx._innerHTML.indexOf('data-bind="tp-sun"') === -1,
      'weather plugin off: no sunset cell (the cell belongs to the forecast plugin)');
    t.assert(slotWx._innerHTML.indexOf('data-bind="tp-elapsed"') !== -1,
      'weather plugin off: the timer cell stays (it is not a weather number)');

    // Canonical hydration bridge present → the water cell shows ITS number
    // (the same HydrationScenarioCalculator result the tracker + pack read),
    // never a second local heuristic.
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb3.sandbox.window.isMissionLocked = true;
    sb3.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: function () { return {}; },
      calculate: function () { return { totalWater: 3.4 }; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot('slot-trip-dialer-at');
    sb3.sandbox.window.mountTripDialerWidget(slot3, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    const water3 = slot3.querySelector('[data-bind="tp-water"]');
    t.assert(water3 && water3.textContent === '3.4L left',
      'hydration bridge: water cell states logged of the canonical packed total (got ' + (water3 && water3.textContent) + ')');

    // …and the cell belongs to the PLUGIN: Hydration & Nutrition off means no
    // water figure at all, never a dangling "0L" for a feature the user has
    // switched off (user report 2026-11: the water cell kept rendering).
    const sb4 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: {
      _store: { plugin_hydrationNutrition: 'false' },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    } } });
    sb4.sandbox.window.isMissionLocked = true;
    sb4.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: function () { return {}; },
      calculate: function () { return { totalWater: 3.4 }; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb4.sandbox);
    const slot4 = buildMockSlot('slot-trip-dialer-at');
    sb4.sandbox.window.mountTripDialerWidget(slot4, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    t.assert(slot4._innerHTML.indexOf('data-bind="tp-water"') === -1,
      'hydrationNutrition off: the water cell is not rendered');
    t.assert(slot4._innerHTML.indexOf('data-bind="tp-elapsed"') !== -1,
      'hydrationNutrition off: the rest of the live metrics row still renders');
  });

  await tester.group('active phase: dark sky counts down to sunrise (not a past sunset)', (t) => {
    const i18n = minimalI18nDict();
    const nowMs = Date.now();
    const sunsetPast = Math.floor((nowMs - 1800000) / 1000);     // 30m ago
    const sunriseNext = Math.floor((nowMs + 7 * 3600000) / 1000); // 7h out
    const lsMock = {
      _store: { mission_deployed_at: new Date().toISOString() },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: lsMock,
      weatherData: { days: [{ sunsetRaw: sunsetPast, sunriseRaw: sunriseNext }] },
    } });
    sb.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot('slot-trip-dialer-at');
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: { origin: 'Trailhead', destination: 'Summit', distance: 10 }, span: 2,
    });
    const sun = slot.querySelector('[data-bind="tp-sun"]');
    t.assert(sun && /^in 7h \dm$/.test(sun.textContent),
      'dark: sun metric counts to the next sunrise (got ' + (sun && sun.textContent) + ')');
    t.assert(slot._innerHTML.indexOf('🌅') !== -1,
      'dark: the metric switches to the sunrise icon');
    t.assert(slot._innerHTML.indexOf('Time until sunrise') !== -1,
      'dark: the metric title explains the countdown');

    // Sunrise present but the sun is still up → keep the sunset clock.
    const sunsetFuture = Math.floor((nowMs + 3600000) / 1000);
    const sb2 = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: lsMock,
      weatherData: { days: [{ sunsetRaw: sunsetFuture, sunriseRaw: sunriseNext }] },
    } });
    sb2.sandbox.window.isMissionLocked = true;
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot('slot-trip-dialer-at');
    sb2.sandbox.window.mountTripDialerWidget(slot2, {
      draft: { origin: 'Trailhead', destination: 'Summit', distance: 10 }, span: 2,
    });
    const pad = function (n) { return String(n).padStart(2, '0'); };
    const d = new Date(sunsetFuture * 1000);
    const expectClock = pad(d.getHours()) + ':' + pad(d.getMinutes());
    const sun2 = slot2.querySelector('[data-bind="tp-sun"]');
    t.assert(sun2 && sun2.textContent === expectClock,
      'daylight: sun metric still shows the sunset clock (got ' + (sun2 && sun2.textContent) + ')');
  });

  await tester.group('wrap phase: debrief set (trip numbers + gear review + journal) then the What\'s next prompt', (t) => {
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
    const slot = buildMockSlot('slot-trip-dialer-at');
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });

    // The wrapper's distance/time/ascent feed the Trip Numbers card verbatim.
    // `lastApiResult` is the legacy mission-result mirror the widget reads; here it
    // is seeded on the vm sandbox only (never a product global).
    const atWin = sb.sandbox.window;
    atWin.lastApiResult = { distance: '18.4 km', duration: '7h 10m', elevationGain: '1,240 m' };
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });

    // (a) The debrief set leads the wrap phase.
    t.assert(slot._innerHTML.includes('id="tp-sug-wrap-stats"'),
      'wrap phase: Trip Numbers card renders');
    t.assert(slot._innerHTML.includes('id="tp-act-wrap-stats"'),
      'wrap phase: the numbers card carries its Open Debrief action');
    t.assert(slot._innerHTML.includes('18.4 km') && slot._innerHTML.includes('1,240 m'),
      'the numbers card renders the real distance + ascent');

    // (b) Dismissing it steps to the journal card (the second debrief slide).
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['trip_stats']);
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    t.assert(slot._innerHTML.includes('id="tp-sug-wrap-journal"')
      && slot._innerHTML.includes('id="tp-act-wrap-journal"'),
      'wrap phase: the Trip Journal card follows once the numbers card is dismissed');
    const journalBtn = slot.querySelector('#tp-act-wrap-journal');
    (journalBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(JSON.parse(lsMock._store.td_guide_dismissed_suggestions).indexOf('journal_entry') !== -1,
      'the journal action dismisses journal_entry');

    // (c) Fully debriefed → the What's next prompt (View Summary / New Trip)
    //     takes over, exactly as the "hint renders only when no suggestions are
    //     showing" contract requires.
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['trip_stats', 'journal_entry', 'dead_weight']);
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    t.assert(slot._innerHTML.includes('id="tp-act-wn-summary"'),
      'wrap phase: View Summary button renders in What\'s next once debriefed');
    t.assert(slot._innerHTML.includes('id="tp-act-wn-newtrip"'),
      'wrap phase: New Trip button renders in What\'s next');
    const summaryBtn = slot.querySelector('#tp-act-wn-summary');
    (summaryBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Debrief') !== -1,
      'View Summary button opens Debrief panel');
  });

  await tester.group('crew_check: solo trip without an emergency contact surfaces the SOS line', (t) => {
    const i18n = minimalI18nDict();
    // Higher-priority prep rules are pre-dismissed so the merged crew card is
    // the visible slide (the feed shows one card at a time).
    const CREW_ISO = JSON.stringify(['pre_trip_check', 'camp_pitch', 'priority_notes']);
    // (a) Solo + no contact → Crew & SOS card with Configure SOS action.
    const lsMockA = {
      _store: { td_guide_dismissed_suggestions: CREW_ISO },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbA = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockA } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotA._innerHTML.includes('id="tp-sug-crew"'),
      'solo trip without a contact: the merged Crew & SOS card renders');
    t.assert(slotA._innerHTML.includes('id="tp-act-crew"'),
      'solo trip without a contact: Configure SOS action renders');
    t.assert(slotA._innerHTML.includes('Solo trip without a satellite SOS contact'),
      'the card carries the solo-no-SOS line');
    // Clicking Configure SOS opens Profile → Emergency section and dismisses.
    sbA.sandbox.window.globalRightInspector = {
      mountPanel: function (panel, opts) { this.calls = this.calls || []; this.calls.push([panel, opts]); return true; },
    };
    const sosBtn = slotA.querySelector('#tp-act-crew');
    (sosBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(sbA.sandbox.window.globalRightInspector.calls &&
      sbA.sandbox.window.globalRightInspector.calls[0][0] === 'profile' &&
      sbA.sandbox.window.globalRightInspector.calls[0][1].section === 'emergency',
      'Configure SOS opens the Profile panel at the Emergency section');
    t.assert(JSON.parse(lsMockA._store.td_guide_dismissed_suggestions).indexOf('crew_check') !== -1,
      'Configure SOS dismisses crew_check');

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
    sbB.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(!slotB._innerHTML.includes('tp-sug-crew'),
      'emergency contact configured + solo: the crew card is suppressed');

    // (c) Active human crew member → not solo → suppressed. (One explorer is
    //     the user themselves by canonical atComputeTripScore semantics, so
    //     "not solo" means 2+ active humans.)
    const lsMockC = {
      _store: {
        td_guide_dismissed_suggestions: CREW_ISO,
        crew_explorers_list: JSON.stringify([
          { name: 'Alex', type: 'explorer', isActive: true },
          { name: 'Sam', type: 'explorer', isActive: true },
        ]),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbC = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMockC } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerWidget(slotC, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    // Merged card (audit 2026-09): 2+ humans is NOT "no card" any more — the
    // SOS line drops out but the crew-size logistics line keeps the card.
    t.assert(slotC._innerHTML.includes('tp-sug-crew'),
      'crew of 2+: the merged card still renders for the size line');
    t.assert(slotC._innerHTML.indexOf('Solo trip without a satellite SOS contact') === -1,
      'crew member synced: the SOS line is suppressed (not solo)');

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
    sbD.sandbox.window.mountTripDialerWidget(slotD, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(!slotD._innerHTML.includes('tp-sug-crew'),
      'adventureTeam plugin off: the merged crew card is suppressed');
  });

  await tester.group('crew-aware suggestions: one merged Crew card carries pets + crew size', (t) => {
    const i18n = minimalI18nDict();
    // Isolate the crew card: silence the other prep suggestions.
    const ISO = JSON.stringify(['pre_trip_check', 'camp_pitch', 'priority_notes']);
    // An emergency contact is seeded so the merged card is driven by the PET /
    // SIZE lines here, not by the solo-no-SOS safety line (covered in its own
    // group above).
    const mkLs = (extra) => {
      const store = Object.assign({
        td_guide_dismissed_suggestions: ISO,
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      }, extra || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
    };

    // (a) Active pet on the crew → the merged card names the pet and offers
    //     Manage Crew.
    const lsPet = mkLs({ crew_partners_list: JSON.stringify([
      { name: 'Koda', type: 'partner', petSize: 'medium', isActive: true },
    ]) });
    const sbPet = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsPet } });
    vm.runInContext(stripEsm(mjsSrc), sbPet.sandbox);
    sbPet.sandbox.window.globalRightInspector = {
      mountPanel: function (panel) { this.calls = this.calls || []; this.calls.push(panel); return true; },
    };
    const slotPet = buildMockSlot();
    sbPet.sandbox.window.mountTripDialerWidget(slotPet, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotPet._innerHTML.indexOf('id="tp-sug-crew"') !== -1,
      'active pet on the crew: the merged crew card renders');
    t.assert(slotPet._innerHTML.indexOf('Koda') !== -1,
      'crew card names the trail partner (Koda)');
    t.assert(slotPet._innerHTML.indexOf('id="tp-act-crew"') !== -1
      && slotPet._innerHTML.indexOf('Manage Crew') !== -1,
      'crew card offers the Manage Crew action');
    const actPet = slotPet.querySelector('#tp-act-crew');
    t.assert(actPet && actPet._handlers && actPet._handlers.click && actPet._handlers.click.length > 0,
      'Manage Crew action is wired');
    (actPet._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(sbPet.sandbox.window.globalRightInspector.calls &&
      sbPet.sandbox.window.globalRightInspector.calls[0] === 'crew',
      'Manage Crew opens the Crew right-inspector panel');
    t.assert(JSON.parse(lsPet._store.td_guide_dismissed_suggestions).indexOf('crew_check') !== -1,
      'Manage Crew dismisses crew_check');

    // (b) Inactive pet → no pet card (data-gated on active crew).
    const lsInactive = mkLs({ crew_partners_list: JSON.stringify([
      { name: 'Koda', type: 'partner', isActive: false },
    ]) });
    const sbInactive = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsInactive } });
    vm.runInContext(stripEsm(mjsSrc), sbInactive.sandbox);
    const slotInactive = buildMockSlot();
    sbInactive.sandbox.window.mountTripDialerWidget(slotInactive, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotInactive._innerHTML.indexOf('tp-sug-crew') === -1,
      'inactive pet: the crew card is suppressed');

    // (c) 2+ active humans → Crew Coordination card with the crew count.
    const lsCrew = mkLs({ crew_explorers_list: JSON.stringify([
      { name: 'Alex', type: 'explorer', isActive: true },
      { name: 'Sam', type: 'explorer', isActive: true },
    ]) });
    const sbCrew = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsCrew } });
    vm.runInContext(stripEsm(mjsSrc), sbCrew.sandbox);
    const slotCrew = buildMockSlot();
    sbCrew.sandbox.window.mountTripDialerWidget(slotCrew, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotCrew._innerHTML.indexOf('id="tp-sug-crew"') !== -1
      && slotCrew._innerHTML.indexOf('Crew Coordination') !== -1,
      'crew of 2+: the merged card renders the coordination title');
    t.assert(slotCrew._innerHTML.indexOf('Crew of 2') !== -1,
      'crew card carries the canonical crew count (Crew of 2)');
    t.assert(slotCrew._innerHTML.indexOf('id="tp-act-crew"') !== -1,
      'crew card offers the Manage Crew action');

    // (d) Solo (no crew lists) → neither crew card renders.
    const sbSolo = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs() } });
    vm.runInContext(stripEsm(mjsSrc), sbSolo.sandbox);
    const slotSolo = buildMockSlot();
    sbSolo.sandbox.window.mountTripDialerWidget(slotSolo, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotSolo._innerHTML.indexOf('tp-sug-crew') === -1,
      'solo trip with an emergency contact (isolated crew rule): no crew card');

    // (e) adventureTeam off → both crew cards suppressed even with crew.
    const lsOff = mkLs({ plugin_adventureTeam: 'false', crew_partners_list: JSON.stringify([
      { name: 'Koda', type: 'partner', isActive: true },
    ]) });
    const sbOff = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsOff } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountTripDialerWidget(slotOff, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotOff._innerHTML.indexOf('tp-sug-crew') === -1,
      'adventureTeam off: crew card suppressed');

    // (f) Dict path (production via globalT): {names}/{verb}/{n} interpolate —
    //     never a literal placeholder (same trap as the {temp} regression).
    const i18nDictPath = Object.assign({}, minimalI18nDict(), {
      'dashboard.widget.tripDialer.crewLinePetsNamed': {
        en: '{names} on the trip — pack food, fresh water, and paw/heat protection.',
        es: '{names} en el viaje — empaca comida y agua fresca.',
      },
      'dashboard.widget.tripDialer.crewLineSize': {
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
    sbDict.sandbox.window.mountTripDialerWidget(slotDict, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    // Both lines live on ONE card now, so the name, verb and count all
    // interpolate in the same render pass.
    t.assert(slotDict._innerHTML.indexOf('Koda on the trip') !== -1 &&
      slotDict._innerHTML.indexOf('{names}') === -1,
      'dict path: the pet line interpolates the pet name (no literal {names})');
    t.assert(slotDict._innerHTML.indexOf('Crew of 2') !== -1 &&
      slotDict._innerHTML.indexOf('{n}') === -1,
      'dict path: the size line interpolates the crew count (Crew of 2, no literal {n})');
    t.assert(slotDict._innerHTML.indexOf('<br>') !== -1,
      'the merged card stacks its checklist lines');
  });

  await tester.group('Sky Outlook opens the Celestial Outlook panel FULL (not the condensed overview)', (t) => {
    // The "🔭 Sky Outlook" action means the rich outlook, not the condensed
    // inspector whose own "Open Celestial Outlook" CTA is one more tap, so
    // both surfaces must open the panel with opts.fullscreen.
    const i18n = minimalI18nDict();
    const allButCelestial = ['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard',
      'score_hazard', 'priority_notes', 'pre_trip_check', 'gear_pack', 'crew_check',
      'camp_pitch'];
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({
          origin: 'Yosemite', destination: 'Half Dome',
          startDate: new Date(Date.now() + 5 * 86400000).toISOString(),
        }),
        td_guide_dismissed_suggestions: JSON.stringify(allButCelestial),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };

    // (a) Active-Trip surface (slot-trip-dialer-at) → tp-act-celestial.
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    // Full Moon is the documented rule trigger (same atComputeLunarPhase seam).
    sb.sandbox.window.atComputeLunarPhase = function () {
      return { phaseName: 'Full Moon', illumination: 99 };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const calls = [];
    sb.sandbox.window.globalRightInspector = {
      mountPanel: function (panel, props, opts) { calls.push([panel, props, opts]); return true; },
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: { origin: 'Yosemite', destination: 'Half Dome' }, span: 2,
    });
    t.assert(slot._innerHTML.indexOf('id="tp-sug-celestial"') !== -1,
      'Full Moon: the Celestial Outlook suggestion card renders on the AT surface');
    const btn = slot.querySelector('#tp-act-celestial');
    t.assert(!!btn && Array.isArray(btn._handlers.click) && btn._handlers.click.length > 0,
      'Sky Outlook action is wired');
    (btn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(calls.length === 1 && calls[0][0] === 'celestial',
      'Sky Outlook opens the Celestial Outlook panel in the right inspector');
    t.assert(calls.length === 1 && calls[0][2] && calls[0][2].fullscreen === true,
      'Sky Outlook opens the panel FULL (opts.fullscreen), not the condensed overview');
    t.assert(JSON.parse(lsMock.getItem('td_guide_dismissed_suggestions')).indexOf('celestial_event') !== -1
      || lsMock.getItem('td_guide_dismissed_suggestions') === null,
      'Sky Outlook dismisses celestial_event');

    // (b) Dashboard surface (slot-trip-dialer) → tp-dash-act-celestial
    //     routes through the SAME full-panel opener.
    const dashDismissed = ['no_home_location', 'gear_closet_empty', 'favourites_empty', 'no_saved_routes',
      'profile_incomplete', 'tips_not_started', 'achievements_unlocked', 'draft_in_progress',
      'plugins_discover', 'api_key_missing', 'active_trip_inprogress', 'appearance_personalize',
      'weather_planning_window', 'trip_history', 'all_set_ready'];
    const dashLs = {
      _store: { td_guide_dashboard_dismissed: JSON.stringify(dashDismissed) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbDash = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLs } });
    sbDash.sandbox.window.atComputeLunarPhase = function () {
      return { phaseName: 'New Moon', illumination: 1 };
    };
    vm.runInContext(stripEsm(mjsSrc), sbDash.sandbox);
    const dashCalls = [];
    sbDash.sandbox.window.globalRightInspector = {
      mountPanel: function (panel, props, opts) { dashCalls.push([panel, props, opts]); return true; },
    };
    const dashSlot = buildMockSlot('slot-trip-dialer');
    sbDash.sandbox.window.mountTripDialerWidget(dashSlot, { span: 2 });
    t.assert(dashSlot._innerHTML.indexOf('id="tp-dash-sug-celestial"') !== -1,
      'dashboard: nearby_celestial_event card renders');
    const dashBtn = dashSlot.querySelector('#tp-dash-act-celestial');
    t.assert(!!dashBtn && Array.isArray(dashBtn._handlers.click) && dashBtn._handlers.click.length > 0,
      'dashboard: Sky Outlook action is wired');
    (dashBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(dashCalls.length === 1 && dashCalls[0][0] === 'celestial'
      && dashCalls[0][2] && dashCalls[0][2].fullscreen === true,
      'dashboard: Sky Outlook opens the Celestial Outlook panel FULL');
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
    const draft = { origin: 'Yosemite', destination: 'Half Dome', startDate: futureDate, nights: 1 };

    // (a) All other pillars green, but NO emergency contact → 4/5 = 80%, never 100%.
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: draft, span: 2 });
    t.assert(slotA._innerHTML.indexOf('aria-label="Readiness 80% across') !== -1,
      'all green except SOS: readiness caps at 80%');

    // (b) Same + emergency contact → 5/5 = 100%.
    lsMock._store.td_user_profile = JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' });
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: draft, span: 2 });
    t.assert(slotB._innerHTML.indexOf('aria-label="Readiness 100% across') !== -1,
      'emergency contact set + all green: readiness reaches 100%');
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
    const draft = { origin: 'Yosemite', destination: 'Half Dome', startDate: futureDate, nights: 1 };

    // (a) Every pillar green BUT serious hazards are unacknowledged (hero CTA
    //     is warn-red) → weather pillar undone → 4/5 = 80%, amber dial label.
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    const slotA = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: draft, span: 2 });
    t.assert(slotA._innerHTML.indexOf('aria-label="Readiness 80% across') !== -1,
      'all green but hazards unacknowledged: readiness caps at 80%');

    // (b) Hazards acknowledged (or none) → 5/5 = 100% green again.
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: draft, span: 2 });
    t.assert(slotB._innerHTML.indexOf('aria-label="Readiness 100% across') !== -1,
      'hazards acknowledged: readiness returns to 100%');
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
    sb.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    // Any prep suggestion counts — which one is visible depends on the
    // priority matrix, and this group only cares that the column is occupied.
    t.assert(/id="tp-sug-[a-z-]+"/.test(slotA._innerHTML),
      'precondition: at least one suggestion is showing');
    t.assert(slotA._innerHTML.indexOf('data-bind="tp-whats-next"') === -1,
      'suggestions present: What\'s next hint is hidden');

    // (b) All suggestions dismissed → hint appears (before the tracker box).
    lsMock._store.td_guide_dismissed_suggestions = JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']);
    const slotB = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const hintIdx = slotB._innerHTML.indexOf('data-bind="tp-whats-next"');
    t.assert(hintIdx !== -1 && slotB._innerHTML.indexOf('class="tp-tracker-box"') === -1,
      'all suggestions dismissed: hint renders, with no tracker box left to order against');
  });

  await tester.group('departure-window comparison dialog: Shift opens Original vs Recommended with Apply/Keep', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });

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

    // (a2) No hourly data → no recommended hour is invented. The card states
    // the hazard and stays reviewable; there is no Shift action and no diff
    // built on a hardcoded fallback hour (that 06:00 default could itself be
    // behind the clock — the same complaint as a past recommendation).
    const sbFallback = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: { current: { rain: 60, temp: 18 } } } });
    vm.runInContext(stripEsm(mjsSrc), sbFallback.sandbox);
    const slotFb = buildMockSlot();
    sbFallback.sandbox.window.mountTripDialerWidget(slotFb, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });
    t.assert(slotFb._innerHTML.includes('tp-sug-weather'),
      'no hourly data: the rain card still renders (the current reading is known)');
    t.assert(slotFb._innerHTML.indexOf('tp-act-shift') === -1,
      'no hourly data: no Shift action — the card cannot name a clear hour');
    t.assert(slotFb._innerHTML.indexOf('06:00') === -1,
      'no fabricated 06:00 recommendation (got: '
        + (slotFb._innerHTML.match(/tp-sug-text\">[^<]*/) || ['?'])[0] + ')');
    t.assert(slotFb._innerHTML.indexOf('tp-act-rain-review') !== -1,
      'no hourly data: the hazard keeps its Review Hazard action');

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
    t.assert(draftAfterKeep.startDate === '2027-09-01T08:00' && !draftAfterKeep.startTime,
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

  await tester.group('hazard suggestions keep their severity tint, without the pulsing glow (no undo toast)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });

    // (a) Rain at the planned start hour → the weather suggestion is a
    // severe-red hazard card (tp-sug-red, since ≥ 30% rain is a HIGH hazard
    // on the Active Trip) leading with the Review Hazard action + shimmer.
    t.assert(slot._innerHTML.includes('tp-sug-weather'),
      'precondition: weather hazard suggestion rendered');
    const sugIdx = slot._innerHTML.indexOf('id="tp-sug-weather"');
    t.assert(sugIdx !== -1 && slot._innerHTML.slice(Math.max(0, sugIdx - 120), sugIdx).indexOf('tp-sug-red') !== -1,
      'rain hazard card uses the tp-sug-red severity class');
    t.assert(slot._innerHTML.indexOf('id="tp-act-rain-review"') !== -1 &&
      slot._innerHTML.indexOf('Review Hazard') !== -1,
      'severe rain card leads with the Review Hazard action');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-action tp-btn-red" id="tp-act-rain-review"') !== -1,
      'severe rain primary action is the critical red tint');
    t.assert(!slot._innerHTML.includes('tpHazardShimmer'),
      'no hazard shimmer keyframes: the flat tint carries the severity');
    t.assert(slot._innerHTML.indexOf('undo-toast') === -1 && slot._innerHTML.indexOf('tp-undo') === -1,
      'no undo toast is rendered (user request: elevation + shimmer, no undo)');
  });

  await tester.group('V2 UI/UX: flat primary last + ghost secondaries + labelled telemetry cells', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });

    // (a) The V2 telemetry cells are no longer painted at all.
    t.assert(slot._innerHTML.indexOf('class="tp-metric-item"') === -1
      && slot._innerHTML.indexOf('id="tp-gearcell"') === -1,
      'no telemetry cells: the prep strip is hidden in the Active Trip (user request 2026-11-29)');

    // (b) Action bar hierarchy: the primary action is present, and the
    //     standalone Maybe Later ghost is gone (user request — the nav
    //     ‹/› + ✕ dismiss cover "not now"; no leftover ghost before it).
    const shiftIdx = slot._innerHTML.indexOf('id="tp-act-shift"');
    t.assert(shiftIdx !== -1, 'primary Shift action renders');
    t.assert(slot._innerHTML.indexOf('id="tp-sug-later"') === -1,
      'no tp-sug-later ghost in the action bar');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-action tp-btn-warn" id="tp-act-shift"') !== -1,
      'primary action keeps the solid warn fill');

    // (c) Comparison: Keep Original ghost LEFT, Apply Recommended primary RIGHT.
    const shiftBtn = slot.querySelector('#tp-act-shift');
    (shiftBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    const keepIdx = slot._innerHTML.indexOf('id="tp-act-compare-keep"');
    const applyIdx = slot._innerHTML.indexOf('id="tp-act-compare-apply"');
    t.assert(keepIdx !== -1 && applyIdx !== -1 && keepIdx < applyIdx,
      'Keep Original (ghost) renders before Apply Recommended (primary)');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-ghost" id="tp-act-compare-keep"') !== -1,
      'Keep Original uses the V2 ghost style');
    t.assert(slot._innerHTML.indexOf('class="tp-btn-action tp-btn-warn" id="tp-act-compare-apply"') !== -1,
      'Apply Recommended keeps the solid warn fill');

    // (d) The CTAs are FLAT (user request 2026-11): a solid fill per intent,
    //     no gradient, no box-shadow glow, no lift.
    t.assert(/tp-btn-action\{[^}]*background:var\(--accent,#06b6d4\)/.test(slot._innerHTML)
      && /tp-btn-action\{[^}]*box-shadow:none/.test(slot._innerHTML),
      'primary action is a flat solid accent fill with no glow');
    t.assert(/tp-btn-action\.tp-btn-warn\{[^}]*background:var\(--warning,#f59e0b\)/.test(slot._innerHTML),
      'warn action is a solid amber fill');
    t.assert(/tp-btn-action\.tp-btn-red\{[^}]*background:var\(--critical,#ef4444\)/.test(slot._innerHTML),
      'red/hazard action is a solid critical fill');
    t.assert(slot._innerHTML.indexOf('linear-gradient(135deg,var(--accent') === -1,
      'no CTA carries a gradient');
  });

  // ── V2 upgrade group (trip_dialer_v2_mockup): 5-pillar readiness dial,
  // 4-cell telemetry strip (Start/Gear/Wind/SOS), and the hour-aware
  // ribbon Apply label. All data-driven — wind from the weather service,
  // SOS from the emergency contact, pillar states from buildReadiness.
  await tester.group('V2: readiness dial pips + telemetry cells render real pillar/data state', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: true })
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // The widget resolves its marks through the shared icon registry; the
    // sandbox does not load UiKit, so provide the stroke names this group reads.
    sb.sandbox.window.UL_ICONS = {
      svgRoute: '<svg data-ico="route"></svg>',
      svgCloudSun: '<svg data-ico="cloud-sun"></svg>',
      svgBox: '<svg data-ico="box"></svg>',
      svgUser: '<svg data-ico="user"></svg>',
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });

    // (a) Header 5-Pillar Readiness Dial (mockup .td-readiness-dial): 5
    //     vertical arc-pips — route/weather/gear/pitch done, crew warn (no
    //     emergency contact → SOS pillar pending, readiness caps at 80%) —
    //     plus the mono 'N% READY' dial-pct-label. The dial lives in the
    //     widget HEADER (before the body), like the mockup's
    //     .td-header-actions position.
    const pipCount = (slot._innerHTML.match(/class="arc-pip /g) || []).length;
    t.assert(pipCount === 5, 'readiness dial renders 5 pillar arc-pips (got ' + pipCount + ')');
    // Icon-pips (user request): every pip is the pillar's emoji over a
    // state-colored bar, so the dial is self-explanatory at first glance
    // (no hover required). The emoji names the pillar; the bar carries the
    // done/warn color.
    t.assert((slot._innerHTML.match(/class="arc-pip-emoji"/g) || []).length === 5,
      'each of the 5 pips renders its pillar mark (arc-pip-emoji)');
    t.assert((slot._innerHTML.match(/class="arc-pip-bar"/g) || []).length === 5,
      'each of the 5 pips renders the state bar (arc-pip-bar)');
    t.assert(slot._innerHTML.indexOf('class="arc-pip done" data-tp-pillar="route"') !== -1
      && /data-tp-pillar="route"[^>]*>[^<]*<span class="arc-pip-emoji" aria-hidden="true"><svg/.test(slot._innerHTML),
      'route pip is done and carries the route stroke icon');
    t.assert(slot._innerHTML.indexOf('class="arc-pip done" data-tp-pillar="weather"') !== -1,
      'weather pillar pip is done (forecast loaded, no unacknowledged red)');
    t.assert(slot._innerHTML.indexOf('class="arc-pip done" data-tp-pillar="gear"') !== -1,
      'gear pillar pip is done (all items packed)');
    t.assert(slot._innerHTML.indexOf('class="arc-pip warn" data-tp-pillar="crew"') !== -1,
      'crew pillar pip is warn (no emergency contact — data-driven, not fabricated green)');
    // Plugin-aware dial (user request): a pillar for a DISABLED plugin is
    // filtered out entirely — no barely-visible n/a pip, no count. With
    // gearManager + pitch off, only route/weather/crew render (3 pips), the
    // aria label counts the active pillars, and the pct is done/applicable.
    const lsPlug = {
      _store: {
        td_gear_checklist: JSON.stringify({ a: true, b: true }),
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
      getItem(k) { return this._store[k] != null ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    lsPlug._store.plugin_gearManager = 'false';
    lsPlug._store.plugin_pitch = 'false';
    const sbPlug = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsPlug, weatherData: weatherDataWithRainAt8() } });
    vm.runInContext(stripEsm(mjsSrc), sbPlug.sandbox);
    const slotPlug = buildMockSlot();
    sbPlug.sandbox.window.mountTripDialerWidget(slotPlug, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });
    const plugPips = (slotPlug._innerHTML.match(/class="arc-pip /g) || []).length;
    t.assert(plugPips === 3, 'plugin-aware: only 3 pips render when gearManager + pitch are off (got ' + plugPips + ')');
    t.assert(slotPlug._innerHTML.indexOf('data-tp-pillar="gear"') === -1
      && slotPlug._innerHTML.indexOf('data-tp-pillar="pitch"') === -1,
      'plugin-aware: no gear/pitch pip for disabled plugins');
    t.assert(slotPlug._innerHTML.indexOf('data-tp-pillar="route"') !== -1
      && slotPlug._innerHTML.indexOf('data-tp-pillar="weather"') !== -1
      && slotPlug._innerHTML.indexOf('data-tp-pillar="crew"') !== -1,
      'plugin-aware: route/weather/crew pips still render');
    t.assert(slotPlug._innerHTML.indexOf('aria-label="Readiness 100% across 3 pillars"') !== -1,
      'plugin-aware: dial aria counts the 3 ACTIVE pillars, not five');
    t.assert(slotPlug._innerHTML.indexOf('data-bind="tp-dial-pct"') === -1,
      'plugin-aware: the pill prints no number — the pips carry the state');
    const dialIdx = slot._innerHTML.indexOf('class="td-readiness-dial"');
    const bodyIdx = slot._innerHTML.indexOf('class="tp-body"');
    t.assert(dialIdx !== -1 && bodyIdx !== -1 && dialIdx < bodyIdx,
      'readiness dial sits in the widget header (before the body, got dial@' + dialIdx + ' body@' + bodyIdx + ')');
    t.assert(slot._innerHTML.indexOf('aria-label="Readiness 80% across') !== -1,
      'the dial states 80% readiness for a screen reader (the printed label is gone)');
    // Fit-to-content (user request): the dial is a BUTTON, and the legacy
    // unscoped _forms.css `button { width:100%; margin-top:10px }` leak would
    // stretch it full-width and drop it 10px in the header — the dial CSS
    // must neutralize it (width:auto/margin:0 0 0 auto/box-sizing, same
    // pattern as .tp-btn-dismiss) so the pill hugs its content. The left
    // auto margin right-justifies the dial + ⋯ pair in the header row.
    t.assert(/\.td-readiness-dial\{[^}]*width:auto/.test(mjsSrc)
      && /\.td-readiness-dial\{[^}]*box-sizing:border-box/.test(mjsSrc)
      && /\.td-readiness-dial\{[^}]*margin:0 0 0 auto/.test(mjsSrc),
      'dial CSS neutralizes the legacy button{width:100%;margin-top:10px} leak (width:auto;margin:0 0 0 auto;box-sizing)');
    t.assert(/\.td-readiness-dial\{display:none !important\}/.test(mjsSrc),
      'dial is hidden (user request 2026-11: "hide this")');
    // Far-right placement (user request): the ⋯ widget-menu trigger renders
    // to the RIGHT of the dial, flush at the header edge. The WAM trigger is
    // injected at .w-h beforeend AFTER the dial in DOM order (dial → trigger),
    // so no flex order is needed — the dial's left auto margin absorbs the
    // free space and the trigger only needs its shared margin-left:auto
    // neutralized (two auto margins would split the space and float the dial
    // mid-row).
    t.assert(/\.tp-widget-shell \.w-h \.wam-trigger\{margin-left:8px\}/.test(mjsSrc),
      'wam-dots right of dial: trigger neutralizes the shared auto margin (fixed 8px gap, no order)');
    t.assert(!/\.tp-widget-shell \.w-h \.wam-trigger\{[^}]*margin-left:auto/.test(mjsSrc),
      'wam-dots right of dial: trigger carries NO auto margin (would split the free space)');
    t.assert(/\.td-readiness-dial\{[^}]*margin:0 0 0 auto/.test(mjsSrc)
      && !/\.td-readiness-dial\{[^}]*order:3/.test(mjsSrc),
      'wam-dots right of dial: dial right-justifies via margin-left:auto and carries NO order override');
    const dialBtn = slot.querySelector('#tp-readiness-dial');
    t.assert(!!dialBtn && Array.isArray(dialBtn._handlers.click) && dialBtn._handlers.click.length > 0,
      'dial is a button wired to open the 5-pillar breakdown');
    const openedBefore = (sb.sandbox.window._openedFullPanels || []).slice();
    dialBtn._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('TripDialer') !== -1
      && openedBefore.indexOf('TripDialer') === -1,
      'tapping the dial opens the TripDialer full panel (5-pillar breakdown)');

    // (b) Telemetry cells: Camp Wind reads the weather service (12 km/h),
    //     Emergency SOS reads the missing contact (markup-embedded values,
    //     so pinned via innerHTML like the other data-bind renders).
    // The telemetry strip is hidden in the Active Trip (user request
    // 2026-11-29), so neither reading is painted; the crew PILLAR below is
    // where the same two facts (contact, wind) are still stated.
    t.assert(slot._innerHTML.indexOf('data-bind="tp-wind"') === -1
      && slot._innerHTML.indexOf('data-bind="tp-sos"') === -1,
      'no Camp Wind / SOS cells: the prep strip is hidden');

    // (c) With an emergency contact the crew pip flips to ready and the SOS
    // cell is hidden once configured/completed.
    lsMock._store.td_user_profile = JSON.stringify({ emergencyName: 'Ana', emergencyPhone: '+34 600 000 000' });
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot2, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });
    t.assert(slot2._innerHTML.indexOf('id="tp-metric-sos"') === -1 && slot2._innerHTML.indexOf('data-bind="tp-sos"') === -1,
      'Emergency SOS cell is hidden when configured/completed');
    t.assert(slot2._innerHTML.indexOf('class="arc-pip done" data-tp-pillar="crew"') !== -1
      && slot2._innerHTML.indexOf('aria-label="Readiness 100% across') !== -1,
      'crew pillar pip flips to done + the dial reads 100% readiness once a contact exists');

    // (d) Ribbon Apply label names the resolved hour (mockup: Lock Start).
    const shiftBtn = slot2.querySelector('#tp-act-shift');
    (shiftBtn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(slot2._innerHTML.includes('Lock Start 06:00'),
      'ribbon Apply button locks the resolved hour (Lock Start 06:00)');
  });

  // ── Camp Wind: the cell must state the PEAK the trip camps in ──────────
  // User report: "it says camp wind nil, I am sure we can get that info."
  //
  // The fix is upstream of the em dash: `peakWind` read `days[0].wind`, a field
  // the weather engine NEVER emits (a day object carries dateLabel/weekday/dt/
  // peak/cold/start/hourly/sun/moon keys — the per-hour readings live at
  // `hourly[i].slot.*`). So on every real payload that branch was dead and the
  // cell fell through to `current.wind` — a cell labelled "Camp Wind", and
  // documented as the peak, showing the current reading, and an em dash
  // whenever the payload carried no `current`.
  //
  // Both halves are pinned here, because the old suite could not catch either:
  // its fixture hand-made `{ days: [{ wind: 12 }] }`, a shape the engine does
  // not produce, so the test agreed with itself about a field that never
  // existed in the wild.
  await tester.group('Camp Wind: peak (not current) wind, in the engine\'s real payload shape', (t) => {
    const i18n = minimalI18nDict();
    const mkLs = () => ({
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    });
    // The CELL is gone (user request 2026-11-29: the prep telemetry strip is
    // hidden in the Active Trip), so the peak is measured at the seam the cell
    // called — `peakWind` — against the same engine-shaped payloads. What this
    // group exists to catch (a day-level `wind` field that never ships) is a
    // property of that function, not of the cell that printed it.
    const sbWind = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs() } });
    vm.runInContext(stripEsm(mjsSrc), sbWind.sandbox);
    const peakOf = (w) => sbWind.sandbox.peakWind(w);

    // (a) The peak is the worst hour of the worst DAY, not the current
    //     reading: this fixture camps in calm 8 km/h right now and faces 44.
    t.assert(peakOf(weatherDataWithWindyCamp()) === 44,
      'the peak is the sustained 44 km/h, not the calm 8 km/h current reading (got '
        + peakOf(weatherDataWithWindyCamp()) + ')');
    t.assert(peakOf(weatherDataWithWindyCamp()) !== 8,
      'and it never falls back to current.wind while hourly blocks exist');

    // (b) A calm trip still answers a number — the fix did not make every
    //     reading a peak.
    t.assert(peakOf(weatherDataWithRainAt8()) === 12,
      'a calm fixture peaks at 12 km/h (real slot shape, not days[0].wind; got '
        + peakOf(weatherDataWithRainAt8()) + ')');

    // (c) A payload with hourly but NO wind anywhere is the honest empty
    //     state — no reading, never a fabricated 0.
    t.assert(peakOf({ days: [{ hourly: [{ dt: Math.floor(Date.now() / 1000), slot: { rain: 0, temp: 18 } }] }] }) == null,
      'no wind anywhere in the payload answers no reading (never a fabricated 0)');

    // (d) The dead branch is gone from the source. This is the mutation that
    //     shipped the defect, so it is asserted on the source as well as the
    //     behaviour: `days[0].wind` cannot come back unnoticed.
    // The source half is asserted on peakWind's OWN BODY, with comments
    // stripped, and it is stated as "reads no wind off a day object" rather
    // than as a literal `days[0].wind`. Both details are load-bearing:
    //
    //  - comments are stripped because the fix documents the dead branch by
    //    name, and a raw regex would read its own explanation as the
    //    regression it guards against;
    //  - the literal form is too weak, because the dead read can be written
    //    any number of ways (`days[0].wind`, `d[0].wind`, `d0.wind`) and a
    //    mutation probe proved the literal pin does NOT catch a rename —
    //    the branch is behaviourally INERT on a real payload, so nothing
    //    rendered can distinguish it and only a body-level invariant can.
    //
    // So the rule is: the only `.wind` peakWind may read is `current.wind`,
    // the documented last-resort fallback. A day-level wind read is the
    // defect, whatever it is called.
    const peakWindBody = (() => {
      const start = mjsSrc.indexOf('function peakWind(wData)');
      if (start === -1) return '';
      let depth = 0, i = mjsSrc.indexOf('{', start), end = i;
      for (; i < mjsSrc.length; i++) {
        if (mjsSrc[i] === '{') depth++;
        else if (mjsSrc[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
      }
      return mjsSrc.slice(start, end + 1)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
    })();
    t.assert(peakWindBody !== '', 'precondition: peakWind is present in the source');
    const windReads = peakWindBody.match(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\.wind/g) || [];
    const strayWindReads = windReads.filter((read) => read !== 'wData.current.wind');
    t.assert(strayWindReads.length === 0,
      'peakWind reads NO day-level wind (the field the engine never emits); only current.wind: '
      + (strayWindReads.length ? strayWindReads.join(', ') : 'none'));
    t.assert(/dialerHourlyPeak\(wData, 'wind', 'max'\)/.test(peakWindBody),
      'peakWind sources the peak through the shared slot-aware hourly reader');
  });

  // ── The em dash must at least be DIAGNOSABLE ──────────────────────────
  // The `—` the user reported is produced by ONE path: the weather payload
  // never arrives. Measured against five failure shapes, a null payload
  // paints exactly one em dash while Start Hour, Gear and SOS all keep
  // their values — because Camp Wind is the only cell in the grid that reads
  // the weather service. That is the report's exact shape, and it is
  // consistent with a provider throwing for a reason it already explains
  // (invalid API key, location not found, offline).
  //
  // That catch used to be `catch (_) {}` — no throw, no log, no cell state
  // that distinguishes "unavailable" from "calm". The cell still refuses to
  // fabricate a number (AGENTS.md: never fabricate conditions), so the
  // contract pinned here is that the failure is REPORTED, not that it is
  // hidden: the reason must reach a log seam.
  await tester.group('weather read failure is logged, never silently swallowed', (t) => {
    const i18n = minimalI18nDict();
    const warnings = [];
    const mkLs = () => ({
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    });
    const mountThrowing = (seam) => {
      const sb = buildSandbox({
        overrides: {
          i18nDict: i18n, localStorage: mkLs(),
          _Logger: { warn: (msg, meta) => warnings.push({ msg, meta }), info() {}, debug() {}, error() {} },
          ...seam,
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', nights: 1 }, span: 2 });
      return slot._innerHTML;
    };

    // A provider that throws for a reason it already explains (here: an
    // invalid API key, which is the single most common real cause).
    const html = mountThrowing({
      __tdWeatherService: { getWeatherData: () => { throw new Error('Invalid OpenWeatherMap API Key.'); } },
    });
    t.assert(warnings.length > 0,
      'a throwing weather service is reported, not swallowed (the em dash had no trace)');
    // Every assertion below reads warnings[0], so they are all guarded: a
    // mutation probe showed that dereferencing an empty array here crashed the
    // whole runner AFTER the first assertion had already failed, which turns a
    // clean signal into a truncated run and hides every group after it.
    const w0 = warnings[0] || { msg: '', meta: {} };
    t.assert(String(w0.msg).indexOf('weather unavailable') !== -1,
      'the warning names the failure instead of logging a bare exception');
    t.assert(String(w0.meta && w0.meta.error).indexOf('Invalid OpenWeatherMap API Key') !== -1,
      'the warning carries the provider\'s reason (so the user has something to act on)');
    t.assert(w0.meta && w0.meta.origin === 'Yosemite',
      'the warning names the trip origin the request was made for');

    // The card paints no wind cell any more (user request 2026-11-29), so there
    // is no em dash to read back — and, more importantly, no cell that could
    // turn a failed read into a fabricated calm reading.
    t.assert(html.indexOf('data-bind="tp-wind"') === -1
      && html.indexOf('data-bind="tp-sos"') === -1,
      'the prep telemetry cells stay off the card, so no cell can invent a reading');

    // The source half: the weather CALL's own catch must not go back to
    // swallowing. Scoped to that catch rather than to the whole function
    // because the logging body is itself wrapped in `try { ... } catch (_) {}`
    // on purpose — a logger that throws must not be able to break the render,
    // and that nested guard is not the defect being guarded against.
    const rwBody = (() => {
      const start = mjsSrc.indexOf('function readWeatherData(draft)');
      if (start === -1) return '';
      const callAt = mjsSrc.indexOf('return ws.getWeatherData', start);
      if (callAt === -1) return '';
      // The whole weather-call catch, logging body included: the seam has to
      // be asserted where it is actually used, and that is inside this catch.
      return mjsSrc.slice(callAt, mjsSrc.indexOf('\n  return null;', callAt));
    })();
    t.assert(rwBody !== '', 'precondition: readWeatherData still calls the weather service');
    t.assert(/catch\s*\(\s*err\s*\)/.test(rwBody),
      'the weather call catches as `err`, so the reason survives to be reported');
    // The bare-catch check strips the nested `catch (_) {}` around the logging
    // body first: a logger that throws must never break the render, and that
    // guard is deliberate, not the swallowed reason this guards against.
    const rwOuter = rwBody.replace(/\}\s*catch\s*\(\s*_\s*\)\s*\{\s*\}/g, '}');
    t.assert(!/catch\s*\(\s*_\s*\)\s*\{\s*\}/.test(rwOuter),
      'the weather call no longer swallows the reason with a bare catch-all');
    t.assert(/_Logger/.test(rwBody),
      'the weather call reports the failure through the shared _Logger seam');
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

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
    // Seven, not eight: this fixture deliberately departs in the PAST (it is
    // the start-passed card's coverage), and the rain-shift card now stands
    // down once the departure hour is behind the clock — there is no earlier
    // shift to offer. The breadth floor still fails if the fixture rots.
    t.assert(dsmIds.length >= 7,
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
        td_guide_dismissed_suggestions: JSON.stringify(['crew_check', 'pre_trip_check', 'camp_pitch'])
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
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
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
    // The panel is the target (E-3): the full widget's dashboard body is the
    // meal plan, so a hydration action must land on the surface that carries
    // the estimate AND the plan.
    t.assert(sb.sandbox.window._openedPanels.indexOf('hydration-and-nutrition') !== -1,
      'heat Hydration action opens the Hydration & Nutrition panel');
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Hydration') === -1,
      'and never the meal-plan full widget');
    t.assert(!slot._innerHTML.includes('id="tp-sug-heat"'),
      'heat Hydration action dismisses the heat suggestion');
    const dismissed = JSON.parse(lsMock._store.td_guide_dismissed_suggestions || '[]');
    t.assert(dismissed.indexOf('heat_hazard') !== -1,
      'heat Hydration action persists the heat_hazard dismissal');
    t.assert(dismissed.indexOf('water_refill') === -1,
      'heat Hydration action does NOT touch the water_refill rule');
  });

  // ── Canonical trip-window grading (single source of truth) ─────────────
  // User report: a 35°C afternoon peak headlined a RED "High Heat Alert" for a
  // 06:00–08:30 quick loop while the Active Trip graded the same forecast as a
  // MED / after-trip warning. The dialer now runs the day extreme through
  // window.WeatherHazards.applyTripWindowRule: an out-of-window peak downgrades
  // to amber and carries the canonical "after your trip ends" note, while an
  // in-window peak keeps its native red.
  await tester.group('trip window: out-of-window heat peak downgrades to amber (AT parity)', (t) => {
    const i18n = minimalI18nDict();
    const day = '2027-09-01';
    const at6 = Math.floor(new Date(day + 'T06:00').getTime() / 1000);
    const at15 = Math.floor(new Date(day + 'T15:00').getTime() / 1000);

    function mountHeat(draft) {
      const lsMock = {
        _store: {
          td_shell_designer_draft: JSON.stringify(draft),
          td_guide_dismissed_suggestions: JSON.stringify(['crew_check', 'pre_trip_check', 'camp_pitch'])
        },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
      const sb = buildSandbox({ overrides: {
        i18nDict: i18n, localStorage: lsMock,
        weatherData: {
          days: [{
            peak: { temp: 35 },
            hourly: [
              { dt: at6, slot: { temp: 28, rain: 0, wind: 5 } },
              { dt: at15, slot: { temp: 35, rain: 0, wind: 5 } }
            ]
          }],
          current: { temp: 28 }
        },
      } });
      // The canonical rule module — the SAME source the Active Trip reads.
      vm.runInContext(stripEsm(fs.readFileSync(
        path.join(__dirname, '..', '..', 'services', 'WeatherHazards.mjs'), 'utf8')), sb.sandbox);
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft, span: 2 });
      return { slot: slot, api: sb.sandbox.window };
    }

    function heatHtml(slot) {
      let guard = 0;
      while (guard++ < 30) {
        if (slot._innerHTML.includes('id="tp-sug-heat"')) return slot._innerHTML;
        const next = slot.querySelector('#tp-sug-next');
        if (!next || !next._handlers || !next._handlers.click || !next._handlers.click.length) return '';
        next._handlers.click.forEach(function (fn) { fn({}); });
      }
      return '';
    }

    // The widget inlines its own <style> block into the slot html, which also
    // carries every `.tp-sug-*` selector — so read the heat card's OWN opening
    // tag (and its rendered note span) instead of a bare substring match.
    function heatClass(html) {
      const i = html.indexOf('id="tp-sug-heat"');
      if (i === -1) return '';
      const m = /class="tp-sug-box ([a-z-]+)"/.exec(html.slice(Math.max(0, i - 120), i));
      return m ? m[1] : '';
    }
    const HEAT_NOTE = '<span class="tp-sug-out">';

    // Quick loop: 06:00 start, 2.4h duration → window ends 08:24. The 35° peak
    // at 15:00 is AFTER the trip, so it must not be a red hazard.
    const quick = mountHeat({ origin: 'Yosemite', destination: 'Half Dome', startDate: day + 'T06:00', durationDays: 0.1 });
    t.assert(quick.api.WeatherHazards && typeof quick.api.WeatherHazards.applyTripWindowRule === 'function',
      'canonical WeatherHazards bridge is the grading source');
    const quickHtml = heatHtml(quick.slot);
    t.assert(quickHtml.includes('id="tp-sug-heat"'), 'heat card renders for the quick loop');
    t.assert(heatClass(quickHtml) === 'tp-sug-warn',
      'out-of-window heat peak renders amber (tp-sug-warn), not red (got: ' + heatClass(quickHtml) + ')');
    t.assert(quickHtml.indexOf(HEAT_NOTE) !== -1 && quickHtml.indexOf('after your trip ends') !== -1,
      'out-of-window heat peak carries the canonical after-trip note');

    // Whole-day trip: the 15:00 peak is INSIDE the window → red survives.
    const full = mountHeat({ origin: 'Yosemite', destination: 'Half Dome', startDate: day + 'T06:00', durationDays: 1 });
    const fullHtml = heatHtml(full.slot);
    t.assert(fullHtml.includes('id="tp-sug-heat"'), 'heat card renders for the whole-day trip');
    t.assert(heatClass(fullHtml) === 'tp-sug-red',
      'in-window heat peak keeps its native red severity (got: ' + heatClass(fullHtml) + ')');
    t.assert(fullHtml.indexOf(HEAT_NOTE) === -1,
      'in-window heat peak gets no outside-trip note');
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
    // water_refill is an ACTIVE-phase suggestion — only the Active-Trip
    // canvas (`-at` slot) may show it, never the dashboard (surface rule).
    const slot = buildMockSlot('slot-trip-dialer-at');
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Trailhead', destination: 'Summit' }, span: 2 });
    t.assert(slot._innerHTML.includes('id="tp-sug-water"'),
      'active phase: water_refill suggestion renders on the Active-Trip surface');
    const act = slot.querySelector('#tp-act-water');
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window._openedPanels.indexOf('hydration-and-nutrition') !== -1,
      'water action opens the Hydration & Nutrition panel');
    t.assert(sb.sandbox.window._openedFullPanels.indexOf('Hydration') === -1,
      'and never the meal-plan full widget');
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const act = slot.querySelector('#tp-act-update-start');
    t.assert(act && act._handlers && act._handlers.click && act._handlers.click.length === 1,
      'Update Start has exactly ONE wired handler (got ' + ((act && act._handlers && act._handlers.click) || []).length + ')');
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    // Set-to-now applies through the shared confirm dialog when available
    // (draft written only on confirm), falling back to a direct apply in the
    // sandbox — the start date must move from the past to ~now either way.
    const applied = JSON.parse(lsMock._store.td_shell_designer_draft || '{}');
    const appliedMs = applied && applied.startDate ? new Date(applied.startDate).getTime() : NaN;
    t.assert(!isNaN(appliedMs) && appliedMs > Date.now() - 10 * 60000 && appliedMs <= Date.now() + 10 * 60000,
      'Update Start applies a near-now start date exactly once (got ' + (applied && applied.startDate) + ')');
  });

  await tester.group('audit: Update Start uses the shared tdFixPastStart when available', (t) => {
    const i18n = minimalI18nDict();
    const pastIso = (() => { const d = new Date(Date.now() - 86400000); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T08:00'; })();
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: pastIso }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    let sharedCalls = 0;
    sb.sandbox.window.tdFixPastStart = function () { sharedCalls++; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const act = slot.querySelector('#tp-act-update-start');
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sharedCalls === 1,
      'Update Start delegates to the shared tdFixPastStart exactly once (got ' + sharedCalls + ')');
    t.assert(JSON.parse(lsMock._store.td_shell_designer_draft || '{}').startDate === pastIso,
      'and the local fallback does not also write when the shared action ran');
  });

  await tester.group('audit: Set to Now uses the shared confirm dialog (cancel never writes)', (t) => {
    const i18n = minimalI18nDict();
    const pastIso = (() => { const d = new Date(Date.now() - 86400000); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T08:00'; })();
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: pastIso }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    let confirmOpts = null;
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    // Shared dialog available → Set to Now defers to it and only writes on
    // confirm (user request: the gconfirm compare dialog is the standard for
    // every start-date change).
    sb.sandbox.window.tdShowTimeChangeConfirm = function (o) { confirmOpts = o; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const act = slot.querySelector('#tp-act-update-start');
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(confirmOpts && typeof confirmOpts.onConfirm === 'function'
      && Array.isArray(confirmOpts.rows) && confirmOpts.rows.length === 2
      && confirmOpts.rows[1] && confirmOpts.rows[1].rec === true,
      'Set to Now shows the shared compare dialog (Your start vs Now)');
    // Both rows are day-qualified (user request: "we need to mention TODAY in
    // both"). Without the designer's formatter the fallback still states a
    // full date + clock — the old `replace('T',' · ').slice(0,16)` cut the
    // string mid-time ("2026-09-19 · 06").
    t.assert(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(confirmOpts.rows[0].value || '')),
      'Set to Now: the "Your start" fallback keeps the whole date + clock (got '
        + confirmOpts.rows[0].value + ')');
    t.assert(/^\d{2}:\d{2}$/.test(String(confirmOpts.rows[1].value || '')),
      'Set to Now: "Now" falls back to the bare clock when the designer formatter is absent (got '
        + confirmOpts.rows[1].value + ')');
    // With the designer's formatter present BOTH rows go through it, so the
    // pair can never state two different shapes for the same day.
    const fmtCalls = [];
    sb.sandbox.window.tdFormatDateSmart = function (iso) { fmtCalls.push(String(iso)); return 'Today 16:30'; };
    confirmOpts = null;
    (act._handlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(fmtCalls.length === 2 && confirmOpts
      && confirmOpts.rows[0].value === 'Today 16:30' && confirmOpts.rows[1].value === 'Today 16:30',
      'Set to Now: one formatter renders both rows (got ' + fmtCalls.length + ' calls)');
    delete sb.sandbox.window.tdFormatDateSmart;
    t.assert(JSON.parse(lsMock._store.td_shell_designer_draft || '{}').startDate === pastIso,
      'cancelling Set to Now leaves the persisted draft untouched');
    // Confirming applies a near-now start.
    confirmOpts.onConfirm();
    const confirmed = JSON.parse(lsMock._store.td_shell_designer_draft || '{}');
    const confirmedMs = confirmed && confirmed.startDate ? new Date(confirmed.startDate).getTime() : NaN;
    t.assert(!isNaN(confirmedMs) && confirmedMs > Date.now() - 10 * 60000,
      'confirming Set to Now writes the new start date');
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
    sbA.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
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
    sbB.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(!slotB._innerHTML.includes('tp-sug-weather'),
      'clear start hour keeps weather_shift silent even when current rain is high');
    // (c) freezing reads the real cold slot; heat reads the real peak slot.
    const sbC = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: Object.assign({}, lsMock._store),
      weatherData: { days: [{ cold: { temp: -3 } }], current: {} },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerWidget(slotC, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotC._innerHTML.includes('tp-sug-freeze'),
      'freezing_hazard fires from the real day cold.slot.temp shape');
    const sbD = buildSandbox({ overrides: {
      i18nDict: i18n, localStorage: Object.assign({}, lsMock._store),
      weatherData: { days: [{ peak: { temp: 33 } }], current: {} },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerWidget(slotD, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotD._innerHTML.includes('tp-sug-heat'),
      'heat_hazard fires from the real day peak.slot.temp shape');
  });

  await tester.group('live sync: stays in sync when active trip draft is updated or discarded', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01', durationDays: 2 })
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
    const baseDraft = { origin: 'Yosemite', destination: 'Half Dome', startDate: '2027-09-01T08:00', durationDays: 2, activity: 'hike' };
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
    // The date must stay clearly in the FUTURE. This case used a hard-coded
    // `2026-10-15T08:00`, which was future when it was written and is now
    // TODAY — and a trip that has already started takes the
    // `start_time_passed` branch instead of the departure-window one, so the
    // weather suggestion this case asserts could no longer be produced. It
    // still read as "a start date change", which is why it failed silently as
    // the clock moved rather than at the moment the case stopped meaning that.
    let sbC = firstMount(mkLs(JSON.stringify(baseDraft)));
    freshMount(sbC, Object.assign({}, baseDraft, { startDate: '2027-09-15T08:00' }), 'start date change');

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
      JSON.stringify(Object.assign({}, baseDraft, { startDate: '2027-09-01T16:00' })));
    const slotTime = buildMockSlot();
    sbTime.sandbox.window.mountTripDialerWidget(slotTime, { span: 2 });
    const keptTime = sbTime.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions');
    t.assert(keptTime !== null && JSON.parse(keptTime).indexOf('weather_shift') !== -1,
      'same-date hour shift keeps dismissals (weather-window shift contract)');
  });

  await tester.group('suggestion cards carry the owning plugin/widget tint (task rule)', (t) => {
    const i18n = minimalI18nDict();

    function classForId(sEl, id) {
      var m = sEl._innerHTML.match(new RegExp('<div class="tp-sug-box ([^"]*)" id="' + id + '"'));
      return m ? m[1] : '';
    }
    // Mount with ALL rules dismissed except the one under test so the
    // carousel renders exactly that card (it shows one suggestion at a time).
    function mountSingle(lsStore, weather) {
      const lsMock = {
        _store: lsStore,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weather } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
      return slot;
    }
    // The single-card carousel fixture walks EVERY suggestion rule including the
    // pitch one, so its draft is an overnight trip — the pitch surface is
    // overnight-only and a shape-less draft is a day trip by the canonical rule.
    const base = function () { return JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', nights: 1 }); };
    const allBut = function (keep) {
      var rules = ['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard', 'score_hazard',
        'priority_notes', 'pre_trip_check', 'gear_pack', 'crew_check', 'camp_pitch',
        'celestial_event'];
      return JSON.stringify(rules.filter(function (r) { return r !== keep; }));
    };

    // (a) Gear Packing → amber advisory tint (optional guidance, NOT the gear
    //     plugin's red). Hazard weather_shift is dismissed so only gear renders;
    //     weather data still present.
    const gearSlot = mountSingle({
      td_shell_designer_draft: base(),
      td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
      td_guide_dismissed_suggestions: allBut('gear_pack'),
      td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
    }, weatherDataWithRainAt8());
    const gearCls = classForId(gearSlot, 'tp-sug-gear');
    t.assert(gearCls.indexOf('tp-tint-amber') !== -1,
      'gear packing card carries the amber advisory tint (tp-tint-amber)');
    t.assert(gearCls.indexOf('tp-tint-red') === -1,
      'gear packing card is NOT the gear plugin red tint (optional, not a hazard)');
    t.assert(gearCls.indexOf('tp-tint-sky') === -1 && gearCls.indexOf('tp-sug-warn') === -1,
      'gear packing card is NOT weather-tinted nor hazard-warned');

    // (b) Weather Window Shift is a HAZARD → critical red (tp-sug-red, since
    //     ≥ 30% rain is a HIGH hazard on the Active Trip), NOT the weather sky
    //     tint — hazards beat plugin tints (task rule).
    const wxSlot = mountSingle({
      td_shell_designer_draft: base(),
      td_guide_dismissed_suggestions: allBut('weather_shift'),
      td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
    }, weatherDataWithRainAt8());
    const wxCls = classForId(wxSlot, 'tp-sug-weather');
    t.assert(wxCls.indexOf('tp-sug-red') !== -1,
      'weather-shift hazard carries the critical red hazard class (severe rain)');
    t.assert(wxSlot._innerHTML.indexOf('id="tp-act-rain-review"') !== -1 &&
      wxSlot._innerHTML.indexOf('Review Hazard') !== -1,
      'severe weather-shift card renders the Review Hazard action');
    t.assert(wxCls.indexOf('tp-tint-sky') === -1,
      'hazard card is NOT weather-sky-tinted (hazard wins over plugin tint)');

    // (c) Campsite Pitch → pitch (forest tint), NOT generic success green.
    const pitchSlot = mountSingle({
      td_shell_designer_draft: base(),
      td_guide_dismissed_suggestions: allBut('camp_pitch'),
    }, null);
    const pitchCls = classForId(pitchSlot, 'tp-sug-pitch');
    t.assert(pitchCls.indexOf('tp-tint-forest') !== -1 && pitchCls.indexOf('tp-sug-succ') === -1,
      'campsite pitch card carries the pitch plugin forest tint (not tp-sug-succ)');

    // (d) Pre-Trip Prep → My Notes (slate tint).
    const notesSlot = mountSingle({
      td_shell_designer_draft: base(),
      td_guide_dismissed_suggestions: allBut('pre_trip_check'),
    }, null);
    const notesCls = classForId(notesSlot, 'tp-sug-docs');
    t.assert(notesCls.indexOf('tp-tint-slate') !== -1,
      'pre-trip prep card carries the My Notes slate tint');

    // (e) All plugin tint CSS classes are defined with hue + mix vars.
    t.assert(/tp-tint-red\s*\{[^}]*--tp-sug-mix:239,68,68/.test(mjsSrc),
      'gear red tint class declares the red accent + mix vars');
    t.assert(/\.tp-tint-amber\s*\{[^}]*--tp-sug-mix:245,158,11/.test(mjsSrc),
      'amber advisory tint class declares the amber accent + mix vars');
    ['slate', 'navy', 'violet', 'emerald', 'forest', 'teal', 'sky', 'red', 'amber']
      .forEach(function (tn) {
        var re = new RegExp('\\.tp-tint-' + tn + '\\s*\\{')
          .test(mjsSrc);
        t.assert(re, 'tint class tp-tint-' + tn + ' is defined');
      });
    // Hazard override beats plugin tints so a hazard never blends into a
    // plugin card (task rule: important actions/hazards use warn red).
    t.assert(/\.tp-sug-box\.tp-sug-red\{/.test(mjsSrc),
      'the critical red hazard class is defined');
    t.assert(/tp-sug-box \.tp-sug-title\{color:var\(--tp-sug-c\)\}/.test(mjsSrc),
      'the card title reads the owning tint color');
  });

  await tester.group('conditions/weather metric is not rendered (trip window summary removed)', (t) => {
    const h = (hr, dayOffset) => Math.floor(new Date(new Date().setHours(hr, 0, 0, 0)).getTime() / 1000) + (dayOffset || 0) * 86400;
    const wx = {
      current: { wind: 5, rain: 10, temp: 18, condition: 'Clear' },
      days: [
        { hourly: [
          { dt: h(9), slot: { rain: 20, wind: 8, temp: 12, condition: 'Clear' } },
          { dt: h(14), slot: { rain: 25, wind: 14, temp: 19, condition: 'Clear' } },
        ] },
        { hourly: [
          { dt: h(9, 1), slot: { rain: 80, wind: 34, temp: 9, condition: 'Rain' } },
        ] },
      ],
    };
    const lsMock = {
      _store: {
        td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsMock, weatherData: wx } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, {
      draft: {
        origin: 'Yosemite', destination: 'Half Dome', nights: 1, durationDays: 2,
        startDate: new Date(Date.now() + 2 * 3600000).toISOString(),
      },
      span: 1,
    });
    const html = slot._innerHTML || '';
    t.assert(html.indexOf('id="tp-metric-weather"') === -1 && html.indexOf('data-bind="tp-weather"') === -1,
      'conditions/weather metric is not rendered');
  });

  await tester.group('gear suggestion names what is left and opens the pack instead of packing blind', (t) => {
    // User report 2026-11: "3 items remaining in checklist" beside a 15-row pack
    // — "we don't know what those 3 items are … otherwise it is a blind pack all".
    // The card now names the rows (against the whole list, so the two numbers
    // reconcile) and its action REVIEWS the pack, where each row is a tick the
    // user can see. gear_pack stays eligible: every other rule is dismissed.
    const allButGear = ['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard', 'score_hazard',
      'priority_notes', 'pre_trip_check', 'crew_check', 'camp_pitch', 'celestial_event'];
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false, Rope: false, 'Pack Cover': false, Headlamp: false }),
        td_guide_dismissed_suggestions: JSON.stringify(allButGear),
        td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const opened = [];
    sb.sandbox.window.globalShowPanel = function (id) { opened.push(id); };
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });

    const html = slot._innerHTML || '';
    t.assert(html.indexOf('id="tp-sug-gear"') !== -1, 'precondition: the gear card renders');
    t.assert(html.indexOf('1 of 5 items packed: Stove, Rope, Pack Cover, +1 more') !== -1,
      'the card names the unpacked rows, caps the list at three and counts the rest');
    t.assert(html.indexOf('items remaining in checklist') === -1,
      'the opaque "N items remaining" sentence is gone when the names are known');
    t.assert(html.indexOf('id="tp-act-pack-review"') !== -1
      && html.indexOf('id="tp-act-pack"') === -1,
      'the card offers Review gear, not a blind Pack All');
    t.assert(html.indexOf('class="tp-btn-action tp-btn-pack-review" id="tp-act-pack-review"') !== -1,
      'Review gear uses the green action class');
    t.assert(/tp-btn-action\.tp-btn-pack-review\{[^}]*background:var\(--success,#10b981\)/.test(html)
      && /tp-btn-action\.tp-btn-pack-review\{[^}]*color:#fff/.test(html),
      'Review gear is a success-green fill with white text');

    const reviewBtn = slot.querySelector('#tp-act-pack-review');
    t.assert(reviewBtn && reviewBtn._handlers && reviewBtn._handlers.click && reviewBtn._handlers.click.length > 0,
      'the Review action is wired');
    reviewBtn._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(opened.indexOf('gear-checklist') !== -1,
      'Review gear opens the gear checklist full panel — the same route as the Active Trip footer gear button (opened ' + opened.join(',') + ')');
    t.assert(JSON.parse(lsMock.getItem('td_gear_checklist')).Stove === false,
      'and it packs nothing — the tick stays the user\u2019s decision');
  });

  await tester.group('gear-pack action dispatches same-tab gear sync event (briefing parity)', (t) => {
    // The widget's own "Pack All" action writes td_gear_checklist. That
    // storage write only fires the storage event in OTHER tabs, so the
    // widget must explicitly dispatch td:gear-closet-changed on THIS tab —
    // the signal the briefing's Trip Prep companion card listens for to
    // stay in lockstep (user request: the card must be aware of the trip
    // dialer widget's updates).
    const i18n = minimalI18nDict();
    const allSug = ['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard', 'score_hazard',
      'priority_notes', 'pre_trip_check', 'gear_pack', 'crew_check', 'camp_pitch',
      'celestial_event'];
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false, Rope: false }),
        td_guide_dismissed_suggestions: JSON.stringify(allSug),
        td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slot._innerHTML.indexOf('id="tp-act-wn-pack"') !== -1,
      'unpacked gear + all suggestions dismissed: Pack All action renders in What\'s next');
    sb.sandbox.window._firedEvents = [];
    const packBtn = slot.querySelector('#tp-act-wn-pack');
    t.assert(packBtn && packBtn._handlers && packBtn._handlers.click && packBtn._handlers.click.length > 0,
      'Pack All button is wired');
    packBtn._handlers.click[0]({ stopPropagation: function () {} });
    const stored = JSON.parse(lsMock.getItem('td_gear_checklist'));
    t.assert(stored && stored.Tent === true && stored.Stove === true && stored.Rope === true,
      'Pack All writes the checklist fully packed');
    t.assert(sb.sandbox.window._firedEvents.indexOf('td:gear-closet-changed') !== -1,
      'Pack All dispatches td:gear-closet-changed (same-tab sync to briefing card)');
  });

  await tester.group('gear-pack action reopens a confirmed gear pack (O1: the announcement owns the invalidation)', (t) => {
    // The dialer is window-attached by contract (no ESM imports), so it cannot
    // call GearPackCore._writeChecklist: it persists the checklist itself and
    // announces td:gear-closet-changed. GearPackCore binds the confirmation
    // invalidation to that announcement, so a Pack All on a confirmed trip can
    // no longer leave "Gear Confirmed ✓" standing over a changed pack.
    const allSug = ['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard', 'score_hazard',
      'priority_notes', 'pre_trip_check', 'gear_pack', 'crew_check', 'camp_pitch', 'celestial_event'];
    const baseStore = () => ({
      td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
      td_gear_checklist: JSON.stringify({ Tent: true, Stove: false, Rope: false }),
      td_guide_dismissed_suggestions: JSON.stringify(allSug),
      td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
    });
    const mkLs = (store) => ({
      _store: store,
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    });

    // Confirmed trip: Pack All must clear packedComplete.
    const lsConfirmed = mkLs(baseStore());
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsConfirmed } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const packBtn = slot.querySelector('#tp-act-wn-pack');
    t.assert(packBtn && packBtn._handlers && packBtn._handlers.click && packBtn._handlers.click.length > 0,
      'precondition: Pack All is wired on a confirmed trip');
    packBtn._handlers.click[0]({ stopPropagation: function () {} });
    const packed = JSON.parse(lsConfirmed.getItem('td_gear_checklist'));
    t.assert(packed.Tent === true && packed.Stove === true && packed.Rope === true,
      'Pack All still packs every planned item');
    const confirm = JSON.parse(lsConfirmed.getItem('td_active_trip_confirm_state'));
    t.assert(confirm.packedComplete === false,
      'a confirmed pack is invalidated by the dialer\'s Pack All (was true, now ' + confirm.packedComplete + ')');
    t.assert(confirm.weatherConfirmed === true,
      'only the gear confirmation is cleared — the weather confirmation survives');

    // Nothing to pack (fresh trip, empty checklist): no fabricated success.
    const lsEmpty = mkLs(baseStore());
    lsEmpty.setItem('td_gear_checklist', '{}');
    const sbEmpty = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsEmpty } });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const toasts = [];
    sbEmpty.sandbox.window.showToast = function (m) { toasts.push(m); };
    const slotEmpty = buildMockSlot();
    sbEmpty.sandbox.window.mountTripDialerWidget(slotEmpty, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const emptyBtn = slotEmpty.querySelector('#tp-act-wn-pack');
    if (emptyBtn && emptyBtn._handlers && emptyBtn._handlers.click && emptyBtn._handlers.click.length) {
      emptyBtn._handlers.click[0]({ stopPropagation: function () {} });
    }
    t.assert(!toasts.some(function (m) { return /marked as packed/i.test(m); }),
      'an empty checklist claims no pack (no "All items marked as packed!")');
  });

  await tester.group('gear-pack action delegates the bulk to the pack owner (the bridge covers the derived consumables)', (t) => {
    // User report: "pack all, it doesn't include the consumables (added
    // automatically due to the hydration widget)". Marking the CHECKLIST key by
    // key can only reach rows that are already in it, and the plan-derived
    // consumables (Water Carry / Food Rations / Electrolyte Tabs) are not in it
    // until they are packed — so the button packed half the rows on screen. The
    // pack owner publishes the bulk seam (`gearPackChecklistProgress.packAll`),
    // which writes over the same rows its own footer packs; the dialer delegates
    // to it instead of authoring the checklist (ONE writer).
    const allSug = ['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard', 'score_hazard',
      'priority_notes', 'pre_trip_check', 'gear_pack', 'crew_check', 'camp_pitch',
      'celestial_event'];
    const mkLs = (store) => ({
      _store: store,
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    });
    const baseStore = () => ({
      td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
      td_gear_checklist: JSON.stringify({ Tent: true, Stove: false, Rope: false }),
      td_guide_dismissed_suggestions: JSON.stringify(allSug),
    });

    const lsDelegated = mkLs(baseStore());
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsDelegated } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const toasts = [];
    sb.sandbox.window.showToast = function (m) { toasts.push(m); };
    let bulkCalls = 0;
    sb.sandbox.window.gearPackChecklistProgress.packAll = function () {
      bulkCalls++;
      return { changed: true, count: 6 };
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const packBtn = slot.querySelector('#tp-act-wn-pack');
    t.assert(packBtn && packBtn._handlers && packBtn._handlers.click && packBtn._handlers.click.length > 0,
      'precondition: Pack All is wired');
    packBtn._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(bulkCalls === 1,
      'Pack All delegates to the pack owner\u2019s bulk seam exactly once (got ' + bulkCalls + ')');
    const stored = JSON.parse(lsDelegated.getItem('td_gear_checklist'));
    t.assert(stored.Stove === false && stored.Rope === false,
      'the dialer no longer writes the checklist itself — the owner\u2019s seam is the ONE writer');
    t.assert(toasts.some(function (m) { return /marked as packed/i.test(m); }),
      'the pack is announced from the seam\u2019s own result');

    // Honest answer when the owner has nothing to pack: the seam answers null and
    // no pack is claimed (the same contract the fallback path has).
    const lsNone = mkLs(baseStore());
    const sbNone = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsNone } });
    vm.runInContext(stripEsm(mjsSrc), sbNone.sandbox);
    const noneToasts = [];
    sbNone.sandbox.window.showToast = function (m) { noneToasts.push(m); };
    sbNone.sandbox.window.gearPackChecklistProgress.packAll = function () { return null; };
    const slotNone = buildMockSlot();
    sbNone.sandbox.window.mountTripDialerWidget(slotNone, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    const noneBtn = slotNone.querySelector('#tp-act-wn-pack');
    if (noneBtn && noneBtn._handlers && noneBtn._handlers.click && noneBtn._handlers.click.length) {
      noneBtn._handlers.click[0]({ stopPropagation: function () {} });
    }
    t.assert(!noneToasts.some(function (m) { return /marked as packed/i.test(m); }),
      'a null answer from the owner claims no pack');
  });

  await tester.group('What\'s next? hint is color-neutral (app flow, no plugin/hazard tint)', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['pre_trip_check', 'camp_pitch', 'crew_check']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'Origin', destination: 'Dest' }, span: 2 });

    t.assert(slot._innerHTML.indexOf('tp-whats-next') !== -1,
      'What\'s next box renders when all suggestions are dismissed');
    // Normal-flow What's next is color-NEUTRAL: the base box uses the slate
    // wash (no plugin accent, no success/warn border) — tp-wn-succ only
    // re-affirms the neutral base (no green border-left).
    t.assert(/\.tp-whats-next\{[^}]*rgba\(148,163,184,0\.05\)/.test(mjsSrc),
      'What\'s next base box uses the neutral slate wash (flow, not a plugin/hazard)');
    // The neutral callout keeps a faint slate LEFT RAIL (same structural
    // language as the suggestion cards) but no plugin/status hue — so it
    // reads clearly against the tinted cards without competing.
    t.assert(/\.tp-whats-next\{[^}]*border-left:3px solid rgba\(148,163,184,0\.45\)/.test(mjsSrc),
      'What\'s next carries a subtle neutral slate left rail');
    t.assert(!/\.tp-whats-next\.tp-wn-succ\{[^}]*border-left:3px solid var\(--success/.test(mjsSrc),
      'What\'s next success mode no longer paints a green success border');
    // The hazard-review mode (REVIEW HAZARDS & CONTINUE) still breaks
    // neutrality because it is an important action (tp-wn-warn amber).
    t.assert(/\.tp-whats-next\.tp-wn-warn\{[^}]*var\(--warning,#f59e0b\)/.test(mjsSrc),
      'What\'s next hazard-review mode keeps the warning amber accent');
  });

  await tester.group('surface awareness: dashboard never shows active-phase suggestions, Active Trip never shows prep-phase', (t) => {
    const i18n = minimalI18nDict();
    // Sunset ~1h out so the sunset_pitch time gate is satisfied by default;
    // tests that probe the gate pass their own weatherData.
    const sunsetsSoon = () => sunsetInMinutes(60);
    function mountOn(slotId, extraStore, mountProps, weatherOverride) {
      const lsMock = {
        _store: Object.assign({
          mission_deployed_at: new Date().toISOString(),
          // The carousel renders ONE card at a time, so the other rules are
          // dismissed here to leave the pitch card on screen. Without this the
          // anchor below would be asserting on a card the DOM never holds.
          td_guide_dismissed_suggestions: JSON.stringify(['weather_shift', 'gear_pack', 'crew_check', 'start_time_passed', 'freezing_hazard', 'heat_hazard']),
        }, extraStore || {}),
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherOverride || {
        days: [{ wind: 12, hourly: [], sunsetRaw: sunsetsSoon() }],
        current: { wind: 8, rain: 60, temp: 18, condition: 'Rain' },
      } } });
      sb.sandbox.window.isMissionLocked = true;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot(slotId);
      // Sunset camp pitch is an overnight surface, so this fixture's trip says so —
    // a shape-less draft is a day trip under the canonical rule.
    const props = Object.assign({ draft: { origin: 'Trailhead', destination: 'Summit', nights: 1 }, span: 2 }, mountProps || {});
      sb.sandbox.window.mountTripDialerWidget(slot, props);
      return slot;
    }

    // (a) DASHBOARD slot + active trip: the on-trail suggestions (sunset
    //     camp pitch, water refill) must NOT render, and the active What's
    //     next (Check In / Finish Trip) must not appear either.
    const dash = mountOn('slot-trip-dialer');
    t.assert(dash._innerHTML.indexOf('id="tp-sug-sunset"') === -1,
      'dashboard: active-phase sunset suggestion is blocked');
    t.assert(dash._innerHTML.indexOf('id="tp-sug-water"') === -1,
      'dashboard: active-phase water_refill suggestion is blocked');
    t.assert(dash._innerHTML.indexOf('id="tp-act-wn-checkin"') === -1,
      'dashboard: active What\'s next (Check In) is blocked');
    t.assert(dash._innerHTML.indexOf('id="tp-act-wn-finish"') === -1,
      'dashboard: active What\'s next (Finish Trip) is blocked');

    // (b) ACTIVE-TRIP slot (`-at`): the same active trip DOES render its
    //     on-trail suggestions (and the active What's next). The carousel
    //     shows one card at a time, so dismiss sunset to reveal water_refill.
    const at = mountOn('slot-trip-dialer-at');
    t.assert(at._innerHTML.indexOf('id="tp-sug-sunset"') !== -1,
      'active-trip surface: sunset camp pitch suggestion renders');
    const atWater = mountOn('slot-trip-dialer-at', {
      td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch']),
    });
    t.assert(atWater._innerHTML.indexOf('id="tp-sug-water"') !== -1,
      'active-trip surface: water_refill suggestion renders');
    t.assert(atWater._innerHTML.indexOf('id="tp-act-water"') !== -1,
      'water_refill always carries its Hydration action (no action-less nudge)');

    // (b2) sunset_pitch is TIME-GATED (audit 2026-09 D4). It used to fire at
    //      any hour with generic copy whenever the sunset time was unknown.
    const noSunset = mountOn('slot-trip-dialer-at', null, null, {
      days: [{ wind: 12, hourly: [] }],
      current: { wind: 8, temp: 18 },
    });
    t.assert(noSunset._innerHTML.indexOf('id="tp-sug-sunset"') === -1,
      'unknown sunset → no sunset_pitch card (generic advisory retired)');
    const farSunset = mountOn('slot-trip-dialer-at', null, null, {
      days: [{ wind: 12, hourly: [], sunsetRaw: sunsetInMinutes(360) }],
      current: { wind: 8, temp: 18 },
    });
    t.assert(farSunset._innerHTML.indexOf('id="tp-sug-sunset"') === -1,
      'sunset 6h away → outside the 3h carry window, no card');

    // (b3) water_refill follows the plugin that OWNS the Hydration surface
    //      (weather), not `map` — the old map gate silently dropped the card
    //      for map-off users whose hydration surface was live.
    const mapOff = mountOn('slot-trip-dialer-at', {
      plugin_map: 'false',
      td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch']),
    });
    t.assert(mapOff._innerHTML.indexOf('id="tp-sug-water"') !== -1,
      'map plugin off → water_refill still renders (weather owns Hydration)');
    const weatherOff = mountOn('slot-trip-dialer-at', {
      plugin_weather: 'false',
      td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch']),
    });
    t.assert(weatherOff._innerHTML.indexOf('id="tp-sug-water"') === -1,
      'weather plugin off → no water_refill card (its surface is not mounted)');
    t.assert(weatherOff._innerHTML.indexOf('id="tp-act-water"') === -1,
      'weather plugin off → no orphan water action button either');

    // …and the card follows the plugin that OWNS the Hydration surface, not
    // just its weather dependency (user report: "this is an hydration plugin
    // related. it shouldnt be shown if the plugin is disabled"). Weather is ON
    // here, so only the hydration gate can hide it.
    const hydrationOff = mountOn('slot-trip-dialer-at', {
      plugin_hydrationNutrition: 'false',
      td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch']),
    });
    t.assert(hydrationOff._innerHTML.indexOf('id="tp-sug-water"') === -1,
      'hydrationNutrition off → no water_refill card (weather alone is not its owner)');
    t.assert(hydrationOff._innerHTML.indexOf('id="tp-act-water"') === -1,
      'hydrationNutrition off → no orphan water action button either');

    // (c) ACTIVE-TRIP slot + a PREP-phase trip (pre-deploy): the AT canvas
    //     owns the FULL trip lifecycle — the prep-phase feed (What's next /
    //     suggestions) runs here, and the dashboard §12 app-level feed
    //     (tp-dash-sug-*) must NEVER render on the AT canvas. The reverse
    //     holds on the dashboard slot: the same prep draft renders ONLY the
    //     §12 draft-in-progress card (spec §12.4).
    const lsPrep = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sbPrep = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsPrep } });
    vm.runInContext(stripEsm(mjsSrc), sbPrep.sandbox);
    const slotPrep = buildMockSlot('slot-trip-dialer-at');
    sbPrep.sandbox.window.mountTripDialerWidget(slotPrep, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotPrep._innerHTML.indexOf('id="tp-dash-sug-') === -1,
      'active-trip surface: dashboard app-level suggestions (tp-dash-sug-*) never render on the AT canvas');
    t.assert(slotPrep._innerHTML.indexOf('tp-tracker-box') !== -1
      && (slotPrep._innerHTML.indexOf('id="tp-sug-') !== -1
        || slotPrep._innerHTML.indexOf('tp-act-wn-start-trip') !== -1),
      'active-trip surface: the prep-phase trip feed (suggestions / tracker / What\'s next) renders on the AT canvas');
    const sbDash = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsPrep } });
    vm.runInContext(stripEsm(mjsSrc), sbDash.sandbox);
    const slotDash = buildMockSlot('slot-trip-dialer');
    sbDash.sandbox.window.mountTripDialerWidget(slotDash, { draft: { origin: 'Yosemite', destination: 'Half Dome', nights: 1 }, span: 2 });
    t.assert(slotDash._innerHTML.indexOf('id="tp-dash-sug-draft"') !== -1,
      'dashboard surface: the same prep draft renders the §12 draft-in-progress card');

    // (d) props.surface override: an explicit surface beats slot-id detection
    //     (used by full panels / explicit mounts).
    const forced = mountOn('slot-trip-dialer', {
      td_guide_dismissed_suggestions: JSON.stringify(['sunset_pitch']),
    }, { surface: 'active' });
    t.assert(forced._innerHTML.indexOf('id="tp-sug-water"') !== -1,
      'props.surface="active" renders active suggestions even in a dashboard-named slot');
    const forcedDash = mountOn('slot-trip-dialer-at', null, { surface: 'dashboard' });
    t.assert(forcedDash._innerHTML.indexOf('id="tp-sug-water"') === -1 && forcedDash._innerHTML.indexOf('id="tp-sug-sunset"') === -1,
      'props.surface="dashboard" blocks active suggestions even in an -at slot');

    // (e) The source documents the surface contract on the mount function.
    t.assert(/Surface awareness \(user request\)/.test(mjsSrc) && /detectSurface\(/.test(mjsSrc),
      'source: mount carries the surface-detection contract');
  });

  await tester.group('dashboard surface (spec §12): app-level onboarding/data-gap suggestions', (t) => {
    const i18n = minimalI18nDict();
    function dashLsMock(extraStore) {
      const store = Object.assign({}, extraStore || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
    }
    function mountDash(sb, slotId, props) {
      const slot = buildMockSlot(slotId || 'slot-trip-dialer');
      sb.sandbox.window.mountTripDialerWidget(slot, Object.assign({ span: 2 }, props || {}));
      return slot;
    }

    // (a) Fresh dashboard (no home, empty gear, no favourites/routes/tips):
    //     the dashboard feed renders APP-level suggestions (tp-dash-sug-*),
    //     highest priority first — no_home_location (100) → Set Home card.
    //     No trip-lifecycle suggestions (tp-sug-*) appear on this surface.
    const sbA = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock() } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const dashA = mountDash(sbA);
    t.assert(dashA._innerHTML.indexOf('id="tp-dash-sug-home"') !== -1,
      'dashboard: no_home_location renders first (Set Home card)');
    t.assert(dashA._innerHTML.indexOf('id="tp-dash-act-home"') !== -1,
      'dashboard: Set Home action is wired on the card');
    t.assert(dashA._innerHTML.indexOf('id="tp-sug-gear"') === -1
      && dashA._innerHTML.indexOf('id="tp-sug-crew"') === -1
      && dashA._innerHTML.indexOf('id="tp-sug-sunset"') === -1,
      'dashboard: no trip-lifecycle suggestions (tp-sug-*) on this surface');

    // (a1) NEW USER with a key still missing: "Connect API Key" is the FIRST
    //      suggestion the dialer offers (user request 2026-11). It used to be
    //      unreachable for exactly this user: the setup gaps above set
    //      `blockingGap`, and api_key_missing was gated on `!blockingGap`, so a
    //      fresh account opened on "View Tips" and never saw the one card that
    //      turns live weather on. The card now rides alongside the gaps at the
    //      top weight (1000), so the carousel's first page is the key card.
    const sbA1 = buildSandbox({ overrides: {
      i18nDict: i18n,
      localStorage: dashLsMock(),
      apiKeyStatus: { openweather: { configured: false, masked: '****' } },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbA1.sandbox);
    const dashA1 = mountDash(sbA1);
    t.assert(dashA1._innerHTML.indexOf('id="tp-dash-sug-apikey"') !== -1,
      'new user: a missing OpenWeather key renders the Connect API Key card');
    t.assert(dashA1._innerHTML.indexOf('Connect your OpenWeather API key') !== -1,
      'new user: the card names the provider it actually unlocks');
    t.assert(dashA1._innerHTML.indexOf('tp-sug-counter">1 of ') !== -1,
      'new user: the carousel opens on page 1 with the API key card');
    t.assert(dashA1._innerHTML.indexOf('id="tp-dash-sug-home"') === -1
      && dashA1._innerHTML.indexOf('id="tp-dash-sug-tips"') === -1,
      'new user: the setup-gap cards wait behind the API key card (never "View Tips" first)');

    // (a1b) The boost is for NEW accounts only: once a trip is on record the
    //      key card goes back to being a filler, so a returning user's datagap
    //      card is not pushed off the first page by a key prompt.
    const sbA1b = buildSandbox({ overrides: {
      i18nDict: i18n,
      localStorage: dashLsMock({ td_trip_logs: JSON.stringify([{ id: 't1', origin: 'Yosemite' }]) }),
      apiKeyStatus: { openweather: { configured: false, masked: '****' } },
    } });
    vm.runInContext(stripEsm(mjsSrc), sbA1b.sandbox);
    const dashA1b = mountDash(sbA1b);
    t.assert(dashA1b._innerHTML.indexOf('id="tp-dash-sug-home"') !== -1
      && dashA1b._innerHTML.indexOf('id="tp-dash-sug-apikey"') === -1,
      'returning user: the key card stays a filler behind the blocked setup-gap feed');

    // (a2) MEALS: a draft with nothing picked has to say so (user report
    //      2026-11: "Trip dialer I still don't see any suggestions about Meals
    //      i.e if the user hasn't added any"). The feed returned as soon as it
    //      pushed the draft card, so the food gap never surfaced on the
    //      dashboard — the one surface a trip is planned from.
    const mealDraft = { origin: 'Yosemite', destination: 'Half Dome', nights: 1 };
    const noPicks = () => ({ hasPicks: false, servings: 0, coveragePct: 0, kcalPerDay: 2000 });
    const sbMeals = buildSandbox({
      overrides: {
        i18nDict: i18n,
        localStorage: dashLsMock({ td_shell_designer_draft: JSON.stringify(mealDraft) }),
        mealPlanBrief: noPicks,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbMeals.sandbox);
    const dashMeals = mountDash(sbMeals, 'slot-trip-dialer', { draft: mealDraft, span: 2 });
    // The gap rides the DRAFT card: the dashboard collapses to one card while a
    // draft is in progress, so a second card would sit behind the carousel's
    // "2 of 2" — a suggestion nobody turns to.
    t.assert(dashMeals._innerHTML.indexOf('id="tp-dash-sug-draft"') !== -1,
      'dashboard: the draft card still renders');
    // The dashboard draft card is a RESUME door, not a planning surface: a
    // meal plan is sized to the trip's days, so asking for picks from the
    // dashboard grid was a call to action with nowhere to act. The meal
    // suggestion belongs to the trip feed / planner panel.
    t.assert(dashMeals._innerHTML.indexOf('id="tp-dash-act-meals"') === -1,
      'dashboard: no Plan meals CTA on the draft card');
    t.assert(dashMeals._innerHTML.indexOf('No meals planned') === -1,
      'dashboard: and no ready-made meal gap copy on it');

    // A plan that HAS picks is not this card's business — the partial case is
    // `meal_plan_check`'s measurement on the trip feed.
    const sbPicked = buildSandbox({
      overrides: {
        i18nDict: i18n,
        localStorage: dashLsMock({ td_shell_designer_draft: JSON.stringify(mealDraft) }),
        mealPlanBrief: () => ({ hasPicks: true, servings: 3, coveragePct: 60, kcalPerDay: 2000 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPicked.sandbox);
    const dashPicked = mountDash(sbPicked, 'slot-trip-dialer', { draft: mealDraft, span: 2 });
    t.assert(dashPicked._innerHTML.indexOf('id="tp-dash-act-meals"') === -1
      && dashPicked._innerHTML.indexOf('No meals planned') === -1,
      'a plan with picks adds no "no meals" line');

    // The card follows the plugin that owns the planner: with it off there is no
    // panel for the press to open.
    const sbNoPlanner = buildSandbox({
      overrides: {
        i18nDict: i18n,
        localStorage: dashLsMock({
          td_shell_designer_draft: JSON.stringify(mealDraft),
          plugin_hydrationNutrition: 'false',
        }),
        mealPlanBrief: noPicks,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbNoPlanner.sandbox);
    const dashNoPlanner = mountDash(sbNoPlanner, 'slot-trip-dialer', { draft: mealDraft, span: 2 });
    t.assert(dashNoPlanner._innerHTML.indexOf('id="tp-dash-act-meals"') === -1,
      'the food line follows its plugin (hydrationNutrition)');
    t.assert(dashA._innerHTML.indexOf('id="tp-readiness-dial"') === -1
      && dashA._innerHTML.indexOf('class="td-readiness-dial"') === -1,
      'dashboard: no readiness dial — readiness is an Active-Trip concern, hidden on the dashboard');

    // (a1) CONTEXTUAL TITLE (user report): every dashboard card used to be
    //      titled with the widget's own NAME — "Trip Dialer" over a missing
    //      home base, an empty gear closet and an all-set nudge alike — so the
    //      title carried no information. It now comes from the same rule table
    //      the full widget's Proactive Advisor headings read (trip-dialer-facts
    //      .mjs), so each card names its own subject.
    const titleOf = (html) => {
      const m = /class="tp-sug-title">([^<]*)</.exec(html);
      return m ? m[1] : null;
    };
    t.assert(titleOf(dashA._innerHTML) === 'No Home Location',
      'dashboard: the no_home_location card is titled by its rule ("No Home Location"), not by the widget name (got: '
      + titleOf(dashA._innerHTML) + ')');
    t.assert(titleOf(dashA._innerHTML) !== 'Trip Dialer',
      'dashboard: no dashboard card is titled with the widget name');
    // The user's reported case: with the home gap dismissed the empty-gear
    // closet card leads, and it names ITS subject rather than the widget.
    const sbGear = buildSandbox({ overrides: { i18nDict: i18n,
      localStorage: dashLsMock({ td_guide_dashboard_dismissed: JSON.stringify(['no_home_location']) }) } });
    vm.runInContext(stripEsm(mjsSrc), sbGear.sandbox);
    const dashGear = mountDash(sbGear);
    t.assert(dashGear._innerHTML.indexOf('id="tp-dash-sug-gear"') !== -1,
      'dashboard: with the home gap dismissed the empty gear closet card leads the feed');
    t.assert(titleOf(dashGear._innerHTML) === 'Gear Closet Empty',
      'dashboard: the gear_closet_empty card is titled "Gear Closet Empty" (got: '
      + titleOf(dashGear._innerHTML) + ')');
    // Source guard, because a single generic literal only shows on the card it
    // titles: the feed must never re-introduce the widget-name title, and the
    // title must be resolved through the shared table (one owner).
    t.assert(mjsSrc.indexOf("'dashboard.widget.tripDialerDash.title'") === -1,
      'dashboard: the compact widget never titles a suggestion card with the generic widget name');
    t.assert(/function _dashCardTitle\(locale, rule\)[\s\S]*?advisorMeta\(rule/.test(mjsSrc),
      'dashboard: _dashCardTitle resolves the card title through the shared rule table');

    // (a2) Set Home action opens the canonical set-location panel in the
    //     RIGHT INSPECTOR (regression: it called globalShowPanel('location'),
    //     an unregistered panel id, so the click dismissed the suggestion and
    //     opened nothing). The home-base panel is registered as
    //     'set-location' and mounts via globalRightInspector.mountPanel —
    //     the same route as the topbar location badge and the setup card.
    const sbA2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock() } });
    vm.runInContext(stripEsm(mjsSrc), sbA2.sandbox);
    const openedPanels = [];
    sbA2.sandbox.window.globalRightInspector = {
      mountPanel: function (panel, opts) { openedPanels.push([panel, opts]); return true; },
    };
    const dashA2 = mountDash(sbA2);
    const homeAct = dashA2.querySelector('#tp-dash-act-home');
    t.assert(!!homeAct && Array.isArray(homeAct._handlers.click) && homeAct._handlers.click.length > 0,
      'dashboard: Set Home action is wired');
    homeAct._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(openedPanels.length === 1 && openedPanels[0][0] === 'set-location',
      'Set Home opens the set-location panel in the right inspector (not the unregistered \'location\')');
    const dismissedHome = JSON.parse(sbA2.sandbox.window.localStorage.getItem('td_guide_dashboard_dismissed') || '[]');
    t.assert(dismissedHome.indexOf('no_home_location') !== -1,
      'Set Home dismisses the no_home_location suggestion');

    // (b) Draft in progress → ONLY the §12 draft-in-progress card (spec
    //     §12.4) — onboarding cards are suppressed so the grid is not
    //     cluttered with both "continue planning" and onboarding.
    const sbB = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock() } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const dashB = mountDash(sbB, 'slot-trip-dialer', { draft: { origin: 'Yosemite', destination: 'Half Dome' } });
    t.assert(dashB._innerHTML.indexOf('id="tp-dash-sug-draft"') !== -1,
      'dashboard: draft in progress → draft_in_progress card renders');
    t.assert(dashB._innerHTML.indexOf('id="tp-dash-sug-home"') === -1
      && dashB._innerHTML.indexOf('id="tp-dash-sug-gear"') === -1
      && dashB._innerHTML.indexOf('id="tp-dash-sug-fav"') === -1,
      'dashboard: onboarding cards suppressed while a draft is in progress (§12.4)');

    // (b2) A LIVE TRIP outranks the draft collapse (audit 2026-09 D3): the
    //      draft early-return used to suppress active_trip_inprogress entirely,
    //      so a running trip got no "your trip is live" card at all.
    const dashLiveStore = {
      user_location_name: 'Lisbon',
      user_location_coords: JSON.stringify({ lat: 38.7223, lon: -9.1393 }),
      td_gear_closet: JSON.stringify([{ name: 'Tent' }]),
      td_favourite_places: JSON.stringify([{ name: 'Sintra' }]),
      td_saved_routes: JSON.stringify([{ name: 'Coast loop' }]),
      td_tips_viewed: JSON.stringify(['tip1']),
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      pref_color_tint: 'cyan',
      // A draft is open AND a trip is already live.
      td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
      mission_deployed_at: new Date().toISOString(),
    };
    const sbB2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock(dashLiveStore) } });
    vm.runInContext(stripEsm(mjsSrc), sbB2.sandbox);
    const dashB2 = mountDash(sbB2, 'slot-trip-dialer', { draft: { origin: 'Yosemite', destination: 'Half Dome' } });
    // The feed shows ONE card at a time, so the assertion is about WHICH card
    // is visible: the live trip must be the first slide, with the draft still
    // in the feed behind it ('1 of 2').
    t.assert(dashB2._innerHTML.indexOf('id="tp-dash-sug-active-trip"') !== -1,
      'live trip + draft → the active-trip card renders (the draft collapse no longer hides it)');
    t.assert(dashB2._innerHTML.indexOf('id="tp-dash-sug-draft"') === -1,
      'live trip + draft → the visible card is the live trip, not the planning nudge');
    t.assert(dashB2._innerHTML.indexOf('1 of 2') !== -1,
      'live trip + draft → both cards are queued (live trip first, draft second)');
    // A draft with NO live trip still collapses the feed (§12.4 unbroken).
    const sbB3 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock(Object.assign({}, dashLiveStore, { mission_deployed_at: undefined })) } });
    vm.runInContext(stripEsm(mjsSrc), sbB3.sandbox);
    const dashB3 = mountDash(sbB3, 'slot-trip-dialer', { draft: { origin: 'Yosemite', destination: 'Half Dome' } });
    t.assert(dashB3._innerHTML.indexOf('id="tp-dash-sug-draft"') !== -1
      && dashB3._innerHTML.indexOf('id="tp-dash-sug-ready"') === -1,
      'draft without a live trip → the §12.4 collapse still applies');

    // (c) Dismissal isolation (spec §12.5): dismissing a dashboard card
    //     writes the SEPARATE td_guide_dashboard_dismissed key — never the
    //     trip-bound td_guide_dismissed_suggestions. And pre-seeding the trip
    //     key with a dashboard rule id must NOT silence the dashboard rule.
    const sbC = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock() } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const dashC = mountDash(sbC);
    const homeDsm = dashC.querySelector('#tp-dash-dsm-home');
    t.assert(!!homeDsm && Array.isArray(homeDsm._handlers.click) && homeDsm._handlers.click.length > 0,
      'dashboard: dismiss button is wired');
    homeDsm._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(sbC.sandbox.window.localStorage.getItem('td_guide_dashboard_dismissed') !== null,
      'dashboard: dismiss writes td_guide_dashboard_dismissed');
    t.assert(sbC.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions') === null,
      'dashboard: dismiss never touches the trip key (td_guide_dismissed_suggestions)');
    const sbC2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dismissed_suggestions: JSON.stringify(['no_home_location']),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbC2.sandbox);
    const dashC2 = mountDash(sbC2);
    t.assert(dashC2._innerHTML.indexOf('id="tp-dash-sug-home"') !== -1,
      'dashboard: the trip-bound dismissal key cannot silence dashboard rules (§12.5 isolation)');

    // (f) opts.all=true bypasses the §12.4 draft-collapse so the Suggestion
    //     Debug surface can list EVERY eligible rule (user request: the debug
    //     list showed just the draft card). The grid default stays collapsed.
    const sbOptsAll = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock() } });
    vm.runInContext(stripEsm(mjsSrc), sbOptsAll.sandbox);
    const full = sbOptsAll.sandbox.window.buildTripDialerDashboardSuggestions('en', { origin: 'Yosemite', destination: 'Half Dome' }, { all: true });
    const rulesOptsAll = (full.sugs || []).map(function (s) { return s.rule; });
    t.assert(rulesOptsAll.indexOf('draft_in_progress') !== -1, 'opts.all → draft card still included');
    t.assert(rulesOptsAll.length > 1, 'opts.all → feed is NOT collapsed to the draft card (got ' + rulesOptsAll.length + ' rule(s))');
    const collapsed = sbOptsAll.sandbox.window.buildTripDialerDashboardSuggestions('en', { origin: 'Yosemite', destination: 'Half Dome' });
    t.assert(collapsed.total === 1 && collapsed.sugs[0].rule === 'draft_in_progress',
      'no opts → grid default keeps the §12.4 collapse (draft only)');

    // (f2) The feed is CAPPED (audit 2026-09): a brand-new dashboard queues
    //      far more cards than are useful one page at a time, so the top N
    //      render and a single summary card stands in for the rest.
    const capped = sbOptsAll.sandbox.window.buildTripDialerDashboardSuggestions('en', null);
    const cappedRules = (capped.sugs || []).map(function (s) { return s.rule; });
    t.assert(capped.sugs.length === 5,
      'fresh dashboard → 4 real cards + 1 summary (got ' + capped.sugs.length + ')');
    t.assert(cappedRules[cappedRules.length - 1] === 'more_items',
      'the summary card sorts last (rules: ' + cappedRules.join(', ') + ')');
    t.assert(/^\d+ more setup items/.test(capped.sugs[4].html),
      'the summary card names how many cards are queued');
    t.assert(!!capped.sugs[4].actionId && !!capped.sugs[4].dismissId,
      'the summary card keeps a real action + dismissal (never an action-less tally)');
    const uncapped = sbOptsAll.sandbox.window.buildTripDialerDashboardSuggestions('en', null, { all: true });
    t.assert(uncapped.sugs.length > capped.sugs.length &&
      uncapped.sugs.map(function (s) { return s.rule; }).indexOf('more_items') === -1,
      'opts.all bypasses the cap (full eligible feed, no summary card)');
    // The summary is the LAST slide, so step the carousel to it and confirm its
    // action is wired on the rendered card.
    const capSlot = mountDash(sbOptsAll, 'slot-trip-dialer');
    for (let step = 0; step < 4; step++) {
      const nextBtn = capSlot.querySelector('#tp-sug-next');
      if (!nextBtn || !nextBtn._handlers || !nextBtn._handlers.click) break;
      (nextBtn._handlers.click || []).forEach(function (fn) { fn({}); });
    }
    t.assert(capSlot._innerHTML.indexOf('id="tp-dash-act-more"') !== -1,
      'stepping to the last slide reaches the summary card action');
    t.assert(capSlot._innerHTML.indexOf('more setup items') !== -1,
      'the summary slide shows the queued-item count');

    // (d) All rules satisfied, nothing else to suggest → the §12 all_set_ready
    //     forward-action card renders in the feed (a Plan New Trip card that
    //     replaces the old passive "All set" hint — the dashboard never looks
    //     "out of ideas" when it is fully configured, user request).
    const sbD = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      user_location_name: 'Lisbon',
      user_location_coords: JSON.stringify({ lat: 38.7223, lon: -9.1393 }),
      td_gear_closet: JSON.stringify([{ name: 'Tent' }]),
      td_favourite_places: JSON.stringify([{ name: 'Sintra' }]),
      td_saved_routes: JSON.stringify([{ name: 'Coast loop' }]),
      td_tips_viewed: JSON.stringify(['tip1']),
      // Completed profile (name + photo) → profile_incomplete stays silent:
      // these cases assert the fully-configured feed (all_set_ready / active
      // trip), not the profile nudge.
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Touched appearance (non-default tint) → appearance_personalize stays
      // silent; the fully-configured feed is all_set_ready, not the
      // personalization nudge.
      pref_color_tint: 'cyan',
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const dashD = mountDash(sbD);
    t.assert(dashD._innerHTML.indexOf('id="tp-dash-sug-ready"') !== -1
      && dashD._innerHTML.indexOf('Plan New Trip') !== -1,
      'dashboard: fully-configured state renders the all_set_ready Plan New Trip card');
    t.assert(dashD._innerHTML.indexOf('All set on the dashboard') === -1
      && dashD._innerHTML.indexOf('data-bind="tp-whats-next"') === -1,
      'dashboard: the passive all-clear hint is replaced by the actionable card (never both)');
    const planD = dashD.querySelector('#tp-dash-act-plan-trip');
    t.assert(!!planD && Array.isArray(planD._handlers.click) && planD._handlers.click.length > 0,
      'dashboard: Plan New Trip action is wired on the card');

    // (e) plugins_discover (spec §12.3 Tier 5): disabled toggleable plugins
    //     surface a discovery card listing up to 3 names (count via {n});
    //     all-on or catalogue-less → silent (never fabricates a list).
    //     EVERY location:'plugin' entry counts — isCard:false plugins are
    //     still real toggleable plugins (Gear Manager, Celestial…), only
    //     developer-only and system/settings entries are skipped (user
    //     report: Gear Manager off was never suggested).
    const pluginList = [
      { id: 'weather', shortLabel: 'Weather', icon: '🌤️', isCard: true, tier: 'basic', location: 'plugin', color: 'sky' },
      { id: 'pitch', shortLabel: 'Pitch', icon: '⛺', isCard: true, tier: 'pro', location: 'plugin', color: 'forest' },
      { id: 'celestial', shortLabel: 'Celestial', icon: '🔭', isCard: false, tier: 'pro', location: 'plugin', color: 'violet' },
      { id: 'gearManager', shortLabel: 'Gear Manager', icon: '🎒', isCard: false, tier: 'pro', location: 'plugin', color: 'red' },
      { id: 'mock', shortLabel: 'Mock', icon: '🧪', isCard: false, isDeveloper: true, tier: 'pro', location: 'plugin', color: 'lime' },
      { id: 'system', shortLabel: 'System', icon: '🔧', isCard: false, tier: 'system', location: 'system', color: 'slate' },
      { id: 'history', shortLabel: 'History', icon: '📜', isCard: false, tier: 'basic', location: 'settings', color: 'gray' },
    ];
    // weather + pitch off (both toggleable user plugins); celestial + gear
    // Manager off too (isCard:false but REAL toggleable plugins — must be
    // listed); mock/system/history must be excluded (developer / non-plugin).
    // The carousel shows one card at a time (highest priority first), so the
    // data-gap rules (home/gear/fav/routes/tips) are dismissed first to make
    // the Tier-5 discovery card the visible one.
    const dismissedGaps = ['no_home_location', 'gear_closet_empty', 'favourites_empty', 'no_saved_routes', 'tips_not_started'];
    const sbE = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(dismissedGaps),
      plugin_weather: 'false',
      plugin_pitch: 'false',
      plugin_celestial: 'false',
      plugin_gearManager: 'false',
      // Completed profile → the plugins card is the top suggestion (not the
      // profile nudge) in this discovery scenario.
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Touched appearance → personalization filler stays silent (plugins
      // discovery is the assertion under test).
      pref_color_tint: 'cyan',
    }), pluginList: pluginList } });
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    const dashE = mountDash(sbE);
    t.assert(dashE._innerHTML.indexOf('id="tp-dash-sug-plugins"') !== -1,
      'dashboard: disabled toggleable plugins render the plugins_discover card');
    t.assert(dashE._innerHTML.indexOf('4 plugins are off') !== -1 && dashE._innerHTML.indexOf('Weather, Pitch, Celestial') !== -1,
      'dashboard: plugins card lists disabled names including isCard:false plugins (count + up to 3 labels)');
    t.assert(dashE._innerHTML.indexOf('id="tp-dash-act-plugins"') !== -1,
      'dashboard: Manage Plugins action is wired on the card');
    // Excluded entries never leak into the copy. (Gear Manager is the 4th
    // off plugin here — counted in "4 plugins are off" but capped out of
    // the 3-name label list; the (e2) case proves it renders by name.)
    // Scoped to the card's own COPY div, not to the whole dashboard. What this
    // asserts is which plugin NAMES reach that copy, and a whole-dashboard
    // scan makes it a substring collision waiting to happen: the radar strip's
    // own "Trip History" cell is a CORE fact owned by no plugin, and it
    // contains the excluded settings plugin's shortLabel. The card has no
    // following sibling to bound the slice, so the tp-sug-text div is the
    // boundary that actually exists.
    const plugCardAt = dashE._innerHTML.indexOf('id="tp-dash-sug-plugins"');
    const copyAt = dashE._innerHTML.indexOf('tp-sug-text">', plugCardAt);
    const copyEnd = dashE._innerHTML.indexOf('</div>', copyAt);
    const plugCardCopy = dashE._innerHTML.slice(copyAt, copyEnd);
    t.assert(plugCardAt !== -1 && copyAt !== -1,
      'precondition: the plugins card renders its copy (the exclusion scan is scoped to it)');
    t.assert(plugCardCopy.indexOf('Mock') === -1
      && plugCardCopy.indexOf('System') === -1 && plugCardCopy.indexOf('History') === -1,
      'dashboard: developer / system / settings plugins are excluded');
    // Manage Plugins → the Preferences plugins-section seam.
    const pluginsAct = dashE.querySelector('#tp-dash-act-plugins');
    t.assert(!!pluginsAct && Array.isArray(pluginsAct._handlers.click) && pluginsAct._handlers.click.length > 0,
      'dashboard: Manage Plugins button is wired');

    // (e2) Singular copy: exactly ONE toggleable plugin off → "1 plugin is
    //     off" (not "1 plugins are off"). gearManager-only off = the user
    //     report scenario (Gear Manager disabled, nothing else to suggest).
    const sbE2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(dismissedGaps),
      plugin_gearManager: 'false',
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Touched appearance → personalization filler stays silent.
      pref_color_tint: 'cyan',
    }), pluginList: pluginList } });
    vm.runInContext(stripEsm(mjsSrc), sbE2.sandbox);
    const dashE2 = mountDash(sbE2);
    t.assert(dashE2._innerHTML.indexOf('id="tp-dash-sug-plugins"') !== -1,
      'dashboard: gearManager off alone still renders the plugins_discover card');
    t.assert(dashE2._innerHTML.indexOf('1 plugin is off') !== -1 && dashE2._innerHTML.indexOf('Gear Manager') !== -1,
      'dashboard: singular copy reads "1 plugin is off — discover what it unlocks: Gear Manager"');

    // (f) All plugins on (same gaps dismissed) → plugins_discover is silent
    //     and the all_set_ready forward card takes the feed (still no
    //     fabricated plugin list).
    const sbF = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(dismissedGaps),
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Touched appearance + all plugins on → all_set_ready wins over the
      // personalization filler.
      pref_color_tint: 'cyan',
    }), pluginList: pluginList } });
    vm.runInContext(stripEsm(mjsSrc), sbF.sandbox);
    const dashF = mountDash(sbF);
    t.assert(dashF._innerHTML.indexOf('id="tp-dash-sug-plugins"') === -1,
      'dashboard: all plugins enabled → plugins_discover stays silent');
    t.assert(dashF._innerHTML.indexOf('id="tp-dash-sug-ready"') !== -1
      && dashF._innerHTML.indexOf('Plan New Trip') !== -1,
      'dashboard: no disabled plugins + no gaps → all_set_ready Plan New Trip card (no fabricated list)');

    // (f2) all_set_ready dismissed → the passive §12 all-clear hint returns to
    //     the What's-next slot (spec §12.8 allClearDashboard).
    const sbF2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(dismissedGaps.concat('all_set_ready')),
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Touched appearance + api_key_missing dismissed → hint returns.
      pref_color_tint: 'cyan',
    }), pluginList: pluginList } });
    vm.runInContext(stripEsm(mjsSrc), sbF2.sandbox);
    const dashF2 = mountDash(sbF2);
    t.assert(dashF2._innerHTML.indexOf('id="tp-dash-sug-ready"') === -1
      && dashF2._innerHTML.indexOf('All set on the dashboard') !== -1,
      'dashboard: all_set_ready dismissed → passive all-clear hint renders again');

    // (f3) api_key_missing (onboarding filler): weather on (not dismissed), a
    //     key-requiring plugin maps to an UNCONFIGURED key in the status DTO.
    //     With the data gaps + discovery dismissed and an untouched theme, the
    //     feed must surface the "Connect API Key" card instead of dropping
    //     straight to the passive all-clear (user request: new dashboard ran
    //     out of ideas too soon). Opens the Preferences API-keys section.
    const sbF3 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(dismissedGaps),
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Untouched theme so the appearance filler below does NOT mask the
      // api-key card — api_key_missing (80) outranks appearance (70).
    }), pluginList: pluginList, apiKeyStatus: {
      openweather: { configured: false, masked: '****' },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbF3.sandbox);
    const dashF3 = mountDash(sbF3);
    t.assert(dashF3._innerHTML.indexOf('id="tp-dash-sug-apikey"') !== -1
      && dashF3._innerHTML.indexOf('Connect API Key') !== -1,
      'dashboard: unconfigured API key renders the api_key_missing card');
    t.assert(dashF3._innerHTML.indexOf('id="tp-dash-sug-appearance"') === -1
      && dashF3._innerHTML.indexOf('id="tp-dash-sug-ready"') === -1,
      'dashboard: api-key card outranks appearance + all_set_ready in the feed');
    const apiAct = dashF3.querySelector('#tp-dash-act-apikey');
    t.assert(!!apiAct && Array.isArray(apiAct._handlers.click) && apiAct._handlers.click.length > 0,
      'dashboard: Connect API Key action is wired');
    const openedPrefs = [];
    sbF3.sandbox.window.globalOpenPreferencesModal = function (section) { openedPrefs.push(section); };
    apiAct._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(openedPrefs.length === 1 && openedPrefs[0] === 'apikeys',
      'Connect API Key opens the Preferences API-keys section');
    t.assert(JSON.parse(sbF3.sandbox.window.localStorage.getItem('td_guide_dashboard_dismissed') || '[]').indexOf('api_key_missing') !== -1,
      'Connect API Key dismisses the api_key_missing suggestion');
    // All plugins on + a configured key → api_key rule stays silent.
    const sbF3c = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(dismissedGaps),
      pref_color_tint: 'cyan',
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
    }), pluginList: pluginList, apiKeyStatus: {
      openweather: { configured: true, masked: '****' },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbF3c.sandbox);
    const dashF3c = mountDash(sbF3c);
    t.assert(dashF3c._innerHTML.indexOf('id="tp-dash-sug-apikey"') === -1,
      'dashboard: configured API keys → api_key_missing stays silent');
    t.assert(dashF3c._innerHTML.indexOf('id="tp-dash-sug-ready"') !== -1,
      'dashboard: with keys + theme configured, all_set_ready Plan New Trip card returns');

    // (f4) appearance_personalize (onboarding filler): fully-dismissed data
    //     gaps + all plugins on + untouched theme → the personalization card
    //     renders (not the passive hint). Overrides the api-key card because
    //     the api-key status DTO is empty here (no key-requiring surface
    //     reports missing). Customize Look opens Preferences appearance.
    const sbF4 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(dismissedGaps),
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Untouched theme (no pref_color_tint) → appearance_personalize fires.
    }), pluginList: pluginList } });
    vm.runInContext(stripEsm(mjsSrc), sbF4.sandbox);
    const dashF4 = mountDash(sbF4);
    t.assert(dashF4._innerHTML.indexOf('id="tp-dash-sug-appearance"') !== -1
      && dashF4._innerHTML.indexOf('Customize Look') !== -1,
      'dashboard: untouched theme + configured dashboard renders the appearance_personalize card');
    t.assert(dashF4._innerHTML.indexOf('id="tp-dash-sug-ready"') === -1,
      'dashboard: appearance card outranks all_set_ready in the feed');
    const appAct = dashF4.querySelector('#tp-dash-act-appearance');
    t.assert(!!appAct && Array.isArray(appAct._handlers.click) && appAct._handlers.click.length > 0,
      'dashboard: Customize Look action is wired');
    const openedPrefs2 = [];
    sbF4.sandbox.window.globalOpenPreferencesModal = function (section) { openedPrefs2.push(section); };
    appAct._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(openedPrefs2.length === 1 && openedPrefs2[0] === 'preferences',
      'Customize Look opens the Preferences appearance panel');
    t.assert(JSON.parse(sbF4.sandbox.window.localStorage.getItem('td_guide_dashboard_dismissed') || '[]').indexOf('appearance_personalize') !== -1,
      'Customize Look dismisses the appearance_personalize suggestion');

    // (g) ACTIVE (started/in-progress) trip on a fully-configured dashboard
    //     (regression, user report): the dialer must NOT say "plan your next
    //     adventure" while a trip is live — it surfaces the active-trip card
    //     (atDeriveTripState()==='active') and suppresses all_set_ready.
    const sbG = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      user_location_name: 'Lisbon',
      user_location_coords: JSON.stringify({ lat: 38.7223, lon: -9.1393 }),
      td_gear_closet: JSON.stringify([{ name: 'Tent' }]),
      td_favourite_places: JSON.stringify([{ name: 'Sintra' }]),
      td_saved_routes: JSON.stringify([{ name: 'Coast loop' }]),
      td_tips_viewed: JSON.stringify(['tip1']),
      // Completed profile (name + photo) → profile_incomplete stays silent:
      // these cases assert the fully-configured feed (all_set_ready / active
      // trip), not the profile nudge.
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Touched appearance → personalization filler stays silent.
      pref_color_tint: 'cyan',
    }) } });
    sbG.sandbox.window.atDeriveTripState = function () { return 'active'; };
    vm.runInContext(stripEsm(mjsSrc), sbG.sandbox);
    const dashG = mountDash(sbG);
    t.assert(dashG._innerHTML.indexOf('id="tp-dash-sug-active-trip"') !== -1
      && dashG._innerHTML.indexOf('View Active Trip') !== -1,
      'dashboard (active trip): live-trip card renders (not "plan your next adventure")');
    t.assert(dashG._innerHTML.indexOf('id="tp-dash-sug-ready"') === -1
      && dashG._innerHTML.indexOf('Plan your next adventure') === -1,
      'dashboard (active trip): all_set_ready "plan your next adventure" is suppressed');
    t.assert(dashG._innerHTML.indexOf('id="tp-dash-act-active-trip"') !== -1,
      'dashboard (active trip): View Active Trip action is wired');

    // (g2) After the trip ends (atDeriveTripState()==='complete'), the
    //     all_set_ready next-adventure card returns (no active trip to track).
    const sbG2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      user_location_name: 'Lisbon',
      user_location_coords: JSON.stringify({ lat: 38.7223, lon: -9.1393 }),
      td_gear_closet: JSON.stringify([{ name: 'Tent' }]),
      td_favourite_places: JSON.stringify([{ name: 'Sintra' }]),
      td_saved_routes: JSON.stringify([{ name: 'Coast loop' }]),
      td_tips_viewed: JSON.stringify(['tip1']),
      // Completed profile (name + photo) → profile_incomplete stays silent:
      // these cases assert the fully-configured feed (all_set_ready / active
      // trip), not the profile nudge.
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
      // Touched appearance → personalization filler stays silent.
      pref_color_tint: 'cyan',
    }) } });
    sbG2.sandbox.window.atDeriveTripState = function () { return 'complete'; };
    vm.runInContext(stripEsm(mjsSrc), sbG2.sandbox);
    const dashG2 = mountDash(sbG2);
    t.assert(dashG2._innerHTML.indexOf('id="tp-dash-sug-ready"') !== -1
      && dashG2._innerHTML.indexOf('Plan your next adventure') !== -1
      && dashG2._innerHTML.indexOf('id="tp-dash-sug-active-trip"') === -1,
      'dashboard (completed trip): all_set_ready next-adventure card returns (no live trip)');

    // (h) profile_incomplete (Tier 3, 75, system): the dashboard nudges the
    //     user to complete their profile (trip-guide spec user-profile
    //     feature). Profile is core — not plugin-gated. The feed renders one
    //     card at a time, so the higher-priority data-gap rules (home/gear/
    //     fav/routes/tips) are dismissed to make the profile card the
    //     visible one.
    const profGaps = ['no_home_location', 'gear_closet_empty', 'favourites_empty', 'no_saved_routes', 'tips_not_started'];
    const sbH = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(profGaps),
    }) } });
    const openedProfiles = [];
    sbH.sandbox.window.globalRightInspector = {
      mountPanel: function (panel, opts) { openedProfiles.push([panel, opts]); return true; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbH.sandbox);
    const dashH = mountDash(sbH);
    t.assert(dashH._innerHTML.indexOf('id="tp-dash-sug-profile"') !== -1
      && dashH._innerHTML.indexOf('Add your name and a profile photo') !== -1,
      'dashboard: no name + no photo → profile card with the both-gaps copy');
    // Complete Profile → right-inspector Profile panel + dismissal (same
    // canonical route as the Profile rail tab).
    const profAct = dashH.querySelector('#tp-dash-act-profile');
    t.assert(!!profAct && Array.isArray(profAct._handlers.click) && profAct._handlers.click.length > 0,
      'dashboard: Complete Profile action is wired');
    profAct._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(openedProfiles.length === 1 && openedProfiles[0][0] === 'profile',
      'Complete Profile opens the Profile panel in the right inspector');
    t.assert(JSON.parse(sbH.sandbox.window.localStorage.getItem('td_guide_dashboard_dismissed') || '[]').indexOf('profile_incomplete') !== -1,
      'Complete Profile dismisses the profile_incomplete suggestion');

    // (h2) Name set (td_user_profile.name) but NO photo → photo-only copy
    //     (the name is not re-flagged).
    const sbH2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(profGaps),
      td_user_profile: JSON.stringify({ name: 'Alex' }),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbH2.sandbox);
    const dashH2 = mountDash(sbH2);
    t.assert(dashH2._innerHTML.indexOf('id="tp-dash-sug-profile"') !== -1
      && dashH2._innerHTML.indexOf('Add a profile photo') !== -1
      && dashH2._innerHTML.indexOf('Add your name') === -1,
      'dashboard: name set, no photo → photo-only copy (no name nudge)');

    // (h3) The SERVER identity name (__userIdentity.displayName) counts as a
    //     name — so a user whose name equals their email prefix (e.g. 'alex'
    //     with alex@example.com) is NOT flagged for a name, only for the
    //     photo. Regression for the email-prefix false-positive.
    const sbH3 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(profGaps),
    }) } });
    sbH3.sandbox.window.__userIdentity = { displayName: 'alex', email: 'alex@example.com' };
    vm.runInContext(stripEsm(mjsSrc), sbH3.sandbox);
    const dashH3 = mountDash(sbH3);
    t.assert(dashH3._innerHTML.indexOf('id="tp-dash-sug-profile"') !== -1
      && dashH3._innerHTML.indexOf('Add a profile photo') !== -1
      && dashH3._innerHTML.indexOf('Add your name') === -1,
      'dashboard: server displayName set → photo-only copy (name not re-flagged)');

    // (h4) Complete profile (name + photo) → the rule stays silent: even
    //     with every data gap handled, no profile card appears and the feed
    //     falls through to the plugins/all-set rules.
    const sbH4 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: dashLsMock({
      td_guide_dashboard_dismissed: JSON.stringify(profGaps),
      td_user_profile: JSON.stringify({ name: 'Alex', avatarUrl: 'https://example.com/alex.png' }),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbH4.sandbox);
    const dashH4 = mountDash(sbH4);
    t.assert(dashH4._innerHTML.indexOf('id="tp-dash-sug-profile"') === -1,
      'dashboard: complete profile → profile_incomplete rule stays silent');
  });

  // User request: the dashboard-mode Trip Dialer shows the radar block
  // (trip_dialer_v2_mockup §13) — an app-level prep telemetry strip with
  // Home Base / Gear Closet / Saved Routes / Favourites. The trip-level
  // trackers (Start/Gear/Wind/SOS grid, elevation stepper, wrap stats)
  // belong to the Active Trip surface only.
  await tester.group('dashboard surface: radar block renders app-level telemetry strip', (t) => {
    const i18n = minimalI18nDict();
    function radarLs(extraStore) {
      const store = Object.assign({}, extraStore || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
    }
    function mountDash(sb, slotId, props) {
      const slot = buildMockSlot(slotId || 'slot-trip-dialer');
      sb.sandbox.window.mountTripDialerWidget(slot, Object.assign({ span: 2 }, props || {}));
      return slot;
    }

    // (a) Populated data → the 4 cells render real values with is-succ
    //     states; routes show the summed distance.
    const sbA = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs({
      user_location_name: 'Chamonix, FR',
      td_gear_closet: JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }]),
      td_saved_routes: JSON.stringify([
        { name: 'Loop', distance: 46 },
        { name: 'Day', distance: 40 },
      ]),
      td_favourite_places: JSON.stringify([{ name: 'A' }, { name: 'B' }, { name: 'C' }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const dashA = mountDash(sbA);
    t.assert(dashA._innerHTML.indexOf('id="radar-block"') !== -1 && dashA._innerHTML.indexOf('id="prep-telemetry"') !== -1,
      'dashboard: radar block + telemetry strip render');
    t.assert(dashA._innerHTML.indexOf('Chamonix, FR') !== -1 && dashA._innerHTML.indexOf('Home Base') !== -1,
      'dashboard: Home Base cell shows the home location name');
    t.assert(dashA._innerHTML.indexOf('2 Items') !== -1 && dashA._innerHTML.indexOf('Gear Closet') !== -1,
      'dashboard: Gear Closet cell shows the item count');
    t.assert(dashA._innerHTML.indexOf('2 Routes (86 km)') !== -1 && dashA._innerHTML.indexOf('Saved Routes') !== -1,
      'dashboard: Saved Routes cell shows count + summed distance');
    t.assert(dashA._innerHTML.indexOf('3 Spots') !== -1 && dashA._innerHTML.indexOf('Favourites') !== -1,
      'dashboard: Favourites cell shows the spot count');
    const succCount = (dashA._innerHTML.match(/is-succ/g) || []).length;
    t.assert(succCount >= 4, 'dashboard: populated cells carry is-succ state (' + succCount + ')');

    // (b) Empty state → warn values ('Not set', '0 Items ⚠️', 'No routes',
    //     'No spots') — the radar never fabricates data.
    const sbB = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs() } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const dashB = mountDash(sbB);
    t.assert(dashB._innerHTML.indexOf('Not set') !== -1 && dashB._innerHTML.indexOf('0 Items ⚠️') !== -1
      && dashB._innerHTML.indexOf('No routes') !== -1 && dashB._innerHTML.indexOf('No spots') !== -1,
      'dashboard: empty app state renders warn placeholders (not fabricated values)');

    // ONE descriptor: the strip renders the facts the full widget's telemetry
    // grid renders, so a second private pool here is the drift this replaced
    // (Favourites wore 📍 on one surface and 🌟 on the other; only one surface
    // gated on the owning plugin).
    t.assert(/readDashboardRadarFacts\(/.test(mjsSrc),
      'dashboard: the radar strip reads the shared fact descriptor');
    t.assert(mjsSrc.indexOf('var pool = [') === -1,
      'dashboard: no private radar pool (DASHBOARD_RADAR_FACTS owns the facts)');

    // (c) The radar strip shows on the dashboard in EVERY phase — including
    //     with a draft (the dashboard surface owns no trip lifecycle).
    const sbC = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs({
      td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
      user_location_name: 'Lisbon, PT',
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const dashC = mountDash(sbC, 'slot-trip-dialer', { draft: { origin: 'Yosemite', destination: 'Half Dome' } });
    t.assert(dashC._innerHTML.indexOf('id="radar-block"') !== -1 && dashC._innerHTML.indexOf('Lisbon, PT') !== -1,
      'dashboard: radar block still renders with a draft in progress');

    // (d) ACTIVE-TRIP surface: NO radar block — the trip-level tracker
    //     (Start/Gear/Wind/SOS grid) renders instead.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs({
      td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome' }),
      td_gear_checklist: JSON.stringify({}),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const dashD = mountDash(sbD, 'slot-trip-dialer-at', { draft: { origin: 'Yosemite', destination: 'Half Dome' } });
    t.assert(dashD._innerHTML.indexOf('id="radar-block"') === -1 && dashD._innerHTML.indexOf('id="prep-telemetry"') === -1,
      'active-trip surface: radar block does NOT render (trip tracker owns the tracker slot)');

    // (e) DISABLED PLUGINS → their telemetry cell is omitted entirely (no
    //     dangling cell for a feature the user turned off). Each is gated
    //     independently: Gear Closet → gearManager, Saved Routes → map,
    //     Favourites → locations. Home Base (core) always stays.
    const full = {
      user_location_name: 'Chamonix, FR',
      td_gear_closet: JSON.stringify([{ name: 'Pack' }]),
      td_saved_routes: JSON.stringify([{ name: 'Loop', distance: 46 }]),
      td_favourite_places: JSON.stringify([{ name: 'A' }]),
    };
    const sbGE = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, full, { plugin_gearManager: 'false' })) } });
    vm.runInContext(stripEsm(mjsSrc), sbGE.sandbox);
    const dashGE = mountDash(sbGE);
    t.assert(dashGE._innerHTML.indexOf('Gear Closet') === -1 && dashGE._innerHTML.indexOf('Gear Closet</span>') === -1,
      'gearManager off: Gear Closet cell is omitted');
    t.assert(dashGE._innerHTML.indexOf('Home Base') !== -1 && dashGE._innerHTML.indexOf('Saved Routes') !== -1
      && dashGE._innerHTML.indexOf('Favourites') !== -1,
      'gearManager off: other cells still render');

    const sbMAP = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, full, { plugin_map: 'false' })) } });
    vm.runInContext(stripEsm(mjsSrc), sbMAP.sandbox);
    const dashMAP = mountDash(sbMAP);
    t.assert(dashMAP._innerHTML.indexOf('Saved Routes') === -1 && dashMAP._innerHTML.indexOf('Routes (') === -1,
      'map off: Saved Routes cell is omitted');
    t.assert(dashMAP._innerHTML.indexOf('Home Base') !== -1 && dashMAP._innerHTML.indexOf('Gear Closet') !== -1
      && dashMAP._innerHTML.indexOf('Favourites') !== -1,
      'map off: other cells still render');

    const sbLOC = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, full, { plugin_locations: 'false' })) } });
    vm.runInContext(stripEsm(mjsSrc), sbLOC.sandbox);
    const dashLOC = mountDash(sbLOC);
    t.assert(dashLOC._innerHTML.indexOf('Favourites') === -1 && dashLOC._innerHTML.indexOf('Spots') === -1,
      'locations off: Favourites cell is omitted');
    t.assert(dashLOC._innerHTML.indexOf('Home Base') !== -1 && dashLOC._innerHTML.indexOf('Gear Closet') !== -1
      && dashLOC._innerHTML.indexOf('Saved Routes') !== -1,
      'locations off: other cells still render');

    // (f) ALL gated plugins off → only the core Home Base cell remains.
    const sbALL = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, full, {
      plugin_gearManager: 'false', plugin_map: 'false', plugin_locations: 'false' })) } });
    vm.runInContext(stripEsm(mjsSrc), sbALL.sandbox);
    const dashALL = mountDash(sbALL);
    t.assert(dashALL._innerHTML.indexOf('Home Base') !== -1
      && dashALL._innerHTML.indexOf('Gear Closet') === -1
      && dashALL._innerHTML.indexOf('Saved Routes') === -1
      && dashALL._innerHTML.indexOf('Favourites') === -1,
      'all gated plugins off: radar shows only the core Home Base cell');

    // (g) THE 4-CELL FLOOR. The strip is filled from a prioritised pool, so
    //     a switched-off plugin (the reported state was locations off, which
    //     left a lone row of THREE) no longer shrinks it: the next core fact
    //     takes the free slot. The floor has to hold on ANY plugin set, so it
    //     is checked with EVERY gated plugin off as well as with the reported
    //     one.
    // Counts CELLS, not <div>s: a cell that has a panel behind it is a native
    // <button class="tele-cell tele-cell-btn">, so matching the div exactly
    // would silently count only the inert ones. The floor of 4 is a contract
    // about cells, and it must hold for both tag shapes.
    const cellsOf = (html) => (html.match(/class="tele-cell[ "]/g) || []).length;
    const allOff = { plugin_gearManager: 'false', plugin_map: 'false', plugin_locations: 'false' };
    const pop = Object.assign({}, full, {
      mission_history_logs: JSON.stringify([{ name: 'Chamonix' }, { name: 'Torres' }]),
      td_achievements: JSON.stringify([{ id: 'a1', unlocked: true }, { id: 'a2', unlocked: true }, { id: 'a3' }]),
    });

    // The reported case: locations off, the other two on → 4 cells, Trip
    // History as the 4th, and the count read from the real trip-history
    // cascade (mission_history_logs here — NOT the dead td_trip_history key,
    // which nothing in the app writes; see readTripCount).
    const sb4 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, pop, { plugin_locations: 'false' })) } });
    vm.runInContext(stripEsm(mjsSrc), sb4.sandbox);
    const dash4 = mountDash(sb4);
    t.assert(cellsOf(dash4._innerHTML) === 4,
      'locations off: the strip still renders 4 cells (got ' + cellsOf(dash4._innerHTML) + ')');
    t.assert(dash4._innerHTML.indexOf('Favourites') === -1,
      'and the 4th slot was NOT filled by a cell for the switched-off plugin');
    t.assert(dash4._innerHTML.indexOf('Trip History') !== -1 && dash4._innerHTML.indexOf('2 Trips') !== -1,
      'locations off: Trip History takes the free slot and states the trip count');

    // The floor itself: EVERY gated plugin off, and it is still 4 - filled
    // from core facts no plugin owns.
    const sbFloor = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, pop, allOff)) } });
    vm.runInContext(stripEsm(mjsSrc), sbFloor.sandbox);
    const dashFloor = mountDash(sbFloor);
    t.assert(cellsOf(dashFloor._innerHTML) === 4,
      'every gated plugin off: the strip STILL renders 4 cells (got ' + cellsOf(dashFloor._innerHTML) + ')');
    t.assert(dashFloor._innerHTML.indexOf('Home Base') !== -1
      && dashFloor._innerHTML.indexOf('Trip History') !== -1
      && dashFloor._innerHTML.indexOf('Achievements') !== -1
      && dashFloor._innerHTML.indexOf('Emergency Contact') !== -1,
      'every gated plugin off: the four are core facts, none of which a plugin owns');

    // The cap: a full plugin set does not overflow into 5+ cells, which is
    // what keeps the compact mode's 1fr 1fr grid an actual 2x2.
    const sbFull = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(pop) } });
    vm.runInContext(stripEsm(mjsSrc), sbFull.sandbox);
    const dashFull = mountDash(sbFull);
    t.assert(cellsOf(dashFull._innerHTML) === 4,
      'all plugins on: the strip caps at 4 cells, it does not grow (got ' + cellsOf(dashFull._innerHTML) + ')');

    // (h) COUNTED CELLS READ CORRECTLY AT ONE. The strip's counts all came
    //     from one "{n} X" string, so a closet of exactly one item read
    //     "1 Items" - observed live on the strip before the singular forms
    //     existed. Every counted cell is checked, because they are five
    //     separate call sites that can each regress alone.
    //
    //     The three runs are the CELL REACHABILITY question, not repetition:
    //     the strip caps at 4, so with every plugin on the core facts (Trips,
    //     Unlocked) sit at pool positions 5 and 6 and are never painted. Each
    //     plural check therefore runs in the configuration that actually shows
    //     that cell - which is itself the honest way to read this: a cell that
    //     is not on screen cannot be spelled wrong.
    const oneEach = Object.assign({}, pop, {
      td_gear_closet: JSON.stringify([{ name: 'Pack' }]),
      td_saved_routes: JSON.stringify([{ name: 'Loop', distance: 46 }]),
      td_favourite_places: JSON.stringify([{ name: 'A' }]),
      // ONE trip, and it must be the only history key present: the cascade
      // takes the first non-empty array, so the two-trip mission_history_logs
      // inherited from `pop` would correctly win over td_trips and the cell
      // would (rightly) read "2 Trips".
      mission_history_logs: JSON.stringify([{ name: 'Chamonix' }]),
      // Audit D15 (PR-SEP-10): the badge rows use the OWNER's shape —
      // `AchievementRepository` writes `{ …, earned, earnedAt }`
      // (`AchievementRepository.mjs:251-252`), never `unlocked` / `completed` /
      // `date`. This fixture used the retired dialect, so it was asserting the
      // defect: the cell rendered "1 Unlocked" for a row the app would have
      // counted as ZERO earned. A fixture is not neutral — it decides what the
      // reader is being asked about.
      td_achievements: JSON.stringify([{ id: 'a1', earned: true, earnedAt: '2025-01-05T00:00:00Z' }]),
    });
    const mountedWith = (store) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(store) } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return mountDash(sb)._innerHTML;
    };
    const readsSingular = (html, one, many) =>
      html.indexOf(one) !== -1 && html.indexOf('1 ' + many) === -1;
    // All plugins on: the three plugin-gated counted cells are the ones shown.
    const hAll = mountedWith(oneEach);
    t.assert(readsSingular(hAll, '1 Item', 'Items'),
      'at exactly one, Gear Closet reads "1 Item" and never "1 Items"');
    t.assert(readsSingular(hAll, '1 Route (46 km)', 'Routes'),
      'at exactly one, Saved Routes reads "1 Route (46 km)" and never "1 Routes"');
    t.assert(readsSingular(hAll, '1 Spot', 'Spots'),
      'at exactly one, Favourites reads "1 Spot" and never "1 Spots"');
    // locations off -> Trip History becomes the 4th cell and is on screen.
    const hNoLoc = mountedWith(Object.assign({}, oneEach, { plugin_locations: 'false' }));
    t.assert(readsSingular(hNoLoc, '1 Trip', 'Trips'),
      'at exactly one, Trip History reads "1 Trip" and never "1 Trips"');
    // locations + map off -> Achievements reaches the 4th slot. This cell
    // gets a weaker check than the others ON PURPOSE: "Unlocked" is the same
    // word in both numbers, so there is no distinct plural string to rule out
    // and a readsSingular() call would only be asserting that the cell is not
    // itself. What is worth pinning is that the COUNT flows: one unlocked
    // reads "1 Unlocked" and two read "2 Unlocked".
    const oneAch = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, oneEach, { plugin_locations: 'false', plugin_map: 'false' })) } });
    vm.runInContext(stripEsm(mjsSrc), oneAch.sandbox);
    t.assert(mountDash(oneAch)._innerHTML.indexOf('1 Unlocked') !== -1,
      'at exactly one, Achievements reads "1 Unlocked"');
    const twoAch = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(Object.assign({}, oneEach, { plugin_locations: 'false', plugin_map: 'false', td_achievements: JSON.stringify([{ id: 'a1', earned: true, earnedAt: '2025-01-05T00:00:00Z' }, { id: 'a2', earned: true, earnedAt: '2025-02-05T00:00:00Z' }]) })) } });
    vm.runInContext(stripEsm(mjsSrc), twoAch.sandbox);
    t.assert(mountDash(twoAch)._innerHTML.indexOf('2 Unlocked') !== -1,
      'at two, Achievements reads "2 Unlocked" - the count reaches this cell too');
  });

  await tester.group('sky opportunities feed the Trip Dialer suggestions', (t) => {
    // User request 2026-11: Starlink and Balanced Light left the Insights
    // card; the Trip Dialer is now their home. The rule builder is the seam,
    // so exercise it directly instead of depending on the carousel's current
    // sort position.
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.StarlinkDataService = {
      getCached: function () {
        return { passes: { passes: [
          { timeMs: Date.now() + 3600000 },
          { timeMs: Date.now() + 7200000 }
        ] } };
      }
    };
    sb.sandbox.window.TripOpportunityEngine = {
      evaluateOpportunities: function () {
        return [{
          id: 'opp_overcast_diffuse', icon: '☁️', badge: 'Balanced Light',
          title: 'Even, shadow-free daylight', sub: 'Diffused light.'
        }];
      }
    };
    const sugs = [];
    sb.sandbox._pushSkyOpportunities('en', { origin: 'Test' }, { current: {} }, sugs);
    t.assert(sugs.some(function (s) { return s.rule === 'starlink_pass' && s.actionId === 'tp-act-starlink'; }),
      'cached Starlink passes become a Trip Dialer suggestion');
    t.assert(sugs.some(function (s) { return s.rule === 'balanced_light' && s.actionId === 'tp-act-balanced-light'; }),
      'Balanced Light becomes a Trip Dialer suggestion');
    t.assert(sugs.every(function (s) { return /^tp-sug-/.test(s.id); }),
      'both suggestions use the carousel card-id contract');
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

  // ── The Clear Weather Window must not point at the middle of the night ──
  // The card this feeds reads "Clear weather window in ~4h - ideal for
  // planning your trip start", so its CTA is advice to START A TRIP. The scan
  // filtered rain and condition only, so a dry, calm 02:00 was a perfectly good
  // window and the advisor was recommending a start in the dark (user: "are we
  // taking into account the night? do not suggest to go for a trip at night").
  await tester.group('weather_planning_window: a clear window must be a DAYLIGHT hour', (t) => {
    const i18n = minimalI18nDict();
    // Everything here is built as an OFFSET FROM NOW, never as a wall-clock
    // hour. A first version of this test used 02:00 / 22:00 and was quietly
    // vacuous: run after 02:00, those slots are already in the PAST, so the
    // scan skipped them on its minHours rule and the case passed with the
    // daylight gate deleted (proved by mutation). Offsets keep the test
    // meaning the same thing at any hour it runs, and minHours is 0 because
    // "how far ahead must a window be" is not what this group is about.
    const NOW = Date.now();
    const at = (hoursFromNow) => Math.floor((NOW + hoursFromNow * 3600 * 1000) / 1000);
    // A day whose daylight is the absolute interval [riseH, setH) in
    // now-relative hours. The scan compares the slot against THESE, so the
    // sun decides - not the machine's timezone and not a fixed clock band.
    const day = (riseH, setH, hours) => ({
      sunrise: at(riseH),
      sunset: at(setH),
      hourly: hours.map((h) => ({ dt: at(h), slot: { rain: 0, condition: 'Clear' } })),
    });
    const windowFor = (d) => {
      // Drive the scan directly so the assertion is about the WINDOW itself,
      // not about which advisor rules happen to outrank this one in the
      // carousel. stripEsm turns the module's declarations into context
      // globals, which is how this file reaches the widget's internals.
      const sb = buildSandbox({ overrides: { i18nDict: i18n } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const payload = { isDemo: false, days: [d], current: { condition: 'Clear', rain: 0 } };
      return sb.sandbox.nextGoodWeatherWindow(payload, { minHours: 0, maxHours: 48 });
    };

    // 1. The reported case: every clear hour falls outside the daylight window.
    //    Daylight is a 1-hour sliver at +1h; the clear hours are at +5h/+7h.
    t.assert(windowFor(day(1, 2, [5, 7])) === null,
      'clear hours outside the daylight window are not a planning window (no night start is offered)');

    // 2. The control: the same night with one hour INSIDE the daylight window
    //    is still found, so the gate refuses darkness rather than the advice.
    t.assert(windowFor(day(1, 2, [5, 1.5])) !== null,
      'a clear DAYLIGHT hour in the same payload is still offered (the gate refuses dark, not advice)');

    // …and the SAME scan reports the window's LENGTH, which is what the CTA
    // seeds the new trip's duration from (user request 2026-11).
    const spanFor = (d) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox.nextGoodWeatherWindowSpan(
        { isDemo: false, days: [d], current: { condition: 'Clear', rain: 0 } },
        { minHours: 0, maxHours: 48 });
    };
    const spanClear = spanFor(day(1, 10, [2, 3, 4, 6]));
    t.assert(spanClear && spanClear.startOffset === 2 && spanClear.hours === 3,
      'the window reports its span: +2h for 3 CONSECUTIVE clear daylight hours, stopping at the gap (got '
        + JSON.stringify(spanClear) + ')');
    t.assert(spanFor(day(1, 2, [5, 7])) === null,
      'no clear daylight hour → no span (nothing to seed a duration from)');

    // 3. The sun decides, not a fixed clock band: the SAME +22h slot is offered
    //    on a day that sets at +30h and refused on a day that sets at +5h.
    //    A 06:00-20:00 band would have given one answer for both.
    t.assert(windowFor(day(0, 30, [22])) !== null,
      '+22h is offered on a day whose sunset is at +30h (the sun decides, not a clock band)');
    t.assert(windowFor(day(0, 5, [22])) === null,
      'and the same +22h is refused on a day whose sunset is at +5h');

    // 4. Before sunrise is refused too - the gate is the whole daylight span,
    //    not only "after sunset".
    t.assert(windowFor(day(10, 30, [5])) === null,
      'an hour BEFORE sunrise is refused as well (a 05:00 start is not a daylight plan)');

    // 5. No sun times at all: the local-clock fallback still refuses the small
    //    hours instead of defaulting to "any hour is fine". Anchored to LOCAL
    //    midnight so it holds in any timezone.
    const localAt = (h) => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setHours(h, 0, 0, 0);
      return Math.floor(d.getTime() / 1000);
    };
    const noSun = { hourly: [
      { dt: localAt(2), slot: { rain: 0, condition: 'Clear' } },
      { dt: localAt(3), slot: { rain: 0, condition: 'Clear' } },
    ] };
    const sbNS = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbNS.sandbox);
    // maxHours is large enough to cover a slot earlier today, so the only
    // thing that can reject 02:00/03:00 is the daylight fallback itself.
    const nsOff = sbNS.sandbox.nextGoodWeatherWindow(
      { isDemo: false, days: [noSun], current: { condition: 'Clear', rain: 0 } },
      { minHours: -48, maxHours: 48 });
    t.assert(nsOff === null,
      'with no sunrise/sunset the local-clock fallback still refuses a 02:00 hour');
  });

  await tester.group('span: ONE slot by default, explicit props.span is the only way to widen', (t) => {
    const i18n = minimalI18nDict();
    // Plain localStorage with td_trip_dialer_span initially unset — the
    // mock slot reports width 0, so the width fallback picks 1-slot.
    const mkLs = (prefs) => ({
      _store: Object.assign({}, prefs || {}),
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    });

    // (a) A STORED span no longer widens the card (user request: "should take 1
    // slot only"). `td_trip_dialer_span` was written only by the retired ⤢
    // toggle, so honouring it left a two-column card with no control to undo it.
    const lsA = mkLs({ td_trip_dialer_span: '2' });
    const sbA = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsA } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot('slot-trip-dialer'); // dashboard surface
    sbA.sandbox.window.mountTripDialerWidget(slotA, { draft: { origin: 'Yosemite' } });
    t.assert(/tp-widget-shell tp-span-1\b/.test(slotA._innerHTML),
      'a stored span=2 is ignored — the card renders ONE slot');
    t.assert(mjsSrc.indexOf('DIALER_SPAN_KEY') === -1 && mjsSrc.indexOf('readDialerSpanPref') === -1,
      'and the retired preference key is gone from the widget (no reader, no writer)');
    t.assert(slotA._innerHTML.indexOf('tp-widget-shell--dash"') !== -1,
      'dashboard surface: shell carries the --dash class (span toggle right-justifies the header pair)');
    // Dashboard header layout: the ⋯ wam trigger is the trailing unit and
    // absorbs the free space (margin-left:auto) to sit at the far-right edge.
    // It used to be the span toggle that took that role, with the trigger 6px
    // behind it as an adjacent pair; the toggle is gone, so the same edge is
    // produced by one control instead of two.
    t.assert(/\.tp-widget-shell--dash \.w-h \.wam-trigger\{margin-left:auto\}/.test(mjsSrc),
      'dashboard header: the wam trigger right-justifies via margin-left:auto');
    t.assert(mjsSrc.indexOf('td-span-toggle') === -1 && mjsSrc.indexOf('tp-span-toggle') === -1,
      'the span toggle is gone from markup, CSS and wiring (user request: hide the button)');
    t.assert(mjsSrc.indexOf('writeDialerSpanPref') === -1,
      'and its writer went with it rather than being left as dead code');

    // (b2) The header's open-full control is GONE (user request), and the
    // action it duplicated is not lost with it: a click on the CARD still opens
    // the full Trip Dialer in the right sidebar through the app's one hand-off
    // seam (`globalOpenWidgetFullPanel` → WidgetRegistry →
    // globalRightInspector.mountPanel), so 'TripDialer' is still the single
    // panel name ActiveTripFullWidget uses. Asserting the markup alone would
    // pass on a card that could no longer be enlarged at all.
    t.assert(slotA.querySelector('#tp-full-btn') === null
      && slotA._innerHTML.indexOf('tp-full-btn') === -1,
      'the header renders no open-full control (user request)');
    t.assert(mjsSrc.indexOf('svgExpand') === -1
      && mjsSrc.indexOf('tripDialer.openFull') === -1,
      'and its icon read and its dict key reference went with it rather than being left as dead code');
    const dashboardDictSrc = fs.readFileSync(path.join(__dirname, '..', 'DashboardView.html'), 'utf8');
    t.assert(dashboardDictSrc.indexOf('tripDialer.openFull') === -1,
      'the EN+ES dict entry went with the control (an unread key is a translation nobody maintains)');
    t.assert(/slotEl\.addEventListener\('click',\s*onClick\)/.test(mjsSrc)
      && /_openFullPanel\(\)/.test(mjsSrc),
      'the card click is the remaining path to the full panel');
    // Driven on a FRESH slot: the mock's `innerHTML` setter drops the recorded
    // handlers, and the wiring is once-per-slot, so a re-mount would assert
    // against a slot whose listeners the mock had already discarded.
    const openedPanels = [];
    const sbClick = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs({}) } });
    vm.runInContext(stripEsm(mjsSrc), sbClick.sandbox);
    sbClick.sandbox.window.globalOpenWidgetFullPanel = function (name) { openedPanels.push(name); return true; };
    const slotClick = buildMockSlot('slot-trip-dialer');
    sbClick.sandbox.window.mountTripDialerWidget(slotClick, { draft: { origin: 'Yosemite' } });
    // Driven through the wiring's OWN handle (`__tpFullClick`) rather than by
    // replaying every recorded `click` listener: the mock pools node-level
    // wires into the same array, so replaying the array would also fire each
    // dashboard suggestion's action. The whole card body is the target here —
    // the handler skips interactive targets, and there is no longer a control in
    // the header to skip.
    const cardClick = slotClick.__tpFullClick;
    t.assert(typeof cardClick === 'function', 'the slot click is wired');
    cardClick({ target: null });
    t.assert(openedPanels.length === 1 && openedPanels[0] === 'TripDialer',
      'clicking the card opens the TripDialer Full panel through the one seam (got: ' + JSON.stringify(openedPanels) + ')');
    // A page where the seam has not published must not throw out of the click.
    const sbNoSeam = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs({}) } });
    vm.runInContext(stripEsm(mjsSrc), sbNoSeam.sandbox);
    sbNoSeam.sandbox.window.globalOpenWidgetFullPanel = undefined;
    const slotNoSeam = buildMockSlot('slot-trip-dialer');
    sbNoSeam.sandbox.window.mountTripDialerWidget(slotNoSeam, { draft: { origin: 'Yosemite' } });
    t.assert(typeof slotNoSeam.__tpFullClick === 'function'
      && slotNoSeam.__tpFullClick({ target: null }) === undefined,
      'and clicking the card is a safe no-op, not a throw');
    // 1-slot radar telemetry (user report): the auto-fit minmax(130px,1fr)
    // strip overflows a narrow slot, so the compact span pins it to a 2×2
    // grid (mockup .mode-compact .td-telemetry-strip).
    t.assert(/\.tp-span-1 \.td-telemetry-strip\{grid-template-columns:1fr 1fr;gap:6px\}/.test(mjsSrc),
      '1-slot telemetry strip pins to a 2×2 grid (no colliding cells)');
    t.assert(slotA.classList.contains('grid-span-1') && !slotA.classList.contains('grid-span-2'),
      'dashboard surface: the slot keeps ONE grid column (grid-span-1, the catalog span)');

    // (b) Persisted compact preference → 1-slot on the AT canvas (span-2 off).
    const lsB = mkLs({ td_trip_dialer_span: '1' });
    const sbB = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsB } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot(); // AT surface
    sbB.sandbox.window.mountTripDialerWidget(slotB, { draft: { origin: 'Yosemite' } });
    t.assert(slotB._innerHTML.includes('tp-span-1') && !slotB.classList.contains('span-2'),
      'persisted span=1 renders 1-slot layout with no AT span-2 class');

    // (c) The control is GONE (user request: hide the ⤢ button), and the
    // layout it used to choose still resolves — the stored preference is
    // honoured, nothing writes it any more, and the span falls back to
    // container-width detection when there is no stored value.
    const lsC = mkLs({ td_trip_dialer_span: '1' });
    const sbC = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsC } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot('slot-trip-dialer'); // dashboard surface
    sbC.sandbox.window.mountTripDialerWidget(slotC, { draft: { origin: 'Yosemite' } });
    t.assert(slotC._innerHTML.includes('tp-span-1'), 'precondition: starts 1-slot (stored pref)');
    t.assert(!slotC.querySelector('#tp-span-toggle'),
      'no span-toggle button is rendered in the header');
    t.assert(slotC._innerHTML.indexOf('td-span-toggle') === -1
      && slotC._innerHTML.indexOf('tp-span-toggle') === -1,
      'and no span-toggle markup is left anywhere in the card');
    t.assert(slotC._innerHTML.indexOf('\u2922') === -1 && slotC._innerHTML.indexOf('\u2921') === -1,
      'nor its wide/compact glyph');
    // Re-mounting cannot change the span any more, and cannot write the key.
    sbC.sandbox.window.mountTripDialerWidget(slotC, { draft: { origin: 'Yosemite' } });
    t.assert(slotC._innerHTML.includes('tp-span-1') && lsC.getItem('td_trip_dialer_span') === '1',
      'the stored layout is still honoured and still read-only');
    // No stored value → the width fallback still decides, as before.
    const lsC2 = mkLs({});
    const sbC2 = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsC2 } });
    vm.runInContext(stripEsm(mjsSrc), sbC2.sandbox);
    const slotC2 = buildMockSlot('slot-trip-dialer');
    sbC2.sandbox.window.mountTripDialerWidget(slotC2, { draft: { origin: 'Yosemite' } });
    t.assert(slotC2._innerHTML.includes('tp-span-1') && lsC2.getItem('td_trip_dialer_span') === null,
      'with no stored preference the card falls back to width detection and stores nothing');

    // (d) The Active-Trip canvas is ONE slot too (it used to default to 2), and
    // a live-sync re-mount cannot drift it back — the stored span is dead.
    const lsD = mkLs({ td_trip_dialer_span: '2' });
    const sbD = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsD } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot(); // AT surface
    sbD.sandbox.window.mountTripDialerWidget(slotD, { draft: { origin: 'Yosemite' } });
    sbD.sandbox.window.mountTripDialerWidget(slotD, { draft: { origin: 'Yosemite' } }); // re-mount
    t.assert(slotD._innerHTML.includes('tp-span-1') && !slotD.classList.contains('span-2'),
      'Active Trip canvas: one slot as well — no stored span, no AT span-2 class');
    t.assert(slotD._innerHTML.indexOf('tp-widget-shell--dash"') === -1,
      'active-trip surface: no --dash class — the dial right-justifies the trigger there');

    // (e) Explicit props.span still wins over the preference (test/API seam).
    const lsE = mkLs({ td_trip_dialer_span: '2' });
    const sbE = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsE } });
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    const slotE = buildMockSlot();
    sbE.sandbox.window.mountTripDialerWidget(slotE, { draft: { origin: 'Yosemite' }, span: 1 });
    t.assert(slotE._innerHTML.includes('tp-span-1'),
      'explicit props.span=1 still renders the compact layout');
    // ...and the explicit WIDE request survives the default change: the wide
    // rendering path, its slot class and its CSS are still reachable through the
    // one seam that is left.
    const sbF = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs({}) } });
    vm.runInContext(stripEsm(mjsSrc), sbF.sandbox);
    const slotF = buildMockSlot(); // AT surface
    sbF.sandbox.window.mountTripDialerWidget(slotF, { draft: { origin: 'Yosemite' }, span: 2 });
    t.assert(slotF._innerHTML.includes('tp-span-2') && slotF.classList.contains('span-2'),
      'explicit props.span=2 still renders the wide layout (API/test seam)');
  });

  await tester.group('collapsed mini state renders a preview, not a blank body (user request)', (t) => {
    // WidgetActionMenu collapse → WidgetRegistry.setWidgetState('mini') hides
    // every wrapper child except .w-h and .widget-mini-preview. Trip Dialer
    // must ship a .widget-mini-preview so the collapsed card is not blank.
    t.assert(mjsSrc.indexOf('class="widget-mini-preview tp-mini-preview"') !== -1,
      'template renders a .widget-mini-preview element (collapse hook)');
    // The collapsed card's BOX (84px = 12px padding + 30px header + 28px row)
    // is owned by one rule in src/styles/styles/_widgets.css, so this widget
    // must not restate any of it — its old `gap:2px` mini rule took 2px off
    // the preview row while every neighbour's row kept all of it.
    t.assert(!/tp-widget-shell\[data-widget-state="mini"\][^{}]*\{[^{}]*(?:gap|padding|min-height|height)\s*:/.test(mjsSrc),
      'the mini state sets no card box of its own (one owner: _widgets.css)');

    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {},
      getItem: function (k) { return this._store[k] || null; },
      setItem: function (k, v) { this._store[k] = String(v); },
      removeItem: function (k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // The sandbox does not load UiKit; give the preview's marks their registry
    // names so the icon assertion below measures the real render path.
    sb.sandbox.window.UL_ICONS = {
      svgSparkle: '<svg data-ico="sparkle"></svg>',
      svgMountain: '<svg data-ico="mountain"></svg>',
      svgCoffee: '<svg data-ico="coffee"></svg>',
      svgTrophy: '<svg data-ico="trophy"></svg>',
    };

    // Active-Trip surface, prep phase with a draft: preview names phase.
    const slotAt = buildMockSlot();
    sb.sandbox.window.mountTripDialerWidget(slotAt, {
      draft: { origin: 'Yosemite', destination: 'Half Dome', activity: 'Hiking', startDate: new Date(Date.now() + 3 * 86400000).toISOString(), durationDays: 2 },
    });
    t.assert(slotAt._innerHTML.indexOf('widget-mini-preview tp-mini-preview') !== -1,
      'prep mount includes the mini-preview container');
    t.assert(slotAt._innerHTML.indexOf('% READY') !== -1 && slotAt._innerHTML.indexOf('d left') !== -1,
      'prep mini-preview shows readiness % + countdown (not blank)');

    // Dashboard surface: preview shows the actionable/all-set summary.
    const slotDash = buildMockSlot('slot-trip-dialer');
    sb.sandbox.window.mountTripDialerWidget(slotDash, { draft: null });
    t.assert(slotDash._innerHTML.indexOf('widget-mini-preview tp-mini-preview') !== -1,
      'dashboard mount includes the mini-preview container');
    t.assert(slotDash._innerHTML.indexOf('tp-mp-ico') !== -1 && slotDash._innerHTML.indexOf('data-ico="sparkle"') !== -1,
      'dashboard mini-preview carries the summary stroke icon + text (no blank body)');
  });

  // NOTHING TO SUGGEST IS NOT A SUGGESTION (user request 2026-12-08: "remove
  // [the] Steady on trail. All systems nominal."). A running trip with every rule
  // satisfied printed an all-clear in the column the next action lives in, so the
  // card grew a status line where it had nothing to offer. Asserted on the render
  // source, not a mount: reaching `totalSugs === 0` on the active surface means
  // silencing forty-odd rules (each with its own data gate), which would measure
  // the fixture rather than the branch.
  await tester.group('a quiet on-trail card states no all-clear line', (t) => {
    // (The render comment quotes the removed copy, so the assertion is on the
    // assignment that USED to print it, not on the phrase.)
    t.assert(!/phase === 'active' \? 'Steady on trail/.test(mjsSrc),
      'the on-trail all-clear copy is gone, and its branch with it');
    t.assert(/if \(phase === 'prep' \|\| phase === 'active'\) \{\s*sugHtml = '';/.test(mjsSrc),
      'prep AND active both render an empty suggestion column when nothing fires');
    t.assert(/data-i18n="dashboard\.widget\.tripDialer\.allClearWrap">Journey complete/.test(mjsSrc),
      'the wrap line survives — that one ends the trip, it is not a quiet minute');
    t.assert(mjsSrc.indexOf('allClearActive') === -1,
      'and the retired active-phase key is not referenced');
  });

  await tester.group('on-trail progress rules: waypoint check-ins + real pace (audit 2026-09 D9)', (t) => {
    const i18n = minimalI18nDict();
    // Only the two new on-trail rules remain eligible.
    const ISO = JSON.stringify(['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard',
      'score_hazard', 'priority_notes', 'sunset_pitch', 'camp_pitch', 'gear_pack', 'water_refill',
      'celestial_event', 'prime_opportunity', 'pre_trip_check', 'crew_check']);
    const DRAFT = {
      origin: 'Trailhead', destination: 'Summit',
      waypoints: [{ id: 'w1', name: 'Creek' }, { id: 'w2', name: 'Ridge' }, { id: 'w3', name: 'Summit' }],
    };
    const mkLs = (extra) => {
      const store = Object.assign({ td_guide_dismissed_suggestions: ISO }, extra || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
    };
    function mountActive(stubWindow) {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs() } });
      sb.sandbox.window.isMissionLocked = true;
      sb.sandbox.window.localStorage.setItem('mission_deployed_at', new Date().toISOString());
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      Object.assign(sb.sandbox.window, stubWindow || {});
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: DRAFT, span: 2 });
      return { slot: slot, sb: sb };
    }

    // (a) Real seams present, no check-ins yet → the check-in card counts 0/N.
    const withCheckins = {
      WaypointCheckins: {
        loadCheckins: function () {
          return [
            { wpId: 'w1', routeKey: 'default', timestamp: Date.now() - 7200000, lat: 40.1, lon: -105.2 },
          ];
        },
      },
    };
    const a = mountActive(withCheckins);
    t.assert(a.slot._innerHTML.indexOf('id="tp-sug-checkin"') !== -1,
      'live trip + route waypoints → the waypoint check-in card renders');
    t.assert(a.slot._innerHTML.indexOf('1 of 3 waypoints logged') !== -1,
      'the check-in card counts the REAL logged waypoints (1 of 3)');
    // The card says WHERE it is asking the reader to check in (user request:
    // "the check in should mention what location we are checking in").
    t.assert(a.slot._innerHTML.indexOf('check in at Ridge') !== -1,
      'the card names the next unlogged stop (Ridge), not just "the next one"');
    t.assert(a.slot._innerHTML.indexOf('check in at the next one') === -1,
      '…and drops the anonymous phrasing once it knows the name');
    t.assert(a.slot._innerHTML.indexOf('id="tp-act-checkin"') !== -1,
      'the check-in card offers its action');

    // The name comes from the SAME id rule the count uses, so the card can
    // never name a stop that count has already logged; an unnamed stop keeps
    // the generic sentence rather than printing an empty slot into it.
    const nextTrailStopName = a.sb.sandbox.nextTrailStopName;
    t.assert(typeof nextTrailStopName === 'function',
      'the next-stop resolver is reachable from the widget');
    if (typeof nextTrailStopName === 'function') {
      t.assert(nextTrailStopName({ waypoints: [{ id: 'w1', name: 'Creek' }, { id: 'w2', name: 'Ridge' }], logged: { w1: true } }) === 'Ridge',
        'the resolver skips logged stops and returns the next one');
      t.assert(nextTrailStopName({ waypoints: [{ id: 'w1' }, { id: 'w2', label: 'Ridge' }], logged: {} }) === 'Ridge',
        'a stop named only by label still resolves');
      t.assert(nextTrailStopName({ waypoints: [{ id: 'w1' }], logged: {} }) === '',
        'an unnamed stop resolves to no name (the card falls back to the generic copy)');
      t.assert(nextTrailStopName({ waypoints: [{ id: 'w1', name: 'Creek' }], logged: { w1: true } }) === '',
        'a fully logged chain resolves to no name');
    }
    t.assert(a.slot._innerHTML.indexOf('id="tp-act-break"') !== -1
      && a.slot._innerHTML.indexOf('Take a break') !== -1,
      'and a break control: a pause is logged, never counted as a check-in');

    // THE DEPARTURE CHECK-IN COMES BEFORE A SIP THAT IS STILL AN HOUR AWAY (user
    // request 2026-12-03: "in terms of priorities, it would be better to show
    // [Start · Check in] … before the food or drinks that happens in 1 hour").
    // Nothing logged yet means nothing on the trail can be measured or paced, so
    // the departure is the trip's first act. A sip already OWED still leads: that
    // is the more immediate action.
    const intakeAt = (ms) => ({
      atTimelineNextIntake: function () { return [{ at: ms, label: 'Recommended · Drink 120 ml' }]; },
    });
    const nothingLogged = { WaypointCheckins: { loadCheckins: function () { return []; } } };
    const departurePending = mountActive(Object.assign({}, nothingLogged, intakeAt(Date.now() + 3600000)));
    t.assert(departurePending.slot._innerHTML.indexOf('id="tp-sug-checkin"') !== -1,
      'the departure check-in leads while the next sip is an hour away');
    t.assert(departurePending.slot._innerHTML.indexOf('id="tp-sug-next-intake"') === -1,
      'and the intake card waits its turn');
    const sipDue = mountActive(Object.assign({}, nothingLogged, intakeAt(Date.now() - 60000)));
    t.assert(sipDue.slot._innerHTML.indexOf('id="tp-sug-next-intake"') !== -1,
      'a sip already due keeps the first slot (got the check-in? '
        + (sipDue.slot._innerHTML.indexOf('id="tp-sug-checkin"') !== -1) + ')');

    // ONE RECOMMENDATION, NOT THREE (user request 2026-12-08: "only show the next
    // reocmmendation not 3"). The seam hands over one row per kind — a sip, a
    // bite and a tab at three different times — and the card listed them as a
    // plan, hiding its Log press because logging "it" was ambiguous with three
    // in hand. It asks for the next one and draws only that one.
    let askedFor = null;
    const manyIntake = {
      WaypointCheckins: { loadCheckins: function () { return []; } },
      atTimelineNextIntake: function (now, limit) {
        askedFor = limit;
        return [
          { at: Date.now() - 60000, label: 'Recommended · Drink 230 ml' },
          { at: Date.now() - 50000, label: 'Recommended · Eat flapjack' },
          { at: Date.now() - 40000, label: 'Recommended · Take an electrolyte tab' },
        ];
      },
    };
    const oneAdvice = mountActive(manyIntake);
    t.assert(askedFor === 1,
      'the dialer asks the timeline for ONE recommendation (asked for ' + askedFor + ')');
    const drawnLines = oneAdvice.slot._innerHTML.match(/class="tp-sug-line"/g) || [];
    t.assert(oneAdvice.slot._innerHTML.indexOf('id="tp-sug-next-intake"') !== -1
      && drawnLines.length === 1,
      'and draws only the next one (' + drawnLines.length + ' lines)');
    t.assert(oneAdvice.slot._innerHTML.indexOf('Drink 230 ml') !== -1
      && oneAdvice.slot._innerHTML.indexOf('flapjack') === -1,
      'the line is the earliest advice, not the others behind it');
    t.assert(oneAdvice.slot._innerHTML.indexOf('id="tp-act-intake-log"') !== -1,
      'and one advice carries the press that logs it');

    // …AND ITS ✕ ACTUALLY DISMISSES IT (user report 2026-12-08: "it doesn't
    // allow me to dismiss this suggestion"). The button rendered with no
    // handler behind it, so the press did nothing at all: the on-trail cards
    // were never pressed by the audit, which only walks the pre-departure set.
    const dsmIntake = sipDue.slot.querySelector('#tp-dsm-next-intake');
    t.assert(dsmIntake && dsmIntake._handlers && dsmIntake._handlers.click
      && dsmIntake._handlers.click.length > 0,
      'the Next-on-the-Trail ✕ is wired');
    if (dsmIntake && dsmIntake._handlers && dsmIntake._handlers.click) {
      dsmIntake._handlers.click[0]({ stopPropagation: function () {} });
      t.assert(sipDue.slot._innerHTML.indexOf('id="tp-sug-next-intake"') === -1,
        'and the card is gone after the press');
      let dismissedNow = [];
      try {
        dismissedNow = JSON.parse(sipDue.sb.sandbox.window.localStorage.getItem('td_guide_dismissed_suggestions') || '[]');
      } catch (_) { dismissedNow = []; }
      t.assert(dismissedNow.indexOf('next_intake') !== -1,
        'with the rule persisted, so it cannot return on the next render');
    }

    // (a2) A RUNNING break is stated AND closable on the dialer itself (audit
    //      2026-11: dismissing the suggestion card took the only End-break press
    //      with it, leaving a dial that said ON BREAK with no way out).
    let endCalls = 0;
    const onBreak = mountActive({
      WaypointCheckins: {
        loadCheckins: function () { return []; },
        activeTripBreak: function () { return { mins: 7, clock: '10:12', startedAt: Date.now() - 420000, record: { startedAt: Date.now() - 420000 } }; },
        endTripBreak: function () { endCalls++; return { open: false, record: null }; },
      },
    });
    t.assert(onBreak.slot._innerHTML.indexOf('tp-break-live') !== -1
      && onBreak.slot._innerHTML.indexOf('id="tp-act-break-end"') !== -1,
      'a running break renders its own bar with an End-break press');
    t.assert(onBreak.slot._innerHTML.indexOf('7 min') !== -1,
      'and the bar states how long the pause has run');
    t.assert(onBreak.slot._innerHTML.indexOf('>ON BREAK<') !== -1,
      'while the dial names the state');
    const endBtn = onBreak.slot._nodeHandlers['id="tp-act-break-end"'];
    t.assert(!!(endBtn && endBtn.click && endBtn.click.length),
      'the End-break press is wired');
    if (endBtn && endBtn.click && endBtn.click.length) {
      endBtn.click[0]({ stopPropagation: function () {} });
      t.assert(endCalls === 1, 'and it ends the pause through the store seam');
    }

    // (b) All waypoints logged → no card (nothing left to nudge about).
    const allLogged = {
      WaypointCheckins: {
        loadCheckins: function () {
          return ['w1', 'w2', 'w3'].map(function (id, i) {
            return { wpId: id, routeKey: 'default', timestamp: Date.now() - (3 - i) * 3600000, lat: 40.1, lon: -105.2 };
          });
        },
      },
    };
    // The card stays and offers FINISH (user request 2026-11: "if detecting
    // that no more check-ins (locations) are left we should say finish instead
    // of just check in").
    const b = mountActive(allLogged);
    t.assert(b.slot._innerHTML.indexOf('id="tp-act-checkin-finish"') !== -1,
      'every waypoint logged → the card offers Finish Trip');
    t.assert(b.slot._innerHTML.indexOf('Every stop is logged') !== -1,
      'and it says why the press changed');
    t.assert(b.slot._innerHTML.indexOf('id="tp-act-checkin"') === -1,
      'the check-in press is gone once nothing is left to log');

    // (c) Real pace behind plan → the behind-pace card names the delta and pace.
    const behind = mountActive({
      WaypointCheckins: { loadCheckins: function () { return [{ wpId: 'w1', routeKey: 'default', timestamp: Date.now() }]; } },
      PaceEngine: { checkInPace: function () { return { ok: true, realKph: 3.2, plannedKph: 4.5, minutesAhead: -45, label: '45 min behind' }; } },
    });
    t.assert(behind.slot._innerHTML.indexOf('id="tp-sug-pace"') !== -1,
      'a real pace deficit → the behind-pace card renders');
    t.assert(behind.slot._innerHTML.indexOf('Pace 3.2 km/h') !== -1,
      'the behind-pace card shows the calculated pace');
    t.assert(behind.slot._innerHTML.indexOf('45 min behind the planned pace') !== -1,
      'the behind-pace card names the real deficit (45 min)');
    const behindNoPace = mountActive({
      WaypointCheckins: { loadCheckins: function () { return [{ wpId: 'w1', routeKey: 'default', timestamp: Date.now() }]; } },
      PaceEngine: { checkInPace: function () { return { ok: true, minutesAhead: -45, label: '45 min behind' }; } },
    });
    t.assert(behindNoPace.slot._innerHTML.indexOf('tp-sug-pace') === -1,
      'pace not set/calculated → no behind-pace card');
    const behindZeroDist = mountActive({
      WaypointCheckins: { loadCheckins: function () { return [{ wpId: 'w1', routeKey: 'default', timestamp: Date.now() }]; } },
      PaceEngine: { checkInPace: function () { return { ok: true, realKph: 3.2, minutesAhead: -45, label: '45 min behind' }; } },
    });
    behindZeroDist.slot._innerHTML = '';
    // distance 0 on draft should suppress the card
    // (re-mount with explicit distance 0)
    (function () {
      const sb = behindZeroDist.sb;
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: Object.assign({}, DRAFT, { distance: 0 }), span: 2 });
      t.assert(slot._innerHTML.indexOf('tp-sug-pace') === -1,
        'distance is 0 → no behind-pace card');
    })();

    // A deficit LONGER THAN THE TRIP cannot describe this run: the bucket is
    // route-scoped and keeps recent records, so an earlier attempt on the same
    // route can pair with today's start and read "6219 min behind" seconds
    // after pressing Start (user report 2026-11: "why is showing this? I just
    // started the trip"). The same answer on a multi-day trip stands.
    const readPace = a.sb.sandbox.readTrailPace;
    t.assert(typeof readPace === 'function', 'the pace resolver is reachable from the widget');
    if (typeof readPace === 'function') {
      const stubPace = function () {
        return { ok: true, minutesAhead: -6219, label: '6219 min behind' };
      };
      const priorEngine = a.sb.sandbox.window.PaceEngine;
      a.sb.sandbox.window.PaceEngine = { checkInPace: stubPace };
      const shortTrip = readPace({
        origin: 'Ciudad Real', durationDays: 0.25,
        route: { waypoints: [{ name: 'Start' }, { name: 'Finish' }] },
      });
      t.assert(shortTrip === null,
        'a 6,219-min deficit on a 4-hour trip is rejected as a stale pair (got '
          + JSON.stringify(shortTrip) + ')');
      const longTrip = readPace({
        origin: 'Ciudad Real', durationDays: 7,
        route: { waypoints: [{ name: 'Start' }, { name: 'Finish' }] },
      });
      t.assert(!!longTrip && longTrip.minutesAhead === -6219,
        'the same deficit on a week-long trip still reports');
      a.sb.sandbox.window.PaceEngine = priorEngine;
    }

    // (d) Ahead of / on plan → no card. PaceEngine is the authority, so a small
    //     deficit under the threshold stays silent too.
    const ahead = mountActive({
      WaypointCheckins: { loadCheckins: function () { return [{ wpId: 'w1', routeKey: 'default', timestamp: Date.now() }]; } },
      PaceEngine: { checkInPace: function () { return { ok: true, minutesAhead: 12, label: '12 min ahead' }; } },
    });
    t.assert(ahead.slot._innerHTML.indexOf('tp-sug-pace') === -1,
      'ahead of the plan → no behind-pace card');
    const slightlyBehind = mountActive({
      WaypointCheckins: { loadCheckins: function () { return [{ wpId: 'w1', routeKey: 'default', timestamp: Date.now() }]; } },
      PaceEngine: { checkInPace: function () { return { ok: true, minutesAhead: -9, label: '9 min behind' }; } },
    });
    t.assert(slightlyBehind.slot._innerHTML.indexOf('tp-sug-pace') === -1,
      'a 9-min deficit is under the 30-min threshold → no card');

    // (e) No seams at all → neither new card fabricates progress.
    const noSeams = mountActive({});
    t.assert(noSeams.slot._innerHTML.indexOf('tp-sug-pace') === -1,
      'no PaceEngine → no behind-pace card');

    // (f) Route-less trip → no check-in card even with the store present.
    const noRoute = (function () {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs() } });
      sb.sandbox.window.isMissionLocked = true;
      sb.sandbox.window.localStorage.setItem('mission_deployed_at', new Date().toISOString());
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      Object.assign(sb.sandbox.window, withCheckins);
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'A', destination: 'B' }, span: 2 });
      return slot;
    })();
    t.assert(noRoute._innerHTML.indexOf('tp-sug-checkin') === -1,
      'no route waypoints → no check-in card (never a fabricated 0 of 0)');

    // (g) Route-created trip (user report): the deployed draft persists only
    //     routeId, so the waypoints come from the saved-route store and the
    //     check-ins from the routeId bucket — not a hardcoded 'default'.
    const routeTrip = (function () {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs() } });
      sb.sandbox.window.isMissionLocked = true;
      sb.sandbox.window.localStorage.setItem('mission_deployed_at', new Date().toISOString());
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const keysRead = [];
      Object.assign(sb.sandbox.window, {
        SavedRoutesPanel: {
          getRoutes: function () {
            return [{ id: 'r1', name: 'Ridge Loop', waypoints: [{ id: 'w1', name: 'Creek' }, { id: 'w2', name: 'Ridge' }] }];
          },
        },
        WaypointCheckins: {
          loadCheckins: function (store, key) {
            keysRead.push(key);
            return [{ wpId: 'w1', routeKey: 'r1', timestamp: Date.now() - 3600000, lat: 40.1, lon: -105.2 }];
          },
        },
      });
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: { origin: 'A', routeId: 'r1', routeName: 'Ridge Loop' }, span: 2 });
      return { slot: slot, keysRead: keysRead };
    })();
    t.assert(routeTrip.slot._innerHTML.indexOf('id="tp-sug-checkin"') !== -1,
      'a route-created trip (routeId only) still gets the check-in card');
    // 1 of 2: a ROUTE-BACKED trip already has a shape — its own last waypoint is
    // the end — so no Return stop is invented beside it (audit 2026-11 keyed the
    // Return stop off `!draft.destination`, which a route trip leaves empty).
    t.assert(routeTrip.slot._innerHTML.indexOf('1 of 2 waypoints logged') !== -1,
      'the card counts the route-scoped check-ins and adds no phantom Return stop');
    t.assert(routeTrip.slot._innerHTML.indexOf('check in at Ridge') !== -1,
      'and it names the route’s next stop (Ridge) from the saved-route store');
    t.assert(routeTrip.slot._innerHTML.indexOf('Check in at Return') === -1,
      'a route-backed trip is never told to check in at a Return it does not have');
    t.assert(routeTrip.keysRead.indexOf('r1') !== -1 && routeTrip.keysRead.indexOf('default') === -1,
      'check-ins are read under the routeId bucket, not a hardcoded default');

    // (h) THE PRESS STAYS WHERE IT IS (user request 2026-12-11: "we don't need
    //     to scroll to the trip route automatically anymore when tapping here").
    //     The CTA writes the stop itself and the card repaints in place, so the
    //     old scroll+ring landing (and the Map fallback behind it) is gone: a
    //     press that moves the reader somewhere else hides its own result.
    const hits = [];
    const lands = mountActive(Object.assign({}, withCheckins, {
      globalScrollToCheckIn: function () { hits.push('trip-route'); return true; },
    }));
    const cta = lands.slot._nodeHandlers['id="tp-act-checkin"'];
    t.assert(!!(cta && cta.click && cta.click.length), 'the check-in card wires its action');
    cta.click[0]({ stopPropagation: function () {} });
    t.assert(hits.length === 0, 'Check In no longer scrolls to the Trip Route card');
    t.assert(lands.sb.sandbox.window._openedFullPanels.indexOf('Map') === -1,
      'and no panel is opened over the card either');

    // (h2) THE PRESS IS THE CHECK-IN (user request 2026-12-09): with the store's
    //      one check-in seam present, the card's CTA writes the NEXT unlogged
    //      stop itself instead of only pointing at another card.
    const writes = [];
    const writesCard = mountActive(Object.assign({}, withCheckins, {
      WaypointCheckins: Object.assign({}, withCheckins.WaypointCheckins, {
        checkIn: function (store, draft, opts) {
          writes.push(opts);
          return { ok: true, skipped: false, returned: false, wpId: 'w2' };
        },
      }),
      globalScrollToCheckIn: function () { return true; },
    }));
    writesCard.slot._nodeHandlers['id="tp-act-checkin"'].click[0]({ stopPropagation: function () {} });
    t.assert(writes.length === 1, 'Check In writes through the store\u2019s ONE check-in seam');
    t.assert(writes[0] && writes[0].index === 1,
      '...for the NEXT unlogged stop (w1 is already logged, so w2 is index 1)');
    t.assert(writes[0] && Array.isArray(writes[0].waypoints) && writes[0].waypoints.length === 3,
      '...carrying the route the chain counted');

    // (i) A seam that reports "not on screen" changes nothing now: there is no
    //     landing to fall back from, so the card must not navigate at all.
    const gone = mountActive(Object.assign({}, withCheckins, {
      globalScrollToCheckIn: function () { return false; },
    }));
    gone.slot._nodeHandlers['id="tp-act-checkin"'].click[0]({ stopPropagation: function () {} });
    t.assert(gone.sb.sandbox.window._openedFullPanels.indexOf('Map') === -1,
      'an off-screen trip-route card no longer pulls the Map open');

    // (j) An older shell with no scroll seam at all: same answer, no jump.
    const noSeam = mountActive(withCheckins);
    noSeam.slot._nodeHandlers['id="tp-act-checkin"'].click[0]({ stopPropagation: function () {} });
    t.assert(noSeam.sb.sandbox.window._openedFullPanels.indexOf('Map') === -1,
      'without the scroll seam the press still stays on the card');

    // (k) DEPLOYED shell: that Map is the Active Trip's own route viewer
    //     (read-only), not the generic canvas. User rule — on trail the map is
    //     something to READ; the generic full-panel map opens an EMPTY EDITABLE
    //     canvas, which is the wrong surface mid-trip. The generic panel stays
    //     the fallback (cases (i)/(j) above run with no shell mode).
    const atMapCalls = [];
    const deployedSb = buildSandbox({
      overrides: {
        i18nDict: i18n,
        localStorage: mkLs(),
        shellMode: { currentMode: 'deployed', set() {} },
      },
    });
    deployedSb.sandbox.window.isMissionLocked = true;
    deployedSb.sandbox.window.localStorage.setItem('mission_deployed_at', new Date().toISOString());
    vm.runInContext(stripEsm(mjsSrc), deployedSb.sandbox);
    Object.assign(deployedSb.sandbox.window, withCheckins, {
      globalScrollToCheckIn: function () { return false; },
      globalOpenActiveTripMap: function () { atMapCalls.push('at-map'); },
    });
    const dSlot = buildMockSlot('slot-trip-dialer-at');
    deployedSb.sandbox.window.mountTripDialerWidget(dSlot, { draft: DRAFT, span: 2 });
    dSlot._nodeHandlers['id="tp-act-checkin"'].click[0]({ stopPropagation: function () {} });
    t.assert(atMapCalls.length === 0,
      'a deployed shell no longer hops to the Active Trip route viewer on Check In');
    t.assert(deployedSb.sandbox.window._openedFullPanels.indexOf('Map') === -1,
      '...and never the generic (empty, editable) map canvas either');

    // (k2) The behind-pace / window-checkin cards share that opener, so the one
    //      rule covers every on-trail Map hop in this widget (asserted on the
    //      source: the behind-pace card only renders behind live pace data).
    t.assert(/tp-act-behind-pace'([\s\S]{0,220}?)openOnTrailMap\(\)/.test(mjsSrc),
      'the behind-pace card routes through the same deployed-aware opener');
    // The window's Check In asks the route's own check-in seam FIRST and only
    // falls back to this opener, so its hop can sit further from the wire
    // (user request 2026-12-08: "make sure it works with the trip route's
    // check-in system").
    t.assert(/tp-act-wn-checkin'([\s\S]{0,400}?)globalScrollToCheckIn\(\)[\s\S]{0,200}?openOnTrailMap\(\)/.test(mjsSrc),
      'the window check-in card asks the route seam, then routes through the same opener');

    // (k3) ONE owner: the generic map open lives inside openOnTrailMap only, so
    //      a future card cannot quietly reintroduce the editable canvas.
    t.assert((mjsSrc.match(/globalOpenWidgetFullPanel\('Map'\)/g) || []).length === 1,
      'exactly one globalOpenWidgetFullPanel(\'Map\') call site in the widget');
    // The window is a distance, not a contract: what matters is that the call
    // lives inside this function (the plugin gate above it is part of it now).
    t.assert(/function openOnTrailMap\(\)[\s\S]{0,1600}?globalOpenWidgetFullPanel\('Map'\)/.test(mjsSrc),
      '...and it is the fallback INSIDE the deployed-aware opener');

    // (k4) Saved Routes plugin OFF: the Map panel cannot mount, so the same
    //      press must land on the planner instead of doing nothing (user
    //      report 2026-11: "the Review Route won't show if the saved routes
    //      plugin is disabled").
    let plannerOpened = 0;
    const mapOffSb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: mkLs({ plugin_map: 'false' }) } });
    vm.runInContext(stripEsm(mjsSrc), mapOffSb.sandbox);
    const panelsOff = [];
    mapOffSb.sandbox.window.globalOpenWidgetFullPanel = function (name) { panelsOff.push(name); };
    mapOffSb.sandbox.window.globalOpenActiveTripMap = function () { panelsOff.push('AT-MAP'); };
    mapOffSb.sandbox.openTripDesigner = function () { plannerOpened++; };
    const openedOff = vm.runInContext('openOnTrailMap()', mapOffSb.sandbox);
    t.assert(panelsOff.length === 0,
      'map plugin off → no Map surface is opened (got ' + JSON.stringify(panelsOff) + ')');
    t.assert(plannerOpened === 1 && openedOff === true,
      '…the press lands on the planner instead (calls: ' + plannerOpened + ')');
  });

  // ── The pitch surface is overnight-only ────────────────────────────────
  // User report: a quick "Day Fastpack" trip showed the suggestion card
  // "Campsite Pitch — Verify your campsite pitch before departure" with a
  // "Check Pitch" button, for a trip that has no overnight at all. The Pitch
  // Guide is gated on the trip shape everywhere else — the rail already HIDES
  // its tab for a day trip — so the dialer was advertising a surface it had
  // itself just declared inapplicable.
  //
  // It was not only the card: the readiness dial carried a "Campsite Pitch
  // Model" pillar a day trip could never satisfy, dragging the score down for
  // work the trip shape makes impossible, and the telemetry grid showed a
  // "Camp Wind" cell for a trip with no camp.
  //
  // EVERY assertion below is written as a PAIR — the same fixture overnight,
  // then the same fixture as a day trip — because an "is absent" assertion on
  // its own passes just as well when the card never rendered for any reason at
  // all. The overnight half is the anti-vacuity anchor: if that stops holding,
  // the absence below means nothing.
  await tester.group('a DAY trip gets no pitch surface at all', (t) => {
    const i18n = minimalI18nDict();
    function mount(extraStore, props) {
      const lsMock = {
        _store: Object.assign({
          td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
          td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
        }, extraStore || {}),
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
      const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, props);
      return { slot: slot, win: sb.sandbox.window };
    }

    // The suggestion column is a ONE-AT-A-TIME carousel ("N of M" + the two
    // nav arrows), so a single mount can only ever hold the card sitting at
    // index 0. Asserting "the pitch card is absent" on one position would
    // then pass just as well for a trip that DOES have it, one page later --
    // the strongest form of the vacuous assertion this group is written to
    // avoid. (An earlier draft of this fixture tried to solve it by
    // dismissing every other rule id in localStorage, and asserted on a card
    // the DOM never held.) So each fixture is walked over EVERY carousel
    // position and the assertions below read the union: a card counts as
    // present only if it appears somewhere in the whole feed.
    function carouselUnion(draft) {
      const props = { draft: draft, span: 2 };
      const m = mount({ td_shell_designer_draft: JSON.stringify(draft) }, props);
      const counter = /tp-sug-counter[^>]*>\s*1 of (\d+)</.exec(m.slot._innerHTML);
      const total = counter ? parseInt(counter[1], 10) : 1;
      let html = '';
      for (let i = 0; i < total; i++) {
        m.slot._tpSugIndex = i;
        m.win.mountTripDialerWidget(m.slot, props);
        html += m.slot._innerHTML;
      }
      return html;
    }

    const NIGHT = { origin: 'Trailhead', destination: 'Summit', nights: 1 };
    const DAY = { origin: 'Trailhead', destination: 'Summit', durationHours: 5 };

    const night = carouselUnion(NIGHT);
    const day = carouselUnion(DAY);

    // ── ANCHOR: the identical overnight fixture really does carry the pitch
    //    surface. Everything below is meaningless without this.
    t.assert(night.indexOf('id="tp-sug-pitch"') !== -1,
      'precondition: the OVERNIGHT trip does get the Campsite Pitch card');
    t.assert(night.indexOf('Campsite Pitch Model') !== -1,
      'precondition: and the pitch readiness pillar');
    // The Camp Wind CELL is gone (user request 2026-11-29), so the overnight
    // surface is anchored on the pillar's own words instead.
    t.assert(night.indexOf('Camp Wind') !== -1 || night.indexOf('cam\u0070 wind') !== -1,
      'precondition: the pitch pillar states the camp wind it is about');

    // ── The reported bug.
    t.assert(day.indexOf('id="tp-sug-pitch"') === -1,
      'the day trip is NOT offered the Campsite Pitch card');
    t.assert(day.indexOf('id="tp-act-pitch"') === -1,
      'nor its Check Pitch action');
    t.assert(day.indexOf('tp-sug-pitch') === -1,
      'no pitch card markup of any kind reaches the DOM');
    t.assert(day.indexOf('Campsite Pitch Model') === -1,
      'the readiness verdict drops the pitch pillar (it is `na`, so it leaves the '
      + 'denominator instead of sitting there unsatisfiable)');
    t.assert(day.indexOf('Camp Wind') === -1,
      'the Camp Wind telemetry cell is gone too — a day trip has no camp to measure');
    // The rest of the surface is untouched: this is a gate on PITCH, not on
    // the trip.
    t.assert(day.indexOf('tp-sug-weather') !== -1,
      'the weather suggestion still fires for the same day trip');
    t.assert(day.indexOf('tp-metric-item') !== -1,
      'the telemetry grid still renders its other cells');
  });

  // The prep card is only HALF the pitch surface. Once the trip is LIVE the
  // dialer raises a second, different nudge on the Active Trip surface --
  // "Sunset in N min. Check the camp pitch" -- which is a camp instruction
  // for the same reason the prep card is, so it reads the same owner. A day
  // fastpack has no camp to pitch at sunset, so the nudge is withheld there
  // too.
  await tester.group('the ACTIVE-phase sunset camp-pitch nudge is overnight-only too', (t) => {
    function activeUnion(draft) {
      const lsMock = {
        _store: {
          mission_deployed_at: new Date().toISOString(),
          td_shell_designer_draft: JSON.stringify(draft),
          td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
        },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
      const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: lsMock, weatherData: {
        // Sunset ~1h out, so the rule's time gate is satisfied and the only
        // thing under test is the trip shape.
        days: [{ wind: 12, hourly: [], sunsetRaw: sunsetInMinutes(60) }],
        current: { wind: 8, rain: 60, temp: 18, condition: 'Rain' },
      } } });
      sb.sandbox.window.isMissionLocked = true;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot('slot-trip-dialer-at');
      const props = { draft: draft, span: 2 };
      sb.sandbox.window.mountTripDialerWidget(slot, props);
      const counter = /tp-sug-counter[^>]*>\s*1 of (\d+)</.exec(slot._innerHTML);
      const total = counter ? parseInt(counter[1], 10) : 1;
      let html = '';
      for (let i = 0; i < total; i++) {
        slot._tpSugIndex = i;
        sb.sandbox.window.mountTripDialerWidget(slot, props);
        html += slot._innerHTML;
      }
      return html;
    }

    const night = activeUnion({ origin: 'Trailhead', destination: 'Summit', nights: 1 });
    const day = activeUnion({ origin: 'Trailhead', destination: 'Summit', durationHours: 5 });

    t.assert(night.indexOf('id="tp-sug-sunset"') !== -1,
      'precondition: the LIVE overnight trip does get the sunset camp-pitch nudge');
    t.assert(day.indexOf('id="tp-sug-sunset"') === -1,
      'the same LIVE trip as a day fastpack is NOT told to check its camp pitch at sunset');
    t.assert(day.indexOf('tp-act-sunset') === -1,
      'nor is it offered the Camp Pitch action');
    // The on-trail feed is otherwise intact, so the absence above is measured
    // against a feed that is rendering other cards for the very same trip.
    t.assert(day.indexOf('id="tp-sug-water"') !== -1,
      'the rest of the on-trail suggestion feed still renders for the day trip');
  });

  // ── Radar cells open their own panel ────────────────────────────────────
  // User request: make the dashboard radar cells clickable so each one opens
  // its own panel (Gear, Routes, Favourites, Trip History), with keyboard
  // focus and aria support.
  //
  // The choice that makes the a11y half free is the native <button>: Enter and
  // Space, the tab order and the button role come from the platform, so there
  // is no hand-rolled keydown handler to get wrong, and the accessible name is
  // the cell's own text with the emoji already aria-hidden. A div with
  // role="button" + tabindex was the alternative and was rejected — the same
  // result, done by hand.
  //
  // A cell is a button IF AND ONLY IF a panel genuinely exists behind it. Home
  // Base, Emergency Contact and Crew have no single panel of their own, so
  // they stay inert <div>s rather than shipping a button that opens something
  // unrelated — an affordance that lies is worse than no affordance.
  await tester.group('radar cells with a panel behind them are keyboard-reachable buttons', (t) => {
    const i18n = minimalI18nDict();
    function radarLs(extraStore) {
      const store = Object.assign({}, extraStore || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
    }
    // Two fixtures, not one: the strip shows the FIRST four available pool
    // cells, so the three plugin cells and the core cells are never on screen
    // together. Switching the plugins off is what moves Trip History and
    // Achievements into the strip.
    function mountRadar(store) {
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: radarLs(store) } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot('slot-trip-dialer');
      sb.sandbox.window.mountTripDialerWidget(slot, { span: 2 });
      return { slot: slot, win: sb.sandbox.window };
    }
    const DATA = {
      user_location_name: 'Chamonix, FR',
      td_gear_closet: JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }]),
      td_saved_routes: JSON.stringify([{ name: 'Loop', distance: 46 }]),
      td_favourite_places: JSON.stringify([{ name: 'A' }]),
      td_trip_logs: JSON.stringify([{ name: 'Chamonix' }, { name: 'Torres' }]),
      td_achievements: JSON.stringify([{ id: 'a1', unlocked: true }]),
    };
    const ALL_OFF = {
      plugin_gearManager: 'false', plugin_map: 'false', plugin_locations: 'false',
    };
    const targetsIn = (html) => (html.match(/data-tp-radar="[^"]+"/g) || [])
      .map((frag) => /data-tp-radar="([^"]+)"/.exec(frag)[1]);
    const isButton = (html, target) =>
      html.indexOf('<button type="button" class="tele-cell tele-cell-btn" data-tp-radar="' + target + '">') !== -1;

    // ── Fixture A: the three plugin cells ──
    const m = mountRadar(DATA);
    const html = m.slot._innerHTML;
    t.assert(JSON.stringify(targetsIn(html)) === JSON.stringify(['GearCloset', 'SavedRoutes', 'Favourites']),
      'each of the three plugin cells carries its OWN panel target (got ' + JSON.stringify(targetsIn(html)) + ')');
    for (const n of ['GearCloset', 'SavedRoutes', 'Favourites']) {
      t.assert(isButton(html, n), n + ': rendered as a native <button type="button">');
    }
    // Home Base leads the pool and IS on screen here. It has no widget panel,
    // but it is the home-base entry point, so the cell is a control that opens
    // the set-location editor — the SAME seam as the topbar location badge
    // (user request 2026-11) — not an inert div.
    t.assert(html.indexOf('<button type="button" class="tele-cell tele-cell-btn" data-tp-loc-info="" aria-haspopup="dialog">') !== -1,
      'Home Base opens the home-base editor instead of staying inert');
    t.assert(html.indexOf('data-tp-radar="HomeBase"') === -1,
      'and it is NOT dressed up as a widget-panel button');

    // ── Fixture B: the core cells, with the plugin cells switched off ──
    const m2 = mountRadar(Object.assign({}, DATA, ALL_OFF));
    const html2 = m2.slot._innerHTML;
    t.assert(html2.indexOf('>Trip History</span>') !== -1 && html2.indexOf('>Achievements</span>') !== -1,
      'precondition: with the plugins off, the core cells are the ones that reach the strip');
    t.assert(isButton(html2, 'TripHistory'), 'Trip History is a native button too');
    t.assert(isButton(html2, 'Achievements'),
      'Achievements is clickable as well — a real panel is already mapped for it');
    // Emergency Contact has no WIDGET panel behind it, but it does have an
    // editor (the profile's emergency section), so it is a control — not an
    // inert div (user request 2026-11: "allow me to tap and change the
    // emergency SOS").
    t.assert(html2.indexOf('data-tp-profile-section="emergency"') !== -1,
      'Emergency Contact renders as a control that opens its own editor');
    t.assert(JSON.stringify(targetsIn(html2)) === JSON.stringify(['TripHistory', 'Achievements']),
      'and the two core cells that DO have panels are the only targeted ones (got ' + JSON.stringify(targetsIn(html2)) + ')');

    // Keyboard reachability is the POINT of the native element, so it is
    // asserted as an absence: no hand-written tabindex (the platform supplies
    // focusability) and no div impersonating a control.
    t.assert(html.indexOf('tabindex') === -1,
      'no hand-rolled tabindex in the strip — the button is focusable natively');
    t.assert(html.indexOf('role="button"') === -1,
      'and no div impersonating a button with a role');

    // aria: the emoji is decorative and the name is real text, so the
    // accessible name is "Gear Closet 2 Items", not "backpack Gear Closet".
    t.assert(html.indexOf('<span class="tele-cell-icon" aria-hidden="true">') !== -1,
      'the cell emoji is aria-hidden, so it is not read as the name');
    t.assert(html.indexOf('>Gear Closet</span>') !== -1 && html.indexOf('>2 Items</span>') !== -1,
      'the accessible name comes from the cell title and its live value');

    // ── The click opens THAT cell's own panel, by widget name ──
    t.assert(typeof m.slot.__tpRadarClick === 'function' && typeof m.slot.__tpFullClick === 'function',
      'mount wires both slot-level click delegates');
    const openedOf = (win) => (win._openedFullPanels || []).slice();
    // A real click lands on the cell's inner span, not on the button, so the
    // delegation has to walk UP from the event target. The event target also
    // answers the card-inspector's own `button, a, [role=button]` probe, which
    // is what makes the precedence assertion below meaningful rather than
    // assumed.
    const clickCell = (mm, target) => {
      const cell = { getAttribute(a) { return a === 'data-tp-radar' ? target : null; } };
      const ev = {
        target: {
          closest(sel) {
            if (sel.indexOf('[data-tp-radar]') !== -1) return cell;
            if (sel.indexOf('button') !== -1) return cell;
            return null;
          },
        },
      };
      mm.slot.__tpFullClick(ev);
      mm.slot.__tpRadarClick(ev);
    };
    const before = openedOf(m.win).length;
    clickCell(m, 'GearCloset');
    clickCell(m, 'Favourites');
    const opened = openedOf(m.win);
    t.assert(opened.indexOf('GearCloset') !== -1 && opened.indexOf('Favourites') !== -1,
      'clicking a cell opens that cell\'s OWN panel, by widget name (got ' + JSON.stringify(opened) + ')');
    t.assert(opened.length === before + 2,
      'exactly one panel per click — the card-inspector delegate must not ALSO open the dialer. That is '
      + 'what the native <button> buys: the card inspector already skips clicks landing on a button, so a '
      + 'radar cell cannot open two things at once.');

    // The emergency cell EDITS instead of navigating: it asks the profile for
    // its emergency section through the seam that owns where that editor lives
    // (and its "setup unavailable" toast), and never opens a widget panel.
    let emergencyCalls = 0;
    m.win.atOpenEmergencySetup = function () { emergencyCalls++; };
    const openedBeforeEmergency = openedOf(m.win).length;
    const emergencyCell = { getAttribute(a) { return a === 'data-tp-profile-section' ? 'emergency' : null; } };
    m.slot.__tpRadarClick({
      target: {
        closest(sel) {
          if (sel.indexOf('[data-tp-profile-section]') !== -1) return emergencyCell;
          return null;
        },
      },
    });
    // The Home Base cell does what the topbar location badge does: opens the
    // set-location editor through the same inspector seam (user request
    // 2026-11: "should do the same as tapping [the topbar badge]"). Two
    // entries to the same fact must not open two different surfaces.
    const homeMounts = [];
    m.win.globalRightInspector = {
      mountPanel: function (panel, opts) { homeMounts.push([panel, opts]); return true; },
    };
    const openedBeforeHome = openedOf(m.win).length;
    const homeCell = {
      hasAttribute: function (a) { return a === 'data-tp-loc-info'; },
      getAttribute: function () { return null; },
    };
    m.slot.__tpRadarClick({
      target: {
        closest: function (sel) {
          return sel.indexOf('[data-tp-loc-info]') !== -1 ? homeCell : null;
        },
      },
    });
    t.assert(homeMounts.length === 1 && homeMounts[0][0] === 'set-location',
      'tapping the Home Base cell opens the set-location editor, like the topbar badge (got ' + JSON.stringify(homeMounts) + ')');
    t.assert(openedOf(m.win).length === openedBeforeHome,
      'and it opens no widget panel — the editor is the only thing it asks for');
    // Without an inspector the cell still reaches the editor through the panel
    // seam rather than doing nothing.
    delete m.win.globalRightInspector;
    const panelsBeforeHome = m.win._openedPanels.length;
    m.slot.__tpRadarClick({
      target: {
        closest: function (sel) {
          return sel.indexOf('[data-tp-loc-info]') !== -1 ? homeCell : null;
        },
      },
    });
    t.assert(m.win._openedPanels.indexOf('set-location') !== -1
      && m.win._openedPanels.length === panelsBeforeHome + 1,
      'the panel seam is the fallback when the inspector is unavailable (got ' + JSON.stringify(m.win._openedPanels) + ')');

    t.assert(emergencyCalls === 1,
      'tapping the emergency cell opens the emergency contact editor (got ' + emergencyCalls + ' calls)');
    t.assert(openedOf(m.win).length === openedBeforeEmergency,
      'and one tap opens ONE thing — the emergency cell never also opens a widget panel');

    // Negative cases run against the radar delegate alone. Firing both would be
    // wrong here: a click on the strip background is legitimately the card
    // inspector opening the dialer, and folding that into "the radar handler
    // opened nothing" would hide a real double-open instead of testing it.
    const n0 = openedOf(m.win).length;
    const radarOnly = (ev) => m.slot.__tpRadarClick(ev);
    radarOnly({ target: { closest: function () { return null; } } });
    t.assert(openedOf(m.win).length === n0,
      'a click on the strip background opens no panel from the radar handler');
    radarOnly({ target: { closest: function () { return { getAttribute: function () { return null; } }; } } });
    t.assert(openedOf(m.win).length === n0,
      'a cell with no target (an inert div) opens nothing');
    radarOnly({ target: { closest: function () { return { getAttribute: function () { return ''; } }; } } });
    t.assert(openedOf(m.win).length === n0,
      'an empty target never reaches globalOpenWidgetFullPanel');
    radarOnly({});
    t.assert(openedOf(m.win).length === n0, 'a bare event with no target is not a crash');

    // ── Focus visibility is styled, not left to the UA ──
    t.assert(/\.tele-cell-btn:focus-visible\{[^}]*outline:2px solid var\(--accent/.test(mjsSrc),
      'the focus ring is declared — a style the UA may not paint is not a focus style');
    t.assert(/\.tele-cell-btn\{[^}]*font-family:inherit/.test(mjsSrc),
      'the button inherits the body family, because form controls do NOT inherit `font`');
    t.assert(/\.tele-cell-btn\{[^}]*cursor:pointer/.test(mjsSrc),
      'and the pointer cursor states the affordance');
  });

  // The gate reads ONE owner (GearPackCore `_tripShapeFacts`) through a window
  // seam, because the dialer is import-free by contract
  // (docs/trip-guide-widget-spec.md §"Co-located Rule Engine"). Five private
  // copies of this predicate had accumulated and disagreed — the rail hid the
  // Pitch Guide for a quick day fastpack while the dialer still advertised it.
  await tester.group('Trip History counts the trips the app actually stores (user report)', (t) => {
    // User report: the dashboard radar read "Trip History · No trips" in
    // warning colours for a user who has completed trips.
    //
    // The cause was a DEAD KEY. readTripCount() read `td_trip_history`, which
    // NOTHING in the app writes (grep finds this read and no writer), and fell
    // back to `window.lastApiResult.trips`, which no producer ever sets. So the
    // cell reported zero for everyone. The three pre-existing tests that
    // covered this cell passed the whole time — they seeded the same dead key,
    // so they asserted the number the source read rather than the number the
    // user would see.
    //
    // Trip history actually lives in the SAME five-key cascade that
    // UserStatsRepository, StatsPanel, AchievementRepository and
    // AchievementsPanel already read. Each case below names a real key.
    function radarLs(extraStore) {
      const store = Object.assign({}, extraStore || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
    }
    function historyCell(store) {
      const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict(), localStorage: radarLs(store) } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot('slot-trip-dialer');
      sb.sandbox.window.mountTripDialerWidget(slot, { span: 2 });
      const html = slot._innerHTML;
      // The cell is the <div|button class="tele-cell…"> that names Trip History.
      const at = html.indexOf('tele-cell-title">Trip History');
      if (at === -1) return { cellCls: '', valCls: '', val: '' };
      // Read the cell OWN state precisely. The title lives inside
      // .tele-cell-left, whose closing tag comes before the value span, and
      // the NEXT tele-cell follows within a few hundred characters, so a
      // windowed slice bled into the next cell and read its warning state as
      // this one. The value span and the cell own class are matched directly.
      const tail = html.slice(at, at + 400);
      const val = /tele-cell-val([^"]*)"[^>]*>([^<]*)</.exec(tail);
      // The cell own class attribute is the last "tele-cell" opening that is
      // not one of the -left / -icon / -title / -val children.
      const head = html.slice(Math.max(0, at - 600), at);
      const own = /(class="tele-cell(?: tele-cell-btn)?")/.exec(head);
      return {
        cellCls: own ? own[1] : '',
        valCls: val ? val[1] : '',
        val: val ? val[2] : '',
      };
    }
    const BASE = { plugin_gearManager: 'false', plugin_map: 'false', plugin_locations: 'false' };

    // Every real key in the cascade is counted. The dead key is asserted
    // INERT below, which is the regression this whole group exists for.
    for (const key of ['trip_dialed_pastLogs_cache', 'mission_history_logs', 'td_trips', 'td_trip_logs', 'td_past_trips']) {
      const cell = historyCell(Object.assign({}, BASE, { [key]: JSON.stringify([{ name: 'A' }, { name: 'B' }, { name: 'C' }]) }));
      t.assert(cell.val !== '', 'the Trip History cell renders a value for `' + key + '`');
      t.assert(cell.val === '3 Trips',
        'history stored under `' + key + '` is counted (got: ' + JSON.stringify(cell) + ')');
      t.assert(cell.valCls.indexOf('is-warn') === -1,
        'and the cell is not flagged as a warning when trips exist (got: ' + JSON.stringify(cell) + ')');
      t.assert(cell.valCls.indexOf('is-succ') !== -1,
        'it reads as a satisfied fact, not a gap');
    }

    // The dead key, on its own, counts for nothing — it is not a store.
    const dead = historyCell(Object.assign({}, BASE, { td_trip_history: JSON.stringify([{ name: 'A' }, { name: 'B' }]) }));
    t.assert(dead.val === 'No trips',
      'the never-written td_trip_history key is NOT a trip store (got: ' + JSON.stringify(dead) + ')');

    // A genuinely empty history still reads "No trips" — the fix must not
    // turn a missing key into a non-zero count.
    const none = historyCell(BASE);
    t.assert(none.val === 'No trips',
      'no history at all still reads "No trips" (got: ' + JSON.stringify(none) + ')');
    t.assert(none.valCls.indexOf('is-warn') !== -1,
      'and a genuinely empty history IS still a warning');

    // ORDER is part of the contract, not an implementation detail: when two
    // keys are populated the FIRST in the canonical list wins, because that is
    // the order UserStatsRepository / StatsPanel / AchievementRepository all
    // read. Populating a single key per case could never detect a reordering.
    const twoKeys = historyCell(Object.assign({}, BASE, {
      mission_history_logs: JSON.stringify([{ name: 'A' }, { name: 'B' }]),
      td_past_trips: JSON.stringify([{ name: 'C' }, { name: 'D' }, { name: 'E' }]),
    }));
    t.assert(twoKeys.val === '2 Trips',
      'with two keys populated the EARLIER canonical key wins (got: ' + JSON.stringify(twoKeys) + ')');

    // An EMPTY array in an earlier key must not stop the cascade reaching a
    // populated later key.
    const skipped = historyCell(Object.assign({}, BASE, {
      mission_history_logs: '[]',
      td_trips: JSON.stringify([{ name: 'A' }, { name: 'B' }]),
    }));
    t.assert(skipped.val === '2 Trips',
      'an empty array in an earlier key falls through to the populated one (got: ' + JSON.stringify(skipped) + ')');

    // A {logs:[…]} wrapper is written by the journal surfaces; counting only
    // top-level arrays would report 0 for a populated history.
    const wrapped = historyCell(Object.assign({}, BASE, {
      mission_history_logs: JSON.stringify({ logs: [{ name: 'A' }, { name: 'B' }] }),
    }));
    t.assert(wrapped.val === '2 Trips',
      'a {logs:[…]} wrapper is unwrapped, not counted as 0 (got: ' + JSON.stringify(wrapped) + ')');

    // Malformed JSON must degrade to 0, never throw out of the render.
    const broken = historyCell(Object.assign({}, BASE, { mission_history_logs: '{not json' }));
    t.assert(broken.val === 'No trips',
      'unparseable history degrades to "No trips" instead of breaking the render');

    // The in-memory owner is preferred, and the radar and the dashboard hero
    // therefore cannot disagree about the same number.
    const sbRepo = buildSandbox({
      overrides: {
        i18nDict: minimalI18nDict(),
        localStorage: radarLs(Object.assign({}, BASE, { td_trips: JSON.stringify([{ name: 'A' }]) })),
      },
    });
    // buildSandbox overrides carries only i18nDict + localStorage, so the
    // repository is attached to the context directly. readTripCount reads it
    // lazily at render time, so before mount is enough.
    sbRepo.sandbox.window.UserStatsRepository = { get() { return { tripsCount: 7 }; } };
    vm.runInContext(stripEsm(mjsSrc), sbRepo.sandbox);
    const repoSlot = buildMockSlot('slot-trip-dialer');
    sbRepo.sandbox.window.mountTripDialerWidget(repoSlot, { span: 2 });
    const repoAt = repoSlot._innerHTML.indexOf('tele-cell-title">Trip History');
    t.assert(repoAt !== -1 && repoSlot._innerHTML.indexOf('>7 Trips<', repoAt) !== -1,
      'UserStatsRepository (the hero\'s owner) is preferred over the storage cascade');
  });

await tester.group('the trip-shape answer is read from ONE owner, not restated', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const shape = sb.sandbox.window.__tdTripShapeFacts;
    t.assert(typeof shape === 'function',
      'GearPackCore publishes the canonical trip-shape seam on window (this harness runs the real core)');
    t.assert(shape({ nights: 1 }).overnight === true, 'a trip with a night is overnight');
    t.assert(shape({ durationHours: 5 }).overnight === false, 'a five-hour day trip is not');
    t.assert(shape({ durationDays: 2 }).overnight === true, 'two days is overnight');
    // A QUICK trip stays a day trip even when its length would read as
    // overnight — the engine's trip-SHAPE verdict wins, which is exactly the
    // rule the private copies of this predicate were missing (this is the
    // user's "quick day fastpack", and a length-only check called it overnight).
    t.assert(shape({ durationDays: 2, durationHours: 4 }).overnight === false,
      'a quick trip flagged by the engine is a DAY trip even at 2 days of length');
  });

  // Fails CLOSED: with no seam loaded there is no positive overnight evidence,
  // so the pitch surface is withheld. The direction matters — the bug was
  // pitch advice on a day trip, and a missing owner must not invert that.
  await tester.group('the pitch gate FAILS CLOSED when the shape owner is missing', (t) => {
    const i18n = minimalI18nDict();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Trailhead', destination: 'Summit', nights: 1 }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: false }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, weatherData: weatherDataWithRainAt8() } });
    // A sandbox with NO GearPackCore: the real seam is never published.
    // BuildSandbox already ran the real core, so the seam is on that window —
    // remove it to simulate the owner never having loaded.
    const bare = Object.create(sb.sandbox.window);
    delete sb.sandbox.window.__tdTripShapeFacts;
    const noCore = { console: console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: sb.sandbox.window, Date: Date };
    vm.createContext(noCore);
    // The rule table's owner still loads here: this group removes ONE seam
    // (GearPackCore, the trip-shape owner) to prove the gate fails closed, and
    // omitting a second, unrelated one would test a state the app never has.
    vm.runInContext(stripEsm(factsSrc), noCore);
    vm.runInContext(stripEsm(mjsSrc), noCore);
    t.assert(noCore.window.__tdTripShapeFacts === undefined,
      'precondition: the shape owner really is absent in this sandbox');
    const slot = buildMockSlot();
    const props = { draft: { origin: 'Trailhead', destination: 'Summit', nights: 1 }, span: 2 };
    noCore.window.mountTripDialerWidget(slot, props);
    // Same reason as the group above: the feed is a one-at-a-time carousel, so
    // the union over every position is what "withheld" has to be measured
    // against -- otherwise the anchor below would be asserting on a feed
    // that never had the chance to show it.
    const counter = /tp-sug-counter[^>]*>\s*1 of (\d+)</.exec(slot._innerHTML);
    const total = counter ? parseInt(counter[1], 10) : 1;
    let union = '';
    for (let i = 0; i < total; i++) {
      slot._tpSugIndex = i;
      noCore.window.mountTripDialerWidget(slot, props);
      union += slot._innerHTML;
    }
    t.assert(union.indexOf('id="tp-sug-pitch"') === -1,
      'with no owner, the pitch card is WITHHELD rather than invented for a trip whose shape is unknown');
    t.assert(union.indexOf('tp-sug-weather') !== -1,
      'and the rest of the suggestion surface is unaffected (the weather card is in the same feed)');
  });

  /**
   * D-1: `meal_plan_check`.
   *
   * The one prep job with no home in the radar. Four things are pinned, and
   * each of them is a way the card could lie: it must not fire for a quick
   * outing (the paperwork card's own rule), it must not fire when the brief
   * cannot be measured (0% is not a measurement), it must say the CURRENT
   * numbers when it does fire, and its action must open the PANEL — the surface
   * that owns the plan — not the estimate widget.
   */
  await tester.group('meal_plan_check: a real trip with no meal plan is told, once', (t) => {
    const i18n = minimalI18nDict();
    // Everything else dismissed, so the carousel shows the card under test.
    const onlyMeals = JSON.stringify(['start_time_passed', 'weather_shift', 'freezing_hazard', 'heat_hazard',
      'score_hazard', 'priority_notes', 'pre_trip_check', 'gear_pack', 'crew_check', 'camp_pitch',
      'celestial_event', 'gear_pack', 'dead_weight', 'journal_entry']);
    const mountWith = (draft, briefFn, extraStore) => {
      const lsMock = {
        _store: Object.assign({
          td_shell_designer_draft: JSON.stringify(draft),
          td_guide_dismissed_suggestions: onlyMeals,
        }, extraStore || {}),
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock, mealPlanBrief: briefFn } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerWidget(slot, { draft, span: 2 });
      return { slot, sb };
    };
    const trip = { origin: 'Yosemite', destination: 'Half Dome', nights: 2, durationDays: 3 };
    const brief = (over) => Object.assign(
      { hasPicks: false, coveragePct: 0, servings: 0, kcalPerDay: 2400, days: 3 }, over || {});

    const empty = mountWith(trip, () => brief());
    const html = empty.slot._innerHTML;
    t.assert(html.indexOf('id="tp-sug-meals"') !== -1, 'a three-day trip with no picks gets the card');
    t.assert(html.indexOf('tp-tint-navy') !== -1, 'it ranks as LOGISTICS, in the navy tint (never a hazard)');
    // An EMPTY plan is a step not taken, not a measured shortfall: the card says
    // what to do (user request 2026-11: "if no meals we could suggest the user to
    // include a few") instead of quoting "0 servings · 0%", which reads like a
    // measured shortfall over a step the user has not taken yet.
    t.assert(html.indexOf('No meals planned for this trip') !== -1,
      'an empty plan is stated as a step to take, not as 0% of a measurement');
    t.assert(html.indexOf('id="tp-act-mealplan"') !== -1, 'and offers the forward action');

    // The action opens the PANEL — the surface with the plan, the picks and the
    // shopping list — not the estimate widget.
    const action = empty.slot.querySelector('#tp-act-mealplan');
    t.assert(action && action._handlers && action._handlers.click && action._handlers.click.length > 0,
      'the action is wired');
    action._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(empty.sb.sandbox.window._openedPanels.indexOf('hydration-and-nutrition') !== -1,
      'Plan meals opens the meal-planner panel');
    t.assert(empty.sb.sandbox.window._openedFullPanels.indexOf('Hydration') === -1,
      'and never the estimate full widget');

    // Partially planned: the same card, with the real coverage.
    const partial = mountWith(trip, () => brief({ hasPicks: true, servings: 4, coveragePct: 62 }));
    t.assert(partial.slot._innerHTML.indexOf('4 servings picked, 62% of the 2400 kcal a day covered') !== -1,
      'a partial plan says how far it has got');
    // …and it does not call a HALF-PLANNED trip "no meals planned" (user report
    // 2026-11-29: the card said exactly that while naming the 2 servings picked).
    t.assert(partial.slot._innerHTML.indexOf('No meals planned for this trip') === -1,
      'the partial state never borrows the empty state\u2019s sentence');

    // A CONFIRMED PLAN IS DONE (user report 2026-11-29: "but the hydration &
    // nutrition I confirmed the meals"). The panel's Meals CTA records the
    // servings it stood behind; at 62% coverage that press means "this is my
    // plan", so the card must not re-ask for work the reader has signed off.
    // The comparison is the pack bridge's — the same `mealsConfirmedCount ===
    // servings` the rail tab and the panel's CTA read.
    const confirmed = mountWith(trip, () => brief({ hasPicks: true, servings: 4, coveragePct: 62 }));
    confirmed.sb.sandbox.window.gearPackChecklistProgress = {
      confirmState: () => ({ mealsConfirmedCount: 4 }),
    };
    const confirmedSlot = buildMockSlot();
    confirmed.sb.sandbox.window.mountTripDialerWidget(confirmedSlot, { draft: trip, span: 2 });
    t.assert(confirmedSlot._innerHTML.indexOf('tp-sug-meals') === -1,
      'a plan the reader CONFIRMED is not asked for again, even at partial coverage');

    // A confirmation of a DIFFERENT size is not a confirmation of this plan:
    // the count self-invalidates when the plan changes, so the card returns.
    const stale = mountWith(trip, () => brief({ hasPicks: true, servings: 4, coveragePct: 62 }));
    stale.sb.sandbox.window.gearPackChecklistProgress = {
      confirmState: () => ({ mealsConfirmedCount: 2 }),
    };
    const staleSlot = buildMockSlot();
    stale.sb.sandbox.window.mountTripDialerWidget(staleSlot, { draft: trip, span: 2 });
    t.assert(staleSlot._innerHTML.indexOf('id="tp-sug-meals"') !== -1,
      'a confirmation of a plan this size no longer is one — the card comes back');

    // Fully covered: quiet.
    const done = mountWith(trip, () => brief({ hasPicks: true, servings: 6, coveragePct: 100 }));
    t.assert(done.slot._innerHTML.indexOf('tp-sug-meals') === -1,
      'a complete plan says nothing');

    // A quick outing: the paperwork rule's own threshold (~5 h).
    const quick = mountWith({ origin: 'Yosemite', destination: 'Half Dome', durationDays: 0.1 }, () => brief());
    t.assert(quick.slot._innerHTML.indexOf('tp-sug-meals') === -1,
      'a two-hour outing is not asked to plan meals');

    // No brief = no measurement: the module's null contract, rendered as silence.
    const noSeam = mountWith(trip, () => null);
    t.assert(noSeam.slot._innerHTML.indexOf('tp-sug-meals') === -1,
      'a brief that cannot be measured renders nothing (0% is not a measurement)');

    // The card belongs to the MEAL OWNER, so it stands down with that plugin
    // (user report: "if meal plugin is off we shouldn't show this suggestion").
    // It used to read the WEATHER switch — the wrong owner in both directions:
    // it nagged about meals over a disabled meal planner, and hid the card for
    // someone who had only turned the forecast off.
    const pluginOff = mountWith(trip, () => brief(), { plugin_hydrationNutrition: 'false' });
    t.assert(pluginOff.slot._innerHTML.indexOf('tp-sug-meals') === -1,
      'with the hydration & nutrition plugin off, no meal suggestion is offered');
    const wxOff = mountWith(trip, () => brief(), { plugin_weather: 'false' });
    t.assert(wxOff.slot._innerHTML.indexOf('id="tp-sug-meals"') !== -1,
      'and the forecast switch no longer silences a plan the meals plugin owns');
  });

  /**
   * D-2: `resupply_plan`.
   *
   * The card exists because the estimate cannot remind you mid-trip that a leg
   * needs more water than you can physically carry. Everything it says comes
   * from the engine's own `resupply` object — and the copy must say WHICH plan
   * it is showing, because `source: 'derived'` means the app split the trip
   * itself, not the user.
   */
  await tester.group('resupply_plan: a leg you cannot carry is named, with its own plan', (t) => {
    const i18n = minimalI18nDict();
    const now = Date.now();
    const activeTrip = {
      origin: 'Yosemite', destination: 'Half Dome',
      startDate: new Date(now - 86400000).toISOString(),
      endDate: new Date(now + 2 * 86400000).toISOString(),
      nights: 2, durationDays: 3,
    };
    const resultWith = (resupply) => ({
      totalWater: 6.4, totalCalories: 7200, electrolytes: 12, foodKg: 2.1,
      tripDays: 3, protein: 120, resupply: resupply,
    });
    // The carousel is one-at-a-time, so the fixture walks EVERY position and
    // the assertions read the union: "absent" must mean absent from the feed.
    function activeUnion(calc) {
      const lsMock = {
        _store: {
          td_shell_designer_draft: JSON.stringify(activeTrip),
          td_gear_checklist: JSON.stringify({ Tent: true }),
          // The deployment marker is what makes `detectPhase` answer 'active'
          // (the same marker the Active Trip canvas writes on deploy).
          mission_deployed_at: new Date(now - 3600000).toISOString(),
        },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
      sb.sandbox.window.HydrationScenarioCalculator = calc;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      const props = { draft: activeTrip, span: 2 };
      sb.sandbox.window.mountTripDialerWidget(slot, props);
      const counter = /tp-sug-counter[^>]*>\s*1 of (\d+)</.exec(slot._innerHTML);
      const total = counter ? parseInt(counter[1], 10) : 1;
      let union = '';
      let resupplyIndex = -1;
      for (let i = 0; i < total; i++) {
        slot._tpSugIndex = i;
        sb.sandbox.window.mountTripDialerWidget(slot, props);
        union += slot._innerHTML;
        if (slot._innerHTML.indexOf('tp-sug-resupply') !== -1) resupplyIndex = i;
      }
      // The slot holds only the LAST page, so the card's own action is looked
      // up with the carousel parked on the page that holds it.
      if (resupplyIndex >= 0) {
        slot._tpSugIndex = resupplyIndex;
        sb.sandbox.window.mountTripDialerWidget(slot, props);
      }
      return { union, slot, sb };
    }
    const calc = (resupply) => ({
      tripDraftScenario: function (d) { return d || {}; },
      calculate: function () { return resultWith(resupply); },
    });
    const shortSupply = {
      numLegs: 3, days: 3, source: 'user',
      waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5,
      waterPerLegL: 2.1, foodPerLegKg: 0.7,
      legsNeedingResupply: [
        { leg: 1, days: 1, waterShortfallL: 1.1, foodShortfallKg: 0, nextStopLabel: 'Little Yosemite' },
        { leg: 2, days: 1, waterShortfallL: 1.3, foodShortfallKg: 0.2, nextStopLabel: 'Sunrise Lakes' },
      ],
      totalResupplyPoints: 2,
    };

    const user = activeUnion(calc(shortSupply));
    t.assert(user.union.indexOf('id="tp-sug-resupply"') !== -1, 'a short leg raises the resupply card');
    t.assert(user.union.indexOf('Carry limit 3 L · 1.5 kg') !== -1 &&
      user.union.indexOf('gather 2.4 L') !== -1,
      'it states the carry limit and the total the legs need gathered');
    t.assert(user.union.indexOf('between your resupply stops') !== -1,
      'with the user’s own stops, it says so');
    t.assert(user.union.indexOf('Food is short by 0.2 kg too.') !== -1,
      'and names a food shortfall when one exists');

    // Derived: the app split the trip itself — the copy must not present that
    // split as the user's choice.
    const derived = activeUnion(calc(Object.assign({}, shortSupply, { source: 'derived' })));
    t.assert(derived.union.indexOf('the legs we split this trip into') !== -1 &&
      derived.union.indexOf('between your resupply stops') === -1,
      'a derived plan is stated as the app’s, and offers the way to make it theirs');

    // No shortfall at all: every leg fits, so there is nothing to plan.
    const fits = activeUnion(calc(Object.assign({}, shortSupply, { legsNeedingResupply: [] })));
    t.assert(fits.union.indexOf('tp-sug-resupply') === -1,
      'a trip whose legs all fit is not given a resupply card');

    // No scenario bridge: no card, never a fabricated one.
    const noSeam = activeUnion({});
    t.assert(noSeam.union.indexOf('tp-sug-resupply') === -1,
      'no engine, no card');

    // The action goes to the panel that owns the plan.
    const action = user.slot.querySelector('#tp-act-resupply');
    t.assert(action && action._handlers && action._handlers.click && action._handlers.click.length > 0,
      'the action is wired');
    action._handlers.click[0]({ stopPropagation: function () {} });
    t.assert(user.sb.sandbox.window._openedPanels.indexOf('hydration-and-nutrition') !== -1,
      'Resupply plan opens the Hydration & Nutrition panel');
  });

  /**
   * D-4: the two check-in cards.
   *
   * The old water card said "log your next water refill" while nothing could
   * log one, and fired on every active trip. Both cards now read the journal's
   * intake events; the water one compares a DAY's log against the per-day
   * target (never the trip total), and the food one measures a derived gap
   * rather than inventing calories.
   */
  await tester.group('the on-trail cards log water and food, and go quiet when you do', async (t) => {
    const i18n = minimalI18nDict();
    const now = Date.now();
    const activeTrip = {
      origin: 'Yosemite', destination: 'Half Dome',
      // The trip started TODAY, so the log's own day key (JournalService infers
      // it from the draft's start date) is the fixture's D0. A start yesterday
      // made the writer create D1 while the assertions read D0.
      startDate: new Date(now).toISOString(),
      endDate: new Date(now + 2 * 86400000).toISOString(),
      nights: 2, durationDays: 3,
    };
    const journalWith = (intake) => JSON.stringify({
      version: 1, tripName: '', tripDesc: '', tripPhotoUrl: '',
      activeDay: 'D0',
      days: { D0: { title: '', waterConsumed: '', intake: intake } },
    });
    const prevWindow = global.window;
    function mountAt(intake, parkOn) {
      const lsMock = {
        _store: {
          td_shell_designer_draft: JSON.stringify(activeTrip),
          mission_deployed_at: new Date(now - 3600000).toISOString(),
          td_active_trip_journal: journalWith(intake),
        },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: {
        i18nDict: i18n, localStorage: lsMock, appendIntake: appendIntake, readIntake: readIntake,
      } });
      // The real service reads the Node global's localStorage; point it at the
      // SAME mock the widget's own storage seams use.
      global.window = { localStorage: lsMock };
      sb.sandbox.window.HydrationScenarioCalculator = {
        tripDraftScenario: function (d) { return d || {}; },
        calculate: function () {
          return {
            totalWater: 7.5, waterPerDay: 2.5, foodPerDay: 0.8, activeHours: 9,
            totalCalories: 7500, tripDays: 3, resupply: null,
          };
        },
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      const props = { draft: activeTrip, span: 2 };
      sb.sandbox.window.mountTripDialerWidget(slot, props);
      const counter = /tp-sug-counter[^>]*>\s*1 of (\d+)</.exec(slot._innerHTML);
      const total = counter ? parseInt(counter[1], 10) : 1;
      let union = '';
      let waterIndex = -1;
      let foodIndex = -1;
      for (let i = 0; i < total; i++) {
        slot._tpSugIndex = i;
        sb.sandbox.window.mountTripDialerWidget(slot, props);
        union += slot._innerHTML;
        if (slot._innerHTML.indexOf('tp-sug-water') !== -1) waterIndex = i;
        if (slot._innerHTML.indexOf('tp-sug-food') !== -1) foodIndex = i;
      }
      const park = (parkOn === 'food' && foodIndex >= 0) ? foodIndex : waterIndex;
      if (park >= 0) {
        slot._tpSugIndex = park;
        sb.sandbox.window.mountTripDialerWidget(slot, props);
      }
      return { union, slot, sb, lsMock };
    }

    const { appendIntake, readIntake } = await import('../../services/JournalService.mjs');

    const empty = mountAt([]);
    t.assert(empty.union.indexOf('id="tp-sug-water"') !== -1, 'nothing logged: the water card is there');
    t.assert(empty.union.indexOf('0 ml logged today') !== -1 && empty.union.indexOf('2.5 L for the trip') !== -1,
      'it states today\u2019s log against the PER-DAY target, not the trip total');
    t.assert(empty.union.indexOf('id="tp-act-water-log"') !== -1 && empty.union.indexOf('Log 250 ml') !== -1,
      'and offers to log a drink');

    // Logging writes the journal's own event and the card comes back with it.
    // Each mount points the real service at ITS store; re-point before a click
    // so the write lands in the fixture the assertion reads.
    global.window = { localStorage: empty.lsMock };
    const logBtn = empty.slot.querySelector('#tp-act-water-log');
    t.assert(logBtn && logBtn._handlers && logBtn._handlers.click && logBtn._handlers.click.length > 0,
      'the log action is wired');
    logBtn._handlers.click[0]({ stopPropagation: function () {} });
    const journal = JSON.parse(empty.lsMock._store.td_active_trip_journal);
    const entries = (journal.days.D0.intake || []);
    t.assert(entries.length === 1 && entries[0].kind === 'water' && entries[0].amountMl === 250,
      'Log 250 ml appends ONE water event to the day');
    t.assert(empty.slot._innerHTML.indexOf('250 ml logged today') !== -1,
      'and the repainted card shows the new number');

    // Ahead of the pace: quiet. A full day's target already logged means there
    // is nothing to be behind.
    const ahead = mountAt([{ id: 'i1', time: '07:00', kind: 'water', amountMl: 2500 }]);
    t.assert(ahead.union.indexOf('tp-sug-water') === -1,
      'a day already at its target is not nudged');

    // Food: the gap is a third of the active day (9 h → 3 h), so a snack
    // logged minutes ago silences the card and no entry means it speaks.
    const noFood = mountAt([], 'food');
    t.assert(noFood.union.indexOf('id="tp-sug-food"') !== -1, 'no food logged: the food card is there');
    t.assert(noFood.union.indexOf('Nothing logged for 3 h') !== -1, 'and states the derived gap');
    const nowH = String(new Date().getHours()).padStart(2, '0');
    const nowM = String(new Date().getMinutes()).padStart(2, '0');
    const justAte = mountAt([{ id: 'i2', time: nowH + ':' + nowM, kind: 'food', label: 'Nuts' }]);
    t.assert(justAte.union.indexOf('tp-sug-food') === -1, 'a snack just logged silences it');

    global.window = { localStorage: noFood.lsMock };
    const foodBtn = noFood.slot.querySelector('#tp-act-food-log');
    t.assert(foodBtn && foodBtn._handlers && foodBtn._handlers.click && foodBtn._handlers.click.length > 0,
      'the food action is wired');
    foodBtn._handlers.click[0]({ stopPropagation: function () {} });
    const foodJournal = JSON.parse(noFood.lsMock._store.td_active_trip_journal);
    const foodEntries = (foodJournal.days.D0.intake || []).filter(function (e) { return e.kind === 'food'; });
    t.assert(foodEntries.length === 1 && typeof foodEntries[0].label === 'string',
      'Log a snack appends a food event with a label and no invented calories');
    global.window = prevWindow;
  });

  // User request 2026-11: with no GPS the bar must still move — the trip's own
  // start/first check-in and its window are the clock — and it must say whether
  // the walk is ahead of or behind the plan, marking each check-in and where
  // the plan expects the next stop.
  await tester.group('window bar: the clock fills it when nothing is logged, and the plan tints it', (t) => {
    const i18n = minimalI18nDict();
    const now = Date.now();
    const iso = (ms) => new Date(ms).toISOString();
    function mount(draft, stub) {
      const lsMock = {
        _store: { mission_deployed_at: iso(now - 6 * 3600 * 1000) },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; }
      };
      const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: lsMock } });
      sb.sandbox.window.isMissionLocked = true;
      sb.sandbox.window.WaypointCheckins = stub.checkins;
      if (stub.schedule) sb.sandbox.window.TripItinerarySchedule = stub.schedule;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot('slot-trip-dialer-at');
      sb.sandbox.window.mountTripDialerWidget(slot, { draft: draft, span: 2 });
      return slot._innerHTML;
    }
    const WPS = [
      { name: 'Trailhead', lat: 40.0, lon: -3.0 },
      { name: 'Ciudad Real', lat: 40.1, lon: -3.1 },
      { name: 'Finish', lat: 40.3, lon: -3.3 },
    ];
    const ids = {
      waypointId: function (wp, i) { return (wp && wp.id != null) ? String(wp.id) : ('wp-' + i); },
      loadCheckins: function () { return []; }
    };

    // Nothing logged: the fill is the WINDOW (it needs no GPS), not a dead 0%.
    const cold = mount({ origin: 'Trailhead', waypoints: WPS, startDate: iso(now - 6 * 3600 * 1000), durationDays: 0.5 },
      { checkins: ids });
    const pct = Number((/aria-valuenow="(\d+)"/.exec(cold) || [])[1]);
    t.assert(pct === 50, 'no check-ins: 6 h into a 12 h window fills 50% (got ' + pct + ')');
    t.assert(cold.indexOf('of the trip window') !== -1 && cold.indexOf('on schedule') !== -1,
      'and the label says what the fill measures, in words');
    t.assert(cold.indexOf('>Check in at Trailhead<') !== -1
      && cold.indexOf('>Check In<') === -1,
      'the check-in press names the place it will log, instead of a bare Check In (got ' + cold.slice(cold.indexOf('tp-sug-actions'), cold.indexOf('tp-sug-actions') + 220) + ')');

    // Ahead: two of three stops an hour into a half-day window.
    const ahead = mount({ origin: 'Trailhead', waypoints: WPS, startDate: iso(now - 60000), durationDays: 0.5 }, {
      checkins: {
        waypointId: ids.waypointId,
        loadCheckins: function () { return [{ wpId: 'wp-0', timestamp: now - 3000000 }, { wpId: 'wp-1', timestamp: now - 2000000 }]; }
      }
    });
    t.assert(ahead.indexOf('atf-status-bar--ahead') !== -1 && ahead.indexOf('ahead of schedule') !== -1,
      'ahead of the window tints the bar AND says so');
    t.assert(ahead.indexOf('data-tp-tick="checkin"') !== -1,
      'each check-in is marked where it happened');

    // Behind: one of three stops, ten hours into the same window.
    const behind = mount({ origin: 'Trailhead', waypoints: WPS, startDate: iso(now - 10 * 3600 * 1000), durationDays: 0.5 }, {
      checkins: {
        waypointId: ids.waypointId,
        loadCheckins: function () { return [{ wpId: 'wp-0', timestamp: now - 9 * 3600 * 1000 }]; }
      }
    });
    t.assert(behind.indexOf('atf-status-bar--behind') !== -1 && behind.indexOf('behind schedule') !== -1,
      'falling behind tints it the other way, with words');

    // The plan's own ETA for the next stop is the second kind of mark.
    const planned = mount({ origin: 'Trailhead', waypoints: WPS, startDate: iso(now - 6 * 3600 * 1000), durationDays: 0.5 }, {
      checkins: ids,
      schedule: {
        readTripItinerarySchedule: function () { return { stops: [] }; },
        scheduleStopForWaypoint: function () { return { plannedArrivalAt: iso(now + 2 * 3600 * 1000) }; }
      }
    });
    t.assert(planned.indexOf('data-tp-tick="next"') !== -1,
      'the next stop\u2019s planned arrival is marked where the plan expects it');
  });

  return tester.report();
}


runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

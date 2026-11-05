/**
 * TripDialerFullWidget.tests.js — Mission Navigator full inspector tests.
 *
 * Coverage (8 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders the inspector chrome + prep-phase pillars + badge pct
 *      (0/5 without contact, 20% once the Crew & SOS pillar is green).
 *   3. Undone pillars are real <button>s that drill into the resolving
 *      surface (spec §11) — no dead checkboxes.
 *   4. Plugin-disabled pillars render as n/a rows (no button, no credit).
 *   5. Start-date-passed route pillar carries the update-it-now desc.
 *   6. Phase detection via mission flags (wrap → dead-weight review).
 *   7. Active phase: Trailhead Departure is informational; remaining stops
 *      are actionable navigate rows driven by the real draft chain.
 *   8. Restore button clears dismissed suggestions and re-renders.
 *
 * Run:    node src/views/widgets/TripDialerFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripDialerFullWidget.mjs'), 'utf8');
const routeHelpersSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
// D13: this widget reads the dashboard rule table and the dismissal accessors
// from trip-dialer-facts.mjs, which the compact dialer reads too. `stripEsm`
// drops the import, so the module's REAL source is injected into the sandbox —
// otherwise every accessor reads as undefined and the advisor feed throws on
// the first dismiss. Same pattern the shared resolver below follows, for the
// same reason: a harness that does not mirror the real load order tests a
// degraded path this app never takes.
const factsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'trip-dialer-facts.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'at-insp-trip-dialer',
    _innerHTML: '',
    _clickHandlers: {},
    _handlersByFingerprint: {},
    _textByFingerprint: {},
    _classesByFingerprint: {},
    _actNodes: [],
    _naActNodes: [],
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v); this._textByFingerprint = {}; this._classesByFingerprint = {};
      // Re-scan for actionable pillar rows each render.
      this._actNodes = [];
      const re = /data-tp-full-act="([^"]+)"/g;
      let m;
      while ((m = re.exec(this._innerHTML)) !== null) {
        this._actNodes.push(this._mkActNode(m[1]));
      }
      // Re-scan for disabled-plugin Enable rows (data-tp-readiness-na-act).
      this._naActNodes = [];
      const naRe = /data-tp-readiness-na-act="([^"]+)"/g;
      let nm;
      while ((nm = naRe.exec(this._innerHTML)) !== null) {
        this._naActNodes.push(this._mkNaActNode(nm[1]));
      }
    },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      // The badge element carries BOTH the class and the data-bind — resolve
      // the class selector to the same backing node so classList assertions
      // share the widget's classList.add calls.
      if (selector === '.tp-full-badge') {
        const fp = 'data-bind="at-insp-trip-dialer-badge"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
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
      // A BARE attribute selector — `[data-tp-rules-open]` and friends. The
      // widget's own wiring is `querySelector('[data-…]')` + addEventListener,
      // so without this branch every such button resolved to null here and its
      // handler was never attached: the harness could not tell a wired button
      // from a dead one, which is exactly how the Logic Rules configurator
      // shipped as a dead tap target with a passing render assertion.
      const bareAttr = /^\[([a-z0-9-]+)\]$/i.exec(selector);
      if (bareAttr) {
        const fp = bareAttr[1];
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.tp-full-item-act') return this._actNodes.slice();
      if (selector === '[data-tp-readiness-na-act]') return this._naActNodes.slice();
      // The Direct Actions grid and the readiness checklist. Without these the
      // mock returned [] and the widget's wiring loop attached NOTHING, so
      // every one of those tiles was untestable — and a tile with no listener
      // is precisely the dead-button shape this whole seam is about.
      if (selector === '[data-tp-dash-act]') return this._scanNodes('data-tp-dash-act');
      if (selector === '[data-tp-readiness-act]') return this._scanNodes('data-tp-readiness-act');
      // The Proactive Advisor feed's three button families. Without these the
      // advisor's wiring loop attached nothing, so an advisor card's action
      // could not be clicked in this harness at all — and an unreachable
      // action is the exact shape D13 shipped (a card whose button dismissed
      // the card and opened nothing).
      if (selector === '[data-tp-advisor-dismiss]') return this._scanNodes('data-tp-advisor-dismiss');
      if (selector === '[data-tp-advisor-act]') return this._scanNodes('data-tp-advisor-act');
      if (selector === '[data-tp-advisor-act2]') return this._scanNodes('data-tp-advisor-act2');
      return [];
    },
    _scanNodes(attr) {
      const out = [];
      const re = new RegExp(attr + '="([^"]*)"', 'g');
      let m;
      while ((m = re.exec(this._innerHTML)) !== null) {
        const node = this._mkNode(attr + '="' + m[1] + '"');
        const value = m[1];
        node.getAttribute = function (name) { return name === attr ? value : null; };
        out.push(node);
      }
      return out;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        // The full widget writes the section HTML onto #at-insp-trip-dialer-body;
        // fold it into the slot string so string assertions see the content
        // AND re-trigger the act-row scan (assign through the accessor).
        set innerHTML(v) { self.innerHTML = self._innerHTML + String(v); },
        get innerHTML() { return ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
          // ALSO recorded per fingerprint, so `click()` fires only the handlers
          // this node attached. The shared map is the widget's own contract and
          // is left alone; a click that fired every handler on the slot would
          // exercise unrelated seams and turn one assertion into a pile of
          // accidental ones.
          if (!self._handlersByFingerprint[fp]) self._handlersByFingerprint[fp] = {};
          if (!self._handlersByFingerprint[fp][type]) self._handlersByFingerprint[fp][type] = [];
          self._handlersByFingerprint[fp][type].push(fn);
        },
        classList: {
          add: function (name) { (self._classesByFingerprint[fp] = self._classesByFingerprint[fp] || new Set()).add(name); },
          remove: function (name) { if (self._classesByFingerprint[fp]) self._classesByFingerprint[fp].delete(name); },
          contains: function (name) { return !!(self._classesByFingerprint[fp] && self._classesByFingerprint[fp].has(name)); },
        },
        style: {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        // Fire the handlers this node was wired with. The mock shares ONE
        // handler map across every node, so a click is only meaningful for a
        // button that actually attached something — which is the property the
        // Logic Rules test is actually asserting.
        click() {
          const fns = ((self._handlersByFingerprint[fp] || {}).click) || [];
          for (let i = 0; i < fns.length; i++) {
            fns[i]({ stopPropagation() {}, preventDefault() {} });
          }
          return true;
        },
        getAttribute(name) {
          const m = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '="([^"]*)"').exec(self._innerHTML);
          return m ? m[1] : null;
        },
      };
      return node;
    },
    _mkActNode(act) {
      const self = this;
      const node = this._mkNode('data-tp-full-act="' + act + '"');
      node.getAttribute = function (name) { return name === 'data-tp-full-act' ? act : null; };
      return node;
    },
    _mkNaActNode(act) {
      const self = this;
      const node = this._mkNode('data-tp-readiness-na-act="' + act + '"');
      node.getAttribute = function (name) { return name === 'data-tp-readiness-na-act' ? act : null; };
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
  // The home label comes from `GlobalLocationStore.homeLabel()` (AGENTS.md §8),
  // so the sandbox has to carry the bridge — the widget used to read the raw
  // `user_location_name` key itself, which is why no fixture needed it.
  //
  // The stub answers with a SENTINEL that is in no storage key, so an assertion
  // can only pass by asking the store: a fixture that also seeded
  // `user_location_name` would let a private read satisfy it, and the migration
  // would be untested. The `''` branch is the store's "no home set" answer and
  // is what keeps the card's "Not Set" copy truthful.
  //
  // The three branches are the store's, and the stub models all three because
  // the difference is load-bearing: a `fallback` word is the answer for a home
  // that is SET but NAMELESS, never for a home that is not set at all. A stub
  // that returned the fallback unconditionally made an unconfigured trip look
  // configured, and the readiness count moved 1/5 → 2/5 — the widget was right
  // and the double was wrong.
  //   no home set      → ''            (so the card's "Not Set" copy stays true)
  //   home set, named  → the name
  //   home set, no name→ the caller's fallback word
  win.globalLocationStore = (opts.overrides && opts.overrides.globalLocationStore) || {
    homeLabel(o) {
      var fb = (o && o.fallback) || '';
      var ov = opts.overrides || {};
      // No `homeName` means NO HOME SET, which is `''` — not the fallback.
      if (ov.homeName != null) return String(ov.homeName);
      if (ov.homeNameless === true) return fb;
      return '';
    },
  };
  if (opts.overrides && opts.overrides.window) {
    Object.assign(win, opts.overrides.window);
  }
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    // A real (empty) `getElementById`, not a bare `{}`. The drill-down seams
    // probe the DOM first and fall back to a global seam — the New Trip tile
    // looks up `#at-btn-back-designer` before asking the shell for
    // 'designing' mode — so an object without the method made the probe THROW,
    // the tile's `catch` ate it, and the fallback it exists to reach never ran.
    // An empty document is the honest state for a widget that is not mounted
    // over the Active Trip view.
    document: {
      getElementById() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // The shared trip-place resolver (js/route-ui-helpers.mjs) loads BEFORE this
  // widget in index-shell.html, and the widget names every stop through its
  // `window.RouteUiHelpers` bridge. The harness must mirror that include order
  // or it tests a degraded path this app never takes — the same rule the
  // compact Trip Dialer harness follows.
  vm.runInContext(stripEsm(routeHelpersSrc), sb);
  vm.runInContext(stripEsm(factsSrc), sb);
  // `export const` becomes a lexically-scoped `const` under stripEsm, so it is
  // not a sandbox property. A follow-up script in the same context CAN see it —
  // which is how the tests below read the REAL table rather than re-parsing
  // the module (a re-parse is a second copy of the rule list, in test form).
  vm.runInContext('globalThis.__rules = DASHBOARD_ADVISOR_RULES;', sb);
  return { sandbox: sb };
}

// Fires every click handler captured by the mock (ordered) with a fake event.
function fireClicks(slot) {
  const fns = (slot._clickHandlers.click || []).slice();
  fns.forEach(function (fn) { fn({ stopPropagation: function () {} }); });
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripDialerFullWidget.mjs: static source check (window-attached)', (t) => {
    t.assert(/window\.mountTripDialerFull\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripDialerFull');
    // D13 replaced "no imports" with "imports ONLY the one owner". The widget
    // is window-attached (its contract), but it is loaded as an ES module by
    // index-shell.html like every other widget, and 16 sibling window-attached
    // widgets import — so the old assertion described this one file's history,
    // not a constraint. What must hold now is the narrower thing: it reaches
    // for no rule table of its own.
    const imports = [...mjsSrc.matchAll(/^\s*import\s+\{([^}]*)\}\s+from\s+'([^']+)'/gm)];
    t.assert(imports.length === 1, 'exactly one import (the shared owner); found ' + imports.length);
    if (imports.length === 1) {
      t.assert(imports[0][2] === '/js/widgets/trip-dialer-facts.mjs',
        'the only import is the shared owner, not ' + imports[0][2]);
    }
    t.assert(/window\.mountTripDialerFull\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripDialerFull');
    t.assert(/window\.unmountTripDialerFull\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripDialerFull');
    t.assert(/WidgetRegistry\.register\('TripDialerFull'/.test(mjsSrc),
      'TripDialerFull registered in the WidgetRegistry');
    // Section boxes stack with a visible gap (user request: add a gap between
    // tp-full-box components) instead of touching edge-to-edge.
    t.assert(/\.tp-full-box\{[^}]*margin-bottom:12px\}/.test(mjsSrc),
      'tp-full-box carries margin-bottom:12px so stacked sections do not collide');
    // Tab + restore are <button>s; they must neutralize the legacy unscoped
    // _forms.css leak (width:100%;padding:20px;margin-top:10px/25px) or they
    // get pushed downwards (user report). Regression guard for the
    // width:auto/margin:0/box-sizing reset.
    t.assert(/\.tp-full-tab\{[^}]*width:auto[^}]*margin:0[^}]*box-sizing:border-box\}/.test(mjsSrc),
      'tp-full-tab neutralizes the _forms.css button leak (width:auto;margin:0;box-sizing)');
    t.assert(/\.tp-full-restore\{[^}]*width:auto[^}]*margin:0[^}]*box-sizing:border-box\}/.test(mjsSrc),
      'tp-full-restore neutralizes the _forms.css button leak (width:auto;margin:0;box-sizing)');
    // Set Home / home-base drill-down must open the canonical set-location
    // panel in the right inspector (regression: it called
    // globalShowPanel('location'), an unregistered id, so the action
    // silently did nothing). 'set-location' is the registered panel id and
    // mounts via globalRightInspector.mountPanel (topbar badge / setup card
    // route); the 'location' id must never be referenced again.
    t.assert(/mountPanel\('set-location'\)/.test(mjsSrc),
      'home-base drill-down mounts the set-location panel (dashboard action + readiness)');
    // The Home Base TELEMETRY CARD routes through _runFullAction('home');
    // it must land on the same canonical set-location panel (regression:
    // the action had no branch, so the card was a dead button styled like a
    // live one).
    t.assert(/act === 'home'/.test(mjsSrc)
      && /act === 'home'[\s\S]{0,600}mountPanel\('set-location'\)/.test(mjsSrc),
      '_runFullAction(\'home\') mounts the set-location panel (telemetry card drill-down)');
    t.assert(mjsSrc.indexOf("globalShowPanel('location')") === -1
      && mjsSrc.indexOf("globalOpenWidgetFullPanel('Location')") === -1,
      'no stale \'location\' panel id remains in the home-base drill-downs');
  });

  await tester.group('full widget does not clobber the compact widget\u2019s rule engine global (audit: load-order bug)', (t) => {
    // index-shell.html imports TripDialerWidget.mjs BEFORE TripDialerFullWidget.mjs.
    // The compact widget installs the REAL buildTripDialerDashboardSuggestions;
    // the full widget must not overwrite it with its empty standalone stub.
    const realEngine = function () { return { sugs: [{ rule: 'no_home_location' }], total: 1 }; };
    const sb = buildSandbox({ overrides: { window: { buildTripDialerDashboardSuggestions: realEngine } } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    t.assert(sb.sandbox.window.buildTripDialerDashboardSuggestions === realEngine,
      'existing rule engine global is preserved (not clobbered by the standalone stub)');
    // Without a pre-installed engine (standalone full-widget mount), the stub
    // still installs so the debug seam has a no-op target.
    const sbEmpty = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    t.assert(typeof sbEmpty.sandbox.window.buildTripDialerDashboardSuggestions === 'function',
      'standalone mount installs the empty stub fallback');
    t.assert(sbEmpty.sandbox.window.buildTripDialerDashboardSuggestions(null, null).sugs.length === 0,
      'standalone stub returns an empty feed');
  });

  await tester.group('dashboard surface renders Dashboard Logic instead of Mission Navigator', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
    t.assert(slot._innerHTML.includes('Dashboard Logic'), 'dashboard surface exposes Dashboard Logic tab');
    t.assert(slot._innerHTML.includes('App Telemetry & Foundation'), 'dashboard surface renders app telemetry');
    t.assert(!slot._innerHTML.includes('Mission Navigator &amp; Readiness'), 'dashboard surface does not render active-trip title');
    // The temporary Debug Suggestions tab was removed per user request
    // (2026-09) — the Proactive Advisor is the real suggestions surface.
    t.assert(!slot._innerHTML.includes('Debug Suggestions'), 'temporary debug tab is removed');
    t.assert(!slot._innerHTML.includes('data-dashboard-view="debug"'), 'debug view is not rendered in the dashboard widget');
  });

  await tester.group('dashboard telemetry hides disabled plugin surfaces', (t) => {
    const ls = { getItem(k) { return k === 'plugin_gearManager' || k === 'plugin_map' ? 'false' : null; }, setItem() {}, removeItem() {} };
    const sb = buildSandbox({ overrides: { localStorage: ls } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
    t.assert(!slot._innerHTML.includes('data-tp-tele-act="closet"'), 'disabled Gear Closet telemetry card is absent');
    t.assert(!slot._innerHTML.includes('data-tp-tele-act="routes"'), 'disabled Saved Routes telemetry card is absent');
    t.assert(slot._innerHTML.includes('Home Base'), 'core Home Base telemetry remains visible');
    t.assert(!slot._innerHTML.includes('gear, routes and spots are synced'), 'dashboard copy does not mention disabled plugin foundations');
  });

  await tester.group('dashboard Proactive Advisor renders a real suggestion feed (mockup §2)', (t) => {
    // The full widget stubs window.buildTripDialerDashboardSuggestions at init;
    // override it AFTER loading the source so the advisor feed has suggestions.
    const ls = { _store: {}, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sb = buildSandbox({ overrides: { i18nDict: {}, localStorage: ls } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.buildTripDialerDashboardSuggestions = function () {
      return { sugs: [
        { cls: 'tp-sug-warn', icon: '📍', id: 'tp-dash-sug-home', rule: 'no_home_location', title: 'Trip Dialer', html: 'No home location is set. Set your base for weather, sunrise, and trip insights.', actionCls: 'tp-btn-action tp-btn-warn', actionLabel: '📍 Set Home', actionId: 'tp-dash-act-home', dismissId: 'tp-dash-dsm-home', weight: 100, dashRule: true, pluginId: 'geolocation', action: 'Set Home' },
        { cls: 'tp-sug-succ', icon: '🧭', id: 'tp-dash-sug-ready', rule: 'all_set_ready', title: 'Trip Dialer', html: 'Everything\u2019s ready. Plan your next adventure.', actionCls: 'tp-btn-action tp-btn-succ', actionLabel: '🧭 Plan New Trip', actionId: 'tp-dash-act-plan-trip', dismissId: 'tp-dash-dsm-ready', weight: 10, dashRule: true, pluginId: 'system', action: 'Plan New Trip' },
      ], total: 2 };
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
    t.assert(slot._innerHTML.includes('data-dashboard-view="advisor"'), 'advisor box renders in the dashboard logic view');
    t.assert(slot._innerHTML.includes('data-tp-advisor-dismiss="no_home_location"'), 'advisor renders a dismissible card for no_home_location');
    t.assert(slot._innerHTML.includes('data-tp-advisor-act="no_home_location"'), 'advisor card action is wired by rule');
    t.assert(slot._innerHTML.includes('data-tp-advisor-dismiss="all_set_ready"'), 'advisor renders the all_set_ready card too');
    t.assert(slot._innerHTML.includes('SETUP BASE') && slot._innerHTML.includes('ALL SET'), 'advisor cards carry mono tag chips');
    t.assert(slot._innerHTML.includes('📍 No Home Location') && slot._innerHTML.includes('🧭 Ready for Your Next Trip'), 'advisor cards carry icon + localized heading');
    t.assert(slot._innerHTML.includes('📍 Set Home') && slot._innerHTML.includes('🧭 Plan New Trip'), 'advisor cards carry the rule action buttons');
    // Dismissal isolation: the dashboard advisor uses the dashboard key,
    // never the Active-Trip td_guide_dismissed_suggestions key.
    t.assert(/td_guide_dashboard_dismissed/.test(mjsSrc), 'advisor dismiss reads/writes the dashboard dismissal key');
  });

  await tester.group('dashboard Proactive Advisor empty + restore states', (t) => {
    // (a) No suggestions + nothing dismissed → the running empty-state hint.
    const lsA = { _store: {}, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbA = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsA } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, { surface: 'dashboard' });
    t.assert(slotA._innerHTML.includes('tp-full-advisor-empty'), 'no suggestions → advisor renders the empty-state hint');
    t.assert(slotA._innerHTML.includes('All active rule engines are running'), 'empty state uses the running copy when nothing is dismissed');

    // (b) A dismissed rule + no other suggestions → Restore button + restore copy.
    const lsB = { _store: { td_guide_dashboard_dismissed: JSON.stringify(['no_home_location']) }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbB = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsB } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.buildTripDialerDashboardSuggestions = function () {
      return { sugs: [{ cls: 'tp-sug-warn', icon: '📍', id: 'tp-dash-sug-home', rule: 'no_home_location', title: 'Trip Dialer', html: 'No home location is set.', actionCls: 'tp-btn-action tp-btn-warn', actionLabel: '📍 Set Home', actionId: 'tp-dash-act-home', dismissId: 'tp-dash-dsm-home', weight: 100, dashRule: true, pluginId: 'geolocation', action: 'Set Home' }], total: 1 };
    };
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, { surface: 'dashboard' });
    t.assert(slotB._innerHTML.includes('id="tp-full-advisor-restore"'), 'dismissed suggestion → Restore button renders');
    t.assert(!slotB._innerHTML.includes('data-tp-advisor-dismiss="no_home_location"'), 'dismissed suggestion is filtered out of the feed');
    t.assert(slotB._innerHTML.includes('You have dismissed 1 suggestion'), 'dismissed + empty feed → restore copy renders');
  });

  // ── D13 (audit PR-SEP-9): the dashboard RULE TABLE, not just the dismissals ──
  //
  // D13's other claim is that the rule engine's *tables* are implemented twice:
  // the compact dialer emits the rules, and this file carried its own copies of
  // the two tables that consume them — the tag/heading map and the action
  // router. Two hand-maintained lists is a promise to keep them equal, and it
  // was broken: the engine emits 17 dashboard rules and these copies answered
  // for 13. The four orphans rendered with a machine-derived label (the rule id
  // uppercased) and, when clicked, fell off the end of the if/else chain: the
  // card was DISMISSED and nothing opened — so it never came back.
  await tester.group('D13: the advisor never answers a rule from a private list', (t) => {
    // The inventory is DERIVED from the engine's own source. A hand-written
    // list here would be the same duplication in test form, and it would
    // quietly agree with a second omission — the failure this audit already
    // recorded once ("a mutation that cannot apply looks exactly like a test
    // that cannot fail").
    const widgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripDialerWidget.mjs'), 'utf8');
    // Balanced-brace the ONE function, not a slice to a later marker: a slice
    // that runs past its end swallows the trip-surface rule engine, and the
    // inventory then lists ~36 rules of which 19 can never reach this widget —
    // which reads as a wall of failures rather than the four that are real.
    const at = widgetSrc.indexOf('function buildDashboardSuggestions(');
    const open = widgetSrc.indexOf('{', at);
    let depth = 0, end = -1;
    for (let i = open; i < widgetSrc.length; i++) {
      if (widgetSrc[i] === '{') depth++;
      else if (widgetSrc[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const engine = widgetSrc.slice(open, end + 1);
    const engineRules = [...new Set([...engine.matchAll(/\brule: '([a-z0-9_]+)'/g)].map((x) => x[1]))].sort();
    t.assert(engineRules.length >= 15,
      'only ' + engineRules.length + ' dashboard rules parsed from the engine — the derivation broke, '
      + 'so every rule-coverage assertion below would be vacuous (anti-no-op floor)');
    // Every rule the engine emits is a DASHBOARD rule (it marks them all
    // `dashRule: true`), so the whole set can reach this widget's feed.
    t.assert(engine.split('push({').length - 1 === engineRules.length,
      'the engine pushes more suggestions than it names rules — one push has no rule, '
      + 'so the coverage loop below would be checking something else');

    // The four the private copies never answered for. Each is a distinct
    // silent failure, so they are named rather than counted.
    const orphans = ['api_key_missing', 'appearance_personalize', 'more_items', 'profile_incomplete'];
    for (const r of orphans) {
      t.assert(engineRules.includes(r), r + ' is no longer an engine rule — retire it from the orphan list');
    }

    // The duplication itself, asserted on the source. A rule-id-keyed literal
    // map and an id-branching if/else chain are the same second copy spelled
    // two ways, so both are refused.
    t.assert(!/var meta = \{[\s\S]*?\}\[sug\.rule\]/.test(mjsSrc),
      'this widget no longer carries its own rule-id → tag/heading table');
    const router = mjsSrc.match(/function _runDashboardAdvisorAction[\s\S]*?\n}/);
    t.assert(!!router, 'the advisor action router is still present (the behaviour must survive)');
    if (router) {
      t.assert(!/rule === '/.test(router[0]),
        'the advisor action router no longer branches on literal rule ids');
    }

    // Behaviour: every rule the engine can emit renders a card carrying the
    // table's OWN tag. The bug this replaces is subtler than "a card is
    // missing": a rule with no table entry did not fail, it fell through to a
    // fallback that rendered the rule id uppercased — which reads as a
    // deliberate label. So the assertion is not "some card exists" but "this
    // card is named by the table, and the table has an entry".
    const lsAll = { _store: {}, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbAll = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsAll } });
    vm.runInContext(stripEsm(mjsSrc), sbAll.sandbox);
    sbAll.sandbox.window.buildTripDialerDashboardSuggestions = function () {
      return {
        sugs: engineRules.map(function (r) {
          return { cls: '', icon: '•', id: 'tp-dash-sug-' + r, rule: r, title: 'Trip Dialer',
            html: 'body for ' + r, actionCls: 'tp-btn-action', actionLabel: 'Act ' + r,
            actionId: 'tp-dash-act-' + r, dismissId: 'tp-dash-dsm-' + r,
            weight: 50, dashRule: true, pluginId: 'system', action: 'Act' };
        }),
        total: engineRules.length,
      };
    };
    const slotAll = buildMockSlot();
    sbAll.sandbox.window.mountTripDialerFull(slotAll, { surface: 'dashboard' });
    const table = sbAll.sandbox.__rules;
    for (const r of engineRules) {
      t.assert(!!table[r], r + ' has no entry in the shared rule table — its card would be '
        + 'labelled with the rule id and its button would open nothing');
    }
    for (const r of engineRules) {
      t.assert(slotAll._innerHTML.includes('data-tp-advisor-dismiss="' + r + '"'),
        r + ' renders a card in the advisor feed');
      if (table[r]) {
        t.assert(slotAll._innerHTML.includes('>' + table[r].tag + '<'),
          r + ' is labelled by the table ("' + table[r].tag + '"), not by a derived id');
      }
    }

    // Behaviour: clicking an orphan's action opens a surface. Before the fix the
    // click fell off the end of the chain — the card was dismissed and nothing
    // was opened, which is the worst outcome because the dismissal is silent
    // and permanent.
    for (const r of orphans) {
      const opened = [];
      const ls = { _store: {}, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
      const sb = buildSandbox({
        overrides: {
          i18nDict: {}, localStorage: ls,
          window: {
            globalShowPanel: (id) => { opened.push('show:' + id); },
            globalOpenWidgetFullPanel: (id) => { opened.push('full:' + id); },
            globalOpenPreferencesModal: (id) => { opened.push('prefs:' + id); },
            globalRightInspector: { mountPanel: (id) => { opened.push('insp:' + id); return true; } },
            globalShellMode: { set: (m) => { opened.push('mode:' + m); } },
          },
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      sb.sandbox.window.buildTripDialerDashboardSuggestions = function () {
        return { sugs: [{ cls: '', icon: '•', id: 'tp-dash-sug-' + r, rule: r, title: 'Trip Dialer',
          html: 'body', actionCls: 'tp-btn-action', actionLabel: 'Act ' + r,
          actionId: 'tp-dash-act-' + r, dismissId: 'tp-dash-dsm-' + r,
          weight: 50, dashRule: true, pluginId: 'system', action: 'Act' }], total: 1 };
      };
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
      const btn = slot.querySelectorAll('[data-tp-advisor-act]')[0];
      t.assert(!!btn, r + ': the advisor renders an action button');
      if (btn) {
        btn.click();
        t.assert(opened.length > 0,
          r + ': clicking its action opens a surface (opened: ' + JSON.stringify(opened) + ')');
      }
    }
  });

  // The temporary Suggestion Debug tab + its tests were removed per user
  // request (2026-09): the Proactive Advisor is the real suggestions surface.


  await tester.group('crew readiness is satisfiable with the Emergency Contact plugin off', (t) => {
    // The crew row is owned by adventureTeam but asked for an emergency contact,
    // which belongs to travelHelper. With that plugin off the row could never be
    // done: a permanent "Add crew members and an emergency contact in Profile"
    // pointing at a field the Profile no longer shows (user report 2026-11).
    const makeStore = (store) => ({
      _store: store,
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    });
    const mount = (store) => {
      const sb = buildSandbox({ overrides: { i18nDict: {}, localStorage: makeStore(store) } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
      return slot;
    };

    // (a) travelHelper OFF + crew synced, no contact anywhere → the crew row is
    //     DONE, and it reports only the crew it can actually read.
    const off = mount({
      plugin_travelHelper: 'false',
      crew_explorers_list: JSON.stringify([{ id: 'c1', name: 'Sam' }]),
    });
    t.assert(off._innerHTML.includes('class="tp-full-item tp-full-item-act done" data-tp-readiness-act="crew"'),
      'travelHelper off + crew synced: the crew row is done (got: '
        + (off._innerHTML.match(/class="tp-full-item[^"]*" data-tp-readiness-act="crew"/) || ['none'])[0] + ')');
    t.assert(off._innerHTML.includes('1 crew synced'),
      'the row reports the crew it actually has');
    t.assert(!off._innerHTML.includes('emergency contact ready'),
      'the row does not claim an emergency contact it cannot read');
    t.assert(!off._innerHTML.includes('Add crew members and an emergency contact in Profile'),
      'and never demands one from a user who switched the plugin off');
    t.assert(off._innerHTML.includes('data-tp-readiness-na-act="sos"'),
      'the SOS row itself is the n/a Enable row (its plugin is off)');

    // (b) travelHelper OFF + no crew → the row is still a real gap, worded for
    //     the crew alone.
    const offEmpty = mount({ plugin_travelHelper: 'false' });
    t.assert(offEmpty._innerHTML.includes('Add crew members in Profile'),
      'no crew + plugin off: the row asks for crew, not for a contact');
    t.assert(!offEmpty._innerHTML.includes('Add crew members and an emergency contact in Profile'),
      '…and never mentions the disabled contact field');

    // (c) Control: travelHelper ON without a contact keeps the original demand —
    //     the gate must not weaken the real check.
    const on = mount({
      crew_explorers_list: JSON.stringify([{ id: 'c1', name: 'Sam' }]),
    });
    t.assert(on._innerHTML.includes('Add crew members and an emergency contact in Profile'),
      'travelHelper on without a contact: the crew row still asks for one');
    t.assert(!on._innerHTML.includes('class="tp-full-item tp-full-item-act done" data-tp-readiness-act="crew"'),
      '…and the row is not done');
  });

  await tester.group('deployed shell: the pre-trail radar is dashboard-only', (t) => {
    // User request 2026-11: the Go / No-Go radar is PLANNING content, so it must
    // not head a deployed trip — where "Forecast loaded for your departure
    // window" / "Route & Waypoint GPS Loaded" read as plan steps for a trip the
    // user has already started.
    const onTrail = buildSandbox({ overrides: { window: { globalShellMode: { check: function () { return 'deployed'; } } } } });
    vm.runInContext(stripEsm(mjsSrc), onTrail.sandbox);
    const slot = buildMockSlot();
    onTrail.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.indexOf('Go / No-Go Radar') === -1,
      'deployed shell: no pre-trail radar box on the Active Trip inspector');
    t.assert(slot._innerHTML.indexOf('at-insp-trip-dialer') !== -1,
      'deployed shell: the inspector chrome still mounts');

    // Control: the same prep state in dashboard mode keeps the radar — the gate
    // is the shell mode, not a blanket removal of the surface.
    const dash = buildSandbox({ overrides: { window: { globalShellMode: { check: function () { return 'dashboard'; } } } } });
    vm.runInContext(stripEsm(mjsSrc), dash.sandbox);
    const slot2 = buildMockSlot();
    dash.sandbox.window.mountTripDialerFull(slot2, {});
    t.assert(slot2._innerHTML.indexOf('Go / No-Go Radar') !== -1,
      'dashboard shell: the pre-trail radar still renders');
  });

  await tester.group('dashboard System Readiness & Data Gaps renders a live checklist (mockup §Readiness)', (t) => {
    // (a) Fully populated → all 6 foundations done, 6 / 6 badge, ✓ checks.
    const lsA = { _store: {
      user_location_name: 'Boulder, CO',
      td_gear_closet: JSON.stringify([{ name: 'Pack' }]),
      td_saved_routes: JSON.stringify([{ name: 'Loop' }]),
      td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      crew_explorers_list: JSON.stringify([{ id: 'c1', name: 'Sam' }]),
    }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    // The Hydration & Nutrition plan is the seventh foundation, so this
    // "everything configured" fixture seeds the two bridges that own it.
    const sbA = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsA, homeName: 'Boulder, CO', window: {
      HydrationScenarioCalculator: {
        tripDraftScenario: function (d) { return d || {}; },
        calculate: function () { return { totalWater: 2 }; },
      },
      MealLibrary: {
        surfaceTripKey: function () { return 'trip-1'; },
        getSelection: function () { return { oats: 1 }; },
      },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, { surface: 'dashboard' });
    t.assert(slotA._innerHTML.includes('data-dashboard-view="readiness"'), 'readiness tab renders in the dashboard widget');
    t.assert(slotA._innerHTML.includes('data-tp-readiness-act="home"'), 'Home readiness row renders');
    t.assert(slotA._innerHTML.includes('data-tp-readiness-act="gear"'), 'Gear readiness row renders');
    t.assert(slotA._innerHTML.includes('data-tp-readiness-act="routes"'), 'Routes readiness row renders');
    t.assert(slotA._innerHTML.includes('data-tp-readiness-act="sos"'), 'Emergency SOS readiness row renders');
    t.assert(slotA._innerHTML.includes('data-tp-readiness-act="crew"'), 'Adventure Crew readiness row renders');
    t.assert(slotA._innerHTML.includes('data-tp-readiness-act="rules"'), 'Logic Rules readiness row renders');
    t.assert(slotA._innerHTML.includes('data-tp-readiness-act="weather"'), 'Weather Forecast readiness row renders');
    t.assert(slotA._innerHTML.includes('>8 / 8<') && slotA._innerHTML.includes('>8/8<'),
      'fully configured → readiness meta and tab badge read 8 / 8 (the weather forecast is the eighth foundation)');
    // Sorted by item TITLE (user request), not by the order the file builds them.
    const ORDER = ['Adventure Crew &amp; Profile Ready', 'Emergency SOS Contact Set',
      'Gear Closet Initialized', 'Home Location Configured', 'Hydration &amp; Nutrition Planned',
      'Logic Rules Baseline Enabled', 'Trail &amp; Route Hub Active', 'Weather Forecast Ready'];
    const orderPositions = ORDER.map(function (s) { return slotA._innerHTML.indexOf(s); });
    t.assert(orderPositions.every(function (p) { return p !== -1; })
      && orderPositions.slice(1).every(function (p, i) { return p > orderPositions[i]; }),
      'readiness rows are sorted by item title (got ' + orderPositions.join(',') + ')');
    t.assert(slotA._innerHTML.includes('Boulder, CO · base coordinates ready'), 'home row desc reflects the real home location');
    //
    // The migration itself, as an assertion: the store's answer is what paints,
    // not the raw key. The two are set to DIFFERENT values on purpose, because a
    // fixture that seeded both identically would let a private `user_location_name`
    // read satisfy the assertion and the whole change would be untested. This is
    // the defect the user reported — a home with no resolved name stored a
    // coordinate pair, and this card printed it under a "📍 Home Base" label.
    const lsStore = { _store: { user_location_name: '38.9838, -3.9305' },
      getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbStore = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsStore, homeName: 'Almadén, Spain' } });
    vm.runInContext(stripEsm(mjsSrc), sbStore.sandbox);
    const slotStore = buildMockSlot();
    sbStore.sandbox.window.mountTripDialerFull(slotStore, { surface: 'dashboard' });
    t.assert(slotStore._innerHTML.includes('Almadén, Spain'),
      'the home label comes from GlobalLocationStore.homeLabel(), not the raw user_location_name key');
    t.assert(!slotStore._innerHTML.includes('38.9838, -3.9305'),
      '…so a coordinate pair stored as the home name is never printed as one (the reported defect)');
    // And the nameless-but-set branch keeps the card truthful rather than blank.
    const sbNameless = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsStore, homeNameless: true } });
    vm.runInContext(stripEsm(mjsSrc), sbNameless.sandbox);
    const slotNameless = buildMockSlot();
    sbNameless.sandbox.window.mountTripDialerFull(slotNameless, { surface: 'dashboard' });
    t.assert(!slotNameless._innerHTML.includes('38.9838, -3.9305') && !slotNameless._innerHTML.includes('>Not Set<'),
      'a home that is set but nameless reads as the caller\'s word (Home), never as coordinates and never as unset');
    t.assert(slotA._innerHTML.includes('1 catalog items'), 'gear row desc reflects the real item count');
    // Knowledge & Achievements box renders in the same tab (no repository in
    // this sandbox → the empty-state copy, never a fabricated badge).
    t.assert(slotA._innerHTML.includes('Knowledge &amp; Achievements'), 'achievements box renders');
    t.assert(slotA._innerHTML.includes('No badges earned yet'), 'no repository → achievements empty state (never fabricated)');

    // (b) Fresh state → undone rows are drill-down buttons (Fix aria);
    //     disabled plugin rows render as TAPPABLE Enable buttons (they open
    //     the Preferences modal on the owning plugin, per user request) and
    //     are excluded from the count. No resolving-surface drill-down
    //     (data-tp-readiness-act) — the enable path is the only action.
    const lsB = { _store: { plugin_gearManager: 'false' }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbB = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsB } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, { surface: 'dashboard' });
    t.assert(/aria-label="Fix: /.test(slotB._innerHTML), 'undone readiness rows carry the Fix: {title} aria');
    t.assert(slotB._innerHTML.includes('data-tp-readiness-na-act="gear"') && slotB._innerHTML.includes('data-tp-readiness-act="gear"') === false,
      'disabled gearManager → gear row renders as an Enable button (na-act, no resolving-surface drill-down)');
    t.assert(slotB._innerHTML.includes('tp-full-item-act na') && slotB._innerHTML.includes('Enable'),
      'disabled gearManager → gear row carries the actionable na style + Enable tag');
    // gearManager off makes the LOGIC RULES row n/a too, so nothing is done and
    // six rows are applicable: home, crew, SOS, routes, the HNP plan and the
    // weather forecast.
    const ratiosB = slotB._innerHTML.match(/>\d+ \/ \d+</g) || [];
    // The weather row is done here (its plugin is on); gear + rules are the two
    // n/a rows, leaving six applicable.
    t.assert(ratiosB.indexOf('>1 / 6<') !== -1,
      'n/a rows excluded from the readiness count (1 done of 6 applicable; got ' + ratiosB.join(',') + ')');
    // Clicking the disabled gear row opens the Preferences modal (plugins
    // section) — the canonical enable seam.
    const openedPrefs = [];
    const sbB2 = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsB, window: { globalOpenPreferencesModal: function (s) { openedPrefs.push(s); } } } });
    vm.runInContext(stripEsm(mjsSrc), sbB2.sandbox);
    const slotB2 = buildMockSlot();
    sbB2.sandbox.window.mountTripDialerFull(slotB2, { surface: 'dashboard' });
    const naNodes = slotB2.querySelectorAll('[data-tp-readiness-na-act]');
    t.assert(naNodes.length >= 1, 'disabled plugin rows expose a tappable na-act node');
    (naNodes[0]._clickHandlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(openedPrefs.includes('plugins'), 'clicking a disabled readiness row opens the Preferences plugins section');

    // (c) AchievementRepository seam → earned badge names + count meta render.
    const lsC = { _store: {}, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbC = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsC, window: {
      AchievementRepository: {
        getAll: function () {
          return [
            { name: 'Ultralight Pioneer', earned: true },
            { name: 'Alpine Weather Master', earned: true },
            { name: 'Leave No Trace 100km', earned: false },
          ];
        },
      },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, { surface: 'dashboard' });
    t.assert(slotC._innerHTML.includes('class="tp-full-ach-list"'), 'earned badge rows render in the achievements list');
    t.assert(slotC._innerHTML.includes('Ultralight Pioneer') && slotC._innerHTML.includes('Alpine Weather Master'), 'earned badge names render');
    t.assert(slotC._innerHTML.includes('Unlocked') && slotC._innerHTML.includes('2 / 3 Badges'), 'achievements meta shows the earned/total count');
    t.assert(!slotC._innerHTML.includes('Leave No Trace 100km'), 'not-yet-earned badges are not listed as unlocked');
  });

  await tester.group('the Direct Dashboard Actions grid is gone, and its seam survives', (t) => {
    // Removed: the "⚡ Direct Dashboard Actions" box (mockup §Quick Launch)
    // restated four entry points the surrounding surfaces already own, so the
    // panel had two routes to the same destination. The regression that
    // matters is not "the markup is absent" — it is that removing the grid
    // must NOT take `_runDashboardAction` with it, because the Logic Rules box
    // and the readiness checklist still drill through it.
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
    t.assert(!slot._innerHTML.includes('data-dashboard-view="actions"'), 'the actions box does not render');
    t.assert(!slot._innerHTML.includes('data-tp-dash-act'), 'no action-grid buttons render');
    t.assert(!slot._innerHTML.includes('Direct Dashboard Actions'), 'the grid heading is gone');
    t.assert(!mjsSrc.includes('tp-full-action-grid'), 'the grid CSS is removed with it');
    t.assert(!mjsSrc.includes('_dashboardActionsHtml') && !mjsSrc.includes('_wireDashboardActions'),
      'neither the renderer nor the grid wiring survives as dead code');
    // The tab router must not still name a view that no longer exists.
    t.assert(!mjsSrc.includes("'logic','advisor','actions'"), 'the logic tab no longer lists the removed view');
    // The seam itself is still there for its two remaining callers.
    t.assert(mjsSrc.includes("function _runDashboardAction(act)"), '_runDashboardAction still exists');
    t.assert(slot._innerHTML.includes('data-tp-rules-open'), 'the Logic Rules box still opens the configurator');
  });

  await tester.group('dashboard plugin-aware surfaces hide when their owning plugin is off (user request)', (t) => {
    // (a) gearManager off → Logic Rules tab + box + Manage Closet / Rules
    //     Engine action buttons all disappear; achievements box still shows
    //     (achievements plugin still on).
    const lsA = { _store: { plugin_gearManager: 'false' }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbA = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsA } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, { surface: 'dashboard' });
    t.assert(!slotA._innerHTML.includes('data-dashboard-tab="rules"'), 'gearManager off → Logic Rules tab is omitted');
    t.assert(!slotA._innerHTML.includes('data-dashboard-view="rules"'), 'gearManager off → Logic Rules box is omitted');
    t.assert(!slotA._innerHTML.includes('data-tp-dash-act="closet"'), 'gearManager off → Manage Closet action is omitted');
    t.assert(!slotA._innerHTML.includes('data-tp-dash-act="rules"'), 'gearManager off → Rules Engine action is omitted');
    t.assert(!slotA._innerHTML.includes('data-dashboard-view="actions"'),
      'the removed actions grid has no plugin-dependent surface left to gate');
    t.assert(slotA._innerHTML.includes('Knowledge &amp; Achievements'), 'achievements box stays when only gearManager is off');

    // (b) map off → Import GPX action hidden; readiness route row becomes a
    //     tappable Enable button; telemetry routes card hidden.
    const lsB = { _store: { plugin_map: 'false' }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbB = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsB } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, { surface: 'dashboard' });
    t.assert(!slotB._innerHTML.includes('data-tp-dash-act="import"'), 'map off → Import GPX action is omitted (the grid it lived in is gone)');
    t.assert(slotB._innerHTML.includes('data-dashboard-view="advisor"'), 'map off → the advisor surface still renders');
    t.assert(slotB._innerHTML.includes('data-tp-readiness-na-act="routes"'), 'map off → routes readiness row renders as an Enable button');
    t.assert(!slotB._innerHTML.includes('data-tp-tele-act="routes"'), 'map off → Saved Routes telemetry card is omitted');

    // (c) achievements off → Knowledge & Achievements box hidden.
    const lsC = { _store: { plugin_achievements: 'false' }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbC = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsC } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, { surface: 'dashboard' });
    t.assert(!slotC._innerHTML.includes('Knowledge &amp; Achievements'), 'achievements off → Knowledge & Achievements box is omitted');
    t.assert(!slotC._innerHTML.includes('class="tp-full-ach-list"'), 'achievements off → no achievement rows render');

    // (d) all plugins on → Logic Rules tab + all four action buttons render.
    const sbD = buildSandbox({ overrides: { i18nDict: {} } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerFull(slotD, { surface: 'dashboard' });
    t.assert(slotD._innerHTML.includes('data-dashboard-tab="rules"'), 'plugins on → Logic Rules tab renders');
    t.assert(slotD._innerHTML.includes('data-tp-rules-open'),
      'plugins on → the Logic Rules box still opens the configurator');
  });

  await tester.group('readiness rows follow their OWNING plugin and HNP plans a row (user report 2026-11)', (t) => {
    const mkLs = (o) => ({ _store: o || {}, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } });
    // (a) Every owning plugin off → none of these is an actionable GAP any more.
    //     They render as the same tappable Enable row the gear/routes rows use,
    //     so a switched-off plugin never sits on the checklist demanding an
    //     emergency contact the user cannot configure.
    const sbA = buildSandbox({ overrides: { i18nDict: {}, localStorage: mkLs({
      plugin_adventureTeam: 'false', plugin_travelHelper: 'false',
      plugin_gearManager: 'false', plugin_hydrationNutrition: 'false' }), } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, { surface: 'dashboard' });
    ['crew', 'sos', 'rules', 'hnp'].forEach((k) => {
      t.assert(!slotA._innerHTML.includes('data-tp-readiness-act="' + k + '"'),
        k + ' row is not an actionable gap when its plugin is off');
      t.assert(slotA._innerHTML.includes('data-tp-readiness-na-act="' + k + '"'),
        k + ' row renders as the tappable Enable row instead');
    });
    t.assert(slotA._innerHTML.includes('Plugin disabled — n/a.'), 'the disabled rows say why they are n/a');

    // (b) HNP on with real plan data → the new row is done and states the plan
    //     in the plan's own units (litres and servings, never a guess).
    const sbB = buildSandbox({ overrides: { i18nDict: {}, localStorage: mkLs({ plugin_hydrationNutrition: 'true' }), window: {
      HydrationScenarioCalculator: {
        tripDraftScenario: function (d) { return d || {}; },
        calculate: function () { return { totalWater: 2.4 }; },
      },
      MealLibrary: {
        surfaceTripKey: function () { return 'trip-1'; },
        getSelection: function () { return { oats: 2, nuts: 1 }; },
      },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, { surface: 'dashboard' });
    t.assert(slotB._innerHTML.includes('data-tp-readiness-act="hnp"'), 'HNP row is actionable when its plugin is on');
    t.assert(slotB._innerHTML.includes('2.4 L water') && slotB._innerHTML.includes('3 servings planned'),
      'the row states the water target and the planned servings');
    t.assert(!slotB._innerHTML.includes('No water target or meals planned yet'),
      'a planned trip is not reported as empty');

    // (c) Plugin on, nothing planned → the row is empty and honest.
    const sbC = buildSandbox({ overrides: { i18nDict: {}, localStorage: mkLs({}) } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, { surface: 'dashboard' });
    t.assert(slotC._innerHTML.includes('data-tp-readiness-act="hnp"')
      && slotC._innerHTML.includes('No water target or meals planned yet'),
      'with no plan the HNP row is an actionable, empty-state gap');

    // (d) The dashboard offers no Active Mission tab (user request 2026-11).
    t.assert(!slotB._innerHTML.includes('data-dashboard-tab="active"'),
      'the Active Mission tab is not offered on the dashboard surface');
    t.assert(slotB._innerHTML.includes('data-dashboard-tab="readiness"')
      && slotB._innerHTML.includes('data-dashboard-tab="logic"'),
      'the other dashboard tabs still render');
  });

  await tester.group('dashboard achievements list shows ALL earned badges (no 3-row cap, user request)', (t) => {
    const ls = { _store: {}, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sb = buildSandbox({ overrides: { i18nDict: {}, localStorage: ls, window: {
      AchievementRepository: {
        getAll: function () {
          return [
            { name: 'First Steps', earned: true },
            { name: 'Multi-Day', earned: true },
            { name: 'Pathfinder', earned: true },
            { name: 'Ultralight Pioneer', earned: true },
            { name: 'Leave No Trace 100km', earned: false },
          ];
        },
      },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
    t.assert(slot._innerHTML.includes('Ultralight Pioneer'), '4th earned badge renders (previous 3-row cap removed)');
    t.assert(slot._innerHTML.includes('>4 / 5 Badges<'), 'meta reflects the full earned count (4 / 5)');
    const rows = (slot._innerHTML.match(/class="tp-full-ach-row"/g) || []).length;
    t.assert(rows === 4, 'all earned badges render as rows (got ' + rows + ', want 4)');
    t.assert(!slot._innerHTML.includes('Leave No Trace 100km'), 'not-yet-earned badges still excluded');
  });

  await tester.group('dashboard readiness list orders enabled rows before disabled-plugin rows (user request)', (t) => {
    const ls = { _store: { plugin_gearManager: 'false', plugin_map: 'false' }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sb = buildSandbox({ overrides: { i18nDict: {}, localStorage: ls } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
    const h = slot._innerHTML;
    const firstNa = h.indexOf('data-tp-readiness-na-act');
    t.assert(firstNa !== -1, 'disabled rows render in the readiness list');
    // Enabled rows (home / sos / rules) must appear BEFORE the first na row.
    t.assert(h.indexOf('data-tp-readiness-act="home"') < firstNa
      && h.indexOf('data-tp-readiness-act="sos"') < firstNa
      && h.indexOf('data-tp-readiness-act="rules"') < firstNa,
      'enabled foundations (home/sos/rules) sort before disabled-plugin rows');
  });

  await tester.group('dashboard header badge opens the Readiness & Gaps tab (user request)', (t) => {
    const ls = { _store: { plugin_gearManager: 'false' }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sb = buildSandbox({ overrides: { i18nDict: {}, localStorage: ls } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerDashboard(slot, { surface: 'dashboard' });
    const badge = slot.querySelector('.tp-full-badge');
    t.assert(badge && Array.isArray(badge._clickHandlers.click) && badge._clickHandlers.click.length > 0,
      'health badge is wired as a clickable shortcut');
    // The keydown handler (Enter/Space) is also wired so the badge is
    // keyboard-operable (role=button semantics).
    t.assert(badge && Array.isArray(badge._clickHandlers.keydown) && badge._clickHandlers.keydown.length > 0,
      'health badge wires a keyboard handler for Enter/Space');
  });

  await tester.group('dashboard telemetry LIVE LOCAL CACHE label renders a centered dot + muted LOCAL CACHE (user request)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerDashboard(slot, { surface: 'dashboard' });
    t.assert(slot._innerHTML.includes('tp-live-dot'), 'live-data dot renders as a dedicated centered span');
    t.assert(slot._innerHTML.includes('tp-live-live') && slot._innerHTML.includes('tp-live-muted'),
      'LIVE and LOCAL CACHE render as separate highlighted/muted spans');
    t.assert(/tp-live-dot\{[^}]*border-radius:50%/.test(mjsSrc), 'dot CSS uses a real circle (vertically centered, not a text glyph)');
  });

  await tester.group('the rule count comes from its owner, and never guesses zero (user report)', async (t) => {
    // The reported bug: the box said "0 Active" for a user who HAS rules. It
    // read `window.cachedLogicRules` / `window.cachedSleepRules`, which the
    // Logic Tuner fills from `#glm-rules-data` — and the server's
    // `getGearLogicHtml` render no longer emits that element (it returns a
    // "Rules Engine Under Reconstruction" placeholder), so the caches are
    // always absent or []. The owner that DOES serve the user's saved rules
    // is the `getUserLogicRules` RPC (server/rpc/gear-logic.js), so that is
    // what the box reads, and an unread count renders as "…", never as 0.
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const sandboxWithApi = (rpc) => buildSandbox({ overrides: { window: { API: { rpc: rpc } } } });
    // The badge text INSIDE one tab button. A `[^]*?` scan from the tab open
    // tag would run past `</button>` and match the box head's badge instead —
    // the two can disagree, which is the bug this reads for.
    const tabBadge = (html, tab) => {
      const open = html.indexOf('data-dashboard-tab="' + tab + '"');
      if (open === -1) return '(no tab)';
      const close = html.indexOf('</button>', open);
      if (close === -1) return '(unterminated tab)';
      const m = /<span class="tp-mono">([^<]*)<\/span>/.exec(html.slice(open, close));
      return m ? m[1] : '(no badge)';
    };

    // (a) First paint, before the owner's answer lands: the count is UNKNOWN,
    //     and the box says so instead of asserting zero.
    const pending = sandboxWithApi(() => new Promise(() => {}));
    vm.runInContext(stripEsm(mjsSrc), pending.sandbox);
    const slotPending = buildMockSlot();
    pending.sandbox.window.mountTripDialerFull(slotPending, { surface: 'dashboard' });
    t.assert(slotPending._innerHTML.includes('data-dashboard-view="rules"'), 'rules box renders in the dashboard widget');
    t.assert(slotPending._innerHTML.includes('Reading your saved rules'),
      'pending read → the box says it is reading, not "0 Active"');
    t.assert(!slotPending._innerHTML.includes('>0 Active<'),
      'a count that has not been read is never rendered as zero');

    // (b) The owner's answer: real clothing + sleep rules → real cards, the
    //     real count, and the RPC is the method actually called.
    let called = null;
    const okApi = sandboxWithApi((method) => {
      called = method;
      return Promise.resolve({
        clothing: [
          { id: 'r1', section: 'clothing', key: 'hiking_0_5', activity: 'Hiking', temp: '0–5°C', loadout: 'Comfort' },
          { id: 'r2', section: 'clothing', key: 'run_10_15', activity: 'Trail Running', temp: '10–15°C', loadout: 'Ultralight' },
        ],
        sleep: [{ id: 'r3', section: 'sleep', key: 'sleep_cold', temp: '-5 to -10°C', loadout: 'Comfort' }],
      });
    });
    vm.runInContext(stripEsm(mjsSrc), okApi.sandbox);
    const slotOk = buildMockSlot();
    okApi.sandbox.window.mountTripDialerFull(slotOk, { surface: 'dashboard' });
    await settle();
    t.assert(called === 'getUserLogicRules',
      'the count is read from the owner RPC (called: ' + called + ')');
    t.assert(slotOk._innerHTML.includes('>3 Active<'),
      'the user\'s real rule count is stated once it is read (3 = 2 clothing + 1 sleep)');
    t.assert(slotOk._innerHTML.includes('Hiking · 0–5°C')
      && slotOk._innerHTML.includes('IF 0–5°C AND Hiking → Comfort loadout'),
      'clothing rule renders from the DTO, in the same shape the cache path used');
    t.assert(slotOk._innerHTML.includes('Sleep · -5 to -10°C')
      && slotOk._innerHTML.includes('IF -5 to -10°C → Comfort sleep system'),
      'sleep rule renders from the DTO');
    t.assert(!slotOk._innerHTML.includes('Reading your saved rules'),
      'the loading line is gone once the answer lands');
    t.assert(slotOk._innerHTML.includes('data-dashboard-tab="rules"')
      && tabBadge(slotOk._innerHTML, 'rules') === '3 Active',
      'the tab badge states the same count as the box head (got: '
      + tabBadge(slotOk._innerHTML, 'rules') + ')');

    // (c) A read that could not happen is NOT zero either.
    const failApi = sandboxWithApi(() => Promise.reject(new Error('offline')));
    vm.runInContext(stripEsm(mjsSrc), failApi.sandbox);
    const slotFail = buildMockSlot();
    failApi.sandbox.window.mountTripDialerFull(slotFail, { surface: 'dashboard' });
    await settle();
    t.assert(slotFail._innerHTML.includes("Couldn't read your saved rules"),
      'a failed read is reported as unreadable, not as zero rules');
    t.assert(!slotFail._innerHTML.includes('>0 Active<'),
      'a failed read never renders "0 Active"');
    t.assert(slotFail._innerHTML.includes('>—<'), 'the badge shows an em dash, not a number');
    t.assert(tabBadge(slotFail._innerHTML, 'rules') === '—',
      'the tab badge states the same unreadable as the box head, not "…" beside "—" (got: '
      + tabBadge(slotFail._innerHTML, 'rules') + ')');

    // (d) A successful read that finds nothing IS zero — that is now a real
    //     statement about the user's rules, not a default.
    const emptyApi = sandboxWithApi(() => Promise.resolve({ clothing: [], sleep: [] }));
    vm.runInContext(stripEsm(mjsSrc), emptyApi.sandbox);
    const slotEmpty = buildMockSlot();
    emptyApi.sandbox.window.mountTripDialerFull(slotEmpty, { surface: 'dashboard' });
    await settle();
    t.assert(slotEmpty._innerHTML.includes('>0 Active<'),
      'an empty answer from the owner is the only thing that may say 0 Active');
    t.assert(slotEmpty._innerHTML.includes('Open the Logic Rules configurator to load'),
      'zero rules keeps the configurator empty state');

    // (e) A rule the user switched off is listed but not counted as active —
    //     the box's head says "Active Automations & Triggers".
    const offApi = sandboxWithApi(() => Promise.resolve({
      clothing: [
        { id: 'r1', activity: 'Hiking', temp: '0–5°C', loadout: 'Comfort', active: true },
        { id: 'r2', activity: 'Swimming', temp: '20–25°C', loadout: 'Minimal', active: false },
      ],
      sleep: [],
    }));
    vm.runInContext(stripEsm(mjsSrc), offApi.sandbox);
    const slotOff = buildMockSlot();
    offApi.sandbox.window.mountTripDialerFull(slotOff, { surface: 'dashboard' });
    await settle();
    t.assert(slotOff._innerHTML.includes('>1 Active<'),
      'a disabled rule is not counted as active (1 of 2)');
    t.assert(slotOff._innerHTML.includes('INACTIVE'),
      'a disabled rule is still listed, with an INACTIVE chip');
    t.assert(slotOff._innerHTML.includes('tp-full-rule-card'),
      'the disabled rule still renders a card (it exists, it is off)');
  });

  await tester.group('dashboard Logic Rules renders live rule cards from the tuner caches (mockup §Logic Rules)', (t) => {
    // (a) No tuner cache → honest empty state + configurator button, and the
    //     old placeholder text is gone. (The badge is NOT asserted here: with
    //     no owner answer it reads "…", which the group above owns.)
    const sbA = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, { surface: 'dashboard' });
    t.assert(slotA._innerHTML.includes('data-dashboard-view="rules"'), 'rules tab renders in the dashboard widget');
    t.assert(slotA._innerHTML.includes('Active Automations & Triggers'), 'rules box head renders');
    t.assert(slotA._innerHTML.includes('data-tp-rules-open') && slotA._innerHTML.includes('Open Full Logic Rules Configurator'),
      'configurator drill-down button always renders');
    t.assert(!slotA._innerHTML.includes('Weather, gear, route, and safety rules adapt to the current dashboard state'),
      'static placeholder text replaced by the live rules feed');

    // (a2) EVERY Direct Actions tile must reach a surface that exists. The
    //      grid is a promise of four one-tap seams, and two of them were dead:
    //      Rules Engine targeted the panel id `logicrules`, which is registered
    //      nowhere, and Import called `window.globalOpenImportDialog`, which is
    //      read in three places and DEFINED in none (the only function of that
    //      name is a method on `window.globalBucketActions` — the favourites
    //      list's CSV/JSON import, which is not even what the tile claims to
    //      do). Both were silent: no error, no navigation.
    //
    //      A render assertion cannot see any of it, so each tile is CLICKED and
    //      the real seam is asserted. The tiles are plugin-gated, so both gates
    //      are on. The dead targets are PRESENT on purpose: without them the
    //      old `typeof` guard is false, the branch is unreachable, and a test
    //      that passes against it proves nothing.
    {
      const ACTS = ['new-trip', 'import', 'closet', 'rules'];
      const build = () => {
        const calls = [];
        const sb = buildSandbox({ overrides: { window: {
          // Real seams.
          globalShellMode: { set: function (m) { calls.push('shellMode.set:' + m); return true; } },
          globalOpenWidgetFullPanel: function (n) { calls.push('widgetFull:' + n); return true; },
          globalShowPanel: function (id) { calls.push('showPanel:' + id); return true; },
          // Dead targets that MUST NOT be reached. Defined so that reaching one
          // is observable rather than silently skipped by a `typeof` guard.
          // The retired Pack List Optimizer modal opener is one of them: the
          // rules tile must reach the Gear Optimizer, never the dead modal.
          globalOpenImportDialog: function () { calls.push('DEAD:globalOpenImportDialog'); },
          globalReturnToDesigner: function () { calls.push('DEAD:globalReturnToDesigner'); },
          globalOpenGearConfigurationDirect: function () { calls.push('DEAD:globalOpenGearConfigurationDirect'); },
        } } });
        vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
        return { sb, calls };
      };
      for (const act of ACTS) {
        const r = build();
        const slot = buildMockSlot();
        r.sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
        // The grid is gone, so nothing renders `data-tp-dash-act` any more.
        // Assert the ABSENCE rather than pretending to click a dead node:
        // a test that fires handlers on markup the panel no longer renders
        // passes vacuously (an empty handler list "reaches" nothing and the
        // assertion below would have to be deleted, not satisfied).
        t.assert(!slot._innerHTML.includes('data-tp-dash-act'),
          'no ' + act + ' tile renders any more — the grid was removed, not re-homed');
      }
      // The seam is still exercised by the Logic Rules box, which is the one
      // caller that survived. Click it and assert it reaches a LIVE surface
      // and none of the dead ones — the tripwires above stay meaningful.
      {
        const rr = build();
        const sr = buildMockSlot();
        rr.sb.sandbox.window.mountTripDialerFull(sr, { surface: 'dashboard' });
        for (const fn of ((sr._handlersByFingerprint['data-tp-rules-open'] || {}).click || [])) {
          fn({ stopPropagation() {}, preventDefault() {} });
        }
        t.assert(rr.calls.length > 0,
          'the Logic Rules button still reaches a surface (called: ' + (rr.calls.join(', ') || 'NOTHING') + ')');
        t.assert(!rr.calls.some((c) => c.indexOf('DEAD:') === 0),
          'the Logic Rules button does not reach a dead seam (called: ' + rr.calls.join(', ') + ')');
      }
    }

    // (a3) The configurator button must actually OPEN something. It rendered
    //      for as long as the box existed while all three of its call sites
    //      mounted a panel id — 'logicrules' — that is registered nowhere, so
    //      the tap did nothing at all. A render assertion cannot see any of
    //      that, which is why this one is behavioural.
    //
    //      The rules surface it opens is the GEAR OPTIMIZER panel. The
    //      `smc-pack-optimizer` shared modal it used to open is gone, and
    //      `globalOpenGearConfigurationDirect` is still stubbed in the sandbox
    //      below purely as a tripwire.
    //
    //      BOTH remaining seams are exercised, because they are separate
    //      functions (`_runFullAction`, `_runDashboardAction`,
    //      `_runReadinessAction`) that each carried their own copy of the dead
    //      id — fixing one and pinning one would have left the other live.
    //
    //      Both real seams (`globalRightInspector.mountPanel` and
    //      `globalShowPanel`) are exercised: the first is the happy path, the
    //      second is the fallback when the inspector is absent. The dead
    //      `globalOpenGearConfigurationDirect` is PRESENT on purpose — without
    //      it the test cannot see a regression back to the retired modal.
    {
      const build = () => {
        const opens = [];
        const dead = [];
        const sb = buildSandbox({ overrides: { window: {
          globalRightInspector: { mountPanel: function (id) { opens.push('mountPanel:' + id); return true; } },
          globalShowPanel: function (id) { opens.push('globalShowPanel:' + id); return true; },
          // The retired Pack List Optimizer modal opener is still DEFINED here
          // on purpose: reaching it is a failure, and a test that never
          // defines it cannot see the regression.
          globalOpenGearConfigurationDirect: function () { dead.push('rules-modal'); },
        } } });
        vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
        return { sb, opens, dead };
      };

      // Seam 1 — the "Open Full Logic Rules Configurator" button itself.
      {
        const r1 = build();
        const slot1 = buildMockSlot();
        r1.sb.sandbox.window.mountTripDialerFull(slot1, { surface: 'dashboard' });
        const btn = slot1.querySelector('[data-tp-rules-open]');
        t.assert(!!btn, 'the configurator button is reachable in the mounted slot');
        if (btn && typeof btn.click === 'function') btn.click();
        t.assert(r1.opens.length === 1 && r1.opens[0] === 'mountPanel:gear-optimizer',
          'the configurator button opens the Gear Optimizer panel exactly once (got: ' + (r1.opens.join(', ') || 'nothing') + ')');
        t.assert(r1.dead.length === 0,
          '...and never reaches the retired Pack List Optimizer modal (it called: ' + (r1.dead.join(', ') || 'nothing') + ')');
      }
      // Seam 2 — the readiness checklist's Logic Rules row. (The Direct Actions
      // grid was the third seam and is GONE; two callers remain, and both
      // must still route to the same live panel.)
      {
        const r3 = build();
        const slot3 = buildMockSlot();
        r3.sb.sandbox.window.mountTripDialerFull(slot3, { surface: 'dashboard' });
        const fired = (slot3._handlersByFingerprint['data-tp-readiness-act="rules"'] || {}).click || [];
        for (const fn of fired) fn({ stopPropagation() {}, preventDefault() {} });
        t.assert(r3.opens.every((o) => o === 'mountPanel:gear-optimizer'),
          'the readiness Logic Rules row routes to the same panel when it is rendered ('
            + fired.length + ' listener(s), ' + r3.opens.join(', ') + ')');
        t.assert(r3.opens.length === (fired.length ? 1 : 0),
          '...exactly once per listener (' + fired.length + ' listener(s), ' + r3.opens.length + ' open(s))');
        t.assert(r3.dead.length === 0, '...and never the retired modal');
      }
    }

    // (b) Cached clothing + sleep rules → real rule cards with IF → triggers,
    //     ACTIVE/TRIGGERED status chips (override = triggered), live count.
    const sbB = buildSandbox({ overrides: { window: {
      cachedLogicRules: [
        { activity: 'Hiking', temp: '0–5°C', loadout: 'Comfort', override: null },
        { activity: 'Trail Running', temp: '10–15°C', loadout: 'Ultralight', override: { active: 'override' } },
      ],
      cachedSleepRules: [
        { temp: '-5 to -10°C', loadout: 'Comfort', override: null },
      ],
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, { surface: 'dashboard' });
    t.assert(slotB._innerHTML.includes('tp-full-rule-card'), 'rule cards render from the tuner caches');
    t.assert(slotB._innerHTML.includes('>3 Active<'), 'badge reflects the real cached rule count (2 clothing + 1 sleep)');
    t.assert(slotB._innerHTML.includes('Hiking · 0–5°C') && slotB._innerHTML.includes('IF 0–5°C AND Hiking → Comfort loadout'),
      'clothing rule name + IF → trigger render');
    t.assert(slotB._innerHTML.includes('Sleep · -5 to -10°C') && slotB._innerHTML.includes('IF -5 to -10°C → Comfort sleep system'),
      'sleep rule name + IF → trigger render');
    t.assert(slotB._innerHTML.includes('tp-full-rule-status triggered') && slotB._innerHTML.includes('TRIGGERED'),
      'overridden rule carries the TRIGGERED chip');
    t.assert(slotB._innerHTML.includes('tp-full-rule-status">ACTIVE'), 'plain rule carries the ACTIVE chip');
    t.assert(!slotB._innerHTML.includes('Open the Logic Rules configurator to load'), 'cached rules → no empty state');

    // (c) Long caches are bounded (≤ 6 cards) so the tab never floods.
    const many = [];
    for (let i = 0; i < 12; i++) many.push({ activity: 'Act ' + i, temp: '0°C', loadout: 'Comfort' });
    const sbC = buildSandbox({ overrides: { window: { cachedLogicRules: many, cachedSleepRules: [] } } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, { surface: 'dashboard' });
    const cardCount = (slotC._innerHTML.match(/class="tp-full-rule-card"/g) || []).length;
    t.assert(cardCount === 6, 'rule list is bounded to 6 visible cards (' + cardCount + ' found)');
  });

  await tester.group('dashboard header renders the surface pill + health badge with warn tint (mockup §Header)', (t) => {
    // (a) Fresh state → DASHBOARD surface pill + amber warn health badge.
    const sbA = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerDashboard(slotA, { surface: 'dashboard' });
    const surfaceA = slotA.querySelector('[data-bind="at-insp-trip-dialer-surface"]');
    const badgeA = slotA.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(surfaceA && surfaceA.textContent === 'DASHBOARD', 'dashboard surface pill renders DASHBOARD');
    // The header badge must report the SAME ratio the Readiness & Gaps tab
    // shows — never a fabricated constant (audit 2026-09: it used to print
    // hardcoded `68% IN PROGRESS` / `94% DIALED` / `25% FRESH SETUP` while the
    // tab rendered the real done/applicable ratio).
    const readinessRatio = (html) => {
      const m = String(html).match(/data-dashboard-tab="readiness"[\s\S]*?tp-mono">(\d+)\/(\d+)</);
      return m ? { done: Number(m[1]), applicable: Number(m[2]) } : null;
    };
    const rrA = readinessRatio(slotA._innerHTML);
    t.assert(rrA && rrA.applicable > 0, 'fresh state → readiness tab renders a real done/applicable ratio');
    const pctA = Math.round((rrA.done / rrA.applicable) * 100);
    t.assert(badgeA && badgeA.textContent === pctA + '% Setup',
      'fresh state → health badge reports the real readiness ratio (' + pctA + '% Setup), not a constant');
    t.assert(badgeA && badgeA.classList.contains('tp-badge-warn'), 'fresh state → health badge carries the amber warn tint');

    // (b) Fully configured → every applicable readiness row done → 100% Dialed, no warn tint.
    const lsB = { _store: {
      user_location_name: 'Boulder, CO',
      td_gear_closet: JSON.stringify([{ name: 'Pack' }]),
      td_saved_routes: JSON.stringify([{ name: 'Loop' }]),
      td_favourite_places: JSON.stringify([{ name: 'Camp' }]),
      td_user_profile: JSON.stringify({ emergencyName: 'Alex', emergencyPhone: '555-0100' }),
      crew_explorers_list: JSON.stringify([{ name: 'Sam', type: 'human' }]),
    }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    // The HNP plan is the seventh foundation; seed the bridges that own it so
    // "fully configured" really means every applicable row is done.
    const sbB = buildSandbox({ overrides: { localStorage: lsB, homeName: 'Boulder, CO', window: {
      HydrationScenarioCalculator: {
        tripDraftScenario: function (d) { return d || {}; },
        calculate: function () { return { totalWater: 2 }; },
      },
      MealLibrary: {
        surfaceTripKey: function () { return 'trip-1'; },
        getSelection: function () { return { oats: 1 }; },
      },
    } } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerDashboard(slotB, { surface: 'dashboard' });
    const badgeB = slotB.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    const rrB = readinessRatio(slotB._innerHTML);
    t.assert(rrB && rrB.done === rrB.applicable && rrB.applicable > 0,
      'fully configured → readiness tab reports every applicable item done (' + (rrB ? rrB.done + '/' + rrB.applicable : 'none') + ')');
    t.assert(badgeB && badgeB.textContent === '100% Dialed', 'fully configured → health badge reads 100% Dialed');
    t.assert(badgeB && !badgeB.classList.contains('tp-badge-warn'), 'fully configured → health badge stays green (no warn)');

    // (b2) Draft on the dashboard → the badge switches to the In-progress phrasing.
    const lsD = { _store: {
      td_shell_designer_draft: JSON.stringify({ origin: 'Boulder, CO', destination: 'Estes Park', activity: 'hiking' }),
    }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbD = buildSandbox({ overrides: { localStorage: lsD } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerDashboard(slotD, { surface: 'dashboard' });
    const badgeD = slotD.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badgeD && /^\d+% In progress$/.test(badgeD.textContent),
      'draft present → health badge uses the In-progress phrasing with a real percentage');
    t.assert(badgeD && badgeD.classList.contains('tp-badge-warn'), 'draft present → amber warn tint retained');

    // (c) Active-trip surface → ACTIVE TRIP surface pill.
    const sbC = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, {});
    const surfaceC = slotC.querySelector('[data-bind="at-insp-trip-dialer-surface"]');
    t.assert(surfaceC && surfaceC.textContent === 'ACTIVE TRIP', 'active-trip surface pill renders ACTIVE TRIP');

    // The mockup's two-badge header (surface pill + health badge) is present in
    // the template, not a single collapsed badge.
    t.assert(/data-bind="at-insp-trip-dialer-surface"/.test(mjsSrc) && /data-bind="at-insp-trip-dialer-badge"/.test(mjsSrc),
      'template carries both the surface pill and the health badge bindings');
  });

  await tester.group('mount renders inspector chrome + prep radar pillars + badge pct', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('at-insp-trip-dialer'),
      'inspector panel chrome mounted');
    t.assert(slot._innerHTML.includes('data-panel-name="trip-dialer"'),
      'inspector panel exposes the AT inline-panel contract name');
    t.assert(slot._innerHTML.includes('Go / No-Go Radar'),
      'prep phase shows the pre-trail radar section head');
    t.assert(/Mission Navigator &amp; Readiness|Mission Navigator/.test(mjsSrc),
      'active-trip title contract remains represented in the source');
    // Prep with no data and NO emergency contact: the Crew & SOS pillar is
    // data-driven (never a fabricated green check) → 0/5 applicable done.
    var badge = slot.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badge && badge.textContent === '0% Ready',
      'badge shows 0% Ready (0/5 applicable pillars done without an emergency contact)');

    // With an emergency contact configured, the Crew & SOS pillar is green.
    const lsMockContact = {
      _store: { td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbC = buildSandbox({ overrides: { localStorage: lsMockContact } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, {});
    const badgeC = slotC.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    // The badge reads the SHARED readiness descriptor (5 pillars, SOS covered
    // by the contact), not the radar box's own row tally — the split rows are a
    // presentation change, not a second readiness score.
    t.assert(badgeC && badgeC.textContent === '20% Ready',
      'badge shows 20% Ready (SOS covered, route/weather/gear/pitch pending)');
    t.assert(slotC._innerHTML.includes('Emergency contact ready — SOS channel armed.'),
      'the SOS row reflects the configured emergency contact');
  });

  await tester.group('prep with a past start datetime: badge + banner + 1-tap actions (user request)', (t) => {
    const pastIso = new Date(Date.now() - 2 * 86400000).toISOString();
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Yosemite', destination: 'Half Dome', startDate: pastIso }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    const badge = slot.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badge && badge.textContent === '⏰ Start passed',
      'past start → badge reads ⏰ Start passed (not % Ready)');
    t.assert(badge && badge.classList.contains('tp-badge-warn'),
      'past start → badge carries the amber warn tint');
    t.assert(slot._innerHTML.includes('Departure Time Passed'),
      'past start → warning banner renders above the radar');
    t.assert(slot._innerHTML.includes('tp-full-act-edit-date') && slot._innerHTML.includes('tp-full-act-set-now'),
      'banner carries Edit Date + Set to Now 1-tap actions');
    t.assert(slot.querySelector('#tp-full-act-set-now') && slot.querySelector('#tp-full-act-edit-date'),
      'both banner buttons render');
  });

  await tester.group('undone pillars are actionable buttons that drill into the resolving surface', (t) => {
    const lsMock = {
      _store: {
        td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
        td_gear_checklist: JSON.stringify({ tent: false, stove: true }),
        crew_explorers_list: JSON.stringify([{ id: 'c1', name: 'Sam' }]),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const opened = [];
    const sb = buildSandbox({
      overrides: {
        localStorage: lsMock,
        window: { globalOpenWidgetFullPanel: function (name) { opened.push(name); } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});

    // Crew is done (static row, no button); gear is undone (button with Fix aria).
    t.assert(!/data-tp-full-act="crew"/.test(slot._innerHTML),
      'done pillar (crew) renders static — no drill-down button');
    t.assert(!/data-tp-full-act="sos"/.test(slot._innerHTML),
      'done pillar (SOS contact) renders static too');
    t.assert(/data-tp-full-act="gear"/.test(slot._innerHTML),
      'undone pillar (gear) renders as a real drill-down button');
    t.assert(/aria-label="Fix: /.test(slot._innerHTML),
      'drill-down buttons carry the Fix: {title} accessible label');

    const acts = slot._actNodes.map(function (n) { return n.getAttribute('data-tp-full-act'); });
    t.assert(acts.includes('route') && acts.includes('weather') && acts.includes('gear') &&
      acts.includes('pitch'),
      'all undone data pillars are actionable (route/weather/gear/pitch)');
    fireClicks(slot);
    t.assert(opened.includes('GearPack'),
      'clicking the gear pillar opens the GearPack full panel');
  });

  await tester.group('crew pillar desc reflects the real crew composition (humans + pets)', (t) => {
    const mkLs = (extra) => {
      const store = Object.assign({ td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }) }, extra || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
    };

    // (a) 2 humans + 1 pet → the pillar names both.
    const sbA = buildSandbox({ overrides: { localStorage: mkLs({
      crew_explorers_list: JSON.stringify([{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }]),
      crew_partners_list: JSON.stringify([{ name: 'Koda', type: 'partner', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, {});
    t.assert(slotA._innerHTML.indexOf('Crew of 2 · 1 pet') !== -1,
      'crew of 2 + 1 pet: the crew row names both');

    // (b) 2 humans, no pets → crew-of-N desc.
    const sbB = buildSandbox({ overrides: { localStorage: mkLs({
      crew_explorers_list: JSON.stringify([{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, {});
    t.assert(slotB._innerHTML.indexOf('Crew of 2 synced') !== -1,
      'crew of 2: the crew row carries the crew count');

    // (c) 1 pet only → pet-on-the-trip desc.
    const sbC = buildSandbox({ overrides: { localStorage: mkLs({
      crew_partners_list: JSON.stringify([{ name: 'Koda', type: 'partner', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, {});
    t.assert(slotC._innerHTML.indexOf('1 pet on the trip') !== -1,
      '1 pet: the crew row names the trail partner on the trip');

    // (d) No crew lists → neutral desc (no fabricated composition).
    const sbD = buildSandbox({ overrides: { localStorage: mkLs({}) } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerFull(slotD, {});
    t.assert(slotD._innerHTML.indexOf('Add crew members in Profile.') !== -1 &&
      slotD._innerHTML.indexOf('Crew of ') === -1 &&
      slotD._innerHTML.indexOf('pet on the trip') === -1,
      'no crew lists: the crew row is an honest gap, no fabricated composition');
  });

  await tester.group('crew and SOS are two plugin-owned rows (user report 2026-11)', (t) => {
    const mkLs = (extra) => ({
      _store: Object.assign({}, extra || {}),
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    });
    const mount = (store) => {
      const sb = buildSandbox({ overrides: { i18nDict: {}, localStorage: mkLs(store) } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerFull(slot, {});
      return slot;
    };

    // Both owners ON: a crew roster and an emergency contact are separate rows.
    const on = mount({ crew_explorers_list: JSON.stringify([{ id: 'c1', name: 'Sam' }]) });
    t.assert(on._innerHTML.includes('Adventure Crew Ready') && on._innerHTML.includes('Emergency SOS Protocol'),
      'crew and SOS render as two rows, not one merged "Crew & Emergency SOS" row');
    t.assert(!on._innerHTML.includes('Crew &amp; Emergency SOS Protocol'),
      'the merged row is gone');
    t.assert(/data-tp-full-act="sos"/.test(on._innerHTML),
      'the missing emergency contact is the SOS row\'s own gap (Fix → sos)');
    t.assert(!/data-tp-full-act="crew"/.test(on._innerHTML),
      'a synced crew leaves the crew row done and static');

    // adventureTeam OFF: the crew row is n/a, the SOS row keeps working.
    const crewOff = mount({
      plugin_adventureTeam: 'false',
      td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
    });
    t.assert((crewOff._innerHTML.match(/tp-full-item na/g) || []).length === 1 &&
      crewOff._innerHTML.includes('Adventure Crew Ready'),
      'adventureTeam off: exactly one n/a row, and it is the crew row');
    t.assert(!/data-tp-full-act="sos"/.test(crewOff._innerHTML),
      '…while the SOS row stays live (its own plugin is on)');

    // travelHelper OFF: the SOS row is n/a and demands nothing.
    const sosOff = mount({ plugin_travelHelper: 'false' });
    t.assert((sosOff._innerHTML.match(/tp-full-item na/g) || []).length === 1 &&
      sosOff._innerHTML.includes('Emergency SOS Protocol'),
      'travelHelper off: exactly one n/a row, and it is the SOS row');
    t.assert(sosOff._innerHTML.includes('Plugin disabled — n/a.'),
      '…with the shared plugin-disabled copy');
    t.assert(!/data-tp-full-act="sos"/.test(sosOff._innerHTML),
      'a disabled SOS row is never a drill-down demanding a contact');
    t.assert(!sosOff._innerHTML.includes('No emergency contact set'),
      '…and never nags for one');
  });

  await tester.group('plugin-disabled pillars render n/a rows (no button, no credit)', (t) => {
    const lsMock = {
      getItem: function (key) { return key === 'plugin_gearManager' ? 'false' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Plugin disabled — n/a.'),
      'disabled pillar shows the n/a plugin desc');
    t.assert(!/data-tp-full-act="gear"/.test(slot._innerHTML),
      'disabled gear pillar is NOT a drill-down button');
    t.assert(slot._innerHTML.includes('tp-full-item na'),
      'n/a pillar renders with the muted na row style');
  });

  await tester.group('start-date-passed route pillar carries the update-it-now desc', (t) => {
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'A', destination: 'B', startDate: '2020-01-01T08:00' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Start date passed — update it to continue.'),
      'passed start date surfaces the update-it-now route desc');
    t.assert(/data-tp-full-act="route"/.test(slot._innerHTML),
      'passed-start route pillar remains actionable (deep-link to designer)');
  });

  await tester.group('unacknowledged serious hazards keep the weather pillar undone (never 100%)', (t) => {
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'A', destination: 'B', startDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: true }),
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const weatherSvc = { getWeatherData: function () { return { days: [{ wind: 12 }] }; } };

    // (a) All pillars green but RED hazards are unacknowledged → weather pillar
    //     is NOT green (4/5 = 80%, amber badge, weather row is actionable).
    const sbA = buildSandbox({
      overrides: {
        localStorage: lsMock,
        window: { __tdWeatherService: weatherSvc, atHazardsNeedAcknowledgement: function () { return true; } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, {});
    const badgeA = slotA.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badgeA && badgeA.textContent === '80% Ready',
      'all green but hazards unacknowledged: badge caps at 80% (got ' + (badgeA && badgeA.textContent) + ')');
    t.assert(badgeA && badgeA.classList.contains('tp-badge-warn'),
      'hazards unacknowledged: badge carries the amber warn tint');
    t.assert(slotA._innerHTML.indexOf('Serious hazards need review — confirm in the forecast.') !== -1,
      'hazards unacknowledged: weather row explains the pending review');
    t.assert(/data-tp-full-act="weather"/.test(slotA._innerHTML),
      'hazards unacknowledged: weather row is actionable (drills into Forecast)');

    // (b) Hazards acknowledged → 5/5 = 100% green again.
    const sbB = buildSandbox({
      overrides: {
        localStorage: lsMock,
        window: { __tdWeatherService: weatherSvc, atHazardsNeedAcknowledgement: function () { return false; } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, {});
    const badgeB = slotB.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badgeB && badgeB.textContent === '100% Ready',
      'hazards acknowledged: badge returns to 100% (got ' + (badgeB && badgeB.textContent) + ')');
    t.assert(!/data-tp-full-act="weather"/.test(slotB._innerHTML),
      'hazards acknowledged: weather row is a static ✓ (no drill-down button)');
  });

  await tester.group('phase detection via mission flags (wrap → dead-weight review)', (t) => {
    const lsMock = {
      getItem: function (key) { return key === 'mission_completed_at' ? '2026-08-22T10:00:00Z' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Dead-Weight'),
      'completed mission renders the dead-weight gear review section');
    var badge = slot.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badge && badge.textContent === '✅ Complete',
      'wrap phase badge shows Complete');
  });

  await tester.group('active phase: trailhead informational, real stops actionable navigate rows', (t) => {
    const lsMock = {
      _store: {
        mission_deployed_at: '2026-08-22T10:00:00Z',
        td_shell_designer_draft: JSON.stringify({ origin: 'Trailhead', destinations: ['Mid Camp'], destination: 'Summit' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Live Trail Milestones'),
      'deployed mission renders the live milestones section');
    t.assert(slot._innerHTML.includes('Trailhead Departure'),
      'Trailhead Departure milestone still present');
    t.assert(!/aria-label="[^"]*Trailhead Departure[^"]*done"/.test(slot._innerHTML) &&
      !/class="tp-full-check"[^>]*aria-label="[^"]*Trailhead Departure/.test(slot._innerHTML),
      'Trailhead Departure is informational (NO tp-full-check button)');
    t.assert(slot._innerHTML.includes('Mid Camp') && slot._innerHTML.includes('Summit'),
      'remaining stops come from the REAL draft chain (destinations[] + destination)');
    const acts = slot._actNodes.map(function (n) { return n.getAttribute('data-tp-full-act'); });
    t.assert(acts.filter(function (a) { return a === 'map'; }).length === 2,
      'Mid Camp + Summit are actionable navigate rows (map drill-down)');
    // Live trips show ONLY active-trip content (user request: the right
    // panel must not keep showing dashboard logic while on the trail).
    t.assert(!slot._innerHTML.includes('Foundation &amp; Dashboard Telemetry')
      && !slot._innerHTML.includes('data-tp-tele-act="closet"'),
      'live trip hides the Foundation & Dashboard Telemetry box (active-trip only content)');
    t.assert(!slot._innerHTML.includes('Proactive Advisor Controls'),
      'live trip hides the advisor controls box (pre-deploy surface only)');

    // ── The box header counts the LIST IT RENDERS (user report) ──────────
    // The reported bug: the box said "2 / 4" over a two-row list. The header
    // was overwritten with the PREP readiness ratio (route/weather/gear/pitch/
    // sos) while the list showed the trailhead and the draft's stops, so the
    // number described a set the reader was not looking at. The tally is now
    // the one the render loop makes over its own rows.
    const radarHtml = (html) => {
      const box = html.indexOf('data-box="radar"');
      if (box === -1) return '';
      const next = html.indexOf('<div class="tp-full-box"', box + 1);
      return html.slice(box, next === -1 ? undefined : next);
    };
    const headCount = (html) => {
      const m = /<span class="tp-mono">([^<]*)<\/span>/.exec(radarHtml(html));
      return m ? m[1] : '(no head)';
    };
    // Rows the box rendered, and how many of them are reached. n/a rows are
    // excluded from BOTH halves — the counter never counts a pillar that does
    // not apply, which is the rule the pre-trail radar already followed.
    const rowTally = (html) => {
      const box = radarHtml(html);
      const na = (box.match(/tp-full-item na/g) || []).length;
      const total = (box.match(/tp-full-row-main/g) || []).length - na;
      const done = (box.match(/tp-full-item done/g) || []).length;
      return { done: done, total: total };
    };
    const tally = rowTally(slot._innerHTML);
    t.assert(tally.total === 3 && tally.done === 1,
      'the live list renders 3 milestones with the trailhead reached (got ' + tally.done + ' / ' + tally.total + ')');
    t.assert(headCount(slot._innerHTML) === tally.done + ' / ' + tally.total,
      'the header describes the list under it (got: ' + headCount(slot._innerHTML) + ')');
    t.assert(headCount(slot._innerHTML) === '1 / 3',
      'one of the chain\'s three stops is behind us (got: ' + headCount(slot._innerHTML) + ')');
    t.assert(mjsSrc.indexOf('doneCount = shared.items.filter') === -1
      && mjsSrc.indexOf('applicable = shared.items.filter') === -1,
      'the header is no longer overwritten with the pre-trail readiness ratio');
    // Every stop says WHICH stop it is, instead of all of them repeating one
    // sentence (the placeholder read: the same desc on every row) — and the
    // LAST stop is named as the destination rather than as one more waypoint.
    t.assert(slot._innerHTML.includes('Waypoint 2 of 3')
      && slot._innerHTML.includes('Destination · 3 of 3'),
      'each stop row names its position in the chain (got: '
        + (slot._innerHTML.match(/(Waypoint|Destination) ·? ?\d of \d/g) || []).join(' | ') + ')');

    // The reported defect: a deployed mission whose draft could not be read
    // rendered INVENTED "Trailhead" and "Camp" rows — including a campsite for
    // a trip that camps nowhere. With no chain, the list says so and points at
    // the surface that can create one.
    const lsBare = {
      _store: { mission_deployed_at: '2026-08-22T10:00:00Z' },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbBare = buildSandbox({ overrides: { localStorage: lsBare } });
    vm.runInContext(stripEsm(mjsSrc), sbBare.sandbox);
    const slotBare = buildMockSlot();
    sbBare.sandbox.window.mountTripDialerFull(slotBare, {});
    t.assert(slotBare._innerHTML.includes('No route chain recorded'),
      'no readable draft → the list states there is no chain');
    t.assert(!slotBare._innerHTML.includes('Camp'),
      'no invented Camp stop for a trip that camps nowhere');
    t.assert(slotBare._innerHTML.includes('data-tp-full-act="route"'),
      'and the row drills into the Trip Designer');
    t.assert(!slot._innerHTML.includes('Progress tracked on the trail navigator.'),
      'the one-sentence-for-every-stop description is gone');
  });

  await tester.group('a STARTED trip is on trail even when its scheduled hour is ahead', (t) => {
    // STARTED BY THE USER IS THE TRIGGER (user request 2026-11: "this is again
    // not able to detect that we are 'on trail' mode … it should do it when the
    // user Starts the trip"). `mission_deployed_at` is written by that press, so
    // an early start is live: the panel must not fall back to its pre-trip face
    // because the clock has a few minutes still to run.
    //
    // DEPLOYED IS NOT STARTED still covers a lock with NO start stamp — the
    // clock's, never the reader's — which is the state the earlier report was
    // actually about.
    const mountTrip = (draft, stamp) => {
      const store = { td_shell_designer_draft: JSON.stringify(draft) };
      if (stamp) store.mission_deployed_at = stamp;
      const lsMock = {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { localStorage: lsMock } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      // No stamp → the lock comes from the clock alone (legacy flag), which is
      // the only shape the departure-ahead demotion still applies to.
      if (!stamp) sb.sandbox.window.isMissionLocked = true;
      const slot = buildMockSlot();
      sb.sandbox.window.mountTripDialerFull(slot, {});
      return slot;
    };

    const early = mountTrip({
      origin: 'Ciudad Real, ES', destination: 'Ciudad Real, ES',
      startDate: new Date(Date.now() + 30 * 60000).toISOString(),
    }, '2026-08-22T10:00:00Z');
    const earlyBadge = early.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(earlyBadge && earlyBadge.textContent === '\uD83D\uDFE2 On Trail',
      'started early: the badge reads On Trail (got "'
        + (earlyBadge && earlyBadge.textContent) + '")');
    t.assert(early._innerHTML.indexOf('Live Trail Milestones') !== -1,
      'started early: the live milestones section renders');

    // The control: the SAME draft and clock, with no start press at all.
    const clockOnly = mountTrip({
      origin: 'Ciudad Real, ES', destination: 'Ciudad Real, ES',
      startDate: new Date(Date.now() + 30 * 60000).toISOString(),
    }, null);
    const clockBadge = clockOnly.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(clockBadge && /^\d+% Ready$/.test(clockBadge.textContent || ''),
      'no start press: the badge is a readiness %, not On Trail (got "'
        + (clockBadge && clockBadge.textContent) + '")');
    t.assert(clockOnly._innerHTML.indexOf('On Trail') === -1,
      'no start press: no On Trail badge anywhere in the panel');
    t.assert(clockOnly._innerHTML.indexOf('Live Trail Milestones') === -1,
      'no start press: no Live Trail Milestones section');
    t.assert(clockOnly._innerHTML.indexOf('Pre-Trail Go / No-Go Radar') !== -1,
      'no start press: the pre-trail radar is what renders');
  });

  await tester.group('the radar head counts its own rows in every phase (one tally rule)', (t) => {
    // The rule above is a rule, not an active-phase patch: whether the box is
    // the pre-trail radar (5 pillars), the live milestones or the wrap review,
    // its "N / M" must be the tally of the rows in it. A header describing a
    // different set than the list is the defect, and it was only visible here
    // because the two sets disagreed (prepare pillars vs. trail stops).
    const radarHtml = (html) => {
      const box = html.indexOf('data-box="radar"');
      if (box === -1) return '';
      const next = html.indexOf('<div class="tp-full-box"', box + 1);
      return html.slice(box, next === -1 ? undefined : next);
    };
    const headCount = (html) => {
      const m = /<span class="tp-mono">([^<]*)<\/span>/.exec(radarHtml(html));
      return m ? m[1] : '(no head)';
    };
    const rowTally = (html) => {
      const box = radarHtml(html);
      const na = (box.match(/tp-full-item na/g) || []).length;
      const total = (box.match(/tp-full-row-main/g) || []).length - na;
      const done = (box.match(/tp-full-item done/g) || []).length;
      return { done: done, total: total };
    };
    const mountWith = (store, props) => {
      const lsMock = {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { localStorage: lsMock } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const s = buildMockSlot();
      sb.sandbox.window.mountTripDialerFull(s, props || {});
      return s;
    };
    const draft = JSON.stringify({ origin: 'Trailhead', destinations: ['Mid Camp'], destination: 'Summit' });
    const cases = [
      { name: 'prep', slot: mountWith({ td_shell_designer_draft: draft }) },
      { name: 'active', slot: mountWith({ mission_deployed_at: '2026-08-22T10:00:00Z', td_shell_designer_draft: draft }) },
      { name: 'wrap', slot: mountWith({ mission_completed_at: '2026-08-24T18:00:00Z', td_shell_designer_draft: draft }) },
    ];
    cases.forEach((c) => {
      const tally = rowTally(c.slot._innerHTML);
      t.assert(tally.total > 0, c.name + ': the box renders rows for the tally to count (got ' + tally.total + ')');
      t.assert(headCount(c.slot._innerHTML) === tally.done + ' / ' + tally.total,
        c.name + ': the header counts its own rows (got: ' + headCount(c.slot._innerHTML)
          + ' vs ' + tally.done + ' / ' + tally.total + ')');
    });
  });

  await tester.group('the stop list names places through the shared resolver (one owner)', (t) => {
    // The reported bug, second surface: the inspector read `draft.origin` /
    // `draft.destination` — the picker's LABEL — so a trip whose ends were
    // chosen by coordinates showed "38.9840,-3.9298" as a stop name while the
    // compact card (already fixed) showed "Toledo". The rule now lives in
    // RouteUiHelpers.tripPlaceLabel, and this harness loads that module first
    // exactly as index-shell.html does, so this tests the path the app takes.
    //
    // `_readTripStops` is called directly rather than through a render: the
    // active-phase surface shows the intermediate stops and the destination
    // (the trailhead is a fixed "Trailhead Departure" milestone), so the ORIGIN
    // end is invisible in the markup and a render-level pin would pass with the
    // origin reading the raw label again. The function is module-scope, so the
    // vm sandbox can reach it.
    const labelsFor = (draft) => {
      const lsMock = {
        _store: {
          mission_deployed_at: '2026-08-22T10:00:00Z',
          td_shell_designer_draft: JSON.stringify(draft),
        },
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
      const sb = buildSandbox({ overrides: { localStorage: lsMock } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox._readTripStops(draft).map(function (s) { return s.label; });
    };
    const named = labelsFor({
      origin: '38.9840,-3.9298', originName: 'Toledo', originLat: 38.984, originLon: -3.9298,
      destinations: ['Mid Camp'],
      destination: '-2.2000,1.0000', destinationName: 'Sabadell', destinationLat: -2.2, destinationLon: 1.0,
    });
    t.assert(named[0] === 'Toledo', 'the start stop is the place NAME (got: ' + named[0] + ')');
    t.assert(named.indexOf('Sabadell') !== -1, 'the final stop is the place NAME (got: ' + named.join(' | ') + ')');
    t.assert(named.indexOf('38.9840,-3.9298') === -1 && named.indexOf('-2.2000,1.0000') === -1,
      'neither coordinate label is shown where the draft carries a name');
    t.assert(named.indexOf('Mid Camp') !== -1, 'an intermediate stop is untouched by the naming rule');
    // No name anywhere → the coordinates, which is all such a draft carries.
    const coordsOnly = labelsFor({
      origin: '38.98 , -3.93', originLat: 38.984, originLon: -3.9298,
      destination: '-2.2,1.0', destinationLat: -2.2, destinationLon: 1.0,
    });
    t.assert(coordsOnly[0] === '38.9840,-3.9298' && coordsOnly.indexOf('-2.2000,1.0000') !== -1,
      'a nameless trip still shows its ends as coordinates (got: ' + coordsOnly.join(' | ') + ')');
    // And the same trip, rendered: the destination row carries the name.
    const lsMock = {
      _store: {
        mission_deployed_at: '2026-08-22T10:00:00Z',
        td_shell_designer_draft: JSON.stringify({
          origin: '38.9840,-3.9298', originName: 'Toledo',
          destination: '-2.2000,1.0000', destinationName: 'Sabadell', destinationLat: -2.2, destinationLon: 1.0,
        }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb2 = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot = buildMockSlot();
    sb2.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Sabadell') && !slot._innerHTML.includes('1.0000'),
      'the rendered milestone row carries the name, not the coordinate label');
  });

  await tester.group('live-trip Map rows open the trip ROUTE read-only, never a blank editor', (t) => {
    const deployedLs = {
      _store: {
        mission_deployed_at: '2026-08-22T10:00:00Z',
        td_shell_designer_draft: JSON.stringify({ origin: 'Trailhead', destinations: ['Mid Camp'], destination: 'Summit' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };

    // (a) Deployed shell → the Active Trip's own route viewer (the seam the
    //     deployed rail's Map tab runs). On trail the map is READ, not edited.
    const atMap = [];
    const generic = [];
    const sbAt = buildSandbox({
      overrides: {
        localStorage: deployedLs,
        window: {
          globalShellMode: { currentMode: 'deployed', set: function () {} },
          globalOpenActiveTripMap: function () { atMap.push('at-map'); },
          globalOpenWidgetFullPanel: function (name) { generic.push(name); },
        },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbAt.sandbox);
    const slotAt = buildMockSlot();
    sbAt.sandbox.window.mountTripDialerFull(slotAt, {});
    const mapRows = slotAt._actNodes.filter(function (n) { return n.getAttribute('data-tp-full-act') === 'map'; });
    t.assert(mapRows.length > 0, 'the live trip exposes its stop navigate rows');
    fireClicks(slotAt);
    t.assert(atMap.length === mapRows.length,
      'every live-trip Map row opens the Active Trip route viewer (read-only)');
    t.assert(generic.indexOf('Map') === -1,
      '...and none opens the generic (empty, editable) map canvas on trail');

    // (b) Dashboard shell (no deployed mode) → the generic map panel is still
    //     the destination, so the planning surface keeps its canvas.
    const dashGeneric = [];
    const sbDash = buildSandbox({
      overrides: {
        localStorage: deployedLs,
        window: {
          globalShellMode: { currentMode: 'dashboard', set: function () {} },
          globalOpenActiveTripMap: function () { throw new Error('must not run on the dashboard'); },
          globalOpenWidgetFullPanel: function (name) { dashGeneric.push(name); },
        },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbDash.sandbox);
    const slotDash = buildMockSlot();
    sbDash.sandbox.window.mountTripDialerFull(slotDash, {});
    fireClicks(slotDash);
    t.assert(dashGeneric.indexOf('Map') !== -1,
      'outside a deployed shell the Map action keeps the generic panel');

    // (c) ONE owner — the deployed gate lives in _openTripMap, so no call site
    //     can quietly re-open the editable canvas mid-trip.
    t.assert((mjsSrc.match(/window\.globalOpenActiveTripMap\(\)/g) || []).length === 1,
      'exactly one window.globalOpenActiveTripMap() call site');
    t.assert(/function _openTripMap\(\)[\s\S]{0,700}?globalOpenActiveTripMap\(\)/.test(mjsSrc),
      '...inside the documented read-only opener');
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
    sb.sandbox.window.mountTripDialerFull(slot, {});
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

  await tester.group('dashboard telemetry cards render and wire actions', (t) => {
    const lsMock = {
      _store: {
        td_gear_closet: JSON.stringify([{ id: 'g1' }, { id: 'g2' }]),
        td_saved_routes: JSON.stringify([{ id: 'r1' }]),
        td_favourite_places: JSON.stringify(['Pin 1', 'Pin 2', 'Pin 3']),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('tp-full-tabs'), 'subheader tabs rendered');
    t.assert(slot._innerHTML.includes('2 Items'), 'gear closet counter reflects stored items (2 Items)');
    // Singular copy, same wording the compact radar strip uses — the value and
    // its pluralisation come from the shared fact descriptor, not from here.
    t.assert(slot._innerHTML.includes('1 Route'), 'saved routes counter reflects stored routes (1 Route)');
    t.assert(!slot._innerHTML.includes('1 Routes'), 'routes counter is not pluralised for a single route');
    t.assert(slot._innerHTML.includes('3 Spots'), 'favourites counter reflects stored spots (3 Spots — same wording as the dashboard surface)');
  });

  await tester.group('dashboard telemetry reads canonical storage keys (audit: full widget must agree with compact widget/panels)', (t) => {
    // The full widget previously read non-canonical keys (td_gear_closet_items
    // / saved_routes_list / favourite_locations), so its counts diverged from
    // the compact dialer and every panel. It must read the canonical keys:
    // td_gear_closet / td_saved_routes / td_favourite_places.
    // The readers themselves now live in the ONE fact owner, so agreement is
    // structural rather than two implementations that happen to match: this
    // widget must not read those keys at all any more.
    t.assert(!mjsSrc.includes("getItem('td_gear_closet')") && !mjsSrc.includes("getItem('td_saved_routes')")
      && !mjsSrc.includes("getItem('td_favourite_places')"),
      'no private count readers in the widget (the shared facts own them)');
    t.assert(/function _readGearClosetCount\(\) \{\n  return readRadarGearCount\(\);/.test(mjsSrc),
      'gear count comes from the shared radar fact reader');
    t.assert(/function _readSavedRoutesCount\(\) \{\n  return readRadarRouteSummary\(\)\.count;/.test(mjsSrc),
      'routes count comes from the shared radar fact reader');
    t.assert(/function _readFavouritesCount\(\) \{\n  return readRadarFavouriteCount\(\);/.test(mjsSrc),
      'favourites count comes from the shared radar fact reader');
    t.assert(/getItem\('td_gear_closet'\)/.test(factsSrc),
      'gear reader prefers the canonical td_gear_closet key');
    t.assert(/getItem\('td_saved_routes'\)/.test(factsSrc),
      'routes reader prefers the canonical td_saved_routes key');
    t.assert(/getItem\('td_favourite_places'\)/.test(factsSrc),
      'favourites reader prefers the canonical td_favourite_places key');
    // Legacy keys survive only as fallbacks, never as the primary source.
    const gearIdx = factsSrc.indexOf("getItem('td_gear_closet')");
    const gearLegacyIdx = factsSrc.indexOf("getItem('td_gear_closet_items')");
    t.assert(gearIdx !== -1 && (gearLegacyIdx === -1 || gearLegacyIdx > gearIdx),
      'legacy gear keys are fallbacks AFTER the canonical key');
    // The dashboard mount (surface 'dashboard') reads the same canonical keys.
    const lsD = {
      _store: {
        td_gear_closet: JSON.stringify([{ id: 'g1' }]),
        td_saved_routes: JSON.stringify([{ id: 'r1' }]),
        td_favourite_places: JSON.stringify(['Pin 1']),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbD = buildSandbox({ overrides: { localStorage: lsD } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerDashboard(slotD, { surface: 'dashboard' });
    t.assert(slotD._innerHTML.includes('1 Item'), 'dashboard telemetry gear count reads td_gear_closet (1 Item)');
    t.assert(slotD._innerHTML.includes('1 Route'), 'dashboard telemetry routes count reads td_saved_routes (1 Route)');
    t.assert(slotD._innerHTML.includes('1 Spot'), 'dashboard telemetry favourites count reads td_favourite_places (1 Spot)');
  });

  await tester.group('the radar strip and this grid read ONE fact descriptor', (t) => {
    // Identity (icon + label) and the plugin gate live in
    // trip-dialer-facts.mjs. A reinstated private copy fails here, which is the
    // regression that produced the drift in the first place: Favourites wore
    // 📍 in one surface and 🌟 in the other, and only one surface gated on the
    // owning plugin.
    t.assert(/readDashboardRadarFacts\(/.test(mjsSrc),
      'the telemetry grid reads the shared fact descriptor');
    t.assert(!/teleGearItems|teleRoutesCount|teleFavsCount|dashboard\.widget\.tripDialerFull\.teleHome'/.test(mjsSrc),
      'no private fact label/value copy is left in the telemetry grid');

    // Same storage, one plugin off → the fact is gone from the grid (and, by
    // the same descriptor, from the compact strip).
    const ls = {
      _store: {
        td_gear_closet: JSON.stringify([{ id: 'g1' }]),
        td_saved_routes: JSON.stringify([{ id: 'r1' }]),
        td_favourite_places: JSON.stringify(['Pin 1']),
        plugin_locations: 'false',
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: ls } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerDashboard(slot, { surface: 'dashboard' });
    t.assert(slot._innerHTML.includes('Gear Closet') && slot._innerHTML.includes('Saved Routes'),
      'enabled plugin facts still render');
    t.assert(!slot._innerHTML.includes('Favourites'),
      'locations off → no Favourites card (the descriptor skips it, it is not disabled)');
  });

  await tester.group('unmountTripDialerFull clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTripDialerFull(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

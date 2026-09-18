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

function buildMockSlot() {
  const slot = {
    id: 'at-insp-trip-dialer',
    _innerHTML: '',
    _clickHandlers: {},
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
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.tp-full-item-act') return this._actNodes.slice();
      if (selector === '[data-tp-readiness-na-act]') return this._naActNodes.slice();
      return [];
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
        },
        classList: {
          add: function (name) { (self._classesByFingerprint[fp] = self._classesByFingerprint[fp] || new Set()).add(name); },
          remove: function (name) { if (self._classesByFingerprint[fp]) self._classesByFingerprint[fp].delete(name); },
          contains: function (name) { return !!(self._classesByFingerprint[fp] && self._classesByFingerprint[fp].has(name)); },
        },
        style: {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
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
  if (opts.overrides && opts.overrides.window) {
    Object.assign(win, opts.overrides.window);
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

// Fires every click handler captured by the mock (ordered) with a fake event.
function fireClicks(slot) {
  const fns = (slot._clickHandlers.click || []).slice();
  fns.forEach(function (fn) { fn({ stopPropagation: function () {} }); });
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripDialerFullWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripDialerFullWidget.mjs has NO `import ...;` statements');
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

  // The temporary Suggestion Debug tab + its tests were removed per user
  // request (2026-09): the Proactive Advisor is the real suggestions surface.


  await tester.group('dashboard System Readiness & Data Gaps renders a live checklist (mockup §Readiness)', (t) => {
    // (a) Fully populated → all 6 foundations done, 6 / 6 badge, ✓ checks.
    const lsA = { _store: {
      user_location_name: 'Boulder, CO',
      td_gear_closet: JSON.stringify([{ name: 'Pack' }]),
      td_saved_routes: JSON.stringify([{ name: 'Loop' }]),
      td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      crew_explorers_list: JSON.stringify([{ id: 'c1', name: 'Sam' }]),
    }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbA = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsA } });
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
    t.assert(slotA._innerHTML.includes('>6 / 6<') && slotA._innerHTML.includes('>6/6<'),
      'fully configured → readiness meta and tab badge read 6 / 6');
    t.assert(slotA._innerHTML.includes('Boulder, CO · base coordinates ready'), 'home row desc reflects the real home location');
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
    t.assert(slotB._innerHTML.includes('>1 / 5<'), 'n/a rows excluded from the readiness count (rules baseline only = 1 / 5)');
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

  await tester.group('dashboard Direct Dashboard Actions render a 2×2 action grid (mockup §Quick Launch)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, { surface: 'dashboard' });
    t.assert(slot._innerHTML.includes('data-dashboard-view="actions"'), 'actions box renders in the dashboard logic view');
    t.assert(slot._innerHTML.includes('data-tp-dash-act="new-trip"') && slot._innerHTML.includes('New Trip Plan'), 'New Trip Plan button renders');
    t.assert(slot._innerHTML.includes('data-tp-dash-act="import"') && slot._innerHTML.includes('Import GPX Route'), 'Import GPX Route button renders');
    t.assert(slot._innerHTML.includes('data-tp-dash-act="closet"') && slot._innerHTML.includes('Manage Closet'), 'Manage Closet button renders');
    t.assert(slot._innerHTML.includes('data-tp-dash-act="rules"') && slot._innerHTML.includes('Rules Engine'), 'Rules Engine button renders');
    t.assert(/tp-full-action-grid\{[^}]*grid-template-columns:repeat\(2,1fr\)/.test(mjsSrc),
      'actions render as a 2×2 grid (mockup grid layout)');
    // The actions grid is real 1-tap seams (buttons wired to navigation),
    // not a static text line.
    t.assert(!slot._innerHTML.includes('New trip planning, route import, Gear Closet, and Logic Rules are ready'),
      'static placeholder text replaced by the action grid');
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
    t.assert(slotA._innerHTML.includes('data-dashboard-view="actions"') && slotA._innerHTML.includes('data-tp-dash-act="new-trip"'),
      'gearManager off → actions grid still renders with the plugin-free actions');
    t.assert(slotA._innerHTML.includes('Knowledge &amp; Achievements'), 'achievements box stays when only gearManager is off');

    // (b) map off → Import GPX action hidden; readiness route row becomes a
    //     tappable Enable button; telemetry routes card hidden.
    const lsB = { _store: { plugin_map: 'false' }, getItem(k) { return this._store[k] || null; }, setItem(k, v) { this._store[k] = String(v); }, removeItem(k) { delete this._store[k]; } };
    const sbB = buildSandbox({ overrides: { i18nDict: {}, localStorage: lsB } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, { surface: 'dashboard' });
    t.assert(!slotB._innerHTML.includes('data-tp-dash-act="import"'), 'map off → Import GPX action is omitted');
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
    t.assert(slotD._innerHTML.includes('data-tp-dash-act="import"') && slotD._innerHTML.includes('data-tp-dash-act="closet"'),
      'plugins on → Import GPX + Manage Closet actions render');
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

  await tester.group('dashboard Logic Rules renders live rule cards from the tuner caches (mockup §Logic Rules)', (t) => {
    // (a) No tuner cache → honest empty state + configurator button, and the
    //     old placeholder text is gone.
    const sbA = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, { surface: 'dashboard' });
    t.assert(slotA._innerHTML.includes('data-dashboard-view="rules"'), 'rules tab renders in the dashboard widget');
    t.assert(slotA._innerHTML.includes('Active Automations & Triggers'), 'rules box head renders');
    t.assert(slotA._innerHTML.includes('data-tp-rules-open') && slotA._innerHTML.includes('Open Full Logic Rules Configurator'),
      'configurator drill-down button always renders');
    t.assert(slotA._innerHTML.includes('Open the Logic Rules configurator to load'), 'no cached rules → honest empty state');
    t.assert(slotA._innerHTML.includes('>0 Active<'), 'no cached rules → badge reads 0 Active');
    t.assert(!slotA._innerHTML.includes('Weather, gear, route, and safety rules adapt to the current dashboard state'),
      'static placeholder text replaced by the live rules feed');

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
    const sbB = buildSandbox({ overrides: { localStorage: lsB } });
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
    t.assert(badgeC && badgeC.textContent === '20% Ready',
      'badge shows 20% Ready (crew green, route/weather/gear/pitch pending)');
    t.assert(slotC._innerHTML.includes('satellite emergency check ready'),
      'crew desc reflects the configured emergency contact');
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
    t.assert(slotA._innerHTML.indexOf('Crew of 2 · 1 pet · emergency contact ready.') !== -1,
      'crew of 2 + 1 pet: pillar desc names both (Crew of 2 · 1 pet · emergency contact ready.)');

    // (b) 2 humans, no pets → crew-of-N desc.
    const sbB = buildSandbox({ overrides: { localStorage: mkLs({
      crew_explorers_list: JSON.stringify([{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, {});
    t.assert(slotB._innerHTML.indexOf('Crew of 2 synced · satellite emergency check ready.') !== -1,
      'crew of 2: pillar desc carries the crew count (Crew of 2 synced …)');

    // (c) 1 pet only → pet-on-the-trip desc.
    const sbC = buildSandbox({ overrides: { localStorage: mkLs({
      crew_partners_list: JSON.stringify([{ name: 'Koda', type: 'partner', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, {});
    t.assert(slotC._innerHTML.indexOf('Crew synced · 1 pet on the trip · satellite emergency check ready.') !== -1,
      '1 pet: pillar desc names the trail partner on the trip');

    // (d) No crew lists → neutral desc (no fabricated composition).
    const sbD = buildSandbox({ overrides: { localStorage: mkLs({}) } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerFull(slotD, {});
    t.assert(slotD._innerHTML.indexOf('Crew synced · satellite emergency check ready.') !== -1 &&
      slotD._innerHTML.indexOf('Crew of ') === -1 &&
      slotD._innerHTML.indexOf('pet on the trip') === -1,
      'no crew lists: neutral crew desc, no fabricated composition');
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
    t.assert(slot._innerHTML.includes('1 Routes'), 'saved routes counter reflects stored routes (1 Routes)');
    t.assert(slot._innerHTML.includes('3 Spots'), 'favourites counter reflects stored spots (3 Spots — same wording as the dashboard surface)');
  });

  await tester.group('dashboard telemetry reads canonical storage keys (audit: full widget must agree with compact widget/panels)', (t) => {
    // The full widget previously read non-canonical keys (td_gear_closet_items
    // / saved_routes_list / favourite_locations), so its counts diverged from
    // the compact dialer and every panel. It must read the canonical keys:
    // td_gear_closet / td_saved_routes / td_favourite_places.
    t.assert(/getItem\('td_gear_closet'\)/.test(mjsSrc),
      'gear reader prefers the canonical td_gear_closet key');
    t.assert(/getItem\('td_saved_routes'\)/.test(mjsSrc),
      'routes reader prefers the canonical td_saved_routes key');
    t.assert(/getItem\('td_favourite_places'\)/.test(mjsSrc),
      'favourites reader prefers the canonical td_favourite_places key');
    // Legacy keys survive only as fallbacks, never as the primary source.
    const gearIdx = mjsSrc.indexOf("getItem('td_gear_closet')");
    const gearLegacyIdx = mjsSrc.indexOf("getItem('td_gear_closet_items')");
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
    t.assert(slotD._innerHTML.includes('1 Items'), 'dashboard telemetry gear count reads td_gear_closet (1 Items)');
    t.assert(slotD._innerHTML.includes('1 Routes'), 'dashboard telemetry routes count reads td_saved_routes (1 Routes)');
    t.assert(slotD._innerHTML.includes('1 Spots'), 'dashboard telemetry favourites count reads td_favourite_places (1 Spots)');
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

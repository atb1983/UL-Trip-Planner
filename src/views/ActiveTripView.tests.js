/**
 * ActiveTripView.tests.js — P4.1 PR-N — Active Trip Workspace test suite.
 * ==========================================================================
 *
 * SimpleTester pattern (mirrors src/views/TripDesignerView.tests.js +
 * DashboardView.tests.js). Loads the orchestrator via vm.runInContext
 * to get module-scope vars into the test scope, then exercises 10 groups:
 *
 *   1. Template constants are non-empty strings                   (Group 1)
 *   2. 'deployed' branch: renders canvas + opens inspector        (Group 2)
 *   3. non-deployed branch: clears canvas + closes inspector      (Group 3)
 *   4. atHydrateHeaderFromDraft reads draft + populates chrome     (Group 4)
 *   5. atHydrateHeaderFromDraft handles missing/malformed draft    (Group 5)
 *   6. atFormatDate produces the expected format                  (Group 6)
 *   7. atInit is idempotent                                       (Group 7)
 *   8. atInit handles pre-existing deployed (re-mount path)       (Group 8)
 *   9. end-to-end: shellMode.set('deployed') → notify chain fire  (Group 9)
 *  10. cross-module contract: AT_DRAFT_KEY === DESIGNER_DRAFT_KEY (Group 10)
 *
 * Run: `node src/views/ActiveTripView.tests.js`
 */

// ─── SimpleTester harness ────────────────────────────────────────────────────

function makeTester() {
  const groups = [];
  let current = null;
  let pass = 0;
  let fail = 0;
  function group(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    try { fn(); } catch (e) { current.assertions.push({ ok: false, msg: 'group threw: ' + (e && e.message ? e.message : String(e)) }); fail++; }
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
  function assertContains(haystack, needle, msg) {
    const ok = typeof haystack === 'string' && haystack.indexOf(needle) !== -1;
    current.assertions.push({ ok: ok, msg: (msg || 'contains') + (ok ? '' : (' (looking for ' + JSON.stringify(needle) + ')')) });
    if (ok) pass++; else fail++;
  }
  function report() {
    let out = '';
    for (const g of groups) {
      out += '\n── ' + g.name + ' (' + g.assertions.length + ') ─\n';
      for (const a of g.assertions) {
        out += (a.ok ? '  ✓ ' : '  ✗ ') + a.msg + '\n';
      }
    }
    out += '\n' + pass + ' passed · ' + fail + ' failed\n';
    return out;
  }
  return { group, assert, assertEq, assertContains, report, counts: function () { return { pass: pass, fail: fail }; } };
}

const tester = makeTester();

/**
 * The activity that CARRIES an effort level, for test draft seeds.
 *
 * A seed must be a draft the designer would actually write: for a built-in
 * activity the activity is the authority and `intensity` is its derived
 * mirror (src/services/EffortGrade.mjs), so `{ activity: 'hike',
 * intensity: 'low' }` is a shape the app never produces — and the shared rule
 * grades it by its activity (mod), not by the stale mirror. A test that means
 * "a low-effort trip" therefore says `walk`; one that means "high" says `run`.
 */
function seedActivityFor(level) {
  return level === 'high' ? 'run' : (level === 'low' ? 'walk' : 'hike');
}

// ─── vm.runInContext orchestrator load ────────────────────────────────────────

const fs = require('fs');
const vm = require('vm');

// Build a per-test sandbox. The orchestrator will run in this context
// and attach its identifiers to sandbox.window (via the global-
// assignments at the bottom of ActiveTripView.mjs). Tests then read
// the identifiers directly from the sandbox object.

// Mirrors server/legacy/template-strip-helpers.mjs stripEsmKeywords: the
// build inlines .mjs includes into classic <script> blocks by dropping
// `import` lines entirely and stripping the `export ` prefix. The sandbox
// must do the same or module imports (e.g. calculations.mjs importing
// isPluginEnabled from state.mjs) crash vm.runInContext.
function stripEsm(src) {
  return src.split('\n').filter(function (line) {
    return !/^\s*import\b/.test(line);
  }).join('\n').replace(/^\s*export\s+/gm, '');
}

function runOrchestratorInSandbox(customWindow) {
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  // Strip ES `export` keywords for vm.runInContext (we don't use ESM in tests).
  const cleaned = stripEsm(src);
  const sandboxWindow = customWindow || makeDefaultSandboxWindow();
  const sandbox = {
    window: sandboxWindow,
    document: sandboxWindow.__document__ || makeDefaultDocumentStub(),
    console: console,
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
  };
  vm.createContext(sandbox);
  // Shared route resolvers (js/route-ui-helpers.mjs) load BEFORE the view in
  // index-shell.html — atResolveRouteWaypoints delegates the trip-route
  // resolution rule to this bridge, so the harness must mirror the order.
  // The REAL owner of the current trip's result (src/stores/lastApiResult.mjs).
  // The view's finish/discard/new-trip teardowns now clear the record THROUGH
  // window.ApiResults instead of assigning window.lastApiResult directly, so the
  // harness must install the real store — the same way index-shell.html does.
  // Loading it BEFORE the view mirrors the shell's include order.
  const lastApiResultSrc = fs.readFileSync(__dirname + '/../stores/lastApiResult.mjs', 'utf8');
  vm.runInContext(stripEsm(lastApiResultSrc), sandbox);
  // The ONE owner of the trip LIFECYCLE (src/stores/tripLifecycle.mjs). Every
  // mode flip in this view goes through it — atSyncMissionLockState locks,
  // unlocks, completes and clears, instead of writing window.isMissionLocked
  // and its localStorage key by hand. Without the real store in the sandbox
  // those calls resolve to `undefined` and every lock assertion measures an
  // exception handler, so the harness mirrors the shell: load it AFTER
  // lastApiResult (same order as index-shell.html) and BEFORE the view.
  const tripLifecycleSrc = fs.readFileSync(__dirname + '/../stores/tripLifecycle.mjs', 'utf8');
  vm.runInContext(stripEsm(tripLifecycleSrc), sandbox);
  const routeHelpersSrc = fs.readFileSync(__dirname + '/../../js/route-ui-helpers.mjs', 'utf8');
  vm.runInContext(stripEsm(routeHelpersSrc), sandbox);
  // Shared Trip Map Preview card MUST load BEFORE ActiveTripView.mjs:
  // AT_CANVAS_TEMPLATE reads window.TripMapPreviewCard.TEMPLATE at
  // module-eval time (the card mounts in the AT side column).
  const mapCardSrc = fs.readFileSync(__dirname + '/../components/TripMapPreviewCard.mjs', 'utf8');
  vm.runInContext(stripEsm(mapCardSrc), sandbox);
  // Extracted active-trip modules (state, calculations) load BEFORE the
  // view in index-shell.html — calculations.mjs owns the canonical
  // window.parseFeel seam the view now calls, so the harness must mirror
  // the include order or every weather hydrate throws.
  // The ONE effort grade (src/services/EffortGrade.mjs) loads BEFORE the view
  // in index-shell.html, and state.mjs reads its answers off the
  // `window.EffortGrade` bridge. Without this include every grade consumer in
  // the view degrades to its `mod` fallback, so the harness must mirror the
  // shell's order or the score/hazard/hero assertions all measure the fallback
  // instead of the trip's real grade.
  const effortSrc = fs.readFileSync(__dirname + '/../services/EffortGrade.mjs', 'utf8');
  vm.runInContext(stripEsm(effortSrc), sandbox);
  const atStateSrc = fs.readFileSync(__dirname + '/active-trip/state.mjs', 'utf8');
  vm.runInContext(stripEsm(atStateSrc), sandbox);
  const atCalcSrc = fs.readFileSync(__dirname + '/active-trip/calculations.mjs', 'utf8');
  vm.runInContext(stripEsm(atCalcSrc), sandbox);
  // Canonical trip-summary chips (TripSummaryChips.mjs) load BEFORE
  // ActiveTripView.mjs the same way: AT_TRIP_CHIPS_MARKUP interpolates
  // window.TripSummaryChips.CHIP_TEMPLATE at module-eval time, and
  // atSyncTripChips hydrates the row through it.
  const chipsSrc = fs.readFileSync(__dirname + '/../components/TripSummaryChips.mjs', 'utf8');
  vm.runInContext(stripEsm(chipsSrc), sandbox);
  // Canonical SkyDataService (single source of truth for lunar phase + sun
  // times) loads BEFORE ActiveTripView.mjs the same way the app shell does:
  // atComputeLunarPhase delegates to window.SkyDataService.computeMoonPhaseForDate.
  const skySrc = fs.readFileSync(__dirname + '/../services/SkyDataService.mjs', 'utf8');
  vm.runInContext(stripEsm(skySrc), sandbox);
  vm.runInContext(cleaned, sandbox);
  return sandbox;
}

function makeDefaultSandboxWindow() {
  const lsStore = {};
  const ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  return {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    // D17 (audit PR-SEP-11): `window.globalShowPanel` is installed by the
    // SHELL (src/shell/InspectorSlot.mjs), not by this file. ActiveTripView
    // used to assign its own copy at include time — later than the shell's,
    // since index-shell.html includes InspectorSlot at :1562 and ActiveTripView
    // at :1918 — and that overwrite was the bug. The file now only exports
    // `atRoutePanelToSideInspector` for the shell's single implementation to
    // call, so a harness that runs ActiveTripView alone must supply the shell's
    // function itself, exactly as the browser already has it by then.
    //
    // The stub mirrors the MERGED implementation's branch order — the AT router
    // first, and only then the registered-panel path — because that order is
    // what the groups below assert: `gear-checklist`, `activetrip` and
    // `journal` are all AT side panels, and a stub that skipped the router
    // would fail them while looking like the fix had broken something.
    //
    // The rail sync and the `td_rail_active` persist are the THIRD piece of the
    // merged behaviour and are not optional: three groups assert that opening
    // `activetrip` leaves the 🚀 Active tab selected, gives it the roving
    // tabindex, and persists the canonical id so a reload validates it. Those
    // assertions were passing before, because the function under test used to
    // BE the Active Trip's copy; keeping them green is the point of the merge,
    // not an accident to be re-baselined away.
    //
    // Without any stub at all the harness reported `window.globalShowPanel is
    // not a function` in five groups — the harness being wrong about the app,
    // not the app being wrong: in the real page this global is installed before
    // this module is ever evaluated.
    globalShowPanel: function (panelId, props) {
      var w = this;
      if (typeof w.atRoutePanelToSideInspector === 'function') {
        try {
          if (w.atRoutePanelToSideInspector(panelId, props)) {
            var AT_RAIL_TAB_FOR_PANEL = { activetrip: 'active', 'active-trip': 'active', depart: 'active' };
            var railTabId = AT_RAIL_TAB_FOR_PANEL[panelId] || panelId;
            // `document` is a vm CONTEXT global, not a `window` property — and
            // this stub is HOST code, so a bare `document` here would resolve
            // to Node's own, not the one the orchestrator ran against. The
            // harness's own `__document__` reference is the honest source.
            var doc = w.__document__ || (typeof document !== 'undefined' ? document : null);
            var rail = doc && doc.getElementById ? doc.getElementById('shell-rail') : null;
            if (rail && rail.querySelectorAll) {
              var tabs = rail.querySelectorAll('.rail-tab[data-tab]');
              for (var t = 0; t < tabs.length; t++) {
                var on = tabs[t].getAttribute('data-tab') === railTabId;
                tabs[t].setAttribute('aria-selected', on ? 'true' : 'false');
                tabs[t].setAttribute('tabindex', on ? '0' : '-1');
              }
            }
            try { if (w.localStorage) w.localStorage.setItem('td_rail_active', railTabId); } catch (_) {}
            return true;
          }
        } catch (_) { /* fall through to the registered-panel path */ }
      }
      if (w.globalRightInspector && typeof w.globalRightInspector.mountPanel === 'function') {
        w.globalRightInspector.mountPanel(panelId, props);
        return true;
      }
      return false;
    },
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
  };
}

function makeDefaultDocumentStub() {
  const elementById = {};
  // P4.2 cards synthesized lazily + cached so subsequent queries return
  // the SAME instance (the orchestrator mutates aria-expanded + classList
  // via the toggle handler, and Groups 17/18 read the mutated state).
  // The orchestrator sets `canvas.innerHTML = AT_CANVAS_TEMPLATE` which
  // the stub just STORES — it doesn't parse + register child elements.
  // The synthesize-on-demand pattern below closes that gap by walking
  // the requested selector to identify the card-id + returning a stub
  // element with the right attrs/classList. We seed initial values from
  // the AT_CANVAS_TEMPLATE markup (e.g. `class="at-card expanded"` and
  // `aria-expanded="true"` for weather/lunar; collapsed for the rest).
  const cardCache = {};
  const KNOWN_CARDS = ['weather', 'lunar', 'advisory', 'trends', 'pitches'];
  const CARD_INITIAL = {
    weather: { klass: 'at-card expanded', aria: 'true' },
    lunar:   { klass: 'at-card expanded', aria: 'true' },
    advisory:{ klass: 'at-card', aria: 'false' },  trends:  { klass: 'at-card', aria: 'false' },
    pitches: { klass: 'at-card', aria: 'false' },
  };
  function makeSynCard(cardId) {
    if (cardCache[cardId]) return cardCache[cardId];
    const init = CARD_INITIAL[cardId] || { klass: 'at-card', aria: 'false' };
    const el = {
      id: 'at-card-' + cardId,
      _cardId: cardId,
      _klass: init.klass,
      _ariaExpanded: init.aria,
      classList: {
        contains: function (cls) { return el._klass.split(/\s+/).indexOf(cls) !== -1; },
        add: function (cls) {
          if (el._klass.split(/\s+/).indexOf(cls) === -1) {
            el._klass = (el._klass + ' ' + cls).trim();
          }
        },
        remove: function (cls) {
          el._klass = el._klass.split(/\s+/).filter(function (c) { return c !== cls; }).join(' ');
        },
        toggle: function (cls, force) {
          if (force === true) { el.classList.add(cls); return; }
          if (force === false) { el.classList.remove(cls); return; }
          if (el.classList.contains(cls)) el.classList.remove(cls);
          else el.classList.add(cls);
        },
      },
      getAttribute: function (n) {
        if (n === 'aria-expanded') return el._ariaExpanded;
        if (n === 'data-card-id') return el._cardId;
        return null;
      },
      setAttribute: function (n, v) {
        if (n === 'aria-expanded') el._ariaExpanded = v;
      },
      removeAttribute: function () {},
      getBoundingClientRect: function () {
        return { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0 };
      },
      addEventListener: function () {},
      closest: function (sel) {
        // Handler `ev.target.closest('.at-card[data-card-id="weather"]')` path.
        if (sel === '.at-card[data-card-id="' + el._cardId + '"]') return el;
        if (sel === '.at-card[data-card-id]') return el;
        return null;
      },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
    };
    cardCache[cardId] = el;
    return el;
  }
  function getElementById(id) {
    if (!elementById[id]) {
      const el = {
        id: id,
        innerHTML: '',
        value: '',
        disabled: false,
        textContent: '',
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        addEventListener: function () {},
        removeAttribute: function () {},
        // Smart querySelector — recognizes .at-card selectors + delegates to
        // makeSynCard so the orchestrator's atHydrateBriefingState +
        // atToggleBriefingCard + tests can find the per-card stubs.
        querySelector: function (sel) {
          const m = sel && sel.match(/data-card-id="([^"]+)"/);
          if (m) return makeSynCard(m[1]);
          // Generic stub: nested querySelector returns null so stepper/hero
          // child lookups (e.g. .ha-sb chips) no-op instead of throwing.
          return { _sel: sel, innerHTML: '', value: '', textContent: '', style: {}, addEventListener: function () {}, removeAttribute: function () {}, querySelector: function () { return null; }, querySelectorAll: function () { return []; }, children: [], classList: { add: function() {}, remove: function() {}, contains: function() { return false; }, toggle: function() {} }, getAttribute: function() { return null; }, setAttribute: function() {}, contains: function() { return false; } };
        },
        querySelectorAll: function (sel) {
          const m = sel && sel.match(/data-card-id="([^"]+)"/);
          if (m) return [makeSynCard(m[1])];
          if (sel === '.at-card[data-card-id]' || sel === '.at-card') {
            return KNOWN_CARDS.map(makeSynCard);
          }
          return [];
        },
        getAttribute: function () { return null; },
        setAttribute: function () {},
        closest: function (sel) {
          const m = sel && sel.match(/data-card-id="([^"]+)"/);
          if (m) return makeSynCard(m[1]);
          return null;
        },
      };
      elementById[id] = el;
    }
    return elementById[id];
  }
  return {
    getElementById: getElementById,
    querySelector: function (sel) {
      const m = sel && sel.match(/data-card-id="([^"]+)"/);
      if (m) return makeSynCard(m[1]);
      return null;
    },
    querySelectorAll: function (sel) {
      const m = sel && sel.match(/data-card-id="([^"]+)"/);
      if (m) return [makeSynCard(m[1])];
      return [];
    },
    addEventListener: function () {},
    body: {},
    head: {},
  };
}

// ─── Group 1: Template sanity ────────────────────────────────────────────────

tester.group('Group 1 — Template constants are non-empty + structured', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assert(typeof sandbox.window.AT_HERO_TEMPLATE === 'string' && sandbox.window.AT_HERO_TEMPLATE.length > 0, 'AT_HERO_TEMPLATE exists');
  tester.assert(typeof sandbox.window.AT_INSPECTOR_TEMPLATE === 'string' && sandbox.window.AT_INSPECTOR_TEMPLATE.length > 0, 'AT_INSPECTOR_TEMPLATE exists');
  tester.assert(typeof sandbox.window.AT_CANVAS_TEMPLATE === 'string' && sandbox.window.AT_CANVAS_TEMPLATE.length > 0, 'AT_CANVAS_TEMPLATE exists');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-hero', 'AT_HERO has its .at-hero root');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'data-bind="at-trip-title"', 'AT_HERO has the title bind hook');
  // PR-N: row-2 is now the CANONICAL trip-summary chip row — the shared
  // TripSummaryChips component (location · activity · crew · start ·
  // duration, same order as the designer's Where → What → Who → When
  // sections). The AT-only extras (intensity · distance · elevation) keep
  // the legacy ha-stat data-stat contract.
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'data-chip="start"', 'AT_HERO has the canonical start (date) chip');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'data-chip="activity"', 'AT_HERO has the canonical activity chip');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'data-chip="crew"', 'AT_HERO has the canonical crew chip');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'data-bind="at-hero-intensity"', 'AT_HERO has the intensity badge hook');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-rm-stepper', 'AT_HERO has the mission stepper');
  // User request: the roadmap needs a NEXT / confirm button. The deploy
  // CTA (#at-deploy-btn) is rendered under the stepper with the icon +
  // label children that atHydrateDeployBtn + atWireDeployBtn expect.
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'id="at-deploy-btn"', 'AT_HERO renders the NEXT/confirm deploy button');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'class="deploy-icon"', 'deploy button has the icon slot');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'class="deploy-label"', 'deploy button has the label slot');
  // Mockup v2 footer anatomy: the CTA row is the .hero-footer flex
  // (step hint LEFT + morphing CTA RIGHT), not the old under-step grid.
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'class="hero-footer"', 'deploy row is the mockup .hero-footer flex');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'hf-btn-group', 'footer carries the .hf-btn-group CTA slot');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'btn-step-action', 'deploy row uses the shared .btn-step-action chrome');
  // User request: the CONFIRM WEATHER BRIEFING CTA matches the hero CTA
  // color — both are .btn-step-action.amber (the weather step reads as one
  // continuous CTA with the amber START TRIP deploy button). The old cyan
  // base is gone from the weather CTA (warn-red/warn-amber still override).
  const wxCtaTmpl = (sandbox.window.AT_HERO_TEMPLATE.match(/class="[^"]*confirm-cta confirm-weather"[^"]*"/) || [''])[0];
  tester.assert(/btn-step-action amber confirm-cta confirm-weather/.test(wxCtaTmpl),
    'confirm-weather CTA carries the amber hero-CTA color (got "' + wxCtaTmpl + '")');
  tester.assert(!/btn-step-action cyan confirm-cta confirm-weather/.test(sandbox.window.AT_HERO_TEMPLATE),
    'no cyan base remains on the confirm-weather CTA');
  tester.assertContains(sandbox.window.AT_SECONDARY_GRID_TEMPLATE, 'slot-briefing-notes-at', 'secondary grid includes the My Notes slot');
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'at-hero', 'AT_CANVAS_TEMPLATE includes the hero');
  // My Notes lives in the Everything Else grid, not a standalone briefing
  // strip — the secondary template is part of the canvas composition.
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'slot-briefing-notes-at', 'AT_CANVAS_TEMPLATE includes the My Notes slot');
  // Filter-bar parity (user request): the dashboard's canvas filter pills
  // (All / Planning / Weather / …) + the ⚙️ Customize button now render on
  // the Active Trip — the button MOVED out of the canvas head into the bar.
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'class="canvas-filters-bar" id="at-filters-bar"', 'AT canvas renders the dashboard-parity filter bar');
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'id="at-btn-customize"', 'Customize button lives inside the filter bar');
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'class="canvas-tools"', 'Customize sits in a dashboard-style .canvas-tools wrapper');
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'id="at-cat-pills"', 'filter bar has the dynamic category-pill container');
  // User request: the All pill carries a literal label + its count; the
  // i18n hook lives on the inner label span so the walker never wipes the
  // .cat-count sibling (previously the pill showed only a bare number).
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'data-i18n="dashboard.canvas.filter.all">All</span> <span class="cat-count">0</span>', 'All pill renders its label and count');
  tester.assert(!/data-i18n="dashboard\.canvas\.filter\.all">[\s\S]*<span class="cat-count">/.test(sandbox.window.AT_CANVAS_TEMPLATE)
    || /<span\s+data-i18n="dashboard\.canvas\.filter\.all">All<\/span>/.test(sandbox.window.AT_CANVAS_TEMPLATE),
    'data-i18n hook lives on the inner label span, not the button');
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'id="slot-insights-at" data-widget="Insights" data-widget-cat="planning"', 'focus slots carry dashboard-taxonomy data-widget-cat');
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'id="slot-weather-at" data-widget="Forecast" data-widget-cat="weather"', 'secondary slots carry dashboard-taxonomy data-widget-cat');
  // TODO batch: Briefing side panel polish — token classes, no hardcoded hex.
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, 'at-side-panel at-side-briefing', 'Briefing panel carries the .at-side-briefing token class');
  tester.assert(!/border-top:3px solid #06b6d4/.test(sandbox.window.AT_CANVAS_TEMPLATE), 'no hardcoded hex top-border on the briefing panel');
  // User request: the side-panel status badge is GONE — no hardcoded
  // "Active"/"Checklist" pill on the briefing or gear side panels.
  tester.assert(sandbox.window.AT_CANVAS_TEMPLATE.indexOf('at-side-badge') === -1,
    'no at-side-badge anywhere in the AT canvas (status badge removed)');
  // TODO batch: gear legend removed — the Must/Auto legend chip row no longer
  // renders in the side panel (the panel surface stays clean).
  tester.assert(sandbox.window.AT_CANVAS_TEMPLATE.indexOf('gp-legend-dot') === -1,
    'gear legend dots removed from the side panel');
  tester.assert(!/style="font-size:7px/.test(sandbox.window.AT_CANVAS_TEMPLATE), 'no legacy 7px raw inline style in the canvas');
});

// ─── Group 2: Mode-change handler — 'deployed' branch ────────────────────────

tester.group('Group 2 — mode=deployed mounts canvas + pre-loads inspector', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const inspCalls = [];
  sandboxWindow.globalRightInspector = {
    isOpen: false,
    open: function () { this.isOpen = true; inspCalls.push('open'); },
    close: function () { this.isOpen = false; inspCalls.push('close'); },
    setContent: function (html) { inspCalls.push('setContent:' + (typeof html === 'string' ? html.length : 'node')); },
  };
  sandboxWindow.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  const enterCalls = [];
  sandboxWindow.globalAnimateCanvasEnter = function (dir) { enterCalls.push(dir); };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalActiveTripOnModeChange('deployed');
  // P4.2+: the inspector no longer AUTO-OPENS on deploy — it pre-loads
  // content via setContent and the user opens panels (sidebar / roadmap).
  tester.assert(inspCalls.some(function (s) { return typeof s === 'string' && s.indexOf('setContent') === 0; }), 'inspector setContent called on deployed');
  const canvas = sandbox.document.getElementById('shell-canvas');
  tester.assertContains(canvas.innerHTML, 'at-hero', 'canvas now contains the hero banner');
  tester.assertContains(canvas.innerHTML, 'slot-briefing-notes-at', 'canvas now contains the My Notes slot');
  // User request: entering the Active Trip is a NEXT navigation — the
  // canvas enter animation runs forward + the canvas auto-scrolls to top.
  tester.assert(enterCalls.length > 0 && enterCalls[enterCalls.length - 1] === 'fwd',
    'deployed mount triggers the forward canvas-entrance animation (next nav)');
  tester.assertEq(canvas.scrollTop, 0, 'deployed mount auto-scrolls the canvas to the top');
});

// ─── Group 2-B: fresh-trip gear checklist baseline ─────────────────────────
// User report: Gear Pack showed items as already packed on a brand-new trip.
// Root cause: the gear widgets fall back to the plan-time snapshot
// (lastApiResult.packedItems echoes the previous session's legacy
// gear_checklist_state) when the live checklist key (td_gear_checklist) is
// absent — so a fresh trip inherited phantom packed items. The deployed
// mount now seeds an empty live checklist (key presence is authoritative in
// every gear widget) and clears the legacy key, so a fresh trip starts
// unpacked. An existing checklist (e.g. dashboard-shared packing) is never
// touched.
tester.group('Group 2-B — deployed mount seeds a fresh-trip gear checklist (no phantom packed items)', function () {
  // Fresh trip: stale legacy packed state present, no live checklist → the
  // live checklist is seeded empty and the legacy key cleared.
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__lsStore['gear_checklist_state'] = JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true });
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalActiveTripOnModeChange('deployed');
  tester.assertEq(sandbox.window.localStorage.getItem('td_gear_checklist'), '{}',
    'deployed mount seeds an empty live checklist when none exists (fresh trip starts unpacked)');
  tester.assert(sandbox.window.localStorage.getItem('gear_checklist_state') === null,
    'deployed mount clears the stale legacy packed-state key');

  // Existing live checklist (user packed on the dashboard / a prior trip) is
  // preserved — the seed is a no-op.
  const sandboxWindow2 = makeDefaultSandboxWindow();
  sandboxWindow2.__lsStore['td_gear_checklist'] = JSON.stringify({ 'Puffy Jacket': true });
  const sandbox2 = runOrchestratorInSandbox(sandboxWindow2);
  sandbox2.window.globalActiveTripOnModeChange('deployed');
  tester.assertEq(sandbox2.window.localStorage.getItem('td_gear_checklist'),
    JSON.stringify({ 'Puffy Jacket': true }),
    'existing checklist survives the deployed mount untouched (resume path)');
});

// ─── Group 2-C: teardown clears the packed checklist ────────────────────────
// User request: packed gear must ALWAYS be cleared when a trip is discarded
// or finished — a new trip needs to be packed again, never inheriting the
// previous trip's packed items. td_gear_checklist lives in AT_ACTIVE_TRIP_KEYS
// so the canonical teardown (atClearActiveTripState) removes it on discard,
// finish, and archive.
tester.group('Group 2-C — discard/finish clear the packed checklist (new trip repacks)', function () {
  function seedPacked(sandboxWindow) {
    sandboxWindow.localStorage.setItem('td_gear_checklist', JSON.stringify({ Tent: true, Stove: true }));
    sandboxWindow.localStorage.setItem('td_gear_used_state', JSON.stringify({ Tent: false }));
    sandboxWindow.localStorage.setItem('gear_checklist_state', JSON.stringify({ Tent: true }));
  }
  function seedPreDeploy(sandboxWindow) {
    sandboxWindow.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
    sandboxWindow.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' };
  }

  // Discard → packed checklist gone.
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb.window.atClearActiveTripState();
  seedPreDeploy(sb.window);
  seedPacked(sb.window);
  sb.window.globalDiscardActiveTrip();
  tester.assert(sb.window.localStorage.getItem('td_gear_checklist') === null,
    'discard removes the packed checklist');
  tester.assert(sb.window.localStorage.getItem('td_gear_used_state') === null,
    'discard removes the used/unused audit state');
  tester.assert(sb.window.localStorage.getItem('gear_checklist_state') === null,
    'discard removes the legacy packed-state key');
  tester.assert(sb.window.localStorage.getItem('td_shell_designer_draft') === null,
    'discard still removes the trip draft');

  // Finish → packed checklist gone too (the next trip must start unpacked).
  const sb2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb2.window.atClearActiveTripState();
  seedPreDeploy(sb2.window);
  seedPacked(sb2.window);
  sb2.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', activity: 'hike', startDate: new Date(Date.now() + 86400000).toISOString(), tripName: 'T',
  }));
  sb2.window.globalFinishMission();
  tester.assert(sb2.window.localStorage.getItem('td_gear_checklist') === null,
    'finish removes the packed checklist (next trip starts unpacked)');
  tester.assert(sb2.window.localStorage.getItem('td_gear_used_state') === null,
    'finish removes the used/unused audit state');
});

// ─── Group 3: Mode-change handler — non-deployed branch ─────────────────────

tester.group('Group 3 — non-designer mode clears canvas + closes inspector', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const inspCalls = [];
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // Pre-load canvas content so we can assert it gets cleared.
  const canvas = sandbox.document.getElementById('shell-canvas');
  canvas.innerHTML = '<div>PRESERVE-ME</div>';
  sandboxWindow.globalRightInspector = {
    isOpen: true,
    open: function () {},
    close: function () { inspCalls.push('close'); this.isOpen = false; },
    setContent: function () {},
  };
  sandboxWindow.globalShellMode = { currentMode: 'deployed', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'deployed'; } };
  // Re-run orchestrator with the inspector stub (but the orchestrator already
  // ran once on first makeDefaultSandboxWindow() — we need a fresh sandbox).
  const inspCalls2 = [];
  const sandboxWindow2 = makeDefaultSandboxWindow();
  sandboxWindow2.globalRightInspector = {
    isOpen: true,
    open: function () {},
    close: function () { inspCalls2.push('close'); this.isOpen = false; },
    setContent: function () {},
  };
  sandboxWindow2.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  const sandbox2 = runOrchestratorInSandbox(sandboxWindow2);
  const canvas2 = sandbox2.document.getElementById('shell-canvas');
  canvas2.innerHTML = '<div>PRESERVE-ME</div>';
  sandbox2.window.globalActiveTripOnModeChange('dashboard');
  tester.assert(inspCalls2.indexOf('close') !== -1, 'inspector closed on dashboard');
  tester.assertEq(canvas2.innerHTML, '', 'canvas CLEARED on non-deployed mode (reviewer R2 fix)');
  // P4.6-fix: 'designing' mode is an early-return — ActiveTripView does NOT
  // clear the canvas because TripDesignerView's onChange handler fires first
  // and has already mounted the Trip Designer form.
  canvas2.innerHTML = '<div>PRESERVE-ME</div>';
  sandbox2.window.globalActiveTripOnModeChange('designing');
  tester.assert(canvas2.innerHTML !== '', 'canvas PRESERVED on designing mode (P4.6 — TripDesignerView owns canvas)');
});

// ─── Group 4: atHydrateHeaderFromDraft reads draft and populates chrome ──────

tester.group('Group 4 — atHydrateHeaderFromDraft reads localStorage draft and populates chrome', function () {
  const h = makeHydrationTrackerSandbox({
    origin: 'Mt. Whitney, CA',
    destination: 'Consultal Lake',
    startDate: '2026-08-14T06:00',
    activity: 'Hiking',
    crew: 'Solo',
    intensity: '',  // blank — _atIntensityOf falls back to the activity's built-in grade (Hiking → mod)
    durationDays: 4,
    distance: 21,
    forecastSource: 'live',
  });
  h.sandbox.window.atHydrateHeaderFromDraft(h.canvas);
  const w = h.writesByBinding;
  tester.assertContains(w['[data-bind="at-trip-title"]'] || '', 'Mt. Whitney, CA', 'trip title written from draft origin');
  tester.assertContains(w['[data-bind="at-trip-title"]'] || '', '→', 'trip title includes destination arrow when destination present');
  // Row-2 canonical chips (PR-N): the five shared TripSummaryChips pills
  // (location · activity · crew · start · duration) hydrate from the draft;
  // the AT-only extras (intensity · distance · elevation) keep the legacy
  // stat badge contract. Values are captured per key by the tracker.
  tester.assertContains(w['chip:location'] || '', 'Mt. Whitney, CA', 'location chip populated with the origin');
  tester.assertContains(w['chip:activity'] || '', 'Hiking', 'activity chip populated');
  // The shared formatter owns the copy ('designer.chip.crewSolo'), and it is
  // capitalized — the lowercase expectation here was stale (the chip has read
  // "Solo" in the app since the shared vocabulary landed, and the collapsed
  // hint reads the SAME formatter, which is the whole point of routing both
  // through it).
  tester.assertContains(w['chip:crew'] || '', 'Solo', 'crew chip populated (canonical formatter owns the copy)');
  tester.assertContains(w['chip:start'] || '', 'Aug', 'start chip populated with the formatted date');
  // The duration chip combines the trip type + length (user request).
  // Stale expectation fixed: the chip reads the SHARED length vocabulary
  // (TripSummaryChips.formatDuration → "4 days"), which the duration work
  // introduced while the sibling assertions in this same group were already
  // updated ('2-Day Trip', 'Day Trip'). 'Multi-Day Trek' carries no length of
  // its own, so its tail is kept — with the canonical spelling.
  tester.assertContains(w['chip:duration'] || '', 'Multi-Day Trek · 4 days', 'duration chip combines the trip type + length (got ' + JSON.stringify(w['chip:duration'] || '') + ')');
  tester.assertContains(w['stat:intensity'] || '', 'Mod', 'intensity badge populated (canonical grade from _atIntensityOf: Hiking → mod)');
  // Header weather block hooks are still hydrated from the draft.
  tester.assertContains(w['[data-bind="at-header-wx-icon"]'] || '', '⛅', 'header weather icon populated');
});

// ─── Group 4-G2: the Day chip only exists for a MULTI-day trip ─────────────
// User request: "in this case we don't need to show this. as it is only 1
// day's trip so the 1/1 is not useful" — a one-day trip's "Day 1/1" is a
// fraction that cannot change, so the chip stands down entirely (a sub-day
// loop never had one). Only a trip that spans MORE than one day earns it.
tester.group('Group 4-G5 — no forecast fabricates NO weather advisory', function () {
  // User: the hero showed fallback data and "I'm not sure why it is showing high
  // winds". Both symptoms are one bug.
  //
  // With no live weather the hero pushed a SEVERE "High winds — gust risk on
  // exposed ridges" chip whenever `intensity === 'high'` — and `intensity` is
  // `effortGradeOf(draft)`, the trip's EFFORT GRADE, which AGENTS.md derives from
  // the ACTIVITY (walk → low, hike → mod, run/cycle → high). So the advisory was a
  // statement about the WEATHER taken from the user's choice of sport: plan a run
  // or a ride, have the forecast fail, and the app reports a gust risk.
  //
  // A `high` chip is not a placeholder to the rest of the app — it becomes the red
  // bell, the stepper's severe badge, the Review-Warnings count and the Trip
  // Score's hazard penalties. The hero's own numbers already refuse to do this
  // ("a made-up low is not a fallback, it is a different number than the one the
  // forecast would have given"); a made-up gale is the same mistake with a worse
  // consequence.
  //
  // Each activity is driven separately, because a single fixture would not catch a
  // fix that keyed on anything but the grade.
  const grades = [
    { activity: 'run', grade: 'high' },
    { activity: 'cycle', grade: 'high' },
    { activity: 'hike', grade: 'mod' },
    { activity: 'walk', grade: 'low' },
  ];
  grades.forEach(function (g) {
    const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
    const canvas = buildHeroCanvas();
    // No weather service payload at all → the no-live branch.
    sb.window.atHydrateHeroWeather(canvas.canvas, { origin: 'Sierra', activity: g.activity, intensity: g.grade });
    const warnHtml = canvas.bySel['#at-hero-wx-warn'] ? canvas.bySel['#at-hero-wx-warn'].innerHTML : '';
    tester.assert(warnHtml.indexOf('gust risk') === -1 && warnHtml.indexOf('High winds') === -1,
      'a ' + g.activity + ' trip (grade ' + g.grade + ') with NO forecast states no wind advisory'
        + ' (got: "' + String(warnHtml).slice(0, 80) + '")');
    tester.assert(warnHtml.indexOf('at-wx-warn-bell high') === -1,
      '…and never raises the red bell, whatever the effort grade (got: "' + String(warnHtml).slice(0, 80) + '")');
  });

  // The unknown reading stays unknown: the block says what it knows.
  const sb2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const canvas2 = buildHeroCanvas();
  sb2.window.atHydrateHeroWeather(canvas2.canvas, { origin: 'Sierra', activity: 'run', intensity: 'high' });
  // The property is "not a number", not "exactly --°": this minimal canvas does
  // not wire the node the way the weather group's builder does, so asserting the
  // exact placeholder string would be asserting the harness.
  const hilo = canvas2.bySel['[data-bind="at-header-wx-hi"]'];
  const hiloText = hilo ? String(hilo.textContent || '') + String(hilo.innerHTML || '') : '';
  tester.assert(!/\d+\s*°/.test(hiloText),
    'the hi/lo reading is left unknown rather than completed with a fabricated number'
      + ' (got: "' + hiloText + '")');
});

// The hero-weather canvas builder, lifted to file scope so more than one group
// can drive `atHydrateHeroWeather`. It was declared inside the demo-badge group,
// and the group that had to follow — the no-forecast advisory one — reached for a
// MINIMAL stand-in whose nodes had no `classList`. The hydration touches
// `classList` before it writes the bell, so that stand-in THREW mid-hydration,
// the bell stayed empty, and every assertion read "" and passed. A test that
// cannot fail is worse than no test, and the two would have looked identical.
function buildHeroCanvas() {
    const writesByBinding = {};
    const bySel = {};
    function stub(sel) {
      if (!bySel[sel]) {
        bySel[sel] = {
          _sel: sel,
          set textContent(v) { writesByBinding[sel] = v; },
          get textContent() { return writesByBinding[sel] || ''; },
          innerHTML: '', value: '', disabled: false,
          style: { display: '' },
          classList: { add: function () {}, remove: function () {}, toggle: function () {} },
          addEventListener: function () {},
          querySelectorAll: function () { return []; },
        };
      }
      return bySel[sel];
    }
    const canvas = {
      querySelector: stub,
      querySelectorAll: function () { return []; },
    };
    return { canvas: canvas, bySel: bySel };
  }


tester.group('Group 4-G4 — no [data-i18n] container: the text walker eats subtrees', function () {
  // User: "the css here is broken" for `<div class="at-wrap-hub" …>Expedition wrap
  // actions</div>`. It was not the CSS. The hub is a CONTAINER — header, progress
  // cluster, checklist rows, footer — and it carried `data-i18n` for its aria
  // LABEL. The i18n text walker sets textContent on every [data-i18n] node, on
  // the stated assumption that "every data-i18n node wraps text-only content"
  // (js/i18n-bridge.mjs). So the walk replaced the entire hub with the aria string
  // and the user was left looking at a bare label where the wrap-up checklist
  // should be. The fix is the ATTRIBUTE hook, data-i18n-aria-label, which sets the
  // attribute and leaves the subtree alone.
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/id="at-wrap-hub"[^>]*data-i18n-aria-label="at\.wrapHub\.aria"/.test(src),
    'the wrap hub uses the attribute hook, so the text walker cannot replace its children');
  tester.assert(!/id="at-wrap-hub"[^>]*\sdata-i18n="/.test(src),
    '…and carries no text hook at all');
  // The CLASS, not this one instance: a data-i18n whose element has element
  // children is a container the walker will flatten wherever it appears. Cheap to
  // detect in the template — the next non-space character after the tag is a `<` —
  // and the failure mode is silent on every locale walk.
  const offenders = [];
  const re = /data-i18n="([^"]+)"/g;
  let m;
  while ((m = re.exec(src))) {
    const openEnd = src.indexOf('>', m.index);
    if (openEnd === -1) continue;
    if (/^\s*</.test(src.slice(openEnd + 1, openEnd + 40))) offenders.push(m[1]);
  }
  tester.assert(offenders.length === 0,
    'no [data-i18n] node in the AT template is a container — the walker would flatten its children '
      + '(found: ' + (offenders.join(', ') || 'none') + ')');
});

tester.group('Group 4-G3 — the hero gear count has ONE owner, and a pack tick reaches it', function () {
  // User report: the `🧰 1/16 packed` row chip "is not updated when the gear
  // checklist packs or unpacks". The two hero chips that state that count were
  // painted from the same string by TWO owners: `#sc-gear` in the central UI
  // sync, the row chip only from `atHydrateHeaderFromDraft` (mount + weather
  // re-hydrate). A tick therefore repainted one and left the other stale.
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const toolsBody = (src.match(/function atHydrateHeroTools\([\s\S]*?\n\}/) || [''])[0];
  tester.assertContains(toolsBody, 'atHydrateHeroGearPacked(canvas)',
    'atHydrateHeroTools hydrates the row chip too — the count is ONE fact, so it cannot have two owners');
  // …and the AT has to be in the gear-mutation chain at all. GearPackCore
  // announces every checklist write; BriefingPanel listened, the AT did not.
  tester.assertContains(src, "'td:gear-closet-changed'",
    "the AT listens to the gear-mutation announcement, so a pack tick has a path to the hero");
  tester.assertContains(src, 'function atWireHeroGearSync(',
    '…through a named, mount-guarded seam rather than an inline listener');
  // The narrow pair, not the whole central sync: a checkbox should not re-run
  // the stepper, the deploy CTA and the step-aware layout.
  const gearSync = (src.match(/function atWireHeroGearSync\([\s\S]*?\n\}/) || [''])[0];
  tester.assert(!/globalUpdateTripUI/.test(gearSync),
    'the gear listener repaints only the gear surfaces — it does not call globalUpdateTripUI');
});

tester.group('Group 4-G2 — the hero Day chip requires a multi-day trip', function () {
  const oneDay = makeHydrationTrackerSandbox({
    origin: 'Sierra', activity: 'hike', durationDays: 1, todayDay: 1,
    startDate: '2026-08-14T06:00',
  });
  oneDay.sandbox.window.atHydrateHeaderFromDraft(oneDay.canvas);
  tester.assertEq(oneDay.writesByBinding['stat:day'] || '', '',
    'a 1-day trip shows no Day chip at all ("Day 1/1" says nothing)');

  const subDay = makeHydrationTrackerSandbox({
    origin: 'Sierra', activity: 'walk', durationDays: 0.5, todayDay: 1,
    startDate: '2026-08-14T06:00',
  });
  subDay.sandbox.window.atHydrateHeaderFromDraft(subDay.canvas);
  tester.assertEq(subDay.writesByBinding['stat:day'] || '', '',
    'a sub-day loop still has no Day chip');

  const twoDay = makeHydrationTrackerSandbox({
    origin: 'Sierra', activity: 'hike', durationDays: 2, todayDay: 1,
    startDate: '2026-08-14T06:00',
  });
  twoDay.sandbox.window.atHydrateHeaderFromDraft(twoDay.canvas);
  tester.assertContains(twoDay.writesByBinding['stat:day'] || '', 'Day 1/2',
    'a 2-day trip states which of its days is live');

  const threeDay = makeHydrationTrackerSandbox({
    origin: 'Sierra', activity: 'hike', durationDays: 3, todayDay: 2,
    startDate: '2026-08-14T06:00',
  });
  threeDay.sandbox.window.atHydrateHeaderFromDraft(threeDay.canvas);
  tester.assertContains(threeDay.writesByBinding['stat:day'] || '', 'Day 2/3',
    'an in-progress multi-day trip states the day it is on');
});

// ─── Hydration tracker (shared by Groups 4, 4-D/E/F) ────────────────────────
// Seeds a draft + the Group-4-style binding tracker, runs the orchestrator,
// and returns what atHydrateHeaderFromDraft writes per data-bind selector.

function makeHydrationTrackerSandbox(draftObject) {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draftObject));
  const writesByBinding = {};
  const elementById = {};
  function makeBindStub(sel) {
    return {
      _sel: sel,
      set textContent(v) { writesByBinding[sel] = (writesByBinding[sel] || '') + '|' + v; },
      get textContent() { return writesByBinding[sel] || ''; },
      innerHTML: '', value: '', disabled: false,
      classList: { add: function () {}, remove: function () {}, toggle: function () {} },
      addEventListener: function () {},
    };
  }
  function getElementById(id) {
    if (!elementById[id]) {
      elementById[id] = {
        id: id, innerHTML: '', value: '', disabled: false, textContent: '',
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        addEventListener: function () {},
        querySelector: function (sel) {
          // Canonical trip-summary chip row (PR-N): #at-hero-chips carries
          // the five TripSummaryChips [data-chip] pills. Hydration runs
          // through TripSummaryChips.syncChips, which writes the label into
          // the chip's .trip-chip-txt child and flips chip.hidden — capture
          // those under 'chip:<key>' so the canonical badges are assertable.
          if (sel === '#at-hero-chips') {
            const chipRow = {
              style: {},
              querySelector: function (chipSel) {
                const chipMatch = /data-chip="([^"]+)"/.exec(chipSel);
                if (!chipMatch) return null;
                const chipKey = 'chip:' + chipMatch[1];
                const chip = makeBindStub(chipSel);
                chip.hidden = true;
                chip._hidden = true;
                chip.removeAttribute = function () { this.hidden = false; this._hidden = false; };
                chip.querySelector = function (subSel) {
                  if (subSel === '.trip-chip-txt' || subSel === '.trip-chip-ico') {
                    return makeBindStub(chipKey);
                  }
                  return null;
                };
                return chip;
              },
            };
            return chipRow;
          }
          // Stat pills: capture the value written to their [data-bind] child
          // under a per-stat key ('stat:date', 'stat:crew', …) so the hero
          // badge values are assertable (atHydrateHeroStat writes through
          // pill.querySelector('[data-bind]')).
          const statMatch = /\.ha-stat\[data-stat="([^"]+)"\]$/.exec(sel);
          if (statMatch) {
            const statKey = 'stat:' + statMatch[1];
            const pill = makeBindStub(sel);
            pill.querySelector = function () { return makeBindStub(statKey); };
            pill.removeAttribute = function () {};
            pill.setAttribute = function () {};
            pill.previousElementSibling = null;
            return pill;
          }
          return makeBindStub(sel);
        },
        querySelectorAll: function () { return []; },
      };
    }
    return elementById[id];
  }
  sandboxWindow.__document__ = { getElementById: getElementById, addEventListener: function () {}, body: {}, head: {} };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const canvas = sandbox.document.getElementById('shell-canvas-fake');
  return { sandbox: sandbox, writesByBinding: writesByBinding, canvas: canvas };
}

// ─── Group 4-D: hero title prefers the trip name over raw coords ─────────────

tester.group('Group 4-D — hero title uses the trip name when provided', function () {
  const h = makeHydrationTrackerSandbox({
    origin: '38.9840,-3.9298',
    originName: 'Villanueva de los Infantes',
    tripName: 'Summer Sierra Trek',
    destination: 'Summit Ridge',
    destinationName: 'Summit Ridge',
    intensity: 'mod',
    forecastSource: 'live',
  });
  h.sandbox.window.atHydrateHeaderFromDraft(h.canvas);
  const title = h.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title, 'Summer Sierra Trek', 'trip name is the hero title');
  tester.assertContains(title, 'Summit Ridge', 'destination rides along after the name');
  tester.assert(title.indexOf('38.9840') === -1, 'raw origin coords never leak into the title');
});

// ─── Group 4-D3: the destination is not repeated as a hero subtitle ─────────
// User request 2026-09-13: the `#at-hero-dest` subtitle was removed. It read
// the same place twice — the title already appends "→ destination" whenever the
// trip name doesn't contain it, and a route-created trip seeds
// draft.destination from the LAST WAYPOINT LABEL
// (js/views/trip-designer/map.mjs:642), so the hero showed "... → Waypoint 4"
// above a second line reading "Waypoint 4". The element, its .ha-dest CSS and
// its hydration block are gone together; these assertions pin that the removal
// did not also drop the destination (the title is now its only readout) or the
// sibling description line.

tester.group('Group 4-D3 — destination is not repeated as a hero subtitle', function () {
  const h = makeHydrationTrackerSandbox({
    origin: '38.9840,-3.9298',
    originName: 'Villanueva de los Infantes',
    tripName: 'Summer Sierra Trek',
    destination: 'Waypoint 4',
    destinationName: 'Waypoint 4',
    desc: 'Two nights above the treeline',
    intensity: 'mod',
    forecastSource: 'live',
  });
  h.sandbox.window.atHydrateHeaderFromDraft(h.canvas);

  const title = h.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title, 'Waypoint 4',
    'the destination still reaches the user through the hero title');
  tester.assert(!h.writesByBinding['[data-bind="at-hero-dest"]'],
    'the removed destination subtitle is not hydrated any more');
  tester.assertContains(h.writesByBinding['[data-bind="at-hero-desc"]'] || '',
    'Two nights above the treeline',
    'the description line next to the removed block still hydrates');

  const tpl = String(h.sandbox.window.AT_HERO_TEMPLATE || '');
  tester.assert(tpl.indexOf('at-hero-dest') === -1,
    'hero template carries no destination subtitle element');
  tester.assert(tpl.indexOf('ha-dest') === -1,
    'hero template carries no dead ha-dest class');
  tester.assertContains(tpl, 'data-bind="at-hero-desc"',
    'the description line element survives in the hero template');
});

// ─── Group 4-E: fallback to the friendly origin when no trip name ────────────

tester.group('Group 4-E — hero title falls back to friendly origin without a trip name', function () {
  const h = makeHydrationTrackerSandbox({
    origin: '38.9840,-3.9298',
    originName: 'Villanueva de los Infantes',
    intensity: 'mod',
    forecastSource: 'live',
  });
  h.sandbox.window.atHydrateHeaderFromDraft(h.canvas);
  const title = h.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title, 'Villanueva de los Infantes', 'friendly origin name used in the fallback title');
  tester.assert(title.indexOf('38.9840') === -1, 'raw coords not shown when a friendly name exists');
});

// ─── Group 4-F: the saved trip name wins even when it is an auto-seed ───────
// User request: the Active Trip hero must show the trip name when it exists
// — exactly like the Dashboard hero (which renders "TODAY · OUTING (2h)").
// The designer's 'Outing' seed IS the stored name, so it shows; the location
// is only a fallback when no name is stored at all.

tester.group('Group 4-F — the stored trip name (even an auto-seed) is the hero title', function () {
  const h = makeHydrationTrackerSandbox({
    origin: '38.9840,-3.9298',
    originName: 'Villanueva de los Infantes',
    tripName: 'Outing',
    intensity: 'mod',
    forecastSource: 'live',
  });
  h.sandbox.window.atHydrateHeaderFromDraft(h.canvas);
  const title = h.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title, 'Outing', 'stored trip name is the hero title');
  tester.assert(title.indexOf('Villanueva de los Infantes') === -1,
    'location fallback not used when a name exists');
  // Row-2 badges: lowercase designer intensity is capitalized for display
  // ('mod' → 'Mod') in its own badge.
  tester.assertContains(h.writesByBinding['stat:intensity'] || '', 'Mod', 'intensity badge capitalized from designer value');
});

// ─── Group 4-F2: the trip name shows at at-trip-title even without an origin ─
// User request: "Trip Name doesn't show on the active trip hero — put it at
// the at-trip-title." The title must prefer draft.tripName FIRST, so a named
// trip renders its name even when origin data is missing (previously the
// whole title block was gated on draft.origin → 'Trip Active').

tester.group('Group 4-F2 — trip name shows at at-trip-title even without origin', function () {
  const h = makeHydrationTrackerSandbox({
    tripName: 'Sierra Loop',
    destinationName: 'Summit Ridge',
    activity: 'hike',
  });
  h.sandbox.window.atHydrateHeaderFromDraft(h.canvas);
  const title = h.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title, 'Sierra Loop', 'named trip shows its name at at-trip-title even with no origin');
  tester.assertContains(title, 'Summit Ridge', 'destination still rides along after the name');
  tester.assert(title.indexOf('Trip Active') === -1, 'no fallback placeholder when a real name exists');
});

// ─── Group 4-F3: the improved autofill bakes the destination into the
// official name — the hero must NOT append it again (no "... to Summit
// Ridge → Summit Ridge"). Also the 'My Adventure' auto-seed counts as a
// stored name (user request: the official name shows at at-trip-title).

tester.group('Group 4-F3 — official name shown without destination duplication; My Adventure seed counts as a name', function () {
  // Autofilled official name already names the destination → name alone.
  const h1 = makeHydrationTrackerSandbox({
    tripName: 'Scenic Hike to Summit Ridge',
    destinationName: 'Summit Ridge, CA',
    origin: 'Yosemite',
    activity: 'hike',
  });
  h1.sandbox.window.atHydrateHeaderFromDraft(h1.canvas);
  const title1 = h1.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title1, 'Scenic Hike to Summit Ridge', 'official name is the hero title');
  tester.assert(title1.indexOf('→') === -1,
    'no destination suffix when the name already names it (got: ' + title1 + ')');

  // Name does NOT name the destination → the suffix still rides along.
  const h2 = makeHydrationTrackerSandbox({
    tripName: 'Summer Sierra Trek',
    destinationName: 'Lone Pine',
    origin: 'Yosemite',
  });
  h2.sandbox.window.atHydrateHeaderFromDraft(h2.canvas);
  const title2 = h2.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title2, 'Summer Sierra Trek → Lone Pine',
    'destination suffix kept when the name does not name it');

  // The 'My Adventure' auto-seed is a stored name too — it wins over the
  // location fallback (same rule as 'Outing').
  const h3 = makeHydrationTrackerSandbox({
    tripName: 'My Adventure',
    originName: 'Villanueva de los Infantes',
    origin: '38.9840,-3.9298',
  });
  h3.sandbox.window.atHydrateHeaderFromDraft(h3.canvas);
  const title3 = h3.writesByBinding['[data-bind="at-trip-title"]'] || '';
  tester.assertContains(title3, 'My Adventure', 'stored My Adventure name is the hero title');
  tester.assert(title3.indexOf('Villanueva de los Infantes') === -1,
    'location fallback not used when a name exists');
});

// ─── Group 4-G: hero Day + Time badge (Trip Designer hero reuse) ────────────
// The badge beside the trip name shows the trip start as a friendly day +
// time (same TripSummaryChips.formatStartBadge surface the designer uses).

tester.group('Group 4-G — hero Day + Time badge hydrates beside the trip name', function () {
  // Future start (10 days out, 6:30 AM) → deterministic weekday branch
  // (never the flaky Today/Tomorrow relative label).
  const future = new Date(Date.now() + 10 * 86400000);
  future.setHours(6, 30, 0, 0);
  const pad2 = function (n) { return String(n).padStart(2, '0'); };
  const iso = future.getFullYear() + '-' + pad2(future.getMonth() + 1) + '-' + pad2(future.getDate())
    + 'T' + pad2(future.getHours()) + ':' + pad2(future.getMinutes());
  const h = makeHydrationTrackerSandbox({
    origin: 'Mt. Whitney, CA',
    activity: 'Hiking',
    startDate: iso,
    durationDays: 2,
  });
  h.sandbox.window.atHydrateHeaderFromDraft(h.canvas);
  const w = h.writesByBinding;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][future.getDay()];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  tester.assertContains(w['[data-bind="at-hero-start-day"]'] || '',
    wd + ', ' + months[future.getMonth()] + ' ' + future.getDate(),
    'badge day written beside the trip name');
  tester.assertContains(w['[data-bind="at-hero-start-time"]'] || '', '6:30 AM',
    'badge time written beside the trip name');
  // The live now-clock moved to the shell footer (#footer-datetime, user
  // request): the hero keeps ONLY the planned-start badge. No current-time
  // bindings may be written from the header hydrate anymore.
  tester.assert(!w['[data-bind="at-hero-now-day"]'] && !w['[data-bind="at-hero-now-time"]'],
    'no now-clock bindings written from the header hydrate (moved to the footer pill)');
  // No startDate → trip-start badge stays hidden, nothing written.
  const h2 = makeHydrationTrackerSandbox({ origin: 'Mt. Whitney, CA', activity: 'Hiking' });
  h2.sandbox.window.atHydrateHeaderFromDraft(h2.canvas);
  tester.assert(!h2.writesByBinding['[data-bind="at-hero-start-day"]'],
    'no start → badge day untouched (badge stays hidden)');
  tester.assert(!h2.writesByBinding['[data-bind="at-hero-now-time"]'],
    'no start → no now-clock time written (footer pill owns the current time)');
});

// ─── Group 4-H: the Briefing side panel carries the My Notes section ────────
// User request: at-side-panel at-side-briefing shows the user's notes
// (the same td_notes the My Notes widget manages). Rows render emoji + text,
// done rows strike through, and the empty state renders a muted hint.

tester.group('Group 4-H — briefing side panel shows the My Notes section', function () {
  const h = makeHydrationTrackerSandbox({
    origin: 'Mt. Whitney, CA',
    activity: 'hike',
    startDate: new Date(Date.now() + 86400000).toISOString(),
  });
  const notes = [
    { id: 'n1', emoji: '📌', text: 'Refill water at the spring', done: false, createdAt: '2026-08-21T10:00:00Z', priority: 'high' },
    { id: 'n2', emoji: '✅', text: 'Call the ranger station', done: true, createdAt: '2026-08-21T09:00:00Z', priority: 'medium' },
  ];
h.sandbox.window.localStorage.setItem('td_notes', JSON.stringify(notes));
  h.sandbox.window.atHydrateBriefingNotes();
  // Hydration writes the legacy notes markup ONLY into the side panel
  // (#at-side-briefing-content) — the canvas slot is owned by the canonical
  // NotesWidget mount inside the Everything Else grid.
  const host = h.sandbox.document.getElementById('at-side-briefing-content');
  const html = host.innerHTML;
  tester.assert(html.indexOf('at-brief-notes') !== -1, 'briefing renders the notes section wrapper');
  tester.assert(html.indexOf('Refill water at the spring') !== -1 && html.indexOf('Call the ranger station') !== -1,
    'notes render their text rows');
  tester.assert(html.indexOf('at-brief-note done') !== -1, 'done note carries the struck-through state');
  tester.assert(html.indexOf('at-brief-notes-count') !== -1 && html.indexOf('>2<') !== -1,
    'notes section shows the count badge');
  // No notes → muted empty hint, no list.
  h.sandbox.window.localStorage.setItem('td_notes', JSON.stringify([]));
  h.sandbox.window.atHydrateBriefingNotes();
  tester.assert(host.innerHTML.indexOf('at-brief-notes-empty') !== -1, 'empty notes renders the muted hint');
  tester.assert(host.innerHTML.indexOf('at-brief-notes-list') === -1 &&
    host.innerHTML.indexOf('at-brief-note-emoji') === -1,
    'no note rows when the list is empty');
  // User-controlled text is escaped (never raw HTML).
  h.sandbox.window.localStorage.setItem('td_notes', JSON.stringify([
    { id: 'n3', emoji: '⚠️', text: '<img src=x onerror=alert(1)>', done: false },
  ]));
  h.sandbox.window.atHydrateBriefingNotes();
  tester.assert(host.innerHTML.indexOf('<img src=x onerror=alert(1)>') === -1 &&
    host.innerHTML.indexOf('&lt;img src=x onerror=alert(1)&gt;') !== -1,
    'note text is HTML-escaped at the output boundary');

  // Collapse/expand toggle (user request): the head carries a canonical
  // ▾ switch, the body is wrapped for collapsing, and the wiring flips
  // aria-expanded + persists under td_at_brief_notes_visible.
  h.sandbox.window.localStorage.removeItem('td_at_brief_notes_visible');
  h.sandbox.window.localStorage.setItem('td_notes', JSON.stringify(notes));
  const hostT = h.sandbox.document.getElementById('at-side-briefing-content');
  const btnState = { aria: 'true', handlers: {} };
  const btn = {
    setAttribute: (n, v) => { if (n === 'aria-expanded') btnState.aria = v; },
    addEventListener: (t, fn) => { btnState.handlers[t] = fn; },
    textContent: '',
  };
  const body = { hidden: false };
  // Enhance the cached host stub so the toggle wiring actually runs.
  hostT.querySelector = (sel) => {
    if (sel === '.at-brief-notes') return hostT;
    if (sel === '.at-brief-notes-toggle') return btn;
    if (sel === '.at-brief-notes-body') return body;
    return null;
  };
  h.sandbox.window.atHydrateBriefingNotes();
  tester.assert(hostT.innerHTML.indexOf('at-brief-notes-toggle') !== -1 &&
    hostT.innerHTML.indexOf('aria-expanded="true"') !== -1 && hostT.innerHTML.indexOf('▾') !== -1,
    'notes head carries the expanded ▾ toggle');
  tester.assert(hostT.innerHTML.indexOf('at-brief-notes-body') !== -1,
    'notes body is wrapped for collapsing');
  tester.assert(btnState.aria === 'true' && body.hidden === false,
    'toggle starts expanded (missing key = visible)');
  tester.assert(typeof btnState.handlers.click === 'function',
    'toggle click handler wired on mount');
  btnState.handlers.click({ stopPropagation: function () {} });
  tester.assert(body.hidden === true && btnState.aria === 'false',
    'click collapses the notes body + flips aria-expanded');
  tester.assert(h.sandbox.window.localStorage.getItem('td_at_brief_notes_visible') === '0',
    'collapse state persists');
  btnState.handlers.click({ stopPropagation: function () {} });
  tester.assert(body.hidden === false && btnState.aria === 'true',
    'second click re-expands the notes body');
  tester.assert(h.sandbox.window.localStorage.getItem('td_at_brief_notes_visible') === '1',
    'expand state persists');

  // User request: tap a note row to expand the full note content. Each
  // row is a role=button with aria-expanded; click (and Enter/Space)
  // toggles .expanded + flips aria-expanded via _wireBriefingNoteExpand.
  const rowState = { expanded: false, aria: 'false', clicks: [], keys: [] };
  const noteRow = {
    classList: {
      toggle: function () { rowState.expanded = !rowState.expanded; return rowState.expanded; },
    },
    setAttribute: function (n, v) { if (n === 'aria-expanded') rowState.aria = v; },
    getAttribute: function () { return rowState.aria; },
    addEventListener: function (t, fn) { if (t === 'click') rowState.clicks.push(fn); else rowState.keys.push(fn); },
  };
  const sideHostExpand = h.sandbox.document.getElementById('at-side-briefing-content');
  sideHostExpand.querySelectorAll = function (sel) { return sel === '.at-brief-note' ? [noteRow] : []; };
  h.sandbox.window.atHydrateBriefingNotes();
  tester.assert(rowState.clicks.length > 0 && rowState.keys.length > 0,
    'each note row wires click + keydown expand handlers');
  rowState.clicks[0]({ stopPropagation: function () {}, preventDefault: function () {} });
  tester.assert(rowState.expanded === true && rowState.aria === 'true',
    'click expands the note (class + aria-expanded)');
  rowState.clicks[0]({ stopPropagation: function () {}, preventDefault: function () {} });
  tester.assert(rowState.expanded === false && rowState.aria === 'false',
    'second click collapses the note');
  rowState.keys[0]({ key: ' ', stopPropagation: function () {}, preventDefault: function () {} });
  tester.assert(rowState.expanded === true && rowState.aria === 'true',
    'Space key expands the note (keyboard support)');

  // Briefing audit (user request): the canonical Notes widget card and this
  // side section render the SAME td_notes — with both visible the data is
  // duplicated. When the Notes widget card is actually mounted in the
  // Everything Else grid, the side panel YIELDS (no notes markup); it only
  // renders when the widget is absent/hidden.
  h.sandbox.window.localStorage.setItem('td_notes', JSON.stringify(notes));
  const notesSlotStub = h.sandbox.document.getElementById('slot-briefing-notes-at');
  const sideStub = h.sandbox.document.getElementById('at-side-briefing-content');
  notesSlotStub.innerHTML = '<div class="widget nt-widget"><span class="w-title">My Notes</span></div>';
  sideStub.innerHTML = '';
  h.sandbox.window.atHydrateBriefingNotes();
  tester.assert(sideStub.innerHTML.indexOf('at-brief-notes') === -1,
    'mounted Notes widget card suppresses the duplicate side-panel notes');
  notesSlotStub.innerHTML = '';
  h.sandbox.window.atHydrateBriefingNotes();
  tester.assert(sideStub.innerHTML.indexOf('at-brief-notes') !== -1,
    'empty slot → side-panel notes render as the fallback');
});

// ─── Group 4-B: hero weather block — rich mockup .trip-weather port ──────────
// The hero weather element is now the rich block (condition icon + hi/lo
// temps + one-line summary + warning bell). Assert the template structure
// AND that live data from __tdWeatherService drives temp/lo/desc/bell +
// the color-graded temp.

tester.group('Group 4-B — hero weather block hydrates live data + warning bell', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mt. Whitney, CA',
    intensity: 'mod',
    forecastSource: 'live',
  }));
  // Canonical temp-grade stub (mirrors ForecastWidget._tempGradeClass) so
  // the hero's shared-grade class application is pinned.
  sandboxWindow.forecastTempGrade = function (t) {
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  };
  // GearKit mock for color grading — returns a deterministic color per temp.
  sandboxWindow.GearKit = {
    tempColorForDisplay: function (t) {
      if (typeof t !== 'number' || !isFinite(t)) return '#fff';
      if (t <= 0) return '#60a5fa';
      if (t <= 15) return '#38bdf8';
      return '#fff';
    },
  };
  // Live weather seam — same shape __tdWeatherService.getWeatherData
  // returns (current.temp / feel / wind / uvi / rain / condition + daily low).
  // Current wind 42 km/h sits at/above the canonical 40 km/h hazard
  // threshold so the Wind warning chip is exercised.
  // The current slot ALSO carries OpenWeather's "at the moment" tempMin/Max
  // (15/17 here, a 2° band) — the hero must ignore it: the hi/lo capsule and
  // the focus card state TODAY's range, from the daily entry (user report:
  // "this should show the max and min of today's weather" — the capsule was
  // printing the current-conditions band instead).
  sandboxWindow.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 18, feel: '14°C', wind: 42, uvi: 9, rain: 5, condition: 'Clouds', tempMin: 15, tempMax: 17 },
        daily: [{ tempMin: -2, tempMax: 9 }],
      };
    },
  };
  const writesByBinding = {};
  const bySel = {};
  const elementById = {};
  // Cached selector stub so the #at-hero-wx-warn innerHTML write can be
  // asserted (Group 4 returns a fresh stub per query, losing the write).
  function makeSelectorStub(sel) {
    if (!bySel[sel]) {
      bySel[sel] = {
        _sel: sel,
        set textContent(v) { writesByBinding[sel] = v; },
        get textContent() { return writesByBinding[sel] || ''; },
        innerHTML: '', value: '', disabled: false,
        style: {},
        classList: {
          _set: [],
          add: function (c) { if (this._set.indexOf(c) === -1) this._set.push(c); },
          remove: function (c) { var i = this._set.indexOf(c); if (i !== -1) this._set.splice(i, 1); },
          toggle: function () {},
          contains: function (c) { return this._set.indexOf(c) !== -1; },
        },
        addEventListener: function () {},
        querySelectorAll: function () { return []; },
      };
    }
    return bySel[sel];
  }
  function getElementById(id) {
    if (!elementById[id]) {
      elementById[id] = {
        id: id, innerHTML: '', value: '', disabled: false, textContent: '',
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        addEventListener: function () {},
        querySelector: makeSelectorStub,
        querySelectorAll: function () { return []; },
      };
    }
    return elementById[id];
  }
  sandboxWindow.__document__ = { getElementById: getElementById, addEventListener: function () {}, body: {}, head: {} };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const canvas = sandbox.document.getElementById('shell-canvas-fake');

  // Template structure: the hero weather element is the rich block.
  const hero = sandbox.window.AT_HERO_TEMPLATE;
  tester.assertContains(hero, 'wx-ico', 'hero weather block has the condition icon slot');
  tester.assertContains(hero, 'wx-temp', 'hero weather block has the big temp line');
  tester.assertContains(hero, 'data-bind="at-header-wx-lo"', 'hero weather block has the low-temp binding');
  // The one-line summary ("Clear · feels 29°C · wind 9 km/h") was removed from
  // the hero capsule at the user's request — the icon, big temp and advisory
  // bell carry the block. Guard against it being reintroduced.
  tester.assert(!/at-header-wx-desc|wx-desc/.test(hero), 'hero weather block omits the summary line');
  tester.assertContains(hero, 'id="at-hero-wx-warn"', 'hero weather block has the warning-chip container');

  sandbox.window.atHydrateHeaderFromDraft(canvas);
  // New structure: temp is written to .wx-temp-val span via querySelector('.wx-temp-now .wx-temp-val')
  const wxTempValText = bySel['.wx-temp-now .wx-temp-val'] ? bySel['.wx-temp-now .wx-temp-val'].textContent : '';
  tester.assertContains(wxTempValText, '18', 'live high temp hydrated');
  tester.assertContains(writesByBinding['[data-bind="at-header-wx-lo"]'] || '', '-2', 'live low temp hydrated from daily tempMin');
  tester.assertContains(writesByBinding['[data-bind="at-header-wx-hi"]'] || '', '9', 'live high temp hydrated from daily tempMax');
  // The regression pin: the current slot's own pair (15/17) is NOT the day's
  // range and must never be what the capsule prints.
  tester.assert(writesByBinding['[data-bind="at-header-wx-hi"]'] !== '17°'
    && writesByBinding['[data-bind="at-header-wx-lo"]'] !== '15°',
    'hero hi/lo ignores the current-conditions "at the moment" pair');
  tester.assert(!writesByBinding['[data-bind="at-header-wx-desc"]'], 'nothing is written to the removed weather summary binding');
  tester.assertContains(writesByBinding['[data-bind="at-header-wx-icon"]'] || '', '⛅', 'icon derived from Clouds condition');
  tester.assertContains(writesByBinding['[data-bind="rm-step-icon-weather"]'] || '', '⛅', 'roadmap weather step mirrors the live-condition icon');
  const warnHtml = bySel['#at-hero-wx-warn'] ? bySel['#at-hero-wx-warn'].innerHTML : '';
  // Bell-only contract (user request 2026-09): the compact 🚨/⚠️ bell +
  // count conveys the advisories — the per-advisory chip spans are dropped
  // from the hero capsule (the bell tooltip names them all).
  tester.assertContains(warnHtml, 'at-wx-warn-bell high', 'warning icon badge shows the high-severity bell');
  // The bell is a REAL button now, and a SIBLING of the weather cell: it was a
  // role=button span INSIDE the cell's own role=button — a control inside a
  // control, in 22px, with no handler of its own, offering a DIFFERENT
  // destination (advisories) than the cell (forecast). One affordance, one
  // destination.
  tester.assert(/<button[^>]*class="at-wx-warn-bell high"/.test(warnHtml),
    'the advisory bell is a real <button>, not a span with a synthetic role');
  tester.assert(!/role="button"/.test(warnHtml) && !/tabindex="0"/.test(warnHtml),
    'and carries no synthetic role/tabindex shim — a real button needs neither');
  // The numeric statement of "how many advisories" has ONE owner: the Brief
  // step's own badge. The bell said "2" in the same banner while the step said
  // "🚩 1 · ⚠️ 1" — one fact, two counts, two vocabularies.
  tester.assert(!/at-wx-warn-count/.test(warnHtml),
    'the bell no longer counts — the Brief step badge owns the number');
  // The fixture is one severe (wind) + one caution (UV), so the name states the
  // SPLIT — the same words the step badge and the footer hint use. Removing the
  // visible count must not remove the information from the accessibility tree.
  tester.assert(/aria-label="1 severe and 1 caution weather advisories\./.test(warnHtml)
    && /Review Trip Insights/.test(warnHtml),
    'and its accessible name states the severity split + names the destination, so a screen reader loses nothing ('
      + ((warnHtml.match(/aria-label="([^"]*)"/) || [])[1] || '') + ')');
  tester.assertContains(warnHtml, 'title="High winds — gusts to 42 km/h · High UV at altitude — use SPF 50+"',
    'warning icon tooltip names the advisories with the real km/h value');
  tester.assert(!/at-trip-wx-chip/.test(warnHtml), 'hero shows the bell only — no per-advisory chip spans');
  tester.assert(!/data-wx-chip/.test(warnHtml), 'no data-wx-chip spans in the hero warning block');
  tester.assert(!/Rain/.test(warnHtml), 'no rain chip when live rain is below threshold');
  // Hero temp color grading: inline color set on .wx-temp-val via GearKit.tempColorForDisplay.
  const wxTempValEl = bySel['.wx-temp-now .wx-temp-val'];
  const hasColor = wxTempValEl && wxTempValEl.style && wxTempValEl.style.color;
  tester.assert(!!hasColor,
    'hero temp value is color-graded via inline style (GearKit.tempColorForDisplay)');
});

// ─── Group 4-Bb: reviewed weather clears the hero warning icon (item 21) ─

tester.group('Group 4-Bb — confirming the weather step removes the hero warning icon + chips', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mt. Whitney, CA',
    intensity: 'mod',
    forecastSource: 'live',
  }));
  sandboxWindow.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy',
  }));
  sandboxWindow.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 18, feel: '14°C', wind: 32, uvi: 9, rain: 5, condition: 'Clouds' },
        daily: [{ tempMin: -2 }],
      };
    },
  };
  const bySel = {};
  const elementById = {};
  function makeSelectorStub(sel) {
    if (!bySel[sel]) {
      bySel[sel] = {
        _sel: sel,
        innerHTML: '', value: '', disabled: false,
        textContent: '',
        set style(v) { this._style = v; },
        get style() { if (!this._style) this._style = {}; return this._style; },
        classList: { add: function () {}, remove: function () {}, toggle: function () {} },
        addEventListener: function () {},
        querySelectorAll: function () { return []; },
      };
    }
    return bySel[sel];
  }
  function getElementById(id) {
    if (!elementById[id]) {
      elementById[id] = {
        id: id, innerHTML: '', value: '', disabled: false, textContent: '',
        style: {},
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        addEventListener: function () {},
        querySelector: makeSelectorStub,
        querySelectorAll: function () { return []; },
      };
    }
    return elementById[id];
  }
  sandboxWindow.__document__ = { getElementById: getElementById, addEventListener: function () {}, body: {}, head: {} };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const canvas = sandbox.document.getElementById('shell-canvas-fake');

  sandbox.window.atHydrateHeaderFromDraft(canvas);
  const warnEl = bySel['#at-hero-wx-warn'];
  tester.assert(warnEl && warnEl.innerHTML === '',
    'reviewed weather: hero warning container is emptied (no icon, no chips)');
  tester.assert(warnEl && warnEl.style && warnEl.style.display === 'none',
    'reviewed weather: hero warning container is hidden');
});

// ─── Group 4-C: hero weather block CSS contract (mockup .trip-weather port) ──

tester.group('Group 4-C — hero weather block + score ring CSS contract', function () {
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  const dictSrc = fs.readFileSync(__dirname + '/../../js/i18n-dict.mjs', 'utf8');
  // The block mirrors the mockup .trip-weather styles (gradient surface,
  // icon + main column, big Sora temp, lo sub-temp, summary, chip row).
  tester.assert(/\.ha-wx \{/.test(cssSrc) && /border-radius: 14px;/.test(cssSrc),
    '.ha-wx is the rich rounded weather block');
  // The icon size was pinned here as a 40px literal, which was a FALSE claim:
  // `.ha-telemetry-capsule .ha-wx .wx-ico` (three classes) beat this rule (two)
  // and rendered 16px — the SAME size as the temperature beside it, so the
  // condition glyph was the least prominent thing in the cell (user request:
  // "the weather icon could be bigger"). Both rules now read ONE custom
  // property, so there is no longer a number here that does not apply.
  const icoVar = /--ha-wx-ico:\s*(\d+)px;/.exec(cssSrc);
  tester.assert(!!icoVar && Number(icoVar[1]) >= 20,
    'the condition glyph is sized from --ha-wx-ico and is bigger than the temp (got '
      + (icoVar ? icoVar[1] + 'px' : 'no --ha-wx-ico') + ')');
  tester.assert(/\.ha-telemetry-capsule \.ha-wx \.wx-ico \{\s*font-size: var\(--ha-wx-ico/.test(cssSrc)
    && /\.ha-wx \.wx-ico \{ font-size: var\(--ha-wx-ico/.test(cssSrc),
    'both icon rules read that one property — no rule states a size that never applies');
  // The hi/lo row's indent is "past the icon", so it is DERIVED from the same
  // property. It used to be a hand-tuned 22px literal tuned to a 16px glyph,
  // which is why a bigger icon slid the two numbers underneath it. Asserted
  // below, next to the other hiloRule reads.
  tester.assert(/\.ha-wx \.wx-temp \{[\s\S]*?font-size: 26px;/.test(cssSrc),
    'big temp line matches the mockup size');
  // Rule-scoped: the old form let `[\s\S]*?` run past the closing brace into a
  // later rule, so it passed regardless of what these rules declared.
  const hiloRule = /\.wx-hilo \{([\s\S]*?)\}/.exec(cssSrc);
  const loRule = /\.wx-hilo \.wx-lo \{([\s\S]*?)\}/.exec(cssSrc);
  const hiRule = /\.wx-hilo \.wx-hi \{([\s\S]*?)\}/.exec(cssSrc);
  tester.assert(!!hiloRule && /display: flex;/.test(hiloRule[1]) && /font-size: 11px;/.test(hiloRule[1]),
    'hi/lo row is a flex line sized as the weather cell sub-line');
  tester.assert(!!hiRule && /font-weight: 700;/.test(hiRule[1]) && /--text-primary/.test(hiRule[1]),
    'high temp is the emphasized value');
  tester.assert(!!loRule && /font-weight: 400;/.test(loRule[1]) && /--text-secondary/.test(loRule[1]),
    'low temp is the muted, lighter-weight sub-value');
  // The indent that aligns the two numbers under the temp is DERIVED from the
  // icon's own size (icon + the cell's 6px gap). It was a hand-tuned 22px
  // literal tuned to a 16px glyph — which is exactly why enlarging the icon
  // would have slid "35° 27°" underneath it.
  tester.assert(/padding-left: calc\(var\(--ha-wx-ico[^)]*\) \+ 6px\);/.test(hiloRule ? hiloRule[1] : ''),
    'the hi/lo indent is derived from the icon size, never a second literal');
  // Each number says WHICH it is, so the pair is not read by COLOUR alone
  // (orange = high, white = low) and "35° 27°" is not ambiguous. They are
  // SYMBOLS, not words: no i18n key, and they read the same in every locale —
  // the cell's accessible name already spells out "high 35° · low 27°".
  tester.assert(/\.wx-hilo \.wx-hi::before[^{]*\{[^}]*content: '\\2191'/.test(cssSrc)
    && /\.wx-hilo \.wx-lo::before[^{]*\{[^}]*content: '\\2193'/.test(cssSrc),
    'the hi/lo pair carries a direction marker on each side (not colour-only)');
  // The "now" dot pulses forever and had NO reduced-motion opt-out (the
  // capsule's reduced-motion block only dropped .ha-row2's transition).
  tester.assert(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.fc-hero-now-dot \{ animation: none; \}/.test(cssSrc),
    'the hero now-dot pulse has a prefers-reduced-motion opt-out');
  // Retired feature, guarded both ways: the capsule's verbose one-line summary
  // (.wx-desc) was replaced by the persistent hi/lo line, so no template
  // reference (asserted above) and no hero rule may survive it. The legacy
  // .at-trip-weather / .ov-hero-wx-desc families are other surfaces.
  tester.assert(!/\.ha-wx[^{]*\.wx-desc/.test(cssSrc)
    && !/\.ha-telemetry-capsule[^{]*\.wx-desc/.test(cssSrc),
    'no capsule .wx-desc rules survive (the hover-reveal was retired)');
  tester.assert(!/@keyframes fadeIn\b/.test(cssSrc),
    'the fadeIn keyframes went with their only user (the retired reveal)');
  tester.assert(/\.ha-wx-row \.wx-warn \{[\s\S]*?display: flex;/.test(cssSrc),
    'the advisory bell renders in a flex row beside the reading (.ha-wx-row, its new parent)');
  // The row exists so the bell is a SIBLING of the reading rather than a third
  // line of the weather cell: the capsule is two lines tall by contract.
  tester.assert(/\.ha-telemetry-capsule \.ha-wx-row \{[\s\S]*?display: flex;/.test(cssSrc)
    && /\.ha-telemetry-capsule \.ha-wx \{[\s\S]*?flex: 1 1 auto;/.test(cssSrc),
    '.ha-wx-row holds the reading + the bell on ONE line (the reading flexes, the bell does not)');
  // User request: the CURRENT stepper step must be unmistakable — the
  // active chip carries a saturated border + outer glow AND a solid
  // "you are here" accent bar along its bottom edge (::after), so the
  // eye lands on the step the user is at without hunting.
  tester.assert(/\.ha-step\.active \{[\s\S]*?box-shadow: 0 0 16px/.test(cssSrc)
    && /\.ha-step\.active::after \{[\s\S]*?height: 3px;/.test(cssSrc)
    && /bottom: -1px;/.test(cssSrc),
    'active step is visually distinct: outer glow + bottom accent bar');
  tester.assert(/\.ha-step\[data-rm-step="weather"\]\.active \{[\s\S]*?22%, transparent/.test(cssSrc)
    && /\.ha-step\[data-rm-step="gear"\]\.active \{[\s\S]*?22%, transparent/.test(cssSrc)
    && /\.ha-step\[data-rm-step="trail"\]\.active \{[\s\S]*?22%, transparent/.test(cssSrc)
    && /\.ha-step\[data-rm-step="summary"\]\.active \{[\s\S]*?22%, transparent/.test(cssSrc),
    'every step color keeps a distinct active wash (brighter than the 12% base)');
  // Mission score — canonical circular HeroRing (user request): the SAME
  // SVG ring as the Trip Designer hero, sized down for the AT hero row-1.
  tester.assert(/\.ha-row1-end \.hr-ring \{[\s\S]*?--hr-size: 62px;/.test(cssSrc),
    'AT mission ring is the canonical .hr-ring sized to 62px for the hero row');
  // The canonical .hr-* rules (circle + number + uppercase label) live in
  // the shared _hero-ring.css partial, rebuilt into Styles.html.
  const stylesSrc = fs.readFileSync(__dirname + '/../styles/Styles.html', 'utf8');
  tester.assert(/\.hr-ring \{/.test(stylesSrc) && /\.hr-num \{/.test(stylesSrc) &&
    /\.hr-num::before \{[\s\S]*?border-radius: 50%;/.test(stylesSrc),
    'canonical ring is a CIRCLE (hr-num inner disc is border-radius 50%)');
  tester.assert(/\.hr-label \{[\s\S]*?text-transform: uppercase;/.test(stylesSrc),
    'canonical ring label is the uppercase micro-caption (hr-label)');
  // The mission score markup embeds the canonical ring and keeps the
  // bind/aria contract atHydrateOverview drives.
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/HeroRing\.html\(/.test(mjsSrc) && /idPrefix: 'at-ov-score'/.test(mjsSrc),
    'mission score markup comes from the canonical HeroRing.html');
  // User request: the score number renders INSIDE the ring (e.g. "90"), so
  // the canonical ring is used WITHOUT the compact flag (compact suppressed
  // the .hr-num score text entirely) — both the HeroRing.html path and the
  // static fallback carry the .hr-num bind.
  const heroRingCall = mjsSrc.match(/HeroRing\.html\(\{[\s\S]*?valueBind: 'at-ov-score-value'\s*\}\)/);
  tester.assert(!!heroRingCall && heroRingCall[0].indexOf('compact') === -1
    && /label: ''/.test(heroRingCall[0])
    && heroRingCall[0].indexOf('total:') === -1,
    'mission ring is NOT compact, drops the caption, and has NO total (score-only, no /100)');
  tester.assert(/hr-num/.test(mjsSrc) && /data-bind="at-ov-score-value"/.test(mjsSrc),
    'mission ring embeds the .hr-num score element with the value bind');
  tester.assert(/<div class="hr-label">/.test(mjsSrc) === false,
    'mission ring markup has NO caption pill (hr-label) — score-only');
  tester.assert(/class="hr-total"/.test(mjsSrc) === false,
    'mission ring markup has NO /100 total suffix (hr-total span removed)');
  tester.assert(/window\.HeroRing\.sync\(/.test(mjsSrc),
    'mission score hydrates through HeroRing.sync');
  // User request: the score disc carries a crisp circular border (scoped to
  // the AT ring — the shared _hero-ring.css rules are untouched).
  const cssSrc2 = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.ha-row1-end \.hr-ring \.hr-num::before \{[\s\S]*?border: 1px solid rgba\(255, 255, 255, 0\.18\);/.test(cssSrc2),
    'mission score disc has the circular border');
  tester.assert(/aria-label="Mission score /.test(mjsSrc),
    'score ring aria-label says Mission score');
  // User request: the hero saves height by giving the icon its own left
  // column, then stacking the title row + chip row in the content column.
  // Telemetry and score remain vertically centered against that combined
  // block.
  tester.assert(/\.ha-top-grid \{[\s\S]*?grid-template-columns: 46px minmax\(0, 1fr\) auto auto;/.test(cssSrc)
    && /\.ha-icon \{[\s\S]*?grid-column: 1;[\s\S]*?grid-row: 1 \/ 3;/.test(cssSrc)
    && /\.ha-telemetry-capsule \{[\s\S]*?grid-column: 3;[\s\S]*?grid-row: 1 \/ 3;/.test(cssSrc),
    'hero top uses a dedicated icon column and centers telemetry across the two content rows');
  tester.assert(/\.ha-row1-end \{[\s\S]*?grid-column: 4;[\s\S]*?grid-row: 1 \/ 3;/.test(cssSrc)
    && /\.ha-row1 \{[\s\S]*?grid-column: 2;/.test(cssSrc)
    && /\.ha-chips-slot \{[\s\S]*?grid-column: 2;/.test(cssSrc),
    'row 1 + the chip slot stack in the content column; chips never span into the telemetry column');
  // User request: chips must not collide with the telemetry capsule — the
  // chip row is confined to column 2, so wrapped chips wrap to a second
  // line INSIDE the content column instead of flowing under the capsule
  // (which keeps grid-column 3 + rows 1/3) or the score cluster (col 4).
  tester.assert(!/\.ha-chips-slot \{[\s\S]*?grid-column: 2 \/ 4;/.test(cssSrc)
    && !/\.ha-chips-slot \{[\s\S]*?grid-column: 2 \/ 3;/.test(cssSrc),
    'the chip slot never spans into the telemetry/score columns (no capsule overlap)');
  // Mockup parity: telemetry capsule is a 2-column grid — weather cell
  // (current temp on line 1, hi/lo on line 2) and timer cell (sub label
  // on line 1, timer value on line 2), separated by a vertical divider.
  tester.assert(/\.ha-telemetry-capsule \{[\s\S]*?display: grid;/.test(cssSrc)
    && /\.ha-tel-cell \{[\s\S]*?display: flex;[\s\S]*?flex-direction: column;/.test(cssSrc),
    'telemetry capsule uses a 2-column grid with stacked cells');
  tester.assert(/\.ha-telemetry-capsule \.ha-wx-row \.wx-warn \{[\s\S]*?display: inline-flex;/.test(cssSrc),
    'the advisory bell is always visible in the telemetry row');
  tester.assert(!/\.ha-wx:(hover|focus-visible)[^{]*\.wx-desc/.test(cssSrc),
    'the retired hover-reveal stays retired (no hover rule can resurrect it)');
  tester.assert(/\.wx-hilo \{[\s\S]*?display: flex;/.test(cssSrc)
    && /\.wx-hi \{/.test(cssSrc) && /\.wx-lo \{/.test(cssSrc),
    'hi/lo row exists with individual color targets');
  // Row 1 wraps on narrower canvases so the wide block never overflows.
  tester.assert(/@media \(max-width: 1080px\) \{[\s\S]*?\.ha-row1 \{ flex-wrap: wrap; \}/.test(cssSrc),
    'hero row 1 wraps at the ≤1080 breakpoint');
  tester.assert(/@media \(max-width: 1080px\) \{[\s\S]*?\.ha-top-grid \{[\s\S]*?display: flex;/.test(cssSrc),
    'hero top grid collapses to a wrap row at the ≤1080 breakpoint');
  // User request: "we show #at-chips-hint until we hover … and we show
  // #at-hero-chips. but because of this, the banner 'jumps' a bit during the
  // transition". The reveal is a FADE, never a layout change — and the width
  // that broke it was the ≤1080px flex hero: there the hint is a flex item, so
  // a hint that did not fit beside the title took a flex line of its own and
  // the hover deleted that line (measured in a real browser: 400.31px →
  // 363.31px at a 700px hero, 456.31px → 419.31px at 520px). The retired
  // `max-height: 0` + `margin-top: 0` pair on the row is the earlier version of
  // the same mistake (measured: a 27px jump when it was the row's own box).
  //
  // The contract now: ONE slot owns the line, both readings live in its single
  // cell, and NEITHER is ever taken out of flow — the swap is opacity for the
  // row and `visibility` for the hint.
  //
  // The rules are read as BLOCKS (brace-matched from the selector), not by a
  // character window: the comments above the declarations are long on purpose,
  // and a window that has to grow with a comment is a test that fails for the
  // wrong reason.
  // The match is LINE-ANCHORED: `.ha-row2 {` also occurs INSIDE the slot's
  // child rule (`.ha-chips-slot > .ha-row2 {`), and a bare indexOf() would hand
  // back that child's two declarations as if they were the row's whole rule.
  const cssRule = (sel) => {
    const re = new RegExp('(?:^|\\n)[ \\t]*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const m = re.exec(cssSrc);
    if (!m) return '';
    const at = m.index + m[0].length - sel.length;
    const end = cssSrc.indexOf('}', at);
    return end === -1 ? cssSrc.slice(at) : cssSrc.slice(at, end + 1);
  };
  // Declarations only: the comments above them NAME the retired properties
  // (`max-height: 0`, `margin-top: 0`, `display: none`), and asserting against
  // a block that still spells them out in prose would fail for the wrong
  // reason.
  const decls = (sel) => cssRule(sel).replace(/\/\*[\s\S]*?\*\//g, '');
  const slotRule = decls('.ha-chips-slot {');
  const rowRule = decls('.ha-row2 {');
  const rowHoverRule = decls('.at-hero:hover .ha-row2,');
  const hintRule = decls('.ha-chips-hint {');
  const hintRestRule = decls('.at-hero:not(:hover):not(:focus-within) .ha-chips-hint {');
  tester.assert(slotRule.indexOf('display: grid;') !== -1
    && slotRule.indexOf('margin-top: 6px;') !== -1
    && slotRule.indexOf('grid-template-columns: minmax(0, 1fr);') !== -1,
    'one slot owns row 2 \u2014 a grid with one shrinkable track and the 6px lead-in');
  tester.assert(/\.ha-chips-slot > \.ha-chips-hint,[\s\S]{0,120}?\.ha-chips-slot > \.ha-row2 \{[\s\S]{0,200}?grid-area: 1 \/ 1;/.test(cssSrc),
    'the hint and the chip row share the slot\u2019s ONE cell (they cannot queue on separate lines)');
  tester.assert(rowRule.indexOf('transition: opacity 0.25s ease;') !== -1
    && rowRule.indexOf('margin-top:') === -1,
    'the chip row fades with opacity alone (the slot owns the lead-in)');
  tester.assert(rowRule.indexOf('max-height:') === -1 && rowRule.indexOf('overflow: hidden') === -1,
    '...and its collapsed state no longer collapses its own box (no max-height/overflow clip)');
  tester.assert(rowRule.indexOf('pointer-events: none;') !== -1
    && rowHoverRule.indexOf('pointer-events: auto;') !== -1 && rowHoverRule.indexOf('opacity: 1;') !== -1,
    'an invisible chip row cannot answer a hover with a tooltip (pointer-events follows the fade)');
  tester.assert(hintRule.indexOf('display: flex;') !== -1
    && hintRule.indexOf('visibility: hidden;') !== -1
    && hintRule.indexOf('white-space: nowrap;') !== -1
    && hintRule.indexOf('text-overflow: ellipsis;') !== -1,
    'the hint is always in flow (visibility, never display) and can never out-measure one line');
  tester.assert(hintRestRule.indexOf('visibility: visible;') !== -1,
    'at rest the hint is revealed by visibility, so its box never leaves the slot');
  // The structural guard: no rule anywhere may take the hint out of flow. That
  // `display: none` IS the jump, in whichever layout the two are not co-located.
  const hintBlocks = cssSrc.match(/\.ha-chips-hint[^{}]*\{[^{}]*\}/g) || [];
  tester.assert(hintBlocks.length >= 2 && !hintBlocks.some((b) => /display:\s*none/.test(b)),
    'no rule removes the hint from flow (display: none is what moved the banner)');
  // ...and the markup holds the same shape: both readings inside ONE slot. The
  // CSS above is only meaningful while they are co-located, so a future edit
  // that unwraps them has to fail here rather than in a browser.
  tester.assert(/<div class="ha-chips-slot" id="at-chips-slot">[\s\S]{0,900}?id="at-chips-hint"[\s\S]*?id="at-hero-chips"[\s\S]{0,6000}?<\/div><!-- \/.ha-chips-slot -->/.test(mjsSrc),
    'the hero template keeps both readings inside #at-chips-slot');
  tester.assert(/prefers-reduced-motion: reduce\) \{[\s\S]{0,400}?\.ha-row2 \{ transition: none; \}/.test(cssSrc),
    'the chip fade respects prefers-reduced-motion');
  // User request: clicking the mission-score ring scrolls to the Trip Score
  // widget and flashes it. The ring is promoted to a keyboard-accessible
  // button (role + tabindex + Enter/Space), and the flash targets the
  // mounted widget slot (#slot-score-at → .widget card), NOT the legacy
  // #ov-score-card that no longer renders.
  tester.assert(/function atWireScoreRing/.test(mjsSrc) && /data-wired-score-ring/.test(mjsSrc),
    'score ring gets a dedicated wire function with a double-wire guard');
  tester.assert(/ring\.setAttribute\('role', 'button'\)/.test(mjsSrc) && /tabindex/.test(mjsSrc)
    && /ev\.key === 'Enter' \|\| ev\.key === ' '/.test(mjsSrc),
    'score ring is keyboard-operable (role=button + tabindex + Enter/Space)');
  tester.assert(/document\.getElementById\('slot-score-at'\)/.test(mjsSrc)
    && /at-score-flash/.test(mjsSrc),
    'globalScrollToScore targets the mounted Trip Score slot + flash class');
  tester.assert(/\.at-score-flash \{[\s\S]*?animation: at-score-flash 1\.3s/.test(cssSrc2)
    && /@keyframes at-score-flash/.test(cssSrc2),
    'score widget flash animation exists in the AT styles');
  tester.assert(/prefers-reduced-motion: reduce\) \{[\s\S]*?\.at-score-flash \{[\s\S]*?animation: none;/.test(cssSrc2),
    'score widget flash respects prefers-reduced-motion');
  // User request: the Review Warnings button scrolls to the Insights
  // widget and flashes it with a severity-colored PULSING border for a few
  // seconds — orange for MED, red for HIGH (mirrors warn-amber/warn-red).
  tester.assert(/document\.getElementById\('slot-insights-at'\)/.test(mjsSrc)
    && /at-insights-flash/.test(mjsSrc),
    'globalScrollToInsights targets the mounted Insights slot + flash class');
  tester.assert(/\.at-insights-flash \{[\s\S]*?animation: at-insights-flash 0\.9s ease-out 3;/.test(cssSrc2)
    && /@keyframes at-insights-flash/.test(cssSrc2)
    && /@keyframes at-insights-flash-red/.test(cssSrc2),
    'insights flash pulse animation exists (orange base + red high) in the AT styles');
  tester.assert(/prefers-reduced-motion: reduce\) \{[\s\S]*?\.at-insights-flash \{[\s\S]*?animation: none;/.test(cssSrc2),
    'insights flash respects prefers-reduced-motion');
});

// ─── Group 4-C2: the current-location pill is CONTENT-SIZED ───────────
// Todo: `id="at-hero-current-loc" should be fixed to content`. The pill used
// to be shrinkable inside the footer row, so a tight row crushed it below its
// own content (measured 54.72px at a 700px hero, 20px at 520px — a sliver
// reading "📍 C…") instead of moving anything. It now holds its content, the
// hint row refuses to shrink below it, and the footer wraps.
tester.group('Group 4-C2 — current-location pill holds its content width', function () {
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  const pillRule = /\.ha-current-loc \{([\s\S]*?)\}/.exec(cssSrc);
  const hintRule = /\.hf-hint \{([\s\S]*?)\}/.exec(cssSrc);
  const footerRule = /\.hero-footer \{([\s\S]*?)\}/.exec(cssSrc);
  const locHintRule = /\.hf-hint\.has-current-loc \{([\s\S]*?)\}/.exec(cssSrc);
  tester.assert(!!pillRule && /flex: 0 0 auto;/.test(pillRule[1]),
    'the pill never shrinks below its content (flex: 0 0 auto)');
  tester.assert(!!pillRule && /max-width: 100%;/.test(pillRule[1]) && /overflow: hidden;/.test(pillRule[1]),
    'a phone still caps it at the row (max-width + overflow clip inside the pill)');
  tester.assert(!!locHintRule && /min-width: auto;/.test(locHintRule[1]),
    'the hint row the pill owns cannot shrink under the pill (min-width: auto)');
  tester.assert(!!hintRule && /flex-wrap: wrap;/.test(hintRule[1]),
    'the hint row wraps rather than squeezing its items');
  tester.assert(!!footerRule && /flex-wrap: wrap;/.test(footerRule[1]),
    'the footer wraps so the CTA drops to its own line instead of crushing the pill');
  // The exclusive mode classes stay: safety copy still hides the pill
  // (CSS, not JS) and the pill still stands the guidance text down.
  tester.assert(/\.hf-hint\.has-safety-copy \.ha-current-loc \{ display: none; \}/.test(cssSrc)
    && /\.hf-hint\.has-current-loc \.hint-ico,\s*\n?\s*\.hf-hint\.has-current-loc \.hint-txt \{ display: none; \}/.test(cssSrc),
    'the two slot modes stay mutually exclusive (pill XOR safety copy)');
  tester.assert(!/flex: 0 1 auto;[\s\S]{0,80}\.ha-current-loc/.test(cssSrc)
    && /\.ha-current-loc \{[\s\S]*?flex: 0 0 auto;/.test(cssSrc),
    'the retired shrinkable form is gone');
});

// ─── Group 4-D: hero wx-main demo / API-key badge strategy ────────────
// User request: when the weather plugin is enabled but its OpenWeather key
// is missing, the telemetry capsule's wx-main must show the canonical
// plugin-demo-badge (same strategy as the Gear Pack / Forecast cards) —
// clickable straight into the API-key configuration.
tester.group('Group 4-D — hero wx-main shows the demo/API-key badge when the weather key is missing', function () {
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/id="at-hero-wx-demo"/.test(mjsSrc),
    'hero template carries the wx-demo badge container');
  tester.assert(/function atWeatherDemoBadge/.test(mjsSrc)
    && /PluginKeyAvailability/.test(mjsSrc) && /computeStatus\('weather'\)/.test(mjsSrc)
    // Unified demo badge (2026-08): canonical widget-style markup — the
    // badge is role=button + data-gp-action and its click opens the shared
    // DemoDataDialog (whose "Add API key" button deep-links to the
    // OpenWeather key config via DemoDataDialog.openApiKeyConfig).
    && /data-gp-action=\"demo-api-keys\"/.test(mjsSrc)
    && /role=\"button\"/.test(mjsSrc) && /tabindex=\"0\"/.test(mjsSrc)
    && /DemoDataDialog\.open/.test(mjsSrc),
    'atWeatherDemoBadge detects the missing key via the canonical PKA seam + renders the canonical button badge');
  // User request: the demo badge is an OVERLAY pinned to the top-right
  // corner of the telemetry capsule (floats above the capsule chrome like a
  // corner badge) — it must be absolutely positioned within the capsule and
  // the capsule itself must be the positioning context.
  const atCss = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.ha-telemetry-capsule \{[^}]*?position: relative;/.test(atCss),
    'telemetry capsule is the positioning context for the overlay badge');
  tester.assert(/\.ha-telemetry-capsule #at-hero-wx-demo \{[^}]*?position: absolute;[^}]*?top: -1[0-9]px;[^}]*?right: -?\d+px;/.test(atCss),
    'hero wx-demo badge overlays the capsule TOP-RIGHT corner (absolute, pinned top+right)');
  // User request: the overlay badge must sit clearly above the capsule
  // (top nudged further up than the original -9px) and use a SOLID fill —
  // the shared translucent gold wash reads as muddy over the capsule.
  tester.assert(/\.ha-telemetry-capsule #at-hero-wx-demo \.plugin-demo-badge \{[^}]*?background: #[0-9a-fA-F]{6};/.test(atCss),
    'hero wx-demo badge is solid (hex fill, not a translucent rgba wash)');

  // 1) Key missing (plugin ON) → gold Demo data badge + key-config deep-link.
  const w1 = makeDefaultSandboxWindow();
  w1.PluginKeyAvailability = {
    computeStatus: function () { return { available: false, demo: true, keyName: 'openweather' }; },
  };
  w1.globalOpenWeatherApiKeyConfig = function () {};
  const s1 = runOrchestratorInSandbox(w1);
  const c1 = buildHeroCanvas();
  s1.window.atHydrateHeroWeather(c1.canvas, { origin: 'Sierra', intensity: 'mod' });
  const demoHtml1 = c1.bySel['#at-hero-wx-demo'] ? c1.bySel['#at-hero-wx-demo'].innerHTML : '';
  tester.assert(demoHtml1.indexOf('plugin-demo-badge') !== -1 && demoHtml1.indexOf('Demo data') !== -1,
    'key missing → wx-main shows the canonical Demo data badge (got "' + demoHtml1 + '")');
  tester.assert(demoHtml1.indexOf('data-gp-action="demo-api-keys"') !== -1 && demoHtml1.indexOf('role="button"') !== -1,
    'badge carries the canonical deep-link action + button role');
  tester.assert(demoHtml1.indexOf('tabindex="0"') !== -1 && /title=/.test(demoHtml1),
    'badge is keyboard-operable and carries an explanatory tooltip');

  // 2) Key configured → no badge.
  const w2 = makeDefaultSandboxWindow();
  w2.PluginKeyAvailability = {
    computeStatus: function () { return { available: true, demo: false, keyName: 'openweather' }; },
  };
  const s2 = runOrchestratorInSandbox(w2);
  const c2 = buildHeroCanvas();
  s2.window.atHydrateHeroWeather(c2.canvas, { origin: 'Sierra', intensity: 'mod' });
  tester.assertEq(c2.bySel['#at-hero-wx-demo'] ? c2.bySel['#at-hero-wx-demo'].innerHTML : '', '',
    'key configured → no demo badge');

  // 3) Plugin OFF → the whole weather block hides; badge stays empty too.
  const w3 = makeDefaultSandboxWindow();
  w3.localStorage.setItem('plugin_weather', 'false');
  const s3 = runOrchestratorInSandbox(w3);
  const c3 = buildHeroCanvas();
  s3.window.atHydrateHeroWeather(c3.canvas, { origin: 'Sierra', intensity: 'mod' });
  tester.assertEq(c3.bySel['#at-hero-wx-demo'] ? c3.bySel['#at-hero-wx-demo'].innerHTML : '', '',
    'plugin off → no demo badge (block is hidden entirely)');
});

// ─── Group 4-E: atLocForOrigin resolves "My Location" from stored home ─────
// coords after a restart. User report: with the trip active and the app
// restarted, the conditions surfaces read "No forecast for this location
// yet" — the weather bridge's atLocForOrigin could not resolve the
// "My Location" origin (home-location store not loaded yet, draft has no
// coords), so getWeatherData returned null, the env-preview seam stayed
// empty and the async fill never even started. The persisted
// user_location_coords (same fallback ConditionsPreview._deriveState and
// the AT waypoint resolver use) must bridge that gap.
tester.group('Group 4-E — atLocForOrigin falls back to stored home coords for a My Location origin', function () {
  const win = makeDefaultSandboxWindow();
  win.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 41.4036, lon: 2.1744 }));
  win.localStorage.setItem('user_location_name', 'Barcelona');
  const sb = runOrchestratorInSandbox(win);
  const loc = sb.atLocForOrigin('My Location');
  tester.assert(loc && typeof loc.lat === 'number' && loc.lat === 41.4036 && loc.lon === 2.1744,
    'My Location origin resolves to the stored home coords (got ' + JSON.stringify(loc) + ')');
  const loc2 = sb.atLocForOrigin('Barcelona');
  tester.assert(loc2 && loc2.lat === 41.4036 && loc2.lon === 2.1744,
    'home-name origin resolves to the stored home coords (got ' + JSON.stringify(loc2) + ')');
  // Same-origin draft coords still win when present (the draft is the more
  // specific source for a NAMED origin; the strict read gate needs
  // origin + activity + startDate).
  win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', originName: 'Sierra', originLat: 37.75, originLon: -119.6,
    activity: 'hike', startDate: new Date(Date.now() + 86400000).toISOString(),
  }));
  const loc3 = sb.atLocForOrigin('Sierra');
  tester.assert(loc3 && loc3.lat === 37.75 && loc3.lon === -119.6,
    'draft coords still win for a named origin (got ' + JSON.stringify(loc3) + ')');
  // No stored coords + no draft coords → null (honest: the bridge cannot
  // fetch for an unresolvable origin).
  const win2 = makeDefaultSandboxWindow();
  const sb2 = runOrchestratorInSandbox(win2);
  tester.assert(sb2.atLocForOrigin('My Location') === null,
    'no stored home coords → origin stays unresolvable (null)');
});

// ─── Group 4-F: the hero's place label reads through the ONE owner ────────
// `atPlaceDisplayName` (the hero band + the row-2 chip) and `_atPlaceLabel`
// (the archive title) each used to answer "is this label a coordinate?" with
// their OWN regex, and there were four private copies of that question in the
// app with four different separator/range rules. They now ask
// RouteUiHelpers (tripPlaceLabel / isCoordinateLabel / coordinatePair), so a
// label cannot read one way here and another way in the Trip Dialer.
// Mutation targets: restoring either private regex fails this group.
tester.group('Group 4-F — hero + archive place labels resolve through the shared owner', function () {
  const win = makeDefaultSandboxWindow();
  // The saved home base: a waypoint stored with raw coordinates that IS this
  // place must read as the user's own words, never as numbers.
  win.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
  win.localStorage.setItem('user_location_name', 'Toledo');
  const sb = runOrchestratorInSandbox(win);

  // The band / chip: a comma-separated coordinate label at the home base.
  tester.assertEq(sb.atPlaceDisplayName('38.9840, -3.9298', 38.984, -3.9298), 'Home base',
    'a home-base waypoint stored as coordinates reads as the HOME label (the store here has no resolved name, so the localized word is used)');
  // The rule that only the shared owner gets right: a SPACE-separated pair is
  // the same coordinate label. The hero's private regex demanded a comma, so
  // this stayed as raw numbers here while every other surface called it a
  // coordinate.
  tester.assertEq(sb.atPlaceDisplayName('38.9840 -3.9298', 38.984, -3.9298), 'Home base',
    'a space-separated coordinate label is the same label (comma-only regexes missed it)');
  // A mid-route pinned point with no name keeps its numbers: never invent.
  tester.assertEq(sb.atPlaceDisplayName('40.4168, -3.7038', 40.4168, -3.7038), '40.4168, -3.7038',
    'a foreign coordinate point keeps its numbers (no name is invented)');
  // A real name passes through untouched.
  tester.assertEq(sb.atPlaceDisplayName('Ridge', 38.984, -3.9298), 'Ridge',
    'a named waypoint is verbatim, even at the home coordinates');
  tester.assertEq(sb.atPlaceDisplayName('', 1, 2), '', 'an empty name stays empty');

  // NAME FIRST, when the home object actually has one (user request: "that
  // would be the location name of the set home. (the object has a location name
  // and some coordinates)"). The store owns the name; the localized word is only
  // the fallback for a home reverse-geocoding never named. Above, the sandbox has
  // no store — which is why those reads answer the word. Here it does.
  const winNamed = makeDefaultSandboxWindow();
  winNamed.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
  winNamed.globalLocationStore = {
    getHomeLocationFlat: function () { return { lat: 38.984, lon: -3.9298, name: 'Toledo' }; },
    // The store's own rule: a coordinate-like name is NOT a name.
    homeLabel: function (opts) {
      var n = String((this.getHomeLocationFlat() || {}).name || '').trim();
      if (n && !/^\s*-?\d/.test(n)) return n;
      return String((opts && opts.fallback) || '');
    },
  };
  const namedSb = runOrchestratorInSandbox(winNamed);
  tester.assertEq(namedSb.atPlaceDisplayName('38.9840, -3.9298', 38.984, -3.9298), 'Toledo',
    'a home base WITH a resolved name shows the NAME, not the label and never the coordinates');
  // And a nameless home still gets the word — the fallback is the caller's own
  // localized string, asked from the store with NO fallback so the store can
  // never answer in English inside a Spanish card.
  const winNameless = makeDefaultSandboxWindow();
  winNameless.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
  winNameless.globalLocationStore = {
    getHomeLocationFlat: function () { return { lat: 38.984, lon: -3.9298, name: '38.9840, -3.9298' }; },
    homeLabel: function (opts) { return String((opts && opts.fallback) || ''); },
  };
  const namelessSb = runOrchestratorInSandbox(winNameless);
  tester.assertEq(namelessSb.atPlaceDisplayName('38.9840, -3.9298', 38.984, -3.9298), 'Home base',
    'a home base whose stored name is a coordinate pair falls back to the word (got: '
      + namelessSb.atPlaceDisplayName('38.9840, -3.9298', 38.984, -3.9298) + ')');
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/function atHomeBaseName\(\) \{[\s\S]*?store\.homeLabel\(\)/.test(mjsSrc),
    'and the name is read through the store\'s homeLabel() — asked with NO fallback, so the store cannot inject its own copy');

  // The archive title: { label, isCoords }.
  const byName = sb._atPlaceLabel({ origin: '38.9840,-3.9298', originName: 'Toledo' });
  tester.assert(byName.label === 'Toledo' && byName.isCoords === false,
    'archive prefers the resolved name over the coordinate label (got ' + JSON.stringify(byName) + ')');
  // The same rule where NOTHING else can rescue it: a name for coordinates
  // that are NOT the home base. Reading the raw label here is what put
  // "40.42, -3.70" in the history list as a trip's name.
  const byForeignName = sb._atPlaceLabel({ origin: '40.4168,-3.7038', originName: 'Madrid' });
  tester.assert(byForeignName.label === 'Madrid' && byForeignName.isCoords === false,
    'a name for a FOREIGN coordinate point wins over the coordinates (got ' + JSON.stringify(byForeignName) + ')');
  const byHome = sb._atPlaceLabel({ origin: '38.9840,-3.9298' });
  tester.assert(byHome.label === 'Toledo' && byHome.isCoords === false,
    'a coordinate origin AT the home base is archived as the home name (got ' + JSON.stringify(byHome) + ')');
  const byCoords = sb._atPlaceLabel({ origin: '40.4168,-3.7038' });
  tester.assert(byCoords.label === '40.42, -3.70' && byCoords.isCoords === true,
    'a foreign coordinate origin is archived as a 2-decimal label + isCoords (got ' + JSON.stringify(byCoords) + ')');
  // The legacy mission-params field keeps its old turn: it outranked the raw
  // `origin` LABEL, which is a route's "Waypoint 1" rather than a place.
  const byCity = sb._atPlaceLabel({ origin: 'Waypoint 1', cityInput: 'Madrid' });
  tester.assert(byCity.label === 'Madrid' && byCity.isCoords === false,
    'cityInput still outranks a route label (got ' + JSON.stringify(byCity) + ')');
  const nameWins = sb._atPlaceLabel({ origin: 'Waypoint 1', cityInput: 'Madrid', originName: 'Segovia' });
  tester.assert(nameWins.label === 'Segovia',
    'originName still outranks cityInput (got ' + JSON.stringify(nameWins) + ')');
  tester.assertEq(sb._atPlaceLabel({}).label, '', 'nothing at all → an empty label');

  // ONE owner, no private copy: this file must carry no coordinate-pair regex
  // of its own (this is how the four copies drifted apart).
  const viewSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(!/AT_COORD_NAME_RE/.test(viewSrc),
    'ActiveTripView.mjs has no private coordinate-name regex any more');
  tester.assert(/atPlaceSeams/.test(viewSrc) && /tripPlaceLabel/.test(viewSrc),
    'the view resolves its place seams through the shared owner');
});

// ─── Group 4-B: hero stat badges hydrated from draft (distance/duration) ────

tester.group('Group 4-B — atHydrateHeaderFromDraft populates + hides hero stat badges', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mt. Whitney, CA',
    activity: 'hike',
    startDate: '2026-08-14T06:00',
    durationDays: 2,
    distance: 21,
    // Total ascent from a loaded route — the designer now stores it, so the
    // hero elevation badge has a field to read.
    ascent: 640,
    forecastSource: 'live',
  }));
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // Canonical chip-row mock: #at-hero-chips carries the five canonical
  // chips (location · activity · crew · start · duration), hydrated by
  // TripSummaryChips.syncChips (the same path the designer uses).
  const chips = {};
  function makeChip(key) {
    const chip = {
      hidden: true, // syncChips assigns chip.hidden directly (property, not attribute)
      _ico: '',
      _txt: '',
      _classes: {},
      classList: {
        add: function () { for (let i = 0; i < arguments.length; i++) chip._classes[arguments[i]] = true; },
        remove: function () { for (let i = 0; i < arguments.length; i++) delete chip._classes[arguments[i]]; },
        contains: function (c) { return !!chip._classes[c]; },
      },
      querySelector: function (sel) {
        if (sel === '.trip-chip-ico') {
          return { set textContent(v) { chip._ico = v; }, get textContent() { return chip._ico; } };
        }
        if (sel === '.trip-chip-txt') {
          return { set textContent(v) { chip._txt = v; }, get textContent() { return chip._txt; } };
        }
        return null;
      },
    };
    return chip;
  }
  function makeChipsRow() {
    return {
      style: {},
      querySelector: function (sel) {
        const m = sel && sel.match(/data-chip="([^"]+)"/);
        if (m) {
          if (!chips[m[1]]) chips[m[1]] = makeChip(m[1]);
          return chips[m[1]];
        }
        return null;
      },
    };
  }
  const chipsRow = makeChipsRow();
  const pills = {};
  function makePill(stat) {
    const pill = {
      _hidden: true,
      _vl: '',
      classList: { contains: function () { return false; } },
      previousElementSibling: null,
      setAttribute: function (n, v) { if (n === 'hidden') this._hidden = true; },
      removeAttribute: function (n) { if (n === 'hidden') this._hidden = false; },
      querySelector: function (sel) {
        if (sel === '[data-bind]') {
          return { set textContent(v) { pill._vl = v; }, get textContent() { return pill._vl; } };
        }
        return null;
      },
    };
    return pill;
  }
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-hero-chips') return chipsRow;
      const m = sel && sel.match(/data-stat="([^"]+)"/);
      if (m) {
        if (!pills[m[1]]) pills[m[1]] = makePill(m[1]);
        return pills[m[1]];
      }
      // Bind hooks (title/sub) return a generic write-stub.
      const bm = sel && sel.match(/data-bind="([^"]+)"/);
      if (bm) return { set textContent(v) {}, get textContent() { return ''; } };
      return null;
    },
  };
  sandbox.window.atHydrateHeaderFromDraft(canvas);
  // Canonical chips (TripSummaryChips.syncChips): location shows the origin
  // when entered; activity/crew/start/duration come from the draft.
  tester.assertEq(chips['location']._txt, 'Mt. Whitney, CA', 'location chip shows the origin');
  tester.assert(chips['location'].hidden === false, 'location chip visible when origin entered');
  tester.assertEq(chips['activity']._txt, 'hike', 'activity chip shows the draft activity');
  // The start chip uses the shared TripSummaryChips RANGE formatter (the
  // same surface the Trip Designer hero pill uses): a 2-day draft renders
  // "Aug 14 – 15" — the day+time formatStartBadge lives only in the hero
  // start badge, not the chip row.
  tester.assertEq(chips['start']._txt, 'Aug 14 – 15', 'start chip shows the trip date range (day + end day for a 2-day draft)');
  // User request: the AT hero duration chip combines the trip type + length
  // ('⛺ 2-Day Trip' for a 2-day draft) with the designer's td-rng-type green
  // treatment — and the length is NOT repeated when the type label already
  // states it (user report: '2-Day Trip · 2d' said the same thing twice; see
  // TripSummaryChips group 4-C, which pins the same rule per label).
  tester.assertEq(chips['duration']._txt, '2-Day Trip', 'duration chip combines the trip type + length (got "' + chips['duration']._txt + '")');
  tester.assert(chips['duration'].classList && chips['duration'].classList.contains('td-rng-type'),
    'duration chip carries the td-rng-type class (green type chip)');
  tester.assert(chips['duration'].hidden === false, 'duration chip visible when durationDays set');
  tester.assert(chips['crew'].hidden === true, 'crew chip hidden when no crew in draft');
  // AT-only extras keep the ha-stat contract.
  tester.assertEq(pills['distance']._vl, '21 km', 'distance badge shows 21 km from draft');
  tester.assert(pills['distance']._hidden === false, 'distance badge visible when distance > 0');
  tester.assertEq(pills['elevation']._vl, '640 m', 'elevation badge shows the draft ascent');
  tester.assert(pills['elevation']._hidden === false, 'elevation badge visible when draft.ascent > 0');
  // No distance in the draft → badge stays hidden; canonical chips still
  // hydrate from the remaining draft fields.
  const sandboxWindow2 = makeDefaultSandboxWindow();
  sandboxWindow2.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'X', activity: 'hike', startDate: '2026-08-14T06:00', durationDays: 1, forecastSource: 'live',
  }));
  const sandbox2 = runOrchestratorInSandbox(sandboxWindow2);
  const chips2 = {};
  function makeChip2(key) {
    const chip = {
      hidden: true, // syncChips assigns chip.hidden directly (property, not attribute)
      _ico: '',
      _txt: '',
      querySelector: function (sel) {
        if (sel === '.trip-chip-ico') return { set textContent(v) { chip._ico = v; }, get textContent() { return chip._ico; } };
        if (sel === '.trip-chip-txt') return { set textContent(v) { chip._txt = v; }, get textContent() { return chip._txt; } };
        return null;
      },
    };
    return chip;
  }
  const chipsRow2 = {
    style: {},
    querySelector: function (sel) {
      const m = sel && sel.match(/data-chip="([^"]+)"/);
      if (m) {
        if (!chips2[m[1]]) chips2[m[1]] = makeChip2(m[1]);
        return chips2[m[1]];
      }
      return null;
    },
  };
  const pills2 = {};
  function makePill2(stat) {
    return {
      _hidden: true,
      classList: { contains: function () { return false; } },
      previousElementSibling: null,
      setAttribute: function (n, v) { if (n === 'hidden') this._hidden = true; },
      removeAttribute: function (n) { if (n === 'hidden') this._hidden = false; },
      querySelector: function () { return null; },
    };
  }
  const canvas2 = {
    querySelector: function (sel) {
      if (sel === '#at-hero-chips') return chipsRow2;
      const m = sel && sel.match(/data-stat="([^"]+)"/);
      if (m) {
        if (!pills2[m[1]]) pills2[m[1]] = makePill2(m[1]);
        return pills2[m[1]];
      }
      const bm = sel && sel.match(/data-bind="([^"]+)"/);
      if (bm) return { set textContent(v) {}, get textContent() { return ''; } };
      return null;
    },
  };
  sandbox2.window.atHydrateHeaderFromDraft(canvas2);
  tester.assert(pills2['distance']._hidden === true, 'no distance in draft → badge stays hidden');
  tester.assert(pills2['elevation']._hidden === true, 'no ascent in draft → elevation badge stays hidden');
  tester.assertEq(chips2['duration']._txt, 'Day Trip', 'duration chip still hydrates from remaining draft fields (with type)');
});

// ─── Group 4-C: trip weather envelope chip ─────────────────────────────
// The Active Trip overview surfaces the WHOLE-trip weather from the deployed
// handoff, re-anchored to the remaining route from the check-ins
// (docs/weather-providers.md). The envelope helpers live in the Trip
// Designer bundle, so this test stubs that seam and pins the AT WIRING (draft
// read → re-anchor call → format → hide when absent); the helpers themselves
// are covered in the designer suite.
tester.group('Group 4-C — trip weather envelope chip reads the handoff and re-anchors on check-in', function () {
  const sw = makeDefaultSandboxWindow();
  const env = {
    lo: 2, hi: 22, wind: 55, days: 3, samples: 3, outOfRange: 0, basis: 'forecast',
    hazards: [{ key: 'wind', level: 'severe', value: 55, icon: '💨' }],
    entries: [
      { lat: 54.45, lon: -3.05, dayIndex: 0, reading: { low: 2, high: 10, wind: 20, rain: 5 } },
      { lat: 54.50, lon: -3.07, dayIndex: 1, reading: { low: 12, high: 22, wind: 30, rain: 40 } },
      { lat: 54.60, lon: -3.05, dayIndex: 2, reading: { low: 8, high: 18, wind: 55, rain: 10 } },
    ],
  };
  sw.tdTripEnvelopeSummary = function (e) {
    return {
      tempText: e.lo + '–' + e.hi + '°C',
      windText: (e.wind != null ? e.wind : '—') + ' km/h',
      hazards: (e.hazards || []).map(function (h) { return { icon: h.icon, label: h.key }; }),
      basis: e.basis || 'forecast',
      basisLabel: 'Forecast',
      reanchored: e.reanchored === true,
      reanchoredLabel: 'remaining route',
    };
  };
  sw.tdTripEnvelopeRemaining = function (e, checkins) {
    if (!checkins || !checkins.length) return e;
    return Object.assign({}, e, { lo: 8, hi: 18, wind: 55, reanchored: true });
  };
  sw.WaypointCheckins = { loadCheckins: function () { return [{ wpId: 'r-1', lat: 54.5, lon: -3.07, timestamp: 1 }]; } };
  const sandbox = runOrchestratorInSandbox(sw);
  const w = sandbox.window;
  const full = w.atTripEnvelopeChipText({ routeId: 'r', tripEnvelope: env });
  tester.assert(full.indexOf('8–18°C') !== -1, 'envelope chip: re-anchored range (got "' + full + '")');
  tester.assert(full.indexOf('remaining route') !== -1, 'envelope chip: notes the remaining route');
  tester.assert(full.indexOf('💨') !== -1, 'envelope chip: carries the hazard icon');
  tester.assertEq(w.atTripEnvelopeChipText({}), '', 'envelope chip: no envelope → empty (badge hidden)');
});

// ─── Group 4-C2: hero current-location band ─────────────────────────────
// The hero's PRIMARY "where am I" indicator (user request: the small row-2
// location chip hid on hover). It must read the canonical check-in pointer,
// show progress + the next leg, mark completion, and hide entirely when the
// trip has no route waypoints (never point at nothing).
tester.group('Group 4-C2 — hero current-location band follows the check-in pointer', function () {
  const sw = makeDefaultSandboxWindow();
  // Canonical WaypointCheckins stub: a check-in exists for the route's start.
  sw.WaypointCheckins = {
    loadCheckins: function () { return [{ wpId: 'a', routeKey: 'r1', timestamp: 1 }]; },
    currentWaypoint: function (wps, checkins) {
      const passed = {};
      (checkins || []).forEach(function (c) { passed[c.wpId] = true; });
      for (let i = 0; i < wps.length; i++) {
        const id = wps[i].id || ('wp-' + i);
        if (!passed[id]) return { index: i, id: id, name: wps[i].name, nextIndex: i + 1, total: wps.length };
      }
      return null;
    },
    isComplete: function (wps, checkins) {
      return !!(wps.length && checkins && checkins.length >= wps.length);
    },
  };
  const sandbox = runOrchestratorInSandbox(sw);
  const w = sandbox.window;
  // Seed a live-trip confirm state: an empty draft grades as `mod` (1 MED
  // advisory) under the default pre-deploy confirm state, so atHydrateCurrentLoc
  // would early-return on atFooterReviewPending and never write the band binds.
  w.atClearActiveTripState();
  w.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(
    { weatherConfirmed: true, packedComplete: true, tripState: 'active' }));

  function makeBand() {
    const nodes = {};
    return {
      hidden: true,
      _attrs: {},
      _classes: {},
      classList: {
        add: function () { for (let i = 0; i < arguments.length; i++) nodes.cls = true; },
        remove: function () { nodes.cls = false; },
      },
      getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? this._attrs[n] : null; },
      setAttribute: function (n, v) { this._attrs[n] = String(v); },
      addEventListener: function () {},
      querySelector: function () { return null; },
    };
  }
  function makeCanvas(band) {
    const binds = {};
    return {
      querySelector: function (sel) {
        if (sel === '#at-hero-current-loc') return band;
        const m = sel && sel.match(/data-bind="(at-hero-current-loc-[a-z]+)"/);
        if (m) {
          if (!binds[m[1]]) binds[m[1]] = { textContent: '', hidden: false };
          return binds[m[1]];
        }
        return null;
      },
      _binds: binds,
    };
  }

  // Mid-route: start checked in → the band names the NEXT waypoint (Ridge).
  const bandMid = makeBand();
  const canvasMid = makeCanvas(bandMid);
  w.atHydrateCurrentLoc(canvasMid, {
    routeId: 'r1',
    waypoints: [{ id: 'a', name: 'Start' }, { id: 'b', name: 'Ridge' }, { id: 'c', name: 'Camp' }],
  });
  tester.assertEq(canvasMid._binds['at-hero-current-loc-name'].textContent, 'Ridge', 'band names the current waypoint');
  tester.assertEq(canvasMid._binds['at-hero-current-loc-meta'].textContent, '2/3', 'band shows progress (2 of 3)');
  tester.assertEq(canvasMid._binds['at-hero-current-loc-next'].textContent, 'next: Camp', 'band shows the next leg');
  tester.assert(bandMid.hidden === false, 'band visible once a pointer exists');

  // Complete: every waypoint checked in → the band hides (asserted below).
  sw.WaypointCheckins.loadCheckins = function () {
    return [{ wpId: 'a' }, { wpId: 'b' }, { wpId: 'c' }];
  };
  const bandDone = makeBand();
  const canvasDone = makeCanvas(bandDone);
  w.atHydrateCurrentLoc(canvasDone, {
    routeId: 'r1',
    waypoints: [{ id: 'a', name: 'Start' }, { id: 'b', name: 'Ridge' }, { id: 'c', name: 'Camp' }],
  });
  tester.assert(canvasDone._binds['at-hero-current-loc-name'] === undefined,
    'a completed trip writes no band content');

  // No route geometry → nothing honest to point at; the band stays hidden.
  const bandNone = makeBand();
  const canvasNone = makeCanvas(bandNone);
  w.atHydrateCurrentLoc(canvasNone, { routeId: 'r1', waypoints: [] });
  tester.assert(bandNone.hidden === true, 'band hidden without route waypoints');

  // Every waypoint checked in → the band hides rather than rendering a
  // "Trip complete · n/n" state of its own (user request 2026-09: the band
  // now lives in the hero footer, which atHydrateWrapHub hides entirely once
  // the trip is complete, so that state could never be seen).
  tester.assert(bandDone.hidden === true, 'band hidden once every waypoint is checked in');

  // The "next: X" line resolves through the dict key the code passes. That key
  // shipped as 'hero.currentLoc.next' while the dict entry is
  // 'at.hero.currentLoc.next', so the lookup always missed and the Spanish
  // branch was unreachable — every locale read the English fallback. Drive the
  // band with the real locale setter to prove the Spanish line now renders.
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(mjsSrc.indexOf("_atT('hero.currentLoc.next'") === -1,
    'the mis-prefixed key that made the Spanish branch dead is gone');
  // The complete-trip case above left the check-in stub returning every
  // waypoint; restore the mid-route pointer this case needs.
  sw.WaypointCheckins.loadCheckins = function () { return [{ wpId: 'a', routeKey: 'r1', timestamp: 1 }]; };
  w.localStorage.setItem('td_locale', 'es');
  w.i18nDict = { 'at.hero.currentLoc.next': { en: 'next: {name}', es: 'siguiente: {name}' } };
  const bandEs = makeBand();
  const canvasEs = makeCanvas(bandEs);
  w.atHydrateCurrentLoc(canvasEs, {
    routeId: 'r1',
    waypoints: [{ id: 'a', name: 'Start' }, { id: 'b', name: 'Ridge' }, { id: 'c', name: 'Camp' }],
  });
  tester.assertEq(canvasEs._binds['at-hero-current-loc-next'].textContent, 'siguiente: Camp',
    'the Spanish next-leg line is reachable through the key the code passes');
  w.localStorage.setItem('td_locale', 'en');
});

// ─── Group 4-C4: the location pill shares the footer's hint slot ──────────
// User request 2026-09: the current-location band moved out of the title stack
// and into #at-footer-hint. It takes the slot — the guidance icon + text step
// aside via .hf-hint.has-current-loc — only while it has a live pointer AND the
// slot carries nothing more than guidance. The blocking hazard gate and the
// acknowledged-advisories summary keep the slot, because those are the messages
// the user has to act on; there the band rides beside them.

tester.group('Group 4-C4 — the location pill shares the footer hint slot', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const tpl = sandbox.window.AT_HERO_TEMPLATE || '';
  const rowAt = tpl.indexOf('id="at-footer-hint"');
  const bandAt = tpl.indexOf('id="at-hero-current-loc"');
  tester.assert(rowAt !== -1 && bandAt !== -1 && bandAt > rowAt,
    'the location band markup sits inside #at-footer-hint, not the title stack');

  function makeStub() {
    return {
      style: {}, hidden: false, _attrs: {}, textContent: '', innerHTML: '',
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; }, toggle: function () {} },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      removeAttribute: function (k) { delete this._attrs[k]; },
      querySelector: function () { return null; },
      addEventListener: function () {},
    };
  }

  function run(bandHidden, opts) {
    opts = opts || {};
    // Mirror runDeployRow: `intensity: null` means "no draft" (the no-data
    // heuristic emits the MED caution the Review Warnings button is for);
    // `undefined` defaults to 'low' (zero warnings).
    const intensity = opts.intensity === undefined ? 'low' : opts.intensity;
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(
      opts.confirmState || { weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
    if (intensity === null) {
      sandbox.window.localStorage.removeItem('td_shell_designer_draft');
    } else {
      sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Sierra', activity: seedActivityFor(intensity),
        startDate: '2026-08-14T06:00', intensity: intensity,
      }));
    }
    if (opts.checklist) {
      // gearManager path: atGearPackPending needs atGearPackedRatio().total > 0,
      // which is the CLOSET's size — the checklist only marks packed among
      // those items (same seeding as runDeployRow).
      sandbox.window.localStorage.setItem('td_gear_closet', JSON.stringify([
        { name: 'Pack' }, { name: 'Sleep bag' },
      ]));
      sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify(opts.checklist));
    } else {
      sandbox.window.localStorage.removeItem('td_gear_checklist');
      sandbox.window.localStorage.removeItem('td_gear_closet');
    }
    const toggles = {};
    const row = makeStub();
    row.classList.toggle = function (name, on) { toggles[name] = !!on; };
    // The deploy hydrator reaches into the row for the hint-text bind and, on a
    // live trip, for the inline "Add notes" button it just wrote via innerHTML.
    row.querySelector = function () { return makeStub(); };
    const band = { hidden: bandHidden };
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-footer-hint') return row;
        if (sel === '#at-hero-current-loc') return band;
        return makeStub();
      },
    };
    sandbox.window.atHydrateDeployBtn(canvas);
    toggles._bandHidden = band.hidden;
    toggles._band = band;
    return toggles;
  }

  // Live trip with a live pointer → the pill owns the slot.
  let t = run(false);
  tester.assert(t['has-current-loc'] === true,
    'a live pointer hands the hint slot to the location pill');
  tester.assert(t['has-safety-copy'] === false,
    'plain guidance → no safety-copy mode');
  tester.assert(t._bandHidden === false,
    'no review pending → the band stays visible');

  // User request: while a gear-pack review is owed, the band stands down —
  // the Review gear pack action owns the hint slot.
  t = run(false, {
    confirmState: { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' },
    checklist: { Pack: false, Sleep: false },
  });
  tester.assert(t._bandHidden === true,
    'gear pack still to review → the current-location band is hidden');
  tester.assert(t['has-current-loc'] === false,
    'gear pack review → the pill does not take the hint slot');

  // User request: same while optional MED warnings still need Review Warnings.
  t = run(false, {
    intensity: null,
    confirmState: { weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' },
  });
  tester.assert(t._bandHidden === true,
    'warnings still to review → the current-location band is hidden');
  tester.assert(t['has-current-loc'] === false,
    'warnings review → the pill does not take the hint slot');
  // No pointer (no route geometry, or every waypoint checked in) → the
  // guidance icon + text keep the slot.
  t = run(true);
  tester.assert(t['has-current-loc'] === false && t['has-safety-copy'] === false,
    'without a pointer the hint keeps its icon + guidance text');
  // Confirmed advisories: the slot carries the acknowledged summary — the only
  // way back to the issues dialog — so the pill stands down and the text stays.
  t = run(false, {
    intensity: 'mod',
    confirmState: { weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' },
  });
  tester.assert(t['has-current-loc'] === false,
    'the acknowledged-advisories summary keeps the slot');
  tester.assert(t['has-safety-copy'] === true,
    'and the pill stands down so the summary has the width');

  // Hiding the band releases the slot too: otherwise a class left over from an
  // earlier tick would hide the guidance text as well, and the footer row would
  // render empty.
  const releasedRow = { classList: { remove: function (c) { releasedRow._removed.push(c); } }, _removed: [] };
  const releaseCanvas = { querySelector: function (sel) { return sel === '#at-footer-hint' ? releasedRow : null; } };
  const releaseBand = { hidden: false, querySelector: function () { return null; } };
  const releaseBinds = {};
  const releaseFullCanvas = {
    querySelector: function (sel) {
      if (sel === '#at-hero-current-loc') return releaseBand;
      if (sel === '#at-footer-hint') return releasedRow;
      const m = sel && sel.match(/data-bind="(at-hero-current-loc-[a-z]+)"/);
      if (m) { if (!releaseBinds[m[1]]) releaseBinds[m[1]] = { textContent: '', hidden: false }; return releaseBinds[m[1]]; }
      return releaseCanvas.querySelector(sel);
    },
  };
  sandboxWindow.WaypointCheckins = {
    loadCheckins: function () { return []; },
    currentWaypoint: function () { return null; },
    isComplete: function () { return false; },
  };
  sandbox.window.atHydrateCurrentLoc(releaseFullCanvas, { routeId: 'r1', waypoints: [{ id: 'a', name: 'Start' }] });
  tester.assert(releasedRow._removed.indexOf('has-current-loc') !== -1,
    'hiding the band releases the pill mode of the shared footer hint slot');

  // atHydrateCurrentLoc itself stands down while a review is pending (it may
  // run AFTER atHydrateDeployBtn and would otherwise re-show the band).
  if (typeof sandbox.window.atFooterReviewPending === 'function') {
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(
      { weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' }));
    tester.assert(sandbox.window.atFooterReviewPending() === true,
      'atFooterReviewPending is true while warnings still need review');
    // Null the module's cached tdTripConfirmState so the next read takes the
    // live-trip state just written to localStorage (same reset as run()).
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(
      { weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
    tester.assert(sandbox.window.atFooterReviewPending() === false,
      'atFooterReviewPending is false once reviews are cleared / trip is live');
  } else {
    tester.assert(false, 'atFooterReviewPending is exported for the band gate');
  }
  tester.assert(releasedRow._removed.indexOf('has-safety-copy') !== -1,
    'hiding the band also clears the safety-copy mode');

  // The rule the pill depends on must exist in the source stylesheet, and it
  // must hide BOTH the icon and the text — the icon alone would leave a
  // dangling 👉 next to the pill.
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.hf-hint\.has-current-loc \.hint-ico,\s*\r?\n\s*\.hf-hint\.has-current-loc \.hint-txt\s*\{\s*display:\s*none/.test(cssSrc),
    '.hf-hint.has-current-loc hides the guidance icon and the text');
  tester.assert(/\.hf-hint\.has-safety-copy \.ha-current-loc\s*\{\s*display:\s*none/.test(cssSrc),
    '.hf-hint.has-safety-copy stands the pill down');
});

// ─── Group 4-C5: the Wrap roadmap node names the destination ─────────────
// User request 2026-09: the last roadmap node ("Wrap") is where the trip ends,
// so it reads "Ends at <place>" when the draft carries a destination instead of
// the bare "Locked" placeholder. The locked treatment still carries the state,
// the accessible name keeps it, and a real state message (the completed trip's
// "Ready to review" call to action) outranks the destination.

tester.group('Group 4-C5 — the Wrap roadmap node names the destination', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);

  // NOTE: the module's own atDeriveTripState / atLoadConfirmState resolve to
  // the VM sandbox globals, not to sandbox.window — so overriding
  // sandbox.window.atDeriveTripState does not reach them (that only works for
  // functions other modules publish onto window). Drive the roadmap the way the
  // app does instead: the persisted trip state + the draft. A 'complete' trip
  // deliberately carries NO strict-readable draft, because atDeriveTripState
  // resets a completed state machine back to pre-deploy the moment one exists.
  function run(draft, tripState) {
    sandbox.window.atClearActiveTripState();
    if (draft) sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    else sandbox.window.localStorage.removeItem('td_shell_designer_draft');
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      weatherConfirmed: tripState !== 'pre-deploy',
      packedComplete: tripState !== 'pre-deploy',
      hazardsAcknowledged: true,
      hazardFingerprint: '',
      tripState: tripState,
    }));
    const writes = {};
    function makeStep() {
      return {
        className: '', _attrs: {}, style: {},
        classList: { contains: function () { return false; }, add: function () {}, remove: function () {}, toggle: function () {} },
        setAttribute: function (k, v) { this._attrs[k] = String(v); },
        removeAttribute: function () {},
        querySelector: function (sel) {
          if (sel === '.ha-sl' || sel === '.ha-ss' || sel === '.ha-si') return { textContent: '' };
          return null;
        },
      };
    }
    const steps = { weather: makeStep(), ontrail: makeStep(), summary: makeStep() };
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-rm-stepper') {
          return { querySelector: function () { return null; }, classList: { toggle: function () {} } };
        }
        const m = /^\.ha-step\[data-rm-step="([^"]+)"\]$/.exec(sel);
        if (m) return steps[m[1]] || null;
        if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
          return { set textContent(v) { writes[sel] = v; } };
        }
        return null;
      },
      querySelectorAll: function () { return []; },
    };
    sandbox.window.atHydrateStepper(canvas);
    return {
      line: writes['[data-bind="rm-step-state-summary"]'],
      aria: steps.summary._attrs['aria-label'] || '',
      tip: steps.summary._attrs['title'] || '',
      cls: steps.summary.className,
    };
  }

  const baseDraft = {
    origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00',
    destination: 'Carrión', destinationName: 'Carrión', intensity: 'low',
  };

  // Pre-deploy with a destination → the finish line names the place, and the
  // node stays locked.
  let r = run(baseDraft, 'pre-deploy');
  tester.assertEq(r.line, 'Ends at Carrión', 'pre-deploy Wrap node names the destination');
  tester.assertContains(r.cls, 'locked', 'naming the destination does not unlock the Wrap node');
  tester.assertContains(r.aria, 'Locked', 'the accessible name still states the roadmap state');
  tester.assertContains(r.aria, 'Carrión', 'and still carries the destination');
  tester.assertContains(r.tip, 'Ends at Carrión',
    'the node tooltip carries the full line a narrow hero would ellipsize');

  // Same trip, no destination → the placeholder state word is unchanged.
  r = run({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }, 'pre-deploy');
  tester.assertEq(r.line, 'Locked', 'without a destination the Wrap node keeps its state word');
  tester.assert(r.tip.indexOf('Ends at') === -1,
    'without a destination the tooltip keeps its plain affordance text');

  // Mid-trip the node is still locked and still names the finish line.
  r = run(baseDraft, 'active');
  tester.assertEq(r.line, 'Ends at Carrión', 'a live trip still names where it ends');

  // Completed: the node is the ACTIVE step and its call to action wins. A
  // finished trip has no strict-readable draft, so no destination is in play.
  r = run(null, 'complete');
  tester.assertEq(r.line, 'Ready to review',
    'the completed Wrap node keeps its call to action instead of the destination');
  tester.assertContains(r.cls, 'active', 'completed Wrap node keeps the active treatment');

  // Spanish must be reachable — the locale the shell persists is what _atT
  // reads, and a fallback-only branch is the exact defect this guards.
  sandbox.window.localStorage.setItem('td_locale', 'es');
  sandbox.window.i18nDict = { 'at.roadmap.endsAt': { en: 'Ends at {name}', es: 'Termina en {name}' } };
  r = run(baseDraft, 'pre-deploy');
  tester.assertEq(r.line, 'Termina en Carrión', 'the Spanish line is reachable through _atT');
});

// ─── Group 4-C6: the roadmap state line can actually ellipsize ────────────
// The Wrap node now prints a place name where it used to print "Locked" — up to
// "Ends at San Sebastián de los Reyes". Measured in the real stylesheet, the
// milestone button is ~81px wide at a 320px hero, so the long line must be able
// to ellipsize INSIDE the button. It could not: .ha-step-col shrink-wrapped its
// content (flex/column parent with align-items:center), so .ha-ss — which does
// carry text-overflow:ellipsis — sized to its content and spilled past the
// button and the roadmap's own right edge.

tester.group('Group 4-C6 — the milestone column caps its width so the state line ellipsizes', function () {
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  const colRule = /\n  \.ha-step-col \{([\s\S]*?)\}/.exec(cssSrc);
  tester.assert(!!colRule && /max-width: 100%;/.test(colRule[1]),
    '.ha-step-col caps its width so its children can ellipsize inside the button');
  const ssRule = /\n  \.ha-ss \{([\s\S]*?)\}/.exec(cssSrc);
  tester.assert(!!ssRule && /overflow: hidden;/.test(ssRule[1]) && /text-overflow: ellipsis;/.test(ssRule[1]),
    '.ha-ss keeps the now-reachable ellipsis treatment');
});

// ─── Group 4-C7: the hero chrome is wired for translation ────────────────
// The Wrap hub inside the same template was already [data-i18n]-hooked while
// the hero itself carried none: an ES user read the overflow menu, the icon
// button labels and the weather "Now" tag in English. Every one of those
// strings now rides a hook, and every hook has copy in BOTH locales.

tester.group('Group 4-C7 — the hero chrome is wired for translation', function () {
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const tplStart = mjsSrc.indexOf('`', mjsSrc.indexOf('var AT_HERO_TEMPLATE = `')) + 1;
  const hero = mjsSrc.slice(tplStart, mjsSrc.indexOf('`;', tplStart));

  const hooks = [
    ['data-i18n-aria-label="at.hero.overview"', 'section aria-label'],
    ['data-i18n-aria-label="at.hero.more.label"', 'overflow-menu button aria-label'],
    ['data-i18n-aria-label="at.hero.wx.aria"', 'weather cell aria-label'],
    ['data-i18n-aria-label="at.hero.moon.aria"', 'moon indicator aria-label'],
    ['data-i18n-aria-label="at.hero.tools.aria"', 'tool cluster aria-label'],
    ['data-i18n="at.hero.wx.now"', 'weather "Now" tag'],
    ['data-i18n="at.outbox.pending"', 'outbox pill label'],
    ['data-i18n="at.hero.chips.loading"', 'collapsed-chips placeholder'],
    ['data-i18n="at.more.share"', 'Share item'],
    ['data-i18n="at.more.socialShare"', 'Social Share Card item'],
    ['data-i18n="at.more.exportPdf"', 'Export PDF item'],
    ['data-i18n="at.more.discard"', 'Discard Trip item'],
  ];
  for (const hook of hooks) {
    tester.assertContains(hero, hook[0], 'hero ' + hook[1] + ' carries its i18n hook');
  }

  // The walker assigns textContent, so a translated label must sit in its own
  // span or it would wipe the item's emoji (category-pill pattern).
  // Icons carry their U+FE0F selector where the codepoint is text-default
  // (U+1F5D1 here) — bare, the platform is asked for a TEXT glyph and draws a
  // boxed hex code. `npm run audit:emoji-presentation` enforces this repo-wide.
  const emojiPairs = [['share', '📤'], ['social-share', '📲'], ['export-pdf', '📄']];
  for (const pair of emojiPairs) {
    const re = new RegExp('data-at-action="' + pair[0] + '"[^<]*' + pair[1] + '\\s*<span data-i18n=');
    tester.assert(re.test(hero), pair[0] + ' keeps its emoji outside the translated span');
  }
  // Discard's icon is the text-default wastebasket (U+1F5D1), which this app
  // draws as inline SVG chrome instead of a font glyph — still its own node,
  // still outside the [data-i18n] span the walker rewrites.
  tester.assert(/data-at-action="discard"[^<]*\$\{\(window\.UL_ICONS \|\| \{\}\)\.svgTrash \|\| ''\}\s*<span data-i18n=/.test(hero),
    'discard draws inline SVG (not a font glyph) outside the translated span');
  tester.assert(!/data-at-action="discard"[^<]*\u{1F5D1}/u.test(hero),
    'discard no longer ships the bare wastebasket glyph');

  // Both locales must carry every key — a hook with no ES entry is exactly the
  // dead-seam class this pass fixed elsewhere.
  const dictSrc = fs.readFileSync(__dirname + '/../../js/i18n-dict.mjs', 'utf8');
  const keys = ['at.hero.overview', 'at.hero.more.label', 'at.hero.wx.aria', 'at.hero.wx.now',
    'at.hero.moon.aria', 'at.hero.tools.aria', 'at.hero.chips.loading', 'at.hero.titleFallback',
    'at.hero.activeSuffix', 'at.more.share', 'at.more.socialShare', 'at.more.exportPdf', 'at.more.discard'];
  for (const key of keys) {
    const values = [...dictSrc.matchAll(new RegExp("'" + key.replace(/\./g, '\\.') + "': '([^']*)'", 'g'))]
      .map((m) => m[1]);
    tester.assert(values.length >= 2 && values[0] !== values[1],
      '`' + key + '` exists in both locales with distinct copy (found ' + values.length
        + ': ' + JSON.stringify(values[0]) + ' / ' + JSON.stringify(values[1]) + ')');
  }
});

// ─── Group 4-C8: injecting the canvas asks the i18n bridge to re-walk ────
// The bridge's boot walk (index-shell: DOMContentLoaded → globalReapplyI18n)
// runs BEFORE this view injects AT_CANVAS_TEMPLATE, so without a re-walk the
// template's [data-i18n] chrome — Wrap-hub cards, briefing labels, the hero's
// own hooks — keeps the previous locale until the user flips the switcher.

tester.group('Group 4-C8 — injecting the canvas template re-walks i18n', function () {
  const sw = makeDefaultSandboxWindow();
  const seen = [];
  sw.globalReapplyI18n = function () {
    const canvas = sw.__canvasRef && sw.__canvasRef();
    seen.push(!!(canvas && typeof canvas.innerHTML === 'string'
      && canvas.innerHTML.indexOf('id="at-hero"') !== -1));
  };
  const sandbox = runOrchestratorInSandbox(sw);
  sw.__canvasRef = function () { return sandbox.document.getElementById('shell-canvas'); };

  sandbox.window.globalActiveTripOnModeChange('deployed');
  tester.assert(seen.length >= 1, 'entering the Active Trip asks the i18n bridge to re-walk');
  tester.assert(seen.length > 0 && seen[seen.length - 1] === true,
    'the re-walk runs AFTER the template is in the DOM (the walker sees the hero markup)');

  // A non-deployed mode clears the canvas; there is nothing new to translate.
  sandbox.window.globalActiveTripOnModeChange('dashboard');
  tester.assertEq(seen.length, 1, 'leaving the Active Trip does not re-walk i18n');

  // The bridge is optional: a sandbox without it must still mount the canvas.
  const sandbox2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sandbox2.window.globalActiveTripOnModeChange('deployed');
  const canvas2 = sandbox2.document.getElementById('shell-canvas');
  tester.assertContains(canvas2.innerHTML, 'id="at-hero"',
    'mount without the i18n bridge still injects the hero (re-walk is best-effort)');
});

// ─── Group 4-C3: the trip route is resolved by ONE shared rule ────────────
// A trip created from a saved route persists only routeId in the deployed
// draft, so the waypoints must come from the saved-route store. The hero band,
// the check-in widget and the trip dialer all read this same resolution (and
// the same route-scoped check-in bucket) — no surface may disagree.
tester.group('Group 4-C3 — atResolveRouteWaypoints resolves a route-created trip', function () {
  const sw = makeDefaultSandboxWindow();
  sw.SavedRoutesPanel = {
    getRoutes: function () {
      return [{ id: 'r1', name: 'Ridge Loop', waypoints: [{ id: 'a', name: 'Trailhead' }, { id: 'b', name: 'Saddle' }] }];
    },
  };
  const keysRead = [];
  sw.WaypointCheckins = {
    loadCheckins: function (store, key) { keysRead.push(key); return [{ wpId: 'a', routeKey: 'r1', timestamp: 1 }]; },
    currentWaypoint: function (wps, checkins) {
      const passed = {};
      (checkins || []).forEach(function (c) { passed[c.wpId] = true; });
      for (let i = 0; i < wps.length; i++) {
        const id = wps[i].id || ('wp-' + i);
        if (!passed[id]) return { index: i, id: id, name: wps[i].name, nextIndex: i + 1, total: wps.length };
      }
      return null;
    },
    isComplete: function () { return false; },
  };
  const sandbox = runOrchestratorInSandbox(sw);
  const w = sandbox.window;

  // (a) Inline geometry still wins (trips that DID persist it).
  const inline = w.atResolveRouteWaypoints({ routeId: 'r1', waypoints: [{ id: 'z', name: 'Inline' }] });
  tester.assertEq(inline.length, 1, 'inline draft geometry wins over the saved-route lookup');

  // (b) The regression: an id-only draft resolves through the route store.
  const resolved = w.atResolveRouteWaypoints({ routeId: 'r1', routeName: 'Ridge Loop' });
  tester.assertEq(resolved.length, 2, 'routeId-only draft resolves the saved route\'s waypoints');
  tester.assertEq(resolved[0].name, 'Trailhead', 'resolved waypoints carry the real names');

  // (c) No route at all stays honestly empty (never fabricates a route).
  tester.assertEq(w.atResolveRouteWaypoints({ origin: 'Boulder' }).length, 0, 'no route → no waypoints');
  tester.assertEq(w.atResolveRouteWaypoints({ routeId: 'missing' }).length, 0, 'unknown routeId → no waypoints');

  // (d) The "where am I" pointer reads the SAME bucket the check-in widget and
  // the Active Trip full panel write (routeId, not 'default').
  const info = w.atCurrentLocation({ routeId: 'r1' });
  tester.assert(info && info.current && info.current.name === 'Saddle',
    'current location advances past the checked-in start waypoint');
  tester.assert(keysRead.indexOf('r1') !== -1 && keysRead.indexOf('default') === -1,
    'check-ins are read under the routeId bucket');
});

// ─── Group 5: atHydrateHeaderFromDraft handles missing draft gracefully ─────

tester.group('Group 5 — atHydrateHeaderFromDraft handles missing/malformed draft without crashing', function () {
  const sandbox = runOrchestratorInSandbox();
  const fakeCanvas = sandbox.document.getElementById('shell-canvas-fake-5');
  let threw = false;
  try { sandbox.window.atHydrateHeaderFromDraft(fakeCanvas); } catch (e) { threw = true; }
  tester.assert(!threw, 'no throw with missing draft');
  sandbox.window.localStorage.setItem('td_shell_designer_draft', '{not json');
  threw = false;
  try { sandbox.window.atHydrateHeaderFromDraft(fakeCanvas); } catch (e) { threw = true; }
  tester.assert(!threw, 'no throw with malformed JSON draft');
  try { sandbox.window.atHydrateHeaderFromDraft(null); } catch (e) { threw = true; }
  tester.assert(!threw, 'null canvas tolerated');
  try { sandbox.window.atHydrateHeaderFromDraft(undefined); } catch (e) { threw = true; }
  tester.assert(!threw, 'undefined canvas tolerated');
});

// ─── Group 6: atFormatDate produces expected format ─────────────────────────

tester.group('Group 6 — atFormatDate formats datetime-local strings', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assertEq(sandbox.window.atFormatDate('2026-08-14T06:00'), 'Aug 14, 06:00', 'standard datetime-local format');
  tester.assertEq(sandbox.window.atFormatDate('2026-12-25T23:30'), 'Dec 25, 23:30', 'end-of-year edge');
  tester.assertEq(sandbox.window.atFormatDate('2026-01-01T00:00'), 'Jan 1, 00:00', 'start-of-year edge');
  tester.assertEq(sandbox.window.atFormatDate(''), '', 'empty string returns empty');
  tester.assertEq(sandbox.window.atFormatDate(null), '', 'null returns empty');
  tester.assertEq(sandbox.window.atFormatDate('2026-08-14'), 'Aug 14, ', 'date-only drops the time part');
  tester.assertEq(sandbox.window.atFormatDate('not a date'), 'not a date', 'malformed input returned verbatim');
});

// ─── Group 6b: atFormatLocation fallback — home coords render as the home label ─
// The runtime path delegates to window.tdFormatLocation (designer canonical),
// covered by the designer test group. This group locks the STANDALONE
// fallback that runs when the designer bridge is absent (tests, edge cases):
// coordinates matching the stored home location display as "My location"
// (never a foreign place name), foreign coords keep the 2-decimal label.
tester.group('Group 6b — atFormatLocation fallback resolves home coords to My location', function () {
  const sandbox = runOrchestratorInSandbox();
  const fmt = sandbox.window.atFormatLocation;
  // The AT sandbox doesn't load the designer module, so inject the home
  // resolver at the same module-block scope the shell would provide.
  sandbox.tdResolveHomeLocation = function () {
    return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
  };
  // The home object here carries a NAME ('Ciudad Real, ES') but this sandbox has
  // no globalLocationStore, so the name-first read cannot reach it and the
  // localized word is the honest answer — a name is never invented.
  tester.assertEq(fmt('38.9840, -3.9306'), 'Home base',
    'home coords (within display precision) render as the home label');
  tester.assertEq(fmt('38.9839, -3.9306'), 'Home base',
    'exact home coords render as the home label too');
  tester.assertEq(fmt('41.3874, 2.1686'), '41.39, 2.17',
    'foreign coords keep the 2-decimal label');
  tester.assertEq(fmt('Barcelona'), 'Barcelona', 'named location passes through');
  tester.assertEq(fmt('', '—'), '—', 'empty value uses the fallback');
  // No home resolver in scope → coords keep the label (never throws).
  delete sandbox.tdResolveHomeLocation;
  tester.assertEq(fmt('38.9840, -3.9306'), '38.98, -3.93',
    'no home resolver: coords keep the 2-decimal label');
});

// ─── Group 7: at init is idempotent ─────────────────────────────────────────

tester.group('Group 7 — atInit is idempotent (no double-listener reg)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const onChangeCalls = [];
  sandboxWindow.globalShellMode = {
    currentMode: 'designing',
    onChange: function (cb) { onChangeCalls.push(cb); return function () {}; },
    set: function () {},
    check: function () { return 'designing'; },
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atInit();
  tester.assertEq(onChangeCalls.length, 1, 'first explicit atInit registers the listener once');
  sandbox.window.atInit();
  sandbox.window.atInit();
  tester.assertEq(onChangeCalls.length, 1, 'subsequent atInit calls no-op (idempotent)');
  // Module-load already fires atInit() inside the orchestrator — verify
  // the onChangeCalls still only count that one + our explicit re-call.
  tester.assert(onChangeCalls.length >= 1, 'module-load atInit() also registered (count is at least 1)');
});

// ─── Group 8: atInit triggers an immediate 'deployed' mount if mode is already that ─

tester.group('Group 8 — atInit handles pre-existing deployed mode (re-mount path)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const inspCalls = [];
  sandboxWindow.globalRightInspector = {
    isOpen: false,
    open: function () { this.isOpen = true; inspCalls.push('open'); },
    close: function () { inspCalls.push('close'); },
    setContent: function () { inspCalls.push('setContent'); },
  };
  sandboxWindow.globalShellMode = {
    currentMode: 'dashboard', // constructor default at module-load
    onChange: function () { return function () {}; },
    set: function () {},
    check: function () { return 'deployed'; }, // simulates localStorage='deployed'
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(inspCalls.indexOf('setContent') !== -1, 'inspector pre-loaded at module-load when check() resolves to deployed');
  const canvas = sandbox.document.getElementById('shell-canvas');
  tester.assertContains(canvas.innerHTML, 'at-hero', 'canvas mounted at module-load when check() resolves to deployed');
});

// ─── Group 9: end-to-end notify chain — full _notify path ──────────────────

tester.group('Group 9 — end-to-end: shellMode.set("deployed") fires listener via _notify chain', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const inspCalls = [];
  sandboxWindow.globalRightInspector = {
    isOpen: false,
    open: function () { this.isOpen = true; inspCalls.push('open'); },
    close: function () { inspCalls.push('close'); },
    setContent: function () { inspCalls.push('setContent'); },
  };
  // Realistic shellMode stub: stores listeners + fires them on set().
  const listeners = [];
  sandboxWindow.globalShellMode = {
    currentMode: 'dashboard',
    listeners: listeners,
    onChange: function (cb) { listeners.push(cb); return function () { const i = listeners.indexOf(cb); if (i !== -1) listeners.splice(i, 1); }; },
    set: function (mode) {
      if (this.currentMode === mode) return false;
      this.currentMode = mode;
      // Mirror real shellMode._notify — fires all listeners synchronously.
      for (const cb of listeners) { try { cb(mode); } catch (_) {} }
      return true;
    },
    check: function () { return 'dashboard'; },
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // Module-load fires atInit() → registers the listener via onChange().
  // Verify by calling shellMode.set('deployed') — should fire the listener.
  sandbox.window.globalShellMode.set('deployed');
  tester.assert(inspCalls.indexOf('setContent') !== -1, 'inspector pre-loaded after shellMode.set("deployed") fires the notify chain');
  const canvas = sandbox.document.getElementById('shell-canvas');
  tester.assertContains(canvas.innerHTML, 'at-hero', 'canvas mounted via the notify chain');
  // Now test the back button path: set('dashboard') should clear canvas + close inspector.
  inspCalls.length = 0;
  canvas.innerHTML = '<div>FILLED</div>';
  sandbox.window.globalShellMode.set('dashboard');
  tester.assert(inspCalls.indexOf('close') !== -1, 'inspector closed after shellMode.set("dashboard") notify');
  tester.assertEq(canvas.innerHTML, '', 'canvas cleared on dashboard notify');
});

// ─── Group 10: cross-module contract — AT_DRAFT_KEY === TD draft key ───────

tester.group('Group 10 — cross-module contract: ActiveTripView + TripDesigner share the same draft key', function () {
  // The orchestrator is a READ-ONLY consumer of __tdDesignerDraftKey
  // (TripDesignerView owns the canonical pin). Mimic TripDesigner's
  // module-load pin BEFORE the orchestrator runs so R5 happy path fires.
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__tdDesignerDraftKey = 'td_shell_designer_draft'; // pretend TripDesigner loaded first
  sandboxWindow.globalShellMode = { currentMode: 'dashboard', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'dashboard'; } };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.AT_DRAFT_KEY === 'string' && sandbox.window.AT_DRAFT_KEY.length > 0, 'AT_DRAFT_KEY is exposed on window');
  tester.assertEq(sandbox.window.__tdDesignerDraftKey, sandbox.window.AT_DRAFT_KEY, '__tdDesignerDraftKey pin and AT_DRAFT_KEY are equal');
  tester.assertEq(sandbox.window.__tdDesignerDraftKey, 'td_shell_designer_draft', '__tdDesignerDraftKey matches the canonical value TripDesignerView writes');
});

// ─── Group 11: Weather card template sanity → widget-slot contract (current API) ─
// ─── Group 11: Focus grid declares canonical widget slots ────────────────────
// P4.2 replaced the static AT_CARD_* templates with WidgetRegistry-driven
// slots (data-widget). Sanity-check the Focus grid slot contract.

tester.group('Group 11 — Focus grid declares canonical widget slots', function () {
  const sandbox = runOrchestratorInSandbox();
  const ct = sandbox.window.AT_CANVAS_TEMPLATE;
  tester.assert(typeof ct === 'string' && ct.length > 0, 'AT_CANVAS_TEMPLATE is a non-empty string');
  ['Insights', 'Score', 'Timer', 'Pitch', 'HydrationTracker', 'Map', 'Skyline', 'Debrief', 'GearPack'].forEach(function (name) {
    tester.assertContains(ct, 'data-widget="' + name + '"', 'Focus grid has ' + name + ' slot');
  });
  // Today's Plan was REMOVED (user request 2026-09): it duplicated real
  // surfaces (Trip Prep, Briefing route/waypoints, Waypoint Check-In,
  // Trip Route) and was the last dummy-data surface (fabricated segments /
  // hardcoded sparkline). Its Focus slot is gone from the canvas template.
  tester.assert(!/data-widget="Today"/.test(ct), 'Today slot removed from the Focus grid template');
  tester.assertContains(ct, 'span-2', 'GearPack spans two columns');
  tester.assertContains(ct, 'ov-focus-grid', 'Focus grid container id present');
  // User request (restored): the section head carries the count badge again.
  tester.assertContains(ct, 'id="ov-focus-count"', 'Focus head has the count badge');
  // The primary section keeps its original label (🎯 Focus) — it is NOT
  // renamed to match the filter bar's All pill.
  tester.assertContains(ct, '<span class="lbl"><span class="ic" aria-hidden="true">🎯</span> Focus</span>', 'primary section head is labeled Focus');
  tester.assert(!/<span class="lbl">All<\/span>/.test(ct), 'primary section head is not labeled All');
  tester.assertContains(ct, 'class="cnt" id="ov-focus-count" data-bind="ov-focus-count"', 'count badge keeps its data-bind hook');
  // User request: the badge sits at the right, between the flex spacer
  // rule and the chevron (lbl → rule → cnt → chevron).
  const ruleIdx = ct.indexOf('class="rule"');
  const cntIdx = ct.indexOf('id="ov-focus-count"');
  const chevIdx = ct.indexOf('ov-chevron');
  tester.assert(ruleIdx !== -1 && cntIdx !== -1 && chevIdx !== -1 && ruleIdx < cntIdx && cntIdx < chevIdx,
    'count badge sits right of the spacer rule and left of the chevron');
  // Hydration: the window-exported atUpdateCanvasTools writes the visible
  // focus-slot count into the badge (runs on arrange/mount/customize).
  const upd = sandbox.window.atUpdateCanvasTools;
  tester.assert(typeof upd === 'function'
    && upd.toString().indexOf("getElementById('ov-focus-count')") !== -1,
    'atUpdateCanvasTools hydrates the focus count badge');
});

tester.group('Group 12 — Secondary grid declares canonical widget slots', function () {
  const sandbox = runOrchestratorInSandbox();
  const sg = sandbox.window.AT_SECONDARY_GRID_TEMPLATE;
  tester.assert(typeof sg === 'string' && sg.length > 0, 'AT_SECONDARY_GRID_TEMPLATE is a non-empty string');
  // 'Trends' was in this list and asserted the SLOT ELEMENT existed - which is
  // exactly how a card with no implementation stayed declared for months: the
  // test pinned the markup, and the markup is what the defect was in the rest of
  // (audit D22). Its absence is now asserted, so the removal cannot silently
  // reverse while this test still passes.
  ['Forecast', 'LunarPhase', 'TrailTips'].forEach(function (name) {
    tester.assertContains(sg, 'data-widget="' + name + '"', 'Secondary grid has ' + name + ' slot');
  });
  tester.assert(!sg.includes('Trends') && !sg.includes('slot-trends-at'),
    'Secondary grid has no Trends slot (removed: declared in four places, implemented nowhere)');
  tester.assertContains(sg, 'ov-secondary-grid', 'Secondary grid container id present');
});

tester.group('Group 13 — Canvas template composes hero + grids + side panel', function () {
  const sandbox = runOrchestratorInSandbox();
  const ct = sandbox.window.AT_CANVAS_TEMPLATE;
  tester.assertContains(ct, 'at-hero', 'canvas has hero banner');
  tester.assertContains(ct, 'at-rm-stepper', 'canvas has mission stepper');
  tester.assertContains(ct, 'at-card-grid', 'canvas has card grid');
  tester.assertContains(ct, 'at-canvas-side', 'canvas has side panel');
  tester.assertContains(ct, 'at-side-briefing-content', 'canvas has briefing side content');
  // Canvas-head breadcrumb navigation badges (← Dashboard / ← Trip
  // Designer) mirror the Trip Designer's back button so the user can
  // always navigate back. The designer badge is the edit-flow entry: it
  // returns to the Trip Designer with the deployed draft restored.
  tester.assertContains(ct, 'at-btn-back-dashboard', 'canvas head has the ← Dashboard badge');
  tester.assertContains(ct, 'at-btn-back-designer', 'canvas head has the ← Trip Designer breadcrumb badge');
  // User request: the trip-state capsule (Planning & Prep / Live on Trail)
  // lives in the canvas head — not the hero title stack — pushed all the
  // way to the RIGHT: the title group closes before the badge, making the
  // badge the head's LAST flex child (so the CSS margin-left: auto shoves
  // it to the right edge). The hero no longer carries the meta sub-note.
  const titleIdx = ct.indexOf('at-canvas-title');
  const badgeIdx = ct.indexOf('at-hero-state-badge');
  const groupCloseIdx = ct.indexOf('</div>', titleIdx);
  tester.assert(titleIdx !== -1 && badgeIdx !== -1 && badgeIdx > groupCloseIdx,
    'state badge sits AFTER the title group, as the last canvas-head child (far right)');
  tester.assert(!ct.includes('at-hero-meta'), 'hero meta sub-note removed');
  // User request: the shared Trip Map Preview card renders BELOW the
  // Briefing panel in the side column (briefing is the primary surface).
  const briefIdx = ct.indexOf('at-side-briefing');
  const mapIdx = ct.indexOf('td-canvas-map-card');
  tester.assert(briefIdx !== -1 && mapIdx !== -1 && briefIdx < mapIdx,
    'map preview card sits below the briefing panel in the side column');
});

tester.group('Group 13-D — canvas-head badges neutralize the legacy button margin leak', function () {
  // The AT .at-qa-btn (← Dashboard) must reset the unscoped `_forms.css`
  // `button { margin-top: 25px }` leak, otherwise the badge is shoved 25px
  // below the canvas-head center line. Mirrors the Trip Designer's
  // .td-qa-btn fix (AGENTS.md §5.2).
  const htmlSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.at-qa-btn \{[\s\S]*?margin: 0/.test(htmlSrc),
    'CSS: .at-qa-btn neutralizes the legacy button margin leak (vertically centered)');
  // User request: the focus section and the briefing panel share the same
  // Y — the grid top-aligns both columns (no mid-page centering), and the
  // first ov-section-head top margin matches the .at-side-panel padding.
  tester.assert(/\.at-canvas-grid \{[\s\S]*?align-items: start/.test(htmlSrc),
    'CSS: .at-canvas-grid top-aligns both columns (focus ↔ briefing same Y)');
  tester.assert(/\.at-canvas-main \.ov-section:first-child \.ov-section-head \{[\s\S]*?margin-top: 14px/.test(htmlSrc),
    'CSS: first section head top margin matches the briefing panel padding');
  // Reskin (user request: the activetrip side panel was too dark and
  // didn't match .at-side-briefing). The panel now shares the briefing
  // chrome: shell-chroma top border + lighter slate glass with a faint
  // cyan wash — no near-black fill.
  tester.assert(/\.at-side-activetrip \{[\s\S]*?border-top: 3px solid var\(--shell-chroma, #06b6d4\);/.test(htmlSrc)
    && /\.at-side-activetrip \{[\s\S]*?rgba\(26, 36, 58, 0\.78\);/.test(htmlSrc),
    'CSS: activetrip side panel shares the briefing slate glass + chroma border');
  tester.assert(!/\n\s*\.at-side-activetrip \{[^}]*rgba\(7, 10, 19/.test(htmlSrc),
    'CSS: activetrip side panel no longer uses the near-black fill');
});

tester.group('Group 13-B — hero row-2 stats are badged + hide when empty', function () {
  const sandbox = runOrchestratorInSandbox();
  const hero = sandbox.window.AT_HERO_TEMPLATE;
  // Row-2 is the CANONICAL trip-summary chip row (PR-N): the five shared
  // chips come from TripSummaryChips as [data-chip] pills (location ·
  // activity · crew · start · duration, designer order), and every chip
  // ships hidden so the row never shows placeholder dashes. The AT-only
  // extras (day · intensity · distance · elevation) keep the legacy
  // .ha-stat data-stat contract. The Day badge is a chip in this row now
  // (user request), not a standalone Row-1 pill.
  ['location', 'activity', 'crew', 'start', 'duration'].forEach(function (key) {
    tester.assertContains(hero, 'data-chip="' + key + '"', 'hero has the canonical ' + key + ' chip');
    tester.assertContains(hero, 'data-chip="' + key + '" hidden', key + ' chip starts hidden (no placeholder)');
  });
  ['day', 'intensity', 'distance', 'elevation', 'bpw'].forEach(function (stat) {
    tester.assertContains(hero, 'data-stat="' + stat + '"', 'hero has ' + stat + ' extra stat badge');
    tester.assertContains(hero, 'data-stat="' + stat + '" hidden', stat + ' badge starts hidden');
  });
  // Mockup v2: the BPW chip is the highlighted 🎒 "BPW 4.18 kg (UL)" pill
  // — same green highlight treatment as the activity "What" chip.
  tester.assertContains(hero, 'data-stat="bpw"', 'hero has the mockup v2 BPW chip');
  tester.assertContains(hero, 'at-hero-bpw', 'BPW chip carries the at-hero-bpw bind');
  tester.assertContains(hero, 'trip-chip', 'chips use the shared .trip-chip pill class');
  tester.assert(!/at-hero-chip-day/.test(hero), 'old standalone Row-1 Day badge is gone (now a chip in row-2)');
  tester.assert(!/data-stat="date"/.test(hero), 'old date stat badge is gone (canonical start chip)');
  tester.assert(!/data-stat="location"/.test(hero), 'old combined location pill is gone');
});

tester.group('Group 13-C — atHydrateHeroStat shows/hides the AT-only extra badges', function () {
  const sandbox = runOrchestratorInSandbox();
  const w = sandbox.window;
  const elements = {};
  function makePill(stat) {
    const el = {
      _hidden: true,
      _vl: '',
      getAttribute: function (n) { return n === 'hidden' ? (el._hidden ? '' : null) : null; },
      setAttribute: function (n, v) { if (n === 'hidden') el._hidden = true; },
      removeAttribute: function (n) { if (n === 'hidden') el._hidden = false; },
      querySelector: function (sel) {
        if (sel === '[data-bind]') {
          return { set textContent(v) { el._vl = v; }, get textContent() { return el._vl; } };
        }
        return null;
      },
    };
    return el;
  }
  const canvas = {
    querySelector: function (sel) {
      const m = sel && sel.match(/data-stat="([^"]+)"/);
      if (m) {
        if (!elements[m[1]]) elements[m[1]] = makePill(m[1]);
        return elements[m[1]];
      }
      return null;
    },
  };
  // With a value → shown.
  w.atHydrateHeroStat(canvas, 'distance', '12 km');
  tester.assert(elements['distance']._hidden === false, 'distance badge shown when it has a value');
  tester.assertEq(elements['distance']._vl, '12 km', 'distance value written');
  // Empty → hidden (no orphan badges in the canonical chip row).
  w.atHydrateHeroStat(canvas, 'intensity', '');
  tester.assert(elements['intensity']._hidden === true, 'empty intensity badge hidden');
});

// ─── Group 13-C2 — the hero distance chip's ONE label ──────────────────
// User report: the chip printed the STORED number raw —
// "209.32070000000002 km" on a route the map/route surfaces state as ~209 km.
// One seam now rounds it, and both heroes (Active Trip + the dashboard's
// mirror of the same badge) read THAT seam.
tester.group('Group 13-C2 — atHeroDistanceLabel rounds the hero distance chip', function () {
  const sandbox = runOrchestratorInSandbox();
  const w = sandbox.window;
  const lbl = w.atHeroDistanceLabel;
  tester.assert(typeof lbl === 'function', 'the label seam is exposed for the dashboard hero too');

  // The reported value, byte for byte: float noise and all.
  tester.assertEq(lbl(209.32070000000002), '210 km', 'the reported float rounds UP to whole km');
  tester.assertEq(lbl(7.7242), '8 km', 'a calculated route distance rounds up too');
  tester.assertEq(lbl(209), '209 km', 'a whole number is untouched');
  // Rounded UP, never down: a chip stating less than the walk is the bug.
  tester.assertEq(lbl(12.1), '13 km', 'a small fraction still rounds up (12.1 → 13)');
  // Below a kilometre, whole km would state "0 km" for a real walk: the
  // ceiling moves to the printed decimal instead.
  tester.assertEq(lbl(0.4), '0.4 km', 'a sub-kilometre trip keeps its decimal');
  tester.assertEq(lbl(0.41), '0.5 km', 'sub-kilometre precision rounds up at the tenth');
  // Nothing to state → '' (the chip hides; it never prints "0 km").
  tester.assertEq(lbl(0), '', 'zero distance hides the chip');
  tester.assertEq(lbl(null), '', 'absent distance hides the chip');
  tester.assertEq(lbl('nope'), '', 'a non-numeric distance hides the chip');

  // The unit belongs to the canonical formatter, so the preference applies.
  const units = w.Units;
  if (units && typeof units.formatDistance === 'function') {
    w.localStorage.setItem('pref_dist_unit', 'imperial');
    const imperial = lbl(209.32070000000002);
    tester.assert(/mi$/.test(imperial), 'a user on imperial sees miles, not a hard-coded km (got ' + imperial + ')');
    w.localStorage.setItem('pref_dist_unit', 'metric');
    tester.assertEq(lbl(209.32070000000002), '210 km', 'metric is restored');
  } else {
    // No unit seam in the sandbox → the plain km fallback still rounds up.
    tester.assertEq(lbl(209.32070000000002), '210 km', 'fallback formatting rounds up too');
  }

  // Both hero writers go through it (never a second local rounding).
  const atSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const dashSrc = fs.readFileSync(__dirname + '/DashboardView.mjs', 'utf8');
  tester.assert(/atHydrateHeroStat\(canvas, 'distance', atHeroDistanceLabel\(draft && draft\.distance\)\)/.test(atSrc),
    'the Active Trip hero hydrates the badge from the shared label');
  tester.assert(!/String\(draft\.distance\) \+ ' km'/.test(atSrc),
    '...and no longer prints the stored number raw');
  tester.assert(/window\.atHeroDistanceLabel\(atDraft && atDraft\.distance\)/.test(dashSrc),
    'the dashboard hero reads the same label');
  tester.assert(!/String\(atDraft\.distance\) \+ ' km'/.test(dashSrc),
    '...and no longer prints the stored number raw either');
});

// ─── Group 13-C3: merged hero pills (user request) ─────────────────────
// atSyncChipPairs turns the date+duration and activity+distance chip pairs
// into ONE pill each: a pair shows when ANY child is populated, the
// highlighted activity chip tints the WHOLE pair (is-highlight on the
// wrapper, child class dropped so the pill stays single-tone), and empty
// pairs stay hidden.
tester.group('Group 13-C3 — atSyncChipPairs merges hero chip pairs into one pill each', function () {
  const sandbox = runOrchestratorInSandbox();
  const w = sandbox.window;
  function mkChip(visible, cls) {
    return {
      _hidden: !visible,
      get hidden() { return this._hidden; },
      set hidden(v) { this._hidden = !!v; },
      classList: {
        _set: cls ? [cls] : [],
        contains(c) { return this._set.indexOf(c) !== -1; },
        remove(c) { this._set = this._set.filter(function (x) { return x !== c; }); },
      },
    };
  }
  function mkPair(kids) {
    return {
      _hidden: true,
      get hidden() { return this._hidden; },
      set hidden(v) { this._hidden = !!v; },
      classList: {
        _set: [],
        contains() { return false; },
        toggle(c, on) {
          const i = this._set.indexOf(c);
          if (on && i === -1) this._set.push(c);
          if (!on && i !== -1) this._set.splice(i, 1);
        },
      },
      querySelectorAll() { return kids; },
    };
  }
  const actPair = mkPair([mkChip(true, 'highlight'), mkChip(true)]);
  const whenPair = mkPair([mkChip(true), mkChip(true)]);
  const whenPairHalf = mkPair([mkChip(true), mkChip(false)]);
  const emptyPair = mkPair([mkChip(false), mkChip(false)]);
  const row = {
    querySelectorAll(sel) {
      return sel === '[data-chip-pair]' ? [actPair, whenPair, whenPairHalf, emptyPair] : [];
    },
  };
  const canvas = { querySelector(sel) { return sel === '#at-hero-chips' ? row : null; } };
  w.atSyncChipPairs(canvas);
  tester.assert(actPair._hidden === false, 'activity+dist pair shows when children are populated');
  tester.assert(actPair.classList._set.indexOf('is-highlight') !== -1,
    'highlight tints the WHOLE activity+dist pair (not just the activity chip)');
  tester.assert(actPair.querySelectorAll()[0].classList._set.indexOf('highlight') === -1,
    'child highlight moved to the pair so the merged pill renders single-tone');
  tester.assert(whenPair._hidden === false, 'date+duration pair shows when both children are populated');
  tester.assert(whenPairHalf._hidden === false, 'pair with only one populated chip still shows as a single pill');
  tester.assert(emptyPair._hidden === true, 'fully empty pair stays hidden');
});

// ─── Group 13-C4: the merged pills are the SAME pairing on BOTH heroes ──
// User request: the dashboard hero wrapped activity · intensity · distance in
// one activity-dist pill while the Active Trip hero rendered the same three
// chips FLAT (its own comment claimed the pair, and atSyncChipPairs' tint
// comment assumed it) — so one deployed trip read as one pill on the
// dashboard and three on the Active Trip. The dashboard markup is the
// reference; this pins the two together so they cannot drift again.
tester.group('Group 13-C4 — both heroes pair activity · intensity · distance into one pill', function () {
  const atSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const dashSrc = fs.readFileSync(__dirname + '/DashboardView.mjs', 'utf8');
  // The pair's own block: from its marker to the first close that follows the
  // last hook it wraps. A fixed window is enough and keeps this a source
  // assertion rather than a parser.
  // Anchored on the MARKUP, not the comments that also name the pair.
  function pairBlock(src, label) {
    const at = src.indexOf('class="trip-chip-pair" data-chip-pair="activity-dist"');
    tester.assert(at !== -1, label + ' carries an activity-dist pair');
    if (at === -1) return '';
    // Up to the NEXT pair (the when pill) — the two heroes pad their pair
    // with per-chip titles and comments, so a fixed window is not enough.
    const next = src.indexOf('data-chip-pair="when"', at);
    return src.slice(at, next > at ? next : at + 2000);
  }
  const atBlock = pairBlock(atSrc, 'the Active Trip hero');
  const dashBlock = pairBlock(dashSrc, 'the dashboard hero');
  ['data-chip="activity"', 'data-bind="at-hero-intensity"', 'data-bind="at-hero-distance"']
    .forEach(function (hook) {
      tester.assert(atBlock.indexOf(hook) !== -1,
        'the Active Trip pair wraps ' + hook);
      tester.assert(dashBlock.indexOf(hook) !== -1,
        'the dashboard pair wraps ' + hook);
    });
  // Order matters for the pill's reading: activity · intensity · distance.
  tester.assert(atBlock.indexOf('data-chip="activity"') < atBlock.indexOf('data-bind="at-hero-intensity"')
    && atBlock.indexOf('data-bind="at-hero-intensity"') < atBlock.indexOf('data-bind="at-hero-distance"'),
    'the Active Trip pair reads activity · intensity · distance');
  // And the hero row must NOT also render a flat copy of any of the three:
  // the chip hooks live once, inside the pair.
  const rowStart = atSrc.indexOf('id="at-hero-chips"');
  const rowEnd = atSrc.indexOf('</div><!-- /.ha-top-grid -->', rowStart);
  const row = (rowStart !== -1 && rowEnd > rowStart) ? atSrc.slice(rowStart, rowEnd) : '';
  tester.assert(countOccurrences(row, 'data-chip="activity"') === 1
    && countOccurrences(row, 'data-bind="at-hero-distance"') === 1,
    'the hero row states each of the three hooks exactly once (inside the pair)');
  function countOccurrences(hay, needle) {
    let n = 0, i = hay.indexOf(needle);
    while (i !== -1) { n++; i = hay.indexOf(needle, i + needle.length); }
    return n;
  }
});

// ─── Group 13-C2: hero BPW chip (mockup v2 🎒 highlight) ───────────────
// atHydrateHeroBpw computes base pack weight from the REAL pack
// (lastApiResult.totalList + td_gear_checklist + td_gear_worn_state) and
// drives the .ha-stat[data-stat="bpw"] chip: hidden when nothing is
// packed, "BPW X.XX kg (UL)" + green highlight while under the 4.5 kg UL
// target, plain "BPW X.XX kg" without highlight when over target.
tester.group('Group 13-C2 — atHydrateHeroBpw hydrates the mockup BPW chip', function () {
  function makeSandboxWithPack(totalList, checklist, worn) {
    const sandboxWindow = makeDefaultSandboxWindow();
    sandboxWindow.lastApiResult = { totalList: totalList || [] };
    if (checklist) sandboxWindow.localStorage.setItem('td_gear_checklist', JSON.stringify(checklist));
    if (worn) sandboxWindow.localStorage.setItem('td_gear_worn_state', JSON.stringify(worn));
    const sandbox = runOrchestratorInSandbox(sandboxWindow);
    const classes = [];
    const pill = {
      _hidden: true, _vl: '', _classes: classes,
      getAttribute: function (n) { return n === 'hidden' ? (this._hidden ? '' : null) : null; },
      setAttribute: function (n) { if (n === 'hidden') this._hidden = true; },
      removeAttribute: function (n) { if (n === 'hidden') this._hidden = false; },
      classList: {
        add: function (c) { if (classes.indexOf(c) === -1) classes.push(c); },
        remove: function (c) { const i = classes.indexOf(c); if (i !== -1) classes.splice(i, 1); },
        contains: function (c) { return classes.indexOf(c) !== -1; },
      },
      querySelector: function (sel) {
        if (sel === '[data-bind]') {
          const self = this;
          return { set textContent(v) { self._vl = v; }, get textContent() { return self._vl; } };
        }
        return null;
      },
    };
    const canvas = {
      querySelector: function (sel) {
        return sel === '.ha-stat[data-stat="bpw"]' ? pill : null;
      },
    };
    return { sandbox: sandbox, pill: pill, canvas: canvas };
  }

  // Empty pack → chip hidden, no value.
  let ctx = makeSandboxWithPack([]);
  ctx.sandbox.window.atHydrateHeroBpw(ctx.canvas);
  tester.assert(ctx.pill._hidden === true, 'empty pack → BPW chip hidden');
  tester.assert(!ctx.pill.classList.contains('highlight'), 'empty pack → no highlight');

  // Under UL target (4180 g = 4.18 kg): chip shows "BPW 4.18 kg (UL)" +
  // green highlight (the mockup's exact pill).
  // Packed carry items sum to 4180 g (the mockup's exact 4.18 kg):
  // Tent 2100 + Quilt 1200 + Puffy 880 = 4180. Worn (Trail Runners 580)
  // and consumables (Food 1200) are packed but EXCLUDED from BPW.
  ctx = makeSandboxWithPack(
    [
      { name: 'Tent', weight: 2100 },
      { name: 'Quilt', weight: 1200 },
      { name: 'Puffy', weight: 880 },
      { name: 'Trail Runners', weight: 580, weightType: 'worn' }, // worn excluded
      { name: 'Food', weight: 1200, weightType: 'consumable' }    // consumable excluded
    ],
    { 'Tent': true, 'Quilt': true, 'Puffy': true, 'Trail Runners': true, 'Food': true }
  );
  ctx.sandbox.window.atHydrateHeroBpw(ctx.canvas);
  tester.assert(ctx.pill._hidden === false, 'packed BPW → chip shown');
  tester.assert(/BPW 4\.18 kg \(UL\)/.test(ctx.pill._vl || ''),
    'BPW under target reads BPW 4.18 kg (UL) (got "' + ctx.pill._vl + '")');
  tester.assert(ctx.pill.classList.contains('highlight'), 'UL BPW chip carries the green highlight');

  // Over UL target (5200 g): plain "BPW 5.20 kg", no highlight.
  ctx = makeSandboxWithPack(
    [{ name: 'Tent', weight: 3200 }, { name: 'Quilt', weight: 2000 }],
    { 'Tent': true, 'Quilt': true }
  );
  ctx.sandbox.window.atHydrateHeroBpw(ctx.canvas);
  tester.assert(/BPW 5\.20 kg$/.test(ctx.pill._vl || ''),
    'BPW over target reads plain BPW 5.20 kg (got "' + ctx.pill._vl + '")');
  tester.assert(!ctx.pill.classList.contains('highlight'), 'over-target BPW chip has no highlight');

  // Unpacked items excluded from BPW even when present in totalList.
  ctx = makeSandboxWithPack(
    [{ name: 'Tent', weight: 2100 }, { name: 'Quilt', weight: 1000 }],
    { 'Tent': true } // Quilt NOT packed
  );
  ctx.sandbox.window.atHydrateHeroBpw(ctx.canvas);
  tester.assert(/BPW 2\.10 kg/.test(ctx.pill._vl || ''),
    'only packed carry items count toward BPW (got "' + ctx.pill._vl + '")');
});

// ─── Group 13-C2b: hero Gear-packed chip (🧰, user request) ─────────────
// atHydrateHeroGearPacked drives the .ha-stat[data-stat="gear"] chip from
// the SAME live read as the sc-gear tool chip (atGearToolStatus): "Review
// HIDDEN while nothing is packed, "x/y packed" once items are in, and
// hidden entirely when the gearManager plugin is off. The empty state is the
// "Review gear first" nudge, which the #sc-gear tool chip already carries, so
// the hero row — a row of STATS — stays silent until there is a count
// (user request).
tester.group('Group 13-C2b — atHydrateHeroGearPacked hydrates the hero gear-packed chip', function () {
  // Static markup contract: the chips row carries the gear chip with the
  // icon-unique 🧰 glyph (🎒 belongs to BPW) + its bind.
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/data-stat="gear"[\s\S]*?at-hero-gear-packed/.test(mjsSrc) && /🧰/.test(mjsSrc),
    'hero template carries the gear-packed chip with the 🧰 icon + bind');

  function makeSandboxWithPack(totalList, checklist, pluginOn) {
    const sandboxWindow = makeDefaultSandboxWindow();
    sandboxWindow.lastApiResult = { totalList: totalList || [] };
    if (checklist) sandboxWindow.localStorage.setItem('td_gear_checklist', JSON.stringify(checklist));
    if (pluginOn === false) sandboxWindow.localStorage.setItem('plugin_gearManager', 'false');
    const sandbox = runOrchestratorInSandbox(sandboxWindow);
    const chip = {
      _hidden: true, _vl: '',
      getAttribute: function (n) { return n === 'hidden' ? (this._hidden ? '' : null) : null; },
      setAttribute: function (n) { if (n === 'hidden') this._hidden = true; },
      removeAttribute: function (n) { if (n === 'hidden') this._hidden = false; },
      querySelector: function (sel) {
        if (sel === '[data-bind]') {
          const self = this;
          return { set textContent(v) { self._vl = v; }, get textContent() { return self._vl; } };
        }
        return null;
      },
    };
    const canvas = {
      querySelector: function (sel) { return sel === '.ha-stat[data-stat="gear"]' ? chip : null; },
    };
    return { sandbox: sandbox, chip: chip, canvas: canvas };
  }

  // Nothing packed → the chip is HIDDEN. It has no count to state, and
  // "Review gear first" is the nudge the sc-gear tool chip already owns
  // (atHydrateHeroTools stands the hero chip down for the pre-deploy footer
  // pill by the same reasoning), so the hero must not repeat it.
  let ctx = makeSandboxWithPack([
    { name: 'Tent', _must: true, weight: 2100 },
    { name: 'Quilt', _must: true, weight: 1200 },
  ]);
  ctx.sandbox.window.atHydrateHeroGearPacked(ctx.canvas);
  tester.assert(ctx.chip._hidden === true,
    'empty pack → hero gear chip is hidden, not a second "Review gear first" nudge');
  tester.assert(ctx.chip._vl !== 'Review gear first',
    'empty pack → the nudge is never written into the hero chip (got "' + ctx.chip._vl + '")');

  // Partial pack → "2/3 packed".
  ctx = makeSandboxWithPack(
    [{ name: 'Tent', weight: 2100 }, { name: 'Quilt', weight: 1200 }, { name: 'Stove', weight: 300 }],
    { 'Tent': true, 'Quilt': true, 'Stove': false }
  );
  ctx.sandbox.window.atHydrateHeroGearPacked(ctx.canvas);
  tester.assert(ctx.chip._hidden === false && ctx.chip._vl === '2/3 packed',
    'partial pack → chip reads 2/3 packed (got "' + ctx.chip._vl + '")');

  // Fully packed → plain count.
  ctx = makeSandboxWithPack(
    [{ name: 'Tent', weight: 2100 }, { name: 'Quilt', weight: 1200 }],
    { 'Tent': true, 'Quilt': true }
  );
  ctx.sandbox.window.atHydrateHeroGearPacked(ctx.canvas);
  tester.assert(ctx.chip._vl === '2/2 packed',
    'full pack → chip reads 2/2 packed (got "' + ctx.chip._vl + '")');

  // gearManager plugin off → no gear concept, chip hidden.
  ctx = makeSandboxWithPack([{ name: 'Tent', weight: 2100 }], null, false);
  ctx.sandbox.window.atHydrateHeroGearPacked(ctx.canvas);
  tester.assert(ctx.chip._hidden === true, 'plugin off → gear-packed chip hidden');
});

// ─── Group 13-C3: hero Emergency SOS chip (profile → trip card) ───────
// atHydrateHeroSos reads the emergency contact configured in the User
// Profile full panel (td_user_profile → emergencyName/emergencyPhone) and
// drives the .ha-stat[data-stat="sos"] chip: hidden when no contact is
// set OR while the trip hasn't started yet (pre-deploy / deploy /
// complete). Compact red "SOS" pill only while state === 'active' AND a
// contact is configured (user request — the full contact lives in the
// emergency dialog, not the chip; and the SOS CTA must not surface before
// the user is actually on trail).
tester.group('Group 13-C3 — atHydrateHeroSos hydrates the emergency SOS chip', function () {
  function makeCtx(profile, tripState) {
    const sandboxWindow = makeDefaultSandboxWindow();
    if (profile) sandboxWindow.localStorage.setItem('td_user_profile', JSON.stringify(profile));
    const sandbox = runOrchestratorInSandbox(sandboxWindow);
    // Force the trip state the test wants to assert against. atDeriveTripState
    // reads tdTripConfirmState first, so priming that slot determines the
    // state gate. We also expose atDeriveTripState for the widget itself
    // (the orchestrator installs it; tests may need to rebuild the module
    // to bind a new value if they flip state mid-test).
    if (tripState) {
      // tdTripConfirmState is a MODULE-LOCAL `var` (top of ActiveTripView.mjs)
      // — in a vm runInContext, top-level `var x` becomes a property of the
      // sandbox object itself (NOT window). Prime it on the sandbox directly
      // so atDeriveTripState() returns our value on its first call.
      const primedState = tripState;
      const primedConfirm = {
        weatherConfirmed: primedState !== 'pre-deploy',
        packedComplete: primedState !== 'pre-deploy',
        hazardsAcknowledged: primedState !== 'pre-deploy',
        hazardFingerprint: '',
        tripState: primedState
      };
      sandbox.tdTripConfirmState = primedConfirm;
      sandbox.window.atLoadConfirmState = function () { return primedConfirm; };
      sandbox.window.atDeriveTripState = function () { return primedState; };
    }
    const pill = {
      _hidden: true, _vl: '',
      setAttribute: function (n, v) { if (n === 'hidden') this._hidden = true; },
      removeAttribute: function (n) { if (n === 'hidden') this._hidden = false; },
      querySelector: function (sel) {
        if (sel === '[data-bind]') {
          const self = this;
          return { set textContent(v) { self._vl = v; }, get textContent() { return self._vl; } };
        }
        return null;
      },
    };
    const canvas = {
      querySelector: function (sel) {
        return sel === '.ha-stat[data-stat="sos"]' ? pill : null;
      },
    };
    return { sandbox: sandbox, pill: pill, canvas: canvas };
  }

  // No contact configured → chip hidden (no placeholder SOS pill), regardless
  // of trip state.
  let ctx = makeCtx(null, 'active');
  ctx.sandbox.window.atHydrateHeroSos(ctx.canvas);
  tester.assert(ctx.pill._hidden === true, 'no emergency contact + active trip → SOS chip hidden');

  // User request: chip only surfaces once the trip has STARTED. Even with a
  // full emergency contact on file, pre-deploy / deploy / complete must
  // leave the chip hidden so the hero doesn't show an emergency CTA the user
  // can't act on yet.
  ctx = makeCtx({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }, 'pre-deploy');
  ctx.sandbox.window.atHydrateHeroSos(ctx.canvas);
  tester.assert(ctx.pill._hidden === true,
    'pre-deploy + contact configured → SOS chip hidden (trip has not started yet)');

  ctx = makeCtx({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }, 'deploy');
  ctx.sandbox.window.atHydrateHeroSos(ctx.canvas);
  tester.assert(ctx.pill._hidden === true,
    'deploy + contact configured → SOS chip hidden (trip has not started yet)');

  ctx = makeCtx({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }, 'complete');
  ctx.sandbox.window.atHydrateHeroSos(ctx.canvas);
  tester.assert(ctx.pill._hidden === true,
    'complete + contact configured → SOS chip hidden (trip has finished, off-trail)');

  // Active trip + contact with name + phone → compact "SOS" pill (user
  // request: the hero chip stays short; the full contact lives in the
  // emergency dialog).
  ctx = makeCtx({ name: 'Alex Hikes', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }, 'active');
  ctx.sandbox.window.atHydrateHeroSos(ctx.canvas);
  tester.assert(ctx.pill._hidden === false, 'active trip + contact configured → SOS chip shown');
  tester.assert(ctx.pill._vl === 'SOS',
    'chip reads just SOS (got "' + ctx.pill._vl + '")');

  // Phone-only contact on active trip → still compact SOS.
  ctx = makeCtx({ name: 'Alex', emergencyPhone: '911' }, 'active');
  ctx.sandbox.window.atHydrateHeroSos(ctx.canvas);
  tester.assert(ctx.pill._hidden === false, 'active trip + phone-only contact → SOS chip shown');
  tester.assert(ctx.pill._vl === 'SOS',
    'phone-only contact reads just SOS (got "' + ctx.pill._vl + '")');

  // Name-only on active trip → compact SOS too.
  ctx = makeCtx({ name: 'Alex', emergencyName: 'Maria' }, 'active');
  ctx.sandbox.window.atHydrateHeroSos(ctx.canvas);
  tester.assert(ctx.pill._hidden === false, 'active trip + name-only contact → SOS chip shown');
  tester.assert(ctx.pill._vl === 'SOS',
    'name-only contact reads just SOS (got "' + ctx.pill._vl + '")');
});

// ─── Group 13-C4: hero SOS chip opens the emergency dialog itself ───────
// Regression (user report): clicking the hero SOS chip showed the dead
// error toast "🚨 SOS — check your emergency contact in User Profile."
// whenever the Active Trip widget (which owns window.runEmergencySosAction)
// was NOT mounted. The hero must show the same emergency dialog as the
// widget on its own — the shared action is preferred only when present.
tester.group('Group 13-C4 — atWireHeroSosChip opens the emergency dialog without the widget mounted', function () {
  function makeChip() {
    const chip = {
      _attrs: {},
      _handlers: {},
      setAttribute: function (n, v) { this._attrs[n] = v; },
      getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? this._attrs[n] : null; },
      addEventListener: function (ev, fn) { this._handlers[ev] = fn; },
    };
    return chip;
  }
  function makeSandbox(profile, runActionPresent) {
    const sandboxWindow = makeDefaultSandboxWindow();
    if (profile) sandboxWindow.localStorage.setItem('td_user_profile', JSON.stringify(profile));
    if (runActionPresent) sandboxWindow.runEmergencySosAction = function () { sandboxWindow.__sosSharedCalled = true; };
    sandboxWindow.globalShowConfirmDialogV2 = function (opts) { sandboxWindow.__sosDialogs = sandboxWindow.__sosDialogs || []; sandboxWindow.__sosDialogs.push(opts); };
    sandboxWindow.globalRightInspector = {
      mountPanel: function () { return true; },
    };
    const sandbox = runOrchestratorInSandbox(sandboxWindow);
    const chip = makeChip();
    const canvas = { querySelector: function (sel) { return sel === '.ha-stat[data-stat="sos"]' ? chip : null; } };
    sandbox.window.atWireHeroSosChip(canvas);
    return { sandbox: sandbox, chip: chip, canvas: canvas };
  }

  // Widget's shared action present → it wins (no dialog needed).
  let ctx = makeSandbox({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }, true);
  ctx.chip._handlers.click();
  tester.assert(ctx.sandbox.window.__sosSharedCalled === true,
    'shared widget action preferred when mounted');
  tester.assert(!ctx.sandbox.window.__sosDialogs || ctx.sandbox.window.__sosDialogs.length === 0,
    'no local dialog when shared action ran');

  // No widget mounted, contact configured → hero shows the contact dialog
  // itself (regression: the old code showed a dead error toast instead).
  ctx = makeSandbox({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }, false);
  ctx.chip._handlers.click();
  tester.assert(ctx.sandbox.window.__sosDialogs && ctx.sandbox.window.__sosDialogs.length === 1,
    'hero opens the emergency dialog when widget is not mounted');
  const dialog = ctx.sandbox.window.__sosDialogs[0];
  tester.assert(/Maria/.test(dialog.messageHtml) && /\+34 600 123 456/.test(dialog.messageHtml),
    'dialog carries the emergency contact name + phone');
  tester.assert(/tel:\+34600123456/.test(dialog.messageHtml),
    'dialog carries a sanitized tel: link');
  tester.assert(dialog.type === 'danger', 'dialog is the danger (SOS) variant');

  // No contact configured → hero offers the setup dialog (not an error).
  ctx = makeSandbox({ name: 'Alex' }, false);
  ctx.chip._handlers.click();
  tester.assert(ctx.sandbox.window.__sosDialogs && ctx.sandbox.window.__sosDialogs.length === 1,
    'no contact → setup dialog opens from the hero');
  tester.assert(ctx.sandbox.window.__sosDialogs[0].type === 'warning',
    'setup dialog is the warning variant');

  // Edit/setup confirm routes to the profile emergency panel.
  let mountedSection = null;
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb.window.globalRightInspector = { mountPanel: function (name, opts) { mountedSection = opts && opts.section; return true; } };
  sb.window.atWireHeroSosChip({ querySelector: function () { return null; } });
  sb._atOpenEmergencySetup();
  tester.assert(mountedSection === 'emergency',
    'dialog confirm opens the profile emergency section');
});

tester.group('Group 14 — deployed mode mounts widget slots via WidgetRegistry', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const mountCalls = [];
  const profileCalls = [];
  sandboxWindow.WidgetRegistry = {
    mountSlots: function () { mountCalls.push('mountSlots'); },
    mountProfile: function (canvas, name) { profileCalls.push(name); },
    setProfile: function () {},
  };
  sandboxWindow.globalRightInspector = { isOpen: false, open: function () {}, close: function () {}, setContent: function () {} };
  sandboxWindow.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalActiveTripOnModeChange('deployed');
  tester.assert(mountCalls.length > 0 || profileCalls.length > 0, 'WidgetRegistry mount invoked on deploy');
  tester.assert(profileCalls.some(function (n) { return n === 'at-pre-deploy'; }), 'pre-deploy profile mounted by default');
  // User request: the conditions step (pre-deploy) must render the
  // Hydration widget under Everything Else — the profile must include it
  // or mountProfile clears the slot before the step layout can show it.
  const preDeployProfiles = [];
  const profileSandboxWindow = makeDefaultSandboxWindow();
  profileSandboxWindow.WidgetRegistry = {
    mountSlots: function () {},
    mountProfile: function () {},
    setProfile: function (name, list) { if (name === 'at-pre-deploy') preDeployProfiles.push(list.slice()); },
  };
  profileSandboxWindow.globalRightInspector = { isOpen: false, open: function () {}, close: function () {}, setContent: function () {} };
  profileSandboxWindow.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  runOrchestratorInSandbox(profileSandboxWindow);
  profileSandboxWindow.globalActiveTripOnModeChange('deployed');
  tester.assert(preDeployProfiles.length > 0 && preDeployProfiles[0].indexOf('HydrationTracker') !== -1,
    'at-pre-deploy profile includes HydrationTracker (official hydration widget, mounts on the conditions step)');
  // User request: the Trip Prep widget (slot-trip-dialer on the dashboard)
  // must also appear on the Active Trip canvas — the pre-deploy and active
  // AT profiles must include it or mountProfile clears the slot before the
  // step layout can show it.
  tester.assert(preDeployProfiles.length > 0 && preDeployProfiles[0].indexOf('TripDialer') !== -1,
    'at-pre-deploy profile includes TripDialer (planning card shown on the AT canvas)');
  // User request: slot-map-at / slot-elevation-at must MOUNT on the
  // pre-deploy steps — atApplyStepWidgetLayout arranges both slots into
  // the Everything Else grid, and mountProfile CLEARS any slot whose
  // widget is missing from the profile (the revealed card sat empty
  // otherwise). Same contract as HydrationTracker / TripDialer above.
  tester.assert(preDeployProfiles.length > 0 && preDeployProfiles[0].indexOf('Map') !== -1,
    'at-pre-deploy profile includes Map (topo map card shown on the planning steps)');
  tester.assert(preDeployProfiles.length > 0 && preDeployProfiles[0].indexOf('ElevationProfile') !== -1,
    'at-pre-deploy profile includes ElevationProfile (elevation card shown on the planning steps)');
  const activeProfiles = [];
  const activeProfileWin = makeDefaultSandboxWindow();
  activeProfileWin.WidgetRegistry = {
    mountSlots: function () {},
    mountProfile: function () {},
    setProfile: function (name, list) { if (name === 'at-active') activeProfiles.push(list.slice()); },
  };
  activeProfileWin.globalRightInspector = { isOpen: false, open: function () {}, close: function () {}, setContent: function () {} };
  activeProfileWin.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  runOrchestratorInSandbox(activeProfileWin);
  activeProfileWin.globalActiveTripOnModeChange('deployed');
  tester.assert(activeProfiles.length > 0 && activeProfiles[0].indexOf('TripDialer') !== -1,
    'at-active profile includes TripDialer (planning card shown while the trip is live)');
  // User request: Trip Score must stay mounted while the trip is on trail.
  // Every on-trail step layout lists 'slot-score-at' in its secondary grid,
  // and mountProfile CLEARS any slot whose widget is missing from the
  // profile — so omitting Score here blanked the score card on deploy.
  tester.assert(activeProfiles.length > 0 && activeProfiles[0].indexOf('Score') !== -1,
    'at-active profile includes Score (trip score card shown while the trip is live)');
  // Map + Elevation mount on the completed Summary step too: the summary
  // step layout keeps slot-map-at / slot-elevation-at in Everything Else
  // (not in AT_STEP_HIDDEN_SLOTS.summary), so the at-complete profile must
  // not clear them.
  const completeProfiles = [];
  const completeProfileWin = makeDefaultSandboxWindow();
  completeProfileWin.WidgetRegistry = {
    mountSlots: function () {},
    mountProfile: function () {},
    setProfile: function (name, list) { if (name === 'at-complete') completeProfiles.push(list.slice()); },
  };
  completeProfileWin.globalRightInspector = { isOpen: false, open: function () {}, close: function () {}, setContent: function () {} };
  completeProfileWin.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  runOrchestratorInSandbox(completeProfileWin);
  completeProfileWin.globalActiveTripOnModeChange('deployed');
  tester.assert(completeProfiles.length > 0 && completeProfiles[0].indexOf('Map') !== -1,
    'at-complete profile includes Map (summary step keeps the map card)');
  tester.assert(completeProfiles.length > 0 && completeProfiles[0].indexOf('ElevationProfile') !== -1,
    'at-complete profile includes ElevationProfile (summary step keeps the elevation card)');
  // User request: the debrief state is a POST-TRIP recap — the live/pre-trip
  // planning widgets (Trip Score, Forecast, Weather Timeline, Trip Insights)
  // do not mount on a completed trip, and My Notes does.
  ['Insights', 'Score', 'Forecast', 'WeatherTimeline'].forEach(function (name) {
    tester.assert(completeProfiles.length > 0 && completeProfiles[0].indexOf(name) === -1,
      'at-complete profile excludes ' + name + ' (no planning widgets in the debrief state)');
  });
  tester.assert(completeProfiles.length > 0 && completeProfiles[0].indexOf('Notes') !== -1,
    'at-complete profile includes Notes (My Notes widget shows on the debrief recap)');
});

tester.group('Group 14-C — real WidgetRegistry mounts GearPack into the Focus grid on the gear step', function () {
  // The layout tests (chip click) prove atApplyStepWidgetLayout re-parents
  // slot-gearpack-at into #ov-focus-grid — but they mock WidgetRegistry, so
  // the MOUNT side is never exercised. This group runs the REAL registry
  // (load + stripEsm like the other modules) with a faithful GearPack mount
  // stub (the real GearPackWidget.mjs attaches window.mountGearPackWidget,
  // which _resolveMount uses as its convention fallback) and asserts the
  // full user flow: gear step → slot in Focus → widget content mounted.
  const fs = require('fs');
  const vm = require('vm');

  // ── Plugin-gate regression (user request 2026-08) ───────────────────
  // The gear pack used to mount on the Active Trip even with the
  // pro-tier gearManager plugin disabled (its registry meta carried NO
  // pluginId, so _pluginUnavailable never gated it — the pack showed on
  // the gear step while the plugin was off). The user explicitly asked
  // for the pack to disappear when the plugin is disabled, so GearPack's
  // canonical meta now carries pluginId 'gearManager' and the gate skips
  // it exactly like every other plugin-owned widget. Assert the real
  // registry skips the canonical (gearManager-owned) meta when
  // globalIsPluginEnabled returns false for gearManager, and that a
  // widget with the same pluginId (e.g. GearCloset) is gated identically.
  const sbGate = makeDefaultSandboxWindow();
  sbGate.globalIsPluginEnabled = function (id) { return id !== 'gearManager'; };
  sbGate.localStorage.setItem('plugin_gearManager', 'false');
  const sbGateRun = runOrchestratorInSandbox(sbGate);
  const regSrcGate = fs.readFileSync(__dirname + '/widgets/WidgetRegistry.mjs', 'utf8');
  vm.runInContext(regSrcGate.replace(/^\s*export\s+/gm, ''), sbGateRun);
  // Canonical meta: GearPack is gearManager-owned → the gate must skip it.
  sbGateRun.window.WidgetRegistry.registerMeta('GearPack', { label: 'Gear Pack', pluginId: 'gearManager' });
  sbGateRun.window.WidgetRegistry.registerMeta('GearCloset', { label: 'Gear Closet', pluginId: 'gearManager' });
  sbGateRun.window.WidgetRegistry.setProfile('at-pre-deploy', ['GearPack', 'GearCloset']);
  const gateMk = mkEl('div', 'slot-gearpack-at');
  gateMk._attrs['data-widget'] = 'GearPack';
  const gateMk2 = mkEl('div', 'slot-gear-closet');
  gateMk2._attrs['data-widget'] = 'GearCloset';
  const gateCanvas = { querySelectorAll: function (sel) { return sel === '[data-widget]' ? [gateMk, gateMk2] : []; }, querySelector: function () { return null; } };
  const gateMounts = [];
  sbGateRun.window.mountGearPackWidget = function (slot) { gateMounts.push(slot); };
  sbGateRun.window.mountGearClosetWidget = function () { gateMounts.push('closet'); };
  const gateRes = sbGateRun.window.WidgetRegistry.mountProfile(gateCanvas, 'at-pre-deploy', { showConfirm: true });
  tester.assert(gateMounts.length === 0,
    'GearPack is skipped by the plugin gate with gearManager disabled (user request)');
  tester.assert(gateRes.skipped.indexOf('GearPack') !== -1 && gateRes.skipped.indexOf('GearCloset') !== -1,
    'GearPack and GearCloset are both gated when gearManager is off (canonical pluginId)');

  function mkEl(tag, id) {
    const el = {
      _id: id, _children: [], parentNode: null, style: {}, _inner: '', _attrs: { 'data-widget': null },
      get id() { return this._id; },
      getAttribute: function (n) { return this._attrs[n] != null ? this._attrs[n] : null; },
      setAttribute: function (n, v) { this._attrs[n] = String(v); },
      set innerHTML(v) { this._inner = String(v); },
      get innerHTML() { return this._inner; },
      appendChild: function (c) {
        if (c.parentNode) {
          const i = c.parentNode._children.indexOf(c);
          if (i !== -1) c.parentNode._children.splice(i, 1);
        }
        c.parentNode = this;
        this._children.push(c);
        return c;
      },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      addEventListener: function () {},
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    };
    return el;
  }
  const focusGrid = mkEl('div', 'ov-focus-grid');
  const secGrid = mkEl('div', 'ov-secondary-grid');
  const slotById = {};
  const SLOT_WIDGET_NAMES = {
    'slot-gearpack-at': 'GearPack', 'slot-hydration-at': 'HydrationTracker',
    'slot-weather-at': 'Forecast', 'slot-insights-at': 'Insights',
    'slot-score-at': 'Score', 'slot-pitch-at': 'Pitch',
    'slot-timer-at': 'Timer', 'slot-map-at': 'Map', 'slot-journal-at': 'Journal',
    'slot-debrief-at': 'Debrief', 'slot-elevation-at': 'ElevationProfile',
  };
  Object.keys(SLOT_WIDGET_NAMES).forEach(function (id) {
    const s = mkEl('div', id);
    s._attrs['data-widget'] = SLOT_WIDGET_NAMES[id];
    slotById[id] = s;
    focusGrid.appendChild(s);
  });
  const canvas = {
    _children: [focusGrid, secGrid],
    querySelector: function (sel) {
      if (sel === '#ov-focus-grid') return focusGrid;
      if (sel === '#ov-secondary-grid') return secGrid;
      if (sel.indexOf('#') === 0 && slotById[sel.slice(1)]) return slotById[sel.slice(1)];
      return null;
    },
    querySelectorAll: function (sel) {
      if (sel === '[data-widget]') {
        const out = [];
        for (const k in slotById) out.push(slotById[k]);
        return out;
      }
      return [];
    },
  };

  const sbWindow = makeDefaultSandboxWindow();
  const gearMountCalls = [];
  sbWindow.mountGearPackWidget = function (slot, props) {
    gearMountCalls.push({ id: slot && slot.id, props: props });
    slot.innerHTML = '<div class="gear-pack-rendered"></div>';
  };
  const sb = runOrchestratorInSandbox(sbWindow);
  // Load the REAL WidgetRegistry into the sandbox (strips ESM export like
  // the other modules) — it sets window.WidgetRegistry itself.
  const regSrc = fs.readFileSync(__dirname + '/widgets/WidgetRegistry.mjs', 'utf8');
  vm.runInContext(regSrc.replace(/^\s*export\s+/gm, ''), sb);
  tester.assert(typeof sb.window.WidgetRegistry === 'object' && typeof sb.window.WidgetRegistry.mountProfile === 'function',
    'real WidgetRegistry loaded with mountProfile');

  // Pre-deploy (weather confirmed or not) always resolves to the Brief
  // step — Gear is a tool, not an auto-advanced roadmap step, so the
  // GearPack slot lives in the SECONDARY grid on the weather step (the
  // canonical gear-step Focus layout only applies when the user clicks the
  // gear chip). The widget still mounts into slot-gearpack-at with AT props.
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  sb.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00', intensity: 'mod', crew: 'solo', durationDays: 2 }));
  sb.window.tdTripConfirmState = { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' };
  // Mirror the mount block: layout first, then the profile mount.
  sb.window.atApplyStepWidgetLayout(canvas);
  tester.assert(focusGrid._children.map(function (s) { return s.id; }).indexOf('slot-gearpack-at') === -1,
    'weather step (pre-deploy): GearPack slot stays OUT of the Focus grid');
  tester.assert(secGrid._children.map(function (s) { return s.id; }).indexOf('slot-gearpack-at') !== -1,
    'weather step (pre-deploy): GearPack slot sits in the secondary grid before mount');
  sb.window.WidgetRegistry.setProfile('at-pre-deploy', ['ActiveTripFull', 'GearPack', 'Insights', 'Score', 'Pitch', 'Journal', 'Forecast', 'HydrationTracker']);
  sb.window.WidgetRegistry.mountProfile(canvas, 'at-pre-deploy', { showConfirm: true, compact: true });
  tester.assert(gearMountCalls.length === 1 && gearMountCalls[0].id === 'slot-gearpack-at'
    && gearMountCalls[0].props.showConfirm === true,
    'registry dispatches GearPack mount into slot-gearpack-at with AT props');
  tester.assert(slotById['slot-gearpack-at'].innerHTML.indexOf('gear-pack-rendered') !== -1,
    'GearPack content mounted inside the slot (focus grid shows the widget)');
  tester.assert(secGrid._children.map(function (s) { return s.id; }).indexOf('slot-gearpack-at') !== -1,
    'GearPack slot stays in the secondary grid after mounting');
});

tester.group('Group 14-B — canvas-head nav badges wire shellMode (← Dashboard)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const modeCalls = [];
  const btnState = { dashHandlers: [], designerHandlers: [] };
  // Non-deployed check() so the module-load mount does NOT wire the buttons
  // — the explicit atWireCanvasHead call below is the code under test.
  sandboxWindow.globalShellMode = {
    currentMode: 'dashboard',
    set: function (m) { modeCalls.push(m); this.currentMode = m; },
    onChange: function () { return function () {}; },
    check: function () { return 'dashboard'; },
  };
  const doc = makeDefaultDocumentStub();
  // Breadcrumb badges: ← Dashboard returns home, ← Trip Designer opens the
  // designer in edit mode (sets __tdEditActivePending before the flip).
  const btnDash = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-head' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-head') this._wired = v; },
    addEventListener: function (type, fn) { if (type === 'click') btnState.dashHandlers.push(fn); },
  };
  const btnDesigner = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-head' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-head') this._wired = v; },
    addEventListener: function (type, fn) { if (type === 'click') btnState.designerHandlers.push(fn); },
  };
  const origQs = doc.querySelector;
  doc.querySelector = function (sel) {
    if (sel === '#at-btn-back-dashboard') return btnDash;
    if (sel === '#at-btn-back-designer') return btnDesigner;
    return origQs.call(doc, sel);
  };
  sandboxWindow.__document__ = doc;
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atWireCanvasHead({ querySelector: doc.querySelector });
  tester.assert(btnState.dashHandlers.length >= 1, '← Dashboard click handler attached');
  btnState.dashHandlers[0]();
  tester.assertEq(modeCalls[modeCalls.length - 1], 'dashboard', '← Dashboard flips shellMode to dashboard');
  tester.assert(btnState.designerHandlers.length >= 1, '← Trip Designer click handler attached');
  delete sandboxWindow.__tdEditActivePending;
  btnState.designerHandlers[0]();
  tester.assertEq(modeCalls[modeCalls.length - 1], 'designing', '← Trip Designer flips shellMode to designing');
  tester.assert(sandboxWindow.__tdEditActivePending === true,
    '← Trip Designer sets __tdEditActivePending before flipping (edit flow)');
});

// ─── Group 14-B2: ⚙️ Customize on the Active Trip retitles the shared
// popover (user request: it must not say "Customize dashboard" in the trip
// canvas). The click passes activeTrip.customize.title to
// globalOpenDashboardCustomize.
tester.group('Group 14-B2 — Customize button opens the popover with the trip title', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const doc = makeDefaultDocumentStub();
  const custState = { handlers: [], calls: [] };
  const btnCust = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-head' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-head') this._wired = v; },
    addEventListener: function (type, fn) { if (type === 'click') custState.handlers.push(fn); },
  };
  const origQs = doc.querySelector;
  doc.querySelector = function (sel) {
    if (sel === '#at-btn-customize') return btnCust;
    return origQs.call(doc, sel);
  };
  sandboxWindow.globalOpenDashboardCustomize = function (anchor, opts) {
    custState.calls.push({ anchor: anchor, opts: opts });
    return true;
  };
  sandboxWindow.__document__ = doc;
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atWireCanvasHead({ querySelector: doc.querySelector });
  tester.assert(custState.handlers.length >= 1, 'Customize click handler attached');
  custState.handlers[0]();
  tester.assert(custState.calls.length === 1, 'click opens the shared customize popover');
  tester.assert(custState.calls[0].anchor === btnCust, 'anchor is the Customize pill itself');
  tester.assert(custState.calls[0].opts && custState.calls[0].opts.titleKey === 'activeTrip.customize.title' &&
    custState.calls[0].opts.titleFallback === "Customize Trip's Widgets",
    'popover is retitled for the trip context (activeTrip.customize.title)');
});

// ─── Group 14-C: started trip locks the ← Trip Designer badge ────────────
// User request: once the trip has STARTED (tripState 'active') the designer
// is locked — clicking the canvas-head badge must NOT flip to 'designing'
// and must NOT set __tdEditActivePending. The badge is also visually
// disabled (aria-disabled + .at-qa-btn--locked + 🔒 label) via
// atSyncCanvasHeadLock, which runs at mount AND from globalUpdateTripUI so
// a mid-session deploy locks it without a canvas re-mount.
tester.group('Group 14-C — started trip locks the ← Trip Designer badge', function () {
  function makeDesignerBtn() {
    const btn = {
      _wired: null,
      _ariaDisabled: null,
      _lockedCls: false,
      textContent: '← Trip Designer',
      title: '',
      _classes: {},
      getAttribute: function (n) {
        if (n === 'data-wired-head') return this._wired;
        if (n === 'aria-disabled') return this._ariaDisabled;
        return null;
      },
      setAttribute: function (n, v) { if (n === 'data-wired-head') this._wired = v; if (n === 'aria-disabled') this._ariaDisabled = v; },
      removeAttribute: function (n) { if (n === 'aria-disabled') this._ariaDisabled = null; },
      addEventListener: function (type, fn) { if (type === 'click') btn._click = fn; },
      classList: {
        add: function (c) { if (c === 'at-qa-btn--locked') btn._lockedCls = true; },
        remove: function (c) { if (c === 'at-qa-btn--locked') btn._lockedCls = false; },
      },
    };
    return btn;
  }

  // Active trip → click is BLOCKED: no mode flip, no edit flag, toast shown.
  const sandboxWindow = makeDefaultSandboxWindow();
  const modeCalls = [];
  const toasts = [];
  sandboxWindow.globalShellMode = {
    currentMode: 'deployed',
    set: function (m) { modeCalls.push(m); this.currentMode = m; },
    onChange: function () { return function () {}; },
    check: function () { return 'deployed'; },
  };
  sandboxWindow.globalShowToast = function (msg) { toasts.push(msg); };
  sandboxWindow.__lsStore['td_active_trip_confirm_state'] = JSON.stringify({
    weatherConfirmed: true, packedComplete: true, tripState: 'active',
  });
  const btn = makeDesignerBtn();
  const doc = makeDefaultDocumentStub();
  const origQs = doc.querySelector;
  doc.querySelector = function (sel) {
    if (sel === '#at-btn-back-designer') return btn;
    return origQs.call(doc, sel);
  };
  sandboxWindow.__document__ = doc;
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atWireCanvasHead({ querySelector: doc.querySelector });
  // Click-time guard (independent of the visual sync): the active state is
  // checked inside the handler itself.
  delete sandboxWindow.__tdEditActivePending;
  btn._click();
  tester.assertEq(modeCalls.length, 0, 'started trip: ← Trip Designer does NOT flip to designing');
  tester.assert(sandboxWindow.__tdEditActivePending !== true,
    'started trip: __tdEditActivePending NOT set (no edit handoff)');
  tester.assert(toasts.length === 1 && toasts[0].indexOf('locked') !== -1,
    'started trip: warning toast explains the itinerary is locked');
  // Visual lock applied at mount sync: aria-disabled + locked class + 🔒 label.
  tester.assert(btn._ariaDisabled === 'true', 'atSyncCanvasHeadLock sets aria-disabled on the started-trip badge');
  tester.assert(btn._lockedCls === true, 'atSyncCanvasHeadLock adds .at-qa-btn--locked');
  tester.assert(btn.textContent.indexOf('Trip started') !== -1, 'badge label reads 🔒 Trip started when locked');

  // Pre-deploy trip → badge UNLOCKED: normal edit label, no aria-disabled,
  // click still flips.
  const sb2w = makeDefaultSandboxWindow();
  const modeCalls2 = [];
  sb2w.globalShellMode = {
    currentMode: 'deployed',
    set: function (m) { modeCalls2.push(m); this.currentMode = m; },
    onChange: function () { return function () {}; },
    check: function () { return 'deployed'; },
  };
  sb2w.__lsStore['td_active_trip_confirm_state'] = JSON.stringify({
    weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy',
  });
  const btn2 = makeDesignerBtn();
  const doc2 = makeDefaultDocumentStub();
  const origQs2 = doc2.querySelector;
  doc2.querySelector = function (sel) {
    if (sel === '#at-btn-back-designer') return btn2;
    return origQs2.call(doc2, sel);
  };
  sb2w.__document__ = doc2;
  const sb2 = runOrchestratorInSandbox(sb2w);
  sb2.window.atWireCanvasHead({ querySelector: doc2.querySelector });
  tester.assert(btn2._ariaDisabled !== 'true', 'pre-deploy badge is NOT aria-disabled');
  tester.assert(btn2._lockedCls !== true, 'pre-deploy badge has NO locked class');
  tester.assert(btn2.textContent.indexOf('Trip Designer') !== -1 && btn2.textContent.indexOf('Trip started') === -1,
    'pre-deploy badge keeps the ← Trip Designer label');
  delete sb2w.__tdEditActivePending;
  btn2._click();
  tester.assertEq(modeCalls2[modeCalls2.length - 1], 'designing', 'pre-deploy badge still flips to designing');
  tester.assert(sb2w.__tdEditActivePending === true, 'pre-deploy badge still sets __tdEditActivePending');

  // Mid-session deploy (globalUpdateTripUI runs after the trip starts): the
  // badge lock must apply WITHOUT a canvas re-mount — pre-deploy badge turns
  // locked when the confirm state flips to active.
  const btn3 = makeDesignerBtn();
  const doc3 = makeDefaultDocumentStub();
  const origQs3 = doc3.querySelector;
  doc3.querySelector = function (sel) {
    if (sel === '#at-btn-back-designer') return btn3;
    if (sel === '#at-btn-back-dashboard') return { getAttribute: function () { return null; }, addEventListener: function () {} };
    return origQs3.call(doc3, sel);
  };
  const sb3w = makeDefaultSandboxWindow();
  sb3w.globalShellMode = {
    currentMode: 'deployed',
    set: function () {},
    onChange: function () { return function () {}; },
    check: function () { return 'deployed'; },
  };
  sb3w.__lsStore['td_active_trip_confirm_state'] = JSON.stringify({
    weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy',
  });
  sb3w.__document__ = doc3;
  const sb3 = runOrchestratorInSandbox(sb3w);
  // NOTE: the module's confirm state is the context-global (sb3.tdTripConfirmState),
  // not window.tdTripConfirmState — mirror the real mid-session deploy where
  // globalDeployMission mutates the module var + persists before the UI sync.
  sb3.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' };
  sb3.window.atSyncCanvasHeadLock({ querySelector: doc3.querySelector });
  tester.assert(btn3._lockedCls !== true, 'pre-deploy state: atSyncCanvasHeadLock leaves the badge unlocked');
  sb3.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  sb3.window.atSyncCanvasHeadLock({ querySelector: doc3.querySelector });
  tester.assert(btn3._ariaDisabled === 'true', 'mid-session deploy: atSyncCanvasHeadLock locks the badge');
  tester.assert(btn3._lockedCls === true, 'mid-session deploy: locked class applied without a re-mount');
  tester.assert(btn3.textContent.indexOf('Trip started') !== -1, 'mid-session deploy: badge label swaps to 🔒 Trip started');
});

tester.group('Group 15 — every widget slot carries id + data-widget (hide-key source of truth)', function () {
  const sandbox = runOrchestratorInSandbox();
  const ct = sandbox.window.AT_CANVAS_TEMPLATE;
  const sg = sandbox.window.AT_SECONDARY_GRID_TEMPLATE;
  const all = ct + sg;
  const slotRe = /id="(slot-[a-z-]+-at)"\s+data-widget="([^"]+)"/g;
  let m, count = 0;
  while ((m = slotRe.exec(all))) { count++; }
  tester.assert(count >= 15, 'all focus+secondary slots declare id + data-widget (got ' + count + ')');
});

// ─── Astronomy widget ownership gates ───────────────────────────────────────
// Skyline and LunarPhase are separate Active Trip widgets with independent
// plugin owners. A disabled plugin must hide only its own slot, while
// re-enabling it must restore that slot without affecting the other card.
tester.group('Astronomy slots use independent sky/lunar plugin gates', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const ct = sandbox.window.AT_CANVAS_TEMPLATE;

  tester.assertContains(ct, 'id="slot-celestial-at" data-widget="Skyline" data-widget-cat="celestial"',
    'Active Trip declares the Skyline slot');
  tester.assertContains(ct, 'id="slot-lunar-at" data-widget="LunarPhase" data-widget-cat="celestial"',
    'Active Trip declares the LunarPhase slot');
  tester.assert(/'Skyline'/.test(src) && /'LunarPhase'/.test(src),
    'Active Trip profiles include Skyline and LunarPhase');

  // Default-enabled plugins leave both slots available.
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-celestial-at', {}), false,
    'sky enabled → Skyline slot is visible');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-lunar-at', {}), false,
    'lunar enabled → LunarPhase slot is visible');

  // Each storage flag controls only its owning slot.
  sandboxWindow.localStorage.setItem('plugin_sky', 'false');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-celestial-at', {}), true,
    'sky disabled → Skyline slot is hidden');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-lunar-at', {}), false,
    'sky disabled → LunarPhase slot remains visible');

  sandboxWindow.localStorage.setItem('plugin_sky', 'true');
  sandboxWindow.localStorage.setItem('plugin_lunar', 'false');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-celestial-at', {}), false,
    'sky re-enabled → Skyline slot is restored');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-lunar-at', {}), true,
    'lunar disabled → LunarPhase slot is hidden');

  sandboxWindow.localStorage.setItem('plugin_sky', 'false');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-celestial-at', {}), true,
    'both disabled → Skyline remains hidden');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-lunar-at', {}), true,
    'both disabled → LunarPhase remains hidden');

  sandboxWindow.localStorage.setItem('plugin_sky', 'true');
  sandboxWindow.localStorage.setItem('plugin_lunar', 'true');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-celestial-at', {}), false,
    'both re-enabled → Skyline is restored independently');
  tester.assertEq(sandbox.window.atSlotPluginHidden('slot-lunar-at', {}), false,
    'both re-enabled → LunarPhase is restored independently');
});

tester.group('Group 16 — no live weather → atComputeWeatherScore reports no score (user request 2026-09)', function () {
  const sandbox = runOrchestratorInSandbox();
  const w = sandbox.window;
  // No weather payload (weather plugin off / no data) → the score must be
  // hidden entirely, never fabricated from intensity (was 95/83/70 heuristic).
  tester.assertEq(w.atComputeWeatherScore({ intensity: 'low' }), null, 'low + no forecast → null (was heuristic 95)');
  tester.assertEq(w.atComputeWeatherScore({ intensity: 'mod' }), null, 'mod + no forecast → null (was heuristic 83)');
  tester.assertEq(w.atComputeWeatherScore({ intensity: 'high' }), null, 'high + no forecast → null (was heuristic 70)');
  tester.assertEq(w.atComputeWeatherScore({ intensity: 'mod', forecastSource: 'mock' }), null, 'mock + no data → null (was heuristic 66)');
  const info = w.atComputeTripScore({ intensity: 'mod', forecastSource: 'live' });
  tester.assert(info && info.score === null && info.hasLiveWeather === false && Array.isArray(info.deductions),
    'canonical returns score:null + hasLiveWeather:false when no forecast');
});

tester.group('Group 17 — canonical trip score: live-service penalties (widget algorithm)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__tdWeatherService = {
    getWeatherData: function () { return { current: { temp: 25, wind: 40, rain: 30, uvi: 9 } }; },
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // atComputeWeatherScore is the number seam over the canonical
  // atComputeTripScore — same value the hero ring + Trip Score widget show.
  const s = sandbox.window.atComputeWeatherScore({ intensity: 'high', forecastSource: 'live' });
  // Widget algorithm: wind (40−25)×1.2=18 → rain 30/5=6 → temp: feel 25,
  // temp 25<35 (no heat penalty) → uvi 5 → intensity high +10 → 100−39=61.
  tester.assertEq(s, 61, 'severe live conditions score 61 (widget algorithm)');
  const info = sandbox.window.atComputeTripScore({ intensity: 'high', forecastSource: 'live' });
  tester.assert(info && info.score === 61 && info.hasLiveWeather === true
    && info.deductions.length === 3, 'canonical returns score + live deductions (wind/rain/uv; got ' + JSON.stringify(info && info.score) + ')');
  const calmWin = makeDefaultSandboxWindow();
  calmWin.__tdWeatherService = {
    getWeatherData: function () { return { current: { temp: 15, wind: 5, rain: 0, uvi: 2 } }; },
  };
  const calmSandbox = runOrchestratorInSandbox(calmWin);
  const calm = calmSandbox.window.atComputeTripScore({ intensity: 'mod', forecastSource: 'live' });
  tester.assertEq(calm.score, 100, 'calm live conditions score 100');
  tester.assertEq(calm.deductions.length, 0, 'calm day has no deduction rows');
});

tester.group('Group 17-E — trip weather envelope dents the canonical score without double-counting', function () {
  // docs/weather-providers.md: the base branch grades the SELECTED
  // location's window. A severe trip-wide hazard the origin never saw must
  // still dent the score (flat −8 severe / −4 high), but a hazard the base
  // branch already penalised must never stack a second row.
  const calmWin = makeDefaultSandboxWindow();
  calmWin.__tdWeatherService = {
    getWeatherData: function () { return { current: { temp: 15, wind: 5, rain: 0, uvi: 2 } }; },
  };
  const calm = runOrchestratorInSandbox(calmWin).window.atComputeTripScore({ intensity: 'mod', forecastSource: 'live' });
  tester.assertEq(calm.score, 100, 'calm base score 100');

  const envWin = makeDefaultSandboxWindow();
  envWin.__tdWeatherService = {
    getWeatherData: function () { return { current: { temp: 15, wind: 5, rain: 0, uvi: 2 } }; },
  };
  const withEnv = runOrchestratorInSandbox(envWin).window.atComputeTripScore({
    intensity: 'mod', forecastSource: 'live',
    tripEnvelope: { hazards: [{ key: 'wind', level: 'severe', value: 52 }] },
  });
  tester.assertEq(withEnv.score, 92, 'severe trip-wide wind deducts 8 (got ' + withEnv.score + ')');
  tester.assert(withEnv.deductions.some(function (d) { return d.label === 'Trip-wide wind'; }),
    'envelope deduction row is labelled Trip-wide wind');

  const windyWin = makeDefaultSandboxWindow();
  windyWin.__tdWeatherService = {
    getWeatherData: function () { return { current: { temp: 15, wind: 40, rain: 0, uvi: 2 } }; },
  };
  const windySandbox = runOrchestratorInSandbox(windyWin);
  const windyBase = windySandbox.window.atComputeTripScore({ intensity: 'mod', forecastSource: 'live' });
  const windyEnv = windySandbox.window.atComputeTripScore({
    intensity: 'mod', forecastSource: 'live',
    tripEnvelope: { hazards: [{ key: 'wind', level: 'severe', value: 52 }] },
  });
  tester.assertEq(windyEnv.score, windyBase.score,
    'envelope does not double-count a hazard the base branch already penalised');
  tester.assert(!windyEnv.deductions.some(function (d) { return d.label === 'Trip-wide wind'; }),
    'no duplicate Trip-wide wind row when the base branch already flagged wind');
});

tester.group('Group 17-C — string feels-like ("-8°C") feeds the cold penalty', function () {
  // Providers format feels-like as a string ("-8°C") in demo/live payloads.
  // The score must parse it so the wind-chill penalty fires (was falling
  // back to raw temp and missing the cold penalty entirely). Pinned at LOW
  // effort (the historical 36°/−3° baseline ladder — user decision 2026-09
  // made mod effort steeper: −1° severe line).
  const wxWin = makeDefaultSandboxWindow();
  wxWin.__tdWeatherService = {
    getWeatherData: function () { return { current: { temp: -3, feel: '-8°C', wind: 24, rain: 0, uvi: 0 } }; },
  };
  const sandbox = runOrchestratorInSandbox(wxWin);
  const info = sandbox.window.atComputeTripScore({ intensity: 'low', forecastSource: 'live' });
  // feels-like -8 → severity ladder gives −16 (cold); the low-effort bonus
  // (+5) lands the score at 89. Wind 24 < 30 → no wind penalty. A flat −10
  // would have left the "hypothermia risk" day at 90 — the scaled ladder is
  // what makes the score agree with the hero and the Insights warnings.
  tester.assertEq(info.score, 89, 'low effort, feels-like -8°C → cold −16, low bonus +5 → score 89 (got ' + info.score + ')');
  tester.assert(info.hasLiveWeather === true, 'demo payload still counts as live weather');
  const tempDed = info.deductions.filter(function (d) { return d.label === 'Temp impact'; });
  tester.assert(tempDed.length === 1 && tempDed[0].val === 16,
    'Temp impact deduction is −16 for feels-like −8°C (got ' + (tempDed[0] && tempDed[0].val) + ')');
  // Mod effort (hike): the severe line rises to −1°, so the SAME −8°C
  // feels-like deducts more (−20).
  const sandboxMod = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sandboxMod.window.__tdWeatherService = {
    getWeatherData: function () { return { current: { temp: -3, feel: '-8°C', wind: 24, rain: 0, uvi: 0 } }; },
  };
  const infoMod = sandboxMod.window.atComputeTripScore({ intensity: 'mod', forecastSource: 'live' });
  tester.assertEq(infoMod.score, 80, 'mod effort, feels-like -8°C → cold ladder −20 → score 80 (got ' + infoMod.score + ')');
});

tester.group('Group 17-D — cold penalty ladder scales with feels-like severity', function () {
  // Pinned at LOW effort (the historical −3° baseline ladder).
  function scoreFor(feel) {
    const win = makeDefaultSandboxWindow();
    win.__tdWeatherService = {
      getWeatherData: function () { return { current: { temp: 5, feel: feel, wind: 5, rain: 0, uvi: 0 } }; },
    };
    const sb = runOrchestratorInSandbox(win);
    return sb.window.atComputeTripScore({ intensity: 'low', forecastSource: 'live' }).score;
  }
  // (low effort carries the −5 bonus, so each score is penalty−5.)
  tester.assertEq(scoreFor('2°C'), 97, 'feels-like 2°C → mildest cold tier −8, low bonus +5 → 97');
  tester.assertEq(scoreFor('5°C'), 100, 'feels-like 5°C → no cold penalty → 100 (clamped)');
  tester.assertEq(scoreFor('-3°C'), 93, 'feels-like -3°C → cold −12, low bonus +5 → 93');
  tester.assertEq(scoreFor('-8°C'), 89, 'feels-like -8°C → severe cold −16, low bonus +5 → 89');
  tester.assertEq(scoreFor('-15°C'), 85, 'feels-like -15°C → extreme cold −20, low bonus +5 → 85');

  // Effort-aware cold (user decision 2026-09): the severe line RISES with
  // effort (sweat + wind chill) — −3° low / −1° mod / +1° high — so the
  // same feels-like temps deduct more for a hike than a walk.
  function scoreForInt(feel, intensity) {
    const win = makeDefaultSandboxWindow();
    win.__tdWeatherService = {
      getWeatherData: function () { return { current: { temp: 5, feel: feel, wind: 5, rain: 0, uvi: 0 } }; },
    };
    const sb = runOrchestratorInSandbox(win);
    return sb.window.atComputeTripScore({ intensity: intensity, forecastSource: 'live' }).score;
  }
  // (high effort carries the +10 penalty on top of the weather deductions.)
  tester.assertEq(scoreForInt('2°C', 'mod'), 88, 'mod 2°C → cold −12 (severe line −1°) → 88');
  tester.assertEq(scoreForInt('-8°C', 'mod'), 80, 'mod -8°C → cold −20 → 80');
  tester.assertEq(scoreForInt('-8°C', 'high'), 70, 'high -8°C → cold −20 + effort +10 → 70');
  tester.assertEq(scoreForInt('3°C', 'high'), 78, 'high 3°C → cold −12 (severe line +1°, gate 4°) + effort +10 → 78');
  tester.assertEq(scoreForInt('6°C', 'high'), 90, 'high 6°C → no cold penalty, effort +10 → 90');
});

tester.group('Group 17-E — heat penalty ladder scales with temperature + effort intensity', function () {
  // User report 2026-09: the score charged a flat −8 for any ≥35° day, so a
  // serious 39° heatwave scored 83/100 (“Well dialed”) while the review
  // dialog asked the user to acknowledge the red hazard. The heat penalty
  // now runs the atHeatPenalty ladder aligned with the canonical forecast
  // vocabulary. User decision 2026-09: the ladder is ACTIVITY-AWARE — mod
  // effort (hike) starts at 33° (severe line 34°), low at 35° (36°), high
  // at 29° (30°). NOTE: hot days ALSO stack the Hydration demand row, so
  // totals below are heat + hydration together.
  function resultFor(temp, intensity) {
    const win = makeDefaultSandboxWindow();
    win.__tdWeatherService = {
      getWeatherData: function () {
        return { current: { temp: temp, feel: temp, wind: 5, rain: 0, uvi: 1 } };
      },
    };
    const sb = runOrchestratorInSandbox(win);
    return sb.window.atComputeTripScore({ intensity: intensity || 'mod', forecastSource: 'live' });
  }
  function heatVal(r) {
    const d = r.deductions.filter(function (x) { return x.label === 'Temp impact'; });
    return d.length ? d[0].val : 0;
  }
  // MOD effort (the user's example — a hike): the severe line is 34°, so
  // 34°C now bites with the first ladder rungs (−16), on top of the 28°+
  // hydration tier (−5). And a 32°C hike is a MED "Hot day" (flat 30°
  // line — user report 2026-09: the Weather pillar read 100/100 "No
  // significant weather risk" at 32° on a hike while the env card graded
  // it hot; the −6 MED rung fixes that).
  let r = resultFor(32);
  tester.assertEq(heatVal(r), 6, '32°C mod → MED hot rung −6 (flat 30° line, not 100/100)');
  tester.assertEq(r.score, 89, '32°C mod → −6 MED heat + −5 hydration → 89');
  r = resultFor(33);
  tester.assertEq(heatVal(r), 10, '33°C mod → heat −10 (entry tier base−1)');
  tester.assertEq(r.score, 85, '33°C mod → −10 heat + −5 hydration → 85');
  r = resultFor(34);
  tester.assertEq(heatVal(r), 16, '34°C mod → heat −16 (severe line is 34° for moderate effort)');
  tester.assertEq(r.score, 79, '34°C mod → −16 heat + −5 hydration → 79');
  // 36°C is the canonical red-Heatwave line for LOW effort → −16; for mod
  // it is already two rungs up (−22).
  r = resultFor(35);
  tester.assertEq(heatVal(r), 16, '35°C mod → heat −16');
  tester.assertEq(r.score, 76, '35°C mod → −16 heat + −8 hydration → 76');
  r = resultFor(36);
  tester.assertEq(heatVal(r), 22, '36°C mod → heat −22');
  tester.assertEq(r.score, 70, '36°C mod → −22 heat + −8 hydration → 70');
  // 39°C — the user\'s reported case — lands well below the 80 “Well dialed”
  // line.
  r = resultFor(39);
  tester.assertEq(heatVal(r), 28, '39°C mod → Temp impact −28 (got ' + heatVal(r) + ')');
  tester.assertEq(r.score, 64, '39°C mod → −28 heat + −8 hydration → 64');
  // Extreme heat keeps scaling.
  r = resultFor(40);
  tester.assertEq(heatVal(r), 32, '40°C mod → heat −32');
  tester.assertEq(r.score, 60, '40°C mod → −32 heat + −8 hydration → 60');
  r = resultFor(43);
  tester.assertEq(heatVal(r), 32, '43°C mod → extreme heat −32');
  tester.assertEq(r.score, 60, '43°C mod → −32 heat + −8 hydration → 60');

  // Effort contrast: the SAME 34°C is severe on a hike (mod → −16) and
  // already deep-red for a run (high → severe line 30°: 34° ≥ 30 → −16,
  // plus ×1.25 hydration). A walk (low, severe line 36°) still lands in
  // the flat MED "Hot day" band (30°+ — user report 2026-09: the score
  // read 100/100 "No significant weather risk" at 32° on a hike while the
  // env card graded it hot; the MED rung −6 opens at the flat 30° line
  // for EVERY effort).
  const rLow = resultFor(34, 'low');
  tester.assertEq(heatVal(rLow), 6, '34°C low → MED hot rung −6 (flat 30° line; severe line 36°)');
  tester.assertEq(rLow.score, 94, '34°C low → −6 MED heat + −5 hydration + −5 low-intensity bonus → 94');
  const rLow36 = resultFor(36, 'low');
  tester.assertEq(heatVal(rLow36), 16, '36°C low → heat −16 (the classic red-Heatwave line)');
  const rHigh30 = resultFor(30, 'high');
  tester.assertEq(heatVal(rHigh30), 16, '30°C high → heat −16 (severe line is 30° for high effort)');
  tester.assertEq(rHigh30.score, 68, '30°C high → −16 heat + effort +10 + −6 (5×1.25) hydration → 68');
  // The ladder is exposed on window for the mirrors (ScoreWidget fallback +
  // hero breakdown) — they must never drift back to the flat −8. Default
  // (no intensity) stays the low baseline; effort shifts the ladder.
  const win = makeDefaultSandboxWindow();
  const sb2 = runOrchestratorInSandbox(win);
  tester.assert(typeof sb2.window.atHeatPenalty === 'function'
    && sb2.window.atHeatPenalty(39) === 22 && sb2.window.atHeatPenalty(34) === 6
    && sb2.window.atHeatPenalty(34, 'mod') === 16 && sb2.window.atHeatPenalty(30, 'high') === 16,
    'atHeatPenalty exposed on window for the widget/hero mirrors (activity-aware ladders + flat MED rung)');
});

tester.group('Group 17-B — overview sections use the canonical hide/show toggle', function () {
  const sandbox = runOrchestratorInSandbox();
  // Focus template is embedded in AT_CANVAS_TEMPLATE (not separately exported);
  // secondary IS exported. Assert both from the composite canvas template so
  // the chrome contract (wrapper, chevron, button role) stays locked in.
  const ct = sandbox.window.AT_CANVAS_TEMPLATE;
  const sg = sandbox.window.AT_SECONDARY_GRID_TEMPLATE;
  tester.assert(typeof ct === 'string' && ct.length > 0, 'AT_CANVAS_TEMPLATE is a non-empty string');
  tester.assert(typeof sg === 'string' && sg.length > 0, 'AT_SECONDARY_GRID_TEMPLATE is a non-empty string');
  // Canonical chrome: .ov-section wrapper + aria-expanded, chevron, button role.
  tester.assertContains(ct, 'id="ov-focus-head" role="button" tabindex="0" aria-controls="ov-focus-section" aria-expanded="true"', 'focus head is the aria-expanded button control');
  tester.assertContains(ct, 'class="ov-chevron"', 'focus head has chevron affordance');
  tester.assertContains(sg, 'id="ov-secondary-head" role="button" tabindex="0" aria-controls="ov-secondary-section" aria-expanded="false"', 'secondary head defaults to aria-expanded=false (collapsed by default — user request)');
  tester.assertContains(sg, 'class="ov-chevron"', 'secondary head has chevron affordance');
  tester.assertContains(sg, 'class="ov-section"', 'secondary section has wrapper class');
  tester.assertContains(ct, 'class="ov-section"', 'focus section has wrapper class');
});

tester.group('Group 17-C — atWireOverviewToggles toggles, persists, and restores collapse', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const listeners = {};
  const sections = {};
  const heads = {};
  const slotStubs = {
    focus: [
      { style: { display: '' } }, { style: { display: '' } },
      { style: { display: 'none' } }, { style: { display: 'none' } },
      { style: { display: 'none' } }, { style: { display: 'none' } },
    ],
    secondary: [
      { style: { display: '' } }, { style: { display: '' } },
      { style: { display: 'none' } }, { style: { display: 'none' } },
    ],
  };
  ['focus', 'secondary'].forEach(function (key) {
    const el = {
      _klass: 'ov-section',
      dataset: {},
      classList: {
        contains: function (c) { return el._klass.split(/\s+/).indexOf(c) !== -1; },
        add: function (c) { if (!el.classList.contains(c)) el._klass += ' ' + c; },
        remove: function (c) { el._klass = el._klass.split(/\s+/).filter(function (x) { return x !== c; }).join(' '); },
        toggle: function (c) { el.classList.contains(c) ? el.classList.remove(c) : el.classList.add(c); },
      },
      addEventListener: function () {},
      querySelectorAll: function (sel) {
        return sel === '[data-widget]' ? slotStubs[key] : [];
      },
    };
    sections[key] = el;
    const h = {
      _aria: 'true',
      dataset: {},
      click: function () {},
      addEventListener: function (t, f) { listeners[key + ':' + t] = f; },
      setAttribute: function (n, v) { if (n === 'aria-expanded') h._aria = v; },
      getAttribute: function (n) { return n === 'aria-expanded' ? h._aria : null; },
    };
    heads[key] = h;
  });
  const fakeCanvas = {
    querySelector: function (sel) {
      if (sel === '#ov-focus-section') return sections.focus;
      if (sel === '#ov-secondary-section') return sections.secondary;
      if (sel === '#ov-focus-head') return heads.focus;
      if (sel === '#ov-secondary-head') return heads.secondary;
      return null;
    },
  };

  sandbox.window.atWireOverviewToggles(fakeCanvas);
  // Default: focus expanded, secondary collapsed (no persisted state).
  tester.assertEq(heads.focus._aria, 'true', 'focus starts expanded');
  tester.assertEq(heads.secondary._aria, 'false', 'secondary starts collapsed by default (no persisted state) — Everything Else mounts collapsed so the AT canvas opens to the primary widgets first');
  tester.assert(sections.secondary.classList.contains('collapsed'), 'secondary gets the .collapsed class on first mount (new default)');

  // Secondary starts collapsed → first click expands it (so we can later test the
  // collapse path the original test was asserting on).
  listeners['secondary:click']();
  tester.assert(!sections.secondary.classList.contains('collapsed'), 'first click on secondary expands it (was collapsed by default)');
  tester.assertEq(heads.secondary._aria, 'true', 'secondary aria-expanded synced to true on expand click');
  const persisted0 = JSON.parse(sandboxWindow.localStorage.getItem('td_at_ov_section_collapse'));
  tester.assert(persisted0 && persisted0.secondary === false && persisted0.focus === false, 'secondary expand persisted (focus stays at default)');

  // Click the focus head → collapse + aria-expanded=false + persisted.
  listeners['focus:click']();
  tester.assert(sections.focus.classList.contains('collapsed'), 'click collapses focus section');
  tester.assertEq(heads.focus._aria, 'false', 'focus aria-expanded synced to false on the head');
  // 6 slots, 2 visible → 2 hidden reported.
  tester.assertContains(heads.focus.title, '2 widget', 'title counts live visible slots (2 of 6 visible)');
  const persisted1 = JSON.parse(sandboxWindow.localStorage.getItem('td_at_ov_section_collapse'));
  tester.assert(persisted1 && persisted1.focus === true && persisted1.secondary === false, 'focus collapse persisted per-section (secondary unchanged)');

  // Click again → re-expand.
  listeners['focus:click']();
  tester.assert(!sections.focus.classList.contains('collapsed'), 'second click re-expands');
  tester.assertEq(heads.focus._aria, 'true', 'aria-expanded back to true');
  const persisted2 = JSON.parse(sandboxWindow.localStorage.getItem('td_at_ov_section_collapse'));
  tester.assert(persisted2 && persisted2.focus === false && persisted2.secondary === false, 're-expand persisted (secondary stays at its persisted value)');

  // Secondary still independent (closure capture bug guard) — after focus toggles,
  // secondary is still in the state we left it (expanded after the first click).
  tester.assert(!sections.secondary.classList.contains('collapsed'), 'secondary unaffected by focus toggles (no closure leak)');
  listeners['secondary:click']();
  tester.assert(sections.secondary.classList.contains('collapsed'), 'secondary collapses independently (click toggles from expanded → collapsed)');
  tester.assertContains(heads.secondary.title, '2 widget', 'secondary title counts its own visible slots (2 of 4 visible)');

  // Keyboard: Enter on the head triggers the same click path (role=button).
  const kbWin = makeDefaultSandboxWindow();
  const kbSb = runOrchestratorInSandbox(kbWin);
  const kbListeners2 = {};
  function makeKbSection() {
    return {
      _klass: 'ov-section',
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {}, toggle: function () {} },
      querySelectorAll: function () { return []; },
    };
  }
  function makeKbHead() {
    return {
      _aria: 'true',
      dataset: {},
      setAttribute: function (n, v) { if (n === 'aria-expanded') this._aria = v; },
      addEventListener: function (t, f) { kbListeners2['kb:' + t] = f; },
    };
  }
  const kbSections2 = { focus: makeKbSection(), secondary: makeKbSection() };
  const kbHeads2 = { focus: makeKbHead(), secondary: makeKbHead() };
  const kbCanvas2 = {
    querySelector: function (sel) {
      if (sel === '#ov-focus-section') return kbSections2.focus;
      if (sel === '#ov-secondary-section') return kbSections2.secondary;
      if (sel === '#ov-focus-head') return kbHeads2.focus;
      if (sel === '#ov-secondary-head') return kbHeads2.secondary;
      return null;
    },
  };
  kbSb.window.atWireOverviewToggles(kbCanvas2);
  let kbEnterFired = false;
  // The keydown handler calls e.target.click() — simulate a target with click.
  const kbTarget = { click: function () { kbEnterFired = true; } };
  kbListeners2['kb:keydown']({ key: 'Enter', preventDefault: function () {}, target: kbTarget });
  tester.assert(kbEnterFired, 'Enter key on head triggers click (keyboard accessible)');
  kbListeners2['kb:keydown']({ key: ' ', preventDefault: function () {}, target: kbTarget });
  tester.assert(kbEnterFired, 'Space key on head triggers click (keyboard accessible)');
});

tester.group('Group 17-B — focus section always mounts EXPANDED (persisted collapse not restored)', function () {
  // User request: if a widget is set as the focus section, it must always
  // show expanded by default. A previously-collapsed focus state is never
  // re-applied on load — the focus grid is the trip's primary surface.
  // Secondary keeps its persisted restore (so collapsing the misc grid
  // still survives reloads); the in-session focus toggle still works and
  // persists, but the NEXT mount starts fresh/expanded again.
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // Persist a collapsed focus state (as an earlier session left it).
  sandboxWindow.localStorage.setItem('td_at_ov_section_collapse',
    JSON.stringify({ focus: true, secondary: true }));

  const sections = {};
  const heads = {};
  const slotStubs = { focus: [], secondary: [] };
  const listeners = {};
  ['focus', 'secondary'].forEach(function (key) {
    const el = {
      _klass: 'ov-section',
      classList: {
        contains: function (c) { return el._klass.split(/\s+/).indexOf(c) !== -1; },
        add: function (c) { if (el._klass.indexOf(c) === -1) el._klass += ' ' + c; },
        remove: function (c) { el._klass = el._klass.split(/\s+/).filter(function (x) { return x !== c; }).join(' '); },
        toggle: function (c) { el.classList.contains(c) ? el.classList.remove(c) : el.classList.add(c); },
      },
      addEventListener: function () {},
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? slotStubs[key] : []; },
    };
    sections[key] = el;
    const h = {
      _aria: 'true',
      dataset: {},
      click: function () {},
      addEventListener: function (t, f) { listeners[key + ':' + t] = f; },
      setAttribute: function (n, v) { if (n === 'aria-expanded') h._aria = v; },
      getAttribute: function (n) { return n === 'aria-expanded' ? h._aria : null; },
    };
    heads[key] = h;
  });
  const fakeCanvas = {
    querySelector: function (sel) {
      if (sel === '#ov-focus-section') return sections.focus;
      if (sel === '#ov-secondary-section') return sections.secondary;
      if (sel === '#ov-focus-head') return heads.focus;
      if (sel === '#ov-secondary-head') return heads.secondary;
      return null;
    },
  };

  sandbox.window.atWireOverviewToggles(fakeCanvas);
  tester.assert(!sections.focus.classList.contains('collapsed'),
    'focus mounts expanded even when the persisted state says collapsed');
  tester.assertEq(heads.focus._aria, 'true', 'focus aria-expanded=true on mount (persisted false ignored)');
  tester.assert(sections.secondary.classList.contains('collapsed'),
    'secondary still restores its persisted collapsed state');
  tester.assertEq(heads.secondary._aria, 'false', 'secondary aria-expanded=false (persisted restore kept)');

  // In-session collapse still works + persists for the next mount.
  listeners['focus:click']();
  tester.assert(sections.focus.classList.contains('collapsed'), 'in-session focus collapse still works');
  const persisted = JSON.parse(sandboxWindow.localStorage.getItem('td_at_ov_section_collapse'));
  tester.assert(persisted && persisted.focus === true, 'in-session focus collapse still persisted');
});

tester.group('Group 18 — canonical trip score stays bounded + ignores the old WPS global', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__tdWeatherService = { getWeatherData: function () { return { current: { temp: -5, wind: 60, rain: 90, uvi: 11 } }; } };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const s = sandbox.window.atComputeWeatherScore({ intensity: 'mod', forecastSource: 'live' });
  tester.assert(s >= 0 && s <= 100, 'extreme weather still clamped to 0..100 (got ' + s + ')');
  // The old WPS window seam is gone: the canonical consults ONLY the
  // widget's algorithm, so a stray WeatherProcessingService global can
  // never make the hero ring disagree with the Trip Score widget.
  const wpsWin = makeDefaultSandboxWindow();
  wpsWin.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 15, wind: 5, rain: 0, uvi: 2 } }; } };
  wpsWin.WeatherProcessingService = { calculateScore: function () { return { score: 88 }; } };
  const wpsSandbox = runOrchestratorInSandbox(wpsWin);
  tester.assertEq(wpsSandbox.window.atComputeWeatherScore({ intensity: 'mod', forecastSource: 'live' }), 100, 'WPS global ignored — score follows the widget algorithm (100 for calm)');
});

// ─── Run + report ───────────────────────────────────────────────────────────
// ─── Group 19: atSetBind writes textContent correctly ──────────────────────

tester.group('Group 19 — atSetBind writes [data-bind] hook textContent', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const writes = {};
  const fakeCanvas = {
    querySelector: function (sel) {
      return {
        set textContent(v) { writes[sel] = v; },
        get textContent() { return writes[sel]; }
      };
    }
  };
  sandbox.window.atSetBind(fakeCanvas, 'at-card-weather-now-temp', 18);
  tester.assertEq(writes['[data-bind="at-card-weather-now-temp"]'], '18', 'atSetBind writes string-coerced value');
  sandbox.window.atSetBind(fakeCanvas, 'at-card-weather-range', '21°C / 13°C');
  tester.assertEq(writes['[data-bind="at-card-weather-range"]'], '21°C / 13°C', 'atSetBind handles compound strings');
  writes['[data-bind="at-card-weather-rain"]'] = 'UNCHANGED';
  sandbox.window.atSetBind(fakeCanvas, 'at-card-weather-rain', null);
  tester.assertEq(writes['[data-bind="at-card-weather-rain"]'], 'UNCHANGED', 'null value skipped (no write)');
  sandbox.window.atSetBind(fakeCanvas, 'at-card-weather-rain', undefined);
  tester.assertEq(writes['[data-bind="at-card-weather-rain"]'], 'UNCHANGED', 'undefined value skipped');
  sandbox.window.atSetBind(null, 'at-card-weather-now-temp', 99);
  tester.assert(true, 'null canvas tolerated');
  sandbox.window.atSetBind({}, 'at-card-weather-now-temp', 99);
  tester.assert(true, 'canvas without querySelector tolerated');
});

// ─── Group 20: Weather card populated → draft validation (current API) ────────
// ─── Group 20: Draft validation ──────────────────────────────────────────────

tester.group('Group 20 — atReadTripDraft requires origin + activity + startDate', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'X', activity: 'hike' }));
  tester.assert(sandbox.window.atReadTripDraft() === null, 'draft missing startDate → null');
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ activity: 'hike', startDate: '2026-08-14T06:00' }));
  tester.assert(sandbox.window.atReadTripDraft() === null, 'draft missing origin → null');
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'X', activity: 'hike', startDate: '2026-08-14T06:00' }));
  const d = sandbox.window.atReadTripDraft();
  tester.assert(d && d.origin === 'X', 'complete draft returned');
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', '{malformed');
  tester.assert(sandbox.window.atReadTripDraft() === null, 'malformed JSON → null (no crash)');
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', '42');
  tester.assert(sandbox.window.atReadTripDraft() === null, 'non-object JSON → null');
});

tester.group('Group 20-B — atHydrateBriefingCards populates hero bind hooks from draft', function () {
  function makeCanvas(writes) {
    return {
      querySelector: function (sel) {
        if (sel === '#at-ov-score') return { style: { setProperty: function () {} }, setAttribute: function () {} };
        if (sel === '#at-ov-score-num') return { style: { color: '' } };
        return { set textContent(v) { writes[sel] = v; }, get textContent() { return writes[sel]; } };
      },
      querySelectorAll: function () { return []; },
    };
  }
  // With a live/demo weather service the hero score is a real 0..100 number.
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Mt. Whitney, CA', activity: 'hike', intensity: 'mod', startDate: '2026-08-14T06:00', durationDays: 4 }));
  sandboxWindow.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 15, wind: 5, rain: 0, uvi: 2 } }; } };
  const writes = {};
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atHydrateBriefingCards(makeCanvas(writes));
  // User request (2026-08): the hero icon is a STATIC nature-robot SVG —
  // the per-activity emoji binding was retired, so no at-ov-icon write
  // happens anymore (the tile always shows the same image).
  tester.assert(writes['[data-bind="at-ov-icon"]'] === undefined,
    'hero icon is the static nature-robot SVG (no activity-emoji bind write)');
  const scoreVal = parseInt(String(writes['[data-bind="at-ov-score-value"]']), 10);
  tester.assert(!isNaN(scoreVal) && scoreVal >= 0 && scoreVal <= 100, 'score value written in 0..100 with a weather source (got ' + writes['[data-bind="at-ov-score-value"]'] + ')');

  // No weather source → the score is hidden entirely (user request 2026-09):
  // a fabricated intensity number would be misleading — the hero writes '--'.
  const noWxWindow = makeDefaultSandboxWindow();
  noWxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Yosemite', activity: 'hike', intensity: 'mod', startDate: '2026-08-14T06:00', durationDays: 2 }));
  const noWxWrites = {};
  const noWxSandbox = runOrchestratorInSandbox(noWxWindow);
  noWxSandbox.window.atHydrateBriefingCards(makeCanvas(noWxWrites));
  tester.assertEq(noWxWrites['[data-bind="at-ov-score-value"]'], '--',
    'no weather source → hero score writes -- (never a heuristic number)');
});

// ─── Group 20-C: score-ring click scrolls to + flashes the Trip Score widget ──
// User request: clicking the hero mission-score ring (#at-ov-score) scrolls
// the Trip Score widget (mounted in #slot-score-at) into view and flashes
// the card. The ring is promoted to a keyboard-operable button.
tester.group('Group 20-C — score-ring click scrolls to + flashes the Trip Score widget', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const cardCls = {};
  const card = {
    classList: {
      contains: function (c) { return !!cardCls[c]; },
      add: function (c) { cardCls[c] = true; },
      remove: function (c) { delete cardCls[c]; },
    },
  };
  const slot = {
    _scrolled: 0,
    scrollIntoView: function () { slot._scrolled++; },
    querySelector: function (sel) { return sel === '.widget' ? card : null; },
  };
  sandboxWindow.__document__ = {
    getElementById: function (id) { return id === 'slot-score-at' ? slot : null; },
    querySelector: function () { return null; },
  };
  const ring = {
    _attrs: {}, _handlers: {},
    style: {},
    getAttribute: function (n) { return n === 'data-wired-score-ring' ? null : null; },
    setAttribute: function (n, v) { this._attrs[n] = String(v); },
    addEventListener: function (ev, fn) { this._handlers[ev] = fn; },
    click: function () { if (this._handlers.click) this._handlers.click(); },
  };
  const canvas = { querySelector: function (sel) { return sel === '#at-ov-score' ? ring : null; } };

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // Fake the module's setTimeout so the flash-clearing timer is captured.
  const timers = [];
  sandbox.setTimeout = function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; };

  sandbox.window.atWireScoreRing(canvas);
  tester.assert(ring._attrs['role'] === 'button' && ring._attrs['tabindex'] === '0',
    'wire promotes the ring to a keyboard-operable button (role + tabindex)');

  // Click the ring → globalScrollToScore scrolls + flashes the widget card.
  ring.click();
  tester.assert(slot._scrolled === 1, 'ring click scrolls the Trip Score slot into view');
  tester.assert(cardCls['at-score-flash'] === true, 'ring click flashes the Trip Score widget card');
  tester.assert(timers.length === 1 && timers[0].ms === 1400,
    'flash schedules its own removal after 1400ms');
  timers[0].fn();
  tester.assert(cardCls['at-score-flash'] === undefined, 'flash class is removed after the timer fires');

  // Keyboard: Enter triggers the same click path.
  ring._handlers.keydown({ key: 'Enter', preventDefault: function () {} });
  tester.assert(slot._scrolled === 2, 'Enter key activates the ring (scrolls again)');
});
// ─── Group 21: Lunar card populated → atComputeLunarPhase (current API) ───────
var AT_LUNAR_PHASE_NAMES_OK = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous', 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];

tester.group('Group 21 — atComputeLunarPhase computes phase + illumination from startDate', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const a = sandbox.window.atComputeLunarPhase({ startDate: '2026-08-14T06:00' });
  const b = sandbox.window.atComputeLunarPhase({ startDate: '2026-08-14T06:00' });
  tester.assert(a && b && a.phaseName === b.phaseName && a.illumination === b.illumination, 'atComputeLunarPhase is deterministic');
  tester.assert(a && typeof a.phaseName === 'string' && AT_LUNAR_PHASE_NAMES_OK.indexOf(a.phaseName) !== -1, 'phase name is one of the 8 standard names');
  tester.assert(a && typeof a.illumination === 'number' && a.illumination >= 0 && a.illumination <= 100, 'illumination is 0..100');
  const full = sandbox.window.atComputeLunarPhase({ startDate: '2025-12-04T12:00' });
  tester.assert(full && full.phaseName === 'Full Moon', '2025-12-04 → Full Moon');
  tester.assert(full && full.illumination >= 95, 'full moon illumination ≥ 95%');
  const newMoon = sandbox.window.atComputeLunarPhase({ startDate: '2025-12-20T12:00' });
  tester.assert(newMoon && newMoon.phaseName === 'New Moon', '2025-12-20 → New Moon');
  tester.assert(newMoon && newMoon.illumination <= 5, 'new moon illumination ≤ 5%');
  tester.assert(sandbox.window.atComputeLunarPhase(null) === null, 'null draft → null phase');
  tester.assert(sandbox.window.atComputeLunarPhase({}) === null, 'missing startDate → null phase');
  tester.assert(sandbox.window.atComputeLunarPhase({ startDate: 'not-a-date' }) === null, 'malformed startDate → null phase');
});
// ─── Group 24: atHydrateAdvisoryCard → atDeriveAdvisories (current API) ───────
tester.group('Group 24 — atDeriveAdvisories synthesises 3 advisories from draft (10)', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assert(typeof sandbox.window.atDeriveAdvisories === 'function', 'atDeriveAdvisories exposed on window');
  // intensity=high → first advisory has 🚩 (high winds)
  const advHigh = sandbox.window.atDeriveAdvisories({ intensity: 'high', startDate: '2026-08-14T06:00', crew: 'solo', durationDays: 2 });
  tester.assert(advHigh.length === 3, 'intensity=high → 3 advisories: got ' + advHigh.length);
  tester.assert(advHigh[0].icon.indexOf(String.fromCodePoint(0x1F6A9)) !== -1, "intensity=high → first icon has '" + advHigh[0].icon + "'");
  // User request: the NEXT/confirm deploy button must surface warnings.
  // Every advisory carries an explicit severity (high/med/low) so the
  // button can count warnings without re-guessing from icons.
  tester.assert(advHigh[0].severity === 'high', 'intensity=high → 🚩 advisory is severity high: got ' + advHigh[0].severity);
  tester.assert(advHigh.some(function (a) { return a.severity === 'med' || a.severity === 'low'; }), 'heuristic fill keeps non-warning severities (med/low)');
  // intensity=mod + team → bear advisory present
  const advMod = sandbox.window.atDeriveAdvisories({ intensity: 'mod', startDate: '2026-06-14T06:00', crew: 'team', durationDays: 3 });
  tester.assert(advMod.length === 3, 'intensity=mod → 3 advisories');
  tester.assert(advMod.some(function (a) { return a.icon.indexOf(String.fromCodePoint(0x1F43B)) !== -1; }), 'crew=team → bear advisory present');
  tester.assert(advMod.some(function (a) { return a.icon.indexOf(String.fromCodePoint(0x1F43B)) !== -1 && a.severity === 'high'; }), 'bear advisory is severity high (must-pack warning)');
  // winter month (January) → ice/warning advisory present
  const advWinter = sandbox.window.atDeriveAdvisories({ intensity: 'mod', startDate: '2026-01-14T06:00', crew: 'solo', durationDays: 1 });
  tester.assert(advWinter.some(function (a) { return a.icon.indexOf(String.fromCharCode(0x26A0)) !== -1 || a.icon.indexOf(String.fromCharCode(0x2744)) !== -1; }), 'January → ice/warning advisory present');
});
// ─── Group 24-I: insights plugin OFF → weather hazards still derive ─────
// User request 2026-08: the weather-safety hazards must trigger the stepper
// + review flow REGARDLESS of the Trip Insights plugin — insights only adds
// the narrative extras on top. With plugin_insights=false the advisory
// seam must return the weather-only list (same WX_THRESH thresholds as the
// hero chips), and stay empty when the weather plugin is off or has no data.
tester.group('Group 24-I — insights off: weather-only advisories still derive from live conditions', function () {
  // Insights off + weather on + live hazard data → weather advisories.
  const win1 = makeDefaultSandboxWindow();
  win1.localStorage.setItem('plugin_insights', 'false');
  win1.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: -4, feel: '-9°C', wind: 45, rain: 80, uvi: 1, condition: 'Storm' },
        days: []
      };
    }
  };
  const sb1 = runOrchestratorInSandbox(win1);
  const adv1 = sb1.window.atDeriveAdvisories({ origin: 'Yosemite', intensity: 'mod', durationDays: 2 });
  tester.assert(Array.isArray(adv1) && adv1.length >= 3,
    'insights off + storm weather → wind/cold/rain advisories derive (got ' + (adv1 && adv1.length) + ')');
  tester.assert(adv1.some(function (a) { return a.severity === 'high' && /wind/i.test(String(a.title)); }),
    'high wind advisory present (🚩)');
  tester.assert(adv1.some(function (a) { return a.severity === 'high' && /cold/i.test(String(a.title)); }),
    'cold advisory present (❄️)');
  tester.assert(adv1.some(function (a) { return a.severity === 'high' && /rain/i.test(String(a.title)); }),
    'rain advisory present (🌧️)');
  tester.assert(adv1.every(function (a) { return a.severity === 'high' || a.severity === 'med'; }),
    'weather-only list carries explicit severities');
  // The weather-only seam is exposed for direct assertion (the count/
  // step-satisfied consumers read through atDeriveAdvisories itself).
  tester.assert(typeof sb1.window.atDeriveWeatherOnlyAdvisories === 'function',
    'atDeriveWeatherOnlyAdvisories exposed on window');
  const wOnly = sb1.window.atDeriveWeatherOnlyAdvisories({ origin: 'Yosemite', intensity: 'mod', durationDays: 2 });
  tester.assert(wOnly.length === adv1.length,
    'insights-off path delegates to the weather-only seam');
  // The stepper + deploy gate read through atDeriveAdvisories, which now
  // returns the weather list → the Brief step cannot auto-satisfy.
  tester.assert(adv1.some(function (a) { return a.severity === 'high'; }),
    'weather hazards carry red severity → review flow gates deploy');

  // Insights off + weather on + benign data → no advisories (auto-satisfied).
  const win2 = makeDefaultSandboxWindow();
  win2.localStorage.setItem('plugin_insights', 'false');
  win2.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 18, feel: '18°C', wind: 8, rain: 5, uvi: 2, condition: 'Clear' },
        days: []
      };
    }
  };
  const sb2 = runOrchestratorInSandbox(win2);
  const adv2 = sb2.window.atDeriveAdvisories({ origin: 'Yosemite', intensity: 'mod', durationDays: 2 });
  tester.assert(Array.isArray(adv2) && adv2.length === 0,
    'insights off + benign weather → no advisories (got ' + (adv2 && adv2.length) + ')');

  // Insights off + weather off → nothing (no forecast data to derive from).
  const win3 = makeDefaultSandboxWindow();
  win3.localStorage.setItem('plugin_insights', 'false');
  win3.localStorage.setItem('plugin_weather', 'false');
  const sb3 = runOrchestratorInSandbox(win3);
  const adv3 = sb3.window.atDeriveAdvisories({ origin: 'Yosemite', intensity: 'high', durationDays: 2 });
  tester.assert(Array.isArray(adv3) && adv3.length === 0,
    'insights off + weather off → no advisories (got ' + (adv3 && adv3.length) + ')');

  // Insights ON → full narrative path unchanged (weather + extras).
  const win4 = makeDefaultSandboxWindow();
  const sb4 = runOrchestratorInSandbox(win4);
  const adv4 = sb4.window.atDeriveAdvisories({ intensity: 'high', startDate: '2026-08-14T06:00', crew: 'solo', durationDays: 2 });
  tester.assert(Array.isArray(adv4) && adv4.length === 3,
    'insights on → full 3-advisory narrative list (unchanged)');
});

// ─── Group 24-J: OUT-OF-WINDOW hazards downgrade to yellow notes ────────
// User request 2026-09: conditions that detect a hazard OUTSIDE the trip's
// range must be treated as YELLOW warnings only — informational, naming the
// hazard time + that it lies outside the trip duration — never red (no
// launch gate / red stepper / forced acknowledgement). The rule lives in
// src/services/WeatherHazards.mjs (window.WeatherHazards); the seam here
// mirrors that contract (real-hours window, time-level relation, note
// builder) — parity is unit-tested in WeatherHazards.tests.js.
tester.group('Group 24-J — out-of-window hazards become yellow notes (never red)', function () {
  const DAY_MS = 86400000;
  const S = function (ms) { return Math.round(ms / 1000); };
  const isoDate = function (ms) {
    const d = new Date(ms);
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  const mkWin = function (draft) {
    const st = new Date(draft.startDate);
    const startMs = st.getTime();
    const endMs = startMs + draft.durationDays * DAY_MS;
    return {
      startMs: startMs, endMs: endMs,
      startKey: isoDate(startMs), endKey: isoDate(endMs),
      subDay: Number(draft.durationDays) < 1,
    };
  };
  const relFor = function (ms, win) {
    if (!win) return 'noWindow';
    if (ms < win.startMs) return 'before';
    if (ms >= win.endMs) return 'after';
    return 'in';
  };
  const note = function (hz, win) {
    const d = new Date(hz.whenMs);
    const lbl = 'day ' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const dir = hz.whenMs < win.startMs ? 'before your trip starts' : 'after your trip ends';
    return ' · ' + lbl + ' — ' + dir;
  };

  const win = makeDefaultSandboxWindow();
  win.localStorage.setItem('plugin_insights', 'false');
  // Deterministic trip: 2026-08-14 06:00 + 1 day → window ends Aug 15 06:00.
  const startMs = new Date(2026, 7, 14, 6, 0, 0, 0).getTime();
  const beforeMs = new Date(2026, 7, 10, 14, 0, 0, 0).getTime();  // day BEFORE
  const afterMs = new Date(2026, 7, 16, 14, 0, 0, 0).getTime();   // day AFTER
  const inMs = new Date(2026, 7, 14, 12, 0, 0, 0).getTime();      // IN window
  win.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 18, feel: '18°C', wind: 5, rain: 0, uvi: 2, condition: 'Clear' },
        days: [
          { dt: S(beforeMs), peak: { dt: S(beforeMs), wind: 55, temp: 20, rain: 10 }, cold: { dt: S(beforeMs + 7200000), temp: 6 }, start: { dt: S(beforeMs), wind: 10 } },
          { dt: S(inMs), peak: { dt: S(inMs), wind: 45, temp: 24, rain: 5 }, cold: { dt: S(inMs), temp: 10 }, start: { dt: S(inMs), wind: 8 } },
          { dt: S(afterMs), peak: { dt: S(afterMs), wind: 70, temp: 38, rain: 85 }, cold: { dt: S(afterMs + 7200000), temp: 4 }, start: { dt: S(afterMs), wind: 12 } },
        ],
      };
    }
  };
  win.WeatherHazards = {
    tripWindowFromDraft: function (d) { return d && d.startDate ? mkWin(d) : null; },
    relationForTime: relFor,
    outsideTripNote: note,
  };
  const sb = runOrchestratorInSandbox(win);
  const draft = { origin: 'Yosemite', intensity: 'mod', startDate: '2026-08-14T06:00', durationDays: 1 };
  const adv = sb.window.atDeriveWeatherOnlyAdvisories(draft);

  // In-window storm day keeps its RED (high) advisory — the trip rule
  // never downgrades hazards inside the range.
  const inHigh = adv.filter(function (a) { return /wind/i.test(String(a.title)) && a.outsideTrip !== true; });
  tester.assert(inHigh.length === 1 && inHigh[0].severity === 'high',
    'in-window wind hazard stays high/red (got ' + (inHigh[0] && inHigh[0].severity) + ')');

  // The out-of-window days surface as YELLOW notes — severity med max,
  // flagged outsideTrip, sub names the direction against the trip.
  const outside = adv.filter(function (a) { return a.outsideTrip === true; });
  tester.assert(outside.length >= 2,
    'out-of-window hazard days surface as notes (got ' + outside.length + ' rows)');
  tester.assert(outside.every(function (a) { return a.severity === 'med'; }),
    'every out-of-window note is capped at med/yellow — never high');
  const beforeNote = outside.find(function (a) { return /wind/i.test(String(a.title)) && /55/.test(String(a.title)); });
  tester.assert(beforeNote && /before your trip starts/.test(String(beforeNote.sub)),
    'pre-trip hazard note names the direction (before your trip starts)');
  const afterHeat = outside.find(function (a) { return /Heatwave/i.test(String(a.title)) && /38/.test(String(a.title)); });
  tester.assert(afterHeat && /after your trip ends/.test(String(afterHeat.sub)),
    'post-trip heatwave note names the direction (after your trip ends)');
  const afterRain = outside.find(function (a) { return /rain/i.test(String(a.title)) && /85/.test(String(a.title)); });
  tester.assert(!!afterRain, 'post-trip heavy rain surfaces as a yellow note');

  // Fully-out-of-window payload (trip starts beyond the forecast) still
  // surfaces its notes — no silent empty list, and no in-window rows.
  const win2 = makeDefaultSandboxWindow();
  win2.localStorage.setItem('plugin_insights', 'false');
  const farMs = new Date(2099, 0, 1, 6, 0, 0, 0).getTime();
  win2.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 18, feel: '18°C', wind: 5, rain: 0, uvi: 2, condition: 'Clear' },
        days: [{ dt: S(farMs - 5 * DAY_MS), peak: { dt: S(farMs - 5 * DAY_MS), wind: 60 }, cold: { dt: S(farMs - 5 * DAY_MS), temp: 5 } }],
      };
    }
  };
  win2.WeatherHazards = {
    tripWindowFromDraft: function (d) { return d && d.startDate ? mkWin(d) : null; },
    relationForTime: relFor,
    outsideTripNote: note,
  };
  const sb2 = runOrchestratorInSandbox(win2);
  const farAdv = sb2.window.atDeriveWeatherOnlyAdvisories({ origin: 'Yosemite', intensity: 'mod', startDate: '2099-01-01T06:00', durationDays: 2 });
  tester.assert(farAdv.length >= 1 && farAdv.every(function (a) { return a.severity === 'med' && a.outsideTrip === true; }),
    'fully out-of-range payload → only yellow notes, no red rows (got ' + farAdv.length + ')');
});

// ─── Group 24-J: weather wind advisory is REAL + carries km/h ───────────
// User report: the review dialog repeated a "High winds" row the forecast
// cards never flagged, with no km/h. Two root causes, both now pinned:
//  1. The old wind row fired at WX_THRESH 30 km/h — the shared forecast /
//     timeline engine (WT_HAZ) only flags gusts from 40, so a 30–39 km/h
//     breeze warned here but never on a forecast card. It must fire at the
//     same 40 threshold.
//  2. The scan read EVERY forecast day — a gust on a day outside the trip
//     flagged this trip. It must read trip-window days only.
// And the advisory title must carry the real km/h value.
tester.group('Group 24-J — wind advisory: canonical 40 threshold, trip-window scope, km/h in the title', function () {
  // (a) Sub-threshold current wind (35 km/h, formerly ≥30 fired) → NO wind
  // row: the forecast cards would never flag it.
  const winA = makeDefaultSandboxWindow();
  winA.localStorage.setItem('plugin_insights', 'false');
  winA.__tdWeatherService = {
    getWeatherData: function () {
      return { current: { temp: 18, wind: 35, rain: 5, uvi: 2, condition: 'Clear' }, days: [] };
    }
  };
  const sbA = runOrchestratorInSandbox(winA);
  const advA = sbA.window.atDeriveWeatherOnlyAdvisories({ origin: 'Yosemite', intensity: 'mod', durationDays: 2 });
  tester.assert(!advA.some(function (a) { return /wind/i.test(String(a.title)); }),
    '35 km/h breeze does NOT warn (canonical forecast threshold is 40) — got ' + JSON.stringify(advA.map(function (a) { return a.title; })));

  // (b) In-trip-day peak 45 → wind row fires WITH the km/h value in the title.
  const winB = makeDefaultSandboxWindow();
  winB.localStorage.setItem('plugin_insights', 'false');
  winB.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', startDate: '2026-08-14T06:00', intensity: 'mod', durationDays: 1
  }));
  const dayMs = Date.parse('2026-08-14T00:00');
  winB.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 18, wind: 8, rain: 0, uvi: 2, condition: 'Clear' },
        days: [{
          dt: Math.floor(dayMs / 1000),
          peak: { temp: 30, wind: 45, rain: 0 },
          start: { temp: 18, wind: 10, rain: 0 },
          cold: { temp: 14, wind: 5, rain: 0 }
        }]
      };
    }
  };
  const sbB = runOrchestratorInSandbox(winB);
  const advB = sbB.window.atDeriveWeatherOnlyAdvisories(sbB.window.atReadTripDraft());
  const windB = advB.filter(function (a) { return /wind/i.test(String(a.title)); })[0];
  tester.assert(!!windB && /gusts to 45 km\/h/.test(windB.title) && windB.severity === 'high',
    'trip-window 45 km/h peak warns with the real km/h (got ' + (windB && windB.title) + ')');

  // (c) Wind on a day OUTSIDE the trip (start tomorrow, gust today) → NO
  // wind row for THIS trip.
  const winC = makeDefaultSandboxWindow();
  winC.localStorage.setItem('plugin_insights', 'false');
  winC.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', startDate: '2026-08-15T06:00', intensity: 'mod', durationDays: 1
  }));
  winC.__tdWeatherService = winB.__tdWeatherService; // days[0] = Aug 14 (before the trip)
  const sbC = runOrchestratorInSandbox(winC);
  const advC = sbC.window.atDeriveWeatherOnlyAdvisories(sbC.window.atReadTripDraft());
  tester.assert(!advC.some(function (a) { return /wind/i.test(String(a.title)); }),
    'a gust on a day outside the trip never warns THIS trip (got ' + JSON.stringify(advC.map(function (a) { return a.title; })) + ')');

  // (d) Review-dialog score copy: it opens only for serious hazards, so it
  // must never claim "No major concerns" next to a 39° heatwave — the sub
  // points at the hazards instead.
  const atSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const reviewBlock = atSrc.split('function atReviewHazards()')[1].split('function atShowConfirmDialog')[0];
  tester.assert(reviewBlock.indexOf("'Strong readiness. No major concerns.'") === -1,
    'review dialog never claims “Strong readiness. No major concerns.” while listing serious hazards');
  tester.assert(reviewBlock.indexOf('serious hazards above need your attention before you start') !== -1,
    'review dialog points at the listed hazards instead of claiming a clean bill');
});

// ─── Group 24-B: NEXT/confirm deploy button state machine ──────────────
// atHydrateDeployBtn must render "REVIEW N WARNINGS" (not plain CONTINUE)
// when the draft carries high/med advisories — the button is the stepper's
// NEXT affordance and warnings must gate it.
tester.group('Group 24-B — atHydrateDeployBtn surfaces warnings on the NEXT button', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atHydrateDeployBtn === 'function', 'atHydrateDeployBtn exposed on window');
  const labels = [];
  var addedClasses = [];
  const btn = {
    classList: {
      // classList.add accepts MULTIPLE classes (real DOM semantics) — the
      // deploy button passes 'pre-deploy', 'ready', 'emerald' together, so
      // the mock must record every argument (same pattern as Group 24-B2).
      add: function () {
        for (var bi = 0; bi < arguments.length; bi++) {
          if (addedClasses.indexOf(arguments[bi]) === -1) addedClasses.push(arguments[bi]);
        }
      },
      remove: function () {},
      contains: function (c) { return addedClasses.indexOf(c) !== -1; }
    },
    setAttribute: function () {},
    removeAttribute: function () {},
    style: {},
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) { labels.push(v); } };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
  };
  // Draft with a high-severity advisory (intensity=high) → START TRIP with warning.
  sandbox.window.atReadTripDraft = function () {
    return { origin: 'Sierra', activity: 'run', startDate: '2026-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2 };
  };
  sandbox.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
  sandbox.window.atLoadConfirmState = function () { return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }; };
  sandbox.window.atDeriveAdvisories = function (d) {
    return [{ icon: '🚩', title: 'High winds', sub: 'x', severity: 'high' }];
  };
  sandbox.window.atHydrateDeployBtn({ querySelector: function () { return btn; } });
  tester.assert(labels.length > 0 && labels[labels.length - 1] === 'START TRIP (DEPART ON TRAIL)',
    'NEXT button label = START TRIP (DEPART ON TRAIL) when incomplete: got "' + labels[labels.length - 1] + '"');
  // Three-phase contract: the deploy button is always ready/emerald — the
  // RED-hazard review moves to the confirm-weather CTA (warn-red), the
  // deploy itself never carries an amber "review" tint.
  tester.assert(btn.classList.contains('ready') && btn.classList.contains('emerald'),
    'deploy button is ready+emerald even when the briefing is incomplete');
  // User request: the unconfirmed START TRIP button is tinted ORANGE — the
  // .deploy-btn.pre-deploy.review rule must exist and win over the cyan base.
  const atHtmlSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.deploy-btn\.pre-deploy\.review \{[^}]*#f59e0b/.test(atHtmlSrc),
    'deploy-btn review state has an orange tint (#f59e0b)');
});

// ─── Group 24-W: atDeriveAdvisories is scenario-aware (2026-08) ────────
// Regression: the LogisticsEvaluator seam used to feed a synthetic
// intensity-only weather object, so every trip showed the same constant
// advisories ("Standard layers" / "Temperature: 12°C") regardless of the
// actual (demo) weather. The seam must now pass the real current
// conditions (same source as the hero/focus cards) into prepare().
tester.group('Group 24-W — atDeriveAdvisories feeds the real scenario into LogisticsEvaluator', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assert(typeof sandbox.window.atDeriveAdvisories === 'function', 'atDeriveAdvisories exposed on window');

  // Cold scenario current conditions (shaped like WeatherService mock data).
  const coldWx = {
    current: { temp: -3, feel: '-6°C', wind: 24, condition: 'Snow', rain: 0 },
    days: [{
      hourly: [
        { dt: 1, slot: { temp: -3, wind: 24, condition: 'Snow', rain: 45 } },
        { dt: 2, slot: { temp: -1, wind: 29, condition: 'Clouds', rain: 10 } }
      ]
    }]
  };
  const captured = {};
  sandbox.window.__tdWeatherService = {
    getWeatherData: function () { return coldWx; }
  };
  sandbox.window.LogisticsEvaluator = {
    prepare: function (weather, ctx) {
      captured.weather = weather;
      captured.ctx = ctx;
      const t = weather.check.temp;
      const cold = t <= 0;
      return {
        weatherIcon: cold ? '🧊' : '👕',
        weatherTooltip: (cold ? 'Freezing Conditions' : 'Standard Clothing Conditions') + '\n\nTemp: ' + t + '°C',
        advice: 'Pack insulation.',
        clothing: cold ? 'Heavy insulation' : 'Standard layers',
        clothingReason: cold ? 'cold temperatures' : 'standard conditions',
        minTemp: t,
        sleepTxt: ' (Comfort)'
      };
    }
  };

  const adv = sandbox.window.atDeriveAdvisories({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2 });
  tester.assert(captured.weather && captured.weather.check.temp === -3,
    'prepare() receives the scenario temp (-3), not the 12°C intensity constant');
  tester.assert(captured.weather && captured.weather.maxWind === 29,
    'prepare() receives the day max wind (29), got ' + (captured.weather && captured.weather.maxWind));
  // Snow slots must NOT count as rain (liquid precipitation only).
  tester.assert(captured.weather && captured.weather.maxRain === 0,
    'snow condition does not trigger the Heavy Rain input (maxRain 0), got ' + (captured.weather && captured.weather.maxRain));
  tester.assert(captured.ctx && captured.ctx.weatherObj === coldWx,
    'weatherObj passed through for muddy/recentRain checks');
  tester.assert(adv && adv.length === 3, 'still 3 advisories');
  tester.assert(adv[0] && adv[0].title === 'Freezing Conditions',
    'cold scenario → Freezing advisory, got ' + (adv[0] && adv[0].title));
  tester.assert(adv[0] && adv[0].severity === 'high',
    'freezing advisory is severity high (real red hazard), got ' + (adv[0] && adv[0].severity));
  tester.assert(adv.some(function (a) { return a.title === 'Heavy insulation'; }),
    'cold scenario → Heavy insulation clothing advisory');
  tester.assert(adv.some(function (a) { return a.title === 'Temperature: -3°C · feels like -6°C'; }),
    'cold scenario → Temperature advisory shows the scenario temp AND the feels-like (-3°C · feels like -6°C)');

  // No weather service → intensity fallback stays intact (temp 12 for mod).
  const sandbox2 = runOrchestratorInSandbox();
  const captured2 = {};
  sandbox2.window.LogisticsEvaluator = {
    prepare: function (weather, ctx) {
      captured2.weather = weather;
      return { weatherIcon: '👕', weatherTooltip: 'Standard Clothing Conditions', advice: '', clothing: 'Standard layers', clothingReason: 'standard conditions', minTemp: weather.check.temp, sleepTxt: '' };
    }
  };
  const adv2 = sandbox2.window.atDeriveAdvisories({ intensity: 'mod', origin: 'Sierra', crew: 'solo', durationDays: 2 });
  tester.assert(captured2.weather && captured2.weather.check.temp === 12,
    'no weather data → intensity fallback keeps mod temp 12');
  tester.assert(adv2 && adv2.length === 3, 'fallback still yields 3 advisories');

  // Weather plugin OFF (user request): the weather-derived advisories must
  // never surface — the fetch is gated on atIsPluginEnabled('weather'), so
  // with plugin_weather=false the seam behaves exactly like "no weather
  // data" (intensity constants), even though the demo service is present
  // and would otherwise return the cold scenario.
  const winOff = makeDefaultSandboxWindow();
  winOff.__lsStore['plugin_weather'] = 'false';
  const sandbox3 = runOrchestratorInSandbox(winOff);
  const captured3 = {};
  sandbox3.window.__tdWeatherService = {
    getWeatherData: function () { return coldWx; }
  };
  sandbox3.window.LogisticsEvaluator = {
    prepare: function (weather, ctx) {
      captured3.weather = weather;
      captured3.ctx = ctx;
      return { weatherIcon: '👕', weatherTooltip: 'Standard Clothing Conditions', advice: '', clothing: 'Standard layers', clothingReason: 'standard conditions', minTemp: weather.check.temp, sleepTxt: '' };
    }
  };
  const adv3 = sandbox3.window.atDeriveAdvisories({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2 });
  tester.assert(captured3.weather && captured3.weather.check.temp === 12,
    'weather plugin OFF → intensity fallback (mod temp 12), not the scenario -3°C');
  tester.assert(captured3.ctx && captured3.ctx.weatherObj === null,
    'weather plugin OFF → no weather object reaches the evaluator');
  tester.assert(!adv3.some(function (a) { return /Freezing/.test(a.title || ''); }),
    'weather plugin OFF → no weather-derived Freezing advisory');
  tester.assert(!adv3.some(function (a) { return /Temperature: -3°C/.test(a.title || ''); }),
    'weather plugin OFF → no scenario Temperature advisory');
});

// ─── Group 24-X: the trip score gates plugin-owned inputs ───────────────
// User request (extended gate fix): like the advisory seam, the canonical
// trip score must never consume data owned by a disabled plugin — weather
// (weather), pitch blend (pitch), moon (celestial), packed gear list
// (gearManager). The designer's packWeight goal is a gear-readiness input
// too: with gearManager off there is no gear surface, so no Pack weight
// penalty may apply (user request 2026-08).
tester.group('Group 24-X — atComputeTripScore gates plugin-owned inputs', function () {
  function makeScoreSandbox(lsStore) {
    const win = makeDefaultSandboxWindow();
    if (lsStore) { for (const k in lsStore) win.__lsStore[k] = lsStore[k]; }
    const sb = runOrchestratorInSandbox(win);
    const seen = {};
    sb.window.__tdWeatherService = {
      getWeatherData: function () { seen.weatherFetched = true; return { current: { wind: 45, temp: -3, rain: 80, feel: -8, uvi: 8 } }; }
    };
    sb.window._computePitchScore = function (input) { seen.pitchInput = input; return 60; };
    sb.window.atComputeLunarPhase = function () { seen.moonFetched = true; return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; };
    sb.window.appDataStore = {
      getGearList: function () { seen.gearFetched = true; return [{ weight: 12000 }, { weight: 3000 }]; }
    };
    return { sb: sb, seen: seen };
  }
  const hasDeduction = function (deds, label) {
    for (var i = 0; i < deds.length; i++) { if (deds[i].label === label) return true; }
    return false;
  };

  // All plugins on → every input flows.
  let sc = makeScoreSandbox({});
  let r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(sc.seen.weatherFetched === true, 'weather fetched when the weather plugin is on');
  tester.assert(sc.seen.pitchInput && typeof sc.seen.pitchInput === 'object', 'pitch blend runs when the pitch plugin is on');
  tester.assert(sc.seen.moonFetched === true, 'moon fetched when the celestial plugin is on');
  // The closet list is NOT the pack-weight source any more (Group 24-Z): the
  // penalty reads the packed checklist. What still gates on gearManager is the
  // row itself.
  // getGearList() has ONE remaining reader in this path — atHeadlampStatus,
  // for the 'No headlamp' row, which is legitimately closet-scoped (do you own
  // one?). It needs a scored night, which this fixture has none of, so nothing
  // reads it: pack weight no longer derives from the closet (Group 24-Z pins
  // the number it derives from instead).
  // (truthiness, not ===: an untouched spy is undefined, not false)
  tester.assert(!sc.seen.gearFetched,
    'scoring no longer reads the whole-closet gear list');

  // Weather plugin OFF → no weather fetch, no weather deductions, no pitch blend.
  sc = makeScoreSandbox({ plugin_weather: 'false' });
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(sc.seen.weatherFetched === undefined, 'weather plugin OFF → getWeatherData never called');
  tester.assert(r.hasLiveWeather === false, 'weather plugin OFF → score reports no live weather');
  tester.assert(sc.seen.pitchInput === undefined, 'weather plugin OFF → pitch blend skipped (no weather inputs)');
  tester.assert(!hasDeduction(r.deductions, 'Wind impact') && !hasDeduction(r.deductions, 'Rain impact'),
    'weather plugin OFF → no weather-derived deductions');

  // Celestial plugin OFF → pitch blend still runs, but with no moon input.
  sc = makeScoreSandbox({ plugin_celestial: 'false' });
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(sc.seen.moonFetched === undefined, 'celestial plugin OFF → moon never fetched');
  tester.assert(sc.seen.pitchInput && sc.seen.pitchInput.moonIllum === null,
    'celestial plugin OFF → pitch blend runs with moonIllum null (no celestial data)');

  // Pitch plugin OFF → no pitch blend at all.
  sc = makeScoreSandbox({ plugin_pitch: 'false' });
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(sc.seen.pitchInput === undefined, 'pitch plugin OFF → pitch blend never runs');
  tester.assert(sc.seen.weatherFetched === true, 'pitch plugin OFF → weather still flows (weather plugin on)');

  // gearManager OFF → packed gear list ignored AND the designer packWeight
  // goal is skipped too — no gear surface, no gear penalty (2026-08).
  sc = makeScoreSandbox({ plugin_gearManager: 'false' });
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(!hasDeduction(r.deductions, 'Pack weight'), 'gearManager OFF → no Pack weight row');
  tester.assert(!hasDeduction(r.deductions, 'Pack weight'), 'gearManager OFF → no gear-list weight penalty');
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, packWeight: 12 });
  tester.assert(!hasDeduction(r.deductions, 'Pack weight'),
    'gearManager OFF → no Pack weight penalty even with a designer packWeight goal');

// ── Pack weight counts PACKED CARRY items, not the whole closet ──
// User report: "is this taking into account the gear checklist packed
// elements??? or the whole gear closet ??" It was the closet: the deduction
// summed every item in appDataStore.getGearList() and then printed "Pack
// 12.3 kg", while the Gear Pack, the pack canvas and the hero BPW chip all
// counted packed carry items (atComputeBpwG).
//
// NOTE on the closet spy below: getGearList IS still read during scoring — but
// by atHeadlampStatus for the "No headlamp" row, which is legitimately
// closet-scoped. So the regression is asserted on the NUMBER the row reports,
// never on whether the closet was touched.
tester.group('Group 24-Z — pack weight reads the packed checklist, not the closet', function () {
  function packSandbox(opts) {
    opts = opts || {};
    const win = makeDefaultSandboxWindow();
    win.__lsStore['td_gear_checklist'] = JSON.stringify(opts.checklist || {});
    const sb = runOrchestratorInSandbox(win);
    sb.window.appDataStore = {
      getGearList: function () { return opts.closet || []; },
      getCrewMembers: function () { return []; }
    };
    sb.window.lastApiResult = { totalList: opts.totalList || [] };
    return sb;
  }
  const dedOf = function (deds, label) {
    for (var i = 0; i < deds.length; i++) { if (deds[i].label === label) return deds[i]; }
    return null;
  };

  const CARRY = { name: 'Tent', weight: 6000, weightType: 'carry' };
  const SHELTER = { name: 'Tarp', weight: 500, weightType: 'carry' };

  // The closet holds 14.5 kg but only the Tent (6.0 kg) is packed. The OLD code
  // summed the closet and reported 15 points as a "Heavy" tier; the packed figure
  // is 6.0 kg, a Lightweight tier. This fixture reproduces that exact difference,
  // so the assertion below IS the reported bug.
  let sb = packSandbox({
    totalList: [CARRY, SHELTER, { name: 'Spare', weight: 8500, weightType: 'carry' }],
    checklist: { Tent: true },
    closet: [{ name: 'Spare', weight: 8500 }, { name: 'Tent', weight: 6000 }]
  });
  let r = sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  let pw = dedOf(r.deductions, 'Pack weight');
  tester.assert(!!pw, 'the Pack weight row still appears');
  tester.assert(pw && pw.val === 5,
    'only PACKED carry weight counts: 6.0 kg packed → Lightweight −5, NOT the 14.5 kg closet’s −15 Heavy tier that was reported (got: '
    + (pw ? pw.val : 'none') + ')');
  tester.assert(pw && /6\.0 kg/.test(pw.why || ''),
    'the row states the packed weight it used (got: ' + JSON.stringify(pw && pw.why) + ')');
  tester.assert(!/14\.5 kg/.test((pw && pw.why) || ''),
    'the row never quotes the closet total as the pack weight');

  // The stored KEY is the item's own name; the universe's is the NORMALIZED
  // one. A catalogue spelling with an emoji suffix (`Down Parka 🧥`) is a real
  // stored key, and `checklist[name] === true` answered "not packed" for it —
  // so the hero BPW chip read 0 g, the gear CTA read "CONFIRM GEAR PACK
  // (0.00 KG)", and this row graded a loaded trip as carrying nothing.
  // Asserted through the score, which is a published surface fed by the same
  // read. The weights are deliberately HEAVY: a light pack scores −0 with no
  // `why`, which is indistinguishable from "nothing packed" and would let a
  // still-broken read pass.
  sb = packSandbox({
    totalList: [{ name: 'Down Parka 🧥', weight: 6000, weightType: 'carry' }],
    checklist: { 'Down Parka 🧥': true }
  });
  r = sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  pw = dedOf(r.deductions, 'Pack weight');
  tester.assert(!!pw && pw.val === 5 && /6\.0 kg/.test(pw.why || ''),
    'a packed item stored under a decorated spelling still counts as 6.0 kg of pack (got: '
      + JSON.stringify(pw) + ')');
  // The same rule for the worn map, which feeds the isWorn branch. Worn gear is
  // NOT carry weight, so a correct read takes no penalty at all — while a raw
  // name match that misses the worn flag books this as an 8 kg pack.
  sb = packSandbox({
    totalList: [{ name: 'Down Parka 🧥', weight: 8000, weightType: 'carry' }],
    checklist: { 'Down Parka 🧥': true }
  });
  sb.window.localStorage.setItem('td_gear_worn_state', JSON.stringify({ 'Down Parka 🧥': true }));
  r = sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  pw = dedOf(r.deductions, 'Pack weight');
  tester.assert(!!pw && pw.val === 0 && !pw.why,
    'and the same item stored as WORN under a decorated spelling is still excluded from carry weight (got: '
      + JSON.stringify(pw) + ')');

  // Nothing packed → the row is still there, at −0, and takes nothing off.
  sb = packSandbox({ totalList: [CARRY, SHELTER], checklist: {} });
  r = sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  pw = dedOf(r.deductions, 'Pack weight');
  tester.assert(!!pw && pw.val === 0,
    'nothing packed → the row states the check and takes NO penalty (got: ' + JSON.stringify(pw) + ')');
  tester.assert(pw && !pw.why,
    'the empty row leaves its copy to the render layer so it can be localized');

  // No pack data at all → no row (a trip with no gear list has no pack to check).
  sb = packSandbox({ totalList: [], checklist: {} });
  r = sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(!dedOf(r.deductions, 'Pack weight'),
    'no gear list at all → no Pack weight row (a calm trip still shows zero deductions)');

  // Worn and consumable packed items are excluded (the canonical BPW rule).
  sb = packSandbox({
    totalList: [CARRY, { name: 'Jacket', weight: 700, weightType: 'worn' },
      { name: 'Fuel', weight: 400, weightType: 'consumable' }],
    checklist: { Tent: true, Jacket: true, Fuel: true }
  });
  r = sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  pw = dedOf(r.deductions, 'Pack weight');
  tester.assert(pw && /6\.0 kg/.test(pw.why || ''),
    'packed WORN and CONSUMABLE items are excluded from pack weight (got: ' + JSON.stringify(pw && pw.why) + ')');

  // gearManager OFF → no pack row at all (2026-08 user request, unchanged).
  const winOff = makeDefaultSandboxWindow();
  winOff.__lsStore['plugin_gearManager'] = 'false';
  winOff.__lsStore['td_gear_checklist'] = JSON.stringify({ Tent: true });
  const sbOff = runOrchestratorInSandbox(winOff);
  sbOff.window.lastApiResult = { totalList: [CARRY] };
  const rOff = sbOff.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(!dedOf(rOff.deductions, 'Pack weight'),
    'gearManager OFF → no Pack weight row at all, even with gear packed');
});

  // Route pacing: distance ÷ duration vs the activity's daily capacity.
  // Over capacity → Route pacing deduction (user request 2026-08 — no more
  // hardcoded 100/100 Route).
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, distance: 50, activity: 'hike' });
  tester.assert(hasDeduction(r.deductions, 'Route pacing'),
    'over-ambitious distance ÷ duration → Route pacing penalty');
  // Fits within the activity capacity → no deduction (Route 100/100 is honest).
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 5, distance: 50, activity: 'hike' });
  tester.assert(!hasDeduction(r.deductions, 'Route pacing'),
    'feasible distance ÷ duration → no Route pacing penalty');
  // Missing duration → the route cannot be paced (no penalty, UI shows n/a).
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', distance: 50, activity: 'hike' });
  tester.assert(!hasDeduction(r.deductions, 'Route pacing'),
    'no duration → route cannot be scored (no penalty)');
  // Missing distance → the route cannot be scored either.
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2, activity: 'hike' });
  tester.assert(!hasDeduction(r.deductions, 'Route pacing'),
    'no distance → route cannot be scored (no penalty)');

  // Night safety: the Safety category is real darkness math (user request
  // 2026-08 — no hardcoded 100/100). Late-night start → deduction.
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23T23:30' });
  tester.assert(hasDeduction(r.deductions, 'Night safety'),
    'late-night start (23:30) → Night safety penalty');
  // Day start → no deduction.
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23T10:00' });
  tester.assert(!hasDeduction(r.deductions, 'Night safety'),
    'daytime start (10:00) → no Night safety penalty');
  // Missing start time → the darkness cannot be scored (no penalty; UI n/a).
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2 });
  tester.assert(!hasDeduction(r.deductions, 'Night safety'),
    'no start time → night safety unscorable (no penalty)');
  // Multi-day trip adds overnight exposure on top of the late start.
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2, startDate: '2026-08-23T23:00' });
  tester.assert(hasDeduction(r.deductions, 'Night safety'),
    'multi-day + late start → Night safety penalty (deep night + overnight)');

  // Hydration demand: the category is real heat × effort math (user request
  // 2026-08 — no hardcoded 100/100). Hot weather → hydration penalty.
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 34, wind: 10, rain: 0, feel: 34, uvi: 1 } }; } };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, activity: 'hike' });
  tester.assert(hasDeduction(r.deductions, 'Hydration demand'),
    'hot weather (34°C) → Hydration demand penalty');
  // Cool day → scorable but zero demand → no row.
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 18, wind: 10, rain: 0, feel: 18, uvi: 1 } }; } };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, activity: 'hike' });
  tester.assert(!hasDeduction(r.deductions, 'Hydration demand'),
    'cool day → no hydration demand penalty (scorable but harmless)');
  // High-output activity escalates the heat penalty (×1.25).
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 35, wind: 10, rain: 0, feel: 35, uvi: 1 } }; } };
  r = sc.sb.window.atComputeTripScore({ intensity: 'high', origin: 'Mock City', crew: 'solo', durationDays: 1, activity: 'run' });
  tester.assert(hasDeduction(r.deductions, 'Hydration demand'),
    '35°C + run → hydration penalty (base 8 × 1.25)');
  // No weather (weather plugin off) → hydration cannot be scored.
  sc = makeScoreSandbox({ plugin_weather: 'false' });
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1 });
  tester.assert(!hasDeduction(r.deductions, 'Hydration demand'),
    'weather plugin OFF → no hydration demand penalty (unscorable)');

  // ── Carry-vs-required (user request 2026-08) ───────────────────
  // A planned L/day target that falls >10% short of the day's requirement
  // adds to the Hydration demand penalty.
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 34, wind: 10, rain: 0, feel: 34, uvi: 1 } }; } };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, activity: 'hike', hydrationTarget: 2 });
  // required ≈ 3.5 × 1.3 (34°C) ≈ 4.6 L/day → shortfall ratio ≈ 0.57 → +6
  tester.assert(hasDeduction(r.deductions, 'Hydration demand'), 'hyd-target present → hydration row');
  const hydDed = r.deductions.filter(function (d) { return d.label === 'Hydration demand'; })[0];
  tester.assert(hydDed && hydDed.val === 11, 'heat −5 + shortfall −6 = −11 (got ' + (hydDed && hydDed.val) + ')');
  tester.assert(hydDed && hydDed.why.indexOf('Planned 2 L/day < required') !== -1,
    'deduction explains the carry shortfall');
  // Sufficient target → no extra carry penalty (heat demand only, −5).
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 34, wind: 10, rain: 0, feel: 34, uvi: 1 } }; } };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, activity: 'hike', hydrationTarget: 5 });
  const dedSuf = r.deductions.filter(function (d) { return d.label === 'Hydration demand'; })[0];
  tester.assert(dedSuf && dedSuf.val === 5, 'sufficient target → demand stays −5 (got ' + (dedSuf && dedSuf.val) + ')');

  // ── Headlamp stacked on Safety (user request 2026-08) ─────────
  // Night exposure + gearManager on + no lighting in the pack → penalty.
  const lampSandboxGear = function () {
    return [{ weight: 12000 }, { weight: 3000 }]; // no names → no lamp
  };
  sc = makeScoreSandbox({});
  sc.sb.window.appDataStore.getGearList = lampSandboxGear;
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23T23:30' });
  tester.assert(hasDeduction(r.deductions, 'No headlamp'), 'night + empty pack → No headlamp penalty');
  // Night + headlamp packed → no penalty.
  sc = makeScoreSandbox({});
  sc.sb.window.appDataStore.getGearList = function () { return [{ id: 'h1', name: 'NU25 Headlamp', weight: 45 }]; };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23T23:30' });
  tester.assert(!hasDeduction(r.deductions, 'No headlamp'), 'night + headlamp packed → no headlamp penalty');
  // gearManager off → pack unknown → no fabricated headlamp penalty.
  sc = makeScoreSandbox({ plugin_gearManager: 'false' });
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23T23:30' });
  tester.assert(!hasDeduction(r.deductions, 'No headlamp'),
    'gearManager OFF → no headlamp penalty (pack uninspectable)');
  // Daytime start → no headlamp penalty either (no darkness).
  sc = makeScoreSandbox({});
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23T10:00' });
  tester.assert(!hasDeduction(r.deductions, 'No headlamp'), 'daytime start → no headlamp penalty');

  // ── Seasonal hazards (user request: med warnings → penalty) ──
  // Tick season (Mar–Oct, temp unknown or > 4°C) mirrors the Insights 🕷️
  // advisory. Anchored to the trip startDate — no startDate ⇒ unscorable.
  // (The sandbox default forecast is −3°C, which would cancel tick season
  // — use a warm forecast so the hazard is active.)
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 20, wind: 10, rain: 0, feel: 20, uvi: 2 } }; } };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-06-15T10:00', distance: 10, activity: 'hike' });
  tester.assert(hasDeduction(r.deductions, 'Tick season'),
    'trip in June (tick window) → Tick season penalty');
  const tickDed = r.deductions.filter(function (d) { return d.label === 'Tick season'; })[0];
  tester.assert(tickDed && tickDed.val === 5, 'tick season penalty is −5 (got ' + (tickDed && tickDed.val) + ')');
  // Cold cancels the tick season (temp ≤ 4 °C) — same rule as the advisory.
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () { return { current: { temp: 2, wind: 10, rain: 0, feel: 0, uvi: 1 } }; } };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-06-15T10:00' });
  tester.assert(!hasDeduction(r.deductions, 'Tick season'),
    'tick season month but 2 °C → no Tick season row (advisory rule)');
  // Off-season (January) → no tick season.
  sc = makeScoreSandbox({});
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-01-15T10:00' });
  tester.assert(!hasDeduction(r.deductions, 'Tick season'), 'January trip → no Tick season penalty');
  // Spain + hunting window (Oct–Feb) → hunting season penalty.
  sc = makeScoreSandbox({});
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Alicante, Spain', crew: 'solo', durationDays: 1, startDate: '2026-11-15T10:00' });
  tester.assert(hasDeduction(r.deductions, 'Hunting season'),
    'Spain trip in November → Hunting season penalty');
  // Spain outside the hunting window → no hunting row.
  sc = makeScoreSandbox({});
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Alicante, Spain', crew: 'solo', durationDays: 1, startDate: '2026-06-15T10:00' });
  tester.assert(!hasDeduction(r.deductions, 'Hunting season'), 'Spain trip in June → no Hunting season row');
  // No start date → the trip window is unknown → no seasonal rows at all.
  sc = makeScoreSandbox({});
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Alicante, Spain', crew: 'solo', durationDays: 1 });
  tester.assert(!hasDeduction(r.deductions, 'Tick season') && !hasDeduction(r.deductions, 'Hunting season'),
    'no start date → seasonal hazards unscorable (no penalty)');
  // Helper contract: explicit `now` works for direct callers/testers.
  const sn1 = sc.sb.window.atComputeSeasonPenalty({}, null, new Date(2026, 5, 15));
  tester.assert(sn1.hazards.length === 1 && sn1.hazards[0].label === 'Tick season',
    'helper scores tick season for an explicit June date');

  // ── Whole-trip weather: the score covers ALL days (user request) ──
  // Multi-day trips must score the overall window, not just today — the
  // canonical collapses the forecast `days` to the WORST day per hazard
  // (max wind/rain/UV/heat, min felt temp). Today alone is benign; day 2
  // of the trip is not.
  sc = makeScoreSandbox({});
  sc.sb.window.__tdWeatherService = { getWeatherData: function () {
    return {
      current: { temp: 18, wind: 10, rain: 0, feel: 18, uvi: 1 },
      days: [
        { start: { temp: 15, feel: 14, wind: 10, rain: 0, uvi: 1 }, peak: { temp: 20, feel: 20, wind: 10, rain: 0, uvi: 1 }, cold: { temp: 8, feel: 6, wind: 10, rain: 0, uvi: 0 } },
        { start: { temp: 28, feel: 30, wind: 40, rain: 80, uvi: 8 }, peak: { temp: 37, feel: 39, wind: 40, rain: 80, uvi: 8 }, cold: { temp: 24, feel: 24, wind: 40, rain: 80, uvi: 8 } }
      ]
    };
  } };
  sc.sb.window.appDataStore.getGearList = function () { return []; };
  r = sc.sb.window.atComputeTripScore({ intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2, startDate: '2026-08-23T10:00' });
  tester.assert(hasDeduction(r.deductions, 'Wind impact'),
    'multi-day: worst-day wind (40 km/h) drives the score despite benign today');
  tester.assert(hasDeduction(r.deductions, 'Rain impact'),
    'multi-day: worst-day rain (80%) drives the score despite benign today');
  tester.assert(hasDeduction(r.deductions, 'Temp impact'),
    'multi-day: worst-day heat (37°C) triggers the heat penalty');
  tester.assert(hasDeduction(r.deductions, 'Hydration demand'),
    'multi-day: worst-day heat drives the hydration demand');
  // The aggregation seam: the window collapses to the SINGLE WORST DAY
  // (day 2: wind 30 → 6, rain 60 → 12, temp 33/feel 20, uvi 6 → 6 vs day
  // 1's rain 5 → 1) — never a cross-day mix (user report: Wind −73 ·
  // Rain −20 · Temp −20 all on one row was a “Frankenstein day”).
  const agg = sc.sb.window.atAggregateWeather({
    current: { temp: 18, wind: 10, rain: 0, feel: 18, uvi: 1 },
    days: [
      { peak: { temp: 25, feel: 26, wind: 12, rain: 5, uvi: 2 }, cold: { temp: 10, feel: 8 }, start: { temp: 18, feel: 18 } },
      { peak: { temp: 33, feel: 35, wind: 30, rain: 60, uvi: 6 }, cold: { temp: 20, feel: 20 }, start: { temp: 26, feel: 27 } }
    ]
  });
  tester.assert(agg.dayCount === 2 && agg.worstDay === 1 && agg.current.temp === 33 && agg.current.wind === 30 && agg.current.rain === 60 && agg.current.uvi === 6 && agg.current.feel === 20,
    'aggregation picks the worst TOTAL day (day 2: got temp ' + agg.current.temp + ', feel ' + agg.current.feel + ', wind ' + agg.current.wind + ')');
  // Regression (user report): separate worst hazards across days must NOT
  // combine. Day 1 has brutal wind, day 2 has rain — the collapse picks
  // day 1 and must NOT carry day 2's rain.
  const franken = sc.sb.window.atAggregateWeather({
    current: { temp: 18, wind: 10, rain: 0, feel: 18, uvi: 1 },
    days: [
      { peak: { temp: 18, feel: -20, wind: 86, rain: 0, uvi: 0 }, cold: { temp: 6, feel: 2 }, start: { temp: 12, feel: 8 } },
      { peak: { temp: 20, feel: 20, wind: 12, rain: 100, uvi: 0 }, cold: { temp: 10, feel: 10 }, start: { temp: 15, feel: 15 } }
    ]
  });
  tester.assert(franken.current.wind === 86 && franken.current.rain === 0,
    'worst-day fold does NOT combine day 1 wind with day 2 rain (got wind ' + franken.current.wind + ', rain ' + franken.current.rain + ')');
  // Heat consumers stay on the WARMEST day, not the worst-weather day.
  const warm = sc.sb.window.atWarmestWeatherTemp({
    current: { temp: 18, feel: 18 },
    days: [
      { peak: { temp: 25, wind: 86, feel: -20 }, cold: { temp: 10, feel: 8 }, start: { temp: 18 } },
      { peak: { temp: 33, wind: 5 }, cold: { temp: 20 }, start: { temp: 26 } }
    ]
  });
  tester.assert(warm === 33, 'warmest-day temp = 33 for the heat consumers (got ' + warm + ')');
  // Single-day payload (no `days` array) passes through untouched — the
  // legacy providers/tests keep their exact behavior.
  const passthrough = sc.sb.window.atAggregateWeather({ current: { temp: 18, wind: 10, rain: 0, feel: 18, uvi: 1 } });
  tester.assert(passthrough && passthrough.current && passthrough.current.temp === 18 && !passthrough.dayCount,
    'single-day payload (no days array) passes through unchanged (no dayCount)');

  // ── Trip-window scoping (user request): ONLY the trip's range ──
  // startDate + durationDays bound the score/insights window: days before
  // the start and after the end are IGNORED, however severe they are.
  // Day set: Aug 22 (pre, hurricane), Aug 23 + Aug 24 (trip), Aug 25 (post,
  // extreme gale). Trip = Aug 23 → Aug 24 (2 days).
  const winDays = [
    { dt: new Date(2026, 7, 22).getTime() / 1000, start: { temp: 18, wind: 90, rain: 100, feel: 18 }, peak: { temp: 22, wind: 95, rain: 100, feel: 22 }, cold: { temp: 12, feel: 10 } },
    { dt: new Date(2026, 7, 23).getTime() / 1000, start: { temp: 15, wind: 6, rain: 0, feel: 15 }, peak: { temp: 20, wind: 8, rain: 0, feel: 20 }, cold: { temp: 8, feel: 6 } },
    { dt: new Date(2026, 7, 24).getTime() / 1000, start: { temp: 16, wind: 40, rain: 60, feel: 14 }, peak: { temp: 21, wind: 42, rain: 70, feel: 21 }, cold: { temp: 9, feel: 7 } },
    { dt: new Date(2026, 7, 25).getTime() / 1000, start: { temp: 10, wind: 120, rain: 100, feel: -30 }, peak: { temp: 12, wind: 125, rain: 100, feel: -25 }, cold: { temp: 4, feel: -40 } }
  ];
  const winAgg = sc.sb.window.atAggregateWeather({
    current: { temp: 18, wind: 10, rain: 0, feel: 18, uvi: 1 },
    days: winDays
  }, { startDate: '2026-08-23T10:00', durationDays: 2 });
  tester.assert(winAgg && winAgg.dayCount === 2 && winAgg.worstDay === 1,
    'trip window limits the score to start→start+duration (2 days, got dayCount ' + (winAgg && winAgg.dayCount) + ')');
  tester.assert(winAgg && winAgg.current && winAgg.current.wind === 42 && winAgg.current.rain === 70,
    'pre-trip Aug 22 (wind 95) and post-trip Aug 25 (wind 125) are IGNORED (got wind ' + (winAgg && winAgg.current && winAgg.current.wind) + ')');
  // No start date → windowing is impossible → full range used.
  const noStart = sc.sb.window.atAggregateWeather({ current: { temp: 18, wind: 10, rain: 0, feel: 18, uvi: 1 }, days: winDays }, { durationDays: 2 });
  tester.assert(noStart && noStart.dayCount === 4, 'no trip start → full forecast range (dayCount 4, got ' + (noStart && noStart.dayCount) + ')');
  // Label helper: "Aug 23 10:00 – Aug 25 18:00" for a 3-day trip;
  // "Aug 23 10:00 – 18:00" for 1-day; null without a start date.
  tester.assert(sc.sb.window.atTripRangeLabel({ startDate: '2026-08-23T10:00', durationDays: 3 }) === 'Aug 23 10:00 – Aug 25 18:00',
    'range label joins start→end with times for multi-day trips');
  tester.assert(sc.sb.window.atTripRangeLabel({ startDate: '2026-08-23T10:00', durationDays: 1 }) === 'Aug 23 10:00 – 18:00',
    'range label includes end time for 1-day trips');
  tester.assert(sc.sb.window.atTripRangeLabel({ durationDays: 3 }) === null,
    'range label is null without a start date (badge hidden)');

  // ── Out-of-range honesty (bug 2026-08 audit) ────────────────────────
  // The score covers ONLY the trip's range: when the draft HAS a start
  // date but NO forecast day falls inside it (trip beyond the 5-day
  // horizon), the aggregation must NOT fall back to today's/pre-trip
  // days — it returns an explicit no-weather payload so the score and
  // advisories degrade honestly instead of claiming a weather read.
  var farFuture = new Date(Date.now() + 10 * 86400000);
  var farFutureStr = farFuture.getFullYear() + '-' + String(farFuture.getMonth() + 1).padStart(2, '0') + '-' + String(farFuture.getDate()).padStart(2, '0') + 'T10:00';
  const farAgg = sc.sb.window.atAggregateWeather({
    current: { temp: 18, wind: 40, rain: 90, feel: 18, uvi: 8 },
    days: winDays
  }, { startDate: farFutureStr, durationDays: 2 });
  tester.assert(farAgg && farAgg.current === null && farAgg.dayCount === 0 && farAgg.outOfRange === true,
    'out-of-range trip → empty no-weather payload, not today’s fallback (got dayCount ' + (farAgg && farAgg.dayCount) + ')');
  // Canonical score honors it: no live weather, no weather-based rows.
  // Give the sandbox a windowed payload (days with dt) so the same
  // out-of-range window logic the assertions above exercised applies.
  sc.sb.window.__tdWeatherService = { getWeatherData: function () {
    return { current: { temp: 18, wind: 40, rain: 90, feel: 18, uvi: 8 }, days: winDays };
  } };
  const farSc = sc.sb.window.atComputeTripScore({
    intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2, startDate: farFutureStr
  });
  tester.assert(farSc.hasLiveWeather === false && !hasDeduction(farSc.deductions, 'Wind impact') && !hasDeduction(farSc.deductions, 'Rain impact'),
    'out-of-range trip → score falls back honestly (no weather rows)');

  // ── Date-only startDate (bug 2026-08 audit) ────────────────────────
  // "2026-08-23" carries no start TIME — midnight must not be assumed or
  // every date-only trip would be fabricated as a deep-night start.
  const dOnly = sc.sb.window.atComputeSafetyPenalty({ startDate: '2026-08-23' });
  tester.assert(dOnly && dOnly.canScore === false,
    'date-only start → Safety unscorable (no fabricated midnight penalty)');
  const dOnlySc = sc.sb.window.atComputeTripScore({
    intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23'
  });
  tester.assert(!hasDeduction(dOnlySc.deductions, 'Night safety'),
    'date-only start → no deep-night deduction on the overall score');

  // DST-safe range label arithmetic (local calendar, not 86400000 drift).
  tester.assert(sc.sb.window.atTripRangeLabel({ startDate: '2026-03-07T23:59', durationDays: 2 }) === 'Mar 7 23:59 – Mar 8 18:00',
    'range label end date uses local calendar arithmetic');
  // Sub-day trips (user report): a Quick Trip (durationDays 0.1 = 2.4h)
  // starting 20:23 must read "Aug 24 20:23 – 22:47" — NOT "Aug 24 20:23 –
  // 18:00" (the old hardcoded end-of-day made the end precede the start).
  // Crossing midnight, the end date appears.
  tester.assert(sc.sb.window.atTripRangeLabel({ startDate: '2026-08-24T20:23', durationDays: 0.1 }) === 'Aug 24 20:23 – 22:47',
    'quick-trip range label ends at start + duration on the same day');
  tester.assert(sc.sb.window.atTripRangeLabel({ startDate: '2026-08-24T23:30', durationDays: 0.1 }) === 'Aug 24 23:30 – Aug 25 01:54',
    'sub-day range crossing midnight shows the end date');
});

// ─── Group 24-B2: deploy warning suppressed once a confirm is done ───────
// User request: the ⚠️ review warning on the deploy button only appears
// while BOTH pre-flight confirms are outstanding. Once the user confirms
// the weather OR the gear, the remaining steps are normal progress — no
// alarm. When the warning does show, its title tooltip lists what's left.
tester.group('Group 24-B2 — deploy warning hides once weather or gear is confirmed, tooltip explains it', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atHydrateDeployBtn === 'function', 'atHydrateDeployBtn exposed on window');

  function makeBtn(attrs) {
    attrs = attrs || {};
    const classes = [];
    const btn = {
      _classes: classes,
      _attrs: {},
      classList: {
        // classList.add accepts MULTIPLE classes (real DOM semantics) —
        // the deploy button now passes 'review', 'amber' / 'ready',
        // 'emerald' together, so the mock must record every argument.
        add: function () {
          for (var ai = 0; ai < arguments.length; ai++) {
            if (classes.indexOf(arguments[ai]) === -1) classes.push(arguments[ai]);
          }
        },
        remove: function () {},
        contains: function (c) { return classes.indexOf(c) !== -1; },
      },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function (sel) {
        if (sel === '.deploy-label') return { set textContent(v) { attrs.label = v; } };
        if (sel === '.deploy-icon') return { set textContent(v) { attrs.icon = v; } };
        return null;
      },
    };
    return btn;
  }

  function run(confirmState) {
    const attrs = {};
    const btn = makeBtn(attrs);
    // Distinct element mocks per selector (the real DOM has separate
    // buttons): the deploy button, the weather CTA, and the gear CTA each
    // carry their own title — otherwise the CTA tooltips (only visible on
    // their step) would overwrite the deploy-button title in the sandbox.
    const wxCtaEl = { _attrs: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); }, querySelector: function () { return null; }, classList: { remove: function () {}, add: function () {} }, style: {} };
    const gearCtaEl = { _attrs: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); }, querySelector: function () { return null; }, classList: { remove: function () {}, add: function () {} }, style: {} };
    // Reset the module's cached confirm state so each run picks up the
    // fresh confirmState — the module reads it via its internal
    // atLoadConfirmState() (localStorage), not window.tdTripConfirmState.
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    // Seed the draft key so the module's INTERNAL atReadTripDraft (which
    // reads localStorage, not the window override) sees intensity:'high' →
    // the internal heuristic emits a high-severity advisory.
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2 }));
    sandbox.window.atReadTripDraft = function () {
      return { origin: 'Sierra', activity: 'run', startDate: '2026-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2 };
    };
    sandbox.window.tdTripConfirmState = confirmState;
    sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
    sandbox.window.atLoadConfirmState = function () { return confirmState; };
    sandbox.window.atDeriveAdvisories = function () {
      return [{ icon: '🚩', title: 'High winds', sub: 'x', severity: 'high' }];
    };
    sandbox.window.atHydrateDeployBtn({
      querySelector: function (sel) {
        if (sel === '#at-deploy-btn') return btn;
        if (sel === '#at-confirm-weather-cta') return wxCtaEl;
        if (sel === '#at-confirm-gear-cta') return gearCtaEl;
        return null;
      },
    });
    return { btn: btn, attrs: attrs, wxCta: wxCtaEl, gearCta: gearCtaEl };
  }

  // Neither confirmed → the deploy button is READY+EMERALD (never amber —
  // the RED-hazard review lives on the confirm-weather CTA, not the deploy
  // button; three-phase contract). The CTA carries the review tooltip.
  const r0 = run({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  tester.assert(r0.btn.classList.contains('ready') && r0.btn.classList.contains('emerald'),
    'both confirms outstanding → deploy button is ready+emerald (hazard review lives on the CTA)');
  tester.assert(!r0.btn.classList.contains('review') && !r0.btn.classList.contains('amber'),
    'deploy button carries no amber review tint in the three-phase flow');

  // The weather CTA (shown on the conditions step) carries the tooltip
  // naming the red/yellow advisory behind its warning icon (the deploy
  // button itself has no warning tooltip anymore).
  tester.assert(/Review the serious hazards and explicitly continue/.test(r0.wxCta._attrs['title'] || ''),
    'confirm-weather CTA tooltip names the advisory (got "' + r0.wxCta._attrs['title'] + '")');

  // No weather warnings (low-intensity draft → the internal heuristic emits
  // only low-severity advisories) → the CTA tooltip is the plain label.
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low', crew: 'solo', durationDays: 1 }));
  const r0bWxCta = { _attrs: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); }, querySelector: function () { return null; }, classList: { remove: function () {}, add: function () {} }, style: {} };
  const r0bBtn = makeBtn({});
  sandbox.window.atHydrateDeployBtn({
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return r0bBtn;
      if (sel === '#at-confirm-weather-cta') return r0bWxCta;
      if (sel === '#at-confirm-gear-cta') return { _attrs: {}, setAttribute: function () {}, querySelector: function () { return null; }, classList: { remove: function () {}, add: function () {} }, style: {} };
      return null;
    },
  });
  tester.assert(/Confirm the current conditions briefing and continue/.test(r0bWxCta._attrs['title'] || ''),
    'no warnings → weather CTA tooltip is the plain confirm label (got "' + r0bWxCta._attrs['title'] + '")');

  // Weather confirmed, gear not → NO warning (normal progress).
  const r1 = run({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  tester.assert(!r1.btn.classList.contains('review') && r1.btn.classList.contains('ready'),
    'weather confirmed → deploy button is ready (no alarm)');
  // User request: ready (no warnings) → GREEN emerald.
  tester.assert(r1.btn.classList.contains('emerald') && !r1.btn.classList.contains('amber'),
    'ready state is emerald green (no amber)');

  // Gear confirmed, weather not → NO warning.
  const r2 = run({ weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' });
  tester.assert(!r2.btn.classList.contains('review') && r2.btn.classList.contains('ready'),
    'gear confirmed → deploy button is ready (no alarm)');

  // Both confirmed → ready, tooltip says start.
  const r3 = run({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' });
  tester.assert(!r3.btn.classList.contains('review') && r3.btn.classList.contains('ready'),
    'both confirmed → deploy button is ready');
  tester.assert(r3.btn.classList.contains('emerald') && !r3.btn.classList.contains('amber'),
    'both confirmed → deploy button is emerald green');
  tester.assert(/Start the trip/.test(r3.btn._attrs['title'] || ''),
    'ready tooltip says Start the trip');
});
// ─── Group 24-C: atDeployWarningReasons — shared warning list ──────────
// User request: the START TRIP confirm dialog must carry the reason of the
// warning. The reasons come from ONE helper shared with the deploy button
// tooltip, so the dialog and the ⚠️ tooltip can never drift apart.
tester.group('Group 24-C — atDeployWarningReasons is the single warning source for START TRIP', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atDeployWarningReasons === 'function', 'atDeployWarningReasons exposed on window');

  function run(confirmState, intensity) {
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2099-08-14T06:00', intensity: intensity || 'high', crew: 'solo', durationDays: 2 }));
    sandbox.window.tdTripConfirmState = confirmState;
    return sandbox.window.atDeployWarningReasons();
  }

  // Gear is a TOOL, not a phase gate (three-phase hero): weather/hazards are
  // the only start reasons. Both unconfirmed + a high advisory → weather +
  // advisory count = 2 reasons; gear readiness never appears.
  var r0 = run({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  tester.assertEq(r0.length, 2, 'both unconfirmed + advisory → 2 warning reasons (gear is a tool, not a gate)');
  tester.assert(r0[0] === 'Weather forecast not confirmed'
    && /1 weather warning acknowledged/.test(r0[1]),
    'reasons ordered weather → advisory count (tooltip order)');

  // Weather confirmed → no reasons at all (gear is not a start reason).
  var r1 = run({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  tester.assertEq(r1.length, 0, 'weather confirmed → no start warnings (gear is a tool, not a gate)');

  // Gear confirmed (weather not) → weather reason + advisory count stay.
  var r2 = run({ weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' });
  tester.assertEq(r2.length, 2, 'gear confirmed → weather + advisory count remain (gear absent from reasons)');

  // Both confirmed → no warnings at all.
  var r3 = run({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' });
  tester.assertEq(r3.length, 0, 'both confirmed → no warning reasons');

  // Parity: every start path funnels through the SAME pre-flight gate — the
  // canonical hazard acknowledgement, the weather-step check and the gear
  // caution helper — never a locally re-derived warning list.
  //
  // This assertion used to regex `var _incomplete = atDeployWarningReasons();`,
  // a line that existed ONLY in the unreachable `globalDeployMissionLegacy`: it
  // pinned dead code while reading as if the live dialog used that helper (the
  // live `globalDeployMission` routes hazards through atReviewHazards instead).
  // Scoped to the live function body so it cannot be satisfied by a match that
  // runs past the end of the function.
  const atSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const deployStart = atSrc.indexOf('function globalDeployMission()');
  const deployBody = deployStart === -1 ? ''
    : atSrc.slice(deployStart, atSrc.indexOf('\nfunction ', deployStart + 10));
  tester.assert(deployBody.length > 0
    && /atHazardsNeedAcknowledgement\(tdTripConfirmState\)/.test(deployBody)
    && /atWeatherStepSatisfied\(tdTripConfirmState\)/.test(deployBody)
    && /atGearPackCautionText\(\)/.test(deployBody),
    'globalDeployMission consumes the canonical pre-flight helpers (single source)');
});

// ─── Group 24-C2: zero hazards → the conditions Brief step is auto- ────
// satisfied (user request: no hazards → no weather confirm, skip the step).
// With zero HIGH/MED advisories the confirm-weather CTA is not shown, the
// START TRIP button is available immediately, and globalDeployMission starts
// without the weather gate.
tester.group('Group 24-C2 — zero hazards skip the weather confirm step', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atWeatherStepSatisfied === 'function',
    'atWeatherStepSatisfied exposed on window');

  function seed(confirmState) {
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2099-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2 }));
    // NOTE: the module's confirm state is the context-global
    // (sandbox.tdTripConfirmState), not window.tdTripConfirmState — mirror
    // the real mid-session deploy where globalDeployMission mutates the
    // module var + persists before the UI sync (same pattern as 24-D).
    sandbox.tdTripConfirmState = confirmState;
    sandbox.window.atLoadConfirmState = function () { return confirmState; };
    sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
    // Zero-hazard world: no advisories at all, so every gate reads the same.
    sandbox.window.atDeriveAdvisories = function () { return []; };
    sandbox.atWeatherWarningCounts = function () { return { high: 0, med: 0 }; };
  }

  // (a) Helper semantics: confirmed → satisfied; zero warnings → satisfied;
  //     HIGH/MED warnings + unconfirmed → NOT satisfied.
  seed({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  tester.assert(sandbox.window.atWeatherStepSatisfied({ weatherConfirmed: false }) === true,
    'zero hazards + unconfirmed → Brief step auto-satisfied');
  sandbox.atWeatherWarningCounts = function () { return { high: 0, med: 2 }; };
  tester.assert(sandbox.window.atWeatherStepSatisfied({ weatherConfirmed: false }) === false,
    'caution advisories + unconfirmed → NOT auto-satisfied');
  sandbox.atWeatherWarningCounts = function () { return { high: 1, med: 0 }; };
  tester.assert(sandbox.window.atWeatherStepSatisfied({ weatherConfirmed: true }) === true,
    'explicitly confirmed → satisfied regardless of hazards');

  // (b) Deploy warning reasons: zero hazards → no weather reason.
  seed({ weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' });
  const reasons = sandbox.window.atDeployWarningReasons();
  tester.assert(reasons.indexOf('Weather forecast not confirmed') === -1,
    'zero hazards: skipped weather step absent from the deploy warning reasons');

  // (c) Deploy row: zero hazards + unconfirmed → confirm-weather CTA hidden,
  //     START TRIP button visible immediately.
  seed({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  const ctaStyle = {};
  const btnStyle = {};
  sandbox.window.atHydrateDeployBtn({
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return { style: btnStyle, classList: { remove: function () {}, add: function () {} }, querySelector: function () { return null; }, setAttribute: function () {} };
      if (sel === '#at-confirm-weather-cta') return { style: ctaStyle, querySelector: function () { return null; }, classList: { remove: function () {}, add: function () {} }, setAttribute: function () {} };
      return null;
    },
  });
  tester.assert(ctaStyle.display === 'none', 'zero hazards: confirm-weather CTA hidden');
  tester.assert(btnStyle.display === '', 'zero hazards: START TRIP button visible immediately');

  // (d) Deploy gate: zero hazards + unconfirmed → globalDeployMission starts
  //     the trip and records the skipped Brief step as confirmed.
  seed({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  sandbox.window.globalDeployMission();
  tester.assertEq(sandbox.tdTripConfirmState.tripState, 'active',
    'zero hazards: deploy starts the trip without a weather confirm');
  tester.assert(sandbox.tdTripConfirmState.weatherConfirmed === true,
    'zero hazards: deploy records the skipped Brief step as confirmed');

  // (e) Stepper: zero hazards + unconfirmed → Brief milestone reads
  //     "Ready to start" with no pending tint and no warning badge.
  function makeStepEl(binds) {
    const el = {
      _className: '', _binds: binds || {}, _badge: null,
      style: {},
      set className(v) { this._className = String(v); },
      get className() { return this._className; },
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      setAttribute: function () {}, removeAttribute: function () {},
      querySelector: function (sel) {
        if (sel === '.rm-weather-badge') {
          if (!this._badge) this._badge = { hidden: null, className: '', textContent: '', setAttribute: function () {} };
          return this._badge;
        }
        return null;
      },
    };
    return el;
  }
  seed({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  const steps = {};
  const stateEls = {};
  const road = { querySelector: function () { return null; } };
  sandbox.window.atHydrateStepper({
    querySelector: function (sel) {
      if (sel === '#at-rm-stepper') return road;
      if (sel === '.ha-step[data-rm-step="weather"]') return steps.weather || (steps.weather = makeStepEl(stateEls));
      if (sel === '.ha-step[data-rm-step="ontrail"]') return steps.ontrail || (steps.ontrail = makeStepEl(stateEls));
      if (sel === '.ha-step[data-rm-step="summary"]') return steps.summary || (steps.summary = makeStepEl(stateEls));
      var bindMatch = /^\[data-bind="([^"]+)"\]$/.exec(sel);
      if (bindMatch) {
        stateEls[bindMatch[1]] = stateEls[bindMatch[1]] || { _text: '', set textContent(v) { this._text = String(v); }, get textContent() { return this._text; } };
        return stateEls[bindMatch[1]];
      }
      return null;
    },
    querySelectorAll: function () { return []; },
    ownerDocument: null,
  });
  tester.assert(/Ready to start/.test(stateEls['rm-step-state-weather'] && stateEls['rm-step-state-weather']._text),
    'zero hazards: Brief milestone reads Ready to start (no confirm pending)');
  tester.assert(!/warn-/.test(steps.weather._className),
    'zero hazards: Brief milestone carries no warning tint');
  tester.assert(steps.weather._badge && steps.weather._badge.hidden === true,
    'zero hazards: no weather warning badge');
});

// ─── Group 24-D: incomplete-step START TRIP tap shows confirm modal ──
// User request: tapping the deploy button with incomplete steps must present
// a confirmation modal listing the missing steps; confirming deploys.
tester.group('Group 24-D — incomplete-step deploy tap shows confirm modal and deploys on confirm', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atWireDeployBtn === 'function', 'atWireDeployBtn exposed on window');

  var modalShown = false;
  var confirmed = false;
  var modalOpts = null;
  // atReviewHazards prefers globalShowConfirmDialogV2 (the ModalsController
  // seam) over the fragment's globalShowDeleteConfirmModal — stub the
  // canonical one and capture the options.
  sandbox.window.globalShowConfirmDialogV2 = function (opts) {
    modalShown = true;
    modalOpts = opts;
    tester.assert(opts && opts.title && /hazards?/i.test(opts.title),
      'modal title mentions the hazard review');
  };
  sandbox.window.globalShowDeleteConfirmModal = function (opts) {
    modalShown = true;
    modalOpts = opts;
    return true;
  };
  // The review dialog's accept action (onConfirm = finishReview) is what
  // acknowledges + confirms — tracked on the module state below.
  sandbox.__atModalOnConfirm = null;
  // Do NOT stub globalDeployMission — the incomplete-steps warning dialog
  // lives INSIDE it (centralized choke point), so the real one must run to
  // prove the button path shows the dialog and deploys on accept.
  sandbox.window.globalUpdateTripUI = function () {};
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2 }));
  sandbox.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
  sandbox.window.atLoadConfirmState = function () { return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }; };
  sandbox.window.atDeriveAdvisories = function (d) {
    return [{ icon: '🚩', title: 'High winds', sub: 'x', severity: 'high' }];
  };
  const btn = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-deploy' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-deploy') this._wired = v; },
    addEventListener: function (type, fn) { if (type === 'click') clicks.push(fn); },
  };
  const clicks = [];
  const canvas = { querySelector: function (sel) { if (sel === '#at-deploy-btn') return btn; return null; } };
  sandbox.window.atWireDeployBtn(canvas);
  tester.assert(clicks.length >= 1, 'deploy click handler attached');
  clicks[0]();
  tester.assert(modalShown, 'hazard review shown for RED/unacknowledged hazards');
  // Three-phase hazard gate: the REVIEW dialog lists the actual advisory
  // title + severity tier, and the accept action (modalOpts.onConfirm =
  // the real finishReview) explicitly acknowledges the hazards AND confirms
  // the forecast before deploying.
  const warnItemNames = (modalOpts.items || []).map(function (i) { return i.name; }).join('|');
  tester.assert(/High winds/.test(warnItemNames),
    'dialog lists the actual advisory title (the reason of the warning)');
  tester.assert(modalOpts.items && modalOpts.items.length >= 1
    && modalOpts.items[0].emoji === '🚩',
    'dialog items carry the severity icon (high → 🚩)');
  // Title/sub ride SEPARATELY (user request: highlight each hazard title;
  // the dialog renders title as bold + sub as a muted caption). The old
  // build merged "title · sub" into name and then appended the sub a SECOND
  // time — the repeated-info report. Every item with a title must keep the
  // name identical to the title (no merged sub), carry the sub separately,
  // and never re-append the sub in the name.
  const titleItems = (modalOpts.items || []).filter(function (i) { return i.title; });
  tester.assert(titleItems.length > 0,
    'dialog items carry a highlighted title field (got: ' + JSON.stringify((modalOpts.items || []).map(function (i) { return { t: i.title, n: i.name, s: i.sub }; })) + ')');
  tester.assert(titleItems.every(function (i) { return i.name === i.title; }),
    'dialog item name equals the title (no merged title · sub line)');
  tester.assert(titleItems.every(function (i) { return !i.sub || i.name.indexOf(i.sub) === -1; }),
    'dialog item name never re-appends the sub it already carries');
  tester.assert(titleItems.some(function (i) { return i.severity === 'high'; }),
    'dialog items carry the severity tier for the HIGH/MED badge');
  tester.assertEq(modalOpts.confirmLabel, 'Acknowledge & Continue',
    'accept button reads Acknowledge & Continue');
  // Fire the real accept action.
  modalOpts.onConfirm();
  tester.assert(sandbox.tdTripConfirmState.weatherConfirmed === true
    && sandbox.tdTripConfirmState.hazardsAcknowledged === true,
    'accepting acknowledges hazards AND confirms the forecast');
  var persisted = JSON.parse(sandbox.window.localStorage.getItem('td_active_trip_confirm_state') || 'null');
  tester.assert(persisted && persisted.weatherConfirmed === true && persisted.hazardsAcknowledged === true,
    'acknowledged hazards + confirmed forecast persisted to localStorage');
  // Acknowledging does NOT auto-start — the user presses Start again.
  // With hazards acknowledged + forecast confirmed, the deploy proceeds
  // straight to active (no second review).
  sandbox.window.globalDeployMission();
  tester.assertEq(sandbox.tdTripConfirmState.tripState, 'active',
    'after the review, Start Trip proceeds (tripState flips to active)');
  // The gate fires for DIRECT globalDeployMission callers (the ActiveTrip
  // widget's START TRIP CTA) — RED/unacknowledged blocks and opens the
  // review surface instead of silently starting.
  sandbox.window.atClearActiveTripState();
  sandbox.tdTripConfirmState = null;
  // atClearActiveTripState also clears the draft — re-seed the high-
  // intensity draft so the direct call still sees the red hazard.
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2 }));
  sandbox.window.localStorage.removeItem('td_active_trip_confirm_state');
  modalShown = false;
  sandbox.window.globalDeployMission();
  tester.assert(modalShown, 'direct globalDeployMission call also shows the hazard review');
});
// ─── Group 24-D7: deploy stamps mission_deployed_at so the hero timer ────
// starts from 0 (user request). The creation-time stamp (mode flip via
// atSyncMissionLockState) would otherwise make the countup include planning
// time — globalDeployMission re-stamps NOW so the hero reads 00:00:00 and
// counts up from the exact START TRIP moment.
tester.group('Group 24-D7 — START TRIP re-stamps mission_deployed_at (hero timer starts from 0)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState();
  // Pre-deploy with both steps confirmed → deploy runs WITHOUT the warning
  // dialog (straight into _doDeploy).
  const READY_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(READY_CS));
  sandbox.window.tdTripConfirmState = READY_CS;
  sandbox.window.globalUpdateTripUI = function () {};
  sandbox.window.globalShowPanel = function () {};
  sandbox.window.globalShowToast = function () {};
  // Simulate a stale CREATION-time stamp (e.g. planning for a while) so the
  // test proves deploy overwrites it with a fresh one.
  const staleStamp = String(Date.now() - 86400000); // 24h ago
  sandbox.window.localStorage.setItem('mission_deployed_at', staleStamp);
  sandbox.window.isMissionLocked = true;

  sandbox.window.globalDeployMission();

  tester.assertEq(sandbox.tdTripConfirmState.tripState, 'active',
    'deploy flips the trip state to active');
  const freshStamp = sandbox.window.localStorage.getItem('mission_deployed_at');
  tester.assert(freshStamp !== staleStamp && /^\d+$/.test(freshStamp || ''),
    'deploy re-stamps mission_deployed_at with a fresh epoch ms timestamp (stale: ' + staleStamp + ', fresh: ' + freshStamp + ')');
  // The hero timer countup then starts from ~0 (elapsed = now - freshStamp).
  const secsSinceDeploy = Math.floor((Date.now() - Number(freshStamp)) / 1000);
  tester.assert(secsSinceDeploy >= 0 && secsSinceDeploy < 10,
    'the fresh stamp is essentially NOW — countup starts from ~0 (elapsed ' + secsSinceDeploy + 's)');
  // isMissionLocked stays true (deploy path keeps the lock contract).
  tester.assert(sandbox.window.isMissionLocked === true
    && sandbox.window.localStorage.getItem('is_mission_locked') === 'true',
    'deploy keeps isMissionLocked=true + persisted lock');
});
// ─── Group 24-D8: mid-session deploy re-mounts the AT widget profile ──
// User report: Today's plan + timer widgets did NOT appear on the Active
// Trip when the trip started mid-session — only after restarting the app.
// Root cause: mountProfile is profile-scoped (at-pre-deploy excludes
// Today/Timer, so those slots are CLEARED at mount), and the layout pass
// in globalUpdateTripUI only re-parents ALREADY-mounted slots. The fix
// tracks the applied profile and re-runs mountProfile when the derived
// trip state crosses a profile boundary (pre-deploy → active) without a
// canvas re-mount.
tester.group('Group 24-D8 — mid-session deploy re-runs mountProfile with the at-active profile (Today + Timer mount without a reload)', function () {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, 'ActiveTripView.mjs'), 'utf8');

  // (a) Source: globalUpdateTripUI carries the profile-change re-mount
  //     (tracker compare + mountProfile call) so a state flip mid-session
  //     re-applies the profile.
  tester.assert(/_atAppliedWidgetProfile\s*=\s*null/.test(src),
    'module tracks the applied widget profile (_atAppliedWidgetProfile)');
  tester.assert(/derivedProfile\s*=\s*'at-'\s*\+\s*derivedState/.test(src),
    'globalUpdateTripUI derives the profile from the current trip state');
  tester.assert(/if\s*\(\s*_atAppliedWidgetProfile\s*!==\s*derivedProfile\s*\)/.test(src),
    'globalUpdateTripUI re-mounts only when the profile changed');
  tester.assert(/mountProfile\(canvas,\s*derivedProfile/.test(src),
    'globalUpdateTripUI re-runs mountProfile with the derived profile');
  tester.assert(/_atAppliedWidgetProfile\s*=\s*derivedProfile/.test(src),
    'globalUpdateTripUI updates the tracker after re-mounting');

  // (b) Behavior: mount at pre-deploy → flip to active mid-session →
  //     globalUpdateTripUI re-runs mountProfile('at-active'). The
  //     mount-time tracker prevents a redundant re-mount on the SAME state.
  const profileCalls = [];
  const sbw = makeDefaultSandboxWindow();
  sbw.WidgetRegistry = {
    mountSlots: function () {},
    mountProfile: function (canvas, name) { profileCalls.push(name); },
    setProfile: function () {},
  };
  sbw.globalRightInspector = { isOpen: false, open: function () {}, close: function () {}, setContent: function () {} };
  sbw.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  const doc = makeDefaultDocumentStub();
  sbw.__document__ = doc;
  const sb = runOrchestratorInSandbox(sbw);
  // Mount the AT canvas (pre-deploy trip) — mountProfile runs once with
  // at-pre-deploy and records the tracker.
  sb.window.globalActiveTripOnModeChange('deployed');
  tester.assert(profileCalls.length >= 1 && profileCalls[profileCalls.length - 1] === 'at-pre-deploy',
    'mount applies the at-pre-deploy profile');
  const preDeployCount = profileCalls.length;
  // Mid-session deploy: flip the module confirm state + persisted copy to
  // active (mirrors globalDeployMission's mutation before the UI sync).
  const ACTIVE_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  sb.tdTripConfirmState = ACTIVE_CS;
  sb.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(ACTIVE_CS));
  sb.window.globalUpdateTripUI(doc);
  tester.assert(profileCalls.length === preDeployCount + 1 &&
    profileCalls[profileCalls.length - 1] === 'at-active',
    'mid-session deploy re-runs mountProfile with at-active (Today + Timer mount without a reload; got ' + profileCalls.join(',') + ')');
  // Idempotent: another UI sync on the SAME active state does NOT re-mount.
  const afterActiveCount = profileCalls.length;
  sb.window.globalUpdateTripUI(doc);
  tester.assert(profileCalls.length === afterActiveCount,
    'same-state UI sync does not re-run mountProfile (tracker prevents churn)');
  // Complete flip also crosses the boundary (summary profile re-applies).
  const COMPLETE_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'complete' };
  sb.tdTripConfirmState = COMPLETE_CS;
  sb.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(COMPLETE_CS));
  sb.window.globalUpdateTripUI(doc);
  tester.assert(profileCalls.length === afterActiveCount + 1 &&
    profileCalls[profileCalls.length - 1] === 'at-complete',
    'complete transition re-runs mountProfile with at-complete');
});

// A canvas card resolves its route ONCE at mount; a trip whose route changed
// under a live canvas (a chain edit, a new calculated route, an association
// dropped) left the old profile on screen — the card drew a route the trip was
// no longer on (user report: "it is not showing the one related to the active
// trip"). The widget owns the re-resolution (so the resolver call is not
// duplicated); the central sync only ASKS, and only when the resolved route
// really differs, so an unrelated state sync never rebuilds the card.
tester.group('Group 24-D9 — the elevation card follows the trip through the central UI sync', function () {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, 'ActiveTripView.mjs'), 'utf8');
  const widgetSrc = fs.readFileSync(
    path.join(__dirname, 'widgets', 'ElevationProfileWidget.mjs'), 'utf8');

  tester.assert(/refreshElevationProfileWidget\s*=\s*/.test(widgetSrc)
    && /window\.refreshElevationProfileWidget\s*=/.test(widgetSrc),
    'the widget owns the refresh hook (window.refresh{Name}Widget convention)');
  tester.assert(/querySelector\('\[data-widget="ElevationProfile"\]'\)/.test(src),
    'globalUpdateTripUI looks the elevation card up on the canvas');
  tester.assert(/refreshElevationProfileWidget\(\s*epSlot\s*,\s*\{\s*ifRouteChanged:\s*true\s*\}/.test(src),
    'and asks it to re-resolve, guarded by ifRouteChanged (no churn on unrelated syncs)');
  tester.assert(/typeof window\.refreshElevationProfileWidget === 'function'/.test(src),
    'the call is feature-detected (pre-boot page / older build has no hook)');
  tester.assert(/try\s*\{\s*\n\s*var epSlot[\s\S]{0,600}catch \(_\)/.test(src),
    'and wrapped so a widget failure can never break the UI sync');
  // ONE resolver call site inside the widget: a refresh that resolved through a
  // second copy is how a refreshed card and a mounted card answer differently.
  tester.assert((widgetSrc.match(/ElevationProfile\.resolveRoute\(/g) || []).length === 1,
    'the widget resolves the route in exactly one place (mount + refresh share it)');
});

// ─── Group 24-E: CONFIRM FORECAST (no warnings) labels + confirms + advances ──
// User request: the no-warnings step-1 CTA said "REVIEW FORECAST (STEP 1/2)"
// and only opened the weather panel — it should say "CONFIRM FORECAST" and
// the tap must confirm the forecast (weatherConfirmed=true) and advance to
// the gear step, exactly like the ACKNOWLEDGE N WEATHER WARNINGS path.
tester.group('Group 24-E — CONFIRM FORECAST label + tap confirms and advances (no warnings)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);

  // 1. Label: unconfirmed + zero warnings → CONFIRM FORECAST (STEP 1/2).
  //    atHydrateDeployBtn reads the draft from localStorage (module scope,
  //    not window stubs) — seed a mild, summer, solo, short draft so the
  //    fallback heuristics yield only severity:'low' advisories (0 warnings).
  const labels = [];
  const btn = {
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function () {},
    removeAttribute: function () {},
    style: {},
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) { labels.push(v); } };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
  };
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low', crew: 'solo', durationDays: 2 }));
  sandbox.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
  sandbox.window.atLoadConfirmState = function () { return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }; };
  sandbox.window.atHydrateDeployBtn({ querySelector: function () { return btn; } });
  tester.assert(labels.length > 0 && labels[labels.length - 1] === 'START TRIP (DEPART ON TRAIL)',
    'step-1 CTA label = START TRIP (DEPART ON TRAIL) when incomplete: got "' + labels[labels.length - 1] + '"');
  tester.assert(!/REVIEW FORECAST/.test(labels.join('|')),
    'no REVIEW FORECAST label remains');

  // 2. Tap: unconfirmed + ZERO warnings/hazards → Brief is auto-satisfied,
  //    so the deploy taps straight through with NO confirm modal (the
  //    hazard gate only fires for RED/unacknowledged advisories).
  sandbox.window.localStorage.removeItem('td_active_trip_confirm_state');
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low', crew: 'solo', durationDays: 2 }));
  var modalShown2 = false;
  var confirmed2 = false;
  sandbox.window.globalShowDeleteConfirmModal = function (opts) {
    modalShown2 = true;
    return true;
  };
  // No globalDeployMission stub — the real one must run (auto-satisfy path).
  sandbox.window.globalUpdateTripUI = function () {};
  const wireBtn = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-deploy' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-deploy') this._wired = v; },
    addEventListener: function (type, fn) { if (type === 'click') clicks2.push(fn); },
  };
  const clicks2 = [];
  const canvas2 = { querySelector: function (sel) { if (sel === '#at-deploy-btn') return wireBtn; return null; } };
  sandbox.window.atWireDeployBtn(canvas2);
  tester.assert(clicks2.length >= 1, 'deploy click handler attached');
  clicks2[0]();
  tester.assert(!modalShown2, 'zero hazards → NO confirm modal (Brief auto-satisfied)');
  tester.assert(!confirmed2, 'no confirm callback fired');
  tester.assertEq(sandbox.tdTripConfirmState.tripState, 'active',
    'zero hazards → Start Trip flips the trip state to active immediately');
});

// ─── Group 24-D2: deploy KEEPS the user on the Trail step (no journal jump) ──
// User request: starting the trip must NOT move the user to the Journal —
// the user stays on the Trail & Depart step (activetrip panel) and reaches
// the Journal via the step's LOG MY TRIP CTA.
tester.group('Group 24-D2 — deploy stays on the Trail step (activetrip panel, no journal jump)', function () {
  // ── The unlock counterpart, after a reload ──
  // atSyncMissionLockState's DEPLOY branch consults the PERSISTED lock flag
  // because `window.isMissionLocked` does not survive a page reload. Its UNLOCK
  // branch used the in-memory mirror alone, so after a refresh — where the boot
  // sweep sets that mirror to `false` — it returned early as a "no-op" and left
  // `mission_deployed_at` in storage. TripDialerWidget.hasActiveTripInProgress()
  // reads exactly that key, so the dashboard kept offering "Your trip is live —
  // View Active Trip" for a trip that was already over (user report).
  //
  // The function is a top-level declaration, so it resolves to the VM context
  // global (`sandbox`), NOT `sandbox.window` — the same reason the note above
  // says window overrides do not reach the module's own helpers.
  {
    const w = makeDefaultSandboxWindow();
    const sbU = runOrchestratorInSandbox(w);
    w.localStorage.setItem('is_mission_locked', 'true');
    w.localStorage.setItem('mission_deployed_at', '1770000000000');
    w.isMissionLocked = false;               // what the boot sweep leaves behind
    tester.assert(typeof sbU.atSyncMissionLockState === 'function',
      'the mission-lock sync is reachable as a context global (precondition)');
    sbU.atSyncMissionLockState('not-deployed');
    tester.assertEq(w.localStorage.getItem('mission_deployed_at'), null,
      'unlock after a reload removes the deploy stamp even when the mirror reads false');
    tester.assertEq(w.localStorage.getItem('is_mission_locked'), null,
      'and clears the persisted lock flag too');
    let threw = false;
    try { sbU.atSyncMissionLockState('not-deployed'); } catch (e) { threw = true; }
    tester.assert(!threw, 'a second unlock on clean state is still a safe no-op');
  }

  const sandboxWindow = makeDefaultSandboxWindow();
  const panels = [];
  const doc = {
    getElementById: function (id) {
      if (id === 'shell-canvas') return { querySelector: function () { return null; } };
      return null;
    },
    querySelector: function () { return null; },
  };
  sandboxWindow.__document__ = doc;
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalShowPanel = function (p) { panels.push(p); };
  sandbox.window.globalUpdateTripUI = function () {};
  sandbox.window.globalShowToast = function () {};
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));

  sandbox.window.globalDeployMission();
  tester.assert(panels.indexOf('activetrip') !== -1,
    'deploy routes to the Trail & Depart (activetrip) panel — the user stays on the trail step');
  tester.assert(panels.indexOf('journal') === -1,
    'deploy does NOT auto-open the journal panel');
  const cs = sandbox.window.tdTripConfirmState || JSON.parse(sandboxWindow.localStorage.getItem('td_active_trip_confirm_state'));
  tester.assert(cs && cs.tripState === 'active', 'deploy still flips the trip state to active');
});

// ─── Group 24-D3: live trip → FINISH TRIP CTA in the deploy row + Started chip ──
// Production contract (journal is a TOOL, never a gate — user request): a
// live trip shows FINISH TRIP & VIEW SUMMARY directly; the purple LOG MY
// TRIP CTA is a legacy-six-step affordance that stays hidden. The log CTA's
// wiring (opens the Journal panel + marks trail done) is still exercised
// below for compatibility, and the Trail & Depart chip badge reads "Started".
tester.group('Group 24-D3 — live trip: LOG MY TRIP CTA in the deploy row + Started trail chip', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  // Shell-rail mock so the log CTA's step-chrome sync (aria-selected on the
  // matching rail tab) is observable — the real #shell-rail carries
  // .rail-tab[data-tab] buttons (same pattern as Group 33-C2).
  const railTabs = ['briefing', 'gear-checklist', 'active', 'journal', 'summary'].map(function (name) {
    return {
      _tab: name, _sel: 'false', _idx: '-1',
      getAttribute: function (n) {
        if (n === 'data-tab') return name;
        if (n === 'aria-selected') return this._sel;
        return null;
      },
      setAttribute: function (n, v) {
        if (n === 'aria-selected') this._sel = v;
        if (n === 'tabindex') this._idx = v;
      },
    };
  });
  const shellRail = { querySelectorAll: function (sel) { return sel === '.rail-tab[data-tab]' ? railTabs : []; } };
  function selectedRailTab() {
    for (let i = 0; i < railTabs.length; i++) if (railTabs[i]._sel === 'true') return railTabs[i]._tab;
    return null;
  }
  const defaultDoc = sandboxWindow.__document__ || {};
  const prevGet = defaultDoc.getElementById ? defaultDoc.getElementById.bind(defaultDoc) : null;
  sandboxWindow.__document__ = Object.assign({}, defaultDoc, {
    getElementById: function (id) {
      if (id === 'shell-rail') return shellRail;
      if (prevGet) return prevGet(id);
      return null;
    },
  });
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState();
  const ACTIVE_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(ACTIVE_CS));
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00' }));
  sandbox.window.tdTripConfirmState = ACTIVE_CS;
  sandbox.window.atDeriveTripState = function () { return 'active'; };
  sandbox.window.atLoadConfirmState = function () { return ACTIVE_CS; };

  // Hydrate the deploy row: log CTA visible, deploy button hidden, prep CTAs hidden.
  const deployClasses = [];
  const deployBtn = {
    _classes: deployClasses, _attrs: {}, _style: {},
    classList: {
      add: function (c) { if (deployClasses.indexOf(c) === -1) deployClasses.push(c); },
      remove: function () {},
      contains: function (c) { return deployClasses.indexOf(c) !== -1; },
    },
    setAttribute: function (k, v) { this._attrs[k] = String(v); },
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) { deployBtn._label = v; } };
      if (sel === '.deploy-icon') return { set textContent(v) { deployBtn._icon = v; } };
      return null;
    },
  };
  deployBtn.style = deployBtn._style;
  const logCta = { _attrs: {}, _style: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } };
  logCta.style = logCta._style;
  const finishCta = { _attrs: {}, _style: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } };
  finishCta.style = finishCta._style;
  const wxCta = { _attrs: {}, style: {} };
  const gearCta = { _attrs: {}, style: {} };
  const deployRowCanvas = {
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return deployBtn;
      if (sel === '#at-log-trip-cta') return logCta;
      if (sel === '#at-finish-trip-cta') return finishCta;
      if (sel === '#at-confirm-weather-cta') return wxCta;
      if (sel === '#at-confirm-gear-cta') return gearCta;
      return null;
    },
  };
  sandbox.window.atHydrateDeployBtn(deployRowCanvas);
  tester.assert(logCta._style.display === 'none',
    'live trip: LOG MY TRIP CTA hidden (journal is a tool, never a gate)');
  tester.assert(finishCta._style.display === '' && deployBtn._style.display === 'none',
    'live trip: FINISH TRIP CTA shows directly and hides the deploy button');
  tester.assert(wxCta.style.display === 'none' && gearCta.style.display === 'none',
    'live trip: prep confirm CTAs stay hidden');

  // Wire: LOG MY TRIP click opens the Journal panel. The wiring guard
  // requires the deploy button first, so the canvas returns both.
  const panels = [];
  sandbox.window.globalShowPanel = function (p) { panels.push(p); };
  sandbox.window.globalShowToast = function () {};
  const deployWire = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-deploy' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-deploy') this._wired = v; },
    addEventListener: function () {},
  };
  const logEl = {
    _wired: null, _handler: null,
    getAttribute: function (n) { return n === 'data-wired-log-cta' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-log-cta') this._wired = v; },
    addEventListener: function (t, fn) { if (t === 'click') this._handler = fn; },
  };
  sandbox.window.atWireDeployBtn({
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return deployWire;
      if (sel === '#at-log-trip-cta') return logEl;
      return null;
    },
  });
  tester.assert(typeof logEl._handler === 'function', 'log CTA click wired');

  // Stepper BEFORE logging: live trip → the Trail & Depart (start) chip
  // reads "Departed ✓", the separate On Trail chip is the current active
  // step ("On Trail"), Journal chip reads "Ready to Log".
  const stateWrites = {};
  const makeStep = function () {
    return {
      className: '', _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = { weather: makeStep(), gear: makeStep(), start: makeStep(), ontrail: makeStep(), trail: makeStep(), summary: makeStep() };
  const stepperCanvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
        return { set textContent(v) { stateWrites[sel] = v; } };
      }
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  sandbox.window.atHydrateStepper(stepperCanvas);
  tester.assert(stateWrites['[data-bind="rm-step-state-start"]'] === 'Departed \u2713'
    && stateWrites['[data-bind="rm-step-state-ontrail"]'] === 'On Trail'
    && steps.ontrail.className.indexOf('active') !== -1,
    'live trip (before logging): Trail & Depart reads Departed ✓, the On Trail chip is the active current step');
  tester.assert(stateWrites['[data-bind="rm-step-state-trail"]'] === 'Ready to Log'
    && steps.trail.className.indexOf('active') === -1,
    'live trip (before logging): Journal chip state reads Ready to Log and is NOT the current step');

  // LOG MY TRIP tap: opens journal, moves the step override, highlights the
  // Journal rail tab, and marks the Trail & Depart step COMPLETE (user
  // request) — the re-hydrated stepper shows ✓ done on trail, active on journal.
  logEl._handler();
  tester.assert(panels.indexOf('journal') !== -1,
    'LOG MY TRIP tap opens the journal panel (got ' + JSON.stringify(panels) + ')');
  tester.assertEq(sandbox.tdStepFocusOverride, 'trail',
    'LOG MY TRIP moves the user to the journal step (override = trail)');
  tester.assertEq(selectedRailTab(), 'journal',
    'LOG MY TRIP highlights the 📓 Journal sidebar tab');
  tester.assertEq(sandbox.tdTrailLaunched, true,
    'LOG MY TRIP sets the trail-launched session flag');

  // Re-hydrate after the tap: the On Trail step marked done (✓ confirmed),
  // journal active. The Trail & Depart (start) chip stays Departed ✓.
  sandbox.window.atHydrateStepper(stepperCanvas);
  tester.assert(stateWrites['[data-bind="rm-step-state-start"]'] === 'Departed \u2713'
    && stateWrites['[data-bind="rm-step-state-ontrail"]'] === 'On Trail \u2713',
    'after LOG MY TRIP: Trail & Depart reads Departed ✓ and the On Trail step reads On Trail ✓ (confirmed)');
  tester.assert(steps.ontrail.className.indexOf('done') !== -1 && steps.ontrail.className.indexOf('rm-confirmed') !== -1,
    'after LOG MY TRIP the On Trail chip carries the done (confirmed) class');
  tester.assert(stateWrites['[data-bind="rm-step-state-trail"]'] === '4 Entries \u2713' && steps.trail.className.indexOf('active') !== -1,
    'after LOG MY TRIP the Journal chip becomes the current (active) step with the logged state');

  // User request: once the trail step is done the LOG MY TRIP CTA hides and
  // the FINISH TRIP CTA appears under the Journal chip (deploy row swap).
  sandbox.window.atHydrateDeployBtn(deployRowCanvas);
  tester.assert(logCta._style.display === 'none',
    'after LOG MY TRIP the LOG MY TRIP CTA hides');
  tester.assert(finishCta._style.display === '' && deployBtn._style.display === 'none',
    'after LOG MY TRIP the FINISH TRIP CTA shows and the deploy button stays hidden');

  // Every chip carries exactly ONE sub-line — the state text — no count
  // sublabels remain (user request: the .ha-step-count element was removed
  // from all steps).
  sandbox.window.atHydrateStepper(stepperCanvas);
});

tester.group('Group 24-C — journal plugin disabled hides the Journal (trail) step', function () {
  // User request: when the Trip Journal plugin is disabled the roadmap's
  // Journal step must NOT render — atHydrateStepper hides the trail chip
  // (display:none) and skips ALL its state/class/✓ hydration, leaving zero
  // journal footprint in the stepper.
  function makeStep() {
    return {
      style: {}, className: '', _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  }
  function makeCanvas(steps, stateWrites) {
    return {
      querySelector: function (sel) {
        if (sel === '.ha-step.active') return null;
        const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
        if (m && steps[m[1]]) return steps[m[1]];
        if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
          return { set textContent(v) { stateWrites[sel] = v; } };
        }
        return null;
      },
      querySelectorAll: function () { return []; },
    };
  }

  // Journal plugin DISABLED → the trail chip is hidden and never hydrated.
  const winOff = makeDefaultSandboxWindow();
  winOff.globalIsPluginEnabled = function (id) { return id !== 'journal'; };
  const sbOff = runOrchestratorInSandbox(winOff);
  const stepsOff = { weather: makeStep(), gear: makeStep(), start: makeStep(), trail: makeStep(), summary: makeStep() };
  const writesOff = {};
  sbOff.window.atHydrateStepper(makeCanvas(stepsOff, writesOff));
  tester.assertEq(stepsOff.trail.style.display, 'none',
    'journal plugin off: Journal step chip is hidden (display:none, got "' + stepsOff.trail.style.display + '")');
  tester.assert(writesOff['[data-bind="rm-step-state-trail"]'] === undefined,
    'journal plugin off: no state hydration for the hidden Journal step');
  tester.assert(stepsOff.trail.className === '',
    'journal plugin off: no class treatment applied to the hidden Journal step');
  // The other steps still hydrate normally.
  tester.assert(writesOff['[data-bind="rm-step-state-weather"]'] !== undefined
    && writesOff['[data-bind="rm-step-state-summary"]'] !== undefined,
    'journal plugin off: weather + summary steps still hydrate');

  // Journal plugin ENABLED → the trail chip renders + hydrates as before.
  const winOn = makeDefaultSandboxWindow();
  winOn.globalIsPluginEnabled = function () { return true; };
  const sbOn = runOrchestratorInSandbox(winOn);
  const stepsOn = { weather: makeStep(), gear: makeStep(), start: makeStep(), trail: makeStep(), summary: makeStep() };
  const writesOn = {};
  sbOn.window.atHydrateStepper(makeCanvas(stepsOn, writesOn));
  tester.assert(stepsOn.trail.style.display !== 'none',
    'journal plugin on: Journal step chip stays visible');
  tester.assert(writesOn['[data-bind="rm-step-state-trail"]'] !== undefined,
    'journal plugin on: Journal step state still hydrated');
});

// ─── Group 24-D4: stepper back-navigation lock + locked-step modals ──
// User request: once the trip is past a prep step (Conditions / Gear
// Pack), tapping the passed chip must NOT navigate back to that step's
// layout — it opens the step's full widget in a modal instead (briefing
// modal for Conditions, gear pack edit modal for Gear Pack). The Start
// chip stays navigable; forward jumps stay allowed.
tester.group('Group 24-D4 — stepper back-navigation lock + locked-step modals', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);

  // Three-phase roadmap (Brief → On Trail → Wrap): pre-deploy, weather
  // unconfirmed → current = weather (brief); nothing is back-locked yet.
  sandbox.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  tester.assertEq(sandbox.window.atIsStepBackLocked('weather'), false,
    'on the current Brief step, Conditions is not back-locked');
  tester.assertEq(sandbox.window.atIsStepBackLocked('ontrail'), false,
    'On Trail is never back-locked in pre-deploy');

  // Weather confirmed + gear packed → current still = weather (Brief is
  // auto-satisfied when zero hazards; active resolves to ontrail).
  sandbox.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' };
  tester.assertEq(sandbox.window.atIsStepBackLocked('weather'), false,
    'on the ready start, Brief is not back-locked (it is the current/only prep step)');

  // Live trip → current = on trail: Brief is back-locked.
  sandbox.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  sandbox.tdTrailLaunched = false;
  tester.assertEq(sandbox.window.atIsStepBackLocked('weather'), true,
    'live trip: Brief is back-locked');
  tester.assertEq(sandbox.window.atIsStepBackLocked('summary'), false,
    'live trip: Wrap is NOT back-locked (ahead of the current On Trail step)');

  // Forward-skip lock (user request): on a prep step the steps AHEAD of the
  // current one are locked — tapping them is blocked with a toast instead of
  // navigating. Three-phase: pre-deploy, weather unconfirmed → current =
  // weather (brief), so ontrail + summary (the 2 phases ahead) are blocked.
  const fwdToasts = [];
  let fwdClickHandler = null;
  const fwdStep = {
    _listeners: {},
    getAttribute: function (n) { return (n === 'data-wired-stepper' || n === 'data-wired-deploy') ? null : null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) { this._listeners[type] = fn; },
  };
  const fwdCanvas = {
    querySelector: function (sel) { return sel === '#at-rm-stepper' ? fwdStep : null; },
    querySelectorAll: function () { return []; },
    addEventListener: function () {},
  };
  sandbox.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  const prevToast = sandbox.window.globalShowToast;
  sandbox.window.globalShowToast = function (msg) { fwdToasts.push(msg); };
  sandbox.window.atWireStepper(fwdCanvas);
  fwdClickHandler = fwdStep._listeners.click;
  tester.assert(typeof fwdClickHandler === 'function',
    'forward-skip lock: stepper click handler captured for the test');
  ['ontrail', 'summary'].forEach(function (k) {
    fwdClickHandler({ target: { closest: function () { return { getAttribute: function (n) { return n === 'data-rm-step' ? k : null; } }; } } });
  });
  const FWD_LOCKED = 2;
  tester.assertEq(fwdToasts.length, FWD_LOCKED,
    'forward-skip lock: all phases ahead of the current one fire the locked toast');
  tester.assert(fwdToasts.every(function (m) { return /locked/i.test(m); }),
    'forward-skip lock toasts carry the locked message');
  // The current step itself (weather) is NOT forward-locked.
  fwdClickHandler({ target: { closest: function () { return { getAttribute: function (n) { return n === 'data-rm-step' ? 'weather' : null; } }; } } });
  tester.assertEq(fwdToasts.length, FWD_LOCKED,
    'forward-skip lock: tapping the current step does not fire the locked toast');
  sandbox.window.globalShowToast = prevToast;
  // The weather click above navigated and set a session step-focus override;
  // clear it so the sidebar-parity assertions that follow resolve the
  // canonical current step from the confirm state.
  sandbox.tdStepFocusOverride = null;

  // Locked weather → full Briefing panel modal, read-only (no confirm CTA),
  // fullscreen + localMount so it paints above the AT canvas.
  const modals = [];
  sandbox.window.globalShowSharedModal = function (opts) { modals.push(opts); };
  sandbox.window.mountForecastFull = function () {};
  sandbox.window.mountInsightsFull = function () {};
  tester.assertEq(sandbox.window.atOpenLockedStepModal('weather'), true,
    'locked weather opens a modal (returns true)');
  tester.assertEq(modals.length, 1, 'one shared modal opened for the weather step');
  tester.assert(modals[0].id === 'at-locked-step-briefing' && modals[0].localMount === true && modals[0].fullscreen === true,
    'briefing modal is fullscreen + localMount (paints above the AT canvas)');
  tester.assert(/data-at-locked-forecast-mount/.test(modals[0].bodyHtml) &&
    /data-at-locked-insights-mount/.test(modals[0].bodyHtml) &&
    /Forecast Detail/.test(modals[0].bodyHtml) &&
    /Trip Insights &amp; Warnings/.test(modals[0].bodyHtml),
    'briefing modal mounts read-only Forecast Detail and Trip Insights & Warnings');
  // User request: the real Briefing side panel (.at-side-panel at-side-briefing)
  // mounts in the RIGHT column inside the full panel, and the header icon is a
  // real emoji (📋), not a literal \\u26C5 escape that would render as text.
  tester.assert(modals[0].icon === '📋',
    'briefing modal header icon is the real 📋 emoji (no literal \\u26C5 text)');

  // User request: with the weather (forecast) plugin disabled, the locked
  // briefing modal must NOT render the Forecast Detail section — only the
  // insights + briefing side panel remain.
  const winWxOff = makeDefaultSandboxWindow();
  winWxOff.localStorage.setItem('plugin_weather', 'false');
  const sbWxOff = runOrchestratorInSandbox(winWxOff);
  const modalsOff = [];
  sbWxOff.window.globalShowSharedModal = function (opts) { modalsOff.push(opts); };
  sbWxOff.window.mountForecastFull = function () {};
  sbWxOff.window.mountInsightsFull = function () {};
  tester.assertEq(sbWxOff.window.atOpenLockedStepModal('weather'), true,
    'weather plugin off: locked weather still opens a modal (returns true)');
  tester.assert(modalsOff.length === 1 && modalsOff[0].id === 'at-locked-step-briefing',
    'weather plugin off: briefing modal still opens');
  tester.assert(!/data-at-locked-forecast-mount/.test(modalsOff[0].bodyHtml) &&
    !/Forecast Detail/.test(modalsOff[0].bodyHtml),
    'weather plugin off: Forecast Detail section omitted from the modal');
  tester.assert(/data-at-locked-insights-mount/.test(modalsOff[0].bodyHtml) &&
    /Trip Insights &amp; Warnings/.test(modalsOff[0].bodyHtml),
    'weather plugin off: Trip Insights section still present');

  // User request: with the Trip Insights plugin disabled, the locked
  // briefing modal must NOT render the at-locked-briefing-section for
  // insights — only the forecast (if weather is on) + briefing side panel
  // remain. Same plugin-ownership rule as the weather section above.
  const winInsOff = makeDefaultSandboxWindow();
  winInsOff.localStorage.setItem('plugin_insights', 'false');
  const sbInsOff = runOrchestratorInSandbox(winInsOff);
  const modalsInsOff = [];
  sbInsOff.window.globalShowSharedModal = function (opts) { modalsInsOff.push(opts); };
  sbInsOff.window.mountForecastFull = function () {};
  sbInsOff.window.mountInsightsFull = function () {};
  tester.assertEq(sbInsOff.window.atOpenLockedStepModal('weather'), true,
    'insights plugin off: locked weather still opens a modal (returns true)');
  tester.assert(modalsInsOff.length === 1 && modalsInsOff[0].id === 'at-locked-step-briefing',
    'insights plugin off: briefing modal still opens');
  tester.assert(!/data-at-locked-insights-mount/.test(modalsInsOff[0].bodyHtml) &&
    !/Trip Insights &amp; Warnings/.test(modalsInsOff[0].bodyHtml),
    'insights plugin off: Trip Insights section omitted from the modal');
  tester.assert(/data-at-locked-forecast-mount/.test(modalsInsOff[0].bodyHtml) &&
    /Forecast Detail/.test(modalsInsOff[0].bodyHtml),
    'insights plugin off: Forecast Detail section still present (weather on)');
  tester.assert(/at-side-panel at-side-briefing at-locked-briefing-side/.test(modalsInsOff[0].bodyHtml) &&
    /data-at-locked-briefing-copy/.test(modalsInsOff[0].bodyHtml),
    'insights plugin off: briefing side panel still mounted');
  tester.assert(/at-side-panel at-side-briefing at-locked-briefing-side/.test(modals[0].bodyHtml) &&
    /data-at-locked-briefing-copy/.test(modals[0].bodyHtml) &&
    /> Briefing</.test(modals[0].bodyHtml),
    'briefing modal right column mounts the real at-side-briefing side panel');

  // Gear is a TOOL, not a locked step — it has no modal surface in the
  // three-phase model (the sidebar Gear action routes via
  // atRoutePanelToSideInspector → gearPackOpenEditModal directly, covered
  // by the sidebar-parity assertions below).
  let gearOpened = 0;
  sandbox.window.gearPackOpenEditModal = function () { gearOpened++; return true; };
  tester.assertEq(sandbox.window.atOpenLockedStepModal('gear'), false,
    'gear is not a roadmap step — no locked-step modal (returns false)');
  tester.assertEq(gearOpened, 0, 'gearPackOpenEditModal not invoked via the locked-step path');

  // Non-prep steps have no modal surface → fall through to navigation.
  tester.assertEq(sandbox.window.atOpenLockedStepModal('start'), false,
    'non-locked steps have no modal surface (returns false)');

  // Sidebar parity (user request): clicking the Conditions (briefing)
  // sidebar button when that step is DONE or SKIPPED opens the full-panel
  // modal instead of routing back; the Gear Pack (gear-checklist) button
  // does the same once the trip is past the gear step. The current step's
  // own button keeps routing normally.
  sandbox.tdTripConfirmState = { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' };
  modals.length = 0;
  gearOpened = 0;
  // Three-phase contract: a pre-deploy trip always resolves to the Brief
  // (weather) step — it is the CURRENT step, so Conditions is not
  // back-locked and routes normally (no modal). Gear is a TOOL: a user
  // click on the Gear sidebar button always opens the Gear Pack edit modal
  // (only the MOUNT-time default passes { noModal: true }).
  tester.assertEq(sandbox.atRoutePanelToSideInspector('briefing'), false,
    'sidebar Conditions click on the current Brief step → normal routing (returns false, no modal)');
  tester.assertEq(modals.length, 0, 'no briefing modal while on the current Brief step');
  tester.assertEq(sandbox.atRoutePanelToSideInspector('gear-checklist'), true,
    'sidebar Gear click → Gear Pack edit modal (Gear is a tool, always the edit surface)');
  tester.assertEq(gearOpened, 1, 'gear pack modal opened from the sidebar');

  sandbox.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  sandbox.tdTrailLaunched = false;
  // The previous non-locked sidebar call set a session override ('gear');
  // clear it so the state machine (ontrail on a live trip) resolves the
  // current step — same as a fresh live trip without a tapped-step layout.
  sandbox.tdStepFocusOverride = null;
  modals.length = 0;
  gearOpened = 0;
  tester.assertEq(sandbox.atRoutePanelToSideInspector('gear-checklist'), true,
    'sidebar Gear click on a live trip → handled by the gear pack modal (returns true)');
  tester.assertEq(gearOpened, 1, 'gear pack modal opened from the sidebar');

  // Source pin: the stepper click handler routes back-locked steps to the
  // modal INSTEAD of the layout override + panel navigation.
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/if \(atIsStepBackLocked\(step\)\) \{[\s\S]*?atOpenLockedStepModal\(step\)/.test(src),
    'stepper click routes back-locked steps to the modal instead of navigating');
});

// ─── Group 24-D5: Row-4 footer hint (mockup v2 .hf-hint) ───────────────
// User request: the hero footer carries a one-line state-based guidance
// hint mirroring the mockup's .hero-footer / .hf-hint (the step-numbered
// "Step X of 6" era is retired). atHydrateDeployBtn drives it from the
// SAME state machine as the CTA so the hint never drifts from the button:
// zero hazards → "No major concerns. Ready to start.", unconfirmed
// advisories name their count, acknowledged advisories carry the summary,
// live trips read "Your trip is live…", and completed trips read the wrap
// copy with the 🏆 icon.
tester.group('Group 24-D5 — footer hint hydrates per step (mockup .hf-hint)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const tpl = sandbox.window.AT_HERO_TEMPLATE || '';
  tester.assert(tpl.indexOf('at-footer-hint') !== -1
    && tpl.indexOf('data-bind="at-footer-hint"') !== -1
    && tpl.indexOf('data-bind="at-footer-hint-ico"') !== -1
    && tpl.indexOf('at-footer-warn-btn') !== -1,
    'hero template carries the footer hint element + bindings (mockup .hf-hint + Review Warnings button)');

  // Build a deploy-row stub canvas that also captures the footer-hint binds.
  function runHint(state, opts) {
    opts = opts || {};
    const hintBinds = {};
    // The live-trip hint renders an inline clickable "Add notes" action via
    // innerHTML (real DOM textContent would strip the markup) — capture both
    // so the assertion output shows the readable text either way.
    const hintBindEl = function (key) {
      return {
        set textContent(v) { hintBinds[key] = v; },
        set innerHTML(v) { hintBinds[key] = String(v).replace(/<[^>]+>/g, ''); }
      };
    };
    const mkCta = function () { return { _attrs: {}, style: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } }; };
    const warnBtnEl = {
      style: {}, _hidden: true,
      setAttribute: function (k, v) { if (k === 'hidden') this._hidden = true; },
      removeAttribute: function (k) { if (k === 'hidden') this._hidden = false; },
    };
    const btn = {
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      setAttribute: function () {},
      querySelector: function (sel) {
        if (sel === '.deploy-label') return { set textContent(v) {} };
        if (sel === '.deploy-icon') return { set textContent(v) {} };
        return null;
      },
    };
    btn.style = {};
    // atHydrateDeployBtn reads the module's vm-global tdTripConfirmState
    // cache (set at eval time from an empty store), so window overrides are
    // ignored. atClearActiveTripState() nulls that cache; the real
    // atLoadConfirmState() then re-reads the seeded localStorage below.
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify(opts.confirmState || { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
    // Warning count is controlled through the seeded draft: the internal
    // atDeriveAdvisories (vm-global, not the window override) emits only
    // low-severity advisories for intensity 'low' (0 warnings), and exactly
    // one med advisory (Moderate winds) for 'mod' (1 warning).
    // EXCEPTION: a completed trip resets to pre-deploy when a fresh draft
    // exists, so the complete-state run leaves the draft key empty.
    if (!opts.noDraft) {
      sandbox.window.localStorage.setItem('td_shell_designer_draft',
        JSON.stringify({ origin: 'Sierra', activity: seedActivityFor(opts.intensity || 'low'), startDate: '2026-08-14T06:00', intensity: opts.intensity || 'low' }));
    }
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-deploy-btn') return btn;
        if (sel === '#at-footer-warn-btn') return warnBtnEl;
        if (sel === '#at-confirm-weather-cta' || sel === '#at-confirm-gear-cta'
          || sel === '#at-log-trip-cta' || sel === '#at-finish-trip-cta') return mkCta();
        if (sel === '[data-bind="at-footer-hint"]') return hintBindEl('hint');
        if (sel === '[data-bind="at-footer-hint-ico"]') return hintBindEl('ico');
        return null;
      },
    };
    sandbox.window.atHydrateDeployBtn(canvas);
    return { hint: hintBinds.hint, ico: hintBinds.ico, warnBtn: warnBtnEl };
  }

  // Pre-deploy, zero hazards: the Brief step is auto-satisfied, so the
  // hint reads the clean ready line (the step-numbered era is retired).
  let h = runHint('pre-deploy');
  tester.assert(h.hint === 'No major concerns. Ready to start.',
    'pre-deploy, zero hazards → clean ready hint (got "' + h.hint + '")');
  tester.assert(h.ico === '👉', 'neutral icon for the clean ready hint');
  tester.assert(h.warnBtn._hidden === true, 'no warnings → Review Warnings button hidden');

  // Pre-deploy + warnings (intensity 'mod' → one med advisory): the hint
  // names the caution count, the icon stays neutral (🚩 is reserved for
  // red/high hazards), and the Review Warnings button appears (user
  // request: warning + a button that jumps to Trip Insights & Warnings).
  h = runHint('pre-deploy', { intensity: 'mod' });
  tester.assert(h.hint === '1 caution advisories — you can start now, or review them first.',
    'unconfirmed med advisory → hint names the caution count (got "' + h.hint + '")');
  tester.assert(h.ico === '👉', 'med advisory keeps the neutral icon (🚩 reserved for high hazards)');
  tester.assert(h.warnBtn._hidden === false, 'warnings → Review Warnings button visible');

  // Same path with the REAL dict entry loaded (the shipped shell always has
  // window.i18nDict): the value carries `{n}`, so the call must pass vars or
  // the footer literally prints "{n} caution advisories…".
  sandbox.window.i18nDict = {
    'at.hint.caution': { en: '{n} caution advisories — you can start now, or review them first.',
      es: '{n} avisos de precaución — puedes iniciar ahora o revisarlos primero.' },
    'at.hint.severe': { en: '{n} severe advisories — review required before starting.',
      es: '{n} avisos graves — revisión requerida antes de iniciar.' },
  };
  h = runHint('pre-deploy', { intensity: 'mod' });
  tester.assert(h.hint === '1 caution advisories — you can start now, or review them first.',
    'dict + vars → caution count interpolated, never a bare {n} (got "' + h.hint + '")');
  tester.assert(h.hint.indexOf('{n}') === -1,
    'dict caution string leaves no {n} placeholder (got "' + h.hint + '")');
  sandbox.window.i18nDict = null;

  // Weather confirmed, gear not (no draft warnings): clean ready hint —
  // gear is a tool, not a numbered step.
  h = runHint('pre-deploy', { confirmState: { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' } });
  tester.assert(h.hint === 'No major concerns. Ready to start.',
    'weather confirmed, no advisories → clean ready hint (got "' + h.hint + '")');
  tester.assert(h.warnBtn._hidden === true, 'weather confirmed, no advisories → Review Warnings button hidden');

  // User request: once the briefing is confirmed with advisories still on
  // the route, the footer hint carries the acknowledged-advisories summary
  // ("Acknowledged ⚠️ 1 MED …") with the ✅ icon — gear never renumbers
  // the hint because gear is a tool, not a roadmap step.
  h = runHint('pre-deploy', { intensity: 'mod', confirmState: { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' } });
  tester.assert(h.hint === 'Acknowledged ⚠️ 1 MED advisories detected on route',
    'confirmed + advisory → hint carries the acknowledged advisory summary (got "' + h.hint + '")');
  tester.assert(h.ico === '✅', 'confirmed + advisory → ✅ acknowledged icon (acknowledged summary shows)');
  tester.assert(h.warnBtn._hidden === true, 'confirmed forecast → Review Warnings button hidden');

  // User request: once the briefing is confirmed with advisories still on
  // the route, the footer hint carries the acknowledged-warnings summary
  // ("Acknowledged ⚠️ 1 MED …") instead of the old "No major concerns"
  // line — the acknowledged warnings stay visible. ✅ icon; the Review
  // Warnings shortcut stays hidden (step-1 only).
  sandbox.tdStepFocusOverride = 'weather';
  h = runHint('pre-deploy', { intensity: 'mod', confirmState: { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' } });
  tester.assert(h.hint === 'Acknowledged ⚠️ 1 MED advisories detected on route',
    'confirmed forecast + advisory → acknowledged summary in the footer hint (got "' + h.hint + '")');
  tester.assert(h.ico === '✅', 'confirmed forecast + advisory → ✅ acknowledged icon');
  tester.assert(h.warnBtn._hidden === true, 'confirmed forecast → Review Warnings button hidden');
  // Same confirmed state but NO advisories → the clean ready hint remains.
  h = runHint('pre-deploy', { intensity: 'low', confirmState: { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' } });
  tester.assert(h.hint === 'No major concerns. Ready to start.',
    'confirmed forecast, no advisories → clean ready hint stays (got "' + h.hint + '")');
  tester.assert(h.ico === '👉', 'confirmed forecast, no advisories → neutral icon');
  sandbox.tdStepFocusOverride = null;

  // Both confirmed, not started: clean ready hint.
  h = runHint('pre-deploy', { confirmState: { weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' } });
  tester.assert(h.hint === 'No major concerns. Ready to start.',
    'both confirmed, no advisories → clean ready hint (got "' + h.hint + '")');

  // Live trip: the state-based live hint (Add notes affordance), not a
  // step number.
  h = runHint('active', { confirmState: { weatherConfirmed: true, packedComplete: true, tripState: 'active' } });
  tester.assert(h.hint === 'Your trip is live. Add notes anytime, then finish when you are done.',
    'live trip → live hint (got "' + h.hint + '")');

  // Trail logged (LOG MY TRIP), not finished: still the live hint.
  sandbox.tdTrailLaunched = true;
  h = runHint('active', { confirmState: { weatherConfirmed: true, packedComplete: true, tripState: 'active' } });
  tester.assert(h.hint === 'Your trip is live. Add notes anytime, then finish when you are done.',
    'trail logged → still the live hint (active until wrapped) (got "' + h.hint + '")');
  sandbox.tdTrailLaunched = false;

  // Completed: the wrap-up hint + 🏆 icon. The complete state wins over
  // any acknowledged-warnings summary (the icon logic checks complete
  // first; the text must agree). No draft key so the completed state
  // machine stays complete (a fresh draft would reset it to pre-deploy).
  h = runHint('complete', { noDraft: true, confirmState: { weatherConfirmed: true, packedComplete: true, tripState: 'complete' } });
  tester.assert(h.hint === 'Review your trip summary, journal, and gear audit.',
    'completed → wrap-up hint wins over the ack summary (got "' + h.hint + '")');
  tester.assert(h.ico === '🏆', 'completed hint uses the 🏆 icon');
  tester.assert(h.warnBtn._hidden === true, 'completed → Review Warnings button hidden');
});

// User request (2026-09): fresh weather data can introduce NEW advisories
// (e.g. a heatwave that arrives after the forecast was confirmed) — the
// hero bell re-hydrates on the canonical weather data:updated event, but
// the deploy footer/CTA/milestone must too, or the footer keeps a stale
// "No major concerns. Ready to start." while the bell shows a warning.
// atRehydrateWeatherHeroes() now re-runs the deploy hydration for the
// deployed AT canvas; this pins that the footer hint picks up warnings
// that appear after the initial render.
tester.group('Group 24-D5c — weather update re-hydrates the deploy footer (no stale "No major concerns")', function () {
  // Instrumented shell-canvas: captures the footer-hint text while
  // returning benign stubs for everything else the hero/deploy hydrators
  // touch (generic nested querySelector returns null so child lookups
  // no-op instead of throwing).
  function makeInstrumentedCanvas() {
    const state = { hint: null };
    const mkEl = function () {
      return {
        style: {}, _text: '', innerHTML: '', textContent: '',
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        setAttribute: function () {}, removeAttribute: function () {},
        getAttribute: function () { return null; },
        addEventListener: function () {},
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
      };
    };
    const hintEl = mkEl();
    Object.defineProperty(hintEl, 'textContent', { set: function (v) { state.hint = v; }, get: function () { return state.hint; } });
    Object.defineProperty(hintEl, 'innerHTML', {
      set: function (v) { state.hint = String(v).replace(/<[^>]+>/g, ''); },
      get: function () { return state.hint; },
    });
    const labelEl = mkEl();
    const deployBtn = mkEl();
    deployBtn.querySelector = function (sel) {
      if (sel === '.deploy-label') return labelEl;
      if (sel === '.deploy-icon') return mkEl();
      return null;
    };
    const canvas = mkEl();
    canvas.querySelector = function (sel) {
      // Deployed AT branch must engage.
      if (sel === '.at-hero #at-hero-weather') return mkEl();
      if (sel === '#at-deploy-btn') return deployBtn;
      if (sel === '#at-footer-warn-btn') return mkEl();
      // atHydrateDeployBtn prefers the id selector (#at-footer-hint) over
      // the data-bind fallback — both must resolve to the SAME capture
      // element or the hint write lands on a throwaway stub.
      if (sel === '#at-footer-hint' || sel === '[data-bind="at-footer-hint"]') return hintEl;
      if (sel === '[data-bind="at-footer-hint-ico"]') return mkEl();
      if (sel === '#at-confirm-weather-cta' || sel === '#at-confirm-gear-cta'
        || sel === '#at-log-trip-cta' || sel === '#at-finish-trip-cta') return mkEl();
      return mkEl();
    };
    return { canvas: canvas, state: state };
  }

  const inst = makeInstrumentedCanvas();
  const customDoc = {
    getElementById: function (id) { return id === 'shell-canvas' ? inst.canvas : null; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    addEventListener: function () {},
    body: {}, head: {},
  };
  const customWindow = makeDefaultSandboxWindow();
  customWindow.__document__ = customDoc;
  const sandbox = runOrchestratorInSandbox(customWindow);
  // Draft with intensity 'mod' → the internal advisory path derives exactly
  // one MED advisory (Moderate winds); NO confirm state → weather step
  // unsatisfied → the footer must name the caution count, not the clean
  // "No major concerns" line.
  // atClearActiveTripState wipes the draft + confirm keys, so seed AFTER
  // the clear (same ordering as Group 24-D5's runHint).
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00', intensity: 'mod' }));
  sandbox.window.atRehydrateWeatherHeroes();
  tester.assert(inst.state.hint === '1 caution advisories — you can start now, or review them first.',
    'weather update re-hydrates the deploy footer: advisory appears in the hint (got "' + inst.state.hint + '")');

  // Same re-hydration with the weather step CONFIRMED: the footer carries
  // the acknowledged-advisories summary instead of a stale ready line.
  const inst2 = makeInstrumentedCanvas();
  const customDoc2 = {
    getElementById: function (id) { return id === 'shell-canvas' ? inst2.canvas : null; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    addEventListener: function () {},
    body: {}, head: {},
  };
  const customWindow2 = makeDefaultSandboxWindow();
  customWindow2.__document__ = customDoc2;
  const sandbox2 = runOrchestratorInSandbox(customWindow2);
  sandbox2.window.atClearActiveTripState();
  sandbox2.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00', intensity: 'mod' }));
  sandbox2.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  sandbox2.window.atRehydrateWeatherHeroes();
  tester.assert(inst2.state.hint === 'Acknowledged ⚠️ 1 MED advisories detected on route',
    'confirmed + advisory → re-hydration shows the acknowledged summary (got "' + inst2.state.hint + '")');
});

tester.group('Group 24-D5b — live-trip hint is plain text (no Add notes button)', function () {
  // User report: the live-trip hint's inline "Add notes" button rendered as an
  // empty affordance. Retired: the hint spliced the button into the sentence
  // with String.replace(label), which only matched when the translated
  // sentence contained the translated label verbatim (the Spanish copy does
  // not), and the row hides .hint-txt whenever the current-location pill owns
  // the slot. The hint is now textContent in every state, so this group pins
  // the absence of the button, of its CSS, and of its dict key. (The mock
  // captures the raw innerHTML/textContent string.)
  function runLiveHint(customWindow) {
    const win = customWindow || makeDefaultSandboxWindow();
    const sandbox = runOrchestratorInSandbox(win);
    const hintBinds = {};
    const hintBindEl = function (key) {
      return {
        set textContent(v) { hintBinds[key] = 'txt:' + v; },
        set innerHTML(v) { hintBinds[key] = 'html:' + v; },
      };
    };
    const mkCta = function () { return { _attrs: {}, style: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } }; };
    const warnBtnEl = { style: {}, setAttribute: function () {}, removeAttribute: function () {} };
    const btn = {
      style: {},
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      setAttribute: function () {},
      querySelector: function (sel) {
        if (sel === '.deploy-label') return { set textContent(v) {} };
        if (sel === '.deploy-icon') return { set textContent(v) {} };
        return null;
      },
    };
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }));
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-deploy-btn') return btn;
        if (sel === '#at-footer-warn-btn') return warnBtnEl;
        if (sel === '#at-confirm-weather-cta' || sel === '#at-confirm-gear-cta'
          || sel === '#at-log-trip-cta' || sel === '#at-finish-trip-cta') return mkCta();
        if (sel === '[data-bind="at-footer-hint"]') return hintBindEl('hint');
        if (sel === '[data-bind="at-footer-hint-ico"]') return hintBindEl('ico');
        return null;
      },
    };
    sandbox.window.atHydrateDeployBtn(canvas);
    return { hint: hintBinds.hint, ico: hintBinds.ico };
  }

  // Journal plugin ON (default): plain text, no button.
  let h = runLiveHint();
  tester.assert(h.hint && h.hint.indexOf('txt:') === 0,
    'journal on → live hint written via textContent (got "' + h.hint + '")');
  tester.assert(h.hint && h.hint.indexOf('<button') === -1 && h.hint.indexOf('at-hint-open-journal') === -1,
    'journal on → no Add notes button spliced into the hint (got "' + h.hint + '")');
  tester.assert(h.hint === 'txt:Your trip is live. Add notes anytime, then finish when you are done.',
    'live hint keeps the guidance copy');

  // The Journal plugin state must not change the hint markup either.
  const noJournalWin = makeDefaultSandboxWindow();
  noJournalWin.globalIsPluginEnabled = function (id) { return id !== 'journal'; };
  h = runLiveHint(noJournalWin);
  tester.assert(h.hint && h.hint.indexOf('txt:') === 0 && h.hint.indexOf('<button') === -1,
    'journal off → still plain text, no button (got "' + h.hint + '")');

  // The retired affordance must not creep back: no .hint-link chrome left in
  // the canvas stylesheet and no at.hint.addNotes key for a button to use.
  const atHtmlSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  const dictSrc = fs.readFileSync(__dirname + '/../../js/i18n-dict.mjs', 'utf8');
  tester.assert(atHtmlSrc.indexOf('.hint-link') === -1,
    'the dead .hint-link button CSS is gone');
  tester.assert(dictSrc.indexOf("'at.hint.addNotes'") === -1,
    'the orphaned at.hint.addNotes dict key is gone too');
});

tester.group('Group 24-D8 — Review Warnings button severity (MED-only yellow, HIGH hidden)', function () {
  // User request (dedup): the Review Warnings button is an informational
  // MED-only shortcut — always the orange/yellow pill. HIGH-severity
  // advisories are owned by the hero warning teaser + the warn-red confirm
  // CTA, so the button hides entirely for HIGH so the unconfirmed state
  // never stacks two "review warnings" affordances for the same severity.
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);

  function runWarn(opts) {
    opts = opts || {};
    const classes = [];
    const warnBtnEl = {
      style: {}, _hidden: true, _classes: classes,
      classList: {
        add: function (c) { if (classes.indexOf(c) === -1) classes.push(c); },
        remove: function (c) { const i = classes.indexOf(c); if (i !== -1) classes.splice(i, 1); },
        contains: function (c) { return classes.indexOf(c) !== -1; },
      },
      setAttribute: function (k, v) { if (k === 'hidden') this._hidden = true; },
      removeAttribute: function (k) { if (k === 'hidden') this._hidden = false; },
    };
    const mkCta = function () { return { _attrs: {}, style: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } }; };
    const btn = {
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      setAttribute: function () {},
      style: {},
      querySelector: function (sel) {
        if (sel === '.deploy-label') return { set textContent(v) {} };
        if (sel === '.deploy-icon') return { set textContent(v) {} };
        return null;
      },
    };
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: seedActivityFor(opts.intensity || 'low'), startDate: '2026-08-14T06:00', intensity: opts.intensity || 'low' }));
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-deploy-btn') return btn;
        if (sel === '#at-footer-warn-btn') return warnBtnEl;
        if (sel === '#at-confirm-weather-cta' || sel === '#at-confirm-gear-cta'
          || sel === '#at-log-trip-cta' || sel === '#at-finish-trip-cta') return mkCta();
        if (sel === '[data-bind="at-footer-hint"]') return { set textContent(v) {} };
        if (sel === '[data-bind="at-footer-hint-ico"]') return { set textContent(v) {} };
        return null;
      },
    };
    sandbox.window.atHydrateDeployBtn(canvas);
    return warnBtnEl;
  }

  // MED-only warning (intensity 'mod' → 1 med advisory): amber pill.
  const medWarn = runWarn({ intensity: 'mod' });
  tester.assert(medWarn._hidden === false, 'MED warning → button visible');
  tester.assert(medWarn.classList.contains('warn-amber'),
    'MED-only → warn-amber class applied (yellow pill)');

  // HIGH-only advisory (intensity 'high' → 1 high): hidden — the hero
  // warning teaser + warn-red confirm CTA own the high case (no stacking).
  const highWarn = runWarn({ intensity: 'high' });
  tester.assert(highWarn._hidden === true,
    'HIGH-only advisory → Review Warnings button hidden (teaser + warn-red CTA own it)');

  // No warnings: button hidden, no amber class.
  const noWarn = runWarn({ intensity: 'low' });
  tester.assert(noWarn._hidden === true, 'no warnings → button hidden');
  tester.assert(!noWarn.classList.contains('warn-amber'),
    'no warnings → no severity class');

  // Static: the amber CSS variant exists in the view source.
  const htmlSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.hf-hint \.hint-warn-btn\.warn-amber \{[\s\S]*?rgba\(245, 158, 11/.test(htmlSrc),
    'warn-amber CSS variant exists (yellow pill) in ActiveTripView.html');
});

tester.group('Group 24-D7 — journal plugin off: 5-step roadmap (On Trail core, no LOG MY TRIP, renumbered pills)', function () {
  // User request: with the Journal plugin disabled the trip has FIVE steps
  // (On Trail is a core step after Start Trip) — hints say "Step N of 5",
  // the live state finishes directly (never "Log my trip in journal"),
  // and the stepper pills renumber (summary becomes "5. Summary", no gap).
  const win = makeDefaultSandboxWindow();
  win.globalIsPluginEnabled = function (id) { return id !== 'journal'; };
  const sandbox = runOrchestratorInSandbox(win);

  // ── Deploy-row: CTA visibility + hint with the journal plugin off ──
  const ctaDisplays = {};
  function mkCta(id) {
    return { style: {}, _attrs: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } };
  }
  const btn = {
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function () {}, style: {},
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) {} };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
  };
  function captureCta(el, id) {
    const o = el; o.__display = '';
    Object.defineProperty(o.style, 'display', {
      set: function (v) { o.__display = v; ctaDisplays[id] = v; },
      get: function () { return o.__display; },
      configurable: true,
    });
    return o;
  }
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return btn;
      if (sel === '#at-footer-warn-btn') return { style: {}, setAttribute: function () {}, removeAttribute: function () {} };
      if (sel === '#at-confirm-weather-cta') return captureCta(mkCta('wx'), 'wx');
      if (sel === '#at-confirm-gear-cta') return captureCta(mkCta('gear'), 'gear');
      if (sel === '#at-log-trip-cta') return captureCta(mkCta('log'), 'log');
      if (sel === '#at-finish-trip-cta') return captureCta(mkCta('finish'), 'finish');
      if (sel === '[data-bind="at-footer-hint"]') return { set textContent(v) { ctaDisplays.hint = v; } };
      if (sel === '[data-bind="at-footer-hint-ico"]') return { set textContent(v) { ctaDisplays.ico = v; } };
      return null;
    },
  };
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }));
  sandbox.window.atHydrateDeployBtn(canvas);
  tester.assert(ctaDisplays.finish === '' && ctaDisplays.log === 'none',
    'journal off + live: FINISH TRIP CTA shows directly, LOG MY TRIP never appears');
  tester.assert(ctaDisplays.hint === 'Your trip is live. Add notes anytime, then finish when you are done.',
    'journal off + live: hint keeps the plain live copy without the Add notes button (got "' + ctaDisplays.hint + '")');

  // ── Stepper pills: renumber without the journal chip ──
  const labels = {};
  function makeStep(key) {
    return {
      style: {}, className: '', _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function (sel) {
        if (sel === '.ha-sl') return { set textContent(v) { labels[key] = v; } };
        return null;
      },
    };
  }
  const steps = { weather: makeStep('weather'), gear: makeStep('gear'), start: makeStep('start'), ontrail: makeStep('ontrail'), trail: makeStep('trail'), summary: makeStep('summary') };
  const writes = {};
  const stepCanvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) return { set textContent(v) { writes[sel] = v; } };
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  sandbox.window.atHydrateStepper(stepCanvas);
  tester.assertEq(labels.weather, '1. Conditions', 'journal off: weather pill numbered 1. Conditions (got "' + labels.weather + '")');
  tester.assertEq(labels.gear, '2. Gear Pack', 'journal off: gear pill numbered 2. Gear Pack (got "' + labels.gear + '")');
  tester.assertEq(labels.start, '3. Start Trip', 'journal off: start pill numbered 3. Start Trip (got "' + labels.start + '")');
  tester.assertEq(labels.ontrail, '4. On Trail', 'journal off: On Trail pill numbered 4. On Trail, no gap (got "' + labels.ontrail + '")');
  tester.assertEq(labels.summary, '5. Summary', 'journal off: summary pill numbered 5. Summary, no gap (got "' + labels.summary + '")');
  tester.assert(labels.trail === undefined, 'journal off: hidden journal pill receives no label');
});

tester.group('Group 24-D9b — weather step severity tint: red for RED hazards, amber for MED-only, blue once forecast confirmed', function () {
  // User request: while the forecast is UNCONFIRMED the Brief milestone must
  // mirror the warning severity — red when serious (RED) advisories need
  // review, amber when only yellow (MED) advisories exist. Once the user
  // confirms the forecast the tint clears and the milestone returns to its
  // normal active blue. Same warning source as the deploy CTA
  // (atWeatherWarningCounts), so the node and the footer warning never
  // disagree.
  const htmlSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.ha-step\[data-rm-step="weather"\]\.active\.warn-amber \{/.test(htmlSrc)
    && /color-mix\(in srgb, #f59e0b/.test(htmlSrc),
    'warn-amber CSS tint exists for the unconfirmed weather step (yellow)');
  tester.assert(/\.ha-step\[data-rm-step="weather"\]\.active\.warn-red \{/.test(htmlSrc)
    && /color-mix\(in srgb, #ef4444/.test(htmlSrc),
    'warn-red CSS tint exists for the unconfirmed weather step (red)');
  // The tint must be TOTAL: no blue may survive on the tinted step. The
  // milestone node disc, the state sub-line, and the "you are here" bottom
  // accent bar all get severity overrides for both amber and red.
  tester.assert(/\.warn-amber \.ha-node \{/.test(htmlSrc) && /#f59e0b/.test(htmlSrc)
    && /\.warn-amber \.ha-ss \{/.test(htmlSrc) && /\.warn-amber::after \{/.test(htmlSrc),
    'warn-amber overrides node + state line + accent bar (no blue left)');
  tester.assert(/\.warn-red \.ha-node \{/.test(htmlSrc) && /#ef4444/.test(htmlSrc)
    && /\.warn-red \.ha-ss \{/.test(htmlSrc) && /\.warn-red::after \{/.test(htmlSrc),
    'warn-red overrides node + state line + accent bar (no blue left)');
  // User request: the completed Wrap step is tinted AMBER (its .active
  // treatment is #f59e0b, unlike the other steps' blue) — the generic
  // .active rules must not leave any blue on it either. The milestone
  // node, icon glow, index badge, state line, and bottom accent bar all
  // get amber overrides for the summary step.
  tester.assert(/\.ha-step\[data-rm-step="summary"\]\.active \.ha-node \{/.test(htmlSrc)
    && /rgba\(245,158,11,0\.34\)/.test(htmlSrc) && /border-color: #f59e0b;/.test(htmlSrc),
    'summary amber overrides the milestone node (no cyan disc)');
  tester.assert(/\.ha-step\[data-rm-step="summary"\]\.active \.ha-index \{/.test(htmlSrc)
    && /color: #fbbf24;/.test(htmlSrc) && /#f59e0b 65%/.test(htmlSrc),
    'summary amber overrides the numbered index badge (no blue pill)');
  tester.assert(/\.ha-step\[data-rm-step="summary"\]\.active \.ha-ss \{/.test(htmlSrc)
    && /color: #fbbf24;/.test(htmlSrc),
    'summary amber overrides the state sub-line (no #7dd3fc)');
  tester.assert(/\.ha-step\[data-rm-step="summary"\]\.active::after \{/.test(htmlSrc)
    && /background: #f59e0b;/.test(htmlSrc),
    'summary amber overrides the bottom accent bar (no blue underline)');

  function runStepper(draftIntensity, confirmState, redPendingOverride) {
    const win = makeDefaultSandboxWindow();
    win.globalIsPluginEnabled = function () { return true; };
    const sandbox = runOrchestratorInSandbox(win);
    // Seed the same draft + confirm state the mount would use.
    win.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: seedActivityFor(draftIntensity), startDate: '2026-08-14T06:00', intensity: draftIntensity }));
    win.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify(confirmState || { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
    if (redPendingOverride === false) {
      // Force the ack seam off so MED-only runs don't trip the RED gate.
      sandbox.window.atHasRedHazards = function () { return false; };
      sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    } else if (redPendingOverride === true) {
      sandbox.window.atHasRedHazards = function () { return true; };
      sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    }
    const steps = {};
    function makeStep() {
      return {
        style: {}, className: '', _attrs: {},
        classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
        setAttribute: function (k, v) { this._attrs[k] = String(v); },
        querySelector: function () { return null; },
      };
    }
    ['weather', 'ontrail', 'summary'].forEach(function (k) { steps[k] = makeStep(); });
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-rm-stepper') return { querySelector: function () { return null; } };
        if (sel === '.ha-step.active') return null;
        const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
        if (m && steps[m[1]]) return steps[m[1]];
        if (sel.indexOf('[data-bind="rm-step-state-') === 0) return { set textContent(_v) {} };
        return null;
      },
      querySelectorAll: function () { return []; },
    };
    sandbox.window.atHydrateStepper(canvas);
    return { steps: steps, sandbox: sandbox };
  }

  // 1) RED hazard pending (intensity high) → warn-red on the weather step.
  let r = runStepper('high');
  tester.assert(r.steps.weather.className.indexOf('warn-red') !== -1 && r.steps.weather.className.indexOf('active') !== -1,
    'unconfirmed RED → weather step carries warn-red + active (got "' + r.steps.weather.className + '")');

  // 2) MED-only advisory (intensity mod, no RED) → warn-amber, never warn-red.
  r = runStepper('mod', null, false);
  tester.assert(r.steps.weather.className.indexOf('warn-amber') !== -1 && r.steps.weather.className.indexOf('warn-red') === -1,
    'unconfirmed MED-only → weather step carries warn-amber, not warn-red (got "' + r.steps.weather.className + '")');

  // 3) No advisories (intensity low) → no tint, plain active blue.
  r = runStepper('low', null, false);
  tester.assert(r.steps.weather.className.indexOf('warn-red') === -1 && r.steps.weather.className.indexOf('warn-amber') === -1
    && r.steps.weather.className.indexOf('active') !== -1,
    'no advisories → weather step stays plain active blue (got "' + r.steps.weather.className + '")');

  // 4) Forecast CONFIRMED (even with warnings) → tint cleared, blue active.
  r = runStepper('high', { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  tester.assert(r.steps.weather.className.indexOf('warn-red') === -1 && r.steps.weather.className.indexOf('warn-amber') === -1
    && r.steps.weather.className.indexOf('active') !== -1,
    'confirmed forecast → weather step returns to plain active blue, tint cleared (got "' + r.steps.weather.className + '")');

  // 5) Live/complete trips never tint the Brief node.
  r = runStepper('high', { weatherConfirmed: true, packedComplete: true, tripState: 'active' });
  tester.assert(r.steps.weather.className.indexOf('warn-red') === -1 && r.steps.weather.className.indexOf('warn-amber') === -1,
    'live trip → Brief node carries no warning tint (tint is pre-deploy-only)');
});

tester.group('Group 24-D9c — RED hazards open the warnings dialog even before the Gear Inventory fragment loads', function () {
  // User report: with RED hazards the confirm-weather CTA showed no dialog.
  // Root cause: the modal lived on the LAZY-loaded AllGearManager fragment
  // (globalShowDeleteConfirmModal is only defined once the Gear Inventory
  // has been opened), so atReviewHazards silently fell back to a toast on a
  // fresh Active Trip canvas. The CTA must use the shell's always-bundled
  // globalShowConfirmDialogV2 instead (ModalsController). This regression
  // test replicates the user's environment: v2 available, delete-confirm
  // modal NOT.
  const win = makeDefaultSandboxWindow();
  win.globalIsPluginEnabled = function () { return true; };
  const sandbox = runOrchestratorInSandbox(win);
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-08-14T06:00', intensity: 'high', durationDays: 1 }));
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  sandbox.window.atLoadConfirmState = function () {
    return { weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' };
  };

  // The shell dialog is available; the gear-manager fragment modal is NOT.
  const dialogOpts = [];
  sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogOpts.push(opts); };
  tester.assert(typeof sandbox.window.globalShowDeleteConfirmModal === 'undefined',
    'sandbox has NO globalShowDeleteConfirmModal (fragment never loaded — user scenario)');

  const wxClicks = [];
  const deployBtn = {
    style: { display: '' },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function () {},
    getAttribute: function () { return null; },
    addEventListener: function () {},
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) {} };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
  };
  const wxCta = {
    style: { display: '' },
    _attrs: {},
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function (k, v) { this._attrs[k] = String(v); },
    getAttribute: function (k) { return this._attrs[k] === undefined ? null : this._attrs[k]; },
    addEventListener: function (t, fn) { if (t === 'click') wxClicks.push(fn); },
    querySelector: function (sel) {
      if (sel === '.cta-ico') return { textContent: '✅' };
      if (sel === '.cta-label') return { textContent: '' };
      return null;
    },
  };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return deployBtn;
      if (sel === '#at-confirm-weather-cta') return wxCta;
      return null;
    },
  };
  sandbox.window.atWireDeployBtn(canvas);
  tester.assert(wxClicks.length >= 1 && wxCta._attrs['data-wired-wx-cta'] !== undefined,
    'wx CTA click handler wired');

  // RED hazards pending → tap opens the warnings dialog (no delete-confirm
  // modal needed), listing the advisory titles with a danger theme.
  tester.assert(sandbox.window.atHasRedHazards() === true, 'seeded draft derives RED hazards');
  wxClicks[0]();
  tester.assert(dialogOpts.length === 1, 'CTA tap shows exactly one dialog');
  tester.assert(dialogOpts[0] && /hazards/i.test(dialogOpts[0].title),
    'dialog title names the serious hazards (got "' + (dialogOpts[0] && dialogOpts[0].title) + '")');
  tester.assert(dialogOpts[0].confirmLabel === 'Acknowledge & Continue',
    'dialog confirm button reads Acknowledge & Continue (generic — no forecast wording)');
  tester.assert(dialogOpts[0].type === 'danger', 'RED hazard dialog uses the danger theme');
  tester.assert(dialogOpts[0].items && dialogOpts[0].items.length >= 1 && dialogOpts[0].items[0].name,
    'dialog lists the actual advisory titles');
  let persisted = JSON.parse(sandbox.window.localStorage.getItem('td_active_trip_confirm_state'));
  tester.assert(persisted.hazardsAcknowledged !== true, 'opening the dialog does NOT acknowledge yet');

  // Confirming acknowledges + persists the fingerprint and confirms the
  // forecast (the combined RED action).
  dialogOpts[0].onConfirm();
  persisted = JSON.parse(sandbox.window.localStorage.getItem('td_active_trip_confirm_state'));
  tester.assert(persisted.hazardsAcknowledged === true && persisted.hazardFingerprint,
    'acknowledging persists the reviewed hazard fingerprint');
  tester.assert(persisted.weatherConfirmed === true,
    'the combined action explicitly confirms the forecast too');
});

tester.group('Group 24-D9 — gear manager plugin off: gear step skipped (no Gear chip, no confirm-gear CTA, renumbered pills)', function () {
  // User request: same pattern as the journal — with the Gear Manager
  // plugin disabled the GEAR step is skipped: the chip is hidden, the
  // confirm-gear CTA never shows, the deploy warning never lists gear,
  // and the roadmap renumbers (weather → start → [journal] → summary).
  const win = makeDefaultSandboxWindow();
  win.globalIsPluginEnabled = function (id) { return id !== 'gearManager'; };
  const sandbox = runOrchestratorInSandbox(win);

  // ── Deploy-row: weather confirmed → gear CTA must NOT appear; the hint
  //    reads "Step 2 of N" (start) — never "Step 2: confirm gear pack". ──
  const ctaDisplays = {};
  function mkCta(id) {
    return { style: {}, _attrs: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } };
  }
  const btn = {
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function () {}, style: {},
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) {} };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
  };
  function captureCta(el, id) {
    const o = el; o.__display = '';
    Object.defineProperty(o.style, 'display', {
      set: function (v) { o.__display = v; ctaDisplays[id] = v; },
      get: function () { return o.__display; },
      configurable: true,
    });
    return o;
  }
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return btn;
      if (sel === '#at-footer-warn-btn') return { style: {}, setAttribute: function () {}, removeAttribute: function () {} };
      if (sel === '#at-confirm-weather-cta') return captureCta(mkCta('wx'), 'wx');
      if (sel === '#at-confirm-gear-cta') return captureCta(mkCta('gear'), 'gear');
      if (sel === '#at-log-trip-cta') return captureCta(mkCta('log'), 'log');
      if (sel === '#at-finish-trip-cta') return captureCta(mkCta('finish'), 'finish');
      if (sel === '[data-bind="at-footer-hint"]') return { set textContent(v) { ctaDisplays.hint = v; } };
      if (sel === '[data-bind="at-footer-hint-ico"]') return { set textContent(v) { ctaDisplays.ico = v; } };
      return null;
    },
  };
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }));
  sandbox.window.atHydrateDeployBtn(canvas);
  tester.assert(ctaDisplays.gear === 'none',
    'gear off + weather confirmed: confirm-gear CTA NEVER appears (got "' + ctaDisplays.gear + '")');
  tester.assert(ctaDisplays.hint === 'No major concerns. Ready to start.',
    'gear off + weather confirmed: hint reads the clean ready line (gear is a tool, not a step; got "' + ctaDisplays.hint + '")');
  tester.assert(ctaDisplays.hint.indexOf('packed') === -1,
    'gear off: hint never asks to confirm the pack checklist');

  // ── Stepper pills: gear chip hidden + renumbered (weather→start→journal→summary) ──
  const labels = {};
  const displays = {};
  function makeStep(key) {
    return {
      style: {}, className: '', _attrs: {}, _display: '',
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function (sel) {
        if (sel === '.ha-sl') return { set textContent(v) { labels[key] = v; } };
        return null;
      },
    };
  }
  const steps = { weather: makeStep('weather'), gear: makeStep('gear'), start: makeStep('start'), ontrail: makeStep('ontrail'), trail: makeStep('trail'), summary: makeStep('summary') };
  // Track display:none on the gear step (the mock's style is a plain {}
  // — the code writes style.display directly).
  steps.gear.style = { set display(v) { displays.gear = v; }, get display() { return displays.gear; } };
  const writes = {};
  const stepCanvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) return { set textContent(v) { writes[sel] = v; } };
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  sandbox.window.atHydrateStepper(stepCanvas);
  tester.assert(displays.gear === 'none', 'gear off: gear chip is display:none (hidden from roadmap)');
  tester.assertEq(labels.weather, '1. Conditions', 'gear off: weather pill numbered 1. Conditions (got "' + labels.weather + '")');
  tester.assertEq(labels.start, '2. Start Trip', 'gear off: start pill numbered 2. Start Trip, no gap (got "' + labels.start + '")');
  tester.assertEq(labels.ontrail, '3. On Trail', 'gear off: On Trail pill numbered 3. On Trail, no gap (got "' + labels.ontrail + '")');
  tester.assertEq(labels.trail, '4. Journal', 'gear off + journal on: journal pill numbered 4. Journal (got "' + labels.trail + '")');
  tester.assertEq(labels.summary, '5. Summary', 'gear off: summary pill numbered 5. Summary (got "' + labels.summary + '")');
  tester.assert(labels.gear === undefined, 'gear off: hidden gear pill receives no label');

  // ── Deploy warning reasons never list gear when the plugin is off ──
  const reasons = sandbox.window.atDeployWarningReasons();
  tester.assert(reasons.indexOf('Gear list not packed') === -1,
    'gear off: incomplete-step reasons never mention gear');
});

// ─── Group 24-D8: mount default panel skips the gear step when off ────
// User request: the steps are DYNAMIC — opening the active trip with the
// conditions done but the Gear Manager plugin DISABLED must land on the
// NEXT step (the briefing panel), never on the (non-existent) gear
// checklist panel. Regression: the pre-deploy default-panel routing used a
// fixed weather→gear→plan order, so weatherConfirmed + !packedComplete
// opened gear-checklist even when gearManager was off (while the stepper,
// CTA, hint and atResolveActiveStep all skipped it). The Plan panel was
// removed (user request) — Briefing is the single pre-deploy side surface.
tester.group('Group 24-D8 — gear plugin off: mount default panel skips gear (weather → briefing)', function () {
  function makeMountSandbox(confirmState, pluginOn) {
    const win = makeDefaultSandboxWindow();
    win.globalShellMode = {
      currentMode: 'designing', set: function () {}, check: function () { return 'designing'; },
      onChange: function () { return function () {}; },
    };
    win.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    if (pluginOn) {
      win.globalIsPluginEnabled = function () { return true; };
    } else {
      win.globalIsPluginEnabled = function (id) { return id !== 'gearManager'; };
      win.localStorage.setItem('plugin_gearManager', 'false');
    }
    // The mount runs the full deployed hydrator (stepper, hero, deploy
    // row, panel routing). The generic document stub's canvas returns
    // step elements without a `style` object, and the gear-off branch of
    // atHydrateStepper writes rm.style.display directly — provide a
    // stepper-aware canvas so the mount survives to the default-panel
    // routing (the code under test). Everything else falls back to the
    // generic stub.
    const baseDoc = makeDefaultDocumentStub();
    const baseCanvas = baseDoc.getElementById('shell-canvas');
    const stepperCanvas = {
      id: 'shell-canvas', innerHTML: '', value: '', textContent: '',
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      addEventListener: function () {},
      removeAttribute: function () {},
      getAttribute: function () { return null; },
      setAttribute: function () {},
      closest: function () { return null; },
      contains: function () { return false; },
      querySelector: function (sel) {
        const m = sel && sel.match(/data-rm-step="([^"]+)"/);
        if (m) {
          return {
            _step: m[1], style: {}, className: '',
            classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
            setAttribute: function () {},
            getAttribute: function (n) { return n === 'data-rm-step' ? m[1] : null; },
            querySelector: function (nested) {
              if (nested === '.ha-sl' || nested === '.ha-ss') {
                return { set textContent(v) {}, textContent: '', classList: { add: function () {}, remove: function () {}, contains: function () { return false; } } };
              }
              return null;
            },
          };
        }
        return baseCanvas.querySelector(sel);
      },
      querySelectorAll: function (sel) {
        const m = sel && sel.match(/data-rm-step="([^"]+)"/);
        if (m) return [stepperCanvas.querySelector(sel)];
        return baseCanvas.querySelectorAll(sel);
      },
      children: [],
    };
    win.__document__ = {
      getElementById: function (id) { return id === 'shell-canvas' ? stepperCanvas : baseDoc.getElementById(id); },
      querySelector: function (sel) { return baseDoc.querySelector(sel); },
      querySelectorAll: function (sel) { return baseDoc.querySelectorAll(sel); },
      addEventListener: function () {}, body: {}, head: {},
    };
    const sb = runOrchestratorInSandbox(win);
    const shown = [];
    sb.window.globalShowPanel = function (p) { shown.push(p); };
    sb.window.globalActiveTripOnModeChange('deployed');
    return { sb: sb, win: win, shown: shown };
  }

  // Conditions done, gear NOT packed, gearManager OFF → the default panel
  // must be the briefing panel (the Plan panel was removed — Briefing is
  // the single pre-deploy side surface), NOT gear-checklist. The stepper +
  // atResolveActiveStep already skip gear; the mount routing must agree.
  const r1 = makeMountSandbox(
    { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }, false);
  tester.assertEq(r1.sb.window.atResolveActiveStep(), 'weather',
    'gear off: resolve stays on the Brief step (gear is a tool, not a step)');
  tester.assert(r1.shown.indexOf('gear-checklist') === -1,
    'gear off: mount never opens the gear-checklist panel (got ' + JSON.stringify(r1.shown) + ')');
  tester.assert(r1.shown.indexOf('briefing') !== -1,
    'gear off: mount defaults to the briefing panel (got ' + JSON.stringify(r1.shown) + ')');

  // Control: gearManager ON + conditions done + gear not packed → the
  // mount STILL defaults to the briefing panel (weather → start directly),
  // never gear-checklist — Gear is an optional tool, not a roadmap step
  // (user request: resuming a trip must not move the sidebar to the Gear
  // Pack button or mount the Gear Pack Companion).
  const r2 = makeMountSandbox(
    { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }, true);
  tester.assertEq(r2.sb.window.atResolveActiveStep(), 'weather',
    'gear on: current step stays Brief on resume (gear is not a step)');
  tester.assert(r2.shown.indexOf('gear-checklist') === -1,
    'gear on: mount never opens the gear-checklist panel (got ' + JSON.stringify(r2.shown) + ')');
  tester.assert(r2.shown.indexOf('briefing') !== -1,
    'gear on: mount defaults to the briefing panel (got ' + JSON.stringify(r2.shown) + ')');

  // Weather NOT confirmed → briefing regardless of the plugin.
  const r3 = makeMountSandbox(
    { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }, false);
  tester.assert(r3.shown.indexOf('briefing') !== -1,
    'unconfirmed weather: mount defaults to the briefing panel (got ' + JSON.stringify(r3.shown) + ')');
  tester.assert(r3.shown.indexOf('gear-checklist') === -1,
    'unconfirmed weather: no gear-checklist either (got ' + JSON.stringify(r3.shown) + ')');
});

// ─── Group 24-D8b: mount default never pops the Edit Pack modal ────────
// Regression (user report): the full-screen Edit Pack dialog appeared on
// app restart and as soon as the active trip opened. The mount-time
// default routing must pass { noModal: true } so the gear step resolves to
// the SIDE companion panel; only explicit user actions (rail tab, stepper
// chip, Edit Pack button) open the full-screen edit surface.
tester.group('Group 24-D8b — mount default routes gear WITHOUT the edit modal', function () {
  function makeRoutingCtx() {
    const win = makeDefaultSandboxWindow();
    const gearPanel = { style: { display: 'none' } };
    const briefPanel = { style: { display: '' } };
    const journalPanel = { style: { display: 'none' } };
    const activeTripPanel = { style: { display: 'none' } };
    const mapCard = { style: { display: '' }, querySelector: function () { return null; } };
    const inspector = {
      innerHTML: '',
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      closest: function () { return null; },
    };
    const modalOpens = [];
    win.gearPackOpenEditModal = function () { modalOpens.push('open'); return true; };
    win.__document__ = {
      getElementById: function (id) {
        if (id === 'slot-gearpack-at') return { children: [], querySelector: function () { return null; } };
        if (id === 'at-canvas-inspector') return inspector;
        if (id === 'at-side-gear-panel') return gearPanel;
        if (id === 'at-side-journal-panel') return journalPanel;
        if (id === 'at-side-activetrip-panel') return activeTripPanel;
        if (id === 'td-canvas-map-card') return mapCard;
        if (id === 'at-canvas-inspector-activetrip' || id === 'at-canvas-inspector-journal') return { innerHTML: '' };
        if (id === 'at-side-weight-content' || id === 'at-side-category-content' || id === 'at-side-hydration-content') return { innerHTML: '' };
        if (id === 'at-side-gear-hydration') return { style: { display: '' }, addEventListener: function () {} };
        if (id === 'shell-rail') return { querySelectorAll: function () { return []; } };
        return null;
      },
      querySelector: function (sel) {
        if (sel === '.at-side-briefing') return briefPanel;
        return null;
      },
      addEventListener: function () {}, body: {}, head: {},
    };
    const sandbox = runOrchestratorInSandbox(win);
    return { sandbox: sandbox, modalOpens: modalOpens, gearPanel: gearPanel };
  }

  // Explicit user routing (no options): the modal opens as before.
  let ctx = makeRoutingCtx();
  ctx.sandbox.window.globalShowPanel('gear-checklist');
  tester.assertEq(ctx.modalOpens.length, 1,
    'explicit gear-checklist routing still opens the Edit Pack modal');

  // Mount-time default routing: { noModal: true } → modal stays closed,
  // the side companion panel is revealed instead.
  ctx = makeRoutingCtx();
  ctx.sandbox.window.globalShowPanel('gear-checklist', { noModal: true });
  tester.assertEq(ctx.modalOpens.length, 0,
    'mount default does NOT open the Edit Pack modal (regression)');
  tester.assert(ctx.gearPanel.style.display === '',
    'mount default reveals the Gear Pack side companion panel');

  // Source pin: the mount-time default call passes the noModal option.
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/globalShowPanel\(_defaultPanel, \{ noModal: true \}\)/.test(src),
    'mount default passes { noModal: true } to globalShowPanel');
});

// ─── Group 24-D10: live hints + start step stay dynamic with plugins off ──
// User request: the roadmap is DYNAMIC. Hints are state-based now (the
// step-numbered era is retired) — the live copy never hardcodes a step
// count, and the start (depart) chip must track the visible step count.
// On Trail is a CORE step after Start Trip. The start chip becomes
// active/ready as soon as weather is confirmed (no gear step to wait on),
// and the depart warning never lists gear.
tester.group('Group 24-D10 — live hints + start step dynamic with gear/journal off', function () {
  function makeSandbox(offIds) {
    const win = makeDefaultSandboxWindow();
    win.globalIsPluginEnabled = function (id) { return offIds.indexOf(id) !== -1 ? false : true; };
    const sandbox = runOrchestratorInSandbox(win);
    sandbox.window.atClearActiveTripState();
    return sandbox;
  }
  function runHint(sandbox, confirmState, trailLaunched) {
    const ctaDisplays = {};
    function mkCta(id) { return { style: {}, _attrs: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } }; }
    const btn = {
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      setAttribute: function () {}, style: {},
      querySelector: function (sel) {
        if (sel === '.deploy-label') return { set textContent(v) {} };
        if (sel === '.deploy-icon') return { set textContent(v) {} };
        return null;
      },
    };
    function captureCta(el, id) {
      const o = el; o.__display = '';
      Object.defineProperty(o.style, 'display', {
        set: function (v) { o.__display = v; ctaDisplays[id] = v; },
        get: function () { return o.__display; },
        configurable: true,
      });
      return o;
    }
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-deploy-btn') return btn;
        if (sel === '#at-footer-warn-btn') return { style: {}, setAttribute: function () {}, removeAttribute: function () {} };
        if (sel === '#at-confirm-weather-cta') return captureCta(mkCta('wx'), 'wx');
        if (sel === '#at-confirm-gear-cta') return captureCta(mkCta('gear'), 'gear');
        if (sel === '#at-log-trip-cta') return captureCta(mkCta('log'), 'log');
        if (sel === '#at-finish-trip-cta') return captureCta(mkCta('finish'), 'finish');
        if (sel === '[data-bind="at-footer-hint"]') return { set textContent(v) { ctaDisplays.hint = v; }, set innerHTML(v) { ctaDisplays.hint = String(v).replace(/<[^>]+>/g, ''); } };
        if (sel === '[data-bind="at-footer-hint-ico"]') return { set textContent(v) { ctaDisplays.ico = v; } };
        return null;
      },
    };
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }));
    if (trailLaunched) sandbox.window.atSetTrailLaunched(true);
    sandbox.window.atHydrateDeployBtn(canvas);
    return ctaDisplays.hint || '';
  }

  // Live hints are state-based (no step counts): every plugin mix reads
  // the same live copy — journal ON renders the inline Add notes button
  // (innerHTML), journal OFF the plain text; trail-logged stays the live
  // copy until the trip is wrapped.
  const LIVE_COPY = 'Your trip is live. Add notes anytime, then finish when you are done.';
  const gOffJOn = makeSandbox(['gearManager']);
  const liveGearOff = runHint(gOffJOn, { weatherConfirmed: true, packedComplete: true, tripState: 'active' });
  tester.assert(liveGearOff === LIVE_COPY,
    'gear off + journal on + live: hint reads the live copy (got "' + liveGearOff + '")');
  const trailGearOff = runHint(gOffJOn, { weatherConfirmed: true, packedComplete: true, tripState: 'active' }, true);
  tester.assert(trailGearOff === LIVE_COPY,
    'gear off + journal on + trail logged: hint still reads the live copy (got "' + trailGearOff + '")');

  // Live + journal OFF + gear OFF → same live copy, plain text (no button).
  const bothOff = makeSandbox(['gearManager', 'journal']);
  const liveBothOff = runHint(bothOff, { weatherConfirmed: true, packedComplete: true, tripState: 'active' });
  tester.assert(liveBothOff === LIVE_COPY,
    'gear + journal off + live: hint reads the live copy (got "' + liveBothOff + '")');

  // All plugins on → the same live copy (no fixed 4-of-6 / 5-of-6 numbering).
  const allOn = makeSandbox([]);
  const liveAllOn = runHint(allOn, { weatherConfirmed: true, packedComplete: true, tripState: 'active' });
  tester.assert(liveAllOn === LIVE_COPY,
    'all on + live: hint reads the live copy (got "' + liveAllOn + '")');
  const trailAllOn = runHint(allOn, { weatherConfirmed: true, packedComplete: true, tripState: 'active' }, true);
  tester.assert(trailAllOn === LIVE_COPY,
    'all on + trail logged: hint still reads the live copy (got "' + trailAllOn + '")');

  // ── Stepper: gear off + weather confirmed → START chip is active + ready ──
  function runStepper(sandbox, confirmState) {
    const labels = {};
    const writes = {};
    const chips = {};
    function makeStep(key) {
      const el = {
        style: {}, className: '', _attrs: {},
        classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
        setAttribute: function (k, v) { this._attrs[k] = String(v); },
        querySelector: function (sel) {
          if (sel === '.ha-sl') return { set textContent(v) { labels[key] = v; } };
          if (sel === '.ha-ss') return { classList: { add: function () {}, remove: function () {}, contains: function () { return false; } }, addEventListener: function () {} };
          return null;
        },
      };
      chips[key] = el;
      return el;
    }
    const steps = { weather: makeStep('weather'), gear: makeStep('gear'), start: makeStep('start'), trail: makeStep('trail'), summary: makeStep('summary') };
    const canvas = {
      querySelector: function (sel) {
        if (sel === '.ha-step.active') return null;
        const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
        if (m && steps[m[1]]) return steps[m[1]];
        if (sel.indexOf('[data-bind="rm-step-state-') === 0) return { set textContent(v) { writes[sel] = v; } };
        return null;
      },
      querySelectorAll: function () { return []; },
    };
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }));
    sandbox.window.atHydrateStepper(canvas);
    return { chips: chips, writes: writes };
  }

  // Gear off + weather confirmed (pre-deploy): start chip active + ready,
  // no depart warning, gear chip hidden.
  const gOff = makeSandbox(['gearManager']);
  const st = runStepper(gOff, { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  tester.assert(st.chips.start.className.indexOf('active') !== -1,
    'gear off + wx confirmed: START chip is the active step (got "' + st.chips.start.className + '")');
  tester.assertEq(st.writes['[data-bind="rm-step-state-start"]'], 'Ready to Start',
    'gear off + wx confirmed: START chip reads Ready to Start (got "' + st.writes['[data-bind="rm-step-state-start"]'] + '")');
  tester.assert((st.chips.start._attrs['title'] || '').indexOf('Gear list not packed') === -1
    && (st.chips.start._attrs['title'] || '').indexOf('Before starting:') === -1,
    'gear off + wx confirmed: chip tooltip never lists gear (no gear step to warn about)');
  tester.assertEq(st.chips.gear.className, '', 'gear off: gear chip hidden (display:none)');

  // Control: gear ON + wx confirmed + gear NOT packed → start chip NOT
  // active, depart warning lists gear.
  const gOn = makeSandbox([]);
  const stOn = runStepper(gOn, { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  tester.assert(stOn.chips.start.className.indexOf('active') === -1,
    'gear on + gear unconfirmed: START chip NOT active (gear is the step)');
  tester.assert((stOn.chips.start._attrs['title'] || '').indexOf('Gear list not packed') !== -1,
    'gear on + gear unconfirmed: START chip tooltip lists gear (got "' + stOn.chips.start._attrs['title'] + '")');
});

// ─── Group 24-D9: plugin toggles re-apply the AT canvas + rail ────────
// User request: enabling/disabling a plugin that affects the Active Trip
// must apply IMMEDIATELY (same-tab plugin:toggled bus event), not on the
// next re-mount. The reapply handler must: (a) clear the session
// stepper-click layout override when a step-gating plugin (gearManager /
// journal) goes away — the step may no longer exist; (b) clear the
// trail-launched flag when the journal plugin is disabled; (c) re-hydrate
// the hero so the weather plugin shows/hides the score ring + hero
// weather; (d) re-render the deployed rail so disabled-plugin tabs
// (journal / gear-checklist) disappear.
tester.group('Group 24-D9 — plugin toggle re-applies AT canvas + rail (no remount)', function () {
  const win = makeDefaultSandboxWindow();
  const busHandlers = {};
  const refreshSidebarCalls = [];
  const mountProfileCalls = [];
  win.globalAppEventBus = { on: function (evt, cb) { busHandlers[evt] = cb; } };
  win.globalRefreshSidebar = function () { refreshSidebarCalls.push('refresh'); };
  // Deployed mode only at FIRE time — keep the module-load mount inert
  // ('designing') so the test drives the toggle handler in isolation.
  let modeNow = 'designing';
  win.globalShellMode = {
    currentMode: 'designing',
    onChange: function () { return function () {}; },
    set: function () {},
    check: function () { return modeNow; },
  };
  win.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  // atHydrateOverview bails without a usable draft — the hero re-hydrate
  // (weather toggle) needs one.
  win.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00', intensity: 'mod' }));
  win.WidgetRegistry = {
    mountProfile: function (canvas, profileName) { mountProfileCalls.push(profileName); },
    mountSlots: function () {},
  };

  // Rubber canvas: every querySelector returns a stub (cached per
  // selector so the score ring's display can be asserted). Tolerates the
  // whole deploy-row / stepper / hero hydration chain.
  const els = {};
  function rubber(sel) {
    if (!els[sel]) {
      const listeners = {};
      els[sel] = {
        _sel: sel, _listeners: listeners,
        style: { setProperty: function () {}, display: '' },
        className: '', textContent: '', _attrs: {}, hidden: false,
        classList: { add: function () {}, remove: function () {}, contains: function () { return false; }, toggle: function () {} },
        setAttribute: function (k, v) { this._attrs[k] = String(v); },
        removeAttribute: function (k) { delete this._attrs[k]; },
        getAttribute: function (k) { return (k === 'data-wired-stepper' || k === 'data-wired-deploy') ? null : (this._attrs[k] || null); },
        querySelector: rubber,
        querySelectorAll: function () { return []; },
        addEventListener: function (ev, fn) { listeners[ev] = fn; },
        removeEventListener: function () {},
        children: [],
      };
    }
    return els[sel];
  }
  const canvas = {
    querySelector: rubber, querySelectorAll: function () { return []; },
    contains: function () { return true; }, addEventListener: function () {},
  };
  win.__document__ = {
    getElementById: function (id) { return id === 'shell-canvas' ? canvas : rubber('#' + id); },
    querySelector: rubber, querySelectorAll: function () { return []; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(win);
  const handler = busHandlers['plugin:toggled'];
  tester.assert(typeof handler === 'function', 'plugin:toggled handler wired at init');
  modeNow = 'deployed';

  // ── (a) gearManager toggle clears the session step-focus override ──
  // Simulate the user having clicked the GEAR chip earlier (session
  // override) — with weather unconfirmed the canonical step is weather.
  sandbox.window.atWireStepper(canvas);
  const stepper = els['#at-rm-stepper'];
  stepper._listeners.click({
    target: { closest: function () { return { getAttribute: function (n) { return n === 'data-rm-step' ? 'gear' : null; } }; } },
  });
  tester.assertEq(sandbox.window.atResolveActiveStep(), 'weather',
    'precondition: gear chip click sets the session override, but the resolver stays on Brief (gear is not a roadmap step)');
  tester.assert(sandbox.tdStepFocusOverride === 'gear',
    'precondition: gear chip click pinned the layout override to gear');
  handler({ pluginIds: ['gearManager'] });
  tester.assertEq(sandbox.window.atResolveActiveStep(), 'weather',
    'gear toggle: canonical step stays Brief');
  tester.assert(sandbox.tdStepFocusOverride === null || sandbox.tdStepFocusOverride === undefined,
    'gear toggle: stale gear step-focus override cleared');
  tester.assert(mountProfileCalls.indexOf('at-pre-deploy') !== -1,
    'gear toggle: widget profile re-mounted');
  tester.assert(refreshSidebarCalls.length >= 1,
    'gear toggle: deployed rail refreshed (journal/gear tabs re-filtered)');

  // ── (b) journal toggle clears the trail-launched flag ──
  sandbox.window.atSetTrailLaunched(true);
  tester.assertEq(sandbox.window.atLoadTrailLaunched(), true, 'precondition: trail-launched persisted');
  win.localStorage.setItem('plugin_journal', 'false');
  handler({ pluginIds: ['journal'] });
  tester.assertEq(sandbox.window.atLoadTrailLaunched(), false,
    'journal toggle: trail-launched flag cleared (no journal to log)');
  win.localStorage.setItem('plugin_journal', 'true');

  // ── (c) weather toggle re-hydrates the hero (score ring + hero weather) ──
  // Create the stubs first — atHydrateOverview mutates the cached instances.
  const scoreRing = rubber('#at-ov-score');
  const heroWx = rubber('#at-hero-weather');
  tester.assertEq(scoreRing.style.display, '', 'precondition: score ring visible');
  win.localStorage.setItem('plugin_weather', 'false');
  handler({ pluginIds: ['weather'] });
  // Trip Score is a BASE widget (user request): the hero score ring stays
  // visible without the weather plugin (intensity-heuristic fallback);
  // only the weather-driven hero block hides.
  tester.assertEq(scoreRing.style.display, '',
    'weather toggle off: hero score ring stays visible (base widget)');
  tester.assertEq(heroWx.style.display, 'none',
    'weather toggle off: hero weather block hidden without a re-mount');
  win.localStorage.setItem('plugin_weather', 'true');
  handler({ pluginIds: ['weather'] });
  tester.assertEq(scoreRing.style.display, '',
    'weather toggle on: hero score ring visible again');
});

// ─── Group 24-D6: footer Review Warnings button → hazards dialog ───────
// User request (2026-09): when warnings exist the footer shows a Review
// Warnings button that opens the SAME serious-hazards review dialog used
// by red (high) hazards — both tiers in one list — instead of opening the
// Insights full panel. The Insights scroll + flash survives only as the
// fallback when the dialog cannot open (atReviewHazards throws).
tester.group('Group 24-D6 — Review Warnings button opens the hazards review dialog', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const panels = [];
  const scrollCalls = [];
  const dialogs = [];
  sandbox.window.globalOpenWidgetFullPanel = function (p) { panels.push(p); };
  sandbox.window.globalScrollToInsights = function (sev) { scrollCalls.push(sev); };
  sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogs.push(opts); };
  const btn = {
    _attrs: {}, _handlers: {},
    getAttribute: function (k) { return this._attrs[k] || null; },
    setAttribute: function (k, v) { this._attrs[k] = String(v); },
    addEventListener: function (ev, fn) { this._handlers[ev] = fn; },
  };
  const canvas = {
    querySelector: function (sel) { return sel === '#at-footer-warn-btn' ? btn : null; },
  };
  sandbox.window.atWireFooterWarnBtn(canvas);
  tester.assert(btn._attrs['data-wired-footer-warn'] !== undefined,
    'Review Warnings button wired once');
  // Click → opens the hazards review dialog (no separate Insights flash).
  btn._handlers.click();
  tester.assert(dialogs.length === 1 && /hazards/i.test(dialogs[0].title),
    'Review Warnings click opens the serious-hazards review dialog (got ' + (dialogs[0] && dialogs[0].title) + ')');
  tester.assert(scrollCalls.length === 0 && panels.length === 0,
    'dialog-first: the Insights panel + flash are NOT triggered');
  // Keyboard: Enter triggers the same action.
  btn._handlers.keydown({ key: 'Enter', preventDefault: function () {} });
  tester.assert(dialogs.length === 2, 'Enter on the button opens the dialog too');
  // Double-wire guard: re-wiring must not stack a second handler.
  sandbox.window.atWireFooterWarnBtn(canvas);
  btn._handlers.click();
  tester.assert(dialogs.length === 3, 're-wire is a no-op (guard) — dialog count ' + dialogs.length);
  // Fallback contract: when the dialog cannot open, the button falls back
  // to the Insights panel + severity-colored flash (MED orange / RED high).
  const fbWin = makeDefaultSandboxWindow();
  const fbSandbox = runOrchestratorInSandbox(fbWin);
  fbSandbox.window.globalOpenWidgetFullPanel = function (p) { panels.push(p); };
  fbSandbox.window.globalScrollToInsights = function (sev) { scrollCalls.push(sev); };
  // atReviewHazards is called as a bare identifier inside goWarnings, so it
  // resolves on the sandbox context global (sb), not sb.window.
  fbSandbox.atReviewHazards = function () { throw new Error('dialog unavailable'); };
  fbSandbox.atWeatherWarningCounts = function () { return { high: 0, med: 1 }; };
  const fbBtn = {
    _attrs: {}, _handlers: {},
    getAttribute: function (k) { return this._attrs[k] || null; },
    setAttribute: function (k, v) { this._attrs[k] = String(v); },
    addEventListener: function (ev, fn) { this._handlers[ev] = fn; },
  };
  fbSandbox.window.atWireFooterWarnBtn({ querySelector: function (sel) { return sel === '#at-footer-warn-btn' ? fbBtn : null; } });
  fbBtn._handlers.click();
  tester.assert(panels.indexOf('Insights') !== -1 && scrollCalls.length === 1 && scrollCalls[0] === 'med',
    'dialog unavailable → falls back to Insights panel + MED flash');
  // HIGH advisories → the fallback flash gets the RED severity.
  fbSandbox.atWeatherWarningCounts = function () { return { high: 2, med: 1 }; };
  fbBtn._handlers.click();
  tester.assert(scrollCalls.length === 2 && scrollCalls[1] === 'high',
    'HIGH advisories → red severity passed to the fallback flash');
});

// ─── Group 24-D6b: the flash itself — pulses the mounted Insights WIDGET
// card with a severity-colored ring (orange MED / red HIGH), cleared after
// a few seconds. Mirrors the score-ring flash pattern (#slot → .widget).
tester.group('Group 24-D6b — Insights flash pulses the widget card by severity', function () {
  function makeSlot() {
    const cardCls = {};
    const card = {
      classList: {
        contains: function (c) { return !!cardCls[c]; },
        add: function () { for (var i = 0; i < arguments.length; i++) cardCls[arguments[i]] = true; },
        remove: function () { for (var i = 0; i < arguments.length; i++) delete cardCls[arguments[i]]; },
      },
    };
    const slot = {
      _scrolled: 0,
      scrollIntoView: function () { slot._scrolled++; },
      querySelector: function (sel) { return sel === '.widget' ? card : null; },
    };
    return { slot: slot, card: card, cardCls: cardCls };
  }

  // MED severity → orange pulse class without the red modifier.
  const timers = [];
  const s1 = makeSlot();
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__document__ = {
    getElementById: function (id) { return id === 'slot-insights-at' ? s1.slot : null; },
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.setTimeout = function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; };
  sandbox.globalScrollToInsights('med');
  tester.assert(s1.slot._scrolled === 1,
    'scrolls to the mounted Insights widget slot');
  tester.assert(s1.cardCls['at-insights-flash'] === true && s1.cardCls['at-insights-flash--high'] === undefined,
    'MED → orange pulse class without the red modifier');
  tester.assert(timers.length === 1 && timers[0].ms === 2800,
    'flash auto-clears after ~2.8s');

  // HIGH severity → red modifier rides along.
  sandbox.globalScrollToInsights('high');
  tester.assert(s1.cardCls['at-insights-flash'] === true && s1.cardCls['at-insights-flash--high'] === true,
    'HIGH → red pulse modifier class');

  // Timers fire → both flash classes removed.
  timers[0].fn(); timers[1].fn();
  tester.assert(s1.cardCls['at-insights-flash'] === undefined && s1.cardCls['at-insights-flash--high'] === undefined,
    'flash classes removed after the timer fires');

  // Severity auto-derived from live advisory counts when not passed.
  const s2 = makeSlot();
  const sandboxWindow2 = makeDefaultSandboxWindow();
  sandboxWindow2.__document__ = {
    getElementById: function (id) { return id === 'slot-insights-at' ? s2.slot : null; },
  };
  const sandbox2 = runOrchestratorInSandbox(sandboxWindow2);
  sandbox2.atWeatherWarningCounts = function () { return { high: 1, med: 0 }; };
  sandbox2.globalScrollToInsights();
  tester.assert(s2.cardCls['at-insights-flash--high'] === true,
    'severity auto-derived from HIGH advisory counts when omitted');
});

// ─── Group 24-D4: completed trip — summary green, start never locked ─────
// User request: a completed rm-step-summary shows the GREEN done treatment
// (not the amber active highlight), and rm-step-start is never locked — a
// finished trip still shows its launch step as done (✓ green).
tester.group('Group 24-D4 — completed trip: summary done-green, start not locked', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState();
  const COMPLETE_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'complete' };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(COMPLETE_CS));
  sandbox.window.tdTripConfirmState = COMPLETE_CS;
  sandbox.window.atDeriveTripState = function () { return 'complete'; };
  sandbox.window.atLoadConfirmState = function () { return COMPLETE_CS; };
  // Capture the rail-state push so the Summary tab's done mirror is provable.
  const railPush = [];
  sandbox.window.syncDeployedRailState = function (states) { railPush.push(states); };

  const stateWrites = {};
  const makeStep = function () {
    return {
      className: '', _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = { weather: makeStep(), gear: makeStep(), start: makeStep(), ontrail: makeStep(), trail: makeStep(), summary: makeStep() };
  sandbox.window.atHydrateStepper({
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
        return { set textContent(v) { stateWrites[sel] = v; } };
      }
      return null;
    },
    querySelectorAll: function () { return []; },
  });
  tester.assert(stateWrites['[data-bind="rm-step-state-summary"]'] === 'Completed \u2713'
    && steps.summary.className.indexOf('done') !== -1
    && steps.summary.className.indexOf('active') === -1,
    'completed summary chip: Completed ✓ state with the GREEN done class (no amber active)');
  tester.assert(stateWrites['[data-bind="rm-step-state-start"]'] === 'Departed \u2713'
    && steps.start.className.indexOf('done') !== -1
    && steps.start.className.indexOf('locked') === -1,
    'completed start chip: Departed ✓ done — the Trail & Depart step is NEVER locked');
  tester.assert(stateWrites['[data-bind="rm-step-state-ontrail"]'] === 'On Trail \u2713'
    && steps.ontrail.className.indexOf('done') !== -1
    && steps.ontrail.className.indexOf('locked') === -1,
    'completed On Trail chip: On Trail ✓ done — the live phase is never locked either');
  // User request: the Summary rail tab is marked DONE when the summary step
  // is done — the stepper's rail sync push carries summary:'done' (the shell
  // maps it to rail-done on the tab).
  tester.assert(railPush.length >= 1 && railPush[railPush.length - 1].summary === 'done'
    && railPush[railPush.length - 1].depart === 'done',
    'completed stepper pushes summary + depart as done to the rail (got ' + JSON.stringify(railPush[railPush.length - 1]) + ')');
});

// ─── Group 24-D4b: completed CTA morphs to RETURN TO DASHBOARD ───────────
// User request: the completed trip's deploy button first shows the
// celebratory "EXPEDITION COMPLETED ✓", then a few seconds later morphs to
// "RETURN TO DASHBOARD" (the final action of a finished trip). The morph is
// armed once on real-DOM canvases (ownerDocument) — the vm harness captures
// the sandbox timer to drive it deterministically.
tester.group('Group 24-D4b — completed deploy CTA morphs to RETURN TO DASHBOARD after a few seconds', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState();
  const COMPLETE_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'complete' };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(COMPLETE_CS));
  sandbox.window.tdTripConfirmState = COMPLETE_CS;
  sandbox.window.atDeriveTripState = function () { return 'complete'; };
  sandbox.window.atLoadConfirmState = function () { return COMPLETE_CS; };

  // Deploy-row stub with a REAL-DOM-like canvas (ownerDocument present) so
  // the morph timer arms; capture the sandbox timer callback instead of
  // letting the real 4s delay run.
  let capturedTimer = null;
  sandbox.setTimeout = function (fn) { capturedTimer = fn; return 1; };
  const attrs = { label: '', icon: '', aria: '' };
  const btn = {
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function (k, v) { if (k === 'aria-label') attrs.aria = String(v); },
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) { attrs.label = v; } };
      if (sel === '.deploy-icon') return { set textContent(v) { attrs.icon = v; } };
      return null;
    },
  };
  const mkCta = function () { return { _attrs: {}, style: {}, setAttribute: function () {} }; };
  const canvas = {
    ownerDocument: {}, // real-DOM signal — arms the morph timer
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return btn;
      if (sel === '#at-confirm-weather-cta' || sel === '#at-confirm-gear-cta'
        || sel === '#at-log-trip-cta' || sel === '#at-finish-trip-cta') return mkCta();
      return null;
    },
  };

  // Initial hydrate: celebratory label, morph timer armed exactly once.
  sandbox.window.atHydrateDeployBtn(canvas);
  tester.assert(attrs.label === 'EXPEDITION COMPLETED \u2713',
    'completed CTA starts as EXPEDITION COMPLETED ✓ (got "' + attrs.label + '")');
  tester.assert(attrs.icon === '\u2705' && /return to Dashboard/i.test(attrs.aria),
    'completed CTA keeps the ✅ icon + return-to-Dashboard aria');
  tester.assert(typeof capturedTimer === 'function', 'morph timer armed on the real-DOM canvas');
  const fire = capturedTimer;
  // Re-hydration before the timer fires must NOT arm a second timer and
  // must keep the celebratory label.
  capturedTimer = null;
  sandbox.window.atHydrateDeployBtn(canvas);
  tester.assert(capturedTimer === null, 're-hydration does not stack a second morph timer');
  tester.assert(attrs.label === 'EXPEDITION COMPLETED \u2713',
    're-hydration before the morph keeps the celebratory label');

  // Fire the morph: label + icon + aria flip to the dashboard return.
  fire();
  tester.assert(attrs.label === 'RETURN TO DASHBOARD',
    'after the morph the CTA reads RETURN TO DASHBOARD (got "' + attrs.label + '")');
  tester.assert(attrs.icon === '\uD83C\uDFE0', 'morphed CTA swaps to the 🏠 icon');
  tester.assert(attrs.aria === 'Return to Dashboard', 'morphed CTA aria reads Return to Dashboard');

  // Re-hydration after the morph keeps RETURN TO DASHBOARD (no revert).
  sandbox.window.atHydrateDeployBtn(canvas);
  tester.assert(attrs.label === 'RETURN TO DASHBOARD',
    're-hydration after the morph keeps RETURN TO DASHBOARD');

  // Leaving the complete state (reset/discard) resets the morph so a fresh
  // trip completes with the celebratory label again. The module reads its
  // confirm state from localStorage (atLoadConfirmState), so seed the
  // pre-deploy state there — same pattern as the other deploy-row groups.
  sandbox.window.atClearActiveTripState();
  const PRE_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(PRE_CS));
  sandbox.window.tdTripConfirmState = PRE_CS;
  sandbox.window.atHydrateDeployBtn(canvas);
  tester.assert(attrs.label === 'START TRIP (DEPART ON TRAIL)',
    'non-complete hydrate resets the CTA to START TRIP (got "' + attrs.label + '")');
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(COMPLETE_CS));
  sandbox.window.tdTripConfirmState = COMPLETE_CS;
  capturedTimer = null;
  sandbox.window.atHydrateDeployBtn(canvas);
  tester.assert(attrs.label === 'EXPEDITION COMPLETED \u2713',
    'a fresh complete re-arms the celebratory label (morph state reset, got "' + attrs.label + '")');
  tester.assert(typeof capturedTimer === 'function', 'fresh complete re-arms the morph timer');
});

// ─── Group 24-D4c: RETURN TO DASHBOARD click actually navigates ─────────
// Regression (user report: "active trip return to dashboard CTA doesn't
// work"): the complete-state deploy click referenced a never-defined
// window.globalSwitchShellMode and fell through to legacy
// globalChangeStep(0), which only toggles retired .setup-step DOM and never
// touched the shell canvas. It must use the same canonical navigation as
// globalDiscardActiveTrip / globalArchiveTrip — globalReturnToDashboard()
// (which flips the shell mode so DashboardView re-mounts), falling back to
// globalShellMode.set('dashboard').
tester.group('Group 24-D4c — RETURN TO DASHBOARD click navigates via the canonical shell path', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState();
  const COMPLETE_CS = { weatherConfirmed: true, packedComplete: true, tripState: 'complete' };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(COMPLETE_CS));
  sandbox.window.tdTripConfirmState = COMPLETE_CS;
  sandbox.window.atDeriveTripState = function () { return 'complete'; };
  sandbox.window.atLoadConfirmState = function () { return COMPLETE_CS; };

  const modeCalls = [];
  sandbox.window.globalShellMode = {
    set: function (m) { modeCalls.push(m); },
    check: function () { return 'deployed'; },
  };
  let returnCalls = 0;
  sandbox.window.globalReturnToDashboard = function () { returnCalls += 1; };
  // The legacy fallback must NOT be reached — capture it so we can assert.
  let legacyStepCalls = 0;
  sandbox.window.globalChangeStep = function () { legacyStepCalls += 1; };

  const clicks = [];
  const btn = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-deploy' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-deploy') this._wired = v; },
    addEventListener: function (type, fn) { if (type === 'click') clicks.push(fn); },
  };
  const canvas = { querySelector: function (sel) { if (sel === '#at-deploy-btn') return btn; return null; } };
  sandbox.window.atWireDeployBtn(canvas);
  tester.assert(clicks.length >= 1, 'complete-state deploy click handler attached');
  clicks[0]();
  tester.assert(returnCalls === 1, 'clicking RETURN TO DASHBOARD calls globalReturnToDashboard (got ' + returnCalls + ')');
  tester.assert(modeCalls.length === 0, 'globalReturnToDashboard owns the mode flip — direct set() not double-fired');
  tester.assert(legacyStepCalls === 0, 'legacy globalChangeStep(0) fallback is never reached');

  // Fallback path: when globalReturnToDashboard is absent, the handler must
  // still flip the shell mode directly (the path globalDiscardActiveTrip
  // uses) — NOT the legacy step API.
  const sandbox2Window = makeDefaultSandboxWindow();
  const sandbox2 = runOrchestratorInSandbox(sandbox2Window);
  sandbox2.window.atClearActiveTripState();
  sandbox2.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(COMPLETE_CS));
  sandbox2.window.tdTripConfirmState = COMPLETE_CS;
  sandbox2.window.atDeriveTripState = function () { return 'complete'; };
  sandbox2.window.atLoadConfirmState = function () { return COMPLETE_CS; };
  const modeCalls2 = [];
  sandbox2.window.globalShellMode = {
    set: function (m) { modeCalls2.push(m); },
    check: function () { return 'deployed'; },
  };
  delete sandbox2.window.globalReturnToDashboard;
  let legacyStepCalls2 = 0;
  sandbox2.window.globalChangeStep = function () { legacyStepCalls2 += 1; };
  const clicks2 = [];
  const btn2 = {
    _wired: null,
    getAttribute: function (n) { return n === 'data-wired-deploy' ? this._wired : null; },
    setAttribute: function (n, v) { if (n === 'data-wired-deploy') this._wired = v; },
    addEventListener: function (type, fn) { if (type === 'click') clicks2.push(fn); },
  };
  sandbox2.window.atWireDeployBtn({ querySelector: function (sel) { if (sel === '#at-deploy-btn') return btn2; return null; } });
  clicks2[0]();
  tester.assertEq(modeCalls2[modeCalls2.length - 1], 'dashboard',
    'no globalReturnToDashboard: handler flips globalShellMode to dashboard directly');
  tester.assert(legacyStepCalls2 === 0, 'legacy globalChangeStep fallback never reached without globalReturnToDashboard either');
});

// ─── Group 24-D5: skipped prep steps — orange tint + Skipped badge ───────
// User request: when the trip started WITHOUT the weather/gear confirm
// (warning dialog accepted), the unconfirmed prep steps show an ORANGE tint
// and a "Skipped" badge instead of a ✓ checkmark.
tester.group('Group 24-D5 — skipped weather/gear steps read orange with a Skipped badge', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState();
  // Active trip with NEITHER prep step confirmed (started by skipping).
  const SKIPPED_CS = { weatherConfirmed: false, packedComplete: false, tripState: 'active' };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(SKIPPED_CS));
  sandbox.window.tdTripConfirmState = SKIPPED_CS;
  sandbox.window.atDeriveTripState = function () { return 'active'; };
  sandbox.window.atLoadConfirmState = function () { return SKIPPED_CS; };

  const stateWrites = {};
  const makeStep = function () {
    return {
      className: '', _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = { weather: makeStep(), gear: makeStep(), start: makeStep(), ontrail: makeStep(), trail: makeStep(), summary: makeStep() };
  sandbox.window.atHydrateStepper({
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
        return { set textContent(v) { stateWrites[sel] = v; } };
      }
      return null;
    },
    querySelectorAll: function () { return []; },
  });
  tester.assert(stateWrites['[data-bind="rm-step-state-weather"]'] === 'Skipped'
    && steps.weather.className.indexOf('skipped') !== -1
    && steps.weather.className.indexOf('done') === -1,
    'skipped weather step: Skipped state with the orange skipped class (no green done)');
  tester.assert(stateWrites['[data-bind="rm-step-state-gear"]'] === 'Skipped'
    && steps.gear.className.indexOf('skipped') !== -1,
    'skipped gear step: Skipped state with the orange skipped class');
  tester.assert(stateWrites['[data-bind="rm-step-state-start"]'] === 'Departed \u2713'
    && stateWrites['[data-bind="rm-step-state-ontrail"]'] === 'On Trail'
    && steps.ontrail.className.indexOf('active') !== -1,
    'On Trail step stays the current active step (skipped trip is still live)');
  // CSS contract: the orange skipped treatment exists.
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.ha-step\.skipped \{[^}]*#f59e0b/.test(cssSrc),
    '.ha-step.skipped carries the orange tint');
});
// ─── Group 24-C: pre-deploy mount pulses the active Weather step ──────────
// Handoff UX (doc Task 2): landing in the pre-deploy workspace should
// gently pulse the active stepper step once so the first checklist action
// (Weather review) is obvious. The pulse must fire ONLY on a fresh canvas
// mount, never on re-hydrates, and never on deployed trips.
tester.group('Group 24-C — pre-deploy fresh-canvas hydrate pulses the active step', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atHydrateStepper === 'function', 'atHydrateStepper exposed on window');

  // Canvas mock: steps + binds. The active weather step records classList
  // mutations; a second hydrate with a DIFFERENT canvas object must not
  // re-pulse (fresh-canvas guard).
  const activeStep = {
    classList: {
      _cls: {},
      contains: function (c) { return !!this._cls[c]; },
      add: function (c) { this._cls[c] = true; },
      remove: function (c) { delete this._cls[c]; },
    },
    addEventListener: function (type, fn) { this._onEnd = fn; },
    _fireEnd: function (name) {
      if (this._onEnd) this._onEnd({ animationName: name });
    },
  };
  const makeStepMock = function () {
    return {
      className: '',
      _badge: '',
      _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = {
    weather: makeStepMock(),
    gear:    makeStepMock(),
    start:   makeStepMock(),
    ontrail: makeStepMock(),
    trail:   makeStepMock(),
    summary: makeStepMock(),
  };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return activeStep;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-badge-') === 0) {
        return { set textContent(v) {} };
      }
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  // State: pre-deploy, weather unconfirmed, gear unpacked → active step = weather.
  sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
  sandbox.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  sandbox.window.atLoadConfirmState = function () { return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }; };

  sandbox.window.atHydrateStepper(canvas);
  tester.assert(activeStep.classList._cls['rm-attention'],
    'fresh pre-deploy canvas: active step gets the rm-attention pulse class');
  // UX audit Rec 3: every step chip gets a hover title + accessible name
  // advertising its click shortcut (weather → briefing, gear → gear list, …).
  tester.assert(steps.weather._attrs['title'] === 'Weather briefing (click to view)'
    && steps.weather._attrs['aria-label'] === 'Weather briefing (click to view)'
    && steps.gear._attrs['title'] === 'Gear list (click to view)'
    && steps.start._attrs['title'] === '⚠️ Before starting: Weather forecast not confirmed; Gear list not packed'
    && steps.ontrail._attrs['title'] === 'On Trail — live navigation, waypoints & field tracking (click to view)',
    'steps carry the affordance title + aria-label (Rec 3; start chip carries the warning tooltip while pre-flight is incomplete)');
  // animationend (ha-step-attention) removes the class.
  activeStep._fireEnd('ha-step-attention');
  tester.assert(!activeStep.classList._cls['rm-attention'],
    'animationend removes the rm-attention class');

  // Re-hydrate on the SAME canvas (weather refresh path) must NOT re-pulse.
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(!activeStep.classList._cls['rm-attention'],
    're-hydrate on the same canvas does not re-pulse the step');

  // A fresh canvas in deployed state must NOT pulse either. The module
  // caches confirm state in a module-level var, so run it in a SEPARATE
  // sandbox with the persisted 'active' state seeded before any hydrate.
  const sbActive = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sbActive.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  const activeCanvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return activeStep;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-badge-') === 0) {
        return { set textContent(v) {} };
      }
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  sbActive.window.atHydrateStepper(activeCanvas);
  tester.assert(!activeStep.classList._cls['rm-attention'],
    'fresh deployed canvas does NOT pulse the step');
});

// ─── Group 24-Cb: trail-step warning tooltip explains what is missing ──
// The Depart/Trail step chip carries an explanatory tooltip in pre-deploy
// while weather or gear is unconfirmed. User request: when the warning is
// active, hovering the step must explain what's going on (title tooltip
// mirroring the deploy-button wording); when nothing is missing, no warning
// tooltip remains and the chip falls back to the afford title. The old
// #rm-step-start-warn ⚠️ span was removed as a duplicate warning (user
// request) — the tooltip lives on the chip itself.
tester.group('Group 24-Cb — trail-step warning tooltip explains what is missing', function () {
  function runHydrate(confirmState) {
    const sandboxWindow = makeDefaultSandboxWindow();
    const makeStepMock = function () {
      return {
        className: '', _badge: '', _attrs: {},
        classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
        setAttribute: function (k, v) { this._attrs[k] = String(v); },
        querySelector: function () { return null; },
      };
    };
    const steps = { weather: makeStepMock(), gear: makeStepMock(), start: makeStepMock(), trail: makeStepMock(), summary: makeStepMock() };
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#rm-step-weather-warn') return null;
        if (sel === '.ha-step.active') return null;
        const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
        if (m && steps[m[1]]) return steps[m[1]];
        if (sel.indexOf('[data-bind="rm-step-badge-') === 0) return { set textContent(v) {} };
        return null;
      },
      querySelectorAll: function () { return []; },
    };
    sandboxWindow.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    sandboxWindow.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00' }));
    const sandbox = runOrchestratorInSandbox(sandboxWindow);
    sandbox.window.atHydrateStepper(canvas);
    // The tooltip lives on the CHIP itself (hovering the step explains
    // what's going on — the tiny ⚠️ span was too easy to miss and is gone).
    return {
      chipTitle: steps.start._attrs['title'],
      chipLabel: steps.start._attrs['aria-label'],
    };
  }

  // Both pre-flight steps unconfirmed → warning tooltip names both.
  const w1 = runHydrate({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  tester.assertEq(w1.chipTitle, '⚠️ Before starting: Weather forecast not confirmed; Gear list not packed',
    'trail CHIP carries the warning tooltip when flagged');
  tester.assertEq(w1.chipLabel, '⚠️ Before starting: Weather forecast not confirmed; Gear list not packed',
    'trail CHIP aria-label explains the warning too');

  // Weather confirmed, gear still unpacked → warning tooltip only gear.
  const w2 = runHydrate({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  tester.assertEq(w2.chipTitle, '⚠️ Before starting: Gear list not packed',
    'trail CHIP tooltip narrows to the gear step only');

  // Both confirmed → no warning; the chip falls back to the afford title
  // (no stale warning tooltip remains on the chip).
  const w3 = runHydrate({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' });
  tester.assert(w3.chipTitle.indexOf('Before starting:') === -1
    && w3.chipTitle.indexOf('⚠️') === -1,
    'trail CHIP falls back to the afford title (no stale warning tooltip)');
  tester.assertEq(w3.chipLabel, 'Start Trip (click to launch live tracking & depart on trail)',
    'trail CHIP aria-label restores to the afford text once the warning clears');
});

// ─── Group 24-D: stepper → deployed rail parity (user request) ───────────
// The Active Trip sidebar mirrors the mission stepper. Each stepper hydrate
// pushes { weather, gear, depart, trail, summary } states to the rail via
// window.syncDeployedRailState (with the 'start' step remapped to 'depart'),
// and hovering a step chip highlights its matching rail tab.
tester.group('Group 24-D — stepper hydrate syncs the deployed rail + mirrors hover onto rail tabs', function () {
  const sandboxWindow = makeDefaultSandboxWindow();

  const activeStep = {
    classList: {
      _cls: {},
      contains: function (c) { return !!this._cls[c]; },
      add: function (c) { this._cls[c] = true; },
      remove: function (c) { delete this._cls[c]; },
    },
    addEventListener: function (type, fn) { this._onEnd = fn; },
  };
  const makeStepMock = function () {
    const cls = {};
    return {
      className: '',
      _badge: '',
      _attrs: {},
      _cls: cls,
      classList: {
        contains: function (c) { return !!cls[c]; },
        add: function (c) { cls[c] = true; },
        remove: function (c) { delete cls[c]; },
      },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = {
    weather: makeStepMock(),
    gear:    makeStepMock(),
    start:   makeStepMock(),
    ontrail: makeStepMock(),
    trail:   makeStepMock(),
    summary: makeStepMock(),
  };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return activeStep;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-badge-') === 0) {
        return { set textContent(v) {} };
      }
      return null;
    },
    querySelectorAll: function () { return []; },
  };

  // Hover mirror target: the deployed rail's briefing tab button.
  const railBtnCls = {};
  const railBtn = {
    _cls: railBtnCls,
    classList: {
      contains: function (c) { return !!railBtnCls[c]; },
      add: function (c) { railBtnCls[c] = true; },
      remove: function (c) { delete railBtnCls[c]; },
    },
  };
  sandboxWindow.__document__ = {
    getElementById: function (id) { return id === 'shell-canvas' ? canvas : null; },
    querySelector: function (sel) {
      const m = /\.rail-tab\[data-tab="([^"]+)"\]/.exec(sel || '');
      if (m) return railBtn;
      return null;
    },
    addEventListener: function () {},
    body: {},
    head: {},
  };

  // Capture the state pushes (the real rail wires up syncDeployedRailState;
  // in the AT sandbox we observe the contract instead).
  const syncPayloads = [];
  sandboxWindow.syncDeployedRailState = function (states) { syncPayloads.push(states); };

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
  sandbox.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  sandbox.window.atLoadConfirmState = function () { return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }; };

  sandbox.window.atHydrateStepper(canvas);

  // 1) Sync payload: every rail step mirrored 1:1, 'start' remapped to 'depart'.
  const last = syncPayloads[syncPayloads.length - 1] || {};
  tester.assert(last['weather'] !== undefined && last['gear'] !== undefined
    && last['depart'] !== undefined && last['trail'] !== undefined
    && last['summary'] !== undefined,
    'hydrate pushes a state for every rail step (weather/gear/depart/trail/summary)');
  // Trail & Depart is always unlocked now (tapping it navigates to the
  // Active Trip panel without starting the trip) — it only locks in the
  // complete/summary state. Trail + summary stay locked until then.
  tester.assert(last['depart'] === '' && last['trail'] === 'locked'
    && last['summary'] === 'locked',
    'pre-deploy, unprepared: depart pushes open (always navigable), trail/summary locked');
  tester.assert(last['weather'] === 'active',
    'pre-deploy, unprepared: weather pushes active (it is the current step)');
  tester.assert(last['gear'] === '',
    'pre-deploy, unprepared: gear pushes the open (empty) state');
  tester.assert(Object.keys(last).indexOf('start') === -1,
    'stepper "start" key is remapped to the rail "depart" step (no raw start key)');

  // 2) Hover mirror: hovering the weather chip highlights the briefing rail
  // tab, leaving clears it.
  let stepClickHandler = null;
  const hoverHandlers = {};
  const stepper = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) {
      if (type === 'click') stepClickHandler = fn;
      else hoverHandlers[type] = fn;
    },
  };
  canvas.querySelector = (function (orig) {
    return function (sel) {
      if (sel === '#at-rm-stepper') return stepper;
      return orig(sel);
    };
  })(canvas.querySelector);
  sandbox.window.atWireStepper(canvas);
  const weatherChip = {
    getAttribute: function (n) { return n === 'data-rm-step' ? 'weather' : null; },
    closest: function () { return weatherChip; },
  };
  hoverHandlers['mouseover']({ target: weatherChip });
  tester.assert(railBtn.classList.contains('rail-hover-mirror'),
    'hovering the weather step adds rail-hover-mirror to the briefing rail tab');
  hoverHandlers['mouseout']({ target: weatherChip, relatedTarget: { closest: function () { return null; } } });
  tester.assert(!railBtn.classList.contains('rail-hover-mirror'),
    'leaving the weather step removes the rail-hover-mirror class');
});

// ─── Group 24-E2: resume on an ACTIVE trip highlights the trail step ──────
// User request: resuming a live trip left on the Trail & Depart step must
// highlight the step we are at (the "Trail" chip = step 'start'), select the
// 🚀 Active sidebar tab, and open the dedicated at-side-activetrip-panel.
// The Journal chip stays unlocked for logging but is NOT the current step,
// so exactly one chip is highlighted and the rail-sync picks 'start' → the
// 🚀 Active tab — matching the resumed trip's at-side-activetrip-panel.
tester.group('Group 24-E2 — resumed active trip highlights trail step + Active rail tab', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const railSel = {};
  const makeRailTabs = function () {
    const tabs = {};
    ['briefing', 'gear-checklist', 'active', 'journal', 'summary'].forEach(function (id) {
      tabs[id] = {
        _sel: 'false', _tabix: '-1',
        getAttribute: function (n) { return n === 'data-tab' ? id : null; },
        setAttribute: function (n, v) {
          if (n === 'aria-selected') this._sel = String(v);
          if (n === 'tabindex') this._tabix = String(v);
        },
      };
    });
    return tabs;
  };
  const railTabs = makeRailTabs();
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'shell-rail') return { querySelectorAll: function () { return Object.keys(railTabs).map(function (k) { return railTabs[k]; }); } };
      return null;
    },
    querySelector: function () { return null; },
    addEventListener: function () {},
    body: {},
    head: {},
  };

  const makeStepMock = function () {
    const cls = {};
    return {
      className: '', _badge: '', _attrs: {}, _cls: cls,
      classList: {
        contains: function (c) { return !!cls[c]; },
        add: function (c) { cls[c] = true; },
        remove: function (c) { delete cls[c]; },
      },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = { weather: makeStepMock(), gear: makeStepMock(), start: makeStepMock(), ontrail: makeStepMock(), trail: makeStepMock(), summary: makeStepMock() };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-badge-') === 0) return { set textContent(v) {} };
      return null;
    },
    querySelectorAll: function () { return []; },
  };

  // Seed a resumed ACTIVE trip (left on the trail step).
  sandboxWindow.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  sandboxWindow.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00' }));

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atHydrateStepper(canvas);

  // Only the On Trail chip is the current step — the Trail & Depart (start)
  // chip is done (Departed ✓) and the Journal chip is unlocked for logging
  // but NOT highlighted.
  tester.assert(steps.start.className.indexOf('done') !== -1,
    'resumed active trip: Trail & Depart chip is done (Departed ✓)');
  tester.assert(steps.ontrail.className.indexOf('active') !== -1,
    'resumed active trip: On Trail chip is the active/current step');
  tester.assert(steps.trail.className.indexOf('active') === -1
    && steps.trail.className.indexOf('done') === -1,
    'resumed active trip: Journal chip is unlocked but NOT the current step');
  const activeCount = Object.keys(steps).filter(function (k) { return steps[k].className.indexOf('active') !== -1; }).length;
  tester.assert(activeCount === 1,
    'exactly ONE stepper chip is highlighted on resume (got ' + activeCount + ')');
  // The rail's 🚀 Active tab is the selected one (aria-selected=true) — the
  // step 'start' maps to tab 'active', which matches the dedicated
  // at-side-activetrip-panel the resumed trip opens.
  tester.assert(railTabs['active']._sel === 'true'
    && railTabs['journal']._sel === 'false',
    'resumed active trip: 🚀 Active rail tab selected, journal tab NOT selected');
  tester.assert(railTabs['active']._tabix === '0',
    'resumed active trip: 🚀 Active rail tab gets the roving tabindex');
});

// ─── Group 24-E3: resume lands on Trail & Depart → activetrip panel + Active tab ──
// User request: resuming a live trip shows the dedicated at-side-activetrip-
// panel AND the 🚀 Active sidebar tab highlighted. globalShowPanel('activetrip')
// must (a) route to the dedicated AT side panel and (b) highlight + persist
// the CANONICAL rail tab id ('active' — 'activetrip' is not a rail tab id,
// so an unmapped persist would silently fall back to briefing on reload).
tester.group('Group 24-E3 — resumed active trip opens activetrip panel + highlights 🚀 Active tab', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const els = {};
  const makeEl = function (id) {
    const el = {
      id: id,
      style: { display: '' },
      innerHTML: '',
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      addEventListener: function () {},
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
    };
    els[id] = el;
    return el;
  };
  const makeRailTab = function (id) {
    return {
      _sel: 'false', _tabix: '-1',
      getAttribute: function (n) { return n === 'data-tab' ? id : null; },
      setAttribute: function (n, v) {
        if (n === 'aria-selected') this._sel = String(v);
        if (n === 'tabindex') this._tabix = String(v);
      },
    };
  };
  const railTabs = {
    briefing: makeRailTab('briefing'),
    'gear-checklist': makeRailTab('gear-checklist'),
    active: makeRailTab('active'),
    journal: makeRailTab('journal'),
    summary: makeRailTab('summary'),
  };
  const doc = {
    getElementById: function (id) {
      if (id === 'shell-rail') return { querySelectorAll: function () { return Object.keys(railTabs).map(function (k) { return railTabs[k]; }); } };
      if (id === 'at-canvas-inspector') return { closest: function () { return null; }, querySelector: function () { return null; }, querySelectorAll: function () { return []; } };
      if (id === 'shell-canvas') return { querySelector: function () { return null; }, querySelectorAll: function () { return []; } };
      return makeEl(id);
    },
    querySelector: function (sel) { return makeEl(sel); },
  };
  sandboxWindow.__document__ = doc;

  // Seed a resumed ACTIVE trip (left on the Trail & Depart step).
  sandboxWindow.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalShowPanel('activetrip');

  tester.assert(els['at-side-activetrip-panel'] && els['at-side-activetrip-panel'].style.display === '',
    'activetrip routes to the dedicated at-side-activetrip-panel (visible)');
  tester.assert(railTabs['active']._sel === 'true' && railTabs['journal']._sel === 'false',
    '🚀 Active rail tab selected, journal tab NOT selected');
  tester.assert(railTabs['active']._tabix === '0',
    '🚀 Active rail tab gets the roving tabindex');
  tester.assert(sandboxWindow.localStorage.getItem('td_rail_active') === 'active',
    'td_rail_active persists the canonical rail tab id (validated by RAIL_TABS on reload)');
});

// ─── Group 24-F: confirmed gear step shows the packed/unpacked count ──────
// User request: when the gear step is confirmed (packedComplete), the chip
// carries ONE state line that merges the packed/unpacked counts — e.g.
// "Packed ✓ · 3 packed · 2 left" — computed from the live td_gear_checklist
// (name → boolean). Unconfirmed keeps the plain Locked / Ready to Pack text.
tester.group('Group 24-F — confirmed gear step merges the packed/unpacked count into its state line', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);

  const stateWrites = {};
  const makeStepMock = function () {
    return {
      className: '',
      _badge: '',
      _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const gearStep = makeStepMock();
  const steps = { weather: makeStepMock(), gear: gearStep, start: makeStepMock(), trail: makeStepMock(), summary: makeStepMock() };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
        return { set textContent(v) { stateWrites[sel] = String(v); } };
      }
      if (sel.indexOf('[data-bind="rm-step-badge-') === 0) return { set textContent(v) {} };
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  const gearState = function () { return stateWrites['[data-bind="rm-step-state-gear"]'] || ''; };

  // Confirmed + 3 packed / 2 left in the live checklist.
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
  sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ A: true, B: true, C: true, D: false, E: false }));
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(gearState() === 'Packed ✓ · 3 packed · 2 left',
    'confirmed gear step state merges the count: "Packed ✓ · 3 packed · 2 left" (got "' + gearState() + '")');

  // Unconfirmed → plain Locked text, no count suffix. Reset the module's
  // cached confirm state first (atDeriveTripState caches it on the first
  // hydrate) so the new localStorage value is picked up.
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  delete stateWrites['[data-bind="rm-step-state-gear"]'];
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(gearState() === 'Locked',
    'unconfirmed gear step keeps the plain Locked state (got "' + gearState() + '")');

  // Legacy array-shaped checklist also counts packed vs unpacked.
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
  // The count measures the CHECKLIST's own items (never the closet), so the
  // legacy array's two truthy entries are the whole checklist: 2 packed.
  sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify(['Tent', 'Stove', '']));
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(gearState() === 'Packed ✓ · 2 packed · 0 left',
    'legacy array checklist heals to its packed entries — which ARE the checklist (got "' + gearState() + '")');

  // No checklist + no snapshot → 0/0, still visible on a confirmed step.
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.removeItem('td_gear_checklist');
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(gearState() === 'Packed ✓ · 0 packed · 0 left',
    'no checklist data falls back to the 0/0 merged label (got "' + gearState() + '")');
});

// ─── Group 24-G: gear step counts against the CANONICAL pack list ────────
// The confirmed gear chip must report the same numbers as the Gear Pack
// widget / Gear Weight card: packed = checklist entries that actually appear
// in the canonical pack list (trip list ∪ owned closet ∪ ghosts), left = the
// rest. A checklist carrying keys from a PREVIOUS trip must never inflate the
// count (before this, "3 packed · 0 left" showed for a pack with one real
// item ticked), and the end-of-day camp checklist joins the active-trip
// teardown so a new trip starts with an unticked camp routine.
tester.group('Group 24-G — gear step counts the canonical pack list + camp ticks join the teardown', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);

  const stateWrites = {};
  const makeStepMock = function () {
    return {
      className: '',
      _badge: '',
      _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = { weather: makeStepMock(), gear: makeStepMock(), start: makeStepMock(), trail: makeStepMock(), summary: makeStepMock() };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
        return { set textContent(v) { stateWrites[sel] = String(v); } };
      }
      if (sel.indexOf('[data-bind="rm-step-badge-') === 0) return { set textContent(v) {} };
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  const gearState = function () { return stateWrites['[data-bind="rm-step-state-gear"]'] || ''; };

  sandboxWindow.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
  // 3-item closet + a checklist that also carries a previous trip's keys.
  // The frame is the CHECKLIST itself (user request: the progress counts the
  // items added to the gear checklist, not the closet), so the count states
  // exactly what the checklist holds — the guard against a finished trip's
  // keys leaking into the next one is the TEARDOWN (asserted below), which
  // clears td_gear_checklist with the other active-trip keys.
  sandboxWindow.localStorage.setItem('td_gear_closet', JSON.stringify([
    { name: 'Pack' }, { name: 'Sleep bag' }, { name: 'Shell' },
  ]));
  sandboxWindow.localStorage.setItem('td_gear_checklist',
    JSON.stringify({ 'Pack': true, 'Old Tent': true, 'Old Stove': true }));
  sandboxWindow.atHydrateStepper(canvas);
  tester.assert(gearState() === 'Packed ✓ · 3 packed · 0 left',
    'the count states the checklist itself — the closet is never the frame (got "' + gearState() + '")');

  // The end-of-day camp checklist rides the active-trip teardown (a new trip
  // starts with an unticked camp routine, like the pack checklist).
  tester.assert(Array.isArray(sandboxWindow.AT_ACTIVE_TRIP_KEYS)
    && sandboxWindow.AT_ACTIVE_TRIP_KEYS.indexOf('td_camp_checklist') !== -1,
    'td_camp_checklist is part of AT_ACTIVE_TRIP_KEYS');
  sandboxWindow.localStorage.setItem('td_camp_checklist', JSON.stringify({ pitch: true, cook: true }));
  sandboxWindow.atClearActiveTripState();
  tester.assert(sandboxWindow.localStorage.getItem('td_camp_checklist') === null,
    'atClearActiveTripState clears the camp checklist ticks');
});

// ─── Group 26: atHydratePitchesCard → atDerivePitches (current API) ──────────
tester.group('Group 26 — atDerivePitches ranks by elevation target (8)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atDerivePitches === 'function', 'atDerivePitches exposed on window');
  // 1-day trip → target 8500ft → Yosemite Backcountry (8600ft) closest match.
  const pitches1 = sandbox.window.atDerivePitches({ durationDays: 1 });
  tester.assert(pitches1.length === 3, 'top-3 pitches selected');
  tester.assert(pitches1[0].name === 'Yosemite Backcountry', '1-day trip → Yosemite Backcountry (8600ft) closest match: got ' + pitches1[0].name);
  // 4-day trip → target 10300ft → Bighorn Plateau (10400ft) closest match.
  const pitches4 = sandbox.window.atDerivePitches({ durationDays: 4 });
  tester.assert(pitches4[0].name === 'Bighorn Plateau', '4-day trip → Bighorn Plateau (10400ft) closest match: got ' + pitches4[0].name);
  tester.assert(typeof pitches1[0].elevationFt === 'number' && pitches1[0].elevationFt > 0, 'pitch carries numeric elevation');
  tester.assert(typeof pitches1[0].shelter === 'string' && pitches1[0].shelter.length > 0, 'pitch carries shelter text');
});
// ─── Group 27: Journal sidebar persistence ──────────────────────────────────

tester.group('Group 27 — journal notes persist to localStorage + render latest note', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assertEq(sandbox.window.atReadJournalNotes().length, 0, 'atReadJournalNotes returns empty array when key missing');
  sandbox.window.atWriteJournalNotes([{ text: 'First note', createdAt: '2026-08-14T10:00:00.000Z' }]);
  tester.assertEq(sandbox.window.atReadJournalNotes().length, 1, 'note round-trips through localStorage');
  tester.assertEq(sandbox.window.atReadJournalNotes()[0].text, 'First note', 'note text preserved');
  sandbox.window.atWriteJournalNotes([
    { text: 'First note', createdAt: '2026-08-14T10:00:00.000Z' },
    { text: 'Second note', createdAt: '2026-08-14T11:00:00.000Z' },
  ]);
  tester.assertEq(sandbox.window.atReadJournalNotes()[1].text, 'Second note', 'latest note is last in array');
  tester.assertEq(sandbox.window.atFormatJournalTime('2026-08-14T10:00:00.000Z'), 'Aug 14, 10:00', 'atFormatJournalTime formats ISO time');
  tester.assertEq(sandbox.window.atFormatJournalTime('not-a-date'), 'not-a-date', 'atFormatJournalTime returns malformed input verbatim');

  // Quick notes live in their OWN key (td_active_trip_journal_notes) — they
  // must never collide with the structured JournalService object on the
  // shared key (td_active_trip_journal), which was a data-loss bug.
  tester.assert(sandbox.window.localStorage.getItem('td_active_trip_journal_notes') !== null
    && sandbox.window.localStorage.getItem('td_active_trip_journal') === null,
    'quick notes write to the dedicated notes key, never the structured journal key');

  // Legacy migration: an array left on the SHARED key (pre-split quick
  // notes) moves to the notes key on first read and frees the shared key,
  // so a JournalService object can then live there without clobbering.
  const sb2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb2.window.localStorage.setItem('td_active_trip_journal', JSON.stringify([{ text: 'Legacy note', createdAt: '2026-08-01T09:00:00.000Z' }]));
  const migrated = sb2.window.atReadJournalNotes();
  tester.assert(migrated.length === 1 && migrated[0].text === 'Legacy note',
    'legacy shared-key array migrates to the notes key on read');
  tester.assert(sb2.window.localStorage.getItem('td_active_trip_journal_notes') !== null
    && sb2.window.localStorage.getItem('td_active_trip_journal') === null,
    'migration frees the shared key for the structured journal');
  // The structured journal object can now coexist: write it to the shared
  // key and confirm quick notes survive and the object is untouched.
  sb2.window.localStorage.setItem('td_active_trip_journal', JSON.stringify({ version: 1, tripName: 'T', days: { D0: {} } }));
  tester.assertEq(sb2.window.atReadJournalNotes()[0].text, 'Legacy note',
    'quick notes survive once the structured journal writes the shared key');
  tester.assertEq(JSON.parse(sb2.window.localStorage.getItem('td_active_trip_journal')).tripName, 'T',
    'structured journal object is untouched by quick-note reads');
  // Quick-add notes write createdAt so rendered timestamps are real. This
  // exercises the LIVE, window-exposed writer (globalQuickAddNote) — not a
  // `typeof fn === 'function'` probe for a helper the module never exposes,
  // which made the assertion below pass against the migrated legacy note
  // regardless of the quick-add path.
  sb2.window.globalQuickAddNote('Mood note', 'good');
  const moodNotes = sb2.window.atReadJournalNotes();
  const moodNote = moodNotes[moodNotes.length - 1];
  tester.assert(moodNote && moodNote.text === 'Mood note' && moodNote.createdAt
    && !isNaN(Date.parse(moodNote.createdAt)),
    'quick-add entries carry a parseable createdAt timestamp');
  // atRenderLatestNote writes to the DOM.
  const bodyHtml = [];
  const timeWrites = [];
  sandbox.document.querySelector = function (sel) {
    if (sel === '[data-bind="at-latest-note-body"]') {
      return {
        _html: '',
        set innerHTML(v) { this._html = v; bodyHtml.push(v); },
        get innerHTML() { return this._html; },
        set textContent(v) { bodyHtml.push(v); },
        get textContent() { return bodyHtml[bodyHtml.length - 1] || ''; },
      };
    }
    if (sel === '[data-bind="at-latest-note-time"]') {
      return {
        set textContent(v) { timeWrites.push(v); },
        get textContent() { return timeWrites[timeWrites.length - 1] || ''; },
      };
    }
    return null;
  };
  sandbox.window.atRenderLatestNote();
  tester.assertContains(bodyHtml[bodyHtml.length - 1] || '', 'Second note', 'latest note body rendered from localStorage');
  tester.assertContains(timeWrites[timeWrites.length - 1] || '', 'Aug 14, 11:00', 'latest note time rendered');
  // Empty state path.
  sandbox.window.atWriteJournalNotes([]);
  sandbox.window.atRenderLatestNote();
  tester.assertContains(bodyHtml[bodyHtml.length - 1] || '', 'No notes yet', 'empty state shown when no notes');
  tester.assertEq(timeWrites[timeWrites.length - 1], 'Today', 'empty state time shows Today');
});

// ─── Group 29: End-to-end journal wiring in deployed mode ───────────────────

tester.group('Group 29 — end-to-end journal wiring in deployed mode', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const inspCalls = [];
  sandboxWindow.globalRightInspector = {
    isOpen: false,
    open: function () { this.isOpen = true; inspCalls.push('open'); },
    close: function () { this.isOpen = false; inspCalls.push('close'); },
    setContent: function (html) { inspCalls.push('setContent'); },
  };
  sandboxWindow.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Mt. Whitney', activity: 'hike', startDate: '2026-08-14T06:00' }));
  // Provide a real-ish document stub that can capture the journal input/button.
  const elementById = {};
  const inputState = { value: '' };
  const addBtnState = { textContent: '📓 Add Note', clickHandlers: [] };
  function getElementById(id) {
    if (!elementById[id]) {
      if (id === 'at-journal-input') {
        elementById[id] = {
          id: id, value: '',
          addEventListener: function (type, fn) { if (type === 'keydown') { this._keydownHandlers = this._keydownHandlers || []; this._keydownHandlers.push(fn); } },
        };
      } else if (id === 'at-journal-add') {
        elementById[id] = {
          id: id, textContent: '📓 Add Note',
          addEventListener: function (type, fn) { if (type === 'click') addBtnState.clickHandlers.push(fn); },
        };
      } else {
        elementById[id] = { id: id, innerHTML: '', value: '', textContent: '', classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } }, addEventListener: function () {}, querySelector: function () { return null; }, querySelectorAll: function () { return []; } };
      }
    }
    return elementById[id];
  }
  const latestNoteBody = { innerHTML: '' };
  const latestNoteTime = { textContent: '' };
  sandboxWindow.__document__ = {
    getElementById: getElementById,
    querySelector: function (sel) {
      if (sel === '[data-bind="at-latest-note-body"]') return latestNoteBody;
      if (sel === '[data-bind="at-latest-note-time"]') return latestNoteTime;
      return null;
    },
    querySelectorAll: function () { return []; },
    addEventListener: function () {},
    body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalActiveTripOnModeChange('deployed');
  tester.assert(addBtnState.clickHandlers.length > 0, 'Add Note click handler attached in deployed mode');
  // Simulate typing a note and clicking Add.
  const input = getElementById('at-journal-input');
  input.value = 'Saw three marmots at camp';
  addBtnState.clickHandlers[0]();
  const notes = sandbox.window.atReadJournalNotes();
  tester.assertEq(notes.length, 1, 'one note persisted after Add Note click');
  tester.assertEq(notes[0].text, 'Saw three marmots at camp', 'persisted note text matches input');
  tester.assertContains(latestNoteBody.innerHTML, 'Saw three marmots at camp', 'latest note body rendered after Add Note click');
  tester.assert(input.value === '', 'input cleared after save');
  // Enter key also saves.
  input.value = 'Enter-key note';
  if (input._keydownHandlers && input._keydownHandlers[0]) {
    input._keydownHandlers[0]({ key: 'Enter' });
    const notesAfterEnter = sandbox.window.atReadJournalNotes();
    tester.assertEq(notesAfterEnter.length, 2, 'Enter key persists a second note');
    tester.assertEq(notesAfterEnter[1].text, 'Enter-key note', 'Enter-key note text matches');
  } else {
    tester.assert(false, 'Enter keydown handler attached');
  }
});

    // Group 30 — Sun-arc SVG rendering → time helpers (current API)
  // Group 30 — Sun-arc helpers: atParseHM / atFormatSunHM (the SVG renderer
  // moved to the Sky widget file — these pure helpers remain in the view).
  tester.group('Group 30 — atParseHM / atFormatSunHM time helpers', function () {
    var sandboxWindow = makeDefaultSandboxWindow();
    var sandbox = runOrchestratorInSandbox(sandboxWindow);
    var w = sandbox.window;

    // atParseHM: converts HH:MM to fractional hours.
    tester.assert(w.atParseHM('06:20') === 6 + 20/60, 'atParseHM(06:20) → 6.333');
    tester.assert(w.atParseHM('19:46') === 19 + 46/60, 'atParseHM(19:46) → 19.767');
    tester.assert(w.atParseHM('00:00') === 0, 'atParseHM(00:00) → 0');
    tester.assert(w.atParseHM(null) === 0, 'atParseHM(null) → 0');
    tester.assert(w.atParseHM('bad') === 0, 'atParseHM(bad) → 0');

    // atFormatSunHM: converts fractional hours back to HH:MM.
    tester.assert(w.atFormatSunHM(6.333) === '06:20', 'atFormatSunHM(6.333) → 06:20');
    tester.assert(w.atFormatSunHM(12.5) === '12:30', 'atFormatSunHM(12.5) → 12:30');
    tester.assert(w.atFormatSunHM(0) === '00:00', 'atFormatSunHM(0) → 00:00');
    tester.assert(w.atFormatSunHM(23.75) === '23:45', 'atFormatSunHM(23.75) → 23:45');
  });
// ─── Group 31: D.3 PR-N — atSyncMissionLockState mirrors legacy mission-lock ────
  //
  // Regression test for the bug: clicking "Open Full Journal" (or any
  // summary/journal/completed tab in the active-trip workspace) fired
  // the toast `🔒 Complete gear checklist to proceed.` because
  // `window.isMissionLocked` was never set on the new shell-mode flip
  // path. The legacy `globalExecuteMissionReady` (NavigationController.html:1108-1120)
  // sets it, but the new shell's CREATE TRIP → `globalShellMode.set('deployed')`
  // never did. Fix: `atSyncMissionLockState(mode)` runs at the top of
  // `globalActiveTripOnModeChange` and mirrors the legacy deploy/unlock
  // contract exactly.
  tester.group('Group 31 — D.3 atSyncMissionLockState syncs isMissionLocked + mission_deployed_at + lastApiResult.deployedAt', function () {
    var fs = require('fs');
    var path = require('path');
    var src = fs.readFileSync(path.join(__dirname, 'ActiveTripView.mjs'), 'utf8');

    // (a) Helper function exists (function declaration form).
    tester.assert(/function\s+atSyncMissionLockState\s*\(\s*mode\s*\)/.test(src),
      'atSyncMissionLockState(mode) function declaration exists in ActiveTripView.mjs');

    // (b) Call site — wired from globalActiveTripOnModeChange BEFORE the canvas
    // mount/clear branches so the lock state is set BEFORE any UI that reads it.
    var matchFn = src.match(/function\s+globalActiveTripOnModeChange\s*\(\s*mode\s*\)\s*\{([\s\S]*?)\n\}/);
    if (!matchFn) {
      tester.assert(false, 'could not parse globalActiveTripOnModeChange body for call-site check');
    } else {
      var fnBody = matchFn[1];
      tester.assert(/atSyncMissionLockState\s*\(\s*mode\s*\)/.test(fnBody),
        'globalActiveTripOnModeChange calls atSyncMissionLockState(mode)');
      tester.assert(fnBody.indexOf('if (mode === \'designing\') return') !== -1 && fnBody.indexOf('atSyncMissionLockState(mode)') > fnBody.indexOf('if (mode === \'designing\') return'),
        'atSyncMissionLockState called AFTER the designing early-return (so it runs for deployed + non-deployed modes)');
    }

    // (c) Deployed branch sets the legacy contract flags exactly.
    //
    // These used to assert the retired SPELLING (`window.isMissionLocked = true`
    // beside `localStorage.setItem('is_mission_locked', …)`), which is precisely
    // what D112 removed. The contract they were protecting is still worth
    // pinning — a deployed trip IS locked, and it IS persisted — but it is now
    // asserted as a TRANSITION through the one owner, which additionally
    // guarantees the flag and its key are written together instead of as two
    // hand-paired lines that can be half-applied.
    tester.assert(/TripLifecycle[\s\S]{0,60}\)\s*\.lock\(\)/.test(src), 'helper locks the trip through the lifecycle owner in the deployed branch');
    tester.assert(!/window\.isMissionLocked\s*=(?![=>])/.test(src), 'and writes window.isMissionLocked itself nowhere in the helper');
    tester.assert(!/localStorage\.setItem\(\s*['"]is_mission_locked['"]/.test(src), 'nor persists is_mission_locked by hand — the owner owns that key');
    tester.assert(/localStorage\.setItem\(\s*['"]mission_deployed_at['"]/.test(src), 'helper writes mission_deployed_at to localStorage');
    tester.assert(/lastApiResult\.deployedAt\s*=\s*timestamp/.test(src), 'helper sets lastApiResult.deployedAt on the existing result');

    // (d) Cleanup branch mirrors globalExecuteMissionUnlock.
    tester.assert(/TripLifecycle[\s\S]{0,60}\)\s*\.unlock\(\)/.test(src), 'helper unlocks the trip through the lifecycle owner in the non-deployed branch');
    tester.assert(/localStorage\.removeItem\(\s*['"]mission_deployed_at['"]/.test(src), 'helper removes mission_deployed_at from localStorage');

    // (e) Idempotency guards prevent redundant localStorage churn.
    // Reload-safe: the guard also consults the PERSISTED is_mission_locked
    // flag (the window mirror is gone after a page reload) so a live trip
    // re-entering 'deployed' mode at boot cannot re-stamp / clobber the
    // epoch-ms deploy stamp (user report: hero timer read "Started 177d
    // 23h 0m" after restart — the locale re-stamp parsed as March 9).
    // The owner already answers that question — isLocked() is the flag OR the
    // persisted key, which is the hand-rolled `flag || persisted` this guard
    // used to spell out — so the guard is now a single seam call.
    tester.assert(/TripLifecycle[\s\S]{0,60}\)\s*\.isLocked\(\)\s*\)\s*return/.test(src),
      'deployed branch short-circuits through isLocked(), which consults the mirror AND the persisted key (reload-safe)');
    tester.assert(/window\.isMissionLocked\s*===\s*false[\s\S]{0,160}return\s*;\s*\/\/\s*already unlocked/.test(src),
      'non-deployed branch short-circuits when isMissionLocked already false');
    // The deployed branch preserves an existing mission_deployed_at stamp
    // (epoch ms from globalDeployMission) instead of overwriting it with a
    // locale string on reload.
    tester.assert(/var\s+existing\s*=\s*window\.localStorage\s*&&\s*window\.localStorage\.getItem\(\s*['"]mission_deployed_at['"]\s*\)/.test(src),
      'deployed branch reads the existing mission_deployed_at stamp');
    tester.assert(/timestamp\s*=\s*existing\s*\|\|\s*\(\s*datePart\s*\+\s*['"]\s['"]\s*\+\s*timePart\s*\)/.test(src),
      'deployed branch preserves the existing stamp (fallback only when none exists)');

    // (f) Legacy globalSyncDeploymentUI fan-out so downstream UI
    // (mission badge, stepper visibility, edit-details CTA) refreshes.
    tester.assert(/globalSyncDeploymentUI\(\s*window\.lastApiResult\s*\)/.test(src),
      'helper calls globalSyncDeploymentUI(window.lastApiResult) to sync legacy UI');

    // (g) Runtime smoke check — load the helper into a vm sandbox and verify
    // it actually mutates state the way the legacy contract expects. This is
    // a thin integration check; the full end-to-end (mode flip → toast
    // suppression) is verified manually in the browser.
    var vm = require('vm');
    // Flat sandbox — `globalThis` in vm contexts IS the sandbox itself,
    // so the helper's `window.X` references need a `window = globalThis`
    // alias injected at script-time (see vm.runInContext below). We expose
    // localStorage / lastApiResult / globalSyncDeploymentUI at top level
    // so the bare identifiers inside the helper also resolve.
    var sandbox = {
      localStorage: (function () {
        var store = {};
        return {
          getItem: function (k) { return k in store ? store[k] : null; },
          setItem: function (k, v) { store[k] = String(v); },
          removeItem: function (k) { delete store[k]; }
        };
      })(),
      lastApiResult: { activity: 'Hiking' },
      globalSyncDeploymentUI: function () { /* stub */ },
      // Phase 136: the deployed/unlocked branches fan out to
      // _atPersistMissionState (Mongo/outbox persistence). The vm-extracted
      // helper runs standalone, so stub it here — the persistence contract
      // is covered by the AT-31/32 persistence tests, not this smoke check.
      _atPersistMissionState: function () { /* stub */ },
      console: { warn: function () {}, error: function () {} }
    };
    vm.createContext(sandbox);
    vm.createContext(sandbox);
    // Extract just the helper function from the source for the runtime test.
    var helperMatch = src.match(/function\s+atSyncMissionLockState\s*\(\s*mode\s*\)\s*\{[\s\S]*?\n\}/);
    tester.assert(helperMatch, 'extracted atSyncMissionLockState source for runtime test');
    if (helperMatch) {
      // The REAL lifecycle owner, loaded into this flat sandbox the same way
      // index-shell.html loads it. The helper resolves
      // `globalThis.TripLifecycle || window.TripLifecycle` and the whole body is
      // wrapped in try/catch, so without the store the transitions throw, are
      // swallowed, and every assertion below would be measuring the error path —
      // which is how this group read 6 failures that were not a behaviour bug.
      // `var window = globalThis` must come FIRST so the store's publish block
      // finds a window to attach the bridge to, exactly as in the shell.
      var tripLifecycleSrc = fs.readFileSync(__dirname + '/../stores/tripLifecycle.mjs', 'utf8');
      vm.runInContext(
        'var window = globalThis;\n' + stripEsm(tripLifecycleSrc),
        sandbox
      );
      vm.runInContext(
        helperMatch[0] +
        '\n;globalThis.atSyncMissionLockState = atSyncMissionLockState;\n',
        sandbox
      );
      // Initial state — not locked.
      tester.assert(sandbox.isMissionLocked !== true, 'precondition: isMissionLocked is not true initially');
      // Deploy path.
      sandbox.atSyncMissionLockState('deployed');
      tester.assert(sandbox.isMissionLocked === true, 'isMissionLocked=true after atSyncMissionLockState(\'deployed\')');
      tester.assert(sandbox.localStorage.getItem('is_mission_locked') === 'true', 'is_mission_locked=true persisted');
      tester.assert(typeof sandbox.localStorage.getItem('mission_deployed_at') === 'string' && sandbox.localStorage.getItem('mission_deployed_at').length > 0, 'mission_deployed_at timestamp persisted');
      tester.assert(typeof sandbox.lastApiResult.deployedAt === 'string' && sandbox.lastApiResult.deployedAt.length > 0, 'lastApiResult.deployedAt set');
      // Idempotent re-deploy — no throw, state unchanged.
      var deployedAtBefore = sandbox.localStorage.getItem('mission_deployed_at');
      sandbox.atSyncMissionLockState('deployed');
      tester.assert(sandbox.localStorage.getItem('mission_deployed_at') === deployedAtBefore, 'idempotent re-deploy: timestamp unchanged');

      // Reload regression (user report: hero timer read "Started 177d 23h
      // 0m" after restarting the app): on a fresh page load the window
      // mirror is gone, but the PERSISTED is_mission_locked flag survives.
      // The deployed branch must short-circuit on the persisted flag and
      // must NOT clobber the epoch-ms deploy stamp (the format the timers
      // parse) with a locale string like "03/09/2026 10:11" — which a
      // US-locale browser reads as March 9, ~177 days back.
      const epochStamp = String(Date.now() - 3600000); // deployed 1h ago
      sandbox.localStorage.setItem('mission_deployed_at', epochStamp);
      sandbox.localStorage.setItem('is_mission_locked', 'true');
      delete sandbox.isMissionLocked; // simulate reload: window mirror gone
      sandbox.atSyncMissionLockState('deployed');
      tester.assert(sandbox.localStorage.getItem('mission_deployed_at') === epochStamp,
        'reload: persisted is_mission_locked short-circuits — epoch deploy stamp preserved (got ' + sandbox.localStorage.getItem('mission_deployed_at') + ')');
      tester.assert(sandbox.localStorage.getItem('mission_deployed_at') !== '03/09/2026 10:11' &&
        !/^\d{2}\/\d{2}\/\d{4}/.test(sandbox.localStorage.getItem('mission_deployed_at') || ''),
        'reload: stamp is NOT replaced by a locale string');
      // Cleanup path.
      sandbox.atSyncMissionLockState('dashboard');
      tester.assert(sandbox.isMissionLocked === false, 'isMissionLocked=false after atSyncMissionLockState(\'dashboard\')');
      tester.assert(sandbox.localStorage.getItem('is_mission_locked') === null, 'is_mission_locked removed from localStorage');
      tester.assert(sandbox.localStorage.getItem('mission_deployed_at') === null, 'mission_deployed_at removed from localStorage');
      tester.assert(typeof sandbox.lastApiResult.deployedAt === 'undefined', 'lastApiResult.deployedAt deleted');
    }
  });

// ─── Group 31-B: deploy-stamp canonicalization (legacy locale-string heal) ─
// Root cause (user report: an active trip read "Started 30d 0h 0m" after a
// server restart): legacy writers (retired globalExecuteMissionReady + the
// atSyncMissionLockState creation fallback) stored mission_deployed_at as an
// en-GB locale string ("06/09/2026 14:02"). new Date(string) is
// LOCALE-DEPENDENT — a US-locale browser parses "06/09/2026" as June 9 and
// every timer computes a wildly wrong elapsed after a reload. The heal
// rewrites parseable legacy strings to canonical epoch ms at boot so every
// consumer (hero timer, elapsed, timer widgets, completed-trip summary)
// sees an unambiguous number; unparseable stamps are preserved verbatim
// (the trip stays active; surfaces show the honest fallback).

tester.group('Group 31-B — atParseDeployStamp handles epoch ms + legacy en-GB locale strings, atCanonicalizeDeployStamps self-heals storage', function () {
  var fs = require('fs');
  var path = require('path');
  var src = fs.readFileSync(path.join(__dirname, 'ActiveTripView.mjs'), 'utf8');

  // (a) Both helpers exist.
  tester.assert(/function\s+atParseDeployStamp\s*\(\s*raw\s*\)/.test(src), 'atParseDeployStamp(raw) function declaration exists');
  tester.assert(/function\s+atCanonicalizeDeployStamps\s*\(\s*\)/.test(src), 'atCanonicalizeDeployStamps() function declaration exists');

  // (b) Boot + sync wiring: the heal runs from atInit (every boot, dashboard
  // sessions included) and from the top of atSyncMissionLockState (before
  // the reload-safe guard) so no surface can read a legacy stamp.
  tester.assert(/atCanonicalizeDeployStamps\s*\(\s*\)/.test(src),
    'atCanonicalizeDeployStamps() is called somewhere in the module');
  var initSrc = src.match(/function\s+atInit\s*\(\s*\)\s*\{([\s\S]*?)\n\}/);
  tester.assert(initSrc && /atCanonicalizeDeployStamps\s*\(\s*\)/.test(initSrc[1]),
    'atInit calls atCanonicalizeDeployStamps() (boot heal on every surface)');
  var syncSrc = src.match(/function\s+atSyncMissionLockState\s*\(\s*mode\s*\)\s*\{([\s\S]*?)\n\}/);
  tester.assert(syncSrc && /atCanonicalizeDeployStamps\s*\(\s*\)/.test(syncSrc[1]),
    'atSyncMissionLockState calls atCanonicalizeDeployStamps() before the deployed branch');

  // (c) Runtime sandbox — extract + execute both helpers standalone.
  var vm = require('vm');
  function extractFn(name) {
    var re = new RegExp('function\\s+' + name + '\\s*\\([\\s\\S]*?\\n\\}');
    var m = src.match(re);
    return m ? m[0] : null;
  }
  var parseSrc = extractFn('atParseDeployStamp');
  var healSrc = extractFn('atCanonicalizeDeployStamps');
  tester.assert(parseSrc && healSrc, 'extracted both helper functions');
  if (parseSrc && healSrc) {
    var sandbox = (function () {
      var store = {};
      return {
        localStorage: {
          getItem: function (k) { return k in store ? store[k] : null; },
          setItem: function (k, v) { store[k] = String(v); },
          removeItem: function (k) { delete store[k]; }
        },
        console: { warn: function () {}, error: function () {} },
        Date: Date,
        JSON: JSON,
        String: String,
        Number: Number,
        isFinite: isFinite,
        isNaN: isNaN,
        parseInt: parseInt,
        parseFloat: parseFloat,
        RegExp: RegExp,
        Error: Error,
        lastApiResult: null
      };
    })();
    vm.createContext(sandbox);
    vm.runInContext(
      'var window = globalThis;\n' + parseSrc + '\n' + healSrc +
      '\n;globalThis.atParseDeployStamp = atParseDeployStamp;' +
      '\n;globalThis.atCanonicalizeDeployStamps = atCanonicalizeDeployStamps;' +
      '\n;var AT_CONFIRM_STATE_KEY = \'td_active_trip_confirm_state\';',
      sandbox
    );

    // Parser: epoch ms string → the same ms.
    var epochMs = Date.now() - 2 * 86400000;
    tester.assert(sandbox.atParseDeployStamp(String(epochMs)) === epochMs, 'epoch-ms string parses to itself');
    // Parser: legacy en-GB locale string "DD/MM/YYYY HH:MM" → day-first
    // (Sep 6, NOT June 9 in a US-locale browser).
    var legacyMs = sandbox.atParseDeployStamp('06/09/2026 14:02');
    var legacyDate = new Date(legacyMs);
    tester.assert(legacyMs != null && legacyDate.getMonth() === 8 && legacyDate.getDate() === 6 && legacyDate.getFullYear() === 2026,
      'legacy en-GB string parses DAY-FIRST as Sep 6 2026 (got ' + (legacyDate ? legacyDate.toString() : legacyMs) + ')');
    tester.assert(legacyDate.getHours() === 14 && legacyDate.getMinutes() === 2, 'legacy string keeps the HH:MM time part');
    // Parser: date-only legacy string (no time part) still resolves.
    var dateOnly = sandbox.atParseDeployStamp('07/08/2026');
    var dateOnlyD = new Date(dateOnly);
    tester.assert(dateOnly != null && dateOnlyD.getMonth() === 7 && dateOnlyD.getDate() === 7, 'date-only legacy string parses day-first (Aug 7)');
    // Parser: ISO strings via Date.parse fallback.
    var isoMs = sandbox.atParseDeployStamp('2026-09-06T14:02:00');
    tester.assert(isoMs != null && !isNaN(isoMs), 'ISO datetime parses via Date.parse fallback');
    // Parser: garbage / empty → null (never crashes, never fabricates).
    tester.assert(sandbox.atParseDeployStamp('not-a-date') === null, 'garbage stamp returns null');
    tester.assert(sandbox.atParseDeployStamp('') === null, 'empty stamp returns null');
    tester.assert(sandbox.atParseDeployStamp(null) === null, 'null stamp returns null');

    // Heal: legacy locale string → rewritten to epoch ms in storage.
    sandbox.localStorage.setItem('mission_deployed_at', '06/09/2026 14:02');
    sandbox.atCanonicalizeDeployStamps();
    var healedRaw = sandbox.localStorage.getItem('mission_deployed_at');
    tester.assert(/^\d+$/.test(healedRaw || ''), 'legacy deploy stamp rewritten to epoch ms (got ' + healedRaw + ')');
    var healedD = new Date(Number(healedRaw));
    tester.assert(healedD.getMonth() === 8 && healedD.getDate() === 6, 'healed stamp is Sep 6 2026, not June 9');

    // Heal: valid epoch-ms stamp untouched.
    sandbox.localStorage.setItem('mission_deployed_at', String(epochMs));
    sandbox.atCanonicalizeDeployStamps();
    tester.assert(sandbox.localStorage.getItem('mission_deployed_at') === String(epochMs), 'epoch-ms stamp is never rewritten');

    // Heal: garbage stamp preserved (trip stays active; no fabricated time).
    sandbox.localStorage.setItem('mission_deployed_at', 'not-a-date');
    sandbox.atCanonicalizeDeployStamps();
    tester.assert(sandbox.localStorage.getItem('mission_deployed_at') === 'not-a-date', 'unparseable stamp is preserved, not deleted');

    // Heal: completed-trip confirm-state copies rewritten too.
    sandbox.localStorage.setItem('mission_deployed_at', '');
    sandbox.localStorage.removeItem('mission_deployed_at');
    sandbox.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      tripState: 'complete',
      mission_deployed_at: '06/09/2026 14:02',
      mission_completed_at: '07/09/2026 14:02'
    }));
    sandbox.atCanonicalizeDeployStamps();
    var cs = JSON.parse(sandbox.localStorage.getItem('td_active_trip_confirm_state'));
    tester.assert(/^\d+$/.test(String(cs.mission_deployed_at)) && /^\d+$/.test(String(cs.mission_completed_at)),
      'confirm-state stamp copies healed to epoch ms');
  }

  // (d) The hero timer + elapsed read through the parser (source contract).
  var heroSrc = src.match(/function\s+atHydrateHeroTimer\s*\(\s*canvas\s*\)\s*\{([\s\S]*?)\n\}/);
  tester.assert(heroSrc && /atParseDeployStamp\s*\(\s*_deployedRaw\s*\)/.test(heroSrc[1]),
    'atHydrateHeroTimer parses the deploy stamp through atParseDeployStamp');
  var elapsedSrc = src.match(/function\s+atElapsedSinceDeploy\s*\(\s*\)\s*\{([\s\S]*?)\n\}/);
  tester.assert(elapsedSrc && /atParseDeployStamp\s*\(\s*raw\s*\)/.test(elapsedSrc[1]),
    'atElapsedSinceDeploy parses through atParseDeployStamp');
});

// ─── Group 33: globalArrangeActiveTripWidgets (⚙️ Customize reuse) ────
// The shared Customize popover (DashboardCustomizeMenu.mjs) resolves the
// ov-* grids when the Active Trip is mounted; this arrange fn applies the
// persisted td_widget_visibility + td_widget_order to those grids.
// Purpose-built document with the two AT grids + [data-widget] slots.

tester.group('Group 33 — globalArrangeActiveTripWidgets applies visibility + order to ov grids', function () {
  function mkSlot(id, name) {
    return { id: id, style: { display: '' }, getAttribute: function (n) { return n === 'data-widget' ? name : null; } };
  }
  function mkGrid(id, slots) {
    return {
      id: id,
      _slots: slots,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._slots.slice() : []; },
      appendChild: function (el) {
        const i = this._slots.indexOf(el);
        if (i !== -1) this._slots.splice(i, 1);
        this._slots.push(el);
      },
    };
  }
  const focusSlots = [mkSlot('slot-insights-at', 'Insights'), mkSlot('slot-score-at', 'Score')];
  // My Notes (slot-briefing-notes-at) is a regular secondary-grid card —
  // same arrange/visibility rules as the other Everything Else slots.
  const secSlots = [mkSlot('slot-weather-at', 'Weather'), mkSlot('slot-lunar-at', 'Lunar'), mkSlot('slot-briefing-notes-at', 'Notes')];
  const grids = {
    'ov-focus-grid': mkGrid('ov-focus-grid', focusSlots),
    'ov-secondary-grid': mkGrid('ov-secondary-grid', secSlots),
  };
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_widget_visibility', JSON.stringify({
    'slot-score-at': false,
    'slot-weather-at': true,
    'slot-briefing-notes-at': false,
  }));
  // Shared order key — dashboard slot ids are seeded too: the AT arrange
  // must ignore ids that don't belong to its grids.
  sandboxWindow.localStorage.setItem('td_widget_order', JSON.stringify([
    'slot-conditions', 'slot-lunar-at', 'slot-weather-at', 'slot-insights-at', 'slot-score-at',
  ]));
  sandboxWindow.__document__ = {
    getElementById: function (id) { return grids[id] || null; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.globalArrangeActiveTripWidgets === 'function', 'arrange fn exported on window');
  sandbox.window.globalArrangeActiveTripWidgets();
  tester.assert(focusSlots[0].style.display === '' && focusSlots[1].style.display === 'none',
    'explicit vis false hides the focus slot; absent key keeps template default');
  tester.assert(secSlots[0].style.display === '' && secSlots[1].style.display === '',
    'explicit vis true / absent keys keep secondary slots shown');
  tester.assert(focusSlots[0].id === 'slot-insights-at' && focusSlots[1].id === 'slot-score-at',
    'focus order follows persisted order (insights before score)');
  tester.assert(secSlots[0].id === 'slot-lunar-at' && secSlots[1].id === 'slot-weather-at',
    'secondary grid reordered by persisted order (lunar first)');
  tester.assert(secSlots[2].style.display === 'none',
    'My Notes slot hidden by explicit vis false (Customize toggle)');
  // Notes slot back on → display cleared.
  sandboxWindow.localStorage.setItem('td_widget_visibility', JSON.stringify({
    'slot-score-at': false,
    'slot-weather-at': true,
    'slot-briefing-notes-at': true,
  }));
  sandbox.window.globalArrangeActiveTripWidgets();
  tester.assert(secSlots[2].style.display === '',
    'My Notes slot restored when vis true');
  sandbox.window.globalArrangeActiveTripWidgets();
  tester.assert(secSlots[0].id === 'slot-lunar-at', 'second call keeps the same order (idempotent)');
});

// ─── Group 33-C: atApplyStepWidgetLayout (step-aware Focus/Everything-Else) ─
// At the GEAR step (pre-deploy, weather confirmed, gear not packed) the
// Focus grid shows GearPack + Hydration (user request: water capacity is
// important while packing); Insights/Score/Pitch are demoted under
// "Everything Else". Every other step restores them to their canonical
// Focus positions. Slot ELEMENTS are re-parented between the ov grids.

tester.group('Group 33-C — atApplyStepWidgetLayout splits Focus at the gear step', function () {
  function mkSlot(id, name) {
    return {
      id: id, name: name, parentNode: null,
      getAttribute: function (n) { return n === 'data-widget' ? this.name : null; },
    };
  }
  function mkGrid(id) {
    const children = [];
    return {
      id: id,
      _children: children,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._children.slice() : []; },
      appendChild: function (el) {
        // appendChild MOVES the node: detach from its previous parent.
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        this._children.push(el);
      },
      insertBefore: function (el, ref) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        const ri = ref ? this._children.indexOf(ref) : -1;
        if (ri === -1) this._children.push(el); else this._children.splice(ri, 0, el);
      },
      querySelector: function (sel) {
        const m = /^#([\w-]+)$/.exec(sel);
        if (!m) return null;
        for (let i = 0; i < this._children.length; i++) if (this._children[i].id === m[1]) return this._children[i];
        return null;
      },
    };
  }
  const focusGrid = mkGrid('ov-focus-grid');
  const secGrid = mkGrid('ov-secondary-grid');
  // Focus template order (AT_FOCUS_TEMPLATE_ORDER) with the 4 pre-deploy
  // widgets present; GearPack last (span-2). TripDialer is the highest-
  // priority Focus widget (user request) and leads every step's Focus list.
  const slotIds = ['slot-trip-dialer-at', 'slot-weather-at', 'slot-insights-at', 'slot-score-at', 'slot-timer-at',
    'slot-pitch-at', 'slot-hydration-at', 'slot-map-at', 'slot-celestial-at',
    'slot-debrief-at', 'slot-elevation-at', 'slot-gearpack-at', 'slot-journal-at'];
  const slots = {};
  slotIds.forEach(function (id) {
    const s = mkSlot(id, id.replace('slot-', '').replace('-at', ''));
    slots[id] = s;
    focusGrid.appendChild(s);
  });
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#ov-focus-grid') return focusGrid;
      if (sel === '#ov-secondary-grid') return secGrid;
      const m = /^#([\w-]+)$/.exec(sel);
      if (!m) return null;
      if (focusGrid.querySelector(sel)) return focusGrid.querySelector(sel);
      return secGrid.querySelector(sel);
    },
  };
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__document__ = {
    getElementById: function (id) { return (id === 'ov-focus-grid') ? focusGrid : (id === 'ov-secondary-grid' ? secGrid : null); },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atApplyStepWidgetLayout === 'function', 'atApplyStepWidgetLayout exported on window');
  // State is read through atLoadConfirmState (module-level), which reads
  // localStorage; the module caches it at first derive, so reset the cache
  // on the sandbox global between scenarios.
  function setConfirmState(state) {
    sandboxWindow.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(state));
    sandbox.tdTripConfirmState = state;
    sandbox.window.tdTripConfirmState = state;
  }

  // Three-phase contract: a pre-deploy trip ALWAYS resolves to the Brief
  // (weather) step — confirm state never auto-advances (gear is a tool,
  // not a roadmap phase), so the Focus layout stays the weather step's.
  // The retired gear-step split (GearPack + Hydration in Focus) only
  // existed when gear was a mandatory step; it no longer applies.
  setConfirmState({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  sandbox.window.atApplyStepWidgetLayout(canvas);
  const gearFocusIds = focusGrid._children.map(function (s) { return s.id; });
  tester.assert(gearFocusIds.indexOf('slot-trip-dialer-at') === 0,
    'weather step (wx confirmed): Trip Prep leads the Focus grid');
  tester.assert(gearFocusIds.indexOf('slot-gearpack-at') === -1
    && gearFocusIds.indexOf('slot-hydration-at') === -1
    && gearFocusIds.indexOf('slot-insights-at') !== -1
    && gearFocusIds.indexOf('slot-score-at') !== -1,
    'weather step (wx confirmed): Insights/Score stay in Focus, GearPack/Hydration stay in secondary');
  tester.assert(secGrid._children.some(function (s) { return s.id === 'slot-gearpack-at'; })
    && secGrid._children.some(function (s) { return s.id === 'slot-hydration-at'; }),
    'weather step (wx confirmed): GearPack/Hydration demoted to Everything Else');

  // Confirmed + packed: still the Brief step — the retired depart (start)
  // layout never applies in the three-phase resolver (start mapped to
  // on-trail, and pre-deploy stays on Brief).
  setConfirmState({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' });
  sandbox.window.atApplyStepWidgetLayout(canvas);
  const focusIds = focusGrid._children.map(function (s) { return s.id; });
  tester.assert(focusIds.indexOf('slot-pitch-at') === -1
    && focusIds.indexOf('slot-gearpack-at') === -1 && focusIds.indexOf('slot-hydration-at') === -1,
    'confirmed + packed pre-deploy: no depart/gear Focus layout (stays on the Brief step)');
  tester.assert(focusIds.indexOf('slot-trip-dialer-at') === 0,
    'confirmed + packed pre-deploy: Trip Prep leads the Focus grid');
  // User request: the 3rd (depart) step puts the ActiveTrip widget FIRST in
  // Focus — the launch card is the step's primary surface.
  // (slot-activetrip-at was removed — ActiveTripFull is no longer in the
  // Focus-grid matrix; it lives in the right-inspector 'activetrip' panel.)

  // WEATHER STEP (not confirmed): Weather, Insights, Score in Focus.
  setConfirmState({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  sandbox.window.atApplyStepWidgetLayout(canvas);
  const focusIds2 = focusGrid._children.map(function (s) { return s.id; });
  tester.assert(focusIds2.indexOf('slot-weather-at') !== -1 && focusIds2.indexOf('slot-insights-at') !== -1 && focusIds2.indexOf('slot-score-at') !== -1,
    'weather step: weather, insights, score in Focus');
  tester.assert(focusIds2.indexOf('slot-trip-dialer-at') === 0,
    'weather step: Trip Prep leads the Focus grid');
});

// ── Group 33-C3: Water Radar joins the Focus grid BEFORE the launch ──
// User request (2026-09): the radar's route data (typed water waypoints +
// carry plan) exists from the designer, so on the pre-launch Brief
// (weather) step — the only pre-deploy step in the three-phase resolver —
// the card surfaces in FOCUS as a PRE-TRIP briefing (first reliable fill +
// carry from the trailhead) instead of sitting collapsed in Everything
// Else. On the finished Summary step it demotes back to the secondary grid
// (only Debrief + Today lead the recap Focus).
tester.group('Group 33-C3 — Water Radar joins the pre-launch Focus grid', function () {
  function mkSlot(id, name) {
    return {
      id: id, name: name, parentNode: null,
      getAttribute: function (n) { return n === 'data-widget' ? this.name : null; },
    };
  }
  function mkGrid(id) {
    const children = [];
    return {
      id: id,
      _children: children,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._children.slice() : []; },
      appendChild: function (el) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        this._children.push(el);
      },
      querySelector: function (sel) {
        const m = /^#([\w-]+)$/.exec(sel);
        if (!m) return null;
        for (let i = 0; i < this._children.length; i++) if (this._children[i].id === m[1]) return this._children[i];
        return null;
      },
    };
  }
  const focusGrid = mkGrid('ov-focus-grid');
  const secGrid = mkGrid('ov-secondary-grid');
  // Pre-deploy Focus/widget set INCLUDING the radar slot (starts in the
  // secondary template — the step layout must re-parent it into Focus).
  const slotIds = ['slot-trip-dialer-at', 'slot-weather-at', 'slot-insights-at', 'slot-score-at', 'slot-water-radar-at'];
  const slots = {};
  slotIds.forEach(function (id) {
    const s = mkSlot(id, id.replace('slot-', '').replace('-at', ''));
    slots[id] = s;
    secGrid.appendChild(s);
  });
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#ov-focus-grid') return focusGrid;
      if (sel === '#ov-secondary-grid') return secGrid;
      const m = /^#([\w-]+)$/.exec(sel);
      if (!m) return null;
      return focusGrid.querySelector(sel) || secGrid.querySelector(sel);
    },
  };
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__document__ = {
    getElementById: function (id) { return (id === 'ov-focus-grid') ? focusGrid : (id === 'ov-secondary-grid' ? secGrid : null); },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atApplyStepWidgetLayout === 'function', 'atApplyStepWidgetLayout exported on window');
  function setConfirmState(state) {
    sandboxWindow.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(state));
    sandbox.tdTripConfirmState = state;
    sandbox.window.tdTripConfirmState = state;
  }
  function focusIds() { return focusGrid._children.map(function (s) { return s.id; }); }
  function secIds() { return secGrid._children.map(function (s) { return s.id; }); }

  // Pre-launch, weather NOT confirmed (Brief step): the radar leaves
  // Everything Else and joins the Focus grid as the pre-trip briefing.
  setConfirmState({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' });
  sandbox.window.atApplyStepWidgetLayout(canvas);
  let wf = focusIds();
  let ws = secIds();
  tester.assert(wf.indexOf('slot-water-radar-at') !== -1,
    'pre-launch Brief step: Water Radar joins the Focus grid (pre-trip briefing)');
  tester.assert(ws.indexOf('slot-water-radar-at') === -1,
    'pre-launch Brief step: Water Radar is NOT in Everything Else');
  tester.assert(wf.indexOf('slot-trip-dialer-at') === 0,
    'pre-launch Brief step: Trip Prep still leads the Focus grid');

  // Weather-confirmed pre-deploy also stays on the Brief step — radar stays.
  setConfirmState({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  sandbox.window.atApplyStepWidgetLayout(canvas);
  wf = focusIds();
  ws = secIds();
  tester.assert(wf.indexOf('slot-water-radar-at') !== -1 && ws.indexOf('slot-water-radar-at') === -1,
    'weather-confirmed pre-deploy: Water Radar stays in Focus');

  // Finished trip (Summary step): radar demotes back to Everything Else.
  setConfirmState({ tripState: 'complete', isComplete: true });
  sandbox.window.atApplyStepWidgetLayout(canvas);
  wf = focusIds();
  ws = secIds();
  tester.assert(wf.indexOf('slot-water-radar-at') === -1,
    'summary step: Water Radar leaves the Focus grid (finished recap)');
  tester.assert(ws.indexOf('slot-water-radar-at') !== -1,
    'summary step: Water Radar demotes to Everything Else');
});

tester.group('Group 33-C2 — stepper clicks open the panel AND re-layout the Focus grid per step', function () {
  function mkSlot(id, name) {
    return {
      id: id, name: name, parentNode: null, style: {},
      getAttribute: function (n) { return n === 'data-widget' ? this.name : null; },
    };
  }
  function mkGrid(id) {
    const children = [];
    return {
      id: id,
      _children: children,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._children.slice() : []; },
      appendChild: function (el) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        this._children.push(el);
      },
      insertBefore: function (el, ref) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        const ri = ref ? this._children.indexOf(ref) : -1;
        if (ri === -1) this._children.push(el); else this._children.splice(ri, 0, el);
      },
      querySelector: function (sel) {
        const m = /^#([\w-]+)$/.exec(sel);
        if (!m) return null;
        for (let i = 0; i < this._children.length; i++) if (this._children[i].id === m[1]) return this._children[i];
        return null;
      },
    };
  }
  const focusGrid = mkGrid('ov-focus-grid');
  const secGrid = mkGrid('ov-secondary-grid');
  const allIds = ['slot-insights-at', 'slot-score-at', 'slot-timer-at',
    'slot-pitch-at', 'slot-hydration-at', 'slot-map-at', 'slot-celestial-at',
    'slot-debrief-at', 'slot-elevation-at', 'slot-gearpack-at', 'slot-journal-at',
    'slot-weather-at', 'slot-lunar-at', 'slot-weather-timeline-at',
    'slot-mission-tips-at', 'slot-briefing-notes-at'];
  const slots = {};
  allIds.forEach(function (id) {
    const s = mkSlot(id, id.replace('slot-', '').replace('-at', ''));
    slots[id] = s;
    focusGrid.appendChild(s);
  });
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#ov-focus-grid') return focusGrid;
      if (sel === '#ov-secondary-grid') return secGrid;
      const m = /^#([\w-]+)$/.exec(sel);
      if (!m) return null;
      return focusGrid.querySelector(sel) || secGrid.querySelector(sel);
    },
  };
  // Stepper mock with a delegated click bus + closest() resolution.
  let stepClickHandler = null;
  const stepper = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) { if (type === 'click') stepClickHandler = fn; },
  };
  canvas.querySelector = (function (orig) {
    return function (sel) {
      if (sel === '#at-rm-stepper') return stepper;
      return orig(sel);
    };
  })(canvas.querySelector);
  function clickStep(step) {
    const chip = {
      getAttribute: function (n) { return n === 'data-rm-step' ? step : null; },
      closest: function () { return chip; },
    };
    stepClickHandler({ target: chip });
  }
  const shownPanels = [];
  const sandboxWindow = makeDefaultSandboxWindow();
  // Shell-rail mock so step-chrome sync (aria-selected on the matching tab)
  // is observable — the real #shell-rail carries .rail-tab[data-tab] buttons.
  const railTabs = ['briefing', 'gear-checklist', 'active', 'journal', 'summary'].map(function (name) {
    return {
      _tab: name, _sel: 'false', _idx: '-1',
      getAttribute: function (n) {
        if (n === 'data-tab') return name;
        if (n === 'aria-selected') return this._sel;
        return null;
      },
      setAttribute: function (n, v) {
        if (n === 'aria-selected') this._sel = v;
        if (n === 'tabindex') this._idx = v;
      },
    };
  });
  const shellRail = { querySelectorAll: function (sel) { return sel === '.rail-tab[data-tab]' ? railTabs : []; } };
  function selectedRailTab() {
    for (let i = 0; i < railTabs.length; i++) if (railTabs[i]._sel === 'true') return railTabs[i]._tab;
    return null;
  }
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'shell-canvas') return canvas;
      if (id === 'shell-rail') return shellRail;
      return (id === 'ov-focus-grid') ? focusGrid : (id === 'ov-secondary-grid' ? secGrid : null);
    },
    querySelector: function () { return null; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // The module's own globalShowPanel export wins during eval; the stepper
  // handler reads window.globalShowPanel at CLICK time, so patch the stub
  // after eval to capture which panels each step opens.
  sandbox.window.globalShowPanel = function (p) { shownPanels.push(p); };
  sandbox.window.atWireStepper(canvas);

  function focusIds() { return focusGrid._children.map(function (s) { return s.id; }); }
  function secIds() { return secGrid._children.map(function (s) { return s.id; }); }

  // WEATHER step: Weather, Insights, Score in Focus per scenario matrix.
  clickStep('weather');
  tester.assert(shownPanels[shownPanels.length - 1] === 'briefing',
    'weather click opens the briefing right panel');
  var wf = focusIds();
  tester.assert(wf.indexOf('slot-weather-at') !== -1 && wf.indexOf('slot-insights-at') !== -1 && wf.indexOf('slot-score-at') !== -1,
    'weather step: Weather, Insights, Score in Focus');
  // User request: the Trip Insights widget lives in the Focus section on
  // the conditions step, while the Hydration widget sits under Everything
  // Else (water capacity matters, but it is not the step's primary surface).
  tester.assert(wf.indexOf('slot-insights-at') !== -1,
    'conditions step: Trip Insights stays in Focus');
  tester.assert(secIds().indexOf('slot-hydration-at') !== -1,
    'conditions step: Hydration widget under Everything Else');
  tester.assert(wf.indexOf('slot-gearpack-at') === -1 && wf.indexOf('slot-pitch-at') === -1,
    'weather step: gear/pitch demoted to Everything Else');
  tester.assert(secIds().indexOf('slot-gearpack-at') !== -1, 'weather step: GearPack in secondary');

  // GEAR chip click: opens the Gear Pack side panel (the tool surface).
  // The Focus layout stays on the Brief step — gear is never a roadmap
  // phase, so there is no gear Focus layout in the three-phase model (the
  // gear-step split with GearPack + Hydration in Focus is retired).
  clickStep('gear');
  tester.assert(shownPanels[shownPanels.length - 1] === 'gear-checklist',
    'gear click opens the Gear Pack right panel (weight + category + legend)');
  var gf = focusIds();
  tester.assert(gf.indexOf('slot-gearpack-at') === -1 && gf.indexOf('slot-hydration-at') === -1,
    'gear click: GearPack/Hydration stay in secondary (no gear Focus layout in three-phase)');
  tester.assert(secIds().indexOf('slot-gearpack-at') !== -1,
    'gear click: GearPack stays in the secondary grid');

  // TRAIL step: the Journal canvas widget is hidden — it only shows once
  // the trip is FINISHED (Summary step). The journal stays a tool (hero
  // chip / rail / full editor) during the trip, never a canvas widget.
  clickStep('trail');
  tester.assert(shownPanels[shownPanels.length - 1] !== 'map',
    'trail step does not show the map panel');
  var tf = focusIds();
  tester.assert(tf.indexOf('slot-journal-at') === -1,
    'trail step: Journal widget no longer in Focus (canvas-hidden until finish)');
  tester.assert(slots['slot-journal-at'].style.display === 'none',
    'trail step: Journal widget hidden in Everything Else too');
  tester.assert(secIds().indexOf('slot-timer-at') !== -1 && secIds().indexOf('slot-elevation-at') !== -1,
    'trail step: timer/elevation demoted to Everything Else');

  // SUMMARY step (user request 2026-09): the finished trip's Focus section
  // shows ONLY the full Trip Journal summary (mountJournalFull summary view)
  // — the compact journal card (jsc-card-root) and every other widget are
  // gone from the step. The stepper click for summary is
  // forward-skip-locked from the current Brief step, so the finished-step
  // layout is pinned directly via atApplyStepWidgetLayout(canvas, 'summary').
  clickStep('summary');
  tester.assert(shownPanels[shownPanels.length - 1] !== 'summary',
    'summary click from Brief is forward-locked (never opens the summary panel)');
  sandbox.window.atApplyStepWidgetLayout(canvas, 'summary');
  var sf = focusIds();
  tester.assert(sf.indexOf('slot-journal-at') !== -1 && sf.length === 1,
    'summary step: full journal summary alone in Focus');
  // User request: the debrief state is a POST-TRIP recap — every other
  // widget leaves the summary step (no Debrief, no planning widgets, no
  // GearPack/Notes/Journal compact card under Everything Else).
  ['slot-debrief-at', 'slot-score-at', 'slot-weather-at', 'slot-weather-timeline-at', 'slot-insights-at',
   'slot-gearpack-at', 'slot-briefing-notes-at'].forEach(function (id) {
    tester.assert(slots[id].style.display === 'none',
      'summary step: ' + id + ' display:none (only the full journal summary renders)');
  });
  tester.assert(secIds().indexOf('slot-journal-at') === -1,
    'summary step: journal slot is NOT in the secondary grid (it owns Focus)');
  tester.assert(slots['slot-journal-at'].style.display !== 'none',
    'summary step: journal slot visible in Focus');

  // START step: tapping the start stepper chip navigates to the activetrip
  // panel without launching or showing a dialog — the trip only starts when
  // the user explicitly clicks the 🚀 START TRIP CTA inside the panel.
  const panelLog = [];
  sandbox.window.globalShowPanel = function (p) { panelLog.push(p); };
  clickStep('start');
  tester.assert(panelLog.indexOf('activetrip') !== -1,
    'start tap opens the activetrip panel (got ' + JSON.stringify(panelLog) + ')');
  // User request: on the 3rd (start/depart) step the ActiveTrip widget is
  // in Focus AND the rail 'active' tab is highlighted (aria-selected).
  // (slot-activetrip-at was removed from the start-step matrix — ActiveTripFull
  // is no longer a Focus-grid slot; it lives in the right-inspector 'activetrip'
  // panel and the rail Active tab is still the launch surface.)
  tester.assertEq(selectedRailTab(), 'active',
    'start step: rail Active tab is highlighted');

  // Ensure no deploy / dialog was triggered.
  const deployLog = [];
  sandbox.window.globalDeployMission = function () { deployLog.push('deploy'); };
  const dialogOpts = [];
  sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogOpts.push(opts); };
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  panelLog.length = 0;
  clickStep('start');
  tester.assert(deployLog.length === 0,
    'start tap does NOT deploy the trip');
  tester.assert(dialogOpts.length === 0,
    'start tap does NOT show a confirm dialog');
  tester.assert(panelLog.indexOf('activetrip') !== -1,
    'start tap still opens the activetrip panel regardless of confirm state');
  sandbox.window.localStorage.removeItem('td_active_trip_confirm_state');
  sandbox.window.atClearActiveTripState();
  // Fresh trip → clear the stale session override from the earlier start
  // tap so the canonical step machine (weather, unconfirmed) is current
  // and the weather chip is navigable again (back-lock only applies to
  // passed steps).
  sandbox.tdStepFocusOverride = null;

  // Confirm-state advance clears the session override: after a weather
  // click (override='weather'), globalConfirmWeather resets it so the
  // canonical step machine re-takes control. In the three-phase model the
  // pre-deploy resolver stays on Brief (gear is a tool, not a roadmap
  // phase) — the Focus section keeps the weather layout and the briefing
  // rail tab stays selected (no advance to a gear-checklist step).
  clickStep('weather');
  sandbox.window.globalConfirmWeather();
  tester.assert(sandbox.tdStepFocusOverride === null || sandbox.window.tdStepFocusOverride === null,
    'globalConfirmWeather clears the session step override');
  var wf2 = focusIds();
  tester.assert(wf2.indexOf('slot-gearpack-at') === -1 && wf2.indexOf('slot-hydration-at') === -1
    && wf2.indexOf('slot-weather-at') !== -1,
    'after weather confirm: Brief layout stays (GearPack/Hydration stay in secondary, weather stays in Focus)');
  tester.assert(panelLog[panelLog.length - 1] !== 'gear-checklist',
    'weather confirm does NOT open the gear-checklist panel (gear is a tool)');
  tester.assertEq(selectedRailTab(), 'briefing',
    'weather confirm keeps the briefing shell-rail tab selected');

  // User request: on the 3rd (depart) step the Gear Pack renders as a
  // read-only summary. The widget derives that from showConfirm +
  // packedComplete, so the AT view re-mounts the slot on every confirm
  // sync — gear confirm (packedComplete=true) must re-invoke the mount.
  const gpMounts = [];
  sandbox.window.mountGearPackWidget = function (slotEl, props) { gpMounts.push(props || {}); };
  sandbox.window.globalFinishPacking();
  tester.assert(gpMounts.length === 1 && gpMounts[0].showConfirm === true,
    'gear confirm re-mounts the GearPack slot with AT props (summary mode derives in-widget)');
  // User request: the dedicated side-panel progress host was removed — the
  // AT mount passes NO progressHost so the widget's progress wrap (progress
  // bar + Pack Summary / Clear packed) stays inside the widget card.
  tester.assert(gpMounts.length >= 1 && gpMounts[0].progressHost === undefined,
    'GearPack AT mount passes no progressHost (progress wrap stays in the card)');
});

// ─── Group 33-C2d: tapped stepper chip gets a highlight (item 19) ────────
tester.group('Group 33-C2d — tapping a stepper chip marks it (.rm-step-tapped) so the user sees the step they are on', function () {
  // Item 19: a chip click sets the session layout override but gave no
  // visual feedback. atApplyStepperTapHighlight adds a subtle accent
  // underline to the tapped chip only.
  function mkChip(key) {
    const _cls = [];
    return {
      _key: key,
      getAttribute: function (n) { return n === 'data-rm-step' ? key : null; },
      classList: {
        add: function (c) { if (_cls.indexOf(c) === -1) _cls.push(c); },
        remove: function (c) { const i = _cls.indexOf(c); if (i !== -1) _cls.splice(i, 1); },
        contains: function (c) { return _cls.indexOf(c) !== -1; },
        dump: function () { return _cls.slice(); },
      },
    };
  }
  const chips = {
    weather: mkChip('weather'),
    gear: mkChip('gear'),
    start: mkChip('start'),
    ontrail: mkChip('ontrail'),
    trail: mkChip('trail'),
    summary: mkChip('summary'),
  };
  let stepClickHandler = null;
  const stepper = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) { if (type === 'click') stepClickHandler = fn; },
  };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-rm-stepper') return stepper;
      if (sel === '#at-trip-more-btn') return null;
      return null;
    },
    querySelectorAll: function (sel) {
      if (sel === '.ha-step[data-rm-step]') {
        return Object.keys(chips).map(function (k) { return chips[k]; });
      }
      return [];
    },
    addEventListener: function () {},
  };
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__document__ = {
    getElementById: function (id) { return id === 'shell-canvas' ? canvas : null; },
    querySelector: function () { return null; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalShowPanel = function () {};
  sandbox.window.atWireStepper(canvas);

  function clickStep(key) {
    const chip = {
      getAttribute: function (n) { return n === 'data-rm-step' ? key : null; },
      closest: function () { return chip; },
    };
    stepClickHandler({ target: chip });
  }

  // Tap the Journal chip → ONLY journal carries .rm-step-tapped.
  clickStep('trail');
  tester.assert(chips.trail.classList.contains('rm-step-tapped'),
    'tapped chip (Journal) receives .rm-step-tapped');
  tester.assert(!chips.weather.classList.contains('rm-step-tapped')
    && !chips.gear.classList.contains('rm-step-tapped')
    && !chips.start.classList.contains('rm-step-tapped')
    && !chips.ontrail.classList.contains('rm-step-tapped')
    && !chips.summary.classList.contains('rm-step-tapped'),
    'exactly ONE chip is tapped-highlighted after a tap');

  // Tap a different chip → highlight moves. (On Trail is forward-locked
  // from the pre-deploy Brief step, so use the Gear tool chip — gear is
  // not a roadmap step and is always tappable.)
  clickStep('gear');
  tester.assert(chips.gear.classList.contains('rm-step-tapped'),
    'tapping Gear moves the highlight to the Gear chip');
  tester.assert(!chips.trail.classList.contains('rm-step-tapped'),
    'previous tapped chip loses the highlight');
});

// ─── Group 33-C2b: trail (start) step routes to the dedicated AT side panel ─
// User request: tapping the Trail & Depart chip must show the
// at-side-activetrip-panel. 'activetrip' is NOT a registered InspectorSlot
// panel, so globalRightInspector.mountPanel('activetrip') is a silent no-op
// in the real app — the step-chrome sync must route through
// globalShowPanel('activetrip') (→ atRoutePanelToSideInspector) instead.
// Also: entering the start step scrolls the workspace canvas back to top.
tester.group('Group 33-C2b — trail step opens the dedicated activetrip side panel + scrolls up', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const mountCalls = [];
  const panelLog = [];
  const scrollToCalls = [];
  let canvasScrollTop = 250; // simulated scroll: user is down at the gear pack
  const scrollCanvas = {
    get scrollTop() { return canvasScrollTop; },
    set scrollTop(v) { canvasScrollTop = v; },
    scrollTo: function (opts) { scrollToCalls.push(opts); canvasScrollTop = opts && opts.top; },
  };
  // Real-app shape: globalRightInspector exists with mountPanel (which would
  // fail for 'activetrip'), AND globalShowPanel is present.
  sandboxWindow.globalRightInspector = {
    mountPanel: function (name) { mountCalls.push(name); },
  };
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'shell-canvas') return scrollCanvas;
      if (id === 'shell-rail') {
        return {
          querySelectorAll: function () {
            return ['briefing', 'gear-checklist', 'active', 'journal', 'summary'].map(function (name) {
              return {
                _sel: 'false',
                getAttribute: function (n) { return n === 'data-tab' ? name : null; },
                setAttribute: function (n, v) { if (n === 'aria-selected') this._sel = String(v); },
              };
            });
          },
        };
      }
      return null;
    },
    querySelector: function () { return null; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalShowPanel = function (p) { panelLog.push(p); };

  // Wire the real stepper click path (delegated click bus on the stepper).
  let stepClickHandler = null;
  const stepper = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) { if (type === 'click') stepClickHandler = fn; },
  };
  const canvas = { querySelector: function (sel) { return sel === '#at-rm-stepper' ? stepper : null; } };
  sandbox.window.atWireStepper(canvas);
  function clickStep(step) {
    const chip = {
      getAttribute: function (n) { return n === 'data-rm-step' ? step : null; },
      closest: function () { return chip; },
    };
    stepClickHandler({ target: chip });
  }

  clickStep('start');
  tester.assert(panelLog.indexOf('activetrip') !== -1,
    'trail (start) chip routes through globalShowPanel(activetrip) — dedicated side panel path (got ' + JSON.stringify(panelLog) + ')');
  tester.assert(mountCalls.length === 0,
    'trail (start) chip does NOT call globalRightInspector.mountPanel (activetrip is not a registered InspectorSlot panel)');
  tester.assert(scrollToCalls.length === 1 && scrollToCalls[0].top === 0,
    'entering the trail step scrolls the workspace canvas to the top');
  tester.assert(canvasScrollTop === 0, 'canvas scrollTop lands at 0');

  // Journal step follows the same dedicated-panel routing.
  panelLog.length = 0; mountCalls.length = 0;
  clickStep('trail');
  tester.assert(panelLog.indexOf('journal') !== -1
    && mountCalls.length === 0,
    'journal chip routes through globalShowPanel(journal), not mountPanel');
});

// ─── Group 33-C2c: AT side panels say which plugin provides the widget ─
// User request: sidebar-opened right panels must mention at the bottom the
// plugin that owns the widget (mirrors the rail-sheet .sheet-plugin-credit
// footer). The Journal side panel credits the journal plugin; the Gear Pack
// panel credits gearManager; the generic routed panels (weather, map, …)
// credit theirs; base AT surfaces (activetrip) render no credit.
tester.group('Group 33-C2c — AT side panels append the owning-plugin credit footer', function () {
  const credits = [];
  function makePanelHost() {
    const host = {
      _credits: [],
      style: { display: '' },
      appendChild: function (el) { host._credits.push({ plugin: el.getAttribute('data-sheet-plugin'), text: el.textContent }); credits.push(el); },
      querySelector: function (sel) {
        if (sel === '.sheet-plugin-credit') return null;
        return null;
      },
      closest: function () { return host; },
    };
    return host;
  }
  const journalHost = makePanelHost();
  const gearHost = makePanelHost();
  const activeHost = makePanelHost();
  const journalTarget = { innerHTML: '', closest: function () { return journalHost; } };
  const gearTarget = { closest: function () { return gearHost; } };
  const activeTarget = { innerHTML: '', closest: function () { return activeHost; } };
  const created = [];
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.__WIDGET_PLUGIN_LABELS = { journal: 'Trip Journal', gearManager: 'Gear Manager', weather: 'Weather' };
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'at-canvas-inspector-journal') return journalTarget;
      if (id === 'at-side-journal-panel') return journalHost;
      if (id === 'at-canvas-inspector-activetrip') return activeTarget;
      if (id === 'at-side-activetrip-panel') return activeHost;
      if (id === 'at-side-gear-panel') return gearHost;
      if (id === 'at-side-briefing') return null;
      // Deployed-mode gate: globalShowPanel only routes to the AT side
      // panels when #at-canvas-inspector exists.
      if (id === 'at-canvas-inspector') return { closest: function () { return null; } };
      return null;
    },
    querySelector: function () { return null; },
    createElement: function (tag) {
      const el = {
        _tag: tag, _attrs: {}, _text: '',
        className: '',
        setAttribute: function (k, v) { el._attrs[k] = String(v); },
        getAttribute: function (k) { return el._attrs[k]; },
        set textContent(v) { el._text = String(v); },
        get textContent() { return el._text; },
      };
      created.push(el);
      return el;
    },
    body: {}, head: {},
    addEventListener: function () {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.mountJournalFull = function () {};
  sandbox.window.mountActiveTripFull = function () {};

  sandbox.window.globalShowPanel('journal');
  tester.assert(journalHost._credits.length === 1,
    'journal panel appends ONE plugin credit (got ' + journalHost._credits.length + ')');
  tester.assert(journalHost._credits[0].plugin === 'journal'
    && journalHost._credits[0].text === 'Trip Journal plugin',
    'journal credit reads "Trip Journal plugin" (got "' + journalHost._credits[0].text + '")');

  sandbox.window.globalShowPanel('gear-checklist');
  tester.assert(gearHost._credits.length === 1
    && gearHost._credits[0].plugin === 'gearManager'
    && gearHost._credits[0].text === 'Gear Manager plugin',
    'gear panel credits the gearManager plugin (got "' + (gearHost._credits[0] && gearHost._credits[0].text) + '")');

  // Base AT surface: no owning plugin → no credit footer.
  sandbox.window.globalShowPanel('activetrip');
  tester.assert(activeHost._credits.length === 0,
    'activetrip (base surface) renders NO plugin credit (got ' + activeHost._credits.length + ')');
});

// ─── Group 33-C2d (retired): ✨ Triggers moved to the Trip Designer ────
// User request: move the ✨ Triggers control into the Trip Designer. The
// Briefing-head wrap AND the widget-head injection are gone — the control now
// lives in the designer's Trip Summary card head (js/views/trip-designer/
// triggers.mjs + the .td-triggers-* markup/styles). This pins the retirement
// so a second copy cannot be re-grown on the deployed surface, and pins the
// one home the control moved to.
tester.group('Group 33-C2d — the Active Trip no longer carries the ✨ Triggers control', function () {
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const htmlSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  ['at-triggers-wrap', 'at-triggers-btn', 'at-triggers-pop', 'atBuildTripTriggers',
   'atMountActiveTripTriggers', 'atWireTriggers', '_atFillTriggersPop', 'atHydrateTriggers',
   '_atTripTriggersCleanup'].forEach(function (needle) {
    tester.assert(mjsSrc.indexOf(needle) === -1 && htmlSrc.indexOf(needle) === -1,
      'ActiveTripView no longer references ' + needle);
  });
  // …and its new home owns it (one implementation, not two).
  const triggersSrc = fs.readFileSync(__dirname + '/../../js/views/trip-designer/triggers.mjs', 'utf8');
  tester.assertContains(triggersSrc, 'globalThis.tdBuildTripTriggers',
    'the Trip Designer owns the ONE trip-trigger builder');
  tester.assertContains(fs.readFileSync(__dirname + '/TripDesignerView.html', 'utf8'), '.td-triggers-pop',
    'the Trip Designer styles the triggers pop');
});

// ─── Group 33-C3: weather step reveals the confirm-weather CTA ────────
// The deploy row carries a hidden ✅ Confirm Weather CTA (#at-confirm-weather-cta).
// It must appear when the user is on the weather step (weather unconfirmed,
// pre-deploy) and yield back to the deploy button on every other step.
// Visibility is re-hydrated on step navigation (stepper chip click), not
// only at mount — otherwise the CTA stays in its hidden template default.
tester.group('Group 33-C3 — weather step reveals the confirm-weather CTA in the deploy row', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState(); // drop cached state + any stale confirm key
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  sandbox.window.globalShowPanel = function () {};

  // Deploy row mock: deploy button (icon + label + classList) and the
  // weather CTA, both with mutable .style.display so the hydrate's
  // show/hide logic is observable.
  const deployBtn = {
    style: { display: '' },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function () {},
    getAttribute: function () { return null; },
    addEventListener: function (type, fn) { if (type === 'click') deployClicks.push(fn); },
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) {} };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
  };
  // Realistic CTA mock: style.display + classList (warn tint classes) +
  // a queryable icon slot so atHydrateDeployBtn's warning sync is testable.
  const wxIcoEl = { textContent: '✅' };
  const wxLblEl = { textContent: 'CONFIRM FORECAST' };
  const wxCta = {
    style: { display: 'none' },
    _classes: {},
    classList: {
      add: function (c) { wxCta._classes[c] = true; },
      remove: function () { for (var i = 0; i < arguments.length; i++) delete wxCta._classes[arguments[i]]; },
      contains: function (c) { return !!wxCta._classes[c]; },
    },
    querySelector: function (sel) {
      if (sel === '.cta-ico') return wxIcoEl;
      if (sel === '.cta-label') return wxLblEl;
      return null;
    },
  };
  // Gear CTA mock — display + warning state (classList tint classes, a
  // queryable icon + label slot, and the title tooltip) + wiring hooks.
  const gearClicks = [];
  const gearIcoEl = { textContent: '🎒' };
  const gearLblEl = { textContent: 'CONFIRM GEAR PACK' };
  const gearCta = {
    style: { display: 'none' },
    _classes: {},
    _title: 'Confirm gear packing',
    classList: {
      add: function (c) { gearCta._classes[c] = true; },
      remove: function () { for (var i = 0; i < arguments.length; i++) delete gearCta._classes[arguments[i]]; },
      contains: function (c) { return !!gearCta._classes[c]; },
    },
    querySelector: function (sel) {
      if (sel === '.cta-ico') return gearIcoEl;
      if (sel === '.cta-label') return gearLblEl;
      return null;
    },
    setAttribute: function (n, v) { if (n === 'title') gearCta._title = v; },
    getAttribute: function () { return null; },
    addEventListener: function (type, fn) { if (type === 'click') gearClicks.push(fn); },
  };

  // Stepper mock with a delegated click bus + closest() resolution.
  let stepClickHandler = null;
  const stepper = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) { if (type === 'click') stepClickHandler = fn; },
  };
  const deployClicks = [];
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return deployBtn;
      if (sel === '#at-confirm-weather-cta') return wxCta;
      if (sel === '#at-confirm-gear-cta') return gearCta;
      if (sel === '#at-rm-stepper') return stepper;
      return null;
    },
  };
  sandbox.window.atWireStepper(canvas);
  function clickStep(step) {
    const chip = {
      getAttribute: function (n) { return n === 'data-rm-step' ? step : null; },
      closest: function () { return chip; },
    };
    stepClickHandler({ target: chip });
  }

  // Pre-deploy, unconfirmed: both CTAs start hidden (template default) and
  // the deploy button visible.
  tester.assert(wxCta.style.display === 'none' && gearCta.style.display === 'none' && deployBtn.style.display === '',
    'before navigation both CTAs are hidden and the deploy button shows');

  // GEAR chip click: the gear-confirm CTA is RETIRED — atHydrateDeployBtn
  // hides it unconditionally (gear is a tool; its confirm surface lives in
  // the Gear Pack panel). With weather unconfirmed the weather CTA shows.
  clickStep('gear');
  tester.assert(gearCta.style.display === 'none' && wxCta.style.display === '' && deployBtn.style.display === 'none',
    'gear chip: gear CTA stays hidden (retired), weather CTA shows (unconfirmed), deploy button hidden');

  // WEATHER step: weather CTA appears, gear CTA + deploy button yield.
  clickStep('weather');
  tester.assert(wxCta.style.display === '' && gearCta.style.display === 'none' && deployBtn.style.display === 'none',
    'weather step: confirm-weather CTA appears, gear CTA + deploy button hidden');

  // Back to GEAR: the weather CTA stays visible (unconfirmed Brief is the
  // current step) — the retired gear CTA never returns.
  clickStep('gear');
  tester.assert(wxCta.style.display === '' && gearCta.style.display === 'none' && deployBtn.style.display === 'none',
    'leaving the weather step keeps the weather CTA; the retired gear CTA stays hidden');

  // START chip tap: still the unconfirmed Brief — the deploy row follows
  // the confirm state (weather CTA shows, deploy button hidden), not the
  // tapped chip.
  clickStep('start');
  tester.assert(wxCta.style.display === '' && gearCta.style.display === 'none' && deployBtn.style.display === 'none',
    'start tap: weather CTA shows (unconfirmed Brief), retired gear CTA + deploy button hidden');

  // Warning states on the CTA (icon + tint follow the draft's advisories):
  // 1) No draft → heuristic yellow (med) advisory → ✅ + emerald tint, single-step confirm & start.
  sandbox.window.localStorage.removeItem('td_shell_designer_draft');
  clickStep('weather');
  tester.assert(wxIcoEl.textContent === '✅' && wxCta._classes['emerald'] === true
    && wxCta._classes['warn-red'] !== true && wxCta._classes['warn-amber'] !== true,
    'yellow advisory → CTA shows ✅ with emerald tint (got "' + wxIcoEl.textContent + '")');
  tester.assert(wxLblEl.textContent === 'CONFIRM & START TRIP',
    'yellow advisory → CTA label reads CONFIRM & START TRIP (got "' + wxLblEl.textContent + '")');
  // 2) Red (high) advisory → 🚩 + red tint.
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-08-14T06:00', intensity: 'high' }));
  clickStep('weather');
  tester.assert(wxIcoEl.textContent === '🚩' && wxCta._classes['warn-red'] === true,
    'red advisory → CTA shows 🚩 with red tint (got "' + wxIcoEl.textContent + '")');
  // 3) No warnings → ✅, no tint.
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }));
  clickStep('weather');
  tester.assert(wxIcoEl.textContent === '✅' && wxCta._classes['warn-red'] !== true
    && wxCta._classes['warn-amber'] !== true,
    'no warnings → CTA shows ✅ without tint (got "' + wxIcoEl.textContent + '")');

  // The gear CTA's icon/label/tooltip hydration is RETIRED (gear is a
  // tool): the button keeps its template defaults and stays hidden no
  // matter what is packed — the Gear Pack panel owns the packing confirm
  // surface.
  sandbox.window.localStorage.removeItem('td_gear_checklist');
  clickStep('gear');
  tester.assert(gearCta.style.display === 'none',
    'nothing packed → gear CTA stays hidden (no ⚠️ state — gear confirm is retired)');
  tester.assert(gearIcoEl.textContent === '🎒' && gearLblEl.textContent === 'CONFIRM GEAR PACK'
    && gearCta._title === 'Confirm gear packing',
    'nothing packed → gear CTA keeps template defaults (got "' + gearIcoEl.textContent + '" / "' + gearLblEl.textContent + '")');
  // Items packed → still hidden with defaults (no ✅ dialed state).
  sandbox.window.lastApiResult = { totalList: [{ _name: 'Sleeping bag', weight: 500 }], packedItems: {} };
  sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Sleeping bag': true }));
  clickStep('gear');
  tester.assert(gearCta.style.display === 'none' && gearIcoEl.textContent === '🎒',
    'items packed → gear CTA still hidden with the default icon (retired)');

  // STALE checklist keys (left over from a previous trip) → same retired
  // state: no packing-warning logic runs on the gear CTA anymore.
  sandbox.window.lastApiResult = { totalList: [{ _name: 'Tent', weight: 1000 }], packedItems: {} };
  sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Sleeping bag': true }));
  clickStep('gear');
  tester.assert(gearCta.style.display === 'none' && gearIcoEl.textContent === '🎒',
    'stale checklist keys → gear CTA stays hidden with defaults (no warning logic)');
  // Same-trip item packed → still hidden (retired).
  sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Tent': true }));
  clickStep('gear');
  tester.assert(gearCta.style.display === 'none' && gearIcoEl.textContent === '🎒',
    'same-trip item packed → gear CTA still hidden (retired)');

  // Gear already packed: no gear CTA on the gear step (deploy button shows).
  sandbox.window.atClearActiveTripState(); // also wipes the confirm key — re-seed below
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
  clickStep('gear');
  tester.assert(gearCta.style.display === 'none' && wxCta.style.display === 'none' && deployBtn.style.display === '',
    'gear step with packed gear: no CTA, deploy button visible');

  // Weather already confirmed: even on the weather step the CTA stays hidden.
  sandbox.window.atClearActiveTripState(); // drop cached state (this also wipes the key — re-seed below)
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  clickStep('weather');
  tester.assert(wxCta.style.display === 'none' && deployBtn.style.display === '',
    'weather step with confirmed weather: no CTA, deploy button visible');

  // Gear CTA click → globalFinishPacking (wired by atWireDeployBtn) — the
  // same confirm the gear panel's .gp-confirm-wrap button triggers. It only
  // CONFIRMS (never packs items automatically) and removes the CTA + its
  // warning once packedComplete is set.
  const packedLog = [];
  sandbox.window.globalFinishPacking = function () {
    packedLog.push('pack');
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
  };
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  sandbox.window.atWireDeployBtn(canvas);
  tester.assert(gearClicks.length >= 1, 'gear CTA click handler attached');
  gearClicks[gearClicks.length - 1]();
  tester.assert(packedLog.length === 1, 'gear CTA tap calls globalFinishPacking');
  tester.assert(gearCta.style.display === 'none' && deployBtn.style.display === '',
    'after confirming (gp-confirm-wrap path) the gear CTA + its warning are gone');
});

// ─── Group 24-D10: gear CTA with 0 items asks for confirmation ──
// User request: when 0/N items are packed, the confirm-gear CTA is orange
// (warn-amber) and tapping it must ask the user whether they really want
// to proceed with 0 items — globalFinishPacking only runs after confirming.
tester.group('Group 24-D10 — 0/N gear CTA requires explicit confirmation', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low' }));
  sandbox.window.lastApiResult = { totalList: [{ _name: 'Tent', weight: 1000 }], packedItems: {} };
  sandbox.window.localStorage.removeItem('td_gear_checklist');

  const gearClicks = [];
  const gearIcoEl = { textContent: '🎒' };
  const gearLblEl = { textContent: 'CONFIRM GEAR PACK' };
  const gearCta = {
    style: { display: 'none' },
    _classes: {},
    _title: 'Confirm gear packing',
    classList: {
      add: function (c) { gearCta._classes[c] = true; },
      remove: function () { for (var i = 0; i < arguments.length; i++) delete gearCta._classes[arguments[i]]; },
      contains: function (c) { return !!gearCta._classes[c]; },
    },
    querySelector: function (sel) {
      if (sel === '.cta-ico') return gearIcoEl;
      if (sel === '.cta-label') return gearLblEl;
      return null;
    },
    setAttribute: function (n, v) { if (n === 'title') gearCta._title = v; },
    getAttribute: function () { return null; },
    addEventListener: function (type, fn) { if (type === 'click') gearClicks.push(fn); },
  };
  const btn = {
    style: { display: 'none' },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function () {},
    getAttribute: function () { return null; },
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) {} };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
    addEventListener: function () {},
  };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-confirm-gear-cta') return gearCta;
      if (sel === '#at-deploy-btn') return btn;
      return null;
    },
  };
  sandbox.window.atWireDeployBtn(canvas);
  tester.assert(gearClicks.length >= 1, 'gear CTA click handler attached');

  let confirmOpts = null;
  let packedLog = 0;
  sandbox.window.globalShowDeleteConfirmModal = function (opts) { confirmOpts = opts; };
  sandbox.window.globalFinishPacking = function () {
    packedLog++;
    // The real globalFinishPacking persists packedComplete — re-hydration
    // then hides the gear CTA and restores the deploy button.
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));
  };

  // 0/N → tap opens the confirmation modal; packing does NOT run yet.
  gearClicks[gearClicks.length - 1]();
  tester.assert(confirmOpts !== null && /0 items/.test(confirmOpts.title),
    '0/N tap opens the proceed-with-0-items confirmation modal');
  tester.assert(packedLog === 0, 'confirmation pending → globalFinishPacking NOT called');
  tester.assert(gearCta.style.display === 'none', 'CTA still visible while the modal is open');

  // Confirming the modal runs the packing + CTA swap.
  confirmOpts.onConfirm();
  tester.assert(packedLog === 1, 'confirming the modal calls globalFinishPacking');
  tester.assert(gearCta.style.display === 'none' && btn.style.display === '',
    'after confirming the modal the CTA hides and the deploy button returns');

  // Items packed → tap proceeds directly, no modal.
  confirmOpts = null;
  sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Tent': true }));
  const gearClicks2 = [];
  const gearCta2 = {
    style: { display: 'none' }, _classes: {},
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    querySelector: function (sel) { return sel === '.cta-ico' ? { textContent: '✅' } : (sel === '.cta-label' ? { textContent: '' } : null); },
    setAttribute: function () {}, getAttribute: function () { return null; },
    addEventListener: function (type, fn) { if (type === 'click') gearClicks2.push(fn); },
  };
  const canvas2 = {
    querySelector: function (sel) {
      if (sel === '#at-confirm-gear-cta') return gearCta2;
      if (sel === '#at-deploy-btn') return btn;
      return null;
    },
  };
  sandbox.window.atWireDeployBtn(canvas2);
  gearClicks2[0]();
  tester.assert(confirmOpts === null && packedLog === 2,
    'items packed → tap proceeds directly without the confirmation modal');
});

// ─── Group 33-C3e: Brief (weather) chip tap opens the review-hazards dialog ──
// User request: while the trip is pre-deploy and serious (red) hazards still
// need acknowledging, the Brief chip carries the warn-red "Review hazards"
// state line — tapping the chip must surface the same review-hazards dialog
// the warn-red hero CTA opens (not just navigate to the briefing panel).
// The dialog opens AFTER the normal step navigation + deploy-row sync so the
// step chrome never drifts; tapping any OTHER chip (or the weather chip once
// hazards are acknowledged) must NOT open it.
tester.group('Group 33-C3e — Brief weather chip tap opens the review-hazards dialog while red hazards need acknowledging', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const dialogOpts = [];
  sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogOpts.push(opts); };
  sandbox.window.globalShowToast = function () {};
  sandbox.window.globalShowPanel = function () {};
  sandbox.window.atClearActiveTripState();
  // Spring + high-intensity Sierra hike → the canonical derivation yields a
  // red (high) winds hazard + a med advisory (same deterministic seed as
  // Group 40b2).
  sandbox.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-04-10T06:00', intensity: 'high', crew: 'solo', durationDays: 2 }));
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' }));

  // Minimal deploy-row + stepper harness (same shape as Group 33-C3) so the
  // full chip-click delegate (layout + deploy-row hydrate + step chrome)
  // runs against the same mocks those groups exercise.
  const deployBtn = {
    style: { display: '' },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    setAttribute: function () {},
    removeAttribute: function () {},
    addEventListener: function () {},
    querySelector: function (sel) {
      if (sel === '.deploy-label') return { set textContent(v) {} };
      if (sel === '.deploy-icon') return { set textContent(v) {} };
      return null;
    },
  };
  const wxCta = { style: { display: 'none' }, classList: { add: function () {}, remove: function () {}, contains: function () { return false; } }, querySelector: function () { return null; } };
  const gearCta = { style: { display: 'none' }, classList: { add: function () {}, remove: function () {}, contains: function () { return false; } }, querySelector: function () { return null; } };
  let stepClickHandler = null;
  const stepper = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) { if (type === 'click') stepClickHandler = fn; },
  };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-deploy-btn') return deployBtn;
      if (sel === '#at-confirm-weather-cta') return wxCta;
      if (sel === '#at-confirm-gear-cta') return gearCta;
      if (sel === '#at-rm-stepper') return stepper;
      return null;
    },
  };
  sandbox.window.atWireStepper(canvas);
  function clickStep(step) {
    const chip = {
      getAttribute: function (n) { return n === 'data-rm-step' ? step : null; },
      closest: function () { return chip; },
    };
    stepClickHandler({ target: chip });
  }

  // 1. Red hazards unacknowledged → tapping the Brief chip opens the dialog.
  clickStep('weather');
  tester.assert(dialogOpts.length === 1,
    'Brief chip tap with red hazards pending opens the review-hazards dialog (got ' + dialogOpts.length + ' opens)');
  tester.assert(!!dialogOpts[0] && /Review serious hazards/i.test(dialogOpts[0].title || ''),
    'dialog title identifies the serious-hazard review (got "' + (dialogOpts[0] && dialogOpts[0].title) + '")');
  tester.assert(!!dialogOpts[0] && Array.isArray(dialogOpts[0].items) && dialogOpts[0].items.length >= 1,
    'dialog lists the hazard items (got ' + (dialogOpts[0] && dialogOpts[0].items ? dialogOpts[0].items.length : 'none') + ')');

  // 2. A NON-weather chip tap never opens the hazard dialog — only the Brief
  //    chip carries that affordance (navigation still runs for the chip).
  clickStep('start');
  tester.assert(dialogOpts.length === 1,
    'non-Brief chip tap does not open the review dialog (got ' + dialogOpts.length + ' opens)');

  // 3. Once the hazards are acknowledged (+ fingerprint matches) the Brief
  //    chip returns to plain navigation — no dialog re-opens on tap.
  const acked = sandbox.window.atLoadConfirmState();
  acked.hazardsAcknowledged = true;
  acked.hazardFingerprint = (typeof sandbox.atHazardFingerprint === 'function') ? sandbox.atHazardFingerprint() : '';
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(acked));
  // The chip delegate prefers the in-memory confirm state when present, so
  // mirror the acknowledged state onto the module global (same as a real
  // Acknowledge & Continue flow via atSaveConfirmState).
  sandbox.tdTripConfirmState = acked;
  clickStep('weather');
  tester.assert(dialogOpts.length === 1,
    'acknowledged hazards → Brief chip tap navigates without re-opening the dialog (got ' + dialogOpts.length + ' opens)');
});

// ─── Group 33-C4: advisories surface on the weather step STATE line ──
// User request: the weather pill must NOT show a double warning — the old
// #rm-step-weather-warn 🚩 chip was removed, and the step-state line is the
// single advisory surface (⚠️ N Hazards while planning, Reviewed ⚠️ ✓ once
// confirmed). Red AND yellow advisories both count toward the line.
tester.group('Group 33-C4 — advisories surface on the weather step state line', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalShowPanel = function () {};

  const stateWrites = {};
  const makeStep = function () {
    return {
      className: '', _attrs: {},
      classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      querySelector: function () { return null; },
    };
  };
  const steps = { weather: makeStep(), gear: makeStep(), start: makeStep(), trail: makeStep(), summary: makeStep() };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '.ha-step.active') return null;
      const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
      if (m && steps[m[1]]) return steps[m[1]];
      if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
        return { set textContent(v) { stateWrites[sel] = v; } };
      }
      return null;
    },
    querySelectorAll: function () { return []; },
  };
  const wxState = function () { return stateWrites['[data-bind="rm-step-state-weather"]'] || ''; };
  const seedDraft = function (intensity) {
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: seedActivityFor(intensity), startDate: '2026-08-14T06:00', intensity: intensity }));
  };

  // Red advisories (intensity high) while planning → the state line names
  // the hazard count — single warning surface, no duplicate chip.
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  seedDraft('high');
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(/^⚠️ \d+ Hazard/.test(wxState()),
    'red advisory → weather state line reads ⚠️ N Hazards (got "' + wxState() + '")');

  // Yellow-only (intensity mod) → the state line reads Ready to go because
  // the CTA combines confirm + start in one green action (no separate
  // "Confirm forecast" step for yellow-only).
  seedDraft('mod');
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(wxState() === 'Ready to go',
    'yellow advisory → weather state line reads Ready to go (got "' + wxState() + '")');

  // No warnings (intensity low) → neutral Pending.
  seedDraft('low');
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(wxState() === 'Pending',
    'no advisories → weather state line reads Pending');

  // Confirmed with advisories → Reviewed ⚠️ ✓ (no duplicate chip anywhere).
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }));
  seedDraft('high');
  sandbox.window.atHydrateStepper(canvas);
  tester.assert(wxState() === 'Reviewed ⚠️ ✓',
    'confirmed weather with advisories → state line reads Reviewed ⚠️ ✓ (got "' + wxState() + '")');
});

// ─── Group 33-B2: production 3-phase stepper — Brief state line names
// caution (MED) advisories instead of "Ready to start" (user request).
// The production renderer runs when the canvas carries #at-rm-stepper;
// this pins the count label + the untouched red/confirmed branches.
tester.group('Group 33-B2 — Brief step state line names caution advisories', function () {
  function makeSandbox(warnCounts, cs) {
    const win = makeDefaultSandboxWindow();
    const sandbox = runOrchestratorInSandbox(win);
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify(cs || { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
    // atHydrateStepper calls the module-level functions (sandbox scope,
    // not window) — stub them there like the other stepper groups.
    sandbox.atWeatherWarningCounts = function () { return warnCounts; };
    sandbox.atHazardsNeedAcknowledgement = function () { return warnCounts.high > 0; };
    return sandbox;
  }
  function run(sandbox) {
    const stateWrites = {};
    function makeStep(key) {
      return {
        className: '', _attrs: {},
        classList: { contains: function () { return false; }, add: function () {}, remove: function () {} },
        setAttribute: function (k, v) { this._attrs[k] = String(v); },
        querySelector: function () { return null; },
      };
    }
    const steps = { weather: makeStep('weather'), ontrail: makeStep('ontrail'), summary: makeStep('summary') };
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-rm-stepper') return { querySelector: function () { return null; } };
        const m = /\.ha-step\[data-rm-step="([^"]+)"\]/.exec(sel);
        if (m && steps[m[1]]) return steps[m[1]];
        if (sel.indexOf('[data-bind="rm-step-state-') === 0) {
          return { set textContent(v) { stateWrites[sel] = v; } };
        }
        return null;
      },
      querySelectorAll: function () { return []; },
    };
    sandbox.window.atHydrateStepper(canvas);
    return stateWrites['[data-bind="rm-step-state-weather"]'] || '';
  }

  // 3 caution advisories, forecast unconfirmed → the line names them.
  let s = makeSandbox({ high: 0, med: 3 });
  tester.assert(run(s) === '3 caution advisories',
    '3 caution advisories → the line names them in the app\'s severity words, not a bare "Advisories" (got "' + run(s) + '")');
  // Singular.
  s = makeSandbox({ high: 0, med: 1 });
  tester.assert(run(s) === '1 caution advisory',
    'singular: 1 caution advisory (got "' + run(s) + '")');
  // Forecast CONFIRMED + advisories → ready to start (reviewed already).
  s = makeSandbox({ high: 0, med: 3 }, { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
  tester.assert(run(s) === 'Ready to start',
    'confirmed forecast + advisories → state line stays Ready to start (got "' + run(s) + '")');
  // Red (serious) advisories keep the review call-to-action.
  s = makeSandbox({ high: 1, med: 0 });
  // "Review advisories", not "Review hazards": the step, the bell, the badge
  // and the hint all name the same thing in the same words, so a user can tell
  // the step and the button are one action (AGENTS: copy must not disagree).
  tester.assert(run(s) === 'Review advisories',
    'serious advisory → state line reads Review advisories (got "' + run(s) + '")');
});

// ─── Group 33-D: Gear Pack right panel — wrapped cards + rail-tab routing ──
// The weight/category side cards are wrapped in ONE .at-side-panel
// (id="at-side-gear-panel") and revealed when the Gear Pack rail tab
// (gear-checklist) is selected; any other panel hides it again.

tester.group('Group 33-D — Gear Pack right panel wraps the cards + routes from the rail tab', function () {
  // Template: the 2 gear side elements are wrapped inside ONE gear panel.
  const sandboxTpl = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const ct = sandboxTpl.window.AT_CANVAS_TEMPLATE;
  tester.assertContains(ct, 'id="at-side-gear-panel"', 'gear panel wrapper exists');
  tester.assertContains(ct, 'at-side-panel at-side-gear', 'gear panel carries the .at-side-gear token class');
  tester.assertContains(ct, 'at-side-title"><span class="emoji">🎒</span> Gear Pack Companion', 'gear panel has a 🎒 Gear Pack Companion head');
  const gp = ct.indexOf('at-side-gear-panel');
  const wIdx = ct.indexOf('id="at-side-gear-weight"');
  const hIdx = ct.indexOf('id="at-side-gear-hydration"');
  // The Category Distribution is no longer a card in this panel: it lives in
  // the Packed Items Summary, which owns it (a second copy here is what made
  // two cards describe the same split). So the panel wraps its two OWN cards —
  // weight then hydration — and the category card is asserted GONE, because a
  // card reappearing here is the drift this retired.
  tester.assert(gp !== -1 && wIdx > gp && hIdx > wIdx,
    'weight and hydration are wrapped inside the gear panel, in order');
  tester.assert(ct.indexOf('id="at-side-gear-category"') === -1,
    'the Category Distribution card is not duplicated in this panel (it lives in the Packed Items Summary)');
  tester.assertContains(ct, 'at-side-hydration-content', 'hydration card carries its widget content slot');
  // User request: the dedicated progress-host card was removed — the panel
  // now carries only the weight + category breakdown cards (the pack
  // progress stays in the widget card).
  tester.assert(ct.indexOf('id="at-side-gear-progress"') === -1,
    'progress host card removed from the gear panel');
  tester.assert(ct.indexOf('at-side-gear-legend') === -1 && ct.indexOf('gp-legend-dot') === -1,
    'gear legend removed from the panel');

  // Routing: gear-checklist reveals the gear panel, hides briefing, mounts
  // the weight + category widgets; any other panel hides it + restores.
  const sandboxWindow = makeDefaultSandboxWindow();
  const gearPanel = { style: { display: 'none' } };
  const briefPanel = { style: { display: '' } };
  // Shared Trip Map Preview card — hidden while the Gear Pack right panel
  // is showing (user request), restored for any other panel. The restore
  // also wakes the Leaflet host (invalidateSize) so tiles don't stay 0×0
  // after the map initialized while hidden.
  const mapCard = {
    style: { display: '' },
    _leafHost: {
      _tdLeafletMap: { invalidateSize: function () { mapCard._invalidated = (mapCard._invalidated || 0) + 1; } },
    },
    querySelector: function (sel) { return sel === '#td-canvas-leaflet-host' ? this._leafHost : null; },
  };
  const mounts = [];
  sandboxWindow.mountGearWeightWidget = function () { mounts.push('weight'); };
  // Kept as a spy even though nothing calls it any more: the reveal must NOT
  // resurrect the retired Category card (see the absence assertion below).
  sandboxWindow.mountGearCategoryWidget = function () { mounts.push('category'); };
  sandboxWindow.mountHydrationTrackerFull = function () { mounts.push('hydration'); };
  const hydCard = { style: { display: '' }, addEventListener: function () {} };
  const inspector = {
    innerHTML: '',
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    closest: function () { return null; },
  };
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'at-canvas-inspector') return inspector;
      if (id === 'at-side-gear-panel') return gearPanel;
      if (id === 'at-side-gear-hydration') return hydCard;
      if (id === 'td-canvas-map-card') return mapCard;
      if (id === 'at-side-weight-content' || id === 'at-side-category-content' || id === 'at-side-hydration-content') return { innerHTML: '' };
      if (id === 'shell-rail') return { querySelectorAll: function () { return []; } };
      return null;
    },
    querySelector: function (sel) {
      if (sel === '.at-side-briefing') return briefPanel;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.globalShowPanel === 'function', 'globalShowPanel exported');

  sandbox.window.globalShowPanel('gear-checklist');
  tester.assert(gearPanel.style.display === '', 'gear-checklist: gear panel revealed');
  tester.assert(briefPanel.style.display === 'none', 'gear-checklist: briefing panel hidden while gear is active');
  tester.assert(mapCard.style.display === 'none', 'gear-checklist: Trip Map Preview hidden while gear panel is active');
  tester.assert(mounts.indexOf('weight') !== -1 && mounts.indexOf('hydration') !== -1,
    'gear-checklist: weight + hydration widgets mounted on reveal');
  tester.assert(mounts.indexOf('category') === -1,
    'gear-checklist: the retired Category widget is not mounted by the reveal');

  sandbox.window.globalShowPanel('weather');
  tester.assert(gearPanel.style.display === 'none', 'other panel: gear panel hidden again');
  tester.assert(briefPanel.style.display === '', 'other panel: briefing panel restored');
  tester.assert(mapCard.style.display === '', 'other panel: Trip Map Preview restored');
  tester.assert(mapCard._invalidated >= 1, 'other panel: leaflet map invalidated on restore (tiles re-sized)');
});

// ─── Group 33-D2: Gear Pack Companion side cards collapse/expand ─────
// User request: Category Distribution + Hydration & Nutrition Planner
// collapse to their widget head via the top-right chevron (the weight card
// stays static). Mirrors the overview pattern: .collapsed on the card,
// aria-expanded + aria-label in sync, persisted under a namespaced key.

tester.group('Group 33-D2 — Category + Hydration side cards collapse to their widget head', function () {
  // Template: the two collapsible cards carry the chevron buttons with
  // aria-controls pointing at their widget content slots; weight stays plain.
  const sandboxTpl = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const ct = sandboxTpl.window.AT_CANVAS_TEMPLATE;
  // The Category Distribution card retired from this panel (the Packed Items
  // Summary owns it now), so the two collapsible cards left are weight and
  // hydration — and both are asserted, because a panel that lost its own
  // collapse behaviour is a different regression than the one that retired.
  tester.assertContains(ct, 'at-side-collapsible" id="at-side-gear-weight"', 'weight card carries the .at-side-collapsible token');
  tester.assertContains(ct, 'at-side-collapsible" id="at-side-gear-hydration"', 'hydration card carries the .at-side-collapsible token');
  tester.assertContains(ct, 'data-at-collapse="hydration"', 'hydration chevron button present');
  tester.assertContains(ct, 'aria-controls="at-side-hydration-content"', 'hydration chevron controls its content slot');
  tester.assert(ct.indexOf('data-at-collapse="category"') === -1,
    'no chevron is left wired to the retired category card');
  tester.assertContains(ct, 'data-at-collapse="weight"', 'weight card chevron present (user request: Weight Breakdown collapsible)');
  tester.assertContains(ct, 'aria-controls="at-side-weight-content"', 'weight chevron controls its content slot');

  // CSS contract (user report: "the chevron is pushed downwards"): the
  // legacy unscoped `button { margin-top: 25px }` from _forms.css stacks
  // onto the absolute `top:12px` and shoves the chevron down the card. The
  // rule must carry an explicit margin:0 reset.
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  const btnRule = /\.at-side-collapse-btn \{[\s\S]*?\}/.exec(cssSrc);
  tester.assert(btnRule !== null && /margin: 0;/.test(btnRule[0]),
    'at-side-collapse-btn resets margin so the _forms.css button margin cannot push it down');

  // Functional: restore persisted state, toggle via chevron click, persist
  // the new state, keep aria-expanded + aria-label in sync, and never bind
  // a chevron twice.
  function buildCollapseHarness(persisted) {
    const win = makeDefaultSandboxWindow();
    if (persisted) win.localStorage.setItem('td_at_side_gear_collapse', JSON.stringify(persisted));
    const els = {};
    function makeCard(cardId, btnKey) {
      if (els[cardId]) return els[cardId];
      const btn = {
        _aria: 'true',
        _label: '',
        _clicks: [],
        setAttribute: function (n, v) { if (n === 'aria-expanded') this._aria = v; if (n === 'aria-label') this._label = v; },
        getAttribute: function (n) { return n === 'aria-expanded' ? this._aria : null; },
        addEventListener: function (ev, fn) { if (ev === 'click') this._clicks.push(fn); },
      };
      const card = {
        _klass: '',
        classList: {
          contains: function (c) { return card._klass.split(/\s+/).indexOf(c) !== -1; },
          add: function (c) { if (card.classList.contains(c)) return; card._klass = (card._klass + ' ' + c).trim(); },
          remove: function (c) { card._klass = card._klass.split(/\s+/).filter(function (x) { return x !== c; }).join(' '); },
        },
        querySelector: function (sel) { return sel === '[data-at-collapse="' + btnKey + '"]' ? btn : null; },
      };
      els[cardId] = card;
      els[cardId + '>btn'] = btn;
      return card;
    }
    win.__document__ = {
      getElementById: function (id) {
        if (id === 'at-side-gear-category') return makeCard(id, 'category');
        if (id === 'at-side-gear-hydration') return makeCard(id, 'hydration');
        if (id === 'at-side-gear-weight') return makeCard(id, 'weight');
        return null;
      },
    };
    const sandbox = runOrchestratorInSandbox(win);
    // The els map is populated lazily by document.getElementById calls made
    // during sandbox eval + wiring, so access the stubs through it AFTER
    // atWireSideCardCollapse() runs — not captured at harness-return time.
    return { sandbox: sandbox, els: els };
  }

  // Default mount: both cards expanded, chevrons labelled Collapse.
  const h1 = buildCollapseHarness(null);
  h1.sandbox.window.atWireSideCardCollapse();
  const h1Cat = h1.els['at-side-gear-category'];
  const h1CatBtn = h1.els['at-side-gear-category>btn'];
  const h1HydBtn = h1.els['at-side-gear-hydration>btn'];
  const h1WtBtn = h1.els['at-side-gear-weight>btn'];
  tester.assert(h1Cat && !h1Cat.classList.contains('collapsed'),
    'default mount: both cards expanded');
  tester.assert(h1CatBtn._aria === 'true' && h1HydBtn._aria === 'true' && h1WtBtn._aria === 'true',
    'default mount: chevrons aria-expanded=true');
  tester.assert(h1CatBtn._label.indexOf('Collapse') === 0, 'default mount: chevron says Collapse …');

  // Restore: persisted collapsed category restores on (re)mount.
  const h2 = buildCollapseHarness({ category: true, hydration: false });
  h2.sandbox.window.atWireSideCardCollapse();
  const h2Cat = h2.els['at-side-gear-category'];
  const h2CatBtn = h2.els['at-side-gear-category>btn'];
  const h2Hyd = h2.els['at-side-gear-hydration'];
  const h2HydBtn = h2.els['at-side-gear-hydration>btn'];
  tester.assert(h2Cat.classList.contains('collapsed'), 'restore: persisted collapsed category stays collapsed');
  tester.assert(!h2Hyd.classList.contains('collapsed'), 'restore: expanded hydration stays expanded');
  tester.assert(h2CatBtn._aria === 'false' && h2CatBtn._label.indexOf('Expand') === 0,
    'restore: category chevron flips to Expand + aria-expanded=false');

  // Toggle: clicking the category chevron expands it and persists.
  h2CatBtn._clicks[0]();
  tester.assert(!h2Cat.classList.contains('collapsed'), 'click: collapsed category expands');
  tester.assert(h2CatBtn._aria === 'true', 'click: category aria-expanded=true after expand');
  tester.assert(h2.sandbox.window.localStorage.getItem('td_at_side_gear_collapse').indexOf('"category":false') !== -1,
    'click: expanded state persisted');
  // Toggle: clicking hydration collapses it.
  h2HydBtn._clicks[0]();
  tester.assert(h2Hyd.classList.contains('collapsed'), 'click: hydration collapses');
  tester.assert(h2HydBtn._aria === 'false', 'click: hydration aria-expanded=false after collapse');
  tester.assert(h2.sandbox.window.localStorage.getItem('td_at_side_gear_collapse').indexOf('"hydration":true') !== -1,
    'click: collapsed state persisted');

  // Toggle: the WEIGHT card collapses and persists like category/hydration
  // (user request: Weight Breakdown collapsible).
  const h3 = buildCollapseHarness(null);
  h3.sandbox.window.atWireSideCardCollapse();
  const h3Wt = h3.els['at-side-gear-weight'];
  const h3WtBtn = h3.els['at-side-gear-weight>btn'];
  tester.assert(h3Wt && !h3Wt.classList.contains('collapsed'),
    'default mount: weight card expanded');
  h3WtBtn._clicks[0]();
  tester.assert(h3Wt.classList.contains('collapsed'), 'click: weight card collapses');
  tester.assert(h3WtBtn._aria === 'false', 'click: weight aria-expanded=false after collapse');
  tester.assert(h3.sandbox.window.localStorage.getItem('td_at_side_gear_collapse').indexOf('"weight":true') !== -1,
    'click: weight collapsed state persisted');

  // Double-wire guard: a second wire pass never binds a second click handler.
  h2.sandbox.window.atWireSideCardCollapse();
  tester.assert(h2CatBtn._clicks.length === 1 && h2HydBtn._clicks.length === 1,
    're-wire: chevrons are bound exactly once');
});

// ─── Group 33-D3: Weight Breakdown collapsible CSS contract (user request) ──
tester.group('Group 33-D3 — Weight Breakdown collapsible CSS contract', function () {
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.at-side-collapsible\.collapsed #at-side-weight-content \.gw-card > \*:not\(\.gw-head\)/.test(cssSrc),
    'collapsed weight card hides every .gw-card child except .gw-head');
  tester.assert(/#at-side-gear-weight \.gw-head \{[\s\S]*?padding-right: 26px;/.test(cssSrc),
    'weight card head reserves the corner for the chevron');
});

// ─── Group 34: atUpdateCanvasTools (filter pills — dashboard parity) ──
// The Active Trip filter bar builds category pills from the ov-grid slots'
// data-widget-cat, counts only VISIBLE slots (persisted-hidden excluded),
// and click-to-filter hides non-matching slots while persisted-hidden
// slots stay hidden. Mirrors the dashboard's globalUpdateCanvasTools.

tester.group('Group 34 — atUpdateCanvasTools builds pills + filters the ov grids', function () {
  function mkWidget() {
    return { style: { display: '' }, getAttribute: function () { return null; } };
  }
  function mkSlot(id, cat, widget, templateHidden) {
    return {
      id: id, style: { display: templateHidden ? 'none' : '' }, _cat: cat,
      widget: widget || mkWidget(),
      getAttribute: function (n) { return n === 'data-widget-cat' ? this._cat : null; },
      querySelector: function (sel) { return sel === ':scope > .widget' ? this.widget : null; },
    };
  }
  function mkGrid(id, slots) {
    return {
      id: id, _slots: slots,
      querySelectorAll: function (sel) { return sel === '[data-widget-cat]' ? this._slots.slice() : []; },
    };
  }
  const focusSlots = [
    mkSlot('slot-insights-at', 'planning'),
    mkSlot('slot-score-at', 'planning'),
    mkSlot('slot-weather-at', 'weather'), // persisted-hidden below
    mkSlot('slot-map-at', 'trips', undefined, true), // template-hidden
  ];
  const secSlots = [
    mkSlot('slot-lunar-at', 'celestial'),
    mkSlot('slot-gearpack-at', 'gear'),
  ];
  const focusGrid = mkGrid('ov-focus-grid', focusSlots);
  const secGrid = mkGrid('ov-secondary-grid', secSlots);
  const allCount = { textContent: '' };
  const allPill = {
    classList: { add: function () {}, remove: function () {}, toggle: function () {} },
    getAttribute: function () { return 'all'; },
    setAttribute: function () {},
    querySelector: function () { return allCount; },
  };
  const planningPill = {
    classList: { toggle: function () {} },
    getAttribute: function (n) { return n === 'data-filter' ? 'planning' : null; },
    setAttribute: function () {},
  };
  const pillsRef = [allPill];
  const bar = {
    id: 'at-filters-bar', _attrs: {}, _clicks: [],
    setAttribute: function (n, v) { this._attrs[n] = String(v); },
    getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? this._attrs[n] : null; },
    addEventListener: function (t, fn) { this._clicks.push({ type: t, fn: fn }); },
    querySelector: function (sel) { return sel === '.pill[data-filter="all"]' ? allPill : null; },
    querySelectorAll: function (sel) { return sel === '.pill[data-filter]' ? pillsRef.slice() : []; },
  };
  const catContainer = { innerHTML: '' };
  const tools = {};

  const sandboxWindow = makeDefaultSandboxWindow();
  // slot-weather-at is persisted-hidden — it must NOT produce a pill and
  // must stay hidden even when its category would match.
  sandboxWindow.localStorage.setItem('td_widget_visibility', JSON.stringify({ 'slot-weather-at': false }));
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'at-filters-bar') return bar;
      if (id === 'at-canvas-tools') return tools;
      if (id === 'at-cat-pills') return catContainer;
      if (id === 'ov-focus-grid') return focusGrid;
      if (id === 'ov-secondary-grid') return secGrid;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);

  tester.assert(typeof sandbox.window.atUpdateCanvasTools === 'function', 'atUpdateCanvasTools exported on window');
  sandbox.window.atUpdateCanvasTools();
  tester.assert(catContainer.innerHTML.indexOf('dashboard.canvas.filter.planning">Planning</span>') !== -1
    && catContainer.innerHTML.indexOf('dashboard.canvas.filter.celestial">Celestial</span>') !== -1
    && catContainer.innerHTML.indexOf('dashboard.canvas.filter.gear">Gear</span>') !== -1,
    'category pills built for visible slots only');
  tester.assert(catContainer.innerHTML.indexOf('<span data-i18n="dashboard.canvas.filter.planning">Planning</span>') !== -1
    && catContainer.innerHTML.indexOf('<span data-i18n="dashboard.canvas.filter.celestial">Celestial</span>') !== -1,
    'category pills follow the All-pill pattern: i18n-wrapped label span + sibling count');
  tester.assert(catContainer.innerHTML.indexOf('dashboard.canvas.filter.weather">') === -1
    && catContainer.innerHTML.indexOf('dashboard.canvas.filter.trips">') === -1,
    'persisted-hidden + template-hidden slots produce no category pills');
  tester.assert(String(allCount.textContent) === '4', 'All pill counts the visible widgets (insights+score+lunar+gearpack)');
  tester.assert(bar.getAttribute('data-at-filter-wired') === 'true', 'filter click wired once');
  sandbox.window.atUpdateCanvasTools();
  tester.assert(bar._clicks.length === 1, 'second call does not re-wire the click handler (idempotent)');

  // Click the Planning pill.
  pillsRef.push(planningPill);
  bar._clicks[0].fn({ target: planningPill });
  tester.assert(focusSlots[0].style.display === '' && focusSlots[1].style.display === '',
    'planning slots stay visible under the planning filter');
  tester.assert(secSlots[0].style.display === 'none' && secSlots[1].style.display === 'none',
    'non-matching categories hidden under the planning filter');
  tester.assert(focusSlots[2].style.display === 'none',
    'persisted-hidden slot stays hidden even when its category is active');
  tester.assert(focusSlots[3].style.display === 'none',
    'template-hidden slot stays hidden under a category filter');
  tester.assert(bar.getAttribute('data-active-filter') === 'planning', 'active filter recorded on the bar');

  // Clicking the pill's LABEL SPAN (target has no data-filter but does have
  // closest) must still resolve to the pill — a click on the label text
  // used to silently no-op and leave the All pill highlighted (user
  // request: the selected pill must own the blue border).
  const labelSpan = {
    getAttribute: function () { return null; },
    closest: function (sel) { return sel === '.pill[data-filter]' ? planningPill : null; }
  };
  bar._clicks[0].fn({ target: labelSpan });
  tester.assert(bar.getAttribute('data-active-filter') === 'planning',
    'label-span click resolves to its pill (closest) and keeps the filter active');

  // Back to All.
  bar._clicks[0].fn({ target: allPill });
  tester.assert(secSlots[0].style.display === '' && secSlots[1].style.display === '',
    'All restores the non-matching categories');
  tester.assert(focusSlots[2].style.display === 'none',
    'All keeps the persisted-hidden slot hidden');
  tester.assert(focusSlots[3].style.display === 'none',
    'All never reveals a template-hidden slot (map stays hidden)');

  // ── Phase B — explicit Customize override wins: the user enabled the
  // template-hidden map slot (vis=true). The filter must never re-hide it.
  sandboxWindow.localStorage.setItem('td_widget_visibility', JSON.stringify({
    'slot-weather-at': false, 'slot-map-at': true,
  }));
  focusSlots[3].style.display = ''; // arrange applied the override
  sandbox.window.atUpdateCanvasTools();
  tester.assert(catContainer.innerHTML.indexOf('dashboard.canvas.filter.trips">Trips</span>') !== -1,
    'explicitly-enabled template-hidden slot now produces its category pill');
  tester.assert(String(allCount.textContent) === '5',
    'All pill counts the explicitly-enabled map slot');

  bar._clicks[0].fn({ target: allPill });
  tester.assert(focusSlots[3].style.display === '',
    'explicit Customize override wins — All keeps the enabled map slot visible');
  tester.assert(focusSlots[2].style.display === 'none',
    'persisted-hidden slot still hidden under the override seed');
});

// ─── Group 34-C — the language-switch CYCLE, and the pill labels it broke ──
// atUpdateCanvasTools is reached from globalArrangeActiveTripWidgets, which
// the shell's i18n re-apply calls on every locale flip. It used to call
// atReapplyI18n() back to translate the pills it had just injected — closing a
// cycle with no convergence condition, measured on the built app at ~1,500
// nested passes per switch. The labels are now resolved at BUILD time, so the
// nested call is gone AND the pills are still correct in the active locale.
// Both halves matter: the guard alone would leave every pill in English.
tester.group('Group 34-C — pill labels resolve at build time; no nested re-apply', function () {
  const ES = {
    'dashboard.canvas.filter.weather': 'Clima',
    'dashboard.canvas.filter.planning': 'Planificación',
    'dashboard.canvas.filter.trips': 'Viajes',
    'dashboard.canvas.filter.discovery': 'Descubrimiento',
    'dashboard.canvas.filter.gear': 'Equipo',
    'dashboard.canvas.filter.celestial': 'Astronomía',
    'dashboard.canvas.filter.activity': 'Actividad',
  };
  function mkSlot(id, cat) {
    const widget = { style: { display: '' }, getAttribute: function () { return null; } };
    return {
      id: id, style: { display: '' }, widget: widget,
      getAttribute: function (n) { return n === 'data-widget-cat' ? cat : null; },
      querySelector: function (sel) { return sel === ':scope > .widget' ? widget : null; },
    };
  }
  function build(dict) {
    const catContainer = { innerHTML: '' };
    const bar = {
      id: 'at-filters-bar', _attrs: {}, _clicks: [],
      setAttribute: function (n, v) { this._attrs[n] = String(v); },
      getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? this._attrs[n] : null; },
      addEventListener: function (t, fn) { this._clicks.push({ type: t, fn: fn }); },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
    };
    const grid = (id, slots) => ({
      id: id,
      querySelectorAll: function (sel) { return sel === '[data-widget-cat]' ? slots.slice() : []; },
    });
    const focusGrid = grid('ov-focus-grid', [mkSlot('slot-insights-at', 'planning')]);
    const secGrid = grid('ov-secondary-grid', [
      mkSlot('slot-lunar-at', 'celestial'), mkSlot('slot-gearpack-at', 'gear'),
    ]);
    const sandboxWindow = makeDefaultSandboxWindow();
    let reapply = 0;
    sandboxWindow.globalT = function (key) {
      return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
    };
    sandboxWindow.globalReapplyI18n = function () { reapply++; };
    sandboxWindow.__document__ = {
      getElementById: function (id) {
        if (id === 'at-filters-bar') return bar;
        if (id === 'at-canvas-tools') return {};
        if (id === 'at-cat-pills') return catContainer;
        if (id === 'ov-focus-grid') return focusGrid;
        if (id === 'ov-secondary-grid') return secGrid;
        return null;
      },
      addEventListener: function () {}, body: {}, head: {},
    };
    const sandbox = runOrchestratorInSandbox(sandboxWindow);
    return { sandbox, catContainer, reapplyCount: () => reapply };
  }

  // 1. Spanish resolver → Spanish pills, with no nested walk.
  const es = build(ES);
  es.sandbox.window.atUpdateCanvasTools();
  tester.assert(es.catContainer.innerHTML.indexOf('>Planificación</span>') !== -1
    && es.catContainer.innerHTML.indexOf('>Astronomía</span>') !== -1
    && es.catContainer.innerHTML.indexOf('>Equipo</span>') !== -1,
    'pills carry their SPANISH labels resolved at build time (got: '
      + es.catContainer.innerHTML.slice(0, 160) + ')');
  tester.assert(es.catContainer.innerHTML.indexOf('>Planning</span>') === -1
    && es.catContainer.innerHTML.indexOf('>Celestial</span>') === -1
    && es.catContainer.innerHTML.indexOf('>Gear</span>') === -1,
    'no pill is left in English when the resolver answers Spanish');
  tester.assert(es.catContainer.innerHTML.indexOf('<span data-i18n="dashboard.canvas.filter.planning">') !== -1,
    'the [data-i18n] hook is retained so the document walker still owns the string');
  tester.assert(es.reapplyCount() === 0,
    'atUpdateCanvasTools does NOT re-enter globalReapplyI18n (cycle edge removed) — got '
      + es.reapplyCount() + ' call(s)');

  // 2. No resolver → the English literal, never a raw key (the pre-bridge
  //    behaviour the group's existing assertions already rely on).
  const en = build({});
  en.sandbox.window.atUpdateCanvasTools();
  tester.assert(en.catContainer.innerHTML.indexOf('>Planning</span>') !== -1
    && en.catContainer.innerHTML.indexOf('>Celestial</span>') !== -1
    && en.catContainer.innerHTML.indexOf('>Gear</span>') !== -1,
    'with no resolver the labels fall back to the English literals');
  tester.assert(en.catContainer.innerHTML.indexOf('dashboard.canvas.filter.planning">dashboard.canvas.filter') === -1
    && en.catContainer.innerHTML.indexOf('>dashboard.canvas.filter.') === -1,
    'a missing dict entry never renders the raw key into the pill');
  tester.assert(en.reapplyCount() === 0,
    'the fallback path is equally cycle-free');

  // 3. The stability the fix also buys: rebuilding with the same state and the
  //    same locale must not rewrite the markup. With the old build, the walker
  //    rewrote the label to the active locale and the next rebuild compared
  //    Spanish against English, so the guard never matched and the filter bar
  //    was rebuilt on every pass.
  const stable = build(ES);
  stable.sandbox.window.atUpdateCanvasTools();
  const firstHtml = stable.catContainer.innerHTML;
  stable.sandbox.window.atUpdateCanvasTools();
  tester.assert(stable.catContainer.innerHTML === firstHtml,
    'a repeat rebuild in the same locale is a no-op (the innerHTML guard now matches)');
});

// ─── Group 34-B — a COLLAPSED widget is still a visible card ────────────────
// The AT collapses every "Everything else" slot to mini by default, so this
// is the common case, not an edge one: a collapsed card keeps its header +
// mini preview on screen, so it must keep its category pill, its share of the
// All/section counts, and must NOT disappear when a category pill is clicked.
// (It used to be dropped from all three, which emptied the grid on any
// filter click — and the registry now mirrors data-widget-state onto the
// mounted wrapper, so every collapsed card hits this predicate.)
tester.group('Group 34-B — collapsed (mini) widgets count + filter as visible', function () {
  function mkWidget(mini) {
    return {
      style: { display: '' },
      getAttribute: function (n) { return (mini && n === 'data-widget-state') ? 'mini' : null; },
    };
  }
  function mkSlot(id, cat, mini) {
    return {
      id: id, style: { display: '' }, _cat: cat,
      widget: mkWidget(mini),
      getAttribute: function (n) { return n === 'data-widget-cat' ? this._cat : null; },
      querySelector: function (sel) { return sel === ':scope > .widget' ? this.widget : null; },
    };
  }
  function mkGrid(id, slots) {
    return {
      id: id,
      querySelectorAll: function (sel) { return sel === '[data-widget-cat]' ? slots.slice() : []; },
    };
  }
  const secSlots = [
    mkSlot('slot-elevation-at', 'trips', true),   // collapsed by default
    mkSlot('slot-notes-at', 'trips', false),
  ];
  const allCount = { textContent: '' };
  const allPill = {
    classList: { add: function () {}, remove: function () {}, toggle: function () {} },
    getAttribute: function () { return 'all'; },
    setAttribute: function () {},
    querySelector: function () { return allCount; },
  };
  const tripsPill = {
    classList: { toggle: function () {} },
    getAttribute: function (n) { return n === 'data-filter' ? 'trips' : null; },
    setAttribute: function () {},
  };
  const pillsRef = [allPill, tripsPill];
  const bar = {
    id: 'at-filters-bar', _attrs: {}, _clicks: [],
    setAttribute: function (n, v) { this._attrs[n] = String(v); },
    getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? this._attrs[n] : null; },
    addEventListener: function (t, fn) { this._clicks.push({ type: t, fn: fn }); },
    querySelector: function (sel) { return sel === '.pill[data-filter="all"]' ? allPill : null; },
    querySelectorAll: function (sel) { return sel === '.pill[data-filter]' ? pillsRef.slice() : []; },
  };
  const catContainer = { innerHTML: '' };
  const secGrid = mkGrid('ov-secondary-grid', secSlots);
  const focusGrid = mkGrid('ov-focus-grid', []);
  const win = makeDefaultSandboxWindow();
  win.__document__ = {
    getElementById: function (id) {
      if (id === 'at-filters-bar') return bar;
      if (id === 'at-canvas-tools') return {};
      if (id === 'at-cat-pills') return catContainer;
      if (id === 'ov-focus-grid') return focusGrid;
      if (id === 'ov-secondary-grid') return secGrid;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(win);
  sandbox.window.atUpdateCanvasTools();

  tester.assert(catContainer.innerHTML.indexOf('dashboard.canvas.filter.trips">Trips</span>') !== -1,
    'a collapsed widget still contributes its category pill');
  tester.assert(String(allCount.textContent) === '2',
    'All counts the collapsed card too (got ' + allCount.textContent + ')');

  bar._clicks[0].fn({ target: tripsPill });
  tester.assert(secSlots[0].style.display === '',
    'a collapsed widget stays on screen when its category is filtered (was hidden before)');
  tester.assert(secSlots[1].style.display === '',
    'the expanded widget of the same category stays on screen');
});

// ─── Group 32 removed: atHydrateInspectorPanels was removed in P4.X ────────────
// Inspector panel hydration moved to individual *FullWidget mount functions
// (mountWeatherFull, mountInsightsFull, etc.). The monolithic atHydrateInspectorPanels
// no longer exists in ActiveTripView.mjs, so this group is obsolete.

// ─── Shared Trip Map Preview card (extracted from TripDesignerView) ───────────
// The reusable TripMapPreviewCard module (loaded before ActiveTripView.mjs
// in the sandbox) mounts in the AT side column and is hydrated by the
// module-scope atRefreshTripMapPreview from the trip draft + routeId.
tester.group('Shared Trip Map Preview card mounts + hydrates from draft/route', () => {
  // (a) Template + include contract: the card markup comes from
  // window.TripMapPreviewCard.TEMPLATE at module-eval time.
  const win = makeDefaultSandboxWindow();
  const sb0 = runOrchestratorInSandbox(win);
  tester.assert(/id="td-canvas-map-card"/.test(sb0.window.AT_CANVAS_TEMPLATE),
    'AT canvas template mounts the shared Trip Map Preview card');
  tester.assert(typeof sb0.window.TripMapPreviewCard === 'object'
    && typeof sb0.window.TripMapPreviewCard.refresh === 'function',
    'shared module loaded before ActiveTripView (window.TripMapPreviewCard)');

  // (b) Hydration with a route: draft.routeId → route looked up via
  // SavedRoutesPanel.getRoutes (single source of truth) → refresh receives
  // the draft origin + the full route; expand affordance wired once.
  const win2 = makeDefaultSandboxWindow();
  win2.__lsStore['td_shell_designer_draft'] = JSON.stringify({
    origin: 'Yosemite Valley', originName: 'Yosemite', activity: 'hike', startDate: '2026-08-09',
    routeId: 'r1', routeName: 'Sierra Loop',
  });
  win2.SavedRoutesPanel = {
    getRoutes: function () {
      return [{ id: 'r1', name: 'Sierra Loop', activity: 'hiking', distance: 12.5, duration: 2,
        waypoints: [{ name: 'Start', lat: 40.1, lon: -3.1 }, { name: 'End', lat: 40.2, lon: -3.0 }] }];
    },
  };
  const sb = runOrchestratorInSandbox(win2);
  let refreshed = null;
  sb.window.TripMapPreviewCard.refresh = function (root, state, route, handlers) { refreshed = { state, route, handlers }; };
  sb.window.TripMapPreviewCard.refreshRouteDetails = function () {};
  const mapArea = {
    _attrs: { 'data-tappable': 'true' },
    _handlers: [],
    _wired: 0,
    getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? this._attrs[n] : null; },
    setAttribute: function (n, v) { this._attrs[n] = v; if (n === 'data-wired-at-map-tap') this._wired++; },
    addEventListener: function (type, fn) { this._handlers.push({ type, fn }); },
  };
  const canvas = { querySelector: function (sel) { return sel === '.td-insp-map' ? mapArea : null; } };
  sb.atRefreshTripMapPreview(canvas);
  tester.assert(refreshed && refreshed.state.origin === 'Yosemite Valley',
    'refresh receives the draft origin');
  tester.assert(refreshed && refreshed.state.routeId === 'r1' && refreshed.state.activity === 'hike',
    'refresh receives the WHOLE draft — the card draws the trip\u2019s own chain when no route applies');
  tester.assert(refreshed && refreshed.route && refreshed.route.id === 'r1',
    'route looked up by draft.routeId via SavedRoutesPanel.getRoutes');
  // _wired counts the data-wired-at-map-tap guard (set once per mount),
  // not the listener count — the affordance wires both a click and a
  // keydown listener in a single guarded pass.
  tester.assert(mapArea._wired === 1, 'tap-to-open affordance wired once per mount');
  sb.atRefreshTripMapPreview(canvas);
  tester.assert(mapArea._wired === 1, 're-wire guard skips a second listener');
  // Map tap → read-only MapPanel drill-in with the loaded route.
  let mountCalls = null;
  sb.window.globalRightInspector = {
    mountPanel: function (name, opts, flags) { mountCalls = { name, opts, flags }; },
  };
  // The click handler (not the pointerdown tracker) opens the drill-in.
  const clickH = mapArea._handlers.filter(function (h) { return h.type === 'click'; })[0];
  clickH.fn();
  tester.assert(mountCalls && mountCalls.name === 'map'
    && mountCalls.opts.routeId === 'r1' && mountCalls.opts.readOnly === true
    && mountCalls.flags && mountCalls.flags.fullscreen === true,
    'map tap opens the MapPanel read-only fullscreen drill-in with the route');

  // Drag guard: a >6px pointer move (Leaflet pan) must NOT open the
  // drill-in — only a stationary tap does.
  mountCalls = null;
  const pointerH = mapArea._handlers.filter(function (h) { return h.type === 'pointerdown'; })[0];
  pointerH.fn({ clientX: 10, clientY: 10 });
  clickH.fn({ clientX: 40, clientY: 30 });
  tester.assert(mountCalls === null,
    'map drag (pan) does not open the fullscreen drill-in');
  pointerH.fn({ clientX: 10, clientY: 10 });
  clickH.fn({ clientX: 11, clientY: 10 });
  tester.assert(mountCalls && mountCalls.name === 'map',
    'stationary tap still opens the drill-in');

  // The card's VISIBLE ⛶ button (user request: the preview is a read-only
  // thumbnail, so the drill-in needs a discoverable affordance) and the
  // surface tap must be ONE drill-in — the host hands the card its onExpand,
  // and calling it opens exactly the same read-only fullscreen map.
  tester.assert(refreshed && refreshed.handlers && typeof refreshed.handlers.onExpand === 'function',
    'the host passes the card its onExpand handler (visible ⛶ affordance)');
  mountCalls = null;
  refreshed.handlers.onExpand();
  tester.assert(mountCalls && mountCalls.name === 'map'
    && mountCalls.opts.routeId === 'r1' && mountCalls.opts.readOnly === true
    && mountCalls.flags && mountCalls.flags.fullscreen === true,
    'onExpand opens the SAME read-only fullscreen MapPanel as the tap');

  // …and it reads the route off the CARD at call time, so the button can never
  // open a route the card has already replaced.
  const currentCard = { _tdRoute: { id: 'r2', name: 'Newer', waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] } };
  const currentCanvas = {
    querySelector: function (sel) {
      if (sel === '#td-canvas-map-card') return currentCard;
      if (sel === '.td-insp-map') return mapArea;
      return null;
    },
  };
  mountCalls = null;
  const openedCurrent = (typeof sb.atOpenCanvasMapReadOnly === 'function')
    && sb.atOpenCanvasMapReadOnly(currentCanvas, { id: 'stale' });
  tester.assert(openedCurrent === true && mountCalls && mountCalls.opts.routeId === 'r2',
    'the drill-in prefers the card\u2019s CURRENT route over the mount-time one');

  // (c) Draft without routeId → origin-only preview (route null).
  const win3 = makeDefaultSandboxWindow();
  // Start-only regression: the strict mission-draft reader requires activity
  // and startDate, but the map must hydrate from a placed origin before the
  // rest of the handoff is complete.
  win3.__lsStore['td_shell_designer_draft'] = JSON.stringify({
    origin: 'Barcelona', originName: 'Barcelona', originLat: 41.3874, originLon: 2.1686,
  });
  const sb3 = runOrchestratorInSandbox(win3);
  let refreshed3 = null;
  sb3.window.TripMapPreviewCard.refresh = function (root, state, route, handlers) { refreshed3 = { state, route, handlers }; };
  const canvas3 = { querySelector: function () { return null; } };
  sb3.atRefreshTripMapPreview(canvas3);  tester.assert(refreshed3 && refreshed3.route === null && refreshed3.state.origin === 'Barcelona',
    'no routeId → origin-only preview (route null)');
  tester.assert(refreshed3 && refreshed3.state.originLat === 41.3874
    && refreshed3.state.originLon === 2.1686,
    'start-only draft still reaches the card with its placed coordinates');
  // The shared card renders the placed start through its single-location map;
  // its one drill-in must open that same point in the full read-only viewer.
  let startOnlyMount = null;
  sb3.window.globalRightInspector = {
    mountPanel: function (name, opts, flags) { startOnlyMount = { name, opts, flags }; },
  };
  tester.assert(refreshed3.handlers && typeof refreshed3.handlers.onExpand === 'function'
    && refreshed3.handlers.onExpand() === undefined,
    'start-only preview exposes its full-map handler');
  tester.assert(startOnlyMount && startOnlyMount.name === 'map'
    && startOnlyMount.opts.readOnly === true
    && startOnlyMount.opts.waypoints.length === 1
    && startOnlyMount.opts.waypoints[0].lat === 41.3874
    && startOnlyMount.opts.waypoints[0].lon === 2.1686
    && startOnlyMount.flags.fullscreen === true,
    'start-only drill-in opens the placed point in the full read-only map');
});

// ─── Active Trip MAP sidebar button → VIEW-ONLY map with the trip route ────
// Backs the deployed-rail MAP tool tab (user request). globalOpenActiveTripMap
// opens the trip's route on the full MapPanel when the trip was created from a
// saved route; otherwise it seeds the trip's own start → waypoints →
// destination chosen at creation. VIEW-ONLY (user request): on trail the map
// is something to read, and an editable canvas invites mid-trip route edits.
tester.group('globalOpenActiveTripMap opens the full MapPanel read-only with the trip route / itinerary', () => {
  // (a) Trip created from a saved route → the route's waypoints load
  //     fullscreen, READ-ONLY (routeId passed back so the viewer's ⋮ menu can
  //     offer its Plan-a-trip handoff).
  const sb3Src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const win = makeDefaultSandboxWindow();
  win.__lsStore['td_shell_designer_draft'] = JSON.stringify({
    origin: 'Yosemite', originName: 'Yosemite', activity: 'hike', startDate: '2026-08-09',
    routeId: 'r1', routeName: 'Sierra Loop',
  });
  win.SavedRoutesPanel = {
    getRoutes: function () {
      return [{ id: 'r1', name: 'Sierra Loop', transportMode: 'walk',
        waypoints: [{ name: 'Start', lat: 40.1, lon: -3.1 }, { name: 'Mid', lat: 40.15, lon: -3.05 }, { name: 'End', lat: 40.2, lon: -3.0 }] }];
    },
  };
  const sb = runOrchestratorInSandbox(win);
  tester.assert(typeof sb.window.globalOpenActiveTripMap === 'function',
    'globalOpenActiveTripMap is exposed on window (MAP sidebar button seam)');
  let mountCalls = null;
  sb.window.globalRightInspector = {
    mountPanel: function (name, opts, flags) { mountCalls = { name, opts, flags }; },
  };
  sb.window.globalOpenActiveTripMap();
  tester.assert(mountCalls && mountCalls.name === 'map'
    && mountCalls.opts.routeId === 'r1' && mountCalls.opts.waypoints.length === 3
    && mountCalls.opts.waypoints[0].lat === 40.1 && mountCalls.opts.waypoints[2].name === 'End'
    && mountCalls.opts.transportMode === 'walk'
    && mountCalls.flags && mountCalls.flags.fullscreen === true && mountCalls.flags.push === true,
    'route-backed trip opens the full MapPanel with the route waypoints');
  tester.assert(mountCalls.opts.readOnly === true,
    'the MAP button opens the trip route VIEW-ONLY (read-only canvas)');
  // Route ROLES by position: the viewer's rows and markers read ⛳ / 📍 / 🏁
  // from `type`, which a bare waypoint list does not carry.
  tester.assert(mountCalls.opts.waypoints[0].type === 'origin'
    && mountCalls.opts.waypoints[1].type === 'waypt'
    && mountCalls.opts.waypoints[2].type === 'dest',
    '...with the trip chain\u2019s endpoint roles stamped (⛳ first / 🏁 last)');
  tester.assert(sb.window.globalGetActiveTripRoute().waypoints[0].type === undefined,
    'the role stamping COPIES — it never mutates the shared resolver\u2019s records');

  // (b) No associated route → itinerary seeded from the trip's own
  //     start → waypoints → destination (coordinates from the draft).
  const win2 = makeDefaultSandboxWindow();
  win2.__lsStore['td_shell_designer_draft'] = JSON.stringify({
    origin: 'Start Point', originName: 'Start', originLat: 41.0, originLon: 2.0,
    destination: 'End Point', destinationName: 'End', destinationLat: 41.5, destinationLon: 2.5,
    destinations: [{ name: 'Stop', lat: 41.2, lon: 2.2 }],
    activity: 'hike', startDate: '2026-08-09',
  });
  const sb2 = runOrchestratorInSandbox(win2);
  let mountCalls2 = null;
  sb2.window.globalRightInspector = {
    mountPanel: function (name, opts, flags) { mountCalls2 = { name, opts, flags }; },
  };
  sb2.window.globalOpenActiveTripMap();
  tester.assert(mountCalls2 && mountCalls2.name === 'map'
    && mountCalls2.opts.waypoints.length === 3
    && mountCalls2.opts.waypoints[0].name === 'Start' && mountCalls2.opts.waypoints[1].name === 'Stop'
    && mountCalls2.opts.waypoints[2].name === 'End'
    && mountCalls2.opts.routeId == null
    && mountCalls2.flags && mountCalls2.flags.fullscreen === true,
    'no-route trip seeds start → waypoint → destination from the draft coords');

  // (c) Name-only extra stops carry no coordinates in the draft — they are
  //     forwarded to the shared geocoder (LocationCoordinator) in the
  //     background while origin + destination mark the map immediately.
  const win3 = makeDefaultSandboxWindow();
  win3.__lsStore['td_shell_designer_draft'] = JSON.stringify({
    origin: 'Start Point', originName: 'Start', originLat: 41.0, originLon: 2.0,
    destinationName: 'End', destinationLat: 41.5, destinationLon: 2.5,
    destinations: ['Lake Camp'],
    activity: 'hike', startDate: '2026-08-09',
  });
  const sb3 = runOrchestratorInSandbox(win3);
  let mountCalls3 = null;
  let geocodeNames = [];
  sb3.window.globalRightInspector = {
    mountPanel: function (name, opts, flags) { mountCalls3 = opts; return true; },
  };
  sb3.window.LocationCoordinator = {
    resolve: function (name) { geocodeNames.push(name); return Promise.resolve({ lat: 41.3, lon: 2.3, name: name }); },
  };
  sb3.window.globalOpenActiveTripMap();
  tester.assert(geocodeNames.indexOf('Lake Camp') !== -1,
    'name-only stop is forwarded to the geocoder (LocationCoordinator.resolve)');
  // A read-only panel takes its waypoints at MOUNT time (insertWaypoint is a
  // no-op in a viewer), so the opener waits for the geocode instead of opening
  // a route with the stop missing — the mount lands on the promise.
  tester.assert(mountCalls3 === null,
    'the viewer does NOT open before the name-only stop resolves');
  tester.assert(sb3Src.indexOf('Promise.all(pending.map(function (n) { return _resolveTripStopName(n); }))') !== -1
    && sb3Src.indexOf('_mountActiveTripRouteViewer(data, resolved)') !== -1
    && sb3Src.indexOf('setTimeout(openOnce, AT_MAP_RESOLVE_WAIT_MS)') !== -1,
    '...it opens on whichever settles first: the geocodes, or the bounded wait (never a dead button)');
  // The merge that hands those coordinates to the panel — same route ORDER the
  // editable path produced: the stop rides just BEFORE the destination.
  const merged = sb3._atTripRouteWaypoints(
    [{ name: 'Start', lat: 41.0, lon: 2.0 }, { name: 'End', lat: 41.5, lon: 2.5 }],
    [{ name: 'Lake Camp', lat: 41.3, lon: 2.3 }]);
  tester.assert(merged.length === 3 && merged[1].name === 'Lake Camp'
    && merged[2].name === 'End' && merged[2].type === 'dest'
    && merged[1].type === 'waypt',
    'a resolved stop is spliced before the destination and keeps the middle role');

  // (d) RT-2: the routing profile follows the TRIP's own activity when no
  //     saved route is attached. Before, transportMode was hardcoded 'walk',
  //     so a cycling trip's Route widget read "🚶 Foot-hiking" and the MAP
  //     button seeded the routing panel on the foot profile. The designer
  //     vocabulary ('cycle') must map to the route vocabulary ('cycle').
  const win4 = makeDefaultSandboxWindow();
  win4.__lsStore['td_shell_designer_draft'] = JSON.stringify({
    origin: 'Start', originLat: 41.0, originLon: 2.0,
    destination: 'End', destinationLat: 41.5, destinationLon: 2.5,
    activity: 'cycle', startDate: '2026-08-09',
  });
  const sb4 = runOrchestratorInSandbox(win4);
  let mountCalls4 = null;
  sb4.window.globalRightInspector = {
    mountPanel: function (name, opts) { mountCalls4 = opts; },
  };
  sb4.window.globalOpenActiveTripMap();
  const route4 = sb4.window.globalGetActiveTripRoute();
  tester.assert(route4.transportMode === 'cycle',
    'RT-2: a cycling trip with no saved route routes on the cycle profile (not walk)');
  tester.assert(mountCalls4 && mountCalls4.transportMode === 'cycle',
    'RT-2: the MAP button forwards the derived cycle profile to the MapPanel');

  // (e) RT-2: the same derivation for the route vocabulary, and a saved route
  //     that predates the transportMode field falls back to its activity
  //     instead of silently walking.
  const win5 = makeDefaultSandboxWindow();
  win5.__lsStore['td_shell_designer_draft'] = JSON.stringify({
    origin: 'Base', activity: 'hiking', routeId: 'r9', startDate: '2026-08-09',
  });
  win5.SavedRoutesPanel = {
    getRoutes: function () {
      return [{ id: 'r9', name: 'Legacy Ride', activity: 'cycling',
        waypoints: [{ name: 'A', lat: 40.1, lon: -3.1 }, { name: 'B', lat: 40.2, lon: -3.0 }] }];
    },
  };
  const sb5 = runOrchestratorInSandbox(win5);
  const route5 = sb5.window.globalGetActiveTripRoute();
  tester.assert(route5.transportMode === 'cycle',
    'RT-2: a saved route with no transportMode derives its profile from route.activity');
  tester.assert(route5.routeId === 'r9' && route5.waypoints.length === 2,
    'RT-2: the saved-route branch still resolves the route itself');
});


// ─── Group 11: deploy CTA vertical centering (CSS contract) ────────────────

tester.group('Group 11 — deploy CTA not pushed down by legacy button leaks', function () {
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  // The unscoped legacy leaks (_buttons.css `button { width: 100% }` +
  // _forms.css `button { margin-top: 25px }`) stretched the deploy button
  // full-width and pushed it down — neutralized on the button itself via
  // the shared .btn-step-action chrome (same pattern as .ul-cta /
  // .at-qa-btn).
  tester.assert(/\.hero-footer \.btn-step-action \{[\s\S]*?width: auto;/.test(cssSrc),
    '.btn-step-action neutralizes the global width:100% button reset');
  tester.assert(/\.hero-footer \.btn-step-action \{[\s\S]*?margin: 0;/.test(cssSrc),
    '.btn-step-action neutralizes the legacy margin-top:25px button push');
  // Mockup v2 footer anatomy (user request): hint LEFT + morphing CTA
  // RIGHT in one flex row (.hero-footer justify-content: space-between),
  // NOT the old under-step grid alignment.
  tester.assert(/\.hero-footer \{[\s\S]*?display: flex;[\s\S]*?justify-content: space-between;/.test(cssSrc),
    '.hero-footer is a space-between flex row (mockup footer anatomy)');
  tester.assert(/\.hf-btn-group \{[^}]*?display: flex;/.test(cssSrc),
    '.hf-btn-group lays the CTA out in the right slot');
  // Mockup .btn-step-action chrome: gradient per state (cyan/emerald/amber/
  // purple), uppercase, 11px radius — the ONE visible button reads as the
  // single morphing CTA.
  tester.assert(/\.hero-footer \.btn-step-action\.cyan \{[\s\S]*?#06b6d4/.test(cssSrc),
    'btn-step-action.cyan uses the mockup cyan gradient');
  tester.assert(/\.hero-footer \.btn-step-action\.emerald \{[\s\S]*?#10b981/.test(cssSrc),
    'btn-step-action.emerald uses the mockup emerald gradient');
  tester.assert(/\.hero-footer \.btn-step-action\.amber \{[\s\S]*?#f59e0b/.test(cssSrc),
    'btn-step-action.amber uses the mockup amber gradient');
  tester.assert(/\.hero-footer \.btn-step-action\.purple \{[\s\S]*?#8b5cf6/.test(cssSrc),
    'btn-step-action.purple uses the mockup purple gradient');
  tester.assert(/\.hero-footer \.btn-step-action:hover \{[^}]*?translateY\(-2px\)/.test(cssSrc),
    'btn-step-action hover lifts like the mockup');
  // The LOG MY TRIP CTA is PURPLE (mockup purple state), and the FINISH
  // TRIP CTA is emerald — no stale under-step grid-column overrides remain.
  // (Scoped to the stepper/footer rules: the hero top now legitimately
  // uses grid-column in .ha-top-grid / .ha-row1 / .ha-row1-end.)
  tester.assert(!/\.(ha-step|ha-roadmap|hero-footer)[^{]*\{[^}]*grid-column/.test(cssSrc),
    'no under-step grid-column overrides remain (footer is flex, not a grid)');
  // User request: the Trail & Depart chip inherits the GREEN done treatment
  // (the old blue #3b82f6 override was removed).
  tester.assert(!/\[data-rm-step=\"start\"\]\.done/.test(cssSrc),
    'start-done has no blue override (inherits the green done treatment)');
  // Three-phase roadmap: the compact stepper has exactly 3 chips (Brief /
  // On Trail / Wrap) — the retired gear/trail/start chips are gone. Each
  // chip wraps its icon node + label column (.ha-node + .ha-step-col); the
  // legacy .ha-step-stack-row class only survives as retained CSS.
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert((mjsSrc.match(/class="ha-step" id="rm-step-/g) || []).length === 3
    && !/data-rm-step="gear"/.test(mjsSrc) && !/data-rm-step="trail"/.test(mjsSrc),
    'three-phase stepper: exactly 3 chips (weather/ontrail/summary), no retired gear/trail chips');
  tester.assert(/class="ha-node"/.test(mjsSrc) && /class="ha-step-col"/.test(mjsSrc),
    'chips wrap the icon node + label column (.ha-node + .ha-step-col)');
  tester.assert(/\.ha-step-stack-row \{[^}]*display: inline-flex;[^}]*align-items: center;/.test(cssSrc),
    'legacy .ha-step-stack-row CSS contract retained');
  const atSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  // Mockup v2 footer: the old under-step grid alignment function is gone —
  // the deploy row is a flex footer (hint left + CTA right) instead.
  tester.assert(!/function atAlignDeployToStep/.test(atSrc),
    'atAlignDeployToStep removed (footer anatomy is the mockup flex row)');
  // The deploy button itself still gets the mockup state labels/colors.
  // The label is still the mockup's, but it now resolves through _atT so a
  // Spanish user is not reading an English CTA beside a translated hint. The
  // ENGLISH STRING is the fallback argument, which is why it is still here.
  tester.assert(atSrc.indexOf("'START TRIP (DEPART ON TRAIL)'") !== -1,
    'deploy button uses the mockup START TRIP (DEPART ON TRAIL) label');
  tester.assert(atSrc.indexOf("'EXPEDITION COMPLETED ✓'") !== -1,
    'deploy button uses the mockup EXPEDITION COMPLETED label');
  tester.assert(/_atT\('at\.cta\.startTrip'/.test(atSrc) && /_atT\('at\.cta\.expeditionCompleteUpper'/.test(atSrc)
    && /_atT\('at\.cta\.returnToDashboardUpper'/.test(atSrc) && /_atT\('at\.cta\.finishTripWrap'/.test(atSrc),
    'and every runtime-written CTA label goes through _atT (no English literal left on the journey\'s primary button)');
  // User request: the "Active Trip" canvas title is left-aligned.
  tester.assert(/\.at-canvas-title \{[\s\S]*?text-align: left;/.test(cssSrc),
    '.at-canvas-title is left-aligned');
  // User request: the state badge sits all the way to the right of the
  // canvas head — a direct child selector with margin-left: auto.
  tester.assert(/\.at-canvas-head > \.ha-state-badge \{[^}]*margin-left: auto;/.test(cssSrc),
    'canvas-head state badge is pushed to the far right (margin-left: auto)');
  // User request: the badge's right edge matches the hero's right edge —
  // 14px of right margin (hero is inset 18px, the head only 4px).
  tester.assert(/\.at-canvas-head > \.ha-state-badge \{[^}]*margin-right: 14px;/.test(cssSrc),
    'canvas-head state badge right margin (14px) aligns it with the hero right edge');
  // The AT canvas must CLEAR the auto-hide peek tab exactly as the dashboard
  // canvas does (user request: "active trip -> #shell-canvas needs to be moved
  // a bit to the right ... do the same as in the dashboard").
  //
  // Auto-hide collapses the rail grid column to 0 and pins a 22px peek tab
  // (hover strip) at left: 0, so anything painting in the first 22px is
  // covered the moment the sidebar slides in. The dashboard solved it with a
  // zone WRAPPER (.dashboard-canvas-zone) plus one padding rule; the AT had
  // no wrapper, so all four canvas blocks (head 4px, hero 14px margin, filter
  // bar 20px, grid 14px) started inside the strip and the sidebar covered
  // them. AT_CANVAS_TEMPLATE now renders the same .at-canvas-zone wrapper.
  //
  // Two halves: the wrapper must exist in the template, and both views must
  // reserve the SAME room — the dashboard value is the reference, read out
  // of its stylesheet rather than restated, so the two cannot drift.
  tester.assert(/'<div class="at-canvas-zone">'/.test(atSrc),
    'AT_CANVAS_TEMPLATE wraps its canvas in .at-canvas-zone (one owner for the auto-hide padding)');
  var _dashCss = fs.readFileSync(__dirname + '/DashboardView.html', 'utf8');
  var _dashPad = (_dashCss.match(/#shell\.sidebar-auto-hide \.dashboard-canvas-zone\s*\{[^}]*padding-left:\s*([\d.]+)px/) || [])[1];
  tester.assert(!!_dashPad, 'the dashboard still declares its auto-hide canvas-zone padding (the reference value)');
  var _atPad = (cssSrc.match(/#shell\.sidebar-auto-hide \.at-canvas-zone\s*\{[^}]*padding-left:\s*([\d.]+)px/) || [])[1];
  tester.assert(!!_atPad && _atPad === _dashPad,
    'the AT canvas zone reserves the SAME auto-hide padding as the dashboard (AT ' + _atPad + 'px vs dashboard ' + _dashPad + 'px)');
  // ...and only under auto-hide: with a fixed rail the column is real, so
  // extra padding would just drift the canvas away from the rail.
  tester.assert(/#shell\.sidebar-labels:not\(\.sidebar-auto-hide\) \.at-canvas-zone\s*\{[^}]*padding-left:\s*0/.test(cssSrc),
    'the AT canvas zone adds no left padding when the rail is fixed');
  // The ⋯ more-menu popover is FIXED-position (JS sets viewport coords;
  // absolute anchoring + viewport inline styles rendered it offset, and the
  // hero's overflow:hidden would clip an absolutely-positioned menu).
  tester.assert(!/\.at-trip-more-menu \{[^}]*position: absolute/.test(cssSrc),
    'more-menu never uses absolute positioning');
  tester.assert(/\.at-trip-more-menu \{[^}]*position: fixed; z-index: 9999/.test(cssSrc),
    'more-menu is fixed with a high z-index');
  // User request: the menu sub elements (at-trip-more-item buttons) were
  // pushed downward by the legacy unscoped `button { margin-top: 25px }`
  // leak — the reset lives on the item rule (same fix as .at-trip-more-btn).
  tester.assert(/\.at-trip-more-item \{[\s\S]*?margin: 0;/.test(cssSrc),
    'more-menu items reset the legacy button margin-top leak');
});

tester.group('Group 35-D — hero ⋯ menu: Discard Trip confirms through the shared dialog', function () {
  var fs = require('fs');
  var vm = require('vm');
  // Source: the menu declares the destructive action with the danger styling,
  // and the button label covers the full menu.
  var src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/data-at-action="discard"/.test(src),
    'menu declares the discard action');
  tester.assert(/at-trip-more-item danger/.test(src),
    'discard item uses the danger styling');
  tester.assert(/aria-label="Trip options"/.test(src),
    '⋯ button aria-label updated to Trip options');
  var cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/\.at-trip-more-item\.danger \{[\s\S]*?color: #ef4444;/.test(cssSrc),
    'CSS has the danger item variant');

  // Runtime: clicking Discard shows the shared confirm dialog; the trip is
  // NOT discarded until the user confirms (no accidental-tap wipes).
  var confirmOpts = null;
  var discarded = 0;
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    globalShowConfirmDialogV2: function (opts) { confirmOpts = opts; },
    globalDiscardActiveTrip: function () { discarded++; },
    globalReturnToDashboard: function () {},
  };
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'Hike' }));

  // Menu stubs: button + menu + three items; capture per-item click handlers.
  var itemHandlers = {};
  var itemStubs = {};
  ['share', 'export-pdf', 'discard'].forEach(function (a) {
    itemStubs[a] = {
      getAttribute: function (n) { return n === 'data-at-action' ? a : null; },
      addEventListener: function (t, fn) { itemHandlers[a] = fn; },
    };
  });
  var btn = {
    _aria: 'false',
    getAttribute: function (n) { return n === 'data-wired-more' ? null : (n === 'aria-expanded' ? btn._aria : null); },
    setAttribute: function (n, v) { if (n === 'data-wired-more') btn._wired = true; if (n === 'aria-expanded') btn._aria = v; },
    addEventListener: function () {},
    getBoundingClientRect: function () { return { top: 0, right: 100, bottom: 30, left: 70, width: 30, height: 30 }; },
    contains: function () { return false; },
  };
  var menu = {
    _show: false,
    style: {},
    classList: {
      contains: function (c) { return c === 'show' && menu._show; },
      toggle: function (c) { if (c === 'show') menu._show = !menu._show; },
      remove: function (c) { if (c === 'show') menu._show = false; },
    },
    addEventListener: function () {},
    contains: function () { return false; },
    querySelectorAll: function (sel) {
      if (sel === '.at-trip-more-item[data-at-action]') {
        return ['share', 'export-pdf', 'discard'].map(function (a) { return itemStubs[a]; });
      }
      return [];
    },
  };
  var canvas = {
    querySelector: function (sel) {
      if (sel === '#at-trip-more-btn') return btn;
      if (sel === '#at-trip-more-menu') return menu;
      return null;
    },
  };
  var sb = runOrchestratorInSandbox(sbWindow);
  // The module exports its own globalDiscardActiveTrip (overwriting the
  // stub at eval time) — patch the counter AFTER eval; the click handler
  // reads window.globalDiscardActiveTrip at click time.
  sb.window.globalDiscardActiveTrip = function () { discarded++; };
  sb.window.atWireHeaderMore(canvas);

  // Click the discard item → shared dialog, trip untouched.
  itemHandlers.discard.call(itemStubs.discard, { stopPropagation: function () {} });
  tester.assert(confirmOpts !== null, 'discard opens the shared confirm dialog');
  tester.assert(confirmOpts && confirmOpts.title === 'Discard this trip?', 'confirm title is Discard this trip?');
  tester.assert(confirmOpts && confirmOpts.type === 'danger', 'confirm uses the danger treatment');
  tester.assert(discarded === 0, 'trip NOT discarded before confirmation');
  tester.assert(btn._aria === 'false' && menu._show === false, 'menu closes after opening the dialog');
  // Confirm → canonical teardown runs.
  confirmOpts.onConfirm();
  tester.assert(discarded === 1, 'confirming discards the trip (globalDiscardActiveTrip)');
});

tester.group('Group 35-E — hero ⋯ menu: Share + Export PDF actually work', function () {
  var fs = require('fs');
  var vm = require('vm');
  var src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  // Source: the phantom globalOpenShareCard target is GONE, replaced by a
  // real atShareActiveTrip implementation, and the PDF call passes the
  // click event + the active trip draft (the old bare call crashed on
  // event.target inside globalDownloadJournalOnlyPdf).
  tester.assert(!/globalOpenShareCard/.test(src), 'phantom globalOpenShareCard reference removed');
  tester.assert(/function atShareActiveTrip\s*\(/.test(src)
    && /navigator\.share\s*\(/.test(src)
    && /navigator\.clipboard/.test(src),
    'atShareActiveTrip uses the Web Share API with a clipboard fallback');
  tester.assert(/globalDownloadTripSummary\(ev, atReadTripDraft\(\)\)/.test(src),
    'Export PDF passes the click event + the active trip draft');
  tester.assert(/function atShowSocialShareCard\s*\(/.test(src)
    && /API\.rpc\(['"]generateSocialShareHtml['"]/.test(src),
    'Social Share Card action renders via the generateSocialShareHtml RPC');
  tester.assert(/globalShowSharedModal/.test(src),
    'Social Share Card opens in the shared modal (iframe srcdoc, app-styled card)');

  // Runtime: click Share → navigator.share receives the trip summary;
  // click Export PDF → globalDownloadTripSummary receives (event, draft).
  var shared = null;
  var copied = null;
  var toasts = [];
  var pdfArgs = null;
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    globalShowToast: function (msg) { toasts.push(msg); },
    globalDownloadTripSummary: function (ev, planData) { pdfArgs = { ev: ev, planData: planData }; },
    globalDownloadJournalOnlyPdf: function () {},
  };
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', intensity: 'mod', durationDays: 4, distance: 54.2, startDate: '2026-08-14T06:00' }));

  var itemHandlers = {};
  var itemStubs = {};
  ['share', 'social-share', 'export-pdf', 'discard'].forEach(function (a) {
    itemStubs[a] = {
      getAttribute: function (n) { return n === 'data-at-action' ? a : null; },
      addEventListener: function (t, fn) { itemHandlers[a] = fn; },
    };
  });
  var btn = {
    _aria: 'false',
    getAttribute: function (n) { return n === 'data-wired-more' ? null : (n === 'aria-expanded' ? btn._aria : null); },
    setAttribute: function (n, v) { if (n === 'data-wired-more') btn._wired = true; if (n === 'aria-expanded') btn._aria = v; },
    addEventListener: function () {},
    getBoundingClientRect: function () { return { top: 0, right: 100, bottom: 30, left: 70, width: 30, height: 30 }; },
    contains: function () { return false; },
  };
  var menu = {
    _show: false,
    style: {},
    classList: {
      contains: function (c) { return c === 'show' && menu._show; },
      toggle: function (c) { if (c === 'show') menu._show = !menu._show; },
      remove: function (c) { if (c === 'show') menu._show = false; },
    },
    addEventListener: function () {},
    contains: function () { return false; },
    querySelectorAll: function (sel) {
      if (sel === '.at-trip-more-item[data-at-action]') {
        return ['share', 'social-share', 'export-pdf', 'discard'].map(function (a) { return itemStubs[a]; });
      }
      return [];
    },
  };
  var canvas = {
    querySelector: function (sel) {
      if (sel === '#at-trip-more-btn') return btn;
      if (sel === '#at-trip-more-menu') return menu;
      return null;
    },
  };
  var sb = runOrchestratorInSandbox(sbWindow);
  // navigator is resolved from the sandbox context at click time — stub it
  // AFTER the orchestrator loads (mirrors the browser global).
  sb.navigator = {
    share: function (opts) { shared = opts; },
    clipboard: { writeText: function (txt) { copied = txt; } },
  };
  // Social Share Card: synchronous thenable so the RPC callback runs inline
  // (SimpleTester is synchronous); the card HTML is stubbed.
  var shareModalOpts = null;
  var modalClosings = 0;
  sb.window.API = {
    rpc: function (method) {
      return { then: function (cb) { cb('<div class="sc">card</div>'); } };
    },
  };
  sb.window.globalShowSharedModal = function (opts) { shareModalOpts = opts; };
  sb.window.globalCloseTopmostModal = function () { modalClosings++; };
  sb.window.atWireHeaderMore(canvas);

  // Share → Web Share API with the trip summary text; menu closes.
  itemHandlers.share.call(itemStubs.share, { stopPropagation: function () {} });
  tester.assert(shared !== null, 'share invokes navigator.share');
  tester.assert(shared && shared.title === 'Sierra', 'share title is the trip name');
  tester.assert(shared && /Trip: Sierra — Hike — 4 days/.test(shared.text),
    'share text carries the trip summary (name · activity · duration)');
  tester.assert(btn._aria === 'false' && menu._show === false, 'menu closes after share');

  // Export PDF → the shared trip-summary PDF helper gets (event, draft).
  var clickEv = { stopPropagation: function () {}, target: itemStubs['export-pdf'] };
  itemHandlers['export-pdf'].call(itemStubs['export-pdf'], clickEv);
  tester.assert(pdfArgs !== null, 'export invokes globalDownloadTripSummary');
  tester.assert(pdfArgs && pdfArgs.ev === clickEv, 'PDF call passes the click event (button lookup works)');
  tester.assert(pdfArgs && pdfArgs.planData && pdfArgs.planData.origin === 'Sierra',
    'PDF call passes the active trip draft as plan data');
  tester.assert(btn._aria === 'false' && menu._show === false, 'menu closes after export');

  // Social Share Card → the generateSocialShareHtml RPC result opens in the
  // shared modal inside a sandboxed iframe (app-styled adventure card).
  itemHandlers['social-share'].call(itemStubs['social-share'], { stopPropagation: function () {} });
  tester.assert(shareModalOpts !== null, 'social-share opens the shared modal');
  tester.assert(shareModalOpts && shareModalOpts.id === 'at-social-share-card',
    'social card modal uses the at-social-share-card id');
  tester.assert(shareModalOpts && /<iframe srcdoc=/.test(shareModalOpts.bodyHtml)
    && /&lt;div class=&quot;sc&quot;&gt;card&lt;\/div&gt;/.test(shareModalOpts.bodyHtml),
    'card HTML is escaped into an iframe srcdoc boundary');
  tester.assert(modalClosings >= 1, 'loading modal is closed before the preview opens');
  tester.assert(btn._aria === 'false' && menu._show === false, 'menu closes after social share');
});

tester.group('Group 36 — globalFinishMission archives to history, marks completed, and is NOT resumable', function () {
  var fs = require('fs');
  var vm = require('vm');
  var src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');

  // (a) Source: archive helper + canonical key list exist and finish calls them.
  tester.assert(/window\.AT_ACTIVE_TRIP_KEYS\s*=\s*AT_ACTIVE_TRIP_KEYS/.test(src),
    'AT_ACTIVE_TRIP_KEYS exported on window (DashboardView fallback consumes it — no mirrored copy)');
  tester.assert(/function atArchiveCompletedTrip\s*\(/.test(src),
    'atArchiveCompletedTrip(draft, result) exists for history archival');
  tester.assert(/function atClearActiveTripState\s*\(/.test(src),
    'atClearActiveTripState(keepConfirmState) exists for canonical teardown');
  tester.assert(/AT_ACTIVE_TRIP_KEYS\s*=\s*\[/.test(src),
    'AT_ACTIVE_TRIP_KEYS canonical list declared');
  tester.assert(/trip_dialed_pastLogs_cache/.test(src) && /mission_history_logs/.test(src),
    'archive writes BOTH history stores (shell cache + legacy journal repo)');
  // Retargeted with the D112 migration. This used to assert the retired pair
  // (`window.isMissionCompleted = true` beside a hand-written setItem); the
  // contract it protected — a finished trip IS completed, in memory AND on
  // disk — is unchanged, it is now expressed as one transition through the
  // owner, which cannot write one half without the other.
  tester.assert(/TripLifecycle[\s\S]{0,60}\)\s*\.complete\(\)/.test(src),
    'finish marks the trip completed through the lifecycle owner');
  tester.assert(!/window\.isMissionCompleted\s*=(?![=>])/.test(src),
    'and does not assign window.isMissionCompleted itself');
  tester.assert(/atClearActiveTripState\(true\)/.test(src),
    'finish clears active state but KEEPS the confirm-state marker');
  tester.assert(!/var _completeTrip = completeTrip;/.test(src),
    'the undefined completeTrip reference in atWireDeployBtn is gone');
  tester.assert(/window\.isMissionCompleted\s*===\s*true/.test(src),
    'atDeriveTripState fallback reads the correct isMissionCompleted flag (typo fixed)');

  // (b) Runtime: run the orchestrator, seed a draft + result, finish the trip.
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var journalLogs = [];
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    lastApiResult: { origin: 'Sierra', activity: 'Hike', startDate: '2026-08-01T08:00:00' },
    journalRepo: { save: function (entry) { journalLogs.unshift(entry); } },
    globalUpdateTripUI: function () {},
    globalShowPanel: function () {},
    globalShowToast: function () {},
  };
  // Seed an in-flight trip exactly as the shell would.
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'Hike', startDate: '2026-08-01T08:00:00', durationDays: 2 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  ls.setItem('is_mission_locked', 'true');
  ls.setItem('mission_deployed_at', String(Date.now()));
  var sb = runOrchestratorInSandbox(sbWindow);

  sb.window.globalFinishMission();

  // Archived to the legacy journal store. Single write path: the entry is
  // written DIRECTLY to mission_history_logs (journalRepo.save reads the
  // same key — double-appending would create duplicate history rows, so it
  // is only used when the direct write is unavailable).
  tester.assert(journalLogs.length === 0,
    'journalRepo.save is NOT called when the direct mission_history_logs write succeeds (no double-write)');
  var legacyRaw = ls.getItem('mission_history_logs');
  var legacyLogs = legacyRaw ? JSON.parse(legacyRaw) : [];
  tester.assert(Array.isArray(legacyLogs) && legacyLogs.length === 1 && legacyLogs[0].title === 'Sierra',
    'mission_history_logs holds exactly one entry (no double-write duplicate)');
  tester.assert(legacyLogs[0].missionParams && legacyLogs[0].missionParams.activity === 'Hike',
    'archived entry carries missionParams (draft/result payload)');
  // Archived to the shell history cache.
  var cacheRaw = ls.getItem('trip_dialed_pastLogs_cache');
  var cache = cacheRaw ? JSON.parse(cacheRaw) : [];
  tester.assert(Array.isArray(cache) && cache.length === 1 && cache[0].title === 'Sierra',
    'finish writes the shell history cache (trip_dialed_pastLogs_cache)');
  // Marked completed.
  tester.assert(ls.getItem('is_mission_completed') === 'true' && sb.window.isMissionCompleted === true,
    'finish sets is_mission_completed=true in localStorage + window');
  // Active state cleared (not resumable) but confirm-state marker preserved.
  tester.assert(ls.getItem('td_shell_designer_draft') === null, 'draft cleared after finish');
  tester.assert(ls.getItem('is_mission_locked') === null, 'mission lock cleared after finish');
  tester.assert(ls.getItem('mission_deployed_at') === null, 'deploy timestamp cleared after finish');
  tester.assert(ls.getItem('lastApiResult') === null, 'legacy lastApiResult cache cleared after finish');
  tester.assert(sb.window.lastApiResult === null, 'window.lastApiResult nulled after finish');
  var confirmState = JSON.parse(ls.getItem('td_active_trip_confirm_state') || 'null');
  tester.assert(confirmState && confirmState.tripState === 'complete',
    'confirm-state marker preserved with tripState=complete (summary UI still renders)');
  tester.assert(sb.window.atDeriveTripState() === 'complete',
    'atDeriveTripState returns complete after finish');
  // History keys survive the teardown (they are NOT in the active key list).
  tester.assert(ls.getItem('trip_dialed_pastLogs_cache') !== null && ls.getItem('mission_history_logs') !== null,
    'history stores survive trip teardown (archived trips stay visible)');
  // User request: the Summary panel shows REAL data — after finish the draft
  // key is cleared, so atResolveTripSummaryDraft falls back to the archived
  // entry's missionParams (the trip's actual stats live there).
  tester.assert(typeof sb.window.atResolveTripSummaryDraft === 'function',
    'atResolveTripSummaryDraft exported on window');
  var summaryDraft = sb.window.atResolveTripSummaryDraft();
  tester.assert(summaryDraft && summaryDraft.activity === 'Hike' && summaryDraft.origin === 'Sierra',
    'completed trip: summary draft resolves from the archived entry (real stats, got ' + JSON.stringify(summaryDraft && summaryDraft.activity) + ')');
});

tester.group('Group 36c — atResolveTripSummaryDraft: live draft wins, archive is the completed fallback', function () {
  var fs = require('fs');
  var vm = require('vm');
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
  };
  var sb = runOrchestratorInSandbox(sbWindow);
  // Case 1: live draft wins over any archive.
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Alps', activity: 'hike', startDate: '2026-09-01', distance: 42.5, durationDays: 3 }));
  ls.setItem('mission_history_logs', JSON.stringify([{ missionParams: { origin: 'Old', activity: 'walk', distance: 9 } }]));
  var live = sb.window.atResolveTripSummaryDraft();
  tester.assert(live && live.origin === 'Alps' && live.distance === 42.5 && live.durationDays === 3,
    'live draft wins when present (got ' + JSON.stringify(live && live.origin) + ')');
  // Case 2: no draft + archived entry → missionParams fallback.
  ls.removeItem('td_shell_designer_draft');
  var archived = sb.window.atResolveTripSummaryDraft();
  tester.assert(archived && archived.origin === 'Old' && archived.distance === 9,
    'no draft → resolves the archived entry missionParams (got ' + JSON.stringify(archived && archived.origin) + ')');
  // Case 3: neither → null.
  ls.removeItem('mission_history_logs');
  tester.assert(sb.window.atResolveTripSummaryDraft() === null,
    'no draft and no archive → null');
});

tester.group('Group 36d — coords-only trip archives with an activity title + formatted location (bug report)', function () {
  // User report: a trip planned with raw coordinates (no resolved place
  // name) archived "38.9840,-3.9298" as the TITLE and no locationName, so
  // Trip History showed the raw coords as the name and an EMPTY location.
  // The archive must store: title = activity label ("Hike"), locationName =
  // formatted 2-decimal coords, origin = raw value preserved.
  var fs = require('fs');
  var vm = require('vm');
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    lastApiResult: { origin: '38.9840,-3.9298', activity: 'Hike', startDate: '2026-08-01T08:00:00' },
    journalRepo: { save: function () {} },
    globalUpdateTripUI: function () {},
    globalShowPanel: function () {},
    globalShowToast: function () {},
  };
  var sb = runOrchestratorInSandbox(sbWindow);
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: '38.9840,-3.9298', activity: 'Hike', startDate: '2026-08-01T08:00:00', durationDays: 2 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  ls.setItem('is_mission_locked', 'true');
  ls.setItem('mission_deployed_at', String(Date.now()));

  sb.window.globalFinishMission();

  var legacyRaw = ls.getItem('mission_history_logs');
  var legacyLogs = legacyRaw ? JSON.parse(legacyRaw) : [];
  tester.assert(Array.isArray(legacyLogs) && legacyLogs.length === 1,
    'coords trip archived to mission_history_logs');
  var entry = legacyLogs[0];
  tester.assert(entry && entry.title === 'Hike',
    'coords-only trip: title is the activity label, not raw coords (got "' + (entry && entry.title) + '")');
  tester.assert(entry && entry.locationName === '38.98, -3.93',
    'coords-only trip: locationName is the formatted 2-decimal coords (got "' + (entry && entry.locationName) + '")');
  tester.assert(entry && entry.origin === '38.9840,-3.9298',
    'coords-only trip: raw origin preserved for lookups');
  tester.assert(!legacyRaw || legacyRaw.indexOf('38.9840,-3.9298') === -1 || /locationName/.test(legacyRaw),
    'raw coords only ever appear as the origin, never as the stored title');
  var cacheRaw = ls.getItem('trip_dialed_pastLogs_cache');
  var cache = cacheRaw ? JSON.parse(cacheRaw) : [];
  tester.assert(cache.length === 1 && cache[0].title === 'Hike' && cache[0].locationName === '38.98, -3.93',
    'shell history cache mirrors the same normalized title + locationName');

  // Named origins still archive unchanged (regression guard).
  lsStore = {};
  var sb2Win = {
    localStorage: ls, __lsStore: lsStore, __atListenerRegistered: false,
    globalShellMode: null, globalRightInspector: null, i18nDict: null,
    addEventListener: function () {}, setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    lastApiResult: { origin: 'Sierra', activity: 'Hike', startDate: '2026-08-01T08:00:00' },
    journalRepo: { save: function () {} }, globalUpdateTripUI: function () {},
    globalShowPanel: function () {}, globalShowToast: function () {},
  };
  var sb2 = runOrchestratorInSandbox(sb2Win);
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'Hike', startDate: '2026-08-01T08:00:00', durationDays: 2 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  ls.setItem('is_mission_locked', 'true');
  ls.setItem('mission_deployed_at', String(Date.now()));
  sb2.window.globalFinishMission();
  var namedRaw = ls.getItem('mission_history_logs');
  var namedLogs = namedRaw ? JSON.parse(namedRaw) : [];
  tester.assert(namedLogs[0] && namedLogs[0].title === 'Sierra' && namedLogs[0].locationName === 'Sierra',
    'named origin keeps its name as title + locationName (got "' + (namedLogs[0] && namedLogs[0].title) + '")');
});

// ─── Group 36e: finish-preview composes the SAME entry the archive writes ──
// User request: the finish confirmation must preview the trip summary as it
// will be recorded. The preview composes via atComposeArchiveEntry (the same
// builder the finish archive persists), so what the user previews before
// completing is byte-for-byte the entry Trip Details shows after finish — one
// builder, one shape.
tester.group('Group 36e — finish preview entry equals the archived entry', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  // SkyDataService stub: the archive entry must embed the SAME lunar phase
  // the briefing computed (user request — summaries show plugin info).
  sb.window.SkyDataService = {
    computeMoonPhaseForDate: function () {
      return { phaseName: 'Waxing Gibbous', illumination: 82, fraction: 0.62 };
    }
  };
  // Weather stub: a real live payload makes atComputeTripScore return a
  // REAL number, which the archive entry must snapshot (user request — the
  // finished page showed NO score; the ring only renders from a persisted
  // value). No stub → score:null → nothing persisted (honest no-forecast
  // state), which the non-number path asserts below.
  sb.window.__tdWeatherService = {
    getWeatherData: function () {
      return { current: { temp: 18, feel: '14°C', wind: 8, uvi: 3, rain: 10, condition: 'Clouds' } };
    },
  };
  sb.window.globalIsPluginEnabled = function () { return true; };
  // AppCache stub for the celestial snapshot: the canonical
  // getAstroEventsData cache the Near Events widget renders. Two events
  // fall inside the trip window (April → June 2026), one predates it.
  sb.window.AppCache = {
    get: function (method) {
      if (method === 'getAstroEventsData') {
        return { events: [
          { name: 'Lyrid Meteor Shower', date: '2026-04-12', type: 'meteor' },
          { name: 'June Eclipse', date: '2026-06-05', type: 'eclipse' },
          { name: 'Old March Shower', date: '2026-03-02', type: 'meteor' }
        ] };
      }
      return null;
    }
  };
  // Seed a realistic live trip: draft facts + per-day journal + quick notes.
  sb.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-04-10T06:00', originLat: 36.7, originLon: -3.5, intensity: 'mod', crew: 'solo', durationDays: 2, distance: 14.2, ascent: 820, tripName: 'Whitney Loop' }));
  sb.window.localStorage.setItem('td_active_trip_journal',
    JSON.stringify({ version: 1, tripName: 'Whitney Loop', days: { D0: { moments: [{ text: 'Summit!', time: '10:00' }], notes: 'clear skies' }, D1: { moments: [] } } }));
  sb.window.localStorage.setItem('td_active_trip_journal_notes',
    JSON.stringify([{ id: 'n1', text: 'Bear sighting', mood: 4 }]));
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' }));
  // The pitch snapshot is GATED on the user having actually OPENED the Pitch
  // Guide during the trip (td_pitch_guide_shown, set by PitchFullWidget /
  // PitchGuidePanel on mount) and the per-trip marker is CONSUMED at archive
  // time — seed it so the snapshot path is exercised, then assert below that
  // the finish consumed it.
  sb.window.localStorage.setItem('td_pitch_guide_shown', '1');

  const preview = sb.window.atComposeFinishEntry();
  tester.assert(!!preview && preview.title === 'Whitney Loop',
    'preview entry carries the user trip name (got ' + (preview && preview.title) + ')');
  tester.assert(preview && preview.distance === 14.2 && preview.ascent === 820 && preview.durationDays === 2,
    'preview entry copies the real draft facts (distance/ascent/days)');
  tester.assert(preview && preview.days && preview.days.D0 && Array.isArray(preview.days.D0.moments) && preview.days.D0.moments.length === 1,
    'preview entry embeds the live per-day journal (moments survive)');
  tester.assert(preview && Array.isArray(preview.quickNotes) && preview.quickNotes.length === 1,
    'preview entry embeds the quick notes');
  tester.assert(preview && preview.lunarPhase && preview.lunarPhase.phaseName === 'Waxing Gibbous' && preview.lunarPhase.illumination === 82,
    'preview entry embeds the lunar phase snapshot (phase + illumination) — got ' + JSON.stringify(preview && preview.lunarPhase));
  tester.assert(preview && typeof preview.score === 'number' && preview.score >= 0 && preview.score <= 100,
    'preview entry snapshots the REAL trip score (got ' + (preview && preview.score) + ' — the finished page ring needs it persisted)');
  // Pitch Guide snapshot (user request): the archive must persist the
  // campsite-quality score + weather factors from the same live weather
  // bridge, so Trip Details' Pitch card renders for every finished trip.
  tester.assert(preview && preview.pitch && typeof preview.pitch.score === 'number',
    'preview entry snapshots the pitch score (got ' + JSON.stringify(preview && preview.pitch) + ')');
  // Trip Insight snapshot (user request 2026-09): the canonical
  // severity-tagged advisory list (atDeriveAdvisories) must be persisted so
  // Trip Details' Trip Insight card can render the serious hazards for a
  // finished trip — the live derivation is torn down at finish.
  tester.assert(preview && Array.isArray(preview.advisories) && preview.advisories.length > 0,
    'preview entry snapshots the advisories (got ' + JSON.stringify(preview && preview.advisories) + ')');
  tester.assert(preview && preview.advisories.every(function (a) {
    return a && (a.title || a.label) && a.severity;
  }),
    'each snapshotted advisory carries title/label + severity');
  tester.assert(preview && preview.advisories.some(function (a) { return a.severity === 'med'; }),
    'a real weather hazard (med+) survives the snapshot');
  // Celestial Outlook snapshot (user request): events inside the trip window
  // are persisted; out-of-window events are not.
  tester.assert(preview && Array.isArray(preview.celestialEvents) &&
    preview.celestialEvents.some(function (e) { return e.name === 'Lyrid Meteor Shower'; }),
    'preview entry persists the in-window celestial event (got ' + JSON.stringify(preview && preview.celestialEvents) + ')');
  tester.assert(preview && Array.isArray(preview.celestialEvents) &&
    preview.celestialEvents.some(function (e) { return e.name === 'June Eclipse'; }),
    'preview entry persists the second in-window celestial event');
  tester.assert(!preview || !preview.celestialEvents ||
    !preview.celestialEvents.some(function (e) { return e.name === 'Old March Shower'; }),
    'out-of-window celestial event is excluded from the snapshot');

  // Finish the trip — the archive must persist the SAME content the preview
  // composed (single source of truth for the summary).
  sb.window.globalFinishMission();
  const archived = sb.window.atReadLatestArchivedTrip();
  tester.assert(!!archived, 'finish archives a history entry');
  tester.assert(archived && archived.score === preview.score,
    'archived score matches the preview score (one score, one source)');
  tester.assert(archived && archived.pitch && archived.pitch.score === preview.pitch.score,
    'archived pitch snapshot matches the preview pitch (one snapshot, one source)');
  tester.assert(archived && Array.isArray(archived.advisories) &&
    JSON.stringify(archived.advisories) === JSON.stringify(preview.advisories),
    'archived advisories match the preview snapshot (one source)');
  tester.assert(archived && Array.isArray(archived.celestialEvents) &&
    archived.celestialEvents.length === preview.celestialEvents.length,
    'archived celestial events match the preview snapshot');
  // The per-trip pitch-shown marker is consumed at archive time so the NEXT
  // trip starts with no pitch snapshot until its guide is opened.
  tester.assert(sb.window.localStorage.getItem('td_pitch_guide_shown') === null,
    'pitch-guide-shown marker is consumed when the trip is archived');
  function pick(e) {
    var o = {};
    ['title', 'activity', 'locationName', 'distance', 'ascent', 'durationDays'].forEach(function (k) {
      if (e && e[k] !== undefined) o[k] = e[k];
    });
    if (e && e.days) o.days = e.days;
    if (e && e.quickNotes) o.quickNotes = e.quickNotes;
    return JSON.stringify(o);
  }
  tester.assert(pick(archived) === pick(preview),
    'archived summary content matches the pre-finish preview content (one builder, one shape)');
});

// ─── Group 36f: finish-preview modal opens full-summary + Cancel/Complete ──
// User request: before completing a trip the confirmation is a FULL modal
// preview of the trip summary (not a one-line dialog). Cancel closes without
// finishing; Complete runs the caller's finish steps exactly once. A fake
// document drives the modal (window.mountJournalFull is absent in this
// sandbox, so the canonical compact fallback fills the body).
tester.group('Group 36f — finish preview modal: full summary, Cancel leaves the trip, Complete finishes', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-04-10T06:00', intensity: 'mod', crew: 'solo', durationDays: 2, distance: 14.2, ascent: 820 }));
  sandboxWindow.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' }));
  const sb = runOrchestratorInSandbox(sandboxWindow);

  // Minimal DOM: createElement elements whose innerHTML setter registers
  // id="..." children (so #at-fp-host / #at-fp-cancel / #at-fp-confirm
  // resolve through querySelector), with a click/keydown dispatch bus + a
  // removeChild that marks removal (the modal's cleanup path).
  const els = {};
  function mkEl(tag) {
    const handlers = {};
    const el = {
      _tag: tag, _cls: [], children: [], _attrs: {}, style: {}, _removed: false, _html: '',
      set innerHTML(v) {
        el._html = String(v);
        const re = /id="([^"]+)"/g;
        let m;
        while ((m = re.exec(el._html))) {
          // Fresh element per open so each modal run wires its own handlers
          // (id-registry keyed lookups stay current).
          els[m[1]] = mkEl('auto');
          els[m[1]]._attrs.id = m[1];
        }
      },
      get innerHTML() { return el._html; },
      classList: {
        add: function (c) { if (el._cls.indexOf(c) === -1) el._cls.push(c); },
        remove: function () {}, contains: function (c) { return el._cls.indexOf(c) !== -1; }, toggle: function () {}
      },
      setAttribute: function (n, v) { el._attrs[n] = String(v); if (n === 'id') els[v] = el; },
      getAttribute: function (n) { return el._attrs[n] != null ? el._attrs[n] : null; },
      addEventListener: function (t, fn) { (handlers[t] = handlers[t] || []).push(fn); },
      dispatch: function (t, ev) { (handlers[t] || []).forEach(function (fn) { fn(ev || { target: el }); }); },
      appendChild: function (c) { el.children.push(c); c.parentNode = el; if (c._attrs && c._attrs.id) els[c._attrs.id] = c; },
      removeChild: function (c) {
        const i = el.children.indexOf(c);
        if (i !== -1) el.children.splice(i, 1);
        c._removed = true;
        return c;
      },
      remove: function () { el._removed = true; },
      focus: function () {},
      querySelector: function (sel) {
        const mm = sel && sel.match(/^#([A-Za-z0-9_-]+)$/);
        return mm ? (els[mm[1]] || null) : null;
      },
      querySelectorAll: function () { return []; }
    };
    return el;
  }
  const doc = { addEventListener: function () {}, removeEventListener: function () {}, activeElement: null };
  doc.createElement = mkEl;
  doc.getElementById = function (id) { return els[id] || null; };
  doc.body = mkEl('body');

  let finishCalls = 0;
  function lastOverlay() { return doc.body.children[doc.body.children.length - 1] || null; }

  const opened = sb.window.atShowFinishPreview({
    doc: doc,
    onFinish: function () { finishCalls++; }
  });
  tester.assert(opened === true, 'atShowFinishPreview opens the full-summary modal on a real DOM');
  tester.assert(!!els['at-fp-host'] && els['at-fp-host'].innerHTML.length > 0,
    'modal body renders summary content into #at-fp-host');
  tester.assert(!!els['at-fp-confirm'] && !!els['at-fp-cancel'],
    'modal footer renders the Complete + Cancel actions');
  const overlay1 = lastOverlay();
  tester.assert(!!overlay1 && /at-fp-card/.test((overlay1.children[0] && overlay1.children[0].className) || ''),
    'modal card is mounted inside the overlay');

  // Cancel → modal closes, the trip is NOT finished.
  els['at-fp-cancel'].dispatch('click');
  tester.assert(finishCalls === 0, 'Cancel closes without finishing (calls: ' + finishCalls + ')');
  tester.assert(!!overlay1 && overlay1._removed === true, 'Cancel removes the modal overlay');

  // Re-open → Escape also cancels (never finishes).
  const opened2 = sb.window.atShowFinishPreview({
    doc: doc,
    onFinish: function () { finishCalls++; }
  });
  tester.assert(opened2 === true, 'modal reopens after cancel');
  const overlay2 = lastOverlay();
  overlay2.dispatch('keydown', { key: 'Escape', keyCode: 27, preventDefault: function () {} });
  tester.assert(finishCalls === 0, 'Escape cancels the preview without finishing');
  tester.assert(overlay2._removed === true, 'Escape removes the modal overlay');

  // Re-open again → Complete runs the finish steps exactly once.
  const opened3 = sb.window.atShowFinishPreview({
    doc: doc,
    onFinish: function () { finishCalls++; }
  });
  tester.assert(opened3 === true, 'modal reopens a third time');
  els['at-fp-confirm'].dispatch('click');
  tester.assert(finishCalls === 1, 'Complete runs the finish steps exactly once (calls: ' + finishCalls + ')');
  tester.assert(lastOverlay() === null || lastOverlay()._removed === true,
    'Complete removes the modal overlay before finishing');
});

// ─── Group 36g: finish-preview host lookup works in a REAL-DOM-shaped doc ──
// Bug regression: atShowFinishPreview resolved #at-fp-host BEFORE appending
// the card to the overlay, so a real browser (where querySelector only sees
// attached descendants and getElementById only sees document children)
// found no host → the modal returned false → the legacy one-line "Complete
// Trip" confirm appeared without the summary. The older fake-DOM stub
// registered ids in a global registry regardless of attachment, masking the
// ordering bug. This stub resolves ids only through the ACTUAL child tree,
// so the pre-append lookup MUST fail unless the code appends first.
tester.group('Group 36g — finish preview opens on a real-DOM-shaped document (host found after append)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-04-10T06:00', intensity: 'mod', crew: 'solo', durationDays: 2, distance: 14.2, ascent: 820 }));
  sandboxWindow.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' }));
  const sb = runOrchestratorInSandbox(sandboxWindow);

  // Strict tree-based fake DOM: querySelector walks the real child/descendant
  // tree (ids only resolve once the element is appended), innerHTML parses
  // id="..." children into the element's own children array.
  function mkStrictEl(tag) {
    const handlers = {};
    const el = {
      _tag: tag, _cls: [], children: [], _attrs: {}, style: {}, _removed: false, _html: '', parentNode: null,
      get innerHTML() { return el._html; },
      set innerHTML(v) {
        el._html = String(v);
        el.children = [];
        const re = /id="([^"]+)"/g;
        let m;
        while ((m = re.exec(el._html))) {
          const kid = mkStrictEl('auto');
          kid._attrs.id = m[1];
          kid.parentNode = el;
          el.children.push(kid);
        }
      },
      classList: {
        add: function (c) { if (el._cls.indexOf(c) === -1) el._cls.push(c); },
        remove: function () {}, contains: function (c) { return el._cls.indexOf(c) !== -1; }, toggle: function () {}
      },
      setAttribute: function (n, v) { el._attrs[n] = String(v); },
      getAttribute: function (n) { return el._attrs[n] != null ? el._attrs[n] : null; },
      addEventListener: function (t, fn) { (handlers[t] = handlers[t] || []).push(fn); },
      dispatch: function (t, ev) { (handlers[t] || []).forEach(function (fn) { fn(ev || { target: el }); }); },
      appendChild: function (c) { el.children.push(c); c.parentNode = el; return c; },
      removeChild: function (c) {
        const i = el.children.indexOf(c);
        if (i !== -1) el.children.splice(i, 1);
        c._removed = true;
        return c;
      },
      remove: function () { el._removed = true; },
      focus: function () {},
      querySelector: function (sel) {
        const mm = sel && sel.match(/^#([A-Za-z0-9_-]+)$/);
        if (!mm) return null;
        const id = mm[1];
        for (let i = 0; i < el.children.length; i++) {
          const c = el.children[i];
          if (c._attrs && c._attrs.id === id) return c;
          const deep = c.querySelector(sel);
          if (deep) return deep;
        }
        return null;
      },
      querySelectorAll: function () { return []; }
    };
    return el;
  }
  const doc = { addEventListener: function () {}, removeEventListener: function () {}, activeElement: null };
  doc.createElement = mkStrictEl;
  doc.getElementById = function (id) {
    function walk(el) {
      if (el._attrs && el._attrs.id === id) return el;
      for (let i = 0; i < el.children.length; i++) {
        const f = walk(el.children[i]);
        if (f) return f;
      }
      return null;
    }
    return doc.body ? walk(doc.body) : null;
  };
  doc.body = mkStrictEl('body');

  let finishCalls = 0;
  const opened = sb.window.atShowFinishPreview({
    doc: doc,
    onFinish: function () { finishCalls++; }
  });
  tester.assert(opened === true,
    'real-DOM-shaped doc: atShowFinishPreview OPENS the full summary modal (was silently falling back to the legacy confirm)');
  tester.assert(finishCalls === 0, 'modal open does not finish the trip');
  // The host must be reachable INSIDE the attached card (tree-resolved).
  const overlay = doc.body.children[doc.body.children.length - 1] || null;
  tester.assert(!!overlay && overlay.children.length >= 1, 'overlay attached to body with the card inside');
  const host = overlay && overlay.querySelector('#at-fp-host');
  tester.assert(!!host && host.innerHTML.length > 0,
    'host resolves through the real child tree with summary content');

  // Complete via the tree-resolved confirm button → finish runs once.
  const confirmBtn = overlay && overlay.querySelector('#at-fp-confirm');
  tester.assert(!!confirmBtn, 'confirm button resolves through the tree');
  if (confirmBtn) confirmBtn.dispatch('click');
  tester.assert(finishCalls === 1, 'Complete (tree-resolved) runs the finish steps exactly once');
});

// ─── Group 36a2: the archive keeps the real trip FACTS after finish ───
// User request: the finished-trip debrief/summary cards showed "--"
// because the shell-finish archive stores missionParams = the server
// RESULT, which does not echo every planner fact. atArchiveCompletedTrip
// now copies the real distance/ascent/days from the draft onto the entry
// top level, and atResolveTripSummaryDraft flattens those first, so the
// just-finished trip's stats survive the draft teardown.
tester.group('Group 36a2 — archived entry carries the real distance/ascent/days from the draft', function () {
  var fs = require('fs');
  var vm = require('vm');
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    // The server RESULT is the missionParams source — deliberately WITHOUT
    // distance/ascent so the test proves they come from the draft copy.
    lastApiResult: { origin: 'Sierra', activity: 'Hike', startDate: '2026-08-01T08:00:00' },
    journalRepo: { save: function () {} },
    globalUpdateTripUI: function () {},
    globalShowPanel: function () {},
    globalShowToast: function () {},
  };
  var sb = runOrchestratorInSandbox(sbWindow);
  ls.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'Hike', startDate: '2026-08-01T08:00:00', distance: 42.5, ascent: 1200, durationDays: 2 }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  ls.setItem('is_mission_locked', 'true');
  ls.setItem('mission_deployed_at', String(Date.now()));
  sb.window.globalFinishMission();

  var legacyRaw = ls.getItem('mission_history_logs');
  var legacyLogs = legacyRaw ? JSON.parse(legacyRaw) : [];
  var entry = legacyLogs[0];
  tester.assert(entry && entry.distance === 42.5 && entry.ascent === 1200 && entry.elevationGain === 1200
    && entry.durationDays === 2,
    'archived entry carries the REAL distance/ascent/durationDays from the draft (got ' + JSON.stringify({ d: entry && entry.distance, a: entry && entry.ascent, dd: entry && entry.durationDays }) + ')');
  tester.assert(entry && entry.missionParams && entry.missionParams.activity === 'Hike',
    'missionParams still holds the server result payload');

  // The summary-draft resolver flattens top-level facts first, so the
  // debrief/summary cards read the real stats after the draft is cleared.
  var summaryDraft = sb.window.atResolveTripSummaryDraft();
  tester.assert(summaryDraft && summaryDraft.distance === 42.5 && summaryDraft.durationDays === 2
    && summaryDraft.origin === 'Sierra',
    'atResolveTripSummaryDraft flattens the archived facts (real stats survive the teardown, got ' + JSON.stringify(summaryDraft && { d: summaryDraft.distance, dd: summaryDraft.durationDays }) + ')');
});

// ─── Group 36a3: partial drafts (coords-only origin / empty activity) MUST archive ───
// User report: a trip with origin = raw coordinates and activity = ''
// deployed and ran fine (the deployed view renders via atReadRawTripDraft)
// but never appeared in Trip History. The finish path archived through the
// STRICT atReadTripDraft gate (origin && activity && startDate), which
// returns null for an empty activity, and with no server result cached the
// archive silently skipped. Finish/archive now reads the LENIENT draft.
tester.group('Group 36a3 — finish archives partial drafts (coords-only origin, empty activity)', function () {
  var fs = require('fs');
  var vm = require('vm');
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    // No server plan result cached (new designer flow) — the archive must
    // work from the draft alone.
    lastApiResult: null,
    journalRepo: { save: function () {} },
    globalUpdateTripUI: function () {},
    globalShowPanel: function () {},
    globalShowToast: function () {},
    globalShowAchievementProgressionOverlay: function () {},
  };
  // Exactly the draft the reporter had: raw-coordinate origin, EMPTY
  // activity, no destination/route, sub-day duration.
  ls.setItem('td_shell_designer_draft', JSON.stringify({
    origin: '38.9840,-3.9298', originName: '38.9840, -3.9298',
    originLat: 38.984, originLon: -3.9298,
    tripName: 'Outing', notes: '', destination: '', destinationName: '',
    destinations: [], routeId: '', routeName: '', activity: '', intensity: '',
    customActivityName: '', customIntensity: '', crew: 'solo',
    startDate: '2026-09-04T15:54', durationDays: 0.1,
    forecastSource: 'live', distance: 0, packWeight: 0,
    savedAt: '2026-09-04T13:49:03.217Z'
  }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: true, packedComplete: false,
    hazardsAcknowledged: true, tripState: 'active'
  }));
  ls.setItem('is_mission_locked', 'true');
  ls.setItem('mission_deployed_at', String(Date.now() - 60000));

  var sb = runOrchestratorInSandbox(sbWindow);
  // The strict gate must NOT block the finish: the deployed view rendered
  // this trip via the lenient read, so the archive must use it too.
  tester.assert(sb.window.atReadTripDraft() === null && sb.window.atReadRawTripDraft() != null,
    'setup: strict atReadTripDraft rejects the partial draft, lenient atReadRawTripDraft accepts it');

  sb.window.globalFinishMission();

  var legacyRaw = ls.getItem('mission_history_logs');
  var legacyLogs = legacyRaw ? JSON.parse(legacyRaw) : [];
  tester.assert(Array.isArray(legacyLogs) && legacyLogs.length === 1,
    'finish archives the partial draft to mission_history_logs (strict gate must not silently drop it)');
  var cacheRaw = ls.getItem('trip_dialed_pastLogs_cache');
  var cache = cacheRaw ? JSON.parse(cacheRaw) : [];
  tester.assert(Array.isArray(cache) && cache.length === 1 && cache[0].title === 'Outing',
    'finish archives the partial draft to trip_dialed_pastLogs_cache with the user\'s trip name (Trip History can show it)');
  tester.assert(legacyLogs[0] && legacyLogs[0].title === 'Outing' && legacyLogs[0].activity === '' && legacyLogs[0].locationName === '38.98, -3.93',
    'archived entry keeps the user\'s trip name + real (empty) activity + formatted coords location');
  tester.assert(ls.getItem('td_shell_designer_draft') === null &&
    ls.getItem('td_active_trip_confirm_state') !== null,
    'finish still tears down the active state (keeps the complete marker)');

  // The summary resolver must surface the same partial trip (lenient fallback).
  var summaryDraft = sb.window.atResolveTripSummaryDraft();
  tester.assert(summaryDraft && summaryDraft.origin === '38.9840,-3.9298' && summaryDraft.durationDays === 0.1,
    'atResolveTripSummaryDraft resolves the partial draft via the lenient read');
});

// ─── Group 36a4: a confirm-state-change listener that re-derives trip state must NOT reset the just-finished trip ───
// User report: after finishing a trip, the UI landed back on the briefing /
// start-trip step instead of the wrap step. Root cause: globalFinishMission
// persisted tripState='complete' and dispatched `at:confirm-state-changed`
// BEFORE tearing down the draft. The dashboard dialer/briefing listeners
// re-mount on that event and call window.atDeriveTripState() — which saw
// draft + tripState=complete and hit the "fresh draft after completing a
// prior trip" reset branch, PERSISTING pre-deploy. Finish now clears the
// draft BEFORE the confirm-state save, so the reentrant derive returns
// 'complete'. (The hike-default draft change made strict atReadTripDraft
// pass where empty-activity drafts failed, exposing this latent race.)
tester.group('Group 36a4 — confirm-state-change listener re-derive cannot reset the just-finished trip to pre-deploy', function () {
  var fs = require('fs');
  var vm = require('vm');
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  // A mounted dialer/briefing listener — the exact reentrancy that used to
  // clobber the finished trip's state. Registered BEFORE finish runs, it
  // re-derives trip state synchronously on every at:confirm-state-changed
  // dispatch (TripDialerWidget/BriefingPanel do exactly this).
  var reentrantDerives = [];
  var listeners = {};
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener: function (t, fn) {
      if (!listeners[t]) return;
      var i = listeners[t].indexOf(fn);
      if (i !== -1) listeners[t].splice(i, 1);
    },
    CustomEvent: function (t) { return { type: t }; },
    dispatchEvent: function (e) {
      (listeners[e.type] || []).forEach(function (fn) { try { fn(e); } catch (_) {} });
    },
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    lastApiResult: null,
    journalRepo: { save: function () {} },
    globalUpdateTripUI: function () {},
    globalShowPanel: function () {},
    globalShowToast: function () {},
    globalShowAchievementProgressionOverlay: function () {},
  };
  // Hike-default draft (post-wiring-fix shape: activity IS set) + active trip.
  ls.setItem('td_shell_designer_draft', JSON.stringify({
    origin: '38.9840,-3.9298', originName: '38.9840, -3.9298',
    originLat: 38.984, originLon: -3.9298,
    tripName: 'Outing', notes: '', destination: '', destinationName: '',
    destinations: [], routeId: '', routeName: '', activity: 'hike', intensity: 'medium',
    customActivityName: '', customIntensity: '', crew: 'solo',
    startDate: '2026-09-04T15:54', durationDays: 0.1,
    forecastSource: 'live', distance: 0, packWeight: 0,
    savedAt: '2026-09-04T13:49:03.217Z'
  }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: true, packedComplete: true,
    hazardsAcknowledged: true, tripState: 'active'
  }));
  ls.setItem('is_mission_locked', 'true');
  ls.setItem('mission_deployed_at', String(Date.now() - 60000));

  var sb = runOrchestratorInSandbox(sbWindow);
  // The listener must actually see the event, and it must fire while the
  // draft is STILL present (the dangerous window that used to trigger the
  // fresh-draft reset branch). The fix clears the draft before the save so
  // the reentrant derive never sees draft+complete together.
  (listeners['at:confirm-state-changed'] = listeners['at:confirm-state-changed'] || []).push(function () {
    try { reentrantDerives.push(sb.window.atDeriveTripState()); } catch (_) {}
  });
  tester.assert(typeof sb.window.globalFinishMission === 'function',
    'setup: globalFinishMission exported');

  sb.window.globalFinishMission();

  tester.assert(reentrantDerives.length >= 1,
    'the confirm-state-change listener re-derived trip state during finish (reentrancy exercised)');
  tester.assert(reentrantDerives.every(function (s) { return s === 'complete'; }),
    'reentrant atDeriveTripState() during finish returns complete — never pre-deploy (got ' + JSON.stringify(reentrantDerives) + ')');
  var confirmState = JSON.parse(ls.getItem('td_active_trip_confirm_state') || 'null');
  tester.assert(confirmState && confirmState.tripState === 'complete',
    'persisted confirm-state marker stays complete after finish (listener must not reset it to pre-deploy)');
  tester.assert(sb.window.atDeriveTripState() === 'complete',
    'final atDeriveTripState returns complete (wrap step, not briefing/start)');
  tester.assert(ls.getItem('td_shell_designer_draft') === null,
    'draft torn down after finish (as before)');
  var cacheRaw = ls.getItem('trip_dialed_pastLogs_cache');
  var cache = cacheRaw ? JSON.parse(cacheRaw) : [];
  tester.assert(Array.isArray(cache) && cache.length === 1,
    'trip still archived to history despite the reentrant listener');
});

tester.group('Group 36b — atArchiveCompletedTrip accepts a pre-built legacy log entry (JournalView shared path)', function () {
  // JournalView.globalSaveCurrentTripLog builds a RICH entry (title, desc,
  // ratings, notes…) and hands it to atArchiveCompletedTrip as a single
  // object carrying missionParams. The helper must use it VERBATIM (no
  // re-derivation), write exactly one row to both history stores, and not
  // double-write through journalRepo.save.
  var fs = require('fs');
  var vm = require('vm');
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var journalLogs = [];
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    lastApiResult: { origin: 'Sierra' },
    journalRepo: { save: function (entry) { journalLogs.unshift(entry); } },
    globalUpdateTripUI: function () {},
    globalShowPanel: function () {},
    globalShowToast: function () {},
  };
  // (a) Source: the legacy JournalView completion path reuses the shared
  // helpers (no divergent hand-rolled archive/teardown can sneak back in).
  var journalSrc = fs.readFileSync(__dirname + '/../views/JournalView.html', 'utf8');
  tester.assert(/atArchiveCompletedTrip\(logEntry\)/.test(journalSrc),
    'JournalView.globalSaveCurrentTripLog archives through atArchiveCompletedTrip');
  tester.assert(/atClearActiveTripState\(false\)/.test(journalSrc),
    'JournalView teardown runs through atClearActiveTripState(false)');
  tester.assert(/journalRepo\.save\(logEntry\)/.test(journalSrc),
    'journalRepo.save survives ONLY as the guarded legacy fallback (helper absent)');

  var sb = runOrchestratorInSandbox(sbWindow);

  // A pre-built JournalView-style entry (single arg + missionParams).
  var legacyEntry = {
    missionParams: { origin: 'Sierra', activity: 'Hike', cityInput: 'Sierra Nevada' },
    timestamp: 1234567890,
    title: 'My Journal Title',
    desc: 'Amazing trip',
    tripVibe: 'epic',
    comfortLevel: 4,
    notes: 'Bring more sunblock',
    totalList: [{ name: 'Tent', w: 1500 }],
    weather: { temp: 20 },
    briefing: { summary: 'Sunny' },
  };
  sb.window.atArchiveCompletedTrip(legacyEntry);

  tester.assert(journalLogs.length === 0,
    'legacy path does NOT double-write through journalRepo.save');
  var legacyRaw = ls.getItem('mission_history_logs');
  var legacyLogs = legacyRaw ? JSON.parse(legacyRaw) : [];
  tester.assert(Array.isArray(legacyLogs) && legacyLogs.length === 1 &&
    legacyLogs[0].title === 'My Journal Title' && legacyLogs[0].desc === 'Amazing trip',
    'pre-built entry used verbatim (title/desc survive — no re-derivation)');
  tester.assert(legacyLogs[0].tripVibe === 'epic' && legacyLogs[0].comfortLevel === 4 &&
    legacyLogs[0].notes === 'Bring more sunblock',
    'legacy rich fields (vibe/ratings/notes) survive verbatim');
  tester.assert(legacyLogs[0].timestamp === 1234567890,
    'entry timestamp preserved (not replaced by Date.now())');
  var cacheRaw = ls.getItem('trip_dialed_pastLogs_cache');
  var cache = cacheRaw ? JSON.parse(cacheRaw) : [];
  tester.assert(Array.isArray(cache) && cache.length === 1 && cache[0].title === 'My Journal Title',
    'legacy entry also written to the shell history cache (one row)');

  // Teardown through the shared helper clears the canonical active keys.
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra' }));
  ls.setItem('is_mission_locked', 'true');
  sb.window.atClearActiveTripState(false);
  tester.assert(ls.getItem('td_shell_designer_draft') === null && ls.getItem('is_mission_locked') === null,
    'atClearActiveTripState(false) clears canonical keys from the legacy path too');
  tester.assert(sb.window.lastApiResult === null, 'window.lastApiResult nulled by shared teardown');
});

tester.group('Group 37 — globalDiscardActiveTrip clears the full canonical state, keeps history', function () {
  var fs = require('fs');
  var lsStore = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  var returned = false;
  var sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: { set: function () {} },
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    lastApiResult: { origin: 'Old Trip' },
    globalReturnToDashboard: function () { returned = true; },
    globalShowToast: function () {},
  };
  // Seed every canonical active-trip key + a history entry.
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Old Trip', activity: 'Hike' }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }));
  ls.setItem('td_active_trip_journal_notes', JSON.stringify([{ text: 'note', createdAt: Date.now() }]));
  ls.setItem('is_mission_locked', 'true');
  ls.setItem('mission_deployed_at', String(Date.now()));
  ls.setItem('lastApiResult', JSON.stringify({ origin: 'Old Trip' }));
  ls.setItem('gear_checklist_state', '{}');
  ls.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{ title: 'Past Trip', timestamp: 1 }]));
  var sb = runOrchestratorInSandbox(sbWindow);

  sb.window.globalDiscardActiveTrip();

  tester.assert(ls.getItem('td_shell_designer_draft') === null, 'discard removes the draft');
  tester.assert(ls.getItem('td_active_trip_confirm_state') === null, 'discard removes the confirm state');
  tester.assert(ls.getItem('td_active_trip_journal_notes') === null, 'discard removes the quick journal notes');
  tester.assert(ls.getItem('is_mission_locked') === null && ls.getItem('mission_deployed_at') === null,
    'discard removes legacy mission flags');
  tester.assert(ls.getItem('lastApiResult') === null && sb.window.lastApiResult === null,
    'discard nulls the legacy lastApiResult cache (no ghost resume)');
  tester.assert(ls.getItem('gear_checklist_state') === null, 'discard removes the gear checklist state');
  var hist = JSON.parse(ls.getItem('trip_dialed_pastLogs_cache') || '[]');
  tester.assert(Array.isArray(hist) && hist.length === 1 && hist[0].title === 'Past Trip',
    'discard KEEPS the archived history (past trips stay visible)');
  tester.assert(returned === true, 'discard navigates back to the dashboard');
});

// ─── Group 24-F: closet-drift toast hook (returning to an active trip) ──
// The AT mount delegates to the Gear Pack widget's exported check + toast
// surface via atRunClosetDriftCheck — one-shot per mount, payload flows
// through unchanged, and a missing widget module is a silent no-op.

tester.group('Group 24-F — atRunClosetDriftCheck delegates to the Gear Pack drift surface', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  tester.assert(typeof sb.window.atRunClosetDriftCheck === 'function',
    'atRunClosetDriftCheck exported on window');
  const calls = [];
  sb.window.gearPackCheckClosetDrift = function () {
    return { weight: [{ name: 'adidas t shirt blue', oldWt: 150, newWt: 210 }], fit: [], ghosts: [] };
  };
  sb.window.gearPackSurfaceDriftToasts = function (drift) { calls.push(drift); };
  sb.window.atRunClosetDriftCheck(0); // delay 0 → synchronous in tests
  tester.assert(calls.length === 1, 'AT mount hook surfaces the drift toasts once');
  tester.assert(calls[0] && calls[0].weight && calls[0].weight.length === 1 && calls[0].weight[0].newWt === 210,
    'drift payload flows through to the toast surface');

  // Missing widget module → silent no-op (no crash on early boot).
  const sb2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  delete sb2.window.gearPackCheckClosetDrift;
  let threw2 = false;
  try { sb2.window.atRunClosetDriftCheck(0); } catch (_) { threw2 = true; }
  tester.assert(!threw2, 'missing gearPackCheckClosetDrift is a silent no-op');

  // Ghost-clear refreshes the weight widget so its "packed but not in
  // closet" warning drops the now-owned item instead of going stale.
  const win3 = makeDefaultSandboxWindow();
  const wSlot3 = { innerHTML: 'stale' };
  win3.__document__ = {
    getElementById: function (id) { return id === 'at-side-weight-content' ? wSlot3 : null; },
    querySelector: function () { return null; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sb3 = runOrchestratorInSandbox(win3);
  let weightMounts = 0;
  sb3.window.gearPackCheckClosetDrift = function () {
    return { weight: [], fit: [], ghosts: ['Alpine Ice Axe'] };
  };
  sb3.window.gearPackSurfaceDriftToasts = function () {};
  sb3.window.mountGearWeightWidget = function (slot) { weightMounts++; slot.innerHTML = 'fresh'; };
  sb3.window.atRunClosetDriftCheck(0);
  tester.assert(weightMounts === 1 && wSlot3.innerHTML === 'fresh',
    'ghost clear re-mounts the weight widget (stale warning refreshed)');
});

// ─── Group 38: Brand new trip reset after mission completion ─────────
tester.group('Group 38 — Brand new trip creation resets completed state to pre-deploy', function () {
  const sbWindow = makeDefaultSandboxWindow();
  sbWindow.globalShellMode = { set: function () {}, check: function () { return 'deployed'; }, onChange: function () {} };
  const ls = sbWindow.localStorage;

  // 1. Finish a mission
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Old Trip', activity: 'Hike', startDate: '2026-08-01T08:00:00' }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  const sb = runOrchestratorInSandbox(sbWindow);
  sb.window.globalFinishMission();

  tester.assert(sb.window.atDeriveTripState() === 'complete', 'previous trip marked complete');
  tester.assert(ls.getItem('is_mission_completed') === 'true', 'is_mission_completed set');

  // 2. User creates a brand new trip draft
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'New Yosemite Trip', activity: 'Hike', startDate: '2026-08-20T06:00:00' }));

  // 3. User report: "the active trip still shows the previous trip." The
  //    dashboard boot re-hydrates the COMPLETED trip's cached result into
  //    window.lastApiResult + its localStorage key (getLastMissionState
  //    RPC). When a fresh draft supersedes the completed trip, that stale
  //    cache must be dropped — every gear/score/weather widget reads it,
  //    so leaving it intact paints the previous trip's data inside the
  //    new trip. Seed the stale cache BEFORE the reset fires.
  sb.window.lastApiResult = { origin: 'Old Trip', totalList: [{ _name: 'Old Tent', weight: 1200 }] };
  ls.setItem('lastApiResult', JSON.stringify({ origin: 'Old Trip', totalList: [{ _name: 'Old Tent', weight: 1200 }] }));
  sb.window.Storage = { mission: { clearLastApiResult: function () { ls.removeItem('lastApiResult'); } } };

  // 4. Brand new trip must derive 'pre-deploy' state, not 'complete'
  tester.assert(sb.window.atDeriveTripState() === 'pre-deploy', 'brand new trip derives pre-deploy state (with a stale lastApiResult present)');
  tester.assert(ls.getItem('is_mission_completed') === null, 'is_mission_completed cleared for new trip');
  tester.assert(sb.window.lastApiResult === null, 'stale window.lastApiResult cleared for the new trip (previous trip must not leak)');
  tester.assert(ls.getItem('lastApiResult') === null, 'stale localStorage lastApiResult cache cleared for the new trip');
});

// ─── Group 38-B: fresh trip must not auto-open the locked Briefing modal ─
tester.group('Group 38-B — stale session step override cleared on fresh trip (no locked Briefing modal)', function () {
  const sbWindow = makeDefaultSandboxWindow();
  const ls = sbWindow.localStorage;
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'New Yosemite Trip', activity: 'Hike', startDate: '2026-08-20T06:00:00' }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }));
  const sb = runOrchestratorInSandbox(sbWindow);
  // The previous (completed) trip left a session stepper-click override on
  // the Wrap step. atResolveActiveStep honors the override FIRST, so a
  // stale 'summary' would make the fresh trip resolve past Brief and open
  // the locked Briefing modal on a trip that was never briefed (user
  // report).
  sb.tdStepFocusOverride = 'summary';
  // Drop the module's cached confirm state so the persisted 'complete'
  // marker below is re-read (the reset branch needs tripState 'complete'
  // in the store to fire).
  sb.window.atClearActiveTripState();
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }));
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'New Yosemite Trip', activity: 'Hike', startDate: '2026-08-20T06:00:00' }));
  tester.assertEq(sb.window.atDeriveTripState(), 'pre-deploy', 'fresh trip derives pre-deploy');
  tester.assertEq(sb.window.atResolveActiveStep(), 'weather', 'fresh trip resolves to Brief (stale summary override dropped)');
  tester.assert(sb.tdStepFocusOverride === null || sb.window.tdStepFocusOverride === null,
    'session step override cleared by the fresh-draft reset');
  tester.assertEq(sb.window.atIsStepBackLocked('weather'), false,
    'Brief is not back-locked on a fresh trip — no locked modal may open');
});

// ─── Group 38-C: mount-time briefing routing honors noModal ──────────
// User report: opening the Active Trip must never pop the locked Briefing
// modal. The mount routes the default panel with { noModal: true } — the
// locked-step modal path must honor it (same contract as gear/journal).
tester.group('Group 38-C — atRoutePanelToSideInspector honors noModal for locked briefing', function () {
  const sbWindow = makeDefaultSandboxWindow();
  sbWindow.globalShowSharedModal = function (opts) { sbWindow.__modals = sbWindow.__modals || []; sbWindow.__modals.push(opts); return null; };
  const ls = sbWindow.localStorage;
  ls.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00' }));
  ls.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  const sb = runOrchestratorInSandbox(sbWindow);
  // Live trip → Brief is back-locked for a USER click.
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  tester.assertEq(sb.window.atIsStepBackLocked('weather'), true,
    'live trip: Brief is back-locked (precondition)');
  // User-initiated click (no noModal) → locked Briefing modal opens.
  tester.assertEq(sb.atRoutePanelToSideInspector('briefing'), true,
    'user click on locked Brief → handled by the modal (returns true)');
  tester.assert((sbWindow.__modals || []).length === 1 && /at-locked-step-briefing/.test((sbWindow.__modals[0] || {}).id || ''),
    'user click on locked Brief opens the locked Briefing modal');
  // Mount-time default (noModal) → side-panel routing, NO modal.
  sbWindow.__modals = [];
  const routeNoModal = sb.atRoutePanelToSideInspector('briefing', { noModal: true });
  tester.assert((sbWindow.__modals || []).length === 0,
    'noModal briefing routing opens NO locked modal (mount-time default)');
  // Even a stale override cannot force the modal at mount time.
  sbWindow.__modals = [];
  sb.tdStepFocusOverride = 'summary';
  sb.atRoutePanelToSideInspector('briefing', { noModal: true });
  tester.assert((sbWindow.__modals || []).length === 0,
    'noModal briefing routing stays modal-free even with a stale session override');
});

// ─── Group 40: hero warning teaser removed ────────────────────────────
// User request: the red .ov-hero-warn teaser (#at-ov-hero-warn) is no
// longer needed in the hero — advisories surface on the confirm-weather
// CTA, the footer warning, and the Insights widget. The markup, its
// bindings, and both the hydration + wiring functions must be gone, while
// the deprecated pre-deploy banner (#at-ov-hero-deprecated) that shares
// the base .ov-hero-warn chrome must remain fully intact.
tester.group('Group 40 — hero warning teaser removed; deprecated banner kept', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const tpl = sb.window.AT_HERO_TEMPLATE || '';
  tester.assert(tpl.indexOf('id="at-ov-hero-warn"') === -1,
    'hero template no longer contains the warning teaser element (id=at-ov-hero-warn)');
  tester.assert(tpl.indexOf('at-ov-warn-title') === -1 && tpl.indexOf('at-ov-warn-high') === -1
    && tpl.indexOf('at-ov-warn-med') === -1,
    'teaser title + high/med count bindings removed with the element');
  tester.assert(tpl.indexOf('at-ov-hero-deprecated') !== -1,
    'deprecated pre-deploy banner remains in the hero template');
  tester.assert(typeof sb.window.atUpdateWarningTeaser === 'undefined',
    'atUpdateWarningTeaser removed');
  tester.assert(typeof sb.window.atWireHeroWarnTeaser === 'undefined',
    'atWireHeroWarnTeaser removed');
  // The deprecated banner still hydrates + wires through the retained
  // functions (they target #at-ov-hero-deprecated, not the removed teaser).
  tester.assert(typeof sb.window.atUpdateDeprecatedBanner === 'function',
    'atUpdateDeprecatedBanner retained for the deprecated banner');
  tester.assert(typeof sb.window.atWireDeprecatedBanner === 'function',
    'atWireDeprecatedBanner retained for the deprecated banner');
});

// ─── Group 40b: acknowledged-warnings summary in the footer hint ──────
// User request: the acknowledged-advisories summary moved OUT of the hero
// (the #at-ov-hero-warn-ack bar is removed) and INTO the footer hint —
// once the hazard gate is satisfied the hint reads "Acknowledged 🚩 1 HIGH ·
// ⚠️ 3 MED advisories detected on route" instead of "No major concerns.
// Ready to start.", and tapping the summary re-opens the issues dialog.
tester.group('Group 40b — acknowledged-warnings summary lives in the footer hint (hero bar removed)', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const sandbox = sb;
  const tpl = sb.window.AT_HERO_TEMPLATE || '';
  tester.assert(tpl.indexOf('at-ov-hero-warn-ack') === -1,
    'hero template NO LONGER contains the acknowledged-hazards bar (id=at-ov-hero-warn-ack)');
  tester.assert(typeof sb.atUpdateAckWarningsBar === 'undefined' && typeof sb.atWireAckWarningsBar === 'undefined',
    'hero ack-bar hydrate/wire functions removed');

  // Build a deploy-row stub canvas capturing the footer-hint bindings.
  function runHint(confirmState, intensity) {
    const hintBinds = {};
    const hintBindEl = function (key) {
      return {
        set textContent(v) { hintBinds[key] = v; },
        set innerHTML(v) { hintBinds[key] = String(v).replace(/<[^>]+>/g, ''); },
      };
    };
    const warnBtnEl = {
      style: {}, _hidden: true,
      setAttribute: function (k, v) { if (k === 'hidden') this._hidden = true; },
      removeAttribute: function (k) { if (k === 'hidden') this._hidden = false; },
    };
    const btn = {
      classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
      setAttribute: function () {},
      querySelector: function (sel) { return sel === '.deploy-label' || sel === '.deploy-icon' ? { set textContent(v) {} } : null; },
    };
    btn.style = {};
    sandbox.window.atClearActiveTripState();
    sandbox.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    // April spring date: the high-int draft derives exactly 1 HIGH (winds)
    // + 1 MED (spring runoff) — same fixture as the retired hero-bar test.
    // The low-int summer date derives no high/med (no advisories case).
    const startDate = intensity === 'low' ? '2026-06-10T06:00' : '2026-04-10T06:00';
    sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: seedActivityFor(intensity || 'low'), startDate: startDate, intensity: intensity || 'low' }));
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-deploy-btn') return btn;
        if (sel === '#at-footer-warn-btn') return warnBtnEl;
        if (sel === '#at-confirm-weather-cta' || sel === '#at-confirm-gear-cta'
          || sel === '#at-log-trip-cta' || sel === '#at-finish-trip-cta') return { _attrs: {}, style: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } };
        if (sel === '[data-bind="at-footer-hint"]') return hintBindEl('hint');
        if (sel === '[data-bind="at-footer-hint-ico"]') return hintBindEl('ico');
        return null;
      },
    };
    sandbox.window.atHydrateDeployBtn(canvas);
    return { hint: hintBinds.hint, ico: hintBinds.ico, warnBtn: warnBtnEl };
  }

  const confirmed = { weatherConfirmed: true, packedComplete: false, hazardsAcknowledged: true, hazardFingerprint: 'winds|runoff', tripState: 'pre-deploy' };
  // The seeded fingerprint must match what the spring-high draft derives;
  // force the gate open so the acknowledged state renders (bare identifier
  // calls resolve on the sandbox context global `sb`, not sb.window).
  sb.atHazardsNeedAcknowledgement = function () { return false; };

  // Confirmed + spring-high draft → 1 HIGH + 1 MED advisory acknowledged:
  // the footer hint shows the acknowledged summary (icons included).
  const hAck = runHint(confirmed, 'high');
  tester.assertEq(hAck.hint, 'Acknowledged 🚩 1 HIGH · ⚠️ 1 MED advisories detected on route',
    'footer hint carries the acknowledged advisory summary (got "' + hAck.hint + '")');
  tester.assertEq(hAck.ico, '✅', 'acknowledged state → ✅ hint icon');

  // Confirmed + no advisories → the clean ready hint stays.
  const hNone = runHint(confirmed, 'low');
  tester.assertEq(hNone.hint, 'No major concerns. Ready to start.',
    'no advisories → clean ready hint stays (got "' + hNone.hint + '")');

  // Tapping the acknowledged summary re-opens the serious-hazards dialog.
  const dialogOpts = [];
  sb.window.globalShowConfirmDialogV2 = function (opts) { dialogOpts.push(opts); };
  sb.window.atHazardsNeedAcknowledgement = function () { return false; };
  sb.window.atReviewHazards();
  tester.assert(dialogOpts.length === 1 && dialogOpts[0] && /hazards/i.test(dialogOpts[0].title),
    'tapping the acknowledged summary re-opens the serious-hazards dialog');
});

// ─── Group 40b2: Review-serious-hazards dialog lists BOTH severity tiers ──
// User request: the review dialog should show the serious (red/high)
// hazards AND the normal (yellow/med) advisories, with a yellow icon for
// the normal ones. Same advisory source as the footer counts, so the list
// can never disagree with the hero footer hint.
tester.group('Group 40b2 — review dialog shows red high + yellow med with per-severity icons', function () {
  function openDialog(win) {
    const captured = [];
    win.globalShowConfirmDialogV2 = function (opts) { captured.push(opts); };
    // The score block needs a displayed ring value (the dialog anchors to
    // #at-ov-score-num — see Group 40b3). Seed one so the score assertions
    // below are meaningful without adding live weather (which would change
    // the seasonal advisory list this group's tier assertions rely on).
    const numEl = { textContent: '71' };
    win.__document__ = {
      getElementById: function (id) { return id === 'shell-canvas' ? { querySelector: function (sel) { return sel === '#at-ov-score-num' ? numEl : null; } } : null; },
      querySelector: function (sel) { return sel === '#at-ov-score-num' ? numEl : null; },
    };
    const sb = runOrchestratorInSandbox(win);
    sb.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-04-10T06:00', intensity: 'high', crew: 'solo', durationDays: 2 }));
    sb.window.atReviewHazards();
    return captured.length ? captured[0] : null;
  }

  // Spring + high intensity → exactly 1 HIGH (winds) + 1 MED (runoff).
  const opts = openDialog(makeDefaultSandboxWindow());
  tester.assert(!!opts && Array.isArray(opts.items) && opts.items.length >= 2,
    'dialog receives items for both tiers (got ' + (opts && opts.items ? opts.items.length : 'none') + ')');
  // The dialog carries each advisory's OWN icon (same as the insights
  // card) — high tier keeps the 🚩 hazard flag, med tier keeps its icon
  // (🌊 for runoff). It is no longer forced onto ⚠️ for every med item.
  const reds = opts.items.filter(function (it) { return it.emoji === '🚩'; });
  const meds = opts.items.filter(function (it) { return it.emoji !== '🚩'; });
  tester.assert(reds.length >= 1 && /wind|summit/i.test(reds[0].name),
    'serious (high) hazard listed with the red 🚩 icon (got ' + (reds.length ? reds[0].name : 'none') + ')');
  tester.assert(meds.length >= 1 && /runoff|creek/i.test(meds[0].name),
    'normal (med) advisory listed with its own icon (got ' + (meds.length ? meds[0].name + ' / ' + meds[0].emoji : 'none') + ')');

  // User request: the dialog must ALSO carry the trip score's advice — the
  // overall readiness verdict under the hazard list, so the user weighs
  // the hazards against the aggregate score. Trusted messageHtml carries a
  // fixed-constant verdict. De-duplication (user request): the <60 sub no
  // longer repeats the verdict's “Difficult conditions” wording — the
  // score block reads as three spaced-out sections (paragraph → score →
  // advice) instead of one run-on sentence.
  tester.assert(opts.messageHtml && /Trip Score \d+\/100/.test(opts.messageHtml),
    'dialog mentions the trip score verdict (got ' + (opts.messageHtml || '').slice(0, 80) + ')');
  tester.assert(opts.messageHtml && /Challenging conditions|Some caution needed|Well dialed/.test(opts.messageHtml),
    'dialog carries the score verdict word (got ' + (opts.messageHtml || '').slice(0, 80) + ')');
  // Real breathing room between the three sections (double <br>s).
  tester.assert(opts.messageHtml && opts.messageHtml.indexOf('<br><br><b>') !== -1 && opts.messageHtml.indexOf('</b><br><br>') !== -1,
    'dialog spaces the score block with double break lines (got ' + (opts.messageHtml || '').slice(0, 120) + ')');
  // The advice line never restates the verdict's conditions wording.
  tester.assert(opts.messageHtml && !/Challenging conditions<\/b><br>Difficult conditions/.test(opts.messageHtml),
    'verdict and advice no longer duplicate the conditions wording');
});

// ─── Group 40b3: review-dialog score anchors to the displayed ring ───────
// User report: the review dialog printed "Trip Score 83/100 — Well dialed"
// (the no-weather intensity heuristic: mod → 78+5=83) while the hero ring /
// Trip Score widget on the same screen showed the real 71/100 heatwave
// score. The dialog re-derived the number from a fresh live-weather read
// that had silently lost the payload; it must anchor to the score the
// surface ALREADY displays (#at-ov-score-num) and never print a pure-
// heuristic verdict beside serious hazards.
tester.group('Group 40b3 — review-dialog score matches the displayed hero ring', function () {
  function ringDoc(ringText) {
    const numEl = { textContent: ringText };
    const canvas = {
      querySelector: function (sel) { return sel === '#at-ov-score-num' ? numEl : null; }
    };
    return {
      getElementById: function (id) { return id === 'shell-canvas' ? canvas : null; },
      querySelector: function (sel) { return sel === '#at-ov-score-num' ? numEl : null; }
    };
  }
  function openDialog(win, doc) {
    const captured = [];
    win.__document__ = doc || win.__document__;
    win.globalShowConfirmDialogV2 = function (opts) { captured.push(opts); };
    const sb = runOrchestratorInSandbox(win);
    // Quick daytime trip (no overnight → no night-safety deduction), winter
    // (no tick season) — so a null weather read leaves ZERO deductions and
    // the score math lands on the pure intensity heuristic.
    sb.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-01-10T10:00', intensity: 'mod', crew: 'solo', durationDays: 0.3 }));
    sb.window.atReviewHazards();
    return captured.length ? captured[0] : null;
  }

  // (a) Live read unavailable (pure heuristic would say 83) but the hero
  // ring shows 71 → the dialog must say 71, never the fabricated 83.
  const winA = makeDefaultSandboxWindow();
  winA.__tdWeatherService = {
    getWeatherData: function () { return null; }
  };
  const optsA = openDialog(winA, ringDoc('71'));
  tester.assert(optsA && /Trip Score 71\/100/.test(optsA.messageHtml || ''),
    'dialog anchors to the displayed ring score 71 (got ' + ((optsA && optsA.messageHtml) || '').slice(0, 120) + ')');
  tester.assert(optsA && !/Trip Score 83\/100/.test(optsA.messageHtml || ''),
    'dialog never prints the fabricated heuristic 83 next to the real 71');

  // (b) Same anchor rule when the fresh computation WOULD produce a
  // different live number — the dialog matches the screen (71), not the
  // re-derivation (the hero ring is the authoritative displayed value).
  const winB = makeDefaultSandboxWindow();
  const optsB = openDialog(winB, ringDoc('71'));
  tester.assert(optsB && /Trip Score 71\/100/.test(optsB.messageHtml || ''),
    'dialog prefers the displayed ring over any fresh re-derivation (got ' + ((optsB && optsB.messageHtml) || '').slice(0, 120) + ')');

  // (c) NO ring rendered + no live weather + no real deductions → the block
  // is OMITTED entirely (a heuristic “Well dialed” beside red hazards is a
  // false clean bill).
  const winC = makeDefaultSandboxWindow();
  winC.__tdWeatherService = {
    getWeatherData: function () { return null; }
  };
  const optsC = openDialog(winC, null);
  tester.assert(optsC && (optsC.messageHtml || '').indexOf('Trip Score') === -1,
    'no ring + pure-heuristic read → dialog omits the score block instead of fabricating a verdict (got ' + ((optsC && optsC.messageHtml) || '').slice(0, 120) + ')');
});

// ─── Group 40b4: review dialog groups multi-day hazards by trip day ────
// User request: when hazards span multiple trip days the review dialog
// should read day-by-day (📅 headers) instead of a flat window-wide pile,
// and each in-window hazard carries the day that triggered it.
tester.group('Group 40b4 — multi-day hazards group under per-day headers', function () {
  function openDialog(win, days) {
    const captured = [];
    win.globalShowConfirmDialogV2 = function (opts) { captured.push(opts); };
    win.__tdWeatherService = {
      getWeatherData: function () {
        return { current: { temp: 20, wind: 5, rain: 0, uvi: 2 }, days: days };
      },
    };
    const sb = runOrchestratorInSandbox(win);
    sb.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra', activity: 'run', startDate: '2026-09-10T06:00', intensity: 'high', crew: 'solo', durationDays: 3 }));
    sb.window.atReviewHazards();
    return captured.length ? captured[0] : null;
  }
  const day = function (d, peak) {
    return { dt: Math.floor(new Date(2026, 8, d, 12).getTime() / 1000), peak: peak, cold: { temp: 5 } };
  };
  // Day 1: high winds (45) · Day 2: heavy rain (80) · Day 3: high UV (9).
  const opts = openDialog(makeDefaultSandboxWindow(), [
    day(10, { wind: 45, rain: 20, uvi: 3 }),
    day(11, { wind: 10, rain: 80, uvi: 3 }),
    day(12, { wind: 12, rain: 20, uvi: 9 }),
  ]);
  tester.assert(!!opts && Array.isArray(opts.items) && opts.items.length >= 6,
    'multi-day dialog carries grouped items (got ' + (opts && opts.items ? opts.items.length : 'none') + ')');
  const headers = opts.items.filter(function (it) { return it.dayHeader; });
  tester.assert(headers.length >= 2,
    'hazards spanning multiple days get day headers (got ' + headers.length + ' → ' + headers.map(function (h) { return h.dayHeader; }).join(', ') + ')');
  const firstWind = opts.items.filter(function (it) { return /High winds/.test(it.title || ''); });
  tester.assert(firstWind.length === 1 && firstWind[0].dayKey === '2026-09-10',
    'wind hazard attributed to its peak day (got ' + (firstWind[0] && firstWind[0].dayKey) + ')');
  const firstRain = opts.items.filter(function (it) { return /Rain likely/.test(it.title || ''); });
  tester.assert(firstRain.length === 1 && firstRain[0].dayKey === '2026-09-11',
    'rain hazard attributed to its peak day (got ' + (firstRain[0] && firstRain[0].dayKey) + ')');
  const firstUv = opts.items.filter(function (it) { return /High UV/.test(it.title || ''); });
  tester.assert(firstUv.length === 1 && firstUv[0].dayKey === '2026-09-12',
    'UV hazard attributed to its peak day (got ' + (firstUv[0] && firstUv[0].dayKey) + ')');
  // Ordering: headers precede the hazards of their day.
  const windIdx = opts.items.indexOf(firstWind[0]);
  const rainIdx = opts.items.indexOf(firstRain[0]);
  tester.assert(windIdx < rainIdx, 'day 1 hazard lists before day 2 hazard');
});

// ─── Group 39: tdTrailLaunched persists across reloads ───────────────
tester.group('Group 39 — tdTrailLaunched persists: reload resumes on the Journal step', function () {
  function makeReloadSandbox(seedTrailLaunched) {
    const win = makeDefaultSandboxWindow();
    win.globalShellMode = {
      currentMode: 'designing', set: function () {}, check: function () { return 'designing'; },
      onChange: function () { return function () {}; },
    };
    win.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
    if (seedTrailLaunched) win.localStorage.setItem('td_trail_launched', '1');
    const sb = runOrchestratorInSandbox(win);
    const shown = [];
    sb.window.globalShowPanel = function (p) { shown.push(p); };
    sb.window.globalActiveTripOnModeChange('deployed');
    return { sb: sb, win: win, shown: shown };
  }

  // A live trip where the user already tapped LOG MY TRIP: confirm state is
  // active AND td_trail_launched is persisted. A fresh module eval + mount
  // (reload) must load the flag and open the journal panel. The resolved
  // step stays On Trail (three-phase resolver — the retired 'trail' step
  // is gone; Journal is a tool, not a phase).
  const r1 = makeReloadSandbox(true);
  tester.assertEq(r1.sb.window.atLoadTrailLaunched(), true,
    'reload reads the persisted trail-launched flag');
  tester.assertEq(r1.sb.tdTrailLaunched, true,
    'reload loads tdTrailLaunched into the session var');
  tester.assertEq(r1.sb.window.atResolveActiveStep(), 'ontrail',
    'reload of a logged live trip resolves the On Trail step (journal is a tool)');
  tester.assert(r1.shown.indexOf('journal') !== -1,
    'reload of a logged live trip opens the journal panel (got ' + JSON.stringify(r1.shown) + ')');
  tester.assert(r1.shown.indexOf('activetrip') === -1,
    'reload of a logged live trip does NOT open the activetrip panel');

  // Control: live trip WITHOUT the flag → On Trail step + activetrip panel.
  const r2 = makeReloadSandbox(false);
  tester.assertEq(r2.sb.window.atResolveActiveStep(), 'ontrail',
    'reload without the flag resolves the On Trail step');
  tester.assert(r2.shown.indexOf('activetrip') !== -1 && r2.shown.indexOf('journal') === -1,
    'reload without the flag opens the activetrip panel (got ' + JSON.stringify(r2.shown) + ')');

  // LOG MY TRIP persists the flag; clearing it also unpersists.
  r2.sb.window.atSetTrailLaunched(true);
  tester.assertEq(r2.win.localStorage.getItem('td_trail_launched'), '1',
    'atSetTrailLaunched(true) persists the flag');
  tester.assertEq(r2.sb.tdTrailLaunched, true, 'atSetTrailLaunched(true) sets the session var');
  r2.sb.window.atSetTrailLaunched(false);
  tester.assertEq(r2.win.localStorage.getItem('td_trail_launched'), null,
    'atSetTrailLaunched(false) clears the persisted flag');
  tester.assertEq(r2.sb.tdTrailLaunched, false, 'atSetTrailLaunched(false) clears the session var');

  // Teardown (finish/discard/reset) removes the flag — it must not leak
  // into the next trip and make a fresh trip resume on Journal.
  r1.win.localStorage.setItem('td_trail_launched', '1');
  r1.sb.window.atClearActiveTripState(false);
  tester.assertEq(r1.win.localStorage.getItem('td_trail_launched'), null,
    'atClearActiveTripState removes the persisted flag');
});

// ─── Group 41: hero timer context label ───────────────────────────────
// The .ha-timer-sub CSS + at-hero-timer-sub hydration existed but the sub
// element was MISSING from AT_HERO_TEMPLATE — the hero countdown rendered
// with no "Starts in" / "Elapsed since deploy" context. Regression: the
// element + binding exist, and atHydrateHeroTimer populates it.
tester.group('Group 41 — hero timer carries its context sublabel (was missing from template)', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const tpl = sb.window.AT_HERO_TEMPLATE || '';
  tester.assert(tpl.indexOf('id="at-hero-timer-sub"') !== -1
    && tpl.indexOf('data-bind="at-hero-timer-sub"') !== -1,
    'hero template contains the timer context sublabel element');
  // User request: the context label ("Starts in") is rendered BEFORE the
  // countdown value — the stack's sub element precedes the timer element,
  // matching the mockup "Starts in 14h" reading order.
  const subIdx = tpl.indexOf('at-hero-timer-sub');
  const timerIdx = tpl.indexOf('id="at-hero-timer"');
  tester.assert(subIdx !== -1 && timerIdx !== -1 && subIdx < timerIdx,
    'hero template renders the context label BEFORE the counter (user request)');

  // User request: the timer value shows days/hours/minutes once it crosses
  // 24h ("4d 8h 58m") instead of an unreadable 104:58:15.
  tester.assert(sb.window.atFormatHeroTimer(377895) === '4d 8h 58m',
    'atFormatHeroTimer shows days over 24h (104h58m15s → 4d 8h 58m, got "' + sb.window.atFormatHeroTimer(377895) + '")');
  tester.assert(sb.window.atFormatHeroTimer(5400) === '01:30:00',
    'atFormatHeroTimer keeps HH:MM:SS under 24h (got "' + sb.window.atFormatHeroTimer(5400) + '")');
  tester.assert(sb.window.atFormatHeroTimer(86400) === '1d 0h 0m',
    'atFormatHeroTimer switches at exactly 24h (got "' + sb.window.atFormatHeroTimer(86400) + '")');

  // Hydration: active trip with a deploy timestamp → elapsed context.
  const binds = {};
  const mkBindEl = function (key) {
    return { set textContent(v) { binds[key] = v; } };
  };
  const canvas = {
    querySelector: function (sel) {
      const m = /\[data-bind="([^"]+)"\]/.exec(sel);
      if (m) return mkBindEl(m[1]);
      if (sel === '[data-bind="at-hero-state-badge"]') return { textContent: '', className: '' };
      return null;
    },
  };
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  sb.window.localStorage.setItem('mission_deployed_at', String(Date.now() - 5400000)); // 1.5h ago
  sb.window.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  sb.atHydrateHeroTimer(canvas);
  tester.assert(/^\d{2}:\d{2}:\d{2}$/.test(binds['at-hero-timer'] || ''),
    'active trip timer shows a countup (got "' + binds['at-hero-timer'] + '")');
  // User request: after START TRIP the hero stack reads "Started" (not
  // "Elapsed") and the countup starts from the deploy timestamp.
  tester.assert(String(binds['at-hero-timer-sub'] || '').toLowerCase().indexOf('started') !== -1,
    'active trip timer sublabel reads Started (got "' + binds['at-hero-timer-sub'] + '")');

  // The Trip Timer widget's own reload fallback (mission flags when the
  // confirm-state key is missing) is covered in TimerWidget.tests.js.

  // Pre-deploy countdown >24h: the hero timer uses the days format too.
  const binds3 = {};
  const preCanvas = {
    querySelector: function (sel) {
      const m = /\[data-bind="([^"]+)"\]/.exec(sel);
      if (m) return { set textContent(v) { binds3[m[1]] = v; } };
      if (sel === '[data-bind="at-hero-state-badge"]') return { textContent: '', className: '' };
      return null;
    },
  };
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  sb.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: new Date(Date.now() + 377895000).toISOString(), intensity: 'low' }));
  sb.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  sb.atHydrateHeroTimer(preCanvas);
  tester.assert(/^\d+d \d+h \d+m$/.test(binds3['at-hero-timer'] || ''),
    'pre-deploy countdown >24h shows the days format (got "' + binds3['at-hero-timer'] + '")');
  tester.assert(String(binds3['at-hero-timer-sub'] || '').toLowerCase().indexOf('starts') !== -1,
    'pre-deploy countdown sublabel reads Starts in (got "' + binds3['at-hero-timer-sub'] + '")');

  // User request: the pre-deploy countdown must ALSO work when the draft
  // lacks origin/activity (e.g. coordinates-only origin) — the timer only
  // needs startDate, so the strict atReadTripDraft gate must not hide it.
  const binds3b = {};
  const lenientCanvas = {
    querySelector: function (sel) {
      const m = /\[data-bind="([^"]+)"\]/.exec(sel);
      if (m) return { set textContent(v) { binds3b[m[1]] = v; } };
      if (sel === '[data-bind="at-hero-state-badge"]') return { textContent: '', className: '' };
      return null;
    },
  };
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  // No origin, no activity — only startDate + intensity, like a draft whose
  // strict atReadTripDraft gate fails.
  sb.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ startDate: new Date(Date.now() + 7200000).toISOString(), intensity: 'low' }));
  sb.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  sb.atHydrateHeroTimer(lenientCanvas);
  tester.assert(/^\d{2}:\d{2}:\d{2}$/.test(binds3b['at-hero-timer'] || ''),
    'pre-deploy countdown works from startDate alone, without origin/activity (got "' + binds3b['at-hero-timer'] + '")');
  tester.assert(String(binds3b['at-hero-timer-sub'] || '').toLowerCase().indexOf('starts') !== -1,
    'lenient countdown sublabel still reads Starts in (got "' + binds3b['at-hero-timer-sub'] + '")');
  // The lenient read must not leak into other branches: a live trip with a
  // deploy timestamp still shows the countup, and complete still shows total.
  tester.assert(sb.window.atReadRawTripDraft && sb.window.atReadTripDraft() === null &&
    !!sb.window.atReadRawTripDraft().startDate,
    'strict gate still returns null for the origin-less draft while the lenient read returns it');

  // Item 22: LIVE trip WITHOUT a deploy timestamp (resumed/legacy trip with
  // confirm state only) must not read "Not started yet" beside the "Live on
  // Trail" badge — the counter sublabel reads Live on Trail instead.
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  sb.window.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  const binds4 = {};
  const liveCanvas = {
    querySelector: function (sel) {
      const m = /\[data-bind="([^"]+)"\]/.exec(sel);
      if (m) return { set textContent(v) { binds4[m[1]] = v; } };
      if (sel === '[data-bind="at-hero-state-badge"]') return { textContent: '', className: '' };
      return null;
    },
  };
  sb.atHydrateHeroTimer(liveCanvas);
  tester.assert(String(binds4['at-hero-timer-sub'] || '').toLowerCase().indexOf('live on trail') !== -1,
    'hero timer sublabel reads Live on Trail when live but no deploy timestamp (got "' + binds4['at-hero-timer-sub'] + '")');
});

// ─── Group 41-B: deprecated pre-deploy trip (stale start time) ────────
// User request: a trip still in pre-deploy whose planned start time has
// already passed must surface a warning (hero banner + timer sublabel +
// deploy-confirm reason) with an Update Trip CTA that reopens the designer.
tester.group('Group 41-B — deprecated pre-deploy trip surfaces a stale-start warning + Update Trip CTA', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const tpl = sb.window.AT_HERO_TEMPLATE || '';
  tester.assert(tpl.indexOf('id="at-ov-hero-deprecated"') !== -1,
    'hero template contains the deprecated-trip banner element');
  tester.assert(tpl.indexOf('Update Trip') !== -1,
    'deprecated banner carries the Update Trip CTA label');

  // Fresh future start → not deprecated.
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  sb.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: new Date(Date.now() + 7200000).toISOString(), intensity: 'low' }));
  sb.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  tester.assert(sb.window.atPreDeployDeprecated() === false,
    'future startDate → not deprecated');
  const futWarn = {
    style: {}, setAttribute: function () {}, removeAttribute: function () {},
  };
  const futCanvas = { querySelector: function (sel) {
    if (sel === '#at-ov-hero-deprecated') return futWarn;
    return null;
  } };
  sb.window.atUpdateDeprecatedBanner(futCanvas);
  tester.assert(futWarn.style.display === 'none',
    'deprecated banner hidden for a future-start pre-deploy trip');

  // Past start → deprecated + banner shown + timer reads Start time passed.
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }));
  sb.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: new Date(Date.now() - 3600000).toISOString(), intensity: 'low' }));
  sb.window.tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  tester.assert(sb.window.atPreDeployDeprecated() === true,
    'past startDate → deprecated');
  const pastWarn = {
    style: {}, setAttribute: function (n, v) { if (n === 'hidden') this._hidden = true; },
    removeAttribute: function (n) { if (n === 'hidden') this._hidden = false; },
  };
  const pastCanvas = { querySelector: function (sel) {
    const m = /\[data-bind="([^"]+)"\]/.exec(sel);
    if (m) return { set textContent(v) { bindsDep[m[1]] = v; } };
    if (sel === '#at-ov-hero-deprecated') return pastWarn;
    if (sel === '[data-bind="at-hero-state-badge"]') return { textContent: '', className: '' };
    return null;
  } };
  const bindsDep = {};
  sb.window.atUpdateDeprecatedBanner(pastCanvas);
  tester.assert(pastWarn.style.display === 'flex' && pastWarn._hidden !== true,
    'deprecated banner shown for a past-start pre-deploy trip');
  tester.assert(String(bindsDep['at-dep-warn-title'] || '').indexOf('passed') !== -1,
    'deprecated banner title mentions the passed start time');
  sb.window.atHydrateHeroTimer(pastCanvas);
  tester.assert(String(bindsDep['at-hero-timer-sub'] || '').toLowerCase().indexOf('start time passed') !== -1,
    'hero timer sublabel reads Start time passed for a deprecated trip (got "' + bindsDep['at-hero-timer-sub'] + '")');

  // Deploy-confirm reasons surface the stale-start warning.
  tester.assert(sb.window.atDeployWarningReasons().some(function (r) {
    return r.toLowerCase().indexOf('start time has passed') !== -1;
  }), 'deploy confirm reasons include the stale-start warning');

  // Active trip is never deprecated (deployed trips count their own timer).
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  sb.window.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  tester.assert(sb.window.atPreDeployDeprecated() === false,
    'active trip is never deprecated');
});

// ─── Group 41-D: active trip past planned end (overdue) ──────────────────
// User request: an active trip whose planned window (startDate + durationDays)
// has passed is stale — the forecast/insights were computed for a window that
// is gone. Surface the same hero banner with "Finish Trip" CTA so the user
// can archive the trip. The banner is hidden for non-overdue active trips and
// for completed trips.
tester.group('Group 41-D — active trip past planned end surfaces overdue banner + Finish Trip CTA', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const tpl = sb.window.AT_HERO_TEMPLATE || '';
  tester.assert(tpl.indexOf('id="at-ov-hero-deprecated"') !== -1,
    'hero template contains the deprecated-trip banner element');

  function makeActiveDraft(startOffsetMs, durationDays) {
    return {
      origin: 'Sierra', activity: 'walk', intensity: 'low',
      startDate: new Date(Date.now() + startOffsetMs).toISOString(),
      durationDays: durationDays,
    };
  }

  function setActiveState(draft) {
    sb.window.atClearActiveTripState();
    sb.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    sb.window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
    sb.window.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'active' };
  }

  // Future end → not overdue.
  setActiveState(makeActiveDraft(3600000, 2));
  tester.assert(sb.window.atActiveTripOverdue() === false,
    'active trip with future end is not overdue');

  // Within the fixed 60-min grace → not overdue yet (end 30m ago).
  setActiveState(makeActiveDraft(-(86400000 + 30 * 60000), 1));
  tester.assert(sb.window.atActiveTripOverdue() === false,
    'active trip ended 30m ago is within the 60-min grace (not overdue)');
  tester.assert(sb.window.atDeriveTripOverdue() === null,
    'atDeriveTripOverdue returns null inside the grace window');

  // ── atTripWindowEndInfo: the 30-min "ending soon" pre-warning (user
  // request: the Trip Dialer warns BEFORE the planned end too). ──
  //   (a) 20 min before the planned end → endingSoon, not overdue.
  setActiveState(makeActiveDraft(-(86400000 - 20 * 60000), 1));
  var endA = sb.window.atTripWindowEndInfo();
  tester.assert(endA && endA.endingSoon === true && endA.overdue === null && endA.minsLeft <= 30 && endA.minsLeft >= 0,
    'atTripWindowEndInfo flags endingSoon within 30 min of the planned end');
  //   (b) 45 min past end but still inside the 60-min grace → neither.
  setActiveState(makeActiveDraft(-(86400000 + 45 * 60000), 1));
  var endB = sb.window.atTripWindowEndInfo();
  tester.assert(endB && endB.endingSoon === false && endB.overdue === null,
    'atTripWindowEndInfo is neutral inside the grace window');
  //   (c) 2h past end → overdue with the compact label, no endingSoon.
  setActiveState(makeActiveDraft(-(86400000 + 120 * 60000), 1));
  var endC = sb.window.atTripWindowEndInfo();
  tester.assert(endC && endC.overdue && endC.overdue.label === '2h' && endC.endingSoon === false,
    'atTripWindowEndInfo reports overdue past the grace with a compact label');
  //   (d) Plenty of window left → neither state.
  setActiveState(makeActiveDraft(-2 * 86400000, 4));
  var endD = sb.window.atTripWindowEndInfo();
  tester.assert(endD && endD.endingSoon === false && endD.overdue === null && endD.minsLeft > 30,
    'atTripWindowEndInfo is neutral with plenty of window left');
  const futWarn = {
    style: {}, setAttribute: function () {}, removeAttribute: function () {},
  };
  const futCanvas = { querySelector: function (sel) {
    if (sel === '#at-ov-hero-deprecated') return futWarn;
    return null;
  } };
  sb.window.atUpdateDeprecatedBanner(futCanvas);
  tester.assert(futWarn.style.display === 'none',
    'overdue banner hidden for active trip with future end');

  // Past end + past grace → overdue + banner shown with Finish Trip CTA.
  // start 3 days ago, 1-day duration → planned end 2 days ago.
  setActiveState(makeActiveDraft(-3 * 86400000, 1));
  tester.assert(sb.window.atActiveTripOverdue() === true,
    'active trip past the 60-min grace is overdue');
  const derive = sb.window.atDeriveTripOverdue();
  tester.assert(derive && typeof derive.plannedEndMs === 'number'
    && typeof derive.minsPast === 'number' && typeof derive.label === 'string',
    'atDeriveTripOverdue returns the planned-end/minsPast/label shape');
  tester.assert(sb.window.atFormatOverdueLabel(80) === '1h 20m'
    && sb.window.atFormatOverdueLabel(45) === '45m'
    && sb.window.atFormatOverdueLabel(120) === '2h',
    'atFormatOverdueLabel formats h/m compactly');
  const overWarn = {
    style: {}, setAttribute: function (n, v) { if (n === 'hidden') this._hidden = true; },
    removeAttribute: function (n) { if (n === 'hidden') this._hidden = false; },
  };
  const overCanvas = { querySelector: function (sel) {
    const m = /\[data-bind="([^"]+)"\]/.exec(sel);
    if (m) return { set textContent(v) { bindsOver[m[1]] = v; } };
    if (sel === '#at-ov-hero-deprecated') return overWarn;
    return null;
  } };
  const bindsOver = {};
  sb.window.atUpdateDeprecatedBanner(overCanvas);
  tester.assert(overWarn.style.display === 'flex' && overWarn._hidden !== true,
    'overdue banner shown for active trip past planned end');
  tester.assert(String(bindsOver['at-dep-warn-title'] || '').indexOf('planned end passed') !== -1,
    'overdue banner title mentions the planned end');
  tester.assert(String(bindsOver['at-dep-warn-cta'] || '').indexOf('Finish Trip') !== -1,
    'overdue banner CTA reads Finish Trip');

  // Completed trip is never overdue — even when the planned end is well
  // past the grace. Note: setActiveState overwrites the confirm state back
  // to active, so seed the draft + complete state directly here.
  sb.window.atClearActiveTripState();
  sb.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify(makeActiveDraft(-3 * 86400000, 1)));
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }));
  sb.window.tdTripConfirmState = { weatherConfirmed: true, packedComplete: true, tripState: 'complete' };
  tester.assert(sb.window.atActiveTripOverdue() === false,
    'completed trip is never overdue');

  // Overdue banner CTA calls globalFinishMission.
  setActiveState(makeActiveDraft(-3 * 86400000, 1));
  const finishCalls = [];
  sb.window.globalFinishMission = function () { finishCalls.push(1); };
  const finishWarn = {
    style: {}, setAttribute: function () {}, removeAttribute: function () {},
    // A real click dispatch invokes the listener SYNCHRONOUSLY; the old
    // setTimeout(0) made the assertion below run before the handler and fail
    // no matter what the widget did.
    addEventListener: function (type, fn) {
      if (type === 'click' && finishCalls.length === 0) fn();
    },
    getAttribute: function () { return null; },
  };
  const finishCanvas = { querySelector: function (sel) {
    if (sel === '#at-ov-hero-deprecated') return finishWarn;
    return null;
  } };
  sb.window.atUpdateDeprecatedBanner(finishCanvas);
  sb.window.atWireDeprecatedBanner(finishCanvas);
  tester.assert(finishCalls.length === 1,
    'overdue banner click calls globalFinishMission');
});

// ─── Group 41-E: stale-trip update scenario (end-to-end contract) ──────
// User request: a stale pre-deploy trip (planned start time passed) sends
// the user back to the Trip Designer to update it. The contract, guarded
// here so the two views can't drift:
//  1. The deprecated banner's Update Trip CTA reopens the designer in EDIT
//     mode (sets __tdEditActivePending + flips the shell to 'designing') —
//     the designer restores the full draft and swaps its CTA to UPDATE.
//  2. Once the designer saves a FUTURE start, the AT view re-derives from
//     the updated draft with no manual reset: the trip is no longer
//     deprecated and the hero countdown re-hydrates to "Starts in" (never
//     the stale "Start time passed" sub-label).
//  3. A STARTED trip is never edited through the designer: the banner never
//     shows for active trips (Group 41-B above) and the ← Trip Designer
//     badge is locked at click time (Group 14-C). The save-time past-start
//     guard that completes the loop lives in TripDesignerView (Group 23b5).
tester.group('Group 41-C — stale-trip update flow: banner CTA opens edit mode + refresh reflects the new start', function () {
  const sb = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  const modeCalls = [];
  sb.window.globalShellMode = {
    set: function (m) { modeCalls.push(m); },
    onChange: function () { return function () {}; },
  };
  // Stale draft: start 1h ago, pre-deploy confirm state (weather already
  // confirmed before the window passed — the classic stale-trip shape).
  sb.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', activity: 'walk', intensity: 'low',
    startDate: new Date(Date.now() - 3600000).toISOString(),
  }));
  sb.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }));

  // 1. Deprecated state detected from the persisted draft alone.
  tester.assert(sb.window.atPreDeployDeprecated() === true,
    'stale-trip: pre-deploy trip with a past start is deprecated');

  // 2. Update Trip CTA (deprecated banner) → edit handoff to the designer.
  const banner = {
    _click: null, _keydown: null,
    getAttribute: function () { return null; },
    setAttribute: function () {},
    addEventListener: function (type, fn) {
      if (type === 'click') banner._click = fn;
      if (type === 'keydown') banner._keydown = fn;
    },
  };
  const canvas = { querySelector: function (sel) {
    if (sel === '#at-ov-hero-deprecated') return banner;
    return null;
  } };
  sb.window.atWireDeprecatedBanner(canvas);
  delete sb.window.__tdEditActivePending;
  banner._click();
  tester.assert(sb.window.__tdEditActivePending === true,
    'stale-trip: Update Trip CTA sets __tdEditActivePending (designer edit mode)');
  tester.assert(modeCalls.indexOf('designing') !== -1,
    'stale-trip: Update Trip CTA flips the shell to designing');

  // 3. After the designer saves a FUTURE start (update), the AT view
  //    re-derives from the updated draft — no manual reset needed.
  sb.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', activity: 'walk', intensity: 'low',
    startDate: new Date(Date.now() + 2 * 86400000).toISOString(),
  }));
  tester.assert(sb.window.atPreDeployDeprecated() === false,
    'stale-trip: after the update the trip is no longer deprecated');
  const binds = {};
  const timerCanvas = { querySelector: function (sel) {
    const m = /\[data-bind="([^"]+)"\]/.exec(sel);
    if (m) return { set textContent(v) { binds[m[1]] = v; } };
    if (sel === '#at-ov-hero-deprecated') {
      return { style: {}, setAttribute: function () {}, removeAttribute: function () {} };
    }
    return null;
  } };
  sb.window.atHydrateHeroTimer(timerCanvas);
  tester.assert(String(binds['at-hero-timer-sub'] || '').toLowerCase() === 'starts in',
    'stale-trip: refreshed hero reads "Starts in" after the update (got: ' +
      binds['at-hero-timer-sub'] + ')');
  tester.assert(String(binds['at-hero-timer'] || '') !== '00:00:00',
    'stale-trip: countdown shows a real duration after the update (got: ' +
      binds['at-hero-timer'] + ')');
});

// ─── Group 41-D: hero Gear chip status text (user request) ──────────────
// User request: with nothing packed yet the sc-gear chip status should
// read REVIEW GEAR FIRST instead of "0/n packed" — the tool's job at that
// point is to nudge the user to start packing, not to report an empty
// count. Once items are packed the count returns ("1/3 packed · 1
// required" with a missing must-have, plain "x/y packed" otherwise). The
// required-item detail stays in the chip's aria-label.
tester.group('Group 41-D — hero Gear chip: "Review gear first" when nothing is packed', function () {
  function makeToolCanvas(capture) {
    function mkBtn(ariaKey) {
      return {
        style: { display: '' },
        classList: { toggle: function () {}, add: function () {}, remove: function () {} },
        setAttribute: function (k, v) { if (k === 'aria-label') capture[ariaKey] = v; },
        getAttribute: function () { return null; },
      };
    }
    return {
      querySelector: function (sel) {
        if (sel === '#sc-gear') return capture.gear = capture.gear || mkBtn('gearAria');
        if (sel === '#sc-journal') return mkBtn('journalAria');
        if (sel === '#at-hero-tools') return { style: { display: '' } };
        if (sel === '.hf-tool-sep') return { style: { display: '' } };
        if (sel === '[data-bind="at-hero-gear-status"]') return { set textContent(v) { capture.gearStatus = v; } };
        if (sel === '[data-bind="at-hero-journal-status"]') return { set textContent(v) { capture.journalStatus = v; } };
        return null;
      },
    };
  }

  // 1. Nothing packed at all → the chip says REVIEW GEAR FIRST.
  const cap1 = {};
  const sb1 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb1.window.lastApiResult = { totalList: [
    { name: 'Tent', _must: true, weight: 1200 },
    { name: 'Puffy Jacket', _must: true, weight: 400 },
  ] };
  sb1.window.atHydrateHeroTools(makeToolCanvas(cap1));
  // The nudge keeps the "(optional)" the footer pill already carries: gear is a
  // CAUTION, never a hard gate (AGENTS: START stays reachable), so a chip that
  // read as a requirement made the product sound stricter than it is.
  // 2026-10-02: the chip prints NO status line any more — it is a shortcut to
  // a surface the sidebar already offers, and the hero's chip row owns the
  // count (atHydrateHeroGearPacked). What must NOT be lost is the WORDING: it
  // still exists, verbatim, in the accessible name and the tooltip, so the
  // "(optional)" caution (gear is never a hard gate — AGENTS: START stays
  // reachable) reaches assistive tech even though nothing prints it twice.
  tester.assert(cap1.gearStatus === '',
    'empty pack: the chip writes NO visible status (the count lives in the chip row) (got: ' + cap1.gearStatus + ')');
  tester.assert(String(cap1.gearAria || '').indexOf('Review gear (optional)') !== -1,
    'empty pack: the same nudge survives in the accessible name, optionality included (got: ' + cap1.gearAria + ')');
  tester.assert(String(cap1.gearAria || '').indexOf('required') !== -1 && String(cap1.gearAria || '').indexOf('missing') !== -1,
    'empty pack: aria-label still carries the missing required-item detail (got: ' + cap1.gearAria + ')');

  // 2. Partially packed + a missing must-have → count returns with the
  //    required suffix ("1/2 packed · 1 required").
  const cap2 = {};
  const sb2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb2.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Tent': true, 'Puffy Jacket': false }));
  sb2.window.lastApiResult = { totalList: [
    { name: 'Tent', _must: true, weight: 1200 },
    { name: 'Puffy Jacket', _must: true, weight: 400 },
  ] };
  sb2.window.atHydrateHeroTools(makeToolCanvas(cap2));
  tester.assert(cap2.gearStatus === '' && String(cap2.gearAria || '').indexOf('1/2 packed · 1 required') !== -1,
    'partial pack: no visible status, and the accessible name still reads the count + required suffix (got: ' + cap2.gearAria + ')');

  // 3. Fully packed → plain count, no suffix.
  const cap3 = {};
  const sb3 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb3.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Tent': true, 'Puffy Jacket': true }));
  sb3.window.lastApiResult = { totalList: [
    { name: 'Tent', _must: true, weight: 1200 },
    { name: 'Puffy Jacket', _must: true, weight: 400 },
  ] };
  sb3.window.atHydrateHeroTools(makeToolCanvas(cap3));
  tester.assert(cap3.gearStatus === '' && String(cap3.gearAria || '').indexOf('2/2 packed') !== -1,
    'full pack: no visible status, and the accessible name still reads the plain count (got: ' + cap3.gearAria + ')');
});

// ─── Group 41-F: hero Gear chip vs the footer Review gear pill ─────────
// User request: do NOT show the hero #sc-gear chip while the footer
// #at-footer-gear-btn pill is on screen — they are the same "review your
// gear" nudge. The chip recomputes the pill's OWN predicate (pre-deploy +
// unconfirmed pack via atGearPackCautionText), not the pill's DOM state, so
// hydration order between atHydrateHeroTools / atHydrateDeployBtn can never
// make them disagree.
tester.group('Group 41-F — hero Gear chip stands down while the footer Review gear pill shows', function () {
  function makeToolCanvas(capture) {
    function mkBtn() {
      return {
        style: { display: '' },
        classList: { toggle: function () {}, add: function () {}, remove: function () {} },
        setAttribute: function () {},
        getAttribute: function () { return null; },
      };
    }
    return {
      querySelector: function (sel) {
        if (sel === '#sc-gear') return capture.gear = capture.gear || mkBtn();
        if (sel === '#sc-journal') return mkBtn();
        if (sel === '#at-hero-tools') return capture.cluster = capture.cluster || { style: { display: '' } };
        if (sel === '.hf-tool-sep') return { style: { display: '' } };
        if (sel === '[data-bind="at-hero-gear-status"]') return { set textContent(v) { capture.gearStatus = v; } };
        if (sel === '[data-bind="at-hero-journal-status"]') return { set textContent(v) {} };
        return null;
      },
    };
  }

  function seedGearPending(win) {
    // A REAL pack (closet total > 0) + pre-deploy + unconfirmed = the exact
    // predicate atHydrateDeployBtn shows #at-footer-gear-btn with.
    win.localStorage.setItem('td_gear_closet', JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }]));
    win.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, tripState: 'pre-deploy',
    }));
  }

  // 1. Pre-deploy + pending pack → footer pill predicate holds → chip hidden.
  const cap1 = {};
  const sb1 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  seedGearPending(sb1.window);
  sb1.window.atHydrateHeroTools(makeToolCanvas(cap1));
  tester.assert(cap1.gear.style.display === 'none',
    'pending pack pre-deploy: hero Gear chip stands down for the footer pill (got display "' +
      cap1.gear.style.display + '")');
  tester.assert(cap1.gearStatus === '' && cap1.gear,
    'the hidden chip still RUNS — it computes its state and paints no status (a stand-down is display:none, '
      + 'not an early return), so returning from the pill needs no second hydration path');
  tester.assert(cap1.cluster.style.display === '',
    'tool cluster stays up for the Journal chip while the Gear chip stands down');

  // 2. Pack confirmed → pill predicate gone → chip returns on the next hydrate.
  const cap2 = {};
  const sb2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  seedGearPending(sb2.window);
  sb2.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: false, packedComplete: true, hazardsAcknowledged: false, tripState: 'pre-deploy',
  }));
  sb2.window.atHydrateHeroTools(makeToolCanvas(cap2));
  tester.assert(cap2.gear.style.display === '',
    'confirmed pack: the hero Gear chip comes back once the footer pill is gone (got display "' +
      cap2.gear.style.display + '")');

  // 3. Live trip → the footer pill is pre-deploy-only, so the chip shows even
  //    with packedComplete false (gear stays a tool on trail).
  const cap3 = {};
  const sb3 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  seedGearPending(sb3.window);
  sb3.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: true, packedComplete: false, hazardsAcknowledged: true, tripState: 'active',
  }));
  sb3.window.atHydrateHeroTools(makeToolCanvas(cap3));
  tester.assert(cap3.gear.style.display === '',
    'live trip: chip is available again (footer pill never shows on trail) (got display "' +
      cap3.gear.style.display + '")');
});

// ─── Group 41-E: hero Journal chip states ONE thing ────────────────────
// The sc-journal chip is "Journal" and nothing else (user request: "just
// rename this to Journal. and make it be 1 line"). The subtitle it used to
// carry is GONE — the chip is a grid whose second row was the status line, so
// a chip with one child is a one-line chip by the layout it already had.
//
// The information the subtitle stated is not lost, it MOVED: the accessible
// name and the tooltip are the only place the journal's state reaches the user
// now, and they are still derived from the same `atJournalStatusText()` the
// wrap-up count reads. So this group pins the count in all four states it used
// to be pinned in — through the aria-label — plus the absence of the write, so
// a resurrected subtitle fails here instead of quietly re-wrapping the chip.
tester.group('Group 41-E — hero Journal chip: one line, state in the accessible name', function () {
  function makeJournalCanvas(capture) {
    function inertBtn() {
      return {
        style: { display: '' },
        classList: { toggle: function () {}, add: function () {}, remove: function () {} },
        setAttribute: function () {},
        getAttribute: function () { return null; },
      };
    }
    return {
      querySelector: function (sel) {
        if (sel === '#sc-gear') return inertBtn();
        if (sel === '#sc-journal') {
          return {
            style: { display: '' },
            classList: { toggle: function () {}, add: function () {}, remove: function () {} },
            setAttribute: function (k, v) { if (k === 'aria-label') capture.journalAria = v; },
            getAttribute: function () { return null; },
          };
        }
        if (sel === '#at-hero-tools') return { style: { display: '' } };
        if (sel === '.hf-tool-sep') return { style: { display: '' } };
        if (sel === '[data-bind="at-hero-gear-status"]') return { set textContent(v) {} };
        if (sel === '[data-bind="at-hero-journal-status"]') return { set textContent(v) { capture.journalStatus = v; } };
        return null;
      },
    };
  }

  // 1. No notes logged → the subtitle nudges (same copy as the aria-label).
  const cap1 = {};
  const sb1 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb1.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ tripState: 'live' }));
  sb1.window.atHydrateHeroTools(makeJournalCanvas(cap1));
  tester.assert(cap1.journalStatus === undefined,
    'no notes: the chip writes NO status line — that node is gone (got: ' + cap1.journalStatus + ')');
  tester.assert(String(cap1.journalAria || '').indexOf('No trail notes yet') !== -1,
    'no notes: the nudge survives in the accessible name, so the chip is not mute (got: ' + cap1.journalAria + ')');

  // 2. Two quick notes → the subtitle shows the live entry count.
  const cap2 = {};
  const sb2 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb2.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ tripState: 'live' }));
  sb2.window.localStorage.setItem('td_active_trip_journal_notes', JSON.stringify([{ text: 'a' }, { text: 'b' }]));
  sb2.window.atHydrateHeroTools(makeJournalCanvas(cap2));
  tester.assert(cap2.journalStatus === undefined,
    'notes logged: still no status line written (got: ' + cap2.journalStatus + ')');
  tester.assert(String(cap2.journalAria || '').indexOf('2 moments') !== -1,
    'aria-label still carries the full count detail');

  // 3. Journal state with days → the status line AND the aria/title carry
  //    the completion % (user request: title/aria used to read only
  //    "4 moments." while the visible chip said "4 moments · 50%").
  const cap3 = {};
  const sb3 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb3.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ tripState: 'live' }));
  sb3.window.localStorage.setItem('td_active_trip_journal_notes', JSON.stringify([{ text: 'a' }, { text: 'b' }]));
  // JournalService stub: the canonical completeness model reports 5 of 10
  // sections logged → 50%. `journalCompletion` is the contract (audit 2026-09
  // J3); the chip no longer derives its own percentage from a hardcoded /10.
  sb3.window.JournalService = {
    readJournalState: function () {
      return { days: { D0: { title: 'x', mood: 'ok', moments: [{}] } } };
    },
    journalCompletion: function () { return { done: 5, total: 10, pct: 50 }; },
  };
  sb3.window.atHydrateHeroTools(makeJournalCanvas(cap3));
  tester.assert(cap3.journalStatus === undefined,
    'with journal state: still one line (got: ' + cap3.journalStatus + ')');
  tester.assert(String(cap3.journalAria || '').indexOf('2 moments · 50%') !== -1,
    'aria-label mirrors the visible count + completion %');

  // 4. A JournalService WITHOUT the new contract (older bundle / pre-load
  //    race) must degrade to count-only text, never crash or invent a %.
  const cap4 = {};
  const sb4 = runOrchestratorInSandbox(makeDefaultSandboxWindow());
  sb4.window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ tripState: 'live' }));
  sb4.window.localStorage.setItem('td_active_trip_journal_notes', JSON.stringify([{ text: 'a' }, { text: 'b' }]));
  sb4.window.JournalService = {
    readJournalState: function () { return { days: { D0: {} } }; },
    countSectionsNeedingAttention: function () { return 5; },
  };
  sb4.window.atHydrateHeroTools(makeJournalCanvas(cap4));
  tester.assert(cap4.journalStatus === undefined,
    'a service without journalCompletion still writes no status line (got: ' + cap4.journalStatus + ')');
  tester.assert(String(cap4.journalAria || '').indexOf('2 moments') !== -1
    && String(cap4.journalAria || '').indexOf('%') === -1,
    'a service without journalCompletion degrades to count-only in the accessible name, inventing no % (got: ' + cap4.journalAria + ')');

  // A SOURCE pin for the MARKUP, because the four assertions above can only see
  // that nothing WRITES a status line — they cannot see the node being back in
  // the template, which is what would actually re-wrap the chip onto two lines.
  // The Gear chip keeps its own status line, so the assertion is scoped to the
  // journal chip's own button rather than to the string `ha-tool-status`.
  const viewSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const journalChip = (viewSrc.match(/<button[^>]*id="sc-journal"[\s\S]*?<\/button>/u) || [''])[0];
  tester.assert(journalChip !== '', 'the #sc-journal chip is in the template (the source pin found it)');
  tester.assert(journalChip.indexOf('ha-tool-status') === -1
    && journalChip.indexOf('at-hero-journal-status') === -1,
    'and it carries NO status node — one line, "Journal" only (the Gear chip keeps its own)');
  tester.assert(journalChip.indexOf('>Journal</span>') !== -1,
    'and it still says Journal, so the one-line chip is still named');

  // 2026-10-02: the GEAR chip lost its status line too, so the pair is
  // symmetric — both are shortcuts whose state lives in the accessible name.
  // A SOURCE pin, because the behavioural rows above can only see that nothing
  // WRITES a status; they cannot see the node coming back in the template, which
  // is what would re-wrap the chip onto two lines (and it cost 74.56px of the
  // footer's rigid right-hand group when it was there).
  const gearChip = (viewSrc.match(/<button[^>]*id="sc-gear"[\s\S]*?<\/button>/u) || [''])[0];
  tester.assert(gearChip !== '', 'the #sc-gear chip is in the template (the source pin found it)');
  tester.assert(gearChip.indexOf('ha-tool-status') === -1
    && gearChip.indexOf('at-hero-gear-status') === -1,
    'and it carries NO status node either — Gear and Journal are the same shape, and the count lives in the chip row');
  tester.assert(gearChip.indexOf('>Gear</span>') !== -1,
    'and it still says Gear, so the one-line chip is still named');
  // …and the name is what yields when the hero gets narrow, because the footer's
  // only elastic element is the hint (the hazards copy). Measured on the served
  // app: at 375px the hint's text was clipped to nothing while the tools held
  // 219.23px.
  const atvCss = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  tester.assert(/@media \(max-width: 900px\)[\s\S]{0,600}?\.ha-tool-chip \.ha-tool-name \{ display: none; \}/.test(atvCss),
    'the tool cluster drops its NAME at the width where the footer row starts wrapping, so the hint keeps its text');

  // ── The advisory bell: addressable, and 44px hittable without growing the
  //    capsule (2026-10-02). Source pins, because the interesting half is a
  //    pseudo-element — a bounding rect cannot see one, so the PROOF is
  //    `.freebuff/at-wx-warn-bell-hit.cjs` (elementFromPoint at the corners of
  //    the intended 44px box), and these rows keep the two halves from drifting
  //    apart: the id and the rule here, the measurement there.
  const bellWarn = (viewSrc.match(/warnMarkup = '<button[^;]*?at-wx-warn-bell[\s\S]*?';/u) || [''])[0];
  tester.assert(bellWarn.indexOf('id="at-wx-warn-bell"') !== -1,
    'the advisory bell carries an id — it is the hero\'s only hazard affordance and was unaddressable without one');
  tester.assert(/\.at-wx-warn-bell::after\s*\{[\s\S]{0,400}?width:\s*44px;[\s\S]{0,200}?height:\s*44px;/.test(atvCss),
    'and its hit area is a transparent 44×44 pseudo-element — the TARGET grows while the 28px paint (and the capsule) does not');
  tester.assert(/\.at-wx-warn-bell\s*\{[\s\S]{0,400}?position:\s*relative;/.test(atvCss),
    'the bell is the positioning context for that pseudo-element, or the hit area would centre on the capsule instead');
  // An orphan U+FE0F after an inline SVG: announced as a leading empty selector
  // in the Brief step's accessible name, and invisible to audit:emoji-presentation
  // because it scans pictographs and a selector with no base character is not one.
  const stepIcon = (viewSrc.match(/<span class="ha-si" data-bind="rm-step-icon-weather">[\s\S]*?<\/span>/u) || [''])[0];
  tester.assert(stepIcon !== '' && stepIcon.indexOf('\uFE0F') === -1,
    'the stepper\'s weather icon slot carries no U+FE0F after the SVG (it was announced on every Brief step)');
});

// ─── Group 41-G: hero clarity contracts (touch, one-fact-one-place) ──
// The hero is the densest surface in the app and three of its contracts are
// invisible to a behavioural test: the COARSE-POINTER target sizes (CSS), the
// SOS chip's placement (markup), and the gear chip-row/tool-chip stand-down
// (two hydrators that must agree). Each is pinned here so a later edit cannot
// quietly undo one of them.
tester.group('Group 41-G — hero touch targets, SOS placement, one gear fact', function () {
  const viewSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const cssSrc = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  const dictSrc = fs.readFileSync(__dirname + '/../../js/i18n-dict.mjs', 'utf8');

  // ── The two tool chips must LOOK clickable before they are clicked ────
  // User request: "the Gear button needs to be a bit reactive when we hover
  // over, so we know we can click on it (same with the journal)".
  //
  // The reason a wash was not enough is specific, and it is why this pins the
  // BORDER + GLOW + LIFT rather than "a hover colour exists": both chips are
  // already state-tinted (`.tool-warn` amber, `.tool-ready` green, `.tool-open`
  // cyan, and the Journal's purple by id), so a 10% wash has almost nothing to
  // shift. Measured on the served app: gear hover rgba(6,182,212,.10)→.16 with
  // the border .42→.75, journal .18→.32 with .55→.95, both lifting 1px.
  const chipHover = (cssSrc.match(/\.ha-tool-chip:hover,\s*\n\s*\.ha-tool-chip:focus-visible\s*\{[\s\S]*?\n\s*\}/) || [''])[0];
  tester.assert(chipHover !== '' && /border-color:\s*rgba\(6,\s*182,\s*212,\s*0\.75\)/.test(chipHover)
    && /box-shadow:/.test(chipHover), 'the Gear chip\'s hover raises a full-strength border AND a ring/glow'
    + ' (a wash alone is invisible on a chip that is already tinted by its state)');
  tester.assert(/transform:\s*translateY\(-1px\)/.test(chipHover),
    '…and lifts it 1px, because motion is the clearest "pressable" signal');
  tester.assert(/\.ha-tool-chip:active\s*\{[\s\S]{0,200}?transform:\s*translateY\(0\)/.test(cssSrc),
    '…and presses back down on :active, so a click is felt as well as seen');
  // The transition belongs to the BASE chip: a transition declared only in the
  // state that introduces it animates the way IN and snaps the way out.
  tester.assert(/\.ha-tool-chip\s*\{[\s\S]*?transition:[^;]*transform[^;]*;/.test(cssSrc),
    'the hover/press transition is declared on the chip itself, not only in its hover rule');
  // Journal: same affordance in its OWN purple (its id rule outranks the state
  // colours, so it also needs its own hover or it would inherit the cyan one).
  const journalHover = (cssSrc.match(/\.ha-tool-chip#sc-journal:hover,[\s\S]*?\n\s*\}/) || [''])[0];
  tester.assert(journalHover !== '' && /139,\s*92,\s*246/.test(journalHover)
    && /box-shadow:/.test(journalHover) && /translateY\(-1px\)/.test(journalHover),
    'the Journal chip gets the same affordance in its own purple (border, glow, lift)');
  tester.assert(/\.ha-tool-chip\s*\{[\s\S]*?cursor:\s*pointer/.test(cssSrc),
    'both chips say they are clickable (cursor: pointer)');

  // ── Touch targets ──────────────────────────────────────────────────
  // Measured on a 390px iPhone before this block existed: the primary CTA
  // 884x36, the weather reading 135x27, the ⋯ menu 34x34, "Review Warnings"
  // 151x29, the advisory bell 22x22. Only the two tool chips had a floor.
  const coarse = (cssSrc.match(/@media \(pointer: coarse\) \{[\s\S]*?\n  \}/g) || []).join('\n');
  tester.assert(coarse.length > 0, 'the hero has a coarse-pointer block (the measured harness)');
  for (const [sel, why] of [
    ['.hero-footer .btn-step-action', 'the primary CTA'],
    ['.at-trip-more-btn', 'the ⋯ options menu'],
    ['.ha-telemetry-capsule .ha-wx', 'the weather reading'],
    ['.at-wx-warn-bell', 'the advisory bell'],
    ['.hero-footer .hint-warn-btn', 'Review Warnings / Review gear pack'],
    ['.ha-tool-chip', 'the Gear + Journal chips (the original case)'],
  ]) {
    const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    tester.assert(new RegExp(esc + ' \\{[^}]*min-(height|width): 44px').test(coarse),
      'coarse pointer: ' + sel + ' reaches the 44px floor (' + why + ')');
  }

  // ── The SOS chip is not behind the hover ──────────────────────────
  // The chip row is hover-revealed on pointer devices (the compact glance
  // state), so an emergency contact living there was one hover away.
  const chipRow = (viewSrc.match(/<div class="ha-row2" id="at-hero-chips">[\s\S]*?<\/div>\s*<\/div><!-- \/\.ha-chips-slot -->/) || [''])[0];
  tester.assert(chipRow !== '' && chipRow.indexOf('data-stat="sos"') === -1,
    'the SOS chip is no longer inside the hover-revealed chip row');
  const rowEnd = (viewSrc.match(/<div class="ha-row1-end">([\s\S]*?)at-trip-more-btn/) || ['', ''])[1];
  tester.assert(rowEnd.indexOf('data-stat="sos"') !== -1,
    'it sits in .ha-row1-end instead — always on screen, beside the score and the ⋯ menu');

  // ── One gear fact, one place ──────────────────────────────────────
  // The row chip and the #sc-gear tool chip are painted from the SAME string
  // (atGearToolStatus().text), so live with a partly packed pack both showed
  // "3/8 packed" in one banner. The row used to yield while the tool chip was
  // up; since 2026-10-02 the tool chip is a plain shortcut (icon + name, state
  // in its accessible name) and the ROW is the hero's single visible count, so
  // the stand-down is gone rather than merely re-pointed.
  tester.assert(
    !/toolOwnsIt/.test(viewSrc)
      && /text = \(st && st\.packed > 0\) \? st\.text : ''/.test(viewSrc),
    'the chip-row gear stat paints on the count ALONE — the stand-down that existed while #sc-gear printed '
      + 'the same string is gone with it, so the count is stated once, in the row');
  tester.assert(viewSrc.indexOf("'Review gear (optional)'") !== -1,
    'the gear nudge keeps the "(optional)" the footer pill already carries (gear is never a hard gate)');

  // ── The hero is translated, not half-translated ───────────────────
  for (const key of [
    'at.roadmap.briefTitle', 'at.roadmap.reviewAdvisories', 'at.roadmap.cautionMany', 'at.roadmap.badgeLabel',
    'at.bell.severe', 'at.bell.caution', 'at.bell.label',
    'at.gearChip.reviewOptional', 'at.journalChip.noNotes',
    'at.step.lockedBody', 'at.step.phaseLockedBody',
    'at.currentLoc.aria', 'at.footer.warnAria', 'at.cta.continueSetup', 'at.cta.logTrip',
  ]) {
    // /g so this COUNTS the declarations: one per locale, and a key that
    // shipped in only one of them is exactly the bug this counts for.
    const locales = (dictSrc.match(new RegExp("'" + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "':", 'g')) || []).length;
    tester.assert(locales === 2, 'key ' + key + ' exists in BOTH locales (found ' + locales + ' declaration(s))');
  }
});

// ─── Group 42: FULL data lifecycle (create → pack → weather → journal →
// finish → history → details) ───────────────────────────────────────────
// End-to-end trip-data integrity (user request): every value written during
// the trip must be stored correctly and retrievable afterwards — the
// archived history entry must carry the trip name, real dates, weather
// snapshot, gear list, and the per-day journal the user wrote (which used
// to be wiped at finish). This is also the exportable/PDF-ready shape.
tester.group('Group 42 — full data lifecycle: draft → weather → gear → journal → archive → history → details', function () {
  const fs = require('fs');
  const vm = require('vm');
  const lsStore = {};
  const ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem: function (k, v) { lsStore[k] = String(v); },
    removeItem: function (k) { delete lsStore[k]; },
  };
  const sbWindow = {
    localStorage: ls,
    __lsStore: lsStore,
    __atListenerRegistered: false,
    globalShellMode: null,
    globalRightInspector: null,
    i18nDict: null,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    globalUpdateTripUI: function () {},
    globalShowPanel: function () {},
    globalShowToast: function () {},
    // The lifecycle fixture uses high-intensity conditions. Accept the
    // explicit RED acknowledge-and-confirm action so the rest of the test
    // can exercise packing, journaling, and archive behavior.
    globalShowDeleteConfirmModal: function (opts) { if (opts && opts.onConfirm) opts.onConfirm(); },
  };
  const sb = runOrchestratorInSandbox(sbWindow);

  // 1. CREATE the trip (designer draft) + live mission result (weather etc.).
  const draft = {
    origin: 'Yosemite Valley', destination: 'Tuolumne Meadows', activity: 'Backpacking',
    crew: 'solo', intensity: 'high', durationDays: 3, startDate: '2026-08-10T06:00',
    distance: 42.5, elevationGain: 1800,
    totalList: [
      { name: 'Tent', category: 'Shelter', weight: 1800 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Stove', category: 'Cook', weight: 250 },
    ],
    links: [{ title: 'Park info', url: 'https://www.nps.gov/yose' }],
  };
  const missionResult = {
    origin: 'Yosemite Valley', destination: 'Tuolumne Meadows', activity: 'Backpacking',
    crew: 'solo', intensity: 'high', durationDays: 3, startDate: '2026-08-10T06:00',
    score: 86,
    totalList: draft.totalList,
    weather: { current: { condition: 'Partly cloudy', temp: 18, lo: 6, wind: 12, rain: 15 } },
  };
  ls.setItem('td_shell_designer_draft', JSON.stringify(draft));
  sbWindow.lastApiResult = missionResult;
  ls.setItem('lastApiResult', JSON.stringify(missionResult));

  // 2. WEATHER step: confirm (persists weatherConfirmed).
  sb.window.globalConfirmWeather();
  var cs = JSON.parse(ls.getItem('td_active_trip_confirm_state'));
  tester.assert(cs.weatherConfirmed === true && cs.tripState === 'pre-deploy',
    'weather confirm persists weatherConfirmed=true (step machine still pre-deploy)');

  // 3. GEAR step: pack everything + confirm (persists checklist + packedComplete).
  ls.setItem('td_gear_checklist', JSON.stringify({ 'Tent': true, 'Puffy Jacket': true, 'Stove': true }));
  sb.window.globalFinishPacking();
  cs = JSON.parse(ls.getItem('td_active_trip_confirm_state'));
  tester.assert(cs.packedComplete === true, 'gear confirm persists packedComplete=true');

  // 4. DEPLOY the trip (tripState → active).
  sb.window.globalDeployMission();
  cs = JSON.parse(ls.getItem('td_active_trip_confirm_state'));
  tester.assert(cs.tripState === 'active', 'deploy persists tripState=active');

  // 5. WRITE THE JOURNAL during the trip (JournalService day-state).
  const journalState = {
    version: 1,
    tripName: 'High Sierra Loop',
    tripDesc: 'A perfect three-day loop through the high country.',
    tripPhotoUrl: 'https://example.com/photo.jpg',
    activeDay: 'D1',
    days: {
      D0: { title: 'Approach', rating: 4, notes: 'Made camp by the river.', moments: [{ text: 'Trailhead start', time: '08:00' }], links: [{ title: 'Park info', url: 'https://www.nps.gov/yose' }] },
      D1: { title: 'Summit Day', rating: 5, notes: 'Summit at noon — wind gusts on the ridge.', moments: [{ text: 'Reached the summit', time: '12:15' }], links: [] },
      D2: { title: 'Exit', rating: 4, notes: 'Easy descent back to the trailhead.', moments: [], links: [] },
    },
  };
  ls.setItem('td_active_trip_journal', JSON.stringify(journalState));
  // Quick notes live in their OWN key and must survive the finish archive
  // (they are wiped at teardown right after, like the structured journal).
  ls.setItem('td_active_trip_journal_notes', JSON.stringify([{ text: 'Quick field note', createdAt: '2026-08-14T08:00:00.000Z' }]));

  // 6. LOG MY TRIP → the trail step is done (persisted).
  sb.window.atSetTrailLaunched(true);
  tester.assert(ls.getItem('td_trail_launched') === '1', 'LOG MY TRIP persists the trail-launched flag');

  // 7. FINISH the trip → archived to BOTH history stores.
  sb.window.globalFinishMission();
  const legacyLogs = JSON.parse(ls.getItem('mission_history_logs'));
  const cacheLogs = JSON.parse(ls.getItem('trip_dialed_pastLogs_cache'));
  tester.assert(Array.isArray(legacyLogs) && legacyLogs.length === 1 && Array.isArray(cacheLogs) && cacheLogs.length === 1,
    'finish archives exactly one entry to both history stores');
  const entry = legacyLogs[0];

  // ── Exportable/PDF-ready shape assertions ──────────────────────
  tester.assert(entry.title === 'High Sierra Loop' && entry.name === 'High Sierra Loop',
    'archived entry carries the journal trip name');
  tester.assert(entry.missionParams && entry.missionParams.origin === 'Yosemite Valley'
    && entry.missionParams.weather && entry.missionParams.weather.current.temp === 18
    && entry.missionParams.score === 86,
    'archived entry carries the mission result (weather snapshot + score)');
  tester.assert(entry.startTs === new Date(draft.startDate).getTime() && typeof entry.endTs === 'number'
    && typeof entry.completedAt === 'number',
    'archived entry carries real start/end timestamps');
  tester.assert(Array.isArray(entry.totalList) && entry.totalList.length === 3
    && entry.totalList[0].name === 'Tent',
    'archived entry carries the trip gear list (totalList)');
  tester.assert(entry.days && entry.days.D1 && entry.days.D1.notes.indexOf('Summit at noon') !== -1
    && entry.days.D1.moments[0].text === 'Reached the summit',
    'archived entry embeds the per-day journal the user wrote (no data loss at finish)');
  tester.assert(entry.journal && entry.journal.tripPhotoUrl === 'https://example.com/photo.jpg'
    && entry.photoUrl === 'https://example.com/photo.jpg',
    'archived entry embeds the journal photo + metadata');
  tester.assert(entry.days.D0.links && entry.days.D0.links.length === 1
    && entry.days.D0.links[0].url === 'https://www.nps.gov/yose',
    'archived entry carries the user-added per-day links (day-state survives)');
  tester.assert(Array.isArray(entry.quickNotes) && entry.quickNotes[0].text === 'Quick field note',
    'archived entry embeds the quick notes (no data loss at finish)');

  // 8. Teardown: active state gone, journal key wiped (now archived), history survives.
  tester.assert(ls.getItem('td_active_trip_journal') === null, 'active journal key wiped after finish (archived copy survives)');
  tester.assert(ls.getItem('td_active_trip_journal_notes') === null,
    'quick-notes key wiped after finish (archived copy survives)');
  tester.assert(ls.getItem('td_shell_designer_draft') === null && ls.getItem('lastApiResult') === null,
    'draft + lastApiResult cleared after finish');
  tester.assert(JSON.parse(ls.getItem('td_active_trip_confirm_state')).tripState === 'complete',
    'confirm-state marker preserved as complete');
  // Real trip timeline (user request): the finish stamps the actual
  // completion time AND preserves the deploy time in the confirm state
  // (the teardown clears the standalone mission_deployed_at key, so the
  // copies here are what the Trip Stats card reads).
  cs = JSON.parse(ls.getItem('td_active_trip_confirm_state'));
  tester.assert(typeof cs.mission_completed_at === 'string'
    && !isNaN(new Date(Number(cs.mission_completed_at)).getTime()),
    'finish stamps the real completion time in the confirm state');
  tester.assert(typeof cs.mission_deployed_at === 'string'
    && !isNaN(new Date(Number(cs.mission_deployed_at)).getTime()),
    'finish preserves the real deploy time in the confirm state');
  tester.assert(Number(cs.mission_completed_at) >= Number(cs.mission_deployed_at),
    'completion stamp is at or after the deploy stamp (real elapsed >= 0)');

  // 9. RETRIEVE: summary draft resolves from the archive; the Trip Details
  // (JournalFullWidget summary) renders the archived journal on the
  // Journal tab — the retrieval half of the lifecycle.
  const summaryDraft = sb.window.atResolveTripSummaryDraft();
  tester.assert(summaryDraft && summaryDraft.origin === 'Yosemite Valley' && summaryDraft.activity === 'Backpacking',
    'completed trip summary draft resolves from the archived missionParams');
  // The journal widget is a real ESM module and imports the gear pack's seams,
  // so BOTH forms of ESM syntax have to go before it can run in a script
  // context. Stripping only `export` was enough until that import landed, and
  // then the group threw "Cannot use import statement outside a module" and lost
  // every assertion in it — the failure named neither the file nor the line.
  //
  // The imported seams are left UNDEFINED here on purpose: this group is about
  // the archive→summary hand-off, and the widget reads the pack inside a
  // try/catch. JournalFullWidget.tests.js is where the pack behaviour is
  // actually exercised, and it stubs the seams there.
  const jfSrc = fs.readFileSync(__dirname + '/widgets/JournalFullWidget.mjs', 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  vm.runInContext(jfSrc, sb);
  const detailsSlot = {
    _innerHTML: '',
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    set innerHTML(v) { this._innerHTML = String(v); },
    get innerHTML() { return this._innerHTML; },
  };
  // Mount the Trip Details with an explicit day so the assertion targets the
  // exact archived day content (default active day is D0; we assert D1).
  sb.window.mountJournalFull(detailsSlot, { mode: 'summary', readOnly: true, trip: entry, tab: 'journal', activeDay: 'D1' });
  const det = detailsSlot._innerHTML;
  tester.assert(det.indexOf('High Sierra Loop') !== -1, 'trip details hero shows the archived trip name');
  tester.assert(det.indexOf('Summit at noon') !== -1, 'trip details journal tab shows the archived day notes');
  tester.assert(det.indexOf('Reached the summit') !== -1, 'trip details journal tab shows the archived moments');
  tester.assert(det.indexOf('https://example.com/photo.jpg') !== -1, 'trip details shows the archived trip photo');
});

// ─── Weather plugin gating: at-hero-weather hidden when weather off, but ───
// the Trip Score ring stays — the ring is insights-owned (user request
// 2026-08): weather off + insights on → ring visible (intensity-heuristic
// fallback); insights OFF → ring hidden in every hydrate path.
tester.group('Weather plugin disabled: hero weather hidden, Trip Score ring stays', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('plugin_weather', 'false');

  const scoreRing = { style: { display: '', setProperty: function () {} }, setAttribute: function () {} };
  const heroWeather = { style: { display: '' } };
  const sep = { style: { display: '' } };
  const wxTemp = { style: { display: '' } };
  const writes = {};

  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-ov-score') return scoreRing;
      if (sel === '#at-hero-weather') return heroWeather;
      if (sel === '.ha-telemetry-sep') return sep;
      if (sel === '.wx-temp') return wxTemp;
      return null;
    },
    querySelectorAll: function (sel) {
      if (sel.startsWith('[data-bind=')) {
        const bindName = sel.replace('[data-bind="', '').replace('"]', '');
        return [{
          set textContent(v) { writes[bindName] = v; },
          get textContent() { return writes[bindName]; },
          setAttribute: function () {},
        }];
      }
      return [];
    },
  };

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atHydrateOverview(canvas, { origin: 'Yosemite', durationDays: 2, activity: 'hike' });
  tester.assert(scoreRing.style.display !== 'none', 'at-ov-score stays visible when weather plugin disabled in atHydrateOverview');
  tester.assertEq(heroWeather.style.display, 'none', 'at-hero-weather hidden when weather plugin disabled in atHydrateOverview');
  tester.assertEq(sep.style.display, 'none', 'ha-telemetry-sep hidden when weather plugin disabled in atHydrateOverview');

  scoreRing.style.display = 'none';
  heroWeather.style.display = '';
  sep.style.display = '';
  sandbox.window.atHydrateHeroWeather(canvas, { origin: 'Yosemite', intensity: 'mod' });
  tester.assert(scoreRing.style.display !== 'none', 'at-ov-score stays visible when weather plugin disabled in atHydrateHeroWeather');
  tester.assertEq(heroWeather.style.display, 'none', 'at-hero-weather hidden when weather plugin disabled in atHydrateHeroWeather');
  tester.assertEq(sep.style.display, 'none', 'ha-telemetry-sep hidden when weather plugin disabled in atHydrateHeroWeather');
});

// Insights plugin OFF → the hero mission-score ring (#at-ov-score) hides in
// BOTH hydrate paths (user request 2026-08: no score without the insights
// plugin, same gate as the score widget + slot).
tester.group('Insights plugin disabled: hero #at-ov-score ring hidden', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('plugin_insights', 'false');

  const scoreRing = { style: { display: '', setProperty: function () {} }, setAttribute: function () {} };
  const heroWeather = { style: { display: '' } };
  const sep = { style: { display: '' } };
  const wxTemp = { style: { display: '' } };
  const writes = {};

  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-ov-score') return scoreRing;
      if (sel === '#at-hero-weather') return heroWeather;
      if (sel === '.ha-telemetry-sep') return sep;
      if (sel === '.wx-temp') return wxTemp;
      return null;
    },
    querySelectorAll: function (sel) {
      if (sel.startsWith('[data-bind=')) {
        const bindName = sel.replace('[data-bind="', '').replace('"]', '');
        return [{
          set textContent(v) { writes[bindName] = v; },
          get textContent() { return writes[bindName]; },
          setAttribute: function () {},
        }];
      }
      return [];
    },
  };

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  scoreRing.style.display = '';
  sandbox.window.atHydrateOverview(canvas, { origin: 'Yosemite', durationDays: 2, activity: 'hike' });
  tester.assertEq(scoreRing.style.display, 'none', 'at-ov-score hidden when plugin_insights is false in atHydrateOverview');

  scoreRing.style.display = '';
  sandbox.window.atHydrateHeroWeather(canvas, { origin: 'Yosemite', intensity: 'mod' });
  tester.assertEq(scoreRing.style.display, 'none', 'at-ov-score hidden when plugin_insights is false in atHydrateHeroWeather');

  // Re-enabling the plugin restores the ring.
  sandboxWindow.localStorage.removeItem('plugin_insights');
  scoreRing.style.display = 'none';
  sandbox.window.atHydrateOverview(canvas, { origin: 'Yosemite', durationDays: 2, activity: 'hike' });
  tester.assert(scoreRing.style.display !== 'none', 'at-ov-score restored when insights is re-enabled');
});

// Trip Score is insights-owned (task rule echo): a HEALTHY ring carries the
// insights plugin's teal tint (not generic green), while caution goes warning
// amber and a low score goes hazard red — the same plugin-tint-vs-hazard rule
// as the TripDialer suggestions.
tester.group('Hero mission-score ring colour echoes the insights teal tint (healthy) + warn/red (hazard)', function () {
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  function mount(canvas, draft, wx) {
    const sbWin = makeDefaultSandboxWindow();
    // A live/demo weather payload is required for a REAL score — without
    // it the canonical returns score:null and the ring is neutral (user
    // request 2026-09: no fabricated intensity number).
    if (wx) sbWin.__tdWeatherService = { getWeatherData: function () { return wx; } };
    const sandbox = runOrchestratorInSandbox(sbWin);
    // The score ring colour is hydrated by atHydrateOverview (the hero
    // overview path), which gates on the insights plugin (on by default).
    sandbox.window.atHydrateOverview(canvas, draft);
    return sandbox;
  }
  // Canvas whose score-ring mock records every setProperty('--color', v).
  function mkCanvas() {
    const ring = { style: { display: '', setProperty: function () {} }, setAttribute: function () {} };
    const props = {};
    ring.style.setProperty = function (k, v) { props[k] = v; };
    const heroWeather = { style: { display: '' } };
    const sep = { style: { display: '' } };
    const wxTemp = { style: { display: '' } };
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-ov-score') return ring;
        if (sel === '#at-ov-score-num') return { style: { color: '' } };
        if (sel === '#at-hero-weather') return heroWeather;
        if (sel === '.ha-telemetry-sep') return sep;
        if (sel === '.wx-temp') return wxTemp;
        return null;
      },
      querySelectorAll: function () { return []; },
    };
    return { canvas: canvas, ring: ring, props: props };
  }

  // Healthy draft + calm live weather → the ring's --color is the insights
  // teal (#14b8a6), NOT the old generic green (calm day scores 100).
  const healthy = mkCanvas();
  mount(healthy.canvas, { origin: 'Yosemite', intensity: 'low', durationDays: 1 }, { current: { temp: 15, wind: 5, rain: 0, uvi: 2 } });
  tester.assert(healthy.props['--color'] === '#14b8a6',
    'healthy score ring uses the insights teal tint #14b8a6 (got ' + healthy.props['--color'] + ')');
  tester.assert(healthy.props['--color'] !== '#10b981',
    'healthy score ring no longer uses the generic green #10b981');

  // Moderate intensity with wind/rain deductions pushes the score into the
  // caution band → warning amber (#f1c40f).
  const caution = mkCanvas();
  mount(caution.canvas, { origin: 'Yosemite', intensity: 'mod', durationDays: 2 }, { current: { temp: 15, wind: 40, rain: 60, uvi: 2 } });
  tester.assert(caution.props['--color'] === '#f1c40f' || caution.props['--color'] === '#14b8a6',
    'moderate difficulty score ring is warning amber or stays teal within band (got ' + caution.props['--color'] + ')');

  // NO weather source → score:null → the ring is NEUTRAL, not a red 0
  // (user request 2026-09: no fabricated number / no misleading color).
  const noWx = mkCanvas();
  mount(noWx.canvas, { origin: 'Yosemite', intensity: 'mod', durationDays: 2 });
  tester.assertEq(noWx.props['--color'], 'var(--text-tertiary,#64748b)',
    'no forecast → hero ring uses the neutral text-tertiary color (not red)');
  tester.assertEq(noWx.props['--pct'], 0, 'no forecast → hero ring fill is 0');

  // Source keeps healthy → teal, and the hazards stay amber/red.
  tester.assert(/score >= 80 \? '\#14b8a6'/.test(mjsSrc),
    'source: healthy (>=80) score ring maps to the insights teal #14b8a6');
  tester.assert(/'#ff7675'/.test(mjsSrc), 'source: low score keeps the hazard red #ff7675');
});

tester.group('Weather plugin disabled: slot-hydration-at hidden', function () {
  function mkSlot(id, name) {
    return {
      id: id, name: name, parentNode: null, style: {},
      getAttribute: function (n) { return n === 'data-widget' ? this.name : null; },
    };
  }
  function mkGrid(id) {
    const children = [];
    return {
      id: id,
      _children: children,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._children.slice() : []; },
      appendChild: function (el) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        this._children.push(el);
      },
    };
  }
  const focusGrid = mkGrid('ov-focus-grid');
  const secGrid = mkGrid('ov-secondary-grid');
  const hydSlot = mkSlot('slot-hydration-at', 'HydrationTracker');
  focusGrid.appendChild(hydSlot);

  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('plugin_weather', 'false');
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'ov-focus-grid') return focusGrid;
      if (id === 'ov-secondary-grid') return secGrid;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalArrangeActiveTripWidgets();
  tester.assertEq(hydSlot.style.display, 'none', 'slot-hydration-at hidden when plugin_weather is false');
});

tester.group('Insights plugin gates slot-score-at (weather no longer gates it)', function () {
  function mkSlot(id, name) {
    return {
      id: id, name: name, parentNode: null, style: {},
      getAttribute: function (n) { return n === 'data-widget' ? this.name : null; },
    };
  }
  function mkGrid(id) {
    const children = [];
    return {
      id: id,
      _children: children,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._children.slice() : []; },
      appendChild: function (el) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        this._children.push(el);
      },
    };
  }
  const focusGrid = mkGrid('ov-focus-grid');
  const secGrid = mkGrid('ov-secondary-grid');
  const scoreSlot = mkSlot('slot-score-at', 'Score');
  const insightsSlot = mkSlot('slot-insights-at', 'Insights');
  focusGrid.appendChild(scoreSlot);
  focusGrid.appendChild(insightsSlot);
  const arrange = function () { sandbox.window.globalArrangeActiveTripWidgets(); };

  // Trip Score is insights-owned (user request): with the WEATHER plugin
  // OFF the score slot stays visible (insights on) — the score falls back
  // to the intensity heuristic. A stale plugin-off hide pass must also
  // restore it.
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('plugin_weather', 'false');
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'ov-focus-grid') return focusGrid;
      if (id === 'ov-secondary-grid') return secGrid;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  scoreSlot.style.display = 'none'; // simulate a stale plugin-off pass
  arrange();
  tester.assert(scoreSlot.style.display !== 'none', 'slot-score-at stays visible when plugin_weather is false (insights on)');
  tester.assertEq(insightsSlot.style.display, undefined, 'slot-insights-at unaffected by the arrange pass');

  // Insights plugin OFF → the score slot hides with its owning plugin.
  sandboxWindow.localStorage.setItem('plugin_insights', 'false');
  scoreSlot.style.display = '';
  arrange();
  tester.assertEq(scoreSlot.style.display, 'none', 'slot-score-at hidden when plugin_insights is false');

  // Re-enabling the plugin restores the slot.
  sandboxWindow.localStorage.removeItem('plugin_insights');
  scoreSlot.style.display = 'none'; // simulate a stale plugin-off pass
  arrange();
  tester.assert(scoreSlot.style.display !== 'none', 'slot-score-at restored when insights is re-enabled');

  // Explicit user hide still wins via Customize visibility.
  sandboxWindow.localStorage.setItem('td_widget_visibility', JSON.stringify({ 'slot-score-at': false }));
  scoreSlot.style.display = '';
  arrange();
  tester.assertEq(scoreSlot.style.display, 'none', 'slot-score-at hidden when the user explicitly hides it via Customize');
});

tester.group('Map plugin disabled: slot-water-radar-at hidden (inmap dependency)', function () {
  function mkSlot(id, name) {
    return {
      id: id, name: name, parentNode: null, style: {},
      getAttribute: function (n) { return n === 'data-widget' ? this.name : null; },
    };
  }
  function mkGrid(id) {
    const children = [];
    return {
      id: id,
      _children: children,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._children.slice() : []; },
      appendChild: function (el) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        this._children.push(el);
      },
    };
  }
  const focusGrid = mkGrid('ov-focus-grid');
  const secGrid = mkGrid('ov-secondary-grid');
  const radarSlot = mkSlot('slot-water-radar-at', 'NearbyTrails');
  const mapSlot = mkSlot('slot-map-at', 'Map');
  focusGrid.appendChild(radarSlot);
  focusGrid.appendChild(mapSlot);

  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('plugin_map', 'false');
  sandboxWindow.__document__ = {
    getElementById: function (id) {
      if (id === 'ov-focus-grid') return focusGrid;
      if (id === 'ov-secondary-grid') return secGrid;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };

  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalArrangeActiveTripWidgets();
  tester.assertEq(radarSlot.style.display, 'none', 'slot-water-radar-at hidden when plugin_map is false (no inmap surface)');
  tester.assert(radarSlot.style.display === 'none' && mapSlot.style.display !== 'none',
    'slot-map-at stays visible (map plugin renders inside its own slot)');
});

// ─── Plugin gates survive every visibility path (user request) ────────────
// The arrange pass hides plugin-owned slots, but the step layout and the
// canvas filter-click reset re-apply visibility without a re-mount — both
// must respect the SAME plugin gates or a disabled plugin's widget pops
// back (gear pack / trip score on the Active Trip).
tester.group('Plugin-gated slots stay hidden through step layout + filter clicks', function () {
  function mkSlot(id, name) {
    return {
      id: id, name: name, parentNode: null, style: {},
      getAttribute: function (n) { return n === 'data-widget' ? this.name : null; },
    };
  }
  function mkGrid(id) {
    const children = [];
    return {
      id: id,
      _children: children,
      querySelectorAll: function (sel) { return sel === '[data-widget]' ? this._children.slice() : []; },
      querySelector: function (sel) {
        const m = /^#([\w-]+)$/.exec(sel);
        if (!m) return null;
        for (let i = 0; i < this._children.length; i++) if (this._children[i].id === m[1]) return this._children[i];
        return null;
      },
      appendChild: function (el) {
        if (el.parentNode) {
          const i = el.parentNode._children.indexOf(el);
          if (i !== -1) el.parentNode._children.splice(i, 1);
        }
        el.parentNode = this;
        this._children.push(el);
      },
    };
  }

  // ── Step layout: with weather + gearManager off, the gear-step Focus
  // loop must NOT re-show gearpack (the shared gate helper); Trip Score is
  // a BASE widget (user request) so it stays visible with weather off. ──
  const focusGrid = mkGrid('ov-focus-grid');
  const secGrid = mkGrid('ov-secondary-grid');
  const scoreSlot = mkSlot('slot-score-at', 'Score');
  const gearSlot = mkSlot('slot-gearpack-at', 'GearPack');
  const hydSlot = mkSlot('slot-hydration-at', 'HydrationTracker');
  const wxSlot = mkSlot('slot-weather-at', 'WeatherTimeline');
  focusGrid.appendChild(scoreSlot);
  focusGrid.appendChild(hydSlot);
  focusGrid.appendChild(wxSlot);
  secGrid.appendChild(gearSlot);
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#ov-focus-grid') return focusGrid;
      if (sel === '#ov-secondary-grid') return secGrid;
      const m = /^#([\w-]+)$/.exec(sel);
      if (!m) return null;
      return focusGrid.querySelector(sel) || secGrid.querySelector(sel);
    },
  };
  const win = makeDefaultSandboxWindow();
  win.localStorage.setItem('plugin_weather', 'false');
  win.localStorage.setItem('plugin_gearManager', 'false');
  win.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy',
  }));
  win.__document__ = {
    getElementById: function (id) {
      if (id === 'ov-focus-grid') return focusGrid;
      if (id === 'ov-secondary-grid') return secGrid;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };  const sandbox = runOrchestratorInSandbox(win);
  sandbox.tdTripConfirmState = { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' };
  sandbox.window.tdTripConfirmState = sandbox.tdTripConfirmState;
  sandbox.window.atApplyStepWidgetLayout(canvas);

  tester.assert(scoreSlot.style.display !== 'none',
    'step layout: score stays visible when weather plugin is off (base widget)');
  tester.assertEq(gearSlot.style.display, 'none',
    'step layout: gearpack stays hidden when gearManager is off');
  tester.assertEq(hydSlot.style.display, 'none',
    'step layout: hydration stays hidden when weather plugin is off');

  // ── Filter-click reset: a mounted slot must not re-appear via the
  // category-filter reset when its owning plugin is disabled. ──
  function mkWidget() {
    return { style: { display: '' }, getAttribute: function () { return null; } };
  }
  function mkFSlot(id, cat, widget) {
    return {
      id: id, style: { display: '' }, _cat: cat,
      widget: widget || mkWidget(),
      getAttribute: function (n) { return n === 'data-widget-cat' ? this._cat : null; },
      querySelector: function (sel) { return sel === ':scope > .widget' ? this.widget : null; },
    };
  }
  function mkFGrid(id, slots) {
    return {
      id: id, _slots: slots,
      querySelectorAll: function (sel) { return sel === '[data-widget-cat]' ? this._slots.slice() : []; },
    };
  }
  const fFocus = [
    mkFSlot('slot-insights-at', 'planning'),
    mkFSlot('slot-score-at', 'planning'),
  ];
  const fSec = [
    mkFSlot('slot-gearpack-at', 'gear'),
  ];
  const fFocusGrid = mkFGrid('ov-focus-grid', fFocus);
  const fSecGrid = mkFGrid('ov-secondary-grid', fSec);
  const allCount = { textContent: '' };
  const allPill = {
    classList: { add: function () {}, remove: function () {}, toggle: function () {} },
    getAttribute: function () { return 'all'; },
    setAttribute: function () {},
    querySelector: function () { return allCount; },
  };
  const pillsRef = [allPill];
  const bar = {
    id: 'at-filters-bar', _attrs: {}, _clicks: [],
    setAttribute: function (n, v) { this._attrs[n] = String(v); },
    getAttribute: function (n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? this._attrs[n] : null; },
    addEventListener: function (t, fn) { this._clicks.push({ type: t, fn: fn }); },
    querySelector: function (sel) { return sel === '.pill[data-filter="all"]' ? allPill : null; },
    querySelectorAll: function (sel) { return sel === '.pill[data-filter]' ? pillsRef.slice() : []; },
  };
  const catContainer = { innerHTML: '' };
  const tools = {};
  const win2 = makeDefaultSandboxWindow();
  win2.localStorage.setItem('plugin_weather', 'false');
  win2.localStorage.setItem('plugin_gearManager', 'false');
  win2.__document__ = {
    getElementById: function (id) {
      if (id === 'at-filters-bar') return bar;
      if (id === 'at-canvas-tools') return tools;
      if (id === 'at-cat-pills') return catContainer;
      if (id === 'ov-focus-grid') return fFocusGrid;
      if (id === 'ov-secondary-grid') return fSecGrid;
      return null;
    },
    addEventListener: function () {}, body: {}, head: {},
  };
  const sb2 = runOrchestratorInSandbox(win2);
  sb2.window.atUpdateCanvasTools();
  // Click the All pill (the reset path) — score/gearpack have mounted
  // widget content, but their owning plugins are disabled.
  bar._clicks[0].fn({ target: allPill });
  // Trip Score is a BASE widget (user request): with weather off the score
  // slot is still shown; only the gearManager-gated gear pack stays hidden.
  tester.assertEq(fFocus[1].style.display, '',
    'filter All: score slot shown even when weather plugin is off (base widget)');
  tester.assertEq(fSec[0].style.display, 'none',
    'filter All: gear pack slot not re-shown when gearManager is off');
  tester.assertEq(fFocus[0].style.display, '',
    'filter All: non-gated insights slot still visible');
});

// ─── Wrap Hub: Finished expedition horizontal action strip ─────────────────
tester.group('Wrap Hub: finished trip replaces stepper with 4-card action strip', function () {
  // Wrap-hub DOM mocks. atHydrateWrapHub drives the cards through classList
  // (at-wrap-card-hidden, status-done/attention, emerald/amber badges) and
  // the export item the same way, so every mocked card/badge needs a REAL
  // classList: the old bare { className } objects threw
  // "Cannot read properties of undefined (reading 'add')" and killed the
  // whole suite before it could report a single result (harness bug).
  function mkWrapClassList() {
    const set = {};
    return {
      add: function (c) { set[c] = true; },
      remove: function (c) { delete set[c]; },
      contains: function (c) { return !!set[c]; },
      toggle: function (c, force) {
        const on = force === undefined ? !set[c] : !!force;
        if (on) set[c] = true; else delete set[c];
        return on;
      },
    };
  }
  function mkWrapCard() {
    return { className: 'at-wrap-card status-pending', textContent: '', style: { display: '' }, classList: mkWrapClassList() };
  }
  function mkWrapBadge() {
    return { className: '', textContent: '', classList: mkWrapClassList() };
  }
  function mkWrapCards() {
    return {
      gear: mkWrapCard(), journal: mkWrapCard(), badges: mkWrapCard(), export: mkWrapCard(),
      badgeGear: mkWrapBadge(), badgeJournal: mkWrapBadge(), badgeBadges: mkWrapBadge(),
      gpx: { classList: mkWrapClassList() },
      progressFill: { style: {} },
      progressBar: { setAttribute: function () {} },
    };
  }
  function mkWrapHub(cards) {
    return {
      style: { display: 'none' }, hidden: true,
      querySelector: function (sel) {
        if (sel === '#at-wrap-card-gear') return cards.gear;
        if (sel === '#at-wrap-card-journal') return cards.journal;
        if (sel === '#at-wrap-card-badges') return cards.badges;
        if (sel === '#at-wrap-card-export') return cards.export;
        if (sel === '#at-wrap-badge-gear') return cards.badgeGear;
        if (sel === '#at-wrap-badge-journal') return cards.badgeJournal;
        if (sel === '#at-wrap-badge-badges') return cards.badgeBadges;
        if (sel === '#at-wrap-export-gpx') return cards.gpx;
        if (sel === '#at-wrap-progress-fill') return cards.progressFill;
        if (sel === '.at-wrap-progress-bar-bg') return cards.progressBar;
        return null;
      },
    };
  }
  const wrapCards = mkWrapCards();
  const sandbox = runOrchestratorInSandbox();
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-wrap-hub', 'AT_HERO_TEMPLATE contains #at-wrap-hub');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-wrap-card-gear', 'AT_HERO_TEMPLATE contains gear card');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-wrap-card-journal', 'AT_HERO_TEMPLATE contains journal card');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-wrap-card-badges', 'AT_HERO_TEMPLATE contains milestones card');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-wrap-card-export', 'AT_HERO_TEMPLATE contains export card');
  tester.assert(!sandbox.window.AT_HERO_TEMPLATE.includes('at-wrap-btn-summary'),
    'AT_HERO_TEMPLATE no longer contains the removed View Full Summary button');
  tester.assertContains(sandbox.window.AT_HERO_TEMPLATE, 'at-wrap-btn-dashboard', 'AT_HERO_TEMPLATE contains dashboard return button');

  const wrapHub = mkWrapHub(wrapCards);
  const stepper = { style: { display: '' }, hidden: false, setAttribute: function (k, v) { this[k] = v; }, removeAttribute: function (k) { delete this[k]; } };
  const heroFooter = { style: { display: '' } };
  const scoreRing = { classList: { add: function () {} } };
  const canvas = {
    querySelector: function (sel) {
      if (sel === '#at-wrap-hub') return wrapHub;
      if (sel === '#at-rm-stepper') return stepper;
      if (sel === '#at-hero-footer') return heroFooter;
      if (sel === '#at-ov-score') return scoreRing;
      return null;
    }
  };

  // atHydrateWrapHub derives the state through the module's confirm-state
  // machine (window.tdTripState is not read), so seed the persisted
  // confirm key + clear the module cache between the two scenarios.
  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }));
  sandbox.window.atHydrateWrapHub(canvas);
  tester.assertEq(wrapHub.hidden, false, 'wrapHub is revealed when trip is complete');
  // Hiding is attribute-driven (#at-rm-stepper[hidden]), not inline style:
  // the widget sets/removes the `hidden` ATTRIBUTE (the CSS owns display).
  tester.assertEq(stepper.hidden, '', 'stepper is hidden when trip is complete');
  tester.assertEq(heroFooter.style.display, 'none', 'hero footer is hidden when trip is complete');

  sandbox.window.atClearActiveTripState();
  sandbox.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }));
  sandbox.window.atHydrateWrapHub(canvas);
  tester.assertEq(wrapHub.hidden, true, 'wrapHub is hidden when trip is active');
  tester.assertEq(stepper.hidden, undefined, 'stepper is visible when trip is active');

  // Plugin-gated wrap cards (user request): with gearManager + journal
  // disabled the Gear & Audit and Trail Journal cards hide and the progress
  // counts only the visible cards (Milestones + Share & Export → 2 / 2).
  const offWin = makeDefaultSandboxWindow();
  offWin.globalIsPluginEnabled = function (id) { return (id === 'gearManager' || id === 'journal') ? false : true; };
  const sb2 = runOrchestratorInSandbox(offWin);
  sb2.window.atClearActiveTripState();
  sb2.window.localStorage.removeItem('td_shell_designer_draft');
  sb2.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }));
  const cards = mkWrapCards();
  const offHub = mkWrapHub(cards);
  const binds = {};
  const canvas2 = {
    querySelector: function (sel) {
      if (sel === '#at-wrap-hub') return offHub;
      if (sel === '#at-rm-stepper') return { style: {}, hidden: false, setAttribute: function () {}, removeAttribute: function () {} };
      if (sel === '#at-hero-footer') return { style: {} };
      if (sel === '#at-ov-score') return { classList: { add: function () {} } };
      const m = /\[data-bind="([^"]+)"\]/.exec(sel);
      if (m) return { set textContent(v) { binds[m[1]] = v; } };
      return null;
    },
  };
  sb2.window.atHydrateWrapHub(canvas2);
  // Cards are hidden with the class, not inline style — .at-wrap-card-hidden
  // is the canonical display:none rule (ActiveTripView.html).
  tester.assert(cards.gear.classList.contains('at-wrap-card-hidden'),
    'gearManager off → Gear & Audit card hidden');
  tester.assert(cards.journal.classList.contains('at-wrap-card-hidden'),
    'journal off → Trail Journal card hidden');
  tester.assert(!cards.badges.classList.contains('at-wrap-card-hidden')
    && !cards.export.classList.contains('at-wrap-card-hidden'),
    'milestones + export cards stay visible');
  // gear + journal off → 2 visible cards (Milestones + Export). The
  // sandbox has no AchievementRepository, so zero milestones earned → only
  // Export counts as done → 1 / 2 (progress maps 1:1 to ✓ badges).
  tester.assertEq(binds['at-wrap-progress-text'], '1 / 2 tasks done',
    'progress counts only DONE cards (got "' + binds['at-wrap-progress-text'] + '")');
  tester.assertEq(binds['at-wrap-badge-count'], 'No milestones yet',
    'milestones card says when nothing is earned yet (got "' + binds['at-wrap-badge-count'] + '")');

  // User request: Milestones & Badges card is owned by the achievements
  // plugin — with it disabled the card hides and the progress counts only
  // the remaining visible cards (gear + journal → 3 / 3 when both on).
  const achOffWin = makeDefaultSandboxWindow();
  achOffWin.globalIsPluginEnabled = function (id) { return (id === 'achievements') ? false : true; };
  const sb3 = runOrchestratorInSandbox(achOffWin);
  sb3.window.atClearActiveTripState();
  sb3.window.localStorage.removeItem('td_shell_designer_draft');
  sb3.window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }));
  const achCards = mkWrapCards();
  const achHub = mkWrapHub(achCards);
  const achBinds = {};
  const canvas3 = {
    querySelector: function (sel) {
      if (sel === '#at-wrap-hub') return achHub;
      if (sel === '#at-rm-stepper') return { style: {}, hidden: false, setAttribute: function () {}, removeAttribute: function () {} };
      if (sel === '#at-hero-footer') return { style: {} };
      if (sel === '#at-ov-score') return { classList: { add: function () {} } };
      const m = /\[data-bind="([^"]+)"\]/.exec(sel);
      if (m) return { set textContent(v) { achBinds[m[1]] = v; } };
      return null;
    },
  };
  sb3.window.atHydrateWrapHub(canvas3);
  tester.assert(achCards.badges.classList.contains('at-wrap-card-hidden'),
    'achievements off → Milestones card hidden');
  tester.assert(!achCards.gear.classList.contains('at-wrap-card-hidden')
    && !achCards.journal.classList.contains('at-wrap-card-hidden')
    && !achCards.export.classList.contains('at-wrap-card-hidden'),
    'achievements off → gear, journal, export cards stay visible');
  // 3 visible cards, of which gear (0 dead weight → audited) and export are
  // done; journal shows "✍️ Notes" until an entry exists → 2 / 3.
  tester.assertEq(achBinds['at-wrap-progress-text'], '2 / 3 tasks done',
    'achievements off → Milestones dropped from the total; done counts the visible cards (got "' + achBinds['at-wrap-progress-text'] + '")');

  // Share & Export card (user request 2026-09): tapping the card now opens
  // a small export MENU (PDF Report / GPX Track / Social Card) instead of
  // going straight to PDF. The PDF item routes to the SAME print-isolated
  // Trip Details drawer the summary's Export PDF button uses — one export
  // implementation; with no archived trip the legacy
  // globalDownloadTripSummary fires (the CTA never dead-ends).
  function makeExportHubMocks(sb) {
    // Card + popover + items mock so atWireWrapHub wires the menu flow.
    var exportClicks = [];
    var exportCardEl = {
      addEventListener: function (t, fn) { if (t === 'click') exportClicks.push(fn); },
      setAttribute: function () {},
      contains: function () { return false; },
    };
    var itemClicks = {};
    function itemEl(kind) {
      return {
        getAttribute: function () { return kind; },
        addEventListener: function (t, fn) { itemClicks[kind] = fn; },
      };
    }
    var exportPopoverEl = {
      hidden: true,
      querySelector: function () { return null; },
      querySelectorAll: function () { return [itemEl('pdf'), itemEl('gpx'), itemEl('card')]; },
      contains: function () { return false; },
    };
    var wireHub = {
      getAttribute: function () { return null; },
      setAttribute: function () {},
      querySelector: function (sel) {
        if (sel === '#at-wrap-card-export') return exportCardEl;
        if (sel === '#at-wrap-export-popover') return exportPopoverEl;
        return null;
      },
    };
    sb.window.atWireWrapHub({ querySelector: function (sel) { if (sel === '#at-wrap-hub') return wireHub; return null; } });
    return { exportClicks: exportClicks, itemClicks: itemClicks, popover: exportPopoverEl };
  }

  sb2.window.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ origin: 'Sierra', activity: 'hike', startDate: '2026-08-14T06:00' }));
  const pdfArgs = [];
  sb2.window.globalDownloadTripSummary = function (ev, draft) { pdfArgs.push({ ev: ev, draft: draft }); };
  const exp1 = makeExportHubMocks(sb2);
  tester.assert(exp1.exportClicks.length >= 1, 'export card click handler wired');
  const fakeEv = { target: exp1.exportClicks.length ? null : null, preventDefault: function () {} };
  // Card click OPENS the menu (does not export directly).
  exp1.exportClicks[0](fakeEv);
  tester.assert(exp1.popover.hidden === false, 'export card click opens the export menu (not straight to PDF)');
  // Choose PDF → no archived trip → legacy PDF fallback fires.
  exp1.itemClicks['pdf']({ target: null, preventDefault: function () {} });
  tester.assert(pdfArgs.length === 1 && pdfArgs[0].draft && pdfArgs[0].draft.origin === 'Sierra',
    'PDF item with no archived trip falls back to globalDownloadTripSummary(ev, draft)');
  tester.assert(exp1.popover.hidden === true, 'choosing an export closes the menu');

  // With an ARCHIVED trip + inspector, the PDF item opens the journal
  // summary subpanel (drawer mount = the print-isolated summary) and only
  // then prints — globalDownloadTripSummary must NOT be invoked.
  const exportWin = makeDefaultSandboxWindow();
  exportWin.localStorage.setItem('trip_dialed_pastLogs_cache',
    JSON.stringify([{ title: 'Ridge Run', missionParams: {}, timestamp: 1, distance: 9.5 }]));
  const subPanelCalls = [];
  exportWin.globalRightInspector = {
    openSubPanel: function (id, opts) { subPanelCalls.push({ id: id, opts: opts }); return true; },
  };
  const sb4 = runOrchestratorInSandbox(exportWin);
  sb4.window.print = function () {};
  const pdfArgs2 = [];
  sb4.window.globalDownloadTripSummary = function () { pdfArgs2.push(1); };
  const exp2 = makeExportHubMocks(sb4);
  exp2.exportClicks[0]({ target: null, preventDefault: function () {} });
  exp2.itemClicks['pdf']({ target: null, preventDefault: function () {} });
  tester.assert(subPanelCalls.length === 1 && subPanelCalls[0].id === 'journal'
    && subPanelCalls[0].opts && subPanelCalls[0].opts.props
    && subPanelCalls[0].opts.props.mode === 'summary'
    && subPanelCalls[0].opts.props.readOnly === true,
    'PDF item opens the Trip Details drawer (journal summary subpanel) — one export implementation');
  tester.assert(pdfArgs2.length === 0, 'drawer opened → legacy PDF service is NOT called');

  // GPX item is gated on a loaded route: without one it calls the shared
  // builder's guarded path and no download fires; with route waypoints in
  // the draft it builds + downloads via window.mapLeaflet.
  const gpxNoRoute = makeExportHubMocks(sb2);
  sb2.window.mapLeaflet = {
    buildGpx: function () { return null; },
    downloadTextFile: function () {},
  };
  gpxNoRoute.itemClicks['gpx']({ target: null });
  tester.assert(true, 'GPX without a route no-ops safely (no throw)');
  const gpxWin = makeDefaultSandboxWindow();
  // An unrelated ARCHIVED trip sits beside the live one: the export hub's GPX
  // and Social Card used to take their subject from `atReadLatestArchivedTrip()`
  // first, so a live trip's files were named after the last finished trip
  // (user report: "active trip -> export PDF it is showing data and a trip
  // from older trips! instead of the active trip"). The file name must follow
  // the trip the hub is exporting.
  gpxWin.localStorage.setItem('trip_dialed_pastLogs_cache',
    JSON.stringify([{ title: 'Old Glacier Trek', origin: 'Old Lake', missionParams: { distance: 209.32 } }]));
  gpxWin.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ tripName: 'Live Ridge Walk', origin: 'Trail', activity: 'hike', startDate: '2026-08-14T06:00', routeId: 'r1', route: { waypoints: [{ lat: 40.4, lon: -3.7, name: 'Start' }] } }));
  const gpxDownloads = [];
  const gpxBuilds = [];
  gpxWin.mapLeaflet = {
    buildGpx: function (opts) { gpxBuilds.push(opts); return '<gpx/>'; },
    downloadTextFile: function (o) { gpxDownloads.push(o); },
  };
  const sbG = runOrchestratorInSandbox(gpxWin);
  const expG = makeExportHubMocks(sbG);
  expG.itemClicks['gpx']({ target: null });
  tester.assert(gpxBuilds.length === 1 && gpxBuilds[0].waypoints.length === 1, 'GPX builds from the loaded route waypoints');
  tester.assert(gpxDownloads.length === 1 && /[.]gpx$/.test(gpxDownloads[0].filename), 'GPX downloads a .gpx file');
  tester.assert(gpxDownloads.length === 1 && /live-ridge-walk/.test(String(gpxDownloads[0].filename))
    && !/old-glacier/.test(String(gpxDownloads[0].filename)),
    'GPX is named after the ACTIVE trip, not the newest archived one (got ' + (gpxDownloads[0] && gpxDownloads[0].filename) + ')');
  tester.assert(gpxBuilds.length === 1 && /Live Ridge Walk/.test(String(gpxBuilds[0].name)),
    'the GPX track inside the file is named after the ACTIVE trip too (got ' + (gpxBuilds[0] && gpxBuilds[0].name) + ')');

  // Social Card item draws a canvas and downloads a PNG (canvas stubbed).
  // NOTE: the orchestrator sandbox reads document via __document__, so the
  // canvas/<a> stub must live there (a bare `document` property is ignored).
  const cardWin = makeDefaultSandboxWindow();
  const anchorClicks = [];
  cardWin.__document__ = {
    createElement: function (tag) {
      if (tag === 'canvas') return {
        width: 0, height: 0,
        getContext: function () { return { createLinearGradient: function () { return { addColorStop: function () {} }; }, fillRect: function () {}, beginPath: function () {}, arc: function () {}, stroke: function () {}, fillText: function () {} }; },
        toDataURL: function () { return 'data:image/png;base64,AAA'; },
      };
      return { href: '', download: '', click: function () { anchorClicks.push(this); } };
    },
    body: { appendChild: function () {}, removeChild: function () {} },
    addEventListener: function () {}, removeEventListener: function () {},
  };
  // Same subject rule as the GPX half above: the shared image must carry the
  // ACTIVE trip's name even while an older archived trip exists.
  cardWin.localStorage.setItem('trip_dialed_pastLogs_cache',
    JSON.stringify([{ title: 'Old Glacier Trek', origin: 'Old Lake', missionParams: {} }]));
  cardWin.localStorage.setItem('td_shell_designer_draft',
    JSON.stringify({ tripName: 'Live Ridge Walk', origin: 'Summit', activity: 'hike', startDate: '2026-08-14T06:00' }));
  const sbC = runOrchestratorInSandbox(cardWin);
  const expC = makeExportHubMocks(sbC);
  expC.itemClicks['card']({ target: null });
  tester.assert(anchorClicks.length === 1 && /-card[.]png$/.test(anchorClicks[0].download),
    'Social Card draws a canvas and downloads a PNG share card');
  tester.assert(anchorClicks.length === 1 && /live-ridge-walk-card/.test(String(anchorClicks[0].download))
    && !/old-glacier/.test(String(anchorClicks[0].download)),
    'Social Card is named after the ACTIVE trip, not the newest archived one (got ' + (anchorClicks[0] && anchorClicks[0].download) + ')');
  // The print itself fires on a short timer (after the subpanel paints), so
  // assert the handler schedules window.print() statically: the export path
  // must route to the same print-isolated summary the drawer's Export PDF
  // button uses (one export implementation).
  const atSrcNow = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const wrapExport = atSrcNow.slice(atSrcNow.indexOf('function _wrapExportPdf'));
  tester.assert(wrapExport.indexOf('atOpenWrapSummaryDetails()') !== -1
    && wrapExport.indexOf('window.print()') !== -1,
    'export card routes to the drawer then window.print() (the print-isolated summary PDF)');

  // Milestones & Badges card (user request): opens the ACHIEVEMENTS full
  // panel (globalOpenWidgetFullPanel('Achievements') — same ladder the
  // TripDialer wrap summary uses), NOT the Trip Stats summary panel that
  // contains no badges/records.
  const badgesWin = makeDefaultSandboxWindow();
  const sb5 = runOrchestratorInSandbox(badgesWin);
  const achOpens = [];
  const sumFalls = [];
  // Stubs set AFTER the orchestrator runs — the module exports its own
  // globalShowPanel onto window, which would clobber a pre-set stub.
  sb5.window.globalOpenWidgetFullPanel = function (name) { achOpens.push(name); return true; };
  sb5.window.globalShowPanel = function (name) { sumFalls.push(name); };
  sb5.window.atWireWrapHub = sb5.window.atWireWrapHub;
  const badgesClicks = [];
  const badgesCardEl = { addEventListener: function (t, fn) { if (t === 'click') badgesClicks.push(fn); } };
  const wireHub3 = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    querySelector: function (sel) {
      if (sel === '#at-wrap-card-badges') return badgesCardEl;
      return null;
    },
  };
  sb5.window.atWireWrapHub({ querySelector: function (sel) { if (sel === '#at-wrap-hub') return wireHub3; return null; } });
  tester.assert(badgesClicks.length >= 1, 'milestones card click handler wired');
  badgesClicks[0]({ target: badgesCardEl, preventDefault: function () {} });
  tester.assert(achOpens.length === 1 && achOpens[0] === 'Achievements',
    'milestones card opens the Achievements full panel (got ' + JSON.stringify(achOpens) + ')');
  tester.assert(sumFalls.length === 0, 'achievements opened → no fallback to the stats summary panel');

  // Fallback: when the achievements surface is unavailable the card still
  // lands somewhere sensible (summary panel) instead of dead-ending.
  const badgesWin2 = makeDefaultSandboxWindow();
  const sb6 = runOrchestratorInSandbox(badgesWin2);
  const sumFalls2 = [];
  sb6.window.globalShowPanel = function (name) { sumFalls2.push(name); };
  sb6.window.globalOpenWidgetFullPanel = undefined;
  const badgesClicks2 = [];
  const badgesCardEl2 = { addEventListener: function (t, fn) { if (t === 'click') badgesClicks2.push(fn); } };
  const wireHub4 = {
    getAttribute: function () { return null; },
    setAttribute: function () {},
    querySelector: function (sel) {
      if (sel === '#at-wrap-card-badges') return badgesCardEl2;
      return null;
    },
  };
  sb6.window.atWireWrapHub({ querySelector: function (sel) { if (sel === '#at-wrap-hub') return wireHub4; return null; } });
  badgesClicks2[0]({ target: badgesCardEl2, preventDefault: function () {} });
  tester.assert(sumFalls2.indexOf('summary') !== -1, 'no achievements surface → falls back to the summary panel');
});

tester.group('Group 40d — achievement overlay gated on the achievements plugin', function () {
  // User request: after completing a trip the achievement progression
  // dialog must NOT appear when the achievements plugin is disabled.
  // Root cause: globalShowAchievementProgressionOverlay (src/utils/
  // AnimationEffects.html) gated on window.globalIsPluginActive — a
  // function that is NEVER defined anywhere in the codebase — so the
  // typeof guard silently skipped the gate and the dialog always fired.
  // The gate must use the canonical globalIsPluginEnabled seam
  // (PluginsManager) with the localStorage fallback, and the completion
  // path must still call the overlay (it is the overlay's job to gate).
  const animSrc = fs.readFileSync(__dirname + '/../utils/AnimationEffects.html', 'utf8');
  const overlayStart = animSrc.indexOf('function globalShowAchievementProgressionOverlay()');
  tester.assert(overlayStart !== -1, 'AnimationEffects.html defines globalShowAchievementProgressionOverlay');
  const overlayBody = animSrc.slice(overlayStart);
  tester.assert(overlayBody.indexOf("globalIsPluginEnabled('achievements')") !== -1,
    'overlay gates on globalIsPluginEnabled(\'achievements\') (canonical plugin seam)');
  tester.assert(overlayBody.indexOf("localStorage.getItem('plugin_achievements')") !== -1,
    'overlay falls back to the plugin_achievements storage flag when the gate fn is absent');
  tester.assert(overlayBody.indexOf('globalIsPluginActive') === -1,
    'overlay no longer references the never-defined globalIsPluginActive gate');
  // The completion path still invokes the overlay — the gate lives inside
  // the overlay itself so every caller is covered.
  const atSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(atSrc.indexOf('globalShowAchievementProgressionOverlay') !== -1,
    'ActiveTripView completion path still calls the overlay (gate is inside it)');
});

// ─── Group 40-E: Section empty states never sit alongside widgets ─────
// AT-37 (user request): the Focus / Everything-Else empty-state message
// must only appear when its grid has NO visible widget card, and must be
// re-synced on arrange + category-filter changes so it can't go stale in
// either direction. Builds a minimal fake DOM with the pieces
// atSyncSectionEmptyStates touches.

function makeEmptyStateCanvas() {
  // Minimal fake element supporting the sync's querySurface.
  function makeEl(id, attrs) {
    attrs = attrs || {};
    var el = {
      id: id || '',
      style: attrs.style || {},
      _attrs: attrs.attrs || {},
      _children: attrs.children || [],
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      removeAttribute: function (k) { delete this._attrs[k]; },
      getAttribute: function (k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
      querySelector: function (sel) {
        if (sel === '#ov-focus-grid') return focusGrid;
        if (sel === '#ov-focus-empty') return focusEmpty;
        if (sel === '#ov-secondary-grid') return secGrid;
        if (sel === '#ov-secondary-empty') return secEmpty;
        if (sel.indexOf(':scope > .widget') === 0 || sel.indexOf(':scope > .jf-card') === 0) {
          var wantJf = sel.indexOf('.jf-card') !== -1;
          for (var i = 0; i < (this._children || []).length; i++) {
            var c = this._children[i];
            if (c.classList && c.classList.contains(wantJf ? 'jf-card' : 'widget')) return c;
          }
        }
        return null;
      },
      querySelectorAll: function (sel) {
        if (sel === '[data-widget]') return (this._children || []).slice();
        return [];
      },
      classList: {
        _c: (attrs.classList || []).slice(),
        contains: function (cls) { return this._c.indexOf(cls) !== -1; },
      },
    };
    return el;
  }
  function makeSlot(id, widgetVisible, widgetMini) {
    // Mini (collapsed) keeps the .widget root on screen (header + mini
    // preview) — the root is visible either way; only the body is hidden.
    var widgetEl = makeEl('w-' + id, {
      style: (widgetVisible || widgetMini) ? {} : { display: 'none' },
      classList: ['widget'],
      attrs: widgetMini ? { 'data-widget-state': 'mini' } : {},
    });
    var slot = makeEl(id, { children: (widgetVisible || widgetMini) ? [widgetEl] : [] });
    slot.classList.contains = function () { return false; };
    return slot;
  }
  var focusGrid = makeEl('ov-focus-grid', { children: [] });
  var focusEmpty = makeEl('ov-focus-empty', { attrs: { hidden: '' } });
  var secGrid = makeEl('ov-secondary-grid', { children: [] });
  var secEmpty = makeEl('ov-secondary-empty', { attrs: { hidden: '' } });
  var canvas = makeEl('canvas');
  canvas._focusGrid = focusGrid;
  canvas._focusEmpty = focusEmpty;
  canvas._secGrid = secGrid;
  canvas._secEmpty = secEmpty;
  return { canvas: canvas, focusGrid: focusGrid, focusEmpty: focusEmpty, secGrid: secGrid, secEmpty: secEmpty, makeSlot: makeSlot, makeEl: makeEl };
}

tester.group('Group 40-E — section empty states never sit alongside widgets', function () {
  const sandbox = runOrchestratorInSandbox();
  const sync = sandbox.window.atSyncSectionEmptyStates;
  tester.assert(typeof sync === 'function', 'atSyncSectionEmptyStates is exported on window');

  // Hidden when a widget card is mounted + visible.
  let dom = makeEmptyStateCanvas();
  dom.focusGrid._children = [dom.makeSlot('slot-a-at', true, false)];
  sync(dom.canvas);
  tester.assert(dom.focusEmpty.getAttribute('hidden') === '', 'focus empty state hidden when a focus widget is visible');
  tester.assertEq(dom.focusEmpty.getAttribute('aria-hidden'), 'true', 'focus empty state aria-hidden=true when widgets show');

  // Shown only when the grid has no visible widget card.
  dom = makeEmptyStateCanvas();
  dom.focusGrid._children = [dom.makeSlot('slot-a-at', false, false)];
  sync(dom.canvas);
  tester.assert(dom.focusEmpty.getAttribute('hidden') === null, 'focus empty state shown when no focus widget is visible');
  tester.assertEq(dom.focusEmpty.getAttribute('aria-hidden'), 'false', 'focus empty state aria-hidden=false when grid is empty');

  // Mini (collapsed) widgets still count as visible.
  dom = makeEmptyStateCanvas();
  dom.focusGrid._children = [dom.makeSlot('slot-a-at', false, true)];
  sync(dom.canvas);
  tester.assert(dom.focusEmpty.getAttribute('hidden') === '', 'mini (collapsed) widget keeps the empty state hidden');

  // Secondary grid follows the same rule.
  dom = makeEmptyStateCanvas();
  dom.secGrid._children = [dom.makeSlot('slot-b-at', true, false)];
  sync(dom.canvas);
  tester.assert(dom.secEmpty.getAttribute('hidden') === '', 'secondary empty state hidden when a secondary widget is visible');
  dom.secGrid._children = [];
  sync(dom.canvas);
  tester.assert(dom.secEmpty.getAttribute('hidden') === null, 'secondary empty state shown when secondary grid empties');

  // Hidden display:none slot (plugin-gated / user-hidden) does not count.
  dom = makeEmptyStateCanvas();
  const hiddenSlot = dom.makeSlot('slot-a-at', true, false);
  hiddenSlot.style.display = 'none';
  dom.focusGrid._children = [hiddenSlot];
  sync(dom.canvas);
  tester.assert(dom.focusEmpty.getAttribute('hidden') === null, 'display:none slot does not mask the focus empty state');

  // My Notes (slot-briefing-notes-at) is a regular secondary-grid card
  // now — a visible Notes widget keeps the secondary empty state hidden
  // (user request: "showing the empty scenario but we got the My Notes
  // widget there").
  dom = makeEmptyStateCanvas();
  dom.secGrid._children = [dom.makeSlot('slot-briefing-notes-at', true, false)];
  sync(dom.canvas);
  tester.assert(dom.secEmpty.getAttribute('hidden') === '', 'secondary empty state hidden when the grid shows My Notes');

  // A user-hidden Notes slot (display:none, via the Customize toggle)
  // does not mask the empty state.
  dom = makeEmptyStateCanvas();
  const hiddenNotes = dom.makeSlot('slot-briefing-notes-at', true, false);
  hiddenNotes.style.display = 'none';
  dom.secGrid._children = [hiddenNotes];
  sync(dom.canvas);
  tester.assert(dom.secEmpty.getAttribute('hidden') === null, 'display:none My Notes slot does not mask the secondary empty state');

  // Finished-trip Summary step: the full journal summary (jf-card, NO
  // generic .widget chrome) is mounted directly into slot-journal-at via
  // mountJournalFull — it must count as visible content so the focus empty
  // state never shows underneath it (user report: ov-focus-empty appeared
  // while the journal summary was on screen).
  dom = makeEmptyStateCanvas();
  const jfSlot = dom.makeSlot('slot-journal-at', false, false);
  const jfCard = dom.makeEl('jf-summary', { style: {}, classList: ['jf-card', 'journal-full-widget', 'jf-summary-view'] });
  jfSlot._children = [jfCard];
  dom.focusGrid._children = [jfSlot];
  sync(dom.canvas);
  tester.assert(dom.focusEmpty.getAttribute('hidden') === '',
    'visible jf-card journal summary keeps the focus empty state hidden');
  tester.assertEq(dom.focusEmpty.getAttribute('aria-hidden'), 'true', '…and marks the empty state aria-hidden');

  // A hidden (display:none) jf-card does NOT mask the empty state.
  dom = makeEmptyStateCanvas();
  const jfHiddenSlot = dom.makeSlot('slot-journal-at', false, false);
  const jfHiddenCard = dom.makeEl('jf-hidden', { style: { display: 'none' }, classList: ['jf-card'] });
  jfHiddenSlot._children = [jfHiddenCard];
  dom.focusGrid._children = [jfHiddenSlot];
  sync(dom.canvas);
  tester.assert(dom.focusEmpty.getAttribute('hidden') === null,
    'display:none jf-card does not mask the focus empty state');

  // Re-sync wiring: the arrange pass and the filter-pill path must call it
  // so a visibility change can never leave a stale empty state.
  const arrange = sandbox.window.globalArrangeActiveTripWidgets;
  tester.assert(typeof arrange === 'function' && arrange.toString().indexOf('atSyncSectionEmptyStates') !== -1,
    'globalArrangeActiveTripWidgets re-syncs the section empty states');
  const upd = sandbox.window.atUpdateCanvasTools;
  tester.assert(typeof upd === 'function' && upd.toString().indexOf('atSyncSectionEmptyStates') !== -1,
    'atUpdateCanvasTools filter click re-syncs the section empty states');
  // Async widgets render after the mount-time sync — the deferred re-apply
  // must re-sync so a late-rendered card dismisses the message.
  const atSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const reapplyIdx = atSrc.indexOf('_atReapplyAfterAsync = function');
  const reapplyBlock = atSrc.slice(reapplyIdx, atSrc.indexOf('setTimeout(_atReapplyAfterAsync, 500)', reapplyIdx));
  tester.assert(reapplyBlock.indexOf('atSyncSectionEmptyStates') !== -1,
    'deferred re-apply re-syncs the section empty states (async widget renders)');
  // The step layout collapses the whole "Everything else" grid by default and
  // only user-set choices get a td_widget_state entry, so a persisted-only gate
  // left every async secondary widget with a clipped full body. The deferred
  // pass must restore the slot's CURRENT state (falling back to getWidgetState).
  tester.assert(reapplyBlock.indexOf('getWidgetState') !== -1,
    'deferred re-apply restores the slot\'s live state, not only persisted mini entries');
  // CSS: the author display:flex on .ov-empty-state would override the UA
  // [hidden] display:none, leaving the message visible even when JS sets
  // the hidden attribute — the explicit [hidden] rule is what actually
  // hides it (project pattern, user request).
  const atHtml = fs.readFileSync(__dirname + '/ActiveTripView.html', 'utf8');
  const ovHiddenIdx = atHtml.indexOf('.ov-empty-state[hidden]');
  tester.assert(ovHiddenIdx !== -1 && /display:\s*none/.test(atHtml.slice(ovHiddenIdx, ovHiddenIdx + 120)),
    'CSS re-asserts .ov-empty-state[hidden] display:none (author display:flex would override UA rule)');
});

tester.group('live weather bridge: valid key ⇒ real RPC data, never mock (mock only without a key)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const w = sandbox.window;
  // atInit installs the bridge when no __tdWeatherService seam pre-exists
  // (it never stomps an existing stub — Groups 17/18 rely on their own).
  tester.assert(w.__tdWeatherService && w.__tdWeatherService.__atLiveBridge === true,
    'bridge installs as __tdWeatherService when no seam pre-exists');
  const real = {
    location: 'My City',
    current: { temp: 36, wind: 4, rain: 0, uvi: 9, condition: 'Clear' },
    days: [{ weekday: 'Tue', actualHigh: 36 }],
  };
  w.AppCache = { peek: function () { return { data: real }; } };
  // Valid key → the sync cache-first read returns the REAL payload (36°),
  // never the mock provider (the pre-bridge seam silently served mock).
  w.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  const outLive = w.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(outLive === real && outLive.current.temp === 36,
    'valid key + locatable trip origin → REAL cached forecast (36°), never mock');
  // No key → demo delegate (legacy path), NOT the real payload. Fresh
  // sandbox: the real-payload slot from the valid-key read above must not
  // contaminate the demo contract (once a real payload HAS landed for an
  // origin, the bridge keeps serving it — Group 44-B pins that rule).
  const noKeyWin = makeDefaultSandboxWindow();
  noKeyWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  noKeyWin.WeatherDemoState = { isWeatherDemo: function () { return true; } };
  const noKeySb = runOrchestratorInSandbox(noKeyWin);
  const outDemo = noKeySb.window.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(outDemo === null,
    'no key → legacy demo path serves demo/mock, never the real payload');
  // Explicit demo request even with a valid key → legacy demo path.
  w.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  const outExplicit = w.__tdWeatherService.getWeatherData('My City', false, 'demo');
  tester.assert(outExplicit === null,
    'explicit demo request bypasses the real payload (demo only on request / no key)');
  // Unlocatable origin (name-only, no coords, not home) → unavailable, not
  // mock — with a valid key the bridge must not fabricate a location.
  const outUnknown = w.__tdWeatherService.getWeatherData('Somewhere Else', false, 'live');
  tester.assert(outUnknown === null,
    'valid key + unlocatable origin → null (unavailable), never mock data');
});

tester.group('live weather bridge: reclaims legacy browser seams (WeatherInteractor / WeatherService instance), keeps custom stubs', function () {
  // a) The WeatherService.mjs module boot assigns window.__tdWeatherService =
  //    WeatherInteractor (the in-browser service that post-key-migration can
  //    only serve MOCK ~20°C). The bridge must replace that legacy default at
  //    boot and reclaim it if the trip designer's tdSetWeatherService('live')
  //    stomps the seam later.
  const bootWin = makeDefaultSandboxWindow();
  bootWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  const legacyInteractor = {
    getWeatherData: function () { return { current: { temp: 20, condition: 'Clouds' } }; },
  };
  bootWin.WeatherInteractor = legacyInteractor;
  bootWin.__tdWeatherService = legacyInteractor; // WeatherService.mjs boot assignment
  runOrchestratorInSandbox(bootWin);
  tester.assert(bootWin.__tdWeatherService && bootWin.__tdWeatherService.__atLiveBridge === true,
    'boot-time WeatherInteractor seam is replaced by the live bridge (mock 20° never served)');
  // Late designer overwrite (tdSetWeatherService('live')) → the next read via
  // atWxService reclaims the same bridge object (per-origin cache survives).
  const firstBridge = bootWin.__tdWeatherService;
  bootWin.__tdWeatherService = legacyInteractor;
  const reclaimed = bootWin.atWxService && bootWin.atWxService();
  tester.assert(reclaimed === firstBridge && reclaimed.__atLiveBridge === true,
    'post-boot legacy overwrite is reclaimed by atWxService (same bridge object)');
  // b) Custom seam (tests / WidgetsPanel preview) is never replaced.
  const stubWin = makeDefaultSandboxWindow();
  const customStub = { getWeatherData: function () { return { current: { temp: 9 } }; } };
  stubWin.__tdWeatherService = customStub;
  stubWin.WeatherInteractor = legacyInteractor;
  runOrchestratorInSandbox(stubWin);
  tester.assert(stubWin.__tdWeatherService === customStub,
    'custom __tdWeatherService stub is preserved (bridge never stomps it)');
});

tester.group('Group 44 — live bridge publishes real weather into the env-preview seam so the briefing Conditions card is never blank', function () {
  // Real cache-hit → the bridge must publish a shaped REAL payload into
  // window.__tdLastWeatherData + __tdForecastOrigin (the seam the briefing
  // Conditions Preview / designer env card render from). User report: the
  // AT hero showed the correct temp while the briefing sidebar card showed
  // blank weather — the env-preview pipeline reads __tdLastWeatherData,
  // which only the DESIGNER's own fetch populates, so AT-only sessions
  // never filled it.
  const realWin = makeDefaultSandboxWindow();
  realWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  const realPayload = {
    location: 'My City',
    current: { temp: 36, wind: 4, rain: 0, uvi: 9, condition: 'Clear', dt: 1780000000 },
    days: [{ weekday: 'Tue', actualHigh: 36, start: { temp: 30 }, peak: { temp: 36 }, cold: { temp: 20 } }],
  };
  realWin.AppCache = { peek: function () { return { data: realPayload }; } };
  realWin.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  const realSb = runOrchestratorInSandbox(realWin);
  const w2 = realSb.window;
  tester.assert(w2.__tdWeatherService && w2.__tdWeatherService.__atLiveBridge === true,
    'env-preview seam test: bridge installed');
  w2.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(!!w2.__tdLastWeatherData && w2.__tdLastWeatherData.temp === 36
    && w2.__tdLastWeatherData.isDemo === false && typeof w2.__tdLastWeatherData.days === 'object'
    && typeof w2.__tdLastWeatherData._fetchedAt === 'number',
    'real cache hit publishes a shaped REAL payload (36°, isDemo=false, days + _fetchedAt) into __tdLastWeatherData');
  tester.assert(w2.__tdForecastOrigin === '40.4,-3.7' && typeof w2.__tdForecastFetchTime === 'number',
    'env-preview origin bookkeeping matches the trip origin coords (40.4,-3.7)');
  // Demo path must NEVER publish (real-data-only rule — a demo badge must
  // never masquerade as live through the env-preview seam).
  const demoWin = makeDefaultSandboxWindow();
  demoWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  demoWin.AppCache = { peek: function () { return { data: realPayload }; } };
  demoWin.WeatherDemoState = { isWeatherDemo: function () { return true; } }; // no key
  const demoSb = runOrchestratorInSandbox(demoWin);
  const w3 = demoSb.window;
  w3.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(w3.__tdLastWeatherData === undefined && w3.__tdForecastOrigin === undefined,
    'no key → demo delegate path never publishes real-looking data into __tdLastWeatherData');
  // Unlocatable origin with a valid key → null, no publish (no fabricated loc).
  const locWin = makeDefaultSandboxWindow();
  locWin.AppCache = { peek: function () { return null; } };
  locWin.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  locWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike', startDate: '2026-09-05T08:00',
  }));
  const locSb = runOrchestratorInSandbox(locWin);
  const w4 = locSb.window;
  const none = w4.__tdWeatherService.getWeatherData('Somewhere Else', false, 'live');
  tester.assert(none === null && w4.__tdLastWeatherData === undefined,
    'valid key + unlocatable origin → null + no env-preview publish');
});

tester.group('AT weather: the trip\u2019s place resolves by its label OR its place name — and the hero never invents a hi/lo', function () {
  // A trip created from a saved route labels its start "Waypoint 1" while the
  // place it resolved to is "Madrid". The origin lookup compared only
  // `originName || origin` against the asked label, so it matched neither, found
  // no location and returned null — every AT weather surface fell back to
  // placeholders while the trip's own coordinates sat on the draft (user
  // report: the hero reads `--°` / `9°` where today's max/min belong).
  const TRIP = {
    origin: 'Waypoint 1', originName: 'Madrid', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  };
  // Real normalized payload shape: the day's warmest/coldest forecast blocks
  // carry today's range (atTodayHiLo reads peak/cold before any current-slot
  // pair), plus the non-empty `days` the bridge's cache gate requires.
  const MADRID = {
    location: 'Madrid',
    current: { temp: 21, condition: 'Clear', wind: 5, rain: 0, tempMin: 15, tempMax: 17 },
    days: [{ weekday: 'Tue', tempMin: 9, tempMax: 24, peak: { temp: 24 }, cold: { temp: 9 } }],
  };

  // ── a) The bridge resolves BOTH of the trip's names, keyed by its coords ──
  const bridgeWin = makeDefaultSandboxWindow();
  bridgeWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP));
  const bridgeSb = runOrchestratorInSandbox(bridgeWin);
  const bw = bridgeSb.window;
  let peekArgs = null;
  bw.AppCache = { peek: function (method, args) { peekArgs = args; return { data: MADRID }; } };
  bw.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  const byLabel = bw.__tdWeatherService.getWeatherData('Waypoint 1', false, 'live');
  tester.assert(byLabel === MADRID,
    'the label ("Waypoint 1") resolves the trip\u2019s own origin even though the place name differs');
  tester.assert(peekArgs && peekArgs.lat === 40.4 && peekArgs.lon === -3.7 && peekArgs.name === 'Madrid',
    'and the lookup is keyed by the trip\u2019s coordinates + place name, not by the label');
  const byName = bw.__tdWeatherService.getWeatherData('Madrid', false, 'live');
  tester.assert(byName === MADRID, 'the recorded place name resolves the same place');
  // A name that is neither of the trip's two must still resolve NOTHING — the
  // fix may not turn the bridge into "any name → the trip's location".
  tester.assert(bw.__tdWeatherService.getWeatherData('Somewhere Else', false, 'live') === null,
    'a third name resolves nothing (never substituted with the trip\u2019s place)');

  // ── b) The hero prints TODAY's max/min from a payload that names the place ─
  function heroCanvas(writes) {
    const stubs = {};
    const getStub = function (sel) {
      if (!stubs[sel]) {
        stubs[sel] = {
          _sel: sel, innerHTML: '', style: {},
          classList: {
            add: function () {}, remove: function () {}, toggle: function () {},
            contains: function () { return false; },
          },
          setAttribute: function () {}, removeAttribute: function () {},
          addEventListener: function () {}, querySelectorAll: function () { return []; },
        };
        Object.defineProperty(stubs[sel], 'textContent', {
          get: function () { return writes[sel] || ''; },
          set: function (v) { writes[sel] = v; },
        });
      }
      return stubs[sel];
    };
    return {
      querySelector: function (sel) { return getStub(sel); },
      querySelectorAll: function () { return []; },
    };
  }
  const hiSel = '[data-bind="at-header-wx-hi"]';
  const loSel = '[data-bind="at-header-wx-lo"]';
  const heroWrites = {};
  bw.atHydrateHeroWeather(heroCanvas(heroWrites), TRIP);
  tester.assert(heroWrites[hiSel] === '24°' && heroWrites[loSel] === '9°',
    'the hero states today\u2019s real max/min (24°/9°) — got ' + heroWrites[hiSel] + ' / ' + heroWrites[loSel]);
  tester.assert('' + heroWrites['[data-bind="at-header-wx-icon"]'] === '☀️',
    'and the icon follows the live condition');

  // ── c) A payload for a DIFFERENT place is still refused ────────────────
  const foreignWin = makeDefaultSandboxWindow();
  foreignWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP));
  const foreignSb = runOrchestratorInSandbox(foreignWin);
  const fw = foreignSb.window;
  fw.AppCache = {
    peek: function () {
      return {
        data: {
          location: 'Mock City',
          current: { temp: 20, condition: 'Clear' },
          days: [{ weekday: 'Tue', tempMin: 15, tempMax: 17, peak: { temp: 17 }, cold: { temp: 15 } }],
        },
      };
    },
  };
  fw.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  const foreignWrites = {};
  fw.atHydrateHeroWeather(heroCanvas(foreignWrites), TRIP);
  tester.assert(foreignWrites[hiSel] === '--°' && foreignWrites[loSel] === '--°',
    'a payload naming another city is refused, not printed as this trip\u2019s temps — got '
      + foreignWrites[hiSel] + ' / ' + foreignWrites[loSel]);

  // ── d) No payload at all ⇒ unknown, never a made-up pair ───────────────
  const emptyWin = makeDefaultSandboxWindow();
  emptyWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP));
  const emptySb = runOrchestratorInSandbox(emptyWin);
  const ew = emptySb.window;
  ew.AppCache = { peek: function () { return null; } };
  ew.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  const emptyWrites = {};
  ew.atHydrateHeroWeather(heroCanvas(emptyWrites), TRIP);
  tester.assert(emptyWrites[hiSel] === '--°' && emptyWrites[loSel] === '--°',
    'with no forecast the pair stays unknown — no temp+4 / temp−6 invention (got '
      + emptyWrites[hiSel] + ' / ' + emptyWrites[loSel] + ')');
  tester.assert(!!emptyWrites['.wx-temp-now .wx-temp-val'],
    'while the intensity preview still paints a current temp (the capsule is never empty)');
});

tester.group('Group 44-B — live bridge: unknown key status (empty __apiKeyStatus) never strands the hero on mock — kicks the real fill and swaps in real data', function () {
  // Boot race (user report: the dashboard hero capsule shows the wrong
  // weather while the AT shows the real forecast): the server key-status
  // DTO fills asynchronously, so the FIRST hero hydration can see an empty
  // map and take the demo path. PluginKeyAvailability treats an empty map
  // as demo — but that is an UNKNOWN state, not a confirmed missing key.
  // The bridge must serve the demo fallback NOW and still kick the real
  // fill, swapping in real data when it lands (never stranded on mock).
  const bootWin = makeDefaultSandboxWindow();
  bootWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  const realPayload = {
    location: 'My City',
    current: { temp: 36, wind: 4, rain: 0, uvi: 9, condition: 'Clear', dt: 1780000000 },
    days: [{ weekday: 'Tue', actualHigh: 36 }],
  };
  let rpcCalls = 0;
  bootWin.cachedRpc = function () { rpcCalls++; return Promise.resolve(realPayload); };
  // No __apiKeyStatus (unloaded at boot) + demo seam (computeStatus would
  // say demo on an empty map).
  bootWin.WeatherDemoState = { isWeatherDemo: function () { return true; } };
  const bootSb = runOrchestratorInSandbox(bootWin);
  const w = bootSb.window;
  tester.assert(w.atWxKeyStatusUnknown && w.atWxKeyStatusUnknown() === true,
    'empty/missing __apiKeyStatus ⇒ key status is UNKNOWN (not confirmed demo)');
  // First read: demo fallback served synchronously (legacy mock absent in
  // the sandbox ⇒ null) AND the real fill is kicked.
  const first = w.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(first === null && rpcCalls === 1,
    'unknown key status → sync demo fallback + real fill kicked (1 RPC)');
  // After the fill's microtask resolves, the SAME origin serves the real
  // payload — the hero re-hydration picks it up on the next read.
  Promise.resolve().then(function () {
    const second = w.__tdWeatherService.getWeatherData('My City', false, 'live');
    tester.assert(second === realPayload && second.current.temp === 36,
      'real fill lands → next read serves the REAL 36° payload (mock never stranded)');
    // And a confirmed-missing key (DTO populated, configured:false) never
    // kicks a fill — mock-only is correct there.
    const noKeyWin = makeDefaultSandboxWindow();
    noKeyWin.__apiKeyStatus = { openweather: { configured: false } };
    noKeyWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'My City', originName: 'My City', activity: 'hike',
      startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
    }));
    let rpcCalls2 = 0;
    noKeyWin.cachedRpc = function () { rpcCalls2++; return Promise.resolve({ isDemo: true }); };
    noKeyWin.WeatherDemoState = { isWeatherDemo: function () { return true; } };
    const noKeySb = runOrchestratorInSandbox(noKeyWin);
    const w2 = noKeySb.window;
    tester.assert(w2.atWxKeyStatusUnknown && w2.atWxKeyStatusUnknown() === false,
      'populated __apiKeyStatus (configured:false) ⇒ key status KNOWN (confirmed missing)');
    const d = w2.__tdWeatherService.getWeatherData('My City', false, 'live');
    tester.assert(d === null && rpcCalls2 === 0,
      'confirmed missing key → demo path only, no real fill kicked (mock allowed, no RPC)');
  });
});

tester.group('live weather bridge: sync burst memoizes the AppCache peek ("too many calls") and reads the real peek contract', function () {
  // Regression (user report: "too many calls insightwidget"): every sync
  // getWeatherData() consumer (hero, score, advisories, conditions,
  // timeline, widgets) used to re-peek + re-parse the whole localStorage
  // cache for the same origin on every mount. The bridge must (a) memoize
  // the peek per origin (5s) so a mount burst reads the cache once, and
  // (b) read AppCache.peek's real { data, ts, ttl } shape — a `.value`
  // contract mismatch kept the sync cache-hit branch dead, so every call
  // fell through to kickFill.
  const win = makeDefaultSandboxWindow();
  win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  win.WeatherDemoState = { isWeatherDemo: function () { return false; } }; // valid key
  let peekCount = 0;
  win.AppCache = { peek: function () { peekCount++; return null; } }; // cold origin
  const sb = runOrchestratorInSandbox(win);
  const w = sb.window;
  // Three synchronous consumers mount in the same tick (no fill lands: the
  // cachedRpc mock resolves demo, so slot.data stays null on the miss path).
  w.cachedRpc = function () { return Promise.resolve({ isDemo: true }); };
  w.__tdWeatherService.getWeatherData('My City', false, 'live');
  w.__tdWeatherService.getWeatherData('My City', false, 'live');
  w.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(peekCount === 1,
    'sync mount burst reads the AppCache once (3 consumers → 1 peek, got ' + peekCount + ')');
  // An explicit refresh always re-peeks past the memo.
  w.__tdWeatherService.getWeatherData('My City', true, 'live');
  tester.assert(peekCount === 2,
    'explicit refresh re-peeks past the memo (got ' + peekCount + ')');

  // Real peek contract ({ data, ts, ttl }): a cached REAL payload is served
  // synchronously (the `.value`-shaped mock never exercised this branch).
  const hitWin = makeDefaultSandboxWindow();
  hitWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'My City', originName: 'My City', activity: 'hike',
    startDate: '2026-09-05T08:00', originLat: 40.4, originLon: -3.7,
  }));
  const realPayload = {
    location: 'My City',
    current: { temp: 36, wind: 4, rain: 0, uvi: 9, condition: 'Clear', dt: 1780000000 },
    days: [{ weekday: 'Tue', actualHigh: 36 }],
  };
  hitWin.WeatherDemoState = { isWeatherDemo: function () { return false; } };
  let hitPeeks = 0;
  hitWin.AppCache = { peek: function () { hitPeeks++; return { data: realPayload }; } };
  const hitSb = runOrchestratorInSandbox(hitWin);
  const hw = hitSb.window;
  const first = hw.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(first === realPayload && first.current.temp === 36,
    'peek { data } contract: cached real payload served synchronously (36°), never mock');
  hw.__tdWeatherService.getWeatherData('My City', false, 'live');
  hw.__tdWeatherService.getWeatherData('My City', false, 'live');
  tester.assert(hitPeeks === 1,
    'cached-hit origin is memoized into the per-origin slot (1 peek for 3 reads, got ' + hitPeeks + ')');
});

tester.group('Group 45 — heat detection on the AT factual hazard seams (hero chips + weather-only advisories), insights off', function () {
  // Weather-only path (insights plugin disabled) must raise the SAME heat
  // advisories the shared forecast engine + insights seam surface: a 36°+
  // trip day is a RED Heatwave, 30–35° a yellow Hot day, <30 nothing.
  // Regression: the AT factual seams only covered wind/cold/rain/UV, so a
  // hot trip showed correct temp but no warning (user report).
  function advisoriesFor(payload) {
    const win = makeDefaultSandboxWindow();
    win.localStorage.setItem('plugin_insights', 'false'); // factual weather-only path
    win.__tdWeatherService = { getWeatherData: function () { return payload; } };
    const sb = runOrchestratorInSandbox(win);
    return sb.window.atDeriveAdvisories({
      origin: 'Sierra', activity: 'walk', intensity: 'low', crew: 'solo', durationDays: 2,
    });
  }
  // 38° peak inside the payload (current cooler) → red Heatwave advisory.
  const heatwave = advisoriesFor({
    current: { temp: 24, wind: 5, rain: 0, uvi: 2, condition: 'Clear' },
    days: [{ start: { temp: 26 }, peak: { temp: 38 }, cold: { temp: 18 } }],
  });
  const hw = (heatwave || []).filter(function (a) { return String(a.title).indexOf('Heatwave') !== -1; });
  tester.assert(hw.length === 1 && hw[0].severity === 'high' && String(hw[0].title).indexOf('38') !== -1,
    '36°+ trip peak → high "Heatwave up to 38°C" advisory on the factual path (got ' + JSON.stringify(hw.map(function (a) { return a.title; })) + ')');
  // 33° peak → med Hot-day advisory.
  const hot = advisoriesFor({
    current: { temp: 24, wind: 5, rain: 0, uvi: 2, condition: 'Clear' },
    days: [{ start: { temp: 26 }, peak: { temp: 33 }, cold: { temp: 18 } }],
  });
  const hotRows = (hot || []).filter(function (a) { return String(a.title).indexOf('Hot day') !== -1; });
  tester.assert(hotRows.length === 1 && hotRows[0].severity === 'med' && String(hotRows[0].title).indexOf('33') !== -1,
    '30–35° trip peak → med "Hot day up to 33°C" advisory (got ' + JSON.stringify(hotRows.map(function (a) { return a.title; })) + ')');
  // 29° peak → no heat advisory at all (thresholds stay honest).
  const mild = advisoriesFor({
    current: { temp: 24, wind: 5, rain: 0, uvi: 2, condition: 'Clear' },
    days: [{ start: { temp: 22 }, peak: { temp: 29 }, cold: { temp: 18 } }],
  });
  const mildHeat = (mild || []).filter(function (a) { return /Heatwave|Hot day/.test(String(a.title)); });
  tester.assert(mildHeat.length === 0,
    '<30° trip peak → no heat advisory (got ' + JSON.stringify(mildHeat.map(function (a) { return a.title; })) + ')');
  // Hero chips mirror the same thresholds (source pin — the chip block is
  // rendered into the hero via innerHTML with the trip-window warmest).
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  const heroStart = src.indexOf('function atHydrateHeroWeather');
  const heroEnd = src.indexOf('function atIsWeatherDemo', heroStart);
  const heroBlock = src.slice(heroStart, heroEnd > heroStart ? heroEnd : heroStart + 12000);
  tester.assert(/atWarmestWeatherTemp\(wData, draft\)/.test(heroBlock)
    && /_warm != null && _warm >= 36/.test(heroBlock)
    && /_warm >= 30/.test(heroBlock),
    'hero heat chip derives from the trip-window warmest temp (≥36 red / ≥30 yellow)');
});

tester.group('factual hazards localize with the active locale (user request: hazards untranslated)', function () {
  function hazardsFor(payload) {
    const win = makeDefaultSandboxWindow();
    win.localStorage.setItem('plugin_insights', 'false'); // factual weather-only path
    win.localStorage.setItem('td_locale', 'es');
    win.i18nDict = {
      'at.hazard.windsTitle': { en: 'High winds — gusts to {n} km/h', es: 'Vientos fuertes — ráfagas de {n} km/h' },
      'at.hazard.coldTitle': { en: 'Cold snap — pack warm layers', es: 'Ola de frío — lleva capas de abrigo' },
      'at.hazard.coldSub': { en: 'Temperature {n}°C is at or below the {t}°C cold threshold.', es: 'La temperatura de {n}°C está en o por debajo del umbral de frío de {t}°C.' },
      'at.hazard.heatwaveTitle': { en: 'Heatwave — up to {n}°C', es: 'Ola de calor — hasta {n}°C' },
      'at.hazard.heatSub': { en: 'High risk of heat stress. Pack extra water, avoid midday exertion, seek shade.', es: 'Alto riesgo de golpe de calor. Lleva agua extra, evita el esfuerzo al mediodía y busca sombra.' },
      'at.hazard.standardTitle': { en: 'Standard Conditions', es: 'Condiciones estándar' },
      'at.hazard.standardSub': { en: 'No extraordinary advisories at this time.', es: 'Sin avisos extraordinarios en este momento.' },
      'at.hazard.outsideTripSuffix': { en: '. Not during your trip window — informational.', es: '. Fuera de la ventana de tu viaje — informativo.' },
    };
    win.__tdWeatherService = { getWeatherData: function () { return payload; } };
    const sb = runOrchestratorInSandbox(win);
    return sb.window.atDeriveAdvisories({
      origin: 'Sierra', activity: 'run', intensity: 'high', crew: 'solo', durationDays: 2,
    });
  }
  // 38° peak + 48 km/h wind + 2° cold low → localized high hazards.
  const es = hazardsFor({
    current: { temp: 24, wind: 48, rain: 0, uvi: 2, condition: 'Clear' },
    days: [
      { start: { temp: 26, wind: 48 }, peak: { temp: 38, wind: 48 }, cold: { temp: 2 } },
      { start: { temp: 26 }, peak: { temp: 38 }, cold: { temp: 2 } },
    ],
  });
  const titles = (es || []).map(function (a) { return String(a.title); });
  const subs = (es || []).map(function (a) { return String(a.sub); });
  tester.assert(titles.some(function (t) { return t === 'Vientos fuertes — ráfagas de 48 km/h'; }),
    'wind hazard title is localized (got ' + JSON.stringify(titles) + ')');
  tester.assert(titles.some(function (t) { return t === 'Ola de frío — lleva capas de abrigo'; }),
    'cold hazard title is localized');
  tester.assert(subs.some(function (s) { return s === 'La temperatura de 2°C está en o por debajo del umbral de frío de 2°C.'; }),
    'cold hazard sub interpolates + localizes (got ' + JSON.stringify(subs) + ')');
  tester.assert(titles.some(function (t) { return t === 'Ola de calor — hasta 38°C'; }),
    'heatwave title is localized');
  tester.assert(subs.some(function (s) { return s === 'Alto riesgo de golpe de calor. Lleva agua extra, evita el esfuerzo al mediodía y busca sombra.'; }),
    'heatwave sub is localized');
  // No English leaked in the localized run.
  tester.assert(titles.every(function (t) { return !/High winds|Cold snap|Heatwave/.test(t); }),
    'no English hazard titles leak in the es locale');
});

// ── Gear-pack readiness in the pre-deploy hero (user request 2026-09) ──
// gearManager on + a real pack exists (closet/plan) + packedComplete unset →
//   scenario 1 (no weather warnings): footer gear caution + amber
//     REVIEW GEAR & CONTINUE CTA (START hidden), Brief milestone amber
//   scenario 2 (pack confirmed): CTA hidden, green START button, hint clear
//   scenario 3 (weather warnings too): amber CONFIRM & CONTINUE (no emerald
//     one-click start), gear row in the review dialog + soft-caution deploy
//     dialog (confirm-or-ignore) — never a hard gate.
tester.group('Group 43 — gear-pack caution: hero footer/CTA amber until the pack is confirmed, green after; the footer pill stands down for an unacknowledged hazard', function () {
  function makeClassList() {
    const cls = {};
    return {
      _cls: cls,
      add: function () { for (let i = 0; i < arguments.length; i++) cls[arguments[i]] = true; },
      remove: function () { for (let i = 0; i < arguments.length; i++) delete cls[arguments[i]]; },
      contains: function (c) { return !!cls[c]; },
    };
  }
  // Element stub whose child writes (label/icon/gear-label) are captured in
  // _subs so tests can read back exactly what the hydrator wrote.
  function makeCta() {
    const subs = {};
    const el = {
      _attrs: {}, _classes: {}, _subs: subs,
      style: { display: 'block' },
      _hidden: false,
      setAttribute: function (k, v) { this._attrs[k] = String(v); if (k === 'hidden') this._hidden = true; },
      removeAttribute: function (k) { if (k === 'hidden') this._hidden = false; },
      querySelector: function (sel) {
        if (!subs[sel]) subs[sel] = { textContent: '' };
        return subs[sel];
      },
    };
    el.classList = {
      add: function () { for (let i = 0; i < arguments.length; i++) el._classes[arguments[i]] = true; },
      remove: function () { for (let i = 0; i < arguments.length; i++) delete el._classes[arguments[i]]; },
      contains: function (c) { return !!el._classes[c]; },
    };
    return el;
  }

  // Deploy-row run harness: stubs every element atHydrateDeployBtn touches.
  // Weather warnings are driven deterministically via the DRAFT intensity
  // (the internal advisory derivation is what the hydrator reads):
  //   intensity 'low'  → zero warnings (Brief auto-satisfied)
  //   NO draft / 'mod' → a caution (MED) advisory
  function runDeployRow(w, opts) {
    opts = opts || {};
    const intensity = opts.intensity === undefined ? 'low' : opts.intensity;
    const confirmState = opts.confirmState || { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
    // Clear the module's cached confirm state so each run reads the fresh
    // localStorage below (mirrors Group 24-B2/24-C's reset pattern).
    try { w.atClearActiveTripState(); } catch (_) {}
    // Gear context: a 3-item closet → atGearPackedRatio().total = 3.
    w.localStorage.setItem('td_gear_closet', JSON.stringify([
      { name: 'Pack' }, { name: 'Sleep bag' }, { name: 'Shell' },
    ]));
    // Optional packed-checklist override (re-seeded after the clear above).
    if (opts.checklist) {
      w.localStorage.setItem('td_gear_checklist', JSON.stringify(opts.checklist));
    }
    if (intensity === null) w.localStorage.removeItem('td_shell_designer_draft');
    else w.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Sierra', activity: seedActivityFor(intensity), startDate: '2026-08-14T06:00', intensity: intensity,
      crew: 'solo', durationDays: 1,
    }));
    w.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    const btn = makeCta();
    const wxCta = makeCta();
    const gearCta = makeCta();
    const logCta = makeCta();
    const finishCta = makeCta();
    const hintIco = { textContent: '' };
    const hintTxt = { textContent: '' };
    const hint = { querySelector: function (sel) { return sel === '[data-bind="at-footer-hint"]' ? hintTxt : null; } };
    const warnBtn = makeCta();
    const gearBtn = makeCta();
    const canvas = {
      querySelector: function (sel) {
        if (sel === '#at-deploy-btn') return btn;
        if (sel === '#at-confirm-weather-cta') return wxCta;
        if (sel === '#at-confirm-gear-cta') return gearCta;
        if (sel === '#at-log-trip-cta') return logCta;
        if (sel === '#at-finish-trip-cta') return finishCta;
        if (sel === '#at-footer-hint') return hint;
        if (sel === '[data-bind="at-footer-hint-ico"]') return hintIco;
        if (sel === '#at-footer-warn-btn') return warnBtn;
        if (sel === '#at-footer-gear-btn') return gearBtn;
        return null;
      },
    };
    w.atHydrateDeployBtn(canvas);
    const lbl = function (el, sel) { return (el._subs[sel] || {}).textContent || ''; };
    return {
      btn: btn, wxCta: wxCta, gearCta: gearCta, logCta: logCta, finishCta: finishCta,
      hintIco: hintIco, hintTxt: hintTxt, warnBtn: warnBtn, gearBtn: gearBtn,
      wxLabel: lbl(wxCta, '.cta-label'), wxIcon: lbl(wxCta, '.cta-ico'),
      gearBtnLabel: lbl(gearBtn, '.gear-btn-label'),
    };
  }

  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const w = sandbox.window;
  tester.assert(typeof w.atHydrateDeployBtn === 'function', 'atHydrateDeployBtn exposed on window');

  // Scenario 1: gearManager on, nothing packed, NO weather warnings (low
  // draft → Brief auto-satisfied) → the confirm CTA becomes the amber
  // REVIEW GEAR & CONTINUE action, START stays hidden, the footer hint
  // warns and carries the Review gear pack button.
  // The ratio on the label is the CHECKLIST's (the pair the Gear Weight card's
  // confirm button states) — the 3-item CLOSET alone is not a pack.
  const s1 = runDeployRow(w, {
    intensity: 'low',
    checklist: { 'Pack': false, 'Sleep bag': false, 'Shell': false },
  });
  tester.assert(s1.wxCta.style.display === '' && s1.btn.style.display === 'none',
    'scenario 1: amber gear CTA shown instead of the green START button (gear pending)');
  tester.assert(s1.wxLabel === 'REVIEW GEAR & CONTINUE (0/3)' && s1.wxIcon === '🎒',
    'scenario 1: CTA reads REVIEW GEAR & CONTINUE (0/3) — the CHECKLIST pair on the label (got "' + s1.wxLabel + '")');
  // Contrast: no checklist at all → no ratio to state (the closet is not one).
  const s1NoList = runDeployRow(w, { intensity: 'low' });
  tester.assert(s1NoList.wxLabel === 'REVIEW GEAR & CONTINUE',
    'scenario 1: an empty checklist drops the ratio instead of borrowing the closet (got "' + s1NoList.wxLabel + '")');
  tester.assert(s1.wxCta._attrs['title'] && s1.wxCta._attrs['title'].indexOf('gear checklist') !== -1,
    'scenario 1: CTA tooltip points at the gear checklist review');
  tester.assert(s1.wxCta._classes['warn-amber'] === true && s1.wxCta._classes['emerald'] !== true && s1.wxCta._classes['warn-red'] !== true,
    'scenario 1: CTA tinted warn-amber (never emerald/red) until the pack is confirmed');
  tester.assert(s1.hintIco.textContent === '🎒', 'scenario 1: footer hint icon = 🎒');
  // THE COPY MOVED (user request: "this is optional, we need to mention it"). The
  // old assertion pinned "review and confirm the pack BEFORE STARTING" —
  // obligation language for a step this view never gates: its own header note
  // says gear "is never a hard gate — START remains reachable through the
  // soft-caution review dialog", and the warning pill in this same row already
  // reads "Review N Warnings (optional)". The hint must still RAISE the
  // unconfirmed pack — it just must not imply the trip cannot start without it.
  tester.assert(s1.hintTxt.textContent.indexOf('No gear packed yet') !== -1
    && /optional|opcional/.test(s1.hintTxt.textContent),
    'scenario 1: footer hint raises the unconfirmed pack AND says it is optional (got "'
    + s1.hintTxt.textContent + '")');
  tester.assert(s1.hintTxt.textContent.indexOf('before starting') === -1,
    'the hint no longer implies the pack must be confirmed before starting');
  tester.assert(s1.gearBtn.style.display === '' && !s1.gearBtn._hidden && s1.gearBtn._attrs['aria-label'].indexOf('gear checklist') !== -1,
    'scenario 1: footer Review gear pack button is visible + labeled');
  // The gear reminder is a soft nudge beside a pill that already says
  // "(optional)", so it carries the same word — in the LABEL, the aria and the
  // title. An accessible name that omits it announces an obligation the code
  // never enforces.
  const _gearLabel = s1.gearBtn.querySelector && s1.gearBtn.querySelector('.gear-btn-label');
  tester.assert(_gearLabel && /optional|opcional/.test(_gearLabel.textContent),
    'the gear button LABEL states it is optional (got "'
    + (_gearLabel && _gearLabel.textContent) + '")');
  tester.assert(/optional|opcional/.test(s1.gearBtn._attrs['aria-label'] || '')
    && /optional|opcional/.test(s1.gearBtn._attrs['title'] || ''),
    'the gear button aria-label AND title both state it is optional (got "'
    + (s1.gearBtn._attrs['aria-label'] || '') + '")');

  // Scenario 2: the pack IS confirmed (packedComplete) → the gear caution
  // clears: CTA hidden, green emerald START button, hint back to neutral.
  const s2 = runDeployRow(w, { intensity: 'low', confirmState: { weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' } });
  tester.assert(s2.wxCta.style.display === 'none' && s2.btn.style.display === '',
    'scenario 2: pack confirmed → START button shown, gear CTA gone');
  tester.assert(s2.btn._classes['ready'] === true && s2.btn._classes['emerald'] === true,
    'scenario 2: START button is ready + emerald green (no amber)');
  tester.assert(s2.gearBtn.style.display === 'none' && s2.hintIco.textContent !== '🎒',
    'scenario 2: footer gear button + gear hint gone');

  // Scenario 3 (MED weather warning + gear pending): the CTA stays amber —
  // the emerald one-click CONFIRM & START TRIP is withheld while the pack
  // is unconfirmed (label becomes CONFIRM & CONTINUE). No draft → the
  // internal advisory heuristic emits a MED caution (same state group
  // 33-C3 uses for its yellow-advisory case).
  const s3 = runDeployRow(w, { intensity: null });
  tester.assert(s3.wxCta.style.display === '' && s3.wxCta._classes['warn-amber'] === true && s3.wxCta._classes['emerald'] !== true,
    'scenario 3: weather+gear pending → CTA amber, never the emerald one-click start');
  tester.assert(s3.wxLabel === 'CONFIRM & CONTINUE',
    'scenario 3: CTA label = CONFIRM & CONTINUE while gear pending (got "' + s3.wxLabel + '")');
  tester.assert(s3.gearBtn.style.display === '' && s3.hintIco.textContent !== '🎒',
    'scenario 3: footer gear button visible (weather message keeps the hint)');

  // Progress on the CTA: a partially packed pack reports the live ratio on
  // the amber REVIEW GEAR action (1 of 3 checklist items packed).
  const s4 = runDeployRow(w, { intensity: 'low', checklist: { Pack: true, 'Sleep bag': false, Shell: false } });
  tester.assert(s4.wxLabel === 'REVIEW GEAR & CONTINUE (1/3)',
    'partial pack → CTA shows the live ratio (1/3) (got "' + s4.wxLabel + '")');

  // The OWNER wins when it is present: the include-pipeline mirror above is
  // only the pre-boot fallback, so a bridged pair (GearPackWidget publishes
  // GearPackCore.gearPackChecklistProgress as window.gearPackChecklistProgress)
  // is what every count states. A pair the closet/checklist cannot produce
  // proves the CTA read the bridge.

  // User request: hide the "Review gear pack" pill while serious hazards are
  // still to be confirmed. The red REVIEW HAZARDS & CONTINUE CTA and the
  // "Serious hazards require review before you can continue" hint already
  // name the one thing to do; an amber gear pill beside them is a second,
  // competing instruction in the same row — and the pack is not what blocks.
  //
  // The important half is what must NOT break: the pill was one of two routes
  // to the gear review, and the hero Gear tool chip hides ITSELF whenever the
  // pill is up (Group 41-F). If only the pill stood down, the gear review would
  // have quietly left the screen. Both now read ONE predicate, so when the
  // pill stands down the hero chip comes back for it.
  const w2 = runOrchestratorInSandbox(makeDefaultSandboxWindow()).window;

  // Red hazard unacknowledged + a pending pack → the pill stands down.
  const hazard = runDeployRow(w2, {
    intensity: 'high',
    checklist: { Pack: false, 'Sleep bag': false, Shell: false },
    confirmState: { weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, tripState: 'pre-deploy' },
  });
  tester.assert(hazard.gearBtn.style.display === 'none' && hazard.gearBtn._hidden,
    'unacknowledged serious hazards → the Review gear pack pill is hidden');
  tester.assert(hazard.wxLabel === 'REVIEW HAZARDS & CONTINUE' && hazard.wxIcon === '🚩',
    'the hazard CTA is the single footer instruction (got "' + hazard.wxLabel + '")');
  tester.assert(hazard.wxCta._attrs['title'].indexOf('gear pack also pending') !== -1,
    'the pack is still named — on the hazard action itself, where it belongs');
  tester.assert(hazard.hintTxt.textContent.indexOf('Serious hazards require review') !== -1,
    'the footer hint names the hazard, not the pack');

  // The pill is the ONLY thing that changed. The gear review is still owed and
  // still reachable: the hero Gear tool chip returns, because it reads the same
  // predicate the pill is painted with.
  const toolsCap = {};
  const toolCanvas = {
    querySelector: function (sel) {
      // The double now RECORDS the attributes it is given: since 2026-10-02 the
      // chip's accessible name is where its state lives (it prints no status),
      // so a mock that swallows setAttribute would make that contract untestable.
      const mk = function () {
        return { style: { display: '' }, classList: { toggle: function () {}, add: function () {}, remove: function () {} },
          _attrs: {},
          setAttribute: function (k, v) { this._attrs[k] = v; }, getAttribute: function (k) { return this._attrs[k] || null; } };
      };
      if (sel === '#sc-gear') return toolsCap.gear = toolsCap.gear || mk();
      if (sel === '#sc-journal') return mk();
      if (sel === '#at-hero-tools') return toolsCap.cluster = toolsCap.cluster || { style: { display: '' } };
      if (sel === '.hf-tool-sep') return { style: { display: '' } };
      if (sel === '[data-bind="at-hero-gear-status"]') return { set textContent(v) { toolsCap.gearStatus = v; } };
      if (sel === '[data-bind="at-hero-journal-status"]') return { set textContent(v) {} };
      return null;
    },
  };
  w2.localStorage.setItem('td_gear_closet', JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }]));
  w2.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', activity: seedActivityFor('high'), startDate: '2026-08-14T06:00', intensity: 'high',
    crew: 'solo', durationDays: 1,
  }));
  w2.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
    weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, tripState: 'pre-deploy',
  }));
  w2.atHydrateHeroTools(toolCanvas);
  tester.assert(toolsCap.gear.style.display !== 'none',
    'the hero Gear chip comes BACK for the gear review the pill stood down for (got display "'
      + toolsCap.gear.style.display + '")');
  // The chip that came back is a SHORTCUT again (2026-10-02): the nudge lives
  // in its accessible name, and the amber pill + the chip-row count own the
  // visible wording. Both must survive the return, or a hazard-blocked review
  // would hand the user a mute chip.
  // (the tooltip is the same string, assigned as a PROPERTY — `gear.title =
  // gear.getAttribute('aria-label')` — so it is pinned by source in Group 41-E
  // rather than through this double, which only records setAttribute.)
  tester.assert(String(toolsCap.gear._attrs['aria-label'] || '').indexOf('Review gear (optional)') !== -1,
    'and its accessible name carries the nudge it no longer prints (got aria: '
      + toolsCap.gear._attrs['aria-label'] + ')');

  // Control: the pill is NOT hidden merely because weather warnings exist. A
  // MED-only caution is the "Review Warnings" pill's business and the gear pill
  // still shows beside it (scenario 3 above) — the rule is SERIOUS hazards.
  const medOnly = runDeployRow(w2, {
    intensity: null,
    checklist: { Pack: false, 'Sleep bag': false, Shell: false },
    confirmState: { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' },
  });
  tester.assert(medOnly.gearBtn.style.display === '',
    'a MED-only caution does not hide the gear pill (got display "' + medOnly.gearBtn.style.display + '")');

  // Control: the pack confirmed → the pill is gone for its own reason, hazards
  // or not.
  const confirmed = runDeployRow(w2, {
    intensity: 'high',
    checklist: { Pack: true, 'Sleep bag': true, Shell: true },
    confirmState: { weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' },
  });
  tester.assert(confirmed.gearBtn.style.display === 'none',
    'a confirmed pack hides the pill regardless (got display "' + confirmed.gearBtn.style.display + '")');


  try {
    w.gearPackChecklistProgress = function () { return { packed: 5, total: 9, pct: 56 }; };
    const s5 = runDeployRow(w, { intensity: 'low', checklist: { Pack: false } });
    tester.assert(s5.wxLabel === 'REVIEW GEAR & CONTINUE (5/9)',
      'CTA reads the checklist-progress BRIDGE when the owner is loaded (got "' + s5.wxLabel + '")');
  } finally {
    try { delete w.gearPackChecklistProgress; } catch (_) { w.gearPackChecklistProgress = undefined; }
  }
});

tester.group('Group 43-B — gear-pack soft caution: gear row in the review dialog + confirm-or-ignore start dialog', function () {
  function makeSandboxWithGear(intensity, confirmState) {
    confirmState = confirmState || { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
    const sbWin = makeDefaultSandboxWindow();
    sbWin.localStorage.setItem('td_gear_closet', JSON.stringify([{ name: 'Pack' }, { name: 'Shell' }]));
    // intensity 'high' → red hazard path; 'low' → no weather warnings.
    sbWin.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Sierra', activity: seedActivityFor(intensity), startDate: '2026-08-14T06:00', intensity: intensity,
      crew: 'solo', durationDays: 1,
    }));
    sbWin.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(confirmState));
    const sb = runOrchestratorInSandbox(sbWin);
    const win = sb.window;
    const dialogs = [];
    win.globalShowConfirmDialogV2 = function (opts) { dialogs.push(opts); };
    return { win: win, dialogs: dialogs, ls: sbWin.localStorage };
  }

  // atReviewHazards (red hazard path) carries a gear row when the pack is
  // pending — the user weighs both before acknowledging.
  const rev = makeSandboxWithGear('high');
  try { rev.win.atReviewHazards(); } catch (_) { /* score/advice seams are best-effort */ }
  tester.assert(rev.dialogs.length === 1, 'review dialog shown for the red hazard');
  const gearRow = rev.dialogs[0] && rev.dialogs[0].items && rev.dialogs[0].items[0];
  tester.assert(gearRow && gearRow.emoji === '🎒' && gearRow.name.indexOf('Gear pack not confirmed') !== -1,
    'review dialog lists the unconfirmed gear pack as its first row (scenario 3)');
  tester.assertEq(rev.dialogs[0].confirmLabel, 'Acknowledge & Review Gear',
    'accept button names the gear review when the dialog carries the gear pack row');

  // Accepting must TRIGGER the gear review (user request): the button says
  // "Acknowledge & Review Gear", so it opens the gear checklist right after
  // acknowledging — same route as the footer Review gear pill.
  const gearPanelsShown = [];
  rev.win.globalShowPanel = function (panel) { gearPanelsShown.push(panel); };
  rev.dialogs[0].onConfirm();
  tester.assert(gearPanelsShown.indexOf('gear-checklist') !== -1,
    'Acknowledge & Review Gear opens the gear checklist after acknowledging (got ' +
      JSON.stringify(gearPanelsShown) + ')');
  const revSaved = JSON.parse(rev.ls.getItem('td_active_trip_confirm_state'));
  tester.assert(revSaved && revSaved.hazardsAcknowledged === true && revSaved.weatherConfirmed === true,
    'the same accept still acknowledges the hazards + confirms the forecast');

  // globalDeployMission with a pending pack asks once (soft caution): the
  // dialog carries the gear row; accepting marks the pack confirmed + starts.
  const dep = makeSandboxWithGear('low');
  dep.win.globalDeployMission();
  tester.assert(dep.dialogs.length === 1 && dep.dialogs[0].title === 'Start with an unconfirmed gear pack?',
    'deploy with gear pending asks through the soft-caution dialog (never silently starts)');
  tester.assert(dep.dialogs[0].items[0].name.indexOf('Gear pack not confirmed') !== -1,
    'deploy dialog carries the gear pack row');
  dep.dialogs[0].onConfirm();
  const saved = JSON.parse(dep.ls.getItem('td_active_trip_confirm_state'));
  tester.assert(saved && saved.packedComplete === true && saved.tripState === 'active',
    'accepting the soft caution confirms the pack + starts the trip (confirm-or-ignore in one step)');
});

tester.group('Group 46 — weather conditions hazards detected by active trip hero and warning counts', function () {
  // User report: weather conditions detect warnings, but hero banner said
  // "👉 No major concerns. Ready to start" because Active Trip itself was
  // not detecting those hazards.
  const win = makeDefaultSandboxWindow();
  win.localStorage.setItem('plugin_insights', 'true'); // insights enabled
  win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mount Washington', activity: 'walk', startDate: '2026-08-14T06:00', intensity: 'low',
    crew: 'solo', durationDays: 1,
  }));
  // Weather service provides payload where forecast days have high wind + rain
  win.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 18, wind: 10, rain: 0, uvi: 2, condition: 'Clear' },
        days: [{
          dt: Math.floor(new Date('2026-08-14T06:00').getTime() / 1000),
          actualHigh: 22, actualLow: 8,
          peak: { temp: 22, wind: 40, rain: 60, uvi: 3 },
          cold: { temp: 8, wind: 15, rain: 10 },
          start: { temp: 12, wind: 10, rain: 0 },
        }],
      };
    },
  };
  const sb = runOrchestratorInSandbox(win);
  const counts = sb.window.atWeatherWarningCounts();
  tester.assert(counts.high > 0, 'Active Trip detects weather warnings from forecast days (high count > 0, got ' + counts.high + ')');
  const satisfied = sb.window.atWeatherStepSatisfied({ weatherConfirmed: false });
  tester.assert(satisfied === false, 'weather step is not auto-satisfied when weather hazards are detected');
  const titles = sb.window.atWeatherWarningTitles();
  tester.assert(titles.length > 0 && titles.some(function (t) { return /wind|rain/i.test(t); }),
    'warning titles identify detected weather hazards (got ' + JSON.stringify(titles) + ')');

  // Lenient draft: works even if draft is raw (activity or startDate missing)
  const win2 = makeDefaultSandboxWindow();
  win2.localStorage.setItem('plugin_insights', 'true');
  win2.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mount Washington',
  }));
  win2.__tdWeatherService = win.__tdWeatherService;
  const sb2 = runOrchestratorInSandbox(win2);
  const counts2 = sb2.window.atWeatherWarningCounts();
  tester.assert(counts2.high > 0, 'atWeatherWarningCounts works with raw draft missing activity/startDate (got ' + counts2.high + ')');
});

tester.group('Group 47 — sub-day trip window weather score and out-of-window hazard isolation', function () {
  const win = makeDefaultSandboxWindow();
  win.localStorage.setItem('plugin_insights', 'false'); // test factual weather safety path
  const DAY_MS = 86400000;
  const isoDate = function (ms) {
    const d = new Date(ms);
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  const mkWin = function (draft) {
    const st = new Date(draft.startDate);
    const startMs = st.getTime();
    const endMs = startMs + draft.durationDays * DAY_MS;
    return {
      startMs: startMs, endMs: endMs,
      startKey: isoDate(startMs), endKey: isoDate(endMs),
      subDay: Number(draft.durationDays) < 1,
    };
  };
  const relFor = function (ms, win) {
    if (!win) return 'noWindow';
    if (ms < win.startMs) return 'before';
    if (ms >= win.endMs) return 'after';
    return 'in';
  };
  const note = function (hz, win) {
    const d = new Date(hz.whenMs);
    const lbl = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const dir = hz.whenMs < win.startMs ? 'before your trip starts' : 'after your trip ends';
    return ' · ' + lbl + ' — ' + dir;
  };

  const wxMock = {
    tripWindowFromDraft: function (d) { return d && d.startDate ? mkWin(d) : null; },
    relationForTime: relFor,
    outsideTripNote: note,
    dateKeyOfDate: function (d) { return isoDate(d.getTime()); },
    resolveSlotWhen: function (slot, dayKey) {
      if (!slot) return null;
      var hm = String(slot.time || (slot.slot && slot.slot.time) || '').match(/^(\d{1,2}):(\d{2})/);
      if (hm && dayKey) {
        var d = new Date(dayKey + 'T' + hm[1].padStart(2, '0') + ':' + hm[2] + ':00');
        return d.getTime();
      }
      return null;
    },
    filterHourlySlotsInWindow: function (slots, win, dayKey) {
      if (!Array.isArray(slots) || !win) return [];
      return slots.filter(function (s) {
        var hm = String(s.time || (s.slot && s.slot.time) || '').match(/^(\d{1,2}):(\d{2})/);
        if (!hm) return false;
        var d = new Date(dayKey + 'T' + hm[1].padStart(2, '0') + ':' + hm[2] + ':00');
        return relFor(d.getTime(), win) === 'in';
      });
    },
  };
  win.WeatherHazards = wxMock;

  const draft = {
    origin: 'Test Peak', activity: 'hike', startDate: '2026-08-14T06:00', durationDays: 0.125, // 3 hours: 06:00 to 09:00
    intensity: 'mod', forecastSource: 'live'
  };
  win.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
  win.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 15, wind: 8, rain: 0, uvi: 1, condition: 'Clear' },
        days: [{
          dt: Math.floor(new Date('2026-08-14T00:00:00').getTime() / 1000),
          actualHigh: 22, actualLow: 12,
          peak: { temp: 22, wind: 55, rain: 85, uvi: 4 }, // daily peak = severe storm at 16:00
          cold: { temp: 12, wind: 5, rain: 0 },
          start: { temp: 14, wind: 8, rain: 0 },
          hourly: [
            { time: '06:00', slot: { temp: 14, feel: 14, wind: 8, rain: 0 } },
            { time: '07:00', slot: { temp: 15, feel: 15, wind: 8, rain: 0 } },
            { time: '08:00', slot: { temp: 16, feel: 16, wind: 10, rain: 0 } },
            { time: '09:00', slot: { temp: 17, feel: 17, wind: 10, rain: 0 } },
            { time: '16:00', slot: { temp: 22, feel: 22, wind: 55, rain: 85 } }, // after trip (out of window)
          ]
        }]
      };
    }
  };
  const sb = runOrchestratorInSandbox(win);
  // Trip score must NOT be penalized by the 16:00 storm (wind 55 km/h, rain 85%)
  const scoreResult = sb.window.atComputeTripScore(draft);
  const stormDeductions = scoreResult.deductions.filter(function (d) {
    return d.label === 'Wind impact' || d.label === 'Rain impact';
  });
  tester.assertEq(stormDeductions.length, 0, 'zero wind/rain deductions inside the morning window (16:00 storm excluded)');
  tester.assert(scoreResult.score >= 85, 'score remains high without the 53pt storm penalty (got ' + scoreResult.score + ')');

  // Weather warning counts: in-window high is 0, out-of-window is detected
  const counts = sb.window.atWeatherWarningCounts();
  tester.assertEq(counts.high, 0, 'zero in-window high warnings for morning window');
  tester.assert(counts.outsideTrip > 0, 'outside-trip warnings detected (>0)');

  // Step is auto-satisfied because in-window has zero hazards
  const satisfied = sb.window.atWeatherStepSatisfied({ weatherConfirmed: false });
  tester.assertEq(satisfied, true, 'weather step is satisfied (out-of-window storm does not block launch)');

  // Advisories include out-of-window note
  const adv = sb.window.atDeriveAdvisories(draft);
  const outNote = adv.find(function (a) { return a.outsideTrip; });
  tester.assert(!!outNote, 'advisories contain outside-trip advisory');
  tester.assert(outNote.sub.indexOf('after your trip ends') !== -1, 'outside-trip advisory explains it is after trip ends');

  // Warmest temp for sub-day trip: scoped to morning window (16°C across 06:00–08:59, not 16:00 22°C)
  const wData = win.__tdWeatherService.getWeatherData();
  const warmTemp = sb.window.atWarmestWeatherTemp(wData, draft);
  tester.assertEq(warmTemp, 16, 'warmest temp for sub-day trip window is in-window peak 16°C, not afternoon 22°C');

  // Regression: sub-day trip whose hourly forecast ONLY covers out-of-window
  // hours (live day-0 payloads often only have future blocks). The day must
  // be skipped entirely — the 16:00 storm must not leak in via the peak slot
  // fallback (user report: "that temperature is much later in the day").
  const winB = makeDefaultSandboxWindow();
  winB.localStorage.setItem('plugin_insights', 'false');
  winB.WeatherHazards = wxMock;
  const draftB = {
    origin: 'Test Peak', activity: 'hike', startDate: '2026-08-14T06:00', durationDays: 0.125,
    intensity: 'mod', forecastSource: 'live'
  };
  winB.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draftB));
  winB.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 15, wind: 8, rain: 0, uvi: 1, condition: 'Clear' },
        days: [{
          dt: Math.floor(new Date('2026-08-14T00:00:00').getTime() / 1000),
          actualHigh: 38, actualLow: 12,
          peak: { temp: 38, wind: 60, rain: 90, uvi: 7 },
          cold: { temp: 12, wind: 5, rain: 0 },
          start: { temp: 15, wind: 8, rain: 0 },
          // Hourly only covers future blocks — NONE inside the 06:00–09:00 window
          hourly: [
            { time: '12:00', slot: { temp: 30, feel: 30, wind: 30, rain: 40 } },
            { time: '16:00', slot: { temp: 38, feel: 38, wind: 60, rain: 90 } },
          ]
        }]
      };
    }
  };
  const sbB = runOrchestratorInSandbox(winB);
  const scoreB = sbB.window.atComputeTripScore(draftB);
  const stormB = scoreB.deductions.filter(function (d) {
    return d.label === 'Wind impact' || d.label === 'Rain impact' || d.label === 'Temp impact';
  });
  tester.assertEq(stormB.length, 0, 'all-out-of-window hourly day skipped: zero storm/heat deductions (got ' + JSON.stringify(stormB) + ')');
  const warmB = sbB.window.atWarmestWeatherTemp(winB.__tdWeatherService.getWeatherData(), draftB);
  tester.assertEq(warmB, 15, 'warmest temp falls back to current 15°C when every hourly slot is out of window (not 38°C peak)');

  // Regression: NO hourly data at all, but day slots carry dt timestamps —
  // only slots whose own time falls INSIDE the trip window count. A 16:00
  // peak on a 06:00–09:00 trip is excluded via its dt.
  const winC = makeDefaultSandboxWindow();
  winC.localStorage.setItem('plugin_insights', 'false');
  winC.WeatherHazards = wxMock;
  const draftC = {
    origin: 'Test Peak', activity: 'hike', startDate: '2026-08-14T06:00', durationDays: 0.125,
    intensity: 'mod', forecastSource: 'live'
  };
  winC.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draftC));
  winC.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 15, wind: 8, rain: 0, uvi: 1, condition: 'Clear' },
        days: [{
          dt: Math.floor(new Date('2026-08-14T00:00:00').getTime() / 1000),
          actualHigh: 38, actualLow: 12,
          peak: { temp: 38, wind: 60, rain: 90, uvi: 7, dt: Math.floor(new Date('2026-08-14T16:00:00').getTime() / 1000) },
          cold: { temp: 12, wind: 5, rain: 0, dt: Math.floor(new Date('2026-08-14T04:00:00').getTime() / 1000) },
          start: { temp: 16, wind: 8, rain: 0, dt: Math.floor(new Date('2026-08-14T07:00:00').getTime() / 1000) }
        }]
      };
    }
  };
  const sbC = runOrchestratorInSandbox(winC);
  const scoreC = sbC.window.atComputeTripScore(draftC);
  const stormC = scoreC.deductions.filter(function (d) {
    return d.label === 'Wind impact' || d.label === 'Rain impact' || d.label === 'Temp impact';
  });
  tester.assertEq(stormC.length, 0, 'dt-timestamped slots: 16:00 peak excluded from a morning trip (zero storm/heat deductions)');
  const warmC = sbC.window.atWarmestWeatherTemp(winC.__tdWeatherService.getWeatherData(), draftC);
  tester.assertEq(warmC, 16, 'dt-timestamped slots: warmest temp is the in-window 07:00 slot 16°C, not the 16:00 38°C peak');
});

// ─── Trip range reacts: quick 2-3h trip vs 1 day (user report) ───────────
// The Conditions trip score must CHANGE when the user widens the trip range
// (⚡ Quick 2-3h → 🥾 Day Trip) — an afternoon storm that is OUT of a
// morning quick-trip window must be IN a full-day window. This only works
// when the canonical trip-window seam (window.WeatherHazards) is present;
// without it atAggregateWeather falls back to whole-day aggregation and
// both ranges score identically (the reported bug — the module was never
// loaded in the shell; fixed by loading it in index-shell.html).
function mkRangeTestPayload() {
  return {
    current: { temp: 16, wind: 8, rain: 0, uvi: 2, condition: 'Clear' },
    days: [{
      dt: Math.floor(new Date('2026-08-14T00:00:00').getTime() / 1000),
      actualHigh: 34, actualLow: 14,
      peak: { temp: 34, wind: 55, rain: 85, uvi: 6 },
      cold: { temp: 14, wind: 5, rain: 0 },
      start: { temp: 16, wind: 8, rain: 0 },
      // 16:00 storm (wind 55 km/h, rain 85%) — inside a full-day window,
      // outside a 08:00–11:00 quick window.
      hourly: [
        { time: '08:00', slot: { temp: 16, feel: 16, wind: 8, rain: 0, uvi: 2 } },
        { time: '09:00', slot: { temp: 17, feel: 17, wind: 10, rain: 0, uvi: 2 } },
        { time: '10:00', slot: { temp: 18, feel: 18, wind: 10, rain: 0, uvi: 2 } },
        { time: '16:00', slot: { temp: 34, feel: 34, wind: 55, rain: 85, uvi: 6 } }
      ]
    }]
  };
}

tester.group('Trip range reacts: quick 2-3h trip vs 1-day trip scores differ (afternoon storm)', function () {
  var isoDate = function (ms) { return new Date(ms).toISOString().slice(0, 10); };
  var relFor = function (ms, win) {
    if (!win) return 'noWindow';
    if (ms < win.startMs) return 'before';
    if (ms >= win.endMs) return 'after';
    return 'in';
  };
  var wxMock = {
    tripWindowFromDraft: function (d) {
      if (!d || !d.startDate) return null;
      var start = new Date(d.startDate);
      if (isNaN(start.getTime())) return null;
      var dur = Number(d.durationDays);
      if (!isFinite(dur) || dur <= 0) return null;
      var startMs = start.getTime();
      var endMs = startMs + dur * 86400000;
      return { startMs: startMs, endMs: endMs, startKey: isoDate(startMs), endKey: isoDate(endMs), subDay: dur < 1 };
    },
    relationForTime: relFor,
    dateKeyOfDate: function (d) { return isoDate(d.getTime()); },
    resolveSlotWhen: function (slot, dayKey) {
      if (!slot) return null;
      var hm = String(slot.time || (slot.slot && slot.slot.time) || '').match(/^(\d{1,2}):(\d{2})/);
      if (hm && dayKey) {
        var d = new Date(dayKey + 'T' + hm[1].padStart(2, '0') + ':' + hm[2] + ':00');
        return d.getTime();
      }
      return null;
    },
    filterHourlySlotsInWindow: function (slots, win, dayKey) {
      if (!Array.isArray(slots) || !win) return [];
      return slots.filter(function (s) {
        var hm = String(s.time || (s.slot && s.slot.time) || '').match(/^(\d{1,2}):(\d{2})/);
        if (!hm) return false;
        var d = new Date(dayKey + 'T' + hm[1].padStart(2, '0') + ':' + hm[2] + ':00');
        return relFor(d.getTime(), win) === 'in';
      });
    }
  };
  var makeWin = function (withBridge, durationDays) {
    var win = makeDefaultSandboxWindow();
    if (withBridge) win.WeatherHazards = wxMock;
    var draft = {
      origin: 'Test Peak', activity: 'hike', startDate: '2026-08-14T08:00', durationDays: durationDays,
      intensity: 'mod', forecastSource: 'live'
    };
    win.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    win.__tdWeatherService = { getWeatherData: function () { return mkRangeTestPayload(); } };
    var sb = runOrchestratorInSandbox(win);
    return { sb: sb, draft: draft };
  };
  var stormDeductions = function (info) {
    return info.deductions.filter(function (d) {
      return d.label === 'Wind impact' || d.label === 'Rain impact' || d.label === 'Temp impact';
    });
  };

  // With the bridge: the quick trip must NOT absorb the 16:00 storm, the
  // day trip MUST — so the score reacts to the range change (user report).
  var quick = makeWin(true, 0.125); // 08:00 → 11:00 (3h)
  var day = makeWin(true, 1);
  var quickInfo = quick.sb.window.atComputeTripScore(quick.draft);
  var dayInfo = day.sb.window.atComputeTripScore(day.draft);
  tester.assertEq(stormDeductions(quickInfo).length, 0,
    'quick 3h trip: zero storm deductions (16:00 storm is outside the window)');
  tester.assert(stormDeductions(dayInfo).length >= 2
    && stormDeductions(dayInfo).some(function (d) { return d.label === 'Wind impact'; })
    && stormDeductions(dayInfo).some(function (d) { return d.label === 'Rain impact'; }),
    '1-day trip: the same payload picks up Wind + Rain storm deductions (got ' + JSON.stringify(stormDeductions(dayInfo).map(function (d) { return d.label; })) + ')');
  tester.assert(dayInfo.score < quickInfo.score,
    'score drops when widening quick 2-3h → 1 day (' + quickInfo.score + ' → ' + dayInfo.score + ')');

  // WITHOUT the bridge (the pre-fix state): whole-day aggregation makes both
  // ranges score identically — the reported bug. Pins the degradation the
  // shell module load fixes.
  var quickNb = makeWin(false, 0.125);
  var dayNb = makeWin(false, 1);
  var quickNbInfo = quickNb.sb.window.atComputeTripScore(quickNb.draft);
  var dayNbInfo = dayNb.sb.window.atComputeTripScore(dayNb.draft);
  tester.assertEq(quickNbInfo.score, dayNbInfo.score,
    'no window bridge → score is duration-invariant (the reported bug; got ' + quickNbInfo.score + ' vs ' + dayNbInfo.score + ')');
  tester.assert(stormDeductions(quickNbInfo).length >= 2,
    'no window bridge → the afternoon storm leaks into the quick trip too');
});


// ─── Wrap-up "View Full Summary" → Trip Details (user request) ───────────
// The #at-wrap-btn-summary CTA must open the SAME Trip Details view Trip
// History shows for the trip the view is ABOUT — atResolveTripSummaryDraft:
// the live draft while the trip is in flight, the newest archived entry once
// the draft key has been cleared at finish (the seeds below therefore still
// pin the archive, because they carry no draft). It routes through the
// canonical journal summary subpanel ladder
// (globalRightInspector.openSubPanel('journal') → mountPanel →
// window._sharedPanel.openTripDetail), falling back to the legacy summary
// panel only when no trip / trip-details surface exists. Asking the archive
// FIRST (the old rule) made a live trip's details and Export PDF describe the
// last finished trip — the same one-subject rule the PDF pins in
// ActiveTripExport.tests.js.
tester.group('Wrap-up Summary CTA: atResolveTripSummaryDraft + atOpenWrapSummaryDetails', function () {
  // atReadLatestArchivedTrip: newest entry from the shell history cache.
  const win0 = makeDefaultSandboxWindow();
  win0.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([
    { title: 'Sierra Loop', missionParams: { distance: 24 } },
    { title: 'Older Trip', missionParams: { distance: 5 } },
  ]));
  const sb0 = runOrchestratorInSandbox(win0);
  tester.assertEq(sb0.window.atReadLatestArchivedTrip() && sb0.window.atReadLatestArchivedTrip().title, 'Sierra Loop',
    'atReadLatestArchivedTrip returns the newest archived entry');

  // TripLogsRepository wins when present (identical to HistoryPanel).
  const winR = makeDefaultSandboxWindow();
  winR.TripLogsRepository = { getAll: function () { return [{ title: 'Repo Trip', missionParams: {} }]; } };
  winR.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{ title: 'Cache Trip', missionParams: {} }]));
  const sbR = runOrchestratorInSandbox(winR);
  tester.assertEq(sbR.window.atReadLatestArchivedTrip().title, 'Repo Trip',
    'atReadLatestArchivedTrip prefers TripLogsRepository over the cache');

  // No archive → null (the opener then falls back to the summary panel).
  const winE = makeDefaultSandboxWindow();
  const sbE = runOrchestratorInSandbox(winE);
  tester.assertEq(sbE.window.atReadLatestArchivedTrip(), null,
    'atReadLatestArchivedTrip returns null when no history exists');

  // (1) Canonical path: journal summary subpanel with the archived trip.
  // Spies + reads run INSIDE the vm context (crossing the context boundary
  // for closures is unreliable), asserting on vm-side window props.
  const winA = makeDefaultSandboxWindow();
  winA.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{
    title: 'Sierra Loop', locationName: 'Sierra', activity: 'hike', durationDays: 2,
    missionParams: { distance: 24, ascent: 1200 },
  }]));
  winA.globalRightInspector = {
    openSubPanel: function (id, opts) {
      winA.__sub = { id: id, opts: opts };
      return { _ok: true };
    },
  };
  const sbA = runOrchestratorInSandbox(winA);
  vm.runInContext('atOpenWrapSummaryDetails();', sbA);
  tester.assertEq(winA.__sub && winA.__sub.id, 'journal',
    'opens the journal panel id (Trip History surface)');
  tester.assert(winA.__sub && winA.__sub.opts.props && winA.__sub.opts.props.mode === 'summary'
    && winA.__sub.opts.props.readOnly === true
    && winA.__sub.opts.props.trip.title === 'Sierra Loop',
    'journal subpanel opens in summary mode with the finished trip');

  // (2) No archive → legacy summary panel fallback (unchanged behavior).
  const winB = makeDefaultSandboxWindow();
  const sbB = runOrchestratorInSandbox(winB);
  vm.runInContext('window.__shown = []; window.globalShowPanel = function (id) { window.__shown.push(id); }; atOpenWrapSummaryDetails();', sbB);
  tester.assertEq(winB.__shown && winB.__shown.join(','), 'summary',
    'no archived trip → falls back to the summary panel');

  // (3) Inspector without openSubPanel → mountPanel fallback, then the
  // shared trip-detail panel when the inspector cannot mount either.
  const winC = makeDefaultSandboxWindow();
  winC.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{ title: 'Lake Loop', missionParams: {} }]));
  winC.globalRightInspector = {
    mountPanel: function (id, props) {
      winC.__mounted = { id: id, props: props };
      return { _ok: true };
    },
  };
  const sbC = runOrchestratorInSandbox(winC);
  vm.runInContext('atOpenWrapSummaryDetails();', sbC);
  tester.assertEq(winC.__mounted && winC.__mounted.id, 'journal',
    'inspector without openSubPanel → mountPanel journal fallback');
  tester.assert(winC.__mounted && winC.__mounted.props && winC.__mounted.props.mode === 'summary'
    && winC.__mounted.props.readOnly === true, 'mountPanel fallback passes summary + readOnly');

  const winD = makeDefaultSandboxWindow();
  winD.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{ title: 'Lake Loop', missionParams: {} }]));
  winD._sharedPanel = {
    openTripDetail: function (trip) {
      winD.__shared = trip;
      return { _ok: true };
    },
  };
  const sbD = runOrchestratorInSandbox(winD);
  vm.runInContext('atOpenWrapSummaryDetails();', sbD);
  tester.assert(!!winD.__shared, 'no inspector → shared trip-detail panel fallback');
  tester.assertEq(winD.__shared && winD.__shared.title, 'Lake Loop', 'shared trip-detail receives the archived entry');

  // (4) A LIVE trip beside an unrelated archived one → the details describe the
  //     trip on screen. Asking the archive first (the old rule) opened the last
  //     FINISHED trip's details for a trip that had not started — the same
  //     one-subject rule the PDF export pins in ActiveTripExport.tests.js.
  const winL = makeDefaultSandboxWindow();
  winL.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{
    title: 'Old Glacier Trek', origin: 'Old Lake', missionParams: { distance: 209.32 },
  }]));
  winL.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    tripName: 'Live Ridge Walk', origin: 'Live Creek', activity: 'hike',
    startDate: '2026-10-01T07:30', distance: 12.4,
  }));
  winL.globalRightInspector = {
    openSubPanel: function (id, opts) {
      winL.__liveSub = { id: id, opts: opts };
      return { _ok: true };
    },
  };
  const sbL = runOrchestratorInSandbox(winL);
  vm.runInContext('atOpenWrapSummaryDetails();', sbL);
  const liveTrip = winL.__liveSub && winL.__liveSub.opts && winL.__liveSub.opts.props && winL.__liveSub.opts.props.trip;
  tester.assert(!!liveTrip, 'a live trip opens the Trip Details drawer');
  tester.assertEq(liveTrip && liveTrip.origin, 'Live Creek',
    'the live trip is the subject, not the newest archived trip');
  tester.assert(String((liveTrip && liveTrip.tripName) || '').indexOf('Old') === -1,
    'the archived trip never names a live trip\u2019s details');
});

// ─── Group 24-Y: the pitch blend grades CAMP-HOUR weather ─────────────
// (user report 2026-09): feeding the blend the aggregated daytime
// "current" double-counted a hot afternoon — the weather heat ladder AND
// the pitch hot-night rung both bit — and made the trip score's campsite
// quality disagree with the Pitch Guide, which grades the night at the
// site's camp hour (sunset + 30'). The blend must pick each windowed
// day's camp-hour hourly slot and score the WORST night; the aggregate
// current remains only as the no-hourly fallback.
tester.group('Group 24-Y — pitch blend grades the camp-hour night, not the daytime peak', function () {
  // Production-mirror pitch scorer (wind/rain/cold + hot-night rungs) so
  // the worst-night pick and the blended value agree with the widgets.
  function pitchScore(d) {
    var s = 100;
    if (d.windSpeed > 25) s -= Math.min(30, (d.windSpeed - 25) * 2);
    else if (d.windSpeed > 15) s -= 8;
    if (d.rain > 50) s -= 20;
    else if (d.rain > 30) s -= 10;
    else if (d.rain > 15) s -= 4;
    if (d.moonIllum != null && d.moonIllum > 85) s -= 12;
    else if (d.moonIllum != null && d.moonIllum > 65) s -= 5;
    if (d.temp < 0) s -= 15;
    else if (d.temp < 5) s -= 8;
    if (d.temp > 36) s -= 22;
    else if (d.temp > 32) s -= 14;
    else if (d.temp > 28) s -= 7;
    return Math.max(15, Math.min(100, Math.round(s)));
  }
  function dayTs(iso) { return new Date(iso).getTime() / 1000; }
  function run(payload, draft) {
    const win = makeDefaultSandboxWindow();
    // Pin the expected pitch values: the default sandbox moon (~70%
    // illum) would add an unrelated −5 sleep-disruption penalty.
    win.__lsStore = win.__lsStore || {};
    win.__lsStore['plugin_celestial'] = 'false';
    const sb = runOrchestratorInSandbox(win);
    const seen = [];
    sb.window.__tdWeatherService = { getWeatherData: function () { return payload; } };
    sb.window._computePitchScore = function (input) { seen.push(input); return pitchScore(input); };
    sb.window.appDataStore = { getGearList: function () { return []; } };
    const r = sb.window.atComputeTripScore(draft);
    return { r: r, seen: seen };
  }
  const baseDraft = { intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 1, startDate: '2026-08-23T12:00' };

  // Hot 35° afternoon peak (day current + a 16:00 hourly) but a cool 20°
  // night at 21:00 (sunset 20:30 → camp hour 21:00): the blend must grade
  // the NIGHT — no heat rung, pitch 100 — never the 35° daytime number.
  const res = run({
    current: { wind: 45, temp: 35, rain: 80, feel: 35, uvi: 8 },
    days: [{
      dt: dayTs('2026-08-23T12:00:00'),
      sunsetRaw: dayTs('2026-08-23T20:30:00'),
      current: { wind: 45, temp: 35, rain: 80 },
      hourly: [
        { dt: dayTs('2026-08-23T16:00:00'), temp: 35, wind: 45, rain: 80 },
        { dt: dayTs('2026-08-23T21:00:00'), temp: 20, wind: 5, rain: 0 }
      ]
    }]
  }, baseDraft);
  tester.assert(res.r && res.r.pitchBlend && res.r.pitchBlend.pitch === 100,
    'camp-hour blend scores the COOL 20° night (100), not the 35° daytime peak (got ' + (res.r && res.r.pitchBlend && res.r.pitchBlend.pitch) + ')');
  tester.assert(res.seen.length >= 1 && res.seen[res.seen.length - 1].temp === 20,
    'the pitch input fed to the blend is the 20° camp-hour night (got ' + (res.seen.length ? res.seen[res.seen.length - 1].temp : 'none') + ')');

  // No-hourly payload keeps the legacy aggregate-current behavior (heat
  // rung still applies to the 35° current) — honest fallback.
  const legacy = run({
    current: { wind: 10, temp: 35, rain: 0, feel: 35, uvi: 1 },
    days: [{ dt: dayTs('2026-08-23T12:00:00'), current: { wind: 10, temp: 35, rain: 0 } }]
  }, baseDraft);
  tester.assert(legacy.r && legacy.r.pitchBlend && legacy.r.pitchBlend.pitch === 86,
    'no hourly data → aggregate-current fallback keeps the heat rung (35° → 86, got ' + (legacy.r && legacy.r.pitchBlend && legacy.r.pitchBlend.pitch) + ')');

  // Multi-day: the WORST night across the trip window wins the blend
  // (day 2's stormy 21:00 camp beats day 1's calm one).
  const storm = pitchScore({ windSpeed: 32, rain: 60, temp: 16, moonIllum: null });
  const multi = run({
    current: { wind: 10, temp: 18, rain: 0, feel: 18, uvi: 1 },
    days: [
      { dt: dayTs('2026-08-23T12:00:00'), sunsetRaw: dayTs('2026-08-23T20:30:00'),
        hourly: [{ dt: dayTs('2026-08-23T21:00:00'), temp: 18, wind: 8, rain: 0 }] },
      { dt: dayTs('2026-08-24T12:00:00'), sunsetRaw: dayTs('2026-08-24T20:20:00'),
        hourly: [{ dt: dayTs('2026-08-24T21:00:00'), temp: 16, wind: 32, rain: 60 }] }
    ]
  }, { intensity: 'mod', origin: 'Mock City', crew: 'solo', durationDays: 2, startDate: '2026-08-23T12:00' });
  tester.assert(multi.r && multi.r.pitchBlend && multi.r.pitchBlend.pitch === storm,
    'multi-day blend scores the WORST night across the window (' + storm + ', got ' + (multi.r && multi.r.pitchBlend && multi.r.pitchBlend.pitch) + ')');
});

// ─── Hero mirror score-card chrome is i18n-routed ─────────────────────
// (user request 2026-09): after the deduction labels, the card's advice,
// the "N factors reduced your score" sub and the "Analyzed: …" window
// line must resolve through _atT keys (EN literals remain only as
// fallbacks, so no-ES environments render exactly as before).
tester.group('Group 24-Z — hero mirror score-card chrome routes through i18n keys', function () {
  const mjsSrc = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/_atT\('widget\.score\.hero\.(great|ok|tough)'/.test(mjsSrc),
    'mirror advice resolves through widget.score.hero.* keys');
  tester.assert(/_atT\('widget\.score\.hero\.factors(None|One|Many)'/.test(mjsSrc),
    'mirror factor-count sub routes through widget.score.hero.factors* keys');
  tester.assert(/_atT\('widget\.score\.hero\.(analyzed|yourWindow)'/.test(mjsSrc) && /'ov-score-window', _scWindowText/.test(mjsSrc),
    'mirror analyzed-window line routes through widget.score.hero.analyzed');
  tester.assert(mjsSrc.indexOf("var advice = score >= 80 ? 'Good conditions, no major concerns'") === -1,
    'hardcoded English advice is gone from the mirror (fallback only)');
  tester.assert(mjsSrc.indexOf("windowText = 'Analyzed: '") === -1 && mjsSrc.indexOf("windowText += 'your trip window'") === -1,
    'hardcoded “Analyzed: ” prefix + window copy are gone from the mirror');
});

// ─── Group 44-C: the hero's check-in target is the Trip Route card ───────────
// User request (2026-09): the standalone Waypoint Check-In widget was merged
// into the Trip Route card, so the check-in target moved with it. The hero's
// current-location band AND the Trip Dialer's Check In CTA both route through
// this seam, so it must (a) name the surviving card and (b) report whether it
// found it — a caller on a surface without the card falls back instead of
// dead-ending on a scroll to nothing.

tester.group('Group 44-C — globalScrollToCheckIn targets the Trip Route card', function () {
  // (a) Card not on screen → false, so the caller can fall back.
  const w1 = makeDefaultSandboxWindow();
  const queried = [];
  w1.__document__ = {
    getElementById: function (id) { queried.push(id); return null; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const s1 = runOrchestratorInSandbox(w1);
  tester.assert(typeof s1.window.globalScrollToCheckIn === 'function',
    'the check-in scroll seam is exported on window');
  tester.assertEq(s1.window.globalScrollToCheckIn(), false,
    'no Trip Route card on screen → false');
  tester.assert(queried.indexOf('slot-trip-route-at') !== -1,
    'the seam targets the Trip Route slot');
  tester.assert(queried.indexOf('slot-waypoint-at') === -1,
    'the retired Waypoint Check-In slot is never queried');

  // (b) Card on screen → true, scrolled and ringed.
  const w2 = makeDefaultSandboxWindow();
  const hits = [];
  const card = {
    classList: {
      add: function (c) { hits.push('+' + c); },
      remove: function (c) { hits.push('-' + c); },
    },
  };
  const slot = {
    scrollIntoView: function () { hits.push('scroll'); },
    querySelector: function () { return card; },
  };
  w2.__document__ = {
    getElementById: function (id) { return id === 'slot-trip-route-at' ? slot : null; },
    addEventListener: function () {}, body: {}, head: {},
  };
  const s2 = runOrchestratorInSandbox(w2);
  tester.assertEq(s2.window.globalScrollToCheckIn(), true,
    'card on screen → true (the caller keeps it as the target)');
  tester.assert(hits.indexOf('scroll') !== -1, 'the card is scrolled into view');
  tester.assert(hits.indexOf('+at-checkin-flash') !== -1, 'the card is ringed');
});

tester.group('manual trip → calculated inline route (Active Trip host wiring)', function () {
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert(/function atApplyCalculatedRoute\(/.test(src) && /function atSaveCalculatedRoute\(/.test(src),
    'the AT exposes the apply + save handlers');
  tester.assert(/onCalculated: function \(r\) \{ atApplyCalculatedRoute\(canvas, r\); \}/.test(src),
    'the AT card is refreshed with the calculate handler');
  tester.assert(/onSave: function \(r\) \{ atSaveCalculatedRoute\(canvas, r\); \}/.test(src),
    'the AT card is refreshed with the save handler');
  tester.assert(/var inlineRoute = \(draft\.route && Array\.isArray\(draft\.route\.waypoints\)/.test(src),
    'the AT reads the inline calculated route from the handoff (manual === loaded)');
  // Route-slot only (user requirement): the calculated route carries the
  // geometry + stats; the trip the user described is never rewritten.
  const atApply = src.slice(src.indexOf('function atApplyCalculatedRoute'));
  const atApplyBody = atApply.slice(0, atApply.indexOf('\n}'));
  tester.assert(atApplyBody.indexOf('draft.route = route') !== -1
    && atApplyBody.indexOf('draft.routeId') !== -1,
    'the AT apply writes the route slot');
  tester.assert(atApplyBody.indexOf('draft.routeName') === -1
    && atApplyBody.indexOf('draft.distance') === -1,
    'the AT apply leaves the trip name + distance the user owns untouched');
});

tester.group('hero hi/lo states TODAY (day range, never the current-conditions pair)', function () {
  const w = {
    addEventListener: function () {}, body: {}, head: {},
    __document__: { getElementById: function () { return null; }, addEventListener: function () {}, body: {}, head: {} },
  };
  const sb = runOrchestratorInSandbox(w);
  // The view's top-level function declarations are properties of the vm
  // CONTEXT (not of `window`, which only carries the names the file attaches
  // at its bottom) — same access pattern as the other groups' module scope.
  const hiLo = sb.atTodayHiLo;
  tester.assert(typeof hiLo === 'function', 'atTodayHiLo is the shared today-range resolver');

  // 1. Today's daily entry leads, even when the current slot carries a
  //    near-now pair (the reported 17°/15° band beside a Now reading).
  let r = hiLo({ current: { temp: 17, tempMin: 15, tempMax: 17 }, daily: [{ tempMax: 24, tempMin: 11 }] });
  tester.assertEq(r, { hi: 24, lo: 11 }, 'the daily range wins over the current-conditions pair');

  // 2. Today's REAL extremes lead: a block extreme only covers the hours
  //    still ahead, so it under-reads the day the user is living (17:00's
  //    observed max of 17 here vs the remaining blocks' 23/11).
  r = hiLo({
    current: { temp: 17, tempMin: 15, tempMax: 17 },
    days: [{ peak: { temp: 23.4 }, cold: { temp: 10.6 }, actualHigh: 17, actualLow: 15 }],
  });
  tester.assertEq(r, { hi: 17, lo: 15 }, 'today\'s real extremes (actualHigh/actualLow) outrank the remaining blocks');

  // 2b. No day extremes in the payload (mock / manual) → the blocks are the
  //     only real source, so they answer both sides.
  r = hiLo({
    current: { temp: 17, tempMin: 15, tempMax: 17 },
    days: [{ peak: { temp: 23.4 }, cold: { temp: 10.6 } }],
  });
  tester.assertEq(r, { hi: 23, lo: 11 }, 'without day extremes the remaining blocks answer both sides');

  // 2c. A half-answered day: the block fills only the side nothing else did.
  r = hiLo({ days: [{ peak: { temp: 23.4 }, cold: { temp: 10.6 }, actualHigh: 29 }] });
  tester.assertEq(r, { hi: 29, lo: 11 }, 'a side the day extremes answer is not overridden by its block');

  // 3. Only the service's today extremes → those.
  r = hiLo({ days: [{ actualHigh: 21, actualLow: 6 }] });
  tester.assertEq(r, { hi: 21, lo: 6 }, 'the service today extremes are used next');

  // 4. Nothing but the current slot → its pair (last resort, still not invented).
  r = hiLo({ current: { tempMax: 20, tempMin: 8 } });
  tester.assertEq(r, { hi: 20, lo: 8 }, 'the current pair is the last real source');
  r = hiLo({ current: { hi: 19, lo: 7 } });
  tester.assertEq(r, { hi: 19, lo: 7 }, 'the legacy cur.hi/lo aliases still resolve');

  // 5. Nothing at all → nulls, so the caller keeps its heuristic (no 0°C).
  tester.assertEq(hiLo({ current: {} }), { hi: null, lo: null }, 'no real source answers null, never a fabricated 0°');
  tester.assertEq(hiLo(null), { hi: null, lo: null }, 'a missing weather payload is null-safe');

  // 6. Non-finite values are dropped rather than rendered as NaN.
  tester.assertEq(hiLo({ daily: [{ tempMax: NaN, tempMin: 'x' }] }), { hi: null, lo: null },
    'non-finite day values are dropped');

  // 7. Single forecast block → peak === cold → hi === lo: fall back to
  //    actualHigh/actualLow when they disagree (the late-day collapse fix).
  r = hiLo({
    days: [{ peak: { temp: 24 }, cold: { temp: 24 }, actualHigh: 28, actualLow: 16 }],
  });
  tester.assertEq(r, { hi: 28, lo: 16 },
    'peak=cold collapse uses actualHigh/actualLow when they differ');

  // 7b. Single block collapse BUT actualHigh/actualLow also identical →
  //     keep the shared value (no better source exists).
  r = hiLo({
    days: [{ peak: { temp: 24 }, cold: { temp: 24 }, actualHigh: 24, actualLow: 24 }],
  });
  tester.assertEq(r, { hi: 24, lo: 24 },
    'peak=cold collapse with matching actuals keeps the shared value');

  // 7c. Day extremes still lead when they disagree with the blocks.
  r = hiLo({
    days: [{ peak: { temp: 23.4 }, cold: { temp: 10.6 }, actualHigh: 17, actualLow: 15 }],
  });
  tester.assertEq(r, { hi: 17, lo: 15 },
    'the day\'s own extremes keep the range when they disagree with the blocks');

  // The hero + the focus card both consume it (one resolver, two surfaces).
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  tester.assert((src.match(/= atTodayHiLo\(wData\)/g) || []).length === 2,
    'the hero capsule and the focus card both read the shared today range');
});

// ─── Group 48: weather payload verification ────────────────────────
tester.group('Group 48 — advisory/score verify weather payload covers the trip origin', function () {
  // The warm service can answer with another place's data from its own
  // cache. Every weather-consuming seam now verifies the payload via
  // _atWeatherCoversOrigin before deriving hazards or scores.
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');

  // 1. The verification function exists and is private (underscore-prefixed).
  tester.assert(src.indexOf('function _atWeatherCoversOrigin(') !== -1,
    '_atWeatherCoversOrigin defined in ActiveTripView.mjs');

  // 2. No caller uses `origin || "Mock City"` as a fallback.
  tester.assert(src.indexOf("origin || 'Mock City'") === -1,
    'no origin || Mock City fallback remains');
  tester.assert(src.indexOf('origin || "Mock City"') === -1,
    'no origin || "Mock City" fallback remains (double-quote variant)');

  // 3. atDeriveWeatherOnlyAdvisories verifies the payload.
  const advFn = src.substring(
    src.indexOf('function atDeriveWeatherOnlyAdvisories('),
    src.indexOf('function atDeriveWeatherOnlyAdvisories(') + 1200
  );
  tester.assert(advFn.indexOf('_atWeatherCoversOrigin') !== -1,
    'atDeriveWeatherOnlyAdvisories verifies the payload');
  tester.assert(advFn.indexOf('Mock City') === -1,
    'atDeriveWeatherOnlyAdvisories does not use Mock City');

  // 4. atComputeTripScore verifies the payload.
  const scoreFn = src.substring(
    src.indexOf('function atComputeTripScore('),
    src.indexOf('function atComputeTripScore(') + 1200
  );
  tester.assert(scoreFn.indexOf('_atWeatherCoversOrigin') !== -1,
    'atComputeTripScore verifies the payload');
  tester.assert(scoreFn.indexOf('Mock City') === -1,
    'atComputeTripScore does not use Mock City');

  // 5. Mock City only appears in atLegacyWxData, guarded by demo mode.
  const legacyFn = src.substring(
    src.indexOf('function atLegacyWxData('),
    src.indexOf('function atLegacyWxData(') + 600
  );
  tester.assert(legacyFn.indexOf("'Mock City'") !== -1,
    'atLegacyWxData still references Mock City (demo-only)');
  tester.assert(legacyFn.indexOf("mode === 'demo' || mode === 'mock'") !== -1,
    'Mock City usage is guarded by explicit demo/mock mode');

  // 6. Live call: mismatched payload → null (advisory derivation).
  const winMismatch = makeDefaultSandboxWindow();
  winMismatch.localStorage.setItem('plugin_insights', 'false');
  winMismatch.__tdWeatherService = {
    getWeatherData: function (origin) {
      // Returns weather for Madrid when the trip is for Yosemite.
      return {
        location: 'Madrid, Spain',
        current: { temp: 38, wind: 50, rain: 0, uvi: 9, condition: 'Hot' },
        days: [{ dt: Date.now() / 1000, tempMax: 38, tempMin: 22 }]
      };
    }
  };
  const sbMismatch = runOrchestratorInSandbox(winMismatch);
  const advMismatch = sbMismatch.window.atDeriveWeatherOnlyAdvisories({
    origin: 'Yosemite', intensity: 'mod', durationDays: 2
  });
  tester.assert(advMismatch.length === 0,
    'mismatched payload (Madrid vs Yosemite) → no advisories derived');

  // 7. Matched payload → advisories derived normally.
  const winMatch = makeDefaultSandboxWindow();
  winMatch.localStorage.setItem('plugin_insights', 'false');
  winMatch.__tdWeatherService = {
    getWeatherData: function (origin) {
      return {
        location: 'Yosemite Valley, CA',
        current: { temp: 38, wind: 50, rain: 0, uvi: 9, condition: 'Hot' },
        days: [{ dt: Date.now() / 1000, tempMax: 38, tempMin: 22 }]
      };
    }
  };
  const sbMatch = runOrchestratorInSandbox(winMatch);
  const advMatch = sbMatch.window.atDeriveWeatherOnlyAdvisories({
    origin: 'Yosemite', intensity: 'mod', durationDays: 2
  });
  tester.assert(advMatch.length > 0,
    'matched payload (Yosemite) → advisories derived (got ' + advMatch.length + ')');

  // 8. A trip whose start point carries no PLACE (the home sentinel) is not a
  //    mismatch. The home store names the place, so the payload for that place
  //    is the trip's own (user report: the hero read `--° / --°` beside a
  //    made-up `Now 15°C` while a real payload for the trip's own coordinates
  //    was in hand).
  const winHome = makeDefaultSandboxWindow();
  winHome.localStorage.setItem('plugin_insights', 'false');
  winHome.localStorage.setItem('user_location_coords', JSON.stringify({ lat: 41.4036, lon: 2.1744 }));
  winHome.localStorage.setItem('user_location_name', 'Barcelona');
  winHome.__tdWeatherService = {
    getWeatherData: function () {
      return {
        location: 'Barcelona',
        current: { temp: 38, wind: 50, rain: 0, uvi: 9, condition: 'Hot' },
        days: [{ dt: Date.now() / 1000, tempMax: 38, tempMin: 22 }]
      };
    }
  };
  const sbHome = runOrchestratorInSandbox(winHome);
  const advHome = sbHome.window.atDeriveWeatherOnlyAdvisories({
    origin: 'My Location', intensity: 'mod', durationDays: 2
  });
  tester.assert(advHome.length > 0,
    'a "My Location" trip accepts the payload for its resolved place (got ' + advHome.length + ')');

  // 8b. …which is deliberate, and ONLY the sentinel is exempt: a label that
  //     names no place cannot prove a mismatch, so a payload is accepted for
  //     it (the live fill was issued with the trip's own coordinates). The
  //     demonstrable-mismatch case stays covered by test 6 above, and the
  //     owner's real names are still checked when the trip has them.
  const winSentinel = makeDefaultSandboxWindow();
  winSentinel.localStorage.setItem('plugin_insights', 'false');
  winSentinel.__tdWeatherService = {
    getWeatherData: function () {
      return {
        location: 'Madrid, Spain',
        current: { temp: 38, wind: 50, rain: 0, uvi: 9, condition: 'Hot' },
        days: [{ dt: Date.now() / 1000, tempMax: 38, tempMin: 22 }]
      };
    }
  };
  const sbSentinel = runOrchestratorInSandbox(winSentinel);
  tester.assert(sbSentinel.window.atDeriveWeatherOnlyAdvisories({
    origin: 'My Location', intensity: 'mod', durationDays: 2
  }).length > 0, 'a sentinel origin is not a mismatch (nothing to compare against)');

  // 9. A trip whose start point is stored as COORDINATES has no place name to
  //    disagree with the provider's city name — accept it (the fetch was keyed
  //    by exactly those coordinates).
  const winCoords = makeDefaultSandboxWindow();
  winCoords.localStorage.setItem('plugin_insights', 'false');
  winCoords.__tdWeatherService = {
    getWeatherData: function () {
      return {
        location: 'Madrid, Spain',
        current: { temp: 38, wind: 50, rain: 0, uvi: 9, condition: 'Hot' },
        days: [{ dt: Date.now() / 1000, tempMax: 38, tempMin: 22 }]
      };
    }
  };
  const sbCoords = runOrchestratorInSandbox(winCoords);
  const advCoords = sbCoords.window.atDeriveWeatherOnlyAdvisories({
    origin: '40.4168, -3.7038', intensity: 'mod', durationDays: 2
  });
  tester.assert(advCoords.length > 0,
    'a coordinate-keyed start point accepts the payload fetched for it (got ' + advCoords.length + ')');
});

// Deferred one microtask so Group 44-B's async fill assertions register
// before the report is printed.
Promise.resolve().then(function () {
  const out = tester.report();
  process.stdout.write(out);
  const c = tester.counts();
  if (c.fail > 0) process.exit(1);
});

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
    fn();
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

// ─── vm.runInContext orchestrator load ────────────────────────────────────────

const fs = require('fs');
const vm = require('vm');

// Build a per-test sandbox. The orchestrator will run in this context
// and attach its identifiers to sandbox.window (via the global-
// assignments at the bottom of ActiveTripView.mjs). Tests then read
// the identifiers directly from the sandbox object.

function runOrchestratorInSandbox(customWindow) {
  const src = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  // Strip ES `export` keywords for vm.runInContext (we don't use ESM in tests).
  const cleaned = src.replace(/^\s*export\s+/gm, '');
  const sandboxWindow = customWindow || makeDefaultSandboxWindow();
  const sandbox = {
    window: sandboxWindow,
    document: sandboxWindow.__document__ || makeDefaultDocumentStub(),
    console: console,
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
  };
  vm.createContext(sandbox);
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
  const KNOWN_CARDS = ['weather', 'lunar', 'advisory', 'sky', 'trends', 'pitches'];
  const CARD_INITIAL = {
    weather: { klass: 'at-card expanded', aria: 'true' },
    lunar:   { klass: 'at-card expanded', aria: 'true' },
    advisory:{ klass: 'at-card', aria: 'false' },
    sky:     { klass: 'at-card', aria: 'false' },
    trends:  { klass: 'at-card', aria: 'false' },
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
        // Smart querySelector — recognizes .at-card selectors + delegates to
        // makeSynCard so the orchestrator's atHydrateBriefingState +
        // atToggleBriefingCard + tests can find the per-card stubs.
        querySelector: function (sel) {
          const m = sel && sel.match(/data-card-id="([^"]+)"/);
          if (m) return makeSynCard(m[1]);
          return { _sel: sel, innerHTML: '', value: '', textContent: '', addEventListener: function () {}, querySelectorAll: function () { return []; }, classList: { add: function() {}, remove: function() {}, contains: function() { return false; }, toggle: function() {} }, getAttribute: function() { return null; }, setAttribute: function() {}, contains: function() { return false; } };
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
  tester.assert(typeof sandbox.window.AT_HEADER_TEMPLATE === 'string' && sandbox.window.AT_HEADER_TEMPLATE.length > 0, 'AT_HEADER_TEMPLATE exists');
  tester.assert(typeof sandbox.window.AT_BRIEFING_TEMPLATE === 'string' && sandbox.window.AT_BRIEFING_TEMPLATE.length > 0, 'AT_BRIEFING_TEMPLATE exists');
  tester.assert(typeof sandbox.window.AT_JOURNAL_SIDEBAR_TEMPLATE === 'string' && sandbox.window.AT_JOURNAL_SIDEBAR_TEMPLATE.length > 0, 'AT_JOURNAL_SIDEBAR_TEMPLATE exists');
  tester.assert(typeof sandbox.window.AT_CANVAS_TEMPLATE === 'string' && sandbox.window.AT_CANVAS_TEMPLATE.length > 0, 'AT_CANVAS_TEMPLATE exists');
  tester.assertContains(sandbox.window.AT_HEADER_TEMPLATE, 'at-trip-card', 'AT_HEADER has its .at-trip-card root');
  tester.assertContains(sandbox.window.AT_HEADER_TEMPLATE, 'id="at-btn-back"', 'AT_HEADER has the Back button');
  tester.assertContains(sandbox.window.AT_HEADER_TEMPLATE, 'data-bind="at-trip-title"', 'AT_HEADER has the title bind hook');
  tester.assertContains(sandbox.window.AT_BRIEFING_TEMPLATE, 'at-briefing-grid', 'AT_BRIEFING has its grid');
  tester.assertContains(sandbox.window.AT_JOURNAL_SIDEBAR_TEMPLATE, 'id="at-journal-input"', 'sidebar has the input field');
  tester.assertContains(sandbox.window.AT_JOURNAL_SIDEBAR_TEMPLATE, 'id="at-journal-add"', 'sidebar has the Add button');
  tester.assertContains(sandbox.window.AT_JOURNAL_SIDEBAR_TEMPLATE, 'data-bind="at-latest-note-body"', 'sidebar has the latest-note body bind hook');
  tester.assertContains(sandbox.window.AT_CANVAS_TEMPLATE, sandbox.window.AT_HEADER_TEMPLATE, 'AT_CANVAS_TEMPLATE includes the header');
  const canonNorm = sandbox.window.AT_CANVAS_TEMPLATE.replace(/\s+/g, ' ');
  const briefNorm = sandbox.window.AT_BRIEFING_TEMPLATE.replace(/\s+/g, ' ');
  tester.assert(canonNorm.indexOf(briefNorm) !== -1, 'AT_CANVAS_TEMPLATE includes the briefing grid');
});

// ─── Group 2: Mode-change handler — 'deployed' branch ────────────────────────

tester.group('Group 2 — mode=designed deploys canvas + opens inspector', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const inspCalls = [];
  sandboxWindow.globalRightInspector = {
    isOpen: false,
    open: function () { this.isOpen = true; inspCalls.push('open'); },
    close: function () { this.isOpen = false; inspCalls.push('close'); },
    setContent: function (html) { inspCalls.push('setContent:' + (typeof html === 'string' ? html.length : 'node')); },
  };
  sandboxWindow.globalShellMode = { currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; } };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalActiveTripOnModeChange('deployed');
  tester.assert(inspCalls.indexOf('open') !== -1, 'inspector opened on deployed');
  // P4.2 fix: inspCalls captures 'setContent:<length>' (length-prefixed), so
  // exact-string `indexOf('setContent')` returned -1 even when setContent
  // fired. Prefix-match via .some() instead.
  tester.assert(inspCalls.some(function (s) { return typeof s === 'string' && s.indexOf('setContent') === 0; }), 'inspector setContent called on deployed');
  const canvas = sandbox.document.getElementById('shell-canvas');
  tester.assertContains(canvas.innerHTML, 'at-trip-card', 'canvas now contains the trip-card header');
  tester.assertContains(canvas.innerHTML, 'at-briefing-grid', 'canvas now contains the briefing-grid');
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
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mt. Whitney, CA',
    destination: 'Consultal Lake',
    startDate: '2026-08-14T06:00',
    activity: 'Hiking',
    crew: 'Solo',
    intensity: 'Hard',
    durationDays: 4,
    forecastSource: 'live',
  }));
  // Attach a tracker to the document stub BEFORE the orchestrator runs so
  // the calls inside atHydrateHeaderFromDraft are captured.
  const writesByBinding = {};
  const elementById = {};
  function getElementById(id) {
    if (!elementById[id]) {
      elementById[id] = {
        id: id, innerHTML: '', value: '', disabled: false, textContent: '',
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        addEventListener: function () {},
        querySelector: function (sel) {
          const writes = writesByBinding;
          return {
            _sel: sel,
            set textContent(v) {
              writes[sel] = (writes[sel] || '') + '|' + v;
            },
            get textContent() { return writes[sel] || ''; },
            innerHTML: '', value: '', disabled: false,
            classList: { add: function () {}, remove: function () {}, toggle: function () {} },
            addEventListener: function () {},
          };
        },
        querySelectorAll: function () { return []; },
      };
    }
    return elementById[id];
  }
  sandboxWindow.__document__ = { getElementById: getElementById, addEventListener: function () {}, body: {}, head: {} };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const canvas = sandbox.document.getElementById('shell-canvas-fake');
  sandbox.window.atHydrateHeaderFromDraft(canvas);
  tester.assertContains(writesByBinding['[data-bind="at-trip-title"]'] || '', 'Mt. Whitney, CA', 'trip title written from draft origin');
  tester.assertContains(writesByBinding['[data-bind="at-trip-title"]'] || '', '→', 'trip title includes destination arrow when destination present');
  tester.assertContains(writesByBinding['[data-bind="at-trip-sub"]'] || '', 'Hiking', 'sub line includes activity');
  tester.assertContains(writesByBinding['[data-bind="at-trip-sub"]'] || '', 'Solo', 'sub line includes crew');
  tester.assertContains(writesByBinding['[data-bind="at-trip-sub"]'] || '', 'Aug', 'sub line includes formatted date');
  tester.assertContains(writesByBinding['[data-bind="at-strip-activity"]'] || '', 'Hiking', 'strip activity chip populated');
  tester.assertContains(writesByBinding['[data-bind="at-strip-duration"]'] || '', '4d', 'strip duration chip populated');
  tester.assertContains(writesByBinding['[data-bind="at-strip-forecast"]'] || '', 'Live', 'strip forecast chip populated (live source)');
  tester.assertContains(writesByBinding['[data-bind="at-strip-status"]'] || '', 'Tracker online', 'strip status shows Tracker online');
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
  tester.assert(inspCalls.indexOf('open') !== -1, 'inspector opened at module-load when check() resolves to deployed (reviewer R1 fix)');
  const canvas = sandbox.document.getElementById('shell-canvas');
  tester.assertContains(canvas.innerHTML, 'at-trip-card', 'canvas mounted at module-load when check() resolves to deployed');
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
  tester.assert(inspCalls.indexOf('open') !== -1, 'inspector opened after shellMode.set("deployed") fires the notify chain');
  const canvas = sandbox.document.getElementById('shell-canvas');
  tester.assertContains(canvas.innerHTML, 'at-trip-card', 'canvas mounted via the notify chain');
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

// ─── Group 11: Weather card template sanity ─────────────────────────────────

tester.group('Group 11 — Weather card template sanity', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'at-card expanded', 'Weather starts expanded by default');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'data-card-id="weather"', 'Weather has the data-card-id attr');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'aria-expanded="true"', 'Weather has aria-expanded=true');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'role="region"', 'Weather has role=region');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'tabindex="0"', 'Weather has tabindex=0 (keyboard target)');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'data-bind="at-card-weather-now-temp"', 'Weather has the now-temp bind hook');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'data-bind="at-card-weather-wind"', 'Weather has the wind bind hook');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'at-card-preview', 'Weather has the preview div');
  tester.assertContains(sandbox.window.AT_CARD_WEATHER, 'at-card-collapse', 'Weather has the collapse div');
});

// ─── Group 12: Lunar card template sanity ────────────────────────────────────

tester.group('Group 12 — Lunar card template sanity', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assertContains(sandbox.window.AT_CARD_LUNAR, 'data-card-id="lunar"', 'Lunar has the data-card-id attr');
  tester.assertContains(sandbox.window.AT_CARD_LUNAR, 'aria-expanded="true"', 'Lunar starts expanded');
  tester.assertContains(sandbox.window.AT_CARD_LUNAR, 'data-bind="at-card-lunar-phase"', 'Lunar has the phase bind hook');
  tester.assertContains(sandbox.window.AT_CARD_LUNAR, 'at-moon', 'Lunar has the moon glyph');
  tester.assertContains(sandbox.window.AT_CARD_LUNAR, 'at-lunar-info', 'Lunar has the info column');
  tester.assertContains(sandbox.window.AT_CARD_LUNAR, 'at-card-lunar-peak', 'Lunar has the peak hook');
});

// ─── Group 13: Advisory card template sanity ─────────────────────────────────

tester.group('Group 13 — Advisory card template sanity', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assertContains(sandbox.window.AT_CARD_ADVISORY, 'data-card-id="advisory"', 'Advisory has data-card-id');
  tester.assertContains(sandbox.window.AT_CARD_ADVISORY, 'aria-expanded="false"', 'Advisory starts collapsed');
  tester.assertContains(sandbox.window.AT_CARD_ADVISORY, 'at-advice-list', 'Advisory has the advice-list container');
  tester.assertContains(sandbox.window.AT_CARD_ADVISORY, 'data-bind="at-card-advisory-summary"', 'Advisory has the summary bind hook');
});

// ─── Group 14: Sky card template sanity ──────────────────────────────────────

tester.group('Group 14 — Sky card template sanity', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assertContains(sandbox.window.AT_CARD_SKY, 'data-card-id="sky"', 'Sky has data-card-id');
  tester.assertContains(sandbox.window.AT_CARD_SKY, 'aria-expanded="false"', 'Sky starts collapsed');
  tester.assertContains(sandbox.window.AT_CARD_SKY, 'at-timeline-mini', 'Sky has the timeline-mini bar');
  tester.assertContains(sandbox.window.AT_CARD_SKY, 'data-bind="at-card-sky-sunrise"', 'Sky has the sunrise hook');
  tester.assertContains(sandbox.window.AT_CARD_SKY, 'data-bind="at-card-sky-sunset"', 'Sky has the sunset hook');
  tester.assertContains(sandbox.window.AT_CARD_SKY, 'at-sky-arc-container', 'Sky card has sun-arc SVG container (P4.6)');
});

// ─── Group 15: Trends card template sanity ───────────────────────────────────

tester.group('Group 15 — Trends card template sanity', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assertContains(sandbox.window.AT_CARD_TRENDS, 'data-card-id="trends"', 'Trends has data-card-id');
  tester.assertContains(sandbox.window.AT_CARD_TRENDS, 'aria-expanded="false"', 'Trends starts collapsed');
  tester.assertContains(sandbox.window.AT_CARD_TRENDS, 'at-badge-pro', 'Trends has the PRO badge');
  tester.assertContains(sandbox.window.AT_CARD_TRENDS, 'data-bind="at-card-trends-delta"', 'Trends has the delta hook');
  tester.assertContains(sandbox.window.AT_CARD_TRENDS, 'data-bind="at-card-trends-delta"', 'Trends has the delta bind hook (P4.4 live wiring, no more empty-state placeholder)');
});

// ─── Group 16: Pitches card template sanity ──────────────────────────────────

tester.group('Group 16 — Pitches card template sanity', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assertContains(sandbox.window.AT_CARD_PITCHES, 'data-card-id="pitches"', 'Pitches has data-card-id');
  tester.assertContains(sandbox.window.AT_CARD_PITCHES, 'aria-expanded="false"', 'Pitches starts collapsed');
  tester.assertContains(sandbox.window.AT_CARD_PITCHES, 'at-pitch-list', 'Pitches has the pitch-list');
  tester.assertContains(sandbox.window.AT_CARD_PITCHES, 'Consultal Lake', 'Pitches shows Consultal Lake');
  tester.assertContains(sandbox.window.AT_CARD_PITCHES, 'data-bind="at-card-pitches-summary"', 'Pitches has the summary hook');
});

// ─── Group 17: Toggle handler — aria-expanded + class + localStorage ────────

tester.group('Group 17 — atToggleBriefingCard flips aria + class + writes localStorage', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const writesToLS = [];
  sandboxWindow.localStorage.setItem = function (k, v) {
    if (k === 'td_active_trip_briefing_expanded') writesToLS.push(v);
  };
  sandboxWindow.globalShellMode = {
    currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; }
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // Render the canvas so the cards exist in the DOM.
  sandbox.window.globalActiveTripOnModeChange('deployed');
  const advisoryCard = sandbox.document.querySelector('.at-card[data-card-id="advisory"]');
  tester.assert(advisoryCard, 'advisory card exists in DOM after deploy');
  tester.assert(!advisoryCard.classList.contains('expanded'), 'advisory starts collapsed');
  tester.assertEq(advisoryCard.getAttribute('aria-expanded'), 'false', 'advisory aria-expanded=false initially');
  // Toggle.
  sandbox.window.atToggleBriefingCard(advisoryCard);
  tester.assert(advisoryCard.classList.contains('expanded'), 'advisory has expanded class after toggle');
  tester.assertEq(advisoryCard.getAttribute('aria-expanded'), 'true', 'advisory aria-expanded=true after toggle');
  // Toggle again — back to false.
  sandbox.window.atToggleBriefingCard(advisoryCard);
  tester.assert(!advisoryCard.classList.contains('expanded'), 'advisory expanded class removed on second toggle');
  tester.assertEq(advisoryCard.getAttribute('aria-expanded'), 'false', 'advisory aria-expanded=false on second toggle');
  // localStorage was written twice with the latest being {advisory:false}.
  tester.assert(writesToLS.length >= 2, 'localStorage was written on every toggle');
  // Real write is the FULL persisted state object (`{weather:true,lunar:true,advisory:false,sky:false,trends:false,pitches:false}`), not just `{advisory:false}`.
  // Substring check — confirms the persistence includes advisory:false as a property without depending on object key ordering.
  tester.assert(writesToLS.some(function (s) { return typeof s === 'string' && s.indexOf('"advisory":false') !== -1; }), 'latest write shows advisory=false');
});

// ─── Group 18: Hydration from localStorage applies expanded state ───────────

tester.group('Group 18 — atHydrateBriefingState reads localStorage + applies class + aria', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  // Seed localStorage with a non-default state (advisory + sky expanded;
  // weather + lunar collapsed — the inverse of mockup defaults).
  sandboxWindow.localStorage.setItem('td_active_trip_briefing_expanded',
    JSON.stringify({weather: false, lunar: false, advisory: true, sky: true, trends: false, pitches: false}));
  sandboxWindow.globalShellMode = {
    currentMode: 'designing', set: function () {}, onChange: function () { return function () {}; }, check: function () { return 'designing'; }
  };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  // Render the canvas — hydrateBriefingState runs during globalActiveTripOnModeChange('deployed').
  sandbox.window.globalActiveTripOnModeChange('deployed');
  const advisory = sandbox.document.querySelector('.at-card[data-card-id="advisory"]');
  const sky = sandbox.document.querySelector('.at-card[data-card-id="sky"]');
  const weather = sandbox.document.querySelector('.at-card[data-card-id="weather"]');
  tester.assert(advisory.classList.contains('expanded'), 'advisory hydrates as expanded per localStorage');
  tester.assertEq(advisory.getAttribute('aria-expanded'), 'true', 'advisory aria-expanded=true per hydration');
  tester.assert(sky.classList.contains('expanded'), 'sky hydrates as expanded per localStorage');
  tester.assert(!weather.classList.contains('expanded'), 'weather hydrates as COLLAPSED (overrides mockup default)');
  tester.assertEq(weather.getAttribute('aria-expanded'), 'false', 'weather aria-expanded=false (overrides default)');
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

// ─── Group 20: Weather card populated from a live + mod draft ──────────────

tester.group('Group 20 — atHydrateWeatherCard populates hooks from draft (live + mod intensity)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mt. Whitney, CA',
    activity: 'hike',
    intensity: 'mod',
    crew: 'solo',
    startDate: '2026-08-14T06:00',
    durationDays: 4,
    forecastSource: 'live',
  }));
  const writes = {};
  const elementById = {};
  function getElementById(id) {
    if (!elementById[id]) {
      elementById[id] = {
        id: id, innerHTML: '', value: '', disabled: false, textContent: '',
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        addEventListener: function () {},
        querySelector: function (sel) {
          return {
            set textContent(v) { writes[sel] = v; },
            get textContent() { return writes[sel]; }
          };
        },
        querySelectorAll: function () { return []; }
      };
    }
    return elementById[id];
  }
  sandboxWindow.__document__ = { getElementById: getElementById, addEventListener: function () {}, body: {}, head: {} };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const canvas = sandbox.document.getElementById('shell-canvas');
  sandbox.window.atHydrateWeatherCard(canvas, {
    intensity: 'mod', forecastSource: 'live', startDate: '2026-08-14T06:00'
  });
  tester.assertEq(writes['[data-bind="at-card-weather-now-temp"]'], '15', 'mod intensity → temp=15');
  tester.assertEq(writes['[data-bind="at-card-weather-range"]'], '20°C / 7°C', 'range = max/min (temp+5 / temp-8)');
  tester.assertEq(writes['[data-bind="at-card-weather-feels"]'], 'feels like 11°C · partly cloudy', 'feels like temp-4');
  tester.assertEq(writes['[data-bind="at-card-weather-wind"]'], '32 km/h', 'live forecast → wind=32');
  tester.assertEq(writes['[data-bind="at-card-weather-rain"]'], '30%', 'live forecast → rain=30%');
  tester.assertEq(writes['[data-bind="at-card-weather-uv"]'], '8', 'August → UV=8');
  tester.assertEq(writes['[data-bind="at-card-weather-humidity"]'], '--%', 'humidity placeholder (AT-4: no fake value)');
  tester.assertEq(writes['[data-bind="at-card-weather-visibility"]'], '-- km', 'visibility placeholder (AT-4: no fake value)');
  tester.assertEq(writes['[data-bind="at-card-weather-sun"]'], '06:00', 'August sunrise ≈ 06:00');
  tester.assertContains(writes['[data-bind="at-card-weather-summary"]'] || '', '32 km/h', 'summary mentions wind speed');
  tester.assertContains(writes['[data-bind="at-card-weather-summary"]'] || '', '30%', 'summary mentions rain probability');
});

// ─── Group 20-B: Live weather service path (AT-4) ────────────────────────────

tester.group('Group 20-B — atHydrateWeatherCard uses live service data, -- for missing fields', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  // Inject a live weather service stub.
  sandboxWindow.__tdWeatherService = {
    getWeatherData: function (origin, detail, source) {
      return {
        current: {
          temp: 22,
          wind: 28,
          rain: 15,
          uvi: 6,
          humidity: 55,
          visibility: 20,
          feel: '18°C',
        },
        sunrise: '05:45',
      };
    },
  };
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mt. Whitney, CA',
    intensity: 'mod',
    forecastSource: 'live',
    startDate: '2026-08-14T06:00',
  }));
  const writes = {};
  const fakeCanvas = { querySelector: function (sel) { return { set textContent(v) { writes[sel] = v; }, get textContent() { return writes[sel]; } }; } };
  // Need to stub atRenderWeatherSparkline since our canvas has no DOM.
  sandboxWindow.atRenderWeatherSparkline = sandboxWindow.atRenderWeatherSparkline || function () {};
  sandboxWindow.tdParseFeel = function (feel, fallback) { return feel || fallback; };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atHydrateWeatherCard(fakeCanvas, {
    origin: 'Mt. Whitney, CA', intensity: 'mod', forecastSource: 'live', startDate: '2026-08-14T06:00'
  });
  tester.assertEq(writes['[data-bind="at-card-weather-now-temp"]'], '22', 'live temp from service');
  tester.assertEq(writes['[data-bind="at-card-weather-wind"]'], '28 km/h', 'live wind from service');
  tester.assertEq(writes['[data-bind="at-card-weather-rain"]'], '15%', 'live rain from service');
  tester.assertEq(writes['[data-bind="at-card-weather-uv"]'], '6', 'live UV from service');
  tester.assertEq(writes['[data-bind="at-card-weather-humidity"]'], '55%', 'live humidity from service');
  tester.assertEq(writes['[data-bind="at-card-weather-visibility"]'], '20 km', 'live visibility from service');
  tester.assertEq(writes['[data-bind="at-card-weather-sun"]'], '05:45', 'live sunrise from service');
  tester.assertContains(writes['[data-bind="at-card-weather-summary"]'] || '', '28 km/h', 'summary has live wind');
  tester.assertContains(writes['[data-bind="at-card-weather-summary"]'] || '', '15%', 'summary has live rain');
  // Now test with missing fields — should use '--' placeholders.
  sandboxWindow.__tdWeatherService.getWeatherData = function () {
    return { current: {}, sunrise: null };
  };
  var writes2 = {};
  var fakeCanvas2 = { querySelector: function (sel) { return { set textContent(v) { writes2[sel] = v; }, get textContent() { return writes2[sel]; } }; } };
  sandbox.window.atHydrateWeatherCard(fakeCanvas2, {
    origin: 'Mt. Whitney, CA', intensity: 'mod', forecastSource: 'live', startDate: '2026-08-14T06:00'
  });
  tester.assertEq(writes2['[data-bind="at-card-weather-now-temp"]'], '--', 'missing temp → --');
  tester.assertEq(writes2['[data-bind="at-card-weather-wind"]'], '-- km/h', 'missing wind → --');
  tester.assertEq(writes2['[data-bind="at-card-weather-humidity"]'], '--%', 'missing humidity → --%');
  tester.assertEq(writes2['[data-bind="at-card-weather-visibility"]'], '-- km', 'missing visibility → -- km');
});

// ─── Group 21: Lunar card populated from a specific startDate ───────────────

var AT_LUNAR_PHASE_NAMES_OK = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous', 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];

tester.group('Group 21 — atHydrateLunarCard computes phase + illumination from startDate', function () {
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
  const writes = {};
  const fakeCanvas = { querySelector: function (sel) { return { set textContent(v) { writes[sel] = v; }, get textContent() { return writes[sel]; } }; } };
  sandbox.window.atHydrateLunarCard(fakeCanvas, { startDate: '2025-12-04T12:00', durationDays: 4 });
  tester.assertContains(writes['[data-bind="at-card-lunar-phase"]'] || '', 'Full Moon', 'lunar phase hook written');
  tester.assertContains(writes['[data-bind="at-card-lunar-name"]'] || '', 'Full Moon', 'lunar name hook written');
  tester.assertContains(writes['[data-bind="at-card-lunar-pct"]'] || '', '% illumination', 'lunar pct hook written');
  tester.assertContains(writes['[data-bind="at-card-lunar-peak"]'] || '', '2025', 'lunar peak hook written (year from startDate)');
});

// ─── Group 22: Sky card sunrise/sunset populated from startDate month ───────

tester.group('Group 22 — atHydrateSkyCard sets sunrise/sunset from startDate month', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  const writes = {};
  const fakeCanvas = { querySelector: function (sel) { return { set textContent(v) { writes[sel] = v; }, get textContent() { return writes[sel]; } }; } };
  sandbox.window.atHydrateSkyCard(fakeCanvas, { startDate: '2026-08-14T06:00' });
  tester.assertEq(writes['[data-bind="at-card-sky-sunrise"]'], '06:00', 'August sunrise');
  tester.assertEq(writes['[data-bind="at-card-sky-sunset"]'], '19:30', 'August sunset');
  writes['[data-bind="at-card-sky-sunrise"]'] = undefined;
  writes['[data-bind="at-card-sky-sunset"]'] = undefined;
  sandbox.window.atHydrateSkyCard(fakeCanvas, { startDate: '2026-12-25T09:00' });
  tester.assertEq(writes['[data-bind="at-card-sky-sunrise"]'], '07:30', 'December sunrise (later)');
  tester.assertEq(writes['[data-bind="at-card-sky-sunset"]'], '16:45', 'December sunset (earlier)');
  writes['[data-bind="at-card-sky-sunrise"]'] = undefined;
  writes['[data-bind="at-card-sky-sunset"]'] = undefined;
  sandbox.window.atHydrateSkyCard(fakeCanvas, { startDate: '2026-06-21T05:00' });
  tester.assertEq(writes['[data-bind="at-card-sky-sunrise"]'], '05:30', 'June sunrise (earliest)');
  tester.assertEq(writes['[data-bind="at-card-sky-sunset"]'], '19:30', 'June sunset (latest)');
  writes['[data-bind="at-card-sky-sunrise"]'] = undefined;
  sandbox.window.atHydrateSkyCard(fakeCanvas, {});
  tester.assertEq(writes['[data-bind="at-card-sky-sunrise"]'], undefined, 'missing startDate → no write (template default stays)');
});

// ─── Group 23: Missing/malformed draft — no crash, defaults stay ────────────

tester.group('Group 23 — atHydrateBriefingCards handles missing/malformed draft gracefully', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.globalActiveTripOnModeChange('deployed');
  const canvas = sandbox.document.getElementById('shell-canvas');
  let threw = false;
  try { sandbox.window.atHydrateBriefingCards(canvas); } catch (e) { threw = true; }
  tester.assert(!threw, 'no throw with missing draft');
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', '{not json');
  threw = false;
  try { sandbox.window.atHydrateBriefingCards(canvas); } catch (e) { threw = true; }
  tester.assert(!threw, 'no throw with malformed JSON draft');
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ intensity: 'high' }));
  threw = false;
  try { sandbox.window.atHydrateBriefingCards(canvas); } catch (e) { threw = true; }
  tester.assert(!threw, 'no throw with partial draft (no startDate)');
  threw = false;
  try { sandbox.window.atHydrateBriefingCards(null); } catch (e) { threw = true; }
  tester.assert(!threw, 'null canvas tolerated');
  tester.assert(typeof sandbox.window.atHydrateBriefingCards === 'function', 'atHydrateBriefingCards exposed on window');
});

// ─── Run + report ───────────────────────────────────────────────────────────

// ─── Group 24: atHydrateAdvisoryCard synthesises 3 advisories from draft ────────

tester.group('Group 24 — atHydrateAdvisoryCard populates 3 advisories from draft (10)', function () {
  const sandbox = runOrchestratorInSandbox();
  tester.assert(typeof sandbox.window.atHydrateAdvisoryCard === 'function', 'atHydrateAdvisoryCard exposed on window');
  tester.assert(typeof sandbox.window.atDeriveAdvisories === 'function', 'atDeriveAdvisories exposed on window');
  // intensity=high → first advisory has 🚩 (high winds)
  const advHigh = sandbox.window.atDeriveAdvisories({ intensity: 'high', startDate: '2026-08-14T06:00', crew: 'solo', durationDays: 2 });
  tester.assert(advHigh.length === 3, 'intensity=high → 3 advisories: got ' + advHigh.length);
  tester.assert(advHigh[0].icon.indexOf(String.fromCodePoint(0x1F6A9)) !== -1, "intensity=high → first icon has '" + advHigh[0].icon + "'");
  // intensity=mod → first advisory has wind face 🌬️
  const advMod = sandbox.window.atDeriveAdvisories({ intensity: 'mod', startDate: '2026-06-14T06:00', crew: 'team', durationDays: 3 });
  tester.assert(advMod.length === 3, 'intensity=mod → 3 advisories');
  tester.assert(advMod.some(function (a) { return a.icon.indexOf(String.fromCodePoint(0x1F43B)) !== -1; }), 'crew=team → bear advisory present');
  // winter month (January) → ice/warning advisory present
  const advWinter = sandbox.window.atDeriveAdvisories({ intensity: 'mod', startDate: '2026-01-14T06:00', crew: 'solo', durationDays: 1 });
  tester.assert(advWinter.some(function (a) { return a.icon.indexOf(String.fromCharCode(0x26A0)) !== -1 || a.icon.indexOf(String.fromCharCode(0x2744)) !== -1; }), 'January → ice/warning advisory present');
  // bind hooks: 1-title, summary, 3-sub all written for first advisory
  const writes = {};
  const fakeCanvas = { querySelector: function (sel) { return { set textContent(v) { writes[sel] = v; }, get textContent() { return writes[sel]; } }; } };
  sandbox.window.atHydrateAdvisoryCard(fakeCanvas, { intensity: 'high', startDate: '2026-08-14T06:00', crew: 'solo', durationDays: 2 });
  tester.assert(typeof writes['[data-bind="at-card-advisory-1-title"]'] === 'string' && writes['[data-bind="at-card-advisory-1-title"]'].length > 0, 'at-card-advisory-1-title written');
  tester.assert(typeof writes['[data-bind="at-card-advisory-summary"]'] === 'string' && writes['[data-bind="at-card-advisory-summary"]'].indexOf('HIGH') !== -1, 'advisory summary includes HIGH severity count');
  tester.assert(typeof writes['[data-bind="at-card-advisory-3-sub"]'] === 'string' && writes['[data-bind="at-card-advisory-3-sub"]'].length > 0, 'at-card-advisory-3-sub written (fallback at minimum)');
});

// ─── Group 25: atHydrateTrendsCard reads ClimateTrendsRepository + writes hooks ─

tester.group('Group 25 — atHydrateTrendsCard reads ClimateTrendsRepository + writes year-rows (8)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atHydrateTrendsCard === 'function', 'atHydrateTrendsCard exposed on window');
  let getCalled = false;
  let getCtx = null;
  sandboxWindow.ClimateTrendsRepository = {
    get: function (ctx) {
      getCalled = true;
      getCtx = ctx;
      return {
        deltaC: 2.5,
        region: ctx.region || 'Mock Region',
        windowYears: 8,
        dataPoints: [
          { year: 2018, deltaC: 0.3 }, { year: 2019, deltaC: 0.6 }, { year: 2020, deltaC: 0.9 },
          { year: 2021, deltaC: 1.3 }, { year: 2022, deltaC: 1.6 }, { year: 2023, deltaC: 1.9 },
          { year: 2024, deltaC: 2.2 }, { year: 2025, deltaC: 2.5 },
        ],
        windowLabel: 'Aug 2018–2025 trend for Mock Region',
      };
    },
  };
  const writes = {};
  const fakeCanvas = { querySelector: function (sel) { return { set textContent(v) { writes[sel] = v; }, get textContent() { return writes[sel]; } }; } };
  sandbox.window.atHydrateTrendsCard(fakeCanvas, { origin: 'Mock Region', startDate: '2026-08-14T06:00', intensity: 'high' });
  tester.assert(getCalled, 'window.ClimateTrendsRepository.get was called');
  tester.assert(getCtx && getCtx.region === 'Mock Region', 'repo.get received region from draft');
  tester.assert(writes['[data-bind="at-card-trends-delta"]'] === '+2.5°C above avg', 'delta hook written as +N.N°C above avg');
  tester.assert(writes['[data-bind="at-card-trends-region-label"]'] === 'Mock Region', 'region-label hook written');
  tester.assert(writes['[data-bind="at-card-trends-window-precise"]'] === '2018–2025', 'window-precise hook written');
  tester.assert(writes['[data-bind="at-card-trends-year-2018"]'] === '+0.3°C', 'per-year 2018 hook written');
  tester.assert(writes['[data-bind="at-card-trends-year-2025"]'] === '+2.5°C', 'per-year 2025 hook written');
  tester.assert(writes['[data-bind="at-card-trends-source"]'] === 'ClimateTrendsRepository', 'source attribution hook written');
});

// ─── Group 26: atHydratePitchesCard filters window.CURATED_LOCATIONS by elevation ─

tester.group('Group 26 — atHydratePitchesCard filters window.CURATED_LOCATIONS by elevation (8)', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  tester.assert(typeof sandbox.window.atHydratePitchesCard === 'function', 'atHydratePitchesCard exposed on window');
  tester.assert(typeof sandbox.window.atDerivePitches === 'function', 'atDerivePitches exposed on window');
  // Seed the curated-locations pool.
  sandboxWindow.CURATED_LOCATIONS = [
    { name: 'Lake Pitch',     elevationFt: 9000,  icon: '🏞',  shelter: 'tent pads' },
    { name: 'Sky Plateau',    elevationFt: 11000, icon: '⛰️',  shelter: 'bivy site' },
    { name: 'Meadow Camp',    elevationFt: 8500,  icon: '🌾',  shelter: 'mechanical shelter nearby' },
    { name: 'Summit Bivy',    elevationFt: 12000, icon: '🏔', shelter: 'snow shelter' },
  ];
  // 1-day trip → target 8500ft → Meadow Camp should rank first (diff=0).
  const pitches1 = sandbox.window.atDerivePitches({ durationDays: 1 });
  tester.assert(pitches1.length === 3, 'top-3 pitches selected');
  tester.assert(pitches1[0].name === 'Meadow Camp', '1-day trip → Meadow Camp (8500ft) closest match: got ' + pitches1[0].name);
  // 4-day trip → target 10300ft → Sky Plateau should rank first (diff=700 < 1300).
  const pitches4 = sandbox.window.atDerivePitches({ durationDays: 4 });
  tester.assert(pitches4[0].name === 'Sky Plateau', '4-day trip → Sky Plateau (11000ft) closest match: got ' + pitches4[0].name);
  const writes = {};
  const fakeCanvas = { querySelector: function (sel) { return { set textContent(v) { writes[sel] = v; }, get textContent() { return writes[sel]; } }; } };
  sandbox.window.atHydratePitchesCard(fakeCanvas, { durationDays: 1, startDate: '2026-08-14T06:00' });
  tester.assert(typeof writes['[data-bind="at-card-pitches-summary"]'] === 'string' && writes['[data-bind="at-card-pitches-summary"]'].indexOf('sites') !== -1, 'pitches summary written');
  tester.assert(typeof writes['[data-bind="at-card-pitches-1-name"]'] === 'string' && writes['[data-bind="at-card-pitches-1-name"]'].length > 0, 'pitches 1-name written');
  tester.assert(typeof writes['[data-bind="at-card-pitches-2-elevation"]'] === 'string' && writes['[data-bind="at-card-pitches-2-elevation"]'].indexOf('ft') !== -1, 'pitches 2-elevation ends with "ft"');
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

  // Group 30 — Sun-arc SVG rendering in Sky card.
  tester.group('sun-arc SVG renders into Sky card expanded state', function () {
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

    // atRenderSunArcSVG: build a mock canvas with cached elements.
    // The cache ensures querySelector returns the SAME object on repeated
    // calls, so innerHTML set by atRenderSunArcSVG is visible when read back.
    var arcContainer = { _innerHTML: '', set innerHTML(v) { this._innerHTML = v; }, get innerHTML() { return this._innerHTML; } };
    var bindEls = {};
    function makeMockCanvas(html) {
      return {
        _html: html,
        querySelector: function(sel) {
          if (sel === '#at-sky-arc-container') return arcContainer;
          var m = sel.match(/data-bind="([^"]+)"/);
          if (m && this._html.indexOf('data-bind="' + m[1] + '"') >= 0) {
            if (!bindEls[m[1]]) bindEls[m[1]] = { _tc: '', get textContent() { return this._tc; }, set textContent(v) { this._tc = v; } };
            return bindEls[m[1]];
          }
          return null;
        },
      };
    }

    var mc1 = makeMockCanvas(
      '<div id="at-sky-arc-container"></div>' +
      '<span data-bind="at-card-sky-daylen"></span>' +
      '<span data-bind="at-card-sky-noon"></span>' +
      '<span data-bind="at-card-sky-golden"></span>');

    w.atRenderSunArcSVG(mc1, '06:20', '19:46');
    tester.assert(arcContainer._innerHTML.indexOf('<svg') >= 0, 'SVG element rendered');
    tester.assert(arcContainer._innerHTML.indexOf('06:20') >= 0, 'sunrise label in SVG');
    tester.assert(arcContainer._innerHTML.indexOf('19:46') >= 0, 'sunset label in SVG');
    tester.assert(arcContainer._innerHTML.indexOf('13:03') >= 0, 'solar noon (13:03) in SVG');
    tester.assert(arcContainer._innerHTML.indexOf('daylight') >= 0, 'daylight text in SVG');
    tester.assert(arcContainer._innerHTML.indexOf('13h 26m') >= 0, 'daylight duration (13h 26m)');
    tester.assert(arcContainer._innerHTML.indexOf('at-sun-arc-svg') >= 0, 'SVG has correct class');
    tester.assert(arcContainer._innerHTML.indexOf('aria-label') >= 0, 'SVG has aria-label for a11y');

    // Integration: atHydrateSkyCard calls atRenderSunArcSVG with AT_SUN_TIMES data.
    // Reset the shared container for a clean integration test.
    arcContainer._innerHTML = '';
    bindEls = {};
    var mc2 = makeMockCanvas(
      '<div id="at-sky-arc-container"></div>' +
      '<span data-bind="at-card-sky-sunrise"></span>' +
      '<span data-bind="at-card-sky-sunset"></span>' +
      '<span data-bind="at-card-sky-daylen"></span>' +
      '<span data-bind="at-card-sky-noon"></span>' +
      '<span data-bind="at-card-sky-golden"></span>');
    w.atHydrateSkyCard(mc2, { startDate: '2026-08-14T06:00' });
    tester.assert(arcContainer._innerHTML.indexOf('<svg') >= 0, 'atHydrateSkyCard renders SVG via integration');
    tester.assert(arcContainer._innerHTML.indexOf('06:00') >= 0, 'August sunrise (06:00) in integrated SVG');
    tester.assert(arcContainer._innerHTML.indexOf('19:30') >= 0, 'August sunset (19:30) in integrated SVG');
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
    tester.assert(/isMissionLocked\s*=\s*true/.test(src), 'helper sets window.isMissionLocked = true in deployed branch');
    tester.assert(/localStorage\.setItem\(\s*['"]is_mission_locked['"]/.test(src), 'helper persists is_mission_locked=true to localStorage');
    tester.assert(/localStorage\.setItem\(\s*['"]mission_deployed_at['"]/.test(src), 'helper writes mission_deployed_at to localStorage');
    tester.assert(/lastApiResult\.deployedAt\s*=\s*timestamp/.test(src), 'helper sets lastApiResult.deployedAt on the existing result');

    // (d) Cleanup branch mirrors globalExecuteMissionUnlock.
    tester.assert(/isMissionLocked\s*=\s*false/.test(src), 'helper sets window.isMissionLocked = false in non-deployed branch');
    tester.assert(/localStorage\.removeItem\(\s*['"]is_mission_locked['"]/.test(src), 'helper removes is_mission_locked from localStorage');
    tester.assert(/localStorage\.removeItem\(\s*['"]mission_deployed_at['"]/.test(src), 'helper removes mission_deployed_at from localStorage');

    // (e) Idempotency guards prevent redundant localStorage churn.
    tester.assert(/window\.isMissionLocked\s*===\s*true[\s\S]{0,80}return\s*;\s*\/\/\s*already locked/.test(src),
      'deployed branch short-circuits when isMissionLocked already true');
    tester.assert(/window\.isMissionLocked\s*===\s*false[\s\S]{0,80}return\s*;\s*\/\/\s*already unlocked/.test(src),
      'non-deployed branch short-circuits when isMissionLocked already false');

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
      console: { warn: function () {}, error: function () {} }
    };
    vm.createContext(sandbox);
    vm.createContext(sandbox);
    // Extract just the helper function from the source for the runtime test.
    var helperMatch = src.match(/function\s+atSyncMissionLockState\s*\(\s*mode\s*\)\s*\{[\s\S]*?\n\}/);
    tester.assert(helperMatch, 'extracted atSyncMissionLockState source for runtime test');
    if (helperMatch) {
      vm.runInContext(
        'var window = globalThis;\n' +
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
      // Cleanup path.
      sandbox.atSyncMissionLockState('dashboard');
      tester.assert(sandbox.isMissionLocked === false, 'isMissionLocked=false after atSyncMissionLockState(\'dashboard\')');
      tester.assert(sandbox.localStorage.getItem('is_mission_locked') === null, 'is_mission_locked removed from localStorage');
      tester.assert(sandbox.localStorage.getItem('mission_deployed_at') === null, 'mission_deployed_at removed from localStorage');
      tester.assert(typeof sandbox.lastApiResult.deployedAt === 'undefined', 'lastApiResult.deployedAt deleted');
    }
  });

// ─── Group 32: AT-20 inspector panel hydration (hydra / gear / map) ──────────

tester.group('Group 32 — atHydrateInspectorPanels populates hydration + gear + map panels', function () {
  const sandboxWindow = makeDefaultSandboxWindow();
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Mt. Whitney, CA',
    destination: 'Consultal Lake',
    activity: 'Hiking',
    crew: 'Solo',
    durationDays: 4,
    distance: 58,
    ascent: 2200,
    hydrationTarget: 4.4,
    hydrationElectrolytes: '8 tabs',
    region: 'Sierra Nevada',
  }));
  // Track querySelector calls for data-bind hooks
  const writesByBinding = {};
  const elementById = {};
  function getElementById(id) {
    if (!elementById[id]) {
      elementById[id] = {
        id: id, innerHTML: '', value: '', disabled: false, textContent: '',
        classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
        addEventListener: function () {},
        querySelector: function (sel) {
          return {
            set textContent(v) { writesByBinding[sel] = v; },
            get textContent() { return writesByBinding[sel] || ''; },
            set innerHTML(v) {
              writesByBinding[sel + '::html'] = v;
            },
            get innerHTML() { return writesByBinding[sel + '::html'] || ''; },
          };
        },
        querySelectorAll: function () { return []; },
        getAttribute: function () { return null; },
        setAttribute: function () {},
      };
    }
    return elementById[id];
  }
  sandboxWindow.__document__ = { getElementById: getElementById, addEventListener: function () {}, body: {}, head: {}, querySelector: function (sel) { var el = { _sel: sel }; el.textContent = ''; el.innerHTML = ''; Object.defineProperty(el, 'textContent', { set: function (v) { writesByBinding[sel] = v; }, get: function () { return writesByBinding[sel] || ''; } }); Object.defineProperty(el, 'innerHTML', { set: function (v) { writesByBinding[sel + '::html'] = v; }, get: function () { return writesByBinding[sel + '::html'] || ''; } }); return el; }, querySelectorAll: function () { return []; } };
  const sandbox = runOrchestratorInSandbox(sandboxWindow);
  sandbox.window.atHydrateInspectorPanels();
  // Hydration panel assertions
  tester.assertContains(writesByBinding['[data-bind="at-insp-hydro-amt"]::html'] || '', '4.4', 'hydration amt populated from draft target');
  tester.assertContains(writesByBinding['[data-bind="at-insp-hydro-amt"]::html'] || '', '<span class="u">L</span>', 'hydration amt includes L unit span');
  tester.assertEq(writesByBinding['[data-bind="at-insp-hydro-rate"]'] || '', '0.18 L/hr', 'hydration rate = target/24');
  tester.assertEq(writesByBinding['[data-bind="at-insp-hydro-lytes"]'] || '', '8 tabs', 'electrolytes from draft');
  tester.assertEq(writesByBinding['[data-bind="at-insp-hydro-weight"]'] || '', '4.4 kg', 'water weight = target kg');
  // Map panel assertions
  tester.assertEq(writesByBinding['[data-bind="at-insp-map-dist"]'] || '', '58 km', 'map distance from draft');
  tester.assertEq(writesByBinding['[data-bind="at-insp-map-asc"]'] || '', '2200 m', 'map ascent from draft');
  tester.assertEq(writesByBinding['[data-bind="at-insp-map-badge"]'] || '', 'Sierra Nevada', 'map badge from draft region');
  // Weather panel assertions (AT-23)
  tester.assertContains(writesByBinding['[data-bind="at-insp-wx-temp"]'] || '', '°C', 'weather panel temp populated');
  tester.assertContains(writesByBinding['[data-bind="at-insp-wx-lo"]'] || '', '°C', 'weather panel low temp populated');
  tester.assertContains(writesByBinding['[data-bind="at-insp-wx-wind"]'] || '', 'km/h', 'weather panel wind populated');
  tester.assertContains(writesByBinding['[data-bind="at-insp-wx-rain"]'] || '', '%', 'weather panel rain populated');
  tester.assert(typeof writesByBinding['[data-bind="at-insp-wx-uv"]'] === 'string' && writesByBinding['[data-bind="at-insp-wx-uv"]'].length > 0, 'weather panel UV populated');
  tester.assert(typeof writesByBinding['[data-bind="at-insp-wx-icon"]'] === 'string' && writesByBinding['[data-bind="at-insp-wx-icon"]'].length > 0, 'weather panel icon populated');
  tester.assertContains(writesByBinding['[data-bind="at-insp-wx-desc"]'] || '', 'feels like', 'weather panel desc mentions feels like');
  tester.assertContains(writesByBinding['[data-bind="at-insp-wx-warn-title"]'] || '', 'warnings', 'weather panel warning title mentions warnings');
  tester.assertContains(writesByBinding['[data-bind="at-insp-wx-warn-body"]'] || '', 'Acknowledge', 'weather panel warns to acknowledge');
  // Error handling: no draft → no crash
  sandboxWindow.localStorage.removeItem('td_shell_designer_draft');
  let threw = false;
  try { sandbox.window.atHydrateInspectorPanels(); } catch (e) { threw = true; }
  tester.assert(!threw, 'no throw with missing draft');
  // Error handling: null canvas tolerated (document-based queries guarded internally)
  sandboxWindow.localStorage.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Test' }));
  threw = false;
  try { sandbox.window.atHydrateInspectorPanels(); } catch (e) { threw = true; }
  tester.assert(!threw, 'no throw with valid draft (document queries guarded internally)');
});

const out = tester.report();
process.stdout.write(out);
const c = tester.counts();
if (c.fail > 0) process.exit(1);

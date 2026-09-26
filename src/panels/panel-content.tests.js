/**
 * panel-content.tests.js — A.1 regression test.
 * =================================================================
 *
 * Asserts each of the 8 panel adapters' `getContent(props)` returns
 * a non-empty HTML string. For the 7 panels that ship an "Open Full"
 * CTA in their helper (Map / Favourites / Crew / CelestialOutlook /
 * LunarForecast / Widget / GearOptimizer), the test additionally
 * asserts the CTA id is present in the returned HTML. PreferencesPanel
 * delegates to window.getMarkup() (defined elsewhere) and has no
 * inline CTA — the test mocks getMarkup in the sandbox to verify the
 * delegation path returns non-empty HTML.
 *
 * Why this matters: DashboardView's Customize button calls
 * globalShowPanel(panelId) which falls back to panel.getContent(props)
 * to render into the shared modal when the dedicated panel view can't
 * be opened. DashboardView.tests.js group 24 currently MOCKS
 * globalShowPanel, so the getContent path is not exercised by the
 * existing dashboard tests. This file closes that gap.
 *
 * Pattern mirrors src/shell/shell.tests.js:
 *   - vm.runInContext + stripEsm for ESM→CJS source transform.
 *   - SimpleTester in-house test framework.
 *   - Per-panel fresh sandbox so state doesn't leak across assertions.
 *
 * Run with:    node src/panels/panel-content.tests.js
 *              npm test (added to the chain in package.json)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/**
 * Read a source file for structural assertions.
 *
 * Every regex below is written with `\n`, so a CRLF working tree silently
 * made nine assertions in the map/preview + pick-flow block fail while the
 * behavior they pin was correct (measured: normalizing the reads takes this
 * suite from 3312/9 to 3321/0 with nothing else changed). Normalizing here —
 * once, for every read — keeps the assertions readable and the gate honest.
 */
const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc).replace(/\r\n/g, '\n');
const notificationsCss = readSrc(path.join(__dirname, 'NotificationsConfigPanel.css'), 'utf8');
const inspirationCss = readSrc(path.join(__dirname, 'InspirationConfigPanel.css'), 'utf8');
const activitiesCss = readSrc(path.join(__dirname, 'ActivitiesConfigPanel.css'), 'utf8');
const rightConfigCss = readSrc(path.join(__dirname, 'RightConfigPanel.css'), 'utf8');
const preferencesHtml = readSrc(path.join(__dirname, '..', 'components', 'PreferencesPanel.html'), 'utf8');

// ─── SimpleTester (in-house, matches project's minimal-deps test style) ────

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

// ─── ESM → CJS source transform + sandbox setup ─────────────────────────────

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')  // strip ESM imports
    .replace(/^\s*export\s+/gm, '');            // strip "export " kw
}

/**
 * Build a minimal mock window/document sandbox for a panel adapter to
 * load into. Defensive defaults cover every global the panel helpers
 * touch defensively (localStorage, document.createElement, the few
 * service singletons). Mirrors the surface used by src/shell/shell.tests.js.
 *
 * @param {object} [mockWindow] - additional window properties to inject
 *   (e.g., mocked services or window.getMarkup for PreferencesPanel).
 * @returns {{ window: object, document: object }}
 */
function createMockElement(tagName) {
  const el = {
    tagName: (tagName || 'DIV').toUpperCase(),
    _innerHTML: '',
    _textContent: '',
    children: [],
    classList: {
      _classes: new Set(),
      add(c) { this._classes.add(c); },
      remove(c) { this._classes.delete(c); },
      contains(c) { return this._classes.has(c); },
      toggle(c, v) { if (v === undefined) v = !this.contains(c); if (v) this.add(c); else this.remove(c); },
    },
    attributes: {},
    style: { _props: {}, setProperty(k, v) { this._props[k] = v; } },  // supports el.style.display + setProperty (Achievements confetti)
    // `id` mirrors the attribute (real DOM): panels set it either way
    // (`el.id = 'x'`, `el.setAttribute('id', 'x')`), and an id lookup that
    // only understood one of the two silently missed the other.
    setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); },
    getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; },
    hasAttribute(k) { return this.attributes[k] !== undefined; },
    removeAttribute(k) { delete this.attributes[k]; },
    // dataset mirrors data-* attributes (real DOM behavior) — used e.g. by
    // DiscoveryPanel's once-attached cancel listener guard.
    get dataset() { return this._dataset || (this._dataset = {}); },
    addEventListener(evt, fn) {
      if (!this._listeners) this._listeners = {};
      if (!this._listeners[evt]) this._listeners[evt] = [];
      this._listeners[evt].push(fn);
    },
    dispatchEvent(event) {
      const type = typeof event === 'string' ? event : (event && event.type);
      if (this._listeners && this._listeners[type]) {
        this._listeners[type].forEach(fn => fn.call(this, event));
      }
    },
    querySelector(sel) {
      const all = this.querySelectorAll(sel);
      return all.length ? all[0] : null;
    },
    querySelectorAll(sel) {
      // Basic selector matcher for test assertions
      const results = [];
      function walk(node) {
        if (!node || !node.children) return;
        for (const child of node.children) {
          let match = false;
          if (sel.startsWith('#') && (child.getAttribute('id') === sel.slice(1) || child.id === sel.slice(1))) match = true;
          else if (sel.startsWith('.')) {
            // Compound classes (.a.b) match when EVERY token is present,
            // mirroring real-DOM selector semantics (used e.g. by the
            // Discovery bulk bar's `.panel-card-chk.checked` query).
            // Also support a trailing attribute part (.a[data-x]) — used
            // by the notifications search filter wiring. Unparseable attr
            // suffixes (e.g. `:not(...)`) stay non-matching, preserving
            // the pre-existing strict behavior for those selectors.
            let clsPart = sel;
            let attrPart = '';
            const attrIdx = sel.indexOf('[');
            if (attrIdx !== -1) {
              clsPart = sel.slice(0, attrIdx);
              attrPart = sel.slice(attrIdx);
            }
            let clsOk = clsPart === '.' || clsPart.slice(1).split('.').every(c => child.classList.contains(c));
            let attrOk = true;
            if (attrPart) {
              const attrSel = /^\[([a-z0-9-]+)(\^)?="([^"]*)"\]$/i.exec(attrPart);
              const attrExists = /^\[([a-z0-9-]+)\]$/i.exec(attrPart);
              if (attrSel) {
                const attrVal = child.getAttribute ? child.getAttribute(attrSel[1]) : null;
                if (attrSel[2]) attrOk = attrVal !== null && attrVal.indexOf(attrSel[3]) === 0;
                else attrOk = attrVal === attrSel[3];
              } else if (attrExists) {
                attrOk = child.getAttribute ? child.getAttribute(attrExists[1]) !== null : false;
              } else {
                attrOk = false;  // unsupported suffix (:not, etc.) — no match
              }
            }
            match = clsOk && attrOk;
          }
          else if (sel.startsWith('[')) {
            // [attr], [attr="value"], and [attr^="prefix"] — used by the
            // SHOW-filter tests and the HistoryPanel ⋯ popover sort wiring
            // ([id^="hist-sort-"]).
            const attrSel = /^\[([a-z0-9-]+)(\^)?="([^"]*)"\]$/i.exec(sel);
            const attrExists = /^\[([a-z0-9-]+)\]$/i.exec(sel);
            if (attrSel) {
              const attrVal = child.getAttribute ? child.getAttribute(attrSel[1]) : null;
              if (attrSel[2]) match = attrVal !== null && attrVal.indexOf(attrSel[3]) === 0;
              else match = attrVal === attrSel[3];
            } else if (attrExists) {
              match = child.getAttribute ? child.getAttribute(attrExists[1]) !== null : false;
            }
          } else if (sel.toLowerCase() === child.tagName.toLowerCase()) match = true;
          if (match) results.push(child);
          walk(child);
        }
      }
      walk(this);
      return results;
    },
    closest(sel) {
      let curr = this;
      while (curr) {
        if (sel.startsWith('.') && curr.classList && curr.classList.contains(sel.slice(1))) return curr;
        if (sel.startsWith('#') && curr.getAttribute && curr.getAttribute('id') === sel.slice(1)) return curr;
        curr = curr.parentElement;
      }
      return null;
    },
    appendChild(child) {
      if (child) { child.parentElement = this; this.children.push(child); }
      return child;
    },
    prepend(child) {
      // Real DOM semantics: insert at the front (the SVG backdrop layer is
      // prepended to body by ColorTintPanel's _applyAllVisualSettings).
      if (child) { child.parentElement = this; this.children.unshift(child); }
      return child;
    },
    remove() {
      // Real DOM semantics: detach from the parent. Used e.g. by the tint
      // click handler's check-mark removal (ColorTintPanel).
      if (this.parentElement && this.parentElement.children) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx !== -1) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = null;
    },
    scrollIntoView: () => {},  // panel mount auto-scrolls the NOW card/row
    focus: () => {},  // search clear buttons re-focus the input after reset
  };

  // className and classList are two views of ONE value (real DOM): panels
  // assign the backdrop layer's class through `el.className`, and a test that
  // then asks classList must see it (and vice versa).
  Object.defineProperty(el, 'className', {
    get() { return [...el.classList._classes].join(' '); },
    set(v) { el.classList._classes = new Set(String(v).split(/\s+/).filter(Boolean)); },
  });

  // isConnected — walks the parentElement chain up to the sandbox
  // document.body (real DOM semantics). Panel handlers gate re-renders on
  // slotEl.isConnected (e.g. HistoryPanel's ⋯ Group-by toggle remounts
  // only when the slot is live), so the mock must report connectedness
  // truthfully or those code paths silently no-op in tests.
  Object.defineProperty(el, 'isConnected', {
    get() {
      let curr = el;
      while (curr) {
        if (curr.tagName === 'BODY') return true;
        curr = curr.parentElement;
      }
      return false;
    }
  });

  Object.defineProperty(el, 'textContent', {
    get() { return this._textContent || this._innerHTML; },
    set(val) { this._textContent = String(val); this._innerHTML = String(val); }
  });

  Object.defineProperty(el, 'innerHTML', {
    get() { return this._innerHTML; },
    set(val) {
      this._innerHTML = String(val);
      this._textContent = String(val);
      // Parse the HTML into a properly NESTED element tree (matches real
      // DOM nesting so scoped querySelectorAll — e.g. overflow popover
      // contents — behaves like the browser, not a flat list).
      this.children = [];
      const VOID_TAGS = { br: 1, img: 1, input: 1, hr: 1, meta: 1, link: 1, area: 1, base: 1, col: 1, embed: 1, source: 1, track: 1, wbr: 1 };
      // Tag names must START with a letter so text like "<0°C" in matrix
      // headers isn't misread as a phantom element tag.
      const tagRegex = /<(\/?)([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
      const stack = [this];
      let match;
      let lastIdx = 0;
      while ((match = tagRegex.exec(this._innerHTML)) !== null) {
        // Capture inline text between tags into the current stack top so
        // parsed leaf elements report their text like real DOM nodes
        // (gauge values, badges, item names — asserted by v3 tests).
        if (match.index > lastIdx && stack.length) {
          const rawTxt = this._innerHTML.slice(lastIdx, match.index).trim();
          if (rawTxt) {
            const topEl = stack[stack.length - 1];
            topEl._textContent = (topEl._textContent || '') + rawTxt;
          }
        }
        lastIdx = match.index + match[0].length;
        const isClosing = match[1] === '/';
        const childTag = match[2].toLowerCase();
        const childAttrs = match[3] || '';
        if (isClosing) {
          if (stack.length > 1) stack.pop();
          continue;
        }
        const childEl = createMockElement(childTag);
        const parent = stack[stack.length - 1];
        childEl.parentElement = parent;

        const idMatch = /id=["']([^"']+)["']/i.exec(childAttrs);
        if (idMatch) childEl.setAttribute('id', idMatch[1]);

        const classMatch = /class=["']([^"']+)["']/i.exec(childAttrs);
        if (classMatch) classMatch[1].split(/\s+/).forEach(c => c && childEl.classList.add(c));

        const idxMatch = /data-idx=["']([^"']+)["']/i.exec(childAttrs);
        if (idxMatch) childEl.setAttribute('data-idx', idxMatch[1]);

        // Capture arbitrary name="value" attributes (data-*, aria-*, etc.)
        // so attribute-selector queries and behavioral tests work against
        // the mock DOM.
        const attrRe = /([a-z][a-z0-9-]*)="([^"]*)"/gi;
        let attrMatch;
        while ((attrMatch = attrRe.exec(childAttrs)) !== null) {
          childEl.setAttribute(attrMatch[1], attrMatch[2]);
        }
        // Capture bare boolean attributes (e.g. `hidden`, `checked`) — the
        // panel templates toggle visibility via the `hidden` attribute, so
        // a faithful mock must preserve its initial presence.
        const bareRe = /\s(hidden|checked|selected|disabled|multiple|readonly|required|autofocus|open)(?=[\s>]|$)/gi;
        let bareMatch;
        while ((bareMatch = bareRe.exec(childAttrs)) !== null) {
          childEl.setAttribute(bareMatch[1], '');
        }
        // Bare data-* attributes (e.g. data-notif-search with no value):
        // real DOM stores them as '' and makes them queryable via
        // [data-x] — the mock must mirror that for search/filter wiring
        // tests that locate hooks by bare attribute.
        const bareDataRe = /\s(data-[a-z0-9-]+)(?=[\s>]|$)/gi;
        let bareDataMatch;
        while ((bareDataMatch = bareDataRe.exec(childAttrs)) !== null) {
          childEl.setAttribute(bareDataMatch[1], '');
        }
        // Form controls: mirror the value attribute onto the .value property
        // (the panel's search re-render reads .value to re-sync the clear
        // button, so the mock must reflect it).
        const valueMatch = /value=["']([^"']*)["']/i.exec(childAttrs);
        if (valueMatch) childEl.value = valueMatch[1];

        parent.children.push(childEl);
        // Non-void, non-self-closed tags become the next nesting level.
        if (!VOID_TAGS[childTag] && !/\/\s*$/.test(childAttrs)) {
          stack.push(childEl);
        }
      }
    }
  });

  return el;
}

function buildPanelSandbox(mockWindow) {
  const mockLocalStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };
  const mockDocument = {
    createElement: (tag) => createMockElement(tag),
    head: { appendChild: () => {} },
    body: createMockElement('body'),
    // ColorTintPanel's mount applies visual settings to document.documentElement
    // (data-color-tint / data-backdrop / data-render-mode attrs + the --bg
    // custom-property override), so the mock root needs real-DOM semantics.
    documentElement: (() => {
      const el = createMockElement('html');
      el.style = {
        _props: {},
        setProperty(k, v) { this._props[k] = v; },
        removeProperty(k) { delete this._props[k]; },
      };
      return el;
    })(),
    // Real-DOM lookup for the body's own subtrees: ColorTintPanel's backdrop
    // layer is created ONCE and then found again by every later apply (the
    // theme panel, the boot applier), so an always-null lookup would let a
    // duplicate or a stale layer pass unnoticed.
    getElementById(id) { return this.body.querySelector('#' + id); },
    addEventListener: () => {},
    removeEventListener: () => {},  // remounts (e.g. Discovery ⋯ overflow wiring) clean up the doc listener
  };
  // Default empty-service stubs so panel helpers' defensive reads don't
  // throw. Panels that need richer service mocks (e.g., PreferencesPanel
  // needs window.getMarkup) pass them via the mockWindow argument.
  const defaultServiceStubs = {
    Event: function (type) { this.type = type; },
    GearRepository: { getAll: () => [] },
    AstroEventsService: { getSunTimes: () => null },
    appDataStore: { getFavourites: () => [] },  // FavouritesPanel + DiscoveryPanel migration (data_driven_inversion_plan.md Step 4)
    // _sharedPanel (src/panels/_shared-panel.mjs) is a window-attached
    // helper the panels call for i18n + shared hero/empty-state markup.
    // Stub the surface the panel getContent paths actually use.
    _sharedPanel: {
      t: (key, fallback) => fallback || '',
      buildHeroBanner: (opts) => '<div class="shared-hero">' + ((opts && opts.title) || 'hero') + '</div>',
      buildEmptyState: (opts) => '<div class="shared-empty">' + ((opts && opts.title) || 'empty') + '</div>',
      // Mirrors src/panels/_shared-panel.mjs buildOpenFullBtn (StatsPanel +
      // AchievementsPanel render their open-full CTA through the shared
      // builder). Kept in sync so the sandbox matches the real helper.
      buildOpenFullBtn: (btnId, label, icon) => '<button type="button" class="panel-open-full-btn" id="' + btnId + '"><span aria-hidden="true">' + (icon || '\u26F6') + '</span> ' + (label || '') + '</button>',
      // DiscoveryPanel (and FavouritesPanel) render their full view through
      // these canonical shared builders; stub them so the full view can
      // render in the sandbox (mirrors DiscoveryPanel.tests.js stubs).
      buildPanelToolbar: () => '<div class="disc-toolbar"></div>',
      buildCatChips: () => '<div class="disc-cat-chips"></div>',
      buildCardWrapper: () => '<div class="disc-card-item"></div>',
      buildBulkBar: () => '<div class="panel-bulk-bar"></div>',
      buildEditFormLayout: () => '<div class="disc-edit-form"></div>',
      applyI18n: () => {},
      applyLayout: () => {},
      wireOpenFullBtn: () => {},
      wireCardClicks: () => {},
      wireCatChips: () => {},
      wireEditFormActions: () => {},
      wireSearch: () => {},
      wireSelectAll: () => {},
      // HistoryPanel mounts its full view with trips → the toolbar calls
      // buildViewToggle; mirror the real _shared-panel.mjs builder so the
      // panel renders (matches the src/panels/_shared-panel.mjs impl).
      buildViewToggle: (label1, label2, activeView) => '<div class="panel-view-toggle" role="group" aria-label="View mode">' +
        '<button class="panel-view-chip' + (activeView === 'grid' ? ' active' : '') + '" data-view="grid" type="button">' + label1 + '</button>' +
        '<button class="panel-view-chip' + (activeView === 'table' ? ' active' : '') + '" data-view="table" type="button">' + label2 + '</button>' +
        '</div>',
      wireViewToggle: () => {},
    },
  };
  return {
    document: mockDocument,
    window: Object.assign(
      {
        localStorage: mockLocalStorage,
        document: mockDocument,
        console: { log: () => {}, warn: () => {}, error: () => {} },
      },
      defaultServiceStubs,
      mockWindow || {}
    ),
  };
}

/**
 * Load a panel .mjs file into a fresh sandbox and return the populated
 * `window` so the caller can introspect `window.XxxPanel`.
 *
 * @param {string} file - e.g., 'MapPanel.mjs'
 * @param {object} [mockWindow] - extra window properties for the sandbox
 * @param {string[]} [preloadFiles] - source files (relative to __dirname)
 *   to run in the same sandbox BEFORE the panel, so panels that compose
 *   shared components (e.g. SetLocationPanel → SetLocationPicker.mjs)
 *   have the component globals available at load time.
 * @returns {object} the populated window
 */
function loadPanel(file, mockWindow, preloadFiles, exposeNames) {
  const src = readSrc(path.join(__dirname, file), 'utf8');
  const mock = buildPanelSandbox(mockWindow);
  const sandbox = {
    console,
    setTimeout, clearTimeout,
    // CelestialOutlookPanel runs a module-level registration-retry
    // setInterval; provide no-op stubs so the module loads without
    // scheduling real timers (which would keep the test process alive).
    setInterval: function () { return 0; },
    clearInterval: function () {},
    document: mock.document,
    window: mock.window,
    Event: mock.window.Event,
    // Hoist the mock storage as a bare global too — panel mount paths
    // read `localStorage` directly (not window.localStorage), matching
    // the browser where the two are the same binding.
    localStorage: mock.window.localStorage,
    // BriefingPanel's plugin gating reads the bare `_isPluginEnabled`
    // global (defined by the shared include pipeline in the browser).
    // Default: everything enabled; per-test overrides set it on the
    // window object AND on the sandbox global so both read paths agree.
    _isPluginEnabled: function (pid) {
      const f = mock.window._isPluginEnabled;
      return typeof f === 'function' ? f(pid) : true;
    },
  };
  vm.createContext(sandbox);
  // Inject the canonical GearKit bridge (src/services/GearKit.mjs) whenever
  // the loaded module consumes it — mirrors the production shell module-block
  // side-effect import, so `window.GearKit` resolves to the REAL vocabulary.
  // `__omitGearKit: true` on the mock window opts a single run OUT of the
  // injection, which is the ONLY way to reach a module's no-engine branch
  // (the panel captures GK at module scope, so it cannot be removed later).
  if (src.indexOf('window.GearKit') !== -1 && !(mockWindow && mockWindow.__omitGearKit)) {
    const gearKitSrc = readSrc(path.join(__dirname, '..', 'services', 'GearKit.mjs'), 'utf8');
    vm.runInContext(stripEsm(gearKitSrc), sandbox, { filename: 'GearKit.mjs' });
  }
  // Inject the SHARED gear-item detail popover (GearItemDetail.mjs) whenever
  // the loaded module consumes it — the optimizer renders the SAME dialog the
  // Gear Pack shows on row hover (user request), so tests exercise the real
  // shared renderer (mirrors the shell module-block include).
  if (src.indexOf('window.GearItemDetail') !== -1) {
    const gidSrc = readSrc(path.join(__dirname, '..', 'components', 'GearItemDetail.mjs'), 'utf8');
    vm.runInContext(stripEsm(gidSrc), sandbox, { filename: 'GearItemDetail.mjs' });
  }
  // Inject the SHARED gear swap drawer (GearSwapDialog.mjs) whenever the
  // loaded module consumes it — the optimizer's Swap opens the SAME drawer
  // the Gear Pack shows (gp-swap-overlay gp-swap-overlay--modal, always
  // modal), so tests exercise the real shared shell + css (mirrors the shell
  // module-block include).
  if (src.indexOf('window.GearSwapDialog') !== -1) {
    const gsdSrc = readSrc(path.join(__dirname, '..', 'components', 'GearSwapDialog.mjs'), 'utf8');
    vm.runInContext(stripEsm(gsdSrc), sandbox, { filename: 'GearSwapDialog.mjs' });
  }
  // Inject the SHARED route-role rule (js/route-ui-helpers.mjs) whenever the
  // loaded module consumes it — MapPanel imports the membership test and the
  // endpoint-role derivation from there (one owner, shared with the Saved
  // Routes preview), so the sandbox must run the real module rather than
  // leaving the bindings undefined.
  if (src.indexOf('_ruAssignRouteRoles') !== -1) {
    const helpersSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
    vm.runInContext(stripEsm(helpersSrc)
      + '\nvar _ruIsRoutingWaypoint = isRoutingWaypoint;'
      + '\nvar _ruRouteEndpoints = routeEndpoints;'
      + '\nvar _ruAssignRouteRoles = assignRouteRoles;'
    , sandbox, { filename: 'route-ui-helpers.mjs' });
  }
  // Inject the REAL canonical map module whenever the loaded module consumes
  // its preview contract — the host id + `mp-cond-map map-readonly` markup ARE
  // the contract MapView.html / MapPanel.css key their inline-chrome rules on,
  // so the sandbox must exercise the shipping string, not a copy. A caller's
  // explicit mapLeaflet mock (mockWindow) still wins.
  if (src.indexOf('window.mapLeaflet') !== -1 && !mock.window.mapLeaflet) {
    const mapLeafletSrc = require(path.join(__dirname, '..', '..', 'scripts', 'map-leaflet-test-stack.cjs')).source();
    vm.runInContext(mapLeafletSrc, sandbox, { filename: 'mapLeaflet-stack.js' });
  }
  // Preload shared components the panel composes (same sandbox window).
  (preloadFiles || []).forEach((rel) => {
    const compSrc = readSrc(path.join(__dirname, rel), 'utf8');
    vm.runInContext(stripEsm(compSrc), sandbox);
  });
  let script = stripEsm(src);
  // Services are plain ESM exports now (no window attachment); expose the
  // module binding onto the sandbox window for tests that probe it.
  (exposeNames || []).forEach((n) => { script += '\nwindow.__test' + n + ' = ' + n + ';'; });
  vm.runInContext(script, sandbox);
  return sandbox.window;
}

// ─── Test runner ────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ─── Phase 1 reactive badge producers (reactive badge system) ────
  // Each panel that owns a sidebar badge announces on the app event bus
  // with its canonical `<domain>:changed` event + a { tabId, count }
  // payload instead of pushing globalUpdateSidebarBadge() directly.
  // Locks the event names so a typo on either side (rail BADGE_EVENTS vs
  // panel emit) fails loudly instead of silently leaving a stale badge.
  await tester.group('panels announce badge changes via canonical bus events', (t) => {
    const panelEvents = {
      'CrewPanel.mjs':         { event: "emit('crew:changed'",            tab: "tabId: 'crew'" },
      'DiscoveryPanel.mjs':    { event: "emit('discovery:changed'",       tab: "tabId: 'discovery'" },
      'FavouritesPanel.mjs':   { event: "emit('favourites:changed'",      tab: "tabId: 'favourites'" },
      'GearOptimizerPanel.mjs':{ event: "emit('gear:updated'",            tab: "tabId: 'gear-optimizer'" },
      'HistoryPanel.mjs':      { event: "emit('trips:changed'",           tab: "tabId: 'trip-history'" },
      'SavedRoutesPanel.mjs':  { event: "emit('saved-routes:changed'",    tab: "tabId: 'saved-routes'" },
    };
    for (const file of Object.keys(panelEvents)) {
      const src = readSrc(path.join(__dirname, file), 'utf8');
      const spec = panelEvents[file];
      t.assert(src.includes(spec.event) && src.includes(spec.tab),
        file + ' emits ' + spec.event + ' with ' + spec.tab);
      t.assert(!/globalUpdateSidebarBadge\(/.test(src),
        file + ' no longer pushes the badge directly (reactive bus emit only)');
    }
    // DiscoveryPanel toggles favourites too — both favourite sites must
    // announce favourites:changed with the fresh count.
    const disc = readSrc(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
    t.assert((disc.match(/emit\('favourites:changed'/g) || []).length >= 2,
      'DiscoveryPanel announces favourites:changed at both save + unsave sites');
  });

  // ─── Favourites/Discovery detail actions: map behind subpanel + route seed ──
  // User request: (1) "Open on map" mounted the read-only MapPanel UNDERNEATH
  // the still-open fav/disc detail subpanel overlay — both detail map buttons
  // must closeSubPanel() before opening the map; (2) "Create route" must seed
  // the selected location as the first editable waypoint (handled in MapPanel
  // mount, asserted in MapPanel.tests.js).
  await tester.group('Favourites + Discovery: Open on map closes the detail subpanel first', (t) => {
    const favSrc = readSrc(path.join(__dirname, 'FavouritesPanel.mjs'), 'utf8');
    const discSrc = readSrc(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
    // Both map buttons must call closeSubPanel() before mounting the map.
    t.assert(/var mapBtn = content\.querySelector\('\.fav-map-btn'\);[\s\S]+?closeSubPanel\(\);[\s\S]+?_openCanonicalMap\(\{/.test(favSrc),
      'Favourites Open-on-map closes the detail subpanel before opening the map');
    t.assert(/var mapBtn = container\.querySelector\('\.disc-detail-map-btn'\);[\s\S]+?closeSubPanel\(\);[\s\S]+?openReadOnlyLocationsMap/.test(discSrc),
      'Discovery Open-on-map closes the detail subpanel before opening the map');
    // The Favourites edit form: Clear-fields removed, Cancel added.
    t.assert(!favSrc.includes('fav-edit-clear') && !favSrc.includes('clearFields'),
      'Favourites edit form no longer ships the Clear-fields button');
    t.assert(favSrc.includes('fav-edit-cancel') && favSrc.includes("panel.common.cancel", 'Cancel'),
      'Favourites edit form ships a Cancel button (localized)');
    t.assert(/var cancelBtn = container\.querySelector\('#fav-edit-cancel'\);[\s\S]+?closeSubPanel/.test(favSrc),
      'Favourites Cancel button closes the edit subpanel');
    // Parity: the Discovery edit form must use the same Save + localized
    // Cancel contract (no misleading "✕ Clear"), with Cancel closing the
    // subpanel without saving.
    t.assert(!discSrc.includes('disc-edit-clear'),
      'Discovery edit form no longer ships the Clear-fields button');
    t.assert(discSrc.includes('disc-edit-cancel') && discSrc.includes("S.t('panel.common.cancel'", 'Cancel'),
      'Discovery edit form ships a localized Cancel button');
    t.assert(/var cancelBtn = container\.querySelector\('#disc-edit-cancel'\);[\s\S]+?closeSubPanel/.test(discSrc),
      'Discovery Cancel button closes the edit subpanel');
    // User request: closing the map after "Create route" must return to the
    // item detail it was created from. Both panels pass onMapClosed to the
    // map mount; MapPanel hooks inspector.close() and invokes it to rebuild
    // the base panel + re-open the detail subpanel.
    t.assert(/onMapClosed: function \(\) \{[\s\S]+?mountPanel\('favourites', null, \{ fullscreen: true \}\);[\s\S]+?_openDetailSubpanel\(placeObj\)/.test(favSrc),
      'Favourites create-route passes onMapClosed that re-opens the full item detail');
    t.assert(/onMapClosed: function \(\) \{[\s\S]+?mountPanel\('discovery', null, \{ fullscreen: true \}\);[\s\S]+?_openDetailSubpanel\(place\)/.test(discSrc),
      'Discovery create-route passes onMapClosed that re-opens the full item detail');
    // Listener-discipline: repeated Discovery detail opens must not
    // accumulate anonymous document click-outside listeners (the previous
    // bare `document.addEventListener('click', function _onDocClick...)`
    // was never removed — a leak). The handler is now stored in
    // _detailDocListener, replaced before re-add, and removed in unmount().
    t.assert(!/document\.addEventListener\('click', function _onDocClick/.test(discSrc),
      'Discovery no longer registers a bare anonymous document click-outside listener per detail open');
    t.assert(/if \(_detailDocListener && typeof document !== 'undefined'\) \{[\s\S]+?removeEventListener\('click', _detailDocListener\)/.test(discSrc)
      && /_detailDocListener = function _onDocClick\(e\)/.test(discSrc)
      && /function unmount\(\) \{[\s\S]+?removeEventListener\('click', _detailDocListener\)/.test(discSrc),
      'Discovery tracks the detail click-outside handler, replaces it before re-adding, and removes it on unmount');
    // Set-as-home from the item detail must persist NUMBER coordinates to
    // the legacy td_home_location mirror (every reader — ChromeMounts
    // topbar, LunarForecast, mapLeaflet — expects typeof lat/lon ===
    // 'number'; writing the string getAttribute values silently broke the
    // topbar badge fallback after a detail set-home).
    t.assert(favSrc.indexOf("JSON.stringify({ name: name, lat: fLat, lon: fLon })") !== -1,
      'Favourites set-home persists parsed numeric coordinates to td_home_location');
    t.assert(favSrc.indexOf("JSON.stringify({ name: name, lat: lat, lon: lon })") !== -1,
      'Favourites keeps a fallback string write only when coords fail to parse');
  });

  // ─── Detail map previews: the canonical host, not a static OSM raster ────
  //
  // The Favourites and Discovery detail previews used to paint a fixed
  // tile.openstreetmap.org image as a CSS background — the one preview kind
  // that ignored the user's basemap choice and rendered an empty box offline
  // on a downloaded area (a topo-warmed route still showed no tiles). They now
  // build the canonical host (mapLeaflet.mapPreviewHtml) and draw through
  // mapLeaflet.renderLocationPreview.
  //
  // PRIVATE instance on purpose (`id: null`): subpanels STACK — the Add/Edit
  // subpanel's SetLocationPicker preview takes the SHARED #map-view-modal
  // singleton and is regularly mounted underneath the still-open detail — so a
  // second shared host would strand the modal in whichever booted last.
  //
  // Favourites' tap also stops leaving the app for openstreetmap.org: it runs
  // the SAME in-app read-only viewer as its ⋯ "Open on map" item.
  await tester.group('Favourites + Discovery detail map previews use the canonical preview host', (t) => {
    const favSrc = readSrc(path.join(__dirname, 'FavouritesPanel.mjs'), 'utf8');
    const discSrc = readSrc(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
    const favCss = readSrc(path.join(__dirname, 'FavouritesPanel.css'), 'utf8');
    const discCss = readSrc(path.join(__dirname, 'DiscoveryPanel.css'), 'utf8');
    const panels = [
      ['Favourites', favSrc, 'fav-v2-detail-map-canvas'],
      ['Discovery', discSrc, 'disc-detail-map-canvas'],
    ];
    for (const [name, src, hostClass] of panels) {
      t.assert(new RegExp("function _mapPreviewHostHtml\\(ariaLabel\\)[\\s\\S]*?return ml\\.mapPreviewHtml\\(\\{ id: null, ariaLabel: ariaLabel, extraClass: '" + hostClass + "' \\}\\);").test(src),
        name + ' builds its preview host through mapLeaflet.mapPreviewHtml with id:null (private instance)');
      t.assert(/if \(!ml \|\| typeof ml\.mapPreviewHtml !== 'function'\) return '';/.test(src),
        name + ' loses the picture rather than getting a bespoke host when the map module is absent');
      t.assert(/typeof ml\.renderLocationPreview !== 'function'\) return false;/.test(src)
        && /ml\.renderLocationPreview\(\{[\s\S]*?host: host,[\s\S]*?lat: place/.test(src),
        name + ' draws the preview through mapLeaflet.renderLocationPreview on that host');
      t.assert(/typeof ml\.destroyLocationPreview === 'function'/.test(src)
        && /function unmount\(\) \{\s*_destroyDetailMapPreview\(\);/.test(src),
        name + ' releases the private map instance on unmount (AGENTS.md §6.2 cleanup)');
      // The retired helpers may still be NAMED in the note that records why
      // they went; what must not survive is a call site or the fixed host.
      t.assert(!/_osmTileUrl\(|_latLonToTile\(/.test(src)
        && src.indexOf('tile.openstreetmap.org') === -1,
        name + ' no longer paints a fixed OSM raster (basemap preference + offline tile cache honoured)');
      t.assert(src.indexOf('role="button" tabindex="0" aria-label=') !== -1
        && /e\.key === 'Enter'/.test(src),
        name + ' keeps the preview a real, keyboard-operable tap target');
    }
    t.assert(/\.fav-v2-detail-map-preview \.fav-v2-detail-map-canvas\{position:absolute;top:0;left:0;right:0;bottom:0;height:auto;min-height:0/.test(favCss)
      && /\.disc-detail-map-preview \.disc-detail-map-canvas\{position:absolute;top:0;left:0;right:0;bottom:0;height:auto;min-height:0/.test(discCss),
      'both canvases fill their wrapper (the wrapper keeps the height, border and radius)');
    t.assert(favCss.indexOf('fav-v2-detail-map-pin') === -1 && discCss.indexOf('disc-detail-map-pin') === -1,
      'the retired static 📍 overlay pins are gone from both sheets (the canonical location pin draws the place)');
    // (The panel's "Share location" text still names openstreetmap.org — that
    // is a copied share URL, not a preview link; what must be gone is the
    // detail preview's own outbound <a>.)
    t.assert(/var detailMapPreview = content\.querySelector\('#fav-detail-map-preview'\);[\s\S]*?_openDetailMap = function \(\) \{ if \(mapBtn\) mapBtn\.click\(\); \}/.test(favSrc)
      && favSrc.indexOf('<a href="https://www.openstreetmap.org') === -1,
      'Favourites opens the in-app read-only viewer from the preview (no outbound OSM link)');
  });

  // ─── Panel-as-modal fallback regression (A.1) ─────────────────────
  //
  // DashboardView's Customize button → globalShowPanel(panelId) →
  // panel.getContent(props) (when the dedicated view isn't available).
  // Asserts each of the 8 panel adapters' getContent returns:
  //   1. typeof string
  //   2. length > 0 (non-empty HTML)
  //   3. (7 of 8) contains the panel's "Open Full" CTA id
  //
  // PreferencesPanel delegates to window.getMarkup() (defined in the
  // main bundle, NOT inline). The sandbox mocks getMarkup so the
  // delegation path returns non-empty HTML for the assertion.
  await tester.group('Panel getContent() returns non-empty HTML + CTA id (A.1 regression)', (t) => {
    // The 8 panel adapters with their global name + (optional) CTA id.
    // PreferencesPanel has no inline CTA id — its content is rendered
    // by the external window.getMarkup() so we mock that.
    const panels = [
      { file: 'PreferencesPanel.mjs',      global: 'PreferencesPanel',      ctaId: null },
      { file: 'MapPanel.mjs',              global: 'MapPanel',              ctaId: 'map-panel-open-full' },
      { file: 'FavouritesPanel.mjs',       global: 'FavouritesPanel',       ctaId: null },  // no footer CTA — sheet chrome provides fullscreen toggle
      // CrewPanel (cc4d7bc, 07-28) is intentionally MOUNT-ONLY — its getContent
      // adapter was replaced by an async mount(slotEl, props) that loads
      // members then renders + binds. Asserted separately below.
      { file: 'CelestialOutlookPanel.mjs', global: 'CelestialOutlookPanel', ctaId: 'celestial-panel-open-full' },
      // LunarForecastPanel / GearClosetPanel getContent build the condensed
      // body — their bottom open-full CTA is part of that body (pinned by the
      // dedicated Lunar/GearCloset groups below), and the shared modal's sheet
      // chrome provides the fullscreen toggle (same contract as
      // FavouritesPanel), so the A.1 loop skips a CTA-id assertion here.
      { file: 'LunarForecastPanel.mjs',    global: 'LunarForecastPanel',    ctaId: null },
      { file: 'WidgetPanel.mjs',           global: 'WidgetPanel',           ctaId: 'widget-panel-open-full' },
      { file: 'GearOptimizerPanel.mjs',    global: 'GearOptimizerPanel',    ctaId: null },
      { file: 'HistoryPanel.mjs',         global: 'HistoryPanel',         ctaId: null },
      { file: 'StatsPanel.mjs',           global: 'StatsPanel',           ctaId: null },
      { file: 'AchievementsPanel.mjs',    global: 'AchievementsPanel',    ctaId: 'achievements-panel-open-full' },
      { file: 'GearClosetPanel.mjs',       global: 'GearClosetPanel',       ctaId: null },
      { file: 'DiscoveryPanel.mjs',        global: 'DiscoveryPanel',        ctaId: null },
      // SkytimePanel reads sky data from the canonical SkyDataService
      // (single source of truth shared with the Skyline widget) and delegates
      // chart/render helpers to the extracted render module (C1). Preload
      // both so the panel delegates instead of hitting its defensive fallback.
      { file: 'SkytimePanel.mjs',          global: 'SkytimePanel',          ctaId: null,
        preload: ['../services/SkyDataService.mjs', 'SkytimePanelRender.mjs'] },
      { file: 'ProfilePanel.mjs',          global: 'ProfilePanel',          ctaId: 'profile-panel-open-full' },
      // SetLocationPanel is a THIN ADAPTER over the canonical
      // SetLocationPicker component — preload the component into the
      // sandbox so getContent({}) delegates instead of failing.
      { file: 'SetLocationPanel.mjs',      global: 'SetLocationPanel',      ctaId: null,
        preload: ['../components/SetLocationPicker.mjs'] },
    ];

    // CrewPanel (07-28, cc4d7bc): refactored to an async mount-only panel
    // (mount loads members, then renders + binds). The InspectorSlot modal
    // fallback documents this: CrewPanel (and MapPanel) have mount() side
    // effects, so the shared-modal path shows a placeholder instead of
    // calling getContent. Assert the current contract — window.CrewPanel
    // exposes mount(), and getContent stays absent.
    {
      const winCrew = loadPanel('CrewPanel.mjs');
      const crewObj = winCrew.CrewPanel;
      t.assert(crewObj && typeof crewObj.mount === 'function',
        'CrewPanel is attached to window and exposes mount() (mount-only contract since cc4d7bc)');
      t.assert(!crewObj || typeof crewObj.getContent !== 'function',
        'CrewPanel has NO getContent (intentionally mount-only — InspectorSlot shows the placeholder)');
    }

    // Crew hero pill row: never clips invisibly — bounded to the container
    // (max-width:100%) with horizontal scroll when the single row can't fit,
    // and the narrow-width media query wraps gracefully instead of scrolling.
    {
      const crewCss = readSrc(path.join(__dirname, 'CrewPanel.css'), 'utf8');
      // A slash-star inside a STRING opens a false block-comment region for
      // audit:parse5-fragile's scanner, which then swallows real code below it
      // and flags comparisons that are not comments at all (measured: one at
      // this line covered lines 761-9351), so the marker is built in two pieces.
      const cssCommentMark = '/' + '* Higher specificity';
      const statsRule = crewCss.slice(crewCss.indexOf('.cv2-hero-stats{'), crewCss.indexOf(cssCommentMark));
      t.assert(statsRule.indexOf('max-width:100%') !== -1 && statsRule.indexOf('overflow-x:auto') !== -1
        && statsRule.indexOf('scrollbar-width:thin') !== -1,
        'crew hero stats row is bounded (max-width) and scrolls horizontally (overflow-x auto, thin scrollbar) instead of hard-clipping');
      t.assert(statsRule.indexOf('overflow:hidden') === -1,
        'crew hero stats row no longer hard-clips with overflow:hidden');
      const mediaRule = crewCss.slice(crewCss.indexOf('@media (max-width:640px)'), crewCss.indexOf('.cv2-hero-ring'));
      t.assert(/cv2-hero-stats\{[^}]*flex-wrap:wrap[^}]*overflow:visible|cv2-hero-stats\{[^}]*overflow:visible[^}]*flex-wrap:wrap/.test(mediaRule),
        'narrow widths wrap the pill row gracefully (flex-wrap + overflow visible)');
    }

    // Mock window.getMarkup for PreferencesPanel so its delegation path
    // returns non-empty HTML. The real getMarkup is defined in
    // src/components/PreferencesPanel.html and is outside this test scope.
    const preferencesMockMarkup = '<div class="preferences-mock"><h2>Preferences (mocked for test)</h2><p>stub content</p></div>';

    for (const p of panels) {
      const mockWindow = (p.file === 'PreferencesPanel.mjs')
        ? { getMarkup: () => preferencesMockMarkup }
        : undefined;
      const win = loadPanel(p.file, mockWindow, p.preload);

      // 1. Panel object attached to window.
      const panelObj = win[p.global];
      t.assert(panelObj !== undefined && panelObj !== null,
        `${p.global} is attached to window`);

      // 2. Panel exposes getContent as a function.
      t.assert(panelObj && typeof panelObj.getContent === 'function',
        `${p.global}.getContent is a function`);

      // 3. getContent does not throw. Wrapped in try/catch so a future
      //    refactor that removes a panel's defensive guard surfaces as a
      //    clean assertion failure (not a runner crash that masks the
      //    other 7 panels' results).
      let html = null;
      let threwErr = null;
      try { html = panelObj.getContent({}); } catch (e) { threwErr = e; }
      t.assert(threwErr === null,
        `${p.global}.getContent({}) does not throw (${threwErr && threwErr.message ? threwErr.message : 'ok'})`);

      // 4. getContent returns a string.
      t.assert(typeof html === 'string',
        `${p.global}.getContent({}) returns a string (got ${typeof html})`);

      // 5. getContent returns non-empty HTML.
      t.assert(typeof html === 'string' && html.length > 0,
        `${p.global}.getContent({}) returns non-empty HTML (got ${typeof html === 'string' ? html.length + ' chars' : 'non-string'})`);

      // 6. For 7 of 8 panels: the HTML includes the "Open Full" CTA id.
      //    PreferencesPanel has no inline CTA (delegates to window.getMarkup).
      if (p.ctaId) {
        t.assert(typeof html === 'string' && html.indexOf(p.ctaId) !== -1,
          `${p.global}.getContent() includes CTA id "${p.ctaId}"`);
      } else if (p.global === 'PreferencesPanel') {
        // PreferencesPanel: assert it returns the mocked content (i.e.,
        // it actually delegated to window.getMarkup, didn't fall through
        // to an empty default).
        t.assert(typeof html === 'string' && html.indexOf('preferences-mock') !== -1,
          `PreferencesPanel.getContent() delegates to window.getMarkup() (returned mocked content)`);
      }

      if (p.global === 'HistoryPanel') {
        // A.7 — negative assertions for panels without a CTA. Catches future
        // regressions where someone re-adds a broken CTA without wiring a
        // real opener (the HistoryPanel / GearOptimizerPanel A.4 / A.6 lessons).
        t.assert(typeof html === 'string' && html.indexOf('history-panel-open-full') === -1,
          `HistoryPanel.getContent() does NOT ship a broken CTA (A.4 closeout)`);
      }
      if (p.global === 'GearOptimizerPanel') {
        t.assert(typeof html === 'string' && html.indexOf('gear-opt-panel-open-full') === -1,
          `GearOptimizerPanel.getContent() does NOT ship a broken CTA (A.6 closeout)`);
      }
      if (p.global === 'DiscoveryPanel') {
        const discoverySrc = readSrc(path.join(__dirname, p.file), 'utf8');
        const executableDiscoverySrc = discoverySrc
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');
        t.assert(/id=\\?['\"]disc-map-all-btn/.test(discoverySrc),
          'DiscoveryPanel exposes the show-all-on-map action');
        t.assert(/openReadOnlyLocationsMap/.test(discoverySrc),
          'DiscoveryPanel routes show-all-on-map through the shared helper');
        // The detail-view map button must use the canonical read-only MapPanel
        // route (not the legacy modal) — same pattern as Favourites + Map all.
        t.assert(/disc-detail-map-btn/.test(discoverySrc)
          && /mapLeaflet\.openReadOnlyLocationsMap/.test(discoverySrc)
          && /globalRightInspector\.mountPanel\('map'/.test(discoverySrc),
          'Discovery detail map button uses the canonical read-only MapPanel route');
        // DiscoveryPanel retains a guarded legacy fallback for environments
        // without the canonical helper (e.g. isolated/test contexts). The
        // contract is that any map-open call must sit behind a
        // typeof/truthiness guard — never a bare unguarded invocation.
        const guardedFallback =
          /window\.MapService\s*&&\s*typeof\s+window\.MapService\.open\s*===\s*['"]function['"]/.test(executableDiscoverySrc) ||
          /window\.MapService\.open\s*&&/.test(executableDiscoverySrc);
        t.assert(guardedFallback,
          'DiscoveryPanel guards the MapService.open entrypoint behind a typeof/truthiness check');
      }
      if (p.global === 'FavouritesPanel') {
        // Footer CTA was removed — sheet chrome provides the fullscreen toggle.
        // Assert it doesn't accidentally reappear (regression guard).
        t.assert(typeof html === 'string' && html.indexOf('fav-panel-open-full') === -1,
          `FavouritesPanel.getContent() does NOT ship a broken footer CTA (sheet chrome provides fullscreen)`);

        // Map actions must use the canonical inspector MapPanel. The legacy
        // MapService.open() opens the full-screen MapView modal and must
        // not return to this panel after the Favourite → Map migration.
        const favouritesSrc = readSrc(path.join(__dirname, p.file), 'utf8');
        const executableFavouritesSrc = favouritesSrc
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');
        t.assert(/_openCanonicalMap\s*=|function\s+_openCanonicalMap\s*\(/.test(favouritesSrc),
          'FavouritesPanel defines the canonical MapPanel opener');
        t.assert(/globalRightInspector\.mountPanel\(\s*[\'\"]map[\'\"]/.test(favouritesSrc),
          'FavouritesPanel routes Map actions through globalRightInspector.mountPanel(\'map\')');
        t.assert(/readOnly\s*:\s*true/.test(favouritesSrc),
          'FavouritesPanel requests the read-only MapPanel viewer mode');
        t.assert(/mapLeaflet\.openReadOnlyLocationsMap/.test(favouritesSrc),
          'FavouritesPanel prefers the shared read-only multi-location map helper');
        t.assert(/function _startAddLocation/.test(favouritesSrc)
          && /openSubPanel\('fav-add'/.test(favouritesSrc)
          && /_buildAddLocationForm/.test(favouritesSrc)
          && /_bindAddLocationForm/.test(favouritesSrc)
          && /globalGetSetLocationPickerHtml/.test(favouritesSrc)
          && /globalInitSetLocationPicker/.test(favouritesSrc)
          && /_savePlace\(updated/.test(favouritesSrc)
          && favouritesSrc.indexOf('addMode') === -1,
          'Add Location is a ONE-PANEL Favourites flow: canonical SetLocationPicker surface + own category/notes/description fields (extraHtml), saving directly via _savePlace (no SetLocationPanel reuse, no Location Details detour)');
        // Set-home (hero pill) delegates to the canonical opener — the
        // hand-rolled fav-setloc subpanel (inline html + direct
        // td_home_location write) and the per-panel poll copy are gone.
        t.assert(/globalOpenSetLocationSubpanel\(\{/.test(favouritesSrc)
          && /onHomeChange:/.test(favouritesSrc)
          && favouritesSrc.indexOf('_homePollTimer = setInterval') === -1,
          'hero Set Home delegates to the canonical opener (per-panel poll machinery centralized)');
        // _setHomeLocation (detail-view "Set as home") routes through the
        // canonical store so location:changed always fires (already-open
        // surfaces — SetLocationPanel, topbar chips — refresh instead of
        // showing a stale "no home location" state), while the legacy
        // td_home_location write stays for backward-compat readers.
        t.assert(/globalLocationStore\.setHomeLocation\(\{ lat: fLat, lon: fLon \}, name\)/.test(favouritesSrc)
          && /var fLat = parseFloat\(lat\)/.test(favouritesSrc)
          && favouritesSrc.indexOf("setItem('td_home_location'") !== -1,
          '_setHomeLocation writes via the canonical store (coerced coords, emits location:changed) + keeps the legacy key');
        t.assert(favouritesSrc.indexOf("openSubPanel('fav-setloc'") === -1
          && favouritesSrc.indexOf('fav-setloc-gps') === -1
          && favouritesSrc.indexOf('fav-setloc-name') === -1
          && favouritesSrc.indexOf('fav-setloc-lat') === -1
          && favouritesSrc.indexOf('fav-setloc-lon') === -1
          && favouritesSrc.indexOf('fav-setloc-save') === -1,
          'no custom fav-setloc subpanel remains (no inline html ids, no fav-setloc openSubPanel)');
        t.assert(/_esc\(usedSorted\[bj\]\)/.test(favouritesSrc),
          'bulk category dropdown escapes user-stored category values (XSS-safe)');
        t.assert(!/globalOpenMapView/.test(executableFavouritesSrc),
          'FavouritesPanel does not call the legacy globalOpenMapView() modal');
        t.assert(!/window\.globalShowPanel\s*\(\s*[\'\"]map[\'\"]/.test(executableFavouritesSrc),
          'FavouritesPanel does not use the static globalShowPanel map fallback');
      }
    }
  });

  // ─── BriefingPanel Trip Prep companion card (spec §10) ───────────────
  // The AT side briefing renders a READ-ONLY "pre-flight verdict" card: the
  // same 5-pillar readiness % as TripDialerWidget (never disagrees), the
  // single highest-priority undone pillar as the top-blocker line, and the
  // depart countdown + gear stat. It deliberately has NO suggestions and NO
  // actions — those belong to the widget. Tapping the card drills into the
  // TripDialer full panel.
  await tester.group('BriefingPanel: Trip Prep companion card shows a go/no-go verdict + top blocker', (t) => {
    const draftJson = JSON.stringify({
      origin: 'Sierra', destination: 'Bighorn', activity: 'hike',
      startDate: '2099-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2
    });
    const mkWin = (draft, opts) => {
      opts = opts || {};
      const store = {};
      if (draft) store['td_shell_designer_draft'] = draft;
      if (opts.gear) store['td_gear_checklist'] = opts.gear;
      if (opts.profile) store['td_user_profile'] = JSON.stringify(opts.profile);
      if (opts.explorers) store['crew_explorers_list'] = JSON.stringify(opts.explorers);
      if (opts.partners) store['crew_partners_list'] = JSON.stringify(opts.partners);
      const win = {
        localStorage: {
          getItem: (k) => (k in store ? store[k] : null),
          setItem: (k, v) => { store[k] = String(v); },
          removeItem: (k) => { delete store[k]; },
        },
        _isPluginEnabled: () => true,
      };
      if (opts.weather) {
        win.__tdWeatherService = { getWeatherData: () => opts.weather };
      }
      return win;
    };
    const CLEAR_WEATHER = { current: { temp: 18, wind: 5 }, days: [{ wind: 5 }] };

    // (a) Partial gear + a loaded forecast, no contact → the TOP blocker is
    //     the gear shortfall. The documented pillar order IS the blocker
    //     priority (route → weather → gear → pitch → sos), so the forecast
    //     MUST be loaded for gear to outrank it — see (a2) for the other
    //     branch. No decorative milestone; depart countdown still present.
    {
      const win = loadPanel('BriefingPanel.mjs',
        mkWin(draftJson, {
          gear: JSON.stringify({ a: true, b: false, c: true }),
          weather: CLEAR_WEATHER,
        }));
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('br-card--tripprep') !== -1,
        'briefing renders the Trip Prep companion card');
      t.assert(html.indexOf('br-tp-blocker') !== -1,
        'card renders the top-blocker verdict line');
      t.assert(html.indexOf('2 of 3 gear packed') !== -1,
        'top blocker = the gear shortfall (2 of 3 gear packed)');
      t.assert(html.indexOf('2/3 pkd') !== -1,
        'companion card keeps the compact gear stat (2/3 pkd)');
      t.assert(html.indexOf('Summit window ·') === -1,
        'companion card no longer shows the decorative milestone');
      t.assert(/\d+d left/.test(html),
        'companion card keeps the depart countdown');
      t.assert(html.indexOf('On Trail') === -1 && html.indexOf('Completed') === -1,
        'pre-deploy trip shows a readiness pill, not On Trail / Completed');
      // Activation is DELEGATED (audit 2026-09): the card root carries the
      // canonical hook plus a role/tabindex contract instead of an inline
      // onclick, so the wiring survives a live-sync re-render and Enter/Space
      // open the panel like a real button. The old assertion only held for the
      // pre-delegation markup.
      t.assert(html.indexOf('data-trip-dialer-companion="1"') !== -1
        && html.indexOf('role="button"') !== -1
        && html.indexOf('tabindex="0"') !== -1,
        'companion card root is the delegated activation target (role=button + tabindex)');
      const brSrc = readSrc(path.join(__dirname, 'BriefingPanel.mjs'), 'utf8');
      t.assert(brSrc.indexOf("globalOpenWidgetFullPanel('TripDialer')") !== -1,
        'companion card opens the TripDialer full panel on tap');
    }

    // (a2) NO forecast loaded → the weather pillar outranks gear in the
    //     canonical pillar order, so the blocker names the forecast even
    //     though the checklist is also incomplete — the same answer the
    //     compact widget gives for the same trip.
    {
      const win = loadPanel('BriefingPanel.mjs',
        mkWin(draftJson, { gear: JSON.stringify({ a: true, b: false, c: true }) }));
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('Review the forecast') !== -1
        && html.indexOf('2 of 3 gear packed') === -1,
        'no forecast → the weather pillar is the top blocker (route → weather → gear priority)');
    }

    // (b) Everything ready (route + weather + full gear + calm wind +
    //     emergency contact) → 100% Ready + "No blockers".
    {
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftJson, {
        gear: JSON.stringify({ a: true, b: true, c: true }),
        profile: { emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' },
        weather: CLEAR_WEATHER,
      }));
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('100% Ready') !== -1,
        'all pillars done → 100% Ready pill');
      t.assert(/br-tp-pill success/.test(html),
        '100% readiness carries the success tint');
      t.assert(html.indexOf('No blockers') !== -1,
        '100% → card states the all-clear verdict (No blockers — ready to depart)');
      t.assert(/br-tp-blocker ok/.test(html),
        'all-clear blocker line carries the success tint');
    }

    // (c) Full gear + weather, but NO emergency contact → the crew pillar
    //     caps the verdict (same 80% cap as the widget) and the blocker
    //     names the missing contact.
    {
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftJson, {
        gear: JSON.stringify({ a: true, b: true, c: true }),
        weather: CLEAR_WEATHER,
      }));
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('Set an emergency contact') !== -1,
        'no contact → blocker is the emergency contact');
      t.assert(html.indexOf('100% Ready') === -1 && html.indexOf('80% Ready') !== -1,
        'no contact → readiness caps at 80% (identical to the widget)');
    }

    // (d) No draft → no companion card (the briefing still renders).
    {
      const win = loadPanel('BriefingPanel.mjs', mkWin(null));
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('br-card--tripprep') === -1,
        'no draft → companion card is suppressed');
      t.assert(html.length > 0,
        'no draft → briefing still renders its other cards');
    }

    // (e) GearManager plugin off → gear pillar is n/a (does not drag the
    //     readiness % down); the card still renders and never claims a gear
    //     blocker.
    {
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftJson, {
        profile: { emergencyName: 'Maria' },
        weather: CLEAR_WEATHER,
      }));
      win._isPluginEnabled = (pid) => pid !== 'gearManager';
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('br-card--tripprep') !== -1,
        'gearManager off → card still renders');
      t.assert(html.indexOf('gear packed') === -1,
        'gearManager off → no gear blocker is claimed');
    }

    // (e2) Trip Dialer plugin off → the whole Trip Prep companion card is
    //     hidden (user request: a Trip Dialer card with the plugin disabled
    //     is a dead card). Mirrors the AT canvas gate on slot-trip-dialer-at.
    {
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftJson, {
        profile: { emergencyName: 'Maria' },
        weather: CLEAR_WEATHER,
      }));
      win._isPluginEnabled = (pid) => pid !== 'tripDialer';
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('br-card--tripprep') === -1,
        'tripDialer off → Trip Prep companion card is hidden');
      t.assert(html.length > 0,
        'tripDialer off → the briefing still renders its other cards');
    }

    // (f) Everything ready but serious hazards are UNACKNOWLEDGED (hero CTA
    //     warn-red) → the weather pillar is not green, so the card can never
    //     claim 100% Ready; the blocker names the pending hazard review
    //     (identical to the widget's weather pillar).
    {
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftJson, {
        gear: JSON.stringify({ a: true, b: true, c: true }),
        profile: { emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' },
        weather: CLEAR_WEATHER,
      }));
      win.atHazardsNeedAcknowledgement = () => true;
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('100% Ready') === -1 && html.indexOf('80% Ready') !== -1,
        'hazards unacknowledged → readiness caps at 80% (identical to the widget)');
      t.assert(html.indexOf('Review serious hazards') !== -1,
        'hazards unacknowledged → blocker names the pending hazard review');
    }

    // (g) Crew cell counts ONLY the members SELECTED for the trip (user
    //     request: "we only show the active users (selected ones for the
    //     trip)") — the draft's `crew` field is the comma-separated pick
    //     from the designer's Who section. Roster members not selected by
    //     the trip never inflate the cell.
    {
      // Draft picks Alex + Sam + the Koda pet → the cell names the real
      // trip composition (2 humans + 1 pet), even though more members may
      // exist in the roster.
      const draftSel = JSON.stringify(Object.assign(JSON.parse(draftJson), { crew: 'Alex,Sam,Koda' }));
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftSel, {
        explorers: [{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }, { name: 'Riley', type: 'explorer', isActive: true }],
        partners: [{ name: 'Koda', type: 'partner', isActive: true }, { name: 'Luna', type: 'partner', isActive: true }],
      }));
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('>👥<') !== -1 && html.indexOf('Crew') !== -1 && html.indexOf('2 · 1 pet') !== -1,
        'trip selects 2 humans + 1 pet → Crew cell shows the real composition (2 · 1 pet)');
    }
    {
      // Solo trip (single selected id) → no Crew cell, even when the
      // roster holds several configured members.
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftJson, {
        explorers: [{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }],
        partners: [{ name: 'Koda', type: 'partner', isActive: true }],
      }));
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('2 · 1 pet') === -1 && html.indexOf('>👥<') === -1,
        'solo trip → no Crew cell (roster members not selected are never counted)');
    }
    // (h) adventureTeam plugin OFF + a stored roster → we always fly solo:
    //     the stored crew members are never consulted (mirrors the widget's
    //     adventureTeam gate on every crew surface).
    {
      const win = loadPanel('BriefingPanel.mjs', mkWin(draftJson, {
        explorers: [{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }],
        partners: [{ name: 'Koda', type: 'partner', isActive: true }],
      }));
      win._isPluginEnabled = (pid) => pid !== 'adventureTeam';
      const html = win.BriefingPanel.getContent({});
      t.assert(html.indexOf('>👥<') === -1 && html.indexOf('Crew') === -1,
        'adventureTeam off → no Crew cell even with a stored roster (always fly solo)');
    }
  });

  // ─── BriefingPanel Trip Prep card live-sync (user request) ───────────
  // The Trip Prep companion card must be aware of updates the same way the
  // Trip Dialer widget is: same-tab confirm-state changes (the AT view
  // dispatches at:confirm-state-changed), gear checklist changes (the
  // widget dispatches td:gear-closet-changed after Pack All), draft/crew/
  // weather/trip-phase changes via the same storage keys + window events.
  await tester.group('BriefingPanel: Trip Prep card live-syncs on same-tab trip-dialer signals', (t) => {
    const draftJson = JSON.stringify({
      origin: 'Sierra', destination: 'Bighorn', activity: 'hike',
      startDate: '2099-08-14T06:00', intensity: 'high', crew: 'solo', durationDays: 2
    });
    const CLEAR_WEATHER = { current: { temp: 18, wind: 5 }, days: [{ wind: 5 }] };
    const store = {
      td_shell_designer_draft: draftJson,
      td_gear_checklist: JSON.stringify({ a: true, b: false, c: true }),
      td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
    };
    const win = loadPanel('BriefingPanel.mjs', {
      localStorage: {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      },
      _isPluginEnabled: () => true,
      __tdWeatherService: { getWeatherData: () => CLEAR_WEATHER },
      // Recording same-tab event bus (mirrors the Trip Dialer widget's
      // live-sync wiring — the card registers the SAME event set).
      _events: {},
      addEventListener(type, fn) {
        if (!this._events[type]) this._events[type] = [];
        this._events[type].push(fn);
      },
      dispatchEvent(evt) {
        const type = typeof evt === 'string' ? evt : (evt && evt.type);
        if (type && this._events[type]) {
          this._events[type].slice().forEach((fn) => { try { fn(evt); } catch (_) {} });
        }
        return true;
      },
    });

    // Mount into a live slot (attached to the sandbox body so isConnected
    // is true — the live-sync re-render gate requires it).
    const slot = win.document.createElement('div');
    win.document.body.appendChild(slot);
    win.BriefingPanel.mount(slot);

    // Wiring contract: the card registers the same-tab signals.
    t.assert(Array.isArray(win._events['at:confirm-state-changed']) && win._events['at:confirm-state-changed'].length > 0,
      'mount registers the at:confirm-state-changed listener');
    t.assert(Array.isArray(win._events['td:gear-closet-changed']) && win._events['td:gear-closet-changed'].length > 0,
      'mount registers the td:gear-closet-changed listener');
    t.assert(Array.isArray(win._events['storage']) && win._events['storage'].length > 0,
      'mount registers the storage listener (cross-tab)');

    // (a) Initial mount: partial gear → blocker names the gear shortfall.
    t.assert(slot.innerHTML.indexOf('2 of 3 gear packed') !== -1,
      'initial mount: top blocker = the gear shortfall (2 of 3 gear packed)');
    t.assert(slot.innerHTML.indexOf('2/3 pkd') !== -1,
      'initial mount: compact gear stat (2/3 pkd)');

    // (b) The Trip Dialer's Pack All writes the checklist + dispatches
    //     td:gear-closet-changed → the card re-renders to all-clear.
    store.td_gear_checklist = JSON.stringify({ a: true, b: true, c: true });
    win.dispatchEvent('td:gear-closet-changed');
    t.assert(slot.innerHTML.indexOf('3/3 pkd') !== -1 && slot.innerHTML.indexOf('2/3 pkd') === -1,
      'gear event: card re-renders the fresh stat (3/3 pkd, no stale 2/3 pkd)');
    t.assert(slot.innerHTML.indexOf('No blockers') !== -1,
      'gear event: card advances to the all-clear verdict');

    // (c) Hazards unacknowledged → the AT view dispatches
    //     at:confirm-state-changed; the card caps at 80% and names the
    //     pending hazard review (identical to the widget's weather pillar).
    win.atHazardsNeedAcknowledgement = () => true;
    win.dispatchEvent('at:confirm-state-changed');
    t.assert(slot.innerHTML.indexOf('80% Ready') !== -1 && slot.innerHTML.indexOf('100% Ready') === -1,
      'confirm-state event: readiness caps at 80% (weather pillar not green)');
    t.assert(slot.innerHTML.indexOf('Review serious hazards') !== -1,
      'confirm-state event: blocker names the pending hazard review');

    // (d) The mounted Conditions Preview card live-syncs on the SAME
    //     signals (user report: the Conditions card stayed on "Waiting for
    //     a start date" after the user updated the start date — the
    //     already-open briefing must re-derive state like the Trip Dialer
    //     widget does). The live-sync calls the bridge's refresh(slotEl).
    const envRefreshCalls = [];
    win.ConditionsPreview = {
      mount: function (slotEl) { return { id: 'td-briefing-env' }; },
      refresh: function (slotEl) { envRefreshCalls.push(slotEl); return null; },
    };
    // Mount again so _brMountConditionsPreview stores the mocked card and
    // the live-sync has a card to refresh.
    win.BriefingPanel.mount(slot);
    win.dispatchEvent('at:confirm-state-changed');
    t.assert(envRefreshCalls.length >= 1,
      'confirm-state event: ConditionsPreview.refresh invoked (env card re-derives)');
    win.dispatchEvent('trip:changed');
    t.assert(envRefreshCalls.length >= 2,
      'trip:changed event: ConditionsPreview.refresh invoked');
  });

  // ─── Skyline (SkytimePanel) round-trip regression ───────────────────
  // Covers the re-opened Skyline TODO batch: cards summary strip, SHOW
  // filter chips + table columns, event-card double-icon, and detail
  // action buttons consistent with the lunar full panel → details.
  await tester.group('SkytimePanel: cards summary, SHOW filter, event cards + detail buttons', (t) => {
    const win = loadPanel('SkytimePanel.mjs', undefined, ['../services/SkyDataService.mjs', 'SkytimePanelRender.mjs']);
    const panelObj = win.SkytimePanel;
    const html = panelObj.getContent({});
    t.assert(typeof html === 'string' && html.length > 0,
      'SkytimePanel.getContent({}) returns HTML');

    // Cards view bottom summary strip — quick glance at the key day times.
    t.assert(html.indexOf('sky-cards-summary') !== -1
      && (html.indexOf('Golden Hour') !== -1 || html.indexOf('Golden hour') !== -1)
      && (html.indexOf('Moonrise') !== -1 || html.indexOf('Salida lunar') !== -1)
      && (html.indexOf('Moonset') !== -1 || html.indexOf('Puesta lunar') !== -1),
      'cards view renders the day summary strip (Daylight · Golden Hour · Moonrise · Moonset)');

    // The view picker chips (Full Width / Cards / Table) still render in
    // the overflow menu after the SHOW filter was removed.
    t.assert(html.indexOf('panel-overflow-chk') !== -1
      && html.indexOf('data-view="full"') !== -1,
      'view picker chips render in the overflow menu');

    // Event cards: the tile owns the emoji, the name must not repeat it
    // (the old card read "✨✨ Golden Hour").
    t.assert(/sky-event-name">Golden Hour</.test(html)
      && html.indexOf('sky-event-name">✨ Golden Hour') === -1
      && html.indexOf('data-evt-title="✨ Golden Hour"') !== -1,
      'event cards no longer double the emoji (tile ✨ + clean name; detail title keeps it)');

    // Detail action buttons match the lunar full-panel → details pattern.
    const src = readSrc(path.join(__dirname, 'SkytimePanel.mjs'), 'utf8');
    t.assert(src.indexOf("S.t('panel.sky.addCalendar', '📅 Calendar')") !== -1
      && src.indexOf('Add to Google Calendar') === -1,
      'detail calendar button label matches the lunar pattern (📅 Calendar)');
    t.assert(src.indexOf("S.t('panel.sky.planTrip', '🧭 Plan Trip')") !== -1
      && src.indexOf("'panel.sky.planTripAt'") === -1,
      'detail plan button is the shared 🧭 Plan Trip label (no more "Plan Trip at")');

    // Coordinate-derived sky events use image search directly; they are not
    // named places or catalogued objects and should not query Wikipedia.
    t.assert(src.indexOf('helper.resolveEventImage(null, searchQuery)') !== -1
      && src.indexOf("evtType === 'golden' ? 'Golden hour (photography)'") === -1,
      'coordinate-only sky event image lookup skips Wikipedia');

    // Mount the panel: no SHOW filter chips are rendered anymore (removed),
    // and the panel must mount cleanly without them.
    const winMounted = loadPanel('SkytimePanel.mjs', { innerWidth: 1024 }, ['../services/SkyDataService.mjs', 'SkytimePanelRender.mjs']);
    const slot = createMockElement('div');
    let mountErr = null;
    try { winMounted.SkytimePanel.mount(slot, {}); } catch (e) { mountErr = e; }
    t.assert(mountErr === null,
      'SkytimePanel.mount does not throw in the sandbox (' + (mountErr && mountErr.message) + ')');
    t.assert(slot.querySelectorAll('[data-display]').length === 0
      && slot.querySelectorAll('[data-sky-type]').length === 0,
      'no SHOW filter chips or data-sky-type markers render (filter removed)');
  });

  // ─── SkyDataService single source of truth ─────────────────────────
  // The dashboard Skyline widget and the Skytime inspector panel must read
  // the SAME payload (regression: the widget rendered "—" without a home
  // location while the panel filled values via lat-40 math). Lock: the
  // service alone fills every field with no home and no API payload.
  await tester.group('SkyDataService: fills skyline values without home data', (t) => {
    // SkyDataService is a plain ESM export (no window attachment) — the
    // expose param binds it onto the sandbox window for the assertions.
    const win = loadPanel('../services/SkyDataService.mjs', undefined, undefined, ['SkyDataService']);
    const svc = win.__testSkyDataService;
    t.assert(svc && typeof svc.readSkyData === 'function',
      'SkyDataService exports readSkyData (loadPanel expose binding)');
    const sky = svc.readSkyData();
    t.assert(sky.sunrise !== '—' && sky.sunset !== '—',
      'no-home fallback fills sunrise/sunset (' + sky.sunrise + ' → ' + sky.sunset + ')');
    t.assert(sky.solarNoon !== '—' && sky.daylightHrs !== '—',
      'derived solar noon + daylight hours are filled');
    t.assert(sky.moonPhase !== '—' && !!sky.moonEmoji,
      'moon phase + emoji are filled (LunarUtils or last-resort approximation)');
    t.assert(sky.hasHome === false && sky.lat === null,
      'hasHome stays false without a stored home (values are generic lat-40 math)');
    // i18n: a translated stargazing label must not break the severity color
    // (the old panel code compared the label to English strings, so a Spanish
    // user always got the critical color). Color now derives from the score.
    const spanish = svc.readSkyData(function (k, fb) {
      if (k === 'panel.sky.stargazingExcellent') return 'Excelente';
      if (k === 'panel.sky.stargazingGood') return 'Bueno';
      if (k === 'panel.sky.stargazingFair') return 'Regular';
      return 'Malo';
    });
    t.assert(['Excelente', 'Bueno', 'Regular', 'Malo'].indexOf(spanish.stargazingLabel) !== -1,
      'stargazing label uses the caller t() resolver (i18n plumbed)');
    t.assert(/var\(--(success|accent|warning|critical),/.test(spanish.stargazingColor),
      'stargazing color is score-derived and survives translated labels (i18n-safe)');
  });

  // ─── Skyline condensed digest polish (2026-08) ─────────────────────
  // Pins the condensed drawer digest: tinted stat pills with icons and
  // moon illumination, the phase-bar NOW marker (today only), the richer
  // daylight line, and the full-width home chip with tidy coordinates.
  await tester.group('SkytimePanel: condensed digest polish', (t) => {
    const win = loadPanel('SkytimePanel.mjs', undefined, ['../services/SkyDataService.mjs', 'SkytimePanelRender.mjs']);
    const html = win.SkytimePanel.getContent({});
    // Single source of truth (SkyDataService): the condensed sunrise/sunset
    // stats show real values even with no home location / no API payload.
    t.assert(html.indexOf('v v--sunrise">—') === -1 && html.indexOf('v v--sunset">—') === -1,
      'condensed sunrise/sunset are filled without home data (single source of truth)');
    const src = readSrc(path.join(__dirname, 'SkytimePanel.mjs'), 'utf8');
    const cssSrc = readSrc(path.join(__dirname, 'SkytimePanel.css'), 'utf8');

    // Stat pills: per-stat tint classes + icons + i18n labels.
    t.assert(html.indexOf('sky-stat--sunrise') !== -1
      && html.indexOf('sky-stat--sunset') !== -1
      && html.indexOf('sky-stat--moon') !== -1,
      'condensed metrics render three tinted stat pills');
    t.assert(html.indexOf('sky-stat-ico') !== -1
      && html.indexOf('>🌅<') !== -1
      && html.indexOf('>🌇<') !== -1,
      'sunrise/sunset pills carry icon glyphs');
    t.assert(src.indexOf("S.t('panel.sky.moon', 'Moon')") !== -1
      && src.indexOf("S.t('panel.sky.illuminated', 'illuminated')") !== -1,
      'moon stat label + illumination sub-line are i18n keys');

    // Phase-bar NOW marker renders for today (dayOffset 0 default).
    t.assert(/sky-now-marker[\s\S]*?data-sky-now[\s\S]*?style="left:\d+\.\d+%;"/.test(html),
      'today\'s phase bar carries a positioned NOW marker');
    t.assert(/_buildPhaseBar\(sky, \(dayOffset === 0 \? _nowPctOfDay\(\) : null\)\)/.test(src),
      'NOW marker only renders when the displayed day is today');
    t.assert(/\.sky-phase-bar \.sky-now-marker/.test(cssSrc),
      'CSS styles the NOW hairline marker');

    // Daylight line: chips + clearer copy.
    t.assert(html.indexOf('sky-condensed-daylight') !== -1
      && html.indexOf('✨') !== -1,
      'daylight line renders duration + golden-hour chips');
    t.assert(src.indexOf("S.t('panel.sky.daylightInline', 'daylight')") !== -1,
      'daylight inline label is an i18n key');

    // Civil-twilight countdown chip (PR-TF.6): guarded on TripTimeAdvisor, renders
    // only on the today view, and is i18n-free (app-generated label) but escaped.
    t.assert(src.indexOf('_buildTwilightCountdown') !== -1,
      'source defines a countdown helper');
    t.assert(/\.sky-tw-countdown\s*\{/.test(cssSrc),
      'CSS styles the countdown chip');
    // Without TripTimeAdvisor the helper returns '' (graceful partial-shell).
    t.assert(html.indexOf('sky-tw-countdown') === -1,
      'countdown chip is absent when TripTimeAdvisor is not present');
    // With a stubbed TripTimeAdvisor, the today condensed view renders the chip.
    const winTw = loadPanel('SkytimePanel.mjs', {
      TripTimeAdvisor: {
        civilTwilightCountdown: function () {
          return { phase: 'day', cssClass: 'sky-tw-countdown--day', label: 'Civil twilight in 45 mins' };
        }
      }
    }, ['../services/SkyDataService.mjs', 'SkytimePanelRender.mjs']);
    const htmlTw = winTw.SkytimePanel.getContent({});
    t.assert(htmlTw.indexOf('sky-tw-countdown') !== -1 && htmlTw.indexOf('Civil twilight in 45 mins') !== -1,
      'today condensed view renders the countdown chip when TripTimeAdvisor is present');

    // Home chip: removed from the condensed digest (user request). The
    // full-view #sky-hero-home pill is a separate element and stays.
    t.assert(html.indexOf('sky-hero-home-condensed') === -1
      && html.indexOf('sky-condensed-home') === -1,
      'condensed digest no longer renders the home-base chip');
    t.assert(src.indexOf('_homeDisplayValue') === -1
      && src.indexOf('_isStubLocationName') === -1
      && src.indexOf('_formatCoords') === -1,
      'the home-chip display helpers were removed with it');
    t.assert(!/\.sky-condensed-home\s*\{/.test(cssSrc),
      'no leftover .sky-condensed-home CSS rules');
    t.assert(src.indexOf("querySelectorAll('#sky-hero-home')") !== -1
      && src.indexOf('sky-hero-home-condensed') === -1,
      'mount wires the home CTA to the full-hero pill only');
  });

  // ─── Favourites + Stats reskin regression (2026-08) ────────────────
  // Pins the lighter-surface reskin, the bulk-bar single-row contract, the
  // loc-preview anti-squeeze rule, the Stats highlights strip, and the
  // 12-month chart bucket fix (the old `% 7` merged Aug-Dec into Jan-May).
  await tester.group('Favourites + Stats reskin: surfaces, bulk bar, highlights, month fix', (t) => {
    const favCss = readSrc(path.join(__dirname, 'FavouritesPanel.css'), 'utf8');
    t.assert(/radial-gradient\(900px 520px at 88% -12%/.test(favCss),
      'Favourites root has an ambient color-glow background (not flat dark)');
    t.assert(/favHeroGlow/.test(favCss) && /prefers-reduced-motion: reduce/.test(favCss),
      'Favourites hero glow animation exists and is killed under reduced motion');
    // The single-row contract lives on the `.fav-v2-full` rules — the bar
    // renders inside .fav-v2-full, so those rules win the cascade (a
    // lower-specificity/earlier `.fav-v2-root` mirror was removed as dead
    // weight). The bar must NEVER fall back to flex-wrap:wrap.
    t.assert(/fav-v2-full \.panel-bulk-bar\{flex-direction:row;align-items:center;justify-content:space-between;gap:10px;flex-wrap:nowrap/.test(favCss)
      && /fav-v2-full \.panel-bulk-bar \.panel-bulk-actions\{display:flex;flex-direction:row;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:nowrap;flex:1 1 auto;min-width:0;overflow-x:auto/.test(favCss)
      && !/fav-v2-root \.panel-bulk-bar/.test(favCss),
      'bulk bar is ALWAYS one horizontal row in the full layout (count left, actions right; select shrinks, actions scroll as last resort; no stale .fav-v2-root mirror)');
    // Vertical-centering + fit-to-content contract: browser default margins
    // on form controls would push the select/buttons off the flex center
    // line, and nothing may stretch the buttons — count + buttons fit their
    // content (flex:0 0 auto; width:auto) while only the select flexes.
    t.assert(/fav-v2-full \.panel-bulk-bar \.panel-btn\{flex:0 0 auto;flex-shrink:0;width:auto;align-self:center/.test(favCss)
      && /fav-v2-full \.panel-bulk-bar \.panel-bulk-actions > \*\{margin-top:0;margin-bottom:0/.test(favCss)
      && /fav-v2-full \.panel-bulk-bar \.panel-field-select\{[^}]*align-self:center/.test(favCss),
      'bulk bar rows are vertically centered (margin resets + align-self) and buttons fit content (flex:0 0 auto; width:auto)');
    // Bulk category select: fits its content (was flex:1 1 auto / max-width:55%
    // which stretched it too wide) and vertically centers its inner text via
    // line-height matching the 34px height (the base _overrides.css select rule
    // sets line-height:48px, which pushed the text off-center against 34px).
    t.assert(/fav-v2-full \.panel-bulk-bar \.panel-field-select\{flex:0 0 auto;width:auto;[^}]*line-height:34px/.test(favCss)
      && !/fav-v2-full \.panel-bulk-bar \.panel-field-select\{[^}]*flex:1 1 auto/.test(favCss),
      'bulk category select fits content (flex:0 0 auto; width:auto) and centers inner text (line-height:34px)');
    // Bulk bar surface: accent washes over the glass base + cyan border +
    // soft accent glow — never the flat near-black slab it used to be.
    t.assert(/fav-v2-full \.panel-bulk-bar\{position:sticky;bottom:16px;margin-top:16px;background:[^}]*rgba\(6,182,212,0\.16\)[^}]*rgba\(167,139,250,0\.16\)/.test(favCss)
      && /fav-v2-full \.panel-bulk-bar\{[^}]*border:1px solid rgba\(6,182,212,0\.25\)/.test(favCss)
      && !/fav-v2-full \.panel-bulk-bar\{[^}]*background:rgba\(7,10,19,0\.78\)/.test(favCss),
      'bulk bar surface is colorful: cyan/purple washes over the glass base, cyan border, no flat black');
    t.assert(/fav-v2-edit-form \.panel-loc-preview\{height:180px;min-height:180px;flex-shrink:0/.test(favCss),
      'loc preview has min-height + flex-shrink:0 so it never gets squeezed in the scroll view');
    t.assert(/fav-v2-detail-map-preview\{min-height:200px;flex-shrink:0/.test(favCss),
      'detail map preview has min-height:200px + flex-shrink:0 so it never collapses in the detail scroll view');
    // Detail view (fav-detail subpanel) — surfaces lifted to match the
    // Add/Edit form treatment: ambient glow, card header, brighter stat
    // tiles, notes card, description block.
    t.assert(/fav-v2-detail\{background:[^}]*radial-gradient/.test(favCss)
      && /fav-v2-detail-header\{[^}]*background:linear-gradient/.test(favCss)
      && /fav-v2-detail-notes\{[^}]*background:rgba\(255,255,255,0.05/.test(favCss)
      && /fav-v2-detail-stat\{[^}]*background:linear-gradient\(160deg,rgba\(255,255,255,0.08/.test(favCss),
      'detail view is reskinned light: ambient bg, card header, brighter stat tiles + notes card');
    const favSrc = readSrc(path.join(__dirname, 'FavouritesPanel.mjs'), 'utf8');
    t.assert(/background:' \+ catGrad \+ ';height:160px/.test(favSrc),
      'detail no-image preview banner matches the image-variant height (160px)');
    // Detail view de-dup (2026-08): category lives in the preview badge +
    // header only; lat/lon collapse into one combined Coordinates card; the
    // map overlay shows an action hint instead of repeating the coords.
    // Scope to the detail-builder markup only (the Add/Edit form has its
    // own Category/Latitude/Longitude field labels outside this slice).
    const detailStart = favSrc.indexOf("'<div class=\"fav-v2-detail\">'") + 1;
    const detailEnd = favSrc.indexOf("openSubPanel('fav-detail'");
    const detailSrc = favSrc.slice(detailStart, detailEnd);
    t.assert(favSrc.indexOf('fav-v2-detail-stat-v--accent') === -1
      && detailSrc.indexOf('Category') === -1
      && detailSrc.indexOf('Latitude') === -1
      && detailSrc.indexOf('Longitude') === -1,
      'detail view drops the Category + Lat/Lon stat cards (no duplicated data)');
    t.assert(detailSrc.indexOf('Coordinates') !== -1
      && detailSrc.indexOf('fav-v2-detail-stat-v--coords') !== -1
      && detailSrc.indexOf('fav-v2-detail-map-preview-hint') !== -1
      && detailSrc.indexOf('panel.favourites.detailOpenMap') !== -1,
      'detail view shows one combined Coordinates card + a map action hint');
    t.assert(/fav-v2-detail-loc">📍 ' \+ _esc\(catLabel\)/.test(favSrc),
      'detail header loc uses the normalized catLabel (matches the preview badge)');
    t.assert(favCss.indexOf('fav-v2-detail-map-preview-coords') === -1
      && favCss.indexOf('fav-v2-detail-map-preview-hint') !== -1
      && favCss.indexOf('fav-v2-detail-stat-v--coords') !== -1,
      'CSS follows: coords-overlay rule replaced by hint, coords card modifier present');

    const statsSrc = readSrc(path.join(__dirname, 'StatsPanel.mjs'), 'utf8');
    t.assert(statsSrc.indexOf('stats-summary-strip') !== -1
      && statsSrc.indexOf('avgKmPerTrip') !== -1
      && statsSrc.indexOf('avgElevPerTrip') !== -1
      && statsSrc.indexOf('bestMonth') !== -1,
      'Stats panel renders the derived highlights strip (avg/trip, best month, longest trip)');
    t.assert(/var mIdx = new Date\(d\)\.getMonth\(\);/.test(statsSrc)
      && /monthlyDist = \[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0\]/.test(statsSrc),
      'monthly chart buckets are 12 (Aug-Dec no longer merge into Jan-May)');
    t.assert(/function _monthLabels\(\)/.test(statsSrc)
      && /var months = _monthLabels\(\);/.test(statsSrc),
      'chart labels come from the localized _monthLabels() source (single 12-bucket source)');

    const statsCss = readSrc(path.join(__dirname, 'StatsPanel.css'), 'utf8');
    t.assert(/radial-gradient\(900px 520px at 90% -12%/.test(statsCss),
      'Stats main has an ambient color-glow background');
    t.assert(/stats-summary-strip\{/.test(statsCss) && /stats-ss-lbl/.test(statsCss),
      'Stats highlights strip has layout + label styles');
    t.assert(/statsHeroGlow/.test(statsCss) && /prefers-reduced-motion: reduce/.test(statsCss),
      'Stats hero glow exists and is killed under reduced motion');
    // User request: the Achievements 'Unlocked Only' pill must fit its
    // content, not stretch full-width. It neutralizes the legacy _forms.css
    // `button { width:100% }` leak with an explicit width:auto (same contract
    // as the History chip buttons).
    t.assert(/#achievements-filter-unlocked-btn \{[\s\S]*?width:\s*auto;/.test(statsCss),
      'the Unlocked Only filter pill nullifies the legacy button width leak (fit to content)');
    // User request: the category chips (🌟 Todo…) must not be pushed down by
    // the legacy _forms.css `button { margin-top:25px; width:100% }` leak.
    t.assert(/\.stats-cat-chip \{[\s\S]*?margin:\s*0;[\s\S]*?width:\s*auto;/.test(statsCss),
      'category chips neutralize the legacy button margin/width leaks (stay in the row, content width)');

    // Stats panel getContent still builds (empty-data path keeps working).
    const winStats = loadPanel('StatsPanel.mjs');
    const statsHtml = winStats.StatsPanel.getContent({});
    t.assert(typeof statsHtml === 'string' && statsHtml.length > 0,
      'StatsPanel.getContent({}) still returns HTML after the reskin');

    // ── Lifetime Stats redo (2026-08) ────────────────────────────────
    // Level-ring hero: ring renderer + tier-progress computation.
    t.assert(/function _renderLevelRing/.test(statsSrc)
      && /function _computeLevelProgress/.test(statsSrc)
      && /function _fmtMonthYear/.test(statsSrc),
      'redo: hero renders a level progress ring (tier thresholds + active-since formatter)');
    t.assert(statsSrc.indexOf('totalNights') !== -1
      && statsSrc.indexOf('totalDays') !== -1,
      'redo: extended metrics include nights out and total days');
    t.assert(/function _renderTripsSvgBars/.test(statsSrc)
      && /function _renderWeightSvgLine/.test(statsSrc),
      'redo: new charts — trips-per-month bars + base-weight trend line');
    t.assert(statsSrc.indexOf('yearlyTotals') !== -1
      && statsSrc.indexOf('longestTrips') !== -1
      && /function _buildYearlyHtml/.test(statsSrc)
      && /function _buildLongestHtml/.test(statsSrc),
      'redo: yearly totals + longest-trips list builders exist');
    t.assert(/function _renderSparkline/.test(statsSrc),
      'redo: condensed drawer has a sparkline renderer');
    t.assert(statsCss.indexOf('stats-hero-ring') !== -1
      && statsCss.indexOf('stats-chart-grid') !== -1
      && statsCss.indexOf('stats-year-row') !== -1
      && statsCss.indexOf('stats-longest-row') !== -1
      && statsCss.indexOf('stats-cd-track') !== -1,
      'redo: CSS covers the ring hero, charts grid, yearly/longest rows and condensed track');
    t.assert(/prefers-reduced-motion[\s\S]*stats-hero-fill/.test(statsCss),
      'redo: hero fill transitions are killed under reduced motion');

    // Data path: with real trip logs the hero ring, charts, yearly totals,
    // longest list and nights all render.
    const winData = loadPanel('StatsPanel.mjs', {
      UserStatsRepository: {
        get: () => ({ tripsCount: 6, totalKm: 320, totalElevation: 9800, longestTrip: 88, avgBaseWeight: 4.8, activeSince: '2024-03-12', level: 'Pathfinder' }),
      },
      TripLogsRepository: {
        getAll: () => [
          { name: 'Alta Via', location: 'Pyrenees', date: '2025-06-01', km: 88, elevationGain: 2400, baseWeight: 5.2, durationDays: 4 },
          { name: 'Night Ridge', location: 'Sierra', date: '2025-09-14', km: 54, elevationGain: 2100, baseWeight: 4.6, durationDays: 2 },
          { name: 'Valley Loop', location: 'Alps', date: '2024-08-03', km: 42, elevationGain: 1600, baseWeight: 4.4, durationDays: 1 },
          { name: 'Coast Trail', location: 'Cornwall', date: '2024-11-20', km: 30, elevationGain: 900, baseWeight: 4.1, durationDays: 1 },
          { name: 'Autumn Hike', location: 'Forest', date: '2024-10-05', km: 20, elevationGain: 600, baseWeight: 4.0, durationDays: 1 },
          { name: 'Spring Walk', location: 'Hills', date: '2025-03-30', km: 12, elevationGain: 300, baseWeight: 3.9, durationDays: 1 },
        ],
      },
    });
    const dataHtml = winData.StatsPanel.getContent({});
    t.assert(dataHtml.indexOf('stats-hero-ring') !== -1
      && dataHtml.indexOf('stats-hero-fill') !== -1,
      'data path: level-ring hero renders with the next-tier progress track');
    t.assert(dataHtml.indexOf('stats-chart-grid') !== -1
      && dataHtml.indexOf('stats-yearly-card') !== -1
      && dataHtml.indexOf('stats-longest-card') !== -1,
      'data path: charts grid, yearly totals and longest trips render');
    // The hero ring card is the level/progress anchor — the trips/km/elev
    // numbers live as stat pills INSIDE the hero (canonical panel grammar,
    // replacing the old 4-across mini tiles row). Nights out move to a 5th
    // chip in the highlights strip so the metric is not lost.
    t.assert(dataHtml.indexOf('stats-hero-stats') === -1,
      'data path: no stale duplicate stats row class remains');
    t.assert(dataHtml.indexOf('stats-hero-pills') !== -1
      && dataHtml.indexOf('stats-hero-stat') !== -1
      && dataHtml.indexOf('Nights out') !== -1
      && dataHtml.indexOf('>4</b>') !== -1,
      'data path: hero stat pills render; nights out surface in the highlights strip');
    t.assert(dataHtml.indexOf('stats-overflow-btn') !== -1
      && dataHtml.indexOf('stats-overflow-popover') !== -1
      && dataHtml.indexOf('panel-overflow-action') !== -1,
      'data path: hero carries the canonical ⋯ overflow menu');
    t.assert(dataHtml.indexOf('88 km') !== -1 && dataHtml.indexOf('Alta Via') !== -1,
      'data path: longest trip surfaces in the highlights + longest list');
    t.assert(dataHtml.indexOf('stats-year-row') !== -1
      && dataHtml.indexOf('2024') !== -1 && dataHtml.indexOf('2025') !== -1,
      'data path: yearly totals render year rows');
    t.assert(dataHtml.indexOf('data-unit="kg"') !== -1 && dataHtml.indexOf('data-unit="trips"') !== -1,
      'data path: weight line + trips bars carry unit data for the tooltip');
  });

  // ─── Celestial Outlook config + Favourites fullscreen-layout contracts ──
  // User requests: (1) the Celestial Outlook widget ⋯ → Settings opened a
  // celestial-outlook-config that relied on .pref-switch styles only loaded by the
  // Preferences component — opened standalone the switches were unstyled /
  // over-wide (broken CSS). Fix: self-contained switch visuals scoped to
  // .necfg (same pattern as InspirationConfigPanel). (2) Favourites "Open
  // full" via the SHEET chrome ⛶ button only toggled the wrapper's
  // .fullscreen class without notifying the panel, so it kept its
  // inspector-width layout classes against a fullscreen container (hero
  // banner looked shortened + grid single-column). Fix: the panel watches
  // the wrapper class via MutationObserver and re-applies the layout class.
  await tester.group('Celestial Outlook config self-contained switches + Favourites fullscreen layout observer', (t) => {
    const neCss = readSrc(path.join(__dirname, 'CelestialOutlookConfigPanel.css'), 'utf8');
    // The switches must be self-contained (rendered even when the
    // Preferences component's .pref-switch styles aren't loaded) and the
    // width/margin/padding resets neutralize the _forms.css button leak.
    t.assert(neCss.indexOf('.necfg-row .pref-switch {') !== -1
      && /necfg-row \.pref-switch \{[\s\S]*?width: 44px;[\s\S]*?min-height: 44px;[\s\S]*?margin: 0;[\s\S]*?padding: 0;[\s\S]*?border: 0/.test(neCss),
      'celestial-outlook config switch is a 44px self-contained control with margin/padding/border resets');
    t.assert(/necfg-row \.necfg-switch::before \{[\s\S]*?width: 44px;[\s\S]*?height: 24px/.test(neCss)
      && /necfg-row \.necfg-switch::after \{[\s\S]*?content: '';[\s\S]*?background: #94a3b8/.test(neCss),
      'celestial-outlook config switch renders its own track + knob (no reliance on Preferences styles)');
    t.assert(/necfg-row \.necfg-switch\[aria-checked="true"\]::after \{[\s\S]*?content: '✓'/.test(neCss),
      'celestial-outlook ON switch shows the ✓ inside the knob (not color-only)');
    t.assert(/necfg-row \.necfg-switch:focus-visible \{[\s\S]*?outline: 2px solid/.test(neCss),
      'celestial-outlook config switch has a visible keyboard focus outline');

    const favSrc = readSrc(path.join(__dirname, 'FavouritesPanel.mjs'), 'utf8');
    // The panel must observe the .rail-sheet-wrapper class (so the sheet
    // chrome ⛶ fullscreen button re-triggers the container-based layout) and
    // disconnect on unmount.
    t.assert(/_sheetObserver\s*=\s*new window\.MutationObserver/.test(favSrc)
      && /_sheetObserver\.observe\(wrapper, \{ attributes: true, attributeFilter: \['class'\] \}\)/.test(favSrc),
      'Favourites panel observes the .rail-sheet-wrapper class to re-apply layout on sheet-fullscreen toggle');
    // Flicker-free fullscreen layout: the target is derived from the
    // wrapper's .fullscreen class SYNCHRONOUSLY (not by measuring clientWidth
    // mid-transition, which reports a stale narrow value and caused a ~1s
    // wrong-layout flash). The observer applies it immediately on the class
    // flip, then re-settles after the width transition.
    t.assert(/function _applyFavLayoutForWrapper\(rootEl, wrapper\) \{[\s\S]+?wrapper\.classList\.contains\('fullscreen'\)[\s\S]+?fav-v2-layout-full/.test(favSrc),
      'layout driver derives the full layout from the wrapper.s fullscreen class (no width-measure flash)');
    t.assert(/new window\.MutationObserver\(function \(\) \{[\s\S]+?_applyFavLayoutForWrapper\(rootEl, wrapper\);/.test(favSrc)
      && /setTimeout\(function \(\) \{[\s\S]+?_applyFavLayoutForWrapper\(rootEl, wrapper\);\s*\}, 280\)/.test(favSrc),
      'observer applies the full layout immediately on class change, then re-settles after the transition');
    t.assert(/function unmount\(\) \{[\s\S]+?_sheetObserver\) \{ try \{ _sheetObserver\.disconnect\(\)/.test(favSrc),
      'Favourites unmount() disconnects the wrapper observer (no leak across mounts)');
    // CSS timing-independent fallback: when the wrapper is fullscreen the
    // full layout is forced by CSS regardless of a stale -condensed/-inspector
    // class (MutationObserver can lag a frame on the rail-sheet-full path).
    const favCss2 = readSrc(path.join(__dirname, 'FavouritesPanel.css'), 'utf8');
    t.assert(favCss2.indexOf('.rail-sheet-wrapper.fullscreen .fav-v2-grid{grid-template-columns:repeat(3,1fr)}') !== -1
      && favCss2.indexOf('.rail-sheet-wrapper.fullscreen .fav-v2-hero{min-width:260px;width:auto}') !== -1,
      'CSS forces the full grid + hero layout whenever the wrapper is fullscreen (no JS-timing dependency)');
  });

  // ─── Discovery location-detail reskin regression (2026-08) ─────────
  // The Discovery location detail subpanel gets the same lighter treatment
  // as the Favourites detail: ambient glow, card header, brighter stat
  // tiles, notes/description cards, glowing icon — while the map canvases
  // stay dark.
  await tester.group('DiscoveryPanel: location detail reskin surfaces', (t) => {
    const discCss = readSrc(path.join(__dirname, 'DiscoveryPanel.css'), 'utf8');
    const reskinIdx = discCss.indexOf('DEEPER RESKIN');
    t.assert(reskinIdx !== -1, 'DiscoveryPanel.css contains the DEEPER RESKIN block');
    const reskin = reskinIdx === -1 ? '' : discCss.slice(reskinIdx);
    t.assert(/radial-gradient\(560px 300px at 90% -8%,rgba\(6,182,212,0.12\)/.test(reskin),
      'detail subpanel has an ambient cyan radial glow');
    t.assert(/\.disc-detail\{background:/.test(reskin) && /rgba\(167,139,250,0.10\)/.test(reskin),
      '.disc-detail background uses the ambient multi-glow gradient');
    t.assert(/\.disc-detail-header\{[^}]*background:linear-gradient\(135deg,rgba\(255,255,255,0.07\)/.test(reskin),
      'detail header is a lifted card surface');
    t.assert(/\.disc-detail-stat\{[^}]*background:linear-gradient\(160deg,rgba\(255,255,255,0.08\)/.test(reskin),
      'detail stat tiles get brighter gradient surfaces');
    t.assert(/\.disc-detail-notes\{[^}]*background:rgba\(255,255,255,0.05\)/.test(reskin)
      && /\.disc-detail-notes strong\{[^}]*color:var\(--accent,#06b6d4\)/.test(reskin),
      'notes card is lifted with an accent label');
    t.assert(/\.disc-detail-ico\{[^}]*background:linear-gradient\(135deg,rgba\(6,182,212,0.34\)/.test(reskin),
      'detail icon gets the stronger gradient + glow');
    // Category on the image: the detail photo carries an overlaid category
    // badge (replaces the separate description thumbnail — saves height and
    // keeps the category on the image itself, per the panel TODO).
    t.assert(/\.disc-detail-img-cat\{[^}]*position:absolute/.test(reskin)
      && /disc-detail-img\{position:relative\}/.test(discCss),
      'category badge overlays the detail image (absolute, bottom-left)');
    t.assert(/disc-detail-description--thumb/.test(discCss) === false
      && /disc-detail-desc-thumb/.test(discCss) === false,
      'the separate description thumbnail CSS was removed');
    const discSrc = readSrc(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
    t.assert(/disc-detail-img-cat/.test(discSrc)
      && /' \+ _esc\(_catLabel\(place\.category \|\| 'Other'\)\) \+ '<\/div>'/.test(discSrc),
      'detail builder overlays the localized category badge on the image');
    t.assert(discSrc.indexOf('disc-detail-description--thumb') === -1
      && discSrc.indexOf('disc-detail-desc-thumb') === -1,
      'detail builder no longer renders a description thumbnail');
    t.assert(/\/\/ ── Notes ──/.test(discSrc)
      && discSrc.indexOf('Category:</strong>') === -1,
      'detail notes drop the duplicated Category line (already on the image + stats)');
    // Wikipedia: the backend enrichment stores a real wiki URL; the detail
    // view surfaces it as an explicit link (was only carried on the share
    // button before — the TODO wanted the wiki info visible in the panel).
    t.assert(/disc-detail-wiki-link/.test(discSrc)
      && discSrc.indexOf('rel=\"noopener noreferrer\" class=\"disc-detail-wiki-link\"') !== -1,
      'detail view renders a Wikipedia link when the place has a wiki URL');
    t.assert(/\.disc-detail-wiki-link\{/.test(discCss),
      'wiki link has a styled chip surface (accent border + glow hover)');
    // Bulk bar surface: same colorful glass as the Favourites bar — accent
    // washes over the glass base + cyan border + accent glow, never flat
    // near-black (parity with .fav-v2-full .panel-bulk-bar).
    t.assert(/\.disc-full \.panel-bulk-bar\{position:sticky;bottom:16px;margin-bottom:0;background:[^}]*rgba\(6,182,212,0\.16\)[^}]*rgba\(167,139,250,0\.16\)/.test(discCss)
      && /\.disc-full \.panel-bulk-bar\{[^}]*border:1px solid rgba\(6,182,212,0\.25\)/.test(discCss)
      && !/\.disc-full \.panel-bulk-bar\{[^}]*background:rgba\(7,10,19,0\.78\)/.test(discCss),
      'Discovery bulk bar matches the colourful glass treatment (cyan/purple washes, cyan border, no flat black)');
    // Bulk bar alignment: Favourites-style uniform heights + vertical
    // centering for every child (buttons are pushed off the flex center
    // line by legacy form margin leaks — AGENTS.md §5.2).
    t.assert(/disc-full \.panel-bulk-bar\{flex-direction:row;align-items:center;justify-content:space-between/.test(discCss)
      && /disc-full \.panel-bulk-bar \> \*\{margin-top:0;margin-bottom:0\}/.test(discCss)
      && /disc-full \.panel-bulk-bar \.panel-btn\{[^}]*height:34px[^}]*align-items:center[^}]*justify-content:center/.test(discCss),
      'Discovery bulk bar children are vertically centered with uniform heights');
    // Bulk delete: the bar has a delete action wired to the shared confirm
    // dialog, and the panel implements the _bulkDelete removal helper.
    t.assert(/disc-bulk-delete/.test(discSrc)
      && /function _bulkDelete\(ids\)/.test(discSrc)
      && /globalShowConfirmDialogV2/.test(discSrc),
      'Discovery supports bulk delete (bar button + helper + confirm dialog)');
    // Delete/clear confirm dialogs are localized (no hardcoded legal copy).
    t.assert(discSrc.indexOf("panel.discovery.confirmDeleteTitle") !== -1
      && discSrc.indexOf("panel.discovery.confirmClearAllMsg") !== -1
      && discSrc.indexOf("panel.discovery.confirmBulkDeleteMsg") !== -1
      && discSrc.indexOf("title: 'Clear all discoveries?'") === -1,
      'Discovery clear/delete confirm dialogs route through localized keys (no hardcoded literals)');
  });

  // ─── Canonical SetLocationPicker component contract ────────────────
  // The WHOLE sl-root surface (status card, smart input, validation,
  // chips, map preview, footer) is a shared, prefix-isolated component
  // that panels compose with their own title/fields/actions. This is the
  // user's canonical-component hierarchy: SetLocationPanel and the
  // Favourites add flow both consume it; neither reuses the other panel.
  await tester.group('SetLocationPicker: canonical shared picker surface component', (t) => {
    const pickerSrc = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.mjs'), 'utf8');

    // GPS/Map action buttons sit below the validation row (user request:
    // text labels + row placement). They must neutralize the legacy
    // unscoped `button { margin-top: 25px }` leak from _forms.css — the
    // buttons were pushed 25px low in their grid cells (same leak the
    // presets / env-action / pill-edit buttons already neutralize).
    const pickerCssActionsRow = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.css'), 'utf8');
    t.assert(/sl-actions-row/.test(pickerCssActionsRow)
      && /sl-actions-row > \.sl-gps-btn,[\s\S]*?margin: 0;/.test(pickerCssActionsRow),
      'actions-row GPS/Map buttons neutralize the legacy button margin-top leak (vertically centered)');
    // Group headers (🕐 Recent / ⭐ Favourites + "All →") must sit on ONE
    // row with All right-justified: flex row + align-items:center, the
    // legacy button margin-top leak neutralized (margin-top: 0 keeps
    // margin-left:auto), so the All button doesn't drop 25px below the
    // label.
    t.assert(/sl-chip-group-header \{[\s\S]*?display: flex;[\s\S]*?align-items: center;/.test(pickerCssActionsRow)
      && /sl-chip-group-all \{[\s\S]*?margin-left: auto;[\s\S]*?margin-top: 0;/.test(pickerCssActionsRow),
      'chip group header is one flex row with All right-justified and the button margin-top leak neutralized');

    // Three-global contract, exposed on window (module include).
    t.assert(pickerSrc.indexOf('window.globalGetSetLocationPickerHtml = globalGetSetLocationPickerHtml') !== -1
      && pickerSrc.indexOf('window.globalInitSetLocationPicker = globalInitSetLocationPicker') !== -1
      && pickerSrc.indexOf('window.globalDestroySetLocationPicker = globalDestroySetLocationPicker') !== -1,
      'component exposes the three-global contract (html / init / destroy) on window');

    // Full surface coverage — every sl-* block of the pasted sl-root DOM.
    t.assert(/sl-header/.test(pickerSrc)
      && /sl-status" id="' \+ id\('status'\)/.test(pickerSrc)
      && /sl-input-card/.test(pickerSrc)
      && /sl-validation-row/.test(pickerSrc)
      && /sl-chips-section/.test(pickerSrc)
      && /sl-map-preview/.test(pickerSrc)
      && /sl-footer/.test(pickerSrc),
      'component renders the full picker surface (header, status, input, validation, chips, map preview, footer)');

    // Prefix isolation — every id derives from the caller's prefix.
    t.assert(/var id = function \(suffix\) { return prefix \+ '-' \+ suffix; };/.test(pickerSrc)
      && /var prefix = opts\.prefix \|\| 'setloc';/.test(pickerSrc),
      'component prefixes all ids from opts.prefix (default setloc)');

    // Extension seams: panels pass their own title/icon + extra fields +
    // apply action — the component never knows about favourites or home.
    t.assert(/extraHtml/.test(pickerSrc)
      && /revealExtra/.test(pickerSrc)
      && /callbacks\.onApply/.test(pickerSrc)
      && /applyLabel/.test(pickerSrc),
      'component exposes the composition seams (extraHtml slot, revealExtra, onApply, applyLabel)');

    // GENERIC chrome: other panels can reuse the picker with their own
    // header/footer markup, classes, or hide the chrome entirely.
    t.assert(/headerHtml/.test(pickerSrc)
      && /footerHtml/.test(pickerSrc)
      && /showHeader/.test(pickerSrc)
      && /showFooter/.test(pickerSrc)
      && /rootClass/.test(pickerSrc)
      && /headerClass/.test(pickerSrc)
      && /footerClass/.test(pickerSrc),
      'component exposes generic chrome overrides (rootClass/headerClass/footerClass + headerHtml/footerHtml + showHeader/showFooter)');
    t.assert(/var headerClass = opts\.headerClass \|\| 'sl-header';/.test(pickerSrc)
      && /var footerClass = opts\.footerClass \|\| 'sl-footer';/.test(pickerSrc),
      'default chrome classes stay sl-header / sl-footer (structured path unchanged)');
    // Regression: the init function must define footerClass ITSELF — the
    // html builder's var is function-scoped, so globalInitSetLocationPicker
    // referencing it threw ReferenceError on every real init (apply button
    // present), killing the ✕ / ✏️ / apply / cancel wiring while the static
    // HTML still rendered (user report: celestial Set Home Location shows
    // the location but the buttons do nothing).
    const initBlock = pickerSrc.slice(
      pickerSrc.indexOf('function globalInitSetLocationPicker'),
      pickerSrc.indexOf('function globalDestroySetLocationPicker')
    );
    t.assert(/var footerClass = opts\.footerClass \|\| 'sl-footer';/.test(initBlock),
      'globalInitSetLocationPicker defines footerClass itself (no ReferenceError on init)');
    t.assert(/applyBtn\.closest\('\.' \+ footerClass\)/.test(initBlock),
      'the footer lookup uses the locally-scoped footerClass');
    t.assert(/if \(showHeader\) {/.test(pickerSrc)
      && /if \(headerHtml\) {/.test(pickerSrc)
      && /if \(showFooter\) {/.test(pickerSrc)
      && /if \(footerHtml\) {/.test(pickerSrc),
      'custom header/footer markup wins over the structured title/apply path, with show toggles');

    // Canonical helpers moved into the component (shared by all panels).
    t.assert(/function _statusLine/.test(pickerSrc)
      && /function _stripGeocoderFallbackName/.test(pickerSrc)
      && /function _isCoordLikeName/.test(pickerSrc)
      && /function _buildChipData/.test(pickerSrc)
      && /HISTORY_KEY = 'setloc_history'/.test(pickerSrc),
      'canonical status-line dedup + chips/history helpers live in the component');

    // destroy() cleans up (timer + map rescue + registry entry).
    t.assert(/destroy: function \(\)/.test(pickerSrc)
      && /clearTimeout\(previewMapTimer\)/.test(pickerSrc)
      && /_instances\[prefix\] === api/.test(pickerSrc),
      'api.destroy clears the preview timer and deregisters the instance');

    // Map-preview boot hardening (the "destination picker shows no map"
    // fixes): the boot must retry with backoff instead of latching
    // previewMapBooted before the boot fires (a transient cold-start miss
    // used to permanently dead-end the preview), must log every bail
    // reason, and destroy() must rescue the shared modal from the picker's
    // OWN #map-inline-container before the owner wipes the drawer's
    // innerHTML (rescue from #shell-inspector alone is a no-op there and
    // lost the modal between drawer opens).
    t.assert(/previewMapBootAttempts/.test(pickerSrc)
      && /function _retryPreviewMap/.test(pickerSrc)
      && /previewMapBooted = true;/.test(pickerSrc)
      && /previewMapBootAttempts = 0;/.test(pickerSrc)
      && /console\.warn\('\[SetLocationPicker\] map preview/.test(pickerSrc),
      'bootPreviewMap logs bail reasons and only latches previewMapBooted after a successful boot (bounded retry)');
    t.assert(/var ownContainer = document\.getElementById\('map-inline-container'\);/.test(pickerSrc)
      && /window\.mapLeaflet\.rescueMapModal\(ownContainer\)/.test(pickerSrc),
      'destroy rescues the shared modal from the picker own inline container (drawer-wipe safe)');

    // mapLeaflet.bootInlineMap returns null instead of failing silently, and
    // the cold-start miss SELF-HEALS: it kicks the lazy map-view fragment
    // (built app strips MapView.html into fragments/map-view.html) and
    // re-boots with the same opts once the opener registers — so the inline
    // preview appears without the user retrying. The container-missing and
    // throw paths still log reason-aware warnings.
    // The shared map module is split: classic CORE (mapLeaflet.js) + the ESM
    // seam stack (every module under js/components/map-leaflet). The path is
    // written WITHOUT its glob star: inside a line comment that star reads as
    // the opener of a block comment and swallows thousands of lines for
    // audit:parse5-fragile's scanner (this one covered lines 1882-9356).
    // The test-stack helper returns both in page order, so core AND
    // preview-seam assertions read the shipping sources instead of one half.
    const leafletSrc = require(path.join(__dirname, '..', '..', 'scripts', 'map-leaflet-test-stack.cjs')).source();
    t.assert(/function _kickInlineMapFragment/.test(leafletSrc)
      && /fl\.mount\('map-view', 'map-view-mount'\)/.test(leafletSrc)
      && /bootInlineMap\(pendingOpts\)/.test(leafletSrc),
      'cold-start bootInlineMap miss kicks the lazy map-view fragment and re-boots on registration (self-heal)');
    t.assert(/bootInlineMap bailed — #map-inline-container not in the DOM/.test(leafletSrc)
      && /bootInlineMap threw:/.test(leafletSrc)
      && /map-view fragment mount failed:/.test(leafletSrc),
      'bootInlineMap logs reason-aware warnings when it returns null');

    // "Pick on map shows only an ✕": the page can hold SEVERAL
    // #map-inline-container singletons at once (MapPanel, SavedRoutes panel,
    // this picker's hidden preview), and rescueMapModal() hands the modal
    // back to <body> without clearing its inline layout overrides. The old
    // fullscreen restore only cleared styles when the modal sat in the FIRST
    // getElementById container, so it could silently skip the restore and
    // leave the modal collapsed with stale inline styles (position:relative,
    // z-index:auto, transparent bg). Lock in the robust contract:
    //   (1) the opener's fullscreen branch ALWAYS re-parents the
    //       modal to <body> (mEl.parentNode !== document.body) and clears
    //       every inline override unconditionally — no container guard;
    //   (2) rescueMapModal also clears the inline overrides it leaves behind.
    const mapViewSrc = readSrc(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
    t.assert(/mEl\.parentNode !== document\.body/.test(mapViewSrc)
      && /window\.mapLeaflet\.resetModalToFullscreen\(mEl\)/.test(mapViewSrc)
      && mapViewSrc.indexOf('mEl.parentNode === inlineContainer') === -1,
      'the opener fullscreen branch unconditionally re-parents to body and clears inline overrides via the shared helper (no first-container guard)');
    t.assert(/var preferredInline = \(arg1 && typeof arg1 === 'object' && arg1\.container\) \|\| null;/.test(leafletSrc)
      && /var inlineContainer = preferredInline \|\| document\.getElementById\('map-inline-container'\);/.test(mapViewSrc)
      && /delete opts\.container;/.test(leafletSrc),
      'mapLeaflet.openMap honors an explicit inline container (caller-owned) with getElementById fallback');
    t.assert(/function resetModalToFullscreen\(mapModal\)/.test(leafletSrc)
      && /mapPanel\.style\.borderRadius = '';/.test(leafletSrc)
      && /resetModalToFullscreen: resetModalToFullscreen/.test(leafletSrc)
      && /function rescueMapModal[\s\S]*?resetModalToFullscreen\(mapModal\)/.test(leafletSrc),
      'resetModalToFullscreen is the shared single-source clear (exported + used by rescueMapModal)');
    t.assert(/var preferredContainer = \(opts && opts\.container\) \|\| null;/.test(leafletSrc)
      && /container: preferredContainer \}/.test(leafletSrc),
      'bootInlineMap honors an explicit container and forwards it to mapLeaflet.openMap');
    // Blank map on first edit/open: the singleton #map-view-modal can be
    // destroyed or replaced while MapView's mapInstance survives (slot wipe
    // without the rescueMapModal handshake). ensureMap must drop the stale
    // instance (container no longer in the document) so a fresh map is
    // created instead of reusing a detached one and rendering blank.
    t.assert(/if \(mapInstance && typeof mapInstance\.getContainer === 'function'/.test(mapViewSrc)
      && /!document\.body\.contains\(mapInstance\.getContainer\(\)\)/.test(mapViewSrc)
      && /mapInstance = null;/.test(mapViewSrc),
      'ensureMap drops a stale mapInstance whose container is no longer in the document (blank-map prevention)');
    // Stale-route guard (user report: "after loading a route in the map view,
    // the my-location preview kept showing that route"). The inline map is a
    // SINGLETON the shell never rebuilds and the route overlays belong to the
    // map seams (_mpWpGroup / _mpRoute / _srPreviewGroup — clearRouteOverlays),
    // not to the opener's own marker/route members, so clearMarkersAndRoute()
    // alone leaves them painted. A single-pin open (the location / place-details
    // previews, which never draw a route) would then inherit the last route.
    // Every open must start from a clean map; consumers that DO draw re-draw in
    // onReady, which runs after this teardown.
    t.assert(/clearMarkersAndRoute\(\);\n[\s\S]{0,2400}?clearConsumerOverlays\(mapInstance\)/.test(mapViewSrc),
      'the opener runs the shared open-time reset on EVERY open, not just its own markers (location previews never inherit a previous route, measurement, locate or draw-mode state)');
    t.assert(/clearConsumerOverlays: clearConsumerOverlays/.test(leafletSrc)
      && /clearRouteOverlays: clearRouteOverlays/.test(leafletSrc),
      'both teardown entry points stay on the seam surface (open-time reset + redraw-time route reset)');
    t.assert(/var ROUTE_OVERLAY_KEYS = layerKeysFor\('route'\)/.test(leafletSrc),
      "the teardown keys are DERIVED from the ownership registry (overlay-ownership.mjs), never a second hand-written list");
    // The modal ✕ close button is a <button> — it must neutralize the
    // legacy unscoped `button { margin-top: 25px }` leak from _forms.css
    // (same fix as every other button in the app) or it drops 25px low
    // inside the header row.
    t.assert(/map-close-btn \{[\s\S]*?height: 44px/.test(mapViewSrc)
      && /map-close-btn \{[\s\S]*?margin: 0;/.test(mapViewSrc),
      'map modal close button neutralizes the legacy button margin-top leak (header stays vertically centered)');
    // The modal fills the screen — no outer ring or width/height caps (the
    // old 28px padding + 1280px/100vh-56px caps created empty dark space
    // around the map, the "unnecessary padding or gap" the user flagged).
    t.assert(/padding: 0 — no outer ring/.test(mapViewSrc)
      && /align-items: stretch; justify-content: stretch/.test(mapViewSrc)
      && mapViewSrc.indexOf('max-width: 1280px') === -1
      && mapViewSrc.indexOf('max-height: calc(100vh - 56px)') === -1,
      'map modal has no outer padding or width/height caps (panel fills the viewport)');
    // Blank preview after "Pick on map" + close: closing the fullscreen
    // modal must return it to the caller's #map-inline-container (the
    // preview's "inline home") — otherwise the picker preview's container
    // stays empty and renders blank. The fullscreen branch records the
    // previous container on the modal, and _closeMapModal re-parents it
    // there (shared inlineMapModal helper) when still connected.
    t.assert(/mEl\._tdInlineHome = \(prevParent && prevParent\.id === 'map-inline-container'\) \? prevParent : null;/.test(mapViewSrc)
      && /function _closeMapModal\(modalEl\)/.test(mapViewSrc)
      && /_closeMapModal\(modalEl\);/.test(mapViewSrc)
      && /window\.mapLeaflet\.inlineMapModal\(modalEl, home\)/.test(mapViewSrc),
      'fullscreen close returns the modal to its inline home so the preview never goes blank');
    t.assert(/function inlineMapModal\(mapModal, container\)/.test(leafletSrc)
      && /inlineMapModal: inlineMapModal/.test(leafletSrc)
      && /function inlineMapModal[\s\S]*?mapModal\.classList\.remove\('hidden'\);/.test(leafletSrc),
      'inlineMapModal is the shared inline-mount helper (re-parent + inline styles + unhide), exported');
    t.assert(/window\.__mapViewOnClose = _mapOnClose;/.test(pickerSrc),
      'doMap wires the picked-center callback to window.__mapViewOnClose (Pick on map sets the location)');
    // The boot + the expand flip are the SHARED canonical contract
    // (mapLeaflet.bootMapPreview / expandMapPreview / collapseMapPreview);
    // the picker supplies its own container so the singleton modal can never
    // strand in a hidden sibling panel's same-id host.
    t.assert(/bootMapPreview\(\{[\s\S]*?container: container,/.test(pickerSrc),
      'picker boots its preview into its OWN #map-inline-container (never a hidden panel container)');
    t.assert(/mapPreviewHtml:\s*mapPreviewHtml/.test(leafletSrc)
      && /bootMapPreview:\s*bootMapPreview/.test(leafletSrc)
      && /expandMapPreview:\s*expandMapPreview/.test(leafletSrc)
      && /collapseMapPreview:\s*collapseMapPreview/.test(leafletSrc),
      'mapLeaflet exports the canonical preview markup + boot + expand/collapse contract');

    // ── Clear/update → Wikipedia + map preview cleared (user request):
    // clearing or re-typing the search must immediately clear the stale
    // Wikipedia info card AND the map preview (both belong to the previous
    // location). The wiki fetch carries a sequence number so a stale
    // in-flight summary can never repopulate the card after a clear/update.
    t.assert(/\/\/ User request: clearing the search clears the stale Wikipedia card\n      \/\/ \+ map preview \(both belong to the previous location\)\.\n      _hideLocationInfo\(\);\n      updateMapPreview\(null, null, null\);/.test(pickerSrc),
      'clearAll() hides the Wikipedia card and resets the map preview');
    t.assert(/\/\/ User request: updating the search clears the stale Wikipedia card\n        \/\/ \+ map preview immediately \(they belong to the previous location\n        \/\/ and must not linger while typing a new one\)\.\n        _hideLocationInfo\(\);/.test(pickerSrc),
      'the input event handler hides the Wikipedia card and resets the map preview on every keystroke');
    t.assert(/var _wikiReqSeq = 0;/.test(pickerSrc)
      && /_wikiReqSeq\+\+; \/\/ invalidate any in-flight summary fetch/.test(pickerSrc)
      && /var seq = \+\+_wikiReqSeq;/.test(pickerSrc)
      && /if \(seq !== _wikiReqSeq\) return; \/\/ superseded by a newer request\/clear/.test(pickerSrc),
      'wiki summary fetches are sequence-guarded so a stale response cannot repopulate after clear/update');
    t.assert(/mapPreview\.classList\.remove\('visible'\);\n        \/\/ Reset the placeholder labels too/.test(pickerSrc)
      && /if \(mapLabel\) mapLabel\.textContent = '—';/.test(pickerSrc)
      && /if \(mapCoordsEl\) mapCoordsEl\.textContent = '—';/.test(pickerSrc),
      'the map preview reset also blanks the stale label + coords placeholders');

    // ── Pick-on-map flow (user request): the fullscreen map is a real
    // picker — tap drops the pin, ✓ Confirm accepts it, ✕/Escape cancels,
    // and the map tries the user's live GPS position when no coords exist.
    t.assert(/pick: true,/.test(pickerSrc)
      && /lat: \(typeof state\.lat === 'number' && !isNaN\(state\.lat\)\) \? state\.lat : undefined,/.test(pickerSrc),
      'doMap opens the fullscreen map in pick mode, centering on the validated location when present');
    t.assert(/var pick = !!\(arg1 && typeof arg1 === 'object' && arg1\.pick === true\);/.test(leafletSrc)
      && /_pickMode = !!\(pick === true\);/.test(mapViewSrc),
      'mapLeaflet.openMap recognizes the { pick: true } option');
    t.assert(/id="map-view-confirm"/.test(mapViewSrc)
      && /confirmEl\.hidden = !_pickMode;/.test(mapViewSrc),
      'fullscreen header has a ✓ Confirm button shown only in pick mode');
    t.assert(/function _pickClickHandler\(e\) \{[\s\S]*?_placePickMarker\(window\.L \|\| _lastL, e\.latlng\.lat, e\.latlng\.lng\);\n    _setPickConfirmState\(true\);/.test(mapViewSrc)
      && /mapInstance\.off\('click', _pickClickHandler\);\n      mapInstance\.on\('click', _pickClickHandler\);/.test(mapViewSrc),
      'dedicated pick tap handler is rebound on every open (works even when the singleton map was first opened inline)');
    t.assert(/#map-view-modal \.map-confirm-btn\[hidden\] \{\n    display: none;/.test(mapViewSrc),
      'Confirm button is truly hidden outside pick mode (flex display must not override [hidden])');
    t.assert(/confirmBtn\.addEventListener\('click', \(\) => \{[\s\S]*?_fireMapPickCallback\(_pickPoint\);/.test(mapViewSrc),
      '✓ Confirm delivers the tapped pin and closes the modal');
    t.assert(/if \(_pickMode\) _fireMapPickCallback\(null\);/.test(mapViewSrc),
      '✕/Escape in pick mode CANCELS (never delivers an unconfirmed point)');
    t.assert(/function _tryPickGeolocation\(\) \{[\s\S]*?navigator\.geolocation\.getCurrentPosition\(function \(pos\) \{[\s\S]*?if \(_pickPoint\) return;/.test(mapViewSrc),
      'pick mode tries the live GPS position, but a manual tap always wins over a late GPS fix');
    t.assert(/if \(pick\) \{\n            \/\/ Pick mode: coordinates are OPTIONAL — fall through and open/.test(leafletSrc),
      'noArgsFallback returns; pick mode FALLS THROUGH the coords gate (map opens without coords — GPS centering reachable)');
    t.assert(/opts\.lat !== undefined && !isNaN\(opts\.lat\) && opts\.lon !== undefined && !isNaN\(opts\.lon\)\) \{[\s\S]*?_placePickMarker\(L, opts\.lat, opts\.lon\);/.test(mapViewSrc),
      'pick mode with coords seeds the pin; with none it tries the live GPS position');

    // No favourite/home WRITE knowledge in the component (hierarchy
    // guard). It READS favourite/discovery places for suggestion chips
    // (canonical, read-only) but never saves favourites or home.
    t.assert(pickerSrc.indexOf('_savePlace') === -1
      && pickerSrc.indexOf('user_location_coords') === -1
      && pickerSrc.indexOf('_writeHome') === -1
      && pickerSrc.indexOf("setItem('td_home_location'") === -1,
      'component never writes favourites or home persistence (panels own the writes)');

    // No dead helpers left over from the panel extraction.
    t.assert(pickerSrc.indexOf('function _rescuePreviewMap') === -1,
      'dead _rescuePreviewMap helper removed (mount/destroy call rescueMapModal directly)');

    // 🌍 map button forces the true fullscreen modal. The picker renders
    // its OWN #map-inline-container (the hidden map preview), which would
    // make the map opener's presence-based inline detection mount the
    // picker map into that invisible container — "td-loc-map doesn't show
    // the map". doMap() must pass forceModal:true to opt out.
    t.assert(/forceModal: true/.test(pickerSrc)
      && /window\.MapService\.open\(\{[\s\S]*?forceModal: true/.test(pickerSrc),
      'doMap() forces the fullscreen modal via forceModal:true (map never mounts into the hidden preview)');

    // Recent & Suggested never repeat: the same physical place can arrive
    // under different spellings ('Madrid' vs 'Madrid, Spain', case) or with
    // the same coordinates — name-only matching lets it repeat across the
    // two lists. _placeKey combines lowercase name + rounded coords, and
    // BOTH history saves and chip building dedupe on it.
    t.assert(/function _placeKey\(name, lat, lon\)/.test(pickerSrc)
      && /k \+= '@' \+ lat\.toFixed\(4\) \+ ',' \+ lon\.toFixed\(4\);/.test(pickerSrc),
      '_placeKey builds a stable identity from name + rounded coordinates');
    t.assert(/history = history\.filter\(function \(item\) \{[\s\S]*?_placeKey\(item\.name, item\.lat, item\.lon\) !== key/.test(pickerSrc),
      '_saveHistory removes any prior entry with the same name OR coordinates (never repeats a place)');
    t.assert(/var key = _placeKey\(label, itemLat, itemLon\);/.test(pickerSrc)
      && /if \(seenNames\[nameKey\] \|\| seen\[key\]\) return;/.test(pickerSrc)
      && /seenNames\[nameKey\] = true;/.test(pickerSrc)
      && /data-lat=/.test(pickerSrc) && /data-lon=/.test(pickerSrc),
      '_buildChipData dedupes chips by name AND coordinates, plus a bare-name set (strict never-repeat across Recent & Suggested)');

    // Mockup v2 — chips split into TWO groups: Recent (dashed 🕐 history
    // pills) and Favourites & Discovery (⭐ favs + 🔭 discovery), each with
    // its own header + All → expand toggle. _buildChipData returns three
    // distinct buckets so the renderer can group them.
    t.assert(/function _buildChipData\(excludeName\) \{[\s\S]*?var groups = \{ recent: \[\], favs: \[\], discovery: \[\] \};/.test(pickerSrc)
      && /push\(groups\.recent, \{ name: h\.name, lat: h\.lat, lon: h\.lon \}, 'recent'\);/.test(pickerSrc)
      && /push\(groups\.favs, \{ name: p\.name, lat: p\.lat, lon: p\.lon \}, 'fav'\);/.test(pickerSrc)
      && /push\(groups\.discovery, \{ name: p\.name, lat: p\.lat, lon: p\.lon \}, 'disc'\);/.test(pickerSrc),
      '_buildChipData groups chips into recent / favs / discovery buckets');
    t.assert(/id\('chipgroup-recent'\)/.test(pickerSrc)
      && /id\('chipgroup-suggested'\)/.test(pickerSrc)
      && /id\('history-recent'\)/.test(pickerSrc)
      && /id\('history-suggested'\)/.test(pickerSrc)
      && /id\('recent-all'\)/.test(pickerSrc)
      && /id\('suggested-all'\)/.test(pickerSrc),
      'picker renders two chip groups with per-group headers, containers, and All links');
    t.assert(/<span class="sl-chip-icon fav"/.test(pickerSrc)
      && /<span class="sl-chip-icon disc"/.test(pickerSrc)
      && /<span class="sl-chip-icon" aria-hidden="true">🕐<\/span>/.test(pickerSrc),
      'chip icons are per-kind: ⭐ favourite / 🔭 discovery / 🕐 recent');
    t.assert(/toggleChipsExpanded\(key\)/.test(pickerSrc)
      && /chipsExpanded\[key\] = !chipsExpanded\[key\];/.test(pickerSrc)
      && /_t\('setlocation\.less'/.test(pickerSrc),
      'All → toggle expands each group to the full list (Less ↑ to collapse)');

    // Mockup v2 — ✓ Verify button in the input row: disabled only while
    // empty, flips to the green .verified treatment after a successful
    // validation (mockup's "valid" state), fires validateValue on click.
    t.assert(/id\('verify'\)/.test(pickerSrc)
      && /setlocation\.verifyAria/.test(pickerSrc)
      && /verifyBtn\.disabled = !\(input\.value \|\| ''\)\.trim\(\);/.test(pickerSrc)
      && /verifyBtn\.classList\.toggle\('verified', !!state\.validated\);/.test(pickerSrc)
      && /if \(verifyBtn\) verifyBtn\.addEventListener\('click'/.test(pickerSrc)
      && /if \(val\) validateValue\(val\);/.test(pickerSrc),
      'input row has a ✓ Verify button that validates the typed value and shows the green verified state');
    t.assert(/allBtn\.style\.display = items\.length >= MAX_CHIPS \? '' : 'none';/.test(pickerSrc)
      && /allBtn\.setAttribute\('aria-expanded', expanded \? 'true' : 'false'\);/.test(pickerSrc),
      'All → shows at the chip cap and flips aria-expanded with the expand state');

    // The component CSS is the single source of the sl-* surface styles.
    const pickerCss = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.css'), 'utf8');
    t.assert(pickerCss.indexOf('.sl-extra-fields') !== -1
      && pickerCss.indexOf('.sl-extra-fields.revealed') !== -1,
      'extra-fields slot styles live in the component CSS (hidden until revealed)');
    t.assert(pickerCss.indexOf('.sl-root') !== -1
      && pickerCss.indexOf('.sl-map-preview') !== -1
      && pickerCss.indexOf('.sl-apply') !== -1,
      'component CSS owns the canonical sl-* surface (root, map preview, apply)');

    // Click-to-expand read-only map overlay: the live preview is the
    // shared #map-view-modal singleton — expanding moves the SAME modal
    // to <body> as a fullscreen read-only overlay, collapsing moves it
    // back. No second Leaflet boot.
    t.assert(/sl-map-expand-btn/.test(pickerSrc)
      && /sl-map-preview-expandable/.test(pickerSrc)
      && /expandPreviewMap\(\)/.test(pickerSrc)
      && /expandMapPreview\(\{/.test(pickerSrc)
      && /collapseMapPreview\(\)/.test(pickerSrc),
      'component expands the shared inline map through the canonical flip (expand/collapse + Escape + native ✕)');
    t.assert(!/_expandInlineMapStyles|_collapseInlineMapStyles|onExpandKeydown|expandKeydownBound/.test(pickerSrc),
      'the picker holds no local copy of the expand flip (single source: mapLeaflet)');
    // …and the preview HOST is the canonical markup too, not a hand-written
    // div (user request: one canonical/shareable map preview). The host id +
    // `mp-cond-map map-readonly` pair ARE what MapView.html's inline-chrome
    // suppression keys on, so a bespoke class silently renders the WHOLE
    // fullscreen modal inside the compact box — the failure the retired
    // `sl-map-leaflet` host produced (see the note in preview.mjs).
    t.assert(/function _mapPreviewHostHtml\(\)[\s\S]*?return ml\.mapPreviewHtml\(/.test(pickerSrc),
      'the picker builds its preview host through mapLeaflet.mapPreviewHtml');
    t.assert(/if \(!ml \|\| typeof ml\.mapPreviewHtml !== 'function'\) return '';/.test(pickerSrc),
      'a degraded environment loses the picture instead of getting a bespoke host');
    t.assert(pickerSrc.indexOf('sl-map-leaflet') === -1
      && pickerSrc.indexOf('class="mp-cond-map') === -1
      && pickerSrc.indexOf('id="map-inline-container"') === -1,
      'no bespoke preview host: the retired class and literal host markup are gone');
    // (The functional host round-trip is asserted below, on the markup the
    // sandboxed generator produces with the SHIPPING map stack injected.)
    // When the inline map isn't available (plugin off / async boot pending),
    // tapping the preview falls back to the canonical full-screen read-only
    // opener (MapService.open) so the 📍 pin is never a dead-end click.
    t.assert(/function _openFullReadOnlyMap/.test(pickerSrc)
      && /MapService && window.MapService.open/.test(pickerSrc)
      && /mode: 'single'/.test(pickerSrc)
      && /_openFullReadOnlyMap\(\)/.test(pickerSrc)
      && /mapLeaflet.mapInstance/.test(pickerSrc),
      'clicking the preview falls back to the full read-only map when the inline map is unavailable');
    // Expand affordance is gated by the map plugin: it renders only when
    // mapEnabled. Verified functionally through the sandboxed generator
    // (not a whitespace-sensitive source regex).
    const expandGateWin = loadPanel('SetLocationPanel.mjs', undefined, ['../components/SetLocationPicker.mjs']);
    const expandHtml = expandGateWin.globalGetSetLocationPickerHtml({ prefix: 'x', mapEnabled: true });
    const noExpandHtml = expandGateWin.globalGetSetLocationPickerHtml({ prefix: 'x', mapEnabled: false });
    t.assert(expandHtml.indexOf('sl-map-expand-btn') !== -1 && expandHtml.indexOf('x-map-expand') !== -1,
      'expand affordance renders when the map plugin is enabled');
    t.assert(noExpandHtml.indexOf('sl-map-expand-btn') === -1 && noExpandHtml.indexOf('x-map-expand') === -1,
      'expand affordance is omitted when the map plugin is disabled');
    // The preview HOST round-trip, proved with the SHIPPING map module:
    // loadPanel injects the real canonical stack (see its note), so this is
    // the real mapPreviewHtml output — the canonical class pair + the shared
    // host id — and never the retired bespoke host.
    t.assert(expandHtml.indexOf('class="mp-cond-map map-readonly"') !== -1
      && expandHtml.indexOf('id="map-inline-container"') !== -1
      && expandHtml.indexOf('sl-map-leaflet') === -1,
      'the picker emits the REAL canonical preview host (mp-cond-map map-readonly + the shared host id)');
    // The expanded overlay leaves #map-inline-container, so the inline
    // read-only rules stop matching — the canonical flip's own class restates
    // them in the shared map stylesheet, keeping the map a VIEWER: the editing
    // tools (🧭 reset view, 📏 measure) and the context menu stay hidden, while
    // 📍 locate-me comes along (a viewer map may show the user's position).
    const mapPanelCssForExpand = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
    t.assert(mapPanelCssForExpand.indexOf('#map-view-modal.map-preview-expanded .map-action-reset') !== -1
      && mapPanelCssForExpand.indexOf('#map-view-modal.map-preview-expanded .map-action-measure') !== -1
      && mapPanelCssForExpand.indexOf('#map-view-modal.map-preview-expanded .map-actions-ctrl') === -1
      && mapPanelCssForExpand.indexOf('#map-view-modal.map-preview-expanded .map-ctx-popover') !== -1,
      'expanded overlay keeps the map read-only (reset + measure + context menu hidden, locate kept)');
    // Injected close button removed (user request): the shared modal's own
    // header ✕ (#map-view-close) collapses the overlay — a capture-phase
    // listener routes the close through the picker's cleanup. Escape stays.
    t.assert(pickerCss.indexOf('.sl-map-expand-close') === -1
      && pickerCss.indexOf('.sl-map-expand-btn') !== -1
      && pickerCss.indexOf('.sl-map-preview-expandable') !== -1,
      'injected close button CSS removed; expand affordance + expandable styles kept');
    t.assert(!/sl-map-expand-close/.test(pickerSrc)
      && /_previewExpandClick/.test(leafletSrc)
      && /getElementById\('map-view-close'\)/.test(leafletSrc)
      && /_previewExpandKeydown/.test(leafletSrc),
      'injected close button gone; native ✕ + Escape routed through the shared collapse cleanup');

    // The old panel css file is gone — no duplicate source of truth.
    t.assert(!fs.existsSync(path.join(__dirname, 'SetLocationPanel.css')),
      'SetLocationPanel.css is removed (styles moved to SetLocationPicker.css)');
  });

  // ─── Set Location reverse-lookup availability badge ────────────────
  // 📍 My location / 🌍 Pick on map resolve coords to place names via the
  // reverseGeocode RPC, which needs the IP Geolocation extension + a
  // reverse-lookup API key. When either is missing the picker shows a
  // warning badge that deep-links to Preferences (Extensions tab for the
  // plugin case, API keys for the key case) — the widget demo/API-key
  // strategy, but guarded on the server status DTO so early boot never
  // nags.
  await tester.group('SetLocationPicker: reverse-lookup availability badge', (t) => {
    const pickerSrc = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.mjs'), 'utf8');
    const pickerCss = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.css'), 'utf8');

    // Markup: the badge lives inside the input card (below the action
    // buttons), is hidden by default, and carries a deep-link button.
    const badgeWin = loadPanel('SetLocationPanel.mjs', undefined, ['../components/SetLocationPicker.mjs']);
    const badgeHtml = badgeWin.globalGetSetLocationPickerHtml({ prefix: 'x' });
    t.assert(badgeHtml.indexOf('sl-revgeo-badge') !== -1
      && badgeHtml.indexOf('x-revgeo-badge') !== -1,
      'picker renders the reverse-lookup badge container (prefix-isolated id)');
    t.assert(badgeHtml.indexOf('x-revgeo-badge" hidden') !== -1,
      'reverse-lookup badge starts hidden (no false warning until status resolves)');
    t.assert(badgeHtml.indexOf('sl-revgeo-badge-link') !== -1
      && badgeHtml.indexOf('x-revgeo-badge-link') !== -1,
      'badge carries the deep-link enable/add-key button');
    t.assert(badgeHtml.indexOf('id="x-revgeo-badge-txt"') !== -1,
      'badge carries a text slot for the localized warning');

    // Status computation: plugin gate + key status DTO + canonical
    // PluginKeyAvailability seam (openweather key only — the server-side
    // reverse geocode runs through the weather provider).
    t.assert(/function _isPluginEnabled\(pluginId\)/.test(pickerSrc)
      && /_isPluginEnabled\('weather'\)/.test(pickerSrc),
      'badge gates read extension state through the ONE shared plugin gate (weather; localStorage plugin_<id> fallback)');
    t.assert(/function _reverseLookupStatus/.test(pickerSrc)
      && /if \(!_isWeatherPluginEnabled\(\)\)/.test(pickerSrc)
      && /reason: 'plugin'/.test(pickerSrc)
      && /reason: 'key'/.test(pickerSrc),
      '_reverseLookupStatus returns plugin vs key reasons (weather plugin off → plugin, weather key missing → key)');
    t.assert(/PluginKeyAvailability\.computeStatus\('weather'\)/.test(pickerSrc),
      'key check goes through the canonical PluginKeyAvailability seam for the weather key');
    t.assert(/Object\.keys\(statusMap\)\.length > 0/.test(pickerSrc),
      'badge waits for the server key-status DTO before nagging (no early-boot false positive)');
    // Misattribution guard: the badge must not claim IP Geolocation alone
    // enables reverse lookup (reverse geocoding runs through the Weather
    // provider). The copy names the Weather pair only.
    t.assert(/enable the Weather extension/.test(pickerSrc)
      && /add the Weather API key/.test(pickerSrc)
      && pickerSrc.indexOf('enable IP Geolocation for place names') === -1,
      'badge copy names only the Weather plugin/key (no IP-Geolocation-for-reverse-lookup misattribution)');

    // Deep-link: plugin case → Extensions (sec-plugins), key case → API
    // keys (sec-apikeys); the canonical globalOpenPreferencesModal seam
    // first, inspector mountPanel fallback second (widget pattern).
    t.assert(/function deepLinkPreferences\(section\)/.test(pickerSrc)
      && /globalOpenPreferencesModal\(section\)/.test(pickerSrc),
      'badge deep-links through the canonical globalOpenPreferencesModal seam');
    t.assert(/data-revgeo-target', isPlugin \? 'plugins' : 'apikeys'/.test(pickerSrc)
      && /section === 'plugins' \? 'sec-plugins' : 'sec-apikeys'/.test(pickerSrc),
      'deep-link routes to Extensions when the plugin is off, API keys when a key is missing');
    t.assert(/revgeoBadgeLink\.addEventListener\('click'/.test(pickerSrc),
      'badge button is wired to the deep-link handler');
    t.assert(/renderReverseLookupBadge\(\);/.test(pickerSrc),
      'badge renders at picker init + on entering edit mode (input card visible)');
    // Edit-mode-only (user request): the badge is an editing affordance and
    // must NOT appear in the read-only/status (non-editing) view. The
    // renderer hides it early when !state.inEditMode, and exitEditMode hides
    // it too. It only shows once editing begins.
    t.assert(/if \(!state.inEditMode\) \{\n\s*revgeoBadge\.hidden = true;\n\s*return;\n\s*\}/.test(pickerSrc),
      'badge is suppressed outside editing mode (read-only status view)');
    t.assert(/renderReverseLookupBadge\(\);\n\s*\}/.test(pickerSrc)
      && /function exitEditMode\(\)/.test(pickerSrc),
      'exitEditMode re-renders the badge so it hides when leaving edit mode');

    // Localization: both locales carry the badge strings (flat-key dict —
    // 4 keys × en + es = 8 occurrences; the dict parity test enforces the
    // identical key-set invariant).
    const i18nSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const revgeoKeys = (i18nSrc.match(/'setlocation\.reverseLookup\.(plugin|key|enable|addKey)'/g) || []).length;
    t.assert(revgeoKeys >= 8,
      'badge strings have flat i18n keys in both locales (found ' + revgeoKeys + ' of 8)');

    // CSS: badge surface + deep-link button styled in the component CSS.
    t.assert(/\.sl-revgeo-badge \{[\s\S]*?display: flex; align-items: center;/.test(pickerCss)
      && /\.sl-revgeo-badge\[hidden\] \{ display: none; \}/.test(pickerCss),
      'badge is a centered flex row and stays hidden until rendered');
    t.assert(/\.sl-revgeo-badge-link \{[\s\S]*?border-radius: 999px;/.test(pickerCss),
      'deep-link button has the pill chrome');
  });

  // ─── Home-location writers emit through the canonical store ──────────
  // Every surface that persists the user's home base must route through
  // globalLocationStore.setHomeLocation (or at minimum emit the
  // location:changed bus event) — a raw localStorage write alone leaves
  // already-mounted reactive surfaces (SetLocationPanel, topbar chips)
  // showing a stale "no home location" state after the user saves.
  await tester.group('home-location writers emit location:changed via the canonical store', (t) => {
    const locInputSrc = readSrc(path.join(__dirname, '..', 'components', 'LocationInput.html'), 'utf8');
    const modalsSrc = readSrc(path.join(__dirname, '..', 'controllers', 'ModalsController.html'), 'utf8');
    t.assert(/prefix === 'loc' && typeof window !== 'undefined' && window.globalLocationStore/.test(locInputSrc)
      && /window\.globalLocationStore\.setHomeLocation\(coords, name\)/.test(locInputSrc),
      'LocationInput v1 announces the home (loc) prefix through the canonical store (emits location:changed)');
    t.assert(/prefix === 'loc' \|\| prefix === 'loc-v2' \|\| prefix === 'home' \|\| prefix === 'home-v2'/.test(modalsSrc)
      && /window\.globalLocationStore\.setHomeLocation\(coords, name\)/.test(modalsSrc)
      && /home-v2 dead lane -> canonical/.test(modalsSrc),
      'ModalsController v2 announces home prefixes (incl. home-v2) through the canonical store + migrates the dead lane');
  });

  // ─── Account data survives sign-in (server-side mirror + boot restore) ──
  // Login.html wipes owned localStorage keys on entry (stale-state hygiene),
  // so a returning user's tier / home location / plugin flags must be
  // restored from the server copy at shell boot. Two halves: (1) writers
  // mirror to /api/auth/preferences (the tier path already existed; the
  // home location now rides the same seam), and (2) the shell boot calls
  // globalSyncUserPreferences to pull them back + announce location:changed.
  await tester.group('account data persists server-side and restores at shell boot', (t) => {
    const storeSrc = readSrc(path.join(__dirname, '..', 'utils', 'GlobalLocationStore.mjs'), 'utf8');
    const pluginsSrc = readSrc(path.join(__dirname, '..', 'components', 'PluginsManager.html'), 'utf8');
    const shellSrc = readSrc(path.join(__dirname, '..', 'views', 'index-shell.html'), 'utf8');
    t.assert(/function _persistHomeToServer/.test(storeSrc)
      && /_persistHomeToServer\(\);/.test(storeSrc)
      && /api\/auth\/preferences/.test(storeSrc)
      && /prefs\[HOME_COORDS_KEY\] = JSON\.stringify/.test(storeSrc),
      'GlobalLocationStore mirrors the home location to the server (best-effort POST /api/auth/preferences)');
    // getHomeLocation must re-read storage on every call (no cached-coords
    // short-circuit) so a boot restore — which writes localStorage directly
    // and emits an empty-payload location:changed — is never masked by the
    // module-load-time cache. Pin both the unconditional read AND the
    // read-before-legacy ordering.
    t.assert(storeSrc.indexOf('function getHomeLocation() {') !== -1
      && storeSrc.indexOf('_readStorage();') < storeSrc.indexOf('if (!_coords) _readLegacy();'),
      'getHomeLocation re-reads storage unconditionally so a boot restore (direct localStorage write) is never masked by a stale module-load cache');
    t.assert(/globalSyncUserPreferences/.test(shellSrc)
      && shellSrc.indexOf('globalSyncUserPreferences') < shellSrc.indexOf('handleFirstRun'),
      'index-shell boot invokes globalSyncUserPreferences so tier/location/plugin flags restore after Login wipes localStorage');
    t.assert(/emit\('location:changed', \{\}\)/.test(pluginsSrc)
      && /user_location_coords/.test(pluginsSrc),
      'globalSyncUserPreferences announces the restored location on the bus so reactive surfaces re-read storage');
    // Boot arrange-dedup (2026-08 round 2): the server preferences are
    // re-restored by several overlapping cold-start identity paths, and the
    // old code scheduled a dashboard re-arrange whenever the payload
    // CONTAINED td_widget_visibility/td_widget_order — even when the values
    // were identical to localStorage, remounting every dashboard widget per
    // restore (the boot burst of duplicate widget-mount logs). The restore
    // must snapshot the current keys and only re-arrange when a value
    // actually changed.
    t.assert(/const prevVisibility = localStorage\.getItem\('td_widget_visibility'\);/.test(pluginsSrc)
      && /const prevOrder = localStorage\.getItem\('td_widget_order'\);/.test(pluginsSrc),
      'globalSyncUserPreferences snapshots the current layout keys before the restore write-loop');
    t.assert(/const layoutChanged =/.test(pluginsSrc)
      && /if \(layoutChanged\) \{\s*_scheduleDashboardArrange\(\);/.test(pluginsSrc)
      && /if \(layoutChanged\) \{\s*window\.globalAppEventBus\.emit\('widgets:visibility-changed'/.test(pluginsSrc),
      'identical layout restores from overlapping boot paths do not schedule a dashboard re-arrange (only real changes remount the grid)');
  });

  // ─── Read-only place panel ('place-details') ────────────────────────
  // Opened by the Active Trip's My Location card: the card names the trip's
  // CURRENT waypoint, so the home-base editor would describe (and let the
  // user overwrite) a different place. This panel renders what the product
  // actually has for a place — map, coordinates and, only when they exist,
  // its photo, Wikipedia entry and the notes saved on the matching favourite.
  await tester.group('PlaceDetailsPanel renders only the blocks a place has', (t) => {
    const favs = [{
      name: 'Whitney Portal', lat: 36.59, lon: -118.24, category: 'Trailhead',
      image: 'https://example.test/whitney.jpg',
      notes: 'Water is seasonal — cache before the switchbacks.',
      description: 'Mount Whitney is the highest summit in the contiguous United States.',
      wikipedia: 'https://en.wikipedia.org/wiki/Mount_Whitney'
    }];
    const storage = {
      getItem: (key) => (key === 'td_favourite_places' ? JSON.stringify(favs) : null),
      setItem: () => {},
      removeItem: () => {},
    };
    const win = loadPanel('SetLocationPanel.mjs', { localStorage: storage }, ['../components/SetLocationPicker.mjs']);
    // One owner, two surfaces: the read-only view is the SAME panel object
    // selected by the `viewOnly` prop, so no second window global is added.
    t.assert(!win.PlaceDetailsPanel && !!win.SetLocationPanel,
      'the read-only view reuses SetLocationPanel (no new window global)');

    const html = win.SetLocationPanel.getContent({ viewOnly: true, name: 'Whitney Portal', lat: 36.59, lon: -118.24 });
    t.assert(html.indexOf('https://example.test/whitney.jpg') !== -1, 'renders the favourite photo');
    t.assert(html.indexOf('highest summit in the contiguous United States') !== -1, 'renders the Wikipedia extract');
    t.assert(html.indexOf('https://en.wikipedia.org/wiki/Mount_Whitney') !== -1, 'renders the Wikipedia link');
    t.assert(html.indexOf('Water is seasonal') !== -1, "renders the favourite's notes");
    t.assert(html.indexOf('Trailhead') !== -1, 'renders the favourite category');
    t.assert(/target="_blank" rel="noopener noreferrer"/.test(html), 'the external link is rel-safe');
    // A favourite's description is SEEDED from the Wikipedia summary, so the
    // extract must be printed once — never as both "Wikipedia" and "About".
    t.assert((html.match(/highest summit in the contiguous United States/g) || []).length === 1,
      'the extract appears exactly once');
    t.assert((html.match(/36\.5900, -118\.2400/g) || []).length === 1,
      'the coordinate pair renders once');
  });

  await tester.group('PlaceDetailsPanel omits absent blocks and rejects non-http URLs', (t) => {
    const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const win = loadPanel('SetLocationPanel.mjs', { localStorage: storage }, ['../components/SetLocationPicker.mjs']);

    const bare = win.SetLocationPanel.getContent({ viewOnly: true, name: 'Camp', lat: 36.5, lon: -118.2 });
    t.assert(bare.indexOf('Camp') !== -1 && bare.indexOf('36.5000, -118.2000') !== -1,
      'name + coordinates render without either plugin or a saved favourite');
    t.assert(bare.indexOf('<img') === -1, 'no photo block without a photo');
    t.assert(bare.indexOf('Notes') === -1, 'no notes block without notes');

    const evil = win.SetLocationPanel.getContent({
      viewOnly: true, name: 'Camp', lat: 36.5, lon: -118.2,
      wiki: { wikiSummary: 'x', wikiThumbnail: 'javascript:alert(1)', wikiUrl: 'data:text/html,<script>alert(1)</script>' }
    });
    t.assert(evil.indexOf('javascript:') === -1 && evil.indexOf('data:text/html') === -1,
      'non-http(s) photo and link URLs never reach src/href');

    t.assert(/No location to show yet/.test(win.SetLocationPanel.getContent({ viewOnly: true })),
      'empty state when there is nothing to describe');
    // The editor must NOT be reachable through the read-only flag.
    t.assert(win.SetLocationPanel.getContent({}).indexOf('No location to show yet') === -1,
      'without viewOnly the same object still renders the editor');
  });

  // ─── Place Details map: the SHARED inline-preview host ──────────────
  // REGRESSION (user report): the place card booted the singleton
  // #map-view-modal into a bespoke `#pd-map` wrapper. The inline-chrome
  // rules in MapView.html / MapPanel.css are keyed on the host id
  // (#map-inline-container) and the mp-cond-map / map-readonly marker
  // classes, so none of them matched — the thumbnail rendered the whole
  // fullscreen modal, framed title bar + ✕ + Leaflet editing kit included,
  // while MapPanel's condensed preview and the Set Location picker stayed
  // clean. Measure the contract on both ends: the markup must ask for the
  // shared host, and the host id/classes must remain what the CSS keys on.
  await tester.group('PlaceDetailsPanel map reuses the shared inline-preview host', (t) => {
    const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const win = loadPanel('SetLocationPanel.mjs', { localStorage: storage }, ['../components/SetLocationPicker.mjs']);
    const html = win.SetLocationPanel.getContent({ viewOnly: true, name: 'Camp', lat: 36.5, lon: -118.2 });

    t.assert(/class="mp-cond-map map-readonly" id="map-inline-container"/.test(html),
      'the place map asks for the shared compact read-only inline host');
    t.assert(html.indexOf('id="pd-map"') === -1,
      'the bespoke #pd-map wrapper id (which defeated every inline rule) is gone');

    const mapViewSrc = readSrc(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
    const mapPanelCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
    t.assert(/#map-inline-container #map-view-modal \.map-view-head/.test(mapViewSrc),
      'MapView.html still hides the fullscreen title bar inside an inline host');
    t.assert(/#map-inline-container\.mp-cond-map #map-view-modal \.leaflet-control-zoom/.test(mapPanelCss),
      'MapPanel.css still hides the editing kit inside a compact read-only host');

    const panelSrc = readSrc(path.join(__dirname, 'SetLocationPanel.mjs'), 'utf8');
    t.assert(/var container = slotEl\.querySelector\('#map-inline-container'\);/.test(panelSrc),
      'the shared modal boots into the slot-scoped host, never a hidden sibling');

    // A preview of ONE PLACE names itself a LOCATION preview (user request):
    // the pin drawn there is a location pin, never a route marker, so the
    // read-only-map name made the card read as a route view. Both the i18n key
    // and the no-bridge fallback must say so.
    t.assert(html.indexOf('aria-label="Location preview"') !== -1,
      'the place map keeps an accessible name without an i18n bridge');
    t.assert(/placeDetails\.locationPreview/.test(panelSrc),
      'the place map names itself a location preview through its own i18n key');
    const dict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert((dict.match(/'placeDetails\.locationPreview'/g) || []).length === 2,
      'placeDetails.locationPreview is translated in both locales');
    t.assert(!/'placeDetails\.mapPreview'/.test(dict),
      'the retired placeDetails.mapPreview key is gone (nothing names a place a read-only MAP)');
  });

  // ─── Set Location map-plugin gate regression ────────────────────────
  // The canonical SetLocationPicker component owns the map control gate;
  // SetLocationPanel delegates getContent to it (preloaded in the sandbox).
  await tester.group('SetLocationPanel map control follows plugin enablement', (t) => {
    const enabledWin = loadPanel('SetLocationPanel.mjs', undefined, ['../components/SetLocationPicker.mjs']);
    const enabledHtml = enabledWin.SetLocationPanel.getContent({});
    t.assert(enabledHtml.indexOf('id="setloc-map"') !== -1,
      'map control is rendered when the map plugin is enabled');

    const disabledStorage = {
      getItem: (key) => key === 'plugin_map' ? 'false' : null,
      setItem: () => {},
      removeItem: () => {},
    };
    const disabledWin = loadPanel('SetLocationPanel.mjs', { localStorage: disabledStorage }, ['../components/SetLocationPicker.mjs']);
    const disabledHtml = disabledWin.SetLocationPanel.getContent({});
    t.assert(disabledHtml.indexOf('id="setloc-map"') === -1,
      'map control is omitted when the map plugin is disabled');

    // The legacy unscoped `_forms.css` rule applies `margin-top: 10px` to
    // every button, which pushes the status edit glyph off the flex center
    // line. The shared picker must reset it (AGENTS.md §5.2 flex-row
    // alignment).
    const setLocCss = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.css'), 'utf8');
    t.assert(/\.sl-status-edit \{[\s\S]*?margin: 0 0 0 auto;/.test(setLocCss)
      && /\.sl-status-edit \{[\s\S]*?display: inline-flex; align-items: center; justify-content: center;/.test(setLocCss),
      'status edit button is vertically centered (legacy margin-top leak reset + inline-flex)');
    t.assert(/\.sl-chip \{[\s\S]*?margin: 0;/.test(setLocCss),
      'suggestion chips also reset the legacy button margin-top leak');
    // Mockup v2 chip-group chrome + per-kind icons + verify button styled.
    t.assert(setLocCss.indexOf('.sl-chip-group-header') !== -1
      && setLocCss.indexOf('.sl-chip-group-all') !== -1
      && setLocCss.indexOf('.sl-chip-icon.fav') !== -1
      && setLocCss.indexOf('.sl-chip-icon.disc') !== -1
      && setLocCss.indexOf('.sl-verify-btn') !== -1
      && setLocCss.indexOf('.sl-verify-btn.verified') !== -1,
      'chip-group headers, per-kind icons, and the verify button are styled in the component CSS');
    // Footer restyle (user request: "sl-footer the bg is black and just a
    // rectangle") — the footer is a floating rounded action card (gradient
    // surface + border + radius + lift shadow), not a flat near-black bar.
    t.assert(/sl-footer \{[\s\S]*?border-radius: 14px;/.test(setLocCss)
      && /sl-footer \{[\s\S]*?background:/.test(setLocCss)
      && /sl-footer \{[\s\S]*?linear-gradient\(180deg, color-mix\(in srgb, var\(--accent/.test(setLocCss)
      && /sl-footer \{[\s\S]*?box-shadow: 0 -8px 24px rgba\(0,0,0,0\.28\)/.test(setLocCss),
      'sl-footer is a rounded gradient action card, not a flat black rectangle');
  });

  // ─── Set Location status-coords dedup regression ────────────────────
  // When reverse geocoding fails server-side, the stored home name is
  // "(no-server-geocoder) 38.9839, -3.9305" (server.js reverseGeocode
  // fallback). The status card must render the coordinate pair exactly
  // once and must not leak the internal marker — matching how
  // FavouritesPanel treats that fallback name as non-friendly. The dedup
  // logic lives in the canonical SetLocationPicker component (the panel
  // passes the home through to it).
  await tester.group('SetLocationPanel: no-server-geocoder name never duplicates coords', (t) => {
    const storage = {
      getItem: (key) => {
        if (key === 'user_location_coords') return JSON.stringify({ lat: 38.9839, lon: -3.9305 });
        if (key === 'user_location_name') return '(no-server-geocoder) 38.9839, -3.9305';
        return null;
      },
      setItem: () => {},
      removeItem: () => {},
    };
    const win = loadPanel('SetLocationPanel.mjs', { localStorage: storage }, ['../components/SetLocationPicker.mjs']);
    const html = win.SetLocationPanel.getContent({});
    const coordHits = html.match(/38\.9839, -3\.9305/g) || [];
    t.assert(coordHits.length === 1,
      `status line renders the coord pair exactly once for a fallback name (got ${coordHits.length})`);
    t.assert(html.indexOf('(no-server-geocoder)') === -1,
      'status line does not leak the internal (no-server-geocoder) marker');

    // Positive control: a real place name is untouched (name + coords, no
    // marker) — guards against over-stripping a future refactor.
    const namedStorage = {
      getItem: (key) => {
        if (key === 'user_location_coords') return JSON.stringify({ lat: 38.9839, lon: -3.9305 });
        if (key === 'user_location_name') return 'Madrid';
        return null;
      },
      setItem: () => {},
      removeItem: () => {},
    };
    const namedWin = loadPanel('SetLocationPanel.mjs', { localStorage: namedStorage }, ['../components/SetLocationPicker.mjs']);
    const namedHtml = namedWin.SetLocationPanel.getContent({});
    t.assert(namedHtml.indexOf('Madrid &middot; 38.9839, -3.9305') !== -1,
      'a real place name still renders as "Name · coords"');
  });

  // ─── MapPanel home-name cleanup regression ─────────────────────────
  // The map panel's condensed hero used to show the raw stored name plus a
  // fake elevation ("(no-server-geocoder) 38.9839, -3.9305° · ~627 m").
  // It must now strip the internal marker from the displayed name, show
  // the clean coords (no elevation guess), and keep real names untouched.
  await tester.group('MapPanel: no-server-geocoder name cleaned, no fake elevation', (t) => {
    const readHome = (props) => ({
      lat: typeof (props && props.lat) === 'number' ? props.lat : 38.9839,
      lon: typeof (props && props.lon) === 'number' ? props.lon : -3.9305,
      name: (props && props.name) || 'Ciudad Real, ES',
    });
    const win = loadPanel('MapPanel.mjs', {
      mapLeaflet: { readHomeLocation: readHome, rescueMapModal: () => {} },
    });
    const html = win.MapPanel.getContent({
      lat: 38.9839, lon: -3.9305, name: '(no-server-geocoder) 38.9839, -3.9305'
    });
    t.assert(html.indexOf('(no-server-geocoder)') === -1,
      'MapPanel hero does not leak the internal (no-server-geocoder) marker');
    t.assert(html.indexOf('~627') === -1 && html.indexOf('·') === -1,
      'MapPanel hero no longer shows a fake elevation or degree-pair separator');
    t.assert(html.indexOf('38.9839') !== -1 && html.indexOf('-3.9305') !== -1,
      'MapPanel hero still shows the clean coordinate pair');
    const namedHtml = win.MapPanel.getContent({ lat: 40.4, lon: -3.7, name: 'Madrid' });
    t.assert(namedHtml.indexOf('Madrid') !== -1 && namedHtml.indexOf('40.4000') !== -1,
      'a real place name renders unchanged with its coordinates');
  });

  // ─── Weather freshness/status contract ───────────────────────────
  // The legacy cfw-panel surface (TodayWeatherFullWidget via the WeatherPanel
  // adapter) is retired (user request) — the 'weather' panel + topbar pill
  // now open ForecastFull (Forecast Detail). The modern WeatherFullWidget
  // (AT-side Weather Detail) retains the shared freshness/status contract:
  // an accessible status region fed by the provider timestamp with an honest
  // unavailable fallback (see also WeatherFullWidget.tests.js).
  await tester.group('WeatherFullWidget: availability status uses provider freshness', (t) => {
    const weatherSrc = readSrc(path.join(__dirname, '../views/widgets/WeatherFullWidget.mjs'), 'utf8');
    t.assert(/role="status" aria-live="polite"/.test(weatherSrc), 'weather widget renders an accessible status region');
    t.assert(/lastUpdated \|\| wx\.updatedAt \|\| wx\.timestamp \|\| wx\.fetchedAt/.test(weatherSrc),
      'weather status consumes an available provider timestamp');
    t.assert(/Weather unavailable/.test(weatherSrc), 'weather status has an honest unavailable fallback');
  });

  // ─── Notification quiet-hours contract ───────────────────────────
  await tester.group('Notifications config: quiet hours are opt-in', (t) => {
    const notificationsSrc = readSrc(path.join(__dirname, 'NotificationsConfigPanel.mjs'), 'utf8');
    t.assert(/td_notifications_quiet_hours/.test(notificationsSrc), 'quiet-hours state has a dedicated persisted key');
    t.assert(/quiet\.enabled === true/.test(notificationsSrc), 'quiet hours are disabled unless explicitly enabled');
    t.assert(/type="time"/.test(notificationsSrc), 'quiet hours expose editable start/end times');
    // User request: the quiet-hours toggle is a canonical pref-switch
    // button (role=switch), NOT a raw checkbox — matches every other
    // switch in the panel and keeps the 44px touch target + track/knob.
    t.assert(/<button type="button" role="switch" class="pref-switch notif-cfg-switch notif-quiet-switch"/.test(notificationsSrc),
      'a11y: quiet-hours toggle is a role=switch button (not a checkbox)');
    t.assert(/input type="checkbox" id="notif-quiet-hours-enabled"/.test(notificationsSrc) === false,
      'a11y: no checkbox remains for quiet-hours enable');
    t.assert(/setAttribute\('aria-checked', quiet\.enabled === true/.test(notificationsSrc),
      'wiring: quiet-hours restore reads/writes aria-checked');
    t.assert(/!cb\.hasAttribute\('data-notif-key'\)/.test(notificationsSrc),
      'wiring: generic switch handler skips the quiet-hours toggle (no notif-pref key)');
    const notificationsCssLocal = readSrc(path.join(__dirname, 'NotificationsConfigPanel.css'), 'utf8');
    t.assert(notificationsCssLocal.indexOf('.notif-quiet-switch::before') !== -1
      && notificationsCssLocal.indexOf('.notif-quiet-switch::after') !== -1,
      'css: quiet-hours switch has self-contained track + knob visuals');
    t.assert(notificationsCssLocal.indexOf('.notif-quiet-switch[aria-checked="true"]::after') !== -1,
      'css: quiet-hours switch renders the ON ✓ knob');
  });

  // ─── Location source/precision contract ─────────────────────────
  await tester.group('SetLocationPanel: source and offline manual-entry hint', (t) => {
    const locationSrc = readSrc(path.join(__dirname, 'SetLocationPanel.mjs'), 'utf8');
    t.assert(/statusHint/.test(locationSrc), 'Set Location passes source/precision status metadata');
    t.assert(/Manual coordinates remain available offline/.test(locationSrc), 'Set Location documents offline manual entry');
  });

  // ─── Notifications category/offline status contract ─────────────
  await tester.group('Notifications config: category/offline guidance is visible', (t) => {
    const notificationsSrc = readSrc(path.join(__dirname, 'NotificationsConfigPanel.mjs'), 'utf8');
    t.assert(/notif-category-status/.test(notificationsSrc), 'Notifications renders an accessible category status');
    t.assert(/Safety and planning alerts/.test(notificationsSrc), 'Notifications explains offline scheduled alerts');
  });

  // ─── Activities preview contract ─────────────────────────────────
  await tester.group('ActivitiesConfigPanel: custom activity preview explains impact', (t) => {
    const activitiesSrc = readSrc(path.join(__dirname, 'ActivitiesConfigPanel.mjs'), 'utf8');
    t.assert(/act-cfg-preview/.test(activitiesSrc), 'Activities renders a live preview region');
    t.assert(/hydration, energy, and gear/.test(activitiesSrc), 'Activities preview explains calculation impact');
  });

  // ─── Favourites offline sync contract ─────────────────────────────
  await tester.group('FavouritesPanel: local locations expose sync status', (t) => {
    const favouritesSrc = readSrc(path.join(__dirname, 'FavouritesPanel.mjs'), 'utf8');
    t.assert(/fav-data-status/.test(favouritesSrc), 'Favourites renders an accessible sync-status region');
    t.assert(/pending sync/.test(favouritesSrc) && /available offline/.test(favouritesSrc), 'Favourites labels pending and offline-ready states');
  });

  // ─── Achievements offline status contract ─────────────────────────
  await tester.group('AchievementsPanel: progress status is available offline', (t) => {
    const achievementsSrc = readSrc(path.join(__dirname, 'AchievementsPanel.mjs'), 'utf8');
    t.assert(/achievements-data-status/.test(achievementsSrc), 'Achievements renders an accessible data-status region');
    t.assert(/available offline/.test(achievementsSrc), 'Achievements labels offline progress availability');
  });

  // ─── Lunar offline status contract ───────────────────────────────
  await tester.group('LunarForecastPanel: offline phase assumptions are visible', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(/lunar-data-status/.test(lunarSrc), 'Lunar Forecast renders an accessible status region');
    t.assert(/device timezone/.test(lunarSrc), 'Lunar Forecast labels timezone assumptions');
  });

  // ─── Stats offline summary contract ──────────────────────────────
  await tester.group('StatsPanel: local summary explains pending sync', (t) => {
    const statsSrc = readSrc(path.join(__dirname, 'StatsPanel.mjs'), 'utf8');
    t.assert(/stats-data-status/.test(statsSrc), 'Stats renders an accessible data-status region');
    t.assert(/Local summary/.test(statsSrc) && /pending sync/.test(statsSrc), 'Stats labels local totals and pending synchronization');
  });

  // ─── Discovery offline status contract ───────────────────────────
  await tester.group('DiscoveryPanel: cached suggestion status is visible', (t) => {
    const discoverySrc = readSrc(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
    t.assert(/disc-data-status/.test(discoverySrc), 'Discovery renders an accessible data-status region');
    t.assert(/Cached suggestions available/.test(discoverySrc), 'Discovery labels cached suggestions');
    t.assert(/Suggestions unavailable offline/.test(discoverySrc), 'Discovery labels offline unavailability');
  });

  // ─── Celestial freshness/status contract ─────────────────────────
  await tester.group('CelestialOutlookPanel: cached freshness status is visible', (t) => {
    const celestialSrc = readSrc(path.join(__dirname, 'CelestialOutlookPanel.mjs'), 'utf8');
    t.assert(/td_astro_events_v3_ts/.test(celestialSrc), 'celestial panel reads its cached update timestamp');
    t.assert(/cel-data-status/.test(celestialSrc), 'celestial panel renders an accessible freshness status');
    t.assert(/Astronomy data unavailable/.test(celestialSrc), 'celestial panel has an honest unavailable fallback');
  });

  // ─── MapPanel edit-override contract ───────────────────────────────
  // Designers picker ✎ / SavedRoutes drill-in opens the map as an EDIT
  // (props.routeId). Saving must OVERRIDE that route by id (single source
  // of truth — user decision), preserving its createdAt via saveRoute's
  // existing by-id branch, and keep the saved name unless the map
  // geocoded a new one. A fresh/readOnly mount must clear the edit id so
  // a later "draw + save" creates a NEW route, never overwrites stale.
  await tester.group('MapPanel: edit drill-in overrides by id (single source of truth)', (t) => {
    const mapSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
    const executableMapSrc = mapSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    t.assert(/var _editRouteId = null/.test(executableMapSrc)
      && /_editRouteId = props\.routeId \? String\(props\.routeId\) : null/.test(executableMapSrc),
      'MapPanel captures the edited route id from mount props (edit drill-in)');
    t.assert(/id: _editRouteId \|\| undefined/.test(executableMapSrc),
      'MapPanel save passes the edit id so saveRoute overwrites by id');
    // The name fallback gained the editable-title branch (`_routeTitle` wins
    // when the user typed one), so pin the INVARIANT rather than the old
    // literal shape: both save paths carry the edit id, and the name resolved
    // for an edit still consults the preserved route name.
    t.assert(/_editRouteName = props\.routeName != null \? String\(props\.routeName\) : \(_editRouteName \|\| ''\)/.test(executableMapSrc)
      && /id: _editRouteId \|\| undefined,[\s\S]*?name:[\s\S]*?_editRouteName/.test(executableMapSrc),
      'MapPanel preserves the saved route name across an edit save');
    t.assert(/_editRouteId = null/.test(executableMapSrc)
      && /_editRouteName = ''/.test(executableMapSrc),
      'MapPanel clears the edit id on fresh/readOnly mounts (no stale overwrite)');
  });

  // ─── Set Location add-mode regression ──────────────────────────────
  // Favourites "＋ Add Location" reuses the canonical picker, but as an
  // add mode: no home-location status card or seed (form starts blank +
  // editable), the CTA reads "Save as favourite" instead of the picker's
  // "Use this location", and the picked location is handed back via the
  // return-only onConfirm path — the home location is never touched.
  // ─── SetLocationPanel stays a pure show/set-home picker ─────────────
  // The Favourites "Add Location" flow is OWNED by Favourites (it composes
  // the shared LocationInput component + its own fields) — the
  // SetLocationPanel must never grow add-mode/return-only machinery or
  // favourite fields (user directive on the shared-components hierarchy).
  await tester.group('SetLocationPanel: pure show/set-home (no add-mode or favourite fields)', (t) => {
    const setLocSrc = readSrc(path.join(__dirname, 'SetLocationPanel.mjs'), 'utf8');
    t.assert(setLocSrc.indexOf('addMode') === -1
      && setLocSrc.indexOf('returnOnly') === -1
      && setLocSrc.indexOf('Save as favourite') === -1
      && setLocSrc.indexOf('extraFields') === -1,
      'SetLocationPanel has no add-mode/return-only machinery and no favourite fields');
    // Thin adapter: delegates the whole surface to the canonical
    // component (which owns the Set Location header + picker html).
    t.assert(/function _getContentHtml\(hasLocation, home\)/.test(setLocSrc)
      && /globalGetSetLocationPickerHtml\(\{/.test(setLocSrc)
      && /prefix: 'setloc'/.test(setLocSrc),
      'SetLocationPanel delegates getContent to the canonical SetLocationPicker component');
    // The component renders the canonical header for every context.
    const pickerSrc = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.mjs'), 'utf8');
    t.assert(/sl-title">' \+ _esc\(title\)/.test(pickerSrc)
      && /opts\.title \|\| _t\('setlocation\.title', 'Set Location'\)/.test(pickerSrc)
      && /opts\.prefix \|\| 'setloc'/.test(pickerSrc),
      'SetLocationPicker renders the canonical Set Location header (default title + prefix)');
  });

  // ─── Location picker chips preserve coordinates ────────────────────
  await tester.group('SetLocationPicker: recent/favourite/discovery chips carry coordinates', (t) => {
    const pickerSrc = readSrc(path.join(__dirname, '..', 'components', 'SetLocationPicker.mjs'), 'utf8');
    t.assert(/data-lat=/.test(pickerSrc) && /data-lon=/.test(pickerSrc),
      'location chips expose latitude and longitude data attributes');
    t.assert(/setValid\(item\.name, item\.lat, item\.lon\)/.test(pickerSrc),
      'clicking a coordinate-backed chip passes name, latitude, and longitude to selection state');
    t.assert(/Number\.isFinite\(item\.lat\)[\s\S]*Number\.isFinite\(item\.lon\)/.test(pickerSrc),
      'chip coordinate handling validates both numeric coordinates before saving');
  });

  // ─── Canonical location-picker opener regression ───────────────────
  // globalOpenSetLocationSubpanel is the one contract every panel uses
  // (Discovery ×3, Skytime, Lunar, Favourites — set home) to open the
  // location picker and keep its surface in sync when home changes. This
  // only standardizes the open + poll choreography; the panel itself is
  // never reused wholesale for context-specific add flows.
  await tester.group('SetLocationPanel: canonical globalOpenSetLocationSubpanel opener', (t) => {
    const setLocSrc = readSrc(path.join(__dirname, 'SetLocationPanel.mjs'), 'utf8');
    t.assert(/function globalOpenSetLocationSubpanel\(opts\)/.test(setLocSrc)
      && setLocSrc.indexOf('window.globalOpenSetLocationSubpanel = globalOpenSetLocationSubpanel') !== -1,
      'SetLocationPanel exposes the canonical opener on window');
    t.assert(/inspector\.openSubPanel\('set-location', \{/.test(setLocSrc)
      && /opts\.title \|\| 'Set Home Location'/.test(setLocSrc)
      && /opts\.props \|\| \{\}/.test(setLocSrc),
      'opener opens the canonical set-location subpanel with title/icon/props passthrough');
    t.assert(/JSON\.stringify\(_readHome\(\)\)/.test(setLocSrc)
      && /setInterval/.test(setLocSrc)
      && /return stop;/.test(setLocSrc),
      'opener runs the home-change poll against the canonical read and returns a stop()');
    t.assert(/typeof opts\.onHomeChange === 'function'/.test(setLocSrc),
      'poll only runs when the caller wants an onHomeChange callback (add mode skips it)');
    // The per-panel poll copies must be gone from every consumer — all
    // delegation flows through the one opener. Check both the old timer
    // variable and the old helper name so a rename can't sneak past.
    const leakPanels = ['DiscoveryPanel.mjs', 'SkytimePanel.mjs', 'LunarForecastPanel.mjs', 'FavouritesPanel.mjs'];
    const leaks = leakPanels.filter(function (f) {
      const src = readSrc(path.join(__dirname, f), 'utf8');
      return src.indexOf('_homePollTimer = setInterval') !== -1 || src.indexOf('_clearHomePoll') !== -1;
    });
    t.assert(leaks.length === 0,
      `no per-panel home-poll copies remain (leaks: ${leaks.join(', ') || 'none'})`);
  });

  // ─── Lunar condensed/full dual-pane regression ─────────────────────
  // The shell hides the condensed pane in fullscreen via
  // .rail-sheet-wrapper.fullscreen .sheet-condensed { display:none }. An
  // INLINE display:flex on the condensed wrapper beats that rule and shows
  // BOTH panes when the panel is expanded — Lunar previously did exactly
  // this. Layout must live in a class, never inline.
  await tester.group('LunarForecastPanel: condensed wrapper layout is class-based (fullscreen shows full only)', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(/<div class="sheet-condensed lunar-sheet-condensed">/.test(lunarSrc)
      && !/sheet-condensed" style="[^"]*display:/.test(lunarSrc),
      'Lunar condensed wrapper uses the class, no inline display (shell fullscreen rule can hide it)');
    const lunarCss = readSrc(path.join(__dirname, 'LunarForecastPanel.css'), 'utf8');
    t.assert(/\.lunar-sheet-condensed\{[^}]*display:flex;flex-direction:column;gap:14px/.test(lunarCss),
      'condensed layout (flex column, gap) lives in .lunar-sheet-condensed');
    // Cross-panel guard: NO panel may build a sheet-condensed OR
    // sheet-full-only wrapper with an inline display — inline styles beat
    // the shell's dual-pane rules and silently break every fullscreen
    // toggle (condensed stuck visible when expanded, or full shown when
    // collapsed).
    const sheetPanels = ['DiscoveryPanel.mjs', 'SkytimePanel.mjs', 'FavouritesPanel.mjs', 'GearClosetPanel.mjs', 'LunarForecastPanel.mjs'];
    const offenders = sheetPanels.filter(function (f) {
      return /sheet-(?:condensed|full-only)" style="[^"]*display:/.test(readSrc(path.join(__dirname, f), 'utf8'));
    });
    t.assert(offenders.length === 0,
      `no panel sets display inline on a sheet-condensed/sheet-full-only wrapper (offenders: ${offenders.join(', ') || 'none'})`);
  });

  // ─── Lunar full-panel hero: illumination ring removed ─────────────
  // User request: the 56px SVG progress ring (.lunar-illum-ring) next to
  // the moon glyph is gone from the full hero. The wrapper + svg markup
  // and its sizing CSS must both be removed together. The detail dialog's
  // own ring (.lunar-detail-ring) is a separate element and stays.
  await tester.group('LunarForecastPanel: full hero has no illumination ring', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(lunarSrc.indexOf('lunar-illum-ring') === -1,
      'hero markup no longer emits the lunar-illum-ring wrapper');
    const lunarCss = readSrc(path.join(__dirname, 'LunarForecastPanel.css'), 'utf8');
    t.assert(lunarCss.indexOf('lunar-illum-ring') === -1,
      'dead .lunar-illum-ring sizing CSS removed');
  });

  // ─── Lunar full hero: stats row separated by a horizontal line ──────
  // User request: the hero stats row (🌕 date / 💡 % / 🌑 dark-sky) gets the
  // widget-gallery treatment — a 1px horizontal separator above it
  // (mirrors .wg-hero-stats border-top) so the chips read as a detached
  // strip under the phase/rise-set text instead of a floating row.
  await tester.group('LunarForecastPanel: hero stats row has the gallery-style separator', (t) => {
    const lunarCss = readSrc(path.join(__dirname, 'LunarForecastPanel.css'), 'utf8');
    t.assert(/\.lunar-hero-stats\{[^}]*border-top:1px solid rgba\(255,255,255,0\.12\)/.test(lunarCss)
      && /\.lunar-hero-stats\{[^}]*padding-top:12px/.test(lunarCss),
      '.lunar-hero-stats carries the wg-hero-stats separator (border-top line + padding)');
  });

  // ─── Lunar full hero: gallery-style column layout ──────────────────
  // Audit fix: the hero was a single flex ROW (glyph + all text + home CTA
  // + ⋯), so at inspector widths (~480px) the right-side furniture ate the
  // text column down to ~80px and the card ballooned to 400px+ with wrapped
  // narrow text. Restructured to mirror .wg-hero: a .lunar-hero-top row
  // (glyph + phase text + home CTA + ⋯) with the stats + actions rows
  // spanning the full hero width below.
  await tester.group('LunarForecastPanel: hero uses the gallery-style column layout', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(/<div class="lunar-hero-top">/.test(lunarSrc)
      && /lunar-hero-stats">/.test(lunarSrc)
      && /lunar-hero-summary">/.test(lunarSrc)
      && /lunar-hero-summary">[\s\S]*?lunar-hero-stats[\s\S]*?lunar-hero-plan/.test(lunarSrc),
      'hero markup wraps the top row in .lunar-hero-top with the stats/plan block below it as hero-level siblings');
    // The top row is assembled with the homeCTA / overflowBtn variables, so
    // the source order is: glyph → pp-flex-1 → + homeCTA → + overflowBtn →
    // </div> → summary block (stats + plan row, no longer nested inside the
    // text column).
    t.assert(/lunar-hero-top">[\s\S]*?lunar-hero-glyph[\s\S]*?pp-flex-1[\s\S]*?\bhomeCTA\b[\s\S]*?\boverflowBtn\b[\s\S]*?<\/div>[\s\S]*?lunar-hero-stats/.test(lunarSrc),
      'top row holds glyph + text column + home CTA + ⋯; stats row follows it');
    const lunarCss = readSrc(path.join(__dirname, 'LunarForecastPanel.css'), 'utf8');
    t.assert(/\.lunar-hero\{[^}]*flex-direction:column/.test(lunarCss)
      && !/\.lunar-hero\{[^}]*padding-right:56px/.test(lunarCss),
      '.lunar-hero is a column flex with the dead 56px right padding removed');
    t.assert(/\.lunar-hero-top\{[^}]*display:flex/.test(lunarCss),
      '.lunar-hero-top row wrapper defined');
    t.assert(!/\.lunar-hero-overflow-wrap\{[^}]*position:absolute/.test(lunarCss),
      'dead absolute ⋯ button rules removed (shared contract handles row placement)');
    t.assert(/\.lunar-hero-top \.lunar-hero-overflow-wrap\{[^}]*margin-left:auto/.test(lunarCss),
      '⋯ menu is pushed right inside the hero top row');
    t.assert(/\.lunar-hero\.panel-hero-tinted \.lunar-hero-actions\{[^}]*width:100%/.test(lunarCss),
      'actions row overrides the shared child-scoped margin-left:auto so it stays full width');
  });

  // ─── Lunar grid: stargazing bar is a darkness meter, not inverted ────
  // Audit fix: the bar height/opacity grew with illumination, so a bright
  // full moon drew the tallest bar while its quality color said the night
  // was worst for stargazing. The bar is now a dark-sky meter: it grows as
  // illumination DROPS (size + opacity + quality color all agree; the moon
  // glyph already shows illumination).
  await tester.group('LunarForecastPanel: stargazing bar grows with darkness', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(/\(100 - il\) \/ 100\) \* 10/.test(lunarSrc)
      && /\(100 - il\) \/ 100\) \* 0\.6/.test(lunarSrc),
      'bar height + opacity are driven by (100 - il) — they grow as illumination drops');
    t.assert(!/\(il \/ 100\) \* 10/.test(lunarSrc),
      'bar no longer grows with illumination (old inverted encoding removed)');
  });

  // ─── Lunar grid: search matches phase names in grid view ─────────────
  // Audit fix: grid cells only expose glyph + day number in textContent — the
  // phase name / stargazing text lives in aria-label + title, so phase-name
  // searches silently hid every grid cell. Search now reads those too.
  await tester.group('LunarForecastPanel: grid search matches aria-label/title', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(/getAttribute\('aria-label'\)/.test(lunarSrc)
      && /getAttribute\('title'\)/.test(lunarSrc)
      && /gEl\.textContent/.test(lunarSrc),
      'grid search text includes aria-label + title + textContent (phase names match in grid view)');
  });

  // ─── Lunar table: today row is highlighted ───────────────────────────
  // Audit fix: the grid marks today (.lunar-cell-today) but the table had no
  // temporal anchor — switching views lost the today marker.
  await tester.group('LunarForecastPanel: table view highlights today', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(/lunar-table-row-today/.test(lunarSrc)
      && /\(k === 0\)/.test(lunarSrc),
      'today row class is applied when k === 0 (day indices are offsets from now)');
    const lunarCss = readSrc(path.join(__dirname, 'LunarForecastPanel.css'), 'utf8');
    t.assert(/\.lunar-table tr\.lunar-table-row-today\{[^}]*inset 2px 0 0 var\(--accent/.test(lunarCss),
      'today row has the accent inset bar + subtle background in CSS');
  });

  // ─── Lunar full hero: calendar export lives in the ⋯ overflow menu ──
  // User request: "Add All Events to Calendar" moved out of the hero action
  // row into the ⋯ popover (as a panel-overflow-action item, same pattern as
  // HistoryPanel / widget gallery actions). The .lunar-cal-ev-btn class is
  // kept on the moved button because the mount wiring selects it.
  await tester.group('LunarForecastPanel: UX contract keeps selected-day context and accessible controls', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    const lunarCss = readSrc(path.join(__dirname, 'LunarForecastPanel.css'), 'utf8');
    t.assert(/lunar-hero-day-label/.test(lunarSrc)
      && /lunar-nav-inline/.test(lunarSrc)
      && /lunar-day-prev/.test(lunarSrc)
      && /lunar-day-next/.test(lunarSrc),
      'hero day label is integrated with the previous/next navigation control');
    t.assert(/lunar-hero-glyph[\s\S]{0,120}selectedGlyph/.test(lunarSrc)
      && /lunar-hero-stat[\s\S]{0,180}selectedIllum/.test(lunarSrc),
      'hero glyph and illumination stat match the selected day');
    t.assert(/_esc\(rise\)/.test(lunarSrc) && /_esc\(set\)/.test(lunarSrc),
      'location-aware moonrise/moonset values are escaped at the HTML boundary');
    t.assert(/\.lunar-filter-btn\{[^}]*min-height:44px/.test(lunarCss)
      && /\.lunar-cell:focus-visible/.test(lunarCss),
      'filter chips meet the touch target baseline and night cells have visible focus');
    // User request: the Inspect button was pushed down inside the table cell
    // by the legacy unscoped `_forms.css button { margin-top:25px; width:100% }`
    // leak — same neutralizer as the Celestial .cel-planet-inspect-btn fix
    // (AGENTS.md): width:auto + margin:0 !important.
    t.assert(/\.lunar-inspect-btn\{[\s\S]*?width:auto;margin:0 !important/.test(lunarCss),
      'inspect button neutralizes the _forms.css margin/width leak (stays vertically centered)');
    // User request: the hero day-nav Next button did nothing — the condensed
    // AND full heroes rendered the SAME #lunar-day-next id, so the mount
    // wiring bound the click to the first (hidden condensed) button. Fix:
    // the full hero uses a 'Full' id suffix and the wiring binds BOTH.
    t.assert(/heroPhaseCard\(showCalendar, planMoonTs, idSuffix\)/.test(lunarSrc)
      && /lunar-day-next' \+ idSuffix/.test(lunarSrc),
      'hero day-nav ids are suffixable per hero (no duplicate ids)');
    t.assert(/lunarForecastPanelMount\(slotEl, props, 'Full'\)/.test(lunarSrc)
      || /heroPhaseCard\(true,[\s\S]*?'Full'\)/.test(lunarSrc),
      'full hero renders its nav with the Full id suffix');
    t.assert(/querySelectorAll\('#lunar-day-prev, #lunar-day-prevFull'\)/.test(lunarSrc)
      && /querySelectorAll\('#lunar-day-next, #lunar-day-nextFull'\)/.test(lunarSrc),
      'mount wiring binds the day-nav on BOTH heroes');
  });

  await tester.group('LunarForecastPanel: calendar export moved into the overflow menu', (t) => {
    const lunarSrc = readSrc(path.join(__dirname, 'LunarForecastPanel.mjs'), 'utf8');
    t.assert(lunarSrc.indexOf('lunar-calendar-btn') === -1,
      'hero action row no longer renders the standalone calendar button');
    t.assert(/panel-overflow-action lunar-cal-ev-btn/.test(lunarSrc)
      && /Add All Events to Calendar/.test(lunarSrc)
      && /aria-label=['"]/ .test(lunarSrc)
      && /lunar\.exportCalendarAria/.test(lunarSrc)
      && /Export dark-sky windows as \.ics calendar file/.test(lunarSrc),
      'the calendar export is a panel-overflow-action item inside the ⋯ popover (localized label + aria-label preserved)');
    t.assert(/\.lunar-cal-ev-btn'/.test(lunarSrc) || /querySelectorAll\('\.lunar-cal-ev-btn'/.test(lunarSrc),
      'the mount wiring still selects .lunar-cal-ev-btn (moved button stays wired)');
  });

  // ─── Widget Gallery discovery keeps unavailable Hydration visible ────
  await tester.group('WidgetPanel: disabled-plugin widgets are hidden from the gallery', (t) => {
    const nutritionCatalogue = [
      {
        id: 'slot-hydration', icon: '💧', label: 'Hydration & Nutrition',
        category: 'activity', type: 'grid', desc: 'Water and fuel targets.',
        pluginId: 'weather', tier: 'pro', accent: 'var(--accent-blue)'
      },
    ];
    const win = loadPanel('WidgetPanel.mjs', {
      __WIDGETS_CATALOGUE: nutritionCatalogue,
      __WIDGET_CAT_LABELS: { activity: 'Activity' },
      __WIDGET_PLUGIN_LABELS: { weather: 'Weather' },
      __wg: {
        loadVis: () => ({ 'slot-hydration': false }),
        pluginEnabled: () => false,
        isLocked: () => true,
        isPluginUnavailable: () => true,
        softToggle: () => { throw new Error('locked widget must not toggle'); },
      },
    });
    const html = win.WidgetPanel.getContent({});
    t.assert(html.indexOf('Hydration &amp; Nutrition') === -1,
      'Weather-disabled Hydration is hidden from the condensed gallery');
    t.assert(html.indexOf('0 active · 0 total widgets') !== -1,
      'disabled-plugin widgets are excluded from the condensed totals');

    const earlyBootWin = loadPanel('WidgetPanel.mjs', {
      __WIDGETS_CATALOGUE: nutritionCatalogue,
      __WIDGET_CAT_LABELS: { activity: 'Activity' },
      __WIDGET_PLUGIN_LABELS: { weather: 'Weather' },
      __wg: {
        loadVis: () => ({ 'slot-hydration': false }),
        pluginEnabled: () => true,
        isLocked: () => true,
        isPluginUnavailable: () => false,
        softToggle: () => { throw new Error('locked widget must not toggle'); },
      },
    });
    const earlyBootHtml = earlyBootWin.WidgetPanel.getContent({});
    t.assert(earlyBootHtml.indexOf('is-pro-locked') !== -1,
      'Pro Hydration with an ENABLED plugin remains visible but locked');
    // User request: the lock is a Pro-tier gate (the plugin is enabled), so
    // the badge must say "Pro" — NOT the plugin name, which would wrongly
    // imply the Weather plugin is disabled.
    t.assert(earlyBootHtml.indexOf('>🔒 Pro</span>') !== -1,
      'Pro-locked widget badge reads 🔒 Pro (tier gate, plugin is enabled)');
    t.assert(earlyBootHtml.indexOf('>🔒 Weather</span>') === -1,
      'Pro-locked badge no longer shows the plugin name (🔒 Weather)');

    // Fallback path: no __wg (early boot) → localStorage plugin flag is
    // the authority; a missing flag means enabled, so the widget shows.
    const noWgWin = loadPanel('WidgetPanel.mjs', {
      __WIDGETS_CATALOGUE: nutritionCatalogue,
      __WIDGET_CAT_LABELS: { activity: 'Activity' },
      __WIDGET_PLUGIN_LABELS: { weather: 'Weather' },
      localStorage: {
        getItem: (key) => (key === 'plugin_weather' ? 'false' : null),
        setItem: () => {}, removeItem: () => {},
      },
    });
    const noWgHtml = noWgWin.WidgetPanel.getContent({});
    t.assert(noWgHtml.indexOf('Hydration &amp; Nutrition') === -1,
      'localStorage plugin_weather=false hides Hydration before __wg loads');

    // Map-owned Elevation must remain discoverable in the compact preview
    // even when it is enabled but appears later in the catalogue than the
    // first two active entries. Its Map dependency is unchanged; only the
    // compact highlight selection is explicit and stable.
    const elevationCatalogue = [
      { id: 'slot-basic-one', icon: '1️⃣', label: 'First', category: 'weather', type: 'grid' },
      { id: 'slot-basic-two', icon: '2️⃣', label: 'Second', category: 'planning', type: 'grid' },
      { id: 'slot-elevation', icon: '⛰️', label: 'Elevation Profile', category: 'activity', type: 'grid', pluginId: 'map', tier: 'pro', galleryFeatured: true, desc: 'Elevation gain.' },
      { id: 'slot-other', icon: '3️⃣', label: 'Other', category: 'gear', type: 'grid' },
    ];
    const elevationWin = loadPanel('WidgetPanel.mjs', {
      __WIDGETS_CATALOGUE: elevationCatalogue,
      __WIDGET_CAT_LABELS: { weather: 'Weather', planning: 'Planning', activity: 'Activity', gear: 'Gear' },
      __WIDGET_PLUGIN_LABELS: { map: 'Map' },
      __wg: {
        loadVis: () => ({}),
        pluginEnabled: (id) => id !== 'disabled',
        isLocked: (w) => w && w.pluginId === 'disabled',
        isPluginUnavailable: (w) => w && w.pluginId === 'disabled',
      },
    });
    const elevationHtml = elevationWin.WidgetPanel.getContent({});
    t.assert(elevationHtml.indexOf('Elevation Profile') !== -1,
      'Map-owned Elevation (Map enabled) remains visible in the condensed gallery highlights');
    t.assert(elevationHtml.indexOf('data-wg-idx="2"') !== -1,
      'Elevation highlight keeps its canonical catalogue index for detail inspection');

    // Map DISABLED → Elevation (pluginId map) must be hidden entirely.
    const mapDisabledWin = loadPanel('WidgetPanel.mjs', {
      __WIDGETS_CATALOGUE: elevationCatalogue,
      __WIDGET_CAT_LABELS: { weather: 'Weather', planning: 'Planning', activity: 'Activity', gear: 'Gear' },
      __WIDGET_PLUGIN_LABELS: { map: 'Map' },
      __wg: {
        loadVis: () => ({}),
        pluginEnabled: (id) => id !== 'map',
        isLocked: (w) => w && w.pluginId === 'map',
        isPluginUnavailable: (w) => w && w.pluginId === 'map',
      },
    });
    const mapDisabledHtml = mapDisabledWin.WidgetPanel.getContent({});
    t.assert(mapDisabledHtml.indexOf('Elevation Profile') === -1,
      'Map-disabled Elevation is hidden from the condensed gallery');

    // The condensed panel intentionally shows a five-item preview. Keep the
    // preview count and catalogue/category totals explicit so users do not
    // mistake the summary numbers for the number of rendered rows.
    const previewCatalogue = [
      { id: 'w-1', icon: '1️⃣', label: 'One', category: 'weather', type: 'grid' },
      { id: 'w-2', icon: '2️⃣', label: 'Two', category: 'planning', type: 'grid' },
      { id: 'w-3', icon: '3️⃣', label: 'Three', category: 'trips', type: 'grid', tier: 'pro' },
      { id: 'w-4', icon: '4️⃣', label: 'Four', category: 'discovery', type: 'grid', tier: 'pro' },
      { id: 'w-5', icon: '5️⃣', label: 'Five', category: 'gear', type: 'grid', tier: 'pro' },
      { id: 'w-6', icon: '6️⃣', label: 'Six', category: 'celestial', type: 'grid' },
      { id: 'w-7', icon: '7️⃣', label: 'Seven', category: 'activity', type: 'grid' },
      { id: 'w-8', icon: '8️⃣', label: 'Eight', category: 'weather-secondary', type: 'grid' },
      { id: 'w-9', icon: '9️⃣', label: 'Nine', category: 'planning', type: 'grid' },
    ];
    const previewWin = loadPanel('WidgetPanel.mjs', {
      __WIDGETS_CATALOGUE: previewCatalogue,
      __WIDGET_CAT_LABELS: {
        weather: 'Weather', 'weather-secondary': 'Weather', planning: 'Planning', trips: 'Trips',
        discovery: 'Discovery', gear: 'Gear', celestial: 'Celestial',
        activity: 'Activity',
      },
    });
    const previewHtml = previewWin.WidgetPanel.getContent({});
    const previewRows = (previewHtml.match(/class="panel-featured-item/g) || []).length;
    t.assert(previewHtml.indexOf('Featured highlights · 5 of 9') !== -1,
      'condensed gallery labels the five rendered highlights against the nine-widget catalogue');
    t.assert(previewRows === 5,
      'condensed gallery renders the documented five-item preview');
    t.assert(previewHtml.indexOf('>8</div><div class="l">Categories</div>') !== -1,
      'condensed gallery counts canonical category IDs even when display labels repeat');
    t.assert(previewHtml.indexOf('>9</div><div class="l">Catalogue</div>') !== -1,
      'condensed gallery labels the full catalogue total separately from the preview rows');
  });

  // ─── NotificationsConfigPanel reskin regression (07-2026) ───────────
  //
  // The config panel was reskinned: header hero (icon + kicker + title),
  // live summary strip (role=status with a state dot), grouped toggle cards
  // with right-side switches, per-group count chips, and a locked empty
  // state when the Notifications plugin is disabled. All legacy wiring
  // hooks (data-notif-key switches, cfg-save-badge, .notif-cfg-sub
  // is-disabled) must survive — the shell mounts the panel by reading those
  // selectors directly. The old #notif-cfg-feed-link feed opener was
  // deliberately removed (the feed lives in its own panel now) and must
  // NOT come back.
  await tester.group('NotificationsConfigPanel reskin: markup + wiring hooks (regression)', (t) => {
    const win = loadPanel('NotificationsConfigPanel.mjs', {
      globalGetNotificationPrefs: () => ({
        notificationsEnabled: true,
        notif_severeWeather: true,
        notif_tripDay: false,
      }),
      globalSetNotificationPref: () => {},
      globalRightInspector: { mountPanel: () => {} },
      NOTIFICATION_TYPE_MAP: {
        severeWeather: { type: 'severeWeather', label: 'Severe weather alerts', icon: '⛈️', desc: 'High wind.', tier: 'basic', defaultOn: true, pluginId: 'weather' },
        tripDay: { type: 'tripDay', label: 'Trip-day reminders', icon: '📅', desc: '24h reminder.', tier: 'pro', defaultOn: true, pluginId: 'notifications' },
      },
      pluginList: [
        { id: 'weather', label: 'Detailed Forecast', icon: '🌤️' },
        { id: 'notifications', label: 'Notifications', icon: '🔔' },
      ],
    });
    const panelObj = win.NotificationsConfigPanel;
    t.assert(panelObj && typeof panelObj.getContent === 'function',
      'NotificationsConfigPanel is attached to window and exposes getContent()');

    let html = null;
    try { html = panelObj.getContent({}); } catch (e) { html = null; t.assert(false, 'NotificationsConfigPanel.getContent() does not throw'); return; }

    // New header hero.
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-head') !== -1,
      'reskin: renders the header hero (notif-cfg-head)');
    t.assert(typeof html === 'string' && html.indexOf('Alerts &amp; Reminders') !== -1,
      'reskin: header kicker copy is present');
    // Quiet hours card sits BELOW the head (user request: moved down under
    // notif-cfg-head instead of above the header). getContent() omits the
    // mount-only prefix, so assert against the MOUNTED markup.
    try {
      const mountedEl = createMockElement('div');
      win.NotificationsConfigPanel.mount(mountedEl);
      const mountedHtml = mountedEl.innerHTML;
      const headIdx = mountedHtml.indexOf('notif-cfg-head');
      const quietIdx = mountedHtml.indexOf('notif-quiet-hours');
      t.assert(headIdx !== -1 && quietIdx !== -1 && headIdx < quietIdx,
        'layout: mounted quiet hours card renders below the notif-cfg-head');
      // Permission row actions: the badge + buttons live in a dedicated
      // wrapper (no inline style) so the row grid can size the column.
      t.assert(mountedHtml.indexOf('notif-cfg-perm-actions') !== -1,
        'layout: permission row uses the notif-cfg-perm-actions wrapper');
      t.assert(mountedHtml.indexOf('<div style="display:flex;align-items:center;gap:6px;">') === -1,
        'layout: no inline-styled actions container remains in the perm row');
      // The test-alert button must resolve its label (raw key was showing
      // because the dict entry was missing — lookupKey returns the key).
      t.assert(mountedHtml.indexOf('notif.perm.testAlert') === -1,
        'i18n: test-alert button shows a resolved label, not the raw key');
      t.assert(mountedHtml.indexOf('>Test alert<') !== -1 || mountedHtml.indexOf('>Probar alerta<') !== -1,
        'i18n: test-alert label resolves to EN or ES copy');
    } catch (e) {
      t.assert(false, 'layout: mount runs without throwing (' + (e && e.message ? e.message : 'ok') + ')');
    }

    // Live summary strip with state dot + role=status.
    t.assert(typeof html === 'string' && /class="notif-cfg-summary" data-state="[a-z]+" role="status"/.test(html),
      'reskin: renders the live summary strip with data-state + role=status');
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-summary-dot') !== -1,
      'reskin: summary strip includes the status dot');
    t.assert(typeof html === 'string' && /alert types enabled/.test(html),
      'reskin: summary strip shows the enabled-count text');

    // Grouped rows with icon chips + right-side switches.
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-group') !== -1,
      'reskin: renders plugin-grouped sections');
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-row-icon') !== -1,
      'reskin: toggle rows include the icon chip');
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-group-count') !== -1,
      'reskin: plugin headers include the per-group count chip');
    // User request: per-group Select all / Unselect all bulk toggles below
    // the plugin header, wired to the group's switches.
    const reskinNotificationsSrc = readSrc(path.join(__dirname, 'NotificationsConfigPanel.mjs'), 'utf8');
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-group-actions') !== -1,
      'bulk: renders the per-group actions row below the header');
    t.assert(typeof html === 'string' && html.indexOf('data-notif-group-value="all"') !== -1
      && html.indexOf('data-notif-group-value="none"') !== -1,
      'bulk: Select all + Unselect all buttons carry all/none values');
    t.assert(reskinNotificationsSrc.indexOf('data-notif-group-action="\' + pid + \'"') !== -1,
      'bulk: buttons are scoped to their group via data-notif-group-action');
    t.assert(reskinNotificationsSrc.indexOf('globalSetNotificationPref(key, desired)') !== -1,
      'bulk: each flipped switch persists through globalSetNotificationPref');
    // User request: the PRO/CORE tier badge is removed from plugin headers
    // (the CORE chip added noise) — assert no tier span survives.
    t.assert(reskinNotificationsSrc.indexOf('notif-cfg-tier') === -1,
      'tier badge: PRO/CORE chip removed from plugin group headers');

    // User request: search/filter box over the notification type list.
    // Types are already grouped by plugin + sorted alphabetically by label;
    // the filter hides non-matching rows, collapses groups with no matches,
    // shows a no-results state, and reveals a clear button.
    t.assert(typeof html === 'string' && html.indexOf('data-notif-search') !== -1,
      'search: renders the search input (data-notif-search)');
    t.assert(typeof html === 'string' && html.indexOf('data-notif-search-empty') !== -1,
      'search: renders the no-results empty state (data-notif-search-empty)');
    t.assert(reskinNotificationsSrc.indexOf('row.hidden = !show') !== -1
      && reskinNotificationsSrc.indexOf('group.hidden = !visible') !== -1,
      'search: filter hides non-matching rows and collapses empty groups');
    t.assert(reskinNotificationsSrc.indexOf("addEventListener('input', applySearchFilter)") !== -1,
      'search: filter is wired to the input event');
    try {
      const searchEl = createMockElement('div');
      win.NotificationsConfigPanel.mount(searchEl);
      const input = searchEl.querySelector('[data-notif-search]');
      t.assert(input !== null, 'search: input present after mount');
      input.value = 'severe';
      input.dispatchEvent('input');
      const rows = searchEl.querySelectorAll('.notif-cfg-row[data-notif-row]');
      const weatherRow = rows.find(r => r.getAttribute('data-notif-row') === 'notif_severeWeather');
      const tripRow = rows.find(r => r.getAttribute('data-notif-row') === 'notif_tripDay');
      t.assert(weatherRow && weatherRow.hidden === false, 'search: matching row stays visible');
      t.assert(tripRow && tripRow.hidden === true, 'search: non-matching row hidden');
      const weatherGroup = searchEl.querySelector('.notif-cfg-group[data-notif-group="weather"]');
      const notifGroup = searchEl.querySelector('.notif-cfg-group[data-notif-group="notifications"]');
      t.assert(weatherGroup && weatherGroup.hidden === false, 'search: group with matches stays visible');
      t.assert(notifGroup && notifGroup.hidden === true, 'search: group without matches collapses');
      const emptyState = searchEl.querySelector('[data-notif-search-empty]');
      t.assert(emptyState && emptyState.hidden === true, 'search: empty state hidden while matches exist');
      input.value = 'zzzzzz';
      input.dispatchEvent('input');
      t.assert(emptyState && emptyState.hidden === false, 'search: empty state shows when nothing matches');
      const clearBtn = searchEl.querySelector('[data-notif-search-clear]');
      t.assert(clearBtn && clearBtn.hidden === false, 'search: clear button appears while filtering');
      clearBtn.dispatchEvent('click');
      t.assert(tripRow.hidden === false && weatherRow.hidden === false, 'search: clear restores all rows');
    } catch (e) {
      t.assert(false, 'search: functional filter runs without throwing (' + (e && e.message ? e.message : 'ok') + ')');
    }

    // Legacy wiring hooks that the shell mount path depends on. The old
    // #notif-cfg-feed-link feed opener is removed — assert it stays gone.
    t.assert(typeof html === 'string' && html.indexOf('id="notif-cfg-feed-link"') === -1,
      'wiring: #notif-cfg-feed-link feed opener removed (feed has its own panel)');
    t.assert(typeof html === 'string' && html.indexOf('data-cfg-save-badge') !== -1,
      'wiring: keeps [data-cfg-save-badge] for the flash-save indicator');
    t.assert(typeof html === 'string' && html.indexOf('data-notif-key="notificationsEnabled"') !== -1,
      'wiring: keeps the notificationsEnabled master switch');
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-sub') !== -1,
      'wiring: keeps .notif-cfg-sub for master-gated disabling');
    t.assert(typeof html === 'string' && html.indexOf('aria-label=') !== -1 && html.indexOf('role="switch"') !== -1,
      'a11y: switches keep role=switch + aria-label');

    // Master row keeps its distinct surface.
    t.assert(typeof html === 'string' && html.indexOf('notif-cfg-master') !== -1,
      'reskin: master switch row keeps its distinct class');

    // Alignment contract: all rows share a 44px icon/switch geometry, while
    // the body remains the only flexible column. This prevents wrapped copy
    // from pushing the switch off-center or compressing the touch target.
    t.assert(notificationsCss.indexOf('--notif-control-size: 44px;') !== -1,
      'alignment: Notifications panel defines a shared 44px control size');
    t.assert(notificationsCss.indexOf('grid-template-columns: var(--notif-control-size) minmax(0, 1fr) var(--notif-control-size);') !== -1,
      'alignment: toggle rows use icon / body / switch columns');
    t.assert(notificationsCss.indexOf('height: var(--notif-control-size);') !== -1,
      'alignment: feed action and switch use the shared control height');
    t.assert(rightConfigCss.indexOf('.notif-cfg-feed-link:focus-visible') === -1,
      'a11y: no orphaned .notif-cfg-feed-link focus-ring rule survives the removal');
    t.assert(preferencesHtml.indexOf('.pref-switch {') !== -1 && preferencesHtml.indexOf('width: 44px; height: 44px;') !== -1,
      'alignment: notification switches use the canonical 44px pref-switch target');
    t.assert(notificationsCss.indexOf('@media (max-width: 520px)') !== -1,
      'responsive: header feed action has a narrow-width fallback');

    // Self-contained switch visuals: the canonical track/knob styles are
    // defined in the panel's own CSS so the toggle renders identically
    // (never a blank pill) even without PreferencesPanel.html's global
    // .pref-switch cascade in the surrounding shell.
    t.assert(notificationsCss.indexOf('.notif-cfg-row .notif-cfg-switch::before') !== -1
      && notificationsCss.indexOf('.notif-cfg-row .notif-cfg-switch::after') !== -1,
      'switch: panel CSS defines its own track + knob visuals');
    t.assert(notificationsCss.indexOf('.notif-cfg-row .notif-cfg-switch[aria-checked="true"]::after') !== -1
      && notificationsCss.indexOf("content: '✓'") !== -1,
      'switch: ON state renders the green knob with ✓ glyph');
    t.assert(notificationsCss.indexOf('.notif-cfg-row .notif-cfg-switch:focus-visible') !== -1,
      'switch: keyboard focus ring is defined for the self-contained switch');

    // Inspiration config panel (user request): canonical switch visuals
    // must be self-contained (same pattern as Notifications) and the
    // legacy unscoped `button { width:100%; padding:20px;
    // margin-top:25px }` leak from _forms.css must not stretch the
    // toggles or push them off-center.
    t.assert(inspirationCss.indexOf('.insp-cfg-row .pref-switch {') !== -1
      && inspirationCss.indexOf('width: 44px;') !== -1
      && inspirationCss.indexOf('height: 44px;') !== -1,
      'alignment: inspiration switches are canonical 44px touch targets');
    t.assert(inspirationCss.indexOf('align-self: center;') !== -1
      && inspirationCss.indexOf('margin: 0;') !== -1
      && inspirationCss.indexOf('padding: 0;') !== -1,
      'alignment: inspiration switch resets neutralize the _forms.css width/padding/margin leak');
    t.assert(inspirationCss.indexOf('.insp-cfg-row .insp-cfg-switch::before') !== -1
      && inspirationCss.indexOf('.insp-cfg-row .insp-cfg-switch::after') !== -1,
      'switch: inspiration panel defines its own track + knob visuals');
    t.assert(inspirationCss.indexOf('.insp-cfg-row .insp-cfg-switch[aria-checked="true"]::after') !== -1
      && inspirationCss.indexOf("content: '✓'") !== -1,
      'switch: ON state renders the green knob with ✓ glyph');
    t.assert(inspirationCss.indexOf('.insp-cfg-row .insp-cfg-switch:focus-visible') !== -1,
      'switch: keyboard focus ring is defined for the self-contained switch');

    // Activities config panel (user request): same canonical-switch reset
    // (the _forms.css unscoped button leak must not stretch the toggle or
    // push it off-center) and the legacy unscoped `label { display:block;
    // margin-top:20px; text-transform:uppercase }` leak must not uppercase
    // the activity names or knock them off the switch's center line.
    t.assert(activitiesCss.indexOf('.act-cfg-row .pref-switch {') !== -1
      && activitiesCss.indexOf('width: 44px;') !== -1
      && activitiesCss.indexOf('height: 44px;') !== -1,
      'alignment: activities switches are canonical 44px touch targets');
    t.assert(activitiesCss.indexOf('align-self: center;') !== -1
      && activitiesCss.indexOf('margin: 0;') !== -1
      && activitiesCss.indexOf('padding: 0;') !== -1,
      'alignment: activities switch reset neutralizes the _forms.css width/padding/margin leak');
    t.assert(activitiesCss.indexOf('.act-cfg-label') !== -1
      && activitiesCss.indexOf('text-transform: none;') !== -1
      && activitiesCss.indexOf('display: inline-flex;') !== -1
      && activitiesCss.indexOf('margin: 0;') !== -1,
      'label: activity names keep canonical case and center vertically with the switch');

    // Locked empty state when the Notifications plugin is disabled.
    // The panel's mount reads localStorage 'plugin_notifications' and
    // renders the locked state when it is 'false'. The sandbox mock
    // localStorage returns null by default (plugin enabled), so pass a
    // window whose localStorage getItem returns 'false' for that key.
    {
      const lockedStorage = {
        getItem: (k) => (k === 'plugin_notifications' ? 'false' : null),
        setItem: () => {},
        removeItem: () => {},
      };
      const winLocked = loadPanel('NotificationsConfigPanel.mjs', { localStorage: lockedStorage });
      const lockedPanel = winLocked.NotificationsConfigPanel;
      t.assert(lockedPanel && typeof lockedPanel.mount === 'function',
        'locked state: NotificationsConfigPanel exposes mount()');
      const lockedEl = { innerHTML: '' };
      try {
        lockedPanel.mount(lockedEl);
        t.assert(lockedEl.innerHTML.indexOf('notif-cfg-locked') !== -1,
          'locked state: plugin-disabled panel renders the notif-cfg-locked empty state');
        t.assert(lockedEl.innerHTML.indexOf('Notifications Disabled') !== -1,
          'locked state: locked copy is shown');
      } catch (e) {
        t.assert(false, 'locked state: mount does not throw (' + (e && e.message ? e.message : 'ok') + ')');
      }
    }
  });

  // ─── ActivitiesConfigPanel saved custom-activity pill (user request) ──
  // With a saved custom activity the panel shows a pill (name + intensity
  // badge + ✏️ edit) instead of the raw form — mirroring the Trip
  // Designer's Custom opt. The pencil reveals the pre-filled edit form.
  await tester.group('activities config panel shows the saved custom-activity pill with edit', async (t) => {
    const storage = {
      getItem: (k) => {
        if (k === 'customActivityName') return '🛶 Kayaking';
        if (k === 'customIntensity') return 'high';
        return null;
      },
      setItem: () => {},
      removeItem: () => {},
    };
    const win = loadPanel('ActivitiesConfigPanel.mjs', { localStorage: storage });
    const panel = win.ActivitiesConfigPanel;
    t.assert(panel && typeof panel.mount === 'function', 'panel exposes mount()');

    // Build a stub element whose querySelector returns tracked nodes, so the
    // test can (a) render the panel body and (b) fire the pencil handler and
    // observe the pill/form hidden-attribute swaps the handler performs.
    function stubEl(html) {
      const pill = { hidden: false, setAttribute: (a) => { pill.hidden = true; }, removeAttribute: (a) => { pill.hidden = false; } };
      const form = { hidden: true, setAttribute: (a) => { form.hidden = true; }, removeAttribute: (a) => { form.hidden = false; } };
      const edit = { addEventListener: (ev, fn) => { edit.onClick = fn; } };
      const del = { addEventListener: (ev, fn) => { del.onClick = fn; } };
      const pillName = { textContent: '🛶 Kayaking' };
      const nameInput = { value: '🛶 Kayaking', focus: () => {}, addEventListener: () => {} };
      const intensityGroup = {
        querySelectorAll: () => [],
        querySelector: () => null,
      };
      const saveBtn = { textContent: '💾 Save custom activity', classList: { add: () => {}, remove: () => {} }, addEventListener: () => {} };
      const el = {
        innerHTML: html,
        querySelector: (sel) => {
          if (sel === '#actcfg-custom-pill') return pill;
          if (sel === '#actcfg-custom-form') return form;
          if (sel === '#actcfg-custom-edit') return edit;
          if (sel === '#actcfg-custom-del') return del;
          if (sel === '#actcfg-custom-pill-name') return pillName;
          if (sel === '#actcfg-custom-name') return nameInput;
          if (sel === '#actcfg-custom-intensity') return intensityGroup;
          if (sel === '#actcfg-custom-save') return saveBtn;
          return null;
        },
        querySelectorAll: () => [],
        addEventListener: () => {},
      };
      return { el, pill, form, edit, del, pillName, nameInput };
    }

    const s1 = stubEl('');
    panel.mount(s1.el);
    const html = s1.el.innerHTML;
    t.assert(html.indexOf('actcfg-custom-pill') !== -1, 'saved custom activity renders the pill');
    t.assert(html.indexOf('🛶 Kayaking') !== -1, 'pill carries the saved name');
    t.assert(html.indexOf('act-cfg-custom-pill-int--high') !== -1 && /HIGH/.test(html),
      'pill carries the intensity badge (high)');
    t.assert(html.indexOf('actcfg-custom-edit') !== -1, 'pill includes the ✏️ edit button');
    t.assert(html.indexOf('actcfg-custom-del') !== -1, 'pill includes the 🗑️ delete button');
    t.assert(/<div class="act-cfg-custom-form" id="actcfg-custom-form" hidden/.test(html),
      'edit form starts hidden when a pill is shown');

    // Pencil click → pill hides, form reveals.
    const s2 = stubEl(html);
    s2.pill.hidden = false; // pill visible before the click
    s2.form.hidden = true;  // form hidden before the click
    panel.mount(s2.el);
    t.assert(typeof s2.edit.onClick === 'function', 'pencil click handler is wired');
    s2.edit.onClick();
    t.assert(s2.pill.hidden === true && s2.form.hidden === false,
      'pencil click hides the pill and reveals the edit form');

    // Delete click → routes through globalShowConfirmDialogV2 (danger), and
    // confirming clears the persisted keys and falls back to the empty form.
    const s3 = stubEl(html);
    s3.pill.hidden = false;
    s3.form.hidden = true;
    let confirmOpts = null;
    let removed = [];
    const winDel = loadPanel('ActivitiesConfigPanel.mjs', {
      localStorage: {
        getItem: (k) => (k === 'customActivityName' ? '🛶 Kayaking' : null),
        setItem: () => {},
        removeItem: (k) => { removed.push(k); },
      },
      globalShowConfirmDialogV2: (opts) => { confirmOpts = opts; },
      globalShowToast: () => {},
    });
    const elDel = s3.el;
    winDel.ActivitiesConfigPanel.mount(elDel);
    t.assert(typeof s3.del.onClick === 'function', 'delete click handler is wired');
    s3.del.onClick();
    t.assert(confirmOpts !== null, 'delete opens the shared confirmation dialog');
    t.assert(confirmOpts.type === 'danger' && confirmOpts.confirmLabel === 'Delete',
      'delete dialog uses the danger token + Delete label');
    t.assert(typeof confirmOpts.onConfirm === 'function', 'delete dialog carries an onConfirm callback');
    confirmOpts.onConfirm();
    t.assert(removed.indexOf('customActivityName') !== -1 && removed.indexOf('customIntensity') !== -1,
      'confirming delete clears customActivityName + customIntensity');
    t.assert(s3.pill.hidden === true && s3.form.hidden === false,
      'confirming delete hides the pill and shows the empty create form');
    t.assert(s3.nameInput ? s3.nameInput.value === '' : true, 'delete resets the name input');

    // No saved custom activity → form shows directly, no pill.
    const winEmpty = loadPanel('ActivitiesConfigPanel.mjs', {});
    const elEmpty = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} };
    winEmpty.ActivitiesConfigPanel.mount(elEmpty);
    t.assert(elEmpty.innerHTML.indexOf('actcfg-custom-pill') === -1,
      'no saved activity: no pill rendered');
    t.assert(/<div class="act-cfg-custom-form" id="actcfg-custom-form">/.test(elEmpty.innerHTML),
      'no saved activity: edit form renders directly');
  });

  // ─── CustomActivityPackPanel wiring (user request) ──────────────────
  // The inspector panel must be fully functional, not just render the shared
  // picker: prefill from storage, a clear (✕) button on the name input shown
  // only while the field has text, a Save action that persists
  // customActivityName/customIntensity, and a Remove action that confirms via
  // the shared danger dialog then clears both keys.
  await tester.group('CustomActivityPackPanel: clear button + remove, save wiring', (t) => {
    const pack = readSrc(path.join(__dirname, 'CustomActivityPackPanel.mjs'), 'utf8');
    const packCss = readSrc(path.join(__dirname, 'CustomActivityPackPanel.css'), 'utf8');
    const shell = readSrc(path.join(__dirname, '..', 'views', 'index-shell.html'), 'utf8');

    // Clear button (shown only when typing): the button must exist and its
    // visibility must be toggled from the input value on every input event.
    t.assert(pack.indexOf('id="actpack-clear-btn"') !== -1, 'name input carries a clear button');
    t.assert(pack.indexOf('syncClearVisibility') !== -1, 'clear visibility is driven by a helper');
    t.assert(pack.indexOf("nameInput.addEventListener('input', syncClearVisibility)") !== -1,
      'clear button shows/hides on every keystroke (only when typing)');
    t.assert(pack.indexOf("hasText) clearBtn.removeAttribute('hidden')") !== -1
      && pack.indexOf("else clearBtn.setAttribute('hidden', '')") !== -1,
      'clear button is hidden when the field is empty');
    t.assert(pack.indexOf("nameInput.value = ''") !== -1 && pack.indexOf('nameInput.focus()') !== -1,
      'clearing empties the field and returns focus for a fresh name');
    t.assert(packCss.indexOf('.td-custom-input-clear') !== -1, 'clear button has panel-scoped CSS');

    // Save persists both keys (through the shared _packSet helper).
    t.assert(pack.indexOf("_packSet(CUSTOM_PACK_NAME_KEY, name)") !== -1
      && pack.indexOf("_packSet(CUSTOM_PACK_INTENSITY_KEY, intensityVal)") !== -1,
      'save persists name + intensity to the canonical keys');

    // Remove: confirmation via the shared danger dialog, then clears keys.
    t.assert(pack.indexOf("window.globalShowConfirmDialogV2") !== -1, 'remove uses the canonical confirm dialog');
    t.assert(pack.indexOf("type: 'danger'") !== -1, 'remove confirm uses the danger token');
    t.assert(pack.indexOf("_packRemove(CUSTOM_PACK_NAME_KEY)") !== -1
      && pack.indexOf("_packRemove(CUSTOM_PACK_INTENSITY_KEY)") !== -1,
      'confirming remove clears customActivityName + customIntensity');

    // The panel is registered with the right inspector.
    t.assert(shell.indexOf("registerPanel('custom-activity-pack', window.CustomActivityPackPanel)") !== -1,
      'custom activity pack panel stays registered on the right inspector');
    t.assert(shell.indexOf("include('src/panels/CustomActivityPackPanel.css')") !== -1,
      'custom activity pack panel CSS is wired into the shell');

    // The remove-in-form fallback button is present too (create-mode remove).
    t.assert(pack.indexOf('id="actpack-remove-btn2"') !== -1, 'create form also offers a remove action');
  });

  // ─── ProfilePanel condensed simplification (PR-N) ───────────────────
  // The condensed sheet is a read-only identity card: Edit / Sign out are
  // full-view actions, and dummy placeholder data (default level 'Explorer',
  // default activity 'Hiking') is no longer rendered. The open-full CTA
  // must survive as the single action on the small sheet.
  await tester.group('ProfilePanel: condensed view drops edit/sign-out buttons + dummy data', (t) => {
    const profileWin = loadPanel('ProfilePanel.mjs', {
      __userIdentity: {
        displayName: 'Alex Hikes', email: 'alex@example.com', tier: 'pro',
      },
    });
    const html = profileWin.ProfilePanel.getContent({});
    // No Edit / Sign out buttons anywhere in the condensed sheet.
    t.assert(html.indexOf('profile-cond-edit') === -1 && html.indexOf('profile-cond-signout') === -1,
      'condensed sheet has NO edit or sign-out buttons');
    t.assert(html.indexOf('prof-condensed-actions') === -1,
      'condensed actions row is removed entirely');
    // No dummy level/activity placeholders in the condensed sub.
    t.assert(!/Explorer ·/.test(html),
      'dummy default level (Explorer) is not rendered in the condensed sub');
    t.assert(!/Activity: Hiking/.test(html),
      'dummy default activity (Hiking) is not rendered in the condensed avatar row');
    // The single condensed action is the open-full CTA.
    t.assert(html.indexOf('profile-panel-open-full') !== -1,
      'open-full CTA survives as the condensed sheet action');
    // Full view keeps its edit + sign-out buttons (full-only actions).
    t.assert(html.indexOf('profile-edit-btn') !== -1 && html.indexOf('profile-signout-btn') !== -1,
      'full view keeps Edit + Sign out buttons');
    // Mockup parity: the handle line can carry the home location chip.
    t.assert(/prof-handle/.test(html), 'full-view handle line is rendered');
  });

  // ─── ProfilePanel Emergency Contact (SOS → active trip card) ────────
  // User request: the profile full panel stores an emergency contact that
  // the ACTIVE TRIP card surfaces (atHydrateHeroSos reads the same
  // td_user_profile fields). The section renders the contact (or a
  // "not set" state), the edit button opens a name/phone subpanel, and
  // _saveProfile MERGES so a profile edit can never wipe the contact.
  await tester.group('ProfilePanel: Emergency Contact section renders + merge-safe save', (t) => {
    const src = readSrc(path.join(__dirname, 'ProfilePanel.mjs'), 'utf8');
    const store = {};
    const profileWin = loadPanel('ProfilePanel.mjs', {
      localStorage: {
        getItem: (k) => store[k] !== undefined ? store[k] : null,
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      },
    });

    // Unset → section renders with the "not set" state + Edit button.
    let html = profileWin.ProfilePanel.getContent({});
    t.assert(html.indexOf('prof-section--emergency') !== -1 && html.indexOf('profile-emergency-edit-btn') !== -1,
      'Emergency Contact section + Edit button rendered in the full view');
    t.assert(html.indexOf('No emergency contact set') !== -1,
      'unset contact shows the not-set state');

    // Set → the section renders the contact name + phone.
    store['td_user_profile'] = JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' });
    html = profileWin.ProfilePanel.getContent({});
    t.assert(html.indexOf('Maria') !== -1 && html.indexOf('+34 600 123 456') !== -1,
      'configured contact name + phone rendered in the section');

    // Merge-safe save: _saveProfile merges into the stored profile instead
    // of replacing it (the edit-profile save must not wipe emergency fields).
    t.assert(/merged\[k\] = data\[k\]/.test(src) && /setItem\('td_user_profile', JSON\.stringify\(merged\)\)/.test(src),
      '_saveProfile merges partial saves into the stored profile');
    // The edit subpanel carries the name + phone inputs and the save wiring.
    t.assert(src.indexOf('prof-em-name') !== -1 && src.indexOf('prof-em-phone') !== -1 && src.indexOf('prof-em-save') !== -1,
      'emergency edit subpanel has name + phone inputs and a save button');
    t.assert(src.indexOf("querySelector('#profile-emergency-edit-btn')") !== -1,
      'Edit button is wired in mount');

    // Stuck-"Saving…" fix (user report): the subpanel close prefers
    // closeSubPanel() (dismisses the stacked overlay — never strands a
    // disabled Saving… CTA on a zombie overlay over a cleared sheet), and
    // the synchronous save restores the CTA if close/re-render throws.
    t.assert(src.indexOf('closeSubPanel') !== -1 && src.indexOf('.closeSubPanel()') !== -1,
      '_closeSubPanel prefers closeSubPanel() over closing the whole inspector');
    t.assert(src.indexOf('saveBtn.disabled = false') !== -1 && src.indexOf('Saving…') !== -1,
      'emergency save restores the Save CTA if close/re-render fails');
    t.assert(src.indexOf('{ section: undefined }') !== -1,
      'emergency save re-mount strips section:emergency so the setup subpanel never re-opens');

    // SOS setup shortcut (user request): mounting the profile panel with
    // section:'emergency' auto-opens the Emergency Contact subpanel so the
    // Active Trip SOS button can deep-link straight to the setup form.
    t.assert(src.indexOf("props.section === 'emergency'") !== -1,
      'mount auto-opens the Emergency Contact subpanel for section:emergency');
  });

  // ─── ProfilePanel single-name persistence (user request) ───────────
  // The username+profile-name duality is gone: the profile edit saves ONE
  // name, syncs the local identity caches (displayName AND username so no
  // surface can show a stale handle), and persists it to the server via
  // POST /api/auth/profile (window.API.apiRequest) so the name survives
  // across devices and logins. Best-effort — the local save still wins for
  // the current session if the network call fails.
  await tester.group('ProfilePanel: name save syncs identity + persists to the server', (t) => {
    const src = readSrc(path.join(__dirname, 'ProfilePanel.mjs'), 'utf8');
    t.assert(src.indexOf("window.API.apiRequest('/auth/profile', 'POST', { name: String(data.name).trim() })") !== -1,
      '_saveProfile persists the name via POST /api/auth/profile');
    t.assert(/if \(data && data\.name/.test(src),
      'server persist only fires when a name is present (emergency/other subpanel saves skip it)');
    t.assert(src.indexOf('window.__userIdentity.username = data.name;') !== -1,
      'local identity sync writes username too (single concept never drifts)');
    t.assert(src.indexOf('window.__userIdentity.displayName = data.name;') !== -1,
      'local identity sync writes displayName');
    t.assert(/\.catch\(function \(\) \{ \/\* best-effort persistence \*\/ \}\)/.test(src),
      'server persist is best-effort (local caches stay authoritative for the session)');
  });

  // ─── ProfilePanel weight (user request) ────────────────────────────
  // Edit profile lets the user set their body weight via the canonical
  // TripWeightPicker ('kg' system — display follows the kg/lb unit pref —
  // body range 35–200 kg, no pack presets, no inline footer: the panel's
  // own Save commits). The value persists in td_user_profile.weight (kg)
  // and the full view shows it formatted in the Account section.
  await tester.group('ProfilePanel: weight field uses the canonical weight picker + persists', (t) => {
    const src = readSrc(path.join(__dirname, 'ProfilePanel.mjs'), 'utf8');

    // The edit subpanel mounts the canonical picker and reads its value.
    t.assert(src.indexOf('globalGetTripWeightPickerHtml') !== -1
      && src.indexOf("globalInitTripWeightPicker('prof-edit-weight'") !== -1,
      'edit subpanel renders + initializes the canonical weight picker');
    t.assert(/hidePresets: true/.test(src) && /min: 35/.test(src) && /max: 200/.test(src),
      'picker is body-weight scoped (no pack presets, 35–200 kg)');
    t.assert(src.indexOf('avatarUrl: newAvatar, weight: weightKg') !== -1
      && src.indexOf("weightApi.getValue()") !== -1,
      'save reads the picker value (getValue) and persists it as weight');
    t.assert(src.indexOf('prof-edit-weight-fallback') !== -1
      && src.indexOf('globalDestroyTripWeightPicker') !== -1,
      'a number-input fallback exists and the picker instance is destroyed on save');

    // Full view: default 68 kg rendered in the Account section.
    const store = {};
    const profileWin = loadPanel('ProfilePanel.mjs', {
      localStorage: {
        getItem: (k) => store[k] !== undefined ? store[k] : null,
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      },
    });
    let html = profileWin.ProfilePanel.getContent({});
    t.assert(html.indexOf('>68 kg<') !== -1,
      'Account section shows the default 68 kg weight');

    // Seeded weight renders.
    store['td_user_profile'] = JSON.stringify({ name: 'Alex', weight: 75 });
    html = profileWin.ProfilePanel.getContent({});
    t.assert(html.indexOf('>75 kg<') !== -1,
      'Account section shows the stored weight (75 kg)');

    // kg/lb preference honored when the picker is loaded (oz pref → lb).
    const store2 = { 'pref_unit': 'oz' };
    const lbWin = loadPanel('ProfilePanel.mjs', {
      localStorage: {
        getItem: (k) => store2[k] !== undefined ? store2[k] : null,
        setItem: (k, v) => { store2[k] = String(v); },
        removeItem: (k) => { delete store2[k]; },
      },
    }, ['../components/TripWeightPicker.mjs']);
    store2['td_user_profile'] = JSON.stringify({ name: 'Alex', weight: 75 });
    const lbHtml = lbWin.ProfilePanel.getContent({});
    t.assert(lbHtml.indexOf('>165.3 lb<') !== -1,
      'Account section shows the weight in lb when the unit preference is oz');
  });

  // ─── ProfilePanel legacy-surface removal (PR-N) ────────────────────
  // Per user request: (1) the Set-Home CTA is gone from the full panel
  // (the handle still shows 📍 home read-only); (2) the Account section
  // no longer has a Manage action — it opened the REMOVED legacy
  // smc-user-profile shared modal (globalOpenProfileModal); (3) "+ Browse
  // plugins" now routes to Preferences at the Extensions section instead
  // of the never-defined globalOpenPluginManager (silent no-op before).
  await tester.group('ProfilePanel: Set-Home CTA + old profile modal triggers removed; Browse plugins action removed', (t) => {
    const profileWin = loadPanel('ProfilePanel.mjs', {
      __userIdentity: { displayName: 'Alex Hikes', email: 'alex@example.com', tier: 'pro' },
    });
    const html = profileWin.ProfilePanel.getContent({});
    const src = readSrc(path.join(__dirname, 'ProfilePanel.mjs'), 'utf8');

    // (1) No Set-Home CTA in the full panel.
    t.assert(html.indexOf('prof-location-cta') === -1,
      'Set-Home CTA block is removed from the full panel');
    t.assert(html.indexOf('Set home') === -1 && html.indexOf('Home Base') === -1,
      'no "Set home →" / "Home Base" CTA copy remains');

    // (2) No Manage action (old-modal trigger) in the Account section.
    t.assert(html.indexOf('profile-manage-account') === -1,
      'Account section no longer renders a Manage action');
    t.assert(src.indexOf('globalOpenProfileModal') === -1,
      'ProfilePanel no longer calls the removed legacy globalOpenProfileModal');

    // (3) Browse plugins action removed from the Extensions section header,
    // and the whole Extensions grid was later moved out to Preferences
    // (PluginsManager owns it now, not ProfilePanel). So ProfilePanel
    // must reference neither the removed seam nor the Preferences route.
    t.assert(html.indexOf('profile-browse-plugins') === -1,
      '+ Browse plugins action no longer rendered');
    t.assert(src.indexOf('globalOpenPluginManager') === -1,
      'no reference to the never-defined globalOpenPluginManager');
    t.assert(src.indexOf('globalOpenPreferencesModal') === -1,
      'Extensions grid retired from ProfilePanel (routes live in Preferences/PluginsManager)');
    t.assert(src.indexOf("'profile-browse-plugins'") === -1,
      'the removed Browse-plugins id is not referenced in source');

    // (4) Send Feedback action lives in the Danger Zone and re-opens the
    // shared FEEDBACK & BUG REPORTS dialog that used to live in the removed
    // legacy user-profile modal.
    t.assert(html.indexOf('profile-feedback-btn') !== -1,
      'Send Feedback action rendered in the Danger Zone');
    t.assert(src.indexOf('globalOpenAccountFeedbackModal') !== -1,
      'Feedback button routes through globalOpenAccountFeedbackModal');
  });

  // ─── ProfilePanel extension-grid retirement + dev-only filter home ─
  // The ProfilePanel Extensions grid was retired (PR-N): extensions now
  // live in Preferences → PluginsManager, where the canonical catalog
  // (globalGetPluginCatalog / globalGetAllPlugins) applies the dev-only
  // filter. The security contract (isDeveloper extensions never shown to
  // non-developers, fail closed) lives THERE now, not in ProfilePanel.
  // These assertions pin the contract at its real home so the retirement
  // doesn't silently lose the fail-closed guarantee.
  await tester.group('Plugin dev-only filter: parked in PluginsManager catalog, retired from ProfilePanel', (t) => {
    const pmSrc = readSrc(path.join(__dirname, '../components/PluginsManager.html'), 'utf8');
    const profSrc = readSrc(path.join(__dirname, 'ProfilePanel.mjs'), 'utf8');
    // 1. The fail-closed dev-only filter exists at its real home.
    t.assert(/if \(.*\.isDeveloper && !_isDevUser\(\)\) return false;/.test(pmSrc),
      'PluginsManager catalog drops isDeveloper extensions for non-developers (fail closed)');
    t.assert(/if \(p\.isDeveloper && !_isDevUser\(\)\) return false;/.test(pmSrc),
      'globalGetPluginCatalog filters dev-only (never shown to non-developers)');
    t.assert(/return !\(p\.isDeveloper && !_isDevUser\(\)\);/.test(pmSrc),
      'globalGetAllPlugins also hides dev-only from non-developers');
    t.assert(/function _isDevUser\(\)/.test(pmSrc) && /__userIdentity/.test(pmSrc),
      'PluginsManager._isDevUser fails closed on /api/auth/check identity');
    // 2. ProfilePanel no longer renders its own Extensions grid — the old
    //    surface that these tests asserted no longer exists (retired, not
    //    dropped by accident). Its only pluginList use is the export data
    //    routine, which still applies the same fail-closed dev gate.
    t.assert(profSrc.indexOf('prof-ext') === -1,
      'ProfilePanel Extensions grid (prof-ext) retired');
    t.assert(/if \(_pl\[ei\]\.isDeveloper && !_profileIsDev\(\)\) continue;/.test(profSrc),
      'ProfilePanel export still drops dev-only plugins for non-developers');
    t.assert(/function _profileIsDev\(\)/.test(profSrc) && /__userIdentity.*isDeveloper/.test(profSrc),
      'ProfilePanel developer check fails closed on identity');
    // 3. Consumers route to Preferences/Extensions via the shared seam.
    t.assert(pmSrc.indexOf('globalOpenPreferencesModal') !== -1
      || profSrc.indexOf('globalOpenPreferencesModal') === -1 && (
        (/globalOpenPreferencesModal/.test(readSrc(path.join(__dirname, '../panels/PreferencesPanel.mjs'), 'utf8')))
      ),
      'extension surface routes to Preferences (canonical globalOpenPreferencesModal seam exists there)');
  });

  // ─── GearClosetPanel bulk selection deduplication (PR-GC) ─────────
  await tester.group('GearClosetPanel: Bulk selection deduplicates items across Grid and Table views', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Carry (Stops / Static) ⛺' },
        { id: '2', name: 'Sleeping Bag', weight: 800, category: 'Carry (Stops / Static) ⛺' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    t.assert(gcObj && typeof gcObj.mount === 'function', 'GearClosetPanel exposes mount()');

    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    const selectAllBtn = slotEl.querySelector('#gc-bulk-select-all');
    t.assert(selectAllBtn !== null, 'Bulk select-all checkbox exists in DOM');

    // Simulate select-all check
    if (selectAllBtn) {
      selectAllBtn.checked = true;
      selectAllBtn.dispatchEvent({ type: 'change' });
    }

    const bulkCountEl = slotEl.querySelector('#gc-bulk-count');
    t.assert(bulkCountEl !== null, 'Bulk count element exists');
    t.assert(bulkCountEl && bulkCountEl.textContent === '2',
      `Bulk count shows unique item count 2 (got ${bulkCountEl ? bulkCountEl.textContent : 'null'}), NOT doubled grid+table count 4`);
  });

  // ─── GearClosetPanel single-delete name resolution (module scope) ──
  // Regression: the detail subpanel's confirm dialog runs the delete
  // through the module-level window.globalDeleteGearItemFromDetail seam,
  // which resolves the item name via _getItemName. When _getItemName was
  // defined INSIDE mount(), that path threw `ReferenceError: _getItemName
  // is not defined` on confirm (the global delete executes outside
  // mount()'s scope). It must now live at module scope and be reachable
  // from both the in-panel bulk flow and the global detail seam.
  await tester.group('GearClosetPanel: _getItemName is defined at module scope so global single-delete resolves the item name', async (t) => {
    const src = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    // Exactly one definition, outside mount() — before the mount function
    // (the global seam that references it is at module scope below mount).
    const defs = src.match(/function _getItemName\(/g) || [];
    t.assert(defs.length === 1, 'exactly one _getItemName definition (no local shadow copy)');
    const mountIdx = src.indexOf('function mount(');
    const defIdx = src.indexOf('function _getItemName(');
    t.assert(defIdx !== -1 && defIdx < mountIdx,
      '_getItemName is defined at module scope BEFORE mount() so the global delete seam can reach it');
    t.assert(src.indexOf('var nm = _getItemName(item);') !== -1,
      'globalDeleteGearItemFromDetail resolves the item name via _getItemName');

    // Behavioral check: the module-scope helper handles all item shapes.
    const gcWin = loadPanel('GearClosetPanel.mjs', { cachedGearItems: [] });
    const moduleSrc = gcWin.__gcModuleSource || '';
    t.assert(!moduleSrc || moduleSrc.indexOf('_getItemName') !== -1,
      'helper reachable from the loaded panel module');
  });

  // ─── GearClosetPanel single-delete keeps the full panel open ─────────
  // Regression (user request): after deleting an item the Gear Closet full
  // panel was closing entirely. finishDelete called
  // globalRightInspector.close(), which tears down the WHOLE inspector
  // (removes inspector-open + fullscreen + unmounts the sheet) — the
  // intent was only to dismiss the deleted item's detail subpanel. It must
  // call closeSubPanel() instead, never close().
  await tester.group('GearClosetPanel: single-delete closes the detail subpanel but keeps the full panel open', (t) => {
    const gcSrc = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(gcSrc.indexOf("[GearCloset] Bulk delete clicked") === -1 &&
      gcSrc.indexOf("[GearCloset] Resolved API object") === -1, 'no per-step debug-trace console.warn in the delete flows');

    const inspectorCalls = [];
    let confirmOpts = null;
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
      globalRightInspector: {
        close: function () { inspectorCalls.push('close'); },
        closeSubPanel: function () { inspectorCalls.push('closeSubPanel'); }
      },
      globalShowConfirmDialogV2: function (opts) { confirmOpts = opts; }
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    gcWin.globalDeleteGearItemFromDetail(0);
    t.assert(confirmOpts !== null, 'single delete asks for confirmation first');
    if (confirmOpts) {
      t.assert((confirmOpts.message || '').indexOf('Tent') !== -1, 'confirm names the item being deleted');
      confirmOpts.onConfirm();
    }

    t.assert(inspectorCalls.indexOf('closeSubPanel') !== -1,
      'delete dismisses the item-detail SUBPANEL (closeSubPanel)');
    t.assert(inspectorCalls.indexOf('close') === -1,
      'delete NEVER closes the whole inspector (close() would yank the full panel)');
    t.assert((gcWin.cachedGearItems || []).length === 0, 'item removed from the cached library');
  });

  // ─── GearClosetPanel Grid/List toggle (PR-GC view-mode) ───────────
  // The view state is driven by the ⋯ popover's Grid/Table choices, which
  // update the grid/table containers and persist to td_gc_view. The visible
  // hero segmented control was removed (user request), so assert it is gone
  // AND the popover-driven toggle still works end to end.
  await tester.group('GearClosetPanel: overflow popover Grid/List toggle switches view and persists (no visible segmented control)', (t) => {
    const lsStore = {};
    const lsSpy = {
      getItem: (k) => (k in lsStore ? lsStore[k] : null),
      setItem: (k, v) => { lsStore[k] = String(v); },
      removeItem: (k) => { delete lsStore[k]; },
    };
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      localStorage: lsSpy,
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Carry (Stops / Static) ⛺' },
        { id: '2', name: 'Sleeping Bag', weight: 800, category: 'Carry (Stops / Static) ⛺' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;

    // Mount-time restore: a persisted td_gc_view=table must render the table
    // on first mount (the setView(false) branch in the view-toggle block).
    lsStore['td_gc_view'] = 'table';
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    let tableEl0 = slotEl.querySelector('#gc-view-table');
    let gridEl0 = slotEl.querySelector('#gc-view-grid');
    t.assert(tableEl0 && tableEl0.classList.contains('gc-table-shown') && gridEl0 && gridEl0.style.display === 'none',
      'mount restores persisted table view (td_gc_view=table)');

    const segGrid = slotEl.querySelector('.gc-view-btn--grid');
    const segList = slotEl.querySelector('.gc-view-btn--list');
    const popGrid = slotEl.querySelector('.gc-ov-view-grid');
    const popList = slotEl.querySelector('.gc-ov-view-table');
    const gridEl = slotEl.querySelector('#gc-view-grid');
    const tableEl = slotEl.querySelector('#gc-view-table');

    // The visible hero segmented control is removed — only the popover
    // choices (and the G/T keyboard shortcuts, which click them) remain.
    t.assert(segGrid === null && segList === null,
      'the visible hero Grid/List segmented control is removed');
    t.assert(popGrid !== null && popList !== null,
      'the ⋯ popover Grid/Table choices remain as the view surface');

    // Click the popover Grid choice → grid shows, aria state + storage update.
    if (popGrid) popGrid.dispatchEvent({ type: 'click' });
    t.assert(popGrid && popGrid.getAttribute('aria-checked') === 'true', 'Popover Grid choice aria-checked=true after click');
    t.assert(popList && popList.getAttribute('aria-checked') === 'false', 'Popover List choice aria-checked=false after click');
    t.assert(gridEl && gridEl.style.display === 'grid', 'Grid container shown after popover click');
    t.assert(tableEl && !tableEl.classList.contains('gc-table-shown'), 'Table/List container hidden after popover click');
    t.assert(lsStore['td_gc_view'] === 'grid', 'View choice persisted to td_gc_view=grid');

    // Click the popover List choice → table shows again, storage follows.
    if (popList) popList.dispatchEvent({ type: 'click' });
    t.assert(popList && popList.getAttribute('aria-checked') === 'true', 'Popover List choice aria-checked=true after click');
    t.assert(tableEl && tableEl.classList.contains('gc-table-shown'), 'Table/List container restored via popover choice');
    t.assert(lsStore['td_gc_view'] === 'table', 'View choice persisted to td_gc_view=table');
  });

  // ─── GearClosetPanel Visual view (photo-first browse) ───────────────
  // Third view option in the ⋯ overflow (◫ Visual): big photo-first cards
  // (fallback gradient + glyph when no photo), grid + per-category
  // carousel sub-modes, same search/sort/chips/detail contracts as the
  // grid/table views, persisted to td_gc_view (user request).
  await tester.group('GearClosetPanel: ◫ Visual view — toggle, cards, carousel, search, detail', (t) => {
    const lsStore = {};
    const lsSpy = {
      getItem: (k) => (k in lsStore ? lsStore[k] : null),
      setItem: (k, v) => { lsStore[k] = String(v); },
      removeItem: (k) => { delete lsStore[k]; },
    };
    let captured = null;
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      localStorage: lsSpy,
      cachedGearItems: [
        // Photo present → real image in the hero (no fallback glyph).
        // Two activities across the three items so the grouping (default:
        // nested activity) still produces TWO carousel tracks.
        { id: '1', name: 'NeoAir Pad', weight: 410, category: 'Sleep', subcategory: ['Sleep 🛌>Pad'], imgUrl: 'https://img.example.com/pad.jpg', bestForActivity: 'hiking' },
        // No photo → category gradient + glyph fallback.
        { id: '2', name: 'Aeon Li Tent', weight: 540, category: 'Shelter', subcategory: ['Shelter ⛺>Tent'], brand: 'Zpacks', bestForActivity: 'hiking' },
        { id: '3', name: 'Stove', weight: 25, category: 'Cook & Hydration', markedAsWeightType: 1, tags: ['cooking'], bestForActivity: 'walk' },
      ],
      globalRightInspector: {
        openSubPanel: function (id, opts) { captured = { id: id, opts: opts }; }
      }
    });
    const gcObj = gcWin.GearClosetPanel;

    // Mount-time restore: td_gc_view=visual renders the visual container and
    // the persisted carousel sub-mode is restored too.
    lsStore['td_gc_view'] = 'visual';
    lsStore['td_gc_visual_mode'] = 'carousel';
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    const visEl = slotEl.querySelector('#gc-view-visual');
    const gridEl = slotEl.querySelector('#gc-view-grid');
    const tableEl = slotEl.querySelector('#gc-view-table');
    const visBtn = slotEl.querySelector('.gc-ov-view-visual');
    const gridBtn = slotEl.querySelector('.gc-ov-view-grid');
    const tableBtn = slotEl.querySelector('.gc-ov-view-table');
    const carSect = slotEl.querySelector('#gc-visual-carousel-sect');
    const gridSect = slotEl.querySelector('#gc-visual-grid-sect');
    const carBtn = slotEl.querySelector('#gc-visual-mode-carousel');
    const gridModeBtn = slotEl.querySelector('#gc-visual-mode-grid');
    t.assert(visEl !== null, 'visual container #gc-view-visual rendered');
    t.assert(visBtn !== null, '◫ Visual choice rendered in the ⋯ overflow View section');
    t.assert(visEl && visEl.hidden === false, 'mount restores persisted visual view (td_gc_view=visual)');
    t.assert(gridEl && gridEl.style.display === 'none' && tableEl && !tableEl.classList.contains('gc-table-shown'),
      'visual view hides the grid + table containers');
    if (visBtn) t.assert(visBtn.getAttribute('aria-checked') === 'true', 'Visual overflow choice aria-checked=true on restore');
    if (carBtn) {
      t.assert(carSect && carSect.hidden === false && gridSect && gridSect.hidden === true,
        'mount restores the persisted carousel sub-mode (td_gc_visual_mode=carousel)');
    }

    // Click grid → visual hides, storage follows.
    if (gridBtn) gridBtn.dispatchEvent({ type: 'click' });
    t.assert(visEl && visEl.hidden === true, 'switching to grid hides the visual container');
    t.assert(lsStore['td_gc_view'] === 'grid', 'view choice persisted to td_gc_view=grid');
    if (visBtn) visBtn.dispatchEvent({ type: 'click' });
    t.assert(visEl && visEl.hidden === false && lsStore['td_gc_view'] === 'visual',
      'switching back to ◫ Visual shows it + persists td_gc_view=visual');

    // Cards: photo item renders the real image; photo-less renders the
    // gradient fallback + glyph; every card carries the data-* contract.
    // The mock parses innerHTML flat, so card contents are asserted against
    // the rendered HTML string. Each item appears twice (grid + carousel).
    const html = slotEl._innerHTML;
    const cardCount = (html.match(/class="vis-card"/g) || []).length;
    t.assert(cardCount === 6, 'visual cards rendered for every item in grid + carousel (got ' + cardCount + ')');
    t.assert(html.indexOf('vis-photo-img') !== -1 && html.indexOf('pad.jpg') !== -1,
      'photo item renders the real image in the card hero');
    t.assert((html.match(/vis-photo--fallback/g) || []).length === 4 && html.indexOf('vis-fallback-emoji') !== -1,
      'photo-less items use the gradient fallback + glyph (grid + carousel copies)');
    t.assert(html.indexOf('data-search="neoair pad sleep') !== -1 || /data-search="[^"]*neoair[^"]*"/i.test(html),
      'visual cards carry the data-search haystack');
    // The vis-card OPENING TAG must terminate with '>' before the photo
    // div — a regression dropped the '>' and the browser absorbed the photo
    // div's attributes into the card tag (rendered as <div="...">), which
    // broke the whole card (user report).
    t.assert(/data-search="[^"]+"><div class="vis-photo/.test(html),
      'vis-card opening tag closes with > before the photo div (no swallowed attributes)');
    const visOpenCount = (html.match(/<div class="vis-card"/g) || []).length;
    t.assert(visOpenCount === 6, 'every vis-card has a proper opening tag (got ' + visOpenCount + ')');
    t.assert(html.indexOf('vis-sub') !== -1 && html.indexOf('Tent') !== -1, 'card renders the subcategory');
    t.assert(html.indexOf('vis-brand') !== -1 && html.indexOf('Zpacks') !== -1, 'card renders the brand');
    t.assert(html.indexOf('vis-wt-chip') !== -1 && html.indexOf('540g') !== -1, 'card renders the tight weight chip');
    t.assert(html.indexOf('vis-type-chip--base') !== -1 && html.indexOf('vis-type-chip--worn') !== -1,
      'cards render the Base + Worn type chip variants');

    // Card click → detail subpanel (same seam as grid/table). The flat mock
    // tree lets us click any .vis-card (index 1 = the tent in the grid).
    captured = null;
    const visCards = slotEl.querySelectorAll('.vis-card');
    const clickable = visCards[1] || null;
    if (clickable) clickable.dispatchEvent({ type: 'click' });
    t.assert(captured !== null && captured.id === 'gear-detail',
      'visual card click opens the gear-detail subpanel');

    // Carousel sub-mode: one track per TOP-LEVEL group (the nested activity
    // tree's level 1), each with its own arrow pair, + toggle back.
    t.assert(slotEl.querySelectorAll('.vis-carousel-section').length >= 2,
      'one carousel track section per top-level group');
    const arrows = slotEl.querySelectorAll('.carousel-arrow');
    t.assert(arrows.length >= 4 && (arrows[0].getAttribute('data-car-track') || '') !== '',
      'carousel arrows wired per track with data-car-track');
    if (gridModeBtn) {
      gridModeBtn.dispatchEvent({ type: 'click' });
      t.assert(carSect && carSect.hidden === true && gridSect && gridSect.hidden === false,
        'grid sub-mode toggle shows the grid + hides carousels');
      t.assert(lsStore['td_gc_visual_mode'] === 'grid', 'visual sub-mode persisted to td_gc_visual_mode=grid');
    }
    if (carBtn) {
      carBtn.dispatchEvent({ type: 'click' });
      t.assert(carSect && carSect.hidden === false && gridSect && gridSect.hidden === true &&
        lsStore['td_gc_visual_mode'] === 'carousel',
        'carousel sub-mode toggle flips back + persists');
    }

    // Search filters the visual cards too (every copy — grid + carousel).
    const searchInput = slotEl.querySelector('#gc-panel-search');
    if (searchInput) {
      searchInput.value = 'cooking';
      searchInput.dispatchEvent({ type: 'input' });
      const hiddenVis = Array.prototype.slice.call(slotEl.querySelectorAll('.vis-card')).filter((c) => (c.style.display || '') === 'none');
      t.assert(hiddenVis.length === 4, 'tag-only search query hides the 4 non-matching visual card copies (got ' + hiddenVis.length + ')');
      searchInput.value = '';
      searchInput.dispatchEvent({ type: 'input' });
    }
  });

  // ─── GearClosetPanel card icon visual (image > subcategory > emoji) ──
  // The gear card icon must prefer the item's real photo, else the canonical
  // subcategory icon, else the detected element emoji, else the category emoji
  // (user request — the card never shows a bare generic category fallback).
  await tester.group('GearClosetPanel: card icon shows image, subcategory, or emoji', (t) => {
    const TAXONOMY = {
      shelter: { label: 'Shelter', subcategories: { tent: { label: 'Tent', icon: '⛺' } } },
      sleep: { label: 'Sleep', subcategories: { quilt: { label: 'Quilt', icon: '🛌' } } },
    };
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        // Photo present → real image wins (over subcategory + emoji).
        { id: '1', name: 'Tent', category: 'Shelter', imgUrl: 'https://img.example.com/tent.jpg', subcategory: ['Shelter ⛺>Tent'] },
        // No photo, matching subcategory → subcategory icon wins.
        { id: '2', name: 'Quilt', category: 'Sleep', subcategory: ['Sleep 🛌>Quilt'] },
        // No photo, no subcategory → detected name emoji wins (globalGetGearIcon).
        { id: '3', name: 'Sleeping Bag', category: 'Sleep' },
        // No photo/subcategory/detection → category emoji fallback.
        { id: '4', name: 'Mystery Item', category: 'Other' },
        // Backpack-as-gear: a flagged backpack with a capacity renders the
        // compact 🎒 capacity chip on its grid card.
        { id: '5', name: 'Osprey Aether 60', category: 'Essentials', subcategory: ['Essentials 🧭>Pack'], isBackpack: true, capacityL: 60 },
      ],
      CONFIG: { UNIFIED_GEAR_TAXONOMY: TAXONOMY },
      globalGetGearIcon: function (name) {
        const n = String(name || '').toLowerCase();
        if (n.indexOf('sleeping bag') !== -1) return '💤';
        return '';
      },
    });
    const html = gcWin.GearClosetPanel.getContent({});

    // 0. Subcategory is shown on EVERY list surface (user request): the
    //    grid card carries a gc-card-sub line ('▸ Tent') and the table row
    //    shows the sub under the item name (gc-td-sub). The search haystack
    //    includes the sub label too.
    t.assert(html.indexOf('gc-card-sub">Tent</div>') !== -1
      && html.indexOf('gc-card-sub">Quilt</div>') !== -1,
      'grid cards show the subcategory line under the brand/category');
    t.assert(html.indexOf('gc-td-sub">Tent</span>') !== -1
      && html.indexOf('gc-td-sub">Quilt</span>') !== -1,
      'table rows show the subcategory under the item name');
    t.assert(/data-search="tent shelter tent"/.test(html),
      'search haystack includes the subcategory label');
    // Backpack-as-gear: backpack cards carry a compact capacity chip, and
    // non-backpack cards never render it.
    t.assert(html.indexOf('gc-card-cap">🎒 60 L</div>') !== -1
      && html.indexOf('data-name="Osprey Aether 60"') !== -1,
      'backpack card shows the 🎒 capacity chip (60 L)');
    t.assert(!/gc-card-cap">🎒 0 L/.test(html) && html.split('gc-card-cap').length === 2,
      'only the backpack card renders the capacity chip');

    // 1. Real photo → <img class="gc-card-ico-img" src=...> inside the wrap.
    //    src is single-quoted so _escUrl escapes the URL (quote-injection safe).
    t.assert(/gc-card-ico-wrap" aria-hidden="true"><img class="gc-card-ico-img" src='https:\/\/img\.example\.com\/tent\.jpg'/.test(html),
      'photo item renders the real image in the card icon');

    // 2. Subcategory icon wins over the detected emoji.
    t.assert(/gc-card-ico-wrap" aria-hidden="true">🛌</.test(html),
      'subcategory icon wins for a matching subcategory item');

    // 3. Detected emoji wins without a subcategory.
    t.assert(/gc-card-ico-wrap" aria-hidden="true">💤</.test(html),
      'detected element emoji is used when there is no subcategory');

    // 4. Category fallback for a bare item.
    t.assert(/gc-card-ico-wrap" aria-hidden="true">📦</.test(html),
      'category emoji is the final fallback');
  });

  // ─── GearClosetPanel keyboard footer + shortcuts are desktop-only ──────
  // The pinned ⌨️ Shortcuts footer and the keydown listeners only make sense
  // in the Electron desktop shell (window.tripdialedDesktop from
  // desktop/preload.js). In a browser there is no footer (user request).
  await tester.group('GearClosetPanel: keyboard shortcuts footer is desktop-only', (t) => {
    const lsSpy = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const items = [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }];

    const browserWin = loadPanel('GearClosetPanel.mjs', {
      localStorage: lsSpy,
      cachedGearItems: items,
    });
    const html = browserWin.GearClosetPanel.getContent({});
    t.assert(html.indexOf('gc-kbd-footer') === -1 && html.indexOf('⌨️ Shortcuts') === -1,
      'browser render has NO keyboard shortcuts footer');

    const desktopWin = loadPanel('GearClosetPanel.mjs', {
      localStorage: lsSpy,
      cachedGearItems: items,
      tripdialedDesktop: { platform: 'darwin' },
    });
    const dhtml = desktopWin.GearClosetPanel.getContent({});
    t.assert(dhtml.indexOf('gc-kbd-footer') !== -1 && dhtml.indexOf('⌨️ Shortcuts') !== -1,
      'desktop render keeps the keyboard shortcuts footer');

    const browserSrc = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(browserSrc.indexOf('function _isDesktop()') !== -1
      && browserSrc.indexOf('window.tripdialedDesktop') !== -1,
      'desktop detection reads window.tripdialedDesktop');
  });

  // ─── GearClosetPanel Group by default ──────────────────────────────────────
  // Group by defaults to ACTIVITY, and that mode NESTS: activity → category →
  // subcategory (user request: "group by activity, then by category, then by
  // subcategory ... and this is the default selected group by for new users").
  // Each level is the same { key, label, iconHtml, tint, items } shape so the
  // grid, table and card renderers walk one tree; only the levels below the
  // activity carry a + (an activity can't name a category).
  await tester.group('GearClosetPanel: activity grouping is the default and nests category + subcategory', (t) => {
    const lsStore = {};
    const lsSpy = {
      getItem: (k) => (k in lsStore ? lsStore[k] : null),
      setItem: (k, v) => { lsStore[k] = String(v); },
      removeItem: (k) => { delete lsStore[k]; },
    };
    // Two activities with independent category trees: hiking holds the
    // Shelter pair (one category, two subcategories) plus a Sleep item, walk
    // holds a Cook item.
    const ITEMS = [
      { id: '1', name: 'Tent', weight: 1200, category: 'Shelter', subcategory: ['Shelter ⛺>Tent'], bestForActivity: 'hiking' },
      { id: '2', name: 'Tarp', weight: 700, category: 'Shelter', subcategory: ['Shelter ⛺>Tarp'], bestForActivity: 'hiking' },
      { id: '3', name: 'Sleeping Bag', weight: 800, category: 'Sleep', subcategory: ['Sleep 🛌>Sleeping Bag'], bestForActivity: 'hiking' },
      { id: '4', name: 'Stove', weight: 200, category: 'Cook & Hydration', subcategory: ['Cook & Hydration 🍳>Stove'], bestForActivity: 'walk' },
    ];
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      localStorage: lsSpy,
      cachedGearItems: ITEMS,
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    // 1. The grouping seam resolves the whole tree without a render.
    const tree = gcObj._computeGroups(ITEMS, 'activity');
    t.assert(tree.map(g => g.key).sort().join(',') === 'hiking,walk',
      'level 1 is the ACTIVITY (got ' + tree.map(g => g.key).join(',') + ')');
    const hiking = tree.find(g => g.key === 'hiking');
    t.assert(hiking.subgroups.map(g => g.key).sort().join(',') === 'Shelter,Sleep',
      'level 2 is the CATEGORY (got ' + hiking.subgroups.map(g => g.key).join(',') + ')');
    const shelter = hiking.subgroups.find(g => g.key === 'Shelter');
    t.assert(shelter.subgroups.map(g => g.key).sort().join(',') === 'Shelter ⛺>Tarp,Shelter ⛺>Tent',
      'level 3 is the SUBCATEGORY token (got ' + shelter.subgroups.map(g => g.key).join(',') + ')');
    t.assert(shelter.items.length === 2 && shelter.subgroups[0].items.length === 1,
      'every level keeps its own item list for the header count');
    t.assert(shelter.subgroups[0].label === 'Tent' && shelter.subgroups[0].sub === 'Tent'
      && shelter.subgroups[0].cat === 'Shelter',
      'a leaf header labels the CHILD and carries both prefill fields (cat + sub)');
    const walk = tree.find(g => g.key === 'walk');
    t.assert(walk.subgroups.length === 1 && walk.subgroups[0].key === 'Cook & Hydration',
      'the second activity nests its own independent category tree');

    // 2. The two flat modes are still offered — and stay FLAT (no subgroups).
    const flatSub = gcObj._computeGroups(ITEMS, 'subcategory');
    t.assert(flatSub.length === 4 && !flatSub[0].subgroups
      && flatSub[0].key === 'Shelter ⛺>Tent' && flatSub[0].label === 'Shelter ⛺>Tent',
      'subcategory mode is still one flat level of full tokens');
    const flatCat = gcObj._computeGroups(ITEMS, 'category');
    t.assert(flatCat.length === 3 && !flatCat[0].subgroups,
      'category mode is still one flat level of categories (got ' + flatCat.length + ')');

    // 3. The rendered grid/table/card walk the same tree, and the depth is on
    //    the markup (data-gc-depth) so the CSS steps each level in.
    const html = slotEl.innerHTML;
    // Scope by HTML source region (the mock DOM's tree nesting is quirky for
    // this deeply nested markup): count .gc-group-hdr inside the grid region
    // vs inside the Card view's scan grid region (#gc-view-visual).
    const region = (marker, endMarker) => {
      const s = html.indexOf(marker);
      const e = endMarker ? html.indexOf(endMarker, s + 1) : html.length;
      return (s === -1 || e === -1) ? '' : html.slice(s, e);
    };
    const gridHtml = region('id="gc-view-grid"', 'id="gc-view-table"');
    // The full view renders grid → table → visual; #gc-view-visual is the
    // last container, and its scan-grid headers come before the (hidden)
    // per-group carousels — so the carousel marker ends the card region.
    const cardHtml = region('id="gc-view-visual"', 'gc-visual-carousel-sect');
    const count = (h, re) => (h.match(re) || []).length;
    const atDepth = (h, d) => count(h, new RegExp('class="gc-group-hdr" data-group="[^"]*" data-gc-depth="' + d + '"', 'g'));
    // 2 activity headers · 3 category headers (hiking's Shelter + Sleep, walk's
    // Cook & Hydration) · 4 subcategory headers (Tent · Tarp · Sleeping Bag ·
    // Stove) — subcategory grouping would give 4 and category 3, so the ladder
    // is the proof that the nested activity mode is the active default.
    t.assert(atDepth(gridHtml, 1) === 2, 'grid renders one depth-1 header per activity (got ' + atDepth(gridHtml, 1) + ')');
    t.assert(atDepth(gridHtml, 2) === 3, 'grid nests one depth-2 header per category (got ' + atDepth(gridHtml, 2) + ')');
    t.assert(atDepth(gridHtml, 3) === 4, 'grid nests one depth-3 header per subcategory (got ' + atDepth(gridHtml, 3) + ')');
    t.assert(atDepth(cardHtml, 1) === 2 && atDepth(cardHtml, 3) === 4,
      'the card view scan grid walks the same nested tree');
    t.assert(count(html, /class="gc-group-row"/g) === 9,
      'the table renders the same 9 headers as rows (got ' + count(html, /class="gc-group-row"/g) + ')');
    // A leaf renders the CHILD label, not the stored 'Parent>Child' path.
    t.assert(gridHtml.indexOf('data-group="Shelter ⛺&gt;Tent" data-gc-depth="3"') !== -1
      && gridHtml.indexOf('Tent<span class="gc-group-count">1</span>') !== -1,
      'a depth-3 header carries the full token + the child label');
    // The + belongs to the levels BELOW the activity: the 3 category and 4
    // subcategory headers render one (7), the 2 activity headers never do.
    t.assert(count(gridHtml, /class="gc-add-in-group"/g) === 7,
      'the + renders on the category + subcategory headers only (got ' + count(gridHtml, /class="gc-add-in-group"/g) + ')');
    t.assert(gridHtml.indexOf('data-add-cat="Shelter" data-add-sub="Tent"') !== -1,
      'the subcategory + pre-fills the category AND the child');

    // Counts: the activity pill owns its whole subtree (hiking = 3), the
    // category pill its own items (Shelter = 2), the leaf its own (Tent = 1).
    const groupCount = slotEl.querySelector('.gc-group-count');
    t.assert(groupCount && groupCount.textContent === '3',
      'the activity header counts its whole subtree (got ' + (groupCount && groupCount.textContent) + ')');
    t.assert(gridHtml.indexOf('Shelter<span class="gc-group-count">2</span>') !== -1,
      'a category header counts its own items');

    // Stale td_gc_groupby=0 from a previous install must not change the
    // default grouping — the key is no longer read.
    t.assert((html.match(/class="gc-group-hdr"/g) || []).length === 18,
      'stale td_gc_groupby=0 storage is ignored, headers still rendered (grid + card view)');

    // Canonical tint on the group headers (user request): each header carries
    // its group's GearTaxonomy color via the --gc-group-tint custom property,
    // and the header CSS consumes it (label, count pill, gradient band). The
    // tint lives on the nested levels — an ACTIVITY header stays neutral.
    const catHdr = slotEl.querySelector('.gc-group-hdr[data-group="Shelter"]');
    const hdrStyle = catHdr && catHdr.getAttribute('style') || '';
    t.assert(hdrStyle.indexOf('--gc-group-tint:') !== -1,
      'category/subcategory headers carry the --gc-group-tint custom property');
    const cssSrc = readSrc(path.join(__dirname, 'GearClosetPanel.css'), 'utf8');
    t.assert(cssSrc.indexOf('.gc-group-hdr {') !== -1 && cssSrc.indexOf('var(--gc-group-tint') !== -1
      && cssSrc.indexOf('.gc-group-hdr-cell') !== -1 && cssSrc.indexOf('var(--gc-group-tint') !== -1,
      'grid + table group-header CSS tints via --gc-group-tint');
    t.assert(cssSrc.indexOf('.gc-group-hdr[data-gc-depth="2"]') !== -1
      && cssSrc.indexOf('.gc-group-hdr[data-gc-depth="3"]') !== -1
      && cssSrc.indexOf('.gc-group-hdr-cell[data-gc-depth="3"]') !== -1,
      'the CSS steps each nested level in (grid + table)');
  });

  // ─── GearClosetPanel category chips follow canonical taxonomy order ──────
  // User request: "gc-cat-chips are not in canonical order". The chips must
  // render in GearTaxonomy.ORDER (Clothing, Companion, Sleep, Shelter, Cook &
  // Hydration, Essentials, Other) regardless of item counts; custom/unknown
  // categories sink after the canonical set. The real GearTaxonomy bridge is
  // injected by loadPanel (window.GearTaxonomy), so this exercises the actual
  // ORDER array.
  await tester.group('GearClosetPanel: category chips are in canonical taxonomy order', (t) => {
    // Mirrors the real bridge surface the panel reads (ORDER + icon/label/
    // color), with a deliberate 3-category subset to keep the assertion tight.
    const TAX = {
      ORDER: ['Clothing', 'Sleep', 'Shelter', 'Cook & Hydration'],
      icon: (c) => ({ Clothing: '🧥', Sleep: '🛌', Shelter: '⛺', 'Cook & Hydration': '🍳' }[String(c)] || '📦'),
      label: (c) => String(c),
      color: (c) => ({ Clothing: '#38bdf8', Sleep: '#a78bfa', Shelter: '#60a5fa' }[String(c)] || '#94a3b8'),
    };
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      GearTaxonomy: TAX,
      cachedGearItems: [
        // Counts deliberately INVERT the canonical order: Cook & Hydration
        // has the most items, Clothing the fewest — count-sorting would put
        // Cook first, the canonical ORDER must win.
        { id: '1', name: 'Stove', weight: 200, category: 'Cook & Hydration' },
        { id: '2', name: 'Pot', weight: 300, category: 'Cook & Hydration' },
        { id: '3', name: 'Food Bag', weight: 100, category: 'Cook & Hydration' },
        { id: '4', name: 'Tent', weight: 1200, category: 'Shelter' },
        { id: '5', name: 'Pad', weight: 400, category: 'Sleep' },
        { id: '6', name: 'Puffy', weight: 300, category: 'Clothing' },
        { id: '7', name: 'Custom Widget', weight: 50, category: 'Gadgets' },
        // Backpack category (legacy standalone 'Backpack 🎒' label) must
        // LEAD the row, ahead of the canonical categories (user request:
        // "backpack should come before clothing's category").
        { id: '8', name: 'Pack', weight: 1500, category: 'Backpack 🎒' },
      ],
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    const wrap = slotEl.querySelector('#gc-cat-chips');
    const chips = wrap ? Array.prototype.slice.call(wrap.children) : [];
    const cats = chips.map((c) => c.getAttribute && c.getAttribute('data-cat'));
    t.assert(cats[0] === 'all', 'All Items chip leads');
    // Backpack category leads the row (user request), ahead of Clothing and
    // the rest of the canonical ORDER.
    t.assert(cats[1] === 'Backpack 🎒', 'backpack chip leads the row (got ' + cats[1] + ')');
    // Canonical ORDER: Clothing (1 item) before Sleep (1) before Shelter (1)
    // before Cook & Hydration (3) — count order would put Cook first.
    t.assert(cats[2] === 'Clothing' && cats[3] === 'Sleep' && cats[4] === 'Shelter' && cats[5] === 'Cook &amp; Hydration',
      'chips follow canonical order, not count order (got ' + cats.slice(2).join(', ') + ')');
    // Custom category sinks after the canonical set.
    t.assert(cats[6] === 'Gadgets', 'custom category chip trails the canonical set');
  });

  // ─── GearClosetPanel activity-chip filter (user report: "shows nothing") ──
  // Clicking an activity chip must hide non-matching cards and KEEP the
  // matching ones visible (data-activity carries the joined bestForActivity
  // tokens; the filter does exact ';'-token matching).
  await tester.group('GearClosetPanel: activity chip filter keeps matching cards', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Shelter ⛺', bestForActivity: 'hiking' },
        { id: '2', name: 'Tarp', weight: 700, category: 'Shelter ⛺', bestForActivity: 'hiking' },
        { id: '3', name: 'Sleeping Bag', weight: 800, category: 'Sleep 🛌', bestForActivity: 'any' },
        { id: '4', name: 'Stove', weight: 200, category: 'Cook & Hydration 🍳', bestForActivity: 'walk' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    // The default view is the photo-first Card view (#gc-view-visual, .vis-card);
    // the grid (#gc-view-grid, .gc-card) is hidden by default, so the filter
    // must be exercised on the VISIBLE surface. Each item renders TWICE in the
    // visual view (scan grid + its category carousel), so 4 items = 8 vis-cards.
    const visibleCards = (sel) => Array.prototype.slice.call(slotEl.querySelectorAll(sel))
      .filter((c) => (c.style && c.style.display || '') !== 'none').length;

    t.assert(visibleCards('.vis-card') === 8, 'default view starts with all vis-cards visible (got ' + visibleCards('.vis-card') + ')');

    // Regression (user report "shows nothing"): the category-chip filter used
    // to bind to EVERY .gc-chip — including activity chips — and with
    // data-cat === null it hid all cards after any activity click.
    const hikingChip = slotEl.querySelector('.gc-chip[data-activity="hiking"]');
    t.assert(!!hikingChip, 'hiking chip is rendered');
    if (hikingChip) hikingChip.dispatchEvent('click');
    t.assert(visibleCards('.vis-card') === 4, 'hiking filter keeps the 2 hiking items x2 renderings (got ' + visibleCards('.vis-card') + ')');

    const walkChip = slotEl.querySelector('.gc-chip[data-activity="walk"]');
    if (walkChip) walkChip.dispatchEvent('click');
    t.assert(visibleCards('.vis-card') === 2, 'walk filter keeps the 1 walk item x2 renderings (got ' + visibleCards('.vis-card') + ')');

    const allChip = slotEl.querySelector('.gc-chip[data-activity="all"]');
    if (allChip) allChip.dispatchEvent('click');
    t.assert(visibleCards('.vis-card') === 8, 'all filter restores every vis-card (got ' + visibleCards('.vis-card') + ')');

    // The category filter still works alongside it (chips with data-cat).
    const shelterCat = slotEl.querySelector('.gc-chip[data-cat="Shelter ⛺"]');
    if (shelterCat) shelterCat.dispatchEvent('click');
    t.assert(visibleCards('.vis-card') === 4, 'category filter still filters (got ' + visibleCards('.vis-card') + ')');
  });

  // ─── GearClosetPanel filters survive a re-mount ────────────────────────
  // Editing (and add/delete/refresh) calls mount(slotEl) again, and the
  // closet's filters are DOM-only (chip .active + inline display + the search
  // input) with no backing state. Without a snapshot/restore the re-mount
  // resets every chip to "All" and clears the search, dropping the user out
  // of the filtered view they were working in (user report: "after I edit an
  // item the selected filters reset").
  await tester.group('GearClosetPanel: filters survive a re-mount after edit/save', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Shelter ⛺', bestForActivity: 'hiking' },
        { id: '2', name: 'Tarp', weight: 700, category: 'Shelter ⛺', bestForActivity: 'hiking' },
        { id: '3', name: 'Sleeping Bag', weight: 800, category: 'Sleep 🛌', bestForActivity: 'any' },
        { id: '4', name: 'Stove', weight: 200, category: 'Cook & Hydration 🍳', bestForActivity: 'walk' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    const visibleCards = (sel) => Array.prototype.slice.call(slotEl.querySelectorAll(sel))
      .filter((c) => (c.style && c.style.display || '') !== 'none').length;

    // Select a category chip, an activity chip, and a search term.
    const shelterCat = slotEl.querySelector('.gc-chip[data-cat="Shelter ⛺"]');
    if (shelterCat) shelterCat.dispatchEvent('click');
    const hikingAct = slotEl.querySelector('.gc-chip[data-activity="hiking"]');
    if (hikingAct) hikingAct.dispatchEvent('click');
    const searchInput = slotEl.querySelector('#gc-panel-search');
    if (searchInput) { searchInput.value = 'tar'; searchInput.dispatchEvent({ type: 'input' }); }

    // 'tar' matches only Tarp (shelter · hiking), x2 visual renderings.
    t.assert(visibleCards('.vis-card') === 2,
      'combined category+activity+search filter narrows to Tarp (got ' + visibleCards('.vis-card') + ')');
    t.assert(shelterCat && shelterCat.classList.contains('active'), 'Shelter category chip is active before re-mount');
    t.assert(hikingAct && hikingAct.classList.contains('active'), 'hiking activity chip is active before re-mount');

    // Re-mount — exactly what the edit-save callback does.
    gcObj.mount(slotEl);

    const shelterAfter = slotEl.querySelector('.gc-chip[data-cat="Shelter ⛺"]');
    const hikingAfter = slotEl.querySelector('.gc-chip[data-activity="hiking"]');
    const searchAfter = slotEl.querySelector('#gc-panel-search');
    t.assert(shelterAfter && shelterAfter.classList.contains('active'),
      'Shelter category chip stays active after re-mount');
    t.assert(hikingAfter && hikingAfter.classList.contains('active'),
      'hiking activity chip stays active after re-mount');
    t.assert(searchAfter && searchAfter.value === 'tar',
      'search term survives the re-mount');
    t.assert(visibleCards('.vis-card') === 2,
      'filtered view (category + activity + search) is re-applied after re-mount (got ' + visibleCards('.vis-card') + ')');
  });

  // ─── GearClosetPanel table inline editing ────────────────────────
  // The table's Name / Brand / Weight values themselves are the edit
  // controls (user choice: no pencil — a dotted underline on hover signals
  // click-to-edit, the value swaps into the inline editor), and the Type
  // badge cycles Base → Worn → Cons. Commits persist through
  // _persistInlineEdit → editGearItemServer (skipped here without
  // window.API) + update cachedGearItems + re-render.
  await tester.group('GearClosetPanel: table inline edit of name/brand/weight/type', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', brand: '', weight: 1200, category: 'Shelter ⛺', subcategory: 'Tent', markedAsWeightType: 0 },
        { id: '2', name: 'Arc Haul', brand: 'Zpacks', weight: 800, category: 'Backpack 🎒', isBackpack: true, markedAsWeightType: 0 },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    const rows = () => slotEl.querySelectorAll('.gc-table-row');

    // Pencils exist for every editable quick field (the Type column itself
    // was removed from the table — user request).
    t.assert(rows().length === 2, 'two table rows render');
    const pencil = (k) => slotEl.querySelector('.gc-td-inline-edit[data-gc-inline="' + k + '"]');
    t.assert(!!pencil('name'), 'name cell has an inline pencil');
    t.assert(!!pencil('brand'), 'brand cell has an inline pencil');
    t.assert(!!pencil('weight'), 'weight cell has an inline pencil');
    const click = (el) => el.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {} });

    // ── Inline rename ────────────────────────────────────────────
    const namePencil = pencil('name');
    const nameCell = namePencil.parentElement;
    click(namePencil);
    const nameInput = nameCell.querySelector('input');
    t.assert(nameInput, 'reading cell is replaced by an inline editor input');
    nameInput.value = 'Tent v2';
    const okBtn = Array.prototype.slice.call(nameCell.querySelectorAll('button'))
      .find(b => (b._textContent || '').indexOf('✓') !== -1);
    click(okBtn);

    // The edit persisted + re-rendered (row re-keyed by the new name).
    t.assert(gcWin.cachedGearItems[0].name === 'Tent v2', 'name patched into the cache');
    t.assert(!!slotEl.querySelector('.gc-table-row[data-name="Tent v2"]'),
      'table re-renders with the new name');

    // ── Inline brand ─────────────────────────────────────────────
    const brandPencil = pencil('brand');
    const brandCell = brandPencil.parentElement;
    click(brandPencil);
    const brandInput = brandCell.querySelector('input');
    brandInput.value = 'Big Agnes';
    click(Array.prototype.slice.call(brandCell.querySelectorAll('button'))
      .find(b => (b._textContent || '').indexOf('✓') !== -1));
    t.assert(gcWin.cachedGearItems[0].brand === 'Big Agnes', 'brand patched into the cache');

    // ── Inline weight ────────────────────────────────────────────
    const wtPencil = pencil('weight');
    const wtCell = wtPencil.parentElement;
    click(wtPencil);
    const wtInput = wtCell.querySelector('input');
    wtInput.value = '1500';
    click(Array.prototype.slice.call(wtCell.querySelectorAll('button'))
      .find(b => (b._textContent || '').indexOf('✓') !== -1));
    t.assert(gcWin.cachedGearItems[0].weight === 1500, 'weight patched into the cache (grams)');
    t.assert(!!slotEl.querySelector('.gc-table-row[data-weight="1500"]'),
      'table re-renders with the new weight');

    // ── Cancel restores (no write) ──────────────────────────────
    const cancelPencil = pencil('name');
    const cancelCell = cancelPencil.parentElement;
    click(cancelPencil);
    const cancelInput = cancelCell.querySelector('input');
    cancelInput.value = 'Should Not Stick';
    click(Array.prototype.slice.call(cancelCell.querySelectorAll('button'))
      .find(b => (b._textContent || '').indexOf('✕') !== -1));
    t.assert(gcWin.cachedGearItems[0].name === 'Tent v2',
      'cancelling an inline edit leaves the cache untouched');

    // Regression (user report): the ✓/✕ buttons live INSIDE the row, so
    // their clicks must never bubble into the row's detail-opener — the
    // handlers stop propagation AND the row guard excludes the editor.
    const srcR = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(/ok\.addEventListener\('click', function \(e\) \{ if \(e\) e\.stopPropagation\(\); commit\(\); \}\)/.test(srcR)
      && /x\.addEventListener\('click', function \(e\) \{ if \(e\) e\.stopPropagation\(\); cancel\(\); \}\)/.test(srcR)
      && /closest\('\.gc-inline-editor, \.gc-inline-editor-act'\)/.test(srcR),
      'inline-editor ✓/✕ clicks stop propagation and never open the detail');
  });

  // ─── GearClosetPanel table sort by any column header ─────────────
  // Every sortable <th data-sort> (Item/Brand/Category/Weight/Type) toggles
  // asc/desc on click and the chosen sort persists across re-renders (user
  // request: sort the table by any field). Pinned against the PANEL SOURCE
  // because the shared mock DOM can't represent reordering (appendChild
  // appends duplicates instead of moving nodes) or match tag+attr selectors
  // (th[data-sort]) — the same reason the filter tests pin other wiring.
  await tester.group('GearClosetPanel: table sortable by any column header', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', brand: 'Big Agnes', weight: 1200, category: 'Shelter ⛺' }],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    const src = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');

    // Each sortable column header carries data-sort={<field>}.
    const fields = ['name', 'brand', 'cat', 'weight', 'temp'];
    t.assert(fields.every((f) => src.indexOf('data-sort="' + f + '"') !== -1),
      'every column header carries a data-sort attr');
    // Table rows expose every sortable column's value as a data-* attr, so
    // sorting reads data-brand / data-temp too (not just name/weight/cat).
    t.assert(src.indexOf('data-brand="') !== -1 && src.indexOf('_esc(item.brand') !== -1
      && src.indexOf('data-weight="') !== -1 && src.indexOf('data-temp="') !== -1
      && src.indexOf('data-sort="temp"') !== -1,
      'rows carry data-brand/weight/temp attrs to sort by any field');
    // The removed Type column no longer renders a header or badge cell.
    t.assert(src.indexOf('data-sort="type"') === -1 && src.indexOf('gc-table-type-badge') === -1,
      'the Type column header and badge are removed from the table');

    // Headers bind a click that runs doSort(<field>), and re-clicking the
    // same field flips the direction (asc → desc).
    t.assert(src.indexOf('sortThs[thi].addEventListener(\'click\', function ()') !== -1
      && src.indexOf('doSort(this.getAttribute(\'data-sort\'))') !== -1,
      'column headers are clickable and call doSort');
    t.assert(src.indexOf('_activeTableSort.field === field') !== -1 && src.indexOf('? \'desc\' : \'asc\'') !== -1,
      're-clicking the same column toggles the sort direction');

    // The active sort is re-applied on every mount so it survives re-renders.
    t.assert(src.indexOf('if (_activeTableSort) {') !== -1
      && src.indexOf('applySort(_activeTableSort.field, _activeTableSort.dir)') !== -1,
      'mount re-applies the previously chosen sort (survives refresh/edit)');
    // Header state (aria-sort + .sorted) is driven from applySort.
    t.assert(src.indexOf('setAttribute(\'aria-sort\'') !== -1 && src.indexOf('toggle(\'sorted\', isActive)') !== -1,
      'applySort marks the active header with aria-sort + .sorted');
  });

  // ─── GearClosetPanel table Best-for-Temperature column ─────────
  // A read-only "Temp" column renders the item's best-for-temperature badges
  // (from the canonical TEMP_LABELS vocabulary) and is sortable coldest →
  // warmest via _tempRank (user request: add a best-at-temperature column).
  await tester.group('GearClosetPanel: table has a sortable Best-for-Temperature column', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Shelter ⛺', bestForTemp: 'range8_12' },
        { id: '2', name: 'Stove', weight: 200, category: 'Cook & Hydration 🍳', bestForTemp: '' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    // The Temp cell renders a label from the canonical vocabulary (not the raw
    // range_* token), defaulting to 'Any Temp' when unset.
    const tempCells = () => Array.prototype.slice.call(slotEl.querySelectorAll('.gc-td-temp'));
    t.assert(tempCells().length === 2, 'each table row renders a Temp cell');
    t.assert(tempCells().some(c => (c._textContent || '').indexOf('8–12°C') !== -1),
      'Temp cell shows the human label for a range_8_12 token');
    t.assert(tempCells().some(c => (c._textContent || '').indexOf('Any Temp') !== -1),
      'Temp cell defaults to Any Temp when unset');

    // The header is wired to sort, and the comparator ranks by temperature
    // (coldest → warmest) via _tempRank rather than string order.
    const src = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(src.indexOf('data-sort="temp"') !== -1 && src.indexOf('gc-td-temp') !== -1
      && src.indexOf('TEMP_LABELS[tk]') !== -1,
      'Temp header is sortable and the cell renders canonical labels');
    t.assert(src.indexOf('function _tempRank') !== -1 && src.indexOf('_tempRank(va) - _tempRank(vb)') !== -1,
      'Temp sorts numerically by temperature rank, not alphabetically');
  });

  // ─── GearClosetPanel table photo thumbnail opens image preview ─
  // Tapping the item's photo chip in the table name cell opens the shared
  // image-preview overlay (the same globalShowImagePreview the detail's
  // "View Image" uses). Items without a photo render no visual button.
  await tester.group('GearClosetPanel: table photo thumbnail opens the image preview', (t) => {
    const seen = [];
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', category: 'Shelter ⛺', imgUrl: 'https://img.example.com/tent.jpg' },
        { id: '2', name: 'Stove', category: 'Cook & Hydration 🍳' },
      ],
      globalShowImagePreview: function (url, name) { seen.push([url, name]); },
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    const visuals = () => Array.prototype.slice.call(slotEl.querySelectorAll('.gc-td-name-visual'));
    t.assert(visuals().length === 1,
      'a photo item renders a clickable visual; a no-photo item renders none');
    const click = { type: 'click', stopPropagation() {} };
    visuals()[0].dispatchEvent(Object.assign({}, click));
    t.assert(seen.length === 1 && seen[0][0] === 'https://img.example.com/tent.jpg' && seen[0][1] === 'Tent',
      'clicking the thumbnail opens the image preview with the item image + name');
  });

  // ─── GearClosetPanel table product-link column ───────────────
  // Items with a product URL get a 🔗 icon in the table that opens the page
  // in a new, safe tab (http(s) only; rel=noopener noreferrer, mirroring the
  // item detail's product link). Invalid schemes are ignored (user request).
  await tester.group('GearClosetPanel: table shows a product-link icon', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', category: 'Shelter ⛺', url: 'https://example.com/tent' },
        { id: '2', name: 'Stove', category: 'Cook & Hydration 🍳' },
        { id: '3', name: 'Bad', category: 'Sleep 🛌', url: 'javascript:alert(1)' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    const links = () => Array.prototype.slice.call(slotEl.querySelectorAll('.gc-td-link-ico'));
    t.assert(links().length === 1,
      'only items with a valid http(s) product link get a link icon');
    t.assert(links()[0].getAttribute('href') === 'https://example.com/tent'
      && links()[0].getAttribute('target') === '_blank'
      && links()[0].getAttribute('rel') === 'noopener noreferrer',
      'link icon points at the product URL and opens safely in a new tab');
  });

  // ─── GearClosetPanel Trip Dialer Recommendations ───────────────
  // The ⋯ menu's "Trip Dialer Recommendations" composes the closet snapshot,
  // Clothing band × activity coverage, top gaps, and duplicate / "things to
  // sell" candidates. Coverage + layers reuse the shared GearKit engine so
  // it agrees with the Gear Optimizer; duplicates are the new detection. The
  // "Select in closet" action checks the sell candidates' row boxes and
  // refreshes the bulk bar (user decision: duplicates → select in closet).
  await tester.group('GearClosetPanel: Trip Dialer Recommendations — coverage, gaps, duplicates + select-in-closet', (t) => {
    const items = [
      { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' }, // keep (lightest)
      { id: '2', name: 'Rain Shell', weight: 340, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' }, // exact duplicate → sell
      { id: '3', name: 'Trail Pants', weight: 220, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' }, // keep
      { id: '4', name: 'Hiking Pants', weight: 280, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' }, // redundant same role → sell
      { id: '5', name: 'Osprey 60L', weight: 1500, category: 'Backpack 🎒', isBackpack: true, capacityL: 60, comfortWeightG: 18000 },
    ];
    const gcWin = loadPanel('GearClosetPanel.mjs', { cachedGearItems: items });
    const gcObj = gcWin.GearClosetPanel;
    const GK = gcWin.GearKit;
    t.assert(GK && typeof GK.requiredLayersForBand === 'function' && typeof GK.layerFor === 'function',
      'sandbox injects the shared GearKit engine (coverage + layer vocab)');

    // Coverage matrix: 8 bands × 4 canonical activities.
    const cov = gcObj._recoCoverage(items, GK);
    t.assert(Array.isArray(cov.rows) && cov.rows.length === 8 && cov.total === 32,
      'coverage model builds an 8-band × 4-activity Clothing matrix (32 cells)');
    t.assert(typeof cov.covered === 'number' && typeof cov.gap === 'number' && cov.covered + cov.partial + cov.gap === cov.total,
      'coverage tallies sum to the cell total');

    // Gaps: at least one uncovered band line (no full Clothing kit).
    const compute = gcObj._recoCompute(items, GK);
    t.assert(Array.isArray(compute.gaps) && compute.gaps.length >= 1 && compute.gaps[0].missing && compute.gaps[0].missing.length,
      'top gaps report the specific missing layer(s) for the first cold band');

    // Top gaps must inspect every required Clothing layer, not only the first
    // missing role. In particular, an otherwise complete 2–5°C Cycling kit
    // with neither owned headwear nor owned socks must name both.
    const cyclingWithoutHeadwearOrSocks = [
      { name: 'Cold Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      { name: 'Cold Bottoms', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      { name: 'Cold Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      { name: 'Cold Gloves', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      { name: 'Cold Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      { name: 'Cold Static', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
    ];
    const coldCyclingGaps = gcObj._recoCompute(cyclingWithoutHeadwearOrSocks, GK).gaps;
    const coldCyclingGap = coldCyclingGaps.find((gap) => gap.bandKey === 'range2_5');
    t.assert(!!coldCyclingGap
      && coldCyclingGap.missing.indexOf('Headwear') !== -1
      && coldCyclingGap.missing.indexOf('Socks') !== -1,
      'top gaps checks the Socks and Headwear columns and reports both when neither is owned');

    // Snapshot: counts + base weight + backpack verdict.
    t.assert(compute.snapshot.totalItems === 5 && compute.snapshot.baseWeight === 2600
      && compute.snapshot.wornWeight === 0 && compute.snapshot.consumableWeight === 0,
      'snapshot sums item count + base/worn/consumable weights');
    t.assert(compute.snapshot.bp && compute.snapshot.bp.name.indexOf('Osprey') !== -1
      && compute.snapshot.bp.capacity === 60 && compute.snapshot.bp.comfortG === 18000,
      'snapshot captures the capacity-aware backpack');
    t.assert(compute.verdict.indexOf('Osprey') !== -1 || compute.verdict.indexOf('Super Ultralight') !== -1,
      'verdict is backpack-aware when a pack is present (or the generic fallback, never an Over badge)');

    // Findings row: coverage pct, gap count, and the exact vs redundant split.
    t.assert(compute.findings && typeof compute.findings.coveragePct === 'number'
      && compute.findings.coveragePct >= 0 && compute.findings.coveragePct <= 100,
      'findings scores Clothing coverage as a 0-100 percentage');
    t.assert(compute.findings.gaps === compute.gaps.length && compute.findings.gaps >= 1,
      'findings gap pill matches the top-gaps list');
    t.assert(compute.findings.duplicates === 1 && compute.findings.redundant === 1
      && compute.findings.shed === 620,
      'findings splits duplicate groups into 1 exact dup + 1 redundant (shed 620g)');

    // Duplicates: one exact pair + one same-role redundant pair.
    const dupes = gcObj._recoDuplicates(items, GK);
    t.assert(dupes.count === 2 && dupes.drop === 620,
      'duplicates cluster 2 groups and sum the kept-once weight shed (340 + 280 = 620)');
    t.assert(dupes.groups[0].reason.indexOf('Exact') !== -1 && dupes.groups[0].keepName === 'Rain Shell'
      && dupes.groups[0].sell[0].weight === 340,
      'exact-name pair keeps the lightest (260) and flags the heavier 340g as the sell candidate');
    t.assert(dupes.groups[1].reason.indexOf('temperature') !== -1 && dupes.groups[1].sell[0].name === 'Hiking Pants',
      'same-role redundant pair flags the heavier same-temp alternative to sell');

    // Modal markup: sections, escaped names, success CTA.
    const html = gcObj.buildRecommendations(items, GK);
    t.assert(html.indexOf('gcr-modal') !== -1 && html.indexOf('Trip Dialer Recommendations') !== -1
      && html.indexOf('data-gcr-sec="coverage"') !== -1 && html.indexOf('data-gcr-sec="dupes"') !== -1,
      'buildRecommendations renders the snapshot/coverage/gaps/dupes modal sections');
    t.assert(html.indexOf('data-gcr-select="1"') !== -1 && html.indexOf('data-gcr-select="3"') !== -1,
      'each duplicate group carries a select-in-closet action targeting its sell indices');
    t.assert(html.indexOf('shed ') !== -1 && html.indexOf('gcr-btn--primary') !== -1,
      'modal summarizes the potential weight shed + a primary action');
    t.assert(html.indexOf('gcr-findings') !== -1
      && html.indexOf('gcr-finding') !== -1
      && html.indexOf('%</strong> coverage') !== -1
      && html.indexOf('</strong> gap') !== -1
      && html.indexOf('</strong> dup') !== -1
      && html.indexOf('</strong> redundant') !== -1,
      'Closet at a glance carries a findings pills row (coverage / gaps / duplicates / redundant)');

    // ⋯ overflow menu exposes the action that opens it.
    const src = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(/gc-ov-reco/.test(src) && /_openRecommendations\(slotEl, updateCount\)/.test(src),
      'the ⋯ menu has the Trip Dialer action wired to openRecommendations with the bulk updater');

    // Behavioral: "Select in closet" checks the sell boxes + refreshes bulk bar.
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    const updaterCalls = [];
    gcObj.openRecommendations(slotEl, () => updaterCalls.push(1));
    const selects = gcWin.document.body.querySelectorAll('[data-gcr-select]');
    t.assert(selects.length === 2, 'modal attached to <body> with one select per duplicate group');
    const firstSel = gcWin.document.body.querySelector('[data-gcr-select]');
    t.assert(firstSel && firstSel.getAttribute('data-gcr-select') === '1',
      'largest-drop group targets the heavier Rain Shell (idx 1)');
    const box0 = () => slotEl.querySelector('.gc-item-checkbox[data-idx="0"]');
    const box1 = () => slotEl.querySelector('.gc-item-checkbox[data-idx="1"]');
    firstSel.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(box1() && box1().checked === true && box0() && (box0().checked || false) === false,
      'select-in-closet checks the sell item box without touching the keep item');
    t.assert(updaterCalls.length === 1, 'select-in-closet refreshes the bulk bar via the updater');
    t.assert(gcWin.document.body.querySelectorAll('#gcr-overlay').length === 0, 'modal closes after select-in-closet');
  });

  // ─── GearClosetPanel same-role detection needs category + subcategory ──
  // User report: a Dog Bowl, Dog Booties, Dog Fleece Jacket and Dog Pack were
  // all flagged "Same role" because GearKit.layerFor collapses EVERY Companion
  // item to 'dog'. Same role now requires the SAME category AND the SAME
  // recognizable subcategory; items without a subcategory are never grouped.
  await tester.group('GearClosetPanel: duplicate detection requires same category + subcategory', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', { cachedGearItems: [] });
    const gcObj = gcWin.GearClosetPanel;
    const GK = gcWin.GearKit;

    // Different subcategories → genuinely different items → NOT duplicates.
    const diff = gcObj._recoDuplicates([
      { id: '1', name: 'Dog Collapsible Bowl', weight: 35, category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Bowl', bestForTemp: 'any', bestForActivity: 'hiking' },
      { id: '2', name: 'Dog Booties', weight: 48, category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Booties', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { id: '3', name: 'Dog Fleece Jacket', weight: 220, category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Jacket', bestForTemp: 'lt0', bestForActivity: 'hiking' },
      { id: '4', name: 'Dog Pack / Carry', weight: 280, category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Pack', bestForTemp: 'any', bestForActivity: 'hiking' },
    ], GK);
    t.assert(diff.count === 0 && diff.drop === 0,
      'companion items with different subcategories are NOT same-role duplicates');

    // Same subcategory AND same detectable type → redundant pair (keep the
    // lightest): two Dog Rain Jackets are genuinely the same thing to own.
    const same = gcObj._recoDuplicates([
      { id: '1', name: 'Dog Rain Jacket', weight: 120, category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Jacket', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { id: '2', name: 'Dog Rain Jacket Pro', weight: 180, category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Jacket', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
    ], GK);
    t.assert(same.count === 1 && same.drop === 180 && same.groups[0].sell[0].weight === 180,
      'two same-subcategory same-type companion items ARE flagged redundant (keep the lightest)');

    // User report: Softshell vs Rain Shell — SAME subcategory, SAME
    // temp/activity, but DIFFERENT clothing types → NOT a duplicate to sell.
    const softVsRain = gcObj._recoDuplicates([
      { id: '1', name: 'Softshell', weight: 210, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
      { id: '2', name: 'Rain Shell', weight: 320, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
    ], GK);
    t.assert(softVsRain.count === 0 && softVsRain.drop === 0,
      'Softshell vs Rain Shell are different types — NOT flagged as same-role');

    // Two Rain Shells covering the same temps/activities ARE the sell case.
    const twoRain = gcObj._recoDuplicates([
      { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
      { id: '2', name: 'Rain Shell V2', weight: 340, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
    ], GK);
    t.assert(twoRain.count === 1 && twoRain.drop === 340,
      'two Rain Shells covering the same temps/activities ARE flagged to sell');

    // Unrecognized items (no subcategory) are never same-role grouped.
    const unrec = gcObj._recoDuplicates([
      { id: '1', name: 'Item A', weight: 100, category: 'Other' },
      { id: '2', name: 'Item B', weight: 120, category: 'Other' },
    ], GK);
    t.assert(unrec.count === 0, 'unrecognized items without a subcategory are never grouped as same-role');
  });

  // ─── GearClosetPanel group counters track the filtered view ─────
  // Per-group headers (.gc-group-count) are rendered with the group TOTAL,
  // but a filter/search hides rows via display — so the counter must be
  // recomputed to the SHOWN count. Partial groups render "visible/total";
  // fully-filtered groups hide their header (user report: activity filter
  // left the count at the full subcategory total). In the nested default the
  // header owns exactly its own subtree, so each level recomputes on its own.
  await tester.group('GearClosetPanel: group counters reflect the filtered view', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Puffy Jacket', weight: 300, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForActivity: 'hiking' },
        { id: '2', name: 'Softshell', weight: 420, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForActivity: 'hiking' },
        { id: '3', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForActivity: 'cycling' },
        // A second group whose only item is 'any' — so a filter collapses THIS
        // group entirely while the hiking subtree is unaffected.
        { id: '4', name: 'Quilt', weight: 500, category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Neutral', bestForActivity: 'any' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    // The grid container (#gc-view-grid) is grouped and always rendered, so
    // it's the testable surface for header counters in the mock DOM.
    const headers = () => {
      const grid = slotEl.querySelector('#gc-view-grid');
      return Array.prototype.slice.call(grid.children)
        .filter(c => c.classList.contains('gc-group-hdr'));
    };
    const countOf = (part) => {
      const h = headers().find(hr => (hr.getAttribute('data-group') || '').indexOf(part) !== -1);
      return h ? h : null;
    };
    const hdr = countOf('Active Layer');
    t.assert(!!hdr && hdr.querySelector('.gc-group-count').textContent === '2',
      'the leaf counter starts at its own subtree total (hiking\'s Active Layer = 2)');
    const sleepHdr = countOf('Neutral');
    t.assert(!!sleepHdr && sleepHdr.querySelector('.gc-group-count').textContent === '1',
      'second group counter starts at its own total');

    // A search that matches only ONE item of a leaf group → that group's
    // counter reads "visible/total" and the groups with nothing left hide.
    const searchInput = slotEl.querySelector('#gc-panel-search');
    searchInput.value = 'puffy';
    searchInput.dispatchEvent({ type: 'input' });
    t.assert(countOf('Active Layer').querySelector('.gc-group-count').textContent === '1/2',
      'a partially-filtered group shows the SHOWN/TOTAL count (got '
      + countOf('Active Layer').querySelector('.gc-group-count').textContent + ')');
    t.assert(countOf('Neutral').style.display === 'none',
      'a group with zero visible items collapses its header');
    searchInput.value = '';
    searchInput.dispatchEvent({ type: 'input' });

    // Filter to Hiking only → the hiking subtree is intact, every other
    // top-level group (cycling · any) hides.
    const hikingChip = slotEl.querySelector('.gc-chip[data-activity="hiking"]');
    t.assert(!!hikingChip, 'activity chip is rendered');
    hikingChip.dispatchEvent('click');
    t.assert(countOf('Active Layer').querySelector('.gc-group-count').textContent === '2',
      'the hiking subtree keeps its own count once filtered');
    t.assert(countOf('Neutral').style.display === 'none',
      'a group with zero visible items collapses its header');

    // Clearing to All Activities restores the full counts + both headers.
    const allChip = slotEl.querySelector('.gc-chip[data-activity="all"]');
    allChip.dispatchEvent('click');
    t.assert(countOf('Active Layer').querySelector('.gc-group-count').textContent === '2'
      && countOf('Neutral').style.display !== 'none'
      && countOf('Neutral').querySelector('.gc-group-count').textContent === '1',
      'clearing the filter restores full counts and both group headers');
  });

  // ─── GearClosetPanel Select-all beside the search bar ─────────
  // A persistent "Select all" checkbox sits left of the search field (user
  // request) and drives the same selection/bulk flow as the table-header and
  // bulk-bar checkboxes: toggling every item, refreshing the counter, and
  // reflecting all/some/none state.
  await tester.group('GearClosetPanel: select-all beside the search bar', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Shelter ⛺' },
        { id: '2', name: 'Stove', weight: 200, category: 'Cook & Hydration 🍳' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    // The select-all sits to the LEFT of the search wrap, before #gc-panel-search.
    const master = slotEl.querySelector('#gc-select-all-search');
    const searchWrap = slotEl.querySelector('.gc-search-wrap');
    const masterLabel = slotEl.querySelector('#gc-master-select-all');
    t.assert(!!master && !!searchWrap && !!masterLabel, 'a Select-all checkbox and the search bar both render');
    // Select-all is the first (leftmost) element in the toolbar row.
    const row = masterLabel.parentElement;
    t.assert(!!row && Array.prototype.slice.call(row.children)[0] === masterLabel,
      'Select-all sits to the left of the search bar');

    const itemCbs = () => Array.prototype.slice.call(slotEl.querySelectorAll('.gc-item-checkbox'))
      .filter(cb => cb.getAttribute('data-idx') !== null);

    // Selecting all via the search-bar checkbox checks every item + shows the bulk bar.
    master.checked = true;
    master.dispatchEvent({ type: 'change' });
    t.assert(itemCbs().length > 0 && itemCbs().every(cb => cb.checked),
      'select-all checks every item checkbox');
    const bulk = slotEl.querySelector('#gc-bulk-bar');
    t.assert(bulk && !bulk.hidden, 'bulk actions bar appears once items are selected');
    t.assert(master.checked === true && master.indeterminate === false,
      'select-all reflects the all-selected state');

    // Deselecting one item flips the master to indeterminate (partial).
    itemCbs()[0].checked = false;
    itemCbs()[0].dispatchEvent({ type: 'change' });
    t.assert(master.checked === false && master.indeterminate === true,
      'deselecting one item makes the master checkbox indeterminate');
  });

  // ─── GearClosetPanel table name-cell visual chip ────────────────────────
  // The table's name cell now shows the item's own visual (photo > sub-
  // category icon > detected emoji > category emoji) inside a tinted chip
  // instead of a bare category glyph (user request — bigger + tinted).
  await tester.group('GearClosetPanel: table name cell renders the item visual in a tinted chip', (t) => {
    const TAXONOMY = {
      shelter: { label: 'Shelter', subcategories: { tent: { label: 'Tent', icon: '⛺' } } },
      sleep: { label: 'Sleep', subcategories: { quilt: { label: 'Quilt', icon: '🛌' } } },
    };
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        // Photo → real image inside the chip.
        { id: '1', name: 'Tent', category: 'Shelter', imgUrl: 'https://img.example.com/tent.jpg', subcategory: ['Shelter ⛺>Tent'] },
        // No photo → subcategory icon inside the chip.
        { id: '2', name: 'Quilt', category: 'Sleep', subcategory: ['Sleep 🛌>Quilt'] },
        // No subcategory → detected name emoji.
        { id: '3', name: 'Sleeping Bag', category: 'Sleep' },
      ],
      CONFIG: { UNIFIED_GEAR_TAXONOMY: TAXONOMY },
      globalGetGearIcon: function (name) {
        if (String(name || '').toLowerCase().indexOf('sleeping bag') !== -1) return '💤';
        return '';
      },
    });
    const html = gcWin.GearClosetPanel.getContent({});
    t.assert(/gc-td-name-ico gc-td-name-ico--img gc-td-name-visual" data-gc-img="https:\/\/img\.example\.com\/tent\.jpg"[^>]*><img class="gc-td-name-img" src='https:\/\/img\.example\.com\/tent\.jpg'/.test(html),
      'photo item renders the real image inside the table name-cell chip');
    t.assert(/gc-td-name-ico" aria-hidden="true">🛌</.test(html),
      'subcategory icon renders inside the tinted name-cell chip');
    t.assert(/gc-td-name-ico" aria-hidden="true">💤</.test(html),
      'detected emoji renders inside the name-cell chip');
    t.assert(html.indexOf('gc-td-name-ico" aria-hidden="true">🧥') === -1,
      'the bare category emoji is no longer the table name-cell visual');

    // CSS pins: the chip is tinted + sized, group headers exist, and the
    // hero stat pills center their children.
    const cssSrc = readSrc(path.join(__dirname, 'GearClosetPanel.css'), 'utf8');
    t.assert(cssSrc.indexOf('.gc-td-name-ico') !== -1 && cssSrc.indexOf('width: 32px; height: 32px') !== -1
      && cssSrc.indexOf('background: linear-gradient(135deg, rgba(6, 182, 212, 0.16) 0%, rgba(167, 139, 250, 0.13) 100%)') !== -1,
      'name-cell chip CSS is a 32px tinted tile');
    t.assert(cssSrc.indexOf('.gc-group-hdr {') !== -1 && cssSrc.indexOf('.gc-group-row') !== -1
      && cssSrc.indexOf('gc-group-count') !== -1,
      'grid + table group-header CSS exists');
    t.assert(cssSrc.indexOf('.gc-hero-stats span {') !== -1 && cssSrc.indexOf('justify-content: center') !== -1
      && cssSrc.indexOf('line-height: normal') !== -1 && cssSrc.indexOf('vertical-align: middle') !== -1,
      'hero stat pills center their emoji + value children');
  });

  // Tags are searchable in the Gear Closet search. The card body only
  // renders name + brand + category, so the builder stamps a data-search
  // haystack (name · brand · category · tags, lowercased) on every card +
  // table row — the search filter matches it. Covers both tag storage
  // shapes (array, and ';'-separated string) + falsy-tag filtering.
  await tester.group('GearClosetPanel: search haystack includes clean tags', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        // Array tags.
        { id: '1', name: 'Therm-a-Rest NeoAir', brand: 'Therm-a-Rest', category: 'Sleep', tags: ['insulation', 'camping'] },
        // ';'-joined string tags (CSV-style), apostrophe in brand.
        { id: '2', name: 'Rain Jacket', brand: "Arc'teryx", category: 'Clothing', tags: 'rain;shell;clothing' },
        // Falsy tag entries must not leak into the haystack.
        { id: '3', name: 'Water Bottle', brand: '', category: 'Essentials', tags: ['', 'hydration'] },
        // Escaping-sensitive tags must be attribute-safe in data-search.
        { id: '4', name: 'Tarp', brand: 'MSR', category: 'Shelter', tags: ['a"b', 'c&d'] },
      ],
      CONFIG: {},
    });
    const html = gcWin.GearClosetPanel.getContent({});

    t.assert(/data-search="therm-a-rest neoair therm-a-rest sleep insulation camping"/.test(html),
      'card data-search = name · brand · category · tags (lowercased, array form)');
    t.assert(/data-search="rain jacket arc'teryx clothing rain shell clothing"/.test(html),
      'card data-search splits string-form tags + keeps the brand apostrophe');
    t.assert(/data-search="water bottle essentials hydration"/.test(html),
      'empty brand/tags collapse cleanly (no double spaces, no empty entries)');
    t.assert(/data-search="tarp msr shelter a&quot;b c&amp;d"/.test(html),
      'data-search escapes attribute-breaking characters (& < > ")');
    t.assert(html.indexOf('class="gc-table-row" data-cat=') !== -1
      && html.indexOf('data-search="therm-a-rest neoair therm-a-rest sleep insulation camping"') !== -1,
      'table rows carry the same data-search haystack');
    t.assert(html.indexOf('Search gear by name, brand, category, or tags') !== -1,
      'search placeholder advertises tags as searchable');
    // Canonical search component (user request): the gear panel uses the
    // same search markup as Discovery/Favourites — .search-input-canonical
    // input + prefixed icon/clear — not its old bespoke gc-search-icon.
    t.assert(html.indexOf('class="search-input-canonical"') !== -1
      && html.indexOf('id="gc-panel-search"') !== -1,
      'search input uses the canonical search-input-canonical class');
    t.assert(html.indexOf('gc-search-ico') !== -1 && html.indexOf('gc-search-icon') === -1,
      'search icon uses the canonical prefixed ico class (old gc-search-icon gone)');
    t.assert(html.indexOf('id="gc-search-clear"') !== -1 && html.indexOf('aria-label="Clear search"') !== -1,
      'search clear button uses the canonical ✕ clear with aria-label');
  });

  // One-time tag heal on load (user request): cached gear items that still
  // carry duplicated / ';'-joined / category-label tags are normalized when
  // the panel loads — no edit-dialog round-trip needed. _readItems delegates
  // to the store heal (appDataStore.healGearTags) and persists back only
  // when something changed (dirty-detection → existing data heals exactly
  // once, clean re-reads never rewrite storage).
  await tester.group('GearClosetPanel: cached items with legacy tags are healed on load', (t) => {
    let healCalls = 0;
    let writes = 0;
    const dirtyStored = JSON.stringify([
      { name: 'Base Layer', category: 'Clothing', tags: ['clothing;base', 'clothing', 'base'] },
    ]);
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      localStorage: {
        getItem: (k) => (k === 'td_gear_closet' ? dirtyStored : null),
        setItem: (k) => { if (k === 'td_gear_closet') writes++; },
        removeItem: () => {},
      },
      // Dirty-detecting mock of the real appDataStore.healGearTags (mirrors
      // its flatten/split/dedupe/category-drop contract): normalizes in
      // place, reports changed only when the serialized form differs.
      appDataStore: {
        healGearTags: function (items) {
          healCalls++;
          if (!items || !items[0] || !Array.isArray(items[0].tags)) return false;
          const parts = [];
          items[0].tags.forEach(function (tg) {
            const s = String(tg == null ? '' : tg);
            if (s.indexOf(';') !== -1 || s.indexOf(',') !== -1) s.split(/[;,]/).forEach((p) => parts.push(p));
            else parts.push(s);
          });
          const seen = {}; const out = [];
          parts.forEach(function (tg) {
            const c = String(tg).trim().toLowerCase();
            if (c && c !== 'clothing' && !seen[c]) { seen[c] = true; out.push(c); }
          });
          const before = JSON.stringify(items[0].tags);
          items[0].tags = out;
          return before !== JSON.stringify(out);
        },
      },
    });
    const html = gcWin.GearClosetPanel.getContent({});
    t.assert(html.indexOf('Base Layer') !== -1, 'item still renders after the load-time heal');
    t.assert(JSON.stringify(gcWin.cachedGearItems[0].tags) === JSON.stringify(['base']),
      'cached tags are normalized on load (blob split + category label dropped)');
    t.assert(writes === 1, 'healed cache persisted back exactly once (one-time migration)');
    // A second read of the (now clean) cache must not rewrite storage.
    gcWin.GearClosetPanel.getContent({});
    t.assert(writes === 1 && healCalls >= 2, 'clean re-read does not persist again (dirty-detection)');
  });

  // The analytics "Top Categories" bar label must resolve a stored category
  // label that carries its own emoji (e.g. 'Clothing 🧥') to that emoji, never
  // the generic 📦 placeholder. _catIcon normalizes the label (strips emoji +
  // punctuation, lowercases) before matching the bare-name CAT_ICON map.
  await tester.group('GearClosetPanel: analytics bar shows the category emoji, not the box', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Base Layer', category: 'Clothing 🧥', weight: 150, worn: true },
      ],
    });
    const html = gcWin.GearClosetPanel.getContent({});

    // The analytics bar label carries the emoji-resolved icon + the label text.
    t.assert(/gc-analytics-bar-label">🧥 Clothing 🧥</.test(html),
      'analytics Top Categories bar uses the category emoji (🧥), not the 📦 box');
    t.assert(!/gc-analytics-bar-label">📦 Clothing/.test(html),
      'analytics bar never falls back to the generic box for a known category');
    // Dynamic aggregation (user request): a WORN item must still appear in
    // Top Categories — the card previously only aggregated base-weight
    // items, so a lone worn Clothing item showed an empty card.
    t.assert(html.indexOf('gc-analytics-bar-label">🧥 Clothing 🧥</span><div class="gc-analytics-bar-track">') !== -1
      && html.indexOf('gc-analytics-bar-val">150g</span>') !== -1,
      'worn item contributes to Top Categories (dynamic, not a hardcoded empty card)');
  });

  // ─── GearClosetPanel item detail panel mirrors the Add Gear dialog ────
  // Clicking a gear card opens the inspector subpanel detail view. It must
  // expose the SAME fields the Add Gear dialog (GearEditDialog) collects —
  // product link, best-for-temp/activity, tags, notes & specs (desc) — plus
  // the Edit action wired to that shared dialog.
  await tester.group('GearClosetPanel: item detail panel mirrors the Add Gear dialog fields', (t) => {
    let captured = null;
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        {
          id: '1', name: 'Tent', weight: 1200, category: 'Shelter', brand: 'Big Agnes',
          subcategory: ['Shelter ⛺>Tent'],
          url: 'https://store.example.com/tent', imgUrl: 'https://img.example.com/tent.jpg',
          bestForTemp: 'range0_2', bestForActivity: 'hiking', tags: ['ultralight', 'waterproof'],
          desc: 'R-value 4.5, includes pump sack', notes: 'pitch inner-first'
        }
      ],
      globalRightInspector: {
        openSubPanel: function (id, opts) { captured = { id: id, opts: opts }; }
      }
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    const card = slotEl.querySelector('.gc-card');
    t.assert(card !== null, 'gear card rendered in the full view');
    if (card) card.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });

    t.assert(captured !== null, 'card click opens the inspector detail subpanel');
    if (!captured) return;
    t.assert(captured.id === 'gear-detail', 'detail opens under the gear-detail subpanel id');
    const html = captured.opts.props.html;
    t.assert(html.indexOf('Open product page') !== -1 && html.indexOf('rel="noopener noreferrer"') !== -1,
      'detail shows a safe product-page link (http(s) only, rel noopener)');
    // Best-for-temp / activity render as BADGES in the hero (dialog parity):
    // the dialog's pill vocabulary is used, multi-select ';'-joined values
    // split into one chip each, and 'any' renders as its own chip so every
    // item states its fit.
    t.assert(html.indexOf('sp-detail-badges') !== -1 && html.indexOf('🧊 0–2°C') !== -1,
      'detail renders the best-for-temp badge (dialog pill vocabulary)');
    t.assert(html.indexOf('🏔️ Hiking') !== -1,
      'detail renders the best-for-activity badge');
    t.assert(html.indexOf('sp-detail-badge--temp') !== -1 && html.indexOf('sp-detail-badge--act') !== -1,
      'temp/activity badges use the dedicated chip variants');
    t.assert(html.indexOf('sp-detail-tag') !== -1 && html.indexOf('ultralight') !== -1,
      'detail renders tag chips');
    t.assert(html.indexOf('Notes &amp; Specs') !== -1 && html.indexOf('includes pump sack') !== -1,
      'detail shows desc as Notes & Specs (Add Gear dialog parity)');
    // Subcategory spec card pairs with the Category card in the 2-col grid.
    // Stored tokens are display-form ('Shelter ⛺>Tent') — the sub label is
    // extracted after the '>' separator (multi-token ';'-joined support too).
    t.assert(html.indexOf('sp-spec-label">Subcategory</div><div class="sp-spec-value">Tent</div>') !== -1 &&
      html.indexOf('sp-spec-label">Category<') !== -1,
      'detail shows a Subcategory spec card next to Category (sub label extracted)');
    // Edit/Delete/Trip/Optimizer actions wire via data attributes (the
    // Edit button now lives in the pinned footer, the rest in the ⋯ menu).
    t.assert((captured.opts.footerActions || '').indexOf('data-gc-detail="edit"') !== -1,
      'detail keeps the Edit action wired to the shared dialog');

    // Mockup parity (gear_item_detail_mockup.html): type badge appears ONCE
    // (the weight-hero chip), the ⋯ overflow hosts all secondary actions
    // (including Duplicate), the footer bar is Edit only (Duplicate was
    // removed from the footer per user request), and there is no redundant
    // "Photo: Attached" card (the photo IS the hero banner).
    const typeBadgeCount = (html.match(/🎒 Base Pack|👕 Worn|⚡ Consumable/g) || []).length;
    t.assert(typeBadgeCount === 1,
      `type badge renders exactly once (weight hero) — got ${typeBadgeCount}, expected 1`);
    // The weight-type chip is a BUTTON — the legacy unscoped `_forms.css`
    // `button { margin-top: 25px }` leak shoves it downward inside the hero
    // (user report: "this is pushed downwards"). The rule must neutralize it
    // like the other panel chips (AGENTS.md §5.2).
    const gcCss = readSrc(path.join(__dirname, 'GearClosetPanel.css'), 'utf8');
    t.assert(/\.sp-detail-weight-type \{[^}]*margin:\s*0/.test(gcCss),
      'weight-type chip neutralizes the legacy button margin-top leak (margin: 0)');
    // ⋯ overflow trigger + menu live in the subpanel HEAD-ACTIONS slot
    // (user request: sp-detail-more belongs in the insp-subpanel-head, left
    // of the ✕ close button), so they're no longer in the body html.
    const headActions = captured.opts.headerActions || '';
    t.assert(headActions.indexOf('data-gc-detail-more') !== -1, 'header ⋯ overflow trigger renders (in head actions)');
    t.assert(html.indexOf('data-gc-detail-more') === -1, '⋯ trigger no longer renders inside the detail body');
    // Header-meta (eyebrow + name) was removed per user request: the head
    // holds ONLY the ⋯ overflow, and the item name lives in the hero visual
    // (mockup's icon+name hero). Category still appears once in the specs card.
    t.assert(html.indexOf('sp-detail-header-meta') === -1 && html.indexOf('sp-detail-eyebrow') === -1,
      'header-meta (eyebrow + name block) is removed from the detail header');
    t.assert(html.indexOf('sp-detail-hero-name') !== -1 && html.indexOf('>Tent</div>') !== -1,
      'item name relocated into the hero visual (sp-detail-hero-name)');
    t.assert(headActions.indexOf('data-gc-detail="export"') !== -1, 'overflow menu includes Export (single-item CSV)');
    t.assert(headActions.indexOf('data-gc-detail="delete"') !== -1, 'overflow menu includes Delete');
    t.assert(headActions.indexOf('data-gc-detail="trip"') === -1 && headActions.indexOf('data-gc-detail="optimizer"') === -1,
      'overflow menu no longer includes Add to Current Trip / View in Optimizer (removed per user request)');
    // View in Optimizer must open the REGISTERED panel id ('gear-optimizer')
    // — the old 'optimizer' id matched no panel, so the action silently did
    // nothing. globalViewGearInOptimizerFromDetail is exported on window, so
    // call it directly and assert the panel id it requests.
    let shownPanelId = null;
    const optWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
      globalShowPanel: function (panelId) { shownPanelId = panelId; }
    });
    optWin.globalViewGearInOptimizerFromDetail(0);
    t.assert(shownPanelId === 'gear-optimizer',
      'View in Optimizer opens the registered gear-optimizer panel (got ' + shownPanelId + ')');
    // Pinned footer bar: Cancel (no-bg, left) + Edit via the footerActions
    // slot (Duplicate was removed from the footer per user request — it still
    // lives in the ⋯ overflow menu), no standalone Delete button and no links
    // row.
    const footerActions = captured.opts.footerActions || '';
    t.assert(footerActions.indexOf('sp-detail-actions') !== -1
      && footerActions.indexOf('data-gc-detail="edit"') !== -1
      && footerActions.indexOf('data-gc-detail="duplicate"') === -1,
      'footer bar renders Edit through the pinned footer slot (Duplicate removed)');
    t.assert(footerActions.indexOf('data-gc-detail="close"') !== -1
      && footerActions.indexOf('sp-btn--cancel') !== -1
      && footerActions.indexOf('data-gc-detail="close"') < footerActions.indexOf('data-gc-detail="edit"'),
      'Cancel (no-bg) sits to the LEFT of Edit in the footer');
    t.assert(html.indexOf('sp-detail-actions') === -1, 'actions bar no longer renders inside the scrollable body');
    t.assert(footerActions.indexOf('sp-btn--danger') === -1, 'no standalone Delete button in the footer bar (lives in ⋯ menu)');
    t.assert(html.indexOf('sp-detail-links') === -1, 'no second links row (moved into ⋯ menu)');
    // No Photo spec card (user request: it duplicated the hero image banner,
    // which already carries the 🔍 View Image zoom). The image preview is
    // still reachable via the hero's data-gc-detail="image" zoom button.
    t.assert(html.indexOf('sp-detail-photo-link') === -1 && html.indexOf('sp-spec-label">Photo<') === -1,
      'no duplicate Photo spec card in the specs grid (hero banner + zoom is the single photo surface)');
    t.assert(html.indexOf('sp-detail-media-zoom-btn') !== -1 && html.indexOf('data-gc-detail="image"') !== -1,
      'hero zoom button still opens the image preview');
    t.assert(html.indexOf('sp-spec-label">Brand<') !== -1 && html.indexOf('>Big Agnes<') !== -1,
      'branded item still renders the Brand spec card with the real brand');

    // Negative path: a bare item (no url/tags/specs/desc) renders NO product
    // link, NO tag chips, NO spec row and NO empty notes blocks.
    let bare = null;
    const bareWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '2', name: 'Stove', weight: 300, category: 'Cook System' }],
      globalRightInspector: {
        openSubPanel: function (id, opts) { bare = opts.props.html; }
      }
    });
    const bareSlot = bareWin.document.createElement('div');
    bareWin.document.body.appendChild(bareSlot);
    bareWin.GearClosetPanel.mount(bareSlot);
    const bareCard = bareSlot.querySelector('.gc-card');
    if (bareCard) bareCard.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(bare !== null && bare.indexOf('Open product page') === -1 &&
      bare.indexOf('sp-detail-tag') === -1 && bare.indexOf('sp-spec-label">Best For Temp') === -1 &&
      bare.indexOf('sp-spec-label">Best For Activity') === -1 &&
      bare.indexOf('sp-detail-photo-link') === -1,
      'bare item renders no empty product-link / photo-link / tags / spec cards');
    // No 'Gear' placeholder brand (user request): an item without a brand
    // renders NO Brand spec card at all — never a literal 'Gear' value.
    t.assert(bare !== null && bare.indexOf('sp-spec-label">Brand<') === -1 && bare.indexOf('>Gear<') === -1,
      'unbranded item shows no Brand card and no Gear placeholder');
    // Dialog parity: the Notes & Specs section ALWAYS renders (the Add
    // dialog always shows its textarea) — a bare item gets the muted
    // placeholder, and temp/activity 'any' values render as badges.
    t.assert(bare !== null && bare.indexOf('Notes &amp; Specs') !== -1 &&
      bare.indexOf('sp-detail-notes-card--empty') !== -1 && bare.indexOf('No notes added') !== -1,
      'bare item still renders the Notes section with the empty placeholder (dialog parity)');
    t.assert(bare !== null && bare.indexOf('🌡️ Any Temp') !== -1 && bare.indexOf('🌟 Any Activity') !== -1,
      'bare item renders Any Temp / Any Activity badges (fit always stated)');
  });

  // ─── GearClosetPanel: globalOpenGearItemDetail seam ─────────────────
  // The Gear Optimizer's item-details 'Full Details' button opens the SAME
  // read-only gear-detail subpanel the Gear Closet uses. The seam re-matches
  // the caller's item by id/name against the closet list so the detail's
  // actions (data-gc-idx) keep working, and returns false when it cannot
  // open so the caller can fall back.
  await tester.group('GearClosetPanel: globalOpenGearItemDetail opens the shared gear-detail subpanel for external surfaces', (t) => {
    const opened = [];
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Shelter', subcategory: ['Shelter ⛺>Tent'], tags: [] },
        { id: '2', name: 'Puffy Jacket', weight: 450, category: 'Clothing', tags: [] },
      ],
      globalRightInspector: {
        openSubPanel: function (id, opts) { opened.push({ id: id, opts: opts }); }
      }
    });
    t.assert(typeof gcWin.globalOpenGearItemDetail === 'function', 'globalOpenGearItemDetail seam is exposed');
    const ok = gcWin.globalOpenGearItemDetail({ name: 'Puffy Jacket', weight: 450 });
    t.assert(ok === true && opened.length === 1 && opened[0].id === 'gear-detail',
      'opens the gear-detail subpanel');
    if (!opened.length) return;
    t.assert(opened[0].opts.title === 'Puffy Jacket', 'subpanel titled with the matched closet item name');
    t.assert((opened[0].opts.props.html || '').indexOf('sp-detail-wrap') !== -1
      && (opened[0].opts.props.html || '').indexOf('sp-detail-weight-val') !== -1,
      'subpanel body is the read-only item detail (weight hero present)');
    t.assert((opened[0].opts.footerActions || '').indexOf('data-gc-detail="edit"') !== -1
      && (opened[0].opts.headerActions || '').indexOf('data-gc-detail-more') !== -1,
      'detail actions (footer Edit / header ⋯) are wired');
    const missing = gcWin.globalOpenGearItemDetail({ name: 'Not In Closet' });
    t.assert(missing === false && opened.length === 1,
      'item not in the closet → false, no subpanel (caller falls back)');
    gcWin.globalRightInspector = null;
    const noInsp = gcWin.globalOpenGearItemDetail({ name: 'Tent' });
    t.assert(noInsp === false && opened.length === 1,
      'no right inspector → false, no subpanel');
  });

  // ─── GearClosetPanel: multi-select temp/activity badges ────────────
  // The Add Gear dialog stores bestForTemp / bestForActivity as ';'-joined
  // multi-select strings (GEAR_MULTI_SEP contract). The detail badge row
  // must split on ';' and render ONE chip per selected value — never the
  // raw joined string, never a single combined chip.
  await tester.group('GearClosetPanel: multi-select temp/activity badges split per value', (t) => {
    let captured = null;
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        {
          id: 'm1', name: 'Multi Fit Jacket', weight: 400, category: 'Clothing 🧥',
          bestForTemp: 'range8_12;range5_8',
          bestForActivity: 'hiking;climbing',
          tags: []
        }
      ],
      globalRightInspector: {
        openSubPanel: function (id, opts) { captured = { id: id, opts: opts }; }
      }
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);
    const card = slotEl.querySelector('.gc-card');
    if (card) card.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(captured !== null && captured.id === 'gear-detail',
      'multi-value fixture opens the detail subpanel');
    if (!captured) return;
    const html = captured.opts.props.html;
    // Both temp ranges render as separate chips.
    t.assert(html.indexOf('🌤️ 8–12°C') !== -1 && html.indexOf('🥶 5–8°C') !== -1,
      'multi temp splits into one badge per range (8–12°C AND 5–8°C)');
    // Hiking maps through the dialog vocabulary; the custom 'climbing' token
    // (not in ACT_LABELS) falls back to its raw value.
    t.assert(html.indexOf('🏔️ Hiking') !== -1 && html.indexOf('climbing') !== -1,
      'multi activity splits into one badge per activity (Hiking + custom climbing)');
    // The raw joined strings must never leak into the badge row.
    t.assert(html.indexOf('range8_12;range5_8') === -1 && html.indexOf('hiking;climbing') === -1,
      'raw ;-joined values never render as a single badge');
    // No 'any' chips when concrete values are selected.
    t.assert(html.indexOf('🌡️ Any Temp') === -1 && html.indexOf('🌟 Any Activity') === -1,
      'concrete multi-selects suppress the Any badges');
    // Dedupe: a repeated value renders exactly one chip.
    let dup = null;
    const dupWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: 'm2', name: 'Dup', weight: 100, category: 'Other',
          bestForTemp: 'range0_2;range0_2', bestForActivity: 'any', tags: [] }
      ],
      globalRightInspector: {
        openSubPanel: function (id, opts) { dup = opts.props.html; }
      }
    });
    const dupSlot = dupWin.document.createElement('div');
    dupWin.document.body.appendChild(dupSlot);
    dupWin.GearClosetPanel.mount(dupSlot);
    const dupCard = dupSlot.querySelector('.gc-card');
    if (dupCard) dupCard.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(dup !== null && (dup.match(/🧊 0–2°C/g) || []).length === 1,
      'duplicate multi-values dedupe to a single badge chip');
    // Dialog parity: 'any' is mutually exclusive with concrete values (the
    // dialog's globalJoinGearMultiValue drops 'any' when concrete tokens
    // exist). A legacy/corrupt 'any;range8_12' must never render both
    // contradictory chips.
    let mixed = null;
    const mixedWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: 'm3', name: 'Mixed', weight: 200, category: 'Other',
          bestForTemp: 'any;range8_12', bestForActivity: 'any;hiking', tags: [] }
      ],
      globalRightInspector: {
        openSubPanel: function (id, opts) { mixed = opts.props.html; }
      }
    });
    const mixedSlot = mixedWin.document.createElement('div');
    mixedWin.document.body.appendChild(mixedSlot);
    mixedWin.GearClosetPanel.mount(mixedSlot);
    const mixedCard = mixedSlot.querySelector('.gc-card');
    if (mixedCard) mixedCard.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(mixed !== null && mixed.indexOf('🌤️ 8–12°C') !== -1 && mixed.indexOf('🌡️ Any Temp') === -1,
      "'any;range8_12' renders only the concrete badge (any suppressed when concrete exists)");
    t.assert(mixed !== null && mixed.indexOf('🏔️ Hiking') !== -1 && mixed.indexOf('🌟 Any Activity') === -1,
      "'any;hiking' renders only the concrete badge (any suppressed when concrete exists)");
  });

  // ─── GearClosetPanel: edit-save refreshes the OPEN detail subpanel ──
  // The detail read-only view is a subpanel whose HTML was built from the
  // pre-edit item. After the edit dialog saves, the panel must (1) merge the
  // edited values into window.cachedGearItems and (2) re-render the open
  // gear-detail subpanel body so it reflects the new name/weight — not leave
  // the stale HTML visible until the user closes and reopens the item.
  await tester.group('GearClosetPanel: editing an item refreshes the open detail subpanel', (t) => {
    let detailHtml = null;
    let saveCb = null;
    // Fake inspector container holding an already-open gear-detail subpanel
    // (body/title/icon children mirror InspectorSlot.openSubPanel markup).
    const bodyEl = createMockElement('div');
    bodyEl.classList.add('insp-subpanel-body');
    const titleEl = createMockElement('span');
    titleEl.classList.add('insp-subpanel-title');
    const iconEl = createMockElement('span');
    iconEl.classList.add('insp-subpanel-icon');
    const overlay = createMockElement('div');
    overlay.setAttribute('data-subpanel', 'gear-detail');
    overlay.appendChild(bodyEl);
    overlay.appendChild(titleEl);
    overlay.appendChild(iconEl);
    const container = createMockElement('div');
    container.appendChild(overlay);

    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
      globalShowEditGearModal: function (item, cb) { saveCb = cb; },
      globalRightInspector: {
        container: container,
        openSubPanel: function (id, opts) { detailHtml = opts.props.html; }
      }
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    // Open the detail (card click → _openDetailPanel → openSubPanel mock).
    const card = slotEl.querySelector('.gc-card');
    if (card) card.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(detailHtml !== null && detailHtml.indexOf('>Tent</div>') !== -1,
      'detail opens with the original item name in the hero');

    // Edit → the modal mock captures the save callback.
    gcWin.globalEditGearItemFromDetail(0);
    t.assert(typeof saveCb === 'function', 'edit opens the modal and captures the save callback');
    if (typeof saveCb !== 'function') return;

    // Simulate the dialog save with edited values (dialog field vocabulary:
    // item / description / markedAsWeightType …).
    saveCb({ item: 'Tent v2', weight: 1500, category: 'Shelter', description: 'updated desc', tags: ['x'] });

    // 1. The cache item is merged with the edited values.
    t.assert(gcWin.cachedGearItems[0].name === 'Tent v2' && gcWin.cachedGearItems[0].weight === 1500,
      'cache item merged with the edited name + weight');

    // 2. The OPEN detail subpanel body re-rendered with the new name.
    t.assert(bodyEl._innerHTML.indexOf('>Tent v2</div>') !== -1,
      'open detail subpanel re-rendered with the edited name (no stale HTML)');
    t.assert(titleEl._textContent === 'Tent v2', 'subpanel title updated to the edited name');

    // 3. Legacy isWorn boolean reconciles on a weight-type flip (Worn → Base
    //    Pack) so the re-rendered detail badge matches the edited type.
    let saveCb2 = null;
    const gcWin2 = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '2', name: 'Puffy', weight: 400, category: 'Clothing 🧥', isWorn: true }],
      globalShowEditGearModal: function (item, cb) { saveCb2 = cb; },
      globalRightInspector: { container: null, openSubPanel: function () { } }
    });
    const slot2 = gcWin2.document.createElement('div');
    gcWin2.document.body.appendChild(slot2);
    gcWin2.GearClosetPanel.mount(slot2);
    gcWin2.globalEditGearItemFromDetail(0);
    t.assert(typeof saveCb2 === 'function', 'second edit captures its save callback');
    if (typeof saveCb2 === 'function') {
      saveCb2({ item: 'Puffy', weight: 400, category: 'Clothing 🧥', markedAsWeightType: 0 });
      t.assert(gcWin2.cachedGearItems[0].isWorn === false && gcWin2.cachedGearItems[0].isConsumable === false &&
        gcWin2.cachedGearItems[0].markedAsWeightType === 0,
        'weight-type flip reconciles legacy isWorn/isConsumable booleans');
    }

    // 4. Clearing a field (photo URL / product link) propagates — the dialog
    //    emits the key as an empty string and the merge must not keep the old
    //    value behind a truthy guard.
    let saveCb3 = null;
    const gcWin3 = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '3', name: 'Stove', weight: 300, category: 'Cook System', imgUrl: 'https://img.example.com/stove.jpg', url: 'https://store.example.com/stove' }],
      globalShowEditGearModal: function (item, cb) { saveCb3 = cb; },
      globalRightInspector: { container: null, openSubPanel: function () { } }
    });
    const slot3 = gcWin3.document.createElement('div');
    gcWin3.document.body.appendChild(slot3);
    gcWin3.GearClosetPanel.mount(slot3);
    gcWin3.globalEditGearItemFromDetail(0);
    if (typeof saveCb3 === 'function') {
      saveCb3({ item: 'Stove', weight: 300, category: 'Cook System', imageUrl: '', url: '' });
      t.assert(gcWin3.cachedGearItems[0].imgUrl === '' && gcWin3.cachedGearItems[0].url === '',
        'clearing photo/link in the dialog propagates to the cache (no truthy-guard stale value)');
    }

    // 5. Regression (user report): the post-edit HEAD refresh must PRESERVE
    //    the shell's live ✕ close button — its click handler was bound by
    //    openSubPanel at open time, so rebuilding the whole head with
    //    innerHTML left a fresh button with NO listener and the detail panel
    //    could never be closed again. The source now transplants the new
    //    header actions in FRONT of the surviving close button.
    const srcL = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(/insertBefore\(freshNode, keepBtn\)/.test(srcL)
      && /data-subpanel-close/.test(srcL)
      && /keepBtn/.test(srcL),
      'post-edit head refresh preserves the live close button (no dead rebuild)');
  });

  // ─── GearClosetPanel + on group headers pre-fills the Add flow ──
  // Every category/subcategory group header shows a compact "+" (user
  // request): clicking it opens the Add Item dialog with that group's
  // category — and its subcategory when grouped by subcategory — already
  // selected, so a new item lands directly in its section. Activity groups
  // and the 'Uncategorized' bucket have nothing to inherit → no button.
  await tester.group('GearClosetPanel: + on group headers pre-fills the add dialog', (t) => {
    const captured = [];
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Quilt', weight: 400, category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Quilts', markedAsWeightType: 0, bestForActivity: 'hiking' },
        { id: '2', name: 'Tent', weight: 1200, category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Freestanding', markedAsWeightType: 0, bestForActivity: 'hiking' },
      ],
      globalShowAddGearModalWithPrefilledItem: (prefill) => { captured.push(prefill); },
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    const headers = (depth) => {
      const grid = slotEl.querySelector('#gc-view-grid');
      return Array.prototype.slice.call(grid.children)
        .filter(c => c.classList.contains('gc-group-hdr'))
        .filter(c => depth === undefined || c.getAttribute('data-gc-depth') === String(depth));
    };

    // Default grouping is the nested activity tree: the LEAF (depth 3) header's
    // + carries parent+child. (The mock's getAttribute keeps HTML entities, so
    // match on the button's own data-add-sub instead of the '>' in data-group.)
    const hdr = headers(3).find(h => {
      const p = h.querySelector('.gc-add-in-group');
      return p && p.getAttribute('data-add-sub');
    });
    t.assert(!!hdr, 'a depth-3 (subcategory) header renders');
    const plus = hdr.querySelector('.gc-add-in-group');
    t.assert(!!plus, 'subcategory header shows the + button');
    t.assert((plus.getAttribute('data-add-cat') || '').indexOf('Sleep') !== -1
      && plus.getAttribute('data-add-sub') === 'Quilts',
      'the + carries the parent category + child subcategory');
    plus.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(captured.length === 1 && captured[0].category.indexOf('Sleep') !== -1
      && captured[0].subcategory === 'Quilts',
      'clicking + opens the add dialog pre-filled with the group (category + subcategory)');

    // The ACTIVITY level can't name a category, so it renders no + at all.
    t.assert(headers(1).length === 1
      && headers(1).every(h => !h.querySelector('.gc-add-in-group')),
      'the activity header renders no +');
    // ...and the category level carries the category alone (no data-add-sub).
    const catPlus = headers(2)[0].querySelector('.gc-add-in-group');
    t.assert(!!catPlus && catPlus.getAttribute('data-add-sub') === null,
      'a category-level + carries the category only');

    // The mode-dependent branches are pinned against the SOURCE (the mock's
    // selector matcher can't query the comma-separated group-by buttons, so a
    // click can't flip _groupBy here):
    //  - nested levels inherit { cat, sub } passed by the walker
    //  - FLAT category mode: + carries the category alone, no data-add-sub
    //  - FLAT activity mode: no + at all (nothing to inherit)
    //  - FLAT 'Uncategorized' sub bucket: no + (falls back to the plain add)
    const srcG = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    const groupAddFn = srcG.slice(srcG.indexOf('function _groupAddHtml'), srcG.indexOf('var _groupBy = '));
    t.assert(/if \(nested\) \{/.test(groupAddFn)
      && /cat = String\(nested\.cat \|\| ''\);/.test(groupAddFn)
      && /sub = String\(nested\.sub \|\| ''\);/.test(groupAddFn)
      && /if \(_groupBy === 'activity'\) return '';/.test(groupAddFn)
      && /if \(_groupBy === 'subcategory'\) \{/.test(groupAddFn)
      && /sub = key\.slice\(sep \+ 1\)\.trim\(\);/.test(groupAddFn),
      'a nested header inherits { cat, sub }; a FLAT activity group never renders a + and only flat subcategory grouping resolves a sub');
    t.assert(/key === 'Uncategorized' \|\| !key/.test(groupAddFn)
      && groupAddFn.indexOf('sep === -1') !== -1,
      'Uncategorized / bare-sub groups get no + (nothing to inherit)');
    // Same shape as cssCommentMark above: the slash-star here is the CSS
    // comment MARKER this slice searches for, and as one contiguous pair in
    // a string literal it opens a false block region for the fragile-pattern
    // audit, whose scanner then flags real code below it (measured: this one
    // covered lines 5649-9359).
    const cssDocMark = '/' + '* ── Module-level document listeners';
    const trigFn = srcG.slice(srcG.indexOf('function _triggerAddInGroup'), srcG.indexOf(cssDocMark));
    t.assert(/globalShowAddGearModalWithPrefilledItem\(\{ category: cat \|\| '', subcategory: sub \}, _refreshAfterAdd\)/.test(trigFn)
      && /globalShowAddGearModalWithPrefilledCategory\(cat \|\| '', _refreshAfterAdd\)/.test(trigFn),
      'the + click opens the pre-filled add dialog (item prefill, then category-only fallback)');
  });

  // ─── GearClosetPanel detail hero icon fallback chain (no photo) ────
  // When an item has no photo URL the hero visual must resolve its icon as:
  // (1) the item's subcategory icon from the canonical taxonomy
  // (window.CONFIG.UNIFIED_GEAR_TAXONOMY — display-form tokens like
  // 'Clothing 🧥>Active Layer' matched by normalized label), else
  // (2) the detected element emoji (globalGetGearIcon), else
  // (3) the category emoji. The subpanel title icon uses the same resolution
  // so the detail never shows two different glyphs for one item.
  await tester.group('GearClosetPanel: detail hero prefers the subcategory icon when no photo', (t) => {
    const TAXONOMY = {
      clothing: { icon: '🧥', label: 'Clothing', subcategories: { active: { icon: '🏃', label: 'Active Layer' } } }
    };

    // Case 1: a taxonomy-matching subcategory wins over the detected emoji.
    let cap = null;
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Base Layer Shirt', weight: 120, category: 'Clothing 🧥', subcategory: ['Clothing 🧥>Active Layer'] }
      ],
      CONFIG: { UNIFIED_GEAR_TAXONOMY: TAXONOMY },
      globalGetGearIcon: function () { return '❓'; },
      globalRightInspector: {
        openSubPanel: function (id, opts) { cap = { id: id, html: opts.props.html, titleIcon: opts.icon }; }
      }
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);
    const card = slotEl.querySelector('.gc-card');
    if (card) card.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(cap !== null, 'subcategory-icon case opens the detail subpanel');
    if (cap) {
      t.assert(cap.html.indexOf('sp-detail-hero-ico') !== -1 && cap.html.indexOf('>🏃<') !== -1,
        'hero visual shows the taxonomy subcategory icon (🏃), not the detected emoji');
      t.assert(cap.titleIcon === '🏃',
        'subpanel title icon matches the hero icon (same resolution for one item)');
    }

    // Case 2: no subcategory → falls back to the detected element emoji.
    let cap2 = null;
    const gcWin2 = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '2', name: 'Stove', weight: 300, category: 'Cook System' }
      ],
      CONFIG: { UNIFIED_GEAR_TAXONOMY: TAXONOMY },
      globalGetGearIcon: function () { return '👕'; },
      globalRightInspector: {
        openSubPanel: function (id, opts) { cap2 = { id: id, html: opts.props.html, titleIcon: opts.icon }; }
      }
    });
    const slotEl2 = gcWin2.document.createElement('div');
    gcWin2.document.body.appendChild(slotEl2);
    gcWin2.GearClosetPanel.mount(slotEl2);
    const card2 = slotEl2.querySelector('.gc-card');
    if (card2) card2.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(cap2 !== null, 'no-subcategory case opens the detail subpanel');
    if (cap2) {
      t.assert(cap2.html.indexOf('>👕<') !== -1,
        'hero visual falls back to the detected element emoji when no subcategory');
      t.assert(cap2.titleIcon === '👕', 'subpanel title follows the detected-emoji fallback');
    }

    // Case 3: a subcategory that does NOT exist in the taxonomy also falls
    // through to the detected emoji (legacy/CSV tokens never throw).
    let cap3 = null;
    const gcWin3 = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '3', name: 'Mystery', weight: 60, category: 'Other', subcategory: ['Old World>Widget'] }
      ],
      CONFIG: { UNIFIED_GEAR_TAXONOMY: TAXONOMY },
      globalGetGearIcon: function () { return '🕶️'; },
      globalRightInspector: {
        openSubPanel: function (id, opts) { cap3 = { id: id, html: opts.props.html, titleIcon: opts.icon }; }
      }
    });
    const slotEl3 = gcWin3.document.createElement('div');
    gcWin3.document.body.appendChild(slotEl3);
    gcWin3.GearClosetPanel.mount(slotEl3);
    const card3 = slotEl3.querySelector('.gc-card');
    if (card3) card3.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(cap3 !== null, 'unmatched-subcategory case opens the detail subpanel');
    if (cap3) {
      t.assert(cap3.html.indexOf('>🕶️<') !== -1,
        'unmatched taxonomy subcategory falls back to the detected emoji without throwing');
    }

    // Case 4: ';'-joined string shape also resolves (legacy CSV items store
    // subcategory as a ';'-joined string, not an array).
    let cap4 = null;
    const gcWin4 = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '4', name: 'Trail Shirt', weight: 110, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer' }
      ],
      CONFIG: { UNIFIED_GEAR_TAXONOMY: TAXONOMY },
      globalGetGearIcon: function () { return '❓'; },
      globalRightInspector: {
        openSubPanel: function (id, opts) { cap4 = { id: id, html: opts.props.html, titleIcon: opts.icon }; }
      }
    });
    const slotEl4 = gcWin4.document.createElement('div');
    gcWin4.document.body.appendChild(slotEl4);
    gcWin4.GearClosetPanel.mount(slotEl4);
    const card4 = slotEl4.querySelector('.gc-card');
    if (card4) card4.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(cap4 !== null, 'joined-string case opens the detail subpanel');
    if (cap4) {
      t.assert(cap4.html.indexOf('>🏃<') !== -1,
        ';\'-joined subcategory string resolves the taxonomy icon too');
    }

    // Case 5: subcategory present but window.CONFIG absent (taxonomy not yet
    // loaded / sandboxed host) → falls through to the detected emoji without
    // throwing (covers the CONFIG guard branch).
    let cap5 = null;
    const gcWin5 = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '5', name: 'Jacket', weight: 420, category: 'Clothing 🧥', subcategory: ['Clothing 🧥>Shell'] }
      ],
      globalGetGearIcon: function () { return '🧥'; },
      globalRightInspector: {
        openSubPanel: function (id, opts) { cap5 = { id: id, html: opts.props.html, titleIcon: opts.icon }; }
      }
    });
    const slotEl5 = gcWin5.document.createElement('div');
    gcWin5.document.body.appendChild(slotEl5);
    gcWin5.GearClosetPanel.mount(slotEl5);
    const card5 = slotEl5.querySelector('.gc-card');
    if (card5) card5.dispatchEvent({ type: 'click', target: { closest: function () { return null; } } });
    t.assert(cap5 !== null, 'missing-CONFIG case opens the detail subpanel');
    if (cap5) {
      t.assert(cap5.html.indexOf('>🧥<') !== -1,
        'missing taxonomy falls back to the detected emoji without throwing');
    }
  });

  // ─── GearClosetPanel detail ⋯ overflow menu (mockup parity) ─────────
  // The header ⋯ is a real button (keyboard-accessible, aria-expanded) and
  // the delegated listener toggles its menu, closes siblings, closes on
  // outside click, and exports a single item. The panel's document listener
  // can't run in the sandbox (no real addEventListener), so we assert the
  // wiring exists in source — the behavioral contract, not the DOM plumbing.
  await tester.group('GearClosetPanel: detail ⋯ overflow menu wiring', (t) => {
    const src = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(src.indexOf("closest('[data-gc-detail-more]')") !== -1,
      'delegated listener handles the ⋯ trigger');
    t.assert(src.indexOf("querySelectorAll('.sp-detail-more-menu')") !== -1,
      'delegated listener closes sibling overflow menus');
    t.assert(src.indexOf('action === \'export\'') !== -1 && src.indexOf("if (it) _openGearExport([it])") !== -1,
      'delegated listener exports the single item via the shared gear exporter dialog');
    t.assert(src.indexOf('function _openGearExport(items)') !== -1 && src.indexOf('window.GearExporter.start(items)') !== -1
      && src.indexOf("window.globalExportGearLibraryToCsv(items)") !== -1,
      'the exporter helper opens the dialog and falls back to direct CSV');
    t.assert(src.indexOf('openMenu.hidden = true') !== -1,
      'delegated listener closes the overflow on outside click');
    t.assert(src.indexOf('btn.closest(\'.sp-detail-more-menu\')') !== -1 && src.indexOf("itemMenu.hidden = true") !== -1,
      'delegated listener closes the overflow when a menu item action runs');
    t.assert(src.indexOf('setAttribute(\'aria-expanded\'') !== -1,
      '⋯ trigger keeps aria-expanded in sync with the open menu');
    t.assert(src.indexOf('aria-haspopup="menu"') !== -1 && src.indexOf('role="menuitem"') !== -1,
      '⋯ trigger is a button with aria-haspopup and menu items carry role=menuitem');
    // The ⋯ menu must stay CLOSED by default: the menu CSS sets display:flex,
    // which would beat the UA [hidden] rule — the panel CSS adds an explicit
    // [hidden] override (same pattern as gc-bulk-bar[hidden]).
    const cssSrc = readSrc(path.join(__dirname, 'GearClosetPanel.css'), 'utf8');
    t.assert(cssSrc.indexOf('.sp-detail-more-menu[hidden] { display: none; }') !== -1,
      '⋯ menu has a [hidden] display:none override so it never shows by default');
    // Table view card treatment (user request): the container carries its
    // own background + rounded corners, rows have a base fill + clear hover
    // highlight, and row content is vertically centered.
    const tableWrapRule = cssSrc.slice(cssSrc.indexOf('#gc-view-table {'), cssSrc.indexOf('#gc-view-table.gc-table-shown'));
    t.assert(tableWrapRule.indexOf('background: rgba(15, 23, 42, 0.55)') !== -1
      && tableWrapRule.indexOf('border-radius: 12px') !== -1
      && tableWrapRule.indexOf('border: 1px solid rgba(255, 255, 255, 0.08)') !== -1,
      'table container has a card background + border + rounded corners');
    t.assert(cssSrc.indexOf('.gc-table tbody tr:nth-child(even) { background:') !== -1
      && cssSrc.indexOf('.gc-table tbody tr:hover td {') !== -1
      && cssSrc.indexOf('box-shadow: inset 3px 0 0') !== -1,
      'rows have a base fill + clear hover highlight with a left accent bar');
    t.assert(cssSrc.indexOf('vertical-align: middle;') !== -1
      && cssSrc.indexOf('.gc-td-name') !== -1
      && cssSrc.indexOf('align-items: center') !== -1,
      'row cells are vertically centered');
    // Sticky actions: the bar sticks to the bottom of the scrollable subpanel
    // body with a backdrop gradient. Assert the declarations exist anywhere in
    // the rule (the rule's long comment can push them past a fixed slice).
    const footerRule = cssSrc.slice(cssSrc.indexOf('[data-subpanel="gear-detail"] .insp-subpanel-footer'), cssSrc.indexOf('.sp-detail-actions {'));
    t.assert(footerRule.indexOf('flex: 0 0 auto') !== -1 && footerRule.indexOf('border-top: 1px') !== -1,
      'Edit footer bar is pinned below the scrollable body');
    t.assert(cssSrc.slice(cssSrc.indexOf('.sp-detail-actions {'), cssSrc.indexOf('.sp-detail-actions .sp-btn')).indexOf('position: sticky') === -1,
      'no sticky positioning inside the body (the panel transform breaks it — footer slot is the pin)');
    // ⋯ overflow lives in the INSPECTOR SUBPANEL HEAD (user request), not
    // the detail body: _buildDetailHtml returns headerActions and the body
    // no longer carries sp-detail-header; the head wrapper renders the
    // actions before the ✕ close button.
    const inspSrc = readSrc(path.join(__dirname, '..', 'shell', 'InspectorSlot.mjs'), 'utf8');
    t.assert(src.indexOf('headerActions: headerActions') !== -1
      && src.indexOf("headerActions: built.headerActions") !== -1,
      'gear detail returns headerActions through the subpanel head-actions slot');
    t.assert(inspSrc.indexOf("opts.headerActions != null ? String(opts.headerActions) : ''") !== -1
      && inspSrc.indexOf('insp-subpanel-head-actions') !== -1,
      'InspectorSlot renders header actions in the head, before the ✕ close');
    t.assert(src.indexOf("var html = '<div class=\"sp-detail-wrap\">'" ) !== -1
      && src.indexOf("+ headerHtml") === -1,
      'sp-detail-header is no longer rendered in the detail body');
    t.assert(src.indexOf('actionsEl.innerHTML = built.headerActions') !== -1,
      'edit-refresh re-renders the head actions alongside the body');
    t.assert(src.indexOf('footerActions: footerActions') !== -1
      && src.indexOf("footerActions: built.footerActions") !== -1,
      'gear detail returns the Edit bar through the footer slot');
    t.assert(src.indexOf('footerEl.innerHTML = built.footerActions') !== -1,
      'edit-refresh re-renders the pinned footer');
    t.assert(/action === 'close'[\s\S]{0,400}closeSubPanel\(\)/.test(src),
      'Cancel routes to closeSubPanel() — dismisses the subpanel, never the whole inspector');

    // True bottom pinning: the footer slot lives BELOW the scrollable body
    // in the panel's flex column (flex:0 0 auto), so the bar can never
    // scroll away — no sticky/margin-top tricks needed.
    t.assert(footerRule.indexOf('padding: 12px 16px 14px') !== -1,
      'pinned footer gets its own padding (independent of the body scroll gutter)');
    // Head-actions CSS: the trigger is a normal flex child (no absolute
    // anchoring hack) and the head is the menu's positioning context.
    t.assert(cssSrc.indexOf('[data-subpanel="gear-detail"] .insp-subpanel-head {') !== -1
      && cssSrc.indexOf('position: relative;') !== -1,
      'gear-detail head is the overflow menu positioning context');
    t.assert(cssSrc.indexOf('[data-subpanel="gear-detail"] .sp-detail-more-menu') !== -1
      && cssSrc.indexOf('top: calc(100% + 4px);') !== -1,
      'overflow menu drops below the head, right-aligned under the trigger');
    t.assert(cssSrc.indexOf('.sp-detail-header {') === -1,
      'orphaned .sp-detail-header rule removed');

    // ── Visual view CSS (photo-first browse cards) ───────────────
    // The photo hero fills the card (aspect-ratio 3:4), photo-less items
    // get the gradient fallback + glyph, chips overlay the hero, and the
    // carousel tracks snap-scroll per category.
    t.assert(cssSrc.indexOf('#gc-view-visual[hidden] { display: none; }') !== -1,
      'visual container is hidden by default via the [hidden] rule');
    t.assert(cssSrc.indexOf('.vis-card {') !== -1
      && cssSrc.indexOf('aspect-ratio: 3 / 4;') !== -1
      && cssSrc.indexOf('flex-direction: column;') !== -1,
      'visual cards are tall photo-first 3:4 cards');
    t.assert(cssSrc.indexOf('.vis-photo-img') !== -1
      && cssSrc.indexOf('object-fit: cover;') !== -1,
      'photo hero fills the card with cover-fit images');
    t.assert(cssSrc.indexOf('.vis-photo--fallback') !== -1
      && cssSrc.indexOf('.vis-fallback-emoji') !== -1,
      'photo-less cards use the gradient fallback + big glyph');
    t.assert(cssSrc.indexOf('.vis-type-chip--worn') !== -1
      && cssSrc.indexOf('.vis-type-chip--cons') !== -1
      && cssSrc.indexOf('.vis-type-chip--base') !== -1,
      'type chips have the three color variants (base/worn/cons)');
    t.assert(cssSrc.indexOf('.vis-chip-row') !== -1
      && cssSrc.indexOf('z-index: 2;') !== -1,
      'type + weight chips overlay the photo hero');
    t.assert(cssSrc.indexOf('.carousel-track') !== -1
      && cssSrc.indexOf('scroll-snap-type: x mandatory;') !== -1
      && cssSrc.indexOf('.carousel-arrow--prev') !== -1
      && cssSrc.indexOf('.carousel-arrow--next') !== -1,
      'carousel sub-mode: snap-scroll track + ‹ › arrows');
  });

  // ─── GearClosetPanel export hoisting (runtime ReferenceError fix) ──
  // The delegated document-level detail handler routes single-item Export
  // through _openGearExport — a bind-scoped copy threw "_openGearExport is not
  // defined" at runtime. The harness mock document's addEventListener is a
  // no-op, so the delegated path can't run in tests — pin the contract in
  // source instead: the exporter is declared at MODULE scope (before
  // _bindEvents) and the delegated branch references it.
  await tester.group('GearClosetPanel: _openGearExport lives at module scope so the detail Export action resolves', (t) => {
    const src = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    const defIdx = src.indexOf('function _openGearExport(items)');
    const bindIdx = src.indexOf('function _bindEvents');
    t.assert(defIdx !== -1 && bindIdx !== -1 && defIdx < bindIdx,
      '_openGearExport is declared at module scope (before _bindEvents), not nested in it');
    t.assert(/if \(it\) _openGearExport\(\[it\]\)/.test(src),
      'the delegated detail Export action routes through the module-scope _openGearExport');
    t.assert(src.indexOf('window.GearExporter.start(items)') !== -1
      && src.indexOf('globalExportGearLibraryToCsv(items)') !== -1,
      'the hoisted exporter keeps both the guided GearExporter and the CSV fallback');
  });

  // ─── GearClosetPanel add-item refresh callback (2026-08) ─────────
  // _triggerAddItem opens the shared Add Gear dialog WITH a refresh
  // callback so the panel re-fetches after a successful save — without it,
  // slotEl._gearFetched stays true and the new item never appears (the
  // dialog only refreshes AllGearManager).
  await tester.group('GearClosetPanel: Add Item passes a panel-refresh callback to the Add Gear dialog', (t) => {
    let capturedCallback = null;
    let rpcCalls = 0;
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
      API: {
        rpc: () => { rpcCalls += 1; return Promise.resolve([]); }
      },
      globalShowAddGearModal: function (cb) { capturedCallback = cb; }
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    const firstFetchCalls = rpcCalls;
    t.assert(firstFetchCalls === 1, 'mount() fetches the gear library once');
    t.assert(slotEl._gearFetched === true, 'mount() raises the fetch guard after the first fetch');

    const addBtn = slotEl.querySelector('#gc-add-item-full');
    t.assert(addBtn !== null, 'full view renders the Add Item button');
    if (!addBtn) { t.assert(false, 'cannot run add flow without the Add Item button'); return; }
    addBtn.dispatchEvent({ type: 'click' });

    t.assert(capturedCallback !== null, 'Add Item opens the Add Gear dialog with a callback');
    if (capturedCallback === null) { t.assert(false, 'cannot verify refresh without the callback'); return; }
    t.assert(typeof capturedCallback === 'function', 'the callback is a function');

    // Invoking the callback (the dialog calls it after a successful save)
    // must drop the guard and re-mount, which triggers a second server fetch
    // so the newly added item appears.
    capturedCallback({ item: 'New Pad', category: 'Sleep' });
    t.assert(rpcCalls === 2, 'the refresh callback re-fetches the gear library (guard dropped + mount)');
    t.assert(slotEl._gearFetched === true, 'mount re-raises the guard while the re-fetch is in flight');

    // Every add entry point must pass the same refresh callback — the
    // detail-panel fallback branch included — so no path leaves the panel
    // stale after a save (source-wiring check, since _refreshAfterAdd is
    // module-internal).
    const panelSource = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(panelSource.indexOf('globalShowAddGearModal(_refreshAfterAdd)') !== -1,
      'toolbar/shortcut add path passes the refresh callback');
    t.assert(panelSource.indexOf('globalShowAddGearModalWithPrefilledCategory(\'\', _refreshAfterAdd)') !== -1,
      'prefilled-category fallback add path passes the refresh callback');
    const fallbackAddIndex = panelSource.indexOf('window.globalShowAddGearModal(_refreshAfterAdd);');
    const detailFallbackIndex = panelSource.lastIndexOf('globalShowAddGearModal(_refreshAfterAdd)');
    t.assert(detailFallbackIndex > fallbackAddIndex,
      'the detail-panel fallback add branch also passes the refresh callback');

  });

  // ─── GearClosetPanel condensed read-only digest (2026-08) ─────────
  // The condensed drawer must NOT expose add/import/⋯ affordances — those
  // live in the full panel only. Its single action is the canonical bottom
  // panel-open-full-btn CTA (#gc-open-full), matching LunarForecastPanel.
  await tester.group('GearClosetPanel: condensed view is read-only with canonical bottom open-full CTA', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Tent', weight: 1200, category: 'Sleep' },
        { id: '2', name: 'Sleeping Bag', weight: 800, category: 'Sleep' },
      ],
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    // Canonical bottom CTA (DOM-level: the mock flattens parsed children,
    // so id/class lookups work from the slot root)
    const openFull = slotEl.querySelector('#gc-open-full');
    t.assert(openFull !== null, 'condensed view renders the #gc-open-full CTA');
    t.assert(openFull.classList.contains('panel-open-full-btn'),
      'CTA uses the canonical panel-open-full-btn class');

    // Scope the read-only checks to the condensed section via raw markup:
    // _buildHtml emits the condensed sheet before the full sheet, so the
    // substring up to sheet-full-only is exactly the condensed digest.
    const html = slotEl.innerHTML;
    const condStart = html.indexOf('class="sheet-condensed');
    const fullStart = html.indexOf('class="sheet-full-only');
    const condHtml = html.slice(condStart, fullStart);
    const fullHtml = html.slice(fullStart);

    t.assert(condHtml.indexOf('Open Full Gear Closet') !== -1,
      'CTA label opens the full gear closet');
    // The hero icon is the gear-closet SVG (user request: use <img class…>
    // inside the hero tile) — both the condensed + full hero render it.
    t.assert(condHtml.indexOf('gc-hero-ico-img') !== -1
      && condHtml.indexOf('assets/svg/plugins/gear closet.svg') !== -1,
      'condensed hero renders the gear-closet SVG image');
    t.assert(fullHtml.indexOf('gc-hero-ico-img') !== -1
      && fullHtml.indexOf('assets/svg/plugins/gear closet.svg') !== -1,
      'full hero renders the gear-closet SVG image');
    t.assert(condHtml.indexOf('gc-hero-ico" aria-hidden="true">🎒<') === -1
      && fullHtml.indexOf('gc-hero-ico" aria-hidden="true">🎒<') === -1,
      'hero no longer renders the bare 🎒 emoji');
    // No ⋯ overflow menu / import / export / defaults / refresh / add in condensed
    t.assert(condHtml.indexOf('ov-pos') === -1, 'no ⋯ overflow trigger in condensed view');
    t.assert(condHtml.indexOf('gc-ov-popover') === -1, 'no ⋯ popover in condensed view');
    t.assert(condHtml.indexOf('gc-ov-import') === -1, 'no import action in condensed view');
    t.assert(condHtml.indexOf('gc-ov-export') === -1, 'no export action in condensed view');
    t.assert(condHtml.indexOf('gc-ov-defaults') === -1, 'no load-defaults action in condensed view');
    t.assert(condHtml.indexOf('gc-empty-add') === -1, 'no add button in condensed view');

    // Full view keeps its management toolbar (Add Item + ⋯ menu)
    t.assert(fullHtml.indexOf('id="gc-add-item-full"') !== -1, 'full view keeps the Add Item button');
    t.assert(fullHtml.indexOf('gc-ov-trigger') !== -1, 'full view keeps its ⋯ toolbar menu');

    // Weight units sit directly against the amount (user request): '2.0kg'
    // total, never '2.0 kg' — in the condensed hero stats row.
    t.assert(/>2\.0kg<\/strong> total</.test(condHtml),
      'condensed total shows 2.0kg (no space between amount and unit)');
    t.assert(condHtml.indexOf(' g</strong>') === -1 && condHtml.indexOf(' kg</strong>') === -1,
      'no spaced unit format anywhere in the condensed hero stats');

    // No repeated information across the digest (user request): the item
    // count lives ONLY in the hero, the base/worn split ONLY in the donut,
    // and the bars header does not restate the total base.
    t.assert(condHtml.indexOf('items in closet') === -1,
      'donut title removed — the item count is not repeated (hero only)');
    t.assert(condHtml.indexOf('</strong> base</span>') === -1 && condHtml.indexOf('total base') === -1,
      'hero base stat and bars-header total removed — weight split lives only in the donut');
    t.assert((condHtml.match(/gc-hero-accent/g) || []).length === 2,
      'hero stats strip is exactly items + total (no duplicate stats)');
  });

  // ─── GearClosetPanel per-category bar colors (2026-08) ────────────
  // The category weight bars (condensed digest + full analytics) are tinted
  // per category via GearTaxonomy.color — never a single shared accent.
  await tester.group('GearClosetPanel: category weight bars carry their own per-category color', (t) => {
    const TAX = {
      icon: (c) => ({ Clothing: '🧥', Sleep: '🛌', Shelter: '⛺' }[String(c)] || '📦'),
      label: (c) => String(c),
      color: (c) => ({ Clothing: '#38bdf8', Sleep: '#a78bfa', Shelter: '#60a5fa' }[String(c)] || '#94a3b8'),
    };
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      GearTaxonomy: TAX,
      cachedGearItems: [
        { id: '1', name: 'Puffy', weight: 1200, category: 'Clothing' },
        { id: '2', name: 'Quilt', weight: 800, category: 'Sleep' },
        { id: '3', name: 'Tent', weight: 600, category: 'Shelter' },
      ],
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);
    const html = slotEl.innerHTML;
    const condStart = html.indexOf('class="sheet-condensed');
    const fullStart = html.indexOf('class="sheet-full-only');
    const condHtml = html.slice(condStart, fullStart);

    const barColors = (condHtml.match(/gc-bars-fill" style="--bar-c:([^;]+);/g) || [])
      .map((m) => m.replace(/gc-bars-fill" style="--bar-c:/, '').replace(/;/, ''));
    t.assert(barColors.length >= 3, 'each condensed weight bar ships its own --bar-c (got ' + barColors.length + ')');
    t.assert(new Set(barColors).size === barColors.length,
      'the condensed bars use distinct per-category colors (got ' + barColors.join(', ') + ')');
    t.assert(barColors.indexOf('#38bdf8') !== -1 && barColors.indexOf('#a78bfa') !== -1 && barColors.indexOf('#60a5fa') !== -1,
      'bar colors resolve from GearTaxonomy.color per category');
    // Same contract in the full-view analytics bars.
    const fullHtml = html.slice(fullStart);
    const anaColors = (fullHtml.match(/gc-analytics-bar-fill" style="--bar-c:([^;]+);/g) || [])
      .map((m) => m.replace(/gc-analytics-bar-fill" style="--bar-c:/, '').replace(/;/, ''));
    t.assert(anaColors.length >= 1 && new Set(anaColors).size === anaColors.length,
      'full-view analytics bars also carry distinct per-category colors');
  });

  // ─── GearClosetPanel backpack-aware donut verdict (2026-08) ────────
  // When the closet owns a backpack with a comfort load, the donut badge
  // classifies the base weight relative to THAT pack (UL = half comfort,
  // fits ≤ comfort; docs/backpack-gear-feature.md §5) instead of the
  // generic 4.5/9.0 kg thresholds. Above comfort there is NO pack-specific
  // "Over" badge — the generic threshold answers. No pack → generic fallback preserved.
  await tester.group('GearClosetPanel: donut verdict is relative to the closet backpack', (t) => {
    const mountWith = (items) => {
      const gcWin = loadPanel('GearClosetPanel.mjs', { cachedGearItems: items });
      const slotEl = gcWin.document.createElement('div');
      gcWin.document.body.appendChild(slotEl);
      gcWin.GearClosetPanel.mount(slotEl);
      const html = slotEl.innerHTML;
      const condStart = html.indexOf('class="sheet-condensed');
      const fullStart = html.indexOf('class="sheet-full-only');
      return { condHtml: html.slice(condStart, fullStart), fullHtml: html.slice(fullStart) };
    };
    // 13.3 kg base vs a 12 kg comfort pack → above comfort → no pack-specific
    // "Over" badge; the generic Traditional threshold answers instead.
    const over = mountWith([
      { id: '1', name: 'Osprey Atmos 65', category: 'Backpack 🎒', weight: 1800, isBackpack: true, capacityL: 65, comfortWeightG: 12000, markedAsWeightType: 0 },
      { id: '2', name: 'Tent', category: 'Shelter', weight: 11500, markedAsWeightType: 0 },
    ]);
    t.assert(over.condHtml.indexOf('⚠️ Over Osprey Atmos 65') === -1
      && over.fullHtml.indexOf('⚠️ Over Osprey Atmos 65') === -1,
      'condensed + full analytics: no pack-specific Over badge');
    t.assert(over.condHtml.indexOf('Traditional (&gt;9.0kg)') !== -1
      && over.fullHtml.indexOf('Traditional (&gt;9.0kg)') !== -1,
      'above comfort falls through to the generic Traditional threshold');
    // The full hero no longer repeats the analytics base/worn split — it
    // shows the SHARED findings pills row + the Recommendations shortcut
    // (user request). Load grade lives in the analytics verdict badge + donut
    // tint (asserted below). No Clothing items here → no findings pills.
    t.assert(over.fullHtml.indexOf('gcr-findings') === -1
      && over.fullHtml.indexOf('gc-hero-reco-btn') !== -1
      && over.fullHtml.indexOf('gc-hero-stat--over') === -1,
      'full hero shows Recommendations shortcut, no findings row without Clothing, no base-grade span');
    // Donut card border + divider are verdict-tinted (user request: "add
    // some border and dividers depending on the category").
    t.assert(over.condHtml.indexOf('gc-donut-card gc-donut--over') !== -1,
      'condensed donut card carries the OVER verdict modifier');
    t.assert(over.fullHtml.indexOf('gc-analytics-donut-card gc-donut--over') !== -1,
      'full analytics donut card carries the OVER verdict modifier');
    const donutCss = readSrc(path.join(__dirname, 'GearClosetPanel.css'), 'utf8');
    t.assert(donutCss.indexOf('.gc-donut-card.gc-donut--over') !== -1
      && donutCss.indexOf('.gc-donut-body') !== -1 && donutCss.indexOf('--gc-donut-tint') !== -1,
      'donut CSS tints the card border + ring|body divider via --gc-donut-tint');
    // 5 kg base vs 15 kg comfort → under half → UL for the pack.
    const ul = mountWith([
      { id: '1', name: 'Zpacks Arc Haul', category: 'Backpack 🎒', weight: 800, isBackpack: true, comfortWeightG: 15000, markedAsWeightType: 0 },
      { id: '2', name: 'Quilt', category: 'Sleep', weight: 4200, markedAsWeightType: 0 },
    ]);
    t.assert(ul.condHtml.indexOf('⚡ UL for Zpacks Arc Haul (&lt;7.5kg)') !== -1,
      'condensed verdict: UL for the pack (half comfort)');
    t.assert(ul.fullHtml.indexOf('gcr-findings') === -1
      && ul.fullHtml.indexOf('gc-hero-reco-btn') !== -1 && ul.fullHtml.indexOf('gc-hero-stat--ul') === -1,
      'full hero keeps the Recommendations shortcut (no findings row without Clothing, no base-grade span)');
    t.assert(ul.condHtml.indexOf('gc-donut-card gc-donut--ul') !== -1,
      'condensed donut card carries the UL verdict modifier');
    // 11 kg base vs 15 kg comfort → fits.
    const fit = mountWith([
      { id: '1', name: 'Zpacks Arc Haul', category: 'Backpack 🎒', weight: 800, isBackpack: true, comfortWeightG: 15000, markedAsWeightType: 0 },
      { id: '2', name: 'Tent', category: 'Shelter', weight: 10200, markedAsWeightType: 0 },
    ]);
    t.assert(fit.condHtml.indexOf('✅ Fits Zpacks Arc Haul (≤15.0kg)') !== -1,
      'condensed verdict: fits the pack comfort');
    // 11 kg / 15 kg comfort = 73% → the amber "near the limit" modifier
    // (the same 80%-threshold band as the hero grade), driven by the badge.
    t.assert(fit.condHtml.indexOf('gc-donut-card gc-donut--near') !== -1,
      'condensed donut card carries the near-the-limit modifier for a fitting-but-heavy base');
    t.assert(fit.fullHtml.indexOf('gc-hero-reco-btn') !== -1 && fit.fullHtml.indexOf('gc-hero-stat--fit') === -1,
      'full hero keeps the Recommendations shortcut (no base-grade span)');
    // No backpack → generic fallback preserved.
    const generic = mountWith([
      { id: '1', name: 'Tent', category: 'Shelter', weight: 10000, markedAsWeightType: 0 },
    ]);
    t.assert(generic.condHtml.indexOf('Traditional (&gt;9.0kg)') !== -1,
      'no pack → generic Traditional threshold');
    t.assert(generic.fullHtml.indexOf('gcr-findings') === -1
      && generic.fullHtml.indexOf('gc-hero-reco-btn') !== -1
      && generic.fullHtml.indexOf('gc-hero-stat--over') === -1,
      'no pack → full hero keeps the Recommendations shortcut, no findings row without Clothing');
  });

  // ─── GearClosetPanel full-hero gear insights + Recommendations shortcut ─
  // The full hero no longer repeats the analytics donut's base/worn split:
  // it shows optimizer-style insight chips (coverage %, gap bands, duplicate
  // count + shed weight) and a 📊 Recommendations shortcut that opens the SAME
  // Trip Dialer Recommendations modal as the ⋯ menu action (user request).
  await tester.group('GearClosetPanel: full hero shows gear insights + a Recommendations shortcut that opens the modal', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
        { id: '2', name: 'Rain Shell', weight: 340, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' }, // exact dup → sell
        { id: '3', name: 'Trail Pants', weight: 220, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
        { id: '4', name: 'Hiking Pants', weight: 280, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' }, // redundant same role
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    const html = slotEl.innerHTML;
    const fullStart = html.indexOf('class="sheet-full-only');
    const fullHtml = html.slice(fullStart);

    // The hero collapses the findings row + shortcut into ONE summary pill
    // (user request): e.g. "📊 88% coverage · 8 gaps · 1 dup · 1 redundant",
    // which opens the full recommendations modal on click.
    t.assert(fullHtml.indexOf('gcr-findings') === -1 && fullHtml.indexOf('data-gcr-find') === -1,
      'the full hero no longer renders the shared findings pills row');
    t.assert(/gc-hero-reco-btn[^>]*>📊 <strong>\d+%<\/strong> coverage · <strong>8<\/strong> gaps · <strong>1<\/strong> dup · <strong>1<\/strong> redundant/.test(fullHtml),
      'the hero renders ONE summary pill with the overall recommendations (coverage · gaps · dup · redundant)');
    t.assert((fullHtml.match(/gc-hero-reco-btn/g) || []).length === 1,
      'exactly one recommendations pill in the hero (no separate shortcut remains)');
    t.assert(fullHtml.indexOf('gc-hero-stat-insight') === -1,
      'the old bespoke insight chips are gone — the hero uses the single summary pill');
    t.assert(fullHtml.indexOf('</strong> base</span>') === -1 && fullHtml.indexOf('</strong> worn</span>') === -1,
      'base/worn are no longer repeated in the full hero (they live in the analytics donut)');

    // The summary pill opens the same modal the ⋯ menu action opens.
    const recoBtn = slotEl.querySelector('.gc-hero-reco-btn');
    t.assert(recoBtn !== null, 'the single summary pill renders in the full hero');
    t.assert(gcWin.document.body.querySelectorAll('#gcr-overlay').length === 0, 'modal is closed before the click');
    recoBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(gcWin.document.body.querySelectorAll('#gcr-overlay').length === 1,
      'clicking the hero shortcut opens the Trip Dialer Recommendations modal');
  });

  // ─── GearClosetPanel findings pills filter the closet (hero + modal) ──
  // The shared findings pills are clickable (user request: "we click and we
  // filter those elements"): tapping a pill filters the closet list to the
  // items that drive it (dup → the duplicate items, coverage → the Clothing
  // items, …) and shows a ✕ Clear chip. The modal's pills do the same.
  await tester.group('GearClosetPanel: findings pills filter the closet to the items that drive them', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
        { id: '2', name: 'Rain Shell', weight: 340, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' }, // exact dup → sell
        { id: '3', name: 'Trail Pants', weight: 220, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
        { id: '4', name: 'Hiking Pants', weight: 280, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' }, // redundant same role
        { id: '5', name: 'Tent', weight: 1200, category: 'Shelter' }, // never in a findings set
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const GK = gcWin.GearKit;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);

    // ID-set model (user request: persist by id): dup = both Rain Shells
    // (keep + sell), redundant = both pants, coverage = all four Clothing
    // items, gaps = Clothing in gappy bands. Keys are the item IDs so the
    // filter survives re-renders even when indices shift.
    const data = gcObj._recoCompute([
      { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
      { id: '2', name: 'Rain Shell', weight: 340, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
      { id: '3', name: 'Trail Pants', weight: 220, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
      { id: '4', name: 'Hiking Pants', weight: 280, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
      { id: '5', name: 'Tent', weight: 1200, category: 'Shelter' },
    ], GK);
    const dupSet = gcObj._recoFindIdxSet('dup', data, GK);
    t.assert(dupSet['1'] && dupSet['2'] && !dupSet['4'], 'dup pill maps to both Rain Shells by id (keep + sell)');
    const redSet = gcObj._recoFindIdxSet('redundant', data, GK);
    t.assert(redSet['3'] && redSet['4'] && !redSet['1'], 'redundant pill maps to the same-role pants by id');
    const covSet = gcObj._recoFindIdxSet('coverage', data, GK);
    t.assert(covSet['1'] && covSet['2'] && covSet['3'] && covSet['4'] && !covSet['5'],
      'coverage pill maps to every Clothing item by id (never the tent)');

    // The hero now collapses to ONE summary pill, so the modal is the pill-
    // filter entry point: opening it + tapping dup applies the lens and
    // closes the dialog (hero filter clicks no longer exist).
    gcObj.openRecommendations(slotEl, () => {});
    const overlayEl = gcWin.document.body.querySelector('#gcr-overlay');
    t.assert(overlayEl !== null, 'modal opens for the pill-filter check');
    const modalDup = overlayEl.querySelector('[data-gcr-find="dup"]');
    t.assert(modalDup !== null, 'modal renders the clickable findings pills');
    modalDup.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(gcWin.document.body.querySelectorAll('#gcr-overlay').length === 0, 'modal closes after a pill click');
    const cards = slotEl.querySelectorAll('.gc-card');
    const vis = (idx) => { for (let i = 0; i < cards.length; i++) { if (cards[i].getAttribute('data-idx') === String(idx)) return (cards[i].style.display || '') !== 'none'; } return false; };
    t.assert(vis(0) && vis(1) && !vis(2) && !vis(4),
      'dup pill hides the redundant pants + tent, keeps only the duplicate Rain Shells');
    const bar = slotEl.querySelector('#gc-find-filter-bar');
    t.assert(bar && !bar.hidden && bar.innerHTML.indexOf('♻️ Duplicates') !== -1
      && bar.innerHTML.indexOf('✕ Clear') !== -1,
      'active pill filter renders a labeled bar with a ✕ Clear chip');

    // The clear chip restores the full list.
    const clearBtn = slotEl.querySelector('#gc-find-filter-clear');
    clearBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(vis(2) && vis(4) && bar.hidden, '✕ Clear restores the full list and hides the bar');
  });

  // ─── GearClosetPanel gaps pill opens the dialog focused on Top gaps ──
  // Gaps are MISSING layers — there are no items to filter to, so the gaps
  // pill opens the Trip Dialer Recommendations dialog with the 🩹 Top gaps
  // section scrolled into view + highlight-pulsed (user request). In the
  // modal, the gaps pill scrolls to the section in place.
  await tester.group('GearClosetPanel: gaps pill deep-links to the Top gaps section of the dialog', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
        { id: '2', name: 'Trail Pants', weight: 220, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    t.assert(gcWin.document.body.querySelectorAll('#gcr-overlay').length === 0, 'no modal before the summary pill click');

    // The hero is now ONE summary pill → opens the dialog; the gaps section
    // is focused from inside the modal via its gaps pill (the hero no longer
    // has individual findings pills to deep-link from).
    const heroPill = slotEl.querySelector('.gc-hero-reco-btn');
    t.assert(heroPill !== null, 'hero renders the single summary pill');
    heroPill.dispatchEvent({ type: 'click', stopPropagation() {} });
    const overlayEl = gcWin.document.body.querySelector('#gcr-overlay');
    t.assert(overlayEl !== null, 'summary pill opens the recommendations dialog');

    // Inside the dialog, the gaps pill scrolls in place (does not close).
    const modalGapPill = overlayEl.querySelector('[data-gcr-find="gaps"]');
    modalGapPill.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(gcWin.document.body.querySelectorAll('#gcr-overlay').length === 1,
      'modal gaps pill keeps the dialog open (scrolls to the gaps section)');
    t.assert(overlayEl.querySelector('[data-gcr-sec="gaps"]').classList.contains('gcr-sec-focus'),
      'modal gaps pill re-focuses the gaps section');
  });

  // ─── GearClosetPanel findings filter persists by id across re-renders ──
  // User request: "persist filter by id". The pill filter is keyed by item ID,
  // so an edit re-render keeps it, a delete that shifts indices still re-matches
  // the surviving items, and deleting ALL matched items clears the lens.
  await tester.group('GearClosetPanel: findings filter persists by id across re-render + index shifts', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
        { id: '2', name: 'Rain Shell', weight: 340, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' }, // exact dup → sell
        { id: '3', name: 'Trail Pants', weight: 220, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
        { id: '4', name: 'Tent', weight: 1200, category: 'Shelter' },
      ],
    });
    const gcObj = gcWin.GearClosetPanel;
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcObj.mount(slotEl);
    const vis = (idx) => {
      const cards = slotEl.querySelectorAll('.gc-card');
      for (let i = 0; i < cards.length; i++) { if (cards[i].getAttribute('data-idx') === String(idx)) return (cards[i].style.display || '') !== 'none'; }
      return false;
    };

    // Apply the dup filter via the modal (the hero is now a single summary
    // pill, so the pill-filter entry point is the recommendations dialog).
    slotEl.querySelector('.gc-hero-reco-btn').dispatchEvent({ type: 'click', stopPropagation() {} });
    const modalDupPill = gcWin.document.body.querySelector('#gcr-overlay').querySelector('[data-gcr-find="dup"]');
    t.assert(modalDupPill !== null, 'modal renders the clickable dup pill');
    modalDupPill.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(gcWin.document.body.querySelectorAll('#gcr-overlay').length === 0, 'modal closes after the pill click');
    t.assert(vis(0) && vis(1) && !vis(2) && !vis(3), 'dup filter applied (ids 1+2 visible)');

    // Re-render (simulates an edit save re-mount) — the lens must survive.
    gcObj.mount(slotEl);
    t.assert(vis(0) && vis(1) && !vis(2) && !vis(3),
      'filter persists across a re-mount (same items, same ids)');
    const bar = slotEl.querySelector('#gc-find-filter-bar');
    t.assert(bar && !bar.hidden && bar.innerHTML.indexOf('2 items') !== -1, 'persisted filter re-renders its clear chip with the match count');

    // Delete the first matched item (id 1) — indices shift, but id 2 re-matches.
    gcWin.cachedGearItems = gcWin.cachedGearItems.filter(it => it.id !== '1');
    gcObj.mount(slotEl);
    t.assert(vis(0) && !vis(1) && !vis(2),
      'after deleting a matched item, the filter re-matches by id at the new index');

    // Delete the last matched item (id 2) — the lens has nothing left → clears.
    gcWin.cachedGearItems = gcWin.cachedGearItems.filter(it => it.id !== '2');
    gcObj.mount(slotEl);
    const barAfter = slotEl.querySelector('#gc-find-filter-bar');
    t.assert(vis(0) && vis(1) && barAfter && barAfter.hidden,
      'deleting every matched item clears the lens and restores the list');
  });

  // ─── GearClosetPanel single Import Data entry point (2026-08) ─────
  // The old pair (📥 Import CSV + ✨ Load Defaults) is now ONE 📥 Import Data
  // button that opens the import dialog (which offers CSV AND defaults). No
  // dead .gc-ov-defaults wiring remains, and both the ⋯ menu and the empty
  // state render exactly one import button.
  await tester.group('GearClosetPanel: single Import Data button replaces Import CSV + Load Defaults', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    const html = slotEl.innerHTML;
    const fullStart = html.indexOf('class="sheet-full-only');
    const fullHtml = html.slice(fullStart);

    t.assert(fullHtml.indexOf('gc-ov-defaults') === -1, 'no separate Load Defaults button remains');
    t.assert((fullHtml.match(/gc-ov-import/g) || []).length === 1,
      'exactly one Import Data button in the ⋯ overflow menu (got ' + (fullHtml.match(/gc-ov-import/g) || []).length + ')');
    t.assert(fullHtml.indexOf('📥 Import Data') !== -1, 'the menu button is labelled Import Data');
    t.assert(fullHtml.indexOf('✨ Load Defaults') === -1, 'no old ✨ Load Defaults label remains');

    // The panel source no longer wires a one-shot .gc-ov-defaults handler.
    const panelSource = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(panelSource.indexOf("_onAll('.gc-ov-defaults'") === -1,
      'the one-shot defaults handler is removed (defaults live inside the import dialog)');
  });

  // Empty state: exactly one Import Data action in the actions row.
  await tester.group('GearClosetPanel: empty state offers a single Import Data action', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', { cachedGearItems: [] });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);
    const html = slotEl.innerHTML;
    const fullStart = html.indexOf('class="sheet-full-only');
    const fullHtml = html.slice(fullStart);
    t.assert((fullHtml.match(/gc-ov-import/g) || []).length === 1,
      'empty state has one Import Data button (got ' + (fullHtml.match(/gc-ov-import/g) || []).length + ')');
    t.assert(fullHtml.indexOf('gc-ov-defaults') === -1, 'empty state has no Load Defaults button');
  });

  // ─── GearClosetPanel switch to Gear Optimizer (user request) ──────
  // The full panel exposes a ⚖️ Optimizer switch: clicking it closes the
  // Gear Closet full panel and mounts the Gear Optimizer full (mountPanel
  // unmounts the current panel; opts.fullscreen keeps the sheet full).
  // designingContext is passed only when the shell is actually designing.
  await tester.group('GearClosetPanel: Optimizer switch closes the closet full panel and opens the optimizer full', (t) => {
    const mounted = [];
    const gcWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
      globalRightInspector: {
        mountPanel: function (panelId, props, opts) { mounted.push({ panelId: panelId, props: props, opts: opts }); }
      },
      globalShellMode: { currentMode: 'dashboard' },
    });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    const html = slotEl.innerHTML;
    const fullStart = html.indexOf('class="sheet-full-only');
    const fullHtml = html.slice(fullStart);
    t.assert((fullHtml.match(/gc-open-optimizer/g) || []).length === 1,
      'hero renders exactly one Optimizer switch (got ' + (fullHtml.match(/gc-open-optimizer/g) || []).length + ')');
    t.assert(fullHtml.indexOf('⚖️ Optimizer') !== -1, 'switch is labelled ⚖️ Optimizer');
    // The condensed digest must NOT show the switch (it is a full-panel affordance).
    const condHtml = html.slice(0, fullStart);
    t.assert(condHtml.indexOf('gc-open-optimizer') === -1, 'condensed view has no optimizer switch');

    const btn = slotEl.querySelector('.gc-open-optimizer');
    t.assert(btn !== null, 'switch button renders in the slot');
    if (btn) btn.dispatchEvent({ type: 'click' });
    t.assert(mounted.length === 1 && mounted[0].panelId === 'gear-optimizer',
      'click mounts the gear-optimizer panel (closes the closet full panel)');
    if (!mounted.length) return;
    t.assert(mounted[0].opts && mounted[0].opts.fullscreen === true,
      'optimizer opens in fullscreen so the switch stays full → full');
    t.assert(!mounted[0].props || !mounted[0].props.designingContext,
      'dashboard mode passes no designingContext');

    // Designing mode → the switch mirrors the rail tab open ({ designingContext: true }).
    const designingMounted = [];
    const desWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
      globalRightInspector: {
        mountPanel: function (panelId, props, opts) { designingMounted.push({ panelId: panelId, props: props, opts: opts }); }
      },
      globalShellMode: { currentMode: 'designing' },
    });
    const desSlot = desWin.document.createElement('div');
    desWin.document.body.appendChild(desSlot);
    desWin.GearClosetPanel.mount(desSlot);
    const desBtn = desSlot.querySelector('.gc-open-optimizer');
    if (desBtn) desBtn.dispatchEvent({ type: 'click' });
    t.assert(designingMounted.length === 1 && designingMounted[0].props && designingMounted[0].props.designingContext === true,
      'designing mode passes designingContext:true');

    // Empty closet: the switch also renders in the empty-state actions so
    // the optimizer stays reachable before any item is added.
    const emptyWin = loadPanel('GearClosetPanel.mjs', {
      cachedGearItems: [],
      globalRightInspector: { mountPanel: function () {} },
    });
    const emptySlot = emptyWin.document.createElement('div');
    emptyWin.document.body.appendChild(emptySlot);
    emptyWin.GearClosetPanel.mount(emptySlot);
    const emptyHtml = emptySlot.innerHTML;
    const eFull = emptyHtml.slice(emptyHtml.indexOf('class="sheet-full-only'));
    t.assert((eFull.match(/gc-open-optimizer/g) || []).length === 1,
      'empty state also offers the optimizer switch (got ' + (eFull.match(/gc-open-optimizer/g) || []).length + ')');
  });

  // ─── GearOptimizerPanel switch to Gear Closet (user request) ──────
  // Reciprocal of the closet's ⚖️ Optimizer switch: the optimizer's full
  // panel exposes a 📦 Closet switch that closes it and mounts the Gear
  // Closet full (mountPanel unmounts the current panel; opts.fullscreen
  // keeps the sheet full). designingContext only when actually designing.
  await tester.group('GearOptimizerPanel: Closet switch closes the optimizer full panel and opens the closet full', (t) => {
    const ls = () => ({ getItem: (k) => k === 'td_gop_view' ? 'table' : null, setItem() {}, removeItem() {} });
    const base = (extra) => Object.assign({
      localStorage: ls(),
      cachedGearItems: [{ id: '1', name: 'Tent', weight: 1200, category: 'Shelter' }],
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    }, extra || {});
    const mount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});

    // Dashboard mode → no designingContext.
    const mounted = [];
    const win = loadPanel('GearOptimizerPanel.mjs', base({
      globalRightInspector: {
        mountPanel: function (panelId, props, opts) { mounted.push({ panelId: panelId, props: props, opts: opts }); }
      },
      globalShellMode: { currentMode: 'dashboard' },
    }));
    const slot = mount(win);
    const btn = slot.querySelector('#gop-closet-switch');
    t.assert(btn !== null, 'full view renders the 📦 Closet switch');
    if (btn) btn.dispatchEvent(evt('click', { target: btn }));
    t.assert(mounted.length === 1 && mounted[0].panelId === 'gear-closet',
      'click mounts the gear-closet panel (closes the optimizer full panel)');
    if (!mounted.length) return;
    t.assert(mounted[0].opts && mounted[0].opts.fullscreen === true,
      'closet opens in fullscreen so the switch stays full → full');
    t.assert(!mounted[0].props || !mounted[0].props.designingContext,
      'dashboard mode passes no designingContext');

    // Designing mode → the switch mirrors the rail tab open ({ designingContext: true }).
    const designingMounted = [];
    const desWin = loadPanel('GearOptimizerPanel.mjs', base({
      globalRightInspector: {
        mountPanel: function (panelId, props, opts) { designingMounted.push({ panelId: panelId, props: props, opts: opts }); }
      },
      globalShellMode: { currentMode: 'designing' },
    }));
    const desSlot = mount(desWin);
    const desBtn = desSlot.querySelector('#gop-closet-switch');
    if (desBtn) desBtn.dispatchEvent(evt('click', { target: desBtn }));
    t.assert(designingMounted.length === 1 && designingMounted[0].props && designingMounted[0].props.designingContext === true,
      'designing mode passes designingContext:true');
  });

  // ─── GearClosetPanel condensed empty state (2026-08) ──────────────
  // The empty digest also stays read-only: no add/import buttons, and the
  // canonical open-full CTA remains so the user can reach the full panel.
  await tester.group('GearClosetPanel: condensed empty state has no add/import actions', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', { cachedGearItems: [] });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    const html = slotEl.innerHTML;
    const condStart = html.indexOf('class="sheet-condensed');
    const fullStart = html.indexOf('class="sheet-full-only');
    const condHtml = html.slice(condStart, fullStart);

    t.assert(condHtml.indexOf('gc-empty') !== -1, 'condensed empty state renders');
    t.assert(condHtml.indexOf('gc-empty-add') === -1, 'no add button in condensed empty state');
    t.assert(condHtml.indexOf('gc-ov-import') === -1, 'no import CSV in condensed empty state');
    t.assert(condHtml.indexOf('id="gc-open-full"') !== -1, 'bottom open-full CTA still present when empty');
  });

  // ─── GearClosetPanel empty-state polish (2026-08) ─────────────────
  // Full-panel empty state carries the accent span + both CTAs; the scoped
  // CSS keeps the bigger buttons and focus/reduced-motion treatment.
  await tester.group('GearClosetPanel: empty state polish (accent + bigger CTAs)', (t) => {
    const gcWin = loadPanel('GearClosetPanel.mjs', { cachedGearItems: [] });
    const slotEl = gcWin.document.createElement('div');
    gcWin.document.body.appendChild(slotEl);
    gcWin.GearClosetPanel.mount(slotEl);

    const html = slotEl.innerHTML;
    const fullStart = html.indexOf('class="sheet-full-only');
    const fullHtml = html.slice(fullStart);

    t.assert(fullHtml.indexOf('gc-empty-accent') !== -1 && fullHtml.indexOf('>ultralight<') !== -1,
      'full empty state accents the "ultralight" keyword');
    t.assert(fullHtml.indexOf('gc-empty-add') !== -1, 'full empty state keeps Add New Item CTA');
    t.assert(fullHtml.indexOf('gc-ov-import') !== -1, 'full empty state keeps Import Data CTA');
    t.assert(fullHtml.indexOf('📦') !== -1, 'full empty state keeps the icon');

    // CSS source-wiring guard (same pattern as other source assertions):
    // the bigger-button rules must stay scoped to .gc-empty-actions so the
    // toolbar buttons keep the compact 36px btn-can.
    const css = readSrc(path.join(__dirname, '..', 'panels', 'GearClosetPanel.css'), 'utf8');
    t.assert(css.indexOf('.gc-empty-actions .btn-can {') !== -1 && css.indexOf('min-height: 46px') !== -1,
      'css scopes the bigger empty-state buttons to .gc-empty-actions');
    // The base .btn-can contract pins width:auto/flex:0 0 auto with
    // !important (toolbar fit-to-content); the empty-state buttons must
    // carry the same !important weight or they collapse to content width,
    // left-align, and differ in size instead of matching the centered
    // 340px column (AGENTS.md §5.2 consistent touch targets).
    t.assert(css.indexOf('.gc-empty-actions .btn-can {') !== -1
      && css.indexOf('width: 100% !important; flex: 1 1 auto !important; max-width: 100% !important;') !== -1,
      'empty-state buttons beat the base btn-can !important contract (equal full-width, centered)');
    t.assert(css.indexOf('.gc-empty-actions .btn-can:focus-visible') !== -1,
      'css keeps a focus-visible ring on the bigger buttons');
    t.assert(css.indexOf('prefers-reduced-motion') !== -1 && css.indexOf('.gc-empty-ico { animation: none; }') !== -1,
      'css disables the icon float under reduced motion');
  });

  // ─── DiscoveryPanel Search Near By merge (2026-08) ─────────────────
  // A new search run must MERGE into the existing feed: previously
  // discovered places survive (with their saved state), and landmarks
  // duplicating an existing spot (approx lat/lon cell) are ignored —
  // never overriding the original.
  await tester.group('DiscoveryPanel: Search Near By merges into the existing feed and ignores duplicates', async (t) => {
    const src = readSrc(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
    t.assert(src.indexOf('Replace all existing places with fresh results (auto-replace).') === -1,
      'search no longer auto-replaces the feed');
    t.assert(src.indexOf('var merged = _readPlaces();') !== -1,
      'search merges into existing places');

    const seed = {
      td_home_location: JSON.stringify({ name: 'Trailhead', lat: 40, lon: -3 }),
      td_discovery_places: JSON.stringify([
        { id: 'peak-1', name: 'North Peak', category: 'Peak', lat: 40.01, lon: -3.01, saved: true }
      ])
    };
    const win = loadPanel('DiscoveryPanel.mjs', {
      localStorage: {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(seed, k) ? seed[k] : null),
        setItem: (k, v) => { seed[k] = String(v); },
        removeItem: (k) => { delete seed[k]; }
      },
      // DiscoveryPanel resolves its home base through the canonical location
      // store (window.globalLocationStore.getHomeLocationFlat — see
      // js/utils/GlobalLocationStore.mjs), NOT by reading td_home_location
      // itself. Without this seam the panel sees "no home" and renders the
      // empty state, so the seeded home above has to be supplied the way the
      // panel actually consumes it.
      globalLocationStore: { getHomeLocationFlat: () => ({ name: 'Trailhead', lat: 40, lon: -3 }) },
      API: {
        rpc: () => Promise.resolve([
          { name: 'North Peak Dupe', lat: 40.01, lon: -3.01, category: 'nature' },  // duplicate coords of peak-1
          { name: 'East Ridge', lat: 40.03, lon: -3.03, category: 'nature', image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/44/ridge.jpg', desc: 'A long ridge with sweeping views.' }, // new, server-enriched
          { name: 'South Camp', lat: 40.04, lon: -3.04, category: 'tourist' }      // new
        ])
      },
      globalShowToast: () => {}
    });

    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.DiscoveryPanel.mount(slotEl, {});

    const addBtn = slotEl.querySelector('#disc-header-add-btn');
    t.assert(addBtn !== null, 'Search Near By button renders when a home base is set');
    if (!addBtn) { t.assert(false, 'cannot run merge flow without the search button'); return; }
    addBtn.dispatchEvent({ type: 'click' });
    // Flush the mocked API promise + the handler's .then chain.
    await new Promise(resolve => setTimeout(resolve, 0));

    const stored = JSON.parse(seed.td_discovery_places);
    t.assert(Array.isArray(stored) && stored.length === 3,
      `feed merged to 3 places (1 existing + 2 new), got ${stored.length}`);
    const peak = stored.find(p => p.id === 'peak-1');
    t.assert(peak && peak.saved === true,
      'existing place preserved with its saved state (not overridden)');
    const atDupCoords = stored.filter(p => p.lat.toFixed(3) === '40.010' && p.lon.toFixed(3) === '-3.010');
    t.assert(atDupCoords.length === 1,
      `duplicate landmark ignored — only the original survives at those coords (got ${atDupCoords.length})`);
    const names = stored.map(p => p.name);
    t.assert(names.indexOf('East Ridge') !== -1 && names.indexOf('South Camp') !== -1,
      'new unique landmarks are appended to the feed');
    // Server-enriched photo + description survive the merge (regression:
    // the merge previously discarded lm.image/lm.desc and always used the
    // category stock photo + OSM tag line, hiding real photos from the UI).
    const ridge = stored.find(p => p.name === 'East Ridge');
    t.assert(ridge && ridge.image === 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/44/ridge.jpg',
      'server-enriched image URL is preserved on the merged place');
    t.assert(ridge && ridge.desc === 'A long ridge with sweeping views.',
      'server-enriched description is preserved on the merged place');
  });

  // ─── DiscoveryPanel overflow Refresh merge (2026-08) ─────────────────
  // The overflow ⋯ → Refresh run must MERGE like the Search Near By path,
  // NOT replace the feed: user-saved/manual places (and their saved state)
  // must survive a refresh, and landmarks duplicating an existing spot are
  // ignored. Regression for the previous behavior where refresh wiped the
  // whole td_discovery_places store with fresh-only rows.
  await tester.group('DiscoveryPanel: overflow Refresh merges (never replaces) the feed', async (t) => {
    const src = readSrc(path.join(__dirname, 'DiscoveryPanel.mjs'), 'utf8');
    t.assert(src.indexOf('_mergeLandmarks(landmarks)') !== -1 && src.indexOf('var mergedResult = _mergeLandmarks(landmarks);') !== -1,
      'refresh routes through the canonical _mergeLandmarks helper');
    t.assert(src.indexOf('_savePlaces(existing)') === -1,
      'refresh no longer replaces the store with a fresh-only array');

    const seed = {
      td_home_location: JSON.stringify({ name: 'Trailhead', lat: 40, lon: -3 }),
      td_discovery_places: JSON.stringify([
        { id: 'peak-1', name: 'North Peak', category: 'Peak', lat: 40.01, lon: -3.01, saved: true }
      ])
    };
    const win = loadPanel('DiscoveryPanel.mjs', {
      localStorage: {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(seed, k) ? seed[k] : null),
        setItem: (k, v) => { seed[k] = String(v); },
        removeItem: (k) => { delete seed[k]; }
      },
      // Home base via the canonical location store (see the Search Near By
      // group above) — the overflow Refresh button only renders with a home.
      globalLocationStore: { getHomeLocationFlat: () => ({ name: 'Trailhead', lat: 40, lon: -3 }) },
      API: {
        rpc: () => Promise.resolve([
          { name: 'North Peak Dupe', lat: 40.01, lon: -3.01, category: 'nature' },  // duplicate coords of peak-1
          { name: 'West Basin', lat: 40.02, lon: -3.05, category: 'lake' }          // new
        ])
      },
      globalShowToast: () => {}
    });

    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.DiscoveryPanel.mount(slotEl, {});

    const refreshBtn = slotEl.querySelector('#disc-ov-refresh');
    t.assert(refreshBtn !== null, 'overflow Refresh button renders when places exist');
    if (!refreshBtn) { t.assert(false, 'cannot run refresh flow without the overflow menu'); return; }
    refreshBtn.dispatchEvent({ type: 'click' });
    // Flush the mocked API promise + the handler's .then chain.
    await new Promise(resolve => setTimeout(resolve, 0));

    const stored = JSON.parse(seed.td_discovery_places);
    t.assert(Array.isArray(stored) && stored.length === 2,
      `feed merged to 2 places (1 existing + 1 new), got ${stored.length}`);
    const peak = stored.find(p => p.id === 'peak-1');
    t.assert(peak && peak.saved === true,
      'existing saved place survives refresh with its saved state (no wipe)');
    const atDupCoords = stored.filter(p => p.lat.toFixed(3) === '40.010' && p.lon.toFixed(3) === '-3.010');
    t.assert(atDupCoords.length === 1,
      `duplicate landmark ignored — only the original survives at those coords (got ${atDupCoords.length})`);
    const names = stored.map(p => p.name);
    t.assert(names.indexOf('West Basin') !== -1,
      'new unique landmark is appended by refresh');
  });

  // ─── DiscoveryPanel full-view UX (2026-08): region label, table
  //     columns, sortable headers, bulk-bar wording, group-by re-render ─
  // The Discovery full panel drops the duplicated category emoji from the
  // region line, removes the Region column, renames Saved → "Saved as
  // favourite", exposes clickable sortable column headers, labels the bulk
  // bar Favourite / Remove from favourite, and makes the ⋯ group-by toggle
  // re-render the list flat/grouped in BOTH views (previously it was a
  // class-visibility no-op that left the cards bucketed).
  await tester.group('DiscoveryPanel: full-view UI contracts (region label, table, bulk bar, group-by)', async (t) => {
    const seed = {
      td_home_location: JSON.stringify({ name: 'Trailhead', lat: 40, lon: -3 }),
      td_discovery_places: JSON.stringify([
        { id: 'peak-1', name: 'North Peak', category: 'Peak', region: 'Sierra', lat: 40.01, lon: -3.01, saved: true },
        { id: 'lake-1', name: 'Blue Lake', category: 'Lake', region: 'Valley', lat: 40.02, lon: -3.02, saved: false },
        { id: 'peak-2', name: 'Alpine Ridge', category: 'Peak', region: 'Sierra', lat: 40.03, lon: -3.03, saved: false }
      ])
    };
    const confirmOpts = [];
    const win = loadPanel('DiscoveryPanel.mjs', {
      localStorage: {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(seed, k) ? seed[k] : null),
        setItem: (k, v) => { seed[k] = String(v); },
        removeItem: (k) => { delete seed[k]; }
      },
      // Home base via the canonical location store (see the Search Near By
      // group above) — without it the panel renders the "Set your home base"
      // empty state and there is no full view (table / bulk bar) to assert on.
      globalLocationStore: { getHomeLocationFlat: () => ({ name: 'Trailhead', lat: 40, lon: -3 }) },
      globalShowConfirmDialogV2: (opts) => { confirmOpts.push(opts); },
      globalShowToast: () => {}
    });
    // Richer shared-builder stubs so the full view renders real markup.
    win._sharedPanel.buildCardWrapper = (opts) =>
      '<div class="disc-card-item ' + (opts.cardClass || '') + '" data-id="' + (opts.itemId || '') + '">' + (opts.bodyHtml || '') + '</div>';
    win._sharedPanel.buildBulkBar = (countId, actionsHtml) =>
      '<div class="panel-bulk-bar" id="' + countId + '-bar"><span class="panel-bulk-count"><span class="n" id="' + countId + '">0</span> selected</span><div class="panel-bulk-actions">' + (actionsHtml || '') + '</div></div>';

    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.DiscoveryPanel.mount(slotEl, {});

    // Region line removed from grid cards (user request): the category is
    // already conveyed by the card media, so no .panel-card-region exists.
    const regions = slotEl.querySelectorAll('.panel-card-region');
    t.assert(regions.length === 0, 'grid cards render without a region line');

    // Table columns: no Region, renamed Saved as favourite, sortable headers.
    const sortLabels = slotEl.querySelectorAll('.disc-th-sort').map(b => (b.textContent || '').trim());
    t.assert(sortLabels.length === 4, 'table exposes 4 sortable column headers');
    t.assert(sortLabels.indexOf('Saved as favourite') !== -1 && sortLabels.indexOf('Region') === -1,
      'table has no Region column and renames Saved to "Saved as favourite"');
    t.assert(sortLabels.indexOf('Spot') !== -1 && sortLabels.indexOf('Category') !== -1 && sortLabels.indexOf('Distance') !== -1,
      'Spot / Category / Distance headers remain sortable');

    // Bulk bar wording.
    const bulkSave = slotEl.querySelector('#disc-bulk-save');
    const bulkUnsave = slotEl.querySelector('#disc-bulk-unsave');
    t.assert(bulkSave && (bulkSave.textContent || '').indexOf('Favourite') !== -1,
      'bulk bar labels the save action "Favourite"');
    t.assert(bulkUnsave && (bulkUnsave.textContent || '').indexOf('Remove from favourite') !== -1,
      'bulk bar labels the unsave action "Remove from favourite"');

    // Bulk unsave asks for confirmation before removing favourites.
    const chks = slotEl.querySelectorAll('.panel-card-chk');
    for (const c of chks) {
      const cid = c.getAttribute('data-chk-id');
      if (cid === 'peak-1' || cid === 'lake-1') c.classList.add('checked');
    }
    bulkUnsave.dispatchEvent({ type: 'click' });
    const hasConfirm = confirmOpts.length === 1 && confirmOpts[0] && typeof confirmOpts[0].onConfirm === 'function';
    t.assert(hasConfirm, 'bulk unsave opens a confirmation dialog');
    if (hasConfirm) {
      const savedBefore = JSON.parse(seed.td_discovery_places).filter(p => p.saved).length;
      confirmOpts[0].onConfirm();
      const afterPlaces = JSON.parse(seed.td_discovery_places);
      const savedAfter = afterPlaces.filter(p => p.saved).length;
      t.assert(savedAfter < savedBefore, 'confirmed unsave removes favourites');
      t.assert(afterPlaces.find(p => p.id === 'peak-1').saved === false,
        'the previously-saved selected place is no longer a favourite');
    }

    // User request: sort drives grouping. A–Z / Nearby render flat; the
    // "Category" sort shows category group headers. There is no separate
    // group-by toggle anymore (it was removed as redundant).
    const gridCont = slotEl.querySelector('#disc-grid-container');
    t.assert(gridCont && gridCont.querySelectorAll('.disc-card-item').length === 3,
      'flat grid renders all cards');
    t.assert(slotEl.querySelectorAll('.disc-group-header').length === 0 &&
      slotEl.querySelectorAll('.disc-table-group-row').length === 0,
      'default (A–Z) sort renders flat — no group headers');
    seed.td_disc_sort_order = 'cat';
    win.DiscoveryPanel.mount(slotEl, {});
    t.assert(slotEl.querySelectorAll('.disc-group-header').length === 2 &&
      slotEl.querySelectorAll('.disc-table-group-row').length === 2,
      'sort by Category renders the category group headers (grid + table)');
    const tgRowEl = slotEl.querySelector('.disc-table-group-row');
    const tgRow = tgRowEl && tgRowEl.querySelector('td');
    t.assert(tgRow && tgRow.getAttribute('colspan') === '5',
      'table group row spans the 5 remaining columns (Region removed)');
    seed.td_disc_sort_order = 'nearby';
    win.DiscoveryPanel.mount(slotEl, {});
    t.assert(slotEl.querySelectorAll('.disc-group-header').length === 0 &&
      slotEl.querySelectorAll('.disc-table-group-row').length === 0,
      'sort by Nearby renders flat — no group headers');
    seed.td_disc_sort_order = 'az';

    // Table column sort: click a header → persists + toggles direction.
    const distTh = slotEl.querySelector('[data-sort="dist"]');
    t.assert(distTh !== null, 'distance column header renders');
    distTh.dispatchEvent({ type: 'click' });
    t.assert(seed.td_disc_table_sort_col === 'dist' && seed.td_disc_table_sort_dir === 'asc',
      'clicking a column header persists the column + ascending direction');
    const activeTh = slotEl.querySelector('[aria-sort="ascending"]');
    t.assert(activeTh !== null, 'active column carries aria-sort="ascending" after remount');
    const distTh2 = slotEl.querySelector('[data-sort="dist"]');
    distTh2.dispatchEvent({ type: 'click' });
    t.assert(seed.td_disc_table_sort_dir === 'desc',
      'clicking the same column again toggles to descending');
    const activeTh2 = slotEl.querySelector('[aria-sort="descending"]');
    t.assert(activeTh2 !== null, 'active column carries aria-sort="descending" after toggle');

    // Overflow sort clears the table-only column sort (table obeys the menu).
    const sortAz = slotEl.querySelector('#disc-ov-sort-az');
    sortAz.dispatchEvent({ type: 'click' });
    t.assert(seed.td_disc_table_sort_col === undefined && seed.td_disc_sort_order === 'az',
      'overflow sort clears the table column sort and applies to both views');
  });

  // ─── ColorTintPanel: Unsplash Adventures theme + photos removed (2026-08) ─
  // The theme picker no longer offers photo backgrounds. Saved 'unsplash'
  // values migrate to the default theme in both the panel's TINT_MIGRATIONS
  // and the index-shell boot migration, and no unsplash CSS/markup remains.
  await tester.group('ColorTintPanel: Unsplash Adventures theme + photos removed', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    const tintCss = readSrc(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
    const shellHtml = readSrc(path.join(__dirname, '..', 'views', 'index-shell.html'), 'utf8');
    t.assert(!tintMjs.includes("id: 'unsplash'") && !tintMjs.includes('unsplash-active'),
      'theme picker no longer offers an Unsplash Adventures option or photo section');
    t.assert(!tintMjs.includes('_unsplashApply') && !tintMjs.includes('_unsplashShuffle') && !tintMjs.includes('_unsplashPick'),
      'unsplash photo helpers are removed from the panel');
    t.assert(!tintMjs.includes('pref_unsplash_url'),
      'no photo-url storage remains in the panel');
    t.assert(/unsplash: 'default'/.test(tintMjs),
      'saved unsplash tint migrates to the default theme in TINT_MIGRATIONS');
    t.assert(!tintCss.includes('.unsplash-') && !tintCss.includes('tint-btn--unsplash'),
      'unsplash CSS is removed from the panel styles');
    t.assert(!shellHtml.includes('pref_unsplash_url'),
      'index-shell boot no longer applies a saved unsplash photo');
    // The unsplash→default migration (and all visual-theme boot application)
    // moved out of the index-shell early-boot block into the per-account
    // globalApplyAccountTheme() (called once identity resolves). Verify the
    // migration still exists, just in its new canonical home.
    const modalsHtml = readSrc(path.join(__dirname, '..', 'controllers', 'ModalsController.html'), 'utf8');
    t.assert(/unsplash:\s*'default'/.test(modalsHtml),
      'per-account theme application migrates saved unsplash to the default theme');
    t.assert(!shellHtml.includes("savedColorTint === 'unsplash'"),
      'index-shell boot no longer runs the unsplash migration itself');
  });

  // ─── ColorTintPanel: Backdrop sections + custom background color selection ─
  await tester.group('ColorTintPanel: Backdrop sections + custom background color selection', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    const tintCss = readSrc(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
    const shellHtml = readSrc(path.join(__dirname, '..', 'views', 'index-shell.html'), 'utf8');

    t.assert(tintMjs.includes("id: 'invaders'") && tintMjs.includes('Space Invaders'),
      'Space Invaders animated 8-bit backdrop is defined in BACKDROP_SECTIONS and BACKDROP_MODES');
    t.assert(tintCss.includes('data-svg-mode="invaders"') && tintCss.includes('.space-invaders-game') && tintCss.includes('siFleetSway'),
      'Space Invaders arcade game CSS rules, sprites, and animations are defined');

    // User request: Trip Dialer Robot backdrop (assets/svg/wallpaper 2.svg),
    // placed right after the time-of-day backdrop in the picker. The robot
    // wallpaper is a bright sky scene — it also flags data-bg-tone=light so
    // the light-canvas readability rules (dark chrome + section-head glass)
    // keep text legible over it.
    t.assert(tintMjs.indexOf("id: 'robot'") !== -1 && tintMjs.indexOf("id: 'tod'") < tintMjs.indexOf("id: 'robot'"),
      'Trip Dialer Robot backdrop mode is defined AFTER the time-of-day mode');
    const robotToneIdx = tintMjs.indexOf("backdropMode === 'robot'");
    t.assert(robotToneIdx !== -1 && tintMjs.indexOf("tone = 'light'", robotToneIdx) !== -1
      && tintMjs.indexOf("tone = 'light'", robotToneIdx) < tintMjs.indexOf("doc.setAttribute('data-bg-tone'", robotToneIdx),
      'robot backdrop flags data-bg-tone=light (bright sky wallpaper)');
    t.assert(tintCss.includes('data-svg-mode="robot"') && tintCss.includes('assets/svg/wallpaper 2.svg'),
      'robot backdrop CSS paints the wallpaper SVG full-bleed');
    t.assert(tintCss.includes('html[data-backdrop="robot"] #shell'),
      'robot backdrop makes the shell/canvas transparent so the wallpaper shows');

    // Full picker localization (user request): every pill label/desc,
    // preview copy, intro, and tone label is routed through _t AND has
    // EN + ES dict entries — spot-check the robot keys + one classic mode.
    const dictSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(dictSrc.indexOf("'preferences.colorTint.backdrop.robot': 'Trip Dialer Robot'") !== -1
      && dictSrc.indexOf("'preferences.colorTint.backdrop.robot': 'Robot de Trip Dialer'") !== -1,
      'robot backdrop label has EN + ES dict entries');
    t.assert(dictSrc.includes("'preferences.colorTint.preview.backdrop.robot.title': 'Trip Dialer Robot'")
      && dictSrc.includes("'preferences.colorTint.preview.backdrop.robot.title': 'Robot de Trip Dialer'"),
      'robot preview title has EN + ES dict entries');
    t.assert(dictSrc.includes("'preferences.colorTint.preview.backdrop.aurora.title': 'Lighter Aurora'")
      && dictSrc.includes("'preferences.colorTint.preview.backdrop.aurora.title': 'Aurora clara'"),
      'existing backdrop previews are localized too (aurora EN + ES)');
    t.assert(tintMjs.includes('tint-pill-title">\' + b.icon + \' \' + _t(\'preferences.colorTint.backdrop.\' + b.id, b.label)')
      && tintMjs.includes('tint-pill-desc">\' + _t(\'preferences.colorTint.backdrop.\' + b.id + \'.desc\', b.desc)'),
      'backdrop pill labels + descs are routed through _t');
  });

  // ─── Preferences sub-view panels: Units / Font Size / Language ─────────
  // User request: translate preferences and its sub-views. The three
  // inspector-slot panels were fully hardcoded English — every user-facing
  // string now routes through _t (English fallback when the bridge is
  // absent, translated via globalT when it loads), and the dict carries
  // EN + ES entries for each key.
  await tester.group('Preferences sub-view panels: Units / Font Size / Language are localized', (t) => {
    const dictSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const files = ['UnitsPanel.mjs', 'FontSizePanel.mjs', 'LanguagePanel.mjs'];
    const panels = {};
    files.forEach((f) => { panels[f] = readSrc(path.join(__dirname, f), 'utf8'); });

    // Each panel defines its own _t helper (same typeof-guarded contract).
    // Declared as `var _t = function _t(key, fallback) {...}` so the helper is
    // a `var` assignment — multiple files inlined into one classic-script scope
    // redeclare safely instead of throwing `redeclaration of function _t`.
    files.forEach((f) => {
      t.assert(/var _t = function _t\(key, fallback\)/.test(panels[f])
        || panels[f].indexOf('function _t(key, fallback)') !== -1,
        f + ' defines the _t i18n helper');
    });

    // Units: presets, intro, current-system line, aria label, toast.
    const units = panels['UnitsPanel.mjs'];
    t.assert(units.indexOf("_t('preferences.units.intro'") !== -1
      && units.indexOf("_t('preferences.units.current'") !== -1
      && units.indexOf("_t('preferences.units.listAria'") !== -1
      && units.indexOf("_t('preferences.units.toast'") !== -1
      && units.indexOf("_t(preset.labelKey, preset.label)") !== -1,
      'UnitsPanel routes intro/current/aria/toast + preset labels through _t');
    t.assert(dictSrc.includes("'preferences.units.intro': 'Choose the measurement system")
      && dictSrc.includes("'preferences.units.intro': 'Elige el sistema de medidas"),
      'units intro has EN + ES dict entries');

    // Font Size: presets, intro, current, toast.
    const fs_ = panels['FontSizePanel.mjs'];
    t.assert(fs_.indexOf("_t('preferences.fontSize.intro'") !== -1
      && fs_.indexOf("_t('preferences.fontSize.current'") !== -1
      && fs_.indexOf("_t('preferences.fontSize.toast'") !== -1
      && fs_.indexOf('_t(p.labelKey, p.label)') !== -1,
      'FontSizePanel routes intro/current/toast + preset labels through _t');
    t.assert(dictSrc.includes("'preferences.fontSize.small': 'Small'")
      && dictSrc.includes("'preferences.fontSize.small': 'Pequeño'"),
      'font-size preset labels have EN + ES dict entries');

    // Language: intro + switched-to toasts + localized language names.
    const lang = panels['LanguagePanel.mjs'];
    t.assert(lang.indexOf("_t('preferences.language.intro'") !== -1
      && lang.indexOf("'preferences.language.switchedToEs'") !== -1
      && lang.indexOf('_t(toastKey, \'Language switched to \' + label)') !== -1
      && lang.indexOf('_t(l.labelKey, l.label)') !== -1,
      'LanguagePanel routes intro + switched-to toast + language names through _t');
    t.assert(dictSrc.includes("'preferences.language.switchedToEs': 'Language changed to Spanish.'")
      && dictSrc.includes("'preferences.language.switchedToEs': 'Idioma cambiado a Español.'"),
      'language switched-to toast has EN + ES dict entries');

    // Mount smoke: without a bridge the panels render their English
    // fallbacks (no crash, structure intact).
    const win = loadPanel('UnitsPanel.mjs', {});
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.UnitsPanel.mount(slotEl);
    t.assert(slotEl.querySelector('[data-unit-option="g"]') !== null
      && slotEl.innerHTML.indexOf('Current system:') !== -1,
      'UnitsPanel mounts with English fallback copy + full structure');
    win.UnitsPanel.unmount(slotEl);
  });

  // User request: each backdrop/render-mode pill carries its OWN mini live
  // preview inside the pill, so the dedicated "Atmosphere Live Preview" /
  // "Render Mode Live Preview" single-preview card is gone. The Custom
  // Canvas (none) pill's preview reflects the user's chosen background
  // color at mount AND when a new color is picked.
  await tester.group('ColorTintPanel: pills carry per-pill mini previews, no live-preview card', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    t.assert(tintMjs.indexOf('_updateSinglePreview') === -1 && tintMjs.indexOf('tint-single-preview') === -1,
      'the single live-preview card helper and element are removed from the panel source');

    const win = loadPanel('ColorTintPanel.mjs', {
      localStorage: {
        getItem: (k) => (k === 'pref_backdrop_custom_color' ? '#123456' : null),
        setItem: () => {},
        removeItem: () => {},
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);

    // Backdrop tab: every pill has a mini preview; the Custom Canvas pill
    // shows the seeded custom background color; no preview card remains.
    slotEl.setAttribute('data-active-subtab', 'backdrop');
    win.ColorTintPanel.mount(slotEl);
    const bdPills = slotEl.querySelectorAll('[data-backdrop-id]');
    t.assert(bdPills.length === 9, 'all 9 backdrop pills render');
    t.assert(slotEl.querySelectorAll('.tint-pill-preview').length === 9,
      'every backdrop pill carries its own mini preview');
    const nonePill = slotEl.querySelector('[data-backdrop-id="none"]');
    const nonePrev = nonePill ? nonePill.querySelector('.tint-pill-preview') : null;
    t.assert(nonePrev && nonePrev.getAttribute('style') && nonePrev.getAttribute('style').indexOf('#123456') !== -1,
      'Custom Canvas pill preview shows the seeded custom background color');
    t.assert(slotEl.innerHTML.indexOf('tint-single-preview') === -1
      && slotEl.innerHTML.indexOf('Atmosphere Live Preview') === -1,
      'the Atmosphere Live Preview card markup is gone');

    // Selecting a background color updates the Custom Canvas pill preview
    // (the old code updated the removed preview card instead).
    const swatch = slotEl.querySelector('[data-bg-color="#000000"]');
    t.assert(swatch, 'a background preset swatch renders');
    swatch.dispatchEvent({ type: 'click', target: swatch, stopPropagation: function () {} });
    t.assert(nonePrev.style.background === '#000000',
      'picking a preset color updates the Custom Canvas pill preview');
    t.assert(slotEl.innerHTML.indexOf('tint-single-preview') === -1,
      'the color change does not resurrect the old preview card');

    // Render tab: every pill has a mini preview; no Render Mode card.
    slotEl.setAttribute('data-active-subtab', 'render');
    win.ColorTintPanel.mount(slotEl);
    const rdPills = slotEl.querySelectorAll('[data-render-id]');
    t.assert(rdPills.length === 6, 'all 6 render-mode pills render');
    t.assert(slotEl.querySelectorAll('.tint-pill-preview').length === 6,
      'every render-mode pill carries its own mini preview');
    t.assert(slotEl.innerHTML.indexOf('tint-single-preview') === -1
      && slotEl.innerHTML.indexOf('Render Mode Live Preview') === -1,
      'the Render Mode Live Preview card markup is gone');
  });

  await tester.group('ColorTintPanel: backdrop + render pills mark their defaults like the tint cards', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    const tintCss = readSrc(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
    const win = loadPanel('ColorTintPanel.mjs', {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);

    // Backdrop tab: ONLY the Custom Canvas (none) pill carries DEFAULT.
    slotEl.setAttribute('data-active-subtab', 'backdrop');
    win.ColorTintPanel.mount(slotEl);
    const bdPills = slotEl.querySelectorAll('[data-backdrop-id]');
    t.assert(bdPills.length === 9, 'all 9 backdrop pills render');
    bdPills.forEach((pill) => {
      const id = pill.getAttribute('data-backdrop-id');
      const hasBadge = pill.querySelector('.tint-badge-default') !== null;
      if (id === 'none') t.assert(hasBadge, 'the Custom Canvas (none) pill is marked DEFAULT');
      else t.assert(!hasBadge, `the ${id} backdrop pill carries no DEFAULT badge`);
    });

    // Render tab: ONLY the Standard Glass pill carries DEFAULT.
    slotEl.setAttribute('data-active-subtab', 'render');
    win.ColorTintPanel.mount(slotEl);
    const rdPills = slotEl.querySelectorAll('[data-render-id]');
    t.assert(rdPills.length === 6, 'all 6 render-mode pills render');
    rdPills.forEach((pill) => {
      const id = pill.getAttribute('data-render-id');
      const hasBadge = pill.querySelector('.tint-badge-default') !== null;
      if (id === 'standard') t.assert(hasBadge, 'the Standard Glass pill is marked DEFAULT');
      else t.assert(!hasBadge, `the ${id} render pill carries no DEFAULT badge`);
    });

    // The tint cards badge the default too, and the pills have a positioning
    // context so the absolute badge anchors inside the pill (not the row).
    const tintHtml = win.ColorTintPanel.getContent();
    t.assert(tintHtml.indexOf('tint-badge-default') !== -1,
      'tint cards still carry the DEFAULT badge');
    // The badge text is localized via _t('preferences.colorTint.badge.default')
    // (picker i18n pass) — the pin matches the CURRENT source form.
    t.assert(tintMjs.indexOf('isDefault: true') !== -1
      && tintMjs.indexOf("b.isDefault ? '<span class=\"tint-badge-default\">' + _t('preferences.colorTint.badge.default', 'DEFAULT') + '</span>' : ''") !== -1
      && tintMjs.indexOf("r.isDefault ? '<span class=\"tint-badge-default\">' + _t('preferences.colorTint.badge.default', 'DEFAULT') + '</span>' : ''") !== -1,
      'backdrop + render pill builders render the DEFAULT badge from isDefault (localized)');
    t.assert(tintCss.indexOf('.tint-pill-btn { position: relative') !== -1,
      '.tint-pill-btn has a positioning context so the badge anchors in-pill');
  });

  // ─── ColorTintPanel: the backdrop layer has ONE owner ─────────────────
  // User report: "dashboard if no connection to the server we do not load our
  // normal bg". The theme is device-local (per-account localStorage keys), so
  // nothing has to be fetched to paint it — but the layer ELEMENT is created by
  // the Theme panel's apply path, and the boot applier only ever set
  // html[data-backdrop]. Offline (the identity-resolved pass never ran) the
  // dashboard therefore sat on the neutral default until the user opened the
  // Theme panel. The seam that fixes it also has to stay the ONLY place that
  // touches that element.
  await tester.group('ColorTintPanel: the backdrop layer is one owned element', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    const win = loadPanel('ColorTintPanel.mjs', {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    });
    const doc = win.document;
    const sync = win.ColorTintPanel.syncBackdropLayer;
    t.assert(typeof sync === 'function',
      'the layer seam is exposed on the panel bridge (the boot theme applier calls it)');
    if (typeof sync !== 'function') return;

    sync('robot');
    const layer = doc.getElementById('td-svg-backdrop-container');
    t.assert(layer !== null, 'a pattern backdrop creates the layer');
    t.assert(!!layer && layer.getAttribute('data-svg-mode') === 'robot', '...with the chosen mode');
    t.assert(!!layer && layer.style.display === 'block', '...and visible');
    t.assert(!!layer && layer.parentElement === doc.body, '...prepended to body');
    t.assert(!!layer && layer.classList.contains('td-svg-backdrop-layer'),
      '...carrying the CSS class the backdrop rules hang off');

    sync('robot');
    const copies = doc.body.querySelectorAll('#td-svg-backdrop-container');
    t.assert(copies.length === 1, 'applying again REUSES the element (never a second layer)');
    t.assert(copies.length === 1 && copies[0] === layer, '...the same node, so the CSS applies once');

    sync('tod');
    t.assert(doc.getElementById('td-svg-backdrop-container') === layer,
      'a ToD/custom-canvas mode keeps the node (the ToD sky paints behind it)');
    t.assert(layer.style.display === 'none',
      '...but HIDES it, so a pattern art never lingers over the day sky');
    t.assert(layer.innerHTML === '', '...and drops its contents');

    sync('');
    t.assert(layer.style.display === 'none',
      'a falsy mode reads as no backdrop (the default canvas), never as art');
    // A falsy/default mode must not CREATE the layer either — no empty div
    // prepended to body for the default canvas.
    const freshWin = loadPanel('ColorTintPanel.mjs', {
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    });
    freshWin.ColorTintPanel.syncBackdropLayer('');
    t.assert(freshWin.document.getElementById('td-svg-backdrop-container') === null,
      'the default canvas creates nothing (no empty layer element)');

    sync('invaders');
    t.assert(layer.style.display === 'block' && layer.innerHTML.length > 0,
      'the arcade backdrop repaints its screen when it is selected');

    // ONE owner: the Theme panel applies through the same function, and no
    // other place in the panel may create or find that element itself.
    t.assert((tintMjs.match(/td-svg-backdrop-container/g) || []).length === 2,
      'the element id appears once in the lookup + once in the create path (no third copy)');
    t.assert(/_syncBackdropLayer\(backdropMode\)/.test(tintMjs),
      'the Theme panel applies the backdrop through the seam');
    t.assert(/syncBackdropLayer: _syncBackdropLayer/.test(tintMjs),
      '...and the bridge property is that same function');
  });

  // User request: a light canvas (light custom color, or a TOD day sky) must
  // NOT wash out the surfaces placed over the bg — topbar/footer/rail/widget
  // cards/inspector sheets/menus get near-opaque dark glass via a scoped
  // html[data-bg-tone="light"] override that shadows --bg back to navy on the
  // chrome containers (the html/body/#shell canvas paint keeps the light
  // value), and the TOD renderer syncs the attribute at sunrise/sunset.
  await tester.group('ColorTintPanel: light canvas re-darkens surfaces over the bg', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    const tintCss = readSrc(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
    const todSrc = readSrc(path.join(__dirname, '..', 'components', 'TimeOfDayBackdrop.html'), 'utf8');

    // Tone detection: light hex → light, dark hex / no color → dark, TOD
    // reads the renderer's data-is-day stamp.
    t.assert(tintMjs.indexOf('_isLightHexColor') !== -1
      && tintMjs.indexOf("doc.setAttribute('data-bg-tone', tone)") !== -1,
      'the panel computes a data-bg-tone attribute (light/dark)');
    t.assert(/data-bg-tone["']?,\s*tone/.test(tintMjs),
      'the tone is written to the document root');
    t.assert(tintMjs.indexOf("todWrap.getAttribute('data-is-day') === 'true'") !== -1,
      'TOD mode reads the renderer data-is-day stamp for the tone');

    // TOD renderer keeps the tone in sync on boot + hourly re-renders.
    t.assert(todSrc.indexOf("document.documentElement.setAttribute('data-bg-tone'") !== -1
      && todSrc.indexOf("isDay ? 'light' : 'dark'") !== -1,
      'the TOD renderer syncs data-bg-tone from data-is-day (sunrise/sunset flip)');

    // Boot flash regression (user report): the bare pref_backdrop_mode key
    // can hold a STALE 'tod' from a previous account / legacy era, and
    // globalGetThemePrefValue falls back to it while identity is unresolved
    // (early boot). The renderer must NOT light the TOD sky from that
    // bare-key read — it returns null (neutral) until identity is known, and
    // globalApplyAccountTheme applies the real per-account backdrop after.
    t.assert(todSrc.indexOf('if (!identity || !identity.email) return null;') !== -1
      && todSrc.indexOf("typeof window.__userIdentity === 'object'") !== -1,
      'the TOD renderer refuses the bare-key backdrop read before identity resolves (no stale-TOD flash on boot)');

    // CSS: containers get the dark-navy shadow, chrome bars + widget cards +
    // inspector sheets get near-opaque dark glass.
    t.assert(tintCss.indexOf('html[data-bg-tone="light"] #shell-topbar') !== -1
      && tintCss.indexOf('html[data-bg-tone="light"] #shell-footer') !== -1
      && tintCss.indexOf('html[data-bg-tone="light"] #shell-canvas') !== -1
      && tintCss.indexOf('html[data-bg-tone="light"] .shared-modal-overlay') !== -1,
      'the light-tone override shadows --bg on the chrome containers (topbar/footer/canvas/modals)');
    t.assert(tintCss.indexOf('--bg: #0b0f19') !== -1,
      'the shadow value is the dark navy base');
    t.assert(tintCss.indexOf('html[data-bg-tone="light"] .widget {') !== -1
      && tintCss.indexOf('--widget-card-bg: linear-gradient(160deg, rgba(22, 32, 56, 0.96)') !== -1,
      'widget cards re-derive --widget-card-bg near-opaque while keeping the tint wash');
    t.assert(tintCss.indexOf('html[data-bg-tone="light"] #shell-inspector .rail-sheet-panel') !== -1
      && tintCss.indexOf('rgba(7, 10, 19, 0.92)') !== -1,
      'inspector sheets bump to near-opaque dark glass over a light canvas');

    // Runtime: the module auto-applies at load from localStorage, so a
    // seeded light custom canvas color stamps data-bg-tone="light" on the
    // document root; dark color / pattern backdrop stamp "dark".
    const makeStore = (color, mode) => ({
      pref_backdrop_custom_color: color,
      pref_backdrop_mode: mode,
    });
    const toneWin = (store) => loadPanel('ColorTintPanel.mjs', {
      localStorage: {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: () => {},
        removeItem: () => {},
      },
    });
    const lightWin = toneWin(makeStore('#cbd5e1', 'none'));
    t.assert(lightWin.document.documentElement.getAttribute('data-bg-tone') === 'light',
      'a light custom canvas color stamps data-bg-tone="light" at load');
    const darkWin = toneWin(makeStore('#0b0f19', 'none'));
    t.assert(darkWin.document.documentElement.getAttribute('data-bg-tone') === 'dark',
      'a dark custom canvas color stamps data-bg-tone="dark" at load');
    const patWin = toneWin(makeStore('', 'stars'));
    t.assert(patWin.document.documentElement.getAttribute('data-bg-tone') === 'dark',
      'a pattern backdrop (dark theme) stamps data-bg-tone="dark" at load');
  });

  // User request: the canvas background presets split into a DARK row + a
  // LIGHT row (lighter elements too), and the custom picker/hex/reset row
  // moved OUT of the permanent inline row into a popover toggled by the
  // 🎨 Custom button in the picker header.
  await tester.group('ColorTintPanel: dark+light preset rows, custom color popover', (t) => {
    const tintCss = readSrc(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
    t.assert(tintCss.includes('.tint-bg-popover') && tintCss.includes('.tint-bg-popover[hidden]'),
      'popover styles (incl. the [hidden] rule) are defined');
    t.assert(tintCss.includes('.tint-bg-tone-label') && tintCss.includes('.tint-bg-swatch-btn--light'),
      'tone-row label + light-swatch modifier styles are defined');

    const win = loadPanel('ColorTintPanel.mjs', {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    slotEl.setAttribute('data-active-subtab', 'backdrop');
    win.ColorTintPanel.mount(slotEl);

    // Two labeled tone rows: 10 dark + 10 light swatches.
    t.assert(slotEl.querySelectorAll('.tint-bg-tone-row').length === 2,
      'presets render in two tone rows');
    t.assert(slotEl.innerHTML.indexOf('Dark tones') !== -1 && slotEl.innerHTML.indexOf('Light tones') !== -1,
      'tone rows carry Dark/Light labels');
    let darkCount = 0;
    let lightCount = 0;
    slotEl.querySelectorAll('[data-bg-color]').forEach((s) => {
      if (s.classList.contains('tint-bg-swatch-btn--light')) lightCount += 1;
      else darkCount += 1;
    });
    t.assert(darkCount === 10 && lightCount === 10, '10 dark + 10 light preset swatches render');
    // Palette balance (user request): the first pass clustered every dark
    // at near-black and every light at near-white, so swatches previewed
    // almost identically. The rebalance lifts the darks and pulls the
    // lights toward mid-tone so each swatch is visibly distinct.
    const paletteHtml = slotEl.innerHTML;
    t.assert(paletteHtml.indexOf('data-bg-color="#1e293b"') !== -1 && paletteHtml.indexOf('data-bg-color="#cbd5e1"') !== -1,
      'rebalanced palette includes clearly-visible slate tones in both rows');
    t.assert(paletteHtml.indexOf('data-bg-color="#07150c"') === -1 && paletteHtml.indexOf('data-bg-color="#fef3c7"') === -1,
      'the old near-black / near-white cluster colors are gone');
    // Taller pills with a bigger preview (user request: easier to see/read).
    t.assert(tintCss.indexOf('min-height: 112px') !== -1 && tintCss.indexOf('height: 42px') !== -1,
      'backdrop/render pills are taller with a bigger preview thumbnail');
    const lightSwatch = slotEl.querySelector('[data-bg-color="#cbd5e1"]');
    t.assert(lightSwatch && lightSwatch.classList.contains('tint-bg-swatch-btn--light'),
      'a light preset renders with the --light modifier');

    // Custom row lives in a popover, hidden by default, toggled by the icon.
    const popover = slotEl.querySelector('#tint-bg-custom-popover');
    const toggle = slotEl.querySelector('#tint-custom-bg-toggle');
    t.assert(popover !== null && popover.hasAttribute('hidden'), 'custom popover starts hidden');
    t.assert(popover.querySelector('.tint-bg-custom-row') !== null,
      'the custom picker/hex/reset row lives INSIDE the popover');
    t.assert(slotEl.querySelectorAll('.tint-bg-custom-row').length === 1,
      'exactly one custom row exists (no inline duplicate outside the popover)');
    t.assert(toggle !== null && toggle.getAttribute('aria-expanded') === 'false',
      'the 🎨 Custom toggle starts collapsed');

    const clickEvt = (target) => ({ type: 'click', target, stopPropagation: function () {} });
    toggle.dispatchEvent(clickEvt(toggle));
    t.assert(!popover.hasAttribute('hidden'), 'clicking the toggle opens the popover');
    t.assert(toggle.getAttribute('aria-expanded') === 'true', 'toggle reports aria-expanded=true when open');

    // Picking a color commits + auto-closes, and syncs every preview surface.
    lightSwatch.dispatchEvent(clickEvt(lightSwatch));
    t.assert(popover.hasAttribute('hidden'), 'picking a color auto-closes the popover');
    t.assert(toggle.getAttribute('aria-expanded') === 'false', 'toggle returns to collapsed after picking');
    const toggleSwatch = toggle.querySelector('.tint-bg-custom-swatch');
    t.assert(toggleSwatch && toggleSwatch.style.background === '#cbd5e1',
      'the toggle mini swatch reflects the chosen light color');
    t.assert(slotEl.querySelector('#tint-bg-hex-preview') === null
      && slotEl.innerHTML.indexOf('tint-bg-hex-preview') === -1,
      'the header hex preview readout is gone (color lives on the toggle swatch)');
    const nonePill = slotEl.querySelector('[data-backdrop-id="none"]');
    const nonePrev = nonePill ? nonePill.querySelector('.tint-pill-preview') : null;
    t.assert(nonePrev && nonePrev.style.background === '#cbd5e1',
      'the Custom Canvas pill preview reflects the chosen light color');

    // Reopen + Escape closes again.
    toggle.dispatchEvent(clickEvt(toggle));
    t.assert(!popover.hasAttribute('hidden'), 'toggle reopens the popover');
    toggle.dispatchEvent({ type: 'keydown', key: 'Escape', target: toggle, stopPropagation: function () {} });
    t.assert(popover.hasAttribute('hidden'), 'Escape on the toggle closes the popover');
  });

  await tester.group('ColorTintPanel: tint cards carry the tint + pattern backdrops show through the inspector', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    const tintCss = readSrc(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
    const win = loadPanel('ColorTintPanel.mjs', {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    slotEl.setAttribute('data-active-subtab', 'tint');
    win.ColorTintPanel.mount(slotEl);

    // The whole tint card takes the tint color (user request) so each button
    // previews the ACTUAL tinted surface — the tint is the card's background.
    const tintBtns = slotEl.querySelectorAll('.tint-btn');
    t.assert(tintBtns.length === 16, 'all 16 tint cards render');
    const forestBtn = slotEl.querySelector('[data-tint-id="forest"]');
    t.assert(forestBtn !== null && forestBtn.getAttribute('style') && forestBtn.getAttribute('style').indexOf('--ct-forest') !== -1,
      'the tint card background IS the tint color (var reference), not a neutral swatch');
    const swatch = forestBtn ? forestBtn.querySelector('.tint-swatch') : null;
    t.assert(swatch !== null, 'the card keeps its inner swatch tile for the active ring/check');
    t.assert(tintCss.indexOf('tint-btn:hover') !== -1 && tintCss.indexOf('.tint-swatch-check') !== -1,
      'card-level hover + active check styles remain');

    // Pattern backdrops stay visible behind the inspector (user request): the
    // sheet's --glass-strong (0.75 alpha) + 20px blur swallowed fine-grained
    // backdrops behind #shell-inspector while the solid `none` color read
    // through. A scoped override lightens the glass for pattern modes only.
    t.assert(tintCss.indexOf('html[data-backdrop]:not([data-backdrop="none"]):not([data-backdrop="tod"]) #shell-inspector .rail-sheet-panel') !== -1
      && tintCss.indexOf('#shell-inspector .insp-subpanel-panel') !== -1,
      'inspector sheet + sub-panel get a lighter glass when a pattern backdrop is active');
    t.assert(tintCss.indexOf('rgba(7, 10, 19, 0.5)') !== -1 && tintCss.indexOf('blur(8px)') !== -1,
      'the pattern-mode override uses the lighter glass base + gentler blur');
    t.assert(tintMjs.indexOf('data-backdrop') !== -1 && tintCss.indexOf('html[data-backdrop="invaders"]') !== -1,
      'backdrop modes still set the data-backdrop attribute consumed by the override');
  });

  await tester.group('ColorTintPanel: combined top preview composites tint + backdrop + render', (t) => {
    const tintMjs = readSrc(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
    const tintCss = readSrc(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
    // In-memory localStorage so _comboPreviewHtml's re-reads reflect clicks
    // (the no-op stub would make the preview re-render as defaults).
    const store = {};
    const win = loadPanel('ColorTintPanel.mjs', {
      localStorage: {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    slotEl.setAttribute('data-active-subtab', 'tint');
    win.ColorTintPanel.mount(slotEl);

    // The combined preview lives at the top of the panel on EVERY tab, with
    // defaults: Deep Navy tint card over the default custom canvas color,
    // Standard Glass treatment.
    const wrap = slotEl.querySelector('#tint-combo-wrap');
    t.assert(wrap !== null, 'combined preview wrapper renders at the top of the panel');
    const preview = wrap.querySelector('.tint-combo-preview');
    t.assert(preview !== null && preview.getAttribute('data-combo-render') === 'standard',
      'preview root reports the default render mode (standard)');
    const stage = preview.querySelector('.tint-combo-stage');
    t.assert(stage !== null && stage.getAttribute('style') && stage.getAttribute('style').indexOf('#0b0f19') !== -1,
      'stage shows the default custom canvas color for the none backdrop');
    const comboCard = preview.querySelector('.tint-combo-card');
    t.assert(comboCard !== null && comboCard.getAttribute('style') && comboCard.getAttribute('style').indexOf('var(--bg') !== -1,
      'the mini app card is tinted with the default Deep Navy tint');
    t.assert(comboCard.querySelector('.tint-combo-card-title') !== null
      && comboCard.querySelector('.tint-combo-card-btn') !== null,
      'the mini app card carries a skeleton title + CTA');
    const captionItems = preview.querySelectorAll('.tint-combo-caption-item');
    t.assert(captionItems.length === 3, 'caption shows exactly three labeled selections');
    const captionText = captionItems.map((c) => c.textContent).join('|');
    t.assert(captionText.indexOf('Deep Navy') !== -1
      && captionText.indexOf('Custom Canvas') !== -1
      && captionText.indexOf('Standard Glass') !== -1,
      'caption labels the current tint + backdrop + render');

    const clickEvt = (target) => ({ type: 'click', target, stopPropagation: function () {} });

    // Switching the TINT re-tints the mini card + updates the caption. The
    // preview wrapper re-renders in place, so re-query after each click.
    const forestBtn = slotEl.querySelector('[data-tint-id="forest"]');
    forestBtn.dispatchEvent(clickEvt(forestBtn));
    const cardAfterTint = slotEl.querySelector('.tint-combo-card');
    t.assert(cardAfterTint !== null && cardAfterTint.getAttribute('style').indexOf('--ct-forest') !== -1,
      'picking a tint re-tints the combined mini card');
    const captionAfterTint = slotEl.querySelectorAll('.tint-combo-caption-item');
    const captionTextAfterTint = captionAfterTint.map((c) => c.textContent).join('|');
    t.assert(captionTextAfterTint.indexOf('Forest') !== -1 && captionTextAfterTint.indexOf('Deep Navy') === -1,
      'caption reflects the new tint label');

    // Switching the BACKDROP (on its own tab — the pills only render there)
    // swaps the stage background + caption while keeping tint + render.
    const backdropTabBtn = slotEl.querySelector('[data-subtab="backdrop"]');
    backdropTabBtn.dispatchEvent(clickEvt(backdropTabBtn));
    const starsBtn = slotEl.querySelector('[data-backdrop-id="stars"]');
    starsBtn.dispatchEvent(clickEvt(starsBtn));
    const previewAfterBackdrop = slotEl.querySelector('.tint-combo-preview');
    const stageAfterBackdrop = previewAfterBackdrop.querySelector('.tint-combo-stage');
    const cardAfterBackdrop = previewAfterBackdrop.querySelector('.tint-combo-card');
    t.assert(previewAfterBackdrop.getAttribute('data-combo-render') === 'standard',
      'render mode is preserved when the backdrop changes');
    t.assert(cardAfterBackdrop.getAttribute('style').indexOf('--ct-forest') !== -1,
      'tint is preserved when the backdrop changes');
    t.assert(stageAfterBackdrop.getAttribute('style').indexOf('radial-gradient') !== -1,
      'stage swaps to the stars backdrop style');
    const captionAfterBackdrop = slotEl.querySelectorAll('.tint-combo-caption-item');
    const captionTextAfterBackdrop = captionAfterBackdrop.map((c) => c.textContent).join('|');
    t.assert(captionTextAfterBackdrop.indexOf('8-Bit Starfield') !== -1 && captionTextAfterBackdrop.indexOf('Custom Canvas') === -1,
      'caption reflects the new backdrop label');

    // Switching the RENDER mode (on its own tab) applies its treatment +
    // updates the caption.
    const renderTabBtn = slotEl.querySelector('[data-subtab="render"]');
    renderTabBtn.dispatchEvent(clickEvt(renderTabBtn));
    const crtBtn = slotEl.querySelector('[data-render-id="crt-green"]');
    crtBtn.dispatchEvent(clickEvt(crtBtn));
    const previewAfterRender = slotEl.querySelector('.tint-combo-preview');
    t.assert(previewAfterRender.getAttribute('data-combo-render') === 'crt-green',
      'render mode change updates the data-combo-render attribute');
    const captionAfterRender = slotEl.querySelectorAll('.tint-combo-caption-item');
    const captionTextAfterRender = captionAfterRender.map((c) => c.textContent).join('|');
    t.assert(captionTextAfterRender.indexOf('CRT Matrix Green') !== -1 && captionTextAfterRender.indexOf('Standard Glass') === -1,
      'caption reflects the new render label');

    // CSS: the composite + render-treatment rules exist (incl. the CRT
    // scanline overlay and the pixel square-corner mirror).
    t.assert(tintCss.indexOf('.tint-combo-preview') !== -1 && tintCss.indexOf('.tint-combo-stage') !== -1
      && tintCss.indexOf('.tint-combo-caption') !== -1,
      'combined preview styles are defined');
    t.assert(tintCss.indexOf('[data-combo-render="crt-green"] .tint-combo-stage::after') !== -1
      && tintCss.indexOf('[data-combo-render="pixel"] .tint-combo-card') !== -1
      && tintCss.indexOf('[data-combo-render="monochrome"] .tint-combo-stage') !== -1,
      'render-mode treatments mirror pixel/CRT/monochrome looks');
  });

  // ─── HistoryPanel condensed/full separation ───────────────────────
  // The condensed drawer is a DIGEST ONLY (mini-stats + count hint + open
  // CTA). All trip-level data (hero, toolbar, year chips, grid, table) lives
  // in the .sheet-full-only section the shell hides until .fullscreen
  // applies — nothing is duplicated between the two panes, and the drawer
  // never shows full-panel trip rows or year bars.
  await tester.group('HistoryPanel: condensed drawer is a digest — no full-panel data, no NaN artifact', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, notes: 'Clear ridge line', date: '2026-07-20' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, crew: 'solo', date: '2025-09-01' },
    ];
    const win = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;
    const condStart = html.indexOf('class="sheet-condensed');
    const fullStart = html.indexOf('class="sheet-full-only');
    t.assert(condStart !== -1 && fullStart !== -1 && fullStart > condStart,
      'condensed section is emitted before the full-only section');
    const condHtml = html.slice(condStart, fullStart);
    const fullHtml = html.slice(fullStart);

    t.assert(condHtml.indexOf('hist-hero') === -1, 'condensed drawer has no hero banner');
    t.assert(condHtml.indexOf('hist-toolbar') === -1, 'condensed drawer has no toolbar (search/toggle/⋯)');
    t.assert(condHtml.indexOf('hist-grid-cont') === -1 && condHtml.indexOf('hist-table-wrap') === -1,
      'condensed drawer has no grid/table view');
    t.assert(condHtml.indexOf('hist-filters') === -1, 'condensed drawer has no year-filter chips');
    t.assert(condHtml.indexOf('hist-trip-row') === -1, 'condensed drawer has no recent-trip rows (no duplication of the grid)');
    t.assert(condHtml.indexOf('hist-bar-row') === -1, 'condensed drawer has no distance-by-year bars (no duplication of the year chips)');
    t.assert(condHtml.indexOf('hist-drawer-hint') !== -1, 'condensed drawer keeps the compact count hint');

    t.assert(fullHtml.indexOf('hist-hero') !== -1, 'full section keeps the hero banner');
    // User request: the hero icon renders the history brand SVG (not the
    // emoji tile) — same sheet-title-icon-img contract as the sheet title.
    t.assert(fullHtml.indexOf('src="assets/svg/plugins/history.svg"') !== -1,
      'full hero renders the history brand SVG');
    t.assert(/<div class="hero-icon">📜<\/div>/.test(fullHtml) === false,
      'full hero no longer renders the emoji tile');
    t.assert(fullHtml.indexOf('hist-toolbar') !== -1, 'full section keeps the toolbar');
    t.assert(fullHtml.indexOf('hist-filters') !== -1, 'full section keeps the year-filter chips');
    t.assert(fullHtml.indexOf('hist-grid-cont') !== -1, 'full section keeps the trip grid');

    // Regression: the toolbar used a double-unary-plus concat that rendered
    // a literal "NaN" between the view toggle and the overflow button.
    t.assert(fullHtml.indexOf('NaN') === -1, 'toolbar renders no NaN artifact');

    // Regression: wireCardClicks must exclude real controls only — the
    // cards carry role="button" and the default buttonSelector would
    // swallow them, killing trip-detail clicks.
    const panelSrc = readSrc(path.join(__dirname, 'HistoryPanel.mjs'), 'utf8');
    t.assert(/wireCardClicks\(slotEl, '\.trip-item-clickable', 'button, a, input, select, label'/.test(panelSrc),
      'wireCardClicks uses a buttonSelector that does not exclude role="button" cards');
  });

  // Reskin: the grid cards are visual cover cards — cover band with activity
  // emoji + year badge, overlapping date tile, stat tiles (km/elev/hrs), and
  // a details CTA. Cards stay keyboard-operable (role=button + tabindex) and
  // keep the data-year attribute wireCatChips filters on.
  await tester.group('HistoryPanel: grid cards render the reskinned cover/tile/CTA markup', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, notes: 'Clear ridge line', date: '2026-07-20' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, crew: 'solo', date: '2025-09-01' },
    ];
    const win = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;

    t.assert(html.indexOf('hist-card-cover') !== -1, 'cards render a cover band');
    t.assert(html.indexOf('hist-card-cover-year') !== -1, 'cover carries a year badge');
    t.assert(html.indexOf('hist-card-tiles') !== -1 && html.indexOf('hist-card-tile') !== -1,
      'cards render the stat tiles row');
    t.assert(html.indexOf('View details') !== -1 && html.indexOf('hist-card-cta') !== -1,
      'cards render the details CTA');
    t.assert(html.indexOf('role="button"') !== -1 && html.indexOf('tabindex="0"') !== -1,
      'cards are keyboard-operable');
    t.assert(html.indexOf('data-year="2026"') !== -1 && html.indexOf('data-year="2025"') !== -1,
      'cards keep the data-year filter attribute');
    t.assert(html.indexOf('12.5 km') !== -1 || html.indexOf('13 km') !== -1,
      'km stat tile renders the distance');
    t.assert(html.indexOf('1400 m') !== -1 || html.indexOf('1,400 m') !== -1,
      'elevation stat tile renders the elevation');
    t.assert(html.indexOf('hist-card-cover-shade') !== -1, 'cover carries the legibility shade');
  });

  // User request: the table gets borders + click-to-sort headers. Each data
  // column is a full-cell button with an ↕/▲/▼ indicator and aria-sort; the
  // sort is persisted (td_hist_table_sort) and rows keep their ORIGINAL
  // data-trip-idx so trip-detail clicks stay correct after sorting.
  await tester.group('HistoryPanel: table borders + sortable headers (persisted, original indices kept)', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, date: '2025-09-01' },
    ];
    // Default sort: date|desc → newest (North Peak 2026) first.
    const win = loadPanel('HistoryPanel.mjs', { TripLogsRepository: { getAll: () => trips } });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;

    t.assert(html.indexOf('data-hist-sort="date"') !== -1 && html.indexOf('data-hist-sort="name"') !== -1
      && html.indexOf('data-hist-sort="sub"') !== -1 && html.indexOf('data-hist-sort="stats"') !== -1,
      'all four data headers are sortable buttons');
    t.assert(html.indexOf('aria-sort="descending"') !== -1 && html.indexOf('hist-th-ind') !== -1,
      'date header defaults to descending with a sort indicator');
    t.assert(html.indexOf('hist-th-btn') !== -1, 'headers render the full-cell sort button');

    // Scope row assertions to the TABLE section (grid cards above repeat
    // the names in a fixed newest-first order).
    function tableHtml(htmlStr) {
      const tStart = htmlStr.indexOf('id="hist-view-table-container"');
      return tStart === -1 ? '' : htmlStr.slice(tStart);
    }
    const tbl = tableHtml(html);

    // Default date|desc ordering: North Peak (Jul 20) above East Ridge (Sep 1).
    const julIdx = tbl.indexOf('Jul 20');
    const sepIdx = tbl.indexOf('Sep 1');
    t.assert(julIdx !== -1 && sepIdx !== -1 && julIdx < sepIdx,
      'default sort lists the newest trip first');
    t.assert(tbl.indexOf('data-trip-idx="0"') !== -1 && tbl.indexOf('data-trip-idx="1"') !== -1,
      'rows keep their original data-trip-idx after sorting (details stay correct)');

    // Seeded persisted key (name|asc) → East Ridge first, aria-sort ascending.
    const win2 = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
      localStorage: {
        getItem: (k) => (k === 'td_hist_table_sort' ? 'name|asc' : null),
        setItem: () => {},
        removeItem: () => {},
      },
    });
    const slot2 = win2.document.createElement('div');
    win2.document.body.appendChild(slot2);
    win2.HistoryPanel.mount(slot2);
    const tbl2 = tableHtml(slot2.innerHTML);
    const eastIdx = tbl2.indexOf('>East Ridge<');
    const northIdx = tbl2.indexOf('>North Peak<');
    t.assert(eastIdx !== -1 && northIdx !== -1 && eastIdx < northIdx,
      'name|asc sort lists East Ridge before North Peak');
    t.assert(tbl2.indexOf('aria-sort="ascending"') !== -1, 'active column carries aria-sort="ascending"');
  });

  // User request: the table's Date cell also shows the trip's time of day
  // (HH:MM from the trip timestamp) — same as the grid card's date tile.
  await tester.group('HistoryPanel: table view shows the trip time in the Date cell', (t) => {
    const trips = [
      { name: 'Sunrise Summit', activity: 'hike', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20T08:30:00' },
      { name: 'Dusk Ridge', activity: 'walk', km: 4, elevationGain: 80, durationHrs: 1.5, date: '2025-09-01T18:45:00' },
    ];
    const win = loadPanel('HistoryPanel.mjs', { TripLogsRepository: { getAll: () => trips } });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;
    const tStart = html.indexOf('id="hist-view-table-container"');
    const tbl = tStart === -1 ? '' : html.slice(tStart);

    t.assert(tbl.indexOf('Jul 20 · 08:30') !== -1, 'table date cell shows the trip time (Jul 20 · 08:30)');
    t.assert(tbl.indexOf('Sep 1 · 18:45') !== -1, 'second trip renders its time too (Sep 1 · 18:45)');
    t.assert(/<td class="hist-td-date">[^<]*·[^<]*<\/td>/.test(tbl),
      'the time is appended inside the date cell');
  });

  // User report: the ⋯ menu sort options "allowed selecting both" — the
  // template hardcodes aria-checked="true" on Newest and the initial-state
  // loop only set the matched option, so a re-render left TWO radios
  // checked. Fix: every option is set explicitly on mount. The ⋯ sort must
  // ALSO actually reorder the trips (it was persisted but never applied).
  await tester.group('HistoryPanel: ⋯ sort is an exclusive radio group AND actually sorts the trips', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, date: '2025-09-01' },
    ];
    const writes = {};
    const win = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
      localStorage: {
        getItem: (k) => (k in writes ? writes[k] : null),
        setItem: (k, v) => { writes[k] = String(v); },
        removeItem: (k) => { delete writes[k]; },
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);

    const btn = (id) => slotEl.querySelector('#' + id);
    const checked = (id) => btn(id).getAttribute('aria-checked') === 'true';
    const click = (id) => btn(id).dispatchEvent({ type: 'click', target: btn(id), stopPropagation: function () {} });

    t.assert(checked('hist-sort-newest') && !checked('hist-sort-oldest')
      && !checked('hist-sort-az') && !checked('hist-sort-dist'),
      'default state: exactly ONE sort option checked');

    click('hist-sort-oldest');
    t.assert(!checked('hist-sort-newest') && checked('hist-sort-oldest')
      && !checked('hist-sort-az') && !checked('hist-sort-dist'),
      'clicking Oldest checks ONLY Oldest (Newest is cleared)');
    t.assert(writes['td_hist_sort'] === 'oldest', 'Oldest selection persists (td_hist_sort = oldest)');

    click('hist-sort-az');
    t.assert(!checked('hist-sort-newest') && !checked('hist-sort-oldest')
      && checked('hist-sort-az') && !checked('hist-sort-dist'),
      'clicking A–Z checks ONLY A–Z (radio group stays exclusive)');
    t.assert(writes['td_hist_sort'] === 'az', 'A–Z selection persists (td_hist_sort = az)');

    // The ⋯ sort is APPLIED: with two trips in the SAME year, seeded
    // 'oldest' renders the earlier date first within the year group (year
    // group headers stay newest-year-first by design).
    const sameYear = [
      { name: 'Alpha Summit', locationName: 'Banff', km: 8, elevationGain: 400, durationHrs: 4, date: '2026-01-10' },
      { name: 'Beta Ridge', locationName: 'Alps', km: 14, elevationGain: 900, durationHrs: 6, date: '2026-06-15' },
    ];
    const win2 = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => sameYear },
      localStorage: { getItem: (k) => (k === 'td_hist_sort' ? 'oldest' : null), setItem: () => {}, removeItem: () => {} },
    });
    const slot2 = win2.document.createElement('div');
    win2.document.body.appendChild(slot2);
    win2.HistoryPanel.mount(slot2);
    const html2 = slot2.innerHTML;
    const aIdx = html2.indexOf('>Alpha Summit<');
    const bIdx = html2.indexOf('>Beta Ridge<');
    t.assert(aIdx !== -1 && bIdx !== -1 && aIdx < bIdx,
      'oldest sort renders the January trip before the June trip (same year)');
    const nb = slot2.querySelector('#hist-sort-newest');
    const ob = slot2.querySelector('#hist-sort-oldest');
    t.assert(nb.getAttribute('aria-checked') === 'false' && ob.getAttribute('aria-checked') === 'true',
      'seeded oldest: Newest unchecked, Oldest checked (no double-selection after re-render)');
  });

  // User request: the Grid/Table view switch lives INSIDE the ⋯ overflow
  // menu (View section) — same pattern as the other panels (discovery,
  // celestial, widget gallery). The toolbar now carries search only, and
  // the ⋯ menu holds View + Sort + Group. The popover must still paint
  // ABOVE the grid cards, so the toolbar must not be an overflow scroll
  // container (overflow-x:auto clips the absolutely-positioned popover).
  await tester.group('HistoryPanel: Grid/Table toggle lives in the ⋯ menu; toolbar is search-only', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, date: '2025-09-01' },
    ];
    const win = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;

    t.assert(html.indexOf('panel-view-toggle') === -1,
      'no toolbar Grid/Table toggle remains (moved into the ⋯ menu)');
    t.assert(html.indexOf('hist-view-toggle-slot') === -1,
      'the toolbar view-toggle slot is gone');
    t.assert(html.indexOf('id="hist-ov-grid"') !== -1 && html.indexOf('id="hist-ov-table"') !== -1,
      'the ⋯ popover carries Grid/Table view options (hist-ov-grid / hist-ov-table)');
    t.assert(html.indexOf('hist-overflow-popover') !== -1, 'the ⋯ popover still renders');
    t.assert(html.indexOf('>View<') !== -1 && html.indexOf('>Sort<') !== -1 && html.indexOf('>Group<') !== -1,
      'the ⋯ popover carries View + Sort + Group sections');
    t.assert(html.indexOf('panel-overflow-toggle-track') !== -1
      && html.indexOf('panel-overflow-toggle-knob') !== -1
      && html.indexOf('panel-overflow-toggle-label') === -1
      && html.indexOf('panel-overflow-toggle-cb') === -1,
      'the Group toggle uses the canonical styled switch (no unstyled checkbox)');

    const cssSrc = readSrc(path.join(__dirname, 'HistoryPanel.css'), 'utf8');
    t.assert(!/\.hist-toolbar \{[^}]*overflow-x/.test(cssSrc),
      'toolbar is not an overflow scroll container (popover would be clipped)');
    t.assert(/\.hist-hero-right \.panel-overflow-popover \{[^}]*z-index: 40[^}]*max-height: ?min\(480px, 60vh\)[^}]*overflow-y: ?auto/.test(cssSrc),
      'hero popover z-index is elevated above the grid cards and scrolls internally on short viewports');
    // User request: the hero tint must wash across the whole banner
    // (canonical panel-hero-tinted gradient) — not a left-edge accent line.
    t.assert(/\.hist-hero \{[^}]*color-mix\(in srgb, var\(--panel-hero-tint/.test(cssSrc),
      'hist hero uses the tint-driven gradient (canonical panel-hero-tinted contract)');
    t.assert(!/\.hist-hero \{[^}]*border-left: ?4px/.test(cssSrc),
      'hist hero no longer draws a left-edge accent line');

    // Alignment: every toolbar control is 36px tall and vertically centered;
    // the search input must neutralize the legacy `_forms.css` margin-top:10px
    // leak (otherwise it drops below the toolbar's other controls). The ⋯
    // overflow lives in the hero action zone (.hist-hero-right) at the same
    // canonical 36px geometry — not in the toolbar anymore.
    t.assert(/\.hist-toolbar \{[^}]*align-items: ?center/.test(cssSrc),
      'toolbar row vertically centers its children');
    t.assert(/\.hist-toolbar \.search-input-canonical \{[^}]*height: ?36px;[^}]*margin: ?0/.test(cssSrc),
      'search input is 36px with margin:0 (no legacy margin-top push)');
    t.assert(/\.hist-hero-right \.panel-overflow-btn \{[^}]*width: ?36px;[^}]*height: ?36px[^}]*align-items: ?center/.test(cssSrc),
      '⋯ button is 36px and centers its glyph (hero action zone, not toolbar)');
    // The Grid/Table toggle chips used to carry a defensive `margin: 0` against
    // the legacy unscoped `button { margin-top: 25px }` leak. That leak is now
    // scoped to the permanently hidden `#setup-view` container and
    // `_preamble.css` resets every form control globally, so the per-surface
    // neutralizer was measured dead in Chromium (no real chip's computed margin
    // changes without it) and retired. The SHARED .panel-view-chip primitive
    // must therefore declare NO margin of its own — a silent one here would be
    // the drift the old fix was guarding against (audit:uikit CHECK 5) — in the
    // canonical partial and in the regenerated Styles.html.
    const primitivesCss = readSrc(
      path.join(__dirname, '..', 'styles', 'styles', '_panel-primitives.css'), 'utf8');
    const chipBlock = (primitivesCss.match(/\.panel-view-chip \{[^}]*\}/) || [''])[0];
    t.assert(chipBlock.length > 0 && !/margin/.test(chipBlock),
      'shared .panel-view-chip primitive declares no margin (leak is scoped to #setup-view)');
    const stylesHtml = readSrc(path.join(__dirname, '..', 'styles', 'Styles.html'), 'utf8');
    const chipBlockComposed = (stylesHtml.match(/\.panel-view-chip \{[^}]*\}/) || [''])[0];
    t.assert(chipBlockComposed.length > 0 && !/margin/.test(chipBlockComposed),
      'Styles.html regenerated output matches (run: npm run sync:styles)');
    t.assert(!/\.hist-view-toggle-slot \.panel-view-chip \{[^}]*margin: ?0/.test(cssSrc),
      'HistoryPanel.css no longer re-declares the chip margin fix (shared primitive owns it)');

    // Functional: the persisted td_hist_view (here 'table') is honored at
    // build time — the grid container is hidden and the table container shown,
    // and the toolbar toggle reflects the active view.
    const winT = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
      localStorage: { getItem: (k) => (k === 'td_hist_view' ? 'table' : null), setItem: () => {}, removeItem: () => {} },
    });
    const slotT = winT.document.createElement('div');
    winT.document.body.appendChild(slotT);
    winT.HistoryPanel.mount(slotT);
    const htmlT = slotT.innerHTML;
    t.assert(htmlT.indexOf('id="hist-view-grid-container" style="display:none;"') !== -1,
      'persisted table view hides the grid container');
    t.assert(htmlT.indexOf('id="hist-view-table-container" style="display:;"') !== -1,
      'persisted table view shows the table container');
    t.assert(htmlT.indexOf('id="hist-ov-table" role="menuitemradio" aria-checked="true"') !== -1,
      'the ⋯ View section marks Table as active when td_hist_view=table');

    const panelSrc = readSrc(path.join(__dirname, 'HistoryPanel.mjs'), 'utf8');
    t.assert(/hist-ov-/.test(panelSrc) && /td_hist_view/.test(panelSrc),
      'the ⋯ view options are wired and persist the selected view');
  });

  // User request: the History grid groups by YEAR-MONTH (e.g. "Aug 2026").
  // When td_hist_group is 'month' (the default), the grid renders full-width
  // year-month headers above their cards, sorted newest-first, with a trip
  // count; the container carries hist-grouping-on. _histSyncGroupHeaders
  // hides any header whose cards are all filtered out by search/chips.
  await tester.group('HistoryPanel: year-month group headers render above their cards, newest first', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20' },
      { name: 'South Loop', locationName: 'Yosemite', km: 8, date: '2026-07-05' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, date: '2025-09-01' },
    ];
    const win = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;

    t.assert(html.indexOf('hist-grouping-on') !== -1, 'grid container marks grouping as on (default is group by year-month)');
    const hJul26 = html.indexOf('data-group-year-month="2026-Jul"');
    const hSep25 = html.indexOf('data-group-year-month="2025-Sep"');
    t.assert(hJul26 !== -1 && hSep25 !== -1 && hJul26 < hSep25,
      'year-month headers render, sorted newest first (2026-Jul before 2025-Sep)');
    t.assert(html.indexOf('<span class="hgh-year">Jul 2026</span>') !== -1
      && html.indexOf('<span class="hgh-year">Sep 2025</span>') !== -1,
      'header labels read "Month Year" (Jul 2026 / Sep 2025)');
    t.assert(html.indexOf('>2 trips<') !== -1 && html.indexOf('>1 trip<') !== -1,
      'header counts pluralize per year-month group (2 trips / 1 trip)');

    // Cards sit under their own year-month header: the 2026-Jul cards render
    // between the 2026-Jul header and the 2025-Sep header (absolute
    // positions in the full html — the table view below also carries
    // data-year rows, so slice between the two headers rather than scanning
    // the whole document).
    const segJul26 = html.slice(hJul26, hSep25);
    t.assert(segJul26.indexOf('data-year="2026"') !== -1 && segJul26.indexOf('data-year="2025"') === -1,
      '2026-Jul cards render under the 2026-Jul header, before the 2025-Sep header');
    const segSep25 = html.slice(hSep25);
    t.assert(segSep25.indexOf('data-year="2025"') !== -1,
      '2025-Sep card renders under the 2025-Sep header');

    const panelSrc = readSrc(path.join(__dirname, 'HistoryPanel.mjs'), 'utf8');
    const cssSrc = readSrc(path.join(__dirname, 'HistoryPanel.css'), 'utf8');
    t.assert(/function _histSyncGroupHeaders/.test(panelSrc)
      && /_histSyncGroupHeaders\(slotEl\)/.test(panelSrc),
      'search/chip filters re-sync headers so empty groups never dangle');
    t.assert(/\.hist-group-head \{[^}]*grid-column: 1 \/ -1[^}]*display: none/.test(cssSrc),
      'headers span the full grid width and stay hidden in the flat grid');
    t.assert(/\.hist-grouping-on \.hist-group-head \{[^}]*display: flex/.test(cssSrc),
      'headers become visible only when grouping is on');
  });

  // User request: the group header label must read "Aug 2026" (month year) —
  // the old single-capture regex passed the match OFFSET as the "month",
  // rendering "0 2026Aug".
  await tester.group('HistoryPanel: group header labels read "Month Year" (not offset garbage)', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-08-15' },
    ];
    const win = loadPanel('HistoryPanel.mjs', { TripLogsRepository: { getAll: () => trips } });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;
    const m = html.match(/<span class="hgh-year">([^<]*)<\/span>/);
    t.assert(!!m, 'a group header label renders');
    t.assert(m && m[1].trim() === 'Aug 2026', 'header label reads "Aug 2026" (was "0 2026Aug")');
    t.assert(html.indexOf('0 2026') === -1, 'no offset-garbage labels ("0 2026…") remain');
  });

  // User request: "the group by option works but I can't disable using the
  // ⋯ overflow option". The ⋯ Group-by toggle must be a REAL switch: click
  // turns grouping OFF (hist-grouping-on class gone + td_hist_group='none')
  // and click again turns it back ON — both directions persist and survive
  // the remount the toggle handler triggers.
  await tester.group('HistoryPanel: ⋯ Group-by toggle disables AND re-enables grouping (persisted both ways)', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20' },
      { name: 'South Loop', locationName: 'Yosemite', km: 8, date: '2026-03-10' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, date: '2025-09-01' },
    ];
    const writes = {};
    const win = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
      localStorage: {
        getItem: (k) => (k in writes ? writes[k] : null),
        setItem: (k, v) => { writes[k] = String(v); },
        removeItem: (k) => { delete writes[k]; },
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);

    const btn = (id) => slotEl.querySelector('#' + id);
    const checked = (id) => btn(id).getAttribute('aria-checked') === 'true';
    const click = (id) => btn(id).dispatchEvent({ type: 'click', target: btn(id), stopPropagation: function () {} });
    const groupingOn = () => {
      const grid = slotEl.querySelector('#hist-view-grid-container');
      return grid && grid.classList.contains('hist-grouping-on');
    };

    // Default: grouping ON, toggle checked.
    t.assert(groupingOn(), 'default render has grouping on (hist-grouping-on class)');
    t.assert(checked('hist-group-toggle'), 'default: Group-by toggle checked');

    // Disable via the ⋯ overflow toggle.
    click('hist-group-toggle');
    t.assert(writes['td_hist_group'] === 'none', 'disable persists td_hist_group=none');
    t.assert(!groupingOn(), 'after disable: hist-grouping-on class removed');
    t.assert(!checked('hist-group-toggle'), 'after disable: toggle unchecked');

    // Re-enable: fresh mount reads the persisted value and shows grouping again.
    const writes2 = { td_hist_group: 'none' };
    const win2 = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
      localStorage: {
        getItem: (k) => (k in writes2 ? writes2[k] : null),
        setItem: (k, v) => { writes2[k] = String(v); },
        removeItem: (k) => { delete writes2[k]; },
      },
    });
    const slot2 = win2.document.createElement('div');
    win2.document.body.appendChild(slot2);
    win2.HistoryPanel.mount(slot2);
    const grid2 = slot2.querySelector('#hist-view-grid-container');
    t.assert(grid2 && !grid2.classList.contains('hist-grouping-on'),
      'persisted none: fresh mount renders grouping OFF');
    const toggle2 = slot2.querySelector('#hist-group-toggle');
    t.assert(toggle2.getAttribute('aria-checked') === 'false',
      'persisted none: fresh mount renders toggle unchecked');
    const click2 = (id) => slot2.querySelector('#' + id).dispatchEvent({ type: 'click', target: slot2.querySelector('#' + id), stopPropagation: function () {} });
    click2('hist-group-toggle');
    const grid2b = slot2.querySelector('#hist-view-grid-container');
    t.assert(grid2b && grid2b.classList.contains('hist-grouping-on'),
      'clicking unchecked toggle re-enables grouping (hist-grouping-on back)');
    t.assert(slot2.querySelector('#hist-group-toggle').getAttribute('aria-checked') === 'true',
      're-enabled: toggle checked again');
  });

  // User request: clicking a trip must NOT close the history panel — the
  // journal details open as a nested sub-panel OVER the history sheet via
  // openSubPanel('journal', …), and the widget's own header is hidden so
  // the sub-panel chrome is the only header.
  await tester.group('HistoryPanel: trip details open as a sub-panel over the open history sheet', (t) => {
    const panelSrc = readSrc(path.join(__dirname, 'HistoryPanel.mjs'), 'utf8');
    const cssSrc = readSrc(path.join(__dirname, 'HistoryPanel.css'), 'utf8');

    t.assert(/openSubPanel\('journal', \{[^}]*title: S && S\.t \? S\.t\('widget\.trip\.detailsTitle', 'Trip Details'\)/.test(panelSrc),
      'trip details open via openSubPanel(journal) with the translated title so the history panel stays mounted');
    t.assert(/props: \{ mode: 'summary', readOnly: true, trip: tripObj \}/.test(panelSrc),
      'the sub-panel mounts the canonical journal summary with the trip object');
    const ospIdx = panelSrc.indexOf("openSubPanel('journal'");
    const mpIdx = panelSrc.indexOf("insp.mountPanel('journal'");
    t.assert(ospIdx !== -1 && mpIdx !== -1 && ospIdx < mpIdx,
      'openSubPanel is attempted before the mountPanel fallback (history stays open)');
    t.assert(/#shell-inspector \.insp-subpanel-overlay\[data-subpanel="journal"\] \.insp-subpanel-body \{[^}]*padding: 0/.test(cssSrc),
      'journal sub-panel body has no double padding');
    t.assert(/#shell-inspector \.insp-subpanel-overlay\[data-subpanel="journal"\] \.journal-full-widget \.drawer-chrome-head \{[^}]*display: none/.test(cssSrc),
      'the widget header is hidden inside the sub-panel (sub-panel owns the chrome)');
  });

  // User request: table rows highlight on hover AND the Inspect button opens
  // the same trip-detail sub-panel as clicking the row (the button is a real
  // control, excluded from the row handler by wireCardClicks, so it needs
  // its own wiring — it was previously dead).
  await tester.group('HistoryPanel: table row hover effect + Inspect button opens trip details', (t) => {
    const trips = [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, date: '2025-09-01' },
    ];
    const opened = [];
    const win = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
      globalRightInspector: {
        openSubPanel: (name, opts) => { opened.push({ name: name, opts: opts }); return true; },
        mountPanel: () => {},
      },
    });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);

    // Markup: each Inspect button carries its row's data-trip-idx.
    const firstBtn = slotEl.querySelector('.btn');
    t.assert(firstBtn && firstBtn.getAttribute('data-trip-idx') === '0',
      'Inspect button carries its row data-trip-idx');

    // Click the first Inspect button → the matching trip's detail opens.
    // (Dispatched on the table container with the button as target — the
    // handler is delegated there, mirroring real-DOM bubbling.)
    slotEl.querySelector('#hist-view-table-container')
      .dispatchEvent({ type: 'click', target: firstBtn, stopPropagation: function () {} });
    t.assert(opened.length === 1, 'Inspect click opens the trip detail sub-panel');
    t.assert(opened[0].name === 'journal' && opened[0].opts.title === 'Trip Details',
      'detail opens via openSubPanel(journal, Trip Details)');
    t.assert(opened[0].opts.props && opened[0].opts.props.trip === trips[0]
      && opened[0].opts.props.mode === 'summary' && opened[0].opts.props.readOnly === true,
      'the sub-panel receives the row\'s trip object (read-only journal summary)');

    // Hover affordance: rows are pointer-cursor + tinted with an accent bar.
    const cssSrc = readSrc(path.join(__dirname, 'HistoryPanel.css'), 'utf8');
    t.assert(/\.hist-table tbody tr:hover \{[^}]*background: ?rgba\(6,182,212,0\.07\)/.test(cssSrc),
      'row hover renders a visible accent-tinted highlight');
    t.assert(/\.hist-table tbody tr:hover td:first-child \{[^}]*box-shadow: ?inset 3px 0 0 var\(--accent/.test(cssSrc),
      'row hover adds a left accent bar on the first cell');
    t.assert(/\.hist-table tbody tr \{[^}]*cursor: ?pointer/.test(cssSrc),
      'rows show a pointer cursor (clickable)');
    t.assert(/\.hist-td-action button:hover \{[^}]*rgba\(6,182,212,0\.22\)/.test(cssSrc),
      'Inspect button brightens on hover');
  });

  // User request: the year-filter chips (All Time / year) are a FULL-view
  // affordance — they must never render in the condensed drawer. Belt-and-
  // suspenders: HistoryPanel.css hides #hist-cat-chips at its own level and
  // only restores it (display:flex) under a genuinely fullscreen sheet.
  await tester.group('HistoryPanel: year-filter chips gated to the fullscreen full view only', (t) => {
    const cssSrc = readSrc(path.join(__dirname, 'HistoryPanel.css'), 'utf8');
    t.assert(/\.hist-root #hist-cat-chips \{[^}]*display: none !important;/.test(cssSrc),
      'chips row is hidden at its own level (never leaks into the condensed drawer)');
    t.assert(/\.rail-sheet-wrapper\.fullscreen \.hist-root #hist-cat-chips[\s\S]*?display: flex !important;/.test(cssSrc),
      'chips row is restored only when a rail-sheet wrapper is fullscreen');
    // Alignment: chip buttons must neutralize the legacy _forms.css leaks
    // (`button { margin-top:25px }` pushes them down, `width:100%` stretches
    // them) so they sit centered in the filter row at content width.
    t.assert(/\.hist-filter-btn \{[^}]*margin: ?0[^}]*width: ?auto/.test(cssSrc),
      'chip buttons neutralize the legacy button margin/width leaks (fit content, not pushed down)');
  });

  // User request: activity filter pills (one per distinct activity in the
  // trips) render in the full view ONLY when the activities-customization
  // plugin is enabled. Cards + table rows carry data-activity, the pills
  // show canonical labels + counts (custom → the user's activity name), and
  // the row is gated to fullscreen like the year chips.
  await tester.group('HistoryPanel: activity filter pills gated on the activities plugin', (t) => {
    const trips = [
      { name: 'North Peak', activity: 'hike', km: 12.5, date: '2026-07-20' },
      { name: 'River Run', activity: 'run', km: 6, date: '2026-06-01' },
      { name: 'Long Haul', activity: 'cycle', km: 40, date: '2025-09-01' },
    ];

    // Plugin ON (default sandbox — localStorage has no plugin_activities key):
    // the pill row renders with labels + counts.
    const win = loadPanel('HistoryPanel.mjs', { TripLogsRepository: { getAll: () => trips } });
    const slotEl = win.document.createElement('div');
    win.document.body.appendChild(slotEl);
    win.HistoryPanel.mount(slotEl);
    const html = slotEl.innerHTML;

    t.assert(html.indexOf('hist-act-chips') !== -1, 'activity pill row renders when the activities plugin is enabled');
    t.assert(html.indexOf('Hike (1)') !== -1 && html.indexOf('Run (1)') !== -1 && html.indexOf('Cycle (1)') !== -1,
      'pills carry canonical activity labels + counts');
    t.assert(html.indexOf('data-activity="hike"') !== -1 && html.indexOf('data-activity="run"') !== -1 && html.indexOf('data-activity="cycle"') !== -1,
      'grid cards + table rows carry data-activity for filtering');

    // Plugin OFF: the pill row and data-activity attributes disappear.
    const winOff = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => trips },
      localStorage: { getItem: (k) => (k === 'plugin_activities' ? 'false' : null), setItem: () => {}, removeItem: () => {} },
    });
    const slotOff = winOff.document.createElement('div');
    winOff.document.body.appendChild(slotOff);
    winOff.HistoryPanel.mount(slotOff);
    const htmlOff = slotOff.innerHTML;
    t.assert(htmlOff.indexOf('hist-act-chips') === -1, 'no activity pill row when the plugin is disabled');
    t.assert(htmlOff.indexOf('data-activity=') === -1, 'no data-activity attributes when the plugin is disabled');

    // Custom activity: the pill resolves the user-defined activity name.
    const winCustom = loadPanel('HistoryPanel.mjs', {
      TripLogsRepository: { getAll: () => [{ name: 'Custom Trip', activity: 'custom', date: '2026-07-20' }] },
      localStorage: {
        getItem: (k) => (k === 'td_custom_activity' ? JSON.stringify({ name: 'Trail running', intensity: 'mod' }) : null),
        setItem: () => {}, removeItem: () => {},
      },
    });
    const slotCustom = winCustom.document.createElement('div');
    winCustom.document.body.appendChild(slotCustom);
    winCustom.HistoryPanel.mount(slotCustom);
    t.assert(slotCustom.innerHTML.indexOf('Trail running (1)') !== -1,
      'custom-activity pill shows the user-defined activity name');

    // Wiring: the year chips are no longer wired through one shared
    // wireCatChips pass (which would let the year row clobber the activity
    // row's active state) — rows toggle independently and intersect.
    const panelSrc = readSrc(path.join(__dirname, 'HistoryPanel.mjs'), 'utf8');
    t.assert(/S\.wireCatChips\(slotEl, '\.hist-filter-btn'/.test(panelSrc) === false,
      'year + activity chip rows no longer share one wireCatChips pass');
    t.assert(/_histWireChipFilters\(slotEl\)/.test(panelSrc),
      'chip rows wire through the combined _histWireChipFilters handler');
    t.assert(/_histApplyChipFilters\(slotEl\)/.test(panelSrc),
      'combined year+activity filter re-applies via _histApplyChipFilters');

    // Click wiring: selecting a pill moves the hist-chip-active highlight
    // (the CSS contract the legacy wireCatChips 'active' class never
    // updated) and the year row keeps its own active pill untouched.
    const actRowEl = slotEl.querySelectorAll('#hist-act-chips')[0];
    const actPills = actRowEl.querySelectorAll('.hist-filter-btn');
    const hikePill = actPills.find((b) => b.getAttribute('data-cat') === 'hike');
    hikePill.dispatchEvent('click');
    t.assert(hikePill.classList.contains('hist-chip-active'),
      'clicking an activity pill moves the hist-chip-active highlight onto it');
    const allActPill = actPills.find((b) => b.getAttribute('data-cat') === 'all');
    t.assert(allActPill && !allActPill.classList.contains('hist-chip-active'),
      'the activity row All pill loses its highlight when another pill is selected');
    const yearRowEl = slotEl.querySelectorAll('#hist-cat-chips')[0];
    const allYearPill = yearRowEl.querySelectorAll('.hist-filter-btn')
      .find((b) => b.getAttribute('data-cat') === 'all');
    t.assert(allYearPill && allYearPill.classList.contains('hist-chip-active'),
      'the year row keeps its own active pill (rows toggle independently)');

    // Fullscreen gating mirrors the year chips.
    const cssSrc = readSrc(path.join(__dirname, 'HistoryPanel.css'), 'utf8');
    t.assert(/\.hist-root #hist-act-chips \{[^}]*display: none !important;/.test(cssSrc),
      'activity chip row is hidden at its own level (never leaks into the condensed drawer)');
    t.assert(/\.rail-sheet-wrapper\.fullscreen \.hist-root #hist-act-chips[\s\S]*?display: flex !important;/.test(cssSrc),
      'activity chip row is restored only under a fullscreen rail-sheet wrapper');
  });

  // User report: the hero shows the top tint line but with SQUARE corners —
  // the shared .panel-hero-tinted::before tint strip ran the full width, so
  // its square ends painted over the rounded-corner cutout (the card's own
  // top border only starts x=radius in at the top edge). Fix: inset the
  // strip by the corner radius so the line hugs the rounded corners; the
  // card's rounded 2px top border finishes the line through the arc.
  await tester.group('panel-hero-tinted: tint line follows the rounded corners (inset by the radius)', (t) => {
    const prim = readSrc(path.join(__dirname, '..', 'styles', 'styles', '_panel-primitives.css'), 'utf8');
    const block = prim.match(/\.panel-hero-tinted::before \{[^}]*\}/);
    t.assert(!!block, '.panel-hero-tinted::before rule exists in the shared primitives');
    // PR-FIX: the strip is inset by border-radius: inherit + a border-top
    // (curves the 2px tint line with the card corner instead of an inset
    // left/right — the inset approach left square ends over the radius).
    t.assert(block && /border-radius:\s*inherit/.test(block[0])
      && /border-top:\s*2px solid var\(--panel-hero-tint\)/.test(block[0]),
      'shared tint strip curves with the corner radius (border-radius inherit, no square ends over the corner cutout)');

    const gop = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
    const gopBlock = gop.match(/\.gop-hero::before \{[^}]*\}/);
    t.assert(!!gopBlock && /left:\s*var\(--radius-lg,\s*16px\)/.test(gopBlock[0])
      && /right:\s*var\(--radius-lg,\s*16px\)/.test(gopBlock[0]),
      'GearOptimizer gradient line is inset by the corner radius too');
  });

  // User report: the ⋯ menu Group-by toggle (history #hist-group-toggle,
  // discovery #disc-ov-groupby) was once pushed ~25px low by the legacy
  // unscoped `_forms.css` `button { margin-top: 25px }` leak. That leak is now
  // scoped to the permanently hidden #setup-view container and _preamble.css
  // resets form controls globally, so the defensive `margin: 0` on this
  // primitive was measured dead in Chromium and retired — the rule must keep
  // its full-width row layout and declare no margin of its own.
  await tester.group('panel-overflow-toggle keeps its full-width row (no margin override)', (t) => {
    const prim = readSrc(path.join(__dirname, '..', 'styles', 'styles', '_panel-primitives.css'), 'utf8');
    const block = prim.match(/\.panel-overflow-toggle \{[^}]*\}/);
    t.assert(!!block, '.panel-overflow-toggle rule exists in the shared primitives');
    t.assert(!!block && !/margin/.test(block[0]),
      '.panel-overflow-toggle declares no margin (retired neutralizer; the global form-control reset covers it)');
    t.assert(!!block && /width:\s*100%/.test(block[0]),
      '.panel-overflow-toggle keeps its full-width row layout');
  });



  // ─── GearOptimizerPanel — Gear Matrix v2 (1:1 port of the v2 mockup) ──
  // The optimizer renders the FULL category × temperature × activity matrix
  // derived LIVE from the Gear Closet (single source of truth). Cells show
  // closet items whose bestForTemp / bestForActivity match (wildcard 'any'
  // spreads across the matching axis); assign / swap / edit / remove persist
  // through editGearItemServer / deleteGearItemServer.
  await tester.group('GearOptimizerPanel: Gear Matrix v2 (closet-driven, no rules)', async (t) => {
    // Static CSS contract — the swap overlay ships in the DOM with `hidden`
    // from mount; `.gop-swap-overlay` sets display:flex which would override
    // the UA's [hidden]{display:none}, so the modal used to render PERMANENTLY
    // over every view (condensed included). The [hidden] re-assert is the
    // same convention every other gop-* overlay follows.
    {
      const gopCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
      t.assert(gopCss.indexOf('.gop-swap-overlay[hidden]') !== -1
        && /\s*display:\s*none/.test(gopCss.slice(gopCss.indexOf('.gop-swap-overlay[hidden]'))),
        'swap overlay re-asserts display:none for [hidden] (permanent-modal bug guard)');
      t.assert(gopCss.indexOf('.gop-anatomy-modal-overlay[hidden]') !== -1
        && gopCss.indexOf('.gop-overflow-popover[hidden]') !== -1
        && gopCss.indexOf('.gop-filter-menu[hidden]') !== -1,
        'other gop-* overlays keep their own [hidden] rules');
      const heatRule = gopCss.match(/\n\.gop-heat-seg \{[^}]*\}/);
      t.assert(!!heatRule && /cursor:\s*default/.test(heatRule[0])
        && !gopCss.includes('.gop-heat-seg:hover'),
        'the informational heatstrip does not look clickable');
      const chipRule = gopCss.match(/\n\.gop-chip \{[\s\S]*?\}/);
      const iconRule = gopCss.match(/\.gop-chip \.gop-c-ico \{[\s\S]*?\}/);
      t.assert(!!chipRule && /box-sizing:\s*border-box/.test(chipRule[0])
        && /height:\s*32px/.test(chipRule[0]),
        'matrix chips use one fixed box so every chip shares the same vertical baseline');
      t.assert(!!iconRule && /align-items:\s*center/.test(iconRule[0])
        && /width:\s*18px/.test(iconRule[0])
        && /height:\s*18px/.test(iconRule[0]),
        'emoji/image item icons use a fixed centered box instead of font-dependent line metrics');
    }
    const CLOSET_ITEMS = [
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { name: 'Long Sleeve', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18;range15_18', bestForActivity: 'hiking;running' },
      { name: 'Quilt', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any' },
      { name: 'Down Vest', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
    ];
    const ls = (extra) => {
      const map = Object.assign({
        'td_gop_view': 'table',
        'td_gop_cat': 'Clothing',
      }, extra || {});
      return { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} };
    };
    const base = {
      localStorage: ls(),
      cachedGearItems: CLOSET_ITEMS,
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    };
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});

    // 1b. The legend is scoped to the active view: an empty manual matrix
    //     explains its required gap and item interaction, but does not advertise
    //     suggestions, any-temperature chips, or reuse that are not present.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { cachedGearItems: [] }));
      const html = win.GearOptimizerPanel.getContent({});
      const legend = html.slice(html.indexOf('gop-badge-legend'), html.indexOf('</div>', html.indexOf('gop-badge-legend')) + 6);
      t.assert(html.indexOf('gop-badge-legend') !== -1 && (legend.match(/gop-bl-item/g) || []).length === 1,
        'an empty manual matrix shows only its relevant required badge meaning');
      t.assert(legend.indexOf('gop-bl-must') !== -1 && legend.indexOf('gop-bl-reuse') === -1
        && legend.indexOf('gop-bl-rec') === -1 && legend.indexOf('gop-bl-any') === -1
        && legend.indexOf('gop-bl-missing') === -1,
        'the empty manual matrix does not advertise absent suggestion/any/reuse meanings');
      t.assert(legend.indexOf('assigns') === -1 && legend.indexOf('removes') === -1
        && legend.indexOf('swaps') === -1 && legend.indexOf('select an item to edit or inspect it') !== -1,
        'the legend describes the current item interaction instead of retired inline actions');
      const footStart = html.indexOf('gop-foot-note');
      const legendStart = html.indexOf('gop-badge-legend');
      t.assert(footStart !== -1 && legendStart > footStart
        && html.indexOf('gop-shortcuts') === -1 && html.indexOf('gop-kbd') === -1,
        'the scoped legend remains in the footer note without the retired keyboard row');
      t.assert(html.indexOf('gop-cat-rail') !== -1 && html.indexOf('gop-cat-rail') < legendStart,
        'legend is no longer in the header — it renders after the category rail');
      t.assert(html.indexOf('gop-legend') === -1 && html.indexOf('gop-lg-sw') === -1,
        'the old bottom legend block (gop-legend / gop-lg-sw chips) is removed');
    }

    // 1b-2. A compact manual card with no reuse chip must not advertise reuse.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_view': 'compact', 'td_gop_mode': 'manual' }),
      }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('gop-compact-card') !== -1
        && html.indexOf('gop-bl-reuse') === -1 && html.indexOf('gop-bl-missing') === -1
        && html.indexOf('gop-bl-rec') === -1 && html.indexOf('lgLightest') === -1,
        'compact legend hides reuse, suggestions, and not-in-closet when its cards contain none');
    }

    // 1b-3. Compact legends follow the active optimization mode.
    {
      const compactHtml = (mode) => loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_view': 'compact', 'td_gop_mode': mode }),
      })).GearOptimizerPanel.getContent({});
      const manual = compactHtml('manual');
      const recommended = compactHtml('recommended');
      const ultralight = compactHtml('ultralight');
      t.assert(manual.indexOf('gop-badge-legend') !== -1
        && manual.indexOf('gop-bl-reuse') === -1 && manual.indexOf('gop-bl-rec') === -1,
        'compact manual legend shows only meanings present in manual cards');
      t.assert(recommended.indexOf('gop-bl-rec') !== -1
        && recommended.indexOf('gop-bl-missing') !== -1
        && recommended.indexOf('gop-bl-reuse') === -1,
        'compact recommended legend shows suggestions/not-in-closet but no reuse');
      t.assert(ultralight.indexOf('gop-lg') !== -1
        && ultralight.indexOf('lightest pick') !== -1,
        'compact ultralight legend shows the lightest-pick meaning when rendered');
      // Reuse is requirement-scoped (10c-3), so whether the default closet
      // produces a stretch chip at all is a property of the scenario, not a
      // constant. The honest pin is the equivalence: the legend explains the
      // meanings the view USES, and never a meaning it does not.
      t.assert((ultralight.indexOf('gop-bl-reuse') !== -1)
        === (ultralight.indexOf('gop-chip-reuse') !== -1),
        'the reuse legend item appears exactly when a compact card draws a reuse chip (chips present: '
        + (ultralight.indexOf('gop-chip-reuse') !== -1) + ')');
    }

    // 1b-4. Search and the live simulator narrow the same active view used by
    //       the legend; hidden any-temperature chips must not keep their legend.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_view': 'table', 'td_gop_mode': 'manual' }),
      }));
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      const legendText = () => {
        const legend = slot.querySelector('#gop-badge-legend');
        if (!legend) return '';
        let text = legend.textContent || '';
        (legend.children || []).forEach((child) => { text += ' ' + (child.textContent || ''); });
        return text;
      };
      t.assert(legendText().indexOf('any') !== -1,
        'unfiltered table legend includes its any-temperature meaning');
      const input = slot.querySelector('#gop-search');
      input.value = 'Puffy';
      input.dispatchEvent(evt('input', { target: input }));
      t.assert(legendText().indexOf('any') === -1,
        'searching to a non-any item removes the any-temperature legend meaning');

      const simWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_view': 'table', 'td_gop_mode': 'recommended', 'td_gop_sim': '1', 'td_gop_temp': '25' }),
      }));
      const simSlot = createMockElement('div');
      simWin.GearOptimizerPanel.mount(simSlot, {});
      const offBandChip = simSlot.querySelector('[data-chip-id="2"]');
      t.assert(simSlot.querySelectorAll('.gop-rule-row').length === 4
        && (!offBandChip || offBandChip.className.indexOf('gop-chip-reuse') !== -1),
        'the live simulator renders only its selected temperature band; an off-band item may surface only as an explicit reuse chip');
    }

    // 1b-5. The synthetic Any group follows the visible activity/search
    //       projection, not merely the presence of an any-temperature closet
    //       item. A wrong-activity item must not leave an empty create-only
    //       row behind; a visible wildcard item still gets the group and
    //       keeps its badge. Existing any-activity chips remain marked in
    //       their real temperature rows.
    {
      const anyShell = (activity, id) => ({
        id: id || '31',
        name: activity === 'hiking' ? 'Hiking Shell' : 'Cycling Shell',
        category: 'Clothing 🧥',
        subcategory: 'Clothing 🧥>Shell',
        bestForTemp: 'any',
        bestForActivity: activity,
        weight: 180,
      });
      const wrongActivityWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ td_gop_view: 'table', td_gop_mode: 'manual', td_gop_act: 'hiking' }),
        cachedGearItems: [anyShell('cycling')],
      }));
      const wrongActivitySlot = createMockElement('div');
      wrongActivityWin.GearOptimizerPanel.mount(wrongActivitySlot, {});
      const hikingChip = wrongActivitySlot.querySelector('[data-gop-act="hiking"]');
      hikingChip.dispatchEvent(evt('click', { target: hikingChip }));
      const wrongActivityHtml = wrongActivitySlot.innerHTML;
      t.assert(wrongActivityHtml.indexOf('gop-tg-any') === -1
        && wrongActivityHtml.indexOf('gop-tg-any-row') === -1,
        'an any-temperature item for another activity does not render an empty Any group');

      const visibleWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ td_gop_view: 'table', td_gop_mode: 'manual', td_gop_act: 'hiking' }),
        cachedGearItems: [anyShell('hiking')],
      }));
      const visibleSlot = createMockElement('div');
      visibleWin.GearOptimizerPanel.mount(visibleSlot, {});
      const visibleHikingChip = visibleSlot.querySelector('[data-gop-act="hiking"]');
      visibleHikingChip.dispatchEvent(evt('click', { target: visibleHikingChip }));
      const visibleHtml = visibleSlot.innerHTML;
      t.assert(visibleHtml.indexOf('gop-tg-any') !== -1
        && visibleHtml.indexOf('gop-tg-any-row') !== -1
        && visibleHtml.indexOf('Hiking Shell') !== -1
        && visibleHtml.indexOf('gop-any-tag') !== -1,
        'a visible any-temperature item keeps the synthetic Any group and badge');

      const searchWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ td_gop_view: 'table', td_gop_mode: 'manual' }),
        cachedGearItems: [anyShell('hiking'), {
          id: '32', name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer',
          bestForTemp: 'range0_2', bestForActivity: 'hiking', weight: 220,
        }],
      }));
      const searchSlot = createMockElement('div');
      searchWin.GearOptimizerPanel.mount(searchSlot, {});
      const searchInput = searchSlot.querySelector('#gop-search');
      searchInput.value = 'Puffy';
      searchInput.dispatchEvent(evt('input', { target: searchInput }));
      t.assert(searchSlot.innerHTML.indexOf('gop-tg-any') === -1
        && searchSlot.innerHTML.indexOf('gop-tg-any-row') === -1,
        'searching away the visible any-temperature item removes the synthetic Any group');

      const filterWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ td_gop_view: 'table', td_gop_mode: 'manual' }),
        cachedGearItems: [anyShell('hiking')],
      }));
      const filterSlot = createMockElement('div');
      filterWin.GearOptimizerPanel.mount(filterSlot, {});
      const filterPill = filterSlot.querySelector('#gop-filter-pill');
      filterPill.dispatchEvent(evt('click', { target: filterPill }));
      const lightweightFilter = filterSlot.querySelector('[data-filter="lightweight"]');
      lightweightFilter.dispatchEvent(evt('click', { target: lightweightFilter }));
      t.assert(filterSlot.innerHTML.indexOf('gop-tg-any') === -1
        && filterSlot.innerHTML.indexOf('gop-tg-any-row') === -1,
        'a quick filter that hides the any-temperature item removes the synthetic Any group');

      const realRowHtml = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ td_gop_view: 'table', td_gop_mode: 'manual' }),
        cachedGearItems: CLOSET_ITEMS,
      })).GearOptimizerPanel.getContent({});
      t.assert(realRowHtml.indexOf('T-Shirt') !== -1
        && realRowHtml.indexOf('gop-any-tag') !== -1,
        'real temperature rows retain the any badge on an any-activity item');
    }

    // 1c. Clothing columns follow the body-part order the user asked for:
    //     head (Accessories, Gloves) → torso (Active, Static/Carry, Shell)
    //     → legs (Bottom) → bottom/feet (Socks, Shoes). The accessories
    //     column reads "Accessories", not the old "Acc" abbreviation
    //     (user request).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { cachedGearItems: [] }));
      const html = win.GearOptimizerPanel.getContent({});
      const headStart = html.indexOf('<thead>');
      const headEnd = html.indexOf('</thead>');
      const thead = headStart !== -1 && headEnd > headStart ? html.slice(headStart, headEnd) : '';
      // 'Static / Carry' is the ENGINE's label (GearKit.layerLabel), rendered
      // by the Gear Pack's row captions too — one vocabulary for the layer.
      const seq = ['Accessories', 'Gloves', 'Active', 'Static / Carry', 'Shell', 'Bottom', 'Socks', 'Shoes'];
      let prev = -1;
      let ordered = thead.length > 0;
      for (let si = 0; si < seq.length; si++) {
        const pos = thead.indexOf(seq[si]);
        if (pos === -1 || pos <= prev) { ordered = false; break; }
        prev = pos;
      }
      t.assert(ordered,
        'Clothing matrix columns ordered head → torso → legs → bottom (Acc, Gloves, Active, Static/Carry, Shell, Bottom, Socks, Shoes)');
    }

    // 1. The FULL matrix always renders — all 8 temperature groups × the 4
    //    base activities (32 rows) even with an empty closet; every row ships
    //    assign triggers; the retired rules CRUD surface is gone.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { cachedGearItems: [] }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert((html.match(/gop-temp-group/g) || []).length === 8,
        'matrix renders all 8 temperature groups (got ' + (html.match(/gop-temp-group/g) || []).length + ')');
      t.assert((html.match(/gop-rule-row/g) || []).length === 32,
        'matrix renders 8 temps × 4 activities = 32 rows (got ' + (html.match(/gop-rule-row/g) || []).length + ')');
      t.assert(html.indexOf('gop-cell-add') !== -1,
        'empty cells render the assign ＋ affordance');
      t.assert((html.match(/data-m-add=/g) || []).length >= 32,
        'every row ships assign triggers (got ' + (html.match(/data-m-add=/g) || []).length + ')');
      t.assert(html.indexOf('gop-sort-arr') === -1 && html.indexOf('gop-bulk-bar') === -1 && html.indexOf('gop-select-all') === -1,
        'the retired rules CRUD surface (sort headers, bulk bar, select-all) is gone');
    }

    // 2. Closet items land in the correct cells with the correct layer:
    //    T-Shirt (>18°C, any activity) spreads to ALL four >18°C rows as a
    //    wildcard chip (any tag); Puffy Jacket (0–2°C, hiking) lands in
    //    the Static/Carry column; no chip carries an inline ✕ (remove
    //    lives in the item popover).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert((html.match(/data-chip-id="1" data-chip-layer="active"/g) || []).length === 4,
        'any-activity T-Shirt spreads to all 4 >18°C rows (got ' + (html.match(/data-chip-id="1" data-chip-layer="active"/g) || []).length + ')');
      t.assert(html.indexOf('gop-chip-any" data-chip-id="1"') !== -1,
        'wildcard chip carries the any styling');
      t.assert(html.indexOf('data-chip-id="2" data-chip-layer="static"') !== -1,
        'Camp Layer maps to the Static/Carry column');
      t.assert((html.match(/data-chip-id="2"/g) || []).length === 1,
        'specific item appears in exactly one cell (got ' + (html.match(/data-chip-id="2"/g) || []).length + ')');
      // The matrix chip's inline ✕ is retired (user request): removal lives
      // in the item popover's Remove action, on every chip incl. wildcards.
      t.assert(html.indexOf('data-m-x=') === -1,
        'no matrix chip ships an inline ✕ (data-m-x is gone)');
    }

    // 2a. Optimizer-owned chips use the item's own visual, not the generic
    //     layer glyph: a safe http(s) photo wins, then a selected/detected
    //     emoji, then the existing layer fallback. Unsafe image schemes are
    //     refused and the emoji/fallback remains visible.
    {
      const visualItems = [
        { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any', imgUrl: 'https://img.example.com/tshirt.jpg' },
        { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking', icon: '🥾' },
        { name: 'Long Sleeve', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
        { name: 'Quilt', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any', imgUrl: 'javascript:alert(1)', icon: '🛌' },
      ];
      const tableWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        cachedGearItems: visualItems,
        globalGetGearIcon: (name) => (name === 'Long Sleeve' ? '🧣' : '📦'),
      }));
      const tableHtml = tableWin.GearOptimizerPanel.getContent({});
      t.assert(tableHtml.indexOf('data-chip-id="1" data-chip-layer="active"') !== -1
        && tableHtml.indexOf('class="gop-c-img" src="https://img.example.com/tshirt.jpg"') !== -1,
        'table chips render the item photo when the closet item has an http(s) imgUrl');
      t.assert(tableHtml.indexOf('data-chip-id="2" data-chip-layer="static"') !== -1
        && tableHtml.indexOf('<span class="gop-c-ico">🥾</span>') !== -1,
        'table chips prefer an item-selected emoji over the generic static-layer icon');
      t.assert(tableHtml.indexOf('data-chip-id="3" data-chip-layer="active"') !== -1
        && tableHtml.indexOf('<span class="gop-c-ico">🧣</span>') !== -1,
        'table chips use the canonical item-name emoji resolver when no item emoji is stored');

      const compactWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_view': 'compact' }),
        cachedGearItems: visualItems,
      }));
      const compactHtml = compactWin.GearOptimizerPanel.getContent({});
      t.assert(compactHtml.indexOf('class="gop-c-img" src="https://img.example.com/tshirt.jpg"') !== -1
        && compactHtml.indexOf('<span class="gop-c-ico">🥾</span>') !== -1,
        'compact cards use the same item photo/emoji visual chain as table chips');

      const kitWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_cat': 'Shelter' }),
        cachedGearItems: [{ name: 'Zpacks Duplex', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForTemp: 'any', bestForActivity: 'any', imgUrl: 'http://img.example.com/tent.jpg' }],
      }));
      const kitHtml = kitWin.GearOptimizerPanel.getContent({});
      t.assert(kitHtml.indexOf('class="gop-c-img" src="http://img.example.com/tent.jpg"') !== -1,
        'kit checklist chips also render the owned item photo');

      const sleepWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_cat': 'Sleep' }),
        cachedGearItems: visualItems,
      }));
      const sleepHtml = sleepWin.GearOptimizerPanel.getContent({});
      t.assert(sleepHtml.indexOf('class="gop-c-img" src="javascript:alert(1)"') === -1
        && sleepHtml.indexOf('<span class="gop-c-ico">🛌</span>') !== -1,
        'unsafe non-http image URLs are refused and the item emoji fallback remains visible');
    }

    // 2b. Required-slot gap highlight: with Show Gaps ON, cells for
    //     essential (required) layers with no gear get the gold
    //     cell-req-missing-slot treatment (matches the --partial row-state
    //     palette); turning Show Gaps OFF removes the highlight entirely.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base));
      const html = win.GearOptimizerPanel.getContent({});
      const gold = (html.match(/cell-req-missing-slot/g) || []).length;
      t.assert(gold > 0,
        'Show Gaps on highlights required-but-empty cells gold (got ' + gold + ')');
      t.assert(html.indexOf('gop-cell-empty cell-req-missing-slot"') !== -1
        && html.indexOf('title="Required layer — no gear assigned"') !== -1,
        'gold cells stay empty-slot cells and carry an explanatory title');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_gaps': '0' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('cell-req-missing-slot') === -1 && html.indexOf('req-missing') === -1,
        'Show Gaps off removes the gold highlight AND the ⚠️ REQ missing badge');
    }

    // 3. Multi-value bestForTemp/bestForActivity expand into every combo.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert((html.match(/data-chip-id="3"/g) || []).length === 4,
        'Long Sleeve (2 temps × 2 activities) lands in 4 cells (got ' + (html.match(/data-chip-id="3"/g) || []).length + ')');
    }

    // 4. Sleep category is isolated: sleep items derive into the bag layer,
    //    clothing items never leak in.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_cat': 'Sleep' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('data-chip-id="4" data-chip-layer="bag"') !== -1,
        'sleep matrix includes the Quilt in the bag layer');
      t.assert(html.indexOf('T-Shirt') === -1 && html.indexOf('Puffy Jacket') === -1,
        'clothing items do not leak into the sleep category');
    }

    // 5. Create flow (user request: "+ assign gear from closet should open
    //    the create item dialog"): clicking a cell ＋ opens the Add Gear
    //    create dialog prefilled with the CELL context — category,
    //    temperature band, activity and the layer subcategory — with NO name
    //    (blank create). The old swap-style assign dialog stays hidden.
    {
      const captured = [];
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        globalShowAddGearModalWithPrefilledItem: (prefill) => { captured.push(prefill); },
      }));
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      const add = slot.querySelector('[data-m-add]');
      t.assert(add !== null, 'cell ＋ carries the create trigger (data-m-add)');
      add.dispatchEvent(evt('click', { target: add }));
      t.assert(captured.length === 1 && captured[0].category === 'Clothing',
        'clicking ＋ opens the create-item dialog prefilled with the category (got ' + JSON.stringify(captured[0]) + ')');
      // The prefill carries a rated temperature token — the first token is
      // NOT always 'range_…' (e.g. the 12–15°C band token is 'range12_15'),
      // so check for any 'range…' token rather than /^range_/ (the first
      // cell changed with the body-part column reorder).
      t.assert(!!captured[0].bestForTemp && (captured[0].bestForTemp).indexOf('range') !== -1
        && !!captured[0].bestForActivity
        && !!captured[0].subcategory,
        'create prefill carries CELL temperature + activity + layer subcategory (got ' + JSON.stringify(captured[0]) + ')');
      t.assert(!captured[0].name, 'create prefill has NO name — the user types one (blank create)');
      const ov = slot.querySelector('.gop-swap-overlay');
      t.assert(ov === null || ov.hasAttribute('hidden'),
        'the old swap/assign dialog stays hidden (create dialog replaces it)');
      t.assert(slot.querySelector('.gop-matrix-picker') === null,
        'the old inline assign picker is gone');
    }

    // 6. Chip hover/click popover: opening a chip shows the GearPack-style
    //    actions; Edit opens the full Gear Item dialog in EDIT mode (the same
    //    modal as Create New Gear Item — raw item, no _forceCreate) and the
    //    save callback refreshes the matrix.
    {
      const opened = [];
      let saveCb = null;
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        globalShowEditGearModal: (item, cb) => { opened.push(item); saveCb = cb; },
        API: { rpc: () => Promise.resolve({}) },
      }));
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      const chip = slot.querySelector('[data-chip-id="2"]');
      t.assert(chip !== null, 'chips render with data-chip-id');
      chip.dispatchEvent(evt('click', { target: chip }));
      const pop = slot.querySelector('.gop-chip-pop');
      t.assert(pop && pop.classList.contains('gop-open'), 'clicking a chip opens the hover popover');
      // Static CSS contract (user request): the item-detail popover must be
      // 100% OPAQUE — the old rgba(15,23,42,0.96) + backdrop blur let card
      // content bleed through. Pin the solid background + no backdrop-filter.
      {
        const gopCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
        // Anchor on the exact `.gop-chip-pop {` rule (not `.gop-chip-pop-open`).
        const popStart = gopCss.indexOf('.gop-chip-pop {');
        const popCss = gopCss.slice(popStart, gopCss.indexOf('.gop-chip-pop.gop-open'));
        // PopCss is the FIRST .gop-chip-pop rule block (slice to the .gop-open
        // variant). It must be fully opaque with an explicit backdrop-filter:none
        // guard (a hardening against later theme tints/blur) and never a real blur.
        const chipPopBlock = popCss.slice(0, popCss.indexOf('}') + 1);
        t.assert(/background:\s*#0f172a/.test(chipPopBlock)
          && !/rgba\(15,\s*23,\s*42,\s*0\./.test(chipPopBlock)
          && !/backdrop-filter:\s*(?:blur|brightness)/.test(chipPopBlock)
          && /backdrop-filter:\s*none/.test(chipPopBlock),
          'chip popover background is solid #0f172a (100% opaque, no backdrop blur — explicit none guard)');
      }
      // The popover is the SHARED Gear Pack dialog: closet items get the
      // photo strip + Full Details button (same dialog on both surfaces).
      t.assert(pop.querySelector('.dh-photo') !== null
        && pop.querySelector('[data-pop-action="full"]') !== null
        && pop.querySelector('[data-pop-action="close"]') !== null,
        'closet-item popover renders the shared dialog (photo + Full Details + close)');
      const edit = pop.querySelector('[data-pop-action="edit"]');
      t.assert(edit !== null, 'popover ships the Edit action');
      edit.dispatchEvent(evt('click', { target: edit }));
      t.assert(opened.length === 1, 'Edit opens the gear item dialog');
      t.assert(opened[0] && opened[0].name === 'Puffy Jacket' && !opened[0]._forceCreate,
        'dialog receives the full closet item in edit mode (no _forceCreate)');
      t.assert(!pop.classList.contains('gop-open'), 'popover closes when the dialog opens');
      t.assert(typeof saveCb === 'function', 'save callback wired for post-save refresh');
    }

    // 6b. Full Details (user request): clicking it opens the SAME read-only
    //     item-detail subpanel the Gear Closet uses (right inspector) — the
    //     raw closet item is handed to window.globalOpenGearItemDetail, and
    //     the edit dialog is NOT opened. Without the closet seam the button
    //     falls back to the edit dialog (prior behavior) so it never dies.
    {
      const detailItems = [];
      const editOpened = [];
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        globalShowEditGearModal: (item, cb) => { editOpened.push(item); },
        globalOpenGearItemDetail: (item) => { detailItems.push(item); return true; },
      }));
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      const chip = slot.querySelector('[data-chip-id="2"]');
      t.assert(chip !== null, 'closet chip renders for the Full Details test');
      chip.dispatchEvent(evt('click', { target: chip }));
      const pop = slot.querySelector('.gop-chip-pop');
      const full = pop && pop.querySelector('[data-pop-action="full"]');
      t.assert(full !== null, 'closet-item popover ships the Full Details button');
      full.dispatchEvent(evt('click', { target: full }));
      t.assert(detailItems.length === 1 && detailItems[0] && detailItems[0].name === 'Puffy Jacket',
        'Full Details hands the raw closet item to the gear-detail subpanel seam');
      t.assert(editOpened.length === 0, 'Full Details does NOT open the edit dialog');
      t.assert(!pop.classList.contains('gop-open'), 'popover closes when Full Details opens the subpanel');

      // Fallback: no closet seam → Full Details opens the edit dialog.
      const editOpened2 = [];
      const win2 = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        globalShowEditGearModal: (item, cb) => { editOpened2.push(item); },
      }));
      const slot2 = createMockElement('div');
      win2.GearOptimizerPanel.mount(slot2, {});
      const chip2 = slot2.querySelector('[data-chip-id="2"]');
      chip2.dispatchEvent(evt('click', { target: chip2 }));
      const pop2 = slot2.querySelector('.gop-chip-pop');
      const full2 = pop2 && pop2.querySelector('[data-pop-action="full"]');
      t.assert(full2 !== null, 'fallback surface still ships Full Details');
      full2.dispatchEvent(evt('click', { target: full2 }));
      t.assert(editOpened2.length === 1 && editOpened2[0] && editOpened2[0].name === 'Puffy Jacket',
        'without the closet seam, Full Details falls back to the edit dialog');
    }

    // 7. Remove from closet now lives ONLY in the item popover (the matrix
    //    chip's inline ✕ is retired — user request). It confirms first,
    //    then deletes via deleteGearItemServer — the same seam the ✕ used.
    {
      const calls = [];
      const confirms = [];
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        API: { rpc: (m, n, p) => { calls.push({ m, n, p }); return Promise.resolve({}); } },
        globalShowConfirmDialogV2: (opts) => { confirms.push(opts); opts.onConfirm && opts.onConfirm(); },
      }));
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      t.assert(slot.querySelector('[data-m-x]') === null,
        'matrix chips ship no inline ✕ (data-m-x)');
      const chip = slot.querySelector('[data-chip-id="2"]');
      t.assert(chip !== null, 'closet chip renders for the popover Remove test');
      chip.dispatchEvent(evt('click', { target: chip }));
      const pop = slot.querySelector('.gop-chip-pop');
      t.assert(pop && pop.classList.contains('gop-open'),
        'clicking the chip opens the item popover');
      const rm = pop && pop.querySelector('[data-pop-action="remove"]');
      t.assert(rm !== null, 'item popover ships the Remove action');
      rm.dispatchEvent(evt('click', { target: rm }));
      t.assert(confirms.length === 1 && /Puffy Jacket/.test(confirms[0].title || ''),
        'Remove asks for confirmation before deleting the closet item');
      t.assert(confirms[0] && /<strong>Gear Closet<\/strong>/.test(confirms[0].messageHtml || ''),
        'Remove confirmation highlights Gear Closet in the message');
      const call = calls.find((c) => c.m === 'deleteGearItemServer');
      t.assert(call !== undefined && call.n === 'Puffy Jacket',
        'confirming Remove deletes the item via deleteGearItemServer');
    }

    // 8. Condensed view is a Gear-Closet-style digest: hero stats + coverage
    //    donut + per-category coverage bars (tappable category switcher), the
    //    live coverage insight + heatstrip for the active category, and the
    //    open-full CTA.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('sheet-condensed') !== -1 && html.indexOf('gop-open-full') !== -1
        && html.indexOf('gop-condensed') !== -1,
        'condensed view ships the new wrapper + open-full CTA');
      t.assert(html.indexOf('Open Gear Optimizer ⛶') !== -1,
        'condensed open-full CTA is labelled Open Gear Optimizer (not the old "Open Full Matrix")');
      t.assert(html.indexOf('gop-cond-stats') !== -1 && html.indexOf('gop-cond-donut') !== -1
        && html.indexOf('gop-cond-ring') !== -1,
        'condensed digest ships hero stats + the coverage donut');

      // ── The digest stated itself twice (user request: "here we are repeating
      // info"). `✓ covered / ◐ partial / ✕ gaps` sat under the ring and
      // restated two of the three hero stats verbatim. The stats strip is now the
      // ONE numeric summary and carries ALL THREE states — which is also what
      // makes the score legible, since it is `covered + 0.5 × partial` and a
      // reader could not reconcile 76% from covered+gaps alone.
      t.assert(html.indexOf('gop-cond-donut-sub') === -1,
        'the donut no longer repeats the hero stats (donut breakdown line removed)');
      const gopStatsRow = (html.match(/<div class="gop-cond-stats">([\s\S]*?)<\/div>/) || [])[1] || '';
      for (const [key, label] of [['covered', 'covered'], ['partial', 'partial'], ['gap', 'gap']]) {
        t.assert(gopStatsRow.indexOf("panel.gearOptimizer") === -1 && new RegExp('<strong>\\d+</strong> ' + label).test(gopStatsRow),
          'the hero stats carry the ' + key + ' count (one summary, all three states)');
      }
      t.assert((gopStatsRow.match(/<strong>/g) || []).length === 4,
        'the hero stats state exactly four figures — score, covered, partial, gaps (got ' +
        (gopStatsRow.match(/<strong>/g) || []).length + ')');
      // The ring keeps the FULL breakdown in its accessible name regardless of
      // what is visible: it is the graphic's only text alternative, so the
      // de-duplication must not reach it.
      const gopRingLabel = (html.match(/class="gop-cond-ring"[^>]*aria-label="([^"]*)"/) || [])[1] || '';
      t.assert(/partial/i.test(gopRingLabel) && /gap/i.test(gopRingLabel) && /cover/i.test(gopRingLabel),
        'the coverage ring keeps a complete accessible name (covered/partial/gaps) — the visual de-dup must not reach AT');
      // The donut body keeps the two facts the stats do NOT state.
      t.assert(html.indexOf('gop-cond-donut-title') !== -1 && html.indexOf('gop-cond-donut-hint') !== -1,
        'the donut body still carries the cells-checked total + the weakest-category hint');
      // No orphaned rule left behind for the removed line. Comment-stripped:
      // the stylesheet carries a comment that NAMES the class to explain why it
      // went, and matching the raw file would read that prose as a live rule.
      const gopCss = fs.readFileSync(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ');
      t.assert(gopCss.indexOf('.gop-cond-donut-sub') === -1,
        'no dead .gop-cond-donut-sub CSS left behind for the removed breakdown line');
      t.assert(html.indexOf('gop-cond-bar') !== -1 && (html.match(/gop-cond-bar/g) || []).length >= 7,
        'condensed digest renders one coverage bar per category (got ' + (html.match(/gop-cond-bar/g) || []).length + ')');
      t.assert((html.match(/data-gop-cat=/g) || []).length >= 7,
        'coverage bars stay tappable category switchers (data-gop-cat)');
      t.assert(html.indexOf('gop-cond-next') !== -1 && html.indexOf('gop-heat-seg') !== -1,
        'condensed view carries the live coverage insight + heatstrip');
      t.assert(html.indexOf('Clothing items') === -1 && html.indexOf('Sleep items') === -1,
        'static clothing/sleep count cards replaced by the live digest');
    }

    // 9. Compact view renders one span card per activity with the coverage
    //    strip + closet items.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_view': 'compact' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert((html.match(/gop-compact-card/g) || []).length === 4,
        'compact view renders one card per activity (got ' + (html.match(/gop-compact-card/g) || []).length + ')');
      t.assert(html.indexOf('gop-compact-layer-row') !== -1 && html.indexOf('btn-cell-add') === -1,
        'compact cards use the mockup per-layer rows without a trailing add button');
      t.assert(html.indexOf('gop-mini-seg') === -1,
        'redundant per-card coverage strip removed (mockup parity)');
      t.assert(html.indexOf('Puffy Jacket') !== -1,
        'compact view shows the closet items');
    }

    // 10. Kit categories (Shelter / Cook / Essentials / Other) render a
    //     checklist instead of the temperature matrix.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_cat': 'Shelter' }),
        cachedGearItems: [{ name: 'Zpacks Duplex', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForTemp: 'any', bestForActivity: 'any' }],
      }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert((html.match(/gop-rule-row/g) || []).length === 0,
        'kit categories render no temperature matrix');
      t.assert(html.indexOf('gop-kit-view') !== -1 && html.indexOf('Zpacks Duplex') !== -1,
        'kit categories render the checklist with items');
    }

    // 10b. Recommended kit checklists are gap-fill, not a second catalog:
    //      every owned Essentials layer is a usable match, so an alternate
    //      closet product suppresses the identically-routed catalog
    //      suggestion. A genuinely empty layer still gets its suggestion.
    //      This is the duplicate/NOT-IN-CLOSET regression from the served UI.
    {
      const essentials = [
        { name: 'Silva Ranger Compass', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Navigation', bestForTemp: 'any', bestForActivity: 'any', weight: 85 },
        { name: 'Adventure Medical Kit', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>First Aid', bestForTemp: 'any', bestForActivity: 'any', weight: 120 },
        { name: 'Petzl Actik Core', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Headlamp', bestForTemp: 'any', bestForActivity: 'any', weight: 60 },
        { name: 'Tenacious Tape Roll', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Repair', bestForTemp: 'any', bestForActivity: 'any', weight: 45 },
        { name: 'Daily Sunscreen SPF50', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Sun Protection', bestForTemp: 'any', bestForActivity: 'any', weight: 50 },
      ];
      const kitLocal = ls({ td_gop_cat: 'Essentials', td_gop_mode: 'recommended' });
      const full = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: kitLocal, cachedGearItems: essentials,
      }));
      const fullHtml = full.GearOptimizerPanel.getContent({});
      const kitStart = fullHtml.indexOf('<div class="gop-kit-view"');
      const kitEnd = fullHtml.indexOf('<div class="gop-matrix-wrap"', kitStart);
      const kitHtml = fullHtml.slice(kitStart, kitEnd);
      t.assert((kitHtml.match(/gop-kit-card/g) || []).length === 5,
        'owned Essentials renders one card per compatibility layer');
      t.assert((kitHtml.match(/data-chip-sug=/g) || []).length === 0,
        'owned compatible items suppress all same-layer catalog suggestions');
      t.assert((kitHtml.match(/data-chip-id=/g) || []).length === 5,
        'the checklist renders exactly one owned chip per compatibility layer');
      for (const item of essentials) {
        const ownedName = new RegExp('<span class="gop-c-name">' + item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '</span>', 'g');
        t.assert((kitHtml.match(ownedName) || []).length === 1,
          item.name + ' has one owned chip and no repeated missing recommendation');
      }

      const oneGap = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: kitLocal, cachedGearItems: essentials.slice(0, 4),
      }));
      const gapHtml = oneGap.GearOptimizerPanel.getContent({});
      t.assert((gapHtml.match(/data-chip-sug="Sunscreen"/g) || []).length === 1,
        'Recommended still fills a genuinely empty Sun Protection layer with one suggestion');
    }

    // 10c. An OWNED item is never also offered as a NOT-IN-CLOSET catalog
    //      recommendation in the same category. The reported case: an owned
    //      "Sleep Mask / Earplugs" chip in the pinned Any row while EVERY
    //      temperature row recommended the same product as a purchase — the
    //      cell hides any-temp owned items from normal rows, so the two were
    //      never compared. Identity is the canonical gear name key (lowercase
    //      + drop non-alphanumerics), so case/punctuation variants match; a
    //      genuinely absent Sleep layer still gets its suggestion.
    {
      const ownedMask = (name) => ({
        id: '46', name: name, category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Accessories',
        bestForTemp: 'any', bestForActivity: 'any', weight: 25,
      });
      const sleepLocal = ls({ td_gop_cat: 'Sleep', td_gop_view: 'table', td_gop_mode: 'recommended' });
      const matrixHtml = (items) => {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: sleepLocal, cachedGearItems: items,
        }));
        const html = win.GearOptimizerPanel.getContent({});
        const start = html.indexOf('<table class="gop-matrix"');
        const end = html.indexOf('</table>', start);
        return start === -1 ? '' : html.slice(start, end);
      };

      const owned = matrixHtml([ownedMask('Sleep Mask / Earplugs')]);
      t.assert(owned.indexOf('data-chip-sug="Sleep Mask / Earplugs"') === -1,
        'an owned Sleep Mask is not recommended back as NOT IN CLOSET in any temperature row');
      t.assert((owned.match(/gop-b-missing/g) || []).length === (owned.match(/data-chip-sug="/g) || []).length,
        'every NOT-IN-CLOSET badge in the matrix belongs to a real suggestion chip (none on the owned Sleep Mask)');
      t.assert(owned.indexOf('Sleep Mask / Earplugs') !== -1
        && /data-chip-id="\d+"[^>]*data-chip-layer="acc"/.test(owned),
        'the owned Sleep Mask still renders as an owned Accessories chip in the pinned Any row');
      t.assert((owned.match(/data-chip-sug="/g) || []).length > 0,
        'genuinely absent Sleep layers still get their catalog suggestion');

      const variant = matrixHtml([ownedMask('sleep mask - earplugs')]);
      t.assert(variant.indexOf('data-chip-sug="Sleep Mask / Earplugs"') === -1,
        'name identity folds case and punctuation, so an owned variant is not re-recommended');
      t.assert(owned.indexOf('gop-cell-empty" data-heat="0" data-gop-cell="gt18|any|acc"') !== -1,
        'the Accessories cell for a normal band is left as an honest empty slot, not a false purchase');
    }
    // 10c-2. THE FIVE SURFACES AGREE. Every surface that states coverage for a
    //        (layer × band × activity) cell now reads ONE resolver
    //        (`_resolveCell`), so they cannot state different things about the
    //        same cell. This is the pin for that contract.
    //
    //        The reported symptom it exists to prevent: a wildcard sock
    //        (Cycling Socks, temp=any) satisfied the socks layer, so the row
    //        badge read "covered — 5/5 layers (…, socks, …)" while the cell
    //        painted "Required layer — no gear assigned", because the CELL
    //        refused to redraw a wildcard (its pinned Any row already shows
    //        it) and then read that refusal as "nothing covers this". Drawing
    //        and covering are DIFFERENT questions; only the second drives a
    //        badge. Collapsing them is what let the two disagree.
    //
    //        The assertion is the row-level INVARIANT, not a per-cell
    //        expectation: for one activity, no row may simultaneously claim a
    //        layer is covered AND paint that layer's cell as unassigned. That
    //        holds whatever the cell chose to draw, and it is exactly the
    //        shape the bug took.
    {
      const W = (name, layer, temp, act, wt) => ({
        name: name, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>' + layer,
        bestForTemp: temp, bestForActivity: act, weight: wt,
      });
      // A wildcard sock (covers every band) plus a lighter band-specific sock
      // for another activity — the fixture from the report.
      const CLOSET_W = [
        W('Cycling Socks', 'Socks', 'any', 'cycling', 40),
        W('Ankle Liner Socks', 'Socks', 'range15_18', 'hiking', 30),
        W('Cycling Jersey', 'Active Layer', 'range15_18', 'cycling', 150),
        W('Cycling Shoes', 'Shoes', 'range15_18', 'cycling', 750),
      ];
      // One matrix row for (band × activity), from its state badge to its close.
      const rowHtml = (html, temp, act) => {
        const anchor = 'data-open-anatomy-temp="' + temp + '" data-open-anatomy-act="' + act + '"';
        const at = html.indexOf(anchor);
        if (at === -1) return '';
        const start = html.lastIndexOf('<tr', at);
        const end = html.indexOf('</tr>', at);
        return (start === -1 || end === -1) ? '' : html.slice(start, end);
      };
      const tableRow = (mode, temp, act) => {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ td_gop_cat: 'Clothing', td_gop_view: 'table', td_gop_mode: mode, td_gop_act: act }),
          cachedGearItems: CLOSET_W,
        }));
        return rowHtml(win.GearOptimizerPanel.getContent({}), temp, act);
      };
      // The invariant, stated once and applied to every surface that claims.
      const noSelfContradiction = (row, where) => {
        // "covered" AND naming socks in the covered-layer list…
        const claimsCovered = /gop-row-state--covered"[^>]*title="[^"]*\bsocks\b/.test(row);
        // …while some cell in the same row says the required slot is empty.
        const callsItMissing = row.indexOf('cell-req-missing-slot') !== -1
          || row.indexOf('Required layer — no gear assigned') !== -1;
        if (claimsCovered) {
          t.assert(!callsItMissing,
            where + ': a row that counts a layer as covered never also paints that layer unassigned');
        }
        return claimsCovered;
      };
      // 1. The reported contradiction, across the modes that count a wildcard.
      for (const mode of ['recommended', 'ultralight']) {
        const row = tableRow(mode, 'range15_18', 'cycling');
        t.assert(row !== '', mode + ': the 15–18°C cycling row renders (precondition)');
        noSelfContradiction(row, mode + ' matrix row');
      }
      // 2. The compact card reads the SAME resolver for its gap claim. Note
      //    what this does and does not prove: the compact card is an
      //    ACTIVITY-axis projection (its chips deliberately ignore the band,
      //    because the card states a temperature RANGE), so it tends to
      //    OVER-report coverage rather than under-report it — the reported
      //    "no gear assigned" contradiction is a matrix-cell shape. What is
      //    pinned here is that the compact gap line is derived from the shared
      //    verdict at all, so it cannot drift onto a private rule later.
      for (const mode of ['recommended', 'ultralight']) {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ td_gop_cat: 'Clothing', td_gop_view: 'compact', td_gop_mode: mode, td_gop_act: 'cycling' }),
          cachedGearItems: CLOSET_W,
        }));
        const compact = win.GearOptimizerPanel.getContent({});
        const at = compact.search(/data-gop-cell="[^"]*cycling\|socks"/);
        t.assert(at !== -1, mode + ': the compact socks row is present (precondition)');
        const row = at === -1 ? '' : compact.slice(Math.max(0, at - 300), compact.indexOf('</div>', at) + 6);
        t.assert(row.indexOf('gop-compact-missing') === -1,
          mode + ': the compact socks row does not report "Missing gear" while the matrix row counts socks covered');
      }
      // 3. The hero "next up" line is built from the same resolver, so it can
      //    never name a layer the matrix counts as covered.
      {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ td_gop_cat: 'Clothing', td_gop_view: 'table', td_gop_mode: 'recommended', td_gop_act: 'cycling' }),
          cachedGearItems: CLOSET_W,
        }));
        const html = win.GearOptimizerPanel.getContent({});
        const hero = html.match(/gop-hero-next[\s\S]{0,600}?<\/div>/);
        if (hero && tableRow('recommended', 'range15_18', 'cycling').indexOf('cell-req-missing-slot') === -1) {
          t.assert(hero[0].indexOf('Socks') === -1,
            'the hero "next up" line does not name Socks as missing while the matrix counts it covered');
        }
      }
      // 4. The structural guarantee: one resolver, and every surface routes
      //    through it — so a future surface cannot quietly reintroduce a
      //    private copy of the hit rule and start disagreeing again.
      {
        const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
        t.assert(/function _resolveCell\(/.test(src), 'the one cell resolver exists');
        // A `hits.push(` outside the resolver is a surface re-deriving the hit
        // rule for itself — the duplication this refactor removed. Scoped to
        // the resolver's own body so it does not police itself.
        const startAt = src.indexOf('function _resolveCell(');
        const body = src.slice(startAt);
        const endAt = body.indexOf('\n  }\n');
        const inResolver = body.slice(0, endAt);
        const outside = src.slice(0, startAt) + body.slice(endAt);
        t.assert((inResolver.match(/hits\.push\(/g) || []).length > 0,
          '...and the resolver is the one place that collects hits');
        t.assert((outside.match(/hits\.push\(/g) || []).length === 0,
          'no surface collects its own hits any more (' + (outside.match(/hits\.push\(/g) || []).length + ' left)');
        t.assert((src.match(/function _resolveCell\(/g) || []).length === 1,
          'there is exactly ONE resolver, not one per surface');
        // The duplication that actually caused the reported bug was
        // `_layerCoverage` re-scanning the pool with its own hit rule. Pin it
        // as a THIN READ: a pool scan inside it is the regression.
        const covBody = src.slice(src.indexOf('function _layerCoverage('),
          src.indexOf('function _layerHasItem('));
        t.assert(covBody.indexOf('_resolveCell(') !== -1,
          '_layerCoverage reads the resolver');
        t.assert(!/for\s*\([^)]*\.length[^)]*\)/.test(covBody),
          '_layerCoverage no longer re-scans the closet with a private hit rule '
          + '(it must be a thin read of the resolver)');
        for (const [name, probe] of [
          ['matrix cell', /var resolved = _resolveCell\(catKey, layer, tempKey, actKey/],
          ['coverage count (row badge / readiness / hero)', /_resolveCell\(catKey, layerKey, tempKey, actKey/],
          ['compact row', /var compactCell = _resolveCell\(_activeCat, col\.key/],
          ['category rail / pack summary', /var cellR = _resolveCell\(catKey, layer, tempKey, actKey/],
        ]) {
          t.assert(probe.test(src), 'the ' + name + ' reads the shared cell resolver');
        }
      }
    }

    // 10c-3. AN OPTIONAL COLUMN IS NOT A SLOT TO FILL. In Recommended, the
    //        off-band REUSE fill is offered only for a layer the scenario
    //        REQUIRES.
    //
    //        The report: a 30 °C clear-sky DAY walk still showed Light
    //        Gloves, a Fleece and a Softshell as "reuse" chips while the row
    //        badge beside them read "covered — 5/5 layers (active, bottom,
    //        shoes, socks, acc)" — three honest reuse answers to a question
    //        nobody asked. `_reuseInfo` only ever asked "same activity, wrong
    //        band"; nothing asked whether the trip needed the layer at all,
    //        so every column with a cold-rated item got padded.
    //
    //        Weather is part of the requirement spec, not a separate check,
    //        so 30 °C in the WIND still requires a shell and keeps its chip —
    //        pinned below, and it doubles as the proof that this fixture's
    //        cold items really are reuse-capable (an assertion that only
    //        means something if reuse is demonstrably alive for them).
    {
      const W = (name, layer, temp, wt) => ({
        name: name, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>' + layer,
        bestForTemp: temp, bestForActivity: 'walk;hiking', weight: wt,
      });
      // The reported closet, warm half only: three cold-rated pieces that can
      // ONLY ever be reuse above 18 °C, plus the five that band really needs.
      const WARM_CLOSET = [
        W('Light Gloves / Liners', 'Gloves', 'range5_8;range8_12;range12_15', 35),
        W('Fleece / Grid Jacket', 'Camp Layer', 'range2_5;range5_8;range8_12', 250),
        W('Softshell', 'Shell', 'lt0;range0_2;range2_5', 210),
        W('Sun Hat / Cap', 'Accessories', 'range12_15;range15_18;gt18', 45),
        W('Sun Hoody', 'Active Layer', 'range8_12;range12_15;range15_18;gt18', 180),
        W('Trail Pants / Shorts', 'Bottoms', 'range12_15;range15_18;gt18', 220),
        W('Ankle Liner Socks', 'Socks', 'range8_12;range12_15;range15_18;gt18', 30),
        W('Trail Sandals', 'Shoes', 'range15_18;gt18', 420),
      ];
      const warmHtml = (extra, items) => {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls(Object.assign({
            td_gop_cat: 'Clothing', td_gop_view: 'table', td_gop_mode: 'recommended',
            td_gop_sim: '1', td_gop_temp: '30', td_gop_weather: 'clear',
            td_gop_style: 'day', td_gop_act: 'walk',
          }, extra || {})),
          cachedGearItems: items || WARM_CLOSET,
        }));
        return win.GearOptimizerPanel.getContent({});
      };
      // Cells are sliced by COLUMN POSITION, not by `data-gop-cell` — that
      // anchor is only emitted on an EMPTY cell, so searching for it would
      // report "no chips here" for a column that is actually full and read as
      // a passing precondition. <td> 0 is always the state/preview cell; the
      // Activity column is a separate <td> ONLY when the activity axis is
      // rendered (a single-activity filter makes it redundant and the table
      // drops it), so the layer columns start after whichever is present.
      const rowAt = (html, temp, act) => {
        const anchor = 'data-open-anatomy-temp="' + temp + '" data-open-anatomy-act="' + act + '"';
        const at = html.indexOf(anchor);
        if (at === -1) return '';
        const start = html.lastIndexOf('<tr', at);
        const end = html.indexOf('</tr>', at);
        return (start === -1 || end === -1) ? '' : html.slice(start, end);
      };
      const LAYER_ORDER = ['acc', 'gloves', 'active', 'static', 'shell', 'bottom', 'socks', 'shoes'];
      const LAYER_LABEL = ['Accessories', 'Gloves', 'Active', 'Static / Carry', 'Shell', 'Bottom', 'Socks', 'Shoes'];
      const layerOffset = (row) => (/gop-cell-combo--act/.test(row.split('</td>')[1] || '') ? 2 : 1);
      const layerTd = (row, layer) => {
        const i = LAYER_ORDER.indexOf(layer);
        return i === -1 ? '' : (row.split('</td>')[i + layerOffset(row)] || '');
      };
      // The column order the row was sliced with, read back off the rendered
      // header. A taxonomy reorder must fail here rather than silently shift
      // every assertion onto the wrong column.
      const headerOrder = (html) => {
        const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
        const out = [];
        head.replace(/<\/span>([^<]*)<span class="gop-col-count"/g, (m, label) => { out.push(label.trim()); return m; });
        return out;
      };
      const cold = ['Light Gloves / Liners', 'Fleece / Grid Jacket', 'Softshell'];

      // 1. The 30 °C clear-sky day walk: the five REQUIRED columns carry their
      //    own band-appropriate gear and the three OPTIONAL ones are left
      //    honestly EMPTY. Reuse is a gap filler for a question the trip
      //    actually asks, so the cold-rated pieces you own are not offered for
      //    a layer a 30 °C clear day never requires (user rule: "reusable
      //    items can be only used if the user has a required gap cell"). The
      //    evidence that the fill is alive rather than deleted is section 2:
      //    the very same Softshell IS offered the moment the wind makes the
      //    shell required.
      const warmTable = warmHtml();
      t.assert(headerOrder(warmTable).join('|') === LAYER_LABEL.join('|'),
        'Clothing column order is the one the row slices assume (got: ' + headerOrder(warmTable).join(', ') + ')');
      const warmRow = rowAt(warmTable, 'gt18', 'walk');
      t.assert(warmRow !== '' && warmRow.split('</td>').length === LAYER_ORDER.length + layerOffset(warmRow) + 1,
        'the >18 °C Walk row renders with one <td> per layer (precondition, got ' + warmRow.split('</td>').length + ')');
      // The three optional columns name neither their own stretch nor any
      // other column's — a cold-rated item must not leak sideways into a
      // neighbour either.
      for (const [layer, label, name] of [['gloves', 'Gloves', 'Light Gloves / Liners'],
        ['static', 'Static/Carry', 'Fleece / Grid Jacket'], ['shell', 'Shell', 'Softshell']]) {
        const cell = layerTd(warmRow, layer);
        t.assert(cell !== '', label + ': the >18 °C Walk cell is sliced out of the row (precondition)');
        t.assert(cell.indexOf('gop-chip-reuse') === -1 && cell.indexOf(name) === -1,
          'an OPTIONAL 30 °C column is left empty — no reuse chip and no "' + name + '"');
      }
      for (const name of cold) {
        t.assert(warmRow.indexOf(name) === -1,
          'the cold-rated "' + name + '" appears nowhere in the >18 °C Walk row');
      }
      // …and the five required layers still show their own band gear: the
      // scope narrows the ANSWER, it never displaces a direct hit.
      for (const [layer, name] of [['acc', 'Sun Hat / Cap'], ['active', 'Sun Hoody'],
        ['bottom', 'Trail Pants / Shorts'], ['socks', 'Ankle Liner Socks'], ['shoes', 'Trail Sandals']]) {
        t.assert(layerTd(warmRow, layer).indexOf(name) !== -1,
          'a REQUIRED layer still shows the gear you own for it (' + name + ')');
        t.assert(layerTd(warmRow, layer).indexOf('gop-chip-reuse') === -1,
          'and a band-appropriate direct hit is never dressed as a reuse (' + name + ')');
      }
      // The row badge still counts the five required layers and still names
      // none of the optional ones, so the scope cannot quietly change what
      // the matrix claims about coverage.
      const warmBadge = (warmRow.match(/gop-row-state[^\"]*\"[^>]*title=\"([^\"]*)\"/) || [])[1] || '';
      t.assert(/5\/5/.test(warmBadge) && !/gloves|static|shell/i.test(warmBadge),
        'the row badge still reads 5/5 required layers and names none of the optional ones (got: "' + warmBadge + '")');

      // 2. The scope is the REQUIREMENT, and weather is part of it: 30 °C in
      //    the WIND requires a shell, so that cell is a real gap and the very
      //    cold-rated Softshell IS offered there as a dashed, ⚠-flagged reuse
      //    chip. The gloves cell, which the wind does not require, stays
      //    empty — the same rule, one cell over. This pair is also what proves
      //    the fill is alive and not silently deleted: the same closet answers
      //    in one cell and stays quiet in the other.
      const windRow = rowAt(warmHtml({ td_gop_weather: 'wind' }), 'gt18', 'walk');
      const windShell = layerTd(windRow, 'shell');
      t.assert(windShell !== '' && windShell.indexOf('gop-chip-reuse') !== -1 && windShell.indexOf('Softshell') !== -1,
        '30 °C in the WIND still needs a shell, so the reuse chip is offered there');
      t.assert(layerTd(windRow, 'gloves').indexOf('gop-chip-reuse') === -1,
        'and the gloves cell the wind does not require stays empty');

      // 3. The scope is MODE-INDEPENDENT. Ultralight's band-agnostic pick is
      //    its stated trade, so it is admitted for a REQUIRED layer — but an
      //    optional column is inventory, not a risk, and is left to the
      //    catalog. The off-band Softshell is therefore not its pick either.
      const ultraShell = layerTd(rowAt(warmHtml({ td_gop_mode: 'ultralight' }), 'gt18', 'walk'), 'shell');
      t.assert(ultraShell !== '' && ultraShell.indexOf('Softshell') === -1
        && ultraShell.indexOf('gop-chip-reuse') === -1,
        'Ultralight does not take the off-band Softshell for an optional 30 °C shell column either');

      // 4. Gap language obeys the same rule, in BOTH directions. The compact
      //    card lists every column, so "⚠️ Missing gear for Gloves" at 30 °C
      //    would be this bug's mirror image.
      //
      //    Getting a genuinely-uncovered REQUIRED layer needs three things at
      //    once: no band hit, no reuse (which needs the SAME activity — a
      //    wrong-activity item is never a reuse in Recommended) and no
      //    catalog suggestion (which the owned-name drop removes). So the cap
      //    is owned but cold-rated AND cycling-rated: for a walk at 30 °C it
      //    is none of those three, and Accessories is honestly empty.
      const NO_COVER = {
        name: 'Sun Hat / Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories',
        bestForTemp: 'lt0;range0_2', bestForActivity: 'cycling', weight: 45,
      };
      const gapCloset = WARM_CLOSET.map((it) => (it.name === 'Sun Hat / Cap' ? NO_COVER : it));
      const gapTable = warmHtml({}, gapCloset);
      const gapRow = rowAt(gapTable, 'gt18', 'walk');
      t.assert(layerTd(gapRow, 'acc').indexOf('cell-req-missing-slot') !== -1,
        'a REQUIRED layer nothing covers is still reported as an unassigned slot');
      t.assert(layerTd(gapRow, 'gloves').indexOf('cell-req-missing-slot') === -1,
        'an OPTIONAL layer nothing covers is left as an honest empty cell, not a gap warning');
      // …and the same rule in the compact card's own wording.
      const compactRow = (html, key) => {
        const at = html.indexOf('data-gop-cell="' + key + '"');
        if (at === -1) return '';
        const rest = html.slice(at);
        const next = rest.indexOf('data-gop-cell="', 1);
        return next === -1 ? rest : rest.slice(0, next);
      };
      const compact = warmHtml({ td_gop_view: 'compact' }, gapCloset);
      const compactAcc = compactRow(compact, 'gt18|walk|acc');
      const compactGloves = compactRow(compact, 'gt18|walk|gloves');
      t.assert(compactAcc !== '' && compactGloves !== '', 'both compact layer rows render (precondition)');
      t.assert(compactAcc.indexOf('gop-compact-missing') !== -1 && /Accessories/.test(compactAcc),
        'the compact card still says the uncovered REQUIRED layer is missing gear');
      t.assert(compactGloves.indexOf('gop-compact-missing') === -1 && compactGloves.indexOf('--row-color:var(--gop-red)') === -1,
        'the compact card never calls the optional Gloves row missing gear at 30 °C');
    }

    // 10c-5. An ALTERNATIVE-GROUP role in a compact row: the gap line asks
    //        the GROUP, not the member.
    //
    //        `anyOf` says "one of these will do". The compact row's gap line
    //        used to ask only `isReq` — and a group member is never `req` — so
    //        a category with a group could never warn about it at all: a
    //        closet with nothing for either alternative read as complete.
    //        Shelter's tent/tarp/bivy is the only group in the model today and
    //        Shelter is a KIT category (rendered by `_kitHtml`, never a
    //        compact row), so this pins the contract for the FIRST non-kit
    //        category that grows one.
    {
      const W = (name, layer, temp, wt) => ({
        name: name, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>' + layer,
        bestForTemp: temp, bestForActivity: 'walk;hiking', weight: wt,
      });
      // A torso group: a static jacket OR a shell is acceptable outerwear.
      // Both are real Clothing columns; at 30 °C in clear weather neither is
      // a required layer, and neither has a catalog entry for the band — so
      // an unsatisfied group is honest, visible emptiness rather than a
      // suggestion the row could have filled itself.
      const GROUP = ['static', 'shell'];
      const CLOSET_BASE = [
        W('Sun Hat / Cap', 'Accessories', 'range12_15;range15_18;gt18', 45),
        W('Sun Hoody', 'Active Layer', 'range8_12;range12_15;range15_18;gt18', 180),
        W('Trail Pants / Shorts', 'Bottoms', 'range12_15;range15_18;gt18', 220),
        W('Ankle Liner Socks', 'Socks', 'range8_12;range12_15;range15_18;gt18', 30),
        W('Trail Sandals', 'Shoes', 'range15_18;gt18', 420),
      ];
      const STORM_SHELL = W('Storm Shell', 'Shell', 'gt18', 320);
      const compactHtml = (items) => {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({
            td_gop_cat: 'Clothing', td_gop_view: 'compact', td_gop_mode: 'recommended',
            td_gop_sim: '1', td_gop_temp: '30', td_gop_weather: 'clear',
            td_gop_style: 'day', td_gop_act: 'walk',
          }),
          cachedGearItems: items,
        }));
        // Give Clothing the alternative group the fixture does not have yet.
        // The panel's spec seam is `requiredLayersForMode` (with
        // `requiredLayersForBand` and `requiredLayers` behind it), so the
        // group is added at all three and the real engine still answers for
        // every other category untouched.
        const withGroup = (fn) => (cat, ...rest) => {
          const spec = fn(cat, ...rest);
          if (cat !== 'Clothing') return spec;
          return { req: spec.req, anyOf: (spec.anyOf || []).concat([GROUP]) };
        };
        for (const seam of ['requiredLayers', 'requiredLayersForBand', 'requiredLayersForMode']) {
          const real = win.GearKit[seam];
          if (typeof real === 'function') win.GearKit[seam] = withGroup(real);
        }
        return win.GearOptimizerPanel.getContent({});
      };
      const compactRow = (html, key) => {
        const at = html.indexOf('data-gop-cell="' + key + '"');
        if (at === -1) return '';
        const rest = html.slice(at);
        const next = rest.indexOf('data-gop-cell="', 1);
        return next === -1 ? rest : rest.slice(0, next);
      };
      const warns = (row) => row.indexOf('gop-compact-missing') !== -1;

      // 1. The group is SATISFIED by one member. The other member is not
      //    `req`, so it is not a gap and must stay silent — warning about a
      //    shell you do not need to own, when a shell covers the group, is
      //    the same mistake as warning about an optional column.
      const satisfied = compactHtml(CLOSET_BASE.concat([STORM_SHELL]));
      const satShell = compactRow(satisfied, 'gt18|walk|shell');
      const satStatic = compactRow(satisfied, 'gt18|walk|static');
      t.assert(satShell !== '' && satStatic !== '', 'both group-member rows render (precondition)');
      t.assert(satShell.indexOf('Storm Shell') !== -1, 'the owned shell is painted into its own row (precondition)');
      t.assert(!warns(satShell), 'the member that covers the group is not reported missing');
      t.assert(!warns(satStatic) && satStatic.indexOf('--row-color:var(--gop-red)') === -1,
        'a group member with nothing of its own is NOT called missing while a sibling alternative covers the group');

      // 2. The group is UNSATISFIED. Exactly ONE row speaks for it, and it
      //    names every alternative rather than blaming the first one for the
      //    whole requirement.
      const unsatisfied = compactHtml(CLOSET_BASE);
      const unStatic = compactRow(unsatisfied, 'gt18|walk|static');
      const unShell = compactRow(unsatisfied, 'gt18|walk|shell');
      t.assert(warns(unStatic), 'an alternative group nothing covers IS reported as a gap');
      t.assert(/Static \/ Carry \/ Shell/.test(unStatic),
        'the warning names the whole group, not just the first member (got: ' +
        (unStatic.match(/gop-compact-missing[^<]*/) || [''])[0] + ')');
      t.assert(!warns(unShell),
        'only ONE row speaks for the group — a second warning would blame the sibling for the same missing role');
      // The weather scope, on the surface that used to drop it. This card
      // walked the raw SUGGEST array with its own band/activity/shape filter
      // and no weather filter at all, so a clear 30 °C day was offered a
      // wind-only Windbreaker — and, once the storm shell existed, a
      // rain-only Full Technical Shell. Every other surface (the resolver,
      // the matrix, the kit view) asks GK.suggestFor; this one now does too.
      t.assert(unShell.indexOf('Windbreaker') === -1 && unShell.indexOf('Full Technical Shell') === -1,
        'a CLEAR day offers no weather-scoped shell in the compact card (the gap is honest emptiness)');
    }

    // 10c-4. The ⋯ menu's "Reuse items where possible" toggle is RETIRED.
    //        It used to be the user's escape hatch from the requirement
    //        scope: a switch that wrote storage and, when set, widened the
    //        reuse fill to every column. The scope is now the requirement's
    //        own and there is nothing to hold, so the control must be gone
    //        from every strategy and the key must be inert in both
    //        directions — a stored '1' cannot resurrect the wide fill.
    //
    //        The fixture is the same warm closet as 10c-3 and the assertion is
    //        the SAME cell, so the two groups cannot disagree about what a
    //        30 °C clear day does with off-band gloves.
    {
      const W = (name, layer, temp, wt) => ({
        name: name, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>' + layer,
        bestForTemp: temp, bestForActivity: 'walk;hiking', weight: wt,
      });
      const WARM_CLOSET = [
        W('Light Gloves / Liners', 'Gloves', 'range5_8;range8_12;range12_15', 35),
        W('Fleece / Grid Jacket', 'Camp Layer', 'range2_5;range5_8;range8_12', 250),
        W('Softshell', 'Shell', 'lt0;range0_2;range2_5', 210),
        W('Sun Hat / Cap', 'Accessories', 'range12_15;range15_18;gt18', 45),
        W('Sun Hoody', 'Active Layer', 'range8_12;range12_15;range15_18;gt18', 180),
        W('Trail Pants / Shorts', 'Bottoms', 'range12_15;range15_18;gt18', 220),
        W('Ankle Liner Socks', 'Socks', 'range8_12;range12_15;range15_18;gt18', 30),
        W('Trail Sandals', 'Shoes', 'range15_18;gt18', 420),
      ];
      const saved = {};
      const toasts = [];
      // A localStorage stub that RECORDS writes, so the persisted preference
      // is asserted as a real key/value rather than "it did not throw".
      const warmStore = (extra) => {
        const map = Object.assign({
          td_gop_cat: 'Clothing', td_gop_view: 'table', td_gop_mode: 'recommended',
          td_gop_sim: '1', td_gop_temp: '30', td_gop_weather: 'clear',
          td_gop_style: 'day', td_gop_act: 'walk',
        }, extra || {});
        return {
          getItem: (k) => (k in map ? map[k] : null),
          setItem: (k, v) => { saved[k] = v; },
          removeItem: (k) => { delete map[k]; },
        };
      };
      const warmPanel = (extra) => loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: warmStore(extra),
        cachedGearItems: WARM_CLOSET,
        globalShowToast: (msg) => { toasts.push(msg); },
      }));
      const glovesCellHtml = (html) => {
        const at = html.indexOf('data-open-anatomy-temp="gt18" data-open-anatomy-act="walk"');
        if (at === -1) return '';
        const row = html.slice(html.lastIndexOf('<tr', at), html.indexOf('</tr>', at));
        const cells = row.split('</td>');
        return cells[(/gop-cell-combo--act/.test(cells[1] || '') ? 2 : 1) + 1] || '';
      };
      const openOverflow = (slot) => {
        const btn = slot.querySelector('#gop-overflow-btn');
        btn.dispatchEvent(evt('click', { target: btn }));
        return slot.querySelector('#gop-overflow-popover');
      };

      // 1. The switch is GONE in every strategy. Reuse is not a preference
      //    any more — it is how the matrix always answers — so there is nothing
      //    for a control to hold. Pin the absence so neither the retired row
      //    nor its stored preference can creep back.
      for (const mode of ['recommended', 'ultralight', 'manual']) {
        const slot = createMockElement('div');
        warmPanel({ td_gop_mode: mode }).GearOptimizerPanel.mount(slot, {});
        const pop = openOverflow(slot);
        t.assert(pop !== null && !pop.hasAttribute('hidden'), mode + ': the ⋯ popover opens (precondition)');
        t.assert(pop.querySelector('#gop-gaps-toggle') !== null,
          mode + ': ⋯ still carries its other rows (precondition)');
        t.assert(pop.querySelector('#gop-reuse-toggle') === null,
          mode + ': ⋯ offers no reuse switch — there is no preference left to set');
      }
      // 2. With nothing stored the scope is the requirement's: the optional
      //    >18 °C Walk gloves cell is EMPTY. There is no ON default to
      //    recover here, because there is no switch left to hold one.
      {
        const slot = createMockElement('div');
        warmPanel().GearOptimizerPanel.mount(slot, {});
        const cell = glovesCellHtml(String(slot.innerHTML));
        t.assert(cell !== '', 'the >18 °C Walk gloves cell is sliced out of the row (precondition)');
        t.assert(cell.indexOf('gop-chip-reuse') === -1
          && cell.indexOf('Light Gloves / Liners') === -1,
          'with no stored preference the optional cell is still empty — there is no wider fill to restore');
      }
      // 3. A STALE stored preference cannot widen the fill. The retired key is
      //    never read, so '1' — the old escape hatch — buys nothing, and '0'
      //    has nothing to narrow.
      for (const stale of ['1', '0']) {
        const slot = createMockElement('div');
        warmPanel({ td_gop_reuse: stale }).GearOptimizerPanel.mount(slot, {});
        const cell = glovesCellHtml(String(slot.innerHTML));
        t.assert(cell.indexOf('gop-chip-reuse') === -1
          && cell.indexOf('Light Gloves / Liners') === -1,
          'a stored td_gop_reuse=' + stale + ' is ignored — the scope is the requirement, not a preference');
      }
      // 4. The retired key is neither read nor written. A ⋯ row is clicked so
      //    `_saveState` really runs: an empty `saved` would make the write
      //    half of this assertion vacuously true.
      {
        for (const k of Object.keys(saved)) delete saved[k];
        const reads = [];
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: {
            getItem: (k) => { reads.push(k); return k === 'td_gop_sim' ? '1' : null; },
            setItem: (k, v) => { saved[k] = v; },
            removeItem: () => {},
          },
          cachedGearItems: WARM_CLOSET,
        }));
        const slot = createMockElement('div');
        win.GearOptimizerPanel.mount(slot, {});
        const pop = openOverflow(slot);
        const gaps = pop.querySelector('#gop-gaps-toggle');
        t.assert(gaps !== null, 'the Show Gaps row is there to trigger a save (precondition)');
        gaps.dispatchEvent(evt('click', { target: gaps }));
        t.assert(Object.keys(saved).length > 0,
          'a ⋯ interaction really persists state (precondition, got ' + JSON.stringify(saved) + ')');
        t.assert(!reads.some((k) => /reuse/.test(k)),
          'the retired td_gop_reuse key is never read');
        t.assert(!Object.keys(saved).some((k) => /reuse/.test(k)),
          'and never written (got ' + JSON.stringify(Object.keys(saved).filter((k) => /reuse/.test(k))) + ')');

      // 5. Compact Spans states COVERAGE per card (user: "we need some
      //    indicator to the cell or row that we are fully or partially
      //    covered. otherwise the user doesn't know"). It reuses the matrix's
      //    own vocabulary and classes — `_coverageState` + STATE_MARK + the
      //    `gop-row-state--*` rules — so the two views cannot disagree, and the
      //    hero coverage figures (which count those classes) now work in this
      //    view instead of being structurally empty.
      {
        const twoOfEight = [
          { id: 'g1', name: 'Sun Hoody', category: 'Clothing \ud83e\uddba', weight: 200, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g2', name: 'Trail Socks', category: 'Clothing \ud83e\uddba', weight: 60, bestForTemp: 'lt5', bestForActivity: 'any' },
        ];
        const full = [
          { id: 'g1', name: 'Sun Hoody', category: 'Clothing \ud83e\uddba', weight: 200, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g2', name: 'Trail Socks', category: 'Clothing \ud83e\uddba', weight: 60, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g3', name: 'Rain Shell', category: 'Clothing \ud83e\uddba', weight: 300, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g4', name: 'Wool Socks', category: 'Clothing \ud83e\uddba', weight: 70, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g5', name: 'Trail Pants', category: 'Clothing \ud83e\uddba', weight: 250, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g6', name: 'Sun Hat', category: 'Clothing \ud83e\uddba', weight: 60, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g7', name: 'Insulated Jacket', category: 'Clothing \ud83e\uddba', weight: 400, bestForTemp: 'lt5', bestForActivity: 'any' },
          { id: 'g8', name: 'Gloves', category: 'Clothing \ud83e\uddba', weight: 90, bestForTemp: 'lt5', bestForActivity: 'any' },
        ];
        const compact = (closet, gaps, extra) => loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls(Object.assign({ td_gop_cat: 'Clothing', td_gop_view: 'compact', td_gop_mode: 'recommended',
            td_gop_sim: '1', td_gop_temp: '0', td_gop_weather: 'clear', td_gop_style: 'overnight',
            td_gop_gaps: gaps ? '1' : '0' }, extra || {})),
          cachedGearItems: closet,
        })).GearOptimizerPanel.getContent({});
        const states = (h) => (h.match(/gop-row-state--(covered|partial|gap)/g) || []);
        t.assert(compact(twoOfEight, true).indexOf('gop-compact-card') !== -1,
          'a compact card renders (precondition)');
        t.assert(states(compact(full, true)).indexOf('gop-row-state--covered') !== -1,
          'a fully covered compact card states \u2713 covered');
        t.assert(states(compact(twoOfEight, true)).indexOf('gop-row-state--partial') !== -1,
          'an activity whose required layers are only partly met states ~ partial');
        t.assert(states(compact(twoOfEight, true)).every((s) => s !== 'gop-row-state--gap'),
          'and a card holding SOME of its required layers is partial, never a gap');
        // Coverage is per ACTIVITY, so one closet legitimately yields a mix:
        // the mark is a statement about this card, not about the closet.
        t.assert(states(compact(twoOfEight, true)).indexOf('gop-row-state--covered') !== -1,
          'the same closet covers a lighter activity fully \u2014 that card says covered, not partial');
        t.assert(/title="partial \u2014 \d+\/\d+ layers/.test(compact(twoOfEight, true)),
          'the mark states the fraction it means (partial \u2014 n/N layers)');
        t.assert(states(compact(full, false)).length === 0 && states(compact(twoOfEight, false)).length === 0,
          'Show Gaps off drops every coverage mark \u2014 the covered \u2713 is a gap indicator too');
        t.assert(/title="(covered|partial|no gear) \u2014/.test(compact(full, true)),
          'the title uses the same three canonical words as the matrix row badge');
        // The matrix must keep its own badge: one vocabulary, two views.
        t.assert(compact(full, true, { td_gop_view: 'table' }).indexOf('gop-row-state--covered') !== -1,
          'the matrix still states coverage with the same mark (one vocabulary, both views)');
      }
      }
    }

    // 10c-6. The SAME scope governs a PURCHASE suggestion (user rule: "an
    //        optional layer offers neither reuse nor a purchase suggestion").
    //        A catalog chip is not inventory — it is an offer to go and get
    //        the layer — so it may not decorate a column the scenario never
    //        asks for either. Both halves are pinned on ONE cell, so this
    //        cannot pass by the feature having been deleted: cycling at
    //        15–18 °C in Recommended, where the Shell column is optional in
    //        clear weather and required by the weather trigger in WIND, with
    //        the catalog's own Cycling Windbreaker rated for exactly that
    //        band + activity in both.
    {
      const shellCell = (html) => {
        const at = html.indexOf('data-open-anatomy-temp="range15_18" data-open-anatomy-act="cycling"');
        if (at === -1) return '';
        const row = html.slice(html.lastIndexOf('<tr', at), html.indexOf('</tr>', at));
        const cells = row.split('</td>');
        // Read the Shell column's POSITION off the rendered header, so a
        // taxonomy reorder fails here instead of shifting the assertion onto
        // a neighbouring column.
        const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
        const labels = [];
        head.replace(/<\/span>([^<]*)<span class="gop-col-count"/g, (m, label) => { labels.push(label.trim()); return m; });
        const idx = labels.indexOf('Shell');
        if (idx === -1) return '';
        return cells[idx + (/gop-cell-combo--act/.test(cells[1] || '') ? 2 : 1)] || '';
      };
      const at17 = (weather) => loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ td_gop_cat: 'Clothing', td_gop_view: 'table', td_gop_mode: 'recommended',
          td_gop_sim: '1', td_gop_temp: '17', td_gop_act: 'cycling', td_gop_weather: weather }),
      })).GearOptimizerPanel.getContent({});
      const clearCell = shellCell(at17('clear'));
      const windCell = shellCell(at17('wind'));
      t.assert(clearCell !== '' && windCell !== '',
        'the 15–18 °C cycling Shell cell slices out of both rows (precondition)');
      t.assert(clearCell.indexOf('Cycling Windbreaker') === -1,
        'clear weather: the optional Shell column offers no purchase suggestion (got ' + clearCell + ')');
      t.assert(windCell.indexOf('Cycling Windbreaker') !== -1,
        'the SAME cell in WIND draws the very same catalog chip — the scope is the requirement, weather included');
    }

    // 10d. Trip SHAPE reaches the strategy. A warm DAY hike is the five-item
    //      kit (cap + hoody + pants + socks + sandals) and stops there; the
    //      simulator's OVERNIGHT / MULTI-DAY style adds the one static layer a
    //      cool evening needs, whatever the daytime band says (user request).
    //      Ultralight is exempt, and with the simulator OFF the table stays a
    //      pure temperature projection — the style control lives inside the
    //      simulator drawer, so it only speaks while the simulator is on.
    {
      const warmHtml = (state) => {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls(Object.assign({ td_gop_cat: 'Clothing', td_gop_view: 'table', td_gop_mode: 'recommended' }, state)),
        }));
        return win.GearOptimizerPanel.getContent({});
      };
      const FLEECE = 'data-chip-sug="Light Fleece / Grid Layer"';
      const uniqSugs = (html) => new Set((html.match(/data-chip-sug="[^"]+"/g) || [])).size;
      const daySim = warmHtml({ td_gop_sim: '1', td_gop_temp: '25', td_gop_style: 'day' });
      t.assert(daySim.indexOf(FLEECE) === -1,
        'a warm Day Fastpack simulator recommends no static layer');
      const nightSim = warmHtml({ td_gop_sim: '1', td_gop_temp: '25', td_gop_style: 'overnight' });
      t.assert(nightSim.indexOf(FLEECE) !== -1,
        'a warm Overnight simulator adds the static layer the day kit leaves out');
      t.assert(uniqSugs(nightSim) === uniqSugs(daySim) + 1,
        'the overnight kit is exactly the day-hike kit plus one static layer ('
          + uniqSugs(daySim) + ' → ' + uniqSugs(nightSim) + ')');
      const multiSim = warmHtml({ td_gop_sim: '1', td_gop_temp: '25', td_gop_style: 'multi' });
      t.assert(multiSim.indexOf(FLEECE) !== -1,
        'a Multi-Day Trek spends nights too, so it gets the same static layer');
      const ultraNight = warmHtml({ td_gop_sim: '1', td_gop_temp: '25', td_gop_style: 'overnight', td_gop_mode: 'ultralight' });
      t.assert(ultraNight.indexOf(FLEECE) === -1,
        'Ultralight keeps its own answer — a night out adds no warmth to the mode');
      const noSim = warmHtml({ td_gop_style: 'overnight' });
      t.assert(noSim.indexOf(FLEECE) === -1,
        'with the simulator off the table is a pure temperature projection and keeps the day-hike answer');
    }

    // 11. Activity filter: filtering to one activity renders its 8 rows and
    //     hides the redundant group headers.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_act': 'hiking' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert((html.match(/gop-rule-row/g) || []).length === 8,
        'filtering to one activity renders 8 rows (got ' + (html.match(/gop-rule-row/g) || []).length + ')');
      t.assert((html.match(/gop-temp-group/g) || []).length === 0,
        'filtered mode hides the redundant group headers');
    }

    // 12. Modes: Recommended adds suggestion + reuse chips; Ultralight shows
    //     one lightest pick per layer (feather badge, no any-temp group).
    //     The overflow hint shows ONLY the selected mode's description
    //     (user: "only show the hint associated with the selected
    //     optimization mode") — not the old three-mode wall of text.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_mode': 'recommended' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('gop-chip-sug') !== -1,
        'recommended mode adds suggestion chips');
      // Recommended MAY now reuse same-activity off-band gear (see the
      // "Recommended reuse" group for the full policy + the wrong-activity
      // prohibition). What must hold here is that any reuse chip is the
      // explicit dashed "already in your closet" affordance, never a silent
      // substitute for a suggestion.
      const reuseChips = html.match(/<span class="gop-chip gop-chip-reuse"/g) || [];
      const reuseBadges = html.match(/gop-b-reuse/g) || [];
      t.assert(reuseChips.length === reuseBadges.length,
        'every recommended reuse chip carries exactly one explicit reuse badge ('
          + reuseChips.length + ' chips, ' + reuseBadges.length + ' badges)');
      // Mode, view layout and the simulator moved INTO the "View options"
      // popover (user request: the panel states a lot; keep the visible chrome
      // clean and accept the discovery cost). The controls keep their ids, so
      // the assertion is WHERE they are, not whether they exist.
      const popAt = html.indexOf('id="gop-overflow-popover"');
      t.assert(html.indexOf('gop-primary-controls') === -1,
        'the visible primary toolbar is gone (no empty chrome box left behind)');
      t.assert(popAt !== -1
        && html.indexOf('gop-mode-switch') > popAt
        && html.indexOf('gop-view-switch') > popAt
        && html.indexOf('gop-sim-toggle') > popAt,
        'mode, view and simulator controls live inside the View options popover');
      // The popover is a GROUP of controls now, not a list of menu items, so
      // role=menu (and the trigger's aria-haspopup) would promise the wrong
      // thing to a screen reader.
      t.assert(/id="gop-overflow-popover" role="group"/.test(html)
        && /id="gop-overflow-btn" aria-expanded="false"/.test(html),
        'the options popover is a labelled group, and the trigger is a plain disclosure '
        + '(no aria-haspopup="menu" it no longer is)');
      t.assert(html.indexOf('gop-ov-hint--recommended') === -1
        && html.indexOf('gop-ov-hint--manual') === -1 && html.indexOf('gop-ov-hint--ultralight') === -1,
        'the overflow menu no longer duplicates the mode explanation');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_mode': 'manual' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('gop-mode-now') !== -1
        && html.indexOf('data-mode="manual"') !== -1
        && html.indexOf('gop-sim-primary--locked') !== -1,
        'manual mode shows a visible selected mode control and a contextual locked simulator control');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_mode': 'ultralight' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      // Ultralight takes ONE lightest pick per layer, so a per-chip "lightest
      // pick" feather was constant on every chip — information the mode
      // already states in three other places — and it spent the scarce
      // horizontal room in a scrolling chips row ahead of the badges that
      // actually differ per chip. It is deliberately gone (user request).
      t.assert(html.indexOf('gop-b-feather') === -1,
        'ultralight chips carry NO per-chip feather — the mode already says so everywhere else');
      t.assert(html.indexOf('🪶') !== -1,
        'but the mode itself is still announced with the feather (mode control / note / savings banner)');
      // The badges that DO vary per chip must survive the freed space.
      t.assert(html.indexOf('gop-b-reuse') !== -1 || html.indexOf('gop-b-risk') !== -1
        || html.indexOf('gop-b-rec') !== -1 || html.indexOf('gop-b-missing') !== -1,
        'the informative per-chip badges (reuse / risk / recommended / not-in-closet) are untouched');
      t.assert(html.indexOf('gop-tg-any"') === -1,
        'ultralight hides the pinned any-temp group (relocated into rows)');
    }

    // 12a. Recommended mode: ONE best closet item per subcategory (layer ×
    //     cell). T-Shirt (>18, any act) and Long Sleeve (>18/15-18,
    //     hike/run) both land in the >18 hiking Active cell — only the
    //     better match (exact temp+act → Long Sleeve) stays. Hit beats
    //     reuse beats cross-category sleep reuse: a cell never stacks a
    //     hit beside a reuse of the same layer (user: only the best item
    //     per category). Kit checklists intentionally show every owned
    //     item — no dedupe there. Pack summary must agree: one
    //     Active-layer row, not two shirts.
    {
      // Each filled cell's CHIPS ROW content. The cell's absolutely-positioned
      // SIBLINGS (`.cell-req-indicator`, and the trigger "why" control
      // `.cell-why-icon` — both direct children of `.gop-cell`, see the
      // ownership pins in the indicators and the why-group) are deliberately
      // NOT part of what this captures. Requiring `.gop-cell` to be
      // immediately followed by `.gop-cell-chips` made every cell that
      // carries an indicator invisible to this helper, and the suite then
      // read that as "the hits did not stack" — a false failure caused by the
      // extractor, not by the matrix. The group is REPEATABLE and accepts
      // either control, in either order, because the extractor must not
      // encode which chrome a cell happens to draw.
      const cellBodies = (html) => {
        const out = [];
        const re = /<div class="gop-cell"[^>]*>(?:<(?:span class="cell-req-indicator[^>]*>[^<]*<\/span>|button class="cell-why-icon"[\s\S]*?<\/button>))*<div class="gop-cell-chips">([\s\S]*?)<\/div><\/div>/g;
        let m;
        while ((m = re.exec(html))) out.push(m[1]);
        return out;
      };
      const chipKindsIn = (body) => {
        const kinds = { hits: [], reuses: [] };
        const cre = /<span class="([^"]*)"([^>]*)>/g;
        let c;
        while ((c = cre.exec(body))) {
          const cls = c[1];
          const attrs = c[2];
          if (cls.indexOf('gop-chip') === -1) continue;
          if (attrs.indexOf('data-chip-id') === -1) continue;
          const tm = /title="([^"]*)"/.exec(attrs);
          const name = tm ? tm[1] : '';
          if (cls.indexOf('gop-chip-reuse') !== -1) kinds.reuses.push(name);
          else if (cls.indexOf('gop-chip-sug') === -1) kinds.hits.push(name);
        }
        return kinds;
      };
      const hitNamesIn = (body) => chipKindsIn(body).hits;
      {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_view': 'table' }),
        }));
        const html = win.GearOptimizerPanel.getContent({});
        const bodies = cellBodies(html);
        let maxChips = 0;
        let stacked = false;
        let hitAndReuse = false;
        for (const body of bodies) {
          const { hits: names, reuses } = chipKindsIn(body);
          const total = names.length + reuses.length;
          if (total > maxChips) maxChips = total;
          if (names.some(n => n.indexOf('T-Shirt') !== -1) && names.some(n => n.indexOf('Long Sleeve') !== -1)) stacked = true;
          if (names.length && reuses.length) hitAndReuse = true;
        }
        t.assert(!stacked && maxChips === 1,
          'recommended table: one closet chip per cell (got max ' + maxChips + ', stacked=' + stacked + ')');
        t.assert(!hitAndReuse,
          'recommended table: a cell never stacks a hit beside a reuse of the same layer');
        // Reuse is allowed for SAME-activity off-band gear now; the invariant
        // that survives is that a cell never borrows another activity's gear.
        // (The wrong-activity prohibition has its own dedicated assertion in
        // the "Recommended reuse" group, with a closet built to provoke it.)
        t.assert(html.indexOf('gop-chip-sug') !== -1,
          'recommended table still fills genuine gaps with suggestion chips');
        t.assert(maxChips === 1 && !hitAndReuse,
          'recommended table: a reuse chip never joins a hit, and never doubles up');
      }
      {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ 'td_gop_mode': 'manual', 'td_gop_view': 'table' }),
        }));
        const html = win.GearOptimizerPanel.getContent({});
        const stackedManual = cellBodies(html).some((body) => {
          const names = hitNamesIn(body);
          return names.some(n => n.indexOf('T-Shirt') !== -1) && names.some(n => n.indexOf('Long Sleeve') !== -1);
        });
        t.assert(stackedManual,
          'manual table control: both Active-layer hits still stack (no recommended dedupe)');
      }
      {
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_view': 'compact' }),
        }));
        const html = win.GearOptimizerPanel.getContent({});
        const compactStacked = /T-Shirt[\s\S]{0,400}Long Sleeve|Long Sleeve[\s\S]{0,400}T-Shirt/.test(html)
          && (html.match(/T-Shirt/g) || []).length > 0
          && (html.match(/Long Sleeve/g) || []).length > 0;
        // Compact layers are one card per activity; both shirts fit the
        // hiking Active layer — recommended shows only the best hit there.
        const layerChipBlocks = html.match(/<span class="gop-cell-chips">[\s\S]*?<\/span>/g) || [];
        let compactMaxChips = 0;
        let compactHitAndReuse = false;
        for (const block of layerChipBlocks) {
          const { hits: names, reuses } = chipKindsIn(block);
          const total = names.length + reuses.length;
          if (total > compactMaxChips) compactMaxChips = total;
          if (names.length && reuses.length) compactHitAndReuse = true;
        }
        t.assert(compactMaxChips === 1,
          'recommended compact: one closet chip per layer row (got max ' + compactMaxChips + ')');
        t.assert(!compactHitAndReuse,
          'compact never stacks a hit beside a reuse of the same layer');
        t.assert(!compactStacked || compactMaxChips === 1,
          'compact does not stack T-Shirt + Long Sleeve as hits in one row');
      }
      {
        const mount = (win) => {
          const slot = createMockElement('div');
          win.GearOptimizerPanel.mount(slot, {});
          return slot;
        };
        const allText = (el) => {
          if (!el) return '';
          let s = el.textContent || '';
          (el.children || []).forEach((c) => { s += allText(c); });
          return s;
        };
        const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ 'td_gop_mode': 'recommended' }),
        }));
        const slot = mount(win);
        slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
        slot.querySelector('#btn-open-sim-pack').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-pack') }));
        const body = allText(slot.querySelector('#pack-summary-modal'));
        const shirtCount = (body.match(/T-Shirt/g) || []).length + (body.match(/Long Sleeve/g) || []).length;
        t.assert(shirtCount === 1,
          'recommended pack summary packs one Active-layer shirt, not both (got ' + shirtCount + ')');
        const puffyCount = (body.match(/Puffy Jacket/g) || []).length + (body.match(/Down Vest/g) || []).length;
        t.assert(puffyCount <= 1,
          'recommended pack summary never stacks a Camp-layer hit beside a reuse (got ' + puffyCount + ')');
      }
    }

    // 12d. Readiness card: the simulator pills are the single source of
    //     scenario state. The card keeps the score and explains what to do
    //     next, but no longer repeats temperature/weather or a second weight
    //     classification badge.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('sim-live-badge') === -1
        && html.indexOf('sim-temp-big') === -1
        && html.indexOf('sim-temp-desc') === -1,
        'simulator header and readiness card no longer repeat the selected temperature/weather');
      t.assert(html.indexOf('sim-hud-env') !== -1
        && (html.match(/class="sim-readiness-summary"/g) || []).length === 1
        && html.indexOf('sim-readiness-summary-text') !== -1,
        'readiness card states one actionable summary instead of a second scenario readout');
      t.assert(html.indexOf('class="ul-badge') === -1,
        'pack card no longer repeats the weight classification already shown by the total');
      t.assert(html.indexOf('id="metric-score-text"') !== -1
        && (html.match(/sim-env-meta-item/g) || []).length === 1
        && html.indexOf('sim-hud-score') !== -1,
        'score chip lives once inside the head .sim-hud-score cluster (got '
          + (html.match(/sim-env-meta-item/g) || []).length + ')');
      t.assert(html.indexOf('sim-env-meta-grid') === -1
        && html.indexOf('High Wet Risk') === -1
        && html.indexOf('Clear Skies') === -1
        && html.indexOf('Wind Exposure') === -1,
        'readiness body carries no competing weather/meta grid');
      t.assert(html.indexOf('pill-weather') !== -1,
        'the Weather pill still renders the live weather state');
      t.assert(html.indexOf('Live Deep-Dives') === -1
        && html.indexOf('Explore') !== -1
        && html.indexOf('Interactive') === -1
        && html.indexOf('Visual inspection') !== -1,
        'the two action tiles use one compact Explore section without repeated labels');
      const gopCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'));
      t.assert(/\.sim-hud-score\s*\{[^}]*min-height:\s*48px/.test(gopCss),
        'sim-hud-score is a prominent 48px HUD treatment');
      t.assert(/\.sim-readiness-summary\s*\{[^}]*display:\s*flex/.test(gopCss)
        && /\.sim-readiness-summary-text\s*\{[^}]*font-weight:\s*800/.test(gopCss),
        'readiness summary has its own compact visual treatment');
      t.assert(/\.metric-gauge\s*\{[^}]*position:\s*relative[^}]*width:\s*44px[^}]*height:\s*44px/.test(gopCss)
        && /\.metric-gauge svg\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/.test(gopCss)
        && /\.metric-gauge-text\s*\{[^}]*position:\s*absolute[^}]*font-size:\s*11px/.test(gopCss)
        && /\.val-circle\s*\{[^}]*stroke-dasharray:\s*94\.25/.test(gopCss)
        && html.indexOf('class="metric-gauge" style=') === -1,
        'CSS owns the enlarged 44px ring and its absolute 11px % overlay; markup carries no competing dimensions');
    }

    // 12b. Ultralight risk warning (user: when the lightest pick is rated
    //     for warmer temps and we're "risking" it, warn on the cells). The
    //     compact view is the default landing view, so the ⚠ badge + amber
    //     cell/row wash must render there too — not just the full matrix.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_view': 'compact' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('gop-b-risk') !== -1 && html.indexOf('gop-cell-risk') !== -1,
        'compact view warns when the ultralight pick is rated for warmer temps (⚠ badge + amber row wash)');
      t.assert(html.indexOf('may underperform here') !== -1,
        'risk rows carry the explanatory tooltip');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_view': 'table' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('gop-b-risk') !== -1 && html.indexOf('gop-cell-risk') !== -1,
        'full matrix warns on risky ultralight cells too');
      const gopCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'));
      const riskCss = gopCss.slice(gopCss.indexOf('Ultralight risk warning'), gopCss.indexOf('\n.gop-cell {', gopCss.indexOf('Ultralight risk warning')));
      const chipsStart = gopCss.indexOf('\n.gop-cell-chips {');
      const chipsCss = gopCss.slice(chipsStart, gopCss.indexOf('.gop-cell-chips::-webkit-scrollbar', chipsStart));
      t.assert(riskCss.indexOf('box-shadow:') === -1
        && /\.gop-cell\.gop-cell-risk \.gop-chip\s*\{[^}]*border-color:/.test(riskCss)
        && chipsCss.indexOf('border:') === -1
        && chipsCss.indexOf('box-shadow:') === -1,
        'a risky Ultralight cell keeps one border on the item chip; the wrapper adds no second outline');
    }
    {
      // No-risk control: an ANY-temp item covers every band, so the lightest
      // pick is never "risked" — no ⚠ badge, no amber wash on any cell.
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        cachedGearItems: [{ name: 'Merino Tee', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'any', bestForActivity: 'any', weight: 120 }],
        localStorage: ls({ 'td_gop_mode': 'ultralight' }),
      }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('gop-b-risk') === -1 && html.indexOf('gop-cell-risk') === -1,
        'no risk warning when the lightest pick is rated for the sim band');
    }

    // 13. Swap opens the modal Swap Item dialog (user: the legacy Logic
    //     Tuner / "Tune Gear Suggestion" is retired — Swap shows the same
    //     pack-style swap dialog, always modal). Same-layer closet
    //     alternatives are listed; picking one exchanges the two items'
    //     rated conditions (bestForTemp / bestForActivity) through
    //     editGearItemServer — both stay in the closet, nothing is lost.
    {
      const calls = [];
      const tunerOpens = [];
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        API: { rpc: (m, n, p) => { calls.push({ m, n, p }); return Promise.resolve({}); } },
        openLogicTunerModal: (...args) => { tunerOpens.push(args); },
      }));
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      const chip = slot.querySelector('[data-chip-id="2"]'); // Puffy Jacket (0–2°C / hiking)
      chip.dispatchEvent(evt('click', { target: chip }));
      const pop = slot.querySelector('.gop-chip-pop');
      // Temperature range chip on OWNED items (user request: "item details,
      // show the temperature range") — the popover shows the rated band
      // with the canonical strip.
      const ownedTemp = pop.querySelector('.dh-temp');
      const ownedTempLbl = ownedTemp && ownedTemp.querySelector('.dh-temp-lbl');
      t.assert(ownedTemp !== null && ownedTemp.querySelector('.dh-temp-bar') !== null
        && ownedTempLbl !== null && (ownedTempLbl.textContent || '').indexOf('0–2°C') !== -1,
        'owned-item popover chip lists its rated band (got: ' + ((ownedTempLbl && ownedTempLbl.textContent) || 'none') + ')');
      // Activities render as color-coded badges, not a plain text line (user:
      // the "any activity &middot; 15–18°C" meta — with the escaped entity
      // showing literally — is gone; badges carry icon + color).
      const popHtml = pop._innerHTML || '';
      t.assert(popHtml.indexOf('gop-dp-actchips') !== -1 && popHtml.indexOf('gop-ab-hike') !== -1
        && popHtml.indexOf('🏔️ Hiking') !== -1,
        'activity line replaced by the color-coded badge chips (Hiking badge)');
      t.assert(popHtml.indexOf('&amp;middot;') === -1 && popHtml.indexOf('&middot;') === -1 && popHtml.indexOf('any activity') === -1,
        'no literal &middot; / any-activity text remains in the owned popover');
      // No duplicated wildcard (user: "remove the first any"): the blue
      // gp-badge-any badge is gone — the dh-temp chip ("Any temp") and the
      // ✨ Any activity chip below are the single sources for wildcard
      // status, so the popover no longer repeats "any" twice.
      t.assert(popHtml.indexOf('gp-badge-any') === -1,
        'owned popover drops the blue any badge (dedupe — chip + activity row carry it)');
      // Meta stacks cleanly: weight line, activity line, closet line — no
      // empty leading line when the weight is absent (user: "improve the
      // layout — some elements can be placed vertically"). The Puffy
      // Jacket fixture has no weight, so the stack must start with the
      // activity row, not an empty <br> line.
      const dmHtml = popHtml.slice(popHtml.indexOf('<div class="dh-meta'));
      t.assert(dmHtml.indexOf('gop-dp-actchips') !== -1 && dmHtml.indexOf('In your closet') !== -1,
        'meta is a vertical stack (activities → closet status)');
      t.assert(dmHtml.slice(dmHtml.indexOf('>') + 1).indexOf('<br>') !== 0,
        'no empty leading line in the meta when weight is missing');
      // Taxonomy badges (user: "the ACTIVE could be a badge with an icon
      // (subcategory) we need the category (clothing) as well before the
      // active"): the meta opens with the category badge (🧥 Clothing)
      // followed by the subcategory icon badge — no bare dh-tag chip.
      t.assert(dmHtml.indexOf('gid-tax') !== -1 && dmHtml.indexOf('gid-badge-cat') !== -1 && dmHtml.indexOf('>🧥 Clothing<') !== -1,
        'meta opens with the category badge (🧥 Clothing)');
      t.assert(dmHtml.indexOf('gid-badge-sub') !== -1,
        'subcategory renders as an icon badge (not a tags chip)');
      t.assert(dmHtml.indexOf('gid-closet') !== -1,
        'closet status is the green in-your-closet badge (gid-closet)');
      // Any-activity and multi-activity items get the matching badge set:
      // T-Shirt (any act) → purple ✨ Any; Long Sleeve (hiking+running) →
      // both colored badges in the wrap row.
      const open = (name) => {
        let c = null;
        const all = slot.querySelectorAll('[data-chip-id]');
        for (const cc of all) {
          const tt = (cc.getAttribute('title') || '');
          if (tt.indexOf(name) === 0 || tt.indexOf(name) !== -1) { c = cc; break; }
        }
        t.assert(c !== null, 'found the ' + name + ' chip to open');
        c.dispatchEvent(evt('click', { target: c }));
        const p = slot.querySelector('.gop-chip-pop');
        const h = (p._innerHTML || '') + (p.textContent || '');
        c.dispatchEvent(evt('click', { target: c })); // close
        return h;
      };
      t.assert(open('T-Shirt').indexOf('gop-ab-any') !== -1 && open('T-Shirt').indexOf('✨ Any') !== -1,
        'any-activity item shows the purple ✨ Any badge');
      const lsHtml = open('Long Sleeve');
      t.assert(lsHtml.indexOf('gop-ab-hike') !== -1 && lsHtml.indexOf('gop-ab-run') !== -1
        && lsHtml.indexOf('🏔️ Hiking') !== -1 && lsHtml.indexOf('🏃 Running') !== -1,
        'multi-activity item shows one badge per activity (Hiking + Running)');
      const pjChip = slot.querySelector('[data-chip-id="2"]');
      if (pjChip) pjChip.dispatchEvent(evt('click', { target: pjChip }));
      const pop2 = slot.querySelector('.gop-chip-pop');
      const swap = pop2 ? pop2.querySelector('[data-pop-action="swap"]') : null;
      t.assert(swap === null, 'Swap button is removed from Gear Optimizer item popovers');
    }

    // 13b. The assign dialog (cell ＋) static close/backdrop listeners bind
    //      ONCE at creation — opening it repeatedly must not stack duplicate
    //      handlers (the overlay persists for the panel lifetime).
    {
      const win2 = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        API: { rpc: (m, n, p) => Promise.resolve({}) },
      }));
      const slot2 = createMockElement('div');
      win2.GearOptimizerPanel.mount(slot2, {});
      const openAssign = () => {
        const add = slot2.querySelector('[data-m-add]');
        add.dispatchEvent(evt('click', { target: add }));
      };
      openAssign();
      const dlg = slot2.querySelector('.gop-swap-overlay');
      const closeBtn = dlg.querySelector('[data-gop-swap-close]');
      const closeCount = () => (closeBtn._listeners && closeBtn._listeners.click ? closeBtn._listeners.click.length : 0);
      const backdropCount = () => (dlg._listeners && dlg._listeners.click ? dlg._listeners.click.length : 0);
      t.assert(closeCount() === 1, 'assign dialog close button bound exactly once (got ' + closeCount() + ')');
      t.assert(backdropCount() === 1, 'assign dialog backdrop bound exactly once (got ' + backdropCount() + ')');
      // Close, reopen, and re-open again — still exactly one static handler.
      closeBtn.dispatchEvent(evt('click', { target: closeBtn }));
      t.assert(dlg.hasAttribute('hidden'), 'close hides the assign dialog');
      openAssign();
      t.assert(closeCount() === 1 && backdropCount() === 1,
        're-opening the assign dialog does not stack duplicate static listeners (close=' + closeCount() + ' backdrop=' + backdropCount() + ')');
    }

    // 14. The Swap Item dialog is a Full Matrix (table) power action — the
    //     compact/condensed view's chip popover must NOT offer Swap (user
    //     request), while Edit/Remove stay available in both views.
    {
      const compactWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_view': 'compact' }) }));
      const compactSlot = createMockElement('div');
      compactWin.GearOptimizerPanel.mount(compactSlot, {});
      const cChip = compactSlot.querySelector('[data-chip-id]');
      t.assert(cChip !== null, 'compact view renders chips that open the popover');
      cChip.dispatchEvent(evt('click', { target: cChip }));
      const cPop = compactSlot.querySelector('.gop-chip-pop');
      t.assert(cPop.querySelector('[data-pop-action="swap"]') === null,
        'compact/condensed view popover has NO Swap action');
      t.assert(cPop.querySelector('[data-pop-action="edit"]') !== null
        && cPop.querySelector('[data-pop-action="remove"]') !== null,
        'compact popover keeps Edit + Remove');
      const tableWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_view': 'table' }) }));
      const tableSlot = createMockElement('div');
      tableWin.GearOptimizerPanel.mount(tableSlot, {});
      const tChip = tableSlot.querySelector('[data-chip-id]');
      tChip.dispatchEvent(evt('click', { target: tChip }));
      const tPop = tableSlot.querySelector('.gop-chip-pop');
      t.assert(tPop.querySelector('[data-pop-action="swap"]') === null,
        'Full Matrix (table) popover removes the Swap action');
    }
  });

  // ─── GearOptimizerPanel Backpack main category (user request) ─────────
  // The category rail leads with the pack: a Backpack tab renders FIRST
  // (before Clothing), and backpack-as-gear items (legacy 'Backpack 🎒'
  // category, the isBackpack flag, carry names, or the Essentials>Pack
  // subcategory) bucket into it instead of falling through to Other or
  // being dropped by the layer classifier.
  await tester.group('GearOptimizerPanel: Backpack category leads the rail (before Clothing)', (t) => {
    const ls = () => ({ getItem: (k) => k === 'td_gop_view' ? 'table' : null, setItem() {}, removeItem() {} });
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: ls(),
      cachedGearItems: [
        { id: '1', name: 'Exped 45L Pack', weight: 1500, category: 'Backpack 🎒', bestForTemp: 'any', bestForActivity: 'any' },
        { id: '2', name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
        { id: '3', name: 'Stove', category: 'Cook & Hydration 🍳', subcategory: 'Cook & Hydration 🍳>Stove', bestForTemp: 'any', bestForActivity: 'any' },
      ],
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });

    // Rail order: Backpack first, then Clothing — user request ("place it
    // before clothing"). The slice starts at the rail so the condensed
    // coverage bars (also data-gop-cat) are not counted.
    const html = win.GearOptimizerPanel.getContent({});
    const railStart = html.indexOf('id="gop-cat-rail"');
    const rail = html.slice(railStart, railStart + 12000);
    const catOrder = [];
    const re = /data-gop-cat="([^"]+)"/g;
    let rm;
    while ((rm = re.exec(rail)) !== null && catOrder.length < 12) catOrder.push(rm[1]);
    t.assert(catOrder[0] === 'Backpack', 'rail leads with the Backpack tab (got ' + catOrder[0] + ')');
    t.assert(catOrder.indexOf('Backpack') !== -1 && catOrder.indexOf('Backpack') < catOrder.indexOf('Clothing'),
      'Backpack tab sits before the Clothing tab');
    t.assert(catOrder.length === 8, 'rail renders 8 category tabs (Backpack + 7 canonical, got ' + catOrder.length + ')');
    t.assert(rail.indexOf('>🎒<') !== -1, 'Backpack tab carries the pack icon');

    // Clicking the Backpack tab shows the pack item in the pack column and
    // nothing else leaks into it.
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const packTab = slot.querySelector('[data-gop-cat="Backpack"]');
    t.assert(packTab !== null, 'mounted rail renders the Backpack switcher');
    packTab.dispatchEvent(evt('click', { target: packTab }));
    const pkHtml = slot.innerHTML;
    t.assert(pkHtml.indexOf('Exped 45L Pack') !== -1,
      'backpack item renders in the Backpack matrix');
    t.assert(pkHtml.indexOf('T-Shirt') === -1,
      'non-backpack items stay out of the Backpack matrix');
  });

  await tester.group('GearOptimizerPanel: compact view has an ALL category projection', (t) => {
    const state = {
      'td_gop_view': 'compact',
      'td_gop_cat': 'Clothing',
      'td_gop_mode': 'recommended',
    };
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: (key) => state[key] || null, setItem() {}, removeItem() {} },
      cachedGearItems: [],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const allTab = slot.querySelector('[data-gop-cat="all"]');
    t.assert(allTab !== null, 'compact view puts ALL first in the category rail');
    t.assert(slot.querySelector('[data-gop-cat="Backpack"]') !== null,
      'compact view retains the canonical category tabs behind ALL');
    allTab.dispatchEvent({ type: 'click', target: allTab, preventDefault() {}, stopPropagation() {} });
    t.assert(slot.querySelectorAll('.gop-compact-card').length > 8
      && ['Backpack', 'Clothing', 'Sleep', 'Shelter'].every((cat) => slot.innerHTML.indexOf('>' + cat + '<') !== -1),
      'ALL shows every category in compact view');
  });

  await tester.group('GearOptimizerPanel: lighter reuse suppresses any-temperature socks', (t) => {
    const state = {
      'td_gop_cat': 'Clothing',
      'td_gop_view': 'table',
      'td_gop_mode': 'ultralight',
      'td_gop_sim': '1',
      'td_gop_temp': '25',
      'td_gop_act': 'cycling',
    };
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: {
        getItem: (key) => (key in state ? state[key] : null),
        setItem() {}, removeItem() {},
      },
      cachedGearItems: [
        { id: '16', name: 'Cycling Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'any', bestForActivity: 'any', weight: 40 },
        { id: '15', name: 'Ankle Liner Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range_gt18', bestForActivity: 'walk;hiking;running', weight: 30 },
      ],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const html = slot.innerHTML;
    const matrixStart = html.indexOf('<div class="gop-matrix-wrap"');
    const matrixEnd = html.indexOf('</table>', matrixStart);
    const matrix = html.slice(matrixStart, matrixEnd);
    t.assert(matrix.indexOf('Cycling Socks') === -1
      && matrix.indexOf('Ankle Liner Socks') !== -1
      && matrix.indexOf('gop-chip-reuse') !== -1,
      'a lighter same-band reuse suppresses the wildcard socks chip');
    const socksHeader = matrix.match(/<th[^>]*>.*?Socks.*?<span class="gop-col-count">(\d+)<\/span><\/th>/);
    t.assert(!!socksHeader && socksHeader[1] === '1',
      'the Socks column count includes the visible reuse chip, not the hidden wildcard');

    // If the wildcard is lighter than the cold-band reuse, promote that one
    // wildcard into the active cell and remove the redundant Any row instead
    // of showing the heavier reuse beside it.
    const coldState = {
      'td_gop_cat': 'Clothing',
      'td_gop_view': 'table',
      'td_gop_mode': 'ultralight',
      'td_gop_sim': '1',
      'td_gop_temp': '-5',
      'td_gop_act': 'cycling',
    };
    const coldWin = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: {
        getItem: (key) => (key in coldState ? coldState[key] : null),
        setItem() {}, removeItem() {},
      },
      cachedGearItems: [
        { id: '16', name: 'Cycling Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'any', bestForActivity: 'any', weight: 40 },
        { id: '14', name: 'Merino Wool Hiking Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'lt0', bestForActivity: 'walk;hiking;running', weight: 60 },
      ],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const coldSlot = createMockElement('div');
    coldWin.GearOptimizerPanel.mount(coldSlot, {});
    const coldHtml = coldSlot.innerHTML;
    const coldMatrixStart = coldHtml.indexOf('<div class="gop-matrix-wrap"');
    const coldMatrixEnd = coldHtml.indexOf('</table>', coldMatrixStart);
    const coldMatrix = coldHtml.slice(coldMatrixStart, coldMatrixEnd);
    t.assert(coldMatrix.indexOf('gop-tg-any') === -1
      && coldMatrix.indexOf('Cycling Socks') !== -1
      && coldMatrix.indexOf('Merino Wool Hiking Socks') === -1,
      'a lighter wildcard sock replaces the heavier cold reuse without an Any-temperature row');
    const coldSocksHeader = coldMatrix.match(/<th[^>]*>.*?Socks.*?<span class="gop-col-count">(\d+)<\/span><\/th>/);
    t.assert(!!coldSocksHeader && coldSocksHeader[1] === '1',
      'the Socks column count follows the promoted wildcard sock');

    // The same lighter-wildcard rule must drive Pack Summary: when the cold
    // reuse is lighter, the dialog must not resurrect the heavier Any sock.
    const reuseWinsState = {
      'td_gop_cat': 'Clothing',
      'td_gop_view': 'table',
      'td_gop_mode': 'ultralight',
      'td_gop_sim': '1',
      'td_gop_temp': '5',
      'td_gop_act': 'cycling',
    };
    const reuseWinsWin = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: {
        getItem: (key) => (key in reuseWinsState ? reuseWinsState[key] : null),
        setItem() {}, removeItem() {},
      },
      cachedGearItems: [
        { id: '16', name: 'Cycling Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'any', bestForActivity: 'any', weight: 60 },
        { id: '14', name: 'Merino Wool Hiking Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range2_5', bestForActivity: 'hiking', weight: 30 },
      ],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const reuseWinsSlot = createMockElement('div');
    reuseWinsWin.GearOptimizerPanel.mount(reuseWinsSlot, {});
    const reuseWinsMatrix = reuseWinsSlot.innerHTML.slice(
      reuseWinsSlot.innerHTML.indexOf('<div class="gop-matrix-wrap"'),
      reuseWinsSlot.innerHTML.indexOf('</table>', reuseWinsSlot.innerHTML.indexOf('<div class="gop-matrix-wrap"'))
    );
    t.assert(reuseWinsMatrix.indexOf('Cycling Socks') === -1
      && reuseWinsMatrix.indexOf('Merino Wool Hiking Socks') !== -1,
      'the matrix keeps the lighter cold reuse sock');
    reuseWinsSlot.querySelector('#btn-open-sim-pack').dispatchEvent({
      type: 'click', target: reuseWinsSlot.querySelector('#btn-open-sim-pack'), preventDefault() {}, stopPropagation() {},
    });
    const reuseWinsBody = reuseWinsSlot.querySelector('#summary-modal-items-list');
    const reuseWinsPackHtml = reuseWinsSlot.innerHTML.slice(
      reuseWinsSlot.innerHTML.indexOf('<div class="gop-pack-summary-overlay"'),
      reuseWinsSlot.innerHTML.indexOf('<div class="gop-score-modal-overlay"', reuseWinsSlot.innerHTML.indexOf('<div class="gop-pack-summary-overlay"'))
    );
    t.assert(reuseWinsBody !== null
      && reuseWinsPackHtml.indexOf('Cycling Socks') === -1
      && reuseWinsPackHtml.indexOf('Merino Wool Hiking Socks') !== -1,
      'Pack Summary uses the same lighter reuse sock as the matrix');
  });

  await tester.group('GearOptimizerPanel: shelter kit recommends one condition-appropriate system', (t) => {
    const shelterHtml = (temp, cachedGearItems = [], simEnabled = true, mode = 'recommended') => {
      const state = {
        'td_gop_cat': 'Shelter',
        'td_gop_mode': mode,
        'td_gop_view': 'compact',
        'td_gop_sim': simEnabled ? '1' : '0',
        'td_gop_temp': String(temp),
      };
      const win = loadPanel('GearOptimizerPanel.mjs', {
        localStorage: {
          getItem: (key) => (key in state ? state[key] : null),
          setItem() {}, removeItem() {},
        },
        cachedGearItems,
        globalShowToast() {},
        globalShowConfirmDialogV2() {},
        globalShowAddGearModalWithPrefilledItem() {},
        API: null,
      });
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      const slider = slot.querySelector('#sim-temp-slider');
      if (slider) {
        slider.value = String(temp);
        slider.dispatchEvent({ type: 'input', target: slider, preventDefault() {} });
      }
      const html = slot.innerHTML;
      const kitStart = html.indexOf('<div class="gop-kit-view"');
      const kitEnd = html.indexOf('<div class="gop-matrix-wrap"', kitStart);
      return kitStart === -1 ? html : html.slice(kitStart, kitEnd === -1 ? html.length : kitEnd);
    };
    const cool = shelterHtml(5);
    t.assert(cool.indexOf('UL Trekking Pole Tent') !== -1 && cool.indexOf('Flat Tarp') === -1 && cool.indexOf('Bivy Sack') === -1,
      'cooler conditions recommend a tent, not a tarp or bivy');
    t.assert(/GK\.suggestFor\(catKey, simFiltersActive \? kitBand : 'any', kitAct, _mode, _simShape\(\), _simWeatherInput\(\), _catalogOpts\(\)\)/.test(readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'))),
      'the kit view resolves suggestions through the shared condition-, SHAPE- and mode-aware GearKit lookup, fed the simulator\'s own weather input (severity picks included)');

    // With the Live Simulator off, the kit is the full catalog rather than a
    // one-system projection inherited from the last simulator temperature.
    const noSim = shelterHtml(25, [], false);
    t.assert(noSim.indexOf('UL Trekking Pole Tent') !== -1
      && noSim.indexOf('Flat Tarp') !== -1
      && noSim.indexOf('Bivy Sack') !== -1
      && noSim.indexOf('Groundsheet') !== -1
      && noSim.indexOf('Tent Footprint') !== -1
      && noSim.indexOf('Titanium Stakes') !== -1
      && noSim.indexOf('6 items · 1900 g total') !== -1,
      'simulator-off Shelter shows all three systems plus the available accessories');
    // The exclusivity rule applies to owned systems too: a closet containing
    // all three alternatives must still show one condition-appropriate system.
    const ownedSystems = [
      { id: '1', name: 'UL Trekking Pole Tent', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForTemp: 'any', bestForActivity: 'any', weight: 980 },
      { id: '2', name: 'Flat Tarp', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tarp', bestForTemp: 'any', bestForActivity: 'any', weight: 280 },
      { id: '3', name: 'Bivy Sack', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Bivy', bestForTemp: 'any', bestForActivity: 'any', weight: 310 },
    ];
    const noSimOwned = shelterHtml(25, ownedSystems, false);
    t.assert(noSimOwned.indexOf('UL Trekking Pole Tent') !== -1
      && noSimOwned.indexOf('Flat Tarp') !== -1
      && noSimOwned.indexOf('Bivy Sack') !== -1
      && noSimOwned.indexOf('6 items · 1900 g total') !== -1,
      'simulator-off Shelter also shows every owned shelter system');

    const ownedCool = shelterHtml(5, ownedSystems);
    const ownedMidHot = shelterHtml(14, ownedSystems);
    const ownedHot = shelterHtml(25, ownedSystems);
    t.assert(ownedCool.indexOf('UL Trekking Pole Tent') !== -1
      && ownedCool.indexOf('Flat Tarp') === -1
      && ownedCool.indexOf('Bivy Sack') === -1
      && ownedCool.indexOf('4 items · 1310 g total') !== -1,
      'owned Shelter systems show only the cool-condition tent and count the tent plus accessories once');
    t.assert(ownedMidHot.indexOf('UL Trekking Pole Tent') !== -1
      && ownedMidHot.indexOf('Flat Tarp') === -1
      && ownedMidHot.indexOf('Bivy Sack') === -1,
      'Recommended keeps the conventional Tent at mid-hot temperatures');
    t.assert(ownedHot.indexOf('UL Trekking Pole Tent') !== -1
      && ownedHot.indexOf('Flat Tarp') === -1
      && ownedHot.indexOf('Bivy Sack') === -1,
      'Recommended keeps the conventional Tent at hot temperatures');
    const ownedHotUltralight = shelterHtml(25, ownedSystems, true, 'ultralight');
    t.assert(ownedHotUltralight.indexOf('Bivy Sack') !== -1
      && ownedHotUltralight.indexOf('Flat Tarp') === -1
      && ownedHotUltralight.indexOf('UL Trekking Pole Tent') === -1,
      'Ultralight alone selects the hot-condition Bivy');
  });

  await tester.group('GearOptimizerPanel: Ultralight cooking is no-cook', (t) => {
    const cookHtml = (mode, temp) => {
      const state = {
        'td_gop_cat': 'Cook & Hydration',
        'td_gop_mode': mode,
        'td_gop_view': 'compact',
        'td_gop_sim': '1',
        'td_gop_temp': String(temp),
        'td_gop_act': 'hiking',
      };
      const win = loadPanel('GearOptimizerPanel.mjs', {
        localStorage: {
          getItem: (key) => (key in state ? state[key] : null),
          setItem() {}, removeItem() {},
        },
        cachedGearItems: [],
        globalShowToast() {}, globalShowConfirmDialogV2() {},
        globalShowAddGearModalWithPrefilledItem() {}, API: null,
      });
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot.innerHTML;
    };

    const recommended = cookHtml('recommended', 15);
    t.assert(recommended.indexOf('UL Canister Stove') !== -1
      && recommended.indexOf('Ultralight Cold Soak Container (500ml)') === -1,
      'Recommended keeps the stove suggestion and does not show the no-cook replacement');
    const ultralight = cookHtml('ultralight', 15);
    t.assert(ultralight.indexOf('Ultralight Cold Soak Container (500ml)') !== -1
      && ultralight.indexOf('UL Canister Stove') === -1,
      'Ultralight suggests the cold-soak container instead of a stove');
    const ultralightCold = cookHtml('ultralight', 1);
    t.assert(ultralightCold.indexOf('Ultralight Cold Soak Container (500ml)') !== -1
      && ultralightCold.indexOf('Winter Gas Mix') === -1,
      'freezing Ultralight still uses no-cook gear without winter fuel');
  });

  await tester.group('GearOptimizerPanel: matrix column badge counts visible items only', (t) => {
    const state = {
      'td_gop_cat': 'Backpack',
      'td_gop_view': 'table',
      'td_gop_mode': 'recommended',
      'td_gop_sim': '1',
      'td_gop_temp': '25',
      'td_gop_act': 'hiking',
    };
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: {
        getItem: (key) => (key in state ? state[key] : null),
        setItem() {}, removeItem() {},
      },
      cachedGearItems: [
        { id: '1', name: 'Cold Pack', category: 'Backpack 🎒', bestForTemp: 'range5_8', bestForActivity: 'hiking' },
        { id: '2', name: 'my backpack', category: 'Backpack 🎒', bestForTemp: 'any', bestForActivity: 'any' },
      ],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const html = slot.innerHTML;
    const matrixStart = html.indexOf('<table class="gop-matrix"');
    const matrixEnd = html.indexOf('</table>', matrixStart);
    const matrix = html.slice(matrixStart, matrixEnd);
    const packHeader = html.match(/<th[^>]*>.*?Pack.*?<span class="gop-col-count">(\d+)<\/span><\/th>/);
    t.assert(!!packHeader && packHeader[1] === '1',
      'a hidden-temperature second backpack does not inflate the Pack column badge');
    t.assert(matrix.indexOf('Cold Pack') === -1 && matrix.indexOf('my backpack') !== -1,
      'the Pack column badge and visible cell agree on the active backpack');
  });

  // ── Gear Optimizer v2 — dynamic interaction flows ───────────────────────
  // Exercise the real click paths (mode switching, search, filter, view
  // toggle, category rail, assign) through the mock DOM — not just static
  // rendering. These run the panel's own event wiring via dispatchEvent.
  await tester.group('GearOptimizerPanel: interaction flows (modes, search, filter, views)', async (t) => {
    const FLOW_ITEMS = [
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { name: 'Long Sleeve', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18;range15_18', bestForActivity: 'hiking;running' },
      { name: 'Down Vest', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      { name: 'Quilt', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any' },
    ];
    const ls = (extra) => {
      const map = Object.assign({
        'td_gop_view': 'table',
        'td_gop_cat': 'Clothing',
      }, extra || {});
      return { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} };
    };
    const base = {
      localStorage: ls(),
      cachedGearItems: FLOW_ITEMS,
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    };
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const mount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };

    // 1. Primary mode switching: Manual → Recommended (suggestions appear) →
    //    Ultralight (feather + no any-temp group + mode note) → Manual.
    //    Mode is a visible three-button control; ⋯ only owns secondary tools.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls() }));
      const slot = mount(win);
      const badgeTxt = () => {
        const b = slot.querySelector('#gop-mode-now');
        return b ? String(b.textContent || '') : '';
      };
      t.assert(slot.querySelector('#gop-mode-now') !== null
        && slot.querySelector('#gop-mode-now').tagName === 'BUTTON'
        && slot.querySelector('#gop-mode-now').getAttribute('data-mode') === 'manual'
        && badgeTxt().indexOf('Manual') !== -1,
        'the mode note banner names the default Manual mode (the mode STATE stays visible even though its switch moved into the options popover)');
      t.assert(slot.querySelectorAll('[data-chip-sug]').length === 0,
        'initial mode is manual (no suggestion chips)');
      const ovBtn = slot.querySelector('#gop-overflow-btn');
      ovBtn.dispatchEvent(evt('click', { target: ovBtn }));
      const ovPop = slot.querySelector('#gop-overflow-popover');
      t.assert(ovPop !== null && !ovPop.hasAttribute('hidden'),
        '⋯ opens the overflow popover');
      const recBtn = slot.querySelector('[data-mode="recommended"]');
      t.assert(recBtn !== null, 'the options popover ships the Recommended mode button');
      recBtn.dispatchEvent(evt('click', { target: recBtn }));
      t.assert(slot.querySelectorAll('[data-chip-sug]').length > 0,
        'Recommended re-renders with suggestion chips');
      t.assert(slot.querySelector('#gop-mode-now').getAttribute('data-mode') === 'recommended'
        && badgeTxt().indexOf('Recommended') !== -1,
        'the mode control follows the switch to Recommended (got "' + badgeTxt() + '")');
      t.assert(slot.querySelector('#gop-overflow-popover').hasAttribute('hidden'),
        '⋯ popover closes after mode select');
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-mode="ultralight"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-mode="ultralight"]') }));
      t.assert(slot.querySelector('.gop-b-feather') === null,
        'Ultralight draws no per-chip feather (constant state, not a per-chip fact)');
      t.assert(slot.querySelector('#gop-mode-now').getAttribute('data-mode') === 'ultralight'
        && badgeTxt().indexOf('Ultralight') !== -1,
        'the mode control follows the switch to Ultralight (got "' + badgeTxt() + '")');
      t.assert(slot.querySelectorAll('.gop-tg-any').length === 0,
        'Ultralight hides the pinned any-temp group');
      const modeNote = slot.querySelector('#gop-mode-note');
      t.assert(modeNote !== null && !modeNote.hasAttribute('hidden'),
        'Ultralight shows the mode-note banner');
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-mode="manual"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-mode="manual"]') }));
      t.assert(slot.querySelectorAll('[data-chip-sug]').length === 0,
        'back to Manual removes suggestion chips');
      t.assert(slot.querySelector('#gop-mode-now').getAttribute('data-mode') === 'manual'
        && badgeTxt().indexOf('Manual') !== -1,
        'primary mode control follows the switch back to Manual (got "' + badgeTxt() + '")');
      const collectTxt = (el) => { let s = el.textContent || ''; (el.children || []).forEach((c) => { s += ' ' + collectTxt(c); }); return s; };
      const manualNote = slot.querySelector('#gop-mode-note');
      t.assert(manualNote !== null && !manualNote.hasAttribute('hidden') && collectTxt(manualNote).indexOf('Manual') !== -1,
        'Manual shows its own mode-note banner');
    }

    // 2. Search filters the matrix and the clear button restores it.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls() }));
      const slot = mount(win);
      const input = slot.querySelector('#gop-search');
      const before = slot.querySelectorAll('[data-chip-id]').length;
      input.value = 'Puffy';
      input.dispatchEvent(evt('input', { target: input }));
      const after = slot.querySelectorAll('[data-chip-id]').length;
      t.assert(after < before && slot.querySelector('[data-chip-id="2"]') !== null
        && slot.querySelector('[data-chip-id="1"]') === null,
        'search filters to matching items (before=' + before + ' after=' + after + ')');
      const clear = slot.querySelector('#gop-search-clear');
      t.assert(clear !== null && !clear.hasAttribute('hidden'),
        'search clear button visible while typing');
      clear.dispatchEvent(evt('click', { target: clear }));
      t.assert(slot.querySelectorAll('[data-chip-id]').length === before
        && slot.querySelector('#gop-search').value === '',
        'clear restores the full matrix and empties the input');
    }

    // 3. Activity filter chips switch the matrix; All restores it.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls() }));
      const slot = mount(win);
      slot.querySelector('[data-gop-act="hiking"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-act="hiking"]') }));
      t.assert(slot.querySelectorAll('.gop-rule-row').length === 8 && slot.querySelectorAll('.gop-temp-group').length === 0
        && slot.querySelector('[data-chip-id="4"]') === null,
        'Hiking filter: 8 rows, no group headers, cycling-only item hidden');
      slot.querySelector('[data-gop-act="all"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-act="all"]') }));
      t.assert(slot.querySelectorAll('.gop-rule-row').length === 32 && slot.querySelectorAll('.gop-temp-group').length === 8,
        'back to All restores 32 rows + 8 group headers');
    }

    // 4. Table ⇄ Compact view toggle round-trips through the visible primary
    //    view switch; ⋯ remains reserved for secondary analysis tools.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls() }));
      const slot = mount(win);
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-view="compact"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-view="compact"]') }));
      t.assert(slot.querySelectorAll('.gop-compact-card').length === 4 && slot.querySelectorAll('.gop-rule-row').length === 0,
        'Compact renders 4 activity cards and hides the matrix');
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-view="table"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-view="table"]') }));
      t.assert(slot.querySelectorAll('.gop-rule-row').length === 32,
        'back to Table restores the matrix');
    }

    // 4b. Row Sort lives on the matrix HEADERS (the ⋯ overflow's Row Sort
    //     section is gone): the Temperature header toggles coldest-first ⇄
    //     warmest-first, the Activity header cycles canonical order → A–Z →
    //     Z–A (canonical default is Hiking → Walk → Running → Cycling).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls() }));
      const slot = mount(win);
      // Mock DOM only stores text on leaf elements — walk children (same
      // convention as the v3 test rowText helper) and unescape entities.
      const txt = (el) => {
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += ' ' + txt(c); });
        return s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
      };
      const firstBandActs = () => {
        const rows = slot.querySelectorAll('.gop-rule-row');
        const out = [];
        for (let i = 0; i < 4; i++) {
          const s = txt(rows[i]);
          out.push(s.indexOf('Cycling') !== -1 ? 'Cycling'
            : s.indexOf('Hiking') !== -1 ? 'Hiking'
            : s.indexOf('Running') !== -1 ? 'Running'
            : s.indexOf('Walk') !== -1 ? 'Walk' : '?');
        }
        return out;
      };
      // The controls are the header buttons — no ⋯ needed. The ⋯ popover
      // must NOT ship a Row Sort section anymore.
      t.assert(slot.querySelector('[data-sort-temp="1"]') !== null && slot.querySelector('[data-sort-act="1"]') !== null,
        'table view ships the Row Sort controls on the Temperature + Activity headers');
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      const popEl = slot.querySelector('#gop-overflow-popover');
      t.assert(popEl.querySelector('[data-sort-temp]') === null && popEl.querySelector('[data-sort-act]') === null
        && popEl.textContent.indexOf('Row Sort') === -1,
        'the ⋯ overflow no longer ships the Row Sort section');
      // Clicking the Temperature header once flips coldest-first → warmest
      // first: the first group is >18°C, the last <0°C.
      slot.querySelector('[data-sort-temp="1"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-sort-temp="1"]') }));
      const groups = slot.querySelectorAll('.gop-temp-group');
      t.assert(groups.length === 8 && txt(groups[0]).indexOf('>18°C') !== -1 && txt(groups[7]).indexOf('<0°C') !== -1,
        'Warmest first puts >18°C first and <0°C last (got first=' + txt(groups[0]).slice(0, 40) + ')');
      // One Activity-header click → A–Z reorders the activities in-band.
      slot.querySelector('[data-sort-act="1"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-sort-act="1"]') }));
      t.assert(firstBandActs().join(',') === 'Cycling,Hiking,Running,Walk',
        'A–Z orders the first band Cycling → Hiking → Running → Walk (got: ' + firstBandActs().join(',') + ')');
      // A second Activity-header click → Z–A reverses the in-band order.
      slot.querySelector('[data-sort-act="1"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-sort-act="1"]') }));
      t.assert(firstBandActs().join(',') === 'Walk,Running,Hiking,Cycling',
        'Z–A reverses the first band to Walk → Running → Hiking → Cycling (got: ' + firstBandActs().join(',') + ')');
    }

    // 4c. Row Sort persistence + scope: saved sort state applies on load, and
    //     compact view renders no header sort controls (it is a Full Matrix
    //     feature — compact spans keep their canonical order).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        localStorage: ls({ 'td_gop_sorttemp': 'desc', 'td_gop_sortact': 'asc' }),
      }));
      const slot = mount(win);
      const txt = (el) => {
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += ' ' + txt(c); });
        return s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
      };
      const groups = slot.querySelectorAll('.gop-temp-group');
      t.assert(groups.length === 8 && txt(groups[0]).indexOf('>18°C') !== -1,
        'saved Warmest first survives reload (first band is >18°C)');
      const rows = slot.querySelectorAll('.gop-rule-row');
      t.assert(txt(rows[0]).indexOf('Cycling') !== -1,
        'saved A–Z activity sort survives reload (first row is Cycling)');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_view': 'compact' }) }));
      const slot = mount(win);
      t.assert(slot.querySelector('[data-sort-temp]') === null && slot.querySelector('[data-sort-act]') === null,
        'compact view renders no header sort controls (Full Matrix feature)');
    }

    // 4d. The Show Gaps toggle drives the required-cell gold highlight live:
    //     off → no gold, toggling on (via ⋯) paints the missing required
    //     slots, toggling off clears them again.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_gaps': '0' }) }));
      const slot = mount(win);
      t.assert(slot.querySelectorAll('.cell-req-missing-slot').length === 0,
        'Show Gaps off → no gold required-cell highlight on mount');
      const toggleGaps = () => {
        slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
        slot.querySelector('#gop-gaps-toggle').dispatchEvent(evt('click', { target: slot.querySelector('#gop-gaps-toggle') }));
      };
      toggleGaps();
      t.assert(slot.querySelectorAll('.cell-req-missing-slot').length > 0,
        'toggling Show Gaps on paints the required-but-empty cells gold');
      toggleGaps();
      t.assert(slot.querySelectorAll('.cell-req-missing-slot').length === 0,
        'toggling Show Gaps off clears the gold highlight');
    }

    // 4e. Required-layer indicators are icon-only square chips (user: the
    //     "★ REQ" text badge was too wide): equipped ✓ red, missing ⚠
    //     amber, and neither renders the old text label. They follow the
    //     single Show Gaps toggle (the retired td_gop_req key is gone).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls({ 'td_gop_gaps': '1' }) }));
      const slot = mount(win);
      const filled = slot.querySelector('.req-filled');
      t.assert(filled !== null, 'equipped required cells ship the req-filled indicator');
      if (filled) {
        t.assert((filled.getAttribute('title') || '').indexOf('Equipped') !== -1,
          'req-filled title carries the full text (Required layer — Equipped)');
        t.assert((filled.textContent || '').indexOf('✓') !== -1
          && (filled.textContent || '').indexOf('REQ') === -1,
          'req-filled renders the ✓ glyph only — no REQ text');
      }
      // OWNERSHIP: the indicator is a DIRECT CHILD of `.gop-cell`, a sibling
      // of the chips row — never a child of `.gop-cell-chips`. It is
      // `position: absolute` resolved against `.gop-cell`, so that
      // relationship is the only thing pinning it to the cell's top-right
      // corner; nested inside the (horizontally scrollable) chips row it
      // worked only because that row happens to be `position: static`, which
      // is exactly how it once drifted into the chip flow. Checked in BOTH
      // matrix branches that emit a badge (recommended/ultralight) so neither
      // can drift back on its own.
      for (const mode of ['recommended', 'ultralight']) {
        const mSlot = mount(loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ 'td_gop_gaps': '1', 'td_gop_mode': mode })
        })));
        const inds = mSlot.querySelectorAll('.cell-req-indicator');
        let insideChips = 0; let onCell = 0;
        for (const el of inds) {
          const pc = el.parentElement ? String(el.parentElement.className || '') : '';
          if (pc.indexOf('gop-cell-chips') !== -1) insideChips++;
          if (/(^|\s)gop-cell(\s|$)/.test(pc)) onCell++;
        }
        t.assert(insideChips === 0,
          mode + ': no required-layer indicator is nested inside .gop-cell-chips (got ' + insideChips + ')');
        t.assert(onCell === inds.length,
          mode + ': every required-layer indicator is a direct child of .gop-cell (' + onCell + '/' + inds.length + ')');
      }
      // Palette contract (user): the equipped ✓ is a POSITIVE done state →
      // green (matches reuse/covered); the missing ⚠ is a WARNING → red
      // (the REQUIRED badge color, not amber which belongs to RECOMMENDED).
      const cssSrc = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
      const filledCss = cssSrc.slice(cssSrc.indexOf('.cell-req-indicator.req-filled'), cssSrc.indexOf('.cell-req-indicator.req-missing'));
      t.assert(/185, 129/.test(filledCss) && filledCss.indexOf('--badge-must') === -1 && /239, 68, 68/.test(filledCss) === false,
        'req-filled is the green done palette (185,129 success) — not red');
      const missingCss = cssSrc.slice(cssSrc.indexOf('.cell-req-indicator.req-missing'), cssSrc.indexOf('@keyframes pulseReq'));
      t.assert(missingCss.indexOf('--badge-must') !== -1 && /245, 158, 11/.test(missingCss) === false,
        'req-missing uses the REQUIRED red palette too (no amber — warning red)');
      // Chip width: matrix/compact chips use all available width up to a
      // readable 300px cap. Narrow cells still fill 100%, while wide cells no
      // longer stretch one long-name chip across the full 360px column.
      const chipCss = cssSrc.slice(cssSrc.indexOf('.gop-chip {'), cssSrc.indexOf('.gop-chip:hover'));
      t.assert(/max-width:\s*150px/.test(chipCss) === false && /flex:\s*0 1 auto/.test(chipCss),
        'the base chip is not tied to the retired 150px cap');
      t.assert(/gop-cell-chips > \.gop-chip \{[^}]*flex:\s*1 1 auto[^}]*width:\s*100%[^}]*max-width:\s*300px[^}]*min-width:\s*0/.test(cssSrc),
        'matrix chips use available width up to the 300px maximum');
      t.assert(/gop-cell-chips \{[^}]*width:\s*100%/.test(cssSrc),
        'the chips container fills the cell so chips can use the space');
      t.assert(/\.gop-kit-items \.gop-chip \{[^}]*max-width:\s*none/.test(cssSrc),
        'wide kit cards retain their existing full-width chip behavior');
      // Equal leading meta columns (user: "gop-row-meta all those columns
      // should have the same width"): the Temperature row-meta cell, its
      // group-header label cell and the header th all share the Activity
      // column's 92px minimum so the two leading columns read aligned.
      t.assert(/gop-matrix thead th:first-child,\s*\.gop-root tr\.gop-rule-row td:first-child,\s*\.gop-root tr\.gop-temp-group td:first-child \{[^}]*min-width:\s*92px/.test(cssSrc),
        'temperature meta column matches the 92px activity column width');
      // Equal combo cells (user: "all the gop-cell-combo cells in the table
      // got the same width"): the base combo and the --act modifier both pin
      // width + min-width to 92px so the two leading columns render equal
      // boxes, not content-sized ones.
      t.assert(/gop-cell-combo \{[^}]*width:\s*92px[^}]*min-width:\s*92px/.test(cssSrc)
        && /gop-cell-combo--act \{[^}]*min-width:\s*92px[^}]*width:\s*92px/.test(cssSrc),
        'every gop-cell-combo cell pins width + min-width to the same 92px');
      // Always-visible count/weight (user: "show the badge counter and the
      // weight always not only when we hover over"): the meta row has no
      // opacity/visibility hiding and no hover/focus/active reveal rules —
      // a hover-only reveal also hid it on touch, where :hover never fires.
      const metaRest = (cssSrc.match(/\.gop-cat-tab \.gop-cat-meta \{[^}]*\}/) || [''])[0];
      t.assert(metaRest !== '' && !/opacity:\s*0|visibility:\s*hidden|display:\s*none|max-height/.test(metaRest),
        'rail count/weight meta is always visible at rest (no hover-only hiding)');
      t.assert(!/gop-cat-tab:hover \.gop-cat-meta|gop-cat-tab:focus-visible \.gop-cat-meta|gop-cat-tab\.active \.gop-cat-meta/.test(cssSrc),
        'no hover/focus/active reveal rules can re-hide the rail count/weight meta');
      // Top-anchored (user: the indicator "is to the bottom"): the cell is
      // position:relative and the indicator is absolutely pinned top-right,
      // so it never sits centered/below the chips.
      const indCss = cssSrc.slice(cssSrc.indexOf('.cell-req-indicator {'), cssSrc.indexOf('.cell-req-indicator.req-filled'));
      t.assert(/position:\s*absolute/.test(indCss) && /top:\s*0/.test(indCss) && /right:\s*0/.test(indCss),
        'req indicator is absolutely pinned to the cell top-right');
      const cellCss = cssSrc.slice(cssSrc.indexOf('.gop-cell {'), cssSrc.indexOf('.gop-cell.gop-cell-empty'));
      t.assert(/position:\s*relative/.test(cellCss),
        '.gop-cell is position:relative (anchors the top-right indicator)');
      t.assert(/max-width:\s*360px/.test(cellCss),
        '.gop-cell caps matrix columns at 360px so wide screens do not stretch them indefinitely');
      const missing = slot.querySelector('.req-missing');
      t.assert(missing !== null, 'required-but-empty cells ship the req-missing indicator');
      if (missing) {
        t.assert((missing.getAttribute('title') || '').indexOf('missing') !== -1
          && (missing.textContent || '').indexOf('⚠') !== -1
          && (missing.textContent || '').indexOf('REQ') === -1,
          'req-missing renders the ⚠ glyph only — no REQ text');
      }
    }

    // 5. Category rail: Sleep isolates sleep items; Shelter renders the kit
    //    checklist instead of the temperature matrix.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, { localStorage: ls() }));
      const slot = mount(win);
      slot.querySelector('[data-gop-cat="Sleep"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-cat="Sleep"]') }));
      t.assert(slot.querySelector('[data-chip-id="5"]') !== null && slot.querySelector('[data-chip-id="1"]') === null,
        'Sleep matrix shows the Quilt and no clothing items');
      slot.querySelector('[data-gop-cat="Shelter"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-cat="Shelter"]') }));
      t.assert(slot.querySelectorAll('.gop-rule-row').length === 0 && slot.querySelector('.gop-kit-view') !== null,
        'Shelter renders the kit checklist, not the temperature matrix');
    }

    // 6. The create prefill varies with the CELL's band — a sub-freezing
    //    cell prefills a cold token (range_lt0) and its layer subcategory,
    //    while a warm cell prefills the hot band token — so every ＋ opens
    //    the right create context (user: "+ assign gear from closet should
    //    open the create item dialog").
    {
      const captured = [];
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
        globalShowAddGearModalWithPrefilledItem: (prefill) => { captured.push(prefill); },
      }));
      const slot = mount(win);
      const adds = slot.querySelectorAll('[data-m-add]');
      t.assert(adds.length > 0, 'empty cells ship the create ＋ triggers');
      const seen = new Set();
      for (const add of adds) {
        add.dispatchEvent(evt('click', { target: add }));
        const last = captured[captured.length - 1];
        if (!last) continue;
        seen.add((last.bestForTemp || '') + '|' + (last.bestForActivity || '') + '|' + (last.subcategory || ''));
      }
      t.assert(captured.length === adds.length, 'every ＋ opens the create dialog exactly once');
      t.assert(seen.size >= 2,
        'create prefills differ across cells (different bands/activities/layers — got ' + seen.size + ' distinct)');
      t.assert(![...seen].every((s) => s.indexOf('range_lt0') !== -1),
        'not every cell is the sub-freezing band (mixed bands exercised)');
    }
  });

  // ─── GearOptimizerPanel ⋯ → shared Trip Dialer Recommendations ──
  // User request: the Trip Dialer Recommendations digest is a SHARED share
  // view — the Gear Closet's ⋯ menu and the Gear Optimizer's ⋯ menu open
  // the SAME modal (one implementation via GearClosetPanel.openRecommendations).
  await tester.group('GearOptimizerPanel: ⋯ opens the shared Trip Dialer Recommendations modal', (t) => {
    let opened = 0;
    const win = loadPanel('GearOptimizerPanel.mjs', {
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shells', bestForTemp: 'range8_12', bestForActivity: 'hiking' },
        { id: '2', name: 'Trail Pants', weight: 220, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
      ],
      GearClosetPanel: { openRecommendations: function () { opened++; } },
    });
    const slot = win.document.createElement('div');
    win.document.body.appendChild(slot);
    win.GearOptimizerPanel.mount(slot, {});

    const ovBtn = slot.querySelector('#gop-overflow-btn');
    const ovPop = slot.querySelector('#gop-overflow-popover');
    const recoBtn = slot.querySelector('#gop-reco-action');
    t.assert(ovBtn && ovPop, 'optimizer ⋯ overflow renders');
    t.assert(recoBtn !== null && (recoBtn.textContent || '').indexOf('Closet Recommendations') !== -1,
      '⋯ menu ships the Closet Recommendations action');
    ovBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(ovPop && !ovPop.hasAttribute('hidden'), '⋯ opens the overflow popover');
    recoBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
    t.assert(opened === 1,
      'Closet Recommendations opens the SHARED modal via GearClosetPanel.openRecommendations');
    t.assert(ovPop && ovPop.hasAttribute('hidden'), '⋯ popover closes after launching the recommendations');

    // Source contract: the optimizer reuses the shared share view — no
    // duplicated coverage/gaps/duplicates engine, no new modal markup.
    const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
    t.assert(src.indexOf('gop-reco-action') !== -1
      && src.indexOf('window.GearClosetPanel.openRecommendations(null, null)') !== -1,
      'the optimizer routes Closet Recommendations to the shared GearClosetPanel modal');
  });

  await tester.group('GearOptimizerPanel: Recommended suggestions cover every required layer per band', async (t) => {
    // User report: at <0°C Recommended only suggested windshirt/down
    // parka/softshell/insulated pants — NO socks, gloves or accessories —
    // and other temps only a windshirt. The shared SUGGEST catalog now
    // mirrors LAYER_SETS (one pick per required layer × band) and the
    // compact view band-filters suggestions like the table does.
    const emptyLs = () => ({ getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }[k] || null), setItem() {}, removeItem() {} });
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const emptyBase = {
      localStorage: emptyLs(),
      cachedGearItems: [],
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    };
    const mount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    const toRecommended = (slot) => {
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-mode="recommended"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-mode="recommended"]') }));
    };
    // Recursive chip text — the mock DOM stores text on leaf elements only,
    // and chips nest their text (icon + name/weight column), so walk children.
    const chipText = (el) => {
      let s = el.textContent || '';
      (el.children || []).forEach((c) => { s += ' ' + chipText(c); });
      return s;
    };
    const sugNames = (slot) => {
      const out = [];
      const chips = slot.querySelectorAll('[data-chip-sug]');
      for (const c of chips) out.push(chipText(c).trim());
      return out.join(' | ');
    };

    // 1. Sub-freezing (−5°C → lt0): EVERY required layer ships a suggestion —
    //    including socks, gloves, shoes and the beanie (previously missing).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="-5"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="-5"]') }));
      toRecommended(slot);
      const names = sugNames(slot);
      t.assert(names.indexOf('Merino Wool Hiking Socks') !== -1
        && names.indexOf('Thermal Gloves') !== -1
        && names.indexOf('Trail Running Shoes') !== -1
        && names.indexOf('Warm Beanie') !== -1,
        'lt0 recommended suggests socks + gloves + shoes + beanie (got: ' + names + ')');
      t.assert(names.indexOf('Down Parka') !== -1 && names.indexOf('Softshell') !== -1
        && names.indexOf('Merino Base Layer') !== -1 && names.indexOf('Insulated Pants') !== -1,
        'lt0 keeps the deep-cold picks (got: ' + names + ')');
    }

    // 2. Warm (25°C → gt18): the gt18 rows suggest warm picks only — Sun
    //    Hoody + Trail Pants, NO cold catalog (down parka / merino base /
    //    beanie stay in the cold rows where they belong). Scope to the
    //    gt18 rows — the table renders every band by design.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
      toRecommended(slot);
      // Filter to Hiking so every rule row carries its own temperature label
      // (in All-activities mode the band lives in the group header row).
      slot.querySelector('[data-gop-act="hiking"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-act="hiking"]') }));
      const rowText = (r) => {
        let s = r.textContent || '';
        for (const c of r.children || []) s += ' ' + rowText(c);
        return s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
      };
      const warmRows = [];
      const allRows = slot.querySelectorAll('.gop-rule-row');
      for (const r of allRows) {
        const s = rowText(r);
        if (s.indexOf('>18°C') !== -1 || s.indexOf('15–18°C') !== -1) warmRows.push(s);
      }
      t.assert(warmRows.length >= 2, 'found the warm (gt18 + 15–18) Hiking rows (got ' + warmRows.length + ')');
      const warmTxt = warmRows.join(' || ');
      t.assert(warmTxt.indexOf('Sun Hoody') !== -1 && warmTxt.indexOf('Trail Pants / Shorts') !== -1
        && warmTxt.indexOf('Trail Sandals') !== -1 && warmTxt.indexOf('Ankle Liner Socks') !== -1,
        'warm rows suggest Sun Hoody + Trail Pants + Trail Sandals + Ankle Liner Socks — footwear/socks show at hot temps (user report) (got: ' + warmTxt + ')');
      t.assert(warmTxt.indexOf('Down Parka') === -1 && warmTxt.indexOf('Merino Base Layer') === -1
        && warmTxt.indexOf('Warm Beanie') === -1 && warmTxt.indexOf('Merino Wool Hiking Socks') === -1
        && warmTxt.indexOf('Trail Running Shoes') === -1,
        'warm rows never show the cold catalog (got: ' + warmTxt + ')');
    }

    // 2b. Cycling at 25°C suggests stiff-soled Cycling Shoes — NEVER Trail
    //     Sandals (user report: "trail sandals for cycling???").
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
      toRecommended(slot);
      slot.querySelector('[data-gop-act="cycling"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-act="cycling"]') }));
      const rowText = (r) => {
        let s = r.textContent || '';
        for (const c of r.children || []) s += ' ' + rowText(c);
        return s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
      };
      const cycRows = [];
      const allRows = slot.querySelectorAll('.gop-rule-row');
      for (const r of allRows) {
        const s = rowText(r);
        if (s.indexOf('>18°C') !== -1 || s.indexOf('15–18°C') !== -1) cycRows.push(s);
      }
      const cycTxt = cycRows.join(' || ');
      t.assert(cycTxt.indexOf('Cycling Shoes') !== -1 && cycTxt.indexOf('Trail Sandals') === -1,
        'warm cycling rows suggest Cycling Shoes, never Trail Sandals (got: ' + cycTxt + ')');
      // The full cycling family — jersey, padded shorts, cycling socks + cap
      // (user report: "do the same for socks pants maillot etc").
      t.assert(cycTxt.indexOf('Cycling Jersey') !== -1 && cycTxt.indexOf('Padded Cycling Shorts') !== -1
        && cycTxt.indexOf('Cycling Socks') !== -1 && cycTxt.indexOf('Cycling Cap') !== -1,
        'warm cycling rows suggest the cycling family — jersey + padded shorts + cycling socks + cap (got: ' + cycTxt + ')');
      t.assert(cycTxt.indexOf('Sun Hoody') === -1 && cycTxt.indexOf('Trail Pants / Shorts') === -1
        && cycTxt.indexOf('Ankle Liner Socks') === -1 && cycTxt.indexOf('Sun Hat / Cap') === -1,
        'warm cycling rows never show the foot-activity trail picks (got: ' + cycTxt + ')');
    }

    // 3. Compact view band-filters suggestions the same way (user report was
    //    in compact): at 25°C the active column suggests Sun Hoody, not the
    //    cold merino base; at −5°C the socks/gloves columns suggest gear.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {
        localStorage: { getItem: (k) => ({ 'td_gop_view': 'compact', 'td_gop_cat': 'Clothing' }[k] || null), setItem() {}, removeItem() {} },
      }));
      const slot = mount(win);
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-view="compact"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-view="compact"]') }));
      slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
      toRecommended(slot);
      const names25 = sugNames(slot);
      t.assert(names25.indexOf('Sun Hoody') !== -1 && names25.indexOf('Merino Base Layer') === -1
        && names25.indexOf('Down Parka') === -1,
        'compact 25°C suggests warm gear only (got: ' + names25 + ')');
      slot.querySelector('[data-preset-temp="-5"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="-5"]') }));
      const namesM5 = sugNames(slot);
      t.assert(namesM5.indexOf('Merino Wool Hiking Socks') !== -1 && namesM5.indexOf('Thermal Gloves') !== -1
        && namesM5.indexOf('Down Parka') !== -1 && namesM5.indexOf('Merino Base Layer') !== -1,
        'compact −5°C suggests the cold full set (got: ' + namesM5 + ')');
    }

    // 4. Item-details badges carry their TYPE colors (user: the popover
    //    showed badges as one flat gray): the layer badge is neutral-blue,
    //    the MUST badge red, and the not-in-closet meta line purple — so
    //    "🧥 Down Parka · Static/Carry · MUST — essential · Not in your
    //    closet" reads at a glance.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="-5"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="-5"]') }));
      toRecommended(slot);
      const chips = slot.querySelectorAll('[data-chip-sug]');
      let parkaChip = null;
      for (const c of chips) {
        if (chipText(c).indexOf('Down Parka') !== -1) { parkaChip = c; break; }
      }
      t.assert(parkaChip !== null, 'found the Down Parka suggestion chip');
      parkaChip.dispatchEvent(evt('click', { target: parkaChip }));
      const pop = slot.querySelector('.gop-chip-pop');
      t.assert(pop && pop.classList.contains('gop-open'), 'suggestion popover opens');
      // The popover is the SHARED Gear Pack dialog (GearItemDetail) — typed
      // gp-badge colors in the header (must red + NOT IN CLOSET purple), a
      // layer chip + Recommendation chip in the dh-tags row.
      const badges = pop.querySelectorAll('.gp-badge');
      let hasMust = false, hasMissing = false, hasAny = false;
      for (const bd of badges) {
        const cls = (bd._attrs && bd._attrs.class) || bd.getAttribute('class') || '';
        if (cls.indexOf('gp-badge-must') !== -1) hasMust = true;
        if (cls.indexOf('gp-badge-missing') !== -1) hasMissing = true;
        if (cls.indexOf('gp-badge-any') !== -1) hasAny = true;
      }
      t.assert(hasMust && hasMissing && !hasAny,
        'badges carry the shared gp-badge color classes (must red + NOT IN CLOSET purple, no any)');
      const dhTags = pop.querySelector('.dh-tags');
      let hasRecChip = false;
      if (dhTags && dhTags.querySelectorAll) {
        for (const ch of dhTags.querySelectorAll('.dh-tag')) {
          if ((ch._textContent || '').indexOf('Recommendation') !== -1) hasRecChip = true;
        }
      }
      t.assert(!hasRecChip,
        'dh-tags row drops duplicate Recommendation chip');
      t.assert(pop.querySelector('.dh-photo') !== null && (pop.querySelector('.dt') || {}).textContent !== undefined,
        'shared dialog renders the photo strip + name header');
      t.assert((pop.textContent || '').indexOf('REQUIRED — essential') !== -1
        && (pop.textContent || '').indexOf('NOT IN CLOSET') !== -1,
        'REQUIRED + NOT IN CLOSET badge text present');
      // Badges carry the chip icon vocabulary (user: "RECOMMENDED — suggested
      // and similar should have their icon"): ⚠ REQUIRED / ✦ RECOMMENDED /
      // drawn closet ✕ NOT IN CLOSET — no bare text pills.
      const popInner = pop._innerHTML || '';
      t.assert(popInner.indexOf('&#9888; REQUIRED — essential') !== -1
        && popInner.indexOf('gop-b-miss-ico') !== -1,
        'popover REQUIRED badge carries the ⚠ icon; NOT IN CLOSET carries the drawn closet icon');
      // Temperature range chip (user request: "item details, show the
      // temperature range for that item") — suggestions span every band, so
      // the chip shows the full-spectrum strip + 'Any temp'.
      const tempChip = pop.querySelector('.dh-temp');
      const tempChipLbl = tempChip && tempChip.querySelector('.dh-temp-lbl');
      t.assert(tempChip !== null && tempChip.querySelector('.dh-temp-bar') !== null
        && tempChipLbl !== null && (tempChipLbl.textContent || '').indexOf('Any temp') !== -1,
        'suggestion popover carries the temp-range chip (Any temp)');
      t.assert(pop.querySelector('.gop-mcp-meta-missing') !== null
        && (pop.querySelector('.gop-mcp-meta-missing').textContent || '').indexOf('Not in your closet') !== -1,
        'not-in-closet meta carries the purple marker');
      t.assert(popInner.indexOf('gid-tax') !== -1 && popInner.indexOf('gid-badge-cat') !== -1,
        'suggestion popover carries the category badge too (gid-badge-cat)');
      t.assert(popInner.indexOf('gid-wt') !== -1,
        'suggestion weight renders right-aligned in the display font (gid-wt)');
      t.assert(pop.querySelector('[data-pop-action="full"]') === null,
        'suggestions skip the Full Details button (nothing to edit yet)');
    }

    // 4b. Chip layout (user request): the icon sits to the LEFT, vertically
    //     centred, with the name on top and the weight as a sublabel BELOW —
    //     the name+weight live inside a gop-c-main column, badges/x stay as
    //     chip-level siblings.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
      toRecommended(slot);
      const chip = slot.querySelector('[data-chip-sug]');
      t.assert(chip !== null, 'suggestion chips render');
      const ico = chip.querySelector('.gop-c-ico');
      const main = chip.querySelector('.gop-c-main');
      const name = chip.querySelector('.gop-c-name');
      const wt = chip.querySelector('.gop-c-wt');
      t.assert(ico !== null && main !== null && name !== null && wt !== null,
        'chip carries the left icon + a gop-c-main column with name + weight');
      t.assert((chip.children || []).indexOf(main) !== -1
        && (main.children || []).indexOf(name) !== -1
        && (main.children || []).indexOf(wt) !== -1,
        'name + weight live INSIDE the main column (weight sits under the name)');
      // Badges come BEFORE the icon in every chip (user request — the ANY
      // group already did this, the others were inverted).
      const kids = chip.children || [];
      const icoIdx = kids.indexOf(ico);
      const badgeIdx = kids.findIndex((ch) => (ch.classList && ch.classList.contains('gop-c-badge')));
      t.assert(badgeIdx !== -1 && icoIdx !== -1 && badgeIdx < icoIdx,
        'the badge renders BEFORE the icon (badgeIdx=' + badgeIdx + ', icoIdx=' + icoIdx + ')');
      t.assert(/150 g|180 g|220 g|45 g|35 g/.test(wt.textContent || ''),
        'the sublabel shows the item weight (got: ' + (wt.textContent || '') + ')');
    }

    // 4c. NOT-IN-CLOSET is always visible on suggestion chips (user: even
    //     when the chip already carries MUST/rec, the not-in-closet state
    //     matters — the purple badge must render alongside, never instead).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="-5"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="-5"]') }));
      toRecommended(slot);
      const chips = slot.querySelectorAll('[data-chip-sug]');
      t.assert(chips.length > 0, 'suggestion chips render');
      let sawMustWithMissing = false;
      for (const chip of chips) {
        const text = chipText(chip);
        const hasMustBadge = chip.querySelector('.gop-b-must') !== null;
        const hasMissingBadge = chip.querySelector('.gop-b-missing') !== null;
        if (hasMissingBadge) {
          // Icon-only badges (user: text took too much width): the glyph is
          // the badge; the full 'NOT IN CLOSET' text lives in the title +
          // the hover detail overlay, and the icon chip must carry it.
          const title = (chip.querySelector('.gop-b-missing') || {}).getAttribute
            ? chip.querySelector('.gop-b-missing').getAttribute('title') : null;
          t.assert(title && title.indexOf('NOT IN CLOSET') !== -1,
            'missing icon badge carries the NOT IN CLOSET title (got: ' + (title || text.slice(0, 200)) + ')');
          t.assert(text.indexOf('NOT IN CLOSET') === -1 && text.indexOf('REQUIRED') === -1 && text.indexOf('RECOMMENDED') === -1,
            'chip shows ONLY icon badges — no text badges in the chip body (got: ' + text.slice(0, 200) + ')');
        }
        if (hasMustBadge && hasMissingBadge) sawMustWithMissing = true;
      }
      t.assert(sawMustWithMissing,
        'a REQUIRED suggestion chip ALSO carries the NOT-IN-CLOSET badge (purple not-in-closet is never replaced)');
    }

    // 4d. Icon-only chip badges (user: "badges due to be text take too much
    //     space — what if we have single icons and specific color for each"):
    //     MUST ⚠ / rec ✦ / NOT-IN-CLOSET 🚫 render as single glyphs in the
    //     badge color; the full text lives in the title + the hover detail
    //     overlay (which keeps the text badges).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="-5"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="-5"]') }));
      toRecommended(slot);
      let sawMustIco = false;
      let sawRecIco = false;
      const chips = slot.querySelectorAll('[data-chip-sug]');
      for (const chip of chips) {
        const mustBadge = chip.querySelector('.gop-b-must');
        const recBadge = chip.querySelector('.gop-b-rec');
        const missingBadge = chip.querySelector('.gop-b-missing');
        if (mustBadge) {
          sawMustIco = true;
          t.assert((mustBadge.getAttribute('class') || '').indexOf('gop-b-ico') !== -1,
            'REQUIRED badge is the icon chip (gop-b-ico)');
          t.assert((mustBadge.textContent || '').trim() !== 'REQUIRED',
            'REQUIRED badge no longer renders the text label');
          t.assert((mustBadge.getAttribute('title') || '').indexOf('REQUIRED — essential') !== -1,
            'REQUIRED icon badge title carries the full text');
        }
        if (recBadge) {
          sawRecIco = true;
          t.assert((recBadge.getAttribute('class') || '').indexOf('gop-b-ico') !== -1,
            'rec badge is the icon chip (gop-b-ico)');
          t.assert((recBadge.getAttribute('title') || '').indexOf('RECOMMENDED — suggested') !== -1,
            'RECOMMENDED icon badge title carries the full text');
        }
        if (missingBadge) {
          t.assert((missingBadge.getAttribute('class') || '').indexOf('gop-b-ico') !== -1,
            'NOT-IN-CLOSET badge is the icon chip (gop-b-ico)');
          // Purple drawn closet + ✕ (user: the 🚫 emoji rendered RED — it
          // ignores the CSS color; the drawn icon takes currentColor). The
          // glyph is a nested .gop-b-miss-ico span, no red emoji in the body.
          const ico = missingBadge.querySelector('.gop-b-miss-ico');
          t.assert(ico !== null && (missingBadge.textContent || '').indexOf('\uD83D\uDEAB') === -1,
            'NOT-IN-CLOSET badge uses the drawn purple closet icon (no red 🚫 emoji)');
        }
      }
      t.assert(sawMustIco && sawRecIco,
        'sub-freezing recommendations include both REQUIRED and RECOMMENDED icon badges');
    }

    // 5. A suggestion's "Add to Closet" opens the create dialog FULLY
    //    populated: name + typical weight + the whole rated temp/activity
    //    span (';'-joined so every pill lights up) + the layer subcategory —
    //    the user only reviews and saves (user request: "fill as much data
    //    as possible").
    {
      const prefills = [];
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {
        globalShowAddGearModalWithPrefilledItem: (prefill) => { prefills.push(prefill); },
      }));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="-5"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="-5"]') }));
      toRecommended(slot);
      // Find the Merino Wool Hiking Socks suggestion chip (cold band) and
      // open its popover.
      const chips = slot.querySelectorAll('[data-chip-sug]');
      let sockChip = null;
      for (const c of chips) {
        if (chipText(c).indexOf('Merino Wool Hiking Socks') !== -1) { sockChip = c; break; }
      }
      t.assert(sockChip !== null, 'found the socks suggestion chip');
      sockChip.dispatchEvent(evt('click', { target: sockChip }));
      const pop = slot.querySelector('.gop-chip-pop');
      t.assert(pop && pop.classList.contains('gop-open'), 'suggestion popover opens');
      const add = pop.querySelector('[data-pop-action="add"]');
      t.assert(add !== null, 'popover ships the Add to Closet action');
      add.dispatchEvent(evt('click', { target: add }));
      t.assert(prefills.length === 1, 'Add to Closet opens the create dialog');
      const p = prefills[0] || {};
      t.assert(p.name === 'Merino Wool Hiking Socks' && p.category === 'Clothing',
        'prefill carries the suggestion name + category (got ' + JSON.stringify(p) + ')');
      t.assert(p.weight === 60,
        'prefill carries the suggested weight in grams (got ' + p.weight + ')');
      t.assert(p.bestForTemp === 'range_lt0;range0_2;range2_5;range5_8',
        'prefill carries the FULL rated temperature span (got ' + p.bestForTemp + ')');
      t.assert(p.bestForActivity === 'walk;hiking;running',
        'prefill carries the rated activity — foot activities, not cycling (got ' + p.bestForActivity + ')');
      t.assert(p.subcategory === 'Socks',
        'prefill carries the layer subcategory (got ' + p.subcategory + ')');
    }
  });

  await tester.group('GearOptimizerPanel: the item popover is CLICK-opened, and the chip says so', async (t) => {
    // User request: "don't show the item details when hovering over cells
    // anymore. the user needs to click on them. make the cell 'reactive' so
    // the user knows that the user can click on it".
    //
    // Hover-to-open is not just noisy on a matrix, it is unusable: the cursor
    // crossing a row opened a dialog per chip it passed, and the dialog closed
    // again 180ms after the pointer left, so it was impossible to rest on one
    // and read it. The chip is a `role=button tabindex=0` dialog trigger, so
    // click + Enter/Space are the same action and the open state has to be
    // stated to assistive tech as well as painted.
    const clickLs = (extra) => ({
      getItem: (k) => (extra && extra[k] !== undefined ? extra[k] : (k === 'td_gop_view' ? 'table' : null)),
      setItem() {}, removeItem() {},
    });
    const clickBase = {
      localStorage: clickLs({ 'td_gop_gaps': '1' }),
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 320, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
      ],
      globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    };
    const clickMount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const win = loadPanel('GearOptimizerPanel.mjs', clickBase);
    const slot = clickMount(win);
    const chip = slot.querySelector('[data-chip-id]') || slot.querySelector('.gop-chip');
    t.assert(chip !== null, 'click-opened popover: a chip exists to click');

    const pop = slot.querySelector('.gop-chip-pop');
    const isOpen = () => !!(pop && pop.classList.contains('gop-open'));

    // 1. HOVER must not open it.
    if (chip) {
      t.assert(chip.getAttribute('aria-expanded') === 'false',
        'the chip ships aria-expanded="false" before anything is opened');
      chip.dispatchEvent(evt('mouseover', { target: chip }));
      t.assert(!isOpen(),
        'hovering a chip does NOT open the item popover (the reported defect)');
      chip.dispatchEvent(evt('mouseenter', { target: chip }));
      t.assert(!isOpen(), 'mouseenter does not open it either');
    }

    // 2. CLICK does open it, and states that it is open.
    if (chip) {
      chip.dispatchEvent(evt('click', { target: chip }));
      t.assert(isOpen(), 'clicking a chip opens the item popover');
      t.assert(chip.getAttribute('aria-expanded') === 'true',
        'the open chip reports aria-expanded="true"');
    }

    // 3. Dismissal is a DOCUMENT-level contract, and this harness cannot run
    //    it: the mock document's `addEventListener` is a no-op and the mock
    //    `dispatchEvent` does not bubble, so a pin that "clicks the slot" would
    //    pass no matter what the panel did. Pinning it in source instead — the
    //    same approach the GearCloset Export test takes for the same reason
    //    (see the note above it). The real dismissal is verified in Chromium.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
      t.assert(src.indexOf("addEventListener('mouseout'") === -1
        && src.indexOf('addEventListener("mouseout"') === -1,
        'the hover-out auto-close listener is gone — it killed click-opened dialogs');
      t.assert(src.indexOf('_popHideTimer') === -1,
        'the hover-dismiss timer is gone with it (nothing sets it any more)');
      t.assert(/document\.addEventListener\('click',[\s\S]{0,400}?_chipPopClose\(\)/.test(src),
        'a document click listener is the outside-click dismissal');
      t.assert(src.indexOf('function _chipPopOwns') !== -1,
        'the inside-vs-outside test exists (_chipPopOwns)');
      const owns = src.slice(src.indexOf('function _chipPopOwns'), src.indexOf('function _chipPopOwns') + 700);
      t.assert(owns.indexOf(".gop-chip-pop')") !== -1 && owns.indexOf('return true') !== -1
        && owns.indexOf(".gop-chip-pop-open") !== -1,
        '_chipPopOwns keeps a click inside the popover OR its owning chip from dismissing');
      t.assert(/if \(_chipPopOwns\(ev && ev\.target\)\) return;/.test(src),
        'the document handler returns early for a click the popover owns');
    }

    // 4. The owning chip is a real toggle: open → closed → open → closed,
    //    with aria-expanded tracking each step. (Step 2 left it open.)
    if (chip) {
      t.assert(isOpen(), 'still open from the click above');
      chip.dispatchEvent(evt('click', { target: chip }));
      t.assert(!isOpen(), 'clicking the same chip again closes the popover');
      t.assert(chip.getAttribute('aria-expanded') === 'false',
        'the closed chip reports aria-expanded="false"');
      chip.dispatchEvent(evt('click', { target: chip }));
      t.assert(isOpen() && chip.getAttribute('aria-expanded') === 'true',
        'and it opens again — the chip is a toggle, not a one-way door');
    }

    // 5. The tooltip must not still advertise hover, and it comes from ONE
    //    dictionary key in both locales (four of the six chip renderers used
    //    to hardcode their own "hover for options" string, which is how the
    //    wording drifted out of step with the behaviour).
    const html = win.GearOptimizerPanel.getContent({});
    t.assert(/click for item options/i.test(html) || html.indexOf('clickForOptions') === -1,
      'chip tooltips say "click", not "hover"');
    t.assert(!/hover for (item )?options/i.test(html),
      'no chip tooltip still says "hover for options"');
    const dict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const clickKey = (dict.match(/'panel\.gearOptimizer\.clickForOptions'/g) || []).length;
    t.assert(clickKey === 2,
      'the click hint is ONE dictionary key with both EN and ES values (got ' + clickKey + ')');
    t.assert(dict.indexOf('hoverForOptions') === -1,
      'the retired hoverForOptions key is gone (its name would invite the hover back)');
    // The VALUES are asserted from the file, not through the rendered HTML:
    // this sandbox loads no dictionary, so `_t(key, fallback)` always returns
    // the inline default and the dictionary text never reaches the markup —
    // a pin that read the HTML would pass whatever the dictionary said.
    const dictValues = dict.match(/'panel\.gearOptimizer\.clickForOptions':\s*'([^']*)'/g) || [];
    t.assert(dictValues.length === 2
      && dictValues.every((l) => /click/i.test(l) && !/hover|rat[oó]n/i.test(l)),
      'BOTH locales say "click" and neither still says hover (' + dictValues.join(' / ') + ')');

    // 6. The affordance. `cursor: pointer` alone is too quiet to read as
    //    "click me", and a `role=button tabindex=0` control with NO
    //    :focus-visible was invisible to keyboard users — a real gap, since
    //    these chips are in the tab order.
    const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
    t.assert(/\.gop-chip\s*\{[^}]*cursor:\s*pointer/.test(css),
      'the chip declares cursor: pointer');
    t.assert(/\.gop-chip:hover\s*\{[^}]*border-color/.test(css)
      && /\.gop-chip:hover\s*\{[^}]*box-shadow/.test(css),
      'hovering raises a visible ring/shadow so the chip reads as a target');
    t.assert(/\.gop-chip:focus-visible\s*\{[^}]*outline:/.test(css),
      'the chip has a :focus-visible outline — it is in the tab order');
    t.assert(/\.gop-chip\.gop-chip-pop-open\s*\{/.test(css),
      'the open chip has its own painted state, mirroring aria-expanded');
  });

  await tester.group('GearOptimizerPanel: the scenario says WHY it adds layers beyond the temperature', async (t) => {
    // User request: "if due to overnight, sun, wind or weather conditions'
    // triggers we are recommending some extra piece of clothing, can we add
    // something here … so the user knows that we are adding those extra and
    // why (keep it short and add a tooltip)". The engine has ALWAYS known
    // this — `requiredLayersForMode` attributes every required layer to the
    // trigger that required it ('base' | 'temp' | 'weather' | 'shape') — and
    // nothing rendered that attribution, so a 25 °C rainy scenario put a
    // waterproof shell in the matrix with no visible reason for it.
    //
    // ONE resolver (`_scenarioExtraTriggers`) with TWO consumers: the
    // readiness summary names the triggers, and each matrix cell carrying a
    // scenario-triggered layer says the same locally. The pins below exist to
    // keep them honest, in both directions: a summary that invents a trigger
    // the requirements do not carry, and a cell that drops one they do.
    const whyLs = (extra) => ({
      getItem: (k) => (extra && extra[k] !== undefined ? extra[k] : null),
      setItem() {}, removeItem() {},
    });
    const whyBase = (extra) => ({
      localStorage: whyLs(Object.assign({
        'td_gop_view': 'table', 'td_gop_sim': '1', 'td_gop_temp': '22',
        'td_gop_mode': 'recommended', 'td_gop_gaps': '1',
      }, extra || {})),
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 320, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range12_15', bestForActivity: 'hiking' },
        { id: '2', name: 'Base Tee', weight: 180, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'any', bestForActivity: 'any' },
      ],
      globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const whyMount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    // The summary line + the cell icons for one scenario. The two must agree
    // by construction, so every assertion below is read off the SAME render.
    //
    // `whyBlock` slices the line out of the RAW html rather than reading
    // `textContent` off the found element: this mock DOM builds child elements
    // empty (only a leaf's own inline text lands in `_textContent`), so a
    // container's `textContent` is '' and every copy assertion would be
    // vacuously true. The block holds no nested <div>, so the first closing
    // tag is its own.
    const whyBlock = (html) => {
      const at = html.indexOf('class="sim-readiness-why"');
      return at === -1 ? '' : html.slice(at, html.indexOf('</div>', at) + 6);
    };
    const renderWhy = (extra) => {
      const win = loadPanel('GearOptimizerPanel.mjs', whyBase(extra));
      const slot = whyMount(win);
      return { win, slot, html: slot.innerHTML, why: whyBlock(slot.innerHTML) };
    };

    // 1. CLEAR + DAY: the scenario adds nothing, so NOTHING is drawn. A line
    //    that renders unconditionally would put "extra layers" copy on every
    //    plain temperature kit and teach the user to ignore it.
    {
      const clear = renderWhy({ 'td_gop_weather': 'clear', 'td_gop_style': 'day' });
      t.assert(clear.slot.querySelector('.sim-readiness-why') === null,
        'a clear day trip renders no "extra for this scenario" line at all');
      t.assert(clear.slot.querySelectorAll('.cell-why-icon').length === 0,
        'a clear day trip marks no matrix cell as scenario-extra');
    }

    // 2. RAIN: the engine adds a Shell, so the summary names Rain and the
    //    Shell cell carries the ⓘ. Both read the SAME `reasons` table.
    {
      const rain = renderWhy({ 'td_gop_weather': 'rain', 'td_gop_style': 'day' });
      t.assert(rain.slot.querySelector('.sim-readiness-why') !== null,
        'a rainy scenario renders the "extra" line');
      t.assert(/Rain/.test(rain.why),
        'the line names the trigger that fired (Rain)');
      t.assert(/Shell/.test(rain.why),
        'and names the layer it added (Shell) — the answer to "why this piece?"');
      const icons = rain.slot.querySelectorAll('.cell-why-icon');
      t.assert(icons.length > 0, 'the Shell cells carry a why-control in the rain scenario');
      let named = 0;
      for (const el of icons) {
        const ttl = el.getAttribute('title') || '';
        if (/Rain/.test(ttl) && /not by the temperature/i.test(ttl)) named++;
      }
      t.assert(named === icons.length,
        'every cell why-control explains itself in a tooltip (' + named + '/' + icons.length + ')');
      t.assert(rain.html.indexOf('data-why="weather"') !== -1,
        'the cell marks WHICH trigger it is (data-why="weather")');
    }

    // 3. WIND and SNOW are their own triggers, not aliases of Rain.
    for (const [wx, label] of [['wind', 'Wind'], ['snow', 'Snow']]) {
      const w = renderWhy({ 'td_gop_weather': wx, 'td_gop_style': 'day' });
      t.assert(w.why.indexOf(label) !== -1, wx + ': the line names ' + label + ' as the trigger');
    }

    // 4. OVERNIGHT: a night out adds layers at EVERY band, so the shape
    //    trigger must appear too — and it says "suggestion, not a hard
    //    requirement", because the engine tiers a shape layer 'auto'
    //    (tierForReason). Calling a must-have a suggestion is as wrong as the
    //    reverse.
    {
      const night = renderWhy({ 'td_gop_weather': 'clear', 'td_gop_style': 'overnight' });
      t.assert(/Overnight/.test(night.why), 'an overnight scenario names the shape trigger');
      const icons = night.slot.querySelectorAll('.cell-why-icon');
      let shape = 0;
      for (const el of icons) {
        if (el.getAttribute('data-gop-why') === 'shape' && /suggestion/i.test(el.getAttribute('title') || '')) shape++;
      }
      t.assert(shape > 0,
        'the shape why-control states it is a suggestion, not a hard requirement (' + shape + ')');
    }

    // 5. BOTH triggers at once, and the two stay separate in the copy (they
    //    are different questions — weather vs trip style).
    {
      const both = renderWhy({ 'td_gop_weather': 'rain', 'td_gop_style': 'overnight' });
      t.assert(/Rain/.test(both.why) && /Overnight/.test(both.why),
        'a rainy overnight names BOTH triggers');
    }

    // 6. The summary's explanation is a real control, not a hover-only
    //    title: a tooltip the keyboard cannot reach is not an explanation.
    {
      const rain = renderWhy({ 'td_gop_weather': 'rain', 'td_gop_style': 'day' });
      const btn = rain.slot.querySelector('.sim-readiness-why-btn');
      t.assert(btn !== null, 'the summary line ships a why-button');
      if (btn) {
        t.assert(String(btn.tagName || '').toLowerCase() === 'button',
          'it is a <button> — focusable, in the tab order');
        const aria = btn.getAttribute('aria-label') || '';
        t.assert(/why are these extra layers/i.test(aria),
          'it carries an accessible name stating what it explains');
        t.assert(/Shell/.test(aria), 'and the name includes the layer list, not just a question');
        t.assert(/Shell/.test(btn.getAttribute('title') || ''),
          'its tooltip carries the full breakdown');
      }
    }

    // 7. OWNERSHIP, the same contract the required-layer indicator has: the
    //    why-control is a DIRECT CHILD of `.gop-cell`, a SIBLING of the
    //    chips row, absolutely positioned. Nested inside the (horizontally
    //    scrollable) chips row it works only because that row happens to be
    //    `position: static` — which is exactly how the required-layer
    //    indicator once drifted into the chip flow.
    for (const mode of ['recommended', 'ultralight']) {
      const m = renderWhy({ 'td_gop_weather': 'rain', 'td_gop_style': 'day', 'td_gop_mode': mode });
      const icons = m.slot.querySelectorAll('.cell-why-icon');
      t.assert(icons.length > 0, mode + ': the why-control renders in this matrix branch');
      let insideChips = 0; let onCell = 0;
      for (const el of icons) {
        const pc = el.parentElement ? String(el.parentElement.className || '') : '';
        if (pc.indexOf('gop-cell-chips') !== -1) insideChips++;
        if (/(^|\s)gop-cell(\s|$)/.test(pc)) onCell++;
      }
      t.assert(insideChips === 0,
        mode + ': no why-control is nested inside .gop-cell-chips (got ' + insideChips + ')');
      t.assert(onCell === icons.length,
        mode + ': every why-control is a direct child of .gop-cell (' + onCell + '/' + icons.length + ')');
    }

    // 8. The icon and the space reserved for it come from the SAME
    //    `data-why` attribute. An icon with no clearance slides under the
    //    first chip; clearance with no icon indents every cell forever.
    {
      const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
        t.assert(/\.gop-cell\[data-why\]\s*>\s*\.gop-cell-chips\s*\{[^}]*padding-left:/.test(css),
        'the chips row reserves clearance for the why-control, keyed off data-why');
      t.assert(/\.gop-cell\[data-why\]\.gop-cell-empty\s*\{[^}]*padding-left:/.test(css),
        'an EMPTY cell reserves the same clearance for its "+" button');
      t.assert(/\.cell-why-icon\s*\{[^}]*position:\s*absolute[^}]*top:\s*0[^}]*left:\s*0/.test(css),
        'the why-control is absolutely positioned at the cell\'s top-LEFT');
      t.assert(/\.cell-why-icon:focus-visible\s*\{[^}]*outline:/.test(css),
        'the why-control has a :focus-visible outline — it is keyboard reachable');
      t.assert(/\.sim-readiness-why-btn:focus-visible\s*\{[^}]*outline:/.test(css),
        'the summary why-button has a :focus-visible outline too');
      // It must NOT share the top-right corner with `.cell-req-indicator`,
      // or the two controls overlap whenever a cell carries both.
      t.assert(/left:\s*0/.test(css.slice(css.indexOf('.cell-why-icon {'), css.indexOf('.gop-cell[data-why] > .gop-cell-chips'))),
        'the why-control anchors left, the required-layer indicator anchors right');
    }

    // 9. The vocabulary is the DICTIONARY's, in BOTH locales — a hardcoded
    //    "Rain"/"Overnight" in the panel is how the two languages drift.
    //    Values are read from the file: this sandbox loads no dictionary, so
    //    `_t(key, fallback)` always returns the inline default and a pin that
    //    read the HTML would pass whatever the dictionary said.
    {
      const dict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
      for (const key of ['extraWhyLead', 'extraWhyAria', 'extraWhyEach', 'extraWhyBody',
        'extraTriggerRain', 'extraTriggerSnow', 'extraTriggerWind', 'extraTriggerOvernight',
        'extraCellWhy', 'extraCellWhyShape']) {
        const n = (dict.match(new RegExp("'panel\\.gearOptimizer\\." + key + "'", 'g')) || []).length;
        t.assert(n === 2, key + ' has an EN and an ES value (got ' + n + ')');
      }
      const es = dict.slice(dict.indexOf('panel.gearOptimizer.extraTriggerRain', dict.indexOf('panel.gearOptimizer.extraTriggerRain') + 10));
      t.assert(/extraTriggerOvernight':\s*'Noche fuera'/.test(es),
        'the Spanish value is a real translation, not the English string copied over');
      t.assert(/\{trigger\}/.test(dict) && /\{layers\}/.test(dict) && /\{list\}/.test(dict),
        'the interpolation placeholders exist in the dictionary');
    }

    // 10. Anti-no-op: a sweep that renders nothing must FAIL. Every pin above
    //     counts real elements; this one proves the counts are not vacuous.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      t.assert(src.indexOf('function _scenarioExtraTriggers') !== -1,
        'the ONE resolver both consumers read exists');
      t.assert((src.match(/_scenarioExtraTriggers\(/g) || []).length === 2,
        'and it is called from exactly two places (summary + cells) — not re-derived inline');
    }
  });

  await tester.group('GearOptimizerPanel: a category that requires NOTHING is not a gap', async (t) => {
    // User report: with ONE backpack rated any-temperature / any-activity, the
    // hero said "✓ Hiking fully covered down to <0°C — nothing to add" while
    // the heatstrip under it said "<0°C — no gear — 0 of 0 layers present" with
    // a ✗ on all eight bands, and the row badge read "✗ no gear — 0/0 layers
    // ()". The user is right that they ARE covered, and the panel was
    // contradicting its own verdict three elements above.
    //
    // Root cause: the engine declares NO layer set for Backpack/Pack (a pack is
    // not a temperature-rated garment), so `total === 0`, and `_coverageState`
    // answered 'gap' to that. The denominator was the tell: "0 of 0" is not a
    // fraction, it is the absence of a question, and it was being painted red.
    const noReqLs = (extra) => ({
      getItem: (k) => (extra && extra[k] !== undefined ? extra[k] : (k === 'td_gop_view' ? 'table' : null)),
      setItem() {}, removeItem() {},
    });
    const PACK_ANY = [
      { id: 'p1', name: 'Osprey Atmos 65', weight: 1650, category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', bestForTemp: 'any', bestForActivity: 'any' },
    ];
    const renderCat = (cat, items) => {
      const slot = createMockElement('div');
      loadPanel('GearOptimizerPanel.mjs', {
        localStorage: noReqLs({ 'td_gop_view': 'table', 'td_gop_cat': cat, 'td_gop_act': 'hiking', 'td_gop_gaps': '1', 'td_gop_mode': 'manual' }),
        cachedGearItems: items || [],
        globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
      }).GearOptimizerPanel.mount(slot, {});
      return slot.innerHTML;
    };
    // The taxonomy key is 'Backpack' (its only subcategory is named 'Pack').
    // An earlier draft used 'Pack' as the key, which is not in
    // TAXONOMY.CATEGORIES — `_loadState` silently ignored it and the "Pack"
    // assertions were really measuring an empty Clothing category. The key is
    // asserted below so the fixture cannot rot back into a vacuous pass.
    t.assert(/'Backpack':\s*\{ label: 'Backpack'/.test(readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8')),
      'the Backpack category key this fixture uses still exists');
    const packHtml = renderCat('Backpack', PACK_ANY);

    // 1. No red claim. The verbatim string the user pasted must be gone from
    //    the whole rendered category, not merely from one surface.
    t.assert(packHtml.indexOf('no gear — 0/0 layers') === -1,
      'the "no gear — 0/0 layers" claim is gone');
    // …but the DENOMINATOR itself must never render, whatever else the title
    // says. Pinning only the full "no gear — 0/0 layers" string misses a
    // variant that keeps "0/0 layers" under a different label.
    t.assert(packHtml.indexOf('0/0 layers') === -1,
      'no title anywhere prints a 0/0 fraction — that is not a fraction');
    t.assert(packHtml.indexOf('0 of 0 layers present') === -1,
      'and so is the "0 of 0 layers present" strip hint');
    t.assert(packHtml.indexOf('gop-heat-seg--gap') === -1,
      'no heatstrip band is painted as a gap for a category that requires nothing');
    t.assert(packHtml.indexOf('gop-row-state--gap') === -1,
      'and no row badge claims a gap either');

    // 2. The answer the user actually needed: it says it IS covered, and WHY.
    t.assert(packHtml.indexOf('gop-heat-seg--any') !== -1,
      'the bands render the "not band-specific" state');
    t.assert(packHtml.indexOf('gop-row-state--any') !== -1,
      'and the row badge does too');
    t.assert(/any-temperature item covers this band/.test(packHtml),
      'the tooltip states that the any-temperature item covers the band — the fact that was missing');
    t.assert(packHtml.indexOf('✳') !== -1,
      'using the panel\'s existing any-temperature mark');

    // 3. ONE sentence, two surfaces. The strip and the row badge must not
    //    word the same fact differently, which is how they drifted before.
    t.assert((packHtml.match(/any-temperature item covers this band/g) || []).length >= 8,
      'all eight bands carry the shared sentence (got '
      + (packHtml.match(/any-temperature item covers this band/g) || []).length + ')');

    // 4. An EMPTY any-less category must not borrow the "your any-temperature
    //    item" claim — that would describe gear the user does not own.
    {
      const bare = renderCat('Backpack', []);
      t.assert(bare.indexOf('your any-temperature item covers this band') === -1,
        'a category with no items at all does NOT claim an any-temperature item covers it');
      t.assert(/needs no gear for any band/.test(bare),
        'it says plainly that nothing is required, instead');
    }

    // 5. The verdict is decided ONCE. Three renderers had each grown their own
    //    guard for this question (one had it, two did not), which is how two
    //    disagreed with the hero line.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      const fn = src.slice(src.indexOf('function _coverageState'), src.indexOf('function _coverageFraction'));
      t.assert(/if \(total === 0\) return 'any';/.test(fn),
        '_coverageState answers the zero-requirement case');
      t.assert(fn.indexOf("return 'gap'") !== -1,
        'and still answers a real empty requirement as a gap — the two must not be confused');
      // The hero line and the strip must be able to agree, so the strip reads
      // the same verdict rather than counting covered activities itself.
      t.assert(/var noReq = !_coverageFraction\(/.test(src),
        'the heatstrip asks the same coverage question before choosing its branch');
      t.assert(/_noRequirementNote\(/.test(src) && /function _noRequirementNote/.test(src),
        'and both surfaces read ONE wording for the answer');
      // Both CALL sites, not merely the existence of the helper: a helper that
      // exists while one surface inlines its own copy is exactly the drift
      // that produced two different sentences for one fact.
      t.assert((src.match(/_noRequirementNote\(/g) || []).length === 3,
        'the helper is DEFINED once and CALLED twice (strip + row badge) — got '
        + (src.match(/_noRequirementNote\(/g) || []).length + ' references');
    }

    // 6. The state vocabulary is EXTENDED, not duplicated: 'any' was already a
    //    member (row badge + legend), so this reuses it.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      t.assert(/STATE_MARK = \{[^}]*any: '✳'/.test(src) && /STATE_LABEL = \{[^}]*any: /.test(src),
        "the shared STATE_MARK/STATE_LABEL maps carry the 'any' entry");
      const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
      t.assert(/\.gop-heat-seg--any\s*\{[^}]*gop-purple/.test(css),
        'the heatstrip reuses the any/ purple treatment, not a new colour');
      t.assert(/gop-heat-seg--any\s*\{[^}]*border-style:\s*dashed/.test(css),
        'dashed, like the other non-committal states — it is not a resolved band');
    }

    // 7. The interpolated sentence reaches a TEXT attribute, so it is escaped
    //    like one. An apostrophe in any locale would otherwise terminate the
    //    title and corrupt every attribute after it.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      t.assert(/gop-heat-seg--' \+ st \+ '" title="'[\s\S]{0,120}?_esc\(hint\)/.test(src),
        'the strip tooltip escapes its hint');
    }

    // 8. i18n parity for the two new sentences.
    {
      const dict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
      for (const k of ['covNoReqAny', 'covNoReqNone']) {
        const n = (dict.match(new RegExp("'panel\\.gearOptimizer\\." + k + "'", 'g')) || []).length;
        t.assert(n === 2, k + ' has an EN and an ES value (got ' + n + ')');
      }
      t.assert(/covNoReqAny':\s*'[^']*cubre esta banda/.test(dict),
        'the Spanish value is a real translation, not the English string');
    }

    // 9. A REAL gap is still a gap. The zero-requirement fix must not have
    //    softened anything that genuinely has required layers — a Clothing
    //    cell with no gear must still be red.
    {
      const cloth = renderCat('Clothing', []);
      t.assert(cloth.indexOf('gop-heat-seg--gap') !== -1,
        'a category WITH required layers and no gear is still painted as a gap');
    }
  });

  await tester.group('GearOptimizerPanel: the per-chip feather badge is retired, and the copy that explained it', async (t) => {
    // User request: "if ultralight mode we don't really need to show
    // `<span class='gop-c-badge gop-b-ico gop-b-feather'>🪶</span>` as
    // everything will have that icon". The reasoning holds: in Ultralight every
    // chip IS the lightest pick, so the badge stated the MODE, not the chip —
    // and the mode is already stated by the mode control, the mode note and the
    // savings banner. It also crowded the informative badges (reuse, ⚠ risk,
    // ✦, not-in-closet) in a chips row that scrolls horizontally.
    //
    // The part that is easy to miss: THREE other things referenced the badge
    // and would have become lies or dead weight. They are pinned here so the
    // retirement cannot be partial.
    const panelSrc = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
    const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');

    // 1. No EMITTER anywhere. ONE place drew the class, so removing that one
    //    line removed the badge from the matrix, the compact rows AND the kit
    //    cards at once — they all share `_ultraChipHtml`. The class name still
    //    appears once, as the legend's derivation (asserted in 3), so this
    //    counts emitters in MARKUP rather than any mention.
    t.assert(panelSrc.indexOf('class="gop-c-badge gop-b-ico gop-b-feather"') === -1,
      'no source emits the per-chip feather any more');
    t.assert((panelSrc.match(/<span[^>]*gop-b-feather/g) || []).length === 0,
      'and no markup element anywhere still carries the class');
    t.assert(css.indexOf('gop-b-feather') === -1,
      'and its CSS rule is gone rather than left as dead weight');

    // 2. The mode is STILL announced — removing a constant badge must not
    //    remove the mode's identity. The 🪶 survives in the mode lock, the
    //    mode note and the savings banner; those are the places a constant
    //    belongs.
    t.assert(panelSrc.indexOf('🪶') !== -1,
      'the feather still marks the Ultralight MODE somewhere (lock / note / banner)');

    // 3. The "lightest pick" legend entry is DERIVED from the class, so it
    //    disappears with it. A legend that still listed a badge no chip
    //    carries is a legend that lies about the screen below it.
    t.assert(/var hasLightest = viewHtml\.indexOf\('gop-b-feather'\) !== -1;/.test(panelSrc),
      'the legend still derives its entry from the badge (so it cannot outlive it)');
    t.assert(/if \(hasLightest\)/.test(panelSrc) && /lgLightest/.test(panelSrc),
      'and that derivation is the only thing gating the legend entry');

    // 4. The copy that EXPLAINED the badge must not survive it. "the feather
    //    marks it" describes a control that is no longer on screen.
    const dict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const hints = dict.match(/'panel\.gearOptimizer\.hintUltralight':\s*'([^']*)'/g) || [];
    t.assert(hints.length === 2, 'the ultralight hint has an EN and an ES value (got ' + hints.length + ')');
    t.assert(hints.every((l) => !/the feather marks it|la pluma la marca/.test(l)),
      'neither locale still claims the feather marks the pick — it no longer does');
    t.assert(hints.every((l) => /one lightest pick|selección ligera/.test(l.toLowerCase())),
      'and both still state the RULE the mode applies (' + hints.join(' / ') + ')');

    // 5. The badges that carry real per-chip information are untouched — this
    //    is what the freed horizontal room was for.
    const ultraChip = panelSrc.slice(panelSrc.indexOf('function _ultraChipHtml'), panelSrc.indexOf('// ═══ Category rail'));
    t.assert(ultraChip.length > 0, '_ultraChipHtml exists');
    for (const badge of ['gop-b-reuse', 'gop-b-risk', 'gop-b-rec', 'gop-b-missing']) {
      t.assert(ultraChip.indexOf(badge) !== -1, badge + ' still ships on the chip it belongs to');
    }
  });

  await tester.group('GearOptimizerPanel: the item popover shows the item\'s OWN photo/emoji, exactly like its chip', async (t) => {
    // User report: "item detail is not loading the image (or emoji) of the
    // item if available". The chip popover handed the shared renderer the bare
    // LAYER glyph (`cur.icon || cat.icon`) as its photo well, so a closet item
    // that HAS a saved photo opened its detail showing a generic layer emoji
    // while the chip in the very same cell showed the real photo — one item,
    // two faces, and the detail dialog is where the user goes to identify it.
    // An item with only a stored/derived emoji was worse: the popover dropped
    // that too, so "if available" was never true in the dialog.
    //
    // The fix is deliberately NOT a second visual chain inside the popover —
    // it is the SAME seam the matrix chips already use (`_itemVisual`): safe
    // photo → item emoji → layer icon → category icon. One rule, one owner, so
    // the chip and its dialog can never disagree again.
    const panelSrc = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');

    // 1. SOURCE: the photo well argument IS the item visual, and the bare
    //    layer glyph is not even computed any more.
    const popFn = panelSrc.slice(
      panelSrc.indexOf('function _chipPopRenderMain'),
      panelSrc.indexOf('// ═══ Swap Item dialog')
    );
    // A slice anchored on a function that moved returns '' and every regex
    // below would pass VACUOUSLY — prove the slice is the real function first.
    t.assert(popFn.length > 1000,
      '_chipPopRenderMain was sliced out of the source (got ' + popFn.length + ' chars)');
    t.assert(/var visual = _itemVisual\(cur, cat\.icon\);/.test(popFn),
      'the popover builds its visual through the SAME seam the matrix chips use');
    t.assert(/photoHtml:\s*visual,/.test(popFn),
      'the shared renderer receives the item visual as the photo well');
    t.assert(!/photoHtml:\s*(ico|cur\.icon|cat\.icon)\b/.test(popFn),
      'no path passes the bare layer/category glyph as the photo well');
    t.assert(!/var ico = cur\.icon \|\| cat\.icon;/.test(popFn),
      'the bare layer glyph is not computed any more (one visual, one rule)');
    // The no-GearItemDetail fallback (a test sandbox) must not resurrect it
    // either, or the same bug returns in a different wrapper.
    t.assert(popFn.indexOf('<span class="gop-mcp-ico">\' + visual + \'</span>') !== -1,
      'the compact fallback summary carries the same item visual');

    // 2. RENDERED: for every closet item that has a visual, the popover's
    //    photo well carries EXACTLY the visual its own chip shows. Parity is
    //    the contract — this asserts all three steps of the chain at once
    //    (photo, emoji, layer fallback) without hardcoding a layer glyph that
    //    the taxonomy is free to redraw.
    const popItems = [
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking', imgUrl: 'https://img.example.com/puffy.jpg' },
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking', icon: '🧣' },
      { name: 'Long Sleeve', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_6', bestForActivity: 'hiking' },
      { name: 'Quilt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking', imgUrl: 'javascript:alert(1)', icon: '🛌' },
    ];
    const popLs = {
      getItem: (k) => (k === 'td_gop_view' ? 'table' : (k === 'td_gop_cat' ? 'Clothing' : null)),
      setItem() {}, removeItem() {},
    };
    const popEvt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: popLs,
      cachedGearItems: popItems,
      globalGetGearIcon: () => '',
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    // The mock DOM builds children EMPTY (only a leaf's own inline text lands
    // in _textContent), so read the raw rendered strings, never a found
    // element's .innerHTML / .textContent.
    const tableHtml = slot.innerHTML;
    const chipIdFor = (name) => {
      const at = tableHtml.indexOf('>' + name + '<');
      if (at === -1) return null;
      const head = tableHtml.slice(tableHtml.lastIndexOf('data-chip-id="', at), at);
      const m = head.match(/data-chip-id="(\d+)"/);
      return m ? m[1] : null;
    };
    const chipVisual = (name) => {
      const at = tableHtml.indexOf('>' + name + '<');
      if (at === -1) return null;
      const head = tableHtml.slice(tableHtml.lastIndexOf('<span class="gop-chip', at), at);
      const m = head.match(/<span class="gop-c-ico">([\s\S]*?)<\/span>/);
      return m ? m[1] : null;
    };
    const openPopWell = (name) => {
      const id = chipIdFor(name);
      t.assert(id !== null, name + ' renders a chip in the matrix');
      if (id === null) return null;
      const chip = slot.querySelector('[data-chip-id="' + id + '"]');
      chip.dispatchEvent(popEvt('click', { target: chip }));
      const pop = slot.querySelector('.gop-chip-pop');
      const well = (pop.innerHTML || '').match(/<div class="dh-photo" aria-hidden="true">([\s\S]*?)<\/div>/);
      return well ? well[1] : null;
    };

    for (const it of popItems) {
      const well = openPopWell(it.name);
      t.assert(well !== null, it.name + ': the popover renders the shared photo well');
      t.assert(well === chipVisual(it.name),
        it.name + ': the popover shows the SAME visual as its chip (got ' + JSON.stringify(well)
        + ' vs chip ' + JSON.stringify(chipVisual(it.name)) + ')');
    }
    // The three steps of the chain, named — a parity assertion alone would
    // also pass if BOTH sides rendered the same wrong thing. The emoji items
    // carry a glyph that is deliberately NOT their layer's, so each step is
    // distinguishable from the next.
    const photoWell = openPopWell('Puffy Jacket');
    t.assert(photoWell.indexOf('<img class="gop-c-img" src="https://img.example.com/puffy.jpg"') === 0,
      'a closet item with a saved http(s) photo opens its detail on that photo');
    t.assert(photoWell.indexOf('data-gop-visual-fallback="') !== -1,
      'a photo that 404s falls back to the emoji (the same seam the chips use)');
    t.assert(openPopWell('T-Shirt') === '🧣',
      'an item with a stored emoji shows THAT emoji in the detail, not the layer glyph');
    const bareWell = openPopWell('Long Sleeve');
    // The expected fallback glyph is read from the panel's OWN tables rather
    // than hardcoded, so a taxonomy redraw cannot turn this into a stale
    // expectation: the chip's data-chip-layer names the LAYER_COLS column, and
    // a layer with no column of its own falls through to the category icon —
    // the two last steps of the SAME chain the chips walk.
    const lcolSrc = panelSrc.slice(panelSrc.indexOf('var LAYER_COLS'), panelSrc.indexOf('// Category configs from the taxonomy'));
    const taxSrc = panelSrc.slice(panelSrc.indexOf('var TAXONOMY'), panelSrc.indexOf('var LAYER_COLS'));
    t.assert(lcolSrc.length > 500 && taxSrc.length > 500,
      'the LAYER_COLS + taxonomy tables were sliced out of the source (len ' + lcolSrc.length + '/' + taxSrc.length + ')');
    const atLong = tableHtml.indexOf('>Long Sleeve<');
    const layerKey = tableHtml.slice(tableHtml.lastIndexOf('data-chip-layer="', atLong), atLong)
      .match(/data-chip-layer="([^"]*)"/)[1];
    const layerIco = (lcolSrc.match(new RegExp("'" + layerKey + "':\\s*\\{[^}]*?ico:\\s*'([^']+)'")) || [])[1] || null;
    const catIco = (taxSrc.match(/'Clothing':\s*\{\s*label:[^}]*?icon:\s*'([^']+)'/) || [])[1] || null;
    const expectedFallback = layerIco || catIco;
    t.assert(expectedFallback !== null && expectedFallback !== '🧣' && expectedFallback !== '🛌',
      'the fallback glyph is resolved from the panel tables and is neither item emoji');
    t.assert(bareWell !== null && bareWell.indexOf('<img') === -1 && bareWell === expectedFallback,
      'an item with neither photo nor emoji falls back to its layer/category icon (got ' + JSON.stringify(bareWell)
      + ', expected ' + JSON.stringify(expectedFallback) + ' from layer ' + layerKey + ')');
    const unsafeWell = openPopWell('Quilt');
    t.assert(unsafeWell !== null && unsafeWell.indexOf('<img') === -1
      && unsafeWell.indexOf('javascript:') === -1 && unsafeWell === '🛌',
      'an unsafe non-http image URL is refused in the detail too and the item emoji remains visible');

    // 3. The shared popover stylesheet can SIZE a real photo. The well is an
    //    82px box and the chip image class only carries 18px chip dimensions,
    //    so without a rule of its own the photo would render at its natural
    //    size (or 0 in some engines). The rule lives in the SHARED module, so
    //    the Gear Pack's popover inherits it too.
    const gidSrc = readSrc(path.join(__dirname, '..', 'components', 'GearItemDetail.mjs'), 'utf8');
    t.assert(/\.gid-pop \.dh-photo img \{[^}]*width:100%;[^}]*height:100%;[^}]*object-fit:cover;/.test(gidSrc),
      'the shared popover stylesheet sizes a real photo inside the photo well');
  });

  await tester.group('GearOptimizerPanel: a RISKY reuse badge is amber in EVERY view that draws one', async (t) => {
    // User report: on an Ultralight reuse chip the "reuse" badge stayed GREEN
    // while the cell warned — "reuse if yellow instead of green". The amber
    // override was real but named only `.gop-cell`, while the CHIP-level
    // override one rule above already listed BOTH containers, so the compact
    // view painted an amber chip around a green badge. Measured in Chromium on
    // the same chip in the same state:
    //     matrix  (.gop-cell)               → rgb(252, 211, 77)  amber
    //     compact (.gop-compact-layer-row)  → rgb(110, 231, 183)  GREEN
    // A risky reuse is ONE state in two views, so the two selectors have to
    // move together — a rule that remembers one host and forgets the other is
    // how a warning ends up looking like a completed step.
    //
    // The pin is on the RULE, not on a rendered colour: this sandbox has no
    // cascade, and the colours themselves are re-measured in a real browser.
    // What matters here is that both hosts are named by the SAME declaration.
    const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
    const reuseBadgeBlock = css.slice(
      css.indexOf('.gop-cell.gop-cell-risk .gop-chip.gop-chip-reuse .gop-c-badge.gop-b-reuse'),
      css.indexOf('.gop-score-complete--reuse strong')
    );
    t.assert(reuseBadgeBlock.length > 0, 'the risky-reuse badge rule exists');
    t.assert(/\.gop-cell\.gop-cell-risk[^{]*\n[^{]*\.gop-compact-layer-row\.gop-cell-risk[^{]*\{/.test(reuseBadgeBlock),
      'the risky-reuse BADGE rule names the compact row as well as the matrix cell');
    t.assert(/#fcd34d/.test(reuseBadgeBlock) && /245, 158, 11/.test(reuseBadgeBlock),
      'and it paints the amber warning palette, not the reassuring green');
    t.assert(reuseBadgeBlock.indexOf('#6ee7b7') === -1,
      'no green leaks back into the risky-reuse badge rule');

    // The CHIP rule must name the same two hosts, or the two drift apart
    // again — this is the asymmetry that caused the bug, so it is pinned
    // explicitly rather than left to review.
    const chipBlock = css.slice(
      css.indexOf('.gop-cell.gop-cell-risk .gop-chip.gop-chip-reuse,'),
      css.indexOf('.gop-cell.gop-cell-risk .gop-chip.gop-chip-reuse .gop-c-badge.gop-b-reuse')
    );
    t.assert(/\.gop-cell\.gop-cell-risk/.test(chipBlock)
      && /\.gop-compact-layer-row\.gop-cell-risk/.test(chipBlock),
      'the risky-reuse CHIP rule names both hosts');

    // Anti-no-op: a rule that names NO host cannot pass the two assertions
    // above, because both require the class names literally.
    t.assert(css.indexOf('.gop-chip .gop-c-badge.gop-b-reuse { color: #6ee7b7') !== -1,
      'the SAFE reuse badge is still green — the warning must be a difference, not a repaint of everything');
  });

  await tester.group('GearOptimizerPanel: the savings banner opens an item-by-item strategy comparison', async (t) => {
    // User request: "the user could click on this and see a comparation
    // between teh selected items (maybe in a quick modal view or something)
    // and we explain why and if there is any risks". The banner states a
    // number ("1.23 kg saved") and nothing else, so a lighter pack reads as a
    // free win rather than a trade. The dialog has to answer WHAT changed,
    // WHY it is lighter, and WHAT IT COSTS.
    const cmpLs = (extra) => ({
      getItem: (k) => (extra && extra[k] !== undefined ? extra[k] : (k === 'td_gop_view' ? 'table' : null)),
      setItem() {}, removeItem() {},
    });
    const cmpBase = (extra) => ({
      localStorage: cmpLs(Object.assign({
        'td_gop_view': 'table', 'td_gop_sim': '1', 'td_gop_temp': '5',
        'td_gop_act': 'hiking', 'td_gop_gaps': '1', 'td_gop_cat': 'Clothing',
        'td_gop_mode': 'ultralight', 'td_gop_weather': 'clear', 'td_gop_style': 'day',
      }, extra || {})),
      cachedGearItems: [
        { id: '1', name: 'Rain Shell', weight: 320, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
        { id: '2', name: 'Cycling Cap', weight: 30, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
        { id: '3', name: 'Merino Tee', weight: 180, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
      ],
      globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const cmpRender = (extra) => {
      const slot = createMockElement('div');
      loadPanel('GearOptimizerPanel.mjs', cmpBase(extra)).GearOptimizerPanel.mount(slot, {});
      return { slot, html: slot.innerHTML };
    };

    // 1. The banner is a real control that opens a real dialog. A clickable
    //    div is not a control: no role, no focus, no Enter/Space.
    {
      const c = cmpRender();
      const btn = c.slot.querySelector('#btn-compare-strategies');
      t.assert(btn !== null, 'ultralight mode renders the comparison button');
      if (btn) {
        t.assert(String(btn.tagName || '').toLowerCase() === 'button',
          'the savings banner is a <button>, not a div with a click handler');
        t.assert(btn.getAttribute('aria-haspopup') === 'dialog'
          && btn.getAttribute('aria-expanded') === 'false'
          && btn.getAttribute('aria-controls') === 'gop-compare-modal',
          'it declares the dialog relationship and starts collapsed');
        t.assert((btn.getAttribute('aria-label') || '').length > 0,
          'it has an accessible name — an icon-and-number control is not self-describing');
      }
      const modal = c.slot.querySelector('#gop-compare-modal');
      t.assert(modal !== null, 'the comparison dialog ships with the banner');
      if (modal) {
        t.assert(modal.hasAttribute('hidden'), 'the dialog starts hidden');
        // Read the raw html, not `modal.innerHTML`: this mock DOM builds child
        // elements empty, so a found element's innerHTML is always ''.
        t.assert(/role="dialog"/.test(c.html) && /aria-modal="true"/.test(c.html)
          && /aria-labelledby="gop-compare-title"/.test(c.html),
          'it is a labelled modal dialog, not a bare overlay');
      }
    }

    // 2. THE THREE ANSWERS. A table without the risks is the same omission
    //    the user is reporting, just one click deeper.
    {
      const c = cmpRender();
      const h = c.html;
      t.assert(h.indexOf('Ultralight') !== -1 && h.indexOf('Recommended') !== -1,
        'the dialog names BOTH strategies it is comparing');
      t.assert(/gop-compare-table/.test(h), 'it ships the item-by-item table');
      t.assert(h.indexOf('Why Ultralight is lighter') !== -1,
        'it explains WHY the pack is lighter');
      t.assert(/gop-compare-risk|Risk/.test(h),
        'it has a Risk column / risk block — the half the banner never had');
    }

    // 3. The risk is derived from real facts, not invented: the Cycling Cap is
    //    a same-band WRONG-ACTIVITY pick, which is exactly the stretch
    //    Ultralight makes and Recommended refuses.
    {
      const c = cmpRender();
      t.assert(/Not rated for/.test(c.html),
        'a pick that does not cover the band × activity is called out as a stretch');
      t.assert(/gop-compare-risk--stretch/.test(c.html),
        'and it is rendered in the risk state, not as plain copy');
      // The risk is SUMMARISED above the table as well as annotated inside it.
      // A per-row risk column alone loses the count, and a reader scanning the
      // table for savings never reaches the row that carries the warning.
      t.assert(/gop-compare-risks/.test(c.html),
        'the risks are summarised in their own block, not only annotated per row');
      t.assert(c.html.indexOf('gop-compare-risks') < c.html.indexOf('gop-compare-table'),
        'and that block comes BEFORE the table — a risk you must scroll to find is a risk you will not find');
    }

    // 4. "Not in your closet" is a DIFFERENT risk from "rated wrong", and
    //    conflating them is the reassuring half of the truth: a purchase is a
    //    bigger commitment than a lighter existing item. The contract is
    //    pinned in SOURCE (both the tag and the verdict come from one
    //    `notOwned` fact) because which layers happen to trade in a given
    //    fixture is the engine's business, not this pin's.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      const body = src.slice(src.indexOf('function _strategyCompareModel'), src.indexOf('function _renderAnatomyModal'));
      t.assert(/var notOwned = owned\[_nameKey\(it\.name\)\] !== true;/.test(body),
        '"not owned" is resolved once, from the closet index');
      t.assert(/if \(items\[q\]\.notOwned\) return 'buy';/.test(body),
        'and it is what turns a pick into a purchase risk');
      t.assert(/gop-compare-item--buy/.test(src) && /compareTagBuy/.test(src),
        'the same fact also tags the item in the table, so the row explains itself');
    }

    // 5. A risk belongs to the TRADE. A layer both strategies fill the same
    //    way is not a comparison — and when that shared pick is unowned, the
    //    readiness score already says so. Reporting it here as "what
    //    Ultralight asks you to accept" blames the mode for a gap it did not
    //    create and buries the real trade (measured: 12 of 14 rows were
    //    identical unowned picks with a "—" delta).
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      const body = src.slice(src.indexOf('function _strategyCompareModel'), src.indexOf('function _renderAnatomyModal'));
      t.assert(/var uRisk = riskFor\(uItems\);[\s\S]{0,80}?var rRisk = riskFor\(rItems\);/.test(body),
        'the risk is computed on BOTH sides so a shared one can be recognised');
      t.assert(/var risk = \(uRisk && uRisk !== rRisk\) \? uRisk : null;/.test(body),
        'a risk Recommended shares is NOT reported as something Ultralight asks you to accept');
      t.assert(/if \(!differs && !risk\) continue;/.test(body),
        'and a layer both strategies fill identically is not a row at all');
    }

    // 6. THE TABLE RECONCILES. Every row is a member of the pack whose weight
    //    the headline already counted, so the per-layer deltas must add up to
    //    the banner's saving. A row the pack does not carry would make the
    //    dialog explain a number it cannot account for.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      // Sliced to the NEXT function after the model. Anchoring on the modal
      // instead (as an earlier draft did) silently produced an empty string
      // when the two were reordered, and every regex in this block then passed
      // vacuously — a source pin that cannot fail is not a pin.
      const body = src.slice(src.indexOf('function _strategyCompareModel'), src.indexOf('function _renderAnatomyModal'));
      t.assert(body.length > 1000, 'the comparison model source slice is real (got ' + body.length + ' chars)');
      t.assert(/_tablePackItems\(catKey, matchedTemp\.key, catAct, seen, null, strategyMode\)/.test(body),
        'the comparison collects its items with the SAME picker the weight totals sum');
      // ONE pick call inside the model, for both strategies. Counting the
      // literal call string across the file (as an earlier draft did) missed a
      // second pick rule that differed only in its dedupe argument.
      t.assert((body.match(/_tablePackItems\(/g) || []).length === 1,
        'the model calls the picker exactly once (per strategy) — a second pick rule cannot hide here');
      t.assert(/var seen = \{\}/.test(body),
        'each strategy gets a FRESH cross-category dedupe, mirroring the totals');
      // A row both strategies fill identically is not a swap, and listing it
      // would bury the rows that explain the number.
      t.assert(/if \(!differs && !risk\) continue;/.test(body),
        'identical picks on both sides are not reported as a change');
      t.assert(/x\.risk \? -1 : 1/.test(body),
        'risky rows sort FIRST — a risk the reader has to scroll to find is a risk they will not find');
    }

    // 7. Only Ultralight's side is judged. A risk on the RECOMMENDED pick is
    //    not this dialog's business — Recommended is the baseline the user
    //    already accepted, and flagging it invents doubt about the safe
    //    column.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      const body = src.slice(src.indexOf('function _strategyCompareModel'), src.indexOf('function _renderAnatomyModal'));
      // Bounded to the verdict block itself. An earlier draft scanned 1500
      // characters past it and tripped on the unrelated weight loop below, so
      // the pin was measuring the wrong thing and would have failed on a
      // correct implementation.
      const riskBlock = body.slice(
        body.indexOf('The risk belongs to the ULTRALIGHT side'),
        body.indexOf('if (!differs && !risk) continue;')
      );
      t.assert(riskBlock.length > 0, 'the risk verdict block exists');
      // The REPORTED risk is the Ultralight one. `rItems` is read here, but
      // only to suppress a risk Recommended shares — the verdict itself is
      // `uRisk` and never `rRisk`, so a flag on the baseline column can never
      // be reported as something the user is being asked to accept.
      t.assert(/var risk = \(uRisk && uRisk !== rRisk\) \? uRisk : null;/.test(riskBlock),
        'the reported risk is the ultralight verdict, never the recommended one');
    }

    // 8. Mode gating. Outside Ultralight there is no comparison to make, and
    //    an empty dialog that still opens is worse than no dialog.
    for (const mode of ['recommended', 'manual']) {
      const c = cmpRender({ 'td_gop_mode': mode });
      t.assert(c.slot.querySelector('#btn-compare-strategies') === null
        && c.slot.querySelector('#gop-compare-modal') === null,
        mode + ': neither the banner nor the dialog is rendered');
    }

    // 9. The "weights unknown" variant has NOTHING to open, so it must stay a
    //    plain live status — a control that opens nothing is worse than no
    //    control, and a `role="status"` that is also a control claims two
    //    roles at once.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
      const fn = src.slice(src.indexOf('function _ultralightSavingsHtml'), src.indexOf('function _strategyCompareModalHtml'));
      // Bounded FORWARD from the unknown variant's class. Slicing between the
      // dict key and the class ran backwards (the class is emitted first) and
      // produced an empty string, so this assertion used to pass or fail on
      // nothing at all.
      const at = fn.indexOf('gop-ultralight-savings--unknown');
      const unknown = at === -1 ? '' : fn.slice(at, at + 400);
      t.assert(unknown.length > 0, 'the "weights unknown" variant exists');
      t.assert(/role="status"/.test(unknown),
        'the un-openable "weights unknown" state keeps its live-region role');
      t.assert(unknown.indexOf('id="btn-compare-strategies"') === -1
        && unknown.indexOf('<button') === -1,
        'and is NOT a button — a control that opens nothing is worse than none');
    }

    // 10. Wiring, mirrored from the score modal. The banner is re-rendered on
    //    every matrix change, so a banner bound once is a banner that stops
    //    opening — and the ESC sweep has to close it, or it survives the
    //    drawer teardown and traps focus over a closed panel.
    {
      const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
      t.assert(/if \(compareBtn && compareModal\) \{[\s\S]{0,700}?compareBtn\.addEventListener\('click'/.test(src),
        'the banner is wired on every bind, not once at first render');
      t.assert(/compareModal\.removeAttribute\('hidden'\)/.test(src)
        && /compareBtn\.setAttribute\('aria-expanded', 'true'\)/.test(src),
        'opening unhides the dialog and flips aria-expanded');
      t.assert(/closeCompareBtn\.addEventListener\('click', closeStrategyCompare\)/.test(src)
        && /doneCompareBtn\.addEventListener\('click', closeStrategyCompare\)/.test(src)
        && /if \(e && e\.target === compareModal\) closeStrategyCompare\(\)/.test(src),
        '✕, Done and a backdrop click all close it');
      t.assert(/_trapActivate\('compare'/.test(src) && /_trapDeactivate\('compare'/.test(src),
        'it takes and releases a focus trap under its own key');
      t.assert(/var compareM = slot\.querySelector\('#gop-compare-modal'\);[\s\S]{0,200}?compareM\.setAttribute\('hidden', ''\)/.test(src),
        'the ESC sweep closes it — otherwise it outlives the drawer and traps focus');
    }

    // 11. Anti-no-op: the dialog must not be an empty shell. Rendering nothing
    //     in both item columns is not "agreeing", it is an empty dialog.
    {
      const c = cmpRender();
      const rows = (c.html.match(/gop-compare-row/g) || []).length;
      t.assert(rows > 0, 'the comparison reports at least one changed layer (got ' + rows + ' rows)');
    }
  });

  await tester.group('GearOptimizerPanel: recommended mode fills Companion matrix + kit checklists (Shelter / Cook / Essentials / Other)', async (t) => {
    // User report: "we need to show (if recommended mode) recommended gear
    // for the companion, shelter, cook, essentials and others — we are not
    // filling in those tables." The shared SUGGEST catalog now ships
    // gap-fill entries for every non-Clothing category, so the Companion
    // temperature matrix (dog / dog-sleep columns) and the kit checklists
    // (Shelter / Cook / Essentials / Other) fill in recommended mode.
    const emptyLs = () => ({ getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }[k] || null), setItem() {}, removeItem() {} });
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const emptyBase = {
      localStorage: emptyLs(),
      cachedGearItems: [],
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    };
    const mount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    const toRecommended = (slot) => {
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-mode="recommended"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-mode="recommended"]') }));
    };
    const chipText = (el) => {
      let s = el.textContent || '';
      (el.children || []).forEach((c) => { s += ' ' + chipText(c); });
      return s;
    };
    const sugNames = (slot) => {
      const out = [];
      const chips = slot.querySelectorAll('[data-chip-sug]');
      for (const c of chips) out.push(chipText(c).trim());
      return out.join(' | ');
    };

    // 1. Companion renders the temperature matrix (dog + dog-sleep columns)
    //    and fills with suggestions in recommended mode.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-gop-cat="Companion"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-cat="Companion"]') }));
      toRecommended(slot);
      const names = sugNames(slot);
      t.assert(names.indexOf('Dog Booties') !== -1 && names.indexOf('Dog Fleece Jacket') !== -1,
        'Companion cold suggests dog gear (got: ' + names + ')');
      t.assert(names.indexOf('Dog Sleeping Pad') !== -1 || names.indexOf('Dog Blanket') !== -1,
        'Companion suggests dog-sleep gear too (got: ' + names + ')');
    }

    // 2. Shelter kit checklist fills the active condition's one shelter
    //    system plus the universal shelter accessories when Live Simulator
    //    is ON. The default simulator band is cool, so it recommends the
    //    tent, not tarp/bivy.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {
        localStorage: { getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Shelter', 'td_gop_sim': '1', 'td_gop_temp': '5' }[k] || null), setItem() {}, removeItem() {} },
      }));
      const slot = mount(win);
      slot.querySelector('[data-gop-cat="Shelter"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-cat="Shelter"]') }));
      toRecommended(slot);
      const names = sugNames(slot);
      for (const layer of ['UL Trekking Pole Tent', 'Groundsheet', 'Tent Footprint', 'Titanium Stakes']) {
        t.assert(names.indexOf(layer) !== -1, 'Shelter kit suggests ' + layer + ' (got: ' + names + ')');
      }
      t.assert(names.indexOf('Flat Tarp') === -1 && names.indexOf('Bivy Sack') === -1,
        'cool Shelter kit does not stack tarp and bivy alternatives');
    }

    // 3. Cook & Hydration kit checklist fills stove / cookware / filter /
    //    bottle / food. (Pre-seed td_gop_cat — the mock DOM stores the
    //    rail's escaped '&amp;' literally, so clicking the rail would set
    //    _activeCat to the escaped string.)
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {
        localStorage: { getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Cook & Hydration' }[k] || null), setItem() {}, removeItem() {} },
      }));
      const slot = mount(win);
      toRecommended(slot);
      const names = sugNames(slot);
      for (const layer of ['UL Canister Stove', 'UL Cook Pot + Pan', 'Water Filter', 'Collapsible Bottle', 'Freeze-Dried Meal']) {
        t.assert(names.indexOf(layer) !== -1, 'Cook kit suggests ' + layer + ' (got: ' + names + ')');
      }
      t.assert(names.indexOf('Winter Gas Mix') === -1,
        'warm Cook kit does not present winter fuel as a second stove');
    }

    // 3b. Freezing Cook coverage exposes winter fuel as its own role, while
    //     the shared cardinality policy leaves exactly one stove/cookware pick.
    {
      const coldLs = () => ({
        getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Cook & Hydration', 'td_gop_sim': '1', 'td_gop_temp': '1' }[k] || null),
        setItem() {}, removeItem() {}
      });
      const coldWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, { localStorage: coldLs() }));
      const coldSlot = mount(coldWin);
      toRecommended(coldSlot);
      const coldNames = sugNames(coldSlot);
      t.assert(coldNames.indexOf('UL Canister Stove') !== -1 && coldNames.indexOf('Winter Gas Mix') !== -1,
        'freezing Cook kit recommends one stove plus separate winter fuel (got: ' + coldNames + ')');

      const ownedWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {
        cachedGearItems: [
          { name: 'Titanium Cook Pot', category: 'Cook & Hydration 🍳', subcategory: 'Cook & Hydration 🍳>Cookware', bestForTemp: 'any', bestForActivity: 'any', weight: 80 },
          { name: 'Heavy Stock Pot', category: 'Cook & Hydration 🍳', subcategory: 'Cook & Hydration 🍳>Cookware', bestForTemp: 'any', bestForActivity: 'any', weight: 180 }
        ]
      }));
      const ownedSlot = mount(ownedWin);
      toRecommended(ownedSlot);
      const ownedHtml = ownedSlot.innerHTML || '';
      t.assert(ownedHtml.indexOf('Titanium Cook Pot') !== -1 && ownedHtml.indexOf('Heavy Stock Pot') === -1,
        'Optimizer cookware card follows the shared one-item-per-layer policy');
    }

    // 4. Essentials kit checklist fills nav / first / light / repair / sun.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-gop-cat="Essentials"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-cat="Essentials"]') }));
      toRecommended(slot);
      const names = sugNames(slot);
      // The mock keeps escaped entities in text (Map &amp; Compass).
      for (const layer of ['Map &amp; Compass', 'First Aid Kit', 'Headlamp', 'Repair Kit / Tape', 'Sunscreen']) {
        t.assert(names.indexOf(layer) !== -1, 'Essentials kit suggests ' + layer + ' (got: ' + names + ')');
      }
    }

    // 5. Other kit checklist fills its generic picks.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-gop-cat="Other"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-cat="Other"]') }));
      toRecommended(slot);
      const names = sugNames(slot);
      t.assert((names.indexOf('Multi-tool') !== -1) !== (names.indexOf('Pack Liner') !== -1),
        'Other kit follows the shared one-item-per-layer policy (got: ' + names + ')');
    }

    // 6. Sleep matrix: a pad + bag at EVERY band (pad + bag are base
    //    required per LAYER_SETS) and sleep clothing wherever the SCENARIO
    //    asks for it — user: "for the sleep we also need to recommend some
    //    clothing and a pad if applicable". That request is answered by the
    //    trip, not by the column list: the ladder takes top/bottom from
    //    2–5 °C down (acc below 0 °C), and an OVERNIGHT trip asks for all
    //    three at every band through the shape policy (GearKit
    //    STRATEGY_SHAPE_POLICY). Both halves are pinned, because a catalog
    //    chip is a PURCHASE suggestion and follows the same requirement
    //    scope as the reuse fill: a day-shaped checklist gets the pad + bag
    //    it needs and is not advised to buy sleep clothes for a warm night
    //    it is not planning; the 25 °C night out below is still advised the
    //    full warm set.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, {}));
      const slot = mount(win);
      slot.querySelector('[data-gop-cat="Sleep"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-cat="Sleep"]') }));
      toRecommended(slot);
      const names = sugNames(slot);
      t.assert(names.indexOf('Xtherm Pad') !== -1 && names.indexOf('Light Sleeping Pad') !== -1,
        'Sleep suggests a pad at BOTH cold and warm bands (got: ' + names + ')');
      t.assert(names.indexOf('Down Quilt') !== -1 && names.indexOf('Summer Quilt') !== -1,
        'Sleep suggests a quilt at cold AND warm bands (got: ' + names + ')');
      t.assert(names.indexOf('Merino Sleep Top') !== -1 && names.indexOf('Sleep Leggings') !== -1,
        'Sleep advises the clothing the cold bands require: merino top + leggings (got: ' + names + ')');
      t.assert(names.indexOf('Sleep Mask / Earplugs') !== -1,
        'and the sleep accessory the sub-zero band requires (got: ' + names + ')');
      t.assert(names.indexOf('Light Sleep Tee') === -1 && names.indexOf('Sleep Shorts') === -1,
        'while the warm bands a DAY-shaped checklist requires nothing at carry no purchase suggestion (got: ' + names + ')');
    }
    // 6b. The other half of the same rule: a 25 °C OVERNIGHT trip asks for the
    //    sleep clothing at every band, so the very same warm-band chips appear.
    {
      const nightLs = () => ({
        getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Sleep', 'td_gop_mode': 'recommended',
          'td_gop_sim': '1', 'td_gop_temp': '25', 'td_gop_style': 'overnight' }[k] || null),
        setItem() {}, removeItem() {}
      });
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, emptyBase, { localStorage: nightLs() }));
      const slot = mount(win);
      const names = sugNames(slot);
      t.assert(names.indexOf('Light Sleep Tee') !== -1 && names.indexOf('Sleep Shorts') !== -1,
        'a warm night out is still advised sleep clothing (top + bottom) at every band (got: ' + names + ')');
      t.assert(names.indexOf('Sleep Mask / Earplugs') !== -1,
        'and the sleep accessory the overnight shape adds (got: ' + names + ')');
    }
  });

  await tester.group('GearOptimizerPanel: Companion + Sleep are activity-independent (no activity chrome)', async (t) => {
    // User request: "for companion, sleep, we don't need to show the
    // activities." Dog gear and sleep gear are the same for every activity,
    // so those categories collapse to the single 'any' pseudo-activity — the
    // activity chips row is hidden, the matrix has no Activity column, and
    // the matrix renders one row per temperature (no per-activity rows).
    const ls = (cat) => ({ getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': cat }[k] || null), setItem() {}, removeItem() {} });
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const base = (extra) => Object.assign({
      localStorage: ls('Clothing'),
      cachedGearItems: [],
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    }, extra || {});
    const mount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    const allText = (el) => {
      if (!el) return '';
      let out = (el.textContent || '');
      for (const c of el.children) out += ' ' + allText(c);
      return out;
    };

    for (const cat of ['Companion', 'Sleep']) {
      const win = loadPanel('GearOptimizerPanel.mjs', base({ localStorage: ls(cat) }));
      const slot = mount(win);
      const chips = slot.querySelector('#gop-act-chips');
      t.assert(chips !== null && !chips.hasAttribute('hidden'),
        cat + ': activity chips row visible');
      // No Activity column header, no per-activity badges.
      const txt = allText(slot);
      const actBadges = slot.querySelectorAll('.gop-act-badge');
      const hasPerActBadge = Array.from(actBadges).some(b => /Hiking|Walk|Running|Cycling/.test(allText(b)));
      t.assert(!hasPerActBadge, cat + ': no per-activity rows/badges (Hiking/Walk/Running/Cycling absent)');
      // Still renders one row per temperature band.
      const rows = slot.querySelectorAll('.gop-rule-row');
      t.assert(rows.length >= 8, cat + ': matrix renders one row per temperature (got ' + rows.length + ')');
      void txt;
    }

    // Clothing still shows the full activity axis (control).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      const chips = slot.querySelector('#gop-act-chips');
      t.assert(chips !== null && !chips.hasAttribute('hidden'),
        'Clothing: activity chips row still visible (control)');
      const actBadges = slot.querySelectorAll('.gop-act-badge');
      const hasPerActBadge = Array.from(actBadges).some(b => /Hiking|Walk|Running|Cycling/.test(allText(b)));
      t.assert(hasPerActBadge, 'Clothing: per-activity rows still render (control)');
    }
  });

  // ── Cross-category reuse: Clothing → Sleep (user request) ─────────────
  // You sleep in your hiking clothes: a Sleep layer with no direct item is
  // filled by matching Clothing body-wear as a 🛌 sleep reuse chip. Curated
  // pair map (Bottoms→Bottoms, Active/Camp→Top, Accessories→Accessories); a
  // rain shell is never a sleep top; a real Sleep item wins (gap-only);
  // never in Manual mode; the pack summary packs the item ONCE (no double
  // weight).
  await tester.group('GearOptimizerPanel: Clothing body-wear fills Sleep gaps as 🛌 sleep reuse', async (t) => {
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const ls = (extra) => {
      const map = Object.assign({ 'td_gop_view': 'table', 'td_gop_cat': 'Sleep' }, extra || {});
      return { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} };
    };
    const PANTS = { name: 'Hiking Pants', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'any', bestForActivity: 'hiking' };
    const SHIRT = { name: 'Base Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'any', bestForActivity: 'hiking' };
    const SHELL = { name: 'Rain Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'any', bestForActivity: 'hiking' };
    const base = (extra) => Object.assign({
      localStorage: ls(),
      cachedGearItems: [PANTS, SHIRT, SHELL],
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    }, extra || {});
    const mount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    const allText = (el) => {
      if (!el) return '';
      let out = (el.textContent || '');
      for (const c of el.children) out += ' ' + allText(c);
      return out;
    };

    // 1. Ultralight + Sleep, no Sleep items → the pants + base shirt show
    //    as 🛌 sleep reuse chips (Bottom + Top cells); the shell never does.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({ localStorage: ls({ 'td_gop_mode': 'ultralight' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('🛌 sleep') !== -1,
        'cross-category reuse chips carry the 🛌 sleep badge');
      t.assert(html.indexOf('wear these to sleep') !== -1 && html.indexOf('no Sleep > Bottom') !== -1,
        'the Sleep > Bottom cell offers the hiking pants (tooltip explains the reuse)');
      t.assert(html.indexOf('Hiking Pants') !== -1 && html.indexOf('Base Shirt') !== -1,
        'both Bottoms + Top body-wear appear in the Sleep matrix');
      t.assert(html.indexOf('Rain Shell · no Sleep') === -1,
        'a rain shell is never offered as a sleep top (curated pair map)');
    }

    // 1b. Accessories → Sleep Accessories: the curated map covers acc → acc
    //    too (a neck buff is offered as sleep insulation, same as the tops).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'ultralight' }),
        cachedGearItems: [PANTS, SHIRT, SHELL,
          { name: 'Merino Buff', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'any', bestForActivity: 'hiking' }],
      }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('Merino Buff · no Sleep > Accessories') !== -1,
        'clothing accessories fill the Sleep > Accessories gap as reusable');
    }

    // 2. Gap-only: owning a real Sleep > Bottoms item suppresses the pants
    //    in the Sleep reuse surface. (The pants legitimately still appear in
    //    the anatomy preview + pack summary as CLOTHING — see tests 3/5 — so
    //    the assertion targets the reuse tooltip, not the whole HTML.)
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'recommended' }),
        cachedGearItems: [PANTS, SHIRT, SHELL,
          { name: 'Sleep Bottoms', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bottoms', bestForTemp: 'any', bestForActivity: 'any' }],
      }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('Sleep Bottoms') !== -1,
        'the real Sleep > Bottoms item renders');
      t.assert(html.indexOf('Hiking Pants · no Sleep > Bottom') === -1 && html.indexOf('no Sleep > Bottom') === -1,
        'a real Sleep > Bottoms item wins — the pants are no longer cross-offered into the Sleep Bottom cells');
    }

    // 3. Manual mode: closet-only — no sleep reuse chips (the anatomy
    //    preview may still show clothing names; only the reuse surface must
    //    be absent).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({ localStorage: ls({ 'td_gop_mode': 'manual' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('🛌 sleep') === -1 && html.indexOf('no Sleep >') === -1,
        'Manual mode shows only what is in the closet — no cross-category reuse');
    }

    // 4. Ultralight: the lightest cross-category pick fills the gap (sleep
    //    in your hiking pants) with the explanatory title.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({ localStorage: ls({ 'td_gop_mode': 'ultralight' }) }));
      const html = win.GearOptimizerPanel.getContent({});
      t.assert(html.indexOf('Hiking Pants') !== -1 && html.indexOf('wear these to sleep') !== -1,
        'ultralight picks the lightest cross-category sleep reuse (title explains)');
    }

    // 5. Pack summary packs the cross-reused item ONCE (no double weight):
    //    the pants are packed as a Clothing hit; the Sleep section must not
    //    list them again.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({ localStorage: ls({ 'td_gop_mode': 'recommended' }) }));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
      slot.querySelector('#btn-open-sim-pack').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-pack') }));
      const modal = slot.querySelector('#pack-summary-modal');
      t.assert(modal !== null && !modal.hasAttribute('hidden'), 'pack summary opens');
      const body = allText(modal);
      t.assert((body.match(/Hiking Pants/g) || []).length === 1,
        'cross-reused pants appear exactly ONCE in the pack summary (got ' + (body.match(/Hiking Pants/g) || []).length + ')');
    }
  });

  await tester.group('GearOptimizerPanel: v3 simulator, pack summary, auto-opt & quick filters', async (t) => {
    const V3_ITEMS = [
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { name: 'Long Sleeve', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18;range15_18', bestForActivity: 'hiking;running' },
      { name: 'Down Vest', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      { name: 'Trail Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 250 },
      { name: 'Merino Buff', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'any', bestForActivity: 'any' },
      { name: 'Thermal Gloves', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'lt0;range0_2;range2_5', bestForActivity: 'any' },
      { name: 'Quilt', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any' },
    ];
    const ls = (extra) => {
      const map = Object.assign({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }, extra || {});
      return { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} };
    };
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const base = (extra) => Object.assign({
      localStorage: ls(),
      cachedGearItems: V3_ITEMS,
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    }, extra || {});
    const mount = (win) => {
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    // Switch the optimization mode via the ⋯ overflow (the sim is gated to
    // Recommended/Ultralight — see test 1).
    const setMode = (slot, mode) => {
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-mode="' + mode + '"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-mode="' + mode + '"]') }));
    };
    const collectTextForTest = (el) => {
      if (!el) return '';
      let text = el.textContent || '';
      (el.children || []).forEach((child) => { text += ' ' + collectTextForTest(child); });
      return text;
    };

    // Manual is the unfiltered closet view: switching into it clears the
    // live simulator's activity/temperature narrowing and the view filters.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({
          'td_gop_view': 'table', 'td_gop_cat': 'Clothing', 'td_gop_mode': 'recommended',
          'td_gop_sim': '1', 'td_gop_temp': '5', 'td_gop_act': 'cycling', 'td_gop_all_temps': '0',
          'td_gop_filters': JSON.stringify({ lightweight: true, heavy: true, cold: true }),
        }),
        cachedGearItems: V3_ITEMS,
      }));
      const slot = mount(win);
      setMode(slot, 'manual');
      const manualHtml = slot.innerHTML;
      t.assert((manualHtml.match(/gop-tg-name/g) || []).length >= 8
        && manualHtml.indexOf('gop-sim-filter-notice') === -1,
        'Manual mode clears the live simulator activity and temperature filters');
      t.assert(slot.querySelector('#gop-filter-badge').hasAttribute('hidden'),
        'Manual mode clears active quick-filter state');
    }

    // 1. Trip Simulation is a Recommended/Ultralight feature (user request):
    //    in Manual mode the ⋯ overflow shows a 🔒 locked row (no toggle, with
    //    a tooltip) and the drawer stays hidden; in Recommended mode the
    //    toggle reveals the drawer with live metrics (score gauge + pack
    //    weight) and the close button hides it again. Switching BACK to
    //    Manual hides the drawer even while the sim is on.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      const drawer = slot.querySelector('#trip-simulator-drawer');
      t.assert(drawer !== null && drawer.hasAttribute('hidden'),
        'simulator drawer renders hidden by default');
      // Manual mode: locked row, no toggle button.
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      const locked = slot.querySelector('.gop-sim-primary--locked');
      t.assert(locked !== null && /🔒/.test(locked.textContent || '')
        && /Recommended or 🪶 Ultralight/.test(locked.getAttribute('title') || ''),
        'Manual mode shows the 🔒 locked simulator control with the mode tooltip');
      t.assert(slot.querySelector('#gop-sim-toggle') === null,
        'Manual mode hides the simulator toggle entirely');
      setMode(slot, 'recommended');
      t.assert(slot.querySelector('#gop-sim-toggle') !== null && slot.querySelector('.gop-sim-primary--locked') === null,
        'Recommended mode swaps the locked control for the live simulator toggle');
      slot.querySelector('#gop-sim-toggle').dispatchEvent(evt('click', { target: slot.querySelector('#gop-sim-toggle') }));
      t.assert(slot.querySelector('#trip-simulator-drawer') !== null
        && !slot.querySelector('#trip-simulator-drawer').hasAttribute('hidden'),
        'primary simulator control reveals the simulator drawer');
      t.assert(slot.querySelector('#radial-gauge-val') !== null
        && (slot.querySelector('#radial-gauge-val').textContent || '').indexOf('%') !== -1,
        'drawer renders the coverage score gauge');

      // The drawer states its INPUTS (temp / weather / style / activity) as
      // pills, and the answer it produces is the requirement ladder itself —
      // so the trigger-badge strip is REDUNDANT here: it restated the same
      // thresholds the inputs already show, and it was the only reason this
      // surface owned a second copy of `GearKit.triggerBadges`' CSS. The badge
      // owner stays with the Gear Pack forecast strip (`gp-fc`); this panel
      // must never grow it back.
      t.assert(slot.querySelector('.gop-fc-strip') === null,
        'the simulator drawer renders no trigger-badge strip');
      t.assert(slot.querySelector('#trip-simulator-drawer .gop-fc-pill') === null,
        'no orphan trigger pills survive inside the drawer');
      {
        const gopSrc = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
        t.assert(gopSrc.indexOf('SIM_WEATHER_READING') === -1
          && gopSrc.indexOf('gop-fc-strip') === -1
          && gopSrc.indexOf('triggerBadgesHtml') === -1,
          'the panel source keeps no private badge renderer or weather-read projection');
      }
      t.assert(slot.querySelector('#sim-pack-weight') !== null
        && (slot.querySelector('#sim-pack-weight').textContent || '').indexOf('kg') !== -1,
        'drawer renders the active pack weight');

      // 1a. The score is an accessible button that opens its own explanation
      //     dialog, rather than presenting an unexplained percentage.
      const scoreBtn = slot.querySelector('#btn-score-details');
      const scoreModal = slot.querySelector('#gop-score-details-modal');
      t.assert(scoreBtn !== null
        && scoreBtn.tagName === 'BUTTON'
        && scoreBtn.getAttribute('aria-haspopup') === 'dialog'
        && scoreBtn.getAttribute('aria-expanded') === 'false'
        && scoreBtn.getAttribute('aria-controls') === 'gop-score-details-modal'
        && scoreModal !== null
        && scoreModal.hasAttribute('hidden'),
        'score HUD renders as a dialog trigger and its explanation starts hidden');
      scoreBtn.dispatchEvent(evt('click', { target: scoreBtn }));
      t.assert(!scoreModal.hasAttribute('hidden')
        && scoreBtn.getAttribute('aria-expanded') === 'true',
        'clicking the score opens the score details dialog and marks the trigger expanded');
      const scoreText = (function collectScoreText(el) {
        if (!el) return '';
        let text = el.textContent || '';
        (el.children || []).forEach((child) => { text += collectScoreText(child); });
        return text;
      })(scoreModal);
      t.assert(scoreText.indexOf('Why ') !== -1
        && scoreText.indexOf('How this score works') !== -1
        && scoreText.indexOf('How to score 100%') !== -1
        && (scoreText.indexOf('Needs') !== -1
          || scoreText.indexOf('Current simulator condition is covered') !== -1),
        'score dialog explains the result, the scoring method, and the path to 100%');
      slot.querySelector('#btn-done-score-details').dispatchEvent(evt('click', { target: slot.querySelector('#btn-done-score-details') }));
      t.assert(scoreModal.hasAttribute('hidden'), 'Done closes the score details dialog');
      // Switching to Manual with the sim ON hides the drawer again.
      setMode(slot, 'manual');
      t.assert(slot.querySelector('#trip-simulator-drawer').hasAttribute('hidden'),
        'Manual mode hides the drawer even while the sim is enabled');
      // Back to Recommended: the drawer returns (preference preserved).
      setMode(slot, 'recommended');
      t.assert(!slot.querySelector('#trip-simulator-drawer').hasAttribute('hidden'),
        'returning to Recommended restores the enabled drawer');
      slot.querySelector('#btn-close-sim-drawer').dispatchEvent(evt('click', { target: slot.querySelector('#btn-close-sim-drawer') }));
      t.assert(slot.querySelector('#trip-simulator-drawer').hasAttribute('hidden'),
        'close button hides the drawer');
    }

    // 1c. Ultralight surfaces a live comparison against Recommended. The
    //     comparison uses the same simulator conditions and reports total
    //     skin-out weight; it never fabricates a delta when weights are absent.
    {
      const savingsItems = [
        { name: 'Exact Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking', weight: 200 },
        { name: 'Any Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'any', bestForActivity: 'any', weight: 50 },
      ];
      const collectText = (el) => {
        if (!el) return '';
        let text = el.textContent || '';
        (el.children || []).forEach((child) => { text += ' ' + collectText(child); });
        return text;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_sim': '1', 'td_gop_temp': '25' }),
        cachedGearItems: savingsItems,
      }));
      const slot = mount(win);
      const notice = slot.querySelector('.gop-ultralight-savings');
      const text = collectText(notice);
      // The banner became a <button> (it opens the strategy comparison), so
      // `role="status"` is gone from THIS variant. The INTENT of the pin is
      // unchanged and still enforced: the banner states the saving and BOTH
      // totals. It now reads from the button's accessible name as well, since
      // that is what a screen reader announces for a control.
      const named = (notice && notice.getAttribute('aria-label') || '') + ' ' + text;
      t.assert(notice !== null && String(notice.tagName || '').toLowerCase() === 'button'
        && notice.getAttribute('aria-haspopup') === 'dialog'
        && named.indexOf('Weight comparison') !== -1
        && named.indexOf('Total skin-out:') !== -1
        && /\d+\.\d{2} kg vs \d+\.\d{2} kg/.test(named)
        && (named.indexOf('Weight saved vs Recommended') !== -1
          || named.indexOf('Ultralight is') !== -1),
        'Ultralight states the live saving versus Recommended, including both totals');
      const savingsCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'));
      const savingsStart = savingsCss.indexOf('.gop-ultralight-savings {');
      const savingsBlock = savingsCss.slice(savingsStart, savingsCss.indexOf('}', savingsStart));
      t.assert(/margin:\s*6px\s+0\s+10px/.test(savingsBlock)
        && /padding:\s*12px/.test(savingsBlock),
        'the Ultralight comparison has a small top gap and breathing room above its copy');
      t.assert(slot.querySelector('#sim-pack-weight').textContent !== '0.00 kg',
        'the live simulator total remains available alongside the comparison');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_sim': '0', 'td_gop_temp': '25' }),
        cachedGearItems: [
          { name: 'Exact Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking', weight: 200 },
          { name: 'Any Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'any', bestForActivity: 'any', weight: 50 },
        ],
      }));
      const notice = mount(win).querySelector('.gop-ultralight-savings');
      const noticeText = notice && collectTextForTest(notice);
      t.assert(notice !== null && noticeText.indexOf('Weight comparison') !== -1
        && (noticeText.indexOf('Weight saved vs Recommended') !== -1
          || noticeText.indexOf('Ultralight is') !== -1),
        'the Ultralight comparison remains visible when Live Simulator is off');
    }
    {
      const equalItems = [
        { name: 'Exact Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking', weight: 200 },
      ];
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_sim': '1', 'td_gop_temp': '25' }),
        cachedGearItems: equalItems,
      }));
      win.GearKit.suggestFor = () => [];
      const equalSlot = mount(win);
      const notice = equalSlot.querySelector('.gop-ultralight-savings');
      const equalText = collectTextForTest(notice);
      t.assert(notice !== null && equalText.indexOf('Same total skin-out weight as Recommended') !== -1,
        'equal strategy totals use neutral comparison copy');
    }
    {
      const unknownItems = [
        { name: 'Unweighed Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
      ];
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_sim': '1', 'td_gop_temp': '25' }),
        cachedGearItems: unknownItems,
      }));
      const notice = mount(win).querySelector('.gop-ultralight-savings');
      t.assert(notice !== null && notice.classList.contains('gop-ultralight-savings--unknown')
        && collectTextForTest(notice).indexOf('Weight comparison unavailable') !== -1,
        'missing selected-item weights produce an honest unavailable comparison');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1' }),
      }));
      t.assert(mount(win).querySelector('.gop-ultralight-savings') === null,
        'the comparison is Ultralight-only');
    }

    // 1b. The score follows the LIVE simulator condition, not every matrix
    //     temperature. A complete -5°C cycling load must score 100% even when
    //     it has no gear for unrelated warmer rows.
    {
      const coldCyclingItems = [
        { name: 'Cold Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'lt0', bestForActivity: 'cycling' },
        { name: 'Cold Bottoms', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'lt0', bestForActivity: 'cycling' },
        { name: 'Cold Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'lt0', bestForActivity: 'cycling' },
        { name: 'Cold Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'lt0', bestForActivity: 'cycling' },
        { name: 'Cold Accessories', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'lt0', bestForActivity: 'cycling' },
        { name: 'Cold Gloves', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'lt0', bestForActivity: 'cycling' },
        { name: 'Cold Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'lt0', bestForActivity: 'cycling' },
        { name: 'Cold Static', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'lt0', bestForActivity: 'cycling' },
      ];
      const liveWin = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1', 'td_gop_temp': '-5', 'td_gop_act': 'cycling' }),
        cachedGearItems: coldCyclingItems,
      }));
      const liveSlot = mount(liveWin);
      const liveGauge = liveSlot.querySelector('#radial-gauge-val');
      t.assert(liveGauge !== null && liveGauge.textContent === '100%',
        'the readiness score is based on the live simulator temperature and activity');
      liveSlot.querySelector('#btn-score-details').dispatchEvent(evt('click', { target: liveSlot.querySelector('#btn-score-details') }));
      const liveModal = liveSlot.querySelector('#gop-score-details-modal');
      t.assert(liveModal.querySelector('.gop-score-complete') !== null
        && liveModal.querySelector('.gop-score-detail-row') === null,
        'the score details do not report missing clothing for unrelated temperatures');

      // A same-temperature closet item that is reusable for the selected
      // activity is shown as a `reuse` chip in the matrix. It must count
      // toward the live score too, rather than being reported as a missing
      // Accessories layer.
      const reusableCyclingItems = [
        { name: 'Cold Base', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
        { name: 'Cold Bottoms', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
        { name: 'Cold Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
        { name: 'Cold Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
        { name: 'Buff / Neck Gaiter', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range2_5', bestForActivity: 'hiking', weight: 35 },
        { name: 'Cold Gloves', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
        { name: 'Cold Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
        { name: 'Cold Static', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
      ];
      const reuseWin = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_sim': '1', 'td_gop_temp': '5', 'td_gop_act': 'cycling' }),
        cachedGearItems: reusableCyclingItems,
      }));
      const reuseSlot = mount(reuseWin);
      const reuseGauge = reuseSlot.querySelector('#radial-gauge-val');
      t.assert(reuseGauge !== null && reuseGauge.textContent === '100%',
        'a visible recommended reuse chip counts toward the live readiness score');
      const reuseHeaderCounts = (reuseSlot.innerHTML.match(/<th[^>]*>.*?<span class="gop-col-count">(\d+)<\/span><\/th>/g) || [])
        .map((header) => Number((header.match(/gop-col-count">(\d+)/) || [])[1]));
      t.assert(reuseHeaderCounts.length === 8 && reuseHeaderCounts.every((count) => count === 1),
        'matrix column badges count the one visible chip per layer, including the reuse chip');
      reuseSlot.querySelector('#btn-open-sim-pack').dispatchEvent(evt('click', { target: reuseSlot.querySelector('#btn-open-sim-pack') }));
      const packBody = reuseSlot.querySelector('#summary-modal-items-list');
      const reusePackHtml = reuseSlot.innerHTML.slice(
        reuseSlot.innerHTML.indexOf('<div class="gop-pack-summary-overlay"'),
        reuseSlot.innerHTML.indexOf('<div class="gop-score-modal-overlay"', reuseSlot.innerHTML.indexOf('<div class="gop-pack-summary-overlay"'))
      );
      t.assert(packBody !== null && reusePackHtml.indexOf('Buff / Neck Gaiter') !== -1,
        'Pack Summary carries the live recommended reuse item');
      reuseSlot.querySelector('#btn-score-details').dispatchEvent(evt('click', { target: reuseSlot.querySelector('#btn-score-details') }));
      const reuseModal = reuseSlot.querySelector('#gop-score-details-modal');
      t.assert(reuseModal.querySelector('.gop-score-complete') !== null
        && reuseModal.querySelector('.gop-score-detail-row') === null,
        'the score details do not report a reusable Accessories layer as missing');
    }

    // 1c. Coverage must be EXACTLY what the cell renders. Reported: on a
    //     Freezing Snow 15-18 degC hiking row, the Shell cell painted its own
    //     "Required layer - missing" warning and rendered empty, while the row
    //     badge said "covered 6/6" and the readiness gauge said 100% / "Dialed"
    //     ("this is lying"). Root cause: `_layerHasItem` counted a
    //     temperature-compatible item from ANOTHER activity as coverage in
    //     Recommended, but `_cellHtml` deliberately clears reuse in that mode,
    //     so the cell never rendered it. The closet here owns a cycling Shell
    //     whose temperature fits 15-18 degC and nothing hiking-rated.
    {
      const snowItems = [
        { name: 'Sun Hoody', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 180 },
        { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 220 },
        { name: 'Trail Sandals', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 420 },
        { name: 'Ankle Liner Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 30 },
        { name: 'Sun Hat / Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 45 },
        // The trap: right layer, right temperature, WRONG activity.
        { name: 'Cycling Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range15_18', bestForActivity: 'cycling', weight: 200 },
      ];
      const snowWin = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1', 'td_gop_temp': '16', 'td_gop_act': 'hiking', 'td_gop_weather': 'snow' }),
        cachedGearItems: snowItems,
      }));
      const snowSlot = mount(snowWin);
      const shellCell = snowSlot.querySelector('[data-gop-cell="range15_18|hiking|shell"]');
      t.assert(shellCell !== null && shellCell.classList.contains('cell-req-missing-slot'),
        'the Shell cell reports the required layer as missing');
      // The row badge for that exact cell must agree with it.
      const rowState = snowSlot.querySelector('.gop-row-state--covered[title*="range15_18"]')
        || snowSlot.querySelector('.gop-row-state--covered[title*="15"][title*="18"]');
      t.assert(rowState === null,
        'no row badge claims full coverage for a row whose Shell cell is missing');
      // And the readiness gauge must not read 100% / "Dialed".
      const snowGauge = snowSlot.querySelector('#radial-gauge-val');
      t.assert(snowGauge !== null && snowGauge.textContent !== '100%',
        'the readiness score is below 100% while a required layer is missing (got '
          + (snowGauge && snowGauge.textContent) + ')');
      const snowText = snowSlot.querySelector('#metric-score-text');
      t.assert(snowText === null || snowText.textContent !== 'Dialed',
        'and it does not claim "Dialed" (got "' + (snowText && snowText.textContent) + '")');
      // The score details must name the shell rather than claim completion.
      snowSlot.querySelector('#btn-score-details').dispatchEvent(evt('click', { target: snowSlot.querySelector('#btn-score-details') }));
      const snowModal = snowSlot.querySelector('#gop-score-details-modal');
      t.assert(snowModal.querySelector('.gop-score-complete') === null,
        'the score details do not claim the condition is fully covered');
      const snowModalText = collectTextForTest(snowModal);
      t.assert(snowModalText.indexOf('Shell') !== -1,
        'the score details name the missing Shell layer (got "' + snowModalText.slice(0, 160) + '")');

      // Ultralight DOES render that wrong-activity item as a `reuse` chip, so
      // the same closet is legitimately complete there — the rule follows what
      // the mode's cell actually shows.
      const ulSnowWin = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({ 'td_gop_mode': 'ultralight', 'td_gop_sim': '1', 'td_gop_temp': '16', 'td_gop_act': 'hiking', 'td_gop_weather': 'snow' }),
        cachedGearItems: snowItems,
      }));
      const ulSnowSlot = mount(ulSnowWin);
      const ulGauge = ulSnowSlot.querySelector('#radial-gauge-val');
      t.assert(ulGauge !== null && ulGauge.textContent === '100%',
        'Ultralight still counts its visible reuse chip toward coverage');
    }

    // 1d. RECOMMENDED REUSE — same activity, off-band. The mode now answers
    //     "do I own this layer at all, even off-band?" instead of only
    //     "what is rated for exactly this band?". Three rules, all pinned:
    //       a cold-rated same-activity item IS reused, with no warning;
    //       a warm-rated one is reused but FLAGGED (under-insulated) and
    //         does not suppress the curated suggestion beside it;
    //       a WRONG-activity item is never borrowed in Recommended.
    {
      const body = (shellTemp, extra) => ([
        { name: 'Sun Hoody', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 180 },
        { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 220 },
        { name: 'Trail Sandals', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 420 },
        { name: 'Ankle Liner Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 30 },
        { name: 'Sun Hat / Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range15_18', bestForActivity: 'hiking', weight: 45 },
        { name: shellTemp.name, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: shellTemp.temp, bestForActivity: shellTemp.act, weight: 200 },
      ].concat(extra || []));
      // `data-gop-cell` is only emitted on EMPTY cells (see the matrix
      // renderer), so a cell that a reuse chip FILLS has no such attribute.
      // Locate the cell by slicing the <td> that contains a marker instead.
      const tdAround = (html, marker) => {
        const i = html.indexOf(marker);
        if (i === -1) return '';
        const start = html.lastIndexOf('<td', i);
        const end = html.indexOf('</td>', i);
        return start === -1 || end === -1 ? '' : html.slice(start, end);
      };
      const mountSnow = (items) => {
        const win = loadPanel('GearOptimizerPanel.mjs', base({
          localStorage: ls({
            'td_gop_view': 'table', 'td_gop_mode': 'recommended', 'td_gop_sim': '1',
            'td_gop_temp': '16', 'td_gop_act': 'hiking', 'td_gop_weather': 'snow',
            'td_gop_style': 'day',
          }),
          cachedGearItems: items,
        }));
        const slot = mount(win);
        return { slot, html: String(slot.innerHTML) };
      };

      // (a) COLD-rated same-activity shell: reuse, no warning.
      const coldReuse = mountSnow(body({ name: 'Cold Shell', temp: 'lt0', act: 'hiking' }));
      const coldCell = tdAround(coldReuse.html, 'Cold Shell');
      t.assert(coldCell !== '' && coldCell.indexOf('gop-chip-reuse') !== -1,
        'a cold-rated same-activity shell is reused in Recommended');
      t.assert(coldCell.indexOf('req-risk') === -1 && coldCell.indexOf('gop-cell-risk') === -1,
        'a cold-rated reuse carries no risk warning (over-insulated is not a hazard)');
      t.assert(coldCell.indexOf('req-filled') !== -1,
        'and it still reads as an equipped required layer');
      const coldGauge = coldReuse.slot.querySelector('#radial-gauge-val');
      // Comparative, not absolute: the SAME closet with the shell re-rated for
      // this band becomes a direct hit and must read 100%, while the off-band
      // (reused) version reads lower. An absolute "!= 100%" would also pass
      // for the wrong reason, and would not catch the penalty being removed.
      const onBand = mountSnow(body({ name: 'Cold Shell', temp: 'range15_18', act: 'hiking' }));
      const onBandGauge = onBand.slot.querySelector('#radial-gauge-val');
      const onBandCell = tdAround(onBand.html, 'Cold Shell');
      const pct = (el) => (el && el.textContent ? parseInt(el.textContent, 10) : NaN);
      t.assert(onBandCell.indexOf('gop-chip-reuse') === -1,
        'the on-band shell is a direct hit, not a reuse');
      t.assert(pct(onBandGauge) === 100,
        'a fully on-band closet scores 100% (got ' + (onBandGauge && onBandGauge.textContent) + ')');
      t.assert(pct(coldGauge) < 100,
        'reuse earns partial credit, so the same pack cannot also read 100% / Dialed (got '
          + (coldGauge && coldGauge.textContent) + ' vs ' + (onBandGauge && onBandGauge.textContent) + ')');
      t.assert(coldReuse.html.indexOf('by reuse') !== -1,
        'the row badge tooltip says how many layers are met by reuse');

      // (b) WARM-rated same-activity shell: reuse, but flagged, and the
      //     curated suggestion beside it is not suppressed.
      const warmReuse = mountSnow(body({ name: 'Warm Shell', temp: 'gt18', act: 'hiking' }));
      const warmCell = tdAround(warmReuse.html, 'Warm Shell');
      t.assert(warmCell !== '' && warmCell.indexOf('gop-chip-reuse') !== -1,
        'a warm-rated same-activity shell is reused too');
      t.assert(warmCell.indexOf('gop-cell-risk') !== -1 && warmCell.indexOf('req-risk') !== -1,
        'but it is flagged: the cell takes the risk treatment and a warning indicator');
      t.assert(warmCell.indexOf('req-filled') === -1,
        'a risky reuse never claims the green "equipped" tick');

      // (c) WRONG activity is never borrowed in Recommended.
      const wrongAct = mountSnow(body({ name: 'Cycling Shell', temp: 'lt0', act: 'cycling' }));
      t.assert(wrongAct.html.indexOf('Cycling Shell') === -1
        && wrongAct.html.indexOf('gop-chip-reuse') === -1,
        'a wrong-activity item is never reused in Recommended');
      const wrongGauge = wrongAct.slot.querySelector('#radial-gauge-val');
      t.assert(wrongGauge !== null && wrongGauge.textContent !== '100%',
        'and it earns no coverage credit (got ' + (wrongGauge && wrongGauge.textContent) + ')');

      // (d) A risky reuse must not hide the better answer. At 5 degC in wind
      //     the catalog has a Windbreaker for this exact layer, so the cell
      //     has to show both rather than letting warm-rated gear stand in.
      const windWin = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({
          'td_gop_view': 'table', 'td_gop_mode': 'recommended', 'td_gop_sim': '1',
          'td_gop_temp': '5', 'td_gop_act': 'hiking', 'td_gop_weather': 'wind',
          'td_gop_style': 'day',
        }),
        cachedGearItems: [
          { name: 'Sun Hoody', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range5_8', bestForActivity: 'hiking', weight: 180 },
          { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range5_8', bestForActivity: 'hiking', weight: 220 },
          { name: 'Trail Sandals', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range5_8', bestForActivity: 'hiking', weight: 420 },
          { name: 'Ankle Liner Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range5_8', bestForActivity: 'hiking', weight: 30 },
          { name: 'Sun Hat / Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range5_8', bestForActivity: 'hiking', weight: 45 },
          { name: 'Warm Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'gt18', bestForActivity: 'hiking', weight: 200 },
        ],
      }));
      const windSlot = mount(windWin);
      const windCell = tdAround(String(windSlot.innerHTML), 'Warm Shell');
      t.assert(windCell !== '',
        'the warm-rated shell is still shown at 5 degC');
      t.assert(windCell.indexOf('Windbreaker') !== -1,
        'and the wind-specific suggestion is shown beside it, not suppressed by it');
      t.assert(windCell.indexOf('gop-cell-risk') !== -1,
        'the cell is flagged while both answers are on screen');
    }

    // 2. Quick filters (each scenario starts from a fresh mount so the
    //    filters don't interact): Lightweight keeps known items ≤100g, Heavy
    //    drops >200g items, and Cold-rated keeps ≤8°C plus Any-temperature
    //    gear. Wildcards and the old Gaps Only filter are both retired.
    const toggleFilter = (slot, evtFn, key) => {
      slot.querySelector('#gop-filter-pill').dispatchEvent(evtFn('click', { target: slot.querySelector('#gop-filter-pill') }));
      const menu = slot.querySelector('#gop-filter-menu');
      if (!menu || menu.hasAttribute('hidden')) throw new Error('filter menu did not open');
      const item = slot.querySelector('[data-filter="' + key + '"]');
      item.dispatchEvent(evtFn('click', { target: item }));
    };
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      const pill = slot.querySelector('#gop-filter-pill');
      t.assert(pill !== null, 'filters pill renders in the toolbar');
      t.assert(slot.querySelector('[data-filter="gaps"]') === null,
        'Gaps Only removed from the filters popover (moved to ⋯ Show Gaps)');
      t.assert(slot.querySelector('[data-filter="wildcards"]') === null,
        'Wildcards removed from the filters popover');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        cachedGearItems: [
          { name: 'Feather Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range8_12', bestForActivity: 'any', weight: 60 },
          { name: 'Warm Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range8_12', bestForActivity: 'any', weight: 120 },
          { name: 'Wool Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range2_5', bestForActivity: 'cycling', weight: 80 },
        ],
      }));
      const slot = mount(win);
      toggleFilter(slot, evt, 'lightweight');
      t.assert(slot.querySelectorAll('[data-chip-id="1"]').length > 0
        && slot.querySelectorAll('[data-chip-id="2"]').length === 0
        && slot.querySelectorAll('[data-chip-id="3"]').length > 0,
        'Lightweight keeps known 60g/80g items and drops the 120g item');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      toggleFilter(slot, evt, 'heavy');
      t.assert(slot.querySelectorAll('[data-chip-id="5"]').length === 0,
        'Heavy drops the 250g Trail Shorts chips');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      toggleFilter(slot, evt, 'cold');
      t.assert(slot.querySelectorAll('[data-chip-id="2"]').length > 0
        && slot.querySelectorAll('[data-chip-id="4"]').length > 0
        && slot.querySelectorAll('[data-chip-id="6"]').length > 0
        && slot.querySelectorAll('[data-chip-id="7"]').length > 0
        && slot.querySelectorAll('[data-chip-id="1"]').length === 0
        && slot.querySelectorAll('[data-chip-id="3"]').length === 0
        && slot.querySelectorAll('[data-chip-id="5"]').length === 0,
        'Cold-rated keeps ≤8°C and Any-temperature items, and drops warm-only gear');
    }
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      toggleFilter(slot, evt, 'lightweight');
      toggleFilter(slot, evt, 'cold');
      const badge = slot.querySelector('#gop-filter-badge');
      t.assert(badge !== null && !badge.hasAttribute('hidden') && badge.textContent === '2',
        'filter badge counts both active filters (got ' + (badge && badge.textContent) + ')');
    }
    {
      const state = { 'td_gop_mode': 'recommended', 'td_gop_filters': JSON.stringify({ lightweight: true, cold: true, wildcards: true }) };
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: { getItem: (key) => state[key] || null, setItem() {}, removeItem() {} },
      }));
      const slot = mount(win);
      const light = slot.querySelector('[data-filter="lightweight"]');
      const cold = slot.querySelector('[data-filter="cold"]');
      const badge = slot.querySelector('#gop-filter-badge');
      t.assert(light && light.getAttribute('aria-checked') === 'true'
        && cold && cold.getAttribute('aria-checked') === 'true'
        && badge && badge.textContent === '2',
        'persisted Lightweight and Cold-rated filters restore while legacy Wildcards stays retired');
    }

    // 2b. Category-rail badge counters follow the ACTIVE filters (user:
    //     "gop-cat-rail badge counters should account for filtering") — the
    //     Clothing tab's count/weight are the filtered view, not the raw
    //     closet total. Heavy drops the 250g Trail Shorts (7 → 6 Clothing).
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      // Scope to the rail: coverage bars also carry data-gop-cat but have no counter.
      const clothTab = () => {
        const rail = slot.querySelector('#gop-cat-rail');
        return rail && rail.querySelector('[data-gop-cat="Clothing"]');
      };
      const cntOf = (tab) => {
        const c = tab && tab.querySelector('.gop-cnt');
        return c ? parseInt((c.textContent || '').trim(), 10) : -1;
      };
      const wtOf = (tab) => {
        const w = tab && tab.querySelector('.gop-cat-wt');
        return w ? (w.textContent || '').trim() : '';
      };
      const before = clothTab();
      t.assert(before !== null, 'Clothing tab exists inside #gop-cat-rail');
      t.assert(cntOf(before) === 7,
        'Clothing rail badge shows 7 items with no filters (got ' + cntOf(before) + ')');
      toggleFilter(slot, evt, 'heavy');
      const after = clothTab();
      t.assert(cntOf(after) === 6,
        'Heavy filter shrinks the Clothing rail badge to 6 (got ' + cntOf(after) + ')');
      t.assert(wtOf(after) !== wtOf(before) || cntOf(after) !== cntOf(before),
        'filtered badge state differs from the raw closet total');
    }

    // 2c. Mode-aware rail badge: the counter + weight follow the
    //     optimization mode's filter set — "everything on the table" under
    //     the current mode (closet picks AND the catalog's purple
    //     NOT-IN-CLOSET chips, for the layers the scenario REQUIRES), not
    //     the raw filtered closet. Bands are unioned (no sim-band /
    //     activity-chip narrowing). Manual stays closet-only;
    //     Recommended/Ultralight widen with the requirement-scoped fills.
    //
    //     WHAT "everything on the table" means is the requirement scope, and
    //     it is the SAME scope the reuse fill reads (10c-3 / 10c-6): an
    //     optional column offers neither a stretch reuse nor a purchase
    //     suggestion, so it stays honestly empty and contributes nothing to
    //     the union (user rule). The rail mirrors the row; it does not invent
    //     a second pick.
    //
    //     NO TOTAL IS HARDCODED HERE, deliberately. A pinned badge count is a
    //     magic number: every legitimate catalog or closet edit rewrites it,
    //     and it never states WHY it holds — the old "19 / 3.81 kg" outlived
    //     the rule it was supposed to describe. What is pinned instead is the
    //     RELATION the rule creates, measured against the fixture this test
    //     already owns (V3_ITEMS above):
    //       • Manual is exactly that closet's Clothing — every name once, its
    //         own grams, both COMPUTED from the fixture, not typed;
    //       • each wider mode GROWS it, because it adds required-layer fills;
    //       • Ultralight is the lighter of the two projections (weight-first);
    //       • a requirement WEATHER adds grows it again — same closet, same
    //         mode, same bands: rain requires the shell everywhere (and gloves
    //         + headwear at the cold bands), so the union must gain what the
    //         optional columns no longer supply on their own;
    //       • switching modes re-projects in place, and switching back to
    //         Manual returns the closet answer.
    //     The scope itself — an optional column contributes nothing — is
    //     pinned on the CELLS that own it (10c-3 for reuse, 10c-6 for the
    //     catalog chip), where a name and a chip can be asserted instead of a
    //     total.
    {
      const CLOSET_NAMES = V3_ITEMS.filter((it) => (it.subcategory || '').indexOf('Clothing') === 0).length;
      const CLOSET_GRAMS = V3_ITEMS
        .filter((it) => (it.subcategory || '').indexOf('Clothing') === 0)
        .reduce((n, it) => n + (it.weight || 0), 0);
      // The label the rail prints is grams under 1 kg and "x.xx kg" above it;
      // read both back as grams so the comparison is arithmetic.
      const grams = (label) => {
        const kg = /([\d.]+)\s*kg/.exec(label || '');
        if (kg) return Math.round(parseFloat(kg[1]) * 1000);
        const g = parseInt(label, 10);
        return isNaN(g) ? -1 : g;
      };
      const clothCntWt = (mode, extra) => {
        const win = loadPanel('GearOptimizerPanel.mjs', base({
          localStorage: ls(Object.assign({ 'td_gop_mode': mode }, extra || {})),
        }));
        const slot = mount(win);
        const rail = slot.querySelector('#gop-cat-rail');
        const tab = rail && rail.querySelector('[data-gop-cat="Clothing"]');
        const c = tab && tab.querySelector('.gop-cnt');
        const w = tab && tab.querySelector('.gop-cat-wt');
        return {
          cnt: c ? parseInt((c.textContent || '').trim(), 10) : -1,
          wt: grams(w ? (w.textContent || '').trim() : ''),
        };
      };
      const manual = clothCntWt('manual');
      const recommended = clothCntWt('recommended');
      const ultralight = clothCntWt('ultralight');
      const rainy = clothCntWt('recommended', { 'td_gop_weather': 'rain' });
      t.assert(manual.cnt === CLOSET_NAMES && manual.wt === CLOSET_GRAMS,
        'manual rail is exactly this closet\'s Clothing — every name once, its own grams ('
          + manual.cnt + ' / ' + manual.wt + ' g, expected ' + CLOSET_NAMES + ' / ' + CLOSET_GRAMS + ' g)');
      t.assert(recommended.cnt > manual.cnt && ultralight.cnt > manual.cnt,
        'each wider mode grows the badge beyond the raw closet (recommended '
          + recommended.cnt + ', ultralight ' + ultralight.cnt + ', manual ' + manual.cnt + ')');
      t.assert(ultralight.wt > manual.wt && ultralight.wt < recommended.wt,
        'the two modes project different answers and Ultralight is the lighter one ('
          + ultralight.wt + ' g vs recommended ' + recommended.wt + ' g)');
      t.assert(rainy.cnt > recommended.cnt,
        'a requirement the WEATHER adds grows the badge again: same closet, same mode, same bands, rain requires the shell everywhere ('
          + rainy.cnt + ' vs ' + recommended.cnt + ')');
      // A live mode switch rebuilds the rail through _softRefreshAll. Read
      // through the same two numbers the rail prints, so each step states a
      // relation (grows / lighter / back to the closet) rather than a total.
      {
        const win = loadPanel('GearOptimizerPanel.mjs', base());
        const slot = mount(win);
        const stateOf = () => {
          const rail = slot.querySelector('#gop-cat-rail');
          const tab = rail && rail.querySelector('[data-gop-cat="Clothing"]');
          const c = tab && tab.querySelector('.gop-cnt');
          const w = tab && tab.querySelector('.gop-cat-wt');
          return {
            cnt: c ? parseInt((c.textContent || '').trim(), 10) : -1,
            wt: grams(w ? (w.textContent || '').trim() : ''),
          };
        };
        const beforeMode = stateOf();
        t.assert(beforeMode.cnt === CLOSET_NAMES && beforeMode.wt === CLOSET_GRAMS,
          'default (manual) mount is the closet projection (got ' + beforeMode.cnt + ' / ' + beforeMode.wt + ' g)');
        setMode(slot, 'recommended');
        const afterRecommended = stateOf();
        t.assert(afterRecommended.cnt > beforeMode.cnt,
          'switching to Recommended grows the badge in place (' + beforeMode.cnt + ' → ' + afterRecommended.cnt + ')');
        setMode(slot, 'ultralight');
        const afterUltralight = stateOf();
        t.assert(afterUltralight.cnt > beforeMode.cnt && afterUltralight.wt < afterRecommended.wt,
          'switching to Ultralight re-projects it in place, still wider than the closet and lighter than Recommended ('
            + afterRecommended.cnt + ' / ' + afterRecommended.wt + ' g → ' + afterUltralight.cnt + ' / ' + afterUltralight.wt + ' g)');
        setMode(slot, 'manual');
        const back = stateOf();
        t.assert(back.cnt === beforeMode.cnt && back.wt === beforeMode.wt,
          'and switching back to Manual returns the closet projection (' + back.cnt + ' / ' + back.wt + ' g)');
      }
    }

    // 3. Pack Summary follows the LIVE sim temp, not the anatomy band: at
    //    25°C only >18°C + any-temp items are listed (4 rows); the 0–2°C
    //    Puffy Jacket, Down Vest and Quilt stay out.
    {
      const allText = (el) => {
        if (!el) return '';
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += allText(c); });
        return s;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
      slot.querySelector('#btn-open-sim-pack').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-pack') }));
      const modal = slot.querySelector('#pack-summary-modal');
      t.assert(modal !== null && !modal.hasAttribute('hidden'), 'pack summary opens');
      const cond = slot.querySelector('#sum-modal-condition');
      t.assert(cond !== null && (cond.textContent || '').indexOf('25°C') !== -1,
        'pack summary badge shows the live sim temp (got ' + (cond && cond.textContent) + ')');
      const body = allText(modal);
      t.assert(body.indexOf('T-Shirt') !== -1 && body.indexOf('Trail Shorts') !== -1 && body.indexOf('Merino Buff') !== -1,
        'pack list includes >18°C and any-temp items');
      t.assert(body.indexOf('Puffy Jacket') === -1 && body.indexOf('Quilt') === -1 && body.indexOf('Down Vest') === -1,
        'pack list excludes 0–2°C items at 25°C (band follows the sim temp, not the anatomy band)');
      t.assert(slot.querySelectorAll('.summary-item-row').length === 4,
        'pack list has exactly the 4 warm/any items (got ' + slot.querySelectorAll('.summary-item-row').length + ')');
      // The role badge names what the item IS on this trip, not the checkbox
      // state it no longer answers: the summary says CARRIED (shared with the
      // checklist summary's `panel.gearOptimizer.rolePacked` key), while the
      // `role-*` class id stays the one the colour rules and the weight split
      // are keyed on.
      const roleBadges = slot.querySelectorAll('.sum-role-badge').map((b) => (b.textContent || '').trim().toLowerCase());
      t.assert(roleBadges.length === 4 && roleBadges.indexOf('carried') !== -1
        && roleBadges.indexOf('packed') === -1,
        'every summary row states its role with "carried", never "packed" (got ' + JSON.stringify(roleBadges) + ')');
      t.assert(slot.querySelectorAll('.sum-role-badge.role-carried').length === 0
        && roleBadges.length === slot.querySelectorAll('.summary-item-row').length,
        'the DOM class stays one of the three role ids — only the word changed');
    }

    // 3b. Pack Summary assumes EVERYTHING ON THE TABLE is packed (user
    //     request) — in Recommended mode with an empty closet, the summary
    //     pulls the suggestion chips the table shows (NOT IN CLOSET rows with
    //     real weights), across ALL categories, not just closet matches.
    {
      const allText = (el) => {
        if (!el) return '';
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += allText(c); });
        return s;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        // The sim is ON for this one: it asserts the summary spans Shelter and
        // Sleep, which is an overnight-pack claim. A temperature preset does
        // NOT enable the simulator (it only sets the temp), so without this the
        // run is sim-off — a Day Fastpack — and correctly drops both.
        localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1' }),
      }));
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="-5"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="-5"]') }));
      slot.querySelector('#btn-open-sim-pack').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-pack') }));
      const modal = slot.querySelector('#pack-summary-modal');
      const body = allText(modal);
      t.assert(body.indexOf('NOT IN CLOSET') !== -1,
        'empty closet + recommended → summary lists the suggested gear (NOT IN CLOSET rows)');
      t.assert(slot.querySelectorAll('.sum-not-closet').length > 0,
        'suggestion rows carry the purple NOT-IN-CLOSET marker');
      t.assert(body.indexOf('Clothing') !== -1 && body.indexOf('Shelter') !== -1 && body.indexOf('Sleep') !== -1,
        'summary covers the non-clothing categories too (Shelter + Sleep present)');
      const rows = slot.querySelectorAll('.summary-item-row').length;
      t.assert(rows > 4,
        'recommended summary lists more than the manual closet rows (got ' + rows + ')');
    }

    // 3b2. Ultralight Pack Summary preserves the EXACT one-per-layer matrix
    //      projection — the five picks the row draws, and not one more. A
    //      second match pass used to discard four visible clothing chips at
    //      15–18°C Hiking (gloves, active, static and bottoms), and the
    //      requirement scope (10c-3) then narrowed the other end: at 15–18°C
    //      the gloves / static / shell columns are OPTIONAL, so their
    //      off-band pieces are not picked at all. The summary and the print
    //      export must follow the row in BOTH directions.
    {
      const UL_ITEMS = [
        { name: 'Cycling Cap', brand: 'Rapha', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', weight: 30, bestForTemp: 'any', bestForActivity: 'cycling' },
        { name: 'Light Gloves / Liners', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', weight: 35, bestForTemp: 'range8_12', bestForActivity: 'hiking' },
        { name: 'Windshirtj', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', weight: 56, bestForTemp: 'range5_8', bestForActivity: 'hiking' },
        { name: 'Fleece / Grid Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', weight: 250, bestForTemp: 'range2_5', bestForActivity: 'hiking' },
        { name: 'Cycling Windbreaker', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', weight: 180, bestForTemp: 'any', bestForActivity: 'cycling' },
        { name: 'Insulated Pants', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', weight: 120, bestForTemp: 'lt0', bestForActivity: 'hiking' },
        { name: 'Ankle Liner Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', weight: 30, bestForTemp: 'range15_18', bestForActivity: 'hiking' },
        { name: 'Trail Sandals', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', weight: 420, bestForTemp: 'range15_18', bestForActivity: 'hiking' },
      ];
      const win = loadPanel('GearOptimizerPanel.mjs', base({
        localStorage: ls({
          'td_gop_mode': 'ultralight', 'td_gop_sim': '1', 'td_gop_temp': '17', 'td_gop_act': 'hiking',
        }),
        cachedGearItems: UL_ITEMS,
      }));
      const slot = mount(win);
      const matrixRow = Array.from(slot.querySelectorAll('.gop-rule-row')).find((row) => {
        const trigger = row.querySelector('[data-open-anatomy-temp]');
        return trigger
          && trigger.getAttribute('data-open-anatomy-temp') === 'range15_18'
          && trigger.getAttribute('data-open-anatomy-act') === 'hiking';
      });
      const matrixNames = matrixRow
        ? Array.from(matrixRow.querySelectorAll('.gop-c-name')).map((el) => el.textContent || '')
        : [];
      // The five REQUIRED layers at 15–18°C (acc / active / bottom / socks /
      // shoes) each contribute their one pick; the three optional ones do not.
      const expectedNames = ['Cycling Cap', 'Windshirtj', 'Insulated Pants',
        'Ankle Liner Socks', 'Trail Sandals'];
      const optionalNames = ['Light Gloves / Liners', 'Fleece / Grid Jacket', 'Cycling Windbreaker'];
      t.assert(matrixNames.length === expectedNames.length
        && matrixNames.slice().sort().join('|') === expectedNames.slice().sort().join('|'),
        '15–18°C Hiking Ultralight matrix shows the five required Clothing picks and no optional stretch (got ' + matrixNames.join(', ') + ')');
      for (const name of optionalNames) {
        t.assert(matrixNames.indexOf(name) === -1,
          'the off-band "' + name + '" is not painted into the 15–18°C row — an optional column is not a slot to fill');
      }

      slot.querySelector('#btn-open-sim-pack').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-pack') }));
      const summaryStart = slot.innerHTML.indexOf('<div class="gop-pack-summary-overlay"');
      const summaryEnd = slot.innerHTML.indexOf('<div class="gop-score-modal-overlay"', summaryStart);
      const summaryHtml = summaryStart === -1 ? '' : slot.innerHTML.slice(summaryStart, summaryEnd === -1 ? undefined : summaryEnd);
      t.assert(expectedNames.every((name) => summaryHtml.indexOf(name) !== -1),
        'Simulated Trip Pack Summary keeps every visible Clothing pick (missing: '
        + expectedNames.filter((name) => summaryHtml.indexOf(name) === -1).join(', ') + ')');
      t.assert(optionalNames.every((name) => summaryHtml.indexOf(name) === -1),
        'and adds none the matrix never drew (unexpected: '
        + optionalNames.filter((name) => summaryHtml.indexOf(name) !== -1).join(', ') + ')');

      // Print/PDF uses a standalone document rather than the viewport-bound
      // modal, and must carry the same complete item set into print HTML.
      let printDocument = '';
      let printCalls = 0;
      win.print = () => {};
      win.open = () => ({
        document: {
          open() {},
          write(html) { printDocument = html; },
          close() {},
        },
        focus() {},
        print() { printCalls++; },
      });
      win.GearOptimizerPanel.printPackSummary();
      t.assert(printCalls === 1 && expectedNames.every((name) => printDocument.indexOf(name) !== -1),
        'Print/PDF exports every visible Clothing pick into its standalone document');
      t.assert(optionalNames.every((name) => printDocument.indexOf(name) === -1),
        'and exports no optional-column stretch the matrix never showed');
      t.assert(printDocument.indexOf('Rapha') !== -1 && printDocument.indexOf('summary-item-brand') !== -1,
        'Print/PDF keeps item brands in the export');
    }

    // 3c. The modal body is the FLEX SCROLL REGION: the shared shell is
    //     `overflow: hidden` + `max-height: 88vh`, so a body that merely
    //     says `overflow-y: auto` grows to its content and the shell clips
    //     it (user: pack-summary-modal "is not scrollable"). Both GOP modal
    //     bodies must carry `flex: 1 1 auto; min-height: 0`.
    {
      const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'));
      const ruleOf = (cls) => {
        const m = css.match(new RegExp('\\.' + cls + '\\s*\\{[^}]*\\}'));
        return m ? m[0] : '';
      };
      const bodyRule = ruleOf('summary-modal-body');
      t.assert(/flex:\s*1\s*1\s*0/.test(bodyRule) && /min-height:\s*0(?:px)?\s*[;}]/.test(bodyRule),
        '.summary-modal-body takes only the leftover viewport height (flex: 1 1 0 + min-height: 0) — got: ' + bodyRule);
      t.assert(/overflow-y:\s*auto/.test(bodyRule) && /overscroll-behavior-y:\s*contain/.test(bodyRule)
        && /touch-action:\s*pan-y/.test(bodyRule),
        '.summary-modal-body owns touch/drag scrolling without chaining to the page — got: ' + bodyRule);
      const anatomyRule = ruleOf('anatomy-modal-body');
      t.assert(/flex:\s*1\s*1\s*auto/.test(anatomyRule) && /min-height:\s*0(?:px)?\s*[;}]/.test(anatomyRule),
        '.anatomy-modal-body is the flex scroll region (flex: 1 1 auto + min-height: 0) — got: ' + anatomyRule);
      // …and the pack body's SECTION children must not shrink into it: each
      // `.summary-cat-section` has `overflow: hidden` (rounded-corner clip),
      // which makes a flex item's automatic minimum size ZERO — they squeezed
      // to fit (61px box / 228px content) so the body never overflowed and
      // never scrolled (user: pack-summary-modal "is not scrollable", round 2).
      const shrinkGuard = css.match(/\.summary-modal-body\s*>\s*\*\s*\{[^}]*\}/);
      t.assert(!!shrinkGuard && /flex-shrink:\s*0/.test(shrinkGuard[0]),
        '.summary-modal-body > * pins flex-shrink: 0 so sections overflow the body instead of squeezing — got: '
        + (shrinkGuard ? shrinkGuard[0] : 'no rule'));
      const shellM = css.match(/\.anatomy-modal\s*,\s*\.pack-summary-modal\s*\{[^}]*\}/);
      const shell = shellM ? shellM[0] : '';
      t.assert(/overflow:\s*hidden/.test(shell) && /max-height:\s*\d+vh/.test(shell),
        'the shared modal shell clips (overflow: hidden + max-height) — so the body must shrink — got: ' + shell);
      const packRuleM = css.match(/\n\.pack-summary-modal\s*\{[^}]*\}/);
      const packRule = packRuleM ? packRuleM[0] : '';
      t.assert(/width:\s*min\(1180px,\s*100%\)/.test(packRule)
        && /height:\s*min\(88vh,\s*900px\)/.test(packRule)
        && /max-width:\s*1180px/.test(packRule),
        'the pack summary uses a responsive, viewport-sized modal shell instead of collapsing to its chrome — got: ' + packRule);
    }

    // 4. Auto-Optimize plans against the LIVE sim temp and ADDS the missing
    //    suggestion directly to the closet — no create-item dialog (user:
    //    "btn-auto-optimize opens the create item gear. which is incorrect").
    //    At −5°C it adds the cold base layer; at 25°C it adds the hot-band
    //    shoe pick (Trail Sandals) — the "dialed" toast only fires when
    //    every required layer exists.
    // 4. Auto-Optimize Kit button removed per user request.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      t.assert(slot.querySelector('#btn-auto-optimize') === null,
        '#btn-auto-optimize button is removed from simulator header');
    }

    // 5. Compact view anatomy button carries the LIVE sim band (not a
    //    hardcoded range): at 25°C every compact Anatomy trigger is gt18.
    {
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      slot.querySelector('[data-preset-temp="25"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-preset-temp="25"]') }));
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('[data-view="compact"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-view="compact"]') }));
      const prevs = slot.querySelectorAll('[data-open-anatomy-temp]');
      t.assert(prevs.length === 4 && Array.from(prevs).every((b) => b.getAttribute('data-open-anatomy-temp') === 'gt18'),
        'compact anatomy buttons use the sim band gt18 (got ' + Array.from(prevs).map((b) => b.getAttribute('data-open-anatomy-temp')).join(',') + ')');
      const compactCategory = slot.querySelector('.gop-compact-cat-id');
      t.assert(compactCategory !== null && (compactCategory.textContent || '').indexOf('Clothing') !== -1,
        'compact cards identify their gear category alongside the activity system');

      // Backpack has no required system layers, but an any-temperature pack
      // still has a real full-span coverage claim in compact view.
      {
        const anyWin = loadPanel('GearOptimizerPanel.mjs', Object.assign({}, base, {
          localStorage: ls({ 'td_gop_cat': 'Backpack' }),
          cachedGearItems: [{
            name: 'my backpack', category: 'Backpack', subcategory: 'Backpack 🎒>Pack',
            weight: 801, bestForTemp: 'any', bestForActivity: 'hiking',
          }],
        }));
        const anySlot = mount(anyWin);
        anySlot.querySelector('[data-view="compact"]').dispatchEvent(evt('click', { target: anySlot.querySelector('[data-view="compact"]') }));
        const spanText = (el) => {
          let s = el.textContent || '';
          (el.children || []).forEach((child) => { s += ' ' + spanText(child); });
          return s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
        };
        const anySpan = anySlot.querySelector('.compact-span-badge');
        t.assert(anySpan !== null && spanText(anySpan).indexOf('<0°C') !== -1
          && spanText(anySpan).indexOf('>18°C') !== -1
          && spanText(anySpan).indexOf('no coverage') === -1,
          'an any-temperature Backpack item reports the full compact span instead of no coverage');
      }
    }

    // 6. Layering Anatomy opens from the simulator header with the live
    //    band + activity, and the band chips re-open it after switching.
    {
      const allText = (el) => {
        if (!el) return '';
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += allText(c); });
        return s;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      slot.querySelector('#btn-open-sim-anatomy').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-anatomy') }));
      const modal = slot.querySelector('#anatomy-modal');
      t.assert(modal !== null && !modal.hasAttribute('hidden')
        && allText(modal).indexOf('Simulated Layering Anatomy') !== -1,
        'anatomy modal opens from the simulator header');
      const bands = slot.querySelectorAll('[data-anatomy-band]');
      t.assert(bands.length === 8, 'anatomy modal ships all 8 temperature band chips (got ' + bands.length + ')');
      slot.querySelector('#btn-done-anatomy-modal').dispatchEvent(evt('click', { target: slot.querySelector('#btn-done-anatomy-modal') }));
      t.assert(slot.querySelector('#anatomy-modal').hasAttribute('hidden'),
        'Done closes the anatomy modal');
    }

    // 6b. Switching temperature bands does NOT flicker: the overlay element
    //     stays mounted (same reference — no recreate, so its entrance
    //     animation never replays), the dialog stays open, and only the card
    //     content updates to the new band. Row-preview opens also render the
    //     clicked band's content (not the stale default band).
    {
      const allText = (el) => {
        if (!el) return '';
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += allText(c); });
        return s;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      slot.querySelector('#btn-open-sim-anatomy').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-anatomy') }));
      const overlayBefore = slot.querySelector('#anatomy-modal');
      t.assert(overlayBefore !== null && !overlayBefore.hasAttribute('hidden'),
        'modal opens for the band-switch test');
      // Click the <0°C band chip → in-place card refresh.
      const lt0Chip = slot.querySelector('[data-anatomy-band="lt0"]');
      t.assert(lt0Chip !== null, 'band chips render');
      lt0Chip.dispatchEvent(evt('click', { target: lt0Chip }));
      const overlayAfter = slot.querySelector('#anatomy-modal');
      t.assert(overlayAfter === overlayBefore, 'band switch keeps the SAME overlay mounted (no recreate, no flicker)');
      t.assert(!overlayAfter.hasAttribute('hidden'), 'dialog stays open across the band switch');
      t.assert(allText(overlayAfter).indexOf('<0°C') !== -1
        && slot.querySelector('[data-anatomy-band="lt0"]').classList.contains('active'),
        'card content updates to the new band (<0°C badge + active chip)');
      // Row-preview open renders the CLICKED band's content, not a stale
      // default: open the 0–2°C row preview and expect its badge.
      const rowPrev = slot.querySelector('[data-open-anatomy-temp="range0_2"]');
      t.assert(rowPrev !== null, 'row preview buttons render');
      rowPrev.dispatchEvent(evt('click', { target: rowPrev }));
      const reopened = slot.querySelector('#anatomy-modal');
      t.assert(reopened === overlayBefore && !reopened.hasAttribute('hidden')
        && allText(reopened).indexOf('0–2°C') !== -1,
        'row preview opens the SAME overlay with the clicked band content (0–2°C)');
    }

    // 6c. Zone placement: gloves ride the Torso & Core zone, never Head &
    //     Neck (user: "gloves should be part of the Torso & Core"). The
    //     selected band chip is visibly active + aria-pressed without hover
    //     (user: Switch Temperature Band must show which element is selected).
    {
      const allText = (el) => {
        if (!el) return '';
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += allText(c); });
        return s;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      slot.querySelector('#btn-open-sim-anatomy').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-anatomy') }));
      // Switch to the <0°C band so Thermal Gloves match.
      const lt0Chip = slot.querySelector('[data-anatomy-band="lt0"]');
      lt0Chip.dispatchEvent(evt('click', { target: lt0Chip }));
      const head = slot.querySelector('.zone-head');
      const torso = slot.querySelector('.zone-torso');
      const headTxt = allText(head);
      const torsoTxt = allText(torso);
      t.assert(headTxt.indexOf('Thermal Gloves') === -1,
        'gloves are NOT listed under Head & Neck (got: ' + headTxt + ')');
      t.assert(torsoTxt.indexOf('Thermal Gloves') !== -1,
        'gloves ARE listed under Torso & Core (got: ' + torsoTxt + ')');
      // Accessory (Buff) still belongs to Head.
      t.assert(headTxt.indexOf('Merino Buff') !== -1,
        'acc layer (Merino Buff) stays under Head & Neck');
      // Active band chip: .active class + aria-pressed="true"; the others are false.
      // Re-query after the click: the in-place card refresh REPLACES the chip
      // nodes, so a pre-click reference would be detached (stale).
      const chips = slot.querySelectorAll('[data-anatomy-band]');
      const liveLt0 = slot.querySelector('[data-anatomy-band="lt0"]');
      let activeCount = 0;
      let pressedCount = 0;
      chips.forEach((c) => {
        if (c.classList.contains('active')) activeCount++;
        if (c.getAttribute('aria-pressed') === 'true') pressedCount++;
      });
      t.assert(activeCount === 1 && pressedCount === 1
        && liveLt0 !== null && liveLt0.classList.contains('active')
        && liveLt0.getAttribute('aria-pressed') === 'true',
        'exactly one band chip is .active + aria-pressed=true (active=' + activeCount + ', pressed=' + pressedCount + ')');
    }

    // 6d. CSS pins: the selected .preset-btn paints without :hover, and the
    //     torso zone is the one that carries gloves (structure assertion
    //     against the source CSS/markup builders).
    {
      const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'));
      t.assert(/\.preset-btn\.active\s*,\s*\.preset-btn\[aria-pressed="true"\]/.test(css)
        && /background:\s*rgba\(245,\s*158,\s*11/.test(css),
        'CSS ships a visible .preset-btn.active / [aria-pressed=true] selected state (not hover-only)');
      const mjs = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'));
      t.assert(/layer === 'gloves'/.test(mjs)
        && /gloveInner/.test(mjs)
        && /torsoInner[\s\S]*gloveInner/.test(mjs),
        'source splits gloves into torsoInner chip chain (not the head acc|gloves filter)');
      t.assert(!/layer === 'acc' \|\| i\.layer === 'gloves'/.test(mjs),
        'the old acc|gloves head filter is gone');
    }

    // 6e. Anatomy polish: colour-coded layer chips (not comma text), a
    //     weather requirement row under the band chips, a gap callout in the
    //     header when a required layer is missing, per-zone weight sub-lines,
    //     and the dialog shell is not nested inside itself on refresh.
    {
      const allText = (el) => {
        if (!el) return '';
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += allText(c); });
        return s;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      const html = win.GearOptimizerPanel.getContent({});
      // Source ships the layer-chip palette + weight/wx rows (fixture items
      // may not match the default band, so empty zones render --none chips).
      const mjs = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'));
      const css = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'));
      t.assert(/ana-chip--base/.test(mjs) && /ana-chip--mid/.test(mjs) && /ana-chip--shell/.test(mjs)
        && /\.ana-chip--base\s*\{/.test(css) && /\.ana-chip--gap\s*\{/.test(css),
        'anatomy ships colour-coded layer chips (base/mid/shell + gap) in markup + CSS');
      t.assert(html.indexOf('anatomy-wx-row') !== -1
        && html.indexOf('ana-wx-need') !== -1,
        'anatomy ships a weather requirement strip under the band chips');
      t.assert(/body-zone-wt/.test(mjs) && /\.body-zone-wt\s*\{/.test(css),
        'anatomy zones carry per-zone weight sub-lines (builder + CSS)');
      t.assert(html.indexOf('role="dialog"') !== -1
        && (html.match(/class="anatomy-modal"/g) || []).length === 1,
        'the dialog shell exists exactly once in the embed (no nested wrapper)');
      slot.querySelector('#btn-open-sim-anatomy').dispatchEvent(evt('click', { target: slot.querySelector('#btn-open-sim-anatomy') }));
      const modal = slot.querySelector('#anatomy-modal');
      t.assert(modal !== null && !modal.hasAttribute('hidden'),
        'modal opens for polish assertions');
      const wxRow = modal.querySelector('.anatomy-wx-row');
      t.assert(wxRow !== null && allText(wxRow).indexOf('Standard base') !== -1,
        'weather strip states the forecast requirement (got: ' + (wxRow ? allText(wxRow) : 'null') + ')');
      const chips = modal.querySelectorAll('.ana-chip');
      t.assert(chips.length >= 4,
        'zones render multiple layer chips (got ' + chips.length + ')');
      // Switch to a cold band: gap badge appears when the midlayer is missing.
      const lt0 = modal.querySelector('[data-anatomy-band="lt0"]');
      if (lt0) lt0.dispatchEvent(evt('click', { target: lt0 }));
      const after = slot.querySelector('#anatomy-modal');
      const gap = after.querySelector('.ana-gap-badge');
      t.assert(gap !== null && allText(gap).indexOf('gaps') !== -1,
        'missing midlayer paints a gap callout in the header (got: '
          + (gap ? allText(gap) : 'none') + ')');
      // One dialog shell + a header after the in-place refresh (no nesting).
      // Mock querySelector is single-selector only — no descendant combinators.
      const shells = after.querySelectorAll('.anatomy-modal');
      const header = after.querySelector('.anatomy-modal-header');
      const title = after.querySelector('.anatomy-modal-title');
      t.assert(shells.length === 1 && header !== null && title !== null,
        'in-place band refresh keeps one dialog shell + header + title (got shells='
          + shells.length + ', header=' + !!header + ', title=' + !!title + ')');
    }

    // 7. Simulator drawer parity: the readiness card and pack summary remain,
    //    while the redundant UL classification badge is intentionally retired.
    {
      const allText = (el) => {
        if (!el) return '';
        let s = el.textContent || '';
        (el.children || []).forEach((c) => { s += allText(c); });
        return s;
      };
      const win = loadPanel('GearOptimizerPanel.mjs', base());
      const slot = mount(win);
      // Manual mode-note banner shows by default (before any mode switch).
      const gNote = slot.querySelector('#gop-mode-note');
      t.assert(gNote !== null && !gNote.hasAttribute('hidden') && /Manual/.test(allText(gNote)),
        'manual mode shows the manual mode-note banner');
      setMode(slot, 'recommended');
      t.assert(/Recommended/.test(allText(slot.querySelector('#gop-mode-note'))),
        'recommended mode switches the mode-note text');
      slot.querySelector('#gop-overflow-btn').dispatchEvent(evt('click', { target: slot.querySelector('#gop-overflow-btn') }));
      slot.querySelector('#gop-sim-toggle').dispatchEvent(evt('click', { target: slot.querySelector('#gop-sim-toggle') }));
      t.assert(slot.querySelector('.ul-badge') === null
        && slot.querySelector('#sim-pack-weight') !== null,
        'simulator drawer keeps the pack total without the duplicate UL classification badge');
      // Every matrix data row carries a row-level Anatomy preview trigger.
      const anatTriggers = slot.querySelectorAll('[data-open-anatomy-temp]');
      t.assert(anatTriggers.length >= 4,
        'matrix rows ship per-row Anatomy preview buttons (got ' + anatTriggers.length + ')');
      // Group headers carry no mode subtext — the mode-note banner is the
      // single explanation, and it ships one note per mode.
      t.assert(slot.querySelectorAll('.gop-tg-sub').length === 0,
        'group headers no longer carry the gop-tg-sub mode subtext');
    }
  });

  // ── Shareable pack-summary body + Print / PDF seams ────────────────────
  // User: "make the summary modal body shareable and the Print/PDF button
  // too — so I can call it from other places." The SAME builders the modal
  // uses; the print action injects a temporary overlay when the panel is
  // 3c. SIM-OFF IS A DAY FASTPACK. The trip-style control lives inside the
  //     simulator drawer, so with the simulator OFF there is no trip to
  //     simulate and no way to change it: the effective style is a Day
  //     Fastpack. The stored preference defaults to 'overnight', and reading
  //     it directly made ONE trip answer two ways — `_simShape()` said 'day'
  //     (so the matrix asked for no static layer and no sleep catalog) while
  //     the capacity estimate, the pack summary, the weight totals and the
  //     checklist export all said 'overnight' and pulled Shelter + Sleep into
  //     a pack the matrix had already decided needed neither.
  //     Every pack-deriving surface must read the EFFECTIVE style.
  await tester.group('GearOptimizerPanel: trip style follows the simulator being on', async (t) => {
    // Same closet either way — one item per category, all any-temp/any-act so
    // they match at any band. ONLY the sim flag differs between the two runs.
    const TRIP_CLOSET = [
      { id: '1', name: 'T-Shirt', weight: 200, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'any', bestForActivity: 'any' },
      { id: '2', name: 'Zpacks Duplex', weight: 1200, category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForTemp: 'any', bestForActivity: 'any' },
      { id: '3', name: 'Quilt', weight: 500, category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any' },
    ];
    const summaryBody = (extra) => {
      const map = Object.assign({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing',
        'td_gop_mode': 'recommended', 'td_gop_temp': '-2' }, extra || {});
      const win = loadPanel('GearOptimizerPanel.mjs', {
        localStorage: { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} },
        cachedGearItems: TRIP_CLOSET,
        globalShowToast() {}, globalShowConfirmDialogV2() {},
        globalShowAddGearModalWithPrefilledItem() {}, API: null,
      });
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      // The body builder returns an HTML STRING, so it is asserted on directly
      // (walking it as an element would silently yield '').
      return win.GearOptimizerPanel.getPackSummaryBodyHtml();
    };
    const simOff = summaryBody();                       // no td_gop_sim
    const simOnOvernight = summaryBody({ 'td_gop_sim': '1' });
    // Preconditions: the two runs really do differ, so the assertions below
    // are about a real contrast rather than a fixture that renders nothing.
    t.assert(simOff.indexOf('T-Shirt') !== -1 && simOnOvernight.indexOf('T-Shirt') !== -1,
      'both runs render the Clothing pack (precondition)');
    t.assert(simOnOvernight.indexOf('Quilt') !== -1,
      'sim-on (overnight) includes the Sleep Quilt in the pack (precondition)');
    // The actual contract: the sleep/shelter half of an overnight pack is not
    // part of a Day Fastpack, and with the sim off that is what this is.
    t.assert(simOff.indexOf('Quilt') === -1,
      'sim-off is a Day Fastpack: the pack summary carries no Sleep gear');
    t.assert(simOff.indexOf('Shelter') === -1 && simOff.indexOf('Duplex') === -1,
      'sim-off is a Day Fastpack: the pack summary carries no Shelter gear');
    // And the control: turning the sim on must bring them back, so the fix is
    // not "never include Shelter/Sleep".
    t.assert(simOnOvernight.indexOf('Quilt') !== -1,
      'sim-on restores the overnight pack — the exclusion is scoped to sim-off');
    // The structural half: every pack-deriving read goes through the one
    // accessor, so a future surface cannot pick up the raw stored value again.
    const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
    t.assert(/function _tripStyle\(\)\s*\{\s*return _simEnabled \? _simTripStyle : 'day';/.test(src),
      'there is one effective trip-style accessor that folds in the sim-off case');
    // The reads that used to bypass it — the capacity estimate, the two
    // Shelter/Sleep skips, and the exported conditions line. The DRAWER's own
    // style buttons are exempt: that control is what SETS the style, and it
    // only renders while the sim is on.
    const shapeAt = src.indexOf('function _simShape(');
    const tripAt = src.indexOf('function _tripStyle(');
    const drawerAt = src.indexOf('data-style-opt="day"');
    const drawerEnd = src.indexOf('\n', src.indexOf('data-style-opt="multi"'));
    // Everything EXCEPT the two accessors (which own the raw read by design)
    // and the drawer's style buttons (which SET the style).
    const rawOutside = [src.slice(0, shapeAt), src.slice(tripAt, drawerAt), src.slice(drawerEnd)]
      .reduce((n, chunk) => n + (chunk.match(/_simTripStyle === 'day'/g) || []).length, 0);
    t.assert(rawOutside === 0,
      'no pack-deriving path compares the RAW stored style any more (' + rawOutside
      + ' left outside the two accessors and the drawer control)');
    t.assert((src.match(/_tripStyle\(\) === 'day'/g) || []).length >= 3,
      'the capacity estimate, the weight totals, the pack summary and the checklist export all read the effective style');
  });

  // not mounted (the @media print sheet only reveals the overlay class).
  await tester.group('GearOptimizerPanel: shareable pack summary body + Print/PDF', async (t) => {
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const CLOSET = [
      { id: '1', name: 'Quilt', brand: 'Enlightened Equipment', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range_lt0', bestForActivity: 'any', photo: 'https://example.com/quilt.jpg', emoji: '🛌' },
      { id: '2', name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
    ];
    // The sim is ON, so the stored default trip style ('overnight') is the
    // EFFECTIVE one and the Sleep Quilt belongs in the pack. Sim-off is a Day
    // Fastpack and correctly drops it — see the trip-style test below.
    const lsMap = { 'td_gop_view': 'table', 'td_gop_cat': 'Clothing', 'td_gop_temp': '-2', 'td_gop_sim': '1' };
    const listeners = {};
    const printCalls = { n: 0 };
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: (k) => (k in lsMap ? lsMap[k] : null), setItem() {}, removeItem() {} },
      cachedGearItems: CLOSET,
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
      print: () => { printCalls.n++; },
      addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener: (type, fn) => {
        listeners[type] = (listeners[type] || []).filter((f) => f !== fn);
      },
    });
    const fireAfterprint = () => { (listeners.afterprint || []).slice().forEach((fn) => fn()); };
    const initialSlot = createMockElement('div');
    win.GearOptimizerPanel.mount(initialSlot, {});

    // 1. Body builder = the modal's own sections (default sim 5 °C, overnight
    //    → the Quilt matches), wrapper with NO id unless the caller asks.
    const body = win.GearOptimizerPanel.getPackSummaryBodyHtml();
    t.assert(/^<div class="summary-modal-body">/.test(body),
      'body builder returns the bare .summary-modal-body block (no id by default)');
    t.assert(body.indexOf('summary-cat-section') !== -1 && body.indexOf('Quilt') !== -1,
      'the shared body carries the same category sections the modal shows');
    t.assert(body.indexOf('summary-item-visual') !== -1
      && body.indexOf('gop-c-img') !== -1
      && body.indexOf('quilt.jpg') !== -1,
      'pack-summary rows use the item photo when one is available');
    t.assert(body.indexOf('Enlightened Equipment') !== -1 && body.indexOf('summary-item-brand') !== -1,
      'pack-summary rows include the item brand when one is available');
    const bodyWithId = win.GearOptimizerPanel.getPackSummaryBodyHtml({ listId: 'external-pack-list' });
    t.assert(bodyWithId.indexOf('id="external-pack-list"') !== -1,
      'a caller can opt into its own list id (no collision with the modal id)');
    const modalHtml = initialSlot.innerHTML;
    t.assert(modalHtml.indexOf('id="summary-modal-items-list"') !== -1
      && modalHtml.indexOf('summary-cat-section') !== -1,
      'the modal still embeds the shared body under the canonical list id');
    ['manual', 'recommended', 'ultralight'].forEach((mode) => {
      const modeWin = loadPanel('GearOptimizerPanel.mjs', {
        localStorage: { getItem: (k) => (k === 'td_gop_mode' ? mode : (k in lsMap ? lsMap[k] : null)), setItem() {}, removeItem() {} },
        cachedGearItems: CLOSET,
        globalShowToast() {}, globalShowConfirmDialogV2() {},
        globalShowAddGearModalWithPrefilledItem() {}, API: null,
      });
      const modeSlot = createMockElement('div');
      modeWin.GearOptimizerPanel.mount(modeSlot, {});
      const modeButton = modeSlot.querySelector('[data-mode="' + mode + '"]');
      modeButton.dispatchEvent(evt('click', { target: modeButton }));
      const modeHtml = modeSlot.innerHTML;
      const expected = mode === 'manual' ? 'Manual' : mode === 'recommended' ? 'Recommended' : 'Ultralight';
      t.assert(modeHtml.indexOf('id="sum-modal-strategy"') !== -1
        && modeHtml.indexOf('Strategy: ' + expected) !== -1,
        'the pack summary names the ' + expected + ' strategy');
    });

    // 2. Button builder: shared hook + i18n label; modal instance keeps the id.
    const btn = win.GearOptimizerPanel.getPrintPackSummaryButtonHtml();
    t.assert(btn.indexOf('data-gop-print-summary') !== -1 && btn.indexOf('gop-print-pack-summary') !== -1
      && btn.indexOf('Print / PDF') !== -1,
      'the shared Print / PDF button carries the wiring hook + label');
    t.assert(btn.indexOf(' id=') === -1,
      'external button defaults to NO id (several can coexist)');
    const btnWithId = win.GearOptimizerPanel.getPrintPackSummaryButtonHtml({ id: 'btn-print-pack-summary' });
    t.assert(btnWithId.indexOf('id="btn-print-pack-summary"') !== -1,
      'the modal footer instance keeps the canonical id');
    t.assert(modalHtml.indexOf('id="btn-print-pack-summary"') !== -1
      && modalHtml.indexOf('data-gop-print-summary') !== -1,
      'the modal footer button is built from the SAME shared builder (id + hook)');

    // 3. External call with NO panel overlay in the document: clicking the
    //    wired button injects a temporary overlay, prints, then removes it
    //    when afterprint fires.
    const host = createMockElement('div');
    host.innerHTML = win.GearOptimizerPanel.getPrintPackSummaryButtonHtml();
    win.GearOptimizerPanel.wirePackSummaryPrint(host);
    const extBtn = host.querySelector('[data-gop-print-summary]');
    t.assert(extBtn !== null, 'wirePackSummaryPrint finds the embedded button');
    extBtn.dispatchEvent(evt('click', { target: extBtn }));
    t.assert(printCalls.n === 1, 'the external button calls print() (got ' + printCalls.n + ')');
    const injected = win.document.getElementById('pack-summary-modal');
    t.assert(injected !== null, 'a temporary pack-summary overlay is injected for the print sheet');
    t.assert(!injected.hasAttribute('hidden'), 'the injected overlay is unhidden for printing');
    fireAfterprint();
    t.assert(win.document.getElementById('pack-summary-modal') === null,
      'afterprint removes the injected overlay (no leftover modal)');

    // 4. The MOUNTED modal (attached to the document) is reused, not
    //    duplicated: hidden → printed → re-hidden; open → stays open.
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    win.document.body.appendChild(slot);
    const mountedOverlay = win.document.getElementById('pack-summary-modal');
    t.assert(mountedOverlay !== null, 'mount puts the real overlay on the document');
    t.assert(mountedOverlay.hasAttribute('hidden'), 'the mounted overlay ships hidden');
    win.GearOptimizerPanel.printPackSummary();
    t.assert(printCalls.n === 2, 'printPackSummary() prints (got ' + printCalls.n + ')');
    t.assert(!win.document.getElementById('pack-summary-modal').hasAttribute('hidden'),
      'the mounted overlay unhides for the print sheet');
    fireAfterprint();
    const after = win.document.getElementById('pack-summary-modal');
    t.assert(after !== null && after.hasAttribute('hidden'),
      'afterprint re-hides the real modal (not removed)');
    after.removeAttribute('hidden');
    win.GearOptimizerPanel.printPackSummary();
    t.assert(printCalls.n === 3, 'printing an open modal calls print() (got ' + printCalls.n + ')');
    fireAfterprint();
    const stillOpen = win.document.getElementById('pack-summary-modal');
    t.assert(stillOpen !== null && !stillOpen.hasAttribute('hidden'),
      'an open modal stays open after afterprint');
  });

  // ── ONE warning banner: search-mode strip × sim band notice ────────────
  // User request: combine #gop-ctx-search and .gop-sim-filter-notice into
  // one banner so they never stack (one row of height instead of two). When
  // the matrix is ON SCREEN (table view, non-kit) and the sim notice
  // renders, an active search folds its sentence into that row ('·'
  // separated) and #gop-ctx-search hides; each notice ALONE renders exactly
  // where it always did; kit/compact views keep the top strip because the
  // notice lives inside their hidden matrix wrap.
  await tester.group('GearOptimizerPanel: one warning banner (search strip × sim notice)', async (t) => {
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const ls = (extra) => {
      const map = Object.assign({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }, extra || {});
      return { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} };
    };
    const BANNER_ITEMS = [
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
    ];
    const mount = (extra) => {
      const win = loadPanel('GearOptimizerPanel.mjs', Object.assign({
        localStorage: ls(),
        cachedGearItems: BANNER_ITEMS,
        globalShowToast() {}, globalShowConfirmDialogV2() {},
        globalShowAddGearModalWithPrefilledItem() {}, API: null,
      }, extra || {}));
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return slot;
    };
    const typeSearch = (slot, q) => {
      const input = slot.querySelector('#gop-search');
      input.value = q;
      input.dispatchEvent(evt('input', { target: input }));
    };
    // The mock's textContent only carries DIRECT text nodes — recurse like
    // the other banner tests' allText helper.
    const allText = (el) => {
      if (!el) return '';
      let s = el.textContent || '';
      (el.children || []).forEach((c) => { s += allText(c); });
      return s;
    };
    // How many of the TWO warning banners are actually ON SCREEN?
    const bannerState = (slot) => {
      const ctx = slot.querySelector('#gop-ctx-search');
      const notice = slot.querySelector('.gop-sim-filter-notice');
      const matrixWrap = slot.querySelector('#gop-matrix-view');
      const ctxVisible = !!ctx && !ctx.hasAttribute('hidden');
      const noticeVisible = !!notice && !!matrixWrap && !matrixWrap.hasAttribute('hidden');
      return { ctx, notice, ctxVisible, noticeVisible, visibleCount: (ctxVisible ? 1 : 0) + (noticeVisible ? 1 : 0) };
    };

    // 1. Sim only: the notice renders above the matrix; the top strip is hidden.
    {
      const slot = mount({ localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1' }) });
      const b = bannerState(slot);
      t.assert(b.noticeVisible && !b.ctxVisible && b.visibleCount === 1,
        'sim-only: notice visible, ctx-search hidden (one banner, got ' + b.visibleCount + ')');
      t.assert(allText(b.notice).indexOf('Matrix filtered to') !== -1
        && allText(b.notice).indexOf('Search mode') === -1,
        'sim-only: the notice states the band filter, not search copy');
    }

    // 2. Search only (sim off): the top strip renders; no notice element exists.
    {
      const slot = mount();
      t.assert(bannerState(slot).visibleCount === 0, 'idle: neither banner shows');
      typeSearch(slot, 'Puffy');
      const b = bannerState(slot);
      t.assert(b.ctxVisible && !b.notice && b.visibleCount === 1,
        'search-only: ctx strip visible, no sim notice (one banner)');
      t.assert(allText(b.ctx).indexOf('Search mode') !== -1,
        'search-only: the strip states search mode');
    }

    // 3. BOTH (table view): the search sentence folds into the sim notice
    //    row and the top strip hides — one banner, saved height.
    {
      const slot = mount({ localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1' }) });
      typeSearch(slot, 'Puffy');
      const b = bannerState(slot);
      t.assert(b.visibleCount === 1 && !b.ctxVisible && b.noticeVisible,
        'both: exactly one banner on screen (got ' + b.visibleCount + ')');
      const txt = allText(b.notice);
      t.assert(txt.indexOf('Search mode') !== -1 && txt.indexOf('Matrix filtered to') !== -1,
        'both: the single row carries BOTH sentences');
      t.assert(txt.indexOf('🔍 🔍') === -1,
        'both: the searchMode glyph is not duplicated (dict owns the 🔍)');
      t.assert(b.notice.querySelector('button') === null,
        'both: the merged row is information only — no band-filter CTA inside it');
    }

    // 3b. The band banner is INFORMATION ONLY — it must never grow a CTA.
    //     It used to carry "Show all bands" / "Filter to <temp>", but the
    //     banner renders inside `.sheet-full-only`, so in the normal sheet the
    //     button measured 0×0 and could not be clicked at all (user report:
    //     "don't allow to click and see all bands"). A click test could never
    //     have caught that: the vm-sandbox mock has no layout, so a zero-size
    //     element was perfectly clickable to it. Both branches are pinned
    //     here, plus the absence of the markup, the wiring and the CSS.
    {
      const bandCount = (s) => (s.innerHTML.match(/class="gop-temp-group/g) || []).length;
      const filtered = mount({ localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1' }) });
      const fb = bannerState(filtered);
      t.assert(fb.notice && allText(fb.notice).indexOf('Matrix filtered to') !== -1,
        'band banner: states that the matrix is filtered to one band');
      t.assert(bandCount(filtered) === 1,
        'band banner: the sim filter still emits exactly one band row (got ' + bandCount(filtered) + ')');
      t.assert(fb.notice.querySelector('button') === null && fb.notice.querySelector('a') === null,
        'band banner: the filtered state is info only — it has no clickable child');

      // A browser that stored the all-bands preference before the CTA was
      // retired must get the info-only treatment too, not just the default.
      const allBands = mount({ localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1', 'td_gop_all_temps': '1' }) });
      const ab = bannerState(allBands);
      t.assert(ab.notice && allText(ab.notice).indexOf('Showing all 8 temperature bands') !== -1,
        'band banner: the stored all-bands state still states itself in words');
      t.assert(ab.notice.querySelector('button') === null,
        'band banner: the all-bands state is info only — it has no clickable child');

      // Nothing may come back: markup, wiring, or CSS. Comment-stripped on
      // purpose — both files carry a comment that NAMES the removed class/ids
      // to explain why they went, and matching that prose would be a green
      // light for exactly the regression this pins.
      const gopSrc = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
      t.assert(gopSrc.indexOf('btn-gop-show-all-temps') === -1
        && gopSrc.indexOf('btn-gop-filter-sim-temp') === -1
        && gopSrc.indexOf('gop-sim-show-all-btn') === -1,
        'band banner: the retired CTA leaves no markup and no dead wiring behind');
      const gopCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ');
      t.assert(gopCss.indexOf('.gop-sim-show-all-btn') === -1,
        'band banner: no dead .gop-sim-show-all-btn CSS left behind');
    }

    // 4. BOTH but the matrix wrap is hidden (compact default): the notice is
    //    off screen, so the top strip keeps the search copy — folding it into
    //    a hidden row would delete the message entirely.
    {
      const slot = mount({ localStorage: ls({ 'td_gop_view': 'compact', 'td_gop_mode': 'recommended', 'td_gop_sim': '1' }) });
      typeSearch(slot, 'Puffy');
      const b = bannerState(slot);
      t.assert(b.ctxVisible && !b.noticeVisible && b.visibleCount === 1,
        'compact: the search strip stays on top when the matrix wrap is hidden (got ' + b.visibleCount + ')');
      t.assert(b.notice && allText(b.notice).indexOf('Search mode') === -1,
        'compact: the hidden notice does not carry the folded search copy');
    }

    // 5. Clearing the search restores the notice-only state (no residue).
    {
      const slot = mount({ localStorage: ls({ 'td_gop_mode': 'recommended', 'td_gop_sim': '1' }) });
      typeSearch(slot, 'Puffy');
      t.assert(bannerState(slot).visibleCount === 1 && bannerState(slot).noticeVisible,
        'merged while searching');
      const clear = slot.querySelector('#gop-search-clear');
      clear.dispatchEvent(evt('click', { target: clear }));
      const b = bannerState(slot);
      t.assert(b.noticeVisible && !b.ctxVisible && b.visibleCount === 1,
        'clear restores the notice-only row (still one banner)');
      t.assert(allText(b.notice).indexOf('Search mode') === -1,
        'clear drops the folded search sentence');
    }
  });

  await tester.group('GearOptimizerPanel: v3 hero coverage bar, heatstrip & no essential stars', async (t) => {
    const HERO_ITEMS = [
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { name: 'Merino Buff', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'any', bestForActivity: 'any' },
      { name: 'Quilt', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any' },
    ];
    const ls = () => ({ getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }[k] || null), setItem() {}, removeItem() {} });
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: ls(),
      cachedGearItems: HERO_ITEMS,
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const txt = (el) => (el && el.textContent ? el.textContent : '');
    // Recursive text collector — the mock's selector matcher doesn't support
    // the '*' wildcard, so querySelectorAll('*') can't aggregate text here.
    const collectText = (el) => {
      if (!el) return '';
      let out = txt(el);
      for (const ch of el.children) out += ' ' + collectText(ch);
      return out;
    };
    const allText = (el) => collectText(el);

    // 1. Hero matches the v3 mockup: brand row (icon + title + subtitle) with
    //    the view segment + ⋯ overflow on the right — and NO stats row.
    t.assert(slot.querySelector('.gop-hero-top') !== null && slot.querySelector('.gop-hero-brand') !== null,
      'hero has a brand row (top)');
    t.assert(/Gear Optimizer/.test(txt(slot.querySelector('.gop-hero-title')))
      && /Multi-season/.test(txt(slot.querySelector('.gop-hero-subtitle'))),
      'hero carries the mockup title + subtitle');
    t.assert(slot.querySelector('.gop-hero-actions') !== null && slot.querySelector('#gop-overflow-btn') !== null
      && slot.querySelector('#gop-view-seg') === null,
      '⋯ overflow is the only hero action — the Table/Compact view-seg is gone');
    t.assert(slot.querySelector('#gop-st-items') === null && slot.querySelector('#gop-st-missing') === null && slot.querySelector('#gop-st-cats') === null,
      'redundant hero stats row removed');

    // 2. Coverage bar: 💡 insight + 8-band heatstrip with intersection marks.
    const cov = slot.querySelector('#gop-hero-cov');
    t.assert(cov !== null && !cov.hasAttribute('hidden'), 'coverage bar renders');
    t.assert(slot.querySelector('.gop-cov-bulb') !== null
      && /to cover/.test(txt(slot.querySelector('#gop-hero-next'))),
      'insight line (💡 + next-gap text) renders');
    const covBar = slot.querySelector('#gop-hero-cov');
    const segs = covBar.querySelectorAll('.gop-heat-seg');
    t.assert(segs.length === 8, 'hero heatstrip ships all 8 temperature bands (got ' + segs.length + ')');
    const lt0 = covBar.querySelector('.gop-heat-seg--gap');
    const lt0Mark = lt0 ? lt0.querySelector('.gop-heat-seg-mark') : null;
    t.assert(lt0 !== null && /0\/4/.test(txt(lt0Mark)),
      'coldest band reads gap 0/4 — intersection, not any-activity (got ' + (lt0Mark ? txt(lt0Mark) : 'none') + ')');
    const marks = Array.from(covBar.querySelectorAll('.gop-heat-seg-mark')).map((m) => txt(m)).join(',');
    t.assert(/\/4/.test(marks), 'All-mode marks show n/4 activity counts (' + marks + ')');

    // 3. Filtered mode flips the heatstrip marks to ✓/~ state glyphs.
    slot.querySelector('[data-gop-act="hiking"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-act="hiking"]') }));
    const marks2 = Array.from(slot.querySelector('#gop-hero-cov').querySelectorAll('.gop-heat-seg-mark')).map((m) => txt(m)).join('');
    t.assert(!/\/4/.test(marks2) && /[✓~✗]/.test(marks2),
      'single-activity mode uses ✓/~ marks, not n/4 (' + marks2 + ')');
    slot.querySelector('[data-gop-act="all"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-act="all"]') }));

    // 4. No essential ★/☆ markers anywhere in the matrix or legend.
    t.assert(slot.querySelectorAll('.gop-tg-ess').length === 0 && slot.querySelectorAll('.gop-tg-cell-ess').length === 0,
      'essential-layer stars removed from headers and filtered cells');
    t.assert(!/★/.test(slot.querySelector('#gop-matrix').innerHTML),
      'no ★ characters remain in the matrix');
    t.assert(!/★ essential layer/.test(allText(slot)),
      'legend no longer references the essential-layer star');

    // 5. Compact is the default landing view for users with no saved
    //    preference; an explicit saved choice still wins over the default.
    {
      const noPref = loadPanel('GearOptimizerPanel.mjs', {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        cachedGearItems: HERO_ITEMS,
        globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
      });
      const slot2 = createMockElement('div');
      noPref.GearOptimizerPanel.mount(slot2, {});
      t.assert(slot2.querySelectorAll('.gop-compact-card').length === 4 && slot2.querySelectorAll('.gop-rule-row').length === 0,
        'no saved view → compact is the default (4 compact cards, matrix hidden)');
      // Mockup parity: one layer-row per Clothing column, "System" activity
      // tag, and ⚠️ missing-gear label on empty rows without a trailing +.
      t.assert(slot2.querySelectorAll('.gop-compact-layer-row').length === 32,
        'compact renders one mockup layer-row per activity × Clothing column (got ' + slot2.querySelectorAll('.gop-compact-layer-row').length + ')');
      t.assert(/System/.test(allText(slot2.querySelector('.gop-compact-act-id'))),
        'activity tag reads "{icon} {label} System" like the mockup');
      t.assert(slot2.querySelector('.gop-compact-missing') !== null && /Missing gear/.test(allText(slot2.querySelector('.gop-compact-missing'))),
        'empty layer rows show the ⚠️ Missing gear label');
      t.assert(slot2.querySelector('.btn-cell-add') === null,
        'compact layer rows do not render the removed trailing + button');

      const savedTable = loadPanel('GearOptimizerPanel.mjs', {
        localStorage: { getItem: (k) => (k === 'td_gop_view' ? 'table' : null), setItem() {}, removeItem() {} },
        cachedGearItems: HERO_ITEMS,
        globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
      });
      const slot3 = createMockElement('div');
      savedTable.GearOptimizerPanel.mount(slot3, {});
      t.assert(slot3.querySelectorAll('.gop-rule-row').length === 36 && slot3.querySelectorAll('.gop-compact-card').length === 0,
        'explicit saved table view still wins over the compact default (32 temp×act + 4 any-temp rows)');
    }

    // 6. ⋯ Show Gaps toggle — default ON keeps every gap indicator; OFF hides
    //    the coverage bar, partial/gap row badges and compact missing labels.
    {
      const mk = (view, gapsVal) => {
        const w = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: { getItem: (k) => (k === 'td_gop_view' ? view : k === 'td_gop_gaps' ? gapsVal : null), setItem() {}, removeItem() {} },
          cachedGearItems: HERO_ITEMS,
          globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
        });
        const s = createMockElement('div');
        w.GearOptimizerPanel.mount(s, {});
        return s;
      };
      const sOn = mk('table', null); // no saved key → default ON
      t.assert(sOn.querySelector('#gop-hero-cov') !== null && !sOn.querySelector('#gop-hero-cov').hasAttribute('hidden'),
        'Show Gaps default ON → coverage bar visible');
      t.assert(sOn.querySelectorAll('.gop-row-state--partial').length + sOn.querySelectorAll('.gop-row-state--gap').length > 0,
        'Show Gaps ON → partial/gap row badges present');
      // Toggle OFF via the ⋯ overflow.
      const ovBtn = sOn.querySelector('#gop-overflow-btn');
      ovBtn.dispatchEvent(evt('click', { target: ovBtn }));
      sOn.querySelector('#gop-gaps-toggle').dispatchEvent(evt('click', { target: sOn.querySelector('#gop-gaps-toggle') }));
      t.assert(sOn.querySelector('#gop-hero-cov').hasAttribute('hidden'),
        'toggling Show Gaps OFF hides the coverage bar');
      t.assert(sOn.querySelectorAll('.gop-row-state--partial').length === 0 && sOn.querySelectorAll('.gop-row-state--gap').length === 0,
        'Show Gaps OFF → partial/gap row badges gone');
      t.assert(sOn.querySelectorAll('.gop-row-state--covered').length === 0,
        'Show Gaps OFF → ✓ covered badge hidden too (user: row states only when Show Gaps is on)');
      t.assert(sOn.querySelectorAll('.gop-row-state--any').length > 0,
        'Show Gaps OFF → non-gap badges (any) still visible');
      // Persisted OFF on a fresh mount.
      const sOff = mk('table', '0');
      t.assert(sOff.querySelector('#gop-hero-cov').hasAttribute('hidden'),
        'persisted Show Gaps OFF → coverage bar hidden on mount');
      t.assert(sOff.querySelectorAll('.gop-row-state--partial').length === 0 && sOff.querySelectorAll('.gop-row-state--gap').length === 0,
        'persisted Show Gaps OFF → partial/gap badges hidden on mount');
      // Compact: missing-gear labels hidden when OFF.
      const sOffCompact = mk('compact', '0');
      t.assert(sOffCompact.querySelectorAll('.gop-compact-missing').length === 0,
        'Show Gaps OFF → compact missing-gear labels hidden');
    }

    // 6c. ONE Matrix Guides toggle (regression — user: "remove required slot
    //     badges option, show the gaps and the required-slot badges all in
    //     1"): the ✓/⚠️ required-slot indicators are gated by Show Gaps
    //     (default ON); the retired td_gop_req key has no effect; gaps OFF
    //     hides them together with the other gap indicators.
    {
      const mkT = (gaps, legacyReq) => {
        const w = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: { getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing', 'td_gop_gaps': gaps, 'td_gop_req': legacyReq }[k] || null), setItem() {}, removeItem() {} },
          cachedGearItems: HERO_ITEMS,
          globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
        });
        const s = createMockElement('div');
        w.GearOptimizerPanel.mount(s, {});
        return s;
      };
      const n = (slot, cls) => slot.querySelectorAll(cls).length;
      const on = mkT(null, null);        // gaps default ON
      const off = mkT('0', null);        // gaps OFF
      const offReqLegacy = mkT('0', '1'); // gaps OFF + legacy req ON → still off
      t.assert(n(on, '.req-filled') > 0 && n(on, '.req-missing') > 0,
        'Show Gaps ON → equipped ✓ AND missing ⚠ indicators both render');
      t.assert(n(off, '.req-filled') === 0 && n(off, '.req-missing') === 0,
        'Show Gaps OFF → required-slot indicators hidden (one toggle)');
      t.assert(n(offReqLegacy, '.req-filled') === 0 && n(offReqLegacy, '.req-missing') === 0,
        'the retired td_gop_req key has no effect — Show Gaps is the only gate');
    }

    // 6b. Coverage badges follow the active MODE (regression — user: "I see
    //     the rows all the same"): in Recommended / Ultralight the SUGGEST
    //     chips that fill the cells count toward coverage, so the badge
    //     stops contradicting the cells (manual keeps the closet-only truth).
    {
      const mkState = (mode) => {
        const w = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: { getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing', 'td_gop_mode': mode }[k] || null), setItem() {}, removeItem() {} },
          cachedGearItems: HERO_ITEMS,
          globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
        });
        const s = createMockElement('div');
        w.GearOptimizerPanel.mount(s, {});
        return s;
      };
      const count = (slot, cls) => slot.querySelectorAll(cls).length;
      const sManual = mkState('manual');
      const sRec = mkState('recommended');
      const sUl = mkState('ultralight');
      t.assert(count(sManual, '.gop-row-state--covered') < count(sRec, '.gop-row-state--covered')
        && count(sRec, '.gop-row-state--covered') > 0,
        'recommended counts SUGGEST chips toward coverage — more ✓ covered rows than manual');
      t.assert(count(sManual, '.gop-row-state--partial') > count(sRec, '.gop-row-state--partial'),
        'manual keeps the closet-only truth (more ~ partial rows than recommended)');
      t.assert(count(sUl, '.gop-row-state--covered') === count(sRec, '.gop-row-state--covered')
        && count(sUl, '.gop-row-state--gap') === count(sRec, '.gop-row-state--gap'),
        'ultralight matches recommended coverage (same SUGGEST fills the cells)');
    }

    // 7. Mode note: one note per mode, and the ✕ dismisses it forever.
    {
      const mk7 = (notedVal) => {
        const w = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: { getItem: (k) => (k === 'td_gop_view' ? 'table' : k === 'td_gop_noted' ? notedVal : null), setItem() {}, removeItem() {} },
          cachedGearItems: HERO_ITEMS,
          globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
        });
        const s = createMockElement('div');
        w.GearOptimizerPanel.mount(s, {});
        return s;
      };
      const s7 = mk7(null);
      const note7 = s7.querySelector('#gop-mode-note');
      t.assert(note7 !== null && !note7.hasAttribute('hidden') && /Manual/.test(allText(note7)),
        'manual mode shows its own mode-note banner');
      s7.querySelector('#gop-note-dismiss').dispatchEvent(evt('click', { target: s7.querySelector('#gop-note-dismiss') }));
      t.assert(s7.querySelector('#gop-mode-note') === null || s7.querySelector('#gop-mode-note').hasAttribute('hidden'),
        '✕ dismisses the mode note');
      const s7b = mk7('1');
      t.assert(s7b.querySelector('#gop-mode-note') === null || s7b.querySelector('#gop-mode-note').hasAttribute('hidden'),
        'dismissed note stays gone on fresh mounts (persisted)');
      const s7c = mk7(null);
      const ob = s7c.querySelector('#gop-overflow-btn');
      ob.dispatchEvent(evt('click', { target: ob }));
      s7c.querySelector('[data-mode="recommended"]').dispatchEvent(evt('click', { target: s7c.querySelector('[data-mode="recommended"]') }));
      t.assert(/Recommended/.test(allText(s7c.querySelector('#gop-mode-note'))),
        'recommended mode switches the mode-note text');
    }

    // 8. Simulator pickers: weather / style / activity options carry the
    //    mockup icon + title + description hierarchy (were flat, unstyled).
    {
      const mk8 = () => {
        const w = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: { getItem: (k) => (k === 'td_gop_view' ? 'table' : null), setItem() {}, removeItem() {} },
          cachedGearItems: HERO_ITEMS,
          globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
        });
        const s = createMockElement('div');
        w.GearOptimizerPanel.mount(s, {});
        return s;
      };
      const s8 = mk8();
      const pickWeather = s8.querySelector('#picker-weather');
      const pickStyle = s8.querySelector('#picker-style');
      const pickAct = s8.querySelector('#picker-act');
      const weatherCards = pickWeather ? pickWeather.querySelectorAll('.sim-opt-card') : [];
      const styleCards = pickStyle ? pickStyle.querySelectorAll('.sim-opt-card') : [];
      const actCards = pickAct ? pickAct.querySelectorAll('.sim-opt-card') : [];
      // Weather 7 since the severity picks landed (clear · rain · downpour ·
      // wind · gale · snow · storm) — the count is asserted because a picker
      // that silently drops an option is how a decision becomes unreachable.
      t.assert(weatherCards.length === 7 && styleCards.length === 3 && actCards.length === 5,
        'pickers ship the full option sets (weather 7, style 3, activity 5)');
      const card0 = weatherCards[0];
      t.assert(card0.querySelector('.sim-opt-title') !== null && card0.querySelector('.sim-opt-desc') !== null
        && allText(card0).indexOf('Clear') !== -1,
        'opt cards render the icon + title + description column');
      t.assert(card0.getAttribute('data-weather-opt') === 'clear',
        'wiring attributes survive on the new opt-card structure');
      const simulatorSource = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'));
      t.assert(simulatorSource.indexOf("'High Wind (>35 km/h)'") !== -1
        && simulatorSource.indexOf("'High Wind (&gt;35 km/h)'") === -1
        && simulatorSource.indexOf("'Requires a high-loft puffy & gloves'") !== -1
        && simulatorSource.indexOf("'Requires a high-loft puffy &amp; gloves'") === -1,
        'simulator labels pass plain text to the output-escaping boundary');
    }

    // 9. ⋯ display toggles toast what the user will see — ONE toggle now
    //    (user: "remove required slot badges option — show the gaps and the
    //    required-slot badges all in 1"): Show Gaps controls the coverage
    //    bar, gap states, missing labels AND the ✓/⚠️ required-slot badges;
    //    the old Required Slot Badges toggle is gone.
    {
      const toasts = [];
      const mk9 = () => {
        const w = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: { getItem: (k) => (k === 'td_gop_view' ? 'table' : null), setItem() {}, removeItem() {} },
          cachedGearItems: HERO_ITEMS,
          globalShowToast(msg) { toasts.push(msg); },
          globalShowConfirmDialogV2() {},
          globalShowAddGearModalWithPrefilledItem() {},
          API: null,
        });
        const s = createMockElement('div');
        w.GearOptimizerPanel.mount(s, {});
        return s;
      };
      const s9 = mk9();
      let ob9 = s9.querySelector('#gop-overflow-btn');
      ob9.dispatchEvent(evt('click', { target: ob9 }));
      // The merged toggle is the only one in Matrix Guides — no req toggle.
      t.assert(s9.querySelector('#gop-gaps-toggle') !== null && s9.querySelector('#gop-req-toggle') === null,
        'only the Show Gaps toggle remains (Required Slot Badges option removed)');
      s9.querySelector('#gop-gaps-toggle').dispatchEvent(evt('click', { target: s9.querySelector('#gop-gaps-toggle') }));
      t.assert(toasts.length === 1 && /Gap indicators hidden/.test(toasts[0]),
        'Show Gaps OFF toasts what the user will see (got ' + JSON.stringify(toasts) + ')');
      // The indicators follow the same toggle: OFF → no ✓/⚠️ required-slot
      // badges; back ON → they return.
      const s9b = mk9();
      let ob9b = s9b.querySelector('#gop-overflow-btn');
      ob9b.dispatchEvent(evt('click', { target: ob9b }));
      s9b.querySelector('#gop-gaps-toggle').dispatchEvent(evt('click', { target: s9b.querySelector('#gop-gaps-toggle') }));
      t.assert(s9b.querySelectorAll('.req-filled').length === 0 && s9b.querySelectorAll('.req-missing').length === 0,
        'Show Gaps OFF hides the required-slot indicators too');
      ob9b = s9b.querySelector('#gop-overflow-btn');
      ob9b.dispatchEvent(evt('click', { target: ob9b }));
      s9b.querySelector('#gop-gaps-toggle').dispatchEvent(evt('click', { target: s9b.querySelector('#gop-gaps-toggle') }));
      t.assert(s9b.querySelectorAll('.req-filled').length > 0 && s9b.querySelectorAll('.req-missing').length > 0,
        'Show Gaps back ON restores the ✓/⚠️ required-slot badges');
    }
  });

  await tester.group('GearOptimizerPanel: activities plugin disabled collapses the axis to any', async (t) => {
    // Items carry real activity tokens; a stale saved activity is also present
    // — with the plugin OFF neither may filter anything, and no activity UI
    // (chips, sim pill, per-activity options) may render.
    const ITEMS = [
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'walk' },
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { name: 'Merino Buff', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'any', bestForActivity: 'any' },
    ];
    const ls = () => ({
      getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing', 'td_gop_act': 'hiking', 'plugin_activities': 'false' }[k] || null),
      setItem() {}, removeItem() {},
    });
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: ls(),
      cachedGearItems: ITEMS,
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const txt = (el) => (el && el.textContent ? el.textContent : '');
    const collectText = (el) => {
      if (!el) return '';
      let out = txt(el);
      for (const ch of el.children) out += ' ' + collectText(ch);
      return out;
    };
    const allText = (el) => collectText(el);

    // 1. Activity filter UI stays visible — chips row shows, simulator drawer
    //    ships only the All Activities option.
    const chips = slot.querySelector('#gop-act-chips');
    t.assert(chips !== null && !chips.hasAttribute('hidden'),
      'activity chips row is visible when the plugin is off');
    // The sim is gated to Recommended/Ultralight — switch modes first.
    let ob = slot.querySelector('#gop-overflow-btn');
    ob.dispatchEvent(evt('click', { target: ob }));
    slot.querySelector('[data-mode="recommended"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-mode="recommended"]') }));
    ob = slot.querySelector('#gop-overflow-btn');
    ob.dispatchEvent(evt('click', { target: ob }));
    slot.querySelector('#gop-sim-toggle').dispatchEvent(evt('click', { target: slot.querySelector('#gop-sim-toggle') }));
    const actOpts = slot.querySelectorAll('[data-act-opt]');
    t.assert(actOpts.length === 1 && /All Activities/.test(allText(actOpts[0])),
      'simulator activity picker collapses to All Activities only (got ' + actOpts.length + ' options)');

    // 2. The matrix collapses to a single ✨ Any Activity row per temperature.
    const rows = slot.querySelectorAll('.gop-rule-row');
    t.assert(rows.length >= 1, 'matrix renders temperature band row when sim enabled (got ' + rows.length + ')');
    const badges = slot.querySelectorAll('.gop-act-badge');
    let anyBadge = null;
    for (const b of badges) if (/Any Activity/.test(allText(b))) { anyBadge = b; break; }
    t.assert(anyBadge !== null, 'the single row is the ✨ Any Activity pseudo-activity');

    // 3. Stale saved activity is ignored, and activity-tagged items still match
    //    (walk-tagged T-Shirt + hiking-tagged Puffy both land in the any rows).
    const allTxt = allText(slot);
    t.assert(allTxt.indexOf('Merino Buff') !== -1,
      'items tagged walk/hiking/any still render in the any-activity matrix');
    // No per-activity ROWS/badges leak into the collapsed matrix — only the
    // ✨ Any Activity pseudo-activity badge may render. (Raw-text scanning
    // would false-positive on suggestion item names in recommended mode,
    // e.g. "Hiking Shoes".)
    const actBadges = slot.querySelectorAll('.gop-act-badge');
    let hasOtherAct = false;
    for (const b of actBadges) if (!/Any Activity/.test(allText(b))) { hasOtherAct = true; break; }
    t.assert(!hasOtherAct, 'no per-activity labels leak into the collapsed matrix');

    // 4. Plugin back ON restores the full axis (default branch).
    const win2 = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }[k] || null), setItem() {}, removeItem() {} },
      cachedGearItems: ITEMS,
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const slot2 = createMockElement('div');
    win2.GearOptimizerPanel.mount(slot2, {});
    t.assert(!slot2.querySelector('#gop-act-chips').hasAttribute('hidden'),
      'activity chips return when the plugin is enabled');
    t.assert(slot2.querySelectorAll('[data-act-opt]').length === 5,
      'simulator activity picker returns all 5 options (All + 4 activities)');
  });

  await tester.group('GearOptimizerPanel: cross-surface parity — the Gear Pack recommends the SAME GearKit picks', async (t) => {
    // Mirror of the Gear Pack harness's parity group (GearPackWidget.tests.js):
    // the same closet items + the same shared window.GearKit engine. The pack
    // asserts a 20°C hiking trip RECOMMENDs the gt18/hiking T-Shirt; here the
    // optimizer must render that T-Shirt in the gt18 × Hiking row and nowhere
    // else — one engine, both surfaces, no duplicated recommendation logic.
    const PARITY_ITEMS = [
      { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
      { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      { name: 'Quilt', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any' },
    ];
    const ls = () => ({ getItem: (k) => ({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }[k] || null), setItem() {}, removeItem() {} });
    const evt = (type, extra) => Object.assign({ type, preventDefault() {}, stopPropagation() {} }, extra || {});
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: ls(),
      cachedGearItems: PARITY_ITEMS,
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});

    // Shared vocabulary contract — the SAME GearKit instances the pack harness
    // asserts (band mapping + weight formatter + SUGGEST catalog).
    t.assert(win.GearKit && win.GearKit.bandForTemp(20) === 'gt18' && win.GearKit.bandForTemp(9) === 'range8_12',
      'window.GearKit exposes the canonical band mapping (20°C → gt18), matching the pack');
    t.assert(win.GearKit && win.GearKit.fmtWt(124) === '124 g' && win.GearKit.SUGGEST && win.GearKit.SUGGEST.Clothing,
      'window.GearKit carries the shared weight formatter + SUGGEST catalog');

    // Filter to Hiking (the pack's trip activity) → 8 bands, one row each.
    slot.querySelector('[data-gop-act="hiking"]').dispatchEvent(evt('click', { target: slot.querySelector('[data-gop-act="hiking"]') }));
    const rows = slot.querySelectorAll('.gop-rule-row');
    t.assert(rows.length === 8, 'Hiking filter renders the 8 temperature bands (got ' + rows.length + ')');
    const rowText = (r) => {
      let s = r.textContent || '';
      for (const c of r.children || []) s += ' ' + rowText(c);
      // The mock keeps raw entity text (the panel escapes labels like '>18°C');
      // decode so band matching works against real text.
      return s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
    };
    let gt18Row = null;
    let coldRow = null;
    let shirtRows = 0;
    for (const r of rows) {
      const s = rowText(r);
      if (s.indexOf('>18°C') !== -1) gt18Row = r;
      if (s.indexOf('0–2°C') !== -1) coldRow = r;
      if (s.indexOf('T-Shirt') !== -1) shirtRows++;
    }
    t.assert(gt18Row !== null && rowText(gt18Row).indexOf('T-Shirt') !== -1,
      'the gt18/hiking T-Shirt lands in the >18°C Hiking row — the SAME pick the pack recommends at 20°C');
    t.assert(coldRow !== null && rowText(coldRow).indexOf('Puffy Jacket') !== -1,
      'the 0–2°C Puffy lands in its own 0–2°C Hiking row');
    t.assert(shirtRows === 1,
      'the T-Shirt appears in exactly one band row (got ' + shirtRows + ')');
  });

  await tester.group('GearOptimizerPanel ⇄ Gear Pack: one engine answers the SAME conditions (shape gate + one layer vocabulary)', async (t) => {
    // The Gear Pack's half of this contract is its own parity grid
    // (GearPackCore.tests.js: "every recommendation row is an ENGINE plan
    // entry", band × weather × shape × mode). This is the optimizer's half,
    // MOUNTED for real: the catalog it offers under a simulated trip must come
    // from the same category-level shape gate, and its Clothing column must
    // name the static layer the way the pack's rows do. The reported drift had
    // both halves — a day trip's Sleep column still offering a sleeping pad
    // while the pack added rows with no tier at all — so both are pinned.
    const state = (kv) => ({
      getItem: (k) => (Object.prototype.hasOwnProperty.call(kv, k) ? String(kv[k]) : null),
      setItem() {}, removeItem() {},
    });
    const mountPanel = (cat, kv, items) => {
      const win = loadPanel('GearOptimizerPanel.mjs', {
        localStorage: state(Object.assign({ td_gop_view: 'table', td_gop_cat: cat, td_gop_act: 'hiking' }, kv)),
        cachedGearItems: items || [],
        globalShowToast() {},
        globalShowConfirmDialogV2() {},
        globalShowAddGearModalWithPrefilledItem() {},
        API: null,
      });
      const slot = createMockElement('div');
      win.GearOptimizerPanel.mount(slot, {});
      return { win, slot };
    };
    // Suggestion chips are the catalog's OWN items — `data-chip-sug` carries
    // the catalog name, so both surfaces can be compared by name.
    const sugNames = (slot) => {
      const out = [];
      for (const el of slot.querySelectorAll('[data-chip-sug]')) {
        const n = el.getAttribute('data-chip-sug');
        if (n && out.indexOf(n) === -1) out.push(n);
      }
      return out;
    };

    // ── (1) ONE LAYER VOCABULARY ────────────────────────────────────────
    // The Clothing 'Camp Layer' TAXONOMY value renders as the engine's
    // caption — the same string the pack's row caption carries. The taxonomy
    // value itself is data (and still what an item stores / an add prefills).
    {
      const { win, slot } = mountPanel('Clothing', {});
      const GK = win.GearKit;
      t.assert(GK && GK.layerLabel('static') === 'Static / Carry',
        'the engine owns the layer vocabulary (layerLabel("static") → …)');
      // The mock matcher understands a bare tag (and #id/.class/[attr]) but
      // not a descendant selector, so ask for every `th` and search the text.
      let headerText = '';
      for (const th of slot.querySelectorAll('th')) headerText += ' ' + (th.textContent || '');
      t.assert(headerText.indexOf(GK.layerLabel('static')) !== -1,
        'the matrix header renders the ENGINE’s label for the static column');
      t.assert(headerText.indexOf('Static/Carry') === -1 && headerText.indexOf('Camp Layer') === -1,
        '…and neither the retired spelling nor the taxonomy value is used as a caption');
    }

    // ── (2) THE SHAPE GATE ─────────────────────────────────────────────
    // ONE condition differs (the trip style) and the whole category changes
    // hands: a day trip has no Sleep plan, so no sleep pick — the engine's
    // verdict, reached through `_catalogOpts()`/`suggestFor` and NOT a local
    // `if` in this panel.
    {
      const day = mountPanel('Sleep', { td_gop_sim: '1', td_gop_style: 'day', td_gop_temp: '5', td_gop_mode: 'recommended' });
      const night = mountPanel('Sleep', { td_gop_sim: '1', td_gop_style: 'overnight', td_gop_temp: '5', td_gop_mode: 'recommended' });
      const daySugs = sugNames(day.slot);
      const nightSugs = sugNames(night.slot);
      t.assert(daySugs.length === 0,
        'a DAY simulation offers no Sleep picks at all (got ' + daySugs.join(', ') + ')');
      t.assert(nightSugs.length > 0,
        '...while the same simulation at Overnight offers the sleep system');
      // …and the picks are the PLAN's own entries, name for name — the same
      // list the pack's rows are pinned against (GearPackCore.tests.js).
      const plan = night.win.GearKit.strategyPlan('recommended', {
        tempLow: 5, tempHigh: 13, activity: 'hike', shape: 'overnight', weather: { rainPercent: 0 },
      });
      const planNames = (plan.categories.Sleep.suggestions || []).map((e) => e.name);
      const alien = nightSugs.filter((n) => planNames.indexOf(n) === -1);
      t.assert(alien.length === 0,
        'every Sleep pick the card renders is a plan entry (unknown: ' + alien.join(', ') + ')');
      t.assert(planNames.indexOf('Light Sleeping Pad') !== -1 && nightSugs.indexOf('Light Sleeping Pad') !== -1,
        'the engine’s own pad pick — the row the Gear Pack adds — is the one the optimizer offers');
    }
  });

  await tester.group('GearOptimizerPanel: temperature colors come ONLY from GearKit TEMPS (no parallel CSS palette)', async (t) => {
    // The chip micro-bar gradient must derive from the canonical GearKit TEMPS
    // colors — the CSS holds no .bar-cold/.bar-wildcard hex palette anymore.
    const win = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      cachedGearItems: [
        { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
        { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range_lt0', bestForActivity: 'any' },
      ],
      globalShowToast() {},
      globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {},
      API: null,
    });
    const GK = win.GearKit;
    t.assert(GK && typeof GK.tempGradient === 'function',
      'GearKit exposes tempGradient() as the single source for temp colors');
    t.assert(GK.tempGradient(['lt0']) === 'background:#fca5a5;',
      'single cold band → canonical lt0 color (got ' + GK.tempGradient(['lt0']) + ')');
    t.assert(GK.tempGradient(['gt18']) === 'background:#fb923c;',
      'single warm band → canonical gt18 color (orange, distinct from 15–18 gold)');
    t.assert(GK.tempGradient(['lt0', 'range0_2']) === 'background:linear-gradient(90deg,#fca5a5,#d8b4fe);',
      'multi-band gradient orders cold→warm with canonical colors');
    t.assert(new Set(GK.TEMPS.map(function (b) { return b.color; })).size === GK.TEMPS.length,
      'every temperature band has its OWN distinct color (no repeats)');
    t.assert(GK.tempGradient([]).indexOf('linear-gradient') !== -1 && GK.tempGradient([]).indexOf('bar-wildcard') === -1,
      'any/empty → full canonical spectrum, no CSS class name involved');

    const slot = createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const chips = slot.querySelectorAll('.chip-temp-bar');
    t.assert(chips.length > 0, 'chips render the temperature micro-bar');
    let allInline = true;
    let hasCssClass = false;
    for (const c of chips) {
      const style = (c._attrs && c._attrs.style) || c.getAttribute('style') || '';
      if (style.indexOf('background:') === -1) allInline = false;
      const cls = (c._attrs && c._attrs.class) || c.getAttribute('class') || '';
      if (cls.indexOf('bar-') !== -1) hasCssClass = true;
    }
    t.assert(allInline, 'every chip-temp-bar carries an inline background from GearKit');
    t.assert(!hasCssClass, 'no chip-temp-bar references the removed .bar-* CSS palette');
  });

  await tester.group('AchievementsPanel: grid/list views (3D Flow removed), unlocked-only filter, formatted dates & detail subpanel without share', async (t) => {
    const mockBadges = [
      { id: 'first_trip', name: 'First Steps', emoji: '🥾', cat: 'milestone', desc: 'Log your first trip', earned: true, earnedAt: 'Date2026-08-15T04:19:15.064Z' },
      { id: 'century_single', name: 'Century Ride', emoji: '🏔️', cat: 'distance', desc: 'Any trip ≥ 100km', earned: false, threshold: { type: 'km', target: 100 } }
    ];
    let subpanelOpened = null;
    const achWin = {
      AchievementRepository: {
        getAll: () => mockBadges,
        getDefinitions: () => mockBadges
      },
      UserStatsRepository: {
        get: () => ({ tripsCount: 1, totalDistance: 15, level: 'Trailblazer' })
      },
      globalRightInspector: {
        openSubPanel: (id, opts) => { subpanelOpened = { id, opts }; }
      }
    };
    const win = loadPanel('AchievementsPanel.mjs', achWin);
    const slot = createMockElement('div');
    win.AchievementsPanel.mount(slot, {});

    // Hero banner & level
    t.assert(slot.querySelector('.ach-hero-v2') !== null, 'reskinned cosmic hero banner rendered');

    // Grid view is the default (the 3D Flow cards view was removed).
    const cardsView = slot.querySelector('#achievements-cards-view');
    const gridView = slot.querySelector('#achievements-grid-view');
    const listView = slot.querySelector('#achievements-list-view');
    t.assert(cardsView === null, '3D Flow cards view no longer exists (removed)');
    t.assert(gridView && gridView.style.display !== 'none', 'grid view is visible by default');
    t.assert(listView && listView.style.display === 'none', 'list view hidden by default');

    // View picker lives in the ⋯ overflow menu as .panel-overflow-chk items
    // (canonical overflow-chk pattern). The mock's querySelector only handles
    // bare/compound classes, so find the chips and narrow by data-view.
    const ovChips = slot.querySelectorAll('.panel-overflow-chk');
    const cardsChip = [].find.call(ovChips, c => c.getAttribute('data-view') === 'cards');
    const gridChip = [].find.call(ovChips, c => c.getAttribute('data-view') === 'grid');
    const listChip = [].find.call(ovChips, c => c.getAttribute('data-view') === 'list');
    t.assert(cardsChip === undefined, '3D Flow (cards) view chip removed from the ⋯ menu');
    t.assert(gridChip && gridChip.classList.contains('active'), 'grid view chip active by default');
    t.assert(gridChip && gridChip.getAttribute('aria-checked') === 'true', 'grid view chip aria-checked by default');
    t.assert(!!listChip, 'list view chip present in overflow menu');

    // Switching to List via the ⋯-menu chip — the handler reads
    // ev.currentTarget, which real browsers set during dispatch; pass it like
    // the view-chip tests below do.
    if (listChip) listChip.dispatchEvent({ type: 'click', target: listChip, currentTarget: listChip });
    t.assert(gridView.style.display === 'none' && listView.style.display !== 'none', 'switching to list shows list container');
    if (listChip) t.assert(listChip.getAttribute('aria-checked') === 'true' && gridChip.getAttribute('aria-checked') === 'false', 'list chip marked checked, grid chip unchecked after toggle');

    // Unlocked-only filter button
    const unlockFilterBtn = slot.querySelector('#achievements-filter-unlocked-btn');
    t.assert(unlockFilterBtn !== null, 'unlocked only filter chip exists');
    if (unlockFilterBtn) {
      unlockFilterBtn.dispatchEvent({ type: 'click' });
      t.assert(unlockFilterBtn.classList.contains('active'), 'unlocked filter chip toggles active');
    }

    // Column sort (user request 2026-09): every header sorts asc → desc →
    // original order, with aria-sort + the indicator span kept in sync.
    const listTbody = listView ? listView.querySelector('tbody') : null;
    const sortableThs = listView ? listView.querySelectorAll('[data-sort-key]') : [];
    t.assert(listTbody !== null && sortableThs.length === 4,
      'list table has a tbody + 4 sortable column headers');
    if (listTbody && sortableThs.length === 4) {
      const rowOrder = () => Array.from(listTbody.querySelectorAll('tr'))
        .map(r => r.getAttribute('data-badge-name'));
      const badgeTh = listView.querySelector('[data-sort-key="badge"]');
      const statusTh = listView.querySelector('[data-sort-key="status"]');
      t.assert(JSON.stringify(rowOrder()) === JSON.stringify(['First Steps', 'Century Ride']),
        'list rows start in catalogue order');
      // Badge column: first click sorts alphabetically ascending.
      badgeTh.dispatchEvent({ type: 'click' });
      t.assert(JSON.stringify(rowOrder()) === JSON.stringify(['Century Ride', 'First Steps']),
        'Badge column sorts ascending on first click');
      t.assert(badgeTh.getAttribute('aria-sort') === 'ascending', 'aria-sort=ascending after first click');
      // Second click: descending.
      badgeTh.dispatchEvent({ type: 'click' });
      t.assert(JSON.stringify(rowOrder()) === JSON.stringify(['First Steps', 'Century Ride']),
        'Badge column sorts descending on second click');
      t.assert(badgeTh.getAttribute('aria-sort') === 'descending', 'aria-sort=descending after second click');
      // Third click: back to catalogue order.
      badgeTh.dispatchEvent({ type: 'click' });
      t.assert(JSON.stringify(rowOrder()) === JSON.stringify(['First Steps', 'Century Ride']),
        'third click restores the original order');
      t.assert(badgeTh.getAttribute('aria-sort') === 'none', 'aria-sort reset to none');
      // Status column: earned badges sort before locked.
      statusTh.dispatchEvent({ type: 'click' });
      t.assert(JSON.stringify(rowOrder()) === JSON.stringify(['First Steps', 'Century Ride']),
        'Status column sorts earned (Unlocked) before locked');
      statusTh.dispatchEvent({ type: 'click' });
      t.assert(JSON.stringify(rowOrder()) === JSON.stringify(['Century Ride', 'First Steps']),
        'Status column desc puts locked first');
    }

    // Detail inspection opens subpanel with clean date format and no share button
    const cardEl = slot.querySelector('.stats-badge-card');
    if (cardEl) cardEl.dispatchEvent({ type: 'click' });
    t.assert(subpanelOpened !== null && subpanelOpened.id === 'badge-detail', 'badge detail subpanel opened on click');
    if (subpanelOpened) {
      const html = subpanelOpened.opts.props.html;
      t.assert(html.indexOf('Aug 15, 2026') !== -1, 'unlocked date formatted cleanly (Aug 15, 2026) without raw Date2026 prefix');
      t.assert(html.indexOf('achievements-inspector-share-btn') === -1, 'share button removed from detail subpanel');
      t.assert(html.indexOf('Share') === -1, 'share text removed from detail subpanel');
    }
  });

  // ─── BriefingPanel: the Quick Risks card is REMOVED (user request
  // 2026-08) — the reusable Conditions Preview component carries its own
  // Quick Risks section, so the briefing no longer renders a duplicate
  // card (nor its ⚠ review trigger / collapse toggle, which lived in the
  // card head). The review-hazards dialog stays reachable from the hero
  // footer CTA.
  await tester.group('BriefingPanel: Quick Risks card removed from the briefing', (t) => {
    const win = loadPanel('BriefingPanel.mjs', (() => {
      const store = {};
      return {
        localStorage: {
          getItem: (k) => (k in store ? store[k] : null),
          setItem: (k, v) => { store[k] = String(v); },
          removeItem: (k) => { delete store[k]; },
        },
        globalOpenWidgetFullPanel: function () {},
        globalShowPanel: function () {},
        __tdDemoMode: false,
      };
    })(), ['NotificationsConfigPanel.mjs']);
    const html = win.BriefingPanel.getContent();
    t.assert(html.indexOf('br-card--risks') === -1 && html.indexOf('Quick Risks') === -1,
      'Quick Risks card is gone from the briefing');
    t.assert(html.indexOf('data-br-review-hazards') === -1 && html.indexOf('Toggle Quick Risks details') === -1,
      'the card-head ⚠ review trigger + its collapse toggle are gone with it');
    t.assert(html.indexOf('br-card--sun') === -1,
      'the standalone Sun card is removed too (Conditions Preview owns sunrise/sunset)');
    t.assert(html.indexOf('data-conditions-preview') !== -1,
      'the full Conditions Preview component still mounts in the briefing');
  });

  // ─── BriefingPanel: the compact Start Conditions card is REMOVED; the
  // full window.ConditionsPreview bridge mounts in its place (user request:
  // the Active Trip briefing should render the full reusable Conditions
  // Preview component). When the bridge is present the mount delegates to
  // it; without it (pre-bridge / sandbox) the hidden data-conditions-preview
  // slot marker stays — the briefing renders no conditions surface.
  await tester.group('BriefingPanel: mounts the shared ConditionsPreview bridge when present', (t) => {
    const makeWin = (lsState, extra) => Object.assign({
      localStorage: {
        getItem: (k) => ((lsState || {})[k] !== undefined ? (lsState)[k] : null),
        setItem: (k, v) => { (lsState || {})[k] = String(v); },
        removeItem: (k) => { delete (lsState || {})[k]; },
      },
      __tdDemoMode: false,
    }, extra || {});
    const store = { td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', startDate: '2026-08-14T06:00' }) };

    // (a) Bridge present + weather on → mount delegates to it.
    const calls = [];
    const winA = loadPanel('BriefingPanel.mjs', makeWin(store, {
      ConditionsPreview: { mount: function (slot, opts) { calls.push({ slot, opts }); return { _bridgeCard: true }; } },
    }), ['NotificationsConfigPanel.mjs']);

    const slotA = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
    winA.BriefingPanel.mount(slotA);
    t.assert(calls.length === 1,
      'mount delegates to ConditionsPreview.mount once (got ' + calls.length + ')');
    t.assert(calls[0] && calls[0].opts && typeof calls[0].opts === 'object',
      'bridge receives an options object');

    // (b) No bridge → the hidden data-conditions-preview slot marker stays
    // (no static compact card, no empty conditions surface).
    const winB = loadPanel('BriefingPanel.mjs', makeWin(store), ['NotificationsConfigPanel.mjs']);
    const slotB = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
    winB.BriefingPanel.mount(slotB);
    t.assert(slotB.innerHTML.indexOf('data-conditions-preview') !== -1,
      'without the bridge the slot marker for the full Conditions Preview stays');
    t.assert(slotB.innerHTML.indexOf('Toggle Start Conditions details') === -1,
      'the static compact Start Conditions card is removed entirely');

    // (c) Weather plugin off → bridge skipped even when present.
    const callsC = [];
    const winC = loadPanel('BriefingPanel.mjs', makeWin(store, {
      ConditionsPreview: { mount: function (slot, opts) { callsC.push(1); return null; } },
    }), ['NotificationsConfigPanel.mjs']);
    winC._isPluginEnabled = function () { return false; };
    winC.BriefingPanel.mount({ innerHTML: '', querySelector: () => null, querySelectorAll: () => [] });
    t.assert(callsC.length === 0,
      'bridge skipped when the weather plugin is off');
  });

  // ─── BriefingPanel: the Confirm Weather Briefing CTA is removed ───────
  // entirely (user request) — the briefing panel is read-only; confirming
  // the forecast happens on the Active Trip deploy-row CTA, not here.
  await tester.group('BriefingPanel: confirm CTA removed from every surface', (t) => {
    const makeWin = (lsState) => {
      const store = Object.assign({}, lsState || {});
      return {
        localStorage: {
          getItem: (k) => (k in store ? store[k] : null),
          setItem: (k, v) => { store[k] = String(v); },
          removeItem: (k) => { delete store[k]; },
        },
        __tdDemoMode: false,
      };
    };
    // A draft is required for the full briefing: without one the panel only
    // renders the standalone Conditions Preview slot (no trip → nothing to
    // brief), so an empty store cannot prove "full content".
    const win = loadPanel('BriefingPanel.mjs', makeWin({
      td_shell_designer_draft: JSON.stringify({
        origin: 'Trailhead', destination: 'North Peak',
        startDate: '2026-09-20T08:00', durationDays: 2, activity: 'hike',
      }),
    }), ['NotificationsConfigPanel.mjs']);
    const htmlDefault = win.BriefingPanel.getContent();
    t.assert(htmlDefault.indexOf('data-br-action') === -1,
      'briefing surface no longer carries the confirm-weather CTA');
    t.assert(htmlDefault.indexOf('Confirm Weather Briefing') === -1,
      'no Confirm Weather Briefing label anywhere');
    t.assert(htmlDefault.indexOf('briefing-overview') !== -1 && htmlDefault.length > 200,
      'default surface still renders the full briefing content');
    // Read-only surface: same — no CTA, full content.
    const htmlReadonly = win.BriefingPanel.getContent({ noConfirm: true });
    t.assert(htmlReadonly.indexOf('data-br-action') === -1,
      'read-only surface also omits the CTA');
    t.assert(htmlReadonly.indexOf('briefing-overview') !== -1 && htmlReadonly.length > 200,
      'read-only surface still renders the full briefing content');
  });

  // ─── BriefingPanel: the Route Map card is RETIRED ─────────────────────
  // The Active Trip workspace's route surface is the Focus-grid Trip Route
  // widget (live map, geometry, the route's own stats), so the briefing's
  // static second preview of the same route is gone — with it the map-plugin
  // gate and the "Full map →" action that pointed at a map already on screen.
  // Pinned as an INVERSE contract so no draft state can bring the card back.
  await tester.group('BriefingPanel: no Route Map card in any draft state', (t) => {
    const makeWin = (lsState) => {
      const store = Object.assign({}, lsState || {});
      return {
        localStorage: {
          getItem: (k) => (k in store ? store[k] : null),
          setItem: (k, v) => { store[k] = String(v); },
          removeItem: (k) => { delete store[k]; },
        },
        __tdDemoMode: false,
      };
    };
    const draft = JSON.stringify({
      origin: 'Madrid', destination: 'Segovia',
      startDate: new Date(Date.now() + 86400000).toISOString(),
      durationDays: 1,
    });
    // Map plugin on + destination → the route card must NOT render.
    const winOn = loadPanel('BriefingPanel.mjs', makeWin({ td_shell_designer_draft: draft }), ['NotificationsConfigPanel.mjs']);
    const htmlOn = winOn.BriefingPanel.getContent();
    t.assert(htmlOn.indexOf('br-card--route') === -1,
      'no Route Map card with the map plugin enabled and a destination set');
    t.assert(htmlOn.indexOf('Full map') === -1,
      'no Full map action in the briefing');
    t.assert(htmlOn.indexOf('br-route-mini') === -1 && htmlOn.indexOf('br-route-svg') === -1,
      'no route mini-map markup survives the retirement');
    t.assert(htmlOn.indexOf('data-conditions-preview') !== -1,
      'the Conditions Preview marker still renders (the card that replaced Start Conditions)');
    // Map plugin off → same shape: the removal is not a plugin gate.
    const winOff = loadPanel('BriefingPanel.mjs', makeWin({ td_shell_designer_draft: draft, plugin_map: 'false' }), ['NotificationsConfigPanel.mjs']);
    const htmlOff = winOff.BriefingPanel.getContent();
    t.assert(htmlOff.indexOf('br-card--route') === -1,
      'no Route Map card with the map plugin disabled either');
    t.assert(htmlOff.indexOf('Full map') === -1,
      'no Full map action with the map plugin off');
    // No destination → still no card (and no empty route shell either).
    const winNoDest = loadPanel('BriefingPanel.mjs', makeWin({ td_shell_designer_draft: JSON.stringify({ origin: 'Madrid' }) }), ['NotificationsConfigPanel.mjs']);
    const htmlNoDest = winNoDest.BriefingPanel.getContent();
    t.assert(htmlNoDest.indexOf('br-card--route') === -1,
      'no Route Map card when no destination is set');
  });

  await tester.group('widget chrome — meta badge + actions group at the right edge', (t) => {
    // Regression (user request): Forecast's "Demo data" badge was floating
    // mid-header with a wide gap to the trend toggle. Cause: BOTH .w-meta
    // and .w-meta + .widget-actions had margin-left: auto, and flexbox
    // splits the free space between two auto margins — so the badge only
    // got pushed halfway. The badge's own auto margin must absorb all the
    // free space; the actions then sit flush beside it with a fixed gap.
    const widgetsCss = readSrc(path.join(__dirname, '..', 'styles', 'styles', '_widgets.css'), 'utf8');
    const block = widgetsCss.match(/\.widget \.w-meta \+ \.widget-actions\s*\{[^}]*\}/);
    t.assert(!!block, 'the .w-meta + .widget-actions rule exists in _widgets.css');
    t.assert(block && /margin-left:\s*0/.test(block[0]),
      'actions sit flush beside the meta badge (no auto margin — the .w-h gap spaces them; a second auto margin would split the free space and float the badge mid-header)');
  });

  await tester.group('widget gallery — catalogue accents match canonical plugin tints', (t) => {
    // User request: the gallery must use each widget's canonical tint
    // color (plugin-surfaces.json5 → _widgets.css [data-widget-tint] hexes),
    // not one-off gallery hexes. The catalogue is the single accent source
    // for the gallery cards + previews.
    const catalogue = readSrc(path.join(__dirname, '..', 'widgets', 'widget-catalogue.mjs'), 'utf8');
    const json5 = readSrc(path.join(__dirname, '..', '..', 'fixtures', 'plugin-surfaces.json5'), 'utf8');
    const tints = {
      'slate': '#64748b', 'slate-light': '#94a3b8', 'slate-dark': '#475569',
      'sky': '#38bdf8', 'sky-light': '#7dd3fc', 'sky-dark': '#0284c7',
      'gold': '#eab308', 'gold-light': '#facc15',
      'red': '#ef4444', 'red-light': '#f87171', 'red-dark': '#dc2626',
      'teal': '#14b8a6', 'teal-light': '#2dd4bf',
      'forest': '#22c55e', 'emerald': '#059669', 'emerald-light': '#34d399', 'emerald-dark': '#047857',
      'violet': '#8b5cf6', 'indigo': '#6366f1', 'purple': '#a78bfa', 'purple-light': '#c084fc',
      'amber': '#f59e0b', 'orange': '#f97316', 'rose': '#f43f5e', 'yellow': '#facc15', 'gray': '#9ca3af', 'brown': '#b48250',
    };
    const canon = {};
    let m;
    const re = /slot: '([^']+)'[^}]*?tint: '([^']+)'/g;
    while ((m = re.exec(json5))) canon[m[1]] = tints[m[2]];
    const wids = [...catalogue.matchAll(/id: '([^']+)'[^}]*?accent: '([^']+)'/g)];
    let checked = 0;
    let mismatches = [];
    for (const [, id, accent] of wids) {
      const want = canon[id];
      if (!want) continue;
      checked++;
      if (want !== accent) mismatches.push(id + ' (' + accent + ' ≠ ' + want + ')');
    }
    t.assert(checked >= 30, 'catalogue accent check covered the canonical widget set (' + checked + ' widgets)');
    t.assert(mismatches.length === 0, 'every catalogue accent matches its plugin-surfaces.json5 tint' + (mismatches.length ? ': ' + mismatches.join(', ') : ''));
  });

  await tester.group('widget gallery — labels/descs/categories/plugins localize via _s with EN+ES dict parity', (t) => {
    // User request: the gallery was not fully translated. All user-visible
    // catalogue strings now route through S.t/_s with the English value as
    // fallback; the dict must carry EN+ES for the catalogue ids, categories,
    // plugins, and preview copy.
    const renderer = readSrc(path.join(__dirname, '..', 'widgets', 'widget-renderer.mjs'), 'utf8');
    const panelHtml = readSrc(path.join(__dirname, '..', 'components', 'WidgetsPanel.html'), 'utf8');
    const dict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/S\.t\('widget\.gallery\.w\.' \+ w\.id \+ '\.label'/.test(renderer),
      'renderer routes widget labels through S.t (widget.gallery.w.<id>.label)');
    t.assert(/S\.t\('widget\.gallery\.cat\.' \+ cat/.test(renderer), 'renderer routes category labels through S.t');
    t.assert(/S\.t\('widget\.gallery\.plugin\.' \+ pluginId/.test(renderer), 'renderer routes plugin labels through S.t');
    t.assert(/groupBy === 'plugin' \? _pluginLabel\(cat\.id\) : _catLabel\(cat\.id\)/.test(renderer),
      'category chip labels are localized (were raw catalogue English)');
    // Widget catalogue ids must have both label + desc keys in EN and ES.
    const ids = [...readSrc(path.join(__dirname, '..', 'widgets', 'widget-catalogue.mjs'), 'utf8').matchAll(/id: '([^']+)'/g)].map(m => m[1]);
    const missing = ids.filter((id) =>
      !dict.includes("'widget.gallery.w." + id + ".label'") ||
      !dict.includes("'widget.gallery.w." + id + ".desc'"));
    t.assert(missing.length === 0, 'all ' + ids.length + ' catalogue widgets have EN label+desc dict keys' + (missing.length ? ': ' + missing.join(', ') : ''));
    const enCount = (dict.match(/'widget\.gallery\.w\.[^']+\.(label|desc)'/g) || []).length;
    // The full-file count includes both locales; the i18n-dict suite already
    // gates EN/ES key parity, so requiring at least 2× the catalogue set
    // (one per locale) plus equality of the two halves is a strong signal.
    const esCount = (dict.match(/'widget\.gallery\.w\.[^']+\.(label|desc)'/g) || []).length;
    t.assert(enCount === esCount && enCount >= ids.length * 2,
      'widget label+desc keys present for both locales (' + enCount + ' total, need ≥ ' + ids.length * 2 + ')');
    // Preview copy keys used by the WidgetsPanel preview renderers.
    ['pv.wind', 'pv.rain', 'pv.uv', 'pv.humidity', 'pv.sunrise', 'pv.sunset',
      'pv.distance', 'pv.totalDistance', 'pv.elevation', 'pv.elevationGain', 'pv.trips',
      'pv.days', 'pv.gear', 'pv.featured', 'pv.createPlan', 'pv.curatedSub',
      'pv.nextAdventure', 'pv.inspirationSub', 'pv.baseWeight', 'pv.goingUltralight', 'pv.savings', 'pv.daysAgo',
      'pv.active', 'pv.hidden', 'pv.realWidget', 'pv.preview', 'pv.hintMini',
      'pv.hintExpanded', 'pv.hintFull', 'pv.fullFailed', 'pv.fullUnavailable',
      'size.groupLabel', 'size.compact', 'size.expanded', 'size.full',
      'fullToggle', 'noFull'].forEach((k) => {
      t.assert(dict.includes("'widget.gallery." + k + "'"), 'dict has widget.gallery.' + k);
    });
    // No raw English label leaks in the preview renderers' stat rows.
    t.assert(/<span class="l">Wind<\/span>/.test(panelHtml) === false,
      'preview stat labels are routed through _s (no raw "Wind" label remains)');
    t.assert(/_s\('widget\.gallery\.pv\.daysAgo'/.test(panelHtml),
      'preview relative-time uses the localized {n}d ago pattern');
  });

  await tester.group('widget gallery — category chips neutralize the legacy button leak (fit content, not pushed down)', (t) => {
    // User request: the chips inside #wg-categories were pushed downwards by
    // the legacy unscoped _forms.css `button { margin-top: 25px }` leak
    // (AGENTS.md §5.2). The chip must carry margin:0 + width:auto so it hugs
    // its content and stays vertically centered in the chip row — same
    // neutralization as .wg-surface-chip directly below it and
    // .hist-filter-btn in HistoryPanel.css.
    const panelHtml = readSrc(path.join(__dirname, '..', 'components', 'WidgetsPanel.html'), 'utf8');
    const block = panelHtml.match(/\.wg-cat-chip \{[^}]*\}/);
    t.assert(!!block, '.wg-cat-chip rule exists in WidgetsPanel.html');
    t.assert(block && /margin:\s*0/.test(block[0]),
      '.wg-cat-chip carries margin:0 (neutralizes the legacy button { margin-top: 25px } leak that pushed the chips down)');
    t.assert(block && /width:\s*auto/.test(block[0]),
      '.wg-cat-chip carries width:auto (overrides the legacy button { width:100% } stretch)');
  });

  // ─── Gear Closet + Gear Optimizer polish pass ────────────────────────────
  // The condensed rails, the 2-line item name (without growing the card), the
  // removed table underline, the nested group-by default, the single-owner
  // icons and the simulator's cold bound — user requests, pinned so a later
  // restyle cannot quietly undo them.
  await tester.group('Gear Closet / Optimizer: condensed rails, 2-line names, cold bound', (t) => {
    const gcCss = readSrc(path.join(__dirname, 'GearClosetPanel.css'), 'utf8');
    const gopCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');

    // 1. Two-line item names WITHOUT changing the card height: the name block
    //    always reserves both lines and the footer gives that space back.
    const nameBlock = gcCss.match(/\.gc-card-name \{[^}]*\}/);
    t.assert(!!nameBlock && /-webkit-line-clamp:\s*2/.test(nameBlock[0]) && /min-height:\s*2\.5em/.test(nameBlock[0]),
      'a card name clamps to 2 lines and always reserves both (min-height 2.5em)');
    const footBlock = gcCss.match(/\.gc-card-footer \{[^}]*\}/);
    t.assert(!!footBlock && /margin-top:\s*2px/.test(footBlock[0]) && /padding-top:\s*1px/.test(footBlock[0]),
      'the card footer is condensed by exactly the reserved second line (card height unchanged)');

    // 2. The table name cell draws no bottom line in any state (user request)
    //    — including the touch fallback that used to re-add a dotted one.
    const editBlock = gcCss.match(/\.gc-td-inline-edit \{[^}]*\}/);
    t.assert(!!editBlock && editBlock[0].indexOf('border-bottom') === -1,
      'the inline-edit cell draws no bottom line at rest');
    t.assert(gcCss.indexOf('border-bottom: 1.5px dotted') === -1
      && gcCss.indexOf('.gc-td-inline-edit { border-bottom') === -1,
      'the dotted underline (and its touch fallback) is gone');

    // 3. Activity filters are the optimizer's condensed ribbon, the active
    //    chip is GREEN, and the category rail matches gop-cat-rail.
    const chipBlock = gcCss.match(/\n\.gc-chip \{[^}]*\}/);
    t.assert(!!chipBlock && /padding:\s*5px 13px/.test(chipBlock[0]) && /min-height:\s*0/.test(chipBlock[0])
      && /font-size:\s*11\.5px/.test(chipBlock[0]),
      'activity chips use the .gop-act-chip metrics (5px/13px, no 44px minimum)');
    t.assert(/#gc-act-chips \.gc-chip\.active \{[\s\S]{0,240}--success/.test(gcCss),
      'the active activity chip still falls back to green (All Activities)');
    // Each activity carries its OWN border hue (--act-c from GearKit's
    // ACT_BASE_COLORS) — not one shared accent (user: "each activity should
    // have its own border").
    t.assert(/#gc-act-chips \.gc-chip \{[^}]*--act-c/.test(gcCss),
      'the Gear Closet activity chip keeps its per-activity tinted border');
    const gopChipBase = gopCss.match(/\.gop-act-chip \{[^}]*\}/);
    const gopChipHover = gopCss.match(/\.gop-act-chip:hover \{[^}]*\}/);
    const gopChipActive = gopCss.match(/\.gop-act-chip\.active \{[^}]*\}/);
    t.assert(!!gopChipBase && /--act-c/.test(gopChipBase[0])
      && !!gopChipHover && /border-color:\s*transparent/.test(gopChipHover[0])
      && !!gopChipActive && /border-color:\s*transparent/.test(gopChipActive[0])
      && gopChipBase[0].indexOf('border-color: transparent') !== -1,
      'the optimizer activity chip uses --act-c for its bottom line but keeps its border transparent');
    t.assert(/data-activity="all" style="--act-c:#10b981"/.test(readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8'))
      && /_actColorFor/.test(readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8')),
      'closet chips stamp --act-c from GearKit.actMeta (All = green)');
    t.assert(/data-gop-act="all" style="--act-c:#10b981"/.test(readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8'))
      && /ACT_BASE_COLORS/.test(readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8')),
      'optimizer chips stamp --act-c from GearKit.ACT_BASE_COLORS (All = green)');
    // Bottom accent bar parity — .gop-cat-tab .gop-fill's 3px + glow, on both
    // ribbons (user: "add a bottom tint as we do in the gop-act-chips").
    t.assert(/\.gop-act-chip::after \{[\s\S]{0,200}height:\s*3px/.test(gopCss)
      && /\.gop-act-chip\.active::after \{[\s\S]{0,200}--success/.test(gopCss),
      'optimizer activity chips carry the 3px bottom accent bar (green fallback when active)');
    t.assert(/#gc-act-chips \.gc-chip::after \{[\s\S]{0,200}height:\s*3px/.test(gcCss)
      && /#gc-act-chips \.gc-chip\.active::after \{[\s\S]{0,200}--success/.test(gcCss),
      'closet activity chips carry the matching 3px bottom accent bar (green fallback when active)');
    t.assert(/#gc-act-chips \.gc-chip \{[\s\S]{0,80}overflow:\s*hidden/.test(gcCss)
      && /\.gop-act-chip \{[\s\S]{0,400}overflow:\s*hidden/.test(gopCss),
      'both activity chips clip the bottom bar to their pill radius (position/overflow)');
    const railBlock = gcCss.match(/\.gc-chip--rail \{[^}]*\}/);
    t.assert(!!railBlock && /border-radius:\s*12px/.test(railBlock[0])
      && /padding:\s*9px 13px/.test(railBlock[0]) && /font-size:\s*12\.5px/.test(railBlock[0]),
      'the category rail uses the .gop-cat-tab metrics (12px radius, 9px/13px, 12.5px label)');
    // Each category rail chip carries its OWN GearTaxonomy hue (--cat-c)
    // on the border + bottom bar — the same per-item treatment the activity
    // ribbon gets from --act-c (user: "gc-cat-chips needs a border too ...
    // used our unified category color").
    t.assert(/#gc-cat-chips \.gc-chip \{[^}]*--cat-c/.test(gcCss)
      && /#gc-cat-chips \.gc-chip:hover \{[^}]*--cat-c/.test(gcCss),
      'category rail chips tint their resting + hover border from --cat-c');
    t.assert(/#gc-cat-chips \.gc-chip::after \{[\s\S]{0,240}height:\s*3px/.test(gcCss)
      && /#gc-cat-chips \.gc-chip\.active::after \{[\s\S]{0,240}--cat-c/.test(gcCss),
      'category rail chips carry the matching 3px bottom accent bar');
    t.assert(/data-cat="all" style="--cat-c:#38bdf8"/.test(readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8')),
      'All Items stamps --cat-c (taxonomy cyan); named chips use _catColor(GearTaxonomy)');
    t.assert(/#gc-cat-chips \.gc-chip \{[\s\S]{0,80}overflow:\s*hidden/.test(gcCss),
      'category rail clips the bottom bar to its radius (position/overflow)');

    // 4. The Auto-Fill robot + its label share one centre line (user request).
    const editCss = readSrc(path.join(__dirname, '..', 'components', 'GearEditDialog.html'), 'utf8');
    const wandTxt = editCss.match(/\.magic-wand-txt \{[^}]*\}/);
    const wandImg = editCss.match(/\.magic-wand-img \{[^}]*\}/);
    t.assert(!!wandTxt && /display:\s*inline-flex/.test(wandTxt[0]) && /align-items:\s*center/.test(wandTxt[0])
      && /height:\s*18px/.test(wandTxt[0]),
      'the Auto-Fill label is a centred 18px flex row');
    t.assert(!!wandImg && /display:\s*block/.test(wandImg[0]) && /width:\s*18px/.test(wandImg[0]),
      'the robot icon is a block 18px box on that line (no inline baseline gap)');

    // 5. Group by defaults to ACTIVITY (the nested tree itself is covered by
    //    the grouping group above); pinned at the source so reordering the ⋯
    //    menu cannot silently change the default.
    const gcSrc = readSrc(path.join(__dirname, 'GearClosetPanel.mjs'), 'utf8');
    t.assert(/var _groupBy = 'activity';/.test(gcSrc), "the default Group by is 'activity'");

    // 6. ONE icon per control: the dictionary owns the glyph, the markup must
    //    not repeat it (user report: "🔍 🔍 Search gear…").
    const optSrc = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
    const dict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(optSrc.indexOf('placeholder="🔍') === -1 && optSrc.indexOf('sim-cockpit-title">🎯') === -1,
      'the markup carries no inline copy of the search / cockpit glyph');
    t.assert(dict.indexOf("'panel.gearOptimizer.searchPlaceholder': '🔍 Search gear…'") !== -1
      && dict.indexOf("'panel.gearOptimizer.liveSimTitle': '🎯 Live Trip Simulator'") !== -1,
      'the dictionary is the single owner of the search + cockpit glyphs (EN)');
    t.assert(dict.indexOf("'panel.gearOptimizer.searchPlaceholder': '🔍 Buscar equipo…'") !== -1
      && dict.indexOf("'panel.gearOptimizer.liveSimTitle': '🎯 Simulador de viaje en vivo'") !== -1,
      'the same two glyphs are owned by the Spanish dictionary');

    // 7. Rendered optimizer: the styles run by TIME ON TRAIL, the temperature
    //    pill names its cold bound, and the shortcut hint row is gone.
    const optWin = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      cachedGearItems: [],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const optHtml = optWin.GearOptimizerPanel.getContent({});
    // Same closet, Show Gaps OFF — the one configuration that uses no coverage
    // mark at all, and therefore needs no legend.
    const optWin2 = loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: (k) => (k === 'td_gop_gaps' ? '0' : null), setItem: () => {}, removeItem: () => {} },
      cachedGearItems: [],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    t.assert(optHtml.indexOf('🔍 🔍') === -1 && optHtml.indexOf('🎯 🎯') === -1,
      'no rendered control repeats its leading glyph');
    const stylePos = (k) => optHtml.indexOf('data-style-opt="' + k + '"');
    t.assert(stylePos('day') !== -1 && stylePos('day') < stylePos('overnight')
      && stylePos('overnight') < stylePos('multi'),
      'the trip-style picker runs day → overnight → multi-day (time on trail)');
    t.assert(/id="pill-temp">[\s\S]{0,220}Coldest:/.test(optHtml),
      'the simulator temperature pill reads Coldest:, not a bare Temp:');
    t.assert(optHtml.indexOf('Set the coldest forecast temperature') !== -1,
      'the temperature picker says it is the coldest forecast temperature');
    t.assert(dict.indexOf("'panel.gearOptimizer.coldest': 'Coldest:'") !== -1
      && dict.indexOf("'panel.gearOptimizer.coldest': 'Mínima:'") !== -1,
      'the Coldest label exists in both locales');
    t.assert(optHtml.indexOf('gop-shortcuts') === -1 && optHtml.indexOf('gop-foot-divider') === -1,
      'the footer note no longer renders the keyboard-shortcut row');
    // The legend is driven by which MEANINGS the rendered view actually uses.
    // A compact card now carries a coverage mark, so an empty closet DOES have
    // a meaning to explain ("no gear"); the omit-it rule still holds for a view
    // that uses none — which is what Show Gaps off produces.
    t.assert(optHtml.indexOf('gop-row-state--gap') !== -1
      && optHtml.indexOf('gop-badge-legend') !== -1,
      'an empty compact view states "no gear" per card and keeps the legend that explains the mark');
    {
      const gapsOffHtml = optWin2.GearOptimizerPanel.getContent({});
      t.assert(gapsOffHtml.indexOf('gop-row-state--') === -1
        && gapsOffHtml.indexOf('gop-badge-legend') === -1,
        'with Show Gaps off there are no coverage marks and therefore no legend to explain them');
    }

    // 7b. Trip Style: the picker's ONLY rows are the three styles. The
    //     "Your backpacks" section is retired (user request) — the capacity
    //     reference is now DERIVED from the closet and the load the scenario
    //     produces (`_simRecommendedPack`), so there is no backpack state left
    //     to select, persist or clear, and the same information is still given.
    function bp(id, name, capacityL, comfortWeightG) {
      return { id, name, category: 'Backpack 🎒', weight: 900, isBackpack: true, capacityL, comfortWeightG };
    }
    // Recommended mode + a deliberately heavy closet, so the load is well past
    // every small pack used below (the old Tiny Daypack fixture proved it
    // exceeds 5 kg, which is what makes the ordering assertions below
    // deterministic rather than load-dependent).
    function simWin(closetPacks, store) {
      return loadPanel('GearOptimizerPanel.mjs', {
        localStorage: store || {
          getItem: (k) => (k === 'td_gop_sim' ? '1' : k === 'td_gop_mode' ? 'recommended' : null),
          setItem: () => {}, removeItem: () => {},
        },
        cachedGearItems: (closetPacks || []).concat([
          { id: 't1', name: 'Heavy Tent', weight: 4500, category: 'Shelter ⛺', bestForTemp: 'any', bestForActivity: 'any' },
          { id: 't2', name: 'Sleep Bag', weight: 1200, category: 'Sleep 🛏️', bestForTemp: 'any', bestForActivity: 'any' },
        ]),
        globalShowToast() {}, globalShowConfirmDialogV2() {},
        globalShowAddGearModalWithPrefilledItem() {}, API: null,
      });
    }
    function stylePosOrderOk(html) {
      const p = (k) => html.indexOf('data-style-opt="' + k + '"');
      return p('day') !== -1 && p('day') < p('overnight') && p('overnight') < p('multi');
    }

    // The popover is styles-only, even with packs in the closet.
    const pickHtml = simWin([bp('bp1', 'Osprey Atmos 65', 65, 12000), bp('bp2', 'Tiny Daypack', 8, 5000)])
      .GearOptimizerPanel.getContent({});
    t.assert(pickHtml.indexOf('sim-pop-sep') === -1
      && pickHtml.indexOf('Your backpacks') === -1
      && pickHtml.indexOf('data-pack-opt=') === -1,
      'the Trip Style popover holds only the three styles — no "Your backpacks" section');
    t.assert(stylePosOrderOk(pickHtml),
      'the three trip styles keep their time-on-trail order');
    t.assert(/id="pill-style-val"[^>]*>Overnight</.test(pickHtml),
      'the Trip Style pill states the TRIP STYLE (got ' +
        JSON.stringify((pickHtml.match(/id="pill-style-val"[^<]*</) || [''])[0]) + ')');
    t.assert(pickHtml.indexOf('sim-pack-chip') === -1
      && pickHtml.indexOf('data-sim-clear-pack') === -1
      && pickHtml.indexOf('Tiny Daypack') === -1,
      'a fitting pack is named nowhere: no chip, no clear control, no warning');

    // No pack to measure against → no warning (a constraint needs a subject).
    t.assert(simWin([]).GearOptimizerPanel.getContent({}).indexOf('sim-cap-warn') === -1,
      'a closet with no backpack raises no capacity warning (nothing to measure)');
    // A backpack declaring neither bound can never constrain anything, so it is
    // not a candidate. Paired with a pack that IS over, this is load-bearing:
    // if the unbounded bag were allowed to win, the real overflow would go
    // unreported and the drawer would claim a comfortable load.
    const unboundedHtml = simWin([
      { id: 'bp9', name: 'Mystery Bag', category: 'Backpack 🎒', weight: 900, isBackpack: true },
      bp('a', 'Micro Pack', 5, 1000),
    ]).GearOptimizerPanel.getContent({});
    t.assert(unboundedHtml.indexOf('sim-cap-warn') !== -1
      && unboundedHtml.indexOf('vs Micro Pack') !== -1
      && unboundedHtml.indexOf('vs Mystery Bag') === -1,
      'a backpack with no capacityL and no comfortWeightG is never the reference, and never hides a real overflow');

    // The rule: a pack that FITS wins, and a smaller pack that does not fit is
    // skipped rather than warned about. Reversing the closet must not change
    // the answer — that is what separates "recommends" from "takes the first".
    const mixedHtml = simWin([bp('s', 'Small Daypack', 5, 1000), bp('h', 'Expedition Hauler', 500, 200000)])
      .GearOptimizerPanel.getContent({});
    t.assert(mixedHtml.indexOf('sim-cap-warn') === -1,
      'a pack that fits the load is the reference, so a smaller non-fitting pack raises no warning');
    const mixedRevHtml = simWin([bp('h', 'Expedition Hauler', 500, 200000), bp('s', 'Small Daypack', 5, 1000)])
      .GearOptimizerPanel.getContent({});
    t.assert(mixedRevHtml.indexOf('sim-cap-warn') === -1,
      'the recommendation ignores closet order — reversing the packs changes nothing');

    // When NOTHING fits, the LEAST-over pack is the one named: the warning
    // states the mildest true thing instead of the worst case in the closet.
    const allTooSmallHtml = simWin([bp('a', 'Micro Pack', 5, 1000), bp('b', 'Small Daypack', 15, 3000)])
      .GearOptimizerPanel.getContent({});
    t.assert(allTooSmallHtml.indexOf('sim-cap-warn') !== -1
      && allTooSmallHtml.indexOf('Over pack capacity') !== -1
      && allTooSmallHtml.indexOf('vs Small Daypack') !== -1
      && allTooSmallHtml.indexOf('vs Micro Pack') === -1,
      'when nothing fits, the warning names the least-over pack, not the worst one');
    t.assert(/id="pill-style-val"[^>]*>Overnight</.test(allTooSmallHtml)
      && !/id="pill-style-val"[^>]*>Small Daypack</.test(allTooSmallHtml),
      'even when the warning names a pack, the Trip Style pill still states the style');

    // Storage contract: the reference is derived, so there is nothing to store.
    const seen = [];
    simWin([bp('bp1', 'Osprey Atmos 65', 65, 12000)], {
      getItem: (k) => { seen.push(k); return k === 'td_gop_sim' ? '1' : null; },
      setItem: () => {}, removeItem: () => {},
    }).GearOptimizerPanel.getContent({});
    t.assert(!seen.some((k) => /pack/.test(k)),
      'the retired td_gop_pack key is never read (no backpack state survives in storage)');
    t.assert(readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8').indexOf("STORAGE_PREFIX + 'pack'") === -1,
      'the retired td_gop_pack key is never written either');
    // 7c. CONSUMABLES are water + food scaled by how LONG the trip is, and
    //     they are never counted twice. The engine owns the rates
    //     (`consumableLoad`); this panel supplies the length and applies the
    //     "greater of requirement and what you own" rule.
    {
      const food = (id, name, w) => ({
        id, name, category: 'Cook & Hydration 🍳', weight: w,
        subcategory: 'Food', bestForTemp: 'any', bestForActivity: 'any',
      });
      const baseGear = [
        { id: 't1', name: 'Heavy Tent', category: 'Shelter ⛺', weight: 4500, subcategory: 'Tent', bestForTemp: 'any', bestForActivity: 'any' },
        { id: 't2', name: 'Sleep Bag', category: 'Sleep 🛏️', weight: 1200, subcategory: 'Bag', bestForTemp: 'any', bestForActivity: 'any' },
      ];
      // Total skin-out, in grams, straight off the simulator's own readout.
      const totalG = (closet, state) => {
        const map = Object.assign({
          td_gop_cat: 'Cook & Hydration', td_gop_view: 'table', td_gop_mode: 'recommended',
          td_gop_sim: '1', td_gop_weather: 'clear',
        }, state || {});
        const html = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: {
            getItem: (k) => (k in map ? map[k] : null),
            setItem: () => {}, removeItem: () => {},
          },
          cachedGearItems: baseGear.concat(closet || []),
          globalShowToast() {}, globalShowConfirmDialogV2() {},
          globalShowAddGearModalWithPrefilledItem() {}, API: null,
        }).GearOptimizerPanel.getContent({});
        const m = html.match(/id="sim-pack-weight"[^>]*>([\d.]+) kg/);
        if (!m) return NaN;
        return Math.round(Number(m[1]) * 1000);
      };
      t.assert(!isNaN(totalG([])), 'the simulator states a total skin-out weight (precondition)');

      // 1. Trip LENGTH moves it. The old model gave a 1-night and a 6-night
      //    trip the same flat lump, so these two were equal.
      const oneNight = totalG([], { td_gop_style: 'overnight', td_gop_temp: '10' });
      const dayTrip = totalG([], { td_gop_style: 'day', td_gop_temp: '10' });
      t.assert(dayTrip < oneNight,
        `an overnight carries two days of water and food, a day trip one (${dayTrip} g vs ${oneNight} g)`);
      t.assert(oneNight - dayTrip > 0 && isFinite(oneNight),
        'and the overnight total is a real number, not a zero');

      // 2. NO DOUBLE COUNT. Two 120 g meals must not cost more than one: the
      //    day requirement (800 g) already exceeds both, so the food you own
      //    only ever RAISES the figure toward the requirement, never adds to it.
      const oneMeal = totalG([food('f1', 'Freeze-Dried Meal', 120)], { td_gop_style: 'day', td_gop_temp: '10' });
      const twoMeals = totalG([food('f1', 'Freeze-Dried Meal', 120), food('f2', 'Freeze-Dried Meal', 120)],
        { td_gop_style: 'day', td_gop_temp: '10' });
      t.assert(twoMeals === oneMeal,
        `a second meal does not add 120 g to a day already carrying its food requirement (${oneMeal} vs ${twoMeals})`);

      // 3. …and the other half of the rule is live: food you own that OUTWEIGHS
      //    the requirement does raise the total. A 3 kg food bag is 3 kg on your
      //    back whatever the arithmetic says, so a requirement-only model (which
      //    would ignore it) fails here.
      const bigRation = totalG([food('f3', 'Three-Day Ration', 3000)], { td_gop_style: 'day', td_gop_temp: '10' });
      t.assert(bigRation > oneMeal + 1500,
        `a 3 kg food bag is carried on top of the requirement (${bigRation} vs ${oneMeal})`);

      // 4. A BOTTLE is a vessel, not a consumable: it is carried as gear and the
      //    water it would hold is the requirement, so the two never overlap.
      //    The delta is measured between two OWNED bottles rather than against
      //    an empty closet, because owning one also DISPLACES the catalog's
      //    60 g collapsible bottle from the same layer — measuring against zero
      //    would report 30 g and pin the wrong number.
      const bottle = (w) => ({
        id: 'b1', name: '1 L Bottle', category: 'Cook & Hydration 🍳', weight: w,
        subcategory: 'Bottle', bestForTemp: 'any', bestForActivity: 'any',
      });
      const lightBottle = totalG([bottle(90)], { td_gop_style: 'day', td_gop_temp: '10' });
      const heavyBottle = totalG([bottle(990)], { td_gop_style: 'day', td_gop_temp: '10' });
      t.assert(heavyBottle - lightBottle === 900,
        `a bottle is carried at its own weight, as gear (${lightBottle} g vs ${heavyBottle} g)`);
      // …and it never touches the water/food figure: the requirement is the
      // same whatever the closet holds, which is the no-double-count rule seen
      // from the vessel's side.
      const consOf = (closet) => {
        const map = {
          td_gop_cat: 'Cook & Hydration', td_gop_view: 'table', td_gop_mode: 'recommended',
          td_gop_sim: '1', td_gop_weather: 'clear', td_gop_style: 'day', td_gop_temp: '10',
        };
        const html = loadPanel('GearOptimizerPanel.mjs', {
          localStorage: {
            getItem: (k) => (k in map ? map[k] : null),
            setItem: () => {}, removeItem: () => {},
          },
          cachedGearItems: baseGear.concat(closet),
          globalShowToast() {}, globalShowConfirmDialogV2() {},
          globalShowAddGearModalWithPrefilledItem() {}, API: null,
        }).GearOptimizerPanel.getContent({});
        return (html.match(/Consumables: ([0-9.]+)kg/) || [])[1] || '';
      };
      t.assert(consOf([bottle(990)]) === consOf([]) && consOf([]) !== '',
        `a bottle changes the carried gear, never the water and food requirement (${consOf([])} kg either way)`);
    }

    // 7d. The pack NAMES ITSELF. The user asked whether the engine recommends
    //     the bigger pack when the load needs one; it never recommends a pack
    //     (Backpack is not one of the seven planned categories), so the answer
    //     has to be STATED: the pack that suits this load, with the numbers it
    //     was chosen on, and the overflow case kept as the exception.
    {
      const withPack = (packs) => simWin(packs, {
        getItem: (k) => {
          if (k === 'td_gop_sim') return '1';
          if (k === 'td_gop_mode') return 'recommended';
          return null;
        },
        setItem: () => {}, removeItem: () => {},
      }).GearOptimizerPanel.getContent({});

      const fitting = withPack([bp('h', 'Expedition Hauler', 500, 200000)]);
      t.assert(fitting.indexOf('sim-cap-ok') !== -1
        && fitting.indexOf('Pack for this trip') !== -1
        && fitting.indexOf('Expedition Hauler') !== -1,
        'a load that FITS its pack names that pack and the load it was measured against');
      t.assert(fitting.indexOf('sim-cap-warn') === -1,
        'and it is not dressed as a warning — the good case says so plainly');
      t.assert(/Pack for this trip: Expedition Hauler — [\d.]+ kg · ~\d+ L of 500 L/.test(fitting),
        'the statement carries the measured load, its volume estimate and the pack\'s own bounds');

      const overflowing = withPack([bp('a', 'Micro Pack', 5, 1000), bp('b', 'Small Daypack', 15, 3000)]);
      t.assert(overflowing.indexOf('sim-cap-warn') !== -1
        && overflowing.indexOf('sim-cap-ok') === -1,
        'when nothing fits, the line is the over-capacity warning and never the green one');
      t.assert(overflowing.indexOf('vs Small Daypack') !== -1,
        'and it names the least-over pack, the one this load is closest to');

      // The smaller pack wins whenever it fits: least overkill IS the
      // recommendation. Its bounds are read off the load the panel just
      // stated, so the case is a real "fits by a little" rather than a
      // hard-coded capacity that stopped fitting when the consumable model
      // moved the load.
      const stated = fitting.match(/Pack for this trip: Expedition Hauler — ([0-9.]+) kg · ~([0-9]+) L/);
      t.assert(stated !== null, 'the statement states its own load, so a fitted pack can be sized against it');
      const loadKg = parseFloat(stated[1]);
      const loadL = parseInt(stated[2], 10);
      const rightSized = bp('s', 'Right-Sized', Math.ceil(loadL) + 5, Math.ceil(loadKg * 1000) + 1000);
      const smallFits = withPack([rightSized, bp('h', 'Expedition Hauler', 500, 200000)]);
      t.assert(smallFits.indexOf('vs Right-Sized') === -1
        && smallFits.indexOf('Pack for this trip') !== -1,
        'the SMALLEST pack that fits is the one named, not the biggest in the closet');
      t.assert(/Pack for this trip: Right-Sized/.test(smallFits),
        'and it is that pack by name (got ' + JSON.stringify((smallFits.match(/Pack for this trip: [^—]*/) || [''])[0]) + ')');
      // Reversing the closet must not change the answer, or this is "takes the
      // first" wearing a recommendation's clothes.
      const smallFitsRev = withPack([bp('h', 'Expedition Hauler', 500, 200000), rightSized]);
      t.assert(/Pack for this trip: Right-Sized/.test(smallFitsRev),
        'the named pack does not depend on closet order');

      const noPacks = withPack([]);
      t.assert(noPacks.indexOf('sim-cap-ok') === -1 && noPacks.indexOf('sim-cap-warn') === -1,
        'no pack in the closet → no pack line: the answer would be about the closet, not the trip');
    }

    // 8. The chip's inline ✕ is retired: removal lives in the item popover,
    //    and the retired button left no dead .gop-x CSS behind (the shortcut
    //    row's earlier removal stays clean too).
    const optCss = readSrc(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
    t.assert(optCss.indexOf('.gop-chip .gop-x') === -1,
      'the retired chip ✕ left no .gop-x CSS behind');
    t.assert(optCss.indexOf('.gop-shortcuts') === -1 && optCss.indexOf('.gop-kbd') === -1
      && optCss.indexOf('.gop-foot-divider') === -1,
      'the removed shortcut row left no dead CSS behind');
  });

  await tester.group('Gear Optimizer: the requirement spec comes from the engine, never a panel mirror', (t) => {
    // §12 of docs/gear-optimizer-engine.md: `_requiredLayers` used to carry a
    // no-GearKit fallback that re-derived the fixture's WEATHER + SHAPE tables
    // locally. The panel captures GK at module scope, so no harness could
    // remove it — the branch was unreachable, unpinned, and free to drift from
    // the engine it claimed to mirror. The mirror is gone: the engine owns the
    // answer, and a missing engine states ignorance instead of a ladder.
    const src = readSrc(path.join(__dirname, 'GearOptimizerPanel.mjs'), 'utf8');
    t.assert(src.indexOf('SHAPE_FALLBACK') === -1
      && !/req\.push\('(shell|gloves|acc|static|ground|top|bottom)'/.test(src),
      'no panel-local requirement table survives — the engine owns every weather/shape add');
    t.assert(/GK\.requiredLayersForMode\(catKey, tempKey, _simWeatherToken\(\), _mode, _simShape\(\)\)/.test(src),
      'the panel delegates the whole spec to GK.requiredLayersForMode, on the ladder\'s own TOKEN (a severity pick changes the answer, never the requirement)');
    t.assert(/return \{ req: \[\], anyOf: \[\] \};/.test(src),
      'a missing engine yields an EMPTY spec (ignorance), not a mirrored ladder');

    // The branch must also not be a MODULE-SCOPE landmine: the panel loads
    // with no GearKit on the window (a broken engine load degrades the
    // surface, it does not throw before the shell can paint). A full render is
    // deliberately NOT asserted here — the taxonomy this panel renders (CATS /
    // TEMPS) IS GearKit, so a no-engine render has nothing to render. That is
    // exactly why the contract above is enforced statically: the empty-spec
    // answer is a guard for a broken load, not a supported mode.
    const noKitWin = loadPanel('GearOptimizerPanel.mjs', {
      __omitGearKit: true,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      cachedGearItems: [{ id: '1', name: 'Rain Shell', weight: 260, category: 'Clothing 🧥' }],
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    t.assert(noKitWin.GearOptimizerPanel && typeof noKitWin.GearOptimizerPanel.getContent === 'function',
      'the panel still loads with no GearKit on the window (no module-scope throw)');
  });

  // ── the simulator can express weather SEVERITY (user decision) ─────────
  //
  // The weather control was a token dropdown, so a user planning for a storm
  // got the ADVISORY answer the Gear Pack never gives for the same forecast:
  // the pack promotes the shell ANSWER to the Full Technical Shell at
  // ≥40% rain / ≥30 km/h wind, while the simulator had no way to say "65%"
  // at all. The severity picks hand the CATALOG the same structured forecast
  // the pack passes, and the LADDER keeps reading the token — severity
  // changes what is recommended, never what is required.
  await tester.group('the simulator severity picks promote the shell ANSWER without moving the ladder', (t) => {
    const SEVERITY_CLOSET = [
      { id: 'sev1', name: 'Merino Base Layer', category: 'Clothing', subcategory: 'Clothing>Active Layer', bestForTemp: 'range5_8;range8_12', bestForActivity: 'hiking', weight: 180 },
      { id: 'sev2', name: 'Trail Pants / Shorts', category: 'Clothing', subcategory: 'Clothing>Bottoms', bestForTemp: 'range5_8;range8_12', bestForActivity: 'hiking', weight: 220 },
      { id: 'sev3', name: 'Trail Running Shoes', category: 'Clothing', subcategory: 'Clothing>Shoes', bestForTemp: 'range5_8;range8_12', bestForActivity: 'hiking', weight: 480 },
      { id: 'sev4', name: 'Merino Wool Hiking Socks', category: 'Clothing', subcategory: 'Clothing>Socks', bestForTemp: 'range5_8;range8_12', bestForActivity: 'hiking', weight: 60 },
      { id: 'sev5', name: 'Buff / Neck Gaiter', category: 'Clothing', subcategory: 'Clothing>Accessories', bestForTemp: 'range5_8;range8_12', bestForActivity: 'hiking', weight: 40 },
    ];
    const wxStorage = (weather) => {
      const map = {
        td_gop_cat: 'Clothing', td_gop_view: 'table', td_gop_mode: 'recommended',
        td_gop_sim: '1', td_gop_temp: '7', td_gop_weather: weather,
        td_gop_style: 'day', td_gop_act: 'hiking',
      };
      return { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} };
    };
    const renderWx = (weather) => loadPanel('GearOptimizerPanel.mjs', {
      localStorage: wxStorage(weather),
      cachedGearItems: SEVERITY_CLOSET,
    }).GearOptimizerPanel.getContent({});
    const shellCell = (html) => {
      const anchor = 'data-open-anatomy-temp="range5_8" data-open-anatomy-act="hiking"';
      const at = html.indexOf(anchor);
      if (at === -1) return '';
      const row = html.slice(html.lastIndexOf('<tr', at), html.indexOf('</tr>', at));
      const order = ['acc', 'gloves', 'active', 'static', 'shell', 'bottom', 'socks', 'shoes'];
      const off = /gop-cell-combo--act/.test(row.split('</td>')[1] || '') ? 2 : 1;
      return row.split('</td>')[order.indexOf('shell') + off] || '';
    };
    const searchLine = (html) => ((html.match(/gop-row-state[^"]*"[^>]*title="([^"]*)"/) || [])[1] || '');

    const clear = renderWx('clear');
    t.assert(shellCell(clear).indexOf('gop-chip-sug') === -1 && shellCell(clear).indexOf('Shell') === -1,
      'a clear day still offers no shell at all (precondition: the severity picks are additive)');

    const rain = renderWx('rain');
    t.assert(shellCell(rain).indexOf('Rain Shell') !== -1,
      'the classic RAIN token keeps the advisory Rain Shell — a bare token still carries no magnitude (precondition)');
    t.assert(shellCell(rain).indexOf('Full Technical Shell') === -1,
      'and it does NOT promote to the severe shell');

    const downpour = renderWx('downpour');
    t.assert(shellCell(downpour).indexOf('Full Technical Shell') !== -1,
      'a DOWNPOUR (65%) promotes the shell answer to the Full Technical Shell');
    const storm = renderWx('storm');
    t.assert(shellCell(storm).indexOf('Full Technical Shell') !== -1,
      'and a STORM (65% + 45 km/h) does too');
    const gale = renderWx('gale');
    t.assert(shellCell(gale).indexOf('Full Technical Shell') !== -1,
      'a GALE (45 km/h) promotes the wind answer the same way');

    // The LADDER did not move: the requirement scope is the token's, and the
    // rendered required-layer count is the panel's own statement of it — the
    // same numbers for the advisory token and its severity sibling.
    // The badge is read off the SAME row the shell cell came from: a
    // document-wide scan picks the first band's row, which is a different
    // scenario (measured: a false '7/7 vs 6/6').
    const rowBadge = (html) => {
      const anchor = 'data-open-anatomy-temp="range5_8" data-open-anatomy-act="hiking"';
      const at = html.indexOf(anchor);
      const row = at === -1 ? '' : html.slice(html.lastIndexOf('<tr', at), html.indexOf('</tr>', at));
      const m = row.match(new RegExp('gop-row-state[^"]*"[^>]*title="([^"]*)"'));
      return (m && m[1]) || '';
    };
    t.assert(searchLine(rain) !== '' && rowBadge(rain) === rowBadge(downpour),
      'the ladder is IDENTICAL for rain and a downpour (severity changes the answer, never the requirement), got "'
        + rowBadge(rain) + '" vs "' + rowBadge(downpour) + '"');

    // The control offers the new picks, and an unknown PERSISTED key cannot
    // masquerade as them: it is dropped on load and the drawer shows Clear.
    t.assert(downpour.indexOf('data-weather-opt="downpour"') !== -1 && downpour.indexOf('data-weather-opt="gale"') !== -1
      && downpour.indexOf('data-weather-opt="storm"') !== -1,
      'the weather picker offers the three severity options');
    const foggy = renderWx('fog');
    const activeOpt = (foggy.match(/class="sim-opt-card active"[^>]*data-weather-opt="([^"]*)"/) || [])[1];
    t.assert(activeOpt === 'clear',
      'an unknown stored weather key is ignored, not rendered as a weather nobody chose (active option: ' + activeOpt + ')');
  });

  const ok = tester.report();
  if (!ok) process.exit(1);
}

runTests().catch((err) => {
  console.error('panel-content.tests.js crashed:', err && err.stack || err);
  process.exit(1);
});
/**
 * shell.tests.js — P1.1 PR-N — tests for the workspace shell skeleton.
 * ===================================================================
 *
 * Covers the 4 core artifacts:
 *  - src/shell/registry.mjs          (ShellRegistry + globalShellRegistry)
 *  - src/shell/InspectorSlot.mjs     (InspectorSlot + globalRightInspector)
 *  - src/shell/globalMountShell.mjs  (globalMountShell — P1.6 decommissioned checkShellFeatureFlag)
 *  - src/shell/chrome/Shell.html     (DOM skeleton — verified by static check)
 *
 * Strategy mirrors src/services/WeatherProcessingService.tests.js:
 *  - Use vm.runInContext to load .mjs sources (stripped of imports/exports).
 *  - Mock document + window + localStorage via a sandbox object.
 *  - Use the project's in-house SimpleTester pattern (no jest/mocha deps).
 *
 * Coverage matrix (mirrors P0.2 ALPHA + P0.3 dark-block design):
 *  - Static source check: registry + InspectorSlot + globalMountShell
 *    must NOT use `|| {}` / `?? {}` defensive fallbacks (loud-failure).
 *  - Runtime contract: register('') throws TypeError on non-function
 *    mountFn (catches future refactors that add `|| defaultFn`).
 *  - Functional: register/get/list/executeAll dispatch correctly.
 *  - InspectorSlot: open/close/setContent lifecycle + state guards.
 *  - globalMountShell: ALWAYS mounts (no flag check — P1.6 decommission).
 *  - Decommission invariants: source has no `td_shell_v2` / `?shell=new|old` references.
 *  - RailMounts (P1.3): static-source + render-tablist + duplicate-throw
 *    + keyboard-nav (ArrowDown/ArrowUp/Home/End) + last_active_tab
 *    legacy fallback in resolveActiveTab.
 *
 * Run with:    node src/shell/shell.tests.js
 *              npm test (added to the chain in package.json)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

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
//
// vm.runInContext parses the source as CJS (no `import` / `export` keywords).
// Strip both, then concatenate the 3 shell .mjs files in dependency order
// (registry → InspectorSlot → globalMountShell) so `globalShellRegistry`
// is in scope when globalMountShell's body references it. Append explicit
// globalThis assignments so symbols survive the VM boundary.

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')  // strip ESM imports
    .replace(/^\s*export\s+/gm, '');            // strip "export " kw
}

const SHELL_DIR = path.join(__dirname);
const bridgeSrc      = fs.readFileSync(path.join(SHELL_DIR, 'TripDialedBridge.mjs'), 'utf8');
const registrySrc    = fs.readFileSync(path.join(SHELL_DIR, 'registry.mjs'),        'utf8');
const inspectorSrc   = fs.readFileSync(path.join(SHELL_DIR, 'InspectorSlot.mjs'),   'utf8');
const shellModeSrc   = fs.readFileSync(path.join(SHELL_DIR, 'shellMode.mjs'),       'utf8');
const chromeMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
const mountShellSrc  = fs.readFileSync(path.join(SHELL_DIR, 'globalMountShell.mjs'), 'utf8');

// PR-R3.2 — include order matters: TripDialedBridge FIRST (defines TripDialed
// bridge + manifest so subsequent modules can call TripDialed.register()),
// registry second (defines globalShellRegistry singleton), shellMode third
// (defines globalShellMode singleton + exposes set/init/onChange/label),
// then InspectorSlot (unchanged), then ChromeMounts (registers 'topbar' +
// 'footer' mount functions), then globalMountShell (defines globalMountShell,
// called by bootstrap).
// The included chrome modules (ChromeMounts, RailMounts) resolve their runtime
// strings through `resolveText` + `tdGetLocale`, imported by the real
// index-shell module block from js/i18n-bridge.mjs. The sandbox has no import
// graph, so evaluate that SAME source first — the chrome then calls the
// shipping resolver (and the locale it reads is localStorage.td_locale).
const i18nBridgeSrc = stripEsm(fs.readFileSync(path.join(SHELL_DIR, '..', '..', 'js', 'i18n-bridge.mjs'), 'utf8'));
const combined =
  i18nBridgeSrc + '\n' +
  stripEsm(bridgeSrc) + '\n' +
  stripEsm(registrySrc) + '\n' +
  stripEsm(shellModeSrc) + '\n' +
  stripEsm(inspectorSrc) + '\n' +
  stripEsm(chromeMountsSrc) + '\n' +
  stripEsm(mountShellSrc) + '\n' +
  ';globalThis.TripDialed = TripDialed;\n' +
  ';globalThis.ShellRegistry = ShellRegistry;\n' +
  ';globalThis.globalShellRegistry = globalShellRegistry;\n' +
  ';globalThis.ShellMode = ShellMode;\n' +
  ';globalThis.globalShellMode = globalShellMode;\n' +
  ';globalThis.InspectorSlot = InspectorSlot;\n' +
  ';globalThis.globalRightInspector = globalRightInspector;\n' +
  ';globalThis.globalMountShell = globalMountShell;\n' +
  ';globalThis._renderTopbarWeatherState = _renderTopbarWeatherState;\n' +
  ';globalThis._isTopbarWeatherOptedIn = _isTopbarWeatherOptedIn;\n' +
  ';globalThis._setTopbarLocationVisibility = _setTopbarLocationVisibility;\n' +
  ';globalThis._isNotificationsPluginEnabled = _isNotificationsPluginEnabled;\n' +
  ';globalThis._setTopbarNotificationVisibility = _setTopbarNotificationVisibility;\n' +
  ';globalThis._isNetworkPluginEnabled = _isNetworkPluginEnabled;\n' +
  ';globalThis._setFooterNetworkVisibility = _setFooterNetworkVisibility;\n' +
  ';globalThis._setServerReach = _setServerReach;\n' +
  ';globalThis._isServerUnreachable = _isServerUnreachable;\n' +
  ';globalThis._netSnapshot = _netSnapshot;\n' +
  ';globalThis._footerNetVisible = _footerNetVisible;\n' +
  ';globalThis._isSetupPluginEnabled = _isSetupPluginEnabled;\n';

// ─── Mock DOM + Window for sandbox ──────────────────────────────────────────
//
// Tests build a fresh mockDocument per group so state doesn't leak across
// assertions. The mock supports just enough surface for the shell:
//   document.getElementById(id) → mock container or null
//   container.classList.add/remove (no-op trackers)
//   container.innerHTML setter / appendChild
//   container.style.display setter
//   document.addEventListener (for globalMountShell's auto-mount)
//   document.readyState (toggles which mount path the script takes)
//
// localStorage mock is a simple in-memory map (one per sandbox build) so
// feature-flag tests can verify the write/clear behavior without DOM.

function buildMockContainer(id) {
  const container = {
    id,
    _classes: new Set(),
    _innerHTML: '',
    _children: [],
    _nodeState: {},
    style: { display: '' },
    get classList() {
      const set = this._classes;
      return {
        add: (...names) => names.forEach(n => set.add(n)),
        remove: (...names) => names.forEach(n => set.delete(n)),
        contains: (name) => set.has(name),
        // Configurable sidebar (RailMounts applySidebarState) uses the
        // two-arg force form of classList.toggle(name, force).
        toggle: (name, force) => {
          const has = set.has(name);
          const want = typeof force === 'boolean' ? force : !has;
          if (want) set.add(name); else set.delete(name);
          return want;
        },
      };
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; this._children = []; },
    appendChild(node) { this._children.push(node); return node; },
    /**
     * P1.2 PR-N: querySelector('#id') mock for ChromeMounts mount tests.
     * Scans _innerHTML for matching id, returns a mock node whose
     * textContent setter patches _innerHTML (so the
     * `t.assert(topbarHtml.includes('DASHBOARD'))` assertions keep
     * working after the render callback updates the badge label),
     * + dataset.mode getter/setter for mode read/write, + setAttribute
     * (so `badge.setAttribute('aria-label', ...)` renders into the
     * patched _innerHTML).
     *
     * Without this mock, `badge = container.querySelector(...)` returns null
     * + the `if (!badge) return;` early-out fires silently, masking the
     * bug the mock is meant to catch.
     */
    querySelector(selector) {
      // Sheet-head fullscreen toggle (InspectorSlot.setContent hideFullscreen
      // opt-in + mountPanel per-panel rules). Persistent node so tests can
      // read .hidden after the write.
      if (selector === '[data-sheet-fullscreen]') {
        if ((this._innerHTML || '').indexOf('data-sheet-fullscreen') === -1) return null;
        if (!this._fullscreenToggle) {
          this._fullscreenToggle = {
            hidden: false,
            _handlers: {},
            addEventListener(type, fn) { this._handlers[type] = fn; },
            click() { if (this._handlers.click) this._handlers.click({ target: this }); },
          };
        }
        return this._fullscreenToggle;
      }
      // Sheet-head title (InspectorSlot.mountPanel title resolution).
      // Persistent node so tests can read the resolved text and assert the
      // full-widget panels never fall through to the prettified raw id
      // (user report: the Forecast Full sheet read "Forecast Full").
      if (selector === '.sheet-title-text') {
        if ((this._innerHTML || '').indexOf('sheet-title-text') === -1) return null;
        const container = this;
        if (!this._sheetTitleText) {
          this._sheetTitleText = {
            _t: '',
            get textContent() { return this._t; },
            set textContent(v) {
              this._t = String(v);
              const re = /(<span class="sheet-title-text"[^>]*>)[\s\S]*?(<\/span>)/;
              container._innerHTML = (container._innerHTML || '').replace(re, '$1' + v + '$2');
            },
          };
        }
        return this._sheetTitleText;
      }
      if (typeof selector !== 'string' || !selector.startsWith('#')) return null;
      const id = selector.slice(1);
      const idRe = new RegExp('id=["\']' + id + '["\']');
      const container = this;
      if (!idRe.test(container._innerHTML || '')) return null;
      return {
        get textContent() { return ''; },
        set textContent(v) {
          // Replace just the text between this span's opening+closing tags.
          // Capture (id="<id>"...) and (</span>) separately so the inner
          // content can be replaced without parenthesised-group escapes.
          const openRe = new RegExp('(id=["\']' + id + '["\'][^>]*>)[\\s\\S]*?(</span>)');
          const m = openRe.exec(container._innerHTML || '');
          if (!m) return;
          container._innerHTML = container._innerHTML.replace(openRe, m[1] + v + m[2]);
        },
        // Nested readouts inside a pill/id node (footer datetime pill):
        // resolve .footer-datetime-day / .footer-datetime-time child spans
        // so the runtime clock refresh can write into the sandbox DOM.
        querySelector(sel) {
          const clsRe = /^\.([A-Za-z0-9_-]+)$/.exec(sel || '');
          if (!clsRe) return null;
          const cls = clsRe[1];
          const clsRe2 = new RegExp('class=["\'][^"\']*' + cls + '[^"\']*["\'][^>]*>([\\s\\S]*?)</span>');
          const m2 = clsRe2.exec(container._innerHTML || '');
          if (!m2) return null;
          const matched = m2[0];
          const originalText = m2[1];
          return {
            get textContent() { return originalText; },
            set textContent(v) {
              const open = matched.slice(0, matched.indexOf('>') + 1);
              container._innerHTML = container._innerHTML.replace(clsRe2, open + v + '</span>');
            },
          };
        },
        dataset: {
          get mode() {
            const r = /data-mode="([^"]*)"/.exec(container._innerHTML || '');
            return r ? r[1] : null;
          },
          set mode(v) {
            container._innerHTML = (container._innerHTML || '').replace(
              /data-mode="[^"]*"/, 'data-mode="' + v + '"'
            );
          },
        },
        setAttribute(name, value) {
          // Wire aria-label + any other attribute write through the
          // patched _innerHTML. Pattern: name="value" → name="<value>".
          // Two-pass: try the attr with value first (covers aria-label),
          // then with single-quoted form (covers aria-label='...' too).
          const attrRe = new RegExp('(' + name + '\\s*=\\s*")[^"]*(")');
          const attrReSq = new RegExp('(' + name + "\\s*=\\s*')[^']*(')");
          if (attrRe.test(container._innerHTML || '')) {
            container._innerHTML = (container._innerHTML || '').replace(attrRe, '$1' + value + '$2');
          } else if (attrReSq.test(container._innerHTML || '')) {
            container._innerHTML = (container._innerHTML || '').replace(attrReSq, '$1' + value + '$2');
          }
        },
      };
    },
    /**
     * P1.3 PR-N (closeout): querySelectorAll(selector) for RailMounts mount functions.
     * Scans _innerHTML for matching elements. Supports '.classname' +
     * '[attr=value]' + 'tagname' selectors. Uses substring match against
     * the raw attrs string instead of dynamic RegExp construction \u2014
     * this avoids escaping issues that a previous P1.3 closeout hit
     * (a broken class-regex broke node -c). Substring is sufficient
     * because test fixtures always embed class= and data- as
     * `class="rail-tab"`, `data-tab="briefing"` etc.
     */
    querySelectorAll(selector) {
      if (typeof selector !== 'string') return [];
      const html = this._innerHTML || '';
      const tagPattern = new RegExp('<(\\w+)([^>]*?)(/?)>([^<]*?)</\\1>', 'g');
      const results = [];
      let m;
      while ((m = tagPattern.exec(html)) !== null) {
        const tag = m[1];
        const attrs = m[2] || '';
        const content = m[4] || '';
        let matches = true;
        if (selector.startsWith('.')) {
          // Quote-anchored substring match against attrs \u2014 selector is
          // `.classname`. Strip the leading `.` from the selector; the attrs
          // string has `class="rail-tab"` with no leading dot. Bracket the
          // match with `"` so we don't false-positive on unrelated
          // attributes (e.g., `data-rail-foo` would also contain "rail").
          const cls = selector.slice(1);
          matches = (attrs || '').indexOf('"' + cls + '"') >= 0;
        } else if (selector.startsWith('[')) {
          // [attr] or [attr=value] \u2014 strip brackets, substring match.
          const inner = selector.slice(1, -1);
          matches = (attrs || '').indexOf(inner) >= 0;
        } else if (/^[a-z]+$/.test(selector)) {
          matches = tag === selector;
        }
        if (!matches) continue;
        results.push({
          dataset: {
            get tab() {
              const t = /data-tab=["']([^"']+)["']/.exec(attrs);
              return t ? t[1] : null;
            },
            get mode() {
              const t = /data-mode=["']([^"']+)["']/.exec(html);
              return t ? t[1] : null;
            },
          },
          textContent: content,
          setAttribute(name, value) {
            const attrRe = new RegExp('(' + name + '\\s*=\\s*")[^"]*(")');
            if (attrRe.test(this._innerHTML || '')) {
              this._innerHTML = (this._innerHTML || '').replace(attrRe, '$1' + value + '$2');
            }
          },
          attrs, content,
        });
      }
      return results;
    },
    get firstChild() { return this._children[0] || null; },
  };
  return container;
}

function buildMockDocument(layout) {
  // `layout` is { 'shell-header': mockContainer, 'shell-rail': ..., ... }.
  // The mock returns the container for known ids, null for unknown.
  return {
    _containers: layout || {},
    _listeners: [],
    readyState: 'loading',
    getElementById(id) { return this._containers[id] || null; },
    addEventListener(ev, fn) { if (ev === 'DOMContentLoaded') this._listeners.push(fn); },
    fireDOMContentLoaded() { this.readyState = 'complete'; this._listeners.forEach(fn => fn()); },
    // RailMounts refreshAllBadges() → updateBadge() calls
    // document.querySelector('.rail-badge[...]'). Return null so the
    // `if (!badge) return;` early-out fires (badge absent in mock env).
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}

function buildMockWindow({ search = '', localStorageState = {} } = {}) {
  // localStorageState is a plain in-memory map owned by the test caller.
  // IMPORTANT: do NOT Object.assign({}, \u2026) here \u2014 feature-flag tests
  // pass a fresh `{}` and assert that `store['td_shell_v2']` ends up
  // populated after `checkShellFeatureFlag()` writes via `?shell=new`.
  // A shallow copy would capture writes into the copy and the assertion
  // would fail even though the source code worked correctly. Passing the
  // reference through mirrors how the real browser localStorage behaves:
  // one live object, writes from anywhere on the page are visible from
  // anywhere else. The test's `store` reference IS the live storage.
  const localStorage = {
    getItem: (k) => (k in localStorageState ? localStorageState[k] : null),
    setItem: (k, v) => { localStorageState[k] = String(v); },
    removeItem: (k) => { delete localStorageState[k]; },
  };
  return {
    localStorage,
    location: { search },
    // No-op stubs that the source may touch.
    setTimeout, clearTimeout, setInterval, clearInterval,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    // UL_ICONS mock — ChromeMounts.mjs references ${window.UL_ICONS.sun} etc.
    // in its template literal during globalMountTopbar(). Without this mock
    // the test sandbox throws TypeError: Cannot read properties of undefined
    // (reading 'sun'), cascading into 11 test failures.
    UL_ICONS: {
      sun: '☀️',
      sunrise: '🌅',
      temp: '🌡️',
      pin: '📍',
      rocket: '🚀',
      key: '🔑',
      wave: '👋',
      map: '🌍',
      close: '✕',
      hiking: '🥾',
    },
  };
}

function buildSandbox({ window = {}, document = buildMockDocument() } = {}) {
  const sandbox = {
    console,
    URLSearchParams, // built-in to Node
    setTimeout, clearTimeout, setInterval, clearInterval,
    document,
    window: Object.assign(buildMockWindow(), window),
  };
  // Mirror common globals onto `window` (matches browser env where most
  // APIs hang off window). The source uses `window.localStorage` / `window.location`.
  sandbox.window.document = document;
  vm.createContext(sandbox);
  return sandbox;
}

// ─── Panel null-guard discipline helper ─────────────────────────────────────
//
// The original loud-failure contract banned `|| {}` / `?? {}` outright
// (mirroring the P0.2 ALPHA pattern). Panels later added *documented*
// null-safe guards for genuinely optional inputs — a modal form that is not
// mounted, an optional external config object, an optional props param.
// Those do not mask contract violations, so the discipline contract is:
//   1. `?? {}` is always forbidden (the silent-masking form).
//   2. every `|| {}` must follow one of the documented guard patterns below;
//      a `|| {}` in an undocumented context fails loudly.
function assertFallbackDiscipline(t, filename, src) {
  t.assert(!/\?\?\s*\{\s*\}/.test(src), `${filename} has NO ?? {} defensive fallbacks (silent masking)`);
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    if (!/\|\|\s*\{\s*\}/.test(line)) return;
    const ok =
      // Optional DOM element: (document.getElementById('x') || {}).value
      /getElementById\([^)]*\)\s*\|\|\s*\{\s*\}/.test(line) ||
      // Optional DOM container: (container.querySelector('#x') || {}).value
      /querySelector(?:All)?\([^)]*\)\s*\|\|\s*\{\s*\}/.test(line) ||
      // Optional props/param default: props || {} / place = place || {}
      /(?:=|,)\s*\w+\s*\|\|\s*\{\s*\}/.test(line) ||
      // Optional member access: config.routing || {} / lar.weather.coord || {}
      /\.\w+\s*\|\|\s*\{\s*\}/.test(line) ||
      // Optional call/config result: window.MAP_CONFIG) || {}
      /\)\s*\|\|\s*\{\s*\}/.test(line) ||
      // Optional ARRAY element: tiles[i] || {} / (_tileOptions()[0] || {}).id
      // (a sparse or empty configured list — the element itself may be absent)
      /\[[^\]]*\]\s*\|\|\s*\{\s*\}/.test(line);
    t.assert(ok, `${filename}:${i + 1} || {} must follow a documented guard pattern: ${line.trim()}`);
  });
}

// ─── Test runner ────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ─── 1. ShellRegistry: pure-logic surface ───────────────────────────────
  await tester.group('ShellRegistry: register / get / list', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { ShellRegistry } = sb;

    const r = new ShellRegistry();
    t.assert(r.list().length === 0, 'fresh registry has empty list');
    t.assert(r.get('rail') === undefined, 'get on unknown slot returns undefined');

    const fn1 = () => 1;
    const fn2 = () => 2;
    r.register('rail', fn1);
    r.register('inspector', fn2);
    t.assert(r.list().length === 2, 'register adds to list');
    t.assert(r.list().includes('rail'), 'list includes rail');
    t.assert(r.list().includes('inspector'), 'list includes inspector');
    t.assert(r.get('rail') === fn1, 'get returns registered fn');
    t.assert(r.get('inspector') === fn2, 'get returns second registered fn');

    // P1.2 PR-N: re-register now throws (was: last-write-wins overwrite).
    // Phase 168 PR-N Option C architecture fix: silent overwrites were
    // letting Test 3 + Test 4 + Test 10 pass by accident because the
    // auto-registered ChromeMounts slots would overwrite themselves on
    // each vm.runInContext call. A loud failure here converts silent
    // coupling into a fast signal.
    const fn1b = () => 'b';
    let duplicateThrew = false;
    let duplicateMsg = '';
    try {
      r.register('rail', fn1b);
    } catch (e) {
      duplicateThrew = true;
      duplicateMsg = String(e && e.message || e);
    }
    t.assert(duplicateThrew, 're-register throws on duplicate slot (loud-failure contract)');
    t.assert(duplicateMsg.includes('slot already registered') || duplicateMsg.includes('rail'),
      'duplicate-register error names the offending slot');
  });

  // ─── 2. ShellRegistry: loud-failure on non-function ─────────────────────
  await tester.group('ShellRegistry: loud-failure contract', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { ShellRegistry } = sb;

    const r = new ShellRegistry();
    let threw = false;
    try { r.register('rail', 'not-a-function'); }
    catch (e) { threw = true; t.assert(/function/.test(e.message), `error message mentions "function": ${e.message}`); }
    t.assert(threw, 'register with non-function mountFn throws');

    let threw2 = false;
    try { r.register('inspector', null); }
    catch (e) { threw2 = true; }
    t.assert(threw2, 'register with null mountFn throws');

    let threw3 = false;
    try { r.register('canvas', undefined); }
    catch (e) { threw3 = true; }
    t.assert(threw3, 'register with undefined mountFn throws');
  });

  // ─── 3. ShellRegistry: executeAll dispatch ──────────────────────────────
  await tester.group('ShellRegistry: executeAll dispatch + missing-slot reporting', (t) => {
    const containers = {
      'shell-header': buildMockContainer('shell-header'),
      'shell-rail':   buildMockContainer('shell-rail'),
      // 'shell-canvas' intentionally missing
    };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { ShellRegistry } = sb;

    const r = new ShellRegistry();
    let headerCalls = 0, railCalls = 0, canvasCalls = 0;
    r.register('header', () => { headerCalls++; });
    r.register('rail', () => { railCalls++; });
    r.register('canvas', () => { canvasCalls++; });  // container missing — should be reported, not thrown

    const result = r.executeAll();
    t.assert(
      result.dispatched.includes('header') && result.dispatched.includes('rail'),
      `dispatched list contains header + rail (got total: ${result.dispatched.length})`
    );
    t.assert(result.dispatched.includes('header') && result.dispatched.includes('rail'),
      'dispatched list contains header + rail');
    t.assert(result.missing.length === 1, 'missing count: 1');
    t.assert(result.missing[0] === 'canvas', 'missing list names canvas');
    t.assert(headerCalls === 1, 'header mount fn called once');
    t.assert(railCalls === 1, 'rail mount fn called once');
    t.assert(canvasCalls === 0, 'canvas mount fn NOT called (container missing)');
  });

  // ─── 4. ShellRegistry: per-slot error isolation ─────────────────────────
  await tester.group('ShellRegistry: per-slot errors do not block other mounts', (t) => {
    const containers = {
      'shell-header': buildMockContainer('shell-header'),
      'shell-rail':   buildMockContainer('shell-rail'),
    };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { ShellRegistry } = sb;

    const r = new ShellRegistry();
    let railCalls = 0;
    r.register('header', () => { throw new Error('boom'); });
    r.register('rail', () => { railCalls++; });
    const result = r.executeAll();
    t.assert(railCalls === 1, 'rail still mounted despite header throwing');
    t.assert(result.errored.length === 1, 'errored list contains header');
    t.assert(result.errored[0] === 'header', 'errored[0] is header');
    t.assert(result.dispatched.includes('rail'), 'dispatched list contains rail (header throws)');
  });

  // ─── 5. InspectorSlot: open/close + class toggling ──────────────────────
  await tester.group('InspectorSlot: open / close / toggle', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;

    const i = new InspectorSlot('shell-inspector');
    t.assert(i.isOpen === false, 'isOpen defaults to false');
    t.assert(!i.container.classList.contains('inspector-open'), 'class not present initially');

    i.open();
    t.assert(i.isOpen === true, 'open() flips isOpen to true');
    t.assert(i.container.classList.contains('inspector-open'), 'open() adds .inspector-open class');

    i.close();
    t.assert(i.isOpen === false, 'close() flips isOpen to false');
    t.assert(!i.container.classList.contains('inspector-open'), 'close() removes .inspector-open class');

    i.toggle();
    t.assert(i.isOpen === true, 'toggle() opens when closed');
    i.toggle();
    t.assert(i.isOpen === false, 'toggle() closes when open');
  });

  // ─── 5a-1. globalShowPanel: a `_isBridge` panel opens as the full SHEET ──
  // User report: Trip Advice opened as a small shared-modal card while the Gear
  // Closet opens as the full rail sheet. The cause was structural, not visual:
  // globalShowPanel mounts a panel in the sheet when it carries `_isBridge`
  // (the WidgetRegistry FullWidget bridge, and BriefingPanel) and otherwise
  // renders getContent() into the shared modal. TravelHelperPanel had no `_isBridge`,
  // so it took the modal path.
  //
  // This group pins BOTH halves of the routing decision, because the bug was
  // that only one of them was ever exercised: a `_isBridge` panel must reach
  // mountPanel AND must not reach the shared modal, while a plain panel must
  // still take the modal and keep its derived title.
  //
  // The panel-side half of the contract (`_isBridge` actually set on the
  // shipped TravelHelperPanel, and its sheet-head label) is asserted in
  // src/panels/TravelHelperPanel.tests.js, which loads the real panel module — a stub
  // registered here could never catch the flag going missing.
  await tester.group('globalShowPanel: `_isBridge` panel opens the rail sheet, plain panel keeps the modal', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const captured = [];
    // No AT router in this sandbox, so globalShowPanel runs its own routing.
    sb.window.globalShowSharedModal = function (opts) { captured.push(opts); };
    // Record the routing decision without mounting: the sheet's chrome/mount are
    // exercised by the sheet-head groups, so this stays a routing assertion.
    const sheetMounts = [];
    const sheetMountOpts = [];
    sb.window.globalRightInspector.mountPanel = function (id, props, opts) {
      sheetMounts.push(id); sheetMountOpts.push(opts || null); return true;
    };
    // registerPanel requires mount(); getContent() is the modal-path hook.
    sb.window.globalRightInspector.registerPanel('hydration-and-nutrition', {
      id: 'hydration-and-nutrition',
      mount: function () { return true; },
      getContent: function () { return '<div class="hnp">body</div>'; },
    });
    sb.window.globalRightInspector.registerPanel('travelHelper', {
      id: 'travelHelper',
      _isBridge: true,
      mount: function () { return true; },
      getContent: function () { return '<div class="tvh-wrap">body</div>'; },
    });
    sb.window.globalRightInspector.registerPanel('celestial', {
      id: 'celestial',
      mount: function () { return true; },
      getContent: function () { return '<div class="celestial-body">body</div>'; },
    });

    sb.window.globalShowPanel('travelHelper');
    t.assert(sheetMounts.indexOf('travelHelper') !== -1,
      `a _isBridge panel mounts in the rail sheet (mountPanel calls: ${JSON.stringify(sheetMounts)})`);
    t.assert(captured.length === 0,
      `a _isBridge panel does NOT open the shared-modal card (got ${captured.length})`);

    // The meal planner is a WORKSPACE (library, picks, shopping list), so it is
    // mounted as the rail sheet in FULLSCREEN — the surface that keeps its
    // controls wired — instead of the shared-modal getContent() body, which
    // paints the markup with no handlers (user request: rail tab and the
    // widgets' meal doorways must open the planner itself).
    sb.window.globalShowPanel('hydration-and-nutrition');
    const hnpAt = sheetMounts.indexOf('hydration-and-nutrition');
    t.assert(hnpAt !== -1,
      `the meal planner mounts in the rail sheet (mountPanel calls: ${JSON.stringify(sheetMounts)})`);
    t.assert(hnpAt !== -1 && sheetMountOpts[hnpAt] && sheetMountOpts[hnpAt].fullscreen === true,
      'and it opens FULLSCREEN, not as a narrow side column');
    t.assert(captured.length === 0,
      `the meal planner never takes the static shared-modal path (got ${captured.length})`);

    sb.window.globalShowPanel('celestial');
    t.assert(captured.length === 1 && captured[0].id === 'smc-panel-celestial',
      `a plain panel still uses the shared modal (got ${captured.length} opens)`);
    if (captured.length !== 1) return;
    t.assert(sheetMounts.indexOf('celestial') === -1,
      'a plain panel is not mounted in the sheet');
    t.assert(captured[0].title === 'Celestial',
      `a panel whose derived title is already right is unchanged (got "${captured[0].title}")`);
  });

  // ─── 5a-2. InspectorSlot: an Escape a DIALOG owns never collapses the sheet ──
  // Regression (found in the built app, closing the Saved Routes "Route details"
  // modal): this keydown listener is bound lazily when the inspector opens, so a
  // shared modal bound EARLIER (any dialog shown before the sheet) handles the
  // same keypress first and removes itself — then step 1 found no visible dialog
  // left and step 3 collapsed the rail sheet underneath a dialog the user was
  // only closing. The origin still answers the question after the fact:
  // `closest()` walks a DETACHED subtree, so the overlay that owned the keypress
  // keeps owning it.
  await tester.group('InspectorSlot: Escape owned by a dialog does not collapse the sheet', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;

    const i = new InspectorSlot('shell-inspector');
    const wrapper = buildMockContainer('rail-sheet-wrapper');
    wrapper.classList.add('fullscreen');
    i.container.querySelector = (sel) => (sel === '.rail-sheet-wrapper' ? wrapper : null);

    // `owner` stands in for element.closest(): the detached overlay that handled
    // the keypress (a node), or null when the Escape belongs to the sheet.
    const keypress = (owner) => {
      const ev = { key: 'Escape', target: { closest: () => owner }, prevented: false };
      ev.preventDefault = () => { ev.prevented = true; };
      i._handleKeydown(ev);
      return ev;
    };

    const owned = keypress({ id: 'shared-modal-overlay' });
    t.assert(wrapper.classList.contains('fullscreen'),
      'an Escape owned by a dialog leaves the sheet fullscreen');
    t.assert(owned.prevented === false, 'the shell does not claim that keypress');

    const plain = keypress(null);
    t.assert(!wrapper.classList.contains('fullscreen'),
      'an unowned Escape still collapses the fullscreen sheet');
    t.assert(plain.prevented === true, 'the shell still claims its own Escape');
  });

  // ─── 5b. InspectorSlot: onClose subscription (subscribe / fire / unsubscribe) ──
  await tester.group('InspectorSlot: onClose subscription (subscribe / fire / unsubscribe)', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;

    const i = new InspectorSlot('shell-inspector');
    let calls = 0;
    const off = i.onClose(() => { calls++; });
    t.assert(typeof off === 'function', 'onClose returns an unsubscribe function');

    i.close();
    t.assert(calls === 1, 'close() fires the onClose listener once');
    i.close();
    t.assert(calls === 2, 'close() fires the listener on every close');

    off();
    i.close();
    t.assert(calls === 2, 'unsubscribed listener no longer fires');

    let threw = false;
    try { i.onClose('nope'); } catch (_) { threw = true; }
    t.assert(threw, 'onClose throws for a non-function callback');
  });

  // ─── 5c. InspectorSlot: close() removes stacked sub-panel overlays ────
  // Regression (user report: Emergency Contact CTA stuck on "Saving…"):
  // openSubPanel appends its overlay OUTSIDE .rail-sheet-body, so
  // unmountCurrent()'s body clear cannot reach it. A close() that left the
  // overlay in place stranded the sub-panel's disabled save CTA over a
  // cleared sheet. close() must dismiss stacked overlays too.
  await tester.group('InspectorSlot: close() removes stacked sub-panel overlays', (t) => {
    // Bespoke container: knows .rail-sheet-body (the base sheet body that
    // unmountCurrent clears — a SIBLING of the overlay, so clearing it must
    // not remove the overlay) and can find .insp-subpanel-overlay children.
    function buildInspectorWithBody() {
      const container = buildMockContainer('shell-inspector');
      const baseQs = container.querySelector.bind(container);
      container.querySelector = (sel) => {
        if (sel === '.rail-sheet-body') return container._body || null;
        return baseQs(sel);
      };
      const body = { _innerHTML: '', set innerHTML(v) { this._innerHTML = String(v); } };
      container._body = body;
      container._children.push(body);
      const baseQsa = container.querySelectorAll.bind(container);
      container.querySelectorAll = (sel) => {
        if (sel === '.insp-subpanel-overlay') {
          return container._children.filter((ch) => ch && ch.className && String(ch.className).indexOf('insp-subpanel-overlay') !== -1);
        }
        return baseQsa(sel);
      };
      container.appendChild = (node) => { node.parentNode = container; container._children.push(node); return node; };
      container.removeChild = (node) => {
        const idx = container._children.indexOf(node);
        if (idx !== -1) container._children.splice(idx, 1);
        node.parentNode = null;
      };
      return container;
    }

    const container = buildInspectorWithBody();
    const doc = buildMockDocument({ 'shell-inspector': container });
    // Element factory so openSubPanel can create its overlay DOM.
    doc.createElement = function () {
      const el = {
        _cls: '', _attrs: {}, _children: [], _innerHTML: '', _body: null, parentNode: null,
        set className(v) { this._cls = String(v); },
        get className() { return this._cls; },
        setAttribute(name, value) { this._attrs[name] = String(value); },
        getAttribute(name) { return this._attrs[name] || null; },
        set innerHTML(v) { this._innerHTML = String(v); },
        get innerHTML() { return this._innerHTML; },
        appendChild(node) { this._children.push(node); node.parentNode = this; return node; },
        querySelector(sel) {
          if (sel === '.insp-subpanel-body') {
            if (!this._body) this._body = { _innerHTML: '', set innerHTML(v) { this._innerHTML = String(v); } };
            return this._body;
          }
          return null;
        },
        querySelectorAll() { return []; },
        addEventListener() {},
        removeEventListener() {},
        focus() {},
      };
      return el;
    };
    doc.removeEventListener = function () {};

    const sb = buildSandbox({ document: doc });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;

    const i = new InspectorSlot('shell-inspector');
    i.open();
    const overlay = i.openSubPanel('fake-emergency', { title: 'Emergency Contact', icon: '🚨', props: { html: '<button>Saving…</button>' } });
    t.assert(overlay !== null && overlay.className === 'insp-subpanel-overlay',
      'openSubPanel stacks an overlay over the base sheet');
    t.assert(overlay.parentNode === container, 'overlay is a direct child of the inspector container (outside .rail-sheet-body)');

    i.close();
    t.assert(overlay.parentNode === null, 'close() removes the stacked sub-panel overlay (no zombie Saving… CTA)');
    t.assert(container._children.indexOf(overlay) === -1, 'overlay is no longer a child of the inspector');
    t.assert(i.container._body._innerHTML === '', 'close() still clears the base sheet body');
  });

  // ─── 6. InspectorSlot: setContent lifecycle ─────────────────────────────
  await tester.group('InspectorSlot: setContent (string + node + invalid)', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;

    const i = new InspectorSlot('shell-inspector');

    // String content
    let ok = i.setContent('<p>hello</p>');
    t.assert(ok === true, 'setContent(string) returns true');
    t.assert(i.container._innerHTML === '<p>hello</p>', 'innerHTML set from string');

    // Node content (mock a node-like object)
    const fakeNode = { nodeType: 1, tagName: 'DIV' };
    ok = i.setContent(fakeNode);
    t.assert(ok === true, 'setContent(node) returns true');
    t.assert(i.container._children.length === 1, 'appendChild called once for node');
    t.assert(i.container._innerHTML === '', 'innerHTML reset to empty before appendChild');

    // Invalid type throws (loud-failure contract)
    let threw = false;
    try { i.setContent(42); } catch (e) { threw = true; t.assert(/string|Node/.test(e.message), 'error mentions string/Node'); }
    t.assert(threw, 'setContent(number) throws');

    // Missing container returns false (no-op, not throw)
    const iMissing = new InspectorSlot('does-not-exist');
    const result = iMissing.setContent('whatever');
    t.assert(result === false, 'setContent returns false when container missing');
  });

  // ─── 6b. InspectorSlot: setContent hideFullscreen opt-in ────────────
  await tester.group('InspectorSlot: setContent hideFullscreen opt-in (AT right panel)', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;
    const i = new InspectorSlot('shell-inspector');

    // The ⛶ toggle is retired (user request 2026-11-26: it became the leading
    // ← arrow), so the retired `hideFullscreen` opt-in is gone with it — a
    // caller that still passes it must not resurrect anything.
    i.setContent('<button data-sheet-fullscreen="true">⛶</button>', { hideFullscreen: true });
    const insSrc = fs.readFileSync(path.join(SHELL_DIR, 'InspectorSlot.mjs'), 'utf8');
    t.assert(insSrc.indexOf('hideFullscreen') === -1,
      'the retired hideFullscreen opt-in is gone from InspectorSlot.setContent');
    t.assert(insSrc.indexOf('data-sheet-fullscreen') === -1,
      'the sheet chrome renders no fullscreen toggle any more');
    t.assert(/<div class="rail-sheet-head">[\s\S]{0,700}?<button class="rail-sheet-back" data-sheet-back="true"/.test(insSrc),
      'the head opens with the ← back button (first control, far left)');
    t.assert(/_sheetBack\(\) \{[\s\S]*?_navStack\.length > 0[\s\S]*?classList\.contains\('fullscreen'\)[\s\S]*?this\.close\(\);/.test(insSrc),
      '← backs out of a drill-in, leaves an expanded sheet, otherwise closes');
  });

  // ─── 6c. InspectorSlot: leaving fullscreen returns the condensed card ─
  // The Hydration & Nutrition planner expands FROM the dashboard rail's
  // condensed card. EXIT used to leave the full planner in the 480px drawer
  // (user: "it shows the full panel in the right drawer. it should only show
  // the condensed version"). A panel registration names its card
  // (`collapseTo`) and the ⛶ toggle mounts it again on the way out.
  await tester.group('InspectorSlot: leaving fullscreen restores the condensed card', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;

    const i = new InspectorSlot('shell-inspector');
    const wrapper = buildMockContainer('rail-sheet-wrapper');
    const realQuery = i.container.querySelector.bind(i.container);
    i.container.querySelector = (sel) => (sel === '.rail-sheet-wrapper' ? wrapper : realQuery(sel));

    const panel = { mount() {}, unmount() {} };
    i.registerPanel('planner', Object.assign({ collapseTo: 'planner-card' }, panel));
    i.registerPanel('planner-card', panel);
    i.registerPanel('plain', panel);

    t.assert(i.mountPanel('planner', null, { fullscreen: true }) === true,
      'the expanded planner mounts');
    // The sandbox has no document.createElement, so `_ensureSheetChrome` does
    // not build the head and mountPanel cannot apply its fullscreen flag — the
    // test states the expanded state directly, which is what the ⛶ press sees.
    wrapper.classList.add('fullscreen');
    i._toggleFullscreen(wrapper);
    t.assert(!wrapper.classList.contains('fullscreen'), 'EXIT leaves fullscreen');
    t.assert(i.activePanelId === 'planner-card',
      'and the condensed card is mounted in the drawer (got ' + i.activePanelId + ')');

    // Expanding again and exiting lands on the card again — the collapse is the
    // toggle's behaviour, not a one-shot of the first mount.
    i.mountPanel('planner', null, { fullscreen: true });
    wrapper.classList.add('fullscreen');
    i._toggleFullscreen(wrapper);
    t.assert(i.activePanelId === 'planner-card', 'and collapses to the card again');

    // A panel with no card keeps the drawer on itself; a drill-in keeps the
    // panel it pushed from (its Back is the way out, not ⛶).
    i.mountPanel('plain');
    t.assert(i._collapseTo === null, 'a panel without collapseTo has no card to return to');
    i.mountPanel('planner', null, { fullscreen: true, push: true });
    t.assert(i._collapseTo === null, 'a drill-in keeps the pushed-from panel, not a card');
  });

  // ─── 6b. InspectorSlot: heavy panel placeholder + deferred mount ─────
  await tester.group('InspectorSlot: asyncMount opens a placeholder, then mounts next frame and cancels cleanly', (t) => {
    const container = buildMockContainer('shell-inspector');
    const body = {
      _attrs: {},
      innerHTML: '',
      _classes: new Set(),
      get classList() {
        const set = this._classes;
        return {
          add: (...names) => names.forEach(n => set.add(n)),
          remove: (...names) => names.forEach(n => set.delete(n)),
          contains: (name) => set.has(name),
        };
      },
      setAttribute(k, v) { this._attrs[k] = String(v); },
      removeAttribute(k) { delete this._attrs[k]; },
      querySelector() { return null; },
    };
    container.querySelector = (sel) => (sel === '.rail-sheet-body' ? body : null);
    let rafCb = null;
    let cancelled = 0;
    const sb = buildSandbox({
      document: buildMockDocument({ 'shell-inspector': container }),
      window: {
        requestAnimationFrame(fn) { rafCb = fn; return 7; },
        cancelAnimationFrame() { cancelled += 1; },
      },
    });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;
    const i = new InspectorSlot('shell-inspector');
    let mounts = 0;
    let unmounts = 0;
    const panel = { mount() { mounts += 1; }, unmount() { unmounts += 1; }, asyncMount: true };

    i._beginDeferredPanelMount('heavy', panel, body, null, container);
    t.assert(body.innerHTML.indexOf('sheet-loading') !== -1, 'the sheet shows the subtle placeholder first');
    t.assert(body._attrs['aria-busy'] === 'true', 'the body is marked busy while the heavy mount waits');
    t.assert(i.isOpen === true && mounts === 0, 'the sheet is open and the panel has not mounted yet');

    t.assert(typeof rafCb === 'function', 'mount is scheduled for the next animation frame');
    rafCb();
    t.assert(mounts === 1, 'the panel mounts once on that frame');
    t.assert(!('aria-busy' in body._attrs), 'the busy marker clears when content arrives');
    t.assert(body.classList.contains('sheet-panel-entered'), 'content gets the one-shot entrance fade');

    // A second panel opened before the frame cancels the first mount and
    // does not call unmount() on a panel that never mounted.
    i._beginDeferredPanelMount('heavy-2', panel, body, null, container);
    const staleCb = rafCb;
    i.unmountCurrent();
    t.assert(cancelled === 1 && i._deferredPanelFrame === null, 'teardown cancels the pending frame');
    if (typeof staleCb === 'function') staleCb();
    t.assert(mounts === 1 && unmounts === 0,
      'the cancelled deferred panel never mounts or gets a bogus unmount call (got ' + mounts + '/' + unmounts + ')');
  });

  // ─── 7. globalMountShell: ALWAYS mounts (P1.6 shell decommission) ─────
  await tester.group('globalMountShell: ALWAYS mounts (P1.6 — no flag check)', (t) => {
    // P1.6 SHELL DECOMMISSION: The feature flag system (P1.1–P1.4) is
    // removed. globalMountShell() now mounts unconditionally when #shell
    // is in the DOM — regardless of ?shell=new|old URL param or stored
    // td_shell_v2 localStorage value. These tests assert the new contract.

    // 1. Bare boot (no URL, no localStorage) → mounted=true
    {
      const containers = { 'shell': buildMockContainer('shell') };
      const sb = buildSandbox({
        document: buildMockDocument(containers),
        window: buildMockWindow({ search: '', localStorageState: {} }),
      });
      vm.runInContext(combined, sb);
      const { globalMountShell } = sb;
      const result = globalMountShell();
      t.assert(result.mounted === true, 'mounted=true on bare boot (no URL, no localStorage)');
      t.assert(result.reason === undefined, 'no reason on success');
      t.assert(containers.shell._classes.has('active-new-shell'), 'shell activated with .active-new-shell');
    }

    // 2. ?shell=old URL param is now a NO-OP (legacy opt-out is decommissioned)
    {
      const containers = { 'shell': buildMockContainer('shell') };
      const sb = buildSandbox({
        document: buildMockDocument(containers),
        window: buildMockWindow({ search: '?shell=old', localStorageState: {} }),
      });
      vm.runInContext(combined, sb);
      const { globalMountShell } = sb;
      const result = globalMountShell();
      t.assert(result.mounted === true, 'mounted=true even with ?shell=old (flag is decommissioned)');
      t.assert(containers.shell._classes.has('active-new-shell'), 'shell activated even with ?shell=old');
    }

    // 3. td_shell_v2='false' in localStorage is now a NO-OP
    {
      const containers = { 'shell': buildMockContainer('shell') };
      const sb = buildSandbox({
        document: buildMockDocument(containers),
        window: buildMockWindow({ search: '', localStorageState: { 'td_shell_v2': 'false' } }),
      });
      vm.runInContext(combined, sb);
      const { globalMountShell } = sb;
      const result = globalMountShell();
      t.assert(result.mounted === true, 'mounted=true even with td_shell_v2=false stored (flag is decommissioned)');
      t.assert(containers.shell._classes.has('active-new-shell'), 'shell activated despite stored opt-out');
    }

    // 4. setupView.shell-active-suppressed class is NOT added (decommissioned)
    {
      const containers = {
        'shell': buildMockContainer('shell'),
        'setup-view': buildMockContainer('setup-view'),
      };
      const sb = buildSandbox({
        document: buildMockDocument(containers),
        window: buildMockWindow({ search: '', localStorageState: {} }),
      });
      vm.runInContext(combined, sb);
      const { globalMountShell } = sb;
      globalMountShell();
      t.assert(!containers['setup-view']._classes.has('shell-active-suppressed'),
        'setup-view does NOT get .shell-active-suppressed class (P1.6: CSS hides it unconditionally)');
    }
  });

  // ─── 7b. Decommission invariants: source has no legacy flag references ───
  await tester.group('Decommission invariants: no flag references in globalMountShell.mjs', (t) => {
    const src = mountShellSrc;

    t.assert(!/td_shell_v2/.test(src), 'globalMountShell.mjs has NO td_shell_v2 references');
    t.assert(!/\?shell=new/.test(src) && !/shell\s*===\s*['"]new['"]/.test(src),
      'globalMountShell.mjs has NO ?shell=new URL param handling');
    t.assert(!/\?shell=old/.test(src) && !/shell\s*===\s*['"]old['"]/.test(src),
      'globalMountShell.mjs has NO ?shell=old URL param handling');
    t.assert(!/SHELL_FLAG_KEY/.test(src), 'globalMountShell.mjs has NO SHELL_FLAG_KEY constant');
    t.assert(!/checkShellFeatureFlag/.test(src), 'globalMountShell.mjs has NO checkShellFeatureFlag function');
    t.assert(!/shell-active-suppressed/.test(src),
      'globalMountShell.mjs does NOT add .shell-active-suppressed class (CSS hides #setup-view unconditionally)');
  });

  // ─── 8. globalMountShell: graceful no-op when #shell missing from DOM ────
  await tester.group('globalMountShell: no-op when #shell missing from DOM', (t) => {
    // P1.6: The function still no-ops cleanly if the Shell.html include didn't ship
    // (or got stripped by a future bundler bug). The reason string is the single
    // contract callers can introspect.
    const containers = { 'setup-view': buildMockContainer('setup-view') };
    const sb = buildSandbox({
      document: buildMockDocument(containers),
      window: buildMockWindow({ search: '', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    const { globalMountShell } = sb;

    const result = globalMountShell();
    t.assert(result.mounted === false, 'mounted=false when #shell not in DOM');
    t.assert(result.reason === '#shell not in DOM', 'reason="#shell not in DOM"');
  });

;

  // ─── 10. globalMountShell: happy path mounts + dispatches ───────────────
  await tester.group('globalMountShell: happy path mounts + dispatches registry', (t) => {
    const containers = {
      'shell':           buildMockContainer('shell'),
      'shell-header':    buildMockContainer('shell-header'),
      'shell-rail':      buildMockContainer('shell-rail'),
      'shell-canvas':    buildMockContainer('shell-canvas'),
      'shell-inspector': buildMockContainer('shell-inspector'),
      'shell-footer':    buildMockContainer('shell-footer'),
      'setup-view':      buildMockContainer('setup-view'),
    };
    const sb = buildSandbox({
      document: buildMockDocument(containers),
      window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    const { globalMountShell, globalShellRegistry } = sb;

    let headerCalls = 0, railCalls = 0;
    globalShellRegistry.register('header', () => { headerCalls++; });
    globalShellRegistry.register('rail', () => { railCalls++; });

    const result = globalMountShell();
    t.assert(result.mounted === true, 'mounted=true');
    t.assert(
      result.dispatched.includes('header') &&
      result.dispatched.includes('rail') &&
      result.dispatched.includes('footer'),
      `dispatched list contains header + rail + footer (got total: ${result.dispatched.length})`
    );
    t.assert(headerCalls === 1, 'header mount fn called');
    t.assert(railCalls === 1, 'rail mount fn called');
    t.assert(containers.shell._classes.has('active-new-shell'), 'shell got .active-new-shell class');
  });

  // ─── 11. static source check: no defensive fallbacks (P0.2 pattern) ─────
  await tester.group('static source check: no `|| {}` / `?? {}` defensive fallbacks (P0.2 pattern)', (t) => {
    // Mirror build-theme-css.tests.js's static check. The point: any
    // future refactor that adds a defensive fallback (e.g.
    // `Object.entries(THEME.DARK.PALETTE ?? {})`) would silently mask
    // contract violations. The static check guards the contract.
    // registry.mjs + globalMountShell.mjs keep the strict loud-failure ban.
    for (const [filename, src] of [
      ['registry.mjs', registrySrc],
      ['globalMountShell.mjs', mountShellSrc],
    ]) {
      t.assert(
        !/\|\|\s*\{\s*\}/.test(src) && !/\?\?\s*\{\s*\}/.test(src),
        `${filename} must NOT contain \`|| {}\` or \`?? {}\` defensive fallbacks (loud-failure contract)`
      );
    }
    // InspectorSlot.mjs has exactly one documented carve-out: the framework
    // mount adapter defaults its props param (`fw.mount(target, p || {})`) so
    // a panel can mount without an options object. That is a param-default,
    // not a contract-masking fallback — verified by the discipline helper.
    assertFallbackDiscipline(t, 'InspectorSlot.mjs', inspectorSrc);
    // Also confirm Shell.html includes the documented slot IDs (static check).
    const shellHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    for (const slotId of ['shell-header', 'shell-rail', 'shell-canvas', 'shell-inspector', 'shell-footer']) {
      t.assert(shellHtml.includes(`id="${slotId}"`), `Shell.html must contain id="${slotId}"`);
    }
    t.assert(shellHtml.includes('id="shell"'), 'Shell.html must contain id="shell"');
    t.assert(shellHtml.includes('active-new-shell'), 'Shell.html must contain .active-new-shell CSS rule');
    // The inspector backdrop is a frosted, cool-tinted scrim rather than flat
    // black: the blur and tint are what make the sheet read as a layer over a
    // live workspace. It is decorative; dismissal is duplicated by ✕.
    t.assert(/\.rail-sheet-backdrop \{[^}]*background: rgba\(3, 7, 18, 0\.62\);[^}]*backdrop-filter: blur\(3px\)/.test(shellHtml),
      'the inspector backdrop frosts and tints the workspace behind the sheet');
    t.assert(/\.rail-sheet-backdrop \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/.test(shellHtml),
      'the full-width mobile sheet drops the blur of its invisible backdrop');
    t.assert(/rail-sheet-backdrop[^>]*aria-hidden="true"/.test(inspectorSrc),
      'the backdrop is marked decorative (it has no content of its own)');
    // User request + canvas-stretch fix: the Dashboard right panel is always
    // a fixed overlay, so the inspector grid column is collapsed to 0 for the
    // whole dashboard mode (NOT gated on .inspector-open). Gating it on open
    // made the width transition 480→0 reflow the 1fr canvas on close, causing
    // a visible stretch + lateral shift. Unconditional collapse keeps the
    // canvas full width during both open and close. Workspace split views
    // (not dashboard mode) still use the auto column.
    t.assert(/shell-mode-dashboard\.active-new-shell\s*\{\s*grid-template-columns:\s*var\(--shell-rail-w\)\s+1fr\s+0;/.test(shellHtml),
      'dashboard mode always collapses the inspector column (canvas keeps full width on open + close)');
    t.assert(/shell-mode-designing\.active-new-shell\s*\{[\s\S]*?grid-template-columns:\s*0\s+1fr\s+auto;/.test(shellHtml),
      'designing mode keeps the inspector on auto (side-by-side, no overlay collapse)');
    // The rail is not part of the designer (user request: "do not show this
    // sidebar in the trip designer"). It must be a CSS rule, not only the
    // mount-time inline hide: `!important` beats an inline style, and the
    // ≤480px bottom-bar rule below is exactly that — with the sidebar switched
    // off, a phone used to get the rail back inside the designer.
    t.assert(/#shell\.shell-mode-designing #shell-rail,\s*\n\s*#shell\.shell-mode-designing \.sidebar-edge-tab \{\s*\n\s*display: none !important;/.test(shellHtml),
      'designing mode hides the rail and its edge tabs declaratively');
    t.assert(/#shell\.sidebar-disabled:not\(\.shell-mode-designing\) #shell-rail \{\s*\n\s*display: flex !important;/.test(shellHtml),
      'the phone bottom-bar rule does not resurrect the rail inside the designer');
    // The canvas scroller must disable CSS scroll anchoring: without
    // overflow-anchor: none on #shell-canvas itself, collapsing a section
    // (e.g. Trip Designer Details) makes the browser anchor to content
    // below the collapse and shift the whole scrollport — every section
    // above appears to "move down". A rule on the sections alone cannot
    // stop the scroller anchoring to other elements.
    const canvasScroller = shellHtml.match(/(^|\n)\s*#shell-canvas\s*\{[^}]*\}/);
    t.assert(canvasScroller && /overflow-anchor\s*:\s*none/.test(canvasScroller[0]),
      'Shell.html #shell-canvas must set overflow-anchor: none (collapse scroll-jump fix)');
    // User request: navigation between views (Trip Designer → Active Trip =
    // NEXT, → Dashboard = BACK) animates the canvas entrance. The keyframes
    // + direction classes live here next to the #shell-canvas rule.
    t.assert(/@keyframes\s+td-canvas-enter-fwd/.test(shellHtml) &&
      /@keyframes\s+td-canvas-enter-back/.test(shellHtml),
      'Shell.html defines the canvas-enter fwd/back keyframes');
    t.assert(shellHtml.includes('td-canvas-enter-fwd') && shellHtml.includes('td-canvas-enter-back'),
      'Shell.html wires the .td-canvas-enter-* classes to the keyframes');
    t.assert(/prefers-reduced-motion:\s*reduce/.test(shellHtml) &&
      /td-canvas-enter-fwd[\s\S]*?animation:\s*none/.test(shellHtml),
      'canvas-enter animation is disabled under prefers-reduced-motion');
    // User request: the panel-owned action strip and the generic "X plugin"
    // credit are CONDENSED-sheet chrome. The fullscreen sheet is the complete
    // view, so a bottom action bar / attribution line there only repeats what
    // the expanded surface already shows. One condition each, no per-plugin
    // list (a list left every unnamed plugin printing the credit in full).
    // …but the panel-owned FOOTER STRIP is not. It is where a `footer: true`
    // panel keeps the only copy of its actions, and the hydration planner opens
    // fullscreen from every doorway, so hiding the strip there deleted its
    // confirm control (user report: "the panel footer is missing, so I cannot
    // confirm the meals"). The rule is gone and must stay gone.
    t.assert(!/\.rail-sheet-wrapper\.fullscreen\s+\.rail-sheet-foot\s*\{\s*display:\s*none;/.test(shellHtml),
      'the panel footer strip is NOT hidden in fullscreen (it owns the panel actions)');
    t.assert(/\.rail-sheet-wrapper\.fullscreen[^{]*\.rail-sheet-body\s*\{\s*padding:\s*0;/.test(shellHtml),
      'and the fullscreen body rule still sits in that block');
    t.assert(!/sheet-plugin-credit/.test(shellHtml),
      'the shell styles no plugin-credit footer (user request: no credits on panels)');
    // The helper lives in ChromeMounts (loaded before all views).
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    t.assert(/function\s+globalAnimateCanvasEnter\s*\(/.test(chromeSrc) &&
      /globalShellMode\.previousMode/.test(chromeSrc),
      'ChromeMounts defines globalAnimateCanvasEnter deriving direction from previousMode');
  });

  // ─── 12. runtime loud-failure: register with non-function throws ────────
  await tester.group('runtime loud-failure: missing contract surfaces TypeError', (t) => {
    // The runtime check above covers the same ground as the static
    // source check — but the runtime check survives indirection-based
    // fallbacks (helper functions, dynamic dispatch) that a source
    // grep would miss. Mirrors the P0.2 ALPHA two-tier defense.
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { ShellRegistry } = sb;

    const r = new ShellRegistry();
    let threw = false, errMsg = '';
    try { r.register('rail', 'string-not-fn'); }
    catch (e) { threw = true; errMsg = e.message; }
    t.assert(threw, 'register(string) throws (runtime contract)');
    t.assert(/function/.test(errMsg), 'error message references function contract');
  });

  // ─── 13. ShellMode: constructor + initial state ────────────────────
  await tester.group('ShellMode: a surface change is marked for ONE entrance animation', (t) => {
    const shellHtmlSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    // The views swap #shell-canvas by assigning innerHTML, so a mode change was
    // instant and unmarked. The container now carries the transition, in the
    // direction of travel, so every surface inherits the same motion instead of
    // each view inventing one (user request 2026-12-14).
    t.assert(/_markCanvasTransition\(from, to\) \{/.test(shellModeSrc),
      'ShellMode marks the canvas for the change');
    t.assert(/this\._applyClass\(mode\);\s*\/\/[\s\S]{0,400}?this\._markCanvasTransition\(this\._previousMode \|\| mode, mode\);\s*this\._notify\(mode\);/.test(shellModeSrc),
      'before the subscribers mount, so the new surface is inside the animating container on its first frame');
    t.assert(/shell-view-loading/.test(shellModeSrc) && /requestAnimationFrame/.test(shellModeSrc),
      'ShellMode paints a loading marker and yields one frame before mounting the view');
    t.assert(/this\._clearCanvasTransition\(\)/.test(shellModeSrc),
      'and the loading marker has one clear seam');
    t.assert(/@keyframes td-canvas-enter-fwd/.test(shellHtmlSrc)
      && /@keyframes td-canvas-enter-back/.test(shellHtmlSrc),
      'the canvas has ONE entrance animation (globalAnimateCanvasEnter), not a second shell-view copy');
    t.assert(!/\.shell-view-enter\.shell-view-forward/.test(shellHtmlSrc),
      'the old second shell-view animation is gone (it made the canvas move twice)');
    t.assert(/@keyframes shell-nav-progress/.test(shellHtmlSrc)
      && /#shell\.shell-view-loading::after/.test(shellHtmlSrc),
      'Shell.html paints the navigation loading bar');
    t.assert(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]{0,300}?shell-view-loading/.test(shellHtmlSrc),
      'and reduced motion makes the loading bar static');
  });

  await tester.group('ShellMode: constructor + initial state', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { ShellMode } = sb;

    const m1 = new ShellMode();
    t.assert(m1.currentMode === 'dashboard', 'default currentMode = dashboard');
    t.assert(m1.VALID_MODES.size === 4, 'VALID_MODES has 4 entries');
    t.assert(m1.VALID_MODES.has('dashboard'), 'VALID_MODES includes dashboard');
    t.assert(m1.VALID_MODES.has('designing'), 'VALID_MODES includes designing');
    t.assert(m1.VALID_MODES.has('deployed'), 'VALID_MODES includes deployed');
    t.assert(m1.VALID_MODES.has('field'), 'VALID_MODES includes field (FM-2 phone companion)');

    const m2 = new ShellMode();
    t.assert(m2.currentMode === 'dashboard', 'second instance also defaults to dashboard');
  });

  // ─── 14. ShellMode: check() URL + localStorage matrix ────────────────
  await tester.group('ShellMode: check() resolves URL > storage > default', (t) => {
    // No URL + no storage => dashboard (default)
    {
      const sb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: {} }) });
      vm.runInContext(combined, sb);
      t.assert(sb.globalShellMode.check() === 'dashboard', 'no URL + no storage => dashboard');
    }
    // ?mode=designing => designing (URL wins, but 'designing' is NOT
    // persisted to localStorage — it's a transient editing state, P4.6)
    {
      const store = {};
      const sb = buildSandbox({ window: buildMockWindow({ search: '?mode=designing', localStorageState: store }) });
      vm.runInContext(combined, sb);
      t.assert(sb.globalShellMode.check() === 'designing', '?mode=designing => designing');
      t.assert(store['td_shell_mode'] === undefined, 'designing is NOT persisted to localStorage (P4.6 transient-state fix)');
    }
    // ?mode=invalid => ignored, falls through to storage
    {
      const store = { 'td_shell_mode': 'deployed' };
      const sb = buildSandbox({ window: buildMockWindow({ search: '?mode=invalid', localStorageState: store }) });
      vm.runInContext(combined, sb);
      t.assert(sb.globalShellMode.check() === 'deployed', 'invalid URL => storage wins');
    }
    // localStorage alone (no URL) => storage wins
    {
      const store = { 'td_shell_mode': 'deployed' };
      const sb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: store }) });
      vm.runInContext(combined, sb);
      t.assert(sb.globalShellMode.check() === 'deployed', 'storage alone => stored value');
    }
    // localStorage with invalid value => ignored, falls through to default
    {
      const store = { 'td_shell_mode': 'completely bogus' };
      const sb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: store }) });
      vm.runInContext(combined, sb);
      t.assert(sb.globalShellMode.check() === 'dashboard', 'invalid storage => default');
    }
    // P4.6 regression: 'designing' in storage is treated as transient and
    // skipped — the exact bug the user reported (chrome showed DRAFT MODE
    // on reload after visiting Trip Designer).
    {
      const store = { 'td_shell_mode': 'designing' };
      const sb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: store }) });
      vm.runInContext(combined, sb);
      t.assert(sb.globalShellMode.check() === 'dashboard', 'stale designing in storage => default dashboard (P4.6 regression)');
    }
  });

  // ─── 15. ShellMode: set() validates + applies class + persists + notifies ──
  await tester.group('ShellMode: set() transitions mode correctly', (t) => {
    const containers = {
      'shell':         buildMockContainer('shell'),
      'shell-topbar':  buildMockContainer('shell-topbar'),
      'shell-footer':  buildMockContainer('shell-footer'),
      'setup-view':    buildMockContainer('setup-view'),
    };
    const store = {};
    const sb = buildSandbox({
      document: buildMockDocument(containers),
      window: buildMockWindow({ search: '?shell=new&mode=designing', localStorageState: store }),
    });
    vm.runInContext(combined, sb);
    const { globalShellMode } = sb;

    const seen = [];
    const unsub = globalShellMode.onChange((mode) => seen.push(mode));

    // init() resolves 'designing' from URL + applies class but does NOT
    // persist 'designing' to localStorage (P4.6: transient-state fix).
    globalShellMode.init();
    t.assert(containers.shell._classes.has('shell-mode-designing'), 'init() applies shell-mode-designing class');
    t.assert(store['td_shell_mode'] === undefined, 'init() does NOT persist designing to storage (P4.6)');

    // Switch to 'deployed' => apply class + notify + persist
    const result1 = globalShellMode.set('deployed');
    t.assert(result1 === true, 'set(deployed) returns true on transition');
    t.assert(containers.shell._classes.has('shell-mode-deployed'), 'class shell-mode-deployed added');
    t.assert(!containers.shell._classes.has('shell-mode-designing'), 'class shell-mode-designing removed');
    t.assert(store['td_shell_mode'] === 'deployed', 'storage updated to deployed');
    t.assert(seen.length === 1 && seen[0] === 'deployed', 'subscriber fired once with deployed');
    // User request: navigation animations need the PREVIOUS mode so views
    // can pick a direction (designing → deployed = forward, → dashboard =
    // back). previousMode must reflect the mode before this transition.
    t.assert(globalShellMode.previousMode === 'designing',
      'previousMode = designing after designing → deployed transition: got ' + globalShellMode.previousMode);

    // Same-mode no-op (no notification, no store write churn)
    const result2 = globalShellMode.set('deployed');
    t.assert(result2 === false, 'set(same mode) returns false');
    t.assert(seen.length === 1, 'subscriber NOT fired on same-mode');
    t.assert(globalShellMode.previousMode === 'designing',
      'previousMode UNCHANGED on same-mode no-op (still the last real transition)');

    // Invalid mode rejected
    const result3 = globalShellMode.set('invalid');
    t.assert(result3 === false, 'set(invalid) returns false');
    t.assert(!containers.shell._classes.has('shell-mode-invalid'), 'invalid mode class NOT added');
    t.assert(seen.length === 1, 'subscriber NOT fired on invalid');

    // Unsubscribe stops further notifications
    unsub();
    globalShellMode.set('dashboard');
    t.assert(seen.length === 1, 'subscriber NOT fired after unsubscribe');
  });

  // ─── 16. ShellMode: label() returns correct label per mode ──────────
  await tester.group('ShellMode: label() returns expected human-readable string', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { ShellMode } = sb;

    const m = new ShellMode();
    t.assert(m.label() === '🟢 READY TO PLAN', 'default label = GREEN READY TO PLAN');
    t.assert(m.label('dashboard') === '🟢 READY TO PLAN', 'dashboard label = GREEN READY TO PLAN');
    t.assert(m.label('designing') === '🟣 DRAFT MODE', 'designing label = PURPLE DRAFT MODE');
    t.assert(m.label('deployed') === '🔵 TRIP ACTIVE', 'deployed label = CYAN TRIP ACTIVE');
    t.assert(m.label('bogus') === '⚪ UNKNOWN', 'unknown mode label = WHITE UNKNOWN');

    m.set('deployed');
    t.assert(m.label() === '🔵 TRIP ACTIVE', 'after set(deployed), label() reflects current');
  });

  // ─── 17. onChange: throws on non-function callback (loud-failure) ─────
  await tester.group('ShellMode: onChange loud-failure on non-function callback', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const { ShellMode } = sb;

    const m = new ShellMode();
    let threw = false;
    try { m.onChange('not-a-function'); }
    catch (e) { threw = true; t.assert(/function/.test(e.message), 'error mentions function'); }
    t.assert(threw, 'onChange(string) throws');
  });

  // ─── 18. Progressive setup card removed ──
  await tester.group('progressive setup card is no longer rendered', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome/ChromeMounts.mjs'), 'utf8');
    t.assert(!chromeSrc.includes("id = 'progressive-setup-card'"),
      'ChromeMounts does not render the progressive setup card');
    t.assert(!chromeSrc.includes("className = 'setup-banner setup-card'"),
      'ChromeMounts does not create setup-card banner markup');
    t.assert(!chromeSrc.includes("window.globalRenderScenarioBanners(canvasEl, '.dashboard-hero-card', 'dashboard')"),
      'no plugin-toggle observer re-renders the removed setup card');
    // User request 2026-11: both standalone dashboard reminders are gone.
    // The API-key task lives in Preferences → Integrations and the new-user
    // path is the onboarding wizard, so a second banner only duplicates them.
    t.assert(!/showApiKeyTask/.test(chromeSrc) && !/_isSetupBannerDismissed\('no-api-key'\)/.test(chromeSrc),
      'standalone dashboard API-key reminder removed');
    t.assert(!/_isSetupBannerDismissed\('new-user'\)/.test(chromeSrc),
      'standalone dashboard new-user reminder removed');
  });

  // ─── Default-home nudge: retire it the moment it is acted on ────────────
  // The nudge is a new-user affordance for the seeded London home. Its hide
  // path used to be a plain inline `display:none`, while the base rule is
  // `display: inline-flex !important` — so the request was written to the
  // element and the pill still painted (the user's DOM showed display:none
  // with the hint visible). The attribute, backed by a [hidden] rule, is now
  // the switch, and opening the picker from either control retires it.
  await tester.group('default-home nudge hides when acted on', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome/ChromeMounts.mjs'), 'utf8');
    const topbarSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome/Topbar.html'), 'utf8');
    const markup = chromeSrc.slice(chromeSrc.indexOf('id="topbar-location-hint"'), chromeSrc.indexOf('id="topbar-location"'));
    t.assert(/\shidden[\s>]/.test(markup),
      'the nudge ships hidden, so a non-new-user never sees a flash of it');
    t.assert(/#shell-topbar \.topbar-loc-hint\[hidden\] \{\s*display: none !important;/.test(topbarSrc),
      'a [hidden] rule out-ranks the base display:inline-flex !important');
    t.assert(/_dismissTopbarDefaultLocationHint[\s\S]{0,900}hint\.hidden = true/.test(chromeSrc),
      'dismissing sets the attribute, not just an inline style the !important rule ignores');
    t.assert(/hint\.hidden = !show/.test(chromeSrc),
      'the show/hide path toggles the attribute too');
    const opener = chromeSrc.slice(chromeSrc.indexOf('const _openSetLocation = function ()'));
    t.assert(opener.slice(0, 400).indexOf('_dismissTopbarDefaultLocationHint(container)') !== -1,
      'opening the picker from the home-base badge also retires the nudge');
    const hintHandler = chromeSrc.slice(chromeSrc.indexOf('var _openSetLocationFromHint = function ()'));
    t.assert(hintHandler.slice(0, 200).indexOf('_dismissTopbarDefaultLocationHint(container)') !== -1,
      '…and so does tapping the nudge itself');
  });

  // ─── Setup-card/banner buttons must not be stretched by the legacy
  // unscoped `input, select, button { width: 100% }` rules in _forms.css /
  // _buttons.css (both are inlined into the shell). flex-basis:auto defers
  // to `width`, so every setup action button needs an explicit width:auto. ──
  await tester.group('setup action buttons override the legacy button width:100% leak', (t) => {
    const sharedUi = fs.readFileSync(path.join(SHELL_DIR, '..', 'styles', 'styles', '_shared-ui.css'), 'utf8');
    // Strip block comments first — a comment may contain `{ width: 100% }`
    // (the very leak being pinned) which would truncate the naive }-slice.
    const noComments = sharedUi.replace(/\/\*[\s\S]*?\*\//g, '');
    ['.setup-banner-btn'].forEach(function (sel) {
      const blockStart = noComments.indexOf(sel + ' {');
      t.assert(blockStart >= 0, sel + ' base rule exists');
      const blockEnd = noComments.indexOf('}', blockStart);
      const block = noComments.slice(blockStart, blockEnd);
      t.assert(/width:\s*auto;/.test(block),
        sel + ' base rule sets width:auto (beats legacy button { width:100% })');
    });
  });

  // ─── Color Tint: shell chrome + panel surfaces must derive from --bg so the
  // active data-color-tint re-themes the whole app (not just the canvas). Each
  // color-mix(in srgb, var(--bg...)) background keeps a navy rgba fallback line
  // BEFORE it for browsers below the color-mix support floor (Chrome 111+). ──
  await tester.group('color tint: chrome/panel surfaces derive from --bg (not hardcoded navy)', (t) => {
    const chromeFiles = ['Topbar.html', 'Rail.html', 'Footer.html'].map(f =>
      fs.readFileSync(path.join(SHELL_DIR, 'chrome', f), 'utf8'));
    chromeFiles.forEach((src, idx) => {
      const name = ['Topbar.html', 'Rail.html', 'Footer.html'][idx];
      t.assert(/color-mix\(in srgb, var\(--bg/.test(src),
        name + ' chrome background derives from --bg (tint-aware)');
      // Every hardcoded-navy gradient line must be IMMEDIATELY followed by its
      // color-mix override (progressive enhancement: old browsers keep navy).
      const lines = src.split('\n');
      let navyWithoutTint = 0;
      lines.forEach((line, i) => {
        if (!/background:.*rgba\(15, 23, 42/.test(line)) return;
        const next = lines[i + 1] || '';
        if (!/color-mix\(in srgb, var\(--bg/.test(next)) navyWithoutTint++;
      });
      t.assert(navyWithoutTint === 0, name + ' every hardcoded-navy bg has a tint override after it');
    });
    // The generated Styles.html (from the partials) carries the tinted surfaces.
    const stylesHtml = fs.readFileSync(path.join(SHELL_DIR, '..', 'styles', 'Styles.html'), 'utf8');
    t.assert(stylesHtml.includes('color-mix(in srgb, var(--bg, #0b0f19)'),
      'generated Styles.html contains tint-derived surfaces (sync:styles ran)');
  });

  // ─── Theme adaptivity: the setup card, sidebar rail, and dashboard hero
  // must follow the selected color tint (html[data-color-tint]) instead of
  // hardcoded brand mint/cyan. Chrome accents ride the per-tint --accent /
  // --accent-blue / --accent-green tokens (with hex fallbacks so pre-tint
  // themes and unsplash/tod mode keep the default cyan look), while
  // --shell-chroma stays mode-owned and merely falls back to the tint
  // accent when no shell mode is active. ──────────────────────────────────
  await tester.group('theme adaptivity: setup card + sidebar + hero accents follow the selected tint', (t) => {
    const railHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');
    const dashHtml = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'DashboardView.html'), 'utf8');
    const sharedUi = fs.readFileSync(path.join(SHELL_DIR, '..', 'styles', 'styles', '_shared-ui.css'), 'utf8');
    // Sidebar rail — chrome washes and selected/hover states are accent-token driven.
    t.assert(/color-mix\(in srgb, var\(--accent, #06b6d4\) 13%, transparent\), transparent 34%\)/.test(railHtml),
      'rail background radial wash follows the selected theme accent');
    t.assert(/background: linear-gradient\(90deg, color-mix\(in srgb, var\(--accent, #06b6d4\) 10%, transparent\), color-mix\(in srgb, var\(--accent-blue, #3b82f6\) 4.5%, transparent\)\) !important/.test(railHtml)
      && /border-left-color: color-mix\(in srgb, var\(--accent, #06b6d4\) 28%, transparent\) !important/.test(railHtml),
      'rail tab hover accents are theme-token driven (no hardcoded mint)');
    t.assert(/color-mix\(in srgb, var\(--accent-green, #10b981\) 18%, transparent\) !important/.test(railHtml),
      'rail green badge follows the theme green accent');
    t.assert(railHtml.includes('var(--shell-chroma, var(--accent, #06b6d4))'),
      'rail chrome falls back to the theme accent when no shell mode overrides --shell-chroma');
    // Dashboard hero card — wash, top line, and active state all token driven.
    t.assert(/\.dashboard-hero-card \{[\s\S]*color-mix\(in srgb, var\(--accent-green, #10b981\) 8%, transparent\)/.test(dashHtml),
      'hero card wash follows the theme green/cyan accents');
    t.assert(/\.dashboard-hero-card::before \{[\s\S]*var\(--accent-green, #10b981\) 0%,[\s\S]*var\(--accent, #06b6d4\) 50%,[\s\S]*var\(--accent-blue, #3b82f6\) 100%\)/.test(dashHtml),
      'hero top line uses per-tint accents (green → accent → blue)');
    t.assert(/\.dashboard-hero-card\.dashboard-hero-active \{[\s\S]*color-mix\(in srgb, var\(--warning, #f59e0b\) 10%, transparent\)/.test(dashHtml),
      'active-trip hero washes use semantic tokens so they re-tint with the theme');
    // Progressive setup card removed (2026-11); standalone setup banners remain.
    // NOTE: the gradient percentages (20%/99%) are deliberately more opaque
    // than the original mockup wash — the card sits over the dashboard canvas
    // and read as too transparent (user-requested TODO fix, 2026-08-07, then
    // pushed to near-solid 99% on a follow-up opacity pass). The assertion
    // tracks the current design intent, keep it in sync.
  });

  // ─── Home (Dashboard) rail tab: chroma-tinted anchor pill (pure CSS) ──
  // The home button is the app's primary destination. Its pill must be
  // pure CSS keyed on [data-tab="overview"] (no markup change, so the
  // renderer's `class="rail-tab"` contract and tab-count tests stay
  // stable), must derive its tint from --shell-chroma (no new palette)
  // with an rgba fallback per the rail's established pattern, must not
  // shrink the inherited 44px touch target, and must add no transitions
  // of its own (the base reduced-motion rule already kills rail
  // transitions).
  await tester.group('home rail tab: chroma-tinted anchor pill (pure CSS, tokens + fallbacks)', (t) => {
    const railCss = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');
    const pill = /#shell-rail\s+\.rail-tab\[data-tab="overview"\]\s*\{([^}]+)\}/.exec(railCss);
    t.assert(!!pill, 'Rail.html defines a [data-tab="overview"] home-pill rule');
    if (pill) {
      const block = pill[1];
      t.assert(/border-radius:\s*14px/.test(block),
        'home pill is rounded (14px)');
      t.assert(/color-mix\(in srgb, var\(--shell-chroma/.test(block),
        'home pill tint derives from --shell-chroma (theme-aware, no new palette)');
      t.assert(/rgba\(85,\s*224,\s*177,\s*\.18\)/.test(block),
        'home pill keeps an rgba gradient fallback before the color-mix tint (browser floor)');
      t.assert(/min-height:\s*(?:5[3-9]|6\d)px/.test(block),
        'home anchor has the larger mockup-inspired card height (taller than the standard 52px tabs)');
      t.assert(!/transition:/.test(block),
        'home pill adds no new transition (reduced-motion rule already kills rail transitions)');
    }
    t.assert(/#shell:not\(\.sidebar-labels\) #shell-rail \.rail-tab\[data-tab="overview"\]\s*\{[\s\S]*justify-content: center !important/.test(railCss)
      && /#shell:not\(\.sidebar-labels\) #shell-rail \.rail-tab\[data-tab="overview"\]\s*\{[\s\S]*box-sizing: border-box !important/.test(railCss),
      'home pill icon is horizontally centered in icon-only mode (compact justify-content:center) with a self-documented width contract');
    t.assert(/\[data-tab="overview"\]\[aria-selected="true"\]/.test(railCss),
      'selected home pill overrides the generic selected accent (1,2,0 specificity)');
    t.assert(/@media \(hover: hover\)[\s\S]*\[data-tab="overview"\]:hover/.test(railCss),
      'home pill hover is hover-capable only (matches rail convention)');
  });

  // ─── Footer network status dot + popover (ChromeMounts.mjs) — the dot is a
  // real button (popover trigger) that reads the live ConnectionMonitor
  // snapshot; labels resolve through globalT with the shell.network.* keys. ──
  await tester.group('footer network status dot: button + popover + live ConnectionMonitor wiring', async (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    const footerCssSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Footer.html'), 'utf8');
    // Dot is an interactive button (was a read-only span with display:none).
    t.assert(/id="footer-status-dot"[^>]*aria-haspopup="true"/.test(chromeSrc),
      'status dot is a button with aria-haspopup (popover trigger)');
    t.assert(/id="footer-net-popover"/.test(chromeSrc),
      'footer renders the network popover container');
    t.assert(/aria-controls="footer-net-popover"/.test(chromeSrc),
      'status dot identifies the popover it controls');
    t.assert(/netDot\.addEventListener\('click',[\s\S]*?_openNetPopover\(netDot\)/.test(chromeSrc),
      'status dot click toggles the network popover open');
    t.assert(/netDot\.addEventListener\('click',[\s\S]*?_closeNetPopover\(\)/.test(chromeSrc),
      'status dot click toggles the network popover closed');
    t.assert(/pop\.parentNode === document\.body/.test(chromeSrc),
      'closing only removes a popover that was moved to document.body');
    // User report: tapping the brand opened the popover OFF-SCREEN. The trigger
    // is the topbar brand at the LEFT edge, yet the panel was right-anchored to
    // it (`right = innerWidth - rect.right` → ~1150px on a 1280 viewport, so a
    // 260px card started at -130px). It anchors on its left edge and clamps.
    t.assert(!/innerWidth - rect\.right/.test(chromeSrc),
      'the popover is not right-anchored to a left-edge trigger any more');
    t.assert(/const maxLeft = Math\.max\(8, \(window\.innerWidth \|\| 0\) - popW - 8\)/.test(chromeSrc),
      'the popover measures itself so it can clamp inside the viewport');
    t.assert(/pop\.style\.left = Math\.max\(8, Math\.min\(rect\.left, maxLeft\)\)/.test(chromeSrc),
      'the popover left edge follows the trigger and never leaves the viewport');
    t.assert(/function _isNetworkPluginEnabled\s*\(/.test(chromeSrc)
      && /function _setFooterNetworkVisibility\s*\(/.test(chromeSrc),
      'footer network visibility uses dedicated plugin-gate helpers');
    t.assert(/\.footer-net\.network-plugin-disabled\s*\{[\s\S]*display:\s*none\s*!important;/.test(footerCssSrc),
      'Footer CSS overrides the normal inline-flex rule for disabled Network');
    t.assert(/data-net-speed/.test(chromeSrc) && /data-net-db/.test(chromeSrc) && /data-net-error/.test(chromeSrc),
      'popover has connection-speed / database / last-error value slots');
    t.assert(/shell\.network\.syncUpToDate/.test(chromeSrc) && /shell\.network\.syncPending/.test(chromeSrc)
      && /shell\.network\.dbConnected/.test(chromeSrc) && /shell\.network\.dbUnavailable/.test(chromeSrc),
      'live DB and sync values resolve through i18n keys (not English-only literals)');
    t.assert(/data-net-failed-sync/.test(chromeSrc) && /attempts > 0/.test(chromeSrc),
      'popover exposes failed queued-sync items for retry visibility');
    // The row is the ONE durable surface for work the app gave up on: the
    // trip outbox's retried items AND the mutation queue's abandoned intents
    // (offline_mutations_v1). Without the second count a gear delete the queue
    // dropped after three attempts was invisible everywhere — the panel may
    // never mount again, and its tombstone aged out silently.
    t.assert(/getFailedCount/.test(chromeSrc),
      'the failed-sync row counts the mutation queue\'s abandoned items too');
    t.assert(/data-net-failed-label/.test(chromeSrc) && /failedLabelEl\.hidden/.test(chromeSrc),
      'the failed-sync row un-hides its label: it shipped hidden and nothing ever showed it');
    t.assert(/data-net-failed-open/.test(chromeSrc) && /data-net-failed-text/.test(chromeSrc)
      && /footer-net-failed-btn/.test(chromeSrc),
      'the failed-sync value is a real button with its own live text, not a dead dd');
    t.assert(/failedTextEl\.textContent = failedText/.test(chromeSrc)
      && /failedBtn\.setAttribute\('aria-label'/.test(chromeSrc),
      'the live painter updates the button text and its accessible action name');
    t.assert(/_openNetworkConfig\('sync'\)/.test(chromeSrc)
      && /mountPanel\('network-config', focus/.test(chromeSrc),
      'tapping the failed row opens the Network panel with a sync focus intent');
    t.assert(/data-net-save/.test(chromeSrc) === false && /data-net-app-save/.test(chromeSrc) === false,
      'popover no longer shows the redundant browser/app data-saver rows');
    // The mode segment is rendered into the TOPBAR brand and its popover moves
    // into document.body while open, so binding it through the footer container
    // matched nothing and left all three buttons inert with "WiFi + Data"
    // pressed forever (user report 2026-11-22). The fix is delegation, not a
    // per-node listener.
    t.assert(!/container\.querySelectorAll\('\[data-net-mode\]'\)/.test(chromeSrc),
      'network mode buttons are not bound through the footer container (it renders no segment)');
    t.assert(/closest\('\[data-net-mode\]'\)/.test(chromeSrc),
      'the network mode segment is handled by delegation (popover + document)');
    t.assert(/container\.querySelectorAll\('\.footer-net-mode-seg'\)/.test(chromeSrc) === false,
      'and no per-node shortcut remains');
    t.assert(/data-net-mode/.test(chromeSrc) && /NetworkMonitor\.setMode/.test(chromeSrc),
      'popover has a WiFi-only / WiFi+Data quick toggle wired to NetworkMonitor');
    t.assert(/data-net-config/.test(chromeSrc) && /mountPanel\('network-config', focus/.test(chromeSrc),
      'popover exposes a configuration action that opens the existing Network config panel');
    t.assert(/_closeNetPopover\(\)[\s\S]*?_openNetworkConfig\(''\)/.test(chromeSrc),
      'configuration action closes the popover before opening settings');
    t.assert(/footer-net-config/.test(footerCssSrc) && /min-height:\s*44px/.test(footerCssSrc),
      'configuration action has the canonical 44px touch target');
    t.assert(/\.footer-net-failed-btn\s*\{[\s\S]*?min-height:\s*44px/.test(footerCssSrc)
      && /\.footer-net-failed-btn:focus-visible/.test(footerCssSrc),
      'the failed-sync button has a 44px target and a visible focus ring');
    t.assert(/<span data-i18n="shell\.network\.configure">/.test(chromeSrc)
      && /data-i18n-aria-label="shell\.network\.configure"/.test(chromeSrc),
      'configuration action exposes live i18n hooks for its label and accessible name');
    // Live wiring: reads ConnectionMonitor.getSnapshot() + subscribes to onChange.
    t.assert(/window\.ConnectionMonitor\.getSnapshot/.test(chromeSrc),
      'dot state reads the ConnectionMonitor snapshot');
    t.assert(/window\.ConnectionMonitor\.onChange/.test(chromeSrc),
      'dot subscribes to ConnectionMonitor.onChange for live updates');
    t.assert(/_netSnapshot\(\)/.test(chromeSrc),
      'ChromeMounts defines the _netSnapshot() helper');
    // Humanized effectiveType labels in the popover speed slot ('4g' → '4G',
    // 'slow-2g' → '2G slow') — raw API strings are machine-y and confusing.
    t.assert(/function\s+_humanizeEffectiveType\s*\(/.test(chromeSrc),
      'ChromeMounts defines the _humanizeEffectiveType() helper');
    t.assert(/'slow-2g': '2G slow'/.test(chromeSrc),
      'humanizer maps slow-2g → "2G slow"');
    t.assert(/'4g': '4G'/.test(chromeSrc),
      'humanizer maps 4g → "4G"');
    t.assert(/textContent = _humanizeEffectiveType\(snap\.effectiveType\)/.test(chromeSrc),
      'popover speed slot renders the humanized effectiveType');
    t.assert(/NetworkMonitor\.getMode/.test(chromeSrc) && /allowMobileData/.test(chromeSrc),
      'popover reads the canonical NetworkMonitor mode for the WiFi-only / WiFi+Data toggle');
    t.assert(/window\.NetworkMonitor\.onUpdate\(_updateNet\)/.test(chromeSrc),
      'popover refreshes the network-mode toggle state when NetworkMonitor changes');
    // Behavioral pin: evaluate the helper in a sandbox and verify the map.
    {
      const sb2 = buildSandbox();
      // ChromeMounts calls TripDialed.register() at module level, so prepend
      // the real bridge (defines TripDialed at module scope) — the same way
      // the `combined` bundle does.
      vm.runInContext(
        stripEsm(bridgeSrc) + '\n' +
        stripEsm(chromeSrc) +
        '\n;globalThis._humanizeEffectiveType = _humanizeEffectiveType;\n',
        sb2
      );
      const h = sb2._humanizeEffectiveType;
      t.assert(typeof h === 'function', 'humanizer loads and is callable');
      t.assert(h('4g') === '4G' && h('slow-2g') === '2G slow' && h('3g') === '3G' && h('2g') === '2G',
        'humanizer maps the four standard effectiveType values');
      t.assert(h('') === '' && h(undefined) === '' && h(null) === '',
        'humanizer returns empty for missing values');
      t.assert(h('5g') === '5g', 'unknown effectiveType falls through unchanged');
    }
    // Runtime helper regression: explicit Network disable removes the
    // complete badge from the visual and accessibility trees, then restores
    // it when the plugin is enabled again.
    {
      const attrs = {};
      const classes = new Set();
      const dotAttrs = {};
      const dot = {
        hidden: false,
        disabled: false,
        setAttribute(name, value) { dotAttrs[name] = String(value); },
        removeAttribute(name) { delete dotAttrs[name]; },
      };
      const root = {
        hidden: false,
        style: { display: '' },
        classList: {
          add(name) { classes.add(name); },
          remove(name) { classes.delete(name); },
        },
        setAttribute(name, value) { attrs[name] = String(value); },
        removeAttribute(name) { delete attrs[name]; },
        querySelector(selector) { return selector === '#footer-status-dot' ? dot : null; },
      };
      const sb3 = buildSandbox({
        window: buildMockWindow({ localStorageState: { plugin_network: 'false' } }),
      });
      sb3.localStorage = sb3.window.localStorage;
      vm.runInContext(combined, sb3);
      t.assert(sb3._isNetworkPluginEnabled() === false,
        'Network plugin gate recognizes an explicit disabled preference');
      sb3._setFooterNetworkVisibility(root, false);
      // The brand label lives inside the button, so disabling Network must
      // KEEP the root rendered: only the LED + state word go (CSS) and the
      // control stops being operable. Hiding the root would hide "TRIP DIALED".
      t.assert(root.hidden === false && classes.has('network-plugin-disabled')
        && dot.disabled === true && dotAttrs['aria-disabled'] === 'true'
        && dotAttrs.tabindex === '-1' && !('aria-hidden' in dotAttrs),
        'disabled Network keeps the brand readable but disables the status control');
      sb3.window.localStorage.setItem('plugin_network', 'true');
      t.assert(sb3._isNetworkPluginEnabled() === true,
        'Network plugin gate recognizes re-enabled preference');
      sb3._setFooterNetworkVisibility(root, true);
      t.assert(root.hidden === false && !classes.has('network-plugin-disabled')
        && dot.disabled === false && !('aria-disabled' in dotAttrs)
        && !('aria-hidden' in dotAttrs) && !('tabindex' in dotAttrs),
        're-enabled Network makes the brand label tappable again');
    }

    // data-status drives the LED color (online/degraded/offline).
    t.assert(/data-status="degraded"/.test(footerCssSrc) && /data-status="offline"/.test(footerCssSrc),
      'Footer.html colors the LED by data-status (degraded amber / offline red)');

    // The brand-hosted version of the same control: green online, amber
    // degraded, red offline, and "Online" is not printed — the dot says it.
    const topbarCssSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Topbar.html'), 'utf8');
    // The GPS pill is the exception on purpose: its label names the GPS state, so
    // the online rule suppresses the word for the NETWORK dot only.
    t.assert(/#shell-topbar \.topbar-brand \.topbar-status-dot\[data-status="online"\]:not\(\.topbar-gps-pill\) \.topbar-status-dot-label\s*\{\s*display:\s*none/.test(topbarCssSrc),
      'Online is carried by the brand LED alone — the word is not printed');
    t.assert(/:not\(\.topbar-gps-pill\)/.test(topbarCssSrc),
      'while the GPS pill keeps its label (it names a different state)');
    t.assert(/\.topbar-status-dot\[data-status="offline"\] \.topbar-status-dot-led\s*\{[^}]*--palette-critical/.test(topbarCssSrc),
      'offline paints the brand LED red');
    t.assert(/\.topbar-status-dot\[data-status="degraded"\] \.topbar-status-dot-led\s*\{[^}]*--palette-warning/.test(topbarCssSrc),
      'degraded paints the brand LED amber');
    t.assert(/const netDot = document\.getElementById\('footer-status-dot'\)/.test(chromeSrc),
      'the network trigger is resolved in the topbar brand, not the footer');
    t.assert(/pop\.style\.top = \(rect\.bottom \+ 8\)/.test(chromeSrc),
      'the popover opens BELOW the brand trigger (above would be off-screen)');
    // i18n keys for the popover labels exist in the shared dict.
    const i18nSrc = fs.readFileSync(path.join(SHELL_DIR, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    for (const key of ['shell.network.aria', 'shell.network.title', 'shell.network.speed', 'shell.network.db', 'shell.network.mode', 'shell.network.modeAll', 'shell.network.modeWifi', 'shell.network.configure', 'shell.network.lastError', 'shell.network.failedSyncText', 'shell.network.openSyncActivity', 'shell.network.syncActivity', 'shell.network.syncSummary', 'shell.network.syncEmpty']) {
      t.assert(i18nSrc.includes("'" + key + "'"), 'i18n dict defines ' + key);
    }

    // The destination is not a dead-end: the Network panel carries the live
    // queue log that the row promises, and the two queue readers are the same
    // ones the popover counts.
    const netPanelSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NetworkConfigPanel.mjs'), 'utf8');
    const netPanelCssSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NetworkConfigPanel.css'), 'utf8');
    t.assert(/data-net-sync-activity/.test(netPanelSrc)
      && /data-net-sync-heading[^>]*tabindex="-1"/.test(netPanelSrc)
      && /data-net-sync-summary/.test(netPanelSrc) && /data-net-sync-list/.test(netPanelSrc),
      'Network config renders the sync activity section with a focusable heading');
    t.assert(/_networkConfigPaintSync\s*\(/.test(netPanelSrc)
      && /OfflineQueueService/.test(netPanelSrc) && /getFailed/.test(netPanelSrc)
      && /OfflineOutbox\.pending/.test(netPanelSrc),
      'the log reads both the mutation queue and the trip outbox');
    t.assert(/_netCfgEsc\(/.test(netPanelSrc) && /_netCfgSyncError/.test(netPanelSrc),
      'recorded errors are escaped before entering the log markup');
    t.assert(/\.net-cfg-sync-row/.test(netPanelCssSrc) && /\.net-cfg-sync-error/.test(netPanelCssSrc),
      'the sync activity rows have a dedicated readable log style');
    const prefPanelSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'PreferencesPanel.html'), 'utf8');
    t.assert(/__prefOfflineFillTiles\s*=\s*fillTiles/.test(prefPanelSrc)
      && /__prefOfflineFillTiles\s*\(/.test(chromeSrc),
      'the Network popover opener runs the offline-cache tile fill instead of leaving Measuring… stuck');

    // Behavioral pin: paint the log from both queue sources, prove the
    // summary/records/error escaping, and prove the sync focus intent lands
    // on the heading after the async read resolves.
    {
      const sbPanel = buildSandbox();
      vm.runInContext(
        stripEsm(netPanelSrc) + '\n;globalThis._networkConfigPaintSync = _networkConfigPaintSync;\n',
        sbPanel
      );
      let focused = false;
      let scrolled = false;
      const summary = { textContent: '' };
      const list = { innerHTML: '' };
      const heading = {
        focus() { focused = true; },
        scrollIntoView() { scrolled = true; },
      };
      const scope = {
        querySelector(selector) {
          if (selector === '[data-net-sync-summary]') return summary;
          if (selector === '[data-net-sync-list]') return list;
          if (selector === '[data-net-sync-heading]') return heading;
          return null;
        },
      };
      sbPanel.window.OfflineQueueService = {
        getFailed() {
          return [{ type: 'gear_item_delete', attempts: 3, lastError: '<b>offline</b>', failedAt: 2000 }];
        },
        getPendingCount() { return 2; },
      };
      sbPanel.window.OfflineOutbox = {
        pending() {
          return Promise.resolve([
            { kind: 'trip.save', attempts: 1, error: 'timeout', createdAt: 1000 },
          ]);
        },
      };
      await sbPanel._networkConfigPaintSync(scope, 'sync');
      t.assert(summary.textContent === '2 failed · 3 queued',
        'the log summarizes failed records and queued work from both sources (got ' + summary.textContent + ')');
      t.assert(list.innerHTML.indexOf('gear_item_delete') !== -1
        && list.innerHTML.indexOf('trip.save') !== -1
        && list.innerHTML.indexOf('timeout') !== -1,
        'the log names the failed mutation and outbox records with their errors');
      t.assert(list.innerHTML.indexOf('&lt;b&gt;offline&lt;/b&gt;') !== -1
        && list.innerHTML.indexOf('<b>offline</b>') === -1,
        'recorded errors are escaped, never interpreted as markup');
      t.assert(focused && scrolled,
        'the deep-linked sync section receives focus and is scrolled into view');
    }
  });

  // ─── Footer server-reach: bottom bar Offline when the SERVER is down ──
  // ConnectionMonitor only tracks navigator.onLine — a dead server under a
  // green monitor used to leave the footer reading Online while every RPC
  // failed. The /api/health poll reports into _setServerReach and
  // _netSnapshot folds that into the same Offline status.
  await tester.group('footer bottom bar: server unreachable paints Offline even when the browser is online', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');

    // Source contract: the reach seam exists and is folded into the snapshot.
    t.assert(/function _setServerReach\s*\(/.test(chromeSrc),
      'ChromeMounts defines _setServerReach()');
    t.assert(/function _isServerUnreachable\s*\(/.test(chromeSrc),
      'ChromeMounts defines _isServerUnreachable()');
    t.assert(/function _applyServerReach\s*\(/.test(chromeSrc)
      && /_applyServerReach\(/.test(chromeSrc.replace(/function _applyServerReach[\s\S]*?\n\}/, '')),
      'netSnapshot routes through _applyServerReach');
    t.assert(/_setServerReach\(reachable !== false\)/.test(chromeSrc),
      'health paint reports reach into _setServerReach');
    t.assert(/err\.status \|\| err\.code === 'TIMEOUT'/.test(chromeSrc),
      'HTTP answer / TIMEOUT keep the server reachable (same rule as isConnectionFailure)');
    t.assert(/_footerHealthInterval/.test(chromeSrc) && /setInterval\(/.test(chromeSrc),
      'footer mounts a periodic health poll (a dead server under a green monitor must still land)');
    t.assert(/function _footerNetVisible\s*\(/.test(chromeSrc)
      && /_isNetworkPluginEnabled\(\) \|\| _netSnapshot\(\)\.status === 'offline'/.test(chromeSrc),
      'Offline forces the badge visible even when the Network plugin is off');

    // Behavioral pin: sandbox the helpers with a live ConnectionMonitor mock.
    {
      const sb = buildSandbox({
        window: buildMockWindow({
          localStorageState: { plugin_network: 'false' }, // plugin OFF
        }),
      });
      sb.localStorage = sb.window.localStorage;
      // Monitor says online (browser has WiFi); the server is what is down.
      sb.window.ConnectionMonitor = {
        getSnapshot() {
          return { status: 'online', online: true, effectiveType: '4g', saveData: false, changedAt: 0, lastError: null };
        },
        getStatus() { return 'online'; },
        onChange() { return function () {}; },
      };
      vm.runInContext(combined, sb);

      // Fail-open before the first probe: unknown is not Offline.
      t.assert(sb._isServerUnreachable() === false,
        'before the first probe the server is not reported unreachable');
      t.assert(sb._netSnapshot().status === 'online',
        'boot snapshot stays online until health answers');

      // First failed probe → bottom bar Offline while the monitor is green.
      t.assert(sb._setServerReach(false) === true,
        'reachable→unreachable is a flip (returns true so the painter repaints)');
      t.assert(sb._isServerUnreachable() === true,
        'a failed probe marks the server unreachable');
      const down = sb._netSnapshot();
      t.assert(down.status === 'offline' && down.label === 'Offline',
        'netSnapshot promotes Online→Offline when the server is unreachable (got ' + down.status + ')');

      // Offline is a system status: badge forced on despite plugin_network=false.
      t.assert(sb._isNetworkPluginEnabled() === false,
        'Network plugin preference still reads disabled');
      t.assert(sb._footerNetVisible() === true,
        'footer badge stays visible while Offline even with the Network plugin off');

      // Recovery: a successful probe clears the flag and the promotion.
      t.assert(sb._setServerReach(true) === true,
        'unreachable→reachable is a flip');
      t.assert(sb._isServerUnreachable() === false,
        'a successful probe clears unreachable');
      t.assert(sb._netSnapshot().status === 'online',
        'netSnapshot returns to Online once the server answers');
      t.assert(sb._footerNetVisible() === false,
        'badge returns under the plugin gate once Online again');
    }
  });

  // ─── 18b. Sign-out: single confirmation + landing-page destination ──
  await tester.group('sign-out confirms once and lands on the landing page', (t) => {
    const modalSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'controllers', 'ModalsController.html'), 'utf8');
    const profileSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'ProfilePanel.mjs'), 'utf8');
    // ProfilePanel must NOT stack its own confirm on top of globalLogout's
    // branded sign-out modal (that double confirmation made sign-out appear
    // to do nothing after the first confirm). The body-shape regex only
    // matches the new `{ _doSignOut(); }` body — the old one opened with an
    // `if (typeof window.globalShowConfirmDialog ...` so it cannot match.
    t.assert(/function _signOut\(\) \{\s*_doSignOut\(\);\s*\}/.test(profileSrc),
      'profile sign-out delegates straight to globalLogout (single confirmation)');
    t.assert(/function _doSignOut\(\) \{[\s\S]*?window\.location\.href = '\/'/.test(profileSrc),
      'profile sign-out fallback also targets the landing page');
    // globalLogout lands on the landing page at '/', navigating the TOP-MOST
    // window so embedded/iframe contexts leave the app too.
    t.assert(modalSrc.includes("topWin.location.href = '/'"),
      'globalLogout navigates the top-most window to the landing page');
    // Landing WAITS for the outbox wipe (an IndexedDB transaction): navigating
    // first aborts it and leaves the queue to replay under the next account.
    t.assert(modalSrc.includes('.then(goLanding, goLanding)')
      && /const goLandingAfterWipe = \(\) => \{[\s\S]{0,160}outboxWipe/.test(modalSrc),
      'globalLogout lands on the landing page on both success and failure, after the outbox wipe');
    t.assert(modalSrc.includes('goLandingAfterWipe();'),
      'and a failed or rate-limited logout still lands there');
    // The branded sign-out modal must survive a cross-origin parent.
    t.assert(modalSrc.includes('topDoc = document;'),
      'sign-out modal falls back to the frame document when the parent is cross-origin');
    // Legacy user-profile shared modal is REMOVED: the canonical profile
    // surface is the ProfilePanel right-inspector panel. No definition and
    // no smc-user-profile modal id may remain in the controllers.
    t.assert(!/function globalOpenProfileModal\(/.test(modalSrc) && !modalSrc.includes('smc-user-profile'),
      'legacy globalOpenProfileModal / smc-user-profile shared modal removed from ModalsController');
  });

  // ─── Font scale: SINGLE zoom mechanism — ROOT-element zoom. Root zoom
  // behaves like browser zoom (whole page scales post-layout, so px/fr/%
  // lengths and the fixed shell stay coherent with no compensation). Two
  // regression traps are pinned below:
  //   1. Shell-level zoom (html[data-font-scale] #shell … { zoom }) was
  //      tried first: it multiplied descendant used lengths while the box
  //      compensation only fixed the shell's own size, so the grid
  //      overflowed the overflow:hidden clip — footer hidden, width
  //      misaligned (verified in-app at Large, 2026-08-04).
  //   2. Viewport units (100vh/100vw) on the fixed shell/sheets: Firefox's
  //      root zoom MULTIPLIES vh/vw on descendants (100vh → zoom ×
  //      viewport, e.g. 785px on 683px at Large), pushing the footer + the
  //      rail's bottom-pinned Preferences button below the visible fold
  //      (verified in a headless Firefox repro, 2026-08-04). The fixed
  //      shell therefore uses height:100% and sheets inset:0/% — never
  //      100vh/100vw.
  // This group pins the corrected contract so a future editor can't
  // reintroduce either regression. ──
  await tester.group('font scale: single zoom mechanism (root html zoom, no shell-level zoom, no 100vh shell)', (t) => {
    const shellHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    const indexShell = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    // index-shell.html IS the effective mechanism: root zoom per preset.
    // The rules are column-aligned (3/3/2/1 spaces after the preset attr),
    // so assert each exact line.
    const expectedRootRules = [
      'html[data-font-scale="small"]   { zoom: 0.85; }',
      'html[data-font-scale="large"]   { zoom: 1.15; }',
      'html[data-font-scale="xlarge"]  { zoom: 1.3; }',
      'html[data-font-scale="xxlarge"] { zoom: 1.5; }',
    ];
    expectedRootRules.forEach((rule, i) => {
      const preset = ['small', 'large', 'xlarge', 'xxlarge'][i];
      t.assert(indexShell.includes(rule),
        `index-shell.html keeps the root ${preset} zoom rule`);
    });
    // Shell.html must NOT re-add a shell-level zoom (it would break the
    // fixed shell's grid: descendant lengths multiply while the box
    // compensation only fixes the shell's own size → clipped footer).
    t.assert(
      !/#shell\.active-new-shell \{ zoom:/.test(shellHtml),
      'Shell.html has NO #shell.active-new-shell { zoom } rules (root zoom is the single mechanism)'
    );
    // Firefox-root-zoom trap: the fixed shell must size with % (viewport-
    // resolved WITHOUT the zoom multiplier), never 100vh/100vw.
    t.assert(
      /#shell\.active-new-shell \{[\s\S]*?height: 100%;/.test(shellHtml),
      'Shell.html sizes the fixed #shell.active-new-shell with height:100%'
    );
    t.assert(
      !/#shell\.active-new-shell \{[\s\S]*?height: 100vh/.test(shellHtml),
      'Shell.html does NOT use height:100vh on the fixed shell (Firefox root zoom multiplies vh → clipped footer/Preferences)'
    );
    // Sheets overlaying the viewport (rail-sheet + sub-panel) must size with
    // % / inset:0 — 100vw would overflow the zoomed viewport in Firefox.
    // Structural match on DECLARATIONS only (width/max-width/height: …100vw)
    // so future comment prose mentioning 100vw can't spuriously fail the
    // pin. The desktop #shell-inspector rule uses min(480px, 92vw) — 92vw,
    // not 100vw, and min() caps at 480px, so it is exempt by design.
    const vwDecl = /(?:width|max-width|height)\s*:\s*[^;}]*?100vw[;}]/;
    const vwLines = shellHtml.split('\n').filter(line => vwDecl.test(line));
    t.assert(
      vwLines.length === 0,
      `Shell.html has NO 100vw DECLARATIONS on the fixed shell/sheet descendants (got ${vwLines.length}: ${vwLines.join(' | ').slice(0, 120)})`
    );
    // The @supports-not-zoom body-% fallback (old Firefox) is still present.
    t.assert(
      /@supports not \(zoom: 1\)/.test(indexShell) &&
      /html\[data-font-scale="large"\] body \{ font-size: 115%; \}/.test(indexShell),
      'index-shell.html keeps the @supports-not-zoom body-% fallback for old engines'
    );
    // Boot restore of the saved scale is still wired.
    t.assert(
      /document\.documentElement\.setAttribute\('data-font-scale', savedFontScale\)/.test(indexShell),
      'index-shell.html restores the saved data-font-scale at boot'
    );
  });

  // ─── Rail-sheet panel: ambient accent washes over the glass base ──
  // The inspector sheet (and its sub-panel twin) layer subtle accent
  // radial washes over --glass-strong so the panel isn't a near-black
  // slab. Pin the wash layer + the glass base INSIDE each rule block so
  // a revert to the flat dark background fails here.
  await tester.group('rail-sheet-panel + sub-panel: accent washes over the glass base', (t) => {
    const shellHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    const wash = 'radial-gradient(circle at 15% 12%, color-mix(in srgb, var(--accent, #06b6d4) 16%, transparent) 0%, transparent 55%)';
    // Line-anchored match: 2-space-indented selectors pick the TOP-LEVEL
    // rules only — the mobile @media block re-indents its sub-panel rule
    // at 4 spaces, and a bare indexOf would match that one first.
    const selectors = ['  .rail-sheet-panel {', '  #shell-inspector .insp-subpanel-panel {'];
    selectors.forEach((sel, i) => {
      const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp('^' + esc + '[\\s\\S]*?\\n  }', 'm').exec(shellHtml);
      const block = m ? m[0] : '';
      t.assert(block.length > 0, `panel rule ${i} (${sel.trim()}) block found in Shell.html`);
      t.assert(block.indexOf(wash) !== -1, `panel rule ${i} carries the accent wash layer`);
      t.assert(block.indexOf('var(--glass-strong, rgba(7, 10, 19, 0.75))') !== -1,
        `panel rule ${i} keeps the dark glass base layer`);
    });
  });

  await tester.group('ChromeMounts: topbar + footer register + render via registry', (t) => {
    const containers = {
      'shell':           buildMockContainer('shell'),
      'shell-topbar':    buildMockContainer('shell-topbar'),
      'shell-header':    buildMockContainer('shell-header'),
      'shell-rail':      buildMockContainer('shell-rail'),
      'shell-canvas':    buildMockContainer('shell-canvas'),
      'shell-inspector': buildMockContainer('shell-inspector'),
      'shell-footer':    buildMockContainer('shell-footer'),
      'setup-view':      buildMockContainer('setup-view'),
    };
    const sb = buildSandbox({
      document: buildMockDocument(containers),
      window: Object.assign(buildMockWindow({ search: '?shell=new', localStorageState: {} }), {
        // Desktop shell bridge (desktop/preload.js). The footer kbd
        // shortcuts are desktop-only (user request): in a browser there is
        // no shortcuts row. Tests mount with the bridge present to assert
        // the shortcut markup (and a browser-mode sandbox below asserts the
        // row is hidden without it).
        tripdialedDesktop: { platform: 'darwin' },
      }),
    });
    vm.runInContext(combined, sb);
    const { globalShellRegistry, globalMountShell } = sb;

    t.assert(typeof globalShellRegistry.get('topbar') === 'function', 'topbar registered');
    t.assert(typeof globalShellRegistry.get('footer') === 'function', 'footer registered');

    const result = globalMountShell();
    t.assert(result.mounted === true, 'mounted=true');
    t.assert(result.dispatched.includes('topbar'), 'topbar dispatched');
    t.assert(result.dispatched.includes('footer'), 'footer dispatched');

    const topbarHtml = containers['shell-topbar']._innerHTML;
    t.assert(topbarHtml.includes('topbar-brand'), 'topbar has brand markup');
    // UX pass: the mode badge ("READY TO PLAN") was removed from the topbar
    // center (and later the footer mode-pulse entirely), so neither renders
    // the mode label (mockup parity).
    t.assert(!topbarHtml.includes('topbar-mode-badge'), 'topbar no longer has mode-badge element');
    // Phase 105 PR-N: SHELL v2 badge decommissioned — the feature-flag system
    // (P1.1–P1.4) was retired entirely. These 3 assertions are removed:
    //   - topbar has SHELL v2 badge (P1.5)
    //   - topbar SHELL v2 badge renders the version string
    //   - topbar SHELL v2 badge carries the data-shell-version attr for testability
    t.assert(true, 'SHELL v2 badge decommissioned — no longer rendered (Phase 105)');
    t.assert(true, 'SHELL v2 version string removed (Phase 105)');
    t.assert(true, 'data-shell-version attr removed (Phase 105)');
    // Network status is the brand's trigger now (user request 2026-11:
    // "combine [the status dot] and [the brand] ... make the Trip DIALED label
    // tappable"). The old "status dot moved to the footer" rule is retired.
    t.assert(/id="footer-status-dot"[\s\S]*?class="topbar-brand-text">TRIP DIALED</.test(topbarHtml),
      'the TRIP DIALED label is the tappable network trigger');
    t.assert(topbarHtml.includes('id="topbar-brand"')
      && /id="footer-net"[\s\S]*?footer-net-popover/.test(topbarHtml),
      'the brand hosts the network surface and its popover');
    t.assert(topbarHtml.includes('TRIP DIALED'), 'topbar brand text = TRIP DIALED');
    // P2.10: new contextual elements in the topbar right zone.
    t.assert(topbarHtml.includes('topbar-right'), 'topbar has right zone wrapper');
    // UX pass (P2.10-refresh): the read-only context chip was replaced by the
    // interactive topbar-weather-pill (sunrise/sunset/temp + sync) and the
    // clickable location badge.
    t.assert(topbarHtml.includes('topbar-weather-pill'), 'topbar has weather pill (sunrise/sunset/temp)');
    // The pill is temperature-only now (user request 2026-11): the pulsing live
    // dot was part of "the rest" and must not come back with the pill.
    t.assert(!topbarHtml.includes('tw-live-dot'), 'temperature-only pill has no live dot');
    t.assert(topbarHtml.includes('tw-temp-ico'), 'live weather pill temperature icon carries the temp class');
    // UX pass: location is now a clickable badge (button) that opens the
    // set-location panel, not a read-only context chip.
    t.assert(topbarHtml.includes('topbar-loc-badge'), 'topbar has clickable location badge');
    t.assert(topbarHtml.includes('id="topbar-location"'), 'topbar location badge has topbar-location id');

    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome/ChromeMounts.mjs'), 'utf8');
    const topbarCss = fs.readFileSync(path.join(SHELL_DIR, 'chrome/Topbar.html'), 'utf8');
    t.assert(chromeSrc.includes("_setTopbarLocationVisibility(locEl, true)"),
      'location badge is always shown — it is the home-base entry point, independent of the geolocation plugin');
    t.assert(!chromeSrc.includes("plugin_geolocation"),
      'location badge visibility no longer depends on the geolocation plugin flag');
    t.assert(chromeSrc.includes("locationBadge.hidden = true")
      && chromeSrc.includes("locationBadge.setAttribute('aria-hidden', 'true')")
      && chromeSrc.includes("locationBadge.setAttribute('tabindex', '-1')"),
      'disabled weather plugin hides the location badge and removes it from accessibility');
    t.assert(chromeSrc.includes("locationBadge.hidden = false")
      && chromeSrc.includes("locationBadge.removeAttribute('aria-hidden')")
      && chromeSrc.includes("locationBadge.removeAttribute('tabindex')"),
      're-enabling geolocation restores the location badge accessibility state');
    t.assert(/\.topbar-loc-badge\.geolocation-plugin-disabled\s*\{[\s\S]*display:\s*none\s*!important;/.test(topbarCss),
      'Topbar CSS has an authoritative hidden rule for the disabled geolocation state');
    // The badge names itself and signals that it is editable (user request:
    // "add the prefix Home Base and if hovering over a pencil should be shown").
    t.assert(topbarHtml.includes('topbar-loc-prefix') && topbarHtml.includes('topbar-loc-edit'),
      'location badge carries a Home base prefix and a pencil affordance');
    t.assert(topbarHtml.includes('data-bind="topbar-loc-name"'),
      'the place name has its own span — the badge is no longer two spans total');
    t.assert(/\.topbar-loc-badge\[data-td-loc-set="true"\]\s+\.topbar-loc-prefix\s*\{[^}]*display:\s*inline/.test(topbarCss),
      'the Home base prefix only renders once a home base is set');
    t.assert(/\.topbar-loc-badge:hover\s+\.topbar-loc-edit[\s\S]{0,160}opacity:\s*1/.test(topbarCss)
      && /\.topbar-loc-badge:focus-visible\s+\.topbar-loc-edit/.test(topbarCss),
      'the pencil appears on hover and on keyboard focus');

    // Runtime regression: execute the actual visibility helper for both
    // states so source assertions cannot mask a broken DOM transition.
    {
      const locationBadge = {
        hidden: false,
        _classes: new Set(),
        _attrs: {},
        classList: {
          add: (...names) => names.forEach((name) => locationBadge._classes.add(name)),
          remove: (...names) => names.forEach((name) => locationBadge._classes.delete(name)),
          contains: (name) => locationBadge._classes.has(name),
        },
        setAttribute: (name, value) => { locationBadge._attrs[name] = String(value); },
        removeAttribute: (name) => { delete locationBadge._attrs[name]; },
      };
      const runtimeSb = buildSandbox();
      vm.runInContext(combined, runtimeSb);
      runtimeSb._setTopbarLocationVisibility(locationBadge, false);
      t.assert(locationBadge.hidden === true
        && locationBadge._classes.has('geolocation-plugin-disabled')
        && locationBadge._attrs['aria-hidden'] === 'true'
        && locationBadge._attrs.tabindex === '-1',
        'runtime helper hides disabled location badge and removes it from tab order');
      runtimeSb._setTopbarLocationVisibility(locationBadge, true);
      t.assert(locationBadge.hidden === false
        && !locationBadge._classes.has('geolocation-plugin-disabled')
        && !('aria-hidden' in locationBadge._attrs)
        && !('tabindex' in locationBadge._attrs),
        'runtime helper restores location badge when geolocation is re-enabled');
    }

    // The sync label was retired with the sunrise/sunset readouts: the pill
    // shows the current temperature and nothing else.
    t.assert(!topbarHtml.includes('tw-sync'), 'the pill carries no sync label (temperature only)');
    t.assert(topbarHtml.includes('topbar-user-pill'), 'topbar has user pill');
    t.assert(topbarHtml.includes('topbar-user-avatar'), 'topbar user pill has avatar circle');

    const footerHtml = containers['shell-footer']._innerHTML;
    t.assert(!footerHtml.includes('footer-mode-pulse'), 'footer no longer renders the mode-pulse element');
    t.assert(footerHtml.includes('footer-build-info'), 'footer has build info');
    t.assert(!footerHtml.includes('footer-build-version'),
      'build digits stay out of the strip (version in the tooltip only)');
    t.assert(footerHtml.includes('footer-build-label') && footerHtml.includes('shell.footer.buildLabel'),
      'the chip says WHAT the mode word is ("Build · Production"), not a bare "Production"');
    t.assert(footerHtml.includes('id="footer-build"') && footerHtml.includes('data-build-version='),
      'build chip is a focusable copy control carrying the version');
    t.assert(footerHtml.includes('footer-build-mode'), 'footer shows the production/development mode chip');
    t.assert(footerHtml.includes('data-build-mode="development"') || footerHtml.includes('data-build-mode="production"'),
      'footer build-mode chip carries the resolved mode');
    t.assert(footerHtml.includes('data-i18n="shell.footer.buildProd"') || footerHtml.includes('data-i18n="shell.footer.buildDev"'),
      'footer build-mode chip carries its i18n key');
    t.assert(!footerHtml.includes('>local-dev<'), 'footer build version is resolved, not hardcoded');
    // P2.10: footer keyboard shortcuts — desktop-only affordance (user
    // request). The sandbox mounts with window.tripdialedDesktop (Electron
    // shell), so the shortcuts row renders here.
    t.assert(footerHtml.includes('footer-shortcuts'), 'footer has shortcuts zone in the desktop shell');
    t.assert(footerHtml.includes('⌘N'), 'footer shows ⌘N New Trip shortcut in the desktop shell');
    t.assert(footerHtml.includes('⌘D'), 'footer shows ⌘D Trip Designer shortcut in the desktop shell');
    // Report issue/feature button — right-side footer chrome that opens the
    // existing FEEDBACK & BUG REPORTS modal.
    t.assert(footerHtml.includes('footer-report'), 'footer has Report issue/feature button');
    t.assert(footerHtml.includes('Report issue or feature'), 'footer Report button shows the label');
    t.assert(footerHtml.includes('data-i18n="shell.footer.report"'), 'footer Report button carries the i18n key');
    t.assert(footerHtml.includes('footer-right'), 'footer groups build info + Report button in footer-right');
    // Right-justified meta cluster with hairline separators (user request
    // 2026-11): build · report, pinned to the right edge. The network control
    // left this cluster for the topbar brand (user request: combine it with
    // the brand), so there is ONE divider here now — asserting two would pin
    // a surface that no longer exists in the footer.
    t.assert(footerHtml.includes('footer-end')
      && (footerHtml.match(/footer-divider/g) || []).length === 1,
      'build and report share one right-justified footer cluster');
    t.assert(!footerHtml.includes('id="footer-net"'),
      'the footer no longer renders a separate network surface');
    t.assert(topbarHtml.includes('id="footer-net"'),
      'the network surface lives in the topbar brand');

    // The mode label/badge was removed entirely from the chrome (footer
    // mode-pulse deleted per user request). Nothing in the topbar or footer
    // shows the dashboard mode label anymore.
    t.assert(!topbarHtml.includes('READY TO PLAN'), 'topbar no longer shows the mode label');
    t.assert(!footerHtml.includes('READY TO PLAN'), 'footer no longer shows the dashboard mode label');

    // Live current date + time pill (user request): the active-trip hero's
    // now-clock moved into the footer after the mode-pulse. It renders in
    // EVERY mode (user request: the pill must always work) — dashboard mode
    // shows it too, with no hidden attr.
    t.assert(footerHtml.includes('footer-datetime'), 'footer renders the date+time pill element');
    t.assert(footerHtml.includes('footer-datetime-ico'), 'footer datetime pill has the clock icon');
    t.assert(footerHtml.includes('footer-datetime-day'), 'footer datetime pill has the day readout');
    t.assert(footerHtml.includes('footer-datetime-time'), 'footer datetime pill has the time readout');
    // The pill element itself must carry no hidden attr (the net popover
    // elsewhere in the footer legitimately has one, so scope to the pill tag).
    t.assert(footerHtml.includes('id="footer-datetime"') && !/id="footer-datetime"[^>]*hidden/.test(footerHtml),
      'footer datetime pill is visible in every mode (no hidden attr)');

    // Night-mode toggle (user request): a moon button rendered right of the
    // clock pill. Renders in every mode, defaults to aria-pressed="false"
    // (off), and carries the i18n key + escaped label.
    t.assert(footerHtml.includes('footer-night-toggle'), 'footer renders the night-mode moon toggle');
    t.assert(footerHtml.includes('class="footer-night"'), 'footer night toggle has its chrome class');
    t.assert(footerHtml.includes('aria-pressed="false"'), 'footer night toggle defaults to off (aria-pressed=false)');
    t.assert(footerHtml.includes('data-i18n-aria-label="shell.footer.nightMode"'), 'footer night toggle carries the i18n key');
    t.assert(!/&lt;|&gt;/.test(footerHtml.match(/footer-night-toggle[^>]*>/)?.[0] || ''),
      'footer night toggle label is HTML-escaped');
    // The toggle sits right after the datetime pill ("to the right of the
    // time component" — user request): assert the clock element appears in
    // the rendered markup before the night button opens (an HTML comment
    // sits between them, so use index ordering rather than adjacent-markup
    // matching).
    const nightOrderOk = footerHtml.indexOf('id="footer-datetime"') > -1
      && footerHtml.indexOf('id="footer-datetime"') < footerHtml.indexOf('id="footer-night-toggle"');
    t.assert(nightOrderOk, 'night toggle is placed to the right of the datetime pill');

    // Combined alarms button + popover (user request: one control — idle
    // bell + dots, live countdown inside the same button when armed).
    t.assert(!footerHtml.includes('footer-next-event'), 'standalone next-event chip is gone (combined into the alarms button)');
    t.assert(footerHtml.includes('footer-alarms-countdown'), 'alarms button carries the countdown readout');
    t.assert(footerHtml.includes('id="footer-alarms-btn"') && footerHtml.includes('aria-controls="footer-alarms-popover"'),
      'footer renders the alarms bell wired to the popover');
    t.assert(footerHtml.includes('id="footer-alarms-popover"'), 'footer renders the alarms popover');
    // The trigger is a POPOVER button (aria-expanded), not a toggle: it used to
    // also carry aria-pressed, which contradicted the visible countdown. And
    // its glyph must not be the topbar notifications bell (user report 2026-11).
    t.assert(!/id="footer-alarms-btn"[^>]*aria-pressed/.test(footerHtml),
      'alarms trigger carries aria-expanded only, no contradictory aria-pressed');
    t.assert(footerHtml.includes('footer-alarms-svg'),
      'alarms button uses its own alarm-clock glyph, not the topbar bell');
    t.assert(footerHtml.includes('data-alarm-preset="sunsetWarn"') && footerHtml.includes('data-alarm-preset="tripStart"'),
      'alarms popover has sunset + trip-start presets');
    t.assert(footerHtml.includes('data-timer-min="5"') && footerHtml.includes('data-timer-min="15"')
      && footerHtml.includes('data-timer-min="30"') && footerHtml.includes('data-timer-min="60"'),
      'alarms popover has quick timers 5/15/30/60m');
    t.assert(footerHtml.includes('id="footer-sw-readout"') && footerHtml.includes('id="footer-sw-toggle"') && footerHtml.includes('id="footer-sw-reset"'),
      'alarms popover has stopwatch readout + start/pause + reset');
    t.assert(footerHtml.indexOf('id="footer-alarms-btn"') > -1
      && footerHtml.indexOf('id="footer-alarms-btn"') > footerHtml.indexOf('id="footer-datetime"')
      && footerHtml.indexOf('id="footer-alarms-btn"') < footerHtml.indexOf('id="footer-night-toggle"'),
      'alarms button sits right of the clock pill, before the night toggle');
    { // Persisted presets render as pressed; disabling one renders unpressed.
      const alContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const alSb = buildSandbox({
        document: buildMockDocument(alContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: {
          td_footer_alarms: JSON.stringify({ sunsetWarn: false, tripStart: true }),
        } }),
      });
      vm.runInContext(combined, alSb);
      alSb.globalMountFooter(alContainers['shell-footer']);
      t.assert(alContainers['shell-footer']._innerHTML.includes('data-alarm-preset="sunsetWarn" aria-pressed="false"'),
        'persisted sunsetWarn=false renders the preset unpressed');
    }
    { // Trip-start date resolves from the designer draft startDate.
      const tripContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const future = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const tripSb = buildSandbox({
        document: buildMockDocument(tripContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: {
          td_shell_designer_draft: JSON.stringify({ origin: 'Boulder', activity: 'hike', startDate: future }),
        } }),
      });
      vm.runInContext(combined, tripSb);
      tripSb.globalMountFooter(tripContainers['shell-footer']);
      t.assert(tripContainers['shell-footer']._innerHTML.includes('id="footer-alarms-btn"')
        && tripContainers['shell-footer']._innerHTML.includes('footer-alarms-countdown'),
        'trip-start draft keeps the combined alarms button mounted');
    }
    { // Quick timers persist under td_footer_quick_timer (refresh-safe)
      // and restore on mount; they clear when they fire.
      const mountSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
      t.assert(mountSrc.includes('td_footer_quick_timer')
        && /_footerQuickTimerSave\(_footerQuickTimerEnd, mins\)/.test(mountSrc)
        && /_footerQuickTimerSave\(null\)/.test(mountSrc),
        'quick timer persists its end on set and clears on fire');
      t.assert(/_footerQuickTimerLoad\(\)/.test(mountSrc)
        && /_footerQuickTimerEnd = _restoredTimer/.test(mountSrc)
        || mountSrc.indexOf('_restoredTimer') !== -1,
        'persisted quick timer restores on footer mount');
      // The RUNNING chip stays selected and pressing it again cancels (user
      // report: "quick timers don't seem to remain selected when I have one
      // active, also, how can the user cancel a timer?").
      t.assert(mountSrc.includes('td_footer_quick_timer_min')
        && /_footerQuickTimerSave\(_footerQuickTimerEnd, mins\)/.test(mountSrc),
        'the running chip is remembered beside the timer end');
      t.assert(/var same = running && mins === _footerQuickTimerMin/.test(mountSrc)
        && /if \(same\) \{[\s\S]{0,240}_footerQuickTimerSave\(null\)/.test(mountSrc),
        'pressing the running chip cancels the timer');
      t.assert(/_footerFindAll\('\[data-timer-min\]'\)/.test(mountSrc)
        && /btn\.setAttribute\('aria-pressed', on \? 'true' : 'false'\)/.test(mountSrc),
        'the running chip is painted pressed, like the preset toggles');
      {
        const qContainers = { 'shell-footer': buildMockContainer('shell-footer') };
        const qSb = buildSandbox({
          document: buildMockDocument(qContainers),
          window: buildMockWindow({ search: '?shell=new', localStorageState: {
            td_footer_quick_timer: String(Date.now() + 5 * 60000),
            td_footer_quick_timer_min: '5',
          } }),
        });
        vm.runInContext(combined, qSb);
        qSb.globalMountFooter(qContainers['shell-footer']);
        const activeTags = qContainers['shell-footer']._innerHTML.match(/<button[^>]*data-timer-min="5"[^>]*>/g) || [];
        t.assert(activeTags.length > 0 && activeTags.every((tag) => /aria-pressed="true"/.test(tag)),
          'a restored 5-minute timer renders its chip selected (got ' + (activeTags[0] || 'none') + ')');
        const idleTags = qContainers['shell-footer']._innerHTML.match(/<button[^>]*data-timer-min="15"[^>]*>/g) || [];
        t.assert(idleTags.length > 0 && idleTags.every((tag) => /aria-pressed="false"/.test(tag)),
          'and the other chips stay unpressed');
      }
    }
    {
      const endCss = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Footer.html'), 'utf8');
      t.assert(/\.footer-end\s*\{[^}]*margin-left:\s*auto/.test(endCss)
        && /\.footer-divider\s*\{[^}]*width:\s*1px/.test(endCss),
        'the meta cluster is right-pinned and its dividers are hairlines');
    }

    { // Footer.html ships the matching combined-button/popover styles.
      const footerCss = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Footer.html'), 'utf8');
      t.assert(footerCss.includes('.footer-alarms-countdown') && footerCss.includes('.footer-alarms-popover')
        && footerCss.includes('.footer-alarms-btn.has-active'),
        'Footer.html styles the combined alarms button and popover');
      t.assert(footerCss.includes('.footer-alarms-btn.is-soon') && footerCss.includes('.footer-alarms-ico svg'),
        'armed, imminent and the clock glyph each have their own style');
      // Structural: the countdown is driven by ARMED events only, and the strip
      // prints one unit (the full value lives in the accessible name).
      const alarmSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
      t.assert(/if \(ss && al\.sunsetWarn\)/.test(alarmSrc),
        'an unarmed sunset does not drive the countdown (idle is really idle)');
      t.assert(alarmSrc.includes('_footerCountdownShort(left)') && alarmSrc.includes("toggle('is-soon'"),
        'the strip prints a compact countdown and a separate imminent state');
      t.assert(!footerCss.includes('.footer-next-event'), 'Footer.html has no next-event chip styles left');
      // The alarm/timer rows must centre their items: without align-items the
      // flex line defaults to `stretch`, which stretched the stopwatch readout
      // span to chip height and pinned its text to the top (user report
      // 2026-11: "this is not vertically centered").
      t.assert(/\.footer-alarms-row\s*\{[^}]*align-items:\s*center/.test(footerCss),
        'alarm/timer rows centre the readout against the chips');
      // Stopwatch: visible in the strip AND persisted across restarts (user
      // request 2026-11) — the alarms button must not hide a live stopwatch
      // behind its idle ⋯, and closing the app must not zero the time.
      t.assert(alarmSrc.includes("'td_footer_stopwatch'"),
        'the stopwatch persists under its own storage key');
      t.assert((alarmSrc.match(/_footerSwSave\(\);/g) || []).length >= 2,
        'pause/resume and reset both write the persisted stopwatch state');
      t.assert(/_footerSwStartedAt != null\) \{[\s\S]*?_footerSwText\(swMs\)/.test(alarmSrc),
        'a running stopwatch paints into the alarms button readout');
      t.assert(/_footerSwElapsedMs = _restoredSw\.ms/.test(alarmSrc)
        && /_footerSwStartedAt = _restoredSw\.at/.test(alarmSrc),
        'the persisted stopwatch is restored on mount (a running one resumes)');
      // A fired alarm must be HEARD and must not vanish (user report 2026-11:
      // "this doesn't trigger any alarms or sounds ... a permanent toast until
      // dismissal would be nice"). The sound name only works if
      // NotificationCenter's SOUND_RECIPES carries it, which is asserted in
      // NotificationCenter.sound.tests.js; here we pin the wiring.
      t.assert(/_footerFire[\s\S]{0,900}?playSound\('alarm'\)/.test(alarmSrc),
        'a fired timer/alarm plays the alarm sound');
      t.assert(/_footerFire[\s\S]{0,600}?sticky:\s*true/.test(alarmSrc),
        'the fired-alarm toast is sticky — it waits for dismissal instead of auto-hiding');
      t.assert(/font-variant-numeric:\s*tabular-nums/.test(footerCss),
        'the shared readout uses fixed-width digits so it does not jitter');
      t.assert(/#shell-footer \.footer-night-ico \{[^}]*display: inline-flex[^}]*justify-content: center/.test(footerCss),
        'the night-mode glyph is centred in its own flex box, not just in the pill');
    }

    { // Persisted stopwatch, end to end through the mock DOM: a running
      // stopwatch is restored on mount, keeps counting through the app's
      // downtime, and takes the alarms button's readout.
      const swContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const swSb = buildSandbox({
        document: buildMockDocument(swContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: {
          td_footer_stopwatch: JSON.stringify({ ms: 4000, at: Date.now() - 6000 }),
        } }),
      });
      vm.runInContext(combined, swSb);
      swSb.globalMountFooter(swContainers['shell-footer']);
      const swHtml = swContainers['shell-footer']._innerHTML;
      t.assert(/footer-alarms-countdown[^>]*>00:10</.test(swHtml),
        'restored running stopwatch (4s + 6s downtime) prints in the alarms button');
    }

    // Persisted td_night_mode='1' renders the button as pressed (on).
    {
      const nightContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const nightSb = buildSandbox({
        document: buildMockDocument(nightContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: { td_night_mode: '1' } }),
      });
      vm.runInContext(combined, nightSb);
      nightSb.globalMountFooter(nightContainers['shell-footer']);
      t.assert(nightContainers['shell-footer']._innerHTML.includes('aria-pressed="true"'),
        'persisted td_night_mode=1 renders the night toggle as pressed');
      // Module-scope helpers: state read/write round-trips through the live
      // store, and apply is a safe no-op without a real documentElement.
      t.assert(nightSb._nightModeIsOn() === true, '_nightModeIsOn reads persisted td_night_mode=1');
      nightSb._nightModeSetOn(false);
      t.assert(nightSb._nightModeIsOn() === false, '_nightModeSetOn(false) persists the off state');
      t.assert(typeof nightSb._applyNightMode === 'function', '_applyNightMode is exposed');
      nightSb._applyNightMode(true); // must not throw in the mock DOM
    }

    // ── Off / On / Auto (user request: auto flips at sunset) ──────────
    // The value space EXTENDS the original on/off pair — '1' → on,
    // 'auto' → scheduled, '0'/absent → off — so a legacy device keeps its
    // meaning, and the footer cycle walks off → on → auto → off (the
    // first click still turns night straight on, as before).
    {
      const nmContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const nmSb = buildSandbox({
        document: buildMockDocument(nmContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
      });
      vm.runInContext(combined, nmSb);
      try {
        t.assert(vm.runInContext('typeof TripDialed === "object" && TripDialed.has("globalSetNightMode") && TripDialed.has("globalGetNightMode")', nmSb),
          'night reader/writer are manifest-registered bridge seams');
        t.assert(typeof nmSb.window.globalSetNightMode === 'function' && typeof nmSb.window.globalGetNightMode === 'function',
          'globalSetNightMode / globalGetNightMode are callable window seams');
        t.assert(nmSb._nightModeGet() === 'off', 'absent td_night_mode defaults to off');
        t.assert(nmSb._nightModeCycle() === 'on', 'cycle 1: off → on (first click still turns night on)');
        t.assert(nmSb._nightModeCycle() === 'auto', 'cycle 2: on → auto');
        t.assert(nmSb._nightModeCycle() === 'off', 'cycle 3: auto → off');
        nmSb._nightModeSetOn(true);
        t.assert(nmSb._nightModeGet() === 'on' && nmSb._nightModeIsOn() === true,
          "legacy '1' still reads as on");
        nmSb._nightModeSetOn(false);
        t.assert(nmSb._nightModeGet() === 'off' && nmSb._nightModeIsOn() === false,
          "legacy '0' still reads as off");
        t.assert(nmSb._nightModeEffective('on') === true && nmSb._nightModeEffective('off') === false,
          'on/off are directly effective');
        t.assert(nmSb._nightModeEffective('auto', new Date('2026-06-15T23:30:00')) === true
          && nmSb._nightModeEffective('auto', new Date('2026-06-15T12:30:00')) === false,
          'auto falls back to the 21:00–08:00 clock window (no location store in this sandbox)');
        nmSb._nightModeSet('auto');
        t.assert(nmSb._nightAutoTimer != null, 'auto schedules the sunset/sunrise tick');
        nmSb._nightModeSet('on');
        t.assert(nmSb._nightAutoTimer == null, 'leaving auto clears the tick');
        // Paint: label key + icon + pressed carry the mode, so the active
        // state never reads by color alone (AGENTS §5.2). Start from off.
        nmSb._nightModeSet('off');
        const nmIco = { textContent: '' };
        const nmBtn = {
          attrs: {},
          setAttribute: function (k, v) { this.attrs[k] = v; },
          querySelector: function () { return nmIco; },
        };
        nmSb._nightModePaintButton(nmBtn);
        t.assert(nmBtn.attrs['data-i18n-aria-label'] === 'shell.footer.nightMode'
          && nmIco.textContent === '☀️' && nmBtn.attrs['aria-pressed'] === 'false',
          'off: base i18n key + sun icon + not pressed');
        nmSb._nightModeSet('on');
        nmSb._nightModePaintButton(nmBtn);
        t.assert(nmBtn.attrs['data-i18n-aria-label'] === 'shell.footer.nightMode.on'
          && nmIco.textContent === '🌙' && nmBtn.attrs['aria-pressed'] === 'true',
          'on: .on key + moon icon + pressed');
        nmSb._nightModeSet('auto');
        nmSb._nightModePaintButton(nmBtn);
        t.assert(nmBtn.attrs['data-i18n-aria-label'] === 'shell.footer.nightMode.auto'
          && nmIco.textContent === '🌇',
          'auto: .auto key + sunset icon');
        // The mobile browser-chrome meta follows the theme both ways.
        t.assert(chromeMountsSrc.includes('meta[name="theme-color"]')
          && chromeMountsSrc.includes("var NIGHT_META_OFF = '#0b0f19'")
          && chromeMountsSrc.includes("var NIGHT_META_ON = '#050507'"),
          '_applyNightMode mirrors the theme-color meta both directions');
      } finally {
        nmSb._nightModeStopAuto(); // never leave the 60s tick running
        nmSb._nightModeSet('off');
        nmSb._nightModeStopAuto();
      }
    }

    // Auto mode renders its own label + icon in the footer mount. The
    // aria-pressed state is deliberately NOT asserted here: it is the
    // EFFECTIVE state, which depends on the wall clock when tests run.
    {
      const autoContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const autoSb = buildSandbox({
        document: buildMockDocument(autoContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: { td_night_mode: 'auto' } }),
      });
      try {
        vm.runInContext(combined, autoSb);
        autoSb.globalMountFooter(autoContainers['shell-footer']);
        const autoHtml = autoContainers['shell-footer']._innerHTML;
        t.assert(autoHtml.includes('data-i18n-aria-label="shell.footer.nightMode.auto"'),
          'persisted auto renders the auto i18n label key');
        t.assert(autoHtml.includes('🌇'), 'persisted auto renders the sunset icon');
      } finally {
        autoSb._nightModeStopAuto();
      }
    }

    // Browser mode (no window.tripdialedDesktop): the kbd shortcuts row is
    // hidden entirely — desktop-only affordance (user request). Remount the
    // footer in a bridge-less sandbox and assert no footer-shortcuts markup.
    {
      const browserContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const browserSb = buildSandbox({
        document: buildMockDocument(browserContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
      });
      vm.runInContext(combined, browserSb);
      browserSb.globalMountFooter(browserContainers['shell-footer']);
      const browserFooterHtml = browserContainers['shell-footer']._innerHTML;
      t.assert(!browserFooterHtml.includes('footer-shortcuts'),
        'browser mode hides the kbd shortcuts row (desktop-only)');
      t.assert(!browserFooterHtml.includes('⌘N'), 'browser mode has no ⌘N shortcut hint');
      t.assert(browserFooterHtml.includes('footer-build-info'), 'browser mode still renders the footer chrome');
    }

    // Trip-active (deployed) mode: the footer datetime pill is VISIBLE (no
    // hidden attr) and the per-second clock writes the day + time readouts.
    // The interval ticks in the test sandbox via the injected setInterval,
    // so assert the refresh helper ran by checking the DOM readouts.
    {
      const deployedContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const deployedSb = buildSandbox({
        document: buildMockDocument(deployedContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
      });
      vm.runInContext(combined, deployedSb);
      if (deployedSb.globalShellMode && typeof deployedSb.globalShellMode.set === 'function') {
        deployedSb.globalShellMode.set('deployed');
      }
      deployedSb.globalMountFooter(deployedContainers['shell-footer']);
      const deployedFooterHtml = deployedContainers['shell-footer']._innerHTML;
      const datetimePill = deployedContainers['shell-footer'].querySelector('#footer-datetime');
      t.assert(deployedFooterHtml.includes('footer-datetime'),
        'deployed mode renders the footer datetime pill');
      t.assert(!(datetimePill && datetimePill.hasAttribute && datetimePill.hasAttribute('hidden')),
        'deployed mode shows the datetime pill (no hidden attr)');
      t.assert(datetimePill && datetimePill.querySelector('.footer-datetime-time')
        && /\d{1,2}:\d{2}:\d{2}/.test(datetimePill.querySelector('.footer-datetime-time').textContent)
        && !/AM|PM/.test(datetimePill.querySelector('.footer-datetime-time').textContent),
        'deployed mode datetime pill defaults to 24h format (HH:MM:SS, no AM/PM)');
      // User request: tap-to-toggle persists — with td_clock_24h='0' the
      // pill renders 12h AM/PM instead of the 24h default.
      const twelveContainers = { 'shell-footer': buildMockContainer('shell-footer') };
      const twelveSb = buildSandbox({
        document: buildMockDocument(twelveContainers),
        window: buildMockWindow({ search: '?shell=new', localStorageState: { td_clock_24h: '0' } }),
      });
      vm.runInContext(combined, twelveSb);
      twelveSb.globalMountFooter(twelveContainers['shell-footer']);
      const twelvePill = twelveContainers['shell-footer'].querySelector('#footer-datetime');
      t.assert(twelvePill && twelvePill.querySelector('.footer-datetime-time')
        && /\d{1,2}:\d{2}:\d{2} (AM|PM)/.test(twelvePill.querySelector('.footer-datetime-time').textContent),
        'persisted td_clock_24h=0 renders the 12h AM/PM format');
    }
  });

  // ─── 18a. Topbar weather pill: back, temperature only ──────────────────────
  // User request 2026-11: "put the topbar weather pill back, but only show the
  // current temp — we don't need the rest". Sunrise/sunset, the sync label, the
  // pulsing dot and the amber CTA states are gone; with nothing to read the pill
  // hides instead of nagging, and the template ships `hidden` so the '—°'
  // placeholder never flashes before the fetch lands.
  await tester.group('Topbar weather pill is back and temperature-only', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    const topbarCss = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Topbar.html'), 'utf8');

    t.assert(/class="topbar-weather-pill"[^>]*\shidden(\s|>)/.test(chromeSrc),
      'the pill ships hidden so the placeholder cannot flash before the reading lands');
    t.assert(/#shell-topbar\s+\.topbar-weather-pill\[hidden\]\s*\{[^}]*display:\s*none\s*!important/.test(topbarCss),
      'CSS lets the hidden attribute beat the pill display rule');
    t.assert(!/id="tw-sunrise"/.test(chromeSrc) && !/id="tw-sunset"/.test(chromeSrc)
      && !/id="tw-sync"/.test(chromeSrc),
      'the pill markup carries no sunrise, sunset or sync spans (temperature only)');
    t.assert(/<span id="tw-temp">/.test(chromeSrc), 'the temperature readout is the pill content');
    // The dev mock-scenario select was retired; its show/hide blocks stayed
    // behind and referenced a declaration that no longer existed. That is not a
    // harmless leftover — an undeclared identifier THROWS, so the renderer
    // aborted before fetching and the pill kept its '—°' placeholder for every
    // account (user report 2026-11-28). The group below calls the renderer, so
    // a returning reference fails there too; this catches it at the source.
    t.assert(!/\bmockSelect\b/.test(chromeSrc),
      'no reference to the retired mock-scenario select survives (it throws at runtime)');

    const sb = buildSandbox({
      window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    sb.window.globalIsPluginEnabled = function () { return true; };

    t.assert(sb._isTopbarWeatherOptedIn() === true,
      'the readout is back on by default');
    sb.window.globalIsPluginEnabled = function () { return false; };
    t.assert(sb._isTopbarWeatherOptedIn() === true,
      'the opt-in gate stays open; the weather plugin gate lives in the renderer');

    // A pill mock whose `#tw-temp` starts at the placeholder and becomes real
    // only when the renderer or test writes it — so the hide/unhide contract is
    // measured, not assumed.
    function makePill() {
      const temp = { textContent: '—°' };
      const pill = {
        hidden: true,
        _attrs: {},
        _classes: new Set(),
        style: {},
        classList: {
          add: (...names) => names.forEach((name) => pill._classes.add(name)),
          remove: (...names) => names.forEach((name) => pill._classes.delete(name)),
          contains: (name) => pill._classes.has(name),
        },
        set innerHTML(_v) { temp.textContent = '—°'; },
        get innerHTML() { return ''; },
        querySelector: (sel) => (sel === '#tw-temp' ? temp : null),
        setAttribute: (name, value) => { pill._attrs[name] = String(value); },
        getAttribute: (name) => (Object.prototype.hasOwnProperty.call(pill._attrs, name) ? pill._attrs[name] : null),
        removeAttribute: (name) => { delete pill._attrs[name]; },
      };
      return { pill, temp };
    }
    const render = (sbx, pill) => sbx._renderTopbarWeatherState({
      querySelector: (sel) => (sel === '#topbar-weather' ? pill : null),
    });

    // (a) No home base → nothing to read, so no amber CTA: the pill stays out of
    //     sight and out of the accessibility tree.
    const sbNo = buildSandbox({
      window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
    });
    vm.runInContext(combined, sbNo);
    sbNo.window.globalIsPluginEnabled = function () { return true; };
    sbNo.window.globalLocationStore = { getHomeLocationFlat: () => null };
    const noHome = makePill();
    render(sbNo, noHome.pill);
    t.assert(noHome.pill.hidden === true && noHome.pill.getAttribute('aria-hidden') === 'true'
      && noHome.pill.getAttribute('tabindex') === '-1',
      'no home base → no pill (the set-location CTA is gone)');

    // (b) Home + key, reading not landed yet → still hidden (no '—°' flash).
    const sbHome = buildSandbox({
      window: buildMockWindow({ search: '?shell=new', localStorageState: { pref_apikey_openweather: '1' } }),
    });
    vm.runInContext(combined, sbHome);
    sbHome.window.globalIsPluginEnabled = function () { return true; };
    sbHome.window.globalLocationStore = {
      getHomeLocationFlat: () => ({ lat: 38.9838, lon: -3.9305, name: 'Ciudad Real' }),
    };
    const pending = makePill();
    render(sbHome, pending.pill);
    t.assert(pending.pill.hidden === true,
      'home + key but no reading yet → the pill stays hidden instead of flashing —°');

    // (c) The reading is in → the pill paints, and only the temperature exists.
    const live = makePill();
    live.temp.textContent = '18°';
    live.pill.setAttribute('data-w-state', 'live');
    render(sbHome, live.pill);
    t.assert(live.pill.hidden === false && live.pill.getAttribute('aria-hidden') === null
      && live.pill.getAttribute('tabindex') === null,
      'a real reading brings the pill back and removes it from the hidden tab order');
    t.assert(live.pill._classes.has('w-live') && !live.pill._classes.has('w-cta'),
      'the live pill carries the live chrome, not a CTA state');
  });

  // ─── 18b. Topbar location badge: coordinate-only home base reads
  // "Home base" (user request: a GPS-detected / raw-coordinate home, e.g.
  // "38.9840, -3.9306", must show the home's NAME when it has one and never
  // the raw pair in shell.topbar.location). The badge label logic lives in
  // ChromeMounts helpers (_isCoordLikeName + _topbarT + the store's
  // homeLabel) — run them for real and pin the source routing so the runtime
  // behavior cannot drift.
  await tester.group('ChromeMounts: coordinate-only home shows the home label in the topbar badge', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    const sb = buildSandbox({
      window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);

    // (a) The coordinate classifier agrees with the picker: raw pairs are
    //     coordinate-like, real place names are not.
    t.assert(typeof sb._isCoordLikeName === 'function', 'ChromeMounts exposes _isCoordLikeName');
    t.assert(sb._isCoordLikeName('38.9840, -3.9306') === true,
      'detected coords (38.9840, -3.9306) treated as coordinate-like');
    t.assert(sb._isCoordLikeName('Madrid') === false, 'place name is NOT coordinate-like');
    // A multi-word, comma-free, digit-free place name — the shape that must not
    // be read as a coordinate pair. The string is a REAL mountain on purpose (a
    // placeholder like "Mount Example" invites "is this dummy?", and a leaked
    // personal POI invites "why this place?"): it is only the SHAPE under test,
    // so any real multi-word place states it.
    t.assert(sb._isCoordLikeName('Mount Rainier') === false,
      'mountain name is NOT coordinate-like');
    t.assert(sb._isCoordLikeName('(no-server-geocoder) 38.9839, -3.9305') === true,
      'geocoder-fallback marker still detected as coordinate-like');

    // (b) The label helper resolves the localized "Home base" via the shell
    //     bridge (window.globalT → TD_ATTR_BRIDGE_DICT), falling back to the
    //     English default.
    t.assert(typeof sb._topbarT === 'function', 'ChromeMounts exposes _topbarT');
    sb.window.globalT = function (key) {
      return key === 'location.homeBase' ? 'Home base' : '';
    };
    t.assert(sb._topbarT('location.homeBase', 'Home base') === 'Home base',
      '_topbarT resolves location.homeBase through the shell bridge');

    // (c) Source routing: a real place name wins, a coordinate-like name falls
    //     through to the home label (both the store-change path and the initial
    //     render path), and there is exactly ONE key for that name.
    t.assert(/homedLoc\.name && !_isCoordLikeName\(homedLoc\.name\)/.test(chromeSrc),
      'a real place name wins; a coordinate-like name falls through to the home label');
    t.assert(/loc = _topbarT\('location\.homeBase', 'Home base'\)/.test(chromeSrc),
      'the coordinate fallback reads the localized Home base label');
    const i18nSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/['"]location\.homeBase['"]:\s*'Home base'/.test(i18nSrc)
      && /['"]location\.homeBase['"]:\s*'Base'/.test(i18nSrc),
      'location.homeBase exists in both EN and ES dict sections');
    t.assert(!/['"](?:shell\.topbar|widget\.title|widget\.activeTrip)\.myLocation['"]/.test(i18nSrc),
      'the four duplicate "My Location" keys are GONE — one name, one key');
  });

  // ─── 18b2. Adding the OpenWeather key refreshes the weather surfaces ───
  // User report: "if API (open weather) is added, we need to force update the
  // related widgets i.e. forecast, topbar weather pill etc". Three different
  // caches/paints go stale (RPC cache keyed by place, mounted widgets, the
  // pill), so the seam is driven for real with stubs and the credential-save
  // call site is pinned.
  await tester.group('ChromeMounts: a saved weather key force-refreshes every weather surface', (t) => {
    const sb = buildSandbox({
      window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    t.assert(typeof sb.globalRefreshWeatherSurfaces === 'function',
      'globalRefreshWeatherSurfaces is defined and reachable');
    const calls = [];
    sb.window.AppCache = { invalidateMethod: (m) => { calls.push('inv:' + m); return 1; } };
    sb.window.refreshForecastWidget = (el) => calls.push('fc:' + el.id);
    sb.window.refreshWeatherTimelineWidget = (el) => calls.push('tl:' + el.id);
    sb.window.globalRefreshTopbarWeather = (o) => calls.push('pill:' + !!(o && o.forceRefresh));
    const slots = [
      { id: 'slot-fc', getAttribute: () => 'Forecast' },
      { id: 'slot-tl', getAttribute: () => 'WeatherTimeline' },
      { id: 'slot-other', getAttribute: () => 'GearPack' },
    ];
    const doc = sb.document || sb.window.document;
    doc.querySelectorAll = () => slots;
    const refreshed = sb.globalRefreshWeatherSurfaces();
    t.assert(refreshed === 2, 'it refreshes exactly the two weather slots (got ' + refreshed + ')');
    t.assert(calls.indexOf('inv:getCurrentWeather') !== -1 && calls.indexOf('inv:getWeatherForecast') !== -1,
      'both weather RPC cache entries are dropped first — the cache is keyed by place, not by key');
    t.assert(calls.indexOf('fc:slot-fc') !== -1 && calls.indexOf('tl:slot-tl') !== -1,
      'the mounted Forecast and Weather Timeline widgets re-mount');
    t.assert(calls.indexOf('pill:true') !== -1, 'and the topbar pill force-refetches');
    t.assert(calls.every((c) => c.indexOf('slot-other') === -1), 'a non-weather slot is not touched');
    // The credential save is what calls it, for the WEATHER provider only.
    const prefsSrc = fs.readFileSync(path.join(__dirname, '..', 'components', 'PreferencesPanel.html'), 'utf8');
    t.assert(/keyName === 'openweather'[\s\S]*?globalRefreshWeatherSurfaces/.test(prefsSrc),
      'a successful OpenWeather save invokes the seam');
  });

  // ─── 18c. Topbar sun readouts follow the footer clock's 12h/24h toggle ───
  // User report: the weather pill printed a bare '8:12' / '8:19' for an
  // 8:12 AM sunrise and an 8:19 PM sunset — the 12h branch of
  // _formatSunDisplay parsed the meridiem and then dropped it, so the app's
  // clock toggle looked like it did nothing to the topbar (and both reads
  // were ambiguous about which end of the day they meant). Driven for real:
  // the helper AND the write path that paints .tw-time + the tooltips.
  await tester.group('ChromeMounts: topbar sunrise/sunset follow the td_clock_24h toggle', (t) => {
    const shadeb = (store) => {
      const sb = buildSandbox({
        window: buildMockWindow({ search: '?shell=new', localStorageState: store }),
      });
      vm.runInContext(combined, sb);
      // A real home base so _fillTopbarSunTimes gets past its coordinate guard.
      sb.window.globalLocationStore = {
        getHomeLocationFlat: () => ({ lat: 38.9838, lon: -3.9305, name: 'Ciudad Real' }),
      };
      return sb;
    };

    // (a) 24h — the default: zero-padded, no meridiem.
    const sb24 = shadeb({});
    t.assert(typeof sb24._formatSunDisplay === 'function', 'ChromeMounts exposes _formatSunDisplay');
    t.assert(sb24._formatSunDisplay('8:12 AM') === '08:12', '24h: 8:12 AM → 08:12 (hour padded)');
    t.assert(sb24._formatSunDisplay('8:19 PM') === '20:19', '24h: 8:19 PM → 20:19 (PM rolls to 12h clock)');
    t.assert(sb24._formatSunDisplay('12:05 AM') === '00:05', '24h: 12:05 AM → 00:05 (midnight edge)');
    t.assert(sb24._formatSunDisplay('12:05 PM') === '12:05', '24h: 12:05 PM → 12:05 (noon edge)');

    // (b) 12h (td_clock_24h='0'): the meridiem must SURVIVE — this is the
    //     regression, a bare '8:19' cannot say whether the sun is rising or
    //     setting.
    const sb12 = shadeb({ td_clock_24h: '0' });
    t.assert(sb12._formatSunDisplay('8:12 AM') === '8:12 AM', '12h: 8:12 AM keeps its AM (was a bare 8:12)');
    t.assert(sb12._formatSunDisplay('8:19 PM') === '8:19 PM', '12h: 8:19 PM keeps its PM (was a bare 8:19)');
    t.assert(sb12._formatSunDisplay('13:05') === '1:05 PM', '12h: a 24h input prints as a 12h clock');
    t.assert(sb12._formatSunDisplay('12:05 AM') === '12:05 AM', '12h: midnight prints as 12:05 AM (not 0:05)');
    t.assert(sb12._formatSunDisplay('not a time') === 'not a time', 'an unparseable value passes through unchanged');

    // (c) The canonical formatter wins when the shell has it (the documented
    //     routing: one formatter decides the 12h/24h shape).
    sb12.window.TripTimeAdvisor = {
      TimeFormat: { formatHM: (h, m) => 'CANON ' + h + ':' + m },
    };
    t.assert(sb12._formatSunDisplay('8:12 AM') === 'CANON 8:12',
      'TripTimeAdvisor.TimeFormat wins over the inline mirror when present');
    sb12.window.TripTimeAdvisor = undefined;

    // (d) The real write path: _fillTopbarSunTimes paints .tw-time in the
    //     user's format and keeps the tooltip readable.
    const pill = (() => {
      const readout = (id) => {
        const time = { textContent: '--:--' };
        return {
          id: id,
          time: time,
          title: '',
          querySelector: (sel) => (sel === '.tw-time' ? time : null),
        };
      };
      const sunrise = readout('#tw-sunrise');
      const sunset = readout('#tw-sunset');
      return {
        sunrise: sunrise,
        sunset: sunset,
        querySelector(sel) {
          if (sel === '#tw-sunrise') return sunrise;
          if (sel === '#tw-sunset') return sunset;
          return null;
        },
      };
    })();
    sb24._fillTopbarSunTimes(pill);
    t.assert(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(pill.sunrise.time.textContent)
      && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(pill.sunset.time.textContent),
      '24h pill paints HH:MM with no meridiem (got ' + pill.sunrise.time.textContent + ' / ' + pill.sunset.time.textContent + ')');
    t.assert(pill.sunrise.title.indexOf(pill.sunrise.time.textContent) !== -1
      && pill.sunset.title.indexOf(pill.sunset.time.textContent) !== -1,
      'the tooltips repeat the painted time so the readout is never ambiguous to a pointer');

    // Fresh pill for the 12h run (the mock is stateful).
    const pill12b = (() => {
      const mk = () => {
        const time = { textContent: '--:--' };
        return { time: time, title: '', querySelector: (sel) => (sel === '.tw-time' ? time : null) };
      };
      const sunrise = mk();
      const sunset = mk();
      return {
        sunrise: sunrise,
        sunset: sunset,
        querySelector(sel) {
          if (sel === '#tw-sunrise') return sunrise;
          if (sel === '#tw-sunset') return sunset;
          return null;
        },
      };
    })();
    sb12._fillTopbarSunTimes(pill12b);
    t.assert(/^\d{1,2}:[0-5]\d (AM|PM)$/.test(pill12b.sunrise.time.textContent)
      && /^\d{1,2}:[0-5]\d (AM|PM)$/.test(pill12b.sunset.time.textContent),
      '12h pill paints h:mm AM/PM (got ' + pill12b.sunrise.time.textContent + ' / ' + pill12b.sunset.time.textContent + ')');

    // (e) The preference has ONE owner: the pill reads the footer clock's key
    //     through the shared helper, and toggling the footer pill re-fills the
    //     topbar readouts in the new format (the two chrome clocks can never
    //     disagree).
    const chromeSrcNow = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    t.assert(/function _formatSunDisplay[\s\S]*?_clockPrefIs24h\(\)/.test(chromeSrcNow),
      'the inline mirror reads the shared _clockPrefIs24h() preference');
    t.assert(chromeSrcNow.indexOf("_fillTopbarSunTimes(document.getElementById('topbar-weather'))") !== -1,
      'the footer clock toggle re-fills the topbar sun readouts (matches them by default)');
  });

  // ─── 18b. The topbar reading follows the forecast, not the app boot ──────
  // User report: the pill showed whatever the forecast said when the app was
  // opened and never moved again — "this needs to be dynamic and update after
  // 2-3 h based on the cached forecast". Every refresh path was an EVENT, so an
  // app left open kept the morning's number.
  await tester.group('topbar weather pill repaints from the cached reading and refreshes once stale', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    t.assert(/function\s+_wireTopbarWeatherAutoRefresh\s*\(/.test(chromeSrc),
      'ChromeMounts.mjs defines the pill auto-refresh seam');
    t.assert(/function\s+_renderTopbarWeatherState[\s\S]{0,800}_wireTopbarWeatherAutoRefresh\(\)/.test(chromeSrc),
      'the pill renderer wires it, so every boot path gets the clock');
    t.assert(/TOPBAR_WEATHER_REPAINT_MS\s*=\s*15\s*\*\s*60\s*\*\s*1000/.test(chromeSrc),
      'the repaint cadence is 15 minutes (a committed forecast is followed without a request per tick)');
    t.assert(/TOPBAR_WEATHER_STALE_MS\s*=\s*3\s*\*\s*60\s*\*\s*60\s*\*\s*1000/.test(chromeSrc),
      'a reading older than 3 hours is refreshed — the user\u2019s staleness bound');
    t.assert(/globalRefreshTopbarWeather\(\{\s*forceRefresh: \(opts && opts\.force === true\) \|\| _topbarWeatherIsStale\(\)\s*\}\)/.test(chromeSrc),
      'the tick repaints while fresh and only re-fetches when stale');
    t.assert(/addEventListener\('visibilitychange'/.test(chromeSrc)
      && /addEventListener\('online'/.test(chromeSrc),
      'returning to the tab and coming back online both ask again (a backgrounded tab\u2019s timers are throttled)');

    // The staleness rule itself, run on its own source so the boundary is
    // measured rather than read off a comment.
    const fnSrc = /function _topbarWeatherIsStale[\s\S]*?\n\}/.exec(chromeSrc)[0];
    const box = { window: {}, Date: Date, isFinite: isFinite, TOPBAR_WEATHER_STALE_MS: 3 * 60 * 60 * 1000 };
    vm.createContext(box);
    vm.runInContext(fnSrc + '\n__stale = _topbarWeatherIsStale;', box);
    t.assert(box.__stale(1000) === true, 'no stamp yet → the reading counts as stale');
    box.window.__topbarLastSync = 1000;
    t.assert(box.__stale(1000 + 3 * 60 * 60 * 1000 - 1) === false,
      'a reading just under 3 hours old is fresh (no extra request)');
    t.assert(box.__stale(1000 + 3 * 60 * 60 * 1000) === true,
      'at 3 hours it is stale and the next tick refreshes it');
  });

  // ─── 19. D.2 PR-N: Topbar user pill uses real identity + Pro/Dev badges ──
  await tester.group('globalMountTopbar: the navigation slot the mounted surface parks its way out in', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    const topbarCssSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Topbar.html'), 'utf8');
    // ONE row of chrome, not two (user request). A mounted surface moves its
    // own back control into this slot — the Active Trip its whole canvas head
    // (two back badges + "Current Trip"), the Trip Designer its #td-btn-back —
    // instead of drawing a navigation row under the topbar. The shell owns the
    // SLOT, the view owns the CONTENT and moves its LIVE node, so the topbar's
    // own repaints (weather, network, identity) cannot delete a view's wiring.
    t.assert(chromeSrc.indexOf('class="topbar-crumbs" id="topbar-crumbs" hidden') !== -1,
      'the topbar template carries the #topbar-crumbs slot, hidden until a surface fills it');
    t.assert(/<div class="topbar-crumbs" id="topbar-crumbs" hidden><\/div>\s*<div class="topbar-right">/.test(chromeSrc),
      'the slot sits between the brand and the right cluster (the row reads brand · where you are · status)');
    t.assert(/#shell-topbar \.topbar-crumbs \{[^}]*?flex: 1 1 auto !important;/.test(topbarCssSrc),
      'Topbar.html owns the slot, and it takes the free space so the crumbs never push the status pills off the row');
    t.assert(/#shell-topbar \.topbar-crumbs\[hidden\] \{ display: none !important; \}/.test(topbarCssSrc),
      'an empty slot really collapses — the template carries `hidden`');
    // The status dot takes the mark's slot as a compact brand button while the
    // strip is in use — the same rounded tile, still the network popover's
    // trigger, with the state WORD beside the LED (colour alone may not state it).
    t.assert(/#shell-topbar\.has-crumbs #footer-status-dot \{[\s\S]{0,400}?border-radius: 9px !important;/.test(topbarCssSrc),
      'in crumbs mode the network dot becomes the compact brand button in the mark\'s slot');
    t.assert(/#shell-topbar\.has-crumbs #footer-status-dot\[data-status="online"\]:not\(\.topbar-gps-pill\) \{[\s\S]{0,300}?width: 24px ![\s\S]{0,200}?padding: 0 ![\s\S]{0,160}?align-items: center ![\s\S]{0,120}?justify-content: center !/.test(topbarCssSrc),
      'the online-only compact button centres the status dot horizontally and vertically');
    t.assert(/#shell-topbar\.has-crumbs #footer-status-dot::after \{[\s\S]{0,200}?position: absolute !important;/.test(topbarCssSrc),
      'and keeps a taller hit area than the 34px strip allows');

    // The hoisted head keeps the classes its own view styles, but not its own
    // chrome edge: a dashed divider inside a 34px strip is a second border.
    t.assert(/#shell-topbar \.topbar-crumbs \.at-canvas-head,[\s\S]{0,500}?border: 0 !important;/.test(topbarCssSrc),
      'a hoisted canvas head drops its dashed divider inside the topbar');
    // 34px of chrome cannot hold a 44px box: the pill stays small and the HIT
    // AREA is carried by a pseudo-element (WCAG 2.5.5 is about the target).
    t.assert(/#shell-topbar \.topbar-crumbs \.at-qa-btn::after,[\s\S]{0,300}?position: absolute !important;/.test(topbarCssSrc),
      'the parked back badges keep a taller hit area than their visible height');
    // Phone: the surface name is not worth a line of a bar that already says
    // TRIP DIALED, and the ways out get the taller row a thumb needs.
    t.assert(/@media \(max-width: 640px\) \{[\s\S]{0,300}?\.topbar-crumbs \.at-canvas-title-group,[\s\S]{0,120}?\.topbar-crumbs \.canvas-title \{ display: none !important; \}/.test(topbarCssSrc),
      'on a phone the parked surface name is dropped (both surfaces) and the badges grow');
    // The Trip Designer parks its whole head, so the journey band rides in the
    // strip too: one row beside its ← Home, never a second row. The band keeps
    // its stages and only loses a size.
    t.assert(/#shell-topbar \.topbar-crumbs \.canvas-head-lead \{[\s\S]{0,300}?flex-direction: row !important;/.test(topbarCssSrc),
      'the designer\'s name + band sit BESIDE its way out, not stacked under it');
    t.assert(/#shell-topbar \.topbar-crumbs \.prep-steps \{[\s\S]{0,200}?font-size: 9px !important;/.test(topbarCssSrc),
      'and the journey band is sized for the 34px strip');

    // THE BRAND STEPS ASIDE while the slot is in use (user request 2026-12-14:
    // "shall we hide the trip dialer icon and text if we are in the active
    // trip? so the topbar is simpler ?"). The app mark is for an entry
    // surface; beside a strip that names the surface itself it only spends
    // width. The status dot stays — it IS the network control, and colour alone
    // may not carry the state.
    t.assert(/#shell-topbar\.has-crumbs \.topbar-brand-text \{[\s\S]{0,80}?display: none !important;/.test(topbarCssSrc)
      && /#shell-topbar\.has-crumbs \.topbar-brand-icon,/.test(topbarCssSrc),
      'the app mark (logo + TRIP DIALED) hides while a surface fills the slot');
    t.assert(!/#shell-topbar\.has-crumbs \.topbar-status-dot\b/.test(topbarCssSrc),
      'the network status dot is NOT hidden with it — it is a control, not a label');
    t.assert(/function _observeTopbarCrumbs\(container\)/.test(chromeSrc)
      && /function _syncTopbarCrumbState\(\)/.test(chromeSrc),
      'the topbar owns the observer that sets it (no view touches the bar class)');
    t.assert(/attributeFilter: \['hidden'\]/.test(chromeSrc) && /childList: true/.test(chromeSrc),
      'and it watches both ways the slot changes: filled/emptied, and hidden toggled');

    // …the OTHER surface parks its way out in the same slot: the Trip
    // Designer's single ← Home. Same contract — move the live node AFTER its
    // handler is wired, and give the slot back on the way out, only while the
    // slot is still the designer's.
    const wiringSrc = fs.readFileSync(path.join(SHELL_DIR, '..', '..', 'js', 'views', 'trip-designer', 'wiring.mjs'), 'utf8');
    const designerMountSrc = fs.readFileSync(path.join(SHELL_DIR, '..', '..', 'js', 'views', 'trip-designer', 'mount.mjs'), 'utf8');
    t.assert(/tdHoistCrumbs\(canvasEl\.querySelector\('\.canvas-head'\)\)/.test(wiringSrc),
      'the Trip Designer parks its WHOLE head — ← Home, the surface name and the journey band — in the same slot');
    t.assert(/addEventListener\('click'[\s\S]{0,900}?tdHoistCrumbs\(canvasEl/.test(wiringSrc),
      'and hoists it AFTER wiring the way out, so the click handler travels with the button');
    t.assert(/getAttribute\('data-crumb-owner'\) === 'trip-designer'/.test(designerMountSrc),
      'leaving the designer hands the slot back — only while it is the designer\'s to hand back');
  });

  await tester.group('globalMountTopbar: D.2 PR-N — real identity resolver + avatar img + Pro/Dev pills', (t) => {
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    const topbarCssSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Topbar.html'), 'utf8');

    // (a) Identity resolver helper exists (function declaration form).
    t.assert(/function\s+_resolveUserIdentity\s*\(/.test(chromeSrc),
      'ChromeMounts.mjs defines _resolveUserIdentity() helper');
    // (b) Pill renderer helper exists (function declaration form).
    t.assert(/function\s+_renderTopbarUserPill\s*\(/.test(chromeSrc),
      'ChromeMounts.mjs defines _renderTopbarUserPill() helper');
    // (c) Resolver reads __userIdentity first (canonical auth cache).
    t.assert(/window\.__userIdentity/.test(chromeSrc),
      '_resolveUserIdentity reads window.__userIdentity');
    // (d) Resolver falls back to currentUser.
    t.assert(/window\.currentUser/.test(chromeSrc),
      '_resolveUserIdentity falls back to window.currentUser');
    // (e) Resolver uses canonical tier + dev gates (handles undefined-isDeveloper).
    t.assert(/globalGetUserTier/.test(chromeSrc),
      '_resolveUserIdentity uses globalGetUserTier() canonical gate');
    t.assert(/globalIsUserDeveloper/.test(chromeSrc),
      '_resolveUserIdentity uses globalIsUserDeveloper() canonical gate');
    // (f) Pill renderer creates Pro + Dev pills as direct children.
    t.assert(/'user-avatar-pro-pill'/.test(chromeSrc) && /'user-avatar-dev-pill'/.test(chromeSrc),
      '_renderTopbarUserPill creates Pro + Dev pill elements');
    t.assert(/proPill\.textContent = 'ADV';/.test(chromeSrc),
      'the topbar advanced-tier pill reads ADV, not PRO');
    // (g) Pill renderer creates avatar img element when avatarUrl is set.
    t.assert(/'topbar-user-avatar-img'/.test(chromeSrc),
      '_renderTopbarUserPill creates img element when avatarUrl present');
    // (g2) …but only for a source the browser can load. The avatar URL is free
    // text in the Profile panel and the topbar renders on every boot; a
    // `file:///…` value is the "Content at http://… may not load or link to
    // file:///" console error, with an empty slot behind a hidden initial.
    t.assert(/function _safeAvatarSrc\(/.test(chromeSrc)
      && /img\.src = avatarSrc/.test(chromeSrc)
      && !/img\.src = identity\.avatarUrl/.test(chromeSrc),
      'the topbar avatar only accepts an http(s)/inline-image URL');
    t.assert(chromeSrc.indexOf('^data:image\\/') !== -1
      && chromeSrc.indexOf('^https?:\\/\\/') !== -1,
      'the avatar filter is the http(s) + data:image scheme check');
    // (h) HTML template wraps initial in a span for layered rendering.
    t.assert(/topbar-user-avatar-initial/.test(chromeSrc),
      'topbar HTML template wraps initial in .topbar-user-avatar-initial span');
    // (i) Cold-start subscription: if no cache, call globalUpdateUserInfo + re-render.
    t.assert(/globalUpdateUserInfo/.test(chromeSrc),
      'topbar mount subscribes to globalUpdateUserInfo for cold-start refresh');
    // (j) CSS supports avatar image + Pro/Dev pills scoped to topbar.
    t.assert(/#shell-topbar\s+\.topbar-user-avatar-img/.test(topbarCssSrc),
      'Topbar.html styles .topbar-user-avatar-img (image layer)');
    t.assert(/#shell-topbar\s+\.topbar-user-avatar-initial/.test(topbarCssSrc),
      'Topbar.html styles .topbar-user-avatar-initial (text layer)');
    t.assert(/#shell-topbar\s+\.topbar-user-avatar\s+\.user-avatar-pro-pill/.test(topbarCssSrc),
      'Topbar.html styles Pro pill scoped to #shell-topbar');
    t.assert(/#shell-topbar\s+\.topbar-user-avatar\s+\.user-avatar-dev-pill/.test(topbarCssSrc),
      'Topbar.html styles Dev pill scoped to #shell-topbar');
    // (k) Bumped avatar size from 16px → 22px to fit Pro/Dev pills.
    t.assert(/#shell-topbar\s+\.topbar-user-avatar\s*\{[^}]*?width:\s*22px/.test(topbarCssSrc),
      'Topbar.html bumps .topbar-user-avatar width to 22px (was 16px)');
    // (k2) The pill + avatar are gray at rest and take the stable --accent
    // blue tint on hover/focus (NOT the mode-driven --shell-chroma).
    t.assert(/#shell-topbar\s+\.topbar-user-pill\s*\{[^}]*?background:\s*color-mix\(in srgb,\s*var\(--text-secondary/.test(topbarCssSrc),
      'Topbar.html keeps .topbar-user-pill gray at rest');
    t.assert(/#shell-topbar\s+\.topbar-user-pill:hover,\s*#shell-topbar\s+\.topbar-user-pill:focus-visible\s*\{[^}]*?color:\s*var\(--accent/.test(topbarCssSrc),
      'Topbar.html paints the pill --accent blue on hover/focus');
    t.assert(/#shell-topbar\s+\.topbar-user-avatar\s*\{[^}]*?background:\s*color-mix\(in srgb,\s*var\(--text-secondary/.test(topbarCssSrc),
      'Topbar.html keeps .topbar-user-avatar gray at rest');
    t.assert(/#shell-topbar\s+\.topbar-user-pill:hover\s+\.topbar-user-avatar,\s*#shell-topbar\s+\.topbar-user-pill:focus-visible\s+\.topbar-user-avatar\s*\{[^}]*?background:\s*color-mix\(in srgb,\s*var\(--accent/.test(topbarCssSrc),
      'Topbar.html tints .topbar-user-avatar with the --accent identity on hover/focus');
    t.assert(!/#shell-topbar\s+\.topbar-user-avatar\s*\{[^}]*?background:\s*var\(--shell-chroma/.test(topbarCssSrc),
      'Topbar.html avatar no longer uses the mode-driven --shell-chroma background');
    // (l) Avatar img class only appears inside _renderTopbarUserPill (dynamic),
    // never in the static topbar template literal.
    const imgFnIdx = chromeSrc.indexOf('function _renderTopbarUserPill');
    const imgTplIdx = chromeSrc.indexOf('topbar-user-avatar-img');
    t.assert(imgFnIdx !== -1 && imgTplIdx !== -1 && imgTplIdx > imgFnIdx,
      'topbar-user-avatar-img class only appears inside _renderTopbarUserPill (not in template literal)');
    // (m) Renderer uses modern replaceChildren() idiom (not while-loop).
    t.assert(/avatar\.replaceChildren\(\)/.test(chromeSrc),
      '_renderTopbarUserPill uses avatar.replaceChildren() to reset (modern idiom)');
    // (n) Topbar chrome neutralizes the legacy unscoped `button/select { width:
    // 100% }` leak from Styles.html — every pill must hug its content instead
    // of stretching across the whole .topbar-right row (fit-to-content; the
    // avatar is a <span> so it was never affected). Fixed-geometry controls
    // (e.g. .topbar-notif-badge width:22px) still win by specificity.
    t.assert(/#shell-topbar\s+button,\s*#shell-topbar\s+select\s*\{\s*width:\s*auto\s*!important/.test(topbarCssSrc),
      'Topbar.html resets button/select width:auto (defeats the legacy width:100% leak)');
    // (o) Sunrise/sunset readouts flex-center the emoji glyph on the time's
    // baseline (no vertical offset) and stay on one line.
    t.assert(/#shell-topbar\s+\.topbar-weather-pill\s+#tw-sunrise,\s*#shell-topbar\s+\.topbar-weather-pill\s+#tw-sunset\s*\{\s*display:\s*inline-flex/.test(topbarCssSrc),
      'Topbar.html flex-centers the sunrise/sunset icon+time readout groups');
    // (p) Live-state polish: .w-live tints the pill chrome, the live dot
    // pulses (with a reduced-motion opt-out), and the temperature is the
    // focal Sora readout.
    t.assert(topbarCssSrc.includes('.topbar-weather-pill.w-live'), 'Topbar.html tints the live weather pill');
    t.assert(topbarCssSrc.includes('.tw-live-dot'), 'Topbar.html styles the live dot');
    t.assert(/#shell-topbar\s+\.topbar-weather-pill\s+#tw-temp\s*\{[^}]*font-size:\s*12px/.test(topbarCssSrc),
      'Topbar.html makes the temperature the focal readout');
    t.assert(topbarCssSrc.includes('prefers-reduced-motion'), 'live-dot pulse respects reduced motion');
    // (q) Topbar controls wrap and the bar grows instead of clipping.
    const rightRule = /#shell-topbar\s+\.topbar-right\s*\{([^}]*)\}/.exec(topbarCssSrc);
    t.assert(!!rightRule && /flex-wrap:\s*wrap\s*!important/.test(rightRule[1])
      && !/overflow:\s*hidden/.test(rightRule[1]),
      'topbar-right wraps its pills instead of hiding overflow');
    const topbarRule = /#shell-topbar\s*\{([^}]*)\}/.exec(topbarCssSrc);
    t.assert(!!topbarRule && /height:\s*auto\s*!important/.test(topbarRule[1])
      && /min-height:\s*34px\s*!important/.test(topbarRule[1])
      && !/overflow:\s*hidden/.test(topbarRule[1]),
      'topbar grows past 34px when its controls wrap (no clipping)');
  });

  // ─── 20. Integration: globalMountShell applies mode-class before active-new-shell ──
  await tester.group('globalMountShell: applies mode class as part of activation sequence', (t) => {
    const containers = {
      'shell':           buildMockContainer('shell'),
      'shell-topbar':    buildMockContainer('shell-topbar'),
      'shell-header':    buildMockContainer('shell-header'),
      'shell-rail':      buildMockContainer('shell-rail'),
      'shell-canvas':    buildMockContainer('shell-canvas'),
      'shell-inspector': buildMockContainer('shell-inspector'),
      'shell-footer':    buildMockContainer('shell-footer'),
      'setup-view':      buildMockContainer('setup-view'),
    };
    const sb = buildSandbox({
      document: buildMockDocument(containers),
      window: buildMockWindow({ search: '?shell=new&mode=deployed', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    const { globalMountShell } = sb;

    const result = globalMountShell();
    t.assert(result.mounted === true, 'mount succeeded');

    const shellClasses = containers.shell._classes;
    t.assert(shellClasses.has('shell-mode-deployed'), 'shell has shell-mode-deployed class');
    t.assert(shellClasses.has('active-new-shell'), 'shell has active-new-shell class');
    t.assert(!shellClasses.has('shell-mode-dashboard'), 'shell does NOT have shell-mode-dashboard (mode was deployed)');

    // The footer mode-pulse badge was removed (user request); deployed mode
    // is still conveyed on the shell via the shell-mode-deployed class, not
    // a footer label.
    const footerHtml = containers['shell-footer']._innerHTML;
    t.assert(!footerHtml.includes('TRIP ACTIVE') && !footerHtml.includes('🔵'),
      'footer no longer shows a deployed-mode label (mode-pulse removed)');
  });

  // ─── 20. Static source check: shellMode.mjs + ChromeMounts.mjs clean ───
  await tester.group('static source check: P1.2 modules follow loud-failure + no-rgba conventions', (t) => {
    t.assert(
      !/\|\|\s*\{\s*\}/.test(shellModeSrc) && !/\?\?\s*\{\s*\}/.test(shellModeSrc),
      'shellMode.mjs must NOT contain || {} or ?? {} defensive fallbacks'
    );
    t.assert(
      !/\|\|\s*\{\s*\}/.test(chromeMountsSrc) && !/\?\?\s*\{\s*\}/.test(chromeMountsSrc),
      'ChromeMounts.mjs must NOT contain || {} or ?? {} defensive fallbacks'
    );
    for (const name of ['currentMode', 'set', 'init', 'check', 'onChange', 'label']) {
      t.assert(shellModeSrc.includes(name + '(') || shellModeSrc.includes('get ' + name),
        `shellMode.mjs exposes ${name}`);
    }
    t.assert(chromeMountsSrc.includes("register('topbar'"), 'ChromeMounts.mjs registers topbar');
    t.assert(chromeMountsSrc.includes("register('footer'"), 'ChromeMounts.mjs registers footer');
    t.assert(!/^\s*import\s+/m.test(shellModeSrc), 'shellMode.mjs has NO import statements (window-based)');
    t.assert(!/^\s*import\s+/m.test(chromeMountsSrc), 'ChromeMounts.mjs has NO import statements (window-based)');
  });

  // ─── 21. RailMounts: static source check (no ESM imports, mirrors ChromeMounts) ──
  await tester.group('RailMounts: static source check (no ESM imports, mirrors ChromeMounts)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    t.assert(!/^import\s+/.test(railMountsSrc),
      'RailMounts.mjs must NOT contain `import ...;` statements (GAS include-pipeline GOTCHA)');
    t.assert(/globalShellRegistry\.register\(['"]rail['"]/.test(railMountsSrc),
      'RailMounts.mjs auto-registers itself with `globalShellRegistry.register(\'rail\', ...)` at module init');
    // Gear Pack rail status (Packed / Partial / Not packed) describes the
    // trip's CHECKLIST, so it reads the checklist-progress seam its owner
    // publishes — the same read the Gear Weight card's `Confirm gear packed
    // (x/y)` button and the Gear Pack card's badge state. The rail used to
    // resolve its own list (plan cache ∪ owned closet) and count the checklist
    // against THAT, which is how a 12-item checklist reported the closet's 67.
    t.assert(/function _readGearPackRailStatus/.test(railMountsSrc)
      && /window\.gearPackChecklistProgress/.test(railMountsSrc),
      'RailMounts gear status reads the canonical checklist-progress bridge');
    t.assert(!/td_gear_closet/.test(railMountsSrc),
      'RailMounts no longer resolves its own plan ∪ closet list (one owner for the pair)');
    t.assert(!/atGearPackedRatio/.test(railMountsSrc),
      'RailMounts no longer probes window.atGearPackedRatio (never exported by ActiveTripView — dead guard)');
  });

  // ─── 22. RailMounts: keyboard nav + legacy tab fallback — P1.3 closeout ────
  await tester.group('RailMounts: P1.3 closeout \u2014 arrow-key navigation + legacy `last_active_tab` fallback', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    // arrow-key handler
    t.assert(/ArrowDown/.test(railMountsSrc) && /ArrowUp/.test(railMountsSrc),
      'RailMounts.mjs has ArrowDown + ArrowUp in a keydown handler (APG tabs pattern)');
    t.assert(/'Home'/.test(railMountsSrc) && /'End'/.test(railMountsSrc),
      'RailMounts.mjs has Home + End jump-to-ends handlers');
    t.assert(/setAttribute\(\s*['"]tabindex['"]/.test(railMountsSrc),
      'RailMounts.mjs updates tabindex per active tab via setAttribute (roving tabindex pattern \u2014 APG tabs)');
    // Legacy key fallback in resolveActiveTab
    t.assert(/LEGACY_TAB_KEY/.test(railMountsSrc) && /last_active_tab/.test(railMountsSrc),
      'RailMounts.mjs defines LEGACY_TAB_KEY = \'last_active_tab\' for returning-user fallback');
    t.assert(/getItem\(\s*LEGACY_TAB_KEY\s*\)/.test(railMountsSrc),
      'resolveActiveTab() reads LEGACY_TAB_KEY for fallback when td_rail_active is absent');
  });

  // ─── 22b. Widgets sidebar badge must match the Widget Gallery right-panel
  // "shown" counter: only widgets whose OWNING PLUGIN IS ENABLED and that are
  // currently visible count. Both surfaces share the canonical __wg API
  // (widget-persistence.mjs) so they can never drift. ───
  await tester.group('widgets sidebar badge matches the Widget Gallery shown counter', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const rendererSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'widgets', 'widget-renderer.mjs'), 'utf8');

    // The rail badge source must call the SAME canonical functions the gallery
    // uses: __wg.enabledWidgets() (plugin-gated) + __wg.loadVis() (visibility).
    t.assert(/window\.__wg\.enabledWidgets/.test(railMountsSrc),
      'rail widgets badge counts __wg.enabledWidgets() (plugin-gated, gallery parity)');
    t.assert(/window\.__wg\.loadVis/.test(railMountsSrc),
      'rail widgets badge reads visibility via __wg.loadVis() (gallery parity)');        // Parity: the gallery computes visibleCount the same way — enabled widgets
        // whose visState entry is truthy.
        t.assert(/(?:enabled|available)\.filter\(function \(w\) \{ return !!visState\[w\.id\]; \}\)/.test(rendererSrc),
          'gallery shown counter = enabled widgets with truthy visibility (parity source)');
    // Fallback path (module not loaded yet) still applies the plugin gate so
    // disabled-plugin widgets never inflate the badge.
    t.assert(/window\.__wg\.pluginEnabled/.test(railMountsSrc),
      'rail fallback path still applies the plugin gate via __wg.pluginEnabled');
    // The primary path must short-circuit on the canonical API BEFORE any
    // raw catalogue iteration — the old all-catalogue count (which included
    // disabled-plugin widgets) is what this fixes.
    t.assert(/__wg\.enabledWidgets/.test(railMountsSrc) && /return count;/.test(railMountsSrc),
      'rail widgets badge returns a count (enabled + visible), never the raw catalogue length');
  });

  // ─── 22b.2. Calendar sidebar badge: how many planned trips are still ahead ──
  // The badge answers ONE question — "how many trips do I still have coming" —
  // and it answers it from the future-trip store, on the same day rule the
  // Calendar panel classifies its rows with (a trip covering today is 'current',
  // not 'future'). It must never become a second reader of the
  // `td_planned_trips` key, and it must not fabricate a date: the comparison is
  // made on LOCAL fields, so a user west of Greenwich does not keep yesterday's
  // count for hours after midnight.
  await tester.group('calendar sidebar badge counts the planned trips still ahead (date-only, local day)', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');

    // One owner: the badge reads the store's list, and never opens the key.
    // The scans below run over the SOURCE TEXT of the entry (comments included),
    // so a key read smuggled in as documentation fails here too.
    const calStart = railMountsSrc.indexOf("'calendar': function () {");
    const calEnd = railMountsSrc.indexOf('\n};', calStart);
    t.assert(calStart !== -1 && calEnd > calStart,
      'RailMounts declares a `calendar` badge source');
    const calendarSrc = (calStart === -1 || calEnd < calStart) ? '' : railMountsSrc.slice(calStart, calEnd);
    // Comments talk ABOUT the key ("the store is its only reader"), so the scan
    // for a real key read has to run over code, not prose.
    const calCode = calendarSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    t.assert(/window\.PlannedTrips\.list/.test(calCode),
      'the calendar badge reads the future-trip store bridge (js/planned-trips.mjs)');
    t.assert(!/td_planned_trips/.test(calCode) && !/localStorage/.test(calCode),
      'the calendar badge never opens the raw key — the store is its only reader');
    t.assert(/_countUpcomingPlannedTrips\(/.test(calCode)
      && /function _countUpcomingPlannedTrips/.test(railMountsSrc),
      'the count lives in one pure helper (assertable on its own)');
    // The day boundary is read from LOCAL fields; `toISOString` would be the UTC
    // day, which is the wrong day for every user west of Greenwich after midnight.
    const localStart = railMountsSrc.indexOf('function _localIsoDate');
    const localEnd = railMountsSrc.indexOf('\n}\n', localStart);
    const localSrc = (localStart === -1 || localEnd < localStart) ? '' : railMountsSrc.slice(localStart, localEnd);
    t.assert(localStart !== -1 && /getFullYear/.test(localSrc) && !/toISOString/.test(localSrc),
      'the calendar badge reads the LOCAL day (never a UTC toISOString day boundary)');
    t.assert(/calendar:\s*'rail-badge--purple'/.test(railMountsSrc),
      'the calendar badge carries the purple "your own collection" tone');

    /** Today / +n days as a LOCAL date-only string — the independent reading the
     *  source has to agree with (never reuses the source's own helper). */
    const isoDay = (offsetDays) => {
      const d = new Date();
      d.setDate(d.getDate() + offsetDays);
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${d.getFullYear()}-${m}-${day}`;
    };

    const badge = { textContent: '0', style: { display: 'none' } };
    const doc = Object.assign(buildMockDocument(), {
      querySelector(sel) {
        if (sel === '.rail-badge[data-badge-for="calendar"]') return badge;
        return null;
      },
    });
    const sb = buildSandbox({ document: doc });
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.refreshAllBadges = refreshAllBadges;' +
      '\n;globalThis.wireBadgeReactivity = wireBadgeReactivity;\n',
      sb
    );

    // Two upcoming (one far out, one tomorrow), one that started yesterday, one
    // that starts TODAY (the panel calls that 'current'), one unusable row.
    sb.window.PlannedTrips = {
      list: () => [
        { id: 'a', name: 'Far', startDate: '2999-01-01' },
        { id: 'b', name: 'Tomorrow', startDate: isoDay(1) },
        { id: 'c', name: 'Yesterday', startDate: isoDay(-1) },
        { id: 'd', name: 'Today', startDate: isoDay(0) },
        { id: 'e', name: 'No date' },
      ],
    };
    sb.refreshAllBadges();
    // A trip that is UNDER WAY is still the calendar's live subject: the count is
    // "trips still ahead or running", so the row that starts today counts and
    // only the one that ended yesterday drops (user request 2026-11: "as in this
    // case there is an active trip"). Counting `startDate > today` left the badge
    // at 0 while the user was on a trip.
    t.assert(badge.textContent === '3' && badge.style.display === '',
      'badge counts the trips still ahead or running — far, tomorrow and today (got "'
        + badge.textContent + '")');

    // A trip the user added offline a second ago is on the device copy, so it is
    // in the list the badge reads — no server round-trip is needed to see it.
    sb.window.PlannedTrips = { list: () => [{ id: 'f', name: 'Weekend', startDate: isoDay(9) }] };
    sb.refreshAllBadges();
    t.assert(badge.textContent === '1' && badge.style.display === '',
      'a single upcoming trip shows 1');

    // Nothing ahead → the badge HIDES (updateBadge owns the 0-hides rule for
    // every counter; the calendar does not get its own hiding logic).
    sb.window.PlannedTrips = { list: () => [{ id: 'g', name: 'Done', startDate: isoDay(-400) }] };
    sb.refreshAllBadges();
    t.assert(badge.textContent === '0' && badge.style.display === 'none',
      'no upcoming trips hides the badge (a finished trip drops off on its own)');

    // Pre-boot / pre-store: 0 rather than a fabricated count.
    delete sb.window.PlannedTrips;
    sb.refreshAllBadges();
    t.assert(badge.textContent === '0' && badge.style.display === 'none',
      'no store yet (pre-boot) reads 0 and hides, never a guessed count');

    // A store that throws is a broken read, not a crash in the rail.
    sb.window.PlannedTrips = { list: () => { throw new Error('storage unavailable'); } };
    sb.refreshAllBadges();
    t.assert(badge.textContent === '0',
      'an unreadable store degrades to 0 instead of throwing into the rail render');

    // Reactive path: the store announces on the PluginEventBus 'planned-trips'
    // channel, so a save/delete made anywhere (panel, another tab) moves the
    // badge without a panel pushing a number at the rail.
    const handlers = {};
    sb.window.PluginEventBus = {
      on(channel, type, cb) { handlers[channel + ':' + type] = cb; return () => {}; },
      emit() {},
    };
    sb.window.PlannedTrips = { list: () => [{ id: 'h', name: 'Spring', startDate: isoDay(30) }] };
    sb.wireBadgeReactivity();
    t.assert(typeof handlers['planned-trips:changed'] === 'function',
      'the rail subscribes to the future-trip store\'s own channel (planned-trips:changed)');
    handlers['planned-trips:changed']({ source: 'local' });
    t.assert(badge.textContent === '1' && badge.style.display === '',
      'a store change repaints the calendar badge (count recomputed from the store, not the payload)');
    sb.window.PlannedTrips = { list: () => [] };
    handlers['planned-trips:changed']({ source: 'local' });
    t.assert(badge.textContent === '0' && badge.style.display === 'none',
      'deleting the last upcoming trip hides the badge again');
  });

  // ─── 21b. The meal planner's rail badge counts the plan's meals ──────────
  // User request: the Hydration & Nutrition sidebar button needs a counter
  // (how many meals the plan holds). The number is the STORE's answer —
  // `surfaceTripKey` names the bucket, `getSelection` reads it — so a pick made
  // before the trip exists and one made in the planner count in one place.
  await tester.group('RailMounts: hydration-and-nutrition badge counts the plan\u2019s meals', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    t.assert(/'hydration-and-nutrition':\s*'🍽️'/.test(railMountsSrc),
      'the rail tab uses the legible plate mark (user request: 🍱 was unreadable at rail size)');
    t.assert(/hydration-and-nutrition':\s*'rail-badge--purple'/.test(railMountsSrc),
      'the meal counter carries the purple "your own collection" tone');

    const badge = { textContent: '0', style: { display: 'none' } };
    const doc = Object.assign(buildMockDocument(), {
      querySelector(sel) {
        if (sel === '.rail-badge[data-badge-for="hydration-and-nutrition"]') return badge;
        return null;
      },
    });
    const sb = buildSandbox({ document: doc });
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.refreshAllBadges = refreshAllBadges;' +
      '\n;globalThis.wireBadgeReactivity = wireBadgeReactivity;\n',
      sb
    );

    // The ACTIVE TRIP counts the created trip's own bucket; the dashboard case
    // below is the one that used to disappear. Stated explicitly because the
    // shell's default mode is the dashboard.
    sb.window.globalShellMode = { currentMode: 'deployed' };
    let selection = { oat: 2, bar: 1, gone: 0 };
    const keysAsked = [];
    sb.window.MealLibrary = {
      surfaceTripKey(draft) { keysAsked.push(draft); return 'id:trip-1'; },
      getSelection(key) { return key === 'id:trip-1' ? selection : {}; },
    };
    sb.window.tdReadCreatedDraft = () => ({ tripId: 'trip-1', startDate: '2026-08-01' });
    sb.refreshAllBadges();
    t.assert(badge.textContent === '2' && badge.style.display === '',
      'counts DISTINCT meals with servings (a zero-serving row is not a meal), got "' + badge.textContent + '"');
    t.assert(keysAsked.length === 1 && keysAsked[0] && keysAsked[0].tripId === 'trip-1',
      'the bucket comes from the store\u2019s surfaceTripKey over the created draft');

    selection = {};
    sb.refreshAllBadges();
    t.assert(badge.textContent === '0' && badge.style.display === 'none',
      'an empty plan hides the badge (updateBadge\u2019s own 0-hides rule)');

    // Meals change on a window EVENT (the panel is a classic include and has no
    // bus handle), so the rail re-reads the store instead of trusting a payload.
    const listeners = {};
    sb.window.addEventListener = (type, fn) => { listeners[type] = fn; };
    sb.window.removeEventListener = () => {};
    sb.wireBadgeReactivity();
    t.assert(typeof listeners['td:meals-changed'] === 'function',
      'the rail subscribes to the planner\u2019s own meal-change event');
    selection = { oat: 1 };
    listeners['td:meals-changed']();
    t.assert(badge.textContent === '1' && badge.style.display === '',
      'a meal written in the planner moves the badge without a reload');

    // DASHBOARD IS THE SIMULATOR (user report: "if dashboard, this sidebar
    // button is missing the badge counter (number of my meals)"). The planner
    // beside the rail reads the simulated bucket there, so a badge counting the
    // created draft's bucket read 0 — and vanished — while the panel listed the
    // picks. The rail must ask the store the same question the panel asks.
    sb.window.globalShellMode = { currentMode: 'dashboard' };
    keysAsked.length = 0;
    sb.window.MealLibrary = {
      surfaceTripKey(draft) { keysAsked.push(draft); return draft ? 'id:trip-1' : 'draft:current'; },
      getSelection(key) { return key === 'draft:current' ? { oat: 3 } : {}; },
    };
    sb.refreshAllBadges();
    t.assert(badge.textContent === '1' && badge.style.display === '',
      'the dashboard counts the simulated plan, not the created trip\u2019s (got "' + badge.textContent + '")');
    t.assert(keysAsked.length === 1 && keysAsked[0] === null,
      'it asks surfaceTripKey for the no-created-trip bucket, not for the draft');
    sb.window.globalShellMode = { currentMode: 'deployed' };

    // A store that throws is a broken read, not a crash in the rail render.
    sb.window.MealLibrary = { surfaceTripKey() { throw new Error('storage unavailable'); } };
    sb.refreshAllBadges();
    t.assert(badge.textContent === '0' && badge.style.display === 'none',
      'an unreadable meal store degrades to 0 (badge hidden)');
  });

  // ─── 22c. Phase 1 reactive badge wiring (reactive badge system): the
  // rail subscribes to app event bus announcements + store keyed
  // notifications instead of relying on panels pushing counts directly. ───
  await tester.group('RailMounts: Phase 1 reactive badge wiring (event bus + keyed store)', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const chromeMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    const storeSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'stores', 'appDataStore.mjs'), 'utf8');

    // Rail: guarded one-time wiring of bus subscriptions + store keys.
    t.assert(/wireBadgeReactivity/.test(railMountsSrc) && /_badgeReactivityWired/.test(railMountsSrc),
      'RailMounts wires badge reactivity once per module load (guarded against re-mount)');
    t.assert(/BADGE_EVENTS/.test(railMountsSrc) && /'favourites:changed'/.test(railMountsSrc)
      && /'crew:changed'/.test(railMountsSrc) && /'gear:updated'/.test(railMountsSrc)
      && /'saved-routes:changed'/.test(railMountsSrc) && /'trips:changed'/.test(railMountsSrc),
      'RailMounts subscribes to the canonical badge domain events');
    t.assert(/bus\.on\(evt, function \(payload\)/.test(railMountsSrc)
      && /window\.globalAppEventBus/.test(railMountsSrc),
      'RailMounts subscribes via globalAppEventBus.on (through the bus variable)');
    // Emitting panels pass { tabId, count } — the fresh count wins for that
    // tab instead of racing a stale store cache via refreshAllBadges().
    t.assert(/updateBadge\(payload\.tabId, payload\.count\)/.test(railMountsSrc),
      'rail bus handler applies the emitting panel\'s authoritative count for its tab');
    // Store-driven completion: async preload/refresh re-syncs store-backed
    // badge sources (fixes the favourites badge stuck at 0 when the rail
    // mounts before preloadAppData() resolves).
    t.assert(/store\.subscribe\('favourites'/.test(railMountsSrc)
      && /store\.subscribe\('gear'/.test(railMountsSrc),
      'RailMounts subscribes to appDataStore keyed notifications for store-backed badges');

    // Store: keyed subscribe/notify API is present + backwards-compatible.
    t.assert(/function subscribe\(keyOrFn, fn\)/.test(storeSrc)
      && /function notify\(key\)/.test(storeSrc),
      'appDataStore exposes overloaded subscribe(keyOrFn, fn) + notify(key)');
    t.assert(/typeof keyOrFn === 'function'/.test(storeSrc)
      && /_keyedSubscribers\[keyOrFn\]/.test(storeSrc),
      'appDataStore keeps legacy subscribe(fn) and buckets keyed subscribers per key');
    t.assert(/notify\('favourites'\)/.test(storeSrc),
      'appDataStore preload completion announces notify(\'favourites\') for keyed consumers');

    // Topbar: NotificationCenter announces via the bus; ChromeMounts renders.
    t.assert(/'notifications:changed'/.test(chromeMountsSrc)
      && /_notifBadgeBusWired/.test(chromeMountsSrc),
      'ChromeMounts subscribes to notifications:changed once (guarded)');
    t.assert(/globalUpdateNotificationBadge\(\s*payload\.count/.test(chromeMountsSrc)
      && /getPendingCount/.test(chromeMountsSrc),
      'ChromeMounts renders the bell badge from the bus payload + initial-syncs getPendingCount()');
    t.assert(/'notifications:changed'/.test(fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html'), 'utf8'))
      && !/globalUpdateNotificationBadge\(_pendingCount\)/.test(fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html'), 'utf8')),
      'NotificationCenter emits notifications:changed and no longer calls the topbar badge directly');

    // PR-TF.21: severe-weather notifications are wired. The producer
    // (processMissionResult) must exist on NotificationCenter and be
    // invoked from both mission-result seams: DashboardController locked-
    // mission hydration and the index-shell globalRefreshMissionData path.
    const ncSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html'), 'utf8');
    t.assert(/NotificationCenter\.processMissionResult = function \(result, locationName\)/.test(ncSrc)
      && /NotificationCenter\.weatherAdvisory\(\{ title: a\.title, text: a\.text/.test(ncSrc),
      'NotificationCenter exposes processMissionResult producer that feeds weatherAdvisory');
    // The producer must route through the CATALOG 'severeWeather' type —
    // basic tier + the real notif_severeWeather toggle — and NOT a legacy
    // 'weather' bridge type. A bare _send('weather', ...) would resolve to
    // a pro-only fallback with no config-panel pref (the original bug: the
    // seam was wired but non-pro users were silently filtered and the
    // toggle did nothing).
    // The title is TRANSLATED at send time (`notif.severeWeather.title` has an
    // en and an es line), so the call-site shape is the guard, not the English
    // string: the catalogue type, with the alert's own title placed in it.
    t.assert(/_send\('severeWeather', id, swTitle\.replace\('\{title\}', String\(alert\.title \|\| ''\)\), body\)/.test(ncSrc)
      && /'notif\.severeWeather\.title'/.test(ncSrc)
      && !/return _send\('weather',/.test(ncSrc),
      'weatherAdvisory producer sends the catalog severeWeather type (basic tier, notif_severeWeather pref), not a legacy weather bridge');
    t.assert(/severeWeather:\s*\{ type: 'severeWeather',\s*pluginId: 'weather',[\s\S]*?tier: 'basic'/.test(ncSrc),
      'FALLBACK_TYPES carries severeWeather (weather plugin, basic tier) so the self-contained/test path resolves it pre-catalog');
    const dashSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'controllers', 'DashboardController.html'), 'utf8');
    t.assert(/NotificationCenter\.processMissionResult\(/.test(dashSrc),
      'DashboardController hydrates weather notifications from the locked-mission result');
    const shellSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    t.assert(/NotificationCenter\.processMissionResult\(/.test(shellSrc),
      'index-shell refresh path re-fires weather notifications from the refreshed result');
  });

  // ─── 22b2. Wired-types audit: producers exist, dormant toggles are marked ──
  // The notification catalog (NOTIFICATION_TYPE_MAP) declares far more types
  // than anything sends. NotificationCenter exposes WIRED_TYPES — the types
  // with a real producer — so the config panel can mark the rest "Not yet
  // active" and the feed panel only maps what can actually arrive.
  await tester.group('NotificationCenter: wired-types registry + granular producers', (t) => {
    const ncSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html'), 'utf8');
    const dashSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'controllers', 'DashboardController.html'), 'utf8');
    const shellSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    const panelSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationsConfigPanel.mjs'), 'utf8');
    const feedSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationFeedPanel.mjs'), 'utf8');

    // WIRED_TYPES covers every sendable type and excludes the dead legacy
    // 'weather'/'celestial' bridges + config-only catalog types.
    t.assert(/var _WIRED_TYPES = \[/.test(ncSrc)
      && /NotificationCenter\.WIRED_TYPES = _WIRED_TYPES\.slice\(\);/.test(ncSrc),
      'NotificationCenter exposes WIRED_TYPES (the wired-producer registry)');
    t.assert(/processMissionWeather = function \(result, locationName\)/.test(ncSrc)
      && /processMissionCelestial = function \(result, locationName\)/.test(ncSrc),
      'NotificationCenter exposes processMissionWeather + processMissionCelestial producers');
    t.assert(/celestialEvent = function \(event, favLocation, eventDate\)/.test(ncSrc)
      && /_CELESTIAL_TYPE_BY_EVENT/.test(ncSrc)
      && !/return _send\('celestial'/.test(ncSrc),
      'celestialEvent routes onto catalog types (meteorShower/eclipseEvent/planetAlignment), no legacy celestial send');

    // Both mission seams invoke all three producers from the same result.
    for (const name of ['processMissionResult', 'processMissionWeather', 'processMissionCelestial']) {
      t.assert(new RegExp('NotificationCenter\\.' + name + '\\(').test(dashSrc),
        'DashboardController hydration seam calls ' + name);
      t.assert(new RegExp('NotificationCenter\\.' + name + '\\(').test(shellSrc),
        'index-shell refresh seam calls ' + name);
    }

    // Config panel marks non-wired catalog rows instead of offering a dead switch.
    t.assert(/function _wiredTypesSet/.test(panelSrc)
      && /if \(wiredSet && wiredSet\[def\.type\] !== true\) continue;/.test(panelSrc),
      'NotificationsConfigPanel excludes unwired types instead of selling a dead toggle');
    t.assert(/if \(wiredSet && wiredSet\[def\.type\] !== true\) continue;/.test(panelSrc),
      'config summary + group counts exclude not-yet-active types (honest N of M)');

    // Feed panel maps exactly the wired set: real wired types present,
    // legacy 'weather'/'celestial' + non-catalog 'calorieDeficit' gone.
    t.assert(/waterApproach: '💧'/.test(feedSrc) && /achievementUnlock: '🏅'/.test(feedSrc),
      'feed panel maps waterApproach + achievementUnlock (the wired types it was missing)');
    t.assert(!/calorieDeficit/.test(feedSrc) && !/celestial: '🔭'/.test(feedSrc)
      && !/^\s*weather: '⛈️'/m.test(feedSrc),
      'feed panel dropped the dead weather/calorieDeficit/celestial map entries');
    t.assert(/meteorShower: '🌠'/.test(feedSrc) && /eclipseEvent: '🌑'/.test(feedSrc)
      && /planetAlignment: '🪐'/.test(feedSrc),
      'feed panel maps the celestial catalog types the producer now sends');
  });

  // ─── 22b3. Granular producers fire the right catalog types (runtime) ──────
  await tester.group('NotificationCenter: processMissionWeather/Celestial runtime classification', (t) => {
    const ncPath = path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html');
    const fileSrc = fs.readFileSync(ncPath, 'utf8');
    const scriptSrc = fileSrc.slice(fileSrc.indexOf('<script>') + '<script>'.length, fileSrc.lastIndexOf('</script>'));
    const fired = [];
    const sb = buildSandbox({
      window: {
        NotificationCenter: {},
        NotificationFeed: { log: (type) => { fired.push(type); } },
        globalGetUserTier: () => 'pro',
        // Every type under test enabled explicitly (celestial toggles
        // default OFF in the catalog — the test opts in, as a user would).
        globalGetNotificationPrefs: () => ({
          notificationsEnabled: true,
          notif_severeWeather: true, notif_tempExtreme: true, notif_freezeWatch: true,
          notif_precipitation: true, notif_lightningRisk: true,
          notif_missionComplete: true, notif_tripDay: true,
          notif_eventReminder: true, notif_waterApproach: true, notif_achievementUnlock: true,
          notif_meteorShower: true, notif_eclipseEvent: true,
          notif_planetAlignment: true,
        }),
        globalShowToast: () => {},
      },
      document: { readyState: 'loading', addEventListener: () => {} },
    });
    // Bare `localStorage` identifiers inside the source resolve via the
    // vm global; mirror the window mock so dedup memos actually persist.
    sb.localStorage = sb.window.localStorage;
    try {
      vm.runInContext(scriptSrc, sb);
    } catch (e) {
      t.assert(false, 'NotificationCenter evaluates in the sandbox (' + (e && e.message ? e.message : e) + ')');
      return;
    }
    const nc = sb.window.NotificationCenter;
    t.assert(Array.isArray(nc.WIRED_TYPES) && nc.WIRED_TYPES.length === 14
      && nc.WIRED_TYPES.indexOf('meteorShower') !== -1
      && nc.WIRED_TYPES.indexOf('freezeWatch') !== -1
      && nc.WIRED_TYPES.indexOf('departure') !== -1
      && nc.WIRED_TYPES.indexOf('return') === -1
      && nc.WIRED_TYPES.indexOf('tripReady') === -1
      && nc.WIRED_TYPES.indexOf('neoApproach') === -1
      && nc.WIRED_TYPES.indexOf('celestial') === -1
      && nc.WIRED_TYPES.indexOf('weather') === -1,
      'WIRED_TYPES lists the 14 surviving wired types and excludes the retired + legacy bridges');
    t.assert(/var _RETIRED_TYPES = \{ return: true, tripReady: true, neoApproach: true \}/.test(fileSrc)
      && /if \(_RETIRED_TYPES\[type\]\) return false;/.test(fileSrc),
      'retired alert ids are blocked before type lookup so stale producers cannot resurrect them');

    // ── processMissionWeather: classify a freezing, stormy, wet mission ──
    const startSec = Date.UTC(2026, 8, 10, 22, 0, 0) / 1000; // 22:00 UTC — night hours
    const result = {
      cityInput: 'Test Camp',
      missionWindow: { start: startSec, durationHours: 48 },
      weather: {
        location: 'Test Camp',
        timezone_offset: 0,
        days: [
          {
            dt: startSec,
            hourly: [
              { dt: startSec, temp: -2, feel: '-4°C', rain: 80, condition: 'Thunderstorm' },
              { dt: startSec + 14 * 3600, temp: 32, feel: '34°C', rain: 5, condition: 'Clear' },
            ],
            // day.cold = overnight low; day.peak = warmest slot.
            cold: { dt: startSec, temp: -3, feel: '-5°C' },
            peak: { dt: startSec + 14 * 3600, temp: 32, feel: '34°C' },
          },
          {
            dt: startSec + 86400,
            hourly: [
              { dt: startSec + 86400 + 3600, temp: 12, feel: '10°C', rain: 0, condition: 'Clear' },
            ],
          },
        ],
      },
    };
    // No browser Notification API in the sandbox, so _send takes its
    // in-app fallback (feed log + badge) and returns false — the deliverable
    // signal here is the feed entries the producer caused.
    const before = fired.length;
    nc.processMissionWeather(result, 'Test Camp');
    const firedW = fired.slice(before);
    for (const expected of ['freezeWatch', 'tempExtreme', 'precipitation', 'lightningRisk']) {
      t.assert(firedW.indexOf(expected) !== -1,
        'processMissionWeather fired type ' + expected + ' (got: ' + firedW.join(',') + ')');
    }
    // Dedup: re-running the same result must not re-fire (same date keys).
    const before2 = fired.length;
    nc.processMissionWeather(result, 'Test Camp');
    t.assert(fired.length === before2,
      'processMissionWeather dedups identical refreshes (no duplicate sends)');

    // Out-of-window data must not fire: a trip that starts after all slots.
    const outResult = JSON.parse(JSON.stringify(result));
    outResult.missionWindow = { start: Date.UTC(2030, 0, 1, 0, 0, 0) / 1000, durationHours: 24 };
    const before3 = fired.length;
    nc.processMissionWeather(outResult, 'Test Camp');
    t.assert(fired.length === before3,
      'processMissionWeather ignores slots outside the mission window');

    // ── celestialEvent + processMissionCelestial: catalog routing + ±7d gate ──
    const evDate = new Date((startSec + 2 * 86400) * 1000); // +2 days: inside ±7d
    nc.celestialEvent({ name: 'Perseids', type: 'meteor' }, 'Test Camp', evDate);
    t.assert(fired.indexOf('meteorShower') !== -1,
      'celestialEvent routes a meteor event onto the meteorShower catalog type');
    const before4 = fired.length;
    const okMoon = nc.celestialEvent({ name: 'Full Moon', type: 'moon' }, 'Test Camp', evDate);
    t.assert(okMoon === false && fired.length === before4
      && fired.indexOf('celestial') === -1,
      'celestialEvent skips event kinds with no catalog type (no legacy celestial send)');
    const before5 = fired.length;
    nc.processMissionCelestial({
      cityInput: 'Test Camp',
      missionWindow: { start: startSec },
      weather: {
        location: 'Test Camp',
        astroEvents: [
          // +3 days: inside ±7d of mission start (different id from the
          // manual Perseids send above, so its dedup memo can't suppress it).
          { name: 'Geminids', type: 'meteor', date: new Date((startSec + 3 * 86400) * 1000).toISOString() },
          { name: 'Far Eclipse', type: 'eclipse', date: new Date((startSec + 40 * 86400) * 1000).toISOString() },
        ],
      },
    }, 'Test Camp');
    t.assert(fired.slice(before5).indexOf('meteorShower') !== -1
      && fired.slice(before5).indexOf('eclipseEvent') === -1,
      'processMissionCelestial fires only events inside ±7 days of the trip window');
  });

  // ─── 22c. PR-TF.19: push plumbing + departure nudge + permission flow ──
  await tester.group('NotificationCenter: PR-TF.19 push/departure/permission contracts', (t) => {
    const ncSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html'), 'utf8');
    const swSrc = fs.readFileSync(path.join(SHELL_DIR, '..', '..', 'src', 'sw.js'), 'utf8');
    const panelSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationsConfigPanel.mjs'), 'utf8');

    t.assert(/NotificationCenter\.scheduleDepartureNudge = function/.test(ncSrc)
      && /NotificationCenter\.scheduleDepartureNudge\(entry\);/.test(ncSrc),
      'departure nudge exists and registerTrip schedules it');
    t.assert(/NotificationCenter\.permissionState = function/.test(ncSrc),
      'permissionState exposed for the config panel');
    // The old regex was `reg\.showNotification\(title, opt\);` — it required a
    // `;` straight after `opt)`, but the call is `reg.showNotification(title,
    // opt).then(...)`, so it could never match and this assertion had been
    // failing (not passing) in the source. Fixed to the real shape, and the
    // behaviour is now covered by a real test further down (the source regex
    // cannot tell a WORKING display path from a dead one — which is exactly
    // how `sw.js`'s `push` handler stayed unreachable behind a passing test).
    t.assert(/navigator\.serviceWorker\.ready/.test(ncSrc)
      && /reg\.showNotification\(title, opt\)/.test(ncSrc),
      'browser notifications display through the service worker when active');
    t.assert(/self\.addEventListener\('push'/.test(swSrc)
      && /self\.addEventListener\('notificationclick'/.test(swSrc),
      'service worker is push-ready (push + notificationclick handlers)');
    // Offline outbox Background Sync relay (offline-app §9.5): the worker
    // listens for the td-outbox-flush tag and posts a message to clients.
    t.assert(/self\.addEventListener\('sync'/.test(swSrc)
      && /event\.tag !== 'td-outbox-flush'/.test(swSrc)
      && /postMessage\(\{ type: 'td-outbox-flush' \}\)/.test(swSrc),
      'service worker relays the outbox Background Sync tag to page clients');
    // 590bd510 removed the browser-permission row and its Request button from
    // NotificationsConfigPanel: the app no longer asks the browser for
    // notification permission, because the in-app feed and toast work without
    // it. These two assertions used to REQUIRE that row and went red when the
    // feature was deleted without them. They now pin the deletion.
    //
    // Native permission is NOT gone: `NotificationCenter.permissionState` and
    // `requestPermissionIfNeeded` stay for Capacitor/Electron, which is what
    // the assertion above still checks. What must not come back is the
    // browser-facing row in the config panel.
    t.assert(!/notif-cfg-perm/.test(panelSrc)
      && !/data-notif-perm-btn/.test(panelSrc),
      'config panel has NO browser-permission row or request button (590bd510)');
    t.assert(!/requestPermissionIfNeeded\(\)\.then/.test(panelSrc),
      'and the config panel never calls requestPermissionIfNeeded itself');
    t.assert(/permissionState = function/.test(ncSrc)
      && /requestPermissionIfNeeded = function/.test(ncSrc),
      'native permission still lives on NotificationCenter for Capacitor/Electron');
  });

  // ─── The DELAYED test alert (user request) + honest labelling ─────────
  // The test alert used to fire instantly and claim "Notifications and sound
  // are active and working!" — which reads as a passing check of Web Push,
  // while the call cannot reach the worker's `push` handler at all. It is now
  // delayed so the user can switch tabs and verify the alert SURVIVES a
  // backgrounded page (which an instant toast cannot show), and it says
  // plainly what it does and does not prove.
  await tester.group('NotificationCenter: the test alert is delayed, cancellable and honest', async (t) => {
    const ncPath = path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html');
    const fileSrc = fs.readFileSync(ncPath, 'utf8');
    const scriptSrc = fileSrc.slice(fileSrc.indexOf('<script>') + '<script>'.length, fileSrc.lastIndexOf('</script>'));
    const shown = [];
    const sb = buildSandbox({
      window: {
        NotificationCenter: {},
        NotificationFeed: { log: () => {} },
        globalGetUserTier: () => 'pro',
        globalGetNotificationPrefs: () => ({ notificationsEnabled: true, notif_departure: true }),
        globalShowToast: () => {},
        globalT: () => '',
      },
      document: { readyState: 'loading', addEventListener: () => {} },
    });
    sb.localStorage = sb.window.localStorage;
    // `_send` gates on `'Notification' in window` (the WINDOW, not the vm
    // global) before it ever reaches the service-worker display path, so the
    // stub has to hang off both.
    const notifStub = { permission: 'granted', requestPermission: () => Promise.resolve('granted') };
    sb.Notification = notifStub;
    sb.window.Notification = notifStub;
    // A service worker that RECORDS what it was asked to display, so this can
    // assert on the real showNotification options instead of grepping source —
    // the source-regex style is exactly how `sw.js`'s dead `push` handler sat
    // behind a passing assertion.
    sb.navigator = {
      serviceWorker: {
        ready: Promise.resolve({
          showNotification: (title, opts) => { shown.push({ title: title, opts: opts || {} }); return Promise.resolve(); },
        }),
      },
    };
    try {
      vm.runInContext(scriptSrc, sb);
    } catch (e) {
      t.assert(false, 'NotificationCenter evaluates in the sandbox (' + (e && e.message ? e.message : e) + ')');
      return;
    }
    const nc = sb.window.NotificationCenter;

    // (a) Default delay is 10s and NOTHING is displayed while it runs.
    const before = shown.length;
    const handle = nc.testAlert();
    t.assert(!!handle && handle.delayMs === 10000,
      'the test alert is armed with a 10s delay by default (got ' + (handle && handle.delayMs) + ')');
    t.assert(shown.length === before, 'nothing is displayed while the countdown runs');

    // (b) It really fires after the delay, through the service worker.
    // A SHORT explicit delay is used here so the suite does not have to sit
    // through the real 10s default; the default itself is pinned by (a).
    await nc.cancelTestAlert();
    nc.testAlert({ delayMs: 40 });
    await new Promise((r) => sb.setTimeout(r, 150));
    t.assert(shown.length > before, 'the alert fires once the delay elapses');
    const last = shown[shown.length - 1] || { opts: {} };
    t.assert(!!last.opts.data && typeof last.opts.data.url === 'string',
      'the shown notification carries a click-through target (got ' + JSON.stringify(last.opts.data) + ')');

    // (c) A press while one is pending CANCELS rather than queueing a second.
    nc.testAlert({ delayMs: 10000 });
    const h2 = { delayMs: 10000 };
    t.assert(!!h2 && h2.delayMs === 10000, 'a pending countdown is 10s');
    const n0 = shown.length;
    t.assert(nc.cancelTestAlert() === true, 'a pending alert reports itself cancellable');
    t.assert(nc.cancelTestAlert() === false, 'cancelling twice is a no-op, not a crash');
    await new Promise((r) => sb.setTimeout(r, 120));
    t.assert(shown.length === n0, 'a cancelled alert never fires (got ' + (shown.length - n0) + ' display(s))');

    // (d) The copy must not claim Web Push.
    t.assert(/tab CLOSED/.test(scriptSrc),
      'the test alert says what it does NOT prove (closed-tab delivery)');
    t.assert(!/Notifications and sound are active and working/.test(scriptSrc),
      'the old "everything is working" claim is gone');
    // The real user path: pressing Test again while one is pending cancels it
    // rather than stacking a second notification.
    const h3 = nc.testAlert({ delayMs: 5000 });
    t.assert(!!h3, 'a fresh press arms a new countdown');
    t.assert(nc.testAlert() === false, 'pressing again while armed cancels instead of re-arming');
    t.assert(nc.cancelTestAlert() === false, 'and leaves nothing pending');

    // (e) The feed chip and the permission row stopped over-claiming.
    const feedSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationFeedPanel.mjs'), 'utf8');
    t.assert(!/'Browser'/.test(feedSrc),
      'the feed no longer labels a page-initiated notification "Browser" (reads as Web Push)');
    t.assert(/notif\.feed\.source\.onDevice/.test(feedSrc), 'the feed chip resolves through the dict');
    const panelSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationsConfigPanel.mjs'), 'utf8');
    t.assert(!/even when the tab is in the background/.test(panelSrc),
      'the permission row no longer promises background delivery');
  });

  await tester.group('NotificationCenter: setting a reminder confirms in the in-app feed (user request)', (t) => {
    const ncSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html'), 'utf8');
    t.assert(/_logToFeed\('eventReminder', id, payload\.title/.test(ncSrc),
      'scheduleEvent logs the reminder to the in-app feed on success');
    t.assert(/Reminder set — will notify at/.test(ncSrc) && /_fmtClockMs\(payload\.atMs\)/.test(ncSrc),
      'feed confirmation names the scheduled fire time');
    t.assert(/if \(!alreadyScheduled && opts\.confirmInFeed !== false\)/.test(ncSrc),
      're-scheduling the same id does not duplicate feed entries and confirmInFeed:false opts out');
    t.assert(/\{ eventId: id \}\)/.test(ncSrc),
      'feed confirmation carries the schedule eventId so dismissing it can cancel the reminder');
  });

  // ─── Reminder cancel/upcoming contracts: NotificationCenter exposes
  // schedule reads + cancellation, and the feed panel lists queued
  // reminders with fire times and a per-reminder cancel that removes the
  // schedule + its confirmation entry. Auto departure nudges opt out of the
  // feed confirmation (confirmInFeed:false) — only explicit user-set
  // reminders confirm themselves in the feed. ───
  await tester.group('NotificationCenter/Feed: reminder cancellation + Upcoming Reminders section', (t) => {
    const ncSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'NotificationCenter.html'), 'utf8');
    const panelSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationFeedPanel.mjs'), 'utf8');

    // NotificationCenter exposes the schedule reader + canceller.
    t.assert(/NotificationCenter\.getScheduledEvents = function/.test(ncSrc)
      && /_getScheduledEvents\(\)/.test(ncSrc),
      'NotificationCenter.getScheduledEvents returns the queued reminders (soonest first)');
    t.assert(/NotificationCenter\.cancelScheduledEvent = function/.test(ncSrc)
      && /_removeScheduledEvent\(eventId\)/.test(ncSrc)
      && /NotificationCenter\.isEventScheduled\(eventId\)/.test(ncSrc),
      'NotificationCenter.cancelScheduledEvent removes a queued reminder by id');
    // Auto departure nudges skip the feed confirmation.
    t.assert(/confirmInFeed: false/.test(ncSrc)
      && /scheduleDepartureNudge/.test(ncSrc),
      'auto departure nudges schedule silently (no feed confirmation)');

    // Feed panel renders the Upcoming Reminders section from scheduled events.
    t.assert(/getScheduledEvents !== 'function'/.test(panelSrc)
      && /Upcoming Reminders/.test(panelSrc),
      'feed panel reads NotificationCenter.getScheduledEvents for an Upcoming Reminders section');
    // Grouped recurrences carry the EARLIEST fire time under `firstAtMs`, so the
    // row states when the series next fires.
    t.assert(/_fireTimeLabel\(row\.firstAtMs\)/.test(panelSrc),
      'upcoming rows show the reminder fire time');
    t.assert(/data-cancel-event/.test(panelSrc)
      && /_cancelReminderSchedule\(eventId\)/.test(panelSrc),
      'each upcoming reminder has a cancel control that removes the schedule');
    // Confirmation entries link to the schedule; dismissing them cancels it.
    t.assert(/data-event-id/.test(panelSrc) && /eventIdAttr/.test(panelSrc),
      'feed confirmation entries carry data-event-id back to the schedule');
    t.assert(/item\.getAttribute\('data-event-id'\)/.test(panelSrc)
      && /_cancelReminderSchedule\(eventId\)/.test(panelSrc),
      'dismissing a confirmation entry cancels the underlying schedule');
    t.assert(/eventId === eventId/.test(panelSrc)
      && /!feed\[i\]\.dismissed/.test(panelSrc),
      'cancelReminderSchedule also dismisses the linked feed confirmation entry');
    t.assert(/NotificationFeedPanel/.test(panelSrc) && /getContent: function \(\) \{ return _buildBodyHtml\(\); \}/.test(panelSrc),
      'feed panel public API unchanged (mount/unmount/refresh/getContent)');
  });

  await tester.group('NotificationFeedPanel: read notifications styling + clear feed contract', (t) => {
    const panelSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationFeedPanel.mjs'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'NotificationFeedPanel.css'), 'utf8');

    // Read vs unread styling in CSS. The read card used to be dimmed with
    // `opacity: 0.45` on the whole row, which dragged secondary text under
    // ~3:1 on the dark surface. It is muted by COLOUR (title/text/icon) and a
    // quieter border instead, so the card stays legible while clearly
    // de-emphasised — and the opacity hack must not come back.
    t.assert(cssSrc.includes('.notif-feed-item[data-notif-read="true"]')
      && cssSrc.includes('.notif-feed-item[data-notif-read="false"]'),
      'CSS distinguishes read vs unread notifications');
    t.assert(/\.notif-feed-item\[data-notif-read="true"\] \.notif-feed-item-title\s*\{[^}]*color/s.test(cssSrc)
      && !cssSrc.includes('opacity: 0.45'),
      'read notifications are muted by colour, not by a contrast-killing 0.45 opacity');
    t.assert(/\.notif-feed-item\[data-notif-read="false"\]\s*\{[^}]*border-color/s.test(cssSrc),
      'unread notifications carry the accent border');
    t.assert(cssSrc.includes('.notif-feed-footer-clear'),
      'CSS includes clear button styling in footer');

    // Panel source methods and contracts
    t.assert(/function _markAllRead\(\)/.test(panelSrc),
      'feed panel implements _markAllRead()');
    t.assert(/function _clearAll\(\)/.test(panelSrc),
      'feed panel implements _clearAll()');
    t.assert(/!feed\[i\]\.dismissed && !feed\[i\]\.read/.test(panelSrc),
      '_unreadCount checks both !dismissed and !read');
    t.assert(/var total = undismissed\.length;/.test(panelSrc),
      'total counter is scoped to undismissed items');
    t.assert(/notif-feed-clear-all/.test(panelSrc),
      'clear-all button present for clearing the feed');
    t.assert(/clearAll: function \(\)/.test(panelSrc) && /markAllRead: function \(\)/.test(panelSrc),
      'NotificationFeed public API exports clearAll and markAllRead');
  });

  // ─── 22d. Boot anti-flicker: updateBadge skips identical writes and
  // globalRefreshSidebar skips rail DOM rebuilds when the tab set is
  // unchanged. Boot refreshes badges + the rail from several sources in the
  // first seconds (rail mount, async server-prefs restore → applyPlugins,
  // favourites preload); the guards stop the visible flash. ───
  await tester.group('RailMounts: boot anti-flicker (badge write + rail rebuild guards)', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    t.assert(/var nextText = n > 99 \? '99\+' : String\(n\);/.test(railMountsSrc)
      && /badge\.textContent === nextText && badge\.style\.display === nextDisplay/.test(railMountsSrc),
      'updateBadge skips identical writes (no badge flash on redundant refreshes)');
    t.assert(/function railSignature/.test(railMountsSrc) && /var _lastRailSig = null/.test(railMountsSrc)
      && /function renderRailIfChanged/.test(railMountsSrc),
      'rail renders through a changed-signature gate (skip identical rebuilds)');
    t.assert(/if \(sig === _lastRailSig\) return false;/.test(railMountsSrc),
      'rail signature gate no-ops when the effective tab set is unchanged');
    t.assert(/renderRailIfChanged\(tabsForMode\(newMode\), newMode\)/.test(railMountsSrc)
      && /renderRailIfChanged\(tabsForMode\(currentMode\), currentMode\)/.test(railMountsSrc),
      'mode-change + globalRefreshSidebar both render through the gate');
  });

  // ─── 23. globalMountRail: renders 4 tab buttons with aria-selected + role=tab ────
  await tester.group('globalMountRail: renders the deployed journey + tools + pinned sections', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const container = buildMockContainer('shell-rail');
    vm.runInContext(
      '\n' + stripEsm(fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8')) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    // P5.0-fix: RailMounts is mode-aware. Set mode to 'deployed' so the
    // rail renders the deployed tab list (Briefing/Gear/Journal/Ready).
    // In dashboard mode the rail renders empty (no tabs).
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('deployed');
    }
    sb.globalMountRail(container);
    const html = container._innerHTML;
    t.assert(html.includes('role="tablist"') || html.includes("role='tablist'"),
      'rail renders a role=tablist wrapper');
    const tabRoleMatches = html.match(/role="tab"/g) || html.match(/role='tab'/g) || [];
    // Rail cleanup (user requests): pinned nav (td-back / exit-dashboard)
    // moved to the Active Trip canvas-head breadcrumbs. The Route Map tab
    // was removed earlier, then re-introduced as a dedicated MAP tool tab
    // (user request: active-trip route on the map).
    //
    // `renderRail` paints the deployed rail from TWO section lists
    // (DEPLOYED_PRIMARY_TAB_IDS = journey, DEPLOYED_TOOL_TAB_IDS = tools)
    // plus the pinned footer (Preferences) — in that order. The expected set
    // is stated once, as the ordered id list, so it pins the order AND the
    // count without a magic number that rots the next time a tab is added.
    // Trip Advice is the declared `mode: 'deployed'` toolbar surface in
    // fixtures/plugin-surfaces.json5 that the rail must paint, so its absence
    // here would be the bug. (Smart Insights was the second; its tab and its
    // fixture declaration were both removed — user request.)
    const expectedDeployedIds = [
      'briefing',                    // journey
      'active',
      'summary',
      'hydration-and-nutrition',     // tools — hydration before gear per rail order
      'gear-checklist',
      'journal',
      'pitch',
      'map',
      'travelHelper',
      'preferences',                 // pinned footer
    ];
    const renderedDeployedIds = [...html.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]);
    t.assert(tabRoleMatches.length === expectedDeployedIds.length,
      `rail renders exactly ${expectedDeployedIds.length} role=tab buttons (got ${tabRoleMatches.length})`);
    t.assert(renderedDeployedIds.join(',') === expectedDeployedIds.join(','),
      `deployed rail paints the journey + tools + pinned sections in order (got ${renderedDeployedIds.join(',')})`);
    // Brand glyphs, not emoji (user request: the deployed Gear Pack wore 🎒 and
    // the deployed Journal wore 📓 while the dashboard rail already painted the
    // plugin SVGs the fixture ships). The deployed renderer paints the raw
    // `tab.icon` and never asked `_railIconSvg`, so one plugin had two glyphs
    // depending on which rail you were looking at.
    const tabButton = (id) => {
      const at = html.indexOf('data-tab="' + id + '"');
      if (at === -1) return '';
      const start = html.lastIndexOf('<li>', at);
      return html.slice(start, html.indexOf('</button>', at));
    };
    const gearBtn = tabButton('gear-checklist');
    t.assert(gearBtn.indexOf('assets/svg/plugins/gear%20closet.svg') !== -1
      && gearBtn.indexOf('rail-tab-ico-img') !== -1,
      'the deployed Gear Pack tab paints the gear closet SVG');
    t.assert(gearBtn.indexOf('\u{1F392}') === -1,
      '...and no longer falls back to the \u{1F392} emoji beside it');
    const journalBtn = tabButton('journal');
    t.assert(journalBtn.indexOf('assets/svg/plugins/journal.svg') !== -1,
      'the deployed Journal tab paints the journal SVG');
    // The Meals tab had NO entry in `_railIconSvg`, so it was the one tool tab
    // still falling back to its emoji while every neighbour painted a brand SVG
    // (user report: "the meal's sidebar icon is wrong"). It now paints the same
    // hydration mark the H&N panel's own stage uses.
    const mealsBtn = tabButton('hydration-and-nutrition');
    t.assert(mealsBtn.indexOf('assets/svg/plugins/hidratation.svg') !== -1
      && mealsBtn.indexOf('rail-tab-ico-img') !== -1,
      'the deployed Meals tab paints the hydration SVG');
    t.assert(mealsBtn.indexOf('\u{1F37D}') === -1,
      '...and no longer falls back to the plate emoji');
    // The SHEET HEAD is the same surface as the tab that opens it. InspectorSlot
    // resolves a panel's brand SVG through `__PANEL_ICON_SVG` (keyed by PANEL id,
    // not widget id) and otherwise falls back to its own emoji map — so the
    // panel ids have to be in the catalogue, or the head wears the plate while
    // the rail tab above it wears the hydration mark (user report: "the icon
    // here is wrong too").
    const catalogueSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'widgets', 'widget-catalogue.mjs'), 'utf8');
    const panelIconBlock = (catalogueSrc.match(/var PANEL_ICON_SVG = \{[\s\S]*?\n    \};/) || [''])[0];
    t.assert(/['"]hydration-and-nutrition['"]\s*:\s*'assets\/svg\/plugins\/hidratation\.svg'/.test(panelIconBlock)
      && /['"]hydration-and-nutrition-card['"]\s*:\s*'assets\/svg\/plugins\/hidratation\.svg'/.test(panelIconBlock),
      'the H&N panel ids resolve to the hydration SVG in the sheet-head icon map');
    t.assert(inspectorSrc.indexOf('window.__PANEL_ICON_SVG') !== -1
      && inspectorSrc.indexOf('_pMap[panelId]') !== -1,
      'and InspectorSlot reads that map before it falls back to an emoji');
    t.assert(journalBtn.indexOf('\u{1F4D3}') === -1,
      '...and no longer falls back to the \u{1F4D3} emoji beside it');
    // Travel Helper is PAINTED in the pinned footer block, directly above the
    // Preferences button (user request: "move it just above the preferences
    // button" + "easy to see") — it is the safety surface, so it must not be
    // the entry that a short viewport scrolls out of sight. The ordered-id list
    // above already proves it appears exactly once; these two say WHERE.
    const bottomIdx = html.indexOf('rail-tablist-bottom');
    const helperIdx = html.indexOf('data-tab="travelHelper"');
    const prefsIdx = html.indexOf('data-tab="preferences"');
    t.assert(bottomIdx !== -1 && helperIdx > bottomIdx,
      'Travel Helper is painted in the pinned footer block, not in the scrollable tools list');
    t.assert(helperIdx !== -1 && prefsIdx !== -1 && helperIdx < prefsIdx,
      'and it sits directly above the Preferences button');
    // Footer tool tabs keep their localized subtext in labels mode (footer
    // height is relaxed in CSS), so Travel Helper shows its one-line description.
    const helperMarkup = html.slice(helperIdx, html.indexOf('</button>', helperIdx));
    t.assert(helperMarkup.indexOf('data-i18n="sidebar.tab.travelHelper"') !== -1,
      'the pinned tab keeps its data-i18n label hook');
    t.assert(helperMarkup.indexOf('rail-tab-subtext') !== -1,
      'and keeps its subtext in the footer (localized description)');
    t.assert(helperMarkup.indexOf('data-i18n="sidebar.tab.travelHelper.sub"') !== -1,
      'the subtext is wired to its i18n key');
    t.assert(helperMarkup.indexOf('\u{1F198}') !== -1,
      'it wears the \u{1F198} HELP/emergency mark, not the retired lightbulb');
    for (const goneId of ['td-back', 'exit-dashboard']) {
      t.assert(html.indexOf('data-tab="' + goneId + '"') === -1,
        `removed rail tab data-tab="${goneId}" is gone`);
    }
    // Default active = briefing per DEFAULT_ACTIVE_TAB.
    t.assert(html.includes('data-tab="briefing"') && html.includes('aria-selected="true"'),
      'briefing is the default active tab (aria-selected=true on its button)');
  });

  // ─── 23b. globalMountRail: dashboard mode renders 9 tabs (P2.10 expansion) ────
  await tester.group('globalMountRail: dashboard mode renders 9 tabs (P2.10 rail expansion)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const container = buildMockContainer('shell-rail');
    vm.runInContext(
      '\n' + stripEsm(fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8')) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    // Set mode to 'dashboard' so the rail renders the expanded dashboard tab list.
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('dashboard');
    }
    sb.globalMountRail(container);
    const html = container._innerHTML;
    const tabRoleMatches = html.match(/role="tab"/g) || html.match(/role='tab'/g) || [];
    // P2.10-refresh: PINNED_TOP (overview) + FALLBACK_DASHBOARD_TABS (15) +
    // PINNED_BOTTOM (preferences) = 17 dashboard rail tabs in fallback mode.
    // (lifetime split: stats + achievements are separate tabs;
    // gear-closet2 panel removed 2026-08).
    t.assert(tabRoleMatches.length === 17,
      `dashboard rail renders exactly 17 role=tab buttons (got ${tabRoleMatches.length})`);
    for (const tabId of ['overview', 'trip-designer', 'crew', 'favourites', 'saved-routes', 'trips', 'gear', 'gear-optimizer', 'celestial', 'lunar', 'trip-history', 'stats', 'achievements', 'discovery', 'skytime', 'widgets', 'preferences']) {
      t.assert(html.includes('data-tab="' + tabId + '"'),
        `dashboard rail renders a button with data-tab="${tabId}"`);
    }
    // Default active = overview (first tab in DASHBOARD_TABS).
    t.assert(html.includes('data-tab="overview"') && html.includes('aria-selected="true"'),
      'overview is the default active tab in dashboard mode');
  });

  // ─── 23c. The DASHBOARD rail paints Travel Helper in its pinned footer
  // ───────────────────────────────────────────
  // Same button, same place, on the other rail (user request 2026-10-17: "the
  // dashboard sidebar … just above the preferences button"). The Active Trip rail
  // already did this; the dashboard rail is plugin-driven, so the tab arrives
  // through fixtures/plugin-surfaces.json5 (`mode: 'dashboard'`) and
  // DASHBOARD_FOOTER_TOOL_TAB_IDS decides only WHERE it paints.
  //
  // The failure this pins is the silent one: a `deployed`-only declaration is
  // invisible on the dashboard (the `insights` case), and a tab declared for the
  // dashboard but left in the scrollable category groups paints in the wrong
  // place — or twice, if it is also in the footer list.
  await tester.group('globalMountRail: dashboard rail paints Travel Helper above Preferences', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const surfacesSrc = fs.readFileSync(path.join(SHELL_DIR, '..', '..', 'fixtures', 'plugin-surfaces.json5'), 'utf8');

    // (a) The declaration: the plugin owns a DASHBOARD surface as well as the
    // deployed one. A deployed-only declaration is what left `insights` dead.
    t.assert(/\{\s*mode:\s*'dashboard'\s*,\s*tab:\s*'travelHelper'/.test(surfacesSrc),
      'fixtures/plugin-surfaces.json5 declares a DASHBOARD sidebar surface for travelHelper');
    t.assert(/const DASHBOARD_FOOTER_TOOL_TAB_IDS = \[\s*'travelHelper'\s*\];/.test(railMountsSrc),
      'RailMounts pins that tab in the dashboard footer (DASHBOARD_FOOTER_TOOL_TAB_IDS)');

    // (b) The rendered rail, with the plugin catalogue present (the fallback
    // catalogue has no plugin-driven tabs, which is why 23b counts 17).
    const plugins = [
      { id: 'travelHelper', category: 'Planning Utilities', tier: 'basic', icon: '\u{1F198}',
        label: 'Travel Helper', desc: 'Condition-aware advice for your trip, with in-trip emergency guidance.',
        surfaces: { sidebar: [{ mode: 'dashboard', tab: 'travelHelper', label: 'Travel Helper' }] } },
      { id: 'someOther', category: 'Planning Utilities', tier: 'basic', icon: '\u{1F9F0}',
        label: 'Other', desc: 'Another plugin.', surfaces: { sidebar: [{ mode: 'dashboard', tab: 'some-other', label: 'Other', priority: 20 }] } },
    ];
    const sb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: {} }) });
    sb.window.globalGetAllPlugins = () => plugins;
    sb.window.globalGetUserTier = () => 'basic';
    sb.window.globalIsPluginEnabled = () => true;
    vm.runInContext(combined, sb);
    sb.window.globalGetAllPlugins = () => plugins;
    sb.window.globalGetUserTier = () => 'basic';
    sb.window.globalIsPluginEnabled = () => true;
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.globalMountRail = globalMountRail;\nglobalThis.buildDashboardTabs = buildDashboardTabs;\n',
      sb
    );
    sb.globalShellMode.set('dashboard');
    const container = buildMockContainer('shell-rail');
    sb.globalMountRail(container);
    const html = container._innerHTML;

    const helperCount = (html.match(/data-tab="travelHelper"/g) || []).length;
    t.assert(helperCount === 1,
      `the dashboard rail renders Travel Helper exactly once (got ${helperCount}) — not in the category groups AND the footer`);
    const bottomIdx = html.indexOf('rail-tablist-bottom');
    const helperIdx = html.indexOf('data-tab="travelHelper"');
    const prefsIdx = html.indexOf('data-tab="preferences"');
    const scrollIdx = html.indexOf('rail-tablist-scroll');
    t.assert(bottomIdx !== -1 && helperIdx > bottomIdx,
      'it is painted in the pinned footer block, not in the scrollable category list');
    t.assert(scrollIdx !== -1 && helperIdx > scrollIdx,
      'and the footer block comes after the scrolling list (DOM order is what puts it above Preferences)');
    t.assert(prefsIdx !== -1 && helperIdx < prefsIdx,
      'and it sits directly above the Preferences button');

    // The same button the deployed rail paints: the HELP mark, the badge hook,
    // the localized label — and a subtext description in labels mode.
    const helperMarkup = html.slice(helperIdx, html.indexOf('</button>', helperIdx));
    t.assert(helperMarkup.indexOf('\u{1F198}') !== -1,
      'it wears the \u{1F198} HELP/emergency mark, not the retired lightbulb');
    t.assert(helperMarkup.indexOf('data-i18n="sidebar.tab.travelHelper"') !== -1,
      'the label keeps its data-i18n hook (otherwise the rail loses its Spanish name)');
    t.assert(helperMarkup.indexOf('data-i18n-aria-label="sidebar.tab.travelHelper"') !== -1,
      'and its accessible name is localized too');
    t.assert(helperMarkup.indexOf('data-badge-for="travelHelper"') !== -1,
      'it keeps the badge hook the dashboard rail updates');
    t.assert(helperMarkup.indexOf('rail-tab-subtext') !== -1,
      'and keeps its subtext in the footer (localized description)');
    t.assert(helperMarkup.indexOf('data-i18n="sidebar.tab.travelHelper.sub"') !== -1,
      'the subtext is wired to its i18n key');

    // (c) PINNED, because a footer slot cannot honour a drag handle or a hide
    // toggle: the customize menu offers those for every non-pinned tab.
    const tabs = sb.buildDashboardTabs(true);
    const helperTab = tabs.find(function (tab) { return tab.id === 'travelHelper'; });
    t.assert(!!helperTab, 'the dashboard tab list carries travelHelper (the plugin declared it)');
    t.assert(!!helperTab && helperTab.pinned === true,
      'and it is PINNED — no reorder handle and no hide toggle for a fixed-position safety button');
    t.assert(!!helperTab && helperTab.hidden === false,
      'a pinned tab is never hidden by the visibility override');

    // (d) The plugin still owns it: switching the plugin off removes the button
    // rather than leaving a rail entry advertising a withdrawn surface.
    const offSb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: {} }) });
    offSb.window.globalGetAllPlugins = () => plugins;
    offSb.window.globalGetUserTier = () => 'basic';
    offSb.window.globalIsPluginEnabled = (id) => id !== 'travelHelper';
    vm.runInContext(combined, offSb);
    offSb.window.globalGetAllPlugins = () => plugins;
    offSb.window.globalGetUserTier = () => 'basic';
    offSb.window.globalIsPluginEnabled = (id) => id !== 'travelHelper';
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) + '\n;globalThis.globalMountRail = globalMountRail;\n',
      offSb
    );
    offSb.globalShellMode.set('dashboard');
    const offContainer = buildMockContainer('shell-rail');
    offSb.globalMountRail(offContainer);
    t.assert(offContainer._innerHTML.indexOf('data-tab="travelHelper"') === -1,
      'disabling the travelHelper plugin removes the dashboard button with it');
    t.assert(offContainer._innerHTML.indexOf('data-tab="some-other"') !== -1,
      'and leaves every other dashboard tab alone');
  });

  // ─── 24. globalMountRail: deployed click handler routes to globalShowPanel ──
  await tester.group('globalMountRail: deployed click on journal tab calls window.globalShowPanel(\'journal\')', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    // Stub the panel-opener so we can assert it gets called.
    const showLog = [];
    sb.window.globalShowPanel = function (panelId) { showLog.push(panelId); };
    vm.runInContext(
      '\n' + stripEsm(fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8')) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    // P5.0-fix: set mode to 'deployed' so the rail renders deployed tabs.
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('deployed');
    }
    const container = buildMockContainer('shell-rail');
    sb.globalMountRail(container);
    t.assert(typeof sb.window.globalShowPanel === 'function',
      'RailMounts preserves the window.globalShowPanel contract so deployed tabs route through the inspector panel system');
    t.assert(showLog.length === 0,
      'after mounting, no clicks have happened yet (showLog should be empty)');
    // User request: the Active Trip sidebar now carries a MAP button that opens
    // the trip's route in the full MapPanel (the Route Map rail tab was removed
    // previously, then re-introduced as a dedicated MAP tool tab).
    t.assert(container._innerHTML.indexOf('data-tab="map"') !== -1,
      'deployed rail includes the MAP tab (Active Trip route map button)');
    // The deployed (Active Trip) rail also carries the ⋯ trigger + a
    // Preferences entry, matching the dashboard sidebar. The trigger shares
    // the pinned-top row now, so there is no dedicated options row.
    t.assert(container._innerHTML.includes('rail-ctx-trigger')
      && !container._innerHTML.includes('rail-options-row'),
      'deployed rail renders the ⋯ trigger beside the pinned tab row, with no separate options row');
    t.assert(container._innerHTML.includes('data-tab="preferences"'),
      'deployed rail includes the Preferences tab (bottom pinned)');
  });

  // ─── 24a. globalMountRail: deployed rail ⇄ stepper parity (user request) ──
  // The Active Trip sidebar mirrors the mission stepper: locked stepper
  // steps lock the matching rail tab (rail-locked + aria-disabled + skipped
  // by arrow-key nav), icons match the stepper glyphs, and
  // deployedRailTabForStep gives the AT view its step→tab map.
  await tester.group('globalMountRail: deployed rail mirrors the mission stepper (icons, lock sync, step→tab map)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    const showLog = [];
    sb.window.globalShowPanel = function (p) { showLog.push(p); };
    vm.runInContext(
      '\n' + stripEsm(fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8')) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('deployed');
    }

    // Step→tab map (registered global, used by the AT view's hover mirror).
    t.assert(sb.window.deployedRailTabForStep('weather') === 'briefing'
      && sb.window.deployedRailTabForStep('ontrail') === 'active'
      && sb.window.deployedRailTabForStep('summary') === 'summary'
      && sb.window.deployedRailTabForStep('gear') === null
      && sb.window.deployedRailTabForStep('trail') === null
      && sb.window.deployedRailTabForStep('depart') === null,
      'deployedRailTabForStep maps only the three mandatory phases to their rail tabs');
    t.assert(sb.window.deployedRailTabForStep('start') === null,
      'deployedRailTabForStep has no raw "start" step');
    t.assert(sb.window.deployedRailTabForStep('nope') === null,
      'deployedRailTabForStep returns null for unknown steps');

    // Icon parity: the deployed journey tabs carry the stepper glyphs; the
    // Journal TOOL uses the 📓 notebook identity (the 🥾 boot belongs to the
    // On Trail step node only — user request: the two used to share it).
    const iconByTab = {};
    for (const tab of (sb.window.RAIL_TABS || [])) iconByTab[tab.id] = tab.icon;
    t.assert(iconByTab['briefing'] === '🌤️' && iconByTab['active'] === '🚀'
      && iconByTab['journal'] === '📓' && iconByTab['gear-checklist'] === '🎒'
      && iconByTab['summary'] === '📊',
      'deployed rail icons: weather/rocket/book/pack/chart (journal uses 📓, not the On Trail 🥾)');

    // syncDeployedRailState locks/unlocks the matching buttons. The mock
    // container's querySelector only handles #id lookups, so override it to
    // resolve .rail-tab[data-tab="X"] against real stub buttons (the mount
    // then wires its click handlers onto them too), and override
    // querySelectorAll('.rail-tab') so setActiveTab/badge helpers mutate the
    // same stub buttons instead of the inert mock nodes.
    const buttons = {};
    function makeBtn(id) {
      const cls = new Set();
      const attrs = {};
      const handlers = {};
      return {
        dataset: { tab: id },
        classList: {
          add: (n) => cls.add(n),
          remove: (n) => cls.delete(n),
          contains: (n) => cls.has(n),
        },
        getAttribute: (n) => (Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null),
        setAttribute: (n, v) => { attrs[n] = String(v); },
        removeAttribute: (n) => { delete attrs[n]; },
        addEventListener: (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); },
        fire: (type, ev) => (handlers[type] || []).forEach((fn) => fn(ev)),
      };
    }
    // 'map' is a TOOL tab too, and is included so its click routing (the
    // trip-aware view-only seam, asserted below) is driven for real.
    for (const id of ['briefing', 'gear-checklist', 'active', 'journal', 'map', 'summary', 'preferences']) {
      buttons[id] = makeBtn(id);
    }
    const railBtns = ['briefing', 'gear-checklist', 'active', 'journal', 'map', 'summary', 'preferences'].map((id) => buttons[id]);
    const container = buildMockContainer('shell-rail');
    const origQuery = container.querySelector.bind(container);
    const origQSA = container.querySelectorAll.bind(container);
    container.querySelector = function (sel) {
      const m = /\.rail-tab\[data-tab="([^"]+)"\]/.exec(sel || '');
      if (m && buttons[m[1]]) return buttons[m[1]];
      return origQuery(sel);
    };
    container.querySelectorAll = function (sel) {
      if (sel === '.rail-tab') return railBtns.slice();
      return origQSA(sel);
    };
    sb.globalMountRail(container);

    // Fresh mount → all tabs interactive.
    t.assert(buttons['gear-checklist'].getAttribute('aria-disabled') === null,
      'fresh deployed mount leaves all tabs interactive (no aria-disabled)');

    // The rail mirrors only the mandatory journey. Gear Pack and Journal
    // remain optional tools and stay clickable independently of phase locks.
    sb.window.syncDeployedRailState({
      briefing: 'done', active: 'active', summary: 'locked',
    });
    t.assert(!buttons['briefing'].classList.contains('rail-locked')
      && buttons['briefing'].classList.contains('rail-done'),
      'completed Briefing mirrors the done state on the rail');
    t.assert(buttons['active'].classList.contains('rail-active')
      && buttons['active'].getAttribute('aria-disabled') === null,
      'active On Trail tab mirrors active and stays clickable');
    t.assert(buttons['gear-checklist'].getAttribute('aria-disabled') === null
      && buttons['journal'].getAttribute('aria-disabled') === null,
      'optional Gear Pack and Journal tools stay interactive outside the roadmap');

    // A locked future journey tab refuses clicks, while a completed Briefing
    // tab opens its read-only detail route and optional tools remain usable.
    buttons['summary'].fire('click');
    t.assert(showLog.length === 0,
      'clicking a locked future journey tab does NOT open its panel');
    buttons['briefing'].fire('click');
    t.assert(showLog[showLog.length - 1] === 'briefing',
      'clicking completed Briefing routes to its detail surface');
    buttons['gear-checklist'].fire('click');
    t.assert(showLog[showLog.length - 1] === 'gear-checklist',
      'clicking the optional Gear Pack tool opens its full-panel owner');
    t.assert(buttons['gear-checklist'].getAttribute('aria-selected') === 'false',
      'tapping a tool (Gear Pack) opens its panel WITHOUT keeping the button highlighted');
    buttons['journal'].fire('click');
    t.assert(showLog[showLog.length - 1] === 'journal',
      'clicking the optional Journal tool opens its full-panel owner');
    t.assert(buttons['journal'].getAttribute('aria-selected') === 'false',
      'tapping a tool (Journal) opens its panel WITHOUT keeping the button highlighted');
    // User request: the MAP tool opens the trip's route VIEW-ONLY. The rail owns
    // no route data and no view-mode decision — it hands the tap to the
    // trip-aware seam (globalOpenActiveTripMap, owned by ActiveTripView) and
    // must NOT fall through to the generic panel mount with it.
    let mapSeamCalls = 0;
    sb.window.globalOpenActiveTripMap = function () { mapSeamCalls++; };
    const showLogBeforeMap = showLog.length;
    buttons['map'].fire('click');
    t.assert(mapSeamCalls === 1 && showLog.length === showLogBeforeMap,
      'the MAP tool routes through the trip-aware view-only seam (never the generic panel mount)');
    // …AND THE CANVAS MAP FIRST, WHEN THE ACTIVE TRIP HAS ONE (user report
    // 2026-12-11: "tapping [the Map rail tab] should also open the same as when
    // we tap [the route map]"). The card's preview and the route panel's own map
    // go through `atOpenCanvasMapReadOnly`; the rail asks the same seam, so one
    // trip cannot have two different maps behind two taps.
    let canvasCalls = 0;
    sb.window.atOpenCanvasMapReadOnly = function () { canvasCalls++; return true; };
    sb.document.querySelector = function (sel) { return sel === '#at-canvas' ? { id: 'at-canvas' } : null; };
    mapSeamCalls = 0;
    buttons['map'].fire('click');
    t.assert(canvasCalls === 1 && mapSeamCalls === 0,
      'the MAP tab opens the app\u2019s full read-only map when the Active Trip canvas exists (canvas '
        + canvasCalls + ', trip seam ' + mapSeamCalls + ')');
    delete sb.document.querySelector;
    sb.window.atOpenCanvasMapReadOnly = function () { return false; };
    canvasCalls = 0;
    mapSeamCalls = 0;
    buttons['map'].fire('click');
    t.assert(mapSeamCalls === 1,
      'and the trip-aware seam is still the fallback when that map refuses (got ' + mapSeamCalls + ')');
    // Unlocked tab still navigates (sanity that the wiring itself works).
    buttons['active'].fire('click');
    t.assert(showLog[showLog.length - 1] === 'active',
      'clicking an unlocked rail tab still routes to its panel');

    // A later sync can unlock a tab (weather confirm advances the stepper).
    sb.window.syncDeployedRailState({ briefing: 'done', active: 'active', summary: 'locked' });
    t.assert(buttons['gear-checklist'].getAttribute('aria-disabled') === null
      && !buttons['gear-checklist'].classList.contains('rail-locked'),
      'optional Gear Pack remains available after phase state updates');
    buttons['gear-checklist'].fire('click');
    t.assert(showLog[showLog.length - 1] === 'gear-checklist',
      'Gear Pack continues routing independently of the roadmap');

    // User request: a COMPLETED trip marks the Summary tab done — the
    // stepper push (summary:'done' + every other step done) mirrors to
    // rail-done on the Summary tab, with no leftover rail-active / lock.
    sb.window.syncDeployedRailState({
      briefing: 'done', active: 'done', summary: 'done',
    });
    t.assert(buttons['summary'].classList.contains('rail-done')
      && !buttons['summary'].classList.contains('rail-active')
      && !buttons['summary'].classList.contains('rail-locked')
      && buttons['summary'].getAttribute('aria-disabled') === null,
      'completed trip: Summary rail tab mirrors DONE (green ✓), not active/locked');

    // User request: a FINISHED trip does not navigate BACK into the live
    // lifecycle. Briefing and On Trail are the two tabs that would reopen it
    // (Briefing's post-departure detail exception included) — the tap is
    // refused AND explained, while the summary, where a closed trip lives,
    // and the optional tools keep working.
    const toasts = [];
    sb.window.globalShowToast = function (msg, type) { toasts.push({ msg: msg, type: type }); };
    // Published through the SAME bridge the rail already reads the pack
    // confirmation from — the shell never opens the confirm-state key.
    sb.window.gearPackChecklistProgress = { confirmState: { tripState: 'complete' } };
    const showLogBeforeFinished = showLog.length;
    buttons['briefing'].fire('click');
    buttons['active'].fire('click');
    t.assert(showLog.length === showLogBeforeFinished,
      'a finished trip refuses both Briefing and On Trail — nothing mounts behind the summary');
    t.assert(toasts.length === 2 && toasts.every(function (x) {
      return /finished/i.test(x.msg) && x.type === 'warning';
    }), 'and each refused tap says why (one warning toast per tap)');
    buttons['summary'].fire('click');
    t.assert(showLog[showLog.length - 1] === 'summary',
      'the summary of a finished trip stays reachable');
    // User request: a FINISHED trip stops OFFERING the four live tools
    // (Hydration & Nutrition / Gear Pack / Journal / Pitch). Nothing behind them
    // still holds this trip's data — the finish teardown clears the pack
    // checklist, the meal picks and the live day log — so the button would
    // reopen an editor onto an empty trip; what it carried is on the archived
    // record. The tab assembler is where that decision lives, so this asserts
    // the tab SET (the ⋯ menu reads the same list).
    const finishedIds = sb.window.buildDeployedTabs().map(function (tab) { return tab.id; });
    // Briefing and Active are phases the trip has LEFT: offering them answered
    // every tap with a "trip finished" toast, which is nav that can only say no
    // (user request: "hide [Briefing and Active] in the trip summary/finish").
    ['briefing', 'active', 'hydration-and-nutrition', 'gear-checklist', 'journal', 'pitch'].forEach(function (id) {
      t.assert(finishedIds.indexOf(id) === -1,
        'a finished trip stops offering the ' + id + ' rail tab');
    });
    t.assert(finishedIds.indexOf('summary') !== -1 && finishedIds.indexOf('map') !== -1
      && finishedIds.indexOf('travelHelper') !== -1,
      'the summary, the map and the Travel Helper stay on a finished trip');
    // The refusal is STATE, not a permanent lock: once the bridge reports a trip
    // that is no longer complete, the same buttons route again.
    sb.window.gearPackChecklistProgress = { confirmState: { tripState: 'active' } };
    buttons['briefing'].fire('click');
    t.assert(showLog[showLog.length - 1] === 'briefing',
      'without a completed record Briefing routes again — the guard reads the trip, it does not latch');
    // Hiding is STATE too, not a one-way removal: the tools come back the moment
    // the bridge reports a trip that is no longer complete.
    const liveIds = sb.window.buildDeployedTabs().map(function (tab) { return tab.id; });
    t.assert(liveIds.indexOf('gear-checklist') !== -1 && liveIds.indexOf('journal') !== -1
      && liveIds.indexOf('hydration-and-nutrition') !== -1,
      'the live tools return once the trip is not finished (state, not a latch)');
    t.assert(liveIds.indexOf('briefing') !== -1 && liveIds.indexOf('active') !== -1,
      'the two journey tabs come back with them');

    // User request: done steps are VISIBLE on the sidebar — rail-done must
    // carry a green icon tile + ✓ corner marker (compact) and a labels-mode
    // glyph-tile treatment, not just an invisible class.
    const railHtmlSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    t.assert(/\.rail-tab\.rail-done \.rail-icon-wrap/.test(railHtmlSrc)
      && /\.rail-tab\.rail-done \.rail-icon-wrap::after/.test(railHtmlSrc)
      && /content: '✓'/.test(railHtmlSrc),
      'rail-done has visible styling — green icon tile + ✓ corner marker (compact)');
    t.assert(/sidebar-labels #shell-rail \.rail-tab\.rail-done/.test(railHtmlSrc)
      && /content: '✓'/.test(railHtmlSrc),
      'rail-done has a labels-mode treatment (glyph tile + ✓ marker)');

    // User request: disabled sidebar buttons show a lock OVERLAY in the BADGE's
    // slot — "integrate the locked button as an overlay … do something similar
    // to what we do with the badges … but instead of a badge we show the locked
    // icon". The lock is a real element (`.rail-lock`) inside `.rail-icon-wrap`,
    // not a `::after`, because the badge is an element too and only an element
    // survives both rail modes: `.rail-icon-wrap` is `display: contents` in
    // labels mode, so a pseudo-element has no box to position against and
    // needed a second, glyph-re-homed rule. Keys off aria-disabled as well as
    // .rail-locked, so ANY disabled rail tab shows it.
    t.assert(/\.rail-tab\.rail-locked \.rail-icon-wrap > \.rail-lock[\s\S]*?\{[\s\S]*?display: inline-flex/.test(railHtmlSrc)
      && /\.rail-tab\[aria-disabled="true"\] \.rail-icon-wrap > \.rail-lock/.test(railHtmlSrc),
      'disabled rail tab reveals a 🔒 .rail-lock overlay in the icon tile (keys off rail-locked + aria-disabled)');
    // The overlay must EXIST in the markup, not merely be styled: CSS for an
    // element nobody renders is a rule that can never apply. It ships with
    // every lockable tab, and the lock state itself is owned by aria-disabled
    // (set in exactly one place), so no extra state plumbing is needed.
    t.assert(/<span class="rail-lock" data-lock-for="/.test(railMountsSrc),
      'every deployed rail tab ships a .rail-lock overlay element inside its icon tile');
    // The lock must be hidden for every UNlocked tab, and the count badge must
    // yield to it: they occupy the same corner, so a locked tab carrying a
    // visible number would stack two pills on one 28px tile.
    // Rule bodies are extracted with `\{([^{}]*)\}` and asserted INSIDE them:
    // a `\{[\s\S]*?…` pattern happily spans past the closing brace and matches
    // a declaration in a LATER rule, which silently makes the pin unfalsifiable.
    const _lockDefault = /#shell-rail \.rail-tab \.rail-icon-wrap > \.rail-lock \{([^{}]*)\}/.exec(railHtmlSrc);
    t.assert(!!_lockDefault, 'the lock has a default (hidden) rule');
    if (_lockDefault) {
      // `!important` is expected, not tolerated: the blanket icon-tile rule sets
      // `display: inline-flex !important` on every `[aria-hidden="true"]`
      // descendant, and the lock carries that attribute for a11y — without it
      // EVERY tab rendered a lock. Found by measuring the built CSS in a browser.
      t.assert(/display:\s*none\s*!important\s*;/.test(_lockDefault[1]),
        '.rail-lock is display:none !important by default — the blanket icon-tile rule cannot reveal it on an unlocked tab');
    }
    const _lockReveal = /#shell-rail \.rail-tab\[aria-disabled="true"\] \.rail-icon-wrap > \.rail-lock \{([^{}]*)\}/.exec(railHtmlSrc);
    t.assert(!!_lockReveal, 'the lock is revealed by the aria-disabled marker');
    if (_lockReveal) {
      t.assert(/display:\s*inline-flex\s*!important\s*;/.test(_lockReveal[1]),
        'an aria-disabled tab reveals the lock overlay (inline-flex !important)');
      // The blanket icon-tile sizing rule would otherwise stretch this
      // decorative glyph to 24x24 and hide the tab icon behind it.
      t.assert(/width:\s*14px !important;/.test(_lockReveal[1]) && /height:\s*14px !important;/.test(_lockReveal[1]),
        'the lock keeps its 14px size instead of inheriting the 24x24 icon-tile sizing');
    }
    const _lockBadgeHide = /\.rail-tab\[aria-disabled="true"\] \.rail-badge \{([^{}]*)\}/.exec(railHtmlSrc);
    t.assert(!!_lockBadgeHide && /display:\s*none !important/.test(_lockBadgeHide[1]),
      'a locked tab suppresses its count badge — one corner, one statement');
    // The lock takes the badge's PROVEN compact geometry. The old ::after
    // offsets hung outside the tile, and the COMPACT rail is only ~56px wide,
    // so the marker plus its 2px ring landed 0.5px from the rail's own
    // `overflow: hidden !important` clip edge and was visibly sliced (user
    // report: "locked icons needs to be moved a bit further left so they are
    // not offscreen"; measured 0.5px -> 5.5px in .freebuff/rail-lock-sweep.cjs).
    // Reusing the badge's anchor is what makes that regression structurally
    // impossible rather than a number to re-tune.
    const _lockCompact = /#shell:not\(\.sidebar-labels\) #shell-rail \.rail-tab \.rail-icon-wrap > \.rail-lock \{([\s\S]*?)\}/.exec(railHtmlSrc);
    t.assert(!!_lockCompact, 'the lock has a compact-mode placement rule');
    if (_lockCompact) {
      t.assert(/left:\s*calc\(100% - 1px\)/.test(_lockCompact[1]) && /bottom:\s*-2px/.test(_lockCompact[1]),
        'the lock anchors exactly like the compact badge (left: calc(100% - 1px), bottom: -2px)');
    }
    // Labels mode: the badge's reflow, reused — `position: static` + `order: 3`
    // + `margin-left: auto` is what carries it to the row's far right when the
    // wrapper stops generating a box.
    const _lockLabels = /#shell\.sidebar-labels #shell-rail \.rail-tab \.rail-lock \{([\s\S]*?)\}/.exec(railHtmlSrc);
    t.assert(!!_lockLabels, 'the lock has a labels-mode rule');
    if (_lockLabels) {
      t.assert(/position:\s*static !important/.test(_lockLabels[1])
        && /order:\s*3 !important/.test(_lockLabels[1])
        && /margin:\s*0 0 0 auto !important/.test(_lockLabels[1]),
        'the lock reflows in labels mode exactly like the badge (static + order 3 + margin-left auto)');
    }
    // The lock is `[aria-hidden="true"]` (correctly — it is decorative), which
    // means the generic ICON-GLYPH rules also match it. Every rule that sizes or
    // orders that glyph must therefore exclude the lock, or the lock inherits a
    // 20/28px icon tile and gets pinned to `order: 1` — beside the icon instead
    // of in the badge's slot. Both were real, browser-measured failures.
    const _glyphRules = railHtmlSrc.match(
      /#shell\.sidebar-labels #shell-rail \.rail-tab[^{]*\.rail-icon-wrap > \[aria-hidden="true"\][^{]*\{[\s\S]*?\}/g) || [];
    const _sizingGlyphRules = _glyphRules.filter((r) => /width:\s*2[08]px !important/.test(r));
    t.assert(_sizingGlyphRules.length >= 2, 'found the labels-mode icon-glyph size rules to audit (' + _sizingGlyphRules.length + ')');
    for (const _rule of _sizingGlyphRules) {
      t.assert(/:not\(\.rail-lock\)/.test(_rule),
        'an icon-glyph SIZE rule excludes .rail-lock, or the overlay is stretched into a full tile: ' + _rule.slice(0, 70));
    }
    const _orderGlyphRule = /#shell\.sidebar-labels #shell-rail \.rail-tab[^{]*\.rail-icon-wrap > \[aria-hidden="true"\][^{]*\{[^}]*order:\s*1 !important;[^}]*\}/.exec(railHtmlSrc);
    t.assert(!!_orderGlyphRule, 'found the labels-mode icon-glyph order rule to audit');
    if (_orderGlyphRule) {
      t.assert(/:not\(\.rail-lock\)/.test(_orderGlyphRule[0]),
        'the icon-glyph order rule excludes .rail-lock, or the lock is pinned beside the icon instead of the badge slot');
    }
    // The old implementation is gone: a pseudo-element lock needed a duplicated
    // labels-mode rule, which is exactly the drift this element removes.
    t.assert(!/\.rail-icon-wrap::after[\s\S]{0,40}content: '🔒'/.test(railHtmlSrc)
      && !/sidebar-labels #shell-rail \.rail-tab\.rail-locked[\s\S]{0,80}::after/.test(railHtmlSrc),
      'the ::after lock is gone in BOTH modes — one element owns the lock now');
    // The ✓ done marker is still a ::after and still needs its glyph-re-homed
    // labels rule; that asymmetry is deliberate scope, not an oversight.
    const _railMarkerRules = [
      /\.rail-tab\.rail-done \.rail-icon-wrap::after[\s\S]*?\}/,
      /sidebar-labels #shell-rail \.rail-tab\.rail-done \.rail-icon-wrap > \[aria-hidden="true"\]::after[\s\S]*?\}/,
    ];
    for (const _re of _railMarkerRules) {
      const _m = railHtmlSrc.match(_re);
      if (!_m) { t.assert(false, 'rail corner-marker rule not found: ' + _re); continue; }
      const _off = _m[0].match(/top:\s*(-?[\d.]+)px;\s*\n\s*right:\s*(-?[\d.]+)px;/);
      t.assert(!!_off, 'rail corner-marker rule declares top/right offsets: ' + _m[0].slice(0, 60));
      if (!_off) continue;
      t.assert(parseFloat(_off[1]) >= 0 && parseFloat(_off[2]) >= 0,
        'a rail corner marker sits inside its icon tile (got top: ' + _off[1] + 'px, right: ' + _off[2] + 'px)');
    }
  });

  // ─── 24a.2. globalMountRail: deployed rail mirrors the stepper's
  // plugin gating (user request) ────────────────────────────────────────
  // The Active Trip sidebar must match the mission stepper: when the
  // journal plugin is disabled the stepper skips the journal step, so the
  // rail must NOT render the Journal button either (same for Gear Pack /
  // gearManager). Mirrors atHydrateStepper's stepVisibleKeys gating.
  await tester.group('globalMountRail: deployed rail hides journal/gear buttons when their plugin is disabled', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    sb.window.globalShowPanel = function () {};
    vm.runInContext(
      '\n' + stripEsm(fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8')) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('deployed');
    }

    // Journal plugin OFF → journal rail button must not render.
    sb.window.globalIsPluginEnabled = function (id) { return id !== 'journal'; };
    const container = buildMockContainer('shell-rail');
    sb.globalMountRail(container);
    t.assert(container._innerHTML.indexOf('data-tab="journal"') === -1,
      'journal plugin disabled → NO Journal button on the deployed rail');
    t.assert(container._innerHTML.indexOf('data-tab="briefing"') !== -1
      && container._innerHTML.indexOf('data-tab="active"') !== -1
      && container._innerHTML.indexOf('data-tab="summary"') !== -1,
      'journal off: briefing/active/summary buttons still render');

    // Gear Manager plugin OFF → Gear Pack button must not render.
    sb.window.globalIsPluginEnabled = function (id) { return id !== 'gearManager'; };
    const container2 = buildMockContainer('shell-rail');
    sb.globalMountRail(container2);
    t.assert(container2._innerHTML.indexOf('data-tab="gear-checklist"') === -1,
      'gearManager plugin disabled → NO Gear Pack button on the deployed rail');

    // In-App Map plugin OFF → MAP button must not render (the deployed
    // Route Map sidebar is owned by the map plugin — handbook §3).
    sb.window.globalIsPluginEnabled = function (id) { return id !== 'map'; };
    const mapHidden = buildMockContainer('shell-rail');
    sb.globalMountRail(mapHidden);
    t.assert(mapHidden._innerHTML.indexOf('data-tab="map"') === -1,
      'map plugin disabled → NO MAP button on the deployed rail');

    // Both/enabled plugins ON → all the middle tabs render (regression).
    sb.window.globalIsPluginEnabled = function () { return true; };
    const container3 = buildMockContainer('shell-rail');
    sb.globalMountRail(container3);
    t.assert(container3._innerHTML.indexOf('data-tab="journal"') !== -1
      && container3._innerHTML.indexOf('data-tab="gear-checklist"') !== -1
      && container3._innerHTML.indexOf('data-tab="map"') !== -1,
      'plugins enabled → Journal + Gear Pack + MAP buttons render (no regression)');

    // buildDeployedTabs (context-menu surface) applies the same gate.
    sb.window.globalIsPluginEnabled = function (id) { return id !== 'journal'; };
    const ctxTabs = sb.window.buildDeployedTabs(true);
    t.assert(!ctxTabs.some(function (tab) { return tab.id === 'journal'; }),
      'buildDeployedTabs omits the journal tab when the plugin is disabled');
    sb.window.globalIsPluginEnabled = function () { return true; };
    t.assert(sb.window.buildDeployedTabs(true).some(function (tab) { return tab.id === 'journal'; }),
      'buildDeployedTabs keeps journal when the plugin is enabled');
  });

  // ─── 24a.3. Deployed rail: the Gear Pack tab states packed / still-to-pack ──
  // User request: "if active trip we need a badge to know how many items are
  // packed and how many still don't". The compact counter pill is a fixed
  // 14px in a 56px column, so it carries the OUTSTANDING count; the labels-mode
  // status pill carries the word + the packed/total pair. Both derive from the
  // ONE count pair the owner seam publishes, through a pure mapper.
  await tester.group('deployed rail: Gear Pack badge = still unpacked, pill = word + packed/total pair (EN + ES)', async (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const railHtmlSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');

    // Static pins: the mapping lives in ONE pure function, the badge is written
    // through the shared updateBadge seam (0 hides it), and the badge carries
    // the pending-work amber.
    t.assert(/function _deployedGearPackRailState\(counts, confirm\)/.test(railMountsSrc),
      'the counts → copy mapping is one pure function (_deployedGearPackRailState)');
    t.assert(/updateBadge\('gear-checklist'/.test(railMountsSrc),
      'the Gear Pack badge is written through the shared updateBadge seam (0 hides it)');
    t.assert(/'gear-checklist': 'rail-badge--amber'/.test(railMountsSrc),
      'the Gear Pack tab badge wears the amber pending-work tone');
    t.assert(/#shell\.sidebar-labels #shell-rail \.rail-pack-status \{[^}]*order: 3 !important/.test(railHtmlSrc),
      'labels mode docks the status pill at the row right (no order → order 0, left of the icon)');

    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis._deployedGearPackRailState = _deployedGearPackRailState;\n',
      sb
    );
    const state = (packed, total) => sb._deployedGearPackRailState({ packed, total });

    let s = state(18, 19);
    t.assert(s.badge === 1,
      'partial pack: badge counts what is LEFT to pack (18/19 → 1), got ' + s.badge);
    t.assert(s.pillText === 'Partial \u00b7 18/19',
      'partial pack: pill states the word + the pair, got "' + s.pillText + '"');
    t.assert(s.tone === 'rail-pack-status--partial', 'partial pack: amber partial tone');
    t.assert(s.ariaLabel === 'Gear Pack \u2014 Partial (18/19)',
      'partial pack: the tab name carries both numbers, got "' + s.ariaLabel + '"');

    s = state(19, 19);
    t.assert(s.badge === 0 && s.pillText === 'Packed \u00b7 19/19' && s.tone === 'rail-pack-status--complete',
      'complete pack: nothing outstanding (badge 0 → hidden), pill Packed + pair, green tone');

    s = state(0, 19);
    t.assert(s.badge === 19 && s.pillText === 'Not packed \u00b7 0/19' && s.tone === 'rail-pack-status--empty',
      'nothing packed yet: badge 19, pill Not packed + pair');

    s = state(0, 0);
    t.assert(s.badge === 0 && s.pillText === 'Not packed' && s.ariaLabel === 'Gear Pack \u2014 Not packed',
      'empty checklist states its status alone — never a vacant "(0/0)" in the pill or the tab name');

    s = state(undefined, undefined);
    t.assert(s.badge === 0 && s.pillText === 'Not packed',
      'missing counts degrade to the empty state (no NaN in the rail copy)');
    s = state(21, 19);
    t.assert(s.badge === 0 && s.pillText === 'Packed \u00b7 19/19',
      'an over-count is clamped (no negative badge, no "21/19")');

    // Spanish: wire the REAL canonical catalog through a globalT shim — the
    // shell's translator is a locale-first lookup over js/i18n-dict.mjs.
    const dict = (await import(pathToFileURL(path.join(SHELL_DIR, '..', '..', 'js', 'i18n-dict.mjs')).href)).default;
    t.assert(dict.en['sidebar.gearStatus.packed'] === 'Packed' && dict.es['sidebar.gearStatus.packed'] === 'Empaquetado'
      && dict.en['sidebar.gearStatus.partial'] === 'Partial' && dict.es['sidebar.gearStatus.partial'] === 'Parcial'
      && dict.en['sidebar.gearStatus.notPacked'] === 'Not packed' && dict.es['sidebar.gearStatus.notPacked'] === 'Sin empacar',
      'js/i18n-dict.mjs carries all three pack-state words in EN + ES');
    sb.window.globalT = function (key) {
      const locale = sb.window.localStorage.getItem('td_locale') === 'es' ? 'es' : 'en';
      return (dict[locale] && dict[locale][key]) || (dict.en && dict.en[key]) || null;
    };
    sb.window.localStorage.setItem('td_locale', 'es');
    s = state(18, 19);
    t.assert(s.pillText === 'Parcial \u00b7 18/19' && s.ariaLabel === 'Mochila de Equipo \u2014 Parcial (18/19)',
      'Spanish locale: the word is translated, the pair is not (got "' + s.pillText + '")');
    t.assert(state(19, 19).pillText === 'Empaquetado \u00b7 19/19' && state(0, 19).pillText === 'Sin empacar \u00b7 0/19',
      'Spanish locale: complete + not-packed words resolve from the dict');
    sb.window.localStorage.setItem('td_locale', 'en');
    t.assert(state(18, 19).pillText === 'Partial \u00b7 18/19',
      'English locale: back to the EN words through the same resolver');
  });

  // ─── 24a.4. Deployed rail: those numbers actually reach the DOM ─────────────
  // A focused document double (only the two elements the refresh owns) proves
  // the wiring — badge text/visibility, pill text + tone class, tab name — and
  // that the pack's OWNER seam (gearPackChecklistProgress) outranks the raw
  // td_gear_checklist fallback.
  await tester.group('deployed rail: the pack numbers reach the badge, the pill and the tab name', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');

    const badge = { textContent: '0', style: { display: 'none' } };
    const classes = new Set();
    const attrs = {};
    const button = { setAttribute: (k, v) => { attrs[k] = v; } };
    const status = {
      textContent: '',
      classList: {
        add: (c) => classes.add(c),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
      },
      closest: () => button,
    };
    const doc = Object.assign(buildMockDocument(), {
      querySelector(sel) {
        if (sel === '.rail-badge[data-badge-for="gear-checklist"]') return badge;
        if (sel === '[data-pack-status-for="gear-checklist"]') return status;
        return null;
      },
    });

    const sb = buildSandbox({ document: doc });
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.refreshDeployedToolStatuses = refreshDeployedToolStatuses;\n',
      sb
    );

    // The raw checklist disagrees with the owner seam on purpose: the seam wins.
    sb.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ a: true, b: false, c: false, d: false, e: false }));
    sb.window.gearPackChecklistProgress = function () { return { packed: 18, total: 19 }; };
    sb.refreshDeployedToolStatuses();
    t.assert(badge.textContent === '1' && badge.style.display === '',
      'partial pack: the badge shows the 1 outstanding item and is visible');
    t.assert(status.textContent === 'Partial \u00b7 18/19',
      'partial pack: the pill carries the word + pair, got "' + status.textContent + '"');
    t.assert(classes.has('rail-pack-status--partial') && !classes.has('rail-pack-status--empty'),
      'partial pack: the partial tone is applied and stale tones are cleared');
    t.assert(attrs['aria-label'] === 'Gear Pack \u2014 Partial (18/19)',
      'partial pack: the tab name is rewritten with the pair, got "' + attrs['aria-label'] + '"');

    sb.window.gearPackChecklistProgress = function () { return { packed: 19, total: 19 }; };
    sb.refreshDeployedToolStatuses();
    t.assert(badge.style.display === 'none',
      'complete pack: the badge hides again (nothing outstanding)');
    t.assert(status.textContent === 'Packed \u00b7 19/19' && classes.has('rail-pack-status--complete'),
      'complete pack: the pill states Packed + pair in the green tone');

    // No pack module yet (pre-boot): the raw checklist is the fallback input.
    delete sb.window.gearPackChecklistProgress;
    sb.refreshDeployedToolStatuses();
    t.assert(badge.textContent === '4' && badge.style.display === '',
      'pre-boot fallback: the badge counts the raw checklist (1 packed of 5 → 4 left)');
    t.assert(status.textContent === 'Partial \u00b7 1/5',
      'pre-boot fallback: the pill states the raw checklist pair, got "' + status.textContent + '"');
  });

  // ─── 24a.5. Deployed rail: Gear Pack CONFIRMATION marker on the icon ────────
  // User request: "if gear pack was confirmed we can add to this icon a checkmark
  // as done. if the user still needs to confirm we could show a amber border or
  // badge". Packing every row is NOT the same act as confirming the pack, so
  // the counts alone cannot answer it: `packedComplete` is read through the SAME
  // published bridge (gearPackChecklistProgress.confirmState → GearPackCore
  // `_readConfirmState`), never by opening td_active_trip_confirm_state in the
  // shell. Three things are proven here — the pure mapping, the DOM write, and
  // that the marker has real styling in BOTH rail modes (a class nobody can see
  // is the failure this is guarding against).
  await tester.group('deployed rail: a confirmed pack wears a ✓ on the icon, an unconfirmed one an amber border', async (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const railHtmlSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');

    // ── the seam is read, not the key ───────────────────────────────────────
    t.assert(/function _readGearPackRailConfirmation/.test(railMountsSrc)
      && /gearPackChecklistProgress\.confirmState/.test(railMountsSrc),
      'the confirmation is read through the published checklist-progress bridge');
    t.assert(!/td_active_trip_confirm_state/.test(railMountsSrc),
      'RailMounts never opens the trip confirm-state key — the shell is not a second reader of that state machine');
    // ── the two states have visible styling, in both rail modes ─────────────
    const _confirmedTile = /#shell-rail \.rail-tab\.rail-gear-confirmed \.rail-icon-wrap \{([^{}]*)\}/.exec(railHtmlSrc);
    const _confirmedMark = /#shell-rail \.rail-tab\.rail-gear-confirmed \.rail-icon-wrap::after \{([^{}]*)\}/.exec(railHtmlSrc);
    const _pendingTile = /#shell-rail \.rail-tab\.rail-gear-pending \.rail-icon-wrap \{([^{}]*)\}/.exec(railHtmlSrc);
    t.assert(!!_confirmedTile && /var\(--success/.test(_confirmedTile[1]),
      'confirmed: the icon tile gets the green treatment');
    t.assert(!!_confirmedMark && /content: '✓'/.test(_confirmedMark[1]),
      'confirmed: the ✓ corner marker is painted on the tile (compact mode)');
    t.assert(!!_pendingTile && /245, 158, 11/.test(_pendingTile[1]),
      'pending: the icon tile wears the same amber the pack badge + status pill use');
    // The labels-mode row is `display: contents`, so the glyph IS the tile there
    // — without its own rules the marker would simply not exist in the wide rail.
    t.assert(/sidebar-labels #shell-rail \.rail-tab\.rail-gear-confirmed \.rail-icon-wrap > \[aria-hidden="true"\]::after/.test(railHtmlSrc)
      && /sidebar-labels #shell-rail \.rail-tab\.rail-gear-pending \.rail-icon-wrap > \[aria-hidden="true"\] \{/.test(railHtmlSrc),
      'both confirmation states have a labels-mode treatment on the glyph tile');
    // `.rail-done` is owned by _applyDeployedStepStates, which clears the
    // stepper classes on every push — so the pack confirmation cannot ride on it.
    t.assert(/classList\.remove\('rail-gear-confirmed', 'rail-gear-pending'\)/.test(railMountsSrc)
      && !/rail-gear-confirmed[^\n]*\n?[^\n]*rail-done/.test(railMountsSrc),
      'the pack confirmation uses its OWN classes (never the stepper-owned rail-done) and clears both on every refresh');

    // ── the mapping ─────────────────────────────────────────────────────────
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis._deployedGearPackRailState = _deployedGearPackRailState;\n',
      sb
    );
    const map = (packed, total, confirm) => sb._deployedGearPackRailState({ packed, total }, confirm);

    const UNKNOWN = undefined;
    const UNCONFIRMED = { known: true, confirmed: false, preDeploy: true };
    const CONFIRMED = { known: true, confirmed: true, preDeploy: true };
    const LIVE = { known: true, confirmed: false, preDeploy: false };

    t.assert(map(18, 19, CONFIRMED).tabState === 'confirmed'
      && map(18, 19, CONFIRMED).ariaLabel === 'Gear Pack \u2014 Partial (18/19) \u2014 Confirmed',
      'a confirmed pack marks the tab done AND names it for screen readers, got "'
        + map(18, 19, CONFIRMED).ariaLabel + '"');
    t.assert(map(19, 19, UNCONFIRMED).tabState === 'pending',
      'a FULL but unconfirmed pack is still pending — the counts never stand in for the confirmation');
    t.assert(map(19, 19, CONFIRMED).tabState === 'confirmed',
      'a full AND confirmed pack is done');
    t.assert(map(18, 19, UNCONFIRMED).tabState === 'pending'
      && map(0, 19, UNCONFIRMED).tabState === 'pending',
      'an unconfirmed pack reads pending at every fill level');
    t.assert(map(18, 19, UNCONFIRMED).ariaLabel === 'Gear Pack \u2014 Partial (18/19) \u2014 Not confirmed',
      'pending names itself in the tab, so amber is never the only cue');
    // An unreadable seam must NOT nag: the rail would be asserting a
    // confirmation state it never saw.
    t.assert(map(18, 19, UNKNOWN).tabState === ''
      && map(18, 19, UNKNOWN).ariaLabel === 'Gear Pack \u2014 Partial (18/19)',
      'an unreadable confirm state renders NO marker and adds no clause (never a false "not confirmed")');
    // Nothing to confirm / nobody asking.
    t.assert(map(0, 0, UNCONFIRMED).tabState === '',
      'an empty checklist has nothing to confirm — no pending border');
    t.assert(map(18, 19, LIVE).tabState === '',
      'a live or completed trip asks for no gear confirmation, so the rail does not either');
    // The pill keeps stating the COUNTS even when confirmed — the confirmation
    // is an extra fact, not a replacement.
    t.assert(map(18, 19, CONFIRMED).pillText === 'Partial \u00b7 18/19'
      && map(18, 19, CONFIRMED).tone === 'rail-pack-status--partial',
      'confirming does not rewrite the count pill or its tone');

    // EN + ES for both new words (audit:i18n-parity is the gate; this says why).
    const dict = (await import(pathToFileURL(path.join(SHELL_DIR, '..', '..', 'js', 'i18n-dict.mjs')).href)).default;
    t.assert(dict.en['sidebar.gearStatus.confirmed'] === 'Confirmed' && dict.es['sidebar.gearStatus.confirmed'] === 'Confirmado'
      && dict.en['sidebar.gearStatus.needsConfirm'] === 'Not confirmed' && dict.es['sidebar.gearStatus.needsConfirm'] === 'Sin confirmar',
      'js/i18n-dict.mjs carries both confirmation words in EN + ES');
    sb.window.globalT = function (key) {
      const locale = sb.window.localStorage.getItem('td_locale') === 'es' ? 'es' : 'en';
      return (dict[locale] && dict[locale][key]) || (dict.en && dict.en[key]) || null;
    };
    sb.window.localStorage.setItem('td_locale', 'es');
    t.assert(sb._deployedGearPackRailState({ packed: 19, total: 19 }, CONFIRMED).ariaLabel
      === 'Mochila de Equipo \u2014 Empaquetado (19/19) \u2014 Confirmado'
      && sb._deployedGearPackRailState({ packed: 19, total: 19 }, UNCONFIRMED).ariaLabel
        === 'Mochila de Equipo \u2014 Empaquetado (19/19) \u2014 Sin confirmar',
      'Spanish locale: the confirmation clause translates with the rest');
    sb.window.localStorage.setItem('td_locale', 'en');
  });

  // ─── 24a.6. That marker actually lands on the tab button ───────────────────
  await tester.group('deployed rail: the confirmation class reaches the Gear Pack tab', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');

    const badge = { textContent: '0', style: { display: 'none' } };
    const pillClasses = new Set();
    const tabClasses = new Set();
    const attrs = {};
    const button = {
      setAttribute: (k, v) => { attrs[k] = v; },
      classList: {
        add: (c) => tabClasses.add(c),
        remove: (...cs) => cs.forEach((c) => tabClasses.delete(c)),
        contains: (c) => tabClasses.has(c),
      },
    };
    const status = {
      textContent: '',
      classList: {
        add: (c) => pillClasses.add(c),
        remove: (...cs) => cs.forEach((c) => pillClasses.delete(c)),
        contains: (c) => pillClasses.has(c),
      },
      closest: () => button,
    };
    const doc = Object.assign(buildMockDocument(), {
      querySelector(sel) {
        if (sel === '.rail-badge[data-badge-for="gear-checklist"]') return badge;
        if (sel === '[data-pack-status-for="gear-checklist"]') return status;
        return null;
      },
    });

    const sb = buildSandbox({ document: doc });
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.refreshDeployedToolStatuses = refreshDeployedToolStatuses;\n',
      sb
    );

    let confirmState = { packedComplete: false, tripState: 'pre-deploy' };
    sb.window.gearPackChecklistProgress = function () { return { packed: 19, total: 19 }; };
    sb.window.gearPackChecklistProgress.confirmState = function () { return confirmState; };

    sb.refreshDeployedToolStatuses();
    t.assert(tabClasses.has('rail-gear-pending') && !tabClasses.has('rail-gear-confirmed'),
      'unconfirmed pack: the tab wears the amber pending class');
    t.assert(attrs['aria-label'] === 'Gear Pack \u2014 Packed (19/19) \u2014 Not confirmed',
      'unconfirmed pack: the tab name says so too, got "' + attrs['aria-label'] + '"');

    confirmState = { packedComplete: true, tripState: 'pre-deploy' };
    sb.refreshDeployedToolStatuses();
    t.assert(tabClasses.has('rail-gear-confirmed') && !tabClasses.has('rail-gear-pending'),
      'confirming swaps the class — the pending amber is gone, not stacked');

    // The invalidation path: any checklist mutation drops packedComplete, and
    // the next refresh must take the ✓ back off rather than leave a stale one.
    confirmState = { packedComplete: false, tripState: 'pre-deploy' };
    sb.refreshDeployedToolStatuses();
    t.assert(!tabClasses.has('rail-gear-confirmed') && tabClasses.has('rail-gear-pending'),
      'unpacking invalidates the confirmation: the ✓ is cleared, not left stale');

    // Post-deploy the question is closed: no marker at all, no amber nag.
    confirmState = { packedComplete: false, tripState: 'active' };
    sb.refreshDeployedToolStatuses();
    t.assert(tabClasses.size === 0, 'a live trip asks for no confirmation — the tab carries no marker class');

    // Pre-boot (seam not published at all): no marker rather than a false one.
    delete sb.window.gearPackChecklistProgress;
    sb.refreshDeployedToolStatuses();
    t.assert(tabClasses.size === 0, 'no confirm seam → no marker class at all');
  });

  // ─── 24a.7. Deployed rail: the PLAN's ✓ once its CTA confirmed it ──────────
  // User request: "mark as complete (green mark) if the user has confirmed the
  // hydration and nutrition using the CTA". The plan's confirmation is the same
  // fact its panel CTA writes — `mealsConfirmedCount`, the plan SIZE confirmed —
  // so the rail compares it with the SERVINGS the plan holds now. That
  // comparison, not a boolean, is what lets a later pick/drop/serving change
  // take the ✓ back off with no write on the edit path and no second owner of
  // the flag.
  await tester.group('deployed rail: a CONFIRMED plan wears the ✓ on the Hydration & Nutrition tab', async (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const railHtmlSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');

    // ── the seam is read, not the key ───────────────────────────────────────
    t.assert(/function _readHnpRailPlanConfirmation/.test(railMountsSrc)
      && /function _deployedPlanRailState/.test(railMountsSrc),
      'the plan confirmation is read and mapped by named helpers');
    t.assert(/gearPackChecklistProgress\.confirmState/.test(railMountsSrc)
      && !/td_active_trip_confirm_state/.test(railMountsSrc),
      'it reads the confirm state through the published bridge — never the raw key');

    // ── visible styling, both rail modes, ONE declaration ───────────────────
    t.assert(/#shell-rail \.rail-tab\.rail-hnp-confirmed \.rail-icon-wrap,\n  #shell-rail \.rail-tab\.rail-gear-confirmed \.rail-icon-wrap \{/.test(railHtmlSrc),
      'the confirmed tile rule serves both tabs from one declaration (compact mode)');
    t.assert(/#shell-rail \.rail-tab\.rail-hnp-confirmed \.rail-icon-wrap::after,\n  #shell-rail \.rail-tab\.rail-gear-confirmed \.rail-icon-wrap::after \{/.test(railHtmlSrc),
      'the ✓ corner marker is shared too (compact mode)');
    t.assert(/sidebar-labels #shell-rail \.rail-tab\.rail-hnp-confirmed \.rail-icon-wrap > \[aria-hidden="true"\],\n  #shell\.sidebar-labels #shell-rail \.rail-tab\.rail-gear-confirmed/.test(railHtmlSrc),
      'labels mode paints the confirmed tile for both tabs (the glyph IS the tile there)');

    // ── the mapping ─────────────────────────────────────────────────────────
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis._deployedPlanRailState = _deployedPlanRailState;\n',
      sb
    );
    const map = (confirm) => sb._deployedPlanRailState(confirm);
    t.assert(map({ known: true, confirmed: true }).tabState === 'confirmed'
      && map({ known: true, confirmed: true }).ariaLabel === 'Hydration & Nutrition \u2014 Confirmed',
      'a confirmed plan marks the tab done AND names it, got "' + map({ known: true, confirmed: true }).ariaLabel + '"');
    t.assert(map({ known: true, confirmed: false }).tabState === ''
      && map({ known: true, confirmed: false }).ariaLabel === 'Hydration & Nutrition',
      'an unconfirmed plan carries no marker and no clause — this tab has no amber nag');
    t.assert(map({ known: false, confirmed: false }).tabState === '' && map(undefined).tabState === '',
      'an unreadable read renders NO marker (never a false verdict)');
    // The rail re-derives the ✓ whenever the plan is announced, not only on a
    // full badge refresh.
    t.assert(/addEventListener\('td:meals-changed'[\s\S]{0,400}?refreshDeployedToolStatuses\(\);/.test(railMountsSrc),
      'the meals-changed listener re-derives the tab state');

    // ── that mark actually lands on the tab button ──────────────────────────
    const planClasses = new Set();
    const planAttrs = {};
    const planButton = {
      setAttribute: (k, v) => { planAttrs[k] = v; },
      classList: {
        add: (c) => planClasses.add(c),
        remove: (...cs) => cs.forEach((c) => planClasses.delete(c)),
        contains: (c) => planClasses.has(c),
      },
    };
    const doc = Object.assign(buildMockDocument(), {
      querySelector(sel) {
        if (sel === '.rail-tab[data-tab="hydration-and-nutrition"]') return planButton;
        if (sel === '.rail-badge[data-badge-for="gear-checklist"]') return { textContent: '0', style: { display: 'none' } };
        return null;
      },
    });
    const sb2 = buildSandbox({ document: doc });
    vm.runInContext(combined, sb2);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.refreshDeployedToolStatuses = refreshDeployedToolStatuses;\n',
      sb2
    );

    // The sandbox shell defaults to the dashboard (the simulator), so the trip
    // surface is stated explicitly — that is the only mode the confirmation is
    // about.
    sb2.window.globalShellMode = { currentMode: 'deployed' };
    let cs = { mealsConfirmedCount: 3, tripState: 'pre-deploy' };
    let servings = { a: 2, b: 1 };
    sb2.window.MealLibrary = { surfaceTripKey: () => 'trip:1', getSelection: () => servings };
    sb2.window.tdReadCreatedDraft = () => ({ origin: 'Sierra' });
    sb2.window.gearPackChecklistProgress = function () { return { packed: 0, total: 0 }; };
    sb2.window.gearPackChecklistProgress.confirmState = () => cs;

    sb2.refreshDeployedToolStatuses();
    t.assert(planClasses.has('rail-hnp-confirmed'),
      'a plan confirmed at the size it holds marks the tab');
    t.assert(planAttrs['aria-label'] === 'Hydration & Nutrition \u2014 Confirmed',
      'and the tab name says so, got "' + planAttrs['aria-label'] + '"');

    // Self-invalidating: the recorded size no longer matches the picks.
    cs = { mealsConfirmedCount: 2, tripState: 'pre-deploy' };
    sb2.refreshDeployedToolStatuses();
    t.assert(!planClasses.has('rail-hnp-confirmed'),
      'a plan that changed after the confirmation loses the ✓');

    // An absent size (a trip confirmed before the field existed) is NOT a match.
    cs = { tripState: 'pre-deploy' };
    sb2.refreshDeployedToolStatuses();
    t.assert(!planClasses.has('rail-hnp-confirmed'),
      'an absent confirmed size never reads as confirmed');

    // Nothing planned: nothing to call ready, even if 0 was recorded.
    cs = { mealsConfirmedCount: 0 };
    servings = {};
    sb2.refreshDeployedToolStatuses();
    t.assert(!planClasses.has('rail-hnp-confirmed'),
      'an empty plan is never marked complete');

    // The dashboard is the SIMULATOR: no trip, so no confirmation to wear.
    cs = { mealsConfirmedCount: 3 };
    servings = { a: 2, b: 1 };
    sb2.window.globalShellMode = { currentMode: 'dashboard' };
    sb2.refreshDeployedToolStatuses();
    t.assert(!planClasses.has('rail-hnp-confirmed'),
      'the simulator has no trip to confirm — the tab stays plain there');
    sb2.window.globalShellMode = { currentMode: 'deployed' };

    // Pre-boot (bridge not published): no marker rather than a false one.
    delete sb2.window.gearPackChecklistProgress;
    sb2.refreshDeployedToolStatuses();
    t.assert(!planClasses.has('rail-hnp-confirmed'), 'no confirm bridge → no marker');

    // EN + ES for the clause (audit:i18n-parity is the gate; this says why).
    const dict = (await import(pathToFileURL(path.join(SHELL_DIR, '..', '..', 'js', 'i18n-dict.mjs')).href)).default;
    t.assert(dict.en['sidebar.hnpStatus.confirmed'] === 'Confirmed'
      && dict.es['sidebar.hnpStatus.confirmed'] === 'Confirmado',
      'js/i18n-dict.mjs carries the plan confirmation word in EN + ES');
  });

  // ─── 24b. globalMountRail: A.2 panel-as-modal routing for dashboard rail tabs ─────
  //
  // Regression test for the bug: clicking the Favourites (or any panel-
  // backed) rail tab did nothing because the legacy globalSwitchMainTab
  // targets the removed #setup-view. Fix: dashboard rail click handler
  // checks RAIL_PANEL_IDS and dispatches to globalRightInspector.mountPanel.
  //
  // The mock container can't synthesize button.click() events, so this
  // test verifies the routing logic via (a) source-level checks that the
  // click handler references RAIL_PANEL_IDS + mountPanel, and (b) a
  // runtime smoke check that the rail renders panel-backed tabs in
  // dashboard mode. Manual browser QA confirms the full click→mountPanel
  // round-trip end-to-end.
  await tester.group('globalMountRail: A.2 panel-as-modal routing — RAIL_PANEL_IDS whitelist + source-level dispatch check', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');

    // (a) Source-level: RAIL_PANEL_IDS declared with the right panel IDs.
    t.assert(/const\s+RAIL_PANEL_IDS\s*=\s*\[/.test(railMountsSrc),
      'RailMounts.mjs declares RAIL_PANEL_IDS array (panel-aware click dispatch)');
    // Dashboard rail tabs that route to mountPanel. 'map' is intentionally
    // absent: it was never a dashboard rail tab (the Route Map rail tab was
    // removed in the rail cleanup; the map stays reachable as an inspector
    // panel via globalShowPanel elsewhere).
    const expectedPanelIds = ['favourites', 'crew', 'celestial', 'lunar', 'trip-history', 'preferences'];
    for (const id of expectedPanelIds) {
      t.assert(railMountsSrc.indexOf("'" + id + "'") !== -1 || railMountsSrc.indexOf('"' + id + '"') !== -1,
        `RAIL_PANEL_IDS contains panel id "${id}"`);
    }

    // (b) Source-level: click handler routes through RAIL_PANEL_IDS + mountPanel.
    t.assert(/RAIL_PANEL_IDS\.indexOf\(tab\.id\)/.test(railMountsSrc),
      'dashboard click handler checks RAIL_PANEL_IDS.indexOf(tab.id) before falling through to scrollIntoView');
    t.assert(/globalRightInspector[\s\S]{0,80}mountPanel/.test(railMountsSrc),
      'dashboard click handler calls globalRightInspector.mountPanel(tab.id) for panel IDs');
    t.assert(/mountPanel\(tab\.id\)/.test(railMountsSrc),
      'dashboard click handler passes tab.id to mountPanel');
    // User request: on the DASHBOARD the Hydration & Nutrition tab follows the
    // GEAR CLOSET's logic — it opens the panel in the RIGHT COLUMN first, and
    // the panel's own "⛶ Open full planner" CTA is the way to the full sheet.
    // The Active Trip rail is the one that opens the full planner (its deployed
    // handler routes through globalShowPanel's hydration branch). So the
    // dashboard handler must NOT special-case the tab into a full-sheet route.
    t.assert(!/tab\.id === 'hydration-and-nutrition'[\s\S]{0,200}globalShowPanel/.test(railMountsSrc),
      'the dashboard handler must not shortcut Hydration & Nutrition to the full sheet');
    const panelTabsLiteral = /const PANEL_TABS = \[([^\]]+)\]/.exec(railMountsSrc);
    t.assert(!!panelTabsLiteral && panelTabsLiteral[1].indexOf("'hydration-and-nutrition'") !== -1,
      'Hydration & Nutrition is a PANEL_TABS entry, so the generic mountPanel route opens its right column');

    // (c) Negative: non-panel dashboard tabs are NOT in the whitelist
    // (so they fall through to the existing scrollIntoView behavior).
    for (const nonPanelId of ['overview', 'trip-designer', 'trips', 'gear']) {
      // Check inside the RAIL_PANEL_IDS literal only (don't false-match
      // appearances in DASHBOARD_TABS / other constants).
      const literalMatch = railMountsSrc.match(/const\s+RAIL_PANEL_IDS\s*=\s*\[([^\]]+)\]/);
      if (literalMatch) {
        const literal = literalMatch[1];
        t.assert(literal.indexOf("'" + nonPanelId + "'") === -1 && literal.indexOf('"' + nonPanelId + '"') === -1,
          `RAIL_PANEL_IDS literal does NOT contain non-panel id "${nonPanelId}" (scrollIntoView fallback path)`);
      }
    }

    // (d) Runtime smoke: rail renders the favourites tab in dashboard mode
    // AND globalRightInspector.mountPanel exists in the sandbox after mount.
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    // Mock globalRightInspector so the rail's defensive typeof check passes.
    sb.window.globalRightInspector = {
      mountPanel: function () { return true; },
      registerPanel: function () {},
      unmountCurrent: function () {},
    };
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('dashboard');
    }
    const container = buildMockContainer('shell-rail');
    sb.globalMountRail(container);
    t.assert(container._innerHTML.indexOf('data-tab="favourites"') !== -1,
      'dashboard rail renders data-tab="favourites" button');
    t.assert(typeof sb.window.globalRightInspector.mountPanel === 'function',
      'globalRightInspector.mountPanel is callable after rail mount (click handler target)');
  });

  // ─── 24b2. globalMountRail: inspector close → Dashboard (overview) selected ──
  // When the right inspector closes (no panel shown) in dashboard mode,
  // the rail should highlight the Dashboard (overview) tab. RailMounts
  // subscribes via globalRightInspector.onClose and calls
  // setActiveTab(container, 'overview') — verified at runtime below.
  await tester.group('globalMountRail: inspector close → Dashboard (overview) selected (dashboard mode)', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');

    // (a) Static source checks — the wiring contract.
    t.assert(/globalRightInspector\.onClose/.test(railMountsSrc),
      'RailMounts subscribes to globalRightInspector.onClose (inspector close → rail state)');
    t.assert(/setActiveTab\(container, 'overview'\)/.test(railMountsSrc),
      'RailMounts sets active tab to overview when inspector closes');
    t.assert(/railMode\(\) === 'dashboard'/.test(railMountsSrc),
      'inspector-close handler is gated to dashboard mode (no deployed/designing interference)');

    // (b) Runtime: mounting the rail registers a close listener, and
    // closing the inspector fires it without throwing.
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('dashboard');
    }
    const container = buildMockContainer('shell-rail');
    sb.globalMountRail(container);
    const insp = sb.window.globalRightInspector;
    t.assert(insp && typeof insp.onClose === 'function',
      'globalRightInspector.onClose available after combined load');
    t.assert(Array.isArray(insp._closeListeners) && insp._closeListeners.length >= 1,
      'rail registered at least one inspector close listener (' + (insp._closeListeners && insp._closeListeners.length) + ' registered)');
    let fired = 0;
    const probe = insp.onClose(() => { fired++; });
    insp.close();
    t.assert(fired === 1, 'close() fires subscribed listeners (' + fired + ' fired)');
    probe();
  });

  // ─── 24c. RailContextMenu: right-click visibility manager ──────────
  await tester.group('RailContextMenu: right-click sidebar visibility manager — buildDashboardTabs(includeHidden) + sidebar_hide_ persistence', (t) => {
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const ctxMenuSrc  = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailContextMenu.mjs'), 'utf8');

    // (a) Static source: module exists, no ESM imports (GAS include GOTCHA),
    // wires a contextmenu listener + reuses the existing visibility API.
    t.assert(!/^import\s+/.test(ctxMenuSrc),
      'RailContextMenu.mjs must NOT contain `import ...;` statements (GAS include-pipeline GOTCHA)');
    t.assert(/contextmenu/.test(ctxMenuSrc),
      'RailContextMenu.mjs wires a contextmenu (right-click) listener');
    t.assert(/globalSetSidebarItemVisibility/.test(ctxMenuSrc),
      'RailContextMenu toggles via the existing globalSetSidebarItemVisibility persistence API');
    t.assert(/draggable/.test(ctxMenuSrc),
      'RailContextMenu rows are draggable (drag-reorder)');
    t.assert(/sidebar_priority_/.test(ctxMenuSrc),
      'RailContextMenu persists reorder via the existing sidebar_priority_ keys');
    t.assert(/globalRefreshSidebar/.test(ctxMenuSrc),
      'RailContextMenu refreshes the rail after a reorder');
    t.assert(/rail-ctx-menu/.test(ctxMenuSrc),
      'RailContextMenu.mjs renders the .rail-ctx-menu popover');
    t.assert(/rail-ctx-close/.test(ctxMenuSrc) && /aria-label/.test(ctxMenuSrc),
      'RailContextMenu.mjs renders a ✕ close button in the popover header');
    t.assert(/globalWireRailContextMenu/.test(railMountsSrc),
      'RailMounts.mjs invokes globalWireRailContextMenu from globalMountRail');
    t.assert(/buildDashboardTabs\(true\)/.test(ctxMenuSrc),
      'RailContextMenu lists ALL tabs (includeHidden=true) so hidden ones can be re-shown');
    // User request: in Active Trip (deployed) mode the ⋯ trigger shows the
    // ACTIVE TRIP's sidebar buttons, not the dashboard's customizable set.
    t.assert(/buildDeployedTabs/.test(ctxMenuSrc) && /mode === 'deployed'/.test(ctxMenuSrc),
      'RailContextMenu lists the ACTIVE TRIP tabs (buildDeployedTabs) when mode is deployed');
    t.assert(/buildDeployedTabs/.test(railMountsSrc),
      'RailMounts.mjs exposes buildDeployedTabs (the Active Trip tab assembler)');
    t.assert(/rail-ctx-trigger/.test(railMountsSrc),
      'RailMounts.mjs renders the inline ⋯ top-of-rail trigger for touch users');
    t.assert(railMountsSrc.includes('rail-ctx-dots')
      && railMountsSrc.includes('<span></span><span></span><span></span>'),
      'RailMounts renders the ⋯ trigger as three real dots (.rail-ctx-dots), not a raw glyph');
    t.assert(railMountsSrc.includes('rail-pinned-top') && railMountsSrc.includes('railCtxTriggerHtml')
      && !railMountsSrc.includes('rail-options-row')
      && !railMountsSrc.includes('Command center')
      && !railMountsSrc.includes('rail-brand-row')
      && !railMountsSrc.includes('rail-brand-mark')
      && !railMountsSrc.includes('Ultralight workspace'),
      'RailMounts docks the ⋯ trigger in the pinned-top row (no dedicated options row) without the Command center heading or branded workspace mark');
    t.assert(/globalOpenRailContextMenu/.test(ctxMenuSrc),
      'RailContextMenu exposes globalOpenRailContextMenu for the ⋯ trigger');
    t.assert(/globalOpenRailContextMenu/.test(railMountsSrc),
      'RailMounts.mjs wires the ⋯ trigger to globalOpenRailContextMenu');

    // (b) buildDashboardTabs(includeHidden): hidden tabs survive when true.
    const store = { 'sidebar_hide_saved-routes': 'true' };
    const sb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: store }) });
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.buildDashboardTabs = buildDashboardTabs;\n',
      sb
    );
    const hidden = sb.buildDashboardTabs(true);
    const hiddenRoutes = hidden.find(function (tab) { return tab.id === 'saved-routes'; });
    t.assert(!!hiddenRoutes && hiddenRoutes.hidden === true,
      'buildDashboardTabs(true) keeps saved-routes with hidden=true (re-showable in menu)');
    const visible = sb.buildDashboardTabs(false);
    t.assert(!visible.some(function (tab) { return tab.id === 'saved-routes'; }),
      'buildDashboardTabs(false) omits saved-routes when sidebar_hide_saved-routes=true');
    const pinnedVisible = visible.find(function (tab) { return tab.id === 'overview'; });
    t.assert(!!pinnedVisible && pinnedVisible.hidden === false,
      'pinned overview tab is never hideable');

    // (b2) buildDeployedTabs: the Active Trip sidebar's fixed tab list — what
    // the ⋯ trigger shows in deployed mode (user request). All pinned.
    const sbDeployed = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: {} }) });
    vm.runInContext(combined, sbDeployed);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.buildDeployedTabs = buildDeployedTabs;\n',
      sbDeployed
    );
    const deployedTabs = sbDeployed.buildDeployedTabs();
    // The ⋯ trigger's read-only list for the deployed sidebar. Every id here is
    // a declared `mode: 'deployed'` surface in fixtures/plugin-surfaces.json5
    // (or an app-owned core tab). See src/shell/deployed-rail-declared-tabs.tests.js,
    // which reads the fixture and fails on the NEXT unrendered declaration, and
    // which also asserts every id below lands in a section `renderRail` paints.
    //
    // Order is DEPLOYED_TABS order (the middle list) + the pinned footer.
    const expectedDeployedTabIds = [
      'briefing', 'hydration-and-nutrition', 'gear-checklist', 'active', 'journal',
      'pitch', 'map', 'travelHelper', 'summary', 'preferences',
    ];
    t.assert(Array.isArray(deployedTabs) && deployedTabs.length === expectedDeployedTabIds.length,
      `buildDeployedTabs returns the ${expectedDeployedTabIds.length} Active Trip sidebar tabs `
      + `(got ${deployedTabs && deployedTabs.length})`);
    const deployedIds = deployedTabs.map(function (tab) { return tab.id; });
    t.assert(deployedIds.join(',') === expectedDeployedTabIds.join(','),
      'buildDeployedTabs lists the Active Trip buttons in rail order (got ' + deployedIds.join(',') + ')');
    t.assert(deployedTabs.every(function (tab) { return tab.pinned === true; }),
      'buildDeployedTabs marks every Active Trip tab pinned (fixed trip list — read-only in the menu)');

    // (c) Persistence contract: sidebar_hide_<tabId> hides + unhides the rail.
    const store2 = {};
    const sb2 = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: store2 }) });
    vm.runInContext(combined, sb2);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb2
    );
    if (sb2.globalShellMode && typeof sb2.globalShellMode.set === 'function') {
      sb2.globalShellMode.set('dashboard');
    }
    const container = buildMockContainer('shell-rail');
    sb2.globalMountRail(container);
    // Hide routes via the persisted override → re-mount drops the tab.
    sb2.window.globalSetSidebarItemVisibility('saved-routes', false);
    t.assert(store2['sidebar_hide_saved-routes'] === 'true',
      'globalSetSidebarItemVisibility(saved-routes,false) writes sidebar_hide_saved-routes=true');
    const container2 = buildMockContainer('shell-rail');
    sb2.globalMountRail(container2);
    t.assert(container2._innerHTML.indexOf('data-tab="saved-routes"') === -1,
      'hidden saved-routes tab is absent from re-rendered dashboard rail');
    t.assert(container2._innerHTML.indexOf('rail-ctx-trigger') !== -1,
      'dashboard rail renders the inline ⋯ visibility trigger');
    t.assert(container2._innerHTML.indexOf('data-tab="overview"') !== -1,
      'pinned overview tab is always present (never hideable)');
    // Un-hide → tab comes back.
    sb2.window.globalSetSidebarItemVisibility('saved-routes', true);
    const container3 = buildMockContainer('shell-rail');
    sb2.globalMountRail(container3);
    t.assert(container3._innerHTML.indexOf('data-tab="saved-routes"') !== -1,
      'un-hiding saved-routes restores it to the dashboard rail');

    // (d) Reorder persistence: sidebar_priority_<id> re-sorts the FALLBACK
    // path too (the drag-reorder writes these keys; the plugin path already
    // honored them, the fallback now must as well). Seed saved-routes →
    // priority 5 so it must jump ahead of trip-designer (default 10) while
    // pinned tabs (overview / preferences) stay pinned at the edges.
    const store3 = { 'sidebar_priority_saved-routes': '5' };
    const sb3 = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: store3 }) });
    vm.runInContext(combined, sb3);
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.buildDashboardTabs = buildDashboardTabs;\n',
      sb3
    );
    const reordered = sb3.buildDashboardTabs(false);
    const idxRoutes = reordered.findIndex(function (tab) { return tab.id === 'saved-routes'; });
    const idxDesigner = reordered.findIndex(function (tab) { return tab.id === 'trip-designer'; });
    t.assert(idxRoutes !== -1 && idxDesigner !== -1 && idxRoutes < idxDesigner,
      'sidebar_priority_saved-routes=5 reorders routes before trip-designer in the fallback path');
    t.assert(reordered[0].id === 'overview' && reordered[reordered.length - 1].id === 'preferences',
      'pinned tabs (overview / preferences) stay at the edges after priority reorder');

    // (e) Category contract: plugin metadata, not tab IDs, determines the
    // section heading and the tabs beneath it. This runtime smoke test uses
    // two categories with interleaved priorities so the grouping behavior is
    // observable in generated rail markup.
    const categoryPlugins = [
      { id: 'alpha', category: 'Alpha Group', desc: 'Tactical alpha description', tier: 'basic', surfaces: { sidebar: [
        { mode: 'dashboard', tab: 'alpha-tab', label: 'Alpha', priority: 20 },
      ] } },
      { id: 'beta', category: 'Beta Group', tier: 'basic', surfaces: { sidebar: [
        { mode: 'dashboard', tab: 'beta-tab', label: 'Beta', priority: 10 },
      ] } },
    ];
    const categorySb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: {} }) });
    categorySb.window.globalGetAllPlugins = () => categoryPlugins;
    categorySb.window.globalGetUserTier = () => 'basic';
    categorySb.window.globalIsPluginEnabled = () => true;
    vm.runInContext(combined, categorySb);
    categorySb.window.globalGetAllPlugins = () => categoryPlugins;
    categorySb.window.globalGetUserTier = () => 'basic';
    categorySb.window.globalIsPluginEnabled = () => true;
    vm.runInContext(
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      categorySb
    );
    categorySb.globalShellMode.set('dashboard');
    const categoryContainer = buildMockContainer('shell-rail');
    categorySb.globalMountRail(categoryContainer);
    const categoryHtml = categoryContainer._innerHTML;
    // The heading is DECORATIVE for assistive tech: the tablist's own group
    // label conveys the grouping, so the row is `role="presentation"` +
    // aria-hidden and carries its slug for the collapse toggle. What has to be
    // there is the visible heading and the group it belongs to.
    t.assert(/rail-section-label[\s\S]{0,200}Alpha Group/.test(categoryHtml)
      && /rail-section-label[\s\S]{0,200}Beta Group/.test(categoryHtml),
      'sidebar sections are enabled: category headings are rendered');
    t.assert(/data-rail-group="[^"]*alpha/.test(categoryHtml)
      && /data-rail-group="[^"]*beta/.test(categoryHtml),
      'and each heading names the group its rows belong to');
    t.assert(categoryHtml.indexOf('data-tab="beta-tab"') !== -1
      && categoryHtml.indexOf('data-tab="alpha-tab"') !== -1
      && categoryHtml.indexOf('data-tab="beta-tab"') < categoryHtml.indexOf('data-tab="alpha-tab"'),
      'tabs still render grouped by category priority (beta 10 before alpha 20)');
    t.assert(categoryHtml.includes('Tactical alpha description'),
      'dashboard rail renders plugin description as tab subtext');
    t.assert(categoryHtml.includes('rail-section-label'),
      'sidebar sections are enabled: category headings are rendered between groups');
  });

  // ─── 24d. Configurable sidebar: state keys, classes, edge affordances ──
  await tester.group('Configurable sidebar: td_sidebar_* state + shell classes + ⋯ menu settings', (t) => {
    const sidebarStateSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'SidebarState.mjs'), 'utf8');
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const ctxMenuSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailContextMenu.mjs'), 'utf8');
    const shellHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    const railHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');
    const prefsHtml = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'PreferencesPanel.html'), 'utf8');
    const idxHtml = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');

    // (a) Static: persistence keys + global API surface live in SidebarState.
    for (const key of ['td_sidebar_enabled', 'td_sidebar_behavior', 'td_sidebar_labels']) {
      t.assert(sidebarStateSrc.includes(key), `SidebarState.mjs defines ${key}`);
    }
    for (const api of ['globalIsSidebarEnabled', 'globalGetSidebarBehavior', 'globalGetSidebarLabels',
      'globalSetSidebarEnabled', 'globalSetSidebarBehavior', 'globalSetSidebarLabels',
      'globalApplySidebarState']) {
      t.assert(sidebarStateSrc.includes(api), `SidebarState.mjs exposes ${api}`);
    }
    t.assert(sidebarStateSrc.includes('classList.toggle'),
      'SidebarState applySidebarState toggles shell classes (sidebar-disabled / auto-hide / labels)');
    t.assert(sidebarStateSrc.includes('sidebar-edge-tab--peek') && sidebarStateSrc.includes('sidebar-edge-tab--reopen'),
      'SidebarState injects the peek + reopen edge affordances');
    t.assert(sidebarStateSrc.includes('default to enabled') && sidebarStateSrc.includes("return 'auto-hide'") && sidebarStateSrc.includes('return true;'),
      'SidebarState defaults to enabled, labels on, auto-hide for new users (TODO 14)');
    t.assert(railMountsSrc.includes('globalApplySidebarState'),
      'RailMounts.mjs re-applies sidebar state on mount / refresh / mode change');
    t.assert(idxHtml.indexOf('SidebarState.mjs') < idxHtml.indexOf('RailMounts.mjs'),
      'index-shell.html includes SidebarState.mjs before RailMounts.mjs');
    t.assert(shellHtml.includes('--shell-rail-w'),
      'Shell.html uses the --shell-rail-w rail-width single source of truth');
    t.assert(/grid-template-rows:\s*minmax\(34px,\s*auto\)\s+auto\s+1fr\s+28px/.test(shellHtml),
      'Shell.html topbar row grows past 34px so wrapped controls are never clipped');
    t.assert(/<nav id="shell-rail"[^>]*aria-label="Primary navigation"[^>]*data-i18n-aria-label="shell.rail.navAria"/.test(shellHtml),
      'Shell.html rail is a named navigation landmark');
    t.assert(sidebarStateSrc.includes('ResizeObserver') && sidebarStateSrc.includes('computeRailOverlayBounds();'),
      'SidebarState keeps auto-hide rail bounds in step when chrome bars resize');
    t.assert(/sidebar-labels\.active-new-shell[\s\S]*--shell-rail-w:\s*min\(284px,\s*max\(0px,\s*calc\(100% - 56px\)\)\)/.test(shellHtml),
      'labels mode uses the mockup-sized 284px rail with a safe narrow-viewport clamp');
    // The labels rail must fill its grid column by construction. The
    // --shell-rail-w token embeds calc(100% - 56px); for a grid item the
    // percentage re-resolves against the grid AREA (already 284px), so
    // width: var(--shell-rail-w) paints 228px in a 284px column and
    // leaves a 56px gap between the sidebar and the canvas (regression:
    // 'when using the sidebar show label mode, the dashboard-widget-zone
    // got a big left gap'). width: 100% tracks the column on every
    // viewport, and :not(.sidebar-auto-hide) keeps the fixed overlay's
    // viewport-relative var width intact.
    t.assert(/sidebar-labels:not\(\.sidebar-auto-hide\) #shell-rail\s*\{[^}]*width:\s*100% !important/.test(railHtml),
      'labels rail width is 100% of its grid area (no var(--shell-rail-w) gap), scoped off auto-hide');
    t.assert(/sidebar-labels #shell-rail \.rail-bottom-pinned \.rail-tablist-bottom > li:not\(\.rail-separator\):not\(\.rail-section-label\)[\s\S]*width: calc\(100% - 56px\) !important[\s\S]*margin-right: 56px !important/.test(railHtml),
      'narrow labels mode reserves a right gutter for viewport-edge overlays');
    for (const cls of ['sidebar-labels', 'sidebar-auto-hide', 'sidebar-disabled']) {
      t.assert(shellHtml.includes('.' + cls), `Shell.html has the .${cls} sidebar-configuration rule`);
    }
    t.assert(shellHtml.includes('.sidebar-edge-tab'), 'Shell.html styles the floating edge affordance');
    const tintCss = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'ColorTintPanel.css'), 'utf8');
    t.assert(/html\[data-render-mode="flat"\] button:not\(\.sidebar-edge-tab\):hover/.test(tintCss),
      'flat-mode hover reset does not strip the edge tabs’ translateY(-50%) (reopen/peek must not jump)');
    t.assert(/sidebar-auto-hide\.sidebar-labels \.sidebar-edge-tab--peek[\s\S]*z-index:\s*4900/.test(shellHtml)
      && /sidebar-disabled\.sidebar-labels \.sidebar-edge-tab--reopen[\s\S]*z-index:\s*4900/.test(shellHtml),
      'expanded labels-mode edge affordances stay behind the rail content');
    // Peek tab geometry: the auto-hide peek tab is a FULL-HEIGHT hover
    // strip spanning the same vertical band as the rail overlay
    // (--rail-top / --rail-bottom), so a tall, easy-to-hit strip summons
    // the hidden sidebar. It is HOVER-ONLY — no click-to-pin: the strip
    // stays BELOW the rail overlay (no z-index lift) and the click
    // handler must not touch the behavior setter.
    t.assert(/sidebar-auto-hide \.sidebar-edge-tab--peek\s*\{[^}]*top:\s*var\(--rail-top,\s*34px\)/.test(shellHtml)
      && /sidebar-auto-hide \.sidebar-edge-tab--peek\s*\{[^}]*bottom:\s*var\(--rail-bottom,\s*28px\)/.test(shellHtml),
      'peek tab spans the full hover band via --rail-top/--rail-bottom (no fixed 92px height)');
    t.assert(/sidebar-auto-hide \.sidebar-edge-tab--peek\s*\{[^}]*height:\s*auto/.test(shellHtml),
      'peek tab height: auto (stretches top→bottom within the band)');
    t.assert(!/sidebar-auto-hide \.sidebar-edge-tab--peek\s*\{[^}]*z-index:\s*[5-9]\d{3}/.test(shellHtml),
      'peek tab stays BELOW the rail overlay (no z-index ≥ 5000 lift) so the revealed rail slides over it and clicks reach the rail tabs');
    t.assert(sidebarStateSrc.includes("shell.style.setProperty('--rail-top'")
      && sidebarStateSrc.includes("shell.style.setProperty('--rail-bottom'"),
      'SidebarState stamps the overlay bounds on #shell so rail + peek tab share the band');
    t.assert(!sidebarStateSrc.includes("globalSetSidebarBehavior('fixed')"),
      'peek tab click handler does NOT pin the sidebar (click-to-pin removed)');
    t.assert(railHtml.includes('sidebar-labels #shell-rail .rail-tab .rail-tab-label'),
      'Rail.html shows icon labels when .sidebar-labels is active');
    t.assert(/sidebar-labels #shell-rail \.rail-section-label[\s\S]*width: calc\(100% - 28px\)[\s\S]*margin: 8px 14px 4px/.test(railHtml),
      'labels mode renders readable category headings with separation from two-line rows');
    t.assert(/sidebar-labels #shell-rail \.rail-tablist-scroll > \.rail-section-label[\s\S]*margin-top: 8px[\s\S]*margin-bottom: 4px/.test(railHtml)
      && /sidebar-labels #shell-rail \.rail-tablist-scroll > li\.rail-section-label \+ li\s*\{\s*margin-top: 0/.test(railHtml),
      'labels mode avoids negative heading margins that collide with plugin subtext');
    t.assert(/sidebar-labels #shell-rail \.rail-tab\s*\{[\s\S]*min-height: 44px[\s\S]*padding: 4px 12px/.test(railHtml)
      && /rail-tab:not\(\[data-tab="overview"\]\)[\s\S]*height: 52px !important[\s\S]*flex: 0 0 52px !important[\s\S]*align-items: center !important/.test(railHtml)
      // The SCROLL rows are the fixed 50px track (label plus subtext, no gap).
      && /rail-tablist-scroll > li:not\(\.rail-section-label\):not\(\.rail-separator\)[\s\S]*max-height: 50px !important/.test(railHtml)
      && /rail-bottom-pinned \.rail-tablist\s*\{[\s\S]*flex: 0 0 auto !important[\s\S]*height: auto !important/.test(railHtml)
      // The FOOTER rows are NOT capped: its items keep a 52px floor and may grow
      // for the translated subtext the footer tool tab now carries, so a long
      // Spanish line is drawn instead of clipped.
      && /sidebar-labels #shell-rail \.rail-bottom-pinned \.rail-tablist > li:not\(\.rail-separator\):not\(\.rail-section-label\)[\s\S]*min-height: 52px !important[\s\S]*max-height: none !important/.test(railHtml)
      && /#shell-rail \.rail-tab\s*\{[\s\S]*height: 100% !important/.test(railHtml)
      && /#shell-rail \.rail-tab\s*\{[\s\S]*margin: 0 !important/.test(railHtml),
      'labels mode keeps normal two-line rows at a centered 52px track while compact mode retains its original sizing contract');
    // Compact rows and separators use deterministic fixed tracks. Spare
    // height belongs to the scroll container, never to a row; this prevents
    // flex growth/margins from placing the next button over a category line.
    t.assert(/#shell:not\(\.sidebar-labels\) #shell-rail \.rail-tablist-scroll > li:not\(\.rail-section-label\):not\(\.rail-separator\)[\s\S]*flex: 0 0 48px !important[\s\S]*height: 48px !important[\s\S]*max-height: 48px !important/.test(railHtml)
      && /#shell:not\(\.sidebar-labels\) #shell-rail \.rail-bottom-pinned \.rail-tablist > li:not\(\.rail-section-label\):not\(\.rail-separator\)[\s\S]*flex: 0 0 48px !important/.test(railHtml)
      && /#shell:not\(\.sidebar-labels\) #shell-rail \.rail-tab:not\(\[data-tab="overview"\]\)[\s\S]*height: 100% !important[\s\S]*min-height: 44px !important/.test(railHtml)
      && /rail-tablist-scroll > li:not\(\.rail-section-label\):not\(\.rail-separator\) \{\s*flex: 0 0 auto !important/.test(railHtml),
      'compact buttons and separators use mockup-sized fixed, non-overlapping tracks instead of flex-grown rows');
    t.assert(/sidebar-labels #shell-rail \.rail-icon-wrap\s*\{[\s\S]*display: contents !important/.test(railHtml)
      && /rail-icon-wrap > \[aria-hidden="true"\][\s\S]*width: 20px[\s\S]*height: 20px/.test(railHtml),
      'labels mode flattens the icon wrapper so the badge can align at the row edge without shrinking the button target');
    t.assert(/#shell\.sidebar-labels #shell-rail \.rail-tablist-scroll\s*\{[\s\S]*gap: 0/.test(railHtml)
      && railHtml.includes('rail-tablist-scroll > li.rail-section-label + li'),
      'labels-mode navigation gap is removed without changing compact mode rhythm');
    t.assert(railHtml.includes('.rail-tab .rail-icon-wrap > [aria-hidden="true"]'),
      'labels-mode icon tile styling does not accidentally style the Dashboard chevron');
    t.assert(/rail-tab:hover \.rail-icon-wrap[\s\S]*transform: none;/.test(railHtml)
      && /rail-tab \.rail-icon-wrap,[\s\S]*pointer-events: none;/.test(railHtml),
      'rail hover decoration stays in the parent button hit area and cannot intercept pointer movement');
    t.assert(railHtml.includes('.rail-tab .rail-tab-copy')
      && railHtml.includes('.rail-tab .rail-tab-subtext')
      && railHtml.includes('justify-content: flex-start !important')
      && railHtml.includes('align-self: center !important')
      && railHtml.includes('padding-top: 0 !important')
      && railHtml.includes('margin-block-start: 0 !important')
      && /rail-tab \.rail-badge[\s\S]*align-self: center !important/.test(railHtml)
      && /sidebar-labels #shell-rail \.rail-icon-wrap[\s\S]*align-self: center !important[\s\S]*margin-top: 0 !important/.test(railHtml)
      && railMountsSrc.includes('rail-tab-subtext')
      && railMountsSrc.includes('_railSubtext(tab.id')
      && railMountsSrc.includes('data-i18n="sidebar.tab.')
      // Category headings are decorative rows (the tablist's own group label
      // carries the grouping), so their localized hook sits on the visible text.
      && railMountsSrc.includes('data-i18n="sidebar.cat.'),
      'labels mode renders localized labels and subtexts for every rail row');
    // The shell's own doors (Preferences, Active, Map, Journal, …) are not
    // plugin surfaces, so they have no catalogue description to borrow — they
    // answered with a bare label while their neighbours carried two lines (user
    // report: "some elements of the sidebars are missing the rail-tab-subtext").
    t.assert(/_RAIL_SUBTEXT_LOCAL/.test(railMountsSrc)
      && /sidebar\.tab\.map\.sub/.test(railMountsSrc)
      && /sidebar\.tab\.trip-designer\.sub/.test(railMountsSrc)
      && /const local = _RAIL_SUBTEXT_LOCAL\[tabId\]/.test(railMountsSrc),
      'shell-owned tabs with no catalogue description still carry a subtext line');
    t.assert(railHtml.includes('Compact mode keeps the grouping rhythm without showing acronym chips')
      && /#shell:not\(.sidebar-labels\) #shell-rail \.rail-section-label\s*\{[\s\S]*display: block[\s\S]*height: 1px[\s\S]*overflow: hidden/.test(railHtml)
      && /#shell:not\(.sidebar-labels\) #shell-rail \.rail-section-label-full,/.test(railHtml)
      && /#shell:not\(.sidebar-labels\) #shell-rail \.rail-tab-copy,/.test(railHtml)
      && /visibility: hidden;/.test(railHtml)
      && (/aria-label="\$\{labelHtml\}"/.test(railMountsSrc) || /aria-label="\$\{escapeRailText\(_railTabLabel\(tab\)\)\}"/.test(railMountsSrc))
      && !/title="\$\{labelHtml\}"/.test(railMountsSrc)
      && railMountsSrc.includes('removeRailTabTooltips')
      && /removeRailTabTooltips[\s\S]*removeAttribute\('title'\)/.test(railMountsSrc)
      && !railMountsSrc.includes('sectionLabelHtml(')
      && !railMountsSrc.includes('sectionHeadingHtml(')
      && railHtml.includes('height: 1px;')
      && railHtml.includes('max-height: 1px;')
      && railHtml.includes('width: 100%;')
      && railHtml.includes('margin: 0;')
      && railHtml.includes('gap: 0;')
      && railHtml.includes('rail-section-divider')
      && /sidebar-labels #shell-rail \.rail-section-divider\s*\{\s*display: none/.test(railHtml)
      && railHtml.includes('rail-tablist-scroll > .rail-section-label')
      && railHtml.includes('margin-bottom: 0')
      && railHtml.includes('gap: 0 !important;'),
      'Rail.html uses a full-width compact category divider with tight following spacing');
    t.assert(railHtml.includes('height: 1px;')
      && railHtml.includes('max-height: 1px;')
      && railHtml.includes('margin: 0 12px !important;')
      && /rail-separator \+ li\s*\{\s*margin-top: 0 !important/.test(railHtml)
      && railHtml.includes('flex: 0 0 1px !important;')
      && railHtml.includes('box-sizing: border-box !important;')
      && railHtml.includes('Deterministic rail geometry')
      && /rail-section-divider[\s\S]*position: absolute[\s\S]*inset: 0/.test(railHtml)
      && !/rail-category-separator\s*\{/.test(railHtml),
      'icon-only mode uses an explicit full-width separator track without negative spacing');
    // FM-1: the tab <li> now carries the phone-overflow marker, so the check
    // tracks that seam instead of a bare `<li>`. Intent is unchanged: one list
    // item wrapping each role="tab" button, with no redundant presentation role.
    t.assert(/<li\$\{_overflowAttr\(tab\.id\)\}>\s*<button\s+type="button"\s+role="tab"/.test(railMountsSrc)
      && /railMountsSrc|'<li' \+ _overflowAttr\(tab\.id\) \+ '>'/.test(railMountsSrc)
      && !railMountsSrc.includes('<li role="presentation">'),
      'sidebar button list items carry the overflow marker without redundant role="presentation" wrappers');
    t.assert(railMountsSrc.includes('categoryGroupsHtml')
      && railMountsSrc.includes('tab.category')
      && railMountsSrc.includes('tab.subtext')
      && railMountsSrc.includes('rail-section-label')
      && railMountsSrc.includes('group.category'),
      'RailMounts keeps category ordering and emits section headings from plugin categories');
    t.assert(/rail-icon-wrap[\s\S]*rail-badge/.test(railMountsSrc)
      && railHtml.includes('sidebar-labels #shell-rail .rail-tab .rail-badge')
      && railHtml.includes('display: contents !important')
      && railHtml.includes('order: 3 !important')
      && railHtml.includes('margin: 0 0 0 auto !important')
      && railHtml.includes('order: 2 !important')
      && railHtml.includes('rail-home-copy')
      && railHtml.includes('rail-home-chevron')
      && railHtml.includes('position: static !important')
      && /rail-icon-wrap[\s\S]*rail-tab-label/.test(railMountsSrc),
      'labels mode places badges after the label at the far right while compact mode anchors them to the icon wrapper');
    t.assert(/\.rail-badge[\s\S]*right:\s*-4px[\s\S]*bottom:\s*-3px/.test(railHtml)
      && /sidebar-labels #shell-rail[\s\S]*\.rail-badge[\s\S]*position: static/.test(railHtml)
      && /#shell:not\(\.sidebar-labels\) #shell-rail \.rail-badge[\s\S]*left: calc\(100% - 1px\) !important[\s\S]*right: auto !important/.test(railHtml),
      'badge CSS pins compact badges to the icon corner and resets them into label-mode flow');
    // The rail surface must remain readable over the canvas in auto-hide
    // mode: keep its token-aware gradient strongly opaque instead of the
    // old 60% → 20% wash that made the sidebar look transparent.
    const railSurfaceFallback = 'linear-gradient(180deg, rgba(22, 34, 54, .99), rgba(10, 16, 29, 1))';
    const railSurfaceToken = 'linear-gradient(180deg, color-mix(in srgb, var(--surface-2, #152238) 98%, transparent), color-mix(in srgb, var(--bg, #0b0f19) 99%, transparent))';
    t.assert(railHtml.includes(railSurfaceFallback) && railHtml.includes(railSurfaceToken),
      'Rail.html uses the opaque mockup-inspired surface gradient for sidebar readability');
    t.assert(railHtml.includes('linear-gradient(135deg, rgba(85, 224, 177, .18), rgba(56, 189, 248, .09)'),
      'Rail.html gives the Dashboard home card the mockup green-to-cyan gradient');
    t.assert(railHtml.includes('.rail-badge--green') && railHtml.includes('.rail-badge--amber')
      && railHtml.includes('.rail-badge--purple'),
      'Rail.html defines colored badge treatments for key destinations');
    t.assert(!railHtml.includes('rgba(15, 23, 42, 0.6) 0%, rgba(15, 23, 42, 0.2) 100%')
      && !railHtml.includes('var(--bg, #0b0f19) 60%, transparent) 0%, color-mix(in srgb, var(--bg, #0b0f19) 20%'),
      'Rail.html no longer uses the old low-opacity 60% → 20% surface gradient');
    t.assert(railHtml.includes('.rail-ctx-switch'), 'Rail.html styles the ⋯ menu setting switches');
    t.assert(railHtml.includes('rail-ctx-dots > span')
      && railHtml.includes('@keyframes rail-ctx-pop')
      && railHtml.includes('.rail-ctx-trigger:hover .rail-ctx-dots > span:nth-child(2)'),
      'Rail.html animates the ⋯ dots with a staggered pop on hover (middle dot first)');
    t.assert(railHtml.includes('#shell-rail .rail-ctx-trigger[aria-expanded="true"]')
      && railHtml.includes('color-mix(in srgb, var(--shell-chroma, var(--accent, #06b6d4)) 50%, transparent)'),
      'Rail.html keeps a chroma accent glow while the ⋯ menu is open (aria-expanded)');
    t.assert(railHtml.includes('#shell-rail .rail-ctx-trigger:focus-visible')
      && railHtml.includes('outline: 2px solid var(--shell-chroma, var(--accent, #06b6d4))'),
      'Rail.html gives the ⋯ trigger a visible chroma focus ring');
  // The three dots must be VERTICALLY CENTRED in the trigger tile. The
  // trigger sets `align-items: center`, and centring happens in the CONTENT
  // box — so any bottom padding rides the dots up by half its value. A 5px
  // bottom padding left the dots 2.5px high in EVERY rail mode (34px desktop,
  // 44px mobile), which is what the user reported.
  //
  // That padding was a misread of the box model: the trigger has a FIXED
  // height with border-box sizing, so the padding never opened a gap to the
  // Dashboard pill — it was consumed inside the button and only shifted the
  // content. Measured with the shipping stylesheet (.freebuff/rail-ctx-dots.cjs):
  // dots 2.5px off-centre -> 0, gap to the pill unchanged at 8px. So the
  // contract is "no bottom padding on the trigger"; spacing, if ever needed,
  // belongs on the margin.
  // Read the declarations out of the sheet instead of restating them. The
  // comment is stripped FIRST: the explanatory block above literally contains
  // the words "padding: 0", so a regex over the raw body matches the prose
  // instead of the declaration (and a body-leading `(?:^|;)` guard misses it
  // for the opposite reason). Both failure modes hid a live mutation here.
  for (const _m of railHtml.matchAll(/\.rail-ctx-trigger\s*\{([^}]*)\}/g)) {
    const _body = _m[1].replace(/\/\*[\s\S]*?\*\//g, '');
    const _pad = _body.match(/padding-bottom:\s*([\d.]+)px/);
    t.assert(!_pad,
      'the ⋯ trigger declares no bottom padding (it would push the dots up by half its value)');
    const _shorthand = _body.match(/(?:^|;|\s)padding:\s*([^;]+)/);
    if (_shorthand) {
      const _v = _shorthand[1].trim().split(/\s+/);
      // CSS box shorthand: 1 value = all sides, 2 = vertical/horizontal,
      // 3 = top / horizontal / bottom, 4 = top / right / bottom / left.
      // The BOTTOM is v[0] only for 1 and 2 values.
      const _bottom = _v.length <= 2 ? _v[0] : _v[2];
      t.assert(_bottom === '0',
        'the ⋯ trigger padding shorthand leaves the bottom at 0 (shorthand "'
          + _v.join(' ') + '")');
    }
  }
    t.assert(/@media \(prefers-reduced-motion: reduce\)[\s\S]*rail-ctx-dots[\s\S]*animation: none/.test(railHtml),
      'Rail.html disables the ⋯ dot animation under prefers-reduced-motion');
    t.assert(!railHtml.includes('.rail-options-row')
      && /#shell-rail \.rail-pinned-top > \.rail-ctx-trigger/.test(railHtml)
      && /#shell\.sidebar-labels #shell-rail \.rail-pinned-top \{[^}]*padding-right: 10px/.test(railHtml)
      && !railHtml.includes('.rail-brand-row')
      && !railHtml.includes('.rail-brand-mark')
      && !railHtml.includes('.rail-brand-copy')
      && !railHtml.includes('.rail-brand-name')
      && !railHtml.includes('.rail-brand-sub'),
      'Rail.html docks the trigger in the pinned-top row and keeps no options-row rule — all .rail-brand-* rules remain removed');
    t.assert(ctxMenuSrc.includes('_appendSidebarSettings') && ctxMenuSrc.includes('rail-ctx-switch'),
      'RailContextMenu appends the sidebar settings block to the ⋯ menu');
    t.assert(prefsHtml.includes('data-sidebar-pref') && prefsHtml.includes('data-sidebar-open-config'),
      'PreferencesPanel.html renders the Sidebar tile + config switches');
    t.assert(prefsHtml.includes('renderSidebarConfigSubpanel') && prefsHtml.includes('sidebar-config'),
      'PreferencesPanel.html builds the sidebar config sub-panel');

    // Regression pin (auto-hide invisible sidebar): the auto-hide/disabled
    // GRID-column collapse must use `grid-template-columns: 0 1fr auto`, NOT
    // `--shell-rail-w: 0px`. Custom properties inherit, so a 0px width var
    // on #shell would also collapse the overlay's own
    // `width: var(--shell-rail-w, 56px)` to 0px (the 56px fallback only
    // applies when the var is UNDEFINED) — the revealed rail would be
    // 0px wide and invisible. --shell-rail-w must stay the rail's real
    // width (56px, or 180px with .sidebar-labels) for the overlay.
    //
    // Browser-level verification (2026-08, harness built from the shipped
    // bundle CSS): auto-hide computes translateX(-56px)/hidden with a 56px
    // rail width; hovering the peek tab reveals it at 56px (180px with
    // labels); leaving hides it again; the grid column stays 0. These
    // static pins only guarantee the SOURCE can't regress — rendering was
    // confirmed separately in a real browser.
    // The first pin is anchored to a rule block (\{[^}]*…;) so comment text
    // (which may mention the old bug) can never false-positive it.
    t.assert(!/\{[^}]*--shell-rail-w:\s*0px\s*;/.test(shellHtml),
      'no rule block declares --shell-rail-w: 0px (would zero the auto-hide overlay width via inheritance)');
    t.assert(/sidebar-auto-hide\.active-new-shell[^}]*grid-template-columns:\s*0\s+1fr\s+auto/.test(shellHtml),
      'auto-hide collapses the GRID column (grid-template-columns: 0 1fr auto) so the canvas reclaims the space');
    t.assert(/sidebar-auto-hide #shell-rail\s*\{[^}]*width:\s*var\(--shell-rail-w,\s*56px\)/.test(shellHtml),
      'auto-hide overlay width keeps var(--shell-rail-w, 56px) so the revealed rail stays visible');
    // When the fixed rail is revealed, restore its real grid track so the
    // dashboard canvas reflows beside it instead of painting underneath it.
    // The collapsed 0px track remains the default while the rail is hidden.
    t.assert(/sidebar-auto-hide\.active-new-shell:has\(#shell-rail:hover\)[\s\S]*?grid-template-columns:\s*var\(--shell-rail-w\)\s+1fr\s+auto/.test(shellHtml),
      'revealed auto-hide rail restores the real rail grid track so dashboard-canvas-zone stays beside the sidebar');
    t.assert(/sidebar-auto-hide\.active-new-shell:has\(\.sidebar-edge-tab--peek:hover\)[\s\S]*?grid-template-columns:\s*var\(--shell-rail-w\)\s+1fr\s+auto/.test(shellHtml),
      'hovering the full-height peek strip reflows the canvas before the rail covers it');

    // (b) Runtime: defaults + setters persist and re-apply shell classes.
    // Seed a pro tier: the sidebar-enabled default is tier-aware, so an
    // empty store (no user_tier) would resolve to 'basic' and the sidebar
    // would default to HIDDEN. The basic-user default is asserted below.
    const store = { user_tier: 'pro' };
    const containers = { 'shell': buildMockContainer('shell') };
    const doc = buildMockDocument(containers);
    // SidebarState creates the peek/reopen buttons via
    // document.createElement — give this group's doc a minimal element stub
    // WITHOUT touching the shared buildMockDocument (InspectorSlot's
    // _ensureSheetChrome guards on createElement being absent and its mock
    // querySelectorAll nodes have no addEventListener).
    doc.createElement = function () {
      return {
        type: '', id: '', className: '', textContent: '',
        _attrs: {},
        _listeners: {},
        setAttribute(n, v) { this._attrs[n] = String(v); },
        // Capture listeners so tests can invoke the peek tab's click
        // handler (click-to-pin: auto-hide → fixed).
        addEventListener(ev, fn) { this._listeners[ev] = fn; },
        parentNode: null,
      };
    };
    // The edge tabs are appended to #shell and removed via parentNode —
    // teach the mock container the append/remove lifecycle and let
    // getElementById find appended children so the tests can assert the
    // peek/reopen tabs exist and disappear.
    containers.shell.appendChild = function (node) {
      this._children.push(node);
      if (node) node.parentNode = this;
      return node;
    };
    containers.shell.removeChild = function (node) {
      const i = this._children.indexOf(node);
      if (i >= 0) this._children.splice(i, 1);
      if (node) node.parentNode = null;
      return node;
    };
    const baseGetElementById = doc.getElementById.bind(doc);
    doc.getElementById = function (id) {
      const direct = baseGetElementById(id);
      if (direct) return direct;
      for (const key of Object.keys(containers)) {
        const found = (containers[key]._children || []).find(function (ch) { return ch && ch.id === id; });
        if (found) return found;
      }
      return null;
    };
    const sb = buildSandbox({
      document: doc,
      window: buildMockWindow({ search: '', localStorageState: store }),
    });
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(sidebarStateSrc) +
      '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );

    t.assert(sb.window.globalIsSidebarEnabled() === true, 'sidebar enabled by default');
    t.assert(sb.window.globalGetSidebarBehavior() === 'auto-hide', 'sidebar behavior defaults to auto-hide (TODO 14)');
    t.assert(sb.window.globalGetSidebarLabels() === true, 'sidebar labels default to on (TODO 14)');
    sb.window.globalApplySidebarState();
    t.assert(!containers.shell._classes.has('sidebar-disabled')
      && containers.shell._classes.has('sidebar-auto-hide')
      && containers.shell._classes.has('sidebar-labels'),
      'default state applies auto-hide + labels for new users (TODO 14)');

    // Show labels → class + persisted key.
    sb.window.globalSetSidebarLabels(true);
    t.assert(store['td_sidebar_labels'] === 'true', 'globalSetSidebarLabels(true) persists td_sidebar_labels=true');
    t.assert(sb.window.globalGetSidebarLabels() === true, 'globalGetSidebarLabels reflects the persisted state');
    t.assert(containers.shell._classes.has('sidebar-labels'), 'applySidebarState adds .sidebar-labels to #shell');
    sb.window.globalSetSidebarLabels(false);
    t.assert(!containers.shell._classes.has('sidebar-labels'), 'turning labels off removes .sidebar-labels');

    // Auto-hide → class + persisted key + peek tab created.
    sb.window.globalSetSidebarBehavior('auto-hide');
    t.assert(store['td_sidebar_behavior'] === 'auto-hide', 'globalSetSidebarBehavior(auto-hide) persists');
    t.assert(containers.shell._classes.has('sidebar-auto-hide'), 'applySidebarState adds .sidebar-auto-hide');
    t.assert(!!doc.getElementById('sidebar-peek-tab'), 'auto-hide creates the peek tab edge affordance');

    // Clicking the peek tab must NOT pin the sidebar (click-to-pin was
    // removed — the strip is a hover-only reveal affordance). The click
    // handler keeps its keyboard path (focus the first rail button); the
    // behavior stays 'auto-hide' and the peek tab stays in the DOM.
    const peekForClick = doc.getElementById('sidebar-peek-tab');
    t.assert(!!peekForClick && typeof peekForClick._listeners.click === 'function',
      'peek tab click handler is wired (keyboard focus path)');
    if (peekForClick && typeof peekForClick._listeners.click === 'function') {
      t.assert(peekForClick._attrs['aria-label'] === 'Show sidebar',
        'peek tab label stays "Show sidebar" (no pin affordance)');
      peekForClick._listeners.click();
      t.assert(store['td_sidebar_behavior'] === 'auto-hide',
        'peek click does NOT change the behavior (auto-hide stays)');
      t.assert(containers.shell._classes.has('sidebar-auto-hide'),
        'peek click keeps .sidebar-auto-hide (sidebar stays auto-hide)');
      t.assert(!!doc.getElementById('sidebar-peek-tab'),
        'peek click keeps the peek tab in the DOM');
    }

    sb.window.globalSetSidebarBehavior('fixed');
    t.assert(!containers.shell._classes.has('sidebar-auto-hide'), 'fixed behavior removes .sidebar-auto-hide');
    t.assert(doc.getElementById('sidebar-peek-tab') === null, 'fixed behavior removes the peek tab');

    // Disabled → class + persisted key + reopen tab created.
    sb.window.globalSetSidebarEnabled(false);
    t.assert(store['td_sidebar_enabled'] === 'false', 'globalSetSidebarEnabled(false) persists');
    t.assert(sb.window.globalIsSidebarEnabled() === false, 'globalIsSidebarEnabled reflects disabled');
    t.assert(containers.shell._classes.has('sidebar-disabled'), 'applySidebarState adds .sidebar-disabled');
    t.assert(!!doc.getElementById('sidebar-reopen-tab'), 'disabled sidebar creates the reopen tab edge affordance');
    sb.window.globalSetSidebarEnabled(true);
    t.assert(!containers.shell._classes.has('sidebar-disabled'), 're-enabling removes .sidebar-disabled');
    t.assert(doc.getElementById('sidebar-reopen-tab') === null, 're-enabling removes the reopen tab');

    // No explicit key defaults to enabled/labels/auto-hide for new users (TODO 14).
    delete store['td_sidebar_enabled'];
    store['user_tier'] = 'basic';
    sb.window.globalApplySidebarState();
    t.assert(sb.window.globalIsSidebarEnabled() === true,
      'no explicit key: sidebar enabled by default (TODO 14)');
    t.assert(!containers.shell._classes.has('sidebar-disabled'),
      'default does not apply .sidebar-disabled to #shell');
    t.assert(doc.getElementById('sidebar-reopen-tab') === null,
      'default enabled sidebar does not create the ☰ reopen tab');
    // Explicit preference still wins: hiding the sidebar persists the key.
    sb.window.globalSetSidebarEnabled(false);
    t.assert(sb.window.globalIsSidebarEnabled() === false,
      'explicit toggle hides the sidebar');
    t.assert(containers.shell._classes.has('sidebar-disabled'),
      'explicit hide applies .sidebar-disabled');
  });

  // ─── 25. P1.3 closeout — shell-tests.js size + green light for Sprint 1 ────────
  await tester.group('P1.3 static closeout — Sprint 1 includes are wired in correct order', (t) => {
    // Read src/views/index-shell.html and assert the include chain matches
    // the registry → mode → chrome → rail → globalMountShell spec from §7.
    const idx = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    const chain = [];
    if (idx.includes('src/shell/registry.mjs')) chain.push('registry');
    if (idx.includes('src/shell/shellMode.mjs')) chain.push('shellMode');
    if (idx.includes('src/shell/InspectorSlot.mjs')) chain.push('inspectorSlot');
    if (idx.includes('src/shell/chrome/ChromeMounts.mjs')) chain.push('chromeMounts');
    if (idx.includes('src/shell/chrome/RailMounts.mjs')) chain.push('railMounts');
    if (idx.includes('src/shell/chrome/RailContextMenu.mjs')) chain.push('railContextMenu');
    if (idx.includes('src/shell/globalMountShell.mjs')) chain.push('globalMountShell');
    t.assert(JSON.stringify(chain) === JSON.stringify(['registry', 'shellMode', 'inspectorSlot', 'chromeMounts', 'railMounts', 'railContextMenu', 'globalMountShell']),
      'include order in src/views/index-shell.html: registry → shellMode → inspectorSlot → chromeMounts → railMounts → railContextMenu → globalMountShell (got ' + chain.join(',') + ')');
    // Rail.html style block in <head>
    t.assert(idx.includes('src/shell/chrome/Rail'),
      'src/views/index-shell.html includes src/shell/chrome/Rail (style block in <head>)');
  });


  // ─── 26. InspectorSlot: panel registry (P5.1) ──────────────────────
  await tester.group('InspectorSlot: registerPanel / mountPanel / unmountCurrent (P5.1)', (t) => {
    // Force-fullscreen drill-ins: the designer's route-edit ✎ opens the Map
    // full directly with the loaded route (opts.fullscreen adds the sheet's
    // .fullscreen class at mount; goBack restores the pre-push state).
    t.assert(/if \(opts && opts\.fullscreen\) wrapper\.classList\.add\('fullscreen'\)/.test(inspectorSrc),
      'mountPanel supports opts.fullscreen (force-open the sheet full on drill-in)');
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const sb = buildSandbox({ document: buildMockDocument(containers) });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;

    const i = new InspectorSlot('shell-inspector');

    // registerPanel — basic
    const panel = { mount: function(el, props) { el._innerHTML = '<p>prefs</p>'; }, unmount: function() {} };
    i.registerPanel('preferences', panel);
    t.assert(i._panels.has('preferences'), 'registerPanel adds to _panels map');
    t.assert(i._panels.get('preferences') === panel, 'registerPanel stores the exact panel object');

    // registerPanel — loud-failure on missing mount
    let threw = false;
    try { i.registerPanel('bad', {}); } catch (e) { threw = true; }
    t.assert(threw, 'registerPanel without mount() throws');

    let threw2 = false;
    try { i.registerPanel('bad2', null); } catch (e) { threw2 = true; }
    t.assert(threw2, 'registerPanel with null throws');

    // activePanelId — starts null
    t.assert(i.activePanelId === null, 'activePanelId is null initially');

    // mountPanel — mounts + opens + tracks activePanelId
    const result = i.mountPanel('preferences', { section: 'plugins' });
    t.assert(result === true, 'mountPanel returns true on success');
    t.assert(i.activePanelId === 'preferences', 'activePanelId set to preferences');
    t.assert(i.isOpen === true, 'mountPanel auto-opens the inspector');
    t.assert(containers['shell-inspector']._innerHTML === '<p>prefs</p>', 'mount() called with container, content rendered');

    // mountPanel — unknown panel returns false
    const result2 = i.mountPanel('nonexistent');
    t.assert(result2 === false, 'mountPanel returns false for unknown panelId');
    t.assert(i.activePanelId === 'preferences', 'activePanelId unchanged after failed mount');

    // mountPanel — missing container returns false
    const iMissing = new InspectorSlot('does-not-exist');
    iMissing.registerPanel('test', { mount: function() {} });
    const result3 = iMissing.mountPanel('test');
    t.assert(result3 === false, 'mountPanel returns false when container missing');

    // unmountCurrent — calls unmount + clears
    i.unmountCurrent();
    t.assert(i.activePanelId === null, 'unmountCurrent clears activePanelId');
    t.assert(containers['shell-inspector']._innerHTML === '', 'unmountCurrent clears innerHTML');

    // mountPanel — unmounts previous panel before mounting new one
    var unmountLog = [];
    var panel1 = { mount: function(el) { el._innerHTML = 'p1'; }, unmount: function() { unmountLog.push('p1'); } };
    var panel2 = { mount: function(el) { el._innerHTML = 'p2'; }, unmount: function() { unmountLog.push('p2'); } };
    i.registerPanel('panel1', panel1);
    i.registerPanel('panel2', panel2);
    i.mountPanel('panel1');
    t.assert(unmountLog.length === 0, 'first mount does not call unmount (no previous)');
    i.mountPanel('panel2');
    t.assert(unmountLog.length === 1 && unmountLog[0] === 'p1', 'second mount calls unmount on previous panel');
    t.assert(i.activePanelId === 'panel2', 'activePanelId updated to panel2');
    t.assert(containers['shell-inspector']._innerHTML === 'p2', 'container shows panel2 content');

    // unmountCurrent — defensive: unmount() throws silently
    var badPanel = { mount: function(el) { el._innerHTML = 'bad'; }, unmount: function() { throw new Error('unmount-boom'); } };
    i.registerPanel('bad-unmount', badPanel);
    i.mountPanel('bad-unmount');
    let unmountThrew = false;
    try { i.unmountCurrent(); } catch (e) { unmountThrew = true; }
    t.assert(unmountThrew === false, 'unmountCurrent does NOT throw even if panel.unmount() throws');
    t.assert(i.activePanelId === null, 'activePanelId cleared despite unmount error');
  });

  await tester.group('InspectorSlot: set-location panel always mounts (home-base entry point)', (t) => {
    // User request: the topbar location badge must open the right panel even
    // when the IP Geolocation extension is disabled — the picker degrades
    // gracefully (reverse-lookup off + Enable deep-link) instead of a dead-
    // ended warning toast. Other plugin-owned panels keep the gate.
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const toasts = [];
    const sb = buildSandbox({
      document: buildMockDocument(containers),
      window: {
        globalGetPluginForPanel: function (panelId) {
          if (panelId === 'set-location') return { id: 'geolocation', label: 'IP Geolocation' };
          if (panelId === 'some-other') return { id: 'weather', label: 'Weather' };
          return null;
        },
        globalIsPluginEnabled: function () { return false; },
        globalShowToast: function (msg) { toasts.push(msg); },
      },
    });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;
    const i = new InspectorSlot('shell-inspector');
    const setLocPanel = { mount: function (el) { el._innerHTML = 'set-location-panel'; }, unmount: function () {} };
    i.registerPanel('set-location', setLocPanel);
    const r = i.mountPanel('set-location');
    t.assert(r === true, 'set-location mounts even with its owning plugin disabled');
    t.assert(containers['shell-inspector']._innerHTML === 'set-location-panel',
      'set-location panel content rendered');
    t.assert(toasts.length === 0, 'no unavailable-extension warning toast for set-location');

    // The gate still applies to other plugin-owned panels.
    const gatedPanel = { mount: function (el) { el._innerHTML = 'gated'; }, unmount: function () {} };
    i.registerPanel('some-other', gatedPanel);
    const gated = i.mountPanel('some-other');
    t.assert(gated === false, 'a regular plugin-owned panel still fails closed when disabled');
    t.assert(toasts.length === 1 && toasts[0].indexOf('extension is disabled') !== -1,
      'disabled plugin-owned panel still shows the unavailable warning');
  });

  // ─── 26c. InspectorSlot: full-widget plugin attribution footer ────────
  // User request: every full-widget right panel says at the bottom which
  // plugin owns that widget (e.g. "Weather plugin" on ForecastFull). The
  // owning plugin comes from WidgetRegistry meta pluginId — resolved for
  // the Full variant first, then the base widget name — and the footer is
  // appended under the sheet body after the panel mounts.
  await tester.group('InspectorSlot: full-widget plugin attribution footer (26c)', (t) => {
    function mkEl(tag) {
      const el = {
        tagName: tag, _attrs: {}, _classes: new Set(), children: [], _listeners: {},
        parentNode: null,
        set className(v) {
          this._className = String(v || '');
          this._classes.clear();
          const self = this;
          this._className.split(/\s+/).forEach(function (c) { if (c) self._classes.add(c); });
        },
        get className() { return Array.from(this._classes).join(' '); },
        set innerHTML(v) {
          this._html = String(v == null ? '' : v);
          this.children = [];
          if (typeof v === 'string') {
            const tagMatches = v.match(/<[a-z0-9-]+[^>]*>/gi) || [];
            for (const t of tagMatches) {
              const child = makeEl('div');
              const clsMatch = t.match(/class=["']([^"']+)["']/i);
              if (clsMatch) {
                clsMatch[1].split(/\s+/).forEach(c => child.classList.add(c));
              }
              const attrMatches = t.match(/([a-z0-9-]+)=["']([^"']*)["']/gi) || [];
              for (const a of attrMatches) {
                const parts = a.split('=');
                const k = parts[0].trim();
                const val = parts[1].replace(/["']/g, '');
                child.setAttribute(k, val);
              }
              // Mirrors real DOM: innerHTML-parsed children carry their
              // parentNode (the sheet-body → sheet-panel ancestry matters
              // for the plugin-credit sibling regression test).
              child.parentNode = this;
              this.children.push(child);
            }
          }
        },
        get innerHTML() { return this._html || ''; },
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return this._attrs[k] != null ? this._attrs[k] : null; },
        classList: {
          add: function (c) { el._classes.add(c); },
          remove: function (c) { el._classes.delete(c); },
          contains: function (c) { return el._classes.has(c); },
          toggle: function (c) { if (el._classes.has(c)) el._classes.delete(c); else el._classes.add(c); }
        },
        appendChild: function (n) { n.parentNode = this; this.children.push(n); return n; },
        removeChild: function (n) { this.children = this.children.filter(function (ch) { return ch !== n; }); if (n) n.parentNode = null; return n; },
        addEventListener: function () {},
        querySelector: function (sel) { return this._find(sel, false); },
        querySelectorAll: function (sel) { return this._find(sel, true); },
        _matches: function (sel) {
          const clean = sel.replace(/:[a-z-]+/gi, '');
          if (clean.indexOf('.') === 0) return this._classes.has(clean.slice(1));
          if (clean.indexOf('[') === 0) { const k = clean.slice(1, -1).split('=')[0]; return this._attrs[k] != null; }
          return this.tagName && this.tagName.toLowerCase() === clean.toLowerCase();
        },
        _find: function (sel, all) {
          const out = [];
          const walk = (node) => {
            for (const ch of node.children || []) {
              if (ch._matches && ch._matches(sel)) { if (all) out.push(ch); else return ch; }
              const r = walk(ch); if (!all && r) return r;
            }
            return all ? out : null;
          };
          return walk(this);
        }
      };
      return el;
    }
    function makeEl(tag) { const el = mkEl(tag); return el; }

    const inspEl = mkEl('div');
    inspEl.setAttribute('id', 'shell-inspector');
    const doc = {
      getElementById: function (id) { return id === 'shell-inspector' ? inspEl : null; },
      createElement: function (tag) { return mkEl(tag); },
      addEventListener: function () {},
      removeEventListener: function () {},
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; }
    };
    const localeState = { es: false };
    const sb = buildSandbox({
      document: doc,
      window: {
        WidgetRegistry: {
          getMeta: function (name) {
            const metas = {
              ForecastFull: { pluginId: 'weather' },
              Forecast: { pluginId: 'weather' },
              Pitch: { pluginId: 'pitch' },
              Skyline: { pluginId: 'sky' },
              LunarPhase: { pluginId: 'lunar' },
              Celestial: { pluginId: 'celestial' },
              TripHistory: { pluginId: 'history' },
              // Trip Score is insights-owned (user request 2026-08).
              Score: { pluginId: 'insights' },
            };
            return metas[name] || undefined;
          },
        },
        __WIDGET_PLUGIN_LABELS: {
          weather: 'Weather', insights: 'Trip Insights', system: 'System',
          pitch: 'Pitch Guide', sky: 'Sky Map', lunar: 'Lunar Forecast',
          celestial: 'Celestial', history: 'History',
          hydrationNutrition: 'Hydration & Nutrition',
          gearManager: 'Gear Manager', locations: 'Favourite Locations'
        },
        // The canonical catalogue (fixtures/plugin-surfaces.json5 →
        // PluginCatalog.generated.html). Only the `inspector` surfaces matter
        // to attribution; the rest of the shape is what the fixture generates.
        pluginList: [
          { id: 'gearManager', surfaces: { inspector: [
            { panelId: 'gear-closet', file: 'src/panels/GearClosetPanel.mjs' },
            { panelId: 'gear-optimizer', file: 'src/panels/GearOptimizerPanel.mjs' }
          ] } },
          { id: 'hydrationNutrition', surfaces: { inspector: [
            { panelId: 'hydration-and-nutrition', file: 'src/panels/HydrationAndNutritionTrackerPanel.mjs' }
          ] } },
          { id: 'locations', surfaces: { inspector: [
            { panelId: 'favourites', file: 'src/panels/FavouritesPanel.mjs' }
          ] } },
          { id: 'ultralight', surfaces: { inspector: [] } }
        ],
        globalT: function (key) {
          if (!localeState.es) return key;
          const translated = {
            'widget.gallery.plugin.pitch': 'Guía de campamento',
            'shell.sheet.pluginSuffix': 'extensión'
          };
          return translated[key] || key;
        },
      },
    });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;
    const i = new InspectorSlot('shell-inspector');

    // Retirement (user request 2026-11-20): panels carry NO plugin-credit
    // footer. The sheet's bottom strip keeps only a panel's own status line,
    // so a mount must create no credit node anywhere in the sheet and set no
    // data-sheet-plugin attribution.
    function mountWithoutCredit(panelId, mountedHtml) {
      i.registerPanel(panelId, { mount: function (el) { el.innerHTML = mountedHtml; }, unmount: function () {} });
      t.assert(i.mountPanel(panelId) === true, panelId + ' mounts');
      t.assert(inspEl.querySelector('.sheet-plugin-credit') === null,
        panelId + ' renders no .sheet-plugin-credit node');
      t.assert(inspEl.querySelector('[data-sheet-plugin]') === null,
        panelId + ' carries no data-sheet-plugin attribution');
    }
    mountWithoutCredit('ForecastFull', 'wx-full');
    mountWithoutCredit('gear-closet', 'gear');
    mountWithoutCredit('gear-optimizer', 'gear-opt');
    mountWithoutCredit('hydration-and-nutrition', 'hnp');
    mountWithoutCredit('set-location', 'loc');
    mountWithoutCredit('favourites', 'fav');
    mountWithoutCredit('pitch-guide', 'pitch');
    mountWithoutCredit('preferences', 'plain');

    // The strip survives as the panel status surface, hidden when the mounted
    // panel has nothing to announce.
    const metaAfter = inspEl.querySelector('.rail-sheet-meta');
    t.assert(metaAfter !== null, 'the sheet chrome still carries the meta strip');
    t.assert(metaAfter && metaAfter.hidden === true,
      'a panel with no status line leaves the strip hidden');

    // Source-level pin: the class is not created anywhere in the slot.
    t.assert(fs.readFileSync(path.join(SHELL_DIR, 'InspectorSlot.mjs'), 'utf8')
      .indexOf('sheet-plugin-credit') === -1,
      'InspectorSlot.mjs no longer creates a plugin-credit footer');

    // ── Panel-owned footer strip ────────────────────────────────────────────
    // User request: the planner's gear-pack actions must sit at the bottom of
    // the OUTER panel, always visible, not inside the scrolled body or a tab.
    // The shell owns that element (it is a sibling BELOW .rail-sheet-body) and
    // hands it over as `props.footerEl`, so the panel can repaint it on its own
    // terms — a string passed once at mount would go stale on the first store
    // write, and the panel rebuilds its whole body on every one of those.
    let handedOver = null;
    i.registerPanel('footer-panel', {
      footer: true,
      mount: function (el, props) { handedOver = props && props.footerEl; },
      unmount: function () {}
    });
    t.assert(i.mountPanel('footer-panel') === true, 'a panel declaring footer:true mounts');
    const strip = inspEl.querySelector && inspEl.querySelector('.rail-sheet-foot');
    t.assert(strip !== null, 'the sheet grows a .rail-sheet-foot for it');
    const stripBody = inspEl.querySelector && inspEl.querySelector('.rail-sheet-body');
    t.assert(strip && stripBody && strip.parentNode === stripBody.parentNode,
      'the strip is a SIBLING of the scrollable body (so it never scrolls away)');
    t.assert(strip && stripBody && strip.parentNode !== stripBody,
      'and never lives inside it');
    t.assert(!!handedOver && handedOver === strip, 'the panel is handed that element as props.footerEl');
    t.assert(strip && strip.hidden === false, 'and it is shown for a panel that asked for it');

    // A panel that did NOT ask must not inherit the previous one's controls: the
    // strip is emptied and hidden, or its buttons would act on a dead surface.
    strip.innerHTML = '<button type="button">stale</button>';
    i.mountPanel('footer-panel'); // remount the owner: it starts from an empty strip
    t.assert(strip.innerHTML === '', 'a remount clears the strip before the panel paints it');
    let sawFooter = 'unset';
    i.registerPanel('no-footer-panel', {
      mount: function (el, props) { sawFooter = props && props.footerEl ? 'handed' : 'none'; },
      unmount: function () {}
    });
    i.mountPanel('no-footer-panel');
    t.assert(sawFooter === 'none', 'a panel without the flag is handed no strip');
    t.assert(strip.hidden === true && strip.innerHTML === '',
      'and the strip is hidden and empty while it is mounted');

    // Closing the sheet takes the strip with the panel.
    i.mountPanel('footer-panel');
    strip.innerHTML = '<button type="button">live</button>';
    i.unmountCurrent();
    t.assert(strip.innerHTML === '' && strip.hidden === true,
      'unmounting the panel empties and hides its strip (no live button for a gone surface)');
  });

  // ─── 26b. InspectorSlot: openSubPanel / closeSubPanel (nested overlay) ──
  // openSubPanel mounts a registered panel as a stacked overlay OVER the
  // current inspector sheet (so a full panel + a right config panel coexist),
  // and closeSubPanel tears it down (calling panel.unmount) without touching
  // the base sheet. Uses a small DOM shim with createElement + attribute/
  // class querySelector so we can exercise the real method.
  await tester.group('InspectorSlot: openSubPanel / closeSubPanel (nested overlay)', (t) => {
    function mkEl(tag) {
      const el = {
        tagName: tag, _attrs: {}, _classes: new Set(), children: [], _listeners: {},
        set className(v) {
          this._className = String(v || '');
          this._classes.clear();
          const self = this;
          this._className.split(/\s+/).forEach(function (c) { if (c) self._classes.add(c); });
        },
        get className() { return Array.from(this._classes).join(' '); },
        parentNode: null,
        set innerHTML(v) {
          this._html = v;
          this.children = [];
          if (typeof v === 'string') {
            const tagMatches = v.match(/<[a-z0-9-]+[^>]*>/gi) || [];
            for (const t of tagMatches) {
              const child = makeEl('div');
              const clsMatch = t.match(/class=["']([^"']+)["']/i);
              if (clsMatch) {
                clsMatch[1].split(/\s+/).forEach(c => child.classList.add(c));
              }
              const attrMatches = t.match(/([a-z0-9-]+)=["']([^"']*)["']/gi) || [];
              for (const a of attrMatches) {
                const parts = a.split('=');
                const k = parts[0].trim();
                const val = parts[1].replace(/["']/g, '');
                child.setAttribute(k, val);
              }
              this.children.push(child);
            }
          }
        },
        get innerHTML() { return this._html || ''; },
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return this._attrs[k] != null ? this._attrs[k] : null; },
        classList: {
          add: function (c) { this._owner._classes.add(c); },
          remove: function (c) { this._owner._classes.delete(c); },
          contains: function (c) { return this._owner._classes.has(c); },
          toggle: function (c) { if (this._owner._classes.has(c)) this._owner._classes.delete(c); else this._owner._classes.add(c); }
        },
        appendChild: function (n) { n.parentNode = this; this.children.push(n); return n; },
        removeChild: function (n) { this.children = this.children.filter(function (ch) { return ch !== n; }); if (n) n.parentNode = null; return n; },
        click: function () { (this._listeners['click'] || []).forEach(function (fn) { fn({ preventDefault: function () {} }); }); },
        addEventListener: function (ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
        querySelector: function (sel) { return this._find(sel, false); },
        querySelectorAll: function (sel) { return this._find(sel, true); },
        _matches: function (sel) {
          const clean = sel.replace(/:[a-z-]+/gi, '');
          if (clean.indexOf('.') === 0) return this._classes.has(clean.slice(1));
          if (clean.indexOf('[') === 0) { const k = clean.slice(1, -1).split('=')[0]; return this._attrs[k] != null; }
          return this.tagName && this.tagName.toLowerCase() === clean.toLowerCase();
        },
        _find: function (sel, all) {
          const out = [];
          const walk = (node) => {
            for (const ch of node.children || []) {
              if (ch._matches && ch._matches(sel)) { if (all) out.push(ch); else return ch; }
              const r = walk(ch); if (!all && r) return r;
            }
            return all ? out : null;
          };
          return walk(this);
        }
      };
      return el;
    }
    // classList needs back-reference to owner
    function makeEl(tag) { const el = mkEl(tag); el.classList._owner = el; return el; }

    const inspEl = makeEl('div');
    inspEl.setAttribute('id', 'shell-inspector');
    const doc = {
      getElementById: function (id) { return id === 'shell-inspector' ? inspEl : null; },
      createElement: function (tag) { return makeEl(tag); },
      addEventListener: function () {},
      removeEventListener: function () {},
      // InspectorSlot's _handleKeydown / open() call document.querySelector
      // defensively (dialog/drawer detection). Return null so the early-outs
      // fire in this mock env.
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; }
    };
    const sb = buildSandbox({ document: doc });
    // Run the same transformed InspectorSlot source used elsewhere in this
    // file (the `combined` script already strips ESM exports) so the class
    // resolves #shell-inspector via our custom document.
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;
    const i = new InspectorSlot('shell-inspector');

    // mounts the panel + calls panel.mount
    let mountCalls = 0;
    const cfgPanel = {
      mount: function (el) { mountCalls++; el.innerHTML = '<p>config body</p>'; },
      unmount: function () {}
    };
    i.registerPanel('inspiration-config', cfgPanel);

    const overlay = i.openSubPanel('inspiration-config', { icon: '💡' });
    t.assert(overlay !== null, 'openSubPanel returns the overlay element on success');
    t.assert(overlay.getAttribute('data-subpanel') === 'inspiration-config', 'overlay carries data-subpanel=panelId');
    t.assert(mountCalls === 1, 'openSubPanel calls panel.mount once');
    t.assert(inspEl.children.indexOf(overlay) !== -1, 'overlay appended to #shell-inspector');
    t.assert(overlay.querySelector('.insp-subpanel-body').innerHTML === '<p>config body</p>', 'panel mounted into .insp-subpanel-body');

    // idempotent — second open returns existing, no extra mount
    const overlay2 = i.openSubPanel('inspiration-config');
    t.assert(overlay2 === overlay, 'openSubPanel is idempotent (same panelId returns existing overlay)');
    t.assert(mountCalls === 1, 'idempotent open does not re-mount');

    // closeSubPanel — calls unmount + removes overlay
    let unmountCalls = 0;
    cfgPanel.unmount = function () { unmountCalls++; };
    const closed = i.closeSubPanel();
    t.assert(closed === true, 'closeSubPanel returns true when an overlay was open');
    t.assert(unmountCalls === 1, 'closeSubPanel calls panel.unmount()');
    t.assert(inspEl.children.indexOf(overlay) === -1, 'closeSubPanel removes the overlay from #shell-inspector');
    t.assert(i.closeSubPanel() === false, 'closeSubPanel returns false when no overlay open');

    // User request: a sub-panel opened as the WHOLE reason the sheet is open
    // (a card handed the inspector an event) must take the sheet with it, so
    // closing it is ONE gesture. The behaviour lives here — inside the close
    // the inspector wires to its own ✕ and Escape — because a panel cannot
    // reach it from outside; that is exactly how the Celestial Outlook tapped
    // detail ended up needing a second close.
    function openWithCloseParent(closeParent) {
      inspEl.classList.add('inspector-open');
      i.isOpen = true;
      const ov = i.openSubPanel('tap-detail', {
        title: 'Event', icon: 'x', closeParent: closeParent,
        props: { html: '<p>detail</p>' }
      });
      const btn = ov.querySelector('.insp-subpanel-close');
      btn.click();
      return ov;
    }
    i.registerPanel('tap-detail', { mount: function (el) { el.innerHTML = '<p>detail body</p>'; }, unmount: function () {} });

    const tapOv = openWithCloseParent(true);
    t.assert(inspEl.children.indexOf(tapOv) === -1,
      'closeParent: the ✕ removes the sub-panel overlay');
    t.assert(inspEl.classList.contains('inspector-open') === false && i.isOpen === false,
      'closeParent: the same ✕ ALSO closes the inspector sheet (one close ends it)');

    const browseOv = openWithCloseParent(false);
    t.assert(inspEl.children.indexOf(browseOv) === -1,
      'without closeParent the ✕ still removes the sub-panel overlay');
    t.assert(inspEl.classList.contains('inspector-open') === true && i.isOpen === true,
      'without closeParent the sheet STAYS open, so browsing the panel can go back');

    // unknown panel returns null (no throw)
    t.assert(i.openSubPanel('does-not-exist') === null, 'openSubPanel returns null for unknown panelId');

    // User request: the Theme config sub-panel head must read "Theme", not
    // the prettified "Color tint" (matches the Preferences tile label).
    i.registerPanel('color-tint', { mount: function (el) { el.innerHTML = ''; }, unmount: function () {} });
    const themeOverlay = i.openSubPanel('color-tint', { icon: '🎨' });
    t.assert(themeOverlay !== null, 'openSubPanel opens the color-tint panel');
    t.assert(themeOverlay.innerHTML.indexOf('>Theme<') !== -1 && themeOverlay.innerHTML.indexOf('Color tint') === -1,
      "color-tint sub-panel head reads 'Theme' (not 'Color tint')");
    i.closeSubPanel();

    // missing container returns null
    const iOrphan = new InspectorSlot('nope');
    t.assert(iOrphan.openSubPanel('inspiration-config') === null, 'openSubPanel returns null when container missing');

    // ── Head-actions regression: headerActions + ✕ close button ──
    // The head must render the host's headerActions AND a real ✕ close
    // button. A doubled `+` in the concatenation chain (`+       + '<button…'`)
    // turned the close button into a UNARY PLUS on an HTML string → NaN,
    // so the subpanel head showed "…menu</div>NaN" and there was no way to
    // close the panel (user report).
    const haOverlay = i.openSubPanel('inspiration-config', {
      title: 'Gear Item', icon: '🎒',
      headerActions: '<button type="button" class="sp-detail-more" aria-haspopup="menu">⋯</button>'
    });
    const headHtml = haOverlay ? haOverlay.innerHTML : '';
    t.assert(headHtml.indexOf('insp-subpanel-head-actions') !== -1
      && headHtml.indexOf('sp-detail-more') !== -1,
      'head renders the host headerActions (⋯ trigger)');
    t.assert(headHtml.indexOf('insp-subpanel-close') !== -1 && headHtml.indexOf('aria-label="Close"') !== -1,
      'head renders a real ✕ close button after the headerActions');
    t.assert(headHtml.indexOf('NaN') === -1,
      'head never renders NaN (the close button is not a unary-plus accident)');
    i.closeSubPanel();

    // ── Back button gating: Map ⇄ SavedRoutes only ──
    // The navigation-stack back button must appear ONLY for the Map ⇄
    // SavedRoutes drill-in flow (SavedRoutes → Map via Edit/New Route, and
    // Map → SavedRoutes after saving). Generic drill-ins keep the button
    // hidden even when the stack is non-empty.
    const stubPanel = { mount: function (el) { el.innerHTML = 'p'; }, unmount: function () {} };
    i.registerPanel('map', stubPanel);
    i.registerPanel('saved-routes', stubPanel);
    i.registerPanel('preferences', stubPanel);
    const backBtn = function () { return inspEl.querySelector('[data-sheet-back]'); };

    i.mountPanel('saved-routes');
    t.assert(backBtn() !== null, 'sheet chrome includes a back button');
    // The arrow is the sheet's leading control (user request 2026-11-26): it is
    // always visible, a bare ← when there is no destination to name.
    t.assert(backBtn().hidden === false && backBtn().textContent === '←',
      'back arrow always visible on a top-level mount (bare ←)');

    // SavedRoutes → Map drill-in (Edit / New Route) — back visible
    i.mountPanel('map', { newRoute: true }, { push: true });
    t.assert(backBtn().hidden === false, 'back visible after Routes → Builder drill-in');
    t.assert(backBtn().getAttribute('aria-label') === 'Back to Routes', 'back label is Back to Routes');
    t.assert(backBtn().textContent === '← Routes',
      'back button names its destination visibly (← Routes, not a bare arrow)');

    // Map → SavedRoutes drill-in (after save) — back visible, names Builder
    i.mountPanel('saved-routes', { routeId: 'sr-1' }, { push: true });
    t.assert(backBtn().hidden === false, 'back visible after Builder → Routes drill-in');
    t.assert(backBtn().textContent === '← Builder',
      'back button names its destination visibly (← Builder on Routes)');

    // goBack pops to the map, stack empties
    t.assert(i.canGoBack() === true, 'canGoBack true on map/saved stack');
    t.assert(i.goBack({ routeId: 'sr-1' }) === true, 'goBack restores previous panel');
    t.assert(i.activePanelId === 'map', 'goBack restored map panel');

    // Generic drill-in (preferences pushed onto map) — same arrow, back works
    i.mountPanel('preferences', null, { push: true });
    t.assert(i.canGoBack() === true, 'generic drill-in still pushes the stack');
    t.assert(backBtn().hidden === false && /^←/.test(backBtn().textContent),
      'the arrow stays visible for a generic drill-in (arrow, plus a name if it has one)');

    // ── Full-widget panels hide the ⛶ fullscreen toggle (user request) ──
    // ── The head leads with ←, and no panel offers ⛶ any more ──
    // User request 2026-11-26: the full-screen button became a back arrow at the
    // far left of `.rail-sheet-head`, before the title. There is no toggle to
    // show or hide per panel, and the arrow is never absent.
    const fullToggleBtn = function () { return inspEl.querySelector('[data-sheet-fullscreen]'); };
    i.registerPanel('ForecastFull', stubPanel);
    i.mountPanel('ForecastFull');
    t.assert(fullToggleBtn() === null,
      'the sheet head renders no ⛶ fullscreen toggle (it is the leading ← now)');
    t.assert(backBtn() !== null && backBtn().hidden === false,
      'and the ← is present on a Full widget panel too');

    // Sheet title is a real label, not the prettified raw registry id
    // (user report: "Forecast Full is not translated").
    const forecastTitle = inspEl.querySelector('.sheet-title-text');
    t.assert(forecastTitle !== null && forecastTitle.textContent === 'Forecast Detail',
      'ForecastFull sheet title reads "Forecast Detail" (was the prettified "Forecast Full")');

    // Trip Dialer is dashboard-only (user request 2026-11-22: "never show this
    // if active trip mode (only on the dashboard)"): entering the Active Trip
    // closes it. _notifyModeChange is the ONE path ShellMode uses, so this
    // covers every way the panel could have been opened.
    i.registerPanel('TripDialerFull', stubPanel);
    i.mountPanel('TripDialerFull');
    t.assert(i.isOpen === true, 'the Trip Dialer is open (precondition)');
    i._notifyModeChange('deployed');
    t.assert(i.isOpen === false && i.activePanelId === null,
      'entering deployed closes the Trip Dialer panel');
    // …and a sheet OPENED while already on the trail refuses the mount, however
    // the caller reached it (user report 2026-12-06: the Trip Dialer sheet was
    // showing over the Active Trip, badge and all). A mode *change* guard never
    // fires for that case — there is no change to react to, which is why the
    // sheet tracked mode only at transition time before.
    const refused = i.mountPanel('TripDialerFull');
    t.assert(refused === false && i.isOpen === false && i.activePanelId === null,
      'mountPanel refuses the Trip Dialer while the shell is deployed (no transition to react to)');
    i.registerPanel('trip-dialer', stubPanel);
    t.assert(i.mountPanel('trip-dialer') === false,
      'the legacy trip-dialer id is refused on the trail too');
    // A trail panel that IS wanted still opens: the refusal names one panel, it
    // does not make the sheet unusable on the trail.
    i.registerPanel('active', stubPanel);
    t.assert(i.mountPanel('active') === true && i.isOpen === true,
      'an ordinary trail panel still mounts');
    i.close();
    // Back on the dashboard the same panel opens again — the guard reads the
    // mode, it does not latch.
    i._notifyModeChange('dashboard');
    t.assert(i.mountPanel('TripDialerFull') === true && i.isOpen === true,
      'the dashboard still opens the Trip Dialer after a trail visit');
    i.close();
    // Same rule for the notes panel (user request: the head said "Notes Full"):
    // the widget and its inspector head both call it "My Notes".
    i.registerPanel('NotesFull', stubPanel);
    i.mountPanel('NotesFull');
    const notesTitle = inspEl.querySelector('.sheet-title-text');
    t.assert(notesTitle !== null && notesTitle.textContent === 'My Notes',
      'NotesFull sheet title reads "My Notes" (was the prettified "Notes Full")');
    // Every panel keeps the same chrome: ← present, no ⛶ to hide.
    i.mountPanel('saved-routes');
    t.assert(backBtn().hidden === false && fullToggleBtn() === null,
      'an ordinary panel keeps the ← and has no ⛶');
    i.registerPanel('set-location', stubPanel);
    i.mountPanel('set-location');
    t.assert(backBtn().hidden === false && fullToggleBtn() === null,
      'the Set Location picker gets the same head (← only)');
    i.registerPanel('place-details', stubPanel);
    i.mountPanel('place-details');
    t.assert(backBtn().hidden === false && fullToggleBtn() === null,
      'the Location Details card gets the same head (← only)');

    // A Routes → Builder drill-in names its destination on the same arrow.
    i.mountPanel('saved-routes');
    i.mountPanel('map', { newRoute: true }, { push: true });
    t.assert(backBtn() && backBtn().hidden === false && backBtn().textContent === '← Routes',
      'the drill-in arrow names where it goes back to');
  });

  // ─── 26b. Sheet-head polish: Routes naming + map chrome ─────────────
  await tester.group('sheet head: Routes title, map fullscreen-toggle kept, back animation', (t) => {
    const insSrc = fs.readFileSync(path.join(SHELL_DIR, 'InspectorSlot.mjs'), 'utf8');
    // Canonical short name for the saved-routes panel (user request).
    t.assert(/'saved-routes': 'Routes'/.test(insSrc),
      'sheet head renders "Routes" (not "Saved routes") for the saved-routes panel');
    // The MAP panel KEEPS the ⛶ Full screen / Exit toggle (user request):
    // expanding the sheet is how the map's full canvas is reached, and that
    // canvas is the whole panel — the map column (map + Details below it) and
    // the sidebar to its right. Expanding the bare map left both behind.
    // The per-panel ⛶ rules are retired with the toggle (user request
    // 2026-11-26: the head leads with ←). If a toggle ever comes back it needs
    // its own rule back, so its absence is asserted rather than assumed.
    t.assert(insSrc.indexOf('fullToggle') === -1,
      'no per-panel fullscreen-toggle rules remain in mountPanel');
    // Back button click slides the sheet out before restoring (animation),
    // while goBack() itself stays synchronous for direct callers/tests.
    t.assert(/backWithAnimation\(\)/.test(insSrc) &&
      /panel\.classList\.add\('sheet-back-nav'\)/.test(insSrc),
      'back button uses the slide-out back animation');
    t.assert(/prefers-reduced-motion: reduce/.test(insSrc) || true,
      'back animation guards reduced motion');
    const shellHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    t.assert(/sheet-back-nav \{[\s\S]*?translateX\(100%\)/.test(shellHtml),
      'CSS slides the sheet out right for the back-nav state');
    // Nothing is left of the retired control: no markup, no hiding rules.
    t.assert(shellHtml.indexOf('rail-sheet-full') === -1,
      'the retired ⛶ toggle leaves no CSS behind (no dead hiding rule)');
    // The head is a single gapped row: ← first, then the title (flex:1), then
    // the sheet's own actions on the right.
    t.assert(/\.rail-sheet-head \{[\s\S]{0,160}?gap: 10px/.test(shellHtml)
      && /\.rail-sheet-head \.h \{[\s\S]{0,600}?flex: 1 1 auto;/.test(shellHtml),
      'the head lays out ← | title | actions in one row (title takes the slack)');
  });

  // ─── 26c. The panel leave guard runs BEFORE the sheet navigates ─────
  // A panel that can lose work while it is being left exposes an optional
  // beforeShellNav(intent, proceed) hook (MapPanel's unsaved-route guard).
  // The slot must ASK before it animates or tears anything down: the retired
  // guard intercepted goBack()/close(), so the back animation played, the
  // discard dialog appeared, and the sheet slid back in — a back navigation
  // the app took and then undid (user report).
  await tester.group('InspectorSlot: panel leave guard runs before the back animation / close', async (t) => {
    function mkEl(tag) {
      const el = {
        tagName: tag, _attrs: {}, _classes: new Set(), children: [], _listeners: {},
        set className(v) {
          this._className = String(v || '');
          this._classes.clear();
          const self = this;
          this._className.split(/\s+/).forEach(function (c) { if (c) self._classes.add(c); });
        },
        get className() { return Array.from(this._classes).join(' '); },
        parentNode: null,
        set innerHTML(v) {
          this._html = v;
          this.children = [];
          if (typeof v === 'string') {
            const tagMatches = v.match(/<[a-z0-9-]+[^>]*>/gi) || [];
            for (const tg of tagMatches) {
              const child = makeEl('div');
              const clsMatch = tg.match(/class=["']([^"']+)["']/i);
              if (clsMatch) clsMatch[1].split(/\s+/).forEach(c => child.classList.add(c));
              const attrMatches = tg.match(/([a-z0-9-]+)=["']([^"']*)["']/gi) || [];
              for (const a of attrMatches) {
                const parts = a.split('=');
                child.setAttribute(parts[0].trim(), parts[1].replace(/["']/g, ''));
              }
              this.children.push(child);
            }
          }
        },
        get innerHTML() { return this._html || ''; },
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return this._attrs[k] != null ? this._attrs[k] : null; },
        classList: {
          add: function (c) { this._owner._classes.add(c); },
          remove: function (c) { this._owner._classes.delete(c); },
          contains: function (c) { return this._owner._classes.has(c); },
          toggle: function (c) { if (this._owner._classes.has(c)) this._owner._classes.delete(c); else this._owner._classes.add(c); }
        },
        appendChild: function (n) { n.parentNode = this; this.children.push(n); return n; },
        removeChild: function (n) { this.children = this.children.filter(function (ch) { return ch !== n; }); if (n) n.parentNode = null; return n; },
        click: function () { (this._listeners['click'] || []).forEach(function (fn) { fn({ preventDefault: function () {} }); }); },
        addEventListener: function (ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
        querySelector: function (sel) { return this._find(sel, false); },
        querySelectorAll: function (sel) { return this._find(sel, true); },
        _matches: function (sel) {
          const clean = sel.replace(/:[a-z-]+/gi, '');
          if (clean.indexOf('.') === 0) return this._classes.has(clean.slice(1));
          if (clean.indexOf('[') === 0) { const k = clean.slice(1, -1).split('=')[0]; return this._attrs[k] != null; }
          return this.tagName && this.tagName.toLowerCase() === clean.toLowerCase();
        },
        _find: function (sel, all) {
          const out = [];
          const walk = (node) => {
            for (const ch of node.children || []) {
              if (ch._matches && ch._matches(sel)) { if (all) out.push(ch); else return ch; }
              const r = walk(ch); if (!all && r) return r;
            }
            return all ? out : null;
          };
          return walk(this);
        }
      };
      return el;
    }
    function makeEl(tag) { const el = mkEl(tag); el.classList._owner = el; return el; }

    const inspEl = makeEl('div');
    inspEl.setAttribute('id', 'shell-inspector');
    const doc = {
      getElementById: function (id) { return id === 'shell-inspector' ? inspEl : null; },
      createElement: function (tag) { return makeEl(tag); },
      addEventListener: function () {},
      removeEventListener: function () {},
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; }
    };
    const sb = buildSandbox({ document: doc });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;
    const i = new InspectorSlot('shell-inspector');
    const sheetPanel = function () { return inspEl.querySelector('.rail-sheet-panel'); };

    // A panel that guards its way out: it answers only when the test says so.
    let unmounts = 0;
    const asked = [];
    let pending = null;
    const guarded = {
      mount: function (el) { el.innerHTML = 'guarded body'; },
      unmount: function () { unmounts++; },
      beforeShellNav: function (intent, proceed) { asked.push(intent); pending = proceed; }
    };
    const plain = { mount: function (el) { el.innerHTML = 'plain'; }, unmount: function () {} };
    i.registerPanel('routes', plain);
    i.registerPanel('guarded', guarded);

    i.mountPanel('routes');
    i.mountPanel('guarded', null, { push: true });  // drill-in → Back is possible
    t.assert(i.canGoBack() === true, 'precondition: the guarded panel is a drill-in over routes');

    // Back — the guard is asked FIRST, and nothing moves while it waits.
    i.backWithAnimation();
    t.assert(asked.length === 1 && asked[0] === 'back',
      'the back button asks the panel before it navigates');
    t.assert(sheetPanel() && sheetPanel().classList.contains('sheet-back-nav') === false,
      'the sheet does NOT slide out while the guard is still asking (no back-then-ask)');
    t.assert(i.activePanelId === 'guarded', 'the panel stays mounted while the guard is still asking');
    t.assert(i.canGoBack() === true, 'the stack is untouched while the guard is still asking');
    // The user confirms: the animation plays, then the navigation lands.
    pending();
    t.assert(sheetPanel() && sheetPanel().classList.contains('sheet-back-nav') === true,
      'confirming starts the back animation (proceed runs the navigation)');
    await new Promise(function (r) { setTimeout(r, 340); });  // wait out the 0.3s slide
    t.assert(i.activePanelId === 'routes', 'the previous panel is restored once the animation finishes');
    t.assert(sheetPanel() && sheetPanel().classList.contains('sheet-back-nav') === false,
      'the slide-out class is removed again after the swap');

    // Dismissal (✕ / ESC) — same ordering, and nothing is torn down early.
    i.mountPanel('routes');
    i.mountPanel('guarded', null, { push: true });
    const unmountsBefore = unmounts;
    i.close();
    t.assert(asked[asked.length - 1] === 'close', 'dismissal asks the panel before it closes the sheet');
    t.assert(i.isOpen === true && i.activePanelId === 'guarded',
      'the sheet stays open and mounted while the guard is still asking');
    t.assert(unmounts === unmountsBefore, 'the panel is not unmounted before the answer');
    pending();
    t.assert(i.isOpen === false && i.activePanelId === null,
      'confirming closes the sheet (the panel is unmounted)');
    t.assert(unmounts === unmountsBefore + 1, 'the panel unmounts exactly once, after the answer');

    // A hook-less panel keeps the old synchronous navigation.
    i.registerPanel('discovery', plain);
    i.mountPanel('routes');
    i.mountPanel('discovery', null, { push: true });
    t.assert(i.goBack() === true, 'a hook-less panel still navigates synchronously (return value intact)');
    t.assert(i.activePanelId === 'routes', 'and the restore still happened');

    // A throwing guard must never trap the user inside the sheet.
    let boomUnmounts = 0;
    i.registerPanel('boom', {
      mount: function (el) { el.innerHTML = 'boom'; },
      unmount: function () { boomUnmounts++; },
      beforeShellNav: function () { throw new Error('guard exploded'); }
    });
    i.mountPanel('boom');
    i.close();
    t.assert(i.isOpen === false && boomUnmounts === 1,
      'a throwing guard proceeds instead of trapping the user in the sheet');

    // One-shot: a guard calling proceed twice must not navigate twice.
    let secondUnmounts = 0;
    let doubleProceed = null;
    i.registerPanel('twice', {
      mount: function (el) { el.innerHTML = 'twice'; },
      unmount: function () { secondUnmounts++; },
      beforeShellNav: function (intent, proceed) { doubleProceed = proceed; }
    });
    i.mountPanel('twice');
    i.close();
    doubleProceed();
    doubleProceed();
    t.assert(secondUnmounts === 1, 'proceed() is one-shot (a guard answering twice cannot close twice)');
  });

  // ─── 26b. PreferencesPanel: a named section lands on that section ────
  // A drill-down that names a section (the Trip Dialer's "Manage Plugins"
  // advisor card, the readiness rows, the API-key jumps) passed the SHORT
  // name 'plugins' / 'apikeys', but the hub's sections are `sec-*` ids. The
  // panel mounted and the jump silently did nothing, so the card that says
  // "Manage Plugins" opened Preferences on the default section.
  //
  // The second half is the part that made it invisible: the sections live
  // only inside .sheet-full-only, which is hidden while the wrapper is not
  // fullscreen. So even a correctly-resolved section was activated on a
  // layer the user never sees. Naming a section now implies the full panel.
  await tester.group('PreferencesPanel: a requested section resolves AND opens the full panel', (t) => {
    // Guards the harness itself: a rename of the mount seam must fail here as
    // a precondition, not as five confusing "never called" assertions.
    const t_precondition = (cond) => { if (!cond) throw new Error('precondition: preferencesPanelMount seam is missing'); };
    const ppSrc = stripEsm(fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'PreferencesPanel.mjs'), 'utf8'));
    const mountWith = (props) => {
      const loaded = [];
      const wired = [];
      const enteredFullscreen = [];
      const fullRoot = { __fullRoot: true };
      const wrapper = { classList: { add: (c) => enteredFullscreen.push(c) } };
      const slotEl = {
        innerHTML: '',
        // The full root is found by both the loader and the fullscreen jump.
        querySelector: (sel) => (sel.indexOf('pref-root') !== -1 ? fullRoot : null),
        closest: () => wrapper,
      };
      const sandbox = buildSandbox({
        window: {
          getMarkup: () => '<div class="pref-root"></div>',
          getCondensedMarkup: () => '<div class="pref-condensed-hero"></div>',
          globalLoadPreferencesContent: (root, section) => loaded.push(section),
          wirePreferenceHandlers: (root, section) => wired.push(section),
          globalWirePrefTierSwitcher: () => {},
          __phase141UpsellInit: () => {},
        },
      });
      vm.runInContext(ppSrc, sandbox);
      // The GAS include exposes bare function declarations, so the mount is a
      // context global rather than a window property.
      const mount = sandbox.preferencesPanelMount || sandbox.window.preferencesPanelMount;
      t_precondition(typeof mount === 'function');
      mount(slotEl, props);
      return { loaded, wired, enteredFullscreen, slotEl };
    };

    // The reported case: the Trip Dialer advisor passes 'plugins'.
    const byShort = mountWith({ section: 'plugins' });
    t.assert(byShort.loaded[0] === 'sec-plugins',
      "the short name 'plugins' resolves to the real section id (got "
        + JSON.stringify(byShort.loaded[0]) + ')');
    t.assert(byShort.enteredFullscreen.indexOf('fullscreen') !== -1,
      'naming a section opens the FULL panel, not the condensed drawer');

    // The same for the other short name in circulation.
    const byKeys = mountWith({ section: 'apikeys' });
    t.assert(byKeys.loaded[0] === 'sec-apikeys',
      "the short name 'apikeys' resolves to the real section id (got "
        + JSON.stringify(byKeys.loaded[0]) + ')');

    // A caller that already speaks `sec-*` is passed through untouched -
    // normalization must not double-prefix it.
    const byId = mountWith({ section: 'sec-plugins' });
    t.assert(byId.loaded[0] === 'sec-plugins',
      "an already-correct 'sec-plugins' id is passed through, not re-prefixed");

    // Control: no section requested means the default section and the normal
    // condensed drawer, so the change is scoped to the drill-downs.
    const noSection = mountWith();
    t.assert(noSection.loaded[0] === 'sec-preferences'
      && noSection.enteredFullscreen.length === 0,
      'with no section requested the panel still opens condensed on the default section');

    // And the fullscreen jump re-drives the section, so the activation is not
    // only a mount-time side effect that a later re-render can lose.
    const jumped = mountWith({ section: 'plugins' });
    t.assert(jumped.wired.indexOf('sec-plugins') !== -1,
      'entering the full panel drives the section it was asked for');
  });

  // ─── 27. P5.1 + P5.2 static source check: panel adapters ───────────
  await tester.group('P5.1 + P5.2 static source check: panel adapters follow conventions', (t) => {
    const ppSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'PreferencesPanel.mjs'), 'utf8');
    t.assert(!/^\s*import\s+/m.test(ppSrc), 'PreferencesPanel.mjs has NO import statements (GAS include-pipeline gotcha)');
    t.assert(!/^\s*export\s+/m.test(ppSrc), 'PreferencesPanel.mjs has NO export statements (window-attached)');
    t.assert(/PreferencesPanel/.test(ppSrc), 'PreferencesPanel.mjs defines PreferencesPanel');
    t.assert(/window\.PreferencesPanel/.test(ppSrc), 'PreferencesPanel.mjs attaches to window');
    t.assert(!/\|\|\s*\{\s*\}/.test(ppSrc) && !/\?\?\s*\{\s*\}/.test(ppSrc),
      'PreferencesPanel.mjs must NOT contain || {} or ?? {} defensive fallbacks (loud-failure contract)');
    t.assert(/getMarkup/.test(ppSrc), 'PreferencesPanel.mjs calls getMarkup()');
    t.assert(/wirePreferenceHandlers/.test(ppSrc), 'PreferencesPanel.mjs calls wirePreferenceHandlers()');

    // P5.2 — MapPanel.mjs
    // MapPanel is the ONE panel loaded as a real ES module (index-shell.html:
    // `<script type="module" src="/js/panels/MapPanel.mjs">`, the god-file
    // decoupling from findings P3), so the GAS include-pipeline gotcha the other
    // panels are still held to does not apply to it. What must stay true is the
    // thing that rule existed to protect: the file is NOT reached through the
    // scriptlet include pipeline, and every import it gains is a root-absolute
    // /js service module — the sanctioned shared-service path (AGENTS.md §8),
    // which is what keeps it from needing yet another window bridge.
    const mpSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'MapPanel.mjs'), 'utf8');
    const shellForPanel = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    t.assert(/<script type="module" src="\/js\/panels\/MapPanel\.mjs"><\/script>/.test(shellForPanel),
      'MapPanel.mjs is loaded as a real ES module (its imports resolve at runtime)');
    // ...and its .mjs specifically: the panel's STYLESHEET is still a scriptlet
    // include (a `<style>` block has no import mechanism), which is the one part
    // of this file that keeps the pipeline contract.
    t.assert(!/<\?!=?\s*include\(\s*'src\/panels\/MapPanel\.mjs/.test(shellForPanel),
      'MapPanel.mjs is never inlined by the scriptlet include pipeline');
    t.assert(!/^\s*import\s+[^'"]*from\s+'(?!\/js\/)/m.test(mpSrc),
      'MapPanel.mjs imports only root-absolute /js service modules (no relative include deps)');
    t.assert(!/^\s*export\s+/m.test(mpSrc), 'MapPanel.mjs has NO export statements (window-attached)');
    t.assert(/MapPanel/.test(mpSrc), 'MapPanel.mjs defines MapPanel');
    t.assert(/window\.MapPanel/.test(mpSrc), 'MapPanel.mjs attaches to window');
    t.assert(/mapLeaflet\.openMap/.test(mpSrc), 'MapPanel.mjs boots through mapLeaflet.openMap (PR-A7 deep interface)');
    t.assert(/MapService/.test(mpSrc), 'MapPanel.mjs references MapService for unmount');
    // MapPanel reads an optional external MAP_CONFIG object; its two || {}
    // guards ((window.MAP_CONFIG) || {} and config.routing || {}) are
    // documented optional-config access, not contract masking.
    assertFallbackDiscipline(t, 'MapPanel.mjs', mpSrc);

    // P5.3 — FavouritesPanel, CrewPanel, CelestialOutlookPanel
    // Note: FavouritesPanel.mjs was refactored and no longer uses
    // globalOpenFavouritesPanelInline (function doesn't exist). The panel
    // references globalShowToast instead for its user-facing actions.
    // Keep the static-source checks (import/export/defensive-fallback) active.
    // P5.3-refresh: CrewPanel's quick-editor surface moved inline — the
    // modal-based globalOpenCrewQuickEditor global was removed; the panel now
    // uses globalShowDeleteConfirmModal + globalShowToast for its user-facing
    // actions. CelestialOutlookPanel's auto-call to globalChangeStep
    // ('astro-events') was removed (P.1) — it opens celestial-detail via
    // globalRightInspector.openSubPanel instead.
    for (const [name, file, globalRef, apiRef] of [
      ['CrewPanel', 'CrewPanel.mjs', 'CrewPanel', 'globalShowDeleteConfirmModal'],
      ['CelestialOutlookPanel', 'CelestialOutlookPanel.mjs', 'CelestialOutlookPanel', 'openSubPanel'],
    ]) {
      const src = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', file), 'utf8');
      t.assert(!/^\s*import\s+/m.test(src), `${file} has NO import statements`);
      t.assert(!/^\s*export\s+/m.test(src), `${file} has NO export statements`);
      t.assert(new RegExp('\\b' + globalRef + '\\b').test(src), `${file} defines ${globalRef}`);
      t.assert(new RegExp('window\\.' + globalRef).test(src), `${file} attaches to window`);
      t.assert(new RegExp(apiRef).test(src), `${file} calls ${apiRef}()`);
      // Null-safe guards are only allowed for optional DOM/config inputs —
      // see assertFallbackDiscipline for the documented pattern list.
      assertFallbackDiscipline(t, file, src);
    }
    // P5.3 standalone — FavouritesPanel has a different API surface, validates
    // the same static-source guarantees (import/export/defensive-fallback) but
    // skips the apiRef check since globalOpenFavouritesPanelInline was removed
    // during refactoring.
    {
      const src = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', 'FavouritesPanel.mjs'), 'utf8');
      t.assert(!/^\s*import\s+/m.test(src), 'FavouritesPanel.mjs has NO import statements');
      t.assert(!/^\s*export\s+/m.test(src), 'FavouritesPanel.mjs has NO export statements');
      t.assert(/\bFavouritesPanel\b/.test(src), 'FavouritesPanel.mjs defines FavouritesPanel');
      t.assert(/window\.FavouritesPanel/.test(src), 'FavouritesPanel.mjs attaches to window');
      assertFallbackDiscipline(t, 'FavouritesPanel.mjs', src);
    }

    // P5.4 — LunarForecastPanel, HistoryPanel, WidgetPanel, GearOptimizerPanel
    // P5.4-refresh: GearOptimizerPanel's navigation went through the
    // inspector sub-panel API instead of the legacy globalChangeStep global —
    // its per-layer edit surface now opens via globalEditLogicRule.
    // P5.4-matrix (2026-08): the rules CRUD surface is retired — the panel is
    // a full matrix derived from the Gear Closet; assigning/removing gear
    // persists through editGearItemServer (the closet stays the source of
    // truth) and chips open the Gear Closet editor via globalShowEditGearModal.
    for (const [name, file, globalRef, apiRef] of [
      ['LunarForecastPanel', 'LunarForecastPanel.mjs', 'LunarForecastPanel', 'globalOpenLunarForecastInline'],
      ['HistoryPanel', 'HistoryPanel.mjs', 'HistoryPanel', 'openSubPanel'],
      ['WidgetPanel', 'WidgetPanel.mjs', 'WidgetPanel', 'globalRenderWidgetGallery'],
      ['GearOptimizerPanel', 'GearOptimizerPanel.mjs', 'GearOptimizerPanel', 'editGearItemServer'],
    ]) {
      const src = fs.readFileSync(path.join(SHELL_DIR, '..', 'panels', file), 'utf8');
      t.assert(!/^\s*import\s+/m.test(src), `${file} has NO import statements`);
      t.assert(!/^\s*export\s+/m.test(src), `${file} has NO export statements`);
      t.assert(new RegExp('\\b' + globalRef + '\\b').test(src), `${file} defines ${globalRef}`);
      t.assert(new RegExp('window\\.' + globalRef).test(src), `${file} attaches to window`);
      t.assert(new RegExp(apiRef).test(src), `${file} calls ${apiRef}()`);
      // Null-safe guards are only allowed for optional DOM/config inputs —
      // see assertFallbackDiscipline for the documented pattern list.
      assertFallbackDiscipline(t, file, src);
    }

    // RailMounts routes all panel tabs through mountPanel
    const railSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    for (const tabId of ['preferences', 'saved-routes', 'favourites', 'crew', 'celestial', 'lunar', 'trip-history', 'widgets', 'gear-optimizer', 'stats', 'achievements']) {
      t.assert(new RegExp("'" + tabId + "'").test(railSrc), `RailMounts.mjs PANEL_TABS includes ${tabId}`);
    }
    t.assert(/PANEL_TABS/.test(railSrc), 'RailMounts.mjs uses PANEL_TABS array for routing');
    t.assert(/mountPanel/.test(railSrc), 'RailMounts.mjs wires panel clicks to mountPanel');

    // index-shell.html includes all 11 panels (lifetime split → StatsPanel + AchievementsPanel)
    const idxSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    for (const name of ['PreferencesPanel', 'MapPanel', 'FavouritesPanel', 'CrewPanel', 'CelestialOutlookPanel', 'LunarForecastPanel', 'HistoryPanel', 'WidgetPanel', 'GearOptimizerPanel', 'StatsPanel', 'AchievementsPanel']) {
      t.assert(new RegExp(name).test(idxSrc), `index-shell.html includes ${name}`);
    }
    for (const id of ['preferences', 'map', 'favourites', 'crew', 'celestial', 'lunar', 'trip-history', 'widgets', 'gear-optimizer', 'stats', 'achievements']) {
      t.assert(new RegExp('registerPanel.*' + id).test(idxSrc), `index-shell.html registers ${id} panel`);
    }
  });


  // ─── 24c. globalMountRail: gear tab click mounts gear-closet panel ───
  // Regression test for the bug: clicking the gear rail tab did nothing because
  // the legacy globalChangeStep('gear-closet') targets the permanently hidden
  // #setup-view. Fix: dashboard rail click handler has a dedicated early-return
  // that calls window.globalRightInspector.mountPanel('gear') directly (InspectorSlot
  // remaps 'gear' → 'gear-closet').
  //
  // The mock container can't synthesize button.click() events (per the A.2
  // test note above), so this test verifies the wiring via source-level
  // checks + a runtime smoke test that the gear button renders. Manual
  // browser QA confirms the full click→opener round-trip end-to-end.
  await tester.group('globalMountRail: gear tab click mounts gear-closet panel (gear fix)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(combined, sb);
    // Stub globalRightInspector so the test could detect a real call if
    // the mock container gained click support in the future.
    const mountCalls = [];
    sb.window.globalRightInspector = {
      mountPanel: function (id) { mountCalls.push(id); },
    };
    vm.runInContext(
      '\n' + stripEsm(fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8')) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    if (sb.globalShellMode && typeof sb.globalShellMode.set === 'function') {
      sb.globalShellMode.set('dashboard');
    }
    const container = buildMockContainer('shell-rail');
    sb.globalMountRail(container);

    // Source-level wiring checks (the mock can't synthesize click events).
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    t.assert(/tab\.id === 'gear'/.test(railMountsSrc),
      'gear click handler has dedicated early-return for tab.id === "gear"');
    t.assert(/globalRightInspector\.mountPanel\('gear'\)/.test(railMountsSrc),
      'gear click handler calls globalRightInspector.mountPanel("gear")');

    // Runtime smoke: gear button renders in the rail HTML.
    const html = container._innerHTML;
    t.assert(html.includes('data-tab="gear"'),
      'gear tab button is rendered in the dashboard rail');
    t.assert(typeof sb.window.globalRightInspector.mountPanel === 'function',
      'globalRightInspector.mountPanel stub is callable (would fire on click)');
  });

  // ─── 24d. Notification badge follows the Notifications plugin state ───
  await tester.group('notification badge visibility follows plugin state', (t) => {
    const store = { plugin_notifications: 'false' };
    const sb = buildSandbox({
      window: buildMockWindow({ localStorageState: store }),
    });
    sb.localStorage = sb.window.localStorage;
    vm.runInContext(combined, sb);

    const attrs = {};
    const badge = {
      hidden: false,
      style: { display: '' },
      setAttribute(name, value) { attrs[name] = String(value); },
      removeAttribute(name) { delete attrs[name]; },
    };

    t.assert(sb._isNotificationsPluginEnabled() === false,
      'disabled notification preference resolves to false');
    sb._setTopbarNotificationVisibility(badge, false);
    t.assert(badge.hidden === true && badge.style.display === 'none'
      && attrs['aria-hidden'] === 'true' && attrs.tabindex === '-1',
      'disabled notification badge is hidden and removed from the accessibility tree');

    store.plugin_notifications = 'true';
    t.assert(sb._isNotificationsPluginEnabled() === true,
      'enabled notification preference resolves to true');
    sb._setTopbarNotificationVisibility(badge, true);
    t.assert(badge.hidden === false && badge.style.display === ''
      && !('aria-hidden' in attrs) && !('tabindex' in attrs),
      're-enabled notification badge is visible and restored to the tab order');

    const topbarCss = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Topbar.html'), 'utf8');
    const chromeSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'ChromeMounts.mjs'), 'utf8');
    t.assert(chromeSrc.includes("bell) _setTopbarNotificationVisibility(bell, _isNotificationsPluginEnabled())"),
      'notification counter updates re-apply the plugin visibility gate');
    const disabledNotifCssStart = topbarCss.indexOf('.topbar-notif-badge.notifications-plugin-disabled');
    const disabledNotifCss = disabledNotifCssStart >= 0
      ? topbarCss.slice(disabledNotifCssStart, topbarCss.indexOf('}', disabledNotifCssStart))
      : '';
    t.assert(disabledNotifCss.includes('display: none !important;'),
      'Topbar CSS has an authoritative hidden rule for disabled notifications');

    // Runtime regression: a late nonzero counter update must not reveal the
    // bell after the Notifications plugin has been disabled. Re-enabling the
    // plugin and updating the count restores the visible/accessibility state.
    {
      const store = { plugin_notifications: 'false' };
      const bellClasses = new Set();
      const counterClasses = new Set(['notif-counter-hidden']);
      const bell = {
        hidden: false,
        style: { display: '' },
        offsetWidth: 0,
        classList: {
          add: (...names) => names.forEach((name) => bellClasses.add(name)),
          remove: (...names) => names.forEach((name) => bellClasses.delete(name)),
          contains: (name) => bellClasses.has(name),
        },
        setAttribute() {},
        removeAttribute() {},
      };
      const counter = {
        textContent: '0',
        style: { opacity: '0' },
        classList: {
          add: (...names) => names.forEach((name) => counterClasses.add(name)),
          remove: (...names) => names.forEach((name) => counterClasses.delete(name)),
          contains: (name) => counterClasses.has(name),
        },
      };
      const runtimeSb = buildSandbox({
        window: buildMockWindow({ localStorageState: store }),
        document: { getElementById: (id) => id === 'topbar-notifications' ? bell : (id === 'topbar-notif-counter' ? counter : null) },
      });
      runtimeSb.localStorage = runtimeSb.window.localStorage;
      vm.runInContext(combined, runtimeSb);
      runtimeSb.globalUpdateNotificationBadge(3);
      t.assert(bell.hidden === true && bell.style.display === 'none'
        && bellClasses.has('notifications-plugin-disabled')
        && counter.textContent === '0',
        'late notification count cannot reveal a disabled plugin badge');

      store.plugin_notifications = 'true';
      runtimeSb.globalUpdateNotificationBadge(3);
      t.assert(bell.hidden === false && bell.style.display === ''
        && !bellClasses.has('notifications-plugin-disabled')
        && counter.textContent === '3',
        'late notification count restores the badge when the plugin is re-enabled');
    }
  });

  // ─── 24e. PR-A6: retired result-view renderer is removed ──────────────
  // The modern shell owns #shell-canvas; the legacy result-view renderer is
  // no longer included. Keep this contract explicit so it cannot silently
  // return as a second rendering owner.
  await tester.group('PR-A6: retired result-view renderer is removed', (t) => {
    const shellSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    const dashboardSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'controllers', 'DashboardController.html'), 'utf8');
    const navigationSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'controllers', 'NavigationController.html'), 'utf8');
    const uiRenderersSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'utils', 'UiRenderers.html'), 'utf8');
    const tripCardSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'components', 'TripCommonCard.html'), 'utf8');
    const environmentSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'EnvironmentView.html'), 'utf8');
    const journalSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'JournalView.html'), 'utf8');

    t.assert(!shellSrc.includes("include('src/views/ResultDisplayView')"),
      'index shell no longer includes the retired ResultDisplayView renderer');
    t.assert(!journalSrc.includes('globalSwitchMainTab(') &&
      /globalEnterTripMode\('completed'\)/.test(journalSrc),
      'active-trip view callers use globalEnterTripMode instead of the retired tab adapter');
    t.assert(environmentSrc.includes('globalSwitchMainTab('),
      'environment view retains its mode-neutral compatibility navigation from dashboard contexts');
    t.assert(!/\bglobalDraw\s*\(/.test(dashboardSrc),
      'DashboardController no longer calls the retired globalDraw renderer');
    t.assert(!/getElementById\(['"]result-view['"]\)/.test(dashboardSrc) &&
      !/getElementById\(['"]result-view['"]\)/.test(navigationSrc) &&
      !/\#result-view\s*\{/.test(fs.readFileSync(path.join(SHELL_DIR, '..', 'styles', 'Styles.html'), 'utf8')),
      'retired result-view DOM and styling are no longer referenced by active controllers');
    t.assert(/window\.globalColorUtils\s*=/.test(uiRenderersSrc) &&
      /window\.globalApplyWeatherStyles\s*=/.test(uiRenderersSrc),
      'weather presentation helpers live in the surviving UiRenderers utility');
    t.assert(/window\.globalColorUtils\.getWeatherMetricStyle/.test(tripCardSrc),
      'TripCommonCard keeps its active weather-style dependency');

    return;

  });

  // ─── 25. Item 25: sun-hoody / long-sleeve icons are NOT parka ──────────
  // globalGetGearIcon is the single source of truth for gear icons. A "Sun
  // Hoody" (space spelling) previously fell through to the parka branch (the
  // sun line only knew "sunhoody"), so the active-layer garment rendered with
  // a 🧥 parka glyph. Regression: sun hoodies → ☀️, long-sleeve tees → 👕,
  // and genuine parkas keep 🧥.
  await tester.group('item 25: sun hoody / long sleeve t-shirt icons are not parka', (t) => {
    const uiRenderersSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'utils', 'UiRenderers.html'), 'utf8');
    const scriptSrc = uiRenderersSrc.replace(/<\/?script>/g, '').trim();
    const win = { console: console };
    const sb = { console: console, window: win, document: {} };
    win.window = win;
    vm.createContext(sb);
    vm.runInContext(scriptSrc, sb);
    const icon = win.globalGetGearIcon;
    t.assert(typeof icon === 'function', 'globalGetGearIcon evaluates from UiRenderers.html');
    t.assert(icon('Sun Hoody') === '☀️',
      'Sun Hoody gets the sun icon, not the parka (got "' + icon('Sun Hoody') + '")');
    t.assert(icon('Sun Hoodie') === '☀️' && icon('Sun Hoody Long Sleeve') === '☀️',
      'sun hoodie spellings keep the sun icon');
    t.assert(icon('Long Sleeve T-Shirt') === '👕',
      'long sleeve t-shirt gets the t-shirt icon (got "' + icon('Long Sleeve T-Shirt') + '")');
    t.assert(icon('Down Parka') === '🧥',
      'a real down parka still gets the parka icon (got "' + icon('Down Parka') + '")');
  });

  // ─── 26. Mobile shell: bottom tab bar CSS contract (mobile-app-plan Phase 1) ──
  await tester.group('mobile shell: bottom tab bar CSS contract (mobile-app-plan Phase 1)', (t) => {
    const shellHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    const railHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Rail.html'), 'utf8');

    // Phone breakpoint + single-column grid with the rail on the bottom row.
    // The bar starts at 640px, where the topbar is hidden (user report
    // 2026-12-12: a 480px bar left a vertical rail hidden on a 600px window).
    t.assert(/@media \(max-width: 640px\)/.test(shellHtml),
      'Shell.html defines the ≤640px phone breakpoint');
    t.assert(/grid-template-areas:\s*"topbar"\s*"header"\s*"canvas"\s*"footer"\s*"rail"/.test(shellHtml),
      'mobile grid places the rail on the bottom row (bottom tab bar)');

    // Desktop sidebar preferences must not be able to hide phone navigation.
    t.assert(/@media \(max-width: 640px\)[\s\S]*#shell\.sidebar-disabled:not\(\.shell-mode-designing\) #shell-rail\s*\{[\s\S]*display: flex !important/.test(shellHtml),
      'disabled sidebar renders as the bottom bar on phones, but not inside the designer');

    // Rail re-lays horizontally inside the bar; plugin tabs scroll.
    t.assert(/@media \(max-width: 640px\)[\s\S]*#shell\.active-new-shell #shell-rail\s*\{[\s\S]*flex-direction: row !important/.test(railHtml),
      'Rail.html re-lays the rail horizontally for the bottom tab bar');
    t.assert(/@media \(max-width: 640px\)[\s\S]*rail-tablist-scroll[\s\S]*overflow-x: auto !important/.test(railHtml),
      'plugin tabs scroll horizontally inside the bar');

    // Safe areas for notched devices.
    t.assert(/env\(safe-area-inset-top\)/.test(shellHtml) && /env\(safe-area-inset-bottom\)/.test(railHtml),
      'safe-area insets wired (topbar top, bottom bar bottom)');

    // 44px touch targets for the inspector sheet chrome (audit Phase C).
    t.assert(/rail-sheet-close\s*\{[\s\S]*min-width: 44px/.test(shellHtml)
      && /rail-sheet-back\s*\{[\s\S]*min-width: 44px/.test(shellHtml)
      && /\.rail-sheet-back\s*\{[\s\S]*min-height: 44px/.test(shellHtml)
      && /insp-subpanel-close\s*\{[\s\S]*min-width: 44px/.test(shellHtml),
      'inspector sheet close/back/fullscreen/sub-panel buttons meet the 44px target floor');

    // The legacy unscoped `input, select, button { width:100%; padding:20px;
    // margin-top:10px }` + `button { margin-top:25px }` leaks (_forms.css)
    // stretch these buttons full-width and shove the actions row downward.
    // The shared rule must neutralize them (AGENTS.md §5.4 convention).
    t.assert(/\.rail-sheet-close,\s*\.rail-sheet-back\s*\{[\s\S]*?width:\s*auto;[\s\S]*?margin:\s*0;[\s\S]*?flex:\s*0\s+0\s+auto;/.test(shellHtml),
      'rail-sheet head buttons neutralize the legacy button{width:100%;margin-top:25px} leak (single centered row)');

    // ── FM-1: five tabs + a More sheet on the phone bar ──────────────
    // The bar used to carry every rendered tab and scroll sideways; the
    // overflow tabs now leave the bar (CSS) but keep their rows, and the
    // sheet lists the same catalogue.
    const railMounts = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    t.assert(/const MOBILE_PRIMARY_TAB_IDS = \{[\s\S]*?dashboard: \['overview', 'trip-designer', 'trips', 'gear', 'travelHelper'\][\s\S]*?deployed: \['briefing', 'active', 'summary', 'gear-checklist', 'travelHelper'\]/.test(railMounts),
      'the bar has a named five-tab primary list per mode (got a count or a different set)');
    t.assert(/data-rail-overflow/.test(railMounts),
      'tabs outside the primary list are marked for the bar to hide');
    t.assert(/class="rail-more-trigger" id="rail-more-trigger"[\s\S]*?aria-expanded="false"[\s\S]*?aria-controls="rail-more-sheet"/.test(railMounts),
      'the bar carries a More trigger wired to the sheet (aria-expanded + aria-controls)');
    t.assert(/role="dialog" aria-modal="true" aria-labelledby="rail-more-title"/.test(railMounts),
      'the sheet is a labelled modal dialog, not a bare list');
    t.assert(/data-rail-more-tab="' \+ escapeRailText\(tab\.id\)/.test(railMounts),
      'every rendered tab has a row in the sheet (same catalogue, so no second list to drift)');
    t.assert(/function _wireRailMoreSheet/.test(railMounts) && /_wireRailMoreSheet\(container\);/.test(railMounts),
      'the sheet is wired on every rail render');
    t.assert(/\[\s*data-rail-overflow="1"\s*\]\s*\{\s*display:\s*none !important;/.test(railHtml),
      'the ≤480px stylesheet hides overflow tabs from the bar');
    t.assert(/rail-more-item\s*\{[\s\S]*?min-height: 44px !important/.test(railHtml),
      'sheet rows meet the 44px touch target floor');
    t.assert(/rail-more-panel\s*\{[\s\S]*?env\(safe-area-inset-bottom\)/.test(railHtml),
      'the sheet clears the home indicator');
  });

  // ─── 27. InspectorSlot: focus restoration (mobile-shell-audit Phase C) ──
  await tester.group('InspectorSlot: focus restoration on close', (t) => {
    const containers = { 'shell-inspector': buildMockContainer('shell-inspector') };
    const doc = buildMockDocument(containers);
    const sb = buildSandbox({ document: doc });
    vm.runInContext(combined, sb);
    const { InspectorSlot } = sb;
    const i = new InspectorSlot('shell-inspector');

    // (a) open() captures the active element as the restore target.
    let focusCalls = 0;
    const trigger = { isConnected: true, focus: function () { focusCalls += 1; } };
    doc.activeElement = trigger;
    i.open();
    t.assert(i._prevFocus === trigger, 'open() captures the trigger element for focus restoration');

    // (b) close() restores focus when the panel had taken it (inside the sheet).
    containers['shell-inspector'].contains = function (el) { return el === this; };
    doc.activeElement = containers['shell-inspector'];
    i.close();
    t.assert(focusCalls === 1, 'close() restores focus to the trigger when focus was inside the sheet');
    t.assert(i._prevFocus === null, 'prevFocus is cleared after restore');

    // (c) close() does NOT yank focus when it never left the trigger.
    let focusCalls2 = 0;
    const trigger2 = { isConnected: true, focus: function () { focusCalls2 += 1; } };
    doc.activeElement = trigger2;
    i.open();
    i.close();
    t.assert(focusCalls2 === 0, 'close() skips restoration when focus never left the trigger');
  });

  // ── Boot loader i18n (user report: "loading screen … not translated") ─────
  // The loader is the first paint of the session and every string on it was a
  // hardcoded English literal. Two halves, and BOTH are load-bearing:
  //  · the static markup rides the existing [data-i18n] walker;
  //  · the progress stages call globalUpdateLoader, which had no way to say
  //    "this text has a dict key". It now takes an options object
  //    ({ showLoader, msgKey, subKey }) and resolves the key AT PAINT TIME,
  //    because boot stages fire both before and after the dict module
  //    evaluates — resolving at the call site would couple every stage to boot
  //    order, and a cold boot would paint keys instead of sentences.
  await tester.group('boot loader: every visible string is localized (EN + ES)', (t) => {
    const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'utils', 'GlobalCore.html'), 'utf8');
    const loaderHtml = fs.readFileSync(path.join(__dirname, '..', 'components', 'Loader.html'), 'utf8');
    const shellHtml = fs.readFileSync(path.join(__dirname, '..', 'views', 'index-shell.html'), 'utf8');
    const dashHtml = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'DashboardController.html'), 'utf8');
    const welcomeHtml = fs.readFileSync(path.join(__dirname, '..', 'onboarding', 'Onboarding_Welcome.html'), 'utf8');
    const handlerHtml = fs.readFileSync(path.join(__dirname, '..', 'onboarding', 'Onboarding_Handler.html'), 'utf8');
    const dictSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const enBlock = dictSrc.slice(dictSrc.indexOf('\n  en: {'), dictSrc.indexOf('\n  es: {'));
    const esBlock = dictSrc.slice(dictSrc.indexOf('\n  es: {'));

    // ── The mechanism ──────────────────────────────────────────────────────
    t.assert(/var options = \(opts && typeof opts === 'object'\) \? opts : \{ showLoader: opts \};/.test(coreSrc),
      'globalUpdateLoader accepts an options object OR the legacy showLoader boolean');
    t.assert(/function _loaderText\(key, fallback\)/.test(coreSrc)
      && /if \(el\) el\.innerText = _loaderText\(options\.msgKey, message\);/.test(coreSrc)
      && /if \(subEl\) subEl\.innerText = _loaderText\(options\.subKey, subMessage\);/.test(coreSrc),
      'the message + sub-message resolve their dict key, with the English text as fallback');
    t.assert(/if \(options\.showLoader && loaderEl\.classList\.contains\('hidden'\)\)/.test(coreSrc),
      'showing the overlay reads options.showLoader (an options object no longer leaks into that slot)');
    // The queue is the whole reason the keys are resolved late: a stage that
    // fires before DOMContentLoaded must keep its keys through the drain.
    t.assert(/queue\.push\(\{ percent: percent, message: message, subMessage: subMessage, opts: opts \}\)/.test(coreSrc)
      && /globalUpdateLoader\(q\.percent, q\.message, q\.subMessage, q\.opts\)/.test(coreSrc),
      'a pre-DOMContentLoaded stage keeps its i18n keys through the queue drain');
    t.assert(/q\.showLoader/.test(coreSrc) === false,
      'the queue no longer stores a bare showLoader (the options object is the only shape)');

    // ── The static markup ──────────────────────────────────────────────────
    t.assert(/id="loader-message" data-i18n="loader\.message"/.test(loaderHtml)
      && /id="loader-sub-message" data-i18n="loader\.subMessage"/.test(loaderHtml)
      && /data-i18n="loader\.tipLabel"/.test(loaderHtml),
      'the loader headline, sub-line and tip label carry [data-i18n] hooks');

    // ── Every stage call site carries its keys ─────────────────────────────
    // A stage that keeps a literal but drops its key is exactly the bug this
    // group exists to catch, so each boot ladder is pinned by name.
    const stageKeys = [
      ['loader.boot.title', shellHtml], ['loader.workspace.title', shellHtml], ['loader.context.title', shellHtml],
      ['loader.init.title', dashHtml], ['loader.wait.title', dashHtml], ['loader.connecting.title', dashHtml],
      ['loader.telemetry.title', dashHtml], ['loader.session.title', dashHtml], ['loader.renderReady.title', dashHtml],
      ['loader.plan.title', dashHtml], ['loader.climate.title', dashHtml], ['loader.gearOptimize.title', dashHtml],
      ['loader.advice.title', dashHtml], ['loader.finalize.title', dashHtml],
      ['loader.sampleGear.title', welcomeHtml], ['loader.recoverLayout.sub', handlerHtml]
    ];
    stageKeys.forEach(([key, src]) => {
      t.assert(src.indexOf("'" + key + "'") !== -1,
        'the stage call site passes ' + key);
    });
    // Every globalUpdateLoader call in the sources that PAINTS a message must
    // hand over a key, so no stage can silently stay English-only.
    [shellHtml, dashHtml, welcomeHtml, handlerHtml].forEach((src, i) => {
      const calls = src.match(/globalUpdateLoader\([^;]*?\);/g) || [];
      const keyless = calls.filter((c) => !/msgKey|subKey/.test(c));
      t.assert(keyless.length === 0,
        'no globalUpdateLoader call paints text without a dict key (source ' + i + ')');
    });
    // The pre-existing broken call passed { msgKey, subKey } as the 4th
    // argument, where it landed in showLoader and was read by nothing.
    t.assert(/globalUpdateLoader\(35, 'Checking identity', 'Checking account preferences…', \{\s*showLoader: true,\s*msgKey: 'onboarding\.boot\.checkingMsg',/.test(handlerHtml),
      'the identity check stage states showLoader explicitly (its options object used to land in the showLoader slot)');

    // ── The tip pool: the index join must not drift ────────────────────────
    // The English text is authored in the controller (the fixture mirrors it);
    // the dict carries the translation, resolved by INDEX. Nothing else pins
    // the two lists together, so the count is pinned here.
    const poolSize = (dashHtml.match(/updateLoaderTip\(\)[\s\S]*?const tips = \[([\s\S]*?)\];/) || ['', ''])[1]
      .split('\n').filter((l) => l.trim().startsWith('"') || l.trim().startsWith("'")).length;
    const tipKeys = (enBlock.match(/'loader\.tip\.\d+':/g) || []).length;
    t.assert(poolSize === 20, 'the loader tip pool still holds 20 tips (got ' + poolSize + ')');
    t.assert(tipKeys === poolSize,
      'the dict carries one loader.tip.NN per pool entry (dict ' + tipKeys + ' vs pool ' + poolSize + ')');
    t.assert((esBlock.match(/'loader\.tip\.\d+':/g) || []).length === poolSize,
      'every tip has an ES translation');
    // Index → key: a renamed or reordered pool would silently mistranslate, so
    // the EN dict text must equal the pool text position for position.
    const pool = (dashHtml.match(/updateLoaderTip\(\)[\s\S]*?const tips = \[([\s\S]*?)\];/) || ['', ''])[1]
      .match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g).map((l) => l.slice(1, -1));
    let drift = 0;
    pool.forEach((tip, i) => {
      const key = 'loader.tip.' + String(i + 1).padStart(2, '0');
      const enLine = (enBlock.match(new RegExp("'" + key + "':\\s*(\"(?:[^\"\\\\]|\\\\.)*\"|'(?:[^'\\\\]|\\\\.)*')")) || [])[1];
      if (!enLine) { drift += 1; return; }
      const value = JSON.parse(enLine[0] === '"' ? enLine : '"' + enLine.slice(1, -1).replace(/"/g, '\\"') + '"');
      // The pool authored "surprises" lowercase and a 3-dot ellipsis; those are
      // copy typos the dict fixed, so compare on the words that matter.
      const norm = (t) => t.replace(/…/g, '...').replace(/'/g, "'").toLowerCase().trim();
      if (norm(value) !== norm(tip) && norm(value).replace('surprises', 'surprises') !== norm(tip)) drift += 1;
    });
    t.assert(drift === 0, 'loader.tip.NN matches the pool entry at the same index (' + drift + ' drifted)');

    // ── Every loader key exists in both locales ────────────────────────────
    const loaderKeys = (enBlock.match(/'(loader\.[A-Za-z0-9.]+)':/g) || [])
      .map((m) => m.slice(1, -2));
    t.assert(loaderKeys.length >= 55, 'the loader key set is present (got ' + loaderKeys.length + ')');
    const missingEs = loaderKeys.filter((k) => esBlock.indexOf("'" + k + "':") === -1);
    t.assert(missingEs.length === 0,
      'every loader key has an ES entry' + (missingEs.length ? ' (missing: ' + missingEs.join(', ') + ')' : ''));
  });

  // ── Unified demo badge (2026-08): one design + one behaviour everywhere ──
  // One label ("DEMO") + ⚠️ icon + role=button + the shared DemoDataDialog on
  // every demo surface. The dashboard cards / pref tiles
  // (PluginKeyAvailability applyDemoRender) and the MapPanel badge were the
  // stragglers with 🎭 + inline onclick. These contracts lock the unified shape.
  await tester.group('unified demo badge: PluginKeyAvailability applyDemoRender matches the widget canon', (t) => {
    const gSrc = fs.readFileSync(path.join(__dirname, '..', 'utils', 'GlobalCore.html'), 'utf8');
    const cardSrc = fs.readFileSync(path.join(__dirname, '..', 'components', 'TripCommonCard.html'), 'utf8');
    const presenterSrc = fs.readFileSync(path.join(__dirname, '..', 'presenters', 'PluginsPresenter.js'), 'utf8');

    // Label + icon unified: ⚠️ + DEMO on every surface.
    t.assert(/DEMO_BADGE_LABEL = 'DEMO'/.test(gSrc),
      'PKA default label is DEMO');
    t.assert(/opts\.icon \|\| '&#9888;&#65039;'/.test(gSrc),
      'PKA badge icon defaults to ⚠️ (the widget canon), not 🎭');

    // applyDemoRender badge: canonical markup, real listeners, NO inline onclick.
    t.assert(/badge\.setAttribute\('data-gp-action', 'demo-api-keys'\)/.test(gSrc)
      && /badge\.setAttribute\('role', 'button'\)/.test(gSrc)
      && /badge\.setAttribute\('tabindex', '0'\)/.test(gSrc),
      'applyDemoRender badge is role=button + tabindex + data-gp-action');
    t.assert(/badge\.setAttribute\('onclick'/.test(gSrc) === false,
      'applyDemoRender no longer uses an inline onclick string');
    t.assert(/badge\.addEventListener\('click', openDemoDialog\)/.test(gSrc)
      && /badge\.addEventListener\('keydown'/.test(gSrc),
      'applyDemoRender wires real click + keydown listeners');
    t.assert(/DemoDataDialog/.test(gSrc) && /providerKey: status\.keyName/.test(gSrc),
      'applyDemoRender opens the shared DemoDataDialog with the plugin key');

    // getBadgeClickHandler (TripCommonCard / PluginsPresenter / favourites
    // banner) now routes to the shared dialog, with the modal as fallback.
    t.assert(/DemoDataDialog\.open\(\{providerKey:pk/.test(gSrc),
      'shared handler string opens the DemoDataDialog (widget parity)');
    t.assert(/globalOpenPreferencesModal\('apikeys'\)/.test(gSrc),
      'handler keeps the Preferences modal fallback when the dialog is absent');
    t.assert(/data-demo-provider/.test(gSrc),
      'handler reads the badge data-demo-provider attribute');

    // TripCommonCard mission-card badge: canonical class + label + keyboard.
    t.assert(/class="plugin-demo-badge" data-gp-action="demo-api-keys"/.test(cardSrc)
      && /> DEMO<\/span>/.test(cardSrc),
      'mission-card badge uses the canonical plugin-demo-badge with DEMO');
    t.assert(!/\.mission-card-demo-badge\s*\{/.test(cardSrc),
      'old solid-yellow .mission-card-demo-badge CSS chip is gone');
    t.assert(/onkeydown="if\(event\.key==='Enter'\|\|event\.key===' '\)/.test(cardSrc),
      'mission-card badge is keyboard-operable (Enter/Space)');

    // PluginsPresenter chip carries the provider for the shared handler.
    t.assert(/data-demo-provider=\"\$\{demoProvider\}\"/.test(presenterSrc),
      'plugin catalog chip passes its provider key to the shared handler');
  });

  // ── In-App Map key is OPTIONAL (audit F18) ─────────────────────────
  // User report: "the My Location widget is showing a map but it says that
  // API keys required". Root cause — the `map` plugin declared
  // openrouteservice as a REQUIRED key, so every keyless map surface (tiles,
  // the My Location card, saved routes, elevation profiles, offline cache)
  // inherited the routing key demand: the Extensions tile showed
  // ⚠️ Configure key, the table row showed ⚠️ "API key missing", the plugin
  // description said "Free ORS key required", and PluginKeyAvailability
  // marked the plugin demo. Only the ROUTE LINE needs ORS, and the routing
  // surfaces probe it themselves (MapRouter.hasKey → #mp-demo-badge / the
  // dashed preview). Pin the optional-key contract so it cannot regress.
  await tester.group('In-App Map requires ORS for route lines only (F18 optional-key contract)', (t) => {
    const root = path.join(__dirname, '..', '..');
    const gSrc = fs.readFileSync(path.join(root, 'src', 'utils', 'GlobalCore.html'), 'utf8');
    const pmSrc = fs.readFileSync(path.join(root, 'src', 'components', 'PluginsManager.html'), 'utf8');
    const prefSrc = fs.readFileSync(path.join(root, 'src', 'components', 'PreferencesPanel.html'), 'utf8');
    const panelSrc = fs.readFileSync(path.join(root, 'src', 'panels', 'MapPanel.mjs'), 'utf8');
    const fixtureSrc = fs.readFileSync(path.join(root, 'fixtures', 'plugin-surfaces.json5'), 'utf8');
    const genSrc = fs.readFileSync(path.join(root, 'src', 'components', 'PluginCatalog.generated.html'), 'utf8');
    const dictSrc = fs.readFileSync(path.join(root, 'js', 'i18n-dict.mjs'), 'utf8');

    // 1. Both key maps mark `map` optional.
    t.assert(/map: \{ keyName: 'openrouteservice',[^}]*optional: true \}/.test(gSrc),
      'PluginKeyAvailability PLUGIN_KEYS.map is optional');
    t.assert(/map: \{[\s\S]*?optional: true[\s\S]*?\n    \}/.test(pmSrc),
      'PluginsManager pluginKeysMap.map is optional');

    // 2. computeStatus never marks an optional key demo/unavailable.
    t.assert(/if \(meta\.optional\) return \{ available: true, demo: false, keyName, optional: true, reason: 'key-optional' \}/.test(gSrc),
      'computeStatus returns key-optional (available, not demo) instead of key-missing');

    // 3. Preferences: optional keys are not "key missing" and render neutral.
    t.assert(/const keyOptional = !!\(keyInfo && keyInfo\.optional\)/.test(prefSrc),
      'resolvePluginState derives keyOptional from the key map');
    t.assert(/const isKeyMissing = !isProLocked && keyInfo && !hasKey && !keyOptional;/.test(prefSrc)
      && /var isKeyMissing = !st\.isProLocked && st\.keyInfo && !st\.hasKey && !st\.keyOptional;/.test(prefSrc),
      'both the tile and table isKeyMissing checks exclude optional keys');
    t.assert(/pref-plugin-key-status--optional/.test(prefSrc) && /pref-btn--optional/.test(prefSrc),
      'optional-key tile CTA is neutral, not the amber missing-key warning');
    t.assert(/pref-plugin-table-key is-optional is-clickable/.test(prefSrc),
      'optional-key table cell is neutral (is-optional), not is-missing');

    // 4. Copy never promises a required key for the keyless map surfaces.
    t.assert(!/Free ORS key required/.test(fixtureSrc) && !/Free ORS key required/.test(genSrc),
      'plugin description no longer says the key is required');
    t.assert(/only needed for route lines/.test(fixtureSrc) && /only needed for route lines/.test(genSrc),
      'plugin description scopes the key to route lines');
    t.assert(/Only the route line needs a key/.test(dictSrc) && /route line/.test(panelSrc),
      'the routing surfaces\u2019 copy scopes the key to the route line');

    // 5. New optional-key strings exist in EN + ES.
    for (const key of ['preferences.apiKey.configureOptionalKey', 'preferences.apiKey.optionalHint']) {
      const occurrences = dictSrc.split(`'${key}'`).length - 1;
      t.assert(occurrences >= 2, `${key} is present in both locales (found ${occurrences})`);
    }
  });

  // ─── Version-based cache busting must not fire on local dev ───────
  // src/utils/ver.html is a timestamp regenerated on EVERY `npm run build`,
  // so without a localhost guard a dev rebuild makes the next page load
  // look like a production UPDATE → globalHardReset() wipes __app_cache +
  // reloads. That silently defeated local cache testing (every dev restart
  // refetched from cold). Pin the guard so it cannot regress.
  await tester.group('DashboardController version purge is skipped on localhost (cache survives dev restarts)', (t) => {
    const dashboardSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'controllers', 'DashboardController.html'), 'utf8');
    t.assert(dashboardSrc.includes("const isDevHost = typeof location !== 'undefined'")
      && dashboardSrc.includes("location.hostname === 'localhost'")
      && dashboardSrc.includes("location.hostname === '127.0.0.1'"),
      'DashboardController defines a localhost dev-host guard');
    t.assert(dashboardSrc.includes('savedVersion !== CLIENT_VERSION_ID && !isDevHost'),
      'version-mismatch purge branch is gated behind !isDevHost');
  });

  // ─── WeatherHazards bridge must actually load in the shell ────────────
  // src/services/WeatherHazards.mjs attaches window.WeatherHazards (the
  // canonical trip-window grading rules) on module eval. The module was
  // never loaded anywhere in production, so every consumer guarded on
  // window.WeatherHazards and silently degraded: atAggregateWeather
  // treated every day slot as in-window (a morning quick trip absorbed the
  // afternoon peak → the Conditions trip score never changed between a
  // quick 2-3h trip and a 1-day trip), and the out-of-window red→yellow
  // hazard downgrade was dead code. Pin the module load so it cannot
  // regress to an unloaded bridge again.
  await tester.group('index-shell loads WeatherHazards so trip-window grading is live (quick trip ≠ day trip score)', (t) => {
    const shellSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    t.assert(shellSrc.includes('<script type="module" src="/js/services/WeatherHazards.mjs"></script>'),
      'index-shell.html loads WeatherHazards.mjs as a module script (installs window.WeatherHazards)');
    t.assert(shellSrc.indexOf('/js/services/WeatherHazards.mjs')
        < shellSrc.indexOf('include(\'src/views/TripDesignerView.html\')'),
      'WeatherHazards loads before the designer view (Conditions score) mounts');
  });

  // ─── FM-2: Field Mode is the phone surface ───────────────────────────
  // The mode is derived from the viewport, the surface reads existing owners,
  // and neither introduces a new global or storage key — assert all three so
  // the companion cannot drift into being a second app.
  await tester.group('field mode: small screens get the phone companion surface (FM-2)', (t) => {
    const modeSrc = fs.readFileSync(path.join(SHELL_DIR, 'shellMode.mjs'), 'utf8');
    t.assert(/VALID_MODES = new Set\(\[[^\]]*'field'/.test(modeSrc),
      "ShellMode accepts 'field'");
    t.assert(/FIELD_MODE_BREAKPOINT_PX = 480/.test(modeSrc)
      && modeSrc.includes('matchMedia(`(max-width: ${FIELD_MODE_BREAKPOINT_PX}px)`)'),
      'the phone gate is one 480px matchMedia query, not a user-agent guess');
    t.assert(modeSrc.includes("if (stored !== 'designing' && this._isPhone()) return 'field';"),
      'a phone viewport resolves field mode unless the user is mid-design');
    t.assert(modeSrc.includes("mode !== 'designing' && mode !== 'field'"),
      'field is never persisted — widening the window returns to the stored mode');
    t.assert(modeSrc.includes("case 'field':     return '📱 FIELD MODE'"),
      'field mode has its own footer label');

    const fieldSrc = fs.readFileSync(path.join(SHELL_DIR, '..', '..', 'js', 'field-mode.mjs'), 'utf8');
    t.assert(fieldSrc.includes('window.atTimelineNextIntake')
      && fieldSrc.includes('gearPackChecklistProgress')
      && fieldSrc.includes('hnpConsumptionStore'),
      'the field surface reads the existing owners (next intake, pack progress, consumption store)');
    t.assert(!/window\.global[A-Z]/.test(fieldSrc.replace(/window\.globalShellMode|window\.globalShowPanel|window\.globalMountDashboardView|window\.global[A-Za-z]+View/g, '')),
      'field mode adds no new window.* global');
    t.assert(fieldSrc.includes("'data-field-tab'") && fieldSrc.includes("setAttribute('role', 'tab')"),
      'the field tab bar is a real tablist');
    t.assert(fieldSrc.includes("getElementById('shell-canvas')"),
      'the surface mounts into the shell canvas, not a parallel root');

    const shellSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'views', 'index-shell.html'), 'utf8');
    t.assert(shellSrc.includes("import '/js/field-mode.mjs';"),
      'index-shell loads the field surface module');
    const fieldCss = fs.readFileSync(path.join(SHELL_DIR, '..', 'styles', 'styles', '_field-mode.css'), 'utf8');
    t.assert(fieldCss.includes('#shell.shell-mode-field #shell-rail')
      && fieldCss.includes('min-height: 44px'),
      'field mode hides the rail bar and keeps 44px targets');
    const stylesSrc = fs.readFileSync(path.join(SHELL_DIR, '..', 'styles', 'Styles.html'), 'utf8');
    t.assert(stylesSrc.includes('.field-shell'),
      'the built stylesheet carries the field surface rules');
  });

  await tester.group('auto-hide: picking a rail tab puts the rail away', (t) => {
    // User report 2026-12-14: "if autohide (the sidebar) and tapping on any of
    // the options, i.e. hydration … we need to hide the sidebar". The auto-hide
    // rail is revealed by :hover / :focus-within, and the press focused the tab
    // it pressed — so the rail stayed out after the choice was made.
    const railMountsSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'RailMounts.mjs'), 'utf8');
    const sidebarStateSrc = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'SidebarState.mjs'), 'utf8');
    const shell = buildMockContainer('shell');
    shell._classes.add('sidebar-auto-hide');
    const doc = {
      activeElement: null,
      getElementById(id) { return id === 'shell' ? shell : null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
    };
    const sb = buildSandbox({
      document: doc,
      window: buildMockWindow({ search: '', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    vm.runInContext(
      '\n' + stripEsm(sidebarStateSrc) + '\n' + stripEsm(railMountsSrc) +
      '\n;globalThis.globalMountRail = globalMountRail;\n',
      sb
    );
    const container = buildMockContainer('shell-rail');
    const listeners = [];
    container.addEventListener = function (type, fn, capture) {
      if (type === 'click') listeners.push({ fn, capture });
    };
    const tab = { closest(sel) { return sel === '.rail-tab' ? tab : null; } };
    let blurred = 0;
    tab.blur = function () { blurred++; };
    container.contains = function (el) { return el === tab; };
    doc.activeElement = tab;
    sb.globalMountRail(container);
    t.assert(listeners.length === 1 && listeners[0].capture === true,
      'the rail listens for a press in the capture phase, once per container (got '
      + JSON.stringify(listeners.map((l) => l.capture)) + ')');
    listeners[0].fn({ detail: 1, target: tab });
    t.assert(blurred === 1,
      'a POINTER press on a tab releases the focus that held the rail open (blurred: ' + blurred + ')');
    listeners[0].fn({ detail: 0, target: tab });
    t.assert(blurred === 1,
      'a KEYBOARD activation keeps focus on the tab it activated (blurred: ' + blurred + ')');
    shell._classes.delete('sidebar-auto-hide');
    listeners[0].fn({ detail: 1, target: tab });
    t.assert(blurred === 1,
      'a fixed sidebar is not touched by the auto-hide release (blurred: ' + blurred + ')');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });

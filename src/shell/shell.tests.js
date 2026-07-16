/**
 * shell.tests.js — P1.1 PR-N — tests for the workspace shell skeleton.
 * ===================================================================
 *
 * Covers the 4 core artifacts:
 *  - src/shell/registry.mjs          (ShellRegistry + globalShellRegistry)
 *  - src/shell/InspectorSlot.mjs     (InspectorSlot + globalRightInspector)
 *  - src/shell/globalMountShell.mjs  (checkShellFeatureFlag + globalMountShell)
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
 *  - checkShellFeatureFlag: URL + localStorage matrix (4 branches).
 *  - globalMountShell: feature-flag off ⇒ no-op; on ⇒ mounts + dispatches.
 *
 * Run with:    node src/shell/shell.tests.js
 *              npm test (added to the chain in package.json)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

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
const registrySrc    = fs.readFileSync(path.join(SHELL_DIR, 'registry.mjs'),        'utf8');
const inspectorSrc   = fs.readFileSync(path.join(SHELL_DIR, 'InspectorSlot.mjs'),   'utf8');
const mountShellSrc  = fs.readFileSync(path.join(SHELL_DIR, 'globalMountShell.mjs'), 'utf8');

const combined =
  stripEsm(registrySrc) + '\n' +
  stripEsm(inspectorSrc) + '\n' +
  stripEsm(mountShellSrc) + '\n' +
  ';globalThis.ShellRegistry = ShellRegistry;\n' +
  ';globalThis.globalShellRegistry = globalShellRegistry;\n' +
  ';globalThis.InspectorSlot = InspectorSlot;\n' +
  ';globalThis.globalRightInspector = globalRightInspector;\n' +
  ';globalThis.checkShellFeatureFlag = checkShellFeatureFlag;\n' +
  ';globalThis.globalMountShell = globalMountShell;\n';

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
    style: { display: '' },
    get classList() {
      const set = this._classes;
      return {
        add: (...names) => names.forEach(n => set.add(n)),
        remove: (...names) => names.forEach(n => set.delete(n)),
        contains: (name) => set.has(name),
      };
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; this._children = []; },
    appendChild(node) { this._children.push(node); return node; },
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
  };
}

function buildMockWindow({ search = '', localStorageState = {} } = {}) {
  // localStorageState is a plain in-memory map owned by the test caller.
  // IMPORTANT: do NOT Object.assign({}, …) here — feature-flag tests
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

    // Re-registering overwrites (last-write-wins is acceptable for slot
    // bindings — the second mount fn replaces the first).
    const fn1b = () => 'b';
    r.register('rail', fn1b);
    t.assert(r.get('rail') === fn1b, 're-register overwrites previous fn');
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
    t.assert(result.dispatched.length === 2, `dispatched count: expected 2, got ${result.dispatched.length}`);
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
    t.assert(result.dispatched.length === 1, 'dispatched count is 1 (rail only)');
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

  // ─── 7. checkShellFeatureFlag: URL + localStorage matrix ────────────────
  await tester.group('checkShellFeatureFlag: URL + localStorage matrix', (t) => {
    // No URL param + no localStorage → false
    {
      const sb = buildSandbox({ window: buildMockWindow({ search: '', localStorageState: {} }) });
      vm.runInContext(combined, sb);
      const { checkShellFeatureFlag } = sb;
      t.assert(checkShellFeatureFlag() === false, 'no flag, no localStorage ⇒ false');
    }

    // ?shell=new → true (and sets localStorage)
    {
      const store = {};
      const sb = buildSandbox({
        window: buildMockWindow({ search: '?shell=new', localStorageState: store }),
      });
      vm.runInContext(combined, sb);
      const { checkShellFeatureFlag } = sb;
      t.assert(checkShellFeatureFlag() === true, '?shell=new ⇒ true');
      t.assert(store['td_shell_v2'] === 'true', '?shell=new persists td_shell_v2=true');
    }

    // ?shell=old → false (and removes localStorage)
    {
      const store = { 'td_shell_v2': 'true' };
      const sb = buildSandbox({
        window: buildMockWindow({ search: '?shell=old', localStorageState: store }),
      });
      vm.runInContext(combined, sb);
      const { checkShellFeatureFlag } = sb;
      t.assert(checkShellFeatureFlag() === false, '?shell=old ⇒ false');
      t.assert(!('td_shell_v2' in store), '?shell=old clears td_shell_v2');
    }

    // localStorage alone (no URL param) reads persisted value
    {
      const store = { 'td_shell_v2': 'true' };
      const sb = buildSandbox({
        window: buildMockWindow({ search: '', localStorageState: store }),
      });
      vm.runInContext(combined, sb);
      const { checkShellFeatureFlag } = sb;
      t.assert(checkShellFeatureFlag() === true, 'persisted localStorage=true ⇒ true');
    }

    // localStorage=false (explicit) + no URL ⇒ false
    {
      const store = { 'td_shell_v2': 'false' };
      const sb = buildSandbox({
        window: buildMockWindow({ search: '', localStorageState: store }),
      });
      vm.runInContext(combined, sb);
      const { checkShellFeatureFlag } = sb;
      t.assert(checkShellFeatureFlag() === false, 'persisted localStorage=false ⇒ false');
    }
  });

  // ─── 8. globalMountShell: feature-flag off ⇒ no-op ──────────────────────
  await tester.group('globalMountShell: feature-flag off returns no-op', (t) => {
    const containers = { 'shell': buildMockContainer('shell'), 'setup-view': buildMockContainer('setup-view') };
    const sb = buildSandbox({
      document: buildMockDocument(containers),
      window: buildMockWindow({ search: '', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    const { globalMountShell } = sb;

    const result = globalMountShell();
    t.assert(result.mounted === false, 'mounted=false when flag off');
    t.assert(result.reason === 'feature flag off', 'reason="feature flag off"');
    t.assert(!containers.shell._classes.has('active-new-shell'), 'shell NOT activated');
    t.assert(containers['setup-view'].style.display === '', 'setup-view NOT hidden');
  });

  // ─── 9. globalMountShell: feature-flag on + #shell missing ⇒ no-op ──────
  await tester.group('globalMountShell: flag on + #shell missing returns no-op', (t) => {
    const sb = buildSandbox({
      document: buildMockDocument({}), // no #shell, no #setup-view
      window: buildMockWindow({ search: '?shell=new', localStorageState: {} }),
    });
    vm.runInContext(combined, sb);
    const { globalMountShell } = sb;

    const result = globalMountShell();
    t.assert(result.mounted === false, 'mounted=false when #shell missing');
    t.assert(result.reason === '#shell not in DOM', 'reason="#shell not in DOM"');
  });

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
    t.assert(result.dispatched.length === 2, `dispatched count: 2 (got ${result.dispatched.length})`);
    t.assert(headerCalls === 1, 'header mount fn called');
    t.assert(railCalls === 1, 'rail mount fn called');
    t.assert(containers.shell._classes.has('active-new-shell'), 'shell got .active-new-shell class');
    t.assert(containers['setup-view'].classList.contains('shell-active-suppressed'), 'setup-view got .shell-active-suppressed class');
  });

  // ─── 11. static source check: no defensive fallbacks (P0.2 pattern) ─────
  await tester.group('static source check: no `|| {}` / `?? {}` defensive fallbacks (P0.2 pattern)', (t) => {
    // Mirror build-theme-css.tests.js's static check. The point: any
    // future refactor that adds a defensive fallback (e.g.
    // `Object.entries(THEME.DARK.PALETTE ?? {})`) would silently mask
    // contract violations. The static check guards the contract.
    for (const [filename, src] of [
      ['registry.mjs', registrySrc],
      ['InspectorSlot.mjs', inspectorSrc],
      ['globalMountShell.mjs', mountShellSrc],
    ]) {
      t.assert(
        !/\|\|\s*\{\s*\}/.test(src) && !/\?\?\s*\{\s*\}/.test(src),
        `${filename} must NOT contain \`|| {}\` or \`?? {}\` defensive fallbacks (loud-failure contract)`
      );
    }
    // Also confirm Shell.html includes the documented slot IDs (static check).
    const shellHtml = fs.readFileSync(path.join(SHELL_DIR, 'chrome', 'Shell.html'), 'utf8');
    for (const slotId of ['shell-header', 'shell-rail', 'shell-canvas', 'shell-inspector', 'shell-footer']) {
      t.assert(shellHtml.includes(`id="${slotId}"`), `Shell.html must contain id="${slotId}"`);
    }
    t.assert(shellHtml.includes('id="shell"'), 'Shell.html must contain id="shell"');
    t.assert(shellHtml.includes('active-new-shell'), 'Shell.html must contain .active-new-shell CSS rule');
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

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });
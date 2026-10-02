/**
 * Unit tests for the `Storage` Proxy-based localStorage wrapper
 * in `src/utils/Storage.html`.
 *
 * The wrapper is the §10.5 namespace abstraction that was re-introduced
 * in Phase 130 PR-N after being accidentally deleted in commit a27916a
 * (the Storage.mjs classic script was swept away with the rest of the
 * public/* mirror files during the "finishing the landing pages"
 * refactor, with no canonical `src/utils/Storage.mjs` ever created to
 * replace it).
 *
 * These tests pin down the three critical contracts that would silently
 * regress on a "simplification" of the key-derivation algorithm:
 *
 *   1. Verb-prefix round-trip — `setNonStickyHeaders` and
 *      `nonStickyHeaders` MUST read/write the SAME key
 *      (`agm_stickyHeaders`), not two different keys. The Phase 128
 *      review caught a bug where the original regex only stripped the
 *      first prefix, so `setNonStickyHeaders` would write to
 *      `agm_nonStickyHeaders` (one prefix stripped) and
 *      `nonStickyHeaders` would read from `agm_stickyHeaders` (two
 *      prefixes stripped) — the user's column-visibility preference
 *      would silently never roundtrip.
 *
 *   2. Command-style `dismissHint()` MUST write the literal key
 *      `emc_hintDismissed = 'true'`, not the algorithm-derived
 *      `emc_dismissHint`. The Phase 128 review caught a bug where the
 *      naive regex missed the `dismissHint` shape entirely (no
 *      `get`/`set`/`was`/`non`/`is` prefix) and the call became a
 *      silent no-op — the "Edit Mode hint" never persisted.
 *
 *   3. All 7 namespaces (.agm / .emc / .glm / .network / .importState /
 *      .flags / .gear) MUST be exposed on `window.Storage`. A future
 *      refactor that drops an unused namespace would silently break
 *      the consumer waiting for it (e.g. WindowNetworkMonitorService.mjs
 *      is already coded against `.network`).
 *
 * Plus 3 sanity contracts:
 *
 *   4. camelCase preservation — only the FIRST character is lowercased;
 *      the rest of the key preserves the original case. So
 *      `setTableFontSize(14)` writes to `agm_tableFontSize`, not
 *      `agm_tablefontsize` or `agm_TableFontSize`.
 *
 *   5. localStorage failure (private mode / quota exceeded) MUST be
 *      silently caught — the wrapper never throws to the caller. A
 *      regression that drops the try/catch would surface a red
 *      "Communication Failure" overlay on quota-exceeded devices.
 *
 *   6. Boot log line — the Phase 130 PR-N positive counterpart to
 *      AllGearManager's "is undefined" error. When the IIFE runs, it
 *      emits exactly one `📦 [STORAGE] ...` line via the unified
 *      `window.__bootLog` helper.
 *
 * Run with:    node js/storage.tests.js
 *              npm test
 *
 * Uses the same no-deps `SimpleTester` style as
 * js/api.service.tests.js + a vm sandbox to load the literal
 * <script> block from src/utils/Storage.html (the file is a
 * Google Apps-Script-template .html, not a Node-loadable module).
 */

'use strict';

const path = require('path');
const fs = require('fs');
const vm = require('vm');

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — minimal no-deps test runner (mirrors api.service.tests.js
// + MissionWindowServiceTests.js so we don't pull in jest/vitest just for
// this). Each test creates a fresh vm context so localStorage mutations
// don't leak across tests.
// ─────────────────────────────────────────────────────────────────────────

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }

  assert(cond, msg) {
    if (cond) {
      this.passed++;
    } else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }

  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) {
      this.failures.forEach(f => console.log(`  - ${f}`));
      return false;
    }
    return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// localStorage mock + vm sandbox loader
// ─────────────────────────────────────────────────────────────────────────

/**
 * Build a fresh in-memory localStorage mock. The mock matches the
 * Web Storage API contract: getItem returns null (NOT undefined) for
 * missing keys; setItem throws on quota exceeded (callers wrap in
 * try/catch); removeItem silently no-ops on missing keys.
 */
function makeMockLocalStorage() {
  const store = {};
  return {
    getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    // Test-only helpers — NOT part of the Web Storage API.
    _peek: (k) => store[k],
    _has:  (k) => Object.prototype.hasOwnProperty.call(store, k),
    _reset: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
}

/**
 * Build a localStorage mock that throws on every operation — used to
 * pin the Phase 130 PR-N contract that the wrapper never throws to
 * the caller (private-mode / quota-exceeded devices should still work,
 * just silently skip persistence).
 */
function makeBrokenLocalStorage() {
  return {
    getItem: () => { throw new Error('SecurityError: storage access denied'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError: storage access denied'); }
  };
}

/**
 * Load the Storage IIFE into a fresh vm sandbox and return the
 * window.Storage namespace map. Every call gets a fresh context so
 * the globalThis window object doesn't leak between tests.
 *
 * The Storage.html file is a Google Apps-Script-template .html file
 * (not a Node-loadable module). We extract the <script> body, strip
 * the GAS scriptlet template-injection tags defensively, and
 * runInContext with a minimal { window, localStorage, __bootLog }
 * surface. Same
 * vm-sandbox pattern as the globalParseLocationInput test in
 * js/api.service.tests.js.
 */
function loadStorageInSandbox(localStorageMock, bootLog) {
  const projectRoot = path.join(__dirname, '..');
  const src = fs.readFileSync(path.join(projectRoot, 'src/utils/Storage.html'), 'utf8');
  const scriptMatch = src.match(/<script>([\s\S]*?)<\/script>/);
  if (!scriptMatch) throw new Error('Storage.html has no <script> block (file was emptied?)');
  const stripped = scriptMatch[1].replace(/<\?[^>]+>/g, 'null');
  const ctx = vm.createContext({
    window: bootLog ? { __bootLog: bootLog } : {},
    localStorage: localStorageMock
  });
  vm.runInContext(stripped, ctx);
  if (!ctx.window.Storage) throw new Error('Storage IIFE did not set window.Storage (script failed to execute)');
  return ctx.window.Storage;
}

// ─────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // 1. THE key-derivation bug from Phase 128 — setNonStickyHeaders and
  //    nonStickyHeaders MUST read/write the SAME localStorage key
  //    (`agm_stickyHeaders`). The original regex only stripped the
  //    first prefix, so they would have derived different keys and
  //    the user's column-visibility preference would silently never
  //    roundtrip. This is THE regression test that justifies the
  //    iterative-strip rewrite in Phase 130 PR-N.
  await tester.group('Storage.agm — setNonStickyHeaders / nonStickyHeaders share a key (Phase 128 bug)', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    // 1a. setNonStickyHeaders writes to agm_stickyHeaders (NOT
    //     agm_nonStickyHeaders). The set prefix must be stripped AND
    //     the Non prefix must also be stripped.
    Storage.agm.setNonStickyHeaders(true);
    t.assert(ls._peek('agm_stickyHeaders') === 'true',
      'setNonStickyHeaders writes to agm_stickyHeaders (strips BOTH set + Non prefixes)');
    t.assert(ls._has('agm_nonStickyHeaders') === false,
      'setNonStickyHeaders does NOT write to agm_nonStickyHeaders (the old broken key)');

    // 1b. nonStickyHeaders (read) reads from the SAME key.
    t.assert(Storage.agm.nonStickyHeaders() === 'true',
      'nonStickyHeaders reads from agm_stickyHeaders (strips ONLY Non prefix, lands on same key)');

    // 1c. The set/non prefix semantics are preserved: nonStickyHeaders
    //     is a READ, not a write. A regression that confuses the
    //     two would create a phantom key on every call.
    ls._reset();
    const result = Storage.agm.nonStickyHeaders();
    t.assert(result === null,
      'nonStickyHeaders() on empty store returns null (READ semantics)');
    t.assert(ls._has('agm_stickyHeaders') === false,
      'nonStickyHeaders() does NOT write the key on a read call (set vs non/Non semantics preserved)');
  });

  // 2. THE OTHER Phase 128 bug — dismissHint() MUST write the literal
  //    key `emc_hintDismissed = 'true'`, not the algorithm-derived
  //    `emc_dismissHint` (which would silently never exist because
  //    `dismissHint` has no get/set/was/non/is prefix, so the original
  //    regex would have returned undefined and the call would have
  //    been a silent TypeError at the call site).
  await tester.group('Storage.emc — dismissHint command special-case (Phase 128 bug)', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    Storage.emc.dismissHint();
    t.assert(ls._peek('emc_hintDismissed') === 'true',
      "dismissHint writes to emc_hintDismissed (not the algorithm-derived emc_dismissHint) with value 'true'");

    // The read side uses the same key. wasHintDismissed() strips the
    // was prefix to land on HintDismissed, but the COMMAND side
    // (dismissHint) maps to the same key via the explicit commands
    // bag. Without the bag, wasHintDismissed would read from
    // emc_hintDismissed (correct) but dismissHint would write to
    // emc_dismissHint (wrong) — the roundtrip would break.
    t.assert(Storage.emc.wasHintDismissed() === 'true',
      'wasHintDismissed reads the same emc_hintDismissed key that dismissHint wrote');
  });

  // 3. Basic round-trip — setSearch / getSearch on the agm namespace.
  //    The canonical case: simple camelCase verb-prefixed method
  //    names. Pins the algorithm's most common code path.
  await tester.group('Storage.agm — basic get/set round-trip', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    Storage.agm.setSearch('hiking');
    t.assert(ls._peek('agm_search') === 'hiking', 'setSearch writes to agm_search');
    t.assert(Storage.agm.getSearch() === 'hiking', 'getSearch reads from agm_search');

    // Empty initial state.
    t.assert(Storage.agm.getName() === null, 'getName on empty store returns null');
  });

  // 4. Three-prefix stack — isNonStickyHeader strips is + Non, lands
  //    on the singular `stickyHeader` (not `stickyHeaders`). The
  //    iterative-strip must terminate cleanly when no more prefixes
  //    match.
  //
  //    NOTE on singular/plural: setNonStickyHeaders derives
  //    `agm_stickyHeaders` (PLURAL) and isNonStickyHeader derives
  //    `agm_stickyHeader` (SINGULAR). They are intentionally
  //    different keys — the algorithm is mechanical, not semantic.
  //    Real consumers (AllGearManager) only call one of the two
  //    per-row. We do NOT expect them to roundtrip, and we do NOT
  //    pretend they do. The two independent assertions below
  //    protect each contract separately.
  await tester.group('Storage.agm — isNonStickyHeader strips 3 prefixes (is + Non)', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    // 4a. isNonStickyHeader reads from the SINGULAR key. Seed it
    // directly (the algorithm has no singular-setter method to use
    // here — only the PLURAL setNonStickyHeaders exists in the
    // source, and it intentionally writes to a different key).
    ls.setItem('agm_stickyHeader', 'on');
    t.assert(ls._peek('agm_stickyHeader') === 'on',
      'seed lands in agm_stickyHeader (sanity for the read assertion below)');
    t.assert(Storage.agm.isNonStickyHeader() === 'on',
      'isNonStickyHeader derives agm_stickyHeader (SINGULAR — strips is + Non, leaving "StickyHeader")');

    // 4b. Independent: setNonStickyHeaders (PLURAL) writes to a
    // DIFFERENT key. The algorithm is mechanical — no semantic
    // pluralization normalization — so the two methods deliberately
    // land on different keys. Pin both keys to lock the algorithm
    // semantics in place.
    ls._reset();
    Storage.agm.setNonStickyHeaders('on');
    t.assert(ls._peek('agm_stickyHeaders') === 'on',
      'setNonStickyHeaders (PLURAL) writes to agm_stickyHeaders — the algorithm maps SINGULAR/PLURAL to distinct keys by design');
    t.assert(ls._peek('agm_stickyHeader') === undefined,
      'setNonStickyHeaders does NOT write to the singular agm_stickyHeader key (no cross-key pollution — guards against a future regression that double-writes both forms)');
  });

  // 5. camelCase preservation — only the FIRST character is
  //    lowercased; the rest of the key preserves the original case.
  //    So setTableFontSize(14) writes to `agm_tableFontSize`, not
  //    `agm_tablefontsize` or `agm_TableFontSize`. A regression that
  //    calls toLowerCase() on the whole name would silently break
  //    every multi-word preference.
  await tester.group('Storage.agm — setTableFontSize preserves internal camelCase', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    Storage.agm.setTableFontSize(14);
    t.assert(ls._peek('agm_tableFontSize') === '14',
      'setTableFontSize writes to agm_tableFontSize (only FIRST char lowercased)');
    t.assert(Storage.agm.getTableFontSize() === '14',
      'getTableFontSize round-trips the internal-camelCase key (no full-lowercase regression)');
  });

  // 6. Wtype edge case — second char already lowercase. setWtype
  //    strips set → Wtype, then lowercases first char → wtype. So
  //    the key is `agm_wtype` (not `agm_Wtype` or `agm_wType`).
  //    This is a subtle bug surface: a regression that uses
  //    toLowerCase() on the whole name would land on `agm_wtype`
  //    too, but a regression that does charAt(0) + slice(1) on
  //    `Wtype` (where W is the SECOND char, not the first) would
  //    silently mangle the key.
  await tester.group('Storage.agm — setWtype lowercases the post-verb first char only', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    Storage.agm.setWtype('mid');
    t.assert(ls._peek('agm_wtype') === 'mid',
      'setWtype writes to agm_wtype (W is the post-verb first char, not the overall first char)');
  });

  // 7. The was prefix is a READ, not a write. wasHintDismissed()
  //    on an empty store MUST return null (not undefined, not a
  //    phantom write). The set/non/is prefixes also read; the set
  //    prefix is the only one that writes. Pin the asymmetric
  //    verb-to-operation mapping.
  await tester.group('Storage — verb prefix determines read vs write', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    // was, is, non, get are all reads (set is the only write).
    const readMethods = [
      () => Storage.emc.wasHintDismissed(),
      () => Storage.agm.isNonStickyHeader(),
      () => Storage.agm.nonStickyHeaders(),
      () => Storage.agm.getName()
    ];
    readMethods.forEach((call, idx) => {
      const result = call();
      const labels = ['wasHintDismissed', 'isNonStickyHeader', 'nonStickyHeaders', 'getName'];
      t.assert(result === null,
        `${labels[idx]}() on empty store returns null (READ, not a phantom write)`);
    });
    // None of those reads should have written any keys. The mock
    // has its own internal keys (_peek / _has / _reset + the Web
    // Storage API) so we check the user-namespace directly via
    // _has() rather than Object.keys(ls).length.
    t.assert(ls._has('agm_name') === false,
      'read-only verb prefixes do not create phantom keys in localStorage');
  });

  // 8. Method names without a verb prefix return undefined. A
  //    regression that always returned a function (regardless of
  //    prefix) would let typos silently fall through to a phantom
  //    key like `agm_banana`.
  await tester.group('Storage — non-verb method names return undefined', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    t.assert(Storage.agm.banana === undefined,
      'banana (no verb prefix) returns undefined — typos do not silently create phantom keys');
    // 'setGet' would strip to empty (set → Get, get → ''). The
    // algorithm must return undefined here, not a function that
    // writes to `agm_`.
    t.assert(Storage.agm.setGet === undefined,
      'all-verb method names (setGet → empty after stripping) return undefined (no key to derive)');
  });

  // 9. Proxy traps non-string property reads. A regression that
  //    called .toString() on the method name would coerce Symbols
  //    to "Symbol(...)" and might accidentally call localStorage
  //    with that. Pin the guard.
  await tester.group('Storage — proxy only handles string property reads', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    t.assert(Storage.agm[Symbol.toPrimitive] === undefined,
      'Symbol property reads return undefined (proxy does not coerce symbols to localStorage keys)');
    t.assert(Storage.agm[42] === undefined,
      'numeric property reads return undefined (proxy does not coerce numbers to localStorage keys)');
  });

  // 10. All 7 namespaces exposed. A future refactor that drops an
  //     "unused" namespace would silently break the consumer already
  //     coded against it (WindowNetworkMonitorService.mjs is already
  //     coded against .network). Pin the namespace set.
  await tester.group('Storage — all 7 namespaces exposed on window', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    const expectedNamespaces = ['agm', 'emc', 'glm', 'network', 'importState', 'flags', 'gear'];
    expectedNamespaces.forEach(ns => {
      t.assert(typeof Storage[ns] !== 'undefined',
        `Storage.${ns} is exposed (the WindowNetworkMonitorService.mjs consumer is already coded against .network)`);
    });
    // Plus the direct get/set/remove triumvirate for non-namespaced keys.
    t.assert(typeof Storage.get === 'function', 'Storage.get is a function (direct API for non-namespaced keys)');
    t.assert(typeof Storage.set === 'function', 'Storage.set is a function');
    t.assert(typeof Storage.remove === 'function', 'Storage.remove is a function');
  });

  // 11. glm namespace methods. The GearLogicManagerComponent.mjs
  //     consumer is the heaviest user; pins the full set of setters
  //     it depends on.
  await tester.group('Storage.glm — gear-logic-manager setters write to the right keys', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    Storage.glm.setAcc(true);
    Storage.glm.setBottom(true);
    Storage.glm.setShell('mild');
    Storage.glm.setActivity('hiking');
    Storage.glm.setModifiedOnly(false);
    Storage.glm.setStatic(true);

    t.assert(ls._peek('glm_acc') === 'true',          'setAcc writes to glm_acc');
    t.assert(ls._peek('glm_bottom') === 'true',       'setBottom writes to glm_bottom');
    t.assert(ls._peek('glm_shell') === 'mild',        'setShell writes to glm_shell');
    t.assert(ls._peek('glm_activity') === 'hiking',   'setActivity writes to glm_activity');
    t.assert(ls._peek('glm_modifiedOnly') === 'false', 'setModifiedOnly writes to glm_modifiedOnly');
    t.assert(ls._peek('glm_static') === 'true',       'setStatic writes to glm_static');
  });

  // 12. emc.hint-dismissed roundtrip — the GearEditDialog.html
  //     consumer is the heaviest user of emc. Pins the full
  //     dismissHint + wasHintDismissed contract.
  await tester.group('Storage.emc — gear-edit-dialog hint-dismissed roundtrip', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    t.assert(Storage.emc.wasHintDismissed() === null,
      'wasHintDismissed starts as null (hint not yet dismissed)');

    Storage.emc.dismissHint();

    t.assert(Storage.emc.wasHintDismissed() === 'true',
      'after dismissHint, wasHintDismissed returns "true" (the command writes the read-back key)');

    // Idempotency — calling dismissHint twice is a no-op (still 'true').
    Storage.emc.dismissHint();
    t.assert(Storage.emc.wasHintDismissed() === 'true',
      'dismissHint is idempotent — calling twice does not break the round-trip');
  });

  // 13. Direct get/set/remove — used by the 4 remaining bare-
  //     localStorage violators in src/utils/GlobalPreferences.html
  //     and the `td_locale` internationalization key. These bypass
  //     the namespace abstraction entirely.
  await tester.group('Storage — direct get/set/remove for non-namespaced keys', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    Storage.set('td_locale', 'es');
    t.assert(ls._peek('td_locale') === 'es', 'direct Storage.set writes the literal key (no prefix)');
    t.assert(Storage.get('td_locale') === 'es', 'direct Storage.get reads the literal key');

    Storage.remove('td_locale');
    t.assert(ls._has('td_locale') === false, 'direct Storage.remove clears the key');
    t.assert(Storage.get('td_locale') === null, 'get after remove returns null (not undefined)');
  });

  // 14. String coercion — non-string values are coerced via
  //     String(value). Pins the contract so consumers can pass
  //     numbers, booleans, objects, etc. without the wrapper
  //     silently storing [object Object].
  await tester.group('Storage — set coerces non-string values to string', async (t) => {
    const ls = makeMockLocalStorage();
    const Storage = loadStorageInSandbox(ls);

    Storage.agm.setSearch(42);
    t.assert(ls._peek('agm_search') === '42', 'setSearch(42) coerces to "42" (number → string)');

    Storage.glm.setActive(true);
    t.assert(ls._peek('glm_active') === 'true', 'setActive(true) coerces to "true" (boolean → string)');

    // The String() coercion is on the VALUE only, not the KEY. The
    // key derivation algorithm already produces a string, so this
    // is just pinning the call signature.
    Storage.set(123, 'numeric-key-coerced');
    t.assert(ls._peek('123') === 'numeric-key-coerced', 'direct Storage.set coerces numeric key via String() too');
  });

  // 15. localStorage failure is silent — the wrapper MUST NOT
  //     throw to the caller. A regression that drops the try/catch
  //     would surface a red "Communication Failure" overlay on
  //     private-mode / quota-exceeded devices.
  //
  //     The IIFE body itself never calls localStorage.* during
  //     construction (it only defines the Proxy + assigns
  //     window.Storage), so we test the *call sites* (set / get /
  //     remove) which DO hit localStorage. The try/catch in each
  //     method body is what we regression-protect here.
  await tester.group('Storage — localStorage failures are silently caught', async (t) => {
    const brokenLs = makeBrokenLocalStorage();
    const Storage = loadStorageInSandbox(brokenLs);
    let threw = false;

    try { Storage.agm.setSearch('hiking'); } catch (e) { threw = true; }
    t.assert(!threw, 'setSearch on quota-exceeded localStorage does not throw (try/catch around setItem)');

    let readResult;
    threw = false;
    try { readResult = Storage.agm.getSearch(); } catch (e) { threw = true; }
    t.assert(!threw, 'getSearch on broken localStorage does not throw (try/catch around getItem)');
    t.assert(readResult === '',
      'getSearch on broken localStorage returns empty string fallback (matches the spec)');

    threw = false;
    try { Storage.remove('td_locale'); } catch (e) { threw = true; }
    t.assert(!threw, 'direct remove on broken localStorage does not throw (try/catch around removeItem)');
  });

  // 16. Boot log line — the Phase 130 PR-N positive counterpart to
  //     AllGearManager's "is undefined" error. When the IIFE runs,
  //     it emits exactly one 📦 [STORAGE] ... line via window.__bootLog.
  //     A regression that drops the call would leave users without
  //     the at-a-glance confirmation that the wrapper is loaded.
  await tester.group('Storage — boot log line emitted on load', async (t) => {
    const ls = makeMockLocalStorage();
    const bootLogCalls = [];
    loadStorageInSandbox(ls, (stage, msg) => bootLogCalls.push({ stage, msg }));

    t.assert(bootLogCalls.length === 1,
      'Storage IIFE emits exactly 1 boot log line on load (not 0, not many)');
    t.assert(bootLogCalls[0] && bootLogCalls[0].stage === 'STORAGE',
      'boot log stage is "STORAGE" (matches the AllGearManager diagnostic\'s negative counterpart)');
    t.assert(bootLogCalls[0] && /7 namespaces/.test(bootLogCalls[0].msg),
      'boot log message mentions "7 namespaces" so the user can verify the count at a glance');
    t.assert(bootLogCalls[0] && /\.agm/.test(bootLogCalls[0].msg) && /\.gear/.test(bootLogCalls[0].msg),
      'boot log message names the first + last namespace (.agm / .gear) so the user can spot a namespace drop');
  });

  // 17. Boot log gracefully degrades when __bootLog is unavailable.
  //     The Storage IIFE is loaded BEFORE the boot log helper on some
  //     boot paths (defensive ordering in index-shell.html). Pin the
  //     contract that missing __bootLog is a no-op, not a throw.
  await tester.group('Storage — boot log is optional (no __bootLog → no throw)', async (t) => {
    const ls = makeMockLocalStorage();
    let threw = false;
    let Storage;
    try { Storage = loadStorageInSandbox(ls); } catch (e) { threw = true; }
    t.assert(!threw, 'IIFE loads cleanly when window.__bootLog is undefined (defensive typeof guard)');
    t.assert(Storage && typeof Storage.agm !== 'undefined',
      'Storage.agm is still exposed when __bootLog is missing (the boot log is purely additive)');
  });

  // 18. File-level parse guard — mirrors the Phase 14 +
  //     Phase 18.4 parse-guard pattern. Catches orphan-`}` / invalid
  //     syntax regressions that would blank the page with no console
  //     signature. The Storage.html <script> block is a single IIFE,
  //     so a parse failure here is a P0 (every Storage.agm.X() call
  //     fails) but the vm sandbox catches it before the user does.
  await tester.group('Storage — <script> block parses cleanly', async (t) => {
    const projectRoot = path.join(__dirname, '..');
    const src = fs.readFileSync(path.join(projectRoot, 'src/utils/Storage.html'), 'utf8');
    const scriptMatch = src.match(/<script>([\s\S]*?)<\/script>/);
    t.assert(scriptMatch !== null, 'src/utils/Storage.html has a <script> block to parse-guard');

    if (scriptMatch) {
      const stripped = scriptMatch[1].replace(/<\?[^>]+>/g, 'null');
      let parseOk = true;
      let parseErr = null;
      try { new Function(stripped); } catch (e) { parseOk = false; parseErr = e.message; }
      t.assert(parseOk,
        'src/utils/Storage.html <script> block parses via new Function() — caught orphan-`}` regressions like Phase 14. Parse error: ' + (parseErr || 'none'));
    }
  });

  // 19. Index-shell.html include order. Phase 130 PR-N placed the
  //     Storage include BEFORE Component_AllGearManager so the
  //     AllGearManager's defensive `Storage?.agm?.X?.()` calls
  //     resolve to the real wrapper, not to undefined. A future
  //     include-order regression (e.g. someone moves the Storage
  //     include below a consumer for "cleanup") would silently
  //     re-trigger the Phase 128-129 symptom. Pin the include order.
  //
  //     The pin was written against ONE named consumer
  //     (`src/components/AllGearManager`), which the gear-closet
  //     migration retired: that fragment is no longer included by
  //     index-shell.html and is no longer in the builder's FRAGMENTS
  //     (see public-freshness-map.mjs), so asserting its presence
  //     asserted a RETIREMENT as if it were a live contract, and
  //     would have failed forever on a file that is on disk only
  //     deliberately.
  //
  //     The contract is not "Storage before AllGearManager" — it is
  //     "Storage before every classic include that CALLS Storage", so
  //     the rule survives the next migration instead of naming the
  //     next victim. This asserts the general form, and it still
  //     fails if Storage is moved below a real consumer.
  await tester.group('Storage — index-shell.html include order (Storage precedes every classic consumer)', async (t) => {
    const projectRoot = path.join(__dirname, '..');
    const shellSrc = fs.readFileSync(path.join(projectRoot, 'src/views/index-shell.html'), 'utf8');

    // Locate the Storage include. The exact form is
    // `<?!= include('src/utils/Storage'); ?>`.
    const storageIdx = shellSrc.indexOf("include('src/utils/Storage')");
    t.assert(storageIdx !== -1, 'src/views/index-shell.html includes src/utils/Storage');

    // Every include directive, in document order, with its file.
    const includes = [...shellSrc.matchAll(/include\('([^']+)'\)/g)]
      .map((m) => ({ spec: m[1], idx: m.index }));

    /* The consumers are the CLASSIC includes that actually READ `Storage`
       (bare, or via the defensive `Storage?.` form).

       A spec is resolved exactly as `resolveIncludes()` does it: tried AS
       WRITTEN, and only on failure is `.html` appended — it never appends
       `.mjs`. Most specs in the shell are written WITHOUT an extension
       (192 includes, only 2 carrying `.html`), so filtering on a literal
       `.html` suffix found ZERO consumers and would have let the floor
       below pass on a sweep that was looking at nothing. */
    const resolveSpec = (spec) => {
      const asWritten = path.join(projectRoot, spec);
      if (fs.existsSync(asWritten)) return asWritten;
      const withHtml = asWritten + '.html';
      return fs.existsSync(withHtml) ? withHtml : null;
    };
    const consumers = includes.filter((inc) => {
      if (/\.mjs$/.test(inc.spec)) return false;          /* ESM: own scope, own order */
      const file = resolveSpec(inc.spec);
      if (!file) return false;
      let body = '';
      try { body = fs.readFileSync(file, 'utf8'); } catch (_) { return false; }
      return /(^|[^.\w])Storage\s*[?.(]/.test(body);
    });

    t.assert(consumers.length > 0,
      'the sweep found at least one classic consumer of Storage to judge the order against (' + consumers.length + ' found)');
    const late = consumers.filter((c) => c.idx < storageIdx);
    t.assert(late.length === 0,
      'Storage is included BEFORE every classic include that reads it' +
      (late.length ? ' \u2014 ' + late.map((c) => c.spec).join(', ') + ' comes first' : ''));
  });

  return tester.report();
}

runTests().then(ok => process.exit(ok ? 0 : 1));

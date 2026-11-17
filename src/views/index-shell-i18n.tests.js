'use strict';

/**
 * index-shell-i18n.tests.js
 * ===========================
 * Regression gate for the locale-flip widget re-render contract
 * (src/views/index-shell.html → window.globalReapplyI18n).
 *
 * User request: "I change the language of the app but the dashboard's
 * widgets are not updated to the now selected language." The i18n bridge
 * walker re-translates [data-i18n] elements, but widget bodies are baked in
 * at JS render time by each widget's _t() — so a REAL locale flip must also
 * re-mount the dashboard + Active-Trip widget grids via their arrange seams.
 * Routine re-walks (same locale, e.g. after a widget re-render) must NOT
 * re-mount anything — that would thrash the grids on every reapply.
 *
 * The shell block is extracted by marker (not evaluated wholesale — the
 * module block carries imports + DOM bootstrap that a sandbox can't run).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const shell = fs.readFileSync(path.join(ROOT, 'src', 'views', 'index-shell.html'), 'utf8');

const START = 'var _i18nLastLocale = null;';
const END_MARK = '_i18nLastLocale = locale;';

const startIdx = shell.indexOf(START);
const endIdx = shell.indexOf(END_MARK, startIdx);
if (startIdx === -1 || endIdx === -1) {
  throw new Error('index-shell.html: globalReapplyI18n locale-flip block not found (did the i18n seam change?)');
}
// The pass body ends with the closing brace of `_globalReapplyI18nPass`, which
// is a plain `}` at the same indent — NOT the `};` that closes the
// `window.globalReapplyI18n = function () {` wrapper above it.
const passEndIdx = shell.indexOf('\n    }', endIdx);
if (passEndIdx === -1) {
  throw new Error('index-shell.html: could not locate the end of the globalReapplyI18n pass body');
}
const block = shell.slice(startIdx, passEndIdx + '\n    }'.length);

function buildSandbox(initialLocale) {
  const calls = {
    applied: [],
    dashArranges: 0,
    atArranges: 0,
    passes: 0,
    // Ordered event log — the arrange re-mounts must happen BEFORE the
    // [data-i18n] walk so the freshly injected widget DOM is translated in
    // the same pass (user report: trip history / forecast / today's tips
    // stayed English after a switch).
    seq: [],
  };
  let currentLocale = initialLocale;
  // `reentrant` makes the arrange seams call back into globalReapplyI18n,
  // which is the cycle that shipped: globalArrangeDashboardWidgets reaches
  // globalUpdateCanvasTools, which re-entered the walker to translate the
  // category pills it had just injected. Measured on the built app at ~1,400
  // nested passes and a 38.8s frame gap per language switch.
  const sandboxWindow = {
    i18nDict: {},
    globalArrangeDashboardWidgets: () => {
      calls.dashArranges++;
      calls.seq.push('arrange-dash');
      if (calls.reentrant) sandboxWindow.globalReapplyI18n();
    },
    globalArrangeActiveTripWidgets: () => {
      calls.atArranges++;
      calls.seq.push('arrange-at');
      if (calls.reentrant) sandboxWindow.globalReapplyI18n();
    },
  };
  const sandbox = {
    window: sandboxWindow,
    TD_ATTR_BRIDGE_DICT: { en: { foo: 'foo-en' }, es: { foo: 'foo-es' } },
    applyI18nBridge: (_doc, _dict, locale) => { calls.applied.push(locale); calls.seq.push('walk'); },
    tdGetLocale: () => currentLocale,
    document: {},
  };
  vm.createContext(sandbox);
  vm.runInContext(block, sandbox);
  return {
    calls,
    reapply: () => sandboxWindow.globalReapplyI18n(),
    setLocale: (loc) => { currentLocale = loc; },
  };
}

const assert = (cond, label) => {
  if (!cond) throw new Error(label);
};

// 1. First walk (DOMContentLoaded, no prior locale) translates but does NOT
//    re-mount grids — the arrange seams may not exist yet at boot.
{
  const t = buildSandbox('en');
  t.reapply();
  assert(t.calls.applied.length === 1 && t.calls.applied[0] === 'en', 'first walk applies the current locale');
  assert(t.calls.dashArranges === 0 && t.calls.atArranges === 0, 'first (no prior locale) walk must not arrange');
}

// 2. A real locale flip (en → es) re-mounts BOTH widget grids once.
{
  const t = buildSandbox('en');
  t.reapply(); // boot walk
  t.calls.seq.length = 0; // observe only the flip
  t.setLocale('es');
  t.reapply();
  assert(t.calls.applied[t.calls.applied.length - 1] === 'es', 'flip applies the new locale');
  assert(t.calls.dashArranges === 1, 'locale flip re-arranges the dashboard grid exactly once');
  assert(t.calls.atArranges === 1, 'locale flip re-arranges the Active Trip grid exactly once');
  // ORDER: both arranges run BEFORE the walk, so the widget DOM they inject is
  // translated in the same pass (not left with the build-time locale).
  assert(t.calls.seq.join(',') === 'arrange-dash,arrange-at,walk',
    'arrange re-mounts run before the [data-i18n] walk (got ' + t.calls.seq.join(',') + ')');
}

// 3. Routine re-walks with the SAME locale (widget re-render, category-pill
//    rebuild, panel scoped reapply) must NOT re-mount the grids.
{
  const t = buildSandbox('en');
  t.reapply(); // boot walk
  t.reapply();
  t.reapply();
  assert(t.calls.dashArranges === 0 && t.calls.atArranges === 0, 'same-locale re-walks must not arrange');
  t.setLocale('es');
  t.reapply();
  assert(t.calls.dashArranges === 1 && t.calls.atArranges === 1, 'flip after same-locale re-walks arranges once');
  t.reapply(); // still es
  assert(t.calls.dashArranges === 1 && t.calls.atArranges === 1, 'repeated same-locale re-walk after flip does not arrange again');
}

// 4. Flip back to en arranges again (round-trip keeps widgets in sync).
{
  const t = buildSandbox('en');
  t.reapply();
  t.setLocale('es');
  t.reapply();
  t.setLocale('en');
  t.reapply();
  assert(t.calls.dashArranges === 2 && t.calls.atArranges === 2, 'each real flip (en→es→en) re-arranges both grids');
}

// 5. THE CYCLE. An arrange seam that re-enters globalReapplyI18n (the shipped
//    globalUpdateCanvasTools/atUpdateCanvasTools pill rebuild did exactly this)
//    must NOT start another pass. Without the re-entrancy guard the pass count
//    grows without bound: ~1,400 nested passes and a 38.8s frame gap per
//    language switch on the built app.
{
  const t = buildSandbox('en');
  t.reapply();                       // boot walk
  t.calls.applied.length = 0;
  t.setLocale('es');
  t.calls.reentrant = true;
  t.reapply();                       // the flip, with both seams calling back
  assert(t.calls.applied.length === 1,
    'a locale flip runs the walker exactly ONCE even when the arrange seams re-enter it (got '
      + t.calls.applied.length + ')');
  assert(t.calls.applied[0] === 'es', 'the single pass applies the new locale');
  assert(t.calls.dashArranges === 1 && t.calls.atArranges === 1,
    'the re-entrant call does not re-run the arrange fan-out either');
}

// 6. The guard must not leak: a routine re-walk after a re-entrant one still
//    works, so a swallowed early-return cannot silently disable translation.
{
  const t = buildSandbox('en');
  t.reapply();
  t.setLocale('es');
  t.calls.reentrant = true;
  t.reapply();
  t.calls.applied.length = 0;
  t.calls.reentrant = false;
  t.reapply();                       // routine same-locale re-walk afterwards
  assert(t.calls.applied.length === 1 && t.calls.applied[0] === 'es',
    'the guard releases after the pass completes (a later re-walk still walks)');
}

// 7. Guard state is released even when the pass THROWS — otherwise one failed
//    walk would permanently disable i18n for the session.
{
  const calls = { applied: [] };
  let locale = 'en';
  let boom = true;
  const w = {
    i18nDict: {},
    globalArrangeDashboardWidgets: () => {},
    globalArrangeActiveTripWidgets: () => {},
  };
  const sb = {
    window: w,
    TD_ATTR_BRIDGE_DICT: { en: {}, es: {} },
    applyI18nBridge: () => {
      if (boom) { boom = false; throw new Error('walk failed'); }
      calls.applied.push('ok');
    },
    tdGetLocale: () => locale,
    document: {},
  };
  vm.createContext(sb);
  vm.runInContext(block, sb);
  let threw = false;
  try { w.globalReapplyI18n(); } catch (e) { threw = true; }
  assert(threw, 'a failing walk propagates its error');
  w.globalReapplyI18n();              // must not be short-circuited by a stale guard
  assert(calls.applied.length === 1,
    'the guard is released when the pass throws (i18n is not permanently disabled)');
}

// 8. The shell loads the canonical sun/advice engine (user report 2026-11-17:
//    the trip log had no Dusk or recommended depart/return rows). Its consumers
//    read window.TripTimeAdvisor, which no include ever loaded — the global was
//    simply absent. It must load as a MODULE (no new classic executable) and
//    after EffortGrade, whose effort grade sizes the depart buffer.
{
  const eff = shell.indexOf('<script type="module" src="/js/services/EffortGrade.mjs"></script>');
  const ta = shell.indexOf('<script type="module" src="/js/utils/TripTimeAdvisor.mjs"></script>');
  assert(eff !== -1 && ta !== -1 && ta > eff,
    'the shell loads TripTimeAdvisor as a module after EffortGrade');
  assert(shell.indexOf('<script src="/js/utils/TripTimeAdvisor.mjs">') === -1,
    'and not as a classic script (no new GAS-style executable)');
}

console.log('index-shell-i18n.tests.js: locale-flip widget re-render contract passed');

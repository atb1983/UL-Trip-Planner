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
// Close the assignment: `window.globalReapplyI18n = function () { ... };`
const closeIdx = shell.indexOf('};', endIdx);
if (closeIdx === -1) {
  throw new Error('index-shell.html: could not locate the end of the globalReapplyI18n assignment');
}
const block = shell.slice(startIdx, closeIdx + 2);

function buildSandbox(initialLocale) {
  const calls = {
    applied: [],
    dashArranges: 0,
    atArranges: 0,
  };
  let currentLocale = initialLocale;
  const sandboxWindow = {
    i18nDict: {},
    globalArrangeDashboardWidgets: () => { calls.dashArranges++; },
    globalArrangeActiveTripWidgets: () => { calls.atArranges++; },
  };
  const sandbox = {
    window: sandboxWindow,
    TD_ATTR_BRIDGE_DICT: { en: { foo: 'foo-en' }, es: { foo: 'foo-es' } },
    applyI18nBridge: (_doc, _dict, locale) => { calls.applied.push(locale); },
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
  t.setLocale('es');
  t.reapply();
  assert(t.calls.applied[t.calls.applied.length - 1] === 'es', 'flip applies the new locale');
  assert(t.calls.dashArranges === 1, 'locale flip re-arranges the dashboard grid exactly once');
  assert(t.calls.atArranges === 1, 'locale flip re-arranges the Active Trip grid exactly once');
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

console.log('index-shell-i18n.tests.js: locale-flip widget re-render contract passed');

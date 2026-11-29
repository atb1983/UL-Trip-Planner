/**
 * env-locale-refresh.tests.js — the designer's own words follow the language.
 * ========================================================================
 *
 * User report 2026-11-29 ("translate"): a Spanish designer showed the shell's
 * translated markup ("Ahora", "Viaje", "Amanecer") beside English text this
 * view computes itself — "Darkness left", "Waning Gibbous", "Bright moonlight
 * — carry a headlamp.", "Open lunar forecast", and day chips that said "Sun" /
 * "Day 1 · Sun Nov 29" in every language.
 *
 * Two causes, one test each:
 *   1. The chips' weekday/month came from the English arrays with no locale in
 *      the path — they could never translate.
 *   2. Everything resolved through `__tripDesignerLocale` is baked in at render
 *      time and is NOT `[data-i18n]`-walkable, so a language flip left it in
 *      the old language until a full reload. The shell publishes
 *      `td:locale-changed`; the designer now listens and re-renders.
 *
 * Run: node js/views/trip-designer/env-locale-refresh.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DESIGNER_DIR = __dirname;

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) { passed++; return; }
  failed++;
  console.log('  \u2717 ' + label);
}

function readSrc(name) {
  return fs.readFileSync(path.join(DESIGNER_DIR, name), 'utf8');
}

function stripImports(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function loadRenderers(locale) {
  const win = { __tripDesignerLocale: locale };
  win.window = win;
  const sandbox = {
    console,
    window: win,
    document: { querySelector() { return null; }, createElement() { return {}; } },
    Date, Math, JSON, isNaN, isFinite, parseInt, parseFloat,
    String, Number, Object, Array, RegExp, Error, setTimeout, clearTimeout
  };
  sandbox.globalThis = sandbox;
  sandbox.TD_ENV_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  sandbox.TD_ENV_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripImports(readSrc('renderers.mjs')), ctx);
  return ctx;
}

// ── 1. The chip's own words are locale words ──────────────────────────────
// 2026-11-29 is a Sunday, the day the report's first chip showed.
{
  const en = loadRenderers('en');
  const es = loadRenderers('es');
  const day = vm.runInContext('new Date(2026, 10, 29)', en);

  const enWord = vm.runInContext('_tdEnvDayWord', en)(day);
  const esWord = vm.runInContext('_tdEnvDayWord', es)(day);
  assert(enWord === 'Sun', 'en: the chip still says the short weekday (got ' + enWord + ')');
  assert(/^dom/.test(esWord) && esWord.length <= 4,
    'es: the chip says the Spanish weekday, one word and no trailing dot (got ' + esWord + ')');

  const enAria = vm.runInContext('_tdEnvDateWords', en)(day);
  const esAria = vm.runInContext('_tdEnvDateWords', es)(day);
  assert(/Sun/.test(enAria) && /Nov/.test(enAria) && /29/.test(enAria),
    'en: the accessible date reads Sun · Nov · 29 (got ' + enAria + ')');
  assert(/nov/i.test(esAria) && /29/.test(esAria),
    'es: the accessible date is Spanish (got ' + esAria + ')');

  const renderersSrc = readSrc('renderers.mjs');
  assert(/_dayAria = _dayNo \+ ' \\u00B7 ' \+ _tdEnvDateWords\(d\)/.test(renderersSrc)
    && /nameSpan\.textContent = _tdEnvDayWord\(d\)/.test(renderersSrc)
    && /_tdEnvDayWord\(dt\)/.test(renderersSrc),
    'the day strip, its aria/title and the band caption read the locale-aware helpers');
}

// ── 2. A language flip re-renders what this view built in JS ──────────────
{
  const mountSrc = readSrc('mount.mjs');
  assert(/addEventListener\('td:locale-changed'/.test(mountSrc),
    'the designer listens for the shell\u2019s td:locale-changed');
  assert(/window\.__tripDesignerLocale = next/.test(mountSrc),
    'and moves its private locale, which tdI18nText/tdResolveBadgeText read');
  assert(/tdRefreshEnvironmentPreview\(null\)/.test(mountSrc),
    'and re-renders the conditions card (strip, sun and lunar copy) in the new language');
  assert(/_tdLocaleListenerBound/.test(mountSrc),
    'bound once per page, not once per mount (no listener pile-up)');
}

// ── 3. Attribute-only copy carries its own hook ──────────────────────────
{
  const stateSrc = readSrc('state.mjs');
  assert(/id="td-env-lunar-open"[^>]*data-i18n-aria-label="designer\.env\.lunar\.open"/.test(stateSrc),
    'the lunar button\u2019s aria-label is walkable (a text hook alone cannot translate an attribute)');
  const inspectorSrc = readSrc('inspector.mjs');
  assert(/tdResolveBadgeText\('lunar\.phase\.' \+ String\(moon\.phaseName/.test(inspectorSrc),
    'the moon marker\u2019s tooltip names its phase through the lunar.phase.* keys');
}

console.log('\nenv-locale-refresh.tests.js: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
  console.log('FAIL');
  process.exit(1);
}
console.log('ALL PASS');

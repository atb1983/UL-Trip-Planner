/**
 * presets-i18n.tests.js — the suggested row's personalized chips are COPY, not
 * data left in English.
 *
 * The per-activity idea templates in presets.mjs are authored in English
 * because they are ranked and rotated as data. Their names and theme words
 * reach the chip title, the caption and the info popover, so they resolve
 * through the flat catalog. Both callers guarded a localizer that was never
 * defined, so a Spanish row dealt "Easy Walk · Caminar · 2-3h" (user report
 * 2026-11-27).
 *
 * This checks the CONTRACT between presets.mjs and the catalog: every slug the
 * maps point at exists in BOTH locales, the English value is the authored
 * template text (so an English row is unchanged), the Spanish value differs
 * (nothing untranslated slips through), and unknown text passes through.
 *
 * Run: node js/views/trip-designer/presets-i18n.tests.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let passed = 0;
const failures = [];
function ok(cond, label) {
  if (cond) { passed += 1; return true; }
  failures.push(label);
  console.log('  \u2717 ' + label);
  return false;
}

const ROOT = path.join(__dirname, '..', '..', '..');
const PRESETS_SRC = fs.readFileSync(path.join(__dirname, 'presets.mjs'), 'utf8');

// The canonical catalog is an ES module; run it in a vm with the default
// export published on the sandbox so both locales are readable here.
const DICT_SRC = fs.readFileSync(path.join(ROOT, 'js', 'i18n-dict.mjs'), 'utf8')
  .replace(/^export default .*$/m, '')
  + '\n;globalThis.__DICT = TD_ATTR_BRIDGE_DICT;';
const dictSandbox = {};
vm.createContext(dictSandbox);
vm.runInContext(DICT_SRC, dictSandbox, { filename: 'i18n-dict.mjs' });
const DICT = dictSandbox.__DICT;

function loadPresets(locale) {
  const sandbox = {
    console,
    Date,
    JSON,
    Number,
    String,
    Object,
    Array,
    Math,
    setTimeout,
    clearTimeout
  };
  sandbox.window = { localStorage: null };
  sandbox.globalThis = sandbox;
  sandbox.document = {
    createElement() {
      return {
        className: '', textContent: '', type: '', style: {},
        appendChild() {}, addEventListener() {}, setAttribute() {},
        classList: { add() {}, remove() {}, contains() { return false; } }
      };
    },
    querySelector() { return null; }
  };
  // The ONE lookup the localizer may use — the same helper the app calls.
  sandbox.tdI18nText = function (key, fallback) {
    const block = DICT[locale] || {};
    const v = block[key];
    return (typeof v === 'string') ? v : fallback;
  };
  vm.createContext(sandbox);
  vm.runInContext(PRESETS_SRC, sandbox, { filename: 'presets.mjs' });
  return sandbox;
}

const en = loadPresets('en');
const es = loadPresets('es');

// ── every slug the maps point at exists in both locales ─────────────────────
{
  ok(en.TD_PRESET_TEMPLATE_SLUGS && typeof en._tdLocalizePresetTemplateText === 'function',
    'the seam the callers guard actually exists');

  const templateNames = Object.keys(en.TD_PRESET_TEMPLATE_SLUGS);
  ok(templateNames.length >= 30,
    'every authored template has a slug (found ' + templateNames.length + ')');

  const missing = [];
  const untranslated = [];
  const mismatched = [];
  templateNames.forEach(function (name) {
    const slug = en.TD_PRESET_TEMPLATE_SLUGS[name];
    const key = 'designer.preset.template.' + slug;
    const enText = DICT.en && DICT.en[key];
    const esText = DICT.es && DICT.es[key];
    if (typeof enText !== 'string' || typeof esText !== 'string') { missing.push(key); return; }
    // The map key IS the authored English name: a typo here would silently
    // leave that chip in English.
    if (String(enText).toLowerCase() !== name) mismatched.push(key + ' ("' + enText + '" vs "' + name + '")');
    if (enText === esText) untranslated.push(key);
  });
  ok(missing.length === 0, 'every template slug has EN + ES copy (missing: ' + missing.join(', ') + ')');
  ok(mismatched.length === 0, 'each slug names its authored template (got: ' + mismatched.join('; ') + ')');
  ok(untranslated.length === 0, 'and carries a Spanish value that differs (same: ' + untranslated.join(', ') + ')');
}

// ── theme words, the other half of the caption ──────────────────────────────
{
  const themes = Object.keys(en.TD_PRESET_THEME_SLUGS);
  ok(themes.length >= 25, 'theme words are mapped too (found ' + themes.length + ')');
  const missing = [];
  const untranslated = [];
  const mismatched = [];
  themes.forEach(function (word) {
    const slug = en.TD_PRESET_THEME_SLUGS[word];
    const key = 'designer.preset.theme.' + slug;
    const enText = DICT.en && DICT.en[key];
    const esText = DICT.es && DICT.es[key];
    if (typeof enText !== 'string' || typeof esText !== 'string') { missing.push(key); return; }
    if (String(enText).toLowerCase() !== word) mismatched.push(key + ' ("' + enText + '" vs "' + word + '")');
    if (enText === esText) untranslated.push(key);
  });
  ok(missing.length === 0, 'every theme slug has EN + ES copy (missing: ' + missing.join(', ') + ')');
  ok(mismatched.length === 0, 'each theme slug names its authored word (got: ' + mismatched.join('; ') + ')');
  ok(untranslated.length === 0, 'and carries a Spanish value that differs (same: ' + untranslated.join(', ') + ')');
}

// ── what a Spanish chip shows, and what English keeps ──────────────────────
{
  const walk = es._tdLocalizePresetTemplateText('Easy Walk', 'Easy');
  ok(walk.name === 'Paseo fácil' && walk.theme === 'Fácil',
    'a Spanish row reads "Paseo fácil" with the theme "Fácil" (got ' + JSON.stringify(walk) + ')');

  const weekend = es._tdLocalizePresetTemplateText('Weekend Walk', 'Weekend');
  ok(weekend.name === 'Paseo de fin de semana' && weekend.theme === 'Fin de semana',
    'and a weekend walk says so in Spanish (got ' + JSON.stringify(weekend) + ')');

  const hike = es._tdLocalizePresetTemplateText('Summit Hike', 'Summit');
  ok(hike.name === 'Senderismo a la cima' && hike.theme === 'Cima',
    'a summit hike too (got ' + JSON.stringify(hike) + ')');

  const run = es._tdLocalizePresetTemplateText('5K Run', '5K');
  ok(run.name === 'Carrera de 5K' && run.theme === '5 km',
    'a 5K run reads naturally in Spanish (got ' + JSON.stringify(run) + ')');

  const english = en._tdLocalizePresetTemplateText('Easy Walk', 'Easy');
  ok(english.name === 'Easy Walk' && english.theme === 'Easy',
    'an English row is unchanged by the seam');

  const own = es._tdLocalizePresetTemplateText('My Own Trip', 'Other');
  ok(own.name === 'My Own Trip' && own.theme === 'Other',
    'a name the catalog does not know (the user\'s own trip) passes through');
}

// ── the popover label takes exactly one colon ──────────────────────────────
{
  // The designer's own nested dict stores these labels WITH their colon and
  // space ('Viaje: '); the dynamic chips append ': ' themselves, which printed
  // "Viaje: : Último viaje" on every row (user report 2026-11-27).
  const colonStyle = loadPresets('es');
  colonStyle.tdI18nText = function (key, fallback) {
    return key === 'designer.preset.info.trip' ? 'Viaje: ' : fallback;
  };
  ok(colonStyle._tdPresetInfoLabel('designer.preset.info.trip', 'Trip') === 'Viaje',
    'a label that carries its own colon is stripped before the value is appended');

  const flatStyle = loadPresets('es');
  flatStyle.tdI18nText = function (key, fallback) {
    return key === 'designer.preset.info.pack' ? 'Mochila' : fallback;
  };
  ok(flatStyle._tdPresetInfoLabel('designer.preset.info.pack', 'Pack') === 'Mochila',
    'a label without one is left alone');

  ok(flatStyle._tdPresetInfoLabel('designer.preset.info.notInCatalog', 'Theme') === 'Theme',
    'a key the catalog does not hold falls back to the English label');
}

console.log('\npresets-i18n: ' + passed + '/' + (passed + failures.length));
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('presets-i18n: all assertions passed');

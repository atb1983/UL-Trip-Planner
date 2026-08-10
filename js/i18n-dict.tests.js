/**
 * Tests for js/i18n-dict.mjs — the i18n catalog source-of-truth.
 *
 * CJS test file using dynamic `import()` to load the ESM module (same
 * pattern as js/DesignTokens.tests.js). Enforces the documented dict
 * contract: flat keys under each locale sub-object, string values, and
 * identical key sets across `en` and `es` (the walker falls back to `en`
 * for a missing key, and to the raw key as a last resort, so key drift
 * between locales is a real runtime defect worth gating).
 */

'use strict';

const { pathToFileURL } = require('url');
const path = require('path');

(async () => {
  let passed = 0;
  let failed = 0;
  const failures = [];

  function ok(cond, msg) {
    if (cond) {
      passed++;
      console.log('  ✓', msg);
    } else {
      failed++;
      failures.push(msg);
      console.error('  ✗', msg);
    }
  }

  try {
    const mod = await import(pathToFileURL(path.join(__dirname, 'i18n-dict.mjs')).href);
    const dict = mod.default;

    ok(dict && typeof dict === 'object', 'module exports the dict object');
    ok(dict.en && typeof dict.en === 'object', 'en locale object exists');
    ok(dict.es && typeof dict.es === 'object', 'es locale object exists');

    const enKeys = Object.keys(dict.en);
    const esKeys = Object.keys(dict.es);

    ok(enKeys.length > 0, `en has keys (${enKeys.length})`);
    ok(esKeys.length > 0, `es has keys (${esKeys.length})`);

    // Key parity — the documented invariant.
    const missingInEs = enKeys.filter((k) => !(k in dict.es));
    const missingInEn = esKeys.filter((k) => !(k in dict.en));
    ok(missingInEs.length === 0, `every en key exists in es (missing: ${missingInEs.join(', ') || 'none'})`);
    ok(missingInEn.length === 0, `every es key exists in en (missing: ${missingInEn.join(', ') || 'none'})`);

    // All values are non-empty strings in both locales.
    const badValues = [];
    for (const locale of ['en', 'es']) {
      for (const [key, value] of Object.entries(dict[locale])) {
        if (typeof value !== 'string' || value.trim() === '') {
          badValues.push(`${locale}.${key}=${JSON.stringify(value)}`);
        }
      }
    }
    ok(badValues.length === 0, `all dict values are non-empty strings (bad: ${badValues.length})`);

    // Placeholder consistency: values that interpolate {count}/{proCount}
    // should use them in both locales so neither language shows raw tokens.
    const placeholders = ['{count}', '{proCount}'];
    const placeholderDrift = [];
    for (const placeholder of placeholders) {
      for (const key of enKeys) {
        const enHas = dict.en[key].includes(placeholder);
        const esHas = (dict.es[key] || '').includes(placeholder);
        if (enHas !== esHas) placeholderDrift.push(`${key} (${placeholder}): en=${enHas} es=${esHas}`);
      }
    }
    ok(placeholderDrift.length === 0, `placeholder usage matches across locales (drift: ${placeholderDrift.length})`);

    // Spot-check a few stable keys in both locales.
    for (const key of ['dashboard.hero.toggle.details', 'panel.savedRoutes.use', 'journal.startWriting']) {
      ok(typeof dict.en[key] === 'string' && dict.en[key].trim() !== '' && typeof dict.es[key] === 'string' && dict.es[key].trim() !== '',
        `spot-check key exists in both locales: ${key}`);
    }

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) {
      console.log('\nFailures:');
      failures.forEach((f) => console.log('  -', f));
      process.exit(1);
    }
  } catch (err) {
    console.error('\n✗ Test harness crashed:', err.message);
    console.error(err.stack);
    process.exit(1);
  }
})();

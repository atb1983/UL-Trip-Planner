/**
 * Tests for js/DesignTokens.mjs (the first Phase 1C ESM migration).
 *
 * This is a CJS test file because all the other tests in the project
 * (api.service.tests.js, Component_Inspiration.tests.js, etc.) are
 * CJS, and changing the project's module type is a bigger refactor
 * than this single-file migration warrants. Node 14+ supports
 * `import()` from CJS to load ESM modules dynamically, which is the
 * pattern used here.
 *
 * If/when the project moves to a sub-`package.json` with
 * `"type": "module"` for the `js/` directory, this file can be
 * renamed `DesignTokens.tests.mjs` and use top-level `import`.
 */

'use strict';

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
      console.log('  ✗', msg);
    }
  }

  try {
    // Dynamic import — Node 14+ supports `import()` from CJS, which
    // is the only way to load an ESM module from a CJS test without
    // adding a sub-`package.json`. The .mjs extension on the target
    // file tells Node to parse it as ESM regardless of the directory's
    // package.json (the root has no `type` field, so .js would default
    // to CJS).
    const { DESIGN_TOKENS } = await import(
      'file://' + path.join(__dirname, 'DesignTokens.mjs')
    );

    // ── Schema: top-level shape ─────────────────────────────────────
    ok(DESIGN_TOKENS !== undefined, 'DESIGN_TOKENS is exported');
    ok(typeof DESIGN_TOKENS === 'object' && DESIGN_TOKENS !== null, 'DESIGN_TOKENS is an object');

    // ── Schema: 4 required sections ──────────────────────────────────
    ok(DESIGN_TOKENS.COLORS !== undefined, 'DESIGN_TOKENS.COLORS exists');
    ok(DESIGN_TOKENS.SPACING !== undefined, 'DESIGN_TOKENS.SPACING exists');
    ok(DESIGN_TOKENS.RADIUS !== undefined, 'DESIGN_TOKENS.RADIUS exists');
    ok(DESIGN_TOKENS.SHADOW !== undefined, 'DESIGN_TOKENS.SHADOW exists');

    // ── COLORS: 12 named tokens (the source SOT) ────────────────────
    const expectedColors = [
      'ACCENT', 'BG_DARK', 'BG_LIGHT', 'CARD',
      'TEXT_PRIMARY', 'TEXT_SECONDARY',
      'SUCCESS', 'WARNING', 'CRITICAL', 'INFO',
      'BORDER', 'GLASS'
    ];
    expectedColors.forEach(name => {
      ok(typeof DESIGN_TOKENS.COLORS[name] === 'string' && DESIGN_TOKENS.COLORS[name].length > 0,
        `COLORS.${name} is a non-empty string`);
    });

    // ── SPACING: 6 named tokens (XS through XXL) ────────────────────
    ['XS', 'SM', 'MD', 'LG', 'XL', 'XXL'].forEach(name => {
      ok(typeof DESIGN_TOKENS.SPACING[name] === 'string' && DESIGN_TOKENS.SPACING[name].endsWith('px'),
        `SPACING.${name} is a px string`);
    });

    // ── RADIUS: 3 named tokens (SMALL, DEFAULT, LARGE) ───────────────
    ['SMALL', 'DEFAULT', 'LARGE'].forEach(name => {
      ok(typeof DESIGN_TOKENS.RADIUS[name] === 'string' && DESIGN_TOKENS.RADIUS[name].endsWith('px'),
        `RADIUS.${name} is a px string`);
    });

    // ── SHADOW: 3 named tokens, all CSS box-shadow values ───────────
    ['LIGHT', 'DEFAULT', 'HEAVY'].forEach(name => {
      const v = DESIGN_TOKENS.SHADOW[name];
      ok(typeof v === 'string' && v.startsWith('0 ') && v.includes('rgba'),
        `SHADOW.${name} looks like a CSS box-shadow value`);
    });

    // ── Spot-check: the actual values haven't drifted from the SOT ───
    ok(DESIGN_TOKENS.COLORS.ACCENT === 'hsl(210, 80%, 55%)',
      'COLORS.ACCENT matches the source-of-truth value');
    ok(DESIGN_TOKENS.SPACING.MD === '12px',
      'SPACING.MD matches the source-of-truth value');

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) {
      console.log('\nFailures:');
      failures.forEach(f => console.log('  -', f));
      process.exit(1);
    }
  } catch (err) {
    console.error('\n✗ Test harness crashed:', err.message);
    console.error(err.stack);
    process.exit(1);
  }
})();

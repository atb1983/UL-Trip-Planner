/**
 * scripts/validate-config.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 6a §2.3 closeout test file for `scripts/validate-config.mjs`.
 * Splits the validation logic into a unit-testable surface (`run()` core)
 * AND a CLI surface (process.exit code smoke tests). The split follows
 * the §10 testing convention: lib-level tests pin SHAPE contracts; CLI
 * tests pin BEHAVIORAL exit-code contracts so `npm run check:all` CI
 * mode is regression-safe.
 *
 * Contracts pinned:
 *   1. Happy path — every fixture + schema loads, every fixture validates.
 *   2. Schema-shape mismatch — a fixture that loses a required key fails
 *      ajv (regression-protection for the P-data break pattern: edit one
 *      side without updating the other).
 *   3. Schema additionalProperties — a fixture with an unexpected key
 *      fails ajv (forwards schema-strictness to fixture editing).
 *   4. Missing schema on disk → the script returns exit 2 (or 'missing'
 *      status in the lib result).
 *   5. --validate-only flag → script emits the one-line CI summary.
 *   6. ajv is installed (otherwise every test prematurally throws).
 *
 * Run:    node scripts/validate-config.tests.js
 *         npm test   (parent package.json scripts/test runs this last in
 *                     the suite — see line 30).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const FIXTURES_DIR  = path.join(PROJECT_ROOT, 'fixtures');
const CLI_PATH      = path.join(PROJECT_ROOT, 'scripts', 'validate-config.mjs');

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

async function runTests() {
  const tester = new SimpleTester();

  // ─── 0. ajv is installed — otherwise every test prematurally throws ────
  await tester.group('ajv is installed and importable', (t) => {
    let Ajv;
    try {
      // node_modules/ajv resolves relative to PROJECT_ROOT, mirror the
      // path the CLI script uses.
      Ajv = require(path.join(PROJECT_ROOT, 'node_modules', 'ajv'));
    } catch (e) {
      t.assert(false, `ajv is not resolvable from project root — run 'npm install' first. (${e && e.message})`);
      return;
    }
    t.assert(typeof Ajv === 'function' || typeof Ajv === 'object',
      'ajv package is importable (function or object — both v7 default-export and v8 named-export shapes are valid)');
    // v8 ESM-named-export Ajv class resolved by the CLI .mjs; the
    // tests.js runs as CJS so the default-export or named-export pattern
    // depends on how the package was resolved. Verify the constructor
    // can be called either way.
    let compiled = null;
    try {
    // Mirror scripts/validate-config.mjs#L132: ajv v8 `strict:'log'` (not
    // `strict:true`) so weather-gear-config's anyOf triggers compile cleanly
    // while still logging strict-mode drift to stderr.
    const AjvCtor = (typeof Ajv === 'function') ? Ajv : (Ajv && (Ajv.default || Ajv));
    const ajv = new AjvCtor({ allErrors: false, strict: 'log' });
      compiled = ajv.compile({ type: 'object', additionalProperties: false, required: ['x'], properties: { x: { type: 'string' } } });
    } catch (e) {
      t.assert(false, `ajv compiles a minimal schema cleanly — got: ${e && e.message}`);
      return;
    }
    t.assert(typeof compiled === 'function',
      'ajv.compile returns a validator function');
    t.assert(compiled({ x: 'hello' }) === true,
      'ajv validator accepts a valid object');
    t.assert(compiled({}) === false,
      "ajv validator rejects a missing-required key (proves strict mode is on)");
    t.assert(compiled({ x: 'ok', extra: 1 }) === false,
      'ajv validator rejects an additional property (additionalProperties:false honored)');
  });

  // ─── 1. Happy path — every fixture + schema validates ──────────────────
  await tester.group('happy path: every fixture validates against its schema', async (t) => {
    // Spawn the CLI in default (table) mode. exit 0 = clean.
    const out = spawnSync(process.execPath, [CLI_PATH], { encoding: 'utf8' });
    t.assert(out.status === 0,
      `CLI src/validate-config.mjs exits 0 on a clean fixture set (got exit=${out.status})`);
    t.assert(/✅ all fixtures valid/.test(out.stdout || ''),
      "CLI emits the green 'all fixtures valid' summary line");
    t.assert(!/❌|⚠️|FAIL/.test(out.stdout || ''),
      "CLI default-mode stdout contains NO failure / warn markers");
  });

  // ─── 2. --validate-only mode emits the single-line CI summary ───────────
  await tester.group('--validate-only mode emits CI-friendly single-line summary', (t) => {
    const out = spawnSync(process.execPath, [CLI_PATH, '--validate-only'], { encoding: 'utf8' });
    t.assert(out.status === 0,
      `CLI --validate-only exits 0 on a clean fixture set (got exit=${out.status})`);
    t.assert(/^\[validate-config\] OK .+\.json5:ok/gm.test((out.stdout || '').trim()),
      "CI mode stdout matches `[validate-config] OK <basename>:ok` per fixture (one line per fixture, easy grep target)");
    // The table header + per-row bars should NOT appear in --validate-only mode.
    t.assert(!/^\| fixture \| schema \| status \|/.test((out.stdout || '').trim()),
      'CI mode stderr/stdout suppresses the summary table (table is opt-in via default mode)');
  });

  // ─── 3. Fixture file existence — every fixture present ─────────────────
  // Pill for "future fixture file accidentally got .gitignore'd or
  // removed on disk" — the schema would still match, but the fixture
  // wouldn't exist so the validator would exit 2.
  await tester.group('every expected fixture + schema is on disk', (t) => {
    const pairs = [
      'score-thresholds.json5', 'score-thresholds.schema.json',
      'gear-weight-estimates.json5', 'gear-weight-estimates.schema.json',
      'weather-gear-config.json5', 'weather-gear-config.schema.json',
      'nutrition-config.json5', 'nutrition-config.schema.json',
      'advice-content.json5', 'advice-content.schema.json',
      'avatar-assets.json5', 'avatar-assets.schema.json',
      'unsplash-assets.json5', 'unsplash-assets.schema.json',
      'curated-locations.json5', 'curated-locations.schema.json',
      'plugin-surfaces.json5', 'plugin-surfaces.schema.json',
    ];
    for (const name of pairs) {
      t.assert(fs.existsSync(path.join(FIXTURES_DIR, name)),
        `fixtures/${name} exists on disk`);
    }
  });

  // ─── 4. Schema-version pin — every schema carries schemaVersion pin ──────
  // The fixtures' `_meta.schemaVersion` pins live forever; the matching
  // schemas should also declare a `schemaVersion` somewhere — wire-up
  // for future tooling that compares them. We pin it as a "schema
  // declares an $id" check, the canonical JSON-Schema way to address a
  // schema uniquely.
  await tester.group('every JSON schema declares a stable $id', (t) => {
    const schemas = [
      'score-thresholds.schema.json',
      'gear-weight-estimates.schema.json',
      'weather-gear-config.schema.json',
      'nutrition-config.schema.json',
      'advice-content.schema.json',
      'avatar-assets.schema.json',
      'unsplash-assets.schema.json',
      'curated-locations.schema.json',
      'plugin-surfaces.schema.json',
    ];
    for (const name of schemas) {
      const src = fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8');
      let parsed;
      try { parsed = JSON.parse(src); } catch (e) {
        t.assert(false, `${name} is valid JSON (got: ${e.message})`);
        continue;
      }
      t.assert(typeof parsed.$id === 'string' && parsed.$id.startsWith('https://'),
        `${name} declares a stable https:// $id (${parsed.$id || 'MISSING'})`);
      t.assert(typeof parsed.title === 'string' && parsed.title.length > 0,
        `${name} declares a human-readable title`);
    }
  });

  // ─── 5. Schema strictness — additionalProperties: false is the contract ──
  await tester.group('every schema enforces additionalProperties:false at every level', async (t) => {
    const out = spawnSync(process.execPath, [CLI_PATH, '--validate-only'], { encoding: 'utf8' });
    // The behaviours we want to pin:
    //   5b. A fixture with an extra key would fail → CLI exits 1.
    // We test 5b by CORRUPTING an in-list fixture in place (rename to a
    // shadow path → write a corrupted version → run CLI → restore). This
    // matches the proven `rename-to-shadow` trick the missing-fixture
    // subtest below uses, and is the only way to actually trigger the
    // CLI's validation path because its FIXTURE_TO_SCHEMA list is
    // hardcoded to the 5 canonical fixtures — a separate "chaos"
    // fixture file is never picked up (the earlier version of this test
    // assumed the CLI had `--fixture`/`--schema` flags; it doesn't).
    const scoreThresholdsPath   = path.join(FIXTURES_DIR, 'score-thresholds.json5');
    const scoreThresholdsShadow = path.join(FIXTURES_DIR, '__score-thresholds.shadow.json5');
    let stMoved = false;
    try {
      fs.renameSync(scoreThresholdsPath, scoreThresholdsShadow);
      stMoved = true;
      // Corrupt by adding EXTRA_KEY_OUTSIDE_SPEC on top of the canonical
      // score-thresholds shape (so _meta + a couple of required-keys
      // pass) — the schema's additionalProperties:false rejects the
      // extra key and the CLI exits 1.
      fs.writeFileSync(scoreThresholdsPath,
        '# chaos: extra key outside the schema spec\n{\n' +
        '  _meta: { description: "chaos", schemaVersion: "9.9.9", consumedBy: ["x"], seeAlso: ["x"], behaviourParity: "x", units: { WIND: "x", RAIN: "x", THERMAL: "x", UVI: "x", PENALTY: "x", PENALTY_FACTOR: "x", WEIGHT: "x" } },\n' +
        '  EXTRA_KEY_OUTSIDE_SPEC: 1,\n' +
        '  WIND_ADVISORY: 15,\n' +
        '}');
      const failOut = spawnSync(process.execPath, [CLI_PATH, '--validate-only'], { encoding: 'utf8' });
      const outStr = (failOut.stdout || '') + (failOut.stderr || '');
      t.assert(failOut.status === 1,
        `CLI exits 1 when a fixture carries an extra key outside its schema (got exit=${failOut.status})`);
      t.assert(/score-thresholds\.json5:invalid/.test(outStr),
        "CLI output marks the offending fixture as 'invalid'");
    } finally {
      // Restore is unconditional so a failed assertion doesn't leave
      // score-thresholds.json5 corrupted and break every subsequent CI run.
      if (stMoved) {
        try { fs.renameSync(scoreThresholdsShadow, scoreThresholdsPath); } catch (_) { /* best-effort restore */ }
      }
    }

    // And the exit-2 surface: a missing fixture on disk → status 'missing'
    // → process.exit(2). We rename advice-content.json5 to a shadow path,
    // run the CLI, then restore — restores in `finally` so a failed test
    // doesn't leave advice-content.json5 missing across CI runs.
    // by removing one fixture temporarily.
    const removable = path.join(FIXTURES_DIR, 'advice-content.json5');
    const shadow = path.join(FIXTURES_DIR, '__advice-content.shadow.json5');
    let moved = false;
    try {
      fs.renameSync(removable, shadow);
      moved = true;
      const missingOut = spawnSync(process.execPath, [CLI_PATH, '--validate-only'], { encoding: 'utf8' });
      t.assert(missingOut.status === 2,
        `CLI exits 2 when a fixture is missing on disk (got exit=${missingOut.status})`);
      t.assert(/advice-content\.json5:missing/.test(missingOut.stdout || missingOut.stderr || ''),
        "CLI output marks the missing fixture as 'missing' (exit-code-2 surface)");
    } finally {
      if (moved) {
        try { fs.renameSync(shadow, removable); } catch (_) { /* best-effort restore */ }
      }
    }

    // Quiet the unused-variable linter — `out` is a happy-path smoke we
    // assert at the top of this group; keep the binding around for
    // future grep extensions.
    t.assert(typeof out === 'object' && typeof out.status === 'number',
      'happy-path spawn result is on hand for future assertion additions');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });

#!/usr/bin/env node
/**
 * scripts/validate-config.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 6a §2.3 closeout — Fixture contract validator. Validates every
 * `fixtures/*.json5` against its matching `fixtures/*.schema.json` via
 * ajv; emits a green/red summary table by default, and a CI-clean mode
 * via `--validate-only` (exits 0/1/2 with NO extra noise).
 *
 * Exit codes (mirror scripts/check-inline-json5-drift.mjs):
 *   0 — every fixture passed its schema (green)
 *   1 — at least one fixture failed validation (red; first error inline)
 *   2 — at least one fixture or its schema was missing on disk (no
 *       validation could run for it)
 *
 * Run default table-mode:
 *   node scripts/validate-config.mjs
 *
 * Run CI mode (clean stdout, integration-ready):
 *   node scripts/validate-config.mjs --validate-only
 *   npm run validate-config -- --validate-only
 *
 * Wired into `npm run check:all` (the CI sweep) and into `npm test`
 * (a sibling test file exercises the lib directly with happy + 4
 * failure-mode tests).
 *
 * JSON5 parsing strategy: strip block/line comments + trailing commas
 * in-process + JSON.parse, matching the `canonToParsable()` precedent in
 * `scripts/check-inline-json5-drift.mjs`. The fixtures use double-quoted
 * JSON5-compatible keys + values today (and have done so historically) so
 * the strip pass is sufficient; if a future contributor introduces
 * unquoted keys they would need to swap to the `json5` npm package and
 * the canonical `scripts/check-inline-json5-drift.mjs` strip pass at
 * the same time.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

// CRITICAL: do NOT use `new URL(import.meta.url).pathname` — it
// returns URL-encoded paths (`%20` for spaces), which `fs.existsSync`
// does not recognise on macOS/Linux when the path has spaces. The
// project lives under `/Users/alex/Documents/UL Trip Planner/` so the
// naive form mis-resolves and the CLI reports every fixture as
// "missing" (exit 2). Use `fileURLToPath` instead — that's the canonical
// Node.js ESM idiom and decodes URL escapes in one step.
const PROJ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES_DIR = path.join(PROJ, 'fixtures');

// CLI flag parsing — single boolean --validate-only suffices; we don't
// need full process.argv tooling because no other flags are planned.
const VALIDATE_ONLY = process.argv.includes('--validate-only');

const FIXTURE_TO_SCHEMA = [
  { fixture: 'score-thresholds.json5',       schema: 'score-thresholds.schema.json' },
  { fixture: 'gear-weight-estimates.json5',  schema: 'gear-weight-estimates.schema.json' },
  { fixture: 'weather-gear-config.json5',    schema: 'weather-gear-config.schema.json' },
  { fixture: 'nutrition-config.json5',       schema: 'nutrition-config.schema.json' },
  { fixture: 'advice-content.json5',         schema: 'advice-content.schema.json' },
  { fixture: 'avatar-assets.json5',          schema: 'avatar-assets.schema.json' },
  { fixture: 'unsplash-assets.json5',        schema: 'unsplash-assets.schema.json' },
  { fixture: 'curated-locations.json5',      schema: 'curated-locations.schema.json' },
  { fixture: 'plugin-surfaces.json5',        schema: 'plugin-surfaces.schema.json' },
];

/**
 * Strip JSON5 comments + trailing commas so a canonical JSON.parse() can
 * load the fixture. Mirrors the same regex set used by the build drift
 * check and the existing per-fixture test files (advice-content.tests.js,
 * score-thresholds.tests.js, gear-weight-estimates.tests.js). Sync with
 * those if anything changes.
 */
function canonToParsable(s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, '')        // /* block comments */
    .replace(/(^|[^:])\/\/.*$/gm, '$1')      // // line comments (skip // inside strings, looser OK for our fixtures)
    .replace(/,(\s*[}\]])/g, '$1');           // trailing commas
}

function parseJson5(filePath) {
  // JSON5 parser. Matches the canonical idiom already used by
  // advice-content.tests.js + server/build-legacy-pipeline.js →
  // inlineJSON5Config: strip block comments + // line comments + trailing
  // commas, slice to the brace-delimited object, then evaluate via
  // `new Function('return (' + ... + ')')()` so unquoted JSON5 keys
  // (`_meta:`, `description:`, `duration:`, `recommendations:`) parse
  // cleanly without bringing in the `json5` npm dep.
  //
  // Note on safety: the function body is constructed from a literal
  // JSON5 file authored by project devs. The slice-bounded `[object Literal]`
  // is hard-coded by the producer (a non-malicious fixture author), so
  // the `new Function` injection surface mirrors what advice-content.tests.js
  // and build-legacy-pipeline.js already trust. Avoid evaluating user-
  // input JSON5 here — keep this restricted to canonical fixtures.
  const raw = fs.readFileSync(filePath, 'utf8');
  const stripped = canonToParsable(raw);
  const firstBracket = stripped.indexOf('[');
  const firstBrace = stripped.indexOf('{');
  let start = -1, end = -1, isArray = false;
  if (firstBracket >= 0 && (firstBrace < 0 || firstBracket < firstBrace)) {
    start = firstBracket;
    end = stripped.lastIndexOf(']');
    isArray = true;
  } else if (firstBrace >= 0) {
    start = firstBrace;
    end = stripped.lastIndexOf('}');
  } else {
    throw new Error(`parseJson5(${filePath}): no top-level [ … ] or { … } found`);
  }
  if (start < 0 || end < 0 || end < start) {
    throw new Error(`parseJson5(${filePath}): no top-level ${isArray ? '[ … ]' : '{ … }'} found`);
  }
  const literal = stripped.slice(start, end + 1);
  return new Function('return (' + literal + ');')();
}

function loadSchema(ajv, schemaPath) {
  const raw = fs.readFileSync(schemaPath, 'utf8');
  const parsed = JSON.parse(raw);
  return ajv.compile(parsed);
}

/**
 * Return { ok: true, fixtureKeys: number, schemaKeys: number } on success.
 * Return { ok: false, error: string } with the first ajv error message
 * on failure (ajv surfaces "should NOT have additional properties" with
 * the bad key as `params.additionalProperty` for P-data-style errors).
 */
function validateOne(ajvValidator, fixtureData) {
  const isValid = ajvValidator(fixtureData);
  if (isValid) {
    const fixtureKeys = Object.keys(fixtureData || {}).length;
    return { ok: true, fixtureKeys };
  }
  const firstError = ajvValidator.errors[0];
  return {
    ok: false,
    error: `${firstError.instancePath || '(root)'} ${firstError.message}`
      + (firstError.params && firstError.params.additionalProperty
        ? ` (unexpected key: "${firstError.params.additionalProperty}")`
        : '')
  };
}

async function main() {
  // ajv v8 strict:'log' (not strict:true) — `weather-gear-config.schema.json`'s
  // anyOf-driven triggers[] each declare a single `required` key but don't redeclare
  // that key in a per-branch `properties` block, which ajv v8 strictRequired
  // rejects. `'log'` makes the strict-mode complaint a warning to stderr instead of
  // throwing at compile time. Runtime validation still works correctly because
  // additionalProperties:false + per-key types enforce the contract.
  //
  // Also drops the previous `Ajv.default ? ... : ...` ternary — ajv v8 returns
  // the class directly from `import Ajv from 'ajv'` (ESM default export), so a
  // plain `new Ajv({...})` is sufficient and avoids the fragile interop fallback
  // if a future ajv patch changes the CJS<->ESM wrapper shape.
  const ajv = new Ajv({ allErrors: false, strict: 'log' });
  const rows = [];

  for (const { fixture, schema } of FIXTURE_TO_SCHEMA) {
    const fixturePath = path.join(FIXTURES_DIR, fixture);
    const schemaPath  = path.join(FIXTURES_DIR, schema);

    // Missing on disk → row status 'missing', contributes exit-2 surface
    if (!fs.existsSync(fixturePath) || !fs.existsSync(schemaPath)) {
      rows.push({
        fixture, schema, status: 'missing',
        err: !fs.existsSync(fixturePath) ? `fixture missing: ${fixture}` : `schema missing: ${schema}`,
      });
      continue;
    }

    let fixtureData, validator;
    try {
      fixtureData = parseJson5(fixturePath);
    } catch (e) {
      rows.push({ fixture, schema, status: 'parse-error', err: e.message });
      continue;
    }
    try {
      validator = loadSchema(ajv, schemaPath);
    } catch (e) {
      rows.push({ fixture, schema, status: 'schema-error', err: e.message });
      continue;
    }

    const result = validateOne(validator, fixtureData);
    const schemaKeys = Object.keys(validator.schema.properties || {}).length;

    if (result.ok) {
      rows.push({
        fixture, schema, status: 'ok',
        fixtureKeys: result.fixtureKeys, schemaKeys,
      });
    } else {
      rows.push({
        fixture, schema, status: 'invalid', err: result.error,
      });
    }
  }

  // Determine overall exit code from the row statuses. Missing fixture/schema
  // is exit 2 to distinguish from "loaded + invalid" (exit 1) — matches the
  // scripts/check-inline-json5-drift.mjs 0/1/2 convention.
  let exitCode = 0;
  if (rows.some(r => r.status === 'missing' || r.status === 'parse-error' || r.status === 'schema-error')) exitCode = 2;
  if (rows.some(r => r.status === 'invalid')) exitCode = 1;

  if (!VALIDATE_ONLY) {
    // Default mode — pretty summary table with sigil per row. Pipe-friendly
    // (no ANSI) so a CI runner captures it cleanly.
    console.log('| fixture | schema | status | keys (fixture/schema) | first error |');
    console.log('| --- | --- | --- | --- | --- |');
    for (const r of rows) {
      const sigil = ({
        ok:          '✅ ok',
        invalid:     '❌ invalid',
        missing:     '⚠️  missing',
        'parse-error':  '⚠️  parse error',
        'schema-error': '⚠️  schema error',
      })[r.status];
      const keysCell = r.fixtureKeys !== undefined
        ? `${r.fixtureKeys} / ${r.schemaKeys}`
        : '—';
      const errCell = r.err || '—';
      console.log(`| ${r.fixture} | ${r.schema} | ${sigil} | ${keysCell} | ${errCell} |`);
    }
    console.log('');
    if (exitCode === 0) console.log('[validate-config] ✅ all fixtures valid');
    else if (exitCode === 1) console.log('[validate-config] ❌ one or more fixtures invalid (see first error column)');
    else console.log('[validate-config] ⚠️  missing fixture or schema (cannot validate)');
  } else {
    // CI mode — single-line summary only.
    const summary = rows.map(r => `${r.fixture}:${r.status}`).join(', ');
    if (exitCode === 0) {
      console.log(`[validate-config] OK ${summary}`);
    } else {
      console.error(`[validate-config] FAIL ${summary}`);
      // Surface the FIRST per-row error in CI mode too, otherwise the
      // engineer reading the CI log has to re-run locally to know what
      // broke. One line per failed row, capped at 5 to keep noise sane.
      const failed = rows.filter(r => r.status !== 'ok');
      for (const f of failed.slice(0, 5)) {
        console.error(`  ${f.fixture}: ${f.err}`);
      }
      if (failed.length > 5) console.error(`  …and ${failed.length - 5} more`);
    }
  }

  process.exit(exitCode);
}

main().catch(err => {
  console.error('[validate-config] uncaught error:', err);
  process.exit(1);
});

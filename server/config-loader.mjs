/**
 * config-loader — Shared JSON5 config loader for Node consumers + the build script.
 *
 * Phase 24 / PR 2 backend rewires (see ARCHITECTURE.md §3.2 + §10 row 9a):
 * renamed from server/json5-loader.js → server/config-loader.mjs. The
 * .js → .mjs extension flip puts this on the ESM canonical surface so it
 * composes cleanly with src/utils/Config.mjs's existing `await import('./server/...')`
 * pattern and with the .mjs files loaded via the server.js MIGRATED_FILES
 * loop (render-template.mjs, src/services/WarningService.mjs, etc.). Sync CJS consumers
 * (server.js + server/build-legacy-pipeline.js + gear-weight-estimates
 * .tests.js) keep using `require(...)` which works for synchronous .mjs
 * modules in Node 22.12+ (`require(esm)` stable in 25.9, which this
 * project runs).
 *
 * Why this exists:
 *   The same JSON5-strip-comments-and-eval logic was previously duplicated in:
 *     1. `server/build-legacy-pipeline.js → inlineJSON5Config` (for the browser bundle)
 *     2. Each *.tests.js file (for Node test paths)
 *   Two copies of identical parsing logic is a drift hazard — a future bug
 *   fix in one would silently miss the other. This module is the single
 *   source of truth for JSON5 parsing in Node.
 *
 * Browser vs Node:
 *   • In the BROWSER, the build script (`server/build-legacy-pipeline.js`) uses
 *     `loadJson5Config` to validate the file, then injects the parsed
 *     object as `<script>window.X = JSON.stringify(parsed);</script>` so
 *     the bundle has the full spec at runtime.
 *   • In NODE (test paths, server-side scripts), consumers call
 *     `getGearWeightEstimates()` / `getScoreThresholds()` to get the
 *     parsed config directly. The JSON5 file is the single source of
 *     truth — no hand-maintained JS mirror, no drift risk.
 *
 * `_meta` stripping:
 *   The JSON5 fixtures carry an optional `_meta` block (description,
 *   schemaVersion, consumedBy, etc.) for editor guidance. Consumers
 *   iterate over the object's keys expecting DATA keys (e.g. gear
 *   category labels), and an extra `_meta` key would leak into every
 *   `for (const k of Object.keys(cfg))` loop. We strip it here so both
 *   Node and browser consumers see a clean data-only object.
 *
 * Error handling:
 *   A parse failure throws with the file path included in the message
 *   so a bug in one config doesn't masquerade as another. The build
 *   script catches this and surfaces it as a `❌` log line.
 *
 * Exports:
 *   • `loadJson5Config(filePath)` — generic loader, returns
 *     `{ objectLiteral, parsed }` (objectLiteral is the stripped source
 *     for the build script's script-tag injection; parsed has _meta
 *     stripped for consumers)
 *   • `getGearWeightEstimates()` — convenience wrapper for
 *     `fixtures/gear-weight-estimates.json5`
 *   • `getScoreThresholds()` — convenience wrapper for
 *     `fixtures/score-thresholds.json5`
 *   • `getNutritionConfig()` — convenience wrapper for
 *     `fixtures/nutrition-config.json5`
 */

import fs from 'node:fs';
import path from 'node:path';

import { parseJson5Subset } from './json5-subset.mjs';

// In ESM (.mjs) files `__dirname` is NOT defined implicitly like in CJS.
// `import.meta.dirname` (Node 20.11+, stable in 22.12+ — project runs
// 25.9) gives the directory of the current module directly so the
// relative `../fixtures/*.json5` paths below resolve identically to
// the pre-conversion CJS behaviour. Matches the pattern in
// server/render-template.mjs (PR 1 established this convention).
const __dirname = import.meta.dirname;

/**
 * Load and parse a JSON5 file. Returns both the raw object literal (for
 * the build script's script-tag injection) and the parsed object (for
 * consumers). The parsed object has the optional `_meta` block stripped.
 */
function loadJson5Config(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`config-loader: file not found: ${filePath}`);
  }

  let raw = fs.readFileSync(filePath, 'utf8');

  // Strip JSON5-only syntax that would confuse the top-level-object slice
  // below (e.g. a `}` inside a header comment after the real closing brace
  // would extend the slice past the object). The parser itself also
  // tolerates comments/trailing commas, so this pass only affects slicing.
  raw = raw.replace(/\/\*[\s\S]*?\*\//g, '');              // /* block comments */
  raw = raw.replace(/^\s*\/\/.*$/gm, '');                 // // line comments */
  raw = raw.replace(/,(\s*[}\]])/g, '$1');                // trailing commas */

  const braceStart = raw.indexOf('{');
  const braceEnd = raw.lastIndexOf('}');
  if (braceStart < 0 || braceEnd < 0) {
    throw new Error(`config-loader: no top-level { … } object found in ${filePath}`);
  }
  const objectLiteral = raw.slice(braceStart, braceEnd + 1);

  // PR-R1.4 (safe template/config parsing): the previous
  // `new Function('return (' + objectLiteral + ');')()` executed the file
  // text as JavaScript. `parseJson5Subset` is a non-executing recursive-
  // descent parser, so config content can only ever become data — never
  // code (see server/json5-subset.mjs for the security contract).
  let parsed;
  try {
    parsed = parseJson5Subset(objectLiteral, filePath);
  } catch (e) {
    throw new Error(`config-loader: parse failed in ${filePath}: ${e.message}`);
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && '_meta' in parsed) {
    delete parsed._meta;
  }

  return { objectLiteral, parsed };
}

/**
 * Convenience: load `fixtures/gear-weight-estimates.json5`.
 * Resolves the path relative to the project root (one level up from `server/`).
 */
function getGearWeightEstimates() {
  const filePath = path.join(__dirname, '..', 'fixtures', 'gear-weight-estimates.json5');
  return loadJson5Config(filePath).parsed;
}

/**
 * Convenience: load `fixtures/score-thresholds.json5`.
 * Resolves the path relative to the project root (one level up from `server/`).
 */
function getScoreThresholds() {
  const filePath = path.join(__dirname, '..', 'fixtures', 'score-thresholds.json5');
  return loadJson5Config(filePath).parsed;
}

/**
 * Convenience: load `fixtures/nutrition-config.json5`.
 * Resolves the path relative to the project root (one level up from `server/`).
 *
 * Server-side mirror of the inlined `window.NUTRITION_CONFIG` that
 * `server/build-legacy-pipeline.js → inlineNutritionConfig` injects into the
 * browser bundle. Without this, `src/services/NutritionService.mjs` (loaded via the
 * MIGRATED_FILES loop) logs a `⚠️ globalThis.NUTRITION_CONFIG is
 * missing` warning on every server boot and falls back to its
 * hard-coded FALLBACK_CONFIG. The fixture is the source of truth on
 * both surfaces — this loader is the single Node entry point.
 */
function getNutritionConfig() {
  const filePath = path.join(__dirname, '..', 'fixtures', 'nutrition-config.json5');
  return loadJson5Config(filePath).parsed;
}

/**
 * Convenience: load `fixtures/weather-gear-config.json5`.
 * Resolves the path relative to the project root (one level up from `server/`).
 *
 * Sister to `getGearWeightEstimates` / `getScoreThresholds` / `getNutritionConfig`.
 * One accessor per JSON5 SOT keeps the Node-side read path symmetric with
 * the Browser-side `window.WEATHER_GEAR_CONFIG` global injected by
 * `server/build-legacy-pipeline.js → inlineWeatherGearConfig`. Both reach
 * the same canonical fixture, closing the P-data drift hazard that the
 * pre-Phase-6a manual `FALLBACK_WEATHER_GEAR_CONFIG` JS mirror at the top
 * of `src/services/WeatherProcessingService.mjs` used to encode.
 */
function getWeatherGearConfig() {
  const filePath = path.join(__dirname, '..', 'fixtures', 'weather-gear-config.json5');
  return loadJson5Config(filePath).parsed;
}

export {
  loadJson5Config,
  getGearWeightEstimates,
  getScoreThresholds,
  getNutritionConfig,
  getWeatherGearConfig,
};

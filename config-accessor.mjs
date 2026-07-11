/**
 * config-accessor.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 6a §2.3 / P-data resolver: drop Config.mjs#APP_CONSTANTS mirror,
 * route every SCORE_THRESHOLDS + GEAR_WEIGHT_ESTIMATES read through this
 * dual-mode accessor so the JSON5 fixtures (`fixtures/score-thresholds.json5`,
 * `fixtures/gear-weight-estimates.json5`) are the single source of truth.
 *
 * Browser: reads `window.SCORE_THRESHOLDS` / `window.GEAR_WEIGHT_ESTIMATES`,
 * which `server/build-legacy-pipeline.js → inlineScoreThresholdsConfig` and
 * `inlineGearWeightEstimatesConfig` inject into every served HTML page as
 * `<script>window.X = JSON.stringify(...)</script>` BEFORE any ESM module
 * evaluation begins. The build-pipeline injection order is verified by
 * Phase 46 9.3.B critical-CSS section ordering (the window.X script-tag
 * lands in `<head>` ahead of all included `<script type="module">` blocks).
 *
 * Node: dynamic-imports `./server/config-loader.mjs` (the canonical JSON5
 * reader, stable since Phase 24 / PR 2) once at module-load time, caches
 * the result, and re-serves it synchronously via the getter functions.
 * Node ESM auto-loads this module via static `import` statements in the
 * 5 consumer .mjs files (WeatherProcessingService, WarningService,
 * LogisticsEvaluator, MissionPlanner, SituationReportView) — see
 * `server.js → MIGRATED_FILES` for the import-ordering contract.
 *
 * Both modes are SYNCHRONOUS-AFTER-INIT. Consumers do:
 *
 *     import { getThresholds } from './config-accessor.mjs';
 *     const T = getThresholds();
 *     if (maxWind >= T.WIND_ADVISORY) { ... }
 *
 * — no `await`, no nullable returns, no drift risk between the inlined
 * JSON5 and a hand-maintained Config.mjs mirror.
 */

let _syncThresholds = null;
let _syncGearEstimates = null;

async function _init() {
  if (typeof window !== 'undefined') {
    // Browser: build-inlined JSON5 is already on `window`. Fallback is
    // null so the first consumer read throws LOUDLY — better than the
    // pre-refactor silent fall-through to undefined keys that produced
    // the P-data drift pain in the first place.
    _syncThresholds = (window.SCORE_THRESHOLDS) || null;
    _syncGearEstimates = (window.GEAR_WEIGHT_ESTIMATES) || null;
  } else {
    // Node: dynamic import the shared JSON5 loader. The .mjs extension
    // + relative path keeps this file ESM-parseable by both Node (where
    // require(esm) interop reads it) and the project-root .mjs consumers
    // (which use static ESM import).
    const mod = await import('./server/config-loader.mjs');
    _syncThresholds = mod.getScoreThresholds();
    _syncGearEstimates = mod.getGearWeightEstimates();
  }
}

// Top-level await: the parser halts here until JSON5 is loaded OR the
// build-pipeline inlined `window.X` is confirmed present. Any static
// importer (`import { getThresholds } from './config-accessor.mjs'` in
// WeatherProcessingService.mjs et al) is evaluated AFTER `_init()`
// resolves, so subsequent sync reads are guaranteed defined.
await _init();

/**
 * Returns the SCORE_THRESHOLDS object (32 advisory / safety thresholds).
 *
 * Throws if the JSON5 fixture could not be loaded — this is loud by
 * design so a build-pipeline regression can't silently degrade to
 * undefined keys in production. Check:
 *   1. `fixtures/score-thresholds.json5` exists and parses cleanly.
 *   2. The build pipeline ran `inlineScoreThresholdsConfig` (browser).
 *   3. `node server/build-legacy-pipeline.js` succeeded (Node tests).
 */
export function getThresholds() {
  if (!_syncThresholds) {
    throw new Error('config-accessor: SCORE_THRESHOLDS not initialised — check fixtures/score-thresholds.json5 + the build script (inlineScoreThresholdsConfig).');
  }
  return _syncThresholds;
}

/**
 * Returns the GEAR_WEIGHT_ESTIMATES object (11-category per-item
 * { weight, icon } lookup table).
 *
 * Throws on missing fixture; see getThresholds for the diagnostic
 * checklist (substitute `gear-weight-estimates.json5` +
 * `inlineGearWeightEstimatesConfig`).
 */
export function getGearEstimates() {
  if (!_syncGearEstimates) {
    throw new Error('config-accessor: GEAR_WEIGHT_ESTIMATES not initialised — check fixtures/gear-weight-estimates.json5 + the build script (inlineGearWeightEstimatesConfig).');
  }
  return _syncGearEstimates;
}

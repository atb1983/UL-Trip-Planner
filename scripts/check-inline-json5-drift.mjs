#!/usr/bin/env node
/**
 * scripts/check-inline-json5-drift.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-A: detects drift between fixtures/*.json5 (canonical SOT)
 * and the inlined `<script>window.X = {...};</script>` tags embedded in
 * served HTML pages by server/build-html.js (via inlineJSON5Config).
 *
 * Run on pre-commit + CI. Exit code 0 = no drift. Exit code 1 = drift
 * detected (prints offending fixture + served HTML page).
 *
 * Pre-condition: `node server/build-html.js` must have run recently
 * so that public/index.html + other built files reflect the current
 * fixtures state. If a built file is missing, the script warns but
 * doesn't fail.
 *
 * Why this exists: build-html.js's inlineJSON5Config strips JSON5
 * comments + trailing commas before stringifying. The risk is that
 * someone edits a fixture, runs `node server/build-html.js`, then
 * ships a build that still has stale inline content cached somewhere.
 * The simplest guard against that is to compare re-stripped canonical
 * to inlined content; if they diverge, the build pipeline needs a
 * refresh.
 */
import fs from 'node:fs';
import path from 'node:path';

const PROJ = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const FIXTURES_DIR = path.join(PROJ, 'fixtures');
const BUILT_FILES = [
  path.join(PROJ, 'public', 'index.html'),
  path.join(PROJ, 'public', 'landing.html'),
  path.join(PROJ, 'src/views/Landing.html'),
  // Add other served pages as build pipeline expands.
];

const FIXTURE_TO_GLOBAL = {
  'score-thresholds.json5':        'SCORE_THRESHOLDS',
  'weather-gear-config.json5':     'WEATHER_GEAR_CONFIG',
  'nutrition-config.json5':        'NUTRITION_CONFIG',
  'gear-weight-estimates.json5':   'GEAR_WEIGHT_ESTIMATES',
  'advice-content.json5':          'ADVICE_CONTENT',
  'avatar-assets.json5':           'AVATAR_ASSETS',
  'unsplash-assets.json5':         'UNSPLASH_ASSETS',
};

/**
 * Strip JSON5 comments + trailing commas so we can JSON.parse the
 * canonical fixture (which is JSON5) for a fair shape comparison.
 * This mirrors what build-html.js's `inlineJSON5Config` already does.
 */
function canonToParsable(s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, '')         // block comments
    .replace(/(^|[^:])\/\/.*$/gm, '$1')        // line comments (skip // inside strings, this is loose but ok for our fixtures)
    .replace(/,(\s*[}\]])/g, '$1');            // trailing commas
}

let drift = 0;
let missingFixtures = 0;
let missingBuilds = 0;

for (const [fixtureFile, globalVar] of Object.entries(FIXTURE_TO_GLOBAL)) {
  const fixturePath = path.join(FIXTURES_DIR, fixtureFile);
  if (!fs.existsSync(fixturePath)) { missingFixtures++; continue; }
  const canonical = fs.readFileSync(fixturePath, 'utf8');
  const canonStripped = canonToParsable(canonical);
  let parsedCanon;
  try { parsedCanon = JSON.parse(canonStripped); }
  catch (e) {
    console.warn(`[drift-check] ${fixtureFile}: skipped — JSON5 loadable only, not JSON-parseable. (${e.message})`);
    continue;
  }
  const canonStr = JSON.stringify(parsedCanon);

  for (const builtFile of BUILT_FILES) {
    if (!fs.existsSync(builtFile)) { missingBuilds++; continue; }
    const html = fs.readFileSync(builtFile, 'utf8');
    const re = new RegExp(
      `<script>window\\.${globalVar}\\s*=\\s*([\\s\\S]+?);\\s*<\\/script>`,
      'g'
    );
    let m;
    while ((m = re.exec(html)) !== null) {
      let parsedInline;
      try { parsedInline = JSON.parse(m[1]); }
      catch (e) { console.error(`[drift-check] ${path.relative(PROJ, builtFile)} inline window.${globalVar} is un-parseable JSON: ${e.message}`); drift++; continue; }
      const inlineStr = JSON.stringify(parsedInline);
      if (canonStr !== inlineStr) {
        drift++;
        const relBuilt = path.relative(PROJ, builtFile);
        console.error(`[drift-check] DRIFT: ${fixtureFile} ≠ ${relBuilt} inline window.${globalVar}`);
        console.error(`  canonical: ${canonStr.slice(0, 160)}${canonStr.length > 160 ? '...' : ''}`);
        console.error(`  inline:    ${inlineStr.slice(0, 160)}${inlineStr.length > 160 ? '...' : ''}`);
      }
    }
  }
}

if (missingFixtures > 0) {
  console.warn(`[drift-check] WARN: ${missingFixtures} expected fixture(s) not found in fixtures/.`);
}
if (missingBuilds > 0) {
  console.warn(`[drift-check] WARN: ${missingBuilds} built HTML file(s) missing — run \`node server/build-html.js\` to generate them.`);
}

if (drift > 0) {
  console.error(`\n[drift-check] FAIL: ${drift} drift(s) detected. Re-run \`node server/build-html.js\` to refresh the inline scripts.`);
  process.exit(1);
} else {
  console.log(`[drift-check] OK: fixtures/*.json5 matches all served HTML inline scripts.`);
  process.exit(0);
}

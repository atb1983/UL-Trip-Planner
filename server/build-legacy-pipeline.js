/**
 * Build script to resolve Google Apps Script includes
 * Converts <?!= include('file') ?> to actual file contents
 */

const fs = require('fs');
const path = require('path');
const configLoader = require('./config-loader.mjs');
// Phase 6a §2.3 cycle-bug fix: the shared comment-aware pre-processor.
// The function HTML-escapes `<` inside any comment region (HTML,
// /* */, //) so the include regex below can't match a doc-style example
// of `<?!= include('X'); ?>`. Replaces the older strip-first strategy
// which deleted the doc comments outright — see the function's JSDoc for
// the full rationale + the cycle-bug regression it closed.
const { escapeIncludeDirectivesInComments, stripEsmKeywords } = require('./legacy/template-strip-helpers.mjs');
// Phase 132 PR-N — unified boot-log helper (same icon/format contract as
// the browser-side `window.__bootLog`). Build-pipeline progress + errors
// route through it so no bare `console.*` remains in production source.
const { bootLog } = require('../src/utils/BootLog.mjs');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const COMPONENTS_DIR = path.join(__dirname, '..');

// Ensure public directory exists
if (!fs.existsSync(PUBLIC_DIR)) {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
}

/**
 * Inline `/nutrition-config.json5` similarly but for the gear-optimization
 * config. The two files share exactly the same plumbing so we factor it out
 * and pass `globalVar` + `tag` as parameters. The `tag` is what shows up in
 * build output so a failure of one spec doesn't masquerade as the other.
 */
function inlineJSON5Config(content, configPath, globalVar, tag) {
  const injection = `\n<script>\nwindow.${globalVar} = {};\n</script>\n`;

  if (!fs.existsSync(configPath)) {
    bootLog('CONFIG', `  ⚠️  ${path.basename(configPath)} not found — injecting empty {}. Consumer will fall back to its built-in defaults.`, 'warn');
    if (content.includes('</head>'))      return content.replace('</head>', injection + '</head>');
    if (content.includes('</body>'))      return content.replace('</body>', injection + '</body>');
    return injection + content;
  }

  let parsed;
  try {
    ({ parsed } = configLoader.loadJson5Config(configPath));
  } catch (e) {
    bootLog('CONFIG', `  ❌ ${e.message}`, 'error');
    return content;
  }

  // Use JSON.stringify(parsed) for the script tag so the optional _meta
  // block (stripped by the loader) doesn't leak into the browser bundle.
  // JSON is a strict subset of JS, so the script tag is valid.
  const script = `\n<script>\nwindow.${globalVar} = ${JSON.stringify(parsed)};\n</script>\n`;
  bootLog('CONFIG', `  ✓ Inlined ${path.basename(configPath)} as window.${globalVar}`);

  if (content.includes('</head>')) return content.replace('</head>', script + '</head>');
  if (content.includes('</body>')) return content.replace('</body>', script + '</body>');
  return script + content;
}

/**
 * Inline `/nutrition-config.json5` into the HTML as
 * `<script>window.NUTRITION_CONFIG = {...};</script>` so the bundle has the
 * full hydration/nutrition spec sheet at runtime, without a separate fetch.
 *
 * The actual JSON5-stripping + JS-evaluation plumbing now lives in
 * `inlineJSON5Config` so the weather-gear-config (a sibling single-source-of-
 * truth) shares exactly the same machinery.
 */
function inlineNutritionConfig(content, componentsDir) {
  // nutrition-config.json5 lives in <project>/fixtures/, alongside the rule CSVs.
  // The DriveApp mock (server/server.js) and this build script must stay in
  // lockstep so a future fixture move doesn't require picking through both.
  return inlineJSON5Config(
    content,
    path.join(componentsDir, 'fixtures', 'nutrition-config.json5'),
    'NUTRITION_CONFIG',
    'nutrition'
  );
}

/**
 * Inline `weatherTriggers` from `/fixtures/gear-optimizer-engine.json5` into the HTML as
 * `<script>window.WEATHER_GEAR_CONFIG = {...};</script>`.
 */
function inlineWeatherGearConfig(content, componentsDir) {
  const primaryPath = path.join(componentsDir, 'fixtures', 'gear-optimizer-engine.json5');
  const fallbackPath = path.join(componentsDir, 'fixtures', 'weather-gear-config.json5');
  const configPath = fs.existsSync(primaryPath) ? primaryPath : fallbackPath;

  if (!fs.existsSync(configPath)) {
    const injection = `\n<script>\nwindow.WEATHER_GEAR_CONFIG = {};\n</script>\n`;
    if (content.includes('</head>')) return content.replace('</head>', injection + '</head>');
    if (content.includes('</body>')) return content.replace('</body>', injection + '</body>');
    return injection + content;
  }

  let parsed;
  try {
    ({ parsed } = configLoader.loadJson5Config(configPath));
  } catch (e) {
    bootLog('CONFIG', `  ❌ ${e.message}`, 'error');
    return content;
  }

  const weatherConfig = parsed.weatherTriggers || parsed;
  const script = `\n<script>\nwindow.WEATHER_GEAR_CONFIG = ${JSON.stringify(weatherConfig)};\n</script>\n`;
  bootLog('CONFIG', `  ✓ Inlined ${path.basename(configPath)} (weatherTriggers) as window.WEATHER_GEAR_CONFIG`);

  if (content.includes('</head>')) return content.replace('</head>', script + '</head>');
  if (content.includes('</body>')) return content.replace('</body>', script + '</body>');
  return script + content;
}

/**
 * Inline `/fixtures/advice-content.json5` into the HTML as
 * `<script>window.ADVICE_CONTENT = {...};</script>` so the bundle has the full
 * advice copy + tip pools spec at runtime. AdviceEngine.getRandomULTip() and
 * the (currently undefined — see project TODO) `ctx.addFromDictionary` consumer
 * read from this global instead of relying on a top-level `advice-content.js`
 * that was previously auto-loaded by Google Apps Script HtmlService.
 *
 * Mirrors the SOT pattern of `inlineNutritionConfig` and `inlineWeatherGearConfig`
 * — all three share the `inlineJSON5Config` helper, so a parse error in one
 * config file surfaces clearly in build output without masquerading as another.
 */
function inlineAdviceContentConfig(content, componentsDir) {
  return inlineJSON5Config(
    content,
    path.join(componentsDir, 'fixtures', 'advice-content.json5'),
    'ADVICE_CONTENT',
    'advice-content'
  );
}

/**
 * Inline `/fixtures/gear-weight-estimates.json5` into the HTML as
 * `<script>window.GEAR_WEIGHT_ESTIMATES = {...};</script>` so the bundle has
 * the full per-item weight (kg) + icon (emoji) lookup table at runtime.
 *
 * Consumers (MissionPlanner._getEstimatedWeight, GearLogicService.getAlternatives)
 * read via `config-accessor.mjs → getGearEstimates()` which dual-mode reads
 * `window.GEAR_WEIGHT_ESTIMATES` (browser) or `server/config-loader.mjs`
 * (Node). Phase 6a §2.3 retired the prior hand-maintained
 * `src/utils/Config.mjs#APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES` mirror — see ARCHITECTURE.md
 * §1.0 + §2 + §11.1 for the P-data break context. Same plumbing as the other
 * SOT configs.
 */
function inlineGearWeightEstimatesConfig(content, componentsDir) {
  const primaryPath = path.join(componentsDir, 'fixtures', 'gear-optimizer-engine.json5');
  const fallbackPath = path.join(componentsDir, 'fixtures', 'gear-weight-estimates.json5');
  const configPath = fs.existsSync(primaryPath) ? primaryPath : fallbackPath;

  if (!fs.existsSync(configPath)) {
    const injection = `\n<script>\nwindow.GEAR_WEIGHT_ESTIMATES = {};\n</script>\n`;
    if (content.includes('</head>')) return content.replace('</head>', injection + '</head>');
    if (content.includes('</body>')) return content.replace('</body>', injection + '</body>');
    return injection + content;
  }

  let parsed;
  try {
    ({ parsed } = configLoader.loadJson5Config(configPath));
  } catch (e) {
    bootLog('CONFIG', `  ❌ ${e.message}`, 'error');
    return content;
  }

  const weightConfig = parsed.weightEstimates || parsed;
  const script = `\n<script>\nwindow.GEAR_WEIGHT_ESTIMATES = ${JSON.stringify(weightConfig)};\n</script>\n`;
  bootLog('CONFIG', `  ✓ Inlined ${path.basename(configPath)} (weightEstimates) as window.GEAR_WEIGHT_ESTIMATES`);

  if (content.includes('</head>')) return content.replace('</head>', script + '</head>');
  if (content.includes('</body>')) return content.replace('</body>', script + '</body>');
  return script + content;
}

/**
 * Inline `/fixtures/score-thresholds.json5` into the HTML as
 * `<script>window.SCORE_THRESHOLDS = {...};</script>` so the bundle has the
 * full advisory / safety-threshold spec at runtime. Every planner, weather
 * processor, advice module, and situation-report view that consults a
 * wind/rain/temp/UV/penalty threshold reads via `config-accessor.mjs →
 * getThresholds()` which dual-mode reads `window.SCORE_THRESHOLDS` (browser)
 * or `server/config-loader.mjs` (Node). Phase 6a §2.3 retired the prior
 * hand-maintained `src/utils/Config.mjs#APP_CONSTANTS.SCORE_THRESHOLDS` mirror.
 *
 * The 22 thresholds in this file are the ONLY place to retune planner
 * behaviour — the inlined JSON5 is consumed directly by every alert engine
 * (see `consumedBy` in the JSON5 _meta for the exhaustive list). Same
 * plumbing as the other SOT configs.
 */
function inlineScoreThresholdsConfig(content, componentsDir) {
  return inlineJSON5Config(
    content,
    path.join(componentsDir, 'fixtures', 'score-thresholds.json5'),
    'SCORE_THRESHOLDS',
    'score-thresholds'
  );
}

/**
 * Inline `/fixtures/avatar-assets.json5` into the HTML as
 * `<script>window.AVATAR_ASSETS = { explorers: [...], dogs: [...] };</script>`
 * so the bundle has the full Adventure Team crew avatar roster at runtime.
 * src/components/CrewQuickEditor.html (the Adventure Team plugin) reads this
 * global via `_renderCrewModalContent` (the round-robin + random-pick
 * avatar logic). The OLD inline shape was two raw URL arrays hard-coded at
 * the top of the component (`window._EXPLORER_IMAGES` + `window._DOG_IMAGES`)
 * — those globals are now DERIVED from `_AVATAR_ASSETS` via two additional
 * `<script>` tags emitted immediately after the canonical one, so the
 * existing 8+ consumer call sites (`window._EXPLORER_IMAGES[idx % X.length]`,
 * `window._DOG_IMAGES[idx % X.length]`, random-pick helpers) keep working
 * unchanged. Drift detection in `scripts/check-inline-json5-drift.mjs`
 * compares the canonical `_AVATAR_ASSETS` global only — the two derived
 * flat-URL globals are auto-generated from it and not registered in
 * FIXTURE_TO_GLOBAL (that map tracks canonical fixtures, not derivatives).
 *
 * Same plumbing as the other SOT configs (delegates to `inlineJSON5Config`
 * for the canonical emit), plus the two extra appends for backward compat.
 */
function inlineAvatarAssetsConfig(content, componentsDir) {
  // Step 1: emit the canonical <script>window.AVATAR_ASSETS = {...};</script>
  // tag via the shared helper. The helper handles _meta stripping (per
  // its inlineJSON5Config header comment) so the canonical-vs-inline
  // fingerprint matches exactly when drift-check runs.
  content = inlineJSON5Config(
    content,
    path.join(componentsDir, 'fixtures', 'avatar-assets.json5'),
    'AVATAR_ASSETS',
    'avatar-assets'
  );

  // Step 2: append two derived <script> tags that produce the legacy
  // flat-URL globals. The derivation MUST happen AFTER the canonical
  // emit so JavaScript parse order sees AVATAR_ASSETS defined first.
  // If a future contributor refactors to inline as object spread or a
  // pre-computed IIFE, the placement order is the load-bearing contract:
  //   <script>window.AVATAR_ASSETS = {...};</script>                   // canonical
  //   <script>window._EXPLORER_IMAGES = AVATAR_ASSETS.explorers.map(...);</script>  // derived
  //   <script>window._DOG_IMAGES = AVATAR_ASSETS.dogs.map(...);</script>           // derived
  // Both derived scripts emit before </head> so they run synchronously
  // during the head-parse phase — before any consumer that lives at
  // top-level script (none in this codebase) would observe undefined
  // globals on first access.
  //
  // DEFENSIVE READS: if a future fixture is accidentally missing the
  // explorers/dogs arrays, the `|| []` + `|| ''` fallbacks keep the
  // derived globals from throwing on .map. This is "fail open" for a
  // broken fixture rather than "fail closed" — the precedent set by the
  // other SOTs (which return empty `{}` on a missing file).
  const deriveExplorers =
    '\n<script>\n' +
    'window._EXPLORER_IMAGES = (window.AVATAR_ASSETS && window.AVATAR_ASSETS.explorers || []).map(e => e.url);\n' +
    '</script>\n';
  const deriveDogs =
    '\n<script>\n' +
    'window._DOG_IMAGES = (window.AVATAR_ASSETS && window.AVATAR_ASSETS.dogs || []).map(d => d.url);\n' +
    '</script>\n';
  // The insertion map below mirrors the existing inlineJSON5Config pattern
  // (`</head>` first, then `</body>`, otherwise prepend). Order matters:
  // the explorers-derive runs first so window._EXPLORER_IMAGES is defined
  // before window._DOG_IMAGES (matching the historical source order).
  // Phase 50 PR-N12.1 fix — DERIVE ORDERING: place the derives AFTER the
  // canonical AVATAR_ASSETS script so document-order = evaluation-order.
  // The previous implementation used `content.replace('</head>', derives + '</head>')`
  // which inserted the derives BEFORE the canonical emit, putting the
  // derives in a "AVATAR_ASSETS undefined" state at evaluation time. The
  // `|| []` fallback saved it from throwing, but the legacy
  // _EXPLORER_IMAGES / _DOG_IMAGES globals were silently broken
  // (empty arrays instead of 8 + 4 URLs). This mirrors the fix in
  // inlineUnsplashAssetsConfig above. Uses indexOf (not String.replace
  // with a 3rd arg) to find the specific `</script>\n` after the
  // canonical emit.
  const canonicalTag = '<script>\nwindow.AVATAR_ASSETS = ';
  const canonicalStart = content.indexOf(canonicalTag);
  if (canonicalStart !== -1) {
    const scriptClose = '</script>\n';
    const scriptEnd = content.indexOf(scriptClose, canonicalStart);
    if (scriptEnd !== -1) {
      const insertAt = scriptEnd + scriptClose.length;
      return content.slice(0, insertAt) + deriveExplorers + deriveDogs + content.slice(insertAt);
    }
  }
  if (content.includes('</head>'))      return content.replace('</head>', deriveExplorers + deriveDogs + '</head>');
  if (content.includes('</body>'))      return content.replace('</body>', deriveExplorers + deriveDogs + '</body>');
  return deriveExplorers + deriveDogs + content;
}

/**
 * Inline `/fixtures/unsplash-assets.json5` into the HTML as
 * `<script>window.UNSPLASH_ASSETS = {...};</script>` so the bundle has the
 * full weather-background + adventure-image + inspiration-pool spec sheet
 * at runtime. Three consumer surfaces read from this single SOT:
 *
 *   • src/utils/GlobalCore.html:globalGetWeatherBackground — reads
 *     `window.UNSPLASH_ASSETS.weatherBackgrounds.rain` etc.
 *   • src/utils/GlobalCore.html's adventure-image random pick (the legacy
 *     `window.ADVENTURE_IMAGES[idx]` consumer) — derived here as
 *     a flat URL array for backward compatibility (mirrors the
 *     avatar-assets derive-script pattern).
 *   • src/components/Inspiration.html:globalGenerateInspiration reads
 *     `window.UNSPLASH_ASSETS.inspiration.{fallbacks, newMoon,
 *     fullMoon, quarterMoon, magicHour, seasons}`.
 *
 * Same plumbing as `inlineAvatarAssetsConfig` (delegates to
 * `inlineJSON5Config` for the canonical emit), plus one extra
 * append for the derived adventure-images global.
 *
 * Note: `curated-locations.json5` is intentionally NOT inlined into the
 * browser bundle — its sole consumer is src/legacy/Component_Inspiration.mjs
 * (server-side) which reads it via `config-loader.mjs#loadJson5Config`
 * directly. Skipping the browser inline saves a few KB in public/index.html.
 */
function inlineUnsplashAssetsConfig(content, componentsDir) {
  // Step 1: emit the canonical <script>window.UNSPLASH_ASSETS = {...};</script>
  // tag via the shared helper. The helper handles _meta stripping (per
  // its inlineJSON5Config header comment) so the canonical-vs-inline
  // fingerprint matches exactly when drift-check runs against
  // FIXTURE_TO_GLOBAL['unsplash-assets.json5'] = 'UNSPLASH_ASSETS'.
  content = inlineJSON5Config(
    content,
    path.join(componentsDir, 'fixtures', 'unsplash-assets.json5'),
    'UNSPLASH_ASSETS',
    'unsplash-assets'
  );

  // Step 2: append ONE derived <script> tag that produces the legacy
  // flat-URL global `window.ADVENTURE_IMAGES` from the adventures[]
  // sub-array. The single existing consumer (the inspiration card's
  // random-pick logic) takes a `urls[Math.floor(Math.random() * N)]`
  // index, so a flat URL array is the minimum-friction shape.
  //
  // DEFENSIVE READS: if a future fixture is missing the adventures array,
  // the derivation degrades gracefully to `[].map(...) → []` rather than
  // throwing — same "fail open" posture as inlineAvatarAssetsConfig.
  // Step 2a: derive flat URL array `window.ADVENTURE_IMAGES` for the
  // single legacy consumer that takes a `urls[Math.floor(Math.random() * N)]`
  // index. The defensive `|| []` keeps a malformed fixture from throwing
  // during the build wiring step.
  const deriveAdventureImages =
    '\n<script>\n' +
    'window.ADVENTURE_IMAGES = (window.UNSPLASH_ASSETS && window.UNSPLASH_ASSETS.adventures || []).map(function(a){return a.url;});\n' +
    '</script>\n';
  // Step 2b: re-bind `window.APP_URLS.ASSETS` to the canonical SOT for
  // classic-script back-compat. src/utils/Config.mjs removes ASSETS from the
  // static `export const APP_URLS = {...}` so the bottom-of-file
  // `window.APP_URLS = APP_URLS` mirror no longer publishes the subkey
  // — any consumer that reads `window.APP_URLS.ASSETS.WEATHER_RAIN`
  // would silently get `undefined`. This derive co-locates the bridge
  // with the SOT source-of-truth so a future contributor editing
  // src/utils/Config.mjs doesn't need to know this back-compat path exists.
  const deriveAPP_URLS_ASSETS =
    '\n<script>\n' +
    'window.APP_URLS = window.APP_URLS || {};\n' +
    'window.APP_URLS.ASSETS = (window.UNSPLASH_ASSETS && window.UNSPLASH_ASSETS.weatherBackgrounds) || {};\n' +
    '</script>\n';
  // Phase 50 PR-N12.1 fix — DERIVE ORDERING.
  // The previous implementation called `content.replace('</head>', bothDerives + '</head>')`
  // which inserted the derives BEFORE the canonical UNSPLASH_ASSETS
  // script. Result: the derives ran with `window.UNSPLASH_ASSETS === undefined`,
  // silently degraded to `[]` / `{}` (the `||` fallback), and the canonical
  // assignment ran AFTER. This was a latent bug masked by the `||` fallback —
  // it never threw at derive-time, but it produced a broken ADVENTURE_IMAGES
  // global (`[]` instead of the 8 hero URLs) and downstream consumers that
  // ran between the derive and the canonical (rare, but possible) saw an
  // empty array. The fix: insert the derives AFTER the canonical script
  // in the head, not before. The same pattern is mirrored in
  // inlineAvatarAssetsConfig for consistency. Placement: each derive is
  // appended immediately after the canonical emit, so the consumer can
  // rely on document order = evaluation order for the 3 globals.
  const bothDerives = deriveAdventureImages + deriveAPP_URLS_ASSETS;
  // Insert immediately AFTER the canonical UNSPLASH_ASSETS <script> close
  // tag, so document-order = evaluation-order. The canonical emit places
  // its script as `<script>window.UNSPLASH_ASSETS = {...};</script>` at
  // the head-body junction; the derives follow it. Uses indexOf (not
  // String.replace with a 3rd arg — that overload doesn't exist on the
  // string form) to find the specific `</script>\n` after the canonical
  // emit. Falls through to the head/body insertion if the canonical tag
  // isn't present (defensive: should never happen, but matches the
  // pre-fix behaviour for malformed inputs).
  const canonicalTag = '<script>\nwindow.UNSPLASH_ASSETS = ';
  const canonicalStart = content.indexOf(canonicalTag);
  if (canonicalStart !== -1) {
    const scriptClose = '</script>\n';
    const scriptEnd = content.indexOf(scriptClose, canonicalStart);
    if (scriptEnd !== -1) {
      const insertAt = scriptEnd + scriptClose.length;
      return content.slice(0, insertAt) + bothDerives + content.slice(insertAt);
    }
  }
  // Fallback (canonical tag not found, or no head/body tag): insert at
  // the head boundary, matching the pre-fix fallback path.
  if (content.includes('</head>'))      return content.replace('</head>', bothDerives + '</head>');
  if (content.includes('</body>'))      return content.replace('</body>', bothDerives + '</body>');
  return bothDerives + content;
}

/**
 * Strips JavaScript line comments (`// ...`) so the include regex
 * below doesn't accidentally match documented include references that
 * sit inside a comment. Only matches comment-only lines (after optional
 * leading whitespace), NEVER mid-line comments, to avoid stripping `//`
 * from string literals (e.g. `const url = 'https://x';`).
 *
 * This is the fix for the Gear Inventory build bubble: src/components/AllGearManager.html's
 * Phase 12 header included the literal `<?!= include('src/components/AllGearManager'); ?>`
 * inside a `//` comment describing the problem. Without this strip, the
 * regex below would match the comment and recursively inject the entire
 * file into itself until the safety cap (8 iterations) → a 36,963-line
 * fragment with broken nested CSS / script-open tags. Symptom: dialog
 * CSS or syntax errors at runtime.
 */
function stripJsLineComments(content) {
  return content.split('\n').map(line => {
    const trimmed = line.replace(/^\s*/, '');
    if (trimmed.startsWith('//')) return line.replace(/\/\/.*$/, '');
    return line;
  }).join('\n');
}

/**
 * Strips HTML block comments (`<!-- ... -->`) so the include regex below
 * doesn't accidentally match documented include-literal references that
 * sit inside an HTML comment. Multiline-safe via a stateful `<!--`/`-->`
 * walk — a greedy regex would either over-match or miss nested patterns,
 * so we walk manually instead.
 *
 * Sister helper of `stripJsLineComments` (which handles the `// ...`
 * JS-line case established in Phase 12 PR-N1 of the original
 * src/components/AllGearManager.html cycle). Both run BEFORE the include
 * regex so a future maintainer who documents an Apps-Script include
 * directive in any comment form — HTML doc-headers OR JSDoc / header
 * notes — won't trip the cycle detector.
 *
 * Phase 51 PR-N3 origin: src/components/GearPreviewOverlay.html's
 * post-PR-N2 doc-comment referenced the Apps-Script include literal
 * as a code-style example inside an HTML `<!-- -->` comment. The
 * existing scope of `stripJsLineComments` (only `//` line comments)
 * didn't catch it, so the include regex fired on the doc-comment and
 * tried to recursively inline src/components/GearPreviewOverlay.html into
 * itself, aborting the build with:
 *   "Include failed for Component_GearPreviewOverlay: Include cycle
 *   detected: Dialog → Component_GearPreviewOverlay →
 *   Component_GearPreviewOverlay"
 *
 * Scope caveat: the helper is filename-blind — a literal `<!--`
 * substring appearing inside a `<script>` block (e.g. as part of a
 * regex like `/<!--/` or a string literal `'&lt;--' + '&gt;--'`) WOULD be
 * matched and stripped through to the next `-->`. The codebase is
 * verified clean of such patterns, but a future regression could
 * silently corrupt JS. If that ever surfaces, harden the walk by
 * tracking `<script>` open/close pairs and skipping content inside.
 * For now the simpler linear walk matches `stripJsLineComments`'s
 * "strip-on-encounter" posture. Trim to the nearest `-->` on an
 * unterminated comment to honour that contract.
 */
function stripHtmlBlockComments(content) {
  let out = '';
  let i = 0;
  while (i < content.length) {
    const openIdx = content.indexOf('<!--', i);
    if (openIdx === -1) {
      out += content.slice(i);
      break;
    }
    out += content.slice(i, openIdx);
    const closeIdx = content.indexOf('-->', openIdx + 4);
    if (closeIdx === -1) {
      // Unterminated comment — drop the rest to honour the strip.
      break;
    }
    i = closeIdx + 3;
  }
  return out;
}

/**
 * Strip ESM `import` and `export` keywords from JavaScript source so it
 * can safely land inside a non-module `<script>` block. Handles:
 *   - `export const/var/let/function/class/default/async function`
 *   - `import { ... } from '...';` / `import * as X from '...';`
 *   - `import '...';` (side-effect imports)
 *   - `export { ... };` (re-export lists)
 *
 * Does NOT strip from inside comments, string literals, or regex
 * literals — uses a simple state machine that tracks those contexts.
 * This is safe for the codebase's current `.mjs` files (which use
 * `export`/`import` only at the top level or in straightforward
 * patterns).
 *
 * @param {string} content — JS source
 * @returns {string} — JS source with `import`/`export` stripped
 */
// stripEsmKeywords is now imported from ./legacy/template-strip-helpers.mjs
// (canonical shared implementation used by both the build pipeline and the
// dev/runtime renderTemplate path, so `.mjs` includes are stripped
// identically in dev and prod). The local copy was removed in the PR that
// fixed the dev-served `export default` SyntaxError.

/**
 * Scan `content` for includes inside `<script type="module">` blocks.
 * Returns a Set of include filenames (paths as they appear in the
 * include directive, e.g. "src/services/ConnectionMonitor.mjs").
 */
function findModuleContextIncludes(content) {
  const moduleFiles = new Set();
  const scriptOpenRe = /<script\b([^>]*)>/gi;
  const includeRe = /<\?!= include\(\s*['"]([^'"]+)['"]\s*\);?\s*\?>/g;

  let match;
  while ((match = scriptOpenRe.exec(content)) !== null) {
    const attrs = match[1] || '';
    const isModule = /\btype\s*=\s*["']module["']/i.test(attrs);
    if (isModule) {
      const closeTagIndex = content.indexOf('</script>', scriptOpenRe.lastIndex);
      if (closeTagIndex !== -1) {
        const blockContent = content.slice(scriptOpenRe.lastIndex, closeTagIndex);
        let incMatch;
        while ((incMatch = includeRe.exec(blockContent)) !== null) {
          moduleFiles.add(incMatch[1]);
        }
        scriptOpenRe.lastIndex = closeTagIndex + 9; // skip past </script>
      }
    }
  }

  return moduleFiles;
}

/**
 * Resolves include directives in HTML files. Iterates until no more
 * directives remain so nested includes (e.g. Dialog → src/onboarding/Onboarding_Shell →
 * src/onboarding/Onboarding_Home) are resolved in a single build pass. Without this loop,
 * inner directives from an inlined file would leak into the bundle as
 * literal `<?!= include(...) ?>` text.
 */
function resolveIncludes(content, baseDir) {
  // Phase 6a §2.3 cycle-bug fix: escape `<` inside any comment region
  // BEFORE the regex runs so documented include references (e.g. the
  // JSDoc / HTML-header examples in src/onboarding/Onboarding_Welcome.html
  // lines 21-23 — or any future comment-form example) can't trip the
  // include detector with a self-referencing cycle. This pass MUTATES
  // the text (replaces `<` with `&lt;` inside comment regions) rather
  // than deleting comments outright, so the doc text survives in the
  // bundle with the scriptlet syntax manged (`&lt;?!= include('Y');`)
  // — manifestly distinct from a real directive, so the regex skip
  // is correct, but still readable for future maintainers reading
  // public/index.html directly.
  content = escapeIncludeDirectivesInComments(content);

  // Pre-scan: detect which includes are inside `<script type="module">`
  // blocks. These .mjs files must keep their `export` keywords.
  const moduleContextFiles = findModuleContextIncludes(content);

  const includeRegex = /<\?!= include\('([^']+)'\); \?>/g;
  let prev = '';
  let next = content;
  let safetyLimit = 8; // hard cap so a malformed recursive tree can't loop forever
  while (next !== prev && safetyLimit-- > 0) {
    prev = next;
    next = next.replace(includeRegex, (match, filePath) => {
      try {
        let resolvedPath = path.join(baseDir, filePath);
        if (!fs.existsSync(resolvedPath)) {
          if (fs.existsSync(resolvedPath + '.html')) {
            resolvedPath += '.html';
          } else {
            bootLog('BUILD', `Warning: Include file not found: ${filePath}`, 'warn');
            return `<!-- Include not found: ${filePath} -->`;
          }
        }
        // Phase 6a §2.3 recursion fix: read the included file AND
        // apply the comment-aware escape pass to it BEFORE inlining.
        // Without this, JSDoc blocks inside nested-included files (e.g.
        // the `Include order (Dialog.html):` doc-block at the top of
        // src/onboarding/Onboarding_Welcome.html: lines 21-23) get copied
        // verbatim into the bundle, where their `<?!= include(...)`
        // examples surface as visible ghost markers.
        const raw = fs.readFileSync(resolvedPath, 'utf8');
        let includedContent = escapeIncludeDirectivesInComments(raw);
        // Strip ESM import/export from .mjs files that get inlined into
        // non-module <script> blocks (the server loads these same files
        // via `await import()`, which needs the `export` to mirror onto
        // context/globalThis — see server.js MIGRATED_FILES loop).
        // Strip ESM import/export from .mjs files. For module-context
        // files (inside <script type="module"> blocks), strip ONLY import
        // lines (keep export keywords). For classic-context, strip both.
        // Import lines are always stripped because some .mjs files have
        // Node.js built-in imports (e.g. `import { execFileSync } from
        // 'child_process'`) that would crash the browser.
        if (resolvedPath.endsWith('.mjs')) {
          if (moduleContextFiles.has(filePath)) {
            includedContent = includedContent.split('\n').filter(function(line) {
              return !/^\s*import\b/.test(line);
            }).join('\n');
          } else {
            includedContent = stripEsmKeywords(includedContent);
          }
        }
        bootLog('BUILD', `  ✓ Included: ${filePath}`);
        return includedContent;
      } catch (error) {
        bootLog('BUILD', `Error including ${filePath}: ${error.message}`, 'error');
        return `<!-- Error including ${filePath} -->`;
      }
    });
  }
  if (safetyLimit <= 0) {
    bootLog('BUILD', 'Warning: resolveIncludes reached safety cap; nested includes may be un-resolved.', 'warn');
  }
  return next;
}

/**
 * Fragment definitions. Heavy components (Logic Tuner, All Gear Manager,
 * Map View) are kept OUT of index.html and emitted as standalone files
 * under /public/fragments/. The client-side FragmentLoader fetches them
 * on first use and re-executes any inline <script> tags, so the dialog
 * code can keep its self-contained IIFE pattern.
 *
 * Adding a new lazy-loaded fragment:
 *   1. Add an entry to FRAGMENTS with { source, output }.
 *   2. Add the stem to FRAGMENT_REPLACEMENTS in buildHtmlBundle (or
 *      leave it as '' if the caller creates the mount div at open time).
 *   3. Wire the open function to use FragmentLoader.execScripts (JS-only)
 *      or FragmentLoader.mount (HTML+JS) in src/controllers/ModalsController.html.
 *   4. Done — FragmentLoader handles the rest.
 */
const FRAGMENTS = [
  { source: 'src/components/logicTuner/logicTuner.html',     output: 'fragments/logic-tuner.html' },
  { source: 'src/components/AllGearManager.html', output: 'fragments/all-gear-manager.html' },
  { source: 'src/components/MapView.html',        output: 'fragments/map-view.html' }
];

/**
 * Fragment replacements for the 3 heavy components. Mirrored in the
 * vite.config.mjs plugin so the Vite pipeline produces the same output
 * as `node server/build-legacy-pipeline.js`.
 *
 * Logic Tuner and All Gear Manager are JS-only fragments (their callers
 * create the mount div in modal-body at open time), so we strip them
 * with no replacement. Map View ships its own modal markup that
 * FragmentLoader.mount needs a static parent for, so we insert
 * `<div id="map-view-mount">` — the id FragmentLoader.mount('map-view',
 * 'map-view-mount') looks for at runtime.
 */
const FRAGMENT_REPLACEMENTS = {
  'Component_LogicTuner':     '',
  'Component_AllGearManager': '',
  'Component_MapView':        '<div id="map-view-mount"></div>'
};

/**
 * Resolve a single HTML bundle in memory. Used by both `buildHtmlBundle`
 * (legacy script: writes the result to disk) and the Vite plugin
 * (returns the string so Vite can hand it to Rollup). Doing the work in
 * a single helper means there's exactly one implementation of the
 * include-stripping / include-resolving / SOT-inlining pipeline — the
 * two callers can't drift apart.
 *
 * `opts.skipSOTs`: skip the 5 JSON5 inlines (used by Landing, which
 * doesn't consume any of them).
 */
function resolveBundleSync(inputPath, opts) {
  const content = fs.readFileSync(inputPath, 'utf8');
  return resolveBundleFromString(content, opts);
}

/**
 * String-form variant of `resolveBundleSync`. The Vite plugin already
 * has the source HTML in memory (Vite reads the file before calling
 * `transformIndexHtml`), so we skip the redundant file-read and operate
 * on the string directly. Same includes-stripping / include-resolving
 * / SOT-inlining pipeline — just no readFileSync at the start.
 */
function resolveBundleFromString(content, opts) {
  const skipSOTs = !!(opts && opts.skipSOTs);

  // Replace each heavy-include directive BEFORE resolveIncludes runs so
  // the include never gets inlined. The bundle sources use FULL include
  // paths (e.g. `include('src/components/logicTuner/logicTuner')`), so we
  // match both the full source path (minus .html) and the bare stem form
  // for backward compat. Plain string substitution (not a RegExp) — the
  // fragment stems are hardcoded identifiers with no regex special chars,
  // so this is safe AND avoids the regex-escape foot-gun.
  for (const frag of FRAGMENTS) {
    const stem = path.basename(frag.source, '.html');
    const srcStem = frag.source.replace(/\.html$/, ''); // e.g. src/components/logicTuner/logicTuner
    // Match every include-form the bundles have historically used:
    //   full source path  -> include('src/components/logicTuner/logicTuner')
    //   bare stem         -> include('logicTuner')
    //   Component_ prefix -> include('Component_LogicTuner') (FRAGMENT_REPLACEMENTS key convention)
    const directives = [
      "<?!= include('" + srcStem + "'); ?>",
      "<?!= include('" + stem + "'); ?>",
      "<?!= include('Component_" + stem + "'); ?>"
    ];
    // Replacement keys are historically `Component_<stem>`; fall back to
    // the bare stem for resilience.
    const replacement = Object.prototype.hasOwnProperty.call(FRAGMENT_REPLACEMENTS, 'Component_' + stem)
      ? FRAGMENT_REPLACEMENTS['Component_' + stem]
      : (Object.prototype.hasOwnProperty.call(FRAGMENT_REPLACEMENTS, stem) ? FRAGMENT_REPLACEMENTS[stem] : '');
    for (const directive of directives) {
      if (content.indexOf(directive) !== -1) {
        content = content.split(directive).join(replacement);
        const shown = directive.replace(/^.*include\('/, '').replace(/'\); \?>$/, '');
        bootLog('BUILD', "  ↪ Stripped include('" + shown + "') → " + (replacement || '(empty)'));
      }
    }
  }

  // Now resolve any remaining nested includes (Dialog → src/onboarding/Onboarding_Shell
  // → src/onboarding/Onboarding_Home etc.) so the bundle is fully flattened.
  content = resolveIncludes(content, COMPONENTS_DIR);

  if (!skipSOTs) {
    content = inlineNutritionConfig(content, COMPONENTS_DIR);
    content = inlineWeatherGearConfig(content, COMPONENTS_DIR);
    content = inlineAdviceContentConfig(content, COMPONENTS_DIR);
    content = inlineGearWeightEstimatesConfig(content, COMPONENTS_DIR);
    content = inlineScoreThresholdsConfig(content, COMPONENTS_DIR);
    content = inlineAvatarAssetsConfig(content, COMPONENTS_DIR);
    content = inlineUnsplashAssetsConfig(content, COMPONENTS_DIR);
    // NOTE: `curated-locations.json5` is intentionally NOT inlined here.
    // Its sole consumer (src/legacy/Component_Inspiration.mjs) runs server-side in
    // Node and reads the SOT directly via `loadJson5Config` — emitting
    // a browser `<script>` tag here would be dead-weight bytes in
    // public/index.html with no consumer. If a future browser caller
    // needs it, add an `inlineCuratedLocationsConfig` step here.
  }

  return content;
}

/**
 * Build a single HTML bundle (the main app shell or one of the secondary
 * pages) WITHOUT inlining the heavy components that are emitted as
 * fragments. This replaces any `<?!= include('Component_LogicTuner') ?>`
 * (and the other 2) directives in the source with the fragment's mount
 * point div (or nothing, for JS-only fragments), so the bundle can be
 * served as-is.
 *
 * Thin wrapper over `resolveBundleSync` — keeps the legacy
 * `node server/build-legacy-pipeline.js` invocation path working while letting the
 * Vite plugin reuse the same logic via the helper above.
 */
function buildHtmlBundle(inputPath, outputPath, opts) {
  bootLog('BUILD', `\nProcessing: ${path.basename(inputPath)}`);
  const content = resolveBundleSync(inputPath, opts);
  fs.writeFileSync(outputPath, content, 'utf8');
  bootLog('BUILD', `  ✓ Output: ${outputPath}`);
}

/**
 * Build a single fragment file. Fragments are emitted with their nested
 * includes resolved but WITHOUT the JSON5 inlines (the dialogs don't
 * need them — the main bundle already has them). This keeps each
 * fragment self-contained while still avoiding the ~50KB JSON5 bloat
 * being paid 3 times.
 */
function buildFragment(sourceRel, outputRel) {
  const inputPath = path.join(COMPONENTS_DIR, sourceRel);
  const outputPath = path.join(PUBLIC_DIR, outputRel);
  if (!fs.existsSync(inputPath)) {
    bootLog('BUILD', `  ⚠️  Fragment source not found: ${sourceRel}`, 'warn');
    return;
  }
  let content = fs.readFileSync(inputPath, 'utf8');
  content = resolveIncludes(content, COMPONENTS_DIR);
  fs.writeFileSync(outputPath, content, 'utf8');
  const sizeKb = (fs.statSync(outputPath).size / 1024).toFixed(1);
  bootLog('BUILD', `  ✓ Fragment: ${outputRel} (${sizeKb} KB)`);
}

/**
 * Scan built HTML for ESM keywords that would break a non-module
 * `<script>` block, WITHOUT false-positives on legitimate module
 * scripts, <style> blocks, or comment prose.
 *
 * PR-R5.1: the previous whole-file regex (`/^\s*(import|export)\s+/gm`)
 * flagged three legitimate cases:
 *   1. Real `<script type="module">` blocks — the shell ships an ESM
 *      bridge whose literal `import` statements load /js/i18n-bridge.mjs
 *      + /js/i18n-dict.mjs at runtime. Module scripts MAY contain
 *      import/export; this is intended output, not a leak.
 *   2. CSS prose inside `<style>` blocks (e.g. a comment line starting
 *      "import dialog, and all gear-related subviews/dialogs.").
 *   3. JS comment prose (e.g. "import is never evaluated at runtime").
 *
 * Strategy: single linear pass over the built HTML tracking five
 * states — inside an HTML comment, inside a <style> block, inside a
 * `<script type="module">` block (legitimate ESM — skipped), inside a
 * plain `<script>` block (the only surface where a leak matters), and
 * inside a JS block comment within a script. Only lines in a plain
 * script block, outside comments, that START with `import`/`export`
 * are reported. Linear, no string concatenation in loops, so it stays
 * fast on the ~6.5MB index.html bundle.
 *
 * @param {string} builtHtml — a single built HTML bundle/fragment
 * @returns {{ importMatches: string[], exportMatches: string[] }}
 */
function findEsmLeakLines(builtHtml) {
  const lines = builtHtml.split('\n');
  const importMatches = [];
  const exportMatches = [];
  let inHtmlComment = false;
  let inStyleBlock = false;
  let inScriptBlock = false;
  let scriptIsModule = false;
  let inJsBlockComment = false;

  /** Add a leak match if the line's first code token is import/export. */
  function checkCodeLine(line) {
    const trimmed = line.replace(/^\s*/, '');
    if (trimmed.startsWith('//')) return; // JS line comment
    if (/^import\s+/.test(trimmed)) importMatches.push(line);
    else if (/^export\s+/.test(trimmed)) exportMatches.push(line);
  }

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    // ── HTML comment state (<!-- ... -->, possibly multiline) ──────
    if (inHtmlComment) {
      if (line.indexOf('-->') !== -1) inHtmlComment = false;
      continue;
    }
    const htmlOpen = line.indexOf('<!--');
    if (htmlOpen !== -1) {
      inHtmlComment = line.indexOf('-->', htmlOpen + 4) === -1;
      // The remainder of this line after --> is real content; do not
      // scan it here — script/style tags spanning a comment boundary
      // are not a pattern in this codebase's built output.
      continue;
    }

    // ── <style> block (CSS cannot contain ESM) ─────────────────────
    if (inStyleBlock) {
      if (/<\/style\b/i.test(line)) inStyleBlock = false;
      continue;
    }
    if (/<style\b/i.test(line)) {
      inStyleBlock = !/<\/style\b/i.test(line);
      continue;
    }

    // ── <script> blocks ────────────────────────────────────────────
    if (inScriptBlock) {
      if (/<\/script\b/i.test(line)) {
        inScriptBlock = false;
        scriptIsModule = false;
        continue;
      }
      if (scriptIsModule) continue; // legitimate ESM — never a leak
      // Track JS block comments (/* ... */) across lines so prose
      // lines like "import is never evaluated..." are skipped.
      if (inJsBlockComment) {
        if (line.indexOf('*/') !== -1) inJsBlockComment = false;
        continue;
      }
      const blockOpen = line.indexOf('/*');
      if (blockOpen !== -1) {
        inJsBlockComment = line.indexOf('*/', blockOpen + 2) === -1;
        continue;
      }
      checkCodeLine(line);
      continue;
    }

    const scriptOpen = line.match(/<script\b([^>]*)>/i);
    if (scriptOpen) {
      const attrs = scriptOpen[1] || '';
      scriptIsModule = /\btype\s*=\s*["']module["']/i.test(attrs);
      inScriptBlock = !/<\/script\b/i.test(line);
      continue;
    }
  }

  return { importMatches, exportMatches };
}

/**
 * Main build function
 */
function build() {
  bootLog('BUILD', '🔨 Building HTML files...\n');

  const bundles = [
    { input: 'src/views/index-shell.html', output: 'index.html' },
    { input: 'src/views/Landing.html', output: 'landing.html', skipNutritionConfig: true }, // marketing — no Nutrition/WeatherGearService consumers
    { input: 'src/controllers/ModalsController.html', output: 'modals.html' },
    { input: 'src/views/EnvironmentView.html', output: 'environment.html' },
    { input: 'src/components/ImportDialog.html', output: 'import-dialog.html' }
  ];

  bundles.forEach(({ input, output, skipNutritionConfig }) => {
    const inputPath = path.join(COMPONENTS_DIR, input);
    const outputPath = path.join(PUBLIC_DIR, output);
    if (fs.existsSync(inputPath)) {
      buildHtmlBundle(inputPath, outputPath, { skipNutritionConfig });
    } else {
      bootLog('BUILD', `⚠️  Bundle source not found: ${input}`, 'warn');
    }
  });

  // Emit the lazy-loaded fragments. /public/fragments/ is created on
  // demand so a fresh checkout (no public/ yet) can still build clean.
  const fragmentsDir = path.join(PUBLIC_DIR, 'fragments');
  if (!fs.existsSync(fragmentsDir)) fs.mkdirSync(fragmentsDir, { recursive: true });
  bootLog('BUILD', '\n📦 Emitting lazy-loaded fragments...');
  for (const frag of FRAGMENTS) {
    buildFragment(frag.source, frag.output);
  }

  // Copy other static assets
  bootLog('BUILD', '\n📦 Copying static assets...');

  // Copy all JS files
  const jsDir = path.join(COMPONENTS_DIR, 'js');
  if (fs.existsSync(jsDir)) {
    const publicJsDir = path.join(PUBLIC_DIR, 'js');
    if (!fs.existsSync(publicJsDir)) {
      fs.mkdirSync(publicJsDir, { recursive: true });
    }

    // Exclude `*.tests.js` from the production bundle — test files are run
    // directly by `node` (or `npm test`) from the source tree and have no
    // place in the deployed `public/js/` output. The same pattern is
    // pre-existing for `src/services/MissionWindowServiceTests.js` which sits at the
    // repo root (not in `js/`) and so accidentally avoided the copy; new
    // tests added under `js/` would have shipped to users without this
    // filter.
    const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith('.js') && !f.endsWith('.tests.js'));
    jsFiles.forEach(file => {
      fs.copyFileSync(
        path.join(jsDir, file),
        path.join(publicJsDir, file)
      );
      bootLog('BUILD', `  ✓ Copied: js/${file}`);
    });
  }

  // PR-R4.5 Slice 1: widget .mjs modules → public/js/widgets/.
  // index-shell.html imports them as `/js/widgets/<Name>.mjs` (the same
  // root-absolute runtime contract as `/js/*` above). The widget files are
  // no longer inlined into the shared module block — each is a real ESM
  // module with its own scope, imported by index-shell.html.
  const widgetsDir = path.join(COMPONENTS_DIR, 'src', 'views', 'widgets');
  if (fs.existsSync(widgetsDir)) {
    const publicWidgetsDir = path.join(PUBLIC_DIR, 'js', 'widgets');
    if (!fs.existsSync(publicWidgetsDir)) {
      fs.mkdirSync(publicWidgetsDir, { recursive: true });
    }
    const widgetFiles = fs.readdirSync(widgetsDir).filter(f => f.endsWith('.mjs') && !f.endsWith('.tests.js'));
    widgetFiles.forEach(file => {
      fs.copyFileSync(path.join(widgetsDir, file), path.join(publicWidgetsDir, file));
      bootLog('BUILD', `  ✓ Copied: js/widgets/${file}`);
    });
  }

  // Copy the external client presenter mirror to public/. ApiKeyManager is
  // authored as ESM under src/legacy/, but its compatibility URL remains a
  // classic script, so strip the module keyword while generating the mirror.
  const clientScripts = ['src/presenters/PluginsPresenter.js'];
  clientScripts.forEach(file => {
    const srcPath = path.join(COMPONENTS_DIR, file);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, path.join(PUBLIC_DIR, file));
      bootLog('BUILD', `  ✓ Copied: ${file}`);
    }
  });
  const apiKeyManagerSource = path.join(COMPONENTS_DIR, 'src', 'legacy', 'ApiKeyManager.mjs');
  if (fs.existsSync(apiKeyManagerSource)) {
    const classicApiKeyManager = stripEsmKeywords(fs.readFileSync(apiKeyManagerSource, 'utf8'));
    fs.writeFileSync(path.join(PUBLIC_DIR, 'ApiKeyManager.js'), classicApiKeyManager, 'utf8');
    bootLog('BUILD', '  ✓ Generated: ApiKeyManager.js from src/legacy/ApiKeyManager.mjs');
  }

  // Copy CSS files
  const cssFiles = fs.readdirSync(COMPONENTS_DIR).filter(f => f.endsWith('.css') || f.endsWith('.html') && f.includes('Styles'));
  cssFiles.forEach(file => {
    if (file.includes('Styles') || file.includes('Theme') || file.includes('Typography')) {
      fs.copyFileSync(
        path.join(COMPONENTS_DIR, file),
        path.join(PUBLIC_DIR, file)
      );
      bootLog('BUILD', `  ✓ Copied: ${file}`);
    }
  });

  // Copy _redirects file if it exists
  const redirectsPath = path.join(COMPONENTS_DIR, '_redirects');
  if (fs.existsSync(redirectsPath)) {
    fs.copyFileSync(redirectsPath, path.join(PUBLIC_DIR, '_redirects'));
    bootLog('BUILD', '  ✓ Copied: _redirects');
  }

  // ── Post-build validation: ESM leak check ──────────────────────
  // If any `export` or `import` keywords survive in a NON-MODULE
  // `<script>` block, the browser will throw runtime errors (non-module
  // <script> context). This guard catches a broken `stripEsmKeywords`
  // before the page loads. Covers all 5 bundles + 3 fragments.
  //
  // PR-R5.1: the scan is now aware of legitimate ESM. The shell ships a
  // real `<script type="module">` bridge whose literal `import`
  // statements load /js/i18n-bridge.mjs + /js/i18n-dict.mjs at runtime
  // (module scripts MAY contain import/export — that is intended
  // output, not a leak). CSS prose inside <style> blocks and JS
  // comment prose (e.g. "import dialog, ..." / "import is never
  // evaluated...") also false-positived the old whole-file regex. The
  // scan now inspects ONLY non-module <script> bodies, with HTML
  // comments, <style> blocks, and JS comments masked out.
  bootLog('BUILD', '\n🔍 Post-build validation: checking for ESM leaks...');
  const allBuiltHtml = [
    'index.html', 'landing.html', 'modals.html', 'environment.html', 'import-dialog.html',
    'fragments/logic-tuner.html', 'fragments/all-gear-manager.html', 'fragments/map-view.html'
  ];
  let totalLeaks = 0;
  const leakyFiles = [];
  for (const rel of allBuiltHtml) {
    const filePath = path.join(PUBLIC_DIR, rel);
    if (!fs.existsSync(filePath)) continue;
    const built = fs.readFileSync(filePath, 'utf8');
    const { importMatches, exportMatches } = findEsmLeakLines(built);
    const leakCount = (exportMatches ? exportMatches.length : 0) + (importMatches ? importMatches.length : 0);
    if (leakCount > 0) {
      totalLeaks += leakCount;
      leakyFiles.push({ rel, leakCount, exportMatches, importMatches });
    }
  }
  if (totalLeaks > 0) {
    bootLog('BUILD', `\n⚠️  ESM keyword check: ${totalLeaks} export/import keyword(s) across ${leakyFiles.length} file(s).`, 'warn');
    for (const lf of leakyFiles) {
      bootLog('BUILD', `   ${lf.rel}: ${lf.leakCount} mention(s)`, 'warn');
      if (lf.exportMatches) lf.exportMatches.slice(0, 3).forEach(l => bootLog('BUILD', '     export: ' + l.trim().substring(0, 80), 'warn'));
      if (lf.importMatches) lf.importMatches.slice(0, 3).forEach(l => bootLog('BUILD', '     import: ' + l.trim().substring(0, 80), 'warn'));
    }
    bootLog('BUILD', '   Some may be legitimate ESM inside <script type="module"> blocks.', 'warn');
    bootLog('BUILD', '   Build continues (non-fatal advisory).', 'warn');
  } else {
    bootLog('BUILD', '  ✓ Zero ESM keywords in all built output.');
  }

  bootLog('BUILD', '\n✅ Build complete!');
  bootLog('BUILD', `📁 Output directory: ${PUBLIC_DIR}`);
}

// Export helpers for downstream consumers (e.g. vite.config.mjs).
// `build()` is intentionally NOT exported — invoking it as a side-effect
// when this module is required would surprise Vite and re-run the build
// mid-config. Consumers should call `build()` directly (it's wrapped in
// the `require.main === module` guard below) or copy the relevant
// helpers into their own pipeline.
module.exports = {
  resolveIncludes,
  inlineJSON5Config,
  inlineNutritionConfig,
  inlineWeatherGearConfig,
  inlineAdviceContentConfig,
  inlineGearWeightEstimatesConfig,
  inlineScoreThresholdsConfig,
  inlineAvatarAssetsConfig,
  inlineUnsplashAssetsConfig,
  resolveBundleSync,
  resolveBundleFromString,
  buildHtmlBundle,
  buildFragment,
  build,
  findEsmLeakLines,
  stripEsmKeywords,
  FRAGMENTS,
  FRAGMENT_REPLACEMENTS,
  COMPONENTS_DIR,
  PUBLIC_DIR,
};

// Run build only when invoked as a script (`node server/build-legacy-pipeline.js`),
// not when required as a module. This guard is what lets
// `vite.config.mjs` reuse the helpers above without triggering a build
// at config-load time.
if (require.main === module) {
  build();
}

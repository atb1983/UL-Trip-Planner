/**
 * Build script to resolve Google Apps Script includes
 * Converts <?!= include('file') ?> to actual file contents
 */

const fs = require('fs');
const path = require('path');
const json5Loader = require('./json5-loader');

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
    console.warn(`  ⚠️  ${path.basename(configPath)} not found — injecting empty {}. Consumer will fall back to its built-in defaults.`);
    if (content.includes('</head>'))      return content.replace('</head>', injection + '</head>');
    if (content.includes('</body>'))      return content.replace('</body>', injection + '</body>');
    return injection + content;
  }

  let parsed;
  try {
    ({ parsed } = json5Loader.loadJson5Config(configPath));
  } catch (e) {
    console.error(`  ❌ ${e.message}`);
    return content;
  }

  // Use JSON.stringify(parsed) for the script tag so the optional _meta
  // block (stripped by the loader) doesn't leak into the browser bundle.
  // JSON is a strict subset of JS, so the script tag is valid.
  const script = `\n<script>\nwindow.${globalVar} = ${JSON.stringify(parsed)};\n</script>\n`;
  console.log(`  ✓ Inlined ${path.basename(configPath)} as window.${globalVar}`);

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
 * Inline `/fixtures/weather-gear-config.json5` into the HTML as
 * `<script>window.WEATHER_GEAR_CONFIG = {...};</script>` so the bundle has the
 * full weather→gear optimization spec at runtime. The two consuming JS services
 * (WeatherProcessingService.determineWeatherBasedExtras in particular) read
 * this single source of truth instead of relying on hard-coded magic numbers
 * scattered across APP_CONSTANTS / WeatherProcessingService / MissionPlanner.
 *
 * Same plumbing as `inlineNutritionConfig` — both use `inlineJSON5Config`.
 */
function inlineWeatherGearConfig(content, componentsDir) {
  return inlineJSON5Config(
    content,
    path.join(componentsDir, 'fixtures', 'weather-gear-config.json5'),
    'WEATHER_GEAR_CONFIG',
    'weather-gear'
  );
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
 * read `window.GEAR_WEIGHT_ESTIMATES` first and fall back to
 * `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES` (the server-side mirror in Config.js)
 * for non-browser contexts. Same plumbing as the other SOT configs.
 */
function inlineGearWeightEstimatesConfig(content, componentsDir) {
  return inlineJSON5Config(
    content,
    path.join(componentsDir, 'fixtures', 'gear-weight-estimates.json5'),
    'GEAR_WEIGHT_ESTIMATES',
    'gear-weight-estimates'
  );
}

/**
 * Inline `/fixtures/score-thresholds.json5` into the HTML as
 * `<script>window.SCORE_THRESHOLDS = {...};</script>` so the bundle has the
 * full advisory / safety-threshold spec at runtime. Every planner, weather
 * processor, advice module, and situation-report view that consults a
 * wind/rain/temp/UV/penalty threshold reads this global first and falls back
 * to `APP_CONSTANTS.SCORE_THRESHOLDS` (the server-side mirror in Config.js)
 * for non-browser contexts.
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
 * Resolves include directives in HTML files. Iterates until no more
 * directives remain so nested includes (e.g. Dialog → Wizard_TripSetup →
 * Step_Dashboard) are resolved in a single build pass. Without this loop,
 * inner directives from an inlined file would leak into the bundle as
 * literal `<?!= include(...) ?>` text.
 */
function resolveIncludes(content, baseDir) {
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
            console.warn(`Warning: Include file not found: ${filePath}`);
            return `<!-- Include not found: ${filePath} -->`;
          }
        }
        const includedContent = fs.readFileSync(resolvedPath, 'utf8');
        console.log(`  ✓ Included: ${filePath}`);
        return includedContent;
      } catch (error) {
        console.error(`Error including ${filePath}:`, error.message);
        return `<!-- Error including ${filePath} -->`;
      }
    });
  }
  if (safetyLimit <= 0) {
    console.warn(`Warning: resolveIncludes reached safety cap; nested includes may be un-resolved.`);
  }
  return next;
}

/**
 * Process a single HTML file
 */
function processHtmlFile(inputPath, outputPath, opts = {}) {
  console.log(`\nProcessing: ${path.basename(inputPath)}`);

  let content = fs.readFileSync(inputPath, 'utf8');

  // Resolve includes first so the nutrition-config script sees the fully-flattened
  // HTML for its <head>/<body> injection anchors.
  content = resolveIncludes(content, COMPONENTS_DIR);

  // Inline /nutrition-config.json5 as window.NUTRITION_CONFIG unless this
  // output page doesn't need it (e.g. the Landing/marketing page).
  if (!opts.skipNutritionConfig) {
    content = inlineNutritionConfig(content, COMPONENTS_DIR);
  }

  // Inline /weather-gear-config.json5 as window.WEATHER_GEAR_CONFIG.
  // Skipped only on pages where the planner/gear flow doesn't run, so the
  // Landing/marketing page opts out (no mission planning on it).
  if (!opts.skipNutritionConfig) {
    content = inlineWeatherGearConfig(content, COMPONENTS_DIR);
  }

  // Inline /advice-content.json5 as window.ADVICE_CONTENT. Same skip flag as
  // nutrition + weather-gear — the Landing/marketing page opts out (no
  // AdviceEngine consumer on it). AdviceEngine.getRandomULTip() has a typeof
  // guard so a missing global degrades to a hard-coded fallback tip rather
  // than throwing.
  if (!opts.skipNutritionConfig) {
    content = inlineAdviceContentConfig(content, COMPONENTS_DIR);
  }

  // Inline /gear-weight-estimates.json5 as window.GEAR_WEIGHT_ESTIMATES.
  // Same skip flag — the Landing/marketing page opts out (no planner
  // consumer on it). MissionPlanner._getEstimatedWeight has a typeof
  // guard that falls back to APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES so a
  // missing global degrades to the pre-refactor behaviour.
  if (!opts.skipNutritionConfig) {
    content = inlineGearWeightEstimatesConfig(content, COMPONENTS_DIR);
  }

  // Inline /score-thresholds.json5 as window.SCORE_THRESHOLDS. Same skip
  // flag — the Landing/marketing page opts out (no planner/weather/advice
  // consumer on it). Every consumer site has a typeof guard that falls
  // back to APP_CONSTANTS.SCORE_THRESHOLDS so a missing global degrades to
  // the pre-refactor behaviour.
  if (!opts.skipNutritionConfig) {
    content = inlineScoreThresholdsConfig(content, COMPONENTS_DIR);
  }

  // Write processed file
  fs.writeFileSync(outputPath, content, 'utf8');
  console.log(`  ✓ Output: ${outputPath}`);
}

/**
 * Main build function
 */
function build() {
  console.log('🔨 Building HTML files...\n');

  const filesToProcess = [
    { input: 'Dialog.html', output: 'index.html' },
    { input: 'Landing.html', output: 'landing.html', skipNutritionConfig: true }, // marketing — no Nutrition/WeatherGearService consumers
    { input: 'Client_Modals.html', output: 'modals.html' },
    { input: 'Client_Environment_UI.html', output: 'environment.html' },
    { input: 'Component_LogicTuner.html', output: 'logic-tuner.html' },
    { input: 'Component_ImportDialog.html', output: 'import-dialog.html' }
  ];

  filesToProcess.forEach(({ input, output, skipNutritionConfig }) => {
    const inputPath = path.join(COMPONENTS_DIR, input);
    const outputPath = path.join(PUBLIC_DIR, output);

    if (fs.existsSync(inputPath)) {
      processHtmlFile(inputPath, outputPath, { skipNutritionConfig });
    } else {
      console.warn(`⚠️  Source file not found: ${input}`);
    }
  });

  // Copy other static assets
  console.log('\n📦 Copying static assets...');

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
    // pre-existing for `MissionWindowServiceTests.js` which sits at the
    // repo root (not in `js/`) and so accidentally avoided the copy; new
    // tests added under `js/` would have shipped to users without this
    // filter.
    const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith('.js') && !f.endsWith('.tests.js'));
    jsFiles.forEach(file => {
      fs.copyFileSync(
        path.join(jsDir, file),
        path.join(publicJsDir, file)
      );
      console.log(`  ✓ Copied: js/${file}`);
    });
  }

  // Copy ApiKeyManager.js and PluginsPresenter.js to public/
  const clientScripts = ['ApiKeyManager.js', 'PluginsPresenter.js'];
  clientScripts.forEach(file => {
    const srcPath = path.join(COMPONENTS_DIR, file);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, path.join(PUBLIC_DIR, file));
      console.log(`  ✓ Copied: ${file}`);
    }
  });

  // Copy CSS files
  const cssFiles = fs.readdirSync(COMPONENTS_DIR).filter(f => f.endsWith('.css') || f.endsWith('.html') && f.includes('Styles'));
  cssFiles.forEach(file => {
    if (file.includes('Styles') || file.includes('Theme') || file.includes('Typography')) {
      fs.copyFileSync(
        path.join(COMPONENTS_DIR, file),
        path.join(PUBLIC_DIR, file)
      );
      console.log(`  ✓ Copied: ${file}`);
    }
  });

  // Copy _redirects file if it exists
  const redirectsPath = path.join(COMPONENTS_DIR, '_redirects');
  if (fs.existsSync(redirectsPath)) {
    fs.copyFileSync(redirectsPath, path.join(PUBLIC_DIR, '_redirects'));
    console.log('  ✓ Copied: _redirects');
  }

  console.log('\n✅ Build complete!');
  console.log(`📁 Output directory: ${PUBLIC_DIR}`);
}

// Run build
build();

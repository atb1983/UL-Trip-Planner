#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const SURFACES_PATH = path.join(PROJECT_ROOT, 'fixtures', 'plugin-surfaces.json5');
const CATALOGUE_PATH = path.join(PROJECT_ROOT, 'src', 'widgets', 'widget-catalogue.mjs');
const CLI_PATH = path.join(PROJECT_ROOT, 'scripts', 'audit-widget-plugin-mappings.mjs');

const read = (p) => fs.readFileSync(p, 'utf8');

/**
 * Write a temp copy of a fixture so a mutation never touches the real file.
 *
 * `mutate` MUST change the text: a `String.replace` whose needle no longer
 * matches returns the input unchanged, and the row then asserts against the
 * UNMUTATED tree and passes for the wrong reason. That is not hypothetical —
 * the wrongOwner row below carries a comment about exactly that needle, and a
 * mutation harness that cannot tell it apart from a passing check is
 * indistinguishable from a disabled gate. So the no-op throws here.
 */
function tempCopy(sourcePath, mutate) {
  const original = read(sourcePath);
  const mutated = mutate(original);
  assert.notEqual(mutated, original, `the mutation for ${path.basename(sourcePath)} changed nothing — its needle no longer matches (asserting against an unmutated tree would pass for the wrong reason)`);
  const tmp = path.join(os.tmpdir(), `audit-widget-plugins-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(tmp, { recursive: true });
  const target = path.join(tmp, path.basename(sourcePath));
  fs.writeFileSync(target, mutated, 'utf8');
  return target;
}

(async () => {
  const { auditWidgetPluginMappings } = await import('./audit-widget-plugin-mappings.mjs');

  // ── Baseline: the real sources must pass cleanly. ──────────────────
  const baseline = auditWidgetPluginMappings();
  assert.equal(baseline.errors.length, 0, 'current widget catalogue maps cleanly to the plugin catalog: ' + baseline.errors.join('; '));

  // ── Unknown pluginId → hard error (the Support bug class). ────────
  // slot-support is a system-plugin dashboard widget; flipping its
  // pluginId to something undeclared must fail the audit.
  const unknownPlugin = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("pluginId: 'system', desc: 'Support the Trip Dialed", "pluginId: 'support', desc: 'Support the Trip Dialed"));
  const unknownResult = auditWidgetPluginMappings({ cataloguePath: unknownPlugin });
  assert.ok(
    unknownResult.errors.some((e) => e.includes('slot-support') && e.includes('unknown plugin')),
    'unknown pluginId must fail the audit (' + unknownResult.errors.join('; ') + ')'
  );

  // ── Ownership parity: catalogue must agree with the surface map. ────
  const wrongOwner = tempCopy(CATALOGUE_PATH, (src) =>
    // (the tripSlot field sits between tier and desc in the real catalogue
    // line — the mutation must span it or the replace silently no-ops)
    src.replace("pluginId: 'sky', tier: 'pro', tripSlot: 'slot-celestial-at', desc: 'Sunrise/sunset timeline", "pluginId: 'celestial', tier: 'pro', tripSlot: 'slot-celestial-at', desc: 'Sunrise/sunset timeline"));
  const wrongOwnerResult = auditWidgetPluginMappings({ cataloguePath: wrongOwner });
  assert.ok(
    wrongOwnerResult.errors.some((e) => e.includes('slot-skyline') && e.includes('surface map')),
    'catalogue pluginId disagreeing with the surface map must fail the audit (' + wrongOwnerResult.errors.join('; ') + ')'
  );

  // ── Surface coverage: a declared surface slot needs a catalogue entry. ─
  // Trail Tips is Active-Trip-only (slot-mission-tips-at) — removing its
  // gallery entry must fail the audit because the `travelHelper` plugin (its
  // owner since 2026-10-18) still declares the surface.
  const missingEntry = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace(/\s*\{ id: 'slot-mission-tips-at'[^\n]*\n/, '\n'));
  const missingEntryResult = auditWidgetPluginMappings({ cataloguePath: missingEntry });
  assert.ok(
    missingEntryResult.errors.some((e) => e.includes('slot-mission-tips-at') && e.includes('has no entry')),
    'a surface slot missing from the catalogue must fail the audit (' + missingEntryResult.errors.join('; ') + ')'
  );

  // ── Widget with no pluginId → hard error. ───────────────────────────
  // slot-support is a system-plugin dashboard widget; dropping its
  // pluginId must fail the audit.
  const noPluginId = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("pluginId: 'system', desc: 'Support the Trip Dialed", "desc: 'Support the Trip Dialed"));
  const noPluginIdResult = auditWidgetPluginMappings({ cataloguePath: noPluginId });
  assert.ok(
    noPluginIdResult.errors.some((e) => e.includes('slot-support') && e.includes('no pluginId')),
    'a catalogue widget without pluginId must fail the audit (' + noPluginIdResult.errors.join('; ') + ')'
  );

  // ── Registry meta with an unknown pluginId → hard error (the Water
  //    Radar / Hydration bug class: 'hydration' is not a plugin id, so
  //    _pluginUnavailable fails closed and clears the slot on every mount). ──
  const META_CATALOGUE_PATH = path.join(PROJECT_ROOT, 'src', 'views', 'widgets', 'WidgetCatalogue.mjs');
  // The needle must be the OWNER the hydration meta actually declares
  // (`hydrationNutrition`): it said 'weather' until 2026-10, so a needle naming
  // weather stopped matching and the mutation silently became a no-op.
  const unknownMetaPlugin = tempCopy(META_CATALOGUE_PATH, (src) =>
    src.replace("pluginId: 'hydrationNutrition', tier: 'pro', galleryFeatured: true", "pluginId: 'hydration', tier: 'pro', galleryFeatured: true"));
  const unknownMetaResult = auditWidgetPluginMappings({ metaCataloguePath: unknownMetaPlugin });
  assert.ok(
    unknownMetaResult.errors.some((e) => e.includes('HydrationTracker') && e.includes('unknown plugin')),
    'a registry meta with an unknown pluginId must fail the audit (' + unknownMetaResult.errors.join('; ') + ')'
  );

  // ── A new unsurfaced slot must be blocked unless allowlisted. ───────
  const unsurfacedEntry = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace(
      "window.__WIDGETS_CATALOGUE = WIDGETS;",
      "WIDGETS.push({ id: 'slot-mystery', label: 'Mystery', icon: '❓', category: 'planning', type: 'grid', pluginId: 'system', desc: 'Unsurfaced test widget.' });\n    window.__WIDGETS_CATALOGUE = WIDGETS;"
    )
  );
  const unsurfacedResult = auditWidgetPluginMappings({ cataloguePath: unsurfacedEntry });
  assert.ok(
    unsurfacedResult.errors.some((e) => e.includes('slot-mystery') && e.includes('no widget-surface declaration')),
    'an unsurfaced catalogue slot must fail the audit unless allowlisted (' + unsurfacedResult.errors.join('; ') + ')'
  );

  // ── Allowlisted unsurfaced slots surface as warnings, not failures. ─
  // 2026-08: Elevation Profile became Active-Trip-only, so it no longer has
  // a dashboard catalogue entry and the allowlist is empty — the baseline
  // must carry no slot-elevation warning (and no unsurfaced warnings at all).
  const baselineWarnings = baseline.warnings.filter((w) => w.includes('slot-elevation'));
  assert.ok(baselineWarnings.length === 0, 'slot-elevation no longer surfaces an unsurfaced ambiguity warning');
  assert.equal(baseline.warnings.length, 0, 'no allowlisted unsurfaced slots remain in the baseline: ' + baseline.warnings.join('; '));

  // ── Check 7, the plugin DISPLAY maps (window.__WIDGET_PLUGIN_* in the
  //    same file as the catalogue). One row per way each can rot. ────────

  // A key that is not a plugin id. `nutrition` / `hydration` / `trends` were
  // real entries until this check existed: globalIsPluginEnabled() fails
  // closed for them, so no surface could ever read them — data that reads as
  // coverage. One row per map, because the two maps are read by different
  // surfaces and a check that only looked at one would leave the other open.
  const phantomIconKey = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("      'system': '🔧',\n      'weather': '🌤️',", "      'system': '🔧',\n      'nutrition': '🍎',\n      'weather': '🌤️',"));
  const phantomIconResult = auditWidgetPluginMappings({ cataloguePath: phantomIconKey });
  assert.ok(
    phantomIconResult.errors.some((e) => e.includes('__WIDGET_PLUGIN_ICONS') && e.includes("'nutrition'") && e.includes('not a plugin id')),
    'a non-plugin key in __WIDGET_PLUGIN_ICONS must fail the audit (' + phantomIconResult.errors.join('; ') + ')'
  );

  const phantomLabelKey = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("      'weather': 'Weather',\n", "      'weather': 'Weather',\n      'trends': 'Trends',\n"));
  const phantomLabelResult = auditWidgetPluginMappings({ cataloguePath: phantomLabelKey });
  assert.ok(
    phantomLabelResult.errors.some((e) => e.includes('__WIDGET_PLUGIN_LABELS') && e.includes("'trends'") && e.includes('not a plugin id')),
    'a non-plugin key in __WIDGET_PLUGIN_LABELS must fail the audit (' + phantomLabelResult.errors.join('; ') + ')'
  );

  // A widget-owning plugin with no label. The gallery resolves a group header
  // through `widget.gallery.plugin.<id>` → this map → the raw id, so the
  // failure is a header reading "adventureTeam". weather owns five slots.
  const ownerNoLabel = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("      'weather': 'Weather',\n", ''));
  const ownerNoLabelResult = auditWidgetPluginMappings({ cataloguePath: ownerNoLabel });
  assert.ok(
    ownerNoLabelResult.errors.some((e) => e.includes("plugin 'weather' owns a gallery widget") && e.includes('__WIDGET_PLUGIN_LABELS')),
    'a widget-owning plugin with no label must fail the audit (' + ownerNoLabelResult.errors.join('; ') + ')'
  );

  // The same for the glyph: missing icon entry AND a wrong glyph are separate
  // rows, because the second is the interesting one — the map is a COPY of
  // the fixture's `icon`, so a divergence is the copy drifting from its owner.
  const ownerNoIcon = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("      'system': '🔧',\n      'weather': '🌤️',", "      'system': '🔧',"));
  const ownerNoIconResult = auditWidgetPluginMappings({ cataloguePath: ownerNoIcon });
  assert.ok(
    ownerNoIconResult.errors.some((e) => e.includes("plugin 'weather' owns a gallery widget") && e.includes('__WIDGET_PLUGIN_ICONS')),
    'a widget-owning plugin with no icon must fail the audit (' + ownerNoIconResult.errors.join('; ') + ')'
  );

  const iconDrift = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("      'weather': '🌤️',\n      'celestial': '🔭',", "      'weather': '🌦️',\n      'celestial': '🔭',"));
  const iconDriftResult = auditWidgetPluginMappings({ cataloguePath: iconDrift });
  assert.ok(
    iconDriftResult.errors.some((e) => e.includes('__WIDGET_PLUGIN_ICONS') && e.includes('the fixture is the owner')),
    'an icon that disagrees with plugin-surfaces.json5 must fail the audit (' + iconDriftResult.errors.join('; ') + ')'
  );

  // A brand SVG that no longer exists on disk. These are twenty hand-written
  // filenames; a rename in src/assets/svg/plugins/ breaks every gallery glyph
  // at once and nothing else in the app would notice.
  const svgMissing = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace("'weather': 'weather.svg',", "'weather': 'weather-renamed-by-mistake.svg',"));
  const svgMissingResult = auditWidgetPluginMappings({ cataloguePath: svgMissing });
  assert.ok(
    svgMissingResult.errors.some((e) => e.includes('__WIDGET_PLUGIN_SVG') && e.includes('does not exist')),
    'a brand SVG path that resolves to no file must fail the audit (' + svgMissingResult.errors.join('; ') + ')'
  );

  // ── The anti-no-op row: a renamed map must FAIL, not pass vacuously.
  //    Every check above reads a global; if the global is renamed, the honest
  //    answer is "I cannot see this map", never a clean tree. The floor fires
  //    on the same mutation, which is why both are asserted. ───────────────
  const renamedMap = tempCopy(CATALOGUE_PATH, (src) =>
    src.replace('window.__WIDGET_PLUGIN_ICONS = {', 'window.__WIDGET_PLUGIN_ICONS_TYPO = {'));
  const renamedMapResult = auditWidgetPluginMappings({ cataloguePath: renamedMap });
  assert.ok(
    renamedMapResult.errors.some((e) => e.includes('window.__WIDGET_PLUGIN_ICONS is missing or is not an object')),
    'a display map that cannot be read must fail the audit (' + renamedMapResult.errors.join('; ') + ')'
  );
  assert.ok(
    renamedMapResult.errors.some((e) => e.includes('anti-no-op floor') && e.includes('icon')),
    'an unreadable map must also trip its anti-no-op floor (' + renamedMapResult.errors.join('; ') + ')'
  );

  // ── The floors are measured against a REAL corpus, not a remembered one.
  //    A gate that reports clean because it read nothing is the failure mode
  //    every floor in this repo exists to make impossible. ────────────────
  assert.ok(baseline.stats.plugins >= 20, 'the sweep reads a real plugin corpus: ' + baseline.stats.plugins);
  assert.ok(baseline.stats.widgets >= 20, 'the sweep reads a real gallery corpus: ' + baseline.stats.widgets);
  assert.ok(baseline.stats.ownerPlugins >= 10, 'the sweep finds widget-owning plugins to hold to the display maps: ' + baseline.stats.ownerPlugins);
  assert.equal(baseline.stats.icons, baseline.stats.plugins, 'every plugin carries a gallery glyph (one per plugin)');
  assert.ok(baseline.stats.labels >= 10 && baseline.stats.svg >= 10, 'all three display maps are populated: ' + JSON.stringify(baseline.stats));

  // ── CLI exits 0 with the OK banner. ─────────────────────────────────
  const cli = spawnSync(process.execPath, [CLI_PATH], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0, `audit CLI exits 0: ${cli.stderr}`);
  assert.match(cli.stdout, /\[audit:widget-plugins\] OK/);
  // The banner prints what it measured, so a run that read a smaller corpus is
  // visible in the log rather than only in the exit code.
  assert.match(cli.stdout, /display maps: \d+ label\(s\), \d+ icon\(s\), \d+ brand svg\(s\)/);

  console.log('audit-widget-plugin-mappings.tests.js: all assertions passed');
})().catch((error) => {
  console.error('audit-widget-plugin-mappings.tests.js FAILED:', error);
  process.exit(1);
});

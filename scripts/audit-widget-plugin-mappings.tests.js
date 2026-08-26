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

/** Write a temp copy of a fixture so a mutation never touches the real file. */
function tempCopy(sourcePath, mutate) {
  const tmp = path.join(os.tmpdir(), `audit-widget-plugins-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(tmp, { recursive: true });
  const target = path.join(tmp, path.basename(sourcePath));
  fs.writeFileSync(target, mutate(read(sourcePath)), 'utf8');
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
  // gallery entry must fail the audit because the tips plugin still
  // declares the surface.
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
  const unknownMetaPlugin = tempCopy(META_CATALOGUE_PATH, (src) =>
    src.replace("pluginId: 'weather', tier: 'pro', galleryFeatured: true", "pluginId: 'hydration', tier: 'pro', galleryFeatured: true"));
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

  // ── CLI exits 0 with the OK banner. ─────────────────────────────────
  const cli = spawnSync(process.execPath, [CLI_PATH], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0, `audit CLI exits 0: ${cli.stderr}`);
  assert.match(cli.stdout, /\[audit:widget-plugins\] OK/);

  console.log('audit-widget-plugin-mappings.tests.js: all assertions passed');
})().catch((error) => {
  console.error('audit-widget-plugin-mappings.tests.js FAILED:', error);
  process.exit(1);
});

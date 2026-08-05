#!/usr/bin/env node
/**
 * audit-widget-plugin-mappings.mjs
 * =================================
 * Executable guard for the widget ↔ plugin ownership contract.
 *
 * The widget gallery (src/widgets/widget-catalogue.mjs → window.__WIDGETS_CATALOGUE)
 * hides any widget whose owning plugin is unknown or disabled. Plugins are
 * declared in fixtures/plugin-surfaces.json5 (the single source of truth) and
 * window.globalIsPluginEnabled() FAILS CLOSED for plugin ids that do not exist
 * in the catalog. A stale pluginId in the widget catalogue therefore makes a
 * widget permanently invisible in the gallery — the exact bug that hid the
 * Trip Preparation / Support / Travel Tips widgets (fixed 2026-08).
 *
 * Checks (documented in docs/widget-plugin-architecture.md):
 *   1. UNKNOWN PLUGIN — every catalogue widget.pluginId must exist in the
 *      plugin catalog (plugin-surfaces.json5). Unknown ids are hard errors.
 *   2. OWNERSHIP PARITY — when a widget slot IS declared in a plugin's
 *      surfaces.widget, the catalogue pluginId must equal the surface owner.
 *      The surfaces map is the authority.
 *   3. SURFACE COVERAGE — every slot declared in surfaces.widget must have a
 *      catalogue entry, or the gallery cannot show/toggle it.
 *   4. UNSURFACED SLOTS — catalogue slots with NO surface declaration are a
 *      contract violation unless explicitly allowlisted below (documented
 *      known ambiguities). This prevents silent always-on widgets.
 *
 * Usage: node scripts/audit-widget-plugin-mappings.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SURFACES_PATH = path.join(PROJECT_ROOT, 'fixtures', 'plugin-surfaces.json5');
const CATALOGUE_PATH = path.join(PROJECT_ROOT, 'src', 'widgets', 'widget-catalogue.mjs');
const DOC_REF = 'docs/widget-plugin-architecture.md';

/**
 * Slots that intentionally have no plugin-surface declaration yet.
 * These are documented ambiguities (dashboard treats them as always-on while
 * the gallery gates them by the catalogue pluginId). Adding a slot here
 * requires updating docs/widget-plugin-architecture.md — do not grow this
 * list casually; declaring real ownership in plugin-surfaces.json5 is the fix.
 */
const KNOWN_UNSURFACED_SLOTS = new Set(['slot-elevation']);

/**
 * Parse fixtures/plugin-surfaces.json5 (JSON5: comments + trailing commas).
 * Mirrors the loader in scripts/build-plugin-catalog.mjs.
 * @returns {Array<object>} plugin entries
 */
function loadPluginSurfaces(filePath = SURFACES_PATH) {
  let raw = fs.readFileSync(filePath, 'utf8');
  raw = raw.replace(/\/\*[\s\S]*?\*\//g, '');       // /* block comments */
  raw = raw.replace(/^\s*\/\/.*$/gm, '');           // // line comments
  raw = raw.replace(/,(\s*[}\]])/g, '$1');          // trailing commas

  const bracketStart = raw.indexOf('[');
  const bracketEnd = raw.lastIndexOf(']');
  if (bracketStart < 0 || bracketEnd < 0) {
    throw new Error('plugin-surfaces.json5: no top-level [ … ] array found');
  }
  const arrayLiteral = raw.slice(bracketStart, bracketEnd + 1);

  let parsed;
  try {
    parsed = new Function('return (' + arrayLiteral + ');')();
  } catch (e) {
    throw new Error(`plugin-surfaces.json5: parse failed: ${e.message}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error('plugin-surfaces.json5: top-level value is not an array');
  }
  return parsed;
}

/**
 * Extract window.__WIDGETS_CATALOGUE from src/widgets/widget-catalogue.mjs
 * by evaluating it in a sandbox (same technique as
 * src/widgets/retired-dashboard-widgets.tests.js).
 * @returns {Array<object>} gallery widget entries
 */
function loadWidgetCatalogue(filePath = CATALOGUE_PATH) {
  const source = fs.readFileSync(filePath, 'utf8');
  const executable = source
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const sandboxWindow = {};
  const sandbox = { window: sandboxWindow, console };
  vm.createContext(sandbox);
  vm.runInContext(executable, sandbox);
  if (!Array.isArray(sandboxWindow.__WIDGETS_CATALOGUE)) {
    throw new Error('widget-catalogue.mjs: window.__WIDGETS_CATALOGUE is not an array after evaluation');
  }
  return sandboxWindow.__WIDGETS_CATALOGUE;
}

/**
 * Validate the widget ↔ plugin ownership contract.
 * @returns {{ errors: string[], warnings: string[] }} violations; empty errors = valid
 */
export function auditWidgetPluginMappings({
  surfacesPath = SURFACES_PATH,
  cataloguePath = CATALOGUE_PATH,
} = {}) {
  const errors = [];
  const warnings = [];

  let plugins;
  let widgets;
  try {
    plugins = loadPluginSurfaces(surfacesPath);
  } catch (e) {
    return { errors: [e.message], warnings };
  }
  try {
    widgets = loadWidgetCatalogue(cataloguePath);
  } catch (e) {
    return { errors: [e.message], warnings };
  }

  const pluginIds = new Set(plugins.map((p) => p.id));

  // slot → owning plugin id, from the authoritative surfaces map.
  const surfaceOwner = new Map();
  for (const plugin of plugins) {
    const widgetSurfaces = (plugin.surfaces && plugin.surfaces.widget) || [];
    for (const surface of widgetSurfaces) {
      if (surface && surface.slot) surfaceOwner.set(surface.slot, plugin.id);
    }
  }

  // 1 + 2 + 4: catalogue-side checks.
  const seenIds = new Set();
  for (const widget of widgets) {
    if (typeof widget.id !== 'string' || widget.id === '') {
      errors.push(`catalogue widget missing id: ${JSON.stringify(widget)}`);
      continue;
    }
    if (seenIds.has(widget.id)) {
      errors.push(`catalogue duplicate widget id: ${widget.id}`);
    }
    seenIds.add(widget.id);

    if (!widget.pluginId || typeof widget.pluginId !== 'string') {
      errors.push(`catalogue widget '${widget.id}' has no pluginId — every gallery widget must declare an owning plugin`);
      continue;
    }
    if (!pluginIds.has(widget.pluginId)) {
      errors.push(
        `catalogue widget '${widget.id}' references unknown plugin '${widget.pluginId}' — `
        + `no such plugin in plugin-surfaces.json5. globalIsPluginEnabled('${widget.pluginId}') `
        + `returns false, so this widget can never appear in the widget gallery.`
      );
    }
    const owner = surfaceOwner.get(widget.id);
    if (owner && owner !== widget.pluginId) {
      errors.push(
        `catalogue widget '${widget.id}' declares pluginId '${widget.pluginId}' but the surface map `
        + `(plugin-surfaces.json5) declares it on plugin '${owner}'. The surface map is the authority.`
      );
    }
    if (!owner && !KNOWN_UNSURFACED_SLOTS.has(widget.id)) {
      errors.push(
        `catalogue widget '${widget.id}' has no widget-surface declaration in plugin-surfaces.json5. `
        + `Declare ownership there (surfaces.widget[].slot), or add it to KNOWN_UNSURFACED_SLOTS with a doc note.`
      );
    } else if (!owner && KNOWN_UNSURFACED_SLOTS.has(widget.id)) {
      warnings.push(
        `catalogue widget '${widget.id}' is allowlisted as unsurfaced (see ${DOC_REF} — known ambiguity).`
      );
    }
  }

  // 3: surface-side coverage — every declared surface slot needs a gallery entry.
  const catalogueIds = new Set(widgets.map((w) => w.id));
  for (const [slot, owner] of surfaceOwner.entries()) {
    if (!catalogueIds.has(slot)) {
      errors.push(
        `plugin '${owner}' declares widget surface slot '${slot}' but the gallery catalogue `
        + `(widget-catalogue.mjs) has no entry for it — the widget cannot be shown or toggled.`
      );
    }
  }

  return { errors, warnings };
}

function main() {
  const { errors, warnings } = auditWidgetPluginMappings();
  if (warnings.length > 0) {
    for (const warning of warnings) console.log(`  ⚠ ${warning}`);
  }
  if (errors.length > 0) {
    console.error(`[audit:widget-plugins] FAIL — ${errors.length} violation(s)`);
    for (const error of errors) console.error(`  ✗ ${error}`);
    process.exit(1);
  }
  console.log(
    `[audit:widget-plugins] OK — ${path.relative(PROJECT_ROOT, CATALOGUE_PATH)} maps cleanly to ${path.relative(PROJECT_ROOT, SURFACES_PATH)}`
    + (warnings.length > 0 ? ` (${warnings.length} allowlisted warning(s))` : '')
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();

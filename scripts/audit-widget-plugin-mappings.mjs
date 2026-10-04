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
 *   5. REGISTRY META PLUGIN — every WidgetRegistry meta pluginId
 *      (src/views/widgets/WidgetCatalogue.mjs) must exist in the plugin
 *      catalog. The registry's _pluginUnavailable gate fails CLOSED for
 *      unknown ids (globalIsPluginEnabled returns false), so a stale meta
 *      pluginId silently clears the widget's slot on EVERY surface — the
 *      bug that hid Water Radar / Hydration off the Active Trip (2026-08).
 *      Metas without a pluginId are the documented ungated pattern
 *      (GearPack, Debrief) and are not flagged.
 *   6. PLUGIN COLOR DISTINCTNESS — every plugin must declare a distinct
 *      `color` field, and every widget surface `tint` must equal its owning
 *      plugin's color or be a named variant (e.g. 'red-light' for a 'red'
 *      plugin). This enforces the parent-plugin color → widget shade rule.
 *   7. PLUGIN DISPLAY MAPS — the three maps beside the catalogue in the same
 *      file (`window.__WIDGET_PLUGIN_LABELS`, `__WIDGET_PLUGIN_ICONS`,
 *      `__WIDGET_PLUGIN_SVG`). Every key must be a real plugin id; every
 *      plugin that owns a gallery widget or a registry meta needs a label and
 *      an icon; the icon map must agree with the fixture's `icon` (it is a
 *      copy of a fact the fixture owns); every brand SVG must resolve to a
 *      file that exists. See auditDisplayMaps() for why the label TEXT is
 *      deliberately not policed.
 *
 * Every check states something about a corpus it read, so the run also
 * reports what it measured (`stats`) and fails below the floors in
 * DISPLAY_MAP_FLOORS — a renamed global or a truncated fixture must not read
 * as a clean tree.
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
const META_CATALOGUE_PATH = path.join(PROJECT_ROOT, 'src', 'views', 'widgets', 'WidgetCatalogue.mjs');
const DOC_REF = 'docs/widget-plugin-architecture.md';

const AT_VIEW_PATH = path.join(PROJECT_ROOT, 'src', 'views', 'ActiveTripView.html');
const AT_MJS_PATH = path.join(PROJECT_ROOT, 'src', 'views', 'ActiveTripView.mjs');
const FULLWIDGETS_DIR = path.join(PROJECT_ROOT, 'src', 'views', 'widgets');

/**
 * Slots that intentionally have no plugin-surface declaration yet.
 * These are documented ambiguities (dashboard treats them as always-on while
 * the gallery gates them by the catalogue pluginId). Adding a slot here
 * requires updating docs/widget-plugin-architecture.md — do not grow this
 * list casually; declaring real ownership in plugin-surfaces.json5 is the fix.
 * (2026-08: the former slot-elevation allowlist entry was removed when the
 * Elevation Profile widget became Active-Trip-only — it no longer has a
 * dashboard catalogue entry, so no dashboard surface ambiguity remains.)
 */
const KNOWN_UNSURFACED_SLOTS = new Set();

/**
 * Anti-no-op floors for the display-map checks (check 7).
 *
 * Every check below is a statement about a corpus it read, so a corpus that
 * came back empty — a renamed global, a broken loader, a fixture that parsed
 * to nothing — would report a clean tree. These are the numbers the sweep is
 * known to see today; dropping below one of them is a FAILURE, not a quieter
 * pass. Sized with headroom, never to the exact count.
 */
const DISPLAY_MAP_FLOORS = {
  plugins: 20,          // plugin-surfaces.json5 entries
  widgets: 20,          // __WIDGETS_CATALOGUE entries
  ownerPlugins: 10,     // plugins that own a gallery widget or a registry meta
  labels: 10,           // __WIDGET_PLUGIN_LABELS keys
  icons: 20,            // __WIDGET_PLUGIN_ICONS keys (every plugin carries a glyph)
  svg: 10,              // __WIDGET_PLUGIN_SVG keys
};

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
 * Evaluate src/widgets/widget-catalogue.mjs in a sandbox and hand back EVERY
 * global it published (same technique as
 * src/views/retired-dashboard-widgets.tests.js) — the gallery catalogue AND
 * the plugin display maps that hang beside it, which check 7 reads. Returning
 * one evaluation's globals (rather than only the catalogue) is deliberate: the
 * maps live in the same file, so a second loader would be a second thing that
 * can silently stop finding them.
 * @returns {Record<string, unknown>} the module's window globals
 */
function loadCatalogueGlobals(filePath = CATALOGUE_PATH) {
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
  return sandboxWindow;
}

/**
 * @returns {Array<object>} gallery widget entries
 */
function loadWidgetCatalogue(filePath = CATALOGUE_PATH) {
  return loadCatalogueGlobals(filePath).__WIDGETS_CATALOGUE;
}

/**
 * Extract WidgetRegistry.registerMeta(name, meta) calls from
 * src/views/widgets/WidgetCatalogue.mjs by evaluating it in a sandbox with
 * a capturing registry (side-effect-only module; no exports).
 * @returns {Array<{name: string, pluginId?: string}>} registry metas
 */
function loadRegistryMetas(filePath = META_CATALOGUE_PATH) {
  const source = fs.readFileSync(filePath, 'utf8');
  const metas = [];
  const mockRegistry = {
    registerMeta(name, meta) {
      if (typeof name === 'string' && name && meta && typeof meta === 'object') {
        metas.push({ name, pluginId: meta.pluginId || null });
      }
    },
  };
  const sandboxWindow = { WidgetRegistry: mockRegistry };
  const sandbox = { window: sandboxWindow, console };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return metas;
}

/**
 * Check 7 — the gallery's plugin DISPLAY maps, which live in the same file as
 * the catalogue and are read by six surfaces (WidgetsPanel, widget-renderer,
 * widget-persistence, InspectorSlot, ActiveTripView, PreferencesPanel).
 *
 * Three maps, three different kinds of fact:
 *
 *   __WIDGET_PLUGIN_ICONS  — a COPY of each plugin's `icon` from the fixture.
 *     The fixture owns it (the generated `pluginList` carries the same value),
 *     so this map is held to byte-equality: a divergence is a second copy
 *     drifting, which is the only way a gate can catch it before a user does.
 *   __WIDGET_PLUGIN_LABELS — NOT a copy. It is a deliberately SHORTER gallery
 *     vocabulary ("Weather" where the fixture says "Detailed Forecast", "Map"
 *     for "In-App Map"), so its TEXT is a product decision and is not policed.
 *     What can rot is its SHAPE: a key that is not a plugin, or a plugin that
 *     owns a widget and therefore has a gallery card with no name.
 *   __WIDGET_PLUGIN_SVG — twenty hand-written filenames under
 *     `assets/svg/plugins/`. A rename in the assets directory breaks every
 *     gallery glyph at once and nothing else in the app notices.
 *
 * The seven plugins with no label (statusBar, ultralight, mock, adventureTeam,
 * activities, network, notifications) own NO widget, so nothing reads a label
 * for them today — that is why only OWNERS are required to have one, and a
 * widget added under any of the seven fails this check until it gets a label.
 */
function auditDisplayMaps({ catalogueGlobals, plugins, pluginIds, ownerIds, errors, projectRoot }) {
  const pluginById = new Map(plugins.map((p) => [p.id, p]));
  const maps = {
    labels: '__WIDGET_PLUGIN_LABELS',
    icons: '__WIDGET_PLUGIN_ICONS',
    svg: '__WIDGET_PLUGIN_SVG',
  };
  const loaded = {};

  for (const [kind, globalName] of Object.entries(maps)) {
    const map = catalogueGlobals[globalName];
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      errors.push(
        `window.${globalName} is missing or is not an object in widget-catalogue.mjs — the gallery's `
        + `${kind} display map is what names and draws every plugin card, and this check cannot police a map it cannot read.`
      );
      loaded[kind] = {};
      continue;
    }
    loaded[kind] = map;
  }

  // Every key must be a real plugin id. A key that is not one names a plugin
  // globalIsPluginEnabled() can never enable (it fails closed), so the entry is
  // unreachable data that reads as coverage.
  for (const [kind, globalName] of Object.entries(maps)) {
    for (const key of Object.keys(loaded[kind])) {
      if (!pluginIds.has(key)) {
        errors.push(
          `window.${globalName}['${key}'] is not a plugin id — no such plugin in plugin-surfaces.json5, so `
          + `globalIsPluginEnabled('${key}') returns false and no surface can ever read this entry. `
          + `Remove it, or declare the plugin.`
        );
      }
    }
  }

  // Every plugin that owns a gallery widget or a registry meta needs a name and
  // a glyph: those are the ids the gallery and the panel credits look up, and
  // the fallbacks are a raw id ("adventureTeam") and no icon at all.
  for (const owner of ownerIds) {
    if (!(owner in loaded.labels)) {
      errors.push(
        `plugin '${owner}' owns a gallery widget but window.__WIDGET_PLUGIN_LABELS has no entry for it — the `
        + `card (and the Active Trip sheet credit) falls back to the raw plugin id.`
      );
    }
    if (!(owner in loaded.icons)) {
      errors.push(
        `plugin '${owner}' owns a gallery widget but window.__WIDGET_PLUGIN_ICONS has no entry for it — the `
        + `card renders with no glyph.`
      );
    }
  }

  // Icon parity with the fixture. This map is a copy; the fixture is the owner.
  for (const [id, glyph] of Object.entries(loaded.icons)) {
    const plugin = pluginById.get(id);
    if (!plugin) continue;
    if (plugin.icon === undefined || plugin.icon === null || plugin.icon === '') {
      errors.push(
        `plugin '${id}' declares no 'icon' in plugin-surfaces.json5, so window.__WIDGET_PLUGIN_ICONS['${id}'] `
        + `has nothing to agree with. Give the plugin an icon (it is copied into the generated catalogue).`
      );
      continue;
    }
    if (glyph !== plugin.icon) {
      errors.push(
        `window.__WIDGET_PLUGIN_ICONS['${id}'] is '${glyph}' but plugin-surfaces.json5 declares icon `
        + `'${plugin.icon}' — the fixture is the owner (the generated pluginList carries the same value). `
        + `Change the fixture, not this copy.`
      );
    }
  }

  // Every brand SVG path must resolve to a file that exists, in the built tree
  // or its source. These are twenty hand-written filenames; nothing else in the
  // app would notice a rename.
  for (const [id, src] of Object.entries(loaded.svg)) {
    const rel = String(src).replace(/%20/g, ' ');
    const candidates = [
      path.join(projectRoot, 'public', rel),
      path.join(projectRoot, 'src', rel),
      path.join(projectRoot, rel),
    ];
    if (!candidates.some((c) => fs.existsSync(c))) {
      errors.push(
        `window.__WIDGET_PLUGIN_SVG['${id}'] points at '${rel}', which does not exist (looked in public/ and src/) — `
        + `the gallery renders a broken <img> for this plugin.`
      );
    }
  }

  return loaded;
}

/**
 * Validate the fixture's active surfaces against the Active Trip markup.
 * Check 8 — the fixture declares `active` arrays (10 panels across 7 plugins)
 * but nothing reads them. This check validates:
 *   - Every panelId is registered (has a registerPanel call)
 *   - Every dataPanelName matches a data-panel-name in the AT markup
 *   - Every registered AT panel is declared in the fixture
 *   - The atRef field is not used (dead contract)
 */
function auditActiveSurfaces({ plugins, projectRoot, errors, warnings }) {
  // Load registered panel IDs from registerPanel calls in ActiveTripView.mjs
  let registeredPanels = new Set();
  try {
    const atMjsSrc = fs.readFileSync(AT_MJS_PATH, 'utf8');
    // Match registerPanel('panel-id', ...) calls
    const regMatches = atMjsSrc.matchAll(/registerPanel\(['"]([^'"]+)['"]/g);
    for (const m of regMatches) {
      registeredPanels.add(m[1]);
    }
  } catch (e) {
    errors.push(`active surfaces: failed to read ActiveTripView.mjs for registerPanel calls: ${e.message}`);
  }

  // Load data-panel-name attributes from FullWidget component files in src/views/widgets/
  // These are the panel implementations that mount in the Active Trip inspector.
  let dataPanelNames = new Set();
  try {
    const widgetFiles = fs.readdirSync(FULLWIDGETS_DIR).filter((f) => f.endsWith('FullWidget.mjs') || f.endsWith('FullWidget.html'));
    for (const widgetFile of widgetFiles) {
      const widgetSrc = fs.readFileSync(path.join(FULLWIDGETS_DIR, widgetFile), 'utf8');
      const dpnMatches = widgetSrc.matchAll(/data-panel-name=['"]([^'"]+)['"]/g);
      for (const m of dpnMatches) {
        dataPanelNames.add(m[1]);
      }
    }
  } catch (e) {
    errors.push(`active surfaces: failed to read FullWidget files for data-panel-name attributes: ${e.message}`);
  }

  // Collect active surfaces from fixture
  const activePanelIds = new Set();
  const activeDataPanelNames = new Set();
  const activeAtRefs = new Set();
  const declaredPluginIds = new Set();

  for (const plugin of plugins) {
    declaredPluginIds.add(plugin.id);
    const activeSurfaces = (plugin.surfaces && plugin.surfaces.active) || [];
    for (const surface of activeSurfaces) {
      if (surface.panelId) activePanelIds.add(surface.panelId);
      if (surface.dataPanelName) activeDataPanelNames.add(surface.dataPanelName);
      if (surface.atRef) activeAtRefs.add(surface.atRef);
    }
  }

  // Check 1: every panelId in active arrays must be registered
  for (const panelId of activePanelIds) {
    if (!registeredPanels.has(panelId)) {
      errors.push(
        `active surface panelId '${panelId}' is not registered — no registerPanel('${panelId}', ...) call in ActiveTripView.mjs.`
      );
    }
  }

  // Check 2: every dataPanelName must match a data-panel-name in AT markup
  for (const dpn of activeDataPanelNames) {
    if (!dataPanelNames.has(dpn)) {
      errors.push(
        `active surface dataPanelName '${dpn}' does not match any data-panel-name in FullWidget components — available: ${Array.from(dataPanelNames).join(', ') || 'none'}`
      );
    }
  }

  // Check 3: every registered AT panel should be declared in the fixture
  // (only check panels that look like Active Trip panels — prefixed or known)
  const atKnownPanels = new Set(['timer', 'debrief', 'score', 'weather', 'hydration', 'pitch', 'celestial', 'map', 'gear', 'insights']);
  for (const registered of registeredPanels) {
    if (atKnownPanels.has(registered) && !activePanelIds.has(registered)) {
      warnings.push(
        `registered AT panel '${registered}' is not declared in any plugin's active surfaces — ` +
        `it will render but the ownership contract doesn't track it.`
      );
    }
  }

  // Check 4: atRef is dead contract — warn if any exist
  if (activeAtRefs.size > 0) {
    warnings.push(
      `active surfaces declare atRef values (${Array.from(activeAtRefs).join(', ')}) but nothing reads atRef — ` +
      `the fixture's comment at plugin-surfaces.json5:55 says this is a field the app states but does not validate.`
    );
  }
return { registeredPanels, dataPanelNames };
}

/**
 * Validate the widget ↔ plugin ownership contract.
 * @returns {{ errors: string[], warnings: string[], stats: object }} violations; empty errors = valid
 */
export function auditWidgetPluginMappings({
  surfacesPath = SURFACES_PATH,
  cataloguePath = CATALOGUE_PATH,
  metaCataloguePath = META_CATALOGUE_PATH,
  projectRoot = PROJECT_ROOT,
} = {}) {
  const errors = [];
  const warnings = [];

  let plugins;
  let widgets;
  let catalogueGlobals;
  try {
    plugins = loadPluginSurfaces(surfacesPath);
  } catch (e) {
    return { errors: [e.message], warnings, stats: {} };
  }
  try {
    catalogueGlobals = loadCatalogueGlobals(cataloguePath);
    widgets = catalogueGlobals.__WIDGETS_CATALOGUE;
  } catch (e) {
    return { errors: [e.message], warnings, stats: {} };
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

  // 3: surface-side coverage — every declared surface slot needs a gallery
  // entry. A slot is covered either by a catalogue entry with that exact id
  // or by a catalogue entry whose tripSlot alias maps to it: dual-surface
  // widgets (Forecast→slot-weather-at, Map→slot-map-at, Trip Dialer→
  // slot-trip-dialer-at) declare their Active-Trip alias in the fixture so
  // the Preferences surface card shows both chips, while the gallery shows
  // ONE card whose tripSlot toggles the alias. Both spellings mean the
  // gallery can show/toggle the widget, so a tripSlot-mapped alias is not
  // an orphan surface.
  const catalogueIds = new Set(widgets.map((w) => w.id));
  const aliasSlots = new Set();
  for (const widget of widgets) {
    if (!widget.tripSlot) continue;
    const slots = Array.isArray(widget.tripSlot) ? widget.tripSlot : [widget.tripSlot];
    for (const s of slots) aliasSlots.add(s);
  }
  for (const [slot, owner] of surfaceOwner.entries()) {
    if (!catalogueIds.has(slot) && !aliasSlots.has(slot)) {
      errors.push(
        `plugin '${owner}' declares widget surface slot '${slot}' but the gallery catalogue `
        + `(widget-catalogue.mjs) has no entry for it (and no catalogue tripSlot aliases it) — the widget cannot be shown or toggled.`
      );
    }
  }

  // 5: registry-meta plugin ids must exist in the plugin catalog. Unknown
  // ids fail closed in _pluginUnavailable → the widget is silently cleared
  // from every mount (gallery AND Active Trip). Metas without a pluginId
  // (GearPack, Debrief) are the documented ungated pattern — not flagged.
  let metas;
  try {
    metas = loadRegistryMetas(metaCataloguePath);
  } catch (e) {
    errors.push(`registry meta catalogue failed to evaluate: ${e.message}`);
    metas = [];
  }
  for (const meta of metas) {
    if (!meta.pluginId) continue;
    if (!pluginIds.has(meta.pluginId)) {
      errors.push(
        `registry meta '${meta.name}' references unknown plugin '${meta.pluginId}' — `
        + `no such plugin in plugin-surfaces.json5. globalIsPluginEnabled('${meta.pluginId}') `
        + `returns false, so WidgetRegistry's _pluginUnavailable gate clears its slot on every surface.`
      );
    }
  }

  // 6: plugin color distinctness — every plugin must have a distinct color,
  //    and every widget tint must be a variant of its owning plugin's color.
  const pluginColors = new Map();
  for (const plugin of plugins) {
    if (!plugin.color || typeof plugin.color !== 'string' || plugin.color.trim() === '') {
      errors.push(
        `plugin '${plugin.id}' is missing a 'color' field — every plugin must declare a distinct base color.`
      );
      continue;
    }
    const normalizedColor = plugin.color.trim();
    if (pluginColors.has(normalizedColor)) {
      errors.push(
        `plugins '${plugin.id}' and '${pluginColors.get(normalizedColor)}' share the same color '${normalizedColor}' — plugin colors must be distinct.`
      );
    } else {
      pluginColors.set(normalizedColor, plugin.id);
    }
  }
  for (const plugin of plugins) {
    if (!plugin.surfaces || !Array.isArray(plugin.surfaces.widget)) continue;
    const baseColor = (plugin.color || '').trim();
    if (!baseColor) continue;
    for (const surface of plugin.surfaces.widget) {
      if (!surface || !surface.tint) continue;
      if (surface.tint !== baseColor && !surface.tint.startsWith(baseColor + '-')) {
        errors.push(
          `plugin '${plugin.id}' color is '${baseColor}' but widget '${surface.slot}' tint is '${surface.tint}' — `
          + `tint must equal the plugin color or be a variant (e.g. '${baseColor}-light').`
        );
      }
    }
  }

  // 7: the plugin DISPLAY maps that hang beside the catalogue in the same
  //    file — the gallery's names, glyphs and brand SVGs. See
  //    auditDisplayMaps() for why one of the three is held to byte-equality
  //    with the fixture and the other two are not.
  const ownerIds = new Set();
  for (const widget of widgets) {
    if (typeof widget.pluginId === 'string' && pluginIds.has(widget.pluginId)) ownerIds.add(widget.pluginId);
  }
  for (const meta of metas) {
    if (meta.pluginId && pluginIds.has(meta.pluginId)) ownerIds.add(meta.pluginId);
  }
  const displayMaps = auditDisplayMaps({
    catalogueGlobals, plugins, pluginIds, ownerIds, errors, projectRoot,
  });

  // 8: the fixture's active surfaces contract — validates declared Active Trip
  // panels against registered panels and AT markup. See auditActiveSurfaces().
  const activeResult = auditActiveSurfaces({ plugins, projectRoot, errors, warnings });

  // Anti-no-op: the counts this run actually measured. A sweep that read an
  // empty fixture, a renamed global or a catalogue that failed to evaluate
  // would otherwise report a clean tree, and every check above is a statement
  // about a corpus it read.
  const stats = {
    plugins: plugins.length,
    widgets: widgets.length,
    metas: metas.length,
    ownerPlugins: ownerIds.size,
    labels: Object.keys(displayMaps.labels).length,
    icons: Object.keys(displayMaps.icons).length,
    svg: Object.keys(displayMaps.svg).length,
    activePanels: activeResult.registeredPanels.size,
    activeDataPanelNames: activeResult.dataPanelNames.size,
  };
  for (const [key, floor] of Object.entries(DISPLAY_MAP_FLOORS)) {
    if (stats[key] < floor) {
      errors.push(
        `anti-no-op floor: this sweep measured ${stats[key]} ${key} — below the floor of ${floor}. `
        + `The ${key} corpus is what the checks above make statements about, so a smaller one means a broken `
        + `loader, a renamed global or a truncated fixture, not a healthier tree.`
      );
    }
  }

  return { errors, warnings, stats };
}

function main() {
  const { errors, warnings, stats } = auditWidgetPluginMappings();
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
    + ` (${stats.plugins} plugin(s), ${stats.widgets} gallery widget(s), ${stats.ownerPlugins} widget-owning plugin(s);`
    + ` display maps: ${stats.labels} label(s), ${stats.icons} icon(s), ${stats.svg} brand svg(s))`
    + (warnings.length > 0 ? ` (${warnings.length} allowlisted warning(s))` : '')
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();

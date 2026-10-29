/**
 * build-plugin-catalog.mjs
 * ========================
 *
 * Reads fixtures/plugin-surfaces.json5 (the single source of truth for
 * plugin configuration) and generates the runtime JS fragment consumed
 * by src/components/PluginsManager.html via:
 *
 *   <?!= include('PluginCatalog.generated') ?>
 *
 * The generated file defines:
 *   - pluginList          — full catalog array (id, label, icon, desc,
 *                           isCard, shortLabel?, isDeveloper?, tier,
 *                           location, category)
 *   - BASIC_PLUGIN_IDS    — plugin-tier basic IDs (location === 'plugin')
 *   - PRO_PLUGIN_IDS      — plugin-tier pro IDs   (location === 'plugin')
 *   - SETTINGS_PLUGIN_IDS — settings-tier IDs     (location === 'settings')
 *   - ALL_PLUGIN_IDS      — plugin + settings IDs
 *
 * The surfaces map (sidebar/widget/active/designer/inspector/badge) is
 * INCLUDED in each pluginList entry so that runtime consumers (RailMounts,
 * DashboardView, ActiveTripView) can read surfaces data directly from
 * catalog entries without needing a separate global.
 *
 * Usage:
 *   node scripts/build-plugin-catalog.mjs
 *
 * Wired as an npm script: `npm run build:plugins`
 */

import fs from 'node:fs';
import path from 'node:path';

const __dirname = import.meta.dirname;
const PROJECT_ROOT = path.join(__dirname, '..');

const JSON5_PATH = path.join(PROJECT_ROOT, 'fixtures', 'plugin-surfaces.json5');
const OUTPUT_PATH = path.join(PROJECT_ROOT, 'src', 'components', 'PluginCatalog.generated.html');

/**
 * Parse the plugin-surfaces.json5 array.
 * Strips JSON5 comments + trailing commas, then evaluates the array literal.
 * @returns {Array<object>}
 */
function loadPluginSurfaces() {
  let raw = fs.readFileSync(JSON5_PATH, 'utf8');

  // Strip JSON5-only syntax that JS evaluation would reject.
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
 * Build a single pluginList entry from a JSON5 plugin object.
 * Includes the `surfaces` field so runtime consumers (RailMounts,
 * DashboardView, ActiveTripView) can read surfaces data directly
 * from catalog entries without needing a separate global.
 * Omits `shortLabel` if falsy so consumers use `p.shortLabel || p.label`.
 */
function buildCatalogEntry(p) {
  const entry = {
    id: p.id,
    label: p.label,
    icon: p.icon,
    desc: p.desc,
    isCard: p.isCard,
    tier: p.tier,
    location: p.location,
    category: p.category,
    color: p.color,
    surfaces: p.surfaces || {},
  };
  if (p.shortLabel) {
    entry.shortLabel = p.shortLabel;
  }
  if (Array.isArray(p.requires) && p.requires.length > 0) {
    entry.requires = p.requires.slice();
  }
  // The declared offline capability, shipped to the runtime (Preferences reads
  // `p.offlineCapability`). It was VALIDATED here and then dropped, so the panel
  // fell back to its own id allowlist and labelled most extensions "Cached
  // read-only" whatever the fixture said (user report: "some plugins as cached
  // read only, others need connection and others show offline ready").
  if (p.offlineCapability) {
    entry.offlineCapability = p.offlineCapability;
  }
  // Dev-only extensions carry the flag so the runtime catalog/gate can
  // hide them from non-developers and badge them for developers.
  if (p.isDeveloper) {
    entry.isDeveloper = true;
  }
  return entry;
}

/**
 * Generate the JS fragment that defines pluginList + derived ID arrays.
 */
function generateCatalog() {
  const surfaces = loadPluginSurfaces();
  const catalog = surfaces.map(buildCatalogEntry);

  // Verify required fields on every entry.
  for (const entry of catalog) {
    if (!entry.id) throw new Error(`plugin-surfaces.json5: entry missing 'id': ${JSON.stringify(entry)}`);
    if (entry.offlineCapability && !['offline-ready', 'cached-readonly', 'queued-edits', 'connection-required', 'demo'].includes(entry.offlineCapability)) {
      throw new Error(`plugin-surfaces.json5: entry '${entry.id}' has invalid offlineCapability`);
    }
    if (!entry.tier) throw new Error(`plugin-surfaces.json5: entry '${entry.id}' missing 'tier'`);
    if (!entry.location) throw new Error(`plugin-surfaces.json5: entry '${entry.id}' missing 'location'`);
  }

  // Dev-only extensions (isDeveloper) are excluded from the derived ID
  // arrays: they are never part of the preset/onboarding counts or toggle
  // sets, for developers or not (devs enable them manually in Preferences,
  // where the catalog still carries them with a DEV badge).
  const basicIds = catalog.filter(p => !p.isDeveloper && p.location === 'plugin' && p.tier === 'basic').map(p => p.id);
  const proIds = catalog.filter(p => !p.isDeveloper && p.location === 'plugin' && p.tier === 'pro').map(p => p.id);
  const settingsIds = catalog.filter(p => !p.isDeveloper && p.location === 'settings').map(p => p.id);
  const allPluginIds = catalog.filter(p => !p.isDeveloper && (p.location === 'plugin' || p.location === 'settings')).map(p => p.id);

  // Build WIDGET_FOCUS_MAP from surfaces.widget entries that have a focus field.
  var widgetFocusMap = {};
  for (const plugin of surfaces) {
    if (plugin.surfaces && plugin.surfaces.widget) {
      for (const w of plugin.surfaces.widget) {
        if (w.slot && w.focus && Array.isArray(w.focus) && w.focus.length > 0) {
          widgetFocusMap[w.slot] = w.focus;
        }
      }
    }
  }
  var WIDGET_FOCUS_MAP_KEYS = Object.keys(widgetFocusMap).sort();

  // Build NOTIFICATION_TYPE_MAP — maps notification type → owning plugin + metadata.
  // Build NOTIFICATION_PLUGIN_MAP — maps plugin ID → array of notification types.
  var notificationTypeMap = {};
  var notificationPluginMap = {};
  for (const plugin of surfaces) {
    const notifs = plugin.notifications || [];
    if (notifs.length > 0) {
      notificationPluginMap[plugin.id] = notifs.map(n => n.type);
      for (const n of notifs) {
        notificationTypeMap[n.type] = {
          pluginId: plugin.id,
          type: n.type,
          label: n.label,
          icon: n.icon,
          desc: n.desc,
          tier: n.tier || 'pro',
          defaultOn: n.defaultOn !== false,
          dedupMs: n.dedupMs || 43200000
        };
      }
    }
  }
  var NOTIF_TYPE_KEYS = Object.keys(notificationTypeMap).sort();

  // Pretty-print the array — 2-space indent, one entry per line for diffability.
  // Includes the `surfaces` field so runtime consumers (RailMounts, DashboardView,
  // ActiveTripView) can read surfaces data directly from catalog entries.
  const entriesJson = catalog.map(e => {
    const fields = [
      `id: ${JSON.stringify(e.id)}`,
      `label: ${JSON.stringify(e.label)}`,
      `icon: ${JSON.stringify(e.icon)}`,
      `desc: ${JSON.stringify(e.desc)}`,
      `isCard: ${e.isCard}`,
      `tier: ${JSON.stringify(e.tier)}`,
      `location: ${JSON.stringify(e.location)}`,
      `category: ${JSON.stringify(e.category)}`,
      `color: ${JSON.stringify(e.color)}`,
      `surfaces: ${JSON.stringify(e.surfaces || {})}`,
    ];
    if (e.shortLabel) {
      fields.splice(2, 0, `shortLabel: ${JSON.stringify(e.shortLabel)}`);
    }
    if (e.isDeveloper) {
      fields.splice(6, 0, 'isDeveloper: true');
    }
    if (Array.isArray(e.requires) && e.requires.length > 0) {
      fields.splice(fields.length - 1, 0, `requires: ${JSON.stringify(e.requires)}`);
    }
    if (e.offlineCapability) {
      const surfacesAt = fields.findIndex(f => f.startsWith('surfaces:'));
      fields.splice(surfacesAt === -1 ? fields.length : surfacesAt, 0,
        `offlineCapability: ${JSON.stringify(e.offlineCapability)}`);
    }
    return '    { ' + fields.join(', ') + ' }';
  }).join(',\n');

  // Pretty-print WIDGET_FOCUS_MAP — one slot per line, sorted.
  const focusMapLines = WIDGET_FOCUS_MAP_KEYS.map(k =>
    '  ' + JSON.stringify(k) + ': ' + JSON.stringify(widgetFocusMap[k])
  ).join(',\n');

  // Pretty-print NOTIFICATION_TYPE_MAP — one type per line, sorted.
  let notifTypeMapLines = '';
  if (NOTIF_TYPE_KEYS.length > 0) {
    notifTypeMapLines = NOTIF_TYPE_KEYS.map(k =>
      '  ' + JSON.stringify(k) + ': ' + JSON.stringify(notificationTypeMap[k])
    ).join(',\n');
  }

  const lines = [
    '/*',
    ' * AUTO-GENERATED from fixtures/plugin-surfaces.json5 — DO NOT EDIT.',
    ' * Run `npm run build:plugins` to regenerate.',
    ' *',
    ' * Included by src/components/PluginsManager.html via:',
    ' *   <?!= include(\'PluginCatalog.generated\') ?>',
    ' */',
    'const pluginList = [',
    entriesJson,
    '];',
    'window.pluginList = pluginList;',
    '',
    `const BASIC_PLUGIN_IDS = ${JSON.stringify(basicIds)};`,
    `const PRO_PLUGIN_IDS = ${JSON.stringify(proIds)};`,
    `const SETTINGS_PLUGIN_IDS = ${JSON.stringify(settingsIds)};`,
    `const ALL_PLUGIN_IDS = ${JSON.stringify(allPluginIds)};`,
    '',
    '// WIDGET_FOCUS_MAP — maps widget slot ID to focus-context list.',
    '// Widgets NOT listed here default to secondary (no focus in any context).',
    'const WIDGET_FOCUS_MAP = {',
    focusMapLines,
    '};',
    'window.WIDGET_FOCUS_MAP = WIDGET_FOCUS_MAP;',
    '',
    '// NOTIFICATION_TYPE_MAP — maps notification type → { pluginId, type, label, icon, desc, tier, defaultOn, dedupMs }',
    '// Generated from each plugin\'s `notifications` array in plugin-surfaces.json5.',
    'const NOTIFICATION_TYPE_MAP = {',
    notifTypeMapLines,
    '};',
    '',
    '// NOTIFICATION_TYPE_KEYS — sorted list of all known notification types.',
    `const NOTIFICATION_TYPE_KEYS = ${JSON.stringify(NOTIF_TYPE_KEYS)};`,
    '',
  ];

  return lines.join('\n') + '\n';
}

// ── Main ────────────────────────────────────────────────────────────────────

try {
  const output = generateCatalog();
  fs.writeFileSync(OUTPUT_PATH, output, 'utf8');
  const sizeKb = (Buffer.byteLength(output, 'utf8') / 1024).toFixed(1);
  console.log(`✓ Generated ${path.relative(PROJECT_ROOT, OUTPUT_PATH)} (${sizeKb} KB, ${output.split('\n').length} lines)`);
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exit(1);
}

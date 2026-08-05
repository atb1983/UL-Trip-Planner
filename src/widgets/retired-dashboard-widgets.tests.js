'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const absent = (source, marker, label) => {
  if (source.includes(marker)) throw new Error(label + ' still contains ' + marker);
};
const present = (source, marker, label) => {
  if (!source.includes(marker)) throw new Error(label + ' is missing ' + marker);
};

const fixture = read('fixtures/plugin-surfaces.json5');
const generatedCatalog = read('src/components/PluginCatalog.generated.html');
const dashboard = read('src/views/DashboardView.mjs');
const shell = read('src/views/index-shell.html');
const widgetCatalogue = read('src/widgets/widget-catalogue.mjs');
const registryCatalogue = read('src/views/widgets/WidgetCatalogue.mjs');

for (const source of [fixture, generatedCatalog, dashboard, shell, widgetCatalogue, registryCatalogue]) {
  absent(source, 'slot-favourites-rotor', 'dashboard source');
  absent(source, 'slot-discovery-rotor', 'dashboard source');
  absent(source, 'FavouritesRotor', 'dashboard source');
  absent(source, 'DiscoveryRotor', 'dashboard source');
}

if (fs.existsSync(path.join(__dirname, 'FavouritesRotorWidget.mjs'))) {
  throw new Error('FavouritesRotorWidget.mjs still exists');
}
if (fs.existsSync(path.join(__dirname, 'DiscoveryRotorWidget.mjs'))) {
  throw new Error('DiscoveryRotorWidget.mjs still exists');
}

// ── Widget tier + plugin gating (widgets gallery) ──────────────────
// Celestial / sky widgets are Pro-tier: the catalogue marks them, and the
// gallery renders them locked (badge + disabled toggle) for Basic users.
const celestialPro = widgetCatalogue.match(/id: 'slot-(lunar-phase|near-events|skyline)'[^\n]*tier: 'pro'/g) || [];
if (celestialPro.length < 3) {
  throw new Error('widget-catalogue.mjs: celestial widgets must be tier:\'pro\' (found ' + celestialPro.length + ' of 3)');
}

// Dashboard widgets must also be represented in the gallery catalogue;
// otherwise they can render on the dashboard but cannot be configured.
const requiredGalleryWidgets = [
  { id: 'slot-hydration', pluginId: 'nutrition', label: 'Hydration & Nutrition' },
  { id: 'slot-saved-routes', pluginId: 'savedRoutes', label: 'Saved Routes' },
  { id: 'slot-elevation', pluginId: 'map', label: 'Elevation Profile' },
];
for (const widget of requiredGalleryWidgets) {
  const entryLine = widgetCatalogue.split('\n').find((line) =>
    line.includes("id: '" + widget.id + "'") &&
    line.includes("pluginId: '" + widget.pluginId + "'") &&
    line.includes("label: '" + widget.label + "'")
  );
  if (!entryLine) {
    throw new Error('widget-catalogue.mjs: missing gallery entry for ' + widget.id + ' (' + widget.pluginId + ')');
  }
}
present(widgetCatalogue, "'savedRoutes': 'Saved Routes'", 'Saved Routes plugin label');
present(widgetCatalogue, "'nutrition': 'Nutrition & Hydration'", 'Nutrition plugin label');

const persistence = read('src/widgets/widget-persistence.mjs');
const renderer = read('src/widgets/widget-renderer.mjs');
present(persistence, 'enabledWidgets: _enabledWidgets,', 'widget-persistence exposes enabledWidgets');
present(persistence, 'galleryWidgets: _galleryWidgets,', 'widget-persistence exposes the full gallery catalogue');
present(persistence, 'isPluginUnavailable: _isPluginUnavailable,', 'widget-persistence exposes dependency availability');
present(persistence, 'if (_isLocked(w) || _isPluginUnavailable(w)) return;', 'widget-persistence blocks unavailable widget toggles');
present(persistence, 'window.globalRefreshSidebarBadges', 'widget-persistence refreshes the Widgets rail badge after toggles');
present(persistence, 'isLocked: _isLocked,', 'widget-persistence exposes isLocked');
present(renderer, 'window.__wg.galleryWidgets', 'widget-renderer keeps unavailable widgets discoverable');
present(renderer, 'window.__wg.isPluginUnavailable', 'widget-renderer marks unavailable plugin widgets as locked');
present(renderer, 'var lockHint = dependencyLocked', 'widget-renderer labels unavailable widgets with their dependency');
present(renderer, "(dependencyLocked ? lockHint : S.t('widget.gallery.pro', 'Pro'))", 'widget-renderer renders dependency lock badge');
present(renderer, 'window.__wg.isLocked', 'widget-renderer gates Pro widgets via isLocked');
present(renderer, 'wg-pro-badge', 'widget-renderer renders Pro badge');
present(renderer, 'wg-card--locked', 'widget-renderer renders locked card state');
present(renderer, 'window.globalRefreshSidebarBadges', 'widget-renderer reconciles the Widgets rail badge on render');

// Runtime regression: a valid visibility toggle refreshes the sidebar badge,
// while a locked widget cannot change visibility or trigger a refresh.
const persistenceExecutable = persistence
  .replace(/^<!--[\s\S]*?-->/, '')
  .replace(/<script>|<\/script>/g, '');
const visibilityStore = {};
let sidebarRefreshes = 0;
const persistenceWindow = {
  __WIDGETS_CATALOGUE: [
    { id: 'slot-basic', pluginId: 'weather', type: 'grid', hideDefault: true },
    { id: 'slot-hydration', pluginId: 'nutrition', tier: 'pro', type: 'grid', hideDefault: true },
  ],
  __WIDGET_CAT_LABELS: {},
  __WIDGET_PLUGIN_LABELS: {},
  _sharedPanel: { t: (_key, fallback) => fallback },
  globalIsPluginEnabled: (pluginId) => pluginId !== 'nutrition',
  globalGetUserTier: () => 'basic',
  globalRefreshSidebarBadges: () => { sidebarRefreshes++; },
  globalArrangeDashboardWidgets: () => {},
};
persistenceWindow.localStorage = {
  getItem: (key) => Object.prototype.hasOwnProperty.call(visibilityStore, key) ? visibilityStore[key] : null,
  setItem: (key, value) => { visibilityStore[key] = String(value); },
  removeItem: (key) => { delete visibilityStore[key]; },
};
const persistenceSandbox = {
  window: persistenceWindow,
  localStorage: persistenceWindow.localStorage,
  document: { getElementById: () => null },
  setTimeout,
  clearTimeout,
  console,
};
vm.createContext(persistenceSandbox);
vm.runInContext(persistenceExecutable, persistenceSandbox);
persistenceSandbox.window.__wg.softToggle(null, 'slot-basic');
if (sidebarRefreshes !== 1 || !JSON.parse(visibilityStore.td_widget_visibility)['slot-basic']) {
  throw new Error('widget-persistence runtime toggle did not refresh the sidebar badge exactly once');
}
persistenceSandbox.window.__wg.softToggle(null, 'slot-hydration');
if (sidebarRefreshes !== 1 || Object.prototype.hasOwnProperty.call(JSON.parse(visibilityStore.td_widget_visibility), 'slot-hydration')) {
  throw new Error('locked Hydration widget changed visibility or refreshed the sidebar badge');
}

present(fixture, "tab: 'favourites'", 'locations plugin sidebar surfaces');
present(fixture, "tab: 'discovery'", 'locations plugin sidebar surfaces');
present(fixture, "panelId: 'favourites'", 'locations plugin inspector surfaces');
present(fixture, "panelId: 'discovery'", 'locations plugin inspector surfaces');
present(generatedCatalog, '"panelId":"favourites"', 'generated Favourites inspector surface');
present(generatedCatalog, '"panelId":"discovery"', 'generated Discovery inspector surface');
const locationsEntry = generatedCatalog.match(/\{ id: "locations"[\s\S]*?\n/);
if (!locationsEntry || !/surfaces:\s*\{[\s\S]*?"widget":\[\]/.test(locationsEntry[0])) {
  throw new Error('generated locations plugin does not have an empty widget surface');
}
console.log('retired-dashboard-widgets.tests.js: catalogue and retirement checks passed');

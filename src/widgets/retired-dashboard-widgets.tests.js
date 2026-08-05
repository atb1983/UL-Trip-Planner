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
  // Hydration & Nutrition widget is owned by the dedicated `hydration`
  // plugin (2026-08 split from nutrition — see docs/widget-plugin-architecture.md).
  { id: 'slot-hydration', pluginId: 'hydration', label: 'Hydration & Nutrition' },
  { id: 'slot-saved-routes', pluginId: 'map', label: 'Saved Routes' },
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
// Saved Routes is a Map sub-feature: its gallery entry is owned by the map
// plugin (no standalone savedRoutes plugin label).
present(widgetCatalogue, "id: 'slot-saved-routes'", 'Saved Routes gallery entry');
present(widgetCatalogue, "pluginId: 'map', tier: 'pro', galleryFeatured: true", 'Saved Routes owned by Map plugin');
present(widgetCatalogue, "'nutrition': 'Nutrition & Hydration'", 'Nutrition plugin label');
// The canonical ESM metadata registry must carry the same Map ownership,
// Pro gate, and compact-gallery priority as the legacy gallery catalogue.
present(registryCatalogue, "WR.registerMeta('ElevationProfile'", 'canonical Elevation metadata');
present(registryCatalogue, "pluginId: 'map', tier: 'pro', galleryFeatured: true", 'canonical Elevation Map dependency and gallery priority');
const elevationCatalogueLine = widgetCatalogue.split('\n').find((line) => line.includes("id: 'slot-elevation'"));
const elevationRegistryStart = registryCatalogue.indexOf("WR.registerMeta('ElevationProfile'");
const elevationRegistryBlock = elevationRegistryStart >= 0
  ? registryCatalogue.slice(elevationRegistryStart, registryCatalogue.indexOf('\n  });', elevationRegistryStart))
  : '';
if (!elevationCatalogueLine || !elevationRegistryBlock ||
    !elevationCatalogueLine.includes("pluginId: 'map'") ||
    !elevationCatalogueLine.includes("tier: 'pro'") ||
    !elevationCatalogueLine.includes('galleryFeatured: true') ||
    !elevationRegistryBlock.includes("pluginId: 'map'") ||
    !elevationRegistryBlock.includes("tier: 'pro'") ||
    !elevationRegistryBlock.includes('galleryFeatured: true')) {
  throw new Error('Elevation metadata parity drifted between the gallery catalogue and WidgetRegistry');
}

const persistence = read('src/widgets/widget-persistence.mjs');
const renderer = read('src/widgets/widget-renderer.mjs');
present(persistence, 'enabledWidgets: _enabledWidgets,', 'widget-persistence exposes enabledWidgets');
present(persistence, 'galleryWidgets: _galleryWidgets,', 'widget-persistence exposes the full gallery catalogue');
present(persistence, 'isPluginUnavailable: _isPluginUnavailable,', 'widget-persistence exposes dependency availability');
present(persistence, 'if (_isLocked(w) || _isPluginUnavailable(w)) return;', 'widget-persistence blocks unavailable widget toggles');
present(persistence, 'window.globalRefreshSidebarBadges', 'widget-persistence refreshes the Widgets rail badge after toggles');
present(persistence, 'isLocked: _isLocked,', 'widget-persistence exposes isLocked');
present(renderer, 'window.__wg.enabledWidgets', 'widget-renderer filters the gallery to enabled-plugin widgets');
present(renderer, 'window.__wg.isPluginUnavailable', 'widget-renderer still gates unavailable-plugin widgets defensively');
present(renderer, 'var lockHint = dependencyLocked', 'widget-renderer labels unavailable widgets with their dependency');
present(renderer, "(dependencyLocked ? lockHint : S.t('widget.gallery.pro', 'Pro'))", 'widget-renderer renders dependency lock badge');
present(renderer, 'window.__wg.isLocked', 'widget-renderer gates Pro widgets via isLocked');
present(renderer, 'wg-pro-badge', 'widget-renderer renders Pro badge');
present(renderer, 'wg-card--locked', 'widget-renderer renders locked card state');
present(renderer, 'window.globalRefreshSidebarBadges', 'widget-renderer reconciles the Widgets rail badge on render');

// Runtime regression: the full renderer HIDES widgets whose owning plugin
// is disabled (Map disabled → Elevation card is absent). Load the real
// catalogue source into the same VM before loading the renderer so this
// catches catalogue/load-order regressions as well as the filter behavior.
{
  const catalogueExecutable = widgetCatalogue
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererExecutable = renderer
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererWindow = {
    _sharedPanel: { t: (_key, fallback) => fallback },
    __wg: {
      loadVis: () => ({ 'slot-elevation': false }),
      buildCategories: () => [{ id: 'all', label: 'All', count: 1 }],
      sortWidgets: (items) => items.slice(),
      galleryWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      // Map is DISABLED → Elevation must be filtered out by the gallery.
      enabledWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.filter((item) => item.pluginId !== 'map'),
      isLocked: () => true,
      isPluginUnavailable: (w) => !!w && w.pluginId === 'map',
    },
    __wgSort: {
      field: 'name',
      dir: 'asc',
      persistedView: '',
      persistedCategory: '',
      collapsedGroups: {},
    },
  };
  const rendererSandbox = { window: rendererWindow, console };
  vm.createContext(rendererSandbox);
  vm.runInContext(catalogueExecutable, rendererSandbox);
  const elevation = rendererWindow.__WIDGETS_CATALOGUE.find((item) => item.id === 'slot-elevation');
  if (!elevation || elevation.pluginId !== 'map' || elevation.tier !== 'pro' || elevation.galleryFeatured !== true) {
    throw new Error('real widget catalogue does not expose the expected Map-owned Elevation metadata');
  }
  vm.runInContext(rendererExecutable, rendererSandbox);
  const container = { innerHTML: '' };
  rendererSandbox.window.__wgRender.render(container, { view: 'grid', category: 'all' });
  if (container.innerHTML.includes('data-widget-id="slot-elevation"')) {
    throw new Error('full widget gallery still shows the Map-disabled Elevation card');
  }
}

// Runtime regression: with Map ENABLED the Elevation card renders (Pro-tier
// cards stay visible for basic users, marked locked rather than omitted).
{
  const catalogueExecutable = widgetCatalogue
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererExecutable = renderer
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererWindow = {
    _sharedPanel: { t: (_key, fallback) => fallback },
    __wg: {
      loadVis: () => ({ 'slot-elevation': false }),
      buildCategories: () => [{ id: 'all', label: 'All', count: 1 }],
      sortWidgets: (items) => items.slice(),
      galleryWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      enabledWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      isLocked: (w) => !!w && w.tier === 'pro',
      isPluginUnavailable: () => false,
    },
    __wgSort: {
      field: 'name',
      dir: 'asc',
      persistedView: '',
      persistedCategory: '',
      collapsedGroups: {},
    },
  };
  const rendererSandbox = { window: rendererWindow, console };
  vm.createContext(rendererSandbox);
  vm.runInContext(catalogueExecutable, rendererSandbox);
  vm.runInContext(rendererExecutable, rendererSandbox);
  const container = { innerHTML: '' };
  rendererSandbox.window.__wgRender.render(container, { view: 'grid', category: 'all' });
  if (!container.innerHTML.includes('data-widget-id="slot-elevation"')) {
    throw new Error('full widget gallery omitted the Map-enabled Elevation card');
  }
  if (!container.innerHTML.includes('wg-card--locked')) {
    throw new Error('full widget gallery did not mark Pro-locked Elevation as locked');
  }
}

// Runtime regression: the gallery bulk bar is always visible and its
// primary button starts in the "Select" (idle) state — 0 selected, ghost
// styling, disabled — rather than advertising "Hide" before any selection.
{
  const catalogueExecutable = widgetCatalogue
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererExecutable = renderer
    .replace(/^<!--[\s\S]*?-->/, '')
    .replace(/<script>|<\/script>/g, '');
  const rendererWindow = {
    _sharedPanel: { t: (_key, fallback) => fallback },
    __wg: {
      loadVis: () => ({}),
      buildCategories: () => [{ id: 'all', label: 'All', count: 1 }],
      sortWidgets: (items) => items.slice(),
      galleryWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      enabledWidgets: () => rendererWindow.__WIDGETS_CATALOGUE.slice(),
      isLocked: () => false,
      isPluginUnavailable: () => false,
    },
    __wgSort: {
      field: 'name',
      dir: 'asc',
      persistedView: '',
      persistedCategory: '',
      collapsedGroups: {},
    },
  };
  const rendererSandbox = { window: rendererWindow, console };
  vm.createContext(rendererSandbox);
  vm.runInContext(catalogueExecutable, rendererSandbox);
  vm.runInContext(rendererExecutable, rendererSandbox);
  const container = { innerHTML: '' };
  rendererSandbox.window.__wgRender.render(container, { view: 'grid', category: 'all' });
  if (!container.innerHTML.includes('id="wg-bulk-bar"')) {
    throw new Error('bulk bar must be rendered');
  }
  if (container.innerHTML.includes('class="panel-bulk-bar show"')) {
    throw new Error('bulk bar must be hidden (no show class) at 0 selected');
  }
  if (!container.innerHTML.includes('id="wg-bulk-hide-label"') ||
      !container.innerHTML.includes('>Select<')) {
    throw new Error('bulk primary button must read "Select" when nothing is selected');
  }
  if (!container.innerHTML.includes('id="wg-bulk-hide-ico"') ||
      !container.innerHTML.includes('id="wg-bulk-clear"')) {
    throw new Error('bulk bar must expose swappable icon/label + clear button');
  }
}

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

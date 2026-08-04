'use strict';

const fs = require('fs');
const path = require('path');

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
const persistence = read('src/widgets/widget-persistence.mjs');
const renderer = read('src/widgets/widget-renderer.mjs');
present(persistence, 'enabledWidgets: _enabledWidgets,', 'widget-persistence exposes enabledWidgets');
present(persistence, 'isLocked: _isLocked,', 'widget-persistence exposes isLocked');
present(renderer, 'window.__wg.enabledWidgets', 'widget-renderer gates gallery on enabled plugins');
present(renderer, 'window.__wg.isLocked', 'widget-renderer gates Pro widgets via isLocked');
present(renderer, 'wg-pro-badge', 'widget-renderer renders Pro badge');
present(renderer, 'wg-card--locked', 'widget-renderer renders locked card state');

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
console.log('retired-dashboard-widgets.tests.js: 38 passed, 0 failed');

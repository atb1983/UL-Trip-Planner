'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const fixture = read('fixtures/plugin-surfaces.json5');
const generated = read('src/components/PluginCatalog.generated.html');
const preferences = read('src/components/PreferencesPanel.html');
const pluginsManager = read('src/components/PluginsManager.html');
const rail = read('src/shell/chrome/RailMounts.mjs');
const widgetPersistence = read('src/widgets/widget-persistence.mjs');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// The map files under Location Services with the rest of the map-reading
// surfaces (Favourite Locations, Trip Ideas); it used to own a one-plugin
// "Map" category whose heading was the only one drawn with a globe.
assert(/id: 'map',[\s\S]*?category: 'Location Services'/.test(fixture),
  'Map must use the Location Services category');
// Saved Routes is a Map sub-feature: the map plugin owns its sidebar tab,
// widget slot, and inspector panel directly. There is NO standalone
// savedRoutes plugin entry (no exception flag, no requires chain).
assert(!/id: 'savedRoutes'/.test(fixture), 'Saved Routes must NOT be a standalone plugin entry');
assert(/id: 'map',[\s\S]*?tab: 'saved-routes'/.test(fixture), 'Map must own the saved-routes sidebar tab');
assert(/id: 'map',[\s\S]*?slot: 'slot-saved-routes'/.test(fixture), 'Map must own the saved-routes widget slot');
assert(/id: 'map',[\s\S]*?panelId: 'saved-routes'/.test(fixture), 'Map must own the saved-routes inspector panel');
assert(/id: "map"[\s\S]*?category: "Location Services"/.test(generated),
  'generated Map category must be Location Services');
// Scenario Mocking is a DEV-ONLY extension: marked isDeveloper in the
// fixture, carried through the generated catalog (for the DEV badge), and
// excluded from the generated preset/count ID arrays (never counted).
assert(/id: 'mock',[\s\S]*?isDeveloper: true/.test(fixture), 'mock is marked dev-only in the fixture source');
assert(/id: "mock"[\s\S]*?isDeveloper: true/.test(generated), 'generated catalog carries isDeveloper on the mock entry');
assert(!/PRO_PLUGIN_IDS = [^\]]*"mock"/.test(generated)
  && !/ALL_PLUGIN_IDS = [^\]]*"mock"/.test(generated),
  'mock is excluded from the generated preset/count ID arrays');
assert(pluginsManager.includes('p.isDeveloper && !_isDevUser()'), 'catalog filter hides dev-only plugins from non-developers');
assert(pluginsManager.includes('plugin.isDeveloper && !_isDevUser()'), 'effective gate fails closed for dev-only plugins');
// Generated surfaces are compact JSON (no space after colons).
assert(/id: "map"[\s\S]*?"tab":"saved-routes"/.test(generated), 'generated Map owns the saved-routes sidebar tab');
assert(/id: "map"[\s\S]*?"panelId":"saved-routes"/.test(generated), 'generated Map owns the saved-routes inspector panel');
assert(!/id: "savedRoutes"/.test(generated), 'generated catalog must NOT contain a standalone savedRoutes entry');
assert(preferences.includes("data-plugin-category=\"' + categoryId + '\""), 'Preferences must render plugin categories');
assert(preferences.includes("'sidebar.cat.' + catSlug"),
  'Preferences must localise every category heading through sidebar.cat.*');
assert(preferences.includes('getPluginDependencyState'), 'Preferences must resolve dependency state');
assert(preferences.includes('data-pref-card-state="dependency-blocked"'), 'Preferences must expose blocked dependency state');
assert(preferences.includes('Requires '), 'Preferences must explain the missing Map dependency');
assert(pluginsManager.includes('window.globalIsPluginEnabled'), 'PluginsManager must expose the shared effective plugin gate');
assert(pluginsManager.includes("window.globalIsPluginEnabled('map')"), 'Map menu visibility must use the shared gate');
assert(pluginsManager.includes('window.globalGetPluginForPanel'), 'PluginsManager must expose catalog-derived panel ownership');
assert(pluginsManager.includes('window.globalRightInspector.close()'), 'Disabling an owning plugin must close its active inspector');
assert(preferences.includes("window.globalLoadPreferencesContent(prefRoot, 'sec-plugins')"), 'Map toggle must refresh dependency state in Preferences');
assert(rail.includes('window.globalIsPluginEnabled(plugin.id)'), 'Rail must use the shared effective plugin gate');
assert(widgetPersistence.includes('window.globalIsPluginEnabled(pluginId)'), 'Widget gallery must use the shared effective plugin gate');
const inspectorSource = read('src/shell/InspectorSlot.mjs');
assert(inspectorSource.includes('window.globalGetPluginForPanel(panelId)'), 'Inspector must use catalog-derived panel ownership');

// Evaluate the generated catalog and the real dependency gate implementation
// from PluginsManager, not a test-only duplicate.
const gateStart = pluginsManager.indexOf('window.globalIsPluginEnabled = function');
const gateEnd = pluginsManager.indexOf('\n\n  function globalApplyPlugins', gateStart);
assert(gateStart >= 0 && gateEnd > gateStart, 'could not isolate the real dependency gate');
const gateSource = pluginsManager.slice(gateStart, gateEnd);
// Dev-only slices: _isDevUser + globalGetPluginCatalog live between the
// effective gate and globalGetPluginKeysMap; globalGetAllPlugins is the
// last function before </script>. Evaluating all of them with the gate in
// ONE script keeps the function-declaration hoisting intact (the gate
// calls _isDevUser at runtime).
const devCatalogStart = pluginsManager.indexOf('function _isDevUser');
const devCatalogEnd = pluginsManager.indexOf('window.globalGetPluginKeysMap', devCatalogStart);
assert(devCatalogStart >= 0 && devCatalogEnd > devCatalogStart, 'could not isolate _isDevUser + globalGetPluginCatalog');
const devCatalogSource = pluginsManager.slice(devCatalogStart, devCatalogEnd);
const getAllStart = pluginsManager.indexOf('window.globalGetAllPlugins = function');
const getAllEnd = pluginsManager.indexOf('</script>', getAllStart);
assert(getAllStart >= 0 && getAllEnd > getAllStart, 'could not isolate globalGetAllPlugins');
const getAllSource = pluginsManager.slice(getAllStart, getAllEnd);
const sandbox = {
  window: {},
  localStorage: {
    values: { user_tier: 'pro', plugin_map: 'false' },
    getItem(key) { return this.values[key] ?? null; },
    setItem(key, value) { this.values[key] = String(value); }
  }
};
sandbox.window.localStorage = sandbox.localStorage;
sandbox.window.globalGetUserTier = () => 'pro';
vm.createContext(sandbox);
vm.runInContext(generated + '\n' + gateSource + '\n' + devCatalogSource + '\n' + getAllSource, sandbox);
assert(sandbox.window.globalIsPluginEnabled('map') === false, 'Map should be disabled in the fixture state');
// savedRoutes is not a plugin id anymore — the effective gate is map itself.
assert(sandbox.window.globalIsPluginEnabled('savedRoutes') === false, 'Unknown plugin id (savedRoutes) is disabled');
sandbox.localStorage.values.plugin_map = 'true';
assert(sandbox.window.globalIsPluginEnabled('map') === true, 'Map should become effective when enabled');

// Dev-only extension (Scenario Mocking): never shown or counted for
// non-developers, and the effective gate FAILS CLOSED (the sandbox has no
// dev identity, so _isDevUser() must resolve false even with a persisted
// plugin_mock not set to 'false').
assert(sandbox.window.globalGetPluginCatalog().some(p => p.id === 'mock') === false,
  'mock is hidden from the catalog for non-developers');
assert(sandbox.window.globalGetAllPlugins().some(p => p.id === 'mock') === false,
  'mock is hidden from globalGetAllPlugins for non-developers');
assert(sandbox.window.globalIsPluginEnabled('mock') === false,
  'mock gate fails closed for non-developers (regardless of persisted plugin_mock)');
// Developer identity flips the catalog + gate: the entry is exposed (with
// isDeveloper for the DEV badge) and becomes effective once enabled.
sandbox.window.globalIsUserDeveloper = () => true;
assert(sandbox.window.globalGetPluginCatalog().some(p => p.id === 'mock'),
  'developers see mock in the catalog');
const mockEntry = sandbox.window.globalGetPluginCatalog().find(p => p.id === 'mock');
assert(mockEntry && mockEntry.isDeveloper === true,
  'mock entry carries isDeveloper for the DEV badge');
assert(sandbox.window.globalIsPluginEnabled('mock') === true,
  'mock is effective for developers when enabled');

// Behavior check: the InspectorSlot boundary refuses a dependent panel when
// its owning plugin is effectively disabled, then permits it after Map returns.
const inspectorContainer = {
  classList: { add() {}, remove() {} },
  querySelector: () => null,
  // InspectorSlot.close() sweeps stacked sub-panel overlays via
  // querySelectorAll — the mock must expose it (best-effort → []).
  querySelectorAll: () => [],
  innerHTML: '',
};
const inspectorSandbox = {
  TripDialed: { register() {} },
  window: {
    globalGetPluginForPanel: () => ({ id: 'map', label: 'In-App Map' }),
    globalIsPluginEnabled: () => false,
    globalShowToast: () => { inspectorSandbox.toastCount++; },
  },
  document: { getElementById: () => inspectorContainer },
  toastCount: 0,
};
vm.createContext(inspectorSandbox);
vm.runInContext(inspectorSource
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '')
  + '\n;globalThis.InspectorSlot = InspectorSlot;\n', inspectorSandbox);
const blockedInspector = new inspectorSandbox.InspectorSlot('shell-inspector');
blockedInspector.registerPanel('saved-routes', { mount() {} });
assert(blockedInspector.mountPanel('saved-routes') === false, 'Inspector blocks Saved Routes while Map dependency is disabled');
assert(inspectorSandbox.toastCount === 1, 'Inspector explains the blocked dependency');
inspectorSandbox.window.globalIsPluginEnabled = () => true;const enabledInspector = new inspectorSandbox.InspectorSlot('shell-inspector');
let mounted = false;
let unmounted = false;
enabledInspector.registerPanel('saved-routes', {
  mount() { mounted = true; },
  unmount() { unmounted = true; }
});
assert(enabledInspector.mountPanel('saved-routes') === true, 'Inspector mounts Saved Routes when Map is enabled');
assert(mounted === true, 'Saved Routes mount lifecycle runs after Map returns');
// The catalog-derived ownership resolves saved-routes to the map plugin.
assert(inspectorSandbox.window.globalGetPluginForPanel('saved-routes').id === 'map',
  'Saved Routes panel ownership resolves to Map');
// The same close lifecycle used by globalApplyPlugins must clean up an
// already-mounted dependent panel when its prerequisite is disabled.
enabledInspector.close();
assert(unmounted === true, 'Closing a dependent panel runs its unmount lifecycle');
assert(inspectorSandbox.toastCount === 1, 'Inspector does not emit a dependency toast after Map returns');


console.log('plugin-dependency.tests.js: passed');

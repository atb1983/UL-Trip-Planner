'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const fixture = read('fixtures/plugin-surfaces.json5');
const generated = read('src/components/PluginCatalog.generated.html');
const preferences = read('src/components/Preferences.html');
const pluginsManager = read('src/components/PluginsManager.html');
const rail = read('src/shell/chrome/RailMounts.mjs');
const widgetPersistence = read('src/widgets/widget-persistence.mjs');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(/id: 'map',[\s\S]*?category: 'Map'/.test(fixture), 'Map must use the Map category');
assert(/id: 'savedRoutes',[\s\S]*?category: 'Map',[\s\S]*?requires: \['map'\]/.test(fixture), 'Saved Routes must explicitly require Map');
assert(/id: "map"[\s\S]*?category: "Map"/.test(generated), 'generated Map category is missing');
assert(/id: "savedRoutes"[\s\S]*?category: "Map"[\s\S]*?requires: \["map"\]/.test(generated), 'generated Saved Routes dependency is missing');
assert(preferences.includes("data-plugin-category=\"' + categoryId + '\""), 'Preferences must render plugin categories');
assert(preferences.includes('pref-plugin-category--map'), 'Preferences must style the Map category');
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
const sandbox = {
  window: {},
  localStorage: {
    values: { user_tier: 'pro', plugin_map: 'false', plugin_savedRoutes: 'true' },
    getItem(key) { return this.values[key] ?? null; },
    setItem(key, value) { this.values[key] = String(value); }
  }
};
sandbox.window.localStorage = sandbox.localStorage;
sandbox.window.globalGetUserTier = () => 'pro';
vm.createContext(sandbox);
vm.runInContext(generated + '\n' + gateSource, sandbox);
assert(sandbox.window.globalIsPluginEnabled('map') === false, 'Map should be disabled in the fixture state');
assert(sandbox.window.globalIsPluginEnabled('savedRoutes') === false, 'Saved Routes should be blocked when Map is disabled');
sandbox.localStorage.values.plugin_map = 'true';
assert(sandbox.window.globalIsPluginEnabled('savedRoutes') === true, 'Saved Routes should become effective when Map is enabled');

// Behavior check: the InspectorSlot boundary refuses a dependent panel when
// its owning plugin is effectively disabled, then permits it after Map returns.
const inspectorContainer = {
  classList: { add() {}, remove() {} },
  querySelector: () => null,
  innerHTML: '',
};
const inspectorSandbox = {
  TripDialed: { register() {} },
  window: {
    globalGetPluginForPanel: () => ({ id: 'savedRoutes', label: 'Saved Routes' }),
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
// The same close lifecycle used by globalApplyPlugins must clean up an
// already-mounted dependent panel when its prerequisite is disabled.
enabledInspector.close();
assert(unmounted === true, 'Closing a dependent panel runs its unmount lifecycle');
assert(inspectorSandbox.toastCount === 1, 'Inspector does not emit a dependency toast after Map returns');


console.log('plugin-dependency.tests.js: passed');

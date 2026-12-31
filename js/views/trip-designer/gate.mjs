/* gate.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdSetActive = function tdSetActive(el, active, attr) {
  if (!el) return;
  attr = attr || 'pressed';
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
};

globalThis.tdIsPluginEnabled = function tdIsPluginEnabled(pluginId) {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
  } catch (_) { return true; }
};

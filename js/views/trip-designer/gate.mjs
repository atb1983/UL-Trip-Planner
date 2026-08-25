/* gate.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdArmGateHintDismiss = function tdArmGateHintDismiss(canvasEl) {
  if (!canvasEl) return;
  var hint = canvasEl.querySelector('#td-gate-hint');
  if (hint && hint.classList) hint.classList.remove('td-gate-hint-out');
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
    canvasEl._tdGateHintTimer = null;
  }
  canvasEl._tdGateHintTimer = setTimeout(function () {
    canvasEl._tdGateHintTimer = null;
    var h = canvasEl.querySelector('#td-gate-hint');
    if (h && h.classList && h.isConnected !== false) h.classList.add('td-gate-hint-out');
  }, TD_GATE_HINT_DISMISS_MS);
};;

globalThis.tdSetActive = function tdSetActive(el, active, attr) {
  if (!el) return;
  attr = attr || 'pressed';
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
};;

globalThis.tdIsPluginEnabled = function tdIsPluginEnabled(pluginId) {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
  } catch (_) { return true; }
};;

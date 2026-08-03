/**
 * AppEventBus — generic pub/sub bus for cross-cutting app events.
 * =============================================================
 *
 * Canonical pattern for any component that needs to announce a change
 * and have unrelated consumers react:
 *
 *   // Emit:
 *   globalAppEventBus.emit('location:changed', { coords, name });
 *
 *   // Listen:
 *   const off = globalAppEventBus.on('location:changed', (payload) => { ... });
 *   off(); // unsubscribe
 *
 * Event naming convention:
 *   - Lowercase, colon-separated: `<domain>:<action>`
 *   - Examples: `location:changed`, `weather:refreshed`, `gear:updated`,
 *     `plugin:toggled`, `tier:changed`, `mode:changed`
 *
 * Pattern mirrors ShellMode.onChange() so the call-site shape is
 * familiar across the codebase.
 *
 * No `import` statements — GAS include-pipeline safety.
 * Consumers reference via `window.globalAppEventBus`.
 */

const _listeners = {};
const _onceLists = {};

function _noop() {}

function on(event, callback) {
  if (!event || typeof callback !== 'function') return _noop;
  if (!_listeners[event]) _listeners[event] = [];
  _listeners[event].push(callback);
  return function off() {
    const list = _listeners[event];
    if (!list) return;
    const i = list.indexOf(callback);
    if (i >= 0) list.splice(i, 1);
  };
}

function once(event, callback) {
  if (!event || typeof callback !== 'function') return _noop;
  if (!_onceLists[event]) _onceLists[event] = [];
  _onceLists[event].push(callback);
}

function emit(event, payload) {
  if (!event) return;
  // Deliver once-handlers first (they fire once regardless of errors).
  if (_onceLists[event] && _onceLists[event].length) {
    const list = _onceLists[event].slice();
    _onceLists[event] = [];
    for (let i = 0; i < list.length; i++) {
      try { list[i](payload); } catch (_) { /* best-effort */ }
    }
  }
  // Deliver persistent listeners.
  const list = _listeners[event];
  if (!list || !list.length) return;
  const snapshot = list.slice();
  for (let i = 0; i < snapshot.length; i++) {
    try { snapshot[i](payload); } catch (_) { /* best-effort */ }
  }
}

function clear() {
  for (const k in _listeners) delete _listeners[k];
  for (const k in _onceLists) delete _onceLists[k];
}

const globalAppEventBus = { on, off: on, emit, once, clear };

if (typeof window !== 'undefined') {
  TripDialed.register('globalAppEventBus', globalAppEventBus);
}

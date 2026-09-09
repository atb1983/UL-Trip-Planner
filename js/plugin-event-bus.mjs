/**
 * plugin-event-bus.mjs — Plugin-level pub/sub data bus.
 * ======================================================
 *
 * Lightweight event bus that maps RPC data sources to plugin IDs so
 * widgets/panels can subscribe to data updates without polling.
 *
 * Architecture:
 *   - RPC methods map to plugin IDs (e.g. getCurrentWeather → 'weather').
 *   - After any cachedRpc response resolves, PluginEventBus.emit() fires.
 *   - Widgets subscribe in their mount() and unsubscribe in unmount().
 *   - Also exposes an onAny() for cross-cutting concerns (e.g. logging).
 *
 * Usage:
 *   // Widget mount:
 *   PluginEventBus.on('weather', 'data:updated', myRefreshFn);
 *
 *   // Widget unmount:
 *   PluginEventBus.off('weather', 'data:updated', myRefreshFn);
 *
 *   // Data source (cachedRpc.mjs):
 *   PluginEventBus.emit('weather', 'data:updated', { method, data });
 *
 * Conventions:
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached as window.PluginEventBus.
 *   - Must be loaded BEFORE cached-rpc.mjs and any widget that uses it.
 */
(function () {
  'use strict';

  /**
   * Map RPC method names to plugin IDs.
   * Used by cached-rpc.mjs to determine which plugin event to emit
   * after a successful RPC response.
   */
  var METHOD_PLUGIN_MAP = {
    getCurrentWeather:   'weather',
    getWeatherForecast:  'weather',
    getAirPollution:     'weather',
    getDailyForecast16:  'weather',
    reverseGeocode:      'locations',
    getAstroEventsData:  'celestial',
    getLunarForecastData:'celestial',
    getGearLibraryFull:  'gearManager',
    getFavoritePlaces:   'locations',
    getIpLocation:       'locations',
  };

  // ── Event storage ────────────────────────────────────────────
  // Structure: { pluginId: { eventType: [callback1, callback2, ...] } }
  var _listeners = {};

  // Wildcard listeners — called for ANY plugin event
  var _anyListeners = [];

  /**
   * Subscribe to a specific event for a specific plugin.
   * @param {string} pluginId — e.g. 'weather', 'locations', 'celestial'
   * @param {string} eventType — e.g. 'data:updated', 'data:error'
   * @param {Function} callback — fn(data) => void
   * @returns {Function} unsubscribe — call to remove this listener
   */
  function on(pluginId, eventType, callback) {
    if (!pluginId || !eventType || typeof callback !== 'function') return function () {};
    var key = pluginId + ':' + eventType;
    if (!_listeners[key]) _listeners[key] = [];
    _listeners[key].push(callback);
    // Return an unsubscribe function for convenience
    return function () { off(pluginId, eventType, callback); };
  }

  /**
   * Remove a specific listener.
   */
  function off(pluginId, eventType, callback) {
    if (!pluginId || !eventType) return;
    var key = pluginId + ':' + eventType;
    if (!_listeners[key]) return;
    if (callback) {
      _listeners[key] = _listeners[key].filter(function (cb) { return cb !== callback; });
      if (_listeners[key].length === 0) delete _listeners[key];
    } else {
      delete _listeners[key];
    }
  }

  /**
   * Subscribe to ALL plugin events (wildcard).
   * @param {Function} callback — fn(pluginId, eventType, data) => void
   * @returns {Function} unsubscribe
   */
  function onAny(callback) {
    if (typeof callback !== 'function') return function () {};
    _anyListeners.push(callback);
    return function () {
      _anyListeners = _anyListeners.filter(function (cb) { return cb !== callback; });
    };
  }

  /**
   * Emit an event for a specific plugin. Notifies both specific
   * listeners and wildcard listeners.
   * @param {string} pluginId
   * @param {string} eventType
   * @param {*} data — payload passed to listeners
   */
  function emit(pluginId, eventType, data) {
    if (!pluginId || !eventType) return;
    var key = pluginId + ':' + eventType;
    var cbs = _listeners[key];
    if (cbs && cbs.length) {
      // Defensive copy in case a listener mutates the array during iteration
      var copy = cbs.slice();
      for (var i = 0; i < copy.length; i++) {
        try { copy[i](data); } catch (err) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[PluginEventBus] listener for ' + key + ' threw:', err && err.message);
          }
        }
      }
    }
    // Also notify wildcard listeners
    for (var j = 0; j < _anyListeners.length; j++) {
      try { _anyListeners[j](pluginId, eventType, data); } catch (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[PluginEventBus] onAny listener threw:', err && err.message);
        }
      }
    }
  }

  /**
   * Emit a 'data:updated' event for the plugin that corresponds to
   * an RPC method. Convenience helper for cached-rpc.mjs.
   * @param {string} method — RPC method name (e.g. 'getCurrentWeather')
   * @param {*} data — response data payload
   */
  function emitRpcData(method, data) {
    var pluginId = METHOD_PLUGIN_MAP[method];
    if (pluginId) {
      emit(pluginId, 'data:updated', { method: method, data: data });
    }
  }

  /**
   * Get the plugin ID for a given RPC method.
   * @param {string} method
   * @returns {string|undefined}
   */
  function getPluginForMethod(method) {
    return METHOD_PLUGIN_MAP[method];
  }

  // ── Expose on window ─────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.PluginEventBus = {
      on: on,
      off: off,
      onAny: onAny,
      emit: emit,
      emitRpcData: emitRpcData,
      getPluginForMethod: getPluginForMethod,
    };
  }
})();

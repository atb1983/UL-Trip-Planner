/* store.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis._createTdStateStore = function _createTdStateStore() {
  var _listeners = [];
  var _raw = null;
  var _proxy = null;  // cached Proxy instance, reused across get() calls

  function _ensureInitialized() {
    if (_raw) return;
    _raw = {
      origin: '',
      destination: '',
      activity: '',
      intensity: '',
      crew: '',
      // Where this trip was STARTED FROM (a planned calendar event, or a
      // logged/history record). Persisted into the created draft so the
      // calendar can recognise the running trip by identity, without guessing
      // from a name.
      sourcePlannedTripId: '',
      sourceOccurrenceDate: '',
      sourceLoggedTripId: '',
      startDate: '',
      startSource: '',
      durationDays: 0.1,
      durationSource: '',
      forecastSource: '',
      tripName: '',
      distance: 0,
      // 'manual' when the reader typed the distance (the Details popover), so
      // the shared label lets it outrank the measured chain (form.mjs).
      distanceSource: '',
      // Trip shape: when true, the route returns to the start point (destination
      // acts as turnaround/furthest point for the manual chain).
      roundTrip: false,
      notes: '',
      completeFields: {},
    };
    if (typeof window !== 'undefined') {
      window.__tripDesignerState = _raw;
    }
  }

  var _emitting = false;
  function _emit() {
    if (_emitting) return;
    _emitting = true;
    for (var i = 0; i < _listeners.length; i++) {
      try {
        _listeners[i](_raw);
      } catch (err) {
        // A throwing subscriber must not abort the remaining subscribers (or
        // the setter that emitted), but it must not VANISH either: a listener
        // that throws on every state change is invisible breakage, and the
        // empty catch this replaced is what made it invisible. Route it to the
        // approved Logger seam (src/utils/Logger.mjs publishes window._Logger)
        // — guarded, because the store is also built headless (tests, a
        // pre-shell mount) where no logger exists, and a logger fault must
        // never mask the original throw.
        try {
          var log = (typeof globalThis !== 'undefined' && globalThis._Logger) ||
            (typeof window !== 'undefined' && window._Logger);
          if (log && typeof log.error === 'function') {
            log.error('tdStateStore listener threw', {
              index: i,
              error: (err && err.message) || String(err)
            });
          }
        } catch (_) { /* logging is best-effort */ }
      }
    }
    _emitting = false;
  }

  var _handler = {
    set: function (target, key, value) {
      var prev = target[key];
      target[key] = value;
      if (prev !== value && typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        // tdSaveDraft is a deliberate no-op (fresh-start drafts are a user request).
        // The call is kept so re-enabling is a one-line change.
        tdSaveDraft(target, key, value);
      }
      _emit();
      return true;
    },
    deleteProperty: function (target, key) {
      delete target[key];
      if (typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        // tdSaveDraft is a deliberate no-op (fresh-start drafts are a user request).
        // The call is kept so re-enabling is a one-line change.
        tdSaveDraft(target, key, undefined);
      }
      _emit();
      return true;
    },
  };

  var store = {
    get: function () {
      _ensureInitialized();
      // Return the cached Proxy, or create one. Caching ensures that
      // existing code holding a reference from a previous tdGetState()
      // call still gets mutation notifications (every set goes through
      // the same Proxy instance).
      if (_proxy) return _proxy;
      _proxy = new Proxy(_raw, _handler);
      return _proxy;
    },
    set: function (key, value) {
      _ensureInitialized();
      var prev = _raw[key];
      _raw[key] = value;
      if (prev !== value && typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        // tdSaveDraft is a deliberate no-op (fresh-start drafts are a user request).
        // The call is kept so re-enabling is a one-line change.
        tdSaveDraft(_raw, key, value);
      }
      _emit();
    },
    batch: function (updates) {
      _ensureInitialized();
      for (var k in updates) {
        if (Object.prototype.hasOwnProperty.call(updates, k)) {
          _raw[k] = updates[k];  // direct write, bypasses Proxy → no intermediate emissions
        }
      }
      if (typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        // tdSaveDraft is a deliberate no-op (fresh-start drafts are a user request).
        // The call is kept so re-enabling is a one-line change.
        tdSaveDraft(_raw);
      }
      _emit();  // single emission after all updates
    },
    reset: function () {
      _raw = null;
      _proxy = null;  // drop stale Proxy so next get() creates a fresh one
      _ensureInitialized();
      _emit();
    },
    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      _listeners.push(fn);
      return function () {
        var idx = _listeners.indexOf(fn);
        if (idx >= 0) _listeners.splice(idx, 1);
      };
    },
    off: function (fn) {
      var idx = _listeners.indexOf(fn);
      if (idx >= 0) _listeners.splice(idx, 1);
    },
  };

  // Expose on window so other modules (tests, rail, ActiveTripView)
  // can subscribe to state changes without coupling to this module.
  if (typeof window !== 'undefined') {
    window.tdStateStore = store;
  }

  return store;
};;

globalThis.tdGetState = function tdGetState() {
  return tdStateStore.get();
};;

/**
 * SetLocationPanel — inspector-slot adapter for Set Location.
 * ======================================================================
 *
 * THIN ADAPTER: the full picker surface (status card, smart input with
 * validation, recent & suggested chips, map preview, footer action) is
 * owned by the canonical shared component SetLocationPicker
 * (src/components/SetLocationPicker.mjs → window.globalGetSetLocationPickerHtml
 * / globalInitSetLocationPicker). This panel composes that component for
 * the set-home context: it passes the home-location title/icon, no extra
 * fields slot, and an onApply that persists the picked location as the
 * user's home base.
 *
 * Resolution paths (owned by the component):
 *   • GPS button: browser geolocation → reverse geocode → canonical name
 *   • Map button: map picker → reverse geocode center → canonical name
 *   • Name input: forward geocode via validateLocation RPC
 *   • Coordinates: typed "lat, lon" accepted directly
 *
 * This adapter keeps ONLY the panel-owned concerns:
 *   • _readHome/_writeHome — canonical home persistence
 *   • globalOpenSetLocationSubpanel — the shared open + poll contract
 *     every panel uses (Discovery ×3, Skytime, Lunar, Favourites)
 *   • store subscription → remount when home changes
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try {
        var v = window.globalT(key);
        if (v) return v;
      } catch (_) { /* fall through */ }
    }
    return fallback;
  }

  function _readHome() {
    var out = { lat: null, lon: null, name: '', elevation: null };
    if (typeof window === 'undefined' || !window.localStorage) return out;
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          out.lat = coord.lat; out.lon = coord.lon;
          if (typeof coord.elevation === 'number' && Number.isFinite(coord.elevation)) out.elevation = coord.elevation;
        }
      }
      var nameRaw = window.localStorage.getItem('user_location_name');
      if (nameRaw) out.name = String(nameRaw);
      if (out.lat !== null && out.lon !== null && out.name) return out;
    } catch (_) { /* fall through */ }
    if (out.lat === null) {
      try {
        var locRaw = window.localStorage.getItem('td_home_location');
        if (locRaw) {
          var loc = JSON.parse(locRaw);
          if (loc && typeof loc.lat === 'number') {
            out.lat = loc.lat; out.lon = loc.lon || null;
            if (!out.name) out.name = loc.city || loc.name || '';
          }
        }
      } catch (_) { /* swallow */ }
    }
    return out;
  }

  function _writeHome(lat, lon, name) {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      var coords = { lat: lat, lon: lon };
      if (arguments.length > 3 && typeof arguments[3] === 'number' && Number.isFinite(arguments[3])) coords.elevation = arguments[3];
      window.localStorage.setItem('user_location_coords', JSON.stringify(coords));
      if (name) window.localStorage.setItem('user_location_name', name);
    } catch (_) {}
  }

  // Clear the home base (user request: the picker's ✕ with confirmation
  // dialog). Removes every canonical + legacy home key and broadcasts
  // location:changed so the panel, topbar badge and widgets refresh.
  function _clearHome() {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      window.localStorage.removeItem('user_location_coords');
      window.localStorage.removeItem('user_location_name');
      window.localStorage.removeItem('td_home_location');
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.globalAppEventBus &&
          typeof window.globalAppEventBus.emit === 'function') {
        window.globalAppEventBus.emit('location:changed', { coords: null, name: '' });
      }
    } catch (_) { /* best-effort */ }
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new Event('homeLocationChanged'));
      }
    } catch (_) { /* best-effort */ }
  }

  function _getContentHtml(hasLocation, home) {
    if (typeof window === 'undefined' || typeof window.globalGetSetLocationPickerHtml !== 'function') {
      return '<div class="sl-root"><div class="sl-root-inner"></div></div>';
    }
    return window.globalGetSetLocationPickerHtml({
      prefix: 'setloc',
      hasLocation: hasLocation,
      home: home,
      statusHint: hasLocation ? _t('setlocation.sourceLocal', 'Source: saved on this device · precision: coordinate') : _t('setlocation.sourceManual', 'Manual coordinates remain available offline'),
      // The inspector subpanel already owns the title chrome
      // ("Set Home Location" via openSubPanel); the component's default
      // structured header ("Set Location / Home base configuration") is
      // redundant here — drop it (user request).
      showHeader: false
    });
  }

  var _unsub = function() {};
  var _pickerApi = null;

  function mount(slotEl, props) {
    if (!slotEl) return;
    _unsub();
    if (_pickerApi && typeof _pickerApi.destroy === 'function') {
      try { _pickerApi.destroy(); } catch (_) {}
      _pickerApi = null;
    }
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(slotEl); } catch (_) {}
    }

    var home = _readHome();
    var hasLocation = home.lat !== null;

    slotEl.innerHTML = _getContentHtml(hasLocation, home);

    // Wire the canonical shared picker surface.
    if (typeof window !== 'undefined' && typeof window.globalInitSetLocationPicker === 'function') {
      _pickerApi = window.globalInitSetLocationPicker('setloc', {
        onApply: function (value) {
          if (!value || value.lat == null || value.lon == null) return;
          _writeHome(value.lat, value.lon, value.name, value.elevation);
          if (typeof window.globalLocationStore === 'object'
            && typeof window.globalLocationStore.setHomeLocation === 'function') {
            window.globalLocationStore.setHomeLocation({ lat: value.lat, lon: value.lon }, value.name);
          }
          if (typeof globalShowToast === 'function') {
            globalShowToast('✓ ' + (value.name || 'Saved'), 'success');
          }
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new Event('homeLocationChanged'));
          }
        },
        onClear: function () {
          _clearHome();
          if (typeof globalShowToast === 'function') {
            globalShowToast('✕ ' + _t('setlocation.clearedToast', 'Location cleared'), 'info');
          }
        }
      }, {
        initial: { name: home.name, lat: home.lat, lon: home.lon, elevation: home.elevation },
        exitEditOnApply: hasLocation
      });
    }

    // Subscribe to location store changes
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _unsub = window.globalLocationStore.onChange(function() {
        if (slotEl && slotEl.parentNode) mount(slotEl, props);
      });
    }
  }

  function unmount() {
    _unsub();
    _unsub = function() {};
    if (_pickerApi && typeof _pickerApi.destroy === 'function') {
      try { _pickerApi.destroy(); } catch (_) {}
      _pickerApi = null;
    }
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(document.getElementById('shell-inspector')); } catch (_) {}
    }
  }

  // ── Canonical opener (shared by every panel) ───────────────────────
  // globalOpenSetLocationSubpanel(opts) standardizes how the location
  // picker is opened AND how panels stay in sync when the user saves a
  // new home. The picker itself is the canonical component; this only
  // standardizes the open + poll choreography. Consumers:
  //   Discovery ×3, Skytime, Lunar, Favourites (set home).
  //   opts.title / opts.icon   → subpanel title/icon (defaults below)
  //   opts.props               → passthrough to the panel (reserved for
  //                              future contextual options; set-home
  //                              flows pass none)
  //   opts.onHomeChange        → called after the user saves a new home
  //                              (starts the 500ms poll)
  // returns a stop() function to cancel the poll early (call on unmount).
  function globalOpenSetLocationSubpanel(opts) {
    opts = opts || {};
    var inspector = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (!inspector || typeof inspector.openSubPanel !== 'function') {
      return function () {};
    }
    inspector.openSubPanel('set-location', {
      title: opts.title || 'Set Home Location',
      icon: opts.icon || '📍',
      props: opts.props || {}
    });
    var timer = null;
    function stop() {
      if (timer) { clearInterval(timer); timer = null; }
    }
    if (typeof opts.onHomeChange === 'function') {
      // Poll _readHome() (the same canonical read the panel itself uses)
      // to detect a saved home; stop on change or when the subpanel
      // closes. Add mode passes no onHomeChange, so no poll is started.
      var prevHome = JSON.stringify(_readHome());
      timer = setInterval(function () {
        var curHome = JSON.stringify(_readHome());
        if (curHome !== prevHome) {
          stop();
          opts.onHomeChange();
          return;
        }
        if (typeof document !== 'undefined' && !document.querySelector('[data-subpanel="set-location"]')) {
          stop();
        }
      }, 500);
    }
    return stop;
  }

  var SetLocationPanel = {
    mount: mount,
    unmount: unmount,
    refresh: mount,
    getContent: function() {
      var home = _readHome();
      return _getContentHtml(home.lat !== null, home);
    }
  };

  if (typeof window !== 'undefined') {
    window.SetLocationPanel = SetLocationPanel;
    window.globalOpenSetLocationSubpanel = globalOpenSetLocationSubpanel;
  }
})();

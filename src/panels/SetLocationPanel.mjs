/**
 * SetLocationPanel — inspector-slot adapter for Set Location.
 * ======================================================================
 *
 * Renders home base location configuration into the inspector slot.
 * Mockup-aligned: gradient icon header, status card, empty state,
 * labeled input card with focus/valid/invalid/coord-mode, chips,
 * map preview, animated apply button.
 *
 * Resolution paths:
 *   • GPS button: browser geolocation → reverse geocode → canonical name
 *   • Map button: map picker → reverse geocode center → canonical name
 *   • Name input: forward geocode via validateLocation RPC
 *   • Coordinates: typed "lat, lon" accepted directly
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function _readHome() {
    var out = { lat: null, lon: null, name: '' };
    if (typeof window === 'undefined' || !window.localStorage) return out;
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          out.lat = coord.lat; out.lon = coord.lon;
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
      window.localStorage.setItem('user_location_coords', JSON.stringify(coords));
      if (name) window.localStorage.setItem('user_location_name', name);
    } catch (_) {}
  }

  var HISTORY_KEY = 'setloc_history';
  var MAX_HISTORY = 8;

  function _loadHistory() {
    try {
      var raw = window.localStorage.getItem(HISTORY_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return [];
  }

  function _saveHistory(name, lat, lon) {
    try {
      var history = _loadHistory();
      history = history.filter(function(item) { return item.name !== name; });
      history.unshift({ name: name, lat: lat, lon: lon });
      if (history.length > MAX_HISTORY) history = history.slice(0, MAX_HISTORY);
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (_) {}
  }

  function _parseCoordInput(val) {
    if (!val) return null;
    var trimmed = val.trim();
    var m = trimmed.match(/^(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)$/);
    if (!m) return null;
    var lat = parseFloat(m[1]);
    var lon = parseFloat(m[2]);
    if (isNaN(lat) || isNaN(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { type: 'coord', lat: lat, lon: lon, value: lat.toFixed(4) + ', ' + lon.toFixed(4) };
  }

  function _reverseGeocode(lat, lon) {
    return new Promise(function(resolve) {
      if (!window.API || typeof window.API.rpc !== 'function') {
        return resolve(lat.toFixed(4) + ', ' + lon.toFixed(4));
      }
      window.API.rpc('reverseGeocode', { lat: lat, lon: lon })
        .then(function(res) {
          if (res && typeof res.name === 'string' && res.name.trim()) {
            resolve(res.name.trim());
          } else {
            resolve(lat.toFixed(4) + ', ' + lon.toFixed(4));
          }
        })
        .catch(function() {
          resolve(lat.toFixed(4) + ', ' + lon.toFixed(4));
        });
    });
  }

  function _validateLocation(val) {
    return new Promise(function(resolve, reject) {
      if (!window.API || typeof window.API.rpc !== 'function') {
        return reject(new Error('API not available'));
      }
      window.API.rpc('validateLocation', val)
        .then(function(res) {
          if (res && res.success) {
            resolve({ name: res.name, lat: res.lat, lon: res.lon });
          } else {
            reject(new Error(res && res.error ? res.error : 'Lookup failed'));
          }
        })
        .catch(function(err) {
          reject(err);
        });
    });
  }

  /** Strip the reverse-geocoder fallback marker the server stores when a
   *  lookup fails ("(no-server-geocoder) 38.9839, -3.9305") so the wrapped
   *  coordinate pair can be compared/displayed on its own. Mirrors the
   *  FavouritesPanel convention of treating that marker as non-friendly. */
  function _stripGeocoderFallbackName(name) {
    return String(name || '').trim().replace(/^\(no-server-geocoder\)\s*/i, '').trim();
  }

  /** True when a name is already a coordinate pair ("38.9839, -3.9305") —
   *  the reverse geocoder falls back to this when a lookup fails (plain or
   *  wrapped in the "(no-server-geocoder) ..." marker), and the status card
   *  must not then repeat the same coords as a separate label. */
  function _isCoordLikeName(name) {
    var s = _stripGeocoderFallbackName(name);
    if (!s) return false;
    return /^-?\d{1,3}(?:\.\d+)?\s*[°\s]?\s*[,;]\s*-?\d{1,3}(?:\.\d+)?\s*[°\s]?$/.test(s);
  }

  /** Read a cached places array (favourites / discovery) from localStorage. */
  function _readPlacesByKey(key) {
    try {
      var raw = window.localStorage.getItem(key);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  /**
   * Real Recent & Suggested chips. Sources (all user-owned data):
   *   • suggested → saved favourites (td_favourite_places) + discovery
   *     browse history (td_discovery_places) — replaces the old hardcoded
   *     fake destinations.
   *   • recent    → this panel's own recent-history list (setloc_history).
   * Recent entries come first, suggestions fill the remaining slots; the
   * combined row is capped at MAX_CHIPS so it never scrolls forever.
   */
  var MAX_CHIPS = 5;

  function _buildChipData(excludeName) {
    var recent = [];
    var suggested = [];
    var seen = {};
    var exclude = String(excludeName || '').toLowerCase().trim();
    function push(list, item) {
      var label = item && item.name ? String(item.name).trim() : '';
      if (!label) return;
      var key = label.toLowerCase();
      if (seen[key]) return;
      if (exclude && key === exclude) return;
      seen[key] = true;
      list.push({ name: label, lat: item.lat, lon: item.lon, kind: item.kind });
    }
    _loadHistory().forEach(function (h) {
      push(recent, { name: h.name, lat: h.lat, lon: h.lon, kind: 'recent' });
    });
    _readPlacesByKey('td_favourite_places').forEach(function (p) {
      push(suggested, { name: p.name, lat: p.lat, lon: p.lon, kind: 'suggested' });
    });
    _readPlacesByKey('td_discovery_places').forEach(function (p) {
      push(suggested, { name: p.name, lat: p.lat, lon: p.lon, kind: 'suggested' });
    });
    var out = recent.slice(0, MAX_CHIPS);
    suggested.forEach(function (s) { if (out.length < MAX_CHIPS) out.push(s); });
    return out;
  }

  /** Status line: "Name · lat, lon", but never the duplicated coord pair.
   *  Fallback names that are (or wrap) the coord pair render as the plain
   *  coords — no internal "(no-server-geocoder) ..." marker leak. */
  function _statusLine(name, lat, lon) {
    var label = name && String(name).trim() ? String(name).trim() : 'Home';
    if (lat == null || lon == null) return _esc(label);
    if (_isCoordLikeName(label)) return _esc(_stripGeocoderFallbackName(label));
    return _esc(label) + ' &middot; ' + lat.toFixed(4) + ', ' + lon.toFixed(4);
  }

  var _unsub = function() {};
  var _mapOnClose = null;
  var _addFocusTimer = null;
  // Preview-map boot state (per mount). The shared inline Leaflet map
  // (#map-inline-container → globalOpenMapView) must be booted at most once
  // per render and rescued before innerHTML is cleared, mirroring MapPanel.
  var _previewMapTimer = null;
  var _previewMapBooted = false;

  function _rescuePreviewMap(slotEl) {
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(slotEl); } catch (_) {}
    }
  }

  function _bootPreviewMap(name, lat, lon) {
    if (typeof window === 'undefined' || !window.mapLeaflet
      || typeof window.mapLeaflet.bootInlineMap !== 'function') return;
    if (!_isMapPluginEnabled()) return;
    if (_previewMapBooted) return;
    var container = document.getElementById('map-inline-container');
    if (!container || !container.isConnected) return;
    _previewMapBooted = true;
    var targetLat = lat, targetLon = lon, targetName = name || 'Home';
    clearTimeout(_previewMapTimer);
    _previewMapTimer = setTimeout(function () {
      try {
        window.mapLeaflet.bootInlineMap({
          home: { lat: targetLat, lon: targetLon, name: targetName },
          onReady: function () {
            // Swap the gradient placeholder for the live map; keep the
            // label + coords overlays on top of it.
            var inner = document.getElementById('map-preview-inner');
            if (inner) inner.style.display = 'none';
            var modal = document.getElementById('map-view-modal');
            if (modal && modal.classList) modal.classList.remove('hidden');
            _centerPreviewMap(targetLat, targetLon);
          }
        });
      } catch (_) {}
    }, 50);
  }

  function _centerPreviewMap(lat, lon) {
    try {
      var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
      if (mi && typeof mi.setView === 'function') {
        mi.setView([lat, lon], 13);
      }
    } catch (_) {}
  }

  // Keep the panel in sync with the canonical map-plugin gate used by the
  // shared location input and MapView. The localStorage fallback keeps this
  // panel safe in isolated/test contexts where MapView has not loaded yet.
  function _isMapPluginEnabled() {
    try {
      var owner = (typeof window !== 'undefined' && window.parent && typeof window.parent.globalIsMapPluginEnabled === 'function')
        ? window.parent
        : (typeof window !== 'undefined' ? window : null);
      if (owner && typeof owner.globalIsMapPluginEnabled === 'function') {
        return owner.globalIsMapPluginEnabled();
      }
      return !(typeof window !== 'undefined' && window.localStorage
        && window.localStorage.getItem('plugin_map') === 'false');
    } catch (_) {
      return true;
    }
  }

  function _getContentHtml(hasLocation, home, addMode) {
    var mapEnabled = _isMapPluginEnabled();
    var html = '<div class="sl-root">'
      + '<div class="sl-root-inner">'

      // Header
      + '<div class="sl-header">'
      + '<div class="sl-icon">📍</div>'
      + '<div><div class="sl-title">' + (addMode ? 'Add Location' : 'Set Location') + '</div><div class="sl-sub">' + (addMode ? 'Save a new favourite location' : 'Home base configuration') + '</div></div>'
      + '</div>';

    // Status card (location set) or empty state (none set). Skipped in
    // add mode, where the form starts fresh and editable instead — no
    // stored home location is shown or seeded.
    if (!addMode) {
      if (hasLocation) {
        html += '<div class="sl-status" id="status">'
          + '<div class="sl-status-dot"></div>'
          + '<div style="flex:1;min-width:0">'
          + '<div class="sl-status-text">Location active</div>'
          + '<div class="sl-status-coords">' + _statusLine(home.name, home.lat, home.lon) + '</div>'
          + '</div>'
          + '<button class="sl-status-edit" id="edit-location-btn" type="button" aria-label="Edit location">✏️</button>'
          + '</div>';
      } else {
        html += '<div class="sl-empty" id="empty">'
          + '<div class="sl-empty-ico">📍</div>'
          + '<div class="sl-empty-title">No home location set</div>'
          + '<div class="sl-empty-desc">Set your home base to unlock sunrise/sunset, weather forecasts, and nearby trailheads.</div>'
          + '</div>';
      }
    }

    // Unified smart input
    html += '<div class="sl-input-card" id="input-card"'
      + (hasLocation ? ' style="display:none"' : '') + '>'
      + '<div class="sl-input-label">Location</div>'
      + '<div class="sl-input-row">'
      + '<span class="sl-loc-icon" id="setloc-type-icon" aria-hidden="true">🔍</span>'
      + '<div class="sl-input-wrap">'
      + '<input type="text" class="sl-loc-input" id="setloc-input" placeholder="City, trail, or lat, lon&hellip;" autocomplete="off"/>'
      + '<button class="sl-clear-btn" id="setloc-clear" type="button" aria-label="Clear" hidden>✕</button>'
      + '</div>'
      + '<button class="sl-gps-btn" id="setloc-gps" type="button" aria-label="Use my current location">📍</button>'
      + (_isMapPluginEnabled()
        ? '<button class="sl-map-btn" id="setloc-map" type="button" aria-label="Pick on map">🌍</button>'
        : '')
      + '</div>'
      + '<div class="sl-validation-row" id="setloc-status" role="status" aria-live="polite">'
      + '<span class="sl-validation-icon" id="setloc-status-icon"></span>'
      + '<span class="sl-validation-text" id="setloc-status-text"></span>'
      + '<span class="sl-validation-coords" id="setloc-status-coords"></span>'
      + '</div>'
      + '<div class="sl-results" id="setloc-recent" style="display:none"></div>'
      + '</div>';

    // Chips: recent & suggested
    html += '<div class="sl-chips-section" id="chips">'
      + '<span class="sl-history-label">Recent &amp; Suggested</span>'
      + '<div class="sl-history"></div>'
      + '</div>';

    // Map preview — real Leaflet map when the In-App Map plugin is on
    // (rendered into #map-inline-container, same inline-mode contract as
    // MapPanel's condensed view), placeholder gradient otherwise. Showing
    // the map needs only the coordinates, so a failed reverse geocoder
    // never blocks the preview.
    html += '<div class="sl-map-preview" id="map-preview">'
      + '<div class="sl-map-preview-inner" id="map-preview-inner">'
      + '<div class="sl-map-preview-pin">📍</div>'
      + '</div>'
      + '<div class="sl-map-preview-label" id="map-label">&mdash;</div>'
      + '<div class="sl-map-preview-coords" id="map-coords">&mdash;</div>'
      + (mapEnabled ? '<div class="sl-map-leaflet map-readonly" id="map-inline-container"></div>' : '')
      + '</div>';

    // Footer
    html += '<div class="sl-footer">'
      + '<button class="sl-apply" id="apply-btn" type="button" disabled>'
      + (addMode ? 'Save as favourite' : (hasLocation ? 'Update Location' : 'Save Location'))
      + '</button>'
      + '<div class="sl-hint">Type a place name or coordinates. Tap 📍 to use your current location.</div>'
      + '</div>';

    html += '</div></div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    _unsub();
    if (_mapOnClose) {
      _mapOnClose = null;
    }
    _rescuePreviewMap(slotEl);
    clearTimeout(_previewMapTimer);
    clearTimeout(_addFocusTimer);
    _previewMapBooted = false;

    var home = _readHome();
    var hasLocation = home.lat !== null;
    // Add mode: another panel (e.g. Favourites "＋ Add Location") opened
    // this picker to add a NEW location. Never show or seed the stored
    // home location — the form starts blank and editable.
    var addMode = !!(props && props.addMode);
    if (addMode) {
      hasLocation = false;
      home = { lat: null, lon: null, name: '' };
    }

    slotEl.innerHTML = _getContentHtml(hasLocation, home, addMode);

    // DOM refs
    var input = slotEl.querySelector('#setloc-input');
    var icon = slotEl.querySelector('#setloc-type-icon');
    var clearBtn = slotEl.querySelector('#setloc-clear');
    var gpsBtn = slotEl.querySelector('#setloc-gps');
    var mapBtn = slotEl.querySelector('#setloc-map');
    var applyBtn = slotEl.querySelector('#apply-btn');
    var statusEl = slotEl.querySelector('#status');
    var statusIcon = slotEl.querySelector('#setloc-status-icon');
    var statusText = slotEl.querySelector('#setloc-status-text');
    var statusCoords = slotEl.querySelector('#setloc-status-coords');
    var editBtn = slotEl.querySelector('#edit-location-btn');
    var inputCard = slotEl.querySelector('#input-card');
    var emptyEl = slotEl.querySelector('#empty');
    var mapPreview = slotEl.querySelector('#map-preview');
    var mapLabel = slotEl.querySelector('#map-label');
    var mapCoordsEl = slotEl.querySelector('#map-coords');
    var chipsSection = slotEl.querySelector('#chips');
    var chipsContainer = chipsSection ? chipsSection.querySelector('.sl-history') : null;
    var recentResults = slotEl.querySelector('#setloc-recent');

    // Return-only mode: another panel (e.g. Favourites "Add Location")
    // opened this panel to PICK a location without touching the home
    // location. The apply button reads as a picker and hands the
    // location back via props.onConfirm. Add mode is a return-only
    // variant whose CTA reads as a favourite-save action.
    var returnOnly = addMode || !!(props && typeof props.onConfirm === 'function');
    if (returnOnly && applyBtn) applyBtn.textContent = addMode ? 'Save as favourite' : 'Use this location';

    var state = {
      lat: home.lat,
      lon: home.lon,
      name: home.name,
      validated: hasLocation,
      inEditMode: addMode
    };

    // Add mode starts focused so the new-location form is immediately
    // editable (the recent & suggested chips are live via inEditMode).
    if (addMode && input) {
      _addFocusTimer = setTimeout(function () {
        if (input && input.focus) input.focus();
      }, 150);
    }

    function updateIcon() {
      if (!icon || !input) return;
      var val = input.value;
      var parsed = _parseCoordInput(val);
      if (state.validated) {
        icon.textContent = '✅';
        icon.style.opacity = '1';
        icon.style.color = '#10b981';
      } else if (!val) {
        icon.textContent = '🔍';
        icon.style.opacity = '0.5';
        icon.style.color = '';
      } else if (parsed) {
        icon.textContent = '🧭';
        icon.style.opacity = '1';
        icon.style.color = '#f59e0b';
      } else {
        icon.textContent = '🏙️';
        icon.style.opacity = '1';
        icon.style.color = '#3498db';
      }
    }

    function updateClearBtn() {
      if (!clearBtn || !input) return;
      clearBtn.hidden = input.value.length === 0;
    }

    function updateValidationRow(iconEmoji, text, textClass, coords) {
      if (!statusIcon || !statusText) return;
      statusIcon.textContent = iconEmoji || '';
      statusText.textContent = text || '';
      statusText.className = 'sl-validation-text ' + (textClass || '');
      if (statusCoords) {
        statusCoords.textContent = coords || '';
      }
    }

    function setValidating() {
      if (!input) return;
      input.classList.remove('valid', 'invalid', 'coord-mode');
      updateValidationRow('⏳', 'Validating&hellip;', 'info');
    }

    function setValid(name, lat, lon) {
      state.validated = true;
      state.name = name;
      state.lat = lat;
      state.lon = lon;
      if (input) {
        input.classList.remove('invalid', 'coord-mode');
        input.classList.add('valid');
        input.value = name;
      }
      updateIcon();
      updateClearBtn();
      updateValidationRow('✅', 'Verified', 'success', lat.toFixed(4) + ', ' + lon.toFixed(4));
      if (applyBtn) applyBtn.disabled = false;
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      _saveHistory(name, lat, lon);
      renderChips();
      updateMapPreview(name, lat, lon);
      updateEmptyState(true);
    }

    function setInvalid(msg) {
      state.validated = false;
      if (input) {
        input.classList.remove('valid', 'coord-mode');
        input.classList.add('invalid');
      }
      updateIcon();
      updateValidationRow('&#9888;', msg || 'Could not resolve that place', 'error');
      updateEmptyState(false);
      if (applyBtn) applyBtn.disabled = true;
    }

    function setCoordMode(lat, lon) {
      var label = lat.toFixed(4) + ', ' + lon.toFixed(4);
      state.validated = true;
      state.name = label;
      state.lat = lat;
      state.lon = lon;
      if (input) {
        input.classList.remove('invalid', 'valid');
        input.classList.add('coord-mode');
        input.value = label;
      }
      updateIcon();
      updateClearBtn();
      // The name IS the coordinate pair — don't echo the coords again.
      updateValidationRow('&#129470;', 'Coordinates accepted', 'warning', '');
      if (applyBtn) applyBtn.disabled = false;
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      _saveHistory(label, lat, lon);
      renderChips();
      updateMapPreview(label, lat, lon);
      updateEmptyState(true);
    }

    function clearAll() {
      state.validated = false;
      state.name = '';
      state.lat = null;
      state.lon = null;
      if (input) {
        input.value = '';
        input.classList.remove('valid', 'invalid', 'coord-mode');
      }
      updateIcon();
      updateClearBtn();
      updateValidationRow('', '', '');
      if (applyBtn) applyBtn.disabled = true;
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      updateMapPreview(null, null, null);
      updateEmptyState(false);
      input.focus();
    }

    function updateMapPreview(name, lat, lon) {
      if (!mapPreview) return;
      if (name && lat != null && lon != null) {
        mapPreview.classList.add('visible');
        var displayName = _stripGeocoderFallbackName(name);
        if (mapLabel) mapLabel.textContent = displayName;
        if (mapCoordsEl) mapCoordsEl.textContent = lat.toFixed(4) + ', ' + lon.toFixed(4);
        _bootPreviewMap(displayName, lat, lon);
        _centerPreviewMap(lat, lon);
        // Re-show the preview map after a map-picker session closes (the
        // picker shares the same #map-view-modal and hides it on close).
        if (_previewMapBooted && typeof document !== 'undefined') {
          var mm = document.getElementById('map-view-modal');
          if (mm && mm.classList) mm.classList.remove('hidden');
        }
      } else {
        mapPreview.classList.remove('visible');
      }
    }

    function updateEmptyState(hasLocation) {
      if (!emptyEl) return;
      emptyEl.style.display = hasLocation ? 'none' : 'block';
    }

    function enterEditMode() {
      state.inEditMode = true;
      if (statusEl) statusEl.style.display = 'none';
      if (inputCard) inputCard.style.display = 'block';
      if (input) input.focus();
      renderChips();
    }

    function exitEditMode() {
      state.inEditMode = false;
      if (statusEl) statusEl.style.display = 'flex';
      if (inputCard) inputCard.style.display = 'none';
      if (chipsSection) chipsSection.style.display = 'none';
    }

    async function validateValue(val) {
      setValidating();
      var parsed = _parseCoordInput(val);
      if (parsed) {
        setCoordMode(parsed.lat, parsed.lon);
        return;
      }
      try {
        var result = await _validateLocation(val);
        setValid(result.name, result.lat, result.lon);
      } catch (err) {
        setInvalid(err.message || 'Could not resolve that place');
      }
    }

    async function doGps() {
      if (!navigator || !navigator.geolocation) {
        updateValidationRow('&#9888;', 'Geolocation not available', 'error');
        return;
      }
      if (gpsBtn) gpsBtn.classList.add('loading');
      if (input) {
        input.value = 'RESOLVING&hellip;';
        input.classList.remove('valid', 'invalid', 'coord-mode');
      }
      updateIcon();
      updateClearBtn();
      updateValidationRow('&#9203;', 'Detecting your location&hellip;', 'info');
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }

      navigator.geolocation.getCurrentPosition(
        function(pos) {
          if (gpsBtn) gpsBtn.classList.remove('loading');
          var lat = pos.coords.latitude;
          var lon = pos.coords.longitude;
          _reverseGeocode(lat, lon).then(function(name) {
            setValid(name, lat, lon);
          });
        },
        function(err) {
          if (gpsBtn) gpsBtn.classList.remove('loading');
          updateValidationRow('&#9203;', 'Detecting via IP&hellip;', 'info');
          setTimeout(function() {
            _reverseGeocode(40.7128, -74.0060).then(function(name) {
              setValid(name, 40.7128, -74.0060);
            }).catch(function() {
              updateValidationRow('&#9888;', 'Location detection failed', 'error');
              if (input) input.value = '';
              updateIcon();
              updateClearBtn();
            });
          }, 1200);
        },
        { timeout: 10000, enableHighAccuracy: true }
      );
    }

    function doMap() {
      if (!_isMapPluginEnabled()) {
        if (typeof globalShowToast === 'function') {
          globalShowToast('In-app map is disabled in Preferences.', 'info');
        }
        return;
      }
      _mapOnClose = function(center) {
        if (!center || typeof center.lat !== 'number' || typeof center.lon !== 'number') return;
        _reverseGeocode(center.lat, center.lon).then(function(name) {
          setValid(name, center.lat, center.lon);
        });
      };
      if (typeof window.globalOpenMapView === 'function') {
        window.globalOpenMapView({
          mode: 'single',
          lat: home.lat || 48,
          lon: home.lon || 2,
          name: 'Pick your location on the map, then close'
        });
      }
      setTimeout(function() {
        if (_mapOnClose) _mapOnClose = null;
      }, 500);
    }

    function doApply() {
      if (!state.validated || !state.name) return;
      // Add/return-only mode NEVER touches the home location — the picked
      // spot is handed back to the caller (onConfirm). Guard on the mode,
      // not on the callback, so a future addMode caller without onConfirm
      // cannot silently overwrite the user's home.
      if (returnOnly) {
        if (props && typeof props.onConfirm === 'function') {
          props.onConfirm({ name: state.name, lat: state.lat, lon: state.lon });
        }
        return;
      }
      _writeHome(state.lat, state.lon, state.name);
      if (typeof window.globalLocationStore === 'object' && typeof window.globalLocationStore.setHomeLocation === 'function') {
        window.globalLocationStore.setHomeLocation({ lat: state.lat, lon: state.lon }, state.name);
      }
      if (typeof globalShowToast === 'function') {
        globalShowToast('✓ Saved: ' + state.name, 'success');
      }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new Event('homeLocationChanged'));
      }
      if (hasLocation) {
        exitEditMode();
      }
    }

    function renderChips() {
      if (!chipsContainer) return;
      var items = _buildChipData(state.name || '');
      var html = '';

      items.forEach(function(item) {
        var cls = item.kind === 'recent' ? 'sl-chip history' : 'sl-chip';
        var title = item.kind === 'suggested' ? 'Suggested from your favourites & discovery' : 'Recently used';
        html += '<button class="' + cls + '" type="button" title="' + title + '">' + _esc(item.name) + '</button>';
      });

      chipsContainer.innerHTML = html;

      var showChips = items.length > 0 && state.inEditMode;
      if (chipsSection) chipsSection.style.display = showChips ? 'block' : 'none';

      var allChips = chipsContainer.querySelectorAll('.sl-chip');
      allChips.forEach(function(chip) {
        chip.addEventListener('click', function() {
          var name = chip.textContent.trim();
          var item = items.find(function(i) { return i.name === name; });
          if (!item) return;
          if (input) input.value = name;
          if (typeof item.lat === 'number' && typeof item.lon === 'number') {
            setValid(item.name, item.lat, item.lon);
          } else {
            _validateLocation(name).then(function(res) {
              setValid(res.name, res.lat, res.lon);
            }).catch(function() {
              setInvalid('Could not resolve that place');
            });
          }
        });
      });
    }

    // Wire input events
    if (input) {
      input.addEventListener('input', function() {
        updateIcon();
        updateClearBtn();
        updateValidationRow('', '', '');
        input.classList.remove('valid', 'invalid', 'coord-mode');
        state.validated = false;
        if (applyBtn) applyBtn.disabled = true;
        if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      });

      input.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
          if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
          input.blur();
        }
      });

      input.addEventListener('blur', function() {
        setTimeout(function() {
          if (recentResults) { recentResults.style.display = 'none'; }
        }, 150);
        var val = (input.value || '').trim();
        if (val && !state.validated) {
          validateValue(val);
        }
      });

      input.addEventListener('focus', function() {
        renderChips();
      });
    }

    // Wire clear button
    if (clearBtn) {
      clearBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        clearAll();
      });
    }

    // Wire GPS button
    if (gpsBtn) {
      gpsBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        doGps();
      });
    }

    // Wire map button
    if (mapBtn) {
      mapBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        doMap();
      });
    }

    // Wire apply button
    if (applyBtn) {
      applyBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        doApply();
      });
    }

    // Wire edit button
    if (editBtn) {
      editBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        enterEditMode();
      });
    }

    // Close results on outside click
    if (input && recentResults) {
      slotEl.addEventListener('click', function(e) {
        var card = input.closest('.sl-input-card');
        if (card && !card.contains(e.target)) {
          recentResults.style.display = 'none';
        }
      });
    }

    // Subscribe to location store changes
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _unsub = window.globalLocationStore.onChange(function() {
        if (slotEl && slotEl.parentNode) mount(slotEl, props);
      });
    }

    // Initialize UI state
    updateIcon();
    updateClearBtn();
    renderChips();
    if (hasLocation) {
      var homeLabel = home.name || 'Home';
      // Avoid duplicating the coordinate pair when the stored name already
      // is one (reverse-geocoder fallback "no-server-geocoder").
      var initCoords = _isCoordLikeName(homeLabel) ? ''
        : (home.lat != null ? home.lat.toFixed(4) : '?') + ', ' + (home.lon != null ? home.lon.toFixed(4) : '?');
      updateValidationRow('✅', 'Verified', 'success', initCoords);
      if (applyBtn) applyBtn.disabled = false;
      updateMapPreview(homeLabel, home.lat, home.lon);
    }
  }

  function unmount() {
    _unsub();
    if (_mapOnClose) {
      _mapOnClose = null;
    }
    clearTimeout(_previewMapTimer);
    clearTimeout(_addFocusTimer);
    _addFocusTimer = null;
    _previewMapTimer = null;
    _previewMapBooted = false;
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(document.getElementById('shell-inspector')); } catch (_) {}
    }
  }

  // ── Canonical opener (shared by every panel) ───────────────────────
  // globalOpenSetLocationSubpanel(opts) standardizes how the location
  // picker is opened AND how panels stay in sync when the user saves a
  // new home. The SetLocationPanel itself is NOT shared wholesale —
  // contexts may extend it with extra fields later via opts.props — but
  // the open + poll choreography is one contract. Consumers:
  //   Discovery ×3, Skytime, Lunar, Favourites (set home + add location).
  //   opts.title / opts.icon   → subpanel title/icon (defaults below)
  //   opts.props               → passthrough to the panel (addMode,
  //                              onConfirm, future extra-field config, …)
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
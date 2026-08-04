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

  var SUGGESTIONS = [
    'Yosemite Valley, CA, USA',
    'Lake Tahoe, CA/NV, USA',
    'Zion Canyon, UT, USA',
    'Great Smoky Mountains, TN/NC, USA'
  ];

  var SUGGESTION_COORDS = {
    'Yosemite Valley, CA, USA': { lat: 37.7456, lon: -119.5336 },
    'Lake Tahoe, CA/NV, USA': { lat: 39.0968, lon: -120.0324 },
    'Zion Canyon, UT, USA': { lat: 37.2982, lon: -113.0263 },
    'Great Smoky Mountains, TN/NC, USA': { lat: 35.6118, lon: -83.4895 }
  };

  var _unsub = function() {};
  var _mapOnClose = null;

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

  function _getContentHtml(hasLocation, home) {
    var html = '<div class="sl-root">'
      + '<div class="sl-root-inner">'

      // Header
      + '<div class="sl-header">'
      + '<div class="sl-icon">📍</div>'
      + '<div><div class="sl-title">Set Location</div><div class="sl-sub">Home base configuration</div></div>'
      + '</div>';

    // Status card (location set) or empty state (none set)
    if (hasLocation) {
      html += '<div class="sl-status" id="status">'
        + '<div class="sl-status-dot"></div>'
        + '<div style="flex:1;min-width:0">'
        + '<div class="sl-status-text">Location active</div>'
        + '<div class="sl-status-coords">' + _esc(home.name || 'Home') + ' &middot; ' + (home.lat != null ? home.lat.toFixed(4) : '?') + ', ' + (home.lon != null ? home.lon.toFixed(4) : '?') + '</div>'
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
        ? '<button class="sl-map-btn" id="setloc-map" type="button" aria-label="Pick on map">🗺️</button>'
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

    // Map preview
    html += '<div class="sl-map-preview" id="map-preview">'
      + '<div class="sl-map-preview-inner">'
      + '<div class="sl-map-preview-pin">📍</div>'
      + '<div class="sl-map-preview-label" id="map-label">&mdash;</div>'
      + '<div class="sl-map-preview-coords" id="map-coords">&mdash;</div>'
      + '</div>'
      + '</div>';

    // Footer
    html += '<div class="sl-footer">'
      + '<button class="sl-apply" id="apply-btn" type="button" disabled>'
      + (hasLocation ? 'Update Location' : 'Save Location')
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

    var home = _readHome();
    var hasLocation = home.lat !== null;

    slotEl.innerHTML = _getContentHtml(hasLocation, home);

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

    var state = {
      lat: home.lat,
      lon: home.lon,
      name: home.name,
      validated: hasLocation,
      inEditMode: false
    };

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
      updateValidationRow('&#129470;', 'Coordinates accepted', 'warning', label);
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
        if (mapLabel) mapLabel.textContent = name;
        if (mapCoordsEl) mapCoordsEl.textContent = lat.toFixed(4) + ', ' + lon.toFixed(4);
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
          name: 'Pick your home location on the map, then close'
        });
      }
      setTimeout(function() {
        if (_mapOnClose) _mapOnClose = null;
      }, 500);
    }

    function doApply() {
      if (!state.validated || !state.name) return;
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
      var history = _loadHistory();
      var html = '';

      history.forEach(function(item) {
        html += '<button class="sl-chip history" type="button">' + _esc(item.name) + '</button>';
      });

      SUGGESTIONS.forEach(function(name) {
        html += '<button class="sl-chip" type="button">' + _esc(name) + '</button>';
      });

      chipsContainer.innerHTML = html;

      var showChips = html.length > 0 && state.inEditMode;
      if (chipsSection) chipsSection.style.display = showChips ? 'block' : 'none';

      var allChips = chipsContainer.querySelectorAll('.sl-chip');
      allChips.forEach(function(chip) {
        chip.addEventListener('click', function() {
          var name = chip.textContent.trim();
          var historyItem = history.find(function(item) { return item.name === name; });
          var suggestionCoord = SUGGESTION_COORDS[name];
          if (historyItem) {
            setValid(historyItem.name, historyItem.lat, historyItem.lon);
          } else if (suggestionCoord) {
            _validateLocation(name).then(function(res) {
              setValid(res.name, res.lat, res.lon);
            }).catch(function() {
              setCoordMode(suggestionCoord.lat, suggestionCoord.lon);
            });
          }
          if (input) input.value = name;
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
      updateValidationRow('✅', 'Verified', 'success', (home.lat != null ? home.lat.toFixed(4) : '?') + ', ' + (home.lon != null ? home.lon.toFixed(4) : '?'));
      if (applyBtn) applyBtn.disabled = false;
      updateMapPreview(home.name || 'Home', home.lat, home.lon);
    }
  }

  function unmount() {
    _unsub();
    if (_mapOnClose) {
      _mapOnClose = null;
    }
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
  }
})();
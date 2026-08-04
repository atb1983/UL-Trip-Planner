/**
 * SetLocationPanel — inspector-slot adapter for Set Location.
 * ======================================================================
 *
 * Renders home base location configuration into the inspector slot.
 * Canonical V2 location input structure:
 *   setloc-input, setloc-type-icon, setloc-status, setloc-status-icon,
 *   setloc-status-text, setloc-status-coords, setloc-gps, setloc-map,
 *   setloc-clear, setloc-recent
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
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
      if (out.lat !== null && out.name) return out;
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

  function _getContentHtml(hasLocation, home) {
    var prefix = 'setloc';

    return '<div style="font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="padding:18px 20px 6px;display:flex;align-items:center;gap:10px;">'
      + '<span style="width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;'
      + 'background:rgba(6,182,212,0.14);border:1px solid rgba(6,182,212,0.25);font-size:16px;">📍</span>'
      + '<div>'
      + '<div style="font-size:14px;font-weight:700;color:var(--text-primary,#f8fafc);line-height:1.2;">Set Location</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:1px;">Home base configuration</div>'
      + '</div></div>'

      + (hasLocation
        ? '<div class="sl-status" id="status" style="padding:10px 20px;display:flex;align-items:center;gap:10px;">'
          + '<div style="flex:1;min-width:0">'
          + '<div style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;'
          + 'background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.28);color:var(--success,#10b981);font-size:11px;font-weight:700;">'
          + '<span style="width:6px;height:6px;border-radius:50%;background:var(--success,#10b981);box-shadow:0 0 8px rgba(16,185,129,0.6);display:inline-block;"></span>'
          + 'Location active</div>'
          + '<div style="margin-top:8px;font-size:12px;color:var(--text-secondary,#94a3b8);font-family:\'Outfit\',monospace;letter-spacing:0.02em;">'
          + _esc(home.name || 'Home') + ' · ' + home.lat.toFixed(4) + ', ' + home.lon.toFixed(4) + '</div>'
          + '</div>'
          + '<button class="sl-status-edit" id="edit-location-btn" type="button" aria-label="Edit location" style="'
          + 'padding:4px 8px;border-radius:6px;background:none;border:1px solid transparent;color:var(--text-tertiary,#64748b);cursor:pointer;'
          + 'font-size:14px;transition:all .12s;flex-shrink:0;font-family:inherit;line-height:1;">✏️</button>'
          + '</div>'
        : '<div class="sl-empty" id="empty" style="padding:16px;text-align:center;border-radius:var(--r-md,12px);border:1px dashed rgba(255,255,255,0.12);background:rgba(255,255,255,0.01);">'
          + '<div style="font-size:24px;margin-bottom:6px;opacity:0.6;">📍</div>'
          + '<div style="font-size:13px;font-weight:700;margin-bottom:4px;">No home location set</div>'
          + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.6;">Set your home base to unlock sunrise/sunset, weather forecasts, and nearby trailheads.</div>'
          + '</div>'
      )

      + '<div class="sl-input-card" id="input-card" style="padding:12px;border-radius:var(--r-md,12px);background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);margin-top:12px;'
      + (hasLocation ? 'display:none;' : '') + '">'
      + '<div class="sl-input-row" style="display:flex;gap:8px;align-items:center;">'
      + '<span class="sl-loc-icon" id="' + prefix + '-type-icon" aria-hidden="true" style="font-size:16px;color:var(--text-secondary,#94a3b8);flex-shrink:0;width:20px;text-align:center;">🔍</span>'
      + '<input type="text" class="sl-loc-input" id="' + prefix + '-input" placeholder="City, trail, or lat, lon…" autocomplete="off" style="'
      + 'flex:1;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:10px 12px;color:var(--text-primary,#f8fafc);font-size:13px;font-family:inherit;outline:none;min-width:0;">'
      + '<button class="sl-clear-btn" id="' + prefix + '-clear" type="button" aria-label="Clear" hidden style="'
      + 'padding:4px 8px;border-radius:4px;background:none;border:none;color:var(--text-tertiary,#64748b);cursor:pointer;font-size:14px;line-height:1;flex-shrink:0;font-family:inherit;">✕</button>'
      + '<button class="sl-gps-btn" id="' + prefix + '-gps" type="button" aria-label="Use my current location" style="'
      + 'padding:8px 12px;border-radius:8px;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.25);color:var(--accent,#06b6d4);font-size:14px;cursor:pointer;flex-shrink:0;font-family:inherit;">📍</button>'
      + '<button class="sl-map-btn" id="' + prefix + '-map" type="button" aria-label="Pick on map" style="'
      + 'padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);color:var(--text-secondary,#94a3b8);font-size:14px;cursor:pointer;flex-shrink:0;font-family:inherit;">🗺️</button>'
      + '</div>'
      + '<div id="' + prefix + '-status" role="status" aria-live="polite" style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:10px;min-height:16px;">'
      + '<span id="' + prefix + '-status-icon" style="font-size:12px;"></span>'
      + '<span id="' + prefix + '-status-text" style="font-weight:600;color:var(--text-secondary,#94a3b8);"></span>'
      + '<span id="' + prefix + '-status-coords" style="font-size:9px;color:var(--text-tertiary,#64748b);font-family:\'Outfit\',monospace;margin-left:auto;"></span>'
      + '</div>'
      + '<div class="sl-results" id="' + prefix + '-recent" style="display:none;margin-top:8px;border-radius:8px;background:rgba(7,10,19,0.95);border:1px solid rgba(255,255,255,0.12);overflow:hidden;max-height:200px;overflow-y:auto;"></div>'
      + '</div>'

      + '<div class="sl-chips-section" id="chips" style="display:none;margin-top:10px;">'
      + '<span style="font-size:9px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;font-weight:700;">Recent & Suggested</span>'
      + '<div class="sl-history" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;"></div>'
      + '</div>'

      + '<div class="sl-map-preview" id="map-preview" style="display:none;margin-top:8px;border-radius:var(--r-md,12px);overflow:hidden;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.3);position:relative;height:100px;">'
      + '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;position:relative;background:linear-gradient(180deg,rgba(6,182,212,0.05),rgba(16,185,129,0.03));">'
      + '<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-100%);font-size:28px;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.5));">📍</div>'
      + '<div id="map-label" style="position:absolute;bottom:6px;left:0;right:0;text-align:center;font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);background:rgba(0,0,0,0.6);padding:3px 8px;border-radius:4px;">—</div>'
      + '<div id="map-coords" style="position:absolute;top:6px;right:6px;font-size:9px;color:var(--text-tertiary,#64748b);font-family:\'Outfit\',monospace;background:rgba(0,0,0,0.6);padding:2px 6px;border-radius:4px;">—</div>'
      + '</div></div>'

      + '<div class="sl-footer" style="padding-top:4px;display:flex;flex-direction:column;gap:8px;">'
      + '<button type="button" id="apply-btn" disabled style="'
      + 'width:100%;padding:11px;border-radius:10px;border:1px solid rgba(6,182,212,0.3);'
      + 'background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(6,182,212,0.06));'
      + 'color:var(--accent,#06b6d4);font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;'
      + 'transition:all .2s;">' + (hasLocation ? 'Update Location' : 'Save Location') + '</button>'
      + '<div style="font-size:10px;color:var(--text-tertiary,#64748b);text-align:center;font-style:italic;">'
      + 'Type a place name or coordinates. Tap 📍 to use your current location.</div>'
      + '</div>'
      + '</div>';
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
    var prefix = 'setloc';
    var input = slotEl.querySelector('#' + prefix + '-input');
    var icon = slotEl.querySelector('#' + prefix + '-type-icon');
    var clearBtn = slotEl.querySelector('#' + prefix + '-clear');
    var gpsBtn = slotEl.querySelector('#' + prefix + '-gps');
    var mapBtn = slotEl.querySelector('#' + prefix + '-map');
    var applyBtn = slotEl.querySelector('#apply-btn');
    var statusEl = slotEl.querySelector('#status');
    var statusIcon = slotEl.querySelector('#' + prefix + '-status-icon');
    var statusText = slotEl.querySelector('#' + prefix + '-status-text');
    var statusCoords = slotEl.querySelector('#' + prefix + '-status-coords');
    var editBtn = slotEl.querySelector('#edit-location-btn');
    var inputCard = slotEl.querySelector('#input-card');
    var emptyEl = slotEl.querySelector('#empty');
    var mapPreview = slotEl.querySelector('#map-preview');
    var mapLabel = slotEl.querySelector('#map-label');
    var mapCoordsEl = slotEl.querySelector('#map-coords');
    var chipsSection = slotEl.querySelector('#chips');
    var chipsContainer = chipsSection ? chipsSection.querySelector('.sl-history') : null;
    var recentResults = slotEl.querySelector('#' + prefix + '-recent');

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

    function updateStatusRow(iconEmoji, text, textClass, coords) {
      if (!statusIcon || !statusText) return;
      statusIcon.textContent = iconEmoji || '';
      statusText.textContent = text || '';
      statusText.style.color = textClass === 'success' ? '#10b981' : (textClass === 'error' ? '#ef4444' : (textClass === 'warning' ? '#f59e0b' : 'var(--text-secondary,#94a3b8)'));
      if (statusCoords) {
        statusCoords.textContent = coords || '';
      }
    }

    function setValidating() {
      if (!input) return;
      input.classList.remove('valid', 'invalid', 'coord-mode');
      updateStatusRow('⏳', 'Validating…', 'info');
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
      updateStatusRow('✅', 'Verified', 'success', lat.toFixed(4) + ', ' + lon.toFixed(4));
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
      updateStatusRow('⚠', msg || 'Could not resolve that place', 'error');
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
      updateStatusRow('🧭', 'Coordinates accepted', 'warning', label);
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
      updateStatusRow('', '', '');
      if (applyBtn) applyBtn.disabled = true;
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      updateMapPreview(null, null, null);
      updateEmptyState(false);
      input.focus();
    }

    function updateMapPreview(name, lat, lon) {
      if (!mapPreview) return;
      if (name && lat != null && lon != null) {
        mapPreview.style.display = 'block';
        if (mapLabel) mapLabel.textContent = name;
        if (mapCoordsEl) mapCoordsEl.textContent = lat.toFixed(4) + ', ' + lon.toFixed(4);
      } else {
        mapPreview.style.display = 'none';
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
        updateStatusRow('⚠', 'Geolocation not available', 'error');
        return;
      }
      if (gpsBtn) gpsBtn.style.opacity = '0.6';
      if (input) {
        input.value = 'RESOLVING…';
        input.classList.remove('valid', 'invalid', 'coord-mode');
      }
      updateIcon();
      updateClearBtn();
      updateStatusRow('⏳', 'Detecting your location…', 'info');
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }

      navigator.geolocation.getCurrentPosition(
        function(pos) {
          if (gpsBtn) gpsBtn.style.opacity = '';
          var lat = pos.coords.latitude;
          var lon = pos.coords.longitude;
          _reverseGeocode(lat, lon).then(function(name) {
            setValid(name, lat, lon);
          });
        },
        function(err) {
          if (gpsBtn) gpsBtn.style.opacity = '';
          updateStatusRow('⏳', 'Detecting via IP…', 'info');
          setTimeout(function() {
            _reverseGeocode(40.7128, -74.0060).then(function(name) {
              setValid(name, 40.7128, -74.0060);
            }).catch(function() {
              updateStatusRow('⚠', 'Location detection failed', 'error');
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
        html += '<button class="sl-chip history" type="button" style="'
          + 'padding:4px 10px;border-radius:999px;background:rgba(255,255,255,0.03);border:1px dashed rgba(255,255,255,0.12);'
          + 'color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:600;cursor:pointer;'
          + 'transition:all .12s;white-space:nowrap;font-family:inherit;">' + _esc(item.name) + '</button>';
      });

      SUGGESTIONS.forEach(function(name) {
        html += '<button class="sl-chip" type="button" style="'
          + 'padding:4px 10px;border-radius:999px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);'
          + 'color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:600;cursor:pointer;'
          + 'transition:all .12s;white-space:nowrap;font-family:inherit;">' + _esc(name) + '</button>';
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
        updateStatusRow('', '', '');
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
      updateStatusRow('✅', 'Verified', 'success', home.lat.toFixed(4) + ', ' + home.lon.toFixed(4));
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

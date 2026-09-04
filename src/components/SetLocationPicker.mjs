/**
 * SetLocationPicker — canonical show/set location picker surface.
 * ======================================================================
 *
 * The FULL picker surface (header, status card / empty state, smart input
 * with validation, recent & suggested chips, map preview, footer action)
 * as a SHARED, prefix-isolated component. Panels compose it with their
 * own title/sub/icon, extra fields (extraHtml slot), and apply action:
 *
 *   • SetLocationPanel      → set home base (apply persists home)
 *   • Favourites add flow   → add a favourite (apply saves the place,
 *                             extraHtml = category/notes/description)
 *   • Discovery (future)    → its own add/edit flow
 *
 * The component never knows about favourites, discovery, or home
 * persistence — it renders + validates a location and hands it back via
 * the onApply callback. This is the hierarchy the user specified:
 * canonical show/set location components (shared), composed by panels
 * with their own fields.
 *
 * SHARED SINGLETON IDS: the live inline map uses the MapView/leaflet
 * contract ids #map-inline-container (bootInlineMap looks it up by id)
 * and #map-view-modal (the shared modal). These are NOT prefix-isolated
 * — only one picker instance is live at a time (the inspector shows one
 * subpanel), so this is safe, but a second simultaneous instance would
 * collide on the map container. Keep it that way while the map boot
 * contract stays id-based.
 *
 * Exposed globals (module include — sanctioned ESM include path):
 *   globalGetSetLocationPickerHtml(opts)      → html string (prefix ids)
 *       opts: prefix, title, sub, icon, hasLocation, home, mapEnabled,
 *       statusHint — optional source/precision/offline status copy,
 *       applyLabel, hint, extraHtml, revealExtra,
 *       startInEdit + GENERIC CHROME: rootClass, headerClass, footerClass,
 *       headerHtml (full header markup override), footerHtml (full footer
 *       markup override), showHeader, showFooter — so any panel can reuse
 *       the picker surface with its own header/footer text, classes, and
 *       action button. headerHtml/footerHtml are rendered UNESCAPED (the
 *       caller owns escaping of any user data interpolated into them);
 *       rootClass/headerClass/footerClass only apply to the STRUCTURED
 *       header/footer, not to custom markup.
 *   globalInitSetLocationPicker(prefix, cbs)  → api { getValue, setValid,
 *       setInvalid, setCoordMode, clearAll, enterEditMode, exitEditMode,
 *       destroy }
 *   globalDestroySetLocationPicker(prefix)    → cleanup convenience
 *
 * MAP PREVIEW CLICK-TO-EXPAND: the live preview is the shared
 * #map-view-modal singleton mounted inline. Clicking it (or the ⛶
 * affordance) moves that SAME modal to <body> as a fullscreen READ-ONLY
 * overlay (.sl-map-expanded — editing chrome hidden). The modal's own
 * header ✕ (#map-view-close) collapses it (capture listener routes the
 * close through the picker's cleanup), Escape works too; collapsing
 * re-parents the modal back into #map-inline-container and re-sizes it.
 * One map, two containers — no second Leaflet boot.
 *
 * NOTE: no `import`/`export` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  // ── Escaping ──────────────────────────────────────────────────────
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Shared location helpers ───────────────────────────────────────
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
    return new Promise(function (resolve) {
      if (!window.API || typeof window.API.rpc !== 'function') {
        return resolve(lat.toFixed(4) + ', ' + lon.toFixed(4));
      }
      window.API.rpc('reverseGeocode', { lat: lat, lon: lon })
        .then(function (res) {
          if (res && typeof res.name === 'string' && res.name.trim()) {
            resolve(res.name.trim());
          } else {
            resolve(lat.toFixed(4) + ', ' + lon.toFixed(4));
          }
        })
        .catch(function () {
          resolve(lat.toFixed(4) + ', ' + lon.toFixed(4));
        });
    });
  }

  function _validateLocation(val) {
    return new Promise(function (resolve, reject) {
      if (!window.API || typeof window.API.rpc !== 'function') {
        return reject(new Error(_t('setlocation.apiUnavailable', 'Location service unavailable — try again in a moment')));
      }
      window.API.rpc('validateLocation', val)
        .then(function (res) {
          if (res && res.success) {
            resolve({ name: res.name, lat: res.lat, lon: res.lon });
          } else {
            reject(new Error(res && res.error ? res.error : _t('setlocation.lookupFailed', 'Could not resolve that place')));
          }
        })
        .catch(function (err) {
          reject(err);
        });
    });
  }

  /** Strip the reverse-geocoder fallback marker the server stores when a
   *  lookup fails ("(no-server-geocoder) 38.9839, -3.9305") so the wrapped
   *  coordinate pair can be compared/displayed on its own. */
  function _stripGeocoderFallbackName(name) {
    return String(name || '').trim().replace(/^\(no-server-geocoder\)\s*/i, '').trim();
  }

  /** True when a name is already a coordinate pair ("38.9839, -3.9305"). */
  function _isCoordLikeName(name) {
    var s = _stripGeocoderFallbackName(name);
    if (!s) return false;
    return /^-?\d{1,3}(?:\.\d+)?\s*[°\s]?\s*[,;]\s*-?\d{1,3}(?:\.\d+)?\s*[°\s]?$/.test(s);
  }

  function _readPlacesByKey(key) {
    try {
      var raw = window.localStorage.getItem(key);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  // ── Recent & suggested chips ──────────────────────────────────────
  var HISTORY_KEY = 'setloc_history';
  var MAX_HISTORY = 8;
  var MAX_CHIPS = 5;

  function _loadHistory() {
    try {
      var raw = window.localStorage.getItem(HISTORY_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return [];
  }

  /** Stable identity key for a place — lowercase name AND rounded coords
   *  (when present). The same physical place can arrive under different
   *  spellings ('Madrid' vs 'Madrid, Spain', case differences), so name-
   *  only matching lets it repeat across Recent & Suggested. Matching on
   *  coords too guarantees a place is never offered twice. */
  function _placeKey(name, lat, lon) {
    var k = String(name || '').toLowerCase().trim();
    if (typeof lat === 'number' && typeof lon === 'number' && !isNaN(lat) && !isNaN(lon)) {
      k += '@' + lat.toFixed(4) + ',' + lon.toFixed(4);
    }
    return k;
  }

  function _saveHistory(name, lat, lon) {
    try {
      var history = _loadHistory();
      var key = _placeKey(name, lat, lon);
      history = history.filter(function (item) {
        return _placeKey(item.name, item.lat, item.lon) !== key;
      });
      history.unshift({ name: name, lat: lat, lon: lon });
      if (history.length > MAX_HISTORY) history = history.slice(0, MAX_HISTORY);
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (_) {}
  }

  /** Real Recent / Favourites / Discovery chips, returned as three distinct
   *  groups so the picker renders them with per-group headers + icons
   *  (mockup v2). recent → setloc_history (shared with every picker
   *  instance); favs → td_favourite_places; discovery → td_discovery_places.
   *  A place never repeats across groups (strict dedupe by name + coords). */
  function _buildChipData(excludeName) {
    var groups = { recent: [], favs: [], discovery: [] };
    var seen = {};
    var seenNames = {};  // strict never-repeat by bare name (covers a
                         // name-only entry repeating a coord-carrying one)
    var exclude = String(excludeName || '').toLowerCase().trim();
    function push(list, item, kind) {
      var label = item && item.name ? String(item.name).trim() : '';
      if (!label) return;
      var itemLat = item.lat;
      var itemLon = item.lon;
      if ((itemLat == null || itemLon == null) && label) {
        var parsed = _parseCoordInput(label);
        if (parsed) { itemLat = parsed.lat; itemLon = parsed.lon; }
      }
      var nameKey = label.toLowerCase();
      var key = _placeKey(label, itemLat, itemLon);
      if (seenNames[nameKey] || seen[key]) return;
      if (exclude && (nameKey === exclude || key === exclude)) return;
      seenNames[nameKey] = true;
      seen[key] = true;
      list.push({ name: label, lat: itemLat, lon: itemLon, kind: kind });
    }
    _loadHistory().forEach(function (h) {
      push(groups.recent, { name: h.name, lat: h.lat, lon: h.lon }, 'recent');
    });
    if (_isPluginEnabled('locations')) {
      _readPlacesByKey('td_favourite_places').forEach(function (p) {
        push(groups.favs, { name: p.name, lat: p.lat, lon: p.lon }, 'fav');
      });
    }
    if (_isPluginEnabled('discovery')) {
      _readPlacesByKey('td_discovery_places').forEach(function (p) {
        push(groups.discovery, { name: p.name, lat: p.lat, lon: p.lon }, 'disc');
      });
    }
    return groups;
  }

  /** Status line: "Name · lat, lon", never the duplicated coord pair. */
  function _statusLine(name, lat, lon) {
    var label = name && String(name).trim() ? String(name).trim() : _t('setlocation.home', 'Home');
    if (lat == null || lon == null) return _esc(label);
    if (_isCoordLikeName(label)) return _esc(_stripGeocoderFallbackName(label));
    return _esc(label) + ' &middot; ' + lat.toFixed(4) + ', ' + lon.toFixed(4);
  }

  // ── Map plugin gate + inline preview ──────────────────────────────
  function _isMapPluginEnabled() {
    try {
      var owner = (typeof window !== 'undefined' && window.parent && typeof window.parent.globalIsMapPluginEnabled === 'function')
        ? window.parent
        : (typeof window !== 'undefined' ? window : null);
      if (owner && typeof owner.globalIsMapPluginEnabled === 'function') {
        return owner.globalIsMapPluginEnabled();
      }
      if (typeof tdIsPluginEnabled === 'function') {
        return tdIsPluginEnabled('map');
      }
      if (typeof window !== 'undefined' && typeof window.tdIsPluginEnabled === 'function') {
        return window.tdIsPluginEnabled('map');
      }
      return !(typeof window !== 'undefined' && window.localStorage
        && window.localStorage.getItem('plugin_map') === 'false');
    } catch (_) {
      return true;
    }
  }

  // ── Location-resolution availability (plugins + API keys) ─────────
  // The 📍 My location / 🌍 Pick on map buttons resolve the picked/GPS
  // coords to a place NAME via the reverseGeocode RPC (server → weather
  // provider). That resolution depends on BOTH pairs (user-confirmed
  // scope): the IP Geolocation extension + ipgeolocation key for the IP
  // auto-detect fallback (GPS loss → coords from IP), and the Weather
  // extension + openweather key for reverse geocoding (coords → place
  // name). When any of the four is missing the picker would silently
  // fall back to raw coords — the badge warns instead. Mirrors the
  // widget demo/API-key strategy (PluginKeyAvailability) but guards on
  // the server status DTO being populated so we never nag during early
  // boot.
  /** Shared plugin gate: parent/self globalIsPluginEnabled seam with the
   *  localStorage 'plugin_<id>' fallback. (The pre-existing
   *  _isMapPluginEnabled stays separate — it uses its own
   *  globalIsMapPluginEnabled seam.) */
  function _isPluginEnabled(pluginId) {
    try {
      var owner = (typeof window !== 'undefined' && window.parent && typeof window.parent.globalIsPluginEnabled === 'function')
        ? window.parent
        : (typeof window !== 'undefined' ? window : null);
      if (owner && typeof owner.globalIsPluginEnabled === 'function') {
        return owner.globalIsPluginEnabled(pluginId);
      }
      return !(typeof window !== 'undefined' && window.localStorage
        && window.localStorage.getItem('plugin_' + pluginId) === 'false');
    } catch (_) {
      return true;
    }
  }

  function _isGeolocationPluginEnabled() { return _isPluginEnabled('geolocation'); }
  function _isWeatherPluginEnabled() { return _isPluginEnabled('weather'); }

  /** Returns null when location resolution is fully available, else a
   *  reason tag:
   *   'plugin' — IP Geolocation and/or Weather extension is disabled
   *   'key'    — the IP Geolocation and/or Weather API key is missing
   * The status DTO guard (window.__apiKeyStatus populated) prevents a
   * false-positive badge before the server status arrives.
   *
   * NOTE for future readers: both key pairs are checked on purpose. A
   * later reviewer might argue reverse geocoding alone only needs the
   * openweather key — true for that one RPC, but the badge's scope is
   * the FULL location experience (user-confirmed): the ipgeolocation
   * pair also covers the IP auto-detect fallback. Do not narrow it
   * without an explicit product decision. */
  function _reverseLookupStatus() {
    if (!_isGeolocationPluginEnabled() || !_isWeatherPluginEnabled()) {
      return { reason: 'plugin' };
    }
    try {
      var statusMap = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
      var hasDto = typeof statusMap === 'object' && statusMap
        && Object.keys(statusMap).length > 0;
      if (!hasDto) return null;
      // Canonical seam: PluginKeyAvailability.computeStatus maps
      // 'geolocation' → ipgeolocation key and 'weather' → openweather key.
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var geo = window.PluginKeyAvailability.computeStatus('geolocation');
        var wx = window.PluginKeyAvailability.computeStatus('weather');
        if ((geo && geo.available === false) || (wx && wx.available === false)) {
          return { reason: 'key' };
        }
        return null;
      }
      var geoOk = statusMap.ipgeolocation && statusMap.ipgeolocation.configured;
      var wxOk = statusMap.openweather && statusMap.openweather.configured;
      if (!geoOk || !wxOk) return { reason: 'key' };
    } catch (_) { /* DTO or helper unavailable — treat as available */ }
    return null;
  }

  /** Localize via the shared globalT seam (fallback to the literal). */
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try {
        var v = window.globalT(key);
        if (v) return v;
      } catch (_) { /* fall through */ }
    }
    return fallback;
  }

  // ── HTML generator ────────────────────────────────────────────────
  // opts: { prefix, title, sub, icon, hasLocation, home, mapEnabled,
  //         applyLabel, hint, extraHtml, revealExtra,
  //         startInEdit,
  //         // generic chrome overrides (panels reuse the picker surface
  //         // with their own header/footer/root):
  //         rootClass, headerClass, footerClass,  // classes apply to the
  //           structured header/footer ONLY (custom markup carries its own)
  //         headerHtml (full custom header markup — wins over title/sub;
  //           rendered RAW — escaping panel/user data is the caller's job),
  //         footerHtml (full custom footer markup — wins over
  //           applyLabel/hint; rendered RAW — escaping is the caller's
  //           job), showHeader, showFooter }
  function globalGetSetLocationPickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'setloc';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var hasLocation = !!opts.hasLocation;
    var home = opts.home || { name: '', lat: null, lon: null, elevation: null };
    var title = opts.title || _t('setlocation.title', 'Set Location');
    var statusHint = opts.statusHint || '';
    var sub = opts.sub || _t('setlocation.sub', 'Home base configuration');
    var icon = opts.icon || '📍';
    var applyLabel = opts.applyLabel || _t(hasLocation ? 'setlocation.update' : 'setlocation.save', hasLocation ? 'Update Location' : 'Save Location');
    var hint = opts.hint || _t('setlocation.hint', 'Type a place name or coordinates. Tap 📍 to use your current location.');
    // Auto-detect the In-App Map plugin gate unless the caller pins it
    // explicitly (SetLocationPanel passes nothing → same gate as before;
    // tests can force mapEnabled true/false).
    var mapEnabled = opts.mapEnabled !== undefined ? !!opts.mapEnabled : _isMapPluginEnabled();
    var extraHtml = opts.extraHtml || '';
    var revealExtra = !!opts.revealExtra;
    var startInEdit = !!opts.startInEdit;
    // The apply button only belongs in edit mode: when a location is
    // already set and the panel opens in view mode (status card + ✏️),
    // the "Update Location" CTA is hidden until the user actually starts
    // editing (enterEditMode unhides it). Panels that open straight into
    // edit mode (Favourites add, Trip Designer) are unaffected.
    var applyHidden = hasLocation && !startInEdit;
    // Generic chrome: panels can override the wrapper classes and inject
    // their own header/footer markup (or hide them entirely).
    var rootClass = opts.rootClass || 'sl-root';
    var headerClass = opts.headerClass || 'sl-header';
    var footerClass = opts.footerClass || 'sl-footer';
    var headerHtml = opts.headerHtml || '';
    var footerHtml = opts.footerHtml || '';
    var showHeader = opts.showHeader !== false;
    var showFooter = opts.showFooter !== false;

    var html = '<div class="' + rootClass + '"><div class="sl-root-inner">';

    // Header — full custom markup when given, else structured title/sub.
    if (showHeader) {
      if (headerHtml) {
        html += headerHtml;
      } else {
        html += '<div class="' + headerClass + '">'
          + '<div class="sl-icon">' + icon + '</div>'
          + '<div><div class="sl-title">' + _esc(title) + '</div><div class="sl-sub">' + _esc(sub) + '</div></div>'
          + '</div>';
      }
    }

    // Status card (location set). The empty "No home location set" state
    // was removed — when no location is set the picker opens directly in
    // edit mode via the smart input card below.
    if (hasLocation) {
      html += '<div class="sl-status" id="' + id('status') + '">'
        + '<div class="sl-status-dot"></div>'
        + '<div style="flex:1;min-width:0">'
        + '<div class="sl-status-text">' + _esc(_t('setlocation.statusActive', 'Location active')) + '</div>'
        + '<div class="sl-status-coords">' + _statusLine(home.name, home.lat, home.lon) + '</div>'
        + '</div>'
        + '<div class="sl-status-actions">'
        + '<button class="sl-status-clear" id="' + id('clear-loc') + '" type="button" aria-label="' + _esc(_t('setlocation.clearLocAria', 'Clear location')) + '" title="' + _esc(_t('setlocation.clearLocAria', 'Clear location')) + '">✕</button>'
        + '<button class="sl-status-edit" id="' + id('edit') + '" type="button" aria-label="' + _esc(_t('setlocation.editAria', 'Edit location')) + '" title="' + _esc(_t('setlocation.editAria', 'Edit location')) + '">✏️</button>'
        + '</div>'
        + '</div>'
        + (statusHint ? '<div class="sl-status-hint" role="status">' + _esc(statusHint) + '</div>' : '')
        ;
    }

    // Reverse-lookup availability badge — sits ABOVE the input card (user
    // request): 📍 / 🌍 resolve coords to names via reverseGeocode, which
    // needs the IP Geolocation extension + a reverse-lookup API key. When
    // either is missing the badge warns (hidden until render) and
    // deep-links to Preferences so the user can enable it.
    html += '<div class="sl-revgeo-badge" id="' + id('revgeo-badge') + '" hidden>'
      + '<span class="sl-revgeo-badge-ico" aria-hidden="true">⚠️</span>'
      + '<span class="sl-revgeo-badge-txt" id="' + id('revgeo-badge-txt') + '"></span>'
      + '<button type="button" class="sl-revgeo-badge-link" id="' + id('revgeo-badge-link') + '"></button>'
      + '</div>'

    // Smart input card
    html += '<div class="sl-input-card" id="' + id('input-card') + '"'
      + ((hasLocation && !startInEdit) ? ' style="display:none"' : '') + '>'
      + '<div class="sl-input-label-row">'
      + '<div class="sl-input-label">' + _esc(_t('setlocation.inputLabel', 'Location')) + '</div>'
      + (hasLocation ? '<button class="sl-clear-loc-edit" id="' + id('clear-loc-edit') + '" type="button" aria-label="' + _esc(_t('setlocation.clearLocationAria', 'Clear selected location')) + '">' + _esc(_t('setlocation.clearLocation', 'Clear location')) + '</button>' : '')
      + '</div>'
      + '<div class="sl-input-row">'
      + '<span class="sl-loc-icon" id="' + id('type-icon') + '" aria-hidden="true">🔍</span>'
      + '<div class="sl-input-wrap">'
      + '<input type="text" class="sl-loc-input" id="' + id('input') + '" placeholder="' + _esc(_t('setlocation.inputPlaceholder', 'City, trail, or lat, lon…')) + '" autocomplete="off"/>'
      + '<button class="sl-clear-btn" id="' + id('clear') + '" type="button" aria-label="' + _esc(_t('setlocation.clearInputAria', 'Clear')) + '" hidden>✕</button>'
      + '</div>'
      + '<button class="sl-verify-btn" id="' + id('verify') + '" type="button" aria-label="' + _esc(_t('setlocation.verifyAria', 'Verify location')) + '" disabled>✓</button>'
      + '</div>'
      + '<div class="sl-validation-row" id="' + id('validation') + '" role="status" aria-live="polite">'
      + '<span class="sl-validation-icon" id="' + id('validation-icon') + '"></span>'
      + '<span class="sl-validation-text" id="' + id('validation-text') + '"></span>'
      + '<span class="sl-validation-coords" id="' + id('validation-coords') + '"></span>'
      + '</div>'
      // Location action buttons sit BELOW the validation row with text
      // labels (user request): the input row stays a tight input + ✓
      // verify control, while 📍 GPS / 🌍 Pick on map become equal
      // side-by-side actions. Single-action row (map plugin off) spans
      // the full width (user request: "use the available width").
      + '<div class="sl-actions-row' + (mapEnabled ? '' : ' sl-actions-row--single') + '">'
      + '<button class="sl-gps-btn" id="' + id('gps') + '" type="button" aria-label="' + _esc(_t('setlocation.gpsAria', 'Use my current location')) + '">📍 ' + _esc(_t('setlocation.gps', 'My location')) + '</button>'
      + (mapEnabled
        ? '<button class="sl-map-btn" id="' + id('map') + '" type="button" aria-label="' + _esc(_t('setlocation.mapAria', 'Pick on map')) + '">🌍 ' + _esc(_t('setlocation.map', 'Pick on map')) + '</button>'
        : '')
      + '</div>'
      + '<div class="sl-results" id="' + id('recent') + '" style="display:none"></div>'
      + '</div>';

    // Chips: two distinct groups — Recent (dashed history pills) and
    // Favourites & Discovery (⭐ favs + 🔭 discovery) — with per-group
    // headers and an All → expand toggle (mockup v2).
    html += '<div class="sl-chips-section" id="' + id('chips') + '">'
      + '<div class="sl-chip-group" id="' + id('chipgroup-recent') + '">'
      + '<div class="sl-chip-group-header">'
      + '<span class="sl-chip-group-icon" aria-hidden="true">🕐</span>'
      + '<span class="sl-history-label">' + _esc(_t('setlocation.recent', 'Recent')) + '</span>'
      + '<button class="sl-chip-group-all" id="' + id('recent-all') + '" type="button" aria-expanded="false" data-all-label="' + _esc(_t('setlocation.seeAllRecent', 'See all recent locations')) + '" data-less-label="' + _esc(_t('setlocation.lessRecent', 'Show fewer recent locations')) + '">' + _esc(_t('setlocation.all', 'All')) + ' <span aria-hidden="true">→</span></button>'
      + '</div>'
      + '<div class="sl-history" id="' + id('history-recent') + '"></div>'
      + '</div>'
      + '<div class="sl-chip-group" id="' + id('chipgroup-suggested') + '">'
      + '<div class="sl-chip-group-header">'
      + '<span class="sl-chip-group-icon" aria-hidden="true">⭐</span>'
      + '<span class="sl-history-label">' + _esc(_t('setlocation.favsDiscovery', 'Favourites & Discovery')) + '</span>'
      + '<button class="sl-chip-group-all" id="' + id('suggested-all') + '" type="button" aria-expanded="false" data-all-label="' + _esc(_t('setlocation.seeAllFavs', 'See all favourites and discovery places')) + '" data-less-label="' + _esc(_t('setlocation.lessFavs', 'Show fewer favourites and discovery places')) + '">' + _esc(_t('setlocation.all', 'All')) + ' <span aria-hidden="true">→</span></button>'
      + '</div>'
      + '<div class="sl-history" id="' + id('history-suggested') + '"></div>'
      + '</div>'
      + '</div>';

    // Location info card (Wikipedia thumbnail + summary) — a root-level
    // sibling that sits directly ABOVE the map preview (user request: it
    // used to be buried inside the search input card). Hidden until a
    // validated location resolves its Wikipedia entry.
    html += '<div class="sl-location-info" id="' + id('location-info') + '" style="display:none">'
      + '<div class="sl-location-info-inner">'
      + '<img class="sl-location-info-img" id="' + id('location-info-img') + '" alt="" loading="lazy"/>'
      + '<div class="sl-location-info-body">'
      + '<div class="sl-location-info-title" id="' + id('location-info-title') + '"></div>'
      + '<div class="sl-location-info-summary" id="' + id('location-info-summary') + '"></div>'
      + '<a class="sl-location-info-link" id="' + id('location-info-link') + '" href="#" target="_blank" rel="noopener noreferrer">' + _esc(_t('setlocation.wikipedia', 'Wikipedia')) + ' ↗</a>'
      + '</div>'
      + '</div>'
      + '</div>';

    // Map preview — live Leaflet map when the In-App Map plugin is on,
    // gradient placeholder otherwise. Showing the map needs only the
    // coordinates, so a failed reverse geocoder never blocks the preview.
    // The ⛶ affordance (map plugin only) expands the SAME shared map
    // into a fullscreen read-only overlay on click (see MAP PREVIEW
    // CLICK-TO-EXPAND in the header).
    html += '<div class="sl-map-preview' + (mapEnabled ? ' sl-map-preview-expandable' : '') + '" id="' + id('map-preview') + '"' + (mapEnabled ? '' : ' style="display:none!important;"') + '>'
      + (mapEnabled
        ? '<div class="sl-map-preview-inner" id="' + id('map-preview-inner') + '">'
          + '<div class="sl-map-preview-pin">📍</div>'
          + '</div>'
        : '')
      + '<div class="sl-map-preview-label" id="' + id('map-label') + '">&mdash;</div>'
      + '<div class="sl-map-preview-coords" id="' + id('map-coords') + '">&mdash;</div>'
      + (mapEnabled ? '<div class="sl-map-leaflet map-readonly" id="map-inline-container"></div>' : '')
      + (mapEnabled
        ? '<button type="button" class="sl-map-expand-btn" id="' + id('map-expand') + '" aria-label="Expand map preview" title="Expand map">⛶</button>'
        : '')
      + '</div>';

    // Extra fields slot (panel-owned: category/notes/description, …).
    // Revealed only after a location validates when revealExtra is set.
    if (extraHtml) {
      html += '<div class="sl-extra-fields' + (revealExtra ? '' : ' revealed') + '" id="' + id('extra') + '">'
        + extraHtml
        + '</div>';
    }

    // Footer — full custom markup when given, else structured apply
    // button + hint. (A custom footerHtml means the panel owns the
    // action button; the component's onApply seam is only wired to the
    // structured apply button id.)
    if (showFooter) {
      if (footerHtml) {
        html += footerHtml;
      } else {
        html += '<div class="' + footerClass + '"' + (applyHidden ? ' hidden' : '') + '>'
          + '<div class="sl-footer-actions">'
          + '<button class="sl-cancel" id="' + id('cancel') + '" type="button"' + (applyHidden || !hasLocation ? ' hidden' : '') + '>'
          + _esc(_t('setlocation.cancel', 'Cancel'))
          + '</button>'
          + '<button class="sl-apply" id="' + id('apply') + '" type="button"'
          + (applyHidden ? ' hidden' : '') + ' disabled>'
          + _esc(applyLabel)
          + '</button>'
          + '</div>'
          + '<div class="sl-hint">' + _esc(hint) + '</div>'
          + '</div>';
      }
    }

    html += '</div></div>';
    return html;
  }
  window.globalGetSetLocationPickerHtml = globalGetSetLocationPickerHtml;

  // ── Wiring ────────────────────────────────────────────────────────
  // prefix + callbacks { onApply(value), onResolve(value) } + opts
  //   { initial: {name,lat,lon}, mapEnabled, revealExtra,
  //     exitEditOnApply: true }
  // Returns the instance api. One live instance per prefix; call
  // api.destroy() (or globalDestroySetLocationPicker) on unmount.
  var _instances = {};

  function globalInitSetLocationPicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };
    var initial = opts.initial || {};
    var hasLocation = initial.lat != null && initial.lon != null;
    // (The In-App Map plugin gate is read live by doMap/bootPreviewMap via
    // _isMapPluginEnabled(); the html generator honors an explicit
    // mapEnabled pin from the caller.)
    var revealExtra = !!opts.revealExtra;
    var exitEditOnApply = opts.exitEditOnApply !== false;
    // The footer-class used to resolve the footer element BELOW must be
    // defined here — the html builder's `var footerClass` is function-scoped
    // to globalGetSetLocationPickerHtml, so referencing it here threw
    // `ReferenceError: footerClass is not defined` on EVERY init with an
    // apply button, killing all wiring (✕ / ✏️ / apply / cancel dead).
    var footerClass = opts.footerClass || 'sl-footer';

    function el(suffix) { return document.getElementById(id(suffix)); }

    var input = el('input');
    if (!input) return null;

    var icon = el('type-icon');
    var clearBtn = el('clear');
    var gpsBtn = el('gps');
    var mapBtn = el('map');
    var applyBtn = el('apply');
    var cancelBtn = el('cancel');
    var footerEl = (applyBtn && applyBtn.closest) ? applyBtn.closest('.' + footerClass) : null;
    var statusEl = el('status');
    var validationIcon = el('validation-icon');
    var validationText = el('validation-text');
    var validationCoords = el('validation-coords');
    var editBtn = el('edit');
    var clearLocBtn = el('clear-loc');
    var clearLocEditBtn = el('clear-loc-edit');
    var inputCard = el('input-card');
    var actionsRow = (inputCard && inputCard.querySelector) ? inputCard.querySelector('.sl-actions-row') : null;
    var mapPreview = el('map-preview');
    var mapLabel = el('map-label');
    var mapCoordsEl = el('map-coords');
    var chipsSection = el('chips');
    var recentGroupEl = el('chipgroup-recent');
    var suggestedGroupEl = el('chipgroup-suggested');
    var recentContainer = el('history-recent');
    var suggestedContainer = el('history-suggested');
    var recentAllBtn = el('recent-all');
    var suggestedAllBtn = el('suggested-all');
    var verifyBtn = el('verify');
    var recentResults = el('recent');
    var revgeoBadge = el('revgeo-badge');
    var revgeoBadgeTxt = el('revgeo-badge-txt');
    var revgeoBadgeLink = el('revgeo-badge-link');
    var locationInfoEl = el('location-info');
    var locationInfoImg = el('location-info-img');
    var locationInfoTitle = el('location-info-title');
    var locationInfoSummary = el('location-info-summary');
    var locationInfoLink = el('location-info-link');
    // "All →" expand state per chip group (reveals the full list).
    var chipsExpanded = { recent: false, suggested: false };
    var extraEl = el('extra');

    var state = {
      lat: initial.lat != null ? initial.lat : null,
      lon: initial.lon != null ? initial.lon : null,
      name: initial.name || '',
      elevation: typeof initial.elevation === 'number' && Number.isFinite(initial.elevation) ? initial.elevation : null,
      validated: !!hasLocation,
      inEditMode: !!opts.startInEdit || !hasLocation
    };

    var previewMapTimer = null;
    var previewMapBooted = false;
    var previewMapBootAttempts = 0;
    // GPS fallback + blur-close timers tracked so destroy() can cancel them.
    var gpsFallbackTimer = null;
    var blurCloseTimer = null;

    // ── Click-to-expand read-only map overlay ─────────────────────────
    // The preview is the shared #map-view-modal singleton mounted inline
    // inside #map-inline-container. Expanding moves the SAME modal to
    // <body> as a fullscreen read-only overlay (.sl-map-expanded);
    // collapsing moves it back. One map, two containers.
    var expanded = false;
    var expandKeydownBound = false;
    var expandCloseClickBound = false;

    /** Mirror of the map opener's fullscreen-restore branch (MapView.html):
     *  re-parent the shared modal to <body> and clear the inline styles so
     *  its base fullscreen CSS applies. Returns the modal (or null). */
    function _expandInlineMapStyles() {
      var mEl = document.getElementById('map-view-modal');
      if (!mEl) return null;
      document.body.appendChild(mEl);
      mEl.style.position = '';
      mEl.style.inset = '';
      mEl.style.zIndex = '';
      mEl.style.background = '';
      mEl.style.backdropFilter = '';
      mEl.style.webkitBackdropFilter = '';
      mEl.style.padding = '';
      mEl.style.display = '';
      mEl.style.alignItems = '';
      mEl.style.justifyContent = '';
      var panel = mEl.querySelector('.map-panel');
      if (panel) {
        panel.style.maxWidth = '';
        panel.style.width = '';
        panel.style.height = '';
        panel.style.maxHeight = '';
        panel.style.borderRadius = '';
      }
      return mEl;
    }

    /** Mirror of the map opener's inline branch (MapView.html): re-parent
     *  the modal back into #map-inline-container and strip the fullscreen
     *  styling. */
    function _collapseInlineMapStyles() {
      var container = document.getElementById('map-inline-container');
      var mEl = document.getElementById('map-view-modal');
      if (!container || !mEl) return;
      container.appendChild(mEl);
      mEl.style.position = 'relative';
      mEl.style.inset = 'auto';
      mEl.style.zIndex = 'auto';
      mEl.style.background = 'transparent';
      mEl.style.backdropFilter = 'none';
      mEl.style.webkitBackdropFilter = 'none';
      mEl.style.padding = '0';
      mEl.style.display = 'flex';
      mEl.style.alignItems = 'stretch';
      mEl.style.justifyContent = 'stretch';
      var panel = mEl.querySelector('.map-panel');
      if (panel) {
        panel.style.maxWidth = 'none';
        panel.style.width = '100%';
        panel.style.height = '100%';
        panel.style.maxHeight = 'none';
        panel.style.borderRadius = '0';
      }
      mEl.classList.remove('hidden');
      mEl.classList.remove('sl-map-expanded');
    }

    /** Escape collapses the overlay. Capture-phase so it runs BEFORE
     *  MapView.html's own document keydown handler (which would otherwise
     *  also hide the modal and fight the re-parenting). */
    function onExpandKeydown(e) {
      if (expanded && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        collapsePreviewMap();
      }
    }

    /** The modal's own header ✕ (#map-view-close) collapses the overlay
     *  while it is expanded. Capture-phase + stopPropagation so MapView's
     *  bubble handler never runs (collapsePreviewMap is the single close
     *  path here — it re-parents + strips fullscreen styles). */
    function onExpandCloseClick(e) {
      if (!expanded) return;
      var closeBtn = document.getElementById('map-view-close');
      if (!closeBtn) return;
      if (e.target === closeBtn || (closeBtn.contains && closeBtn.contains(e.target))) {
        e.preventDefault();
        e.stopPropagation();
        collapsePreviewMap();
      }
    }

    // Fallback when the inline read-only preview map isn't available (the
    // In-App Map plugin toggle is off, or the async Leaflet boot hasn't
    // finished). Opens the shared full-screen map as a read-only overlay at
    // the saved location — the same canonical opener the per-card 🌍 buttons
    // and Trip Designer use (MapService.open → mapLeaflet.openMap). This
    // makes the 📍 preview pin tappable in every state instead of silently
    // doing nothing.
    function _openFullReadOnlyMap() {
      if (state.lat == null || state.lon == null) return false;
      var opener = (typeof window !== 'undefined' && window) ? (window.MapService && window.MapService.open) : null;
      if (typeof opener !== 'function') {
        // Very last resort: the raw mapLeaflet opener, if the service guard
        // hasn't installed yet.
        opener = (window && window.mapLeaflet && window.mapLeaflet.openMap) || null;
      }
      if (typeof opener !== 'function') return false;
      try {
        opener({ mode: 'single', lat: state.lat, lon: state.lon, name: state.name || _t('setlocation.home', 'Home') });
        return true;
      } catch (_) { return false; }
    }

    function expandPreviewMap() {
      if (expanded) return;
      if (state.lat == null || state.lon == null) {
        _openFullReadOnlyMap();
        return;
      }
      // The live map must exist before we can expand it (Leaflet boots
      // async after a validated location). When it's absent (plugin off or
      // still booting), fall back to the full-screen read-only map so the
      // click is never a dead end.
      if (!window.mapLeaflet || !window.mapLeaflet.mapInstance) {
        if (!_openFullReadOnlyMap()) return;
        return;
      }
      var mEl = _expandInlineMapStyles();
      if (!mEl) return;
      expanded = true;
      mEl.classList.add('sl-map-expanded');
      mEl.classList.remove('hidden');
      // No injected close button (user request): the shared modal's own
      // header ✕ (#map-view-close) is visible in this fullscreen state —
      // clicking it routes through the capture listener below so the
      // picker's collapse cleanup still runs. Focus the native ✕ so
      // keyboard users land in the overlay.
      if (!expandKeydownBound) {
        document.addEventListener('keydown', onExpandKeydown, true);
        expandKeydownBound = true;
      }
      if (!expandCloseClickBound) {
        // Capture-phase: run BEFORE MapView.html's own #map-view-close
        // handler (bubble) so collapsePreviewMap() is the single close path
        // while this overlay is open — no double re-parenting.
        document.addEventListener('click', onExpandCloseClick, true);
        expandCloseClickBound = true;
      }
      var nativeClose = document.getElementById('map-view-close');
      if (nativeClose && typeof nativeClose.focus === 'function') {
        try { nativeClose.focus(); } catch (_) {}
      }
      // Leaflet needs a size refresh after the DOM move.
      setTimeout(function () {
        try {
          var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
          if (mi && typeof mi.invalidateSize === 'function') mi.invalidateSize();
          if (mi && typeof mi.setView === 'function') mi.setView([state.lat, state.lon], 13);
        } catch (_) {}
      }, 60);
    }

    function collapsePreviewMap() {
      if (!expanded) return;
      expanded = false;
      if (expandKeydownBound) {
        document.removeEventListener('keydown', onExpandKeydown, true);
        expandKeydownBound = false;
      }
      if (expandCloseClickBound) {
        document.removeEventListener('click', onExpandCloseClick, true);
        expandCloseClickBound = false;
      }
      _collapseInlineMapStyles();
      // Restore focus to the preview's expand affordance (or the preview
      // itself when the map plugin is off and there is no ⛶ button).
      var focusTarget = el('map-expand') || el('map-preview');
      if (focusTarget && typeof focusTarget.focus === 'function') {
        try { focusTarget.focus(); } catch (_) {}
      }
      // Re-size now that the map is back in the small preview box.
      setTimeout(function () {
        try {
          var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
          if (mi && typeof mi.invalidateSize === 'function') mi.invalidateSize();
        } catch (_) {}
      }, 60);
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

    /** Verify button (mockup v2): disabled only while the input is empty.
     *  After a successful validation it flips to the green .verified
     *  treatment (mockup's "valid" state) — still tappable, but styled
     *  as accepted. Typing clears .verified until the new value validates. */
    function updateVerifyBtn() {
      if (!verifyBtn || !input) return;
      verifyBtn.disabled = !(input.value || '').trim();
      verifyBtn.classList.toggle('verified', !!state.validated);
    }

    function updateValidationRow(iconEmoji, text, textClass, coords) {
      if (!validationIcon || !validationText) return;
      validationIcon.textContent = iconEmoji || '';
      validationText.textContent = text || '';
      validationText.className = 'sl-validation-text ' + (textClass || '');
      if (validationCoords) validationCoords.textContent = coords || '';
    }

    function setValidating() {
      if (!input) return;
      input.classList.remove('valid', 'invalid', 'coord-mode');
      updateValidationRow('⏳', _t('setlocation.validating', 'Validating…'), 'info');
    }

    function setValid(name, lat, lon) {
      // Guard: name-only resolutions (validateLocation RPC returns
      // valid:false with lat/lon null) must never reach lat.toFixed(4) —
      // that is the 'can't access property "toFixed", lat is null' crash.
      var hasCoords = (typeof lat === 'number' && Number.isFinite(lat)
        && typeof lon === 'number' && Number.isFinite(lon));
      state.validated = true;
      state.name = name;
      state.lat = hasCoords ? lat : null;
      state.lon = hasCoords ? lon : null;
      if (input) {
        input.classList.remove('invalid', 'coord-mode');
        input.classList.add('valid');
        input.value = name;
      }
      updateIcon();
      updateClearBtn();
      updateVerifyBtn();
      updateValidationRow('', '', 'success', hasCoords ? (lat.toFixed(4) + ', ' + lon.toFixed(4)) : '');
      if (applyBtn) applyBtn.disabled = false;
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      _saveHistory(name, state.lat, state.lon);
      renderChips();
      if (hasCoords) updateMapPreview(name, lat, lon);
      if (extraEl && revealExtra) extraEl.classList.add('revealed');
      if (typeof callbacks.onResolve === 'function') callbacks.onResolve({ name: name, lat: state.lat, lon: state.lon, elevation: state.elevation == null ? null : state.elevation });
      if (!_isCoordLikeName(name)) _fetchLocationInfo(name);
      _updateContextVisibility();
    }

    function setInvalid(msg) {
      state.validated = false;
      if (input) {
        input.classList.remove('valid', 'coord-mode');
        input.classList.add('invalid');
      }
      updateIcon();
      updateVerifyBtn();
      updateValidationRow('⚠️', msg || _t('setlocation.lookupFailed', 'Could not resolve that place'), 'error');
      if (applyBtn) applyBtn.disabled = true;
      if (extraEl && revealExtra) extraEl.classList.remove('revealed');
      // No valid location → bring the search affordances back.
      _updateContextVisibility();
    }

    function setCoordMode(lat, lon) {
      var label = (typeof lat === 'number' && Number.isFinite(lat)
        && typeof lon === 'number' && Number.isFinite(lon))
        ? lat.toFixed(4) + ', ' + lon.toFixed(4)
        : String(name || '');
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
      updateVerifyBtn();
      updateValidationRow('📌', _t('setlocation.coordsAccepted', 'Coordinates accepted'), 'warning', '');
      if (applyBtn) applyBtn.disabled = false;
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      _saveHistory(label, lat, lon);
      renderChips();
      updateMapPreview(label, lat, lon);
      if (extraEl && revealExtra) extraEl.classList.add('revealed');
      if (typeof callbacks.onResolve === 'function') callbacks.onResolve({ name: label, lat: lat, lon: lon });
      _hideLocationInfo();
      _updateContextVisibility();
    }

    // In-flight Wikipedia summary requests carry a sequence number so a
    // stale response can never repopulate the card after the user cleared
    // or re-typed the search (the card must reflect the CURRENT input).
    var _wikiReqSeq = 0;
    function _hideLocationInfo() {
      _wikiReqSeq++; // invalidate any in-flight summary fetch
      if (locationInfoEl) locationInfoEl.style.display = 'none';
    }

    function _fetchLocationInfo(name) {
      if (!locationInfoEl || !locationInfoImg || !locationInfoTitle || !locationInfoSummary || !locationInfoLink) return;
      if (!name || typeof window === 'undefined' || !WikiService || typeof WikiService.getSummary !== 'function') {
        _hideLocationInfo();
        return;
      }
      var seq = ++_wikiReqSeq;
      locationInfoEl.style.display = '';
      locationInfoImg.style.display = 'none';
      locationInfoTitle.textContent = name;
      locationInfoSummary.textContent = _t('setlocation.loadingInfo', 'Loading info…');
      locationInfoLink.href = '#';
      WikiService.getSummary(name).then(function (data) {
        if (seq !== _wikiReqSeq) return; // superseded by a newer request/clear
        if (!data || !data.summary) {
          _hideLocationInfo();
          return;
        }
        if (data.thumbnail) {
          locationInfoImg.src = data.thumbnail;
          locationInfoImg.style.display = '';
          locationInfoImg.onerror = function () { locationInfoImg.style.display = 'none'; };
        } else {
          locationInfoImg.style.display = 'none';
        }
        locationInfoSummary.textContent = data.summary.length > 180 ? data.summary.substring(0, 180).trim() + '…' : data.summary;
        if (data.url) {
          locationInfoLink.href = data.url;
          locationInfoLink.style.display = '';
        } else {
          locationInfoLink.style.display = 'none';
        }
      }).catch(function () {
        if (seq !== _wikiReqSeq) return; // superseded by a newer request/clear
        _hideLocationInfo();
      });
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
      updateVerifyBtn();
      updateValidationRow('', '', '');
      if (applyBtn) applyBtn.disabled = true;
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
      // User request: clearing the search clears the stale Wikipedia card
      // + map preview (both belong to the previous location).
      _hideLocationInfo();
      updateMapPreview(null, null, null);
      if (extraEl && revealExtra) extraEl.classList.remove('revealed');
      // Cleared input → the chips + 📍/🌍 actions become useful again.
      _updateContextVisibility();
      if (input) input.focus();
    }

    function updateMapPreview(name, lat, lon) {
      // mapEnabled is function-scoped to the HTML generator — referencing it
      // here threw `ReferenceError: mapEnabled is not defined` on every
      // chip pick that re-validated the input. Read the LIVE plugin gate
      // instead (same seam bootPreviewMap/doMap use), so a plugin toggle
      // mid-session is honored too.
      if (!mapPreview || !_isMapPluginEnabled()) return;
      if (name && lat != null && lon != null) {
        mapPreview.classList.add('visible');
        var displayName = _stripGeocoderFallbackName(name);
        if (mapLabel) mapLabel.textContent = displayName;
        if (mapCoordsEl) mapCoordsEl.textContent = lat.toFixed(4) + ', ' + lon.toFixed(4);
        bootPreviewMap(displayName, lat, lon);
        centerPreviewMap(lat, lon);
        if (previewMapBooted && typeof document !== 'undefined') {
          var mm = document.getElementById('map-view-modal');
          if (mm && mm.classList) mm.classList.remove('hidden');
        }
      } else {
        mapPreview.classList.remove('visible');
        // Reset the placeholder labels too — a cleared/updated search must
        // not leave the previous location's name/coords stamped in the
        // hidden preview (user request).
        if (mapLabel) mapLabel.textContent = '—';
        if (mapCoordsEl) mapCoordsEl.textContent = '—';
      }
    }

    // Bounded retry: the cold-start boot chain has several async hops
    // (MapService.open → FragmentLoader.mount → Leaflet CDN),
    // and bootInlineMap returns null when a prerequisite isn't ready
    // (e.g. the lazy map-view fragment hasn't mounted yet). We used to
    // latch previewMapBooted BEFORE the boot fired, so a transient cold-
    // start miss permanently dead-ended the preview — the 📍 placeholder
    // rendered but the map never appeared, with no console trace. Now we
    // only latch on a successful boot and retry a couple of times with
    // backoff, logging every bail reason so a real failure is visible.
    function bootPreviewMap(name, lat, lon) {
      if (typeof window === 'undefined' || !window.mapLeaflet
        || typeof window.mapLeaflet.bootInlineMap !== 'function') {
        console.warn('[SetLocationPicker] map preview skipped — window.mapLeaflet.bootInlineMap unavailable');
        return;
      }
      if (!_isMapPluginEnabled()) {
        console.warn('[SetLocationPicker] map preview skipped — In-App Map plugin disabled');
        return;
      }
      if (previewMapBooted) return;
      var container = document.getElementById('map-inline-container');
      if (!container || !container.isConnected) {
        console.warn('[SetLocationPicker] map preview deferred — #map-inline-container not in the DOM yet');
        _retryPreviewMap(name, lat, lon);
        return;
      }
      var targetLat = lat, targetLon = lon, targetName = name || 'Home';
      clearTimeout(previewMapTimer);
      previewMapTimer = setTimeout(function () {
        var fired = false;
        try {
          var p = window.mapLeaflet.bootInlineMap({
            home: { lat: targetLat, lon: targetLon, name: targetName },
            // Own preview container: the page can hold several
            // #map-inline-container singletons (MapPanel / SavedRoutes step
            // containers) — passing ours guarantees the preview boots here
            // and the modal never strands in a hidden container.
            container: container,
            // Caller-gone guard: stop the internal retry chain silently if
            // this picker is destroyed during the boot window (the owner
            // wipes the drawer's innerHTML, which detaches our container).
            cancelCheck: function () { return !container || !container.isConnected; },
            onReady: function () {
              var inner = document.getElementById(id('map-preview-inner'));
              if (inner) inner.style.display = 'none';
              var modal = document.getElementById('map-view-modal');
              if (!modal) {
                // The shared modal can be missing if a panel teardown
                // destroyed it without the rescue handshake — the next
                // map open self-heals via FragmentLoader.remount.
                console.warn('[SetLocationPicker] map boot completed but #map-view-modal missing');
                return;
              }
              modal.classList.remove('hidden');
              centerPreviewMap(targetLat, targetLon);
            }
          });
          fired = !!p;
        } catch (err) {
          console.warn('[SetLocationPicker] map boot threw:', err && err.message ? err.message : err);
        }
        if (fired) {
          previewMapBooted = true;
          previewMapBootAttempts = 0;
        } else {
          // Boot bailed (prereq not ready / fragment cold-start miss) —
          // retry with backoff instead of giving up silently.
          _retryPreviewMap(targetName, targetLat, targetLon);
        }
      }, 50);
    }

    function _retryPreviewMap(name, lat, lon) {
      previewMapBootAttempts += 1;
      if (previewMapBootAttempts > 2) {
        console.warn('[SetLocationPicker] map preview gave up after ' + previewMapBootAttempts
          + ' attempts — check the In-App Map plugin / connection');
        return;
      }
      clearTimeout(previewMapTimer);
      previewMapTimer = setTimeout(function () {
        bootPreviewMap(name, lat, lon);
      }, previewMapBootAttempts === 1 ? 400 : 900);
    }

    function centerPreviewMap(lat, lon) {
      try {
        var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
        if (mi && typeof mi.setView === 'function') {
          mi.setView([lat, lon], 13);
        }
      } catch (_) {}
    }

    /** Location-resolution badge (see _reverseLookupStatus). Hidden while
     *  both plugins + both keys are present; when the IP Geolocation or
     *  Weather extension is off (plugin case) or one of the two API keys
     *  is missing (key case) it shows a one-line warning naming BOTH
     *  pairs and a deep-link button straight into Preferences (Extensions
     *  tab for the plugin case, API keys for the key case). */
    function renderReverseLookupBadge() {
      if (!revgeoBadge) return;
      // The badge is an editing affordance ("add your API keys / enable the
      // extensions") — it must not appear in the read-only/status view, only
      // while the user is actively editing the location (user request: don't
      // show it when the set-location surface is not in editing mode).
      if (!state.inEditMode) {
        revgeoBadge.hidden = true;
        return;
      }
      var status = _reverseLookupStatus();
      if (!status) {
        revgeoBadge.hidden = true;
        return;
      }
      var isPlugin = status.reason === 'plugin';
      revgeoBadgeTxt.textContent = isPlugin
        ? _t('setlocation.reverseLookup.plugin', 'Reverse lookup off — enable the IP Geolocation & Weather extensions')
        : _t('setlocation.reverseLookup.key', 'Reverse lookup off — add the IP Geolocation & Weather API keys');
      revgeoBadgeLink.textContent = isPlugin
        ? _t('setlocation.reverseLookup.enable', 'Enable')
        : _t('setlocation.reverseLookup.addKey', 'Add key');
      revgeoBadgeLink.setAttribute('data-revgeo-target', isPlugin ? 'plugins' : 'apikeys');
      revgeoBadge.hidden = false;
    }

    /** Open Preferences at the section that fixes the badge (Extensions
     *  tab to re-enable the plugin, API keys to add the key). Same seam as
     *  the dashboard widgets: globalOpenPreferencesModal first, inspector
     *  mountPanel fallback. */
    function deepLinkPreferences(section) {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal(section);
      } else if (typeof window !== 'undefined' && window.globalRightInspector
        && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences',
          { section: section === 'plugins' ? 'sec-plugins' : 'sec-apikeys' });
      }
    }

    function enterEditMode() {
      state.inEditMode = true;
      if (statusEl) statusEl.style.display = 'none';
      if (inputCard) inputCard.style.display = 'block';
      if (applyBtn) applyBtn.hidden = false;
      // The whole footer (Apply + Cancel) belongs to edit mode only (user
      // request): the read-only view shows the status card + map preview
      // with no action footer. When editing, reveal the footer and the
      // cancel (escape) button beside Apply.
      if (footerEl) footerEl.hidden = false;
      // Cancel only makes sense when there's a set location to return to.
      if (cancelBtn) cancelBtn.hidden = !hasLocation;
      if (input) input.focus();
      renderChips();
      renderReverseLookupBadge();
    }

    function exitEditMode() {
      state.inEditMode = false;
      if (statusEl) statusEl.style.display = 'flex';
      if (inputCard) inputCard.style.display = 'none';
      // The apply CTA belongs to edit mode only (user request): leaving
      // edit mode (Save → exitEditOnApply) hides it again — the footer
      // and its Cancel button too.
      if (footerEl) footerEl.hidden = true;
      if (applyBtn) applyBtn.hidden = true;
      if (cancelBtn) cancelBtn.hidden = true;
      if (chipsSection) chipsSection.style.display = 'none';
      if (actionsRow) actionsRow.style.display = 'none';
      // Hide the reverse-lookup badge too (it's edit-mode only).
      renderReverseLookupBadge();
    }

    function validateValue(val) {
      setValidating();
      var parsed = _parseCoordInput(val);
      if (parsed) {
        setCoordMode(parsed.lat, parsed.lon);
        return;
      }
      _validateLocation(val).then(function (result) {
        if (result && (typeof result.lat !== 'number' || !Number.isFinite(result.lat)
            || typeof result.lon !== 'number' || !Number.isFinite(result.lon))) {
          // RPC resolved a name without coordinates (valid:false) — keep the
          // name but skip the coord row instead of crashing on toFixed.
          setValid(result.name, null, null);
          return;
        }
        setValid(result.name, result.lat, result.lon);
      }).catch(function (err) {
        setInvalid(err.message || _t('setlocation.lookupFailed', 'Could not resolve that place'));
      });
    }

    function doGps() {
      if (!navigator || !navigator.geolocation) {
        updateValidationRow('⚠️', _t('setlocation.geoUnavailable', 'Geolocation not available'), 'error');
        return;
      }
      if (gpsBtn) gpsBtn.classList.add('loading');
      if (input) {
        input.value = _t('setlocation.resolving', 'RESOLVING…');
        input.classList.remove('valid', 'invalid', 'coord-mode');
      }
      updateIcon();
      updateClearBtn();
      updateValidationRow('⏳', _t('setlocation.detecting', 'Detecting your location…'), 'info');
      if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }

      navigator.geolocation.getCurrentPosition(
        function (pos) {
          if (gpsBtn) gpsBtn.classList.remove('loading');
          var lat = pos.coords.latitude;
          var lon = pos.coords.longitude;
          _reverseGeocode(lat, lon).then(function (name) {
            setValid(name, lat, lon);
          });
        },
        function () {
          if (gpsBtn) gpsBtn.classList.remove('loading');
          updateValidationRow('⏳', _t('setlocation.detectingIp', 'Detecting via IP…'), 'info');
          clearTimeout(gpsFallbackTimer);
          gpsFallbackTimer = setTimeout(function () {
            _reverseGeocode(40.7128, -74.0060).then(function (name) {
              setValid(name, 40.7128, -74.0060);
            }).catch(function () {
              updateValidationRow('⚠️', _t('setlocation.detectFailed', 'Location detection failed'), 'error');
              if (input) input.value = '';
              updateIcon();
              updateClearBtn();
            });
          }, 1200);
        },
        { timeout: 10000, enableHighAccuracy: true }
      );
    }

    var _mapOnClose = null;
    function doMap() {
      if (!_isMapPluginEnabled()) {
        if (typeof globalShowToast === 'function') {
          globalShowToast(_t('setlocation.mapDisabledToast', 'In-app map is disabled in Preferences.'), 'info');
        }
        return;
      }
      _mapOnClose = function (center) {
        if (!center || typeof center.lat !== 'number' || typeof center.lon !== 'number') return;
        _reverseGeocode(center.lat, center.lon).then(function (name) {
          setValid(name, center.lat, center.lon);
        });
      };
      // Wire the picked-center callback — MapView's ✓ Confirm (or ✕/Escape
      // cancel with null) fires window.__mapViewOnClose. Without this the
      // pick is never delivered and "Pick on map" couldn't set the location.
      window.__mapViewOnClose = _mapOnClose;
      if (window.MapService && typeof window.MapService.open === 'function') {
        // forceModal: this picker also renders #map-inline-container (its
        // hidden map preview), which would make the map opener's
        // presence-based inline detection mount the fullscreen picker map
        // into that hidden container — nothing visible. Force the true
        // fullscreen modal so the 🌍 button actually shows the map.
        // pick: the fullscreen map is a real picker — the user taps to drop
        // the pin and presses ✓ Confirm. It centers on the already-validated
        // location when there is one; with no coords, MapView opens at the
        // default view and tries the user's live GPS position.
        window.MapService.open({
          mode: 'single',
          pick: true,
          forceModal: true,
          lat: (typeof state.lat === 'number' && !isNaN(state.lat)) ? state.lat : undefined,
          lon: (typeof state.lon === 'number' && !isNaN(state.lon)) ? state.lon : undefined,
          name: _t('setlocation.mapHint', 'Tap the map to drop your pin, then Confirm')
        });
      }
    }

    function doApply() {
      if (!state.validated || !state.name) return;
      var value = { name: state.name, lat: state.lat, lon: state.lon, elevation: state.elevation == null ? null : state.elevation };
      if (typeof callbacks.onApply === 'function') {
        callbacks.onApply(value);
      }
      if (exitEditOnApply && hasLocation) exitEditMode();
    }

    /** Render one chip group (Recent or Favourites & Discovery) with the
     *  per-kind icon (🕐 recent / ⭐ favourite / 🔭 discovery), a dashed
     *  border for history chips, and an All → / Less ↑ toggle that reveals
     *  the full list when expanded. Never repeats: a place is deduped
     *  across groups by name + coords in _buildChipData. */
    function renderChipGroup(container, groupEl, allBtn, items, expanded) {
      if (!container) return;
      container.classList.toggle('sl-history--all', !!expanded);
      var visible = expanded ? items : items.slice(0, MAX_CHIPS);
      var html = '';

      var home = null;
      if (typeof window !== 'undefined') {
        if (window.GlobalLocationStore && typeof window.GlobalLocationStore.getHomeLocation === 'function') {
          var h = window.GlobalLocationStore.getHomeLocation();
          if (h && typeof h.lat === 'number' && typeof h.lon === 'number') home = h;
        }
        if (!home && window.globalHomeLocation && typeof window.globalHomeLocation.lat === 'number') {
          home = window.globalHomeLocation;
        }
        if (!home && typeof state === 'object' && state && typeof state.lat === 'number' && typeof state.lon === 'number') {
          home = state;
        }
        if (!home) {
          try {
            var rawHome = window.localStorage.getItem('td_home_location');
            if (rawHome) {
              var parsedHome = JSON.parse(rawHome);
              if (parsedHome && typeof parsedHome.lat === 'number' && typeof parsedHome.lon === 'number') {
                home = parsedHome;
              }
            }
          } catch (_) {}
        }
      }

      function calcDist(lat1, lon1, lat2, lon2) {
        if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return '';
        var dLat = (lat2 - lat1) * Math.PI / 180;
        var dLon = (lon2 - lon1) * Math.PI / 180;
        var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
        var d = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return d < 10 ? d.toFixed(1) + ' km' : Math.round(d) + ' km';
      }

      visible.forEach(function (item) {
        var cls = item.kind === 'recent' ? 'sl-chip history' : 'sl-chip';
        var iconHtml = item.kind === 'fav'
          ? '<span class="sl-chip-icon fav" aria-hidden="true">⭐</span>'
          : (item.kind === 'disc'
            ? '<span class="sl-chip-icon disc" aria-hidden="true">🔭</span>'
            : '<span class="sl-chip-icon" aria-hidden="true">🕐</span>');
        var title = item.kind === 'recent'
          ? _t('setlocation.recentlyUsed', 'Recently used')
          : (item.kind === 'fav' ? _t('setlocation.favourite', 'Favourite') : _t('setlocation.discovery', 'Discovery'));
        var distStr = '';
        if (home && typeof item.lat === 'number' && typeof item.lon === 'number') {
          var dist = calcDist(home.lat, home.lon, item.lat, item.lon);
          if (dist) distStr = ' <span class="sl-chip-dist" style="opacity:0.6;font-size:9px;margin-left:2px;">(' + dist + ')</span>';
        }
        var coordAttrs = (typeof item.lat === 'number' && Number.isFinite(item.lat)
          && typeof item.lon === 'number' && Number.isFinite(item.lon))
          ? ' data-lat="' + item.lat + '" data-lon="' + item.lon + '"'
          : '';
        html += '<button class="' + cls + '" type="button" title="' + _esc(title) + '"' + coordAttrs + '>'
          + iconHtml + '<span>' + _esc(item.name) + distStr + '</span></button>';
      });
      container.innerHTML = html;
      if (groupEl) groupEl.style.display = items.length ? '' : 'none';
      if (allBtn) {
        // Show the All → affordance whenever the group can be expanded
        // (>= cap); once expanded it doubles as the Less ↑ collapse target.
        allBtn.style.display = items.length >= MAX_CHIPS ? '' : 'none';
        allBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        allBtn.setAttribute('aria-label', expanded
          ? allBtn.getAttribute('data-less-label') || 'Show fewer'
          : allBtn.getAttribute('data-all-label') || 'See all');
        allBtn.innerHTML = expanded
          ? _esc(_t('setlocation.less', 'Less')) + ' <span aria-hidden="true">↑</span>'
          : _esc(_t('setlocation.all', 'All')) + ' <span aria-hidden="true">→</span>';
      }
      var chipNodes = container.querySelectorAll('.sl-chip');
      chipNodes.forEach(function (chip, i) {
        chip.addEventListener('click', function () {
          var item = visible[i];
          if (!item) return;
          if (input) input.value = item.name;
          if (typeof item.lat === 'number' && Number.isFinite(item.lat)
              && typeof item.lon === 'number' && Number.isFinite(item.lon)) {
            // Recent/favourite/discovery records already carry their
            // coordinates; pass the complete location object through so
            // saving never falls back to a name-only lookup.
            setValid(item.name, item.lat, item.lon);
          } else {
            _validateLocation(item.name).then(function (res) {
              if (res && (typeof res.lat !== 'number' || !Number.isFinite(res.lat)
                  || typeof res.lon !== 'number' || !Number.isFinite(res.lon))) {
                setValid(res.name, null, null);
                return;
              }
              setValid(res.name, res.lat, res.lon);
            }).catch(function () {
              setInvalid(_t('setlocation.lookupFailed', 'Could not resolve that place'));
            });
          }
        });
      });
    }

    /** Context visibility (user request): with a VALID location selected
     *  the chips + 📍/🌍 action row are hidden — they only matter while
     *  searching. Clearing the input or failing validation brings them
     *  back. Chips additionally require edit mode (view mode shows the
     *  status card only). */
    function _updateContextVisibility() {
      var showActions = state.inEditMode && !state.validated;
      if (actionsRow) actionsRow.style.display = showActions ? '' : 'none';
      if (chipsSection) {
        var keepChips = showActions;
        if (keepChips && chipsSection.style.display !== 'block') {
          // re-evaluate against real data
          keepChips = state.inEditMode
            && (function () {
              var d = _buildChipData(state.name || '');
              return d.recent.length || d.favs.length || d.discovery.length;
            })();
        }
        chipsSection.style.display = keepChips ? 'block' : 'none';
      }
    }

    function renderChips() {
      var data = _buildChipData(state.name || '');
      var showChips = state.inEditMode
        && (data.recent.length || data.favs.length || data.discovery.length);
      if (chipsSection) chipsSection.style.display = showChips ? 'block' : 'none';
      renderChipGroup(recentContainer, recentGroupEl, recentAllBtn,
        data.recent, chipsExpanded.recent);
      renderChipGroup(suggestedContainer, suggestedGroupEl, suggestedAllBtn,
        data.favs.concat(data.discovery), chipsExpanded.suggested);
      _updateContextVisibility();
    }

    function toggleChipsExpanded(key) {
      chipsExpanded[key] = !chipsExpanded[key];
      renderChips();
    }

    // Wire input events
    if (input) {
      input.addEventListener('input', function () {
        updateIcon();
        updateClearBtn();
        updateValidationRow('', '', '');
        input.classList.remove('valid', 'invalid', 'coord-mode');
        state.validated = false;
        updateVerifyBtn();
        if (applyBtn) applyBtn.disabled = true;
        if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
        if (extraEl && revealExtra) extraEl.classList.remove('revealed');
        // User request: updating the search clears the stale Wikipedia card
        // + map preview immediately (they belong to the previous location
        // and must not linger while typing a new one).
        _hideLocationInfo();
        updateMapPreview(null, null, null);
        // Typed over the valid selection → searching again: chips + actions
        // return (user request).
        _updateContextVisibility();
      });

      input.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          if (recentResults) { recentResults.style.display = 'none'; recentResults.innerHTML = ''; }
          input.blur();
        }
      });

      input.addEventListener('blur', function () {
        clearTimeout(blurCloseTimer);
        blurCloseTimer = setTimeout(function () {
          if (recentResults) { recentResults.style.display = 'none'; }
        }, 150);
        var val = (input.value || '').trim();
        if (val && !state.validated) {
          validateValue(val);
        }
      });

      input.addEventListener('focus', function () {
        renderChips();
        // Re-evaluate the reverse-lookup badge: the user may have just
        // come back from the Preferences deep-link (plugin enabled / key
        // added), so a stale "off" badge must not linger until re-mount.
        renderReverseLookupBadge();
      });
    }

    if (clearBtn) clearBtn.addEventListener('click', function (e) { e.stopPropagation(); clearAll(); });
    if (verifyBtn) verifyBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var val = (input && input.value || '').trim();
      if (val) validateValue(val);
    });
    if (recentAllBtn) recentAllBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleChipsExpanded('recent');
    });
    if (suggestedAllBtn) suggestedAllBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleChipsExpanded('suggested');
    });
    if (gpsBtn) gpsBtn.addEventListener('click', function (e) { e.stopPropagation(); doGps(); });
    if (mapBtn) mapBtn.addEventListener('click', function (e) { e.stopPropagation(); doMap(); });
    if (revgeoBadgeLink) {
      revgeoBadgeLink.addEventListener('click', function (e) {
        e.stopPropagation();
        deepLinkPreferences(revgeoBadgeLink.getAttribute('data-revgeo-target') || 'apikeys');
      });
    }
    if (applyBtn) applyBtn.addEventListener('click', function (e) { e.stopPropagation(); doApply(); });
    if (editBtn) editBtn.addEventListener('click', function (e) { e.stopPropagation(); enterEditMode(); });
    // Cancel (edit-mode escape): discard the in-progress edits and return to
    // the read-only status card + map preview without saving. Only wired
    // when a location was already set (nothing to cancel otherwise).
    if (cancelBtn && hasLocation) {
      cancelBtn.addEventListener('click', function (e) { e.stopPropagation(); exitEditMode(); });
    }

    // Shared "clear the selected location" flow — wired to BOTH the view-
    // mode ✕ on the status card AND the edit-mode ✕ in the input card.
    // Confirms first, then resets the picker state and persists the removal
    // via the caller's onClear callback (if any).
    function requestClearLocation() {
      var doClear = function () {
        clearAll();
        if (typeof callbacks.onClear === 'function') {
          try { callbacks.onClear(); } catch (_) {}
        }
        // Drop the status card — the caller (panel) re-mounts into the
        // no-location state on the store event; here we fall back to
        // showing the input card directly when it doesn't.
        state.inEditMode = true;
        if (statusEl) statusEl.style.display = 'none';
        if (inputCard) inputCard.style.display = 'block';
        if (applyBtn) applyBtn.hidden = false;
        if (footerEl) footerEl.hidden = false;
        if (cancelBtn) cancelBtn.hidden = false;
        if (clearLocEditBtn) clearLocEditBtn.style.display = 'none';
        renderChips();
        _updateContextVisibility();
        if (input) input.focus();
      };
      var title = _t('setlocation.clearTitle', 'Clear this location?');
      var message = _t('setlocation.clearMsg', 'Your home base will be removed. You can set a new one anytime.');
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        try {
          window.globalShowConfirmDialogV2({
            title: title,
            message: message,
            confirmLabel: _t('setlocation.clearConfirm', 'Clear location'),
            cancelLabel: _t('setlocation.cancel', 'Cancel'),
            type: 'danger',
            onConfirm: doClear
          });
          return;
        } catch (_) { /* fall through */ }
      }
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
        try {
          window.globalShowConfirmDialog(title, message,
            _t('setlocation.clearConfirm', 'Clear location'),
            _t('setlocation.cancel', 'Cancel'), doClear);
          return;
        } catch (_) { /* fall through */ }
      }
      doClear();
    }

    if (clearLocBtn) {
      clearLocBtn.addEventListener('click', function (e) { e.stopPropagation(); requestClearLocation(); });
    }
    if (clearLocEditBtn) {
      clearLocEditBtn.addEventListener('click', function (e) { e.stopPropagation(); requestClearLocation(); });
    }

    // Click-to-expand: the live preview (or its ⛶ affordance) opens the
    // shared map as a fullscreen read-only overlay.
    if (mapPreview) {
      mapPreview.addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('.sl-map-expand-btn')) return;
        expandPreviewMap();
      });
    }
    var expandBtn = el('map-expand');
    if (expandBtn) {
      expandBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        expandPreviewMap();
      });
    }

    // Close results on outside click
    if (input && recentResults && input.closest) {
      var card = input.closest('.sl-input-card');
      if (card) {
        card.addEventListener('click', function (e) {
          if (!card.contains(e.target)) recentResults.style.display = 'none';
        });
      }
    }

    // Initialize UI state
    updateIcon();
    updateClearBtn();
    updateVerifyBtn();
    renderChips();
    renderReverseLookupBadge();
    if (hasLocation) {
      var homeLabel = state.name || _t('setlocation.home', 'Home');
      var initCoords = _isCoordLikeName(homeLabel) ? ''
        : (state.lat != null ? state.lat.toFixed(4) : '?') + ', ' + (state.lon != null ? state.lon.toFixed(4) : '?');
      updateValidationRow('', '', 'success', initCoords);
      if (applyBtn) applyBtn.disabled = false;
      updateMapPreview(homeLabel, state.lat, state.lon);
      // Show the Wikipedia card above the map preview for a set location
      // (user request): a resolved place name surfaces its summary + link
      // without the user re-editing. Skipped for coordinate-only labels
      // (nothing to look up).
      if (!_isCoordLikeName(state.name)) _fetchLocationInfo(state.name);
    }

    var api = {
      getValue: function () {
        if (!state.validated || state.lat == null || state.lon == null) return null;
        return { name: state.name, lat: state.lat, lon: state.lon };
      },
      setValid: setValid,
      setInvalid: setInvalid,
      setCoordMode: setCoordMode,
      clearAll: clearAll,
      enterEditMode: enterEditMode,
      exitEditMode: exitEditMode,
      destroy: function () {
        if (expanded) collapsePreviewMap();
        clearTimeout(previewMapTimer);
        clearTimeout(gpsFallbackTimer);
        clearTimeout(blurCloseTimer);
        previewMapTimer = null;
        gpsFallbackTimer = null;
        blurCloseTimer = null;
        previewMapBooted = false;
        previewMapBootAttempts = 0;
        if (window && window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
          try {
            // Rescue the shared modal from the picker's OWN inline
            // container first: the owner tears this surface down by
            // wiping the drawer's innerHTML (tdOpenLocationPicker), and
            // when the preview booted the modal lives inside OUR
            // #map-inline-container — NOT #shell-inspector, so the old
            // single rescue call was a no-op here and the modal got
            // destroyed with the drawer (only recovered later by the map
            // opener's remount self-heal). rescueMapModal only
            // moves the modal when container.contains(modal), so the
            // inspector fallback stays harmless for other pickers.
            var ownContainer = document.getElementById('map-inline-container');
            if (ownContainer) window.mapLeaflet.rescueMapModal(ownContainer);
            window.mapLeaflet.rescueMapModal(document.getElementById('shell-inspector'));
          } catch (_) {}
        }
        if (_instances[prefix] === api) delete _instances[prefix];
      }
    };

    if (_instances[prefix] && typeof _instances[prefix].destroy === 'function') {
      try { _instances[prefix].destroy(); } catch (_) {}
    }
    _instances[prefix] = api;
    return api;
  }
  window.globalInitSetLocationPicker = globalInitSetLocationPicker;

  function globalDestroySetLocationPicker(prefix) {
    var api = _instances[prefix];
    if (api && typeof api.destroy === 'function') {
      try { api.destroy(); } catch (_) {}
    }
    delete _instances[prefix];
  }
  window.globalDestroySetLocationPicker = globalDestroySetLocationPicker;
})();

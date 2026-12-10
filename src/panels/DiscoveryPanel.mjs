/**
 * DiscoveryPanel — Canonical list-panel rewrite (July 2026).
 * =========================================================================
 * Full rewrite using shared canonical builders from _shared-panel.mjs:
 *   - Hero banner (buildHeroBanner)
 *   - Toolbar (buildPanelToolbar) with select-all + search + radius filter
 *   - Category chips (buildCatChips)
 *   - Grid/table cards (buildCardWrapper / buildTableRow)
 *   - Bulk bar (buildBulkBar) for batch save/unsave
 *   - Empty state (buildEmptyState)
 *   - Edit form (buildEditFormLayout) — 2-step validate → details
 *   - Card click → detail subpanel (globalRightInspector.openSubPanel)
 *
 * CSS lives in src/panels/DiscoveryPanel.css (included via <style> tag).
 * All shared primitives from _panel-primitives.css consumed via .panel-card, etc.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Registered as window.DiscoveryPanel = { mount, unmount, refresh, getContent }.
 */

(function () {
  'use strict';

  var S = window._sharedPanel;
  function _dt(k,fb){ try{ return (S&&S.t&&S.t(k,fb))||(window.globalT&&window.globalT(k,fb))||fb||k; }catch(_){ return fb||k; } }
  function _dtf(k,fb,vars){ var x=_dt(k,fb); if(vars){ for(var vk in vars){ if(Object.prototype.hasOwnProperty.call(vars,vk)) x=String(x).split('{'+vk+'}').join(String(vars[vk])); } } return x; }
  var CP = 'disc'; // CSS class prefix for canonical builders

  // ═════════════════════════════════════════════════════════════════════
  // Constants
  // ═════════════════════════════════════════════════════════════════════

  // Location categories — single source of truth lives in
  // _shared-panel.mjs (window._sharedPanel.categories), shared with the
  // Favourites panel. The local fallbacks keep this panel working in
  // partial shells / tests that stub _sharedPanel.
  var _CATS = (window._sharedPanel && window._sharedPanel.categories) || null;
  var CAT_EMOJI = (_CATS && _CATS.CAT_EMOJI) || {
    'Peak': '⛰️', 'Lake': '🌊', 'Camp': '⛺', 'Trail': '🥾',
    'Beach': '🏖️', 'Viewpoint': '🔭', 'Desert': '🏜️', 'Landmark': '🏛️', 'Location': '📍'
  };

  var CAT_HERO = (_CATS && _CATS.CAT_HERO) || {
    'Peak':      'linear-gradient(135deg, rgba(139,92,246,0.25) 0%, rgba(59,130,246,0.10) 100%)',
    'Lake':      'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(16,185,129,0.10) 100%)',
    'Camp':      'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
    'Trail':     'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(251,191,36,0.10) 100%)',
    'Beach':     'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(99,102,241,0.10) 100%)',
    'Viewpoint': 'linear-gradient(135deg, rgba(99,102,241,0.25) 0%, rgba(139,92,246,0.10) 100%)',
    'Desert':    'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(239,68,68,0.10) 100%)',
    'Landmark':  'linear-gradient(135deg, rgba(148,163,184,0.25) 0%, rgba(100,116,139,0.10) 100%)',
    'Location':  'linear-gradient(135deg, rgba(100,116,139,0.25) 0%, rgba(148,163,184,0.10) 100%)'
  };

  var SORTED_CATS = (_CATS && _CATS.SORTED_CATS) || ['Peak', 'Lake', 'Camp', 'Trail', 'Beach', 'Viewpoint', 'Desert', 'Landmark', 'Location'].sort();

  // Curated Unsplash photo URLs per category — used as fallback when no
  // explicit image is set. Each category gets 3–4 landscape photos at
  // 600×400 with crop, served from images.unsplash.com (no API key needed).
  var CAT_IMAGES = (_CATS && _CATS.CAT_IMAGES) || {
    Peak: [
      'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=600&h=400&fit=crop'
    ],
    Lake: [
      'https://images.unsplash.com/photo-1439066615861-d1af74d74000?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=600&h=400&fit=crop'
    ],
    Camp: [
      'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1487730116645-74489c95b41b?w=600&h=400&fit=crop'
    ],
    Trail: [
      'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1551632811-561732d1e306?w=600&h=400&fit=crop'
    ],
    Beach: [
      'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1506929562872-bb421503ef21?w=600&h=400&fit=crop'
    ],
    Viewpoint: [
      'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?w=600&h=400&fit=crop'
    ],
    Desert: [
      'https://images.unsplash.com/photo-1509316785289-025f5b846b35?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1473580044384-7ba9967e16a0?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1547234935-80c7145ec969?w=600&h=400&fit=crop'
    ],
    Other: [
      'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&h=400&fit=crop',
      'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop'
    ]
  };

  /** Returns a category-appropriate Unsplash photo URL using a
   *  deterministic index (idx % pool.length) so the same location
   *  always gets the same photo, but locations within a category
   *  get different photos. */
  function _catImage(category, idx) {
    var pool = CAT_IMAGES[category] || CAT_IMAGES['Location'];
    return pool[idx % pool.length];
  }

  // The hand-rolled Slippy-map raster helper (`_osmTileUrl`) that painted the
  // detail preview as an OSM `background-image` is RETIRED: the preview draws
  // through the canonical preview seam (`_mapPreviewHostHtml` +
  // `mapLeaflet.renderLocationPreview`), so it honours the user's basemap choice
  // and reuses the tiles the service worker has cached. A static tile from one
  // fixed tile server could do neither — a topo-warmed offline area still
  // rendered an empty box.

  /**
   * Canonical preview host for the detail map: `mapLeaflet.mapPreviewHtml`
   * with `id: null`, i.e. a PRIVATE host.
   *
   * Private on purpose — the disc-detail subpanel STACKS (the inspector
   * appends an overlay per panelId), so the Add/Edit subpanel's SetLocationPicker
   * preview, which takes the SHARED `#map-view-modal` singleton, can be mounted
   * underneath the detail. Two shared hosts cannot both hold that one modal,
   * so a single-place preview here draws its own instance — the same rule the
   * Trip Route widget and the canvas preview follow. Class pair and markup still
   * come from the one canonical builder, so MapPanel.css owns the box.
   * Returns '' when the map module has not loaded yet, leaving the wrapper's own
   * placeholder in place.
   */
  function _mapPreviewHostHtml(ariaLabel) {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (!ml || typeof ml.mapPreviewHtml !== 'function') return '';
    return ml.mapPreviewHtml({ id: null, ariaLabel: ariaLabel, extraClass: 'disc-detail-map-canvas' });
  }

  /**
   * Draw the detail preview's private map. The host slot is remembered in
   * `_detailMapHost` so unmount() can tear the instance down (AGENTS.md §6.2
   * panel cleanup) instead of leaving Leaflet's listeners on a detached node.
   * The seam handles Leaflet still loading (it schedules itself and leaves the
   * placeholder alone offline).
   */
  function _renderDetailMapPreview(place) {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (!ml || typeof ml.renderLocationPreview !== 'function') return false;
    var host = _detailMapHost;
    if (!host || (typeof host.isConnected === 'boolean' && !host.isConnected)) return false;
    return ml.renderLocationPreview({
      host: host,
      lat: place && place.lat,
      lon: place && place.lon,
      label: place && place.name
    });
  }

  function _destroyDetailMapPreview() {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (_detailMapHost && ml && typeof ml.destroyLocationPreview === 'function') {
      try { ml.destroyLocationPreview(_detailMapHost); } catch (_) {}
    }
    _detailMapHost = null;
  }

  // ── THE SCAN REACH IS CAPPED AT 10 km (user direction 2026-12-10) ────────
  // A wider box is not one query. Above 30 km the scan is TILED into up to
  // sixteen Overpass requests, each carrying a larger — and more expensive —
  // tag query, which is exactly what exhausts the public instances' per-IP
  // budget and ends in the "Limited scan — the map provider is unavailable"
  // fallback. 10 km is a single request the API answers comfortably, so it is
  // the reach the panel offers and the reach it sends. A wider area needs a
  // keyed provider or a shared server-side cache; it must not be bought with
  // more public requests.
  var DISC_SCAN_MAX_KM = 10;
  var RADII = [
    { val: '5', label: '< 5 km' },
    { val: '10', label: '< 10 km' }
  ];

  /** The scan reach, never above the cap (also clamps a caller-supplied one). */
  function _clampScanKm(km) {
    var n = parseFloat(km);
    if (!isFinite(n) || n <= 0) return DISC_SCAN_MAX_KM;
    return Math.min(n, DISC_SCAN_MAX_KM);
  }

  function _discT(key, fallback) {
    return S && typeof S.t === 'function' ? S.t(key, fallback) : fallback;
  }

  // Localized category label via the canonical shared helper (Discovery
  // feed + detail must read the user's language, not raw enum values).
  function _catLabel(cat) {
    return S && typeof S.categoryLabel === 'function' ? S.categoryLabel(cat) : (cat || '');
  }

  /** Is the In-App Map plugin available? `globalIsMapPluginEnabled`
   *  (MapView.html) is the canonical owner of the rule; the localStorage
   *  marker is the same fallback the other panels read (`plugin_map ===
   *  'false'` means the user switched the map off). */
  function _isMapPluginEnabled() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsMapPluginEnabled === 'function') {
        return !!window.globalIsMapPluginEnabled();
      }
      return !(typeof window !== 'undefined' && window.localStorage
        && window.localStorage.getItem('plugin_map') === 'false');
    } catch (_) { return true; }
  }

  function _readDiscoveryRadius() {
    var fallback = DISC_SCAN_MAX_KM;
    try {
      var stored = parseInt(window.localStorage.getItem('td_disc_radius'), 10);
      // A radius chosen before the cap (30/50/100 km) is CLAMPED, not honoured:
      // the stored value is the scan's reach, and that reach is now 10 km — an
      // unclamped read would keep sending the wide tiled scans this cap exists
      // to stop. The read is silent and writes nothing (a clamp is not news);
      // picking a radius again stores the new value.
      if (!isNaN(stored) && stored > 0) return _clampScanKm(stored);
    } catch (_) {}
    return fallback;
  }

  // ══ Quick filters (Discovery) ══════════════════════════════════════════
  // ONE persisted object read by the pill, the menu rows and the visibility
  // pass. "Nearby" compares against the SCAN radius through
  // _readDiscoveryRadius() at call time, so the filter follows that setting
  // instead of keeping a second copy of it.
  var DISC_QUICK_KEY = 'td_disc_quick_filters';
  var DISC_QUICK_KEYS = ['nearby', 'saved', 'photo'];
  var DISC_QUICK = { nearby: false, saved: false, photo: false };
  function _readDiscQuickFilters() {
    try {
      var raw = window.localStorage.getItem(DISC_QUICK_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      for (var i = 0; i < DISC_QUICK_KEYS.length; i++) {
        DISC_QUICK[DISC_QUICK_KEYS[i]] = !!(saved && saved[DISC_QUICK_KEYS[i]]);
      }
    } catch (_) {}
  }
  function _writeDiscQuickFilters() {
    try { window.localStorage.setItem(DISC_QUICK_KEY, JSON.stringify(DISC_QUICK)); } catch (_) {}
  }
  function _discFilterCount() {
    var n = 0;
    for (var i = 0; i < DISC_QUICK_KEYS.length; i++) if (DISC_QUICK[DISC_QUICK_KEYS[i]]) n++;
    return n;
  }
  _readDiscQuickFilters();

  // ═════════════════════════════════════════════════════════════════════
  // Helpers
  // ═════════════════════════════════════════════════════════════════════

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function _discSvg(name, fallback) {
    var paths = {
      compass: '<circle cx="12" cy="12" r="9"></circle><path d="m14.5 9.5-2 5-5 2 2-5 5-2z"></path>',
      star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z"></path>',
      pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path><circle cx="12" cy="11" r="2"></circle>',
      search: '<circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4 4"></path>',
      close: '<path d="M6 6l12 12"></path><path d="M18 6 6 18"></path>',
      refresh: '<path d="M20 11a8 8 0 1 0 2.2 5.5"></path><path d="M20 4v7h-7"></path>',
      trash: '<path d="M4 7h16"></path><path d="M9 7V5h6v2"></path><path d="M8 7l1 12h6l1-12"></path><path d="M10 11v5"></path><path d="M14 11v5"></path>',
      grid: '<rect x="3" y="3" width="8" height="8" rx="1.5"></rect><rect x="13" y="3" width="8" height="8" rx="1.5"></rect><rect x="3" y="13" width="8" height="8" rx="1.5"></rect><rect x="13" y="13" width="8" height="8" rx="1.5"></rect>',
      list: '<path d="M8 6h13"></path><path d="M8 12h13"></path><path d="M8 18h13"></path><circle cx="4" cy="6" r="1"></circle><circle cx="4" cy="12" r="1"></circle><circle cx="4" cy="18" r="1"></circle>',
      sortAz: '<path d="M4 7h8"></path><path d="M4 12h6"></path><path d="M4 17h4"></path><path d="M17 6v12"></path><path d="m14 15 3 3 3-3"></path>',
      folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z"></path>',
      globe: '<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 0 0 18"></path><path d="M12 3a14 14 0 0 1 0 18"></path>'
    };
    var p = paths[name];
    if (!p) return fallback || '';
    return '<svg class="ul-ico-svg disc-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }

  function _escUrl(s) {
    return String(s || '').replace(/'/g, "\\'").replace(/\\/g, '\\\\');
  }

  function _sharePlace(opts) {
    if (!opts || !opts.name) {
      if (typeof globalShowToast === 'function') globalShowToast(_dt('toast.fav.cannotShareMissing','Cannot share — location data missing.'), 'warning');
      return;
    }
    var name = opts.name;
    var lat = parseFloat(opts.lat);
    var lon = parseFloat(opts.lon);
    var wikiUrl = opts.wiki || null;

    var shareText = '\u{1F4CD} ' + name;
    if (!isNaN(lat) && !isNaN(lon)) {
      shareText += ' (' + lat.toFixed(4) + ', ' + lon.toFixed(4) + ')';
      shareText += '\nhttps://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=14/' + lat + '/' + lon;
    }
    if (wikiUrl) shareText += '\n' + wikiUrl;

    function _copyShareToClipboard() {
      if (typeof window.globalCopyToClipboard === 'function') {
        window.globalCopyToClipboard(shareText, _dt('panel.discovery.toast.copied', '🔗 Location copied to clipboard!'));
        return;
      }
      try {
        var ta = document.createElement('textarea');
        ta.value = shareText;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.copied', '🔗 Location copied to clipboard!'), 'info');
      } catch (_) {
        if (typeof globalShowToast === 'function') globalShowToast(_dt('toast.fav.copyFailed','Could not copy to clipboard.'), 'warning');
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      navigator.share({ title: name, text: shareText }).catch(function () {
        _copyShareToClipboard();
      });
      return;
    }

    _copyShareToClipboard();
  }

  function _haversine(lat1, lon1, lat2, lon2) {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
        return Math.round(window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2));
      }
    } catch (_) {}
    // Last-resort inline fallback (same math as RouteUiHelpers.haversineKm).
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  /** Returns {lat, lon, name} — all null/empty when no home is set.
   *  Routes through the canonical globalLocationStore; the store already
   *  falls back to legacy td_home_location internally. */
  function _readHomeLocation() {
    var loc = window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function'
      ? window.globalLocationStore.getHomeLocationFlat()
      : null;
    return loc || { name: '', lat: null, lon: null };
  }

  function _hasHomeLocation() {
    var h = _readHomeLocation();
    return h.lat != null && h.lon != null;
  }

  function _countSaved(places) {
    var count = 0;
    for (var i = 0; i < places.length; i++) { if (places[i].saved) count++; }
    return count;
  }

  /** Distance attribute for the radius filter.
   *  0 km is a REAL distance (the spot sits on the home base) — `p.dist || 999`
   *  turned it into the "unknown distance" sentinel, and since 999 > any
   *  radius, every sub-kilometre discovery was hidden by the filter at EVERY
   *  radius setting while the header still counted it as discovered. Unknown
   *  is only "missing or non-numeric". */
  function _distAttr(p) {
    var d = p ? p.dist : null;
    return (d != null && isFinite(d)) ? d : 999;
  }

  /** Apply the quick filters to every row copy. It only ADDS a class (styled
   *  `display:none !important`), so it composes with the search + category
   *  filters, which own the inline `display` value. */
  function _applyDiscQuickFilters(slotEl) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var radius = _readDiscoveryRadius();
    var rows = slotEl.querySelectorAll('.disc-card-item');
    for (var i = 0; i < rows.length; i++) {
      var el = rows[i];
      if (!el || !el.classList) continue;
      var hide = false;
      if (DISC_QUICK.nearby) {
        var d = parseFloat(el.getAttribute('data-dist'));
        if (!isFinite(d) || d > radius) hide = true;
      }
      if (!hide && DISC_QUICK.saved && el.getAttribute('data-saved') !== '1') hide = true;
      if (!hide && DISC_QUICK.photo && el.getAttribute('data-photo') !== '1') hide = true;
      if (hide) el.classList.add('disc-quick-hidden');
      else el.classList.remove('disc-quick-hidden');
    }
  }

  function _discFilterItemHtml(key, ico, label, extraHtml) {
    var on = !!DISC_QUICK[key];
    return '<div class="disc-filter-item' + (on ? ' active' : '') + '" data-disc-filter="' + key + '" role="checkbox" aria-checked="' + on + '" tabindex="0">'
      + '<span class="disc-filter-name">' + ico + ' ' + _esc(label) + '</span>'
      + (extraHtml || '')
      + '<span class="disc-filter-chk">' + (on ? '☑' : '◻') + '</span>'
      + '</div>';
  }

  function _readDiscSortOrder() {
    try {
      var v = window.localStorage.getItem('td_disc_sort_order') || 'nearby';
      return (v === 'az' || v === 'cat' || v === 'nearby') ? v : 'nearby';
    } catch (_) { return 'nearby'; }
  }

  function _sortDiscoveryPlaces(places, sortOrder) {
    var arr = (places || []).slice();
    if (sortOrder === 'az') {
      arr.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    } else if (sortOrder === 'cat') {
      arr.sort(function (a, b) {
        var c = (a.category || 'Location').localeCompare(b.category || 'Location');
        if (c !== 0) return c;
        return (a.name || '').localeCompare(b.name || '');
      });
    } else {
      arr.sort(function (a, b) {
        var da = (a && a.dist != null && isFinite(a.dist)) ? a.dist : 99999;
        var db = (b && b.dist != null && isFinite(b.dist)) ? b.dist : 99999;
        if (da !== db) return da - db;
        return (a.name || '').localeCompare(b.name || '');
      });
    }
    return arr;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Data layer
  // ═════════════════════════════════════════════════════════════════════

  function _readPlaces() {
    var places = [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_discovery_places');
      if (raw) places = JSON.parse(raw);
    } catch (_) {}
    if (!Array.isArray(places)) places = [];

    var home = _readHomeLocation();
    for (var i = 0; i < places.length; i++) {
      var p = places[i];
      if (!p.category || p.category === 'Other') p.category = 'Location';
      if (home.lat != null && home.lon != null && p.lat != null && p.lon != null) {
        p.dist = _haversine(home.lat, home.lon, p.lat, p.lon);
      }
    }
    return places;
  }

  function _savePlaces(places) {
    try { window.localStorage.setItem('td_discovery_places', JSON.stringify(places)); } catch (_) {}
  }

  // ── Dismissed-landmark record (the delete's READ half) ──────────────
  // A discovery place lives only in localStorage, but the FEED that adds new
  // spots is a server RPC whose merge contract is "adds only NEW spots" — and
  // a deleted spot is absent locally, so it reads as new and the next
  // refresh/search puts it back. This record is what makes delete mean
  // delete: keyed by the same approx lat/lon cell _mergeLandmarks dedupes
  // with, written in the same block as the local prune, and consulted before
  // a landmark is added. It is deliberately NOT cleared on a later fetch
  // (there is no server row to confirm) and it survives "Clear all":
  // emptying the feed is not an undo of the spots the user threw away.
  var DISMISSED_KEY = 'td_discovery_dismissed';
  var _dismissedRecord = null;

  /** The merge's own dedupe key (~110 m cell) — one key shape in this file. */
  function _approxCell(lat, lon) {
    return lat.toFixed(3) + ',' + lon.toFixed(3);
  }

  /**
   * The shared pending-delete record (`src/stores/pendingDeletes.mjs`,
   * include-loaded before this panel). This panel keeps the KEY, the key SHAPE
   * and the no-TTL policy; the record's algorithm — pruning, writing, releasing
   * — is the ONE implementation the Gear Closet's tombstones also use.
   *
   * `ttlMs: null` is the deliberate part: a discovery place has no server row
   * to confirm its delete, so the dismissal is remembered until the user
   * clears site data rather than aging out after a week.
   */
  function _dismissed() {
    if (_dismissedRecord) return _dismissedRecord;
    var pd = (typeof window !== 'undefined' && window.PendingDeletes) || null;
    if (!pd || typeof pd.create !== 'function') {
      throw new Error('DiscoveryPanel: window.PendingDeletes is not loaded — include ' +
        'src/stores/pendingDeletes.mjs before this panel (index-shell.html)');
    }
    _dismissedRecord = pd.create({ key: DISMISSED_KEY, ttlMs: null });
    return _dismissedRecord;
  }

  function _readDismissed() {
    return _dismissed().read();
  }

  /** Record the approx cells of places the user just deleted. */
  function _dismissPlaces(places) {
    if (!places || !places.length) return;
    var cells = [];
    for (var i = 0; i < places.length; i++) {
      var p = places[i];
      if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') continue;
      cells.push(_approxCell(p.lat, p.lon));
    }
    if (cells.length) _dismissed().record(cells);
  }

  /** Sets saved=true on a place unconditionally (no toggle). */
  function _markSaved(placeId) {
    var places = _readPlaces();
    for (var i = 0; i < places.length; i++) {
      if (places[i].id === placeId) { places[i].saved = true; break; }
    }
    _savePlaces(places);
  }

  function _toggleSavePlace(placeId) {
    var places = _readPlaces();
    for (var i = 0; i < places.length; i++) {
      if (places[i].id === placeId) {
        places[i].saved = !places[i].saved;
        break;
      }
    }
    _savePlaces(places);
    return places;
  }

  function _savePlaceEdits(placeObj) {
    var places = _readPlaces();
    for (var i = 0; i < places.length; i++) {
      if (places[i].id === placeObj.id) { places[i] = placeObj; break; }
    }
    _savePlaces(places);
    return places;
  }

  function _bulkToggleSave(ids) {
    var places = _readPlaces();
    var idMap = {};
    for (var di = 0; di < ids.length; di++) { idMap[ids[di]] = true; }
    for (var i = 0; i < places.length; i++) {
      if (idMap[places[i].id]) places[i].saved = true;
    }
    _savePlaces(places);
    if (typeof globalShowToast === 'function') {
      var _bk = ids.length === 1 ? 'panel.discovery.toast.bulkSaved' : 'panel.discovery.toast.bulkSavedPlural';
      globalShowToast(_dtf(_bk, '⭐ {count} location' + (ids.length === 1 ? '' : 's') + ' saved.', { count: ids.length }), 'success');
    }
  }

  function _bulkToggleUnsave(ids) {
    var places = _readPlaces();
    var idMap = {};
    for (var di = 0; di < ids.length; di++) { idMap[ids[di]] = true; }
    for (var i = 0; i < places.length; i++) {
      if (idMap[places[i].id]) places[i].saved = false;
    }
    _savePlaces(places);
    if (typeof globalShowToast === 'function') {
      var _bk = ids.length === 1 ? 'panel.discovery.toast.bulkUnsaved' : 'panel.discovery.toast.bulkUnsavedPlural';
      globalShowToast(_dtf(_bk, '⭐ {count} location' + (ids.length === 1 ? '' : 's') + ' unsaved.', { count: ids.length }), 'info');
    }
  }

  /** Remove discovery places by id (bulk delete). Returns the remaining list. */
  function _bulkDelete(ids) {
    var idMap = {};
    for (var di = 0; di < ids.length; di++) { idMap[ids[di]] = true; }
    var places = _readPlaces();
    // Before the prune: remember the approx cells being thrown away, so the
    // feed merge below cannot mistake them for new spots. This runs in the
    // same block as the local prune — a record written after it, or not at
    // all, is the resurrection this record exists to stop.
    var removed = [];
    for (var ri = 0; ri < places.length; ri++) {
      if (idMap[places[ri].id]) removed.push(places[ri]);
    }
    _dismissPlaces(removed);
    places = places.filter(function (p) { return !idMap[p.id]; });
    _savePlaces(places);
    if (typeof globalShowToast === 'function') {
      var _bk = ids.length === 1 ? 'panel.discovery.toast.bulkDeleted' : 'panel.discovery.toast.bulkDeletedPlural';
      globalShowToast(_dtf(_bk, '🗑️ {count} location' + (ids.length === 1 ? '' : 's') + ' deleted.', { count: ids.length }), 'info');
    }
    return places;
  }

  /** Does this scan's provenance say the result is a DEGRADED answer?
   *  Overpass answers with `source:'overpass'`, the opaque provider with
   *  `'opentripmap'`; the Wikipedia geosearch fallback tags every item
   *  `'wikipedia'` because that is all it can answer with (articles in a 10 km
   *  disc, no POIs). A scan is degraded when EVERY item says so — a mixed list
   *  still contains real POIs. Returns true when the caller should prefer the
   *  warning over its own success copy. */
  function _isDegradedScan(landmarks) {
    if (!Array.isArray(landmarks) || !landmarks.length) return false;
    for (var i = 0; i < landmarks.length; i++) {
      if (!landmarks[i] || landmarks[i].source !== 'wikipedia') return false;
    }
    return true;
  }

  function _warnDegradedScan(landmarks) {
    if (!_isDegradedScan(landmarks)) return false;
    if (typeof globalShowToast === 'function') {
      globalShowToast('⚠️ ' + _discT('panel.discovery.degradedScan',
        'Limited scan — the map provider is unavailable, so these are Wikipedia landmarks, not full place results.'), 'warning');
    }
    return true;
  }

  /** Canonical landmark→feed merge. Adds only NEW spots: landmarks whose
   *  approx lat/lon (~110 m cell) already exist in the feed are IGNORED —
   *  never overridden and never removed — so prior discoveries (and their
   *  saved state / user edits) survive every refresh and search. Mirrors the
   *  in-batch dedupe so one response never adds a coordinate twice.
   *  The ONE exception is the user's own delete: a cell recorded in the
   *  dismissed set (see DISMISSED_KEY) is skipped before it can be added
   *  again, because "absent locally" is indecipherable from "new" here.
   *  Returns { places, added } — the merged feed (NOT yet persisted) and the
   *  count of genuinely new spots. */
  function _mergeLandmarks(landmarks) {
    // The coarse bucket the providers also send is only a FALLBACK: the scan's
    // precise type (`lm.type`) is what the feed paints, so a campsite reads
    // Camp and a castle reads Landmark instead of both reading Other.
    var catMap = { nature: 'Trail', historic: 'Landmark', tourist: 'Landmark', landmark: 'Landmark' };
    // Local (not module-level) because the suite extracts this function alone
    // from the source to test the merge contract: a helper defined beside it
    // would not exist in that slice, and the merge would throw there while
    // working in the browser — the worst kind of green test.
    function knownCat(value) {
      if (!value) return '';
      var want = String(value).trim().toLowerCase();
      for (var ci = 0; ci < SORTED_CATS.length; ci++) {
        if (SORTED_CATS[ci].toLowerCase() === want) return SORTED_CATS[ci];
      }
      return '';
    }
    var seen = {};
    var dismissed = _readDismissed();
    var merged = _readPlaces();
    var existingMap = {};
    for (var ex = 0; ex < merged.length; ex++) {
      if (merged[ex].lat != null && merged[ex].lon != null) {
        existingMap[merged[ex].lat.toFixed(3) + ',' + merged[ex].lon.toFixed(3)] = merged[ex];
      }
    }
    var added = 0;
    for (var li = 0; li < landmarks.length; li++) {
      var lm = landmarks[li];
      // Guard against malformed landmarks — approx-key math needs coords.
      if (lm.lat == null || lm.lon == null) continue;
      var approxKey = lm.lat.toFixed(3) + ',' + lm.lon.toFixed(3);
      if (dismissed[approxKey]) continue;  // deleted by the user — never re-add
      if (seen[approxKey]) continue;
      seen[approxKey] = true;
      // THE PROVIDER'S OWN TYPE WINS (user report 2026-11-13: a campsite and a
      // monument both landed in the generic bucket while the scan had said
      // exactly what each one was). `lm.type` is the provider's precise answer
      // (server/discovery-type.mjs); the coarse bucket is the fallback for a
      // provider that did not state one, and `Location` is the honest bucket
      // when nothing classified the place — it is what "Other" was renamed to.
      var cat = knownCat(lm.type) || catMap[lm.category] || 'Location';
      var descTxt = lm.desc || lm.details || '';
      var hasEnrichedImg = lm.image && String(lm.image).indexOf('http') === 0;
      var existing = existingMap[approxKey];

      if (existing) {
        // Enrich previously-saved landmark if fresh image / wiki description arrived
        if (hasEnrichedImg && (!existing.image || existing.image.indexOf('images.unsplash.com') !== -1)) {
          existing.image = lm.image;
        }
        if (descTxt && (!existing.desc || existing.desc === existing.details || existing.desc.length < descTxt.length)) {
          existing.desc = descTxt;
          existing.description = descTxt;
        }
        if (lm.wiki && !existing.wikipedia) {
          existing.wikipedia = lm.wiki;
        }
        continue;
      }

      var imgSrc = hasEnrichedImg ? lm.image : _catImage(cat, li);
      merged.push({
        id: 'disc-' + (Date.now() + li),
        name: lm.name, lat: lm.lat, lon: lm.lon, category: cat,
        desc: descTxt, description: descTxt,
        region: '', notes: '', saved: false, rating: null,
        wikipedia: lm.wiki || '', image: imgSrc,
        // Kept so the stored feed remembers which scan produced a spot: a
        // Wikipedia-only list is a degraded answer, not a neighbourhood.
        source: lm.source || ''
      });
      added++;
    }
    return { places: merged, added: added };
  }

  // ═════════════════════════════════════════════════════════════════════
  // Build functions (canonical, using shared builders)
  // ═════════════════════════════════════════════════════════════════════

  function _buildCondensedView(places) {
    var total = places.length;
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    var radiusKm = _readDiscoveryRadius();
    // Radius is the SCAN setting, not a list filter (user request: "do not use
    // the radius button as filter … show all the available and stored discovery
    // locations"). Every stored spot is listed and counted; the radius only
    // decides how far a search reaches.
    var visiblePlaces = places;
    var visibleTotal = total;
    var savedCount = _countSaved(visiblePlaces);

    var html = '<div class="panel-condensed disc-condensed panel-hero-tint--orange">' +
      // Status line lives in the footer strip (InspectorSlot moves it there),
      // not as a banner above the digest — the earlier "no banner" request was
      // about the noise, not about hiding the fact that discoveries are local.
      '<div class="panel-data-status disc-data-status" role="status" aria-live="polite">' + _esc(_discT('panel.discovery.offlineReady', 'Discoveries available offline on this device')) + '</div>' +
      '<div class="panel-condensed-header">' +
        '<div class="panel-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('discovery', '🧭') : '🧭') + '</div>' +
        '<div class="panel-condensed-title">' + _esc(_discT('panel.discovery.condensedTitle', 'Destination Discovery')) + '</div>' +
        '<div class="panel-condensed-sub">' + (hasHome
          ? '📍 ' + _esc(home.name || _discT('panel.discovery.homeBase', 'Home Base')) + ' · ' + total + ' ' + _esc(_discT('panel.discovery.discoveredLabel', 'discovered'))
          : _esc(_discT('panel.discovery.condensedNoHome', 'Set a home base to unlock nearby discoveries'))) + '</div>' +
      '</div>' +
      '<div class="panel-mini-stats">' +
        '<div class="panel-mini-stat"><div class="v">' + visibleTotal + '</div><div class="l">' + _esc(_discT('panel.discovery.discoveredLabel', 'Discovered')) + '</div></div>' +
        '<div class="panel-mini-stat"><div class="v v--warning">' + savedCount + '</div><div class="l">' + _esc(_discT('panel.discovery.savedLabel', 'Saved')) + '</div></div>' +
        '<div class="panel-mini-stat"><div class="v v--accent">' + (hasHome ? _esc(radiusKm + ' km') : '—') + '</div><div class="l">' + _esc(_discT('panel.discovery.kmRadius', 'Radius')) + '</div></div>' +
      '</div>';

    if (!hasHome) {
      html += '<div class="panel-empty disc-condensed-home-prompt" style="padding:12px 10px;margin:8px 0 0;text-align:left">' +
        '<div class="panel-empty-title" style="font-size:12px;margin-bottom:4px">' + _esc(_discT('panel.discovery.startHome', 'Start with a home base')) + '</div>' +
        '<p class="panel-empty-desc" style="margin:0 0 8px;font-size:11px">' + _esc(_discT('panel.discovery.homePrompt', 'We’ll surface peaks, lakes and camps nearby.')) + '</p>' +
        '<button class="panel-btn panel-btn-sm" id="disc-set-home-condensed" type="button">' + _esc(_discT('panel.discovery.setLocation', 'Set location')) + '</button>' +
      '</div>';
    }

    html += '<div class="panel-featured">' +
      '<div class="panel-featured-title">' + _esc(_discT('panel.discovery.topSpots', 'Top spots to explore')) + '</div>';

    var sortOrder = _readDiscSortOrder();
    var sorted = _sortDiscoveryPlaces(visiblePlaces, sortOrder);
    var top = Math.min(sorted.length, 4);
    for (var k = 0; k < top; k++) {
      var p = sorted[k];
      var feIco = CAT_EMOJI[p.category] || '🧭';
      var fImgSrc = p.image || _catImage(p.category, k);
      var fHasImg = fImgSrc && fImgSrc.indexOf('http') === 0;
      var fIcoStyle = fHasImg
        ? ' style="background-image:url(\'' + _escUrl(fImgSrc) + '\');background-size:cover;background-position:center"'
        : '';
      html += '<div class="panel-featured-item disc-card-item" data-id="' + _esc(p.id) + '" data-idx="' + k + '" data-lat="' + (p.lat || '') + '" data-lon="' + (p.lon || '') + '" data-name="' + _esc(p.name) + '">' +
        '<div class="panel-featured-ico' + (fHasImg ? ' panel-featured-ico-img' : '') + '"' + fIcoStyle + '>' + (fHasImg ? '' : feIco) + '</div>' +
        '<div class="panel-featured-body">' +
          '<div class="panel-featured-name">' + _esc(p.name) + '</div>' +
          '<div class="panel-featured-cat">' + _esc(p.region || _catLabel(p.category || 'Location')) + '</div>' +
        '</div>' +
        '<button type="button" class="panel-btn panel-btn-primary panel-btn-sm disc-plan-btn-condensed" data-lat="' + (p.lat || '') + '" data-lon="' + (p.lon || '') + '" data-name="' + _esc(p.name) + '" aria-label="' + _esc(_discT('panel.discovery.planTo', 'Plan trip to')) + ' ' + _esc(p.name) + '" title="' + _esc(_discT('panel.discovery.planTo', 'Plan trip to')) + '"><span aria-hidden="true">→</span></button>' +
        '<div class="panel-featured-dist">' + (p.dist != null ? _esc(p.dist + ' km') : '') + '</div>' +
      '</div>';
    }

    if (top === 0 && hasHome) {
      html += '<div class="panel-empty-desc" style="margin:4px 0 0;font-size:11px;color:var(--text-secondary,#94a3b8)">' + _esc(_discT('panel.discovery.empty', 'No discoveries yet')) + '</div>';
    }

    html += '</div>' +
      '<button type="button" class="panel-open-full-btn" id="discovery-panel-open-full"><span aria-hidden="true">⛶</span> ' + _esc(_discT('panel.discovery.openFeed', 'Explore Discovery Feed')) + ' (' + visibleTotal + ')</button>' +
    '</div>';
    return html;
  }

  /** Canonical hero banner — matches FavouritesPanel _buildHero() pattern.
   *  Manual HTML (not S.buildHeroBanner) so the home pill gets its own
   *  dedicated .disc-hero-home class with border-left separator.
   *  The stats render as pills and the header actions row is placed BELOW
   *  the stats inside the hero body; the home pill + ⋯ overflow stay on the
   *  hero's right side. */
  function _buildHeroBanner(places, actionsHtml, overflowHtml) {
    var total = places.length;
    // Every stored spot is listed here too (see _buildCondensedView): the
    // radius is the SCAN setting, never a list filter.
    var visiblePlaces = places;
    var visibleTotal = total;
    var savedCount = _countSaved(visiblePlaces);
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;

    return '<div class="disc-hero panel-hero-tinted panel-hero-tint--orange">' +
      '<div class="disc-hero-ico" aria-hidden="true"><img class="sheet-title-icon-img" src="assets/svg/plugins/discovery.svg" alt="" aria-hidden="true" draggable="false"></div>' +
      '<div class="disc-hero-body">' +
        '<div class="disc-hero-title">' + S.t('panel.discovery.title', 'Discovery Feed') + '</div>' +
        '<div class="disc-hero-sub">' + S.t('panel.discovery.subtitle', 'Find and save interesting places around your home base.') + '</div>' +
        '<div class="disc-hero-sep" role="separator" aria-hidden="true"></div>' +
        '<div class="disc-hero-bar">' +
          '<div class="disc-hero-stats">' +
            '<span class="disc-hero-stat"><span class="disc-stat-ico" aria-hidden="true">' + _discSvg('compass','🧭') + '</span> <strong>' + total + '</strong> ' + S.t('panel.discovery.discovered', 'discovered') + '</span>' +
            '<span class="disc-hero-stat"><span class="disc-stat-ico" aria-hidden="true">' + _discSvg('star','⭐') + '</span> <strong class="disc-hero-warning">' + savedCount + '</strong> ' + S.t('panel.discovery.savedStar', 'saved') + '</span>' +
          '</div>' +
          (actionsHtml || '') +
        '</div>' +
      '</div>' +
      '<div class="disc-hero-home' + (hasHome ? '' : ' disc-hero-home-unset') + '" id="disc-hero-home" role="button" tabindex="0" aria-label="' + (hasHome ? S.t('panel.discovery.changeHome', 'Change home base') : S.t('panel.discovery.setHomeAria', 'Set home base')) + '">' +
        '<div class="disc-hero-home-label">' + S.t('panel.discovery.home', 'Home Base') + '</div>' +
        '<b class="disc-hero-home-val">' + _esc(hasHome ? home.name : S.t('panel.discovery.setHome', 'Set home →')) + '</b>' +
      '</div>' +
      (overflowHtml || '') +
    '</div>';
  }

  function _buildCatChipsInnerHtml(places) {
    var visiblePlaces = places || [];
    var counts = {};
    for (var i = 0; i < visiblePlaces.length; i++) {
      var cat = visiblePlaces[i].category || 'Location';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    var total = visiblePlaces.length;
    var html = '<button class="disc-cat-chip active" data-cat="all" type="button">All (' + total + ')</button>';
    for (var cs = 0; cs < SORTED_CATS.length; cs++) {
      var cn = SORTED_CATS[cs];
      var cnt = counts[cn] || 0;
      if (cnt === 0) continue;
      html += '<button class="disc-cat-chip" data-cat="' + _esc(cn) + '" type="button">' + (CAT_EMOJI[cn] || '📍') + ' ' + _esc(_catLabel(cn)) + ' (' + cnt + ')</button>';
    }
    return html;
  }

  function _buildToolbar(places) {
    var chips = '<div class="disc-cat-chips disc-toolbar-filters" role="group" aria-label="' + _esc(_discT('panel.discovery.categoryFilter', 'Category filter')) + '">' +
      _buildCatChipsInnerHtml(places) + '</div>';
    // Quick filters, to the right of the search (user request). The rows are
    // the filters this feed actually has: distance (the SCAN radius, read
    // live), saved state and photo presence.
    var filterHtml = '<div class="disc-filter-wrap" id="disc-filter-wrap">' +
      '<button type="button" class="disc-filter-pill" id="disc-filter-pill" aria-haspopup="true" aria-expanded="false" title="' + _esc(_discT('panel.discovery.quickFilters', 'Quick filters')) + '" aria-label="' + _esc(_discT('panel.discovery.quickFilters', 'Quick filters')) + '">⚡ ' + _esc(_discT('panel.discovery.filters', 'Filters')) +
      '<span class="disc-filter-badge" id="disc-filter-badge"' + (_discFilterCount() > 0 ? '' : ' hidden') + '>' + _discFilterCount() + '</span></button>' +
      '<div class="disc-filter-menu" id="disc-filter-menu" role="group" aria-label="' + _esc(_discT('panel.discovery.quickFilters', 'Quick filters')) + '" hidden>' +
        _discFilterItemHtml('nearby', _discSvg('pin','📍'), _discT('panel.discovery.filterNearby', 'Nearby only'),
          '<span class="disc-filter-thr-wrap"><span aria-hidden="true">≤</span><span class="disc-filter-thr-val">' + _readDiscoveryRadius() + '</span><span class="disc-filter-unit">km</span></span>') +
        _discFilterItemHtml('saved', _discSvg('star','⭐'), _discT('panel.discovery.filterSaved', 'Saved only')) +
        _discFilterItemHtml('photo', '📷', _discT('panel.discovery.filterPhoto', 'With photo')) +
      '</div>' +
    '</div>';
    // No select-all here: it is a bulk-selection control, so it lives in the
    // bulk bar with the count and the actions it applies to.
    return '<div class="disc-toolbar disc-toolbar-combined">' +
      chips +
      '<div class="disc-search-wrap">' +
        '<span class="disc-search-ico" aria-hidden="true">' + _discSvg('search','🔍') + '</span>' +
        '<input class="search-input-canonical" type="text" id="disc-filter-input" placeholder="' + _esc(S.t('panel.discovery.search', 'Filter discovered locations…')) + '" aria-label="' + _esc(S.t('panel.discovery.search', 'Filter discovered locations…')) + '">' +
        '<button type="button" class="disc-search-clear" id="disc-filter-input-clear" aria-label="' + _esc(_discT('panel.discovery.clearSearch', 'Clear search')) + '" style="display:none">' + _discSvg('close','✕') + '</button>' +
      '</div>' +
      filterHtml +
    '</div>';
  }

  function _buildCatChips(places) {
    return '<div class="disc-cat-chips" role="group" aria-label="' + _esc(_discT('panel.discovery.categoryFilter', 'Category filter')) + '">' + _buildCatChipsInnerHtml(places) + '</div>';
  }

  function _buildGridCard(p, idx) {
    var ico = CAT_EMOJI[p.category] || '🧭';
    var imgSrc = p.image || _catImage(p.category, idx);
    // Region line carries the text only — the category emoji already
    // appears in the card media/badges, so a leading emoji here is a
    // duplicated label.
    // Region line removed (user request): the category is already conveyed
    // by the card media + the region duplicated it.
    var bodyHtml = '<div class="panel-card-body">' +
      '<div class="panel-card-name">' + _esc(p.name) + '</div>' +
      (p.desc ? '<div class="panel-card-desc">' + _esc(p.desc) + '</div>' : '') +
    '</div>';

    return S.buildCardWrapper({
      idx: idx,
      itemId: p.id,
      category: p.category || 'Location',
      imageUrl: imgSrc,
      fallbackEmoji: ico,
      distance: p.dist,
      bodyHtml: bodyHtml,
      footerHtml: '',
      showCheckbox: true,
      chkClass: 'panel-card-chk',
      cardClass: 'disc-card',
      cardItemClass: 'disc-card-item',
      extraAttrs: ' data-dist="' + _distAttr(p) + '" data-saved="' + (p.saved ? '1' : '0') + '" data-photo="' + (p.image ? '1' : '0') + '"',
      topBadgesHtml: p.saved ? '<div class="panel-card-badge panel-card-badge--saved"><span aria-hidden="true">⭐</span></div>' : ''
    });
  }

  function _buildTableRowDirect(p, idx) {
    var ico = CAT_EMOJI[p.category] || '🧭';
    var imgSrc = p.image || _catImage(p.category, idx);
    var hasImg = imgSrc && imgSrc.indexOf('http') === 0;
    var thumbClass = hasImg ? 'disc-table-thumb' : 'disc-table-thumb disc-table-thumb-fallback';
    var thumbStyle = hasImg ? ' style="background-image:url(\'' + _escUrl(imgSrc) + '\')"' : '';
    var thumbContent = hasImg ? '' : ico;

    return '<tr class="disc-card-item" data-idx="' + idx + '" data-cat="' + (p.category || 'Location') + '" data-dist="' + _distAttr(p) + '" data-saved="' + (p.saved ? '1' : '0') + '" data-photo="' + (p.image ? '1' : '0') + '" data-id="' + (p.id || '') + '">' +
      '<td class="disc-row-cb"><div class="panel-card-chk" data-chk-id="' + (p.id || '') + '"><span class="box">✓</span><input type="checkbox" aria-label="' + _discT('panel.discovery.selectItem', 'Select') + ' ' + _esc(p.name) + '"></div></td>' +
      '<td><div class="disc-table-cell">' +
        '<span class="' + thumbClass + '"' + thumbStyle + '>' + thumbContent + '</span>' +
        '<div><div class="disc-table-name">' + _esc(p.name) + '</div>' +
          '<div class="disc-table-meta">' + _esc((p.desc || '').slice(0, 60)) + '</div>' +
        '</div></td>' +
      '<td><span class="disc-table-cat">' + ico + ' ' + _esc(_catLabel(p.category || 'Location')) + '</span></td>' +
      '<td><div class="disc-table-dist">' + (p.dist != null ? p.dist + ' km' : '—') + '</div></td>' +
      '<td>' + (p.saved ? '<span class="disc-table-saved-icon" aria-label="' + _discT('panel.discovery.savedToFav', 'Saved to favourites') + '">⭐</span>' : '—') + '</td>' +
    '</tr>';
  }

  /** Persisted table column sort — '' means the overflow sort governs. */
  function _readTableSortCol() {
    try { return window.localStorage.getItem('td_disc_table_sort_col') || ''; } catch (_) { return ''; }
  }

  /** Persisted table column sort direction ('asc' | 'desc'). */
  function _readTableSortDir() {
    try { return window.localStorage.getItem('td_disc_table_sort_dir') || 'asc'; } catch (_) { return 'asc'; }
  }

  /** Comparator for a table column sort (name | category | dist | saved). */
  function _tableSortCompare(col, dir) {
    var mul = dir === 'desc' ? -1 : 1;
    return function (a, b) {
      if (col === 'dist') {
        return ((a.dist != null ? a.dist : 99999) - (b.dist != null ? b.dist : 99999)) * mul;
      }
      if (col === 'saved') {
        // Saved items first on ascending (1 vs 0); descending reverses.
        return ((b.saved ? 1 : 0) - (a.saved ? 1 : 0)) * mul;
      }
      if (col === 'category') {
        return ((a.category || 'Location') || '').localeCompare((b.category || 'Location') || '') * mul;
      }
      return ((a.name || '') || '').localeCompare((b.name || '') || '') * mul;
    };
  }

  /** Sortable <thead> for the table view — every column is clickable.
   *  The active column gets aria-sort + a direction arrow. */
  function _buildTableHead(tableSortCol, tableSortDir) {
    var arrow = function (col) {
      if (col !== tableSortCol) return '';
      return '<span class="disc-th-sort-arrow" aria-hidden="true">' + (tableSortDir === 'desc' ? '▼' : '▲') + '</span>';
    };
    var th = function (col, label) {
      var active = col === tableSortCol;
      var ariaSort = active ? (tableSortDir === 'desc' ? 'descending' : 'ascending') : 'none';
      return '<th scope="col" aria-sort="' + ariaSort + '"><button type="button" class="disc-th-sort' + (active ? ' active' : '') + '" data-sort="' + col + '">' + label + arrow(col) + '</button></th>';
    };
    return '<thead><tr>' +
      '<th class="disc-th-narrow" scope="col"><span class="sr-only">' + _discT('panel.discovery.selectItem', 'Select') + '</span></th>' +
      th('name', _discT('panel.discovery.colSpot', 'Spot')) +
      th('category', _discT('panel.discovery.colCategory', 'Category')) +
      th('dist', _discT('panel.discovery.colDistance', 'Distance')) +
      th('saved', _discT('panel.discovery.colSavedFav', 'Saved as favourite')) +
    '</tr></thead>';
  }

  function _buildFullView(places) {
    var total = places.length;
    var hasHome = _hasHomeLocation();
    var home = _readHomeLocation();
    // Build the inner header (hero + actions) — shared by empty & non-empty.
    // Overflow menu (⋯) lives inside the actions row, right-aligned.
    var overflowHtml = (total > 0 ? '<div class="panel-overflow-wrap" id="disc-overflow-wrap"><button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="disc-overflow-btn" type="button" title="' + _discT('panel.discovery.overflowTitle', 'View, sort & filter options') + '" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">⋯</span></button>' +
            '<div class="panel-overflow-popover" id="disc-overflow-popover" role="menu" aria-label="' + _discT('panel.discovery.overflowTitle', 'View, sort & filter options') + '" hidden>' +
              '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + _discT('panel.discovery.view', 'View') + '</div>' +
                '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="disc-ov-grid" role="menuitemradio" aria-checked="true"><span class="disc-ov-ico" style="color:#60a5fa" aria-hidden="true">' + _discSvg('grid','▦') + '</span> ' + _discT('panel.discovery.grid', 'Grid') + '</button><button class="panel-overflow-chk" id="disc-ov-table" role="menuitemradio" aria-checked="false"><span class="disc-ov-ico" style="color:#a78bfa" aria-hidden="true">' + _discSvg('list','☰') + '</span> ' + _discT('panel.discovery.table', 'Table') + '</button></div>' +
              '</div>' +
              '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + _discT('panel.discovery.sortBy', 'Sort by') + '</div>' +
                '<div class="panel-overflow-row"><button class="panel-overflow-chk" id="disc-ov-sort-az" role="menuitemradio" aria-checked="' + (_readDiscSortOrder() === 'az' ? 'true' : 'false') + '"><span class="disc-ov-ico" style="color:#34d399" aria-hidden="true">' + _discSvg('sortAz','A–Z') + '</span> A–Z</button><button class="panel-overflow-chk" id="disc-ov-sort-cat" role="menuitemradio" aria-checked="' + (_readDiscSortOrder() === 'cat' ? 'true' : 'false') + '"><span class="disc-ov-ico" style="color:#fbbf24" aria-hidden="true">' + _discSvg('folder','📂') + '</span> ' + _discT('panel.discovery.category', 'Category') + '</button><button class="panel-overflow-chk" id="disc-ov-sort-nearby" role="menuitemradio" aria-checked="' + (_readDiscSortOrder() === 'nearby' ? 'true' : 'false') + '"><span class="disc-ov-ico" style="color:#f97316" aria-hidden="true">' + _discSvg('pin','📍') + '</span> ' + _discT('panel.discovery.nearby', 'Nearby') + '</button></div>' +
              '</div>' +
              '<div class="panel-overflow-divider"></div>' +
              '<button class="panel-overflow-row panel-overflow-action" id="disc-ov-refresh" role="menuitem"><span class="disc-ov-ico" style="color:#60a5fa" aria-hidden="true">' + _discSvg('refresh','🔄') + '</span> ' + _discT('panel.discovery.refresh', 'Refresh') + '</button>' +
              '<button class="panel-overflow-row panel-overflow-action panel-overflow-action--danger" id="disc-ov-clear" role="menuitem"><span class="disc-ov-ico" style="color:#f87171" aria-hidden="true">' + _discSvg('trash','🗑️') + '</span> ' + _discT('panel.discovery.bulkClear', 'Clear all') + '</button>' +
            '</div></div>' : '');
    var heroActions =
      '<div class="disc-header-actions disc-hero-bar-actions">' +
        (hasHome ? '<div class="disc-search-split" role="group" aria-label="' + _discT('panel.discovery.searchGroup', 'Search and scan radius') + '">' +
          '<button class="panel-btn panel-btn-primary disc-hero-add-btn" id="disc-header-add-btn" type="button"><span aria-hidden="true">' + _discSvg('search','🔍') + '</span> ' + _discT('panel.discovery.scan', 'Search Near By') + ' ' + _esc(home.name || _discT('panel.discovery.home', 'Home Base')) + '</button>' +
          '<button class="disc-hero-pill disc-hero-radius-btn" id="disc-hero-radius-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="' + _discT('panel.discovery.radiusToggle', 'Adjust scan radius') + '"><span class="disc-hero-radius-val">' + _readDiscoveryRadius() + ' km</span><span class="disc-hero-radius-caret" aria-hidden="true">▾</span></button>' +
        '</div>' : '') +
        // NO MAP PLUGIN, NO MAP BUTTON (user request): the action hands the
        // feed to the In-App Map, so with that plugin off it is a control that
        // can only fail.
        (total > 0 && _isMapPluginEnabled() ? '<button class="panel-btn panel-btn-ghost panel-btn-sm" id="disc-map-all-btn" type="button" title="' + _discT('panel.discovery.mapAllTitle', 'Show all locations on map') + '"><span aria-hidden="true">' + _discSvg('globe', '🌍') + '</span> ' + _discT('panel.discovery.map', 'Map') + '</button>' : '') +
      '</div>';
    var headerInnerHtml =
      '<div class="disc-header">' +
      _buildHeroBanner(places, heroActions, overflowHtml) +
      '</div>';

    // No full-window overlay: the manual scan reports in the same bottom-right
    // progress pill as the home-change background scan (user request: hide the
    // overlay). Kept as an empty slot so the surrounding returns stay one
    // expression, not a second markup path.
    var searchOverlayHtml = '';

    // No home base set — show a dedicated prompt to set one.
    if (!hasHome) {
      return '<div class="disc-full disc-full-empty">' +
        headerInnerHtml +
        searchOverlayHtml +
        S.buildEmptyState({
          icon: '🏠',
          title: _discT('panel.discovery.emptyHomeTitle', 'Set your home base'),
          desc: _discT('panel.discovery.emptyHomeDesc', 'Tap the Home Base pill above to set your location. This lets you discover nearby peaks, lakes, campsites and more.'),
          id: 'disc-empty-state'
        }) +
        '</div>';
    }

    // Empty state: still show hero + pills + actions, then the empty message.
    if (total === 0) {
      return '<div class="disc-full disc-full-empty">' +
        headerInnerHtml +
        searchOverlayHtml +
        S.buildEmptyState({
          icon: '🧭',
          title: _discT('panel.discovery.empty', 'No discoveries yet'),
          desc: _discT('panel.discovery.emptyDesc', 'Save locations from the map or trip planner to build your personal discovery feed. Discover peaks, lakes, campsites and more.'),
          id: 'disc-empty-state'
        }) +
        '</div>';
    }

    // Sort places per persisted sort order (mutates in-place so caller sees the order)
    var sortOrder = _readDiscSortOrder();
    var _sortedPlaces = _sortDiscoveryPlaces(places, sortOrder);
    places.length = 0;
    for (var _spi = 0; _spi < _sortedPlaces.length; _spi++) places.push(_sortedPlaces[_spi]);

    // Grouping is driven by the chosen sort: "Category" shows category
    // group headers; A–Z and Nearby render flat. There is no separate
    // group-by toggle (user request: sort-by-category IS the grouping).

    // Table view sorts independently via clickable column headers
    // (td_disc_table_sort_col/dir); the grid keeps the overflow sort.
    var tableSortCol = _readTableSortCol();
    var tableSortDir = _readTableSortDir();
    var tablePlaces = places;
    if (tableSortCol) {
      tablePlaces = places.slice().sort(_tableSortCompare(tableSortCol, tableSortDir));
    }

    var html = '<div class="disc-full">' +
      searchOverlayHtml +
      headerInnerHtml +

      // ── Combined toolbar: select-all, filters, search ────
      _buildToolbar(places) +

      // ── Grid view ───────────────────────────────────────
      '<div id="disc-grid-container" class="disc-grid">';
    // "Nearby" sort stays a flat distance-ordered list (not re-bucketed
    // under alphabetical category groups); group-by is honored at render
    // time in both views: off → flat, on → category headers.
    if (sortOrder !== 'cat') {
      for (var fgi = 0; fgi < places.length; fgi++) {
        html += _buildGridCard(places[fgi], fgi);
      }
    } else {
      var groups = {};
      var groupOrder = [];
      for (var gi = 0; gi < places.length; gi++) {
        var cat = places[gi].category || 'Location';
        if (!groups[cat]) { groups[cat] = []; groupOrder.push(cat); }
        groups[cat].push(places[gi]);
      }
      groupOrder.sort();
      var flatIdx = 0;
      for (var gk = 0; gk < groupOrder.length; gk++) {
        var gName = groupOrder[gk];
        var gItems = groups[gName];
        var gEmoji = CAT_EMOJI[gName] || '🧭';
        html += '<button type="button" class="disc-group-header" data-group="' + _esc(gName) + '" aria-expanded="true" aria-label="' + _discT('panel.discovery.toggleCat', 'Toggle category') + '"><span class="disc-group-toggle" aria-hidden="true">▼</span><span aria-hidden="true">' + gEmoji + '</span> ' + _esc(_catLabel(gName)) + '<span class="disc-group-count">' + gItems.length + '</span></button>';
        for (var gii = 0; gii < gItems.length; gii++) {
          html += _buildGridCard(gItems[gii], flatIdx++);
        }
      }
    }
    html += '</div>' +

      // ── Table view ───────────────────────────────────────
      '<div id="disc-table-container" class="disc-table-wrap disc-table-hidden">' +
        '<table class="disc-table">' + _buildTableHead(tableSortCol, tableSortDir) + '<tbody>';
    var tFlatIdx = 0;
    if (sortOrder !== 'cat') {
      for (var tfi = 0; tfi < tablePlaces.length; tfi++) {
        html += _buildTableRowDirect(tablePlaces[tfi], tFlatIdx++);
      }
    } else {
      var tGroups = {};
      var tGroupOrder = [];
      for (var tgi = 0; tgi < tablePlaces.length; tgi++) {
        var tCat = tablePlaces[tgi].category || 'Location';
        if (!tGroups[tCat]) { tGroups[tCat] = []; tGroupOrder.push(tCat); }
        tGroups[tCat].push(tablePlaces[tgi]);
      }
      tGroupOrder.sort();
      for (var tgk = 0; tgk < tGroupOrder.length; tgk++) {
        var tgName = tGroupOrder[tgk];
        var tgItems = tGroups[tgName];
        var tgEmoji = CAT_EMOJI[tgName] || '🧭';
        html += '<tr class="disc-table-group-row" data-group="' + _esc(tgName) + '"><td colspan="5"><button type="button" class="disc-group-toggle" aria-label="' + _esc(_discT('panel.discovery.toggleCategory', 'Toggle {cat} category').replace(/\{cat\}/g, tgName)) + '" aria-expanded="true">▼</button><span aria-hidden="true">' + tgEmoji + '</span> ' + _esc(tgName) + '<span class="disc-group-count">' + tgItems.length + '</span></td></tr>';
        for (var tri = 0; tri < tgItems.length; tri++) {
          html += _buildTableRowDirect(tgItems[tri], tFlatIdx++);
        }
      }
    }
    html += '</tbody></table></div>' +

      // ── No results ──────────────────────────────────────
      '<div class="disc-no-results" id="disc-no-results" style="display:none">' +
        '<div class="disc-no-results-inner">' +
          '<div class="disc-no-results-ico" aria-hidden="true">' + _discSvg('search','🔍') + '</div>' +
          '<h3 class="disc-no-results-title">No locations found</h3>' +
          '<p class="disc-no-results-desc">Try a different search term or adjust the category filter.</p>' +
        '</div>' +
      '</div>' +

      // ── Bulk bar ────────────────────────────────────────
      S.buildBulkBar('disc-bulk', '<button class="panel-btn panel-btn-sm disc-bulk-save-btn" id="disc-bulk-save" type="button"><span aria-hidden="true">' + _discSvg('star','⭐') + '</span> ' + _discT('panel.discovery.bulkFavourite', 'Favourite') + '</button>' +
        '<button class="panel-btn panel-btn-sm panel-btn-danger disc-bulk-unsave-btn" id="disc-bulk-unsave" type="button">☆ ' + _discT('panel.discovery.bulkRemoveFav', 'Remove from favourite') + '</button>' +
        '<button class="panel-btn panel-btn-sm panel-btn-danger disc-bulk-delete-btn" id="disc-bulk-delete" type="button"><span aria-hidden="true">' + _discSvg('trash','🗑️') + '</span> ' + _discT('panel.discovery.bulkDelete', 'Delete') + '</button>' +
        '<button class="panel-btn panel-btn-ghost panel-btn-sm" id="disc-bulk-clear" type="button"><span aria-hidden="true">' + _discSvg('close','✕') + '</span> ' + _discT('panel.discovery.bulkClear', 'Clear') + '</button>',
        '<label class="panel-select-all-wrap" for="disc-select-all-cb">' +
          '<input type="checkbox" id="disc-select-all-cb">' +
          '<span id="disc-select-all-cb-label">' + _esc(S.t('panel.discovery.selectAll', 'Select all')) + '</span>' +
        '</label>') +

    '</div>';
    return html;
  }

  function _buildHtml(places) {
    if (!places) {
      return '<div class="disc-root">' +
        '<div class="disc-loading">' +
          '<div class="disc-loading-spinner" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9" opacity=".25"></circle><path d="M21 12a9 9 0 0 0-9-9"></path></svg></div>' +
          '<div class="disc-loading-text">' + _discT('panel.discovery.loading', 'Loading discoveries…') + '</div>' +
        '</div>' +
      '</div>';
    }

    return '<div class="disc-root">' +
      '<div class="sheet-condensed">' +
        _buildCondensedView(places) +
      '</div>' +
      '<div class="sheet-full-only">' +
        _buildFullView(places) +
      '</div>' +
    '</div>';
  }

  // ═════════════════════════════════════════════════════════════════════
  // Edit form (2-step: locate → details)
  // ═════════════════════════════════════════════════════════════════════

  function _buildEditForm(isNew, place) {
    place = place || {};
    isNew = isNew !== false;

    var titleText = isNew ? _discT('panel.discovery.addLocation', 'Add Location') : _discT('panel.discovery.editLocation', 'Edit Location');
    var subText = isNew
      ? _discT('panel.discovery.subNew', 'Search or enter coordinates, then validate to confirm the spot.')
      : _discT('panel.discovery.subEdit', 'Update location details, notes, or category.');

    var catOptions = '';
    var selectedCat = place.category && SORTED_CATS.indexOf(place.category) >= 0 ? place.category : 'Location';
    for (var c = 0; c < SORTED_CATS.length; c++) {
      catOptions += '<option value="' + SORTED_CATS[c] + '"' + (selectedCat === SORTED_CATS[c] ? ' selected' : '') + '>' + (CAT_EMOJI[SORTED_CATS[c]] || '') + ' ' + _esc(_catLabel(SORTED_CATS[c])) + '</option>';
    }

    var alreadyValidated = !isNew && place.lat != null && place.lon != null;
    var hasImage = place.image && String(place.image).indexOf('http') === 0;
    var catLabel = selectedCat;
    var previewEmoji = CAT_EMOJI[catLabel] || '🧭';
    var previewGrad = CAT_HERO[catLabel] || CAT_HERO['Location'];
    var previewStyle = hasImage
      ? 'background-image:url(\'' + _escUrl(place.image) + '\');background-size:cover;background-position:center'
      : 'background:' + previewGrad;

    var step1Html =
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="disc-field-name">' + _discT('panel.discovery.fieldName', 'Location name') + '</label>' +
        '<input class="panel-field-input" id="disc-field-name" type="text" placeholder="' + _discT('panel.discovery.fieldNamePh', 'e.g., Sierra Nevada') + '" value="' + _esc(place.name || '') + '" autocomplete="off">' +
      '</div>' +
      '<div class="disc-coord-row">' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="disc-field-lat">' + _discT('panel.discovery.colLatitude', 'Latitude') + '</label>' +
          '<input class="panel-field-input" id="disc-field-lat" type="number" step="any" placeholder="37.1649" value="' + (place.lat != null ? place.lat : '') + '">' +
        '</div>' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="disc-field-lon">' + _discT('panel.discovery.colLongitude', 'Longitude') + '</label>' +
          '<input class="panel-field-input" id="disc-field-lon" type="number" step="any" placeholder="-3.5984" value="' + (place.lon != null ? place.lon : '') + '">' +
        '</div>' +
      '</div>' +
      (alreadyValidated ? '' : '<button class="panel-btn panel-btn-primary disc-validate-btn" id="disc-validate-btn" type="button"><span aria-hidden="true">' + _discSvg('search','🔍') + '</span> ' + _discT('panel.discovery.validate', 'Validate location') + '</button>');

    var step2Html =
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="disc-field-cat">' + _discT('panel.discovery.colCategory', 'Category') + '</label>' +
        '<select class="panel-field-select" id="disc-field-cat">' + catOptions + '</select>' +
      '</div>' +
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="disc-field-image">' + _discT('panel.discovery.fieldImage', 'Image URL') + '</label>' +
        '<div class="disc-image-row">' +
          '<input class="panel-field-input disc-image-input" id="disc-field-image" type="text" placeholder="' + _esc(_discT('panel.discovery.fieldImagePh', 'https://images.unsplash.com/photo-...')) + '" value="' + _esc(place.image || '') + '" autocomplete="off">' +
          '<div class="disc-image-thumb' + (hasImage ? ' has-img' : '') + '" id="disc-image-thumb" aria-hidden="true"' + (hasImage ? ' style="background-image:url(\'' + _escUrl(place.image) + '\')"' : '') + '></div>' +
        '</div>' +
      '</div>' +
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="disc-field-description">' + _discT('panel.discovery.fieldDesc', 'Description') + '</label>' +
        '<textarea class="panel-field-input panel-field-textarea disc-desc-input" id="disc-field-description" placeholder="' + _discT('panel.discovery.fieldDescPh', 'Description of this location…') + '" rows="2">' + _esc(place.desc || place.description || '') + '</textarea>' +
      '</div>' +
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="disc-field-notes">' + _discT('panel.discovery.fieldNotes', 'Notes') + '</label>' +
        '<textarea class="panel-field-input panel-field-textarea" id="disc-field-notes" placeholder="' + _discT('panel.discovery.fieldNotesPh', 'Access notes, best season, water sources…') + '" rows="2">' + _esc(place.notes || '') + '</textarea>' +
      '</div>';

    // Consistent with favourites edit: Delete (blackish) then Save for existing; Save for new.
    var actionButtonsHtml =
      (!isNew ? '<button class="panel-btn panel-btn-danger disc-edit-delete-btn" id="disc-edit-delete" type="button"><span class="disc-inline-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgTrash || '') + '</span> Delete</button>' : '') +
      '<button class="panel-btn-save" id="disc-edit-save" type="button"><span class="disc-inline-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgSave || (window.UL_ICONS || {}).svgCheck || '') + '</span> Save</button>';

    return S.buildEditFormLayout({
      isNew: isNew,
      titleText: titleText,
      subText: subText,
      hideHeader: !isNew,
      step2HintHtml: '',
      previewStyle: previewStyle,
      previewEmoji: previewEmoji,
      alreadyValidated: alreadyValidated,
      categoryLabel: catLabel,
      hasImage: hasImage,
      step1Html: step1Html,
      step2Html: step2Html,
      actionButtonsHtml: actionButtonsHtml,
      formClassExtra: 'disc-edit-form'
    });
  }

  // ── Detail subpanel ────────────────────────────────────────────────

  function _buildDetailView(place) {
    var ico = CAT_EMOJI[place.category] || '🧭';
    var icoSvg = ((window.UL_ICONS || {}).svgPin || (window.UL_ICONS || {}).svgCompass || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"></path><circle cx="12" cy="11" r="2.2"></circle></svg>');
    var imgSrc = place.image || _catImage(place.category, 0);
    var hasImg = imgSrc && imgSrc.indexOf('http') === 0;

    // Landscape image (uses Unsplash fallback if no explicit image). The
    // category badge overlays the image (per TODO: drop the separate
    // description thumbnail and keep the category on the image itself).
    var catBadgeHtml = '<div class="disc-detail-img-cat"><span class="disc-inline-ico" aria-hidden="true">' + icoSvg + '</span> ' + _esc(_catLabel(place.category || 'Location')) + '</div>';
    var imgHtml = hasImg
      ? '<div class="disc-detail-img" style="background-image:url(\'' + _escUrl(imgSrc) + '\')">' + catBadgeHtml + '</div>'
      : '<div class="disc-detail-img disc-detail-img--gradient" style="background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(59,130,246,0.08))"><span class="disc-detail-img-fallback" aria-hidden="true">' + icoSvg + '</span>' + catBadgeHtml + '</div>';

    var detailHtml = '<div class="disc-detail">' +
      imgHtml +
      // ── Header ──
      '<div class="disc-detail-header">' +
        '<div class="disc-detail-ico" aria-hidden="true">' + icoSvg + '</div>' +
        '<div>' +
          '<div class="disc-detail-title">' + _esc(place.name) + '</div>' +
          (place.region ? '<div class="disc-detail-region"><span class="disc-inline-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgPin || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"></path><circle cx="12" cy="11" r="2.2"></circle></svg>') + '</span> ' + _esc(place.region) + '</div>' : '') +
        '</div>' +
      '</div>' +
      // ── Stats: distance, category, lat, lon ──
      '<div class="disc-detail-stats">' +
        '<div class="disc-detail-stat"><div class="disc-detail-stat-v">' + (place.dist != null ? place.dist + ' km' : '—') + '</div><div class="disc-detail-stat-l">' + _discT('panel.discovery.colDistance', 'Distance') + '</div></div>' +
        '<div class="disc-detail-stat"><div class="disc-detail-stat-v disc-detail-stat-v--accent">' + _esc(_catLabel(place.category || 'Location')) + '</div><div class="disc-detail-stat-l">' + _discT('panel.discovery.colCategory', 'Category') + '</div></div>' +
        '<div class="disc-detail-stat"><div class="disc-detail-stat-v">' + (place.lat != null ? place.lat.toFixed(4) : '—') + '</div><div class="disc-detail-stat-l">' + _discT('panel.discovery.colLatitude', 'Latitude') + '</div></div>' +
        '<div class="disc-detail-stat"><div class="disc-detail-stat-v">' + (place.lon != null ? place.lon.toFixed(4) : '—') + '</div><div class="disc-detail-stat-l">' + _discT('panel.discovery.colLongitude', 'Longitude') + '</div></div>' +
      '</div>' +
      // ── Map preview — the CANONICAL preview host (mapLeaflet.mapPreviewHtml)
      //    on a PRIVATE Leaflet instance (see _mapPreviewHostHtml), drawn
      //    through the shared tile seam. It replaces a single static OSM tile
      //    used as a CSS background-image, which ignored the basemap preference
      //    and went blank offline on a downloaded area. A tap still routes to
      //    this panel's own "Open on map" action (the read-only viewer). ──
      '<div class="disc-detail-map-preview" id="disc-detail-map-preview" role="button" tabindex="0" aria-label="' + _esc(_discT('panel.discovery.openOnMap', 'Open on map')) + ': ' + _esc(place.name) + '">' +
        _mapPreviewHostHtml(_discT('panel.discovery.openOnMap', 'Open on map') + ': ' + place.name) +
        '<div class="disc-detail-map-overlay">' +
          '<div class="disc-detail-map-label">' + _esc(place.name) + '</div>' +
          '<span class="disc-detail-map-preview-coords">' + (place.lat != null ? place.lat.toFixed(4) : '—') + ', ' + (place.lon != null ? place.lon.toFixed(4) : '—') + '</span>' +
        '</div>' +
      '</div>' +      // ── Description (plain paragraph — the category lives on the image
      //    badge and in the stats row, so no duplicated thumbnail / meta) ──
      (function () {
        var descText = String(place.desc || place.description || '').trim();
        if (!descText) return '';
        var hasWikiLink = !!(place.wikipedia && String(place.wikipedia).indexOf('http') === 0);
        // Avoid duplicating a bare Wikipedia placeholder when the real Wikipedia
        // link is already rendered below.
        var descNorm = descText.replace(/^[^\w]+/, '').trim().toLowerCase();
        if (hasWikiLink && (descNorm === 'wikipedia article' || descNorm === 'wikipedia')) return '';
        return '<div class="disc-detail-description"><p>' + _esc(descText) + '</p></div>';
      })() +
      // ── Notes ──
      (place.notes ? '<div class="disc-detail-notes">'
        + '<p>' + _esc(place.notes) + '</p>'
        + '</div>' : '') +
      // ── Wikipedia link (when the backend enrichment found a page) ──
      (place.wikipedia && String(place.wikipedia).indexOf('http') === 0
        ? '<a href="' + _esc(place.wikipedia) + '" target="_blank" rel="noopener noreferrer" class="disc-detail-wiki-link"><span class="disc-inline-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgBook || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h11.5v16H7A2.5 2.5 0 0 0 4.5 21.5z"></path><path d="M7 3v16"></path></svg>') + '</span> ' + _discT('panel.discovery.wikiLink', 'Wikipedia') + ': ' + _esc(place.name || '') + '</a>'
        : '') +
      // ── Sticky actions bar (Plan Trip + Overflow Menu) ──
      '<div class="disc-detail-actions">' +
        '<button type="button" class="panel-btn disc-plan-btn disc-plan-btn--green cel-style-cta" data-lat="' + place.lat + '" data-lon="' + place.lon + '" data-name="' + _esc(place.name) + '"><span class="disc-cta-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCompass || (window.UL_ICONS || {}).svgPin || '') + '</span><span>' + _esc(_discT('panel.discovery.plan', 'Plan trip')) + '</span></button>' +
        '<div class="disc-detail-overflow-wrap">' +
          '<button type="button" class="panel-btn panel-btn-ghost disc-detail-more-btn cel-style-cta cel-style-cta--ghost" id="disc-detail-more-btn" aria-haspopup="true" aria-expanded="false" title="' + _esc(_discT('panel.discovery.moreOptions', 'More options')) + '"><span class="disc-cta-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.5"></circle><circle cx="12" cy="12" r="1.5"></circle><circle cx="19" cy="12" r="1.5"></circle></svg></span></button>' +
          '<div class="disc-detail-menu" id="disc-detail-menu" role="menu" hidden>' +
            '<div class="disc-menu-group-label">' + _discT('panel.discovery.menuRouting', 'Routing & Map') + '</div>' +
            '<button type="button" class="disc-menu-item disc-create-route-btn" data-lat="' + place.lat + '" data-lon="' + place.lon + '" data-name="' + _esc(place.name) + '" role="menuitem"><span class="disc-menu-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgRoute || (window.UL_ICONS || {}).svgMap || '') + '</span> ' + _discT('panel.discovery.createRoute', 'Create route') + '</button>' +
            '<button type="button" class="disc-menu-item disc-detail-map-btn" data-lat="' + place.lat + '" data-lon="' + place.lon + '" data-name="' + _esc(place.name) + '" role="menuitem"><span class="disc-menu-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span> ' + _discT('panel.discovery.openOnMap', 'Open on map') + '</button>' +
            '<div class="disc-menu-divider"></div>' +
            '<div class="disc-menu-group-label">' + _discT('panel.discovery.menuLocation', 'Location') + '</div>' +
            '<button type="button" class="disc-menu-item disc-detail-fav-btn' + (place.saved ? ' disc-detail-fav-btn--saved' : '') + '" id="disc-detail-fav-btn" data-id="' + place.id + '" role="menuitem"><span class="disc-menu-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="' + (place.saved ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5l2.7 5.47 6.03.88-4.36 4.25 1.03 6-5.4-2.84-5.4 2.84 1.03-6L3.27 9.85l6.03-.88L12 3.5z"></path></svg></span> ' + (place.saved ? _discT('panel.discovery.savedToFav', 'Saved to favourites') : _discT('panel.discovery.saveFav', 'Save as favourite')) + '</button>' +
            '<button type="button" class="disc-menu-item disc-detail-share-btn" data-lat="' + place.lat + '" data-lon="' + place.lon + '" data-name="' + _esc(place.name) + '" data-wiki="' + (place.wikipedia ? _esc(place.wikipedia) : '') + '" role="menuitem"><span class="disc-menu-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 3h7v7"></path><path d="M10 14 21 3"></path><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"></path></svg></span> ' + _discT('panel.discovery.share', 'Share location') + '</button>' +
            '<button type="button" class="disc-menu-item disc-detail-edit-btn" data-id="' + (place.id || '') + '" role="menuitem"><span class="disc-menu-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgPencil || '') + '</span> ' + _discT('panel.discovery.editDetails', 'Edit details') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

    return detailHtml;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Subpanel openers
  // ═════════════════════════════════════════════════════════════════════

  function _openDetailSubpanel(place, slotEl) {
    if (typeof window === 'undefined' || !window.globalRightInspector ||
        typeof window.globalRightInspector.openSubPanel !== 'function') return;

    window.globalRightInspector.openSubPanel('disc-detail', {
      title: place.name,
      icon: ((window.UL_ICONS || {}).svgPin || (window.UL_ICONS || {}).svgCompass || icoSvg),
      props: { html: _buildDetailView(place), place: place }
    });

    // Wire buttons after DOM settles
    setTimeout(function () {
      var container = document.querySelector('[data-subpanel="disc-detail"] .insp-subpanel-body');
      if (!container) return;

      // Overflow menu toggle
      var moreBtn = container.querySelector('.disc-detail-more-btn');
      var menu = container.querySelector('.disc-detail-menu');
      if (moreBtn && menu) {
        moreBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var isHidden = menu.hidden;
          menu.hidden = !isHidden;
          moreBtn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
        });
        // Replace any previously registered detail outside-click handler so
        // repeated detail opens don't accumulate document listeners (leak on
        // remount/stale closures — same discipline as the Favourites panel).
        if (_detailDocListener && typeof document !== 'undefined') {
          try { document.removeEventListener('click', _detailDocListener); } catch (_) {}
        }
        _detailDocListener = function _onDocClick(e) {
          if (!menu.hidden && !menu.contains(e.target) && e.target !== moreBtn) {
            menu.hidden = true;
            moreBtn.setAttribute('aria-expanded', 'false');
          }
        };
        document.addEventListener('click', _detailDocListener);
      }

      // Create route button — opens router with location as first waypoint
      var createRouteBtn = container.querySelector('.disc-create-route-btn');
      if (createRouteBtn) {
        createRouteBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          var lat = parseFloat(createRouteBtn.getAttribute('data-lat'));
          var lon = parseFloat(createRouteBtn.getAttribute('data-lon'));
          var name = createRouteBtn.getAttribute('data-name') || 'Starting Point';

          try { window.globalRightInspector.closeSubPanel(); } catch (_) {}

          var waypoints = !isNaN(lat) && !isNaN(lon)
            ? [{ lat: lat, lon: lon, name: name, type: 'origin' }]
            : [];

          if (typeof window !== 'undefined' && window.globalRightInspector
            && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('map', {
              newRoute: true,
              waypoints: waypoints,
              transportMode: 'walk',
              // User request: the map must be dismissed ON TOP of the item
              // detail, so closing it (✕/ESC) returns to Discovery → item
              // detail instead of the base list / a closed inspector. MapPanel
              // runs this for a 'close' dismissal (its beforeShellNav leave
              // guard, after the unsaved-changes prompt) to rebuild the panel
              // + detail subpanel.
              onMapClosed: function () {
                var insp = window.globalRightInspector;
                if (!insp || typeof insp.open !== 'function' || typeof insp.mountPanel !== 'function') return;
                try {
                  insp.open();
                  // Rebuild fullscreen (the panel close() drops the .fullscreen
                  // class), then restore the item detail it drilled in from.
                  insp.mountPanel('discovery', null, { fullscreen: true });
                  _openDetailSubpanel(place);
                } catch (_) { /* best-effort */ }
              }
            }, { push: true });
            if (typeof globalShowToast === 'function') {
              globalShowToast(_dtf('panel.discovery.toast.startingRoute', '🗺️ Starting new route from {name}…', { name: name }), 'info');
            }
          } else if (typeof globalShowToast === 'function') {
            globalShowToast(_dt('toast.map.routerUnavailable','Map router is not available.'), 'warning');
          }
        });
      }

      // Save / Unsave as favourite — toggle between save and unsave
      var favBtn = container.querySelector('#disc-detail-fav-btn');
      if (favBtn) {
        favBtn.addEventListener('click', function () {
          // Read existing favourites
          var favs = [];
          try {
            var raw = window.localStorage && window.localStorage.getItem('td_favourite_places');
            if (raw) favs = JSON.parse(raw);
          } catch (_) {}
          if (!Array.isArray(favs)) favs = [];

          // Find existing index
          var existingIdx = -1;
          for (var fi = 0; fi < favs.length; fi++) {
            if (favs[fi].id === place.id) { existingIdx = fi; break; }
            if (favs[fi].lat != null && place.lat != null &&
                Math.abs(favs[fi].lat - place.lat) < 0.001 &&
                Math.abs(favs[fi].lon - place.lon) < 0.001) {
              existingIdx = fi;
              break;
            }
          }

          if (existingIdx >= 0) {
            // Already saved → unsave (remove from favourites)
            favs.splice(existingIdx, 1);
            try { window.localStorage.setItem('td_favourite_places', JSON.stringify(favs)); } catch (_) {}
            // Update discovery places list — unmark saved
            var dplaces = _readPlaces();
            for (var di = 0; di < dplaces.length; di++) {
              if (dplaces[di].id === place.id) { dplaces[di].saved = false; break; }
            }
            _savePlaces(dplaces);
            // Update sidebar badge — Phase 1 (reactive badge system):
            // announce on the app event bus; the rail re-syncs its badge.
            if (typeof window !== 'undefined' && window.globalAppEventBus &&
                typeof window.globalAppEventBus.emit === 'function') {
              try {
                window.globalAppEventBus.emit('favourites:changed', { tabId: 'favourites', count: favs.length });
              } catch (_) { /* best-effort */ }
            }
            if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.removedFromFav', '☆ Removed from favourites.'), 'info');
            // Update button state in place
            favBtn.classList.remove('disc-detail-fav-btn--saved');
            favBtn.textContent = '⭐ ' + _dt('panel.discovery.saveFav', 'Save as favourite');
            if (slotEl && slotEl.isConnected) mount(slotEl, {});
            return;
          }

          // Not yet saved → add to favourites
          favs.push({
            id: place.id,
            name: place.name,
            lat: place.lat,
            lon: place.lon,
            category: place.category || 'Location',
            image: place.image || '',
            description: place.desc || place.description || '',
            desc: place.desc || place.description || '',
            region: place.region || '',
            notes: place.notes || '',
            saved: true,
            rating: place.rating || null,
            wikipedia: place.wikipedia || ''
          });

          try { window.localStorage.setItem('td_favourite_places', JSON.stringify(favs)); } catch (_) {}

          // Update sidebar badge — Phase 1 (reactive badge system):
          // announce on the app event bus; the rail re-syncs its badge.
          if (typeof window !== 'undefined' && window.globalAppEventBus &&
              typeof window.globalAppEventBus.emit === 'function') {
            try {
              window.globalAppEventBus.emit('favourites:changed', { tabId: 'favourites', count: favs.length });
            } catch (_) { /* best-effort */ }
          }

          // Also mark as saved in the discovery list (set, don't toggle)
          _markSaved(place.id);

          if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.savedToFavToast', '⭐ Saved to favourites!'), 'success');
          // Update button state in place (keep subpanel open for continued viewing)
          favBtn.classList.add('disc-detail-fav-btn--saved');
          favBtn.textContent = '⭐ ' + _dt('panel.discovery.savedToFav', 'Saved to favourites');
          if (slotEl && slotEl.isConnected) mount(slotEl, {});
        });
      }

      // Plan trip button → delegate to Dashboard's proven Plan New Trip
      var planBtn = container.querySelector('.disc-plan-btn');
      if (planBtn) {
        planBtn.addEventListener('click', function (e) {
          e.stopPropagation();

          // Close all discovery panels before navigating to trip designer
          try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
          try { window.globalRightInspector.close(); } catch (_) {}

          var name = planBtn.getAttribute('data-name') || 'Untitled Trip';
          var lat = planBtn.getAttribute('data-lat');
          var lon = planBtn.getAttribute('data-lon');

          // Store destination so TripDesignerView can pick it up after mount
          try {
            window.__tdPlanTripDestination = { name: name, lat: parseFloat(lat), lon: parseFloat(lon) };
          } catch (_) {}

          // Delegate to the Dashboard's Plan New Trip button — proven path
          var dashboardPlanBtn = document.getElementById('dashboard-btn-plan-new');
          if (dashboardPlanBtn) {
            dashboardPlanBtn.click();
          } else {
            // Fallback: direct mode switch (same as Dashboard.startNewTrip)
            var changed = false;
            if (typeof window !== 'undefined' && window.globalShellMode &&
                typeof window.globalShellMode.set === 'function') {
              try { changed = window.globalShellMode.set('designing'); } catch (_) {}
            }
            if (!changed && typeof window !== 'undefined' &&
                typeof window.globalMountTripDesignerView === 'function') {
              var canvas = document.getElementById('shell-canvas');
              if (canvas) window.globalMountTripDesignerView(canvas);
            }
          }

          // Pre-populate after TripDesignerView mounts
          setTimeout(function () {
            if (typeof window === 'undefined' || typeof window.tdSetField !== 'function') return;
            var c = document.getElementById('shell-canvas');
            if (!c) return;
            window.tdSetField(c, 'tripName', name);
            // `destination` is the trip's LABEL, not a point. It feeds the
            // auto-name ("Leisurely Walk to <dest>") and every label reader, so
            // a `{lat, lon, name}` object stringified to "[object Object]" in
            // the header (user report 2026-11: starting a trip from a discovered
            // place titled it "Leisurely Walk to [object Object]"). The NAME
            // goes in the label; the numbers go in the coordinate fields that
            // RouteUiHelpers and the Conditions card read.
            window.tdSetField(c, 'destinationName', name);
            window.tdSetField(c, 'destination', name);
            var destLat = parseFloat(lat);
            var destLon = parseFloat(lon);
            if (isFinite(destLat) && isFinite(destLon)) {
              window.tdSetField(c, 'destinationLat', destLat);
              window.tdSetField(c, 'destinationLon', destLon);
            }
            if (typeof window.tdRefreshCompletion === 'function') {
              window.tdRefreshCompletion();
            }
            try { delete window.__tdPlanTripDestination; } catch (_) {}
          }, 600);
        });
      }

      // Map button → canonical read-only MapPanel (same route as the
      // Favourites detail view and Discovery's own "Map all" — the legacy
      // full-screen map modal was unreliable here because the singleton
      // modal can be parked inside a hidden inline container).
      var mapBtn = container.querySelector('.disc-detail-map-btn');
      if (mapBtn) {
        mapBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          var lat = parseFloat(mapBtn.getAttribute('data-lat'));
          var lon = parseFloat(mapBtn.getAttribute('data-lon'));
          var name = mapBtn.getAttribute('data-name') || '';
          // The detail subpanel must close BEFORE the map mounts, otherwise
          // the read-only MapPanel renders underneath the still-open
          // disc-detail overlay (same fix as Favourites).
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
          }
          if (isNaN(lat) || isNaN(lon)) {
            if (typeof globalShowToast === 'function') globalShowToast(_dt('toast.map.noCoordsForLocation','No valid coordinates for this location.'), 'warning');
            return;
          }
          var points = [{ lat: lat, lon: lon, name: name, type: 'origin' }];
          var mapProps = { lat: lat, lon: lon, name: name, waypoints: points, readOnly: true };
          var opened = false;
          try {
            if (window.mapLeaflet && typeof window.mapLeaflet.openReadOnlyLocationsMap === 'function') {
              opened = window.mapLeaflet.openReadOnlyLocationsMap(points, mapProps);
            }
          } catch (_) {}
          // Defensive early-boot fallback: keep the same canonical Inspector
          // route if mapLeaflet has not finished registering its helper.
          if (!opened) {
            try {
              if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
                opened = window.globalRightInspector.mountPanel('map', mapProps, { push: true }) !== false;
              }
            } catch (_) {}
          }
          if (!opened && typeof globalShowToast === 'function') {
            globalShowToast(_dt('toast.map.unavailableShort','Map view is not available.'), 'warning');
          }
        });
      }

      // Map preview (internal) → same internal map route as the menu button
      var mapPreview = container.querySelector('#disc-detail-map-preview');
      if (mapPreview) {
        var _openInternalMap = function () { if (mapBtn) mapBtn.click(); };
        mapPreview.addEventListener('click', _openInternalMap);
        mapPreview.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _openInternalMap(); }
        });
      }
      // …and the private map instance itself. The preview is non-interactive
      // (`.mp-cond-map` blocks pointer events), so it never competes with that
      // tap target; the canonical location pin shows the place.
      _detailMapHost = container.querySelector('.disc-detail-map-canvas');
      if (place.lat != null && place.lon != null) _renderDetailMapPreview(place);

      // Share button → Web Share API or clipboard
      var shareBtn = container.querySelector('.disc-detail-share-btn');
      if (shareBtn) {
        shareBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          _sharePlace({
            name: shareBtn.getAttribute('data-name'),
            lat: shareBtn.getAttribute('data-lat'),
            lon: shareBtn.getAttribute('data-lon'),
            wiki: shareBtn.getAttribute('data-wiki')
          });
        });
      }

      // Edit details button → opens the existing edit subpanel
      var editBtn = container.querySelector('.disc-detail-edit-btn');
      if (editBtn) {
        editBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          _openEditSubpanel(place, slotEl);
        });
      }
    }, 100);
  }

  function _openEditSubpanel(place, slotEl) {
    if (typeof window === 'undefined' || !window.globalRightInspector ||
        typeof window.globalRightInspector.openSubPanel !== 'function') return;

    var isNew = !place || !place.id;
    window.globalRightInspector.openSubPanel('disc-edit', {
      title: isNew ? _discT('panel.discovery.addLocation', 'Add Location') : _discT('panel.discovery.editLocation', 'Edit Location'),
      icon: '🧭',
      props: { html: _buildEditForm(isNew, place), isNew: isNew, place: place }
    });

    setTimeout(function () {
      var container = document.querySelector('[data-subpanel="disc-edit"] .insp-subpanel-body');
      if (!container) return;
      _wireEditForm(container, isNew, place, slotEl);
    }, 100);
  }

  function _enrichWithWikiClient(name, lat, lon) {
    var wiki = (typeof WikiService !== 'undefined' && WikiService) || (typeof window !== 'undefined' && window.WikiService) || null;
    var cleanName = String(name || '').replace(/, [A-Za-z]{2}$/, '').trim();
    if (!cleanName && (lat == null || lon == null)) return Promise.resolve(null);

    function tryByName() {
      if (!cleanName || !wiki || typeof wiki.getSummary !== 'function') return Promise.resolve(null);
      return wiki.getSummary(cleanName).then(function (summary) {
        if (summary && (summary.thumbnail || summary.summary)) return summary;
        if (typeof wiki.search === 'function') {
          return Promise.resolve(wiki.search(cleanName)).then(function (url) {
            if (!url) return null;
            var m = url.match(/\/wiki\/(.+?)(?:[?#]|$)/);
            if (!m) return null;
            var title = decodeURIComponent(m[1]);
            return wiki.getSummary(title);
          });
        }
        return null;
      }).catch(function () { return null; });
    }

    function tryByCoords() {
      if (lat == null || lon == null || isNaN(lat) || isNaN(lon)) return Promise.resolve(null);
      var url = 'https://en.wikipedia.org/w/api.php?action=query&generator=geosearch&ggscoord='
        + lat + '|' + lon + '&ggsradius=10000&ggslimit=1&prop=pageimages|extracts|info&inprop=url&exintro=1&explaintext=1&exchars=300&pithumbsize=600&format=json&origin=*';
      return fetch(url, { headers: { 'Accept': 'application/json' } }).then(function (res) {
        if (!res.ok) return null;
        return res.json();
      }).then(function (data) {
        if (!data || !data.query || !data.query.pages) return null;
        var p = Object.values(data.query.pages)[0];
        if (!p) return null;
        return {
          title: p.title || '',
          summary: p.extract || '',
          thumbnail: (p.thumbnail && p.thumbnail.source) || '',
          url: p.fullurl || ''
        };
      }).catch(function () { return null; });
    }

    return tryByName().then(function (res) {
      if (res && (res.thumbnail || res.summary)) return res;
      return tryByCoords();
    });
  }

  function _wireEditForm(container, isNew, placeObj, slotEl) {
    if (!container) return;
    var step2 = container.querySelector('#panel-step-2');
    var locPreview = container.querySelector('#panel-loc-preview');
    var locBadge = container.querySelector('.panel-loc-badge');
    var _validated = !isNew && placeObj && placeObj.lat != null && placeObj.lon != null;


    S.wireEditFormActions(container, {
      validateBtnId: 'disc-validate-btn',
      saveBtnId: 'disc-edit-save',
      deleteBtnId: isNew ? '' : 'disc-edit-delete',

      onValidate: function (validateBtn) {
        var nameEl = container.querySelector('#disc-field-name');
        var latEl = container.querySelector('#disc-field-lat');
        var lonEl = container.querySelector('#disc-field-lon');
        var imageEl = container.querySelector('#disc-field-image');
        var descEl = container.querySelector('#disc-field-description');
        var name = nameEl ? String(nameEl.value || '').trim() : '';
        var lat = parseFloat(latEl ? latEl.value : '');
        var lon = parseFloat(lonEl ? lonEl.value : '');

        if (_validated) {
          if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.alreadyValidated', '✓ Already validated.'), 'info');
          return;
        }
        if (!name) {
          if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.enterName', '⚠️ Enter a location name first.'), 'warning');
          return;
        }
        if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.invalidCoords', '⚠️ Enter valid coordinates (lat: -90 to 90, lon: -180 to 180).'), 'warning');
          return;
        }

        // Auto-enrich photo + description from Wikipedia if not entered manually
        _enrichWithWikiClient(name, lat, lon).then(function (wikiRes) {
          if (!wikiRes) return;
          if (imageEl && !imageEl.value && wikiRes.thumbnail) {
            imageEl.value = wikiRes.thumbnail;
            if (locPreview) {
              locPreview.style.backgroundImage = 'url(\'' + _escUrl(wikiRes.thumbnail) + '\')';
              locPreview.style.backgroundSize = 'cover';
              locPreview.style.backgroundPosition = 'center';
              locPreview.classList.add('panel-loc-preview-has-img');
            }
            var thumb = container.querySelector('#disc-image-thumb');
            if (thumb) {
              thumb.style.backgroundImage = 'url(\'' + _escUrl(wikiRes.thumbnail) + '\')';
              thumb.classList.add('has-img');
            }
          }
          if (descEl && !descEl.value && wikiRes.summary) {
            descEl.value = wikiRes.summary.trim();
          }
        });

        _validated = true;
        if (locPreview) locPreview.classList.add('panel-loc-preview-validated');
        if (locBadge) locBadge.textContent = _dt('common.validated', 'Validated');
        if (step2) step2.classList.add('revealed');
        if (validateBtn) {
          validateBtn.disabled = true;
          validateBtn.innerHTML = '✓ ' + _dt('common.validated', 'Validated');
        }
        if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.validated', '✓ Location validated.'), 'success');
      },

      onSave: function () {
        var nameEl = container.querySelector('#disc-field-name');
        var latEl = container.querySelector('#disc-field-lat');
        var lonEl = container.querySelector('#disc-field-lon');
        var catEl = container.querySelector('#disc-field-cat');
        var imageEl = container.querySelector('#disc-field-image');
        var descEl = container.querySelector('#disc-field-description');
        var notesEl = container.querySelector('#disc-field-notes');

        var saved = {
          id: placeObj.id || 'disc-' + Date.now(),
          name: nameEl ? String(nameEl.value || '').trim() : (placeObj.name || ''),
          lat: latEl ? parseFloat(latEl.value) || placeObj.lat : placeObj.lat,
          lon: lonEl ? parseFloat(lonEl.value) || placeObj.lon : placeObj.lon,
          category: catEl ? catEl.value : (placeObj.category || 'Location'),
          image: imageEl ? imageEl.value : (placeObj.image || ''),
          description: descEl ? descEl.value : (placeObj.description || placeObj.desc || ''),
          desc: descEl ? descEl.value : (placeObj.desc || placeObj.description || ''),
          notes: notesEl ? notesEl.value : (placeObj.notes || ''),
          saved: placeObj.saved === true,
          rating: placeObj.rating || null,
          region: placeObj.region || ''
        };

        _savePlaceEdits(saved);
        if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.saved', '💾 Location saved.'), 'success');
        try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
        if (slotEl && slotEl.isConnected) mount(slotEl, {});
      },

      onDelete: function () {
        if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2({
            title: _discT('panel.discovery.confirmDeleteTitle', 'Delete "{name}"?').replace('{name}', placeObj.name || _discT('panel.discovery.thisLocation', 'this location')),
            message: _discT('panel.discovery.confirmDeleteMsg', 'This location will be removed from your saved places.'),
            confirmLabel: _discT('panel.discovery.confirmDelete', 'Delete'),
            cancelLabel: _discT('panel.common.cancel', 'Cancel'),
            iconHtml: '🗑️',
            type: 'danger',
            onConfirm: function () {
              if (!slotEl || !slotEl.isConnected) return;
              var places = _readPlaces();
              places = places.filter(function (p) { return p.id !== placeObj.id; });
              _savePlaces(places);
              try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
              if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.deleted', '🗑️ Location deleted.'), 'info');
              if (slotEl.isConnected) mount(slotEl, {});
            }
          });
        }
      }
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // Category collapse/expand helpers
  // ═════════════════════════════════════════════════════════════════════

  var COLLAPSED_STORAGE_KEY = 'td_disc_collapsed_cats';

  /** Read persisted collapsed state from localStorage. */
  function _readCollapsedCats() {
    try {
      var raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) { return {}; }
  }

  /** Persist collapsed state to localStorage. */
  function _saveCollapsedCats(state) {
    try { window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  /** Hide all items belonging to a collapsed group (grid cards + table rows). */
  function _collapseGroup(header) {
    _setGroupVisibility(header, true);
  }

  /** Show all items belonging to a group (grid cards + table rows). */
  function _expandGroup(header) {
    _setGroupVisibility(header, false);
  }

  /** Set group visibility — hide/show all child items and update toggle state. */
  function _setGroupVisibility(header, hide) {
    header.classList.toggle('collapsed', hide);
    var toggle = header.querySelector('.disc-group-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', String(!hide));
    header.setAttribute('aria-expanded', String(!hide));
    var next = header.nextElementSibling;
    while (next && !next.classList.contains('disc-group-header') && !next.classList.contains('disc-table-group-row')) {
      next.classList.toggle('disc-group-hidden', hide);
      next = next.nextElementSibling;
    }
  }

  /** Toggle group collapse state and persist. */
  function _toggleGroup(header, groupName) {
    if (!header || !groupName) return;
    var state = _readCollapsedCats();
    var isCollapsed = header.classList.contains('collapsed');

    if (isCollapsed) {
      _expandGroup(header);
      state[groupName] = false;
    } else {
      _collapseGroup(header);
      state[groupName] = true;
    }
    _saveCollapsedCats(state);
  }

  // ═════════════════════════════════════════════════════════════════════
  // Overflow menu (⋯) wiring
  // ═════════════════════════════════════════════════════════════════════

  function _wireOverflowMenu(slotEl, gridContainer, tableContainer, props) {
    var wrap = slotEl.querySelector('#disc-overflow-wrap');
    if (!wrap) return;
    var btn = slotEl.querySelector('#disc-overflow-btn');
    var popover = slotEl.querySelector('#disc-overflow-popover');
    if (!btn || !popover) return;

    // Read persisted state
    var sortOrder = _readDiscSortOrder();

    // Apply initial sort highlight
    var sortAz = slotEl.querySelector('#disc-ov-sort-az');
    var sortCat = slotEl.querySelector('#disc-ov-sort-cat');
    var sortNearby = slotEl.querySelector('#disc-ov-sort-nearby');
    if (sortAz) sortAz.setAttribute('aria-checked', sortOrder === 'az' ? 'true' : 'false');
    if (sortCat) sortCat.setAttribute('aria-checked', sortOrder === 'cat' ? 'true' : 'false');
    if (sortNearby) sortNearby.setAttribute('aria-checked', sortOrder === 'nearby' ? 'true' : 'false');

    // Toggle popover open/close
    function _closePopover() {
      popover.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
    }
    function _openPopover() {
      popover.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
    }

    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (popover.hidden) _openPopover(); else _closePopover();
    });

    // Click outside → close (clean up previous listener on remount)
    if (_overflowDocListener) { document.removeEventListener('click', _overflowDocListener); }
    _overflowDocListener = function (ev) {
      if (!popover.hidden && !wrap.contains(ev.target)) _closePopover();
    };
    document.addEventListener('click', _overflowDocListener);

    // Escape key → close
    popover.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { _closePopover(); btn.focus(); }
    });

    // ── Sort buttons ──
    function _setSort(val) {
      try { window.localStorage.setItem('td_disc_sort_order', val); } catch (_) {}
      // An explicit overflow sort governs both views — clear the table-only
      // column sort so the table doesn't keep the stale column order.
      try {
        window.localStorage.removeItem('td_disc_table_sort_col');
        window.localStorage.removeItem('td_disc_table_sort_dir');
      } catch (_) {}
      if (sortAz) sortAz.setAttribute('aria-checked', val === 'az' ? 'true' : 'false');      if (sortCat) sortCat.setAttribute('aria-checked', val === 'cat' ? 'true' : 'false');
      if (sortNearby) sortNearby.setAttribute('aria-checked', val === 'nearby' ? 'true' : 'false');
      _closePopover();
      mount(slotEl, props);
    }

    if (sortAz) sortAz.addEventListener('click', function () { _setSort('az'); });
    if (sortCat) sortCat.addEventListener('click', function () { _setSort('cat'); });
    if (sortNearby) sortNearby.addEventListener('click', function () { _setSort('nearby'); });

    // ── View toggle buttons ──
    var gridBtn = slotEl.querySelector('#disc-ov-grid');
    var tableBtn = slotEl.querySelector('#disc-ov-table');
    function _setView(view) {
      if (gridBtn) gridBtn.setAttribute('aria-checked', view === 'grid' ? 'true' : 'false');
      if (tableBtn) tableBtn.setAttribute('aria-checked', view === 'table' ? 'true' : 'false');
      if (gridContainer) gridContainer.classList.toggle('disc-grid-hidden', view !== 'grid');
      if (tableContainer) tableContainer.classList.toggle('disc-table-hidden', view !== 'table');
      try { window.localStorage.setItem('td_disc_view_mode', view); } catch (_) {}
    }
    if (gridBtn) gridBtn.addEventListener('click', function () { _setView('grid'); });
    if (tableBtn) tableBtn.addEventListener('click', function () { _setView('table'); });

    // ── Refresh button ──
    var ovRefresh = slotEl.querySelector('#disc-ov-refresh');
    if (ovRefresh) {
      ovRefresh.addEventListener('click', function () {
        _closePopover();
        _doRefresh(slotEl, props);
      });
    }

    // ── Clear all button ──
    var ovClear = slotEl.querySelector('#disc-ov-clear');
    if (ovClear) {
      ovClear.addEventListener('click', function () {
        _closePopover();
        var count = _readPlaces().length;
        if (count === 0) {
          if (typeof globalShowToast === 'function') globalShowToast('ℹ️ ' + _discT('panel.discovery.toastNoDiscoveries', 'No discoveries to clear.'), 'info');
          return;
        }
        if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2({
            title: _discT('panel.discovery.confirmClearAllTitle', 'Clear all discoveries?'),
            message: _discT('panel.discovery.confirmClearAllMsg', 'This will remove all {count} discovered locations. This cannot be undone.').replace('{count}', count),
            confirmLabel: _discT('panel.discovery.confirmClearAll', 'Clear all'),
            cancelLabel: _discT('panel.common.cancel', 'Cancel'),
            iconHtml: '🗑️',
            type: 'danger',
            onConfirm: function () {
              _savePlaces([]);
              if (typeof globalShowToast === 'function') globalShowToast('🗑️ ' + _discT('panel.discovery.toastClearAll', 'All discoveries cleared.'), 'info');
              if (slotEl && slotEl.isConnected) mount(slotEl, {});
            }
          });
        } else {
          if (typeof window.globalShowDeleteConfirmModal === 'function') {
            var _slotEl = slotEl;
            window.globalShowDeleteConfirmModal({
              title: _discT('panel.discovery.confirmClearAllTitle', 'Clear all discoveries?'),
              message: _discT('panel.discovery.confirmClearAllMsg', 'This will remove all {count} discovered locations. This cannot be undone.').replace('{count}', count),
              confirmLabel: _discT('panel.discovery.confirmClearAll', 'Clear all'),
              onConfirm: function () {
                _savePlaces([]);
                if (typeof globalShowToast === 'function') globalShowToast('🗑️ ' + _discT('panel.discovery.toastClearAll', 'All discoveries cleared.'), 'info');
                if (_slotEl && _slotEl.isConnected) mount(_slotEl, {});
              }
            });
          } else {
            _savePlaces([]);
            if (typeof globalShowToast === 'function') globalShowToast('🗑️ ' + _discT('panel.discovery.toastClearAll', 'All discoveries cleared.'), 'info');
            if (slotEl && slotEl.isConnected) mount(slotEl, {});
          }
        }
      });
    }
  }

  /** Run the refresh discovery scan (reused by overflow menu). */
  function _doRefresh(slotEl, props) {
    var home = _readHomeLocation();
    if (!home.lat || !home.lon) {
      if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.setHomeFirst', '⚠️ Set a home location first.'), 'warning');
      return;
    }
    // Read scan radius (stored selection is authoritative; pill text is display-only)
    var radiusM = (_readDiscoveryRadius() || 10) * 1000;
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('fetchNearbyLocations', home.lat, home.lon, true, radiusM, 'all')
        .then(function (landmarks) {
          _logDiscoveryResult('[DiscoveryPanel] refresh fetchNearbyLocations →', landmarks);
          if (!landmarks || !landmarks.length) {
            if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.noLandmarksNearby', 'ℹ️ No landmarks found nearby.'), 'info');
            return;
          }
          // MERGE (never replace): the feed keeps prior discoveries, their
          // saved state and user edits — refresh only appends genuinely new
          // spots, exactly like the manual scan path.
          var mergedResult = _mergeLandmarks(landmarks);
          _savePlaces(mergedResult.places);
          // A degraded scan gets the honest warning INSTEAD of the success
          // count — otherwise the good news lands last and hides the caveat.
          if (!_warnDegradedScan(landmarks) && typeof globalShowToast === 'function') {
            globalShowToast(mergedResult.added === 1 ? _dtf('panel.discovery.toast.refreshed', '🔄 {count} spot refreshed near {name}', { count: mergedResult.added, name: (home.name || 'home') }) : _dtf('panel.discovery.toast.refreshedPlural', '🔄 {count} spots refreshed near {name}', { count: mergedResult.added, name: (home.name || 'home') }), 'success');
          }
          if (slotEl && slotEl.isConnected) mount(slotEl, props);
        })
        .catch(function () {
          if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.refreshFailed', '⚠️ Refresh failed — check your connection.'), 'warning');
        });
    } else {
      if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.offline', '⚠️ API not available in offline mode.'), 'warning');
    }
  }

  // ═════════════════════════════════════════════════════════════════════
  // State (cleared on unmount)
  // ═════════════════════════════════════════════════════════════════════

  var _setlocStop = null;  // stop() from the canonical location-picker opener
  var _props = null;
  var _locationUnsubscribe = null;
  var _overflowDocListener = null;
  var _detailDocListener = null;  // document click-outside for the detail from-menu
  var _detailMapHost = null;      // preview host element of the open disc-detail map (private Leaflet instance)

  // ═════════════════════════════════════════════════════════════════════
  // mount / unmount / refresh
  // ═════════════════════════════════════════════════════════════════════

  /** Redacted diagnostic for the server-side overpass-discovery response:
   *  logs the raw count + per-item enrichment flags (image / description /
   *  wiki link) WITHOUT leaking image URLs or wiki text bodies. Uses the
   *  accepted console.warn channel so it's visible in the devtools console
   *  while keeping user content out of logs. */
  function _logDiscoveryResult(prefix, landmarks) {
    if (!landmarks || !landmarks.length) {
      console.warn(prefix + ' empty array (server returned nothing).');
      return;
    }
    var withImage = 0, withDesc = 0, withWiki = 0;
    for (var i = 0; i < landmarks.length; i++) {
      if (landmarks[i].image) withImage++;
      if (landmarks[i].desc) withDesc++;
      if (landmarks[i].wiki) withWiki++;
    }
    var sample = landmarks.slice(0, 3).map(function (l) {
      return l.name + ' [cat=' + l.category + ' image=' + (l.image ? 'yes' : 'no') + ' desc=' + (l.desc ? 'yes' : 'no') + ']';
    }).join(' | ');
    console.warn(prefix + ' ' + landmarks.length + ' item(s) — image:' + withImage + ' desc:' + withDesc + ' wiki:' + withWiki + ' | ' + sample);
  }

  function mount(slotEl, props) {
    _mountedSlotEl = slotEl;
    if (_setlocStop) { _setlocStop(); _setlocStop = null; }  // clean up orphaned polling from previous mounts
    _props = props;
    if (!slotEl) return;
    if (!S) { console.warn('[DiscoveryPanel] window._sharedPanel is undefined.'); return; }

    // Subscribe to location changes so the panel auto-refreshes when the
    // user sets/updates their home location from anywhere in the app.
    if (!_locationUnsubscribe && window.globalAppEventBus && typeof window.globalAppEventBus.on === 'function') {
      _locationUnsubscribe = window.globalAppEventBus.on('location:changed', function () {
        if (slotEl && slotEl.isConnected) mount(slotEl, _props);
      });
    }

    var places = _readPlaces();
    slotEl.innerHTML = _buildHtml(places);

    // ── Fullscreen toggle ──────────────────────────────────────
    S.wireOpenFullBtn(slotEl, 'discovery-panel-open-full');

    // ── View toggle (grid/table) ───────────────────────────────
    var gridContainer = slotEl.querySelector('#disc-grid-container');
    var tableContainer = slotEl.querySelector('#disc-table-container');

    // ── Overflow menu (⋯) — sort, view, group-by, refresh ─────
    _wireOverflowMenu(slotEl, gridContainer, tableContainer, props);

    // ── Restore persisted view mode (survives sort-triggered remounts) ─
    var viewMode = 'grid';
    try { viewMode = window.localStorage.getItem('td_disc_view_mode') || 'grid'; } catch (_) {}
    if (viewMode === 'table') {
      if (gridContainer) gridContainer.classList.add('disc-grid-hidden');
      if (tableContainer) tableContainer.classList.remove('disc-table-hidden');
      var tableOvBtn = slotEl.querySelector('#disc-ov-table');
      var gridOvBtn = slotEl.querySelector('#disc-ov-grid');
      if (tableOvBtn) tableOvBtn.setAttribute('aria-checked', 'true');
      if (gridOvBtn) gridOvBtn.setAttribute('aria-checked', 'false');
    }

    // ── Table column sort (click any header to sort by it) ──
    var thSortBtns = slotEl.querySelectorAll('.disc-th-sort');
    for (var si = 0; si < thSortBtns.length; si++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var col = btn.getAttribute('data-sort');
          var curCol = _readTableSortCol();
          var curDir = _readTableSortDir();
          // Same column toggles direction; a new column starts ascending.
          var nextDir = (col === curCol && curDir === 'asc') ? 'desc' : 'asc';
          try {
            window.localStorage.setItem('td_disc_table_sort_col', col);
            window.localStorage.setItem('td_disc_table_sort_dir', nextDir);
          } catch (_) {}
          mount(slotEl, props);
        });
      })(thSortBtns[si]);
    }

    // ── Category collapse/expand toggle ───────────────────────
    // Persisted collapsed categories: { "Peak": true, "Lake": false, ... }
    var collapsedCats = {};
    try {
      var rawCol = window.localStorage.getItem('td_disc_collapsed_cats');
      if (rawCol) collapsedCats = JSON.parse(rawCol);
    } catch (_) {}

    // Apply initial collapsed state + wire toggle clicks
    var groupHeaders = slotEl.querySelectorAll('.disc-group-header, .disc-table-group-row');
    for (var ghi = 0; ghi < groupHeaders.length; ghi++) {
      (function (header) {
        var groupName = header.getAttribute('data-group');
        if (!groupName) return;

        // Apply persisted state
        if (collapsedCats[groupName]) {
          _collapseGroup(header);
        }

        // Wire click toggle
        header.addEventListener('click', function (ev) {
          // Don't fire if clicking on the toggle button itself (handled separately)
          if (ev.target.closest('.disc-group-toggle')) return;
          _toggleGroup(header, groupName);
        });

        // Also wire the inner toggle button
        var toggleBtn = header.querySelector('.disc-group-toggle');
        if (toggleBtn) {
          toggleBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            _toggleGroup(header, groupName);
          });
        }
      })(groupHeaders[ghi]);
    }

    // ── No-results visibility helper ───────────────────────────
    // Checks if a filter is active AND no items are visible;
    // shows/hides the "No locations found" message accordingly.
    function _checkNoResults() {
      var noRes = slotEl.querySelector('#disc-no-results');
      if (!noRes) return;
      var filterInput = slotEl.querySelector('#disc-filter-input');
      // The radius filter runs _checkNoResults during mount, so this must
      // tolerate a host whose input has no string value yet (test doubles).
      var hasSearch = !!(filterInput && typeof filterInput.value === 'string' && filterInput.value.trim());
      var activeChip = slotEl.querySelector('.disc-cat-chip.active');
      var hasCatFilter = activeChip && activeChip.getAttribute('data-cat') !== 'all';
      var isFiltering = hasSearch || hasCatFilter || _discFilterCount() > 0;

      // Count visible card items: only the inline display hides rows now (the
      // category/search filters). The radius never hides anything — it is the
      // SCAN setting (user request: "do not use the radius as filter").
      var allItems = slotEl.querySelectorAll('.disc-card-item');
      var visibleCount = 0;
      for (var ni = 0; ni < allItems.length; ni++) {
        var quickHidden = !!(allItems[ni].classList && typeof allItems[ni].classList.contains === 'function'
          && allItems[ni].classList.contains('disc-quick-hidden'));
        if (allItems[ni].style.display !== 'none' && !quickHidden) visibleCount++;
      }

      noRes.style.display = (isFiltering && visibleCount === 0) ? '' : 'none';
    }

    // ── Search ─────────────────────────────────────────────────
    S.wireSearch(slotEl, 'disc-filter-input', '.disc-card-item', function (el) {
      return el.textContent || '';
    });
    // Extra listener: wireSearch runs first (sync), then we check no-results
    var filterInput = slotEl.querySelector('#disc-filter-input');
    if (filterInput) filterInput.addEventListener('input', _checkNoResults);

    // ── Category chips ─────────────────────────────────────────
    S.wireCatChips(slotEl, '.disc-cat-chip', '.disc-card-item', 'data-cat', function () {
      _checkNoResults();
    });

    // ── Quick Filters pill ─────────────────────────────────────
    // Search, category and these filters COMPOSE: the quick pass only adds
    // `.disc-quick-hidden` (an additive !important hide), never rewrites the
    // inline display the other two own.
    var discFilterPill = slotEl.querySelector('#disc-filter-pill');
    var discFilterMenu = slotEl.querySelector('#disc-filter-menu');
    var discFilterBadge = slotEl.querySelector('#disc-filter-badge');
    function _syncDiscFilterBadge() {
      var n = _discFilterCount();
      if (discFilterBadge) {
        discFilterBadge.textContent = String(n);
        discFilterBadge.hidden = n === 0;
      }
    }
    function _toggleDiscFilter(key) {
      if (!(key in DISC_QUICK)) return;
      DISC_QUICK[key] = !DISC_QUICK[key];
      _writeDiscQuickFilters();
      _syncDiscFilterBadge();
      _applyDiscQuickFilters(slotEl);
      _checkNoResults();
    }
    if (discFilterPill && discFilterMenu) {
      discFilterPill.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var willOpen = !!discFilterMenu.hidden;
        discFilterMenu.hidden = !willOpen;
        discFilterPill.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
      var discFilterItems = discFilterMenu.querySelectorAll('[data-disc-filter]');
      for (var dfi = 0; dfi < discFilterItems.length; dfi++) {
        (function (item) {
          function activate() {
            var key = item.getAttribute('data-disc-filter');
            _toggleDiscFilter(key);
            var on = !!DISC_QUICK[key];
            if (on) item.classList.add('active'); else item.classList.remove('active');
            item.setAttribute('aria-checked', String(on));
            var chk = item.querySelector('.disc-filter-chk');
            if (chk) chk.textContent = on ? '☑' : '◻';
          }
          item.addEventListener('click', function (e) {
            if (e && e.stopPropagation) e.stopPropagation();
            activate();
          });
          item.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              activate();
            }
          });
        })(discFilterItems[dfi]);
      }
    }
    // The search + category passes own their own listeners; these run AFTER
    // them for the same event, so a search/category change never un-hides a
    // row the quick filters excluded.
    if (filterInput) filterInput.addEventListener('input', function () { _applyDiscQuickFilters(slotEl); _checkNoResults(); });
    var discCatWrap = slotEl.querySelector('.disc-toolbar-filters');
    if (discCatWrap) discCatWrap.addEventListener('click', function () { _applyDiscQuickFilters(slotEl); _checkNoResults(); });
    _applyDiscQuickFilters(slotEl);

    // ── Select all + bulk ops ──────────────────────────────────
    S.wireSelectAll(slotEl, 'disc-select-all-cb', 'panel-card-chk', null, function (count, ids) {
      var bulkBar = slotEl.querySelector('#disc-bulk-bar');
      // buildBulkBar('disc-bulk', …) emits the count span as #disc-bulk
      // (NOT #disc-bulk-count) — matching id so the counter actually updates.
      var countEl = slotEl.querySelector('#disc-bulk');
      if (bulkBar) bulkBar.style.display = count > 0 ? '' : 'none';
      if (bulkBar) bulkBar.classList.toggle('show', count > 0);
      if (countEl) countEl.textContent = String(count);
      // Contextual actions: a button that would no-op for this selection is
      // noise. "Favourite" only when something is not already saved,
      // "Remove from favourite" only when something is saved.
      var savedCount = 0;
      for (var si = 0; si < (ids || []).length; si++) {
        for (var pj = 0; pj < places.length; pj++) {
          if (places[pj].id === ids[si]) { if (places[pj].saved) savedCount++; break; }
        }
      }
      var saveBtn = slotEl.querySelector('#disc-bulk-save');
      var unsaveBtn = slotEl.querySelector('#disc-bulk-unsave');
      if (saveBtn) saveBtn.hidden = count > 0 && savedCount === count;
      if (unsaveBtn) unsaveBtn.hidden = savedCount === 0;
    });

    // Bulk save
    var bulkSaveBtn = slotEl.querySelector('#disc-bulk-save');
    if (bulkSaveBtn) {
      bulkSaveBtn.addEventListener('click', function () {
        var chks = slotEl.querySelectorAll('.panel-card-chk.checked');
        var ids = [];
        for (var ci = 0; ci < chks.length; ci++) { ids.push(chks[ci].getAttribute('data-chk-id')); }
        if (ids.length) {
          _bulkToggleSave(ids);
          mount(slotEl, props);
        }
      });
    }

    // Bulk unsave (confirm dialog — removing a favourite is reversible,
    // but the user asked for explicit confirmation on remove actions)
    var bulkUnsaveBtn = slotEl.querySelector('#disc-bulk-unsave');
    if (bulkUnsaveBtn) {
      bulkUnsaveBtn.addEventListener('click', function () {
        var chks = slotEl.querySelectorAll('.panel-card-chk.checked');
        var ids = [];
        for (var ci = 0; ci < chks.length; ci++) { ids.push(chks[ci].getAttribute('data-chk-id')); }
        if (!ids.length) return;
        function _doUnsave() {
          _bulkToggleUnsave(ids);
          mount(slotEl, props);
        }
        if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2({
            title: _discT('panel.discovery.confirmUnsaveTitle', 'Remove from favourites?'),
            message: _discT('panel.discovery.confirmUnsaveMsg', 'These locations will be removed from your favourites.'),
            confirmLabel: _discT('panel.discovery.confirmUnsaveConfirm', 'Remove'),
            cancelLabel: _discT('panel.discovery.confirmUnsaveCancel', 'Cancel'),
            iconHtml: '☆',
            type: 'danger',
            onConfirm: _doUnsave
          });
        } else {
          _doUnsave();
        }
      });
    }

    // Bulk clear
    var bulkClearBtn = slotEl.querySelector('#disc-bulk-clear');
    if (bulkClearBtn) {
      bulkClearBtn.addEventListener('click', function () {
        var chks = slotEl.querySelectorAll('.panel-card-chk.checked');
        for (var ci = 0; ci < chks.length; ci++) { chks[ci].classList.remove('checked'); }
        var bulkBar = slotEl.querySelector('#disc-bulk-bar');
        if (bulkBar) { bulkBar.style.display = 'none'; bulkBar.classList.remove('show'); }
        var selectAll = slotEl.querySelector('#disc-select-all-cb');
        if (selectAll) { selectAll.checked = false; selectAll.indeterminate = false; }
        var countEl = slotEl.querySelector('#disc-bulk');
        if (countEl) countEl.textContent = '0';
      });
    }

    // Bulk delete (confirm dialog, then remove the selected places)
    var bulkDeleteBtn = slotEl.querySelector('#disc-bulk-delete');
    if (bulkDeleteBtn) {
      bulkDeleteBtn.addEventListener('click', function () {
        var chks = slotEl.querySelectorAll('.panel-card-chk.checked');
        var ids = [];
        for (var ci = 0; ci < chks.length; ci++) { ids.push(chks[ci].getAttribute('data-chk-id')); }
        if (!ids.length) return;
        function _doDelete() {
          _bulkDelete(ids);
          mount(slotEl, props);
        }
        if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2({
            title: _discT('panel.discovery.confirmBulkDeleteTitle', 'Delete {count} location(s)?').replace('{count}', ids.length),
            message: _discT('panel.discovery.confirmBulkDeleteMsg', 'These locations will be removed from your saved places.'),
            confirmLabel: _discT('panel.discovery.confirmDelete', 'Delete'),
            cancelLabel: _discT('panel.common.cancel', 'Cancel'),
            iconHtml: '🗑️',
            type: 'danger',
            onConfirm: _doDelete
          });
        } else {
          _doDelete();
        }
      });
    }

    // ── Card clicks → detail subpanel ──────────────────────────
    // Note: cards have role="button" (from buildCardWrapper) which would
    // match [role="button"] in the exclusion selector — so we omit it and
    // rely on the actual <button>/<a>/<input>/<select>/<label> tags.
    S.wireCardClicks(slotEl, '.disc-card-item', 'button, a, input, select, label, .panel-card-chk', function (item) {
      // Look up by ID (not index) — group-by reorders cards vs sorted places array
      var id = item.getAttribute('data-id');
      if (!id) return;
      for (var pi = 0; pi < places.length; pi++) {
        if (places[pi].id === id) { _openDetailSubpanel(places[pi], slotEl); return; }
      }
    });

    // ── Refresh + map all now handled by overflow menu ─────────

    // Apply i18n to all [data-i18n] elements in the panel
    if (S && typeof S.applyI18n === 'function') S.applyI18n(slotEl);

    // ── Map all button → open map view ───────────────────────
    var mapAllBtn = slotEl.querySelector('#disc-map-all-btn');
    if (mapAllBtn) {
      mapAllBtn.addEventListener('click', function () {
        var allPlaces = _readPlaces();
        var mapPoints = [];
        for (var mi = 0; mi < allPlaces.length; mi++) {
          var placeLat = parseFloat(allPlaces[mi].lat);
          var placeLon = parseFloat(allPlaces[mi].lon);
          if (!isNaN(placeLat) && !isNaN(placeLon)) {
            mapPoints.push({
              lat: placeLat,
              lon: placeLon,
              name: allPlaces[mi].name || '',
              type: 'waypt'
            });
          }
        }
        if (!mapPoints.length) {
          if (typeof globalShowToast === 'function') globalShowToast(
            allPlaces.length ? 'No locations with valid coordinates.' : 'No locations to show on map.',
            'info'
          );
          return;
        }
        var mapProps = {
          lat: mapPoints[0].lat,
          lon: mapPoints[0].lon,
          name: mapPoints[0].name,
          waypoints: mapPoints,
          readOnly: true
        };
        var opened = false;
        try {
          if (window.mapLeaflet && typeof window.mapLeaflet.openReadOnlyLocationsMap === 'function') {
            opened = window.mapLeaflet.openReadOnlyLocationsMap(mapPoints, mapProps);
          }
        } catch (_) {}
        // Defensive early-boot fallback: keep the same canonical Inspector
        // route if mapLeaflet has not finished registering its shared helper.
        if (!opened) {
          try {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              opened = window.globalRightInspector.mountPanel('map', mapProps, { push: true }) !== false;
            }
          } catch (_) {}
        }
        if (!opened && typeof globalShowToast === 'function') {
          globalShowToast(_dt('toast.map.unavailableShort','Map view is not available.'), 'warning');
        }
      });
    }

    // ── Search Near By button → discover nearby locations ─────
    var addBtn = slotEl.querySelector('#disc-header-add-btn');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        var home = _readHomeLocation();
        if (!home.lat || !home.lon) {
          if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.setHomeFirst', '⚠️ Set a home location first.'), 'warning');
          return;
        }
        // One scan at a time — a background scan (new home base) or a previous
        // tap may still be running. Do nothing and let the progress pill that
        // already reports that scan stand as the answer.
        if (_isScanBusy()) return;
        // Get scan radius (stored selection is authoritative; pill text is display-only)
        var radiusM = (_readDiscoveryRadius() || 10) * 1000;

        // Progress reports in the bottom-right pill the background home-base
        // scan already uses; nothing covers the panel any more.
        _showBgScanProgress(_discT('panel.discovery.searching', 'Discovering nearby spots…'));

        // Animate progress messages while searching
        // Localized: these overwrite the pill's text every 1.8 s, so a
        // hardcoded English step turned the whole Spanish progress English.
        var progressSteps = [
          { t: _discT('panel.discovery.progressQuery', 'Querying Overpass API…'), s: _discT('panel.discovery.progressQuerySub', 'Searching OpenStreetMap for landmarks') },
          { t: _discT('panel.discovery.progressPeaks', 'Scanning peaks & trails…'), s: _discT('panel.discovery.progressPeaksSub', 'Finding viewpoints, campsites & lakes') },
          { t: _discT('panel.discovery.progressEnrich', 'Enriching with details…'), s: _discT('panel.discovery.progressEnrichSub', 'Fetching descriptions & images') },
          { t: _discT('panel.discovery.progressGroup', 'Organizing results…'), s: _discT('panel.discovery.progressGroupSub', 'Grouping by category & distance') }
        ];
        var _progressIdx = 0;
        var _progressTimer = setInterval(function () {
          var step = progressSteps[_progressIdx % progressSteps.length];
          _showBgScanProgress(step.t);
          _progressIdx++;
        }, 1800);

        _beginManualScan(slotEl);

        if (window.API && typeof window.API.rpc === 'function') {
          // Retry wrapper — intermittent NetworkErrors from Vite HMR or
          // server restart shouldn't kill the entire discovery scan.
          function _rpcWithRetry(attempt) {
            return window.API.rpc('fetchNearbyLocations', home.lat, home.lon, true, radiusM, 'all')
              .catch(function (err) {
                if (attempt < 2 && err && err.name === 'TypeError' && err.message && err.message.indexOf('NetworkError') !== -1) {
                  // Clear progress timer so the retry message isn't overwritten
                  if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = null; }
                  _showBgScanProgress(_discT('panel.discovery.retrying', 'Connection hiccup — retrying…') + ' (' + (attempt + 1) + '/2)');
                  return new Promise(function (resolve) { setTimeout(resolve, 1200); })
                    .then(function () { return _rpcWithRetry(attempt + 1); });
                }
                throw err;
              });
          }
          _rpcWithRetry(0)
            .then(function (landmarks) {
              _logDiscoveryResult('[DiscoveryPanel] search fetchNearbyLocations →', landmarks);
              if (!landmarks || !landmarks.length) {
                if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.noLandmarksNearby', 'ℹ️ No landmarks found nearby.'), 'info');
                _hideBgScanProgress();
                _endManualScan(slotEl);
                return;
              }
              // MERGE fresh results into the existing discovery feed instead
              // of replacing it (canonical _mergeLandmarks — same contract the
              // overflow Refresh uses). A new search adds only NEW spots:
              // landmarks whose approx lat/lon (~110 m cell) already exist in
              // the feed are IGNORED — never overridden and never removed — so
              // prior discoveries (and their saved state) survive across searches.
              var mergedResult = _mergeLandmarks(landmarks);
              _savePlaces(mergedResult.places);
              var added = mergedResult.added;
              if (!_warnDegradedScan(landmarks) && typeof globalShowToast === 'function') {
                if (added === 0) {
                  globalShowToast(_dt('panel.discovery.noNewSpots', 'ℹ️ No new spots — every nearby result was already in your feed.'), 'info');
                } else {
                  var _ak = added === 1 ? 'panel.discovery.toast.newSpotsAdded' : 'panel.discovery.toast.newSpotsAddedPlural';
                  globalShowToast(_dtf(_ak, '📍 {count} new spot' + (added !== 1 ? 's' : '') + ' added near {name}', { count: added, name: (home.name || _dt('setlocation.home', 'Home')) }), 'success');
                }
              }
              if (slotEl && slotEl.isConnected) mount(slotEl, props);
            })
            .catch(function (err) {
              console.warn('[DiscoveryPanel] Search failed:', err && err.message || err);
              if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.discoveryFailed', '⚠️ Discovery failed — check your connection.'), 'warning');
            })
            .finally(function () {
              if (_progressTimer) clearInterval(_progressTimer);
              _hideBgScanProgress();
              _endManualScan(slotEl);
            });
        } else {
          if (typeof globalShowToast === 'function') globalShowToast(_dt('panel.discovery.toast.offline', '⚠️ API not available in offline mode.'), 'warning');
          if (_progressTimer) clearInterval(_progressTimer);
          _hideBgScanProgress();
          _endManualScan(slotEl);
        }
      });
    }

    // A scan can already be running when this mount lands (background home
    // change, or a search whose result re-rendered the panel) — the fresh
    // node must come up disabled instead of re-enabling mid-flight.
    _syncScanButtonState(slotEl);

    // ── Save/Unsave buttons on cards ───────────────────────────
    var saveBtns = slotEl.querySelectorAll('.disc-save-btn');
    for (var sb = 0; sb < saveBtns.length; sb++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          _toggleSavePlace(btn.getAttribute('data-id'));
          mount(slotEl, props);
        });
      })(saveBtns[sb]);
    }

    // ── Map buttons ────────────────────────────────────────────
    var mapBtns = slotEl.querySelectorAll('.disc-map-btn');
    for (var mb = 0; mb < mapBtns.length; mb++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var lat = parseFloat(btn.getAttribute('data-lat'));
          var lon = parseFloat(btn.getAttribute('data-lon'));
          var name = btn.getAttribute('data-name');
          if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.open === 'function' && !isNaN(lat) && !isNaN(lon)) {
            // PR-A7: the named map module owns the entrypoint (deep interface).
            window.MapService.open(lat, lon, name);
          }
        });
      })(mapBtns[mb]);
    }

    // ── Home base pill (hero) → open set-location panel ───────
    var homePill = slotEl.querySelector('#disc-hero-home');
    if (homePill) {
      homePill.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.globalOpenSetLocationSubpanel === 'function') {
          if (_setlocStop) _setlocStop();
          _setlocStop = window.globalOpenSetLocationSubpanel({
            onHomeChange: function () {
              if (slotEl && slotEl.isConnected) mount(slotEl, props);
            }
          });
        }
      });
    }

    // ── Condensed view Set Home button → open set-location panel ─
    var condensedHomeBtn = slotEl.querySelector('#disc-set-home-condensed');
    if (condensedHomeBtn) {
      condensedHomeBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.globalOpenSetLocationSubpanel === 'function') {
          if (_setlocStop) _setlocStop();
          _setlocStop = window.globalOpenSetLocationSubpanel({
            onHomeChange: function () {
              if (slotEl && slotEl.isConnected) mount(slotEl, props);
            }
          });
        }
      });
    }

    // Condensed hero home is intentionally non-interactive (shown as plain text).

    // ── Radius pill (hero) → popover dropdown ──────────────────
    var radiusPill = slotEl.querySelector('#disc-hero-radius-btn');
    if (radiusPill) {
      radiusPill.addEventListener('click', function (ev) {
        ev.stopPropagation();
        // Toggle: close if already open
        var existing = document.querySelector('.disc-radius-popover');
        if (existing) {
          existing.remove();
          radiusPill.setAttribute('aria-expanded', 'false');
          return;
        }

        // Build popover
        var popover = document.createElement('div');
        popover.className = 'disc-radius-popover';
        popover.setAttribute('role', 'listbox');
        popover.setAttribute('aria-label', _discT('panel.discovery.radiusToggle', 'Adjust scan radius'));
        radiusPill.setAttribute('aria-expanded', 'true');
        var popHtml = '';
        var currentRadius = String(_readDiscoveryRadius());
        for (var ri = 0; ri < RADII.length; ri++) {
          var r = RADII[ri];
          var isCurrent = currentRadius === r.val;
          popHtml += '<button class="disc-radius-popover-item' + (isCurrent ? ' active' : '') + '" data-val="' + r.val + '" type="button" role="option" aria-selected="' + (isCurrent ? 'true' : 'false') + '">' + _discT('panel.discovery.radiusOpt', '≤ {n} km').replace('{n}', r.val) + '</button>';
        }
        popover.innerHTML = popHtml;

        // Position below the pill
        var pillRect = radiusPill.getBoundingClientRect();
        popover.style.position = 'fixed';
        popover.style.top = (pillRect.bottom + 4) + 'px';
        popover.style.right = (window.innerWidth - pillRect.right) + 'px';
        popover.style.zIndex = '1000';
        document.body.appendChild(popover);

        // Wire option clicks
        var items = popover.querySelectorAll('.disc-radius-popover-item');
        for (var ii = 0; ii < items.length; ii++) {
          (function (item) {
            item.addEventListener('click', function () {
              var val = item.getAttribute('data-val');
              var prevKm = _readDiscoveryRadius();
              var nextKm = parseFloat(val) || 10;
              // Update radius control text
              var valEl = radiusPill.querySelector('.disc-hero-radius-val');
              if (valEl) valEl.textContent = nextKm + ' km';
              try { window.localStorage.setItem('td_disc_radius', String(nextKm)); } catch (_) {}
              radiusPill.setAttribute('aria-expanded', 'false');
              popover.remove();
              // The radius is the SCAN setting, not a list filter (user request):
              // the stored feed stays fully listed at every radius. Growing it
              // names an area the loaded feed has never covered, so it runs the
              // canonical scan again (adds new spots, keeps the existing feed);
              // shrinking only changes the next scan's reach.
              if (nextKm > prevKm) {
                var scanBtn = slotEl.querySelector('#disc-header-add-btn');
                if (scanBtn && !scanBtn.disabled) scanBtn.click();
              }
            });
          })(items[ii]);
        }

        // Close on outside click or Escape
        setTimeout(function () {
          var closePopover = function () {
            popover.remove();
            radiusPill.setAttribute('aria-expanded', 'false');
            document.removeEventListener('click', closer);
            document.removeEventListener('keydown', onKey);
          };
          var closer = function (e) {
            if (!popover.contains(e.target) && e.target !== radiusPill) closePopover();
          };
          var onKey = function (e) { if (e.key === 'Escape') closePopover(); };
          document.addEventListener('click', closer);
          document.addEventListener('keydown', onKey);
        }, 0);
      });
    }

    // ── Condensed plan trip buttons (Curated Spots) ────────────
    var condPlanBtns = slotEl.querySelectorAll('.disc-plan-btn-condensed');
    for (var cp = 0; cp < condPlanBtns.length; cp++) {
      condPlanBtns[cp].addEventListener('click', function (ev) {
        ev.stopPropagation();
        ev.preventDefault();
        var name = this.getAttribute('data-name') || 'Curated Spot';
        var lat = parseFloat(this.getAttribute('data-lat'));
        var lon = parseFloat(this.getAttribute('data-lon'));

        try { if (window.globalRightInspector) window.globalRightInspector.close(); } catch (_) {}
        try { window.__tdPlanTripDestination = { name: name, lat: lat, lon: lon }; } catch (_) {}

        var dbBtn = document.getElementById('dashboard-btn-plan-new');
        if (dbBtn) { dbBtn.click(); return; }
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          try { window.globalShellMode.set('designing'); } catch (_) {}
        }
        var canvas = document.getElementById('shell-canvas');
        if (canvas && typeof window.globalMountTripDesignerView === 'function') {
          window.globalMountTripDesignerView(canvas);
        }
        setTimeout(function () {
          if (typeof window === 'undefined' || typeof window.tdSetField !== 'function') return;
          var c = document.getElementById('shell-canvas');
          if (!c) return;
          window.tdSetField(c, 'tripName', name);
          // Same rule as the detail card's Plan trip: the label holds the NAME,
          // the numbers live on destinationLat/Lon (see the comment above).
          window.tdSetField(c, 'destinationName', name);
          window.tdSetField(c, 'destination', name);
          if (!isNaN(lat) && !isNaN(lon)) {
            window.tdSetField(c, 'destinationLat', lat);
            window.tdSetField(c, 'destinationLon', lon);
          }
          if (typeof window.tdRefreshCompletion === 'function') window.tdRefreshCompletion();
          try { delete window.__tdPlanTripDestination; } catch (_) {}
        }, 600);
      });
    }

    // ── Layout mode ────────────────────────────────────────────
    S.applyLayout(slotEl, '.disc-root', 'disc-root');

    // ── Sidebar badge ──────────────────────────────────────────
    // Phase 1 (reactive badge system): announce on the app event bus;
    // the rail subscribes to discovery:changed and re-syncs its badge.
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
        typeof window.globalAppEventBus.emit === 'function') {
      try {
        window.globalAppEventBus.emit('discovery:changed', { tabId: 'discovery', count: places.length });
      } catch (_) { /* best-effort */ }
    }
  }

  function unmount() {
    _destroyDetailMapPreview();
    _mountedSlotEl = null;
    if (_setlocStop) { _setlocStop(); _setlocStop = null; }
    if (_locationUnsubscribe && typeof _locationUnsubscribe === 'function') {
      _locationUnsubscribe();
      _locationUnsubscribe = null;
    }
    // Release the overflow popover's document click-outside listener so a
    // closed panel never keeps a detached closure (AGENTS.md §6.2 panel
    // cleanup: timers/listeners must be removed on unmount).
    if (_overflowDocListener) {
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        try { document.removeEventListener('click', _overflowDocListener); } catch (_) {}
      }
      _overflowDocListener = null;
    }
    // Same for the item-detail overflow-menu outside-click listener.
    if (_detailDocListener) {
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        try { document.removeEventListener('click', _detailDocListener); } catch (_) {}
      }
      _detailDocListener = null;
    }
  }
  function refresh(slotEl, props) { mount(slotEl, props); }

  // ═════════════════════════════════════════════════════════════════════
  // Background auto-scan after home location changes
  // ═════════════════════════════════════════════════════════════════════

  var _bgScanInProgress = false;
  var _manualScanInProgress = false;   // header CTA's own in-flight scan
  var _mountedSlotEl = null;           // slot whose header CTA mirrors both flags
  var _bgScanLastHomeKey = '';
  var _bgScanLocationWired = false;

  function _isScanBusy() { return _bgScanInProgress || _manualScanInProgress; }

  /** Mirror the shared in-flight state onto the header CTA.
   *  Search Near By starts the SAME Overpass scan the background path runs
   *  (the bottom-right `#disc-bg-scan-progress` pill), so while either is in
   *  flight the button must be un-tappable and say so — otherwise a tap lands
   *  a second request on top of the running one and the pill reports neither
   *  correctly. Re-applied after every mount(): a re-render replaces the node
   *  and would otherwise resurrect an enabled button mid-scan. */
  function _syncScanButtonState(slotEl) {
    var host = slotEl || _mountedSlotEl;
    var btn = host && typeof host.querySelector === 'function' ? host.querySelector('#disc-header-add-btn') : null;
    if (!btn) return;
    // Cached on the NODE (not dataset) — a re-render hands us a fresh button,
    // which captures its own idle label; the old node keeps its own copy.
    if (!btn._discIdleHtml) btn._discIdleHtml = btn.innerHTML;
    var busy = _isScanBusy();
    btn.disabled = busy;
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
    if (btn.classList && typeof btn.classList.toggle === 'function') btn.classList.toggle('disc-btn-busy', busy);
    btn.innerHTML = busy
      ? '<span class="disc-btn-spinner" aria-hidden="true"></span> ' + _esc(_discT('panel.discovery.searchingShort', 'Searching…'))
      : btn._discIdleHtml;
  }

  function _beginManualScan(slotEl) {
    _manualScanInProgress = true;
    _syncScanButtonState(slotEl);
  }

  function _endManualScan(slotEl) {
    _manualScanInProgress = false;
    _syncScanButtonState(slotEl);
  }

  function _homeKey(home) {
    if (!home || typeof home.lat !== 'number' || typeof home.lon !== 'number') return '';
    return home.lat.toFixed(4) + ',' + home.lon.toFixed(4) + '|' + String(home.name || '').trim();
  }

  function _isDiscoveryPluginEnabled() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        return window.globalIsPluginEnabled('discovery') !== false;
      }
    } catch (_) {}
    return true;
  }

  function _ensureBgScanProgressEl() {
    if (typeof document === 'undefined' || !document.body) return null;
    var el = document.getElementById('disc-bg-scan-progress');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'disc-bg-scan-progress';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:9999;min-width:220px;max-width:min(320px,calc(100vw - 24px));padding:10px 12px;border-radius:12px;background:rgba(15,23,42,0.92);border:1px solid rgba(148,163,184,0.18);box-shadow:0 10px 30px rgba(0,0,0,0.35);backdrop-filter:blur(8px);color:#e2e8f0;font:600 12px/1.35 Inter,system-ui,sans-serif;display:none;pointer-events:none;';
    el.innerHTML = '<div class="disc-bg-scan-head" style="display:flex;align-items:flex-start;gap:8px;">' +
        '<div class="disc-bg-scan-icon" aria-hidden="true" style="line-height:1.1;margin-top:1px;"></div>' +
        '<div style="flex:1;min-width:0;">' +
          '<div class="disc-bg-scan-text" style="margin-bottom:2px;"></div>' +
          '<div class="disc-bg-scan-sub" style="margin-bottom:8px;font-weight:500;opacity:.72;"></div>' +
        '</div>' +
      '</div>' +
      '<div class="disc-bg-scan-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" style="height:4px;border-radius:999px;background:rgba(148,163,184,0.18);overflow:hidden;">' +
        '<div class="disc-bg-scan-bar-fill" style="height:100%;width:38%;border-radius:999px;background:linear-gradient(90deg,#06b6d4,#3b82f6);animation:discBgScanPulse 1.2s ease-in-out infinite;"></div>' +
      '</div>' +
      '<div class="disc-bg-scan-meta" style="margin-top:6px;font-weight:600;font-size:11px;opacity:.85;"></div>';
    if (!document.getElementById('disc-bg-scan-progress-style')) {
      var style = document.createElement('style');
      style.id = 'disc-bg-scan-progress-style';
      style.textContent = '@keyframes discBgScanPulse{0%{transform:translateX(-120%)}100%{transform:translateX(320%)}}' +
        '#disc-bg-scan-progress[data-bg-state="success"]{border-color:rgba(16,185,129,0.35);}' +
        '#disc-bg-scan-progress[data-bg-state="error"]{border-color:rgba(239,68,68,0.35);}' +
        '#disc-bg-scan-progress[data-bg-state="success"] .disc-bg-scan-bar-fill{background:linear-gradient(90deg,#10b981,#34d399) !important;animation:none !important;}' +
        '#disc-bg-scan-progress[data-bg-state="error"] .disc-bg-scan-bar-fill{background:linear-gradient(90deg,#ef4444,#f87171) !important;animation:none !important;}' +
        '@media (prefers-reduced-motion:reduce){#disc-bg-scan-progress .disc-bg-scan-bar-fill{animation:none !important;transform:none !important}}';
      document.head.appendChild(style);
    }
    document.body.appendChild(el);
    return el;
  }

  /**
   * Show / update the shared background progress pill.
   *
   * ONE component for every long job: discovery scan, gear import, and trip
   * offline caching all report through it. The pill lives on document.body so it
   * survives panel/view/mode switches while work continues.
   *
   * opts.percent: determinate 0-100 when known (stops pulse). Omit for indeterminate.
   * opts.sub: secondary line.
   * opts.state: 'loading' (default), 'success', or 'error' to show outcome.
   */
  function _showBgScanProgress(text, opts) {
    var el = _ensureBgScanProgressEl();
    if (!el) return;
    var o = opts || {};
    if (el._discBgHideTimer) { try { clearTimeout(el._discBgHideTimer); } catch (_) {} el._discBgHideTimer = null; }
    var state = (o.state === 'success' || o.state === 'error') ? o.state : 'loading';
    el.setAttribute('data-bg-state', state);
    var iconEl = el.querySelector('.disc-bg-scan-icon');
    if (iconEl) iconEl.textContent = state === 'success' ? '✓' : (state === 'error' ? '⚠' : '');
    var textEl = el.querySelector('.disc-bg-scan-text');
    if (textEl) textEl.textContent = text || '';
    var subEl = el.querySelector('.disc-bg-scan-sub');
    if (subEl) {
      subEl.textContent = o.sub || '';
      subEl.style.display = o.sub ? '' : 'none';
      subEl.style.marginBottom = o.sub ? '8px' : '0';
    }
    var bar = el.querySelector('.disc-bg-scan-bar');
    var fill = el.querySelector('.disc-bg-scan-bar-fill');
    var meta = el.querySelector('.disc-bg-scan-meta');
    var determinate = typeof o.percent === 'number' && isFinite(o.percent);
    var pct = determinate ? Math.max(0, Math.min(100, Math.round(o.percent))) : null;
    if (state !== 'loading') { pct = 100; determinate = true; }
    if (bar) {
      if (determinate) bar.setAttribute('aria-valuenow', String(pct));
      else bar.removeAttribute('aria-valuenow');
    }
    if (fill) {
      if (determinate) {
        fill.style.animation = 'none';
        fill.style.width = pct + '%';
      } else {
        fill.style.animation = '';
        fill.style.width = '38%';
      }
    }
    if (meta) meta.textContent = (pct != null && state === 'loading') ? (pct + '%') : '';
    if (state === 'success') el.setAttribute('aria-live', 'polite');
    el.style.display = 'block';
  }

  function _hideBgScanProgress(delayMs) {
    var el = typeof document !== 'undefined' ? document.getElementById('disc-bg-scan-progress') : null;
    if (!el) return;
    var hide = function () { if (el) { el.style.display = 'none'; el._discBgHideTimer = null; } };
    if (el._discBgHideTimer) { try { clearTimeout(el._discBgHideTimer); } catch (_) {} el._discBgHideTimer = null; }
    if (delayMs && delayMs > 0) {
      el._discBgHideTimer = setTimeout(hide, delayMs);
    } else {
      hide();
    }
  }

  function _emitDiscoveryChanged() {
    try {
      var places = _readPlaces();
      if (typeof window !== 'undefined' && window.globalAppEventBus && typeof window.globalAppEventBus.emit === 'function') {
        window.globalAppEventBus.emit('discovery:changed', { tabId: 'discovery', count: places.length });
      }
    } catch (_) {}
  }

  function runBackgroundHomeScan(opts) {
    opts = opts || {};
    if (_bgScanInProgress) return Promise.resolve({ started: false, reason: 'busy' });
    if (!_isDiscoveryPluginEnabled()) return Promise.resolve({ started: false, reason: 'disabled' });

    var home = _readHomeLocation();
    var lat = (typeof opts.lat === 'number') ? opts.lat : home.lat;
    var lon = (typeof opts.lon === 'number') ? opts.lon : home.lon;
    var name = opts.name || home.name || _discT('panel.discovery.home', 'Home Base');
    if (typeof lat !== 'number' || typeof lon !== 'number') {
      return Promise.resolve({ started: false, reason: 'no-home' });
    }
    if (!window.API || typeof window.API.rpc !== 'function') {
      return Promise.resolve({ started: false, reason: 'no-api' });
    }

    // A caller-supplied reach is held to the same cap as the picker's: the
    // background scan is the other place a wide request could still be sent.
    var radiusKm = _clampScanKm((typeof opts.radiusKm === 'number' && opts.radiusKm > 0) ? opts.radiusKm : DISC_SCAN_MAX_KM);
    var radiusM = radiusKm * 1000;
    _bgScanInProgress = true;
    _syncScanButtonState(_mountedSlotEl);
    var startText = _dtf('panel.discovery.bgScanStart', 'Searching nearby {name} ({km} km)…', { name: name, km: radiusKm });
    _showBgScanProgress(startText);
    if (typeof globalShowToast === 'function') {
      globalShowToast(_dtf('panel.discovery.bgScanToastStart', '🧭 Searching nearby {name} within {km} km…', { name: name, km: radiusKm }), 'info');
    }

    return window.API.rpc('fetchNearbyLocations', lat, lon, true, radiusM, 'all')
      .then(function (landmarks) {
        if (!landmarks || !landmarks.length) {
          _showBgScanProgress(_dtf('panel.discovery.bgScanNoResults', 'No nearby spots found around {name}.', { name: name }));
          _hideBgScanProgress(2200);
          return { started: true, added: 0, total: 0 };
        }
        var mergedResult = _mergeLandmarks(landmarks);
        _savePlaces(mergedResult.places);
        _emitDiscoveryChanged();
        // The open sheet must show what the scan just found. Its own
        // `location:changed` subscriber re-mounted it BEFORE this promise
        // resolved (mount reads the PRE-scan places), so without this repaint the
        // panel kept the count it painted on the location change — the reported
        // "0/9 Discovered" over the previous town's spots (user report: "this
        // was not updated when change the location").
        if (_mountedSlotEl && _mountedSlotEl.isConnected) {
          try { mount(_mountedSlotEl, _props); } catch (_) { /* best-effort */ }
        }
        var added = mergedResult.added || 0;
        var doneText = added > 0
          ? (added === 1
              ? _dtf('panel.discovery.bgScanDoneOne', 'Added 1 new spot near {name}.', { name: name })
              : _dtf('panel.discovery.bgScanDoneMany', 'Added {count} new spots near {name}.', { count: added, name: name }))
          : _dtf('panel.discovery.bgScanNoNew', 'No new spots found near {name}.', { name: name });
        _showBgScanProgress(doneText);
        _hideBgScanProgress(2600);
        if (!_warnDegradedScan(landmarks) && typeof globalShowToast === 'function') {
          globalShowToast(added > 0 ? ('📍 ' + doneText) : ('ℹ️ ' + doneText), added > 0 ? 'success' : 'info');
        }
        return { started: true, added: added, total: landmarks.length };
      })
      .catch(function (err) {
        console.warn('[DiscoveryPanel] Background scan failed:', err && err.message || err);
        _showBgScanProgress(_discT('panel.discovery.bgScanFailed', 'Nearby search failed. You can try Search Near By later.'));
        _hideBgScanProgress(2600);
        if (typeof globalShowToast === 'function') {
          globalShowToast(_discT('panel.discovery.bgScanFailedToast', '⚠️ Nearby discovery scan failed. Check your connection and try again.'), 'warning');
        }
        return { started: true, error: true };
      })
      .finally(function () {
        _bgScanInProgress = false;
        _syncScanButtonState(_mountedSlotEl);
      });
  }

  function _handleHomeLocationChanged(payload) {
    try {
      var home = _readHomeLocation();
      if (payload && payload.coords && typeof payload.coords.lat === 'number') {
        home = { lat: payload.coords.lat, lon: payload.coords.lon, name: payload.name || home.name || '' };
      } else if (payload && typeof payload.lat === 'number') {
        home = { lat: payload.lat, lon: payload.lon, name: payload.name || home.name || '' };
      }
      var key = _homeKey(home);
      if (!key) return;
      if (!_bgScanLastHomeKey) {
        // Baseline on first observation: do not auto-scan existing/default state on boot.
        _bgScanLastHomeKey = key;
        return;
      }
      if (key === _bgScanLastHomeKey) return;
      _bgScanLastHomeKey = key;
      if (!_isDiscoveryPluginEnabled()) return;
      // The user's OWN radius, the same one the "Search Near By" button uses
      // (`_readDiscoveryRadius`). A hardcoded 10 km here meant a home move
      // quietly scanned a tenth of the area the panel header stated, so the
      // sheet could honestly say "50 km" while finding nothing the reader could
      // see — and the old home's spots stayed behind as "0/9".
      runBackgroundHomeScan({ lat: home.lat, lon: home.lon, name: home.name, radiusKm: _readDiscoveryRadius() });
    } catch (_) {}
  }

  function _wireAutoScanOnHomeChange() {
    if (_bgScanLocationWired) return;
    _bgScanLocationWired = true;
    try { _bgScanLastHomeKey = _homeKey(_readHomeLocation()); } catch (_) { _bgScanLastHomeKey = ''; }
    try {
      if (typeof window !== 'undefined' && window.globalLocationStore && typeof window.globalLocationStore.onChange === 'function') {
        window.globalLocationStore.onChange(_handleHomeLocationChanged);
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.globalAppEventBus && typeof window.globalAppEventBus.on === 'function') {
        window.globalAppEventBus.on('location:changed', _handleHomeLocationChanged);
      }
    } catch (_) {}
  }

  _wireAutoScanOnHomeChange();

  // ═════════════════════════════════════════════════════════════════════
  // Export
  // ═════════════════════════════════════════════════════════════════════

  var DiscoveryPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(_readPlaces()); },
    runBackgroundHomeScan: runBackgroundHomeScan
  };

  if (typeof window !== 'undefined') {
    window.DiscoveryPanel = DiscoveryPanel;
    // THE SHARED BACKGROUND-PROGRESS COMPONENT. Published on this panel's
    // EXISTING bridge (no new global): any long job reports through the pill
    // discovery already ships — the gear import is the first caller.
    DiscoveryPanel.showBackgroundProgress = _showBgScanProgress;
    DiscoveryPanel.hideBackgroundProgress = _hideBgScanProgress;
  }
})();

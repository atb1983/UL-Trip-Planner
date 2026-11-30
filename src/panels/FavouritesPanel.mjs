/**
 * FavouritesPanel — From-scratch rewrite matching proposal/favourites_panel_mockup.html.
 * =====================================================================================
 * Layout:
 *   Header:   Hero banner (star icon + "Your Favourite Locations" + stats) + View toggle
 *   Toolbar:  Search saved + Sort select + Select All checkbox
 *   Chips:    Category filter pills (horizontal scroll)
 *   Bulk bar: Hidden bulk action bar (shown on checkbox selection)
 *   Grid/Table view (3-column grid by default)
 *   Empty state (when no locations)
 *
 * Architecture: sheet-condensed / sheet-full-only dual-pane + panel-open-full-btn.
 * Registered as window.FavouritesPanel = { mount, unmount, refresh, getContent }.
 * NO `import` / `export` — GAS include-pipeline.
 *
 * Data layer: localStorage (td_favourite_places) + MongoDB (API.rpc).
 * Subpanel: globalRightInspector.openSubPanel('fav-edit', { title, icon, props }).
 */

(function () {
  'use strict';

  var S = window._sharedPanel;
  function _ft(k, fb) {
    try { return (S && S.t && S.t(k, fb)) || (window.globalT && window.globalT(k, fb)) || fb || k; } catch (_) { return fb || k; }
  }
  function _ftf(k, fb, vars) {
    var s = _ft(k, fb);
    if (vars) { for (var vk in vars) { if (Object.prototype.hasOwnProperty.call(vars, vk)) s = String(s).split('{' + vk + '}').join(String(vars[vk])); } }
    return s;
  }
  // ═════════════════════════════════════════════════════════════════════
  // Constants
  // ═════════════════════════════════════════════════════════════════════

  var PANEL_ID = 'favourites-v2';
  var SYNC_PENDING_KEY = 'td_fav_pending_sync';

  // Location categories — single source of truth lives in
  // _shared-panel.mjs (window._sharedPanel.categories), shared with the
  // Discovery panel. The local fallbacks keep this panel working in
  // partial shells / tests that stub _sharedPanel.
  var _CATS = (window._sharedPanel && window._sharedPanel.categories) || null;
  var CAT_EMOJI = (_CATS && _CATS.CAT_EMOJI) || {
    'Peak': '⛰️', 'Lake': '🌊', 'Camp': '⛺', 'Trail': '🥾',
    'Beach': '🏖️', 'Viewpoint': '🔭', 'Desert': '🏜️', 'Other': '📍'
  };
  var CAT_HERO = (_CATS && _CATS.CAT_HERO) || {
    'Peak':      'linear-gradient(135deg, rgba(139,92,246,0.25) 0%, rgba(59,130,246,0.10) 100%)',
    'Lake':      'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(16,185,129,0.10) 100%)',
    'Camp':      'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
    'Trail':     'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(251,191,36,0.10) 100%)',
    'Beach':     'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(99,102,241,0.10) 100%)',
    'Viewpoint': 'linear-gradient(135deg, rgba(99,102,241,0.25) 0%, rgba(139,92,246,0.10) 100%)',
    'Desert':    'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(239,68,68,0.10) 100%)',
    'Other':     'linear-gradient(135deg, rgba(100,116,139,0.25) 0%, rgba(148,163,184,0.10) 100%)'
  };
  var ALL_CATS = (_CATS && _CATS.ALL_CATS) || ['All', 'Peak', 'Lake', 'Camp', 'Trail', 'Beach', 'Viewpoint', 'Desert', 'Other'];
  var SORTED_CATS = (_CATS && _CATS.SORTED_CATS) || ALL_CATS.slice(1).sort();

  // SAMPLE_IMAGES fallback when no image URL is set
  var SAMPLE_IMAGES = [
    'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&h=400&fit=crop',
    'https://images.unsplash.com/photo-1439066615861-d1af74d74000?w=600&h=400&fit=crop',
    'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&h=400&fit=crop',
    'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=600&h=400&fit=crop',
    'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=600&h=400&fit=crop',
    'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&h=400&fit=crop'
  ];

  // ═════════════════════════════════════════════════════════════════════
  // Helpers
  // ═════════════════════════════════════════════════════════════════════

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }


  function _favSvg(name, fallback) {
    var paths = {
      pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path><circle cx="12" cy="11" r="2"></circle>',
      search: '<circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4 4"></path>',
      close: '<path d="M6 6l12 12"></path><path d="M18 6 6 18"></path>',
      star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z"></path>',
      trash: '<path d="M4 7h16"></path><path d="M9 7V5h6v2"></path><path d="M8 7l1 12h6l1-12"></path><path d="M10 11v5"></path><path d="M14 11v5"></path>',
      home: '<path d="M3 10.5 12 3l9 7.5"></path><path d="M5.5 9.5V20h13V9.5"></path><path d="M10 20v-5h4v5"></path>'
    };
    var p = paths[name];
    if (!p) return fallback || '';
    return '<svg class="ul-ico-svg fav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }

  /** Check if a location with the same name or coords already exists.
   *  Returns the matching place object, or null if no duplicate found.
   *  Skips the place with excludeId (for edit-mode updates). */
  function _findDuplicate(name, lat, lon, excludeId) {
    var places = _allPlaces || _loadFromLocal();
    var nameNorm = String(name || '').trim().toLowerCase();
    for (var di = 0; di < places.length; di++) {
      var p = places[di];
      if (!p || (excludeId && p.id === excludeId)) continue;
      // Check name match (case-insensitive)
      if (nameNorm && String(p.name || '').trim().toLowerCase() === nameNorm) return p;
      // Check lat/lon match (within ~100m / 0.001 degrees)
      if (lat != null && lon != null && p.lat != null && p.lon != null) {
        var latDiff = Math.abs(parseFloat(lat) - parseFloat(p.lat));
        var lonDiff = Math.abs(parseFloat(lon) - parseFloat(p.lon));
        if (latDiff < 0.001 && lonDiff < 0.001) return p;
      }
    }
    return null;
  }

  function _escUrl(s) {
    return String(s || '').replace(/'/g, "\\'").replace(/\\/g, '\\\\');
  }

  function _countCategories(places) {
    var cs = {};
    for (var i = 0; i < places.length; i++) {
      cs[places[i].category || 'Other'] = 1;
    }
    return Object.keys(cs).length;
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
   *  Reads canonical globalLocationStore (getHomeLocationFlat),
   *  falls back to legacy td_home_location. No hardcoded default. */
  function _readHomeLocation() {
    // Canonical store (writes user_location_coords + user_location_name)
    try {
      var store = window.globalLocationStore;
      if (store && typeof store.getHomeLocationFlat === 'function') {
        var loc = store.getHomeLocationFlat();
        if (loc && loc.lat != null) {
          return { name: loc.name || '', lat: loc.lat, lon: loc.lon };
        }
      }
    } catch (_) {}
    // Legacy fallback
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_home_location');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.lat != null) return parsed;
      }
    } catch (_) {}
    return { name: '', lat: null, lon: null };
  }

  function _hasHomeLocation() {
    var h = _readHomeLocation();
    return h.lat != null && h.lon != null;
  }

  // ═════════════════════════════════════════════════════════════════════
  // Map helpers
  // ═════════════════════════════════════════════════════════════════════

  // The hand-rolled Slippy-map raster helper (`_latLonToTile` / `_osmTileUrl`)
  // that painted the detail preview as an OSM `background-image` is RETIRED:
  // the preview is a real map again, drawn through the canonical preview seam
  // (`_mapPreviewHostHtml` + `mapLeaflet.renderLocationPreview`), so it honours
  // the user's basemap choice and shows the tiles the service worker has
  // cached. A static tile from one fixed tile server could do neither — a
  // topo-warmed offline area still rendered an empty box.

  /** Open the canonical inspector MapPanel, never the legacy MapView modal. */
  function _openCanonicalMap(props) {
    // Shared mapLeaflet owns normalization + the canonical read-only
    // multi-location Inspector route. Keep this local wrapper only as a
    // defensive early-boot fallback for isolated/test environments.
    props = Object.assign({}, props || {}, { readOnly: true });
    try {
      if (window.mapLeaflet && typeof window.mapLeaflet.openReadOnlyLocationsMap === 'function') {
        var sharedPoints = Array.isArray(props.waypoints) ? props.waypoints : [];
        if (window.mapLeaflet.openReadOnlyLocationsMap(sharedPoints, props)) return true;
      }
    } catch (_) {}
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        var mounted = window.globalRightInspector.mountPanel('map', props, { push: true });
        if (mounted !== false) return true;
      }
    } catch (_) {}
    // Do not use globalShowPanel here: its fallback renders getContent() as
    // static modal HTML and does not boot Leaflet or hydrate Favourite markers.
    try {
      if (typeof globalShowToast === 'function') {
        globalShowToast(_ft('toast.map.unavailable','Map view is not available right now.'), 'warning');
      }
    } catch (_) {}
    return false;
  }

  /**
   * Canonical preview host for the detail map: `mapLeaflet.mapPreviewHtml`
   * with `id: null`, i.e. a PRIVATE host.
   *
   * Private on purpose — the fav-detail subpanel STACKS (the inspector appends
   * an overlay per panelId), so the Add/Edit subpanel's SetLocationPicker
   * preview, which takes the SHARED `#map-view-modal` singleton, is regularly
   * mounted underneath the detail. Two shared hosts cannot both hold that one
   * modal, so a single-place preview here draws its own instance — the same
   * rule the Trip Route widget and the canvas preview follow. Class pair and
   * markup still come from the one canonical builder, so MapPanel.css owns the
   * box. Returns '' when the map module has not loaded yet, leaving the
   * wrapper's own placeholder in place.
   */
  function _mapPreviewHostHtml(ariaLabel) {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (!ml || typeof ml.mapPreviewHtml !== 'function') return '';
    return ml.mapPreviewHtml({ id: null, ariaLabel: ariaLabel, extraClass: 'fav-v2-detail-map-canvas' });
  }

  /**
   * Draw the detail preview's private map. The host slot is remembered in
   * `_detailMapHost` so unmount()/re-render can tear the instance down
   * (AGENTS.md §6.2 panel cleanup) instead of leaving Leaflet's listeners on a
   * detached node. The seam handles Leaflet still loading (it schedules itself
   * and leaves the placeholder alone offline).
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

  // ═════════════════════════════════════════════════════════════════════
  // Persistence helpers
  // ═════════════════════════════════════════════════════════════════════

  function _getViewMode() {
    try { return window.localStorage.getItem('td_fav_view_mode') || 'grid'; } catch (_) { return 'grid'; }
  }
  function _setViewMode(mode) {
    try { window.localStorage.setItem('td_fav_view_mode', mode); } catch (_) {}
  }
  function _getGroupBy() {
    try {
      var gbRaw = window.localStorage.getItem('td_fav_group_by');
      if (gbRaw !== null) return gbRaw !== 'false';
    } catch (_) {}
    return true;
  }
  function _getSortOrder() {
    try { return window.localStorage.getItem('td_fav_sort_order') || 'az'; } catch (_) { return 'az'; }
  }
  function _setSortOrder(order) {
    try { window.localStorage.setItem('td_fav_sort_order', order); } catch (_) {}
  }

  // ═════════════════════════════════════════════════════════════════════
  // Data layer
  // ═════════════════════════════════════════════════════════════════════

  var _allPlaces = null;
  var _setlocStop = null;  // stop() from the canonical location-picker opener
  var _pendingChanges = null;  // lazy-loaded array of {type:'save'|'delete', data:obj|id}
  var _activeCatFilter = 'All';  // persisted category chip selection across remounts

  // ── Pending sync persistence ────────────────────────────────────────
  function _savePendingToLocal() {
    try {
      if (_pendingChanges && _pendingChanges.length) {
        window.localStorage.setItem(SYNC_PENDING_KEY, JSON.stringify(_pendingChanges));
      } else {
        window.localStorage.removeItem(SYNC_PENDING_KEY);
      }
    } catch (_) {}
  }

  function _loadPendingFromLocal() {
    if (!_pendingChanges) {
      _pendingChanges = [];
      try {
        var raw = window.localStorage && window.localStorage.getItem(SYNC_PENDING_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) _pendingChanges = parsed;
        }
      } catch (_) {}
    }
    return _pendingChanges;
  }

  function _addPendingChange(type, data) {
    _loadPendingFromLocal();
    // Dedupe: if same save-type+id already pending, update it instead of duplicating
    if (type === 'save' && data && data.id) {
      for (var pi = 0; pi < _pendingChanges.length; pi++) {
        if (_pendingChanges[pi].type === 'save' && _pendingChanges[pi].data && _pendingChanges[pi].data.id === data.id) {
          _pendingChanges[pi].data = data;
          _savePendingToLocal();
          return;
        }
      }
    }
    _pendingChanges.push({ type: type, data: data });
    _savePendingToLocal();
  }

  function _removePendingChange(type, id) {
    _loadPendingFromLocal();
    _pendingChanges = _pendingChanges.filter(function (c) {
      if (c.type !== type) return true;
      if (type === 'save' && c.data && c.data.id === id) return false;
      if (type === 'delete' && c.data === id) return false;
      return true;
    });
    _savePendingToLocal();
  }

  /** Drop rows whose delete is still outstanding. The cloud answer keeps
   *  carrying a row until its delete request lands, so applying it unfiltered
   *  resurrects an item the user already deleted (the local copy is pruned at
   *  delete time, the server copy is not). The filter is released by the same
   *  success that clears the pending entry — the panel's own request, or a
   *  retry — so a delete is hidden exactly until it is confirmed gone. */
  function _withoutPendingDeletes(places) {
    if (!places || !places.length) return places || [];
    var pending = _loadPendingFromLocal();
    if (!pending.length) return places;
    var deleted = {};
    var hasDeletes = false;
    for (var pi = 0; pi < pending.length; pi++) {
      var c = pending[pi];
      if (c && c.type === 'delete' && c.data) { deleted[c.data] = true; hasDeletes = true; }
    }
    if (!hasDeletes) return places;
    return places.filter(function (p) { return !(p && deleted[p.id]); });
  }

  function _loadFromLocal() {
    var places = [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_favourite_places');
      if (raw) places = JSON.parse(raw);
    } catch (_) {}
    return Array.isArray(places) ? places : [];
  }

  function _saveLocal(places) {
    try { window.localStorage.setItem('td_favourite_places', JSON.stringify(places)); } catch (_) {}
  }

  // PR-R1.7 deterministic mutation invalidation: after a favourites
  // mutation, cached getFavoritePlaces entries and the inspiration
  // widget's raw favourites cache are stale and must not be served.
  function _invalidateFavouriteCaches() {
    try {
      if (window.AppCache && typeof window.AppCache.invalidateMethod === 'function') {
        window.AppCache.invalidateMethod('getFavoritePlaces');
      }
      if (window.localStorage) {
        window.localStorage.removeItem('insp_cache_favorites');
        window.localStorage.removeItem('insp_cache_favorites_timestamp');
      }
    } catch (_) {}
  }

  function _loadPlaces(callback) {
    if (_allPlaces !== null) {
      if (callback) callback(_allPlaces);
      return;
    }
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('getFavouritePlaces').then(function (members) {
        if (members && Array.isArray(members) && members.length > 0) {
          // The cloud answer is enough to see the list, but not enough to
          // paint it: a pending delete has not landed yet, so the row is
          // still in the answer. _withoutPendingDeletes is what keeps a
          // refresh/remount from resurrecting a deleted favourite.
          _allPlaces = _withoutPendingDeletes(members);
          _saveLocal(_allPlaces);
        } else {
          _allPlaces = _loadFromLocal();
        }
        if (callback) callback(_allPlaces);
      }).catch(function () {
        _allPlaces = _loadFromLocal();
        if (callback) callback(_allPlaces);
      });
    } else {
      _allPlaces = _loadFromLocal();
      if (callback) callback(_allPlaces);
    }
  }

  function _refreshPlaces(callback) {
    _allPlaces = null;
    _loadPlaces(callback);
  }

  function _savePlace(placeObj, callback) {
    if (!placeObj.id) placeObj.id = 'fav-' + Date.now();
    var places = _allPlaces || _loadFromLocal();
    var idx = -1;
    for (var i = 0; i < places.length; i++) {
      if (places[i].id === placeObj.id) { idx = i; break; }
    }
    if (idx !== -1) {
      places[idx] = placeObj;
    } else {
      places.unshift(placeObj);
    }
    _allPlaces = places;
    _saveLocal(places);
    _invalidateFavouriteCaches();
    // Remove any previous pending save for this same id (re-save replaces it)
    _removePendingChange('save', placeObj.id);
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('saveFavouritePlace', placeObj).then(function () {
        _removePendingChange('save', placeObj.id);
        if (callback) callback(true);
      }).catch(function () {
        _addPendingChange('save', placeObj);
        if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.saveNotSynced','⚠️ Save not synced to cloud — saved locally.'), 'warning');
        if (callback) callback(true);
      });
    } else {
      if (callback) callback(true);
    }
  }

  function _deletePlace(placeId, callback) {
    var places = _allPlaces || _loadFromLocal();
    _allPlaces = places.filter(function (p) { return p.id !== placeId; });
    _saveLocal(_allPlaces);
    _invalidateFavouriteCaches();
    // Remove any pending save for this id (delete supersedes save)
    _removePendingChange('save', placeId);
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('deleteFavouritePlace', placeId).then(function () {
        _removePendingChange('delete', placeId);
        if (callback) callback(true);
      }).catch(function () {
        _addPendingChange('delete', placeId);
        if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.deleteNotSynced','⚠️ Delete not synced to cloud.'), 'warning');
        if (callback) callback(true);
      });
    } else {
      if (callback) callback(true);
    }
  }

  function _deletePlacesBatch(ids, callback) {
    if (!ids || !ids.length) { if (callback) callback(true); return; }
    var places = _allPlaces || _loadFromLocal();
    var idMap = {};
    for (var di = 0; di < ids.length; di++) { idMap[ids[di]] = true; }
    _allPlaces = places.filter(function (p) { return !idMap[p.id]; });
    _saveLocal(_allPlaces);
    _invalidateFavouriteCaches();
    _selectedIds = {};
    // Remove any pending saves for these ids (delete supersedes save)
    for (var ri = 0; ri < ids.length; ri++) { _removePendingChange('save', ids[ri]); }
    if (window.API && typeof window.API.rpc === 'function') {
      var chain = Promise.resolve();
      var failedAny = false;
      for (var bi = 0; bi < ids.length; bi++) {
        chain = chain.then(function (id) {
          return function () { return window.API.rpc('deleteFavouritePlace', id).then(function () {
            _removePendingChange('delete', id);
          }).catch(function () {
            _addPendingChange('delete', id);
            failedAny = true;
          }); };
        }(ids[bi]));
      }
      chain.then(function () {
        if (failedAny) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.someDeletesNotSynced','⚠️ Some deletes not synced to cloud.'), 'warning');
        } else {
          if (typeof globalShowToast === 'function') globalShowToast(_ftf('toast.fav.deletedMany','🗑️ {n} location(s) deleted.',{n:ids.length}), 'info');
          _announce(_slotEl, ids.length + (ids.length === 1 ? ' location deleted.' : ' locations deleted.'));
        }
        if (callback) callback(true);
      });
    } else {
      if (typeof globalShowToast === 'function') globalShowToast(_ftf('toast.fav.deletedMany','🗑️ {n} location(s) deleted.',{n:ids.length}), 'info');
      if (callback) callback(true);
    }
  }

  // ═════════════════════════════════════════════════════════════════════
  // Confirmation helpers — route destructive delete UX through the app's
  // shared globalShowConfirmDialogV2 (defined in ModalsController.html).
  // Mirrors the WidgetActionMenu.handleHide pattern: defensive guard if the
  // shared dialog module is unavailable (test env, early boot, or load-
  // order race — FavouritesPanel.mjs is loaded AFTER ModalsController so
  // the dialog is normally ready by the time the user can click delete).
  // ═════════════════════════════════════════════════════════════════════

  function _confirmAndDeletePlace(id, name, slotEl, props) {
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: 'Delete "' + (name || 'this favourite') + '"?',
        message: 'This favourite location will be removed from your saved places.',
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        iconHtml: '🗑️',
        type: 'danger',
        onConfirm: function () {
          // Guard against the user navigating away while the modal was open —
          // slotEl.isConnected flips to false once FavouritesPanel.unmount()
          // clears _slotEl/_props. Skip silently rather than calling
          // mount() on a detached subtree or re-running the RPC.
          if (!slotEl || !slotEl.isConnected) return;
          _deletePlace(id, function (success) {
            if (success) {
              if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.deleted','🗑️ Location deleted.'), 'info');
              if (slotEl.isConnected) mount(slotEl, props);
            }
          });
        }
      });
      return;
    }
    // Defensive fallback — dialog module not loaded yet (rare; load order is
    // ModalsController before FavouritesPanel per index-shell.html). Don't
    // silently delete: log only and let the user retry.
    console.warn('[FavouritesPanel] globalShowConfirmDialogV2 unavailable — skipped delete of ' + id);
  }

  function _confirmAndDeletePlacesBatch(ids, slotEl, props) {
    if (!ids || !ids.length) return;
    var n = ids.length;
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: n === 1 ? 'Delete selected favourite?' : 'Delete ' + n + ' favourites?',
        message: 'These ' + n + ' favourite location' + (n > 1 ? 's' : '') + ' will be removed from your saved places.',
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        iconHtml: '🗑️',
        type: 'danger',
        onConfirm: function () {
          // Same stale-callback guard as the single-delete helper above —
          // bail if the panel unmounted while the modal was visible.
          if (!slotEl || !slotEl.isConnected) return;
          _deletePlacesBatch(ids, function (success) {
            if (success) {
              _deselectAll();
              if (slotEl.isConnected) mount(slotEl, props);
            }
          });
        }
      });
      return;
    }
    console.warn('[FavouritesPanel] globalShowConfirmDialogV2 unavailable — skipped bulk delete of ' + n + ' favourite' + (n > 1 ? 's' : ''));
  }

  function _enrichPlaces(places) {
    var home = _readHomeLocation();
    for (var i = 0; i < places.length; i++) {
      var p = places[i];
      if (!p.category) p.category = 'Other';
      if (home.lat != null && home.lon != null && p.lat != null && p.lon != null) {
        p.dist = _haversine(home.lat, home.lon, p.lat, p.lon);
      }
    }
    return places;
  }

  function _sortPlaces(places, order) {
    order = order || _getSortOrder();
    var sorted = places.slice();
    if (order === 'az') {
      sorted.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    } else if (order === 'nearby') {
      sorted.sort(function (a, b) { return (a.dist || 99999) - (b.dist || 99999); });
    } else if (order === 'cat') {
      sorted.sort(function (a, b) { return (a.category || 'Other').localeCompare(b.category || 'Other'); });
    } else if (order === 'recent') {
      sorted.sort(function (a, b) {
        var ta = parseInt((a.id || '').replace('fav-', ''), 10) || 0;
        var tb = parseInt((b.id || '').replace('fav-', ''), 10) || 0;
        return tb - ta;
      });
    }
    return sorted;
  }

  // ═════════════════════════════════════════════════════════════════════
  // CSS Injection — exact mockup styles
  // ═════════════════════════════════════════════════════════════════════

  var _cssInjected = false;
  function _injectCss() {
    if (_cssInjected) return;
    _cssInjected = true;
    // Inject shared panel CSS (view-toggle, open-full-btn, panel-header).
    // Panel-specific CSS lives in src/panels/FavouritesPanel.css — included
    // as a <style> tag in index-shell.html before this script loads.
    var S = window._sharedPanel;
    if (S && typeof S.injectSharedCss === 'function') S.injectSharedCss();
  }

  // ═════════════════════════════════════════════════════════════════════
  // Bulk selection state
  // ═════════════════════════════════════════════════════════════════════

  var _selectedIds = {};
  function _toggleSelect(id) {
    if (_selectedIds[id]) { delete _selectedIds[id]; } else { _selectedIds[id] = true; }
  }
  function _selectAll(ids) {
    _selectedIds = {};
    for (var i = 0; i < ids.length; i++) { _selectedIds[ids[i]] = true; }
  }
  function _deselectAll() { _selectedIds = {}; }
  function _countSelected() { return Object.keys(_selectedIds).length; }

  // ═════════════════════════════════════════════════════════════════════
  // Build functions
  // ═════════════════════════════════════════════════════════════════════

  function _buildHero(places, actionsHtml, overflowHtml) {
    var total = places.length;
    var minDist = null;
    for (var i = 0; i < places.length; i++) {
      if (places[i].dist != null && (minDist == null || places[i].dist < minDist)) {
        minDist = places[i].dist;
      }
    }
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    var distText = minDist != null ? (minDist + ' km') : '—';

    var categoryCount = _countCategories(places);

    return '<div class="fav-v2-hero panel-hero-tinted panel-hero-tint--pink">' +
      '<div class="fav-v2-hero-top">' +
        '<div class="fav-v2-hero-ico" aria-hidden="true"><img class="sheet-title-icon-img" src="assets/svg/plugins/favourites.svg" alt="" aria-hidden="true" draggable="false"></div>' +
        '<div class="fav-v2-hero-body">' +
          '<div class="fav-v2-hero-title">' + S.t('panel.favourites.title', 'Your Favourite Locations') + '</div>' +
          '<div class="fav-v2-hero-sub">' + S.t('panel.favourites.subtitle', 'Your saved places, ready to drop into any trip') + '</div>' +
        '</div>' +
        '<div class="fav-v2-hero-home' + (hasHome ? '' : ' fav-v2-hero-home-unset') + '" id="fav-hero-home" role="button" tabindex="0" aria-label="' + (hasHome ? S.t('panel.favourites.changeHome', 'Change home base') : S.t('panel.favourites.setHomeBase', 'Set home base')) + '">' +
          '<div class="fav-v2-hero-home-label">' + S.t('panel.favourites.homeBase', 'Home Base') + '</div>' +
          '<b class="fav-v2-hero-home-val">' + _esc(hasHome ? home.name : S.t('panel.favourites.setHome', 'Set home →')) + '</b>' +
        '</div>' +
        (overflowHtml || '') +
      '</div>' +
      '<div class="fav-v2-hero-bar">' +
        '<div class="fav-v2-hero-stats">' +
          // Plural agreement: Spanish rendered "1 guardados" / "1 categorías".
          '<span class="fav-v2-hero-stat"><span class="fav-stat-ico" aria-hidden="true">' + _favSvg('pin','📍') + '</span> <strong>' + total + '</strong> ' + _t(total === 1 ? 'panel.favourites.savedOne' : 'panel.favourites.saved', 'saved') + '</span>' +
          '<span class="fav-v2-hero-stat">📐 <strong class="fav-v2-hero-accent">' + distText + '</strong> ' + _t('panel.favourites.nearest', 'nearest') + '</span>' +
          '<span class="fav-v2-hero-stat"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0l-7-7A2 2 0 0 1 3 12.2V5a2 2 0 0 1 2-2h7.2a2 2 0 0 1 1.4.6l7 7a2 2 0 0 1 0 2.8z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle></svg> <strong class="fav-v2-hero-warning">' + categoryCount + '</strong> ' + _t(categoryCount === 1 ? 'panel.favourites.categoriesOne' : 'panel.favourites.categories', 'categories') + '</span>' +
        '</div>' +
        (actionsHtml || '') +
      '</div>' +
    '</div>';
  }

  /** Hero header: the canonical hero banner on the LEFT plus a base-location
   *  map tile on the RIGHT (matches the other location-aware panels). When no
   *  home base is set the map tile is omitted and the hero's unset pill
   *  handles the prompt. Clicking the map tile opens SetLocation. */
  function _buildHeroHeader(places, actionsHtml, overflowHtml) {
    var hero = _buildHero(places, actionsHtml, overflowHtml);
    return '<div class="fav-v2-hero-row">' + hero + '</div>';
  }

  function _buildCatChipsInner(places, activeCat) {
    activeCat = activeCat || 'All';
    var counts = {};
    for (var i = 0; i < places.length; i++) {
      var cat = places[i].category || 'Other';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    var total = places.length;
    var html = '<button class="fav-v2-cat-chip' + (activeCat === 'All' ? ' active' : '') + '" data-cat="all" type="button">All (' + total + ')</button>';
    for (var cs = 0; cs < SORTED_CATS.length; cs++) {
      var cn = SORTED_CATS[cs];
      var cnt = counts[cn] || 0;
      if (cnt === 0 && activeCat !== cn) continue;
      html += '<button class="fav-v2-cat-chip' + (activeCat === cn ? ' active' : '') + '" data-cat="' + cn + '" type="button">' + (CAT_EMOJI[cn] || '📍') + ' ' + cn + (cnt > 0 ? ' (' + cnt + ')' : '') + '</button>';
    }
    return html;
  }

  /** Combined toolbar: select-all, category filters, then search. */
  function _buildToolbar(places, activeCat) {
    var chips = '<div class="fav-v2-cat-chips fav-v2-toolbar-filters" role="group" aria-label="' + _t('panel.favourites.categoryFilter', 'Category filter') + '">' +
      _buildCatChipsInner(places || [], activeCat) + '</div>';
    return '<div class="fav-v2-toolbar fav-v2-toolbar-combined">' +
      '<label class="panel-select-all-wrap" for="fav-select-all-cb">' +
        '<input type="checkbox" id="fav-select-all-cb">' +
        '<span id="fav-select-all-label">' + _esc(_ft('panel.fav.selectAll', 'Select all')) + '</span>' +
      '</label>' +
      chips +
      '<div class="fav-v2-search-wrap">' +
        '<span class="fav-v2-search-ico" aria-hidden="true">' + _favSvg('search','🔍') + '</span>' +
        '<input class="search-input-canonical" type="text" id="fav-panel-search" placeholder="' + _esc(_ft('panel.fav.searchPlaceholder', 'Search saved locations…')) + '" aria-label="' + _esc(_ft('panel.fav.searchAria', 'Search saved locations')) + '">' +
        '<button type="button" class="fav-search-clear" id="fav-search-clear" aria-label="' + _esc(_ft('panel.fav.clearSearch', 'Clear search')) + '" style="display:none">' + _favSvg('close','✕') + '</button>' +
      '</div>' +
    '</div>';
  }

  function _buildCatChips(places, activeCat) {
    activeCat = activeCat || 'All';
    return '<div class="fav-v2-cat-chips" role="group" aria-label="' + _t('panel.favourites.categoryFilter', 'Category filter') + '">' +
      _buildCatChipsInner(places, activeCat) + '</div>';
  }

  function _buildGridCard(p, idx) {
    var ico = CAT_EMOJI[p.category] || '📍';
    var imgSrc = p.image || p.imgUrl || SAMPLE_IMAGES[idx % SAMPLE_IMAGES.length];
    var hasImg = imgSrc && imgSrc.indexOf('http') === 0;

    var imgHtml;
    if (hasImg) {
      imgHtml = '<div class="panel-card-hero" style="background-image:url(\'' + _escUrl(imgSrc) + '\')">';
    } else {
      imgHtml = '<div class="panel-card-hero panel-card-hero-fallback">' + ico + '</div>';
    }
    imgHtml +=
      '<div class="panel-card-badge panel-card-badge--cat">' + ico + ' ' + _esc(p.category || 'Other') + '</div>' +
      (p.dist != null ? '<div class="panel-card-badge panel-card-badge--dist"><span aria-hidden="true">' + _favSvg('pin','📍') + '</span> ' + p.dist + ' km</div>' : '') +
    '</div>';

    return '<div class="panel-card fav-v2-card fav-v2-card-item" data-fav-idx="' + idx + '" data-cat="' + (p.category || 'Other') + '" data-id="' + (p.id || '') + '" tabindex="0" role="button" aria-label="' + _esc(_ft('panel.fav.viewPlace', 'View {name}').replace(/\{name\}/g, p.name || '')) + '">' +
      '<div class="fav-v2-card-chk" data-chk-id="' + (p.id || '') + '"><span class="box">✓</span><input type="checkbox" aria-label="' + _t('panel.favourites.selectName', 'Select {name}').replace(/\{name\}/g, _esc(p.name)) + '"></div>' +
      imgHtml +
      '<div class="panel-card-body">' +
        '<div class="panel-card-name">' + _esc(p.name) + '</div>' +
        (p.description ? '<div class="panel-card-desc">' + _esc(p.description.slice(0, 180)) + '</div>' : '') +
        (p.notes ? '<div class="panel-card-notes">' + _esc(p.notes) + '</div>' : '') +
      '</div>' +

    '</div>';
  }

  function _buildTableRow(p, idx) {
    var ico = CAT_EMOJI[p.category] || '📍';
    var imgSrc = p.image || p.imgUrl || SAMPLE_IMAGES[idx % SAMPLE_IMAGES.length];
    var hasImg = imgSrc && imgSrc.indexOf('http') === 0;
    var thumbClass = hasImg ? 'fav-v2-table-thumb' : 'fav-v2-table-thumb fav-v2-table-thumb-fallback';
    var thumbStyle = hasImg ? ' style="background-image:url(\'' + _escUrl(imgSrc) + '\')"' : '';
    var thumbContent = hasImg ? '' : ico;

    return '<tr class="fav-v2-card-item" data-fav-idx="' + idx + '" data-cat="' + (p.category || 'Other') + '" data-id="' + (p.id || '') + '">' +
      '<td class="fav-v2-row-cb"><div class="fav-v2-card-chk" data-chk-id="' + (p.id || '') + '"><span class="box">✓</span><input type="checkbox" aria-label="' + _t('panel.favourites.selectName', 'Select {name}').replace(/\{name\}/g, _esc(p.name)) + '"></div></td>' +
      '<td><div class="fav-v2-table-cell">' +
        '<span class="' + thumbClass + '"' + thumbStyle + '>' + thumbContent + '</span>' +
        '<div><div class="fav-v2-table-name">' + _esc(p.name) + '</div>' +
          (p.description ? '<div class="fav-v2-table-meta fav-v2-table-meta--desc">' + _esc(p.description.slice(0, 100)) + '</div>' : '') +
          (p.notes ? '<div class="fav-v2-table-meta">' + _esc((p.notes || '').slice(0, 60)) + '</div>' : '') +
        '</div></td>' +
      '<td><span class="fav-v2-table-cat">' + ico + ' ' + _esc(p.category || 'Other') + '</span></td>' +
      '<td><div class="fav-v2-table-dist">' + (p.dist != null ? p.dist + ' km' : '—') + '</div></td>' +
    '</tr>';
  }

  function _buildEmptyState() {
    return '<div class="panel-empty" id="fav-empty-state">' +
      '<div class="panel-empty-ico" aria-hidden="true">' + _favSvg('star','⭐') + '</div>' +
      '<h3 class="panel-empty-title">' + S.t('panel.favourites.empty', 'No favourites saved yet') + '</h3>' +
      '<p class="panel-empty-desc">' + S.t('panel.favourites.emptyDesc', 'Tap the ＋ Add button above to save your first favourite location.') + '</p>' +
      '<div class="fav-v2-empty-actions">' +
        '<button class="panel-btn panel-btn-primary" id="fav-empty-add-btn" type="button"><span aria-hidden="true">＋</span> ' +
          S.t('panel.favourites.emptyAddFirst', 'Add your first location') + '</button>' +
      '</div>' +
    '</div>';
  }

  function _buildEditForm(isNew, place) {
    place = place || {};
    isNew = isNew !== false;

    var titleText = isNew ? _t('panel.favourites.addLocation', 'Add Location') : _t('panel.favourites.editLocation', 'Edit Location');
    var subText = isNew
      ? 'Search or enter coordinates, then validate to confirm the spot.'
      : 'Update location details, notes, or category.';

    var catOptions = '';
    var selectedCat = place.category && ALL_CATS.indexOf(place.category) >= 1 ? place.category : 'Other';
    for (var c = 0; c < SORTED_CATS.length; c++) {
      catOptions += '<option value="' + SORTED_CATS[c] + '"' + (selectedCat === SORTED_CATS[c] ? ' selected' : '') + '>' + (CAT_EMOJI[SORTED_CATS[c]] || '') + ' ' + SORTED_CATS[c] + '</option>';
    }

    var catLabel = selectedCat;
    var previewEmoji = CAT_EMOJI[catLabel] || '📍';
    var previewGrad = CAT_HERO[catLabel] || CAT_HERO['Other'];
    // A prefilled place (e.g. confirmed via the canonical Set Location
    // picker) counts as already validated even when it is brand new.
    var alreadyValidated = place.lat != null && place.lon != null;
    var hasImage = (place.image || place.imgUrl) && String(place.image || place.imgUrl || '').indexOf('http') === 0;
    var imageUrl = hasImage ? (place.image || place.imgUrl) : '';
    var previewStyle = hasImage
      ? 'background-image:url(\'' + _escUrl(imageUrl) + '\');background-size:cover;background-position:center'
      : 'background:' + previewGrad;

    return '<div class="fav-v2-edit-form">' +
      (isNew ? '<div class="panel-edit-header" id="fav-edit-title">' + _esc(titleText) + '</div>' +
        '<div class="panel-edit-sub">' + subText + '</div>' : '') +
      '<div class="panel-loc-preview' + (alreadyValidated ? ' fav-v2-loc-preview-validated' : '') + (hasImage ? ' fav-v2-loc-preview-has-img' : '') + '" id="fav-loc-preview" style="' + previewStyle + '">' +
        '<span>' + (hasImage ? '' : previewEmoji) + '</span>' +
        '<span class="fav-v2-loc-check" aria-hidden="true">✓</span>' +
        '<div class="panel-loc-badge">' + (alreadyValidated ? _esc(catLabel) : _esc(_ft('panel.fav.unverified', 'Unverified'))) + '</div>' +
      '</div>' +

      // ── STEP 1: Locate (always visible) ──
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="fav-field-name">' + _esc(_ft('panel.fav.locationName', 'Location name')) + '</label>' +
        '<input class="panel-field-input" id="fav-field-name" type="text" placeholder="' + _esc(_ft('panel.fav.namePlaceholder', 'e.g., Sierra Nevada')) + '" value="' + _esc(place.name || '') + '" autocomplete="off">' +
      '</div>' +
      '<div class="fav-v2-coord-row">' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="fav-field-lat">' + _esc(_ft('panel.fav.latitude', 'Latitude')) + '</label>' +
          '<input class="panel-field-input" id="fav-field-lat" type="number" step="any" placeholder="37.1649" value="' + (place.lat != null ? place.lat : '') + '">' +
        '</div>' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="fav-field-lon">' + _esc(_ft('panel.fav.longitude', 'Longitude')) + '</label>' +
          '<input class="panel-field-input" id="fav-field-lon" type="number" step="any" placeholder="-3.5984" value="' + (place.lon != null ? place.lon : '') + '">' +
        '</div>' +
      '</div>' +
      (alreadyValidated ? '' : '<button class="panel-btn panel-btn-primary fav-v2-validate-btn" id="fav-validate-btn" type="button"><span aria-hidden="true">' + _favSvg('search','🔍') + '</span> ' + _esc(_ft('panel.fav.validateLocation', 'Validate location')) + '</button>') +

      // ── STEP 2: Details (revealed when validated) ──
      '<div class="fav-v2-step-2' + (alreadyValidated ? ' revealed' : '') + '" id="fav-step-2">' +
                '<div class="panel-field">' +
          '<label class="panel-field-label" for="fav-field-cat">' + _esc(_ft('panel.fav.category', 'Category')) + '</label>' +
          '<select class="panel-field-select" id="fav-field-cat">' + catOptions + '</select>' +
        '</div>' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="fav-field-image">' + _esc(_ft('panel.fav.imageUrl', 'Image URL')) + '</label>' +
          '<div class="fav-v2-image-row">' +
            '<input class="panel-field-input fav-v2-image-input" id="fav-field-image" type="text" placeholder="' + _esc(_ft('panel.fav.imagePlaceholder', 'https://images.unsplash.com/photo-...')) + '" value="' + _esc(place.image || place.imgUrl || '') + '" autocomplete="off">' +
            '<div class="fav-v2-image-thumb' + (hasImage ? ' has-img' : '') + '" id="fav-image-thumb" aria-hidden="true"' + (hasImage ? ' style="background-image:url(\'' + _escUrl(imageUrl) + '\')"' : '') + '></div>' +
          '</div>' +
        '</div>' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="fav-field-wikipedia">' + _esc(_ft('panel.fav.wikipediaUrl', 'Wikipedia URL')) + '</label>' +
          '<input class="panel-field-input" id="fav-field-wikipedia" type="text" placeholder="' + _esc(_ft('panel.fav.wikipediaPlaceholder', 'https://en.wikipedia.org/wiki/...')) + '" value="' + _esc(place.wikipedia || '') + '" autocomplete="off">' +
        '</div>' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="fav-field-description">' + _esc(_ft('panel.fav.wikipediaDesc', 'Wikipedia Description')) + '</label>' +
          '<textarea class="panel-field-input panel-field-textarea fav-v2-desc-input" id="fav-field-description" placeholder="' + _esc(_ft('panel.fav.descAutoWiki', 'Auto-filled from Wikipedia on validation…')) + '" rows="2">' + _esc(place.description || '') + '</textarea>' +
        '</div>' +
        '<div class="panel-field">' +
          '<label class="panel-field-label" for="fav-field-notes">' + _esc(_ft('panel.fav.notes', 'Notes')) + '</label>' +
          '<textarea class="panel-field-input panel-field-textarea" id="fav-field-notes" placeholder="' + _esc(_ft('panel.fav.notesPlaceholder', 'Access notes, best season, water sources…')) + '" rows="2">' + _esc(place.notes || '') + '</textarea>' +
        '</div>' +
        '<div class="panel-edit-actions">' +
          (!isNew ? '<button class="panel-btn panel-btn-danger fav-v2-edit-delete-btn" id="fav-edit-delete" type="button"><span aria-hidden="true">' + _favSvg('trash','🗑️') + '</span> ' + _esc(_ft('panel.fav.delete', 'Delete')) + '</button>' : '') +
          '<button class="panel-btn-save" id="fav-edit-save" type="button">💾 ' + _esc(_ft('panel.fav.save', 'Save')) + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _buildCondensedView(places, total) {
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    var minDist = null;
    for (var i = 0; i < places.length; i++) {
      if (places[i].dist != null && (minDist == null || places[i].dist < minDist)) {
        minDist = places[i].dist;
      }
    }
    var distText = minDist != null ? (minDist + ' km') : '—';

    // Every visible string below is localized through the panel's own `_ft`
    // helper: the digest is what a Spanish user sees after tapping the
    // Favourites rail tab, so titles, labels and the CTA must not fall back
    // to English (AGENTS §5.5).
    var html = '<div class="panel-condensed panel-hero-tint--pink">' +
      '<div class="panel-condensed-header fav-condensed-header">' +
        '<div class="panel-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('favourites', '⭐') : '⭐') + '</div>' +
        '<div class="fav-condensed-header-text">' +
          '<div class="panel-condensed-title">' + _ft('panel.favourites.condensedTitle', 'Saved Favourites') + '</div>' +
          '<div class="panel-condensed-sub">' + (hasHome
            ? '<span aria-hidden="true">' + _favSvg('pin','📍') + '</span> ' + _esc(_ftf('panel.favourites.condensedHomeSub', '{name} · {count} saved locations', { name: home.name || _ft('panel.favourites.homeBase', 'Home Base'), count: total }))
            : _esc(_ft('panel.favourites.condensedNoHome', 'Set your home base to add favourites'))) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="panel-mini-stats">' +
        '<div class="panel-mini-stat"><div class="v">' + total + '</div><div class="l">' + _esc(_ft('panel.favourites.condensedSaved', 'Saved')) + '</div></div>' +
        '<div class="panel-mini-stat"><div class="v v--accent">' + _esc(distText) + '</div><div class="l">' + _esc(_ft('panel.favourites.condensedNearest', 'Nearest')) + '</div></div>' +
        '<div class="panel-mini-stat"><div class="v v--warning">' + _countCategories(places) + '</div><div class="l">' + _esc(_ft('panel.favourites.condensedCategories', 'Categories')) + '</div></div>' +
      '</div>' +
      '<div class="panel-featured">' +
        '<div class="panel-featured-title">' + _esc(_ft('panel.favourites.featuredPlaces', 'Featured Places')) + '</div>';
    for (var k = 0; k < Math.min(places.length, 4); k++) {
      var p = places[k];
      var ico = CAT_EMOJI[p.category] || '📍';
      var fImgSrc = p.image || p.imgUrl || '';
      var fHasImg = fImgSrc && fImgSrc.indexOf('http') === 0;
      var fIcoStyle = fHasImg
        ? ' style="background-image:url(\'' + _escUrl(fImgSrc) + '\');background-size:cover;background-position:center"'
        : '';
      // A digest row is a keyboard target, exactly like its full-grid twin:
      // `_wireListInteractions` already activates `.fav-v2-card-item` by
      // `data-id` on click AND on Enter/Space, so the row only needs the id,
      // the button role and an accessible name.
      var rowLabel = _ftf('panel.fav.viewPlace', 'View {name}', { name: p.name || _ft('panel.favourites.untitled', 'Untitled place') });
      html += '<div class="panel-featured-item fav-v2-card-item" data-fav-idx="' + k + '"' +
        ' data-id="' + _esc(p.id || '') + '" role="button" tabindex="0"' +
        ' aria-label="' + _esc(rowLabel) + '">' +
        '<div class="panel-featured-ico' + (fHasImg ? ' panel-featured-ico-img' : '') + '"' + fIcoStyle + '>' + (fHasImg ? '' : ico) + '</div>' +
        '<div class="panel-featured-body">' +
          '<div class="panel-featured-name">' + _esc(p.name) + '</div>' +
          '<div class="panel-featured-cat">' + _esc(p.category || 'Other') + '</div>' +
        '</div>' +
        (p.wikipedia ? '<a href="' + _esc(p.wikipedia) + '" target="_blank" rel="noopener" class="fav-v2-featured-wiki" aria-label="' + _esc(_ft('panel.fav.wikipediaFor', 'Wikipedia: {name}').replace(/\{name\}/g, p.name || '')) + '" title="Wikipedia" data-i18n-title="panel.favourites.detailWikipedia" onclick="event.stopPropagation()">📖</a>' : '') +
        '<div class="panel-featured-dist">' + (p.dist != null ? p.dist + ' km' : '') + '</div>' +
      '</div>';
    }
    html += '</div>' +
      '<button type="button" class="panel-open-full-btn" id="favourites-panel-open-full"><span class="panel-condensed-open-full-ico" aria-hidden="true">⤶</span> ' + _esc(_ftf('panel.favourites.openFull', 'Open Favourites Gallery ({count})', { count: total })) + '</button>' +
    '</div>';
    return html;
  }

  // Build ONLY the grid list inner HTML (group headers + cards). Extracted so
  // the bulk-category change can re-render just the list containers in place
  // (avoiding a full-panel remount flash) instead of calling mount() again.
  function _buildGridListHtml(places) {
    var groupBy = _getGroupBy();
    // No status line here: `_buildHtml` renders ONE for the whole panel
    // (condensed and full alike), so a second aria-live with the same sentence
    // was both a duplicate announcement and the crash above.
    var html = '';
    var groups = {};
    var groupOrder = [];
    for (var gi = 0; gi < places.length; gi++) {
      var cat = places[gi].category || 'Other';
      if (!groups[cat]) { groups[cat] = []; groupOrder.push(cat); }
      groups[cat].push(places[gi]);
    }
    groupOrder.sort();
    var flatIdx = 0;
    for (var gk = 0; gk < groupOrder.length; gk++) {
      var gName = groupOrder[gk];
      var gItems = groups[gName];
      var gEmoji = CAT_EMOJI[gName] || '📍';
      if (groupBy) {
        html += '<button type="button" class="fav-v2-group-header" data-group="' + _esc(gName) + '" aria-expanded="true" aria-label="' + _t('panel.favourites.toggleCategory', 'Toggle {cat} category').replace(/\{cat\}/g, _esc(gName)) + '"><span aria-hidden="true">' + gEmoji + '</span> ' + _esc(gName) + '<span class="fav-v2-group-count">' + gItems.length + '</span><span class="fav-v2-group-toggle" aria-hidden="true">▼</span></button>';
      }
      gItems.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
      for (var gii = 0; gii < gItems.length; gii++) {
        html += _buildGridCard(gItems[gii], flatIdx++);
      }
    }
    return html;
  }

  function _buildTableListHtml(places) {
    var html = '<table class="fav-v2-table"><thead><tr>' +
      '<th class="fav-v2-th-narrow" scope="col"><span class="sr-only">Select</span></th>' +
      '<th scope="col">Location</th>' +
      '<th scope="col">Category</th>' +
      '<th class="fav-v2-th-dist" scope="col">Distance</th>' +
      '</tr></thead><tbody>';
    var tGroups = {};
    var tGroupOrder = [];
    for (var ti = 0; ti < places.length; ti++) {
      var tCat = places[ti].category || 'Other';
      if (!tGroups[tCat]) { tGroups[tCat] = []; tGroupOrder.push(tCat); }
      tGroups[tCat].push(places[ti]);
    }
    tGroupOrder.sort();
    var tGroupBy = _getGroupBy();
    var tFlatIdx = 0;
    for (var tg = 0; tg < tGroupOrder.length; tg++) {
      var tgName = tGroupOrder[tg];
      var tgItems = tGroups[tgName];
      var tgEmoji = CAT_EMOJI[tgName] || '📍';
      if (tGroupBy) {
        html += '<tr class="fav-v2-table-group-row" data-group="' + _esc(tgName) + '"><td colspan="4"><button type="button" class="fav-v2-group-toggle" aria-label="' + _t('panel.favourites.toggleCategory', 'Toggle {cat} category').replace(/\{cat\}/g, _esc(tgName)) + '" aria-expanded="true">▼</button><span aria-hidden="true">' + tgEmoji + '</span> ' + _esc(tgName) + '<span class="fav-v2-group-count">' + tgItems.length + '</span></td></tr>';
      }
      tgItems.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
      for (var tri = 0; tri < tgItems.length; tri++) {
        html += _buildTableRow(tgItems[tri], tFlatIdx++);
      }
    }
    html += '</tbody></table>';
    return html;
  }

  // Wire every handler that lives on list-container nodes (group headers,
  // cards, per-card buttons, checkboxes). Extracted so the bulk-category
  // change can re-render only the list containers and re-wire them without
  // re-running the whole panel mount (and without duplicating the outside
  // handlers: chips, search, select-all, bulk bar, overflow, home).
  function _wireListInteractions(slotEl, props) {
    // Collapsible group headers (grid + table)
    var groupHeaders = slotEl.querySelectorAll('.fav-v2-group-header, .fav-v2-table-group-row');
    groupHeaders.forEach(function (header) {
      header.addEventListener('click', function (ev) {
        // Don't fire if a checkbox or other control was clicked inside
        // The header IS a <button>: excluding every button except the inner
        // toggle made it swallow its own click, so collapsing did nothing.
        // Interactive CHILDREN (row checkboxes, inputs) keep their clicks.
        var clickedButton = ev.target.closest('button');
        if (clickedButton && !clickedButton.classList.contains('fav-v2-group-header')
            && !clickedButton.classList.contains('fav-v2-group-toggle')) return;
        if (ev.target.closest('input, select, label, .fav-v2-card-chk, .fav-v2-row-cb .fav-v2-card-chk')) return;
        var groupName = header.getAttribute('data-group');
        _toggleGroup(header, groupName);
      });
    });
    // Apply persisted collapse state after DOM is ready
    var collapsedCats = _readCollapsedCats();
    groupHeaders.forEach(function (header) {
      var groupName = header.getAttribute('data-group');
      if (collapsedCats[groupName]) _collapseGroup(header);
    });

    // ── Card clicks → open detail (ignore clicks on checkboxes/buttons) ─
    // Look up by data-id (NOT data-fav-idx) because idx is the SORTED position
    // which doesn't match the unsorted _allPlaces/_loadFromLocal() array when
    // sort or group-by is active.
    slotEl.querySelectorAll('.fav-v2-card-item').forEach(function (card) {
      card.addEventListener('click', function (e) {
        if (e.target.closest('.fav-v2-card-chk') || e.target.closest('button')) return;
        var id = card.getAttribute('data-id');
        if (!id) return;
        var places = _allPlaces || _loadFromLocal();
        var p = null;
        for (var k = 0; k < places.length; k++) {
          if (places[k].id === id) { p = places[k]; break; }
        }
        if (p) _openDetailSubpanel(p);
      });
      // Keyboard activation for cards exposed as role="button".
      card.addEventListener('keydown', function (e) {
        if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
        if (e.target.closest('.fav-v2-card-chk') || e.target.closest('button')) return;
        e.preventDefault();
        var id = card.getAttribute('data-id');
        if (!id) return;
        var places = _allPlaces || _loadFromLocal();
        var p = null;
        for (var k = 0; k < places.length; k++) {
          if (places[k].id === id) { p = places[k]; break; }
        }
        if (p) _openDetailSubpanel(p);
      });
    });

    // ── Map buttons ────────────────────────────────────────────────
    slotEl.querySelectorAll('.fav-map-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var lat = parseFloat(btn.getAttribute('data-lat'));
        var lon = parseFloat(btn.getAttribute('data-lon'));
        var name = btn.getAttribute('data-name');
        if (!isNaN(lat) && !isNaN(lon) && _openCanonicalMap({
          lat: lat, lon: lon, name: name,
          waypoints: [{ lat: lat, lon: lon, name: name, type: 'origin' }]
        })) {
          return;
        } else if (typeof globalShowToast === 'function') {
          globalShowToast(_ftf('toast.map.opening','🌍 Opening {name} on map…',{name:(name||'location')}), 'info');
        }
      });
    });

    // ── Wikipedia buttons ────────────────────────────────────────────
    slotEl.querySelectorAll('.fav-wiki-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var url = btn.getAttribute('data-url');
        if (url) window.open(url, '_blank', 'noopener');
      });
    });

    // ── Share buttons ──────────────────────────────────────────────────
    slotEl.querySelectorAll('.fav-share-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        _sharePlace({
          name: btn.getAttribute('data-name'),
          lat: btn.getAttribute('data-lat'),
          lon: btn.getAttribute('data-lon'),
          wiki: btn.getAttribute('data-wiki')
        });
      });
    });

    // ── Edit buttons ─────────────────────────────────────────────────
    slotEl.querySelectorAll('.fav-edit-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-id');
        if (!id) return;
        var places = _allPlaces || _loadFromLocal();
        var place = null;
        for (var k = 0; k < places.length; k++) {
          if (places[k].id === id) { place = places[k]; break; }
        }
        _openEditPanel(slotEl, props, false, place || { id: id });
      });
    });

    // ── Delete buttons (show confirmation) ───────────────────────────
    slotEl.querySelectorAll('.fav-del-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-id');
        if (!id) return;
        var name = btn.getAttribute('data-name') || 'favourite';
        _confirmAndDeletePlace(id, name, slotEl, props);
      });
    });

    // ── Individual card checkboxes ──────────────────────────────────
    slotEl.querySelectorAll('.fav-v2-card-chk').forEach(function (chk) {
      chk.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = chk.getAttribute('data-chk-id');
        if (!id) return;
        var isOn = !_selectedIds[id];
        if (isOn) { _selectedIds[id] = true; } else { delete _selectedIds[id]; }
        chk.classList.toggle('checked', !!_selectedIds[id]);
        var input = chk.querySelector('input');
        if (input) input.checked = !!_selectedIds[id];
        _updateBulkBar(slotEl);
      });
    });
  }

  // Re-render ONLY the grid/table list containers in place (instead of a full
  // mount) so changing a bulk category doesn't flash the whole panel. The
  // list nodes are replaced, so their handlers must be re-wired; chips are
  // also refreshed so their counts stay accurate.
  function _rebuildLists(slotEl, props) {
    var places = _enrichPlaces(_allPlaces || _loadFromLocal());
    var gridEl = slotEl.querySelector('#fav-grid-container');
    var tableEl = slotEl.querySelector('#fav-table-container');
    if (gridEl) gridEl.innerHTML = _buildGridListHtml(places);
    if (tableEl) tableEl.innerHTML = _buildTableListHtml(places);
    // Re-wire the freshly-rendered list nodes.
    _wireListInteractions(slotEl, props);
    // Reflect persisted selection on the new checkbox nodes.
    slotEl.querySelectorAll('.fav-v2-card-chk').forEach(function (chk) {
      var id = chk.getAttribute('data-chk-id');
      var on = !!_selectedIds[id];
      chk.classList.toggle('checked', on);
      var input = chk.querySelector('input');
      if (input) input.checked = on;
    });
    // Refresh category chips (counts + active state) and re-wire them.
    var chipsWrap = slotEl.querySelector('.fav-v2-cat-chips');
    if (chipsWrap) {
      chipsWrap.outerHTML = _buildCatChips(places, _activeCatFilter);
      var catChips = slotEl.querySelectorAll('.fav-v2-cat-chip');
      catChips.forEach(function (chip) {
        chip.addEventListener('click', function () {
          catChips.forEach(function (c) { c.classList.remove('active'); });
          chip.classList.add('active');
          _activeCatFilter = chip.getAttribute('data-cat') || 'all';
          _filterByCategory(slotEl);
        });
      });
    }
    // Re-apply the active category filter + collapsed groups.
    if (_activeCatFilter && _activeCatFilter !== 'All') _filterByCategory(slotEl);
    // Reset the (outside-list) Select All checkbox since bulk change clears selection.
    var sa = slotEl.querySelector('#fav-select-all-cb');
    if (sa) sa.checked = false;
    _updateBulkBar(slotEl);
    _announce(slotEl, 'List updated.');
  }

  function _buildFullView(places) {
    var total = places.length;
    var hasHome = _hasHomeLocation();

    var sortOrder = _getSortOrder();
    var viewMode = _getViewMode();
    var S = window._sharedPanel;
    if (!S && total > 0) console.warn('[FavouritesPanel] window._sharedPanel is undefined — view toggle will not render. Ensure _shared-panel.mjs is included before FavouritesPanel.mjs.');

    var overflowHtml = (total > 0 ? '<div class="fav-v2-overflow-wrap" id="fav-overflow-wrap"><button class="panel-btn panel-btn-ghost panel-btn-sm" id="fav-overflow-btn" type="button" title="' + _t('panel.favourites.overflowOptions', 'View, sort & filter options') + '" aria-label="' + _t('panel.favourites.overflowOptions', 'View, sort & filter options') + '" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">⋯</span></button>' +
            '<div class="fav-v2-overflow-popover" id="fav-overflow-popover" role="menu" hidden>' +
              '<div class="fav-v2-overflow-section"><div class="fav-v2-overflow-section-label">' + _t('panel.favourites.view', 'View') + '</div>' +
                '<div class="fav-v2-overflow-row"><button class="fav-v2-overflow-chk" id="fav-ov-grid" role="menuitemradio" aria-checked="true">▦ ' + _t('panel.favourites.grid', 'Grid') + '</button><button class="fav-v2-overflow-chk" id="fav-ov-table" role="menuitemradio" aria-checked="false">☰ ' + _t('panel.favourites.table', 'Table') + '</button></div>' +
              '</div>' +
              '<div class="fav-v2-overflow-section"><div class="fav-v2-overflow-section-label">' + _t('panel.favourites.sortBy', 'Sort by') + '</div>' +
                '<div class="fav-v2-overflow-row"><button class="fav-v2-overflow-chk" id="fav-ov-sort-az" role="menuitemradio" aria-checked="true">🔤 ' + _t('panel.favourites.sortAz', 'A–Z') + '</button><button class="fav-v2-overflow-chk" id="fav-ov-sort-cat" role="menuitemradio" aria-checked="false">📂 ' + _t('panel.favourites.category', 'Category') + '</button><button class="fav-v2-overflow-chk" id="fav-ov-sort-nearby" role="menuitemradio" aria-checked="false">📍 ' + _t('panel.favourites.nearby', 'Nearby') + '</button></div>' +
              '</div>' +
              '<div class="fav-v2-overflow-section">' +
                '<button class="fav-v2-overflow-row fav-v2-overflow-toggle" id="fav-ov-groupby" role="menuitemcheckbox" aria-checked="true"><span class="fav-v2-overflow-toggle-track"><span class="fav-v2-overflow-toggle-knob"></span></span> ' + _t('panel.favourites.groupByCategory', 'Group by category') + '</button>' +
              '</div>' +
            '</div></div>' : '');
    var headerActionsHtml = '<div class="fav-v2-header-actions">' +
        (hasHome ? '<button class="panel-btn panel-btn-primary fav-v2-hero-add-btn" id="fav-header-add-btn" type="button"><span aria-hidden="true">＋</span> ' + _t('panel.favourites.addLocation', 'Add Location') + '</button>' : '') +
        (total > 0 ? '<button class="panel-btn panel-btn-ghost panel-btn-sm" id="fav-map-all-btn" type="button" title="' + _t('panel.favourites.mapAll', 'Show all locations on map') + '" aria-label="' + _t('panel.favourites.mapAll', 'Show all locations on map') + '">🌍 ' + _t('panel.favourites.map', 'Map') + '</button>' : '') +
      '</div>';

    // No home base set — show a dedicated prompt to set one.
    if (!hasHome) {
      return '<div class="fav-v2-full fav-v2-full-empty">' +
        '<div class="fav-v2-header">' +
          _buildHeroHeader(places, headerActionsHtml, overflowHtml) +
        '</div>' +
        '<div class="panel-empty" id="fav-empty-state">' +
          '<div class="panel-empty-ico" aria-hidden="true">' + _favSvg('home','🏠') + '</div>' +
          '<h3 class="panel-empty-title">' + S.t('panel.favourites.homeBaseEmptyTitle', 'Set your home base') + '</h3>' +
          '<p class="panel-empty-desc">' + S.t('panel.favourites.homeBaseEmptyDesc', 'Tap the Home Base pill above to set your location, then add favourite places.') + '</p>' +
        '</div>' +
      '</div>';
    }

    if (total === 0) {
      return '<div class="fav-v2-full fav-v2-full-empty">' +
        '<div class="fav-v2-header">' +
          _buildHeroHeader(places, headerActionsHtml, overflowHtml) +
        '</div>' +
        _buildEmptyState() +
      '</div>';
    }

    var html = '<div class="fav-v2-full">' +
      // ── Header: hero banner + add location + view toggle ──────────────
      '<div class="fav-v2-header">' +
        _buildHeroHeader(places, headerActionsHtml, overflowHtml) +
      '</div>' +

      // ── Combined toolbar: select-all, filters, search ──────────
      _buildToolbar(places, _activeCatFilter) +

      // ── Grid view ──────────────────────────────────────────────
      '<div id="fav-grid-container" class="fav-v2-grid"' + (viewMode === 'table' ? ' style="display:none"' : '') + '>' +
        _buildGridListHtml(places) +
      '</div>' +

      // ── Table view ─────────────────────────────────────────────
      '<div id="fav-table-container" class="fav-v2-table-wrap"' + (viewMode === 'grid' ? ' style="display:none"' : '') + '>' +
        _buildTableListHtml(places) +
      '</div>' +

      // ── No results (shown when search/category filter matches nothing) ─
      '<div class="fav-v2-no-results" id="fav-no-results" style="display:none">' +
        '<div class="fav-v2-no-results-inner">' +
          '<div class="fav-v2-no-results-ico" aria-hidden="true">' + _favSvg('search','🔍') + '</div>' +
          '<h3 class="fav-v2-no-results-title">No locations found</h3>' +
          '<p class="fav-v2-no-results-desc">Try a different search term or adjust the category filter.</p>' +
        '</div>' +
      '</div>' +

      // ── Bulk-action bar (shown when ≥1 selected) ──────────────
      '<div class="panel-bulk-bar" id="fav-bulk-bar">' +
        '<span class="panel-bulk-count"><span class="n" id="fav-bulk-count">0</span> selected</span>' +
        '<div class="panel-bulk-actions">' +
          '<select class="panel-field-select fav-bulk-cat-select" id="fav-bulk-category" aria-label="' + _t('panel.favourites.changeCategory', 'Change category') + '">' +
            '<option value="">Change category…</option>' +
            SORTED_CATS.map(function (c) { return '<option value="' + c + '">' + (CAT_EMOJI[c] || '📍') + ' ' + c + '</option>'; }).join('') +
          '</select>' +
          '<button class="panel-btn panel-btn-danger panel-btn-sm" id="fav-bulk-delete" type="button"><span aria-hidden="true">' + _favSvg('trash','🗑️') + '</span> ' + _esc(_ft('panel.fav.delete','Delete')) + '</button>' +
          '<button class="panel-btn panel-btn-ghost panel-btn-sm" id="fav-bulk-clear" type="button"><span aria-hidden="true">' + _favSvg('close','✕') + '</span> ' + _esc(_ft('panel.fav.clear','Clear')) + '</button>' +
        '</div>' +
      '</div>' +

    '</div>';
    return html;
  }

  function _buildHtml(places) {
    _injectCss();
    if (!places) {
      // Loading skeleton — shown while data is being fetched
      return '<div class="fav-v2-root">' +
        '<div class="fav-v2-loading">' +
          '<div class="fav-v2-loading-spinner" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9" opacity=".25"></circle><path d="M21 12a9 9 0 0 0-9-9"></path></svg></div>' +
          '<div class="fav-v2-loading-text">' + _t('panel.favourites.loading', 'Loading your favourites…') + '</div>' +
        '</div>' +
      '</div>';
    }
    var sorted = _sortPlaces(places);

    return '<div class="fav-v2-root">' +
      '<div class="sr-only" role="status" aria-live="polite" id="fav-live"></div>' +
      '<div class="sheet-condensed">' +
        _buildCondensedView(sorted, sorted.length) +
      '</div>' +
      '<div class="sheet-full-only">' +
        '<div class="fav-v2-main">' +
          _buildFullView(sorted) +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _applyFavLayout(rootEl) {
    if (!rootEl) return;
    var w = rootEl.clientWidth || 420;
    var cls = 'fav-v2-layout-full';
    if (w < 500) cls = 'fav-v2-layout-condensed';
    else if (w < 860) cls = 'fav-v2-layout-inspector';
    rootEl.className = 'fav-v2-root ' + cls;
  }

  // Fullscreen-aware layout driver. Measuring rootEl.clientWidth is
  // UNRELIABLE during the .rail-sheet-panel 0.3s width transition — it
  // reports an intermediate (still-narrow) value, so a naive immediate
  // re-run would compute the wrong (condensed) class and cause the hero /
  // grid to flash or even snap wrong. Instead we derive the target from
  // the wrapper's .fullscreen class FIRST (a synchronous, settled boolean),
  // and only fall back to width measurement when not fullscreen. Callers
  // invoke this once immediately (no flash) and again after the transition
  // settles to catch the non-fullscreen width baseline.
  function _applyFavLayoutForWrapper(rootEl, wrapper) {
    if (!rootEl) return;
    if (wrapper && wrapper.classList && wrapper.classList.contains('fullscreen')) {
      rootEl.className = 'fav-v2-root fav-v2-layout-full';
      return;
    }
    _applyFavLayout(rootEl);
  }

  // ═════════════════════════════════════════════════════════════════════
  // Category collapse/expand helpers (canonical — matches DiscoveryPanel)
  // ═════════════════════════════════════════════════════════════════════

  var COLLAPSED_STORAGE_KEY = 'td_fav_collapsed_cats';

  function _readCollapsedCats() {
    try {
      var raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) { return {}; }
  }

  function _saveCollapsedCats(state) {
    try { window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function _collapseGroup(header) { _setGroupVisibility(header, true); }
  function _expandGroup(header) { _setGroupVisibility(header, false); }

  function _setGroupVisibility(header, hide) {
    header.classList.toggle('collapsed', hide);
    var toggle = header.querySelector('.fav-v2-group-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', String(!hide));
    header.setAttribute('aria-expanded', String(!hide));
    var next = header.nextElementSibling;
    while (next && !next.classList.contains('fav-v2-group-header') && !next.classList.contains('fav-v2-table-group-row')) {
      next.classList.toggle('fav-v2-group-hidden', hide);
      next = next.nextElementSibling;
    }
  }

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
  // Overflow menu (⋯) wiring — canonical, matches DiscoveryPanel
  // ═════════════════════════════════════════════════════════════════════

  var _overflowDocHandler = null;
  var _detailDocHandler = null;
  var _detailMapHost = null;  // preview host element of the open fav-detail map (private Leaflet instance)
  var _detailPlaceId = null;  // id of the place shown in the open fav-detail subpanel
  var _detailPlace = null;    // full place object for the open fav-detail subpanel (used to re-render on locale change)

  function _wireOverflowMenu(slotEl, gridContainer, tableContainer, props) {
    var wrap = slotEl.querySelector('#fav-overflow-wrap');
    if (!wrap) return;
    var btn = slotEl.querySelector('#fav-overflow-btn');
    var popover = slotEl.querySelector('#fav-overflow-popover');
    if (!btn || !popover) return;

    var sortOrder = _getSortOrder();
    var groupBy = _getGroupBy();

    // Apply initial state
    var sortAz = slotEl.querySelector('#fav-ov-sort-az');
    var sortCat = slotEl.querySelector('#fav-ov-sort-cat');
    var sortNearby = slotEl.querySelector('#fav-ov-sort-nearby');
    if (sortAz) sortAz.setAttribute('aria-checked', sortOrder === 'az' ? 'true' : 'false');
    if (sortCat) sortCat.setAttribute('aria-checked', sortOrder === 'cat' ? 'true' : 'false');
    if (sortNearby) sortNearby.setAttribute('aria-checked', sortOrder === 'nearby' ? 'true' : 'false');
    var ovGrid = slotEl.querySelector('#fav-ov-grid');
    var ovTable = slotEl.querySelector('#fav-ov-table');
    var viewMode = _getViewMode();
    if (ovGrid) ovGrid.setAttribute('aria-checked', viewMode === 'grid' ? 'true' : 'false');
    if (ovTable) ovTable.setAttribute('aria-checked', viewMode === 'table' ? 'true' : 'false');
    var ovGroupBy = slotEl.querySelector('#fav-ov-groupby');
    if (ovGroupBy) ovGroupBy.setAttribute('aria-checked', groupBy ? 'true' : 'false');

    // Toggle popover
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var isOpen = !popover.hidden;
      popover.hidden = isOpen;
      btn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
    });
    // Escape closes the open popover (accessibility: keyboard users need a
    // way to dismiss without a pointer).
    function _onOverflowKey(e) {
      if (e.key !== 'Escape') return;
      if (popover.hidden) return;
      popover.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
    btn.addEventListener('keydown', _onOverflowKey);
    popover.addEventListener('keydown', _onOverflowKey);
    document.addEventListener('click', function closePopover(ev) {
      if (popover.hidden) return;
      if (!wrap.contains(ev.target)) { popover.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    });
    // Remove any previously registered outside-click handler so repeated
    // mounts don't accumulate document listeners (leak on every remount).
    if (_overflowDocHandler) document.removeEventListener('click', _overflowDocHandler);
    _overflowDocHandler = function closePopover(ev) {
      if (popover.hidden) return;
      if (!wrap.contains(ev.target)) { popover.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    };
    document.addEventListener('click', _overflowDocHandler);

    // View toggle
    if (ovGrid) ovGrid.addEventListener('click', function () {
      _setViewMode('grid');
      if (gridContainer) gridContainer.style.display = '';
      if (tableContainer) tableContainer.style.display = 'none';
      popover.hidden = true;
      mount(slotEl, props);
    });
    if (ovTable) ovTable.addEventListener('click', function () {
      _setViewMode('table');
      if (gridContainer) gridContainer.style.display = 'none';
      if (tableContainer) tableContainer.style.display = '';
      popover.hidden = true;
      mount(slotEl, props);
    });

    // Sort
    if (sortAz) sortAz.addEventListener('click', function () { _setSortOrder('az'); popover.hidden = true; mount(slotEl, props); });
    if (sortCat) sortCat.addEventListener('click', function () { _setSortOrder('cat'); popover.hidden = true; mount(slotEl, props); });
    if (sortNearby) sortNearby.addEventListener('click', function () { _setSortOrder('nearby'); popover.hidden = true; mount(slotEl, props); });

    // Group by
    if (ovGroupBy) ovGroupBy.addEventListener('click', function () {
      groupBy = !groupBy;
      try { window.localStorage.setItem('td_fav_group_by', String(groupBy)); } catch (_) {}
      ovGroupBy.setAttribute('aria-checked', groupBy ? 'true' : 'false');
      popover.hidden = true;
      mount(slotEl, props);
    });


  }

  // ═════════════════════════════════════════════════════════════════════
  // Open edit/detail subpanels
  // ═════════════════════════════════════════════════════════════════════

  /**
   * Add Location — ONE-PANEL flow owned by Favourites.
   * Composes the CANONICAL SetLocationPicker surface (src/components/
   * SetLocationPicker.mjs: status/input/validation/chips/map preview/footer)
   * together with the favourites detail fields (category / notes /
   * description, passed as the component's extraHtml slot) and saves
   * DIRECTLY to the favourites list — no Location Details detour. The
   * SetLocationPanel stays a pure show/set-home adapter; this flow never
   * reuses that panel wholesale and never bolts favourite fields onto it.
   */
  function _startAddLocation(slotEl, props) {
    if (typeof window === 'undefined' || !window.globalRightInspector ||
        typeof window.globalRightInspector.openSubPanel !== 'function') {
      return;
    }
    window.globalRightInspector.openSubPanel('fav-add', {
      title: 'Add Location',
      icon: '⭐',
      props: { html: _buildAddLocationForm() }
    });
    // Wire after the subpanel DOM settles — bounded retry, same pattern as
    // _openEditPanel (one retry after another tick, then give up).
    setTimeout(function _wire() {
      var container = document.querySelector('[data-subpanel="fav-add"] .inspector-subpanel-content') ||
                      document.querySelector('[data-subpanel="fav-add"]');
      if (!container || !container.querySelector('#fav-add-apply')) {
        setTimeout(function () {
          var retryContainer = document.querySelector('[data-subpanel="fav-add"] .inspector-subpanel-content') ||
                               document.querySelector('[data-subpanel="fav-add"]');
          if (!retryContainer || !retryContainer.querySelector('#fav-add-apply')) return;
          _bindAddLocationForm(retryContainer);
        }, 150);
        return;
      }
      _bindAddLocationForm(container);
    }, 60);
  }

  /** Build the add-location form: canonical picker surface + own fields. */
  function _buildAddLocationForm() {
    var catOptions = '';
    for (var c = 0; c < SORTED_CATS.length; c++) {
      catOptions += '<option value="' + SORTED_CATS[c] + '"' + (SORTED_CATS[c] === 'Location' ? ' selected' : '') + '>' + (CAT_EMOJI[SORTED_CATS[c]] || '') + ' ' + SORTED_CATS[c] + '</option>';
    }
    // Own fields (category / photo URL / description / notes) — the canonical picker
    // renders them in its extraHtml slot, revealed once the location
    // verifies (revealExtra).
    var fieldsHtml =
            '<div class="panel-field">' +
        '<label class="panel-field-label" for="fav-add-cat">' + _esc(_ft('panel.fav.category', 'Category')) + '</label>' +
        '<select class="panel-field-select" id="fav-add-cat">' + catOptions + '</select>' +
      '</div>' +
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="fav-add-image">' + _esc(_ft('panel.fav.photoUrl', 'Photo URL')) + '</label>' +
        '<div class="fav-image-row">' +
          '<input class="panel-field-input" id="fav-add-image" type="text" placeholder="' + _esc(_ft('panel.fav.imagePlaceholder', 'https://images.unsplash.com/photo-...')) + '" autocomplete="off">' +
          '<div class="fav-image-thumb" id="fav-add-image-thumb" aria-hidden="true"></div>' +
        '</div>' +
      '</div>' +
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="fav-add-desc">' + _esc(_ft('panel.fav.description', 'Description')) + '</label>' +
        '<textarea class="panel-field-input panel-field-textarea" id="fav-add-desc" rows="3" placeholder="' + _esc(_ft('panel.fav.descShort', 'Short description of the spot…')) + '"></textarea>' +
      '</div>' +
      '<div class="panel-field">' +
        '<label class="panel-field-label" for="fav-add-notes">' + _esc(_ft('panel.fav.notes', 'Notes')) + '</label>' +
        '<textarea class="panel-field-input panel-field-textarea" id="fav-add-notes" rows="3" placeholder="' + _esc(_ft('panel.fav.notesPlaceholder', 'Access notes, best season, water sources…')) + '"></textarea>' +
      '</div>';

    if (typeof window === 'undefined' || typeof window.globalGetSetLocationPickerHtml !== 'function') {
      // Component not loaded (isolated context) — bare fallback.
      return '<div class="fav-v2-edit-form fav-add-form"></div>';
    }
    return window.globalGetSetLocationPickerHtml({
      prefix: 'fav-add',
      // The inspector subpanel already renders the ⭐ title, the close and
      // the sheet chrome, so the picker must not repeat them. The shell
      // close is the only exit — no second Cancel inside the form.
      showHeader: false,
      showCancel: false,
      hasLocation: false,
      startInEdit: true,
      applyLabel: '💾 ' + _ft('panel.fav.saveFavourite', 'Save favourite'),
      hint: _ft('panel.fav.addHint', 'Type a place name or coordinates. Tap 📍 to use your current location.'),
      extraHtml: fieldsHtml,
      revealExtra: true
    });
  }

  /** Wire the add-location form: canonical picker resolve → reveal → save. */
  function _bindAddLocationForm(container) {
    // The canonical component owns the surface + validation. onApply fires
    // only after a location is verified; the details fields are revealed
    // by the component (revealExtra). Save builds the favourite object
    // directly (duplicate check mirrors the edit-form save path).
    if (typeof window === 'undefined' || typeof window.globalInitSetLocationPicker !== 'function') return;

    var imgInput = container.querySelector('#fav-add-image');
    var imgThumb = container.querySelector('#fav-add-image-thumb');
    if (imgInput && imgThumb) {
      imgInput.addEventListener('input', function () {
        var v = imgInput.value.trim();
        if (v && v.indexOf('http') === 0) {
          imgThumb.style.backgroundImage = 'url(\'' + _escUrl(v) + '\')';
          imgThumb.classList.add('has-img');
        } else {
          imgThumb.style.backgroundImage = '';
          imgThumb.classList.remove('has-img');
        }
      });
    }

    var _wikiUrl = '';
    window.globalInitSetLocationPicker('fav-add', {
      onResolve: function (value) {
        if (!value) return;
        var descEl = container.querySelector('#fav-add-desc');
        var imageEl = container.querySelector('#fav-add-image');
        _enrichWithWikiClient(value.name, value.lat, value.lon).then(function (wikiRes) {
          if (!wikiRes) return;
          if (descEl && !descEl.value && wikiRes.summary) {
            descEl.value = wikiRes.summary.trim();
          }
          if (imageEl && !imageEl.value && wikiRes.thumbnail) {
            imageEl.value = wikiRes.thumbnail;
            if (imgThumb) {
              imgThumb.style.backgroundImage = 'url(\'' + _escUrl(wikiRes.thumbnail) + '\')';
              imgThumb.classList.add('has-img');
            }
          }
          if (wikiRes.url) {
            _wikiUrl = wikiRes.url;
          }
        });
      },
      onApply: function (value) {
        if (!value || value.lat == null || value.lon == null) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.verifyFirst','Verify the location first.'), 'warning');
          return;
        }
        var rawCat = (container.querySelector('#fav-add-cat') || {}).value;
        var safeCat = (rawCat && ALL_CATS.indexOf(rawCat) >= 1) ? rawCat : 'Other';
        var updated = {
          id: 'fav-' + Date.now(),
          name: value.name,
          lat: value.lat,
          lon: value.lon,
          category: safeCat,
          notes: (container.querySelector('#fav-add-notes') || {}).value || '',
          description: (container.querySelector('#fav-add-desc') || {}).value || '',
          image: (container.querySelector('#fav-add-image') || {}).value || '',
          wikipedia: _wikiUrl || ''
        };
        function _finish() {
          _savePlace(updated, function (success) {
            if (!success) return;
            try {
              if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
                window.globalRightInspector.closeSubPanel();
              }
            } catch (_) { /* best-effort */ }
            if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.saved','⭐ Location saved.'), 'success');
            _announce(_slotEl, 'Location saved.');
            if (_slotEl) mount(_slotEl, _props);
          });
        }
        var dup = _findDuplicate(updated.name, updated.lat, updated.lon, updated.id);
        if (dup) {
          var msg = '"' + (dup.name || 'Untitled') + '" already exists' +
            (dup.name !== updated.name ? ' at the same location' : '') +
            '. Save anyway?';
          if (typeof window.globalShowConfirmDialogV2 === 'function') {
            window.globalShowConfirmDialogV2({
              title: 'Duplicate location',
              message: msg,
              confirmLabel: 'Save anyway',
              cancelLabel: 'Cancel',
              iconHtml: '⚠️',
              type: 'warning',
              onConfirm: _finish
            });
            return;
          }
          if (typeof globalShowToast === 'function') {
            globalShowToast(_ftf('toast.fav.existsSaving','⚠️ "{name}" already exists. Saving anyway.',{name:updated.name}), 'warning');
          }
        }
        _finish();
      }
    }, {
      revealExtra: true
    });
  }

  function _openEditPanel(slotEl, props, isNew, placeObj) {
    if (typeof window === 'undefined' || !window.globalRightInspector ||
        typeof window.globalRightInspector.openSubPanel !== 'function') {
      return;
    }

    window.globalRightInspector.openSubPanel('fav-edit', {
      title: isNew ? 'Location Details' : 'Edit Location',
      icon: '⭐',
      props: { html: _buildEditForm(isNew, placeObj), isNew: isNew, place: placeObj }
    });

    // Defer wiring until subpanel DOM settles — try multiple selector patterns
    setTimeout(function _wireEditForm() {
      var container =
        document.querySelector('[data-subpanel="fav-edit"] .inspector-subpanel-content') ||
        document.querySelector('#fav-edit .inspector-subpanel-content') ||
        document.querySelector('[data-subpanel="fav-edit"]') ||
        document.getElementById('fav-edit-content');
      if (!container || !container.querySelector('#fav-edit-save')) {
        // Retry once after another tick if form isn't ready
        var retryTimer = setTimeout(function () {
          container =
            document.querySelector('[data-subpanel="fav-edit"] .inspector-subpanel-content') ||
            document.querySelector('#fav-edit .inspector-subpanel-content') ||
            document.querySelector('[data-subpanel="fav-edit"]') ||
            document.getElementById('fav-edit-content');
          if (!container || !container.querySelector('#fav-edit-save')) return;
          _wireFavEditForm(container, isNew, placeObj);
        }, 150);
        return;
      }
      _wireFavEditForm(container, isNew, placeObj);
    }, 80);
  }

  // ═════════════════════════════════════════════════════════════════════
  // Wikipedia live enrichment helper (name search / geosearch)
  // ═════════════════════════════════════════════════════════════════════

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

  // ═════════════════════════════════════════════════════════════════════
  // Wire the edit form inside the inspector subpanel
  // ═════════════════════════════════════════════════════════════════════

  function _wireFavEditForm(container, isNew, placeObj) {
    if (!container) return;
    var saveBtn = container.querySelector('#fav-edit-save');
    var deleteBtn = container.querySelector('#fav-edit-delete');
    var validateBtn = container.querySelector('#fav-validate-btn');
    var step2 = container.querySelector('#fav-step-2');
    var locPreview = container.querySelector('.panel-loc-preview');
    var locBadge = container.querySelector('.panel-loc-badge');
    // A prefilled place counts as validated even when new (e.g. after the
    // canonical Set Location picker confirms the coordinates).
    var _validated = placeObj && placeObj.lat != null && placeObj.lon != null;
    var _latestDescription = placeObj && placeObj.description ? placeObj.description : '';

    // ── Validate button: check name + coords, then reveal step 2 ──
    if (validateBtn) {
      // Capture the initial label BEFORE the click handler runs so the
      // loading-state restore below always restores to the canonical
      // "🔍 Validate location" string (not the spinner text from an in-
      // flight RPC).
      var initialValidateLabel = validateBtn.innerHTML || '\ud83d\udd0d Validate location';
      validateBtn.addEventListener('click', function () {
        var nameEl = container.querySelector('#fav-field-name');
        var latEl = container.querySelector('#fav-field-lat');
        var lonEl = container.querySelector('#fav-field-lon');
        var imageEl = container.querySelector('#fav-field-image');
        var wikipediaEl = container.querySelector('#fav-field-wikipedia');
        var name = nameEl ? String(nameEl.value || '').trim() : '';
        var latVal = latEl ? (latEl.value || '') : '';
        var lonVal = lonEl ? (lonEl.value || '') : '';
        var lat = parseFloat(latVal);
        var lon = parseFloat(lonVal);
        // Snapshot _validated at click time so the async callbacks can
        // distinguish "user clicked Clear during RPC" (was true, now
        // false) from the new-location case (was false, still false).
        // The bare `if (!_validated)` check previously used for the
        // stale-writeback guard incorrectly bailed in the new-location
        // case, swallowing the user-facing error toast (see logs in
        // PR-W review — "ciuad real" typo returned optimistic-fallback
        // null coords and the guard fired instead of the toast).
        var _validatedAtClick = _validated;

        // Already validated (edit-form open with existing valid coords)
        // — skip the RPC round-trip + keep step 2 revealed. Mirrors the
        // pre-existing "already validated" UX in active_trip_workspace_mockup.html.
        if (_validated) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.alreadyValidated','✓ Already validated.'), 'info');
          return;
        }
        // Coords are "typed and valid" only when both parse cleanly AND
        // sit within canonical Earth bounds. NaN + out-of-range are both
        // rejected so the RPC fallback never reads garbage.
        var coordsTyped = !isNaN(lat) && !isNaN(lon) &&
          lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

        // ── Commit helper: write resolved values back to the inputs,
        // flag the form validated, reveal step 2, toast. The save handler
        // reads lat/lon via parseFloat on these same inputs (see below),
        // so writing here flows through to the saved place automatically.
        function _commitValidated(resolvedName, resolvedLat, resolvedLon, resolvedImage, resolvedWikipedia, resolvedDescription) {
          // Defense-in-depth: refuse null or non-finite coords. The
          // happy-path numeric guard upstream catches the common case
          // but a future callsite that bypasses it shouldn't be able
          // to silently commit garbage into the form's lat/lon inputs.
          if (resolvedLat == null || resolvedLon == null || !Number.isFinite(resolvedLat) || !Number.isFinite(resolvedLon)) {
            return false;
          }
          if (nameEl && resolvedName != null) nameEl.value = String(resolvedName);
          if (latEl && Number.isFinite(resolvedLat)) {
            var latN = typeof resolvedLat === 'number' ? resolvedLat : parseFloat(resolvedLat);
            if (!isNaN(latN)) latEl.value = latN.toFixed(4);
          }
          if (lonEl && Number.isFinite(resolvedLon)) {
            var lonN = typeof resolvedLon === 'number' ? resolvedLon : parseFloat(resolvedLon);
            if (!isNaN(lonN)) lonEl.value = lonN.toFixed(4);
          }
          if (imageEl && resolvedImage && String(resolvedImage).indexOf('http') === 0) {
            imageEl.value = String(resolvedImage);
            // Trigger live preview update on the location preview.
            // Clear the inline gradient shorthand FIRST, then set the
            // individual longhands — setting background='' after would
            // reset backgroundImage/backgroundSize/backgroundPosition.
            if (locPreview) {
              locPreview.style.background = '';
              locPreview.style.backgroundImage = 'url(\'' + _escUrl(String(resolvedImage)) + '\')';
              locPreview.style.backgroundSize = 'cover';
              locPreview.style.backgroundPosition = 'center';
              locPreview.classList.add('fav-v2-loc-preview-has-img');
            }
            // Update the inline thumbnail next to the image input too.
            var thumb = container.querySelector('#fav-image-thumb');
            if (thumb) {
              thumb.style.backgroundImage = 'url(\'' + _escUrl(String(resolvedImage)) + '\')';
              thumb.classList.add('has-img');
            }
          }
          if (wikipediaEl && resolvedWikipedia && String(resolvedWikipedia).indexOf('http') === 0) {
            wikipediaEl.value = String(resolvedWikipedia);
          }
          var descEl = container.querySelector('#fav-field-description');
          if (descEl && resolvedDescription && typeof resolvedDescription === 'string' && resolvedDescription.trim()) {
            descEl.value = resolvedDescription.trim();
          }
          if (resolvedDescription && typeof resolvedDescription === 'string' && resolvedDescription.trim()) {
            _latestDescription = resolvedDescription.trim();
          }

          // Asynchronously enrich with Wikipedia photo + extract if not already provided
          if (!resolvedImage || !resolvedDescription) {
            _enrichWithWikiClient(resolvedName, resolvedLat, resolvedLon).then(function (wikiRes) {
              if (!wikiRes) return;
              if (imageEl && !imageEl.value && wikiRes.thumbnail) {
                imageEl.value = wikiRes.thumbnail;
                if (locPreview) {
                  locPreview.style.background = '';
                  locPreview.style.backgroundImage = 'url(\'' + _escUrl(wikiRes.thumbnail) + '\')';
                  locPreview.style.backgroundSize = 'cover';
                  locPreview.style.backgroundPosition = 'center';
                  locPreview.classList.add('fav-v2-loc-preview-has-img');
                }
                var thumb = container.querySelector('#fav-image-thumb');
                if (thumb) {
                  thumb.style.backgroundImage = 'url(\'' + _escUrl(wikiRes.thumbnail) + '\')';
                  thumb.classList.add('has-img');
                }
              }
              var curDesc = container.querySelector('#fav-field-description');
              if (curDesc && !curDesc.value && wikiRes.summary) {
                curDesc.value = wikiRes.summary.trim();
                _latestDescription = wikiRes.summary.trim();
              }
              if (wikipediaEl && !wikipediaEl.value && wikiRes.url) {
                wikipediaEl.value = wikiRes.url;
              }
            });
          }

          _validated = true;
          if (locPreview) locPreview.classList.add('fav-v2-loc-preview-validated');
          if (locBadge) locBadge.textContent = _ft('common.validated', 'Validated');
          if (step2) step2.classList.add('revealed');
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.validated','✓ Location validated.'), 'success');
          if (validateBtn) {
            validateBtn.disabled = true;
            validateBtn.innerHTML = '\u2713 ' + _ft('common.validated', 'Validated');
          }
        }

        // ── Loading-state helpers — disable + show spinner for the
        // ~50–500ms RPC round-trip so a double-click can't fire a second
        // geocode mid-flight.
        function _loadingOn() {
          validateBtn.disabled = true;
          validateBtn.innerHTML = '\u23f3 Validating\u2026';
        }
        function _loadingOff() {
          validateBtn.disabled = false;
          validateBtn.innerHTML = initialValidateLabel;
        }

        // ─────────────────────────────────────────────────────────────
        // Case 1: name provided → forward-geocode via validateLocation.
        // Server contract (server.js:2356): returns { success, name,
        // lat, lon, valid }. The RPC is the source of truth — typed
        // lat/lon are a FALLBACK ONLY when the forward geocode fails,
        // so an explicit name "Sierra Nevada" is never overwritten by
        // the user's typed-but-stale coordinates.
        // ─────────────────────────────────────────────────────────────
        if (name) {
          // Guard against the synchronous-throw path: window.API.rpc may be
          // unavailable mid-boot or after a load script failure. Diagnostic
          // only \u2014 we abort BEFORE _loadingOn so the button doesn't get
          // stranded in "Validating\u2026" if the RPC never fires.
          if (!window.API || typeof window.API.rpc !== 'function') {
            return;
          }
          _loadingOn();
          window.API.rpc('validateLocation', name).then(function (res) {
            _loadingOff();
            if (!container.isConnected) { return; }
            // Catch Clear-during-RPC: Clear sets _validated=false,
            // so the resolver bails instead of writing stale coords back
            // into the just-cleared form. Mirrors the slotEl.isConnected
            // defensive guard pattern from the panel-del-confirm fix.
            if (_validatedAtClick && !_validated) { return; }
            if (res && res.success === true && res.valid === true && typeof res.lat === 'number' && typeof res.lon === 'number') {
              // Preserve the user's typed name when it's longer/more
              // specific than the geocoder's canonicalisation (e.g.
              // "Sierra Nevada Campground" beats "Sierra Nevada, ES";
              // empty input falls back to the server name).
              var mergedName = (res.name && (!name || res.name.length >= name.length))
                ? res.name
                : name;
              _commitValidated(mergedName, res.lat, res.lon, res.image, res.wikipedia, res.description);
              return;
            }
            // RPC returned but no coords (server returns success:false or
            // success:true with missing lat/lon). Honour the user's
            // typed coords if they provided any, otherwise surface the
            // error and leave the form dirty for retry.
            if (coordsTyped) {
              if (typeof globalShowToast === 'function') {
                globalShowToast(_ftf('toast.fav.geocodeFailedTyped','⚠️ Could not geocode "{name}" — using typed coordinates.',{name:name}), 'warning');
              }
              _commitValidated(name, lat, lon, '', '', '');
              return;
            }
            if (typeof globalShowToast === 'function') {
              var _resMsg = (res && typeof res.error === 'string' && res.error)
                           ? '\u26a0\ufe0f ' + res.error
                           : (res && typeof res.note === 'string' && res.note)
                           ? '\u26a0\ufe0f ' + res.note
                           : 'Couldn\'t find "' + name + '". Try a different name or enter lat/lon manually.';
              globalShowToast(_resMsg, 'warning');
            }
          }).catch(function () {
            _loadingOff();
            if (!container.isConnected) { return; }
            if (_validatedAtClick && !_validated) { return; }
            if (coordsTyped) {
              if (typeof globalShowToast === 'function') {
                globalShowToast(_ft('toast.fav.geocodeUnavailableTyped','⚠️ Geocoding service unavailable — using typed coordinates.'), 'warning');
              }
              _commitValidated(name, lat, lon, '', '');
              return;
            }
            if (typeof globalShowToast === 'function') {
              globalShowToast(_ft('toast.fav.geocodeUnreachable','Couldn\'t reach the geocoding service. Try again or enter lat/lon manually.'), 'warning');
            }
          });
          return;
        }

        // ─────────────────────────────────────────────────────────────
        // Case 2: no name but typed coords valid — try a reverse-geocode
        // so the saved favourite has a real name (e.g. "Madrid, ES")
        // instead of the raw coord echo. Mirrors the active-trip GPS
        // badge flow (DashboardController.html:globalRequestHomeLocation).
        // If the reverse lookup falls back to a placeholder echo, we
        // accept the coords silently (use the canonical toFixed(4) string
        // as a placeholder name) so the user can add a friendly name in
        // step 2.
        // ─────────────────────────────────────────────────────────────
        if (coordsTyped) {
          // Same hasAPI guard as Case 1 \u2014 see comment above for rationale.
          if (!window.API || typeof window.API.rpc !== 'function') {
            return;
          }
          _loadingOn();
          window.API.rpc('reverseGeocode', { lat: lat, lon: lon }).then(function (res) {
            _loadingOff();
            if (!container.isConnected) { return; }
            if (_validatedAtClick && !_validated) { return; }
            // Surface the server's error/note when reverseGeocode fails —
            // don't silently fall through to coordEcho placeholder commit
            // (mirrors the Case 1 .then _resMsg enrichment above).
            if (res && res.success === false) {
              var _c2ResMsg = (res && typeof res.error === 'string' && res.error)
                              ? res.error
                              : (res && typeof res.note === 'string' && res.note)
                              ? res.note
                              : 'Reverse geocoding service unavailable';
              if (typeof globalShowToast === 'function') {
                globalShowToast(_c2ResMsg, 'warning');
              }
              return;
            }
            var coordEcho = lat.toFixed(4) + ', ' + lon.toFixed(4);
            var friendly = (res && typeof res === 'object' && typeof res.name === 'string') ? res.name.trim() : '';
            // Skip server echoes that look like "Unknown location" or the
            // literal coord echo (server.js:2327, 2332 — the placeholder
            // labels include both shapes when geocoding fails server-side).
            if (friendly && !/^Unknown location$|^\(no-server-geocoder\) /.test(friendly) && friendly !== coordEcho) {
              _commitValidated(friendly, lat, lon, '', '', '');
            } else {
              _commitValidated(coordEcho, lat, lon, '', '', '');
              if (typeof globalShowToast === 'function') {
                globalShowToast(_ft('toast.fav.coordsAccepted','✓ Coordinates accepted. Add a friendly name in step 2 if you like.'), 'success');
              }
            }
          }).catch(function () {
            _loadingOff();
            if (!container.isConnected) { return; }
            if (_validatedAtClick && !_validated) { return; }
            _commitValidated(lat.toFixed(4) + ', ' + lon.toFixed(4), lat, lon, '', '', '');
          });
          return;
        }

        // ─────────────────────────────────────────────────────────────
        // Case 3: nothing valid — single instructive toast.
        // ─────────────────────────────────────────────────────────────
        if (typeof globalShowToast === 'function') {
          globalShowToast(_ft('toast.fav.nameOrCoords','Enter a location name or latitude/longitude to validate.'), 'warning');
        }
      });
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        if (!_validated) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.validateFirst','Please validate the location first.'), 'warning');
          return;
        }
        var name = (container.querySelector('#fav-field-name') || {}).value || '';
        name = name.trim();
        if (!name) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.nameRequired','Name is required.'), 'warning');
          return;
        }
        var updated = {
          id: (placeObj && placeObj.id) || 'fav-' + Date.now(),
          name: name,
          category: (container.querySelector('#fav-field-cat') || {}).value || 'Other',
          image: (container.querySelector('#fav-field-image') || {}).value || '',
          wikipedia: (container.querySelector('#fav-field-wikipedia') || {}).value || '',
          lat: parseFloat((container.querySelector('#fav-field-lat') || {}).value) || 0,
          lon: parseFloat((container.querySelector('#fav-field-lon') || {}).value) || 0,
          notes: (container.querySelector('#fav-field-notes') || {}).value || '',
          description: (container.querySelector('#fav-field-description') || {}).value || _latestDescription
        };

        // ── Duplicate detection ───────────────────────────────────────
        // Check if a location with the same name or coordinates already
        // exists (skip the current place in edit mode). Show confirmation
        // dialog so the user can decide to save anyway.
        var dup = _findDuplicate(updated.name, updated.lat, updated.lon, updated.id);
        if (dup) {
          var dupName = dup.name || 'Untitled';
          var msg = '"' + dupName + '" already exists' +
            (dup.name !== updated.name
              ? ' at the same location'
              : '') +
            '. Save anyway?';
          if (typeof window.globalShowConfirmDialogV2 === 'function') {
            window.globalShowConfirmDialogV2({
              title: 'Duplicate location',
              message: msg,
              confirmLabel: 'Save anyway',
              cancelLabel: 'Cancel',
              iconHtml: '⚠️',
              type: 'warning',
              onConfirm: function () {
                _savePlace(updated, function (success) {
                  if (success) {
                    try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
                    if (typeof globalShowToast === 'function') {
                      globalShowToast(isNew ? _ft('toast.fav.saved','⭐ Location saved.') : _ft('toast.fav.updated','✅ Location updated.'), 'success');
                    }
                    if (_slotEl) mount(_slotEl, _props);
                    _refreshDetailSubpanel(updated);
                  }
                });
              }
            });
            return;
          }
          // Fallback: prompt via toast but still allow save
          if (typeof globalShowToast === 'function') {
            globalShowToast(_ftf('toast.fav.existsSaving','⚠️ "{name}" already exists. Saving anyway.',{name:updated.name}), 'warning');
          }
        }

        _savePlace(updated, function (success) {
          if (success) {
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
            if (typeof globalShowToast === 'function') {
              globalShowToast(isNew ? _ft('toast.fav.saved','⭐ Location saved.') : _ft('toast.fav.updated','✅ Location updated.'), 'success');
            }
            if (_slotEl) mount(_slotEl, _props);
          }
        });
      });
    }

    // Cancel — close the edit subpanel without saving. The old
    // "Clear fields" button was removed (user request): clearing the form
    // mid-edit was confusing next to Save, and Cancel is the canonical
    // escape hatch for the editor.

    // ── Image URL live preview + thumbnail ──────────────────────────
    var imageInput = container.querySelector('#fav-field-image');
    var imageThumb = container.querySelector('#fav-image-thumb');
    if (imageInput && locPreview) {
      imageInput.addEventListener('input', function () {
        var val = (imageInput.value || '').trim();
        var hasImg = val.indexOf('http') === 0;
        var catSel = container.querySelector('#fav-field-cat');
        var cat = (catSel && catSel.value) || 'Other';
        var emoji = CAT_EMOJI[cat] || '📍';
        if (hasImg) {
          locPreview.style.backgroundImage = 'url(\'' + _escUrl(val) + '\')';
          locPreview.style.backgroundSize = 'cover';
          locPreview.style.backgroundPosition = 'center';
          locPreview.classList.add('fav-v2-loc-preview-has-img');
          var emojiSpan = locPreview.querySelector('span');
          if (emojiSpan) emojiSpan.textContent = '';
          if (imageThumb) { imageThumb.style.backgroundImage = 'url(\'' + _escUrl(val) + '\')'; imageThumb.classList.add('has-img'); }
        } else {
          locPreview.style.backgroundImage = '';
          locPreview.style.backgroundSize = '';
          locPreview.style.backgroundPosition = '';
          locPreview.classList.remove('fav-v2-loc-preview-has-img');
          var emojiSpan2 = locPreview.querySelector('span');
          if (emojiSpan2) emojiSpan2.textContent = emoji;
          if (imageThumb) { imageThumb.style.backgroundImage = ''; imageThumb.classList.remove('has-img'); }
        }
      });
    }

    if (deleteBtn) {
      deleteBtn.addEventListener('click', function () {
        if (!placeObj || !placeObj.id) return;
        _deletePlace(placeObj.id, function (success) {
          if (success) {
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
            if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.deleted','🗑️ Location deleted.'), 'info');
            if (_slotEl) mount(_slotEl, _props);
          }
        });
      });
    }
  }

  // Rebuild the currently-open fav-detail subpanel with a fresh place object.
  // Called after an edit-save so the item detail reflects the changes without
  // the user having to close/reopen it (issue: the detail overlay kept stale
  // HTML after editing). openSubPanel is idempotent per panelId, so we drop
  // any existing fav-detail overlay and re-open it with the updated data.
  function _refreshDetailSubpanel(updated) {
    if (!updated || typeof window === 'undefined' || !window.globalRightInspector ||
        typeof window.globalRightInspector.openSubPanel !== 'function') return;
    if (_detailPlaceId == null || _detailPlaceId !== (updated.id || updated.id)) return;  // no detail was open for this place
    var c = typeof document !== 'undefined' ? document.querySelector('#shell-inspector') : null;
    var existing = c ? c.querySelector('[data-subpanel="fav-detail"]') : null;
    // Tear the private preview map down BEFORE the overlay goes: the instance
    // lives on that host element, so dropping the node without releasing it
    // leaves Leaflet's listeners and tile queue behind (AGENTS.md §6.2).
    _destroyDetailMapPreview();
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    _detailPlaceId = null;
    _openDetailSubpanel(updated);
  }

  function _openDetailSubpanel(placeObj) {
    if (!placeObj) return;
    _detailPlaceId = placeObj.id || null;
    _detailPlace = placeObj;
    if (typeof window === 'undefined' || !window.globalRightInspector ||
        typeof window.globalRightInspector.openSubPanel !== 'function') return;

    var ico = CAT_EMOJI[placeObj.category] || '📍';
    var catLabel = placeObj.category && ALL_CATS.indexOf(placeObj.category) >= 1 ? placeObj.category : 'Other';
    var catGrad = CAT_HERO[catLabel] || CAT_HERO['Other'];

    var hasImage = (placeObj.image || placeObj.imgUrl) && String(placeObj.image || placeObj.imgUrl || '').indexOf('http') === 0;
    var imageUrl = hasImage ? (placeObj.image || placeObj.imgUrl) : '';

    // ── Hero image/location preview (canonical location detail) ──
    var previewHtml;
    if (hasImage) {
      previewHtml = '<div class="panel-loc-preview fav-v2-loc-preview-has-img location-detail-hero" style="background-image:url(\'' + _escUrl(imageUrl) + '\');background-size:cover;background-position:center;height:140px;margin-bottom:12px">' +
        '<div class="panel-loc-badge">' + _esc(catLabel) + '</div>' +
      '</div>';
    } else {
      previewHtml = '<div class="panel-loc-preview location-detail-hero" style="background:' + catGrad + ';height:140px;margin-bottom:12px">' +
        '<span>' + ico + '</span>' +
        '<div class="panel-loc-badge">' + _esc(catLabel) + '</div>' +
      '</div>';
    }

    var mapAria = _t('panel.favourites.detailOpenMap', 'Open on map') + ': ' + (placeObj.name || '');
    var stats = [
      { value: (placeObj.dist != null ? placeObj.dist + ' km' : '—'), label: _t('panel.favourites.detailFromHome', 'From Home') },
      {
        value: (placeObj.lat != null && placeObj.lon != null ? placeObj.lat.toFixed(4) + ', ' + placeObj.lon.toFixed(4) : '—'),
        label: _t('panel.favourites.detailCoords', 'Coordinates'),
        valueClass: 'fav-v2-detail-stat-v--coords'
      }
    ];

    var actionsHtml =
      '<button type="button" class="panel-btn fav-plan-btn fav-plan-btn--green" data-lat="' + placeObj.lat + '" data-lon="' + placeObj.lon + '" data-id="' + (placeObj.id || '') + '" data-name="' + _esc(placeObj.name) + '">🧭 ' + _t('panel.favourites.detailPlan', 'Plan trip') + '</button>' +
      '<div class="fav-detail-overflow-wrap">' +
        '<button type="button" class="panel-btn panel-btn-ghost fav-detail-more-btn" id="fav-detail-more-btn" aria-haspopup="true" aria-expanded="false" title="' + _esc(_t('panel.favourites.detailMore', 'More options')) + '">⋯</button>' +
        '<div class="fav-detail-menu" id="fav-detail-menu" role="menu" hidden>' +
          '<div class="fav-menu-group-label">' + _esc(_t('panel.favourites.detailRouting', 'Routing & Map')) + '</div>' +
          '<button type="button" class="fav-menu-item fav-create-route-btn" data-lat="' + placeObj.lat + '" data-lon="' + placeObj.lon + '" data-name="' + _esc(placeObj.name) + '" role="menuitem"><span>' + ((window.UL_ICONS || {}).svgMap || '') + '</span> ' + _esc(_t('panel.favourites.detailCreateRoute', 'Create route')) + '</button>' +
          '<button type="button" class="fav-menu-item fav-map-btn" data-lat="' + placeObj.lat + '" data-lon="' + placeObj.lon + '" data-name="' + _esc(placeObj.name) + '" role="menuitem"><span>🌍</span> ' + _esc(_t('panel.favourites.detailOpenMap', 'Open on map')) + '</button>' +
          '<div class="fav-menu-divider"></div>' +
          '<div class="fav-menu-group-label">' + _esc(_t('panel.favourites.detailLocation', 'Location')) + '</div>' +
          '<button type="button" class="fav-menu-item fav-edit-btn" data-id="' + (placeObj.id || '') + '" role="menuitem"><span>✎</span> ' + _esc(_t('panel.favourites.detailEdit', 'Edit details')) + '</button>' +
          '<button type="button" class="fav-menu-item fav-share-btn" data-lat="' + placeObj.lat + '" data-lon="' + placeObj.lon + '" data-name="' + _esc(placeObj.name) + '" data-wiki="' + (placeObj.wikipedia ? _esc(placeObj.wikipedia) : '') + '" role="menuitem"><span>🔗</span> ' + _esc(_t('panel.favourites.detailShare', 'Share location')) + '</button>' +
          '<button type="button" class="fav-menu-item fav-set-home-btn" data-lat="' + placeObj.lat + '" data-lon="' + placeObj.lon + '" data-name="' + _esc(placeObj.name) + '" role="menuitem"><span>🏠</span> ' + _esc(_t('panel.favourites.detailSetHome', 'Set as home')) + '</button>' +
          '<div class="fav-menu-divider"></div>' +
          '<button type="button" class="fav-menu-item fav-menu-item--danger fav-del-btn fav-del-btn-detail" data-id="' + (placeObj.id || '') + '" data-name="' + _esc(placeObj.name) + '" role="menuitem"><span aria-hidden="true">' + ((window.UL_ICONS || {}).svgTrash || '') + '</span> ' + _esc(_t('panel.favourites.detailDelete', 'Delete location')) + '</button>' +
        '</div>' +
      '</div>';

    var detailHtml = (S && typeof S.buildLocationDetail === 'function')
      ? S.buildLocationDetail({
          name: placeObj.name || '',
          icon: ico,
          categoryLabel: catLabel,
          heroHtml: previewHtml,
          stats: stats,
          mapPreviewHtml: _mapPreviewHostHtml(mapAria),
          mapPreviewId: 'fav-detail-map-preview',
          mapAriaLabel: mapAria,
          mapHintLabel: _t('panel.favourites.detailOpenMap', 'Open on map'),
          wikipediaUrl: placeObj.wikipedia || '',
          wikipediaLabel: _t('panel.favourites.detailWikipedia', 'Wikipedia') + ': ' + (placeObj.name || ''),
          description: placeObj.description || '',
          notes: placeObj.notes || '',
          notesLabel: _t('panel.favourites.detailNotes', 'Notes'),
          notesEmpty: _t('panel.favourites.detailNoNotes', 'No additional notes.'),
          actionsHtml: actionsHtml
        })
      : '<div class="fav-v2-detail">' + previewHtml + '</div>';

    window.globalRightInspector.openSubPanel('fav-detail', {
      title: placeObj.name,
      icon: ico,
      props: { html: detailHtml, place: placeObj }
    });

    // Wire buttons inside the detail subpanel after DOM settles
    // Retry once if the content isn't mounted yet (same pattern as _openEditPanel)
    setTimeout(function _wireDetailBtns() {
      var content = document.querySelector('[data-subpanel="fav-detail"] .inspector-subpanel-content') ||
                    document.querySelector('[data-subpanel="fav-detail"]');
      if (!content || !content.querySelector('.fav-plan-btn')) {
        setTimeout(_wireDetailBtns, 150);
        return;
      }

      // Overflow menu toggle
      var moreBtn = content.querySelector('.fav-detail-more-btn');
      var menu = content.querySelector('.fav-detail-menu');
      if (moreBtn && menu) {
        moreBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var isHidden = menu.hidden;
          menu.hidden = !isHidden;
          moreBtn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
        });
        // Remove any previously registered outside-click handler so repeated
        // detail opens don't accumulate document listeners (leak on remount).
        if (_detailDocHandler) document.removeEventListener('click', _detailDocHandler);
        _detailDocHandler = function _onDocClick(e) {
          if (!menu.hidden && !menu.contains(e.target) && e.target !== moreBtn) {
            menu.hidden = true;
            moreBtn.setAttribute('aria-expanded', 'false');
          }
        };
        document.addEventListener('click', _detailDocHandler);
      }

      // Create route button — opens router with location as first waypoint
      var createRouteBtn = content.querySelector('.fav-create-route-btn');
      if (createRouteBtn) {
        createRouteBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          var lat = parseFloat(createRouteBtn.getAttribute('data-lat'));
          var lon = parseFloat(createRouteBtn.getAttribute('data-lon'));
          var name = createRouteBtn.getAttribute('data-name') || 'Starting Point';

          // Close detail subpanel
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
          }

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
              // detail, so closing it (✕/ESC) returns to Favourites → item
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
                  insp.mountPanel('favourites', null, { fullscreen: true });
                  _openDetailSubpanel(placeObj);
                } catch (_) { /* best-effort */ }
              }
            }, { push: true });
            if (typeof globalShowToast === 'function') {
              globalShowToast(_ftf('toast.fav.startRoute','🗺️ Starting new route from {name}…',{name:name}), 'info');
            }
          } else if (typeof globalShowToast === 'function') {
            globalShowToast(_ft('toast.map.routerUnavailable','Map router is not available.'), 'warning');
          }
        });
      }

      // Map button — the detail subpanel must close BEFORE the map mounts,
      // otherwise the read-only MapPanel renders underneath the still-open
      // fav-detail overlay and the user only sees the map peeking behind it
      // (same fix as Discovery; the create-route action already closes it).
      var mapBtn = content.querySelector('.fav-map-btn');
      if (mapBtn) {
        mapBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          var lat = parseFloat(mapBtn.getAttribute('data-lat'));
          var lon = parseFloat(mapBtn.getAttribute('data-lon'));
          var name = mapBtn.getAttribute('data-name');
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
          }
          if (!isNaN(lat) && !isNaN(lon) && _openCanonicalMap({
            lat: lat,
            lon: lon,
            name: name,
            waypoints: [{ lat: lat, lon: lon, name: name, type: 'origin' }]
          })) {
            return;
          } else if (typeof globalShowToast === 'function') {
            globalShowToast(_ftf('toast.map.opening','🌍 Opening {name} on map…',{name:(name||'location')}), 'info');
          }
        });
      }

      // Map preview → the SAME read-only viewer as the ⋯ "Open on map" item
      // (the hidden menu item is the one owner of that flow), plus the private
      // map instance itself. Both run inside this wiring step so they resolve
      // the same mounted subpanel the rest of the detail uses.
      var detailMapPreview = content.querySelector('#fav-detail-map-preview');
      if (detailMapPreview) {
        var _openDetailMap = function () { if (mapBtn) mapBtn.click(); };
        detailMapPreview.addEventListener('click', _openDetailMap);
        detailMapPreview.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _openDetailMap(); }
        });
      }
      _detailMapHost = content.querySelector('.fav-v2-detail-map-canvas');
      if (placeObj.lat != null && placeObj.lon != null) _renderDetailMapPreview(placeObj);

      // Edit button
      var editBtn = content.querySelector('.fav-edit-btn');
      if (editBtn) {
        editBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          _openEditPanel(null, null, false, placeObj);
        });
      }

      // Share button
      var shareBtn = content.querySelector('.fav-share-btn');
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

      // Plan trip button — opens Trip Designer with location pre-populated
      var planBtn = content.querySelector('.fav-plan-btn');
      if (planBtn) {
        planBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var name = planBtn.getAttribute('data-name') || 'Untitled Trip';
          var lat = planBtn.getAttribute('data-lat');
          var lon = planBtn.getAttribute('data-lon');

          var doPlan = function () {
            // Close the detail subpanel
            if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
              try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
            }

            // Close the Favourites full panel (rail-sheet-wrapper fullscreen)
            var wrapper = document.querySelector('.rail-sheet-wrapper.fullscreen');
            if (wrapper) wrapper.classList.remove('fullscreen');

            // Fully close the right inspector panel — removes the
            // inspector-open class from #shell-inspector, collapsing it.
            // close() is the standard pattern (used by ActiveTripView + CrewPanel).
            // unmountCurrent() is NOT used because it only clears content but
            // leaves the rail-sheet chrome visible (empty shell still open).
            if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
              try { window.globalRightInspector.close(); } catch (_) {}
            }

            // Check shell mode + trip designer are available
            if (typeof window === 'undefined' || !window.globalShellMode ||
                typeof window.globalShellMode.set !== 'function') {
              if (typeof globalShowToast === 'function') {
                globalShowToast(_ft('toast.tripDesigner.unavailable','Trip Designer is not available right now.'), 'warning');
              }
              return;
            }

            window.globalShellMode.set('designing');

            setTimeout(function () {
              var canvas = document.getElementById('shell-canvas');
              if (!canvas) {
                if (typeof globalShowToast === 'function') {
                  globalShowToast(_ft('toast.tripDesigner.openFailed','Could not open Trip Designer.'), 'warning');
                }
                return;
              }
              if (typeof window.globalMountTripDesignerView === 'function') {
                window.globalMountTripDesignerView(canvas);
              }

              // Pre-populate fields after the designer mounts
              setTimeout(function () {
                // Set trip name
                var nameInput = canvas.querySelector('#td-trip-name');
                if (nameInput) nameInput.value = name;
                if (typeof window.tdSetField === 'function') {
                  window.tdSetField(canvas, 'tripName', name);
                }

                // Pre-populate destination with lat/lon if available. The label
                // holds the NAME and the numbers live on destinationLat/Lon —
                // handing the whole point object here stored it verbatim and the
                // header titled the trip "Leisurely Walk to [object Object]"
                // (user report 2026-11).
                if (typeof window.tdSetField === 'function') {
                  var favLat = parseFloat(lat);
                  var favLon = parseFloat(lon);
                  window.tdSetField(canvas, 'destinationName', name);
                  window.tdSetField(canvas, 'destination', name);
                  if (isFinite(favLat) && isFinite(favLon)) {
                    window.tdSetField(canvas, 'destinationLat', favLat);
                    window.tdSetField(canvas, 'destinationLon', favLon);
                  }
                }

                if (typeof window.tdRefreshCompletion === 'function') {
                  window.tdRefreshCompletion();
                }
              }, 150);
            }, 100);
          };

          // Shared create-trip gate: confirm discard of an active trip first.
          if (typeof window.globalConfirmTripCreation === 'function') {
            window.globalConfirmTripCreation(doPlan);
          } else {
            doPlan();
          }
        });
      }

      // Set as home button in detail subpanel
      var setHomeBtn = content.querySelector('.fav-set-home-btn');
      if (setHomeBtn) {
        setHomeBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          var lat = parseFloat(setHomeBtn.getAttribute('data-lat'));
          var lon = parseFloat(setHomeBtn.getAttribute('data-lon'));
          var name = setHomeBtn.getAttribute('data-name') || 'Home';
          if (isNaN(lat) || isNaN(lon)) {
            if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.cannotSetHomeCoords','Cannot set home — invalid coordinates.'), 'warning');
            return;
          }
          // Confirmation dialog before setting home
          if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
            var currentHome = _readHomeLocation();
            var hasCurrent = currentHome && currentHome.lat != null && currentHome.name;
            window.globalShowConfirmDialogV2({
              title: hasCurrent ? 'Change home location?' : 'Set home location?',
              message: hasCurrent
                ? 'Replace current home "' + _esc(currentHome.name) + '" with "' + _esc(name) + '"?'
                : 'Set "' + _esc(name) + '" as your home base?',
              confirmLabel: hasCurrent ? 'Change' : 'Set home',
              cancelLabel: 'Cancel',
              iconHtml: '🏠',
              type: 'primary',
              onConfirm: function () {
                _setHomeLocation(name, lat, lon);
              }
            });
          } else {
            // Fallback if dialog unavailable — save directly
            _setHomeLocation(name, lat, lon);
          }
        });
      }

      // ── Helper: write home to localStorage + toast ──
      function _setHomeLocation(name, lat, lon) {
        try {
          var fLat = parseFloat(lat);
          var fLon = parseFloat(lon);
          var parsed = (!isNaN(fLat) && !isNaN(fLon));
          if (typeof window !== 'undefined' && window.globalLocationStore
            && typeof window.globalLocationStore.setHomeLocation === 'function'
            && parsed) {
            window.globalLocationStore.setHomeLocation({ lat: fLat, lon: fLon }, name);
          }
          // Legacy mirror must store NUMBER coords — every reader
          // (ChromeMounts topbar, LunarForecast, mapLeaflet, _readHomeLocation)
          // expects typeof lat/lon === 'number'; writing the string
          // getAttribute values silently broke the topbar badge fallback.
          if (parsed) {
            window.localStorage.setItem('td_home_location', JSON.stringify({ name: name, lat: fLat, lon: fLon }));
          } else {
            window.localStorage.setItem('td_home_location', JSON.stringify({ name: name, lat: lat, lon: lon }));
          }
          if (typeof globalShowToast === 'function') globalShowToast(_ftf('toast.fav.homeSet','🏠 Home location set to "{name}".',{name:name}), 'success');
        } catch (_) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.homeSaveFailed','Could not save home location.'), 'warning');
        }
      }

      // Delete button in detail subpanel
      var delBtn = content.querySelector('.fav-del-btn-detail');
      if (delBtn) {
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (menu) menu.hidden = true;
          var id = delBtn.getAttribute('data-id');
          var name = delBtn.getAttribute('data-name') || 'favourite';
          if (typeof window.globalShowConfirmDialogV2 === 'function') {
            window.globalShowConfirmDialogV2({
              title: 'Delete "' + name + '"?',
              message: 'This favourite location will be removed from your saved places.',
              confirmLabel: 'Delete',
              cancelLabel: 'Cancel',
              iconHtml: '🗑️',
              type: 'danger',
              onConfirm: function () {
                _deletePlace(id, function (success) {
                  if (success) {
                    if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.deleted','🗑️ Location deleted.'), 'info');
                    // Close the detail subpanel
                    if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
                      window.globalRightInspector.closeSubPanel();
                    }
                    // Remount main panel so the deleted card disappears
                    // (_deletePlace already updated _allPlaces + localStorage)
                    if (_slotEl) mount(_slotEl, _props);
                  }
                });
              }
            });
          } else {
            console.warn('[FavouritesPanel] globalShowConfirmDialogV2 unavailable — skipped delete from detail subpanel');
          }
        });
      }
    }, 80);
  }

  // ═════════════════════════════════════════════════════════════════════
  // Share helper
  // ═════════════════════════════════════════════════════════════════════

  function _sharePlace(opts) {
    if (!opts || !opts.name) {
      if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.cannotShareMissing','Cannot share — location data missing.'), 'warning');
      return;
    }
    var name = opts.name;
    var lat = parseFloat(opts.lat);
    var lon = parseFloat(opts.lon);
    var wikiUrl = opts.wiki || null;
    // Treat (0,0) as a placeholder (no real coordinates) and skip the map link.
    var hasCoords = !isNaN(lat) && !isNaN(lon) && !(lat === 0 && lon === 0);

    var shareText = '📍 ' + name;
    if (hasCoords) {
      shareText += ' (' + lat.toFixed(4) + ', ' + lon.toFixed(4) + ')';
      shareText += '\nhttps://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=14/' + lat + '/' + lon;
    }
    if (wikiUrl) shareText += '\n' + wikiUrl;

    function _copyShareToClipboard() {
      if (typeof window.globalCopyToClipboard === 'function') {
        window.globalCopyToClipboard(shareText, '🔗 Location copied to clipboard!');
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
        if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.copied','🔗 Location copied to clipboard!'), 'info');
      } catch (_) {
        if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.copyFailed','Could not copy to clipboard.'), 'warning');
      }
    }

    // Try Web Share API first — if it fails (e.g. desktop with no share
    // targets), fall through to clipboard instead of returning silently.
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      navigator.share({ title: name, text: shareText }).catch(function () {
        _copyShareToClipboard();
      });
      return;
    }

    _copyShareToClipboard();
  }

  // ═════════════════════════════════════════════════════════════════════
  // Slot references (stored for refresh)
  // ═════════════════════════════════════════════════════════════════════

  var _slotEl = null;
  var _props = null;
  var _cloudSynced = false;  // tracks whether getFavouritePlaces RPC has run
  var _onlineWired = false;   // guards against duplicate 'online' listeners
  var _bootDrained = false;   // the pending queue is attempted once per page load
  var _locationUnsubscribe = null;  // app event bus subscription cleanup
  var _sheetObserver = null;   // MutationObserver on .rail-sheet-wrapper fullscreen class

  // ═════════════════════════════════════════════════════════════════════
  // Sync status helpers
  // ═════════════════════════════════════════════════════════════════════

  function _retrySync(silent) {
    var pending = _loadPendingFromLocal();
    if (!pending.length) {
      if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.fav.noPendingSync','☁️ No pending changes to sync.'), 'info');
      return;
    }
    var batch = pending.slice();
    var count = batch.length;
    _pendingChanges = [];
    _savePendingToLocal();

    if (!silent && typeof globalShowToast === 'function') globalShowToast(_ftf('toast.fav.syncing','☁️ Syncing {n} change(s)…',{n:count}), 'info');

    var chain = Promise.resolve();
    var retryFailed = [];
    for (var si = 0; si < batch.length; si++) {
      chain = chain.then(function (change) {
        return function () {
          if (change.type === 'save' && window.API && typeof window.API.rpc === 'function') {
            return window.API.rpc('saveFavouritePlace', change.data).catch(function () {
              retryFailed.push(change);
            });
          } else if (change.type === 'delete' && window.API && typeof window.API.rpc === 'function') {
            return window.API.rpc('deleteFavouritePlace', change.data).catch(function () {
              retryFailed.push(change);
            });
          }
          return Promise.resolve();
        };
      }(batch[si]));
    }
    chain.then(function () {
      if (retryFailed.length > 0) {
        _pendingChanges = retryFailed;
        _savePendingToLocal();
        if (typeof globalShowToast === 'function') {
          globalShowToast(_ftf('toast.fav.syncPartial','⚠️ {failed} of {n} change(s) still not synced.',{failed:retryFailed.length,n:count}), 'warning');
        }
      } else {
        _pendingChanges = [];
        _savePendingToLocal();
        if (typeof globalShowToast === 'function') {
          globalShowToast(_ftf('toast.fav.synced','✅ {n} change(s) synced to cloud.',{n:count}), 'success');
        }
      }
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // Mount
  // ═════════════════════════════════════════════════════════════════════

  function mount(slotEl, props) {
    _slotEl = slotEl;
    _props = props;
    if (!slotEl) return;

    // Subscribe to location changes so the panel auto-refreshes when the
    // user sets/updates their home location from anywhere in the app.
    if (!_locationUnsubscribe && window.globalAppEventBus && typeof window.globalAppEventBus.on === 'function') {
      _locationUnsubscribe = window.globalAppEventBus.on('location:changed', function () {
        // Re-read data and remount — _allPlaces is stale when home changes
        // because distances need to be recalculated.
        _allPlaces = null;
        if (_slotEl && _slotEl.isConnected) mount(_slotEl, _props);
      });
    }

    // First mount — show loading skeleton while cloud data loads.
    // Previously this rendered with localStorage data first, then
    // re-rendered 500ms later when cloud data arrived, causing an ugly
    // flash where elements appeared at full width then snapped to the
    // correct layout. Now we wait for data before rendering content.
    if (!_cloudSynced) {
      _cloudSynced = true;
      slotEl.innerHTML = _buildHtml(null);  // loading skeleton
      _loadPlaces(function () {
        if (_slotEl === slotEl) mount(slotEl, props);
      });
      return;
    }

    // Subsequent mounts — _allPlaces is already populated (or use localStorage fallback)
    var places = _enrichPlaces(_allPlaces || _loadFromLocal() || []);
    slotEl.innerHTML = _buildHtml(places);

    // Update sidebar badge — Phase 1 (reactive badge system): announce
    // on the app event bus; the rail subscribes to favourites:changed.
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
        typeof window.globalAppEventBus.emit === 'function') {
      try {
        window.globalAppEventBus.emit('favourites:changed', { tabId: 'favourites', count: places.length });
      } catch (_) { /* best-effort */ }
    }

    // ── Hero home base click → open set-location subpanel ──────────
    // Opens as a subpanel overlay on TOP of the Favourites panel so the
    // Favourites panel stays mounted underneath. Uses openSubPanel rather
    // than mountPanel (which would replace the panel in the inspector).
    // sheet-set-location does NOT exist in source HTML — only in mockups.
    var heroHome = slotEl.querySelector('#fav-hero-home');
    if (heroHome) {
      heroHome.addEventListener('click', function (e) {
        e.stopPropagation();
        // Open set-location as a subpanel overlay on TOP of the Favourites
        // panel, keeping the Favourites panel visible underneath.
        // Don't use mountPanel('set-location') — that replaces the current
        // panel in the inspector slot, which would close the favourites.
        // Don't use the sheet overlay (doesn't exist in source HTML).
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.openSubPanel === 'function') {
          _openSetLocationSubpanel();
        }
      });
      heroHome.addEventListener('keydown', function (e) {
        if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.openSubPanel === 'function') {
          _openSetLocationSubpanel();
        }
      });
    }

    // ──────── helper: open the canonical set-location panel ────────
    // The hero home pill uses the canonical opener shared with
    // Discovery/Skytime/Lunar (globalOpenSetLocationSubpanel). The
    // canonical panel owns the status card, GPS, manual name/coords
    // input, and saving via GlobalLocationStore; the opener remounts us
    // when the user saves a new home and stops its poll when the
    // subpanel closes (belt-and-suspenders alongside the location:changed
    // bus subscription).
    function _openSetLocationSubpanel() {
      if (typeof window === 'undefined' || typeof window.globalOpenSetLocationSubpanel !== 'function') return;
      if (_setlocStop) _setlocStop();
      _setlocStop = window.globalOpenSetLocationSubpanel({
        onHomeChange: function () {
          if (slotEl && slotEl.isConnected) mount(slotEl, props);
        }
      });
    }

    var rootEl = slotEl.querySelector('.fav-v2-root');
    if (rootEl) {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      // Apply immediately so a fresh mount into an already-fullscreen wrapper
      // renders the full layout on first paint (no condensed flash).
      _applyFavLayoutForWrapper(rootEl, wrapper);
      var resizeTimer = null;
      var onResize = function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
          if (rootEl && rootEl.parentNode) _applyFavLayoutForWrapper(rootEl, wrapper);
        }, 120);
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', onResize);
      }
      slotEl._onResize = onResize;

      // Fullscreen toggled from the SHEET chrome ⛶ button (the
      // [data-sheet-fullscreen] handler in InspectorSlot only flips the
      // wrapper's .fullscreen class — it does NOT notify the panel) OR the
      // in-panel "Open Favourites Gallery" button. Without this observer the
      // panel keeps its inspector/condensed layout classes against a now
      // fullscreen container: hero banner looked shortened and grid cards
      // stretched wide (user request). Deriving the target from the
      // wrapper's class is synchronous, so we re-apply INSTANTLY on the
      // class change — no 300-350ms wait, no visible wrong-layout flash.
      if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} _sheetObserver = null; }
      if (wrapper && typeof window !== 'undefined' && window.MutationObserver) {
        _sheetObserver = new window.MutationObserver(function () {
          if (!rootEl || !rootEl.parentNode) return;
          // Immediate re-apply: set the full layout from the (already
          // flipped) wrapper class before the width transition paints.
          _applyFavLayoutForWrapper(rootEl, wrapper);
          // Then re-settle after the transition so leaving fullscreen
          // measures the non-fullscreen width baseline correctly.
          setTimeout(function () {
            if (rootEl && rootEl.parentNode) _applyFavLayoutForWrapper(rootEl, wrapper);
          }, 280);
        });
        try { _sheetObserver.observe(wrapper, { attributes: true, attributeFilter: ['class'] }); } catch (_) {}
      }

      // Open full button (condensed → fullscreen) — same immediate+settle
      // driver as the observer above (avoids double-handling; the observer
      // already covers the class flip, so this only guarantees the settle
      // even when MutationObserver is unavailable).
      var cta = slotEl.querySelector('#favourites-panel-open-full');
      if (cta) {
        cta.addEventListener('click', function () {
          if (wrapper) wrapper.classList.add('fullscreen');
          if (rootEl && rootEl.parentNode) _applyFavLayoutForWrapper(rootEl, wrapper);
          setTimeout(function () {
            if (rootEl && rootEl.parentNode) _applyFavLayoutForWrapper(rootEl, wrapper);
          }, 280);
        });
      }
    }

    // ── Add Location button (now in the header) ─────────────────────
    var headerAddBtn = slotEl.querySelector('#fav-header-add-btn');
    if (headerAddBtn) {
      headerAddBtn.addEventListener('click', function () {
        _startAddLocation(slotEl, props);
      });
    }

    // ── Search filter + clear button ────────────────────────────────
    var searchInput = slotEl.querySelector('#fav-panel-search');
    var searchClear = slotEl.querySelector('#fav-search-clear');
    // The fold is shared (`window._sharedPanel.foldSearch`); the inline copy
    // keeps a harness mounted without the shell bridge accent-insensitive too.
    // A classic include cannot import, which is the only reason it is here.
    var foldSearch = function (value) {
      var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
      if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
      var s = String(value == null ? '' : value);
      try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
      return s.toLowerCase().trim();
    };
    function _applySearchFilter() {
      // Accent-, case- and outer-space-insensitive, through the shared fold
      // (`_sharedPanel.foldSearch`): "penon" finds "Peñón" (user request
      // 2026-11-30: "when filtering ignore accents … any search input").
      var q = foldSearch(searchInput ? searchInput.value : '');
      var cards = slotEl.querySelectorAll('.fav-v2-card-item');
      for (var i = 0; i < cards.length; i++) {
        var txt = foldSearch(cards[i].textContent);
        cards[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
      }
      _updateNoResults(slotEl);
      // Toggle clear button visibility
      if (searchClear) {
        searchClear.style.display = q ? '' : 'none';
      }
    }
    if (searchInput) {
      searchInput.addEventListener('input', _applySearchFilter);
      searchInput.addEventListener('search', _applySearchFilter);  // handle native clear
    }
    if (searchClear) {
      searchClear.addEventListener('click', function () {
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        _applySearchFilter();
      });
    }

    // ── Sort segmented control ───────────────────────────────────────
    // ── Overflow (⋯) menu — canonical: view toggle, sort, group-by, refresh ─
    var gridContainer = slotEl.querySelector('#fav-grid-container');
    var tableContainer = slotEl.querySelector('#fav-table-container');
    _wireOverflowMenu(slotEl, gridContainer, tableContainer, props);

    // Wire all list-container handlers (group headers, cards, per-card
    // buttons, checkboxes). Extracted so bulk-category changes can re-render
    // only the lists and re-wire them without a full panel remount.
    _wireListInteractions(slotEl, props);

    // ── Category chips ───────────────────────────────────────────────
    var catChips = slotEl.querySelectorAll('.fav-v2-cat-chip');
    catChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        catChips.forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        _activeCatFilter = chip.getAttribute('data-cat') || 'all';
        _filterByCategory(slotEl);
      });
    });
    // Re-apply a persisted category filter after a remount so the selection
    // doesn't reset to "All" every time the panel reloads.
    if (_activeCatFilter && _activeCatFilter !== 'All') {
      _filterByCategory(slotEl);
    }

    // ── Delete confirmation Yes/No ───────────────────────────────────
    // Apply i18n to all [data-i18n] elements in the panel
    if (S && typeof S.applyI18n === 'function') S.applyI18n(slotEl);

    // ── Delete confirmation ────────────────────────────────────────────
    // Per-card delete now flows through the shared globalShowConfirmDialogV2
    // via _confirmAndDeletePlace() above. The previous inline
    // `.panel-del-confirm` Yes/No span was removed in favour of the global
    // dialog (consistent with the widgetActionMenu handleHide pattern).

    // ── Select All checkbox ──────────────────────────────────────────
    var selectAllChk = slotEl.querySelector('#fav-select-all-cb');
    if (selectAllChk) {
      selectAllChk.addEventListener('change', function () {
        var checked = selectAllChk.checked;
        var cardChks = slotEl.querySelectorAll('.fav-v2-card-chk');
        var ids = [];
        cardChks.forEach(function (chk) {
          var id = chk.getAttribute('data-chk-id');
          var input = chk.querySelector('input');
          if (input) input.checked = checked;
          chk.classList.toggle('checked', checked);
          if (checked && id) ids.push(id);
        });
        if (checked) _selectAll(ids); else _deselectAll();
        _updateBulkBar(slotEl);
      });
    }

    // ── Bulk delete ──────────────────────────────────────────────────
    var bulkDeleteBtn = slotEl.querySelector('#fav-bulk-delete');
    if (bulkDeleteBtn) {
      bulkDeleteBtn.addEventListener('click', function () {
        var ids = Object.keys(_selectedIds);
        if (!ids.length) return;
        // Wrap in the shared globalShowConfirmDialogV2 — bulk delete is
        // destructive and previously fired with no confirmation. The bulk
        // helper (_confirmAndDeletePlacesBatch) handles the dialog options
        // including N-aware title/body copy and the danger style.
        _confirmAndDeletePlacesBatch(ids, slotEl, props);
      });
    }

    // ── Bulk clear ───────────────────────────────────────────────────
    var bulkClearBtn = slotEl.querySelector('#fav-bulk-clear');
    if (bulkClearBtn) {
      bulkClearBtn.addEventListener('click', function () {
        _deselectAll();
        slotEl.querySelectorAll('.fav-v2-card-chk').forEach(function (ch) {
          ch.classList.remove('checked');
          var inp = ch.querySelector('input'); if (inp) inp.checked = false;
        });
        _updateBulkBar(slotEl);
      });
    }

    // ── Map all button — opens the map panel showing all locations ──
    var mapAllBtn = slotEl.querySelector('#fav-map-all-btn');
    if (mapAllBtn) {
      mapAllBtn.addEventListener('click', function () {
        var places = _allPlaces || _loadFromLocal();
        if (!places.length) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.map.noLocations','No locations to show on map.'), 'info');
          return;
        }
        // Find the first place with valid coords to center the map.
        var center = null;
        for (var mi = 0; mi < places.length; mi++) {
          if (places[mi].lat != null && places[mi].lon != null) {
            center = places[mi];
            break;
          }
        }
        if (!center) {
          if (typeof globalShowToast === 'function') globalShowToast(_ft('toast.map.noValidCoords','No locations with valid coordinates.'), 'info');
          return;
        }
        var mapPoints = [];
        for (var pi = 0; pi < places.length; pi++) {
          var place = places[pi];
          var placeLat = parseFloat(place.lat);
          var placeLon = parseFloat(place.lon);
          if (!isNaN(placeLat) && !isNaN(placeLon)) {
            mapPoints.push({
              lat: placeLat,
              lon: placeLon,
              name: place.name || '',
              type: 'waypt'
            });
          }
        }
        if (!_openCanonicalMap({
          lat: parseFloat(center.lat),
          lon: parseFloat(center.lon),
          name: center.name || '',
          waypoints: mapPoints
        }) && typeof globalShowToast === 'function') {
          globalShowToast(_ft('toast.map.unavailableShort','Map view is not available.'), 'warning');
        }
      });
    }

    // ── Bulk category change ─────────────────────────────────────────
    var bulkCatSelect = slotEl.querySelector('#fav-bulk-category');
    if (bulkCatSelect) {
      bulkCatSelect.addEventListener('change', function () {
        var newCat = bulkCatSelect.value;
        if (!newCat) return;
        var ids = Object.keys(_selectedIds);
        if (!ids.length) return;
        var places = _allPlaces || _loadFromLocal();
        var changed = false;
        for (var bi = 0; bi < places.length; bi++) {
          if (_selectedIds[places[bi].id]) {
            places[bi].category = newCat;
            changed = true;
          }
        }
        if (changed) {
          _allPlaces = places;
          _saveLocal(places);
          // Mark as pending sync for each changed place
          for (var si = 0; si < places.length; si++) {
            if (_selectedIds[places[si].id]) {
              _removePendingChange('save', places[si].id);
              _addPendingChange('save', places[si]);
            }
          }
          if (typeof globalShowToast === 'function') {
            globalShowToast(_ftf('toast.fav.categoryUpdated','📁 Category updated for {n} location(s).',{n:ids.length}), 'success');
          }
          _deselectAll();
          // Re-render only the lists in place (no full-panel flash).
          if (_slotEl) _rebuildLists(_slotEl, _props);
        }
        bulkCatSelect.value = '';
      });
    }

    // ── Empty state button ───────────────────────────────────────────
    var emptyAddBtn = slotEl.querySelector('#fav-empty-add-btn');
    if (emptyAddBtn) {
      emptyAddBtn.addEventListener('click', function () {
        _startAddLocation(slotEl, props);
      });
    }

    // ── Auto-retry on reconnect ───────────────────────────────────────
    // When the browser fires 'online', attempt to sync any pending changes
    // that accumulated while offline. Module-level flag ensures the listener
    // is registered exactly once regardless of how many times mount() runs.
    if (!_onlineWired) {
      _onlineWired = true;
      window.addEventListener('online', function _favOnOnline() {
        var pending = _loadPendingFromLocal();
        if (pending.length > 0) {
          globalThis._Logger?.info('[FavouritesPanel] Browser came online — retrying ' + pending.length + ' pending change' + (pending.length > 1 ? 's' : ''));
          _retrySync();
        }
      });
    }

    // ── Boot drain ────────────────────────────────────────────────────
    // The 'online' event is the only other trigger, so a save/delete whose
    // request failed while the user WAS online (a server hiccup, a 500, a
    // validation drop) had no event to wait for and could sit pending for the
    // rest of the session — the row stayed hidden by the read filter with the
    // status line as the only hint. Attempt the queue once per page load when
    // the browser reports a connection. Silent on the way in: the pending
    // count is already stated by the status line, and re-announcing it at
    // every mount reads as a nag. The outcome toast is kept — a failed boot
    // retry must still say so.
    if (!_bootDrained) {
      _bootDrained = true;
      if (_loadPendingFromLocal().length > 0 &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        _retrySync(true);
      }
    }
  }

  // ═════════════════════════════════════════════════════════════════════
  // Bulk bar update
  // ═════════════════════════════════════════════════════════════════════

  // Localized string helper. S.t doesn't interpolate, so callers replace
  // {placeholders} manually. Falls back to the English default.
  function _t(key, fallback) {
    var S = window._sharedPanel;
    if (S && typeof S.t === 'function') return S.t(key, fallback);
    return fallback;
  }

  // Announce a status message to assistive tech via the panel's aria-live
  // region (a11y). No-op if the region isn't present.
  function _announce(slotEl, msg) {
    if (!slotEl || !msg) return;
    try {
      var live = slotEl.querySelector('#fav-live');
      if (live) live.textContent = String(msg);
    } catch (_) {}
  }

  function _updateBulkBar(slotEl) {
    var count = _countSelected();
    var bulkBar = slotEl.querySelector('#fav-bulk-bar');
    var countEl = slotEl.querySelector('#fav-bulk-count');
    var selectAllChk = slotEl.querySelector('#fav-select-all-cb');

    if (countEl) countEl.textContent = count;
    if (bulkBar) {
      if (count > 0) bulkBar.classList.add('show');
      else bulkBar.classList.remove('show');
    }
    _announce(slotEl, count + (count === 1 ? ' location selected' : ' locations selected'));

    // Restrict the bulk category dropdown to the categories that actually
    // exist among the selected places (with icons), instead of the full
    // hardcoded list. Categories come from user-stored place data, so every
    // interpolated value is escaped (XSS-safe).
    var bulkCatSelect = slotEl.querySelector('#fav-bulk-category');
    if (bulkCatSelect) {
      var places = _allPlaces || _loadFromLocal();
      var usedCats = {};
      for (var bci = 0; bci < places.length; bci++) {
        if (_selectedIds[places[bci].id]) usedCats[places[bci].category || 'Other'] = true;
      }
      var usedSorted = Object.keys(usedCats).sort();
      var optsHtml = '<option value="">Change category…</option>';
      for (var bj = 0; bj < usedSorted.length; bj++) {
        var escCat = _esc(usedSorted[bj]);
        optsHtml += '<option value="' + escCat + '">' + (CAT_EMOJI[usedSorted[bj]] || '📍') + ' ' + escCat + '</option>';
      }
      bulkCatSelect.innerHTML = optsHtml;
      bulkCatSelect.value = '';
    }

    // Update Select All checkbox state
    if (selectAllChk) {
      var allChks = slotEl.querySelectorAll('.fav-v2-card-chk');
      var total = allChks.length;
      var checked = 0;
      allChks.forEach(function (ch) { if (ch.classList.contains('checked')) checked++; });
      selectAllChk.checked = (checked === total && total > 0);
      selectAllChk.indeterminate = (checked > 0 && checked < total);
    }

    // Update label text: "Select all" ↔ "Deselect all"
    var labelSpan = slotEl.querySelector('#fav-select-all-label');
    if (labelSpan) {
      if (count > 0 && count === (slotEl.querySelectorAll('.fav-v2-card-chk').length || 0)) {
        labelSpan.textContent = S.t('panel.favourites.deselectAll', 'Deselect all');
      } else {
        labelSpan.textContent = S.t('panel.favourites.selectAll', 'Select all');
      }
    }
  }

  // ═════════════════════════════════════════════════════════════════════
  // No-results state helper
  // ═════════════════════════════════════════════════════════════════════

  function _updateNoResults(slotEl) {
    var noResults = slotEl && slotEl.querySelector('#fav-no-results');
    if (!noResults) return;
    var cards = slotEl.querySelectorAll('.fav-v2-card-item');
    var visibleCount = 0;
    cards.forEach(function (c) {
      if (c.style.display !== 'none') visibleCount++;
    });
    noResults.style.display = (cards.length > 0 && visibleCount === 0) ? '' : 'none';
  }

  // ═════════════════════════════════════════════════════════════════════
  // Category filter helper
  // ═════════════════════════════════════════════════════════════════════

  function _filterByCategory(slotEl) {
    // Use the data-cat attribute (set in _buildCatChips), NOT textContent —
    // textContent includes the emoji prefix (e.g. "⛰️ Peak (2)") so the old
    // textContent.replace() approach produced "⛰️ Peak" which never matched
    // the card's data-cat value of "Peak".
    var activeChip = slotEl.querySelector('.fav-v2-cat-chip.active');
    if (!activeChip) return;
    var cat = activeChip.getAttribute('data-cat') || 'all';

    var cards = slotEl.querySelectorAll('.fav-v2-card-item');
    cards.forEach(function (card) {
      var cardCat = card.getAttribute('data-cat') || 'Other';
      card.style.display = (cat === 'all' || cardCat === cat) ? '' : 'none';
    });
    _updateNoResults(slotEl);
  }

  // ═════════════════════════════════════════════════════════════════════
  function unmount() {
    _destroyDetailMapPreview();
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} _sheetObserver = null; }
    if (_setlocStop) { _setlocStop(); _setlocStop = null; }
    _slotEl = null;
    _props = null;
    _cloudSynced = false;
    _allPlaces = null;
    if (_overflowDocHandler) { document.removeEventListener('click', _overflowDocHandler); _overflowDocHandler = null; }
    if (_detailDocHandler) { document.removeEventListener('click', _detailDocHandler); _detailDocHandler = null; }
    if (_locationUnsubscribe && typeof _locationUnsubscribe === 'function') {
      _locationUnsubscribe();
      _locationUnsubscribe = null;
    }
  }

  function refresh(slotEl, props) {
    // Surface a brief loading state (a11y: aria-busy + a top progress bar in
    // CSS) so a manual/auto refresh isn't silent. Paint the indicator for a
    // frame before the (synchronous) re-render.
    if (slotEl && slotEl.isConnected) {
      slotEl.setAttribute('aria-busy', 'true');
      slotEl.classList.add('fav-v2-refreshing');
    }
    var run = function () {
      mount(slotEl, props);
      if (slotEl) {
        slotEl.removeAttribute('aria-busy');
        slotEl.classList.remove('fav-v2-refreshing');
      }
    };
    if (slotEl && slotEl.isConnected && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      run();
    }
  }

  // ═════════════════════════════════════════════════════════════════════
  // Public API
  // ═════════════════════════════════════════════════════════════════════

  var FavouritesPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (places) {
      // InspectorSlot's globalShowPanel fallback calls getContent(props) with
      // an options object (or undefined). Normalize non-array input to [] so
      // the modal fallback renders the empty-favourites state instead of
      // throwing (the caller swallows the throw and shows a placeholder).
      if (!Array.isArray(places)) places = [];
      return _buildHtml(places);
    }
  };

  if (typeof window !== 'undefined') {
    window.FavouritesPanel = FavouritesPanel;
    // Thin bridge so the FavouritesFull widget (and other surfaces) can open a
    // favourite's detail subpanel without reaching into panel internals.
    window.openFavouriteDetail = function (place) {
      try { _openDetailSubpanel(place); } catch (_) {}
    };

    // The detail subpanel is rendered as static `_t()`-baked HTML (it does not
    // carry [data-i18n] attributes), so the global i18n walker
    // (globalReapplyI18n) never touches it. An already-open detail would
    // therefore stay in the previously-active language when the user toggles
    // the UI locale — while every [data-i18n] surface re-translates. Re-open
    // the open detail (re-baking with the new locale) and re-mount the list
    // so the whole panel follows the language switch. Guarded so repeated
    // script execution can't stack document listeners.
    if (typeof document !== 'undefined' && !window.__favLocaleBound) {
      window.__favLocaleBound = true;
      document.addEventListener('click', function (ev) {
        var tgl = ev.target && ev.target.closest ? ev.target.closest('[data-locale-target="toggle"]') : null;
        if (!tgl) return;
        var detailStillOpen = typeof document !== 'undefined' &&
          document.querySelector('[data-subpanel="fav-detail"]');
        if (_detailPlace && detailStillOpen) {
          _openDetailSubpanel(_detailPlace);
        } else if (_slotEl && _slotEl.isConnected) {
          mount(_slotEl, _props);
        }
      });
    }
  }
})();

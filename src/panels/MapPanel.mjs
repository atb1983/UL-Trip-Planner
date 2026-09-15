/**
 * MapPanel — P5.2 / P.1 PR-N — complete rewrite matching map_full_panel_mockup.html.
 * ================================================================================
 * Supports 2 views: 'condensed' (inspector slot) and 'full' (expanded workspace).
 * The full view renders Leaflet inline via mapLeaflet.openMap (PR-A7 deep
 * interface; bootInlineMap → #map-inline-container inline-mode detection).
 *
 * Panel contract: mount(slotEl, props) · refresh(slotEl, props) · unmount()
 * NO import statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 *
 * Phase 173: i18n wired via [data-i18n] attributes + globalReapplyI18n() call
 * after render. All visible UI strings translatable (en + es).
 */

(function () {
  'use strict';

  /* ═══════════════════════════════════════════════════════════════
     HELPERS
     ═══════════════════════════════════════════════════════════════ */
  function _escM(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Display-friendly location name: strip the internal no-server-geocoder
   *  marker prefix ("(no-server-geocoder) 38.9839, -3.9305") so the UI shows
   *  just the plain name, per the app-wide naming TODO. */
  function _friendlyName(name) {
    return String(name || '').trim().replace(/^\(no-server-geocoder\)\s*/i, '').trim();
  }

  /** Coordinate label for the condensed hero — '—' when the value isn't a
   *  finite number (name-only homes carry lat: null; never crash on
   *  lat.toFixed). */
  function _mpCoordLabel(v) {
    return (typeof v === 'number' && Number.isFinite(v)) ? v.toFixed(4) : '—';
  }

  /** Resolve an i18n key; falls back to key when dict is unavailable. */
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  // ── Unsaved-changes guard (edit mode) ───────────────────────────
  // Snapshots the original waypoints when entering edit mode so back/close
  // can warn before discarding changes.

  function _snapshotWaypoints(wps) {
    if (!Array.isArray(wps)) return null;
    return wps.map(function (wp) {
      return {
        lat: wp.lat, lon: wp.lon, name: wp.name || '', type: wp.type || 'waypt',
        pointType: wp.pointType || null, customPointType: wp.customPointType || null
      };
    });
  }

  function _waypointsEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i].lat !== b[i].lat || a[i].lon !== b[i].lon || a[i].name !== b[i].name) return false;
      if ((a[i].pointType || null) !== (b[i].pointType || null)) return false;
      if ((a[i].customPointType || null) !== (b[i].customPointType || null)) return false;
    }
    return true;
  }

  function _hasUnsavedChanges() {
    if (!_originalWaypoints || !Array.isArray(_panelState.waypoints)) return false;
    return !_waypointsEqual(_originalWaypoints, _panelState.waypoints);
  }

  function _confirmLeaveEdit(onConfirm) {
    if (!_hasUnsavedChanges()) {
      if (typeof onConfirm === 'function') onConfirm();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _t('panel.map.discardTitle', 'Discard route changes?'),
        message: _t('panel.map.discardMsg', 'You have unsaved changes to this route.'),
        confirmLabel: _t('panel.map.discardConfirm', 'Discard'),
        cancelLabel: _t('panel.map.cancel', 'Cancel'),
        iconHtml: '⚠️',
        type: 'danger',
        onConfirm: onConfirm
      });
    } else if (typeof onConfirm === 'function') {
      onConfirm();
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     HOME LOCATION RESOLVER
     ═══════════════════════════════════════════════════════════════ */
  function _mapPanelReadHome(props) {
    // Shared resolver lives in mapLeaflet.js (single source of truth — also
    // used by SavedRoutesPanel). Fallback only for isolated test envs where
    // mapLeaflet isn't loaded.
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.readHomeLocation === 'function') {
      return window.mapLeaflet.readHomeLocation(props);
    }
    return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL STATE
     ═══════════════════════════════════════════════════════════════ */
  var _slotEl = null;
  // The SHARED offline-map action (window.OfflineMapAction) bound to this
  // mount's "More → Download map" item; dropped on unmount.
  var _dlMapAction = null;
  var _headerHostEl = null; // element now holding the map header (sheet-head when relocated, else _slotEl)
  var _sheetHeadTitleHidden = false; // true while the map owns the sheet head (title block hidden)
  var _mounted = false;
  var _mapInitialized = false;
  var _initTimer = null;  // track _initInlineMap setTimeout to avoid races
  var _locationUnsub = function () {};
  var _connectionUnsub = function () {};
  /** Track document-level listeners so we can remove them in unmount(). */
  var _docListeners = [];
  var _panelState = {
    view: 'condensed',         // 'condensed' | 'full'
    activeTileId: 'osm',
    waypoints: []              // { lat, lon, name, type, pointType?, customPointType?, routing? }
  };
  var _geocodedName = '';      // persists geocoded subtitle across re-renders
  var _pendingWaypoint = null; // { lat, lon } — draft waypoint placed by map clicks, not yet committed
  var _routeFeature = null;    // cached ORS GeoJSON feature with segments + steps for route-details panel
  var _lastTransportMode = '';  // transport mode used for the last calculated route ('walk'|'cycle'|'car'|'bus')
  var _routeLoadFromProps = false; // true when a saved route was loaded via mount(props)
  var _newRouteMode = false;       // true when mounted as a fresh "New Route" drill-in from SavedRoutes
  var _readOnlyMode = false;       // true for simple viewer mounts (e.g. Favourite locations)
  var _editRouteId = null;         // saved-route id being edited (designer/SavedRoutes drill-in) — save overrides it
  var _editRouteName = '';         // saved route name preserved across an edit save (single source of truth)
  var _routeTitle = '';            // editable route title (sidebar header) — overrides the derived name on save
  var _routeActivity = '';         // activity the user picked in the sidebar header ('' = derive from transport)
  var _routeGuardState = null;     // shared stale-response guard (js/map-router.mjs, audit F23)
  var _fallbackRouteLine = null;   // dashed preview line drawn while the ORS key is missing (audit F19)
  var _routeCapNoticeShown = false; // one-time "too many route points" notice per panel session (audit F22)
  var _originalWaypoints = null;   // snapshot of waypoints when entering edit mode (for unsaved-changes guard)
  var _inspGoBack = null;          // original globalRightInspector.goBack (restored on unmount)
  var _inspClose = null;           // original globalRightInspector.close (restored on unmount)
  var _beforeUnloadHandler = null; // stored beforeunload handler (removed on unmount)
  var _importFlow = null;          // shared RouteImporter flow ({ stage, render(), close() })
  var _wpCtxCloser = null;      // persistent document click listener for waypoint context popovers
  var _gpsTrailOn = false;      // PR-TF.2: GPS breadcrumb recording active
  var _gpsWatchId = null;       // navigator.geolocation watch id (cleared on unmount)
  var _gpsOffTrailToastAt = 0;  // throttle off-trail toasts to once/min

  // PR-TF.2: stop the breadcrumb geolocation watch. IIFE-level so both the
  // bindEvents toggle and unmount() can reach it (no watcher leaks).
  // ── Header root ───────────────────────────────────────────────
  // The map's toolbar (tile / overlays / transport / ⋮) lives in the
  // .mp-header. When the full map renders inside an inspector rail sheet
  // that has a .rail-sheet-head, the header is RELOCATED into that shared
  // head chrome (one header row instead of a duplicate in-body one). Every
  // toolbar binding must therefore resolve its elements against the CURRENT
  // header host (headerRoot) — never hard-code _slotEl — or a relocated
  // header's pills/popovers go dark after the move. _headerHostEl is set
  // when the header is moved and cleared on unmount/render resets.
  function _headerRoot() {
    return _headerHostEl || _slotEl;
  }
  function _stopGpsWatch() {
    if (_gpsWatchId != null && typeof navigator !== 'undefined' && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(_gpsWatchId); } catch (_) { /* noop */ }
    }
    _gpsWatchId = null;
  }
  var _elevVB = { W: 800, H: 130, padX: 24, padY: 22 };  // elevation chart viewBox constants (shared)
  var _routeElevCoords = null;   // cached full ORS geometry [lon,lat,elev] for detailed profile
  // F3: canonical NUMERIC route stats (km / metres / seconds) as last written
  // by the stats renderer. _displayedRouteStats used to re-parse the on-screen
  // strings, which are unit-formatted (miles/feet under the Imperial
  // preference) — saving an Imperial route therefore persisted miles as km and
  // feet as metres. These fields are the persistence/export source of truth;
  // the DOM text is display only.
  var _lastNumericStats = null;  // { distance:km, ascent:m, descent:m, duration:sec } | null
  // Auto-fetch guard for per-waypoint elevation (user request: freshly
  // dropped waypoints should show a profile without waiting for Calculate
  // Route). _elevFetchInflight prevents duplicate concurrent requests.
  // _elevBlockedUntil is keyed by coordinate and holds a retry-after stamp: a
  // point the provider could not resolve (null) — or every point of a request
  // that threw — is skipped until the stamp passes, so the resolve→re-check
  // cycle can never loop on an unresolvable point while a later retry stays
  // possible. Kept as a plain object (not a Set) so the map stays ES5-friendly
  // like the rest of this panel.
  var _elevFetchInflight = false;
  var _elevBlockedUntil = {};
  var ELEV_RETRY_MS = 20000;
  // Debounce handle for the auto-route (user request: a real path line
  // between waypoints without pressing Calculate Route). Any waypoint
  // geometry change schedules a quiet route calculation 900ms later; the
  // manual Calculate button stays for forcing a re-calc with another profile.
  var _autoRouteTimer = null;

  // ── Stop reordering (drag the colour bar / ↑↓ on it) ────────────────
  // The routing stops are reorderable, which is what the section's hint has
  // promised since v2. The ORIGIN and DESTINATION are defined BY POSITION
  // (first / last waypoint), so they are pinned: a drag clamps to the range
  // between them and the keyboard path refuses to move a terminal. Reordering
  // goes through ONE commit path (`reorderStop` → `_applyStopOrder`), fed by
  // both the pointer drag and the keyboard.
  var _stopDragEl = null;      // the row being dragged
  var _stopDragMoved = false;  // did the pointer actually move it?
  var _stopDragDoc = null;     // document listeners added for the drag, so unmount can drop them

  var TILE_ICONS = { osm: '🌍', topo: '⛰️', satellite: '🛰️', terrain: '🏔️' };
  var TILE_LABELS = { osm: 'Street', topo: 'Topo', satellite: 'Satellite', terrain: 'Terrain' };
  var TRANSPORT_ICONS = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' };
  var TRANSPORT_LABELS = { walk: 'Walk', cycle: 'Cycle', car: 'Drive', bus: 'Bus' };
  // Route activity (sidebar header): the editable title's companion picker.
  // Matches the SavedRoutes/importer vocabulary (hiking/walking/running/
  // cycling + the saved custom activity) so a saved route reads back correctly.
  var ROUTE_ACTIVITIES = [
    { value: 'hiking',  label: 'Hiking',  icon: '⛰️' },
    { value: 'walking', label: 'Walking', icon: '🚶' },
    { value: 'running', label: 'Running', icon: '🏃' },
    { value: 'cycling', label: 'Cycling', icon: '🚴' }
  ];
  // Map the transport mode to a sensible default activity (walk→hiking,
  // cycle→cycling, car/bus→walking) until the user picks one explicitly.
  function _transportActivity(transport) {
    return transport === 'cycle' ? 'cycling' : (transport === 'car' || transport === 'bus' ? 'walking' : 'hiking');
  }
  // The route algorithm (transport) default follows the user's ACTIVITY:
  // walking-family activities → on foot, cycling → cycle. Transport-only
  // modes (car/bus) are chosen explicitly at Calculate time, never derived.
  function _activityDefaultTransport(act) {
    return act === 'cycling' ? 'cycle' : 'walk';
  }
  function _activityMeta(act) {
    for (var i = 0; i < ROUTE_ACTIVITIES.length; i++) {
      if (ROUTE_ACTIVITIES[i].value === act) return ROUTE_ACTIVITIES[i];
    }
    return null;
  }

  // Effective route activity: the user's explicit pick wins, otherwise derive
  // from the current transport mode (walk→hiking, cycle→cycling, …).
  function _effectiveActivity() {
    var act = _routeActivity || _transportActivity(_lastTransportMode || 'walk');
    return _activityMeta(act) ? act : 'hiking';
  }

  // Default editable-title value when nothing else names the route yet:
  // "Origin → Destination" from the first/last waypoints.
  function _routeDefaultTitle() {
    var wps = _panelState.waypoints;
    if (!wps || !wps.length) return '';
    return (wps[0].name || 'Waypoint 1') + ' → ' + (wps[wps.length - 1].name || 'Destination');
  }

  // The activity pill shows the current activity (icon + label).
  function _activityPillLabel() {
    var meta = _activityMeta(_effectiveActivity()) || ROUTE_ACTIVITIES[0];
    return (meta.icon || '⛰️') + ' ' + (meta.label || 'Hiking');
  }

  // Radiogroup items for the activity popover — the four canonical activities
  // plus the saved custom activity (kept in sync with the importer's list).
  function _activityOptionsHtml() {
    var html = '';
    var current = _effectiveActivity();
    var i;
    for (i = 0; i < ROUTE_ACTIVITIES.length; i++) {
      var a = ROUTE_ACTIVITIES[i];
      var active = a.value === current;
      html += '<div class="mp-transport-item' + (active ? ' active' : '') + '" data-map-activity="' + a.value + '" role="menuitemradio" tabindex="0" aria-checked="' + (active ? 'true' : 'false') + '"><span aria-hidden="true">' + a.icon + '</span> ' + _escM(a.label) + '</div>';
    }
    var customName = '';
    try {
      if (typeof window !== 'undefined' && window.localStorage) customName = String(window.localStorage.getItem('customActivityName') || '').trim();
    } catch (_) {}
    if (customName) {
      var cactive = current === 'custom';
      html += '<div class="mp-transport-item' + (cactive ? ' active' : '') + '" data-map-activity="custom" role="menuitemradio" tabindex="0" aria-checked="' + (cactive ? 'true' : 'false') + '" data-custom-name="' + _escM(customName) + '"><span aria-hidden="true">✏️</span> ' + _escM(customName) + '</div>';
    }
    return html;
  }
  // Persisted transport-mode selection ('walk' default). Written by the
  // header transport pill and used by the Calculate button + waypoint ETAs.
  var TRANSPORT_STORAGE_KEY = 'mp_transport_mode';
  // Assumed walking pace (km/h) — feeds the gradient-adjusted duration
  // estimate (PaceEngine). F8: this must equal PaceEngine.DEFAULT_BASE_KPH (5)
  // so the same route doesn't render ~10% different times depending on which
  // code path drew it; _walkBaseKph() reads the canonical value at runtime.
  var WALK_SPEED_KPH = 5;
  // Flat planning speeds (km/h) per transport for the pre-calc estimate — a
  // cycle/car/bus draft is not walked at 5 km/h.
  var TRANSPORT_SPEED_KPH = { walk: 5, cycle: 15, car: 45, bus: 30 };
  function _walkBaseKph() {
    return (typeof window !== 'undefined' && window.PaceEngine
      && typeof window.PaceEngine.DEFAULT_BASE_KPH === 'number')
      ? window.PaceEngine.DEFAULT_BASE_KPH : WALK_SPEED_KPH;
  }
  function _transportSpeedKph(mode) {
    return TRANSPORT_SPEED_KPH[mode] || WALK_SPEED_KPH;
  }

  // Open OpenWeather forecast for a coordinate in a new tab.
  function _openWeather(lat, lon) {
    if (typeof lat === 'number' && typeof lon === 'number') {
      var url = 'https://openweathermap.org/find?lat=' + lat.toFixed(5) + '&lon=' + lon.toFixed(5);
      if (typeof window !== 'undefined' && window.open) window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  // Waypoint routing cap (user request): routing waypoints are the ones sent
  // to ORS for route calculation. POI waypoints (water, camp, food, …) are
  // excluded from the coordinate list. Origin/destination always route.
  var ROUTING_WAYPOINT_SOFT_CAP = 15;
  var ROUTING_WAYPOINT_HARD_CAP = 20;
  // Per-session latch for the soft-cap nudge toast.
  var _routingSoftCapNoticed = false;
  // POI visibility (Map sidebar v2 mockup): the POIs section's Show/Hide chip
  // hides the NON-routing markers on the map. Session-scoped on purpose — the
  // old hidden-TYPE filter persisted a list per route (`mp_hiddenPointTypes`)
  // and was removed, so this is a transient view toggle, not a saved setting.
  var _poisVisible = true;

  function _routingWaypointCount() {
    var wps = _panelState.waypoints;
    var count = 0;
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i], i, wps.length)) count++;
    }
    return count;
  }

  // Cap feedback for the "＋ Add route stop" button (Map sidebar v2 mockup):
  // a one-time nudge when the route gets long, a hard stop at the ceiling.
  // The server's own cap is 50; 15/20 keeps a day trip honest long before
  // that, and POIs never count. Returns false when a new stop must be refused.
  function _canAddRoutingStop() {
    var count = _routingWaypointCount();
    if (count >= ROUTING_WAYPOINT_HARD_CAP) {
      _toast(_t('panel.map.routingHardCap', 'Maximum {n} route stops — remove a stop or split the route.')
        .replace('{n}', String(ROUTING_WAYPOINT_HARD_CAP)), 'warn');
      return false;
    }
    if (count >= ROUTING_WAYPOINT_SOFT_CAP && !_routingSoftCapNoticed) {
      _routingSoftCapNoticed = true;
      _toast(_t('panel.map.routingSoftCap', 'Many stops — consider splitting this route into two days.'), 'info');
    }
    return true;
  }

  // A waypoint participates in ORS routing when:
  // - it is the first (origin) or last (destination) waypoint, OR
  // - it carries an explicit routing flag (the "＋ Add POI" button writes
  //   false; a tagged POI can be promoted back by clearing the tag), OR
  // - its point type is the NEUTRAL 'location' — what addWaypoint /
  //   insertWaypoint stamp on a plain stop — or it has no type at all.
  //
  // POI-category types (water, camp, food, shelter, summit, hazard, …) and a
  // custom label mark a SIDE-NOTE, not a via-point, so they stay out of the
  // coordinate list: the server's 50-point cap is real and a water marker
  // should not consume one. That makes the type picker the routing toggle —
  // tag a stop with a POI category to sideline it, or set it back to
  // 📍 Location to put it back on the route.
  function _isRoutingWaypoint(wp, idx, total) {
    if (!wp) return false;
    if (idx === 0 || idx === total - 1) return true;
    if (wp.routing === true) return true;
    if (wp.routing === false) return false;
    if (wp.pointType && wp.pointType !== 'location') return false;
    if (wp.customPointType && String(wp.customPointType).trim()) return false;
    return true;
  }

  // Waypoint point-type catalog (user request): the ⋮ context menu can tag a
  // waypoint as a landmark / water source / … with an icon, or with a custom
  // name. Stored on the waypoint as wp.pointType (built-in key) + optional
  // wp.customPointType. Rides through _panelState.waypoints → saveRoute, so a
  // tagged type survives the route save/export.
  //
  // The catalog itself is canonical in js/route-ui-helpers.mjs
  // (window.RouteUiHelpers.POINT_TYPES) so the picker here and the Trip
  // Designer's applied-route waypoint badge share one vocabulary. Resolved
  // lazily: this is a classic window-attached module, and the ES-module helper
  // can still be in flight when this function body first runs.
  function _pointTypes() {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    return (RU && Array.isArray(RU.POINT_TYPES)) ? RU.POINT_TYPES : [];
  }
  // Resolve a waypoint's point-type badge (icon + label). Returns null when
  // the waypoint has no type assigned.
  function _pointTypeInfo(wp) {
    if (!wp) return null;
    if (wp.pointType) {
      var types = _pointTypes();
      for (var p = 0; p < types.length; p++) {
        if (types[p].key === wp.pointType) {
          return { icon: types[p].icon, label: _t(types[p].labelKey, wp.pointType) };
        }
      }
      return { icon: '📍', label: String(wp.pointType) };
    }
    if (wp.customPointType && String(wp.customPointType).trim()) {
      return { icon: '✏️', label: String(wp.customPointType).trim() };
    }
    return null;
  }
  // Type picker shown as a sublevel of the waypoint ⋮ context popover when
  // the user chooses "Set type": an icon grid of the built-in point types, a
  // custom-name input (Enter applies), and a clear action when one is set.
  function _buildPointTypePicker(wp) {
    var cur = (wp && wp.pointType) || null;
    var customVal = (wp && wp.customPointType) ? String(wp.customPointType) : '';
    var hasType = !!_pointTypeInfo(wp);
    // Default to "location" when no type is set.
    var effectiveCur = cur || 'location';
    var h = '<div class="mp-wp-type-picker">'
      + '<div class="mp-wp-type-picker-label">' + _escM(_t('panel.map.chooseType', 'Waypoint type')) + '</div>'
      + '<div class="mp-wp-type-grid" role="radiogroup" aria-label="' + _escM(_t('panel.map.chooseType', 'Waypoint type')) + '">';
    // "None" option — clears any assigned type.
    h += '<button type="button" class="mp-wp-type-opt' + (cur === null ? ' active' : '') + '" data-point-type-key="" role="radio" aria-checked="' + (cur === null ? 'true' : 'false') + '" title="' + _escM(_t('panel.map.pointTypeNone', 'None')) + '">'
      + '<span class="mp-wp-type-opt-ico" aria-hidden="true">—</span>'
      + '<span class="mp-wp-type-opt-label">' + _escM(_t('panel.map.pointTypeNone', 'None')) + '</span>'
      + '</button>';
    var typeCatalog = _pointTypes();
    for (var p = 0; p < typeCatalog.length; p++) {
      var pt = typeCatalog[p];
      var active = pt.key === effectiveCur;
      h += '<button type="button" class="mp-wp-type-opt' + (active ? ' active' : '') + '" data-point-type-key="' + pt.key + '" role="radio" aria-checked="' + (active ? 'true' : 'false') + '" title="' + _escM(_t(pt.labelKey, pt.key)) + '">'
        + '<span class="mp-wp-type-opt-ico" aria-hidden="true">' + pt.icon + '</span>'
        + '<span class="mp-wp-type-opt-label">' + _escM(_t(pt.labelKey, pt.key)) + '</span>'
        + '</button>';
    }
    h += '</div>'
      + '<div class="mp-wp-type-custom-row">'
      + '<input type="text" class="mp-wp-type-custom-input" data-point-type-custom-input placeholder="' + _escM(_t('panel.map.customTypePlaceholder', 'Custom type…')) + '" value="' + _escM(customVal) + '" maxlength="40" aria-label="' + _escM(_t('panel.map.customTypePlaceholder', 'Custom type…')) + '">'
      + (customVal ? '<button type="button" class="mp-wp-type-clear" data-point-type-clear title="' + _escM(_t('panel.map.clearType', 'Clear type')) + '" aria-label="' + _escM(_t('panel.map.clearType', 'Clear type')) + '">✕</button>' : '')
      + '</div>'
      + '</div>';
    return h;
  }
  // Position an open waypoint context popover (moved to document.body) with
  // fixed coords anchored to its ⋮ button, flipping above when it would
  // overflow the viewport bottom.
  function _wpRepositionPopover(popover) {
    var ownerBtn = popover._mpOwnerBtn;
    if (!ownerBtn) return;
    var btnRect = ownerBtn.getBoundingClientRect();
    var popoverH = popover.offsetHeight || 180;
    var popoverW = popover.offsetWidth || 170;
    var gap = 4;
    // Default: right-aligned, below button
    var top = btnRect.bottom + gap;
    if (top + popoverH > window.innerHeight - 8) {
      // Flip above
      top = btnRect.top - popoverH - gap;
      if (top < 8) top = 8;
    }
    var left = btnRect.right - popoverW;
    if (left < 8) left = 8;
    if (left + popoverW > window.innerWidth - 8) left = window.innerWidth - popoverW - 8;
    popover.style.top = top + 'px';
    popover.style.left = left + 'px';
    popover.style.right = 'auto';
    popover.style.bottom = 'auto';
  }
  // Open/close a waypoint context popover (shared by the ⋮ button AND the
  // map-marker click, which opens the same menu so the user can edit the
  // waypoint's type without reaching for the sidebar).
  function _wpTogglePopover(wrap, popover, btn, forceOpen) {
    // Close all other open waypoint popovers (in list AND in body)
    var allPops = document.querySelectorAll('.mp-wp-ctx-popover:not(.hidden)');
    for (var ap = 0; ap < allPops.length; ap++) {
      if (allPops[ap] !== popover) {
        allPops[ap].classList.add('hidden');
        // Restore to original parent if moved to body
        var op = allPops[ap];
        if (op._mpOwnerWrap && op.parentNode !== op._mpOwnerWrap) {
          try { op._mpOwnerWrap.appendChild(op); } catch (_) {}
        }
        if (op._mpOwnerBtn) op._mpOwnerBtn.setAttribute('aria-expanded', 'false');
      }
    }
    var hiddenNow = popover.classList.contains('hidden');
    var opening = forceOpen ? true : hiddenNow;
    popover.classList.toggle('hidden', !opening);
    if (btn) btn.setAttribute('aria-expanded', String(opening));
    if (opening) {
      // Move to document.body to escape all stacking contexts + overflow clipping
      if (popover.parentNode !== document.body) {
        popover._mpOwnerWrap = wrap;  // store direct refs for closer + restore
        popover._mpOwnerBtn = btn;
        document.body.appendChild(popover);
      }
      // A previous close may have left the picker sublevel in place.
      _wpRestoreMenuIfNeeded(popover);
      _wpRepositionPopover(popover);
    }
  }
  // Close a waypoint context popover: hide it and move it back to its owner
  // wrap so it never lingers orphaned in document.body.
  function _wpHidePopover(popover) {
    popover.classList.add('hidden');
    var ownerWrap = popover._mpOwnerWrap;
    if (ownerWrap && popover.parentNode !== ownerWrap) {
      try { ownerWrap.appendChild(popover); } catch (_) {}
    }
    var ownerBtn = popover._mpOwnerBtn;
    if (ownerBtn) ownerBtn.setAttribute('aria-expanded', 'false');
  }
  // If a popover was hidden while showing a sublevel (type picker), restore
  // the main menu before the next open so stale picker state never lingers.
  function _wpRestoreMenuIfNeeded(popover) {
    if (!popover._mpMenuKids) return;
    var sub = popover.querySelector('.mp-wp-type-submenu');
    if (sub) sub.remove();
    var saved = popover._mpMenuKids;
    for (var k = 0; k < saved.length; k++) popover.appendChild(saved[k]);
    popover._mpMenuKids = null;
  }
  // "Set type" sublevel: the context popover swaps its content to the
  // point-type picker (icon grid + custom input + back item) instead of
  // collapsing into an inline row. The menu's DOM nodes are detached — their
  // listeners survive — so "back" re-appends them without re-wiring.
  function _wpShowTypeSubmenu(popover, wp, idx) {
    var menuKids = [];
    while (popover.firstChild) menuKids.push(popover.removeChild(popover.firstChild));
    var sub = document.createElement('div');
    sub.className = 'mp-wp-type-submenu';
    sub.innerHTML = '<button type="button" class="mp-wp-ctx-item mp-wp-type-back" data-action="type-back" role="menuitem">'
      + '<span aria-hidden="true">←</span> ' + _escM(_t('panel.map.backToMenu', 'Back to menu')) + '</button>'
      + _buildPointTypePicker(wp);
    popover.appendChild(sub);
    popover._mpMenuKids = menuKids;
    // The picker is wider than the menu — re-anchor to the button.
    _wpRepositionPopover(popover);
    var backBtn = sub.querySelector('[data-action="type-back"]');
    if (backBtn) backBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      sub.remove();
      var saved = popover._mpMenuKids || [];
      for (var k = 0; k < saved.length; k++) popover.appendChild(saved[k]);
      popover._mpMenuKids = null;
      _wpRepositionPopover(popover);
    });
    _wireTypePickerControls(sub, idx, function () {
      _wpHidePopover(popover);
    });
  }
  // Wire a point-type picker's icon grid + custom input + clear action.
  // onDone closes the picker surface after a choice is made or cancelled.
  function _wireTypePickerControls(rootEl, wpIdx, onDone) {
    var opts = rootEl.querySelectorAll('.mp-wp-type-opt');
    for (var oi = 0; oi < opts.length; oi++) {
      (function (optEl) {
        optEl.addEventListener('click', function () {
          var wp = _panelState.waypoints[wpIdx];
          if (!wp) return;
          var key = optEl.getAttribute('data-point-type-key');
          if (key === null) return;
          if (!key) {
            // Default "None" option — clear any assigned built-in/custom type.
            delete wp.pointType;
            delete wp.customPointType;
            if (onDone) onDone();
            _renderWaypointList();
            _toast('🏷️ ' + _t('panel.map.typeCleared', 'Waypoint type cleared'), 'info');
            return;
          }
          wp.pointType = key;
          delete wp.customPointType;
          if (onDone) onDone();
          _renderWaypointList();
          _toast('🏷️ ' + _t('panel.map.typeSet', 'Waypoint type set'), 'success');
        });
      })(opts[oi]);
    }
    var clearBtn = rootEl.querySelector('[data-point-type-clear]');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      var wp = _panelState.waypoints[wpIdx];
      if (!wp) return;
      delete wp.pointType;
      delete wp.customPointType;
      if (onDone) onDone();
      _renderWaypointList();
      _toast('🏷️ ' + _t('panel.map.typeCleared', 'Waypoint type cleared'), 'info');
    });
    var customInput = rootEl.querySelector('[data-point-type-custom-input]');
    if (customInput) customInput.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Enter') {
        ev.preventDefault();
        var wp = _panelState.waypoints[wpIdx];
        if (!wp) return;
        var val = customInput.value.trim();
        if (val) {
          wp.customPointType = val;
          delete wp.pointType;
          _toast('🏷️ ' + _t('panel.map.typeSet', 'Waypoint type set'), 'success');
        } else {
          delete wp.customPointType;
          delete wp.pointType;
          _toast('🏷️ ' + _t('panel.map.typeCleared', 'Waypoint type cleared'), 'info');
        }
        if (onDone) onDone();
        _renderWaypointList();
      }
      if (ev && ev.key === 'Escape') {
        ev.preventDefault();
        if (onDone) onDone();
      }
    });
    // Typing in the custom input must not bubble to row/menu handlers.
    if (customInput) customInput.addEventListener('click', function (ev) { if (ev) ev.stopPropagation(); });
  }
  // DEV-user gate for the GPS trail (PR-TF.2): the breadcrumb recorder is a
  // developer/testing feature, not end-user UI (user request). Same seam as
  // ProfilePanel._profileIsDev / PluginsManager._isDevUser: globalIsUserDeveloper
  // preferred, __userIdentity.isDeveloper fallback, FAILS CLOSED (missing
  // identity ⇒ non-dev ⇒ feature hidden).
  function _isDevUser() {
    if (typeof window === 'undefined') return false;
    if (typeof window.globalIsUserDeveloper === 'function') {
      try { return !!window.globalIsUserDeveloper(); } catch (_) {}
    }
    return !!(window.__userIdentity && window.__userIdentity.isDeveloper);
  }
  function _persistedTransport() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(TRANSPORT_STORAGE_KEY);
      if (raw && TRANSPORT_LABELS[raw]) return raw;
    } catch (_) {}
    return null;
  }
  function _persistTransport(mode) {
    try { if (window.localStorage) window.localStorage.setItem(TRANSPORT_STORAGE_KEY, mode); } catch (_) {}
  }
  // Current route profile (transport): an explicit/last choice wins, else the
  // persisted one, else the default derived from the header ACTIVITY
  // (walking-family → on foot, cycling → cycle). Car/bus are only reachable
  // via an explicit choice at Calculate time.
  function _currentTransport() {
    var actDefault = _activityDefaultTransport(_effectiveActivity());
    return _lastTransportMode || _persistedTransport() || actDefault || 'walk';
  }
  /* ═══════════════════════════════════════════════════════════════
     ACTION-BUTTON ICONS (inline SVG — never emoji)
     ═══════════════════════════════════════════════════════════════ */
  // The stop / POI row buttons drew emoji (🌤️ ✏️ 🗑️). An emoji glyph comes
  // from the PLATFORM's emoji font, so where a codepoint is missing the browser
  // substitutes a placeholder box: the delete button rendered as a boxed glyph
  // while its neighbours looked fine (user report). These buttons are panel
  // chrome, not content, so they are drawn as inline SVG — the same convention
  // the map's own fit-all / expand controls already use. `stroke: currentColor`
  // lets the icon-button primitive's colour drive them, which also means the
  // destructive button tints on hover like the rest of the row.
  function _icoSvg(inner, size) {
    var px = size || 14;
    return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '"'
      + ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"'
      + ' stroke-linejoin="round" aria-hidden="true" focusable="false">' + inner + '</svg>';
  }
  // Cloud + sun (forecast).
  var ICO_WEATHER = _icoSvg('<circle cx="8" cy="8" r="3"/><path d="M13 19h5a3 3 0 0 0 0-6 5 5 0 0 0-9.6 1.2A2.5 2.5 0 0 0 8 19h5z"/>');
  // Pencil (edit).
  var ICO_EDIT = _icoSvg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>');
  // Wastebasket (delete).
  var ICO_TRASH = _icoSvg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/>');

  /* ═══════════════════════════════════════════════════════════════
     HTML BUILDERS
     ═══════════════════════════════════════════════════════════════ */

  /** Canonical compact preview host (mapLeaflet.mapPreviewHtml). Returns ''
   *  when the shared map module is absent — a degraded env loses the picture,
   *  it never gets a bespoke host that defeats every inline-chrome rule. */
  function _mapPreviewHostHtml() {
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    // The CONDENSED card shows ONE place (the home base), so it names itself a
    // location preview — the pin drawn there is a location pin, not a route
    // marker. The read-only ROUTE preview keeps panel.map.readOnlyPreview.
    return (ml && typeof ml.mapPreviewHtml === 'function')
      ? ml.mapPreviewHtml({ ariaLabel: _t('panel.map.locationPreview', 'Location preview') })
      : '';
  }

  // ── Condensed view (inspector slot) ──
  function _buildCondensedHtml(home) {
    var h = '<div class="mp-condensed' + (_readOnlyMode ? ' mp-readonly-mode' : '') + '">';

    // Hero card with the clean location name (no internal marker, no fake
    // elevation — the coordinates live inside the map itself).
    h += '<div class="mp-cond-hero panel-hero-tinted panel-hero-tint--emerald">'
      + '<div class="mp-cond-hero-ico" aria-hidden="true">📍</div>'
      + '<div class="mp-cond-hero-body">'
      + '<div class="mp-cond-hero-title">' + _escM(_friendlyName(home.name)) + '</div>'
      + '<div class="mp-cond-hero-sub">' + _escM(_mpCoordLabel(home.lat)) + ', ' + _escM(_mpCoordLabel(home.lon)) + '</div>'
      + '</div></div>';

    // Small inline map preview — the CANONICAL host (mapLeaflet.mapPreviewHtml).
    // The host id + `mp-cond-map map-readonly` pair ARE the contract MapView.html
    // / MapPanel.css key the inline-chrome rules on, so this panel never
    // hand-writes the div.
    h += _mapPreviewHostHtml();

    // Open Full Map CTA — data-i18n so Spanish users see translated label
    h += '<button type="button" class="mp-open-full-btn" id="mp-open-full-btn" data-i18n="panel.map.openFull">⛶ Open Full Map Canvas</button>'
      // Hidden backward-compat ID for panel-content.tests.js
      + '<button type="button" class="mp-open-full-btn" id="map-panel-open-full" style="display:none;" aria-hidden="true">⛶ Open Full Map Canvas</button>';

    h += '</div>'; // .mp-condensed
    return h;
  }

  // ── Full view (expanded workspace) ──
  function _buildFullHtml(home) {
    // GPS trail is DEV-only (user request): the breadcrumb recorder toggle + its
    // clear action render ONLY for developer users, flagged with a DEV badge.
    var isDevUser = _isDevUser();
    var hasReadOnlyRoute = _readOnlyMode && ((_panelState.waypoints && _panelState.waypoints.length >= 2)
      || (_routeFeature && _routeFeature.geometry && Array.isArray(_routeFeature.geometry.coordinates)
        && _routeFeature.geometry.coordinates.length >= 2));
    var h = '<div class="mp-full' + (_readOnlyMode ? ' mp-readonly-mode' : '')
      + (hasReadOnlyRoute ? ' mp-readonly-route-mode' : '') + '">';

    // Header
    h += '<div class="mp-header">'
      + '<div class="mp-header-title">'
      + '<span aria-hidden="true">🌍</span> <span data-i18n="panel.map.title">MAP</span>'
      + '<span class="mp-header-sub"><span class="mp-header-sub-label" data-i18n="panel.map.homeBase">Home base</span> ' + _escM(_friendlyName(_geocodedName || home.name)) + '</span>'
      + '</div>'
      + '<div class="mp-header-toolbar">'

      // Tile selector popover
      + '<div class="pp-relative" id="mp-tile-wrap">'
      + '<button type="button" class="mp-pill active" id="mp-tile-pill" aria-haspopup="true" aria-expanded="false">'
      + '<span aria-hidden="true">' + TILE_ICONS[_panelState.activeTileId] + '</span> '
      + '<span id="mp-tile-label">' + TILE_LABELS[_panelState.activeTileId] + '</span> ▾'
      + '</button>'
      + '<div class="mp-popover" id="mp-tile-popover" role="menu" hidden>';
    var tileIds = ['osm', 'topo', 'satellite', 'terrain'];
    for (var ti = 0; ti < tileIds.length; ti++) {
      var tid = tileIds[ti];
      var isActiveTile = _panelState.activeTileId === tid;
      h += '<div class="mp-popover-item' + (isActiveTile ? ' active' : '') + '" data-tile-id="' + tid + '" role="menuitemradio" aria-checked="' + (isActiveTile ? 'true' : 'false') + '" tabindex="0">'
        + '<span aria-hidden="true">' + TILE_ICONS[tid] + '</span> ' + TILE_LABELS[tid] + '</div>';
    }
    h += '</div></div>'

      // Types pill + popover (waypoint-type map filter — replaces the old
      // Overpass POI overlays; user request)
      // Activity pill + popover (header toolbar, user request): what the
      // user is doing — the route's persistent identity + pace. Drives the
      // Calculate-time route-profile default (walking-family → on foot,
      // cycling → cycle). Transport-only modes (car/bus) are chosen at
      // Calculate time, so they never clutter the header.
      + '<div class="pp-relative" id="mp-activity-wrap">'
      + '<button type="button" class="mp-pill" id="mp-activity-pill" aria-haspopup="true" aria-expanded="false" title="' + _escM(_t('panel.map.activityLabel', 'Activity')) + '" aria-label="' + _escM(_t('panel.map.activityLabel', 'Activity')) + '">'
      + '<span id="mp-activity-pill-label">' + _activityPillLabel() + '</span> ▾'
      + '</button>'
      + '<div class="mp-transport-popover" id="mp-activity-popover" role="menu" hidden>'
      + '<div class="mp-transport-popover-label" data-i18n="panel.map.activityLabel">Activity</div>'
      + _activityOptionsHtml()
      + '</div>'
      + '</div>'

      // More (⋮) popover
      + '<div class="pp-relative" id="mp-more-wrap">'
      + '<button type="button" class="mp-more-btn" id="mp-more-btn" aria-haspopup="true" aria-expanded="false" aria-label="' + _escM(_t('panel.map.moreOptions', 'More options')) + '">⋮</button>'
      + '<div class="mp-popover right" id="mp-more-popover" role="menu" hidden>'
      + '<div class="mp-popover-item" data-action="import-route" role="menuitem" tabindex="0" data-i18n="panel.map.importRoute">📥 Import</div>'
      + '<div class="mp-popover-item" data-action="export-route" role="menuitem" tabindex="0" data-i18n="panel.map.exportGpx">📤 Export</div>'
      // Offline map (user request): same warm/check/clear path as Saved
      // Routes, scoped to the route being edited here. Label flips to
      // "💾 Cached (click to delete)" when the waypoint bbox is already in
      // the REAL SW tile cache (refreshed async every render).
      // Offline-map item: the shared OfflineMapAction controller paints the
      // label AND the area's cost ([data-cache-hint]) — the popover is only
      // 180px wide, so the price rides its own sub-line (see MapPanel.css).
      + '<div class="mp-popover-item" data-action="download-map" id="mp-more-dlmap" role="menuitem" tabindex="0">'
      + '<span data-cache-label>⬇️ ' + _t('panel.savedRoutes.downloadMap', 'Download map') + '</span>'
      + '<span data-cache-hint hidden></span>'
      + '</div>'
      + (isDevUser ? '<div class="mp-popover-item" data-action="gps-trail" id="mp-more-trail" role="menuitemcheckbox" aria-checked="false" tabindex="0" data-i18n="panel.map.gpsTrail">📍 GPS trail<span class="mp-dev-badge" data-i18n="preferences.developer.devBadge">DEV</span></div>' : '')
      + (isDevUser ? '<div class="mp-popover-item" data-action="gps-trail-clear" id="mp-more-trail-clear" role="menuitem" tabindex="0" data-i18n="panel.map.gpsTrailClear">🧹 Clear trail</div>' : '')
      // Divider between the route-owning actions and the "open elsewhere"
      // links (map sidebar v2 mockup). The rule went away when the standalone
      // Export button moved into this menu, which left the items reading as
      // one flat list.
      + '<div class="mp-popover-separator" role="separator"></div>'
      + '<div class="mp-popover-item" data-action="google-maps" role="menuitem" tabindex="0" data-i18n="panel.map.googleMaps">🌍 See on Google Maps</div>'
      + '<div class="mp-popover-item" data-action="openstreetmap" role="menuitem" tabindex="0" data-i18n="panel.map.openstreetmap">🌍 See on OpenStreetMap</div>'
      + '</div></div>'

      + '</div>' // .mp-header-toolbar
      + '</div>'; // .mp-header

    // Body (map column + sidebar)
    h += '<div class="mp-body">'

      // Map column — flex-direction: column so the map fills the top and
      // the details panel hugs the bottom of the map area.
      + '<div class="mp-map-col">'

      // Map area
      // The accessible name tracks the mode: a read-only drill-in and an
      // editable route map are different surfaces, and labelling the editable
      // one "Read-only map" described the wrong thing to screen readers.
      + '<div class="mp-map' + (_readOnlyMode ? ' map-readonly' : '') + '" id="map-inline-container" aria-label="'
      + _escM(_readOnlyMode ? _t('panel.map.ariaReadOnly', 'Read-only map')
        : _t('panel.map.ariaInteractive', 'Interactive route map')) + '">'
      + '<div class="mp-map-lifecycle" data-map-lifecycle role="status" aria-live="polite">' + _t('panel.map.mapPreparing', 'Preparing map…') + '</div>'
      + '<div class="mp-map-connectivity" data-map-connectivity role="status" aria-live="polite" hidden></div>'
      + '</div>'

      // Details panel — at the bottom of the map area (inside .mp-map-col)
      + '<div class="mp-details collapsed" id="mp-details">'
      + '<div class="mp-details-header" id="mp-details-header">'
      + '<div class="mp-details-header-label">'
      + '<button type="button" class="panel-icon-btn-sm mp-details-collapse-btn" id="mp-details-collapse-btn" aria-label="' + _escM(_t('panel.savedRoutes.toggleDetails', 'Toggle route details')) + '" aria-expanded="false" aria-controls="mp-details-body">▼</button>'
      + '<h4 data-i18n="panel.map.details">Details</h4>'
      + '</div>'
      + '</div>'
      + '<div class="mp-details-body" id="mp-details-body">'
      + '<div class="mp-route-head" id="mp-route-head">'
      + '<label class="mp-field-label" for="mp-route-title-input" data-i18n="panel.map.titleLabel">Title</label>'
      + '<input type="text" class="mp-route-title-input" id="mp-route-title-input" maxlength="80" placeholder="' + _escM(_t('panel.map.routeTitlePlaceholder', 'Route title…')) + '" aria-label="' + _escM(_t('panel.map.routeTitlePlaceholder', 'Route title…')) + '" value="' + _escM(_routeTitle || _editRouteName || _geocodedName || _routeDefaultTitle()) + '">'
      + '</div>'
      + '<div class="mp-preview-stats">'
      + '<div class="mp-stat"><div class="mp-stat-label"><span class="mp-stat-ico" aria-hidden="true">📏</span> <span data-i18n="panel.map.distance">Distance</span></div><div class="mp-stat-val accent" id="mp-preview-dist">--</div></div>'
      + '<div class="mp-stat"><div class="mp-stat-label"><span class="mp-stat-ico" aria-hidden="true">⏱️</span> <span data-i18n="panel.map.duration">Duration</span> <span class="mp-stat-est">(' + _t('panel.map.estimated', 'est.') + ')</span></div><div class="mp-stat-val" id="mp-preview-dur">-- hrs</div></div>'
      + '<div class="mp-stat"><div class="mp-stat-label"><span class="mp-stat-ico" aria-hidden="true">⛰️</span> <span data-i18n="panel.map.ascent">Ascent</span></div><div class="mp-stat-val green" id="mp-preview-elev">+-- m</div></div>'
      + '</div>'
      + '<div class="mp-elevation-chart" id="mp-elevation-chart">'
      + '<div class="mp-elevation-empty" id="mp-elevation-empty"><span class="mp-elevation-empty-ico" aria-hidden="true">⛰️</span><span data-i18n="panel.map.elevationEmpty">Add waypoints with elevation to see the profile</span></div>'
      + '</div>'
      + '</div>'
      + '</div>' // .mp-map-col

      // Sidebar
      + '<div class="mp-sidebar" id="mp-sidebar">'
      + '<div class="mp-sidebar-content" id="mp-sidebar-content">'

      // Search
      + '<div class="mp-search-wrap">'
      + '<span class="search-ico" aria-hidden="true">🔍</span>'
      + '<input type="text" id="mp-search" data-i18n-placeholder="panel.map.searchPlaceholder" placeholder="Search location or coordinates…">'
      + '<button type="button" class="mp-search-go" id="mp-search-go" title="' + _escM(_t('panel.map.searchGoTitle', 'Search (Enter)')) + '" aria-label="' + _escM(_t('panel.map.searchAria', 'Search')) + '">GO</button>'
      + '</div>'

      // Route stops (collapsible)
      + '<div class="mp-section" id="mp-route-stops-sec">'
      + '<div class="mp-section-head" id="mp-route-stops-head" role="button" tabindex="0" aria-expanded="true">'
      + '<span class="mp-section-title"><span aria-hidden="true">📍</span> <span data-i18n="panel.map.routeStops">Route stops</span>'
      + '<span class="mp-section-count is-routing" id="mp-route-stops-count">0</span></span>'
      // Reorder hint — shown only when there is an INTERMEDIATE stop to move
      // (a 2-stop route has nothing between its terminals). refresh toggles it.
      + '<span class="mp-section-hint" id="mp-route-stops-hint" data-i18n="panel.map.tapToReorder" hidden>drag to reorder</span>'
      + '<span class="mp-chevron" aria-hidden="true">▼</span>'
      + '</div>'
      + '<div class="mp-section-body">'
      + '<div class="mp-route-stops" id="mp-route-stops"></div>'
      // Reorder feedback for assistive tech: the drag is invisible to a screen
      // reader, so every committed move is announced here (the focused handle
      // also moves to the stop's new row, so the next ↑/↓ continues from there).
      + '<span class="sr-only" id="mp-stops-status" role="status" aria-live="polite"></span>'
      + '<button type="button" class="mp-add-btn" id="mp-add-route-stop-btn" data-i18n="panel.map.addRouteStop">＋ Add route stop</button>'
      + '</div>'
      + '</div>'

      // POIs (collapsible)
      + '<div class="mp-section" id="mp-pois-sec">'
      + '<div class="mp-section-head" id="mp-pois-head" role="button" tabindex="0" aria-expanded="true">'
      + '<span class="mp-section-title"><span aria-hidden="true">🏕️</span> <span data-i18n="panel.map.pois">Points of interest</span>'
      + '<span class="mp-section-count is-poi" id="mp-pois-count">0</span></span>'
      + '<button type="button" class="mp-toggle-pois on" id="mp-toggle-pois" aria-pressed="true" data-i18n="panel.map.show">Show</button>'
      + '<span class="mp-chevron" aria-hidden="true">▼</span>'
      + '</div>'
      + '<div class="mp-section-body">'
      + '<div class="mp-poi-list" id="mp-poi-list"></div>'
      + '<button type="button" class="mp-add-btn poi-add" id="mp-add-poi-btn" data-i18n="panel.map.addPoi">＋ Add POI</button>'
      + '</div>'
      + '</div>'

      // Route Details — turn-by-turn steps from ORS, hidden until route is calculated
      + '<div class="mp-route-details collapsed" id="mp-route-details" style="display:none;">'
      + '<div class="mp-section-title mp-section-title--details-header" id="mp-route-details-header">'
      + '📋 <span data-i18n="panel.map.routeDetails">Route Details</span>'
      + '<button type="button" class="panel-icon-btn-sm mp-clear-route-btn" id="mp-clear-route-btn" aria-label="' + _escM(_t('panel.map.clearRoute', 'Clear route')) + '" title="' + _escM(_t('panel.map.clearRoute', 'Clear route')) + '">✕</button>'
      + '<span class="mp-route-details-chevron" aria-hidden="true">▼</span>'
      + '</div>'
      + '<div class="mp-route-details-body" id="mp-route-details-body"></div>'
      + '</div>'

      + '</div>' // .mp-sidebar-content

      // Sidebar footer — conditional actions
      + '<div class="mp-sidebar-footer" id="mp-sidebar-footer">'
      // Footer CTAs ride the canonical .ul-cta system (AGENTS §5.1; the note in
      // _buttons.css lists .mp-calc-route-btn as one of the classes it replaced).
      // The mp-* classes are now only hooks + layout: they must not re-declare
      // the canonical font, colour, border or radius. Clear route uses the
      // canonical destructive modifier instead of the inline red gradient it
      // used to carry.
      + '<button type="button" class="ul-cta ul-cta--primary mp-cta-primary" id="mp-calc-route-footer-btn" data-i18n="panel.map.calcRoute"' + (_hasCalculatedRoute() ? ' hidden' : '') + '>🧭 Calculate Route</button>'
      + '<button type="button" class="ul-cta ul-cta--danger mp-cta-primary" id="mp-clear-route-footer-btn" data-i18n="panel.map.clearRoute" hidden>🗑 Clear route</button>'
      + '<div class="mp-actions-pin" id="mp-actions-pin">'
      + '<button type="button" class="ul-cta ul-cta--primary mp-btn-primary' + ((_newRouteMode || _editRouteId) ? ' mp-btn-primary--tall' : '') + '" id="mp-create-trip-btn" data-i18n="' + (_editRouteId ? 'panel.map.updateRoute' : (_newRouteMode ? 'panel.map.saveRoute' : 'panel.map.createTrip')) + '">' + (_editRouteId ? '💾 Update Route' : (_newRouteMode ? '💾 Save Route' : '🚀 Create Trip from Route')) + '</button>'
      + (_editRouteId ? '<button type="button" class="ul-cta ul-cta--success" id="mp-save-plan-btn" data-i18n="panel.map.updatePlanTrip">💾 Update & plan trip</button>' : '')
      + '</div>'
      + '</div>'

      + '</div>' // .mp-sidebar

      + '</div>'; // .mp-body

    h += '</div>'; // .mp-body-root flex wrapper
    return h;
  }

  // ── Render sidebar waypoint lists ──
  // Splits waypoints into route stops (routing) and POIs (non-routing) and
  // renders each into its own collapsible section.
  // ── Stop reordering ────────────────────────────────────────────────

  /** Array indices of the ROUTING waypoints, in current order. */
  function _routingSlots(wps) {
    var out = [];
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i], i, wps.length)) out.push(i);
    }
    return out;
  }

  /** Announce a committed move in the sidebar's live region (screen readers
   *  cannot see a drag, and the row's own position text is visual only). */
  function _announceStopMove(name, pos, total) {
    var el = _slotEl ? _slotEl.querySelector('#mp-stops-status') : null;
    if (!el) return;
    el.textContent = _t('panel.map.stopMoved', '{name} moved to position {n} of {total}')
      .replace('{name}', String(name == null ? '' : name))
      .replace('{n}', String(pos))
      .replace('{total}', String(total));
  }

  /**
   * Commit a new ROUTING order. `idxOrder` carries the OLD array indices in the
   * new order (one entry per routing slot), so POIs keep their array positions —
   * the stops list never showed them, and moving a POI would be a silent edit
   * the user never asked for. `focusIdx` is the moved stop's NEW array index:
   * its handle takes focus back after the re-render, so a keyboard reorder can
   * continue with another ↑ / ↓ instead of dropping focus to the document.
   */
  function _applyStopOrder(idxOrder, focusIdx) {
    var wps = _panelState.waypoints;
    var slots = _routingSlots(wps);
    if (!idxOrder || idxOrder.length !== slots.length) return false;
    var seen = {};
    for (var k = 0; k < idxOrder.length; k++) {
      var old = idxOrder[k];
      if (typeof old !== 'number' || !wps[old] || seen[old]) return false;
      seen[old] = true;
    }
    var next = wps.slice();
    for (var s = 0; s < slots.length; s++) next[slots[s]] = wps[idxOrder[s]];
    _panelState.waypoints = next;
    if (_slotEl) {
      _renderWaypointList();
      _updateStats();
    }
    // The route's geometry follows the waypoint order, so the drawn route is
    // stale now — recalculate quietly, exactly like every other waypoint edit.
    _scheduleAutoRoute();
    if (_slotEl && typeof focusIdx === 'number' && focusIdx >= 0) {
      var row = _slotEl.querySelector('#mp-route-stops .mp-stop[data-wp-idx="' + focusIdx + '"]');
      var handle = row ? row.querySelector('.mp-stop-bar--handle') : null;
      if (handle && typeof handle.focus === 'function') handle.focus();
    }
    return true;
  }

  /**
   * Move a routing stop. Both arguments are ARRAY indices: the waypoint at
   * `fromIdx` lands in the slot `toIdx` names, and everything between shifts.
   * The terminals (origin / destination) are defined by position, so a move is
   * refused when either end is one. ONE commit path for every caller — the drag
   * and the keyboard both land here.
   */
  function _reorderStop(fromIdx, toIdx) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    var wps = _panelState.waypoints;
    if (!Array.isArray(wps) || wps.length < 3) return false;
    var slots = _routingSlots(wps);
    var order = slots.slice();
    var from = order.indexOf(fromIdx);
    var to = order.indexOf(toIdx);
    // index 0 is the origin, the last slot the destination.
    if (from <= 0 || to <= 0) return false;
    if (from >= order.length - 1 || to >= order.length - 1) return false;
    if (from === to) return false;
    var moved = order.splice(from, 1)[0];
    order.splice(to, 0, moved);
    var pos = order.indexOf(fromIdx);
    var movedWp = wps[fromIdx];
    var ok = _applyStopOrder(order, slots[pos]);
    if (ok) {
      _announceStopMove((movedWp && movedWp.name) || ('Waypoint ' + (slots[pos] + 1)), pos + 1, order.length);
    }
    return ok;
  }

  /** Document listeners for an in-flight drag (removed on drop AND on unmount,
   *  so a drag that outlives the panel cannot leave handlers behind). */
  function _stopDragHandlers() {
    return {
      move: function (e) {
        if (!_stopDragEl) return;
        var list = _stopDragEl.parentNode;
        if (!list) return;
        var rows = list.querySelectorAll('.mp-stop');
        var target = null;
        for (var i = 0; i < rows.length; i++) {
          if (rows[i] === _stopDragEl) continue;
          var b = rows[i].getBoundingClientRect ? rows[i].getBoundingClientRect() : null;
          if (!b) continue;
          if (e.clientY < b.top + b.height / 2) { target = rows[i]; break; }
        }
        if (target) {
          // Above the origin: the best reachable slot is right AFTER it — the
          // origin is the route's first stop and never moves.
          if (target.classList && target.classList.contains('is-origin')) {
            if (_stopDragEl.previousSibling !== target) {
              list.insertBefore(_stopDragEl, target.nextSibling);
              _stopDragMoved = true;
            }
          } else if (_stopDragEl.nextSibling !== target) {
            list.insertBefore(_stopDragEl, target);
            _stopDragMoved = true;
          }
          return;
        }
        // Past the last row's midpoint: the row belongs immediately before the
        // destination (which is always the last routing row).
        var last = rows.length ? rows[rows.length - 1] : null;
        if (last && last !== _stopDragEl && last.classList && last.classList.contains('is-dest')
          && _stopDragEl.nextSibling !== last) {
          list.insertBefore(_stopDragEl, last);
          _stopDragMoved = true;
        }
      },
      up: function () {
        var el = _stopDragEl;
        var moved = _stopDragMoved;
        _stopStopDrag();
        if (!el || !moved) return;
        var list = el.parentNode;
        if (!list) return;
        var rows = list.querySelectorAll('.mp-stop');
        var order = [];
        for (var i = 0; i < rows.length; i++) order.push(parseInt(rows[i].getAttribute('data-wp-idx'), 10));
        var movedOldIdx = parseInt(el.getAttribute('data-wp-idx'), 10);
        var slots = _routingSlots(_panelState.waypoints);
        var pos = order.indexOf(movedOldIdx);
        if (pos < 0) return;
        var wp = _panelState.waypoints[movedOldIdx];
        if (_applyStopOrder(order, slots[pos])) {
          _announceStopMove((wp && wp.name) || ('Waypoint ' + (slots[pos] + 1)), pos + 1, order.length);
        }
      }
    };
  }

  function _startStopDrag(e, row) {
    if (!row || _stopDragEl) return;
    if (e.button != null && e.button !== 0) return;   // primary button / single touch
    _stopDragEl = row;
    _stopDragMoved = false;
    if (row.classList) row.classList.add('mp-stop--dragging');
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    _stopDragDoc = _stopDragHandlers();
    document.addEventListener('pointermove', _stopDragDoc.move);
    document.addEventListener('pointerup', _stopDragDoc.up);
    document.addEventListener('pointercancel', _stopDragDoc.up);
    if (e.preventDefault) e.preventDefault();   // no text selection / native drag
  }

  function _stopStopDrag() {
    if (_stopDragEl && _stopDragEl.classList) _stopDragEl.classList.remove('mp-stop--dragging');
    _stopDragEl = null;
    _stopDragMoved = false;
    if (_stopDragDoc && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('pointermove', _stopDragDoc.move);
      document.removeEventListener('pointerup', _stopDragDoc.up);
      document.removeEventListener('pointercancel', _stopDragDoc.up);
    }
    _stopDragDoc = null;
  }

  /** ↑ / ↓ on a focused handle moves that stop one position (the accessible
   *  path for the same reorder a drag performs). */
  function _onStopHandleKeydown(e, row) {
    var delta = e.key === 'ArrowUp' ? -1 : (e.key === 'ArrowDown' ? 1 : 0);
    if (!delta) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    var idx = parseInt(row.getAttribute('data-wp-idx'), 10);
    var slots = _routingSlots(_panelState.waypoints);
    var pos = slots.indexOf(idx);
    if (pos <= 0 || pos >= slots.length - 1) return;
    var target = slots[pos + delta];
    if (typeof target !== 'number') return;
    _reorderStop(idx, target);
  }

  function _renderWaypointList() {
    if (_readOnlyMode) return;
    // Clean up any orphaned popovers lingering in document.body from previous renders
    var orphans = document.querySelectorAll('.mp-wp-ctx-popover');
    for (var o = 0; o < orphans.length; o++) {
      if (orphans[o].parentNode === document.body) orphans[o].remove();
    }
    var routeStopsEl = _slotEl ? _slotEl.querySelector('#mp-route-stops') : null;
    var poiListEl = _slotEl ? _slotEl.querySelector('#mp-poi-list') : null;
    if (!routeStopsEl && !poiListEl) return;
    var wps = _panelState.waypoints;
    // Split into routing waypoints and POIs
    var routingWps = [];
    var poiWps = [];
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i], i, wps.length)) {
        routingWps.push({ wp: wps[i], idx: i });
      } else {
        poiWps.push({ wp: wps[i], idx: i });
      }
    }
    // Update section counts
    var routeCountEl = _slotEl ? _slotEl.querySelector('#mp-route-stops-count') : null;
    var poiCountEl = _slotEl ? _slotEl.querySelector('#mp-pois-count') : null;
    if (routeCountEl) routeCountEl.textContent = String(routingWps.length);
    if (poiCountEl) poiCountEl.textContent = String(poiWps.length);
    // The reorder hint follows the handles: at least one INTERMEDIATE stop.
    var reorderHintEl = _slotEl ? _slotEl.querySelector('#mp-route-stops-hint') : null;
    if (reorderHintEl) reorderHintEl.hidden = routingWps.length < 3;
    // Render route stops
    var routeH = '';
    if (!routingWps.length && !wps.length) {
      routeH = '<div class="mp-empty"><div class="mp-empty-ico">📍</div>'
        + '<div class="mp-empty-title" data-i18n="panel.map.noWaypoints">No waypoints yet</div>'
        + '<div class="mp-empty-desc" data-i18n="panel.map.noWaypointsDesc">Click the map or use search to add waypoints to your route.</div>'
        + '</div>';
    } else {
      for (var r = 0; r < routingWps.length; r++) {
        var rItem = routingWps[r];
        var rWp = rItem.wp;
        var rIdx = rItem.idx;
        var isFirst = rIdx === 0;
        var isLast = rIdx === wps.length - 1 && wps.length >= 2;
        var stopCls = isFirst ? 'is-origin' : (isLast ? 'is-dest' : 'is-mid');
        var stopIcon = isFirst ? '⛳' : (isLast ? '🏁' : '📍');
        // NO terminal role chip (user request — it was removed from the row).
        // The bubble already says which end is which, by position: green ⛳ for
        // the origin, amber 🏁 for the destination, 📍 for the middle stops —
        // the same colours the map markers use. The chip duplicated that, and it
        // cost the name column 32-87px of the sidebar's ~299px content width
        // (the destination's own name clipped at full chip width). The MAP
        // MARKERS keep their long role labels.
        var segDist = '';
        if (rIdx > 0) {
          var prevWp = wps[rIdx - 1];
          var d = _haversineKm(prevWp.lat, prevWp.lon, rWp.lat, rWp.lon);
          var totalD = 0;
          for (var td = 1; td <= rIdx; td++) {
            if (td < wps.length) totalD += _haversineKm(wps[td - 1].lat, wps[td - 1].lon, wps[td].lat, wps[td].lon);
          }
          segDist = '<div class="mp-stop-meta"><span class="mp-stop-leg">→ ' + _fmtUnitDist(d) + '</span>'
            + (isLast ? '<span class="mp-stop-total">' + _fmtUnitDist(totalD) + ' total</span>' : '')
            + '</div>';
        }
        // The colour bar is the DRAG HANDLE for intermediate stops — the bar a
        // user already reads as the row's grip. The terminals keep a plain bar:
        // origin / destination are position-defined, so they cannot move.
        var barHtml = (isFirst || isLast)
          ? '<div class="mp-stop-bar"></div>'
          : '<button type="button" class="mp-stop-bar mp-stop-bar--handle" data-stop-handle="' + rIdx + '"'
            + ' aria-label="' + _escM(_t('panel.map.reorderStop', 'Reorder {name} — drag, or press ↑ / ↓').replace('{name}', rWp.name || ('Waypoint ' + (rIdx + 1)))) + '"'
            + ' title="' + _escM(_t('panel.map.reorderStopHint', 'Drag to reorder, or press ↑ / ↓')) + '"></button>';
        routeH += '<div class="mp-stop ' + stopCls + '" data-wp-idx="' + rIdx + '" data-wp-lat="' + rWp.lat + '" data-wp-lon="' + rWp.lon + '" role="button" tabindex="0" title="' + rWp.lat.toFixed(5) + ', ' + rWp.lon.toFixed(5) + ' — Click to center · Double-click name to edit">'
          + barHtml
          + '<div class="mp-stop-icon">' + stopIcon + '</div>'
          + '<div class="mp-stop-body">'
          + '<div class="mp-stop-name" data-wp-idx="' + rIdx + '" title="Double-click to rename">' + _escM(rWp.name || 'Waypoint') + '</div>'
          + segDist
          + '</div>'
          + '<div class="mp-stop-actions">'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn mp-weather-btn" title="' + _escM(_t('panel.map.weatherForecast', 'Weather forecast')) + '" aria-label="' + _escM(_t('panel.map.weatherForecast', 'Weather forecast')) + '" data-weather-lat="' + rWp.lat + '" data-weather-lon="' + rWp.lon + '">' + ICO_WEATHER + '</button>'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn mp-edit-btn" title="' + _escM(_t('common.edit', 'Edit')) + '" aria-label="' + _escM(_t('common.edit', 'Edit')) + '" data-wp-idx="' + rIdx + '">' + ICO_EDIT + '</button>'
          + (isFirst ? '' : '<button type="button" class="panel-icon-btn-sm mp-icon-btn danger mp-delete-btn" title="' + _escM(_t('common.delete', 'Delete')) + '" aria-label="' + _escM(_t('common.delete', 'Delete')) + '" data-wp-idx="' + rIdx + '">' + ICO_TRASH + '</button>')
          + '</div>'
          + '</div>';
      }
    }
    if (routeStopsEl) {
      routeStopsEl.innerHTML = routeH;
      _applyI18n(routeStopsEl);
    }
    // Render POIs
    var poiH = '';
    if (!poiWps.length && !wps.length) {
      poiH = '<div class="mp-empty"><div class="mp-empty-ico">🏕️</div>'
        + '<div class="mp-empty-title" data-i18n="panel.map.noPois">No points of interest yet</div>'
        + '<div class="mp-empty-desc" data-i18n="panel.map.noPoisDesc">Tag waypoints as POIs using the ⋮ menu.</div>'
        + '</div>';
    } else {
      for (var p = 0; p < poiWps.length; p++) {
        var pItem = poiWps[p];
        var pWp = pItem.wp;
        var pIdx = pItem.idx;
        var ptInfo = _pointTypeInfo(pWp);
        poiH += '<div class="mp-poi" data-wp-idx="' + pIdx + '" data-wp-lat="' + pWp.lat + '" data-wp-lon="' + pWp.lon + '" role="button" tabindex="0" title="' + pWp.lat.toFixed(5) + ', ' + pWp.lon.toFixed(5) + '">'
          + '<div class="mp-poi-icon">' + (ptInfo ? ptInfo.icon : '📍') + '</div>'
          + '<div class="mp-poi-name" data-wp-idx="' + pIdx + '">' + _escM(pWp.name || 'Waypoint') + '</div>'
          + '<span class="mp-poi-label">' + _escM(ptInfo ? ptInfo.label : 'poi') + '</span>'
          + '<button type="button" class="mp-poi-forecast" title="' + _escM(_t('panel.map.weatherForecast', 'Weather forecast')) + '" aria-label="' + _escM(_t('panel.map.weatherForecast', 'Weather forecast')) + '" data-weather-lat="' + pWp.lat + '" data-weather-lon="' + pWp.lon + '">' + ICO_WEATHER + '</button>'
          + '<div class="mp-poi-actions">'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn mp-edit-btn" title="' + _escM(_t('common.edit', 'Edit')) + '" aria-label="' + _escM(_t('common.edit', 'Edit')) + '" data-wp-idx="' + pIdx + '">' + ICO_EDIT + '</button>'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn danger mp-delete-btn" title="' + _escM(_t('common.delete', 'Delete')) + '" aria-label="' + _escM(_t('common.delete', 'Delete')) + '" data-wp-idx="' + pIdx + '">' + ICO_TRASH + '</button>'
          + '</div>'
          + '</div>';
      }
    }
    if (poiListEl) {
      poiListEl.innerHTML = poiH;
      _applyI18n(poiListEl);
    }
    // Reorder handles — the row's colour bar, present on INTERMEDIATE stops
    // only (origin / destination are position-defined). Pointer drag for mouse
    // and touch, ↑ / ↓ for the keyboard; both funnel into _reorderStop.
    var stopHandles = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-stop-bar--handle') : [];
    for (var sh = 0; sh < stopHandles.length; sh++) {
      (function (handle) {
        var row = handle.closest ? handle.closest('.mp-stop') : null;
        if (!row) return;
        handle.addEventListener('pointerdown', function (e) { _startStopDrag(e, row); });
        handle.addEventListener('keydown', function (e) { _onStopHandleKeydown(e, row); });
        // The bar sits INSIDE the row, whose click centers the map: a grab (or a
        // Space/Enter press on the handle) must not also fly the map there.
        handle.addEventListener('click', function (e) { if (e.stopPropagation) e.stopPropagation(); });
      })(stopHandles[sh]);
    }
    // Click on route stop → center map
    var stopItems = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-stop') : [];
    for (var si = 0; si < stopItems.length; si++) {
      stopItems[si].addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('.mp-stop-actions')) return;
        var lat = parseFloat(this.getAttribute('data-wp-lat'));
        var lon = parseFloat(this.getAttribute('data-wp-lon'));
        if (isNaN(lat) || isNaN(lon)) return;
        if (window.mapLeaflet && window.mapLeaflet.mapInstance
          && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
          window.mapLeaflet.mapInstance.flyTo([lat, lon], 15, { duration: 0.6 });
        }
        _openWaypointMarkerTooltip(this.getAttribute('data-wp-idx'));
      });
    }
    // Click on POI → center map
    var poiItems = poiListEl ? poiListEl.querySelectorAll('.mp-poi') : [];
    for (var pi = 0; pi < poiItems.length; pi++) {
      poiItems[pi].addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('.mp-poi-actions')) return;
        if (e.target && e.target.closest && e.target.closest('.mp-poi-forecast')) return;
        var lat = parseFloat(this.getAttribute('data-wp-lat'));
        var lon = parseFloat(this.getAttribute('data-wp-lon'));
        if (isNaN(lat) || isNaN(lon)) return;
        if (window.mapLeaflet && window.mapLeaflet.mapInstance
          && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
          window.mapLeaflet.mapInstance.flyTo([lat, lon], 15, { duration: 0.6 });
        }
        _openWaypointMarkerTooltip(this.getAttribute('data-wp-idx'));
      });
    }
    // Double-click on stop/POI name → inline rename
    var stopNames = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-stop-name') : [];
    for (var sn = 0; sn < stopNames.length; sn++) {
      stopNames[sn].addEventListener('dblclick', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        var wp = _panelState.waypoints[idx];
        var originalName = wp.name || '';
        var nameEl = this;
        var input = document.createElement('input');
        input.type = 'text';
        input.className = 'mp-wp-name-input';
        input.value = originalName || ('Waypoint ' + (idx + 1));
        nameEl.textContent = '';
        nameEl.appendChild(input);
        input.focus();
        input.select();
        function _save() {
          var newName = input.value.trim();
          if (newName && newName !== originalName) {
            _panelState.waypoints[idx].name = newName;
            _renderWaypointList();
          } else {
            nameEl.innerHTML = '';
            // textContent, NOT _escM — the name is being written as TEXT, so
            // pre-escaping it would render "&amp;" literally on cancel.
            nameEl.textContent = (originalName || ('Waypoint ' + (idx + 1)));
          }
        }
        function _cancel() {
          nameEl.innerHTML = '';
          nameEl.textContent = (originalName || ('Waypoint ' + (idx + 1)));
        }
        input.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') { ev.preventDefault(); _save(); }
          if (ev.key === 'Escape') { ev.preventDefault(); _cancel(); }
        });
        input.addEventListener('blur', function () { _save(); });
      });
    }
    var poiNames = poiListEl ? poiListEl.querySelectorAll('.mp-poi-name') : [];
    for (var pn = 0; pn < poiNames.length; pn++) {
      poiNames[pn].addEventListener('dblclick', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        var wp = _panelState.waypoints[idx];
        var originalName = wp.name || '';
        var nameEl = this;
        var input = document.createElement('input');
        input.type = 'text';
        input.className = 'mp-wp-name-input';
        input.value = originalName || ('Waypoint ' + (idx + 1));
        nameEl.textContent = '';
        nameEl.appendChild(input);
        input.focus();
        input.select();
        function _save() {
          var newName = input.value.trim();
          if (newName && newName !== originalName) {
            _panelState.waypoints[idx].name = newName;
            _renderWaypointList();
          } else {
            nameEl.innerHTML = '';
            // textContent, NOT _escM — the name is being written as TEXT, so
            // pre-escaping it would render "&amp;" literally on cancel.
            nameEl.textContent = (originalName || ('Waypoint ' + (idx + 1)));
          }
        }
        function _cancel() {
          nameEl.innerHTML = '';
          nameEl.textContent = (originalName || ('Waypoint ' + (idx + 1)));
        }
        input.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') { ev.preventDefault(); _save(); }
          if (ev.key === 'Escape') { ev.preventDefault(); _cancel(); }
        });
        input.addEventListener('blur', function () { _save(); });
      });
    }
    // Weather buttons
    var weatherBtns = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-weather-btn') : [];
    for (var wb = 0; wb < weatherBtns.length; wb++) {
      weatherBtns[wb].addEventListener('click', function (e) {
        e.stopPropagation();
        var lat = parseFloat(this.getAttribute('data-weather-lat'));
        var lon = parseFloat(this.getAttribute('data-weather-lon'));
        _openWeather(lat, lon);
      });
    }
    var poiWeatherBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi-forecast') : [];
    for (var pwb = 0; pwb < poiWeatherBtns.length; pwb++) {
      poiWeatherBtns[pwb].addEventListener('click', function (e) {
        e.stopPropagation();
        var lat = parseFloat(this.getAttribute('data-weather-lat'));
        var lon = parseFloat(this.getAttribute('data-weather-lon'));
        _openWeather(lat, lon);
      });
    }
    // Edit buttons
    var editBtns = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-edit-btn') : [];
    for (var eb = 0; eb < editBtns.length; eb++) {
      editBtns[eb].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        _selectWaypointInSidebar(idx);
        var wrap = (_slotEl || document).querySelector('.mp-stop[data-wp-idx="' + idx + '"] .mp-wp-ctx-wrap');
        // For route stops, we don't have a context menu in the same way; just select
      });
    }
    var poiEditBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi-actions .mp-edit-btn') : [];
    for (var peb = 0; peb < poiEditBtns.length; peb++) {
      poiEditBtns[peb].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        _selectWaypointInSidebar(idx);
      });
    }
    // Delete buttons
    var deleteBtns = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-delete-btn') : [];
    for (var db = 0; db < deleteBtns.length; db++) {
      deleteBtns[db].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        _panelState.waypoints.splice(idx, 1);
        _renderWaypointList();
        _updateStats();
        _toast(_t('panel.map.waypointRemoved', 'Waypoint removed'), 'info');
      });
    }
    var poiDeleteBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi-actions .mp-delete-btn') : [];
    for (var pdb = 0; pdb < poiDeleteBtns.length; pdb++) {
      poiDeleteBtns[pdb].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        _panelState.waypoints.splice(idx, 1);
        _renderWaypointList();
        _updateStats();
        _toast(_t('panel.map.waypointRemoved', 'Waypoint removed'), 'info');
      });
    }
    // Sync waypoint markers on the Leaflet map
    _renderWaypointMarkers();
  }

  // ── PR-TF.27: in-app waypoint point forecast (Open-Meteo) ─────────
  // Replaces the old external weathermap tab. The overlay module owns the
  // DOM; MapPanel supplies the translated labels through the flat-key dict.
  // ── Render numbered waypoint markers on the Leaflet map ──
  function _renderWaypointMarkers() {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    // Remove previous marker group
    if (mi._mpWpGroup) { try { mi.removeLayer(mi._mpWpGroup); } catch (_) {} }
    var wps = _panelState.waypoints;
    if (!wps.length) { mi._mpWpGroup = null; return; }
    var group = L.layerGroup();
    var COLORS = { origin: 'var(--success, #10b981)', dest: 'var(--mp-dest, #e67e22)', waypt: 'var(--accent-blue, #3b82f6)' };
    // Every route waypoint renders a marker (the Types map filter was
    // removed); markers keep the waypoint's ORIGINAL list index via _mpWpIdx
    // so right-click delete/edit still hits the right waypoint.
    var visible = wps;
    for (var w = 0; w < visible.length; w++) {
      var wp = visible[w];
      // POI visibility: the loop still walks the WHOLE list, so a skipped POI
      // costs its marker and nothing else — the position stays the original
      // one the right-click delete/edit bridge depends on (never re-indexed).
      if (!_poisVisible && !_isRoutingWaypoint(wp, w, visible.length)) continue;
      // visible == all waypoints (Types filter removed), so index == position
      var wpOrigIdx = w;
      var color = COLORS[wp.type] || COLORS.waypt;
      var markerNum = w + 1;
      // Last waypoint is the destination if there are ≥2
      if (w === visible.length - 1 && visible.length >= 2 && wp.type !== 'origin' && wp.type !== 'dest') {
        color = COLORS.dest;
      }
      // Point-type icon marker (landmark, water, camp…) when the waypoint has
      // a type set; otherwise fall back to the numbered badge. Tooltip shows
      // the order number + the type label when set.
      var ptInfo = _pointTypeInfo(wp);
      // The FIRST and LAST waypoints carry their role emojis (⛳ start, 🏁
      // destination) like the sidebar rows do — the role wins over the
      // point-type icon so the route's ends stay instantly recognizable
      // (user request). Middle waypoints keep their type icon / number.
      // Resolved BEFORE the label: the old order read isFirstWp/isLastWp
      // before their own `var` assignments, so the no-name fallback always
      // said "Waypoint N".
      var isFirstWp = w === 0;
      var isLastWp = w === visible.length - 1 && visible.length >= 2;
      var roleLabel = isFirstWp
        ? _t('panel.map.startWaypoint', 'Start')
        : (isLastWp ? _t('panel.map.destinationWaypoint', 'Destination')
          : (_t('panel.map.waypointLabel', 'Waypoint') + ' ' + markerNum));
      var roleIcon = isFirstWp ? '⛳' : (isLastWp ? '🏁' : null);
      var markerIcon = roleIcon || (ptInfo ? ptInfo.icon : null);
      var wpLabel = wp.name || roleLabel;
      // Captioned label body from the SHARED builder (mapLeaflet.js) — the
      // Saved Routes preview renders the same label from the same definition,
      // so the two surfaces can never drift (and escaping lives in one place).
      var markerTip = window.mapLeaflet.waypointTooltipHtml({
        name: wpLabel,
        type: ptInfo ? ptInfo.label : roleLabel,
        lat: wp.lat,
        lon: wp.lon,
        // Leg distance from the PREVIOUS waypoint — the same number the sidebar
        // row shows (→ X km). The start has no leg, so the line is omitted.
        distanceKm: w > 0 ? _haversineKm(visible[w - 1].lat, visible[w - 1].lon, wp.lat, wp.lon) : null,
        elev: typeof wp.elev === 'number' ? wp.elev : null,
        prevElev: (w > 0 && typeof visible[w - 1].elev === 'number') ? visible[w - 1].elev : null
      });
      // Label is tap/hover-only (user request): a pinned chip sat over the map
      // next to every marker.
      var marker = window.mapLeaflet.makeWaypointMarker(L, wp.lat, wp.lon, markerNum, color, markerIcon, markerTip, { permanent: false, direction: 'top', offset: [0, -10] });
      marker._mpWpIdx = wpOrigIdx;  // ORIGINAL waypoints index for right-click delete (visible array is filtered)
      // Click on an EXISTING waypoint marker → highlight that waypoint in the
      // sidebar list so it can be edited (rename/type), instead of letting the
      // click bubble to the map and placing a NEW draft waypoint on top of the
      // same spot (user request). stopPropagation keeps the map's click handler
      // (setPendingWaypoint) from firing.
      marker.on('click', function (e) {
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        if (_readOnlyMode || _panelState.view === 'condensed') return;
        var clickIdx = this._mpWpIdx;
        _selectWaypointInSidebar(clickIdx);
        // Also open the waypoint's context menu (Set type is the FIRST item)
        // so editing the waypoint type is one click away from the map
        // (user request: clicking an existing waypoint offers type editing).
        var _wrap = (_slotEl || document).querySelector('.mp-wp-ctx-wrap[data-wp-idx="' + clickIdx + '"]');
        if (_wrap) {
          var _pop = _wrap.querySelector('.mp-wp-ctx-popover');
          var _btn = _wrap.querySelector('.mp-wp-ctx-btn');
          if (_pop && _btn) _wpTogglePopover(_wrap, _pop, _btn, true);
        }
      });
      // Right-click on waypoint marker → show context popover with delete option
      marker.on('contextmenu', function (e) {
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview — no delete menu
        var w = this._mpWpIdx;  // use marker-stored index, not loop var (closure bug)
        var wp = _panelState.waypoints[w];
        if (!wp) return;
        var popover = document.getElementById('map-ctx-popover');
        if (!popover || !mi) return;
        // Right-clicking an EXISTING waypoint is editing it — the "Add as
        // Waypoint" item makes no sense here (you're already on one), so hide
        // it for this popover. The bare-map right-click handler re-shows it.
        var addBtn = popover.querySelector('[data-ctx-action="add-waypoint"]');
        if (addBtn) addBtn.style.display = 'none';
        // Show the "Edit type" item (first in the menu, above Copy
        // Coordinates) — right-clicking an EXISTING waypoint is editing it.
        // Hidden by the bare-map right-click handler; user request.
        var editTypeBtn = popover.querySelector('[data-ctx-action="edit-waypoint-type"]');
        if (editTypeBtn) editTypeBtn.style.display = '';
        // Show delete button
        var delBtn = popover.querySelector('[data-ctx-action="delete-waypoint"]');
        if (delBtn) delBtn.style.display = '';
        // Show "Clear waypoint type" only when the waypoint actually has one;
        // otherwise keep it hidden (it shares the _mpCtxWpIdx delete bridge).
        var clearTypeBtn = popover.querySelector('[data-ctx-action="clear-waypoint-type"]');
        if (clearTypeBtn) clearTypeBtn.style.display = (wp.pointType || wp.customPointType) ? '' : 'none';
        // Set bridge so the click handler knows which waypoint to delete
        window._mpCtxWpIdx = w;
        // Update coords display with waypoint name
        var coordEl = document.getElementById('map-ctx-coords');
        if (coordEl) coordEl.textContent = wp.name || ('Waypoint ' + (w + 1));
        // Position + show popover
        var pt = mi.latLngToContainerPoint(e.latlng);
        popover.style.left = pt.x + 'px';
        popover.style.top = pt.y + 'px';
        popover.classList.remove('hidden');
      });
      group.addLayer(marker);
    }
    group.addTo(mi);
    mi._mpWpGroup = group;
    // Apply marker colors via CSS custom properties (after they're in DOM)
    window.mapLeaflet.applyMarkerColors(group);
  }

  // Open a waypoint's map tooltip by sidebar list index (user request: tapping
  // a row centers the map AND reveals the label). The markers are rebuilt on
  // every render, so the group is scanned by its stored _mpWpIdx rather than
  // cached per index. Only one label is left open — Leaflet keeps
  // non-permanent tooltips on the map until something explicitly closes them.
  function _openWaypointMarkerTooltip(idx) {
    var wanted = parseInt(idx, 10);
    if (isNaN(wanted)) return;
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || !mi._mpWpGroup || typeof mi._mpWpGroup.eachLayer !== 'function') return;
    mi._mpWpGroup.eachLayer(function (layer) {
      if (!layer || layer._mpWpIdx == null) return;
      if (String(layer._mpWpIdx) === String(wanted)) {
        if (typeof layer.openTooltip === 'function') {
          try { layer.openTooltip(); } catch (_) { /* label is best-effort */ }
        }
      } else if (typeof layer.closeTooltip === 'function') {
        try { layer.closeTooltip(); } catch (_) { /* nothing to close */ }
      }
    });
  }

  // Highlight a waypoint in the sidebar list when its marker is clicked on
  // the map (user request): select the row so the user can edit it
  // (rename / set type), and scroll it into view if the list is long.
  function _selectWaypointInSidebar(idx) {
    if (typeof idx !== 'number' || idx < 0) return;
    var routeStopsEl = _slotEl ? _slotEl.querySelector('#mp-route-stops') : null;
    var poiListEl = _slotEl ? _slotEl.querySelector('#mp-poi-list') : null;
    var items = [];
    if (routeStopsEl) items = items.concat(Array.prototype.slice.call(routeStopsEl.querySelectorAll('.mp-stop')));
    if (poiListEl) items = items.concat(Array.prototype.slice.call(poiListEl.querySelectorAll('.mp-poi')));
    for (var s = 0; s < items.length; s++) {
      var rowIdx = parseInt(items[s].getAttribute('data-wp-idx'), 10);
      var isSel = !isNaN(rowIdx) && rowIdx === idx;
      items[s].classList.toggle('selected', isSel);
      if (isSel && typeof items[s].scrollIntoView === 'function') {
        try { items[s].scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
      }
    }
    // Focus the route stop or POI so keyboard editing is a keystroke away
    var selected = (_slotEl || document).querySelector('.mp-stop.selected, .mp-poi.selected');
    if (selected && typeof selected.focus === 'function') {
      try { selected.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  // ── Call i18n resolution on a container ──
  // The global walker handles [data-i18n] → textContent. We also resolve
  // data-i18n-aria-label → aria-label and data-i18n-placeholder → placeholder
  // manually since the walker doesn't support those patterns.
  function _applyI18n(container) {
    if (!container) return;
    // Delegate to the standard global walker for [data-i18n] textContent
    if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
      try { window.globalReapplyI18n(container); } catch (_) {}
    }
    // Manually resolve data-i18n-aria-label and data-i18n-placeholder
    var ariaEls = container.querySelectorAll ? container.querySelectorAll('[data-i18n-aria-label]') : [];
    for (var ai = 0; ai < ariaEls.length; ai++) {
      var key = ariaEls[ai].getAttribute('data-i18n-aria-label');
      if (key) ariaEls[ai].setAttribute('aria-label', _t(key, ariaEls[ai].getAttribute('aria-label') || key));
    }
    var phEls = container.querySelectorAll ? container.querySelectorAll('[data-i18n-placeholder]') : [];
    for (var pi = 0; pi < phEls.length; pi++) {
      var phKey = phEls[pi].getAttribute('data-i18n-placeholder');
      if (phKey) phEls[pi].setAttribute('placeholder', _t(phKey, phEls[pi].getAttribute('placeholder') || phKey));
    }
  }

  // ── Check if any waypoint has real elevation data ──
  function _hasElevationData() {
    var wps = _panelState.waypoints;
    // Need ≥2 waypoints with real elevation to draw a meaningful profile
    var count = 0;
    for (var i = 0; i < wps.length; i++) {
      if (wps[i] && typeof wps[i].elev === 'number') count++;
    }
    return count >= 2;
  }

  // ── Real stats from waypoint elevation (user request) ──
  // Builds a PaceEngine-compatible elevation point list from the waypoints'
  // own .elev values (auto-fetch / import / ORS geometry). Used to compute a
  // real ascent and a gradient-adjusted walking duration for a fresh draw —
  // instead of the flat x25 m/km estimate.
  function _waypointElevPts(wps) {
    var pts = [];
    for (var i = 0; i < wps.length; i++) {
      var e = wps[i] && wps[i].elev;
      if (typeof e === 'number' && isFinite(e)) pts.push({ elev: e });
    }
    return pts;
  }

  // ── Haversine distance (km) ──
  function _haversineKm(lat1, lon1, lat2, lon2) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
        return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
      }
    } catch (_) {}
    // Last-resort inline fallback.
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ── Geocode via Nominatim and fly the map to the result ──
  function _geocodeAndFly(query, inputEl) {
    var icoEl = _slotEl ? _slotEl.querySelector('.mp-search-wrap .search-ico') : null;
    var _stopSpinner = function () { if (icoEl) icoEl.classList.remove('loading'); };
    if (icoEl) icoEl.classList.add('loading');

    // Fast path: parse coordinate input like "40.4168, -3.7038" without hitting Nominatim
    var coordMatch = query.match(/^\s*(-?\d+\.?\d*)\s*[ ,;]+\s*(-?\d+\.?\d*)\s*$/);
    if (coordMatch) {
      var cLat = parseFloat(coordMatch[1]);
      var cLon = parseFloat(coordMatch[2]);
      if (!isNaN(cLat) && !isNaN(cLon) && cLat >= -90 && cLat <= 90 && cLon >= -180 && cLon <= 180) {
        var cName = cLat.toFixed(4) + ', ' + cLon.toFixed(4);
        _geocodedName = cName;
        if (window.mapLeaflet && window.mapLeaflet.mapInstance
          && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
          window.mapLeaflet.mapInstance.flyTo([cLat, cLon], 13, { duration: 1.5 });
        }
        _setHeaderSub(cName);
        if (inputEl) { inputEl.value = ''; inputEl.blur(); }
        _stopSpinner();
        _toast(cName, 'success');
        return;
      } else {
        // Coord format matched but values out of range — don't hit Nominatim
        _stopSpinner();
        _toast(_t('panel.map.badCoords', 'Invalid coordinates (lat ±90, lon ±180)'), 'warn');
        if (inputEl) { inputEl.value = ''; inputEl.blur(); }
        return;
      }
    }

    // Nominatim path
    _toast(_t('panel.map.searching', 'Searching…'), 'info');
    var url = 'https://nominatim.openstreetmap.org/search?q='
      + encodeURIComponent(query) + '&format=json&limit=1';
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.setRequestHeader('User-Agent', 'UL-Trip-Planner/1.0');
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.timeout = 8000;
      xhr.onload = function () {
        _stopSpinner();
        if (xhr.status !== 200) {
          _toast(_t('panel.map.searchError', 'Location not found'), 'warn');
          return;
        }
        try {
          var results = JSON.parse(xhr.responseText);
          if (!results || !results.length) {
            _toast(_t('panel.map.noResults', 'No results for that location'), 'warn');
            return;
          }
          var r = results[0];
          var lat = parseFloat(r.lat);
          var lon = parseFloat(r.lon);
          if (isNaN(lat) || isNaN(lon)) {
            _toast(_t('panel.map.searchError', 'Location not found'), 'warn');
            return;
          }
          var name = r.display_name.split(',')[0];
          _geocodedName = name;  // persist across re-renders
          // Fly the Leaflet map to the result
          if (window.mapLeaflet && window.mapLeaflet.mapInstance
            && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
            window.mapLeaflet.mapInstance.flyTo([lat, lon], 13, { duration: 1.5 });
          }
          // Update the header subtitle
          _setHeaderSub(name);
          // Clear the input
          if (inputEl) { inputEl.value = ''; inputEl.blur(); }
          _toast(name, 'success');
        } catch (_) {
          _toast(_t('panel.map.searchError', 'Search failed'), 'warn');
        }
      };
      xhr.onerror = function () {
        _stopSpinner();
        _toast(_t('panel.map.searchFailed', 'Search failed — check connection'), 'warn');
      };
      xhr.ontimeout = function () {
        _stopSpinner();
        _toast(_t('panel.map.searchTimeout', 'Search timed out'), 'warn');
      };
      xhr.send();
    } catch (_) {
      _stopSpinner();
      _toast(_t('panel.map.searchError', 'Search unavailable'), 'warn');
    }
  }

  // ── Toast helper ──
  function _toast(msg, type) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type || 'info');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     MOUNT / RERENDER / UNMOUNT
     ═══════════════════════════════════════════════════════════════ */

  function mount(slotEl, props) {
    if (!slotEl) return;
    _slotEl = slotEl;
    // Reset the map boot guard + pending init timer on every mount so a fresh
    // drill-in (Saved Routes → Edit) re-boots the map into its NEW DOM. Without
    // this, _mapInitialized stays true from the previous map session and
    // _initInlineMap early-returns, leaving the freshly rendered
    // #map-inline-container empty → blank map.
    _mapInitialized = false;
    clearTimeout(_initTimer);
    _initTimer = null;
    if (!_mounted) {
      _panelState.view = 'condensed';
      _mounted = true;
      // Restore persisted tile layer preference
      try {
        var savedTile = window.localStorage && window.localStorage.getItem('mp_activeTile');
        if (savedTile && TILE_LABELS[savedTile]) { _panelState.activeTileId = savedTile; }
      } catch (_) {}
    }
    // Load a saved route's waypoints + transport mode when opened from
    // SavedRoutesPanel (props.waypoints / props.transportMode). Replaces
    // any existing waypoints so the route is editable in the map panel.
    // Drill-in from SavedRoutesPanel "New Route": clear any stale module-level
    // drawing state (waypoints persist across mounts!) so the map starts blank
    // and the user places waypoints fresh. The CTA relabels to "Save Route".
    var wasReadOnlyMode = _readOnlyMode;
    _newRouteMode = (props && props.newRoute === true);
    _readOnlyMode = !!(props && props.readOnly === true) && !_newRouteMode;
    if (wasReadOnlyMode && !_readOnlyMode && !_newRouteMode
        && !(props && Array.isArray(props.waypoints))) {
      // A normal map mount after the Favourite viewer starts clean instead of
      // inheriting its temporary reference markers.
      _panelState.waypoints = [];
      _routeFeature = null;
      _routeElevCoords = null;
      _routeLoadFromProps = false;
      // Not an edit drill-in — a later "draw + save" must create a NEW route.
      _editRouteId = null;
      _editRouteName = '';
      _routeTitle = '';
      _routeActivity = '';
    }
    if (_readOnlyMode) {
      // A viewer mount must never inherit a previous editable route from the
      // module singleton — but a route SUPPLIED by this mount (the trip map
      // preview's read-only drill-in passes routeFeature) must draw. Read only
      // props here, never stale singleton state (user report 2026-09: tapping
      // the trip map preview opened a blank full map because the supplied
      // geometry was dropped).
      _panelState.waypoints = [];
      _routeFeature = (props && props.routeFeature && props.routeFeature.geometry)
        ? props.routeFeature : null;
      _routeElevCoords = null;
      _routeLoadFromProps = false;
      _lastTransportMode = '';
      _pendingWaypoint = null;
      _clearPendingMarker();
      _editRouteId = null;
      _editRouteName = '';
      _routeTitle = '';
      _routeActivity = '';
      if (props && Array.isArray(props.waypoints)) {
        for (var ri = 0; ri < props.waypoints.length; ri++) {
          var readOnlyWp = props.waypoints[ri];
          var readOnlyLat = parseFloat(readOnlyWp && readOnlyWp.lat);
          var readOnlyLon = parseFloat(readOnlyWp && readOnlyWp.lon);
          if (isNaN(readOnlyLat) || isNaN(readOnlyLon)) continue;
          _panelState.waypoints.push({
            lat: readOnlyLat,
            lon: readOnlyLon,
            name: readOnlyWp.name || ('Location ' + (_panelState.waypoints.length + 1)),
            type: readOnlyWp.type || 'waypt',
            notes: (typeof readOnlyWp.notes === 'string' && readOnlyWp.notes.trim()) ? readOnlyWp.notes : undefined,
            // Preserve real elevation so the profile survives viewer mounts.
            elev: (typeof readOnlyWp.elev === 'number' ? readOnlyWp.elev : (typeof readOnlyWp.z === 'number' ? readOnlyWp.z : undefined))
          });
        }
      }
    } else if (_newRouteMode) {
      _panelState.waypoints = [];
      _routeFeature = null;
      _routeElevCoords = null;
      _geocodedName = '';
      _editRouteName = '';
      _lastTransportMode = (props && props.transportMode) || 'walk';
      _pendingWaypoint = null;
      _clearPendingMarker();
      _editRouteId = null;
      _editRouteName = '';
      _routeTitle = props.routeName != null ? String(props.routeName) : '';
      _routeActivity = props.activity || '';
      // Favourites/Discovery "Create route" seed the map with the selected
      // location as the first waypoint ({lat, lon, name, type:'origin'}).
      // The blank-start case (SavedRoutes "New Route") passes an EMPTY
      // array, so seeding from props.waypoints preserves both flows.
      if (props && Array.isArray(props.waypoints) && props.waypoints.length) {
        for (var nrwi = 0; nrwi < props.waypoints.length; nrwi++) {
          var nrwp = props.waypoints[nrwi];
          if (!nrwp || typeof nrwp.lat !== 'number' || typeof nrwp.lon !== 'number') continue;
          _panelState.waypoints.push({
            lat: nrwp.lat, lon: nrwp.lon,
            name: nrwp.name || ('Waypoint ' + (nrwi + 1)),
            type: nrwi === 0 ? 'origin' : (nrwi === props.waypoints.length - 1 ? 'dest' : 'waypt'),
            notes: (typeof nrwp.notes === 'string' && nrwp.notes.trim()) ? nrwp.notes : undefined,
            // Preserve real elevation for the profile on seeded routes.
            elev: (typeof nrwp.elev === 'number' ? nrwp.elev : (typeof nrwp.z === 'number' ? nrwp.z : undefined))
          });
        }
      }
      // Snapshot the seeded/blank start so back/exit warns about unsaved
      // waypoint additions on a FRESH route too (user request: creating a
      // route, adding waypoints, then back/exit silently dropped everything).
      _originalWaypoints = _snapshotWaypoints(_panelState.waypoints);
    } else if (props && Array.isArray(props.waypoints) && props.waypoints.length) {
      // Editable drill-in (SavedRoutesPanel / designer route picker): keep
      // the route's id + name so a later save OVERRIDES the saved route
      // instead of creating a duplicate (single source of truth).
      _editRouteId = props.routeId ? String(props.routeId) : null;
      _editRouteName = props.routeName != null ? String(props.routeName) : (_editRouteName || '');
      _routeTitle = _editRouteName || _routeTitle || '';
      _routeActivity = props.activity || _routeActivity || '';
      _routeLoadFromProps = true;
      var _wps = [];
      for (var wi = 0; wi < props.waypoints.length; wi++) {
        var _wp = props.waypoints[wi];
        if (!_wp || typeof _wp.lat !== 'number' || typeof _wp.lon !== 'number') continue;
        var _type = wi === 0 ? 'origin' : (wi === props.waypoints.length - 1 ? 'dest' : 'waypt');
        _wps.push({
          lat: _wp.lat, lon: _wp.lon,
          name: _wp.name || ('Waypoint ' + (wi + 1)),
          type: _type,
          notes: (typeof _wp.notes === 'string' && _wp.notes.trim()) ? _wp.notes : undefined,
          // Preserve real per-waypoint elevation (imported GPX/KML routes
          // carry it) — without this the edit drill-in drops .elev and the
          // elevation profile shows the empty state despite real data.
          elev: (typeof _wp.elev === 'number' ? _wp.elev : (typeof _wp.z === 'number' ? _wp.z : undefined))
        });
      }
      _panelState.waypoints = _wps;
      if (props.transportMode) _lastTransportMode = props.transportMode;
      // Restore the saved route geometry (polyline + details) when present
      if (props.routeFeature && props.routeFeature.geometry) {
        _routeFeature = props.routeFeature;
      } else {
        _routeFeature = null;
      }
      // Snapshot the original waypoints so back/close can warn on unsaved edits.
      _originalWaypoints = _snapshotWaypoints(_panelState.waypoints);
    } else {
      _originalWaypoints = null;
    }
    // Subscribe to location changes (re-render non-map parts when home location updates)
    _locationUnsub();
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _locationUnsub = window.globalLocationStore.onChange(function () {
        if (_slotEl && _slotEl.isConnected) {
          var home = _mapPanelReadHome(props);
          _rebuildNonMap(home);
        }
      });
    }
    // Observe the rail-sheet-wrapper for fullscreen class changes.
    // When the user clicks the sheet's expand button or mp-open-full-btn,
    // we switch to the full embedded view (with sidebar, waypoints, etc.).
    _observeSheetFullscreen();
    // Sync initial view with the sheet's CURRENT fullscreen state (mirrors
    // SavedRoutesPanel) so a drill-in from a full SavedRoutes panel opens
    // the map full — the observer only fires on class CHANGES, so an
    // already-full wrapper would otherwise leave us stuck in condensed.
    var _wrInit = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    // An editable drill-in (Saved Routes → Edit/New Route: real waypoints or
    // newRoute, and not a read-only Favourites viewer) must ALWAYS open the
    // FULL canvas so the collapsible/expandable sidebar (search, waypoints,
    // actions) is present. Relying only on the wrapper-fullscreen check can
    // race a sheet that mounts just after this sync, leaving the panel stuck
    // in the condensed card — which shows the map but NO #mp-sidebar.
    var _isEditDrillIn = !!props && !_readOnlyMode
      && (_newRouteMode || (Array.isArray(props.waypoints) && props.waypoints.length >= 2));
    var _isReadOnlyRouteDrillIn = !!props && _readOnlyMode
      && ((Array.isArray(props.waypoints) && props.waypoints.length >= 2)
        || (props.routeFeature && props.routeFeature.geometry
          && Array.isArray(props.routeFeature.geometry.coordinates)
          && props.routeFeature.geometry.coordinates.length >= 2));
    if (_isEditDrillIn || _isReadOnlyRouteDrillIn
        || (_wrInit && _wrInit.classList && _wrInit.classList.contains('fullscreen'))) {
      _panelState.view = 'full';
    }
    _render(_mapPanelReadHome(props));
    // Fresh drill-in from SavedRoutesPanel "New Route": one-shot hint so the
    // user knows the map is in add-waypoint mode.
    if (_newRouteMode && typeof _toast === 'function') {
      setTimeout(function () {
        _toast(_t('panel.map.clickMapHint', 'click map to add'), 'info');
      }, 400);
    }
    // Unsaved-changes guard: intercept inspector back/close + browser back so
    // leaving the map never silently drops unsaved waypoints — for BOTH fresh
    // "New Route" draws and saved-route edits (user request: creating a route,
    // adding waypoints, then back/exit lost everything with no warning).
    // Read-only viewers skip the guard (nothing to lose). One-shot: each
    // wrapper restores the original function before invoking it; unmount()
    // also restores them if the map is dismissed another way (rail
    // navigation, save-flow landing).
    if (!_readOnlyMode && typeof window !== 'undefined') {
      var _insp = window.globalRightInspector;
      // Return-to-caller: when this map was opened as a "Create route" drill-in
      // from a detail subpanel (Favourites/Discovery), DISMISSING the map
      // restores the item detail the route was created from — after the
      // unsaved-changes confirmation (user request).
      var _returnToCaller = props && typeof props.onMapClosed === 'function';
      if (_insp && typeof _insp.goBack === 'function') {
        _inspGoBack = _insp.goBack;
        _insp.goBack = function (extraProps) {
          _confirmLeaveEdit(function () {
            if (typeof _inspGoBack === 'function') _insp.goBack = _inspGoBack;
            _insp.goBack(extraProps);
          });
        };
      }
      if (_insp && typeof _insp.close === 'function') {
        _inspClose = _insp.close;
        _insp.close = function () {
          _confirmLeaveEdit(function () {
            if (typeof _inspClose === 'function') _insp.close = _inspClose;
            _insp.close();
            if (_returnToCaller) {
              try { props.onMapClosed(); } catch (_) { /* best-effort */ }
            }
          });
        };
      }
      // beforeunload is defensive-guarded so sandbox/test windows without
      // addEventListener don't crash; real browsers always have it.
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('beforeunload', _beforeUnloadHandler = function (e) {
          if (_hasUnsavedChanges()) {
            e.preventDefault();
            e.returnValue = '';
          }
        });
      }
    }
  }

  var _sheetObserver = null;
  var _sheetRefitTimer = null;  // late fallback for the sheet transition refit
  function _observeSheetFullscreen() {
    // Disconnect previous observer if any
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} }
    if (!_slotEl) return;
    // Walk up to find .rail-sheet-wrapper
    var wrapper = _slotEl.closest ? _slotEl.closest('.rail-sheet-wrapper') : null;
    if (!wrapper) return;
    var MO = window.MutationObserver;
    if (!MO) return;
    // Blank-map prevention (user request: edit/create sometimes opens the map
    // empty): the fullscreen flip animates the sheet's size, and bootInlineMap's
    // timed invalidateSize retries (50/200/450ms) can ALL fire while the
    // container is still mid-animation — so the base tiles render at a stale
    // (0 or partial) size and stay blank. Re-measure + refit once the sheet's
    // transition ACTUALLY ends, with a late fallback for environments where
    // transitionend never fires.
    function _refitAfterSheetAnimation() {
      // Re-frame the route so tiles re-render at the real, final container
      // size. Prefers the drawn route polyline when present (editing a saved
      // route with routeFeature geometry keeps the fit ON the route), falling
      // back to the waypoint marker group (fresh draw / favourites viewer).
      _fitMapToRoute();
    }
    function _armSheetTransitionRefit() {
      // One-shot transitionend → refit; guard so repeated open/close flips
      // don't stack handlers on the wrapper.
      wrapper.removeEventListener('transitionend', _refitAfterSheetAnimation);
      wrapper.addEventListener('transitionend', _refitAfterSheetAnimation, { once: true });
      clearTimeout(_sheetRefitTimer);
      // Fallback: if the animation is very long / no transitionend (e.g.
      // reduced-motion), refit on a delayed timer once the container is static.
      _sheetRefitTimer = setTimeout(_refitAfterSheetAnimation, 900);
    }
    _sheetObserver = new MO(function (mutations) {
      for (var m = 0; m < mutations.length; m++) {
        if (mutations[m].attributeName === 'class') {
          var isNowFullscreen = wrapper.classList.contains('fullscreen');
          if (isNowFullscreen && _panelState.view !== 'full') {
            // Sheet expanded → switch to full embedded view
            _mapInitialized = false;
            if (window.MapService && typeof window.MapService.close === 'function') {
              try { window.MapService.close(); } catch (_) {}
            }
            _panelState.view = 'full';
            _rerender();
            _armSheetTransitionRefit();
          } else if (!isNowFullscreen && _panelState.view !== 'condensed') {
            // Sheet collapsed → back to condensed
            _mapInitialized = false;
            if (window.MapService && typeof window.MapService.close === 'function') {
              try { window.MapService.close(); } catch (_) {}
            }
            _panelState.view = 'condensed';
            _rerender();
            clearTimeout(_sheetRefitTimer);
          }
        }
      }
    });
    try { _sheetObserver.observe(wrapper, { attributes: true, attributeFilter: ['class'] }); } catch (_) {}
  }

  function _render(home) {
    if (!_slotEl) return;
    // Remove stale document-level popover listeners from prior render
    for (var d = 0; d < _docListeners.length; d++) {
      try { document.removeEventListener('click', _docListeners[d]); } catch (_) {}
    }
    _docListeners = [];
    _wpCtxCloser = null;
    // Shared rescue (mapLeaflet.js) — move the singleton modal back to body
    // before innerHTML destroys the old DOM (blank-map prevention).
    if (window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    var isFull = _panelState.view === 'full';
    _slotEl.innerHTML = isFull ? _buildFullHtml(home) : ('<div class="sheet-condensed"><div class="mp-condensed">' + _buildCondensedHtml(home) + '</div></div>');
    _applyI18n(_slotEl);
    // User request: when the full map renders inside an inspector rail sheet
    // that has a .rail-sheet-head, move the map's toolbar header INTO that
    // shared head chrome (one header row, no duplicate in-body one). This
    // must run AFTER innerHTML so the transferred element exists, but BEFORE
    // bindEvents so the toolbar listeners attach to the live elements (the
    // popover/tile/transport bindings already resolve via _headerRoot()).
    // When NOT full, restore the sheet-head's default title block if this
    // panel had hidden it earlier (e.g. it owns a prior mount).
    if (isFull) _relocateHeaderToSheetHead();
    else _restoreSheetHeadTitleBlock();
    bindEvents(_slotEl);
    // Preserve any in-flight route-file import overlay across a view-switch
    // re-render (innerHTML wipe above destroys the old .mp-full). The shared
    // RouteImporter flow re-appends itself into the fresh container.
    if (_importFlow && typeof _importFlow.render === 'function') {
      _importFlow.render(_slotEl.querySelector('.mp-full') || _slotEl);
    }
    _wireReliabilityStatus();
    if (isFull) {
      _renderWaypointList();
      _updateStats();
      _evaluateElevationVisibility();
      // Draw the profile from real per-waypoint elevation (imported routes /
      // saved-route edits) when no ORS geometry is cached yet.
      _renderElevationChart();
      // Re-place pending marker on the map after re-render (view switch)
      if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
        _placePendingMarker(_pendingWaypoint.lat, _pendingWaypoint.lon);
      }
      // Re-render route details after view switch (DOM was rebuilt from scratch)
      if (_routeFeature) _renderRouteDetails();
      _updateFooterState();
      // Re-render waypoint markers on the map after view switch
      _renderWaypointMarkers();
    }
    _initInlineMap(home);
  }

  // Restore the sheet-head's default title block if this panel hid it on a
  // previous mount, so a later panel's title text is visible again.
  function _restoreSheetHeadTitleBlock() {
    if (!_sheetHeadTitleHidden || !_slotEl || typeof _slotEl.closest !== 'function') return;
    var _panel = _slotEl.closest('.rail-sheet-panel');
    var _head = _panel && _panel.querySelector('.rail-sheet-head');
    var tb = _head && _head.querySelector('.h');
    if (tb) tb.style.display = '';
    _sheetHeadTitleHidden = false;
  }

  // The .mp-header (title + toolbar: tile / overlays / transport / ⋮) was
  // physically TRANSFERRED into the shared .rail-sheet-head while the map
  // owned the sheet. The sheet head is shell chrome that survives panel
  // switches (only .rail-sheet-body is cleared), so on unmount the header
  // must be moved back into _slotEl — otherwise the map toolbar stays in the
  // head and leaks into whichever panel opens next.
  function _restoreSheetHeadHeader() {
    if (!_slotEl || typeof _slotEl.querySelector !== 'function' || typeof document === 'undefined') return;
    var headerEl = _slotEl.querySelector('.mp-header');
    if (!headerEl) {
      // Relocated: the header currently lives inside the sheet head.
      if (typeof _slotEl.closest !== 'function') return;
      var _panel = _slotEl.closest('.rail-sheet-panel');
      var _head = (_panel && typeof _panel.querySelector === 'function') ? _panel.querySelector('.rail-sheet-head') : null;
      headerEl = (_head && typeof _head.querySelector === 'function') ? _head.querySelector('.mp-header') : null;
    }
    if (!headerEl) return;
    try {
      if (headerEl.parentNode && headerEl.parentNode !== _slotEl) {
        _slotEl.insertBefore(headerEl, _slotEl.firstChild);
      }
    } catch (_) { /* best-effort — the slot's innerHTML is cleared right after anyway */ }
  }

  // User request: when the full map renders inside an inspector rail sheet
  // (it is the .rail-sheet-body's mount target, so it can look UP to the
  // sheet chrome), move the map's own .mp-header into the shared
  // .rail-sheet-head. The header carries the title + the toolbar (tile /
  // overlays / transport / ⋮), so this yields ONE header row — the sheet's
  // default title block is hidden only while the map owns the head, then
  // restored. The in-body .mp-header is physically transferred (it is the
  // same element), so its live event listeners follow it. _headerHostEl
  // points bindings at the head afterwards.
  function _relocateHeaderToSheetHead() {
    _headerHostEl = null;
    if (!_slotEl || typeof _slotEl.closest !== 'function' || typeof document === 'undefined') return;
    var panel = _slotEl.closest('.rail-sheet-panel');
    var head = (panel && typeof panel.querySelector === 'function') ? panel.querySelector('.rail-sheet-head') : null;
    var headerEl = (typeof _slotEl.querySelector === 'function') ? _slotEl.querySelector('.mp-header') : null;
    if (!head || !headerEl) return;
    var actions = (typeof head.querySelector === 'function') ? head.querySelector('.actions') : null;
    var titleBlock = (typeof head.querySelector === 'function') ? head.querySelector('.h') : null;
    if (actions && typeof actions.parentNode === 'object' && actions.parentNode) head.insertBefore(headerEl, actions);
    else head.appendChild(headerEl);
    if (titleBlock && titleBlock.style) titleBlock.style.display = 'none';
    _sheetHeadTitleHidden = true;
    _headerHostEl = head;
  }

  function _rerender() {
    if (!_slotEl) return;
    var home = _mapPanelReadHome(null);
    _render(home);
  }

  function unmount() {
    _mounted = false;
    _mapInitialized = false;
    _geocodedName = '';
    // Drop an in-flight stop drag: its pointer listeners live on the document,
    // so a drag that outlives the panel would keep reordering a dead list.
    _stopStopDrag();
    // Drop the shared cache action bound to the torn-down More-popover item;
    // a reopened panel rebinds to its own element.
    _dlMapAction = null;
    // Tear down any in-flight import overlay so it can't leak into the next
    // mounted panel.
    if (_importFlow && typeof _importFlow.close === 'function') { _importFlow.close(); }
    _importFlow = null;
    var wasReadOnlyMode = _readOnlyMode;
    _newRouteMode = false;
    _readOnlyMode = false;
    _routeLoadFromProps = false;
    if (wasReadOnlyMode) {
      // Favourite markers are transient viewer state, not an editable route.
      _panelState.waypoints = [];
      _routeFeature = null;
      _routeElevCoords = null;
    }
    _clearPendingWaypoint();
    _clearWaypointMarkers();
    // Elevation backoff is per-route state: a coordinate the provider could
    // not resolve for THIS route must not keep the next mount's waypoints
    // from being looked up.
    _elevBlockedUntil = {};
    _elevFetchInflight = false;
    // PR-TF.2: stop GPS breadcrumb recording so no geolocation watcher leaks.
    _stopGpsWatch();
    _gpsTrailOn = false;
    clearTimeout(_initTimer);
    _initTimer = null;
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} _sheetObserver = null; }
    clearTimeout(_sheetRefitTimer);
    _sheetRefitTimer = null;
    _locationUnsub();
    _locationUnsub = function () {};
    _connectionUnsub();
    _connectionUnsub = function () {};
    // The sheet-head title block was hidden while the map owned the head —
    // restore it and move the relocated .mp-header back out of the sheet head.
    _restoreSheetHeadTitleBlock();
    _restoreSheetHeadHeader();
    _headerHostEl = null;

    // Remove all document-level listeners accumulated by _bindPopover
    for (var d = 0; d < _docListeners.length; d++) {
      try { document.removeEventListener('click', _docListeners[d]); } catch (_) {}
    }
    _docListeners = [];
    _wpCtxCloser = null;
    // Shared rescue (mapLeaflet.js) — move the singleton modal back to body
    // before InspectorSlot clears the slot's innerHTML (blank-map prevention).
    if (window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
      try { window.MapService.close(); } catch (_) {}
    }
    // Restore inspector navigation + remove beforeunload guard.
    if (typeof window !== 'undefined') {
      var _insp = window.globalRightInspector;
      if (_insp) {
        if (_inspGoBack && typeof _insp.goBack === 'function') _insp.goBack = _inspGoBack;
        if (_inspClose && typeof _insp.close === 'function') _insp.close = _inspClose;
      }
      if (_beforeUnloadHandler) {
        window.removeEventListener('beforeunload', _beforeUnloadHandler);
      }
    }
    _inspGoBack = null;
    _inspClose = null;
    _beforeUnloadHandler = null;
    _originalWaypoints = null;
  }

  // ── Initialize the inline map via the deep interface ──
  function _wireReliabilityStatus() {
    if (typeof window === 'undefined' || !_slotEl) return;
    var monitor = window.ConnectionMonitor;
    if (monitor && typeof monitor.onChange === 'function') {
      _connectionUnsub();
      _connectionUnsub = monitor.onChange(function (snap) {
        var status = _slotEl && _slotEl.querySelector('[data-map-connectivity]');
        if (status) {
          status.hidden = snap.status === 'online';
          status.textContent = _mapConnectivityText(snap.status);
        }
      });
      var initial = typeof monitor.getSnapshot === 'function' ? monitor.getSnapshot() : null;
      if (initial) _setMapConnectivityState(initial);
    }
  }

  function _setMapConnectivityState(snap) {
    if (!_slotEl || !snap) return;
    var status = _slotEl.querySelector('[data-map-connectivity]');
    if (!status) return;
    status.hidden = snap.status === 'online';
    status.textContent = _mapConnectivityText(snap.status);
  }

  // Connectivity banner copy (F13) — localized, shared by both call sites.
  function _mapConnectivityText(status) {
    return status === 'offline'
      ? _t('panel.map.statusOffline', 'Offline — showing cached map data')
      : _t('panel.map.statusLimited', 'Limited connection — map may load slowly');
  }

  function _setMapLifecycleState(state) {
    if (!_slotEl) return;
    var status = _slotEl.querySelector('[data-map-lifecycle]');
    if (!status) return;
    var labels = {
      waiting: _t('panel.map.mapPreparing', 'Preparing map…'),
      loading: _t('panel.map.mapLoading', 'Loading map…'),
      ready: _t('panel.map.mapReady', 'Map ready'),
      error: _t('panel.map.mapUnavailable', 'Map unavailable')
    };
    status.textContent = labels[state] || labels.waiting;
    status.dataset.state = state || 'waiting';
    status.hidden = state === 'ready';
  }

  function _initInlineMap(home) {
    if (typeof window === 'undefined' || !window.mapLeaflet || typeof window.mapLeaflet.openMap !== 'function') return;
    if (_mapInitialized) return;
    clearTimeout(_initTimer);
    var _activeTile = _panelState.activeTileId;
    _initTimer = setTimeout(function () {
      // Shared boot helper (mapLeaflet.js): checks #map-inline-container,
      // calls mapLeaflet.openMap (PR-A7 deep interface), runs onReady once
      // the map exists.
      var _ml = window.mapLeaflet;
      if (!_ml || typeof _ml.bootInlineMap !== 'function') return;
      var booted = _ml.bootInlineMap({
        home: home,
        onState: function (state) { _setMapLifecycleState(state); },
        // This panel draws its own waypoints in onReady — don't leave MapView's
        // single-mode home pin on the map next to the route.
        skipSingleMarker: true,
        // New/edit map drill-ins are mounted fullscreen; pass the actual
        // container so the shared opener cannot select another map preview.
        container: _slotEl && _slotEl.querySelector('#map-inline-container'),
        containerId: 'map-inline-container',
        // Caller-gone guard: stop the internal retry chain silently if this
        // panel unmounts during the boot window (open map → close quickly =
        // a stale chain warning otherwise).
        cancelCheck: function () { return !_mounted || !_slotEl || !_slotEl.isConnected; },
        onReady: function () {
          // Apply persisted tile layer after map is ready
          if (_activeTile !== 'osm' && window.mapLeaflet && typeof window.mapLeaflet.switchBaseLayer === 'function') {
            window.mapLeaflet.switchBaseLayer(_activeTile);
          }
          if (window.mapLeaflet && window.mapLeaflet.mapInstance && typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
            setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 50);
            setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 200);
            setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 450);
          }
          // Stale-overlay guard (user report: "a new route showed the
          // previously shown waypoints"): the inline map is a singleton the
          // shell never rebuilds, so a previous panel's waypoint pins /
          // polyline / Saved-Routes preview group are still attached. Drop
          // them ALL before drawing this mount's own route — including the
          // empty new-route case, which previously skipped marker rendering
          // entirely and left the old pins on screen.
          if (typeof window.mapLeaflet.clearRouteOverlays === 'function') {
            try { window.mapLeaflet.clearRouteOverlays(); } catch (_) {}
          } else {
            _clearWaypointMarkers();
          }
          // Draw waypoint markers for a loaded route — the inline map is
          // initialized async, so markers must be placed here (after the
          // map exists) for both condensed + full views. Called even with
          // zero waypoints so the group reference is reset.
          _renderWaypointMarkers();
          // Restore the saved route polyline + stats + elevation when present.
          if (_routeFeature && _routeFeature.geometry) {
            _drawRoutePolyline(_routeFeature);
            _updateStatsFromRoute(_routeFeature);
            _pushElevationData(_routeFeature);
        _renderRouteDetails();
        _updateFooterState();
            _updateFooterState();
          } else if (_panelState.waypoints.length) {
            // No routed geometry (waypoint-only route, or a read-only viewer
            // with no routeFeature): draw a straight line through the
            // waypoints so the full map shows the route the preview showed
            // instead of an empty canvas. Editable mode gets this from the
            // route calculation / missing-key fallback; read-only viewers have
            // no calculation, so this is their only line (user report 2026-09).
            if (_panelState.waypoints.length >= 2) _drawWaypointPolyline();
            // Fit the map to the route's waypoints on open (user request):
            // when waypoints already exist, the view opens ON them — a single
            // waypoint gets a useful local zoom, multiple fit together. Only
            // a brand-new route with NO waypoints stays centered on home.
            // (Routes with saved geometry are fit by _drawRoutePolyline.)
            var _mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
            var _fitToWaypoints = function () {
              var m = window.mapLeaflet && window.mapLeaflet.mapInstance;
              if (!m) return;
              try { if (typeof m.invalidateSize === 'function') m.invalidateSize(); } catch (_) {}
              try {
                if (_panelState.waypoints.length === 1) {
                  var sw = _panelState.waypoints[0];
                  m.setView([sw.lat, sw.lon], 13);
                } else if (m._mpWpGroup && typeof m._mpWpGroup.getBounds === 'function') {
                  m.fitBounds(m._mpWpGroup.getBounds(), { padding: [30, 30] });
                }
              } catch (_) {}
            };
            _fitToWaypoints();
            // The boot-time fit can run while the sheet is still settling at
            // a stale/zero container size — fitBounds then lands off the
            // waypoints and never re-corrects (invalidateSize re-measures
            // without re-fitting). Same failure mode as the route-polyline
            // path (which re-fits at 500ms); re-fit here once the container
            // has settled so opening with waypoints lands ON them.
            setTimeout(_fitToWaypoints, 500);
          }
          _routeLoadFromProps = false;
        }
      });
      // Only mark initialized when the boot actually fired (container was
      // present) — otherwise leave the guard unset so we retry next render.
      if (booted) _mapInitialized = true;
    }, 50);
  }

  // Update the header subtitle to "Home base · <name>" — keeps the label
  // chip and only replaces the name text node (a plain textContent write
  // would wipe the label).
  function _setHeaderSub(name) {
    if (!_slotEl) return;
    var subEl = (_headerRoot() || _slotEl).querySelector('.mp-header-sub');
    if (!subEl) return;
    subEl.textContent = '';
    var label = document.createElement('span');
    label.className = 'mp-header-sub-label';
    label.textContent = _t('panel.map.homeBase', 'Home base');
    subEl.appendChild(label);
    subEl.appendChild(document.createTextNode(' ' + _friendlyName(name)));
  }

  // ── Rebuild only non-map parts (for location changes, avoids destroying Leaflet) ──
  function _rebuildNonMap(home) {
    if (!_slotEl) return;
    if (_panelState.view === 'full') {
      _setHeaderSub(home.name);
      _renderWaypointList();
      _updateStats();
    } else {
      // Condensed view: update hero-card location name + coords
      var titleEl = _slotEl.querySelector('.mp-cond-hero-title');
      if (titleEl) titleEl.textContent = _friendlyName(home.name);
      var subEl = _slotEl.querySelector('.mp-cond-hero-sub');
      if (subEl) subEl.textContent = _mpCoordLabel(home.lat) + ', ' + _mpCoordLabel(home.lon);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     EVENT BINDING
     ═══════════════════════════════════════════════════════════════ */

  function _onAll(slotEl, sel, fn) {
    var els = slotEl.querySelectorAll(sel);
    for (var e = 0; e < els.length; e++) els[e].addEventListener('click', fn);
  }

  // ── Generic popover binder ──
  // The document-level click listener is stored in _docListeners and
  // removed in unmount() to prevent accumulation across re-renders.
  function _bindPopover(slotEl, wrapId, pillId, popoverId, itemSelector) {
    // Header popovers may have been relocated into the sheet head — query
    // against the CURRENT header host so pills/popovers still bind after the
    // move (never a hard _slotEl lookup).
    var root = _headerRoot() || slotEl;
    var wrap = root.querySelector('#' + wrapId);
    var pill = root.querySelector('#' + pillId);
    var popover = root.querySelector('#' + popoverId);
    if (!wrap || !pill || !popover) return;

    pill.addEventListener('click', function (e) {
      e.stopPropagation();
      var isVisible = !popover.hidden;
      popover.hidden = isVisible;
      pill.setAttribute('aria-expanded', String(!isVisible));
    });

    var closer = function _mpPopoverCloser(e) {
      if (!document.body.contains(popover)) return;
      if (popover.hidden) return;
      if (!wrap.contains(e.target)) {
        popover.hidden = true;
        pill.setAttribute('aria-expanded', 'false');
      }
    };
    document.addEventListener('click', closer);
    _docListeners.push(closer);

    if (itemSelector) {
      var items = popover.querySelectorAll(itemSelector);
      for (var i = 0; i < items.length; i++) {
        items[i].addEventListener('click', function () {
          popover.hidden = true;
          pill.setAttribute('aria-expanded', 'false');
        });
      }
    }
  }

  function bindEvents(slotEl) {
    var isFull = _panelState.view === 'full';

    if (!isFull) {
      // ── Condensed view events ──

      // Open Full Map → toggle the sheet's fullscreen class (same as clicking the ⛶ Full screen button).
      // The MutationObserver picks up the class change and switches to the full embedded view.
      _onAll(slotEl, '#mp-open-full-btn', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) { wrapper.classList.toggle('fullscreen'); }
      });

      return;
    }

    // Simple viewer mounts deliberately expose no search, waypoint, route,
    // import/export, or trip-creation interactions. Leaflet still provides
    // its normal pan/zoom gestures and the supplied markers remain visible.
    if (_readOnlyMode) return;

    // ── Full view events ──

    // Tile popover
    _bindPopover(slotEl, 'mp-tile-wrap', 'mp-tile-pill', 'mp-tile-popover', '.mp-popover-item');
    var tileItems = (_headerRoot() || slotEl).querySelectorAll('#mp-tile-popover .mp-popover-item');
    for (var ti = 0; ti < tileItems.length; ti++) {
      tileItems[ti].addEventListener('click', function () {
        _selectTile(slotEl, this.getAttribute('data-tile-id'));
      });
      tileItems[ti].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _selectTile(slotEl, this.getAttribute('data-tile-id')); }
      });
    }
    function _selectTile(slotEl, tid) {
      if (!tid) return;
      _panelState.activeTileId = tid;
      // Persist tile preference
      try { if (window.localStorage) window.localStorage.setItem('mp_activeTile', tid); } catch (_) {}
      var headRoot = _headerRoot() || slotEl;
      var label = headRoot.querySelector('#mp-tile-label');
      if (label) label.textContent = TILE_LABELS[tid] || tid;
      // Also update the icon inside the pill button
      var pillIcon = headRoot.querySelector('#mp-tile-pill span[aria-hidden]');
      if (pillIcon) pillIcon.textContent = TILE_ICONS[tid] || '🌍';
      var allItems = headRoot.querySelectorAll('#mp-tile-popover .mp-popover-item');
      for (var a = 0; a < allItems.length; a++) {
        var isActive = allItems[a].getAttribute('data-tile-id') === tid;
        allItems[a].classList.toggle('active', isActive);
        allItems[a].setAttribute('aria-checked', String(isActive));
      }
      // MapService doesn't expose switchBaseLayer — call mapLeaflet directly
      if (window.mapLeaflet && typeof window.mapLeaflet.switchBaseLayer === 'function') {
        window.mapLeaflet.switchBaseLayer(tid);
      }
    }

    // More (⋮) popover
    _bindPopover(slotEl, 'mp-more-wrap', 'mp-more-btn', 'mp-more-popover', '.mp-popover-item');
    var moreItems = (_headerRoot() || slotEl).querySelectorAll('#mp-more-popover .mp-popover-item');
    for (var mi = 0; mi < moreItems.length; mi++) {
      moreItems[mi].addEventListener('click', function () {
        _handleMoreAction(this.getAttribute('data-action'));
      });
      moreItems[mi].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _handleMoreAction(this.getAttribute('data-action')); }
      });
    }
    // Reflect the real SW-cache state on the Download-map item (async; flips
    // to "💾 Cached" when the waypoint bbox is already stored offline).
    _refreshDownloadMapItem();
    // ── Import helpers (shared with the guided route importer) ──
    // ONE import cap for BOTH panels (F6) — the shared importer owns the
    // number; fall back to its default when that bridge isn't up yet.
    var MAX_WP = (typeof window !== 'undefined' && window.RouteImporter
      && window.RouteImporter.MAX_WAYPOINTS) || 1000;

    // Commit a parsed waypoint list into the panel (truncate, render, toast,
    // recentre). Called by the shared RouteImporter's onConfirm.
    function _ingestImportedWaypoints(wps) {
      if (!wps || !wps.length) {
        _toast(_t('panel.map.gpxEmpty', 'No waypoints found in file'), 'warn');
        return;
      }
      if (wps.length > MAX_WP) {
        _toast(_t('panel.map.gpxTruncated', 'Too many waypoints') + ' (' + wps.length + '). ' + _t('panel.map.truncatedTo', 'Truncated to') + ' ' + MAX_WP + '.', 'warn');
        wps = wps.slice(0, MAX_WP);
        wps[wps.length - 1].type = 'dest';
      }
      // First waypoint is the route origin (match GPX + map semantics).
      if (wps.length && wps[0].type === 'waypt') wps[0].type = 'origin';
      if (wps.length) wps[wps.length - 1].type = 'dest';
      _panelState.waypoints = wps;
      _clearPendingWaypoint();  // clear any pending draft
      _renderWaypointList();
      _updateStats();
      // GPX/KML imports often carry real per-waypoint elevation — draw the
      // profile from it (no ORS route call happens for imported routes).
      _renderElevationChart();
      _toast(wps.length + ' ' + _t('panel.map.gpxImported', 'waypoints imported'), 'success');
      if (window.mapLeaflet && window.mapLeaflet.mapInstance
        && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
        window.mapLeaflet.mapInstance.flyTo([wps[0].lat, wps[0].lon], 12, { duration: 1 });
      }
    }

    // ── Unified Import (GPX · KML/KMZ) via the SHARED RouteImporter ──
    // One entry point accepts all supported route formats. The guided flow
    // (pick file → read → parse via GpxParser/KmlParser → PRE-IMPORT review
    // summary → confirm → progress → POST-IMPORT summary) is the SAME
    // source of truth as SavedRoutesPanel (js/route-importer.mjs) — this
    // panel only supplies the confirm action (ingest the waypoints into the
    // editor) and a couple of resolved strings.
    //
    // Import REPLACES the whole current route, so when waypoints already
    // exist we first confirm (user request): Save current & import,
    // Discard current & import, or Cancel. With nothing to lose (no
    // waypoints) the file picker opens straight away.
    function _importRoute() {
      var hasCurrent = !!(_panelState.waypoints && _panelState.waypoints.length);
      if (!hasCurrent) {
        _startMapImport();
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: _t('panel.map.importConfirmTitle', 'Import route?'),
          message: _t('panel.map.importConfirmMsg', 'Importing a file replaces your current route and its waypoints.'),
          confirmLabel: _t('panel.map.importSaveAndOpen', '💾 Save current & import'),
          extraLabel: _t('panel.map.importDiscardAndOpen', '🗑️ Discard current & import'),
          cancelLabel: _t('panel.map.cancel', 'Cancel'),
          iconHtml: '📥',
          type: 'warning',
          onConfirm: function () {
            // Save first, then import. If persisting fails (e.g. <2
            // waypoints) abort so the current route is never lost silently.
            var savedId = _persistRoute();
            if (savedId === null) return;
            _startMapImport();
          },
          onExtra: function () {
            // Discard current route — don't persist; the ingested waypoints
            // fully replace _panelState.waypoints when the file lands.
            _startMapImport();
          }
        });
      } else {
        _startMapImport();
      }
    }

    // Open the shared guided importer (same flow as SavedRoutesPanel).
    function _startMapImport() {
      if (typeof window === 'undefined' || !window.RouteImporter || typeof window.RouteImporter.start !== 'function') {
        _toast(_t('panel.map.gpxUnavailable', 'Route importer unavailable. Please update the app.'), 'warn');
        return;
      }
      if (_importFlow && typeof _importFlow.close === 'function') _importFlow.close();
      _importFlow = window.RouteImporter.start({
        container: _slotEl && (_slotEl.querySelector('.mp-full') || _slotEl),
        maxWaypoints: MAX_WP,
        showActivity: false,
        doneSub: _t('panel.map.importDoneSub', 'Your route is ready on the map:'),
        viewLabel: _t('panel.map.importDone', 'Done'),
        onConfirm: function (f) {
          _ingestImportedWaypoints(f.wps);
        },
        onView: function (f) {
          _importFlow = null;
          f.close();
        },
        onClose: function (f) {
          _importFlow = null;
          f.close();
        }
      });
    }

    // Read the numeric route stats the panel is currently displaying
    // ("12.4 km" / "+840 m" / "5h 20m") back into the numeric fields a route
    // record stores. Shared by _persistRoute (what a save writes) and
    // _currentRouteForExport (what the export dialog summarizes), so both
    // agree with the on-screen numbers.
    function _displayedRouteStats() {
      // F3: prefer the canonical numeric stats the renderer recorded. The
      // string parse below remains only as a legacy fallback for state that
      // predates the first render; those strings are unit-formatted, so they
      // must never be the persistence source.
      if (_lastNumericStats) {
        return {
          distance: _lastNumericStats.distance,
          ascent: _lastNumericStats.ascent,
          // RT-1: descent is persisted with the route so the AT Route card, the
          // designer's route details strip and the elevation widgets can show a
          // real number instead of a permanent '—' on hand-drawn routes (there
          // is no ORS geometry to fall back to without a key).
          descent: (_lastNumericStats.descent == null) ? 0 : _lastNumericStats.descent,
          duration: _lastNumericStats.duration
        };
      }
      if (!slotEl) return { distance: 0, ascent: 0, descent: 0, duration: 0 };
      // The sidebar stats row is the only visible stats surface (the v2 sidebar
      // replaced the old #mp-stat-* details row) — read the ids that exist, or
      // this fallback silently returns zeroes for a route it could measure.
      var distEl = slotEl.querySelector('#mp-preview-dist');
      var elevEl = slotEl.querySelector('#mp-preview-elev');
      var durEl = slotEl.querySelector('#mp-preview-dur');
      var distance = parseFloat(distEl ? distEl.textContent.trim() : '') || 0;
      var ascent = parseFloat(elevEl ? elevEl.textContent.trim() : '') || 0;
      var durText = durEl ? durEl.textContent.trim() : '';
      // _fmtDuration emits "5h 20m" (>= 1h) or "45m" (< 1h) — parse both.
      var duration = 0;
      var durHm = durText.match(/(\d+)\s*h\s*(\d*)\s*m?/);
      var durM = durText.match(/^(\d+)\s*m$/);
      if (durHm) duration = parseInt(durHm[1], 10) * 3600 + parseInt(durHm[2] || '0', 10) * 60;
      else if (durM) duration = parseInt(durM[1], 10) * 60;
      // RT-1: the DOM fallback has no descent cell to read (the stats row shows
      // distance/ascent/duration only) — derive it from the geometry/waypoints
      // rather than reporting 0, so an early-boot save still carries real data.
      return { distance: distance, ascent: ascent, descent: _deriveRouteDescent(), duration: duration };
    }

    // Route object for the shared export dialog (js/route-exporter.mjs): the
    // panel's CURRENT draft, so unsaved waypoints export too. Mirrors
    // _persistRoute's name/activity/stats derivation for consistency.
    function _currentRouteForExport() {
      var stats = _displayedRouteStats();
      var saved = _savedRouteStats();
      return {
        id: _editRouteId || undefined,
        name: (_routeTitle && _routeTitle.trim())
          ? _routeTitle.trim()
          : ((_editRouteId ? (_editRouteName || _geocodedName) : _geocodedName) || _routeDefaultTitle()),
        activity: _effectiveActivity(),
        transportMode: _currentTransport(),
        waypoints: _panelState.waypoints,
        distance: stats.distance,
        duration: stats.duration,
        ascent: stats.ascent,
        descent: stats.descent,
        routeFeature: _routeFeature || null,
        // Carry the saved record's identity/date so the PDF report and the
        // offline tile hint match the route being edited.
        createdAt: saved ? saved.createdAt : undefined,
        mapCacheTileId: saved ? saved.mapCacheTileId : undefined
      };
    }

    // ── Export route (shared guided dialog) ──
    // Opens the SAME exporter the Saved Routes ⋯ menu uses (user request): a
    // summary + format picker (GPX · KML · KMZ · PDF · JPG) instead of a direct
    // GPX download.
    function _exportRoute() {
      var wps = _panelState.waypoints;
      if (!wps.length) {
        _toast(_t('panel.map.gpxNoWaypoints', 'No waypoints to export'), 'warn');
        return;
      }
      if (typeof window === 'undefined' || !window.RouteExporter
          || typeof window.RouteExporter.start !== 'function') {
        _toast(_t('panel.map.exportUnavailable', 'Route exporter unavailable. Please update the app.'), 'warn');
        return;
      }
      window.RouteExporter.start(_currentRouteForExport(), {
        container: _slotEl && (_slotEl.querySelector('.mp-full') || _slotEl),
        // PDF delegates to the same print-window report the Saved Routes menu
        // uses, so the format stays in one place.
        onPdf: function (route) {
          if (typeof window.createRouteActions !== 'function') return;
          var actions = window.createRouteActions({});
          if (actions && typeof actions.exportPdfObject === 'function') {
            actions.exportPdfObject(route, 'auto');
          }
        }
      });
    }

    // ── Offline map cache ─────────────────────────────────────────────────
    // Download / "💾 Cached" for the CURRENT map area (the edited waypoints'
    // bbox) is the SHARED OfflineMapAction controller — one offline-map flow
    // for the whole app. This panel only supplies its own target, the
    // saved-route cache hint, and the More-popover item lifecycle; the warm,
    // the real SW-cache read and the toggle/deletes all live in that module.
    function _cacheTargetForMap() {
      var wps = _panelState.waypoints;
      if (!Array.isArray(wps) || wps.length < 2) return null;   // nothing to cache
      return {
        waypoints: wps,
        feature: _routeFeature || null,
        tileId: _panelState.activeTileId || 'osm'
      };
    }
    // Persist the tile/zoom we just warmed onto the SAVED route record (F10),
    // so Saved Routes checks the same basemap instead of the 'osm' default —
    // otherwise a non-OSM download from the Map panel reads "missing" there.
    function _persistMapCacheHint() {
      if (!_editRouteId) return;  // only a saved route can carry the hint
      var SRP = (typeof window !== 'undefined' && window.SavedRoutesPanel) || null;
      if (!SRP || typeof SRP.updateRouteCacheInfo !== 'function') return;
      try {
        SRP.updateRouteCacheInfo(_editRouteId, {
          tileId: _panelState.activeTileId || 'osm',
          zoomMin: 12, zoomMax: 16, at: Date.now()
        });
      } catch (_) { /* hint only — never block the toast */ }
    }
    // The shared controller, bound to whichever #mp-more-dlmap element the
    // current render produced (the More popover is rebuilt from markup on
    // every render, so the control is a new element each time).
    function _downloadMapAction() {
      if (_dlMapAction) return _dlMapAction;
      var OMA = (typeof window !== 'undefined' && window.OfflineMapAction) || null;
      if (!OMA || typeof OMA.attach !== 'function') return null;
      _dlMapAction = OMA.attach({
        getButton: function () { return (_headerRoot() || slotEl).querySelector('#mp-more-dlmap'); },
        label: '[data-cache-label]',
        hint: '[data-cache-hint]',
        getTarget: _cacheTargetForMap,
        // Same tile window the Saved Routes download uses for this route record.
        optsFor: function (target) {
          return { tileId: (target && target.tileId) || 'osm', minZoom: 12, maxZoom: 16, maxTiles: 2000 };
        },
        // The menu item stays put with nothing to cache (its click explains
        // what is missing), and the popover's delegated handler below owns
        // activation — never a second listener on the same item.
        hideWhenNoTarget: false,
        hideWhenUnavailable: false,
        bind: false,
        onMissingTarget: function () {
          _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to download a map area'), 'warn');
        },
        // Record which basemap/zoom landed in the SW cache (F10) — only for a
        // download that REALLY stored tiles, so a failed warm never leaves a
        // Saved Routes record claiming an offline copy it does not have.
        onSettled: function (target, outcome) {
          if (outcome && outcome.kind === 'download' && outcome.ok) _persistMapCacheHint();
        },
        t: _t,
        toast: _toast
      });
      return _dlMapAction;
    }
    function _refreshDownloadMapItem() {
      var action = _downloadMapAction();
      if (action) action.refresh();
    }
    function _toggleDownloadMap() {
      var action = _downloadMapAction();
      if (action) action.toggle();
    }
    function _handleMoreAction(action) {
      if (!action) return;
      var home = _mapPanelReadHome(null);
      switch (action) {
        case 'import-route':
          _importRoute();
          break;
        case 'export-route':
          _exportRoute();
          break;
        case 'download-map':
          _toggleDownloadMap();
          break;
        case 'google-maps':
          window.open('https://www.google.com/maps?q=' + home.lat + ',' + home.lon, '_blank');
          break;
        case 'openstreetmap':
          window.open('https://www.openstreetmap.org/?mlat=' + home.lat + '&mlon=' + home.lon + '&zoom=12', '_blank');
          break;
        // PR-TF.2 slices 2–3: GPS breadcrumb trail — record on/off + clear.
        case 'gps-trail':
          _toggleGpsTrail();
          break;
        case 'gps-trail-clear':
          _clearGpsTrailAction();
          break;
      }
    }

    // ── PR-TF.2 slices 2–3: GPS breadcrumb trail + route snapping ──────
    // Recording control (More → 📍 GPS trail) drives the GpsTrail engine
    // (storage + snap/off-trail math) and renders through mapLeaflet's
    // trail LayerGroup. Off-trail toasts are throttled to once/minute and
    // only fire when a planned route is available (no route → no alerts).
    function _routePointsForSnap() {
      // Prefer cached ORS geometry (real route), then the drawn waypoints.
      if (Array.isArray(_routeElevCoords) && _routeElevCoords.length >= 2) {
        var pts = [];
        for (var i = 0; i < _routeElevCoords.length; i++) {
          var c = _routeElevCoords[i];
          if (c && typeof c[1] === 'number' && typeof c[0] === 'number') {
            pts.push({ lat: c[1], lon: c[0] });
          }
        }
        if (pts.length >= 2) return pts;
      }
      if (_routeFeature && _routeFeature.geometry &&
          Array.isArray(_routeFeature.geometry.coordinates)) {
        var coords = _routeFeature.geometry.coordinates;
        var pts2 = [];
        for (var j = 0; j < coords.length; j++) {
          var cc = coords[j];
          if (cc && typeof cc[1] === 'number' && typeof cc[0] === 'number') {
            pts2.push({ lat: cc[1], lon: cc[0] });
          }
        }
        if (pts2.length >= 2) return pts2;
      }
      var wps = _panelState.waypoints;
      if (Array.isArray(wps) && wps.length >= 2) {
        var pts3 = [];
        for (var k = 0; k < wps.length; k++) {
          if (wps[k] && typeof wps[k].lat === 'number') pts3.push({ lat: wps[k].lat, lon: wps[k].lon });
        }
        if (pts3.length >= 2) return pts3;
      }
      return null;
    }

    function _renderTrailFromFixes() {
      var ml = window.mapLeaflet;
      if (!ml || typeof ml.renderGpsTrail !== 'function') return;
      var fixes = (typeof window !== 'undefined' && window.GpsTrail) ? window.GpsTrail.getFixes() : [];
      if (!fixes.length) return;
      var trail = [];
      for (var t = 0; t < fixes.length; t++) {
        trail.push([fixes[t].lat, fixes[t].lon]);
      }
      var routePts = _routePointsForSnap();
      var snapped = null;
      var offTrail = null;
      if (routePts && typeof window !== 'undefined' && window.GpsTrail) {
        snapped = [];
        offTrail = [];
        for (var s = 0; s < fixes.length; s++) {
          var snap = window.GpsTrail.snapPointToRoute(fixes[s], routePts, 100);
          snapped.push([snap.snapped ? snap.lat : fixes[s].lat, snap.snapped ? snap.lon : fixes[s].lon]);
          if (window.GpsTrail.isOffTrail(fixes[s], routePts, 100)) offTrail.push(fixes[s]);
        }
      }
      ml.renderGpsTrail({ trail: trail, snapped: snapped, offTrail: offTrail });
    }

    function _toggleGpsTrail(force) {
      var wantOn = force === undefined ? !_gpsTrailOn : !!force;
      var toast = typeof window.globalShowToast === 'function'
        ? window.globalShowToast
        : function () {};
      if (!wantOn) {
        _stopGpsWatch();
        _gpsTrailOn = false;
        _setTrailToggleItem(slotEl, false);
        toast(_t('panel.map.gpsTrailOff', '📍 GPS trail recording stopped'), 'info');
        return;
      }
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        toast(_t('panel.map.gpsUnavailable', '⚠️ GPS unavailable — enable location access and try again.'), 'error');
        return;
      }
      _gpsTrailOn = true;
      _setTrailToggleItem(slotEl, true);
      _renderTrailFromFixes(); // immediately draw any previously stored fixes
      _gpsWatchId = navigator.geolocation.watchPosition(
        function (pos) {
          var coords = pos && pos.coords;
          if (!coords || typeof coords.latitude !== 'number') return;
          var fix = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
          var added = (typeof window !== 'undefined' && window.GpsTrail)
            ? window.GpsTrail.appendFix(fix) : 0;
          _renderTrailFromFixes();
          var routePts = _routePointsForSnap();
          var now = Date.now();
          if (added > 0 && routePts && typeof window !== 'undefined' && window.GpsTrail &&
              window.GpsTrail.isOffTrail(fix, routePts, 100) &&
              now - _gpsOffTrailToastAt > 60 * 1000) {
            _gpsOffTrailToastAt = now;
            toast(_t('panel.map.offTrail', '⚠️ Off the planned route — check your bearing'), 'warn');
          }
        },
        function () {
          toast(_t('panel.map.gpsError', '⚠️ GPS signal lost'), 'error');
        },
        { enableHighAccuracy: true, maximumAge: 10 * 1000, timeout: 30 * 1000 }
      );
      toast(_t('panel.map.gpsTrailOn', '📍 GPS trail recording — walk the route'), 'success');
    }

    function _clearGpsTrailAction() {
      if (typeof window !== 'undefined' && window.GpsTrail) window.GpsTrail.clearFixes();
      if (window.mapLeaflet && typeof window.mapLeaflet.clearGpsTrail === 'function') {
        window.mapLeaflet.clearGpsTrail();
      }
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.map.gpsTrailCleared', '🧹 GPS trail cleared'), 'info');
      }
    }

    function _setTrailToggleItem(hostEl, on) {
      var item = hostEl && hostEl.querySelector ? hostEl.querySelector('#mp-more-trail') : null;
      if (!item) item = (_headerRoot() || hostEl) && (_headerRoot() || hostEl).querySelector('#mp-more-trail');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on); // reuse .mp-popover-item.active styling
    }

    // Details collapse/expand — click header or chevron to toggle
    var detailsSection = slotEl.querySelector('#mp-details');
    var detailsHeader = slotEl.querySelector('#mp-details-header');
    var detailsToggle = slotEl.querySelector('#mp-details-collapse-btn');
    if (detailsSection && detailsHeader) {
      function _toggleDetails() {
        var isNowCollapsed = detailsSection.classList.toggle('collapsed');
        if (detailsToggle) {
          detailsToggle.setAttribute('aria-expanded', String(!isNowCollapsed));
        }
      }
      detailsHeader.addEventListener('click', _toggleDetails);
      if (detailsToggle) {
        detailsToggle.addEventListener('click', function (e) { e.stopPropagation(); _toggleDetails(); });
      }
    }

    // Route details collapse/expand — click header to toggle
    var rdSection = slotEl.querySelector('#mp-route-details');
    var rdHeader = slotEl.querySelector('#mp-route-details-header');
    if (rdSection && rdHeader) {
      rdHeader.addEventListener('click', function () {
        var isNowCollapsed = rdSection.classList.toggle('collapsed');
        var chevron = rdHeader.querySelector('.mp-route-details-chevron');
        if (chevron) chevron.textContent = isNowCollapsed ? '▶' : '▼';
      });
    }

    // Collapsible sections: route stops + POIs
    function _toggleSection(secEl) {
      if (!secEl) return;
      var isNowCollapsed = secEl.classList.toggle('collapsed');
      var head = secEl.querySelector('.mp-section-head');
      if (head) head.setAttribute('aria-expanded', String(!isNowCollapsed));
    }
    var routeStopsSec = slotEl.querySelector('#mp-route-stops-sec');
    var routeStopsHead = slotEl.querySelector('#mp-route-stops-head');
    if (routeStopsSec && routeStopsHead) {
      routeStopsHead.addEventListener('click', function () { _toggleSection(routeStopsSec); });
      routeStopsHead.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _toggleSection(routeStopsSec); }
      });
    }
    var poisSec = slotEl.querySelector('#mp-pois-sec');
    var poisHead = slotEl.querySelector('#mp-pois-head');
    if (poisSec && poisHead) {
      poisHead.addEventListener('click', function () { _toggleSection(poisSec); });
      poisHead.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _toggleSection(poisSec); }
      });
    }

    // POI visibility toggle
    var togglePoisBtn = slotEl.querySelector('#mp-toggle-pois');
    if (togglePoisBtn) {
      togglePoisBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var isNowOn = togglePoisBtn.classList.toggle('on');
        togglePoisBtn.setAttribute('aria-pressed', String(isNowOn));
        togglePoisBtn.textContent = isNowOn ? _t('panel.map.show', 'Show') : _t('panel.map.hide', 'Hide');
        var poiList = slotEl.querySelector('#mp-poi-list');
        if (poiList) poiList.style.display = isNowOn ? '' : 'none';
        // The chip is about the MAP, not just the list: hiding the POIs section
        // must drop the POI markers too, else the rows disappear while their
        // pins keep cluttering the route (the mockup's stated purpose).
        _poisVisible = isNowOn;
        _renderWaypointMarkers();
      });
    }





    // Search bar — geocode via Nominatim and fly map to result
    var searchInput = slotEl.querySelector('#mp-search');
    if (searchInput) {
      searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          var q = searchInput.value.trim();
          if (!q) return;
          _geocodeAndFly(q, searchInput);
        }
      });
    }
    // GO button — same action as pressing Enter
    var goBtn = slotEl.querySelector('#mp-search-go');
    if (goBtn) {
      goBtn.addEventListener('click', function () {
        if (!searchInput) return;
        var q = searchInput.value.trim();
        if (!q) return;
        _geocodeAndFly(q, searchInput);
      });
    }

    // Add waypoint — commits the pending draft if one exists, otherwise hints
    var addRouteBtn = slotEl.querySelector('#mp-add-route-stop-btn');
    var addPoiBtn = slotEl.querySelector('#mp-add-poi-btn');
    if (addRouteBtn) {
      _updateAddWpBtn();
      addRouteBtn.addEventListener('click', function () {
        if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
          if (!_canAddRoutingStop()) return;
          var n = _panelState.waypoints.length;
          var type = n === 0 ? 'origin' : 'waypt';
          _panelState.waypoints.push({
            lat: _pendingWaypoint.lat, lon: _pendingWaypoint.lon,
            name: _geocodedName || ('Waypoint ' + (n + 1)),
            type: type
          });
          _clearPendingWaypoint();
          _renderWaypointList();
          _updateStats();
          _highlightWaypointSection();
          _toast(_t('panel.map.waypointAdded', 'Waypoint added'), 'success');
        } else {
          _toast(_t('panel.map.addWaypointClickFirst', 'Click on the map first to place a waypoint'), 'info');
        }
      });
    }
    if (addPoiBtn) {
      addPoiBtn.addEventListener('click', function () {
        if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
          var n = _panelState.waypoints.length;
          // routing:false, and NO pointType: the button adds a marker, it does
          // not know what the marker IS. Defaulting to a type (it used to force
          // `water`) put a false 💧 icon on every camp/summit/food pin, and
          // `routing:false` is what keeps it out of the ORS coordinate list
          // without pretending to know the category. The user sets the type
          // from the map's waypoint menu (Edit type), which is the one type
          // picker the search/tag flow shares.
          _panelState.waypoints.push({
            lat: _pendingWaypoint.lat, lon: _pendingWaypoint.lon,
            name: _geocodedName || ('POI ' + (n + 1)),
            type: 'waypt',
            routing: false
          });
          _clearPendingWaypoint();
          _renderWaypointList();
          _updateStats();
          _toast(_t('panel.map.poiAdded', 'POI added'), 'success');
        } else {
          // No pending waypoint — the button is in its inactive state. Don't
          // silently drop a waypoint at the map center (the old behaviour):
          // a marker with no context lands somewhere the user never chose.
          // Hint instead, and let the map click set the pending draft.
          _toast(_t('panel.map.addWaypointClickFirst', 'Click on the map first to place a waypoint'), 'info');
        }
      });
    }

    // Calculate route — runs with the selected transport mode directly.
    // The transport profile no longer lives in the header — it's chosen at
    // Calculate time (or derived from the header Activity). Clicking Calculate
    // runs with the current profile (activity default / last explicit choice).
    var calcBtn = _slotEl ? _slotEl.querySelector('#mp-calc-route-footer-btn') : null;
    if (calcBtn) {
      calcBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _showTransportDialog(_slotEl);
      });
    }
    // Clear route footer button
    var clearFooterBtn = _slotEl ? _slotEl.querySelector('#mp-clear-route-footer-btn') : null;
    if (clearFooterBtn) {
      clearFooterBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (_hasUnsavedChanges()) {
          _confirmLeaveEdit(function () { _clearRoute(); });
        } else {
          _clearRoute();
        }
      });
    }
    // Footer actions intentionally have no separate "Edit route stops" CTA:
    // route stops are edited directly in the sidebar list. The footer only
    // exposes Calculate when no calculated geometry exists and Clear when it
    // does, so the two route-state actions never compete with the stop list.

    // Route-profile chooser — removed (transport dialog shown from calc button).

    // Editable route title (sidebar head) — commit on Enter/blur, re-render
    // refresh not needed since the value lives in the input/state.
    var titleInput = slotEl.querySelector('#mp-route-title-input');
    if (titleInput) {
      titleInput.addEventListener('input', function () {
        _routeTitle = titleInput.value;
      });
      titleInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); titleInput.blur(); }
      });
    }

    // Route activity picker — popover radiogroup. Now in the header toolbar
    // (moved out of the collapsed Details bar, user request), so it binds via
    // _bindPopover + the CURRENT header root — this resolves the relocated
    // sheet head when the map owns it, keeping the pill live after the move.
    _bindPopover(slotEl, 'mp-activity-wrap', 'mp-activity-pill', 'mp-activity-popover', null);
    var headRoot = _headerRoot() || slotEl;
    var actItems = headRoot.querySelectorAll('#mp-activity-popover .mp-transport-item[data-map-activity]');
    for (var ai = 0; ai < actItems.length; ai++) {
      (function (el) {
        el.addEventListener('click', function () {
          var val = el.getAttribute('data-map-activity') || 'hiking';
          var popover = headRoot.querySelector('#mp-activity-popover');
          if (popover) popover.hidden = true;
          var pill = headRoot.querySelector('#mp-activity-pill');
          if (pill) pill.setAttribute('aria-expanded', 'false');
          _routeActivity = val;
          var lbl = headRoot.querySelector('#mp-activity-pill-label');
          if (lbl) lbl.textContent = _activityPillLabel();
          // The route profile follows the chosen activity when Calculate runs
          // (_currentTransport derives it), so nothing else is refreshed here.
        });
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
        });
      })(actItems[ai]);
    }
    // Route export lives in the header More menu (`export-route`) — there is no
    // separate sidebar export button in the v2 sidebar.

    // Clear route — removes route polyline + hides route-dependent UI
    var clearBtn = slotEl.querySelector('#mp-clear-route-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', function (e) {
        e.stopPropagation();  // don't toggle route-details collapse
        if (_hasUnsavedChanges()) {
          _confirmLeaveEdit(function () { _clearRoute(); });
        } else {
          _clearRoute();
        }
      });
    }

    // ── Persist the current waypoints to SavedRoutesPanel ──
    // Returns the saved route id (or null). Extracted so the primary CTA
    // (Save/Update) and the secondary "Save & plan trip" share one path.
    function _persistRoute() {
      if (_panelState.waypoints.length < 2) {
        _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to create a trip'), 'warn');
        return null;
      }
      if (!window.SavedRoutesPanel || typeof window.SavedRoutesPanel.saveRoute !== 'function') {
        return null;
      }
      // Parse numeric values from the stat display strings ("12.4 km",
      // "+840 m", "5h 20m") — shared with the export dialog's summary.
      var _stats = _displayedRouteStats();
      var distance = _stats.distance;
      var ascent = _stats.ascent;
      var duration = _stats.duration;
      // The route profile saved to the route: the last explicit/derived
      // transport (the calc-time chooser or the activity default) — a saved
      // route remembers how it was (or is meant to be) routed.
      var transport = _currentTransport();
      // Activity: the header picker's explicit choice wins; otherwise fall
      // back to the transport-derived default (walk→hiking, cycle→cycling, …).
      var activity = _effectiveActivity();
      // Real elevation at save time (user request): when the ORS geometry
      // with elevation is cached, re-attach it to the waypoints being
      // saved. _pushElevationData usually does this when the route lands,
      // but this covers waypoints added or changed after the elevation
      // response — so stored routes carry real per-waypoint elevation
      // whenever it was available. (Saving BEFORE the response lands still
      // saves without elevation; closing that race needs an await/refetch.)
      if (_routeElevCoords) {
        _attachWaypointElevation(_panelState.waypoints, _routeElevCoords);
      }
      var _saved = window.SavedRoutesPanel.saveRoute({
        // Override contract: when this map was opened to EDIT a saved
        // route, carry its id so saveRoute overwrites by id (preserving
        // createdAt) instead of creating a duplicate. name falls back to
        // the preserved route name before the generated origin → dest.
        id: _editRouteId || undefined,
        // An edited saved route keeps its title unless the user explicitly
        // changes it in the map editor. Do not let a newly geocoded waypoint
        // name silently overwrite the saved title on Enter/save. The editable
        // sidebar title input (when used) wins over all derived names.
        name: (_routeTitle && _routeTitle.trim())
          ? _routeTitle.trim()
          : (_editRouteId
            ? (_editRouteName || _geocodedName || (_panelState.waypoints[0].name || 'Waypoint 1') + ' → ' + (_panelState.waypoints[_panelState.waypoints.length - 1].name || 'Destination'))
            : (_geocodedName || (_panelState.waypoints[0].name || 'Waypoint 1') + ' → ' + (_panelState.waypoints[_panelState.waypoints.length - 1].name || 'Destination'))),
        waypoints: _panelState.waypoints,
        distance: distance,
        duration: duration,
        ascent: ascent,
        // RT-1: descent was computed by the stats renderer and then dropped on
        // save, so every consumer that displays it (AT Route card, designer
        // route details, elevation widgets) showed a permanent '—'.
        descent: _deriveRouteDescent(),
        transportMode: transport,
        activity: activity,
        routeFeature: _routeFeature || null
      });
      if (_saved && _saved.id) {
        // The save SUCCEEDED — adopt the persisted route as this panel's
        // baseline (user report: "saving a route still said discard
        // changes"). Without this the entry snapshot kept differing from
        // the live waypoints, so _hasUnsavedChanges() stayed true forever
        // and the close/beforeunload guard fired after a clean save. Also
        // switch into edit mode so a second save UPDATES this route instead
        // of silently creating a duplicate.
        _editRouteId = String(_saved.id);
        _newRouteMode = false;
        _editRouteName = _routeTitle || _editRouteName || _saved.name || '';
        _routeTitle = _routeTitle || _editRouteName || '';
        _originalWaypoints = _snapshotWaypoints(_panelState.waypoints);
        return String(_saved.id);
      }
      return null;
    }

    // Return to the Saved Routes panel after persisting (navigation-stack
    // aware: go back if drilled in from SavedRoutes, otherwise push it).
    function _landOnSavedRoutes(savedId) {
      var _insp = window.globalRightInspector;
      if (_insp && typeof _insp.canGoBack === 'function' && _insp.canGoBack()) {
        if (typeof _insp.goBack === 'function') _insp.goBack({ routeId: savedId });
      } else if (_insp && typeof _insp.mountPanel === 'function') {
        _insp.mountPanel('saved-routes', savedId ? { routeId: savedId } : null, { push: true });
      } else if (typeof window !== 'undefined' && typeof window.globalConfirmStartFreshTrip === 'function') {
        // Fallback (no inspector): preserve the legacy create-trip flow.
        window.globalConfirmStartFreshTrip();
      } else if (typeof window !== 'undefined' && typeof window.globalStartFreshTrip === 'function') {
        window.globalStartFreshTrip();
      }
    }

    // Create trip / Save Route / Update Route — the primary pinned CTA.
    var createBtn = slotEl.querySelector('#mp-create-trip-btn');
    if (createBtn) {
      createBtn.addEventListener('click', function () {
        var _savedId = _persistRoute();
        if (_savedId === null) return;
        _landOnSavedRoutes(_savedId);
        _toast(_t('panel.map.creating', 'Creating trip from route…'), 'success');
      });
    }

    // Save & plan trip — secondary action in edit mode: persists the edited
    // route, then opens the trip-designer flow with it (user request).
    var planBtn = slotEl.querySelector('#mp-save-plan-btn');
    if (planBtn) {
      planBtn.addEventListener('click', function () {
        var _savedId = _persistRoute();
        if (_savedId === null) return;
        _toast(_t('panel.map.savedPlan', 'Route saved — planning your trip…'), 'success');
        // Open the trip designer directly (mode flip) — the route is
        // persisted; the designer's route picker can load it by id.
        if (typeof window !== 'undefined' && typeof window.globalStartFreshTrip === 'function') {
          window.globalStartFreshTrip();
        } else if (typeof window !== 'undefined' && typeof window.globalConfirmStartFreshTrip === 'function') {
          window.globalConfirmStartFreshTrip();
        }
      });
    }
  }

  // ── ORS-key + demo explainer (shared by Calculate + the demo badge) ──
  function _hasOrsKey() {
    // Single source of truth is js/map-router.mjs (shared with the trip-map
    // router, audit F19). The inline read stays as the fallback for sandboxes
    // that mount the panel without the router module.
    var r = _mapRouter();
    if (r && typeof r.hasKey === 'function') return r.hasKey();
    var status = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
    return !!(status.openrouteservice && status.openrouteservice.configured);
  }
  function _openOrsDemoDialog(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    var d = (typeof window !== 'undefined') ? window.DemoDataDialog : null;
    if (d && typeof d.open === 'function') {
      try {
        d.open({
          providerKey: 'openrouteservice',
          titleKey: 'widget.demoData.dialog.title',
          titleFallback: 'Demo data',
          bodyKey: 'widget.demoData.dialog.body',
          bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock live data.',
          actionKey: 'widget.demoData.dialog.action.apiKey',
          actionFallback: 'Add API key'
        });
        return;
      } catch (_) { /* fall through to the Preferences modal */ }
    }
    if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
      try { window.globalOpenPreferencesModal('apikeys'); } catch (_) {}
    }
  }
  // ── Shared routing seams (js/map-router.mjs) ────────────────────
  // The router owns the key probe, the 2..50 coordinate cap, the
  // transport/activity → profile map, the missing-key policy and the
  // stale-response guard, so the Map panel and the MapView route mode can
  // never disagree again (audit F19/F22/F23/F25/F26). Each helper keeps a
  // small inline fallback so the panel still works in harnesses that load
  // it without the module.
  function _mapRouter() {
    return (typeof window !== 'undefined' && window.MapRouter) ? window.MapRouter : null;
  }
  function _routeGuard() {
    var r = _mapRouter();
    if (_routeGuardState) return _routeGuardState;
    if (r && typeof r.createGuard === 'function') {
      _routeGuardState = r.createGuard();
    } else {
      _routeGuardState = (function () {
        var cur = 0;
        return { begin: function () { cur += 1; return cur; }, isCurrent: function (id) { return id === cur; } };
      })();
    }
    return _routeGuardState;
  }
  function _routeProfile(mode) {
    var r = _mapRouter();
    if (r && typeof r.profileFor === 'function') return r.profileFor(mode, _effectiveActivity());
    var PROFILES = { walk: 'foot-hiking', cycle: 'cycling-regular', car: 'driving-car', bus: 'driving-car' };
    return PROFILES[mode] || 'foot-hiking';
  }
  function _routeCoordinateCapExceeded(count) {
    var r = _mapRouter();
    if (r && typeof r.exceedsCoordinateCap === 'function') return r.exceedsCoordinateCap(count);
    return count > 50;
  }
  function _routeCoordinateCap() {
    var r = _mapRouter();
    return (r && r.MAX_ROUTE_COORDINATES) || 50;
  }
  // "Too many route points (57) — the router accepts up to 50 waypoints."
  // The limit is named so the user can act on it (audit F22).
  function _tooManyPointsMessage(count) {
    var max = _routeCoordinateCap();
    return _t('panel.map.tooManyPoints',
      'Too many route points ({count}) — the router accepts up to {max} waypoints. Remove stops or split the route.')
      .replace('{count}', String(count)).replace('{max}', String(max));
  }
  function _routeErrorInfo(error) {
    var r = _mapRouter();
    if (r && typeof r.classifyError === 'function') return r.classifyError(error);
    var message = (error && error.message) ? String(error.message) : '';
    if (message.indexOf('PROVIDER_AUTH_FAILED') !== -1 || message.indexOf('Invalid') !== -1) {
      return { key: 'panel.map.badApiKey', fallback: 'Invalid ORS API key. Update it in Preferences → API Keys.', level: 'error' };
    }
    return { key: 'panel.map.routeError', fallback: 'Could not calculate route.', level: 'warn' };
  }
  // The dashed preview line is a route-shaped placeholder, never a route:
  // remove it as soon as a real route (or a cleared route) takes over.
  function _clearFallbackRouteLine() {
    try {
      var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
      if (_fallbackRouteLine && mi && typeof mi.removeLayer === 'function') mi.removeLayer(_fallbackRouteLine);
    } catch (_) { /* best-effort */ }
    _fallbackRouteLine = null;
  }
  // ONE missing-key behaviour, shared with MapView (audit F19): keep the
  // dashed preview between the endpoints and explain the key once per
  // session. No blocking dialog, no silent failure.
  function _applyMissingRoutingKey(opts) {
    var o = opts || {};
    var wps = _panelState.waypoints;
    var r = _mapRouter();
    _clearFallbackRouteLine();
    if (!r || typeof r.applyMissingKeyPolicy !== 'function') {
      if (!o.quiet) {
        _toast(_t('panel.map.needApiKey', 'Only the route line needs a key — add a free OpenRouteService key in Preferences → API Keys. The map, tiles and saved routes work without one.'), 'warn');
      }
      return;
    }
    var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
    var res = r.applyMissingKeyPolicy({
      map: mi,
      origin: wps[0],
      destination: wps[wps.length - 1],
      draw: !_readOnlyMode && !!mi && wps.length >= 2,
      quiet: !!o.quiet,
      notify: function (level, key, fallback) { _toast(_t(key, fallback), level); }
    });
    if (res && res.layer) _fallbackRouteLine = res.layer;
  }

  // Transport selection dialog — shown when the user clicks "Calculate Route".
  // Creates an inline overlay with transport options. Selecting one runs the
  // route calculation immediately.
  function _showTransportDialog(slotEl) {
    if (_panelState.waypoints.length < 2) {
      _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to calculate a route'), 'warn');
      return;
    }
    var cur = _currentTransport();
    var modes = ['walk', 'cycle', 'car', 'bus'];
    var h = '<div class="mp-transport-dialog-overlay" role="dialog" aria-label="' + _escM(_t('panel.map.chooseTransport', 'Choose transport')) + '">'
      + '<div class="mp-transport-dialog">'
      + '<div class="mp-transport-dialog-title">' + _escM(_t('panel.map.routeByLabel', 'Route by')) + '</div>'
      + '<div class="mp-transport-dialog-options">';
    for (var i = 0; i < modes.length; i++) {
      var m = modes[i];
      var isCur = m === cur;
      h += '<button type="button" class="mp-transport-dialog-opt' + (isCur ? ' active' : '') + '" data-transport="' + m + '">'
        + '<span class="mp-transport-dialog-ico" aria-hidden="true">' + (TRANSPORT_ICONS[m] || '🚶') + '</span>'
        + '<span class="mp-transport-dialog-label">' + _escM(TRANSPORT_LABELS[m] || m) + '</span>'
        + '</button>';
    }
    h += '</div>'
      + '<button type="button" class="mp-transport-dialog-cancel">' + _escM(_t('common.cancel', 'Cancel')) + '</button>'
      + '</div></div>';
    var host = slotEl || document.body;
    var wrap = document.createElement('div');
    wrap.innerHTML = h;
    var overlay = wrap.firstChild;
    host.appendChild(overlay);
    function _close() { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }
    overlay.querySelector('.mp-transport-dialog-cancel').addEventListener('click', _close);
    overlay.addEventListener('click', function (ev) { if (ev.target === overlay) _close(); });
    var optBtns = overlay.querySelectorAll('.mp-transport-dialog-opt');
    for (var j = 0; j < optBtns.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-transport') || 'walk';
          _close();
          // Remember the choice (the retired header "Route by" pill was the
          // only other writer of the persisted mode).
          _lastTransportMode = mode;
          _persistTransport(mode);
          _calculateRoute(mode);
        });
      })(optBtns[j]);
    }
  }

  // Shared calculate entry: waypoint-count + coordinate-cap + ORS-key checks,
  // then run the route with the given (or current) transport profile. Used by
  // the primary Calculate button AND the calc-time profile chooser (pick a
  // mode → run).
  function _attemptCalculate(e, mode) {
    if (_panelState.waypoints.length < 2) {
      _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to calculate a route'), 'warn');
      return;
    }
    // Over-cap: explain the limit instead of letting the server reject the
    // request with a generic failure (audit F22).
    if (_routeCoordinateCapExceeded(_panelState.waypoints.length)) {
      _toast(_tooManyPointsMessage(_panelState.waypoints.length), 'warn');
      return;
    }
    if (!_hasOrsKey()) {
      // Shared missing-key policy: dashed preview + one explanation (the
      // demo badge stays clickable for the guided "add API key" dialog).
      _applyMissingRoutingKey({ quiet: false });
      _updateStats();
      return;
    }
    _calculateRoute(mode || _currentTransport());
  }

  // ── Calculate real route via OpenRouteService ──
  // opts.quiet suppresses the progress/success toasts for the auto-route path
  // (the demo badge already explains the key requirement, and spamming
  // "Route ready!" on every waypoint drop would be noise). Failures always
  // speak up: the response is stamped with a guard id so only the newest
  // request may paint (audit F23), and the error taxonomy is shared with the
  // MapView router (audit F25).
  function _calculateRoute(mode, opts) {
    var wps = _panelState.waypoints;
    if (wps.length < 2) return;
    mode = mode || 'walk';
    opts = opts || {};

    // Route requests use the authenticated server adapter; the browser only
    // needs the status-only DTO to decide whether to offer the action.
    if (!_hasOrsKey()) {
      _applyMissingRoutingKey({ quiet: !!opts.quiet });
      _updateStats();
      return;
    }

    // Build coordinates in GeoJSON order [lon, lat] — only routing waypoints
    // participate in the ORS request. POI waypoints (water, camp, food, …)
    // are displayed on the map but excluded from route calculation.
    var coords = [];
    var routingIndices = [];
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i], i, wps.length)) {
        coords.push([wps[i].lon, wps[i].lat]);
        routingIndices.push(i);
      }
    }
    if (coords.length < 2) {
      if (!opts.quiet) _toast(_t('panel.map.needWaypoints', 'Add at least 2 route stops to calculate a route'), 'warn');
      _updateStats();
      return;
    }
    // The server adapter accepts at most _routeCoordinateCap() points, while
    // imports can hold far more. Name the limit rather than letting the
    // request bounce (audit F22).
    if (_routeCoordinateCapExceeded(coords.length)) {
      if (!opts.quiet) {
        _toast(_tooManyPointsMessage(coords.length), 'warn');
      } else if (!_routeCapNoticeShown) {
        _routeCapNoticeShown = true;
        _toast(_tooManyPointsMessage(coords.length), 'warn');
      }
      _updateStats();
      return;
    }

    if (!opts.quiet) _toast(_t('panel.map.calculating', 'Calculating route…'), 'info');
    _lastTransportMode = mode;  // remember transport mode for stats + details display

    var profile = _routeProfile(mode);
    var guard = _routeGuard();
    var guardId = guard.begin();

    // Call the authenticated provider adapter. The server owns the
    // credential and returns only route data.
    try {
      if (!window.API || typeof window.API.apiRequest !== 'function') throw new Error('Routing unavailable');
      window.API.apiRequest('/providers/openrouteservice/route', 'POST', {
        profile,
        coordinates: coords,
        elevation: true,
      }).then(function (response) {
        if (!guard.isCurrent(guardId)) return;  // a newer route request won
        var collection = response && response.route;
        var feat = collection && collection.features && collection.features[0];
        if (!feat) throw new Error('No route returned.');
        // Commit the calculated feature BEFORE rendering stats. The footer state
        // is derived from this marker, so Calculate must disappear as soon as
        // the routing response is accepted (not one render later).
        _routeFeature = feat;
        _drawRoutePolyline(feat);
        _updateStatsFromRoute(feat);
        _pushElevationData(feat);
        _renderRouteDetails();
        _updateFooterState();
        // Expand the Details panel so the user sees route metadata + elevation
        // immediately after calculation.
        if (_slotEl) {
          var detailsEl = _slotEl.querySelector('#mp-details');
          if (detailsEl && detailsEl.classList.contains('collapsed')) {
            detailsEl.classList.remove('collapsed');
            var dBtn = _slotEl.querySelector('#mp-details-collapse-btn');
            if (dBtn) dBtn.setAttribute('aria-expanded', 'true');
          }
        }
        if (!opts.quiet) _toast(_t('panel.map.routeReady', 'Route ready!'), 'success');
      }).catch(function (error) {
        if (!guard.isCurrent(guardId)) return;  // stale failure — ignore
        var info = _routeErrorInfo(error);
        _toast(_t(info.key, info.fallback), info.level || 'warn');
        _updateStats();
      });
    } catch (_) {
      if (guard.isCurrent(guardId)) {
        _toast(_t('panel.map.routeError', 'Could not calculate route.'), 'warn');
        _updateStats();
      }
    }
  }

  // ── Auto-route between waypoints (user request) ──
  // Waypoints alone are just markers; the path line only appeared after
  // pressing Calculate Route. Now any waypoint add/remove schedules a quiet
  // route calculation (debounced) so a real road/path polyline appears on its
  // own. Skips silently when no ORS key is configured (the demo badge already
  // explains it) and never auto-routes read-only/condensed previews.
  function _scheduleAutoRoute() {
    if (_readOnlyMode || _panelState.view === 'condensed') return;
    if (!_panelState.waypoints || _panelState.waypoints.length < 2) {
      if (_autoRouteTimer) { clearTimeout(_autoRouteTimer); _autoRouteTimer = null; }
      return;
    }
    if (typeof setTimeout !== 'function') return;  // test sandbox without timers
    if (_autoRouteTimer) clearTimeout(_autoRouteTimer);
    _autoRouteTimer = setTimeout(function () {
      _autoRouteTimer = null;
      if (_readOnlyMode || _panelState.view === 'condensed') return;
      if (!_panelState.waypoints || _panelState.waypoints.length < 2) return;
      if (!_slotEl) return;  // panel torn down while debouncing
      // Over the router's coordinate cap: say so once instead of failing
      // silently on every edit (audit F22).
      if (_routeCoordinateCapExceeded(_panelState.waypoints.length)) {
        if (!_routeCapNoticeShown) {
          _routeCapNoticeShown = true;
          _toast(_tooManyPointsMessage(_panelState.waypoints.length), 'warn');
        }
        return;
      }
      // No ORS key: keep the dashed preview line present (quiet — the demo
      // badge already explains the key). Never a silent no-op (audit F19).
      if (!_hasOrsKey()) {
        _applyMissingRoutingKey({ quiet: true });
        return;
      }
      _calculateRoute(_currentTransport(), { quiet: true });
    }, 900);
  }

  // Re-fit the map to the route content once the container has reached its
  // final size. Editing a saved route (routeFeature geometry) must keep the
  // view ON the route polyline (_mpRoute); a fresh draw / favourites viewer
  // fits the waypoint marker group (_mpWpGroup) instead. Includes the
  // invalidateSize so a fit measured against a stale container size is
  // corrected — invalidateSize alone re-renders tiles but never re-fits.
  function _fitMapToRoute() {
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || typeof mi.fitBounds !== 'function') return;
    try { if (typeof mi.invalidateSize === 'function') mi.invalidateSize(); } catch (_) {}
    var target = mi._mpRoute || mi._mpWpGroup;
    if (!target || typeof target.getBounds !== 'function') return;
    var pad = mi._mpRoute ? 40 : 30;
    try { mi.fitBounds(target.getBounds(), { padding: [pad, pad] }); } catch (_) {}
  }

  // ── Draw route polyline on the Leaflet map ──
  // Straight line through the current waypoints — the viewer's route when no
  // routed geometry exists. Mirrors _drawRoutePolyline's polyline creation
  // (shared builder + shared color) without the ORS step/elevation coupling.
  function _drawWaypointPolyline() {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet
        || !window.mapLeaflet.mapInstance) return;
    if (typeof window.mapLeaflet.createRoutePolyline !== 'function') return;
    var mi = window.mapLeaflet.mapInstance;
    var wps = _panelState.waypoints || [];
    var latlngs = [];
    for (var i = 0; i < wps.length; i++) {
      if (wps[i] && typeof wps[i].lat === 'number' && typeof wps[i].lon === 'number') {
        latlngs.push([wps[i].lat, wps[i].lon]);
      }
    }
    if (latlngs.length < 2) return;
    if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} }
    try {
      mi._mpRoute = window.mapLeaflet.createRoutePolyline(latlngs, { weight: 5 });
      if (mi._mpRoute && typeof mi._mpRoute.addTo === 'function') mi._mpRoute.addTo(mi);
    } catch (_) { mi._mpRoute = null; }
  }

  function _drawRoutePolyline(feature) {
    if (!window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    // A real route supersedes the dashed missing-key preview (audit F19).
    _clearFallbackRouteLine();
    // Remove previous route + step markers + dist markers if any
    if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} }
    if (mi._mpStepMarkers) { try { mi.removeLayer(mi._mpStepMarkers); } catch (_) {} }
    if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} }
    if (mi._mpStepTooltip) { try { mi.removeLayer(mi._mpStepTooltip); } catch (_) {} mi._mpStepTooltip = null; }
    var routeCoords = (feature.geometry && feature.geometry.coordinates) || [];
    var latlngs = window.mapLeaflet.routeCoordsToLatLngs(routeCoords);
    if (latlngs.length < 2) return;
    // Shared route polyline (mapLeaflet.js) — same styling as the SavedRoutesPanel preview.
    mi._mpRoute = window.mapLeaflet.createRoutePolyline(latlngs, { weight: 5 });
    if (!mi._mpRoute) return;
    mi._mpRoute.addTo(mi);
    // Boot-time fit runs while the fullscreen container may still be settling
    // at a stale/zero size, so the immediate fit can land off the route. The
    // staggered invalidateSize retries re-measure WITHOUT re-fitting, so a
    // settled re-fit once the container has settled guarantees the edit opens
    // zoomed to the route (user request: editing a route must fit after load).
    _fitMapToRoute();
    setTimeout(function () { if (mi) mi.invalidateSize(); }, 100);
    setTimeout(_fitMapToRoute, 500);

    // ── Distance markers every 1km along the route ──
    if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} }
    var distGroup = L.layerGroup();
    var cumDist = 0;
    var kmTarget = 1;
    for (var d = 1; d < latlngs.length; d++) {
      var segLen = _haversineKm(latlngs[d - 1][0], latlngs[d - 1][1], latlngs[d][0], latlngs[d][1]);
      cumDist += segLen;
      if (cumDist >= kmTarget) {
        var pct = 1 - (cumDist - kmTarget) / (segLen || 0.001);
        var mLat = latlngs[d][0] * pct + latlngs[d - 1][0] * (1 - pct);
        var mLon = latlngs[d][1] * pct + latlngs[d - 1][1] * (1 - pct);
        var dot = L.circleMarker([mLat, mLon], {
          radius: 4, fillColor: 'var(--mp-step, #fbbf24)', fillOpacity: 0.9,
          color: '#fff', weight: 1.5, opacity: 1,
          className: 'mp-dist-marker-dot'
        });
        // Tap/hover-only (user request): the distance chip used to sit pinned
        // over the map for every kilometre of the route.
        dot.bindTooltip(kmTarget + 'km', {
          permanent: false, direction: 'top', offset: [0, -2],
          className: 'mp-dist-marker'
        });
        distGroup.addLayer(dot);
        kmTarget++;
      }
    }
    distGroup.addTo(mi);
    mi._mpDistMarkers = distGroup;

    // ── Draw numbered step markers on the route (shared builder) ──
    var allSteps = window.mapLeaflet.flattenRouteSteps(feature);
    if (!allSteps.length) return;
    mi._mpStepMarkers = window.mapLeaflet.buildStepMarkers(routeCoords, allSteps, {});
    if (mi._mpStepMarkers) mi._mpStepMarkers.addTo(mi);

    // ── Map-to-chart hover: highlight elevation profile when hovering route ──
    // Compute cumulative distances for each route vertex so we can map latlng → chart X
    var cumDists = [0];
    for (var cd = 1; cd < latlngs.length; cd++) {
      cumDists.push(cumDists[cd - 1] + _haversineKm(latlngs[cd - 1][0], latlngs[cd - 1][1], latlngs[cd][0], latlngs[cd][1]));
    }
    var _routeTotalDist = cumDists[cumDists.length - 1] || 1;
    // Build a step-lookup: for each route vertex index, which step covers it
    var _stepLookup = new Array(latlngs.length);
    for (var sl = 0; sl < latlngs.length; sl++) _stepLookup[sl] = -1;
    for (var ss = 0; ss < allSteps.length; ss++) {
      var wp = allSteps[ss].way_points;
      if (!wp || wp.length < 2) continue;
      for (var wi = wp[0]; wi <= wp[1] && wi < latlngs.length; wi++) {
        _stepLookup[wi] = ss;
      }
    }
    // Nearest route vertex → index. Shared by the hover linkage and the
    // tap-to-show step label.
    function _nearestRouteIdx(latlng) {
      var bestIdx = 0, bestDist = Infinity;
      for (var ri = 0; ri < latlngs.length; ri++) {
        var d = _haversineKm(latlng.lat, latlng.lng, latlngs[ri][0], latlngs[ri][1]);
        if (d < bestDist) { bestDist = d; bestIdx = ri; }
      }
      return bestIdx;
    }
    // Shared step tooltip — tap/click-only (user request): a follow-the-cursor
    // label appeared just from moving the pointer across the route.
    var _stepTooltip = L.tooltip({ direction: 'top', offset: [0, -8], className: 'mp-route-step-tooltip', opacity: 0.92 });
    mi._mpStepTooltip = _stepTooltip;
    // Map → chart hover linkage (unchanged): hovering the route still
    // highlights the matching point on the elevation profile. No label here.
    mi._mpRoute.on('mousemove', function (e) {
      var bestIdx = _nearestRouteIdx(e.latlng);
      var routeDist = cumDists[bestIdx];
      var chartX = _elevVB.padX + (routeDist / _routeTotalDist) * (_elevVB.W - _elevVB.padX * 2);
      _showElevCursor(chartX, routeDist);
    });
    // Show the step label on tap/click. stopPropagation keeps the map's own
    // click handler (which drafts a waypoint) from firing on the same tap.
    mi._mpRoute.on('click', function (e) {
      L.DomEvent.stopPropagation(e);
      var stepIdx = _stepLookup[_nearestRouteIdx(e.latlng)];
      if (stepIdx < 0 || stepIdx >= allSteps.length) return;
      var stp = allSteps[stepIdx];
      var distM = stp.distance || 0;
      var distStr = distM >= 1000 ? (distM / 1000).toFixed(1) + ' km' : Math.round(distM) + ' m';
      _stepTooltip.setLatLng(e.latlng).setContent('<b>' + (stepIdx + 1) + '.</b> ' + (stp.instruction || 'Continue') + ' <span style="color:var(--text-secondary, #94a3b8);font-size:9px;">· ' + distStr + '</span>');
      if (!mi.hasLayer(_stepTooltip)) _stepTooltip.addTo(mi);
    });
    // A click anywhere else dismisses the label (touch devices fire no
    // mouseout). Wired once per map instance.
    if (!mi._mpStepTipDismissWired) {
      mi._mpStepTipDismissWired = true;
      mi.on('click', function () {
        if (mi._mpStepTooltip && mi.hasLayer(mi._mpStepTooltip)) mi.removeLayer(mi._mpStepTooltip);
      });
    }
    mi._mpRoute.on('mouseout', function () {
      _showElevCursor(-1, 0);
    });
  }

  /** Position the elevation chart cursor from an external caller (map route hover).
   *  chartX = SVG viewBox x-coordinate; pass -1 to hide. */
  function _showElevCursor(chartX, distKm) {
    if (!_slotEl) return;
    var cursor = _slotEl.querySelector('#mp-elev-cursor');
    var tipRect = _slotEl.querySelector('#mp-elev-tooltip');
    var tipText = _slotEl.querySelector('#mp-elev-tooltip-text');
    if (!cursor || !tipRect || !tipText) return;
    if (chartX < 0 || !isFinite(chartX)) {
      cursor.style.display = 'none';
      tipRect.style.display = 'none';
      tipText.style.display = 'none';
      return;
    }
    var W = _elevVB.W, H = _elevVB.H, padX = _elevVB.padX, padY = _elevVB.padY;
    var clampedX = Math.max(padX, Math.min(W - padX, chartX));
    cursor.setAttribute('x1', clampedX); cursor.setAttribute('x2', clampedX);
    cursor.setAttribute('y1', padY); cursor.setAttribute('y2', H - padY);
    cursor.style.display = '';
    var tipW = 70, tipH = 24;
    var tipX = clampedX - tipW / 2;
    if (tipX < 2) tipX = 2;
    if (tipX + tipW > W - 2) tipX = W - tipW - 2;
    tipRect.setAttribute('x', tipX); tipRect.setAttribute('y', 2);
    tipRect.setAttribute('width', tipW); tipRect.setAttribute('height', tipH);
    tipRect.style.display = '';
    tipText.setAttribute('x', tipX + tipW / 2);
    tipText.setAttribute('y', 18);
    tipText.textContent = distKm.toFixed(0) + ' km';
    tipText.style.display = '';
  }

  // ── Attach real elevation (m) to waypoints from ORS geometry coords ──
  // Each coord is a [lon, lat, elev] triplet; a waypoint inherits the
  // elevation of the closest geometry point (within 500 m — far enough to
  // absorb waypoint snapping, tight enough to never attach a foreign
  // peak). No-op when there is no elevation data, so waypoints keep no
  // fake values. Shared by _pushElevationData (route time) and
  // _persistRoute (save-time safety net for async races / late adds).
  function _attachWaypointElevation(wps, coords) {
    if (!wps || !coords || !coords.length) return;
    for (var w = 0; w < wps.length; w++) {
      var wp = wps[w];
      if (!wp) continue;
      var minDist = Infinity, bestElev = null;
      for (var c = 0; c < coords.length; c++) {
        if (!coords[c] || coords[c].length < 3) continue;
        var dLat = (wp.lat - coords[c][1]) * 111320;
        var dLon = (wp.lon - coords[c][0]) * 111320 * Math.cos(wp.lat * Math.PI / 180);
        var dist = Math.sqrt(dLat * dLat + dLon * dLon);
        if (dist < minDist) { minDist = dist; bestElev = coords[c][2]; }
      }
      if (bestElev != null && minDist < 500) wps[w].elev = Math.round(bestElev);
    }
  }

  // ── Push real elevation data from ORS geometry into waypoints ──
  function _pushElevationData(feature) {
    if (!_slotEl) return;
    var coords = (feature.geometry && feature.geometry.coordinates) || [];
    if (!coords.length || coords[0].length < 3) return;  // no elevation in response
    _routeElevCoords = coords;  // cache full geometry for detailed chart
    _attachWaypointElevation(_panelState.waypoints, coords);
    _evaluateElevationVisibility();
    _renderElevationChart();
  }

  // ── Render a powerful route elevation profile using all ORS geometry points ──
  function _renderElevationChart() {
    if (!_slotEl) return;
    var chartEl = _slotEl.querySelector('#mp-elevation-chart');
    if (!chartEl) return;
    var W = _elevVB.W, H = _elevVB.H, padX = _elevVB.padX, padY = _elevVB.padY;
    // Use full ORS geometry for a smooth, detailed profile
    var coords = _routeElevCoords;
    if (!coords || coords.length < 2) {
      // Fallback: use waypoint elevations. Fewer than two real values cannot
      // make a profile, so leave the honest empty state in place.
      if (!_hasElevationData()) return;
      var wps = _panelState.waypoints;
      var elevData = [];
      for (var i = 0; i < wps.length; i++) {
        if (wps[i] && typeof wps[i].elev === 'number') elevData.push(wps[i].elev);
      }
      var minE = Math.min.apply(null, elevData);
      var maxE = Math.max.apply(null, elevData);
      var range = maxE - minE || 1;
      var pts = '';
      for (var p = 0; p < elevData.length; p++) {
        var x = padX + (p / (elevData.length - 1)) * (W - padX * 2);
        var y = padY + (1 - (elevData[p] - minE) / range) * (H - padY * 2);
        pts += (p === 0 ? 'M' : 'L') + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' ';
      }
      var areaPath = pts + 'L ' + (W - padX) + ' ' + (H - padY) + ' L ' + padX + ' ' + (H - padY) + ' Z';
      var totalDist = 0;
      // Build cumDists matching elevData (only waypoints that HAVE elevation)
      var fbCumDists = [0];
      var fbTD = 0;
      for (var d = 0; d < wps.length - 1; d++) {
        fbTD += _haversineKm(wps[d].lat, wps[d].lon, wps[d+1].lat, wps[d+1].lon);
        if (wps[d+1] && typeof wps[d+1].elev === 'number') fbCumDists.push(fbTD);
      }
      totalDist = fbTD;
      var fbCoords = [];
      for (var fc = 0; fc < wps.length; fc++) fbCoords.push([wps[fc].lon, wps[fc].lat]);
      _buildElevSvg(chartEl, W, H, padX, padY, pts, areaPath, minE, maxE, range, totalDist, [], elevData, fbCumDists, fbCoords);
      return;
    }
    // ── Full geometry path ──
    // Compute cumulative distances and elevation range from all coords
    var cumDists = [0];
    var elevs = [coords[0][2]];
    var minE = coords[0][2], maxE = coords[0][2];
    for (var ci = 1; ci < coords.length; ci++) {
      if (coords[ci].length < 3) continue;
      cumDists.push(cumDists[cumDists.length - 1] + _haversineKm(coords[ci-1][1], coords[ci-1][0], coords[ci][1], coords[ci][0]));
      elevs.push(coords[ci][2]);
      if (coords[ci][2] < minE) minE = coords[ci][2];
      if (coords[ci][2] > maxE) maxE = coords[ci][2];
    }
    var totalDist = cumDists[cumDists.length - 1] || 1;
    var range = maxE - minE || 1;
    // Build smooth path from all geometry points
    var pts = '';
    for (var pc = 0; pc < cumDists.length; pc++) {
      var cx = padX + (cumDists[pc] / totalDist) * (W - padX * 2);
      var cy = padY + (1 - (elevs[pc] - minE) / range) * (H - padY * 2);
      pts += (pc === 0 ? 'M' : 'L') + ' ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' ';
    }
    var areaPath = pts + 'L ' + (W - padX) + ' ' + (H - padY) + ' L ' + padX + ' ' + (H - padY) + ' Z';
    // Waypoint positions on the profile (closest on route geometry → chart X)
    var wps = _panelState.waypoints;
    var wpMarkers = [];
    var wpColors = { origin: 'var(--success, #10b981)', dest: 'var(--mp-dest, #e67e22)' };
    for (var wi = 0; wi < wps.length; wi++) {
      var wp = wps[wi];
      var bestCi = 0, bestDist = Infinity;
      for (var wc = 0; wc < coords.length; wc++) {
        if (coords[wc].length < 3) continue;
        var d = _haversineKm(wp.lat, wp.lon, coords[wc][1], coords[wc][0]);
        if (d < bestDist) { bestDist = d; bestCi = wc; }
      }
      var wpx = padX + (cumDists[bestCi] / totalDist) * (W - padX * 2);
      var wpy = padY + (1 - (coords[bestCi][2] - minE) / range) * (H - padY * 2);
      var wpc = wpColors[wp.type] || 'var(--accent-blue, #3b82f6)';
      wpMarkers.push({ x: wpx, y: wpy, color: wpc, num: wi + 1 });
    }
    _buildElevSvg(chartEl, W, H, padX, padY, pts, areaPath, minE, maxE, range, totalDist, wpMarkers, elevs, cumDists, coords);
  }

  /** Build the final SVG markup and wire interactive hover.
   *  @param {number[]} elevs — elevation values for each geometry point
   *  @param {number[]} cumDists — cumulative distance (km) for each geometry point */
  function _buildElevSvg(chartEl, W, H, padX, padY, pts, areaPath, minE, maxE, range, totalDist, wpMarkers, elevs, cumDists, coords) {
    // ── Grid lines every 25% of elevation range ──
    var gridLines = '';
    var gridSteps = 4;
    for (var g = 0; g <= gridSteps; g++) {
      var gy = padY + (g / gridSteps) * (H - padY * 2);
      gridLines += '<line x1="' + padX + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padX) + '" y2="' + gy.toFixed(1) + '" stroke="rgba(255,255,255,0.05)" stroke-width="0.5"/>';
    }
    // ── Km markers every 1km (matching map distance markers) ──
    var kmMarkers = '';
    var kmStep = 1;
    for (var km = 0; km <= Math.floor(totalDist); km += kmStep) {
      var kx = padX + (km / totalDist) * (W - padX * 2);
      if (kx > W - padX) break;
      kmMarkers += '<line x1="' + kx.toFixed(1) + '" y1="' + padY + '" x2="' + kx.toFixed(1) + '" y2="' + (H - padY + 4) + '" stroke="rgba(255,255,255,0.06)" stroke-width="0.5"/>';
      kmMarkers += '<text x="' + kx.toFixed(0) + '" y="' + (H - 2) + '" fill="var(--text-tertiary, #64748b)" font-size="8" font-weight="700" text-anchor="middle" font-family="Sora,sans-serif">' + km + '</text>';
    }
    // ── Waypoint dots on the chart ──
    var wpDots = '';
    for (var w = 0; w < wpMarkers.length; w++) {
      var wm = wpMarkers[w];
      wpDots += '<circle cx="' + wm.x.toFixed(1) + '" cy="' + wm.y.toFixed(1) + '" r="4" fill="' + wm.color + '" stroke="#fff" stroke-width="1.5" class="mp-elev-wp-dot"/>';
      wpDots += '<text x="' + wm.x.toFixed(0) + '" y="' + (wm.y - 8) + '" fill="' + wm.color + '" font-size="9" font-weight="900" text-anchor="middle" font-family="Sora,sans-serif">' + wm.num + '</text>';
    }
    chartEl.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:100%;overflow:visible;" aria-label="' + _escM(_t('panel.map.elevationChartAria', 'Elevation profile chart')) + '" id="mp-elev-svg">'
      + '<defs><linearGradient id="mpElevLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="var(--accent, #06b6d4)"/><stop offset="100%" stop-color="var(--accent-blue, #3b82f6)"/></linearGradient>'
      + '<linearGradient id="mpElevArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent, #06b6d4)" stop-opacity="0.35"/><stop offset="100%" stop-color="var(--accent, #06b6d4)" stop-opacity="0.02"/></linearGradient></defs>'
      // Grid lines
      + gridLines + kmMarkers
      // Area fill + profile line
      + '<path d="' + areaPath + '" fill="url(#mpElevArea)"/>'
      + '<path d="' + pts + '" fill="none" stroke="url(#mpElevLine)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
      // Waypoint markers
      + wpDots
      // Min/max elevation labels
      + '<text x="' + padX + '" y="12" fill="var(--text-secondary, #94a3b8)" font-size="9" font-weight="700" font-family="Sora,sans-serif">' + Math.round(minE).toLocaleString() + 'm</text>'
      + '<text x="' + (W - padX) + '" y="12" fill="var(--text-secondary, #94a3b8)" font-size="9" font-weight="700" font-family="Sora,sans-serif" text-anchor="end">' + Math.round(maxE).toLocaleString() + 'm</text>'
      // Total distance label
      + '<text x="' + (W / 2) + '" y="' + (H - 2) + '" fill="var(--accent, #06b6d4)" font-size="9" font-weight="800" text-anchor="middle" font-family="Sora,sans-serif">' + totalDist.toFixed(0) + ' km</text>'
      // Interactive cursor line + tooltip (hidden initially)
      + '<line x1="0" y1="' + padY + '" x2="0" y2="' + (H - padY) + '" class="mp-elev-cursor" id="mp-elev-cursor" style="display:none;"/>'
      + '<rect x="0" y="0" width="0" height="0" class="mp-elev-tooltip" id="mp-elev-tooltip" style="display:none;"/>'
      + '<text x="0" y="0" class="mp-elev-tooltip-text" id="mp-elev-tooltip-text" style="display:none;"></text></svg>';
    // Wire interactive hover
    _wireElevHover(chartEl, W, H, padX, padY, elevs, cumDists, minE, range, totalDist, coords);
  }

  /** Wire the mousemove hover interaction on the elevation SVG.
   *  Also places a pulsing dot on the Leaflet map at the hovered route position
   *  so the user can visually correlate the elevation profile with the map route. */
  function _wireElevHover(chartEl, W, H, padX, padY, elevs, cumDists, minE, range, totalDist, coords) {
    setTimeout(function () {
      var svg = chartEl.querySelector('#mp-elev-svg');
      var cursor = chartEl.querySelector('#mp-elev-cursor');
      var tipRect = chartEl.querySelector('#mp-elev-tooltip');
      var tipText = chartEl.querySelector('#mp-elev-tooltip-text');
      if (!svg || !cursor || !tipRect || !tipText) return;
      var L = window.L;
      var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
      // Shared bracket-interpolation helper (used by mousemove + click handlers)
      function _bracket(frac) {
        var interpDist = frac * totalDist;
        var bi = 0, t = 0, lat, lon, elev;
        if (elevs && cumDists && cumDists.length > 1) {
          for (; bi < cumDists.length - 1; bi++) {
            if (cumDists[bi] / totalDist >= frac) break;
          }
          bi = Math.max(0, Math.min(bi, cumDists.length - 2));
          if (bi > 0 && cumDists[bi] / totalDist >= frac && cumDists[bi - 1] / totalDist < frac) bi = bi - 1;
          t = totalDist > 0 ? (interpDist - cumDists[bi]) / Math.max(0.001, cumDists[bi + 1] - cumDists[bi]) : 0;
          if (t < 0) t = 0; if (t > 1) t = 1;
          elev = elevs[bi] + t * (elevs[bi + 1] - elevs[bi]);
          if (coords && coords.length > bi + 1) {
            lat = coords[bi][1] + t * (coords[bi + 1][1] - coords[bi][1]);
            lon = coords[bi][0] + t * (coords[bi + 1][0] - coords[bi][0]);
          }
        }
        return { bi: bi, t: t, lat: lat, lon: lon, elev: elev, dist: interpDist };
      }

      svg.addEventListener('mousemove', function (e) {
        var pt = svg.createSVGPoint();
        pt.x = e.clientX; pt.y = e.clientY;
        var svgPt = pt.matrixTransform(svg.getScreenCTM().inverse());
        var mx = svgPt.x;
        if (mx < padX || mx > W - padX) { cursor.style.display = 'none'; tipRect.style.display = 'none'; tipText.style.display = 'none'; _hideMapElevMarker(); return; }
        var frac = (mx - padX) / (W - padX * 2);
        var bp = _bracket(frac);
        var interpElev = typeof bp.elev === 'number' ? bp.elev : (minE + frac * range);
        var interpDist = bp.dist;
        if (mi && L && typeof bp.lat === 'number') _showMapElevMarker(mi, L, bp.lat, bp.lon);
        var interpY = padY + (1 - (interpElev - minE) / Math.max(1, range)) * (H - padY * 2);
        cursor.setAttribute('x1', mx); cursor.setAttribute('x2', mx);
        cursor.setAttribute('y1', padY); cursor.setAttribute('y2', H - padY);
        cursor.style.display = '';
        var tipW = 80, tipH = 24;
        var tipX = mx - tipW / 2;
        if (tipX < 2) tipX = 2;
        if (tipX + tipW > W - 2) tipX = W - tipW - 2;
        var tipY = interpY - tipH - 8;
        if (tipY < 2) tipY = interpY + 8;
        tipRect.setAttribute('x', tipX); tipRect.setAttribute('y', tipY);
        tipRect.setAttribute('width', tipW); tipRect.setAttribute('height', tipH);
        tipRect.style.display = '';
        tipText.setAttribute('x', tipX + tipW / 2);
        tipText.setAttribute('y', tipY + 16);
        tipText.textContent = interpDist.toFixed(1) + ' km  \u00b7  ' + Math.round(interpElev).toLocaleString() + 'm';
        tipText.style.display = '';
      });
      svg.addEventListener('click', function (e) {
        if (!mi || !L) return;
        var pt = svg.createSVGPoint();
        pt.x = e.clientX; pt.y = e.clientY;
        var svgPt = pt.matrixTransform(svg.getScreenCTM().inverse());
        var mx = svgPt.x;
        if (mx < padX || mx > W - padX) return;
        var bp = _bracket((mx - padX) / (W - padX * 2));
        if (typeof bp.lat === 'number' && typeof bp.lon === 'number') {
          mi.flyTo([bp.lat, bp.lon], Math.max(mi.getZoom(), 13), { duration: 0.6 });
        }
      });
      svg.addEventListener('mouseleave', function () {
        cursor.style.display = 'none';
        tipRect.style.display = 'none';
        tipText.style.display = 'none';
        _hideMapElevMarker();
      });
    }, 20);
  }

  /** Show a pulsing dot on the Leaflet map at the given lat/lon. */
  function _showMapElevMarker(mi, L, lat, lon) {
    if (!mi || !L) return;
    if (mi._mpElevHoverMarker) {
      mi._mpElevHoverMarker.setLatLng([lat, lon]);
    } else {
      mi._mpElevHoverMarker = L.circleMarker([lat, lon], {
        radius: 8,
        color: 'var(--accent, #06b6d4)',
        fillColor: 'var(--accent, #06b6d4)',
        fillOpacity: 0.35,
        weight: 2,
        interactive: false,
        pane: 'markerPane',
        className: 'mp-elev-hover-pulse'
      }).addTo(mi);
    }
  }

  /** Hide/remove the map elevation hover marker. */
  function _hideMapElevMarker() {
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (mi && mi._mpElevHoverMarker) {
      mi.removeLayer(mi._mpElevHoverMarker);
      mi._mpElevHoverMarker = null;
    }
  }

  // ── Render route details panel (turn-by-turn steps from ORS) ──
  function _renderRouteDetails() {
    if (!_slotEl) return;
    var section = _slotEl.querySelector('#mp-route-details');
    var body = _slotEl.querySelector('#mp-route-details-body');
    if (!section || !body) return;
    if (!_routeFeature) { section.style.display = 'none'; _setRouteDependentVisible(false); return; }
    var modeLabel = _lastTransportMode ? ((TRANSPORT_ICONS[_lastTransportMode] || '🚶') + ' ' + (TRANSPORT_LABELS[_lastTransportMode] || 'Walk')) : '';
    // Update header to show transport mode
    var header = _slotEl.querySelector('#mp-route-details-header');
    if (header) {
      header.innerHTML = '📋 <span data-i18n="panel.map.routeDetails">Route Details</span>'
        + (modeLabel ? ' <span class="mp-route-details-mode">· ' + modeLabel + '</span>' : '')
        + '<span class="mp-route-details-chevron" aria-hidden="true">▼</span>';
      _applyI18n(header);
    }
    // Check if we have segments with steps
    var segments = (_routeFeature.properties && _routeFeature.properties.segments) || [];
    var allSteps = [];
    for (var s = 0; s < segments.length; s++) {
      var seg = segments[s];
      if (seg.steps && seg.steps.length) {
        for (var st = 0; st < seg.steps.length; st++) {
          allSteps.push(seg.steps[st]);
        }
      }
    }
    if (!allSteps.length) { section.style.display = 'none'; return; }
    section.style.display = '';
    _setRouteDependentVisible(true);
    // Get geometry coordinates for step position lookups
    var routeCoords = (_routeFeature.geometry && _routeFeature.geometry.coordinates) || [];
    // Build steps HTML — show first 8 steps max for brevity in sidebar
    var maxSteps = Math.min(allSteps.length, 8);
    var h = '';
    var totalDist = 0;
    // Numbered circle glyphs for steps 1–8
    var STEP_NUMS = ['①','②','③','④','⑤','⑥','⑦','⑧'];
    for (var i = 0; i < maxSteps; i++) {
      var step = allSteps[i];
      var distM = step.distance || 0;
      totalDist += distM;
      var distStr = distM < 1000 ? (Math.round(distM) + ' m') : ((distM / 1000).toFixed(1) + ' km');
      // Clean HTML entities from ORS instruction
      var instr = String(step.instruction || 'Continue').replace(/<[^>]*>/g, '');
      var icon = _routeStepIcon(step.type);
      // Resolve step coordinate: use way_points mid-index into route geometry
      var stepLat = 0, stepLon = 0;
      var wp = step.way_points;
      if (wp && wp.length >= 2 && routeCoords.length) {
        var midIdx = Math.floor((wp[0] + wp[1]) / 2);
        if (midIdx >= 0 && midIdx < routeCoords.length) {
          stepLon = routeCoords[midIdx][0];
          stepLat = routeCoords[midIdx][1];
        }
      }
      // Per-step forecast (Map sidebar v2 mockup): a 🌤️ button opens
      // OpenWeather for the step's own midpoint. The app fetches nothing —
      // the forecast is the provider's own page (same contract as the route
      // stop / POI rows), and stopPropagation keeps a forecast tap from also
      // flying the map to the step.
      var stepForecast = (stepLat || stepLon)
        ? '<button type="button" class="mp-step-forecast" tabindex="0"'
          + ' title="' + _escM(_t('panel.map.weatherForecast', 'Weather forecast')) + '"'
          + ' aria-label="' + _escM(_t('panel.map.weatherForecast', 'Weather forecast')) + '"'
          + ' data-step-forecast-lat="' + stepLat.toFixed(6) + '"'
          + ' data-step-forecast-lon="' + stepLon.toFixed(6) + '">' + ICO_WEATHER + '</button>'
        : '';
      h += '<div class="mp-route-step" role="button" tabindex="0"'
        + ' data-step-lat="' + stepLat.toFixed(6) + '" data-step-lon="' + stepLon.toFixed(6) + '"'
        + ' data-step-idx="' + i + '" title="' + _escM(_t('panel.map.viewOnMap', 'Click to view on map')) + '">'
        + '<span class="mp-route-step-num" aria-hidden="true">' + (STEP_NUMS[i] || (i + 1)) + '</span>'
        + '<span class="mp-route-step-icon" aria-hidden="true">' + icon + '</span>'
        + '<span class="mp-route-step-instr">' + _escM(instr) + '</span>'
        + '<span class="mp-route-step-dist">' + distStr + '</span>'
        + stepForecast
        + '</div>';
    }
    if (allSteps.length > maxSteps) {
      h += '<div class="mp-route-step more">'
        + '<span class="mp-route-step-num" aria-hidden="true">···</span>'
        + '<span class="mp-route-step-icon" aria-hidden="true">···</span>'
        + '<span class="mp-route-step-instr">+ ' + (allSteps.length - maxSteps) + ' more steps</span>'
        + '<span class="mp-route-step-dist">—</span>'
        + '</div>';
    }
    body.innerHTML = h;
    // Make steps clickable → center map on step location
    var stepEls = body.querySelectorAll('.mp-route-step[data-step-lat]');
    for (var se = 0; se < stepEls.length; se++) {
      (function (el) {
        el.addEventListener('click', function () {
          var lat = parseFloat(el.getAttribute('data-step-lat'));
          var lon = parseFloat(el.getAttribute('data-step-lon'));
          if (!isNaN(lat) && !isNaN(lon) && lat !== 0 && lon !== 0
            && window.mapLeaflet && window.mapLeaflet.mapInstance
            && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
            window.mapLeaflet.mapInstance.flyTo([lat, lon], 16, { duration: 0.5 });
          }
        });
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
        });
      })(stepEls[se]);
    }
    // Per-step forecast buttons → OpenWeather for the step's midpoint.
    var fcEls = body.querySelectorAll('.mp-step-forecast');
    for (var fc = 0; fc < fcEls.length; fc++) {
      fcEls[fc].addEventListener('click', function (e) {
        e.stopPropagation();
        _openWeather(parseFloat(this.getAttribute('data-step-forecast-lat')),
          parseFloat(this.getAttribute('data-step-forecast-lon')));
      });
    }
  }

  /** Map ORS step type (integer) to a Unicode icon. */
  function _routeStepIcon(type) {
    // ORS step types: 0=left, 1=right, 2=sharp-left, 3=sharp-right,
    // 4=slight-left, 5=slight-right, 6=straight, 7=enter-roundabout,
    // 8=leave-roundabout, 9=u-turn, 10=arrive, 11-14=depart/keep/ferry/etc.
    switch (type) {
      case 0: case 2: return '↰';   // left / sharp-left
      case 4: return '↖';          // slight-left
      case 1: case 3: return '↱';  // right / sharp-right
      case 5: return '↗';          // slight-right
      case 6: return '↑';          // straight
      case 7: case 8: return '⟳';  // roundabout
      case 9: return '↶';          // u-turn
      case 10: return '🏁';         // arrive
      default: return '→';
    }
  }

  // ── Update stats from real route response ──
  /** Format total seconds → human-readable "Xh Ym" or "Ym" string. */
  function _fmtDuration(totalSec) {
    var h = Math.floor(totalSec / 3600);
    var m = Math.round((totalSec % 3600) / 60);
    if (m === 60) { h++; m = 0; }
    return h > 0 ? (h + 'h ' + m + 'm') : (m + 'm');
  }

  // PR-TF.23 — distance/elevation formatting via the canonical window.Units
  // module (falls back to the historic metre-system strings). Delegated to the
  // shared RouteUiHelpers seam (god-file decoupling) with an inline fallback.
  function _fmtUnitDist(km) {
    var fx = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.fmtRouteDist) || function (d) {
      if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
        return window.Units.formatDistance(d, { inKm: true });
      }
      return d.toFixed(1) + ' km';
    };
    return fx(km);
  }
  function _fmtUnitElev(metres) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
      return window.Units.formatElevation(metres);
    }
    return metres.toLocaleString() + ' m';
  }

  /** Sum positive elevation deltas across geometry coords [lon,lat,elev]. */
  function _computeAscentFromCoords(feature) {
    var coords = (feature && feature.geometry && feature.geometry.coordinates) || _routeElevCoords;
    var fx = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.ascentFromCoords) || function (c) {
      if (!c || !c.length || c.length < 2) return 0;
      var total = 0;
      for (var ci = 1; ci < c.length; ci++) {
        if (c[ci].length < 3 || c[ci - 1].length < 3) continue;
        var dp = c[ci][2] - c[ci - 1][2];
        if (dp > 0) total += dp;
      }
      return Math.round(total);
    };
    return fx(coords);
  }

  // RT-1: mirror of _computeAscentFromCoords for the downhill half of the
  // profile. Shares RouteUiHelpers.descentFromCoords with every other surface
  // so the map stats, the saved record and the AT/designer cards agree.
  function _computeDescentFromCoords(feature) {
    var coords = (feature && feature.geometry && feature.geometry.coordinates) || _routeElevCoords;
    var fx = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.descentFromCoords) || function (c) {
      if (!c || !c.length || c.length < 2) return 0;
      var total = 0;
      for (var ci = 1; ci < c.length; ci++) {
        if (c[ci].length < 3 || c[ci - 1].length < 3) continue;
        var dp = c[ci - 1][2] - c[ci][2];
        if (dp > 0) total += dp;
      }
      return Math.round(total);
    };
    var v = fx(coords);
    return (typeof v === 'number' && isFinite(v) && v > 0) ? Math.round(v) : 0;
  }

  // RT-1: descent from whatever real elevation this panel has — the ORS
  // geometry cache first (full profile), else the per-waypoint elevations the
  // keyless Open-Meteo backfill fills in. Returns 0 when no elevation exists,
  // never a fabricated number. Module scope on purpose: both _updateStats and
  // the bindEvents-scoped _displayedRouteStats call it.
  function _deriveRouteDescent() {
    if (_routeElevCoords && _routeElevCoords.length >= 2) {
      var fromGeo = _computeDescentFromCoords(null);
      if (fromGeo > 0) return fromGeo;
    }
    var wps = _panelState.waypoints || [];
    var total = 0;
    for (var i = 1; i < wps.length; i++) {
      var a = wps[i - 1], b = wps[i];
      if (a && b && typeof a.elev === 'number' && typeof b.elev === 'number') {
        var drop = a.elev - b.elev;
        if (drop > 0) total += drop;
      }
    }
    return total > 0 ? Math.round(total) : 0;
  }

  function _updateStatsFromRoute(feature) {
    if (!_slotEl) return;
    var summary = feature.properties && feature.properties.summary;
    if (!summary) return;
    var kmNum = summary.distance / 1000;
    var durSec = Math.round(summary.duration || 0);
    var km = kmNum.toFixed(1);
    var durStr = _fmtDuration(durSec);
    var elevGain = Math.round(summary.ascent || _computeAscentFromCoords(feature) || 0);
    // RT-1: the ORS response carries the full 3D profile, so descent is real
    // here — record it with the ascent instead of discarding it.
    var elevLoss = _computeDescentFromCoords(feature);
    // F3: record the canonical numbers (km / m / sec) — what a save/export uses.
    _lastNumericStats = { distance: kmNum, ascent: elevGain, descent: elevLoss, duration: durSec };
    // The sidebar stats row is the only stats surface since the v2 sidebar
    // replaced the old #mp-stat-* details row.
    var distEl = _slotEl.querySelector('#mp-preview-dist');
    var elevEl = _slotEl.querySelector('#mp-preview-elev');
    var durEl = _slotEl.querySelector('#mp-preview-dur');
    // PR-TF.23: display distance + elevation per the user's unit preference.
    if (distEl) distEl.textContent = _fmtUnitDist(parseFloat(km));
    if (elevEl) elevEl.textContent = '+' + _fmtUnitElev(elevGain);
    if (durEl) durEl.textContent = '~' + durStr;
    // The footer CTA flips to Clear/Edit once a route exists, and the
    // transport mode is rendered in the Route Details header.
    _updateFooterState();
    // Warn if no elevation data came back from the server (neither ORS nor coords)
    if (!elevGain) {
      _toast(_t('panel.map.noElevation', 'No elevation data from server — ascent shown as estimate.'), 'info');
    }
    // Never fabricate per-waypoint elevation from a route SUM (F5): writing a
    // synthetic linear ramp here overwrote the real profile (and fed the
    // elevation readout, duration and the KML/JPG export path with invented
    // data). The real per-waypoint profile comes from ORS geometry via
    // _attachWaypointElevation/_pushElevationData, or — when nothing is known
    // yet — _evaluateElevationVisibility triggers the real elevation fetch.
    _evaluateElevationVisibility();
  }

  // ── Update stats from waypoints ──
  function _updateStats() {
    if (!_slotEl) return;
    var wps = _panelState.waypoints;
    // The sidebar stats row is the ONLY stats surface since the v2 sidebar
    // replaced the old #mp-stat-* details row. These ids must stay in lockstep
    // with the markup — for a while they silently wrote nowhere.
    var distEl = _slotEl.querySelector('#mp-preview-dist');
    var elevEl = _slotEl.querySelector('#mp-preview-elev');
    var durEl = _slotEl.querySelector('#mp-preview-dur');
    if (wps.length < 2) {
      if (distEl) distEl.textContent = '--';
      if (elevEl) elevEl.textContent = '+-- m';
      if (durEl) durEl.textContent = '-- hrs';
      // Hide route details when stats reset
      _routeFeature = null;
      _routeElevCoords = null;
      _lastNumericStats = null;
      _renderRouteDetails();
      _updateFooterState();
      return;
    }
    // Fewer than two waypoints disables the footer's Calculate CTA (the old
    // in-sidebar CTA owned that rule).
    _updateFooterState();
    // Prefer cached ORS route data when available
    if (_routeFeature) {
      _updateStatsFromRoute(_routeFeature);
      return;
    }
    // Editing a SAVED route: show its REAL stored stats (distance / ascent /
    // duration — same source the SavedRoutes preview reads) instead of a
    // straight-line estimate, so the map Details and the saved-route preview
    // agree. Only falls through to the estimate for a brand-new draw.
    var savedStats = _savedRouteStats();
    if (savedStats) {
      var sDistNum = parseFloat(savedStats.distance) || 0;
      var sAscentNum = Math.round(parseFloat(savedStats.ascent) || 0);
      var sDurNum = Math.round(parseFloat(savedStats.duration) || 0);
      // RT-1: a route saved before descent was persisted has no stored value —
      // derive it from the real elevation we have rather than reporting 0, so
      // re-saving an old route repairs the record instead of cementing the loss.
      var sDescentNum = (typeof savedStats.descent === 'number' && isFinite(savedStats.descent))
        ? Math.round(savedStats.descent) : _deriveRouteDescent();
      // F3: the stored route IS the canonical source here (already metric).
      _lastNumericStats = { distance: sDistNum, ascent: sAscentNum, descent: sDescentNum, duration: sDurNum };
      var sDist = _fmtUnitDist(sDistNum);
      var sAscent = '+' + _fmtUnitElev(sAscentNum);
      var sDur = _fmtDuration(sDurNum);
      if (distEl) distEl.textContent = sDist;
      if (elevEl) elevEl.textContent = sAscent;
      if (durEl) durEl.textContent = '~' + sDur;
      _evaluateElevationVisibility();
      return;
    }
    var totalDist = 0;
    for (var i = 0; i < wps.length - 1; i++) {
      totalDist += _haversineKm(wps[i].lat, wps[i].lon, wps[i + 1].lat, wps[i + 1].lon);
    }
    // Real stats from waypoint elevation (user request): when consecutive
    // waypoints carry elevation (auto-fetch / import / ORS geometry), use the
    // real gains instead of the flat x25 m/km estimate — and for WALKING,
    // adjust the duration through the shared gradient PaceEngine so uphill/
    // downhill shape is reflected, not just straight-line distance.
    var hasRealElev = false;
    var estAscent = Math.round(totalDist * 25);  // fallback stays flat
    var estDurSec = Math.round((totalDist / _transportSpeedKph(_currentTransport())) * 60 * 60);
    var estDur = _fmtDuration(estDurSec);
    var elevPts = _waypointElevPts(wps);
    // RT-1: descent is the same single pass as ascent — the elevation deltas
    // were already being read here and the downhill half was thrown away.
    var estDescent = 0;
    if (elevPts.length >= 2) {
      var ascent = 0;
      for (var ei = 1; ei < wps.length; ei++) {
        var ea = wps[ei - 1], eb = wps[ei];
        if (ea && eb && typeof ea.elev === 'number' && typeof eb.elev === 'number') {
          var gain = eb.elev - ea.elev;
          if (gain > 0) ascent += gain;
          else if (gain < 0) estDescent += (-gain);
        }
      }
      if (estDescent > 0) estDescent = Math.round(estDescent);
      if (ascent > 0) { estAscent = Math.round(ascent); hasRealElev = true; }
      // Walking + a real profile → gradient-adjusted duration (only when the
      // shared engine is available; never throws — fall back to flat).
      if (_currentTransport() === 'walk' && totalDist > 0
          && typeof window !== 'undefined' && window.PaceEngine
          && typeof window.PaceEngine.timeAtDistance === 'function') {
        try {
          var _ec = window.PaceEngine.timeAtDistance(elevPts, totalDist, totalDist, _walkBaseKph());
          if (_ec && isFinite(_ec.hours)) {
            estDurSec = Math.round(_ec.hours * 60 * 60);
            estDur = _fmtDuration(estDurSec);
          }
        } catch (_) { /* keep the flat estimate */ }
      }
    }
    // F3: record the estimate's canonical numbers (km / m / sec). The strings
    // below are display only and must never be parsed back into the record.
    // RT-1: descent rides along (real per-waypoint deltas, else the geometry).
    _lastNumericStats = {
      distance: totalDist,
      ascent: estAscent,
      descent: estDescent > 0 ? estDescent : _deriveRouteDescent(),
      duration: estDurSec
    };
    var distStr = totalDist < 1 ? (Math.round(totalDist * 1000) + ' m') : (totalDist.toFixed(0) + ' km');
    var ascentStr = (hasRealElev ? '+' : '+~') + estAscent.toLocaleString() + ' m';
    if (distEl) distEl.textContent = distStr;
    if (elevEl) elevEl.textContent = ascentStr;
    if (durEl) durEl.textContent = '~' + estDur;
    // Re-evaluate elevation visibility — hide section if elevation data disappeared
    _evaluateElevationVisibility();
  }

  // Look up the stored saved route being edited (by _editRouteId) so the map
  // can surface its real stats instead of a straight-line estimate. Reads the
  // SAME store the SavedRoutes preview populates, so both views agree. Returns
  // null when not editing a known route (fresh draw).
  function _savedRouteStats() {
    if (!_editRouteId) return null;
    if (typeof window === 'undefined' || !window.SavedRoutesPanel
      || typeof window.SavedRoutesPanel.getRoutes !== 'function') return null;
    try {
      var routes = window.SavedRoutesPanel.getRoutes() || [];
      for (var r = 0; r < routes.length; r++) {
        if (String(routes[r].id) === String(_editRouteId)) {
          var rt = routes[r];
          if (rt && rt.distance != null) return rt;  // has stored stats
        }
      }
    } catch (_) { /* store unavailable — fall through to estimate */ }
    return null;
  }

  // ── Elevation strip visibility (user request): ALWAYS visible (collapsed)
  // at the bottom of the full map view — never display:none. The strip is
  // only relevant to the full (non-readonly) view; readonly/condensed hide it
  // via CSS (.mp-readonly-mode .mp-details / condensed has no strip). When
  // real per-point elevation data is present the bar expands to the real
  // plot; without data it keeps the honest empty-state.
  function _evaluateElevationVisibility() {
    if (!_slotEl || _panelState.view !== 'full') return;
    var elevSec = _slotEl.querySelector('#mp-details');
    if (!elevSec) return;
    // Always visible in full view — never hide the strip.
    elevSec.style.display = '';
    // Keep the strip collapsed-by-default on first data arrival (markup has
    // the .collapsed class), but if the user already expanded it, leave their
    // state alone on subsequent stats updates.
    //
    // Fetch whenever ANY waypoint still lacks elevation — not only while
    // nothing is known yet. The old "no data at all" gate meant a route drawn
    // one waypoint at a time kept only the first pair's elevations (the second
    // fetch never fired), so the profile covered the first leg and the rest of
    // the route had no elevation at all. ORS geometry still wins when cached
    // (see the guard inside _fetchWaypointElevation).
    _fetchWaypointElevation();
  }

  // ── Auto-fetch per-waypoint elevation (Open-Meteo, keyless) ──
  // Freshly dropped / searched waypoints carry no elevation until a route is
  // calculated. Fetch real elevations so the profile renders immediately —
  // the full ORS geometry still takes over when the user calculates a route.
  // The request is INCREMENTAL: only the waypoints that still lack elevation
  // are sent, and each response is merged back onto the exact waypoint it was
  // requested for, so adding waypoints one at a time ends with a complete
  // profile instead of a truncated one.

  /** Stable map key for a coordinate (blocks are per-point, not per-index). */
  function _elevCoordKey(wp) {
    return String(wp.lat) + ',' + String(wp.lon);
  }

  /**
   * Waypoints that still need a real elevation: has finite lat/lon, no
   * numeric .elev, and is not currently backing off from a failed lookup.
   * Expired backoff entries are pruned here (this runs on every stats update).
   */
  function _waypointsMissingElevation(wps) {
    var out = [];
    var now = Date.now();
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
      if (typeof wp.elev === 'number' && isFinite(wp.elev)) continue;
      var key = _elevCoordKey(wp);
      var until = _elevBlockedUntil[key];
      if (until) {
        if (now < until) continue;   // still backing off
        delete _elevBlockedUntil[key];
      }
      out.push(wp);
    }
    return out;
  }

  function _blockElevationLookup(wp) {
    _elevBlockedUntil[_elevCoordKey(wp)] = Date.now() + ELEV_RETRY_MS;
  }

  function _fetchWaypointElevation() {
    if (!_slotEl || _panelState.view !== 'full') return;
    if (_readOnlyMode) return;
    var wps = _panelState.waypoints;
    if (!wps || wps.length < 2) return;      // no profile to draw from a lone point
    if (_routeElevCoords) return;            // real ORS geometry wins
    if (_elevFetchInflight) return;
    var missing = _waypointsMissingElevation(wps);
    if (!missing.length) return;
    var coords = [];
    for (var i = 0; i < missing.length; i++) coords.push([missing[i].lon, missing[i].lat]);
    if (typeof window === 'undefined' || !window.API || typeof window.API.apiRequest !== 'function') return;
    _elevFetchInflight = true;
    // Chunked through the shared router: the server adapter caps a request at
    // 50 coordinates, so a long imported track used to lose ALL elevations
    // (the whole call failed) — now only a genuinely failed chunk degrades to
    // gaps (audit F22).
    var r = _mapRouter();
    var request = (r && typeof r.fetchElevations === 'function')
      ? r.fetchElevations(coords)
      : window.API.apiRequest('/providers/elevation', 'POST', { coordinates: coords })
        .then(function (res) { return (res && res.elevations) || []; });
    request.then(function (elevs) {
      _elevFetchInflight = false;
      var applied = 0;
      for (var e = 0; e < missing.length; e++) {
        var v = elevs && elevs[e];
        if (typeof v === 'number' && Number.isFinite(v)) {
          missing[e].elev = Math.round(v);
          applied++;
        } else {
          // Provider could not resolve this point — back off instead of
          // re-asking on the very next stats update.
          _blockElevationLookup(missing[e]);
        }
      }
      if (!applied) return;  // nothing new: keep the honest empty/partial state
      // Recompute the canonical stats (ascent, and the gradient-adjusted
      // walking duration) from the real elevations that just landed, then
      // redraw the profile. _updateStats re-evaluates visibility itself, so a
      // backlog of still-missing points is picked up here too.
      _updateStats();
      _renderElevationChart();
    }).catch(function () {
      _elevFetchInflight = false;
      for (var b = 0; b < missing.length; b++) _blockElevationLookup(missing[b]);
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL EXPORT
     ═══════════════════════════════════════════════════════════════ */

  var MapPanel = {
    mount: mount,
    unmount: unmount,
    /** Always returns the CURRENT waypoints array (not a stale reference). */
    getWaypoints: function () { return _panelState.waypoints; },
    refresh: function (slotEl, props) {
      _mapInitialized = false;
      _geocodedName = '';
      if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
        try { window.MapService.close(); } catch (_) {}
      }
      mount(slotEl, props);
    },
    onModeChange: function () {
      if (window.mapLeaflet && window.mapLeaflet.mapInstance && typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
        setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 100);
        setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 300);
      }
    },
    getContent: function (props) {
      // Keep the modal fallback consistent with mounted panels: Favourite
      // callers can still request a simple viewer even if the inspector
      // bridge is temporarily unavailable. Rendering must not mutate the
      // persistent panel mode or waypoint state.
      var previousReadOnlyMode = _readOnlyMode;
      _readOnlyMode = !!(props && props.readOnly);
      var home = _mapPanelReadHome(props);
      var html = _panelState.view === 'full' ? _buildFullHtml(home) : _buildCondensedHtml(home);
      _readOnlyMode = previousReadOnlyMode;
      return html;
    },
    /** Public hook for MapView's right-click context menu. */
    addWaypoint: function (lat, lon, name) {
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview
      _clearPendingWaypoint();  // clear any pending draft
      var n = _panelState.waypoints.length;
      var type = n === 0 ? 'origin' : 'waypt';
      // Waypoint numbering must match the mp-wp-num badge (1-based list
      // position). Callers that pass an auto-generated 'Waypoint N' name
      // (e.g. the map right-click menu, which counts its OWN map markers —
      // often 0 when editing an existing route) would otherwise mislabel
      // the new row 'Waypoint 1'. Re-derive the number from the list.
      var autoName = /^Waypoint \d+$/i.test(String(name || ''));
      var wpName = autoName ? ('Waypoint ' + (n + 1)) : (name || _geocodedName || ('Waypoint ' + (n + 1)));
      if (!_canAddRoutingStop()) return;
      _panelState.waypoints.push({
        lat: lat, lon: lon,
        name: wpName,
        type: type,
        pointType: 'location'
      });
      if (_slotEl) {
        _renderWaypointList();
        _updateStats();
        _highlightWaypointSection();
      }
      _scheduleAutoRoute();
      _toast(_t('panel.map.waypointAdded', 'Waypoint added'), 'success');
    },
    /**
     * Move a routing stop to another position in the routing sequence (array
     * indices; the waypoint at `fromIdx` lands in the slot `toIdx` names).
     * Terminal stops — origin / destination, which are defined by position —
     * cannot be moved or displaced, so such a move returns false. Public
     * action: the sidebar's drag and its ↑/↓ keyboard reorder both call it.
     */
    reorderStop: function (fromIdx, toIdx) { return _reorderStop(fromIdx, toIdx); },
    /** Called by MapView's right-click context menu — removes a waypoint by index. */
    removeWaypoint: function (idx) {
      if (typeof idx !== 'number' || idx < 0 || idx >= _panelState.waypoints.length) return;
      if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview
      var wp = _panelState.waypoints[idx];
      var name = wp.name || ('Waypoint ' + (idx + 1));
      _panelState.waypoints.splice(idx, 1);
      if (_slotEl) {
        _renderWaypointList();
        _updateStats();
      }
      _scheduleAutoRoute();
      _toast('🗑️ ' + _t('panel.map.itemRemoved', '{name} removed').replace('{name}', _escM(name)), 'info');
    },
    /** Called by MapView's right-click context menu — opens the waypoint
     *  point-type picker (icon grid + custom) for the given index, mirroring
     *  the sidebar ⋮ "Set type" action (user request: "Edit type" in the
     *  map marker context menu, above Copy Coordinates). */
    editWaypointType: function (idx) {
      if (typeof idx !== 'number' || idx < 0 || idx >= _panelState.waypoints.length) return false;
      if (_readOnlyMode || _panelState.view === 'condensed') return false;  // read-only preview
      var wp = _panelState.waypoints[idx];
      var wrap = _slotEl ? _slotEl.querySelector('.mp-wp-ctx-wrap[data-wp-idx="' + idx + '"]') : null;
      if (!wrap) return false;
      var popover = wrap.querySelector('.mp-wp-ctx-popover');
      var btn = wrap.querySelector('.mp-wp-ctx-btn');
      if (!popover || !btn) return false;
      // Select + scroll the row, open its ⋮ popover, then swap to the type
      // picker sublevel (the same picker the sidebar "Set type" action uses).
      _selectWaypointInSidebar(idx);
      _wpTogglePopover(wrap, popover, btn, true);
      _wpRestoreMenuIfNeeded(popover);
      _wpShowTypeSubmenu(popover, wp, idx);
      return true;
    },
    /** Called by MapView's right-click context menu — clears the point type
     *  (and custom type) from the waypoint at the given index, dropping the
     *  icon marker back to the numbered badge. */
    clearWaypointType: function (idx) {
      if (typeof idx !== 'number' || idx < 0 || idx >= _panelState.waypoints.length) return false;
      if (_readOnlyMode || _panelState.view === 'condensed') return false;  // read-only preview
      var wp = _panelState.waypoints[idx];
      delete wp.pointType;
      delete wp.customPointType;
      if (_slotEl) {
        _renderWaypointList();
        _renderWaypointMarkers();
      }
      _toast('🏷️ ' + _t('panel.map.typeCleared', 'Waypoint type cleared'), 'info');
      return true;
    },
    /** Insert a waypoint at a specific list index (before the element at that
     *  position), re-rendering the list + markers + stats. Used by the Active
     *  Trip MAP panel to place name-only stops (forward-geocoded in the
     *  background) just before the trip's destination so route order and the
     *  destination marker stay correct. Purely additive to addWaypoint/remove. */
    insertWaypoint: function (index, lat, lon, name) {
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview — no edits
      var n = _panelState.waypoints.length;
      var at = (typeof index === 'number' && !isNaN(index)) ? Math.max(0, Math.min(index, n)) : n;
      var type = n === 0 ? 'origin' : 'waypt';  // never steals origin/dest from existing elements
      var autoName = /^Waypoint \d+$/i.test(String(name || ''));
      var wpName = autoName ? ('Waypoint ' + (n + 1)) : (name || _geocodedName || ('Waypoint ' + (n + 1)));
      _panelState.waypoints.splice(at, 0, { lat: lat, lon: lon, name: wpName, type: type, pointType: 'location' });
      if (_slotEl) {
        _renderWaypointList();
        _updateStats();
      }
      _scheduleAutoRoute();
      _toast(_t('panel.map.waypointAdded', 'Waypoint added'), 'success');
    },
    /** Called by MapView on map click in inline mode — sets a draft waypoint
     *  that the user can commit via the "+ Add Waypoint" button. */
    setPendingWaypoint: function (lat, lon) {
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (!_mounted) return;  // panel not active — don't draft on another panel's map
      if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview — no drafting
      // Remove previous pending marker from the Leaflet map
      _clearPendingMarker();
      _pendingWaypoint = { lat: lat, lon: lon };
      // Place a visual pending marker on the map
      _placePendingMarker(lat, lon);
      // Update the button to show active state with coords
      _updateAddWpBtn();
      // Toast: show selected coordinates
      _toast('📍 ' + lat.toFixed(5) + ', ' + lon.toFixed(5), 'info');
    }
  };

  // ── Pending waypoint helpers (called from setPendingWaypoint & addWpBtn) ──

  /** Place or replace a numbered pin marker on the Leaflet map. */
  function _placePendingMarker(lat, lon) {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    // Remove any existing pending marker
    _clearPendingMarker();
    var num = _panelState.waypoints.length + 1;
    mi._mpPendingMarker = L.marker([lat, lon], {
      icon: L.divIcon({
        html: '<div class="mp-pending-pin"><span class="mp-pending-pin-num">' + num + '</span><div class="mp-pending-pin-arrow"></div></div>',
        className: 'mp-pending-pin-wrap',
        iconSize: [32, 42],
        iconAnchor: [16, 42]
      })
    }).addTo(mi).bindTooltip('Tap "+ Add Waypoint" to commit', {
      direction: 'top', offset: [0, -22],
      className: 'mp-pending-tooltip'
    }).openTooltip();
  }

  /** Remove the pending marker from the map. */
  function _clearPendingMarker() {
    if (typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance) {
      var mi = window.mapLeaflet.mapInstance;
      if (mi._mpPendingMarker) { try { mi.removeLayer(mi._mpPendingMarker); } catch (_) {} mi._mpPendingMarker = null; }
    }
  }

  /** Clear pending state (marker + DOM). */
  function _clearPendingWaypoint() {
    _clearPendingMarker();
    _pendingWaypoint = null;
    _updateAddWpBtn();
  }

  /** Show or hide the route-dependent UI (stats, export btn, route details). */
  function _setRouteDependentVisible(show) {
    if (!_slotEl) return;
    var rdSection = _slotEl.querySelector('#mp-route-details');
    if (rdSection) {
      rdSection.style.display = show ? '' : 'none';
      if (!show) {
        rdSection.classList.add('collapsed');
        var rdBody = rdSection.querySelector('#mp-route-details-body');
        if (rdBody) rdBody.innerHTML = '';
      }
    }
  }

  /** A calculated route is the accepted route feature with usable geometry.
   *  Draft waypoints, estimates, fallback lines, and stale objects do not
   *  count: Calculate must remain available until the routing response has
   *  actually produced a route. */
  function _hasCalculatedRoute() {
    var feature = _routeFeature;
    var coords = feature && feature.geometry && feature.geometry.coordinates;
    return !!(feature && feature.geometry && Array.isArray(coords) && coords.length >= 2);
  }

  /** Update sidebar footer buttons based on route state. */
  function _updateFooterState() {
    if (!_slotEl) return;
    var hasRoute = _hasCalculatedRoute();
    var calcBtn = _slotEl.querySelector('#mp-calc-route-footer-btn');
    var clearBtn = _slotEl.querySelector('#mp-clear-route-footer-btn');
    if (calcBtn) {
      calcBtn.hidden = hasRoute;
      calcBtn.setAttribute('aria-hidden', String(hasRoute));
      // One owner for "can this route be calculated at all?" — the retired
      // in-sidebar CTA carried the same rule.
      calcBtn.disabled = _panelState.waypoints.length < 2;
    }
    if (clearBtn) {
      clearBtn.hidden = !hasRoute;
      clearBtn.setAttribute('aria-hidden', String(!hasRoute));
    }
  }

  /** Clear the calculated route — removes polyline, step markers, dist markers,
   *  hides route-dependent UI, resets calc button to no-route state, collapses
   *  and empties Route Details, and shows the Calculate Route CTA in the footer. */
  function _clearRoute() {
    _routeFeature = null;
    _lastTransportMode = '';
    if (_autoRouteTimer) { clearTimeout(_autoRouteTimer); _autoRouteTimer = null; }
    _clearFallbackRouteLine();
    // Clear all route layers from the Leaflet map
    if (typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance) {
      var mi = window.mapLeaflet.mapInstance;
      if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} mi._mpRoute = null; }
      if (mi._mpStepMarkers) { try { mi.removeLayer(mi._mpStepMarkers); } catch (_) {} mi._mpStepMarkers = null; }
      if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} mi._mpDistMarkers = null; }
      if (mi._mpStepTooltip) { try { mi.removeLayer(mi._mpStepTooltip); } catch (_) {} mi._mpStepTooltip = null; }
    }
    // Hide route-dependent UI, collapse and empty Route Details
    _renderRouteDetails();
    if (_slotEl) {
      var rdSection = _slotEl.querySelector('#mp-route-details');
      if (rdSection) {
        rdSection.classList.add('collapsed');
        var rdBody = rdSection.querySelector('#mp-route-details-body');
        if (rdBody) rdBody.innerHTML = '';
      }
      // Update footer to show the Calculate Route CTA
      _updateFooterState();
    }
    _toast(_t('panel.map.routeCleared', 'Route cleared'), 'info');
  }

  /** Remove waypoint markers from the Leaflet map. */
  function _clearWaypointMarkers() {
    if (_autoRouteTimer) { clearTimeout(_autoRouteTimer); _autoRouteTimer = null; }
    if (typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance) {
      var mi = window.mapLeaflet.mapInstance;
      if (mi._mpWpGroup) { try { mi.removeLayer(mi._mpWpGroup); } catch (_) {} mi._mpWpGroup = null; }
      if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} mi._mpRoute = null; }
      if (mi._mpStepMarkers) { try { mi.removeLayer(mi._mpStepMarkers); } catch (_) {} mi._mpStepMarkers = null; }
      if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} mi._mpDistMarkers = null; }
      if (mi._mpStepTooltip) { try { mi.removeLayer(mi._mpStepTooltip); } catch (_) {} mi._mpStepTooltip = null; }
    }
  }

  /** Briefly highlight the waypoints section + scroll it into view. */
  function _highlightWaypointSection() {
    if (!_slotEl) return;
    var list = _slotEl.querySelector('#mp-route-stops') || _slotEl.querySelector('#mp-poi-list');
    if (!list) return;
    // Flash blue accent border on the waypoint list
    list.classList.add('mp-stop-list-active');
    setTimeout(function () { if (list) list.classList.remove('mp-stop-list-active'); }, 1200);
    // Scroll the waypoint list into view inside the sidebar
    if (list.scrollIntoView) { list.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }

  /** Update the "+ Add Waypoint" button text + active class. */
  function _updateAddWpBtn() {
    if (!_slotEl) return;
    var routeBtn = _slotEl.querySelector('#mp-add-route-stop-btn');
    var poiBtn = _slotEl.querySelector('#mp-add-poi-btn');
    if (routeBtn) {
      // Ceiling reached → the button says so and stops accepting stops (the
      // click guard still runs, so a stale render can never slip one through).
      var atCap = _routingWaypointCount() >= ROUTING_WAYPOINT_HARD_CAP;
      routeBtn.disabled = atCap;
      routeBtn.setAttribute('aria-disabled', atCap ? 'true' : 'false');
      if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
        routeBtn.classList.add('active');
        var shortCoords = _pendingWaypoint.lat.toFixed(3) + ', ' + _pendingWaypoint.lon.toFixed(3);
        routeBtn.innerHTML = '<span aria-hidden="true">📍</span> ' + _t('panel.map.addSelected', 'Add Selected') + ' (' + shortCoords + ')';
      } else {
        routeBtn.classList.remove('active');
        routeBtn.textContent = _t('panel.map.addRouteStop', '＋ Add route stop');
      }
    }
    if (poiBtn) {
      poiBtn.classList.remove('active');
      poiBtn.textContent = _t('panel.map.addPoi', '＋ Add POI');
    }
  }

  if (typeof window !== 'undefined') {
    window.MapPanel = MapPanel;
  }
})();

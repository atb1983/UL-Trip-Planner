/**
 * MapWidget.mjs — dashboard location + mini-map preview.
 * ======================================================
 *
 * Shows a location with a compact Leaflet map preview and a Wikipedia
 * summary. The preview is drawn by the canonical private single-location seam
 * (window.mapLeaflet.renderLocationPreview / destroyLocationPreview), so this
 * card shares the basemap (the user's active tile), the location pin and the
 * teardown contract with every other preview instead of owning a map of its
 * own; map review and location editing stay with the dedicated map/location
 * panels.
 *
 * WHICH location (two mounts, one card):
 *   • Dashboard / gallery preview → the user's saved home base.
 *   • Active Trip (props.activeTripSummary) → the TRIP's current location, i.e.
 *     the first route waypoint with no check-in, read through
 *     window.atCurrentLocation() — the same pointer the AT hero band and the
 *     Waypoint Check-In widget use. Falls back to the home base when the trip
 *     carries no route geometry.
 *
 * The AT card deliberately does NOT write `user_location_info_cache`: that key
 * is the home card's single-entry cache, and the AT pointer moves as the user
 * checks in (WikiService already TTL-caches the lookup).
 *
 * Mount contract:
 *   window.mountMapWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountMapWidget(slotEl)      → clears slot + destroys map
 *   window.refreshMapWidget(slotEl)       → clears cache + re-mounts
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

import { WikiService } from '/js/services/WikiService.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';

  'use strict';

  var CACHE_KEY = 'user_location_info_cache';

  // ── CSS ──────────────────────────────────────────────────────

  var MAP_CSS = ''
    + '.dash-map-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    // Preview — generous height, rounded, cyan-tinted glow
    + '.dash-map-preview{position:relative;width:100%;height:200px;border-radius:var(--radius-lg,16px);overflow:hidden;border:1px solid rgba(255,255,255,0.1);background:#0b0f19;margin-bottom:10px;box-shadow:0 6px 20px rgba(0,0,0,0.4),inset 0 0 0 1px rgba(6,182,212,0.08);cursor:default;transition:box-shadow 0.2s ease}'
    + '.dash-map-preview:hover{box-shadow:0 8px 28px rgba(6,182,212,0.18),inset 0 0 0 1px rgba(6,182,212,0.22)}'
    + '.dash-map-preview .leaflet-container{background:#0b0f19!important;font-family:inherit}'
    + '.dash-map-preview .leaflet-control-zoom{display:none}'
    + '.dash-map-preview .leaflet-popup{font-family:Inter,sans-serif;font-size:11px}'
    // (The map-overlay veil + name chip were removed: the chip re-rendered the
    // place name directly above the card's own name line, so the same string
    // appeared twice. The name lives once, in normal text flow, below.)
    // No pin rule lives here: the marker is the canonical `.mapview-loc-pin`
    // drawn by renderLocationPreview, styled once in MapPanel.css (a shell
    // include). This card used to carry its own cyan dot + CSS tail and a
    // monogram inside it — a second pin vocabulary to keep in sync.
    // The meta block under the preview is ONE line (user request 2026-11:
    // reskin). The name and the coordinate pair used to stack as two
    // full-width rows, so the card spent two lines saying one place; they sit
    // side by side now, name first, pair as quiet punctuation — the same
    // strings, bound by the same data-bind hooks.
    + '.dash-map-loc{display:inline-block;font-family:var(--font-display,Sora,sans-serif);font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);line-height:1.35;vertical-align:baseline}'
    + '.dash-map-coords{display:inline-block;margin-left:8px;font-size:9.5px;font-weight:600;letter-spacing:0.2px;color:var(--text-secondary,#94a3b8);font-variant-numeric:tabular-nums;vertical-align:baseline}'
    + '.dash-map-summary{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin:3px 0 2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    + '.dash-map-empty{text-align:center;padding:14px 6px 8px}'
    + '.dash-map-empty-ico{width:52px;height:52px;margin:0 auto 10px;border-radius:16px;background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(59,130,246,0.1));border:1px solid rgba(6,182,212,0.3);display:flex;align-items:center;justify-content:center;font-size:24px;box-shadow:0 6px 20px rgba(6,182,212,0.15)}'
    + '.dash-map-empty-title{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:4px}'
    + '.dash-map-empty-desc{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin-bottom:12px;max-width:220px;margin-left:auto;margin-right:auto}'
    + '.dash-map-set-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:linear-gradient(135deg,#06b6d4,#0891b2);color:#f0feff;border:none;padding:9px 16px;border-radius:var(--radius-sm,8px);font-family:Sora,sans-serif;font-weight:800;font-size:10.5px;cursor:pointer;box-shadow:0 2px 10px rgba(6,182,212,0.3);transition:all 0.18s ease}'
    + '.dash-map-set-btn:hover{filter:brightness(1.1);transform:translateY(-1px);box-shadow:0 6px 18px rgba(6,182,212,0.4)}'
    + '.dash-map-set-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.widget-mini-preview .dash-map-preview{display:none}'
    + '[data-widget-state="mini"] .dash-map-preview{display:none!important}'
    // The mini row is a COMPACT one-liner. It used to carry its own padding
    // (`2px 2px 0 4px`) because the collapsed box's old interior was too tight
    // for the 28px chip — the icon bottom landed inside the clip edge (user
    // report: "the location icon appears cut off"). The box now states the
    // room it needs: 84px = 12 + 30 (header) + 30 (row) + 12, so a 28px chip
    // fits the row with 1px of slack and the row's padding is 0 like every
    // other card's. Contents only — the box belongs to the one rule in
    // src/styles/styles/_widgets.css.
    + '.dash-map-mini{display:flex;align-items:center;gap:8px;padding:0}'
    // Header divider (user request: "mini version, remove the header's
    // horizontal line"): this card is ONE continuous surface — the title row,
    // then the live map preview — so the global .w-h rule reads as a stray
    // line across it. Scoped to this widget AND to the expanded state: the
    // mini state already drops the divider (Styles.html) and owns that card's
    // zero margins, since the collapsed card is a fixed 84px box.
    + '.widget.dashboard-map-widget:not([data-widget-state="mini"]) .w-h{border-bottom:none;padding-bottom:0;margin-bottom:8px}'
    // User request: the populated map widget is tappable to open the
    // set-home panel — surface the affordance (pointer + gentle hover
    // lift on the preview card) and a visible focus ring for keyboard.
    + '.dashboard-map-widget.dash-map-widget--clickable{cursor:pointer}'
    + '.dashboard-map-widget.dash-map-widget--clickable:hover .dash-map-preview{border-color:rgba(6,182,212,0.35);box-shadow:0 8px 28px rgba(6,182,212,0.22),inset 0 0 0 1px rgba(6,182,212,0.3)}'
    + '.dashboard-map-widget.dash-map-widget--clickable:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;border-radius:6px}'
    + '.dash-map-mini-ico{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(59,130,246,0.1));border:1px solid rgba(6,182,212,0.3);display:flex;align-items:center;justify-content:center;font-size:14px;line-height:1;flex-shrink:0;box-shadow:0 4px 14px rgba(6,182,212,0.12)}'
    + '.dash-map-mini-body{flex:1;min-width:0}'
    + '.dash-map-mini-name{font-family:Sora,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.dash-map-mini-coords{font-size:8.5px;color:var(--text-secondary,#94a3b8);font-weight:700;letter-spacing:0.2px;margin-top:1px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // Live GPS indicator — shown when the active-trip card tracks the
    // device's real-time position (navigator.geolocation.watchPosition).
    + '.dash-map-live{position:absolute;top:8px;right:8px;z-index:10;display:flex;align-items:center;gap:5px;padding:3px 8px;border-radius:12px;background:rgba(6,182,212,0.92);backdrop-filter:blur(4px);font-size:9px;font-weight:800;color:#f0feff;letter-spacing:0.4px;text-transform:uppercase;box-shadow:0 2px 8px rgba(0,0,0,0.3);pointer-events:none}'
    + '.dash-map-live-dot{width:6px;height:6px;border-radius:50%;background:#fff;animation:dashMapLivePulse 1.5s ease-in-out infinite}'
    + '@keyframes dashMapLivePulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:0.5;transform:scale(0.7)}}'
    + '.dash-map-accuracy{position:absolute;top:8px;left:8px;z-index:10;padding:2px 6px;border-radius:8px;background:rgba(0,0,0,0.55);backdrop-filter:blur(3px);font-size:8px;color:var(--text-secondary,#94a3b8);font-weight:700;pointer-events:none}'
    + '@media (prefers-reduced-motion:reduce){.dash-map-live-dot{animation:none}.dash-map-set-btn,.dash-map-preview{transition:none!important}}';

  // ── Templates ────────────────────────────────────────────────

  // The header title names what the card is actually showing. On the Active
  // Trip that is the TRIP's current location (the shared check-in pointer),
  // never the user's home base — "My Location" there described the wrong
  // place, the same mismatch the value itself had before it followed the trip.
  function _titleFor(isActive) {
    return isActive
      ? { text: 'Current Location', key: 'widget.title.currentLocation' }
      : { text: 'Home base', key: 'location.homeBase' };
  }

  function _headerHtml(isActive) {
    var t = _titleFor(isActive);
    return window.BaseWidget.header('📍', t.text, null, { titleId: 'dash-map-title', i18nKey: t.key });
  }

  // Both templates are BUILT PER MOUNT, not frozen in module-level constants:
  // the title depends on what the card shows, and BaseWidget.header resolves
  // the i18n key while it builds the markup (a constant would also pin the
  // locale it read at module load, so a language switch never reached the
  // header).
  function emptyTemplate() {
    var h = _headerHtml(false);
    // Collapse preview must be a DIRECT child of the .widget wrapper — the
    // registry hides every other direct child in mini mode (the whole card
    // went blank because the empty state had no preview at all).
    var miniPreview = '<div class="widget-mini-preview dash-map-mini">'
      + '<div class="dash-map-mini-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg></div>'
      + '<div class="dash-map-mini-body">'
        + '<div class="dash-map-mini-name" data-i18n="widget.map.emptyTitle">No location set</div>'
        + '<div class="dash-map-mini-coords" data-i18n="widget.map.emptyDesc">Set home base for local info</div>'
      + '</div>'
    + '</div>';
    return '<style>' + MAP_CSS + '</style>'
      + window.BaseWidget.container(
        h + miniPreview +
        '<div class="dash-map-root">' +
          '<div class="dash-map-empty">' +
            '<div class="dash-map-empty-ico" aria-hidden="true">🌍</div>' +
            '<div class="dash-map-empty-title" data-i18n="widget.map.emptyTitle">No location set</div>' +
            '<div class="dash-map-empty-desc" data-i18n="widget.map.emptyDesc">Set your home base for local info and maps.</div>' +
            '<button id="dash-map-set-btn" type="button" class="ul-cta ul-cta--success" data-i18n="widget.map.setLocation">📍 Set Location</button>' +
          '</div>' +
        '</div>',
        'dashboard-map-widget empty',
        { labelledBy: 'dash-map-title' }
      );
  }

  function populatedTemplate(isActive) {
    var h = _headerHtml(isActive);

    var miniPreview = '<div class="widget-mini-preview dash-map-mini">'
      + '<div class="dash-map-mini-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg></div>'
      + '<div class="dash-map-mini-body">'
        + '<div class="dash-map-mini-name" data-bind="map-name">--</div>'
        + '<div class="dash-map-mini-coords" data-bind="map-coords">--</div>'
      + '</div>'
    + '</div>';

    // miniPreview is a DIRECT child of the .widget wrapper (registry hides
    // the other direct children in mini mode); the verbose body stays inside
    // .dash-map-root so collapse keeps header + mini row only.
    return '<style>' + MAP_CSS + '</style>'
      + window.BaseWidget.container(
        h + miniPreview +
        '<div class="dash-map-root">' +
          // The :role="img" aria-label is written at render time with the real
          // name + coordinates (see _renderPopulated) so assistive tech reads the
          // place, not a static English string.
          '<div class="dash-map-preview" id="dash-map-preview" role="img">' +
            (isActive ? '<div class="dash-map-live" data-bind="map-live" hidden><span class="dash-map-live-dot" aria-hidden="true"></span> ' + _esc(_wtext('widget.map.live', 'LIVE')) + '</div>' : '') +
            (isActive ? '<div class="dash-map-accuracy" data-bind="map-accuracy" hidden></div>' : '') +
          '</div>' +
          '<div class="dash-map-loc" data-bind="map-name">--</div>' +
          '<div class="dash-map-coords" data-bind="map-coords">--</div>' +
          '<div class="dash-map-summary" data-bind="map-summary"></div>' +
        '</div>',
        'dashboard-map-widget',
        { labelledBy: 'dash-map-title' }
      );
  }

  // ── Helpers ──────────────────────────────────────────────────

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _readHomeCoords() {
    if (typeof window === 'undefined' || !window.globalLocationStore) return null;
    try { return window.globalLocationStore.getHomeLocationFlat(); } catch (_) { return null; }
  }

  /**
   * Canonical location-label predicates live in GlobalLocationStore so this
   * widget, the topbar location badge and the set-location picker agree on
   * what counts as a place NAME. Guarded: a partial bridge (older bundle, a
   * test sandbox) must never break the card.
   */
  function _placeLabel(name) {
    var store = (typeof window !== 'undefined') ? window.globalLocationStore : null;
    if (store && typeof store.placeLabel === 'function') {
      try { return String(store.placeLabel(name) || ''); } catch (_) { /* fall through */ }
    }
    // No canonical predicate on the bridge: treat the name as a real one (the
    // pre-existing behaviour) rather than declaring every location nameless.
    return _stripName(name);
  }

  function _stripName(name) {
    var store = (typeof window !== 'undefined') ? window.globalLocationStore : null;
    if (store && typeof store.stripGeocoderFallbackName === 'function') {
      try { return String(store.stripGeocoderFallbackName(name) || ''); } catch (_) { /* fall through */ }
    }
    return String(name == null ? '' : name).trim();
  }

  /**
   * Coordinates of a route waypoint, tolerating both `lon` and `lng` spellings
   * (saved routes and designer drafts have historically carried either).
   * Returns null when the point has no usable pair.
   */
  function _wpCoords(wp) {
    if (!wp) return null;
    var lat = Number(wp.lat);
    var lon = Number(typeof wp.lon === 'number' ? wp.lon : wp.lng);
    if (!isFinite(lat) || !isFinite(lon)) return null;
    return { lat: lat, lon: lon };
  }

  /**
   * The trip's CURRENT location — the first route waypoint with no check-in,
   * i.e. the SAME pointer `window.atCurrentLocation()` hands the Active Trip
   * hero band and the Waypoint Check-In widget. This widget must never grow a
   * second "where am I" model.
   *
   * When every waypoint is checked in the pointer is null, so the last
   * waypoint stands in as where the trip finished. Returns null when the trip
   * carries no route geometry — the caller then keeps the home base.
   */
  function _readActiveLocation() {
    if (typeof window === 'undefined' || typeof window.atCurrentLocation !== 'function') return null;
    var draft = null;
    try {
      if (typeof window.atReadTripDraft === 'function') draft = window.atReadTripDraft();
    } catch (_) { draft = null; }
    var info = null;
    try { info = window.atCurrentLocation(draft); } catch (_) { return null; }
    if (!info) return null;
    var wp = info.current;
    if (!wp && info.complete && Array.isArray(info.waypoints)) {
      for (var i = info.waypoints.length - 1; i >= 0; i--) {
        if (_wpCoords(info.waypoints[i])) { wp = info.waypoints[i]; break; }
      }
    }
    var c = _wpCoords(wp);
    if (!c) return null;
    return { name: (wp && wp.name) ? String(wp.name) : '', lat: c.lat, lon: c.lon };
  }

  function _readCache() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      var raw = window.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) { return null; }
  }

  function _writeCache(data) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(data));
      }
    } catch (_) {}
  }

  function _clearCache() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(CACHE_KEY);
      }
    } catch (_) {}
  }

  function _fetchWikipedia(query) {
    if (!query || typeof window === 'undefined' || !WikiService) return Promise.resolve(null);
    return WikiService.getSummary(query);
  }

  // F27: this widget used to also request an Unsplash photo through the
  // keyed `searchUnsplash` RPC and cache it in `unsplashImage` — which
  // nothing ever renders (only the Wikipedia summary reaches the DOM). The
  // request made a keyless location card depend on a keyed provider (and a
  // failed fetch rejected the whole Promise.all, blanking the summary). The
  // card now performs exactly one keyless lookup; `unsplashImage` stays in
  // the cache shape for back-compat with previously written entries.
  // `persist` is false for the Active Trip card: `user_location_info_cache` is
  // the single-entry HOME card cache, and an AT card tracks a checkpoint that
  // changes as the user checks in. Letting it write would evict the home entry
  // on every AT mount (and the dashboard would then evict the AT one back) —
  // WikiService already TTL-caches the lookup, so skipping the write is free.
  function _fetchLocationData(locationName, persist) {
    // A label that is only its coordinates is not a place NAME, so there is no
    // article to look up: skip the request entirely. The card already paints
    // the coordinate pair as the honest label (_renderPopulated's
    // `labelIsCoords`), so a summary would never have had anything to add.
    // This is the caller-side half of the guard; WikiService enforces the same
    // rule for every other caller.
    if (!locationName || !_placeLabel(locationName)) return Promise.resolve(null);
    return _fetchWikipedia(locationName).then(function (wiki) {
      wiki = wiki || {};
      var cacheData = {
        locationName: locationName,
        wikiSummary: wiki.summary || '',
        wikiThumbnail: wiki.thumbnail || '',
        wikiUrl: wiki.url || '',
        unsplashImage: '',
        fetchedAt: Date.now()
      };
      if (persist !== false) _writeCache(cacheData);
      return cacheData;
    });
  }

  // ── GPS watch ───────────────────────────────────────────────

  /**
   * Subscribe to the shell GPS single source of truth (window.TripDialedGps).
   * Falls back to a direct navigator.geolocation watch only if the seam is
   * unavailable. The subscription is stored on slotEl for cleanup.
   */
  function _startGpsWatch(slotEl, onFix) {
    _stopGpsWatch(slotEl);
    var api = (typeof window !== 'undefined') ? window.TripDialedGps : null;
    if (api && typeof api.subscribe === 'function') {
      var lastKey = '';
      var unsub = api.subscribe(function (snap) {
        if (!snap || !Number.isFinite(snap.lat) || !Number.isFinite(snap.lon)) return;
        if (snap.status !== 'connected') return;
        var key = snap.lat.toFixed(6) + ',' + snap.lon.toFixed(6) + ',' + (snap.lastFixAt || 0);
        if (key === lastKey) return;
        lastKey = key;
        if (typeof onFix === 'function') {
          onFix({ lat: snap.lat, lon: snap.lon, accuracy: Number.isFinite(snap.accuracyM) ? snap.accuracyM : 0 });
        }
      });
      if (slotEl) slotEl._dashMapGpsUnsub = unsub;
      // Ensure the source is running when GPS is enabled and permission is
      // already granted (no prompt on mount; user can enable from GPS pill).
      try {
        var prefOn = typeof localStorage === 'undefined' || localStorage.getItem('td_gps_enabled') !== '0';
        if (prefOn && typeof api.start === 'function') {
          if (typeof navigator !== 'undefined' && navigator.permissions && navigator.permissions.query) {
            navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
              try { if (p && p.state === 'granted') api.start(); } catch (_) {}
            }).catch(function () {});
          }
        }
      } catch (_) { /* best-effort */ }
      return Promise.resolve(null);
    }
    // Defensive fallback: direct watch when seam missing.
    if (typeof navigator === 'undefined' || !navigator.geolocation
        || typeof navigator.geolocation.watchPosition !== 'function') {
      return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
      var resolved = false;
      var watchId = navigator.geolocation.watchPosition(
        function (pos) {
          var fix = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy };
          if (!resolved) { resolved = true; resolve(fix); }
          if (typeof onFix === 'function') onFix(fix);
        },
        function () { if (!resolved) { resolved = true; resolve(null); } },
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
      );
      if (slotEl) slotEl._dashMapGpsWatchId = watchId;
    });
  }

  function _stopGpsWatch(slotEl) {
    if (!slotEl) return;
    if (typeof slotEl._dashMapGpsUnsub === 'function') {
      try { slotEl._dashMapGpsUnsub(); } catch (_) {}
      slotEl._dashMapGpsUnsub = null;
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      var id = slotEl._dashMapGpsWatchId;
      if (typeof id === 'number') {
        try { navigator.geolocation.clearWatch(id); } catch (_) {}
      }
    }
    slotEl._dashMapGpsWatchId = null;
  }

  /**
   * Move the preview to a new position (GPS update) through the SAME seam the
   * initial draw used: renderLocationPreview updates its own marker + view in
   * place when the host already carries an instance, so the widget never
   * reaches into Leaflet handles of its own (and can never leave a second
   * marker behind).
   */
  function _moveMapMarker(containerEl, lat, lon) {
    if (!containerEl || typeof window === 'undefined') return;
    _renderPreview(containerEl, lat, lon);
  }

  // ── Preview map ──────────────────────────────────────────────

  /** The preview's fixed zoom — its own scope, one value (a preview is not
   *  interactive, so nothing can change it). */
  var DASH_MAP_ZOOM = 13;

  /**
   * Draw (or move) the preview through the canonical private single-location
   * seam: it owns Leaflet lazy-loading, the shared base layer for the user's
   * ACTIVE basemap, the canonical location pin, and the `_tdLeafletMap` /
   * `_tdLocationMarker` handles its own teardown removes.
   *
   * Why not a map of our own: this card used to build an `L.map` + a bespoke
   * `dash-map-pin` divIcon here, i.e. a second pin vocabulary AND a second
   * basemap call to keep in sync — the drift `renderLocationPreview` exists to
   * end (see docs/map-preview-consistency-audit-2026-09.md).
   *
   * No `label`: the host carries the accessible name (`role="img"` + the
   * aria-label with the place and the coordinates, written by the caller), and
   * the canonical pin is text-free by contract — a label here would announce
   * the place twice. `interactive: false` because this is a PASSIVE preview:
   * the whole card is one tap target that opens the location panel, so a pin
   * that offers a pointer cursor for nothing would be a small trap.
   */
  function _renderPreview(containerEl, lat, lon) {
    if (!containerEl || typeof window === 'undefined') return;
    var ml = window.mapLeaflet;
    if (!ml || typeof ml.renderLocationPreview !== 'function') return;
    ml.renderLocationPreview({
      host: containerEl,
      lat: lat,
      lon: lon,
      zoom: DASH_MAP_ZOOM,
      interactive: false,
      // NO RECORDED WALK ON THE DASHBOARD (user report 2026-11-29): this card
      // shows where the walker is, not where the active trip has been — a GPS
      // track here leaked the trip's movement onto a surface that never asked
      // for it. The seam removes a line an earlier render may have drawn.
      trail: false
    });
  }

  /**
   * Repair the preview when THIS widget is expanded again (WidgetRegistry
   * `onStateChange`).
   *
   * A state change is the one DETERMINISTIC moment the preview's host gains a
   * box, and it is the only signal that arrives whether or not the browser has
   * delivered a resize observation. The seam owns the actual repair
   * (`renderLocationPreview` re-measures its host and re-applies the stored
   * view) — this hook only says "now".
   *
   * Why it is needed on top of the seam's own observation: the collapsed card
   * hides the preview with `display:none` (MapWidget's CSS + the registry's
   * child marker), so a Leaflet instance that is created, or re-created by a
   * render, while the widget is collapsed is measured at a 0×0 box and draws a
   * cut-off map once the box returns. A LOCATION preview cannot recover on its
   * own the way the route previews can: they `fitBounds` on every render, which
   * re-derives the view from the live size, while this one `setView`s a fixed
   * centre/zoom into whatever size Leaflet cached.
   *
   * The collapsed half is a no-op: there is no box to measure, and the seam's
   * per-host check already treats "no box" as "nothing to repair" rather than
   * as a stale size.
   */
  function onMapWidgetStateChange(slotEl, newState) {
    if (!slotEl || newState === 'mini') return;
    var place = slotEl._dashMapPlace;
    if (!place || typeof place.lat !== 'number' || typeof place.lon !== 'number') return;
    var preview = slotEl.querySelector('#dash-map-preview');
    if (preview) _renderPreview(preview, place.lat, place.lon);
  }

  // ── Render helpers ───────────────────────────────────────────

  function setText(slotEl, bind, val) {
    var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
    for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
  }

  function _renderPopulated(slotEl, name, lat, lon, cache, loading, error, isActive) {
    var variant = isActive === true ? 'active' : 'home';
    // A refresh is not a re-mount. The card is refreshed several times while
    // the app boots (mount → cached place → server place → widget state), and
    // rewriting innerHTML each time throws away the preview host, so Leaflet
    // builds a new map and repaints every tile — the 3-4 visible flashes.
    // Same card shape in, same DOM out: only the bound values change.
    if (slotEl._dashMapVariant !== variant) {
      slotEl.innerHTML = populatedTemplate(isActive);
      slotEl._dashMapVariant = variant;
    }
    try { slotEl.classList.add('dash-map-widget--clickable'); } catch (_) {}
    if (!slotEl._dashMapFullWired) {
      slotEl._dashMapFullWired = true;
      slotEl.addEventListener('click', function (e) {
        if (!slotEl || !slotEl.classList || !slotEl.classList.contains('dash-map-widget--clickable')) return;
        var t = e && e.target;
        // Let inner interactive controls handle their own clicks.
        if (t && t.closest && t.closest('button, a, input, select, textarea, [role="button"]')) return;
        try {
          if (typeof window.globalOpenWidgetFullPanel === 'function') {
            window.globalOpenWidgetFullPanel('DashboardMap');
          }
        } catch (_) {}
      });
      slotEl.addEventListener('keydown', function (e) {
        if (!slotEl || !slotEl.classList || !slotEl.classList.contains('dash-map-widget--clickable')) return;
        if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
        var t = e.target;
        if (t && t.closest && t.closest('button, a, input, select, textarea, [role="button"]')) return;
        try { e.preventDefault(); } catch (_) {}
        try {
          if (typeof window.globalOpenWidgetFullPanel === 'function') {
            window.globalOpenWidgetFullPanel('DashboardMap');
          }
        } catch (_) {}
      });
    }
    if (typeof slotEl.setAttribute === 'function') {
      var hasTabIndex = typeof slotEl.hasAttribute === 'function'
        ? slotEl.hasAttribute('tabindex')
        : (typeof slotEl.getAttribute === 'function' && slotEl.getAttribute('tabindex') != null);
      if (!hasTabIndex) slotEl.setAttribute('tabindex', '0');
      slotEl.setAttribute('role', 'button');
      slotEl.setAttribute('aria-label', isActive
        ? _wtext('widget.map.openFullAriaActive', 'Open full map canvas for current trip location')
        : _wtext('widget.map.openFullAria', 'Open full map canvas'));
    }
    // Never surface the internal geocoder-fallback marker ("(no-server-geocoder)
    // 38.9838, -3.9305") — it is plumbing, not copy. When the marker is all
    // there is, the coordinate pair itself is the honest label, the same
    // convention the set-location picker uses.
    var displayName = _stripName(name);
    var labelIsCoords = !_placeLabel(name) && !!displayName;
    setText(slotEl, 'map-name', displayName);
    // Guard: a name-only home can carry null coords — show the name, never
    // crash on lat.toFixed (lat is null).
    var coordTxt = (typeof lat === 'number' && typeof lon === 'number')
      ? lat.toFixed(4) + '°, ' + lon.toFixed(4) + '°'
      : '';
    setText(slotEl, 'map-coords', coordTxt);

    var summaryEl = slotEl.querySelector('[data-bind="map-summary"]');
    if (summaryEl) {
      if (loading) {
        summaryEl.textContent = _wtext('widget.map.loadingLocation', 'Loading location info…');
      } else if (error) {
        summaryEl.textContent = error;
      } else if (cache && cache.wikiSummary) {
        var s = cache.wikiSummary;
        if (s.length > 120) s = s.substring(0, 120).replace(/\s+\S*$/, '') + '…';
        summaryEl.textContent = s;
      } else {
        summaryEl.textContent = '';
      }
    }

    var previewEl = slotEl.querySelector('#dash-map-preview');
    if (previewEl) {
      // role="img": the aria-label is the only place the place name and
      // coordinates reach assistive tech, so it carries the live values. The
      // prefix differs on the Active Trip (it describes the trip's current
      // location, not a saved home base).
      if (typeof previewEl.setAttribute === 'function') {
        var prefix = isActive
          ? _wtext('widget.map.previewAriaActive', 'Map preview of the current trip location')
          : _wtext('widget.map.previewAria', 'Map preview of your saved location');
        // A coordinate-fallback name already IS the coordinate pair, so the
        // coords must not be announced a second time after it.
        previewEl.setAttribute('aria-label',
          (coordTxt && !labelIsCoords) ? prefix + ': ' + displayName + ' — ' + coordTxt
            : prefix + ': ' + displayName);
      }
      if (!loading) _renderPreview(previewEl, lat, lon);
    }

    // Store current place for state-change repairs; widget tap opens the full
    // map canvas (same action as the map panel's "Open Full Map Canvas" CTA).
    slotEl._dashMapPlace = { name: name, lat: lat, lon: lon, active: isActive === true };
    slotEl._dashMapWiki = cache || null;

    slotEl.setAttribute('role', 'button');
    slotEl.setAttribute('tabindex', '0');
    slotEl.setAttribute('aria-label', isActive
      ? _wtext('widget.map.openFullAriaActive', 'Open full map canvas for current trip location')
      : _wtext('widget.map.openFullAria', 'Open full map canvas'));
    slotEl.classList.add('dash-map-widget--clickable');
  }

  function _openSetHome() {
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('set-location');
      } else if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('set-location');
      }
    } catch (_) { /* best-effort */ }
  }

  /**
   * Open the right panel for whatever this card is currently showing.
   *
   * Active Trip → the read-only `place-details` panel: the card names the
   * TRIP's current waypoint, so the "Set Home Location" editor would be
   * describing (and letting the user overwrite) a different place entirely.
   * The place this card already resolved travels with the call, so the panel
   * never re-fetches what is already on screen.
   *
   * Everywhere else → the home-base editor, unchanged.
   */
  function _openPlacePanel(slotEl) {
    var place = (slotEl && slotEl._dashMapPlace) || null;
    if (!place || !place.active) { _openSetHome(); return; }
    try {
      if (typeof window === 'undefined' || !window.globalRightInspector ||
          typeof window.globalRightInspector.mountPanel !== 'function') return;
      window.globalRightInspector.mountPanel('place-details', {
        viewOnly: true,
        name: place.name,
        lat: place.lat,
        lon: place.lon,
        wiki: (slotEl && slotEl._dashMapWiki) || null
      }, { push: true });
    } catch (_) { /* best-effort — the card stays a usable preview */ }
  }

  // Dynamic i18n (data-i18n only covers static markup): resolve the same flat
  // dict the shell walker uses, so runtime status text is translated too (F13).
  // Delegates to the ONE shared resolver in js/i18n-bridge.mjs, which reads
  // the app's persisted locale (localStorage.td_locale).
  function _wtext(key, fallback) {
    return resolveText(key, fallback);
  }

  // ── Mount ────────────────────────────────────────────────────

  function mountMapWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    // Where am I? On the Active Trip this card tracks the trip's check-in
    // pointer (the SAME one the AT hero band names) — the home base is where
    // the user lives, not where the trip is, and showing it on a live trip is
    // simply wrong. The AT entry point flags its mounts with activeTripSummary
    // (the same signal JournalWidget uses); a dashboard/gallery mount keeps the
    // home base, and a trip with no route geometry falls back to it too.
    var source = (props.activeTripSummary === true) ? _readActiveLocation() : null;
    var usingActive = !!source;

    // Home-base view must react to location changes (pick map / set location)
    // without requiring an app restart. Active-trip view tracks the trip, not home.
    if (typeof slotEl._dashMapLocUnsub === 'function') {
      try { slotEl._dashMapLocUnsub(); } catch (_) {}
      slotEl._dashMapLocUnsub = null;
    }
    if (!usingActive && typeof window !== 'undefined' && window.globalAppEventBus
        && typeof window.globalAppEventBus.on === 'function') {
      slotEl._dashMapLocUnsub = window.globalAppEventBus.on('location:changed', function () {
        try {
          if (!slotEl || !slotEl.parentNode) return;
          // If this instance became an active-trip view, don't clobber it with home.
          if (slotEl._dashMapPlace && slotEl._dashMapPlace.active === true) return;
          refreshMapWidget(slotEl, props);
        } catch (_) {}
      });
    }

    var home = usingActive ? null : _readHomeCoords();
    var coords = usingActive
      ? { lat: source.lat, lon: source.lon }
      : ((home && typeof home.lat === 'number' && typeof home.lon === 'number')
        ? { lat: home.lat, lon: home.lon } : null);
    var name = usingActive ? (source.name || '') : (home ? (home.name || '') : '');

    if (!coords || !name) {
      slotEl.innerHTML = emptyTemplate();
      slotEl._dashMapVariant = null;
      // F15: clear the populated branch's interactive affordances — without
      // this a re-mount into the empty state still announces as a button.
      // (_dashMapOpenHomeWired stays true so the delegated listeners are never
      // double-bound; they are no-ops in the empty state.)
      try { slotEl.classList.remove('dash-map-widget--clickable'); } catch (_) {}
      if (typeof slotEl.removeAttribute === 'function') {
        slotEl.removeAttribute('role');
        slotEl.removeAttribute('tabindex');
        slotEl.removeAttribute('aria-label');
      }
      if (slotEl.classList && typeof slotEl.classList.remove === 'function') {
        slotEl.classList.remove('dash-map-widget--clickable');
      }
      var setBtn = slotEl.querySelector('#dash-map-set-btn');
      if (setBtn && typeof window.globalShowPanel === 'function') {
        setBtn.addEventListener('click', function () {
          try { window.globalShowPanel('set-location'); } catch (_) {}
        });
      }
      return;
    }

    var lat = coords.lat;
    var lon = coords.lon;
    var cache = usingActive ? null : _readCache();
    // A coordinate-fallback label can never yield a summary, so it must not
    // put the card into the loading state either — otherwise every render
    // waits on a request that is never made. `_placeLabel` is the canonical
    // predicate (GlobalLocationStore) this widget already uses to decide the
    // name is not a real one.
    var canSummarize = !!_placeLabel(name);
    var needsFetch = canSummarize && (!cache || cache.locationName !== name);

    _renderPopulated(slotEl, name, lat, lon, cache, needsFetch && !cache, null, usingActive);

    // Active trip → start live GPS tracking. The initial render uses the
    // trip waypoint; GPS fixes update the marker + labels in-place.
    if (usingActive) {
      _startGpsWatch(slotEl, function _onGpsFix(fix) {
        if (!slotEl || !slotEl.parentNode) return;
        // Update the map marker to the live position.
        var preview = slotEl.querySelector('#dash-map-preview');
        if (preview) _moveMapMarker(preview, fix.lat, fix.lon);
        // Update the label text to show live coordinates.
        setText(slotEl, 'map-name', _wtext('widget.map.currentPosition', 'Current Position'));
        setText(slotEl, 'map-coords', fix.lat.toFixed(4) + '\u00b0, ' + fix.lon.toFixed(4) + '\u00b0');
        // Show the LIVE badge + accuracy ring.
        var liveEl = slotEl.querySelector('[data-bind="map-live"]');
        if (liveEl) liveEl.hidden = false;
        var accEl = slotEl.querySelector('[data-bind="map-accuracy"]');
        if (accEl) {
          accEl.hidden = false;
          accEl.textContent = '\u2248 ' + Math.round(fix.accuracy) + ' m';
        }
        // Update the accessible name.
        if (preview && typeof preview.setAttribute === 'function') {
          preview.setAttribute('aria-label', _wtext('widget.map.previewAriaActive', 'Map preview of the current trip location') + ': ' + fix.lat.toFixed(4) + ', ' + fix.lon.toFixed(4));
        }
      });
    }

    if (needsFetch) {
      if (!slotEl._dashMapFetchId) slotEl._dashMapFetchId = 0;
      var thisFetch = ++slotEl._dashMapFetchId;

      _fetchLocationData(name, !usingActive)
        .then(function (freshCache) {
          if (!slotEl || !slotEl.parentNode) return;
          if (slotEl._dashMapFetchId !== thisFetch) return;
          slotEl._dashMapWiki = freshCache;
          _renderPopulated(slotEl, name, lat, lon, freshCache, false, null, usingActive);
        })
        .catch(function () {
          if (!slotEl || !slotEl.parentNode) return;
          if (slotEl._dashMapFetchId !== thisFetch) return;
          _renderPopulated(slotEl, name, lat, lon, cache, false, _wtext('widget.map.locationError', 'Could not load location info.'), usingActive);
        });
    }
  }

  function unmountMapWidget(slotEl) {
    if (!slotEl) return;
    _stopGpsWatch(slotEl);
    if (typeof slotEl._dashMapLocUnsub === 'function') {
      try { slotEl._dashMapLocUnsub(); } catch (_) {}
      slotEl._dashMapLocUnsub = null;
    }
    // The slot is going away: the next mount must rebuild the markup.
    slotEl._dashMapVariant = null;
    try {
      var preview = slotEl.querySelector('#dash-map-preview');
      // The seam owns the instance + handles it created, so its teardown is the
      // only correct way to remove one (a map left on a detached host leaks).
      if (preview && typeof window !== 'undefined' && window.mapLeaflet
          && typeof window.mapLeaflet.destroyLocationPreview === 'function') {
        window.mapLeaflet.destroyLocationPreview(preview);
      }
    } catch (_) {}
    slotEl.innerHTML = '';
  }

  function refreshMapWidget(slotEl, props) {
    _clearCache();
    mountMapWidget(slotEl, props);
  }

  // ── Register ─────────────────────────────────────────────────

  if (typeof window !== 'undefined') {
    window.mountMapWidget = mountMapWidget;
    window.unmountMapWidget = unmountMapWidget;
    window.refreshMapWidget = refreshMapWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      if (!window.WidgetRegistry.has('DashboardMap')) {
        window.WidgetRegistry.register('DashboardMap', {
          mount: mountMapWidget,
          unmount: unmountMapWidget,
          refresh: refreshMapWidget,
          // Collapse/expand repair — see onMapWidgetStateChange. Without it the
          // card depends on a resize observation arriving for a box that was
          // hidden the moment the map was measured.
          onStateChange: onMapWidgetStateChange
        });
      }
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountMapWidget, refreshMapWidget, unmountMapWidget };

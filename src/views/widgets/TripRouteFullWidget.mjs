/**
 * TripRouteFullWidget.mjs — inspector "Trip Route" panel.
 * ======================================================
 *
 * The FULL counterpart of `TripRouteWidget` (the Active Trip's compact route
 * card). The card is a thumbnail — a 180px preview map, five stat chips and a
 * scrolling pill row. This panel is the roomy version in the right inspector:
 * the same route, drawn larger, with per-waypoint rows that carry the leg
 * distance and the check-in state, and the full stat matrix.
 *
 * Reached through the canonical opener the other AT widgets use:
 * `<card tap>` → `globalOpenWidgetFullPanel('TripRoute')` → the
 * `TripRouteFull` WidgetRegistry variant registered below.
 *
 * ONE data path, like the card: the shared trip-route assembler
 * (`props.routeData`, else `window.globalGetActiveTripRoute()`), the shared
 * stat seam (`window.RouteUiHelpers.computeRouteStats`) and the shared
 * check-in store (`window.WaypointCheckins`). This panel must never grow a
 * second "what is my route" or "where am I" model — the numbers here and the
 * numbers on the card have to be the same numbers.
 *
 * The map is the CANONICAL preview host (`mapLeaflet.mapPreviewHtml`, `id:
 * null`) drawn through `mapLeaflet.renderMiniRouteMap` — the documented
 * "same markup, private instance" path. `id: null` matters: the shared
 * `#map-view-modal` singleton can only live in one container, and a second
 * `#map-inline-container` would also flip MapView.html's read-only detection
 * for whichever container answered first.
 *
 * Mount: window.mountTripRouteFull(slotEl, props)
 * NO `import` — the include-pipeline contract the sibling Full widgets share.
 */

  'use strict';

  // Dynamic strings: this panel's labels are built at runtime, so `data-i18n`
  // on static markup cannot cover them. Resolves through `window.globalT` —
  // the app-wide resolver the i18n bridge publishes — with the English
  // literal as the fallback.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        return window.globalT(key) || fallback;
      }
    } catch (_) { /* dict unavailable */ }
    return fallback;
  }

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  var FULL_CSS = ''
    + '.trf-body{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.trf-hero{margin-bottom:10px}'
    + '.trf-route{font-family:Sora,sans-serif;font-weight:800;font-size:15px;color:var(--text-primary,#f8fafc);letter-spacing:-0.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-sub{font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px}'
    // Stat matrix — 4 tiles, matching the other route panels' tile language.
    + '.trf-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:12px}'
    + '.trf-tile{background:linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:11px;padding:9px 6px;text-align:center;box-shadow:inset 0 1px 0 rgba(255,255,255,0.05)}'
    + '.trf-tile span{display:block;font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:3px}'
    + '.trf-tile strong{display:block;font-family:Sora,sans-serif;font-size:14px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1.1;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-tile--dist strong{color:var(--accent,#06b6d4)}'
    + '.trf-tile--asc strong{color:var(--success,#10b981)}'
    + '.trf-tile--desc strong{color:var(--warning,#f59e0b)}'
    // The map. The host is the canonical preview markup, so it already carries
    // .mp-cond-map's box (border, radius, background, overflow). This panel
    // only raises its HEIGHT for the roomier inspector surface — the shared
    // rule stays the owner of everything else, so the box cannot drift.
    + '.trf-map{position:relative;margin-bottom:12px}'
    + '.trf-map .mp-cond-map.trf-map-host{height:210px;min-height:210px}'
    + '.trf-map .td-leaflet-start-icon,.trf-map .td-leaflet-dest-icon{font-size:20px;line-height:24px;text-align:center}'
    + '.trf-map-empty{display:none;align-items:center;justify-content:center;height:210px;border:1px dashed rgba(255,255,255,0.12);border-radius:var(--radius-sm,8px);color:var(--text-tertiary,#64748b);font-size:10px}'
    // Waypoint rows — the card's pills, given the room to be a real list.
    + '.trf-wps{display:flex;flex-direction:column;gap:5px}'
    + '.trf-wp{display:flex;align-items:center;gap:9px;padding:7px 9px;border:1px solid rgba(255,255,255,0.07);border-radius:9px;background:rgba(255,255,255,0.025)}'
    + '.trf-wp--current{border-color:rgba(6,182,212,0.42);background:rgba(6,182,212,0.09)}'
    + '.trf-wp--done{border-color:rgba(16,185,129,0.3);background:rgba(16,185,129,0.07)}'
    + '.trf-wp-idx{flex:0 0 auto;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:Sora,sans-serif;font-size:9px;font-weight:850;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1)}'
    + '.trf-wp--done .trf-wp-idx{color:#d1fae5;background:rgba(16,185,129,0.22);border-color:rgba(16,185,129,0.45)}'
    + '.trf-wp--current .trf-wp-idx{color:#cffafe;background:rgba(6,182,212,0.24);border-color:rgba(6,182,212,0.5)}'
    + '.trf-wp-body{flex:1;min-width:0}'
    + '.trf-wp-name{font-size:11.5px;font-weight:750;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-wp-meta{font-size:9px;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;margin-top:1px}'
    + '.trf-wp-state{flex:0 0 auto;font-size:9px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase}'
    + '.trf-wp--done .trf-wp-state{color:var(--success,#10b981)}'
    + '.trf-wp--current .trf-wp-state{color:var(--accent,#06b6d4)}'
    + '.trf-empty{display:none;text-align:center;padding:22px 10px}'
    + '.trf-empty-ico{font-size:30px;margin-bottom:8px}'
    + '.trf-empty-title{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:4px}'
    + '.trf-empty-desc{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.55}'
    + '@media (max-width:420px){.trf-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}'
    + '@media (prefers-reduced-motion:reduce){.trf-wp{transition:none}}';

  var TEMPLATE =
    '<style>' + FULL_CSS + '</style>' +
    '<div class="at-insp-panel trf-body" data-panel-name="trip-route" id="at-insp-trip-route" role="region" aria-labelledby="at-insp-trip-route-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span>' +
        '<span class="at-insp-panel-title" id="at-insp-trip-route-title">' + _t('widget.tripRouteFull.title', 'Trip Route') + '</span>' +
        '<span class="at-insp-panel-badge" data-bind="trf-badge">--</span>' +
      '</div>' +
      '<div id="trf-live" data-bind="trf-live">' +
        '<div class="trf-hero">' +
          '<div class="trf-route" data-bind="trf-route">--</div>' +
          '<div class="trf-sub" data-bind="trf-sub"></div>' +
        '</div>' +
        '<div class="trf-tiles">' +
          '<div class="trf-tile trf-tile--dist"><span>' + _t('widget.tripRoute.distance', 'Distance') + '</span><strong data-bind="trf-dist">--</strong></div>' +
          '<div class="trf-tile trf-tile--asc"><span>' + _t('widget.tripRoute.ascent', 'Ascent') + '</span><strong data-bind="trf-asc">--</strong></div>' +
          '<div class="trf-tile trf-tile--desc"><span>' + _t('widget.tripRoute.descent', 'Descent') + '</span><strong data-bind="trf-desc">--</strong></div>' +
          '<div class="trf-tile" id="trf-dur-tile"><span data-bind="trf-dur-lbl">' + _t('widget.tripRoute.duration', 'Duration') + '</span><strong data-bind="trf-dur">--</strong></div>' +
        '</div>' +
        // Filled by _drawMap: the host markup comes from the shared
        // mapPreviewHtml helper (one owner), so it cannot be a literal here.
        '<div class="trf-map"></div>' +
        '<div class="trf-wps" role="list" aria-label="' + _esc(_t('widget.tripRoute.waypoints', 'Waypoints')) + '" data-bind="trf-wps"></div>' +
      '</div>' +
      '<div class="trf-empty" data-bind="trf-empty">' +
        '<div class="trf-empty-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>' +
        '<div class="trf-empty-title">' + _t('widget.tripRoute.emptyTitle', 'No route loaded for this trip') + '</div>' +
        '<div class="trf-empty-desc">' + _t('widget.tripRoute.emptyDesc', 'Add a saved route or pick start & destination in the Trip Designer to see the map here.') + '</div>' +
      '</div>' +
    '</div>';

  // ── Shared seams (never a private model) ────────────────────────

  function _readRoute(props) {
    props = props || {};
    if (props.routeData && Array.isArray(props.routeData.waypoints)) return props.routeData;
    if (typeof window !== 'undefined' && typeof window.globalGetActiveTripRoute === 'function') {
      try {
        var data = window.globalGetActiveTripRoute();
        if (data && Array.isArray(data.waypoints)) return data;
      } catch (_) { /* assembler unavailable — the empty state explains */ }
    }
    return null;
  }

  function _computeStats(data) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.computeRouteStats === 'function') {
      try {
        var shared = window.RouteUiHelpers.computeRouteStats(data || {});
        if (shared && typeof shared === 'object') return shared;
      } catch (_) { /* corrupt input — fall through */ }
    }
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    return { dist: null, ascent: null, descent: null, duration: null, count: wps.length, legs: [] };
  }

  function _fmtDist(km) {
    if (typeof km !== 'number' || !isFinite(km)) return '--';
    var H = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (H && typeof H.fmtRouteDist === 'function') {
      try { return H.fmtRouteDist(km); } catch (_) { /* fall through */ }
    }
    return (Math.round(km * 10) / 10) + ' km';
  }

  function _fmtElev(m) {
    if (typeof m !== 'number' || !isFinite(m) || m <= 0) return '--';
    var H = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (H && typeof H.fmtRouteElev === 'function') {
      try { return H.fmtRouteElev(m); } catch (_) { /* fall through */ }
    }
    return Math.round(m).toLocaleString() + ' m';
  }

  function _fmtDuration(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return '--';
    var H = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (H && typeof H.fmtDuration === 'function') {
      try { return H.fmtDuration(sec); } catch (_) { /* fall through */ }
    }
    var hrs = Math.floor(sec / 3600);
    var mins = Math.round((sec % 3600) / 60);
    if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
    return hrs > 0 ? hrs + 'h' : mins + 'm';
  }

  function _wpCoords(wp) {
    if (!wp) return null;
    var lat = Number(wp.lat);
    var lon = Number(typeof wp.lon === 'number' ? wp.lon : wp.lng);
    if (!isFinite(lat) || !isFinite(lon)) return null;
    return { lat: lat, lon: lon };
  }

  function _wpId(WC, wp, i) {
    if (WC && typeof WC.waypointId === 'function') {
      try { return WC.waypointId(wp, i); } catch (_) { /* fall through */ }
    }
    return (wp && wp.id != null && String(wp.id)) ? String(wp.id) : 'wp-' + i;
  }

  /** The route-scoped check-in bucket — same key rule as the card + the AT. */
  function _routeKey(data) {
    if (data && data.routeId) return String(data.routeId);
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      var draft = raw ? JSON.parse(raw) : null;
      if (window.RouteUiHelpers && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
        return window.RouteUiHelpers.activeRouteKey(draft);
      }
      return (draft && draft.routeId) ? String(draft.routeId) : 'default';
    } catch (_) { return 'default'; }
  }

  /**
   * Where the trip is on this route, from the canonical check-in pointer —
   * the SAME `WaypointCheckins.currentWaypoint` the card, the AT hero band and
   * the Waypoint Check-In row resolve. Null when the store isn't loaded.
   */
  function _checkinState(data) {
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    if (!wps.length || typeof window === 'undefined') return null;
    var WC = window.WaypointCheckins;
    if (!WC || typeof WC.loadCheckins !== 'function' || typeof WC.currentWaypoint !== 'function') return null;
    var checkins = [];
    try { checkins = WC.loadCheckins(window.localStorage, _routeKey(data)) || []; } catch (_) { checkins = []; }
    var passed = {};
    for (var i = 0; i < checkins.length; i++) {
      if (checkins[i] && checkins[i].wpId != null && String(checkins[i].wpId)) passed[String(checkins[i].wpId)] = true;
    }
    var current = null;
    try { current = WC.currentWaypoint(wps, checkins); } catch (_) { current = null; }
    var done = 0;
    for (var w = 0; w < wps.length; w++) {
      if (passed[_wpId(WC, wps[w], w)]) done++;
    }
    return { passed: passed, currentId: (current && current.id != null) ? String(current.id) : null, done: done, total: wps.length };
  }

  /**
   * Transport badge — read from the SAME vocabulary the card's mode chip uses
   * (`RouteUiHelpers.TRANSPORT_EMOJI` / `TRANSPORT_LABELS`, with the identical
   * literals as its fallback), so the panel and the card can never disagree
   * about what the trip's mode is called.
   */
  function _modeLabel(mode) {
    if (!mode) return '';
    var emoji = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' }[mode] || '';
    var label = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' }[mode] || '';
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RH && RH.TRANSPORT_EMOJI && RH.TRANSPORT_LABELS) {
      emoji = RH.TRANSPORT_EMOJI[mode] || emoji;
      label = RH.TRANSPORT_LABELS[mode] || label;
    }
    if (!label) return '';
    return (emoji ? emoji + ' ' : '') + label;
  }

  // ── Map ─────────────────────────────────────────────────────────

  /** The canonical preview host, private instance (see the header note). */
  function _mapHostHtml() {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (!ml || typeof ml.mapPreviewHtml !== 'function') return '';
    return ml.mapPreviewHtml({
      ariaLabel: _t('widget.tripRouteFull.mapAria', 'Full trip route map'),
      id: null,
      extraClass: 'trf-map-host'
    });
  }

  /** The offline explanation, shown instead of a blank 210px box. */
  function _mapEmptyHtml() {
    return '<div class="trf-map-empty" data-bind="trf-map-empty" style="display:flex">'
      + _esc(_t('widget.tripRouteFull.mapUnavailable', 'Route preview unavailable offline'))
      + '</div>';
  }

  function _drawMap(slotEl, points) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var wrap = slotEl.querySelector('.trf-map');
    if (!wrap) return;
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    var host = wrap.querySelector('.trf-map-host');
    if (!host) {
      // One write: the shared helper owns the host markup, this panel owns the
      // sibling fallback. A degraded env (no map module) yields no host at all
      // rather than a bespoke div the shared box rules wouldn't reach.
      try { wrap.innerHTML = _mapHostHtml() + _mapEmptyHtml(); } catch (_) { return; }
      host = wrap.querySelector('.trf-map-host');
    }
    var empty = wrap.querySelector('[data-bind="trf-map-empty"]');
    if (!host || !ml || typeof ml.renderMiniRouteMap !== 'function') return;
    var drawn = false;
    try { drawn = ml.renderMiniRouteMap({ host: host, points: points, fitPadding: [30, 30], weight: 4 }); } catch (_) { drawn = false; }
    // A <2-point route has no line to draw — surface the reason, not a blank box.
    if (empty) empty.style.display = drawn ? 'none' : 'flex';
    if (drawn) host.hidden = false;
  }

  function _teardownMap(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var host = slotEl.querySelector('.trf-map-host');
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (host && ml && typeof ml.destroyMiniRouteMap === 'function') {
      try { ml.destroyMiniRouteMap(host); } catch (_) { /* best-effort */ }
    }
  }

  // ── Mount / unmount ─────────────────────────────────────────────

  function mountTripRouteFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var live = slotEl.querySelector('#trf-live');
    var empty = slotEl.querySelector('[data-bind="trf-empty"]');
    var data = _readRoute(props);
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var renderable = wps.filter(_wpCoords);

    // A route needs two points to be a route; one point is a trip start, which
    // the card already explains — this panel is the full view of a real track.
    if (!data || renderable.length < 2) {
      if (live) live.style.display = 'none';
      if (empty) empty.style.display = 'block';
      setBind(slotEl, 'trf-badge', '--');
      return;
    }

    var stats = _computeStats(data);
    var state = _checkinState(data);
    var name = (data.routeName && String(data.routeName).trim())
      ? String(data.routeName).trim()
      : _t('widget.tripRouteFull.untitled', 'This trip');

    setBind(slotEl, 'trf-route', name);
    setBind(slotEl, 'trf-badge', _modeLabel(data.transportMode) || _t('widget.tripRouteFull.badge', 'Route'));

    var subParts = [renderable.length + ' ' + _t('widget.tripRoute.waypoints', 'Waypoints')];
    if (state) subParts.push(state.done + '/' + state.total + ' ' + _t('widget.tripRoute.checkedIn', 'Checked in'));
    setBind(slotEl, 'trf-sub', subParts.join(' · '));

    setBind(slotEl, 'trf-dist', _fmtDist(stats.dist));
    setBind(slotEl, 'trf-asc', _fmtElev(stats.ascent));
    setBind(slotEl, 'trf-desc', _fmtElev(stats.descent));
    // Duration tile: the route's own ETA, else the shared ESTIMATE (~ + "est.")
    // — a manual chain has no routing ETA, and the tile used to read `--` for a
    // route whose length the strip beside it already printed (user report).
    var durCell = { text: _fmtDuration(stats.duration), estimated: false };
    try {
      if (window.RouteUiHelpers && typeof window.RouteUiHelpers.routeDurationDisplay === 'function') {
        var shared = window.RouteUiHelpers.routeDurationDisplay(data, stats);
        if (shared && typeof shared.text === 'string') durCell = shared;
      }
    } catch (_) { /* partial boot — measured value stands */ }
    setBind(slotEl, 'trf-dur', durCell.text);
    if (durCell.estimated) {
      setBind(slotEl, 'trf-dur-lbl', _t('widget.tripRoute.duration', 'Duration')
        + ' ' + _t('widget.tripRoute.estSuffix', 'est.'));
      var durTile = slotEl.querySelector ? slotEl.querySelector('#trf-dur-tile') : null;
      if (durTile && typeof durTile.setAttribute === 'function') {
        durTile.setAttribute('title', _t('widget.tripRoute.durationEstimated',
          'Estimated from this route\u2019s distance and elevation \u2014 it carries no routing ETA'));
      }
    }

    // Waypoint rows: the card's pills carry only the name. Here each row also
    // carries its cumulative km-along-route (the shared `legs` array, so the
    // numbers match the stat strip above) and the check-in state.
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var legs = Array.isArray(stats.legs) ? stats.legs : [];
    var rows = '';
    for (var i = 0; i < wps.length; i++) {
      var pid = _wpId(WC, wps[i], i);
      var doneMark = !!(state && state.passed[pid]);
      var isCurrent = !!(state && state.currentId != null && state.currentId === pid);
      var cls = 'trf-wp' + (isCurrent ? ' trf-wp--current' : '') + (doneMark && !isCurrent ? ' trf-wp--done' : '');
      var stateTxt = isCurrent
        ? _t('widget.tripRoute.here', 'You are here')
        : (doneMark ? '✓ ' + _t('widget.tripRoute.checkedIn', 'Checked in') : '');
      var meta = (typeof legs[i] === 'number') ? ((Math.round(legs[i] * 10) / 10) + ' km') : '';
      if (!meta) meta = _wpCoords(wps[i]) ? '' : _t('widget.tripRouteFull.noCoords', 'No coordinates');
      rows += '<div class="' + cls + '" role="listitem">'
        + '<span class="trf-wp-idx" aria-hidden="true">' + (i + 1) + '</span>'
        + '<div class="trf-wp-body">'
          + '<div class="trf-wp-name">' + _esc((wps[i] && wps[i].name) || _t('widget.tripRoute.stop', 'Stop')) + '</div>'
          + (meta ? '<div class="trf-wp-meta">' + _esc(meta) + '</div>' : '')
        + '</div>'
        + (stateTxt ? '<span class="trf-wp-state">' + _esc(stateTxt) + '</span>' : '')
      + '</div>';
    }
    var wpsEl = slotEl.querySelector('[data-bind="trf-wps"]');
    if (wpsEl) wpsEl.innerHTML = rows;

    _drawMap(slotEl, renderable);
  }

  function unmountTripRouteFull(slotEl) {
    if (!slotEl) return;
    _teardownMap(slotEl);
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TripRouteFullTemplate = TEMPLATE;
    window.mountTripRouteFull = mountTripRouteFull;
    window.unmountTripRouteFull = unmountTripRouteFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripRouteFull', {
        mount: mountTripRouteFull,
        unmount: unmountTripRouteFull
      });
    }
    if (window.WidgetRegistry && typeof window.WidgetRegistry.registerMeta === 'function') {
      window.WidgetRegistry.registerMeta('TripRouteFull', {
        label: 'Trip Route', icon: '🗺️', accent: '#10b981',
        category: 'trips', type: 'grid',
        desc: 'Full trip route — larger map, stat matrix and per-waypoint check-in state.',
        // The Full panel is the SAME widget as the card, and the card's
        // canonical meta (src/views/widgets/WidgetCatalogue.mjs) owns it under
        // the In-App Map plugin. This registration said 'system', so the
        // sheet's credit footer read "System plugin" for a Leaflet route map
        // (user report) and the panel was gated by a different plugin than the
        // card that opens it — two metas, one widget, contradictory ownership.
        pluginId: 'map', tier: 'pro'
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments above are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountTripRouteFull, unmountTripRouteFull };

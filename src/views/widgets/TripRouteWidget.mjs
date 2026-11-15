/**
 * TripRouteWidget.mjs — Active Trip route widget ("Everything Else" version).
 * ==========================================================================
 * Trip-specific alternative to the dashboard's saved-routes widget (user
 * request): shows the CURRENT TRIP's route — either the saved route the
 * trip was created from (draft.routeId → SavedRoutesPanel, full waypoint
 * coords + geometry + stats) or the start → destination → waypoints picked
 * at creation — on a small interactive Leaflet map with:
 *   • waypoint pills by type (Start / Stops / Destination) — clicking a
 *     pill flies the map to that waypoint and opens its marker popup
 *   • a stats strip (distance / ascent / duration / waypoint count)
 *   • check-in state (user request): the current waypoint and the ones already
 *     checked in are marked on the pills and the map markers, resolved from
 *     the shared waypoint-checkins pointer rather than a local model.
 * The full map is reached from the Active Trip's own map button — this widget
 * used to carry an "Open full map" footer, removed on request.
 *
 * Data source: window.globalGetActiveTripRoute() (ActiveTripView.mjs) —
 * the same shared assembler the Active Trip MAP button uses, so the widget
 * and the full map always agree. A `props.routeData` override exists for
 * tests / hosts that already assembled the route.
 *
 * Mount contract:
 *   window.mountTripRouteWidget(slotEl, props)
 *   window.unmountTripRouteWidget(slotEl)
 *   window.refreshTripRouteWidget(slotEl, data)
 *
 * Leaflet is lazily loaded through the shared window.mapLeaflet.ensureLeaflet
 * loader (no tiles, no coords, or offline → the stats + pills still render;
 * the map host stays empty rather than erroring).
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell.
 */

  'use strict';

  // ONE derivation of shape/percent/terminal state (docs/active-trip-on-trail-
  // timeline-audit.md §3.4). The widget used to answer "complete?" from its own
  // list arithmetic, which made a round trip's return checkpoint a second
  // opinion. buildTrailProgress is pure: check-ins are passed in.
  import { buildTrailProgress } from '/js/services/TrailProgress.mjs';

  var TR_CSS = ''
    // Expanded body — map first, stats strip, pills, footer.
    + '.tr-widget-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.tr-body{padding:2px 2px 0;display:flex;flex-direction:column;gap:6px}'
    // Map host — the CANONICAL preview markup (mapLeaflet.mapPreviewHtml →
    // `mp-cond-map map-readonly`), whose 180px box, border, background and
    // pointer-events live in MapPanel.css (inlined by the shell for every
    // page). The widget therefore declares NO box of its own: a local height
    // or border would win the cascade and defeat the shared one. `.tr-map-host`
    // survives only as this widget's lookup hook, and `.tr-map-stack` is the
    // positioned parent the loading placeholder overlays.
    + '.tr-map-stack{position:relative}'
    + '.tr-map-host .leaflet-container{font-family:inherit}'
    // The loading placeholder overlays the preview box while Leaflet boots;
    // with no shared host (a degraded env where the map module is absent) it
    // stands on its own instead of collapsing to a zero-height sliver.
    + '.tr-map-placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:var(--text-tertiary,#64748b);font-size:10px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;min-height:140px}'
    + '.tr-map-host~.tr-map-placeholder{position:absolute;inset:0;min-height:0}'
    // Numbered marker icons (Leaflet divIcon).
    + '.tr-marker{display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50% 50% 50% 4px;background:linear-gradient(140deg,#10b981,#0d9488);border:2px solid rgba(255,255,255,0.85);box-shadow:0 2px 8px rgba(0,0,0,0.45);color:#fff;font:800 10px/1 Sora,sans-serif;transform:rotate(-45deg)}'
    + '.tr-marker>span{transform:rotate(45deg)}'
    + '.tr-marker.tr-marker--start{background:linear-gradient(140deg,#22d3ee,#0e7490)}'
    + '.tr-marker.tr-marker--dest{background:linear-gradient(140deg,#f43f5e,#be123c)}'
    // "You are here" marker — the check-in pointer (the first waypoint with no
    // check-in). Cyan, the colour every other surface gives the current
    // waypoint (the Waypoint Check-In widget's current row, the AT hero band).
    + '.tr-marker.tr-marker--active{box-shadow:0 0 0 4px rgba(6,182,212,0.35)}'
    // Stats strip — 5 chips + the transport-mode chip in a FIXED 3-column grid,
    // i.e. exactly two rows (user request: condense tr-stats + tr-mode into 2
    // rows). A grid, not a flex-wrap, because wrap is what let the strip grow a
    // third row on a narrow rail; the cells share one width rule so the mode
    // chip lines up with the figures around it.
    + '.tr-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}'
    + '.tr-stat{min-width:0;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:6px 4px;text-align:center}'
    + '.tr-stat-val{font-family:Sora,sans-serif;font-weight:850;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.1;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-stat-val.accent{color:var(--accent,#06b6d4)}'
    + '.tr-stat-val.green{color:var(--success,#10b981)}'
    + '.tr-stat-val.pink{color:#f472b6}'
    + '.tr-stat-lbl{font-size:7.5px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // An ESTIMATED figure (no routing ETA on this route) is marked at the
    // label so the dash-underline, the ~ prefix and the tooltip all say the
    // same thing: this number was derived, not measured.
    + '.tr-stat--est .tr-stat-lbl{text-decoration:underline dotted;text-underline-offset:2px}'
    // Transport mode — the grid's sixth cell (last cell of row 2). Same tile as
    // the figures; the value carries the glyph + label and is allowed to
    // ellipsize rather than push the grid (a long mode name must never widen a
    // column and reflow the whole strip).
    + '.tr-stat--mode{border-color:rgba(255,255,255,0.09);background:rgba(255,255,255,0.04)}'
    + '.tr-stat-mode-val{display:block;font-size:10.5px;font-weight:750;color:var(--text-secondary,#94a3b8);letter-spacing:0.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-startonly{display:flex;flex-direction:column;gap:2px;padding:8px 4px 2px;text-align:left}'
    + '.tr-startonly-lbl{font-size:9px;font-weight:800;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.6px}'
    + '.tr-startonly-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc)}'
    + '.tr-startonly-desc{font-size:9.5px;color:var(--text-tertiary,#64748b);line-height:1.5}'
    // Waypoint pills row — horizontally scrollable.
    + '.tr-wp-row{display:flex;gap:6px;overflow-x:auto;padding:1px 1px 2px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.08) transparent}'
    + '.tr-wp-pill{flex:0 0 auto;display:flex;align-items:center;gap:6px;max-width:190px;padding:5px 9px;border-radius:999px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;font-family:inherit;margin:0}'
    + '.tr-wp-pill:hover{border-color:rgba(6,182,212,0.4);color:var(--text-primary,#f8fafc);background:rgba(6,182,212,0.07)}'
    + '.tr-wp-pill:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-wp-pill[aria-pressed="true"]{background:rgba(16,185,129,0.14);border-color:rgba(16,185,129,0.4);color:#d1fae5}'
    + '.tr-wp-ico{font-size:12px;line-height:1;flex-shrink:0}'
    + '.tr-wp-txt{display:flex;flex-direction:column;min-width:0}'
    + '.tr-wp-type{font-size:7px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-tertiary,#64748b);line-height:1.2}'
    + '.tr-wp-pill[aria-pressed="true"] .tr-wp-type{color:var(--success,#10b981)}'
    + '.tr-wp-name{font-size:10.5px;font-weight:700;color:inherit;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // Check-in state (state classes are toggled in place on a check-in, so the
    // "here" dot is always in the markup and CSS decides whether it shows).
    + '.tr-wp-pill--done{border-color:rgba(16,185,129,0.35)}'
    + '.tr-wp-pill--resupply{border-color:rgba(251,191,36,0.45);background:rgba(251,191,36,0.1);color:#fde68a}'
    + '.tr-wp-pill--resupply .tr-wp-type{color:#fbbf24}'
    // The ⬡ is PURE CSS on the tagged pill rather than a span baked into the
    // markup: a tag is toggled in place (class + aria only, the same contract
    // the check-in marks use), and a badge the toggle could not add or remove
    // would contradict the chip row until the next full render.
    + '.tr-wp-pill--resupply .tr-wp-ico::after{content:"⬡";margin-left:3px;padding:0 3px;border-radius:999px;background:rgba(251,191,36,0.22);color:#fbbf24;font-size:9px;font-weight:800;line-height:1.1}'
    // Resupply-stop toggle row (the user's own plan). One chip per INTERIOR
    // waypoint; the tagged chip is amber, the same colour the pill carries.
    + '.tr-rs-row{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:1px 0 2px}'
    + '.tr-rs-cap{font-size:8.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.tr-rs-chip{display:inline-flex;align-items:center;gap:4px;min-height:26px;width:auto;margin:0;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:var(--text-secondary,#94a3b8);font:700 9.5px/1.4 Inter,sans-serif;cursor:pointer}'
    + '.tr-rs-chip:hover{background:rgba(255,255,255,.08)}'
    + '.tr-rs-chip[aria-pressed="true"]{background:rgba(251,191,36,.14);border-color:rgba(251,191,36,.45);color:#fde68a}'
    + '.tr-rs-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-rs-hint{font-size:9px;color:var(--text-tertiary,#64748b)}'
    // The same mark inside a Leaflet popup, which has no `.tr-wp-pill`
    // ancestor for the pill's `::after` badge to attach to.
    + '.tr-rs-badge-note{display:inline-block;font-size:10px;font-weight:800;color:#fbbf24;opacity:.95}'
    + '.tr-wp-pill--done .tr-wp-type::after{content:" ✓";color:var(--success,#10b981)}'
    + '.tr-wp-pill--current{border-color:rgba(6,182,212,0.55);background:rgba(6,182,212,0.12);color:#e0f7ff}'
    + '.tr-wp-pill--current .tr-wp-type{color:var(--accent,#06b6d4)}'
    + '.tr-wp-here{display:none;width:6px;height:6px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 0 3px rgba(6,182,212,0.22);flex-shrink:0}'
    + '.tr-wp-pill--current .tr-wp-here{display:block}'
    // Mini preview (collapsed Everything-Else state).
    + '.tr-mini-preview{display:none;gap:8px;align-items:center;min-width:0}'
    + '[data-widget-state="mini"] .tr-widget-root{display:none!important}'
    + '[data-widget-state="mini"] .tr-mini-preview{display:flex!important}'
    // The shell owns the mini row at 28px. These preview contents fit
    // inside that row without restating its box geometry.
    + '.tr-mp-ico{width:24px;height:24px;box-sizing:border-box;border-radius:7px;background:linear-gradient(135deg,rgba(16,185,129,0.16),rgba(6,182,212,0.1));border:1px solid rgba(16,185,129,0.3);display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0}'
    + '.tr-mp-txt{min-width:0;flex:1}'
    + '.tr-mp-name{font-family:Sora,sans-serif;font-weight:800;font-size:11px;line-height:12px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-mp-sub{font-size:9px;line-height:9px;color:var(--text-tertiary,#64748b);font-weight:700;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // Empty state.
    + '.tr-empty{padding:10px 6px 6px;text-align:center}'
    + '.tr-empty-ic{font-size:30px;margin-bottom:6px;opacity:0.9;display:block}'
    + '.tr-empty-title{font-size:12px;font-weight:800;color:var(--text-secondary,#94a3b8);margin-bottom:4px}'
    + '.tr-empty-desc{font-size:10.5px;color:var(--text-tertiary,#64748b);line-height:1.5;max-width:250px;margin:0 auto 10px}'
    + '.tr-empty-cta{height:32px;padding:0 14px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:linear-gradient(135deg,rgba(6,182,212,0.16),rgba(6,182,212,0.08));color:var(--accent,#06b6d4);font-weight:800;font-size:10px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.15s;font-family:inherit;text-transform:uppercase;letter-spacing:0.3px}'
    + '.tr-empty-cta:hover{background:rgba(6,182,212,0.22);border-color:rgba(6,182,212,0.5);transform:translateY(-1px)}'
    + '.tr-empty-cta:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // Current-waypoint / check-in row (user request 2026-09): the Waypoint
    // Check-In card's action moved onto the row that owns the pointer, so one
    // card shows the route AND records where the trip is. 44px button — the
    // only primary on-trail action in the card, so it meets the touch target.
    + '.tr-here{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;border:1px solid rgba(6,182,212,0.3);background:linear-gradient(135deg,rgba(6,182,212,0.1),rgba(15,23,42,0.4))}'
    + '.tr-here--done{border-color:rgba(16,185,129,0.35);background:linear-gradient(135deg,rgba(16,185,129,0.12),rgba(15,23,42,0.4));padding:5px 10px}'
    + '.tr-here-info{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}'
    + '.tr-here-lbl{font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;color:var(--accent,#06b6d4)}'
    + '.tr-here--done .tr-here-lbl{color:var(--success,#10b981)}'
    + '.tr-here-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-here-meta{font-size:9.5px;color:var(--text-secondary,#94a3b8);font-family:var(--font-mono,monospace)}'
    + '.tr-here-pace{font-size:10px;font-weight:800;color:var(--success,#10b981);margin-top:1px}'
    + '.tr-here-pace--neutral{color:var(--text-tertiary,#64748b);font-weight:700}'
    + '.tr-checkin-btn{flex-shrink:0;min-height:44px;width:fit-content}'
    + '.tr-break-row{display:flex;align-items:center;gap:8px;padding:4px 2px 0}'
    + '.tr-break-row.is-open{border-radius:8px;background:rgba(251,191,36,0.1);padding:6px 8px}'
    + '.tr-break-txt{font-size:9.5px;line-height:1.35;color:var(--text-tertiary,#64748b);flex:1;min-width:0}'
    + '.tr-break-row.is-open .tr-break-txt{color:#fde68a;font-weight:700}'
    + '.tr-break-btn{display:inline-flex;align-items:center;gap:4px;min-height:44px;width:fit-content;margin:0;padding:4px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);font:700 10px/1.4 Inter,sans-serif;cursor:pointer}'
    + '.tr-break-btn:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc)}'
    + '.tr-break-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-break-btn--end{border-color:rgba(251,191,36,0.45);color:#fde68a}'
    + '@media (prefers-reduced-motion:reduce){.tr-wp-pill,.tr-empty-cta{transition:none!important}.tr-wp-pill:hover,.tr-empty-cta:hover{transform:none}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
    } catch (_) { /* pre-boot / tests — keep fallback */ }
    return fallback || key;
  }

  // ── Tiny local formatters (RouteUiHelpers fallbacks — the canonical
  // window.RouteUiHelpers bridge is used when present, same as the map
  // panel; these copies keep the widget self-contained for tests). ──

  function _haversineKm(lat1, lon1, lat2, lon2) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
        return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
      }
    } catch (_) {}
    // Last-resort inline fallback (same math as RouteUiHelpers.haversineKm).
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function _fmtDist(km) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.fmtRouteDist === 'function') {
      try { return window.RouteUiHelpers.fmtRouteDist(km); } catch (_) {}
    }
    return (typeof km === 'number' && isFinite(km)) ? km.toFixed(1) + ' km' : '--';
  }

  function _fmtElev(m) {
    if (typeof m !== 'number' || !isFinite(m) || m <= 0) return '--';
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.fmtRouteElev === 'function') {
      try { return window.RouteUiHelpers.fmtRouteElev(m); } catch (_) {}
    }
    return Math.round(m).toLocaleString ? Math.round(m).toLocaleString() + ' m' : Math.round(m) + ' m';
  }

  // route.duration is stored in SECONDS (SavedRoutesPanel contract).
  function _fmtDur(totalSec) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.fmtDuration === 'function') {
      try { return window.RouteUiHelpers.fmtDuration(totalSec); } catch (_) {}
    }
    if (typeof totalSec !== 'number' || !isFinite(totalSec) || totalSec <= 0) return '--';
    var hrs = Math.floor(totalSec / 3600);
    var mins = Math.round((totalSec % 3600) / 60);
    if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
    if (hrs > 0) return hrs + 'h';
    return (mins || 1) + 'm';
  }

  function _looksLikeCoords(str) {
    if (!str) return false;
    return /^-?\d{1,2}\.?\d*\s*,\s*-?\d{1,3}\.?\d*$/.test(String(str).trim());
  }

  function _wpLabel(wp) {
    if (!wp) return '';
    if (wp.name && String(wp.name).trim() && !_looksLikeCoords(String(wp.name))) return String(wp.name).trim();
    if (typeof wp.lat === 'number' && typeof wp.lon === 'number') {
      return wp.lat.toFixed(3) + ', ' + wp.lon.toFixed(3);
    }
    return '';
  }

  function _wpType(i, total) {
    if (total <= 0) return 'stop';
    if (i === 0) return 'start';
    if (i === total - 1) return 'dest';
    return 'stop';
  }

  // ── Check-in state ("where are we on this route?") ─────────────────

  // Canonical waypoint id: the waypoint's own id, else 'wp-<index>' — the SAME
  // derivation WaypointCheckins.waypointId uses, so a record written by the
  // check-in widget resolves here. The local form is the pre-boot fallback.
  function _wpId(WC, wp, i) {
    if (WC && typeof WC.waypointId === 'function') {
      try { return WC.waypointId(wp, i); } catch (_) { /* fall through */ }
    }
    return (wp && wp.id != null && String(wp.id)) ? String(wp.id) : 'wp-' + i;
  }

  // The trip's route-scoped check-in bucket. Same rule the Active Trip and the
  // check-in widget use (route-ui-helpers.activeRouteKey): the saved route's
  // id, else 'default'. `data.routeId` is preferred when the assembler already
  // resolved one (tests / pre-assembled hosts pass routeData directly).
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
   * Where the trip is on THIS route: the canonical check-in pointer —
   * `WaypointCheckins.currentWaypoint(waypoints, checkins)` — resolved over the
   * widget's OWN waypoint list and the route-scoped bucket every surface reads
   * and writes (the Waypoint Check-In widget, the AT hero band, the home-base
   * card). Deriving it from the list being rendered means the marks can never
   * disagree with the pills, and no second "where am I" model is introduced.
   *
   * Returns null when the check-ins module isn't loaded (pre-boot / sandbox) or
   * the route has no waypoints; `{ passed:{}, currentId:null }` when nothing is
   * checked in yet.
   */
  /**
   * When THIS trip started, in ms, or null when nothing states it.
   *
   * The check-in store is route-scoped and a start-only trip's bucket is
   * 'default' with stable ids, so a new trip at the same trailhead would
   * otherwise inherit the previous trip's records and read as complete. Every
   * shape the hosts use is accepted; null keeps the old behaviour rather than
   * guessing a start time.
   */
  function _tripStartedAtMs(data) {
    var cands = [];
    if (data) {
      cands.push(data.startedAt, data.tripStartedAt, data.startTimestamp, data.startAt);
    }
    try {
      var draft = (typeof _readDraftForRoute === 'function') ? _readDraftForRoute() : null;
      if (draft) {
        cands.push(draft.startedAt, draft.tripStartedAt, draft.startTimestamp, draft.startAt);
        if (draft.startDate && draft.startTime) {
          var parsed = Date.parse(String(draft.startDate) + ' ' + String(draft.startTime));
          if (isFinite(parsed)) cands.push(parsed);
        }
      }
    } catch (_) { /* no draft — no start stated */ }
    for (var i = 0; i < cands.length; i++) {
      var v = cands[i];
      var n = (typeof v === 'number') ? v : (typeof v === 'string' && v.trim() ? Date.parse(v) : NaN);
      if (isFinite(n) && n > 0) return n;
    }
    return null;
  }

  function _checkinState(data) {
    var wps = (data && data.waypoints) || [];
    if (!wps.length || typeof window === 'undefined') return null;
    var WC = window.WaypointCheckins;
    if (!WC || typeof WC.loadCheckins !== 'function'
        || typeof WC.currentWaypoint !== 'function') return null;
    var checkins = [];
    try { checkins = WC.loadCheckins(window.localStorage, _routeKey(data)) || []; } catch (_) { checkins = []; }
    var passed = {};
    var times = {};
    for (var c = 0; c < checkins.length; c++) {
      if (checkins[c] && checkins[c].wpId != null && String(checkins[c].wpId)) {
        var cid = String(checkins[c].wpId);
        passed[cid] = true;
        // Clock time of the record, for the marker popup (the retired check-in
        // card listed it per waypoint — the information moves here, not away).
        if (typeof checkins[c].timestamp === 'number') {
          try {
            var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
            times[cid] = (tf && typeof tf.formatClock === 'function')
              ? (tf.formatClock(checkins[c].timestamp) || '')
              : new Date(checkins[c].timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          } catch (_) { /* no clock formatting — the tick still shows */ }
        }
      }
    }
    var current = null;
    // Always resolved, even with no records: before the first check-in the
    // pointer is the FIRST waypoint ("you are at the start"), which is exactly
    // what the AT hero band shows — the two must not disagree.
    try { current = WC.currentWaypoint(wps, checkins); } catch (_) { current = null; }
    var done = 0;
    for (var i = 0; i < wps.length; i++) {
      if (passed[_wpId(WC, wps[i], i)]) done++;
    }
    var progress = null;
    try {
      progress = buildTrailProgress({ waypoints: wps, checkins: checkins, since: _tripStartedAtMs(data) });
    } catch (_) { progress = null; }
    return {
      passed: passed,
      times: times,
      currentId: current ? current.id : null,
      currentIndex: current ? current.index : -1,
      done: done,
      total: wps.length,
      // Every CHECKPOINT reached, from the shared projection. It knows the
      // return role is one more checkpoint rather than a second waypoint, so a
      // round trip is not complete before the return is recorded. The local
      // pointer rule remains only as the fallback when the projection cannot
      // build (no check-ins module in a bare mount).
      complete: progress ? !!progress.complete : (checkins.length > 0 && !current),
      // Exposed for the mini preview / hosts that want the distance-weighted
      // answer; never re-derived here.
      percent: progress ? progress.percent : null,
      nextId: (progress && progress.next) ? progress.next.wpId : null
    };
  }

  // ── Check-in (the retired Waypoint Check-In card's action) ──────────
  //
  // ONE card owns the waypoint list AND the check-in (user request 2026-09):
  // the current waypoint's row carries the action, so the pills, the row and
  // every other surface read the same pointer. The write goes through the
  // same store seam they all use (js/waypoint-checkins.mjs → saveCheckins),
  // under the same route-scoped bucket and the same canonical waypoint id.

  function _loadCheckins(data) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.loadCheckins !== 'function') return null;
    try { return WC.loadCheckins(window.localStorage, _routeKey(data)) || []; }
    catch (_) { return []; }
  }

  // ── Resupply stops (the user's own plan) ───────────────────────────────
  //
  // Which waypoints this trip can restock water/food at. Route-scoped by the
  // SAME `_routeKey` bucket as the check-ins and keyed by the same canonical
  // waypoint id, because a tagged stop and a check-in are the same waypoint by
  // the same rule. The tags themselves — and the rule that turns them into leg
  // boundaries — are owned by js/waypoint-checkins.mjs; the hydration planner
  // reads them from there, so tagging here changes the actual resupply maths
  // instead of decorating the card.
  //
  // It replaces the derived `props.resupplyLegs` the pills used to read: no
  // caller ever passed that prop (the route data does not carry one), so the
  // badge never rendered — and the one branch that DID read a resupply value
  // read an undeclared identifier, which threw in start-only mode.
  function _resupplyTags(data) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.loadResupplyStops !== 'function') return null;
    var list = [];
    try { list = WC.loadResupplyStops(window.localStorage, _routeKey(data)) || []; } catch (_) { list = []; }
    var byId = {};
    var ids = [];
    for (var i = 0; i < list.length; i++) {
      var id = (list[i] && list[i].wpId != null) ? String(list[i].wpId) : '';
      if (!id || byId[id]) continue;
      byId[id] = true;
      ids.push(id);
    }
    return { byId: byId, ids: ids, count: ids.length };
  }

  /**
   * Tag/untag one waypoint as a resupply stop.
   *
   * Reads and writes the WHOLE list (every route bucket), because the store is
   * one flat array shared by every trip on the browser: filtering to this
   * route's records and writing that back would delete the other trips' tags.
   * Returns false when nothing was written — the module is absent, the index is
   * out of range, or the store refused a NEW tag at its per-route cap (an
   * untoggle at the cap still succeeds, so the caller can tell the user the
   * difference).
   */
  function _toggleResupplyStop(data, idx) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.toggleResupplyStop !== 'function'
        || typeof WC.saveResupplyStops !== 'function') return false;
    var wps = (data && data.waypoints) || [];
    if (idx < 0 || idx >= wps.length) return false;
    var id = _wpId(WC, wps[idx], idx);
    if (!id) return false;
    var list = [];
    try { list = WC.loadResupplyStops(window.localStorage) || []; } catch (_) { list = []; }
    var next;
    try { next = WC.toggleResupplyStop(list, _routeKey(data), id); } catch (_) { return false; }
    // The store returns the SAME array when it refuses to add (the cap). An
    // untoggle always builds a new one, so identity here means "no change".
    if (next === list) { _resupplyCapToast(); return false; }
    WC.saveResupplyStops(next, window.localStorage);
    return true;
  }

  /** The per-route stop cap is a real refusal the user has to be told about —
   *  a chip that silently does nothing reads as a broken control. */
  function _resupplyCapToast() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('⚠️ ' + _t('widget.tripRoute.resupplyCapToast', 'Too many resupply stops on this route'), 'warning');
      }
    } catch (_) { /* no toast seam — the chip simply does not move */ }
  }

  // Real pace only: PaceEngine needs TWO timestamped check-ins that carry
  // coordinates, so before that this says what to do instead of inventing a
  // number (the retired card's rule — kept). `ok:false` means the line is the
  // neutral instruction, not a measurement (the row styles it quieter).
  function _paceInfo(data, stats) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.paceSummary !== 'function') return null;
    var list = _loadCheckins(data);
    if (!list) return null;
    var opts = {};
    if (stats && typeof stats.dist === 'number' && isFinite(stats.dist)) opts.totalKm = stats.dist;
    // Compare against the TRIP's activity, not the 5 km/h walker default
    // (audit §3.2). The assembled route carries an activity only on some
    // paths; absent, the engine default stays and the line is unchanged.
    try {
      if (data && data.activity && typeof window !== 'undefined' && window.RouteUiHelpers
          && typeof window.RouteUiHelpers.baseKphForActivity === 'function') {
        var baseKph = Number(window.RouteUiHelpers.baseKphForActivity(data.activity, 0)) || 0;
        if (baseKph > 0) opts.baseKph = baseKph;
      }
    } catch (_) { /* no table — keep the engine default */ }
    var pace = null;
    try { pace = WC.paceSummary(list, opts); } catch (_) { pace = null; }
    if (!pace || !pace.ok) {
      return { ok: false, text: _t('widget.tripRoute.paceNeutral', 'Check in twice to track your pace') };
    }
    var mins = String(Math.abs(pace.minutesAhead));
    return {
      ok: true,
      text: pace.minutesAhead >= 0
        ? _t('widget.tripRoute.paceAhead', '{n} min ahead of plan').replace('{n}', mins)
        : _t('widget.tripRoute.paceBehind', '{n} min behind plan').replace('{n}', mins)
    };
  }

  // Cumulative km-along-route for one waypoint (null when the stats carry no
  // per-waypoint legs).
  function _alongKm(stats, i) {
    var legs = stats && stats.legs;
    if (!legs || !Array.isArray(legs) || i <= 0 || i >= legs.length) return null;
    return (typeof legs[i] === 'number' && isFinite(legs[i])) ? legs[i] : null;
  }

  // The current-waypoint row's parts: where the trip is, the elevation + km
  // along route, the pace vs plan and the one-tap check-in. Built from the
  // SAME `state` the pills and markers use, so the three cannot disagree.
  // Returns null when there is nothing to check in (no route / no pointer).
  function _hereRow(data, stats, state) {
    if (!state || !state.total) return null;
    if (state.complete) {
      var doneLbl = _t('widget.tripRoute.routeComplete', 'Route complete');
      return {
        cls: 'tr-here tr-here--done',
        aria: doneLbl,
        inner: '<div class="tr-here-info">'
          // One line: the label already says the route is complete, and the
          // pills below carry which waypoints made it so. The second line was
          // a 20px restatement of the same sentence.
          + '<span class="tr-here-lbl">✓ ' + _esc(doneLbl) + '</span>'
          + '</div>'
      };
    }
    if (state.currentId == null || state.currentIndex < 0) return null;
    var wps = data.waypoints || [];
    var cur = wps[state.currentIndex] || {};
    var name = _wpLabel(cur) || ('#' + (state.currentIndex + 1));
    var elev = _fmtElev(cur.elev != null ? cur.elev : cur.z);
    var km = _alongKm(stats, state.currentIndex);
    // If a previous waypoint is checked in, the current unchecked waypoint is
    // the NEXT target (in transit toward it), not the user's current location.
    var inTransitToCurrent = false;
    if (state.currentIndex > 0 && state.passed) {
      var prev = wps[state.currentIndex - 1];
      var prevId = _wpId((typeof window !== 'undefined') ? window.WaypointCheckins : null, prev, state.currentIndex - 1);
      inTransitToCurrent = !!(state.passed[prevId] || state.passed['wp-' + (state.currentIndex - 1)]);
    }
    var prevKm = (inTransitToCurrent && state.currentIndex > 0) ? _alongKm(stats, state.currentIndex - 1) : null;
    var legKm = (km != null && prevKm != null) ? Math.max(0, km - prevKm) : (km != null ? km : null);
    var meta;
    if (inTransitToCurrent) {
      meta = (elev !== '--' ? '⛰️ ' + elev + (legKm != null ? ' · ' : '') : '')
        + (legKm != null ? _fmtDist(legKm) + ' ' + _t('widget.tripRoute.toGo', 'to go') : '');
    } else {
      meta = (elev !== '--' ? '⛰️ ' + elev + (km != null ? ' · ' : '') : '')
        + (km != null ? _fmtDist(km) + ' ' + _t('widget.tripRoute.alongRoute', 'along route') : '');
    }
    var pace = _paceInfo(data, stats);
    var isLast = (state.currentIndex === state.total - 1);
    var isDerivedReturn = !!(data && data._derivedReturnTrip && isLast);
    var isSimpleRound = !!(data && data._derivedReturnTrip && state.total === 2);
    var btnText = _t('widget.tripRoute.checkIn', 'Check in');
    var btnAria = _t('widget.tripRoute.checkInAria', 'Check in at {name}').replace('{name}', name);
    if (isDerivedReturn) {
      // Derived return for simple out-and-back: first check-in is start, second is return.
      var startId = _wpId((typeof window !== 'undefined') ? window.WaypointCheckins : null, wps[0], 0);
      var departed = !!(state.passed && state.passed[startId]);
      btnText = departed ? _t('widget.activeTrip.route.checkInReturn', 'Check In Return') : _t('widget.activeTrip.route.checkInStart', 'Check In at Start');
      btnAria = btnText + ': ' + name;
    } else if (isLast && !isSimpleRound) {
      btnText = _t('widget.activeTrip.route.checkInDestination', 'Check In Destination');
      btnAria = btnText + ': ' + name;
    }
    var hereLbl = inTransitToCurrent
      ? _t('widget.tripRoute.headingTo', 'Heading to')
      : _t('widget.tripRoute.here', 'You are here');
    return {
      cls: 'tr-here',
      aria: inTransitToCurrent ? _t('widget.tripRoute.nextAria', 'Next waypoint') : _t('widget.tripRoute.currentAria', 'Current waypoint'),
      inner: '<div class="tr-here-info">'
        + '<span class="tr-here-lbl">📍 ' + _esc(hereLbl) + '</span>'
        + '<span class="tr-here-name">' + _esc(name) + '</span>'
        + (meta ? '<span class="tr-here-meta">' + _esc(meta) + '</span>' : '')
        + (pace ? '<span class="tr-here-pace' + (pace.ok ? '' : ' tr-here-pace--neutral') + '">⏱️ ' + _esc(pace.text) + '</span>' : '')
        + '</div>'
        + '<button type="button" class="ul-cta ul-cta--primary tr-checkin-btn" data-tr-checkin="' + state.currentIndex + '"'
        + ' aria-label="' + _esc(btnAria) + '">'
        + '<span aria-hidden="true">⚡</span> ' + _esc(btnText)
        + '</button>'
    };
  }

  // ── Breaks ──────────────────────────────────────────────────────────
  // A logged pause (user request: "a way to check in a temporary stop ... or a
  // break. we should log it"). It is NOT a third check-in: a check-in moves the
  // progress pointer and feeds the pace math, so saying "I sat down for ten
  // minutes" that way would report the trip further along and slower than it
  // is. The record lives in the SAME on-trail store, in its own list.
  function _breakClock(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '--:--';
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function _breakRowParts(list) {
    var open = null;
    var last = null;
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!b) continue;
      if (b.endedAt == null) open = b;
      last = b;
    }
    var label;
    var action;
    if (open) {
      label = _t('widget.tripRoute.breakOn', 'On break since {time}')
        .replace('{time}', _breakClock(open.startedAt));
      action = '<button type="button" class="tr-break-btn tr-break-btn--end" data-tr-break="end" aria-label="'
        + _esc(_t('widget.tripRoute.breakEndAria', 'End the break')) + '">☕ '
        + _esc(_t('widget.tripRoute.breakEnd', 'End break')) + '</button>';
    } else {
      var lastTxt = '';
      if (last && last.endedAt != null) {
        var mins = Math.max(1, Math.round((last.endedAt - last.startedAt) / 60000));
        lastTxt = _t('widget.tripRoute.breakLast', 'Last break {n} min').replace('{n}', String(mins));
      }
      label = lastTxt || _t('widget.tripRoute.breakHint', 'Taking a longer stop? Log it so the day accounts for it.');
      action = '<button type="button" class="tr-break-btn" data-tr-break="start" aria-label="'
        + _esc(_t('widget.tripRoute.breakStartAria', 'Log a break')) + '">☕ '
        + _esc(_t('widget.tripRoute.breakStart', 'Take a break')) + '</button>';
    }
    return { open: !!open, inner: '<span class="tr-break-txt">' + _esc(label) + '</span>' + action };
  }

  function _breakListFor(data) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.loadBreaks !== 'function' || typeof window === 'undefined'
        || !window.localStorage) return null;
    try { return WC.loadBreaks(window.localStorage, _routeKey(data)) || []; } catch (_) { return null; }
  }

  function _breakRowHtml(data) {
    var list = _breakListFor(data);
    if (!list) return '';
    var parts = _breakRowParts(list);
    return '<div class="tr-break-row' + (parts.open ? ' is-open' : '') + '" data-tr-break-row role="group" aria-label="'
      + _esc(_t('widget.tripRoute.breakRow', 'Breaks')) + '">' + parts.inner + '</div>';
  }

  // Swap the row in place from the store as it is NOW, so logging a break never
  // re-renders the card (a re-render would tear down and re-boot Leaflet).
  function _refreshBreakRow(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var row = slotEl.querySelector('[data-tr-break-row]');
    var list = _breakListFor(data);
    if (!row || !list) return;
    var parts = _breakRowParts(list);
    row.innerHTML = parts.inner;
    if (typeof row.setAttribute === 'function') {
      row.setAttribute('class', 'tr-break-row' + (parts.open ? ' is-open' : ''));
    }
  }

  // Delegated off the widget root (same reason as the check-in and resupply
  // rows): the row's state changes in place, so no handler is orphaned by it.
  function _wireBreak(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var root = slotEl.querySelector('.tr-widget-root');
    if (!root || root.__trBreakWired || typeof root.addEventListener !== 'function') return;
    root.__trBreakWired = true;
    root.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      var btn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-break]') : null;
      if (!btn) return;
      if (ev.stopPropagation) ev.stopPropagation();
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (!WC || typeof window === 'undefined' || !window.localStorage) return;
      // ONE write for both surfaces that offer a pause (audit 2026-11): the
      // store's `toggleTripBreak`/`endTripBreak` own the load → flip → save. The
      // bucket is passed EXPLICITLY — this card resolves its own key from the
      // route data, and letting the store re-derive it from the draft could
      // write under a different one than the row below reads.
      var key = _routeKey(data);
      var out = btn.getAttribute('data-tr-break') === 'end'
        ? (typeof WC.endTripBreak === 'function' ? WC.endTripBreak(window.localStorage, data, Date.now(), key) : null)
        : (typeof WC.toggleTripBreak === 'function' ? WC.toggleTripBreak(window.localStorage, data, Date.now(), key) : null);
      if (!out) return;
      _refreshBreakRow(slotEl, data);
    });
  }

  function _hereRowHtml(data, stats, state) {
    var row = _hereRow(data, stats, state);
    if (!row) return '';
    return '<div class="' + row.cls + '" data-tr-here role="group" aria-label="' + _esc(row.aria) + '">'
      + row.inner + '</div>';
  }

  // Record a check-in for the waypoint at `idx` through the shared store.
  // Returns false when the store is absent (pre-boot / sandbox) or the index
  // is unknown — the caller then leaves the card untouched rather than
  // pretending something was saved.
  function _recordCheckin(data, idx) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.recordCheckin !== 'function' || typeof WC.saveCheckins !== 'function') return false;
    var wp = (data.waypoints || [])[idx];
    if (!wp) return false;
    var routeKey = _routeKey(data);
    var rec = { wpId: _wpId(WC, wp, idx), routeKey: routeKey, timestamp: Date.now() };
    if (typeof wp.lat === 'number' && isFinite(wp.lat)
        && typeof wp.lon === 'number' && isFinite(wp.lon)) {
      rec.lat = wp.lat;
      rec.lon = wp.lon;
    }
    try {
      var list = WC.loadCheckins(window.localStorage, routeKey) || [];
      // Idempotent: a waypoint that already carries a record is never written
      // twice. A double-tap (or a stale button) would otherwise add a second
      // timestamp for the same waypoint and skew the pace computation.
      for (var e = 0; e < list.length; e++) {
        if (list[e] && String(list[e].wpId) === rec.wpId) return false;
      }
      WC.saveCheckins(WC.recordCheckin(list, rec), window.localStorage);
      return true;
    } catch (_) { return false; }
  }

  // Swap the row in place from the store as it is NOW. The row is re-rendered
  // (not re-mounted) so a check-in never tears down and re-boots Leaflet. The
  // outer class + aria-label are re-applied too, because a check-in moves the
  // row between states (current → done → complete).
  function _refreshHereRow(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var row = slotEl.querySelector('[data-tr-here]');
    if (!row) return;
    var built = _hereRow(data, _computeStats(data), _checkinState(data));
    if (!built) { row.innerHTML = ''; return; }
    if (typeof row.setAttribute === 'function') {
      row.setAttribute('class', built.cls);
      row.setAttribute('aria-label', built.aria);
    }
    row.innerHTML = built.inner;
  }

  // ── Data ───────────────────────────────────────────────────────────

  // Canonical trip-route assembler (same source as the AT map button).
  // props.routeData overrides the live read for tests / pre-assembled hosts.
  /**
   * The geometry vertex where the WALKED track ends, or -1 when nothing is
   * behind the user yet — the ONE shared rule
   * (RouteUiHelpers.routeCoveredEndIndex), fed by the check-ins this card
   * already renders (the pills' own state, so the line can never disagree with
   * them). The stop indices come from the canonical id derivation
   * (WaypointCheckins.waypointId) under the same rule the store writes with.
   */
  function _coveredEndIndex(data, lineLatLngs, state) {
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (!RH || typeof RH.routeCoveredEndIndex !== 'function') return -1;
      if (!lineLatLngs || lineLatLngs.length < 3) return -1;
      if (!state || !state.done) return -1;
      var wps = (data && data.waypoints) || [];
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var stops = (typeof RH.routeStopPositions === 'function') ? RH.routeStopPositions(data) : [];
      var done = [];
      for (var i = 0; i < wps.length; i++) {
        if (state.passed[_wpId(WC, wps[i], i)]) done.push(i);
      }
      return RH.routeCoveredEndIndex({
        stopPositions: stops,
        doneIndices: done,
        lineLength: lineLatLngs.length,
        complete: !!state.complete,
        // A manual route is drawn from its located stops, so the split is a
        // position on that chain rather than a vertex of a geometry it has not
        // got. Same predicate the line resolver itself branches on.
        stopChain: !_hasRouteGeometry(data)
      });
    } catch (_) { return -1; }
  }

  function _readDraftForRoute() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalGetDesignerDraft === 'function') {
        return window.globalGetDesignerDraft() || null;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        return raw ? JSON.parse(raw) : null;
      }
    } catch (_) {}
    return null;
  }

  // Simple hand-built out-and-back (no destination/routeId, start only): the trip
  // ends by returning to the start, so the check-in chain includes a derived
  // Return stop (Trail Companion / Active Trip semantics). Append a virtual
  // return waypoint so this surface shows "start check-in -> return pending"
  // instead of a dead-end start-only card or premature completion.
  function _withDerivedReturn(data) {
    data = data || { routeId: null, routeName: '', routeFeature: null, transportMode: 'walk', waypoints: [], pendingNames: [] };
    var wps = Array.isArray(data.waypoints) ? data.waypoints.slice() : [];
    try {
      var draft = _readDraftForRoute();
      var hasReturn = !!(draft && !draft.destination && !draft.routeId && wps.length === 1);
      if (!hasReturn) return data;
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var returnId = (WC && WC.RETURN_WP_ID) ? String(WC.RETURN_WP_ID) : 'wp-return';
      var start = wps[0] || {};
      var startName = _wpLabel(start) || String(data.startPoint || draft.startPoint || '').trim();
      var retName = _t('widget.tripRoute.returnStop', 'Return');
      if (startName) {
        retName = _t('widget.tripRoute.returnTo', 'Return to {name}').replace('{name}', startName);
      }
      var ret = { id: returnId, name: retName, type: 'dest', _derivedReturn: true };
      if (typeof start.lat === 'number' && isFinite(start.lat)) ret.lat = start.lat;
      if (typeof start.lon === 'number' && isFinite(start.lon)) ret.lon = start.lon;
      if (start.elev != null) ret.elev = start.elev;
      wps.push(ret);
      var out = {};
      for (var k in data) { if (Object.prototype.hasOwnProperty.call(data, k)) out[k] = data[k]; }
      out.waypoints = wps;
      out._derivedReturnTrip = true;
      return out;
    } catch (_) {
      return data;
    }
  }

  function _readRoute(props) {
    props = props || {};
    if (props.routeData && props.routeData.waypoints) return _withDerivedReturn(props.routeData);
    if (typeof window !== 'undefined' && typeof window.globalGetActiveTripRoute === 'function') {
      try {
        var data = window.globalGetActiveTripRoute();
        if (data && Array.isArray(data.waypoints)) return _withDerivedReturn(data);
      } catch (_) {}
    }
    return { routeId: null, routeName: '', routeFeature: null, transportMode: 'walk', waypoints: [], pendingNames: [] };
  }

  /** Does this route carry a drawn track (the router's polyline)?
   *
   *  A CALCULATED route's shape lives in `routeFeature.geometry.coordinates`
   *  (the ORS LineString) — the same field the map panel, the Saved Routes
   *  preview and the exporters read. The stop list is annotation on top of it.
   */
  function _hasRouteGeometry(data) {
    var feat = data && data.routeFeature;
    var coords = (feat && feat.geometry && Array.isArray(feat.geometry.coordinates))
      ? feat.geometry.coordinates
      : ((data && data.feature && data.feature.geometry
          && Array.isArray(data.feature.geometry.coordinates)) ? data.feature.geometry.coordinates : null);
    return !!coords && coords.length >= 2;
  }

  /** The latlngs the map's route line is drawn from.
   *
   *  Geometry FIRST, stops second. Drawing the preview from the waypoint list
   *  alone turned every calculated route back into straight hops between its
   *  stops — the route was loaded and the numbers were right, but the line the
   *  user calculated was nowhere on screen (user report: "it loads the route
   *  but it is not displaying the calculated route"). The conversion goes
   *  through the shared map module's converter (the one the Saved Routes
   *  preview uses) so the shapes cannot drift; a local fallback keeps the
   *  widget working before that bridge is up.
   */
  function _routeLineLatLngs(data, wpLatLngs) {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RH && typeof RH.routeLineLatLngs === 'function') {
      try { return RH.routeLineLatLngs(data, wpLatLngs); } catch (_) { /* fall through */ }
    }
    return Array.isArray(wpLatLngs) ? wpLatLngs : [];
  }

  // Stats: saved route carries real distance/ascent/descent/duration; the
  // trip's own start → destination fallback computes straight-line distance
  // via haversine and reports null where no data exists (never fabricated).
  // When the shared RouteUiHelpers bridge exposes computeRouteStats (the
  // canonical aggregator the map panel + designer preview card consume), USE
  // IT — descent + per-waypoint legs come from one shared source (user
  // request: the widget and the td-canvas-map-card must never diverge).
  function _computeStats(data) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.computeRouteStats === 'function') {
      try {
        var shared = window.RouteUiHelpers.computeRouteStats(data || {});
        if (shared && typeof shared === 'object') return shared;
      } catch (_) { /* corrupt input — fall through to local */ }
    }
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var dist = (typeof data.distance === 'number' && isFinite(data.distance)) ? data.distance : null;
    var ascent = (typeof data.ascent === 'number' && isFinite(data.ascent)) ? data.ascent : null;
    var descent = (typeof data.descent === 'number' && isFinite(data.descent)) ? data.descent : null;
    var duration = (typeof data.duration === 'number' && isFinite(data.duration)) ? data.duration : null;
    if (dist == null) {
      dist = 0;
      for (var i = 1; i < wps.length; i++) {
        var a = wps[i - 1], b = wps[i];
        if (!a || !b || typeof a.lat !== 'number' || typeof a.lon !== 'number' ||
            typeof b.lat !== 'number' || typeof b.lon !== 'number') continue;
        dist += _haversineKm(a.lat, a.lon, b.lat, b.lon);
      }
      dist = Math.round(dist * 10) / 10;
    }
    // Per-waypoint cumulative km legs (waypoint-only routes) so popups can
    // show km-along-route + proportional leg durations.
    var legs = [];
    var cum = 0;
    for (var li = 0; li < wps.length; li++) {
      if (li > 0) {
        var wa = wps[li - 1], wb = wps[li];
        if (wa && wb && typeof wa.lat === 'number' && typeof wa.lon === 'number' &&
            typeof wb.lat === 'number' && typeof wb.lon === 'number') {
          cum += _haversineKm(wa.lat, wa.lon, wb.lat, wb.lon);
        }
      }
      legs.push(Math.round(cum * 100) / 100);
    }
    return {
      dist: dist == null ? null : dist,
      ascent: ascent,
      descent: descent,
      duration: duration,
      count: wps.length,
      legs: legs
    };
  }

  // Transport mode label (walk/cycle/car/bus from the saved-route contract)
  // via the shared RouteUiHelpers vocabulary, with a tiny local fallback.
  function _modeMeta(mode) {
    var emoji = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' }[mode] || '';
    var label = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' }[mode] || '';
    if (typeof window !== 'undefined' && window.RouteUiHelpers) {
      var RH = window.RouteUiHelpers;
      if (RH.TRANSPORT_EMOJI && RH.TRANSPORT_LABELS) {
        emoji = RH.TRANSPORT_EMOJI[mode] || emoji;
        label = RH.TRANSPORT_LABELS[mode] || label;
      }
    }
    return { emoji: emoji, label: label };
  }

  // Proportional per-leg duration (seconds) from a known total: each leg
  // gets its km share of the trip duration. Null when no total duration.
  function _legDurationSec(stats, idx) {
    if (!stats || typeof stats.duration !== 'number' || !isFinite(stats.duration) || stats.duration <= 0) return null;
    var legs = stats.legs || [];
    var totalKm = stats.dist;
    if (!totalKm || totalKm <= 0 || idx <= 0 || idx >= legs.length) return null;
    var prev = legs[idx - 1] || 0;
    var legKm = legs[idx] - prev;
    if (legKm <= 0) return null;
    return Math.round(stats.duration * (legKm / totalKm));
  }

  // ── Rendering ──────────────────────────────────────────────────────

  // Stats strip — FIVE figures plus the transport mode in TWO rows (user
  // request: "condense tr-stats and tr-mode into 2 rows"). One grid does it:
  // three cells per row, the mode occupying the sixth cell, so the card cannot
  // grow a third row as the values widen. The mode used to be its own pill row
  // between the strip and the waypoint pills — three stacked rows for what is
  // one block of trip facts.
  // Duration cell — the route's own routing ETA when it has one, otherwise the
  // shared ESTIMATE (distance + elevation at the activity's pace). A manual
  // chain has no ETA by definition, so the cell used to read `--` for a route
  // whose length both the strip and the map already knew (user report: "why we
  // are not able to show this? this is the estimated duration"). The estimate
  // is marked `~` + "est." so it is never read as a measured figure.
  // The rule itself is shared (RouteUiHelpers.routeDurationDisplay), so the
  // card strips and the full panel cannot mark a derived figure differently.
  function _durationCell(data, stats) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers
          && typeof window.RouteUiHelpers.routeDurationDisplay === 'function') {
        var cell = window.RouteUiHelpers.routeDurationDisplay(data, stats);
        if (cell && typeof cell.text === 'string') return cell;
      }
    } catch (_) { /* partial boot — fall through to the measured-only cell */ }
    return { text: _fmtDur(stats && stats.duration), estimated: false };
  }

  function _statsStripHtml(stats, modeHtml, data) {
    var dur = _durationCell(data, stats);
    // A cell with no figure is a GAP, not information (user report: a route
    // with nothing measured printed "0,0 km" beside three "--" tiles and a
    // waypoint count, i.e. a whole second row of absences). Cells are built
    // only when they carry a value, so the same 3-column grid packs them into
    // one row instead of two.
    var cells = [];
    // A route with no located stop has no length to show: `_computeStats`
    // reports 0 for it, and "0,0 km" is a fabricated figure, not a fact.
    if (typeof stats.dist === 'number' && isFinite(stats.dist) && stats.dist > 0) {
      cells.push('<div class="tr-stat"><div class="tr-stat-val accent">' + _esc(_fmtDist(stats.dist))
        + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.distance', 'Distance')) + '</div></div>');
    }
    if (stats.ascent != null && isFinite(Number(stats.ascent))) {
      cells.push('<div class="tr-stat"><div class="tr-stat-val green">' + _esc(_fmtElev(stats.ascent))
        + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.ascent', 'Ascent')) + '</div></div>');
    }
    if (stats.descent != null && isFinite(Number(stats.descent))) {
      cells.push('<div class="tr-stat"><div class="tr-stat-val pink">' + _esc(_fmtElev(stats.descent))
        + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.descent', 'Descent')) + '</div></div>');
    }
    if (dur && dur.text && dur.text !== '--') {
      cells.push('<div class="tr-stat' + (dur.estimated ? ' tr-stat--est' : '') + '"'
        + (dur.estimated ? ' title="' + _esc(_t('widget.tripRoute.durationEstimated', 'Estimated from this route\u2019s distance and elevation \u2014 it carries no routing ETA')) + '"' : '') + '>'
        + '<div class="tr-stat-val">' + _esc(dur.text) + '</div>'
        + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.duration', 'Duration'))
          + (dur.estimated ? ' ' + _esc(_t('widget.tripRoute.estSuffix', 'est.')) : '') + '</div></div>');
    }
    if (stats.count) {
      cells.push('<div class="tr-stat"><div class="tr-stat-val">' + stats.count
        + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.waypoints', 'Waypoints')) + '</div></div>');
    }
    if (modeHtml) cells.push(modeHtml);
    return '<div class="tr-stats">' + cells.join('') + '</div>';
  }

  function _wpPillHtml(wp, i, total, state, tags) {
    var type = _wpType(i, total);
    var typeLabel = type === 'start' ? _t('widget.tripRoute.start', 'Start')
      : type === 'dest' ? _t('widget.tripRoute.dest', 'Destination')
      : _t('widget.tripRoute.stop', 'Stop');
    var ico = type === 'start' ? '📍' : (type === 'dest' ? '🏁' : '🔹');
    var jumpAria = _t('widget.tripRoute.jumpAria', 'Jump to {name}').replace('{name}', _wpLabel(wp) || String(i + 1));
    // Check-in state, baked at render so it survives a re-render and can be
    // toggled in place (classes + aria-current) when the pointer moves.
    var id = _wpId((typeof window !== 'undefined') ? window.WaypointCheckins : null, wp, i);
    var done = !!(state && state.passed[id]);
    var current = !!(state && state.currentId != null && state.currentId === id);
    // Resupply: the pill is marked when THIS waypoint is one of the stops the
    // user tagged (the ⬡ itself is the pill's own `::after`, so a tag toggled in
    // place can add and remove the badge — a span baked into this markup could
    // only ever be added by a full re-render).
    var tagged = !!(tags && tags.byId && tags.byId[id]);
    var resupplyAria = tagged ? ' · ' + _t('widget.tripRoute.resupplyStopAria', 'resupply stop') : '';
    var cls = 'tr-wp-pill' + (done ? ' tr-wp-pill--done' : '') + (current ? ' tr-wp-pill--current' : '') + (tagged ? ' tr-wp-pill--resupply' : '');
    var ariaLabel = jumpAria + (resupplyAria ? ' · ' + resupplyAria : '');
    // The pill's pressed state IS its tick: a done waypoint that announces
    // aria-pressed="false" tells a screen reader the opposite of what the user
    // sees (the start/return pills were both ticked and both announced unpressed).
    return '<button type="button" class="' + cls + '" data-tr-wp="' + i + '" aria-pressed="' + (done ? 'true' : 'false') + '"'
      + (current ? ' aria-current="step"' : '')
      + ' aria-label="' + _esc(ariaLabel) + '">'
      + '<span class="tr-wp-ico" aria-hidden="true">' + ico + '</span>'
      + '<span class="tr-wp-txt">'
      + '<span class="tr-wp-type">' + _esc(typeLabel) + '</span>'
      + '<span class="tr-wp-name">' + _esc(_wpLabel(wp) || ('#' + (i + 1))) + '</span>'
      + '</span>'
      + '<span class="tr-wp-here" aria-hidden="true"></span>'
      + '</button>';
  }

  function _popupHtml(wp, i, total, stats, state, tags) {
    var type = _wpType(i, total);
    var typeLabel = type === 'start' ? _t('widget.tripRoute.start', 'Start')
      : type === 'dest' ? _t('widget.tripRoute.dest', 'Destination')
      : _t('widget.tripRoute.stop', 'Stop');
    // Waypoint elevation (the retired check-in card listed it per waypoint).
    var elev = _fmtElev(wp.elev != null ? wp.elev : wp.z);
    var extra = '';
    // Check-in state — the same pointer the pills mark.
    var id = _wpId((typeof window !== 'undefined') ? window.WaypointCheckins : null, wp, i);
    // The popup is its own context (Leaflet's own container, no `.tr-wp-pill`
    // ancestor), so the tagged waypoint names itself here rather than inheriting
    // the pill's `::after` badge.
    var tagged = !!(tags && tags.byId && tags.byId[id]);
    if (tagged) {
      extra += '<br><span class="tr-rs-badge-note">⬡ ' + _esc(_t('widget.tripRoute.resupplyStopAria', 'resupply stop')) + '</span>';
    }
    if (state && state.currentId != null && state.currentId === id) {
      // If previous waypoint is checked, this is the next target (in transit),
      // not the user's current position.
      var _inTransitPopup = false;
      if (i > 0 && state.passed) {
        _inTransitPopup = !!(state.passed['wp-' + (i - 1)]);
      }
      extra += '<br><span style="font-size:10px;opacity:0.85">📍 ' + _esc(_inTransitPopup
        ? _t('widget.tripRoute.headingTo', 'Heading to')
        : _t('widget.tripRoute.here', 'You are here')) + '</span>';
    } else if (state && state.passed[id]) {
      var at = (state.times && state.times[id]) ? ' · ' + state.times[id] : '';
      extra += '<br><span style="font-size:10px;opacity:0.85">✓ ' + _esc(_t('widget.tripRoute.checkedIn', 'Checked in') + at) + '</span>';
    }
    // km-along-route + proportional leg duration (user request: richer
    // waypoint popups). Both only render when real data exists.
    var legs = stats && stats.legs;
    if (legs && Array.isArray(legs) && i > 0 && typeof legs[i] === 'number') {
      var kmTxt = _fmtDist(legs[i]);
      var legDur = _legDurationSec(stats, i);
      var durTxt = legDur != null ? ' · ' + _fmtDur(legDur) : '';
      // Append — the check-in line above must survive.
      extra += '<br><span style="font-size:10px;opacity:0.75">' + _esc(kmTxt + ' along route' + durTxt) + '</span>';
    }
    return '<strong>' + _esc(_wpLabel(wp) || ('#' + (i + 1))) + '</strong>'
      + '<br><span style="font-size:10px;opacity:0.75">'
      + _esc(typeLabel + (elev !== '--' ? ' · ⛰️ ' + elev : '')) + '</span>' + extra;
  }

  function _routeName(data) {
    if (data.routeName && String(data.routeName).trim()) return String(data.routeName).trim();
    var wps = data.waypoints || [];
    if (wps.length >= 2) {
      var a = _wpLabel(wps[0]);
      var b = _wpLabel(wps[wps.length - 1]);
      if (a && b) return a + ' → ' + b;
    }
    return '';
  }

  /** The canonical preview host (mapLeaflet.mapPreviewHtml). Returns '' when
   *  the shared map module is absent — a degraded env loses the picture, it
   *  never gets a bespoke host that defeats the shared box and inline-chrome
   *  rules. `id: null` because this widget keeps its OWN Leaflet instance: the
   *  canonical contract asks a private preview not to grow a second
   *  #map-inline-container, which MapView.html's read-only detection reads by
   *  document id and the shared modal would otherwise mount into. */
  function _mapPreviewHostHtml() {
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    return (ml && typeof ml.mapPreviewHtml === 'function')
      ? ml.mapPreviewHtml({
        ariaLabel: _t('widget.tripRoute.mapAria', 'Route preview map'),
        id: null,
        extraClass: 'tr-map-host'
      })
      : '';
  }

  /**
   * The resupply-stop toggle row — the user tagging where they can restock.
   *
   * One chip per INTERIOR waypoint (index 1..n-2): the trailhead is where the
   * user sets out with what they carry and the destination is where they end, so
   * neither is a resupply stop on the way (the store's boundary derivation
   * refuses both for the same reason — a leg with nothing in front of it is not
   * a leg). Under three waypoints there is nothing to tag, so no row.
   */
  function _resupplyRowHtml(data, tags) {
    var wps = (data && data.waypoints) || [];
    // null = the store module is absent (pre-boot / sandbox): render nothing
    // rather than a row whose buttons cannot work.
    if (!tags || wps.length < 3) return '';
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var chips = '';
    for (var i = 1; i < wps.length - 1; i++) {
      var on = !!tags.byId[_wpId(WC, wps[i], i)];
      var label = _wpLabel(wps[i]) || ('#' + (i + 1));
      chips += '<button type="button" class="tr-rs-chip" data-tr-rs="' + i + '" aria-pressed="' + (on ? 'true' : 'false') + '"'
        + ' aria-label="' + _esc(_t('widget.tripRoute.resupplyToggleAria', 'Toggle resupply stop at {name}').replace('{name}', label)) + '">'
        + '⬡ ' + _esc(label) + '</button>';
    }
    return '<div class="tr-rs-row" role="group" aria-label="' + _esc(_t('widget.tripRoute.resupplyRow', 'Resupply stops')) + '">'
      + '<span class="tr-rs-cap">' + _esc(_t('widget.tripRoute.resupplyCap', 'Resupply')) + '</span>'
      + chips
      + '<span class="tr-rs-hint">' + _esc(_t('widget.tripRoute.resupplyHint', 'Tag where you can restock water + food')) + '</span>'
      + '</div>';
  }

  function _buildBody(slotEl, data, opts, state) {
    opts = opts || {};
    var stats = _computeStats(data);
    var name = _routeName(data);
    var pills = '';
    var wps = data.waypoints || [];
    var tags = _resupplyTags(data);
    for (var i = 0; i < wps.length; i++) pills += _wpPillHtml(wps[i], i, wps.length, state, tags);
    var mode = _modeMeta(data.transportMode);
    var modeHtml = mode.label
      ? '<div class="tr-stat tr-stat--mode" title="' + _esc(_t('widget.tripRoute.transportMode', 'Transport mode')) + '">'
        + '<div class="tr-stat-val tr-stat-mode-val">' + _esc(mode.emoji) + ' ' + _esc(mode.label) + '</div>'
        + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.mode', 'Mode')) + '</div>'
        + '</div>'
      : '';
    var startOnlyHtml = '';
    // Start-only mode (user request): an active trip has at least a start
    // point (the assembler returns a 1-waypoint list when no destination /
    // saved route exists) — show the origin pin + name instead of the
    // dead-end empty state.
    //
    // A start-only trip states each thing ONCE (user report: "we are repeating
    // info"). It has no route, so the stats strip printed "0,0 km" beside four
    // "--" cells and "1 waypoint" — three restatements of the same absence —
    // and the single waypoint pill named the same place the block below already
    // names. Both are omitted in this mode; the block IS the card's content.
    if (opts.startOnly && wps.length === 1) {
      var startLabel = _wpLabel(wps[0]) || data.startPoint || '';
      startOnlyHtml = '<div class="tr-startonly">'
        + '<span class="tr-startonly-lbl">📍 ' + _esc(_t('widget.tripRoute.startOnly', 'Trip start')) + '</span>'
        + '<span class="tr-startonly-name">' + _esc(startLabel) + '</span>'
        + '<span class="tr-startonly-desc">' + _esc(_t('widget.tripRoute.startOnlyDesc', 'Set a destination to calculate and display the full route.')) + '</span>'
        + '</div>';
    }
    var mapPlaceholder = '';
    if (!opts.startOnly) {
      mapPlaceholder = '<div class="tr-map-placeholder" id="tr-map-placeholder">🗺️ ' + _esc(_t('widget.tripRoute.mapLoading', 'Loading map…')) + '</div>';
    }
    var timingHtml = '';
    if (!opts.startOnly) {
      try {
        var _td = _readDraftForRoute();
        var _sMs = 0, _eMs = 0;
        if (_td && _td.startDate) { var _sd2 = new Date(_td.startDate); if (!isNaN(_sd2.getTime())) _sMs = _sd2.getTime(); }
        if (_td && (_td.endDate || _td.end)) { var _ed2 = new Date(_td.endDate || _td.end); if (!isNaN(_ed2.getTime())) _eMs = _ed2.getTime(); }
        var _sLabel = '', _eLabel = '';
        var _fmtT = function(ms){ try { return new Date(ms).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}); } catch(_){ return ''; } };
        var _fmtSched = function(v){ var _sv=(v==null)?'':String(v).trim(); if(!_sv) return ''; var _d=new Date(_sv); if(!isNaN(_d.getTime())){ try { return _d.toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}); } catch(_){} } var _m=/^(\d{1,2}):(\d{2})/.exec(_sv); return _m?((_m[1].length===1?'0':'')+_m[1]+':'+_m[2]):''; };
        try {
          var _sched = (_td && _td.itinerarySchedule && typeof _td.itinerarySchedule === 'object' && !Array.isArray(_td.itinerarySchedule)) ? _td.itinerarySchedule : null;
          var _stops = (_sched && Array.isArray(_sched.stops)) ? _sched.stops : [];
          for (var _si = 0; _si < _stops.length; _si++) {
            var _ss = _stops[_si]; if (!_ss) continue;
            if (!_sLabel && _ss.plannedDepartureAt && (_ss.kind === 'start' || _ss.index === 0 || String(_ss.waypointId||'') === 'wp-0')) _sLabel = _fmtSched(_ss.plannedDepartureAt);
            if (!_eLabel && (_ss.kind === 'return' || _ss.kind === 'destination') && (_ss.plannedArrivalAt || _ss.plannedDepartureAt)) _eLabel = _fmtSched(_ss.plannedArrivalAt || _ss.plannedDepartureAt);
          }
          if (!_sLabel) { for (var _sj = 0; _sj < _stops.length; _sj++) { var _ss2 = _stops[_sj]; if (_ss2 && _ss2.plannedDepartureAt) { _sLabel = _fmtSched(_ss2.plannedDepartureAt); break; } } }
          // The reverse fallback must not hand back the START stop: an
          // origin-only trip's plan has one stop, so its departure was being
          // printed as "planned return: <same time as start>" — a return that
          // is the same instant as departure is the same event, not a plan.
          if (!_eLabel) { for (var _sk = _stops.length - 1; _sk >= 0; _sk--) { var _ss3 = _stops[_sk]; if (!_ss3 || _ss3.kind === 'start' || _ss3.index === 0) continue; if (_ss3.plannedArrivalAt || _ss3.plannedDepartureAt) { _eLabel = _fmtSched(_ss3.plannedArrivalAt || _ss3.plannedDepartureAt); break; } } }
        } catch (_) {}
        if (!_sLabel && _sMs) _sLabel = _fmtT(_sMs);
        if (!_eLabel && _eMs) _eLabel = _fmtT(_eMs);
        // A "return" that reads exactly like the start is not a separate plan.
        if (_eLabel && _sLabel && _eLabel === _sLabel) _eLabel = '';
        if (_sLabel || _eLabel) {
          var parts = [];
          if (_sLabel) parts.push(_t('widget.activeTrip.route.plannedStartShort','Start') + ': ' + _sLabel);
          if (_eLabel) parts.push(_t('widget.activeTrip.route.plannedReturnShort','Return') + ': ' + _eLabel);
          if (parts.length) timingHtml = '<div class="tr-timing" style="font-size:9.5px;color:var(--text-tertiary,#64748b);display:flex;gap:10px;flex-wrap:wrap;margin:0 1px;">' + parts.map(function(x){return '<span>'+_esc(x)+'</span>';}).join('') + '</div>';
        }
      } catch (_) {}
    }
    var body = ''
      + '<div class="tr-body">'
      + '<div class="tr-map-stack">'
      + _mapPreviewHostHtml()
      + mapPlaceholder
      + '</div>'
      + (opts.startOnly ? '' : _statsStripHtml(stats, modeHtml, data))
      + (opts.startOnly ? '' : timingHtml)
      + startOnlyHtml
      // In start-only mode the trip begins where the user already is, so
      // the "You are here / Check in" row would duplicate the start location
      // and offer a meaningless check-in. The start-only block above is the
      // right place to read that location.
      + (opts.startOnly ? '' : _hereRowHtml(data, stats, state))
      // A closed loop offers no "taking a longer stop?" prompt: there is no
      // remaining day to account for, and the 44px CTA was the tallest row
      // left under a finished route.
      + (opts.startOnly || (state && state.complete) ? '' : _breakRowHtml(data))
      + (opts.startOnly ? '' : '<div class="tr-wp-row" role="group" aria-label="' + _esc(_t('widget.tripRoute.waypoints', 'Waypoints')) + '">' + pills + '</div>')
      + (opts.startOnly ? '' : _resupplyRowHtml(data, tags))
      + '</div>';
    return { body: body, name: name, stats: stats, tags: tags };
  }

  // The collapsed row's one-line summary. Same rule as the strip: a route with
  // no located stop has no length, so it is left out instead of read as "0,0
  // km"; the waypoint count is a fact either way.
  function _miniSubStats(stats, state) {
    var parts = [];
    if (stats && typeof stats.dist === 'number' && isFinite(stats.dist) && stats.dist > 0) {
      parts.push(_fmtDist(stats.dist));
    }
    if (stats && stats.count) parts.push(stats.count + ' ' + _t('widget.tripRoute.waypoints', 'Waypoints'));
    if (state && state.done) parts.push(state.done + '/' + state.total);
    return parts.join(' · ');
  }

  function _renderPopulated(slotEl, props, data, opts) {
    opts = opts || {};
    var name = _routeName(data);
    var stats = _computeStats(data);
    // "Where are we on this route" — the check-in pointer, resolved once and
    // handed to the pills, the mini preview and the map markers so all three
    // name the same waypoint.
    var state = _checkinState(data);
    var meta = data.routeName ? _esc(name.length > 22 ? name.substring(0, 21) + '…' : name) : '';
    var h = window.BaseWidget.header('🗺️', _t('widget.title.tripRoute', 'Trip Route'), meta, {
      titleId: 'trip-route-widget-title',
      i18nKey: 'widget.title.tripRoute'
    });
    var mini = '<div class="widget-mini-preview tr-mini-preview">'
      + '<div class="tr-mp-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>'
      + '<div class="tr-mp-txt">'
      + '<div class="tr-mp-name">' + _esc(name || (opts.startOnly
        ? _t('widget.tripRoute.startOnlyMiniName', 'Start set — no route yet')
        : _t('widget.title.tripRoute', 'Trip Route'))) + '</div>'
      + '<div class="tr-mp-sub" data-bind="tr-mp-sub">' + (opts.startOnly
        ? _esc(_t('widget.tripRoute.startOnlyMiniSub', '📍 Trip start set — add a destination'))
        : _esc(_miniSubStats(stats, state)))
      + '</div>'
      + '</div>'
      + '</div>';
    slotEl.innerHTML = '<style>' + TR_CSS + '</style>' + window.BaseWidget.container(
      h + mini + '<div class="tr-widget-root">' + _buildBody(slotEl, data, opts, state).body + '</div>',
      null,
      { labelledBy: 'trip-route-widget-title' }
    );
    _wire(slotEl, props, data, opts);
    _wireCheckinSync(slotEl, data);
    _wireResupplySync(slotEl, data);
    // Deferred so the synchronous AT step-layout mini pass (which runs right
    // after mountProfile) has applied data-widget-state="mini" before we
    // decide — a card that is about to collapse must not boot Leaflet.
    try { setTimeout(function () { _ensureMap(slotEl, data, opts); }, 60); } catch (_) {
      _ensureMap(slotEl, data, opts);
    }
  }

  function _renderEmpty(slotEl, props) {
    var h = window.BaseWidget.header('🗺️', _t('widget.title.tripRoute', 'Trip Route'), null, {
      titleId: 'trip-route-widget-title',
      i18nKey: 'widget.title.tripRoute'
    });
    var mini = '<div class="widget-mini-preview tr-mini-preview">'
      + '<div class="tr-mp-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>'
      + '<div class="tr-mp-txt">'
      + '<div class="tr-mp-name">' + _esc(_t('widget.tripRoute.miniNoRoute', 'No route yet')) + '</div>'
      + '<div class="tr-mp-sub">' + _esc(_t('widget.tripRoute.emptyDesc', 'Pick a start & destination in the Trip Designer.')) + '</div>'
      + '</div>'
      + '</div>';
    slotEl.innerHTML = '<style>' + TR_CSS + '</style>' + window.BaseWidget.container(
      h + mini + '<div class="tr-widget-root"><div class="tr-empty">'
        + '<span class="tr-empty-ic" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span>'
        + '<div class="tr-empty-title">' + _esc(_t('widget.tripRoute.emptyTitle', 'No route loaded for this trip')) + '</div>'
        + '<div class="tr-empty-desc">' + _esc(_t('widget.tripRoute.emptyDesc', 'Add a saved route or pick start & destination in the Trip Designer to see the map here.')) + '</div>'
        + '<button type="button" class="tr-empty-cta" id="tr-empty-cta">✏️ ' + _esc(_t('widget.tripRoute.openDesigner', 'Open Trip Designer')) + '</button>'
        + '</div></div>',
      null,
      { labelledBy: 'trip-route-widget-title' }
    );
    var cta = slotEl.querySelector('#tr-empty-cta');
    if (cta && typeof cta.addEventListener === 'function') {
      cta.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        _openDesigner();
      });
    }
  }

  // Designer CTA — mirrors the AT canvas-head ← Trip Designer badge
  // (locked once the trip has started).
  function _openDesigner() {
    if (typeof window === 'undefined') return;
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
      var cs = raw ? JSON.parse(raw) : null;
      if (cs && cs.tripState === 'active') {
        if (typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('🔒 ' + _t('widget.tripRoute.lockedToast', 'Trip has started — the itinerary is locked.'), 'warning'); } catch (_) {}
        }
        return;
      }
    } catch (_) {}
    // Route through the AT module's helper so shell globals (the
    // __tdEditActivePending edit flag + mode flip) stay owned by
    // ActiveTripView.mjs (window-namespace gate).
    try {
      if (typeof window.globalOpenTripDesignerEdit === 'function') {
        window.globalOpenTripDesignerEdit();
      } else if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    } catch (_) { /* best-effort */ }
  }

  // ── Map ────────────────────────────────────────────────────────────

  // ONE definition of a waypoint marker's icon, used for the initial draw and
  // for the live re-mark after a check-in (a second copy would drift).
  function _markerIconOpts(i, total, done, current) {
    var type = _wpType(i, total);
    var cls = 'tr-marker'
      + (type === 'start' ? ' tr-marker--start' : (type === 'dest' ? ' tr-marker--dest' : ''))
      + (current ? ' tr-marker--active' : '');
    return {
      className: cls,
      // A checked-in waypoint shows the ✓ the check-in widget's list uses;
      // otherwise its ordinal.
      html: '<span>' + (done ? '\u2713' : (i + 1)) + '</span>',
      iconSize: [22, 22], iconAnchor: [11, 22]
    };
  }

  // Lazy Leaflet init — only when the widget is EXPANDED (the AT secondary
  // grid collapses to mini by default; a 0-height map would mis-fit). The
  // slot attribute is set by WidgetRegistry.setWidgetState; the wrapper
  // mirror (.widget[data-widget-state]) is set by the same call — check
  // both so a mount that is about to collapse never boots the map.
  function _ensureMap(slotEl, data, opts) {
    opts = opts || {};
    if (!slotEl || !data || !Array.isArray(data.waypoints) || data.waypoints.length < 1) return;
    // A route with fewer than two LOCATED stops still has a track when it was
    // calculated: the router's polyline is the shape, the stops are just
    // annotation (user report: the widget "loads the route but does not display
    // the calculated route"). For a derived-return out-and-back (no route
    // geometry), allow the two-point chain so markers/check-in stay visible.
    if (!opts.startOnly && data.waypoints.length < 2 && !_hasRouteGeometry(data) && !data._derivedReturnTrip) return;
    var host = slotEl.querySelector('.tr-map-host');
    if (!host) return;
    var isExpanded = !(slotEl.getAttribute && slotEl.getAttribute('data-widget-state') === 'mini');
    if (isExpanded && typeof slotEl.querySelector === 'function') {
      var wrapper = slotEl.querySelector('.widget');
      if (wrapper && wrapper.getAttribute && wrapper.getAttribute('data-widget-state') === 'mini') isExpanded = false;
    }
    if (!isExpanded) return;
    if (typeof window === 'undefined') return;
    if (!window.L) {
      if (window.mapLeaflet && typeof window.mapLeaflet.ensureLeaflet === 'function') {
        window.mapLeaflet.ensureLeaflet()
          .then(function () { _ensureMap(slotEl, data, opts); })
          .catch(function () { /* offline — keep the placeholder */ });
      }
      return;
    }
    try { _initMap(slotEl, data, opts); } catch (_) { /* best-effort — Leaflet partial */ }
  }

  function _initMap(slotEl, data, opts) {
    opts = opts || {};
    var host = slotEl.querySelector('.tr-map-host');
    if (!host) return;
    var stats = _computeStats(data);
    var wps = (data.waypoints || []).filter(function (w) {
      return w && typeof w.lat === 'number' && typeof w.lon === 'number';
    });
    // The LINE is the calculated route's geometry when there is one; the stop
    // latlngs are only the fallback (and the marker anchors).
    var latlngs = wps.map(function (w) { return [w.lat, w.lon]; });
    var lineLatLngs = _routeLineLatLngs(data, latlngs);
    if (wps.length < 2 && lineLatLngs.length < 2 && !opts.startOnly && !data._derivedReturnTrip) return;
    var placeholder = slotEl.querySelector('.tr-map-placeholder');
    if (placeholder && placeholder.parentNode) {
      try { placeholder.parentNode.removeChild(placeholder); } catch (_) {}
    }
    if (!host._trMap) {
      // Passive, matching every other canonical preview map: the shared
      // mapPreviewHtml box sets pointer-events:none, so pan/zoom gestures
      // can never reach the container. The pins stay tappable — Leaflet's own
      // `.leaflet-marker-icon.leaflet-interactive` rule re-enables
      // pointer-events on them — which is why the marker click handler below
      // (opens the bound popup + highlights the pill) is live, not dead code.
      // The waypoint pills are the second path to the same popup.
      var map = window.L.map(host, {
        zoomControl: false, attributionControl: true,
        dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
        boxZoom: false, keyboard: false, tap: false, touchZoom: false
      });
      // Same basemap the map panel uses (F11) — honours the user's tile
      // choice and stays inside the shared SW tile whitelist.
      if (window.mapLeaflet && typeof window.mapLeaflet.createBaseLayer === 'function') {
        window.mapLeaflet.createBaseLayer(window.L, window.mapLeaflet.activeTileId()).addTo(map);
      } else {
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);
      }
      // Start-only mode: a single route start has no polyline — the map
      // shows the origin pin alone (user request: at least use the start
      // point info instead of a dead empty state).
      // The line is the canonical route line, drawn through the shared track
      // seam (mapLeaflet.drawRouteTrack) so a LIVE trip shows the covered /
      // remaining split here exactly as the Trip Route panel does — this card
      // used to build one private solid polyline, so the trip's own map was the
      // one place the walked track was invisible. Fallback keeps the widget
      // self-contained before the bridge is loaded.
      var checkState = _checkinState(data);
      var resupplyTags = _resupplyTags(data);
      var coveredEndIdx = _coveredEndIndex(data, lineLatLngs, checkState);
      var track = null;
      var poly = null;
      if (lineLatLngs.length >= 2 && !(data && data._derivedReturnTrip && !_hasRouteGeometry(data))) {
        if (window.mapLeaflet && typeof window.mapLeaflet.drawRouteTrack === 'function') {
          track = window.mapLeaflet.drawRouteTrack(map, lineLatLngs, { weight: 3, coveredEndIndex: coveredEndIdx });
          poly = track ? (track.line || track.covered) : null;
        } else {
          poly = (window.mapLeaflet && typeof window.mapLeaflet.createRoutePolyline === 'function')
            ? window.mapLeaflet.createRoutePolyline(lineLatLngs, { weight: 3 })
            : window.L.polyline(lineLatLngs, { color: '#06b6d4', weight: 3, opacity: 0.9 });
          if (poly && typeof poly.addTo === 'function') poly.addTo(map);
        }
      }
      var markers = [];
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      for (var i = 0; i < wps.length; i++) {
        var mid = _wpId(WC, wps[i], i);
        var mDone = !!(checkState && checkState.passed[mid]);
        var mCurrent = !!(checkState && checkState.currentId != null && checkState.currentId === mid);
        var m = window.L.marker(latlngs[i], {
          icon: window.L.divIcon(_markerIconOpts(i, wps.length, mDone, mCurrent)),
          riseOnHover: true
        }).addTo(map);
        m.bindPopup(_popupHtml(wps[i], i, wps.length, stats, checkState, resupplyTags), { closeButton: false });
        m.on('click', function (idx) {
          return function () { _setActivePill(slotEl, idx); };
        }(i));
        markers.push(m);
      }
      // Framed on the LINE, not on the stops: a calculated route that bulges
      // away from its stops must still be fully in view.
      var bounds = window.L.latLngBounds(lineLatLngs.length >= 2 ? lineLatLngs : latlngs);
      host._trMap = map;
      host._trPolyline = poly;
      host._trTrack = track;
      host._trMarkers = markers;
      host._trBounds = bounds;
      try {
        if (lineLatLngs.length >= 2) {
          map.fitBounds(bounds, { padding: [28, 28] });
        } else {
          map.setView(latlngs[0], 15);
        }
        setTimeout(function () { try { map.invalidateSize(); } catch (_) {} }, 60);
      } catch (_) {}
    } else {
      // Update in place (route swap after refresh while still expanded).
      try {
        var restate = _checkinState(data);
        var rWC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
        // The split belongs to the same refresh as the line: a check-in added
        // while the card was collapsed must grow the covered track on the next
        // mount, not on the one after it.
        var nextCovered = _coveredEndIndex(data, lineLatLngs, restate);
        if (host._trTrack && window.mapLeaflet && typeof window.mapLeaflet.updateRouteTrack === 'function') {
          host._trTrack = window.mapLeaflet.updateRouteTrack(host._trMap, host._trTrack, lineLatLngs,
            { weight: 3, coveredEndIndex: nextCovered });
          host._trPolyline = host._trTrack.line || host._trTrack.covered;
        } else if (host._trPolyline && typeof host._trPolyline.setLatLngs === 'function') {
          host._trPolyline.setLatLngs(lineLatLngs);
        }
        for (var mi = 0; mi < host._trMarkers.length && mi < wps.length; mi++) {
          var rid = _wpId(rWC, wps[mi], mi);
          host._trMarkers[mi].setLatLng(latlngs[mi]);
          host._trMarkers[mi].setIcon(window.L.divIcon(_markerIconOpts(mi, wps.length,
            !!(restate && restate.passed[rid]),
            !!(restate && restate.currentId != null && restate.currentId === rid))));
          host._trMarkers[mi].bindPopup(_popupHtml(wps[mi], mi, wps.length, stats, restate, _resupplyTags(data)), { closeButton: false });
        }
        host._trBounds = window.L.latLngBounds(lineLatLngs.length >= 2 ? lineLatLngs : latlngs);
        if (lineLatLngs.length >= 2) {
          host._trMap.fitBounds(host._trBounds, { padding: [28, 28] });
        } else {
          host._trMap.setView(latlngs[0], 15);
        }
        setTimeout(function () { try { host._trMap.invalidateSize(); } catch (_) {} }, 60);
      } catch (_) {}
    }
  }

  function _teardownMap(slotEl) {
    if (!slotEl) return;
    var host = slotEl.querySelector ? slotEl.querySelector('.tr-map-host') : null;
    if (host && host._trMap) {
      try { host._trMap.remove(); } catch (_) {}
      host._trMap = null;
      host._trPolyline = null;
      host._trTrack = null;
      host._trMarkers = null;
      host._trBounds = null;
    }
  }

  function _setActivePill(slotEl, idx) {
    if (!slotEl) return;
    var pills = slotEl.querySelectorAll ? slotEl.querySelectorAll('.tr-wp-pill') : [];
    for (var i = 0; i < pills.length; i++) {
      var on = Number(pills[i].getAttribute('data-tr-wp')) === idx;
      pills[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on && typeof pills[i].scrollIntoView === 'function') {
        try { pills[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_) {}
      }
    }
    var host = slotEl.querySelector('.tr-map-host');
    if (host && host._trMarkers && host._trMarkers[idx]) {
      try {
        host._trMarkers[idx].openPopup();
      } catch (_) {}
    }
  }

  function _jumpTo(slotEl, data, idx) {
    var wps = (data && data.waypoints) || [];
    var wp = wps[idx];
    if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') return;
    _setActivePill(slotEl, idx);
    var host = slotEl.querySelector('.tr-map-host');
    if (host && host._trMap) {
      try {
        var targetZoom = Math.max(host._trMap.getZoom(), 14);
        if (typeof host._trMap.flyTo === 'function') {
          host._trMap.flyTo([wp.lat, wp.lon], targetZoom, { duration: 0.6 });
        } else {
          host._trMap.setView([wp.lat, wp.lon], targetZoom);
        }
      } catch (_) {}
    }
  }

  // ── Wiring ─────────────────────────────────────────────────────────

  function _watchExpand(slotEl, data, opts) {
    if (!slotEl || typeof MutationObserver === 'undefined') return;
    if (slotEl.__trStateObs) return;
    try {
      var obs = new MutationObserver(function () {
        if (slotEl.getAttribute('data-widget-state') !== 'mini') {
          _ensureMap(slotEl, data, opts);
        }
      });
      obs.observe(slotEl, { attributes: true, attributeFilter: ['data-widget-state'] });
      slotEl.__trStateObs = obs;
    } catch (_) {}
  }

  // ── Whole-card tap → the FULL Trip Route panel (user request) ─────
  // The card's body lives in the right inspector as TripRouteFull. Canonical
  // opener first (globalOpenWidgetFullPanel → the TripRouteFull registry
  // variant), then a direct mount for a pre-load race / sandbox — the same
  // two-step the Score and Hydration cards use.
  function _openTripRouteFullPanel() {
    if (typeof window === 'undefined') return;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { if (window.globalOpenWidgetFullPanel('TripRoute')) return; } catch (_) { /* fall through */ }
    }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.mountTripRouteFull === 'function') {
        var fullName = 'TripRouteFull';
        if (typeof window.globalRightInspector.getPanel !== 'function' ||
            !window.globalRightInspector.getPanel(fullName)) {
          window.globalRightInspector.registerPanel(fullName, {
            mount: function (el, p) { window.mountTripRouteFull(el, p || {}); },
            unmount: function (el) { if (typeof window.unmountTripRouteFull === 'function') window.unmountTripRouteFull(el); }
          });
        }
        window.globalRightInspector.mountPanel(fullName);
      }
    } catch (_) { /* best-effort */ }
  }

  /**
   * The card is one tap target, but its body holds REAL buttons — the waypoint
   * pills, the check-in action, the ⋯ menu trigger. So the root takes a bare
   * click (bailing on any interactive descendant, and both of those handlers
   * already stopPropagation) and does NOT take role="button"/tabindex:
   * nesting buttons inside a button is invalid ARIA. The keyboard path lives
   * on the map hero instead — no controls inside it, so it CAN be a button,
   * and Enter/Space on a focused pill still jumps to that pill's waypoint.
   */
  function _wireCardTap(slotEl) {
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    var root = slotEl.querySelector('.tr-widget-root');
    if (root && !root.__trCardTap) {
      root.__trCardTap = function (ev) {
        var t = ev && ev.target;
        var interactive = (t && typeof t.closest === 'function')
          ? t.closest('button, a, input, select, textarea, .wam-trigger')
          : null;
        if (interactive) return;
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openTripRouteFullPanel();
      };
      root.addEventListener('click', root.__trCardTap);
    }
    var hero = slotEl.querySelector('.tr-map-stack');
    if (hero && !hero.__trHeroWired && typeof hero.addEventListener === 'function') {
      hero.__trHeroWired = true;
      hero.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        _openTripRouteFullPanel();
      });
      if (hero.setAttribute) {
        hero.setAttribute('tabindex', '0');
        hero.setAttribute('role', 'button');
        hero.setAttribute('aria-label', _t('widget.tripRoute.openFull', 'Open the full trip route panel'));
      }
      if (hero.style) hero.style.cursor = 'pointer';
    }
  }

  function _wire(slotEl, props, data, opts) {
    if (!slotEl) return;
    _watchExpand(slotEl, data, opts);
    _wireCheckin(slotEl, data);
    _wireBreak(slotEl, data);
    _wireResupply(slotEl, data);
    _wireCardTap(slotEl);
    var pillRow = slotEl.querySelector('.tr-wp-row');
    if (pillRow) {
      // Keep handler identity for potential off/on; one listener per render.
      if (!pillRow.__trWired) {
        pillRow.__trWired = true;
        pillRow.addEventListener('click', function (ev) {
          var t = ev && ev.target;
          var pill = t && typeof t.closest === 'function' ? t.closest('[data-tr-wp]') : null;
          if (!pill) return;
          var idx = Number(pill.getAttribute('data-tr-wp'));
          if (isNaN(idx)) return;
          if (ev.stopPropagation) ev.stopPropagation();
          _jumpTo(slotEl, data, idx);
        });
      }
    }
  }

  // The check-in button (delegated off the widget root, so the row can be
  // re-rendered in place after a check-in without re-binding the handler).
  function _wireCheckin(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var root = slotEl.querySelector('.tr-widget-root');
    if (!root || root.__trCheckinWired || typeof root.addEventListener !== 'function') return;
    root.__trCheckinWired = true;
    root.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      var btn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-checkin]') : null;
      if (!btn) return;
      var idx = Number(btn.getAttribute('data-tr-checkin'));
      if (isNaN(idx)) return;
      if (ev.stopPropagation) ev.stopPropagation();
      // The store write is the only step that can fail (module absent, storage
      // blocked) — on success re-mark from the store, so the row, the pills and
      // the markers all read the record that was just saved, never a local
      // guess.
      if (!_recordCheckin(data, idx)) return;
      _applyCheckinMarks(slotEl, data);
      // A check-in is the one press on this card that deserves an audible
      // receipt (user request). The master switch lives in
      // NotificationCenter.playSound — it is a silent no-op when the user has
      // sound effects off, so this never reads the preference itself.
      try {
        if (typeof window !== 'undefined' && window.NotificationCenter
            && typeof window.NotificationCenter.playSound === 'function') {
          window.NotificationCenter.playSound('success');
        }
      } catch (_) { /* audio blocked — the check-in still landed */ }
    });
  }

  // The resupply chips, delegated off the widget root for the same reason as
  // the check-in: the row's state changes IN PLACE (aria-pressed + the pill
  // classes), so a full re-render would tear down and re-boot Leaflet on every
  // tag. Delegating off the root also means a re-render never orphans a chip's
  // handler.
  function _wireResupply(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var root = slotEl.querySelector('.tr-widget-root');
    if (!root || root.__trResupplyWired || typeof root.addEventListener !== 'function') return;
    root.__trResupplyWired = true;
    root.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      var chip = (t && typeof t.closest === 'function') ? t.closest('[data-tr-rs]') : null;
      if (!chip) return;
      var idx = Number(chip.getAttribute('data-tr-rs'));
      if (isNaN(idx)) return;
      // A chip is a control inside the card: it must not also open the full
      // panel (the whole-card tap handler ignores real buttons by tag, but a
      // delegated row here is reached before that check).
      if (ev.stopPropagation) ev.stopPropagation();
      if (!_toggleResupplyStop(data, idx)) return;
      _applyResupplyMarks(slotEl, data);
    });
  }

  /**
   * Re-mark the resupply chips + pills from the store as it is NOW, in place.
   *
   * Both surfaces read the SAME saved records (never a local guess), and the
   * pill badge is the pill's own `::after`, so one class toggle adds and
   * removes it. The row itself is only rendered when the route has an interior
   * waypoint, so an absent row is a no-op rather than something to rebuild.
   */
  function _applyResupplyMarks(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var tags = _resupplyTags(data);
    if (!tags) return;
    var wps = (data && data.waypoints) || [];
    if (!wps.length) return;
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var chips = slotEl.querySelectorAll('.tr-rs-chip');
    for (var c = 0; c < chips.length; c++) {
      var ci = Number(chips[c].getAttribute && chips[c].getAttribute('data-tr-rs'));
      if (isNaN(ci) || !chips[c].setAttribute) continue;
      chips[c].setAttribute('aria-pressed',
        (ci >= 0 && ci < wps.length && tags.byId[_wpId(WC, wps[ci], ci)]) ? 'true' : 'false');
    }
    var pills = slotEl.querySelectorAll('.tr-wp-pill');
    for (var i = 0; i < pills.length && i < wps.length; i++) {
      var p = pills[i];
      if (!p || !p.classList || typeof p.classList.toggle !== 'function') continue;
      p.classList.toggle('tr-wp-pill--resupply', !!tags.byId[_wpId(WC, wps[i], i)]);
    }
  }

  // The announcement the check-ins store fires on every write (its own
  // constant when loaded, so a rename there cannot silently unsync this).
  function _checkinEventName() {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    return (WC && WC.EVENT) ? WC.EVENT : 'td:waypoint-checkin';
  }

  // Re-mark the pills + markers + check-in row from the store as it is NOW.
  // The marks are baked at render, so a check-in recorded here or elsewhere
  // has to be applied in place — re-mounting would tear down and re-boot
  // Leaflet on every check-in.
  function _applyCheckinMarks(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var wps = (data && data.waypoints) || [];
    if (!wps.length) return;
    var state = _checkinState(data);
    // The row carries the action: it must move to the next waypoint (or the
    // complete state) in the same beat as the pills.
    try { _refreshHereRow(slotEl, data); } catch (_) { /* cosmetic only */ }
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var pills = slotEl.querySelectorAll('.tr-wp-pill');
    for (var i = 0; i < pills.length && i < wps.length; i++) {
      var id = _wpId(WC, wps[i], i);
      var done = !!(state && state.passed[id]);
      var current = !!(state && state.currentId != null && state.currentId === id);
      var p = pills[i];
      if (p && p.classList) {
        if (typeof p.classList.toggle === 'function') {
          p.classList.toggle('tr-wp-pill--done', done);
          p.classList.toggle('tr-wp-pill--current', current);
        } else {
          if (done) p.classList.add('tr-wp-pill--done');
          if (current) p.classList.add('tr-wp-pill--current');
        }
      }
      if (p && typeof p.setAttribute === 'function') {
        if (current) p.setAttribute('aria-current', 'step');
        else if (typeof p.removeAttribute === 'function') p.removeAttribute('aria-current');
      }
    }
    var host = (typeof slotEl.querySelector === 'function') ? slotEl.querySelector('.tr-map-host') : null;
    if (host && host._trMarkers && typeof window !== 'undefined' && window.L) {
      var stats = _computeStats(data);
      for (var m = 0; m < host._trMarkers.length && m < wps.length; m++) {
        var mid = _wpId(WC, wps[m], m);
        try {
          host._trMarkers[m].setIcon(window.L.divIcon(_markerIconOpts(m, wps.length,
            !!(state && state.passed[mid]),
            !!(state && state.currentId != null && state.currentId === mid))));
          // Re-bind the popup too: it names the position ("You are here" /
          // "Checked in · 10:42"), so leaving the render-time text would let
          // the marker contradict the pills and the row after a check-in.
          if (typeof host._trMarkers[m].bindPopup === 'function') {
            host._trMarkers[m].bindPopup(_popupHtml(wps[m], m, wps.length, stats, state, _resupplyTags(data)), { closeButton: false });
          }
        } catch (_) { /* marker gone / Leaflet partial — the pills still moved */ }
      }
    }
  }

  // Keep the marks in step with check-ins made on any surface. Registered once
  // per slot and removed on unmount (the slot owns the handler identity), but
  // the route it reads is re-bound on every render — a re-mount with a
  // DIFFERENT route must not keep marking the previous route's waypoints.
  function _wireCheckinSync(slotEl, data) {
    if (!slotEl) return;
    if (slotEl.__trCheckinHandler) { slotEl.__trCheckinHandler.data = data; return; }
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    var event = _checkinEventName();
    var slot = { event: event, data: data, fn: null };
    slot.fn = function () {
      try { _applyCheckinMarks(slotEl, slot.data); } catch (_) { /* cosmetic only */ }
    };
    slotEl.__trCheckinHandler = slot;
    try { window.addEventListener(event, slot.fn); } catch (_) { slotEl.__trCheckinHandler = null; }
  }

  // The resupply store's own announcement (its constant when loaded, so a
  // rename there cannot silently unsync this) — a stop tagged in the hydration
  // planner or on another surface has to mark this card too, or the card
  // contradicts the plan it is supposed to be the input for.
  function _resupplyEventName() {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    return (WC && WC.RESUPPLY_EVENT) ? WC.RESUPPLY_EVENT : 'td:resupply-stops';
  }

  function _wireResupplySync(slotEl, data) {
    if (!slotEl) return;
    if (slotEl.__trResupplyHandler) { slotEl.__trResupplyHandler.data = data; return; }
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    var event = _resupplyEventName();
    var slot = { event: event, data: data, fn: null };
    slot.fn = function () {
      try { _applyResupplyMarks(slotEl, slot.data); } catch (_) { /* cosmetic only */ }
    };
    slotEl.__trResupplyHandler = slot;
    try { window.addEventListener(event, slot.fn); } catch (_) { slotEl.__trResupplyHandler = null; }
  }

  // ── Mount / unmount / refresh ─────────────────────────────────────

  function mountTripRouteWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    if (typeof window !== 'undefined' && window.PluginEventBus &&
        typeof window.PluginEventBus.on === 'function') {
      // Re-render when saved routes change (the trip's route may have been
      // replaced by the user from the Routes panel).
      try { window.PluginEventBus.on('saved-routes', 'data:updated', _handleUpdate); } catch (_) {}
    }
    _teardownMap(slotEl);
    var data = _readRoute(props);
    if (data && Array.isArray(data.waypoints) && data.waypoints.length >= 2) {
      _renderPopulated(slotEl, props, data);
    } else if (data && Array.isArray(data.waypoints) && data.waypoints.length === 1) {
      // Start-only mode (user request): the assembler returns a single
      // waypoint when the trip has a start but no destination/saved route.
      // Render the populated card WITH the origin pin + "Trip start" block
      // instead of the dead-end empty state.
      _renderPopulated(slotEl, props, data, { startOnly: true });
    } else {
      _renderEmpty(slotEl, props);
    }
  }

  function unmountTripRouteWidget(slotEl) {
    if (!slotEl) return;
    _teardownMap(slotEl);
    if (slotEl.__trStateObs) {
      try { slotEl.__trStateObs.disconnect(); } catch (_) {}
      slotEl.__trStateObs = null;
    }
    if (slotEl.__trCheckinHandler && typeof window !== 'undefined'
        && typeof window.removeEventListener === 'function') {
      try { window.removeEventListener(slotEl.__trCheckinHandler.event, slotEl.__trCheckinHandler.fn); } catch (_) {}
    }
    slotEl.__trCheckinHandler = null;
    if (slotEl.__trResupplyHandler && typeof window !== 'undefined'
        && typeof window.removeEventListener === 'function') {
      try { window.removeEventListener(slotEl.__trResupplyHandler.event, slotEl.__trResupplyHandler.fn); } catch (_) {}
    }
    slotEl.__trResupplyHandler = null;
    var pillRow = slotEl.querySelector && slotEl.querySelector('.tr-wp-row');
    if (pillRow) pillRow.__trWired = false;
    if (typeof window !== 'undefined' && window.PluginEventBus &&
        typeof window.PluginEventBus.off === 'function') {
      try { window.PluginEventBus.off('saved-routes', 'data:updated', _handleUpdate); } catch (_) {}
    }
    slotEl.innerHTML = '';
  }

  function refreshTripRouteWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data && data.waypoints) props.routeData = data;
    mountTripRouteWidget(slotEl, props);
  }

  function _handleUpdate() {
    try {
      if (typeof document !== 'undefined') {
        var slots = document.querySelectorAll('[data-widget="TripRoute"]');
        for (var si = 0; si < slots.length; si++) {
          mountTripRouteWidget(slots[si], {});
        }
      }
    } catch (_) {}
  }

  if (typeof window !== 'undefined') {
    window.mountTripRouteWidget = mountTripRouteWidget;
    window.unmountTripRouteWidget = unmountTripRouteWidget;
    window.refreshTripRouteWidget = refreshTripRouteWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripRoute', {
        mount: mountTripRouteWidget,
        unmount: unmountTripRouteWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTripRouteWidget, refreshTripRouteWidget, unmountTripRouteWidget };
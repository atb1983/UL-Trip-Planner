/**
 * js/route-importer.mjs — shared guided route-file importer (GPX · KML/KMZ).
 * ============================================================================
 * Single source of truth for the guided import flow used by SavedRoutesPanel
 * AND MapPanel (user request: the map view must use the same importer + review
 * summary as the saved-routes view, not a separate quick-ingest path):
 *
 *   1. pick a .gpx/.xml/.kml/.kmz file (hidden input, parentNode-guarded
 *      cleanup so the auto-focused input is never removed twice)
 *   2. read it (FileReader with REAL byte progress on the bar)
 *   3. parse via the shared GpxParser/KmlParser bridges (never a local
 *      DOMParser/trkpt scanner)
 *   4. show a PRE-IMPORT review summary (name, waypoint count, distance,
 *      duration, ascent) + cap note + optional activity picker
 *   5. on Confirm: short progress stage → onConfirm(flow) — the panel
 *      persists/ingests the waypoints its own way (SavedRoutesPanel saves a
 *      route, MapPanel ingests them into the map editor)
 *   6. show a POST-IMPORT summary (done) with View/Close
 *
 * The two panels differ ONLY in what onConfirm does and a couple of resolved
 * strings (done-sub + view label). Everything else — stages, markup, progress
 * animation, error states, cap math, activity options — lives here once.
 *
 * Keep this file free of `import`/`export` statements — the build pipeline
 * serves it as a plain module script (same contract as js/gpx.mjs). Attaches
 * window.RouteImporter.
 *
 * API:
 *   RouteImporter.start(opts)                — pick a file, then startWithFile
 *   RouteImporter.startWithFile(file, opts)  — full guided flow for a File
 *   Returns the flow object: { stage, name, wps, totalWps, truncatedTo, km,
 *     durMin, ascent, activity, transportMode, customName,
 *     render(container), close() }
 *
 * opts:
 *   { container,       // element to mount the overlay into (positioned ancestor)
 *     maxWaypoints,    // user-facing cap on IMPORTED waypoints (default 1000,
 *                      //   shared by both panels — see RouteImporter.MAX_WAYPOINTS)
 *     showActivity,    // render the activity picker (persisted routes only)
 *     doneSub,         // resolved string under "Import complete"
 *     viewLabel,       // label for the primary done button
 *     onConfirm(flow), // persist/ingest the waypoints (may set flow.routeId)
 *     onView(flow),    // done-card primary action
 *     onClose(flow) }  // close button (done + error stages)
 */

(function () {
  'use strict';

  // The user-facing import cap. ONE value for every caller (F6) so the same
  // file imported through Saved Routes or the Map panel yields the same route.
  var MAX_WAYPOINTS = 1000;
  // Safety ceiling for the parse step: stats (distance / duration / ascent)
  // are computed over everything the parser returns, BEFORE the user-facing
  // cap is applied — so a truncated import never understates the route's real
  // numbers. Beyond this the list is genuinely too big for the browser.
  var PARSE_SAFETY_LIMIT = 20000;

  // Shared helpers from js/route-ui-helpers.mjs (sanctioned window bridge);
  // local fallbacks keep headless tests + degraded loads working.
  var UH = (typeof window !== 'undefined' && window.RouteUiHelpers) || {};
  function _esc(s) {
    return (typeof UH.esc === 'function' ? UH.esc(s) : String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
  }
  function _t(key, fallback) {
    if (typeof UH.t === 'function') return UH.t(key, fallback);
    return fallback || key;
  }
  // Activity → transport-mode + base pace (F8). Sourced from the shared
  // RouteUiHelpers bridge so import, panel save and estimates all agree; local
  // fallbacks keep headless tests working.
  function _transportForActivity(act) {
    if (typeof UH.transportForActivity === 'function') return UH.transportForActivity(act);
    return act === 'cycling' ? 'cycle' : 'walk';
  }
  // The user's custom-activity name, through the ONE owner
  // (js/custom-activity.mjs). This importer read the legacy flat key directly, so
  // on a device that had migrated it asked a store the writers no longer update —
  // the importer would offer no `custom` option for an activity the panels still
  // showed. Read at CALL TIME, and answer '' when the owner is absent rather than
  // falling back to the flat key: a fallback is a second reader by another name.
  function _importerCustomName() {
    if (typeof window === 'undefined' || !window.CustomActivity
        || typeof window.CustomActivity.read !== 'function') return '';
    var custom = window.CustomActivity.read();
    return custom ? String(custom.name || '').trim() : '';
  }
  function _baseKphForActivity(act) {
    if (typeof UH.baseKphForActivity === 'function') return UH.baseKphForActivity(act, 4.5);
    return 4.5;
  }
  // Estimated duration (minutes) at the activity's own pace — never a
  // hardcoded walking speed, so a cycling import doesn't get walking time.
  function _estimateDurMin(km, act) {
    if (!(km > 0)) return 0;
    return (km / _baseKphForActivity(act)) * 60;
  }

  function _toast(msg, type) {
    if (typeof UH.toast === 'function') { UH.toast(msg, type); return; }
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type);
    }
  }
  function _haversineKm(lat1, lon1, lat2, lon2) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
        return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
      }
    } catch (_) {}
    if (typeof UH.haversineKm === 'function') return UH.haversineKm(lat1, lon1, lat2, lon2);
    // Last-resort inline fallback.
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  // ── Track simplification (Ramer–Douglas–Peucker) ───────────────────────
  // A GPS trace records a point every second or two, so an 18 km ride can carry
  // 5,000 points of which almost every one is a metre of straight line. Those
  // are not WAYPOINTS in this app's sense (a water stop, a turn, a camp), and
  // importing them hit the point cap and threw away the end of the route (user
  // report: "5200 points found — limited to the first 1000" on an 18 km GPX).
  // Simplify the LINE first, so the cap measures distinct shape rather than
  // sampling rate. (<wpt> entries are the file's own waypoints and are kept by
  // the parser as parsed; this only decimates the drawn track.)
  function _perpDistM(p, a, b) {
    if (!p || !a || !b) return 0;
    var latScale = 111320;
    var lonScale = 111320 * Math.cos((a.lat || 0) * Math.PI / 180);
    var px = (p.lon - a.lon) * lonScale, py = (p.lat - a.lat) * latScale;
    var bx = (b.lon - a.lon) * lonScale, by = (b.lat - a.lat) * latScale;
    var len2 = bx * bx + by * by;
    if (len2 <= 0) return Math.sqrt(px * px + py * py);
    var t = Math.max(0, Math.min(1, (px * bx + py * by) / len2));
    var dx = px - bx * t, dy = py - by * t;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function _rdpSimplify(points, tolM) {
    var list = points || [];
    var n = list.length;
    if (n < 3) return list.slice();
    var keep = new Array(n);
    keep[0] = true;
    keep[n - 1] = true;
    var stack = [[0, n - 1]];
    while (stack.length) {
      var seg = stack.pop();
      var first = seg[0], last = seg[1];
      var maxD = -1, maxI = -1;
      for (var i = first + 1; i < last; i++) {
        var d = _perpDistM(list[i], list[first], list[last]);
        if (d > maxD) { maxD = d; maxI = i; }
      }
      if (maxD > tolM && maxI > 0) {
        keep[maxI] = true;
        stack.push([first, maxI]);
        stack.push([maxI, last]);
      }
    }
    var out = [];
    for (var k = 0; k < n; k++) if (keep[k]) out.push(list[k]);
    return out;
  }

  // Simplify until the route fits `cap`, doubling the tolerance each pass. The
  // FIRST tolerance is a few metres — enough to swallow GPS jitter without
  // moving the line the reader sees. Falls back to slicing only if even a very
  // coarse pass cannot fit (a pathological file), which is the old behaviour.
  function _fitToCap(points, cap) {
    var list = points || [];
    if (!cap || list.length <= cap) return list;
    var tol = 3;
    var out = list;
    for (var pass = 0; pass < 8 && out.length > cap; pass++) {
      out = _rdpSimplify(list, tol);
      tol *= 2;
    }
    return out;
  }

  function _fmtRouteDist(km) {
    if (typeof UH.fmtRouteDist === 'function') return UH.fmtRouteDist(km);
    return km < 1 ? (Math.round(km * 1000) + ' m') : (km.toFixed(1) + ' km');
  }
  function _fmtRouteElev(metres) {
    if (typeof UH.fmtRouteElev === 'function') return UH.fmtRouteElev(metres);
    return '+' + Math.round(metres).toLocaleString() + ' m';
  }

  // Human-readable duration from minutes (same walking-pace estimate the
  // import persists).
  function _fmtDurationMin(min) {
    min = Number(min) || 0;
    if (min < 60) return Math.round(min) + ' min';
    var h = Math.floor(min / 60);
    var m = Math.round(min % 60);
    return h + ' h ' + (m ? m + ' min' : '');
  }

  var MAX_IMPORT_SIZE = 10 * 1024 * 1024; // 10 MB

  // Safe removal of the transient hidden file <input>: the { once: true }
  // focus listener can fire and detach it BEFORE the change handler runs
  // (the picker auto-focuses the hidden input), so both cleanup sites guard
  // on parentNode — never call removeChild on an already-detached node
  // (avoids "node is not a child of this node" console warnings).
  function _removeHiddenInput(input) {
    try {
      if (input && input.parentNode) input.parentNode.removeChild(input);
    } catch (_) {}
  }

  // ── Activity picker (persisted routes only) ───────────────────────────
  // Options mirror the app's canonical catalog: the UNIFIED_ACTIVITIES labels
  // map to the route record vocabulary (hiking/cycling/running/walking), each
  // honoring its activity_<Label> toggle, plus the saved custom activity.
  var IMPORT_ACTIVITY_MAP = [
    // Ordered by EFFORT, not alphabetically (user request: "we order by
    // intensity"): walk → hike → cycle → run. The offsets decide the pill
    // order everywhere the picker renders.
    { toggle: 'Walk',  value: 'walking',  label: 'Walking',  icon: '🚶' },
    { toggle: 'Hike',  value: 'hiking',   label: 'Hiking',   icon: '⛰️' },
    { toggle: 'Cycle', value: 'cycling',  label: 'Cycling',  icon: '🚴' },
    { toggle: 'Run',   value: 'running',  label: 'Running',  icon: '🏃' }
  ];
  function _activityOptions() {
    if (typeof localStorage === 'undefined') return null;
    var opts = [];
    for (var i = 0; i < IMPORT_ACTIVITY_MAP.length; i++) {
      var m = IMPORT_ACTIVITY_MAP[i];
      if (localStorage.getItem('activity_' + m.toggle) === 'false') continue;
      opts.push({ value: m.value, label: m.label, icon: m.icon });
    }
    var customName = _importerCustomName();
    if (customName) {
      var em = customName.match(/^([\u{1F000}-\u{1FFFF}\u{2300}-\u{27BF}]+)/u);
      opts.push({ value: 'custom', label: customName, icon: (em && em[1]) || '✏️', custom: true });
    }
    if (!opts.length) {
      // Broken config (every toggle off): fall back to the full built-in set
      // so the picker never renders empty.
      for (var j = 0; j < IMPORT_ACTIVITY_MAP.length; j++) {
        opts.push({ value: IMPORT_ACTIVITY_MAP[j].value, label: IMPORT_ACTIVITY_MAP[j].label, icon: IMPORT_ACTIVITY_MAP[j].icon });
      }
    }
    return opts;
  }
  function _activityDefault() {
    var opts = _activityOptions();
    if (!opts || !opts.length) return 'hiking';
    for (var i = 0; i < opts.length; i++) if (opts[i].value === 'hiking') return 'hiking';
    return opts[0].value;
  }
  function _activityLabel(f) {
    if (!f) return 'Hiking';
    if (f.activity === 'custom') {
      return (f.customName && String(f.customName).trim()) ? String(f.customName).trim() : 'Custom';
    }
    var opts = _activityOptions();
    if (opts) {
      for (var i = 0; i < opts.length; i++) if (opts[i].value === f.activity) return opts[i].label;
    }
    var map = { hiking: 'Hiking', walking: 'Walking', running: 'Running', cycling: 'Cycling' };
    return map[f.activity] || 'Hiking';
  }
  function _activityPickerHtml(f) {
    var opts = _activityOptions();
    if (!opts || !opts.length) return '';
    var pills = '';
    for (var i = 0; i < opts.length; i++) {
      var on = opts[i].value === (f.activity || 'hiking');
      pills += '<button type="button" class="sr-import-act-opt' + (on ? ' active' : '') + '" data-import-activity="' + opts[i].value + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" title="' + _esc(opts[i].label) + '">' +
        '<span class="sr-import-act-ico" aria-hidden="true">' + opts[i].icon + '</span>' +
        '<span class="sr-import-act-name">' + _esc(opts[i].label) + '</span>' +
        '</button>';
    }
    return '<div class="sr-import-act">' +
      '<div class="sr-import-act-lbl" data-i18n="panel.savedRoutes.activity">' + _esc(_t('panel.savedRoutes.activity', 'Activity')) + '</div>' +
      '<div class="sr-import-act-opts" role="radiogroup" aria-label="' + _esc(_t('panel.savedRoutes.activity', 'Activity')) + '">' + pills + '</div>' +
      '</div>';
  }

  // The TRACK half of a GPX (see js/gpx.mjs `stops` / `track`): a recorded line
  // is GEOMETRY, not a list of stops. Stating it in the review is what makes the
  // distinction visible before the user commits — "Stops 1 · Track 412 points"
  // instead of "Waypoints 412" for an 18 km loop (user report: "if its just a
  // polyline we shouldn't treat them as waypoints but as the calculated route").
  function _trackNoteHtml(f) {
    if (!f || f.kind !== 'track' || !f.trackPts) return '';
    var txt = f.trackPts + ' ' + _t('panel.savedRoutes.trackPoints', 'points');
    if (f.simplifiedFrom && f.simplifiedFrom > f.trackPts) {
      txt += ' · ' + _t('panel.savedRoutes.simplifiedFrom', 'simplified from {n}')
        .replace('{n}', String(f.simplifiedFrom));
    }
    var out = '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.track">' +
      _esc(_t('panel.savedRoutes.track', 'Track')) + '</span><span class="sr-import-stat-val">' + _esc(txt) + '</span></div>';
    if (f.loopTrip) {
      out += '<div class="sr-import-cap-note" role="note">🔁 ' +
        _esc(_t('panel.savedRoutes.loopNote', 'Loop — start and finish are the same place, so no destination was added.')) +
        '</div>';
    }
    return out;
  }

  // The stops row's LABEL follows what was imported: a track contributes no
  // waypoints, so calling its one start pin "Waypoints" would repeat the bug.
  // The `data-i18n` attribute has to follow the key too — the language walker
  // rewrites the text of any element that carries one, so a fixed
  // `panel.savedRoutes.waypoints` here would silently restore "Waypoints" on a
  // language switch. (`stopsLabel` is a SEPARATE key from the existing
  // lowercase `stops`, which other surfaces print inside a sentence.)
  function _stopsRowLbl(f) {
    var track = !!(f && f.kind === 'track');
    var key = track ? 'panel.savedRoutes.stopsLabel' : 'panel.savedRoutes.waypoints';
    return '<span class="sr-import-stat-lbl" data-i18n="' + key + '">' +
      _esc(_t(key, track ? 'Stops' : 'Waypoints')) + '</span>';
  }

  // Cap notice in the review/done summaries when the file's point count
  // exceeded the import limit — the summary must tell the honest story
  // behind a truncation instead of silently hiding the dropped points.
  function _capNoteHtml(f) {
    if (!f || !f.truncatedTo || !f.totalWps || f.totalWps <= f.wps.length) return '';
    return '<div class="sr-import-cap-note" role="note">' +
      '⚠️ ' + _esc(_t('panel.savedRoutes.importCapped', 'Large file: {total} points found — limited to the first {limit}.')
        .replace('{total}', String(f.totalWps)).replace('{limit}', String(f.truncatedTo))) +
      '</div>';
  }

  // Build the overlay DOM from the current flow state.
  function _buildOverlayHtml(f, opts) {
    if (!f) return '';
    if (f.stage === 'pick') {
      // Welcome/pick stage (user request): a dedicated importer shows an area
      // to drag-and-drop a route file plus suggested format chips (GPX ·
      // KML/KMZ) instead of jumping straight to the native file browser. The
      // drop zone feeds a File into startWithFile; each chip opens the native
      // picker filtered to that format.
      var chips = '';
      var pickFormats = [
        { accept: '.gpx,.xml', label: 'GPX' },
        { accept: '.kml,.kmz', label: 'KML / KMZ' },
        { accept: '.gpx,.xml,.kml,.kmz', label: _esc(_t('panel.savedRoutes.pickAny', 'Any route file')) }
      ];
      for (var pi = 0; pi < pickFormats.length; pi++) {
        chips += '<button type="button" class="sr-import-pick-chip" data-pick-accept="' + pickFormats[pi].accept + '">' + pickFormats[pi].label + '</button>';
      }
      return '<div class="sr-import-overlay" data-sr-import-stage="pick" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.savedRoutes.importRouteFormats', 'Import route')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 3v12"></path><path d="M8 11l4 4 4-4"></path><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"></path></svg></div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.importRouteFormats', 'Import route')) + '</div>' +
        '<div class="sr-import-card-sub">' + _esc(_t('panel.savedRoutes.pickSub', 'Drag & drop a route file, or pick a format below.')) + '</div>' +
        '<button type="button" class="sr-import-pick-drop" data-pick-drop="1" title="' + _esc(_t('panel.savedRoutes.pickDrop', 'Drop a route file here')) + '">' +
        '<span class="sr-import-pick-drop-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg></span>' +
        '<span class="sr-import-pick-drop-txt">' + _esc(_t('panel.savedRoutes.pickDrop', 'Drop route file here')) + '</span>' +
        '</button>' +
        '<div class="sr-import-pick-or">' + _esc(_t('panel.savedRoutes.pickOr', 'or choose a format')) + '</div>' +
        '<div class="sr-import-pick-chips">' + chips + '</div>' +
        '<div class="sr-import-actions">' +
        '<button type="button" class="ul-cta ul-cta--ghost" id="sr-import-cancel">' + _esc(_t('panel.savedRoutes.cancel', 'Cancel')) + '</button>' +
        '<button type="button" class="ul-cta ul-cta--primary" id="sr-import-browse"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="vertical-align:-2px;margin-right:4px;"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg>' + _esc(_t('panel.savedRoutes.pickBrowse', 'Browse files')) + '</button>' +
        '</div>' +
        '</div></div>';
    }
    if (f.stage === 'error') {
      return '<div class="sr-import-overlay" data-sr-import-stage="error" role="alertdialog" aria-label="' + _esc(_t('panel.savedRoutes.importError', 'Import failed')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">⚠️</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.importError', 'Import failed')) + '</div>' +
        '<div class="sr-import-card-msg">' + _esc(f.error || '') + '</div>' +
        '<div class="sr-import-actions">' +
        '<button type="button" class="ul-cta ul-cta--ghost" id="sr-import-close">' + _esc(_t('panel.savedRoutes.close', 'Close')) + '</button>' +
        '</div>' +
        '</div></div>';
    }
    if (f.stage === 'preview') {
      var kmTxt = _fmtRouteDist(f.km);
      var durTxt = _fmtDurationMin(f.durMin);
      var wpTxt = f.wps.length + (f.truncatedTo && f.totalWps ? ' / ' + f.totalWps : '');
      var activityHtml = (opts && opts.showActivity) ? _activityPickerHtml(f) : '';
      return '<div class="sr-import-overlay" data-sr-import-stage="preview" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.savedRoutes.importPreviewTitle', 'Review import')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.importPreviewTitle', 'Review import')) + '</div>' +
        '<div class="sr-import-card-sub">' + _esc(_t('panel.savedRoutes.importPreviewSub', 'This is what will be imported:')) + '</div>' +
        '<div class="sr-import-stats">' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.name">' + _esc(_t('panel.savedRoutes.name', 'Name')) + '</span><span class="sr-import-stat-val">' + _esc(f.name) + '</span></div>' +
        '<div class="sr-import-stat">' + _stopsRowLbl(f) + '<span class="sr-import-stat-val">' + wpTxt + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.distance">' + _esc(_t('panel.savedRoutes.distance', 'Distance')) + '</span><span class="sr-import-stat-val">' + kmTxt + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.duration">' + _esc(_t('panel.savedRoutes.duration', 'Duration')) + '</span><span class="sr-import-stat-val">' + durTxt + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.ascent">' + _esc(_t('panel.savedRoutes.ascent', 'Ascent')) + '</span><span class="sr-import-stat-val">' + _fmtRouteElev(f.ascent) + '</span></div>' +
        // RT-1: descent is parsed from the same <ele>/<altitude> pairs, so the
        // review states it before the user commits the import (an em dash when
        // the file carried no elevation at all).
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.descent">' + _esc(_t('panel.savedRoutes.descent', 'Descent')) + '</span><span class="sr-import-stat-val">' + ((typeof f.descent === 'number' && isFinite(f.descent)) ? _fmtRouteElev(f.descent) : '—') + '</span></div>' +
        '</div>' +
        _capNoteHtml(f) +
        _trackNoteHtml(f) +
        activityHtml +
        '<div class="sr-import-actions">' +
        '<button type="button" class="ul-cta ul-cta--ghost" id="sr-import-cancel">' + _esc(_t('panel.savedRoutes.cancel', 'Cancel')) + '</button>' +
        '<button type="button" class="ul-cta ul-cta--primary" id="sr-import-confirm">📥 ' + _esc(_t('panel.savedRoutes.importConfirm', 'Import')) + '</button>' +
        '</div>' +
        '</div></div>';
    }
    if (f.stage === 'progress') {
      var pct = f.pct || 0;
      return '<div class="sr-import-overlay" data-sr-import-stage="progress" role="status" aria-label="' + _esc(_t('panel.savedRoutes.gpxImporting', 'Importing…')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">⏳</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.gpxImporting', 'Importing…')) + '</div>' +
        '<div class="sr-import-card-msg">' + _esc(f.progressMsg || '') + '</div>' +
        '<div class="sr-import-progress">' +
        '<div class="sr-import-progress-bar"><div class="sr-import-progress-fill" data-bind="sr-import-progress-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="sr-import-progress-pct" data-bind="sr-import-progress-pct">' + pct + '%</div>' +
        '</div>' +
        '</div></div>';
    }
    if (f.stage === 'done') {
      var wpTxtD = f.wps.length + (f.truncatedTo && f.totalWps ? ' / ' + f.totalWps : '');
      var activityDoneHtml = (opts && opts.showActivity)
        ? '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.activity">' + _esc(_t('panel.savedRoutes.activity', 'Activity')) + '</span><span class="sr-import-stat-val">' + _esc(_activityLabel(f)) + '</span></div>'
        : '';
      var viewBtn = '<button type="button" class="ul-cta ul-cta--primary" id="sr-import-view">' + _esc((opts && opts.viewLabel) || _t('panel.savedRoutes.importViewRoute', 'View Route')) + '</button>';
      return '<div class="sr-import-overlay" data-sr-import-stage="done" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.savedRoutes.importedDone', 'Import complete')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">✅</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.importedDone', 'Import complete')) + '</div>' +
        '<div class="sr-import-card-sub">' + _esc((opts && opts.doneSub) || _t('panel.savedRoutes.importedDoneSub', 'Your new route has been saved:')) + '</div>' +
        '<div class="sr-import-stats">' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.name">' + _esc(_t('panel.savedRoutes.name', 'Name')) + '</span><span class="sr-import-stat-val">' + _esc(f.name) + '</span></div>' +
        '<div class="sr-import-stat">' + _stopsRowLbl(f) + '<span class="sr-import-stat-val">' + wpTxtD + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.distance">' + _esc(_t('panel.savedRoutes.distance', 'Distance')) + '</span><span class="sr-import-stat-val">' + _fmtRouteDist(f.km) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.duration">' + _esc(_t('panel.savedRoutes.duration', 'Duration')) + '</span><span class="sr-import-stat-val">' + _fmtDurationMin(f.durMin) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.ascent">' + _esc(_t('panel.savedRoutes.ascent', 'Ascent')) + '</span><span class="sr-import-stat-val">' + _fmtRouteElev(f.ascent) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.descent">' + _esc(_t('panel.savedRoutes.descent', 'Descent')) + '</span><span class="sr-import-stat-val">' + ((typeof f.descent === 'number' && isFinite(f.descent)) ? _fmtRouteElev(f.descent) : '—') + '</span></div>' +
        activityDoneHtml +
        '</div>' +
        _capNoteHtml(f) +
        _trackNoteHtml(f) +
        // ONE action (user request: "lets have just 1"). The done card offered
        // the primary button beside a Close that did the same thing twice, so
        // the press had to be aimed at whichever one looked active.
        '<div class="sr-import-actions">' +
        viewBtn +
        '</div>' +
        '</div></div>';
    }
    return '';
  }

  // Live-nudge the progress bar without re-rendering the overlay card —
  // used by FileReader.onprogress while a large file is being read.
  function _updateProgressUi(f, container, pct) {
    if (!container) return;
    var fill = container.querySelector('[data-bind="sr-import-progress-fill"]');
    var pctEl = container.querySelector('[data-bind="sr-import-progress-pct"]');
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (fill) fill.style.width = pct + '%';
    if (pctEl) pctEl.textContent = pct + '%';
  }

  // Render (or update) the overlay inside the container. Calling with a stage
  // change re-renders the card; calling with the same stage only nudges the
  // progress bar percentages (no DOM teardown).
  function _renderOverlay(f, container) {
    if (!container) return;
    var existing = container.querySelector('.sr-import-overlay');
    var html = _buildOverlayHtml(f, f._opts);
    if (existing) {
      existing.outerHTML = html;
    } else {
      var tmp = document.createElement('div');
      tmp.innerHTML = html;
      var node = tmp.firstElementChild;
      if (node) container.appendChild(node);
    }
    _bindOverlay(f, container);
  }

  // Welcome/pick-stage wiring: drag-and-drop zone (a File → startWithFile)
  // + suggested format chips + Browse button, each opening the native picker
  // filtered to its format. Mirrors the empty-state drop in the panels but
  // lives here in the shared importer so both SavedRoutes + MapPanel get it.
  function _bindPickStage(f, container) {
    if (!container) return;
    var drop = container.querySelector('[data-pick-drop]');
    var depth = 0;
    var _fileDrag = function (ev) {
      if (!ev || !ev.dataTransfer || !ev.dataTransfer.types) return false;
      var types = ev.dataTransfer.types;
      return types && (typeof types.indexOf === 'function' ? types.indexOf('Files') !== -1
        : Array.prototype.indexOf && Array.prototype.indexOf.call(types, 'Files') !== -1);
    };
    var browse = container.querySelector('#sr-import-browse');
    if (browse) browse.addEventListener('click', function () {
      pickFile({ accept: (f._opts && f._opts.accept) || '.gpx,.xml,.kml,.kmz', onFile: function (file) { startWithFile(file, f._opts, f); } });
    });
    var chips = container.querySelectorAll('[data-pick-accept]');
    for (var ci = 0; ci < chips.length; ci++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          pickFile({ accept: chip.getAttribute('data-pick-accept'), onFile: function (file) { startWithFile(file, f._opts, f); } });
        });
      })(chips[ci]);
    }
    if (drop) {
      // Clicking the drop zone opens the native file picker (same accept
      // list as the Browse button) — the zone is a button, so a tap/keypress
      // must not be dead. Drag-and-drop still works below.
      drop.addEventListener('click', function () {
        pickFile({ accept: (f._opts && f._opts.accept) || '.gpx,.xml,.kml,.kmz', onFile: function (file) { startWithFile(file, f._opts, f); } });
      });
      drop.addEventListener('dragenter', function (ev) {
        if (!_fileDrag(ev)) return;
        depth++; ev.preventDefault();
        drop.classList.add('drag-active');
      });
      drop.addEventListener('dragover', function (ev) { if (_fileDrag(ev)) { try { ev.preventDefault(); } catch (_) {} } });
      drop.addEventListener('dragleave', function () {
        depth--;
        if (depth <= 0) { depth = 0; drop.classList.remove('drag-active'); }
      });
      drop.addEventListener('drop', function (ev) {
        ev.preventDefault();
        depth = 0;
        drop.classList.remove('drag-active');
        var file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (!file) return;
        startWithFile(file, f._opts, f);
      });
    }
  }

  function _closeOverlay(f) {
    if (f._timer) { try { clearTimeout(f._timer); } catch (_) {} f._timer = null; }
    var container = f._container;
    if (container) {
      var el = container.querySelector('.sr-import-overlay');
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }
  }

  // Wire the overlay controls. The pick stage binds the drop zone (drag &
  // drop a File → startWithFile), the suggested-format chips and the Browse
  // button (native picker filtered per format).
  function _bindOverlay(f, container) {
    if (!container) return;
    var cancel = container.querySelector('#sr-import-cancel');
    if (cancel) cancel.addEventListener('click', function () { _closeOverlay(f); });
    if (f.stage === 'pick') {
      _bindPickStage(f, container);
    }
    var close = container.querySelector('#sr-import-close');
    if (close) close.addEventListener('click', function () {
      var wasDone = f.stage === 'done';
      _closeOverlay(f);
      if (f._opts && typeof f._opts.onClose === 'function') f._opts.onClose(f, wasDone);
    });
    var confirmBtn = container.querySelector('#sr-import-confirm');
    if (confirmBtn) confirmBtn.addEventListener('click', function () { _runProgress(f); });
    // Activity picker pills (review card): selecting one updates the flow's
    // activity and the radiogroup state (active pill + aria-checked).
    var actOpts = container.querySelectorAll('[data-import-activity]');
    for (var a = 0; a < actOpts.length; a++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          if (f.stage !== 'preview') return;
          var val = btn.getAttribute('data-import-activity');
          f.activity = val;
          // Recompute the pace-derived summary too (F8) — picking Cycling must
          // change the review's duration, not just the pill state.
          f.transportMode = _transportForActivity(val);
          f.durMin = _estimateDurMin(f.km, val);
          _renderOverlay(f, container);
        });
      })(actOpts[a]);
    }
    var viewBtn = container.querySelector('#sr-import-view');
    if (viewBtn) viewBtn.addEventListener('click', function () {
      if (f._opts && typeof f._opts.onView === 'function') f._opts.onView(f);
      // It is the done card's ONLY button now, so it also dismisses the card —
      // the same dismissal `#sr-import-close` performed (including the
      // `wasDone` notification the panel uses to refresh its own list).
      if (f.stage === 'done') {
        _closeOverlay(f);
        if (f._opts && typeof f._opts.onClose === 'function') f._opts.onClose(f, true);
      }
    });
  }

  // Animate the progress bar to 90% over ~600ms, then invoke onConfirm and
  // show the post-import summary at 100%.
  function _runProgress(f) {
    if (!f || f.stage !== 'preview') return;
    f.stage = 'progress';
    f.pct = 58;
    // Paint the progress card — without this the bar never became visible
    // during import (the old code only nudged fill/percent elements that
    // live on the progress card, while the preview card stayed on screen).
    _renderOverlay(f, f._container);
    var next = function () {
      var pct = f.pct || 0;
      if (pct < 90) {
        f.pct = Math.min(90, pct + 12);
        _updateProgressUi(f, f._container, f.pct);
        f._timer = setTimeout(next, 60);
      } else {
        var opts = f._opts || {};
        if (typeof opts.onConfirm === 'function') opts.onConfirm(f);
        f.pct = 100;
        f.stage = 'done';
        _renderOverlay(f, f._container);
        _updateProgressUi(f, f._container, 100);
      }
    };
    next();
  }

  // Create the flow handle synchronously so callers can track it before the
  // FileReader resolves (the picker path returns it from start() immediately).
  function _newFlow(opts) {
    return {
      stage: 'progress', pct: 6,
      progressMsg: _t('panel.savedRoutes.reading', 'Reading file…'),
      file: null,
      activity: 'hiking',
      customName: null,
      _opts: opts || {},
      _container: (opts && opts.container) || null,
      _timer: null,
      render: function (container) {
        if (container) this._container = container;
        _renderOverlay(this, this._container);
      },
      close: function () { _closeOverlay(this); }
    };
  }

  // ── KMZ (zipped KML) reader ──────────────────────────────────────────
  // The exporter writes a STORE-only KMZ; real Google Earth KMZ usually
  // DEFLATE-compresses doc.kml. A KMZ is a plain ZIP: read the End Of Central
  // Directory, walk the central directory to the first .kml entry, then read
  // its local header. STORE entries (method 0) decode directly; DEFLATE
  // entries (method 8) inflate through DecompressionStream('deflate-raw')
  // when the platform provides it. Dependency-free and never throws — it
  // resolves to null so the caller can show a clean error.
  function _u16(u8, off) { return u8[off] | (u8[off + 1] << 8); }
  function _u32(u8, off) { return (u8[off] | (u8[off + 1] << 8) | (u8[off + 2] << 16) | (u8[off + 3] << 24)) >>> 0; }

  function _kmzFindEntry(u8) {
    var minOff = Math.max(0, u8.length - 65557);
    var eocd = -1;
    for (var i = u8.length - 22; i >= minOff; i--) {
      if (_u32(u8, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return null;
    var count = _u16(u8, eocd + 10);
    var p = _u32(u8, eocd + 16);
    var first = null;
    for (var e = 0; e < count; e++) {
      if (_u32(u8, p) !== 0x02014b50) break;
      var method = _u16(u8, p + 10);
      var compSize = _u32(u8, p + 20);
      var nameLen = _u16(u8, p + 28);
      var extraLen = _u16(u8, p + 30);
      var commentLen = _u16(u8, p + 32);
      var localOff = _u32(u8, p + 42);
      var name = '';
      for (var n = 0; n < nameLen; n++) name += String.fromCharCode(u8[p + 46 + n]);
      if (/\.kml$/i.test(name)) {
        var entry = { method: method, compSize: compSize, localOff: localOff, name: name };
        if (/^doc\.kml$/i.test(name)) return entry;
        if (!first) first = entry;
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return first;
  }

  function _kmzEntryBytes(u8, entry) {
    var p = entry.localOff;
    if (_u32(u8, p) !== 0x04034b50) return null;
    var nameLen = _u16(u8, p + 26);
    var extraLen = _u16(u8, p + 28);
    var start = p + 30 + nameLen + extraLen;
    // Trust the central directory's size: some writers leave the local
    // header's size fields at 0 behind a data descriptor.
    var end = entry.compSize ? start + entry.compSize : u8.length;
    return u8.subarray(start, Math.min(end, u8.length));
  }

  function _decodeUtf8(u8) {
    if (typeof TextDecoder !== 'undefined') {
      try { return new TextDecoder('utf-8').decode(u8); } catch (_) { /* fall through */ }
    }
    var s = '';
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return s;
  }

  // Resolves to the inner KML string, or null when the archive can't be read.
  function _unzipKmz(data) {
    try {
      var u8 = (data instanceof Uint8Array) ? data : new Uint8Array(data);
      var entry = _kmzFindEntry(u8);
      if (!entry) return Promise.resolve(null);
      var raw = _kmzEntryBytes(u8, entry);
      if (!raw || !raw.length) return Promise.resolve(null);
      if (entry.method === 0) return Promise.resolve(_decodeUtf8(raw));
      if (entry.method === 8 && typeof DecompressionStream === 'function') {
        var ds = new DecompressionStream('deflate-raw');
        var writer = ds.writable.getWriter();
        writer.write(raw).then(function () { return writer.close(); }).catch(function () {});
        var reader = ds.readable.getReader();
        var chunks = [], total = 0;
        var pump = function () {
          return reader.read().then(function (r) {
            if (r.done) {
              var out = new Uint8Array(total), off = 0;
              for (var i = 0; i < chunks.length; i++) { out.set(chunks[i], off); off += chunks[i].length; }
              return _decodeUtf8(out);
            }
            chunks.push(r.value); total += r.value.length;
            return pump();
          });
        };
        return pump();
      }
      return Promise.resolve(null);
    } catch (_) { return Promise.resolve(null); }
  }

  // Entry point for BOTH the file picker and drag-and-drop. Reads + parses
  // the file, then shows the pre-import review. Returns the flow object.
  function startWithFile(file, opts, flow) {
    opts = opts || {};
    var f = flow || _newFlow(opts);
    f._opts = opts;
    // Keep the LIVE container if the flow already has one (a panel re-render
    // re-mounted the overlay into a fresh node via flow.render(newContainer)
    // and updated f._container). Blindly resetting to opts.container here
    // would render the preview/progress into the stale — possibly detached —
    // original node, so picking a file would appear to do "nothing".
    if (!f._container) f._container = opts.container || null;
    var flow = f;
    flow.file = file;
    var container = f._container || null;
    if (!file || typeof file.size !== 'number') {
      flow.stage = 'error';
      flow.error = _t('panel.savedRoutes.gpxReadError', 'Failed to read file');
      if (container) _renderOverlay(flow, container);
      return flow;
    }
    if (file.size > MAX_IMPORT_SIZE) {
      flow.stage = 'error';
      flow.error = _t('panel.savedRoutes.gpxTooLarge', 'Route file too large') + ' (' + (file.size / 1024 / 1024).toFixed(1) + ' MB). ' + _t('panel.savedRoutes.maxSize', 'Max is 10 MB.');
      if (container) _renderOverlay(flow, container);
      _toast(flow.error, 'warn');
      return flow;
    }
    if (container) _renderOverlay(flow, container);
    // .kmz is a ZIP — read it as bytes and unzip to the inner KML first.
    var isKmz = /\.kmz$/i.test(String(file && file.name || ''));
    var reader = new FileReader();
    reader.onprogress = function (e) {
      if (flow.stage !== 'progress') return;
      if (e && e.lengthComputable && e.total > 0) {
        var p = 6 + Math.round(42 * (e.loaded / e.total));
        if (p > (flow.pct || 0)) {
          flow.pct = p;
          _updateProgressUi(flow, container, p);
        }
      }
    };
    // Decode the document text into the review/preview state. `isKml` routes
    // to KmlParser (used for .kml AND the inner KML of a .kmz), else GpxParser.
    var _handleText = function (text, isKml) {
      flow.stage = 'progress';
      flow.pct = 52;
      flow.progressMsg = _t('panel.savedRoutes.parsing', 'Parsing waypoints…');
      _renderOverlay(flow, container);
      if (isKml && (!window.KmlParser || typeof window.KmlParser.parse !== 'function')) {
        flow.stage = 'error';
        flow.error = _t('panel.savedRoutes.gpxUnavailable', 'KML importer unavailable. Please update the app.');
        _renderOverlay(flow, container);
        return;
      }
      if (!isKml && (!window.GpxParser || typeof window.GpxParser.parse !== 'function')) {
        flow.stage = 'error';
        flow.error = _t('panel.savedRoutes.gpxUnavailable', 'GPX importer unavailable. Please update the app.');
        _renderOverlay(flow, container);
        return;
      }
      var maxWp = (typeof opts.maxWaypoints === 'number' && opts.maxWaypoints > 0)
        ? opts.maxWaypoints : MAX_WAYPOINTS;
      var result;
      try {
        // Parse up to the SAFETY ceiling so the summary stats cover the whole
        // file; the user-facing cap is applied below, after the math (F6).
        result = isKml
          ? window.KmlParser.parse(text, { limit: PARSE_SAFETY_LIMIT })
          : window.GpxParser.parse(text, { limit: PARSE_SAFETY_LIMIT });
      } catch (_) {
        flow.stage = 'error';
        flow.error = _t('panel.savedRoutes.gpxParseError', 'Invalid route file');
        _renderOverlay(flow, container);
        return;
      }
      var parsedWps = result && result.waypoints ? result.waypoints : [];
      // The two honest halves of the document (see js/gpx.mjs): the file's OWN
      // stops (<wpt>/<rtept>) and the recorded LINE (<trkpt>). A track is
      // geometry — importing its five thousand samples as waypoints is what
      // filled the app with "waypoints" that were just the line's resolution.
      var stopPts = (result && Array.isArray(result.stops)) ? result.stops : [];
      var trackPts = (result && Array.isArray(result.track)) ? result.track : [];
      var hasTrack = trackPts.length >= 2;
      // True point count BEFORE the cap, so the review/done summaries tell the
      // honest story ("1,000 of 2,431").
      flow.totalWps = (result && typeof result.total === 'number') ? result.total : parsedWps.length;
      if (!parsedWps.length) {
        flow.stage = 'error';
        flow.error = _t('panel.savedRoutes.gpxEmpty', 'No waypoints found in file');
        _renderOverlay(flow, container);
        return;
      }
      // Stats over the FULL parsed list (pre-cap) so a capped import still
      // reports the real distance/ascent of the whole file.
      // Distance/ascent follow the LINE when the file carries one, so a track's
      // numbers are its own and not a straight hop between two stops.
      var statPts = hasTrack ? trackPts : parsedWps;
      var km = 0;
      for (var i = 1; i < statPts.length; i++) {
        km += _haversineKm(statPts[i - 1].lat, statPts[i - 1].lon, statPts[i].lat, statPts[i].lon);
      }
      // Best-effort ascent from real per-waypoint elevation (GPX <ele> / KML
      // altitude — both parsers emit `.elev`; `.z` tolerated for legacy
      // records). GPX rarely carries elevation; flat estimate otherwise.
      var ascent = 0;
      // RT-1: descent from the SAME elevation pairs. The downhill half of the
      // profile used to be discarded, so an imported route could never show a
      // real Descent (imported routes carry no routeFeature geometry to fall
      // back to, unlike an ORS-routed one).
      var descent = 0;
      var sawElev = false;
      for (var j = 1; j < statPts.length; j++) {
        var z0 = statPts[j - 1] && (statPts[j - 1].z != null ? statPts[j - 1].z : statPts[j - 1].elev);
        var z1 = statPts[j] && (statPts[j].z != null ? statPts[j].z : statPts[j].elev);
        if (z0 == null || z1 == null) continue;
        sawElev = true;
        if (z1 > z0) ascent += (z1 - z0);
        else if (z1 < z0) descent += (z0 - z1);
      }
      // NOW shape the list the user will import: simplify the TRACK first so a
      // dense GPS trace keeps its whole line instead of losing its second half
      // to the point cap (see `_fitToCap`), then apply the cap as the last
      // resort. The honest stats above were computed over the FULL file, so the
      // review still reports the real distance and ascent.
      var wps;
      flow.truncatedTo = null;
      flow.simplifiedFrom = null;
      flow.kind = hasTrack ? 'track' : 'waypoints';
      flow.trackPts = 0;
      flow.loopTrip = false;
      flow.routeFeature = null;
      if (hasTrack) {
        // THE TRACK IS THE ROUTE. Simplify the LINE (not the waypoint list) so
        // a dense GPS trace keeps its whole shape instead of losing its second
        // half to the cap, and keep it as GeoJSON — the shape every route
        // surface already reads for the drawn line and the elevation profile.
        var geom = _fitToCap(trackPts, maxWp);
        if (geom.length > maxWp) {
          geom = geom.slice(0, maxWp);
          flow.truncatedTo = maxWp;
        }
        if (geom.length < trackPts.length) flow.simplifiedFrom = trackPts.length;
        flow.trackPts = geom.length;
        flow.routeFeature = {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: geom.map(function (p) {
              return (p.elev != null) ? [p.lon, p.lat, p.elev] : [p.lon, p.lat];
            })
          },
          properties: { source: 'gpx-import', points: geom.length }
        };
        // Stops are the file's own waypoints. A track with none still needs a
        // start pin (the map and the route card anchor on it), and a NON-loop
        // track ends somewhere worth naming — a loop does not: it finishes
        // where it began, and inventing a destination there is the same lie as
        // calling its vertices waypoints.
        var first = geom[0];
        var last = geom[geom.length - 1];
        flow.loopTrip = _haversineKm(first.lat, first.lon, last.lat, last.lon) <= 0.05;
        wps = stopPts.slice();
        if (!wps.length) {
          wps = [{ lat: first.lat, lon: first.lon, elev: first.elev, type: 'origin', name: _t('panel.savedRoutes.startPoint', 'Start') }];
        } else {
          wps[0].type = 'origin';
        }
        if (!flow.loopTrip) {
          var lastStop = wps[wps.length - 1];
          if (!lastStop || _haversineKm(lastStop.lat, lastStop.lon, last.lat, last.lon) > 0.03) {
            wps.push({ lat: last.lat, lon: last.lon, elev: last.elev, type: 'dest', name: _t('panel.savedRoutes.finishPoint', 'Finish') });
          } else {
            lastStop.type = 'dest';
          }
        }
      } else {
        wps = parsedWps;
        if (wps.length > maxWp) {
          var fitted = _fitToCap(wps, maxWp);
          if (fitted.length < wps.length) flow.simplifiedFrom = wps.length;
          wps = fitted;
          if (wps.length > maxWp) {
            wps = wps.slice(0, maxWp);
            flow.truncatedTo = maxWp;
          }
        }
        if (wps.length) wps[0].type = 'origin';
        if (wps.length) wps[wps.length - 1].type = 'dest';
      }
      flow.name = String(file.name || '').replace(/\.(gpx|kml|kmz|xml)$/i, '') || _t('panel.savedRoutes.importedRoute', 'Imported Route');
      flow.wps = wps;
      flow.km = km;
      flow.ascent = ascent;
      // RT-1: null (not 0) when the file carried no elevation at all, so the
      // saved route keeps an honest '—' instead of claiming a flat profile.
      flow.descent = sawElev ? Math.round(descent) : null;
      flow.activity = opts.showActivity === false ? (opts.defaultActivity || 'hiking') : _activityDefault();
      // F8: duration follows the chosen activity's pace, and the transport
      // profile is recorded so the saved route remembers how it was routed.
      flow.transportMode = _transportForActivity(flow.activity);
      flow.durMin = _estimateDurMin(km, flow.activity);
      flow.customName = _importerCustomName() || null;
      flow.stage = 'preview';
      _renderOverlay(flow, container);
    };
    reader.onload = function () {
      if (isKmz) {
        _unzipKmz(reader.result).then(function (kml) {
          if (kml == null) {
            flow.stage = 'error';
            flow.error = _t('panel.savedRoutes.kmzUnreadable', 'Could not read the KMZ archive');
            _renderOverlay(flow, container);
            return;
          }
          _handleText(kml, true);
        });
        return;
      }
      _handleText(reader.result, /(\.km[lz])$/i.test(String(file && file.name || '')));
    };
    reader.onerror = function () {
      flow.stage = 'error';
      flow.error = _t('panel.savedRoutes.gpxReadError', 'Failed to read file');
      _renderOverlay(flow, container);
    };
    if (isKmz) reader.readAsArrayBuffer(file); else reader.readAsText(file);
    return flow;
  }

  // File-picker boilerplate: creates a hidden input, cleans up on cancel,
  // and after reading the chosen text file hands the File to onFile.
  function pickFile(opts) {
    opts = opts || {};
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = opts.accept || '.gpx,.xml,.kml,.kmz';
    input.style.display = 'none';
    document.body.appendChild(input);
    var _cleanupInput = function () {
      window.removeEventListener('focus', _cleanupInput);
      _removeHiddenInput(input);
    };
    window.addEventListener('focus', _cleanupInput, { once: true });
    input.addEventListener('change', function () {
      window.removeEventListener('focus', _cleanupInput);
      var file = input.files && input.files[0];
      _removeHiddenInput(input);
      if (!file) return;
      if (typeof opts.onFile === 'function') opts.onFile(file);
    });
    input.click();
  }

  // Full guided flow: show the pick overlay (drag-and-drop zone + suggested
  // formats), then startWithFile once a file arrives. Returns the flow handle
  // immediately so panels track it for overlay re-mounting across re-renders.
  function start(opts) {
    opts = opts || {};
    var flow = _newFlow(opts);
    flow.stage = 'pick';
    flow.activity = 'hiking';
    flow.transportMode = _transportForActivity('hiking');
    var container = opts.container || null;
    if (container) _renderOverlay(flow, container);
    return flow;
  }

  var RouteImporter = {
    start: start,
    startWithFile: startWithFile,
    pickFile: pickFile,
    // The one import cap both panels use (F6).
    MAX_WAYPOINTS: MAX_WAYPOINTS,
    // Pure ZIP reader for .kmz (STORE + DEFLATE via DecompressionStream).
    // Exposed for the export → import round-trip contract; resolves to the
    // inner KML string or null.
    unzipKmz: _unzipKmz
  };

  if (typeof window !== 'undefined') window.RouteImporter = RouteImporter;
  if (typeof module !== 'undefined' && module.exports) module.exports = RouteImporter;
})();

/**
 * OfflineMapAction.mjs — shared offline-map download / "💾 Cached" controller.
 * ===========================================================================
 * ONE implementation of the tile-cache action every map surface needs: report
 * what the area COSTS before anything is fetched (tile count + approximate
 * size, from the shared tile math), warm a route's bbox into the REAL
 * service-worker tile cache, read the coverage back from that same cache, and
 * flip the control into a "💾 Cached" indicator whose click deletes the area
 * again (behind the shared confirmation dialog).
 *
 * Owners (all three go through this module — do not grow a fourth copy):
 *   - TripMapPreviewCard's route action bar   (window.OfflineMapAction.create)
 *   - Map panel "More → Download map" item    (…attach, bind:false)
 *   - Saved Routes detail "Download map" CTA  (…attach)
 *
 * The COVERAGE READ is shared too: hydrateBadges() paints a host's route
 * badges (Saved Routes list rows, the trip designer's route picker) from the
 * same seam, so no surface calls isRouteCached on its own. A badge is a
 * read-only view of the cache — it never warms or deletes.
 *
 * Include contract:
 *   - Inlined via `<?!= include('src/components/OfflineMapAction.mjs'); ?>` in
 *     index-shell.html's module block, BEFORE the consumers that call it.
 *   - No `import`/`export` statements (GAS include-pipeline convention).
 *   - Attaches ONE documented global: window.OfflineMapAction (registered in
 *     scripts/window-namespace-repo-baseline.json).
 *
 * Cache truth: every read/write goes through the shared mapLeaflet seam
 * (isRouteCached / warmRouteTiles / clearRouteCache → the versioned SW tile
 * cache via OfflineCache.TILE_CACHE), with the same 12–16 zoom range and the
 * user's active basemap, so one route's area is one set of tiles everywhere.
 * A host without that seam (or without this module — e.g. a view sandbox that
 * inlines only the card) gets a HIDDEN control, never a dead one (hosts that
 * prefer a visible, honest-erroring control pass hideWhenUnavailable:false).
 *
 * Host hooks (see create() for the full list): getTarget, optsFor (the tile
 * window a saved route was warmed with), hasDownloadMarker (only a target the
 * user REALLY downloaded may claim coverage — the SW cache is shared with
 * ordinary browsing), onMissingTarget, onStateChange, onSettled (persist the
 * route's cache hint + re-check list badges).
 */

(function () {
  'use strict';

  var MIN_ZOOM = 12;
  var MAX_ZOOM = 16;
  var MAX_TILES = 2000;
  // Average raster tile (256px) over the app's basemap whitelist. Deliberately
  // an approximation and always rendered with a "~": real tiles swing from a
  // few hundred bytes (blank/water) to ~50 KB (dense terrain), so the cost line
  // is an order-of-magnitude answer, not a promise. Hosts can override it.
  var AVG_TILE_BYTES = 18 * 1024;
  // The coverage scan runs one cache.match per tile, and hosts refresh their
  // control on every form edit. One signature + a minimum interval per
  // controller keeps the indicator honest without hammering the Cache API.
  var RECHECK_MS = 30000;

  // ─── Diagnostics ──────────────────────────────────────────────────────────
  // An offline-map action is otherwise silent in the shipped app: Logger's
  // info/debug levels are suppressed once window.__APP_MODE is 'production'
  // (resolveLevel() → 'warn', and the build stamps that flag), while bare
  // console.log/debug are banned by audit:console. console.warn is the
  // sanctioned channel that still reaches the user's console, so every line
  // here is ONE warn tagged [offline-map], emitted on a phase change or a
  // verdict — never per tile. Logged values are the control's own ids, tile
  // zoom bounds and counts; the target's coordinates are never printed.
  function diag(msg, data) {
    try {
      if (data === undefined) console.warn('[offline-map] ' + msg);
      else console.warn('[offline-map] ' + msg, data);
    } catch (_) { /* console is best-effort */ }
  }

  // Same channel, but once per key: a host re-renders its control on every
  // form edit, so the "no seam" / "no target" lines must not repeat.
  var _diagOnceKeys = {};
  function diagOnce(key, msg, data) {
    if (_diagOnceKeys[key]) return;
    _diagOnceKeys[key] = true;
    diag(msg, data);
  }

  /** The target's non-sensitive identity for the log lines above. */
  function targetLabel(tg) {
    if (!tg) return null;
    return tg.id || tg.routeId || tg.name || null;
  }

  /** Fallback i18n resolver — hosts pass their own `t` (hosts that inline this
   *  module have the shared resolveText in scope); this keeps the module
   *  self-contained with English copy. */
  function defaultT(key, fallback, vars) {
    var out = (fallback != null) ? fallback : key;
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var via = window.globalT(key);
        if (typeof via === 'string' && via && via !== key) out = via;
      }
    } catch (_) { /* English literal */ }
    if (vars && typeof out === 'string') {
      for (var k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          out = out.split('{' + k + '}').join(String(vars[k]));
        }
      }
    }
    return out;
  }

  function defaultToast(message, level) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(message, level || 'info');
      }
    } catch (_) { /* toast is best-effort */ }
  }

  /** The READ half of the seam — enough to answer "is this area stored?".
   *  Kept separate from cacheApi() so a badge still reports coverage on a
   *  build that can read the tile cache but not warm it. */
  function coverageApi() {
    var ml = (typeof window !== 'undefined' && window.mapLeaflet) || null;
    return (ml && typeof ml.isRouteCached === 'function') ? ml : null;
  }

  /** The shared offline-cache seam, or null when this device/build has none. */
  function cacheApi() {
    var ml = coverageApi();
    return (ml && typeof ml.warmRouteTiles === 'function') ? ml : null;
  }

  /** Any coverage answer the seam can give, normalized to the three states the
   *  UI knows ('cached' | 'partial' | 'missing'). */
  function normState(raw) {
    return (raw === 'cached' || raw === 'partial') ? raw : 'missing';
  }

  /** The ACTIVE basemap the shared flow warms/reads with. */
  function activeTileId(api) {
    try {
      if (api && typeof api.activeTileId === 'function') return api.activeTileId() || 'osm';
    } catch (_) { /* default */ }
    return 'osm';
  }

  /** A host's tile-window declaration resolved over the shared defaults — one
   *  definition, so every warm/read/badge agrees on what "this area" means. */
  function resolveCacheOpts(src, api, defaults) {
    src = src || {};
    return {
      tileId: src.tileId || activeTileId(api),
      minZoom: num(src.minZoom, defaults.minZoom),
      maxZoom: num(src.maxZoom, defaults.maxZoom),
      maxTiles: num(src.maxTiles, defaults.maxTiles)
    };
  }

  // ─── The persistent download card ─────────────────────────────────────────
  //
  // A warm outlives the surface that started it (that is the point of an
  // offline download), so its progress cannot live in the control that began
  // it — and it cannot live in the app's ONE toast slot either: any other
  // toast during a minutes-long warm (a check-in, a save, a failed poll)
  // replaces that slot, and the warm's next tick then painted a tile count
  // into the unrelated message. This is a dedicated bottom-of-screen card for
  // the one long job the app has, rendered with the SHARED toast vocabulary
  // (`.toast-notification` + the variant classes, see _toast.css) on its own
  // slot, so the two can never fight over one element.
  var PROGRESS_CARD_ID = 'offline-download-toast';

  /** The card node, created on first use (and never a second one). */
  function progressCard(create) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    var card = null;
    try { card = document.getElementById(PROGRESS_CARD_ID); } catch (_) { card = null; }
    if (!card && create) {
      try {
        card = document.createElement('div');
        card.id = PROGRESS_CARD_ID;
        card.className = 'toast-notification toast-progress toast-info toast-sticky';
        card.setAttribute('role', 'status');
        card.setAttribute('aria-live', 'polite');
        card.setAttribute('data-offline-download', '1');
        // Same inner shape as globalShowToast's card (icon · title · message ·
        // ✕) and the same escape discipline: every value below is written with
        // textContent, never interpolated into markup.
        card.innerHTML = '<span class="toast-icon" aria-hidden="true">\u23F3</span>'
          + '<span class="toast-body">'
          + '<span class="toast-title"></span>'
          + '<span class="toast-msg"></span>'
          + '</span>'
          + '<button type="button" class="toast-close" aria-label="' + defaultT('notificationCenter.dismiss', 'Dismiss') + '">\u2715</button>';
        if (document.body && typeof document.body.appendChild === 'function') document.body.appendChild(card);
      } catch (_) { return null; }
      var close = card.querySelector ? card.querySelector('.toast-close') : null;
      // Dismissing hides the CARD; it never cancels the download (the warm is
      // page-owned, and progress keeps going whether or not it is watched).
      if (close) close.onclick = hideProgressCard;
    }
    return card || null;
  }

  /** Put the card on screen (or refresh what it says).
   *
   *  ONE card serves every host, so a caller with nothing to say must not blank
   *  the line another host is already reporting — an empty message only clears
   *  a card that was not on screen. (Defensive: two hosts that share a warm
   *  share its window, so they price the area identically today.) */
  function showProgressCard(title, message) {
    var card = progressCard(true);
    if (!card) return false;
    try {
      var titleEl = card.querySelector('.toast-title');
      var msgEl = card.querySelector('.toast-msg');
      var wasOnScreen = !!(card.classList && card.classList.contains('show'));
      if (titleEl) titleEl.textContent = title || '';
      if (msgEl && (message || !wasOnScreen)) msgEl.textContent = message || '';
      card.setAttribute('data-state', 'warming');
      void card.offsetWidth;
      card.classList.add('show');
    } catch (_) { return false; }
    return true;
  }

  /** Update the running job's line. False when the card is NOT on screen —
   *  the user dismissed it, and a progress tick must not bring it back. */
  function updateProgressCard(message) {
    var card = progressCard(false);
    if (!card || !card.classList || !card.classList.contains('show')) return false;
    try {
      var msgEl = card.querySelector ? card.querySelector('.toast-msg') : null;
      if (msgEl) msgEl.textContent = message || '';
    } catch (_) { return false; }
    return true;
  }

  /** Take the card off screen (the job ended, or the user dismissed it). */
  function hideProgressCard() {
    var card = progressCard(false);
    if (!card || !card.classList) return;
    try {
      card.classList.remove('show');
      card.setAttribute('data-state', 'idle');
    } catch (_) { /* best-effort */ }
  }

  // ─── In-flight warms: a download belongs to the AREA, not to a control ───
  //
  // Closing the surface does not stop a warm, so the same area can be asked
  // for twice: the panel reopened, a second host rendering the same route, a
  // re-render that produced a fresh control. Each of those must JOIN the warm
  // in flight instead of starting a duplicate copy of the same work (double
  // the tile traffic, two sets of callbacks, two outcome toasts). Keyed by the
  // area's identity + the window it is warmed with, so genuinely different
  // areas still warm independently.
  var _warms = {};

  /** Cheap identity of the target's point set — re-reading the tile cache is
   *  only worth it when the area actually moved. */
  function signatureOf(target) {
    var pts = (target && target.waypoints) || [];
    if (!Array.isArray(pts) || pts.length < 2) return '';
    var a = pts[0], b = pts[pts.length - 1];
    return pts.length + ':' + a.lat.toFixed(3) + ',' + a.lon.toFixed(3)
      + ':' + b.lat.toFixed(3) + ',' + b.lon.toFixed(3);
  }

  /** `label`/`progress` may be an element OR a selector inside the control, so
   *  a host that re-renders its markup can rebind by selector (see attach). */
  function nodeOf(button, ref) {
    if (!ref) return null;
    if (typeof ref === 'string') {
      try { return button.querySelector(ref); } catch (_) { return null; }
    }
    return ref;
  }

  function num(value, fallback) {
    return (typeof value === 'number' && isFinite(value)) ? value : fallback;
  }

  /** Identity of ONE warm (see _warms): the area, its window and its basemap. */
  function warmKey(tg, copts) {
    return (targetLabel(tg) || 'area') + '|' + copts.tileId + '|' + copts.minZoom
      + '-' + copts.maxZoom + '|' + copts.maxTiles + '|' + signatureOf(tg);
  }

  /**
   * Build a controller bound to one control element.
   *
   * opts:
   *   button     (required) the control to paint + toggle (button, or a
   *              role="menuitem" element when bind:false).
   *   label      (optional) child node (or selector) whose textContent carries
   *              the label; falls back to the control itself.
 *   progress   (optional) child node (or selector) shown only while warming
 *              (the Saved Routes spinner) — hidden otherwise.
 *   hint       (optional) child node (or selector) that carries the area's
 *              estimated cost ("~7.4 MB", or "~40% · ~35 MB" when the warm's
 *              maxTiles bound stores only part of the area) while the control
 *              would download; empty + hidden once the area is stored. The
 *              same string is always set as data-cache-estimate on the
 *              control, and the full sentence rides title/aria-label.
 *   avgTileBytes (optional) override for the average tile size behind the
 *              size estimate (default 18 KB — see AVG_TILE_BYTES).
   *   getTarget  (required) () => cache target ({ waypoints, routeFeature,
   *              feature }) or null when there is nothing to cache.
   *   optsFor    (optional) (target, api) => { tileId, minZoom, maxZoom,
   *              maxTiles } — the window a saved route was warmed with.
   *   hasDownloadMarker (optional) (target) => boolean. When it returns false
   *              the read coverage is never painted as cached/partial: the SW
   *              tile cache also holds tiles from ordinary browsing, so only a
   *              target the user really downloaded may claim offline coverage.
   *   onMissingTarget   (optional) () => void — the control was activated with
   *              nothing to act on (e.g. <2 waypoints).
   *   onStateChange     (optional) (target, state) => void — a fresh read.
   *   onSettled         (optional) (target, outcome) => void, outcome = { kind:
   *              'download'|'delete', ok, result, opts }. Runs BEFORE the
   *              post-action re-read, so persisting a marker here is visible to
   *              the refresh.
   *   activeClass  (optional) class toggled on the control while stored.
   *   keepWhenUnavailable / keepWhenNoTarget (default false) keep the control
   *              visible (painted as a download) instead of hiding it.
   *   bind        (default true) attach the control's own click listener; pass
   *              false when a delegated host handler drives toggle().
   *   t / toast   (optional) (key, fallback) => string / (message, level) => void.
   *   minZoom / maxZoom / maxTiles / recheckMs  (optional) overrides.
   *
   * Returns { refresh(force), toggle(), download(), deleteCached(), state() }.
   */
  function create(opts) {
    var o = opts || {};
    var button = o.button;
    if (!button || typeof button.addEventListener !== 'function') {
      return { refresh: function () { return false; }, toggle: function () {},
        download: function () {}, deleteCached: function () {}, state: function () { return 'missing'; } };
    }
    var label = nodeOf(button, o.label);
    var progress = nodeOf(button, o.progress);
    var hint = nodeOf(button, o.hint);
    var t = typeof o.t === 'function' ? o.t : defaultT;
    var toast = typeof o.toast === 'function' ? o.toast : defaultToast;
    var minZoomOpt = num(o.minZoom, MIN_ZOOM);
    var maxZoomOpt = num(o.maxZoom, MAX_ZOOM);
    var maxTilesOpt = num(o.maxTiles, MAX_TILES);
    var avgTileBytes = num(o.avgTileBytes, AVG_TILE_BYTES);
    var recheckMs = num(o.recheckMs, RECHECK_MS);
    var hideWhenUnavailable = o.hideWhenUnavailable !== false;
    var hideWhenNoTarget = o.hideWhenNoTarget !== false;

    var state = 'missing';      // 'missing' | 'partial' | 'cached'
    // What the current target's area costs to download, refreshed with the
    // target ({ tiles, total, capped, bytes, short, title }). Null when the
    // host's map module can't describe the area.
    var estimate = null;
    // A warm that failed left nothing usable behind: keep offering the action
    // as "↻ Retry" instead of dropping back to a "Download map" that reads
    // like the failure never happened.
    var retryPending = false;
    // WHY the last attempt failed, in the user's language — the toast that
    // announced it is transient, and a bare "↻ Retry" with no reason is the
    // report that produced this line (user: "this doesnt work"). Painted into
    // the control's hint line, title, accessible name and data-cache-reason.
    var retryReason = '';
    var lastSig = '';
    var lastCheckedAt = 0;
    var scanning = false;
    var busy = false;
    // Identity of the area whose warm THIS control joined (see joinRunning): a
    // reopened panel or a re-rendered control must show the job already running
    // for its area rather than offer a duplicate download.
    var adoptedKey = '';
    // Whether the ONE progress card is currently this controller's to take
    // down. Settling an unrelated job (a delete of a different area, whose
    // outcome runs through the same settle() path) must not hide the card of a
    // download that is still running.
    var ownsCard = false;

    function target() {
      try { return (typeof o.getTarget === 'function') ? o.getTarget() : null; } catch (_) { return null; }
    }

    /** The tile window to read + write for `tg`: the host's own window when it
     *  declares one (a saved route carries the basemap it was warmed with),
     *  else the active basemap over the shared 12–16 range. */
    function cacheOpts(api, tg) {
      var src = null;
      if (typeof o.optsFor === 'function') {
        try { src = o.optsFor(tg, api) || null; } catch (_) { src = null; }
      }
      return resolveCacheOpts(src, api, {
        minZoom: minZoomOpt, maxZoom: maxZoomOpt, maxTiles: maxTilesOpt
      });
    }

    /** Interpolate {var} placeholders — hosts' `t` (RouteUiHelpers.t) takes no
     *  vars, so the controller does the substitution itself. */
    function fill(template, vars) {
      var out = String(template == null ? '' : template);
      for (var k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          out = out.split('{' + k + '}').join(String(vars[k]));
        }
      }
      return out;
    }

    /** "7.4 MB" / "540 KB" — one decimal below 10 MB, whole above. */
    function fmtSize(bytes) {
      var mb = bytes / (1024 * 1024);
      if (mb >= 1) return mb.toFixed(mb >= 10 ? 0 : 1) + ' MB';
      return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    }

    /** The area's cost, so the user knows what an offline download buys before
     *  starting it: tile count (bounded by the same maxTiles the warm uses) and
     *  an approximate size. Free when the map module exposes the tile math. */
    function estimateFor(api, tg, copts) {
      if (!api || typeof api.routeBbox !== 'function' || typeof api.countTilesForBbox !== 'function') return null;
      var bbox = null;
      try { bbox = api.routeBbox(tg); } catch (_) { bbox = null; }
      if (!bbox) return null;
      var total = 0;
      try { total = api.countTilesForBbox(bbox, copts); } catch (_) { total = 0; }
      if (!(total > 0)) return null;
      var tiles = Math.min(total, copts.maxTiles);
      var capped = total > copts.maxTiles;
      var size = fmtSize(tiles * avgTileBytes);
      // Coverage as a PERCENTAGE, not a tile count (user request): the inline
      // hint sits inside the CTA and a "~2000/3408 tiles (capped)" ran the
      // button out to a width it didn't need. A share of the area says the same
      // thing in a fraction of the space. Rounding can only land in 1–99% here
      // (capped means tiles < total), so "100%" never appears on the capped
      // branch. Tile counts stay available on the estimate object for callers
      // that need the raw numbers — they are just not what the button says.
      var pct = Math.round((tiles / total) * 100);
      var vars = { count: tiles, total: total, size: size, pct: pct };
      return {
        tiles: tiles,
        total: total,
        capped: capped,
        pct: pct,
        bytes: tiles * avgTileBytes,
        // Both the key AND the English fallback differ per branch — a shared
        // fallback would silently drop the cap from the copy wherever the
        // dictionary isn't loaded yet (fallback copy is what ships). The capped
        // form keeps the percentage because that IS the cap's meaning (the warm
        // stores a bounded share of the area); an uncapped download stores the
        // whole area, so it needs only the size.
        short: fill(t(capped
          ? 'panel.savedRoutes.estimateCapped'
          : 'panel.savedRoutes.estimate',
        capped ? '~{pct}% · ~{size}' : '~{size}'), vars),
        title: fill(t('panel.savedRoutes.estimateTitle',
          'Offline map area: about {size} — {pct}% of it will be cached'), vars)
      };
    }

    /** Drop any painted cost (hidden control / nothing to download). */
    function clearEstimate() {
      estimate = null;
      button.removeAttribute('data-cache-estimate');
      if (hint) { hint.textContent = ''; hint.hidden = true; }
    }

    /** May this target's coverage be reported as an offline copy at all? */
    function trusted(tg) {
      if (typeof o.hasDownloadMarker !== 'function') return true;
      try { return !!o.hasDownloadMarker(tg); } catch (_) { return false; }
    }

    function stored() { return state === 'cached' || state === 'partial'; }

    /** Paint the control. `next` is a real cache state, 'warming' or 'retry'. */
    function paint(next, detail) {
      var text;
      if (next === 'warming') {
        text = '⏳ ' + t('panel.savedRoutes.caching', 'Caching…') + (detail ? ' ' + detail : '');
      } else if (next === 'cached') {
        text = '💾 ' + t('panel.savedRoutes.cached', 'Cached');
      } else if (next === 'partial') {
        text = '💾 ' + t('panel.savedRoutes.cachePartialShort', 'Cached (partial)');
      } else if (next === 'retry') {
        text = '↻ ' + t('panel.savedRoutes.cacheRetry', 'Retry');
      } else if (next === 'deleting') {
        text = '⏳ ' + t('panel.savedRoutes.deletingCache', 'Deleting…');
      } else {
        text = '⬇️ ' + t('panel.savedRoutes.downloadMap', 'Download map');
      }
      if (label) label.textContent = text; else button.textContent = text;
      var isStored = (next === 'cached' || next === 'partial');
      if (isStored) button.setAttribute('data-cache-state', next);
      else button.removeAttribute('data-cache-state');
      if (progress) progress.hidden = (next !== 'warming');
      if (typeof o.activeClass === 'string' && o.activeClass) {
        if (isStored) button.classList.add(o.activeClass);
        else button.classList.remove(o.activeClass);
      }
      // The area's cost, offered only while the control downloads (a stored
      // area's click deletes, and "how big is it" is no longer the question).
      var showCost = !!estimate && !isStored && next !== 'deleting';
      // A pending retry says WHY instead of what it would cost — the reason is
      // the only thing that helps at that point (and the cost stays on
      // data-cache-estimate / the title).
      var hintText = (next === 'retry' && retryReason)
        ? retryReason : (showCost ? estimate.short : '');
      if (hint) {
        hint.textContent = hintText;
        hint.hidden = !hintText;
      }
      if (next === 'retry' && retryReason) button.setAttribute('data-cache-reason', retryReason);
      else button.removeAttribute('data-cache-reason');
      if (showCost) button.setAttribute('data-cache-estimate', estimate.short);
      else button.removeAttribute('data-cache-estimate');
      // Toggle contract: once the area is stored, a click deletes it — so the
      // label, title and accessible name all describe that action.
      var actionTitle = isStored
        ? t('panel.savedRoutes.deleteCacheTitle', 'This route\u2019s map is stored offline \u2014 click to delete it')
        : (showCost ? estimate.title : t('panel.savedRoutes.cacheTitle', 'Download this route\u2019s map area for offline use'));
      var actionLabel = isStored
        ? t('panel.savedRoutes.deleteCacheLabel', 'Delete cached map')
        : t('panel.savedRoutes.downloadMap', 'Download map') + (showCost ? ' \u00b7 ' + estimate.short : '');
      if (next === 'retry' && retryReason) {
        button.setAttribute('title', retryReason + ' \u2014 ' + actionTitle);
        button.setAttribute('aria-label', actionLabel + ' \u00b7 ' + retryReason);
      } else {
        button.setAttribute('title', actionTitle);
        button.setAttribute('aria-label', actionLabel);
      }
    }

    /** Repaint the cost line alone (no cache read) — for a target that moved
     *  while a scan was in flight or inside the re-read throttle window. */
    function paintCost() {
      if (busy) return;                          // warming/deleting owns the label
      paint(retryPending ? 'retry' : state);
    }

    /** Read the real cache state and paint (throttled; force re-reads). */
    function refresh(force) {
      // Gate: offline support disabled — hide the download control.
      if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
        if (hideWhenUnavailable) {
          button.hidden = true;
          clearEstimate();
          lastSig = '';
          retryPending = false;
          return false;
        }
        button.hidden = false;
        paint('missing');
        return false;
      }
      var api = cacheApi();
      var tg = target();
      if (!api) diagOnce('no-coverage-seam',
        'refresh: window.mapLeaflet.isRouteCached is missing — the control stays hidden');
      if (!api || !tg) {
        // No seam (a build/device without offline maps) or nothing to cache:
        // hide the control, unless the host asked for a visible one.
        if ((!api && hideWhenUnavailable) || (!tg && hideWhenNoTarget)) {
          button.hidden = true;
          clearEstimate();
          lastSig = '';
          retryPending = false;
          return false;
        }
        button.hidden = false;
        clearEstimate();
        lastSig = '';
        retryPending = false;
        paint('missing');
        return false;
      }
      button.hidden = false;
      var copts = cacheOpts(api, tg);
      var prevCost = estimate ? estimate.short : '';
      estimate = estimateFor(api, tg, copts);
      var sig = signatureOf(tg);
      var now = Date.now();
      // The cost follows the CURRENT target even when the coverage read is
      // throttled or still in flight (a verification scan takes a while).
      if (estimate && estimate.short !== prevCost) paintCost();
      // A warm already in flight for THIS area owns the control: the download is
      // page-owned, so a surface that mounts (or re-renders) mid-download shows
      // the job that is really running — and settles with its verdict — instead
      // of claiming the area is downloadable when it is being downloaded.
      var runKey = warmKey(tg, copts);
      var runningWarm = busy ? null : _warms[runKey];
      if (runningWarm) {
        if (joinRunning(runKey, runningWarm, tg, copts)) beginWarming(runningWarm.line);
        return true;
      }
      if (!force) {
        if (busy || scanning) return true;                                  // one scan in flight
        if (sig === lastSig && (now - lastCheckedAt) < recheckMs) return true;
      }
      if (sig !== lastSig) { retryPending = false; retryReason = ''; }   // the old failure was another area
      lastSig = sig;
      lastCheckedAt = now;
      scanning = true;
      Promise.resolve(api.isRouteCached(tg, copts)).then(function (next) {
        scanning = false;
        // The target may have moved while the scan ran — never paint a state
        // that belongs to a different area; re-read the one on screen instead.
        if (signatureOf(target() || {}) !== sig) { refresh(true); return; }
        var prevState = state;
        state = trusted(tg) ? normState(next) : 'missing';
        if (state !== prevState) {
          diag('coverage read → ' + state + (trusted(tg) ? '' : ' (no download marker on this target)'));
        }
        if (state === 'missing') {
          // Never let a re-read silently downgrade a failed action to a plain
          // "Download map" — the area is still not stored.
          if (retryPending) paint('retry'); else paint('missing');
        } else {
          retryPending = false;
          retryReason = '';
          paint(state);
        }
        if (typeof o.onStateChange === 'function') {
          try { o.onStateChange(tg, state); } catch (_) { /* host hook */ }
        }
      }, function () {
        scanning = false;
      });
      return true;
    }

    /** Re-read the cache state after an action settled, then tell the host. */
    function settle(outcome) {
      diag('settled', { kind: outcome && outcome.kind, ok: !!(outcome && outcome.ok) });
      busy = false;
      adoptedKey = '';
      button.disabled = false;
      button.removeAttribute('aria-busy');
      if (progress) progress.hidden = true;
      // The job's progress card goes away; the OUTCOME keeps the app's ordinary
      // toast — the two used to share one element, which is why the completion
      // copy was shown and dismissed in the same breath (user report). Only the
      // controller that opened the card may close it.
      if (ownsCard) { ownsCard = false; hideProgressCard(); }
      lastCheckedAt = 0;
      scanning = false;
      var tg = target();
      var info = outcome || { kind: 'download', ok: false, result: null, opts: null };
      info.target = tg;
      if (typeof o.onSettled === 'function') {
        try { o.onSettled(tg, info); } catch (_) { /* host hook */ }
      }
      refresh(true);
    }

    /** Announce a warm's outcome; true when the area really landed in the SW
     *  cache. The same matrix everywhere, so a failed/partial download reads
     *  identically wherever it was started. */
    function report(loaded, failed, result, announce) {
      diag('warm result', { loaded: loaded, failed: failed, result: result });
      // ONE announcement per warm: every controller that adopted the running
      // warm still computes its own verdict (and its own Retry reason), but
      // only the click that started it speaks — otherwise a re-opened map
      // said "Map cached for offline use" a second time for work it did not do.
      var speak = announce !== false;
      var attempted = (result && typeof result.attempted === 'number') ? result.attempted : (loaded + failed);
      var coverage = (result && typeof result.coverage === 'number') ? result.coverage : null;
      var verified = (result && typeof result.verified === 'number') ? result.verified : null;
      var verifiedAll = !!(result && result.verifiedAll);
      // Announce AND remember the failure: the toast is gone in seconds, but
      // the control keeps saying "↻ Retry" — it has to say why (see
      // retryReason / paint).
      function fail(key, fallback, level) {
        diag('download verdict: FAILED (' + key + ') — the control keeps saying Retry');
        retryReason = t(key, fallback);
        if (speak) toast(retryReason, level);
        return false;
      }
      if (result && result.timedOut) {
        return fail('panel.savedRoutes.cacheTimeout', 'Map download timed out — try again', 'error');
      }
      if (result && result.cacheUnavailable) {
        return fail('panel.savedRoutes.cacheUnavailable', 'Offline maps are not available on this device', 'error');
      }
      // "Nothing was fetched" is not "nothing was stored". The tile cache is
      // shared with ordinary browsing, so a route the user has already panned
      // over can be fully present before the first click: the coverage read
      // skips every tile it still holds and the verification pass reports them
      // as `verified` / `verifiedAll`. Only a warm that fetched nothing AND has
      // nothing to show for it is a failure — otherwise the control offered
      // "Download map" for an area that was already offline, called the no-op
      // a failure, and stayed on Retry forever without ever recording the
      // marker that would have flipped it to Cached.
      var wanted = (result && typeof result.total === 'number') ? result.total : null;
      var storedEnough = verifiedAll === true
        || (verified != null && wanted != null && wanted > 0 && verified >= wanted);
      if (attempted === 0 && loaded === 0 && failed === 0 && !storedEnough) {
        return fail('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection', 'warn');
      }
      if (failed > 0 && loaded === 0) {
        return fail('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection', 'error');
      }
      if (verified === 0 || (verified != null && !verifiedAll && coverage === 0)) {
        // The tiles were fetched but the tile cache stayed EMPTY, so nothing
        // may claim "Cached". Control by a service worker is no longer part of
        // this verdict (the page stores the tiles itself): an empty store now
        // means the writes were refused or the responses were not usable.
        return fail('panel.savedRoutes.cacheRetryWaiting',
          'The map could not be stored for offline use — try again', 'warn');
      }
      retryReason = '';
      var capped = !!(result && result.capped);
      var alreadyStored = attempted === 0 && loaded === 0 && failed === 0 && storedEnough;
      diag('download verdict: OK' + (capped ? ' (partial — the area is bigger than maxTiles)' : '')
        + (alreadyStored ? ' (nothing to fetch — the tile cache already held the area)' : '')
        + ' · coverage ' + (coverage == null ? '?' : coverage + '%') + ' · stored ' + (verified == null ? '?' : verified));
      if (speak) {
        toast(capped
          ? t('panel.savedRoutes.cachePartial', 'Partial offline coverage')
          : t('panel.savedRoutes.cacheDone', 'Map cached for offline use'), capped ? 'warn' : 'success');
      }
      return true;
    }

    /** Download the current target's map area for offline use. */
    function download() {
      // Gate: offline support disabled — don't download tiles.
      if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
        toast(t('panel.savedRoutes.offlineDisabled', 'Offline support is disabled. Enable it in Network settings.'), 'warning');
        return;
      }
      var tg = target();
      if (!tg) {
        if (typeof o.onMissingTarget === 'function') {
          try { o.onMissingTarget(); } catch (_) { /* host hook */ }
        }
        return;
      }
      var api = cacheApi();
      if (!api) {
        diag('download: no warm seam — window.mapLeaflet.warmRouteTiles is missing, nothing can be cached');
        toast(t('panel.savedRoutes.cacheUnavailable', 'Offline maps are not available on this device'), 'error');
        return;
      }
      if (busy) return;
      var usedOpts = cacheOpts(api, tg);
      // The warm belongs to the AREA: a control that speaks for an area which
      // is already warming JOINS it (see _warms) instead of starting a second
      // copy of the same work.
      var key = warmKey(tg, usedOpts);
      var running = _warms[key];
      if (running) {
        diag('download: joining the warm already in flight',
          { target: targetLabel(tg), opts: usedOpts });
        joinRunning(key, running, tg, usedOpts);
        beginWarming(running.line);
        return;
      }

      var entry = { subs: [], line: '', settled: false };
      _warms[key] = entry;
      entry.subs.push(subscriber(tg, usedOpts, true));
      beginWarming('');
      diag('download start', { target: targetLabel(tg), opts: usedOpts,
        estimate: estimate ? estimate.short : null, storedBefore: stored() });

      function eachSub(fn) {
        for (var i = 0; i < entry.subs.length; i++) {
          try { fn(entry.subs[i]); } catch (_) { /* one host's failure is not another's */ }
        }
      }
      // The entry is done the moment the seam reports: it must leave the
      // registry BEFORE any subscriber settles, so a re-read that starts
      // another download does not join a warm that is already over.
      function closeEntry() {
        if (entry.settled) return false;
        entry.settled = true;
        try { delete _warms[key]; } catch (_) { _warms[key] = null; }
        return true;
      }

      var verifying = false;
      var warm;
      try {
        warm = api.warmRouteTiles(tg, {
          tileId: usedOpts.tileId, minZoom: usedOpts.minZoom,
          maxZoom: usedOpts.maxZoom, maxTiles: usedOpts.maxTiles,
          onProgress: function (done, total, phase) {
            // The verification pass over a warmed bbox is the long tail of a
            // download — its own label instead of a frozen warm count.
            var line;
            if (phase === 'verifying') {
              verifying = true;
              line = t('panel.savedRoutes.verifying', 'Verifying…');
            } else {
              line = progressLine(done, total);
            }
            entry.line = line;
            updateProgressCard(line);
            eachSub(function (sub) { sub.progress(line, phase); });
          },
          onComplete: function (loaded, failed, result) {
            if (!closeEntry()) return;
            eachSub(function (sub) { sub.finish(loaded, failed, result); });
          },
          onError: function () {
            if (!closeEntry()) return;
            eachSub(function (sub) { sub.failed(); });
          }
        });
      } catch (_) {
        if (closeEntry()) eachSub(function (sub) { sub.failed(); });
        return;
      }
      if (warm && typeof warm.catch === 'function') {
        warm.catch(function () {
          if (closeEntry()) eachSub(function (sub) { sub.failed(); });
        });
      }
    }

    /** "50% · 5/10" — the ONE progress line. Both the card and the control
     *  print this string, so the number the user watches cannot differ
     *  between the two (user request: a percentage, not just a tile count). */
    function progressLine(done, total) {
      var pct = (typeof total === 'number' && total > 0) ? Math.round((done / total) * 100) : 0;
      return fill(t('panel.savedRoutes.cachingProgress', '{pct}% · {done}/{total}'),
        { pct: pct, done: done, total: total });
    }

    /** Enter the warming state: this control, plus the persistent card. */
    function beginWarming(line) {
      busy = true;
      retryPending = false;
      retryReason = '';
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      paint('warming', line || '');
      // The card is opened by every CLICK (including one that joined a warm:
      // the user just asked for this area), but never by a progress tick —
      // updateProgressCard() leaves a dismissed card dismissed.
      showProgressCard(t('panel.savedRoutes.cachingTitle', 'Downloading map'),
        line || (estimate ? estimate.short : ''));
      ownsCard = true;
    }

    /** Subscribe this control to a warm already in flight for its area.
     *  Idempotent: refresh() runs on every host render, and a second
     *  subscription would mean a second settle for one job. Returns true when
     *  the subscription is NEW, so the caller paints the warmed state. */
    function joinRunning(key, running, tg, usedOpts) {
      if (adoptedKey === key) return false;
      adoptedKey = key;
      running.subs.push(subscriber(tg, usedOpts, false));
      return true;
    }

    /** This controller's subscription to a warm. Each paints its own control
     *  and settles with the shared verdict; only the subscription created by
     *  the initiating click announces the outcome (`announce`). */
    function subscriber(tg, usedOpts, announce) {
      return {
        progress: function (line) { if (busy) paint('warming', line); },
        finish: function (loaded, failed, result) {
          var ok = report(loaded, failed, result, announce);
          if (!ok) retryPending = true;
          settle({ kind: 'download', ok: ok, result: result, opts: usedOpts });
        },
        failed: function () { failedHard(usedOpts, announce); }
      };
    }

    // One failure path for the three ways a warm can die without a report
    // (a thrown call, a rejected promise, an onError) — same copy, same
    // remembered reason.
    function failedHard(usedOpts, announce) {
      diag('download failed hard — the seam threw, its promise rejected, or it called onError');
      retryReason = t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection');
      if (announce !== false) toast(retryReason, 'error');
      retryPending = true;
      settle({ kind: 'download', ok: false, result: null, opts: usedOpts });
    }

    /** Delete the current target's cached map area. */
    function deleteCached() {
      var tg = target();
      if (!tg) {
        if (typeof o.onMissingTarget === 'function') {
          try { o.onMissingTarget(); } catch (_) { /* host hook */ }
        }
        return;
      }
      var api = cacheApi();
      if (!api || typeof api.clearRouteCache !== 'function') {
        toast(t('panel.savedRoutes.cacheUnavailable', 'Offline maps are not available on this device'), 'error');
        return;
      }
      var usedOpts = cacheOpts(api, tg);
      var doDelete = function () {
        busy = true;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        paint('deleting');
        diag('delete start', { target: targetLabel(tg), opts: usedOpts });
        Promise.resolve(api.clearRouteCache(tg, usedOpts)).then(function (res) {
          var ok = !!(res && res.deleted > 0);
          diag('delete done', { deleted: res && res.deleted, total: res && res.total,
            cacheUnavailable: !!(res && res.cacheUnavailable) });
          toast(ok
            ? t('panel.savedRoutes.cacheDeleted', 'Cached map deleted')
            : t('panel.savedRoutes.cacheDeleteFailed', 'Nothing cached to delete'), ok ? 'success' : 'warn');
          settle({ kind: 'delete', ok: ok, result: res, opts: usedOpts });
        }, function () {
          toast(t('panel.savedRoutes.cacheDeleteFailed', 'Nothing cached to delete'), 'warn');
          settle({ kind: 'delete', ok: false, result: null, opts: usedOpts });
        });
      };
      // Destructive and offline-irreversible → the shared confirmation dialog
      // (never a native confirm), same as the panels.
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: t('panel.savedRoutes.deleteCacheTitle', 'Delete cached map'),
          message: t('panel.savedRoutes.deleteCacheMsg',
            'Remove this route\u2019s offline map? You will need an internet connection to download it again.'),
          confirmLabel: t('panel.savedRoutes.deleteCache', 'Delete cache'),
          cancelLabel: t('panel.savedRoutes.cancel', 'Cancel'),
          iconHtml: '🗑️', type: 'danger',
          onConfirm: doDelete
        });
      } else { doDelete(); }
    }

    function toggle() {
      if (busy) return;
      if (stored()) deleteCached();
      else download();
    }

    if (o.bind !== false) {
      button.addEventListener('click', function (ev) {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        toggle();
      });
    }

    return {
      refresh: refresh,
      toggle: toggle,
      download: download,
      deleteCached: deleteCached,
      state: function () { return state; }
    };
  }

  /**
   * Same controller, but bound to whatever element `getButton()` returns right
   * now — for hosts that re-render their markup (panels rebuild innerHTML, so
   * the control is a NEW element each render). A changed element gets a fresh
   * controller; a caller keeps the same handle. `label`/`progress` selectors
   * are re-resolved inside the new control.
   *
   * Returns the same { refresh, toggle, download, deleteCached, state } shape.
   */
  function attach(opts) {
    var o = opts || {};
    if (typeof o.getButton !== 'function') return create(o);
    var boundEl = null;
    var ctl = null;
    function ensure() {
      var el = null;
      try { el = o.getButton(); } catch (_) { el = null; }
      if (el !== boundEl) {
        boundEl = el;
        ctl = el ? create(Object.assign({}, o, { button: el, getButton: null })) : null;
      }
      return ctl;
    }
    return {
      refresh: function (force) { var c = ensure(); return c ? c.refresh(force) : false; },
      toggle: function () { var c = ensure(); if (c) c.toggle(); },
      download: function () { var c = ensure(); if (c) c.download(); },
      deleteCached: function () { var c = ensure(); if (c) c.deleteCached(); },
      state: function () { return ctl ? ctl.state() : 'missing'; }
    };
  }

  /** Clear a badge back to its empty state (unknown/undownloaded/missing area). */
  function resetBadge(badge, baseClass) {
    badge.hidden = true;
    badge.textContent = '';
    badge.className = baseClass;
  }

  /** Paint one badge from a real cache state. The icons are the app's single
   *  "offline copy" vocabulary; the copy comes from the host's dictionary. */
  function paintBadge(badge, state, baseClass, t, availableKey, partialKey) {
    if (state === 'cached') {
      badge.hidden = false;
      badge.textContent = '\uD83D\uDCBE';
      badge.className = baseClass + ' cached';
      badge.title = t(availableKey, 'Available offline');
    } else if (state === 'partial') {
      badge.hidden = false;
      badge.textContent = '\u26A0\uFE0F';
      badge.className = baseClass + ' partial';
      badge.title = t(partialKey, 'Partial offline coverage');
    } else {
      resetBadge(badge, baseClass);
    }
  }

  /**
   * The ONE route-coverage reader: read the REAL tile cache for the routes a
   * host is rendering and paint that host's badges (💾 cached / ⚠️ partial /
   * hidden missing). Every badge surface (Saved Routes rows, the trip
   * designer's route picker) goes through this, so the app has a single read
   * path and a single definition of what "cached" means — the cache itself,
   * never persisted metadata (§0.5).
   *
   * opts:
   *   root        (required) element to scan for badges.
   *   selector / attr   the badge selector + the id attribute it carries
   *              (default '[data-cache-route]' / 'data-cache-route').
   *   resolveRoute (required) (id) => route|null — the host's own record lookup.
   *   optsFor     (route) => { tileId, minZoom, maxZoom } — the window the route
   *              was actually warmed with (a saved route records its basemap +
   *              zoom range; a non-OSM or custom-range warm is undetectable
   *              without it).
   *   hasDownloadMarker (route) => boolean — the SW tile cache is shared with
   *              ordinary browsing, so only a route the user REALLY downloaded
   *              may claim an offline copy. An untrusted badge is hidden
   *              WITHOUT a read (the answer could never be shown).
   *   baseClass   the host's badge class (the cached/partial modifier is added).
   *   keys        { available, partial } i18n keys for the badge titles.
   *   t           (key, fallback) => string.
   *
   * Badges for the same route + window share ONE read, however many render it.
   * Resolves with the number of badges painted (0 when there is nothing to do —
   * no badge, no seam, or every badge untrusted), and never rejects.
   */
  function hydrateBadges(opts) {
    var o = opts || {};
    var root = o.root;
    var api = coverageApi();
    if (!root || !api || typeof root.querySelectorAll !== 'function') return Promise.resolve(0);
    // Gate: offline support disabled — hide all cache badges.
    if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
      var badgesToHide = root.querySelectorAll(o.selector || '[data-cache-route]');
      for (var h = 0; h < badgesToHide.length; h++) { badgesToHide[h].hidden = true; }
      return Promise.resolve(0);
    }
    var selector = o.selector || '[data-cache-route]';
    var attr = o.attr || 'data-cache-route';
    var baseClass = o.baseClass || 'cache-badge';
    var t = typeof o.t === 'function' ? o.t : defaultT;
    var keys = o.keys || {};
    var availableKey = keys.available || 'panel.savedRoutes.cacheAvailable';
    var partialKey = keys.partial || 'panel.savedRoutes.cachePartial';
    var defaults = {
      minZoom: num(o.minZoom, MIN_ZOOM),
      maxZoom: num(o.maxZoom, MAX_ZOOM),
      maxTiles: num(o.maxTiles, MAX_TILES)
    };

    var badges = root.querySelectorAll(selector);
    if (!badges || !badges.length) return Promise.resolve(0);

    var groups = {};
    var order = [];
    for (var i = 0; i < badges.length; i++) {
      var badge = badges[i];
      var id = badge.getAttribute(attr);
      var route = null;
      try {
        route = (typeof o.resolveRoute === 'function') ? o.resolveRoute(id) : null;
      } catch (_) { route = null; }
      var trusted = !!route;
      if (trusted && typeof o.hasDownloadMarker === 'function') {
        try { trusted = !!o.hasDownloadMarker(route); } catch (_) { trusted = false; }
      }
      if (!trusted) { resetBadge(badge, baseClass); continue; }
      var src = null;
      if (typeof o.optsFor === 'function') {
        try { src = o.optsFor(route, api) || null; } catch (_) { src = null; }
      }
      var copts = resolveCacheOpts(src, api, defaults);
      // One route + one window = one cache read, shared by every badge that
      // renders it (the same route appears in more than one list).
      var key = String(id) + '|' + copts.tileId + '|' + copts.minZoom + '|' + copts.maxZoom;
      if (!groups[key]) {
        groups[key] = { route: route, copts: copts, badges: [] };
        order.push(key);
      }
      groups[key].badges.push(badge);
    }
    if (!order.length) return Promise.resolve(0);

    return Promise.all(order.map(function (key) {
      var g = groups[key];
      return Promise.resolve(api.isRouteCached(g.route, g.copts)).then(function (raw) {
        var state = normState(raw);
        for (var b = 0; b < g.badges.length; b++) {
          paintBadge(g.badges[b], state, baseClass, t, availableKey, partialKey);
        }
        return g.badges.length;
      }, function () {
        // A failed read is not evidence of an offline copy — hide the badge.
        for (var b = 0; b < g.badges.length; b++) resetBadge(g.badges[b], baseClass);
        return 0;
      });
    })).then(function (counts) {
      var painted = 0;
      for (var c = 0; c < counts.length; c++) painted += counts[c];
      return painted;
    });
  }

  // AVG_TILE_BYTES is published because it is the app's ONE pricing constant:
  // the readiness card prices a trip area with the same number this module
  // paints on the download CTA (js/offline-readiness.mjs → avgTileBytes()).
  window.OfflineMapAction = { create: create, attach: attach, hydrateBadges: hydrateBadges, AVG_TILE_BYTES: AVG_TILE_BYTES };
})();

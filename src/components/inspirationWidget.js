/**
 * inspirationWidget.js — P7.6 PR-N — Inspiration component JS extraction.
 * =========================================================================
 *
 * Extracted from src/components/Inspiration.html (lines 385–1435).
 * The full IIFE (mission-idea generator, mood bar, category popover,
 * long-press handlers, client-side caching, celestial/moon/photo/rural/
 * frontier/activity strategy pools) is now a standalone window-attached
 * module. The source Inspiration.html keeps only the CSS styles.
 *
 * Include order (in FloatingInspiration.html):
 *   <?!= include('src/components/inspirationWidget.js'); ?>
 *   <?!= include('src/components/Inspiration'); ?>
 *
 * Conventions (mirrors P7.1 gearValidator.js + P7.5 mapLeaflet.js):
 *   - NO import/export statements (GAS include-pipeline).
 *   - window-attached global functions.
 *   - Single IIFE, self-contained.
 *
 * Cross-reference: ARCHITECTURE.md §11.1 P7.6 PR-N row.
 */
/**
 * src/legacy/Component_Inspiration: Isolated logic for mission ideas and travel estimates.
 */
(function() {
  // Phase 6a §2.3 extension — read inspiration imagery from the canonical
  // unsplash-assets.json5 SOT inlined as window.UNSPLASH_ASSETS by the
  // build pipeline (inlineUnsplashAssetsConfig emits the canonical script
  // tag synchronously in <head> before any consumer-side script runs).
  //
  // LOUD-FAILURE GUARD: if `window.UNSPLASH_ASSETS` is missing, the IIFE
  // would silently degrade — FALLBACK_IMAGES + 5 inner arrays below
  // would resolve to `[]` / `{}`, inspiration cards would render with
  // `Math.random() * 0` → NaN image URLs. Phase 50 PR-N12.1: softened
  // from `throw new Error(...)` to a fail-open that lets the IIFE body
  // continue. Code-reviewer round 2 caught a critical regression in the
  // round-1 fix: `return`-ing early meant the rest of the IIFE never ran,
  // so `globalSetInspirationMood`, `globalGenerateInspiration`,
  // `globalRefreshInspiration`, `globalSendToBasecampSetup`, and
  // `globalBootstrapInspirationMoodBar` were never assigned to `window.*`,
  // and any subsequent click handler or script call would throw
  // `ReferenceError: globalXxx is not defined` — re-firing the defensive
  // stub loop we were trying to avoid. The round-2 fix: assign an empty
  // object to `window.UNSPLASH_ASSETS` and let the IIFE body run to
  // completion. The consumer code below already does
  // `(window.UNSPLASH_ASSETS && window.UNSPLASH_ASSETS.inspiration) || {}`
  // so an empty object propagates as empty sub-arrays, and the global
  // functions are still defined. The card renders "no ideas match"
  // instead of a JS error storm.
  if (!window.UNSPLASH_ASSETS) {
    console.error('[src/legacy/Component_Inspiration] window.UNSPLASH_ASSETS missing — build pipeline did not inline fixtures/unsplash-assets.json5. Re-run `npm run build`. Falling back to empty pools; inspiration card will render with no ideas.');
    window.UNSPLASH_ASSETS = {};
  }
  // _UAL is the spec-sheet read path; the rest of this IIFE consumes
  // its sub-arrays via the same shape as the original inline arrays.
  const _UAL = (window.UNSPLASH_ASSETS && window.UNSPLASH_ASSETS.inspiration) || {};
  const FALLBACK_IMAGES = _UAL.fallbacks || [];

  const ACTIVITY_PROPS = {
    'Walk 🚶': { label: "Walk", icon: "🚶", distRange: [3, 15], speed: 5 },
    'Hiking 🏔️': { label: "Hike", icon: "🏔️", distRange: [10, 45], speed: 4 },
    'Cycling 🚴': { label: "Cycle", icon: "🚴", distRange: [30, 150], speed: 20 },
    'Running 🏃': { label: "Run", icon: "🏃", distRange: [5, 30], speed: 8 }
  };

  // ── Place → label helpers (user request 2026-09) ────────────────────────
  // A "place" that is really the USER'S OWN BASE LOCATION must never read as
  // a bare coordinate in the card copy ("near 38.9838, -3.9305"). Sources:
  //   • a place whose name IS raw coordinates (e.g. "38.9838, -3.9305")
  //   • the "Current Base"/"Base" placeholder for an un-named basecamp
  //   • a place whose lat/lon sit within ~0.5km of the stored home coords
  // Those render as "your location" (mid-sentence); a real destination keeps
  // its short name (the city-ish text before the first comma).
  function _inspirationIsCoordName(n) {
    return /^\s*-?\d+\.?\d*\s*,\s*-?\d+\.?\d*\s*$/.test(String(n == null ? '' : n).trim());
  }
  function _inspirationIsUserBase(place, userLat, userLon) {
    if (!place) return false;
    const n = String(place.name == null ? '' : place.name).trim();
    if (_inspirationIsCoordName(n)) return true;
    if (n === 'Current Base' || n === 'Base') return true;
    if (place.lat != null && place.lon != null && userLat != null && userLon != null) {
      const pLat = Number(place.lat);
      const pLon = Number(place.lon);
      if (isFinite(pLat) && isFinite(pLon)) {
        // ~0.5 km tolerance at typical latitudes — the basecamp itself.
        if (Math.abs(pLat - Number(userLat)) < 0.005 && Math.abs(pLon - Number(userLon)) < 0.005) return true;
      }
    }
    return false;
  }
  function _inspirationPlaceLabel(place, userLat, userLon) {
    if (!place) return '';
    const n = String(place.name == null ? '' : place.name);
    if (_inspirationIsUserBase(place, userLat, userLon)) return 'your location';
    const short = n.split(',')[0].trim();
    return short || n;
  }

  /**
   * Mood bar bootstrap — wires the 4 emoji buttons above the inspiration card.
   * Stores the choice in localStorage.insp_mood_pref and re-runs inspiration on click.
   */
  window.globalSetInspirationMood = function(mood, event) {
    if (event) event.stopPropagation();
    if (!mood) return;
    localStorage.setItem('insp_mood_pref', mood);
    const bar = document.getElementById('insp-mood-bar');
    if (bar) {
      bar.querySelectorAll('.mood-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mood === mood);
      });
    }
    if (typeof window.globalRefreshInspiration === 'function') window.globalRefreshInspiration();
  };

  window.globalBootstrapInspirationMoodBar = function() {
    const bar = document.getElementById('insp-mood-bar');
    if (!bar) return;
    const current = localStorage.getItem('insp_mood_pref') || '🔭';
    bar.querySelectorAll('.mood-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mood === current);
      btn.onclick = (e) => window.globalSetInspirationMood(btn.dataset.mood, e);
    });
  };

  /**
   * Phase 39 PR-N: client-side inspiration card renderer.
   *
   * Replaces the old `window.API.rpc('globalRenderInspirationCard', choice)`
   * round-trip, which was hitting the Phase 32 no-op server stub
   * (`server/server.js:1753`) that returns
   *   "Could not generate idea card. (Inspiration Card Server Stub)"
   * for any input. The `choice` object is already fully built
   * client-side by `handleAllData` (badge, icon, text, img, place, activity,
   * time, travelLabel, fromTo), so the only thing the server was doing
   * was template-substituting fields into HTML — a round-trip with zero
   * added information. Rendering client-side eliminates the failure mode
   * entirely and shaves a network hop.
   *
   * The server stub + RPC schema registration are intentionally LEFT IN
   * PLACE so:
   *   • `api.service.tests.js:371-406` schema/allowlist assertions still pass
   *   • future server-side rendering (e.g. server-personalised images) can
   *     replace this client-side renderer without changing the call site
   *   • external callers (e.g. third-party dashboards) that hit the RPC
   *     directly still get a graceful stub response
   *
   * HTML structure matches the existing `.featured-inspiration-card` CSS
   * (badges, text container, CTA button, travel pills) so the card visually
   * matches the original server-rendered design.
   */

  // ─── Phase 41 PR-N: permission checks for the demo badge ───────────────
  // Run at render time so the badge always tracks the latest state.
  function _inspirationCheckHasNasaKey() {
    if (window.PluginKeyAvailability && typeof window.PluginKeyAvailability.computeStatus === 'function') {
      // The astro plugin's catalog id varies; probe likely candidates so
      // the demo badge disappears the moment any one reports demo:false.
      const candidates = ['astronomy', 'celestial', 'nasa', 'astro'];
      for (let i = 0; i < candidates.length; i++) {
        const s = window.PluginKeyAvailability.computeStatus(candidates[i]);
        if (s && typeof s === 'object' && s.demo === false) return true;
      }
      return false;
    }
    const cached = window.__apiKeyStatus || {};
    return !!((cached.nasa && cached.nasa.configured) || (cached.astronomy && cached.astronomy.configured));
  }

  function _inspirationCheckHasGeoCoords() {
    try {
      if (typeof window !== 'undefined' && window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
        const flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && typeof flat.lat === 'number') {
          const lon = (typeof flat.lon === 'number') ? flat.lon : (typeof flat.lng === 'number' ? flat.lng : null);
          if (typeof lon === 'number' && Math.abs(flat.lat) <= 90 && Math.abs(lon) <= 180) return true;
        }
      }
    } catch (_e) {}
    try {
      const keys = ['user_location_coords', 'td_home_location'];
      for (let i = 0; i < keys.length; i++) {
        const raw = localStorage.getItem(keys[i]);
        if (!raw || raw === 'null') continue;
        const c = JSON.parse(raw);
        if (!c || typeof c !== 'object') continue;
        const lon = (typeof c.lon === 'number') ? c.lon : (typeof c.lng === 'number' ? c.lng : null);
        if (typeof c.lat === 'number' && typeof lon === 'number' && Math.abs(c.lat) <= 90 && Math.abs(lon) <= 180) return true;
      }
    } catch (_e) {}
    return false;
  }

  // ─── Phase 42 PR-N: long-press category picker on the refresh button ──
  // Phase 41 wired the refresh button. Phase 42 makes it gesture-aware:
  // 600ms hold = open a category picker that constrains the next re-roll.
  // Quick click preserves existing behaviour (full-pool re-roll). Right-
  // click and Shift+Enter are keyboard / non-touch-pointer fallbacks.

  // Canonical category table. Single source of truth for both the picker
  // menu AND the generation filter — edits here rewire both at once.
  // Activity names are stored as emoji-tagged keys ('Hiking 🏔️') and as short
  // labels ('Hike'); both are internal identifiers. The visible label goes
  // through the dictionary so a Spanish user never sees the English stem.
  function _inspirationActivityName(actType, opts) {
    const raw = String(actType == null ? '' : actType)
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
      .trim();
    const norm = raw.toLowerCase();
    const alias = { hike: 'hiking', cycle: 'cycling', run: 'running', walk: 'walking' };
    const key = alias[norm] || norm;
    const fallback = { hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking' }[key];
    if (!fallback) return raw;
    const label = _inspT('dashboard.widget.inspiration.activity.' + key, fallback);
    return (opts && opts.lower) ? label.toLowerCase() : label;
  }

  const _InspirationCategories = [
    { key: 'celestial', label: 'Celestial Windows', icon: '🌌',
      badges: ['CELESTIAL WINDOW'],
      isEnabled: function () { return localStorage.getItem('insp_celestial') !== 'false'; } },
    { key: 'moon', label: 'Moon Phases', icon: '🌙',
      badges: ['NEW MOON', 'FULL MOON', 'QUARTER MOON'],
      isEnabled: function () { return localStorage.getItem('insp_moon') !== 'false'; } },
    { key: 'discover', label: 'Discover Places', icon: '🚀',
      badges: ['NEW FRONTIER', 'RURAL AWARENESS'],
      isEnabled: function () { return localStorage.getItem('insp_discovery') !== 'false'; } },
    { key: 'adventure', label: 'Adventure', icon: '🏔️',
      badges: ['MOUNTAIN MISSION', 'LOCAL EXPLORATION'],
      isEnabled: function () { return localStorage.getItem('insp_activities') !== 'false'; } },
    { key: 'photo', label: 'Photography', icon: '📸',
      badges: ['GOLDEN HOUR', 'BLUE HOUR', 'SPRING BLOOMS', 'SUMMER LIGHT', 'AUTUMN COLOURS', 'WINTER CONTRAST'],
      // No dedicated `insp_photo` flag — photo is enabled whenever there's
      // any cached place for the inspiration system to point at.
      isEnabled: function () {
        try {
          const keys = ['insp_cache_favorites', 'insp_cache_nearby'];
          for (let i = 0; i < keys.length; i++) {
            const arr = JSON.parse(localStorage.getItem(keys[i]) || '[]');
            if (Array.isArray(arr) && arr.length > 0) return true;
          }
        } catch (_e) {}
        return false;
      } },
    { key: 'routes', label: 'Routes', icon: '🌍',
      badges: ['SAVED ROUTE'],
      isEnabled: function () { return localStorage.getItem('insp_savedRoutes') !== 'false'; } },
    // Phase 155b PR-N — 'wisdom' category removed from the picker.
    // Tips now live in the dedicated FloatingMissionTips widget, so
    // filtering inspiration by 'wisdom' would yield zero results
    // (the TIP selectionPool entry was removed). The `insp_tips`
    // localStorage setting is still respected by the new widget.
  ];

  function _inspirationCategoryByKey(key) {
    return _InspirationCategories.find(function (c) { return c.key === key; }) || null;
  }

  function _inspirationGetEnabledCategories() {
    return _InspirationCategories.filter(function (c) {
      try { return c.isEnabled(); } catch (_e) { return false; }
    });
  }

  // Read-only seam for surfaces that want to offer the SAME ideas this engine
  // generates (the Trip Designer's suggested row). Returns badge names + icons,
  // never images or place data; the caller owns whatever it prefills.
  window.globalGetInspirationCategories = function globalGetInspirationCategories() {
    return _InspirationCategories.map(function (c) {
      var enabled = false;
      try { enabled = !!c.isEnabled(); } catch (_e) { enabled = false; }
      return {
        key: c.key,
        label: c.label,
        icon: c.icon,
        badges: (c.badges || []).slice(),
        enabled: enabled
      };
    });
  };

  // Lazily creates a singleton body-appended popover. The element is
  // reused across opens so we don't leak DOM nodes across re-renders.
  function _inspirationEnsurePopoverEl() {
    let el = document.getElementById('insp-cat-popover');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'insp-cat-popover';
    el.className = 'insp-cat-popover';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', 'Inspiration category picker');
    el.style.display = 'none';
    document.body.appendChild(el);
    return el;
  }

  function _inspirationShowCategoryPopover(anchorBtn) {
    const enabledCats = _inspirationGetEnabledCategories();
    if (enabledCats.length < 2) {
      // Degenerate case: <2 categories enabled → pick is meaningless.
      // Emit a discrete toast so the user knows the gesture registered
      // but the menu state is too narrow.
      if (window.globalShowToast) window.globalShowToast((window.globalT&&window.globalT('toast.inspiration.oneTypeEnabled','Long-press is enabled but only 1 idea type is on — try Preferences → Inspiration'))||'Long-press is enabled but only 1 idea type is on — try Preferences → Inspiration', 'info');
      return;
    }
    const pop = _inspirationEnsurePopoverEl();
    pop.innerHTML =
      '<div class="insp-cat-popover-title">Roll a specific idea</div>' +
      enabledCats.map(function (c) {
        return '<button type="button" role="menuitem" class="insp-cat-popover-item" data-cat="' + c.key + '">' +
               '<span class="insp-cat-popover-item-icon">' + c.icon + '</span>' +
               '<span class="insp-cat-popover-item-label">' + c.label + '</span>' +
               '</button>';
      }).join('') +
      '<div class="insp-cat-popover-sep"></div>' +
      '<button type="button" role="menuitem" class="insp-cat-popover-item" data-cat="random">' +
      '<span class="insp-cat-popover-item-icon" aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="4"></rect><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none"></circle><circle cx="16" cy="8" r="1" fill="currentColor" stroke="none"></circle><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"></circle><circle cx="8" cy="16" r="1" fill="currentColor" stroke="none"></circle><circle cx="16" cy="16" r="1" fill="currentColor" stroke="none"></circle></svg>' + '</span>' +
      '<span class="insp-cat-popover-item-label">Any idea type</span>' +
      '</button>';
    // Position above the anchor button (10px gap, centred horizontally
    // with viewport-left clamping so we don't overflow on small screens).
    // Phase 42 PR-N (patch v2): pull the element out of display:none FIRST
    // so offsetWidth/offsetHeight resolve to real pixel values (the v1
    // sequence returned 0×0 because measurements ran while the popover was
    // still hidden, then never recomputed before show). visibility:hidden
    // keeps the box painted off-screen so no flash is visible.
    pop.style.display = 'flex';
    pop.style.visibility = 'hidden';
    const popWidth = pop.offsetWidth || 220;
    const popHeight = pop.offsetHeight;
    const rect = anchorBtn.getBoundingClientRect();
    const viewportW = document.documentElement.clientWidth || window.innerWidth;
    // Horizontal: centre on the button, but clamp inside [8, viewportW - popWidth - 8].
    const leftPx = Math.max(8, Math.min(viewportW - popWidth - 8, Math.round(rect.left + rect.width / 2 - popWidth / 2)));
    const topPx = Math.max(8, Math.round(window.scrollY + rect.top - popHeight - 10));
    pop.style.visibility = 'visible';
    pop.style.left = leftPx + 'px';
    pop.style.top = topPx + 'px';
    // Wire item click handlers (rebound per open since innerHTML is regenerated).
    // Phase 42 PR-N (patch v2): NodeList supports forEach directly now
    // (drops the legacy `Array.prototype.forEach.call` boilerplate).
    pop.querySelectorAll('.insp-cat-popover-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const catKey = btn.getAttribute('data-cat');
        _inspirationCloseCategoryPopover();
        // Mirror the inline-onclick aria-busy toggle so long-press picks
        // ALSO show the visual disabled state (the inline onclick path
        // sets aria-busy on the button that fires the click; programmatic
        // globalRefreshInspiration bypasses that wiring entirely).
        const _refreshBtn = document.querySelector('.insp-refresh-btn');
        if (_refreshBtn) {
          _refreshBtn.setAttribute('aria-busy', 'true');
          setTimeout(function () { _refreshBtn.removeAttribute('aria-busy'); }, 2500);
        }
        if (window.globalRefreshInspiration) {
          window.globalRefreshInspiration(null, catKey === 'random' ? null : catKey);
        }
      });
    });
    // Trap focus to first menu item for keyboard users.
    setTimeout(function () {
      const first = pop.querySelector('.insp-cat-popover-item');
      if (first) first.focus();
    }, 0);
  }

  function _inspirationCloseCategoryPopover() {
    const el = document.getElementById('insp-cat-popover');
    if (el) el.style.display = 'none';
  }

  // Bind gesture handlers ONCE on .fw-inspiration (the entire widget),
  // NOT just #inspiration-slot, because the refresh button now lives in
  // the widget header alongside the settings gear. Delegation lets the
  // refresh button render fresh on every inspiration refresh without us
  // needing to re-bind each time.
  function _inspirationInitLongPressHandlers() {
    const slot = document.querySelector('.fw-inspiration');
    if (!slot || slot._inspLpBound) return;
    slot._inspLpBound = true;

    let pressTimer = null;
    let pressOrigin = null;
    const cancelPress = function () {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      pressOrigin = null;
    };

    // pointerdown: primary-only, store origin, start 600ms timer.
    slot.addEventListener('pointerdown', function (e) {
      const btn = e.target && e.target.closest && e.target.closest('.insp-refresh-btn');
      if (!btn) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return; // primary only
      // Phase 42 PR-N (patch v2): drop passive:true on pointerdown so we
      // can preventDefault the browser's long-press overlay (text-selection
      // magnifier on Android, etc.). CSS `touch-action: manipulation` +
      // `-webkit-touch-callout: none` already cover iOS Safari.
      e.preventDefault();
      cancelPress();
      // Phase 42 PR-N (patch v2): live-button refresh in the timer —
      // if the captured `btn` was detached during the 600ms hold (rare
      // re-render race from another action), re-query the live refresh
      // button before opening.
      pressOrigin = { x: e.clientX, y: e.clientY };
      pressTimer = setTimeout(function () {
        pressTimer = null;
        pressOrigin = null;
        let liveBtn = btn;
        if (!liveBtn.isConnected) {
          liveBtn = slot.querySelector('.insp-refresh-btn');
          if (!liveBtn) return;
        }
        _inspirationShowCategoryPopover(liveBtn);
      }, 600);
    }, { passive: false });

    // End / cancel / leave: clean up timer so quick click stays a click.
    slot.addEventListener('pointerup', cancelPress);
    slot.addEventListener('pointercancel', cancelPress);
    slot.addEventListener('pointerleave', cancelPress);

    // Moving >10px = scrolling, not a long-press intent.
    slot.addEventListener('pointermove', function (e) {
      if (!pressOrigin) return;
      const dx = e.clientX - pressOrigin.x;
      const dy = e.clientY - pressOrigin.y;
      if (dx * dx + dy * dy > 100) cancelPress(); // 10px threshold
    }, { passive: true });

    // Right-click (desktop) / two-finger tap (Mac) on the refresh button
    // opens the same popover. preventDefault stops the native context menu.
    slot.addEventListener('contextmenu', function (e) {
      const btn = e.target && e.target.closest && e.target.closest('.insp-refresh-btn');
      if (!btn) return;
      e.preventDefault();
      _inspirationShowCategoryPopover(btn);
    });

    // Keyboard escape hatch: Shift+Enter or Alt+Enter on focused refresh
    // button opens the popover. Plain Enter still triggers a normal re-roll.
    slot.addEventListener('keydown', function (e) {
      const btn = e.target && e.target.closest && e.target.closest('.insp-refresh-btn');
      if (!btn) return;
      if (e.key === 'Enter' && (e.shiftKey || e.altKey)) {
        e.preventDefault();
        _inspirationShowCategoryPopover(btn);
      }
    });

    // Click outside the popover dismisses it.
    document.addEventListener('mousedown', function (e) {
      const el = document.getElementById('insp-cat-popover');
      if (!el || el.style.display === 'none') return;
      if (el.contains(e.target)) return;
      _inspirationCloseCategoryPopover();
    }, true);

    // Escape key dismisses an open popover.
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') _inspirationCloseCategoryPopover();
    });
  }

  // Init at boot OR after DOM ready, whichever fires first.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _inspirationInitLongPressHandlers);
  } else {
    _inspirationInitLongPressHandlers();
  }

  // Optional inspiration data is capability-driven. Keep this listener on the
  // canonical app bus so enabling/disabling a dependency in Preferences
  // refreshes the plan immediately without making the cache layer poll.
  function _inspirationInvalidatePluginCaches(pluginIds) {
    const ids = Array.isArray(pluginIds) ? pluginIds : [pluginIds];
    const keys = [];
    if (ids.indexOf('locations') !== -1) {
      keys.push(
        'insp_cache_favorites',
        'insp_cache_favorites_timestamp',
        'insp_cache_nearby',
        'insp_cache_nearby_lat',
        'insp_cache_nearby_lon'
      );
    }
    if (ids.indexOf('celestial') !== -1) {
      keys.push('insp_cache_astro_v3', 'insp_cache_astro_v3_timestamp');
    }
    keys.forEach(function (key) {
      try { localStorage.removeItem(key); } catch (_e) { /* best-effort */ }
    });
  }

  let _inspirationPluginRefreshBound = false;
  function _inspirationInitPluginRefreshListener() {
    if (_inspirationPluginRefreshBound) return;
    const bus = window.globalAppEventBus;
    if (!bus || typeof bus.on !== 'function') return;
    _inspirationPluginRefreshBound = true;
    bus.on('plugin:toggled', function (payload) {
      const ids = payload && Array.isArray(payload.pluginIds)
        ? payload.pluginIds
        : [payload && (payload.pluginId || payload.id)];
      const hasRelevantPlugin = ids.some(function (id) {
        return id === 'celestial' || id === 'locations' || id === 'discovery';
      });
      if (!hasRelevantPlugin) return;
      // Enabling a source must fetch fresh data rather than treating data
      // collected under the previous capability set as current. This also
      // prevents stale favourites/nearby data from leaking after a toggle.
      _inspirationInvalidatePluginCaches(ids);
      if (typeof window.globalRefreshInspiration === 'function' &&
          _inspirationIsPluginEnabled('discovery')) {
        window.globalRefreshInspiration();
      }
    });
  }
  _inspirationInitPluginRefreshListener();

  function _inspirationIsPluginEnabled(pluginId) {
    if (typeof window.globalIsPluginEnabled === 'function') {
      try { return !!window.globalIsPluginEnabled(pluginId); } catch (_e) { return false; }
    }
    return localStorage.getItem('plugin_' + pluginId) !== 'false';
  }

  // Canonical client-side favourites read: the server's getInspirationData
  // RPC is a Phase 32 no-op stub ({}) so favourite places must be sourced
  // from the app's own store when the RPC can't provide them. Reads
  // window.appDataStore.getFavourites() first (the canonical repository,
  // MongoDB-backed with a td_favourite_places localStorage fallback), then
  // the raw td_favourite_places key. Returns [] defensively.
  function _inspirationReadClientFavourites() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getFavourites === 'function') {
        const fromStore = window.appDataStore.getFavourites();
        if (Array.isArray(fromStore) && fromStore.length > 0) return fromStore;
      }
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('td_favourite_places');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch (_e) { /* defensive */ }
    return [];
  }

  // Client-side discovery/landmark places (DiscoveryPanel stores browsed
  // destinations in td_discovery_places). Same stub-fallback rationale as
  // _inspirationReadClientFavourites: the getInspirationData RPC returns {}.
  function _inspirationReadClientDiscovery() {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('td_discovery_places');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch (_e) { /* defensive */ }
    return [];
  }

  // Client-side celestial/astro data (CelestialOutlookPanel stores the
  // fetched events array in td_astro_events_v3). The inspiration widget
  // expects { events: [...], moonPhase? }, so wrap the array when the key
  // holds a bare array (the panel's write shape). Returns {} defensively.
  function _inspirationReadClientAstro() {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('td_astro_events_v3');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return { events: parsed };
          if (parsed && typeof parsed === 'object') return parsed;
        }
      }
    } catch (_e) { /* defensive */ }
    return {};
  }

  function _inspirationDataCapabilities(userCoords) {
    // Both favourites and nearby discovery are owned by Location Services.
    // The dependency-aware global check also handles tier and catalog rules.
    const hasCoords = !!(userCoords && Number.isFinite(userCoords.lat) && Number.isFinite(userCoords.lon));
    const locationsEnabled = _inspirationIsPluginEnabled('locations');
    return {
      favorites: locationsEnabled,
      // Nearby discovery cannot produce useful results without coordinates,
      // even when the Location Services plugin itself is enabled.
      nearby: locationsEnabled && hasCoords,
      astro: _inspirationIsPluginEnabled('celestial')
    };
  }

  // The bus is included before this legacy script in the shell, but retry once
  // after DOM ready for partial/embedded surfaces that load it later.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _inspirationInitPluginRefreshListener);
  }

  function _renderInspirationCardHtml(choice) {
    if (!choice) return '';
    // Phase 39 PR-N (closing pass): escape user-facing fields to prevent
    // XSS via the choice pool. `img`, `badge`, `fromTo`, `activity`, `time`
    // are treated as untrusted — they can come from localStorage, the
    // getInspirationData RPC payload, or future server-side rendering, so
    // any of them carrying a `<` or `>` would corrupt the markup, and a
    // single quote in `img` would break out of the CSS url() string.
    // `choice.text` and `travelLabel` are intentionally HTML (highlight
    // spans + travel pill markup) and are NOT escaped — they're produced
    // by the same module that calls this renderer, so they're trusted.
    // The escape function mirrors the one in src/components/ApiKeyWarning.html
    // (same 5-char entity set) for codebase consistency.
    const esc = function(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };
    const safeImg = esc(choice.img || FALLBACK_IMAGES[Math.floor(Math.random() * FALLBACK_IMAGES.length)]);
    const fromTo = esc(choice.fromTo || '');
    const activity = esc(choice.activity || 'Adventure');
    const timeRaw = String(choice.time || '1');
    const time = esc(timeRaw);
    const timeLabel = timeRaw === '1' ? _inspT('dashboard.widget.inspiration.day.one','1 day') : _inspT('dashboard.widget.inspiration.day.many','{n} days',{n:timeRaw});
    const badge = esc(choice.badge || _inspT('dashboard.widget.inspiration.badge.default','💡 INSPIRATION'));
    const travelLabel = choice.travelLabel || '<span class="inspiration-travel-pill">📍 ' + _inspT('dashboard.widget.inspiration.local','Local') + '</span>';
    // Phase 39 PR-N (closing pass): stash the choice on window so the CTA
    // inline-handler can pre-fill the location from choice.place. Inline
    // onclick runs in global scope so it can't close over `choice`; the
    // window stash is the pragmatic bridge. The choice is overwritten on
    // every render so a stale value can't survive a new card generation.
    window.__lastInspirationChoice = choice;
    const _needsNasa = !!choice.requiresNasa;
    const _needsGeo = !!choice.requiresGeo;
    const _hasNasa = _inspirationCheckHasNasaKey();
    const _hasGeo = _inspirationCheckHasGeoCoords();
    const _showDemo = (_needsNasa && !_hasNasa) || (_needsGeo && !_hasGeo);
    const _demoReason = (_needsNasa && !_hasNasa) ? _inspT('dashboard.widget.inspiration.reason.missingNasa','Missing NASA API key')
                       : (_needsGeo && !_hasGeo) ? _inspT('dashboard.widget.inspiration.reason.missingGeo','Missing geolocation')
                       : '';
    // Phase 137 PR-N: CTA button now shows for ALL non-TIP ideas.
    // When the idea has a specific location (lat/lon), the button
    // pre-fills the setup wizard. When it doesn't, the button starts
    // a fresh trip so the user can still act on the inspiration.
    // TIP cards (wisdom) keep their text-only format — no CTA.
    const _isTip = choice.type === 'TIP';
    const _hasLatLon = choice.place && choice.place.lat != null && choice.place.lon != null;
    const _isActionable = !_isTip && _hasLatLon;
    const _canPlan = !_isTip;  // any non-TIP idea can start a trip
    const _settingsBtnHtml = '';  // Phase 137 PR-N: moved to widget header
    // Phase 137 PR-N: refresh button moved to widget header alongside
    // the settings gear. The .insp-refresh-btn in the header is now the
    // single source of truth for refresh (quick-click + long-press).
    // The insp-card-actions div is kept but rendered empty to avoid
    // layout shifts in cards that reference its height.
    const _refreshBtnHtml = '';  // Phase 137 PR-N: moved to widget header
    const _demoBadgeHtml = _showDemo
      ? '<div class="insp-demo-badge" title="' + _demoReason + ' — running with mock data" aria-label="' + _demoReason + '">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 2 20h20L12 3z"></path><path d="M12 9v4"></path><path d="M12 16.5h.01"></path></svg>' + ' Demo · ' + _demoReason + '</div>'
      : '';
    const _ctaHtml = _canPlan
      ? (_isActionable
        ? '<button class="insp-cta-btn" type="button" onclick="window.__startInspirationTrip && window.__startInspirationTrip()">PLAN THIS →</button>'
        : '<button class="insp-cta-btn insp-cta-btn--alt" type="button" onclick="window.__startInspirationTrip && window.__startInspirationTrip()">PLAN A TRIP →</button>')
      : '';

    // Phase 40 PR-N — centered-hero markup. Stacked column:
    //   1. text copy (15px, centered)
    //   2. from-to microcopy (9px uppercase, centered, conditional)
    //   3. centered pill row (wraps cleanly on narrow viewports)
    //   4. prominent CTA pill below (140-80% width, justified-center)
    // The previous row layout anchored copy left + CTA right which
    // read as "everything moved left" on cards with short copy.
    return (
      '<div class="featured-inspiration-card" style="background-image: url(\'' + safeImg + '\');">' +
        '<div class="insp-card-hero-overlay"></div>' +
        '<div class="insp-badge">' + badge + '</div>' +
        '<div class="insp-card-body">' +
          '<p class="insp-card-text">' + (choice.text || '') + '</p>' +
          (fromTo ? '<div class="insp-card-fromto">' + fromTo + '</div>' : '') +
          '<div class="insp-card-pills">' +
            travelLabel +
            '<span class="inspiration-travel-pill">⏱️ ' + timeLabel + '</span>' +
            '<span class="inspiration-travel-pill">🏃 ' + activity + '</span>' +
          '</div>' +
          _ctaHtml +
          _demoBadgeHtml +
          '<div class="insp-card-actions" style="min-height: 28px;"></div>' +
        '</div>' +
      '</div>'
    );
  }

  /**
   * Phase 39 PR-N (closing pass): CTA handler that pre-fills the location
   * input from the inspiration card's `choice.place` before opening the
   * trip-setup wizard. The previous `globalStartFreshTrip()` routing left
   * the user staring at an empty location field they had to re-type — the
   * whole point of the inspiration card is to seed a specific trip, so
   * dropping the location context is a real UX regression. Stashes the
   * pre-fill on `window.__inspirationPrefillLocation` so the setup
   * wizard (or any other consumer) can read it on init; also directly sets
   * the `#loc-in` input value + dataset so the next render reflects it
   * even if the wizard reads the DOM eagerly.
   */
  window.__startInspirationTrip = function() {
    const choice = window.__lastInspirationChoice;
    if (!choice || !choice.place) {
      if (typeof window.globalStartFreshTrip === 'function') window.globalStartFreshTrip();
      return;
    }
    const place = choice.place;
    // Stash on window so the setup wizard can pick it up on mount — this
    // is the durable bridge; the direct DOM write below covers the
    // same-tab read-before-render race.
    window.__inspirationPrefillLocation = {
      name: place.name || '',
      lat: place.lat,
      lon: place.lon
    };
    // Direct DOM write: pre-fill #loc-in if it's already in the DOM
    // (step 1 already mounted). If it's not yet mounted, the wizard
    // setup code should read `window.__inspirationPrefillLocation` on
    // its first render — the IIFE here can't import that module, so
    // we rely on the window bridge for the not-yet-mounted case.
    const locIn = document.getElementById('loc-in');
    if (locIn) {
      locIn.value = place.name || '';
      if (place.lat !== undefined && place.lat !== null) locIn.dataset.lat = String(place.lat);
      if (place.lon !== undefined && place.lon !== null) locIn.dataset.lon = String(place.lon);
      locIn.dataset.validated = 'true';
      locIn.dataset.resolvedName = place.name || '';
      if (typeof locIn.syncComponentUI === 'function') locIn.syncComponentUI();
    }
    if (typeof window.globalStartFreshTrip === 'function') window.globalStartFreshTrip();
  };

  // The 🚀 INSPIRATION SETTINGS stand-alone modal that used to live here
  // has been merged into the Preferences dialog (see src/components/PreferencesPanel.html
  // PREFERENCES_NAV[id=inspiration] + renderInspirationPanel). The settings
  // read/write the same localStorage.insp_<key> namespace the dashboard's
  // picker / generate functions already consult, so no bridge code is needed.
  // The gear icon in src/legacy/Component_Inspiration.js now opens Preferences and lands
  // on sec-inspiration instead of mounting this dialog.

  
  function _inspT(key, fallback, vars) {
    var out = fallback || key;
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) out = v;
      }
    } catch (_) {}
    if (vars && out && typeof out === 'string') {
      for (var k in vars) { if (Object.prototype.hasOwnProperty.call(vars,k)) out = out.split('{' + k + '}').join(String(vars[k])); }
    }
    return out;
  }

  window.globalGenerateInspiration = function(hasLastAdventure, force = false, forceCategory = null, onChoice) {
    // Phase 42 PR-N — forward forceCategory through the helper that
    // consults the cache. Mirrors `_inspirationCategoryByKey` filtering in
    // the picker. Existing callers (1-3 args) see forceCategory === null
    // and continue with full-pool re-rolls as before.
    // onChoice (4th arg, P-): optional callback `(choice) => void` fired
    // with the selected inspiration choice once resolved. Used by the
    // dashboard Inspiration widget which renders into its own hero slot
    // (#insp-hero-root) rather than the legacy #inspiration-slot, so it
    // needs the choice object to adapt — not the injected HTML.

    const inspSlot = document.getElementById('inspiration-slot');
    // onChoice callers (e.g. dashboard) don't need the legacy slot to exist.
    if (!inspSlot && typeof onChoice !== 'function') return;
    const _emitChoice = function (c, reason) {
      try { if (typeof onChoice === 'function') onChoice(c, reason || null); } catch (_e) {}
    };

    // Re-bind mood bar so persistence + active-class underline the user's current vibe every render.
    if (typeof window.globalBootstrapInspirationMoodBar === 'function') window.globalBootstrapInspirationMoodBar();

    var userLocName = (localStorage.getItem('user_location_name') || "Current Base").replace("[object Object]", "Base");
    var userCoords = null;
    try {
      // Prefer canonical store resolution (handles legacy td_home_location and lon/lng normalization).
      if (typeof window !== 'undefined' && window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
        var _homeFlat = window.globalLocationStore.getHomeLocationFlat();
        if (_homeFlat && typeof _homeFlat.lat === 'number' && (typeof _homeFlat.lon === 'number' || typeof _homeFlat.lng === 'number')) {
          userCoords = { lat: _homeFlat.lat, lon: (typeof _homeFlat.lon === 'number' ? _homeFlat.lon : _homeFlat.lng) };
          if (_homeFlat.name && _homeFlat.name !== 'null') userLocName = String(_homeFlat.name).replace("[object Object]", "Base") || userLocName;
        }
      }
    } catch (_) { /* fall through to direct storage */ }
    if (!userCoords) {
      try {
        var _rawCoords = JSON.parse(localStorage.getItem('user_location_coords') || 'null');
        if (_rawCoords && typeof _rawCoords.lat === 'number') {
          var _lon = (typeof _rawCoords.lon === 'number') ? _rawCoords.lon : (typeof _rawCoords.lng === 'number' ? _rawCoords.lng : null);
          if (typeof _lon === 'number') userCoords = { lat: _rawCoords.lat, lon: _lon };
        }
      } catch (_) { userCoords = null; }
    }
    if (!userCoords) {
      try {
        var _legacyRaw = localStorage.getItem('td_home_location');
        if (_legacyRaw) {
          var _legacy = JSON.parse(_legacyRaw);
          if (_legacy && typeof _legacy.lat === 'number') {
            var _llon = (typeof _legacy.lon === 'number') ? _legacy.lon : (typeof _legacy.lng === 'number' ? _legacy.lng : null);
            if (typeof _llon === 'number') {
              userCoords = { lat: _legacy.lat, lon: _llon };
              if (!userLocName || userLocName === 'Current Base') userLocName = String(_legacy.city || _legacy.name || userLocName || 'Current Base').replace("[object Object]", "Base");
            }
          }
        }
      } catch (_) {}
    }
      const currentMood = localStorage.getItem('insp_mood_pref') || '🔭'; // Default to Discovery

      // Read activity visibility from plugin settings
      const visWalk = localStorage.getItem('activity_Walk') !== 'false';
      const visHike = localStorage.getItem('activity_Hike') !== 'false';
      const visCycle = localStorage.getItem('activity_Cycle') !== 'false';
      const visRun = localStorage.getItem('activity_Run') !== 'false';
      const visibleActivities = Object.keys(ACTIVITY_PROPS).filter(key => {
        // Map ACTIVITY_PROPS keys to localStorage keys
        if (key === 'Walk 🚶') return visWalk;
        if (key === 'Hiking 🏔️') return visHike;
        if (key === 'Cycling 🚴') return visCycle;
        if (key === 'Running 🏃') return visRun;
        return true;
      });
      // Fallback: if somehow none are visible, enable all
      const enabledActivities = visibleActivities.length > 0 ? visibleActivities : Object.keys(ACTIVITY_PROPS);

    const dataCapabilities = _inspirationDataCapabilities(userCoords);
    const inspSettings = {
      // User category preferences cannot re-enable a disabled dependency.
      celestial: localStorage.getItem('insp_celestial') !== 'false' && dataCapabilities.astro,
      moon: localStorage.getItem('insp_moon') !== 'false',
      activities: localStorage.getItem('insp_activities') !== 'false',
      favorites: localStorage.getItem('insp_favorites') !== 'false' && dataCapabilities.favorites,
      discovery: localStorage.getItem('insp_discovery') !== 'false' && dataCapabilities.nearby,
      savedRoutes: localStorage.getItem('insp_savedRoutes') !== 'false' && _inspirationIsPluginEnabled('map')
      // Phase 155b PR-N — 'tips' removed from inspSettings. Mission tips
      // now live in the dedicated FloatingMissionTips widget which checks
      // localStorage.insp_tips directly. The inspSettings.tips field was
      // only consumed by the removed Strategy E block.
    };

    const handleAllData = (saved, discoveryPlaces = [], astroData = {}, isCached = false) => {
      globalThis._Logger?.info(`> [INSPIRATION] handleAllData called. Data source: ${isCached ? 'Client Cache' : 'Server'}`);
      // Merge unique places, prioritizing 'saved' status but tracking 'discovery' origin
      const uniqueSaved = inspSettings.favorites ? (saved || []).filter(p => !!p.name) : [];
      const uniqueDisc = inspSettings.discovery ? (discoveryPlaces || []).filter(p => !!p.name) : [];

      const allPlacesMap = new Map();
      uniqueDisc.forEach(p => allPlacesMap.set(p.name.toLowerCase().trim(), { ...p, isDiscovery: true }));
      uniqueSaved.forEach(p => allPlacesMap.set(p.name.toLowerCase().trim(), { ...p, isDiscovery: false }));

      const places = Array.from(allPlacesMap.values());

      const astroEvents = astroData.events || [];
      const moonPhase = astroData.moonPhase !== undefined ? astroData.moonPhase : 0.5;

      // --- Empty-state CTA: prompt the user to set a real basecamp ---
      // Show the "Set your basecamp" card when no location is cached AND there
      // are no favourites/discovery places/imminent celestial events. Tools that
      // don't need a basecamp (moon/activities) still flow through to the
      // standard paths below when the user actually has one.
      const userLocNameRaw = localStorage.getItem('user_location_name');
      const resolvedLocName = (userLocNameRaw && userLocNameRaw !== 'null')
        ? userLocNameRaw
        : (userLocName || '');
      const hasCoords = !!(userCoords && Number.isFinite(userCoords.lat) && Number.isFinite(userCoords.lon));
      const hasRealBasecamp = hasCoords || (!!resolvedLocName && resolvedLocName !== 'null' && resolvedLocName !== 'Current Base');

      // Don't early-return if moon phase / activities / saved routes are
      // enabled — they can work with just the user's base location (or the
      // saved route's own waypoint coords) and don't depend on places.
      // Exempting savedRoutes fixes a saved-routes-only config that
      // otherwise hit this guard, returned without emitting a choice, and
      // made the widget time out to "Could not load inspiration right now."
      const moonCanGenerate = inspSettings.moon && (moonPhase <= 0.08 || moonPhase >= 0.92 || (moonPhase >= 0.45 && moonPhase <= 0.55) || (moonPhase >= 0.22 && moonPhase <= 0.28) || (moonPhase >= 0.72 && moonPhase <= 0.78));
      const getEmptyReason = function () {
        if (!hasCoords) {
          // Generic activity ideas can be generated without a home/base.
          if (inspSettings.activities || (inspSettings.moon && moonCanGenerate)) return 'sources-empty';
          // A named basecamp without resolved coords is still "location configured"
          // enough to avoid the "set a home location" prompt; show a content/source
          // message instead.
          if (hasRealBasecamp) return 'sources-empty';
          return 'no-location';
        }
        if (inspSettings.discovery && uniqueDisc.length === 0) return 'discovery-empty';
        if (inspSettings.favorites && uniqueSaved.length === 0) return 'favorites-empty';
        if (inspSettings.celestial && astroEvents.length === 0) return 'celestial-empty';
        if (inspSettings.savedRoutes) {
          try {
            const rawRoutes = localStorage.getItem('td_saved_routes');
            const parsedRoutes = rawRoutes ? JSON.parse(rawRoutes) : [];
            if (!Array.isArray(parsedRoutes) || parsedRoutes.length === 0) return 'routes-empty';
          } catch (_e) { return 'routes-empty'; }
        }
        return 'sources-empty';
      };
      if (places.length === 0 && astroEvents.length === 0 && !moonCanGenerate && !inspSettings.activities && !inspSettings.savedRoutes) {
        if (!hasLastAdventure && !hasRealBasecamp) {
          if (inspSlot) inspSlot.innerHTML = `
            <div class="insp-cta-card" onclick="window.globalSendToBasecampSetup && window.globalSendToBasecampSetup()">
              <div class="insp-cta-icon">🌍</div>
              <div class="insp-cta-title">Set your basecamp</div>
              <div class="insp-cta-text">Pick the spot you head out from so we can suggest regional hikes, dark-sky walks, and moonlit adventures near you.</div>
              <button class="insp-cta-button" type="button">📍 SET BASECAMP</button>
            </div>`;
          _emitChoice(null, 'no-location');
          return;
        }
        // If the user has a base/name but no coords and no generatable sources,
        // avoid claiming location is missing; let callers handle a content/source reason.
        _emitChoice(null, getEmptyReason());
        return;
      }

      // If no basecamp/location content exists but generic ideas can still be
      // generated (activities/moon), do not block with a "set basecamp" prompt.
      if (!hasLastAdventure && !hasRealBasecamp && places.length === 0 && astroEvents.length === 0
          && (inspSettings.activities || moonCanGenerate || inspSettings.savedRoutes)) {
        // fall through to idea generation
      }

      // With activities (or moon ideas) available, generic inspiration can still be
      // generated without resolved coords/place content.
      if (places.length === 0 && astroEvents.length === 0 && !moonCanGenerate && inspSettings.activities) {
        // fall through to activity generation
      }

      const selectionPool = [];
      const userLat = userCoords?.lat;
      const userLon = userCoords?.lon;

      places.forEach(p => {
        if (userLat && userLon && p.lat && p.lon) {
          p.distAway = window.globalCalculateDistance ? window.globalCalculateDistance(userLat, userLon, p.lat, p.lon) : null;
        }
      });

      // A suggestion's DURATION is derived from its own distance and activity,
      // never hardcoded beside the km (user report 2026-11: a 5 km walk offered
      // as a 2-day trip). The pace table is the designer's own
      // (`tdDurationDaysForTrip`, js/views/trip-designer/presets.mjs), so a
      // suggestion, the quick chips and the designer cannot disagree; the local
      // mirror only covers a page where that module has not loaded.
      const INSP_PACE_KMH = { walk: 4.5, hike: 3.2, run: 9, cycle: 16, custom: 4 };
      const INSP_MAX_HOURS_DAY = 8;
      function _inspDurationDays(km, activityLabel) {
        const n = Number(km);
        if (!Number.isFinite(n) || n <= 0) return '1';
        if (typeof window !== 'undefined' && typeof window.tdDurationDaysForTrip === 'function') {
          const viaSeam = window.tdDurationDaysForTrip(activityLabel, n);
          if (typeof viaSeam === 'number' && isFinite(viaSeam) && viaSeam > 0) {
            return String(Math.round(viaSeam));
          }
        }
        const label = String(activityLabel || '').toLowerCase();
        const key = /hik/.test(label) ? 'hike'
          : (/cycl|bike/.test(label) ? 'cycle'
            : (/run/.test(label) ? 'run' : (/walk/.test(label) ? 'walk' : 'custom')));
        const hours = n / (INSP_PACE_KMH[key] || INSP_PACE_KMH.custom);
        return String(Math.min(7, Math.max(1, Math.ceil(hours / INSP_MAX_HOURS_DAY))));
      }

      // --- Strategy A: Celestial/Astrophotography ---
      let astroWeight = 4 + Math.random() * 4; // Random base 4-8 for celestial
      if (currentMood === '📸') astroWeight *= 1.5; // Boost if photography mood

      const imminentAstro = inspSettings.celestial ? astroEvents.find(ev => { // Prioritize meteor showers or eclipses
        const et = new Date(ev.date).getTime();
        return et > Date.now() && et < (Date.now() + 7 * 86400000) && (ev.type === 'meteor' || ev.type === 'eclipse' || ev.type === 'planet');
      }) : null;
      if (imminentAstro) {
        // Randomly pick from all places, not just nearby ones, for more variety
        const target = places.length > 0 ? places[Math.floor(Math.random() * places.length)] : { name: 'Dark Sky Area' };
        const actType = 'Hiking 🏔️'; // Default activity for astro
        const act = ACTIVITY_PROPS[actType];
        const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];
        const tLabel = _inspirationPlaceLabel(target, userLat, userLon);

        selectionPool.push({
          badge: _inspT('dashboard.widget.inspiration.badge.celestialWindow','🔥 CELESTIAL WINDOW'), icon: '🌌', time: _inspDurationDays(randomDist, actType), activity: actType,
          img: 'https://images.unsplash.com/photo-1502957291543-d85480254bf8?w=1200&q=80',
          text: _inspT('dashboard.widget.inspiration.text.celestialWindow','Hey! Wanna try to view {name}? Let\'s plan a <span class="insp-highlight-val">{km}km</span> session near <span class="insp-highlight-loc">{place}</span>!',{name:imminentAstro.name,km:randomDist,place:tLabel}),
          place: target, weight: astroWeight, requiresNasa: true
        });
      }

      // --- Moon Phase Inspiration (all notable phases) ---
      let moonWeight = 3 + Math.random() * 4; // Random base 3-7 for moon ideas
      if (currentMood === '📸') moonWeight *= 1.5; // Boost if photography mood
      if (currentMood === '⛺') moonWeight *= 1.5; // Boost if overnight mood

      if (inspSettings.moon) {
        // Use a place if available, otherwise fall back to user's base location
        const target = places.length > 0 ? places[Math.floor(Math.random() * places.length)] : { name: userLocName, distAway: 0 };
        const tLabel = _inspirationPlaceLabel(target, userLat, userLon);
        const isNewMoon = moonPhase <= 0.08 || moonPhase >= 0.92;
        const isFullMoon = moonPhase >= 0.45 && moonPhase <= 0.55;
        const isQuarterMoon = (moonPhase >= 0.22 && moonPhase <= 0.28) || (moonPhase >= 0.72 && moonPhase <= 0.78);

        if (isNewMoon) {
          const actType = 'Walk 🚶';
          const act = ACTIVITY_PROPS[actType];
          const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];
          const newMoonImgs = _UAL.newMoon || [];
          selectionPool.push({
            badge: _inspT('dashboard.widget.inspiration.badge.newMoonDarkSky','🌑 NEW MOON — DARK SKY'), icon: '🔭', time: _inspDurationDays(randomDist, actType), activity: actType,
            img: newMoonImgs[Math.floor(Math.random() * newMoonImgs.length)],
            text: _inspT('dashboard.widget.inspiration.text.newMoonDarkSky','Hey! The sky is perfectly dark with a new moon. Wanna try a <span class="insp-highlight-val">{km}km</span> starlight walk near <span class="insp-highlight-loc">{place}</span>?',{km:randomDist,place:tLabel}),
            place: target, weight: moonWeight, requiresNasa: true
          });
        } else if (isFullMoon) {
          const actType = 'Hiking 🏔️';
          const act = ACTIVITY_PROPS[actType];
          const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];
          const fullMoonImgs = _UAL.fullMoon || [];
          selectionPool.push({
            badge: _inspT('dashboard.widget.inspiration.badge.fullMoonNightHike','🌕 FULL MOON — NIGHT HIKE'), icon: '🌙', time: _inspDurationDays(randomDist, actType), activity: actType,
            img: fullMoonImgs[Math.floor(Math.random() * fullMoonImgs.length)],
            text: _inspT('dashboard.widget.inspiration.text.fullMoonNightHike','Hey! The full moon is perfect for a <span class="insp-highlight-val">{km}km</span> night hike near <span class="insp-highlight-loc">{place}</span>! No headlamp needed.',{km:randomDist,place:tLabel}),
            place: target, weight: moonWeight, requiresNasa: true
          });
        } else if (isQuarterMoon) {
          const actType = 'Cycling 🚴';
          const act = ACTIVITY_PROPS[actType];
          const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];
          const quarterMoonImgs = _UAL.quarterMoon || [];
          selectionPool.push({
            badge: _inspT('dashboard.widget.inspiration.badge.quarterMoonTwilightRide','🌓 QUARTER MOON — TWILIGHT RIDE'), icon: '🚴', time: _inspDurationDays(randomDist, actType), activity: actType,
            img: quarterMoonImgs[Math.floor(Math.random() * quarterMoonImgs.length)],
            text: _inspT('dashboard.widget.inspiration.text.quarterMoonTwilightRide','Hey! The quarter moon offers great twilight conditions for a <span class="insp-highlight-val">{km}km</span> ride near <span class="insp-highlight-loc">{place}</span>.',{km:randomDist,place:tLabel}),
            place: target, weight: moonWeight, requiresNasa: true
          });
        }
      }

      // --- Strategy B: Spanish Seasonal Awareness ---
      let ruralWeight = 4 + Math.random() * 4; // Random base 4-8 for rural advice
      if (currentMood === '⛺') ruralWeight *= 1.5; // Boost if overnight mood

      const month = new Date().getMonth();
      const isES = userLocName.toLowerCase().includes("spain") || (uniqueDisc.length > 0 && uniqueDisc[0].name.includes(", ES"));
      if (isES && (month >= 9 || month <= 1)) {
        const target = places[Math.floor(Math.random() * places.length)];
        const actType = 'Hiking 🏔️'; // Default activity for rural
        const act = ACTIVITY_PROPS[actType];
        const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];

        if (target) {
          const tLabel = _inspirationPlaceLabel(target, userLat, userLon);
          selectionPool.push({
            badge: _inspT('dashboard.widget.inspiration.badge.ruralAwareness','🏹 RURAL AWARENESS'), icon: '🟠', time: _inspDurationDays(randomDist, actType), activity: 'Hiking 🏔️',
            img: 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=1200&q=80',
            text: _inspT('dashboard.widget.inspiration.text.ruralAwareness','Hey! Do you wanna go for a mid-week <span class="insp-highlight-val">{km}km</span> hike around <span class="insp-highlight-loc">{place}</span>? Just stay alert for active hunting.',{km:randomDist,place:tLabel}),
            place: target, weight: ruralWeight, requiresGeo: true
          });
        }
      }

      // --- Strategy C: Unexplored Frontier (Unique to Discovery Caches) ---
      let frontierWeight = 6 + Math.random() * 6; // Random base 6-12 for new frontier
      if (currentMood === '🔭') frontierWeight *= 1.5; // Boost if discovery mood

      const unexplored = places.filter(p => p.isDiscovery);
      if (unexplored.length > 0) {
        const target = unexplored[Math.floor(Math.random() * unexplored.length)];
        const actType = 'Running 🏃'; // Default activity for frontier
        const act = ACTIVITY_PROPS[actType];
        const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];
        const tLabel = _inspirationPlaceLabel(target, userLat, userLon);

        selectionPool.push({
          badge: _inspT('dashboard.widget.inspiration.badge.newFrontier','🚀 NEW FRONTIER'), icon: '🌍', time: _inspDurationDays(randomDist, actType), activity: actType,
          img: target.img || FALLBACK_IMAGES[0],
          text: _inspT('dashboard.widget.inspiration.text.newFrontier','Hey! Wanna explore somewhere new? How about a <span class="insp-highlight-val">{km}km</span> run near <span class="insp-highlight-loc">{place}</span>?',{km:randomDist,place:tLabel}),
          place: target, weight: frontierWeight, requiresGeo: true
        });
      }

      // --- Strategy D: Elevation & Activity Awareness ---
      let activityWeight = 5 + Math.random() * 5; // Random base 5-10 for activity
      if (currentMood === '🏃') activityWeight *= 1.5; // Boost if fitness mood
      if (currentMood === '⛺') activityWeight *= 1.5; // Boost if overnight mood

      if (inspSettings.activities) {
        // Use a place if available, otherwise fall back to user's base location.
        // Without a known home/base, still suggest generic activity ideas (no
        // location dependency) instead of forcing a "set basecamp" error.
        var hasBaseCoords = !!(userCoords && Number.isFinite(userCoords.lat) && Number.isFinite(userCoords.lon));
        var canUseBasePlace = places.length > 0 || hasRealBasecamp || hasBaseCoords;
        const randPlace = places.length > 0
          ? places[Math.floor(Math.random() * places.length)]
          : (canUseBasePlace && hasBaseCoords && userLocName && userLocName !== 'Current Base' && userLocName !== 'null')
            ? { name: userLocName, distAway: 0 }
            : { name: _inspT('dashboard.widget.inspiration.nearbyGeneric', 'your area'), distAway: 0, _genericArea: true };
        const isMountain = !randPlace._genericArea && String(randPlace.name || '').toLowerCase().match(/peak|mount|sierra|cima|pico/);

        // Select activity based on mood or randomly, respecting visible activities
        let selectedActivityType;
        if (currentMood === '🏃') { // Fitness mood
          const fitnessOpts = ['Running 🏃', 'Cycling 🚴'].filter(a => enabledActivities.includes(a));
          selectedActivityType = fitnessOpts.length > 0 ? fitnessOpts[Math.floor(Math.random() * fitnessOpts.length)] : enabledActivities[0];
        } else if (currentMood === '📸') { // Photography mood
          selectedActivityType = enabledActivities.includes('Walk 🚶') ? 'Walk 🚶' : enabledActivities[0];
        } else if (isMountain) {
          selectedActivityType = enabledActivities.includes('Hiking 🏔️') ? 'Hiking 🏔️' : enabledActivities[0];
        } else {
          selectedActivityType = enabledActivities[Math.floor(Math.random() * enabledActivities.length)];
        }
        const act = ACTIVITY_PROPS[selectedActivityType];

        const minKm = act.distRange[0];
        const maxKm = act.distRange[1];
        const randomDist = Math.floor(Math.random() * (maxKm - minKm + 1)) + minKm;

        const pLabel = randPlace._genericArea
          ? String(randPlace.name || _inspT('dashboard.widget.inspiration.nearbyGeneric', 'your area'))
          : _inspirationPlaceLabel(randPlace, userLat, userLon);
        selectionPool.push({
          badge: isMountain ? _inspT('dashboard.widget.inspiration.badge.mountainMission','🏔️ MOUNTAIN MISSION') : _inspT('dashboard.widget.inspiration.badge.localExploration','🌲 LOCAL EXPLORATION'),
          icon: act.icon, time: _inspDurationDays(randomDist, selectedActivityType), activity: selectedActivityType,
          img: randPlace.img || FALLBACK_IMAGES[Math.floor(Math.random() * FALLBACK_IMAGES.length)],
          text: _inspT('dashboard.widget.inspiration.text.activityNear','Hey! Do you wanna try to go for a {activity} of <span class="insp-highlight-val">{km}km</span> near <span class="insp-highlight-loc">{place}</span>?',{activity:_inspirationActivityName(act.label,{lower:true}),km:randomDist,place:pLabel}),
          place: randPlace,
          routeDist: randomDist,
          weight: activityWeight, requiresGeo: !randPlace._genericArea
        });
      }

      // Phase 155b PR-N — Strategy E (Fallback Wisdom / Mission Tips) removed.
      // Tips now live in the dedicated FloatingMissionTips widget
      // (src/components/FloatingMissionTips.html) which rotates a new tip
      // every 60 seconds. The `insp_tips` localStorage setting is still
      // consulted by the new widget's Preferences toggle. The tipTexts
      // array + the TIP selectionPool.push block were moved verbatim to
      // the new widget's TIP_POOL constant (extended with additional tips).
      // See ARCHITECTURE.md §11.1 Phase 155b PR-N row.

    // --- Strategy F: Photography — Sunrise / Sunset / Golden Hour / Blue Hour / Season ---
    // Pure client-side approximation: solar declination + hour-angle formula
    // flags whether the user is *currently* inside the blue-hour / golden-hour
    // windows of today. Good enough to surface a "snap X during sunset"-style
    // idea without an internet round-trip. Northern-hemisphere season words
    // for the season palette hints — the imagery rotates around the year
    // regardless of hemisphere so the prompt stays readable for everyone.
    function approxSunTimes(lat, date) {
      const safeLat = (typeof lat === 'number' && !isNaN(lat)) ? lat : 0;
      const start = Date.UTC(date.getFullYear(), 0, 0);
      const diff = date.getTime() - start;
      const d = Math.floor(diff / 86400000);
      const deltaDeg = 23.45 * Math.sin((2 * Math.PI / 365) * (284 + d));
      const phi = safeLat * Math.PI / 180;
      const delta = deltaDeg * Math.PI / 180;
      const cosH = -Math.tan(phi) * Math.tan(delta);
      if (cosH > 1)  return { sunriseMinutes: 12 * 60,  sunsetMinutes: 12 * 60 + 1 }; // polar night
      if (cosH < -1) return { sunriseMinutes: 0,        sunsetMinutes: 24 * 60 - 1 }; // polar day
      const H = (Math.acos(cosH) * 180 / Math.PI) / 15; // hour-angle in hours
      const noonMinutes = 12 * 60;
      return {
        sunriseMinutes: Math.max(0, Math.min(24 * 60, Math.round(noonMinutes - H * 60))),
        sunsetMinutes:  Math.max(0, Math.min(24 * 60, Math.round(noonMinutes + H * 60)))
      };
    }
    let photoWeight = 5 + Math.random() * 5; // Random base 5-10 for photography
    if (currentMood === '\u{1F4F8}') photoWeight *= 2; // Strong boost in photography mood
    // Photography depends on a target location but doesn't gate on the strict
    // discovery/favorites settings — any saved place or the user's basecamp
    // works as a destination for a golden-hour walk.
    if ((inspSettings.discovery || inspSettings.favorites) || places.length > 0) {
      const sun = approxSunTimes(userLat, new Date());
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      const m = now.getMonth();
      const seasonWord = (m <= 1 || m === 11) ? 'winter' : (m >= 2 && m <= 4) ? 'spring' : (m >= 5 && m <= 7) ? 'summer' : 'autumn';
      const seasonCap = seasonWord.charAt(0).toUpperCase() + seasonWord.slice(1);
      const inGoldenAM = Math.abs(nowMinutes - sun.sunriseMinutes) <= 60;          // ~1h after sunrise
      const inGoldenPM = Math.abs(nowMinutes - sun.sunsetMinutes)  <= 60;          // ~1h before sunset
      const inBluePre  = (sun.sunriseMinutes - nowMinutes >= 0) && (sun.sunriseMinutes - nowMinutes <= 30);
      const inBluePost = (nowMinutes - sun.sunsetMinutes  >= 0) && (nowMinutes - sun.sunsetMinutes  <= 30);
      function _fmtMin(m) {
        var h = Math.floor(m / 60) % 12 || 12;
        var mn = m % 60;
        var ap = Math.floor(m / 60) >= 12 ? 'PM' : 'AM';
        return h + ':' + (mn < 10 ? '0' : '') + mn + ' ' + ap;
      }
      let motif = null;
      if (inGoldenAM)      motif = { emoji: '\u{1F305}', badge: _inspT('dashboard.widget.inspiration.badge.goldenSunrise','🌅 GOLDEN HOUR — SUNRISE'), desc: _inspT('dashboard.widget.inspiration.desc.goldenSunrise','soft warm light, mist over ridges'), bestTime: _fmtMin(sun.sunriseMinutes) };
      else if (inGoldenPM) motif = { emoji: '\u{1F307}', badge: _inspT('dashboard.widget.inspiration.badge.goldenSunset','🌇 GOLDEN HOUR — SUNSET'),  desc: _inspT('dashboard.widget.inspiration.desc.goldenSunset','long shadows, golden east-facing ridges'), bestTime: _fmtMin(sun.sunsetMinutes) };
      else if (inBluePre)  motif = { emoji: '\u{1F30C}', badge: _inspT('dashboard.widget.inspiration.badge.blueDawn','🔵 BLUE HOUR — DAWN'),      desc: _inspT('dashboard.widget.inspiration.desc.blueDawn','still-blue sky against sleepy city lights'), bestTime: _fmtMin(sun.sunriseMinutes) };
      else if (inBluePost) motif = { emoji: '\u{1F535}', badge: _inspT('dashboard.widget.inspiration.badge.blueDusk','🔵 BLUE HOUR — DUSK'),      desc: _inspT('dashboard.widget.inspiration.desc.blueDusk','deep saturated sky — perfect for silhouettes'), bestTime: _fmtMin(sun.sunsetMinutes) };
      const target = places.length > 0 ? places[Math.floor(Math.random() * places.length)] : { name: userLocName };
      const targetLabel = _inspirationPlaceLabel(target, userLat, userLon);
      if (motif && (inGoldenAM || inGoldenPM || inBluePre || inBluePost)) {
        // Right-now card: the user is literally inside a magic window today.
        const act = ACTIVITY_PROPS['Walk \u{1F6B6}'];
        const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];            const magicImg = (_UAL.magicHour && _UAL.magicHour[0]) || '';
        selectionPool.push({
          badge: motif.badge, icon: motif.emoji, time: _inspDurationDays(randomDist, 'Walk \u{1F6B6}'), activity: 'Walk \u{1F6B6}',
          img: magicImg,
          text: _inspT('dashboard.widget.inspiration.text.photoWindow','Hey! Wanna try a <span class="insp-highlight-val">{km}km</span> walk and snap {desc} near <span class="insp-highlight-loc">{place}</span>? Best light around <span class="insp-highlight-val">{time}</span>. {season} light is magic right now.',{km:randomDist,desc:motif.desc,place:targetLabel,time:motif.bestTime,season:seasonCap}),
          place: target, weight: photoWeight, requiresGeo: true
        });
      } else if (places.length > 0) {
        // Season-themed fallback: still a photography idea, but timed for the
        // coming week's palette rather than the current minute.
        // (BUGFIX: this const was previously swallowed by the // comment on the
        // line above, so seasonImgs was undefined and the photography fallback
        // threw a ReferenceError — the Inspiration widget rendered blank ''
        // whenever a user had saved favourites/discovered landmarks.)
        const seasonImgs = _UAL.seasons || {};
        const seasonMeta = {
          spring: { badge: '\u{1F338} SPRING BLOOMS',    icon: '\u{1F337}', verb: 'capture fresh blooms' },
          summer: { badge: '\u{2600}\u{FE0F} SUMMER LIGHT', icon: '\u{1F31E}', verb: 'catch the long-day palette' },
          autumn: { badge: '\u{1F342} AUTUMN COLOURS',  icon: '\u{1F341}', verb: 'frame the foliage' },
          winter: { badge: '\u{2744}\u{FE0F} WINTER CONTRAST', icon: '\u{2744}\u{FE0F}', verb: 'lean into stark monochrome light' }
        }[seasonWord];
        const act = ACTIVITY_PROPS['Hiking \u{1F3D4}\u{FE0F}'];
        const randomDist = Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];
        selectionPool.push({
          badge: seasonMeta.badge, icon: seasonMeta.icon, time: _inspDurationDays(randomDist, 'Hiking \u{1F3D4}\u{FE0F}'), activity: 'Hiking \u{1F3D4}\u{FE0F}',
          img: seasonImgs[seasonWord],
          text: _inspT('dashboard.widget.inspiration.text.seasonHike','Hey! {season} is in full swing — how about a <span class="insp-highlight-val">{km}km</span> hike near <span class="insp-highlight-loc">{place}</span> to {verb}?',{season:seasonCap,km:randomDist,place:targetLabel,verb:seasonMeta.verb}),
          place: target, weight: photoWeight * 0.6 // season card is softer when not time-aligned
        });
      }
    }

    // --- Strategy G: Saved Routes (revisit an existing saved route) ---
    // Reads the Map panel's saved-route store (td_saved_routes) and surfaces
    // a "revisit this route" idea when the user has at least one saved route
    // and the insp_savedRoutes source is enabled. Purely client-side — the
    // data lives in localStorage, so no RPC round-trip is needed. The route's
    // first waypoint is used as the actionable target (it carries lat/lon).
    let savedRouteWeight = 5 + Math.random() * 5; // Random base 5-10
    if (currentMood === '🔭') savedRouteWeight *= 1.3; // Discovery mood boosts

    if (inspSettings.savedRoutes) {
      try {
        const srRaw = localStorage.getItem('td_saved_routes');
        const srArr = srRaw ? JSON.parse(srRaw) : [];
        if (Array.isArray(srArr) && srArr.length > 0) {
          const sr = srArr[Math.floor(Math.random() * srArr.length)];
          const wp0 = (sr.waypoints && sr.waypoints.length > 0) ? sr.waypoints[0] : null;
          const hasCoords = wp0 && typeof wp0.lat === 'number' && typeof wp0.lon === 'number';
          const actKey = ({
            hiking: 'Hiking 🏔️', cycling: 'Cycling 🚴', running: 'Running 🏃', walking: 'Walk 🚶'
          })[sr.activity] || 'Hiking 🏔️';
          const act = ACTIVITY_PROPS[actKey];
          // Route distance may be missing on hand-drawn routes — fall back to
          // a random distance in the activity's range.
          const routeKm = (typeof sr.distance === 'number' && sr.distance > 0)
            ? Math.round(sr.distance)
            : Math.floor(Math.random() * (act.distRange[1] - act.distRange[0] + 1)) + act.distRange[0];
          // duration is stored in seconds (MapPanel converts h/m to sec) —
          // the card renders `time` as DAYS (timeLabel: '1 day' / 'N days'),
          // so convert seconds → days and floor at 1.
          const srDays = (typeof sr.duration === 'number' && sr.duration > 0)
            ? Math.max(1, Math.round(sr.duration / 86400)) : 1;
          // Skip the idea when neither the waypoint nor the user has coords
          // (the CTA pre-fills lat/lon — a 0,0 fallback would point nowhere).
          // Guard the PUSH (not a bare return) so the weighted-selection
          // + render below still runs with the remaining strategies.
           if (hasCoords || userLat || userLon) {
            const routeName = sr.name || 'Saved Route';
            const startName = (wp0 && wp0.name) || '';
            // Headline names the ROUTE, not just its first waypoint — the
            // previous copy led with `wp0.name` (e.g. "Location 1"), which
            // read as a bare "waypoint1/waypoint2" prompt. The starting
            // waypoint is surfaced as a secondary detail so the idea stays
            // actionable (it carries the lat/lon we pin).
            const _routeLbl = _inspirationPlaceLabel(
              { name: routeName, lat: hasCoords ? wp0.lat : userLat, lon: hasCoords ? wp0.lon : userLon },
              userLat, userLon);
            const _startLbl = startName ? _inspirationPlaceLabel(
              { name: startName, lat: hasCoords ? wp0.lat : userLat, lon: hasCoords ? wp0.lon : userLon },
              userLat, userLon) : '';
            const _startSuffix = (startName && startName !== routeName)
              ? _inspT('dashboard.widget.inspiration.startSuffix',' — start at <span class="insp-highlight-loc">{place}</span>',{place:_startLbl})
              : '';
            const target = {
              name: (wp0 && wp0.name) || routeName,
              lat: hasCoords ? wp0.lat : userLat,
              lon: hasCoords ? wp0.lon : userLon
            };
            selectionPool.push({
              // `badge` is the stable English family keyword the category filter
              // matches on; `badgeLabel` is what the card shows (translated).
              badge: '🌍 SAVED ROUTE', badgeLabel: _inspT('dashboard.widget.inspiration.badge.savedRoute','🌍 SAVED ROUTE'), icon: '🌍',
              time: String(srDays),
              activity: actKey,
              img: FALLBACK_IMAGES[Math.floor(Math.random() * FALLBACK_IMAGES.length)],
              text: _inspT('dashboard.widget.inspiration.text.revisitRoute','Hey! Wanna revisit your <span class="insp-highlight-loc">{route}</span> route{start}? Your saved <span class="insp-highlight-val">{km}km</span> {activity} route is ready to go again.',{route:_routeLbl,start:_startSuffix,km:routeKm,activity:_inspirationActivityName(actKey,{lower:true})}),
              place: target, weight: savedRouteWeight, requiresGeo: false
            });
          }
        }
      } catch (_e) { /* saved-route pool is best-effort */ }
    }

    // --- Weighted Random Selection ---
    // Filter out non-TIP items whose place is unusable (null/empty or the
    // "Current Base" placeholder when the user has no real basecamp yet).
    // TIP items have no place dependency and are kept unconditionally so
    // newly-signed-in users still see useful content instead of an empty
    // card or a fake-location suggestion.
    function __isUsablePlace(place) {
      if (!place) return false;
      const n = String(place.name || '').trim();
      if (!n) return false;
      if (n === 'Current Base' || n === 'null' || n === 'undefined') return false;
      return true;
    }
    let filteredPool = selectionPool.filter(item => item.type === 'TIP' || __isUsablePlace(item.place));
    // Phase 42 PR-N: constraining the pool to a long-press-picked category.
    // Empty filtered pool → friendly inline message (no TIP seed fallback,
    // because that would mislead a user who explicitly asked for a specific
    // idea family and got something else).
    if (forceCategory) {
      const _cat = _inspirationCategoryByKey(forceCategory);
      if (_cat) {
        filteredPool = filteredPool.filter(function (item) {
          const b = (item && item.badge) || '';
          return _cat.badges.some(function (kw) { return b.indexOf(kw) !== -1; });
        });
        if (filteredPool.length === 0) {
          if (inspSlot) inspSlot.innerHTML = '<div class="insp-loader"><div style="font-size:11px; opacity:0.7; max-width:280px; margin:0 auto; line-height:1.4;">No ' + _cat.label + ' ideas match your current conditions.<br><span style="opacity:0.7;">Try a normal refresh to re-roll the full pool.</span></div></div>';
          _emitChoice(null, 'category-empty');
          return;
        }
      }
    }
    // If the filter ate every idea (typical for a just-signed-in user with
    // no basecamp + no favourites), drop a single seed TIP into the pool so
    // the user still sees something rather than the empty-pool fallback.
    if (filteredPool.length === 0 && selectionPool.some(i => i.type === 'TIP')) {
      const tip = selectionPool.find(i => i.type === 'TIP');
      if (tip) filteredPool.push(tip);
    }
    const totalWeight = filteredPool.reduce((sum, item) => sum + (item.weight || 1), 0);
    let randomWeight = Math.random() * totalWeight;
    let choice = null;
    for (const item of filteredPool) {
      randomWeight -= (item.weight || 1);
      if (randomWeight <= 0) {
        choice = item;
        break;
      }
    }
    if (!choice && filteredPool.length > 0) choice = filteredPool[0]; // Fallback if calculation error

      if (choice) {
        const travelDist = Math.round(choice.place.distAway || 0);
        // FROM/TO leg labels — never raw coordinates or the "Current Base"
        // placeholder when the base/place IS the user's own location.
        const fromLbl = _inspirationPlaceLabel({ name: userLocName, lat: userLat, lon: userLon }, userLat, userLon);
        const toLbl = _inspirationPlaceLabel(choice.place, userLat, userLon);
        choice.fromTo = _inspT('dashboard.widget.inspiration.fromTo','FROM {from} TO {to}',{from:String(fromLbl).toUpperCase(),to:String(toLbl).toUpperCase()});

        // Commute is estimated using car speed
        const commuteSpeed = 75;
        choice.travelLabel = travelDist > 0 ? `<span class="inspiration-travel-pill">📍 ${_inspT('dashboard.widget.inspiration.travelKm','{n} km travel',{n:travelDist})}</span> <small style="opacity:0.6;">${globalEstimateTravelTime(travelDist, commuteSpeed)}</small>` : `<span class="inspiration-travel-pill">📍 ${_inspT('dashboard.widget.inspiration.local','Local')}</span>`;

        choice.isCached = isCached;
        // Phase 39 PR-N: render client-side instead of via RPC. See
        // _renderInspirationCardHtml above for the full rationale. The
        // server-side globalRenderInspirationCard handler is a Phase 32
        // no-op stub (server.js:1753) that returns the "Could not
        // generate idea card. (Inspiration Card Server Stub)" error for
        // any input. The choice object is fully built client-side, so
        // there's no value in a server round-trip for template
        // substitution. Wrapped in try/catch as a defense-in-depth — a
        // malformed choice shouldn't break the inspiration card slot.
        if (inspSlot) {
          try {
            inspSlot.innerHTML = _renderInspirationCardHtml(choice);
          } catch (renderErr) {
            console.error('[Inspiration] local render failed:', renderErr);
            inspSlot.innerHTML = `<div class="insp-loader"><div style="opacity:0.5; font-size:11px; text-align:center; line-height:1.4;">Could not render idea card.</div></div>`;
          }
        }
        // P-: surface the resolved choice to onChoice consumers (dashboard
        // hero adapter) regardless of whether the legacy slot rendered.
        _emitChoice(choice);
      } else {
        // Safety fallback: if no idea was selected (empty pool), show a
        // source-specific reason to modern callback consumers as well as the
        // legacy slot. The first matching enabled source is the actionable
        // explanation; no source means the configuration itself is empty.
        const emptyReason = getEmptyReason();
        if (inspSlot) inspSlot.innerHTML = `<div class="insp-loader"><div style="opacity:0.5; font-size:11px; text-align:center; line-height:1.4;">No ideas match your current settings.<br>Try enabling more inspiration sources.</div></div>`;
        _emitChoice(null, emptyReason);
      }
    }; // End of handleAllData

    // Client-side caching for inspiration data
    const ASTRO_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours
    const FAVORITES_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

    const cachedFavs = localStorage.getItem('insp_cache_favorites');
    const cachedFavsTime = localStorage.getItem('insp_cache_favorites_timestamp');
    const cachedAstro = localStorage.getItem('insp_cache_astro_v3');
    const cachedAstroTime = localStorage.getItem('insp_cache_astro_v3_timestamp');
    const cachedNearby = localStorage.getItem('insp_cache_nearby');
    const cachedNearbyLat = localStorage.getItem('insp_cache_nearby_lat');
    const cachedNearbyLon = localStorage.getItem('insp_cache_nearby_lon');

    // Check if favorites are fresh
    const isFavsFresh = !force && cachedFavs && cachedFavsTime && (Date.now() - parseInt(cachedFavsTime) < FAVORITES_CACHE_TTL);
    // Check if astro is fresh
    const isAstroFresh = !force && cachedAstro && cachedAstroTime && (Date.now() - parseInt(cachedAstroTime) < ASTRO_CACHE_TTL);
    // Check if nearby matches current location
    let isNearbyFresh = false;
    if (!force && cachedNearby && userCoords && userCoords.lat !== null && userCoords.lon !== null) {
      if (cachedNearbyLat && cachedNearbyLon) {
        const dLat = Math.abs(parseFloat(cachedNearbyLat) - userCoords.lat);
        const dLon = Math.abs(parseFloat(cachedNearbyLon) - userCoords.lon);
        // within ~10 meters (roughly 0.0001 degrees)
        if (dLat < 0.0001 && dLon < 0.0001) {
          isNearbyFresh = true;
        }
      }
    } else if (!force && cachedNearby && (!userCoords || (userCoords.lat === null && userCoords.lon === null))) {
      isNearbyFresh = true;
    }

    const hasOptionalDataSource = dataCapabilities.favorites || dataCapabilities.astro || dataCapabilities.nearby;
    const dataReady = (!dataCapabilities.favorites || !!isFavsFresh)
      && (!dataCapabilities.astro || !!isAstroFresh)
      && (!dataCapabilities.nearby || !!isNearbyFresh);

    if (!hasOptionalDataSource) {
      // All optional providers are unavailable. Generate from local inputs
      // only; do not report a misleading cache hit or make an empty RPC.
      handleAllData([], [], {}, true);
    } else if (dataReady) {
      globalThis._Logger?.info("> [INSPIRATION] Client-side cache hit. Rendering from cache.");
      const favs = JSON.parse(cachedFavs || '[]');
      const astro = JSON.parse(cachedAstro || '{}');
      const nearby = JSON.parse(cachedNearby || '[]');
      handleAllData(favs, nearby, astro, true);
    } else {
      // Never ask the RPC for a source whose owning plugin is unavailable.
      const fetchFavs = dataCapabilities.favorites && !isFavsFresh;
      const fetchAstro = dataCapabilities.astro && !isAstroFresh;
      const fetchNearby = dataCapabilities.nearby && !isNearbyFresh;

      globalThis._Logger?.info(`> [INSPIRATION] Cache miss/stale. Fetching: Favs=${fetchFavs}, Astro=${fetchAstro}, Nearby=${fetchNearby}`);

      // Placeholder UI while loading — with a safety timeout to prevent permanent stuck state
      if (inspSlot) inspSlot.innerHTML = `<div class="insp-loader"><div class="spinner-ring" style="width:24px;height:24px;border-top-color:var(--accent);"></div><div style="font-size:10px; color:#555; font-weight:800; margin-top:8px; letter-spacing:1px;">GENERATING IDEAS...</div></div>`;

      // Safety timeout: clear loading state after 15s if RPC never returns
      const loadTimeout = setTimeout(() => {
        if (inspSlot) inspSlot.innerHTML = `<div class="insp-loader"><div style="opacity:0.5; font-size:11px; text-align:center; line-height:1.4;">Could not generate ideas.<br>Please try refreshing.</div></div>`;
      }, 15000);

      // Make a single RPC call to fetch only the necessary data
      window.API.rpc('getInspirationData', userLocName, userCoords?.lat, userCoords?.lon, 'live', force, fetchAstro, fetchNearby)
        .then(data => {
          clearTimeout(loadTimeout);
          // Store fresh data in client-side cache. The server-side
          // getInspirationData handler is a Phase 32 no-op stub returning
          // {} — data.favoritePlaces never arrives — so fall back to the
          // canonical client-side favourites store (appDataStore →
          // td_favourite_places). Without this, a favourites-only source
          // config with a cold/expired cache left handleAllData with an
          // empty list, hit its empty-state early-return, and the widget
          // timed out to "Could not load inspiration right now."
          if (fetchFavs && data.favoritePlaces) {
            localStorage.setItem('insp_cache_favorites', JSON.stringify(data.favoritePlaces));
            localStorage.setItem('insp_cache_favorites_timestamp', Date.now().toString());
          } else if (fetchFavs) {
            const clientFavs = _inspirationReadClientFavourites();
            if (clientFavs.length > 0) {
              localStorage.setItem('insp_cache_favorites', JSON.stringify(clientFavs));
              localStorage.setItem('insp_cache_favorites_timestamp', Date.now().toString());
            }
          }
          if (fetchAstro && data.astroEventsData) {
            localStorage.setItem('insp_cache_astro_v3', JSON.stringify(data.astroEventsData));
            localStorage.setItem('insp_cache_astro_v3_timestamp', Date.now().toString());
          } else if (fetchAstro) {
            // Same stub fallback for the astro source: seed from the
            // client-side celestial cache so an astro-only config still
            // surfaces meteor/eclipse/planet ideas on a cold/expired cache.
            const clientAstro = _inspirationReadClientAstro();
            if (Object.keys(clientAstro).length > 0) {
              localStorage.setItem('insp_cache_astro_v3', JSON.stringify(clientAstro));
              localStorage.setItem('insp_cache_astro_v3_timestamp', Date.now().toString());
            }
          }
          if (fetchNearby && data.discoveryPlaces) {
            localStorage.setItem('insp_cache_nearby', JSON.stringify(data.discoveryPlaces));
            localStorage.setItem('insp_cache_nearby_lat', userCoords?.lat || '');
            localStorage.setItem('insp_cache_nearby_lon', userCoords?.lon || '');
          } else if (fetchNearby) {
            // Same stub fallback for the discovery source: seed from the
            // client-side discovery store so a discovery-only config still
            // renders landmark ideas on a cold/expired cache.
            const clientDisc = _inspirationReadClientDiscovery();
            if (clientDisc.length > 0) {
              localStorage.setItem('insp_cache_nearby', JSON.stringify(clientDisc));
              localStorage.setItem('insp_cache_nearby_lat', userCoords?.lat || '');
              localStorage.setItem('insp_cache_nearby_lon', userCoords?.lon || '');
            }
          }

          const favs = JSON.parse(localStorage.getItem('insp_cache_favorites') || '[]');
          const astro = JSON.parse(localStorage.getItem('insp_cache_astro_v3') || '{}');
          const nearby = JSON.parse(localStorage.getItem('insp_cache_nearby') || '[]');

          handleAllData(favs, nearby, astro, false);
        })
        .catch(() => {
          clearTimeout(loadTimeout);
          // Same client-side fallbacks on a failed RPC: a favourites-only,
          // discovery-only, or astro-only user still gets ideas from their
          // client-side stores instead of a blank "server error" / widget
          // timeout.
          const clientFavs = fetchFavs ? _inspirationReadClientFavourites() : [];
          const clientAstro = fetchAstro ? _inspirationReadClientAstro() : {};
          const clientNearby = fetchNearby ? _inspirationReadClientDiscovery() : [];
          if (clientFavs.length > 0) {
            localStorage.setItem('insp_cache_favorites', JSON.stringify(clientFavs));
            localStorage.setItem('insp_cache_favorites_timestamp', Date.now().toString());
          }
          if (Object.keys(clientAstro).length > 0 && !localStorage.getItem('insp_cache_astro_v3')) {
            localStorage.setItem('insp_cache_astro_v3', JSON.stringify(clientAstro));
            localStorage.setItem('insp_cache_astro_v3_timestamp', Date.now().toString());
          }
          if (clientNearby.length > 0) {
            localStorage.setItem('insp_cache_nearby', JSON.stringify(clientNearby));
            localStorage.setItem('insp_cache_nearby_lat', userCoords?.lat || '');
            localStorage.setItem('insp_cache_nearby_lon', userCoords?.lon || '');
          }
          if (clientFavs.length > 0 || clientNearby.length > 0 || Object.keys(clientAstro).length > 0) {
            handleAllData(
              JSON.parse(localStorage.getItem('insp_cache_favorites') || '[]'),
              JSON.parse(localStorage.getItem('insp_cache_nearby') || '[]'),
              JSON.parse(localStorage.getItem('insp_cache_astro_v3') || '{}'),
              true
            );
          } else {
            if (inspSlot) inspSlot.innerHTML = `<div class="insp-loader"><div style="opacity:0.5; font-size:11px; text-align:center; line-height:1.4;">Server error.<br>Please try refreshing.</div></div>`;
            _emitChoice(null, 'rpc-error');
          }
        });
    }
  };

  window.globalRefreshInspiration = function(event, forceCategory) {
    // Phase 42 PR-N: long-press in the picker routes a category here so
    // the inline `onclick` (full-pool re-roll) and the picker (filtered)
    // share one downstream entry-point.
    if (event) event.stopPropagation();
    window.globalGenerateInspiration(!!window.lastApiResult, false, forceCategory);
  };

  /**
   * Sends the user to the trip-setup wizard step 1 and focuses the location input.
   * Used by the inspiration empty-state CTA when no basecamp is cached.
   */
  window.globalSendToBasecampSetup = function() {
    if (typeof window.globalChangeStep === 'function') window.globalChangeStep(1);
    setTimeout(() => {
      const locIn = document.getElementById('loc-in');
      if (locIn) {
        if (typeof locIn.focus === 'function') locIn.focus();
        if (typeof locIn.scrollIntoView === 'function') {
          locIn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        if (typeof locIn.syncComponentUI === 'function') locIn.syncComponentUI();
      }
    }, 220);
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast((window.globalT&&window.globalT('toast.inspiration.pickBasecamp','Pick your basecamp to unlock regional ideas'))||'Pick your basecamp to unlock regional ideas', 'info');
    }
  };

  function globalEstimateTravelTime(dist, speedKmH = 75) {
    if (!dist || dist <= 0) return '';
    const totalMinutes = (dist / speedKmH) * 60;
    const h = Math.floor(totalMinutes / 60), m = Math.round(totalMinutes % 60);
    return `~${h > 0 ? h + 'h ' : ''}${m}m`;
  }
})();

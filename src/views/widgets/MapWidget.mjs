/**
 * MapWidget.mjs — dashboard location + mini-map preview.
 * ======================================================
 *
 * Shows the user's home location with a compact Leaflet map preview,
 * Wikipedia summary, and quick actions. The mini map is rendered
 * via window.mapLeaflet.ensureLeaflet() and fits cleanly inside the
 * widget card. Tapping the card (or the "Open Map" action) opens the
 * map right panel (globalOpenWidgetFullPanel → PANEL_MAP 'DashboardMap').
 *
 * Mount contract:
 *   window.mountMapWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountMapWidget(slotEl)      → clears slot + destroys map
 *   window.refreshMapWidget(slotEl)       → clears cache + re-mounts
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  var CACHE_KEY = 'user_location_info_cache';

  // ── CSS ──────────────────────────────────────────────────────

  var MAP_CSS = ''
    + '.dash-map-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    // Preview — generous height, rounded, cyan-tinted glow
    + '.dash-map-preview{position:relative;width:100%;height:200px;border-radius:var(--radius-lg,16px);overflow:hidden;border:1px solid rgba(255,255,255,0.1);background:#0b0f19;margin-bottom:10px;box-shadow:0 6px 20px rgba(0,0,0,0.4),inset 0 0 0 1px rgba(6,182,212,0.08);cursor:pointer;transition:box-shadow 0.2s ease,transform 0.2s ease}'
    + '.dash-map-preview:hover{box-shadow:0 8px 28px rgba(6,182,212,0.18),inset 0 0 0 1px rgba(6,182,212,0.22)}'
    + '.dash-map-preview .leaflet-container{background:#0b0f19!important;font-family:inherit}'
    + '.dash-map-preview .leaflet-control-zoom{display:none}'
    + '.dash-map-preview .leaflet-popup{font-family:Inter,sans-serif;font-size:11px}'
    // Bottom gradient veil so the name chip stays legible over any tile
    + '.dash-map-veil{position:absolute;left:0;right:0;bottom:0;height:56px;background:linear-gradient(to top,rgba(7,10,19,0.92),rgba(7,10,19,0));pointer-events:none;z-index:500}'
    // Location chip pinned to the preview's bottom-left
    + '.dash-map-preview-chip{position:absolute;left:10px;bottom:9px;z-index:600;display:inline-flex;align-items:center;gap:6px;max-width:70%;padding:4px 10px;border-radius:999px;background:rgba(7,10,19,0.72);border:1px solid rgba(255,255,255,0.12);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);font-family:Outfit,sans-serif;font-weight:800;font-size:10.5px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.dash-map-preview-chip .dash-map-chip-dot{width:7px;height:7px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 8px rgba(6,182,212,0.9);flex-shrink:0}'
    // "Tap to open" affordance chip top-right
    + '.dash-map-open-hint{position:absolute;top:9px;right:9px;z-index:600;display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;background:rgba(6,182,212,0.16);border:1px solid rgba(6,182,212,0.35);font-family:Outfit,sans-serif;font-weight:800;font-size:8.5px;letter-spacing:0.6px;text-transform:uppercase;color:#67e8f9;pointer-events:none;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}'
    // Map pin — glowing cyan dot with soft pulse
    + '.dash-map-pin{width:22px;height:22px;border-radius:50%;background:var(--accent,#06b6d4);border:3px solid #fff;box-shadow:0 0 0 4px rgba(6,182,212,0.25),0 2px 10px rgba(6,182,212,0.7);display:flex;align-items:center;justify-content:center;font-size:9px;color:#06222b;font-weight:900;font-family:Outfit,sans-serif;animation:dashMapPinPulse 2.2s ease-in-out infinite}'
    + '@keyframes dashMapPinPulse{0%,100%{box-shadow:0 0 0 4px rgba(6,182,212,0.25),0 2px 10px rgba(6,182,212,0.7)}50%{box-shadow:0 0 0 9px rgba(6,182,212,0.06),0 2px 16px rgba(6,182,212,0.95)}}'
    + '.dash-map-loc{font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin-bottom:2px;line-height:1.3}'
    + '.dash-map-coords{font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:6px;font-variant-numeric:tabular-nums}'
    + '.dash-map-summary{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin-bottom:8px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    + '.dash-map-wiki-link{display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:700;color:var(--accent,#06b6d4);text-decoration:none;margin-bottom:8px;transition:color 0.15s}'
    + '.dash-map-wiki-link:hover{color:#67e8f9}'
    + '.dash-map-actions{display:flex;gap:8px}'
    + '.dash-map-actions button{height:38px;border-radius:var(--radius-sm,8px);font-family:inherit;font-weight:800;font-size:10.5px;cursor:pointer;transition:all 0.18s ease;border:none;outline:none;display:inline-flex;align-items:center;justify-content:center;gap:6px}'
    + '.dash-map-actions button:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.dash-map-primary{flex:1;background:linear-gradient(135deg,#06b6d4,#0891b2);color:#f0feff;box-shadow:0 2px 10px rgba(6,182,212,0.3)}'
    + '.dash-map-primary:hover{filter:brightness(1.1);transform:translateY(-1px);box-shadow:0 6px 18px rgba(6,182,212,0.4)}'
    + '.dash-map-secondary{width:38px;background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.1)!important}'
    + '.dash-map-secondary:hover{background:rgba(255,255,255,0.1);color:var(--text-primary,#f8fafc);transform:translateY(-1px)}'
    + '.dash-map-empty{text-align:center;padding:14px 6px 8px}'
    + '.dash-map-empty-ico{width:52px;height:52px;margin:0 auto 10px;border-radius:16px;background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(59,130,246,0.1));border:1px solid rgba(6,182,212,0.3);display:flex;align-items:center;justify-content:center;font-size:24px;box-shadow:0 6px 20px rgba(6,182,212,0.15)}'
    + '.dash-map-empty-title{font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:4px}'
    + '.dash-map-empty-desc{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin-bottom:12px;max-width:220px;margin-left:auto;margin-right:auto}'
    + '.dash-map-set-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:linear-gradient(135deg,#06b6d4,#0891b2);color:#f0feff;border:none;padding:9px 16px;border-radius:var(--radius-sm,8px);font-family:Outfit,sans-serif;font-weight:800;font-size:10.5px;cursor:pointer;box-shadow:0 2px 10px rgba(6,182,212,0.3);transition:all 0.18s ease}'
    + '.dash-map-set-btn:hover{filter:brightness(1.1);transform:translateY(-1px);box-shadow:0 6px 18px rgba(6,182,212,0.4)}'
    + '.dash-map-set-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.widget-mini-preview .dash-map-preview{display:none}'
    + '[data-widget-state="mini"] .dash-map-preview{display:none!important}'
    + '.dash-map-mini{display:flex;align-items:center;gap:10px;padding:6px 2px 4px}'
    + '.dash-map-mini-ico{width:38px;height:38px;border-radius:10px;background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(59,130,246,0.1));border:1px solid rgba(6,182,212,0.3);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;box-shadow:0 4px 14px rgba(6,182,212,0.12)}'
    + '.dash-map-mini-body{flex:1;min-width:0}'
    + '.dash-map-mini-name{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.dash-map-mini-coords{font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:700;letter-spacing:0.2px;margin-top:1px}'
    + '@media (prefers-reduced-motion:reduce){.dash-map-pin{animation:none}.dash-map-actions button,.dash-map-set-btn,.dash-map-preview{transition:none!important}}';

  // ── Templates ────────────────────────────────────────────────

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'My Location', null, { titleId: 'dash-map-title', i18nKey: 'widget.title.myLocation' });
    return '<style>' + MAP_CSS + '</style>'
      + window.BaseWidget.container(
        '<div class="dash-map-root">' + h +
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
  })();

  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'My Location', null, { titleId: 'dash-map-title', i18nKey: 'widget.title.myLocation' });

    var miniPreview = '<div class="widget-mini-preview dash-map-mini">'
      + '<div class="dash-map-mini-ico" aria-hidden="true">📍</div>'
      + '<div class="dash-map-mini-body">'
        + '<div class="dash-map-mini-name" data-bind="map-name">--</div>'
        + '<div class="dash-map-mini-coords" data-bind="map-coords">--</div>'
      + '</div>'
    + '</div>';

    return '<style>' + MAP_CSS + '</style>'
      + window.BaseWidget.container(
        '<div class="dash-map-root">' + h + miniPreview +
          '<div class="dash-map-preview" id="dash-map-preview" role="button" tabindex="0" aria-label="Open map" data-i18n-aria-label="widget.map.openMapAria">' +
            '<div class="dash-map-veil" aria-hidden="true"></div>' +
            '<span class="dash-map-open-hint" aria-hidden="true">🗺️ <span data-i18n="widget.map.tapHint">tap to open</span></span>' +
            '<span class="dash-map-preview-chip" aria-hidden="true">' +
              '<span class="dash-map-chip-dot"></span>' +
              '<span data-bind="map-name">--</span>' +
            '</span>' +
          '</div>' +
          '<div class="dash-map-loc" data-bind="map-name">--</div>' +
          '<div class="dash-map-coords" data-bind="map-coords">--</div>' +
          '<div class="dash-map-summary" data-bind="map-summary"></div>' +
          '<a class="dash-map-wiki-link" id="dash-map-wiki-link" target="_blank" rel="noopener noreferrer" hidden data-i18n="widget.map.learnMore">📖 Learn more</a>' +
          '<div class="dash-map-actions">' +
            '<button type="button" id="dash-map-explore-btn" class="ul-cta ul-cta--primary" data-i18n="widget.map.openMap">🗺️ Open Map</button>' +
            '<button type="button" id="dash-map-change-btn" class="dash-map-secondary" title="Change location" aria-label="Change location" data-i18n-aria-label="widget.map.changeLocationAria">✏️</button>' +
          '</div>' +
        '</div>',
        'dashboard-map-widget',
        { labelledBy: 'dash-map-title' }
      );
  })();

  // ── Helpers ──────────────────────────────────────────────────

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _readHomeCoords() {
    if (typeof window === 'undefined' || !window.globalLocationStore) return null;
    try { return window.globalLocationStore.getHomeLocationFlat(); } catch (_) { return null; }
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

  function _openSetLocation() {
    if (typeof window !== 'undefined' && window.globalShowPanel) {
      try { window.globalShowPanel('set-location'); } catch (_) {}
    }
  }

  // Open the MapPanel in the right inspector (fallback: legacy full-page panel).
  function _openMapPanel() {
    if (typeof window === 'undefined') return;
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('map');
        return;
      }
    } catch (_) {}
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('map');
    } catch (_) {}
  }

  function _fetchWikipedia(query) {
    if (!query || typeof window === 'undefined' || !window.WikiService) return Promise.resolve(null);
    return window.WikiService.getSummary(query);
  }

  function _fetchUnsplash(query) {
    if (!query) return Promise.resolve('');
    if (typeof window === 'undefined' || typeof window.cachedRpc !== 'function') {
      return Promise.resolve('');
    }
    return window.cachedRpc('searchUnsplash', query)
      .then(function (url) { return typeof url === 'string' ? url : ''; })
      .catch(function () { return ''; });
  }

  function _fetchLocationData(locationName) {
    if (!locationName) return Promise.resolve(null);
    return Promise.all([
      _fetchWikipedia(locationName),
      _fetchUnsplash(locationName)
    ]).then(function (results) {
      var wiki = results[0] || {};
      var unsplashImg = results[1] || '';
      var cacheData = {
        locationName: locationName,
        wikiSummary: wiki.summary || '',
        wikiThumbnail: wiki.thumbnail || '',
        wikiUrl: wiki.url || '',
        unsplashImage: unsplashImg,
        fetchedAt: Date.now()
      };
      _writeCache(cacheData);
      return cacheData;
    });
  }

  // ── Mini map ─────────────────────────────────────────────────

  function _bootMiniMap(containerEl, lat, lon, name) {
    if (!containerEl || typeof window === 'undefined') return;
    if (!window.mapLeaflet || typeof window.mapLeaflet.ensureLeaflet !== 'function') return;

    // Clean up any previous map instance on this container
    try {
      if (containerEl._leaflet_map) {
        containerEl._leaflet_map.remove();
        containerEl._leaflet_map = null;
      }
    } catch (_) {}

    window.mapLeaflet.ensureLeaflet().then(function (L) {
      if (!containerEl.isConnected) return;
      try {
        var map = L.map(containerEl, {
          center: [lat, lon],
          zoom: 13,
          zoomControl: false,
          attributionControl: false,
          dragging: false,
          scrollWheelZoom: false,
          doubleClickZoom: false,
          touchZoom: false,
          keyboard: false
        });

        var tileUrl = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
        L.tileLayer(tileUrl, { maxZoom: 19, subdomains: 'abcd' }).addTo(map);

        var letter = (name && String(name).trim()) ? String(name).charAt(0).toUpperCase() : '📍';
        var markerHtml = '<div class="dash-map-pin" aria-hidden="true">' + _esc(letter) + '</div>';

        var icon = L.divIcon({
          html: markerHtml,
          className: '',
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        });

        L.marker([lat, lon], { icon: icon, interactive: false }).addTo(map);
        containerEl._leaflet_map = map;
      } catch (_) {}
    }).catch(function () {
      // Leaflet failed to load — leave the dark preview background
    });
  }

  // ── Render helpers ───────────────────────────────────────────

  function setText(slotEl, bind, val) {
    var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
    for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
  }

  function _renderPopulated(slotEl, name, lat, lon, cache, loading, error) {
    slotEl.innerHTML = POPULATED_TEMPLATE;
    setText(slotEl, 'map-name', name);
    setText(slotEl, 'map-coords', lat.toFixed(4) + '°, ' + lon.toFixed(4) + '°');

    var summaryEl = slotEl.querySelector('[data-bind="map-summary"]');
    if (summaryEl) {
      if (loading) {
        summaryEl.textContent = 'Loading location info…';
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

    // Wikipedia link — only when a URL is available from cache
    var wikiLink = slotEl.querySelector('#dash-map-wiki-link');
    if (wikiLink) {
      if (cache && cache.wikiUrl) {
        wikiLink.href = cache.wikiUrl;
        wikiLink.hidden = false;
      } else {
        wikiLink.hidden = true;
      }
    }

    var previewEl = slotEl.querySelector('#dash-map-preview');
    if (previewEl && !loading) {
      _bootMiniMap(previewEl, lat, lon, name);
      previewEl.addEventListener('click', function (ev) {
        ev.stopPropagation();
        _openMapPanel();
      });
      previewEl.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          _openMapPanel();
        }
      });
    }

    var exploreBtn = slotEl.querySelector('#dash-map-explore-btn');
    if (exploreBtn) exploreBtn.addEventListener('click', _openMapPanel);

    var changeBtn = slotEl.querySelector('#dash-map-change-btn');
    if (changeBtn) changeBtn.addEventListener('click', _openSetLocation);
  }

  // ── Mount ────────────────────────────────────────────────────

  function mountMapWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var home = _readHomeCoords();
    var coords = home ? { lat: home.lat, lon: home.lon } : null;
    var name = home ? (home.name || '') : '';

    if (!coords || !name) {
      slotEl.innerHTML = EMPTY_TEMPLATE;
      var setBtn = slotEl.querySelector('#dash-map-set-btn');
      if (setBtn) setBtn.addEventListener('click', _openSetLocation);
      return;
    }

    var lat = coords.lat;
    var lon = coords.lon;
    var cache = _readCache();
    var needsFetch = !cache || cache.locationName !== name;

    _renderPopulated(slotEl, name, lat, lon, cache, needsFetch && !cache, null);

    if (needsFetch) {
      if (!slotEl._dashMapFetchId) slotEl._dashMapFetchId = 0;
      var thisFetch = ++slotEl._dashMapFetchId;

      _fetchLocationData(name)
        .then(function (freshCache) {
          if (!slotEl || !slotEl.parentNode) return;
          if (slotEl._dashMapFetchId !== thisFetch) return;
          _renderPopulated(slotEl, name, lat, lon, freshCache, false, null);
        })
        .catch(function () {
          if (!slotEl || !slotEl.parentNode) return;
          if (slotEl._dashMapFetchId !== thisFetch) return;
          _renderPopulated(slotEl, name, lat, lon, cache, false, 'Could not load location info.');
        });
    }
  }

  function unmountMapWidget(slotEl) {
    if (!slotEl) return;
    try {
      var preview = slotEl.querySelector('#dash-map-preview');
      if (preview && preview._leaflet_map) {
        preview._leaflet_map.remove();
        preview._leaflet_map = null;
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
          refresh: refreshMapWidget
        });
      }
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountMapWidget, refreshMapWidget, unmountMapWidget };

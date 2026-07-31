/**
 * MapWidget.mjs — dashboard location + mini-map preview.
 * ======================================================
 *
 * Shows the user's home location with a compact Leaflet map preview,
 * Wikipedia summary, and quick actions. The mini map is rendered
 * via window.mapLeaflet.ensureLeaflet() and fits cleanly inside the
 * widget card.
 *
 * Mount contract:
 *   window.mountMapWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountMapWidget(slotEl)      → clears slot + destroys map
 *   window.refreshMapWidget(slotEl)       → clears cache + re-mounts
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var CACHE_KEY = 'user_location_info_cache';

  // ── CSS ──────────────────────────────────────────────────────

  var MAP_CSS = ''
    + '.dash-map-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.dash-map-preview{position:relative;width:100%;height:180px;border-radius:10px;overflow:hidden;border:1px solid rgba(255,255,255,0.08);background:#0b0f19;margin-bottom:8px}'
    + '.dash-map-preview .leaflet-container{background:#0b0f19!important;font-family:inherit}'
    + '.dash-map-preview .leaflet-control-zoom{display:none}'
    + '.dash-map-preview .leaflet-popup{font-family:Inter,sans-serif;font-size:11px}'
    + '.dash-map-loc{font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:2px;line-height:1.3}'
    + '.dash-map-coords{font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:6px}'
    + '.dash-map-summary{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-bottom:8px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    + '.dash-map-actions{display:flex;gap:8px}'
    + '.dash-map-actions button{height:32px;border-radius:8px;font-family:inherit;font-weight:800;font-size:10.5px;cursor:pointer;transition:all 0.15s ease;border:none;outline:none}'
    + '.dash-map-actions button:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.dash-map-primary{flex:1;background:var(--accent,#06b6d4);color:#0b0f19;box-shadow:0 2px 8px rgba(6,182,212,0.25)}'
    + '.dash-map-primary:hover{filter:brightness(1.1);transform:translateY(-1px)}'
    + '.dash-map-secondary{background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.08)}'
    + '.dash-map-secondary:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc)}'
    + '.dash-map-empty{text-align:center;padding:10px 4px 4px}'
    + '.dash-map-empty-ico{font-size:32px;margin-bottom:6px;opacity:0.9}'
    + '.widget-mini-preview .dash-map-preview{display:none}'
    + '[data-widget-state="mini"] .dash-map-preview{display:none!important}'
    + '.dash-map-mini{display:flex;align-items:center;gap:10px;padding:6px 2px 4px}'
    + '.dash-map-mini-ico{width:36px;height:36px;border-radius:8px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0}'
    + '.dash-map-mini-body{flex:1;min-width:0}'
    + '.dash-map-mini-name{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.dash-map-mini-coords{font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:700;letter-spacing:0.2px;margin-top:1px}'
    + '@media (prefers-reduced-motion:reduce){.dash-map-actions button{transition:none!important}}';

  // ── Templates ────────────────────────────────────────────────

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'My Location', null, { titleId: 'dash-map-title', i18nKey: 'widget.title.myLocation' });
    return '<style>' + MAP_CSS + '</style>'
      + window.BaseWidget.container(
        '<div class="dash-map-root">' + h +
          '<div class="dash-map-empty">' +
            '<div class="dash-map-empty-ico" aria-hidden="true">🌍</div>' +
            '<div style="font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">No location set</div>' +
            '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-bottom:10px;">Set your home base for local info and maps.</div>' +
            '<button id="dash-map-set-btn" type="button" class="dash-map-actions" style="display:inline-flex;align-items:center;justify-content:center;gap:6px;background:var(--accent,#06b6d4);color:#0b0f19;border:none;padding:7px 14px;border-radius:8px;font-family:Outfit,sans-serif;font-weight:800;font-size:10.5px;cursor:pointer;box-shadow:0 2px 8px rgba(6,182,212,0.25);">📍 Set Location</button>' +
          '</div>' +
        '</div>',
        'dashboard-map-widget empty',
        { labelledBy: 'dash-map-title' }
      );
  })();

  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'My Location', null, { titleId: 'dash-map-title' });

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
          '<div class="dash-map-preview" id="dash-map-preview"></div>' +
          '<div class="dash-map-loc" data-bind="map-name">--</div>' +
          '<div class="dash-map-coords" data-bind="map-coords">--</div>' +
          '<div class="dash-map-summary" data-bind="map-summary"></div>' +
          '<div class="dash-map-actions">' +
            '<button type="button" id="dash-map-explore-btn" class="dash-map-primary">🗺️ Explore Map</button>' +
            '<button type="button" id="dash-map-change-btn" class="dash-map-secondary" title="Change location">✏️</button>' +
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

  function _openMapPanel() {
    if (typeof window !== 'undefined' && window.globalShowPanel) {
      try { window.globalShowPanel('map'); } catch (_) {}
    }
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

        var markerHtml = '<div style="'
          + 'width:18px;height:18px;border-radius:50%;'
          + 'background:var(--accent,#06b6d4);'
          + 'border:3px solid #fff;'
          + 'box-shadow:0 2px 8px rgba(6,182,212,0.5);'
          + 'display:flex;align-items:center;justify-content:center;'
          + 'font-size:8px;color:#0b0f19;font-weight:900;'
          + 'font-family:Outfit,sans-serif;"'
          + 'aria-hidden="true">' + (name ? String(name).charAt(0).toUpperCase() : '📍') + '</div>';

        var icon = L.divIcon({
          html: markerHtml,
          className: '',
          iconSize: [18, 18],
          iconAnchor: [9, 9]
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

    var previewEl = slotEl.querySelector('#dash-map-preview');
    if (previewEl && !loading) {
      _bootMiniMap(previewEl, lat, lon, name);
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
})();

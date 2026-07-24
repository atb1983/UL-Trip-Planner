/**
 * DashboardMapWidget.mjs — compact location info card.
 * =====================================================
 *
 * Shows the user's saved location with Wikipedia summary, Unsplash photo,
 * and a quick link to the full map panel. Data is cached in localStorage
 * so it persists across sessions without re-fetching.
 *
 * Mount contract:
 *   window.mountDashboardMapWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountDashboardMapWidget(slotEl)      → clears slot
 *   window.refreshDashboardMapWidget(slotEl)       → re-mounts with fresh data
 */

(function () {
  'use strict';

  var CACHE_KEY = 'user_location_info_cache';

  // ── Empty state (no location set) ────────────────────────────────

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'My Location', null, { titleId: 'dash-map-title' });
    return window.BaseWidget.container(
      h + '<div class="widget-body" style="text-align:center;padding:8px 4px 4px;">' +
        '<div style="font-size:28px;margin-bottom:8px;opacity:0.85;">🌍</div>' +
        '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:13px;margin-bottom:4px;color:var(--text-primary,#f8fafc);">No location set</div>' +
        '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-bottom:10px;">Set your home base for local info and maps.</div>' +
        '<button id="dash-map-set-btn" type="button" class="widget-cta" style="font-size:11px;">📍 Set Location</button>' +
      '</div>',
      'dashboard-map-widget empty',
      { labelledBy: 'dash-map-title' }
    );
  })();

  // ── HELPERS ──────────────────────────────────────────────────────

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _readHomeCoords() {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      var raw = window.localStorage.getItem('user_location_coords');
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
    } catch (_) {}
    return null;
  }

  function _readHomeName() {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    try {
      var n = String(window.localStorage.getItem('user_location_name') || '').trim();
      return n;
    } catch (_) { return ''; }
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

  /**
   * Fetch Wikipedia summary via the REST API (CORS-supported).
   * Falls back gracefully on failure.
   * @param {string} query — location name to search for
   * @returns {Promise<{summary: string, thumbnail: string, url: string}|null>}
   */
  function _fetchWikipedia(query) {
    if (!query || typeof query !== 'string') return Promise.resolve(null);
    var encoded = encodeURIComponent(query.replace(/\s+/g, '_'));
    var url = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + encoded;

    return fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!data || data.type === 'disambiguation' || !data.extract) return null;
        return {
          summary: data.extract || '',
          thumbnail: (data.thumbnail && data.thumbnail.source) || '',
          url: (data.content_urls && data.content_urls.desktop && data.content_urls.desktop.page) || ''
        };
      })
      .catch(function () { return null; });
  }

  /**
   * Fetch Unsplash image via RPC.
   * @param {string} query — location name
   * @returns {Promise<string>} — image URL or empty string
   */
  function _fetchUnsplash(query) {
    if (!query || typeof window === 'undefined' || typeof window.API !== 'object' ||
        typeof window.API.rpc !== 'function') {
      return Promise.resolve('');
    }
    return window.API.rpc('searchUnsplash', query)
      .then(function (url) { return typeof url === 'string' ? url : ''; })
      .catch(function () { return ''; });
  }

  /**
   * Fetch fresh location data (Wikipedia + Unsplash) and cache it.
   * @param {string} locationName
   * @returns {Promise<Object>} — cache-compatible data object
   */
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

  /**
   * Build the populated widget HTML.
   * @param {string} name — location name
   * @param {number} lat
   * @param {number} lon
   * @param {Object|null} cache — cached Wikipedia/Unsplash data, or null
   * @param {boolean} loading — true while fetching
   * @param {string|null} error — error message if fetch failed
   * @returns {string} HTML
   */
  function _buildPopulatedHtml(name, lat, lon, cache, loading, error) {
    var coordsStr = lat.toFixed(2) + '\u00B0, ' + lon.toFixed(2) + '\u00B0';
    var metaHtml = '<span class="w-meta" style="font-size:10px;background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);border-radius:12px;padding:2px 8px;border:1px solid rgba(6,182,212,0.25);">' + _esc(coordsStr) + '</span>';

    var h = window.BaseWidget.header('\uD83D\uDCCD', _esc(name), null, {
      titleId: 'dash-map-title',
      metaHtml: metaHtml
    });

    var body = '<div class="widget-body" style="padding:2px 0 4px;">';

    // ── Wikipedia summary ──
    if (loading) {
      body += '<div style="display:flex;align-items:center;gap:10px;padding:6px 0;min-height:44px;">' +
        '<div style="width:48px;height:48px;flex-shrink:0;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.06);display:flex;align-items:center;justify-content:center;font-size:18px;">\u23F3</div>' +
        '<div style="flex:1;min-width:0;"><div style="font-size:10px;color:var(--text-tertiary,#64748b);line-height:1.35;">Loading location info\u2026</div></div>' +
      '</div>';
    } else if (error) {
      body += '<div style="display:flex;align-items:center;gap:10px;padding:6px 0;">' +
        '<div style="width:48px;height:48px;flex-shrink:0;border-radius:8px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.15);display:flex;align-items:center;justify-content:center;font-size:18px;">\uD83D\uDD0D</div>' +
        '<div style="flex:1;min-width:0;"><div style="font-size:10px;color:var(--text-tertiary,#64748b);line-height:1.35;">' + _esc(error) + '</div></div>' +
      '</div>';
    } else if (cache && (cache.wikiSummary || cache.wikiThumbnail || cache.unsplashImage)) {
      // Location info row: thumbnail + summary
      if (cache.unsplashImage || cache.wikiThumbnail) {
        var imgUrl = cache.unsplashImage || cache.wikiThumbnail;
        body += '<div style="display:flex;align-items:flex-start;gap:10px;padding:4px 0;">';
        body += '<div style="width:56px;height:56px;flex-shrink:0;border-radius:8px;overflow:hidden;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.03);">' +
          '<img src="' + _esc(imgUrl) + '" alt="" class="dash-map-img" style="width:100%;height:100%;object-fit:cover;display:block;" loading="lazy">' +
        '</div>';
        if (cache.wikiSummary) {
          var summary = cache.wikiSummary;
          if (summary.length > 200) summary = summary.substring(0, 200).replace(/\s+\S*$/, '') + '\u2026';
          body += '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.45;">' + _esc(summary) + '</div>' +
            (cache.wikiUrl ? '<a href="' + _esc(cache.wikiUrl) + '" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:3px;margin-top:4px;font-size:9px;font-weight:700;color:var(--accent,#06b6d4);text-decoration:none;">\uD83D\uDD17 Wikipedia <span style="font-size:8px;">\u2197</span></a>' : '') +
          '</div>';
        }
        body += '</div>';
      } else if (cache.wikiSummary) {
        var summary2 = cache.wikiSummary;
        if (summary2.length > 200) summary2 = summary2.substring(0, 200).replace(/\s+\S*$/, '') + '\u2026';
        body += '<div style="padding:4px 0;">' +
          '<div style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45;">' + _esc(summary2) + '</div>' +
          (cache.wikiUrl ? '<a href="' + _esc(cache.wikiUrl) + '" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:3px;margin-top:4px;font-size:9px;font-weight:700;color:var(--accent,#06b6d4);text-decoration:none;">\uD83D\uDD17 Read on Wikipedia <span style="font-size:8px;">\u2197</span></a>' : '') +
        '</div>';
      } else {
        body += '<div style="padding:4px 0;font-size:10.5px;color:var(--text-tertiary,#64748b);">No location details available.</div>';
      }
    } else {
      // No cache and not loading yet — placeholder
      body += '<div style="padding:4px 0;font-size:10.5px;color:var(--text-tertiary,#64748b);font-style:italic;">Location info will appear here.</div>';
    }

    // Separator
    body += '<hr style="border:none;border-top:1px solid rgba(255,255,255,0.06);margin:8px 0 6px;">';

    // CTA row
    body += '<div style="display:flex;gap:8px;">' +
      '<button type="button" id="dash-map-explore-btn" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;background:var(--accent,#06b6d4);color:#0b0f19;border:none;padding:7px 0;border-radius:8px;font-family:\'Outfit\',sans-serif;font-weight:800;font-size:10.5px;cursor:pointer;line-height:1;box-shadow:0 2px 8px rgba(6,182,212,0.25);transition:all 0.15s ease;">\uD83D\uDDFA\uFE0F Explore Map <span style="font-size:9px;">\u29D6</span></button>' +
      '<button type="button" id="dash-map-change-btn" style="display:inline-flex;align-items:center;justify-content:center;gap:4px;background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.08);padding:7px 10px;border-radius:8px;font-family:inherit;font-weight:700;font-size:10px;cursor:pointer;line-height:1;transition:all 0.15s ease;" title="Change location">\uD83D\uDCCD</button>' +
    '</div>';

    body += '</div>';

    return window.BaseWidget.container(h + body, 'dashboard-map-widget', {
      labelledBy: 'dash-map-title'
    });
  }

  // ── MOUNT ────────────────────────────────────────────────────────

  function mountDashboardMapWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var coords = _readHomeCoords();
    var name = _readHomeName();

    // ── Empty state ──
    if (!coords || !name) {
      slotEl.innerHTML = EMPTY_TEMPLATE;
      var setBtn = slotEl.querySelector('#dash-map-set-btn');
      if (setBtn) {
        setBtn.addEventListener('click', _openSetLocation);
      }
      return;
    }

    var lat = coords.lat;
    var lon = coords.lon;
    var cache = _readCache();
    var needsFetch = !cache || cache.locationName !== name;

    // Render immediately with cache if available
    slotEl.innerHTML = _buildPopulatedHtml(name, lat, lon, cache, needsFetch && !cache, null);

    // Wire buttons
    var exploreBtn = slotEl.querySelector('#dash-map-explore-btn');
    if (exploreBtn) exploreBtn.addEventListener('click', _openMapPanel);

    var changeBtn = slotEl.querySelector('#dash-map-change-btn');
    if (changeBtn) changeBtn.addEventListener('click', _openSetLocation);

    // ── Fetch fresh data if needed ──
    if (needsFetch) {
      // Race-condition guard: track the latest fetch so a stale promise
      // doesn't overwrite content from a subsequent re-mount.
      if (!slotEl._dashMapFetchId) slotEl._dashMapFetchId = 0;
      var thisFetch = ++slotEl._dashMapFetchId;

      var loadingEl = slotEl.querySelector('.widget-body');
      if (loadingEl) {
        // Show loading state
        slotEl.innerHTML = _buildPopulatedHtml(name, lat, lon, null, true, null);
        // Re-wire buttons after re-render
        var el2 = slotEl.querySelector('#dash-map-explore-btn');
        if (el2) el2.addEventListener('click', _openMapPanel);
        var ch2 = slotEl.querySelector('#dash-map-change-btn');
        if (ch2) ch2.addEventListener('click', _openSetLocation);
      }

      _fetchLocationData(name)
        .then(function (freshCache) {
          if (!slotEl || !slotEl.parentNode) return; // Widget was unmounted
          if (slotEl._dashMapFetchId !== thisFetch) return; // Stale fetch
          slotEl.innerHTML = _buildPopulatedHtml(name, lat, lon, freshCache, false, null);
          // Wire img error handler for broken Unsplash/Wikipedia images
          var img = slotEl.querySelector('.dash-map-img');
          if (img) {
            img.addEventListener('error', function () { this.style.display = 'none'; });
          }
          var el3 = slotEl.querySelector('#dash-map-explore-btn');
          if (el3) el3.addEventListener('click', _openMapPanel);
          var ch3 = slotEl.querySelector('#dash-map-change-btn');
          if (ch3) ch3.addEventListener('click', _openSetLocation);
        })
        .catch(function (err) {
          if (!slotEl || !slotEl.parentNode) return;
          if (slotEl._dashMapFetchId !== thisFetch) return; // Stale fetch
          // Show error state but keep old cache if any
          slotEl.innerHTML = _buildPopulatedHtml(name, lat, lon, cache, false, 'Could not load location info.');
          var el4 = slotEl.querySelector('#dash-map-explore-btn');
          if (el4) el4.addEventListener('click', _openMapPanel);
          var ch4 = slotEl.querySelector('#dash-map-change-btn');
          if (ch4) ch4.addEventListener('click', _openSetLocation);
        });
    } else {
      // Wire img error handler for cached images
      var imgCached = slotEl.querySelector('.dash-map-img');
      if (imgCached) {
        imgCached.addEventListener('error', function () { this.style.display = 'none'; });
      }
    }
  }

  function unmountDashboardMapWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshDashboardMapWidget(slotEl, props) {
    // Clear cache so fresh data is fetched
    _clearCache();
    mountDashboardMapWidget(slotEl, props);
  }

  // ── REGISTER ─────────────────────────────────────────────────────

  if (typeof window !== 'undefined') {
    window.mountDashboardMapWidget = mountDashboardMapWidget;
    window.unmountDashboardMapWidget = unmountDashboardMapWidget;
    window.refreshDashboardMapWidget = refreshDashboardMapWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('DashboardMap', {
        mount: mountDashboardMapWidget,
        unmount: unmountDashboardMapWidget,
        refresh: refreshDashboardMapWidget
      });
    }
  }
})();

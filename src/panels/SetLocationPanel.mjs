/**
 * SetLocationPanel — inspector-slot adapter for Set Location.
 * ======================================================================
 *
 * THIN ADAPTER: the full picker surface (status card, smart input with
 * validation, recent & suggested chips, map preview, footer action) is
 * owned by the canonical shared component SetLocationPicker
 * (src/components/SetLocationPicker.mjs → window.globalGetSetLocationPickerHtml
 * / globalInitSetLocationPicker). This panel composes that component for
 * the set-home context: it passes the home-location title/icon, no extra
 * fields slot, and an onApply that persists the picked location as the
 * user's home base.
 *
 * Resolution paths (owned by the component):
 *   • GPS button: browser geolocation → reverse geocode → canonical name
 *   • Map button: map picker → reverse geocode center → canonical name
 *   • Name input: forward geocode via validateLocation RPC
 *   • Coordinates: typed "lat, lon" accepted directly
 *
 * This adapter keeps ONLY the panel-owned concerns:
 *   • _readHome/_writeHome — canonical home persistence
 *   • globalOpenSetLocationSubpanel — the shared open + poll contract
 *     every panel uses (Discovery ×3, Skytime, Lunar, Favourites)
 *   • store subscription → remount when home changes
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try {
        var v = window.globalT(key);
        if (v) return v;
      } catch (_) { /* fall through */ }
    }
    return fallback;
  }

  function _readHome() {
    var out = { lat: null, lon: null, name: '', elevation: null };
    if (typeof window === 'undefined' || !window.localStorage) return out;
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          out.lat = coord.lat; out.lon = coord.lon;
          if (typeof coord.elevation === 'number' && Number.isFinite(coord.elevation)) out.elevation = coord.elevation;
        }
      }
      var nameRaw = window.localStorage.getItem('user_location_name');
      if (nameRaw) out.name = String(nameRaw);
      if (out.lat !== null && out.lon !== null && out.name) return out;
    } catch (_) { /* fall through */ }
    if (out.lat === null) {
      try {
        var locRaw = window.localStorage.getItem('td_home_location');
        if (locRaw) {
          var loc = JSON.parse(locRaw);
          if (loc && typeof loc.lat === 'number') {
            out.lat = loc.lat; out.lon = loc.lon || null;
            if (!out.name) out.name = loc.city || loc.name || '';
          }
        }
      } catch (_) { /* swallow */ }
    }
    return out;
  }

  function _writeHome(lat, lon, name) {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      var coords = { lat: lat, lon: lon };
      if (arguments.length > 3 && typeof arguments[3] === 'number' && Number.isFinite(arguments[3])) coords.elevation = arguments[3];
      window.localStorage.setItem('user_location_coords', JSON.stringify(coords));
      if (name) window.localStorage.setItem('user_location_name', name);
    } catch (_) {}
  }

  // Clear the home base (user request: the picker's ✕ with confirmation
  // dialog). Removes every canonical + legacy home key and broadcasts
  // location:changed so the panel, topbar badge and widgets refresh.
  function _clearHome() {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      window.localStorage.removeItem('user_location_coords');
      window.localStorage.removeItem('user_location_name');
      window.localStorage.removeItem('td_home_location');
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.globalAppEventBus &&
          typeof window.globalAppEventBus.emit === 'function') {
        window.globalAppEventBus.emit('location:changed', { coords: null, name: '' });
      }
    } catch (_) { /* best-effort */ }
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new Event('homeLocationChanged'));
      }
    } catch (_) { /* best-effort */ }
  }

  function _getContentHtml(hasLocation, home) {
    if (typeof window === 'undefined' || typeof window.globalGetSetLocationPickerHtml !== 'function') {
      return '<div class="sl-root"><div class="sl-root-inner"></div></div>';
    }
    return window.globalGetSetLocationPickerHtml({
      prefix: 'setloc',
      hasLocation: hasLocation,
      home: home,
      statusHint: hasLocation ? _t('setlocation.sourceLocal', 'Source: saved on this device · precision: coordinate') : _t('setlocation.sourceManual', 'Manual coordinates remain available offline'),
      // The inspector subpanel already owns the title chrome
      // ("Set Home Location" via openSubPanel); the component's default
      // structured header ("Set Location / Home base configuration") is
      // redundant here — drop it (user request).
      showHeader: false
    });
  }

  var _unsub = function() {};
  var _pickerApi = null;

  function mount(slotEl, props) {
    if (!slotEl) return;
    _unsub();
    if (_pickerApi && typeof _pickerApi.destroy === 'function') {
      try { _pickerApi.destroy(); } catch (_) {}
      _pickerApi = null;
    }
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(slotEl); } catch (_) {}
    }

    var home = _readHome();
    var hasLocation = home.lat !== null;

    slotEl.innerHTML = _getContentHtml(hasLocation, home);

    // Wire the canonical shared picker surface.
    if (typeof window !== 'undefined' && typeof window.globalInitSetLocationPicker === 'function') {
      _pickerApi = window.globalInitSetLocationPicker('setloc', {
        onApply: function (value) {
          if (!value || value.lat == null || value.lon == null) return;
          _writeHome(value.lat, value.lon, value.name, value.elevation);
          if (typeof window.globalLocationStore === 'object'
            && typeof window.globalLocationStore.setHomeLocation === 'function') {
            window.globalLocationStore.setHomeLocation({ lat: value.lat, lon: value.lon }, value.name);
          }
          if (typeof globalShowToast === 'function') {
            globalShowToast('✓ ' + (value.name || 'Saved'), 'success');
          }
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new Event('homeLocationChanged'));
          }
        },
        onClear: function () {
          _clearHome();
          if (typeof globalShowToast === 'function') {
            globalShowToast('✕ ' + _t('setlocation.clearedToast', 'Location cleared'), 'info');
          }
        }
      }, {
        initial: { name: home.name, lat: home.lat, lon: home.lon, elevation: home.elevation },
        exitEditOnApply: hasLocation
      });
    }

    // Subscribe to location store changes
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _unsub = window.globalLocationStore.onChange(function() {
        if (slotEl && slotEl.parentNode) mount(slotEl, props);
      });
    }
  }

  function unmount() {
    _unsub();
    _unsub = function() {};
    if (_pickerApi && typeof _pickerApi.destroy === 'function') {
      try { _pickerApi.destroy(); } catch (_) {}
      _pickerApi = null;
    }
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(document.getElementById('shell-inspector')); } catch (_) {}
    }
  }

  // ── Canonical opener (shared by every panel) ───────────────────────
  // globalOpenSetLocationSubpanel(opts) standardizes how the location
  // picker is opened AND how panels stay in sync when the user saves a
  // new home. The picker itself is the canonical component; this only
  // standardizes the open + poll choreography. Consumers:
  //   Discovery ×3, Skytime, Lunar, Favourites (set home).
  //   opts.title / opts.icon   → subpanel title/icon (defaults below)
  //   opts.props               → passthrough to the panel (reserved for
  //                              future contextual options; set-home
  //                              flows pass none)
  //   opts.onHomeChange        → called after the user saves a new home
  //                              (starts the 500ms poll)
  // returns a stop() function to cancel the poll early (call on unmount).
  function globalOpenSetLocationSubpanel(opts) {
    opts = opts || {};
    var inspector = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (!inspector || typeof inspector.openSubPanel !== 'function') {
      return function () {};
    }
    inspector.openSubPanel('set-location', {
      title: opts.title || 'Set Home Location',
      icon: opts.icon || '📍',
      props: opts.props || {}
    });
    var timer = null;
    function stop() {
      if (timer) { clearInterval(timer); timer = null; }
    }
    if (typeof opts.onHomeChange === 'function') {
      // Poll _readHome() (the same canonical read the panel itself uses)
      // to detect a saved home; stop on change or when the subpanel
      // closes. Add mode passes no onHomeChange, so no poll is started.
      var prevHome = JSON.stringify(_readHome());
      timer = setInterval(function () {
        var curHome = JSON.stringify(_readHome());
        if (curHome !== prevHome) {
          stop();
          opts.onHomeChange();
          return;
        }
        if (typeof document !== 'undefined' && !document.querySelector('[data-subpanel="set-location"]')) {
          stop();
        }
      }, 500);
    }
    return stop;
  }

  // ── One owner, two surfaces ──────────────────────────────────────────
  // `viewOnly` selects the read-only place view below instead of the home-base
  // editor. It is set by the Active Trip's home-base card (which names the
  // trip's CURRENT waypoint, so the editor would describe a different place);
  // every other caller keeps the editor it has always opened. Both ids are
  // registered to this one object so the module stays the single owner and no
  // second `window.*` panel global is introduced.
  var SetLocationPanel = {
    mount: function(slotEl, props) {
      if (props && props.viewOnly) return mountPlaceDetails(slotEl, props);
      return mount(slotEl, props);
    },
    unmount: function(slotEl) {
      // Either surface may have embedded the shared inline map modal — hand it
      // back before clearing, then run the picker's own teardown (a no-op when
      // the read-only view was showing).
      unmountPlaceDetails(slotEl);
      return unmount();
    },
    refresh: function(slotEl, props) { return SetLocationPanel.mount(slotEl, props); },
    getContent: function(props) {
      if (props && props.viewOnly) return _placeDetailsHtml(_resolvePlacePh(props));
      var home = _readHome();
      return _getContentHtml(home.lat !== null, home);
    }
  };

  // ── Read-only place details ('place-details') ─────────────────────────
  // Owner of the LOOK-AT-A-PLACE surface, as opposed to the set-home EDITOR
  // above. The Active Trip's home-base card names the trip's CURRENT
  // waypoint, so opening a "Set Home Location" editor from it was incoherent;
  // the AT mount opens this instead.
  //
  // Nothing is fetched here: the widget that opened the panel already resolved
  // the place, and it passes what it has. When it has nothing, the saved home
  // + its wiki cache stand in, and the matching favourite supplies the photo,
  // the extract and the notes the user wrote. Only blocks with real content
  // render, and the extract appears ONCE (a favourite's description is itself
  // seeded from the Wikipedia summary, so rendering both would duplicate it).
  //
  // Styling note: sibling AT inspector panels (MapFullWidget) paint with inline
  // `style=` attributes rather than a panel stylesheet; this follows that
  // convention instead of introducing a new CSS pipeline entry.
  function _escPh(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** http(s)-only image/link URLs — other schemes never reach src/href. */
  function _safeUrlPh(u) {
    var s = String(u == null ? '' : u).trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  /** Normalized name key — the same shape used to pair places across surfaces. */
  function _nameKeyPh(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function _readPlacesPh() {
    // The canonical store wins, but an EMPTY store falls through to the raw
    // key rather than short-circuiting: the store can still be unhydrated when
    // this panel opens, and a lookup that finds the saved place there is
    // strictly better than showing nothing.
    try {
      if (typeof window !== 'undefined' && window.appDataStore
          && typeof window.appDataStore.getFavourites === 'function') {
        var favs = window.appDataStore.getFavourites();
        if (Array.isArray(favs) && favs.length) return favs;
      }
    } catch (_) { /* fall through to the raw key */ }
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_favourite_places');
      if (raw) { var p = JSON.parse(raw); if (Array.isArray(p)) return p; }
    } catch (_) { /* treat as none saved */ }
    return [];
  }

  /** The saved favourite describing `name` — exact normalized match only. */
  function _matchPlacePh(name) {
    var key = _nameKeyPh(name);
    if (!key) return null;
    var places = _readPlacesPh();
    for (var i = 0; i < places.length; i++) {
      var p = places[i] || {};
      if (_nameKeyPh(p.name || p.title) === key) return p;
    }
    return null;
  }

  /** The language the article should be read in (same rule the AT uses). */
  function _placeWikiLangPh() {
    try {
      var stored = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem('td_locale') : '';
      if (stored && /^[a-z]{2}$/i.test(String(stored))) return String(stored).toLowerCase();
    } catch (_) { /* default to English */ }
    return 'en';
  }

  /** The summary this device ALREADY holds for `name`, shaped like the panel's
   *  wiki prop — or null. WikiService caches for 24h and mirrors to storage, so
   *  a place looked at once (from any surface) paints its extract on the first
   *  frame instead of waiting on a lookup the device already answered. */
  function _wikiCachedPh(name) {
    try {
      var wiki = (typeof window !== 'undefined') ? window.WikiService : null;
      if (!wiki || typeof wiki.getCachedSummary !== 'function') return null;
      var data = wiki.getCachedSummary(name, _placeWikiLangPh());
      if (!data) return null;
      var out = {
        wikiSummary: data.summary || '',
        wikiThumbnail: data.thumbnail || '',
        wikiUrl: data.url || ''
      };
      if (!out.wikiSummary && !out.wikiThumbnail && !out.wikiUrl) return null;
      return out;
    } catch (_) { return null; }
  }

  /** The home card's cached wiki entry, when it describes this place. */
  function _readCachedWikiPh(name) {
    try {
      var raw = window.localStorage && window.localStorage.getItem('user_location_info_cache');
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (c && _nameKeyPh(c.locationName) === _nameKeyPh(name)) return c;
    } catch (_) { /* no cache is a valid state */ }
    return null;
  }

  function _mapPluginOnPh() {
    try {
      if (typeof window.globalIsPluginEnabled === 'function') return window.globalIsPluginEnabled('map') !== false;
    } catch (_) { /* assume on */ }
    return true;
  }

  function _placeDetailsHtml(place) {
    if (!place.name) {
      return '<div style="padding:16px;font-family:Inter,sans-serif;color:var(--text-secondary,#94a3b8);font-size:12px;">'
        + _escPh(_t('placeDetails.empty', 'No location to show yet. Set a home base or start a trip with a route.'))
        + '</div>';
    }

    var S = (typeof window !== 'undefined' && window._sharedPanel) ? window._sharedPanel : null;
    var heroHtml = '';
    if (place.photo) {
      heroHtml = '<div class="panel-loc-preview fav-v2-loc-preview-has-img location-detail-hero" style="background-image:url(\'' + _escPh(place.photo) + '\');background-size:cover;background-position:center;height:140px;margin-bottom:0">' +
        (place.category ? '<div class="panel-loc-badge">' + _escPh(place.category) + '</div>' : '') +
      '</div>';
    } else {
      var ico = '📍';
      heroHtml = '<div class="panel-loc-preview location-detail-hero" style="background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(59,130,246,0.10));height:120px;margin-bottom:0">' +
        '<span>' + ico + '</span>' +
        (place.category ? '<div class="panel-loc-badge">' + _escPh(place.category) + '</div>' : '') +
      '</div>';
    }

    var stats = [];
    if (place.coordText) {
      stats.push({ value: place.coordText, label: _t('panel.favourites.detailCoords', 'Coordinates'), valueClass: 'fav-v2-detail-stat-v--coords' });
    }
    if (place.category) {
      stats.push({ value: place.category, label: _t('panel.discovery.colCategory', 'Category') });
    }

    var mapHtml = (place.hasCoords && place.mapEnabled) ? _placeMapPreviewHostHtml() : null;
    // Wrap canonical host in expected preview wrapper for consistent styling? buildLocationDetail can take mapPreviewHtml as inner host.
    // We pass inner host; builder wraps with .fav-v2-detail-map-preview + overlay when mapPreviewHtml != null.
    // Our _placeMapPreviewHostHtml returns the mp-cond-map host; keep it.
    var mapPreviewId = 'place-detail-map-preview';
    var mapAria = _t('placeDetails.locationPreview', 'Location preview') + ': ' + place.name;

    var detailOpts = {
      name: place.name,
      icon: '📍',
      categoryLabel: place.category || '',
      heroHtml: heroHtml,
      stats: stats,
      mapPreviewHtml: mapHtml,
      mapPreviewId: mapPreviewId,
      mapAriaLabel: mapAria,
      mapHintLabel: _t('placeDetails.locationPreview', 'Location preview'),
      wikipediaUrl: place.wikipediaUrl || '',
      wikipediaLabel: _t('placeDetails.openWikipedia', 'Wikipedia') + ': ' + place.name,
      description: place.extract || '',
      notes: place.notes || '',
      notesLabel: _t('placeDetails.notes', 'Notes'),
      notesEmpty: '',
      actionsHtml: ''
    };

    if (S && typeof S.buildLocationDetail === 'function') {
      var html = S.buildLocationDetail(detailOpts);
      // Omit notes block entirely when empty for this read-only view
      if (!place.notes) {
        html = html.replace(/<div class="fav-v2-detail-notes location-detail-notes"><p><strong>[^<]*:<\/strong>\s*<\/p><\/div>/, '');
        html = html.replace(/<div class="fav-v2-detail-notes location-detail-notes"><p><strong>[^<]*:<\/strong> <\/p><\/div>/, '');
      }
      return html;
    }

    // Fallback (no shared builder): minimal readable output preserving key content
    var fb = '<div class="fav-v2-detail location-detail" style="padding:14px;display:flex;flex-direction:column;gap:10px;">' +
      heroHtml +
      '<div class="fav-v2-detail-header"><div class="fav-v2-detail-ico">📍</div><div><div class="fav-v2-detail-title">' + _escPh(place.name) + '</div>' +
      (place.category ? '<div class="fav-v2-detail-loc">📍 ' + _escPh(place.category) + '</div>' : '') + '</div></div>';
    if (stats.length) {
      fb += '<div class="fav-v2-detail-stats">';
      for (var i = 0; i < stats.length; i++) fb += '<div class="fav-v2-detail-stat"><div class="fav-v2-detail-stat-v' + (stats[i].valueClass ? ' ' + stats[i].valueClass : '') + '">' + _escPh(stats[i].value) + '</div><div class="fav-v2-detail-stat-l">' + _escPh(stats[i].label) + '</div></div>';
      fb += '</div>';
    }
    if (mapHtml) fb += '<div class="fav-v2-detail-map-preview location-detail-map-preview" id="place-detail-map-preview">' + mapHtml + '</div>';
    if (place.wikipediaUrl) fb += '<a href="' + _escPh(place.wikipediaUrl) + '" target="_blank" rel="noopener noreferrer" class="fav-v2-detail-wiki-link">📖 ' + _escPh(_t('placeDetails.openWikipedia', 'Wikipedia') + ': ' + place.name) + '</a>';
    if (place.extract) fb += '<div class="fav-v2-detail-description"><p>' + _escPh(place.extract) + '</p></div>';
    if (place.notes) fb += '<div class="fav-v2-detail-notes"><p><strong>' + _escPh(_t('placeDetails.notes', 'Notes')) + ':</strong> ' + _escPh(place.notes) + '</p></div>';
    fb += '</div>';
    return fb;
  }

  /** Collect every field the read-only card can render, from props then storage. */
  function _resolvePlacePh(props) {
    props = props || {};
    var home = _readHome();
    var name = props.name || home.name || '';
    var lat = (typeof props.lat === 'number') ? props.lat : home.lat;
    var lon = (typeof props.lon === 'number') ? props.lon : home.lon;
    var hasCoords = (typeof lat === 'number' && typeof lon === 'number');

    var wiki = props.wiki || null;
    if (!wiki || (!wiki.wikiSummary && !wiki.wikiThumbnail && !wiki.wikiUrl)) {
      // Order: the caller's payload, then the home card's own cache, then the
      // service cache this device already holds for the place (from any
      // surface — the picker's info card, the map widget, a previous visit).
      wiki = _readCachedWikiPh(name) || _wikiCachedPh(name) || wiki || {};
    }
    var fav = _matchPlacePh(name) || {};

    return {
      name: name,
      lat: hasCoords ? lat : null,
      lon: hasCoords ? lon : null,
      hasCoords: hasCoords,
      coordText: hasCoords ? lat.toFixed(4) + ', ' + lon.toFixed(4) : '',
      category: fav.category || '',
      // The user's own photo wins over the Wikipedia thumbnail.
      photo: _safeUrlPh(fav.image || fav.imgUrl) || _safeUrlPh(wiki.wikiThumbnail),
      photoAlt: name,
      // One extract only: a favourite's description is seeded FROM the
      // Wikipedia summary, so preferring the live lookup and falling back to
      // the stored copy avoids printing the same paragraph twice.
      extract: String(wiki.wikiSummary || fav.description || '').trim(),
      wikipediaUrl: _safeUrlPh(fav.wikipedia) || _safeUrlPh(wiki.wikiUrl),
      notes: String(fav.notes || '').trim(),
      mapEnabled: !!_mapPluginOnPh()
    };
  }

  /** The canonical compact preview host (mapLeaflet.mapPreviewHtml). Empty
   *  string when the shared map module is absent — a degraded env loses the
   *  thumbnail rather than getting a bespoke host that defeats every
   *  inline-chrome rule (the #pd-map regression). */
  function _placeMapPreviewHostHtml() {
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    if (!ml || typeof ml.mapPreviewHtml !== 'function') return '';
    // One PLACE, not a route: the host is named as a location preview (the
    // shared boot draws the canonical location pin there) so the thumbnail can
    // never read as a route view. This panel keeps its own `placeDetails.*`
    // namespace for its copy.
    return ml.mapPreviewHtml({
      ariaLabel: _t('placeDetails.locationPreview', 'Location preview'),
      style: 'margin-bottom:10px;'
    });
  }

  function _bootPlaceMapPh(slotEl, place) {
    if (!slotEl || !place.hasCoords || !place.mapEnabled) return;
    if (typeof window === 'undefined' || !window.mapLeaflet
        || typeof window.mapLeaflet.bootMapPreview !== 'function') return;
    // Scoped to THIS slot: the page legitimately holds several
    // #map-inline-container hosts (MapPanel, SavedRoutes, the picker), and
    // the shared boot must mount into ours, never a hidden sibling.
    // Canonical location-detail map preview may wrap the host.
    var container = slotEl.querySelector('#place-detail-map-preview #map-inline-container')
      || slotEl.querySelector('.location-detail-map-preview #map-inline-container')
      || slotEl.querySelector('#map-inline-container');
    if (!container || !container.isConnected) return;
    try {
      window.mapLeaflet.bootMapPreview({
        home: { lat: place.lat, lon: place.lon, name: place.name },
        container: container,
        cancelCheck: function () { return !container || !container.isConnected; }
      });
    } catch (_) { /* the preview is best-effort — coordinates are already shown */ }
  }

  function mountPlaceDetails(slotEl, props) {
    if (!slotEl) return;
    // A previously-embedded shared map modal must leave before this panel
    // claims it (same handshake SetLocationPanel uses).
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(slotEl); } catch (_) {}
    }
    var place = _resolvePlacePh(props);
    slotEl.innerHTML = _placeDetailsHtml(place);
    _bootPlaceMapPh(slotEl, place);
    _hydratePlaceWiki(slotEl, place, props);
  }

  /** Fill the Wikipedia block when the first paint had none.
   *
   * The sheet used to render only name + coordinates unless its OPENER had
   * already fetched an extract (the Active Trip does; the Forecast pill, the
   * Trip Dialer's Home Base cell and the map widget do not) — so the same
   * place showed "London / 38.9840, -3.9298" and nothing else. A cached
   * summary is painted synchronously by `_resolvePlacePh`; this covers the
   * cold case, and re-renders only if the panel is still mounted. */
  function _hydratePlaceWiki(slotEl, place, props) {
    if (!slotEl || !place || !place.name) return;
    if (place.extract || place.wikipediaUrl) return; // already answered (cache or caller)
    var wiki = (typeof window !== 'undefined') ? window.WikiService : null;
    if (!wiki || typeof wiki.getSummary !== 'function') return;
    Promise.resolve(wiki.getSummary(place.name, _placeWikiLangPh())).then(function (data) {
      if (!data || !slotEl.isConnected) return;
      var summary = {
        wikiSummary: data.summary || '',
        wikiThumbnail: data.thumbnail || '',
        wikiUrl: data.url || ''
      };
      if (!summary.wikiSummary && !summary.wikiUrl) return;
      var next = _resolvePlacePh(Object.assign({}, props, { wiki: summary }));
      slotEl.innerHTML = _placeDetailsHtml(next);
      _bootPlaceMapPh(slotEl, next);
    }).catch(function () { /* the sheet stays usable without the extract */ });
  }

  function unmountPlaceDetails(slotEl) {
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.rescueMapModal === 'function') {
      try { window.mapLeaflet.rescueMapModal(slotEl); } catch (_) {}
    }
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Canonical place-details opener ───────────────────────────────────
  // A surface that DISPLAYS a resolved place (the Forecast meta pill, the Trip
  // Dialer's Home Base cell) knows the name but not the detail. This opens the
  // read-only `place-details` sheet for it — the same panel the Active Trip's
  // home-base card opens — so tapping a place that was only a label becomes
  // "what do we know about it": coordinates, map, Wikipedia, saved notes.
  //
  // Coordinates are the caller's when it has them; otherwise the saved home's
  // ONLY when the name really is the home base. Handing the home coordinates
  // to a trip destination's name would draw the home pin under another city.
  function globalOpenPlaceDetails(opts) {
    opts = opts || {};
    var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (!insp || typeof insp.mountPanel !== 'function') return false;
    var name = String(opts.name == null ? '' : opts.name).trim();
    if (!name || name === '--') return false;
    var props = { viewOnly: true, name: name };
    var lat = (typeof opts.lat === 'number') ? opts.lat : null;
    var lon = (typeof opts.lon === 'number') ? opts.lon : null;
    if (lat === null) {
      var home = _readHome();
      if (home.lat !== null && _nameKeyPh(name) === _nameKeyPh(home.name)) {
        lat = home.lat; lon = home.lon;
      }
    }
    if (typeof lat === 'number' && typeof lon === 'number') { props.lat = lat; props.lon = lon; }
    if (opts.wiki) props.wiki = opts.wiki;
    try {
      insp.mountPanel('place-details', props, { push: true });
      return true;
    } catch (_) { return false; }
  }

  if (typeof window !== 'undefined') {
    window.SetLocationPanel = SetLocationPanel;
    window.globalOpenSetLocationSubpanel = globalOpenSetLocationSubpanel;
    window.globalOpenPlaceDetails = globalOpenPlaceDetails;
  }
})();

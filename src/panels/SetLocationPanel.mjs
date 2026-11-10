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
    var CARD = 'background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px 12px;margin-bottom:10px;';
    var K = 'font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-tertiary,#64748b);margin-bottom:5px;';
    var V = 'font-size:12px;line-height:1.55;color:var(--text-secondary,#94a3b8);margin:0;';

    if (!place.name) {
      return '<div style="padding:16px;font-family:Inter,sans-serif;color:var(--text-secondary,#94a3b8);font-size:12px;">'
        + _escPh(_t('placeDetails.empty', 'No location to show yet. Set a home base or start a trip with a route.'))
        + '</div>';
    }

    var html = '<div style="padding:16px;font-family:Inter,sans-serif;">';

    // Place name + coordinates (the two things every reader wants first).
    html += '<div style="margin-bottom:12px;">'
      + '<div style="font-family:Sora,sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.3;">' + _escPh(place.name) + '</div>'
      + (place.coordText ? '<div style="font-size:10px;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;margin-top:2px;">' + _escPh(place.coordText) + '</div>' : '')
      + (place.category ? '<div style="display:inline-block;margin-top:6px;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--accent,#06b6d4);border:1px solid rgba(6,182,212,0.3);border-radius:999px;padding:2px 8px;">' + _escPh(place.category) + '</div>' : '')
      + '</div>';

    // Location info card (Wikipedia thumbnail + summary) — same structure
    // as SetLocationPicker's sl-location-info card, populated with the
    // resolved place data. Replaces separate photo/wiki blocks to avoid
    // duplication when rich info is available.
    var hasLocationInfo = !!(place.extract || place.wikipediaUrl || place.photo);
    if (hasLocationInfo) {
      html += '<div class="sl-location-info" style="display:block;margin-bottom:10px;">'
        + '<div class="sl-location-info-inner">'
        + (place.photo
            ? '<img class="sl-location-info-img" alt="" loading="lazy" src="' + _escPh(place.photo) + '"/>'
            : '<img class="sl-location-info-img" alt="" loading="lazy" style="display:none"/>')
        + '<div class="sl-location-info-body">'
        + '<div class="sl-location-info-title">' + _escPh(place.name) + '</div>'
        + (place.extract ? '<div class="sl-location-info-summary">' + _escPh(place.extract) + '</div>' : '')
        + (place.wikipediaUrl
            ? '<a class="sl-location-info-link" href="' + _escPh(place.wikipediaUrl) + '" target="_blank" rel="noopener noreferrer">' + _escPh(_t('placeDetails.openWikipedia', 'Wikipedia')) + ' ↗</a>'
            : '')
        + '</div>'
        + '</div>'
        + '</div>';
    }

    // Map — the CANONICAL compact read-only preview host, when the In-App Map
    // plugin is on. mapLeaflet.mapPreviewHtml owns the markup and the host
    // id/classes it carries are the contract MapView.html / MapPanel.css key
    // every inline-chrome rule on (see the CANONICAL MAP PREVIEW note in
    // mapLeaflet.js) — a bespoke wrapper id like the old `#pd-map` matched
    // none of them, so this thumbnail rendered the whole fullscreen modal,
    // framed header included, inside a 150px box.
    //
    // Coordinates are already printed above, so a disabled plugin costs
    // nothing but the picture.
    if (place.hasCoords && place.mapEnabled) {
      html += _placeMapPreviewHostHtml();
    }

    // Notes — the user's own words on the matching saved favourite.
    if (place.notes) {
      html += '<div style="' + CARD + '">'
        + '<div style="' + K + '">' + _escPh(_t('placeDetails.notes', 'Notes')) + '</div>'
        + '<p style="' + V + ';white-space:pre-wrap;">' + _escPh(place.notes) + '</p>'
        + '</div>';
    }
    return html + '</div>';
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
    var container = slotEl.querySelector('#map-inline-container');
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

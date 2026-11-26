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
            globalShowToast('✓ ' + (value.name || _t('setlocation.savedToast', 'Location saved')), 'success');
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
      var lang = _placeWikiLangPh();
      var data = wiki.getCachedSummary(name, lang);
      if (!data && lang !== 'en') data = wiki.getCachedSummary(name, 'en');
      // Also try a trimmed/name-normalized variant if needed
      if (!data && name) data = wiki.getCachedSummary(String(name).trim(), lang) || (lang !== 'en' ? wiki.getCachedSummary(String(name).trim(), 'en') : null);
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
      if (!c) return null;
      var key = _nameKeyPh(name);
      var cName = c.locationName || c.name || c.title || '';
      if (key && _nameKeyPh(cName) === key) {
        return {
          wikiSummary: c.wikiSummary || c.summary || c.extract || '',
          wikiThumbnail: c.wikiThumbnail || c.thumbnail || c.image || '',
          wikiUrl: c.wikiUrl || c.url || c.wikipedia || ''
        };
      }
    } catch (_) { /* no cache is a valid state */ }
    return null;
  }

  function _mapPluginOnPh() {
    try {
      if (typeof window.globalIsPluginEnabled === 'function') return window.globalIsPluginEnabled('map') !== false;
    } catch (_) { /* assume on */ }
    return true;
  }

  function _placeAboutCardHtml(place) {
    var hasSummary = !!place.extract;
    var hasWiki = !!place.wikipediaUrl;
    var thumb = _safeUrlPh(place.thumbnail || '');
    var heroPhoto = _safeUrlPh(place.photo || '');
    var showThumb = thumb && (!heroPhoto || thumb !== heroPhoto);
    if (!hasSummary && !hasWiki && !showThumb) return '';
    var wikiLabel = _t('placeDetails.openWikipedia', 'Wikipedia') + ' ↗';
    return '<div class="location-detail-about" style="margin:10px 14px 0;padding:12px;border:1px solid rgba(255,255,255,0.08);border-radius:12px;background:rgba(255,255,255,0.03);">' +
      '<div class="location-detail-about-label" style="font:700 10px/1.2 Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:8px;">' + _escPh(_t('placeDetails.aboutPlace', 'About this place')) + '</div>' +
      '<div style="display:flex;gap:12px;align-items:flex-start;">' +
        (showThumb ? '<img src="' + _escPh(thumb) + '" alt="" loading="lazy" style="width:84px;height:84px;object-fit:cover;border-radius:10px;flex:0 0 auto;border:1px solid rgba(255,255,255,0.08);background:rgba(0,0,0,0.25);">' : '') +
        '<div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:6px;">' +
          // No name heading here: the sheet header above already names the
          // place, and repeating it made the card read as two stacked titles
          // (user report: "remove duplication").
          (hasSummary ? '<div style="font:500 12px/1.55 Inter,sans-serif;color:var(--text-secondary,#94a3b8);">' + _escPh(place.extract) + '</div>' : '<div style="font:500 12px/1.5 Inter,sans-serif;color:var(--text-tertiary,#64748b);">' + _escPh(_t('placeDetails.noSummary', 'No description available yet.')) + '</div>') +
          (hasWiki ? '<a href="' + _escPh(place.wikipediaUrl) + '" target="_blank" rel="noopener noreferrer" style="font:700 11px/1.2 Inter,sans-serif;color:var(--accent,#06b6d4);text-decoration:none;">' + _escPh(wikiLabel) + '</a>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _placeSvgIco(path, color, size) {
    var sz = size || 12;
    return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="' + (color || 'currentColor') + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="flex:0 0 auto">' + path + '</svg>';
  }

  function _placeMetaChipsHtml(place) {
    var chips = [];
    if (place.sourceLabel) chips.push(_placeSvgIco('<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle>', 'var(--accent,#06b6d4)') + '<span>' + _escPh(place.sourceLabel) + '</span>');
    if (place.isFavourite) chips.push(_placeSvgIco('<path d="M12 3.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 18.4l-5.8 3 1.1-6.5L2.6 10.3l6.5-.9L12 3.5z"></path>', '#f59e0b') + '<span>' + _escPh(_t('placeDetails.favourite', 'Saved in favourites')) + '</span>');
    if (place.country) chips.push(_placeSvgIco('<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path>', 'var(--text-secondary,#94a3b8)') + '<span>' + _escPh(place.country) + '</span>');
    if (place.elevation) chips.push(_placeSvgIco('<path d="M3 20 12 4l9 16H3z"></path><path d="M8.5 14.5 12 11l3.5 3.5"></path>', '#10b981') + '<span>' + _escPh(place.elevation) + '</span>');
    if (place.hasCoords && place.mapEnabled) chips.push(_placeSvgIco('<path d="M9 3 3 5.5v15L9 18l6 3 6-2.5v-15L15 6 9 3z"></path><path d="M9 3v15"></path><path d="M15 6v15"></path>', 'var(--accent,#06b6d4)') + '<span>' + _escPh(_t('placeDetails.mapAvailable', 'Map preview available')) + '</span>');
    if (!chips.length) return '';
    var out = '<div class="location-detail-chips" style="display:flex;flex-wrap:wrap;gap:6px;padding:10px 14px 0;">';
    for (var i = 0; i < chips.length; i++) {
      out += '<span style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:999px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.03);font:600 10px/1.2 Inter,sans-serif;color:var(--text-secondary,#94a3b8);">' + chips[i] + '</span>';
    }
    out += '</div>';
    return out;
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
      // No photo → no hero. The sheet header already carries the icon and the
      // place name, so a gradient block repeating the same 🏠 above it was
      // pure duplication (user report) that pushed the wiki card down.
      heroHtml = '';
    }
    // The header icon is the identity ONLY when the hero does not already
    // show it (a photo hero is the identity; two markers was duplication).
    var headerIcon = heroHtml ? '' : (place.isHome
      ? _placeSvgIco('<path d="M3 10.5 12 3l9 7.5"></path><path d="M5.5 9.5V20h13V9.5"></path><path d="M10 20v-5h4v5"></path>', 'var(--accent,#06b6d4)', 20)
      : _placeSvgIco('<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle>', 'var(--accent,#06b6d4)', 20));

    var stats = [];
    if (place.coordText) {
      stats.push({ value: place.coordText, label: _t('panel.favourites.detailCoords', 'Coordinates'), valueClass: 'fav-v2-detail-stat-v--coords' });
    }
    stats.push({ value: place.sourceLabel || _t('placeDetails.sourcePlace', 'Location'), label: _t('placeDetails.source', 'Source') });
    if (place.category) {
      stats.push({ value: place.category, label: _t('panel.discovery.colCategory', 'Category') });
    }
    if (place.country) {
      stats.push({ value: place.country, label: _t('panel.favourites.detailCountry', 'Country') });
    }
    if (place.elevation) {
      stats.push({ value: place.elevation, label: _t('panel.favourites.detailElevation', 'Elevation') });
    }
    if (place.wikipediaUrl) {
      stats.push({ value: _t('placeDetails.available', 'Available'), label: _t('placeDetails.wikipedia', 'Wikipedia') });
    }

    var mapHtml = (place.hasCoords && place.mapEnabled) ? _placeMapPreviewHostHtml() : null;
    var mapPreviewId = 'place-detail-map-preview';
    var mapAria = _t('placeDetails.locationPreview', 'Location preview') + ': ' + place.name;
    var aboutHtml = _placeAboutCardHtml(place);
    var metaHtml = _placeMetaChipsHtml(place);
    var headerSub = [place.category, place.country].filter(Boolean).join(' · ');

    var detailOpts = {
      name: place.name,
      icon: headerIcon,
      categoryLabel: headerSub,
      heroHtml: heroHtml,
      stats: stats,
      extraHtml: metaHtml + aboutHtml,
      mapPreviewHtml: mapHtml,
      mapPreviewId: mapPreviewId,
      mapAriaLabel: mapAria,
      mapHintLabel: _t('placeDetails.locationPreview', 'Location preview'),
      // Rich info is rendered in aboutHtml; avoid duplicate wiki/description blocks.
      wikipediaUrl: '',
      wikipediaLabel: '',
      description: '',
      notes: place.notes || '',
      notesLabel: _t('placeDetails.notes', 'Notes'),
      notesEmpty: '',
      actionsHtml: (place.hasCoords || place.name)
        ? '<button type="button" class="location-detail-share-btn" data-place-share="1" data-place-name="' + _escPh(place.name || '') + '" data-place-lat="' + (place.hasCoords ? place.lat : '') + '" data-place-lon="' + (place.hasCoords ? place.lon : '') + '" style="display:inline-flex;align-items:center;gap:8px;padding:10px 14px;border-radius:12px;border:1px solid rgba(6,182,212,0.35);background:rgba(6,182,212,0.10);color:var(--accent,#06b6d4);font:700 11px/1.2 Inter,sans-serif;cursor:pointer;">'
          + _placeSvgIco('<circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><path d="m8.6 13.5 6.8 4"></path><path d="m15.4 6.5-6.8 4"></path>', 'currentColor', 14)
          + '<span>' + _escPh(_t('placeDetails.shareLocation', 'Share location')) + '</span>'
          + '</button>'
        : ''
    };

    if (S && typeof S.buildLocationDetail === 'function') {
      var html = S.buildLocationDetail(detailOpts);
      // Omit notes block entirely when empty for this read-only view
      if (!place.notes) {
        html = html.replace(/<div class="fav-v2-detail-notes location-detail-notes">[\s\S]*?<\/div>/, '');
      }
      return html;
    }

    // Fallback (no shared builder): minimal readable output preserving key content
    var fb = '<div class="fav-v2-detail location-detail" style="padding:14px;display:flex;flex-direction:column;gap:10px;">' +
      heroHtml +
      '<div class="fav-v2-detail-header">' + (headerIcon ? '<div class="fav-v2-detail-ico">' + headerIcon + '</div>' : '') + '<div><div class="fav-v2-detail-title">' + _escPh(place.name) + '</div>' +
      (place.category ? '<div class="fav-v2-detail-loc" style="display:inline-flex;align-items:center;gap:6px;">' + _placeSvgIco('<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle>', 'currentColor', 12) + '<span>' + _escPh(place.category) + '</span></div>' : '') + '</div></div>' +
      metaHtml + aboutHtml;
    if (stats.length) {
      fb += '<div class="fav-v2-detail-stats">';
      for (var i = 0; i < stats.length; i++) fb += '<div class="fav-v2-detail-stat"><div class="fav-v2-detail-stat-v' + (stats[i].valueClass ? ' ' + stats[i].valueClass : '') + '">' + _escPh(stats[i].value) + '</div><div class="fav-v2-detail-stat-l">' + _escPh(stats[i].label) + '</div></div>';
      fb += '</div>';
    }
    if (mapHtml) fb += '<div class="fav-v2-detail-map-preview location-detail-map-preview" id="place-detail-map-preview">' + mapHtml + '</div>';
    if (place.wikipediaUrl && !aboutHtml) fb += '<a href="' + _escPh(place.wikipediaUrl) + '" target="_blank" rel="noopener noreferrer" class="fav-v2-detail-wiki-link" style="display:inline-flex;align-items:center;gap:6px;">' + _placeSvgIco('<path d="M2 4.5A2.5 2.5 0 0 1 4.5 2H11v20H4.5A2.5 2.5 0 0 0 2 24.5V4.5Z"></path><path d="M22 4.5A2.5 2.5 0 0 0 19.5 2H13v20h6.5a2.5 2.5 0 0 1 2.5 2.5V4.5Z"></path>', 'currentColor', 13) + '<span>' + _escPh(_t('placeDetails.openWikipedia', 'Wikipedia') + ': ' + place.name) + '</span></a>';
    if (place.extract && !aboutHtml) fb += '<div class="fav-v2-detail-description"><p>' + _escPh(place.extract) + '</p></div>';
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
    var favThumb = _safeUrlPh(fav.image || fav.imgUrl);
    var wikiThumb = _safeUrlPh(wiki.wikiThumbnail);
    var wikiSummary = String(wiki.wikiSummary || '').trim();
    var favDesc = String(fav.description || '').trim();
    var extract = wikiSummary || favDesc;
    var isHome = !!(home.name && _nameKeyPh(home.name) && _nameKeyPh(home.name) === _nameKeyPh(name));
    var isFavourite = !!(fav && (fav.name || fav.title));
    var sourceLabel = isHome
      ? _t('placeDetails.sourceHome', 'Home base')
      : (isFavourite ? _t('placeDetails.sourceFavourite', 'Saved place') : _t('placeDetails.sourcePlace', 'Location'));

    return {
      name: name,
      lat: hasCoords ? lat : null,
      lon: hasCoords ? lon : null,
      hasCoords: hasCoords,
      coordText: hasCoords ? lat.toFixed(4) + ', ' + lon.toFixed(4) : '',
      category: String(fav.category || '').trim(),
      country: String(fav.country || '').trim(),
      elevation: (fav.elevation != null && fav.elevation !== '') ? String(fav.elevation) : '',
      // The user's own photo wins over the Wikipedia thumbnail for the hero.
      photo: favThumb || wikiThumb,
      photoAlt: name,
      thumbnail: wikiThumb || favThumb,
      extract: extract,
      wikiSummary: wikiSummary,
      wikipediaUrl: _safeUrlPh(fav.wikipedia) || _safeUrlPh(wiki.wikiUrl),
      notes: String(fav.notes || '').trim(),
      mapEnabled: !!_mapPluginOnPh(),
      isHome: isHome,
      isFavourite: isFavourite,
      sourceLabel: sourceLabel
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

  function _sharePlaceDetails(place, btn) {
    var name = String(place && place.name || '').trim();
    var lat = place && typeof place.lat === 'number' ? place.lat : null;
    var lon = place && typeof place.lon === 'number' ? place.lon : null;
    var coordText = (lat != null && lon != null) ? (lat.toFixed(4) + ', ' + lon.toFixed(4)) : '';
    var text = [name, coordText].filter(Boolean).join(' · ');
    var url = (lat != null && lon != null) ? ('https://www.google.com/maps?q=' + encodeURIComponent(lat + ',' + lon)) : '';
    var sharePayload = { title: name || _t('placeDetails.shareLocation', 'Share location'), text: text };
    if (url) sharePayload.url = url;
    function _flash(ok) {
      if (!btn) return;
      var label = btn.querySelector('span:last-child');
      var old = label ? label.textContent : '';
      if (label) label.textContent = ok ? _t('common.copied', 'Copied') : _t('common.copyFailed', 'Copy failed');
      setTimeout(function () { if (label) label.textContent = old; }, 1600);
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.share && typeof navigator.share === 'function') {
        navigator.share(sharePayload).catch(function () {});
        return;
      }
    } catch (_) {}
    var copyText = url ? (text + ' ' + url) : text;
    try {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(copyText).then(function () { _flash(true); }, function () { _flash(false); });
        return;
      }
    } catch (_) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = copyText; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      _flash(!!ok);
    } catch (_) { _flash(false); }
  }

  function _wirePlaceDetailActions(slotEl, place) {
    if (!slotEl) return;
    var shareBtn = slotEl.querySelector('[data-place-share="1"]');
    if (shareBtn) {
      shareBtn.addEventListener('click', function (e) {
        if (e && e.preventDefault) e.preventDefault();
        _sharePlaceDetails(place, shareBtn);
      });
    }
    var mapPreview = slotEl.querySelector('#place-detail-map-preview, .location-detail-map-preview');
    if (mapPreview && place && place.hasCoords && place.mapEnabled) {
      var openFull = function (e) {
        if (e) {
          var t = e.target;
          // Ignore clicks on leaflet controls inside the embedded map.
          if (t && t.closest && t.closest('.leaflet-control, .leaflet-popup, a')) return;
        }
        try {
          if (window.mapLeaflet && typeof window.mapLeaflet.openMap === 'function') {
            window.mapLeaflet.openMap({ lat: place.lat, lon: place.lon, name: place.name, pick: false });
          }
        } catch (_) {}
      };
      mapPreview.addEventListener('click', openFull);
      mapPreview.addEventListener('keydown', function (e) {
        var k = e && e.key;
        if (k === 'Enter' || k === ' ') { if (e.preventDefault) e.preventDefault(); openFull(e); }
      });
    }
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
    _wirePlaceDetailActions(slotEl, place);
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
    var lang = _placeWikiLangPh();
    // The label this card was handed is often the HOME store's name, which is
    // lower-cased ("madrid") and may carry a region suffix ("Madrid, Spain").
    // A lookup on that exact string is a miss, which is why the sheet showed no
    // image or summary while the picker's card for the same place had both.
    // Try the caller's name, the part before a comma, and a title-cased form.
    var candidates = [];
    function _addCandidate(v) {
      v = String(v == null ? '' : v).trim();
      if (!v || candidates.indexOf(v) !== -1) return;
      candidates.push(v);
    }
    var baseName = String(place.name || '').trim();
    _addCandidate(baseName);
    _addCandidate(baseName.split(',')[0]);
    _addCandidate(baseName.charAt(0).toUpperCase() + baseName.slice(1));
    _addCandidate(baseName.split(',')[0].replace(/(^|\s)([a-z])/g, function (m, sp, ch) { return sp + ch.toUpperCase(); }));
    function _applyWikiData(data) {
      if (!data || !slotEl || !slotEl.isConnected) return false;
      var summary = {
        wikiSummary: data.summary || '',
        wikiThumbnail: data.thumbnail || '',
        wikiUrl: data.url || ''
      };
      if (!summary.wikiSummary && !summary.wikiThumbnail && !summary.wikiUrl) return false;
      var next = _resolvePlacePh(Object.assign({}, props || {}, { wiki: summary }));
      slotEl.innerHTML = _placeDetailsHtml(next);
      _bootPlaceMapPh(slotEl, next);
      return true;
    }
    function _tryCandidate(idx) {
      if (idx >= candidates.length) return Promise.resolve(false);
      return Promise.resolve(wiki.getSummary(candidates[idx], lang))
        .then(function (data) {
          if (_applyWikiData(data)) return true;
          if (lang === 'en') return false;
          return Promise.resolve(wiki.getSummary(candidates[idx], 'en')).then(_applyWikiData);
        })
        .catch(function () { return false; })
        .then(function (applied) { return applied || _tryCandidate(idx + 1); });
    }
    _tryCandidate(0).catch(function () { /* the sheet stays usable without the extract */ });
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

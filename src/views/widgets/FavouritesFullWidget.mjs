/**
 * FavouritesFullWidget.mjs — Extended Favourites inspector panel.
 * Shows all saved locations in an expanded grid with details.
 */

  'use strict';

  // Minimal output escaping (no DOM-parser available in this legacy module).
  function _esc(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function _escAttr(s) { return _esc(s); }

  var TEMPLATE =
    '<style id="at-insp-favourites-style">' +
      '.at-insp-favourites-tile{cursor:pointer;border-radius:10px;transition:background .12s ease,transform .12s ease}' +
      '.at-insp-favourites-tile:hover{background:color-mix(in srgb,var(--accent,#ec4899) 12%,transparent)}' +
      '.at-insp-favourites-tile:focus-visible{outline:2px solid var(--accent,#ec4899);outline-offset:2px}' +
      '.at-insp-favourites-tile:active{transform:scale(.98)}' +
    '</style>' +
    '<div class="at-insp-panel" data-panel-name="favourites" id="at-insp-favourites" role="region" aria-labelledby="at-insp-favourites-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\u2B50</span>' +
        '<span class="at-insp-panel-title" id="at-insp-favourites-title">Favourite Locations</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-favourites-badge">-- saved</span>' +
      '</div>' +
      '<div class="at-insp-favourites-grid" id="at-insp-favourites-grid"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function getFavourites() {
    if (typeof window === 'undefined') return [];
    try {
      if (window.appDataStore && typeof window.appDataStore.getFavourites === 'function') {
        var favs = window.appDataStore.getFavourites();
        if (Array.isArray(favs)) return favs;
      }
    } catch (_) {}
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_favourite_places');
      if (raw) { var p = JSON.parse(raw); if (Array.isArray(p)) return p; }
    } catch (_) {}
    return [];
  }

  function _activateTile(f) {
    if (!f) return;
    try {
      if (typeof window !== 'undefined' && typeof window.openFavouriteDetail === 'function') {
        window.openFavouriteDetail(f);
        return;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && typeof window.openCanonicalMap === 'function' &&
          (f.lat != null || f.lon != null)) {
        window.openCanonicalMap({ lat: parseFloat(f.lat), lon: parseFloat(f.lon), name: f.name || f.title });
      }
    } catch (_) {}
  }

  function mountFavouritesFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var favs = props.favourites || getFavourites();
    var _favT = function (k, fb) { try { var v = window.globalT && window.globalT(k, fb); return (v && v !== k) ? v : fb; } catch (_) { return fb; } };
    if (!favs || !favs.length) {
      setBind(slotEl, 'at-insp-favourites-badge', _favT('widget.favourites.savedCount', '{count} saved').replace('{count}', '0'));
      var gridEl = slotEl.querySelector('#at-insp-favourites-grid');
      if (gridEl) gridEl.innerHTML = '<div class="at-insp-favourites-empty">' + _esc(_favT('widget.favourites.empty', 'No saved locations yet. Use the Discovery panel or set your home location.')) + '</div>';
      return;
    }
    setBind(slotEl, 'at-insp-favourites-badge', _favT('widget.favourites.savedCount', '{count} saved').replace('{count}', String(favs.length)));
    var gridEl = slotEl.querySelector('#at-insp-favourites-grid');
    if (gridEl) {
      var gh = '';
      var maxShow = Math.min(favs.length, 12);
      for (var fi = 0; fi < maxShow; fi++) {
        var f = favs[fi];
        var fn = f.name || f.title || f.locationName || 'Location ' + (fi + 1);
        var fr = f.region || f.country || '';
        var fid = f.id || '';
        gh += '<div class="at-insp-favourites-tile" role="button" tabindex="0" data-idx="' + fi + '" data-id="' + _escAttr(fid) + '" aria-label="' + _escAttr(((window.globalT&&window.globalT('widget.favourites.viewAria')!=='widget.favourites.viewAria')?window.globalT('widget.favourites.viewAria'):'View {name}').replace('{name}', fn)) + '">' +
                '<span class="ft-icon">\u2B50</span>' +
                '<div class="ft-body"><span class="ft-name">' + _esc(fn) + '</span>' + (fr ? '<span class="ft-region">' + _esc(fr) + '</span>' : '') + '</div>' +
              '</div>';
      }
      if (favs.length > maxShow) {
        gh += '<div class="at-insp-favourites-more" aria-hidden="true">+' + (favs.length - maxShow) + ' more locations</div>';
      }
      gridEl.innerHTML = gh;
      var tiles = gridEl.querySelectorAll('.at-insp-favourites-tile');
      tiles.forEach(function (tile) {
        var idx = parseInt(tile.getAttribute('data-idx'), 10);
        var place = favs[idx];
        tile.addEventListener('click', function () { _activateTile(place); });
        tile.addEventListener('keydown', function (e) {
          if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          _activateTile(place);
        });
      });
    }
  }

  function unmountFavouritesFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.FavouritesFullTemplate = TEMPLATE;
    window.mountFavouritesFull = mountFavouritesFull;
    window.unmountFavouritesFull = unmountFavouritesFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('FavouritesFull', { mount: mountFavouritesFull, unmount: unmountFavouritesFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountFavouritesFull, unmountFavouritesFull };

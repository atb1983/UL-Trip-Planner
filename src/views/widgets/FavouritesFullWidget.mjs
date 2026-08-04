/**
 * FavouritesFullWidget.mjs — Extended Favourites inspector panel.
 * Shows all saved locations in an expanded grid with details.
 */

  'use strict';
  var TEMPLATE =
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

  function mountFavouritesFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var favs = props.favourites || getFavourites();
    if (!favs || !favs.length) {
      setBind(slotEl, 'at-insp-favourites-badge', '0 saved');
      var gridEl = slotEl.querySelector('#at-insp-favourites-grid');
      if (gridEl) gridEl.innerHTML = '<div class="at-insp-favourites-empty">No saved locations yet. Use the Discovery panel or set your home location.</div>';
      return;
    }
    setBind(slotEl, 'at-insp-favourites-badge', favs.length + ' saved');
    var gridEl = slotEl.querySelector('#at-insp-favourites-grid');
    if (gridEl) {
      var gh = '';
      var maxShow = Math.min(favs.length, 12);
      for (var fi = 0; fi < maxShow; fi++) {
        var f = favs[fi];
        var fn = f.name || f.title || f.locationName || 'Location ' + (fi + 1);
        var fr = f.region || f.country || '';
        gh += '<div class="at-insp-favourites-tile"><span class="ft-icon">\u2B50</span><div class="ft-body"><span class="ft-name">' + fn + '</span>' + (fr ? '<span class="ft-region">' + fr + '</span>' : '') + '</div></div>';
      }
      if (favs.length > maxShow) {
        gh += '<div class="at-insp-favourites-more">+' + (favs.length - maxShow) + ' more locations</div>';
      }
      gridEl.innerHTML = gh;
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

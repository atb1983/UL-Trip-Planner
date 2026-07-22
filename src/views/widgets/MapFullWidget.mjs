/**
 * MapFullWidget.mjs — Route Map inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_MAP_TEMPLATE + hydration.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="map" id="at-insp-map" role="region" aria-labelledby="at-insp-map-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDDFA\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-map-title">Route Map</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-map-badge">--</span>' +
      '</div>' +
      '<div class="at-insp-map-stats">' +
        '<div class="at-insp-map-stat"><span class="k">Distance</span><span class="v" data-bind="at-insp-map-dist">--</span></div>' +
        '<div class="at-insp-map-stat"><span class="k">Ascent</span><span class="v" data-bind="at-insp-map-asc">--</span></div>' +
        '<div class="at-insp-map-stat"><span class="k">Days</span><span class="v" data-bind="at-insp-map-days">--</span></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountMapFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;

    var dist = draft.distance || draft.tripDistance || '--';
    var asc = draft.ascent || draft.tripAscent || '--';
    var days = draft.duration || draft.tripDays || '--';
    var region = draft.region || draft.origin || '--';

    setBind(slotEl, 'at-insp-map-dist', typeof dist === 'number' ? dist + ' km' : dist);
    setBind(slotEl, 'at-insp-map-asc', typeof asc === 'number' ? asc + ' m' : asc);
    setBind(slotEl, 'at-insp-map-days', typeof days === 'number' ? days + ' d' : days);
    setBind(slotEl, 'at-insp-map-badge', region);
  }

  function unmountMapFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.MapFullTemplate = TEMPLATE;
    window.mountMapFull = mountMapFull;
    window.unmountMapFull = unmountMapFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('MapFull', {
        mount: mountMapFull,
        unmount: unmountMapFull
      });
    }
  }
})();

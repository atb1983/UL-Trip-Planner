/**
 * MapWidget.mjs — active trip Route Map overview card.
 * ==============================================================
 * Compact version of MapFullWidget. Shows distance, ascent, and days at a glance.
 *
 * Mount contract:
 *   window.mountMapWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountMapWidget(slotEl) → clears slot
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="ov-card" id="ov-map-card">' +
      '<div class="ov-card-head">' +
        '<div class="ov-card-title"><span aria-hidden="true">\uD83D\uDDFA\uFE0F</span> Route</div>' +
        '<span class="ov-badge accent" data-bind="ov-map-badge">--</span>' +
      '</div>' +
      '<div class="ov-map-stats">' +
        '<div class="ov-map-stat"><div class="k">Distance</div><div class="v" data-bind="ov-map-dist">--</div></div>' +
        '<div class="ov-map-stat"><div class="k">Ascent</div><div class="v" data-bind="ov-map-asc">--</div></div>' +
        '<div class="ov-map-stat"><div class="k">Duration</div><div class="v" data-bind="ov-map-days">--</div></div>' +
      '</div>' +
      '<button type="button" class="ov-open-link" id="ov-map-expand">Open route detail <span class="arw" aria-hidden="true">\u2192</span></button>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = value; } catch (_) {}
  }

  function mountMapWidget(slotEl, props) {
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
    var days = draft.durationDays || draft.tripDays || '--';
    var region = draft.region || draft.origin || '--';
    setBind(slotEl, 'ov-map-dist', typeof dist === 'number' ? dist + ' km' : dist);
    setBind(slotEl, 'ov-map-asc', typeof asc === 'number' ? asc + ' m' : asc);
    setBind(slotEl, 'ov-map-days', typeof days === 'number' ? days + ' d' : days);
    setBind(slotEl, 'ov-map-badge', region);
    var expand = slotEl.querySelector('#ov-map-expand');
    if (expand && !expand.getAttribute('data-wired')) {
      expand.setAttribute('data-wired', '');
      expand.addEventListener('click', function () {
        try { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('map'); } catch (_) {}
      });
    }
  }

  function unmountMapWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountMapWidget = mountMapWidget;
    window.unmountMapWidget = unmountMapWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Map', {
        mount: mountMapWidget,
        unmount: unmountMapWidget
      });
    }
  }
})();

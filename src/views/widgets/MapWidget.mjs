/**
 * MapWidget.mjs — active trip Route Map overview card.
 * Visual reskin with clean card layout.
 */
(function () {
  'use strict';

  var TEMPLATE =
    '<div class="widget" id="ov-map-card" role="region" aria-label="Route Map overview">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">🗺️</span>' +
        '<span class="w-title">Route</span>' +
        '<span class="w-meta" data-bind="ov-map-badge" style="background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);color:var(--accent,#06b6d4);">--</span>' +
      '</div>' +
      '<div class="widget-body" style="padding:2px 0 0;">' +
        '<div class="ov-map-stats" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px;">' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Distance</div>' +
            '<div style="font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="ov-map-dist">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Ascent</div>' +
            '<div style="font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="ov-map-asc">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Duration</div>' +
            '<div style="font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="ov-map-days">--</div>' +
          '</div>' +
        '</div>' +
        '<button type="button" id="ov-map-expand" style="display:flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:8px 12px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.25);color:var(--accent,#06b6d4);font-size:10.5px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s ease;"' +
          ' onmouseover="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.18),rgba(8,145,178,0.10))\';this.style.borderColor=\'rgba(6,182,212,0.35)\';this.style.transform=\'translateY(-1px)\'"' +
          ' onmouseout="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06))\';this.style.borderColor=\'rgba(6,182,212,0.25)\';this.style.transform=\'none\'"' +
        '>' +
          'Open route detail <span style="font-size:10px;">↳</span>' +
        '</button>' +
      '</div>' +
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

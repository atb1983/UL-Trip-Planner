/**
 * MapFullWidget.mjs — Route Map inspector panel.
 * Visual reskin with clean card layout.
 */

  'use strict';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountMapFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">🗺️</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Route Map</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="at-insp-map-badge">--</div>' +
          '</div>' +
        '</div>' +
        '<div class="at-insp-map-stats" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:14px;">' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Distance</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-map-dist">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Ascent</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-map-asc">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Days</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-map-days">--</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    slotEl.innerHTML = html;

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
    window.MapFullTemplate = null;
    window.mountMapFull = mountMapFull;
    window.unmountMapFull = unmountMapFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('MapFull', { mount: mountMapFull, unmount: unmountMapFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountMapFull, unmountMapFull };

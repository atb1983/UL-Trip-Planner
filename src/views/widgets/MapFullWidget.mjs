/**
 * MapFullWidget.mjs — Route Map inspector panel.
 * Visual reskin with clean card layout.
 */

  'use strict';

  // Dynamic i18n: this card's labels are built at runtime, so `data-i18n` on
  // static markup cannot cover them. Resolves through `window.globalT` — the
  // app-wide resolver the i18n bridge publishes (this module is import-free by
  // contract; its suite pins that), with the English literal as the fallback.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        return window.globalT(key) || fallback;
      }
    } catch (_) { /* dict unavailable */ }
    return fallback;
  }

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
          '<span style="font-size:20px;">🌍</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Sora\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _t('panel.savedRoutes.routeMap', 'Route Map') + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="at-insp-map-badge">--</div>' +
          '</div>' +
        '</div>' +
        '<div class="at-insp-map-stats" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:14px;">' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">' + _t('panel.map.distance', 'Distance') + '</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-map-dist">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">' + _t('panel.map.ascent', 'Ascent') + '</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-map-asc">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">' + _t('panel.map.days', 'Days') + '</div>' +
            '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;font-variant-numeric:tabular-nums;" data-bind="at-insp-map-days">--</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    slotEl.innerHTML = html;

    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }

    // F24: this card used to read `draft.distance / draft.ascent /
    // draft.duration / draft.region` — three of those fields do not exist on
    // the designer draft (the field is `durationDays`), so Ascent, Days and
    // the region badge were permanently '--' and "Distance" showed the
    // planned trip distance. Read the SAME sources every other map surface
    // uses: the canonical trip-route assembler for the route stats and the
    // draft only for the trip length / place label.
    var routeData = props.routeData || null;
    if (!routeData && typeof window !== 'undefined' && typeof window.globalGetActiveTripRoute === 'function') {
      try { routeData = window.globalGetActiveTripRoute(); } catch (_) { routeData = null; }
    }

    var helpers = (typeof window !== 'undefined' && window.RouteUiHelpers) ? window.RouteUiHelpers : null;
    var stats = null;
    if (helpers && typeof helpers.computeRouteStats === 'function' && routeData && routeData.waypoints) {
      try { stats = helpers.computeRouteStats(routeData); } catch (_) { stats = null; }
    }

    var dist = '--';
    if (stats && typeof stats.dist === 'number' && isFinite(stats.dist)) {
      dist = (helpers && typeof helpers.fmtRouteDist === 'function')
        ? helpers.fmtRouteDist(stats.dist) : (stats.dist + ' km');
    } else if (draft && typeof draft.distance === 'number' && draft.distance > 0) {
      // Planned trip distance is the honest fallback when no route is loaded.
      dist = (helpers && typeof helpers.fmtRouteDist === 'function')
        ? helpers.fmtRouteDist(draft.distance) : (draft.distance + ' km');
    }

    var asc = '--';
    if (stats && typeof stats.ascent === 'number' && isFinite(stats.ascent)) {
      asc = (helpers && typeof helpers.fmtRouteElev === 'function')
        ? helpers.fmtRouteElev(stats.ascent) : ('+' + Math.round(stats.ascent) + ' m');
    }

    // Days = the TRIP's length (`durationDays`), which is what the label says.
    var days = (draft && typeof draft.durationDays === 'number' && isFinite(draft.durationDays))
      ? draft.durationDays : null;
    var daysTxt = (days == null) ? '--' : (days < 1 ? '<1' : String(Math.round(days * 10) / 10));

    var region = (draft && (draft.destinationName || draft.destination || draft.originName || draft.origin))
      || (routeData && routeData.routeName) || '--';

    setBind(slotEl, 'at-insp-map-dist', dist);
    setBind(slotEl, 'at-insp-map-asc', asc);
    setBind(slotEl, 'at-insp-map-days', daysTxt);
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

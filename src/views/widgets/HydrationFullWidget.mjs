/**
 * HydrationFullWidget.mjs — Hydration inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_HYDRATION_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="hydration" id="at-insp-hydration" role="region" aria-labelledby="at-insp-hydration-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCA7</span>' +
        '<span class="at-insp-panel-title" id="at-insp-hydration-title">Hydration</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-hydration-badge">Per day</span>' +
      '</div>' +
      '<div class="at-insp-hydro-hero">' +
        '<div class="at-insp-hydro-amt" data-bind="at-insp-hydro-amt">4.4<span class="u">L</span></div>' +
        '<div class="at-insp-hydro-sub" data-bind="at-insp-hydro-sub">24h day \u00B7 Hiking \u00B7 Solo</div>' +
      '</div>' +
      '<div class="at-insp-rows">' +
        '<div class="at-insp-row"><span class="k">Active rate</span><span class="v" data-bind="at-insp-hydro-rate">0.38 L/hr</span></div>' +
        '<div class="at-insp-row"><span class="k">Electrolytes</span><span class="v" data-bind="at-insp-hydro-lytes">7 tabs</span></div>' +
        '<div class="at-insp-row"><span class="k">Water weight</span><span class="v" data-bind="at-insp-hydro-weight">4.4 kg</span></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountHydrationFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;

    var hTarget = Number(draft.hydrationTarget || 4.4);
    var hRate = (hTarget / 24).toFixed(2);
    var hLytes = draft.hydrationElectrolytes || '7 tabs';
    var hWeight = hTarget.toFixed(1) + ' kg';

    var amtEl = slotEl.querySelector('[data-bind="at-insp-hydro-amt"]');
    if (amtEl) amtEl.innerHTML = hTarget.toFixed(1) + '<span class="u">L</span>';
    setBind(slotEl, 'at-insp-hydro-sub', '24h day \u00B7 Hiking \u00B7 Solo');
    setBind(slotEl, 'at-insp-hydro-rate', hRate + ' L/hr');
    setBind(slotEl, 'at-insp-hydro-lytes', hLytes);
    setBind(slotEl, 'at-insp-hydro-weight', hWeight);
    setBind(slotEl, 'at-insp-hydration-badge', 'Per day');
  }

  function unmountHydrationFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.HydrationFullTemplate = TEMPLATE;
    window.mountHydrationFull = mountHydrationFull;
    window.unmountHydrationFull = unmountHydrationFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('HydrationFull', {
        mount: mountHydrationFull,
        unmount: unmountHydrationFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountHydrationFull, unmountHydrationFull };

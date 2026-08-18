/**
 * HydrationWidget.mjs — active trip Hydration overview card.
 * ==================================================================
 *
 * Shows daily water target (L/day), active rate, electrolytes, and
 * water sources. Reads draft from localStorage. Simple heuristic
 * for water target based on intensity + activity.
 *
 * Mount contract:
 *   window.mountHydrationWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountHydrationWidget(slotEl) → clears slot
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext
 */

  'use strict';

  var TEMPLATE =
    '<div class="ov-card widget" id="ov-hydration-card">' +
      '<div class="ov-card-head w-h">' +
        '<div class="ov-card-title"><span aria-hidden="true">💧</span> Hydration</div>' +
        '<span class="ov-badge accent" id="ov-hydro-badge" data-bind="ov-hydro-badge">--</span>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview hydration-mini">' +
        '<span class="mp-ico" aria-hidden="true">💧</span>' +
        '<span class="mp-v mp-timer" data-bind="ov-mp-hydro-amt">--</span>' +
        '<span class="mp-k">L/day</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-k">Rate</span><span class="mp-v" data-bind="ov-mp-hydro-rate">--</span>' +
      '</div>' +
      '<div class="ov-hydro-hero">' +
        '<div class="ov-hydro-gauge" aria-hidden="true"><span class="ic">💧</span></div>' +
        '<div style="flex:1;min-width:0">' +
          '<div class="amt"><span id="ov-hydro-amt" data-bind="ov-hydro-amt">--</span><span class="u">L/day</span></div>' +
          '<div class="sub" id="ov-hydro-sub" data-bind="ov-hydro-sub">Heat-scaled target</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-hydro-meta">' +
        '<div class="ov-hydro-cell"><div class="k">Rate</div><div class="v" id="ov-hydro-rate" data-bind="ov-hydro-rate">--</div></div>' +
        '<div class="ov-hydro-cell"><div class="k">Electrolytes</div><div class="v" id="ov-hydro-lytes" data-bind="ov-hydro-lytes">--</div></div>' +
        '<div class="ov-hydro-cell"><div class="k">Sources</div><div class="v" id="ov-hydro-src" data-bind="ov-hydro-src">--</div></div>' +
      '</div>' +
      '<button type="button" class="ov-open-link" id="ov-hydration-expand">' +
        'Open hydration plan <span class="arw" aria-hidden="true">→</span>' +
      '</button>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = value;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function readTripDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function getHydrationData(draft) {
    draft = draft || {};
    var intensity = draft.intensity || 'mod';
    var activity = draft.activity || 'Hiking';
    var crew = draft.crew || 'Solo';
    var tempFactor = 1.0;
    // Estimate base water from intensity + activity
    var baseWater;
    if (intensity === 'low') baseWater = 2.5;
    else if (intensity === 'high') baseWater = 5.5;
    else baseWater = 3.5;
    if (activity === 'Hiking' || activity === 'hike') baseWater += 0.5;
    if (crew === 'Solo' || crew === 'solo') baseWater *= 0.85;
    var water = Math.round(baseWater * 10) / 10;
    var rate = (water / 12).toFixed(2);
    var lytes = intensity === 'high' ? 10 : (intensity === 'mod' ? 7 : 4);
    var sources = 'Streams, lakes';
    return { water: water, rate: rate, lytes: lytes, sources: sources, label: intensity === 'high' ? 'High exertion' : (intensity === 'low' ? 'Mild activity' : 'Moderate activity') };
  }

  function mountHydrationWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};
    var hData = getHydrationData(draft);

    setBind(slotEl, 'ov-hydro-amt', hData.water);
    setBind(slotEl, 'ov-hydro-sub', hData.label);
    setBind(slotEl, 'ov-hydro-badge', hData.label);
    setBind(slotEl, 'ov-hydro-rate', hData.rate + ' L/hr');
    setBind(slotEl, 'ov-hydro-lytes', hData.lytes + ' tabs');
    setBind(slotEl, 'ov-hydro-src', hData.sources);
    setBind(slotEl, 'ov-mp-hydro-amt', hData.water);
    setBind(slotEl, 'ov-mp-hydro-rate', hData.rate + ' L/hr');

    var card = slotEl.querySelector('#ov-hydration-card');
    if (card && card.style) card.style.borderLeft = '4px solid var(--accent-blue, #3b82f6)';

    // ── Wire: Open hydration plan button ────────────────────────────
    // User request (bug fix): the expand action must open the hydration
    // FULL widget in the modal right panel — the canonical
    // globalOpenWidgetFullPanel('Hydration') route (WidgetRegistry
    // HydrationFull variant). The old globalShowPanel('hydration') call
    // resolved NOWHERE ('hydration' is not a registered panel or AT
    // side-panel), so tapping did nothing. Falls back to a direct
    // InspectorSlot mount of HydrationFull.
    var expandBtn = slotEl.querySelector('#ov-hydration-expand');
    if (expandBtn && typeof expandBtn.getAttribute === 'function' && expandBtn.getAttribute('data-wired-hydro') === null) {
      expandBtn.setAttribute('data-wired-hydro', '');
      expandBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalOpenWidgetFullPanel === 'function') {
            if (window.globalOpenWidgetFullPanel('Hydration')) return;
          }
        } catch (_) { /* fall through */ }
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
              typeof window.mountHydrationFull === 'function') {
            var fullName = 'HydrationFull';
            if (typeof window.globalRightInspector.getPanel !== 'function' ||
                !window.globalRightInspector.getPanel(fullName)) {
              window.globalRightInspector.registerPanel(fullName, {
                mount: function (slotEl2, props2) { window.mountHydrationFull(slotEl2, props2 || {}); },
                unmount: function (slotEl2) { if (typeof window.unmountHydrationFull === 'function') window.unmountHydrationFull(slotEl2); }
              });
            }
            window.globalRightInspector.mountPanel(fullName);
          }
        } catch (_) { /* best-effort */ }
      });
    }
  }

  function unmountHydrationWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountHydrationWidget = mountHydrationWidget;
    window.unmountHydrationWidget = unmountHydrationWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Hydration', {
        mount: mountHydrationWidget,
        unmount: unmountHydrationWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountHydrationWidget, unmountHydrationWidget };

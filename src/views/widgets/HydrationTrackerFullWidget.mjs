/**
 * HydrationTrackerFullWidget.mjs — inspector Hydration panel.
 * ==========================================================
 *
 * Full inspector version of HydrationTrackerWidget. Shows detailed
 * hydration plan with daily target, active rate, electrolytes, and
 * water weight.
 *
 * Mount: window.mountHydrationTrackerFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="hydration" id="at-insp-hydration-tracker" role="region" aria-labelledby="at-insp-hydration-tracker-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">💧</span>' +
        '<span class="at-insp-panel-title" id="at-insp-hydration-tracker-title">Hydration</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-hydro-badge">Per day</span>' +
      '</div>' +
      '<div class="at-insp-hydro-hero">' +
        '<div class="at-insp-hydro-amt" data-bind="at-insp-hydro-amt">4.4<span class="u">L</span></div>' +
        '<div class="at-insp-hydro-sub" data-bind="at-insp-hydro-sub">24h day · Hiking · Solo</div>' +
      '</div>' +
      '<div class="at-insp-rows">' +
        '<div class="at-insp-row"><span class="k">Active rate</span><span class="v" data-bind="at-insp-hydro-rate">0.38 L/hr</span></div>' +
        '<div class="at-insp-row"><span class="k">Electrolytes</span><span class="v" data-bind="at-insp-hydro-lytes">7 tabs</span></div>' +
        '<div class="at-insp-row"><span class="k">Water weight</span><span class="v" data-bind="at-insp-hydro-weight">4.4 kg</span></div>' +
        '<div class="at-insp-row"><span class="k">Sources</span><span class="v" data-bind="at-insp-hydro-src">Streams, lakes</span></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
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
    var label = intensity === 'high' ? 'High exertion' : (intensity === 'low' ? 'Mild activity' : 'Moderate activity');
    return { water: water, rate: rate, lytes: lytes, sources: sources, label: label };
  }

  function mountHydrationTrackerFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};
    var hData = getHydrationData(draft);

    setBind(slotEl, 'at-insp-hydro-amt', hData.water.toFixed(1) + '<span class="u">L</span>');
    setBind(slotEl, 'at-insp-hydro-sub', '24h day · ' + (draft.activity || 'Hiking') + ' · ' + (draft.crew || 'Solo'));
    setBind(slotEl, 'at-insp-hydro-rate', hData.rate + ' L/hr');
    setBind(slotEl, 'at-insp-hydro-lytes', hData.lytes + ' tabs');
    setBind(slotEl, 'at-insp-hydro-weight', hData.water.toFixed(1) + ' kg');
    setBind(slotEl, 'at-insp-hydro-src', hData.sources);
    setBind(slotEl, 'at-insp-hydro-badge', hData.label);
  }

  function unmountHydrationTrackerFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.HydrationTrackerFullTemplate = TEMPLATE;
    window.mountHydrationTrackerFull = mountHydrationTrackerFull;
    window.unmountHydrationTrackerFull = unmountHydrationTrackerFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('HydrationTrackerFull', {
        mount: mountHydrationTrackerFull,
        unmount: unmountHydrationTrackerFull
      });
    }
  }
})();

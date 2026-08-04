/**
 * HydrationTrackerFullWidget.mjs — inspector Hydration & Nutrition panel.
 * =======================================================================
 *
 * Full inspector version of HydrationTrackerWidget. Shows the detailed
 * hydration plan (daily target, active rate, electrolytes, water weight)
 * plus the nutrition estimate (calories, food weight, protein) derived
 * from the same trip draft — mirroring the base widget's two-section
 * layout (hydration rows + green-tinted nutrition rows).
 *
 * Mount: window.mountHydrationTrackerFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  'use strict';

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="hydration" id="at-insp-hydration-tracker" role="region" aria-labelledby="at-insp-hydration-tracker-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">💧</span>' +
        '<span class="at-insp-panel-title" id="at-insp-hydration-tracker-title">Hydration & Nutrition</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-hydro-badge">Per day</span>' +
      '</div>' +
      // ── Hydration section ──
      '<div class="at-insp-hydro-hero">' +
        '<div class="at-insp-hydro-amt"><span data-bind="at-insp-hydro-amt">4.4</span><span class="u">L</span></div>' +
        '<div class="at-insp-hydro-sub" data-bind="at-insp-hydro-sub">24h day · Hiking · Solo</div>' +
      '</div>' +
      '<div class="at-insp-rows">' +
        '<div class="at-insp-row"><span class="k">Active rate</span><span class="v" data-bind="at-insp-hydro-rate">0.38 L/hr</span></div>' +
        '<div class="at-insp-row"><span class="k">Electrolytes</span><span class="v" data-bind="at-insp-hydro-lytes">7 tabs</span></div>' +
        '<div class="at-insp-row"><span class="k">Water weight</span><span class="v" data-bind="at-insp-hydro-weight">4.4 kg</span></div>' +
        '<div class="at-insp-row"><span class="k">Sources</span><span class="v" data-bind="at-insp-hydro-src">Streams, lakes</span></div>' +
      '</div>' +
      // ── Nutrition section (green-tinted, mirrors base ht-nut-head/cell) ──
      '<div class="at-insp-nut-head">' +
        '<span class="at-insp-nut-ico" aria-hidden="true">🍎</span>' +
        '<span class="at-insp-nut-title">Nutrition</span>' +
        '<span class="at-insp-nut-em">est. per day</span>' +
      '</div>' +
      '<div class="at-insp-rows at-insp-rows-nut">' +
        '<div class="at-insp-row"><span class="k">Calories</span><span class="v" data-bind="at-insp-nut-cals">--</span></div>' +
        '<div class="at-insp-row"><span class="k">Food weight</span><span class="v" data-bind="at-insp-nut-food">--</span></div>' +
        '<div class="at-insp-row"><span class="k">Protein</span><span class="v" data-bind="at-insp-nut-protein">--</span></div>' +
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

  // Nutrition heuristic — mirrors the hydration model so the panel can
  // present water + fuel side by side from the same trip draft.
  function getNutritionData(draft) {
    draft = draft || {};
    var intensity = draft.intensity || 'mod';
    var activity = draft.activity || 'Hiking';
    var crew = draft.crew || 'Solo';
    var baseCals;
    if (intensity === 'low') baseCals = 2200;
    else if (intensity === 'high') baseCals = 3600;
    else baseCals = 2800;
    if (activity === 'Hiking' || activity === 'hike') baseCals += 400;
    if (crew === 'Solo' || crew === 'solo') baseCals = Math.round(baseCals * 0.9);
    var cals = Math.round(baseCals / 50) * 50;
    var foodKg = Math.round((cals / 4000) * 100) / 100;
    var protein = Math.round(((cals * 0.15) / 4) / 5) * 5;
    return { cals: cals, foodKg: foodKg, protein: protein };
  }

  function mountHydrationTrackerFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};
    var hData = getHydrationData(draft);
    var nData = getNutritionData(draft);

    setBind(slotEl, 'at-insp-hydro-amt', hData.water.toFixed(1)); // unit is static in TEMPLATE — never inject HTML through setBind
    setBind(slotEl, 'at-insp-hydro-sub', '24h day · ' + (draft.activity || 'Hiking') + ' · ' + (draft.crew || 'Solo'));
    setBind(slotEl, 'at-insp-hydro-rate', hData.rate + ' L/hr');
    setBind(slotEl, 'at-insp-hydro-lytes', hData.lytes + ' tabs');
    setBind(slotEl, 'at-insp-hydro-weight', hData.water.toFixed(1) + ' kg');
    setBind(slotEl, 'at-insp-hydro-src', hData.sources);
    setBind(slotEl, 'at-insp-hydro-badge', hData.label);
    setBind(slotEl, 'at-insp-nut-cals', nData.cals.toLocaleString() + ' kcal/day');
    setBind(slotEl, 'at-insp-nut-food', nData.foodKg + ' kg');
    setBind(slotEl, 'at-insp-nut-protein', nData.protein + ' g');
  }

  // ── Nutrition section styles (green-tinted, mirrors base ht-nut-*) ──
  if (typeof document !== 'undefined' && !document.getElementById('ht-full-styles')) {
    var style = document.createElement('style');
    style.id = 'ht-full-styles';
    style.textContent =
      '.at-insp-nut-head { display:flex; align-items:center; gap:7px; margin:14px 0 6px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); } ' +
      '.at-insp-nut-ico { font-size:13px; } ' +
      '.at-insp-nut-title { font-family:Outfit,sans-serif; font-weight:800; font-size:10px; letter-spacing:1px; text-transform:uppercase; color:var(--success,#10b981); } ' +
      '.at-insp-nut-em { font-size:9px; font-weight:700; color:var(--text-tertiary,#64748b); margin-left:auto; text-transform:none; letter-spacing:0.3px; } ' +
      '.at-insp-rows-nut .at-insp-row { background:rgba(16,185,129,0.05); border:1px solid rgba(16,185,129,0.12); border-radius:var(--radius-sm,8px); padding:6px 10px; margin-bottom:4px; } ' +
      '.at-insp-rows-nut .at-insp-row .k { color:var(--success,#10b981); } ' +
      '.at-insp-rows-nut .at-insp-row .v { font-weight:800; }';
    document.head.appendChild(style);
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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountHydrationTrackerFull, unmountHydrationTrackerFull };

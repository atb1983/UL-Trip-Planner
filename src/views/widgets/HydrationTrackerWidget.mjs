/**
 * HydrationTrackerWidget.mjs — dashboard hydration tracker.
 * ==========================================================
 *
 * Quick hydration overview for the dashboard. Shows daily water
 * target, rate, electrolytes, and sources. Reads from trip draft
 * or uses sensible defaults.
 *
 * Mount: window.mountHydrationTrackerWidget(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  'use strict';

  var CSS = ''
    + '.ht-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.ht-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}'
    + '.ht-title{font-family:Outfit,sans-serif;font-weight:800;font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px}'
    + '.ht-emoji{font-size:14px}'
    + '.ht-hero{display:flex;align-items:center;gap:10px;margin-bottom:8px}'
    + '.ht-gauge{width:40px;height:40px;border-radius:10px;background:rgba(59,130,246,0.12);border:1px solid rgba(59,130,246,0.25);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0}'
    + '.ht-amt{font-family:Outfit,sans-serif;font-weight:850;font-size:20px;color:var(--text-primary,#f8fafc);line-height:1}'
    + '.ht-unit{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:700;margin-left:2px}'
    + '.ht-sub{font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px}'
    + '.ht-meta{display:flex;gap:8px}'
    + '.ht-cell{flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:6px 8px}'
    + '.ht-k{font-size:8px;color:var(--text-tertiary,#64748b);font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px}'
    + '.ht-v{font-family:Outfit,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc)}'
    + '.ht-mini-preview{display:flex;align-items:center;gap:8px;padding:4px 2px 6px}'
    + '.ht-mini-ico{width:36px;height:36px;border-radius:8px;background:rgba(59,130,246,0.12);border:1px solid rgba(59,130,246,0.25);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0}'
    + '.ht-mini-body{flex:1;min-width:0}'
    + '.ht-mini-name{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.3}'
    + '.ht-mini-sub{font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:700;margin-top:1px}'
    + '.widget-mini-preview .ht-body{display:none}'
    + '[data-widget-state="mini"] .ht-body{display:none!important}'
    + '@media (prefers-reduced-motion:reduce){.ht-gauge{transition:none!important}}'
    // ── Nutrition sub-section (green-tinted, mirrors hydration meta) ──
    + '.ht-nut-head{display:flex;align-items:center;gap:6px;margin:10px 0 6px}'
    + '.ht-nut-title{font-family:Outfit,sans-serif;font-weight:800;font-size:9px;letter-spacing:1px;text-transform:uppercase;color:var(--success,#10b981)}'
    + '.ht-nut-em{font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);margin-left:auto;text-transform:none;letter-spacing:0.3px}'
    + '.ht-cell.ht-nut-cell{background:rgba(16,185,129,0.07);border-color:rgba(16,185,129,0.2)}'
    + '.ht-cell.ht-nut-cell .ht-k{color:var(--success,#10b981)}';

  // Canonical escape helper (matches the sibling widgets' module-scope
  // `_esc` pattern — the widget interpolates user/draft-derived strings
  // into innerHTML at the output boundary, so escaping is mandatory).
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _fmtNum(n) {
    if (n == null || isNaN(n)) return '--';
    return String(n);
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

  // Nutrition heuristic — mirrors the hydration model so the widget can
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
    // Round to the nearest 50 kcal for a stable display value.
    var cals = Math.round(baseCals / 50) * 50;
    // ~4000 kcal/kg of packed food (nutrition-config consumables.kcalPerKg).
    var foodKg = Math.round((cals / 4000) * 100) / 100;
    // ~15% protein at 4 kcal/g, rounded to the nearest 5 g.
    var protein = Math.round(((cals * 0.15) / 4) / 5) * 5;
    return { cals: cals, foodKg: foodKg, protein: protein };
  }

  function mountHydrationTrackerWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();

    var draft = props.draft || readTripDraft() || {};
    var hData = getHydrationData(draft);
    var nData = getNutritionData(draft);

    var miniPreview = '<div class="widget-mini-preview ht-mini-preview">'
      + '<div class="ht-mini-ico" aria-hidden="true">💧</div>'
      + '<div class="ht-mini-body">'
        + '<div class="ht-mini-name">' + hData.water + ' L · ' + nData.cals.toLocaleString() + ' kcal</div>'
        + '<div class="ht-mini-sub">' + _esc(hData.label) + ' · est. nutrition</div>'
      + '</div>'
    + '</div>';

    var bodyHtml = '<div class="ht-body">'
      + '<div class="ht-hero">'
        + '<div class="ht-gauge" aria-hidden="true">💧</div>'
        + '<div>'
          + '<div class="ht-amt"><span id="ht-amt" data-bind="ht-amt">' + hData.water + '</span><span class="ht-unit">L/day</span></div>'
          + '<div class="ht-sub" id="ht-sub" data-bind="ht-sub">' + _esc(hData.label) + '</div>'
        + '</div>'
      + '</div>'
      + '<div class="ht-meta">'
        + '<div class="ht-cell"><div class="ht-k">Rate</div><div class="ht-v" id="ht-rate" data-bind="ht-rate">' + hData.rate + ' L/hr</div></div>'
        + '<div class="ht-cell"><div class="ht-k">Electrolytes</div><div class="ht-v" id="ht-lytes" data-bind="ht-lytes">' + hData.lytes + ' tabs</div></div>'
        + '<div class="ht-cell"><div class="ht-k">Sources</div><div class="ht-v" id="ht-src" data-bind="ht-src">' + _esc(hData.sources) + '</div></div>'
      + '</div>'
      // ── Nutrition & Hydration: calorie/fuel estimate from the same draft ──
      + '<div class="ht-nut-head"><span class="ht-nut-title" aria-hidden="true">🍎</span><span class="ht-nut-title">Nutrition</span><span class="ht-nut-em">est. per day</span></div>'
      + '<div class="ht-meta">'
        + '<div class="ht-cell ht-nut-cell"><div class="ht-k">Calories</div><div class="ht-v" id="ht-cals" data-bind="ht-cals">' + nData.cals.toLocaleString() + ' kcal</div></div>'
        + '<div class="ht-cell ht-nut-cell"><div class="ht-k">Food wt.</div><div class="ht-v" id="ht-food" data-bind="ht-food">' + nData.foodKg + ' kg</div></div>'
        + '<div class="ht-cell ht-nut-cell"><div class="ht-k">Protein</div><div class="ht-v" id="ht-protein" data-bind="ht-protein">' + nData.protein + ' g</div></div>'
      + '</div>'
    + '</div>';

    var h = window.BaseWidget.header('💧', 'Hydration & Nutrition', null, { titleId: 'ht-widget-title', i18nKey: 'widget.title.hydration' });

    slotEl.innerHTML = '<style>' + CSS + '</style>'
      + window.BaseWidget.container(
        '<div class="ht-root">' + h + miniPreview + bodyHtml + '</div>',
        'hydration-tracker-widget',
        { labelledBy: 'ht-widget-title' }
      );
  }

  function unmountHydrationTrackerWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountHydrationTrackerWidget = mountHydrationTrackerWidget;
    window.unmountHydrationTrackerWidget = unmountHydrationTrackerWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('HydrationTracker', {
        mount: mountHydrationTrackerWidget,
        unmount: unmountHydrationTrackerWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountHydrationTrackerWidget, unmountHydrationTrackerWidget };

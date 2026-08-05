/**
 * ScoreWidget.mjs — active trip Trip Score overview card.
 * ===============================================================
 *
 * Shows score dial, badge, advice text, and breakdown items.
 * Computes score from weather data when available, falls back
 * to atComputeWeatherScore (same as ScoreFullWidget).
 *
 * Mount contract:
 *   window.mountScoreWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountScoreWidget(slotEl) → clears slot
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext
 */

  'use strict';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('🛡️', 'Trip Score', null, {
      titleId: 'score-title',
      metaHtml: '<span class="w-meta" id="ov-scorecard-badge" data-bind="ov-scorecard-badge" style="background:rgba(6,182,212,0.12);color:#67e8f9;">--</span>',
      i18nKey: 'widget.title.tripScore'
    });
    return window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview" style="gap:10px;">' +
        '<span style="font-size:22px;" aria-hidden="true">🛡️</span>' +
        '<span data-bind="ov-scorecard-num" style="font-family:Outfit,sans-serif;font-weight:850;font-size:18px;color:var(--text-primary,#f8fafc);">--</span>' +
        '<span data-bind="ov-scorecard-badge" style="margin-left:auto;font-size:10px;font-weight:800;padding:2px 8px;border-radius:6px;background:rgba(6,182,212,0.12);color:#67e8f9;">--</span>' +
      '</div>' +
      '<div class="ov-scorecard-top">' +
        '<div class="ov-score-dial" id="ov-score-dial" style="--sc-pct:0;--sc-color:#06b6d4">' +
          '<div class="num"><b id="ov-scorecard-num" data-bind="ov-scorecard-num">--</b><div class="den">/ 100</div></div>' +
        '</div>' +
        '<div class="ov-scorecard-lead">' +
          '<div class="ov-scorecard-advice" id="ov-scorecard-advice" data-bind="ov-scorecard-advice">Loading score…</div>' +
          '<div class="ov-scorecard-sub" id="ov-scorecard-sub" data-bind="ov-scorecard-sub">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-score-breakdown" id="ov-score-breakdown">' +
        '<!-- Populated by mount -->' +
      '</div>' +
      '<div class="ov-score-base" id="ov-score-base">' +
        '<span>Base score <b>100</b></span>' +
        '<span>Deductions <b id="ov-score-ded-total" data-bind="ov-score-ded-total" style="color:#ff7675;">--</b></span>' +
      '</div>' +
      '<div class="ov-score-window" id="ov-score-window" data-bind="ov-score-window">--</div>',
      null,
      { labelledBy: 'score-title' }
    );
  })();

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var els = slotEl.querySelectorAll('[data-bind="' + key + '"]');
    for (var i = 0; i < els.length; i++) els[i].textContent = value;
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

  function mountScoreWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    // ── Compute score (must be BEFORE setBind calls below) ────
    // Tier 1: live weather data → compute deductions
    // Tier 2: atComputeWeatherScore fallback (same as ScoreFullWidget)
    // Tier 3: empty state (no draft / no data at all)
    var deductions = [];
    var totalDed = 0;
    var hasRealWeather = false;
    var score = null;

    // Tier 1: try live weather data
    try {
      if (typeof window !== 'undefined' && window.__tdWeatherService &&
          typeof window.__tdWeatherService.getWeatherData === 'function') {
        var origin = draft.origin || '';
        var wData = window.__tdWeatherService.getWeatherData(origin, false, 'live');
        if (wData && wData.current) {
          hasRealWeather = true;
          var c = wData.current;
          var wind = typeof c.wind === 'number' ? c.wind : 0;
          var rain = typeof c.rain === 'number' ? c.rain : 0;
          var temp = typeof c.temp === 'number' ? c.temp : 0;
          var feel = typeof c.feel === 'number' ? c.feel : (typeof c.temp === 'number' ? c.temp : 0);
          var uvi = typeof c.uvi === 'number' ? c.uvi : 0;
          if (wind >= 30) {
            var windPen = Math.round((wind - 25) * 1.2);
            deductions.push({ icon: '💨', label: 'Wind impact', val: windPen, pct: Math.min(100, windPen * 8) });
            totalDed += windPen;
          }
          if (rain >= 20) {
            var rainPen = Math.round(rain / 5);
            deductions.push({ icon: '🌧️', label: 'Rain impact', val: rainPen, pct: Math.min(100, rainPen * 5) });
            totalDed += rainPen;
          }
          if (feel <= 0 || temp >= 35) {
            var tempPen = feel <= 0 ? 10 : 8;
            deductions.push({ icon: '🌡', label: 'Temp impact', val: tempPen, pct: tempPen * 10 });
            totalDed += tempPen;
          }
          if (uvi >= 8) {
            var uvPen = 5;
            deductions.push({ icon: '☀️', label: 'UV exposure', val: uvPen, pct: 50 });
            totalDed += uvPen;
          }
        }
      }
    } catch (_) {}

    // Intensity adjustment
    var intensity = draft.intensity || 'mod';
    if (intensity === 'high') totalDed += 10;
    else if (intensity === 'low') totalDed -= 5;

    if (hasRealWeather || deductions.length > 0) {
      score = Math.max(0, Math.min(100, 100 - totalDed));
    }

    // Tier 2: fallback to atComputeWeatherScore (mirrors ScoreFullWidget)
    if (score == null) {
      if (typeof window !== 'undefined' && window.atComputeWeatherScore &&
          draft && (draft.origin || draft.destination)) {
        try {
          var fallbackSc = window.atComputeWeatherScore(draft);
          if (typeof fallbackSc === 'number') score = fallbackSc;
        } catch (_) {}
      }
    }

    // Tier 3: no data at all — show empty state
    if (score == null) {
      setBind(slotEl, 'ov-scorecard-num', '--');
      setBind(slotEl, 'ov-scorecard-badge', 'No data');
      setBind(slotEl, 'ov-scorecard-advice', draft.origin ? 'No weather data available. Set your home location.' : 'No active trip. Plan a trip to see a score.');
      setBind(slotEl, 'ov-scorecard-sub', draft.origin ? '--' : '--');
      setBind(slotEl, 'ov-score-ded-total', '--');
      setBind(slotEl, 'ov-score-window', '--');
      var bdElNoData = slotEl.querySelector('#ov-score-breakdown');
      if (bdElNoData) bdElNoData.innerHTML = '<div class="ov-score-clean" style="text-align:center;padding:8px;font-size:11px;color:var(--text-tertiary);">No data available</div>';
      return;
    }

    // ── Populate UI with computed score ───────────────────────

    // Dial
    setBind(slotEl, 'ov-scorecard-num', score);
    var dial = slotEl.querySelector('#ov-score-dial');
    if (dial && dial.style && typeof dial.style.setProperty === 'function') {
      dial.style.setProperty('--sc-pct', score);
      var dialColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f59e0b' : '#ef4444');
      dial.style.setProperty('--sc-color', dialColor);
    }

    // Badge
    var badgeLabel;
    if (score >= 80) { badgeLabel = 'Good'; }
    else if (score >= 60) { badgeLabel = 'Caution'; }
    else { badgeLabel = 'Danger'; }
    setBind(slotEl, 'ov-scorecard-badge', badgeLabel);

    // Advice
    var advice = score >= 80 ? 'Good conditions, no major concerns'
      : (score >= 60 ? 'Good conditions, with caution'
      : 'Challenging conditions — review advisories');
    setBind(slotEl, 'ov-scorecard-advice', advice);

    // Breakdown (from weather deductions, model-estimate adjustment, or clean)
    var bdEl = slotEl.querySelector('#ov-score-breakdown');
    var dedTotalText = '0';
    if (bdEl && typeof bdEl.innerHTML !== 'undefined') {
      var html = '';
      if (deductions.length > 0) {
        for (var i = 0; i < deductions.length; i++) {
          var d = deductions[i];
          html += '<div class="ov-score-subrow"><span class="si" aria-hidden="true">' + d.icon + '</span><span class="sl">' + d.label + '</span> <span class="sv">-' + d.val + '</span><div class="strack"><div class="sfill" style="width:' + d.pct + '%;"></div></div></div>';
        }
        dedTotalText = '-' + totalDed;
      } else if (score != null && score < 100) {
        // Score came from the route/forecast model (no live weather deductions).
        // Show the effective adjustment so Base 100 / Deductions agree with the score.
        var modelDed = 100 - score;
        html += '<div class="ov-score-subrow"><span class="si" aria-hidden="true">📊</span><span class="sl">Model adjustment</span> <span class="sv">-' + modelDed + '</span><div class="strack"><div class="sfill" style="width:' + Math.min(100, modelDed * 8) + '%;"></div></div></div>';
        dedTotalText = '-' + modelDed;
      } else {
        html += '<div class="ov-score-clean" style="text-align:center;padding:8px;font-size:11px;color:var(--text-tertiary);">✓ No deductions</div>';
      }
      bdEl.innerHTML = html;
    }

    setBind(slotEl, 'ov-score-ded-total', dedTotalText);

    // Window label
    var intensityLabels = { low: 'Mild conditions', mod: 'Moderate conditions', high: 'Challenging conditions' };
    setBind(slotEl, 'ov-score-window', intensityLabels[draft.intensity] || '--');

    // Update badge in header with score + color grade
    var badgeEl = slotEl.querySelector('#ov-scorecard-badge');
    if (badgeEl && badgeEl.style) {
      var badgeColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f59e0b' : '#ef4444');
      badgeEl.style.background = 'rgba(' + (score >= 80 ? '16,185,129' : (score >= 60 ? '245,158,11' : '239,68,68')) + ',0.15)';
      badgeEl.style.color = badgeColor;
      badgeEl.style.border = '1px solid ' + badgeColor;
    }


  }

  function unmountScoreWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountScoreWidget = mountScoreWidget;
    window.unmountScoreWidget = unmountScoreWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Score', {
        mount: mountScoreWidget,
        unmount: unmountScoreWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountScoreWidget, unmountScoreWidget };

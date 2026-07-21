/**
 * OverviewScoreWidget.mjs — active trip Trip Score overview card.
 * ===============================================================
 *
 * Shows score dial, badge, advice text, and breakdown items.
 * Computes score from atComputeWeatherScore logic.
 *
 * Mount contract:
 *   window.mountOverviewScoreWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountOverviewScoreWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="ov-card" id="ov-score-card">' +
      '<div class="ov-card-head">' +
        '<div class="ov-card-title"><span aria-hidden="true">🛡️</span> Trip Score</div>' +
        '<span class="ov-badge warning" id="ov-scorecard-badge" data-bind="ov-scorecard-badge">--</span>' +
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
      '<div class="ov-score-window" id="ov-score-window" data-bind="ov-score-window">--</div>' +
      '<button type="button" class="ov-open-link" id="ov-score-expand">Open trip score <span class="arw" aria-hidden="true">→</span></button>' +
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

  function computeWeatherScore(draft) {
    draft = draft || {};
    var base = 100;
    var intensity = draft.intensity || 'mod';
    var fcSource = draft.forecastSource || 'live';
    // Wind penalty
    var wind = (fcSource === 'mock') ? 18 : 32;
    if (wind >= 30) base -= Math.round((wind - 25) * 1.2);
    // Rain penalty
    var rain = (fcSource === 'mock') ? 10 : 30;
    if (rain >= 20) base -= Math.round(rain / 5);
    // Intensity adjustment
    if (intensity === 'high') base -= 10;
    else if (intensity === 'low') base += 5;
    return Math.max(0, Math.min(100, base));
  }

  function mountOverviewScoreWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    var score = computeWeatherScore(draft);
    if (typeof score !== 'number' || isNaN(score)) return;

    // Dial
    setBind(slotEl, 'ov-scorecard-num', score);
    var dial = slotEl.querySelector('#ov-score-dial');
    if (dial && dial.style && typeof dial.style.setProperty === 'function') {
      dial.style.setProperty('--sc-pct', score);
      var dialColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f1c40f' : '#ff7675');
      dial.style.setProperty('--sc-color', dialColor);
    }

    // Badge
    var badgeLabel, badgeClass;
    if (score >= 80) { badgeLabel = 'Good'; badgeClass = 'success'; }
    else if (score >= 60) { badgeLabel = 'Caution'; badgeClass = 'warning'; }
    else { badgeLabel = 'Danger'; badgeClass = ''; }
    setBind(slotEl, 'ov-scorecard-badge', badgeLabel);
    var badge = slotEl.querySelector('#ov-scorecard-badge');
    if (badge && badge.classList) {
      badge.classList.remove('success', 'warning', 'accent');
      if (badgeClass) badge.classList.add(badgeClass);
      else badge.classList.add('accent');
    }

    // Advice
    var advice = score >= 80 ? 'Good conditions, no major concerns'
      : (score >= 60 ? 'Good conditions, with caution'
      : 'Challenging conditions — review advisories');
    setBind(slotEl, 'ov-scorecard-advice', advice);

    // Breakdown: replicate heuristic penalties
    var deductions = [];
    var totalDed = 0;
    try {
      if (typeof window !== 'undefined' && window.__tdWeatherService &&
          typeof window.__tdWeatherService.getWeatherData === 'function') {
        var origin = draft.origin || '';
        var fcSource = draft.forecastSource || 'live';
        var wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
        if (wData && wData.current) {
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

    // Populate breakdown
    var bdEl = slotEl.querySelector('#ov-score-breakdown');
    if (bdEl && typeof bdEl.innerHTML !== 'undefined') {
      var html = '';
      for (var i = 0; i < deductions.length; i++) {
        var d = deductions[i];
        html += '<div class="ov-score-subrow"><span class="si" aria-hidden="true">' + d.icon + '</span><span class="sl">' + d.label + '</span><span class="sv">-' + d.val + '</span><div class="strack"><div class="sfill" style="width:' + d.pct + '%;"></div></div></div>';
      }
      if (deductions.length === 0) {
        html += '<div class="ov-score-clean" style="text-align:center;padding:8px;font-size:11px;color:var(--text-tertiary);">✓ No deductions</div>';
      }
      bdEl.innerHTML = html;
    }

    setBind(slotEl, 'ov-score-ded-total', '-' + totalDed);

    // Window label
    var intensityLabels = { low: 'Mild conditions', mod: 'Moderate conditions', high: 'Challenging conditions' };
    setBind(slotEl, 'ov-score-window', intensityLabels[draft.intensity] || '--');

    var card = slotEl.querySelector('#ov-score-card');
    if (card && card.style) card.style.borderLeft = '4px solid ' + (score >= 80 ? '#10b981' : (score >= 60 ? '#f1c40f' : '#ff7675'));

    // ── Wire: Open score detail button ──────────────────────────────
    var expandBtn = slotEl.querySelector('#ov-score-expand');
    if (expandBtn && typeof expandBtn.getAttribute === 'function' && expandBtn.getAttribute('data-wired-score') === null) {
      expandBtn.setAttribute('data-wired-score', '');
      expandBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalShowPanel === 'function') window.globalShowPanel('score');
        } catch (_) {}
      });
    }
  }

  function unmountOverviewScoreWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountOverviewScoreWidget = mountOverviewScoreWidget;
    window.unmountOverviewScoreWidget = unmountOverviewScoreWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('OverviewScore', {
        mount: mountOverviewScoreWidget,
        unmount: unmountOverviewScoreWidget
      });
    }
  }
})();

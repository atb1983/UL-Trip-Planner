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
          '<div class="num"><b id="ov-scorecard-num" data-bind="ov-scorecard-num">--</b></div>' +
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

  // ── Demo / API-key strategy (mirrors InsightsWidget) ───────────────
  // The score is only trustworthy with live weather. When the provider key
  // is missing, the header badge reads "Demo data" and doubles as the
  // entry point: tapping it opens a friendly dialog explaining why the
  // score is a preview and deep-links straight to the API-key
  // configuration (Preferences → API Keys). Without any live data it
  // reads "Limited data".
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try { return window.globalT(key) || fallback || key; } catch (_) {}
    }
    return fallback || key;
  }

  function _demoReason(wData) {
    try {
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return 'api-key';
      }
    } catch (_) {}
    if (!wData || !wData.current) return 'unavailable';
    return null;
  }

  function _openApiKeys() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) {}
  }

  // Friendly demo-data dialog, opened from the "Demo data" badge tap.
  function _openDemoDialog() {
    try {
      if (typeof window === 'undefined') return;
      if (typeof window.globalShowSharedModal !== 'function') {
        // No shared-modal runtime → jump straight to the API-key config.
        _openApiKeys();
        return;
      }
      var overlay = window.globalShowSharedModal({
        id: 'smc-score-demo',
        icon: '🎯',
        title: _t('widget.score.demo.dialog.title', 'Demo score'),
        bodyHtml:
          '<div style="display:flex;flex-direction:column;gap:12px;">' +
            '<p style="margin:0;font-size:12.5px;line-height:1.55;color:var(--text-secondary,#94a3b8);">' + _t('widget.score.demo.dialog.body', 'This Trip Score is a preview, not a live rating. It\u2019s estimated from your trip\u2019s intensity because a weather API key isn\u2019t connected yet. Add your free OpenWeather key to score real conditions at your destination.') + '</p>' +
            '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
              '<button type="button" data-score-demo-action="apikeys" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(6,182,212,0.45);background:rgba(6,182,212,0.16);color:#22d3ee;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;">' + _t('widget.score.demo.action.apiKey', 'Add API key') + '</button>' +
              '<button type="button" data-score-demo-action="dismiss" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;">' + _t('widget.score.demo.dialog.dismiss', 'Got it') + '</button>' +
            '</div>' +
          '</div>'
      });
      if (!overlay || typeof overlay.querySelector !== 'function') return;
      var apiBtn = overlay.querySelector('[data-score-demo-action="apikeys"]');
      if (apiBtn && typeof apiBtn.addEventListener === 'function') {
        apiBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (typeof window.globalCloseTopmostModal === 'function') window.globalCloseTopmostModal();
          setTimeout(function () { _openApiKeys(); }, 60);
        });
      }
      var gotItBtn = overlay.querySelector('[data-score-demo-action="dismiss"]');
      if (gotItBtn && typeof gotItBtn.addEventListener === 'function') {
        gotItBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (typeof window.globalCloseTopmostModal === 'function') window.globalCloseTopmostModal();
        });
      }
    } catch (_) {}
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

    // Demo / API-key strategy (mirrors InsightsWidget): when the score
    // cannot be computed from live weather, the badge reads "Demo data"
    // and doubles as the entry point — tapping it opens a friendly
    // explainer dialog deep-linked to the API-key configuration;
    // otherwise → "Limited data".
    var demoReason = !hasRealWeather ? _demoReason(wData) : null;
    var badgeEl = slotEl.querySelector('#ov-scorecard-badge');
    if (badgeEl && badgeEl.style) {
      if (demoReason) {
        badgeEl.style.background = 'rgba(245,158,11,0.15)';
        badgeEl.style.color = '#fbbf24';
        badgeEl.style.border = '1px solid rgba(245,158,11,0.45)';
      } else {
        var badgeColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f59e0b' : '#ef4444');
        badgeEl.style.background = 'rgba(' + (score >= 80 ? '16,185,129' : (score >= 60 ? '245,158,11' : '239,68,68')) + ',0.15)';
        badgeEl.style.color = badgeColor;
        badgeEl.style.border = '1px solid ' + badgeColor;
      }
    }
    if (demoReason === 'api-key') {
      // Keyboard-accessible badge: role=button + tabindex + Enter/Space
      // (repo a11y baseline — a clickable element must be operable by keyboard).
      setBind(slotEl, 'ov-scorecard-badge', 'Demo data');
      setBind(slotEl, 'ov-scorecard-advice', _t('widget.score.demo.advice', 'Demo score — add an OpenWeather API key for live conditions.'));
      setBind(slotEl, 'ov-scorecard-sub', _t('widget.score.demo.sub', 'Score preview based on trip intensity.'));
      if (badgeEl) {
        if (badgeEl.style) badgeEl.style.cursor = 'pointer';
        if (badgeEl.setAttribute) {
          badgeEl.setAttribute('role', 'button');
          badgeEl.setAttribute('tabindex', '0');
          badgeEl.setAttribute('aria-label', 'Demo data — add API key');
        }
        if (typeof badgeEl.addEventListener === 'function') {
          function openDemo(ev) {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            _openDemoDialog();
          }
          badgeEl.addEventListener('click', openDemo);
          badgeEl.addEventListener('keydown', function (ev) {
            if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
              if (ev.preventDefault) ev.preventDefault();
              openDemo(ev);
            }
          });
        }
      }
    } else if (demoReason === 'unavailable') {
      setBind(slotEl, 'ov-scorecard-badge', 'Limited data');
      // The grade advice ("Good conditions…") would contradict the
      // Limited-data badge — say plainly that this is a preview score.
      setBind(slotEl, 'ov-scorecard-advice', 'Score preview — live weather unavailable.');
      setBind(slotEl, 'ov-scorecard-sub', 'Heuristic estimate based on trip intensity.');
    }

    try {
      var card = slotEl.querySelector('.at-card');
      if (card && typeof card.addEventListener === 'function') {
        card.style.cursor = 'pointer';
        card.addEventListener('click', function (e) {
          if (e.target && e.target.closest && (e.target.closest('.wam-trigger') || e.target.closest('.wam-close-btn') || e.target.closest('.wam-menu') || e.target.closest('[role="button"]') || e.target.closest('button'))) {
            return;
          }
          if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('score'); } catch (_) {}
          }
        });
      }
    } catch (_) {}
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

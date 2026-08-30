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
    // Breakdown visibility toggle (user request): a canonical round header
    // action (same .widget-action-btn switch pattern as the Forecast trend /
    // timeline stats toggles) collapses/expands the deduction rows to save
    // height. Persisted under td_sc_breakdown_visible (missing key = show).
    var bdToggle = '<button type="button" class="widget-action-btn sc-bd-toggle" role="switch" aria-checked="true" aria-label="' + _t('widget.score.breakdown.toggle', 'Show or hide the score breakdown') + '" title="' + _t('widget.score.breakdown.toggle', 'Show or hide the score breakdown') + '">📋</button>';
    var h = window.BaseWidget.header('🛡️', 'Trip Score', null, {
      titleId: 'score-title',
      actionsHtml: bdToggle,
      // User request: the demo/score badge lives in the WIDGET BODY (not
      // the header) — the header keeps only the trip-window range chip.
      metaHtml: '<span class="ov-range-chip" id="ov-score-range" data-bind="ov-score-range" hidden></span>',
      i18nKey: 'widget.title.tripScore'
    });
    return window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview" style="gap:10px;">' +
        '<span style="font-size:22px;" aria-hidden="true">🛡️</span>' +
        '<span data-bind="ov-scorecard-num" style="font-family:Sora,sans-serif;font-weight:850;font-size:18px;color:var(--text-primary,#f8fafc);">--</span>' +
        // User request: the mini version showed the demo badge TWICE — the
        // canonical badge lives in the header (#ov-scorecard-badge); the
        // cyan duplicate in the mini preview is removed.
      '</div>' +
      '<div class="ov-scorecard-top">' +
        '<div class="ov-score-dial" id="ov-score-dial" style="--sc-pct:0;--sc-color:#06b6d4">' +
          '<div class="num"><b id="ov-scorecard-num" data-bind="ov-scorecard-num">--</b></div>' +
        '</div>' +
        '<div class="ov-scorecard-lead">' +
          '<div class="ov-scorecard-advice" id="ov-scorecard-advice" data-bind="ov-scorecard-advice">Loading score…</div>' +
          '<div class="ov-scorecard-sub" id="ov-scorecard-sub" data-bind="ov-scorecard-sub">--</div>' +
        '</div>' +
        // Data-quality / score badge — in the body (right edge), NOT the
        // header (user request). Populated by mount: score color when live
        // weather backed it, amber "Demo data" when not.
        '<span class="w-meta ov-scorecard-badge" id="ov-scorecard-badge" data-bind="ov-scorecard-badge" style="margin-left:auto;align-self:center;background:rgba(6,182,212,0.12);color:#67e8f9;">--</span>' +
      '</div>' +
      '<div class="ov-score-breakdown" id="ov-score-breakdown">' +
        '<!-- Populated by mount -->' +
      '</div>' +
      '<div class="ov-score-base" id="ov-score-base">' +
        '<span>Base score <b>100</b></span>' +
        '<span>Deductions <b id="ov-score-ded-total" data-bind="ov-score-ded-total" style="color:#ff7675;">--</b></span>' +
      '</div>',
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
  // reads "Demo data".
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try { return window.globalT(key) || fallback || key; } catch (_) {}
    }
    return fallback || key;
  }

  // ── Breakdown collapse (user request) ────────────────────────────
  // The deductions section (#ov-score-breakdown) can be collapsed to save
  // height via the canonical round header-action switch (same .widget-action-btn
  // pattern as the Forecast trend / timeline stats toggles). Persisted under
  // td_sc_breakdown_visible; missing key = visible.
  var SC_BD_KEY = 'td_sc_breakdown_visible';
  function _scBdVisible() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return true;
      var raw = window.localStorage.getItem(SC_BD_KEY);
      return raw === null ? true : raw !== '0';
    } catch (_) { return true; }
  }
  function _applyBdVisibility(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return;
      var vis = _scBdVisible();
      var btn = slotEl.querySelector('.sc-bd-toggle');
      var sec = slotEl.querySelector('#ov-score-breakdown');
      if (btn) btn.setAttribute('aria-checked', vis ? 'true' : 'false');
      if (sec) sec.hidden = !vis;
    } catch (_) { /* non-DOM slot (test mock) — skip */ }
  }
  function _wireBdToggle(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return;
      _applyBdVisibility(slotEl);
      var btn = slotEl.querySelector('.sc-bd-toggle');
      if (btn && typeof btn.addEventListener === 'function') {
        btn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var next = !_scBdVisible();
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.setItem(SC_BD_KEY, next ? '1' : '0');
            }
          } catch (_) { /* storage unavailable — state still applies in-memory */ }
          _applyBdVisibility(slotEl);
        });
      }
    } catch (_) { /* best-effort */ }
  }

  // Plugin enabled check (mirrors ScoreFullWidget / SummaryFullWidget):
  // the canonical seam is the persisted `plugin_<id>` flag, defaulting to
  // enabled when nothing is stored.
  function _pluginEnabled(id) {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled(id);
        if (window.localStorage) {
          var val = window.localStorage.getItem('plugin_' + id);
          if (val === 'false') return false;
          if (val === 'true') return true;
        }
      }
    } catch (_) {}
    return true;
  }

  function _demoReason(wData) {
    // Delegate isDemo detection to WeatherDemoState (single source of truth).
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return 'api-key';
      }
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
    // User request: "Add API key" lands the user directly on the relevant
    // API-key configuration right panel (Preferences → API Keys → provider
    // form). The shared DemoDataDialog module owns that deep-link; fall back
    // to the legacy modal path when the module isn't loaded.
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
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

  // Friendly demo-data dialog, opened from the "Demo data" badge tap. The
  // visual dialog + API-key deep link live in the shared DemoDataDialog
  // module (src/components/DemoDataDialog.mjs, loaded before this widget in
  // index-shell.html) so every demo-aware widget shows the same surface.
  // ScoreWidget stays thin: it only decides WHEN to show the demo state and
  // passes the score-specific copy keys.
  function _openDemoDialog() {
    if (typeof window === 'undefined') return;
    if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
      window.DemoDataDialog.open({
        providerKey: 'openweather',
        icon: '🎯',
        accent: '#06b6d4',
        accent2: '#0e7490',
        accentSoft: 'rgba(6,182,212,0.14)',
        accentBorder: 'rgba(6,182,212,0.4)',
        titleKey: 'widget.score.demo.dialog.title',
        titleFallback: 'Demo score',
        bodyKey: 'widget.score.demo.dialog.body',
        bodyFallback: 'This Trip Score is a preview, not a live rating. It\u2019s estimated from your trip\u2019s intensity because a weather API key isn\u2019t connected yet. Add your free OpenWeather key to score real conditions at your destination.',
        actionKey: 'widget.score.demo.action.apiKey',
        actionFallback: 'Add API key',
        dismissKey: 'widget.score.demo.dialog.dismiss',
        dismissFallback: 'Maybe later'
      });
      return;
    }
    // Legacy fallback: no shared module → jump straight to the API-key config.
    _openApiKeys();
  }

  // ── Card tap → full version in the modal right panel ────────────────
  function _openScoreFullPanel() {
    if (typeof window === 'undefined') return;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { window.globalOpenWidgetFullPanel('Score'); return; } catch (_) { /* fall through */ }
    }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.mountScoreFull === 'function') {
        var fullName = 'ScoreFull';
        if (typeof window.globalRightInspector.getPanel !== 'function' ||
            !window.globalRightInspector.getPanel(fullName)) {
          window.globalRightInspector.registerPanel(fullName, {
            mount: function (slotEl2, props2) { window.mountScoreFull(slotEl2, props2 || {}); },
            unmount: function (slotEl2) { if (typeof window.unmountScoreFull === 'function') window.unmountScoreFull(slotEl2); }
          });
        }
        window.globalRightInspector.mountPanel(fullName);
      }
    } catch (_) { /* best-effort */ }
  }

  function _clearScoreFullTap(slotEl) {
    if (slotEl && slotEl.__scoreFullTap && typeof slotEl.removeEventListener === 'function') {
      try { slotEl.removeEventListener('click', slotEl.__scoreFullTap); } catch (_) {}
    }
    try { delete slotEl.__scoreFullTap; } catch (_) { slotEl.__scoreFullTap = null; }
  }

  function _wireScoreFullTap(slotEl) {
    _clearScoreFullTap(slotEl);
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    var handler = function (event) {
      var target = event && event.target;
      // Interactive controls own their taps (⋯ menu trigger, buttons,
      // links, the demo badge) — only card-background taps open the full
      // version in the right panel.
      var interactive = target && target.closest
        ? target.closest('button, input, a, select, textarea, .wam-trigger, [role="button"]')
        : null;
      if (interactive) return;
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      _openScoreFullPanel();
    };
    slotEl.__scoreFullTap = handler;
    slotEl.addEventListener('click', handler);
  }

  function mountScoreWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    // ── Compute score (must be BEFORE setBind calls below) ────
    // CANONICAL: one shared algorithm (window.atComputeTripScore, owned by
    // ActiveTripView) — the exact same number the hero ring and the full
    // panel show (user request: at-ov-score must match this widget).
    // Falls back to the self-contained live-weather math below only when
    // the canonical isn't available (older bundle / sandbox).
    var deductions = [];
    var totalDed = 0;
    var hasRealWeather = false;
    var score = null;
    var wData = null;

    try {
      if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
        var info = window.atComputeTripScore(draft);
        if (info && typeof info.score === 'number' && !isNaN(info.score)) {
          score = info.score;
          deductions = info.deductions || [];
          totalDed = 100 - score;
          hasRealWeather = !!info.hasLiveWeather;
        }
      }
    } catch (_) {}

    // Fallback: live weather data → compute deductions (same algorithm).
    if (score == null) {
      try {
        var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
        if (ws && typeof ws.getWeatherData === 'function') {
          var origin = draft.origin || '';
          if (!origin && typeof window.localStorage !== 'undefined') {
            try {
              var dRaw = window.localStorage.getItem('td_shell_designer_draft');
              if (dRaw) {
                var d = JSON.parse(dRaw);
                if (d && d.origin) origin = d.origin;
              }
            } catch (_) {}
          }
          wData = ws.getWeatherData(origin || 'Mock City', false, 'live');
          // Score parity + trip-window scoping (user request): the score
          // covers ONLY the trip's range — window the fallback data the
          // same way the canonical atComputeTripScore does.
          if (wData && typeof window !== 'undefined' &&
              typeof window.atAggregateWeather === 'function') {
            try { wData = window.atAggregateWeather(wData, draft); } catch (_) {}
          }
          if (wData && wData.current) {
            hasRealWeather = true;
            var c = wData.current;
            var wind = typeof c.wind === 'number' ? c.wind : 0;
            var rain = typeof c.rain === 'number' ? c.rain : 0;
            var temp = typeof c.temp === 'number' ? c.temp : 0;
            // Providers format feels-like as a string ("-8°C") — parse it
            // so the cold penalty matches the canonical algorithm.
            var feel;
            if (typeof c.feel === 'number') feel = c.feel;
            else if (c.feel != null) {
              var _swFeel = parseFloat(String(c.feel));
              feel = isNaN(_swFeel) ? (typeof c.temp === 'number' ? c.temp : 0) : _swFeel;
            } else feel = typeof c.temp === 'number' ? c.temp : 0;
            var uvi = typeof c.uvi === 'number' ? c.uvi : 0;
            if (wind >= 30) {
              var windPen = Math.round((wind - 25) * 1.2);
              deductions.push({ icon: '💨', label: 'Wind impact', val: windPen, pct: Math.min(100, windPen * 8) });
              totalDed += windPen;
            }
            // Rain threshold parity (bug 2026-08 audit): the canonical
            // WX_THRESH.RAIN is 30 — this fallback must never deduct at
            // 20% (it did) or the widget score would disagree with the
            // hero ring and the full panel.
            if (rain >= 30) {
              var rainPen = Math.round(rain / 5);
              deductions.push({ icon: '🌧️', label: 'Rain impact', val: rainPen, pct: Math.min(100, rainPen * 5) });
              totalDed += rainPen;
            }
            // Severity-scaled cold penalty — mirrors the canonical
            // atComputeTripScore (window.atColdPenalty).
            if (feel <= 2 || temp >= 35) {
              var tempPen;
              if (temp >= 35) tempPen = 8;
              else if (typeof window !== 'undefined' && typeof window.atColdPenalty === 'function') tempPen = window.atColdPenalty(feel);
              else tempPen = feel <= 0 ? 12 : 8;
              if (tempPen > 0) {
                deductions.push({ icon: '🌡', label: 'Temp impact', val: tempPen, pct: Math.min(100, tempPen * 10) });
                totalDed += tempPen;
              }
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

      // Fallback to atComputeWeatherScore (same algorithm; mirrors
      // ScoreFullWidget) — used when there is no live weather at all.
      if (score == null) {
        if (typeof window !== 'undefined' && window.atComputeWeatherScore &&
            draft && (draft.origin || draft.destination)) {
          try {
            var fallbackSc = window.atComputeWeatherScore(draft);
            if (typeof fallbackSc === 'number') score = fallbackSc;
          } catch (_) {}
        }
      }
    }

    // ── Gear-pack gate (user request 2026-08) ─────────────────────
    // The Pack weight penalty is gearManager-owned: with the Gear Pack
    // plugin disabled the row is never rendered and the penalty is dropped
    // from the score (older bundles can still return a Pack weight row).
    var gearPluginOn = _pluginEnabled('gearManager');
    if (!gearPluginOn && deductions.length > 0) {
      var gearHidden = 0;
      var keptDeds = [];
      for (var gz = 0; gz < deductions.length; gz++) {
        if ((deductions[gz].label || '') === 'Pack weight') gearHidden += Number(deductions[gz].val) || 0;
        else keptDeds.push(deductions[gz]);
      }
      if (gearHidden > 0) {
        deductions = keptDeds;
        if (typeof score === 'number') {
          score = Math.min(100, score + gearHidden);
          totalDed = Math.max(0, 100 - score);
        }
      }
    }

      // Empty state: no data at all
      if (score == null) {
        setBind(slotEl, 'ov-scorecard-num', '--');
        setBind(slotEl, 'ov-scorecard-badge', 'No data');
        setBind(slotEl, 'ov-scorecard-advice', draft.origin ? 'No weather data available. Set your home location.' : 'No active trip. Plan a trip to see a score.');
        setBind(slotEl, 'ov-scorecard-sub', draft.origin ? '--' : '--');
        setBind(slotEl, 'ov-score-ded-total', '--');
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

    // Badge — the numeric score chip, mirroring the FULL panel's header
    // chip (user request: the normal widget repeated the grade — a
    // "Good/Caution/Danger" chip said exactly what the verdict line below
    // says. The chip now shows 77/100 and the verdict + sub lines own the
    // grade words, so no surface repeats information). Demo states still
    // override the chip to "Demo data" further down.
    setBind(slotEl, 'ov-scorecard-badge', score + '/100');

    // Advice + sub — mirrors the FULL panel verdict/sub copy exactly
    // (user request: the full version wins — both surfaces must show the
    // same text: “Well dialed / Strong readiness. No major concerns.”)
    var advice = score >= 80 ? 'Well dialed'
      : (score >= 60 ? 'Some caution needed'
      : '\u26A0\uFE0F Challenging conditions');
    var adviceSub = score >= 80 ? 'Strong readiness. No major concerns.'
      : (score >= 60 ? 'Good conditions, but review weather advisories.'
      : 'Difficult conditions \u2014 consider postponing or adjusting route.');
    setBind(slotEl, 'ov-scorecard-advice', advice);
    setBind(slotEl, 'ov-scorecard-sub', adviceSub);

    // Color-grade the advice + sub to match the dial —
    // >=80 success (green), 60-79 warning (amber), <60 critical (red).
    // Child elements have explicit CSS colors, so set on each directly.
    var leadColor = score >= 80 ? 'var(--success,#10b981)' : (score >= 60 ? 'var(--warning,#f59e0b)' : 'var(--critical,#ef4444)');
    var adviceEl = slotEl.querySelector('.ov-scorecard-advice');
    var subEl = slotEl.querySelector('.ov-scorecard-sub');
    if (adviceEl && adviceEl.style) adviceEl.style.color = leadColor;
    if (subEl && subEl.style) subEl.style.color = leadColor;
    // Color-grade the numeric score inside the dial and the header badge
    // to match the full panel (at-ov-score) — number + badge share the
    // same green/amber/red threshold.
    var numEl = slotEl.querySelector('#ov-scorecard-num');
    if (numEl && numEl.style) numEl.style.color = leadColor;
    var badgeEl = slotEl.querySelector('#ov-scorecard-badge');
    if (badgeEl && badgeEl.style) {
      var badgeBg = score >= 80 ? 'rgba(16,185,129,0.12)' : (score >= 60 ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)');
      var badgeFg = score >= 80 ? '#34d399' : (score >= 60 ? '#fbbf24' : '#f87171');
      var badgeBorder = score >= 80 ? 'rgba(16,185,129,0.45)' : (score >= 60 ? 'rgba(245,158,11,0.45)' : 'rgba(239,68,68,0.5)');
      badgeEl.style.background = badgeBg;
      badgeEl.style.color = badgeFg;
      badgeEl.style.border = '1px solid ' + badgeBorder;
    }

    // Trip-window badge (user request): the score covers ONLY the trip's
    // own range (start → start + duration) and the chip states it — same
    // range the Trip Insights & Warnings card shows. Hidden without a
    // start date (unscorable window).
    try {
      var rangeEl = slotEl.querySelector('#ov-score-range');
      if (rangeEl) {
        var rl = null;
        if (typeof window !== 'undefined' && typeof window.atTripRangeLabel === 'function') {
          try { rl = window.atTripRangeLabel(draft); } catch (_) {}
        }
        if (rl) {
          rangeEl.textContent = '\uD83D\uDDD3\uFE0F ' + rl;
          rangeEl.hidden = false;
        }
      }
    } catch (_) {}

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

    // (The old intensity window row — "Moderate conditions" — was
    // removed: it repeated the verdict/sub text, and at high intensity it
    // duplicated "Challenging conditions" verbatim. The full panel, the
    // canonical surface, has no such row.)

    // Demo / API-key strategy (mirrors InsightsWidget): when the score
    // cannot be computed from live weather, the badge reads "Demo data"
    // and doubles as the entry point — tapping it opens a friendly
    // explainer dialog deep-linked to the API-key configuration;
    // otherwise → "Demo data" too (user request: 'Limited data' reads as
    // demo data).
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
      // User request: the Demo badge + shared demo dialog are the demo
      // signal — the advice/sub keep showing the REAL score data.
      setBind(slotEl, 'ov-scorecard-badge', 'Demo data');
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
      // Same contract as 'api-key': badge + dialog explain, score data stays.
      setBind(slotEl, 'ov-scorecard-badge', 'Demo data');
    }

    // ── Breakdown collapse toggle (user request) ─────────────────────
    // Applies the persisted state (missing key = visible) + wires the
    // header 📋 switch. Runs last so the section keeps whatever the
    // render just wrote into it.
    _wireBdToggle(slotEl);

    // ── Card tap → full version in the modal right panel ──────────────
    // User request (TODO): tapping the Score card opens the FULL Score
    // version in the right inspector — same globalOpenWidgetFullPanel
    // contract as the Forecast/Insights widgets (ScoreFull registry
    // variant). Attached to the SLOT (the old .at-card query never matched
    // the Score TEMPLATE — dead wiring, hence the silent no-op). The demo
    // badge ([role=button]) keeps its own demo-dialog action.
    _wireScoreFullTap(slotEl);
  }

  function unmountScoreWidget(slotEl) {
    _clearScoreFullTap(slotEl);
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

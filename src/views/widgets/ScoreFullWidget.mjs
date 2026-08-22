/**
 * ScoreFullWidget.mjs — Trip Score inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_SCORE_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="score" id="at-insp-score" role="region" aria-labelledby="at-insp-score-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDFAF</span>' +
        '<span class="at-insp-panel-title" id="at-insp-score-title">Trip Score</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-score-badge">--/100</span>' +
      '</div>' +
      '<div class="at-insp-score-hero">' +
        '<div class="at-insp-score-ring" id="at-insp-score-ring" style="--ring-pct:0;--ring-color:var(--success,#10b981);">' +
          '<span class="rv"><b data-bind="at-insp-score-value">--</b><span class="rl">/ 100</span></span>' +
        '</div>' +
        '<div class="at-insp-score-lead">' +
          '<div class="at-insp-score-verdict" data-bind="at-insp-score-verdict">Loading score\u2026</div>' +
          '<div class="at-insp-score-sub" data-bind="at-insp-score-sub">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-score-subs" id="at-insp-score-subs">' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">\uD83D\uDCE1</span><span class="sl">Weather</span><span class="sv" data-bind="at-insp-score-s1">--</span><div class="strack"><div class="sfill" id="at-insp-score-s1-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">\uD83C\uDF92</span><span class="sl">Gear</span><span class="sv" data-bind="at-insp-score-s2">--</span><div class="strack"><div class="sfill" id="at-insp-score-s2-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">\uD83D\uDDFA\uFE0F</span><span class="sl">Route</span><span class="sv" data-bind="at-insp-score-s3">--</span><div class="strack"><div class="sfill" id="at-insp-score-s3-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">\uD83D\uDEE1\uFE0F</span><span class="sl">Safety</span><span class="sv" data-bind="at-insp-score-s4">--</span><div class="strack"><div class="sfill" id="at-insp-score-s4-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">\uD83D\uDCA7</span><span class="sl">Hydration</span><span class="sv" data-bind="at-insp-score-s5">--</span><div class="strack"><div class="sfill" id="at-insp-score-s5-fill" style="width:0%;"></div></div></div>' +
      '</div>' +
      // Real deduction rows with per-item reasons (populated at mount;
      // hidden when there are no live-weather deductions).
      '<div class="at-insp-score-deductions" id="at-insp-score-deductions" hidden>' +
        '<div class="at-insp-score-subhead">\u26A0\uFE0F Why the score dropped</div>' +
        '<div id="at-insp-score-dedlist"></div>' +
      '</div>' +
      // Pitch blend info (when applicable)
      '<div class="at-insp-score-pitch" id="at-insp-score-pitch" hidden>' +
        '<div class="at-insp-score-subhead">\uD83C\uDF92 Pitch quality blend (15%)</div>' +
        '<div id="at-insp-score-pitch-detail"></div>' +
      '</div>' +
      '<div class="at-insp-score-base">' +
        '<span>Base score <b>100</b></span>' +
        '<span>Deductions <b class="at-insp-score-dedtotal" data-bind="at-insp-score-dedtotal" style="color:var(--critical,#ef4444);">--</b></span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); }
    catch (_) {}
  }

  // ── Demo / API-key strategy (mirrors InsightsFullWidget) ───────────
  // The score is only trustworthy with live weather. When the provider key
  // is missing (or no live data came back), label the panel honestly and
  // offer an Add API key CTA that jumps straight to the API-key
  // configuration (right panel).
  function fetchWeatherData(draft) {
    try {
      var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
      if (ws && typeof ws.getWeatherData === 'function') {
        var origin = (draft && draft.origin) || '';
        if (!origin && typeof window.localStorage !== 'undefined') {
          try {
            var dRaw = window.localStorage.getItem('td_shell_designer_draft');
            if (dRaw) {
              var d = JSON.parse(dRaw);
              if (d && d.origin) origin = d.origin;
            }
          } catch (_) {}
        }
        return ws.getWeatherData(origin || 'Mock City', false, 'live');
      }
    } catch (_) {}
    return null;
  }

  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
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

  // Friendly demo-data dialog — parity with ScoreWidget: the "Demo data"
  // badge opens the SHARED DemoDataDialog (visual explainer + Add API key
  // deep-link to the OpenWeather config), never a local copy.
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
    _openApiKeys();
  }

  function mountScoreFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    // User request: the full panel must show a score even when there is
    // no ACTIVE trip — fall back to the trip designer draft (same seam the
    // dashboard ScoreWidget uses) so the panel stays informative.
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      try {
        var dRaw = window.localStorage.getItem('td_shell_designer_draft');
        if (dRaw) {
          var dd = JSON.parse(dRaw);
          if (dd && typeof dd === 'object') draft = dd;
        }
      } catch (_) {}
    }
    if (!draft) {
      setBind(slotEl, 'at-insp-score-value', '--');
      setBind(slotEl, 'at-insp-score-badge', '--');
      setBind(slotEl, 'at-insp-score-verdict', 'No active trip');
      setBind(slotEl, 'at-insp-score-sub', 'Plan a trip to see a readiness score.');
      setBind(slotEl, 'at-insp-score-dedtotal', '--');
      return;
    }

    var sc = null;
    if (typeof window !== 'undefined' && window.atComputeWeatherScore) {
      try { sc = window.atComputeWeatherScore(draft); } catch (_) {}
    }
    if (typeof sc !== 'number' || isNaN(sc)) {
      setBind(slotEl, 'at-insp-score-value', '--');
      setBind(slotEl, 'at-insp-score-badge', '--');
      setBind(slotEl, 'at-insp-score-verdict', 'No data');
      setBind(slotEl, 'at-insp-score-sub', 'Add a location to compute a score.');
      setBind(slotEl, 'at-insp-score-dedtotal', '--');
      return;
    }

    setBind(slotEl, 'at-insp-score-value', sc);
    setBind(slotEl, 'at-insp-score-badge', sc + '/100');
    var scVerdict = sc >= 80 ? 'Well dialed' : (sc >= 60 ? 'Some caution needed' : 'Challenging conditions');
    var scSub = sc >= 80 ? 'Strong readiness. No major concerns.' : (sc >= 60 ? 'Good conditions, but review weather advisories.' : 'Difficult conditions \u2014 consider postponing or adjusting route.');
    setBind(slotEl, 'at-insp-score-verdict', scVerdict);
    setBind(slotEl, 'at-insp-score-sub', scSub);

    var ded = 100 - sc;

    // Fetch live weather data for pitch blend detail
    var wData = fetchWeatherData(draft);
    var hasLiveWeather = !!(wData && wData.current);

    // Real deduction detail: fetch the canonical atComputeTripScore info so
    // the panel can show each penalty's amount AND why it was applied
    // (same deductions the hero breakdown lists). Falls back to the
    // synthetic category bars below when no canonical info is available.
    var canonicalInfo = null;
    try {
      if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
        canonicalInfo = window.atComputeTripScore(draft);
      }
    } catch (_) {}
    var realDeds = (canonicalInfo && Array.isArray(canonicalInfo.deductions)) ? canonicalInfo.deductions : [];
    // Footer total: prefer the SUM of the real rows so "Base − Deductions"
    // always agrees with the list (the pitch blend may otherwise make
    // 100 − score differ by a point).
    var realDedTotal = 0;
    for (var rdt = 0; rdt < realDeds.length; rdt++) {
      if (typeof realDeds[rdt].val === 'number') realDedTotal += realDeds[rdt].val;
    }
    if (realDedTotal > 0) ded = realDedTotal;
    setBind(slotEl, 'at-insp-score-dedtotal', '\u2212' + ded);

    var weatherPct, gearPct, routePct, safetyPct, hydroPct;
    var hasRealWeather = canonicalInfo && canonicalInfo.hasLiveWeather;
    if (realDeds.length > 0) {
      // Per-category summary from the REAL deductions so the top bars agree
      // with the rows below: weather = wind/rain/temp/UV, gear = pack weight.
      var catSums = { weather: 0, gear: 0 };
      for (var ri = 0; ri < realDeds.length; ri++) {
        var rd = realDeds[ri];
        if (rd.label === 'Pack weight') catSums.gear += rd.val;
        else catSums.weather += rd.val;
      }
      // Route/safety/hydration have no real penalty inputs — show as full readiness
      weatherPct = Math.max(0, 100 - Math.round(catSums.weather * 2.2));
      gearPct = Math.max(0, 100 - Math.round(catSums.gear * 4));
      routePct = 100;
      safetyPct = 100;
      hydroPct = 100;
    } else {
      // No live-weather deductions (intensity-heuristic path): keep the
      // legacy proportional split so the bars stay informative.
      weatherPct = Math.max(0, 100 - Math.round(ded * 0.4));
      gearPct = Math.max(0, 100 - Math.round(ded * 0.15));
      routePct = Math.max(0, 100 - Math.round(ded * 0.2));
      safetyPct = Math.max(0, 100 - Math.round(ded * 0.15));
      hydroPct = Math.max(0, 100 - Math.round(ded * 0.1));
    }
    setBind(slotEl, 'at-insp-score-s1', weatherPct + '/100');
    setBind(slotEl, 'at-insp-score-s2', gearPct + '/100');
    setBind(slotEl, 'at-insp-score-s3', routePct + '/100');
    setBind(slotEl, 'at-insp-score-s4', safetyPct + '/100');
    setBind(slotEl, 'at-insp-score-s5', hydroPct + '/100');

    // ── Per-deduction rows with reasons ────────────────────────────
    if (realDeds.length > 0) {
      var dedRows = '';
      for (var di = 0; di < realDeds.length; di++) {
        var dd = realDeds[di];
        var ddWhy = dd.why || ((dd.label === 'Temp impact') ? 'Temperature / wind-chill penalty' : (dd.label === 'Pack weight' ? 'Pack weight tier penalty' : 'See weather conditions'));
        var sevColor = dd.val >= 15 ? '#ef4444' : (dd.val >= 8 ? '#f59e0b' : '#10b981');
        dedRows += '<div class="at-insp-score-dedrow">' +
          '<div class="at-insp-score-dedhead"><span class="si" aria-hidden="true">' + (dd.icon || '\u26A0\uFE0F') + '</span>' +
            '<span class="sl">' + dd.label + '</span><span class="sv" style="color:' + sevColor + ';">\u2212' + dd.val + '</span></div>' +
          '<div class="at-insp-score-dedwhy" style="color:var(--text-secondary,#94a3b8);font-size:11px;margin-top:4px;">' + ddWhy + '</div>' +
          '<div class="strack"><div class="sfill" style="width:' + Math.min(100, dd.pct || dd.val * 10) + '%;background:' + sevColor + ';"></div></div>' +
        '</div>';
      }
      try {
        var dedList = slotEl.querySelector('#at-insp-score-dedlist');
        if (dedList) dedList.innerHTML = dedRows;
        var dedWrap = slotEl.querySelector('#at-insp-score-deductions');
        if (dedWrap) dedWrap.hidden = false;
      } catch (_) {}
    }

    // ── Pitch blend detail (when live weather + pitch available) ────
    if (hasRealWeather && canonicalInfo && typeof canonicalInfo.score === 'number') {
      // Try to get pitch score from the blend
      var pitchScore = null;
      try {
        if (typeof window !== 'undefined' && typeof window._computePitchScore === 'function' && wData && wData.current) {
          var pitchInput = {
            windSpeed: typeof wData.current.wind === 'number' ? wData.current.wind : 18,
            rain: typeof wData.current.rain === 'number' ? wData.current.rain : 20,
            temp: typeof wData.current.temp === 'number' ? Math.round(wData.current.temp) : 15,
            moonIllum: null
          };
          if (atIsPluginEnabled('celestial') && typeof window.atComputeLunarPhase === 'function') {
            try { var moon = window.atComputeLunarPhase(draft); if (moon) pitchInput.moonIllum = moon.illumination; } catch (_) {}
          }
          pitchScore = window._computePitchScore(pitchInput);
        }
      } catch (_) {}
      if (pitchScore != null) {
        var weatherScore = Math.round((sc - pitchScore * 0.15) / 0.85);
        var pitchDetail = 'Weather safety score: ' + weatherScore + '/100 (85% weight)\n' +
          'Campsite quality score: ' + pitchScore + '/100 (15% weight)\n' +
          'Blended: ' + sc + '/100';
        try {
          var pitchEl = slotEl.querySelector('#at-insp-score-pitch-detail');
          var pitchWrap = slotEl.querySelector('#at-insp-score-pitch');
          if (pitchEl && pitchWrap) {
            pitchEl.textContent = pitchDetail;
            pitchWrap.hidden = false;
          }
        } catch (_) {}
      }
    }

    // Mark categories with no real penalties
    if (realDeds.length > 0) {
      var noPenaltyCats = [];
      if (routePct === 100) noPenaltyCats.push('Route');
      if (safetyPct === 100) noPenaltyCats.push('Safety');
      if (hydroPct === 100) noPenaltyCats.push('Hydration');
      if (noPenaltyCats.length > 0) {
        var subEl = slotEl.querySelector('#at-insp-score-sub');
        if (subEl) {
          var existing = subEl.textContent || '';
          subEl.textContent = existing + ' \u2022 No penalty: ' + noPenaltyCats.join(', ');
        }
      }
    }

    try {
      var ringEl = slotEl.querySelector('#at-insp-score-ring');
      if (ringEl && ringEl.style) {
        ringEl.style.setProperty('--ring-pct', String(sc));
        // Color thresholds map to design tokens (success / warning / critical) —
        // Note: uses --warning instead of the banned legacy amber literal (AGENTS.md).
        ringEl.style.setProperty('--ring-color', sc >= 80 ? 'var(--success,#10b981)' : (sc >= 60 ? 'var(--warning,#f59e0b)' : 'var(--critical,#ef4444)'));
      }
    } catch (_) {}
    var fillIds = ['at-insp-score-s1-fill', 'at-insp-score-s2-fill', 'at-insp-score-s3-fill', 'at-insp-score-s4-fill', 'at-insp-score-s5-fill'];
    var fillPcts = [weatherPct, gearPct, routePct, safetyPct, hydroPct];
    for (var fi = 0; fi < fillIds.length; fi++) {
      try { var fEl = slotEl.querySelector('#' + fillIds[fi]); if (fEl && fEl.style) fEl.style.width = fillPcts[fi] + '%'; } catch (_) {}
    }

    // Demo / API-key strategy — parity with ScoreWidget: when the score
    // cannot be computed from live weather, the panel head badge reads
    // "Demo data" (gold, clickable → shared DemoDataDialog deep-linked to
    // the OpenWeather API-key config) or "Demo data" when no live
    // source is reachable. Same badge + copy as the dashboard widget so
    // both surfaces always agree.
    var demoReason = _demoReason(wData);
    if (demoReason === 'api-key') {
      // User request: the Demo badge + shared demo dialog are the demo
      // signal — the verdict/sub keep showing the REAL score data (the
      // badge was replaced, not the score). No "Demo score — add an API
      // key" verdict text.
      setBind(slotEl, 'at-insp-score-badge', 'Demo data');
      var dbadge = slotEl.querySelector('[data-bind="at-insp-score-badge"]');
      if (dbadge && dbadge.style) {
        dbadge.style.background = 'rgba(245,158,11,0.15)';
        dbadge.style.color = '#fbbf24';
        dbadge.style.border = '1px solid rgba(245,158,11,0.45)';
        dbadge.style.cursor = 'pointer';
        if (dbadge.setAttribute) {
          dbadge.setAttribute('role', 'button');
          dbadge.setAttribute('tabindex', '0');
          dbadge.setAttribute('aria-label', 'Demo data \u2014 add API key');
        }
        if (typeof dbadge.addEventListener === 'function') {
          function openDemo(ev) {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            _openDemoDialog();
          }
          dbadge.addEventListener('click', openDemo);
          dbadge.addEventListener('keydown', function (ev) {
            if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
              if (ev.preventDefault) ev.preventDefault();
              openDemo(ev);
            }
          });
        }
      }
    } else if (demoReason === 'unavailable') {
      // Same contract as 'api-key': badge + dialog explain, score data stays.
      setBind(slotEl, 'at-insp-score-badge', 'Demo data');
    }
  }

  function unmountScoreFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.ScoreFullTemplate = TEMPLATE;
    window.mountScoreFull = mountScoreFull;
    window.unmountScoreFull = unmountScoreFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ScoreFull', {
        mount: mountScoreFull,
        unmount: unmountScoreFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountScoreFull, unmountScoreFull };

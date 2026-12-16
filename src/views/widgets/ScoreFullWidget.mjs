/**
 * ScoreFullWidget.mjs — Trip Score inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_SCORE_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="score" id="at-insp-score" role="region" aria-labelledby="at-insp-score-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDFAF</span>' +
        '<span class="at-insp-panel-title" id="at-insp-score-title">' + _t('widget.title.tripScore', 'Trip Score') + '</span>' +
        '<span class="at-insp-head-right">' +
          // Trip-window badge (user request): the score covers ONLY the
          // trip's own range — start → start + duration — and the chip
          // states it (same range Trip Insights & Warnings shows).
          '<span class="at-insp-range-chip" id="at-insp-score-range" data-bind="at-insp-score-range" hidden></span>' +
          '<span class="at-insp-stale-chip" data-bind="at-insp-score-stale" hidden>' + _t('widget.score.stale.badge', 'Stale') + '</span>' +
          '<span class="at-insp-panel-badge" data-bind="at-insp-score-badge">--/100</span>' +
        '</span>' +
      '</div>' +
      '<div class="at-insp-score-hero">' +
        '<div class="at-insp-score-ring" id="at-insp-score-ring" style="--ring-pct:0;--ring-color:var(--success,#10b981);">' +
          '<span class="rv"><b data-bind="at-insp-score-value">--</b><span class="rl">/ 100</span></span>' +
        '</div>' +
        '<div class="at-insp-score-lead">' +
          '<div class="at-insp-score-verdict" data-bind="at-insp-score-verdict">' + _t('widget.score.loading', 'Loading score\u2026') + '</div>' +
          '<div class="at-insp-score-sub" data-bind="at-insp-score-sub">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-score-subs" id="at-insp-score-subs">' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">\uD83D\uDCE1</span><span class="sl">' + _t('widget.score.cat.weather', 'Weather') + '</span><span class="sv" data-bind="at-insp-score-s1">--</span><div class="strack"><div class="sfill" id="at-insp-score-s1-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-reason" id="at-insp-score-reason-w" data-bind="at-insp-score-reason-w" hidden></div>' +
        '<div class="at-insp-score-subrow" id="at-insp-score-row-s2"><span class="si" aria-hidden="true">\uD83C\uDF92</span><span class="sl">' + _t('widget.score.cat.gear', 'Gear') + '</span><span class="sv" data-bind="at-insp-score-s2">--</span><div class="strack"><div class="sfill" id="at-insp-score-s2-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-reason" id="at-insp-score-reason-g" data-bind="at-insp-score-reason-g" hidden></div>' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span><span class="sl">' + _t('widget.score.cat.route', 'Route') + '</span><span class="sv" data-bind="at-insp-score-s3">--</span><div class="strack"><div class="sfill" id="at-insp-score-s3-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-reason" id="at-insp-score-reason-r" data-bind="at-insp-score-reason-r" hidden></div>' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z"></path><path d="M9 12l2 2 4-4"></path></svg></span><span class="sl">' + _t('widget.score.cat.safety', 'Safety') + '</span><span class="sv" data-bind="at-insp-score-s4">--</span><div class="strack"><div class="sfill" id="at-insp-score-s4-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-reason" id="at-insp-score-reason-s" data-bind="at-insp-score-reason-s" hidden></div>' +
        '<div class="at-insp-score-subrow"><span class="si" aria-hidden="true">\uD83D\uDCA7</span><span class="sl">' + _t('widget.score.cat.hydration', 'Hydration') + '</span><span class="sv" data-bind="at-insp-score-s5">--</span><div class="strack"><div class="sfill" id="at-insp-score-s5-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-reason" id="at-insp-score-reason-h" data-bind="at-insp-score-reason-h" hidden></div>' +
        '<div class="at-insp-score-subrow" id="at-insp-score-s6" hidden><span class="si" aria-hidden="true">\uD83C\uDF92</span><span class="sl">' + _t('widget.score.cat.campsite', 'Campsite quality') + '</span><span class="sv" data-bind="at-insp-score-s6">--</span><div class="strack"><div class="sfill" id="at-insp-score-s6-fill" style="width:0%;"></div></div></div>' +
        '<div class="at-insp-score-reason" id="at-insp-score-reason-c" data-bind="at-insp-score-reason-c" hidden></div>' +
      '</div>' +
      // Real deduction rows with per-item reasons (populated at mount;
      // hidden when there are no live-weather deductions).
      '<div class="at-insp-score-deductions" id="at-insp-score-deductions" hidden>' +
        '<div class="at-insp-score-subhead">\u26A0\uFE0F ' + _t('widget.score.whyTitle', 'Why the score dropped') + '</div>' +
        '<div id="at-insp-score-dedlist"></div>' +
      '</div>' +
      // Pitch blend info (when applicable). User request (2026-08): styled
      // like the deduction rows (same .at-insp-score-dedrow chrome — icon +
      // label + value head, why-line beneath) instead of a one-off box, so
      // the panel's rows all read the same.
      '<div class="at-insp-score-dedrow at-insp-score-pitch" id="at-insp-score-pitch" hidden>' +
        '<div class="at-insp-score-dedhead">' +
          '<span class="si" aria-hidden="true">\uD83C\uDF92</span>' +
          '<span class="sl">' + _t('widget.score.pitchBlendRow', 'Pitch quality blend (15%)') + '</span>' +
          '<span class="sv" data-bind="at-insp-score-pitch-total">--</span>' +
        '</div>' +
        '<div class="at-insp-score-dedwhy" id="at-insp-score-pitch-detail"></div>' +
      '</div>' +
      '<div class="at-insp-score-base">' +
        '<span>' + _t('widget.score.base', 'Base score') + ' <b>100</b></span>' +
        '<span>' + _t('widget.score.deductions', 'Deductions') + ' <b class="at-insp-score-dedtotal" data-bind="at-insp-score-dedtotal" style="color:var(--critical,#ef4444);">--</b></span>' +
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
      // Route through the canonical AT weather accessor when loaded (same
      // reclaim as the Pitch surfaces + ScoreWidget): it installs/claims
      // the live bridge and never silently serves a mock payload left on
      // the legacy seam. The legacy chain remains only as the standalone
      // fallback (sandboxes without the AT bridge).
      var ws = null;
      if (typeof window !== 'undefined' && typeof window.atWxService === 'function') {
        try { ws = window.atWxService(); } catch (_) { ws = null; }
      }
      if (!ws && typeof window !== 'undefined') {
        ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
      }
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
        var wData = ws.getWeatherData(origin || 'Mock City', false, 'live');
        // Score parity + trip-window scoping (user request): the score
        // covers ONLY the trip's range — window the payload the same way
        // the canonical atComputeTripScore does (worst day of the range).
        if (wData && typeof window !== 'undefined' &&
            typeof window.atAggregateWeather === 'function') {
          try { return window.atAggregateWeather(wData, draft); } catch (_) { /* raw below */ }
        }
        return wData;
      }
    } catch (_) {}
    return null;
  }

  // Color thresholds shared by the ring, the verdict line and every
  // category value: >=80 green (success), 60–79 amber (warning), <60 red
  // (critical). Same tokens the ring uses; non-numeric (n/a) values stay
  // neutral. (User request: the corner alert chip was removed — the graded
  // verdict + sub lines carry the advice instead.)
  function _gradedColor(pct) {
    if (typeof pct !== 'number' || isNaN(pct)) return '';
    if (pct >= 80) return 'var(--success,#10b981)';
    if (pct >= 60) return 'var(--warning,#f59e0b)';
    return 'var(--critical,#ef4444)';
  }
  function _setGradedColor(slotEl, bindKey, pct) {
    if (!slotEl || !bindKey) return;
    try {
      var el = slotEl.querySelector('[data-bind="' + bindKey + '"]');
      if (el && el.style) el.style.color = _gradedColor(pct);
    } catch (_) {}
  }

  // Plugin enabled check (mirrors ActiveTripFullWidget, SummaryFullWidget)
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

  function _t(key, fallback, vars) {
    var s = fallback;
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try { s = window.globalT(key) || fallback || key; } catch (_) {}
    }
    if (vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) {
          s = s.split('{' + vk + '}').join(String(vars[vk]));
        }
      }
    }
    return s;
  }

  function _resolveWhy(ded) {
    if (!ded) return '';
    if (ded.whyParts && ded.whyParts.length) {
      var parts = [];
      for (var i = 0; i < ded.whyParts.length; i++) {
        var p = ded.whyParts[i];
        if (p && p.key) parts.push(_t(p.key, p.fallback || '', p.vars));
        else if (p && p.fallback) parts.push(p.fallback);
      }
      if (parts.length) return parts.join(' · ');
    }
    return ded.why || '';
  }

  // Canonical deduction label → i18n key (user request 2026-09): the
  // canonical emits English labels that internal grouping matches on; the
  // RENDER layer localizes. Unknown labels fall back to the label itself.
  var _DED_LABEL_KEYS = {
    'Wind impact': 'wind',
    'Rain impact': 'rain',
    'Temp impact': 'temp',
    'UV exposure': 'uv',
    'Pack weight': 'pack',
    'Missing essentials': 'essentials',
    'Route pacing': 'route',
    'Night safety': 'night',
    'No headlamp': 'headlamp',
    'Hydration demand': 'hydration',
    'Tick season': 'tick',
    'Hunting season': 'hunting'
  };
  function _dedLabel(label) {
    var k = _DED_LABEL_KEYS[label];
    return k ? _t('widget.score.ded.' + k, label) : (label || '');
  }
  function _escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _dedWhyFallback(label, val) {
    if (label === 'Temp impact') return _t('widget.score.ded.whyTemp', 'Temperature / wind-chill penalty');
    // A −0 Pack weight row is the "nothing packed yet" statement, not a tier
    // penalty: the canonical emits the row at 0 with no `why` precisely so
    // this copy lives here and can be localized.
    if (label === 'Pack weight') {
      return val === 0
        ? _t('widget.score.ded.whyPackEmpty', 'Nothing packed yet \u2014 packed carry weight is 0, so no weight penalty')
        : _t('widget.score.ded.whyPack', 'Pack weight tier penalty');
    }
    return _t('widget.score.ded.whySee', 'See weather conditions');
  }

  // Demo data means the provider is serving its demo fixtures because no key
  // is configured. A missing/stale forecast is NOT demo data — it is a data
  // gap, already stated by the verdict copy — so this seam never turns
  // "unavailable" into the demo badge (user report: a stale forecast badged
  // "Demo data — add API key").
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
  // Show a companion “why” line under one of the category score rows
  // (user request: each at-insp-score needs a reasoning section).
  function _fillReason(slotEl, id, text) {
    try {
      if (!slotEl || !id || text == null) return;
      var el = slotEl.querySelector('#' + id);
      if (!el) return;
      el.textContent = String(text);
      el.hidden = false;
    } catch (_) {}
  }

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
    // CANONICAL single source of truth (user request): this panel is opened
    // FROM the designer's env score card (tap-to-full), so it must resolve
    // the SAME live designer state through the SAME tdEnvScoreDraft resolver
    // the card uses — never a stale persisted draft with an old trip range.
    // Falls back to the active-trip draft, then the designer's persisted
    // draft, so the panel stays informative outside the designer too.
    if (!draft && typeof window !== 'undefined' && typeof window.tdEnvScoreDraft === 'function') {
      try { draft = window.tdEnvScoreDraft(); } catch (_) { draft = null; }
    }
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      try {
        var _draftKey = (typeof window.tdDraftKey === 'function')
          ? window.tdDraftKey() : 'td_shell_designer_draft';
        var dRaw = window.localStorage.getItem(_draftKey);
        if (dRaw) {
          var dd = JSON.parse(dRaw);
          if (dd && typeof dd === 'object') draft = dd;
        }
      } catch (_) {}
    }
    // ONE shape for the canonical scorer (same tdEnvScoreDraft resolver the
    // Conditions card and the Score widget use). A raw trip draft here carried
    // route distance/effort the card did not, so the full panel could show a
    // third number for the same trip (user report 2026-10-18).
    if (draft && typeof window !== 'undefined' && typeof window.tdEnvScoreDraft === 'function') {
      try {
        var _normDraft = window.tdEnvScoreDraft(draft);
        if (_normDraft) draft = _normDraft;
      } catch (_) { /* keep the draft as resolved */ }
    }
    if (!draft) {
      setBind(slotEl, 'at-insp-score-value', '--');
      setBind(slotEl, 'at-insp-score-badge', '--');
      setBind(slotEl, 'at-insp-score-verdict', _t('widget.score.empty.noActiveTrip', 'No active trip'));
      setBind(slotEl, 'at-insp-score-sub', _t('widget.score.empty.planTrip', 'Plan a trip to see a readiness score.'));
      setBind(slotEl, 'at-insp-score-dedtotal', '--');
      return;
    }

    var sc = null;
    if (typeof window !== 'undefined' && window.atComputeWeatherScore) {
      try { sc = window.atComputeWeatherScore(draft); } catch (_) {}
    }
    if (typeof sc !== 'number' || isNaN(sc)) {
      var isOverdue = typeof window !== 'undefined' && window.atActiveTripOverdue && window.atActiveTripOverdue();
      setBind(slotEl, 'at-insp-score-value', '--');
      setBind(slotEl, 'at-insp-score-badge', '--');
      setBind(slotEl, 'at-insp-score-verdict', isOverdue ? _t('widget.score.empty.overdueVerdict', 'Score unavailable — trip window has passed.') : (draft && draft.origin ? _t('widget.score.empty.noForecastShort', 'No forecast available') : _t('widget.score.empty.noData', 'No data')));
      setBind(slotEl, 'at-insp-score-sub', isOverdue ? _t('widget.score.empty.overdueSub', 'The planned trip window has ended.') : (draft && draft.origin ? _t('widget.score.empty.addSource', 'Add a weather source to score this trip.') : _t('widget.score.empty.addLocation', 'Add a location to compute a score.')));
      setBind(slotEl, 'at-insp-score-dedtotal', '--');
      return;
    }

    setBind(slotEl, 'at-insp-score-value', sc);
    setBind(slotEl, 'at-insp-score-badge', sc + '/100');

    // Color-grade the panel badge to match the score ring —
    // same green/amber/red threshold as the widget badge.
    try {
      var panelBadge = slotEl.querySelector('[data-bind="at-insp-score-badge"]');
      if (panelBadge && panelBadge.style && !panelBadge.style.cursor) {
        var pBg = sc >= 80 ? 'rgba(16,185,129,0.12)' : (sc >= 60 ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)');
        var pFg = sc >= 80 ? '#34d399' : (sc >= 60 ? '#fbbf24' : '#f87171');
        var pBd = sc >= 80 ? 'rgba(16,185,129,0.45)' : (sc >= 60 ? 'rgba(245,158,11,0.45)' : 'rgba(239,68,68,0.5)');
        panelBadge.style.background = pBg;
        panelBadge.style.color = pFg;
        panelBadge.style.border = '1px solid ' + pBd;
      }
    } catch (_) {}

    // Trip-window badge (user request): the score covers ONLY the trip's
    // own range (start → start + duration); the chip states it — same
    // range Trip Insights & Warnings shows. Hidden without a start date.
    try {
      var rangeEl = slotEl.querySelector('#at-insp-score-range');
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

    var scVerdict = sc >= 80 ? _t('widget.score.verdict.great', 'Well dialed') : (sc >= 60 ? _t('widget.score.verdict.ok', 'Some caution needed') : '\u26A0\uFE0F ' + _t('widget.score.verdict.tough', 'Challenging conditions'));
    var scSub = sc >= 80 ? _t('widget.score.advice.great', 'Strong readiness. No major concerns.') : (sc >= 60 ? _t('widget.score.advice.ok', 'Good conditions, but review weather advisories.') : _t('widget.score.advice.tough', 'Difficult conditions — consider postponing or adjusting route.'));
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
        // ONE input, like the scorecard this panel opens: the shared resolver
        // carries the POSITION the Conditions card fetched for, so the number a
        // full panel shows cannot come from a different reading of the trip
        // than the number under it (user report: "1 source of truth pls").
        var _fullDraft = (typeof window.tdEnvScoreDraft === 'function')
          ? (window.tdEnvScoreDraft(draft) || draft) : draft;
        canonicalInfo = window.atComputeTripScore(_fullDraft);
      }
    } catch (_) {}
    var realDeds = (canonicalInfo && Array.isArray(canonicalInfo.deductions)) ? canonicalInfo.deductions : [];
    var scoreStale = !!(canonicalInfo && canonicalInfo.stale === true);
    // Plugin gates: the Gear Pack (gearManager) owns the Pack weight
    // penalty; the Pitch Guide (pitch) owns Campsite quality. When a
    // plugin is disabled its row + penalty must disappear entirely.
    var gearPluginOn = _pluginEnabled('gearManager');
    // Footer total: prefer the SUM of the real rows so "Base − Deductions"
    // always agrees with the list (the pitch blend may otherwise make
    // 100 − score differ by a point). Pack weight rows are excluded when
    // gearManager is disabled — no gear row, no gear penalty.
    var realDedTotal = 0;
    var gearDedTotal = 0;
    for (var rdt = 0; rdt < realDeds.length; rdt++) {
      var rdr = realDeds[rdt];
      if (typeof rdr.val !== 'number') continue;
      if (!gearPluginOn && (rdr.label === 'Pack weight' || rdr.label === 'Missing essentials')) {
        gearDedTotal += rdr.val;
        continue;
      }
      realDedTotal += rdr.val;
    }
    if (realDedTotal > 0) ded = realDedTotal;
    setBind(slotEl, 'at-insp-score-dedtotal', '\u2212' + ded);

    // Gear-pack gate: with the Gear Pack plugin disabled the gear penalty
    // is dropped from the displayed score TOO, so the ring, badge, footer
    // and the hidden gear row can never disagree.
    if (!gearPluginOn && gearDedTotal > 0 && typeof sc === 'number' && !isNaN(sc)) {
      sc = Math.min(100, sc + gearDedTotal);
      setBind(slotEl, 'at-insp-score-value', sc);
      setBind(slotEl, 'at-insp-score-badge', sc + '/100');
      var scV2 = sc >= 80 ? _t('widget.score.verdict.great', 'Well dialed') : (sc >= 60 ? _t('widget.score.verdict.ok', 'Some caution needed') : '\u26A0\uFE0F ' + _t('widget.score.verdict.tough', 'Challenging conditions'));
      var scS2 = sc >= 80 ? _t('widget.score.advice.great', 'Strong readiness. No major concerns.') : (sc >= 60 ? _t('widget.score.advice.ok', 'Good conditions, but review weather advisories.') : _t('widget.score.advice.tough', 'Difficult conditions — consider postponing or adjusting route.'));
      setBind(slotEl, 'at-insp-score-verdict', scV2);
      setBind(slotEl, 'at-insp-score-sub', scS2);
      if (realDedTotal === 0) {
        // No other real rows: base − deductions must still agree with the ring.
        ded = Math.max(0, 100 - sc);
        setBind(slotEl, 'at-insp-score-dedtotal', '\u2212' + ded);
      }
    }

    var weatherPct, gearPct, routePct, safetyPct, hydroPct;
    var hasRealWeather = canonicalInfo && canonicalInfo.hasLiveWeather;
    // Route readiness is real planning math (user request): the canonical
    // score emits a 'Route pacing' deduction when distance ÷ duration
    // exceeds the activity's daily capacity. Missing distance OR duration
    // ⇒ the route cannot be scored — the row shows —/100 instead of a
    // fabricated 100/100.
    var routePenVal = null;
    var hasRouteData = !!(draft && Number(draft.distance) > 0 && Number(draft.durationDays) > 0);
    for (var rp = 0; rp < realDeds.length; rp++) {
      if (realDeds[rp].label === 'Route pacing' && typeof realDeds[rp].val === 'number') routePenVal = realDeds[rp].val;
    }
    // Older bundles may not emit a Route pacing row even when the canonical
    // helper scored one — ask it directly (0 = route fits the activity capacity).
    if (routePenVal == null && typeof window !== 'undefined' && typeof window.atComputeRoutePenalty === 'function') {
      try { routePenVal = Number(window.atComputeRoutePenalty(draft)) || 0; } catch (_) {}
    }
    // Safety (night/darkness) is real risk math too: 'Night safety'
    // deduction from the canonical, or the shared helper. Missing start
    // time ⇒ unscorable ⇒ the row shows —/100 with a hint.
    // Safety = 'Night safety' + 'No headlamp' + 'Tick season' + 'Hunting
    // season' (the headlamp and seasonal-hazard penalties are stacked onto
    // Safety by the canonical score; all feed this row).
    var safetyPenVal = null;
    var safetyCanScore = true;
    var safetyHelperPresent = false;
    for (var snp = 0; snp < realDeds.length; snp++) {
      if ((realDeds[snp].label === 'Night safety' || realDeds[snp].label === 'No headlamp' || realDeds[snp].label === 'Tick season' || realDeds[snp].label === 'Hunting season') && typeof realDeds[snp].val === 'number') {
        safetyPenVal = (safetyPenVal == null ? 0 : safetyPenVal) + realDeds[snp].val;
      }
    }
    if (safetyPenVal == null && typeof window !== 'undefined' && typeof window.atComputeSafetyPenalty === 'function') {
      safetyHelperPresent = true;
      try {
        var sInfo = window.atComputeSafetyPenalty(draft);
        if (sInfo && typeof sInfo.canScore === 'boolean') {
          safetyCanScore = sInfo.canScore;
          safetyPenVal = Number(sInfo.val) || 0;
        } else safetyPenVal = 0;
      } catch (_) { safetyPenVal = 0; }
    } else if (safetyPenVal == null) {
      safetyPenVal = 0;
    }
    // Hydration (water demand): heat × effort from the canonical helper.
    // Needs live weather temp — unscorable ⇒ the row shows n/a.
    var hydPenVal = null;
    var hydCanScore = true;
    var hydHelperPresent = false;
    for (var hzp = 0; hzp < realDeds.length; hzp++) {
      if (realDeds[hzp].label === 'Hydration demand' && typeof realDeds[hzp].val === 'number') hydPenVal = realDeds[hzp].val;
    }
    if (hydPenVal == null && typeof window !== 'undefined' && typeof window.atComputeHydrationPenalty === 'function') {
      hydHelperPresent = true;
      try {
        var hInfo = window.atComputeHydrationPenalty(draft, wData);
        if (hInfo && typeof hInfo.canScore === 'boolean') {
          hydCanScore = hInfo.canScore;
          hydPenVal = Number(hInfo.val) || 0;
        } else hydPenVal = 0;
      } catch (_) { hydPenVal = 0; }
    } else if (hydPenVal == null) {
      hydPenVal = 0;
    }
    if (realDeds.length > 0) {
      // Per-category summary from the REAL deductions so the top bars agree
      // with the rows below: weather = wind/rain/temp/UV, gear = pack weight.
      var catSums = { weather: 0, gear: 0 };
      for (var ri = 0; ri < realDeds.length; ri++) {
        var rd = realDeds[ri];
        // Gear rows never feed the bars when the Gear Pack is disabled.
        if (!gearPluginOn && (rd.label === 'Pack weight' || rd.label === 'Missing essentials')) continue;
        if (rd.label === 'Pack weight' || rd.label === 'Missing essentials') catSums.gear += rd.val;
        // Route pacing / Night safety / No headlamp / Hydration demand /
        // Tick+Hunting season are their own categories — they must never
        // inflate the weather bar.
        else if (rd.label !== 'Route pacing' && rd.label !== 'Night safety' && rd.label !== 'No headlamp' && rd.label !== 'Hydration demand' && rd.label !== 'Tick season' && rd.label !== 'Hunting season') catSums.weather += rd.val;
      }
      weatherPct = Math.max(0, 100 - Math.round(catSums.weather * 2.2));
      gearPct = Math.max(0, 100 - Math.round(catSums.gear * 4));
      routePct = routePenVal != null ? Math.max(0, 100 - Math.round(routePenVal * 5)) : (hasRouteData ? 100 : null);
      safetyPct = safetyCanScore === false ? null : Math.max(0, 100 - safetyPenVal);
      hydroPct = hydCanScore === false ? null : Math.max(0, 100 - Math.round(hydPenVal * 5));
    } else {
      // No live-weather deductions (intensity-heuristic path): keep the
      // legacy proportional split so the bars stay informative. The Route
      // bar still requires real route data (or the canonical helper) —
      // without it the row shows n/a.
      weatherPct = Math.max(0, 100 - Math.round(ded * 0.4));
      gearPct = Math.max(0, 100 - Math.round(ded * 0.15));
      routePct = routePenVal != null ? Math.max(0, 100 - Math.round(routePenVal * 5)) : (hasRouteData ? 100 : null);
      if (safetyCanScore === false) safetyPct = null;
      else if (safetyHelperPresent) safetyPct = Math.max(0, 100 - safetyPenVal);
      else safetyPct = Math.max(0, 100 - Math.round(ded * 0.15));
      if (hydCanScore === false) hydroPct = null;
      else if (hydHelperPresent) hydroPct = Math.max(0, 100 - Math.round(hydPenVal * 5));
      else hydroPct = Math.max(0, 100 - Math.round(ded * 0.1));
    }
    setBind(slotEl, 'at-insp-score-s1', weatherPct + '/100');
    setBind(slotEl, 'at-insp-score-s2', gearPct + '/100');
    setBind(slotEl, 'at-insp-score-s3', (routePct == null ? '\u2014' : routePct) + '/100');
    setBind(slotEl, 'at-insp-score-s4', (safetyPct == null ? '\u2014' : safetyPct) + '/100');
    setBind(slotEl, 'at-insp-score-s5', (hydroPct == null ? '\u2014' : hydroPct) + '/100');

    // Hide Gear subrow if the Gear Pack plugin is disabled (the row carries
    // an id so the gate works in minimal DOM/test environments too).
    if (!gearPluginOn) {
      try {
        var gearRow = slotEl.querySelector('#at-insp-score-row-s2');
        if (gearRow) gearRow.hidden = true;
      } catch (_) {}
    }

    // ── Per-deduction rows with reasons ────────────────────────────
    if (realDeds.length > 0) {
      var dedRows = '';
      for (var di = 0; di < realDeds.length; di++) {
        var dd = realDeds[di];
        // Skip Pack weight deduction if gear plugin is disabled
        if (!gearPluginOn && (dd.label === 'Pack weight' || dd.label === 'Missing essentials')) continue;
        var ddWhy = _resolveWhy(dd) || _dedWhyFallback(dd.label, dd.val);
        var sevColor = dd.val >= 15 ? '#ef4444' : (dd.val >= 8 ? '#f59e0b' : '#10b981');
        dedRows += '<div class="at-insp-score-dedrow">' +
          '<div class="at-insp-score-dedhead"><span class="si" aria-hidden="true">' + (dd.icon || '\u26A0\uFE0F') + '</span>' +
            '<span class="sl">' + _escHtml(_dedLabel(dd.label)) + '</span><span class="sv" style="color:' + sevColor + ';">\u2212' + dd.val + '</span></div>' +
          '<div class="at-insp-score-dedwhy" style="color:var(--text-secondary,#94a3b8);font-size:11px;margin-top:4px;">' + _escHtml(ddWhy) + '</div>' +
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

    var pitchPluginOn = _pluginEnabled('pitch');

    // Does this trip CAMP? The pitch blend and the Campsite subrow describe
    // sleeping outside, so on a trip that never sleeps outside they are scoring
    // something the trip does not do — a 7-hour walk carried a "Campsite
    // quality 95/100" row and a "Pitch quality blend" block (user: "dont show …
    // if there we are not camping (overnight)"). The gate is the trip's SHAPE,
    // read through the one predicate the rest of the AT uses for this question
    // (`_atIsOvernightTrip`), never a re-derived length test: the designer stores
    // an overnight plan as a FRACTIONAL durationDays — the distance to the next
    // sunrise — so a length check cannot answer it.
    var tripCamps = false;
    try {
      tripCamps = (typeof window !== 'undefined'
        && typeof window.atIsOvernightTrip === 'function')
        ? !!window.atIsOvernightTrip(draft) : false;
    } catch (_) {}

    // ── Pitch blend detail (when live weather + pitch available) ────
    // Campsite quality is pitch-owned: with the Pitch Guide plugin disabled
    // the blend section AND the Campsite subrow stay hidden entirely — and so
    // do they for a trip that does not camp.
    if (pitchPluginOn && tripCamps && hasRealWeather && canonicalInfo && typeof canonicalInfo.score === 'number') {
      // Blend inputs: the canonical reports the EXACT weather + pitch it
      // blended (same payload, same _computePitchScore call) — reuse them
      // so this panel can never disagree with the ring by re-deriving
      // from a separate fetch. Recompute only as an older-bundle fallback
      // (no canonical pitchBlend field yet).
      var pitchScore = null;
      var weatherScore = null;
      if (canonicalInfo.pitchBlend && typeof canonicalInfo.pitchBlend.pitch === 'number') {
        pitchScore = canonicalInfo.pitchBlend.pitch;
        weatherScore = canonicalInfo.pitchBlend.weather;
      } else {
        try {
          if (typeof window !== 'undefined' && typeof window._computePitchScore === 'function' && wData && wData.current) {
            var pitchInput = {
              windSpeed: typeof wData.current.wind === 'number' ? wData.current.wind : 18,
              rain: typeof wData.current.rain === 'number' ? wData.current.rain : 20,
              temp: typeof wData.current.temp === 'number' ? Math.round(wData.current.temp) : 15,
              moonIllum: null
            };
            if (typeof window !== 'undefined' && typeof window.atIsPluginEnabled === 'function'
              && window.atIsPluginEnabled('celestial') && typeof window.atComputeLunarPhase === 'function') {
              try { var moon = window.atComputeLunarPhase(draft); if (moon) pitchInput.moonIllum = moon.illumination; } catch (_) {}
            }
            pitchScore = window._computePitchScore(pitchInput);
          }
        } catch (_) {}
      }
      if (pitchScore != null) {
        if (typeof weatherScore !== 'number') weatherScore = Math.round((sc - pitchScore * 0.15) / 0.85);
        var pitchDetail = _t('widget.score.blendDetail', 'Weather safety {w}/100 (85% weight) \u00B7 Campsite quality {c}/100 (15% weight)', { w: weatherScore, c: pitchScore });
        try {
          var pitchEl = slotEl.querySelector('#at-insp-score-pitch-detail');
          var pitchWrap = slotEl.querySelector('#at-insp-score-pitch');
          var pitchTotalEl = slotEl.querySelector('[data-bind="at-insp-score-pitch-total"]');
          if (pitchEl && pitchWrap) {
            pitchEl.textContent = pitchDetail;
            if (pitchTotalEl) {
              // The row is the PITCH component at 15% weight, so it states the
              // PITCH score. It used to print `sc` — the trip's TOTAL score —
              // which put two different numbers under two labels describing the
              // same thing: "Campsite quality 95/100" directly above "Pitch
              // quality blend (15%) 80/100", and the total is already on the ring
              // where it belongs (user: "both scores should be the same right ?
              // one is 95/100 and the other is 80/100"). The blend DETAIL line
              // below already spelled out both inputs with their weights, so the
              // row's number was the only thing contradicting it.
              pitchTotalEl.textContent = pitchScore + '/100';
              try { pitchTotalEl.style.color = 'var(--accent, #06b6d4)'; } catch (_) {}
            }
            pitchWrap.hidden = false;
          }
        } catch (_) {}

        // Show Campsite quality subrow (the outer gate guarantees the plugin).
        try {
          var s6Row = slotEl.querySelector('#at-insp-score-s6');
          var s6Val = slotEl.querySelector('[data-bind="at-insp-score-s6"]');
          var s6Fill = slotEl.querySelector('#at-insp-score-s6-fill');
          if (s6Row) s6Row.hidden = false;
          if (s6Val) s6Val.textContent = pitchScore + '/100';
          if (s6Fill && s6Fill.style) s6Fill.style.width = pitchScore + '%';
          _setGradedColor(slotEl, 'at-insp-score-s6', pitchScore);
          _fillReason(slotEl, 'at-insp-score-reason-c', _t('at.score.reason.pitchBlend', 'Pitch blend (15% weight): {n}/100 — wind, rain &amp; temp impact on campsite comfort', { n: pitchScore }));
        } catch (_) {}
      }
    }

    // Mark categories with no real penalties
    if (realDeds.length > 0) {
      var noPenaltyCats = [];
      if (routePct === 100) noPenaltyCats.push(_t('widget.score.cat.route', 'Route'));
      if (safetyPct === 100) noPenaltyCats.push(_t('widget.score.cat.safety', 'Safety'));
      if (hydroPct === 100) noPenaltyCats.push(_t('widget.score.cat.hydration', 'Hydration'));
      if (noPenaltyCats.length > 0) {
        // The sub row is a data-bind element (no id) — select it by binding.
        var subEl = slotEl.querySelector('[data-bind="at-insp-score-sub"]');
        if (subEl) {
          var existing = subEl.textContent || '';
          subEl.textContent = existing + ' \u2022 ' + _t('at.score.reason.noPenalty', 'No penalty: {cats}', { cats: noPenaltyCats.join(', ') });
        }
      }
    }
    // Route honesty (user request): without distance AND duration the route
    // cannot be paced — say so instead of claiming a perfect score.
    if (routePct == null) {
      try {
        var subRoute = slotEl.querySelector('[data-bind="at-insp-score-sub"]');
        if (subRoute) {
          subRoute.textContent = (subRoute.textContent || '') + ' \u2022 ' + _t('at.score.reason.subNoRoute', 'Add distance & duration to score Route');
        }
      } catch (_) {}
    }
    // Safety honesty (user request): without a start time the darkness
    // cannot be scored — say so instead of claiming a perfect score.
    if (safetyPct == null) {
      try {
        var subSafe = slotEl.querySelector('[data-bind="at-insp-score-sub"]');
        if (subSafe) {
          subSafe.textContent = (subSafe.textContent || '') + ' \u2022 ' + _t('at.score.reason.subNoStartTime', 'Add a start time to score Safety');
        }
      } catch (_) {}
    }
    // Hydration honesty (user request): without live weather temp the
    // water demand cannot be scored — say so instead of claiming 100/100.
    if (hydroPct == null) {
      try {
        var subHyd = slotEl.querySelector('[data-bind="at-insp-score-sub"]');
        if (subHyd) {
          subHyd.textContent = (subHyd.textContent || '') + ' \u2022 ' + _t('at.score.reason.subNoLiveWx', 'Add live weather to score Hydration');
        }
      } catch (_) {}
    }

    // ── Per-category reasoning lines (companion under each category row) ──
    // User request: every score row gets a short “why” — the exact math
    // that produced it (deduction values + whys). Multi-day trips score
    // the WHOLE window (the canonical atAggregateWeather collapses the
    // forecast days to the worst day per hazard), and the reason echoes
    // the window length so the user can see the trip-wide coverage.
    try {
      var dayCount = (wData && Array.isArray(wData.days) && wData.days.length > 0) ? wData.days.length : 1;
      var wxDeds = [], sfDeds = [], packDed = null, rtDed = null, hyDed = null;
      for (var rni = 0; rni < realDeds.length; rni++) {
        var rnd = realDeds[rni];
        var rnl = rnd.label;
        if (!gearPluginOn && (rnl === 'Pack weight' || rnl === 'Missing essentials')) continue;
        if (rnl === 'Wind impact' || rnl === 'Rain impact' || rnl === 'Temp impact' || rnl === 'UV exposure') wxDeds.push(rnd);
        else if (rnl === 'Pack weight' || rnl === 'Missing essentials') packDed = rnd;
        else if (rnl === 'Route pacing') rtDed = rnd;
        else if (rnl === 'Hydration demand') hyDed = rnd;
        else if (rnl === 'Night safety' || rnl === 'No headlamp' || rnl === 'Tick season' || rnl === 'Hunting season') sfDeds.push(rnd);
      }
      // Weather — the worst day across the window drives the rows.
      var wxText;
      if (wxDeds.length > 0) {
        wxText = wxDeds.map(function (d) { return _dedLabel(d.label) + ' −' + d.val; }).join(' · ');
      } else {
        wxText = hasRealWeather ? _t('at.score.reason.noWxRisk', 'No significant weather risk') : _t('at.score.reason.noLiveWx', 'No live weather — intensity estimate');
      }
      if (weatherPct != null) {
        wxText += (dayCount > 1 ? ' · ' + _t('at.score.reason.window', '{n}-day window (worst day)', { n: dayCount }) : '') + ' → ' + weatherPct + '/100';
        _fillReason(slotEl, 'at-insp-score-reason-w', wxText);
      }
      // Gear (row hidden without the Gear Pack plugin).
      if (gearPluginOn) {
        var gText = packDed
          ? (_resolveWhy(packDed) || 'Pack weight penalty −' + packDed.val) + ' → ' + gearPct + '/100'
          : _t('at.score.reason.noPackPenalty', 'No pack-weight penalty (≤4.5 kg/person)') + ' → ' + gearPct + '/100';
        _fillReason(slotEl, 'at-insp-score-reason-g', gText);
      }
      // Route — the pace math (distance ÷ duration vs activity capacity).
      if (routePct == null) {
        _fillReason(slotEl, 'at-insp-score-reason-r', _t('at.score.reason.noRoute', 'No distance & duration — score the Route once added'));
      } else if (rtDed) {
        _fillReason(slotEl, 'at-insp-score-reason-r', (_resolveWhy(rtDed) || 'Route pacing −' + rtDed.val) + ' → ' + routePct + '/100');
      } else {
        var actLabel = draft && draft.activity ? String(draft.activity).charAt(0).toUpperCase() + String(draft.activity).slice(1) : 'Activity';
        var intensityLabel = draft && draft.intensity ? draft.intensity : 'moderate';
        // The SAME trip-day divisor the canonical penalty uses
        // (window.atRoutePacingDays). Dividing by the raw fractional
        // `durationDays` printed "100.0 km/day" for a 10 km / 2-3 h walk in
        // the reason line, while the row beside it showed the route fits —
        // the score and its own explanation disagreeing.
        var _paceDays = (typeof window !== 'undefined' && typeof window.atRoutePacingDays === 'function')
          ? window.atRoutePacingDays(draft)
          : Math.max(1, Number(draft.durationDays) || 0);
        var _kmPerDay = Number(draft.distance) / _paceDays;
        var _kmText = isFinite(_kmPerDay) ? _kmPerDay.toFixed(1) + ' km/day' : '';
        _fillReason(slotEl, 'at-insp-score-reason-r', (_kmText ? _t('at.score.reason.routeAvg', 'Your route averages {km} — within {act} capacity', { km: _kmText, act: actLabel.toLowerCase() }) : _t('at.score.reason.routeFits', 'Route fits {act} capacity', { act: actLabel.toLowerCase() })) + ' (' + intensityLabel + ' intensity) → ' + routePct + '/100');
      }
      // Safety — night exposure + headlamp + seasonal hazards.
      if (safetyCanScore === false) {
        _fillReason(slotEl, 'at-insp-score-reason-s', 'Add a start time to score Safety');
      } else if (sfDeds.length > 0) {
        _fillReason(slotEl, 'at-insp-score-reason-s', sfDeds.map(function (d) { return _dedLabel(d.label) + ' −' + d.val; }).join(' · ') + ' → ' + safetyPct + '/100');
      } else {
        _fillReason(slotEl, 'at-insp-score-reason-s', _t('at.score.reason.daytimeStart', 'Daytime start — no night, seasonal or overnight risk') + ' → ' + safetyPct + '/100');
      }
      // Hydration — heat × effort and carry-vs-required. Hydration is a
      // HEAT-based score: a freezing day next to a 0/100 Weather row can
      // still be 100/100. Name the warmest day of the window so that reads
      // as intentional, not contradictory.
      if (hydCanScore === false) {
        _fillReason(slotEl, 'at-insp-score-reason-h', 'Add live weather to score Hydration');
      } else if (hyDed) {
        _fillReason(slotEl, 'at-insp-score-reason-h', (hyDed.why || 'Hydration demand −' + hyDed.val) + ' → ' + hydroPct + '/100');
      } else {
        var warmT = null;
        try {
          var _rdays = (wData && Array.isArray(wData.days)) ? wData.days : [];
          for (var _wi = 0; _wi < _rdays.length; _wi++) {
            var _wd = _rdays[_wi];
            if (!_wd || typeof _wd !== 'object') continue;
            var _slots = [_wd.start, _wd.peak, _wd.cold];
            for (var _wj = 0; _wj < _slots.length; _wj++) {
              var _slotTemp = Number(_slots[_wj] && _slots[_wj].temp);
              if (isFinite(_slotTemp) && (warmT == null || _slotTemp > warmT)) warmT = _slotTemp;
            }
          }
        } catch (_) {}
        if (warmT == null && wData && wData.current && typeof wData.current.temp === 'number') warmT = wData.current.temp;
        _fillReason(slotEl, 'at-insp-score-reason-h',
          (warmT != null ? _t('at.score.reason.warmestDay', 'Warmest day {n}°C — no heat stress', { n: Math.round(warmT) }) : _t('at.score.reason.coolConditions', 'Cool conditions — no heat stress')) + ' → ' + hydroPct + '/100');
      }
    } catch (_) {}

    try {
      var ringEl = slotEl.querySelector('#at-insp-score-ring');
      if (ringEl && ringEl.style) {
        ringEl.style.setProperty('--ring-pct', String(sc));
        // Color thresholds map to design tokens (success / warning / critical) —
        // Note: uses --warning instead of the banned legacy amber literal (AGENTS.md).
        ringEl.style.setProperty('--ring-color', sc >= 80 ? 'var(--success,#10b981)' : (sc >= 60 ? 'var(--warning,#f59e0b)' : 'var(--critical,#ef4444)'));
      }
    } catch (_) {}
    // ── Color-graded verdict + category values ──────────────────
    // The corner alert is gone (user request): the verdict + sub lines
    // already carry the advice. Instead the ring, the verdict line,
    // the main score value and every category value share one color
    // scale — >=80 green, 60–79 amber, <60 red — so risk reads at a glance.
    _setGradedColor(slotEl, 'at-insp-score-value', sc);
    _setGradedColor(slotEl, 'at-insp-score-verdict', sc);
    _setGradedColor(slotEl, 'at-insp-score-s1', weatherPct);
    _setGradedColor(slotEl, 'at-insp-score-s2', gearPct);
    _setGradedColor(slotEl, 'at-insp-score-s3', routePct);
    _setGradedColor(slotEl, 'at-insp-score-s4', safetyPct);
    _setGradedColor(slotEl, 'at-insp-score-s5', hydroPct);
    var fillIds = ['at-insp-score-s1-fill', 'at-insp-score-s2-fill', 'at-insp-score-s3-fill', 'at-insp-score-s4-fill', 'at-insp-score-s5-fill'];
    var fillPcts = [weatherPct, gearPct, routePct, safetyPct, hydroPct];
    for (var fi = 0; fi < fillIds.length; fi++) {
      // Route fill stays at 0% when the route cannot be scored (n/a row).
      if (fillPcts[fi] == null) continue;
      try { var fEl = slotEl.querySelector('#' + fillIds[fi]); if (fEl && fEl.style) fEl.style.width = fillPcts[fi] + '%'; } catch (_) {}
    }

    if (scoreStale) {
      setBind(slotEl, 'at-insp-score-stale', _t('widget.score.stale.badge', 'Stale'));
      var staleChip = slotEl.querySelector('[data-bind="at-insp-score-stale"]');
      if (staleChip) staleChip.hidden = false;
      setBind(slotEl, 'at-insp-score-sub', _t('widget.score.stale.sub', 'The trip window has passed. Showing the score saved from the last forecast.'));
    }

    // Demo / API-key strategy — parity with ScoreWidget: the panel head badge
    // reads "Demo data" ONLY when the provider is serving demo fixtures (no
    // key configured), gold and clickable → shared DemoDataDialog deep-linked
    // to the OpenWeather API-key config. A stale or out-of-window forecast is a
    // data gap, not demo data, and keeps the plain badge.
    var demoReason = _demoReason(wData);
    if (demoReason === 'api-key') {
      // User request: the Demo badge + shared demo dialog are the demo
      // signal — the verdict/sub keep showing the REAL score data (the
      // badge was replaced, not the score). No "Demo score — add an API
      // key" verdict text.
      setBind(slotEl, 'at-insp-score-badge', 'DEMO');
      var dbadge = slotEl.querySelector('[data-bind="at-insp-score-badge"]');
      if (dbadge && dbadge.style) {
        dbadge.style.background = 'rgba(245,158,11,0.15)';
        dbadge.style.color = '#fbbf24';
        dbadge.style.border = '1px solid rgba(245,158,11,0.45)';
        dbadge.style.cursor = 'pointer';
        if (dbadge.setAttribute) {
          dbadge.setAttribute('role', 'button');
          dbadge.setAttribute('tabindex', '0');
          dbadge.setAttribute('aria-label', 'DEMO \u2014 add API key');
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

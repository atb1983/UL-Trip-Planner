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
 *   - The trip's effort grade comes from the ONE shared resolver
 *     (js/services/EffortGrade.mjs) — never from the draft's `intensity`
 *     mirror, which is a written-through copy (audit 2026-09-20).
 */

import { effortGrade } from '/js/services/EffortGrade.mjs';

  'use strict';

  var TEMPLATE = (function () {
    // The card's one glyph. Drawn as a stroke SVG (user direction 2026-12:
    // stroke icons, not an emoji) and shared by the header slot and the mini
    // preview so the collapsed and expanded card cannot show two different
    // shields. `BaseWidget.header` inserts its first argument into `.w-emoji`
    // raw, and the 1em box inherits the header's own font-size.
    var SHIELD_SVG = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z"></path><path d="M9 12l2 2 4-4"></path></svg>';
    var h = window.BaseWidget.header(SHIELD_SVG, 'Trip Score', null, {
      titleId: 'score-title',
      // Breakdown collapse moved INTO the widget body — the deduction
      // section has its own head toggle (below) — so the widget header
      // carries no actions now.
      // User request: the numeric 88/100 chip is REMOVED (the dial already
      // shows the score; the verdict/sub lines own the grade words). The
      // header keeps only a hidden canonical .plugin-demo-badge slot (same
      // as Alpine) that mount reveals only when the score is
      // demo/unavailable. The trip-window range chip lives INSIDE the
      // scorecard top, above the verdict (user request).
      metaHtml: '<span class="plugin-demo-badge" id="ov-score-demo" data-bind="ov-score-demo" hidden></span>',
      i18nKey: 'widget.title.tripScore'
    });
    return window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview ov-score-mini">' +
        '<span class="mp-ico ov-score-mini-ico" aria-hidden="true">' + SHIELD_SVG + '</span>' +
        '<span class="ov-score-mini-num" data-bind="ov-scorecard-num">--</span>' +
        // User request: the numeric 88/100 chip was removed — the mini
        // preview shows only the score number (the dial owns the grade).
      '</div>' +
      '<div class="ov-scorecard-top">' +
        // The dial's --sc-pct/--sc-color are set from the score at mount; the
        // empty/initial values live on .ov-score-dial in CSS.
        '<div class="ov-score-dial" id="ov-score-dial">' +
          '<div class="num"><b id="ov-scorecard-num" data-bind="ov-scorecard-num">--</b></div>' +
        '</div>' +
        '<div class="ov-scorecard-lead">' +
          // Trip-window range chip — integrated INTO the scorecard top,
          // ABOVE the verdict line (user request: it reads as a compact
          // meta badge leading the verdict instead of a standalone row).
          '<div class="ov-scorecard-range-row">' +
            '<span class="ov-range-chip" id="ov-score-range" data-bind="ov-score-range"' +
            ' title="' + _t('widget.score.range.tooltip', 'Trip window this score covers (start → start + duration)') + '" hidden></span>' +
            // The "live" marker (user request: on trail the number must be
            // dateable). Only shown once the trip is ACTIVE and the score came
            // from real weather — a pre-departure score is not a live reading,
            // and a demo one must not be dressed as one. The refresh timer
            // below re-mounts the card every few minutes while deployed.
            '<span class="ov-range-chip ov-live-chip" id="ov-score-live" data-bind="ov-score-live"' +
            ' title="' + _t('widget.score.liveTooltip', 'This score refreshed against the latest conditions') + '" hidden></span>' +
            '<span class="ov-range-chip ov-stale-chip" id="ov-score-stale" data-bind="ov-score-stale" hidden>' + _t('widget.score.stale.badge', 'Stale') + '</span>' +
          '</div>' +
          '<div class="ov-scorecard-advice" id="ov-scorecard-advice" data-bind="ov-scorecard-advice">' + _t('widget.score.loading', 'Loading score…') + '</div>' +
          '<div class="ov-scorecard-sub" id="ov-scorecard-sub" data-bind="ov-scorecard-sub">--</div>' +
          // The WHOLE-TRIP half: where the score's worst conditions sit on the
          // route. Empty (and hidden) when no hour crosses a threshold — the
          // line never invents a "worst" for a benign forecast.
          '<div class="ov-scorecard-sub ov-scorecard-worst" id="ov-score-worst" data-bind="ov-score-worst" hidden></div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-score-breakdown" id="ov-score-breakdown" hidden>' +
        '<!-- Populated by mount; hidden in the normal widget (breakdown toggle lives in the full view) -->' +
      '</div>' +
      '<div class="ov-score-base" id="ov-score-base">' +
        '<span>' + _t('widget.score.base', 'Base score') + ' <b>100</b></span>' +
        '<span>' + _t('widget.score.deductions', 'Deductions') + ' <b id="ov-score-ded-total" data-bind="ov-score-ded-total">--</b></span>' +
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

  // Canonical trip-draft key (window.__tdDesignerDraftKey pinned by the
  // Trip Designer, mirrored as window.AT_DRAFT_KEY by ActiveTripView) —
  // never hardcode the draft key on a new read.
  function readTripDraft() {
    try {
      var dsKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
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
  function _t(key, fallback, vars) {
    var s = fallback;
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try { s = window.globalT(key) || fallback || key; } catch (_) {}
    } else if (fallback == null) s = key;
    if (vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) {
          s = String(s).split('{' + vk + '}').join(String(vars[vk]));
        }
      }
    }
    return s;
  }

  function _escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Canonical deduction label → i18n key (user request 2026-09): the
  // canonical emits English labels that internal grouping matches on; the
  // RENDER layer localizes. Unknown labels (advisory-derived) fall back to
  // the label itself, unchanged.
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

  // ── Breakdown collapse (user request) ────────────────────────────
  // The deductions section (#ov-score-breakdown) can be collapsed to save
  // height via its OWN section head (#ov-score-breakdown-head — label +
  // chevron, the same collapsible-head pattern the AT/dashboard cards
  // use). Persisted under td_sc_breakdown_visible; missing key = collapsed
  // (new users start with the breakdown folded; explicit '1'/'0' wins).
  var SC_BD_KEY = 'td_sc_breakdown_visible';
  function _scBdVisible() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      var raw = window.localStorage.getItem(SC_BD_KEY);
      return raw === '1';
    } catch (_) { return false; }
  }
  function _applyBdVisibility(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return;
      var head = slotEl.querySelector('#ov-score-breakdown-head');
      var sec = slotEl.querySelector('#ov-score-breakdown');
      // Normal widget: breakdown toggle is hidden (lives in the full view),
      // so keep the breakdown section collapsed/hidden here.
      if (head) {
        var vis = _scBdVisible();
        head.setAttribute('aria-expanded', vis ? 'true' : 'false');
        if (sec) sec.hidden = !vis;
      } else if (sec) {
        sec.hidden = true;
      }
    } catch (_) { /* non-DOM slot (test mock) — skip */ }
  }
  function _wireBdToggle(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return;
      _applyBdVisibility(slotEl);
      var head = slotEl.querySelector('#ov-score-breakdown-head');
      if (head && typeof head.addEventListener === 'function') {
        function flipBd() {
          var next = !_scBdVisible();
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.setItem(SC_BD_KEY, next ? '1' : '0');
            }
          } catch (_) { /* storage unavailable — state still applies in-memory */ }
          _applyBdVisibility(slotEl);
        }
        head.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          flipBd();
        });
        head.addEventListener('keydown', function (ev) {
          if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
            if (ev.preventDefault) ev.preventDefault();
            if (ev.stopPropagation) ev.stopPropagation();
            flipBd();
          }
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

  // Is this payload DEMO data rather than a live forecast? ONE seam, asked by
  // both the scoring fallback and the badge below, so a card can never show a
  // demo-derived number while claiming it is real (or hide the badge that would
  // have said so). Delegates to WeatherDemoState (single source of truth) and
  // falls back to PluginKeyAvailability. Returns false when neither seam is
  // loaded — see the fallback's fail-open note.
  function _weatherIsDemo(wData) {
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return true;
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return true;
      }
    } catch (_) {}
    return false;
  }

  // Paint (or clear) the header's demo badge. ONE owner, called from BOTH the
  // scored path and the no-forecast early-return: the badge used to live only
  // after the score was painted, so the one state where it matters most — no
  // score because there is no live forecast — returned before reaching it and
  // showed no badge at all. A user with no API key was therefore told "no
  // forecast" with nothing explaining why, while the same keyless session
  // scoring a fabricated 100 hid the badge too.
  function _applyDemoBadge(slotEl, demoReason) {
    var demoBadge = slotEl.querySelector('#ov-score-demo');
    if (!demoBadge) return;
    if (!demoReason) {
      demoBadge.hidden = true;
      demoBadge.innerHTML = '';
      return;
    }
    demoBadge.hidden = false;
    demoBadge.innerHTML = '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' + _t('widget.score.demo.badge', 'DEMO');
    if (demoBadge.style) demoBadge.style.cursor = 'pointer';
    if (demoBadge.setAttribute) {
      demoBadge.setAttribute('role', 'button');
      demoBadge.setAttribute('tabindex', '0');
      demoBadge.setAttribute('aria-label', 'Demo data — add API key');
    }
    if (typeof demoBadge.addEventListener === 'function') {
      function openDemo(ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openDemoDialog();
      }
      demoBadge.addEventListener('click', openDemo);
      demoBadge.addEventListener('keydown', function (ev) {
        if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
          if (ev.preventDefault) ev.preventDefault();
          openDemo(ev);
        }
      });
    }
  }

  // "Demo" means ONE thing: the weather provider is answering from its
  // built-in demo fixtures because no key is configured. It does NOT mean "no
  // data" — a stale forecast, a trip window the forecast does not cover, or a
  // provider that answered nothing is a DATA problem, and calling it demo data
  // is a false claim with a wrong call to action (the badge offers "add API
  // key" when the key may be fine). The no-data path already states the honest
  // reason ("No forecast in this trip window" / "No forecast available yet"),
  // so this seam answers demo only when a demo seam says so.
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

  // Live sync — the score is computed from data that lands AFTER the first
  // paint: the trip weather envelope resolves asynchronously, the forecast
  // arrives, and the deployed draft can be re-saved while this card is on
  // screen. The Conditions score card repaints on all of those because the
  // designer render pipeline owns it; this widget painted once at mount and
  // kept its pre-arrival number, which is how the two surfaces ended up
  // showing different scores for one trip (user report 2026-10-18:
  // "slot-score-at and td-env-score-toggle are again showing different
  // scores"). Same events, same repaint — the widget no longer freezes at its
  // mount-time inputs.
  // THE PACK IS AN INPUT TO THE SCORE. The canonical scorer charges the pack
  // weight (atPackWeightPenalty: the packed CARRY items of the checklist), and
  // a tick, a pack, a swap or a shelf-weight edit moves it. None of the events
  // above fire for that, so this card kept the number it computed while the
  // pack was still empty — a 59 on the card beside the full panel's 49, with
  // the Pack weight deduction missing from its own breakdown (user report
  // 2026-12-06: "showing again a different value than"). The two gear
  // announcements are the ones GearPackCore already fires for every such
  // change, so the card repaints exactly when its input moved.
  var _SCORE_SYNC_EVENTS = ['td:trip-envelope-updated', 'td:weather-updated', 'weather:updated', 'at:draft_saved',
    'td:gear-closet-changed', 'td:gear-used-changed'];
  // On-trail refresh cadence. Long enough to be free, short enough that a score
  // read on a walk is about the walk: the events above only fire when something
  // ELSE moves, and on trail nothing does — which is how the card froze at its
  // mount-time number for a whole afternoon (user report).
  var _SCORE_REFRESH_MS = 5 * 60 * 1000;

  /** Is the trip actually on trail? The score is only "live" when it is. */
  function _tripIsLive() {
    if (typeof window === 'undefined') return false;
    try {
      if (typeof window.atDeriveTripState === 'function') return window.atDeriveTripState() === 'active';
    } catch (_) {}
    try {
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_active_trip_confirm_state');
        if (raw) {
          var st = JSON.parse(raw);
          return !!(st && st.tripState === 'active');
        }
      }
    } catch (_) {}
    return false;
  }

  /** HH:MM for a timestamp, or '' — the one place the marker's clock is built. */
  function _clockLabel(ms) {
    try {
      var d = new Date(ms);
      var h = d.getHours();
      var m = d.getMinutes();
      return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    } catch (_) { return ''; }
  }

  function _clearScoreRefreshTimer(slotEl) {
    if (slotEl && slotEl.__scoreRefreshTimer && typeof clearInterval === 'function') {
      try { clearInterval(slotEl.__scoreRefreshTimer); } catch (_) {}
    }
    if (slotEl) slotEl.__scoreRefreshTimer = null;
  }

  function _cleanupScoreLiveSync(slotEl) {
    // The timer is part of the live sync, so it is cleared by the same seam
    // that clears the listeners — an unmount must leave no repaint scheduled.
    _clearScoreRefreshTimer(slotEl);
    if (!slotEl || typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
    var handler = slotEl.__scoreSyncHandler;
    if (handler) {
      for (var i = 0; i < _SCORE_SYNC_EVENTS.length; i++) {
        try { window.removeEventListener(_SCORE_SYNC_EVENTS[i], handler); } catch (_) {}
      }
    }
    slotEl.__scoreSyncHandler = null;
  }

  function _wireScoreLiveSync(slotEl, props) {
    _cleanupScoreLiveSync(slotEl);
    if (!slotEl || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    var handler = function () {
      // A slot that has been unmounted (or re-mounted through another slot)
      // must not paint over whatever replaced it.
      if (slotEl.isConnected === false) return;
      mountScoreWidget(slotEl, props);
    };
    slotEl.__scoreSyncHandler = handler;
    for (var i = 0; i < _SCORE_SYNC_EVENTS.length; i++) {
      try { window.addEventListener(_SCORE_SYNC_EVENTS[i], handler); } catch (_) {}
    }
    // …and a clock, because on trail none of those events fire. Scheduled only
    // while the trip is live (checked inside the tick, so a trip that starts
    // later picks it up without a remount). `unref` keeps a headless harness
    // from being held open by it; browsers have no unref and need none.
    var timer = setInterval(function () {
      try {
        if (slotEl.isConnected === false) return;
        if (!_tripIsLive()) return;
        mountScoreWidget(slotEl, props);
      } catch (_) {}
    }, _SCORE_REFRESH_MS);
    if (timer && typeof timer.unref === 'function') { try { timer.unref(); } catch (_) {} }
    slotEl.__scoreRefreshTimer = timer;
  }

  function mountScoreWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;
    // Wired before any branch returns, so the honest "no forecast yet" empty
    // state is also the FIRST state of a card that later gets a number.
    _wireScoreLiveSync(slotEl, props);

    // Prefer the LIVE designer trip over the persisted/caller draft (user report:
    // the widget showed 82 while the designer's conditions Trip Score card
    // showed 73 for the same trip — the designer's draft auto-save is a
    // no-op, so the saved draft can be stale vs the trip being edited).
    // CANONICAL single source of truth: the shared tdEnvScoreDraft resolver
    // (trip-designer renderers) normalizes the SAME live designer state into
    // the same input draft the env score card uses — live state wins when
    // the range (startDate) is set; otherwise fall through to the draft.
    var propsDraft = props.draft || null;
    var draft = null;
    if (typeof window !== 'undefined' && typeof window.tdEnvScoreDraft === 'function') {
      try { draft = window.tdEnvScoreDraft(); } catch (_) { draft = null; }
    }
    // A CALLER'S DRAFT IS NORMALISED TOO (user report: this widget read 100 /
    // "Well dialed" while the designer's Trip Score card, for the same trip, read
    // "No forecast available"). Only the no-draft branch went through the shared
    // resolver, so a passed draft reached atComputeTripScore RAW — its own effort
    // grade, its own route pacing, and (the deciding one here) WITHOUT the
    // position the Conditions card fetched for. ONE input: every draft this
    // widget scores is built by the same tdEnvScoreDraft the card uses.
    if (!draft && propsDraft && typeof window !== 'undefined' && typeof window.tdEnvScoreDraft === 'function') {
      try {
        var _normalized = window.tdEnvScoreDraft(propsDraft);
        if (_normalized) draft = _normalized;
        else draft = propsDraft;
      } catch (_) { draft = propsDraft; /* keep the caller's draft — the resolver refused it */ }
    } else if (!draft && propsDraft) {
      draft = propsDraft;
    }
    if (!draft && typeof window !== 'undefined' && typeof window.tdGetState === 'function') {
      try {
        var live = window.tdGetState();
        if (live && live.origin && live.startDate) {
          draft = {
            origin: (typeof window.tdEnvSelectedLocLabel === 'function') ? window.tdEnvSelectedLocLabel(live) : (live.origin || ''),
            startDate: live.startDate,
            durationDays: live.durationDays || 1,
            intensity: effortGrade(live),
            activity: live.activity || 'hike',
            distance: Number(live.distance) || 0,
            forecastSource: live.forecastSource || 'live',
            // The trip-wide weather the canonical also charges for — this
            // branch is the no-resolver fallback, and omitting it scored the
            // same trip differently from the Conditions card.
            tripEnvelope: (typeof window !== 'undefined' && window.__tdTripEnvelope)
              ? window.__tdTripEnvelope : null
          };
        }
      } catch (_) { draft = null; }
    }
    if (!draft) {
      // The persisted trip draft goes through the SAME resolver the designer's
      // Conditions score card uses (window.tdEnvScoreDraft, which accepts a
      // state OR a draft). Handing atComputeTripScore a RAW draft here is what
      // made this widget charge route pacing / the real effort grade while the
      // card did not, so one trip read two scores (user report 2026-10-18).
      var persisted = readTripDraft();
      if (persisted && typeof window !== 'undefined' && typeof window.tdEnvScoreDraft === 'function') {
        try { draft = window.tdEnvScoreDraft(persisted); } catch (_) { draft = null; }
      }
      if (!draft) {
        draft = persisted || {};
        // Canonical forecast location (unification): a persisted-draft fallback
        // must grade the SAME place the Conditions card / Forecast widget
        // forecast — the trip's envForecastLoc selection — not the raw origin
        // label. Applied to our own parsed copy only (never a caller's draft).
        if (typeof window !== 'undefined' && typeof window.tdForecastLocForDraft === 'function') {
          try {
            var _canon = window.tdForecastLocForDraft(draft);
            if (_canon && _canon.label) draft.origin = _canon.label;
          } catch (_) { /* keep the raw origin */ }
        }
      }
    }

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
    var pitchBlend = null;
    var scoreInfo = null;

    // NO PAYLOAD IS HANDED IN (user request 2026-11: "no surface hands the
    // scorer its own payload"). This card used to prefer `props.wx` / the last
    // forecast it saw and pass it to atComputeTripScore, so it graded whatever
    // payload happened to be in reach — a cached or demo reading — while the
    // full panel opened from its ⛶ graded the trip afresh: one trip, 100 /
    // "No deductions" on the card beside 92 / "Wind −13" in the panel. The
    // canonical scorer now fetches for itself, exactly as it does for the full
    // panel, the hero ring and the designer's Conditions card.

    // Whether the CANONICAL answered at all — an explicit `score: null` from it
    // means "no forecast for this trip", not "this bundle is too old". The
    // fallback below exists for the second case only: letting it run on the
    // first is how a keyless/demo weather service turned "No forecast" into
    // 100 / "Well dialed" / "No deductions" on this card while every other
    // score surface said the trip is unscored (user report: "we cannot say 100
    // score if we don't have the forecast available").
    var canonicalAnswered = false;
    try {
      if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
        var info = window.atComputeTripScore(draft);
        canonicalAnswered = !!info;
        scoreInfo = info || null;
        if (info && typeof info.score === 'number' && !isNaN(info.score)) {
          score = info.score;
          deductions = info.deductions || [];
          hasRealWeather = !!info.hasLiveWeather;
          // The canonical blends campsite quality (15%) into the score but
          // does NOT emit it as a deduction row. Carry its inputs so the
          // footer can use the real row sum and the breakdown can explain
          // the difference between Base − rows and the ring.
          pitchBlend = (info.pitchBlend && typeof info.pitchBlend.pitch === 'number') ? info.pitchBlend : null;
        }
      }
    } catch (_) {}

    // Fallback: live weather data → compute deductions (same algorithm).
    // ONLY when the canonical is absent — see `canonicalAnswered` above.
    if (score == null && !canonicalAnswered) {
      try {
        // Route through the canonical AT weather accessor when loaded (same
        // reclaim as the Pitch surfaces): it installs/claims the live bridge
        // and never silently serves a mock payload left on the legacy seam.
        var ws = null;
        if (typeof window !== 'undefined' && typeof window.atWxService === 'function') {
          try { ws = window.atWxService(); } catch (_) { ws = null; }
        }
        if (!ws && typeof window !== 'undefined') {
          ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
        }
        if (ws && typeof ws.getWeatherData === 'function') {
          var origin = draft.origin || '';
          if (!origin && typeof window.localStorage !== 'undefined') {
            try {
              var dRaw = window.localStorage.getItem((typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft'));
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
          // A payload existing is NOT the same as the payload being LIVE. The
          // demo provider answers a request with a full `current` block, so
          // `wData.current` alone made a keyless session score like real
          // weather: this card painted 100 / "Well dialed" / "No deductions"
          // while the full Score widget and the designer's Conditions card —
          // which both read the canonical atComputeTripScore, and which returns
          // `score: null` without live weather — said "No forecast available".
          // Worse, setting hasRealWeather from a demo payload also SUPPRESSED
          // the demo badge below (`demoReason = !hasRealWeather ? ... : null`),
          // so the one signal that could have explained the number was hidden.
          // Ask the single source of truth instead — the same seam _demoReason
          // and ScoreFullWidget use — and refuse to score demo data. Fail OPEN
          // when the seam is absent (older bundle / sandbox): the fallback is
          // exactly what those environments depend on.
          if (wData && wData.current && !_weatherIsDemo(wData)) {
            hasRealWeather = true;
            var c = wData.current;
            var wind = typeof c.wind === 'number' ? c.wind : 0;
            var rain = typeof c.rain === 'number' ? c.rain : 0;
            var temp = typeof c.temp === 'number' ? c.temp : 0;
            // Providers format feels-like as a string ("-8°C") — the canonical
            // window.parseFeel helper parses it so the cold penalty matches
            // the shared algorithm.
            var feel = window.parseFeel
              ? window.parseFeel(c.feel, typeof c.temp === 'number' ? c.temp : 0)
              : (typeof c.feel === 'number' ? c.feel : (typeof c.temp === 'number' ? c.temp : 0));
            var uvi = typeof c.uvi === 'number' ? c.uvi : 0;
            if (wind >= 30) {
              var windPen = (typeof window !== 'undefined' && typeof window.computeWindPenalty === 'function')
                ? window.computeWindPenalty(wind, 30)
                : Math.max(0, Math.round((wind - 25) * 1.2));
              deductions.push({ icon: '💨', label: 'Wind impact', val: windPen, pct: Math.min(100, windPen * 8) });
              totalDed += windPen;
            }
            if (rain >= 30) {
              var rainPen = (typeof window !== 'undefined' && typeof window.computeRainPenalty === 'function')
                ? window.computeRainPenalty(rain, 30)
                : Math.max(0, Math.round(rain / 5));
              deductions.push({ icon: '🌧️', label: 'Rain impact', val: rainPen, pct: Math.min(100, rainPen * 5) });
              totalDed += rainPen;
            }
            // The trip's ONE shared grade (js/services/EffortGrade.mjs). This
            // used to be a private copy that preferred the mirror and then
            // re-derived from the activity by hand (audit 2026-09-20).
            var _swInten = effortGrade(draft);
            var _swHeatGate = Math.min(30, 36 - (_swInten === 'high' ? 6 : (_swInten === 'mod' ? 2 : 0)) - 1);
            // Mirrors the canonical atComputeTripScore gate: the cold penalty
            // opens at the Insights advisory's own feels-like threshold (5°C),
            // lifted by effort — never at 2°C, which scored a cold-warned trip
            // as perfect weather.
            var _swColdGate = 5 + Math.round((_swInten === 'high' ? 4 : (_swInten === 'mod' ? 2 : 0)) / 2);
            if (feel <= _swColdGate || temp >= _swHeatGate) {
              var tempPen;
              if (temp >= _swHeatGate && typeof window !== 'undefined' && typeof window.atHeatPenalty === 'function') tempPen = window.atHeatPenalty(temp, _swInten);
              else if (temp >= _swHeatGate) tempPen = temp >= 42 ? 32 : (temp >= 40 ? 28 : (temp >= 38 ? 22 : (temp >= 36 ? 16 : (temp >= 30 ? 6 : 0))));
              else if (typeof window !== 'undefined' && typeof window.atColdPenalty === 'function') tempPen = window.atColdPenalty(feel, _swInten);
              else tempPen = feel <= 0 ? 12 : 8;
              if (tempPen > 0) {
                deductions.push({ icon: '🌡️', label: 'Temp impact', val: tempPen, pct: Math.min(100, tempPen * 10) });
                totalDed += tempPen;
              }
            }
            if (uvi >= 8) {
              var uvPen = (typeof window !== 'undefined' && typeof window.computeUvPenalty === 'function')
                ? window.computeUvPenalty(uvi, 8)
                : 5;
              deductions.push({ icon: '☀️', label: 'UV exposure', val: uvPen, pct: 50 });
              totalDed += uvPen;
            }
          }
        }
      } catch (_) {}

      var intensity = effortGrade(draft);
      totalDed = (typeof window !== 'undefined' && typeof window.applyIntensityAdjustment === 'function')
        ? window.applyIntensityAdjustment(totalDed, intensity)
        : (intensity === 'high' ? totalDed + 10 : (intensity === 'low' ? totalDed - 5 : totalDed));

      if (hasRealWeather || deductions.length > 0) {
        score = (typeof window !== 'undefined' && typeof window.clampScore === 'function')
          ? window.clampScore(100 - totalDed)
          : Math.max(0, Math.min(100, 100 - totalDed));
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
        }
      }
    }

      // Empty state: no forecast / no data at all. The canonical score is
      // null when no live/demo weather payload exists (user request
      // 2026-09: a fabricated intensity number is misleading) — show an
      // honest unavailable state, never a made-up score.
      if (score == null) {
        var isOverdue = typeof window !== 'undefined' && window.atActiveTripOverdue && window.atActiveTripOverdue();
        var noWindow = !!(scoreInfo && scoreInfo.noWindowForecast === true);
        setBind(slotEl, 'ov-scorecard-num', '--');
        if (isOverdue) {
          setBind(slotEl, 'ov-scorecard-advice', 'Score unavailable — trip window has passed.');
          setBind(slotEl, 'ov-scorecard-sub', 'The planned trip window has ended.');
        } else if (noWindow) {
          setBind(slotEl, 'ov-scorecard-advice', _t('widget.score.empty.noWindowForecast', 'No forecast in this trip window'));
          setBind(slotEl, 'ov-scorecard-sub', _t('widget.score.empty.noWindowForecastSub', 'The forecast covers hours outside your trip. Refresh, or move the trip window.'));
        } else if (draft && draft.origin) {
          setBind(slotEl, 'ov-scorecard-advice', _t('widget.score.empty.noForecast', 'No forecast available yet.'));
          setBind(slotEl, 'ov-scorecard-sub', _t('widget.score.empty.addSource', 'Add a weather source to score this trip.'));
        } else {
          setBind(slotEl, 'ov-scorecard-advice', _t('widget.score.empty.noTrip', 'No active trip. Plan a trip to see a score.'));
          setBind(slotEl, 'ov-scorecard-sub', '--');
        }
        setBind(slotEl, 'ov-score-ded-total', '--');
        // "Base score 100 / Deductions --" is arithmetic for a number that
        // does not exist. In the unavailable state the card shows the reason
        // and nothing that implies a score was computed (user report: the
        // footer sat under a "--" dial reading like a 100 that had been
        // graded).
        var baseElNoData = slotEl.querySelector('#ov-score-base');
        if (baseElNoData) baseElNoData.hidden = true;
        var bdElNoData = slotEl.querySelector('#ov-score-breakdown');
        if (bdElNoData) {
          var emptyMsg = isOverdue ? 'Score unavailable — trip window has passed.'
            : (noWindow ? _t('widget.score.empty.noWindowForecastShort', 'No forecast in this trip window')
            : _t('widget.score.empty.noForecastShort', 'No forecast available'));
          bdElNoData.innerHTML = '<div class="ov-score-clean">' + _escHtml(emptyMsg) + '</div>';
        }
        // This early return used to skip the demo badge entirely, so the
        // no-score state shipped with no explanation. Paint it here too — the
        // same _demoReason the scored path asks, and the same question.
        _applyDemoBadge(slotEl, !hasRealWeather ? _demoReason(wData) : null);
        return;
      }

    // ── Populate UI with computed score ───────────────────────
    var scoreStale = !!(scoreInfo && scoreInfo.stale === true);
    try {
      var staleEl = slotEl.querySelector('#ov-score-stale');
      if (staleEl) {
        staleEl.textContent = scoreStale ? _t('widget.score.stale.badge', 'Stale') : '';
        staleEl.hidden = !scoreStale;
      }
    } catch (_) {}

    // Dial
    setBind(slotEl, 'ov-scorecard-num', score);
    // A scored card shows the base/deduction footer (the empty branch above
    // hides it); set explicitly so a re-render over a no-score state restores it.
    var baseEl = slotEl.querySelector('#ov-score-base');
    if (baseEl) baseEl.hidden = false;
    var dial = slotEl.querySelector('#ov-score-dial');
    if (dial && dial.style && typeof dial.style.setProperty === 'function') {
      dial.style.setProperty('--sc-pct', score);
      var dialColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f59e0b' : '#ef4444');
      dial.style.setProperty('--sc-color', dialColor);
    }

    // Advice + sub — mirrors the FULL panel verdict/sub copy exactly
    // (user request: the full version wins — both surfaces must show the
    // same text: “Well dialed / Strong readiness. No major concerns.”)
    var advice = score >= 80 ? _t('widget.score.verdict.great', 'Well dialed')
      : (score >= 60 ? _t('widget.score.verdict.ok', 'Some caution needed')
      : '\u26A0\uFE0F ' + _t('widget.score.verdict.tough', 'Challenging conditions'));
    var adviceSub = scoreStale
      ? _t('widget.score.stale.sub', 'The trip window has passed. Showing the score saved from the last forecast.')
      : (score >= 80 ? _t('widget.score.advice.great', 'Strong readiness. No major concerns.')
      : (score >= 60 ? _t('widget.score.advice.ok', 'Good conditions, but review weather advisories.')
      : _t('widget.score.advice.tough', 'Difficult conditions — consider postponing or adjusting route.')));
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
    // Color-grade the numeric score inside the dial to match the full
    // panel (at-ov-score) — same green/amber/red threshold.
    var numEl = slotEl.querySelector('#ov-scorecard-num');
    if (numEl && numEl.style) numEl.style.color = leadColor;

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

    // Live marker + the whole-trip worst hour. Both are additive lines: they
    // never replace the score, the verdict or the range chip, so a trip that
    // has neither looks exactly as it did before.
    try {
      var liveEl = slotEl.querySelector('#ov-score-live');
      if (liveEl) {
        if (hasRealWeather && _tripIsLive()) {
          liveEl.textContent = _t('widget.score.liveChip', '⟳ Live · {time}', { time: _clockLabel(Date.now()) });
          liveEl.hidden = false;
        } else {
          liveEl.hidden = true;
        }
      }
      var worstEl = slotEl.querySelector('#ov-score-worst');
      if (worstEl) {
        var worst = (scoreInfo && scoreInfo.worst) ? scoreInfo.worst : null;
        if (worst && worst.label && typeof worst.atMs === 'number' && isFinite(worst.atMs)) {
          worstEl.textContent = _t('widget.score.worstWindow', 'Worst on route: {what} · {time}', {
            what: worst.label,
            time: _clockLabel(worst.atMs)
          });
          worstEl.hidden = false;
        } else {
          worstEl.textContent = '';
          worstEl.hidden = true;
        }
      }
    } catch (_) {}

    // Breakdown (from weather deductions, model-estimate adjustment, or clean)
    var bdEl = slotEl.querySelector('#ov-score-breakdown');
    var dedTotalText = '0';
    if (bdEl && typeof bdEl.innerHTML !== 'undefined') {
      var html = '';
      var rowSum = 0;
      if (deductions.length > 0) {
        for (var i = 0; i < deductions.length; i++) {
          var d = deductions[i];
          html += '<div class="ov-score-subrow"><span class="si" aria-hidden="true">' + d.icon + '</span><span class="sl">' + _escHtml(_dedLabel(d.label)) + '</span> <span class="sv">-' + d.val + '</span><div class="strack"><div class="sfill" style="width:' + d.pct + '%;"></div></div></div>';
          rowSum += Number(d.val) || 0;
        }
        // Footer total = the SUM of the real rows (not 100 − score): the
        // canonical may blend a campsite-quality component into the ring
        // that has no deduction row, which would otherwise make the footer
        // silently disagree with its own list (mirrors ScoreFullWidget).
        dedTotalText = '-' + rowSum;
        if (pitchBlend) {
          var _blendDetail = _t('widget.score.blendDetail', 'Weather safety {w}/100 (85% weight) \u00B7 Campsite quality {c}/100 (15% weight)', { w: pitchBlend.weather, c: pitchBlend.pitch });
          html += '<div class="ov-score-subrow ov-score-blend">' +
            '<span class="si" aria-hidden="true">\u26FA</span>' +
            '<span class="sl">' + _t('widget.score.blend.title', 'Campsite blend (15%)') + '</span>' +
            '<span class="sv">' + pitchBlend.pitch + '/100</span>' +
            '<div class="ov-score-blend-note">' + _escHtml(_blendDetail) + '</div>' +
          '</div>';
        }
      } else if (score != null && score < 100) {
        // Score came from the route/forecast model (no live weather deductions).
        // Show the effective adjustment so Base 100 / Deductions agree with the score.
        var modelDed = 100 - score;
        html += '<div class="ov-score-subrow"><span class="si" aria-hidden="true">📊</span><span class="sl">' + _t('widget.score.ded.model', 'Model adjustment') + '</span> <span class="sv">-' + modelDed + '</span><div class="strack"><div class="sfill" style="width:' + Math.min(100, modelDed * 8) + '%;"></div></div></div>';
        dedTotalText = '-' + modelDed;
      } else {
        html += '<div class="ov-score-clean">' + _t('widget.score.clean', '✓ No deductions') + '</div>';
      }
      bdEl.innerHTML = html;
    }

    setBind(slotEl, 'ov-score-ded-total', dedTotalText);

    // (The old intensity window row — "Moderate conditions" — was
    // removed: it repeated the verdict/sub text, and at high intensity it
    // duplicated "Challenging conditions" verbatim. The full panel, the
    // canonical surface, has no such row.)

    // Demo / API-key strategy (user request: the numeric 88/100 chip is
    // removed — the dial owns the number). The demo signal relocates to
    // the canonical header .plugin-demo-badge (same as Alpine): revealed
    // only when the score cannot be computed from live weather, and wired
    // to the friendly explainer dialog deep-linked to API-key config.
    _applyDemoBadge(slotEl, !hasRealWeather ? _demoReason(wData) : null);

    // ── Breakdown collapse toggle (user request) ─────────────────────
    // Applies the persisted state (missing key = visible) + wires the
    // section's OWN head toggle (label + chevron). Runs last so the
    // section keeps whatever the render just wrote into it.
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
    _cleanupScoreLiveSync(slotEl);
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

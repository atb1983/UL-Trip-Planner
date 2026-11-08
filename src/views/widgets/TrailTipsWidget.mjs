/**
 * TrailTipsWidget.mjs — dashboard "Trail Tips" widget.
 * ===================================================
 * Visual rotating tips carousel:
 *   - Big emoji + title + body text
 *   - Auto-rotate with pause on hover
 *   - "x / N" counter badge + prev/next steppers
 *   - Context-aware: tips are filtered to the active trip's conditions
 *     (overnight vs day hike) so irrelevant tips are hidden.
 *
 * The tip content lives in the editable sibling module
 * `trailTipsData.mjs` (TRAIL_TIPS) — change tips there, not here.
 *
 * Mount contract:
 *   window.mountTrailTipsWidget(slotEl, props)
 *   window.unmountTrailTipsWidget(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  import { TRAIL_TIPS } from './trailTipsData.mjs';
  // Audit D14 (PR-SEP-10): records the tips this surface shows, so the
  // dialer's `tips_not_started` rule has a fact it can clear. TRAIL_TIPS rows
  // carry no `key` (emoji/title/body only), so the identity is the title,
  // which must stay unique across the pool — a renamed tip then reads as a new
  // one, which is the honest outcome for a "have you seen this" list, but a
  // duplicated title would silently merge two tips into one seen-marker.
  // TrailTipsWidget.tests.js asserts that uniqueness.
  import { markTipViewed } from './trip-dialer-facts.mjs';

  function _ttSlug(title) { return String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function _ttTipText(tip, field, fallback) {
    try {
      if (typeof window !== 'undefined' && window.globalT && tip && tip.title) {
        var k = 'widget.trailTip.' + _ttSlug(tip.title) + '.' + field;
        var v = window.globalT(k);
        if (v && v !== k) return v;
      }
    } catch (_) {}
    return fallback;
  }

  function trailTipKey(tip) {
    return tip && tip.title ? 'trail:' + tip.title : '';
  }

  /**
   * Resolve the active-trip context used to tailor which tips show.
   * Source of truth: the draft trip stored by the Trip Designer in
   * `td_shell_designer_draft` (localStorage), plus the lifecycle phase
   * from `window.atDeriveTripState()` and live conditions from the
   * hydrated mission result (`window.lastApiResult`) — both read
   * defensively (fall back silently).
   *
   * ctx shape:
   *   { hasTrip, activity, isOvernight, durationDays, intensity, crew,
   *     origin, phase,
   *     distance,        // planned km (draft)
   *     packWeight,      // planned pack weight kg (draft)
   *     startDate,       // ISO date (draft)
   *     season,          // 'spring' | 'summer' | 'fall' | 'winter' (northern)
   *     tempC,           // live current temp °C (lastApiResult) or null
   *     dogComing,       // bool (mission params)
   *     sleepMode }      // 0 = comfort, 1 = ultralight (mission params)
   */
  function resolveTripContext() {
    var ctx = {
      hasTrip: false,
      activity: null,
      isOvernight: false,
      durationDays: 0,
      intensity: null,
      crew: null,
      origin: null,
      phase: 'pre-deploy',
      distance: 0,
      packWeight: 0,
      startDate: null,
      season: null,
      tempC: null,
      windSpeed: null,
      hasRain: null,
      precipIntensity: null,
      uvIndex: null,
      dogComing: false,
      sleepMode: null
    };
    try {
      if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
        ctx.phase = window.atDeriveTripState();
      }
    } catch (_) { /* best-effort */ }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        if (raw) {
          var d = JSON.parse(raw) || {};
          ctx.hasTrip = true;
          ctx.activity = (d.activity || '').toString().toLowerCase();
          ctx.durationDays = Number(d.durationDays) || 0;
          // An overnighter/multi-day trip spans at least one night.
          ctx.isOvernight = ctx.durationDays >= 1;
          ctx.intensity = d.intensity || null;
          ctx.crew = d.crew || null;
          ctx.origin = d.origin || null;
          ctx.distance = Number(d.distance) || 0;
          ctx.packWeight = Number(d.packWeight) || 0;
          ctx.startDate = d.startDate || null;
          if (ctx.startDate) {
            var m = new Date(ctx.startDate).getMonth();
            if (!isNaN(m)) {
              // Northern-hemisphere seasons by month.
              ctx.season = (m >= 2 && m <= 4) ? 'spring'
                : (m >= 5 && m <= 7) ? 'summer'
                  : (m >= 8 && m <= 10) ? 'fall' : 'winter';
            }
          }
        }
      }
    } catch (_) { /* best-effort */ }
    // Live conditions from the hydrated mission result (best-effort —
    // absent during early planning, stale-safe after a fresh draft wipes
    // lastApiResult).
    try {
      if (typeof window !== 'undefined' && window.lastApiResult &&
          typeof window.lastApiResult === 'object') {
        var wx = window.lastApiResult.weather;
        if (wx && wx.current && typeof wx.current.temp === 'number') {
          ctx.tempC = wx.current.temp;
        }
        // Add wind/rain/UV fields from live weather result
        if (wx && wx.current) {
          ctx.windSpeed = wx.current.wind_speed || null;
          ctx.hasRain = (wx.current.weather && wx.current.weather[0] && wx.current.weather[0].main === 'Rain') || (wx.current.rain ? true : null);
          ctx.precipIntensity = wx.current.rain ? wx.current.rain['1h'] || null : null;
          ctx.uvIndex = wx.current.uvi || null;
        }
        var mp = window.lastApiResult.missionParams;
        if (mp && typeof mp === 'object') {
          ctx.dogComing = (mp.dogComing === true || mp.dogComing === 'true');
          if (mp.sleepMode !== undefined && mp.sleepMode !== null) {
            ctx.sleepMode = Number(mp.sleepMode);
          }
        }
      }
    } catch (_) { /* best-effort */ }
    return ctx;
  }

  // Trail Tips are scoped to the active trip: with no trip planned there is
  // nothing to tailor to, so we return an empty list and the widget shows an
  // empty state instead. When a trip exists, `when(ctx)` further narrows the
  // pool (e.g. overnight-only tips).
  function relevantTips(ctx) {
    if (!ctx.hasTrip) return [];
    var list = [];
    for (var i = 0; i < TRAIL_TIPS.length; i++) {
      var t = TRAIL_TIPS[i];
      if (!t.when || t.when(ctx)) list.push(t);
    }
    return list.length ? list : TRAIL_TIPS.slice();
  }

  var TEMPLATE =
    window.BaseWidget.container(
      window.BaseWidget.header('💡', ((typeof window!=='undefined'&&window.globalT&&window.globalT('dashboard.widget.missionTips.title'))||'Trail Tips'), null, {
        titleId: 'tt-widget-title',
        i18nKey: 'widget.title.trailTips'
      }) +
      '<div class="widget-mini-preview">'+
        '<span data-bind="tt-mini-emoji" style="font-size:16px;line-height:1;flex-shrink:0;">🎒</span>'+
        '<span data-bind="tt-mini-title" style="flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Pack Light</span>'+
      '</div>'+
      '<div class="tt-body" data-bind="tt-body" style="padding:2px 0 0;">'+
        '<div class="tt-card" data-bind="tt-card" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">'+
          '<span class="tt-emoji" data-bind="tt-emoji" style="font-size:24px;line-height:1;flex-shrink:0;">🎒</span>'+
          '<div style="flex:1;min-width:0;">'+
            '<div class="tt-title" data-bind="tt-title" style="font-family:\'Sora\',sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);margin-bottom:2px;">Pack Light</div>'+
            '<div class="tt-body-text" data-bind="tt-body-text" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;">Every gram counts. Aim for a base weight under 4.5 kg.</div>'+
          '</div>'+
        '</div>'+
      '</div>',
      null,
      { labelledBy: 'tt-widget-title' }
    );

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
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

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function mountTrailTipsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var ctx = resolveTripContext();
    var tips = shuffle(relevantTips(ctx));
    var currentIdx = 0;
    var intervalId = null;
    var paused = false;

    var emojiEl = slotEl.querySelector('[data-bind="tt-emoji"]');
    var titleEl = slotEl.querySelector('[data-bind="tt-title"]');
    var bodyEl = slotEl.querySelector('[data-bind="tt-body-text"]');
    var cardEl = slotEl.querySelector('[data-bind="tt-card"]');
    var miniEmojiEl = slotEl.querySelector('[data-bind="tt-mini-emoji"]');
    var miniTitleEl = slotEl.querySelector('[data-bind="tt-mini-title"]');

    function showTip(idx) {
      if (!tips.length) return;
      idx = ((idx % tips.length) + tips.length) % tips.length;
      currentIdx = idx;
      var tip = tips[idx];
      if (emojiEl) emojiEl.textContent = tip.emoji;
      if (titleEl) titleEl.textContent = _ttTipText(tip,'title',tip.title);
      if (bodyEl) bodyEl.textContent = _ttTipText(tip,'body',tip.body || tip.desc || '');
      if (miniEmojiEl) miniEmojiEl.textContent = tip.emoji;
      if (miniTitleEl) miniTitleEl.textContent = _ttTipText(tip,'title',tip.title);
    }

    function nextTip() {
      if (!paused) showTip(currentIdx + 1);
    }

    if (!tips.length) {
      // No active trip → empty state (Trail Tips are trip-scoped).
      if (emojiEl) emojiEl.textContent = '🗺️';
      var _noTripTitle = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('widget.trailTips.noTrip.title') || 'No active trip yet' : 'No active trip yet';
      var _noTripBody = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('widget.trailTips.noTrip.body') || 'Trail tips appear here once you plan an active trip in the Trip Designer.' : 'Trail tips appear here once you plan an active trip in the Trip Designer.';
      if (titleEl) titleEl.textContent = _noTripTitle;
      if (bodyEl) bodyEl.textContent = _noTripBody;
      if (miniEmojiEl) miniEmojiEl.textContent = '🗺️';
      if (miniTitleEl) miniTitleEl.textContent = _noTripTitle;
      slotEl.__ttInterval = null;
      return;
    }

    showTip(0);
    intervalId = setInterval(nextTip, 8000);

    if (cardEl) {
      cardEl.addEventListener('mouseenter', function () { paused = true; });
      cardEl.addEventListener('mouseleave', function () { paused = false; });
      // Audit D14: engagement, not mount. This widget renders on the
      // dashboard and on the Active Trip, both of which mount it without the
      // user asking for tips, so a write on mount would clear the nudge for
      // everyone. The pointer entering the card is the signal.
      cardEl.addEventListener('mouseenter', function () {
        var shown = tips[currentIdx];
        var k = trailTipKey(shown);
        if (k) markTipViewed(k);
      });
    }

    slotEl.__ttInterval = intervalId;
  }

  function unmountTrailTipsWidget(slotEl) {
    if (!slotEl) return;
    if (slotEl.__ttInterval) {
      clearInterval(slotEl.__ttInterval);
      slotEl.__ttInterval = null;
    }
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTrailTipsWidget = mountTrailTipsWidget;
    window.unmountTrailTipsWidget = unmountTrailTipsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TrailTips', {
        mount: mountTrailTipsWidget,
        unmount: unmountTrailTipsWidget
      });
    }
  }
export { mountTrailTipsWidget, unmountTrailTipsWidget, resolveTripContext, relevantTips, shuffle, trailTipKey };

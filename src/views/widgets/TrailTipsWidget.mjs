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

  function _ttSvg(name, fallback) {
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    if (name && icons[name]) return icons[name];
    return fallback || '';
  }

  function _ttTipIcon(tip) {
    if (!tip) return _ttSvg('svgSparkle', '');
    var key = tip.icon || '';
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    if (key && icons[key]) return icons[key];
    var byKey = {
      svgSun: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>',
      svgDroplet: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s6 6.4 6 10.3A6 6 0 0 1 6 13.8c0-3.9 6-10.3 6-10.3z"></path></svg>',
      svgLeaf: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 4c-7 0-12 3-14 8 0 5 3 8 8 8 5-2 8-7 8-14 0-.7-.7-2-2-2z"></path><path d="M6 12c3 0 6 2 8 6"></path></svg>',
      svgSnowflake: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v18"></path><path d="M4.2 7.5 19.8 16.5"></path><path d="M19.8 7.5 4.2 16.5"></path><path d="m9 5 3 2 3-2"></path><path d="m9 19 3-2 3 2"></path><path d="m5 10.5 3.5.5L10 8"></path><path d="m14 16 1.5-3 3.5.5"></path></svg>',
      svgBolt: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"></path></svg>'
    };
    if (key && byKey[key]) return byKey[key];
    var em = tip.emoji || '';
    if (em === '💧' || em === '🚰' || em === '🧴') return byKey.svgDroplet;
    if (em === '☀️' || em === '🥵') return byKey.svgSun || _ttSvg('svgCloudSun', '');
    if (em === '❄️' || em === '🧊') return byKey.svgSnowflake;
    if (em === '🌿' || em === '🌸' || em === '🍂') return byKey.svgLeaf;
    if (em === '🔋') return byKey.svgBolt;
    if (em === '🧭') return _ttSvg('svgCompass', '');
    if (em === '🌡️') return _ttSvg('svgThermometer', '');
    if (em === '🌙' || em === '🛌') return _ttSvg('svgMoon', '');
    if (em === '🌄') return _ttSvg('svgSunrise', '');
    if (em === '🌧️' || em === '☔' || em === '⛈️') return _ttSvg('svgCloudRain', '');
    if (em === '🌫️') return _ttSvg('svgCloudSun', '');
    if (em === '💨' || em === '🌬️') return _ttSvg('svgWind', '');
    if (em === '🔥' || em === '🧯') return _ttSvg('svgFlame', '');
    if (em === '🏕️') return _ttSvg('svgCamp', '');
    if (em === '⛰️' || em === '🏔️' || em === '🪨') return _ttSvg('svgMountain', '');
    if (em === '🧤') return _ttSvg('svgShirt', '');
    if (em === '💉' || em === '💊') return _ttSvg('svgBandage', '');
    if (em === '⏱️') return _ttSvg('svgClock', '');
    if (em === '📱') return _ttSvg('svgSignal', '');
    if (em === '🆘') return _ttSvg('svgAlert', '');
    if (em === '🎒') return _ttSvg('svgBox', '');
    if (em === '🍫' || em === '🍌') return _ttSvg('svgMeal', '');
    if (em === '🌍') return _ttSvg('svgRoute', '');
    if (em === '📏') return _ttSvg('svgRuler', '');
    if (em === '⚖️') return _ttSvg('svgScale', '');
    if (em === '🐕' || em === '🐻' || em === '🐕‍🦺') return _ttSvg('svgPaw', '');
    if (em === '🚴' || em === '🏃') return _ttSvg('svgActivity', '');
    if (em === '🧍') return _ttSvg('svgUser', '');
    if (em === '🥾') return _ttSvg('svgFootprints', '');
    return _ttSvg('svgSparkle', '') || _ttSvg('svgCompass', '');
  }

  function _ttHeaderIcon() {
    return _ttSvg('svgSparkle', '') || _ttSvg('svgCompass', '');
  }

  function _ttEmptyIcon() {
    return _ttSvg('svgMap', '') || _ttSvg('svgCompass', '');
  }

  function _ttCategory(tip) {
    var key = String((tip && tip.icon) || '').toLowerCase();
    var title = String((tip && tip.title) || '').toLowerCase();
    var em = String((tip && tip.emoji) || '');
    if (key === 'svgdroplet' || key === 'svgwater' || /water|hydrat|creek|drink|spf|sunscreen/.test(title) || em === '💧' || em === '🚰' || em === '🧴') return 'water';
    if (key === 'svgmeal' || /calor|food|nutrition|snack|eat|cramp|breakfast|cook|dinner/.test(title) || em === '🍫' || em === '🍌' || em === '🍽️') return 'food';
    if (key === 'svgcompass' || key === 'svgroute' || key === 'svgmap' || /route|navigat|map|compass|gps|waypoint|know your route/.test(title) || em === '🧭' || em === '🌍') return 'navigation';
    if (key === 'svgsun' || key === 'svgsunrise' || key === 'svgcloudsun' || key === 'svgcloudrain' || key === 'svgwind' || key === 'svgsnowflake' || key === 'svgthermometer' || /sun|heat|uv|cold|winter|snow|rain|storm|weather|wind|fog|layer|temperature|daylight/.test(title) || em === '☀️' || em === '🥵' || em === '❄️' || em === '🧊' || em === '🌧️' || em === '☔' || em === '⛈️' || em === '🌫️' || em === '💨' || em === '🌬️' || em === '🌡️' || em === '🌄' || em === '🧤') return 'weather';
    if (key === 'svgbandage' || key === 'svgalert' || key === 'svgsignal' || key === 'svgshield' || /first aid|emergency|safety|injur|medical|blister|communi|satellite|inreach|locator|wildlife|bear|fire/.test(title) || em === '💉' || em === '💊' || em === '🆘' || em === '📱' || em === '🐻' || em === '🔥' || em === '🧯') return 'safety';
    if (key === 'svgcamp' || key === 'svgmoon' || /camp|sleep|tent|overnight|shelter|pitch/.test(title) || em === '🏕️' || em === '🌙' || em === '🛌') return 'camp';
    if (key === 'svgleaf' || key === 'svgpaw' || key === 'svgmountain' || /leave no trace|wildlife|dog|creek|crossing|altitude|trail etiquette|nature/.test(title) || em === '🌿' || em === '🌸' || em === '🍂' || em === '🐕' || em === '🐕‍🦺' || em === '🪨' || em === '⛰️' || em === '🏔️') return 'nature';
    if (key === 'svgclock' || key === 'svgactivity' || key === 'svguser' || key === 'svgruler' || key === 'svgscale' || /pace|start early|structure|long day|solo|intensity|time|daylight|plan/.test(title) || em === '⏱️' || em === '🏃' || em === '🚴' || em === '🧍' || em === '📏' || em === '⚖️') return 'planning';
    if (key === 'svgbox' || key === 'svgbolt' || key === 'svgfootprints' || key === 'svgshirt' || key === 'svgflame' || /pack|gear|boot|power|battery|redundan|tool|weight|ultralight|clothing/.test(title) || em === '🎒' || em === '🔋' || em === '🥾') return 'gear';
    return 'default';
  }

  function _ttTint(cat) {
    var map = {
      water:     { fg: '#38bdf8', bg: 'rgba(56,189,248,0.14)' },
      food:      { fg: '#fb923c', bg: 'rgba(251,146,60,0.14)' },
      navigation:{ fg: '#818cf8', bg: 'rgba(129,140,248,0.14)' },
      weather:   { fg: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
      safety:    { fg: '#f87171', bg: 'rgba(248,113,113,0.14)' },
      camp:      { fg: '#a78bfa', bg: 'rgba(167,139,250,0.14)' },
      nature:    { fg: '#34d399', bg: 'rgba(52,211,153,0.14)' },
      planning:  { fg: '#22d3ee', bg: 'rgba(34,211,238,0.14)' },
      gear:      { fg: '#94a3b8', bg: 'rgba(148,163,184,0.14)' },
      default:   { fg: '#06b6d4', bg: 'rgba(6,182,212,0.14)' }
    };
    return map[cat] || map.default;
  }

  function _ttIconMarkup(svg, cls, style, tint) {
    if (!svg) return '';
    var fg = (tint && tint.fg) || 'var(--accent,#06b6d4)';
    var bg = (tint && tint.bg) || 'rgba(6,182,212,0.10)';
    var base = 'display:inline-flex;align-items:center;justify-content:center;color:' + fg + ';background:' + bg + ';';
    return '<span class="' + (cls || '') + '" aria-hidden="true" style="' + base + (style || '') + '">' + svg + '</span>';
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

  function _ttWidgetTemplate() {
    return window.BaseWidget.container(
      window.BaseWidget.header(_ttHeaderIcon(), ((typeof window!=='undefined'&&window.globalT&&window.globalT('dashboard.widget.missionTips.title'))||'Trail Tips'), null, {
        titleId: 'tt-widget-title',
        i18nKey: 'widget.title.trailTips'
      }) +
      '<style>.tt-widget-root .tt-emoji svg{display:block;width:22px;height:22px}.tt-widget-root .w-emoji svg{display:block;width:1em;height:1em}.tt-mini-preview{display:flex;align-items:center;gap:8px;min-width:0}.tt-mini-preview .tt-mini-tip{flex:1;min-width:0;font-size:11px;font-weight:600;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style>' +
      '<div class="widget-mini-preview tt-mini-preview" data-bind="tt-mini-wrap">' +
        '<span class="tt-mini-ico" aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;flex-shrink:0;"></span>' +
        '<span class="tt-mini-tip" data-bind="tt-mini-tip">Trail tip</span>' +
      '</div>' +
      '<div class="tt-widget-root">' +
      '<div class="tt-body" data-bind="tt-body" style="padding:2px 0 0;">'+
        '<div class="tt-card" data-bind="tt-card" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">'+
          _ttIconMarkup(_ttSvg('svgBox', ''), 'tt-emoji', 'width:28px;height:28px;border-radius:8px;flex-shrink:0;', _ttTint('gear')) +
          '<div style="flex:1;min-width:0;">'+
            '<div class="tt-title" data-bind="tt-title" style="font-family:\'Sora\',sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);margin-bottom:2px;">Pack Light</div>'+
            '<div class="tt-body-text" data-bind="tt-body-text" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;">Every gram counts. Aim for a base weight under 4.5 kg.</div>'+
          '</div>'+
        '</div>'+
      '</div>' +
      '</div>',
      null,
      { labelledBy: 'tt-widget-title' }
    );
  }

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
    slotEl.innerHTML = applyI18n(_ttWidgetTemplate(), locale);

    var ctx = resolveTripContext();
    var tips = shuffle(relevantTips(ctx));
    var currentIdx = 0;
    var intervalId = null;
    var paused = false;

    var emojiEl = slotEl.querySelector('.tt-emoji');
    var titleEl = slotEl.querySelector('[data-bind="tt-title"]');
    var bodyEl = slotEl.querySelector('[data-bind="tt-body-text"]');
    var cardEl = slotEl.querySelector('[data-bind="tt-card"]');
    var miniTipEl = slotEl.querySelector('[data-bind="tt-mini-tip"]');
    var miniIcoEl = slotEl.querySelector('.tt-mini-ico');

    function _setIcon(el, svg) {
      if (!el) return;
      if (typeof el.innerHTML === 'string' || el.innerHTML !== undefined) el.innerHTML = svg || '';
      else el.textContent = '';
    }

    function showTip(idx) {
      if (!tips.length) return;
      idx = ((idx % tips.length) + tips.length) % tips.length;
      currentIdx = idx;
      var tip = tips[idx];
      var svg = _ttTipIcon(tip);
      var tint = _ttTint(_ttCategory(tip));
      _setIcon(emojiEl, svg);
      if (emojiEl && emojiEl.style) {
        emojiEl.style.color = tint.fg;
        emojiEl.style.background = tint.bg;
      }
      if (titleEl) titleEl.textContent = _ttTipText(tip,'title',tip.title);
      if (bodyEl) bodyEl.textContent = _ttTipText(tip,'body',tip.body || tip.desc || '');
      _setIcon(miniIcoEl, svg);
      if (miniIcoEl && miniIcoEl.style) {
        miniIcoEl.style.color = tint.fg;
        miniIcoEl.style.background = tint.bg;
        miniIcoEl.style.borderRadius = '4px';
        miniIcoEl.style.width = '16px';
        miniIcoEl.style.height = '16px';
      }
      if (miniTipEl) miniTipEl.textContent = _ttTipText(tip,'title',tip.title);
    }

    function nextTip() {
      if (!paused) showTip(currentIdx + 1);
    }

    if (!tips.length) {
      // No active trip → empty state (Trail Tips are trip-scoped).
      var emptySvg = _ttEmptyIcon();
      var emptyTint = _ttTint('default');
      _setIcon(emojiEl, emptySvg);
      if (emojiEl && emojiEl.style) {
        emojiEl.style.color = emptyTint.fg;
        emojiEl.style.background = emptyTint.bg;
      }
      var _noTripTitle = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('widget.trailTips.noTrip.title') || 'No active trip yet' : 'No active trip yet';
      var _noTripBody = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('widget.trailTips.noTrip.body') || 'Trail tips appear here once you plan an active trip in the Trip Designer.' : 'Trail tips appear here once you plan an active trip in the Trip Designer.';
      if (titleEl) titleEl.textContent = _noTripTitle;
      if (bodyEl) bodyEl.textContent = _noTripBody;
      _setIcon(miniIcoEl, emptySvg);
      if (miniIcoEl && miniIcoEl.style) { miniIcoEl.style.color = emptyTint.fg; miniIcoEl.style.background = emptyTint.bg; miniIcoEl.style.borderRadius = '4px'; }
      if (miniTipEl) miniTipEl.textContent = _noTripTitle;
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

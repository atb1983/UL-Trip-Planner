/**
 * TipsWidget.mjs — dashboard "Today's Tips" widget.
 * =================================================
 * Shows ONE contextual tip at a time (Trail Tips pattern):
 *   - Big emoji + title + body + optional action button (deep-link)
 *   - Dot indicators + counter ("3 / 12")
 *   - Auto-rotate every 8s with pause on hover
 *   - Mini (collapsed) preview shows the current tip
 *
 * The tip pool is much larger than the old 3 static cards and is
 * CONTEXT-AWARE: tips are filtered by the user's app state so they are
 * relevant — Basic users see the Pro upgrade + locked-extensions tips,
 * users with a default theme see the theme tip, missing weather key sees
 * the API-key tip, plus evergreen safety/planning tips.
 *
 * Context is read defensively at mount time through the canonical seams:
 *   globalGetUserTier() / globalIsPluginEnabled() / globalGetPluginCatalog()
 *   localStorage (pref_color_tint, user_location_coords)
 *   window.__apiKeyStatus (server DTO — masked status only)
 *
 * Deep-links route through the canonical globalOpenPreferencesModal(section)
 * seam (same as Insights/Pitch/Forecast widgets), falling back to the right
 * inspector mountPanel.
 *
 * Mount contract:
 *   window.mountTipsWidget(slotEl, props)
 *   window.unmountTipsWidget(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ── Tip pool ─────────────────────────────────────────────────────────
  // `when(ctx)` filters relevance; a tip with no `when` is always shown.
  // `action` receives the resolved tip object (deep-link wiring happens in
  // mount). i18n keys resolve through window.i18nDict (en/es), falling back
  // to the English defaults below.
  var TIPS = [
    {
      emoji: '👑', key: 'upgradePro',
      title: 'Go Pro — unlock the full toolbox',
      body: 'Pro unlocks celestial outlook, near events, the in-app map, notifications and more. Switch anytime in Preferences → Plan.',
      actionLabel: 'Explore Pro',
      actionSection: 'general',
      when: function (ctx) { return ctx.tier !== 'pro'; }
    },
    {
      emoji: '🧩', key: 'extensions',
      title: 'Extensions are one tap away',
      body: 'Add celestial outlook, discovery, hydration tracking and more from the Extensions tab — most are ready to enable right now.',
      actionLabel: 'Browse extensions',
      actionSection: 'plugins',
      when: function (ctx) {
        // Show when the user has at least one catalog extension they could
        // enable that isn't already on (Basic can still browse).
        return ctx.inactiveExtensions && ctx.inactiveExtensions.length > 0;
      }
    },
    {
      emoji: '🌤️', key: 'weatherKey',
      title: 'Live weather starts with a key',
      body: 'Add a free OpenWeather key in Preferences → API keys to replace demo weather with live forecasts and trip scores.',
      actionLabel: 'Add API key',
      actionSection: 'apikeys',
      when: function (ctx) { return !ctx.hasWeatherKey; }
    },
    {
      emoji: '📍', key: 'homeLocation',
      title: 'Set your home base',
      body: 'A home location unlocks sunrise/sunset times, local weather and nearby trailheads across the dashboard.',
      actionLabel: 'Set location',
      actionSection: 'location',
      when: function (ctx) { return !ctx.hasHome; }
    },
    {
      emoji: '🌌', key: 'celestial',
      title: 'Watch the sky',
      body: 'The Celestial Outlook extension adds solar/lunar events, meteor showers and sky timelines right on the dashboard.',
      actionLabel: 'Explore',
      actionSection: 'plugins',
      when: function (ctx) { return ctx.isPluginOff('celestial'); }
    },
    {
      emoji: '🎨', key: 'theme',
      title: 'Make it yours',
      body: 'Try a color tint — rose, golden, ember, fog or midnight — from Preferences → Appearance to restyle the whole app.',
      actionLabel: 'Choose a theme',
      actionSection: 'color-tint',
      when: function (ctx) { return ctx.tint === 'default'; }
    },
    {
      emoji: '⌨️', key: 'shortcuts',
      title: 'Speed up with shortcuts',
      body: '⌘N starts a new trip, ⌘D opens the Trip Designer and ⌘K jumps anywhere. Look for the shortcuts row in the footer.',
      when: function () { return true; }
    },
    {
      emoji: '🌍', key: 'trailConditions',
      title: 'Check trail conditions',
      body: 'Verify trail status, snow levels, and recent reports before heading out.',
      when: function () { return true; }
    },
    {
      emoji: '🎒', key: 'tenEssentials',
      title: 'Ten Essentials',
      body: 'Navigation, headlamp, sun protection, insulation, repair kit, fire, first aid, shelter, food, water.',
      when: function () { return true; }
    },
    {
      emoji: '🌿', key: 'leaveNoTrace',
      title: 'Leave No Trace',
      body: 'Pack out all trash, respect wildlife, and camp on durable surfaces.',
      when: function () { return true; }
    },
    {
      emoji: '💧', key: 'hydrate',
      title: 'Hydrate smart',
      body: 'Drink before you feel thirsty — carry at least 1L of water per 5 km of hiking.',
      when: function () { return true; }
    },
    {
      emoji: '🥾', key: 'boots',
      title: 'Break in your boots',
      body: 'Never hike a new route in untested footwear. Aim for 50 km of break-in before a big day.',
      when: function () { return true; }
    }
  ];

  // ── Self-contained widget CSS ───────────────────────────────────────
  var TIPS_CSS = ''
    + '.widget.tips-widget .w-h .w-title{color:var(--palette-purple,#a78bfa)}'
    + '.tp-card{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;cursor:default;transition:background 0.15s ease,border-color 0.15s ease}'
    + '.tp-card:hover{background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.12)}'
    + '.tp-emoji{font-size:22px;line-height:1;flex-shrink:0;margin-top:1px}'
    + '.tp-body{flex:1;min-width:0}'
    + '.tp-title{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.25;margin-bottom:2px}'
    + '.tp-text{font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45}'
    + '.tp-action{margin-top:8px;display:inline-flex;align-items:center;gap:4px;font-size:9.5px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.28);border-radius:6px;padding:3px 8px;cursor:pointer;transition:background 0.15s ease,transform 0.15s ease}'
    + '.tp-action:hover{background:rgba(6,182,212,0.18);transform:translateY(-1px)}'
    + '.tp-action:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tp-dots{display:flex;align-items:center;justify-content:center;gap:4px;margin-top:8px}'
    + '.tp-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,0.15);transition:background 0.2s}'
    + '.tp-dot.is-active{background:var(--accent,#06b6d4)}'
    + '.tips-mini{display:flex;align-items:center;gap:8px;min-width:0}'
    + '.tips-mini-ico{font-size:15px;flex-shrink:0}'
    + '.tips-mini-txt{flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tips-mini-num{margin-left:auto;font-size:9px;font-weight:800;color:var(--accent,#06b6d4);flex-shrink:0}';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('💡', 'Today\'s Tips', null,
      { titleId: 'tips-widget-title',
        metaHtml: '<span class="w-meta" data-bind="tips-meta" style="color:#f59e0b;background:rgba(245,158,11,0.1);">12 tips</span>',
        i18nKey: 'widget.title.todaysTips' });
    return '<style>' + TIPS_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview tips-mini">' +
        '<span class="tips-mini-ico" data-bind="tips-mini-ico" aria-hidden="true">👑</span>' +
        '<span class="tips-mini-txt" data-bind="tips-mini-txt">Go Pro</span>' +
        '<span class="tips-mini-num" data-bind="tips-mini-num">1/12</span>' +
      '</div>' +
      '<div class="tp-card" data-bind="tp-card">' +
        '<span class="tp-emoji" data-bind="tp-emoji" aria-hidden="true">👑</span>' +
        '<div class="tp-body">' +
          '<div class="tp-title" data-bind="tp-title">Go Pro</div>' +
          '<div class="tp-text" data-bind="tp-text">Body</div>' +
          '<button type="button" class="tp-action" data-bind="tp-action" hidden></button>' +
        '</div>' +
      '</div>' +
      '<div class="tp-dots" data-bind="tp-dots"></div>',
      'tips-widget',
      { labelledBy: 'tips-widget-title' }
    );
  })();

  // ── Context resolution (defensive, canonical seams) ────────────────
  function _resolveContext() {
    var ctx = {
      tier: 'basic',
      tint: 'default',
      hasHome: false,
      hasWeatherKey: false,
      inactiveExtensions: [],
      isPluginOff: function (id) { return !_isPluginEnabled(id); }
    };
    try {
      if (typeof window.globalGetUserTier === 'function') {
        var t = window.globalGetUserTier();
        if (t === 'pro' || t === 'basic') ctx.tier = t;
      }
    } catch (_) {}
    try {
      var tint = window.localStorage && window.localStorage.getItem('pref_color_tint');
      if (tint) ctx.tint = tint;
    } catch (_) {}
    try {
      var coords = window.localStorage && window.localStorage.getItem('user_location_coords');
      ctx.hasHome = !!coords && coords !== 'null';
    } catch (_) {}
    try {
      // Server status-only DTO: { [providerId]: { configured: boolean, masked: string } }.
      var ks = (typeof window.__apiKeyStatus === 'object' && window.__apiKeyStatus) ? window.__apiKeyStatus : null;
      if (ks) {
        ctx.hasWeatherKey = !!(ks.openweather && ks.openweather.configured);
      }
    } catch (_) {}
    // Inactive, browsable extensions (dev-only + settings/system excluded).
    try {
      var catalog = (typeof window.globalGetPluginCatalog === 'function') ? window.globalGetPluginCatalog() : [];
      for (var i = 0; i < catalog.length; i++) {
        var p = catalog[i] || {};
        if (!p.id || p.isDeveloper) continue;
        if (_isPluginEnabled(p.id)) continue;
        ctx.inactiveExtensions.push(p);
      }
    } catch (_) {}
    return ctx;
  }

  function _isPluginEnabled(id) {
    try {
      if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled(id);
    } catch (_) {}
    try {
      var ls = window.localStorage;
      return !(ls && ls.getItem('plugin_' + id) === 'false');
    } catch (_) {}
    return true;
  }

  function _applyI18n(rootHtml, locale) {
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

  function _detectLocale() {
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

  // Resolve a tip's localized title/body/action through the widget dict keys
  // (dashboard.widget.tips.<key>.title / .body / .action), falling back to
  // the pool's English defaults.
  function _tipText(tip, locale, dict) {
    var out = { title: tip.title, body: tip.body, action: tip.actionLabel };
    try {
      var d = dict || (window.i18nDict || {});
      var tEntry = d['dashboard.widget.tips.' + tip.key + '.title'];
      var bEntry = d['dashboard.widget.tips.' + tip.key + '.body'];
      var aEntry = d['dashboard.widget.tips.' + tip.key + '.action'];
      if (tEntry && (tEntry[locale] || tEntry.en)) out.title = tEntry[locale] || tEntry.en;
      if (bEntry && (bEntry[locale] || bEntry.en)) out.body = bEntry[locale] || bEntry.en;
      if (aEntry && (aEntry[locale] || aEntry.en)) out.action = aEntry[locale] || aEntry.en;
    } catch (_) {}
    return out;
  }

  // Meta counter "N tips" — localized through the dict ({n} placeholder),
  // falling back to English.
  function _metaCount(locale, dict, n) {
    try {
      var d = dict || (window.i18nDict || {});
      var entry = d['dashboard.widget.tips.count'];
      if (entry && (entry[locale] || entry.en)) {
        return String(entry[locale] || entry.en).replace('{n}', String(n));
      }
    } catch (_) {}
    return n + ' tips';
  }

  function _shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function _openPreferences(section) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal(section);
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: section });
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('preferences');
      }
    } catch (_) {}
  }

  function mountTipsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    // Defensive: a re-mount on a slot that was never unmounted (dashboard
    // arrange/detach flows) must not leak the previous rotation interval.
    if (slotEl.__tipsInterval) {
      clearInterval(slotEl.__tipsInterval);
      slotEl.__tipsInterval = null;
    }
    var locale = props.locale || _detectLocale();
    slotEl.innerHTML = _applyI18n(TEMPLATE, locale);

    var dict = (typeof window !== 'undefined' && window.i18nDict) ? window.i18nDict : null;
    var ctx = _resolveContext();
    var tips = TIPS.filter(function (tip) {
      try { return !tip.when || tip.when(ctx); } catch (_) { return true; }
    });
    if (!tips.length) tips = TIPS.slice();
    tips = _shuffle(tips);

    var currentIdx = 0;
    var intervalId = null;
    var paused = false;

    var emojiEl = slotEl.querySelector('[data-bind="tp-emoji"]');
    var titleEl = slotEl.querySelector('[data-bind="tp-title"]');
    var textEl = slotEl.querySelector('[data-bind="tp-text"]');
    var dotsEl = slotEl.querySelector('[data-bind="tp-dots"]');
    var metaEl = slotEl.querySelector('[data-bind="tips-meta"]');
    var cardEl = slotEl.querySelector('[data-bind="tp-card"]');
    var actionEl = slotEl.querySelector('[data-bind="tp-action"]');
    var miniIcoEl = slotEl.querySelector('[data-bind="tips-mini-ico"]');
    var miniTxtEl = slotEl.querySelector('[data-bind="tips-mini-txt"]');
    var miniNumEl = slotEl.querySelector('[data-bind="tips-mini-num"]');

    function showTip(idx) {
      idx = ((idx % tips.length) + tips.length) % tips.length;
      currentIdx = idx;
      var tip = tips[idx];
      var txt = _tipText(tip, locale, dict);
      if (emojiEl) emojiEl.textContent = tip.emoji;
      if (titleEl) titleEl.textContent = txt.title;
      if (textEl) textEl.textContent = txt.body;
      if (metaEl) metaEl.textContent = _metaCount(locale, dict, tips.length);
      if (miniIcoEl) miniIcoEl.textContent = tip.emoji;
      if (miniTxtEl) miniTxtEl.textContent = txt.title;
      if (miniNumEl) miniNumEl.textContent = (idx + 1) + '/' + tips.length;
      if (actionEl) {
        if (tip.actionSection) {
          actionEl.hidden = false;
          actionEl.textContent = txt.action || 'Open';
        } else {
          actionEl.hidden = true;
        }
      }
      if (dotsEl) {
        var dotsHtml = '';
        for (var d = 0; d < tips.length; d++) {
          dotsHtml += '<span class="tp-dot' + (d === idx ? ' is-active' : '') + '" aria-hidden="true"></span>';
        }
        dotsEl.innerHTML = dotsHtml;
      }
    }

    function nextTip() {
      if (!paused) showTip(currentIdx + 1);
    }

    // Action deep-link (delegated once — no inline handlers).
    if (actionEl) {
      actionEl.addEventListener('click', function () {
        var tip = tips[currentIdx];
        if (tip && tip.actionSection) _openPreferences(tip.actionSection);
      });
    }

    showTip(0);
    intervalId = setInterval(nextTip, 8000);

    if (cardEl) {
      cardEl.addEventListener('mouseenter', function () { paused = true; });
      cardEl.addEventListener('mouseleave', function () { paused = false; });
    }

    slotEl.__tipsInterval = intervalId;
  }

  function unmountTipsWidget(slotEl) {
    if (!slotEl) return;
    if (slotEl.__tipsInterval) {
      clearInterval(slotEl.__tipsInterval);
      slotEl.__tipsInterval = null;
    }
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTipsWidget = mountTipsWidget;
    window.unmountTipsWidget = unmountTipsWidget;
    // Test seams: pure, dependency-light so unit tests can exercise the
    // contextual pool without mounting into a real DOM.
    window._tipsResolveText = _tipText;
    window._tipsResolveCount = _metaCount;
    window._tipsResolveContext = _resolveContext;
    window._tipsFilterPool = function (ctx) {
      var tips = TIPS.filter(function (tip) {
        try { return !tip.when || tip.when(ctx); } catch (_) { return true; }
      });
      return tips.length ? tips : TIPS.slice();
    };
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Tips', {
        mount: mountTipsWidget,
        unmount: unmountTipsWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTipsWidget, unmountTipsWidget };

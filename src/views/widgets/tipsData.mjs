/**
 * tipsData.mjs — editable source of truth for the "Today's Tips" widget
 * and its extended (full-screen) inspector panel.
 * =====================================================================
 * Each tip: { emoji, key, title, body, actionLabel?, actionSection?, when? }
 *
 *   - `emoji` / `title` / `body` render in the card (widget + full panel).
 *   - `actionLabel` + `actionSection` drive the optional deep-link button
 *     (routed through the canonical globalOpenPreferencesModal seam).
 *   - `when(ctx)` is an OPTIONAL predicate. Return true to show the tip for
 *     the given app context; omit it to always show the tip. This keeps
 *     irrelevant tips out of the rotation (e.g. the Pro upsell only shows
 *     for Basic users).
 *
 * `ctx` (see resolveTipsContext) is:
 *   { tier, tint, hasHome, hasWeatherKey, inactiveExtensions, isPluginOff }
 *
 * Edit this file to add / remove / re-order tips — both the dashboard
 * widget and the full inspector panel stay in sync automatically. (We use
 * a `.mjs` module rather than `.json` so each tip can carry a `when`
 * predicate; the build mirrors ESM modules to /js/widgets as-is.)
 */

export const TIPS = [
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
  },
  {
    emoji: '🧭', key: 'paperMap',
    title: 'Carry a backup map',
    body: 'A paper map and compass never run out of battery. Mark your route and key waypoints before you leave.',
    when: function () { return true; }
  },
  {
    emoji: '📡', key: 'sharePlan',
    title: 'Share your plan',
    body: 'Tell someone your route and return time before heading out — it is the fastest way to get help if plans change.',
    when: function () { return true; }
  },
  {
    emoji: '🧦', key: 'sockLayers',
    title: 'Beat blisters before they start',
    body: 'Liner socks under wool socks, trimmed toenails, and tape the first hot spot the moment you feel it.',
    when: function () { return true; }
  },
  {
    emoji: '🌞', key: 'sunSafety',
    title: 'Protect your skin at altitude',
    body: 'UV increases roughly 10% per 1000 m. Wear a hat, sunglasses and SPF 50, and reapply often.',
    when: function () { return true; }
  },
  {
    emoji: '🐻', key: 'bearAware',
    title: 'Be bear aware',
    body: 'Make noise on blind corners, keep food sealed and stored away from camp, and know how to use your spray.',
    when: function () { return true; }
  },
  {
    emoji: '🥶', key: 'layerUp',
    title: 'Layer, do not overheat',
    body: 'Wear a breathable base layer and add insulation when you stop — sweating early leads to chills later.',
    when: function () { return true; }
  },
  {
    emoji: '⚡', key: 'powerBank',
    title: 'Pack power',
    body: 'A 10,000 mAh power bank keeps your phone, headlamp and GPS alive on a multi-day trip.',
    when: function () { return true; }
  },
  {
    emoji: '🌧️', key: 'rainShell',
    title: 'Rain gear is non-negotiable',
    body: 'A light shell weighs little and saves the trip when the weather turns. Check the seams before you go.',
    when: function () { return true; }
  },
  {
    emoji: '🗺️', key: 'offlineMaps',
    title: 'Download offline maps',
    body: 'Cell signal dies fast in the backcountry. Download the area map before you leave.',
    when: function () { return true; }
  },
  {
    emoji: '⏰', key: 'startEarly',
    title: 'Start early, finish early',
    body: 'Leave at first light to beat afternoon storms, heat and crowded trailheads.',
    when: function () { return true; }
  },
  {
    emoji: '🥾', key: 'checkGear',
    title: 'Inspect your gear the night before',
    body: 'Check straps, buckles and batteries before the trailhead — fixes are easier at home.',
    when: function () { return true; }
  },
  {
    emoji: '🍫', key: 'trailSnacks',
    title: 'Fuel on the move',
    body: 'Pack salty and sweet snacks and eat before you are hungry — trail energy is a marathon, not a sprint.',
    when: function () { return true; }
  }
];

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

/**
 * Build the contextual filter data the tip pool's `when(ctx)` predicates
 * consume. Reads defensively through canonical seams so it is safe in
 * sandboxed/mock environments.
 */
export function resolveTipsContext() {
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
    var tint = window.localStorage &&
      (typeof window.globalGetThemePrefValue === 'function'
        ? window.globalGetThemePrefValue('pref_color_tint')
        : window.localStorage.getItem('pref_color_tint'));
    if (tint) ctx.tint = tint;
  } catch (_) {}
  try {
    var coords = window.localStorage && window.localStorage.getItem('user_location_coords');
    ctx.hasHome = !!coords && coords !== 'null';
  } catch (_) {}
  try {
    var ks = (typeof window.__apiKeyStatus === 'object' && window.__apiKeyStatus) ? window.__apiKeyStatus : null;
    if (ks) {
      ctx.hasWeatherKey = !!(ks.openweather && ks.openweather.configured);
    }
  } catch (_) {}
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

/**
 * Filter the pool to the tips relevant for the given context. Falls back to
 * the full pool when every tip is filtered out (so the widget is never empty).
 */
export function getRelevantTips(ctx) {
  var tips = TIPS.filter(function (tip) {
    try { return !tip.when || tip.when(ctx); } catch (_) { return true; }
  });
  return tips.length ? tips : TIPS.slice();
}

/**
 * Resolve a tip's localized title/body/action through the widget dict keys
 * (dashboard.widget.tips.<key>.title / .body / .action), falling back to the
 * pool's English defaults.
 */
export function tipText(tip, locale, dict) {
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

/**
 * Detect the active UI locale (td_locale → navigator.language → en).
 */
export function detectLocale() {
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

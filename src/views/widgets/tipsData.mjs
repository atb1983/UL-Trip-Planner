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
    title: 'Go Advanced — turn on more tools',
    body: 'Advanced unlocks celestial outlook, near events, the in-app map, notifications and more. Switch anytime in Preferences → Plan.',
    actionLabel: 'Explore Advanced',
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
  },
  // EVERY entry needs a `key`. It is the tip's identity in three places: the
  // i18n lookup (`dashboard.widget.tips.<key>.title`), the viewed-marker the
  // dialer's nudge reads (`td_tips_viewed`), and the widget pool the full panel
  // and the dashboard card are asserted to agree on. A keyless tip could never
  // be translated and was silently skipped by the write half — the pool and the
  // marker then disagreed about how many tips exist.
  { emoji: '📏', key: 'structureLongDay', title: 'Structure the Long Day', body: 'For 20+ km days, split the route into segments with planned regroup points, and know your bail-out trails before the halfway mark.',
    when: function (c) { return typeof c.distance === 'number' && c.distance >= 20; } },
  { emoji: '⚖️', key: 'questionHeavyPack', title: 'Question the Heavy Pack', body: 'A heavy pack drains energy fast. Re-weigh the maybe-items and drop anything you did not use on the last trip.',
    when: function (c) { return typeof c.packWeight === 'number' && c.packWeight >= 14; } },
  { emoji: '🎒', key: 'overnightOverpack', title: 'Overnight Overpack', body: 'Past 12 kg for a single night, most of the weight is the "just in case" pile. Weigh every optional item and leave what this trip will not use.',
    when: function (c) { return c.isOvernight === true && typeof c.packWeight === 'number' && c.packWeight >= 12; } },
  { emoji: '🛌', key: 'packSleepSystem', title: 'Pack Your Sleep System', body: 'An overnighter with a real forecast needs a pad and quilt rated for the expected low — a cold night ends trips early.',
    when: function (c) { return typeof c.tempC === 'number' && c.isOvernight === true; } },
  { emoji: '🌅', key: 'sunriseStart', title: 'Sunrise Start', body: 'Your trip has a start date. Plan to be walking at first light and check the sunrise time the night before.',
    when: function (c) { return !!c.startDate; } },
  { emoji: '🐕', key: 'dogOnTrail', title: 'Dog on Trail', body: 'Carry extra water and a collapsible bowl, check paw pads at every rest, and leash up near livestock and blind corners.',
    when: function (c) { return c.dogComing === true; } },
  { emoji: '🧍', key: 'hikingSolo', title: 'Hiking Solo', body: 'Share your plan with a contact, check in at trailheads, and consider a satellite messenger beyond cell coverage.',
    when: function (c) { return c.crew === 'solo'; } },
  { emoji: '🏃', key: 'highIntensityPacing', title: 'High-Intensity Pacing', body: 'At high intensity, eat every 45–60 minutes and recover on descents — pushing every uphill burns the day fuel early.',
    when: function (c) { return c.intensity === 'high'; } },
  // ("Beat blisters before they start" used to appear here a second time,
  // keyless and `when: () => true`, duplicating the `sockLayers` entry above —
  // so opening Tips rendered the same tip twice, once of which was untracked.
  // The keyed `sockLayers` entry above is the one that stays.)
  // ── Live-condition tips (from the hydrated weather result) ─────────
  // The `when(ctx)` predicate reads the same fields that
  // `resolveTripContext()` in `TrailTipsWidget.mjs` sets, so both
  // surfaces stay in sync.
  { emoji: '🥵', key: 'hotDayProtocol', title: 'Hot Day Protocol', body: 'On 28 °C+ days carry an extra litre of water, wet a bandana at every stream, and rest in shade during the hottest hours.',
    when: function (c) { return typeof c.tempC === 'number' && c.tempC > 28; } },
  { emoji: '🧊', key: 'coldSnapReady', title: 'Cold Snap Ready', body: 'Below 5 °C, insulate your water bottle, pack a warm hat and gloves, and eat before bed — staying warm overnight starts with fuel.',
    when: function (c) { return typeof c.tempC === 'number' && c.tempC < 5; } },
  { emoji: '💨', key: 'strongWindAdvisory', title: 'Strong Wind Advisory', body: 'Wind speeds above 25 km/h expected. Secure loose gear, face tent door away from wind, and consider postponing exposed ridge traverses.',
    when: function (c) { return typeof c.windSpeed === 'number' && c.windSpeed > 25; } },
  { emoji: '☔', key: 'rainPrep', title: 'Rain Prep', body: 'Pack a pack cover and keep critical items in dry bags. If sustained rain is forecast, add a rain jacket and avoid camp set-up in low-lying areas.',
    when: function (c) { return c.hasRain === true; } },
  { emoji: '🧴', key: 'extraSpf', title: 'Extra SPF', body: 'UV index above 7 requires SPF 50+ sunscreen every 2 hours, lip balm with SPF, and UV-protective clothing — especially at high elevation.',
    when: function (c) { return typeof c.uvIndex === 'number' && c.uvIndex > 7; } }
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
    isPluginOff: function (id) { return !_isPluginEnabled(id); },
    // Trip context fields (added so when() predicates for weather/activity tips work)
    hasTrip: false,
    activity: null,
    isOvernight: false,
    durationDays: 0,
    intensity: null,
    crew: null,
    phase: 'pre-deploy',
    distance: 0,
    packWeight: 0,
    startDate: null,
    season: null,
    tempC: null,
    windSpeed: null,
    hasRain: false,
    precipIntensity: null,
    uvIndex: null,
    dogComing: false,
    sleepMode: null
  };
  // ... existing plugin/config resolution ...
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

  // Trip context — reads defensively from the same seams as TrailTipsWidget
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      ctx.phase = window.atDeriveTripState();
      ctx.hasTrip = ctx.phase !== 'pre-deploy' && ctx.phase !== 'planning';
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function' && window.localStorage) {
      var raw = window.localStorage.getItem(window.tdDraftKey());
      if (raw) {
        var d = JSON.parse(raw) || {};
        ctx.hasTrip = true;
        ctx.activity = (d.activity || '').toString().toLowerCase();
        ctx.durationDays = Number(d.durationDays) || 0;
        ctx.isOvernight = ctx.durationDays >= 1;
        ctx.intensity = d.intensity || null;
        ctx.crew = d.crew || null;
        ctx.distance = Number(d.distance) || 0;
        ctx.packWeight = Number(d.packWeight) || 0;
        ctx.startDate = d.startDate || null;
        ctx.dogComing = (d.dogComing === true || d.dogComing === 'true');
        if (d.sleepMode !== undefined && d.sleepMode !== null) ctx.sleepMode = Number(d.sleepMode);
        if (ctx.startDate) {
          var m = new Date(ctx.startDate).getMonth();
          if (!isNaN(m)) {
            ctx.season = (m >= 2 && m <= 4) ? 'spring'
              : (m >= 5 && m <= 7) ? 'summer'
                : (m >= 8 && m <= 10) ? 'fall' : 'winter';
          }
        }
      }
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && typeof window.lastApiResult === 'object') {
      var wx = window.lastApiResult.weather;
      if (wx && wx.current) {
        if (typeof wx.current.temp === 'number') ctx.tempC = wx.current.temp;
        if (typeof wx.current.wind_speed === 'number') ctx.windSpeed = wx.current.wind_speed;
        ctx.hasRain = (wx.current.weather && wx.current.weather[0] && wx.current.weather[0].main === 'Rain') || (wx.current.rain ? true : false);
        if (wx.current.rain && typeof wx.current.rain['1h'] === 'number') {
          ctx.precipIntensity = wx.current.rain['1h'];
        }
        if (typeof wx.current.uvi === 'number') ctx.uvIndex = wx.current.uvi;
      }
      var mp = window.lastApiResult.missionParams;
      if (mp && typeof mp === 'object') {
        if (mp.dogComing !== undefined) ctx.dogComing = (mp.dogComing === true || mp.dogComing === 'true');
        if (mp.sleepMode !== undefined && mp.sleepMode !== null) ctx.sleepMode = Number(mp.sleepMode);
      }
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

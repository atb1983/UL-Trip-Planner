/**
 * ChromeMounts.mjs — P1.2 PR-N — Topbar + Footer mount functions.
 * ================================================================
 *
 * Registers the topbar + footer chrome with the shell registry. Each
 * mount function:
 *   1. Sets the slot's innerHTML to its chrome markup (string template
 *      so the DOM is greppable + testable).
 *   2. Populates mode-dependent content via globalShellMode.label().
 *   3. Subscribes to mode changes so the chrome re-renders when the
 *      mode flips via `globalShellMode.set()`.
 *
 * The DOM construction is intentionally inline (string templates) so
 * the chrome is testable + greppable. Future chrome (rail, inspector
 * panel header) follows the same pattern. The DOM strings are scoped
 * to `#shell-topbar` / `#shell-footer` via the styles in Topbar.html +
 * Footer.html.
 *
 * NO `import` statements — references to globalShellRegistry +
 * globalShellMode go via `window.*` because the GAS include pipeline
 * inlines this module into a single `<script type="module">` block in
 * src/views/index-shell.html. Module imports survive the include as
 * literal `import` statements that the browser tries to resolve
 * relative to public/index.html, returning text/html from the Express
 * SPA fallback (P1.1 dev-mode fix).
 *
 * Tests: src/shell/shell.tests.js (groups 14–16)
 */

/**
 * A.1 helper — resolve the user's home coords + name from the canonical
 * Phase 104 PR-N localStorage pair (`user_location_coords`, `user_location_name`).
 * Falls back to the legacy `td_home_location` shape `{lat, lon, city, name}`
 * so users with cached legacy data see real values until they next hit
 * the Set-Location CTA. Returns `{ lat, lon, name }` (any field may be null/empty).
 * Pure / defensive — try/catch on every read.
 */
function _resolveHomeCoords() {
  var out = { lat: null, lon: null, name: '' };
  try {
    var loc = window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function'
      ? window.globalLocationStore.getHomeLocationFlat()
      : null;
    if (loc) {
      out.lat = loc.lat;
      out.lon = loc.lon;
      out.name = loc.name || '';
    }
  } catch (_) {}
  return out;
}

/** True when a stored location "name" is actually a raw coordinate pair
 *  ("38.9840, -3.9306", optionally with the reverse-geocoder failure
 *  marker) rather than a real place name. Mirrors the SetLocationPicker's
 *  _isCoordLikeName so the topbar badge and the picker agree on what
 *  counts as "no real name". */
function _isCoordLikeName(name) {
  var s = String(name || '').trim().replace(/^\(no-server-geocoder\)\s*/i, '').trim();
  if (!s) return false;
  return /^-?\d{1,3}(?:\.\d+)?\s*[°\s]?\s*[,;]\s*-?\d{1,3}(?:\.\d+)?\s*[°\s]?$/.test(s);
}

var _TOPBAR_DEFAULT_LOC_HINT_DISMISSED_KEY = 'td_topbar_default_location_hint_dismissed';

function _isDefaultTopbarHome(loc) {
  if (!loc || typeof loc.lat !== 'number' || typeof loc.lon !== 'number') return false;
  var nearDefault = Math.abs(loc.lat - 51.5074) < 0.02 && Math.abs(loc.lon - (-0.1278)) < 0.02;
  if (!nearDefault) return false;
  var name = String(loc.name || '').toLowerCase();
  return !name || name.indexOf('london') !== -1;
}

function _isTopbarDefaultLocationHintDismissed() {
  try { return window.localStorage.getItem(_TOPBAR_DEFAULT_LOC_HINT_DISMISSED_KEY) === '1'; } catch (_) { return false; }
}

function _dismissTopbarDefaultLocationHint(container) {
  try { window.localStorage.setItem(_TOPBAR_DEFAULT_LOC_HINT_DISMISSED_KEY, '1'); } catch (_) {}
  try {
    var hint = container && typeof container.querySelector === 'function'
      ? container.querySelector('#topbar-location-hint')
      : document.getElementById('topbar-location-hint');
    // `hidden` is the authoritative switch: the stylesheet sets
    // `display: inline-flex !important`, which outranks a plain inline
    // `display:none` (the nudge stayed on screen after being tapped). The
    // inline style is kept as a no-CSS fallback only.
    if (hint) { hint.hidden = true; hint.style.display = 'none'; }
  } catch (_) {}
}

function _updateTopbarLocationHint(container, homedLoc) {
  if (!container || typeof container.querySelector !== 'function') return;
  var hint = container.querySelector('#topbar-location-hint');
  if (!hint) return;
  var loc = homedLoc || _resolveHomeCoords();
  var show = _isDefaultTopbarHome(loc) && !_isTopbarDefaultLocationHintDismissed();
  // See _dismissTopbarDefaultLocationHint: the attribute decides, the inline
  // style is only a fallback, because the base rule is !important.
  hint.hidden = !show;
  hint.style.display = show ? '' : 'none';
}

/** Shell-locale string lookup. Delegates to the ONE shared resolver
 *  (js/i18n-bridge.mjs, imported by the host module block): the globalT
 *  bridge (where the shell.* keys live) → the runtime dict → the English
 *  literal, all against the app's persisted locale (localStorage.td_locale).
 *
 * The previous body resolved the dict's locale from `__tripDesignerLocale` /
 * `globalUserPreferencesStore` — neither is set outside the Trip Designer, so
 * every shell string fell back to its English literal until the user opened
 * the designer at least once. */
function _topbarT(key, enVal) {
  return resolveText(key, enVal);
}

// The word a home base with no resolved place name is CALLED. Owned here so
// the badge and the no-location banner say the same thing; the store holds no
// copy, which is why the shared seam takes a fallback instead of returning one.
function _locHomeText() {
  return _topbarT('location.home.label', 'Home');
}

/**
 * D.1 PR-N — Compute sunrise/sunset from lat/lon using the NOAA
 * solar declination algorithm. Self-contained, no API needed.
 * Returns { sunrise: 'HH:MM AM', sunset: 'HH:MM PM' } or nulls
 * for polar edge cases.
 */
function _computeSunTimes(lat, lon, optDate) {
  try {
    var d = (optDate instanceof Date && !isNaN(optDate)) ? optDate : new Date();
    // ONE calculator: TripTimeAdvisor.sunTimesFor holds the place-aware math
    // this pill used to inline (declination + hour angle, then the longitude and
    // zone-offset corrections that turn it into a clock reading). The copy below
    // stays as the fallback for a shell where the advisor has not loaded yet —
    // the same fallback pair the designer's tdComputeSunTimes keeps.
    var shared = (typeof window !== 'undefined' && window.TripTimeAdvisor
      && typeof window.TripTimeAdvisor.sunTimesFor === 'function')
      ? window.TripTimeAdvisor.sunTimesFor(lat, lon, d)
      : null;
    if (shared) {
      if (shared.sunrise == null || shared.sunset == null) {
        return { sunrise: null, sunset: null, polarDay: !!shared.polarDay, polarNight: !!shared.polarNight };
      }
      var fmtMins = function (mins) {
        var hrs = Math.floor(mins / 60) % 24;
        var m = mins % 60;
        var ampm = hrs >= 12 ? 'PM' : 'AM';
        var h12 = hrs % 12 || 12;
        return h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
      };
      return { sunrise: fmtMins(shared.sunrise), sunset: fmtMins(shared.sunset) };
    }
    var rad = Math.PI / 180;
    var dayOfYear = (typeof window !== 'undefined' && window.TripTimeAdvisor &&
        typeof window.TripTimeAdvisor.dayOfYear === 'function')
      ? window.TripTimeAdvisor.dayOfYear(d)
      : Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
    // Solar declination
    var decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
    var latRad = lat * rad;
    var declRad = decl * rad;
    var cosHA = -Math.tan(latRad) * Math.tan(declRad);
    if (cosHA < -1) return { sunrise: null, sunset: null, polarDay: true };
    if (cosHA > 1)  return { sunrise: null, sunset: null, polarNight: true };
    var ha = Math.acos(cosHA) / rad; // degrees
    var haHours = ha / 15;
    var tzOffset = -d.getTimezoneOffset() / 60;
    var sunriseH = 12 - haHours + (tzOffset - lon / 15);
    var sunsetH  = 12 + haHours + (tzOffset - lon / 15);
    function fmt(h) {
      if (h < 0) h += 24;
      if (h >= 24) h -= 24;
      var hrs = Math.floor(h);
      var mins = Math.floor((h - hrs) * 60);
      var ampm = hrs >= 12 ? 'PM' : 'AM';
      var h12 = hrs % 12 || 12;
      return h12 + ':' + (mins < 10 ? '0' : '') + mins + ' ' + ampm;
    }
    return { sunrise: fmt(sunriseH), sunset: fmt(sunsetH) };
  } catch (_) { return { sunrise: null, sunset: null }; }
}

/**
 * P4 PR-N — Shared weather plugin check.
 * Single source of truth so the localStorage read + fallback logic
 * lives in one place instead of being duplicated at every call site.
 * Returns true when the weather plugin is enabled (default).
 */
function _isWeatherPluginEnabled() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      try { return !!window.globalIsPluginEnabled('weather'); } catch (_) { /* use storage fallback */ }
    }
    return localStorage.getItem('plugin_weather') !== 'false';
  } catch (_) { return true; }
}

/**
 * Whether the topbar weather pill may paint at all.
 *
 * BACK ON (user request 2026-11: "put the topbar weather pill back, but only
 * show the current temp — we don't need the rest"). The pill is
 * TEMPERATURE-ONLY now: sunrise/sunset, the sync label and the placeholder
 * dot are gone. It used to be opt-in keyed on an explicit stored
 * `plugin_weather === 'true'`, which is the same key enabling the Weather
 * plugin writes — so the gate is gone rather than guessed at. The renderer
 * still hides the pill when there is no reading to show (no home base, no
 * weather key, or the fetch has not landed), which is why the template ships
 * `hidden` and the fetch unhides it.
 */
function _isTopbarWeatherOptedIn() {
  return true;
}

/**
 * Resolve whether a progressive-setup task's owning plugin is available.
 * All setup tasks declare their pluginId and pass through this one gate so
 * disabled extensions never produce reminders, regardless of whether the
 * task is a missing-key prompt, location prompt, or future setup flow.
 * Dependency-aware globalIsPluginEnabled is preferred; localStorage is the
 * same fail-open fallback used by the shell's existing plugin checks.
 */
function _isSetupPluginEnabled(pluginId) {
  if (!pluginId) return true;
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      try { return !!window.globalIsPluginEnabled(pluginId); } catch (_) { /* use storage fallback */ }
    }
    return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
  } catch (_) { return true; }
}

/**
 * Whether the user already owns gear closet items. Mirrors the read cascade
 * used by GearClosetPanel/GearClosetWidget (cachedGearItems → td_gear_closet
 * → legacy trip_dialed_master_gear_cache → GearRepository.getAll()) so the
 * setup card never offers the "Set up your Gear Closet" task to someone who
 * already has gear. Returns false (treated as "no gear") when nothing is
 * readable — a setup prompt is the safe default for a genuinely empty closet.
 */
function _hasGearClosetItems() {
  try {
    if (typeof window === 'undefined') return false;
    if (Array.isArray(window.cachedGearItems) && window.cachedGearItems.length > 0) return true;
    var raw = window.localStorage
      && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return true;
    }
    var repo = window.GearRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all) && all.length > 0) return true;
    }
  } catch (_) { /* best-effort — unreadable state treated as no gear */ }
  return false;
}

/**
 * The topbar notification badge belongs to the Notifications plugin. Keep
 * the state check at the shell boundary so every caller (mount, preference
 * toggle, and cross-tab update) applies the same visual + accessibility
 * behavior. A missing preference means enabled, matching plugin defaults.
 */
function _isNotificationsPluginEnabled() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled('notifications');
    }
    return localStorage.getItem('plugin_notifications') !== 'false';
  } catch (_) { return true; }
}

/**
 * The footer network badge belongs to the Network Control plugin. Use the
 * catalog's effective gate when available so tier and dependencies are
 * respected; the stored flag remains the compatibility fallback for early
 * boot and test contexts. Missing state defaults to enabled, matching the
 * catalog's normal plugin behavior.
 */
function _isNetworkPluginEnabled() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      try { return !!window.globalIsPluginEnabled('network'); } catch (_) { /* use storage fallback */ }
    }
    return localStorage.getItem('plugin_network') !== 'false';
  } catch (_) { return true; }
}

function _setTopbarNotificationVisibility(notificationBadge, enabled) {
  if (!notificationBadge) return;
  if (!enabled) {
    if (notificationBadge.classList && typeof notificationBadge.classList.add === 'function') {
      notificationBadge.classList.add('notifications-plugin-disabled');
    }
    notificationBadge.hidden = true;
    notificationBadge.style.display = 'none';
    notificationBadge.setAttribute('aria-hidden', 'true');
    notificationBadge.setAttribute('tabindex', '-1');
    return;
  }
  if (notificationBadge.classList && typeof notificationBadge.classList.remove === 'function') {
    notificationBadge.classList.remove('notifications-plugin-disabled');
  }
  notificationBadge.hidden = false;
  notificationBadge.style.display = '';
  notificationBadge.removeAttribute('aria-hidden');
  notificationBadge.removeAttribute('tabindex');
}

function _setTopbarLocationVisibility(locationBadge, enabled) {
  if (!locationBadge) return;
  if (!enabled) {
    locationBadge.classList.add('geolocation-plugin-disabled');
    locationBadge.hidden = true;
    locationBadge.setAttribute('aria-hidden', 'true');
    locationBadge.setAttribute('tabindex', '-1');
    return;
  }
  locationBadge.classList.remove('geolocation-plugin-disabled');
  locationBadge.hidden = false;
  locationBadge.removeAttribute('aria-hidden');
  locationBadge.removeAttribute('tabindex');
}

function _setFooterNetworkVisibility(networkRoot, enabled) {
  if (!networkRoot) return;
  var dot = typeof networkRoot.querySelector === 'function'
    ? networkRoot.querySelector('#footer-status-dot')
    : null;
  if (!enabled) {
    // The brand label lives INSIDE this button now, so the root must stay
    // rendered: hiding it would hide "TRIP DIALED". Only the LED + state word
    // go away (CSS keys them to `.network-plugin-disabled`), and the control
    // stops being operable — a status the plugin does not track must not open
    // the network popover.
    networkRoot.classList.add('network-plugin-disabled');
    networkRoot.hidden = false;
    networkRoot.style.display = '';
    networkRoot.removeAttribute('aria-hidden');
    if (dot) {
      dot.hidden = false;
      dot.disabled = true;
      dot.setAttribute('aria-disabled', 'true');
      dot.setAttribute('tabindex', '-1');
      dot.setAttribute('aria-expanded', 'false');
    }
    return;
  }
  networkRoot.classList.remove('network-plugin-disabled');
  networkRoot.hidden = false;
  networkRoot.style.display = '';
  networkRoot.removeAttribute('aria-hidden');
  if (dot) {
    dot.hidden = false;
    dot.disabled = false;
    dot.removeAttribute('aria-disabled');
    dot.removeAttribute('aria-hidden');
    dot.removeAttribute('tabindex');
  }
}

/**
 * Shared weather API-key check (mirrors the setup-card/scenario-banner
 * `_hasWeatherKey` reads). Returns true when an OpenWeather key is
 * configured per the server's status-only DTO (`window.__apiKeyStatus`)
 * or the legacy localStorage fallback. PR-A3: no raw-key browser global
 * is consulted. Single source of truth so the topbar pill's no-API-key
 * state and the setup-card CTA never disagree.
 */
function _hasWeatherApiKey() {
  try {
    if (typeof window === 'undefined') return false;
    if (window.__apiKeyStatus && window.__apiKeyStatus.openweather && window.__apiKeyStatus.openweather.configured) return true;
    if (window.localStorage && window.localStorage.getItem('pref_apikey_openweather')) return true;
  } catch (_) { /* best-effort */ }
  return false;
}

/**
 * Open the Preferences full panel on the API-keys section and then the
 * API-key configuration sub-panel focused on the OpenWeather provider.
 * Mirrors the setup-card weather CTA so the topbar weather pill's
 * no-key state lands the user directly on the weather key input.
 */
function _openWeatherApiKeyConfig() {
  try {
    if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
    }
  } catch (_) { /* best-effort */ }
  try {
    if (window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('api-keys', {
        title: 'API Keys',
        icon: window.UL_ICONS.key,
        props: { focusKey: 'openweather' }
      });
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Render the #topbar-weather pill's current state. The pill is a single
 * button whose content + click target depend on app state:
 *   - weather plugin disabled            → pill hidden
 *   - no home location set               → "Set home base location" CTA
 *                                          (amber), click opens the
 *                                          set-location panel
 *   - location set but no weather API key → "Add weather key" CTA (amber),
 *                                          click opens Preferences → API keys
 *   - location + key present             → live sunrise/sunset (+ temp/sync
 *                                          once globalRefreshTopbarData lands)
 * Rebuilding the CTA innerHTML wipes the live spans, so the live restore
 * branch re-creates the standard pill chrome before filling sun times.
 */
// Dev-only gate for the topbar mock weather scenario selector (user
// request 2026-08): the select is a developer/testing surface, so it must
// never appear for regular accounts. Uses the canonical dev gate
// (window.globalIsUserDeveloper — same source as the DEV pill, env API
// keys, and the error overlay), falling back to the identity cache.
function _isDevUser() {
  try {
    if (typeof window.globalIsUserDeveloper === 'function' && window.globalIsUserDeveloper()) return true;
  } catch (_) { /* best-effort */ }
  try {
    return !!(window.__userIdentity && window.__userIdentity.isDeveloper);
  } catch (_) { /* best-effort */ }
  return false;
}

// Footer-clock 24h preference, shared with the topbar weather pill so the
// two chrome clocks never disagree. Single source of truth for the key
// (td_clock_24h, only '0' means 12h — an absent key defaults to 24h); the
// footer's toggle writes it via _footerClockSet24h.
var CLOCK_24H_KEY = 'td_clock_24h';
function _clockPrefIs24h() {
  try {
    if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.is24h === 'function') {
      return window.TimeFormat.is24h();
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    return window.localStorage.getItem(CLOCK_24H_KEY) !== '0';
  } catch (_) { return true; }
}

// ── Night mode (user request, extended to Off / Auto / On) ──────────────
// The footer moon button cycles the whole app through three night states
// (html[data-night-mode] token overrides in index-shell.html): off, on,
// and auto — auto flips the theme on at the home base's sunset and off at
// sunrise, so a camping trip doesn't depend on remembering the toggle.
// Low-glare dark theme saves battery on OLED screens. Single source of
// truth for the key (td_night_mode): the value space EXTENDS the original
// on/off pair rather than renaming it — '1' = on (unchanged), 'auto' =
// scheduled (new), '0' / absent = off (unchanged), so existing devices
// keep their meaning. Device-level like the clock preference (not
// per-account), so it restores before first paint via the early boot
// script in index-shell.html (that script mirrors the fixed 21:00–08:00
// clock window below — the only auto rule that works before the location
// store hydrates).
var NIGHT_MODE_KEY = 'td_night_mode';
// Cycle order: off → on → auto → off. First click still turns night mode
// straight ON (the original behaviour), second click hands it to the
// sunset scheduler, third returns to day.
var NIGHT_MODE_ORDER = ['off', 'on', 'auto'];
var NIGHT_MODE_LABEL_KEYS = {
  off: 'shell.footer.nightMode',
  on: 'shell.footer.nightMode.on',
  auto: 'shell.footer.nightMode.auto',
};
var NIGHT_MODE_LABEL_FALLBACKS = {
  off: 'Night mode',
  on: 'Night mode — on',
  auto: 'Night mode — auto, on at sunset',
};
// Icon = the CURRENT mode (sun by day, moon at night, sunset while
// scheduled) so the active state reads without depending on color alone
// (AGENTS §5.2) and the cycle progresses ☀️ → 🌙 → 🌇.
var NIGHT_MODE_EMOJI = { off: '☀️', on: '🌙', auto: '🌇' };
// theme-color meta mirrors: the head's static value, and the near-black
// of the night token block (--bg in index-shell.html).
var NIGHT_META_OFF = '#0b0f19';
var NIGHT_META_ON = '#050507';

// The persisted mode: 'off' | 'on' | 'auto'.
function _nightModeGet() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'off';
    var v = window.localStorage.getItem(NIGHT_MODE_KEY);
    if (v === '1') return 'on';
    if (v === 'auto') return 'auto';
    return 'off';
  } catch (_) { return 'off'; }
}
// Legacy binary reader (raw persisted ON, not the effective state):
// only '1' counts, exactly as before the auto mode existed.
function _nightModeIsOn() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(NIGHT_MODE_KEY) === '1';
  } catch (_) { return false; }
}
// Legacy binary writer — persists only the on/off pair, no side effects.
function _nightModeSetOn(on) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(NIGHT_MODE_KEY, on ? '1' : '0');
  } catch (_) { /* best-effort */ }
}

// Inverse of _formatSunDisplay's 12h branch: '7:51 PM' → minutes past
// midnight. Returns null for anything unparseable so callers fall back.
function _nightModeParseClock(raw) {
  var m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(String(raw == null ? '' : raw).trim());
  if (!m) return null;
  var h = parseInt(m[1], 10);
  var mins = parseInt(m[2], 10);
  if (m[3] && m[3].toUpperCase() === 'PM' && h !== 12) h += 12;
  if (m[3] && m[3].toUpperCase() === 'AM' && h === 12) h = 0;
  if (!(h >= 0 && h < 24 && mins >= 0 && mins < 60)) return null;
  return h * 60 + mins;
}

// Is AUTO night active right now? Best source: the home base's real sun
// window via the same NOAA calculator the topbar pill renders
// (_computeSunTimes + _resolveHomeCoords). The location store may not
// have hydrated yet (pre-paint / early boot) or the coordinates may be
// unknown — then fall back to the fixed 21:00–08:00 local window, the
// same night-hours rule NotificationCenter uses.
function _nightModeAutoActive(now) {
  try {
    // Duck-typed date guard: an explicit `now` may cross a vm/test-realm
    // boundary where `instanceof Date` is false.
    var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
    var home = _resolveHomeCoords();
    if (home && typeof home.lat === 'number' && typeof home.lon === 'number') {
      var times = _computeSunTimes(home.lat, home.lon, d);
      var sr = times ? _nightModeParseClock(times.sunrise) : null;
      var ss = times ? _nightModeParseClock(times.sunset) : null;
      if (sr != null && ss != null) {
        var mins = d.getHours() * 60 + d.getMinutes();
        // Night = between sunset and sunrise (wraps midnight).
        return mins >= ss || mins < sr;
      }
    }
  } catch (_) { /* fall through to the clock window */ }
  // Fixed window on the SAME instant that was evaluated (so an explicit
  // `now` for tests/preview stays deterministic).
  var h = d.getHours();
  return h >= 21 || h < 8;
}

// The EFFECTIVE state — what html[data-night-mode] must be right now.
function _nightModeEffective(mode, now) {
  var m = mode || _nightModeGet();
  if (m === 'on') return true;
  if (m === 'auto') return _nightModeAutoActive(now);
  return false;
}

var NIGHT_META_ON_APPLIED = null; // last effective value pushed to the DOM
var _nightAnimTimer = null;
function _applyNightMode(on) {
  try {
    if (typeof document === 'undefined' || !document.documentElement) return;
    // Theme cross-fade window (the night-mode-anim rule in index-shell
    // html): the class must exist in the same style pass as the attribute
    // flip, and it self-removes ~260ms later (the longest property it
    // animates). Skipped under prefers-reduced-motion; the pre-paint boot
    // script never adds it, so first paint stays instant.
    try {
      var de = document.documentElement;
      if (de.classList && typeof de.classList.add === 'function') {
        var reduceMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!reduceMotion) {
          de.classList.add('night-mode-anim');
          if (_nightAnimTimer != null) clearTimeout(_nightAnimTimer);
          if (typeof setTimeout === 'function') {
            _nightAnimTimer = setTimeout(function () {
              _nightAnimTimer = null;
              try { document.documentElement.classList.remove('night-mode-anim'); } catch (_) { /* best-effort */ }
            }, 260);
          }
        }
      }
    } catch (_) { /* best-effort — mock DOM */ }
    if (on) document.documentElement.setAttribute('data-night-mode', '');
    else document.documentElement.removeAttribute('data-night-mode');
    // Mobile browser chrome follows the theme — the head ships a static
    // <meta name="theme-color" content="#0b0f19">; mirrored pre-paint by
    // the boot script in index-shell.html.
    if (typeof document.querySelector === 'function') {
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta && typeof meta.setAttribute === 'function') {
        meta.setAttribute('content', on ? NIGHT_META_ON : NIGHT_META_OFF);
      }
    }
  } catch (_) { /* best-effort */ }
}

// Footer repaint target: the CURRENT footer container (each render
// replaces the button node, so the container outlives it and the
// selector re-resolves — set by the footer mount below).
var _nightFooterContainer = null;
function _nightModeLabelKey(mode) {
  return NIGHT_MODE_LABEL_KEYS[mode] || NIGHT_MODE_LABEL_KEYS.off;
}
function _nightModeEmoji(mode) {
  return NIGHT_MODE_EMOJI[mode] || NIGHT_MODE_EMOJI.off;
}
// Repaint one footer button to the current mode: label (both attributes
// + the i18n key the walker re-reads), pressed state = EFFECTIVE night,
// icon = mode. Escaping: labels are our own dict strings, never user
// input, but set via setAttribute so nothing parses them as markup.
function _nightModePaintButton(btn) {
  try {
    if (!btn || typeof btn.setAttribute !== 'function') return;
    var mode = _nightModeGet();
    var key = _nightModeLabelKey(mode);
    var label = _topbarT(key, NIGHT_MODE_LABEL_FALLBACKS[mode] || NIGHT_MODE_LABEL_FALLBACKS.off)
      || NIGHT_MODE_LABEL_FALLBACKS[mode] || NIGHT_MODE_LABEL_FALLBACKS.off;
    btn.setAttribute('title', label);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('data-i18n-aria-label', key);
    btn.setAttribute('aria-pressed', _nightModeEffective() ? 'true' : 'false');
    var ico = typeof btn.querySelector === 'function' ? btn.querySelector('.footer-night-ico') : null;
    if (ico) ico.textContent = _nightModeEmoji(mode);
  } catch (_) { /* best-effort */ }
}
function _nightModeRepaintButton() {
  try {
    if (!_nightFooterContainer || typeof _nightFooterContainer.querySelector !== 'function') return;
    _nightModePaintButton(_nightFooterContainer.querySelector('#footer-night-toggle'));
  } catch (_) { /* best-effort */ }
}

// Apply the effective state (idempotent) + repaint the footer button.
function _nightModeApply() {
  try {
    var eff = _nightModeEffective();
    if (eff !== NIGHT_META_ON_APPLIED) {
      NIGHT_META_ON_APPLIED = eff;
      _applyNightMode(eff);
    }
  } catch (_) { /* best-effort */ }
  _nightModeRepaintButton();
}

// Auto scheduling: while (and only while) the mode is 'auto', re-check
// every minute (one attr compare per tick — flips happen at the two
// boundaries) and on return-to-visibility (a laptop opened at sunrise).
// Single timer: every schedule clears the previous one.
var _nightAutoTimer = null;
var _nightVisWired = false;
function _nightModeStopAuto() {
  if (_nightAutoTimer != null) {
    try { clearInterval(_nightAutoTimer); } catch (_) { /* best-effort */ }
    _nightAutoTimer = null;
  }
}
function _nightModeSchedule() {
  _nightModeStopAuto();
  if (_nightModeGet() !== 'auto') return;
  try {
    if (typeof setInterval === 'function') {
      _nightAutoTimer = setInterval(function () { _nightModeApply(); }, 60000);
    }
  } catch (_) { /* best-effort */ }
  try {
    if (!_nightVisWired && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      _nightVisWired = true;
      document.addEventListener('visibilitychange', function () {
        try { if (!document.hidden) _nightModeApply(); } catch (_) { /* best-effort */ }
      });
    }
  } catch (_) { /* best-effort — mock DOM */ }
}

// THE single writer (footer cycle + Preferences segmented control both
// route here via globalSetNightMode): persist, apply, schedule, repaint.
function _nightModeSet(mode) {
  var m = (mode === 'on' || mode === 'auto') ? mode : 'off';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(NIGHT_MODE_KEY, m === 'on' ? '1' : m === 'auto' ? 'auto' : '0');
    }
  } catch (_) { /* best-effort */ }
  _nightModeApply();
  _nightModeSchedule();
}
// The footer button's click: off → on → auto → off.
function _nightModeCycle() {
  var cur = _nightModeGet();
  var ix = NIGHT_MODE_ORDER.indexOf(cur);
  var next = NIGHT_MODE_ORDER[(ix < 0 ? 0 : ix + 1) % NIGHT_MODE_ORDER.length] || 'off';
  _nightModeSet(next);
  return next;
}
// Boot/mount entry: apply whatever is persisted (the pre-paint script in
// index-shell.html already did this for the first frame; this corrects
// auto against real coordinates and starts the scheduler).
function _nightModeSync() {
  _nightModeApply();
  _nightModeSchedule();
}

// Format a sunrise/sunset time ('7:51 AM') for the weather pill, in the format
// the user chose: `TripTimeAdvisor.TimeFormat.formatHM` when the shell has it
// (the ONE formatter that reads td_clock_24h), otherwise the same two branches
// inline. The inline half is the partial-boot fallback, so it must MIRROR
// formatHM exactly — it used to drop the meridiem in the 12h branch and the
// pill read a bare '8:12' for an 8:12 AM sunrise (and '8:19' for an 8:19 PM
// sunset), which made the app's clock toggle look like it did nothing here and
// left the reader unable to tell which end of the day the number meant.
//
// A value with no marker is read as a 24-hour clock (that is how the input is
// normalized below), so the 12h print derives its AM/PM from the hour instead
// of leaving the reader guessing — '13:05' → '1:05 PM', '8:12' → '8:12 AM'.
function _formatSunDisplay(raw) {
  var txt = String(raw == null ? '' : raw).trim();
  var m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(txt);
  if (!m) return txt;
  var h = parseInt(m[1], 10);
  var mins = parseInt(m[2], 10);
  if (m[3] && m[3].toUpperCase() === 'PM' && h !== 12) h += 12;
  if (m[3] && m[3].toUpperCase() === 'AM' && h === 12) h = 0;
  try {
    if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatHM === 'function') {
      return window.TimeFormat.formatHM(h, mins);
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor &&
        window.TripTimeAdvisor.TimeFormat &&
        typeof window.TripTimeAdvisor.TimeFormat.formatHM === 'function') {
      return window.TripTimeAdvisor.TimeFormat.formatHM(h, mins);
    }
  } catch (_) { /* fall through to the inline mirror */ }
  var hh = String(mins < 10 ? '0' + mins : mins);
  if (_clockPrefIs24h()) {
    return String(h % 24).padStart(2, '0') + ':' + hh;
  }
  return (h % 12 || 12) + ':' + hh + ' ' + (h >= 12 ? 'PM' : 'AM');
}

// Fill the pill's sunrise/sunset readouts (icon + time + tooltip). Runs on
// every state render and when the footer clock toggles 12h/24h.
// Sunrise / sunset / thermometer glyphs for the weather pill. Inline SVG, not
// emoji (user request 2026-11: improve the sunrise and sunset icons): an emoji
// sun is drawn by whichever font the OS carries, so the two ends of the day
// arrived at different sizes, weights and colours from each other and from the
// pill's own type — and one of them could not draw at all. These strokes take
// the pill's currentColor and match the rest of the shell's icon set.
var TOPBAR_SUNRISE_SVG = '<svg class="tw-ico-svg" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 18h18"></path><path d="M7 18a5 5 0 0 1 10 0"></path><path d="M12 3v5"></path><path d="M5.5 10.5 7.2 12.2"></path><path d="M18.5 10.5 16.8 12.2"></path></svg>';
var TOPBAR_SUNSET_SVG = '<svg class="tw-ico-svg" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 19h18"></path><path d="M7 19a5 5 0 0 1 10 0"></path><path d="M12 3v5"></path><path d="M9.5 5.5 12 8l2.5-2.5"></path></svg>';
// The pill's leading glyph is the REAL condition emoji (user request 2026-11),
// not a thermometer: the degrees print right beside it, so the icon's job is
// "what is the sky doing". It resolves through the same seam every other
// weather surface uses (globalGetWeatherEmoji), so the topbar can never draw a
// different sky from the hero or the forecast widget; the fallback only covers
// a shell that has not registered the bridge yet.
var TOPBAR_WEATHER_EMOJI_DEFAULT = '⛅';
function _topbarWeatherEmoji(condition, isNight, temp) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalGetWeatherEmoji === 'function') {
      var glyph = window.globalGetWeatherEmoji(
        condition,
        !!isNight,
        (typeof temp === 'number' && isFinite(temp)) ? temp : null
      );
      if (glyph) return glyph;
    }
  } catch (_) { /* fall through to the default sky */ }
  return TOPBAR_WEATHER_EMOJI_DEFAULT;
}

function _fillTopbarSunTimes(weatherPill) {
  if (!weatherPill || typeof weatherPill.querySelector !== 'function') return;
  var home = _resolveHomeCoords();
  if (!home || typeof home.lat !== 'number' || typeof home.lon !== 'number') return;
  var times = _computeSunTimes(home.lat, home.lon);
  var srEl = weatherPill.querySelector('#tw-sunrise');
  var ssEl = weatherPill.querySelector('#tw-sunset');
  if (srEl && times && times.sunrise) {
    var srTime = _formatSunDisplay(times.sunrise);
    var srTimeEl = typeof srEl.querySelector === 'function' ? srEl.querySelector('.tw-time') : null;
    if (srTimeEl) srTimeEl.textContent = srTime;
    else srEl.textContent = srTime;
    srEl.title = _topbarT('panel.sky.sunrise', 'Sunrise') + ' ' + srTime;
  }
  if (ssEl && times && times.sunset) {
    var ssTime = _formatSunDisplay(times.sunset);
    var ssTimeEl = typeof ssEl.querySelector === 'function' ? ssEl.querySelector('.tw-time') : null;
    if (ssTimeEl) ssTimeEl.textContent = ssTime;
    else ssEl.textContent = ssTime;
    ssEl.title = _topbarT('panel.sky.sunset', 'Sunset') + ' ' + ssTime;
  }
}

function _topbarTempGradeClass(t) {
  if (typeof window !== 'undefined' && typeof window.forecastTempGrade === 'function') {
    try { return window.forecastTempGrade(t) || 'mild'; } catch (_) { /* fall through */ }
  }
  if (typeof t !== 'number' || !isFinite(t)) return 'mild';
  if (t <= 0) return 'freezing';
  if (t <= 8) return 'cold';
  if (t <= 14) return 'mild';
  if (t <= 30) return 'warm';
  if (t <= 34) return 'hot';
  if (t <= 36) return 'warn';
  if (t <= 38) return 'severe';
  return 'extreme';
}

function _applyTopbarTempGrade(tempEl, tempValue) {
  if (!tempEl) return;
  var grade = _topbarTempGradeClass(tempValue);
  if (tempEl.classList && typeof tempEl.classList.remove === 'function') {
    ['fc-grade-freezing','fc-grade-cold','fc-grade-mild','fc-grade-warm','fc-grade-hot','fc-grade-warn','fc-grade-severe','fc-grade-extreme']
      .forEach(function (c) { try { tempEl.classList.remove(c); } catch (_) {} });
    try { tempEl.classList.add('fc-grade-' + grade); } catch (_) {}
  } else if (typeof tempEl.setAttribute === 'function') {
    tempEl.setAttribute('class', 'fc-grade-' + grade);
  }
}

// Fill the pill's current temperature + sync label (user request: the live
// pill showed '—°' forever). Self-contained: fetches getCurrentWeather via
// the same cachedRpc seam the widgets use (deduped by the method TTL) and
// writes into the existing #tw-temp/#tw-sync spans. Mock scenarios are
// DEMO-ONLY (user rule): this runs only when a key exists (bailed above),
// so it always requests live data — a scenario override must never replace
// a real key's temperature.
function _fetchTopbarCurrentTemp(weatherPill, opts) {
  if (!weatherPill || typeof window === 'undefined') return;
  if (opts == null) opts = {};
  try {
    if (typeof window.cachedRpc !== 'function') return;
    var home = _resolveHomeCoords();
    if (!home || typeof home.lat !== 'number' || typeof home.lon !== 'number') return;
    if (!_hasWeatherApiKey()) return;
    var locInfo = { lat: home.lat, lon: home.lon, name: home.name || '' };
    window.cachedRpc('getCurrentWeather', locInfo, 'auto', false, { forceRefresh: !!opts.forceRefresh })
      .then(function (data) {
        if (!data || typeof data.temp !== 'number') return;
        if (!weatherPill || !weatherPill.parentNode) return;
        if (typeof weatherPill.getAttribute === 'function'
          && weatherPill.getAttribute('data-w-state') !== 'live') return;
        var tempEl = weatherPill.querySelector('#tw-temp');
        if (!tempEl) return;
        var tempTxt = Math.round(data.temp) + '°';
        tempEl.textContent = tempTxt;
        _applyTopbarTempGrade(tempEl, data.temp);
        // The glyph states the same reading the number does: the condition
        // emoji for THIS observation, so a rainy 15° and a clear 15° never
        // wear the same icon.
        var icoEl = weatherPill.querySelector('.tw-temp-ico');
        if (icoEl) icoEl.textContent = _topbarWeatherEmoji(data.condition, data.isNight, data.temp);
        // The pill ships hidden and only paints once it holds a reading, so a
        // first paint never flashes the '—°' placeholder.
        weatherPill.hidden = false;
        weatherPill.removeAttribute('aria-hidden');
        weatherPill.removeAttribute('tabindex');
        if (typeof weatherPill.setAttribute === 'function') {
          weatherPill.setAttribute('aria-label',
            _topbarT('shell.topbar.weatherNow', 'Current weather') + ' · ' + tempTxt);
        }
        window.__topbarLastSync = Date.now();
      })
      .catch(function () { /* best-effort — pill keeps sunrise/sunset */ });
  } catch (_) { /* best-effort */ }
}

function globalRefreshTopbarWeather(opts) {
  if (opts == null) opts = {};
  try {
    var container = document.getElementById('shell-topbar');
    if (!container) return;
    if (opts.forceRefresh) {
      // Let the live state re-fetch current temperature with a fresh RPC.
      var pill = container.querySelector('#topbar-weather');
      if (pill && typeof pill.removeAttribute === 'function') {
        pill.removeAttribute('data-w-state');
      }
      _renderTopbarWeatherState(container);
      try {
        var livePill = container.querySelector('#topbar-weather');
        if (livePill) _fetchTopbarCurrentTemp(livePill, { forceRefresh: true });
      } catch (_) {}
      return;
    }
    _renderTopbarWeatherState(container);
  } catch (_) { /* best-effort */ }
}

/**
 * Force-refresh every WEATHER surface after the credential that feeds them
 * changes (user report: adding an OpenWeather API key must update the widgets
 * already on screen — "forecast, topbar weather pill etc").
 *
 * Three different things go stale, so this one seam owns all three:
 *   1. the client RPC cache — keyed by method + place, NOT by credential, so a
 *      keyless (or old-key) answer would otherwise be served for its whole TTL;
 *   2. the mounted widgets that painted from that answer (Forecast + Weather
 *      Timeline, card and full);
 *   3. the topbar pill, which only paints on mount / location change.
 *
 * Each slot refreshes independently: one widget throwing must not leave the
 * others showing the previous key's weather. Returns the number of slots it
 * refreshed, so a test can prove it walked them instead of only flipping the
 * pill.
 */
function globalRefreshWeatherSurfaces() {
  if (typeof document === 'undefined') return 0;
  try {
    if (window.AppCache && typeof window.AppCache.invalidateMethod === 'function') {
      try { window.AppCache.invalidateMethod('getCurrentWeather'); } catch (_) {}
      try { window.AppCache.invalidateMethod('getWeatherForecast'); } catch (_) {}
    }
  } catch (_) { /* no cache wrapper → the refetches below still run */ }
  var refreshed = 0;
  try {
    var slots = document.querySelectorAll('[data-widget="Forecast"], [data-widget="ForecastFull"],'
      + ' [data-widget="WeatherTimeline"], [data-widget="WeatherTimelineFull"]');
    for (var i = 0; i < slots.length; i++) {
      var wn = slots[i].getAttribute('data-widget');
      try {
        if (wn === 'Forecast' && typeof window.refreshForecastWidget === 'function') {
          window.refreshForecastWidget(slots[i], { forceRefresh: true });
          refreshed++;
        } else if (wn === 'ForecastFull' && typeof window.mountForecastFull === 'function') {
          window.mountForecastFull(slots[i], { forceRefresh: true });
          refreshed++;
        } else if (wn === 'WeatherTimeline' && typeof window.refreshWeatherTimelineWidget === 'function') {
          window.refreshWeatherTimelineWidget(slots[i]);
          refreshed++;
        } else if (wn === 'WeatherTimelineFull' && typeof window.mountWeatherTimelineFull === 'function') {
          window.mountWeatherTimelineFull(slots[i], { forceRefresh: true });
          refreshed++;
        }
      } catch (_) { /* one slot failing must not stop the others */ }
    }
  } catch (_) { /* no document ⇒ nothing to paint */ }
  try {
    if (typeof window.globalRefreshTopbarWeather === 'function') {
      window.globalRefreshTopbarWeather({ forceRefresh: true });
    }
  } catch (_) { /* topbar is best-effort */ }
  return refreshed;
}

// The pill is only PAINTED — it subscribes to nothing, so a home-base change
// left it showing the PREVIOUS place's temperature and sun times until a
// reload (user report: "I updated the set location to a new place, but here the
// data including the forecast is from the previous location"). The canonical
// location store announces every change on `location:changed`, which is the one
// seam every other location reader already listens to, so the pill joins them
// once per session. Wired here (a flag, not a re-bind) because this function is
// the pill's own entry point and must stay callable from any boot path.
// THE PILL IS A READING, NOT A SNAPSHOT (user report: the topbar temperature was
// whatever the forecast said when the app was opened and never moved again —
// "this needs to be dynamic and update after 2-3 h based on the cached
// forecast"). Every refresh path until now was an EVENT (mount, a location
// change, a saved API key), so an app left open through the afternoon kept the
// morning's number, and one reopened hours later repainted only because it had
// been closed.
//
// Two clocks, because they answer different questions:
//   • REPAINT — every 15 minutes the pill re-reads its reading through the SAME
//     cached RPC the widgets use, so a committed forecast is followed without
//     spending a request on it (the client cache owns the network cadence).
//   • REFRESH — once the reading is 3 hours old (the `__topbarLastSync` stamp)
//     the repaint asks for a fresh observation, and so does returning to a
//     backgrounded tab or coming back online. Three hours is the user's own
//     bound on how stale a current-conditions pill may be.
var TOPBAR_WEATHER_REPAINT_MS = 15 * 60 * 1000;
var TOPBAR_WEATHER_STALE_MS = 3 * 60 * 60 * 1000;
var _topbarWeatherAutoRefreshWired = false;

function _topbarWeatherIsStale(nowMs) {
  var last = Number(typeof window !== 'undefined' ? window.__topbarLastSync : NaN);
  if (!isFinite(last) || last <= 0) return true;
  var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
  return (now - last) >= TOPBAR_WEATHER_STALE_MS;
}

function _wireTopbarWeatherAutoRefresh() {
  if (_topbarWeatherAutoRefreshWired || typeof window === 'undefined') return;
  _topbarWeatherAutoRefreshWired = true;
  var tick = function (opts) {
    try {
      if (typeof document === 'undefined' || !document.getElementById('shell-topbar')) return;
      // A stale reading is re-fetched; a fresh one is only repainted, so the
      // timer cannot turn into a polling loop of its own.
      globalRefreshTopbarWeather({ forceRefresh: (opts && opts.force === true) || _topbarWeatherIsStale() });
    } catch (_) { /* best-effort — the pill keeps its last paint */ }
  };
  try { window.setInterval(function () { tick(); }, TOPBAR_WEATHER_REPAINT_MS); } catch (_) {}
  // A backgrounded tab's timers are throttled, so coming back is the reliable
  // moment to ask whether the reading went stale while the user was away.
  try {
    document.addEventListener('visibilitychange', function () {
      if (typeof document.visibilityState === 'string' && document.visibilityState !== 'visible') return;
      tick();
    });
  } catch (_) {}
  try {
    window.addEventListener('online', function () { tick({ force: true }); });
  } catch (_) {}
}

var _topbarLocationRefreshWired = false;
function _wireTopbarLocationRefresh() {
  if (_topbarLocationRefreshWired || typeof window === 'undefined') return;
  var bus = window.globalAppEventBus;
  if (!bus || typeof bus.on !== 'function') return;
  _topbarLocationRefreshWired = true;
  try {
    bus.on('location:changed', function () {
      try {
        var topbar = document.getElementById('shell-topbar');
        if (!topbar) return;
        var pill = topbar.querySelector('#topbar-weather');
        // Drop the cached paint so the live branch rebuilds the spans with
        // their placeholders; the temperature then arrives from the fetch
        // below, keyed on the NEW coordinates (cachedRpc keys by params, so a
        // moved home is a different entry rather than the old place's answer).
        if (pill && typeof pill.removeAttribute === 'function') pill.removeAttribute('data-w-state');
        _renderTopbarWeatherState(topbar);
      } catch (_) { /* best-effort — the pill keeps its last paint */ }
    });
  } catch (_) { /* no bus → the pill still paints on mount */ }
}

function _renderTopbarWeatherState(container) {
  if (!container) return;
  var weatherPill = container.querySelector('#topbar-weather');
  if (!weatherPill) return;
  _wireTopbarLocationRefresh();
  _wireTopbarWeatherAutoRefresh();
  if (!_isWeatherPluginEnabled()) {
    weatherPill.classList.add('weather-plugin-disabled');
    weatherPill.hidden = true;
    weatherPill.setAttribute('aria-hidden', 'true');
    weatherPill.setAttribute('tabindex', '-1');
    return;
  }
  // Opt-in gate — applied BEFORE any state paints so a hidden pill never
  // flashes its previous CTA/live content on a location or plugin refresh.
  if (!_isTopbarWeatherOptedIn()) {
    weatherPill.classList.remove('weather-plugin-disabled');
    weatherPill.hidden = true;
    weatherPill.setAttribute('aria-hidden', 'true');
    weatherPill.setAttribute('tabindex', '-1');
    return;
  }
  weatherPill.classList.remove('weather-plugin-disabled');
  weatherPill.hidden = false;
  weatherPill.removeAttribute('aria-hidden');
  weatherPill.removeAttribute('tabindex');
  // No mock-scenario chrome here any more: the dev weather "source" select
  // (and the per-branch show/hide it needed) was retired with the element it
  // drove. A leftover reference to it does not degrade to `undefined` — an
  // undeclared identifier THROWS, so the whole renderer aborted before the
  // fetch and the pill sat on its '—°' placeholder for every account
  // (user report 2026-11-28: "this is no longer working").
  var home = _resolveHomeCoords();
  var hasLoc = home && typeof home.lat === 'number' && typeof home.lon === 'number';

  // Nothing to read → nothing to show (user request: temperature only). The
  // amber CTA states were the "rest" the reader did not want, so the pill hides
  // instead of nagging; location and API-key setup still live in Preferences.
  if (!hasLoc || !_hasWeatherApiKey()) {
    weatherPill.hidden = true;
    weatherPill.setAttribute('aria-hidden', 'true');
    weatherPill.setAttribute('tabindex', '-1');
    weatherPill.style.display = '';
    return;
  }

  // Live state — temperature only (idempotent).
  weatherPill.classList.remove('w-cta', 'w-unset-loc', 'w-unset-key');
  weatherPill.classList.add('w-live');
  if (weatherPill.getAttribute('data-w-state') !== 'live') {
    weatherPill.setAttribute('data-w-state', 'live');
    weatherPill.innerHTML = '<span class="tw-temp-ico" aria-hidden="true">' + TOPBAR_WEATHER_EMOJI_DEFAULT + '</span>' +
      '<span id="tw-temp">—°</span>';
  } else {
    var _twPlaceholder = weatherPill.querySelector('#tw-temp');
    if (_twPlaceholder && !/\d/.test(String(_twPlaceholder.textContent || '')) && _twPlaceholder.classList) {
      ['fc-grade-freezing','fc-grade-cold','fc-grade-mild','fc-grade-warm','fc-grade-hot','fc-grade-warn','fc-grade-severe','fc-grade-extreme']
        .forEach(function (c) { try { _twPlaceholder.classList.remove(c); } catch (_) {} });
    }
  }
  // Keep the pill out of sight until it holds a real reading; the fetch below
  // unhides it (and a later location change resets it to the placeholder).
  var tempEl = weatherPill.querySelector('#tw-temp');
  var hasTemp = tempEl && /\d/.test(String(tempEl.textContent || ''));
  weatherPill.hidden = !hasTemp;
  if (hasTemp) {
    weatherPill.removeAttribute('aria-hidden');
    weatherPill.removeAttribute('tabindex');
  } else {
    weatherPill.setAttribute('aria-hidden', 'true');
    weatherPill.setAttribute('tabindex', '-1');
  }
  _fetchTopbarCurrentTemp(weatherPill);
  weatherPill.style.display = '';
}

/**
 * D.1 + D.2 PR-N — Refresh topbar weather + user data.
 * Called by other modules when weather data or auth state changes.
 * All parameters optional — only updates what's provided.
 */
function globalRefreshTopbarData(cfg) {
  if (!cfg) return;
  // Re-evaluate the weather pill state first — when this fires with real
  // weather data the user HAS an API key, so a pill stuck in the
  // "Add weather key" CTA (e.g. key saved after mount) flips to live
  // before the temp/sync spans are written below.
  try {
    var _tpEl = document.getElementById('shell-topbar');
    if (_tpEl && typeof _renderTopbarWeatherState === 'function') _renderTopbarWeatherState(_tpEl);
  } catch (_) { /* best-effort */ }
  try {
    if (cfg.temperature != null) {
      var weatherOn = _isWeatherPluginEnabled();
      if (weatherOn) {
        var tempEl = document.querySelector('#topbar-weather #tw-temp');
        if (tempEl) {
          tempEl.textContent = cfg.temperature;
          var _twRaw = parseFloat(String(cfg.temperature).replace(/[^\d.+-]/g, ''));
          if (isFinite(_twRaw)) _applyTopbarTempGrade(tempEl, _twRaw);
          var tempPill = document.querySelector('#topbar-weather');
          if (tempPill) {
            tempPill.hidden = false;
            tempPill.removeAttribute('aria-hidden');
            tempPill.removeAttribute('tabindex');
          }
        }
      }
    }
    // The sync label was retired with the sunrise/sunset readouts (user request
    // 2026-11: temperature only). The timestamp still records for any other
    // surface that asks when weather last refreshed.
    if (cfg.syncTime != null) {
      window.__topbarLastSync = cfg.syncTime;
      try { localStorage.setItem('td_last_weather_sync', String(cfg.syncTime)); } catch (_) {}
    }
    // Refresh user from auth (avatar image + initial + Pro/Dev pills).
    // Delegates to _renderTopbarUserPill so the refresh path and the
    // mount path produce identical DOM. Falls back to reading the live
    // identity cache when cfg.user is missing required fields.
    if (cfg.user) {
      var id = _resolveUserIdentity();
      if (cfg.user.name) id.displayName = cfg.user.name;
      if (cfg.user.initial) id.initial = cfg.user.initial;
      if (cfg.user.avatarUrl) id.avatarUrl = cfg.user.avatarUrl;
      if (typeof cfg.user.isPro === 'boolean') id.isPro = cfg.user.isPro;
      if (typeof cfg.user.isDeveloper === 'boolean') id.isDeveloper = cfg.user.isDeveloper;
      var refreshUserEl = document.getElementById('topbar-user');
      if (refreshUserEl) _renderTopbarUserPill(refreshUserEl, id);
    }
  } catch (_) { /* best-effort */ }
}

/**
 * E.1+ PR-N — Update the notification badge counter on the topbar bell.
 * Call with a positive number to show a badge, 0 to hide it.
 * When count increases (new notification), triggers bell shake + badge
 * pulse animations via CSS classes.
 */
function globalUpdateNotificationBadge(count, optPrevCount) {
  if (typeof document === 'undefined') return;
  try {
    var counter = document.getElementById('topbar-notif-counter');
    var bell = document.getElementById('topbar-notifications');
    if (!counter) return;
    // NotificationCenter can refresh the counter after plugin preferences
    // change. Re-apply the owner gate here so a late badge update cannot
    // make a disabled Notifications plugin visible again.
    if (bell) _setTopbarNotificationVisibility(bell, _isNotificationsPluginEnabled());
    if (!_isNotificationsPluginEnabled()) return;
    var n = (typeof count === 'number' && isFinite(count)) ? Math.max(0, Math.round(count)) : 0;
    if (n > 0) {
      var wasZero = (typeof optPrevCount === 'number' ? (optPrevCount <= 0) : (counter.classList.contains('notif-counter-hidden') || counter.textContent === '0' || counter.textContent === ''));
      counter.textContent = n > 99 ? '99+' : String(n);
      counter.classList.remove('notif-counter-hidden');
      counter.style.opacity = '1';
      // Trigger bell shake + badge pulse on new notification
      if (wasZero && bell) {
        bell.classList.remove('notif-bell-shake', 'notif-badge-pulse');
        // Force reflow so the animation re-triggers
        void bell.offsetWidth;
        bell.classList.add('notif-bell-shake', 'notif-badge-pulse');
        // Remove classes after animation ends so they can re-trigger next time
        setTimeout(function () {
          try {
            bell.classList.remove('notif-bell-shake', 'notif-badge-pulse');
          } catch (_) {}
        }, 800);
      }
      // PR-N (notification arrival surface): a nonzero count is also the cue to
      // show the compact arrival chip behind the bell. The arrival chip is owned by
      // this chrome module, wired from the NotificationCenter `notifications:arrived`
      // event emitted when a new notification _send succeeds.
      if (bell) _showTopbarNotificationArrivalChip(bell);
    } else {
      counter.textContent = '0';
      counter.classList.add('notif-counter-hidden');
      counter.style.opacity = '0';
      if (bell) _hideTopbarNotificationArrivalChip(bell);
    }
  } catch (_) { /* best-effort */ }
}

/**
 * PR-N (notification arrival surface): refresh the topbar arrival chip from the
 * latest non-dismissed notification so the cue near the bell stays in sync with
 * the in-app feed. This is called from the reactive `notifications:arrived` path
 * and from the public seam `globalRefreshTopbarNotificationArrival` so other
 * surfaces (e.g. test-alert arm toast) can refresh it on demand.
 */
function _refreshTopbarNotificationArrival(payload) {
  if (typeof document === 'undefined') return;
  try {
    var bell = document.getElementById('topbar-notifications');
    if (!bell) return;
    if (!_isNotificationsPluginEnabled()) {
      _hideTopbarNotificationArrivalChip(bell);
      return;
    }
    _showTopbarNotificationArrivalChip(bell);
  } catch (_) { /* best-effort */ }
}

/**
 * PR-N (notification arrival surface): build (or refresh) the compact arrival
 * chip that sits just inside the topbar, immediately behind the notification
 * bell, and above the rest of the UI. Uses the NotificationCenter's latest
 * non-dismissed feed entry as the source of truth so the bell cue and the feed
 * panel cannot disagree.
 *
 * The chip is a single element per topbar mount — it is reused, not stacked,
 * which keeps the arrival surface from competing with the rest of the UI.
 * It carries an accessible name derived from the feed entry it describes and
 * is keyboard-focusable (`tabindex=0`) so keyboard users get the same cue, but
 * it does NOT auto-focus on arrival (that would steal focus from the user's
 * current task, especially on a backgrounded-then-focused tab — the bell shake,
 * the chime, and the visible chip are the cue).
 *
 * Lifetime:
 *   - shown when the count goes above 0 / a new notification arrives,
 *   - refreshed (not duplicated) when a new one arrives while the chip is already
 *     mounted but the feed's latest entry has moved on,
 *   - removed when the count goes back to 0 / the plugin is disabled / the
 *     topbar is unmounted.
 */
function _showTopbarNotificationArrivalChip(bell) {
  if (typeof document === 'undefined' || !bell) return;
  try {
    if (!_isNotificationsPluginEnabled()) {
      _hideTopbarNotificationArrivalChip(bell);
      return;
    }
    var _newNotifLabel = 'New notification';
    try {
      var _newNotifT = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('shell.notification.new') : '';
      if (_newNotifT && _newNotifT !== 'shell.notification.new') _newNotifLabel = _newNotifT;
    } catch (_) {}
    var chip = bell && bell.parentElement && bell.parentElement.querySelector && bell.parentElement.querySelector('#topbar-notif-arrival');
    // Reuse an existing chip if present; the chip is positioned inside the same
    // topbar container so it stays where the bell is and reads as "the bell's cue"
    // rather than a floating element that can drift away from it.
    if (chip && chip.isConnected) {
      var latest = (typeof window.NotificationCenter === 'object'
        && typeof window.NotificationCenter.peakRecentNotification === 'function')
        ? window.NotificationCenter.peakRecentNotification()
        : null;      var text = _formatArrivalChipText(latest);
      if (text) {
        chip.setAttribute('aria-label', text);
        chip.textContent = text;
      } else {
        chip.setAttribute('aria-label', _newNotifLabel);
        chip.textContent = _newNotifLabel;
      }
      chip.classList.remove('topbar-notif-arrival--hidden');
      return;
    }

    // Create once per topbar container.
    var wrapper = bell && bell.parentElement && bell.parentElement.tagName;
    if (!wrapper || wrapper === 'NOTHING' || wrapper === 'undefined') return;
    chip = document.createElement('button');
    chip.id = 'topbar-notif-arrival';
    chip.type = 'button';
    chip.className = 'topbar-notif-arrival';
    chip.setAttribute('data-td-notif-arrival', 'true');
    chip.setAttribute('tabindex', '0');
    chip.setAttribute('role', 'status');
    chip.setAttribute('aria-live', 'polite');
    chip.setAttribute('aria-label', _newNotifLabel);
    chip.textContent = _newNotifLabel;
    // The chip opens the notification feed panel — it does NOT reach into the
    // feed's DOM for user-controlled values and does NOT put any user-controlled
    // value into an inline event handler. Its only wiring is a delegated action
    // through the existing ChromeMounts panel-open path.
    chip.addEventListener('click', function () {
      _openNotifPanel();
    });
    chip.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault();
      _openNotifPanel();
    });
    // Dock the chip right next to the bell so it is visually "attached" to the
    // notification cue rather than floating freely.
    if (bell && bell.parentElement) {
      bell.parentElement.insertBefore(chip, bell.nextSibling);
    }

    // Populate from the latest feed entry now that the element exists.
    var latest = (typeof window.NotificationCenter === 'object'
      && typeof window.NotificationCenter.peakRecentNotification === 'function')
      ? window.NotificationCenter.peakRecentNotification()
      : null;
    var text = _formatArrivalChipText(latest);
    if (text) {
      chip.setAttribute('aria-label', text);
      chip.textContent = text;
    }
  } catch (_) { /* best-effort */ }
}

/**
 * PR-N (notification arrival surface): remove the compact arrival chip when the
 * notification count drops to 0 / the plugin is disabled / the topbar unmounts.
 */
function _hideTopbarNotificationArrivalChip(bell) {
  if (typeof document === 'undefined' || !bell) return;
  try {
    var chip = bell && bell.parentElement && bell.parentElement.querySelector && bell.parentElement.querySelector('#topbar-notif-arrival');
    if (chip && chip.isConnected) {
      chip.classList.add('topbar-notif-arrival--hidden');
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Apply the tier CSS classes (mode-pro/mode-basic) to body and shell elements
 * based on mock scenario override or stored user tier settings.
 */
if (typeof window !== 'undefined') {
  TripDialed.register('globalApplyTierClasses', function () {
  if (typeof document === 'undefined') return;
  const currentTier = (typeof window.globalGetUserTier === 'function') ? window.globalGetUserTier() : 'basic';
  const savedScenario = (window.localStorage && window.localStorage.getItem('mock_scenario')) || 'none';
  const resolvedPro = (savedScenario === 'pro-tier') || (savedScenario !== 'basic-tier' && currentTier === 'pro');
  if (document.body && document.body.classList && typeof document.body.classList.toggle === 'function') {
    document.body.classList.toggle('mode-pro', resolvedPro);
    document.body.classList.toggle('mode-basic', !resolvedPro);
  }
  const shellNode = document.getElementById('shell');
  if (shellNode && shellNode.classList && typeof shellNode.classList.toggle === 'function') {
    shellNode.classList.toggle('mode-pro', resolvedPro);
    shellNode.classList.toggle('mode-basic', !resolvedPro);
  }
});
}

/**
 * Dynamically render setup and warning banners based on active scenario/state.
 * Positioned inside the hero/header section of the current active canvas view.
 */
if (typeof window !== 'undefined') {
  TripDialed.register('globalRenderScenarioBanners', function (canvasEl, heroSelector, viewType) {
  if (!canvasEl) return;
  const heroCard = canvasEl.querySelector(heroSelector);
  if (!heroCard || !heroCard.parentNode) return;

  // Clear existing banners
  canvasEl.querySelectorAll('.setup-banner').forEach(function (n) {
    if (n && n.parentNode) n.parentNode.removeChild(n);
  });

  const mockScenario = (window.localStorage && window.localStorage.getItem('mock_scenario')) || 'none';

  // Only a CREATED trip is a trip (created-trip marker contract,
  // js/views/trip-designer/draft.mjs): an un-created draft is scratch state the
  // designer discards, and reading it here put trip banners on a trip nobody
  // had created.
  const _getDesignerDraft = function () {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      if (typeof window.tdReadCreatedDraft === 'function') return window.tdReadCreatedDraft();
      const raw = window.localStorage.getItem('td_shell_designer_draft');
      if (!raw) return null;
      const draft = JSON.parse(raw);
      if (!draft || typeof draft !== 'object') return null;
      const created = (typeof window.tdDraftIsCreated === 'function')
        ? window.tdDraftIsCreated(draft)
        : (draft.created === true || (draft.created === undefined && typeof draft.savedAt === 'string'));
      return (created && (draft.origin || draft.activity)) ? draft : null;
    } catch (_) { return null; }
  };

  // The home base is CALLED, not located: a real place name when one was
  // resolved, otherwise the localized "Home". Never a coordinate string — this
  // returned `loc.name` raw, so a home with no resolved name put its own
  // coordinates in the topbar badge.
  const _resolveHomeCoordsName = function () {
    try {
      var store = window.globalLocationStore;
      if (store && typeof store.homeLabel === 'function') {
        return store.homeLabel({ fallback: _locHomeText() });
      }
    } catch (_) {}
    return '';
  };

  // Best-effort location hint for the no-location banner: the reverse-geocoded
  // name if available, otherwise a formatted "lat, lon" from cached coords.
  // Same rule as the badge, and the same reason: the old second branch formatted
  // "38.9839, -3.9305" as the hint for a location the user had ALREADY set — a
  // hint is supposed to name the thing. `geocoded` still distinguishes a real
  // name from the generic word, because the banner styles them differently.
  const _resolveLocationHint = function () {
    try {
      var store = window.globalLocationStore;
      if (store && typeof store.homeLabel === 'function' && typeof store.getHomeLocationFlat === 'function') {
        if (!store.getHomeLocationFlat()) return null;
        var text = store.homeLabel({ fallback: _locHomeText() });
        if (!text) return null;
        return { text: text, geocoded: !!store.placeLabel(store.getHomeLocationFlat().name) };
      }
    } catch (_) {}
    return null;
  };


  // Weather task CTA — lands the user on the Preferences full panel's
  // API-keys section and then opens the API-key configuration sub-panel
  // focused on the OpenWeather provider. This mirrors the overview
  // "Configure" button flow in PreferencesPanel.html so the weather key input
  // is the very next thing the user sees.
  const _openWeatherApiKeyConfig = function () {
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) { /* best-effort */ }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
        window.globalRightInspector.openSubPanel('api-keys', {
          title: 'API Keys',
          icon: window.UL_ICONS.key,
          props: { focusKey: 'openweather' }
        });
      }
    } catch (_) { /* best-effort */ }
  };
  let showNoLocation = (mockScenario === 'no-location') || (mockScenario === 'none' && !_resolveHomeCoordsName());
  if (mockScenario !== 'none') {
    showNoLocation = (mockScenario === 'no-location');
  }

  // Dismissals are PERMANENT per account (user decision): a dismissed
  // reminder must never resurface, even when the underlying condition
  // temporarily "resolves" — e.g. the user disables and re-enables the
  // Weather plugin while the API key is still missing. There is
  // deliberately no auto-clear here; see the helpers below.

});
}

/**
 * Persistent-dismissal helpers for setup banners (hoisted to module scope
 * so they're defined once, not re-closed on every globalRenderScenarioBanners
 * call). Stores a per-condition flag in localStorage keyed by account, so a
 * dismissed reminder stays dismissed permanently for that account.
 *
 * There is deliberately NO auto-clear: toggling a plugin off/on (or any
 * transient condition change) while the underlying task is still unmet must
 * never resurrect a dismissed reminder.
 *
 * Setup-reminder dismissal persistence ("Dismiss all" = dismiss forever).
 * Two deliberately isolated storage tiers:
 *   - per-account: SETUP_BANNER_DISMISS_KEY + ':' + userId — the canonical
 *     store once an account identity is resolved;
 *   - device-level: SETUP_BANNER_DISMISS_KEY (no suffix) — pre-auth fallback
 *     so a dismissal made before login survives a full reload instead of
 *     being lost with the in-session Set. It is NEVER consulted once an
 *     account is resolved, so one account's dismissals never leak into
 *     another account's first-run experience on the same device.
 */
const SETUP_BANNER_DISMISS_KEY = 'td_setup_banner_dismissed';
// In-session fallback — see comment above. Module-scoped Set survives every
// globalRenderScenarioBanners() call within the same page.
const _sessionDismissedFlags = new Set();
/**
 * Resolve the authenticated user's stable identifier for setup persistence.
 * Returns null pre-auth; the device-level key is used instead then (see the
 * SETUP_BANNER_DISMISS_KEY docblock). Once an account is known, only its own
 * per-account key is ever read, so dismissals never cross accounts.
 */
function _resolveSetupBannerUserId() {
  try {
    if (typeof window === 'undefined') return null;
    // window.currentUser is retired (PR-A4); canonical identity is window.__userIdentity
    var identity = window.__userIdentity;
    var userId = identity && (identity.id || identity.userId || identity._id);
    if (userId) return String(userId);
    return null;
  } catch (_) { return null; }
}
function _setupBannerDismissStorageKey() {
  var userId = _resolveSetupBannerUserId();
  return userId ? SETUP_BANNER_DISMISS_KEY + ':' + userId : null;
}
function _isSetupBannerDismissed(flag) {
  // Session fallback first — a dismissal made before identity resolved
  // must still stick for the rest of this page session.
  if (_sessionDismissedFlags.has(flag)) return true;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    // Once an account is resolved, ONLY its per-account key governs — the
    // device-level key is a pre-auth fallback and never leaks across accounts.
    var storageKey = _setupBannerDismissStorageKey();
    if (!storageKey) storageKey = SETUP_BANNER_DISMISS_KEY;
    var raw = window.localStorage.getItem(storageKey);
    if (!raw) return false;
    var map = JSON.parse(raw);
    return !!(map && map[flag]);
  } catch (_) { return false; }
}
function _setSetupBannerDismissed(flag) {
  _sessionDismissedFlags.add(flag);
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // Pre-auth dismissals persist to the device-level key so "Dismiss all"
    // survives a reload; post-auth they go to the per-account key.
    var storageKey = _setupBannerDismissStorageKey();
    if (!storageKey) storageKey = SETUP_BANNER_DISMISS_KEY;
    var raw = window.localStorage.getItem(storageKey);
    var map = raw ? JSON.parse(raw) : {};
    if (!map || typeof map !== 'object') map = {};
    map[flag] = Date.now();
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch (_) { /* best-effort */ }
}
// Animate-out + remove. The CSS `.dismissing` class fades opacity → 0
// and slides up; the timeout then removes the node so the layout gap
// collapses without a hard jump.
function _dismissSetupBanner(banner, flag) {
  if (!banner || !banner.isConnected) return;
  _setSetupBannerDismissed(flag);
  banner.classList.add('dismissing');
  setTimeout(function () {
    try {
      if (banner.parentNode) banner.parentNode.removeChild(banner);
    } catch (_) { /* best-effort */ }
  }, 300);
}

/**
 * Server reachability for the bottom bar. ConnectionMonitor only tracks the
 * BROWSER's link (`navigator.onLine`); a downed server with WiFi still up
 * leaves that monitor green while every RPC fails. The footer's /api/health
 * poll reports here so `_netSnapshot()` can fold "cannot reach the server"
 * into the same Offline status the bottom bar already paints for a real
 * network drop.
 *
 * Fail-open until the first probe settles (`_serverReachProbed === false`):
 * a mid-boot paint must not flash Offline before health has answered.
 */
var _serverReach = true;
var _serverReachProbed = false;
// One health-poll interval per live footer mount (replaced, never stacked).
var _footerHealthInterval = null;

/**
 * Record a server-reach probe result. Returns true when the flag flipped so
 * the caller can repaint the footer status (the only consumer).
 * @param {boolean} reachable the server answered a connection-level probe
 *   (any HTTP response counts as reachable — an answer IS the proof)
 */
function _setServerReach(reachable) {
  var next = !!reachable;
  // Only a reach FLIP repaints — the first successful probe under the
  // fail-open default is not a visual change (still Online).
  var changed = _serverReach !== next;
  _serverReach = next;
  _serverReachProbed = true;
  return changed;
}

/** True only after a probe has failed — unknown is not "down". */
function _isServerUnreachable() {
  return _serverReachProbed === true && _serverReach === false;
}

/**
 * Resolve the current network snapshot for the footer status dot + popover
 * from ConnectionMonitor (window.ConnectionMonitor — singleton attached by
 * src/services/ConnectionMonitor.mjs) folded with server reachability (the
 * /api/health poll above). Fails open to a healthy ONLINE shape so the
 * chrome never errors when the monitor hasn't booted (test sandbox,
 * pre-DOM). Returns { status, label, effectiveType, lastError }.
 */
function _netSnapshot() {
  var fallback = { status: 'online', label: 'Online', effectiveType: '', lastError: null };
  try {
    if (typeof window === 'undefined' || !window.ConnectionMonitor || typeof window.ConnectionMonitor.getSnapshot !== 'function') {
      return _applyServerReach(fallback);
    }
    var snap = window.ConnectionMonitor.getSnapshot();
    if (!snap || typeof snap !== 'object') return _applyServerReach(fallback);
    var status = snap.status === 'offline' ? 'offline' : (snap.status === 'degraded' ? 'degraded' : 'online');
    var label = status === 'offline' ? 'Offline' : (status === 'degraded' ? 'Degraded' : 'Online');
    return _applyServerReach({
      status: status,
      label: label,
      effectiveType: typeof snap.effectiveType === 'string' && snap.effectiveType ? snap.effectiveType : '',
      lastError: (snap.lastError && typeof snap.lastError === 'object' && typeof snap.lastError.message === 'string' && snap.lastError.message) ? snap.lastError : null
    });
  } catch (_) { /* best-effort */ }
  return _applyServerReach(fallback);
}

/**
 * Promote a monitor-Online snapshot to Offline when the server is known
 * unreachable. The monitor's own Offline always wins (no demotion path).
 */
function _applyServerReach(snap) {
  if (snap && snap.status !== 'offline' && _isServerUnreachable()) {
    snap.status = 'offline';
    snap.label = 'Offline';
  }
  return snap;
}

/**
 * Should the footer network badge be on screen? The Network plugin owns the
 * badge normally, but Offline is a system status the bottom bar must always
 * state — a disabled plugin may hide the popover chrome's online/degraded
 * LED, never the fact that the app cannot reach its server.
 */
function _footerNetVisible() {
  return _isNetworkPluginEnabled() || _netSnapshot().status === 'offline';
}

/**
 * Pending/failed sync counts — module level because BOTH the network surface
 * markup (rendered in the topbar brand) and its live painter read them.
 */
function _queueSnapshot() {
  try {
    const q = window.OfflineQueueService;
    return { count: q && typeof q.getPendingCount === 'function' ? q.getPendingCount() : 0 };
  } catch (_) { return { count: 0 }; }
}
function _netSyncText(count) {
  if (count) return resolveText('shell.network.syncPending', '{n} pending', { n: count });
  return resolveText('shell.network.syncUpToDate', 'Up to date');
}
function _netOpenSyncLabel() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var translated = window.globalT('shell.network.openSyncActivity');
      if (translated && translated !== 'shell.network.openSyncActivity') return translated;
    }
  } catch (_) { /* best-effort */ }
  return 'View sync activity';
}
function _netFailedSyncText(failed) {
  if (!failed) return '';
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var translated = window.globalT('shell.network.failedSyncText');
      if (translated && translated !== 'shell.network.failedSyncText') {
        return String(translated).split('{n}').join(String(failed));
      }
    }
  } catch (_) { /* best-effort */ }
  return failed + ' failed — retry pending';
}

/**
 * The network status control — ONE surface, rendered into the TOPBAR brand.
 * The status dot used to be a separate footer button that printed "Online";
 * the brand now owns it (user request 2026-11: "combine [the status dot] and
 * [the brand] ... if network plugin is on we show the green dot and we make
 * the Trip DIALED label tappable ... if offline then we do show it and a red
 * dot"). The label is the trigger; the LED carries online, and offline /
 * degraded keep their word so the state is never colour-only.
 *
 * The popover is emitted here but resolves through `document.getElementById`
 * because the live painter opens it moved to document.body (the topbar is
 * `overflow: hidden`), exactly like the footer version it replaces.
 */
function _netSurfaceHtml() {
  const net = _netSnapshot();
  const netT = function (key, fallback) {
    try {
      if (window.globalT && typeof window.globalT === 'function') {
        const localized = window.globalT(key);
        if (localized && localized !== key) return localized;
      }
    } catch (_) { /* best-effort */ }
    return fallback;
  };
  const esc = function (value) {
    return String(value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  const safeNetAria = esc(netT('shell.network.aria', 'Network status'));
  const safeNetLabel = esc(_netStatusT(net.label));
  const safeNetTitle = esc(netT('shell.network.title', 'Network status'));
  const safeNetSpeedLabel = esc(netT('shell.network.speed', 'Connection speed'));
  const safeNetDbLabel = esc(netT('shell.network.db', 'Database'));
  const safeNetErrorLabel = esc(netT('shell.network.lastError', 'Last error'));
  const safeNetSyncLabel = esc(netT('shell.network.sync', 'Pending sync'));
  const safeNetFailedSyncsLabel = esc(netT('shell.network.failedSyncs', 'Failed syncs'));
  const safeNetOpenSyncLabel = esc(netT('shell.network.openSyncActivity', 'View sync activity'));
  const safeNetModeLabel = esc(netT('shell.network.mode', 'Network mode'));
  const safeNetModeAllLabel = esc(netT('shell.network.modeAll', 'WiFi + Data'));
  const safeNetModeWifiLabel = esc(netT('shell.network.modeWifi', 'WiFi only'));
  const safeNetModeOfflineLabel = esc(netT('shell.network.modeOffline', 'Flight mode'));
  const safeNetConfigureLabel = esc(netT('shell.network.configure', 'Configure network'));
  const safeNetCachedLabel = esc(netT('preferences.offlineCache.title', 'Cached data'));
  const pendingSync = _queueSnapshot().count;
  const ico = (name) => {
    const b = 'class="ul-ico-svg footer-net-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
    const p = {
      wifi: '<path d="M5 9a10 10 0 0 1 14 0"></path><path d="M8.5 12.5a5 5 0 0 1 7 0"></path><path d="M12 16h.01"></path>',
      mobile: '<rect x="8" y="3" width="8" height="18" rx="2"></rect><path d="M11 18h2"></path>',
      plane: '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"></path>',
      gear: '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1 1 0 0 0 .2 1.1l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1 1 0 0 0-1.1-.2 1 1 0 0 0-.6.9V20a2 2 0 0 1-4 0v-.1a1 1 0 0 0-.7-.9 1 1 0 0 0-1.1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1 1 0 0 0 .2-1.1 1 1 0 0 0-.9-.6H4a2 2 0 0 1 0-4h.1a1 1 0 0 0 .9-.7 1 1 0 0 0-.2-1.1l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1 1 0 0 0 1.1.2h.1a1 1 0 0 0 .6-.9V4a2 2 0 0 1 4 0v.1a1 1 0 0 0 .6.9 1 1 0 0 0 1.1-.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1 1 0 0 0-.2 1.1v.1a1 1 0 0 0 .9.6H20a2 2 0 0 1 0 4h-.1a1 1 0 0 0-.9.6z"></path>',
      cache: '<ellipse cx="12" cy="5" rx="7" ry="3"></ellipse><path d="M5 5v6c0 1.7 3.1 3 7 3s7-1.3 7-3V5"></path><path d="M5 11v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"></path>'
    };
    return `<svg ${b}>${p[name] || ''}</svg>`;
  };
  const gpsEff = (typeof _gpsEffective === 'function') ? _gpsEffective() : { status: 'off', mock: false };
  const gpsDotStatus = gpsEff.mock ? 'degraded'
    : (gpsEff.status === 'connected' ? 'online'
      : (gpsEff.status === 'searching' ? 'degraded'
        : (gpsEff.status === 'off' ? 'off' : 'offline')));
  const gpsLabel = gpsEff.mock ? 'GPS MOCK' : 'GPS';
  return `
        <span class="footer-net" id="footer-net">
          <button type="button" class="topbar-status-dot" id="footer-status-dot" data-status="${net.status}"
            aria-haspopup="true" aria-expanded="false" aria-controls="footer-net-popover" aria-label="${safeNetAria}"
            data-i18n-aria-label="shell.network.aria">
            <span class="topbar-brand-text">TRIP DIALED</span>
            <span class="topbar-status-dot-led" aria-hidden="true"></span>
            <span class="topbar-status-dot-label">${safeNetLabel}</span>
          </button>
          <div class="footer-net-popover" id="footer-net-popover" role="dialog" aria-label="${safeNetAria}" hidden="">
            <div class="footer-net-pop-head">
              <span class="footer-net-pop-title" data-i18n="shell.network.title">${safeNetTitle}</span>
              <span class="footer-net-pop-state" data-net-state="">${safeNetLabel}</span>
            </div>
            <dl class="footer-net-pop-grid">
              <dt data-i18n="shell.network.speed">${safeNetSpeedLabel}</dt>
              <dd data-net-speed="">—</dd>
              <dt data-i18n="shell.network.db">${safeNetDbLabel}</dt>
              <dd data-net-db="">—</dd>
              <dt data-i18n="shell.network.lastError">${safeNetErrorLabel}</dt>
              <dd data-net-error="">${esc(net.lastError ? net.lastError.message : '—')}</dd>
              <dt data-i18n="shell.network.sync">${safeNetSyncLabel}</dt>
              <dd data-net-sync="">${_netSyncText(pendingSync)}</dd>
              <dt data-net-failed-label="" data-i18n="shell.network.failedSyncs" hidden>${safeNetFailedSyncsLabel}</dt>
              <dd data-net-failed-sync="" hidden>
                <button type="button" class="footer-net-failed-btn" data-net-failed-open="true"
                  aria-label="${safeNetOpenSyncLabel}" title="${safeNetOpenSyncLabel}">
                  <span data-net-failed-text></span>
                  <span class="footer-net-failed-chevron" aria-hidden="true">›</span>
                </button>
              </dd>
            </dl>
            <div class="footer-net-mode">
              <span class="footer-net-mode-label" data-i18n="shell.network.mode">${safeNetModeLabel}</span>
              <div class="footer-net-mode-seg" role="group" aria-label="${safeNetModeLabel}">
                <button type="button" class="footer-net-mode-btn" data-net-mode="all" aria-pressed="true">
                  <span class="footer-net-mode-ico" aria-hidden="true">${ico('wifi')}<span class="footer-net-mode-plus">+</span>${ico('mobile')}</span>
                  <span data-i18n="shell.network.modeAll">${safeNetModeAllLabel}</span>
                </button>
                <button type="button" class="footer-net-mode-btn" data-net-mode="wifi" aria-pressed="false">
                  <span class="footer-net-mode-ico" aria-hidden="true">${ico('wifi')}</span>
                  <span data-i18n="shell.network.modeWifi">${safeNetModeWifiLabel}</span>
                </button>
                <button type="button" class="footer-net-mode-btn" data-net-mode="offline" aria-pressed="false">
                  <span class="footer-net-mode-ico" aria-hidden="true">${ico('plane')}</span>
                  <span data-i18n="shell.network.modeOffline">${safeNetModeOfflineLabel}</span>
                </button>
              </div>
            </div>
            <div class="footer-net-actions">
              <button type="button" class="footer-net-config" data-net-config="true"
                aria-label="${safeNetConfigureLabel}"
                data-i18n-aria-label="shell.network.configure">
                <span class="footer-net-action-ico" aria-hidden="true">${ico('gear')}</span>
                <span data-i18n="shell.network.configure">${safeNetConfigureLabel}</span>
              </button>
              <button type="button" class="footer-net-config footer-net-cache" data-net-cached="true"
                aria-label="${safeNetCachedLabel}" title="${safeNetCachedLabel}">
                <span class="footer-net-action-ico" aria-hidden="true">${ico('cache')}</span>
                <span>${safeNetCachedLabel}</span>
              </button>
            </div>
            <div class="footer-net-gps" id="footer-gps-popover">
            <div class="footer-net-pop-head">
              <span class="footer-net-pop-title">GPS</span>

              <span class="footer-gps-head-right">

                <span class="footer-net-pop-state" data-gps-state="">${esc(netT('shell.gps.off', 'Off'))}</span>
                      <button type="button" class="topbar-status-dot topbar-gps-pill" id="footer-gps-pill" data-status="${gpsDotStatus}" aria-expanded="false" aria-controls="footer-gps-body" aria-label="${esc(netT('shell.gps.aria', 'GPS status'))}" title="${esc(netT('shell.gps.aria', 'GPS status'))}">
                      <span class="topbar-status-dot-led" aria-hidden="true"></span>
                      <span class="topbar-status-dot-label">${esc(gpsLabel)}</span>
                      </button>

              </span>
            </div>
              <div class="footer-gps-body" id="footer-gps-body" data-gps-body hidden>
            <div class="footer-gps-live" role="group" aria-label="${esc(netT('shell.gps.movement', 'Movement'))}">
              <div class="footer-gps-live-cell">
                <span class="footer-gps-k">${esc(netT('shell.gps.pace', 'Pace'))}</span>
                <span class="footer-gps-v" data-gps-pace="">—</span>
              </div>
              <div class="footer-gps-live-cell">
                <span class="footer-gps-k">${esc(netT('shell.gps.recorded', 'Recorded'))}</span>
                <span class="footer-gps-v" data-gps-track="">—</span>
              </div>
            </div>
            <dl class="footer-net-pop-grid">
              <dt>${esc(netT('shell.gps.statusLabel', 'Status'))}</dt>
              <dd data-gps-status-text="">${esc(netT('shell.gps.off', 'Off'))}</dd>
              <dt>${esc(netT('shell.gps.accuracy', 'Accuracy'))}</dt>
              <dd data-gps-acc="">—</dd>
              <dt>${esc(netT('shell.gps.lastUpdate', 'Last update'))}</dt>
              <dd data-gps-last="">—</dd>
              <dt>${esc(netT('shell.gps.lastLocation', 'Last location'))}</dt>
              <dd data-gps-coords="">—</dd>
            </dl>
            <p class="footer-gps-desc" data-gps-desc="">${esc(netT('shell.gps.desc', 'Used to show your position and movement on the map.'))}</p>
            <div class="footer-net-actions footer-gps-actions">
              <button type="button" class="footer-net-config" data-gps-action="toggle" aria-label="${esc(netT('shell.gps.enable', 'Enable GPS'))}">
                <span data-gps-action-label="">${esc(netT('shell.gps.enable', 'Enable GPS'))}</span>
              </button>
              <button type="button" class="footer-net-config" data-gps-action="export-gpx" aria-label="${esc(netT('shell.gps.exportGpx', 'Export GPX trail'))}">
                <span data-gps-export-label="">${esc(netT('shell.gps.exportGpx', 'Export GPX trail'))}</span>
              </button>
            </div>
            <details class="footer-gps-dev" data-gps-dev-tools=""${_isDevUser() ? '' : ' hidden'}>
              <summary class="footer-gps-dev-sum">\
                <svg class="footer-gps-dev-chev" viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"></path></svg>\
                <span>${esc(netT('shell.gps.devTools', 'Developer tools'))}</span>\
              </summary>
              <div class="footer-net-mode">
                <span class="footer-net-mode-label">${esc(netT('shell.gps.mockSource', 'Location source'))}</span>
                <div class="footer-net-mode-seg" role="group" aria-label="${esc(netT('shell.gps.mockSource', 'Location source'))}">
                  <button type="button" class="footer-net-mode-btn" data-gps-mock="off" aria-pressed="true"><span>${esc(netT('shell.gps.device', 'Device'))}</span></button>
                  <button type="button" class="footer-net-mode-btn" data-gps-mock="on" aria-pressed="false"><span>Mock</span></button>
                </div>
              </div>
              <div class="footer-net-mode" data-gps-move-wrap="" hidden>
                <span class="footer-net-mode-label">${esc(netT('shell.gps.simulate', 'Simulate movement'))}</span>
                <div class="footer-net-mode-seg" role="group" aria-label="${esc(netT('shell.gps.simulate', 'Simulate movement'))}">
                  <button type="button" class="footer-net-mode-btn is-active" data-gps-move="none" aria-pressed="true" title="${esc(netT('shell.gps.move.none', 'None'))}">
                    <svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8"></circle><path d="M8 12h8"></path></svg>
                    <span>${esc(netT('shell.gps.move.none', 'None'))}</span>
                  </button>
                  <button type="button" class="footer-net-mode-btn" data-gps-move="walk" aria-pressed="false" title="${esc(netT('shell.gps.move.walk', 'Walk'))}">
                    <svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="13" cy="4" r="1.5"></circle><path d="M10 20l2-5 2 2 1 3"></path><path d="M12 15l-2-3 2-3 3 2"></path></svg>
                    <span>${esc(netT('shell.gps.move.walk', 'Walk'))}</span>
                  </button>
                  <button type="button" class="footer-net-mode-btn" data-gps-move="run" aria-pressed="false" title="${esc(netT('shell.gps.move.run', 'Run'))}">
                    <svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="14" cy="4" r="1.5"></circle><path d="M6 19l3-4 3 1 3-3"></path><path d="M9 15l1-4 4 1 2-2"></path></svg>
                    <span>${esc(netT('shell.gps.move.run', 'Run'))}</span>
                  </button>
                  <button type="button" class="footer-net-mode-btn" data-gps-move="cycle" aria-pressed="false" title="${esc(netT('shell.gps.move.cycle', 'Cycle'))}">
                    <svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="17" r="3"></circle><circle cx="18" cy="17" r="3"></circle><path d="M6 17l4-8h4l2 4h2"></path><path d="M10 9l2 8"></path></svg>
                    <span>${esc(netT('shell.gps.move.cycle', 'Cycle'))}</span>
                  </button>
                </div>
              </div>
              <div class="footer-gps-dev-grid">
                <label class="footer-gps-field">
                  <span>${esc(netT('shell.gps.lat', 'Lat'))}</span>
                  <input class="footer-gps-input" type="number" step="any" data-gps-input="lat" placeholder="${esc(netT('shell.gps.lat', 'Lat'))}" />
                </label>
                <label class="footer-gps-field">
                  <span>${esc(netT('shell.gps.lon', 'Lon'))}</span>
                  <input class="footer-gps-input" type="number" step="any" data-gps-input="lon" placeholder="${esc(netT('shell.gps.lon', 'Lon'))}" />
                </label>
              </div>
              <div class="footer-net-actions footer-gps-actions">
                <button type="button" class="footer-net-config" data-gps-apply="true" aria-label="${esc(netT('shell.gps.applyMock', 'Apply mock location'))}"><span>${esc(netT('shell.gps.apply', 'Apply'))}</span></button>
                <button type="button" class="footer-net-config" data-gps-clear="true" aria-label="${esc(netT('shell.gps.clearMock', 'Clear mock GPS'))}"><span>${esc(netT('shell.gps.clear', 'Clear'))}</span></button>
              </div>
            </details>
              </div>
            </div>
          </div>
        </span>`;
}

/** Localized network-state label (Online/Offline/Degraded) — used by both
 *  the footer render (paint-time) and the live _updateNet refresh path so
 *  the dot + popover stay translated when the connection state flips.
 *  Resolves via the shell bridge when available, English otherwise. */
function _netStatusT(raw) {
  var key = raw === 'Offline' ? 'shell.network.offline'
    : raw === 'Degraded' ? 'shell.network.degraded'
    : raw === 'Online' ? 'shell.network.online'
    : '';
  if (!key) return raw;
  try {
    if (typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* best-effort */ }
  return resolveText(key, raw);
}

/**
 * Humanize the raw Network Information API effectiveType for display
 * ('4g' → '4G', 'slow-2g' → '2G slow'). Keeps the popover readable for
 * non-technical users; unknown/empty values fall through unchanged (the
 * caller renders the em-dash placeholder).
 */
function _humanizeEffectiveType(et) {
  if (typeof et !== 'string' || !et) return '';
  var map = {
    'slow-2g': '2G slow',
    '2g': '2G',
    '3g': '3G',
    '4g': '4G'
  };
  return map[et.toLowerCase()] || et;
}

/**
 * Topbar mount: brand on the left, mode badge in the center, status
 * dot on the right. All three zones are read-only (no interactive
 * elements) — the 28px chrome strip has no room for 44×44px touch
 * targets per AGENTS.md §6.2 / WCAG 2.5.5.
 */
// Guard flag for the reactive notification-badge subscription (Phase 1 of
// reactive badge system). Module-scoped so repeated globalMountTopbar()
// calls (defensive re-mounts, tests) never stack duplicate bus listeners.
var _notifBadgeBusWired = false;

// ── The navigation slot's observer ────────────────────────────────────────
// The slot is the SHELL's; its content belongs to the mounted surface, which
// moves a live node in and takes it away again. What the shell must know is
// only "is the slot in use", because that decides whether the app mark keeps
// its width (Topbar.html: `#shell-topbar.has-crumbs`). A read on `hidden` +
// child count covers every way it changes — a view filling it, a view clearing
// it, a view replacing another's control — without either side calling the
// other. `:has()` would say this in one CSS line, but the project floors at
// Chrome 90 and `:has()` lands in 105.
var _topbarCrumbObs = null;
var _topbarCrumbRoot = null;

function _syncTopbarCrumbState() {
  try {
    var bar = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('shell-topbar') : null;
    if (!bar || !bar.classList) return;
    var slot = document.getElementById('topbar-crumbs');
    var filled = !!(slot && slot.hidden === false && slot.children && slot.children.length > 0);
    if (filled) bar.classList.add('has-crumbs');
    else bar.classList.remove('has-crumbs');
  } catch (_) { /* presentation only */ }
}

function _observeTopbarCrumbs(container) {
  var slot = container && typeof container.querySelector === 'function'
    ? container.querySelector('#topbar-crumbs') : null;
  if (!slot) return;
  if (_topbarCrumbRoot !== slot) {
    // One observer per slot NODE: a defensive re-mount replaces the markup, and
    // an observer bound to the old slot would watch a detached element forever.
    try { if (_topbarCrumbObs && typeof _topbarCrumbObs.disconnect === 'function') _topbarCrumbObs.disconnect(); } catch (_) {}
    _topbarCrumbObs = null;
    if (typeof MutationObserver === 'function') {
      try {
        _topbarCrumbObs = new MutationObserver(function () { _syncTopbarCrumbState(); });
        _topbarCrumbObs.observe(slot, { childList: true, attributes: true, attributeFilter: ['hidden'] });
      } catch (_) { _topbarCrumbObs = null; }
    }
    _topbarCrumbRoot = slot;
  }
  _syncTopbarCrumbState();
}

function globalMountTopbar(container) {
  if (!container) return;
  container.innerHTML = `
    <div class="topbar-inner">
      <div class="topbar-left">
        <span class="topbar-brand" id="topbar-brand">
          <span class="topbar-brand-icon" aria-hidden="true"><img class="topbar-brand-logo" src="assets/logo.svg" alt="" draggable="false"></span>
          ${_netSurfaceHtml()}
        </span>
      </div>
      <!--
        Navigation slot. The mounted surface PARKS its own way out here
        instead of spending a second row under the chrome on it: the Active
        Trip moves its whole .at-canvas-head (two back badges + "Current
        Trip") in, and the Trip Designer moves its #td-btn-back in. The
        topbar owns the slot — its place, height and gap — and the view owns
        the content, so a repaint of this template (weather, network, avatar)
        never deletes a view's wiring: the view MOVES its live node, it does
        not ask the topbar to re-create it. Empty and hidden until a view
        fills it; the view also clears it when it leaves. Both surfaces move
        their WHOLE head in (the Trip Designer its .canvas-head, journey band
        included). Styles live in Topbar.html (.topbar-crumbs), and while the
        slot is in use, the has-crumbs class drops the app mark.
      -->
      <div class="topbar-crumbs" id="topbar-crumbs" hidden></div>
      <div class="topbar-right">
        <button type="button" class="topbar-notif-badge" id="topbar-notifications" title="${_topbarT('shell.topbar.notifications', 'Notifications')}" aria-label="${_topbarT('shell.topbar.notifications', 'Notifications')}" style="display:none">
          <span class="topbar-notif-bell" aria-hidden="true"><svg class="topbar-notif-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"></path><path d="M10.3 21a2 2 0 0 0 3.4 0"></path></svg></span>
          <span class="topbar-notif-counter notif-counter-hidden" id="topbar-notif-counter" aria-hidden="true">0</span>
        </button>
         <button type="button" class="topbar-weather-pill" id="topbar-weather" title="${_topbarT('shell.topbar.viewWeather', 'View weather details')}" aria-label="${_topbarT('shell.topbar.weatherNow', 'Current weather')}" hidden>
           <span class="tw-temp-ico" aria-hidden="true">${TOPBAR_WEATHER_EMOJI_DEFAULT}</span>
           <span id="tw-temp">—°</span>
         </button>

         <button type="button" class="topbar-loc-hint" id="topbar-location-hint" title="${_topbarT('shell.topbar.changeDefaultLocationHint', 'Update your home base')}" aria-label="${_topbarT('shell.topbar.changeDefaultLocationHint', 'Update your home base')}" hidden style="display:none">
           <span class="topbar-loc-hint-text" data-i18n="shell.topbar.changeDefaultLocationCta">Set your location</span>
           <span class="topbar-loc-hint-arrow" aria-hidden="true">→</span>
         </button>
         <button type="button" class="topbar-loc-badge" id="topbar-location" title="${_topbarT('shell.topbar.setHomeBase', 'Set home base')}" aria-label="${_topbarT('shell.topbar.setHomeBase', 'Set home base')}" style="display:none">
           <span class="topbar-loc-pin" aria-hidden="true">${(window.UL_ICONS && window.UL_ICONS.svgPin) || window.UL_ICONS.pin || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg>'}</span>
           <span class="topbar-loc-prefix" data-i18n="shell.topbar.homeBasePrefix">Home base</span>
           <span class="topbar-loc-name" data-bind="topbar-loc-name" data-i18n="shell.topbar.location">Location</span>
           <span class="topbar-loc-edit" aria-hidden="true"><svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg></span>
         </button>
        <!-- Sync status merged into #topbar-weather pill -->
        <span class="topbar-user-pill" id="topbar-user" title="${_topbarT('shell.topbar.userProfile', 'User profile')}">
          <span class="topbar-user-avatar" aria-hidden="true"><span class="topbar-user-avatar-initial">?</span></span>
          <span class="topbar-user-name">User</span>
        </span>
      </div>
    </div>
  `;

  // The brand steps aside while a surface fills the navigation slot (one row
  // of chrome, and the app mark stops earning its width next to a strip that
  // names the surface itself). Observed here, in the slot's OWNER, so no view
  // has to know the topbar's classes.
  try { _observeTopbarCrumbs(container); } catch (_) { /* presentation only */ }

  // The markup starts hidden to avoid a flash before plugin state is known.
  // Resolve it immediately after mount so an enabled plugin is not left
  // invisible when the observer evaluated before the topbar existed.
  try {
    _setTopbarNotificationVisibility(
      container.querySelector('#topbar-notifications'),
      _isNotificationsPluginEnabled()
    );
  } catch (_) { /* best-effort */ }

  // Set initial body tier class based on current state
  if (typeof window.globalApplyTierClasses === 'function') {
    window.globalApplyTierClasses();
  }

  // --- D.1 PR-N: Populate topbar data from real sources ---
  // Sunrise + sunset: compute from lat/lon using NOAA solar calculator.
  // Temperature + synced: populated when weather data becomes available
  // via globalRefreshTopbarData().
  // A.1 fix — localStorage key unification. EVERY setter in the codebase
  // (Phase 104 PR-N location prompt, MapView select, TripDesignerView
  // location validator, ModalsController handlers, DialogSavedLocation,
  // Login onboarding, FloatingWeatherWidget) writes to the canonical
  // `user_location_coords` + `user_location_name` pair. The topbar was the
  // only consumer to read the orphan `td_home_location` key, so the sun
  // + location chips stayed stuck at `--:--`/fallback forever for real
  // users. Read canonical first, fall back to legacy for cached users.
  // Weather pill state — no-API-key / no-location CTA states or the live
  // sunrise/sunset pill (computed locally, no API required). The state
  // renderer owns the pill's content + visibility on every mount.
  try {
    _renderTopbarWeatherState(container);
  } catch (_) { /* swallow */ }

  // Generic location-change subscription: refresh the topbar location chip
  // + sunrise/sunset chips when any writer calls globalLocationStore.setHomeLocation
  // or when another tab writes the canonical localStorage keys.
  try {
    var _topbarLocUnsub = function() {};
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _topbarLocUnsub = window.globalLocationStore.onChange(function(payload) {
        if (!container || !container.parentNode) { _topbarLocUnsub(); return; }
        var home = payload && payload.coords ? payload : _resolveHomeCoords();
        var lat = (home && typeof home.lat === 'number') ? home.lat : null;
        var lon = (home && typeof home.lon === 'number') ? home.lon : null;
        if (lat != null && lon != null) {
          // Re-evaluate the pill state (may flip CTA → live now that a
          // location exists).
          try { _renderTopbarWeatherState(container); } catch (_) {}
        }
        var locEl = container.querySelector('#topbar-location');
        if (locEl) {
          locEl.style.display = '';
          var span = locEl.querySelector('[data-bind="topbar-loc-name"]');
          let loc = '';
          let hasRealName = false;
          var homedLoc = null;
          try {
            homedLoc = typeof home === 'object' && home ? home : _resolveHomeCoords();
            // Normalize payload shapes (coords/name vs lat/lon/name).
            if (homedLoc && homedLoc.coords && typeof homedLoc.coords.lat === 'number') {
              homedLoc = { lat: homedLoc.coords.lat, lon: homedLoc.coords.lon, name: homedLoc.name || '' };
            }
            if (homedLoc && homedLoc.name && !_isCoordLikeName(homedLoc.name)) { loc = homedLoc.name; hasRealName = true; }
            else if (homedLoc && typeof homedLoc.lat === 'number' && typeof homedLoc.lon === 'number') {
              // Coordinates without a real place name (GPS detection / raw
              // coord entry): the badge reads the home's NAME, or the localized
              // "Home base" when it has none, instead of the raw pair (user
              // request: "better to show just My Location or
              // Home base here").
              loc = _topbarT('location.homeBase', 'Home base');
            }
          } catch (_) {}
          if (loc) {
            locEl.setAttribute('data-td-loc-set', 'true');
            locEl.setAttribute('data-td-loc-name', loc);
            locEl.classList.remove('loc-unset');
            if (span) {
              // Drop the data-i18n hook so the i18n walker never overwrites
              // the real place name with the generic "Location" label
              // (user request: "just show the location name when set").
              span.removeAttribute('data-i18n');
              // When there is no real place name (GPS / raw coords) the
              // fallback reads "Home base" — the same word as the prefix
              // above, so showing both says "Home base" twice. Show the
              // prefix only in that case (user request: "just say HOME
              // BASE once").
              if (hasRealName) {
                span.style.display = '';
                span.textContent = loc;
                locEl.classList.remove('loc-homebase-only');
              } else {
                span.style.display = 'none';
                span.textContent = '';
                locEl.classList.add('loc-homebase-only');
              }
            }
            locEl.setAttribute('title', _topbarT('shell.topbar.homeBaseTitle', 'Home base: {loc}. Change home base').replace('{loc}', loc));
            locEl.setAttribute('aria-label', _topbarT('shell.topbar.homeBaseTitle', 'Home base: {loc}. Change home base').replace('{loc}', loc));
          } else {
            locEl.setAttribute('data-td-loc-set', 'false');
            locEl.removeAttribute('data-td-loc-name');
            locEl.classList.add('loc-unset');
            locEl.classList.remove('loc-homebase-only');
            if (span) {
              span.setAttribute('data-i18n', 'shell.topbar.location');
              span.style.display = '';
              span.textContent = _topbarT('shell.topbar.location', 'Location');
            }
            locEl.setAttribute('title', _topbarT('shell.topbar.noHomeBase', 'No home base set. Set your location'));
            locEl.setAttribute('aria-label', _topbarT('shell.topbar.noHomeBase', 'No home base set. Set your location'));
          }
          try { _updateTopbarLocationHint(container, homedLoc || _resolveHomeCoords()); } catch (_) {}
        }
      });
    }
  } catch (_) { /* best-effort */ }
  try {
    // Location badge — clickable topbar chip that opens the set-location
    // panel. Shows the resolved home base name (or coordinates), plus the
    // temperature when weather data is available. Falls back to a
    // "Set home base" call-to-action when no location is configured.
      const locEl = container.querySelector('#topbar-location');
      if (locEl) {
        // Location badge is always shown — it is the home-base entry point
        // (opens the set-location panel) and is independent of the IP
        // Geolocation plugin, which only powers auto-detection.
        _setTopbarLocationVisibility(locEl, true);
        locEl.style.display = '';
        const span = locEl.querySelector('[data-bind="topbar-loc-name"]');
        let loc = '';
        let hasRealName = false;
        try {
          var homedLoc = _resolveHomeCoords();
          if (homedLoc && homedLoc.name && !_isCoordLikeName(homedLoc.name)) {
            loc = homedLoc.name;
            hasRealName = true;
          } else if (homedLoc && typeof homedLoc.lat === 'number' && typeof homedLoc.lon === 'number') {
            // No human-readable name → the badge reads "Home base" (user
            // request: GPS-detected / raw-coordinate home base should not
            // show the raw pair "38.9, -3.9").
            loc = _topbarT('location.homeBase', 'Home base');
          }
        } catch (_) { /* best-effort */ }

        // If a human-readable place name is present, never also show raw
        // lat/lon. Some setters persist the name as "City, Country · 48.21,
        // 16.37" (or with °N/°E) — strip any trailing coordinate suffix so
        // the badge reads "📍 City, Country" cleanly.
        try {
          loc = String(loc).trim();
          if (hasRealName) {
            const coordSuffix = /\s*[·|,\-]?\s*-?\d{1,3}(?:\.\d+)?\s*°?\s*[NSns]?\s*[,·]?\s*-?\d{1,3}(?:\.\d+)?\s*°?\s*[EWew]?\s*$/;
            const hasLetters = /[A-Za-z\u00C0-\u024F]/.test(loc);
            if (hasLetters) {
              const stripped = loc.replace(coordSuffix, '').replace(/[·,\s]+$/, '').trim();
              if (stripped && /[A-Za-z\u00C0-\u024F]/.test(stripped)) loc = stripped;
            }
          }
        } catch (_) { /* best-effort */ }

      // Location badge shows ONLY the place name (city, country). Weather
      // temperature + sunrise/sunset live in the dedicated
      // #topbar-weather pill, and mirroring them onto
      // the badge made the label noisy.
      if (loc) {
        locEl.setAttribute('data-td-loc-set', 'true');
        locEl.setAttribute('data-td-loc-name', loc);
        locEl.classList.remove('loc-unset');
        if (span) {
          // Drop the data-i18n hook so the walker keeps the real name
          // (user request: show the location name when set).
          span.removeAttribute('data-i18n');
          // No real place name → fallback "Home base" duplicates the
          // prefix above; show the prefix only (user request: "just say
          // HOME BASE once").
          if (hasRealName) {
            span.style.display = '';
            span.textContent = loc;
            locEl.classList.remove('loc-homebase-only');
          } else {
            span.style.display = 'none';
            span.textContent = '';
            locEl.classList.add('loc-homebase-only');
          }
        }
        locEl.setAttribute('title', _topbarT('shell.topbar.homeBaseTitle', 'Home base: {loc}. Change home base').replace('{loc}', loc));
        locEl.setAttribute('aria-label', _topbarT('shell.topbar.homeBaseTitle', 'Home base: {loc}. Change home base').replace('{loc}', loc));
      } else {
        locEl.setAttribute('data-td-loc-set', 'false');
        locEl.removeAttribute('data-td-loc-name');
        locEl.classList.add('loc-unset');
        if (span) {
          span.setAttribute('data-i18n', 'shell.topbar.location');
          span.textContent = _topbarT('shell.topbar.location', 'Location');
        }
        locEl.setAttribute('title', _topbarT('shell.topbar.noHomeBase', 'No home base set. Set your location'));
        locEl.setAttribute('aria-label', _topbarT('shell.topbar.noHomeBase', 'No home base set. Set your location'));
      }
      try { _updateTopbarLocationHint(container, homedLoc); } catch (_) {}

      // Wire the click → open the set-location panel. Idempotent.
      try {
        if (locEl.getAttribute('data-td-loc-wired') !== 'true') {
          const _openSetLocation = function () {
            // Tapping the home-base badge asks the same question as tapping
            // the nudge, so it retires the nudge too (user request: the hint
            // is a new-user nudge and must be gone once the user acts on it).
            _dismissTopbarDefaultLocationHint(container);
            try {
              if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
                window.globalRightInspector.mountPanel('set-location');
                return;
              }
            } catch (_) { /* fall through */ }
            // Legacy fallback: open the rail sheet directly if present.
            try {
              const sheet = document.getElementById('sheet-set-location');
              if (sheet) { sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); }
            } catch (_) { /* best-effort */ }
          };
          locEl.addEventListener('click', _openSetLocation);
          locEl.addEventListener('keydown', function (ev) {
            if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
            ev.preventDefault();
            _openSetLocation();
          });
          locEl.setAttribute('data-td-loc-wired', 'true');
        }
        var hintEl = container.querySelector('#topbar-location-hint');
        if (hintEl && hintEl.getAttribute('data-td-loc-hint-wired') !== 'true') {
          var _openSetLocationFromHint = function () {
            _dismissTopbarDefaultLocationHint(container);
            try {
              if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
                window.globalRightInspector.mountPanel('set-location');
                return;
              }
            } catch (_) { /* fall through */ }
            try {
              const sheet = document.getElementById('sheet-set-location');
              if (sheet) { sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); }
            } catch (_) { /* best-effort */ }
          };
          hintEl.addEventListener('click', _openSetLocationFromHint);
          hintEl.addEventListener('keydown', function (ev) {
            if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
            ev.preventDefault();
            _openSetLocationFromHint();
          });
          hintEl.setAttribute('data-td-loc-hint-wired', 'true');
        }
      } catch (_) { /* best-effort */ }
    }
  } catch (_) { /* swallow */ }
  // ── Weather pill — state-aware click target ─────────────────────────
  // The pill is a single button whose action follows its current state
  // (evaluated at click time so a change is always honored):
  //   no location   → set-location panel
  //   no API key    → Preferences → API keys → OpenWeather config
  //   location + key → Forecast Detail full panel (ForecastFullWidget) —
  //   same surface the dashboard Forecast widget opens. The legacy
  //   cfw-panel (TodayWeatherFull / WeatherPanel) is retired (user
  //   request); panel id 'weather' now resolves to ForecastFull.
  try {
    var weatherBtn = container.querySelector('#topbar-weather');
    if (weatherBtn && weatherBtn.getAttribute('data-td-weather-wired') !== 'true') {
      var _topbarWeatherAction = function () {
        var home = _resolveHomeCoords();
        var hasLoc = home && typeof home.lat === 'number' && typeof home.lon === 'number';
        try {
          if (!hasLoc && window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('set-location');
            return;
          }
        } catch (_) { /* fall through */ }
        if (hasLoc && !_hasWeatherApiKey()) {
          _openWeatherApiKeyConfig();
          return;
        }
        try {
          // Location + key → the modern Forecast Detail surface. Prefer the
          // shared full-open route (ForecastFull via the WidgetRegistry, the
          // same panel the dashboard Forecast widget's card opens), then fall
          // back to panel 'weather' (registered as a ForecastFull adapter
          // since the legacy cfw-panel retirement).
          if (typeof window.globalOpenWidgetFullPanel === 'function') {
            try { if (window.globalOpenWidgetFullPanel('Forecast')) return; } catch (_) { /* fall through */ }
          }
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('weather');
            return;
          }
        } catch (_) { /* fall through */ }
      };
      weatherBtn.addEventListener('click', _topbarWeatherAction);
      weatherBtn.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        ev.preventDefault();
        _topbarWeatherAction();
      });
      weatherBtn.setAttribute('data-td-weather-wired', 'true');
      // Public refresh hook — call after API-key saves so the pill can
      // flip out of the "Add weather key" CTA into the live state.
      TripDialed.register('globalRefreshTopbarWeatherState', function () {
        try {
          var _tpEl = document.getElementById('shell-topbar');
          if (_tpEl) _renderTopbarWeatherState(_tpEl);
        } catch (_) { /* best-effort */ }
      });
    }
  } catch (_) { /* best-effort */ }

  // ── Mock scenario selector — persisted dropdown for dev/test weather data ──
  // DEV offline simulator (user request): the "📵 Offline" scenario in the
  // mock selector simulates NO internet connection so the offline-mode UX
  // (banner, footer dot, cachedRpc stale fallback) can be tested without
  // toggling the device's network. It rejects every fetch (so /api RPCs fail
  // and cachedRpc serves last-known data) and forces ConnectionMonitor to
  // report `offline` so the shell chrome reacts exactly like a real drop.
  // Page-lifetime only: a reload naturally resets it (like a real reconnect).
  var _offlineSimActive = false;
  var _offlineSimOrigFetch = null;
  function _setOfflineSim(active) {
    if (active === _offlineSimActive) return;
    _offlineSimActive = active;
    try {
      if (active) {
        if (typeof window !== 'undefined' && typeof window.fetch === 'function' && !_offlineSimOrigFetch) {
          _offlineSimOrigFetch = window.fetch;
          window.fetch = function () {
            return Promise.reject(new TypeError('Failed to fetch (offline sim)'));
          };
        }
        if (typeof window !== 'undefined' && window.ConnectionMonitor &&
            typeof window.ConnectionMonitor.setForcedStatus === 'function') {
          window.ConnectionMonitor.setForcedStatus('offline');
        }
      } else {
        if (_offlineSimOrigFetch) {
          window.fetch = _offlineSimOrigFetch;
          _offlineSimOrigFetch = null;
        }
        if (typeof window !== 'undefined' && window.ConnectionMonitor &&
            typeof window.ConnectionMonitor.setForcedStatus === 'function') {
          window.ConnectionMonitor.setForcedStatus(null);
        }
      }
    } catch (_) { /* best-effort */ }
  }

  // Native <select> width comes from the WIDEST <option> (the disabled
  // separator rows), not the chosen value — so the dev source picker sat
  // much wider than its content in the topbar-right row. Fit it to the
  // currently selected option (char-width heuristic for the 9px UI font);
  // the native dropdown still opens at full option width.
  function _fitTopbarMockSelect(sel) {
    try {
      if (!sel || typeof sel.selectedIndex !== 'number') return;
      var opt = sel.options && sel.options[sel.selectedIndex];
      var text = (opt && opt.text) || 'Live';
      // ≈6.4px per char at 9px Inter + emoji/arrow/padding allowance.
      var w = Math.round(String(text).length * 6.4) + 34;
      sel.style.width = Math.max(56, Math.min(150, w)) + 'px';
    } catch (_) { /* best-effort */ }
  }



  // D.2 PR-N — Real user identity wiring. Tries multiple sources in
  // priority order and renders the avatar image + initial letter +
  // Pro/Dev pills into the topbar user pill. Also subscribes to
  // globalUpdateUserInfo() so a cold-start load (auth resolves AFTER
  // topbar mount) re-renders with the real values without requiring
  // a page reload.
  try {
    const userPillEl = container.querySelector('#topbar-user');
    if (userPillEl) {
      _renderTopbarUserPill(userPillEl, _resolveUserIdentity());
      // Cold-start subscription: if no identity cache is populated,
      // fire globalUpdateUserInfo() and re-render on resolve.
      // IMPORTANT: verify the cached object actually HAS identity fields
      // (displayName, name, or email) — an empty `{}` or `{id: '...'}`
      // object is truthy but useless, and would skip the cold-start
      // fetch, leaving the pill stuck on 'Guest' forever.
      try {
        var cached = (typeof window.__userIdentity === 'object' && window.__userIdentity &&
          (window.__userIdentity.displayName || window.__userIdentity.name || window.__userIdentity.email))
          ? window.__userIdentity : null;
        if (!cached && typeof window.globalUpdateUserInfo === 'function') {
          try {
            const maybePromise = window.globalUpdateUserInfo();
            Promise.resolve(maybePromise).then(function () {
              try { _renderTopbarUserPill(userPillEl, _resolveUserIdentity()); } catch (_) {}
              // Re-evaluate the weather state once identity resolves so the
              // DEV-only mock scenario selector appears for dev accounts
              // that mounted before /api/auth/check populated the cache.
              try {
                var _tpElDev = document.getElementById('shell-topbar');
                if (_tpElDev && typeof _renderTopbarWeatherState === 'function') _renderTopbarWeatherState(_tpElDev);
              } catch (_) { /* best-effort */ }
            }).catch(function () { /* best-effort */ });
          } catch (_) { /* best-effort */ }
        }
      } catch (_) { /* best-effort */ }
      // UX polish — make the user pill a click target that opens the
      // ProfilePanel in the right inspector so the user can set their
      // displayName / initial instead of being stuck on "Guest" until
      // they discover the profile panel manually. The legacy
      // `globalOpenProfileModal` shared modal was REMOVED (the new
      // ProfilePanel is the canonical user-profile surface), so there is
      // no fallback — if the inspector is unavailable the pill is a
      // silent no-op rather than showing the old modal.
      try {
        var alreadyWired = userPillEl.getAttribute('data-td-profile-wired') === 'true';
        if (!alreadyWired) {
          userPillEl.setAttribute('role', 'button');
          userPillEl.setAttribute('tabindex', '0');
          userPillEl.setAttribute('title', 'Open profile');
          // Open the profile in the right inspector panel (consistent with
          // the location badge → set-location panel).
          const _openProfile = function () {
            try {
              if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
                window.globalRightInspector.mountPanel('profile');
              }
            } catch (_) { /* best-effort: don't break pill click */ }
          };
          userPillEl.addEventListener('click', _openProfile);
          userPillEl.addEventListener('keydown', function (ev) {
            if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
            ev.preventDefault();
            _openProfile();
          });
          userPillEl.setAttribute('data-td-profile-wired', 'true');
        }
      } catch (_) { /* best-effort: don't break mount if DOM odd */ }
    }
  } catch (_) { /* swallow */ }
  // ── E.1+ PR-N — Notification bell click handler ────────────────────
  // Opens the notification feed panel in the right inspector.
  // Also resets the badge counter (acknowledgement).
  try {
    var notifEl = container.querySelector('#topbar-notifications');
    if (notifEl && notifEl.getAttribute('data-td-notif-wired') !== 'true') {
      var _openNotifPanel = function () {
        try {
          if (typeof window !== 'undefined' && localStorage.getItem('plugin_notifications') === 'false') return;
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('notification-feed');
          }
        } catch (_) { /* fall through */ }
        // Reset badge counter via NotificationCenter (keeps _pendingCount in sync)
        try {
          if (window.NotificationCenter && typeof window.NotificationCenter.dismissAll === 'function') {
            window.NotificationCenter.dismissAll();
          } else if (typeof window.globalUpdateNotificationBadge === 'function') {
            window.globalUpdateNotificationBadge(0);
          }
        } catch (_) { /* best-effort */ }
      };
      notifEl.addEventListener('click', _openNotifPanel);
      notifEl.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        ev.preventDefault();
        _openNotifPanel();
      });
      notifEl.setAttribute('data-td-notif-wired', 'true');
    }
  } catch (_) { /* best-effort */ }

  // ── Phase 1 (reactive badge system): reactive notification badge ──
  // NotificationCenter announces `notifications:changed` on the app event
  // bus; the topbar subscribes here and renders via
  // globalUpdateNotificationBadge. Wired once per module load (guarded) so
  // a defensive re-mount never stacks duplicate listeners. The initial
  // sync below covers any notification that arrived before this
  // subscription (boot-ordering safety); it is idempotent.
  if (typeof window !== 'undefined' && !_notifBadgeBusWired &&
      window.globalAppEventBus && typeof window.globalAppEventBus.on === 'function') {
    try {
      window.globalAppEventBus.on('notifications:changed', function (payload) {
        if (!payload || typeof payload.count !== 'number') return;
        globalUpdateNotificationBadge(
          payload.count,
          typeof payload.prevCount === 'number' ? payload.prevCount : undefined
        );
      });
      // PR-N (notification arrival surface): a new notification also emits a
      // separate one-shot arrival event so the topbar can show a compact arrival
      // cue (arrival chip + optionally re-trigger the bell cue) without the badge
      // path having to own notification body text. The bell already shakes on the
      // first newly-visible notification; this event is what lets the arrival chip
      // beyond a mere count bump.
      window.globalAppEventBus.on('notifications:arrived', function (payload) {
        if (!payload || typeof payload.count !== 'number') return;
        _refreshTopbarNotificationArrival(payload);
      });
      _notifBadgeBusWired = true;
      if (window.NotificationCenter &&
          typeof window.NotificationCenter.getPendingCount === 'function') {
        globalUpdateNotificationBadge(window.NotificationCenter.getPendingCount());
      }
    } catch (_) { /* best-effort */ }
  }
}

/**
 * D.2 PR-N — Resolve the topbar user's identity from the canonical
 * auth caches. Returns `{ displayName, initial, avatarUrl, isPro,
 * isDeveloper }`. Any field may be empty/false when no user is loaded.
 *
 * Priority chain (mirrors PreferencesPanel.html#globalResolveAvatarUrl +
 * src/controllers/ModalsController.html#globalUpdateUserInfo):
 *   1. window.__userIdentity (auth check cache — has avatarUrl,
 *      isDeveloper, isPro, tier)
 *   2. window.currentUser (legacy auth shape — has photoURL, isPro,
 *      isDeveloper)
 *   3. localStorage.td_user_profile.name (displayName fallback only)
 *   4. 'Guest' / '?' defaults
 *
 * Tier check uses window.globalGetUserTier() (canonical Pro gate) +
 * window.globalIsUserDeveloper() (canonical Dev gate) so any source
 * that flips tier/dev (auth check, profile edit, plugin toggle)
 * automatically updates on the next topbar re-render.
 */
function _resolveUserIdentity() {
  var out = {
    displayName: 'Guest',
    initial: '?',
    avatarUrl: '',
    isPro: false,
    isDeveloper: false
  };
  try {
    if (typeof window === 'undefined') return out;
    // window.currentUser is retired (PR-A4); canonical identity is window.__userIdentity
    var src = null;
    if (typeof window.__userIdentity === 'object' && window.__userIdentity) {
      src = window.__userIdentity;
    }
    if (src) {
      var name = src.displayName || src.name || '';
      // Derive a display name from the email prefix when no explicit
      // displayName or name is set. Capitalizes the first letter so
      // 'alex@example.com' → 'Alex' (presents much better than the raw
      // email address or 'Guest' in the topbar user pill).
      if (!name && src.email) {
        name = src.email.split('@')[0] || '';
        if (name) {
          name = name.charAt(0).toUpperCase() + name.slice(1);
        }
      }
      // Final fallback: use the raw email as-is.
      if (!name && src.email) {
        name = src.email;
      }
      if (name) out.displayName = String(name);
      if (src.initial) {
        out.initial = String(src.initial).charAt(0).toUpperCase();
      } else if (out.displayName && out.displayName !== 'Guest') {
        out.initial = out.displayName.charAt(0).toUpperCase();
      }
      out.avatarUrl = src.avatarUrl || src.photoURL || src.photo || '';
      out.isPro = !!(src.isPro || src.tier === 'pro');
      out.isDeveloper = !!src.isDeveloper;
    }
    // Tier / Dev canonical overrides — wins even if the cache disagrees
    // (the canonical helpers handle the undefined-isDeveloper case).
    if (typeof window.globalGetUserTier === 'function' &&
        window.globalGetUserTier() === 'pro') {
      out.isPro = true;
    }
    if (typeof window.globalIsUserDeveloper === 'function' &&
        window.globalIsUserDeveloper()) {
      out.isDeveloper = true;
    }
    // Priority 3: localStorage fallback for displayName only.
    if (out.displayName === 'Guest') {
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_user_profile');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && parsed.name) {
            out.displayName = String(parsed.name);
            out.initial = out.displayName.charAt(0).toUpperCase();
          }
        }
      } catch (_) { /* fall through */ }
    }
  } catch (_) { /* best-effort */ }
  return out;
}

/**
 * D.2 PR-N — Render the topbar user pill (avatar image + initial
 * fallback + Pro/Dev pills + display name). Pure DOM mutation against
 * the `#topbar-user` element passed in. Idempotent — safe to call
 * multiple times for live updates (e.g. tier change).
 *
 * Pill layout (matches ModalsController.html pattern at L3080):
 *   <span class="topbar-user-avatar">
 *     <img class="topbar-user-avatar-pic">      (only if avatarUrl)
 *     <span class="topbar-user-avatar-initial">?</span>
 *     <span class="user-avatar-pro-pill">ADV</span>   (only if isPro)
 *     <span class="user-avatar-dev-pill">DEV</span>   (only if isDeveloper)
 *   </span>
 *
 * The Pro/Dev pills are direct children of the avatar element so the
 * existing `:scope > .user-avatar-pro-pill` query in ModalsController's
 * globalUpdateProDevPills() also picks them up when those badges are
 * toggled by other flows (subscription change, dev flag flip).
 */
/**
 * An avatar URL the browser may actually load.
 *
 * `td_user_profile.avatarUrl` is user-editable free text (Profile → Avatar
 * URL), and the topbar renders on every boot. A `file:///…` value there is
 * exactly the console line "Content at http://… may not load or link to
 * file:///" — the browser refuses it, the img never loads, and the letter that
 * would have covered the empty slot is hidden because `avatarUrl` was set. A
 * scheme check keeps the initial visible and the console quiet. http(s) and
 * inline images are the only sources an avatar can legitimately come from.
 */
function _safeAvatarSrc(url) {
  var s = String(url == null ? '' : url).trim();
  if (!s) return '';
  if (/^data:image\//i.test(s)) return s;
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

function _renderTopbarUserPill(userPillEl, identity) {
  if (!userPillEl || !identity) return;
  try {
    var name = userPillEl.querySelector('.topbar-user-name');
    if (name) name.textContent = identity.displayName || 'Guest';
    var avatar = userPillEl.querySelector('.topbar-user-avatar');
    if (avatar) {
      // Reset children so we don't accumulate across re-renders.
      avatar.replaceChildren();
      var initialSpan = document.createElement('span');
      initialSpan.className = 'topbar-user-avatar-initial';
      initialSpan.textContent = identity.initial || '?';
      var avatarSrc = _safeAvatarSrc(identity.avatarUrl);
      // The photo (z-index 1) sits behind the initial (z-index 2), so hide
      // the initial when a real avatar is present; only reveal it if the
      // image fails to load, otherwise the letter covers the photo.
      if (avatarSrc) initialSpan.style.display = 'none';
      if (avatarSrc) {
        var img = document.createElement('img');
        img.className = 'topbar-user-avatar-img';
        img.src = avatarSrc;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.decoding = 'async';
        img.setAttribute('aria-hidden', 'true');
        img.onerror = function () { this.style.display = 'none'; initialSpan.style.display = ''; };
        avatar.appendChild(img);
      }
      avatar.appendChild(initialSpan);
      if (identity.isPro) {
        var proPill = document.createElement('span');
        proPill.className = 'user-avatar-pro-pill';
        proPill.textContent = 'ADV';
        avatar.appendChild(proPill);
      }
      if (identity.isDeveloper) {
        var devPill = document.createElement('span');
        devPill.className = 'user-avatar-dev-pill';
        devPill.textContent = 'DEV';
        avatar.appendChild(devPill);
      }
    }

    // Achievements plugin — display user level badge pill next to name
    //
    // `globalIsPluginActive` was never defined anywhere in the tree, so that
    // branch could only ever fall through while reading like the authoritative
    // one. Ask the canonical gate FIRST: `globalIsPluginEnabled`
    // (PluginsManager) resolves the persisted key, the tier rule and the
    // `requires` chain, which the localStorage fallback below cannot see.
    var isAchPlugin = (typeof window.globalIsPluginEnabled === 'function')
      ? !!window.globalIsPluginEnabled('achievements')
      : (typeof window.globalIsPluginActive === 'function')
        ? !!window.globalIsPluginActive('achievements')
        : (typeof localStorage !== 'undefined' && localStorage.getItem('plugin_achievements') !== 'false');
    var existingLevelPill = userPillEl.querySelector('.topbar-user-level-pill');
    if (isAchPlugin) {
      var userStats = (typeof window.UserStatsRepository !== 'undefined' && typeof window.UserStatsRepository.get === 'function')
        ? window.UserStatsRepository.get()
        : null;
      var level = (userStats && userStats.level) || 'Scout';
      if (!existingLevelPill) {
        existingLevelPill = document.createElement('span');
        existingLevelPill.className = 'topbar-user-level-pill';
        userPillEl.appendChild(existingLevelPill);
      }
      // Stroked SVG trophy + the level word, not a coloured emoji: the
      // topbar's icons are SVG now, and the emoji was the last glyph in the
      // row ignoring the pill's type, weight and colour.
      var levelIcon = '<svg class="topbar-user-level-ico" viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 21h8"></path><path d="M12 17v4"></path><path d="M7 4h10v4a5 5 0 0 1-10 0z"></path><path d="M17 5h3v2a3 3 0 0 1-3 3"></path><path d="M7 5H4v2a3 3 0 0 0 3 3"></path></svg>';
      var levelKey = 'panel.stats.level.' + String(level || '').toLowerCase();
      var levelLabel = (window.globalT && window.globalT(levelKey, level)) || level;
      try {
        existingLevelPill.innerHTML = levelIcon + '<span class="topbar-user-level-text"></span>';
        var levelTxt = existingLevelPill.querySelector('.topbar-user-level-text');
        if (levelTxt) levelTxt.textContent = levelLabel;
        else existingLevelPill.textContent = levelLabel;
      } catch (_) { existingLevelPill.textContent = levelLabel; }
      var levelTitle = (window.globalT && window.globalT('shell.user.achievementLevel', 'Achievement Level: {level}')) || ('Achievement Level: ' + levelLabel);
      existingLevelPill.setAttribute('title', levelTitle.replace('{level}', levelLabel));
    } else if (existingLevelPill) {
      existingLevelPill.remove();
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Footer mount: mode-aware shortcuts in the center, build version on
 * the right. Shortcuts mirror the mockups:
 *   - Dashboard: ⌘N New Trip · ⌘D Trip Designer · ⌘F Favourites · ⌘, Preferences
 *   - Designing: (left) ⌘S Save preset | (right) ⌘1 Where · ⌘2 What · ⌘3 When · ⌘4 Conditions · ⌘↩ Deploy
 *   - Deployed:  ⌘G Gear · ⌘J Journal · ⌘B Briefing · ⌘D Deploy
 */
// The achievements LEVEL pill is a PLUGIN decoration, and the chrome mounts
// before PluginsManager has necessarily defined `globalIsPluginEnabled` — so
// the boot read is the degraded localStorage answer, and an account that never
// wrote `plugin_achievements` (a tier-gated plugin, or one switched off on the
// server copy) kept a level pill for a plugin it does not have until a full
// reload. Every apply announces `td:plugins-applied` from
// PluginsManager.globalApplyPlugins, so the pill re-asks the canonical gate.
try {
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('td:plugins-applied', function () {
      try {
        var el = document.getElementById('topbar-user');
        if (el) _renderTopbarUserPill(el, _resolveUserIdentity());
      } catch (_) { /* best-effort: a decoration must never break the chrome */ }
    });
  }
} catch (_) { /* no document (node harness) */ }

function globalMountFooter(container) {
  if (!container) return;

  var _isMac = (typeof navigator === 'undefined') || !(/(Win|Linux|X11)/i.test(navigator.platform || ''));
  var _mod = _isMac ? '⌘' : 'Ctrl+';
  var _footerClockInterval = null;

  // The kbd shortcut hints are desktop-only affordances (user request):
  // window.tripdialedDesktop is exposed by desktop/preload.js, so in a
  // plain browser there is no kbd footer and no shortcuts row.
  function _isDesktop() {
    try { return typeof window !== 'undefined' && !!window.tripdialedDesktop; } catch (_) { return false; }
  }

  function shortcutsHtml(mode) {
    if (!_isDesktop()) return '';
    if (mode === 'designing') {
      return `
        <span class="footer-shortcuts" id="footer-shortcuts">
          <span class="footer-shortcut" style="margin-right:auto;">${_mod}S ${_topbarT('shell.footer.savePreset', 'Save preset')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}1 ${_topbarT('shell.footer.where', 'Where')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}2 ${_topbarT('shell.footer.what', 'What')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}3 ${_topbarT('shell.footer.when', 'When')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}4 ${_topbarT('shell.footer.conditions', 'Conditions')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}↩ ${_topbarT('shell.footer.deploy', 'Deploy')}</span>
        </span>
      `;
    }
    if (mode === 'deployed') {
      return `
        <span class="footer-shortcuts" id="footer-shortcuts">
          <span class="footer-shortcut">${_mod}G ${_topbarT('shell.footer.gear', 'Gear')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}J ${_topbarT('shell.footer.journal', 'Journal')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}B ${_topbarT('shell.footer.briefing', 'Briefing')}</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">${_mod}D ${_topbarT('shell.footer.deploy', 'Deploy')}</span>
        </span>
      `;
    }
    // dashboard (default)
    return `
      <span class="footer-shortcuts" id="footer-shortcuts">
        <span class="footer-shortcut">${_mod}N ${_topbarT('shell.footer.newTrip', 'New Trip')}</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">${_mod}D ${_topbarT('shell.footer.tripDesigner', 'Trip Designer')}</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">${_mod}F ${_topbarT('shell.footer.favourites', 'Favourites')}</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">${_mod}, ${_topbarT('shell.footer.preferences', 'Preferences')}</span>
      </span>
    `;
  }

  // Network popover lifecycle — shared by the per-render dot click wiring.
  // Defined ABOVE render() so render can safely call them synchronously
  // (no TDZ on first mount) and can clean any stale popover left in
  // document.body from a previous open when the footer re-renders.
  //
  // DB status: read once per 15s from the public GET /api/health probe
  // (read-only; no CSRF/credentials needed) and cached in the closure so
  // the popover paints without hammering the endpoint on every update.
  let _netDbText = '—';
  let _netDbCheckedAt = 0;
  let _netLatencyMs = null;
  const _netDbLabel = function (connected) {
    return connected
      ? resolveText('shell.network.dbConnected', 'Connected')
      : resolveText('shell.network.dbUnavailable', 'Unavailable');
  };
  const _paintNetDb = function (pop) {
    const dbEl = pop ? pop.querySelector('[data-net-db]') : null;
    if (dbEl) dbEl.textContent = _netDbText;
  };
  const _paintNetSpeed = function (pop, snap) {
    if (!pop || !snap) return;
    const speedEl = pop.querySelector('[data-net-speed]');
    if (speedEl) {
      speedEl.textContent = _humanizeEffectiveType(snap.effectiveType) || (_netLatencyMs ? (_netLatencyMs + 'ms') : '—');
    }
  };
  const _checkNetDb = function (force) {
    const now = Date.now();
    if (!force && now - _netDbCheckedAt < 15000) return;
    _netDbCheckedAt = now;
    const api = (typeof window !== 'undefined' && window.API) ? window.API : null;
    const hasHelper = !!(api && typeof api.apiGet === 'function');
    if (!hasHelper && typeof fetch !== 'function') { _netDbText = '—'; return; }
    const t0 = Date.now();
    // Server reach is part of this probe's job: any HTTP answer (even a 5xx
    // body that paints Unavailable) proves the server is up; only a
    // connection-level failure — or the silent offline short-circuit — means
    // the bottom bar must read Offline while the browser still claims online.
    const paint = function (text, reachable) {
      _netDbText = text;
      const reachChanged = _setServerReach(reachable !== false);
      const p = (typeof document !== 'undefined') ? document.getElementById('footer-net-popover') : null;
      if (p) {
        _paintNetDb(p);
        _paintNetSpeed(p, _netSnapshot());
      }
      // Reach flipped (server died / recovered under a green monitor) →
      // repaint the status dot + popover state chip in the same tick.
      if (reachChanged) _updateNet();
    };
    // `/api/health` is declared `silent` in js/api-endpoint-policy.mjs: while
    // offline NO request is attempted at all. This poll runs every 15s, so an
    // offline session used to log one network failure per poll against a server
    // it could not reach — the helper removes the attempts, and the rejection's
    // `offline` tag is what keeps this painter honest without a console line.
    // A bare fetch stays as the pre-boot fallback (window.API is published by
    // api.service.mjs, which evaluates before this shell module block).
    const read = hasHelper
      ? function () { return api.apiGet('/api/health', { credentials: 'same-origin' }); }
      : function () {
        return fetch('/api/health', { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; });
      };
    try {
      read()
        .then(function (body) {
          _netLatencyMs = Math.max(1, Math.round(Date.now() - t0));
          // Resolved → the server answered. body:null is an HTTP miss from the
          // bare-fetch fallback, still proof of reachability.
          paint(_netDbLabel(body && body.db === true), true);
        })
        .catch(function (err) {
          _netLatencyMs = Math.max(1, Math.round(Date.now() - t0));
          // TIMEOUT / HTTP status: the server is reachable, just slow or
          // erroring — never paint Offline on those (same rule as
          // isConnectionFailure in js/offline-aware-fetch.mjs).
          const reachable = !!(err && (err.status || err.code === 'TIMEOUT'));
          paint(_netDbLabel(false), reachable);
        });
    } catch (_) { /* best-effort */ }
  };
  const _paintNetMode = function (pop) {
    // No popover node → paint every segment on the page. The segment is rendered
    // into the TOPBAR brand and the popover moves into `document.body` while
    // open, so it is resolved by ATTRIBUTE, not by which node happens to own it.
    if (!pop) pop = (typeof document !== 'undefined') ? document : null;
    if (!pop) return;
    let mode = { allowMobileData: true, offline: false };
    try {
      if (window.NetworkMonitor && typeof window.NetworkMonitor.getMode === 'function') {
        mode = window.NetworkMonitor.getMode() || mode;
      }
    } catch (_) { /* best-effort */ }
    pop.querySelectorAll('[data-net-mode]').forEach(function (btn) {
      const modeKey = btn.getAttribute('data-net-mode');
      const active = (mode.offline || mode.offlineMode || mode.flightMode)
        ? (modeKey === 'offline')
        : (modeKey === 'all' ? !!mode.allowMobileData : (modeKey === 'wifi' ? !mode.allowMobileData : false));
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
    });
  };
  /**
   * Apply one of the three network modes and repaint every segment stating it.
   *
   * The segment is rendered into the TOPBAR brand (`_netSurfaceHtml`) and the
   * popover is moved into `document.body` when opened, so the control does NOT
   * live in the footer container. The click wiring used to search that footer
   * container for the segment, matched nothing, and left the buttons inert —
   * "always wifi+data is active and I cannot change it" (user report
   * 2026-11-22). One delegated handler on the popover plus one on the document
   * covers both locations and a re-render.
   */
  const _applyNetMode = function (modeVal) {
    const patch = modeVal === 'offline'
      ? { offline: true, allowMobileData: false }
      : (modeVal === 'wifi'
        ? { offline: false, allowMobileData: false }
        : { offline: false, allowMobileData: true });
    try {
      if (window.NetworkMonitor && typeof window.NetworkMonitor.setMode === 'function') {
        window.NetworkMonitor.setMode(patch);
      }
    } catch (_) { /* the paint below states whatever mode we actually got */ }
    // Paint from NetworkMonitor's answer (getMode), not from the patch we sent:
    // a refused or clamped write must not leave the segment claiming a mode the
    // monitor is not in.
    _paintNetMode(null);
    _updateNet();
  };
  const _updateNet = function () {
    try {
      if (typeof document === 'undefined') return;
      // The trigger lives in the TOPBAR brand now (user request); resolve
      // through the document so a footer re-render cannot orphan it.
      const dot = document.getElementById('footer-status-dot');
      if (!dot) return;
      const snap = _netSnapshot();
      const snapLabel = _netStatusT(snap.label);
      dot.setAttribute('data-status', snap.status);
      const labelEl = dot.querySelector('.topbar-status-dot-label');
      if (labelEl) labelEl.textContent = snapLabel;
      // Offline is a system status the chrome must always state: force the
      // badge on screen even when the Network plugin hides its online/degraded
      // chrome, and re-hide under the plugin gate once the server answers again.
      const netRoot = document.getElementById('footer-net');
      if (netRoot) _setFooterNetworkVisibility(netRoot, _footerNetVisible());
      // The popover may live in the topbar brand (fresh render) OR in
      // document.body (moved there while open) — resolve via document lookup
      // so live updates reach whichever location is current.
      const pop = (typeof document !== 'undefined') ? document.getElementById('footer-net-popover') : null;
      if (!pop) return;
      const stateEl = pop.querySelector('[data-net-state]');
      if (stateEl) {
        stateEl.textContent = snapLabel;
        stateEl.setAttribute('data-net-state', snap.status);
      }
      const speedEl = pop.querySelector('[data-net-speed]');
      if (speedEl) speedEl.textContent = _humanizeEffectiveType(snap.effectiveType) || (_netLatencyMs ? (_netLatencyMs + 'ms') : '—');
      const syncEl = pop.querySelector('[data-net-sync]');
      if (syncEl) {
        const pending = _queueSnapshot().count;
        syncEl.textContent = _netSyncText(pending);
      }
      const failedSyncEl = pop.querySelector('[data-net-failed-sync]');
      const failedTextEl = failedSyncEl && failedSyncEl.querySelector('[data-net-failed-text]');
      const failedBtn = failedSyncEl && failedSyncEl.querySelector('[data-net-failed-open]');
      if (failedSyncEl) {
        // TWO queues feed this row, and only this row is durable across a
        // reload: the trip outbox (IndexedDB, items with attempts) and the
        // mutation queue (`offline_mutations_v1`, items the queue has given up
        // on). The mutation queue used to REMOVE an abandoned intent, so a
        // delete the app could not land was invisible everywhere — the panel
        // that enqueued it may never mount again, and its tombstone aged out
        // silently. Counting both here is what makes "we gave up on this"
        // something the user can see.
        // BOTH outbox states count: `pending` items that have failed a replay,
        // and `blocked` items that stopped retrying (the budget is spent, or the
        // server refused the payload). Reading only `pending` made a blocked trip
        // save disappear from this row while it was still unsent — the exact
        // silent loss the row exists to prevent.
        const outboxFailed = (window.OfflineOutbox && typeof window.OfflineOutbox.pending === 'function')
          ? Promise.all([
            window.OfflineOutbox.pending().catch(function () { return []; }),
            (typeof window.OfflineOutbox.blocked === 'function')
              ? window.OfflineOutbox.blocked().catch(function () { return []; })
              : Promise.resolve([]),
          ]).then(function (lists) {
            const items = (lists[0] || []).concat(lists[1] || []);
            return items.filter(function (item) { return item && (item.status === 'blocked' || item.attempts > 0); }).length;
          }).catch(function () { return 0; })
          : Promise.resolve(0);
        outboxFailed.then(function (outboxCount) {
          let queueCount = 0;
          try {
            const q = window.OfflineQueueService;
            queueCount = (q && typeof q.getFailedCount === 'function') ? q.getFailedCount() : 0;
          } catch (_) { queueCount = 0; }
          const failed = outboxCount + queueCount;
          const failedText = _netFailedSyncText(failed);
          if (failedTextEl) failedTextEl.textContent = failedText;
          if (failedBtn) {
            const openLabel = _netOpenSyncLabel();
            failedBtn.setAttribute('aria-label', failedText + ' — ' + openLabel);
            failedBtn.setAttribute('title', failedText + ' — ' + openLabel);
          }
          failedSyncEl.hidden = !failed;
          // The row's label was shipped hidden and nothing ever un-hid it, so
          // the count rendered as an unlabelled stray line.
          const failedLabelEl = pop.querySelector('[data-net-failed-label]');
          if (failedLabelEl) failedLabelEl.hidden = !failed;
        }).catch(function () {});
      }
      const errEl = pop.querySelector('[data-net-error]');
      if (errEl) {
        errEl.textContent = snap.lastError ? snap.lastError.message : '—';
        errEl.classList.toggle('net-error', !!snap.lastError);
      }
      _paintNetDb(pop);
      _paintNetMode(pop);
      _checkNetDb(false);
    } catch (_) { /* best-effort */ }
  };
  const _closeNetPopover = function () {
    try {
      if (typeof document === 'undefined') return;
      const pop = document.getElementById('footer-net-popover');
      if (pop) {
        pop.setAttribute('hidden', '');
        // Return the popover to its brand host. Only move a popover back when
        // it was deliberately moved to body while open; otherwise the first
        // render must not delete its own trigger target.
        if (pop.parentNode === document.body) {
          const host = document.getElementById('footer-net') || container;
          if (host && typeof host.appendChild === 'function') host.appendChild(pop);
          else pop.parentNode.removeChild(pop);
        }
      }
      const dot = document.getElementById('footer-status-dot');
      if (dot) dot.setAttribute('aria-expanded', 'false');
      // The GPS section lives inside this popover; collapse it and stop its timer.
      try { _closeGpsPopover(); } catch (_) {}
    } catch (_) { /* best-effort */ }
  };
  const _closeGpsPopover = function () {
    try {
      if (typeof document === 'undefined') return;
      if (_gpsRefreshTimer) { try { clearInterval(_gpsRefreshTimer); } catch (_) {} _gpsRefreshTimer = null; }
      const body = document.getElementById('footer-gps-body');
      if (body) body.hidden = true;
      const dot = document.getElementById('footer-gps-pill');
      if (dot) dot.setAttribute('aria-expanded', 'false');
    } catch (_) { /* best-effort */ }
  };
  // Live footer clock (user request): the active-trip hero's now-clock moved
  // to the shared footer so the chrome strip always shows the current date +
  // time in EVERY mode (dashboard, deployed, designing) — not just when the
  // workspace is deployed (user request: the pill must always work). The
  // interval no-ops when the pill is absent so a torn-down/re-rendered
  // footer never leaks a tick.
  // Footer clock format preference (user request): 24h by default; tapping
  // the pill toggles to 12h AM/PM and back. Persisted under the td_ prefix
  // (only '0' means 12h — an absent key defaults to 24h). The read is
  // shared with the topbar weather pill (_clockPrefIs24h) so the two
  // chrome clocks stay in the same format.
  const _footerClockIs24h = function () {
    return _clockPrefIs24h();
  };
  const _footerClockSet24h = function (use24) {
    try {
      if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.set24h === 'function') {
        window.TimeFormat.set24h(use24);
        return;
      }
    } catch (_) { /* fall through */ }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(CLOCK_24H_KEY, use24 ? '1' : '0');
      }
    } catch (_) { /* best-effort */ }
  };
  const _footerClockLocale = function () {
    // BCP-47 tag for the app's persisted locale, so the footer clock's
    // weekday/month abbreviations follow the UI language (see
    // js/i18n-bridge.mjs::tdGetLocale).
    return tdGetLocale() === 'es' ? 'es-ES' : 'en-US';
  };
  const _footerClockParts = function (d) {
    try {
      if (!d || isNaN(d.getTime())) return null;
      // Locale-aware weekday + month abbreviations (e.g. es-ES → 'mar, sept') so
      // the clock readout matches the active language. Falls back to English
      // abbreviations when Intl is unavailable.
      let day;
      try {
        const wd = d.toLocaleDateString(_footerClockLocale(), { weekday: 'short' });
        const mo = d.toLocaleDateString(_footerClockLocale(), { month: 'short' });
        day = wd + ', ' + mo + ' ' + d.getDate();
      } catch (_) {
        const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
        const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        day = wd + ', ' + months[d.getMonth()] + ' ' + d.getDate();
      }
      let time;
      try {
        if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatHMS === 'function') {
          time = window.TimeFormat.formatHMS(d.getHours(), d.getMinutes(), d.getSeconds());
        }
      } catch (_) { /* fall through */ }
      if (!time) {
        const h = d.getHours();
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        if (_footerClockIs24h()) {
          time = String(h).padStart(2, '0') + ':' + mm + ':' + ss;
        } else {
          const ampm = h >= 12 ? 'PM' : 'AM';
          const h12 = h % 12 || 12;
          time = h12 + ':' + mm + ':' + ss + ' ' + ampm;
        }
      }
      return { day: day, time: time };
    } catch (_) { return null; }
  };
  // Tap-to-toggle (user request): clicking the pill (or Enter/Space) flips
  // between 24h and 12h AM/PM, persists the choice, and refreshes the
  // readout in the same tick. Defensive — best-effort in mocks.
  const _wireFooterClockToggle = function () {
    try {
      const pill = container ? container.querySelector('#footer-datetime') : null;
      if (!pill || typeof pill.addEventListener !== 'function') return;
      // Each mode-change render replaces the pill node, so callers re-invoke
      // this after every render — guard per node so re-wiring on the SAME
      // node can never stack duplicate listeners.
      if (typeof pill.getAttribute === 'function' && pill.getAttribute('data-td-clock-wired') === '1') return;
      if (typeof pill.setAttribute === 'function') pill.setAttribute('data-td-clock-wired', '1');
      const apply = function () {
        const use24 = !_footerClockIs24h();
        _footerClockSet24h(use24);
        _refreshFooterClock();
        // Keep the topbar weather pill sunrise/sunset in the same 12h/24h
        // format as the footer clock (user request: match the two clocks).
        try {
          if (typeof document !== 'undefined' && typeof _fillTopbarSunTimes === 'function') {
            _fillTopbarSunTimes(document.getElementById('topbar-weather'));
          }
        } catch (_) { /* best-effort */ }
      };
      pill.addEventListener('click', apply);
      pill.addEventListener('keydown', function (e) {
        if (e && (e.key === 'Enter' || e.key === ' ')) {
          try { if (e.preventDefault) e.preventDefault(); } catch (_) {}
          apply();
        }
      });
    } catch (_) { /* best-effort */ }
  };
  // ── Footer timers / alarms (user request): next-event countdown +
  // preset alarms (warn 30m before sunset, alarm at trip start), quick
  // timers (5/15/30/60m) and a stopwatch. Presets persist under
  // td_footer_alarms, the quick timer end under td_footer_quick_timer
  // (survives refresh; an already-expired one fires once on load).
  // The stopwatch persists under td_footer_stopwatch and RESUMES by wall
  // clock: a running stopwatch keeps its start stamp, so time spent with
  // the app closed still counts — a stopwatch that quietly stopped at
  // restart would report a false duration. ALL of it is best-effort: a
  // timer must never break the clock.
  var _footerQuickTimerEnd = null;
  // WHICH chip is running, in minutes (user report: "quick timers don't seem
  // to remain selected when I have one active, also, how can the user cancel a
  // timer?"). The end alone cannot answer it — the remaining time drifts away
  // from the chip's own value the moment the timer starts — so the choice is
  // stored beside the end, under its own key. An absent value (older state)
  // simply selects no chip; the countdown still runs.
  var _footerQuickTimerMin = null;
  var _footerFired = {};
  var _footerSwElapsedMs = 0;
  var _footerSwStartedAt = null;
  const _footerAlarmsGet = function () {
    // New users default to no alarm presets enabled; stored prefs still win.
    var out = { sunsetWarn: false, tripStart: false };
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_footer_alarms');
        if (raw) {
          var p = JSON.parse(raw);
          if (p && typeof p === 'object') {
            if (p.sunsetWarn === false) out.sunsetWarn = false;
            else if (p.sunsetWarn === true) out.sunsetWarn = true;
            if (p.tripStart === false) out.tripStart = false;
            else if (p.tripStart === true) out.tripStart = true;
          }
        }
      }
    } catch (_) {}
    return out;
  };
  const _footerAlarmsSet = function (patch) {
    try {
      var cur = _footerAlarmsGet();
      if (patch && typeof patch === 'object') {
        if (patch.sunsetWarn === true || patch.sunsetWarn === false) cur.sunsetWarn = patch.sunsetWarn;
        if (patch.tripStart === true || patch.tripStart === false) cur.tripStart = patch.tripStart;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_footer_alarms', JSON.stringify(cur));
      }
    } catch (_) {}
  };
  const _footerQuickTimerSave = function (end, mins) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      if (end == null) {
        window.localStorage.removeItem('td_footer_quick_timer');
        window.localStorage.removeItem('td_footer_quick_timer_min');
        return;
      }
      window.localStorage.setItem('td_footer_quick_timer', String(end));
      var m = parseInt(mins, 10) || 0;
      if (m > 0) window.localStorage.setItem('td_footer_quick_timer_min', String(m));
      else window.localStorage.removeItem('td_footer_quick_timer_min');
    } catch (_) {}
  };
  const _footerQuickTimerLoad = function () {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      var raw = window.localStorage.getItem('td_footer_quick_timer');
      if (!raw) return null;
      var end = Number(raw);
      if (!Number.isFinite(end) || end <= 0) return null;
      // Sanity: a quick timer is at most 1h; a far-future timestamp is
      // stale/corrupt — drop it rather than arming a phantom countdown.
      if (end > Date.now() + 2 * 3600000) return null;
      return end;
    } catch (_) { return null; }
  };
  // The chip the running timer came from. Additive and independent of the end's
  // own format: a stored end with no picked chip simply selects nothing.
  const _footerQuickTimerLoadMin = function () {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      var m = parseInt(window.localStorage.getItem('td_footer_quick_timer_min'), 10) || 0;
      return m > 0 ? m : null;
    } catch (_) { return null; }
  };
  // Stopwatch persistence (user request 2026-11: "we need to persist it if
  // restarting the app"). Shape: { ms: accumulatedElapsed, at: startStamp|null }.
  // `at` is kept so a RUNNING stopwatch resumes counting through the app's
  // downtime; a paused one only keeps its accumulated ms.
  const _footerSwSave = function () {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var ms = Math.max(0, Math.round(Number(_footerSwElapsedMs) || 0));
      var at = (typeof _footerSwStartedAt === 'number' && Number.isFinite(_footerSwStartedAt)) ? _footerSwStartedAt : null;
      if (!ms && at == null) {
        window.localStorage.removeItem('td_footer_stopwatch');
        return;
      }
      window.localStorage.setItem('td_footer_stopwatch', JSON.stringify({ ms: ms, at: at }));
    } catch (_) {}
  };
  const _footerSwLoad = function () {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      var raw = window.localStorage.getItem('td_footer_stopwatch');
      if (!raw) return null;
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return null;
      var ms = Number(p.ms);
      if (!Number.isFinite(ms) || ms < 0) ms = 0;
      var at = Number(p.at);
      if (!Number.isFinite(at) || at <= 0) at = null;
      // Corrupt clock state fails closed: a start stamp in the future, or one
      // older than a week, keeps the accumulated time but drops the running
      // stamp — never a phantom "running for three years" readout.
      var nowMs = Date.now();
      if (at != null && (at > nowMs + 60000 || nowMs - at > 7 * 24 * 3600000)) at = null;
      return { ms: Math.min(ms, 7 * 24 * 3600000), at: at };
    } catch (_) { return null; }
  };
  const _footerSunsetDate = function (now) {
    try {
      var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
      var home = _resolveHomeCoords();
      if (!home || typeof home.lat !== 'number' || typeof home.lon !== 'number') return null;
      var times = _computeSunTimes(home.lat, home.lon, d);
      var mins = times ? _nightModeParseClock(times.sunset) : null;
      if (mins == null) return null;
      var at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(mins / 60), mins % 60, 0, 0);
      if (at.getTime() <= d.getTime()) at.setDate(at.getDate() + 1);
      return at;
    } catch (_) { return null; }
  };
  const _footerTripDate = function (now) {
    try {
      var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
      // Read the designer draft inline: the topbar's _getDesignerDraft lives
      // inside globalMountTopbar, outside this function's scope.
      // A countdown is for a TRIP: the created-trip marker decides, not the
      // presence of scratch state (same contract as _getDesignerDraft).
      var draft = null;
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          if (typeof window.tdReadCreatedDraft === 'function') {
            draft = window.tdReadCreatedDraft();
          } else {
            var draw = window.localStorage.getItem('td_shell_designer_draft');
            if (draw) draft = JSON.parse(draw);
            if (draft && typeof draft === 'object'
                && !(draft.created === true
                  || (draft.created === undefined && typeof draft.savedAt === 'string'))) {
              draft = null;
            }
          }
        }
      } catch (_) { draft = null; }
      if (!draft || typeof draft !== 'object' || !(draft.origin || draft.activity)) return null;
      var raw = draft.startDate || draft.start || draft.departure || null;
      if (typeof raw !== 'string' || !raw) return null;
      var at = new Date(raw);
      if (isNaN(at.getTime())) return null;
      if (at.getTime() <= d.getTime()) return null;
      return at;
    } catch (_) { return null; }
  };
  const _footerCountdown = function (ms) {
    try {
      var s = Math.max(0, Math.floor(ms / 1000));
      if (s < 60) return s + 's';
      var m = Math.floor(s / 60);
      if (m < 60) return m + 'm ' + (s % 60) + 's';
      var h = Math.floor(m / 60);
      if (h < 24) return h + 'h ' + (m % 60) + 'm';
      return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
    } catch (_) { return ''; }
  };
  // Strip-sized countdown. The pill is 22px tall beside 9px chrome, so the
  // full "10h 57m" was the widest text in the footer for an alarm eleven hours
  // away; one unit is what a glance needs, and the exact value stays in the
  // accessible name and the popover's status line.
  const _footerCountdownShort = function (ms) {
    try {
      var s = Math.max(0, Math.floor(ms / 1000));
      if (s < 60) return s + 's';
      var m = Math.floor(s / 60);
      if (m < 60) return m + 'm';
      var h = Math.floor(m / 60);
      if (h < 24) return h + 'h';
      return Math.floor(h / 24) + 'd';
    } catch (_) { return ''; }
  };
  const _footerNextEvent = function (now) {
    try {
      var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
      var t = d.getTime();
      var cands = [];
      var ss = _footerSunsetDate(d);
      // ONLY ARMED EVENTS COUNT (user report 2026-11: "right now it doesn't
      // work so well"). The sunset used to be pushed unconditionally, so the
      // button showed "10h 57m" all day even with every preset switched off —
      // a countdown for an alarm nothing will fire. The strip is idle (⋯)
      // until the user actually arms something.
      var al = _footerAlarmsGet();
      if (ss && al.sunsetWarn) {
        cands.push({ id: 'sunset', at: new Date(ss.getTime() - 30 * 60000) });
      }
      var tp = _footerTripDate(d);
      if (tp && al.tripStart) cands.push({ id: 'trip', at: tp });
      if (_footerQuickTimerEnd != null && _footerQuickTimerEnd > t) {
        cands.push({ id: 'timer', at: new Date(_footerQuickTimerEnd) });
      }
      cands = cands.filter(function (c) { return c && c.at && c.at.getTime() > t; });
      if (!cands.length) return null;
      cands.sort(function (a, b) { return a.at.getTime() - b.at.getTime(); });
      return cands[0];
    } catch (_) { return null; }
  };
  const _footerFire = function (title, body, opts) {
    try {
      var msg = (body || title || '').toString();
      // STICKY on purpose (user request 2026-11): a timer/alarm can fire while
      // the user is on another screen, and a 3.5s auto-hide would lose it before
      // they looked. The ✕ still makes dismissal the user's call.
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(msg, { variant: (opts && opts.variant) || 'warning', sticky: true });
      }
      try {
        if (typeof window !== 'undefined' && window.NotificationCenter && typeof window.NotificationCenter.playSound === 'function') {
          window.NotificationCenter.playSound('alarm');
        }
      } catch (_) {}
    } catch (_) {}
  };
  const _footerCheckAlarms = function (now) {
    try {
      var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
      var t = d.getTime();
      if (_footerQuickTimerEnd != null && _footerQuickTimerEnd <= t) {
        var key = 'timer:' + _footerQuickTimerEnd;
        if (!_footerFired[key]) {
          _footerFired[key] = true;
          // Not a warning: nothing went wrong, the clock the user set simply
          // arrived (user request 2026-11: a fired timer read as a system alert).
          _footerFire('Timer', _topbarT('shell.footer.timerUp', 'Timer is up'), { variant: 'info' });
          _footerQuickTimerEnd = null;
          _footerQuickTimerMin = null;
          _footerQuickTimerSave(null);
        }
      }
      var al = _footerAlarmsGet();
      var ss = _footerSunsetDate(d);
      if (ss && al.sunsetWarn) {
        var warnAt = ss.getTime() - 30 * 60000;
        var wkey = 'sunset-warn:' + ss.toDateString();
        if (!ss._warned && warnAt <= t && ss.getTime() > t && !_footerFired[wkey]) {
          _footerFired[wkey] = true;
          _footerFire('Sunset', _topbarT('shell.footer.alarm.sunset', 'Warn before sunset'));
        }
      }
      var tp = _footerTripDate(d);
      if (tp && al.tripStart) {
        var tkey = 'trip:' + tp.toISOString();
        if (tp.getTime() <= t && !_footerFired[tkey]) {
          _footerFired[tkey] = true;
          _footerFire('Trip', _topbarT('shell.footer.alarm.trip', 'Alarm at trip start'));
        }
      }
    } catch (_) {}
  };
  const _footerPaintNextEvent = function (now) {
    try {
      const btn = container ? container.querySelector('#footer-alarms-btn') : null;
      if (!btn) return;
      var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
      var countEl = btn.querySelector && btn.querySelector('.footer-alarms-countdown');
      // A RUNNING stopwatch owns the strip (user request 2026-11: "if
      // stopwatch is on ... should be shown it as well"). It is a live,
      // user-started state, so it outranks an armed alarm's countdown — but
      // only WHILE running: a paused stopwatch keeps its value in the
      // popover and hands the strip back to the alarm countdown (or ⋯).
      // It wears the quiet `has-active` chrome, NOT teal: teal means
      // "something fires within two hours" (Footer.html) and a stopwatch
      // never fires.
      if (_footerSwStartedAt != null) {
        var swMs = _footerSwElapsed(d);
        var swText = _footerSwText(swMs);
        if (countEl) countEl.textContent = swText;
        try { if (btn.classList) btn.classList.toggle('has-active', true); } catch (_) {}
        try { if (btn.classList) btn.classList.toggle('is-soon', false); } catch (_) {}
        try { if (btn.classList) btn.classList.toggle('due', false); } catch (_) {}
        try {
          btn.setAttribute('aria-label', _topbarT('shell.footer.stopwatch', 'Stopwatch') + ' '
            + swText + ' — ' + _topbarT('shell.footer.alarms', 'Alarms and timers'));
        } catch (_) {}
        return;
      }
      var ev = _footerNextEvent(d);
      if (!ev) {
        if (countEl) countEl.textContent = '⋯';
        try { if (btn.classList) btn.classList.toggle('has-active', false); } catch (_) {}
        try { if (btn.classList) btn.classList.toggle('is-soon', false); } catch (_) {}
        try { if (btn.classList) btn.classList.toggle('due', false); } catch (_) {}
        try { btn.setAttribute('aria-label', _topbarT('shell.footer.alarms', 'Alarms and timers')); } catch (_) {}
        return;
      }
      var left = ev.at.getTime() - d.getTime();
      var label = ev.id === 'sunset' ? _topbarT('shell.footer.sunsetIn', 'Sunset')
        : (ev.id === 'trip' ? _topbarT('shell.footer.tripIn', 'Trip') : _topbarT('shell.footer.timerIn', 'Timer'));
      if (countEl) countEl.textContent = _footerCountdownShort(left);
      try { if (btn.classList) btn.classList.toggle('has-active', true); } catch (_) {}
      // Teal is EARNED: only the last two hours read as "this is imminent"; a
      // sunset eleven hours out stays quiet chrome (see Footer.html).
      try { if (btn.classList) btn.classList.toggle('is-soon', left <= 2 * 3600000); } catch (_) {}
      try { if (btn.classList) btn.classList.toggle('due', left <= 60000); } catch (_) {}
      try { btn.setAttribute('aria-label', label + ' in ' + _footerCountdown(left) + ' — ' + _topbarT('shell.footer.alarms', 'Alarms and timers')); } catch (_) {}
    } catch (_) {}
  };
  const _footerSwElapsed = function (now) {
    try {
      if (_footerSwStartedAt == null) return _footerSwElapsedMs;
      var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
      return _footerSwElapsedMs + Math.max(0, d.getTime() - _footerSwStartedAt);
    } catch (_) { return _footerSwElapsedMs; }
  };
  const _footerSwText = function (ms) {
    var s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var ss = s % 60;
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return (h > 0 ? h + ':' : '') + pad(m) + ':' + pad(ss);
  };
  // The alarms popover is MOVED to document.body when opened (footer is
  // overflow:hidden), so painting only inside `container` misses it and
  // freezes the stopwatch readout/status. Resolve #id nodes
  // document-wide first, then the container (mock-DOM fallback).
  const _footerFind = function (sel) {
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function'
        && typeof sel === 'string' && sel.charAt(0) === '#') {
        var byId = document.getElementById(sel.slice(1));
        if (byId) return byId;
      }
    } catch (_) {}
    try { return container ? container.querySelector(sel) : null; } catch (_) { return null; }
  };
  const _footerFindAll = function (sel) {
    try {
      if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
        var docNodes = document.querySelectorAll(sel);
        if (docNodes && docNodes.length) return Array.prototype.slice.call(docNodes);
      }
    } catch (_) {}
    try {
      var cNodes = container ? container.querySelectorAll(sel) : null;
      return cNodes ? Array.prototype.slice.call(cNodes) : [];
    } catch (_) { return []; }
  };
  const _footerPaintAlarms = function (now) {
    try {
      var d = (now && typeof now.getTime === 'function' && !isNaN(now.getTime())) ? now : new Date();
      var al = _footerAlarmsGet();
      // The trigger is a POPOVER BUTTON, not a toggle: `aria-expanded` carries
      // its state and the countdown carries the armed state. It used to also
      // carry `aria-pressed`, which contradicted the visible "10h 57m" (false
      // while a countdown ran) and announced a pressed state the control does
      // not have. Only the preset toggles inside the popover are pressed.
      try {
        var tgls = _footerFindAll('[data-alarm-preset]');
        (tgls || []).forEach(function (btn) {
          if (!btn || typeof btn.setAttribute !== 'function' || !btn.getAttribute) return;
          var p = btn.getAttribute('data-alarm-preset');
          var on = p === 'sunsetWarn' ? al.sunsetWarn : al.tripStart;
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      } catch (_) {}
      // The RUNNING quick timer's chip stays selected, and its name says the
      // press CANCELS it — the chip is the timer's own off switch, so a user
      // never has to guess how to stop one.
      try {
        var timerRunning = _footerQuickTimerEnd != null && _footerQuickTimerEnd > d.getTime();
        var qChips = _footerFindAll('[data-timer-min]');
        (qChips || []).forEach(function (btn) {
          if (!btn || typeof btn.setAttribute !== 'function' || !btn.getAttribute) return;
          var m = parseInt(btn.getAttribute('data-timer-min'), 10) || 0;
          var on = timerRunning && m > 0 && m === _footerQuickTimerMin;
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          var label = on
            ? _topbarT('shell.footer.timerChipCancel', 'Cancel the {n}-minute timer').replace('{n}', String(m))
            : _topbarT('shell.footer.timerChipStart', 'Start a {n}-minute timer').replace('{n}', String(m));
          btn.setAttribute('aria-label', label);
          btn.setAttribute('title', label);
        });
      } catch (_) {}
      var swEl = _footerFind('#footer-sw-readout');
      if (swEl) swEl.textContent = _footerSwText(_footerSwElapsed(d));
      var swBtn = _footerFind('#footer-sw-toggle');
      if (swBtn) {
        var running = _footerSwStartedAt != null;
        var swLabel = (typeof swBtn.querySelector === 'function') ? swBtn.querySelector('#footer-sw-label') : null;
        // The mock DOM's id-node textContent setter assumes </span> close,
        // so the label lives in its own span, never on the <button> itself.
        if (swLabel) swLabel.textContent = running ? _topbarT('shell.footer.swPause', 'Pause') : _topbarT('shell.footer.swStart', 'Start');
        else if (swBtn.textContent !== undefined && !swBtn.querySelector) swBtn.textContent = running ? _topbarT('shell.footer.swPause', 'Pause') : _topbarT('shell.footer.swStart', 'Start');
      }
      var status = _footerFind('#footer-alarms-status');
      var ev = _footerNextEvent(d);
      var timerOn = _footerQuickTimerEnd != null && _footerQuickTimerEnd > d.getTime();
      if (status) {
        if (timerOn && ev) {
          var lbl = ev.id === 'timer' ? _topbarT('shell.footer.timerIn', 'Timer')
            : (ev.id === 'sunset' ? _topbarT('shell.footer.sunsetIn', 'Sunset') : _topbarT('shell.footer.tripIn', 'Trip'));
          status.textContent = lbl + ' in ' + _footerCountdown(ev.at.getTime() - d.getTime());
        } else if (ev) {
          var lbl2 = ev.id === 'sunset' ? _topbarT('shell.footer.sunsetIn', 'Sunset') : _topbarT('shell.footer.tripIn', 'Trip');
          status.textContent = lbl2 + ' in ' + _footerCountdown(ev.at.getTime() - d.getTime());
        } else {
          status.textContent = _topbarT('shell.footer.alarmOff', 'No alarms set');
        }
      }
    } catch (_) {}
  };
  const _footerCloseAlarmsPopover = function () {
    try {
      if (typeof document === 'undefined') return;
      var pop = document.getElementById('footer-alarms-popover');
      if (pop && typeof pop.setAttribute === 'function') {
        try {
          if (pop.hasAttribute && pop.hasAttribute('hidden')) return;
        } catch (_) {}
        pop.setAttribute('hidden', '');
        try {
          if (pop.parentNode === document.body && container && typeof container.appendChild === 'function') container.appendChild(pop);
        } catch (_) {}
      }
      var btn = container ? container.querySelector('#footer-alarms-btn') : null;
      if (btn && typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', 'false');
    } catch (_) {}
  };
  const _footerOpenAlarmsPopover = function (btn) {
    try {
      if (typeof document === 'undefined' || !document.body || !btn) return;
      var pop = document.getElementById('footer-alarms-popover');
      if (!pop && container) pop = container.querySelector('#footer-alarms-popover');
      if (!pop) return;
      document.body.appendChild(pop);
      var rect = btn.getBoundingClientRect();
      if (rect) {
        pop.style.position = 'fixed';
        pop.style.top = 'auto';
        pop.style.bottom = (window.innerHeight - rect.top + 8) + 'px';
        pop.style.left = Math.max(8, rect.left) + 'px';
        pop.style.right = 'auto';
      }
      try { pop.removeAttribute('hidden'); } catch (_) {}
      try { btn.setAttribute('aria-expanded', 'true'); } catch (_) {}
      _footerPaintAlarms(new Date());
    } catch (_) {}
  };
  const _refreshFooterClock = function () {
    try {
      const pill = container ? container.querySelector('#footer-datetime') : null;
      if (!pill) return;
      const parts = _footerClockParts(new Date());
      if (!parts) return;
      const dayEl = pill.querySelector('.footer-datetime-day');
      const timeEl = pill.querySelector('.footer-datetime-time');
      if (dayEl) dayEl.textContent = parts.day;
      if (timeEl) timeEl.textContent = parts.time;
      _footerCheckAlarms(new Date());
      _footerPaintNextEvent(new Date());
      _footerPaintAlarms(new Date());
    } catch (_) { /* best-effort */ }
  };
  const _startFooterClock = function () {
    try {
      if (typeof setInterval !== 'function') { _refreshFooterClock(); return; }
      if (_footerClockInterval) { try { clearInterval(_footerClockInterval); } catch (_) {} _footerClockInterval = null; }
      _refreshFooterClock();
      _footerClockInterval = setInterval(_refreshFooterClock, 1000);
    } catch (_) { /* best-effort */ }
  };
  const _openNetworkConfig = function (focus) {
    try {
      var insp = window.globalRightInspector;
      if (insp && typeof insp.mountPanel === 'function') {
        insp.mountPanel('network-config', focus ? { focus: focus } : undefined);
      } else if (insp && typeof insp.openSubPanel === 'function') {
        insp.openSubPanel('network-config', focus
          ? { title: 'Network settings', props: { focus: focus } }
          : { title: 'Network settings' });
      } else if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('sec-plugins');
      }
    } catch (_) { /* best-effort */ }
  };
  const _bindNetPopoverActions = function (pop) {
    try {
      if (!pop || pop.__netActionsBound) return;
      pop.__netActionsBound = true;
      pop.addEventListener('click', function (ev) {
        try {
          var t = ev && ev.target;
          var failed = t && t.closest ? t.closest('[data-net-failed-open]') : null;
          if (failed) {
            if (ev) ev.stopPropagation();
            _closeNetPopover();
            _openNetworkConfig('sync');
            return;
          }
          var cfg = t && t.closest ? t.closest('[data-net-config]') : null;
          if (cfg) {
            if (ev) ev.stopPropagation();
            _closeNetPopover();
            _openNetworkConfig('');
            return;
          }
          // The three-mode segment lives INSIDE this popover (moved to body while
          // open), so the mode is applied here — the same delegation the config
          // and cached actions use, which survives the move.
          var modeBtn = t && t.closest ? t.closest('[data-net-mode]') : null;
          if (modeBtn) {
            if (ev) ev.stopPropagation();
            _applyNetMode(modeBtn.getAttribute('data-net-mode'));
            return;
          }
          var cache = t && t.closest ? t.closest('[data-net-cached]') : null;
          if (cache) {
            if (ev) ev.stopPropagation();
            _closeNetPopover();
            try {
              var insp2 = window.globalRightInspector;
              var html = (typeof window.renderOfflineCacheSubpanel === 'function')
                ? window.renderOfflineCacheSubpanel() : '';
              if (insp2 && typeof insp2.openSubPanel === 'function') {
                insp2.openSubPanel('offline-cache', {
                  title: 'Cached data',
                  icon: '📶',
                  props: { html: html }
                });
                // The Preferences row path fills the async tile size after
                // opening. This direct path must do the same or the row sits
                // on "Measuring…" forever.
                if (typeof window.__prefOfflineInit === 'function') {
                  try { window.__prefOfflineInit(); } catch (_) {}
                }
                if (typeof window.globalReapplyI18n === 'function') {
                  try { window.globalReapplyI18n(); } catch (_) {}
                }
                if (typeof window.__prefOfflineFillTiles === 'function') {
                  try { window.__prefOfflineFillTiles(); } catch (_) {}
                }
              } else if (typeof window.globalOpenPreferencesModal === 'function') {
                window.globalOpenPreferencesModal('preferences');
              }
            } catch (_) { /* best-effort */ }
            return;
          }
        } catch (_) { /* best-effort */ }
      }, false);
    } catch (_) { /* best-effort */ }
  };

  const _gpsT = function (key, fallback) {
    try {
      if (window.globalT && typeof window.globalT === 'function') {
        const v = window.globalT(key);
        if (v && v !== key) return v;
      }
    } catch (_) {}
    return fallback;
  };
  const GPS_PREF_KEY = 'td_gps_enabled';
  const _gpsPrefEnabled = function () {
    try { return typeof localStorage === 'undefined' || localStorage.getItem(GPS_PREF_KEY) !== '0'; } catch (_) { return true; }
  };
  const _gpsSetPrefEnabled = function (on) {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(GPS_PREF_KEY, on ? '1' : '0'); } catch (_) {}
  };
  /** The blank simulator row — never the SAVED one (see `_gpsMockPref`). */
  const _gpsEmptyMock = function () {
    return { enabled: false, lat: null, lon: null, accuracyM: 12, speed: null, movement: 'none' };
  };
  /**
   * The simulator settings the reader left behind.
   *
   * The mock source and its simulated position used to live only in
   * `window.__tdGpsState`, so every reload put the source back on `Device` and
   * the fix back to nothing — the same test trip had to be re-seeded each time
   * (user request 2026-11-29: "persist options"). `js/gps-mock-prefs.mjs` owns
   * the versioned, validated row (`td_gps_mock_v1`); this only asks it. The
   * store is developer-only kit, so a non-dev user never inherits a mock.
   */
  const _gpsMockPref = function () {
    try {
      if (typeof _isDevUser === 'function' && !_isDevUser()) return _gpsEmptyMock();
      const P = (typeof window !== 'undefined') ? window.GpsMockPrefs : null;
      if (!P || typeof P.read !== 'function') return _gpsEmptyMock();
      const row = P.read(window.localStorage);
      if (!row || typeof row !== 'object') return _gpsEmptyMock();
      return {
        enabled: !!row.enabled,
        lat: row.lat,
        lon: row.lon,
        accuracyM: row.accuracyM,
        speed: null,
        movement: row.movement || 'none'
      };
    } catch (_) { return _gpsEmptyMock(); }
  };
  const _gpsPersistMock = function (mock) {
    try {
      const P = (typeof window !== 'undefined') ? window.GpsMockPrefs : null;
      if (P && typeof P.write === 'function') P.write(mock || _gpsEmptyMock(), window.localStorage);
    } catch (_) { /* best-effort — the session keeps its state */ }
  };
  const _gpsDefault = function () {
    return {
      status: 'off', // off | searching | connected | blocked | unavailable
      accuracyM: null,
      lastFixAt: null,
      lat: null,
      lon: null,
      speed: null,
      watching: false,
      watchId: null,
      mock: _gpsMockPref()
    };
  };
  const _gpsGet = function () {
    try {
      if (typeof window !== 'undefined' && window.__tdGpsState && typeof window.__tdGpsState === 'object') return window.__tdGpsState;
    } catch (_) {}
    const st = _gpsDefault();
    try { if (typeof window !== 'undefined') window.__tdGpsState = st; } catch (_) {}
    return st;
  };
  const _gpsListeners = new Set();
  let _gpsRefreshTimer = null;
  let _gpsMockMoveTimer = null;
  const _gpsNotify = function () {
    const snap = _gpsEffective();
    _gpsListeners.forEach((fn) => { try { fn(snap); } catch (_) {} });
  };
  const _gpsMockStep = function () {
    try {
      const st = _gpsGet();
      const m = st.mock == null ? {} : st.mock;
      if (!m.enabled) return;
      const mode = m.movement || 'none';
      const speedMps = mode === 'walk' ? 1.4 : mode === 'run' ? 3 : mode === 'cycle' ? 6 : 0;
      if (!speedMps || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) return;
      const heading = Number.isFinite(m.heading) ? m.heading : (Math.random() * Math.PI * 2);
      // Small random drift for realism
      const nextHeading = heading + (Math.random() - 0.5) * 0.25;
      const dLat = (Math.cos(nextHeading) * speedMps) / 111320;
      const cosLat = Math.cos((m.lat * Math.PI) / 180) || 1;
      const dLon = (Math.sin(nextHeading) * speedMps) / (111320 * cosLat);
      _gpsSet({
        lastFixAt: Date.now(),
        mock: Object.assign({}, m, {
          lat: m.lat + dLat,
          lon: m.lon + dLon,
          heading: nextHeading,
          accuracyM: Number.isFinite(m.accuracyM) ? m.accuracyM : 12
        })
      }, { persistMock: false });
    } catch (_) { /* best-effort */ }
  };
  const _gpsEnsureMockMove = function () {
    try {
      const st = _gpsGet();
      const m = st.mock == null ? {} : st.mock;
      const shouldRun = !!m.enabled && m.movement && m.movement !== 'none' && Number.isFinite(m.lat) && Number.isFinite(m.lon);
      if (shouldRun) {
        if (!_gpsMockMoveTimer) _gpsMockMoveTimer = setInterval(_gpsMockStep, 1000);
      } else if (_gpsMockMoveTimer) {
        clearInterval(_gpsMockMoveTimer);
        _gpsMockMoveTimer = null;
      }
    } catch (_) {}
  };
  /**
   * Seed the session's simulator row from the saved one, ONCE.
   *
   * `_gpsDefault()` already reads the preference, but the state object can be
   * created by an earlier script (or by a shell that mounted before
   * `js/gps-mock-prefs.mjs` loaded). This reconciles whatever is there with
   * what the reader saved, without ever overwriting a choice made this session
   * (`__tdMockHydrated` is the one-shot latch).
   */
  const _gpsHydrateMock = function () {
    try {
      const st = _gpsGet();
      if (st.__tdMockHydrated) return;
      st.__tdMockHydrated = true;
      if (typeof _isDevUser === 'function' && !_isDevUser()) return;
      const saved = _gpsMockPref();
      if (!saved) return;
      const cur = st.mock == null ? {} : st.mock;
      const blank = !cur.enabled && cur.lat == null && cur.lon == null
        && (!cur.movement || cur.movement === 'none');
      if (!blank) return;
      if (saved.enabled || (saved.movement && saved.movement !== 'none')) {
        _gpsSet({ mock: saved });
      }
    } catch (_) { /* a preference that cannot be read is a preference unset */ }
  };
  const _gpsSet = function (patch, opts) {
    const st = Object.assign(_gpsGet(), patch == null ? {} : patch);
    try { if (typeof window !== 'undefined') window.__tdGpsState = st; } catch (_) {}
    // The simulator's settings survive the reload; a MOVING fix does not need
    // to — writing the store every simulated second is a quota gamble for no
    // benefit, so the step tick opts out (`opts.persistMock === false`).
    if (patch && typeof patch === 'object' && patch.mock && !(opts && opts.persistMock === false)) {
      _gpsPersistMock(st.mock);
    }
    _updateGpsPopover();
    _gpsNotify();
    _gpsEnsureMockMove();
    _gpsRecordBreadcrumb(st);
    return st;
  };
  /**
   * THE ONE RECORDER of where the user has been (user request 2026-11-28:
   * "record user's GPS movement and draw it in the map — 1 source of truth").
   *
   * The shell's GPS is the only thing that ever holds a fix, so it is the one
   * place a breadcrumb is appended. Persistence, throttling and the cap belong
   * to `js/gps-trail.mjs` (`td_gps_breadcrumbs`) — this only hands it the fix
   * through `GpsTrail.appendFix`, which is why every map (the Trip Route card,
   * the full route panel, the Map panel) can draw the SAME walk.
   *
   * Recording needs no separate switch and no trip: a connected GPS is already
   * the user's opt-in, and the store is local-only and capped. That policy was
   * always written down — but the gate below also demanded a RUNNING TRIP, so a
   * live map outside a trip drew a moving dot over empty ground (user report
   * 2026-11-28: "it doesn't leave any drawing of the previously walked route … we
   * need to record and paint and draw the user location's movements"). The
   * scoping is the STORE's job now: `GpsTrail` records under the trip's key when
   * one is running and under a session key otherwise, and a new trip still
   * starts a clean trail. No fix, no breadcrumb — nothing is invented from a
   * "searching" state.
   */
  const _gpsTripRecordingAllowed = function () {
    try {
      const st = _gpsGet();
      const eff = _gpsEffective();
      // "Is there a live position to record?" — the name is kept because the map
      // panel's dev recorder toggle reads it through the GPS API.
      return !!((st.mock && st.mock.enabled))
        || eff.status === 'connected'
        || st.status === 'connected';
    } catch (_) { return false; }
  };
  const _gpsRecordBreadcrumb = function (st) {
    try {
      if (typeof window === 'undefined' || !st) return;
      const GT = window.GpsTrail;
      if (GT && typeof GT.syncTrip === 'function') { try { GT.syncTrip(); } catch (_) {} }
      if (!GT || typeof GT.appendFix !== 'function') return;
      const mock = st.mock && st.mock.enabled ? st.mock : null;
      const connected = mock ? true : st.status === 'connected';
      if (!connected) return;
      const lat = Number(mock ? mock.lat : st.lat);
      const lon = Number(mock ? mock.lon : st.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      GT.appendFix({ lat: lat, lon: lon, accuracy: mock ? mock.accuracyM : st.accuracyM });
    } catch (_) { /* a breadcrumb is never worth breaking GPS over */ }
  };
  const _gpsEffective = function () {
    const st = _gpsGet();
    if (st.mock && st.mock.enabled) {
      return {
        status: 'connected',
        accuracyM: st.mock.accuracyM,
        lastFixAt: st.lastFixAt || Date.now(),
        lat: st.mock.lat,
        lon: st.mock.lon,
        speed: st.mock.speed,
        mock: true,
        movement: st.mock.movement || 'none'
      };
    }
    return {
      status: st.status,
      accuracyM: st.accuracyM,
      lastFixAt: st.lastFixAt,
      lat: st.lat,
      lon: st.lon,
      speed: st.speed,
      mock: false,
      movement: 'none'
    };
  };
  const _gpsStatusLabel = function (status, mock) {
    if (mock) return _gpsT('shell.gps.mock', 'Mock');
    if (status === 'connected') return _gpsT('shell.gps.connected', 'Connected');
    if (status === 'searching') return _gpsT('shell.gps.searching', 'Searching');
    if (status === 'blocked') return _gpsT('shell.gps.blocked', 'Permission needed');
    if (status === 'unavailable') return _gpsT('shell.gps.unavailable', 'Unavailable');
    return _gpsT('shell.gps.off', 'Off');
  };
  const _gpsStop = function () {
    try {
      const st = _gpsGet();
      if (st.watchId != null && typeof navigator !== 'undefined' && navigator.geolocation && typeof navigator.geolocation.clearWatch === 'function') {
        navigator.geolocation.clearWatch(st.watchId);
      }
      _gpsSet({ watching: false, watchId: null, status: (st.mock && st.mock.enabled) ? st.status : 'off' });
    } catch (_) {}
  };
  const _gpsHandlePos = function (pos) {
    try {
      const c = pos && pos.coords ? pos.coords : null;
      if (!c) return;
      _gpsSet({
        status: 'connected',
        accuracyM: Number.isFinite(c.accuracy) ? Math.round(c.accuracy) : null,
        lastFixAt: Date.now(),
        lat: Number.isFinite(c.latitude) ? c.latitude : null,
        lon: Number.isFinite(c.longitude) ? c.longitude : null,
        speed: Number.isFinite(c.speed) ? c.speed : null
      });
    } catch (_) {}
  };
  const _gpsHandleErr = function (err) {
    try {
      const code = err && err.code;
      // 1=PERMISSION_DENIED, 2=POSITION_UNAVAILABLE, 3=TIMEOUT
      if (code === 1) _gpsSet({ status: 'blocked', watching: false, watchId: null });
      else if (code === 2) _gpsSet({ status: 'unavailable' });
      else _gpsSet({ status: 'searching' });
    } catch (_) {}
  };
  const _gpsStart = function () {
    try {
      if (typeof navigator === 'undefined' || !navigator.geolocation || typeof navigator.geolocation.watchPosition !== 'function') {
        _gpsSet({ status: 'unavailable' });
        return;
      }
      const st = _gpsGet();
      if (st.watchId != null && typeof navigator.geolocation.clearWatch === 'function') {
        try { navigator.geolocation.clearWatch(st.watchId); } catch (_) {}
      }
      _gpsSet({ status: 'searching', watching: true });
      const id = navigator.geolocation.watchPosition(_gpsHandlePos, _gpsHandleErr, {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 15000
      });
      _gpsSet({ watchId: id, watching: true });
    } catch (_) {
      _gpsSet({ status: 'unavailable', watching: false, watchId: null });
    }
  };
  const _gpsFmtLast = function (ts) {
    if (!ts) return '—';
    const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (sec < 5) return _gpsT('shell.gps.justNow', 'Just now');
    if (sec < 60) return sec + 's';
    const min = Math.round(sec / 60);
    return min + 'm';
  };
  const _updateGpsPopover = function () {
    try {
      if (typeof document === 'undefined') return;
      const pop = document.getElementById('footer-gps-popover');
      const dot = document.getElementById('footer-gps-pill');
      const eff = _gpsEffective();
      const st = _gpsGet();
      const label = _gpsStatusLabel(eff.status, eff.mock);
      if (dot) {
        const dotStatus = eff.mock ? 'degraded'
          : (eff.status === 'connected' ? 'online'
            : (eff.status === 'searching' ? 'degraded'
              : (eff.status === 'off' ? 'off' : 'offline')));
        dot.setAttribute('data-status', dotStatus);
        const dotLabel = dot.querySelector('.topbar-status-dot-label');
        if (dotLabel) dotLabel.textContent = eff.mock ? 'GPS MOCK' : 'GPS';
      }
      if (!pop) return;
      const setTxt = (sel, val) => { const el = pop.querySelector(sel); if (el) el.textContent = val; };
      // A collapsed <details> keeps the diagnostics from burying the two numbers
      // a walker actually came for; `hidden` is the switch, never an inline
      // display, so the disclosure keeps its own state.
      const devTools = pop.querySelector('[data-gps-dev-tools]');
      if (devTools) {
        devTools.hidden = !_isDevUser();
        // The disclosure's own open state is a PREFERENCE (user request
        // 2026-11-29: "persist options"): the simulator tools a developer left
        // open came back shut after every reload. Restored once per popover
        // node — this update runs on every state change and must not fight the
        // reader's own toggle — and written back as they open or close it.
        if (!devTools.__tdOpenRestored) {
          devTools.__tdOpenRestored = true;
          let devOpen = false;
          try {
            const P = (typeof window !== 'undefined') ? window.GpsMockPrefs : null;
            devOpen = !devTools.hidden && !!(P && typeof P.readDevOpen === 'function'
              && P.readDevOpen(window.localStorage));
          } catch (_) { devOpen = false; }
          devTools.open = devOpen;
          try {
            devTools.addEventListener('toggle', function () {
              try {
                const P2 = (typeof window !== 'undefined') ? window.GpsMockPrefs : null;
                if (P2 && typeof P2.writeDevOpen === 'function') {
                  P2.writeDevOpen(!!devTools.open, window.localStorage);
                }
              } catch (_) { /* best-effort preference */ }
            });
          } catch (_) { /* no listener seam — the state still shows */ }
        }
        // A non-dev account never sees (or restores) the simulator kit.
        if (devTools.hidden && devTools.open) devTools.open = false;
      }
      const moveWrap = pop.querySelector('[data-gps-move-wrap]');
      if (moveWrap) moveWrap.hidden = !(st.mock && st.mock.enabled);
      // PACE and the recorded distance (user request: "ideally we should show
      // the current pace of the user there"). Both are the recorded trail's own
      // answer (`GpsTrail.currentPaceKph` / `trailStats`), the same source the
      // map draws, so this popover and the on-route HUD cannot disagree.
      const GT = (typeof window !== 'undefined') ? window.GpsTrail : null;
      let paceTxt = '—';
      try {
        const kph = (GT && typeof GT.currentPaceKph === 'function') ? GT.currentPaceKph() : null;
        if (kph === 0) paceTxt = _gpsT('shell.gps.stopped', 'Stopped');
        else if (typeof kph === 'number' && isFinite(kph)) {
          paceTxt = (Math.round(kph * 10) / 10).toFixed(1).replace('.', ',') + ' km/h';
        }
      } catch (_) { paceTxt = '—'; }
      setTxt('[data-gps-pace]', paceTxt);
      let trackTxt = '—';
      try {
        const fixes = (GT && typeof GT.getFixes === 'function') ? (GT.getFixes() || []) : [];
        if (fixes.length >= 2 && GT && typeof GT.trailStats === 'function') {
          const stats = GT.trailStats(fixes);
          const m = Number(stats && stats.distanceM);
          if (isFinite(m) && m > 0) {
            // Metres under a kilometre, one decimal above it — the same wording
            // the on-route HUD uses for a distance.
            trackTxt = m < 1000
              ? (Math.round(m) + ' m')
              : ((Math.round((m / 1000) * 10) / 10).toFixed(1).replace('.', ',') + ' km');
          } else {
            trackTxt = '0 m';
          }
        } else if (fixes.length === 1) {
          trackTxt = '0 m';
        }
      } catch (_) { trackTxt = '—'; }
      setTxt('[data-gps-track]', trackTxt);
      setTxt('[data-gps-state]', label);
      setTxt('[data-gps-status-text]', label);
      const stateEl = pop.querySelector('[data-gps-state]');
      if (stateEl) {
        const stateTone = (eff.status === 'connected' || eff.mock) ? 'online'
          : (eff.status === 'searching') ? 'degraded'
          : 'off';
        stateEl.setAttribute('data-net-state', stateTone);
      }
      setTxt('[data-gps-acc]', eff.accuracyM != null ? ('~' + Math.round(eff.accuracyM) + ' m') : '—');
      setTxt('[data-gps-last]', _gpsFmtLast(eff.lastFixAt));
      const coords = (Number.isFinite(eff.lat) && Number.isFinite(eff.lon))
        ? (eff.lat.toFixed(5) + ', ' + eff.lon.toFixed(5))
        : '—';
      setTxt('[data-gps-coords]', coords);
      const descEl = pop.querySelector('[data-gps-desc]');
      if (descEl) {
        const base = _gpsT('shell.gps.desc', 'Used to show your position and movement on the map.');
        const note = _gpsT('shell.gps.browserNote', 'In a browser, location access requires your permission and may depend on HTTPS and device settings.');
        descEl.textContent = base + ' ' + note;
      }
      const actionBtn = pop.querySelector('[data-gps-action="toggle"]');
      const actionLabel = pop.querySelector('[data-gps-action-label]');
      const isOn = !!st.watching || !!(st.mock && st.mock.enabled);
      if (actionLabel) actionLabel.textContent = isOn ? _gpsT('shell.gps.stop', 'Stop GPS') : _gpsT('shell.gps.enable', 'Enable GPS');
      if (actionBtn) actionBtn.setAttribute('aria-label', isOn ? _gpsT('shell.gps.stop', 'Stop GPS') : _gpsT('shell.gps.enable', 'Enable GPS'));
      const exportLabel = pop.querySelector('[data-gps-export-label]');
      const exportBtn = pop.querySelector('[data-gps-action="export-gpx"]');
      const exportTxt = _gpsT('shell.gps.exportGpx', 'Export GPX trail');
      if (exportLabel) exportLabel.textContent = exportTxt;
      if (exportBtn) exportBtn.setAttribute('aria-label', exportTxt);

      // Dev tools
      pop.querySelectorAll('[data-gps-mock]').forEach((btn) => {
        const on = btn.getAttribute('data-gps-mock') === ((st.mock && st.mock.enabled) ? 'on' : 'off');
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      pop.querySelectorAll('[data-gps-move]').forEach((btn) => {
        const on = btn.getAttribute('data-gps-move') === ((st.mock && st.mock.movement) || 'none');
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      const latInput = pop.querySelector('[data-gps-input="lat"]');
      const lonInput = pop.querySelector('[data-gps-input="lon"]');
      if (latInput && document.activeElement !== latInput) latInput.value = st.mock && st.mock.lat != null ? String(st.mock.lat) : '';
      if (lonInput && document.activeElement !== lonInput) lonInput.value = st.mock && st.mock.lon != null ? String(st.mock.lon) : '';
    } catch (_) { /* best-effort */ }
  };
  const _bindGpsPopoverActions = function (pop) {
    try {
      if (!pop || pop.__tdGpsBound) return;
      pop.__tdGpsBound = true;
      pop.addEventListener('click', function (ev) {
        const t = ev && ev.target;
        const actionBtn = t && t.closest ? t.closest('[data-gps-action="toggle"]') : null;
        if (actionBtn) {
          ev.stopPropagation();
          const st = _gpsGet();
          const isOn = !!st.watching || !!(st.mock && st.mock.enabled);
          if (isOn) {
            _gpsSetPrefEnabled(false);
            if (st.mock && st.mock.enabled) _gpsSet({ mock: Object.assign({}, st.mock, { enabled: false }) });
            _gpsStop();
          } else {
            _gpsSetPrefEnabled(true);
            _gpsStart();
          }
          _updateGpsPopover();
          return;
        }
        const exportBtn = t && t.closest ? t.closest('[data-gps-action="export-gpx"]') : null;
        if (exportBtn) {
          ev.stopPropagation();
          try {
            var GT = window.GpsTrail;
            if (GT && typeof GT.exportTrackGpx === 'function') {
              var tripName = '';
              try {
                var cs = (typeof window.tdTripConfirmState === 'object' && window.tdTripConfirmState) ? window.tdTripConfirmState : null;
                tripName = (cs && (cs.tripName || cs.name)) || '';
                if (!tripName && window.__tdAppState && window.__tdAppState.draft) tripName = window.__tdAppState.draft.tripName || window.__tdAppState.draft.name || '';
              } catch (_) {}
              GT.exportTrackGpx({ name: tripName || undefined });
            }
          } catch (_) {}
          return;
        }
        const mockBtn = t && t.closest ? t.closest('[data-gps-mock]') : null;
        if (mockBtn) {
          ev.stopPropagation();
          const on = mockBtn.getAttribute('data-gps-mock') === 'on';
          const st = _gpsGet();
          const eff = _gpsEffective();
          const seedLat = Number.isFinite(st.mock.lat) ? st.mock.lat : (Number.isFinite(eff.lat) ? eff.lat : st.mock.lat);
          const seedLon = Number.isFinite(st.mock.lon) ? st.mock.lon : (Number.isFinite(eff.lon) ? eff.lon : st.mock.lon);
          _gpsSet({
            lastFixAt: on ? Date.now() : st.lastFixAt,
            mock: Object.assign({}, st.mock, {
              enabled: on,
              lat: on ? seedLat : st.mock.lat,
              lon: on ? seedLon : st.mock.lon,
              heading: Number.isFinite(st.mock.heading) ? st.mock.heading : (Math.random() * Math.PI * 2)
            })
          });
          _updateGpsPopover();
          return;
        }
        const moveBtn = t && t.closest ? t.closest('[data-gps-move]') : null;
        if (moveBtn) {
          ev.stopPropagation();
          const st = _gpsGet();
          _gpsSet({ mock: Object.assign({}, st.mock, { movement: moveBtn.getAttribute('data-gps-move') || 'none' }) });
          _updateGpsPopover();
          return;
        }
        const applyBtn = t && t.closest ? t.closest('[data-gps-apply]') : null;
        if (applyBtn) {
          ev.stopPropagation();
          const latInput = pop.querySelector('[data-gps-input="lat"]');
          const lonInput = pop.querySelector('[data-gps-input="lon"]');
          const latN = latInput ? Number(latInput.value) : NaN;
          const lonN = lonInput ? Number(lonInput.value) : NaN;
          const st = _gpsGet();
          _gpsSet({
            lastFixAt: Date.now(),
            mock: Object.assign({}, st.mock, {
              enabled: true,
              lat: Number.isFinite(latN) ? latN : st.mock.lat,
              lon: Number.isFinite(lonN) ? lonN : st.mock.lon
            })
          });
          _closeGpsPopover();
          return;
        }
        const clearBtn = t && t.closest ? t.closest('[data-gps-clear]') : null;
        if (clearBtn) {
          ev.stopPropagation();
          const st = _gpsGet();
          // CLEAR means the blank row, never the saved one — `_gpsDefault()`
          // seeds the mock from storage now.
          _gpsSet({ mock: _gpsEmptyMock(), lastFixAt: st.lastFixAt });
          _updateGpsPopover();
        }
      });
    } catch (_) { /* best-effort */ }
  };
  const _openGpsPopover = function (dot) {
    try {
      if (typeof document === 'undefined') return;
      const body = document.getElementById('footer-gps-body');
      if (!body) return;
      const gpsRoot = document.getElementById('footer-gps-popover');
      if (gpsRoot) _bindGpsPopoverActions(gpsRoot);
      // The saved simulator settings are seeded on the FIRST look at the
      // section, not only when the state object was born — a shell that built
      // `window.__tdGpsState` before `js/gps-mock-prefs.mjs` loaded would
      // otherwise start from a blank mock and never notice the stored one.
      _gpsHydrateMock();
      body.hidden = false;
      if (dot) dot.setAttribute('aria-expanded', 'true');
      _updateGpsPopover();
      if (_gpsRefreshTimer) { try { clearInterval(_gpsRefreshTimer); } catch (_) {} }
      _gpsRefreshTimer = setInterval(function () {
        try {
          const p = document.getElementById('footer-net-popover');
          if (!p || p.hasAttribute('hidden') || body.hidden) { clearInterval(_gpsRefreshTimer); _gpsRefreshTimer = null; return; }
          _updateGpsPopover();
        } catch (_) {}
      }, 15000);
    } catch (_) { /* best-effort */ }
  };
  try {
    if (typeof window !== 'undefined') {
      window.TripDialedGps = {
        getSnapshot: function () { return _gpsEffective(); },
        subscribe: function (fn) {
          if (typeof fn !== 'function') return function () {};
          _gpsListeners.add(fn);
          try { fn(_gpsEffective()); } catch (_) {}
          return function () { _gpsListeners.delete(fn); };
        },
        start: _gpsStart,
        stop: _gpsStop,
        isTripRecordingAllowed: _gpsTripRecordingAllowed,
        setMock: function (patch) { const st = _gpsGet(); _gpsSet({ mock: Object.assign({}, st.mock, patch == null ? {} : patch) }); },
        getFix: function (opts) {
          const timeoutMs = Math.max(1000, Number(opts && opts.timeout) || 12000);
          return new Promise(function (resolve, reject) {
            try {
              const snap = _gpsEffective();
              if (snap && snap.status === 'connected' && Number.isFinite(snap.lat) && Number.isFinite(snap.lon)) {
                resolve({ lat: snap.lat, lon: snap.lon, accuracy: snap.accuracyM, lastFixAt: snap.lastFixAt });
                return;
              }
              let done = false;
              let timer = null;
              const unsub = window.TripDialedGps.subscribe(function (s) {
                if (done) return;
                if (s && s.status === 'connected' && Number.isFinite(s.lat) && Number.isFinite(s.lon)) {
                  done = true;
                  if (timer) clearTimeout(timer);
                  try { unsub(); } catch (_) {}
                  resolve({ lat: s.lat, lon: s.lon, accuracy: s.accuracyM, lastFixAt: s.lastFixAt });
                } else if (s && (s.status === 'blocked' || s.status === 'unavailable')) {
                  done = true;
                  if (timer) clearTimeout(timer);
                  try { unsub(); } catch (_) {}
                  reject(new Error(s.status));
                }
              });
              timer = setTimeout(function () {
                if (done) return;
                done = true;
                try { unsub(); } catch (_) {}
                const s2 = _gpsEffective();
                if (s2 && Number.isFinite(s2.lat) && Number.isFinite(s2.lon)) resolve({ lat: s2.lat, lon: s2.lon, accuracy: s2.accuracyM, lastFixAt: s2.lastFixAt });
                else reject(new Error('timeout'));
              }, timeoutMs);
              try { _gpsStart(); } catch (_) {}
            } catch (e) { reject(e); }
          });
        }
      };
    }
  } catch (_) {}
  // Default-on preference: auto-start only when permission is already granted,
  // so we never trigger a browser permission prompt on load.
  try {
    if (_gpsPrefEnabled() && !_gpsGet().watching) {
      if (typeof navigator !== 'undefined' && navigator.permissions && typeof navigator.permissions.query === 'function') {
        navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
          try { if (p && p.state === 'granted') _gpsStart(); } catch (_) {}
        }).catch(function () {});
      }
    }
  } catch (_) {}

  const _openNetPopover = function (dot) {
    try {
      // Plugin gate, with the Offline override: the badge is forced on while
      // the server is unreachable, and a visible status must stay operable.
      if (!_footerNetVisible()) return;
      if (typeof document === 'undefined' || !document.body || !dot) return;
      let pop = document.getElementById('footer-net-popover');
      if (!pop) {
        // Fresh render replaced the nodes after the last close — grab the
        // current popover from the brand's markup (single instance, topbar).
        pop = container ? container.querySelector('#footer-net-popover') : null;
      }
      if (!pop) return;
      _bindNetPopoverActions(pop);
      // GPS is a section inside this popover now: bind its delegated actions
      // and paint it whenever the combined surface opens.
      try {
        const gpsRoot = document.getElementById('footer-gps-popover');
        if (gpsRoot) _bindGpsPopoverActions(gpsRoot);
        _updateGpsPopover();
      } catch (_) { /* best-effort */ }
      // Move out of the clipped chrome into body, anchored just BELOW the
      // trigger via getBoundingClientRect (rail-ctx-menu pattern). The trigger
      // now lives in the topbar, so "above" would open off-screen.
      document.body.appendChild(pop);
      const rect = dot.getBoundingClientRect();
      pop.removeAttribute('hidden');
      pop.style.position = 'fixed';
      pop.style.top = (rect.bottom + 8) + 'px';
      pop.style.bottom = 'auto';
      // The trigger lives in the topbar BRAND, hard against the LEFT edge. The
      // old rule anchored the panel's RIGHT edge to the trigger, so on a 1280px
      // viewport its right edge landed ~130px from the left and the 260px card
      // opened ~130px off-screen (user report: "this shows offscreen"). Anchor
      // the LEFT edge to the trigger instead, then clamp: the measured width
      // keeps it inside the right edge on narrow viewports where the trigger
      // itself is near the middle.
      const popW = (pop.getBoundingClientRect && pop.getBoundingClientRect().width) || 360;
      const maxLeft = Math.max(8, (window.innerWidth || 0) - popW - 8);
      pop.style.right = 'auto';
      pop.style.left = Math.max(8, Math.min(rect.left, maxLeft)) + 'px';
      dot.setAttribute('aria-expanded', 'true');
      _updateNet();
      _updateGpsPopover();
      _checkNetDb(true); // fresh DB probe each time the popover opens
    } catch (_) { /* best-effort */ }
  };

  function render(mode) {
    // Localized "Report issue or feature" label. Resolves via the shell's
    // i18n bridge (window.globalT — index-shell.html) when available so
    // mode-change re-renders keep the translation; hardcoded English
    // fallback otherwise (same pattern as the shortcut hints).
    let reportLabel = 'Report issue or feature';
    try {
      if (window.globalT && typeof window.globalT === 'function') {
        const localized = window.globalT('shell.footer.report');
        if (localized && localized !== 'shell.footer.report') reportLabel = localized;
      }
    } catch (_) { /* best-effort */ }
    const safeReportLabel = String(reportLabel)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    let supportLabel = 'Support the app';
    try {
      if (window.globalT && typeof window.globalT === 'function') {
        const localized = window.globalT('shell.footer.support');
        if (localized && localized !== 'shell.footer.support') supportLabel = localized;
      }
    } catch (_) { /* best-effort */ }
    const safeSupportLabel = String(supportLabel)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    // Night-mode toggle state + label (user request, Off/On/Auto): the
    // footer cycle button reflects the persisted td_night_mode mode —
    // label names the mode (aria-pressed stays the EFFECTIVE state, so
    // auto reads pressed only while the sun window says night), and the
    // icon swaps per mode so the state reads without color alone.
    const nightMode = _nightModeGet();
    const nightOn = _nightModeEffective();
    const nightLabelKey = _nightModeLabelKey(nightMode);
    const nightEmoji = _nightModeEmoji(nightMode);
    const safeNightLabel = String(_topbarT(nightLabelKey, NIGHT_MODE_LABEL_FALLBACKS[nightMode] || NIGHT_MODE_LABEL_FALLBACKS.off))
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    // Build mode + version (user request: the footer should say whether
    // this is a production or development build, and which version).
    // The build injects the authoritative signals: __BUILD_STAMP.mode
    // (scripts/build-stamp.mjs via vite.config.mjs) and __APP_MODE.
    // An unstamped document is a dev render (BootLog.mjs reports it the
    // same way), so the fallback is Development, never a guessed
    // Production. The version is CLIENT_VERSION_ID (the ver.html stamp
    // regenerated every build); escape it like every innerHTML value.
    var _buildMode = 'development';
    try {
      var _stampMode = (window.__BUILD_STAMP && window.__BUILD_STAMP.mode) || window.__APP_MODE;
      if (_stampMode === 'production' || _stampMode === 'development') {
        _buildMode = _stampMode;
      } else if (typeof document !== 'undefined' && document.querySelector
        && document.querySelector('script[src*="@vite/client"]')) {
        _buildMode = 'development';
      } else if (typeof CLIENT_VERSION_ID !== 'undefined'
        && String(CLIENT_VERSION_ID).trim()
        && String(CLIENT_VERSION_ID).trim() !== 'local-dev') {
        _buildMode = 'production';
      }
    } catch (_) { /* best-effort — Development is the honest fallback */ }
    var alarmState = _footerAlarmsGet();
    // The quick-timer chips carry their state IN THE MARKUP, like the preset
    // toggles above: the running one is pressed and named "cancel", so the
    // first paint already says which timer is live and how to stop it.
    var _qRun = _footerQuickTimerEnd != null && _footerQuickTimerEnd > Date.now();
    var _qMin = _qRun ? _footerQuickTimerMin : null;
    // Escape AT the attribute boundary, through a call the attr-escaping gate
    // can see. Assigning the escaped text to a local first (`safe`) is
    // invisible to that gate: it reads a bare identifier in the attribute and
    // files it in the migration queue, so this chip added two entries for
    // values that were already escaped.
    var _escAttr = function (v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var _qChipAttrs = function (mins) {
      var on = _qMin != null && mins === _qMin;
      var label = on
        ? _topbarT('shell.footer.timerChipCancel', 'Cancel the {n}-minute timer').replace('{n}', String(mins))
        : _topbarT('shell.footer.timerChipStart', 'Start a {n}-minute timer').replace('{n}', String(mins));
      return ' aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + _escAttr(label) + '" title="' + _escAttr(label) + '"';
    };
    var _buildModeKey = _buildMode === 'production' ? 'shell.footer.buildProd' : 'shell.footer.buildDev';
    var _buildModeLabel = _buildMode === 'production' ? 'Production' : 'Development';
    var safeBuildModeLabel = String(_topbarT(_buildModeKey, _buildModeLabel))
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    var _buildVersion = (typeof CLIENT_VERSION_ID !== 'undefined' && String(CLIENT_VERSION_ID).trim())
      ? String(CLIENT_VERSION_ID).trim() : 'dev';
    var safeBuildVersion = String(_buildVersion)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    container.innerHTML = `
      <div class="footer-inner">
        <!-- Live current date + time pill (user request): the active-trip
             hero's now-clock moved here so the chrome strip always shows the
             clock while the workspace is in the deployed/trip-active mode.
             Ticks every second via the footer clock interval. -->
        <!-- Combined pill (user request): clock + alarms live in ONE capsule
             with a vertical separator between them, so they read as a single
             control pair instead of two chips. The GROUP owns the capsule
             chrome; .footer-now-sep is the divider (it hides together with the
             clock on narrow screens). Ids stay on the two controls — every
             listener and test still finds them. -->
        <div class="footer-now">
          <span id="footer-datetime" class="footer-datetime" role="button" tabindex="0" title="${_topbarT('shell.footer.datetimeTitle', 'Tap to switch 12h / 24h')}" aria-label="${_topbarT('shell.footer.datetimeAria', 'Current date and time — tap to switch 12h / 24h')}">
            <span class="footer-datetime-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg></span>
            <span class="footer-datetime-day">—</span>
            <span class="footer-datetime-sep" aria-hidden="true">·</span>
            <span class="footer-datetime-time">--:--:--</span>
          </span>
          <span class="footer-now-sep" aria-hidden="true"></span>
          <button type="button" class="footer-night footer-alarms-btn" id="footer-alarms-btn"
          aria-haspopup="true" aria-expanded="false" aria-controls="footer-alarms-popover"
          title="${_topbarT('shell.footer.alarms', 'Alarms and timers')}" aria-label="${_topbarT('shell.footer.alarms', 'Alarms and timers')}"
          data-i18n-aria-label="shell.footer.alarms">
          <!-- An alarm clock, NOT the topbar notifications bell (user report
               2026-11: "the bell icon is the same as our topbar's bell icon"):
               two different surfaces, two different meanings. Inline SVG so the
               glyph matches the shell icon weight and takes currentColor. -->
          <span class="footer-night-ico footer-alarms-ico" aria-hidden="true"><svg class="footer-alarms-svg" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="13" r="6.5"></circle><path d="M12 10.5V13l1.8 1.4"></path><path d="M6 4.6 4 6.6"></path><path d="M18 4.6l2 2"></path></svg></span>
          <span class="footer-alarms-countdown" aria-hidden="true">⋯</span>
          </button>
        </div>
        <div class="footer-alarms-popover" id="footer-alarms-popover" role="dialog" aria-label="${_topbarT('shell.footer.alarms.title', 'Alarms & timers')}" hidden="">
          <div class="footer-alarms-pop-head">
            <span class="footer-alarms-title" data-i18n="shell.footer.alarms.title">${_topbarT('shell.footer.alarms.title', 'Alarms & timers')}</span>
            <span class="footer-alarms-status" id="footer-alarms-status"></span>
          </div>
          <div class="footer-alarms-sec">
            <div class="footer-alarms-sec-label" data-i18n="shell.footer.alarms.presets">${_topbarT('shell.footer.alarms.presets', 'Presets')}</div>
            <div class="footer-alarms-row footer-alarms-row--stack">
              <button type="button" class="footer-alarms-toggle" data-alarm-preset="sunsetWarn" aria-pressed="${alarmState.sunsetWarn ? 'true' : 'false'}">
                <span class="footer-alarms-toggle-ico" aria-hidden="true">${(window.UL_ICONS && window.UL_ICONS.svgSunset) || '🌇'}</span>
                <span class="footer-alarms-toggle-label" data-i18n="shell.footer.alarm.sunset">${_topbarT('shell.footer.alarm.sunset', 'Warn before sunset')}</span>
                <span class="footer-alarms-toggle-state" aria-hidden="true"></span>
              </button>
              <button type="button" class="footer-alarms-toggle" data-alarm-preset="tripStart" aria-pressed="${alarmState.tripStart ? 'true' : 'false'}">
                <span class="footer-alarms-toggle-ico" aria-hidden="true">${(window.UL_ICONS && window.UL_ICONS.svgFootprints) || ''}</span>
                <span class="footer-alarms-toggle-label" data-i18n="shell.footer.alarm.trip">${_topbarT('shell.footer.alarm.trip', 'Alarm at trip start')}</span>
                <span class="footer-alarms-toggle-state" aria-hidden="true"></span>
              </button>
            </div>
          </div>
          <div class="footer-alarms-sec">
            <div class="footer-alarms-sec-label" data-i18n="shell.footer.timers">${_topbarT('shell.footer.timers', 'Quick timers')}</div>
            <div class="footer-alarms-row footer-alarms-row--timers">
              <button type="button" class="footer-alarms-chip" data-timer-min="5"${_qChipAttrs(5)}>5m</button>
              <button type="button" class="footer-alarms-chip" data-timer-min="15"${_qChipAttrs(15)}>15m</button>
              <button type="button" class="footer-alarms-chip" data-timer-min="30"${_qChipAttrs(30)}>30m</button>
              <button type="button" class="footer-alarms-chip" data-timer-min="60"${_qChipAttrs(60)}>1h</button>
            </div>
          </div>
          <div class="footer-alarms-sec">
            <div class="footer-alarms-sec-label" data-i18n="shell.footer.stopwatch">${_topbarT('shell.footer.stopwatch', 'Stopwatch')}</div>
            <div class="footer-alarms-row footer-alarms-row--stopwatch">
              <span class="footer-alarms-sw-readout" id="footer-sw-readout">00:00</span>
              <div class="footer-alarms-sw-actions">
                <button type="button" class="footer-alarms-chip footer-alarms-chip--action" id="footer-sw-toggle"><span id="footer-sw-label">${_topbarT('shell.footer.swStart', 'Start')}</span></button>
                <button type="button" class="footer-alarms-chip footer-alarms-chip--action footer-alarms-chip--muted" id="footer-sw-reset">${_topbarT('shell.footer.swReset', 'Reset')}</button>
              </div>
            </div>
          </div>
        </div>
        <!-- Night-mode toggle (user request): flips the app into a dark +
             red low-glare theme (html[data-night-mode] token overrides in
             index-shell.html) so it is easier to see at night and saves
             battery. Sits right of the clock pill. -->
        <button type="button" class="footer-night" id="footer-night-toggle"
          title="${safeNightLabel}" aria-label="${safeNightLabel}" aria-pressed="${nightOn ? 'true' : 'false'}"
          data-i18n-aria-label="${nightLabelKey}">
          <span class="footer-night-ico" aria-hidden="true">${nightEmoji}</span>
        </button>
        ${shortcutsHtml(mode)}
        <!-- ONE right-justified meta cluster (user request 2026-11): build +
             report + network are grouped and pinned right, with hairline
             dividers saying they are three different answers, not three
             unrelated widgets. -->
        <span class="footer-end">
        <span class="footer-right">
          <span class="footer-build-info footer-build-chip" id="footer-build" role="button" tabindex="0" hidden aria-hidden="true"
            title="${_topbarT('shell.footer.buildCopyHint', 'Build {version} · {mode} — click to copy the version').replace('{version}', safeBuildVersion).replace('{mode}', safeBuildModeLabel)}"
            aria-label="Build ${safeBuildVersion}, ${safeBuildModeLabel}"
            data-build-version="${safeBuildVersion}">
            <span class="footer-build-dot" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="8" height="8" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8"></circle></svg></span>
            <!-- "Build" names what the word after it IS (user report 2026-11:
                 a bare "Production" told a reader nothing). The version stays
                 in the tooltip and on the clipboard. -->
            <span class="footer-build-label" data-i18n="shell.footer.buildLabel">${_topbarT('shell.footer.buildLabel', 'Build')}</span>
            <span class="footer-build-sep" aria-hidden="true">·</span>
            <span class="footer-build-mode" data-build-mode="${_buildMode}" data-i18n="${_buildModeKey}">${safeBuildModeLabel}</span>
          </span>
          <span class="footer-divider" aria-hidden="true"></span>
          <button type="button" class="footer-support" id="footer-support"
            title="${safeSupportLabel}" aria-label="${safeSupportLabel}"
            data-i18n-title="shell.footer.support" data-i18n-aria-label="shell.footer.support">
            <span aria-hidden="true">${(window.UL_ICONS && window.UL_ICONS.svgCoffee) || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17 8h1a3 3 0 0 1 0 6h-1"></path><path d="M4 8h13v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"></path><path d="M7 2v2"></path><path d="M11 2v2"></path></svg>'}</span>
            <span data-i18n="shell.footer.support">${safeSupportLabel}</span>
          </button>
          <button type="button" class="footer-report" id="footer-report"
            title="${safeReportLabel}" aria-label="${safeReportLabel}"
            data-i18n-title="shell.footer.report" data-i18n-aria-label="shell.footer.report">
            <span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"></path></svg></span>
            <span data-i18n="shell.footer.report">${safeReportLabel}</span>
          </button>
        </span>
        </span>
      </div>
    `;
    // Wire the Report button click → existing FEEDBACK & BUG REPORTS modal
    // (globalOpenAccountFeedbackModal, ModalsController.html). Each render
    // replaces the button node, so a fresh listener here is safe (no
    // accumulation). Best-effort guard mirrors the topbar pill wiring —
    // the shell test sandbox's mock DOM lacks addEventListener.
    try {
      const supportBtn = container.querySelector('#footer-support');
      if (supportBtn) {
        supportBtn.addEventListener('click', function () {
          try {
            if (typeof window.openSupportQrModal === 'function') {
              window.openSupportQrModal();
              return;
            }
            if (typeof window.globalOpenSupportQrModal === 'function') {
              window.globalOpenSupportQrModal();
              return;
            }
          } catch (_) { /* fall through */ }
          try { window.open('https://www.buymeacoffee.com/atb1983', '_blank', 'noopener,noreferrer'); } catch (_) {}
        });
      }
    } catch (_) { /* best-effort — mock DOM lacks addEventListener */ }
    try {
      const reportBtn = container.querySelector('#footer-report');
      if (reportBtn) {
        reportBtn.addEventListener('click', function () {
          // The FEEDBACK & BUG REPORTS modal is always loaded on the shell
          // page (ModalsController.html), so a missing opener is effectively
          // unreachable — fail silently rather than surface a hardcoded,
          // non-localized toast.
          try {
            if (typeof window.globalOpenAccountFeedbackModal === 'function') {
              window.globalOpenAccountFeedbackModal();
            }
          } catch (_) { /* best-effort */ }
        });
      }
    } catch (_) { /* best-effort — mock DOM lacks addEventListener */ }
    // Night-mode cycle (user request): clicking the moon button walks
    // off → on → auto → off through the ONE writer (_nightModeSet):
    // persists td_night_mode, applies html[data-night-mode] + the
    // theme-color meta, (re)schedules the auto tick, and repaints the
    // button (label / pressed / icon). The container reference is the
    // repaint target for later auto flips — each render replaces the
    // button NODE, so the paint re-queries through it; a fresh listener
    // per render is safe (no accumulation). Enter/Space is native.
    try {
      _nightFooterContainer = container;
      const nightBtn = container.querySelector('#footer-night-toggle');
      if (nightBtn) {
        nightBtn.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          _nightModeCycle();
        });
      }
    } catch (_) { /* best-effort — mock DOM lacks addEventListener */ }
    // Network configuration / cached data actions. Bound via delegation on the
    // popover so clicks still work when the node is moved to document.body.
    try {
      var _netPopForBind = container.querySelector('#footer-net-popover') || (typeof document !== 'undefined' ? document.getElementById('footer-net-popover') : null);
      _bindNetPopoverActions(_netPopForBind);
    } catch (_) { /* best-effort — mock DOM lacks addEventListener */ }
    // WiFi-only / WiFi+Data / Offline — ONE delegated document handler, scoped
    // to the segment. The buttons are rendered into the TOPBAR brand (and the
    // popover is moved into document.body while open), so the old footer-scoped
    // binding matched nothing and the control was inert (user report
    // 2026-11-22).
    // Scoped by `.footer-net-mode-seg` because the Network config panel's
    // switches reuse `data-net-mode` for different facts (allowMobileData,
    // saveData, offline support) and must not be read as this quick toggle.
    // The popover's own handler applies the mode first and stops propagation;
    // this fallback covers a popover rendered after this render.
    try {
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function'
          && document.__tdNetModeWired !== true) {
        document.__tdNetModeWired = true;
        document.addEventListener('click', function (ev) {
          const t = ev && ev.target;
          const btn = t && t.closest ? t.closest('[data-net-mode]') : null;
          // Only the SEGMENT's buttons are this quick toggle; the Network config
          // panel reuses the attribute for its own switches.
          const seg = btn && btn.closest ? btn.closest('.footer-net-mode-seg') : null;
          if (!seg) return;
          if (ev) ev.stopPropagation();
          _applyNetMode(btn.getAttribute('data-net-mode'));
        });
      }
    } catch (_) { /* best-effort — mock DOM lacks addEventListener */ }
    // Paint the stored mode as soon as the segment exists, so a saved
    // "WiFi only" is not rendered as the markup's default "WiFi + Data".
    try { _paintNetMode(null); } catch (_) { /* best-effort */ }
    // Network status dot → popover toggle. Each render replaces the nodes,
    // so a fresh listener here is safe (no accumulation). Clicking the dot
    // while the popover is open closes it (aria-expanded tracks state); an
    // outside-click document listener (wired once per mount below) closes it
    // when the user taps anywhere else.
    // CLIPPING GUARD: the footer is `overflow: hidden`, so the popover is
    // moved to document.body with fixed positioning when opened (same
    // pattern as rail-ctx-menu) — a child of the footer would be clipped.
    try {
      _closeNetPopover(); // clean any popover orphaned in body by a prior open
      _closeGpsPopover();
      // The surface is the topbar brand's (user request), so wiring resolves
      // it in the document rather than in this footer container.
      const netRoot = document.getElementById('footer-net');
      _setFooterNetworkVisibility(netRoot, _footerNetVisible());
      const netDot = document.getElementById('footer-status-dot');
      if (netDot && netDot.getAttribute('data-td-net-wired') !== 'true') {
        netDot.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          if (netDot.getAttribute('aria-expanded') === 'true') {
            _closeNetPopover();
          } else {
            _closeGpsPopover();
            _openNetPopover(netDot);
          }
        });
        netDot.setAttribute('data-td-net-wired', 'true');
      }
      // The GPS pill sits inside the combined network popover now and expands
      // the GPS section in place (no second popover).
      const gpsDot = document.getElementById('footer-gps-pill');
      if (gpsDot && gpsDot.getAttribute('data-td-gps-wired') !== 'true') {
        gpsDot.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          if (gpsDot.getAttribute('aria-expanded') === 'true') {
            _closeGpsPopover();
          } else {
            _openGpsPopover(gpsDot);
          }
        });
        gpsDot.setAttribute('data-td-gps-wired', 'true');
      }
      try { _bindGpsPopoverActions(document.getElementById('footer-gps-popover')); } catch (_) {}
      _updateGpsPopover();
    } catch (_) { /* best-effort — mock DOM lacks addEventListener */ }
    // Alarms bell + popover controls (timers/alarms). Each render replaces
    // the nodes, so listeners are re-wired on every render; the popover
    // itself is moved to body when opened (same clipping guard as net).
    try {
      _footerCloseAlarmsPopover();
      var alarmsBtn = container.querySelector('#footer-alarms-btn');
      if (alarmsBtn && typeof alarmsBtn.addEventListener === 'function' && alarmsBtn.getAttribute('data-td-alarms-wired') !== 'true') {
        alarmsBtn.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          var open = alarmsBtn.getAttribute('aria-expanded') === 'true';
          if (open) _footerCloseAlarmsPopover();
          else _footerOpenAlarmsPopover(alarmsBtn);
        });
        alarmsBtn.setAttribute('data-td-alarms-wired', 'true');
      }
      var presetToggles = container.querySelectorAll('[data-alarm-preset]');
      (presetToggles || []).forEach(function (btn) {
        if (!btn || typeof btn.addEventListener !== 'function') return;
        var preset = btn.getAttribute ? btn.getAttribute('data-alarm-preset') : null;
        var cur = _footerAlarmsGet();
        var on = preset === 'sunsetWarn' ? cur.sunsetWarn : cur.tripStart;
        try { btn.setAttribute('aria-pressed', on ? 'true' : 'false'); } catch (_) {}
        btn.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          try {
            var nowOn = !(btn.getAttribute('aria-pressed') === 'true');
            var patch = preset === 'sunsetWarn' ? { sunsetWarn: nowOn } : { tripStart: nowOn };
            _footerAlarmsSet(patch);
            btn.setAttribute('aria-pressed', nowOn ? 'true' : 'false');
            _footerPaintAlarms(new Date());
            _footerPaintNextEvent(new Date());
          } catch (_) {}
        });
      });
      var timerChips = container.querySelectorAll('[data-timer-min]');
      (timerChips || []).forEach(function (btn) {
        if (!btn || typeof btn.addEventListener !== 'function') return;
        // The RUNNING chip is selected from the first paint (the ticker keeps
        // it current): the pressed state and the cancel name belong in the
        // render, not only in a later clock tick.
        var mins0 = parseInt(btn.getAttribute('data-timer-min'), 10) || 0;
        var run0 = _footerQuickTimerEnd != null && _footerQuickTimerEnd > Date.now();
        var on0 = run0 && mins0 > 0 && mins0 === _footerQuickTimerMin;
        try {
          btn.setAttribute('aria-pressed', on0 ? 'true' : 'false');
          var label0 = on0
            ? _topbarT('shell.footer.timerChipCancel', 'Cancel the {n}-minute timer').replace('{n}', String(mins0))
            : _topbarT('shell.footer.timerChipStart', 'Start a {n}-minute timer').replace('{n}', String(mins0));
          btn.setAttribute('aria-label', label0);
          btn.setAttribute('title', label0);
        } catch (_) {}
        btn.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          try {
            var mins = parseInt(btn.getAttribute('data-timer-min'), 10) || 0;
            if (mins > 0) {
              var running = _footerQuickTimerEnd != null && _footerQuickTimerEnd > Date.now();
              var same = running && mins === _footerQuickTimerMin;
              if (same) {
                // Same chip, already running → it is a TOGGLE: cancel.
                _footerQuickTimerEnd = null;
                _footerQuickTimerMin = null;
                _footerQuickTimerSave(null);
              } else {
                _footerQuickTimerEnd = Date.now() + mins * 60000;
                _footerQuickTimerMin = mins;
                _footerQuickTimerSave(_footerQuickTimerEnd, mins);
              }
              _footerPaintNextEvent(new Date());
              _footerPaintAlarms(new Date());
            }
          } catch (_) {}
        });
      });
      var swToggle = container.querySelector('#footer-sw-toggle');
      if (swToggle && typeof swToggle.addEventListener === 'function') {
        swToggle.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          try {
            if (_footerSwStartedAt != null) {
              _footerSwElapsedMs += Math.max(0, Date.now() - _footerSwStartedAt);
              _footerSwStartedAt = null;
            } else {
              _footerSwStartedAt = Date.now();
            }
            _footerSwSave();
            _footerPaintAlarms(new Date());
            _footerPaintNextEvent(new Date());
          } catch (_) {}
        });
      }
      var swReset = container.querySelector('#footer-sw-reset');
      if (swReset && typeof swReset.addEventListener === 'function') {
        swReset.addEventListener('click', function (ev) {
          if (ev) ev.stopPropagation();
          try {
            _footerSwElapsedMs = 0;
            _footerSwStartedAt = null;
            _footerSwSave();
            _footerPaintAlarms(new Date());
            _footerPaintNextEvent(new Date());
          } catch (_) {}
        });
      }
      // Build chip: click/Enter/Space copies the build version (the version
      // stays out of the strip; feedback diagnostics carry it too).
      var buildChip = container.querySelector('#footer-build');
      if (buildChip && typeof buildChip.addEventListener === 'function') {
        var copyBuildVersion = function (ev) {
          if (ev) ev.stopPropagation();
          try {
            var v = buildChip.getAttribute ? buildChip.getAttribute('data-build-version') : null;
            if (!v) return;
            var done = function () {
              try {
                if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
                  window.globalShowToast(_topbarT('shell.footer.buildCopied', 'Build version copied'), 'info');
                }
              } catch (_) {}
            };
            if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
              navigator.clipboard.writeText(v).then(done, done);
            } else {
              done();
            }
          } catch (_) {}
        };
        buildChip.addEventListener('click', copyBuildVersion);
        buildChip.addEventListener('keydown', function (ev) {
          if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
            if (typeof ev.preventDefault === 'function') ev.preventDefault();
            copyBuildVersion(ev);
          }
        });
      }
      _footerPaintAlarms(new Date());
      _footerPaintNextEvent(new Date());
    } catch (_) { /* best-effort — mock DOM lacks addEventListener */ }
  }

  // Ensure the persisted night-mode preference is applied to the document:
  // the EFFECTIVE state (auto is evaluated against real coordinates) plus
  // the auto scheduler — the boot script in index-shell.html also applies
  // the pre-paint frame with its fixed clock-window fallback; this keeps a
  // re-mounted footer from ever disagreeing with the stored value.
  _nightModeSync();
  // Restore a persisted quick timer (refresh / navigation must not
  // silently disarm it). An end already in the past fires once on the
  // first clock tick via _footerCheckAlarms.
  try {
    var _restoredTimer = _footerQuickTimerLoad();
    if (_restoredTimer != null) {
      _footerQuickTimerEnd = _restoredTimer;
      _footerQuickTimerMin = _footerQuickTimerLoadMin();
    }
  } catch (_) {}
  // Restore the persisted stopwatch BEFORE render, so the first paint shows
  // the real value instead of a 00:00 flash — and a stopwatch that was
  // running when the app closed keeps counting through the downtime.
  try {
    var _restoredSw = _footerSwLoad();
    if (_restoredSw) {
      _footerSwElapsedMs = _restoredSw.ms;
      _footerSwStartedAt = _restoredSw.at;
    }
  } catch (_) {}
  const initial = (window.globalShellMode && window.globalShellMode.currentMode) || 'dashboard';
  render(initial);
  _startFooterClock();
  _wireFooterClockToggle();
  if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
    window.globalShellMode.onChange(function (mode) {
      render(mode);
      // render() replaces the #footer-datetime node, which drops the
      // click/keydown toggle — re-wire on the fresh pill every time.
      _wireFooterClockToggle();
      _refreshFooterClock();
    });
  }
  // Expose a narrow refresh seam for the plugin manager. Preference toggles
  // update local state synchronously, so the footer must react in the same
  // tick instead of waiting for a full shell remount.
  try {
    TripDialed.register('globalRefreshFooterNetworkState', function () {
      const netRoot = document.getElementById('footer-net');
      const enabled = _footerNetVisible();
      _setFooterNetworkVisibility(netRoot, enabled);
      if (!enabled) _closeNetPopover();
    });
  } catch (_) { /* best-effort */ }

    // Live network state — refresh the dot LED + label + popover values from
    // ConnectionMonitor on every snapshot change (subscribe once per mount;
    // the callbacks re-query the current DOM nodes so re-renders stay in sync).
    try {
      if (typeof window !== 'undefined' && window.ConnectionMonitor && typeof window.ConnectionMonitor.onChange === 'function') {
        window.ConnectionMonitor.onChange(function (snap) {
          _updateNet();
          // Browser just came back (or left) — force a health probe so the
          // bottom bar's server-reach flag is not stuck on the pre-drop answer
          // for up to 15s. The throttle inside _checkNetDb still bounds a
          // burst of monitor events to one request per window when force=true
          // is not used on every event; only the status EDGE forces.
          try {
            if (snap && snap.status && snap.status !== 'offline') _checkNetDb(true);
          } catch (_) { /* best-effort */ }
        });
      }
    if (typeof window !== 'undefined' && window.NetworkMonitor && typeof window.NetworkMonitor.onUpdate === 'function') {
      window.NetworkMonitor.onUpdate(_updateNet);
    }
    if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.onChange === 'function') {
      window.OfflineQueueService.onChange(_updateNet);
    }
    _updateNet();
    _checkNetDb(true);
    // Periodic server-reach poll. ConnectionMonitor only fires on browser
    // online/offline/effectiveType changes — a server that dies under a still-
    // green monitor would never repaint the bottom bar without this tick.
    // `_checkNetDb` self-throttles to 15s, so a tighter interval is harmless;
    // one footer mount owns the interval (re-mounts replace it).
    try {
      if (_footerHealthInterval) { clearInterval(_footerHealthInterval); _footerHealthInterval = null; }
      if (typeof setInterval === 'function') {
        _footerHealthInterval = setInterval(function () {
          try { _checkNetDb(false); _updateNet(); } catch (_) { /* best-effort */ }
        }, 15000);
      }
    } catch (_) { /* best-effort */ }
    // Outside-click + Escape close (single mount-level listener).
    if (typeof document !== 'undefined') {
      document.addEventListener('click', function (ev) {
        try {
          const dot = document.getElementById('footer-status-dot');
          const pop = document.getElementById('footer-net-popover');
          if (!dot || !pop || pop.hasAttribute('hidden')) return;
          const t = ev && ev.target;
          if (t && (dot.contains(t) || pop.contains(t))) return;
          _closeNetPopover();
        } catch (_) { /* best-effort */ }
      });
      document.addEventListener('keydown', function (ev) {
        if (!ev || ev.key !== 'Escape') return;
        try {
          const pop = document.getElementById('footer-net-popover');
          if (!pop || pop.hasAttribute('hidden')) return;
          _closeNetPopover();
        } catch (_) { /* best-effort */ }
      });
      document.addEventListener('click', function (ev) {
        try {
          const btn = container ? container.querySelector('#footer-alarms-btn') : null;
          const pop = document.getElementById('footer-alarms-popover');
          var hidden = true;
          try { hidden = !pop || (pop.hasAttribute && pop.hasAttribute('hidden')); } catch (_) { hidden = true; }
          if (hidden) return;
          const t = ev && ev.target;
          if (btn && pop && t && (btn.contains && btn.contains(t))) return;
          if (pop && t && pop.contains && pop.contains(t)) return;
          _footerCloseAlarmsPopover();
        } catch (_) { /* best-effort */ }
      });
      document.addEventListener('keydown', function (ev) {
        if (!ev || ev.key !== 'Escape') return;
        try {
          const pop = document.getElementById('footer-alarms-popover');
          var h2 = true;
          try { h2 = !pop || (pop.hasAttribute && pop.hasAttribute('hidden')); } catch (_) { h2 = true; }
          if (h2) return;
          _footerCloseAlarmsPopover();
        } catch (_) { /* best-effort */ }
      });
    }
  } catch (_) { /* best-effort */ }
}

// A.9 PR-N — keyboard shortcuts for Trip Designer mode. Fires only when
// shell mode === 'designing'. Maps:
//   ⌘S  → Save as Preset (click #td-btn-preset)
//   ⌘↩  → Deploy (click #td-btn-create, only when not aria-disabled)
//   ⌘1-4 → Scroll + focus the section heading
// Shortcuts are chrome (per the A.7 / A.8 reviewer recommendation that
// chrome owns chrome); TripDesignerView.mjs doesn't need to know about
// them.
function globalMountKeyboardShortcuts() {
  if (typeof document === 'undefined') return;
  document.addEventListener('keydown', function (ev) {
    if (!ev || (!ev.metaKey && !ev.ctrlKey)) return;
    var target = ev.target;
    // Don't intercept when user is typing in an input, textarea, or contenteditable
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }
    var currentMode = (window.globalShellMode && window.globalShellMode.currentMode) || 'dashboard';
    var key = (ev.key || '').toLowerCase();
    try {
      if (currentMode === 'designing') {
        if (key === 's') {
          ev.preventDefault();
          var btn = document.getElementById('td-btn-preset');
          if (btn) btn.click();
        } else if (key === 'enter') {
          ev.preventDefault();
          var createBtn = document.getElementById('td-btn-create');
          if (createBtn && createBtn.getAttribute('aria-disabled') !== 'true') createBtn.click();
        } else if (key === '1' || key === '2' || key === '3' || key === '4') {
          ev.preventDefault();
          var map = { '1': 'td-sec-where', '2': 'td-sec-what', '3': 'td-sec-when', '4': 'td-sec-cond' };
          var sec = document.getElementById(map[key]);
          if (sec) {
            sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
            var heading = sec.querySelector('.title');
            if (heading && typeof heading.focus === 'function') heading.focus();
          }
        }
      } else if (currentMode === 'deployed') {
        if (key === 'g') {
          ev.preventDefault();
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('gear-closet');
          }
        } else if (key === 'j') {
          ev.preventDefault();
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('journal');
          }
        } else if (key === 'b') {
          ev.preventDefault();
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('briefing');
          }
        } else if (key === 'd') {
          ev.preventDefault();
          var depBtn = document.getElementById('at-btn-deploy') || document.getElementById('td-btn-create');
          if (depBtn) depBtn.click();
        }
      } else {
        // Dashboard mode
        if (key === 'n' || key === 'd') {
          ev.preventDefault();
          var goDesigner = function () {
            if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
              window.globalShellMode.set('designing');
            } else if (typeof window.globalChangeStep === 'function') {
              window.globalChangeStep('tripDesigner');
            }
          };
          // Shared create-trip gate: confirm discard of an active trip first.
          if (typeof window.globalConfirmTripCreation === 'function') {
            window.globalConfirmTripCreation(goDesigner);
          } else {
            goDesigner();
          }
        } else if (key === 'f') {
          ev.preventDefault();
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('favourites');
          } else if (typeof window.globalOpenFavouritesPanelInline === 'function') {
            window.globalOpenFavouritesPanelInline();
          }
        } else if (key === ',') {
          ev.preventDefault();
          if (typeof window.globalOpenPreferencesModal === 'function') {
            window.globalOpenPreferencesModal();
          } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('preferences');
          }
        }
      }
    } catch (err) { console.warn('[ChromeMounts] shortcut handler threw:', err); }
  });
}

/**
 * Reactive observer — update weather-dependent topbar chips
 * (#topbar-weather) in
 * real-time when the weather plugin is toggled in Preferences, without
 * needing a page reload or a globalRefreshTopbarData call.
 *
 * Two mechanisms cover both same-tab and cross-tab toggles:
 *   1. Poll `localStorage.plugin_weather` every 2s (same-tab)
 *   2. Listen for the native `storage` event (cross-tab)
 *
 * Cheap: caches the last-known value and only touches the DOM when
 * the cached value differs from the live read.
 */
(function globalMountWeatherPluginObserver() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var _cachedWeatherOn = null;
  var _initialized = false;

  function _refreshWeatherChipVisibility() {
    var weatherOn = _isWeatherPluginEnabled();

    // First call: cache the value but DO NOT write to the DOM. The mount
    // and refresh paths already set the correct initial display based on
    // real data availability (e.g. the temp span inside #topbar-weather
    // stays at '—°' until real temperature data arrives via cfg.temperature). This observer is
    // purely reactive — it only updates DOM when the plugin toggle state
    // *changes* from its initial value.
    if (!_initialized) {
      _cachedWeatherOn = weatherOn;
      _initialized = true;
      return;
    }

    if (weatherOn === _cachedWeatherOn) return;  // no change
    _cachedWeatherOn = weatherOn;

    // Re-render the pill through the state renderer — it owns the pill's
    // visibility (hidden when the plugin is off) AND its CTA/live content,
    // so a plugin toggle flips the whole pill instead of just its display.
    try {
      var _topbarEl = document.getElementById('shell-topbar');
      if (_topbarEl && typeof _renderTopbarWeatherState === 'function') _renderTopbarWeatherState(_topbarEl);
    } catch (_) { /* best-effort */ }

  }

  // Cross-tab: native storage event fires in OTHER tabs when
  // localStorage.setItem is called. Only react to plugin_weather.
  try {
    window.addEventListener('storage', function (e) {
      if (e.key === 'plugin_weather') _refreshWeatherChipVisibility();
    });
  } catch (_) { /* best-effort */ }

  // Same-tab: poll every 2s (cache prevents unnecessary DOM writes).
  _refreshWeatherChipVisibility();
  setInterval(_refreshWeatherChipVisibility, 2000);
})();

// ── Notification bell visibility (plugin toggle) ───────────────────────
// The topbar owns the badge, while Preferences owns the persisted toggle.
// React to the canonical same-tab event and the browser storage event for
// other tabs; the mount path above also resolves the initial state.
(function globalMountNotificationsPluginObserver() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  function _refreshNotifBadgeVisibility() {
    try {
      var notifBell = document.getElementById('topbar-notifications');
      if (!notifBell) return;
      _setTopbarNotificationVisibility(notifBell, _isNotificationsPluginEnabled());
    } catch (_) { /* best-effort */ }
  }
  try {
    window.addEventListener('storage', function (e) {
      if (e.key === 'plugin_notifications') _refreshNotifBadgeVisibility();
    });
  } catch (_) { /* best-effort */ }
  try {
    if (window.globalAppEventBus && typeof window.globalAppEventBus.on === 'function') {
      window.globalAppEventBus.on('plugin:toggled', function (payload) {
        var ids = payload && Array.isArray(payload.pluginIds)
          ? payload.pluginIds
          : [payload && (payload.pluginId || payload.id)];
        if (ids.indexOf('notifications') !== -1) _refreshNotifBadgeVisibility();
      });
    }
  } catch (_) { /* best-effort */ }
  _refreshNotifBadgeVisibility();
})();

/**
 * globalAnimateCanvasEnter — play the canvas entrance animation after a
 * view mounts into #shell-canvas (user request: navigation between the
 * Trip Designer / Active Trip / Dashboard should feel directional).
 *
 * Direction decides the slide:
 *   'fwd'  — NEXT navigation (dashboard → designing → deployed): the new
 *            view slides in from the right.
 *   'back' — BACK navigation (any → dashboard, deployed → designing): the
 *            new view also enters from the right moving left.
 *
 * When no explicit direction is given, it is derived from
 * globalShellMode.previousMode (dashboard < designing < deployed): moving
 * forward in the chain slides from the right, moving back slides from the
 * left — correct in every transition.
 *
 * The CSS classes (.td-canvas-enter-fwd / -back + keyframes, reduced-motion
 * guard) live in src/shell/chrome/Shell.html next to the #shell-canvas
 * rule. The class is removed on animationend (with a timeout fallback) so
 * a re-mount can restart it cleanly.
 */
var _canvasEnterCleanup = null;
var _canvasEnterTimer = null;
// Module scope, not a local of globalAnimateCanvasEnter: the teardown above
// needs the PREVIOUS run's listener to remove it, and a `var` declared inside
// the function would be undefined there on every call (hoisted fresh each time),
// so each navigation would leak one listener.
var _canvasEnterOnEnd = null;
function globalAnimateCanvasEnter(dir) {
  if (typeof document === 'undefined') return;
  var canvas = document.getElementById('shell-canvas');
  if (!canvas || !canvas.classList || typeof canvas.classList.add !== 'function') return;
  if (typeof dir !== 'string') {
    // Derive from the mode transition order (dashboard < designing < deployed).
    var sm = (typeof window !== 'undefined' && window.globalShellMode) || null;
    var order = { dashboard: 0, designing: 1, deployed: 2 };
    var cur = (sm && sm.currentMode) ? order[sm.currentMode] : 0;
    var prev = (sm && sm.previousMode) ? order[sm.previousMode] : 0;
    dir = (cur !== undefined && prev !== undefined && cur < prev) ? 'back' : 'fwd';
  }
  // Start the entrance on the next frame in a browser: the view's onChange
  // handler still runs synchronous work after inserting its HTML. Adding the
  // animation class now would start the clock before that work finishes, so
  // the animation freezes mid-flight and then jumps (the jerky transition).
  // One rAF lets the mount task finish first; the loading bar stays up until
  // then. Hosts without rAF (unit tests) apply it immediately.
  var _applyCanvasEnter = function () {
  // The view mounted: retire the navigation loading bar. This function is the
  // ONE owner of the canvas entrance animation; ShellMode only paints the bar.
  try {
    canvas.classList.remove('shell-view-loading');
    var sh = document.getElementById('shell');
    if (sh && sh.classList) sh.classList.remove('shell-view-loading');
  } catch (_) {}
  try {
    var smClr = (typeof window !== 'undefined' && window.globalShellMode) || null;
    if (smClr && typeof smClr._clearCanvasTransition === 'function') smClr._clearCanvasTransition();
  } catch (_) {}
  var cls = dir === 'back' ? 'td-canvas-enter-back' : 'td-canvas-enter-fwd';
  canvas.classList.remove('td-canvas-enter-fwd', 'td-canvas-enter-back');
  if (typeof canvas.offsetWidth === 'number') void canvas.offsetWidth; // restart animation on quick re-mounts
  canvas.classList.add(cls);
  // Tear down any previous animation's listeners + fallback timer so a
  // quick re-mount can never have a STALE timer fire the NEW cleanup and
  // cut the new animation short (reviewer catch: the timer closure reads
  // the module-scope _canvasEnterCleanup var, not a snapshot).
  if (_canvasEnterOnEnd) {
    try { canvas.removeEventListener('animationend', _canvasEnterOnEnd); } catch (_) {}
    _canvasEnterOnEnd = null;
  }
  if (_canvasEnterCleanup) {
    _canvasEnterCleanup = null;
  }
  if (_canvasEnterTimer !== null) {
    try { clearTimeout(_canvasEnterTimer); } catch (_) {}
    _canvasEnterTimer = null;
  }
  _canvasEnterCleanup = function () {
    try {
      canvas.classList.remove('td-canvas-enter-fwd', 'td-canvas-enter-back');
    } catch (_) {}
    _canvasEnterCleanup = null;
    if (_canvasEnterOnEnd) {
      try { canvas.removeEventListener('animationend', _canvasEnterOnEnd); } catch (_) {}
      _canvasEnterOnEnd = null;
    }
    if (_canvasEnterTimer !== null) {
      try { clearTimeout(_canvasEnterTimer); } catch (_) {}
      _canvasEnterTimer = null;
    }
  };
  // `animationend` BUBBLES. The entrance now also animates the view's own
  // blocks (the cascade in Shell.html), so the first block to finish — the one
  // with no delay — would fire this event on the CANVAS listener and strip the
  // class, cutting every later block off mid-flight. Listen, but only act on the
  // canvas's OWN animation; the cascade's own end is covered by the timer.
  _canvasEnterOnEnd = function (e) {
    if (e && e.target && e.target !== canvas) return;
    if (_canvasEnterCleanup) _canvasEnterCleanup();
  };
  try { canvas.addEventListener('animationend', _canvasEnterOnEnd); } catch (_) {}
  // Fallback: ensure the class is removed even if animationend never fires.
  // Raised from 500ms to 1000ms: the longest cascade block finishes at
  // 0.33s (stagger cap) + 0.5s (duration) = 0.83s, so the old timer removed the
  // class while the last blocks were still animating.
  try {
    _canvasEnterTimer = setTimeout(function () {
      _canvasEnterTimer = null;
      if (_canvasEnterCleanup) _canvasEnterCleanup();
    }, 1000);
  } catch (_) {}
  };
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    try {
      window.requestAnimationFrame(_applyCanvasEnter);
      return;
    } catch (_) { /* fall through */ }
  }
  _applyCanvasEnter();
}

// Auto-register with the shell registry when this module evaluates.
// Both window globals must exist BEFORE this module runs — the include
// order in src/views/index-shell.html places registry.mjs + shellMode.mjs
// BEFORE ChromeMounts.mjs so the order is: registry singleton → mode
// singleton → mount registration.
if (typeof window !== 'undefined') {
  if (window.globalShellRegistry) {
    window.globalShellRegistry.register('topbar', globalMountTopbar);
    window.globalShellRegistry.register('footer', globalMountFooter);
  }
  TripDialed.register('globalMountTopbar', globalMountTopbar);
  TripDialed.register('globalMountFooter', globalMountFooter);
  TripDialed.register('globalRefreshTopbarData', globalRefreshTopbarData);
  TripDialed.register('globalRefreshTopbarWeather', globalRefreshTopbarWeather);
  TripDialed.register('globalRefreshWeatherSurfaces', globalRefreshWeatherSurfaces);
  TripDialed.register('globalUpdateNotificationBadge', globalUpdateNotificationBadge);
  TripDialed.register('globalRefreshTopbarNotificationArrival', _refreshTopbarNotificationArrival);
  TripDialed.register('_computeSunTimes', _computeSunTimes);
  // Night-mode single writer seam: the Preferences panel's Off/On/Auto
  // control and any future caller must route through these — never touch
  // td_night_mode or the attribute directly (owner: this file).
  TripDialed.register('globalGetNightMode', _nightModeGet);
  TripDialed.register('globalSetNightMode', _nightModeSet);
  TripDialed.register('_isWeatherPluginEnabled', _isWeatherPluginEnabled);  // NOAA solar calculator for runtime use
  TripDialed.register('globalAnimateCanvasEnter', globalAnimateCanvasEnter);
  // Exposed so widget/panel demo banners (e.g. Gear Pack's DEMO-data
  // notice) can route straight to the right inspector's API-keys sub-panel
  // focused on the OpenWeather card — same flow as the topbar weather pill.
  TripDialed.register('globalOpenWeatherApiKeyConfig', _openWeatherApiKeyConfig);
}

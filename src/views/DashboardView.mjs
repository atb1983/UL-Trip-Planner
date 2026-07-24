/**
 * DashboardView.mjs — P2.1 PR-N — WelcomeHero + 3-widget orchestrator.
 * =========================================================================
 *
 * Owns the shell's canvas slot via globalShellRegistry. Mounts:
 *   1. The WelcomeHero block from proposal/dashboard_mockup.html
 *      (time-of-day greeting + sub-quote + 5 meta chips + 3 actions).
 *   2. A responsive widget grid containing:
 *      - ConditionsWidget    (live weather preview + empty state)
 *      - LastAdventureWidget (most recent trip card + empty state)
 *      - InspirationWidget   (curated featured gradient card)
 *      - LifetimeStatsWidget (4 stat rows: distance/elevation/longest/weight)
 *      - TripHistoryWidget   (consolidates Recent Activity + Last Adventure)
 *      - TipsWidget          (onboarding cards)
 *      - SponsorWidget       (support card)
 *      - TripPrepWidget / TripQuickWidget (active-trip state)
 *
 * Widget SRP: each widget is its own file (SRP + OCP per roadmap line
 * 223-228). Adding a widget = drop a new .mjs file + 1-line call
 * in the orchestrator below + 1 include in index-shell.html.
 *
 * Mount contract:
 *   globalMountDashboardView(canvasEl, props = {}) → fills canvasEl.innerHTML
 *     - props.dateHour (number 0-23): overrides new Date().getHours() for tests
 *     - props.stats (object): overrides localStorage reads ({ tripsCount, totalKm, level })
 *     - props.locale ('en'|'es'): default: detectLocale()
 *
 * Internationalization: walks [data-i18n] elements and reads
 * window.i18nDict[key][currentLocale]. The i18nDict literal lives in
 * src/views/DashboardView.html (Object.assign per AGENTS.md §i18n
 * flat-key pattern) so the source of truth is co-located with the CSS
 * that styles the strings.
 *
 * Conventions (mirrors src/shell/chrome/RailMounts.mjs):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; the .tests.js uses vm.runInContext).
 *   - Auto-registers itself with globalShellRegistry at module init.
 *
 * Tests: src/views/DashboardView.tests.js
 *         src/views/widgets/{ConditionsWidget,LastAdventureWidget,
 *                            InspirationWidget,LifetimeStatsWidget,TripHistoryWidget,
 *                            TipsWidget,SponsorWidget,TripPrepWidget,TripQuickWidget}.tests.js
 */

// ─── Templates ──────────────────────────────────────────────────────────────
// Hero block lives at the top of the canvas (grid-area: header via .dashboard-hero
// class). Widget grid lives below (3-col responsive).

// Read the in-progress Trip Designer draft from the canonical localStorage
// key (td_shell_designer_draft, pinned by TripDesignerView P4.1). Returns
// the parsed draft object, or null when none exists / unreadable. Used by
// the hero Resume button + Quick Action "in progress" stat so they reflect
// the real draft instead of a non-existent TripLogsRepository.getDrafts().
function globalGetDesignerDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object') return null;
    if (!(draft.origin || draft.activity || draft.destination || draft.durationDays)) return null;
    // B9 — Draft staleness: reject drafts whose trip ended more than 30 days ago.
    // A draft with no startDate/durationDays is kept (can't determine staleness).
    if (draft.startDate && draft.durationDays > 0) {
      var endMs = new Date(draft.startDate).getTime() + (draft.durationDays * 86400000);
      var nowMs = Date.now();
      if (!isNaN(endMs) && (nowMs - endMs) > (30 * 86400000)) return null;
    }
    return draft;
  } catch (_) { return null; }
}

// ── Active-trip hero helper ─────────────────────────────────────────
// Build a useful, time-aware hero for an in-progress trip. The generic
// "GOOD MORNING, SCOUT" greeting is replaced with trip context so the user
// immediately sees they're mid-trip and can resume.
//
// @param {Object} draft  — the trip designer draft
// @param {string} locale — 'en' | 'es' (defaults to 'en')
// Returns { greeting, sub } where:
//   greeting — e.g. "DAY 3 OF 5 · SIERRA NEVADA" or "SALE EN 2 DÍAS · PCT"
//   sub      — a single rotating, useful status line (daylight left, time
//              to sunset/sunrise, departure countdown, days remaining…).
// Pure + defensive: any missing field degrades gracefully. Locale-aware:
// uses Spanish strings when locale === 'es'.
function buildActiveTripHero(draft, locale) {
  locale = (locale === 'es') ? 'es' : 'en';
  var out = { greeting: 'ACTIVE TRIP', sub: '' };
  if (!draft || typeof draft !== 'object') return out;
  var name = (draft.origin || draft.destination || draft.activity || (locale === 'es' ? 'Tu viaje' : 'Your trip'));
  var homeName = _resolveHomeLocationName();
  if (homeName && /^[^A-Za-z\u00C0-\u024F]*$/.test(String(name))) {
    name = homeName;
  }
  var startRaw = draft.startDate;
  var startMs = NaN;
  try { if (startRaw) { var d = new Date(startRaw); if (!isNaN(d.getTime())) startMs = d.getTime(); } } catch (_) {}
  var dur = (typeof draft.durationDays === 'number' && draft.durationDays > 0) ? draft.durationDays : NaN;
  var now = new Date();

  var dayNum = NaN, totalDays = dur;
  if (!isNaN(startMs)) {
    var startDay = new Date(startMs); startDay.setHours(0, 0, 0, 0);
    var today = new Date(now); today.setHours(0, 0, 0, 0);
    var diffDays = Math.round((today.getTime() - startDay.getTime()) / 86400000);
    if (diffDays >= 0) {
      dayNum = Math.min(diffDays + 1, (isNaN(totalDays) ? diffDays + 1 : totalDays));
    }
  }

  // ── Greeting (locale-aware) ──
  if (!isNaN(startMs) && now.getTime() < startMs) {
    var ms = startMs - now.getTime();
    var days = Math.floor(ms / 86400000);
    var hrs = Math.floor((ms % 86400000) / 3600000);
    var dep = days > 0 ? (days + (hrs >= 12 ? 1 : 0)) + (locale === 'es' ? ' DÍAS' : ' DAYS') : (hrs + 'H ' + Math.floor((ms % 3600000) / 60000) + 'M');
    out.greeting = (locale === 'es' ? 'SALE EN ' : 'DEPARTS IN ') + dep + ' · ' + name.toUpperCase();
  } else if (!isNaN(dayNum) && !isNaN(totalDays)) {
    out.greeting = (locale === 'es' ? 'DÍA ' : 'DAY ') + dayNum + (locale === 'es' ? ' DE ' : ' OF ') + totalDays + ' · ' + name.toUpperCase();
  } else if (!isNaN(dayNum)) {
    out.greeting = (locale === 'es' ? 'DÍA ' : 'DAY ') + dayNum + ' · ' + name.toUpperCase();
  } else {
    out.greeting = (locale === 'es' ? 'VIAJE ACTIVO · ' : 'ACTIVE TRIP · ') + name.toUpperCase();
  }

  // ── Sub line ──
  var coords = _readHomeCoords();
  var sun = null;
  if (coords && typeof coords.lat === 'number' && typeof coords.lon === 'number') {
    sun = _computeDaylight(coords.lat, coords.lon, now);
  }

  if (sun) {
    if (sun.phase === 'day') {
      out.sub = (locale === 'es' ? '☀️ ' : '☀️ ') + sun.daylightLeft + (locale === 'es' ? ' de luz restante' : ' of daylight left');
    } else if (sun.phase === 'pre-dawn') {
      out.sub = (locale === 'es' ? '🌅 Amanece en ' : '🌅 Sunrise in ') + sun.until + (locale === 'es' ? ' — buen momento para preparar' : ' — good time to prep');
    } else {
      out.sub = (locale === 'es' ? '🌙 ' : '🌙 ') + sun.until + (locale === 'es' ? ' hasta el amanecer' : ' until sunrise');
    }
  } else if (!isNaN(startMs) && now.getTime() < startMs) {
    var daysLeft = Math.ceil((startMs - now.getTime()) / 86400000);
    out.sub = (locale === 'es' ? '📅 Tu viaje empieza en ' : '📅 Your trip begins in ') + daysLeft + (daysLeft === 1 ? (locale === 'es' ? ' día' : ' day') : (locale === 'es' ? ' días' : ' days'));
  } else if (!isNaN(dayNum) && !isNaN(totalDays)) {
    var remaining = Math.max(0, totalDays - dayNum);
    out.sub = remaining > 0
      ? ((locale === 'es' ? '🏔️ ' : '🏔️ ') + remaining + (remaining === 1 ? (locale === 'es' ? ' día restante' : ' day remaining') : (locale === 'es' ? ' días restantes' : ' days remaining')) + (locale === 'es' ? ' en este viaje' : ' on this trip'))
      : (locale === 'es' ? '🏁 Último día — haz que cuente' : '🏁 Final day — make it count');
  } else {
    out.sub = locale === 'es' ? '🔁 Continúa donde lo dejaste' : '🔁 Pick up right where you left off';
  }
  return out;
}

// Thin wrapper around the home-coords resolver (kept local to avoid a
// cross-module dependency on ChromeMounts' _resolveHomeCoords).
function _readHomeCoords() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) {}
  return null;
}

// Resolve the human-readable home location name from localStorage,
// mirroring the topbar-loc-badge pattern. Falls back to coordinates
// formatted as "lat, lon" when no name is stored.
function _resolveHomeLocationName() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    var name = String(window.localStorage.getItem('user_location_name') || '').trim();
    if (name) return name;
    var locRaw = window.localStorage.getItem('td_home_location');
    if (locRaw) {
      var loc = JSON.parse(locRaw);
      if (loc) name = String(loc.city || loc.name || '').trim();
      if (name) return name;
    }
    var coords = _readHomeCoords();
    if (coords) return coords.lat.toFixed(1) + ', ' + coords.lon.toFixed(1);
  } catch (_) {}
  return '';
}

// NOAA solar declination → sunrise/sunset minutes for `now`, then derive a
// daylight summary. Returns { phase, daylightLeft, until } or null on failure.
// phase: 'day' | 'pre-dawn' | 'night'. Times are human "Xh Ym" strings.
function _computeDaylight(lat, lon, now) {
  try {
    const rad = Math.PI / 180;
    const start = new Date(now.getFullYear(), 0, 0);
    const dayOfYear = Math.floor((now - start) / 86400000);
    const decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
    const latRad = lat * rad, declRad = decl * rad;
    const cosHA = -Math.tan(latRad) * Math.tan(declRad);
    let haHours;
    if (cosHA < -1) haHours = 0;        // polar day
    else if (cosHA > 1) haHours = 12;   // polar night
    else haHours = Math.acos(cosHA) / rad / 15;
    const tzOffset = -now.getTimezoneOffset() / 60;
    const sunriseH = 12 - haHours + (tzOffset - lon / 15);
    const sunsetH = 12 + haHours + (tzOffset - lon / 15);
    const toMin = function (h) { let x = h; while (x < 0) x += 24; while (x >= 24) x -= 24; return Math.round(x * 60); };
    const sr = toMin(sunriseH), ss = toMin(sunsetH);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const fmt = function (m) {
      m = Math.max(0, Math.round(m));
      const h = Math.floor(m / 60), mm = m % 60;
      return (h > 0 ? h + 'h ' : '') + mm + 'm';
    };
    if (nowMin >= sr && nowMin <= ss) {
      return { phase: 'day', daylightLeft: fmt(ss - nowMin), until: fmt(ss - nowMin) };
    } else if (nowMin < sr) {
      // minutes until sunrise (wraps through midnight if needed)
      var until = sr - nowMin;
      return { phase: 'pre-dawn', daylightLeft: fmt(ss - sr), until: fmt(sr - nowMin) };
    }
    return { phase: 'night', daylightLeft: fmt(sr + 1440 - ss), until: fmt(sr + 1440 - nowMin) };
  } catch (_) { return null; }
}

var HERO_TEMPLATE = `
<section class="dashboard-hero" aria-labelledby="dashboard-hero-heading" aria-live="polite">
  <div class="dashboard-hero-card">
    <div class="dashboard-hero-greeting">
      <div class="dashboard-hero-header-row">
        <div class="dashboard-hero-emoji" data-bind="hero-emoji">☀️</div>
        <h1 id="dashboard-hero-heading" data-bind="hero-greeting" data-i18n-key="dashboard.hero.greeting.placeholder">GOOD DAY, SCOUT</h1>
      </div>
      <p class="dashboard-hero-sub" data-bind="hero-sub" data-i18n="dashboard.hero.subquote.standard">Your dashboard will fill up as you plan trips and log adventures.</p>
        <div class="dashboard-hero-meta" role="group" aria-label="Trip status chips">
          <span class="dashboard-chip dashboard-trip-chip" hidden>
            <span class="dot"></span>
            <span data-bind="active-trip-chip">Active trip</span>
          </span>
          <span class="dashboard-chip dashboard-active-duration-chip" hidden>
            <span aria-hidden="true">⏱️</span>
            <span data-bind="active-trip-duration">4 Days</span>
          </span>
          <span class="dashboard-chip dashboard-active-gear-chip" hidden>
            <span aria-hidden="true">🎒</span>
            <span data-bind="active-trip-gear">Pack ready</span>
          </span>

          <span class="dashboard-chip dashboard-dist-chip">
            <span class="emoji" aria-hidden="true">🏔️</span>
            <span class="num" data-bind="total-km">0</span>
            <span data-i18n="dashboard.hero.chip.tracker"></span>
          </span>
          <span class="dashboard-chip dashboard-last-trip-chip" hidden>
            <span aria-hidden="true">📜</span>
            <span data-bind="last-trip-text">Last trip · —</span>
          </span>
          <span class="dashboard-chip dashboard-completed-chip" hidden>
            <span aria-hidden="true">🏆</span>
            <span data-bind="completed-trips-text">0 trips</span>
          </span>

          <span class="dashboard-chip dashboard-newuser-chip" hidden>
            <span aria-hidden="true">✨</span>
            <span data-i18n="dashboard.hero.chip.newuser"></span>
          </span>
          <span class="dashboard-chip dashboard-starter-chip" hidden>
            <span aria-hidden="true">🎒</span>
            <span>Pack list ready</span>
          </span>
        </div>
      </div>
      <div class="dashboard-hero-actions">
        <button type="button" class="dashboard-qa-btn dashboard-qa-primary dashboard-plan-cta" id="dashboard-btn-plan-new"
                aria-label="Plan new trip — opens Trip Designer">
          <span class="plan-warn-ico" aria-hidden="true" hidden>⚠️</span>
          <span data-i18n="dashboard.hero.action.plan" id="dw-plan-cta-label"></span>
        </button>
        <button type="button" class="dashboard-qa-btn dashboard-qa-primary dashboard-resume-cta" id="dashboard-btn-resume-trip" hidden
                aria-label="Resume your active trip">
          <span aria-hidden="true">🔁</span>
          <span data-i18n="dashboard.hero.action.resume"></span>
        </button>
    </div>
  </div>
</section>
`;

// Two-section widget zone — mirrors ActiveTripView's focus + secondary
// pattern. Widgets are redistributed between #dw-focus-grid (🎯 Focus)
// and #dw-secondary-grid (📂 Everything else) by
// globalArrangeDashboardWidgets() based on context (active trip vs
// planning). No widgets are hidden by CSS — they move between sections.
//
// All 11 slots live initially in the focus grid. The arrange function
// moves non-focus widgets to the secondary grid.
// Order in the DOM = display priority order.
var WIDGET_GRID_TEMPLATE = `
<div class="dashboard-widget-zone" id="dashboard-widget-zone">
  <!-- 🎯 Focus section -->
  <div class="dw-section" id="dw-focus-wrap" aria-expanded="true">
    <div class="dw-section-head" id="dw-focus-head">
      <span class="lbl"><span class="ic" aria-hidden="true">🎯</span> Focus</span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="dw-focus-count">--</span>
      <span class="dw-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="dashboard-widget-grid" id="dw-focus-grid">
      <div id="slot-conditions" data-widget="Conditions" class="grid-span-1" data-widget-cat="cond" data-widget-tint="blue"></div>
      <div id="slot-skyline" data-widget="Skyline" class="grid-span-1" data-widget-cat="cond" data-widget-tint="amber"></div>
      <div id="slot-last-adventure" data-widget="LastAdventure" class="grid-span-1" data-widget-cat="activity" data-widget-tint="green"></div>
      <div id="slot-stats" data-widget="LifetimeStats" class="grid-span-1" data-widget-cat="gear activity" data-widget-tint="purple"></div>
      <div id="slot-inspiration" data-widget="Inspiration" class="grid-span-2" data-widget-cat="activity" data-widget-tint="amber"></div>
      <div id="slot-tips" data-widget="Tips" class="grid-span-1" data-widget-cat="gear activity cond" data-widget-tint="teal"></div>
      <div id="slot-trip-prep" data-widget="TripPrep" class="grid-span-1" data-widget-cat="activity" data-widget-tint="indigo"></div>
      <div id="slot-trip-quick" data-widget="TripQuick" class="grid-span-1" data-widget-cat="activity" data-widget-tint="emerald"></div>
      <div id="slot-history" data-widget="TripHistory" class="grid-span-1" data-widget-cat="activity" data-widget-tint="slate"></div>
      <div id="slot-lunar-phase" data-widget="LunarPhase" class="grid-span-1" data-widget-cat="activity" data-widget-tint="blue"></div>
      <div id="slot-gear-checklist" data-widget="GearChecklist" class="grid-span-1" data-widget-cat="gear" data-widget-tint="emerald"></div>
      <div id="slot-gear-closet" data-widget="GearCloset" class="grid-span-1" data-widget-cat="gear" data-widget-tint="purple"></div>
      <div id="slot-mission-tips" data-widget="MissionTips" class="grid-span-1" data-widget-cat="activity" data-widget-tint="amber"></div>
      <div id="slot-pitch" data-widget="Pitch" class="grid-span-1" data-widget-cat="activity cond" data-widget-tint="teal"></div>
      <div id="slot-favourites-rotor" data-widget="FavouritesRotor" class="grid-span-1" data-widget-cat="activity cond" data-widget-tint="cyan"></div>
      <div id="slot-discovery-rotor" data-widget="DiscoveryRotor" class="grid-span-1" data-widget-cat="activity cond" data-widget-tint="amber"></div>
      <div id="slot-sponsor" data-widget="Sponsor" class="grid-span-1" data-widget-cat="activity" data-widget-tint="rose"></div>
      <div id="slot-achievements" data-widget="Achievements" class="grid-span-1" data-widget-cat="activity" data-widget-tint="amber"></div>
      <div id="slot-map" data-widget="DashboardMap" class="grid-span-1" data-widget-cat="cond" data-widget-tint="cyan"></div>
      <div id="slot-user-location" data-widget="UserLocation" class="grid-span-1" data-widget-cat="cond" data-widget-tint="blue"></div>
    </div>
  </div>
  <!-- 📂 Everything else section -->
  <div class="dw-section dw-section-empty" id="dw-secondary-wrap" aria-expanded="true">
    <div class="dw-section-head" id="dw-secondary-head">
      <span class="lbl"><span class="ic" aria-hidden="true">📂</span> Everything else</span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="dw-secondary-count">0</span>
      <span class="dw-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="dashboard-widget-grid" id="dw-secondary-grid"></div>
  </div>
</div>
`;

// Canonical widget slot IDs in display priority order.
var DW_ALL_SLOTS = ['slot-conditions', 'slot-skyline', 'slot-last-adventure', 'slot-stats',
  'slot-inspiration', 'slot-tips',
  'slot-history',
  'slot-lunar-phase', 'slot-gear-checklist', 'slot-gear-closet', 'slot-mission-tips',
  'slot-trip-prep', 'slot-trip-quick',
  'slot-pitch',
  'slot-favourites-rotor', 'slot-discovery-rotor', 'slot-sponsor',
  'slot-achievements', 'slot-map', 'slot-user-location'];

// Widget slot → plugin ID mapping. Widgets whose plugin is disabled are
// hidden from the dashboard. System-tier slots (trip-prep, trip-quick) are
// omitted because they are always-on.
var WIDGET_PLUGIN_MAP = {
  'slot-conditions': 'weather',
  'slot-skyline': 'sky',
  'slot-last-adventure': 'lastAdventure',
  'slot-stats': 'lifetime',
  'slot-inspiration': 'inspiration',
  'slot-tips': 'tips',
  'slot-history': 'history',
  'slot-favourites-rotor': 'locations',
  'slot-discovery-rotor': 'locations',
  'slot-sponsor': 'sponsorslideshow',
  'slot-achievements': 'lifetime',
  'slot-map': 'map',
  'slot-user-location': 'geolocation',
};

// Widget name (data-widget attribute) → plugin ID for Settings action.
// Built by reversing WIDGET_PLUGIN_MAP slot IDs into their display names.
var WIDGET_NAME_TO_PLUGIN = {
  'Conditions': 'weather',
  'Skyline': 'sky',
  'LastAdventure': 'lastAdventure',
  'LifetimeStats': 'lifetime',
  'Inspiration': 'inspiration',
  'Tips': 'tips',
  'TripHistory': 'history',
  'FavouritesRotor': 'locations',
  'DiscoveryRotor': 'locations',
  'Sponsor': 'sponsorslideshow',
  'LunarPhase': 'lunar',
  'Pitch': 'pitch',
  'Achievements': 'lifetime',
  'Map': 'map',
  'UserLocation': 'geolocation',
};

// Widget name (data-widget attribute) → slot ID for hide persistence.
// Maps the display name to the canonical slot ID used by DW_ALL_SLOTS
// and globalArrangeDashboardWidgets.
var WIDGET_NAME_TO_SLOTID = {
  'Conditions': 'slot-conditions',
  'Skyline': 'slot-skyline',
  'LastAdventure': 'slot-last-adventure',
  'LifetimeStats': 'slot-stats',
  'Inspiration': 'slot-inspiration',
  'Tips': 'slot-tips',
  'TripPrep': 'slot-trip-prep',
  'TripQuick': 'slot-trip-quick',
  'TripHistory': 'slot-history',
  'LunarPhase': 'slot-lunar-phase',
  'GearChecklist': 'slot-gear-checklist',
  'GearCloset': 'slot-gear-closet',
  'MissionTips': 'slot-mission-tips',
  'Pitch': 'slot-pitch',
  'FavouritesRotor': 'slot-favourites-rotor',
  'DiscoveryRotor': 'slot-discovery-rotor',
  'Sponsor': 'slot-sponsor',
  'Achievements': 'slot-achievements',
  'Map': 'slot-map',
  'UserLocation': 'slot-user-location',
};

// Dashboard widget profiles — replace the old FALLBACK_FOCUS_MAP +
// dwFocusIDs() system. Each profile defines which widgets are mounted
// for a given dashboard state. Widgets not in the profile are cleared
// from the DOM (they don't show in the secondary grid unless the user
// customizes via WidgetsPanel).
//
// Profile registration happens at module init. The profiles are:
//   at-dashboard-welcome  — first-time user (0 trips, no active trip)
//   at-dashboard-returning — returning user (>0 trips, no active trip)
//   at-dashboard-active   — active trip in progress
//
// Determine the current profile:
function determineDashboardProfile() {
  var draft = globalGetDesignerDraft();
  if (draft) return 'at-dashboard-active';
  var stats = globalGetDashboardHeroStats();
  return stats.tripsCount === 0 ? 'at-dashboard-welcome' : 'at-dashboard-returning';
}

// Helper to resolve widget metadata dynamically from window.pluginList (generated from plugin-surfaces.json5).
function _resolveDynamicWidgetSurfaces() {
  var catalog = (typeof window !== 'undefined' && (window.pluginList || (typeof window.globalGetPluginCatalog === 'function' && window.globalGetPluginCatalog()))) || [];
  
  var slots = [];
  var pluginMap = {};
  var nameToPlugin = {};
  var nameToSlot = {};

  if (Array.isArray(catalog)) {
    for (var i = 0; i < catalog.length; i++) {
      var p = catalog[i];
      if (p && p.surfaces && Array.isArray(p.surfaces.widget)) {
        for (var j = 0; j < p.surfaces.widget.length; j++) {
          var w = p.surfaces.widget[j];
          if (w && w.slot) {
            if (slots.indexOf(w.slot) === -1) slots.push(w.slot);
            if (p.id) pluginMap[w.slot] = p.id;
            var widgetName = w.dataWidget || (w.label ? w.label.replace(/\s+/g, '') : null);
            if (widgetName) {
              nameToSlot[widgetName] = w.slot;
              if (p.id) nameToPlugin[widgetName] = p.id;
            }
          }
        }
      }
    }
  }

  // Fallback / merge static defaults for uncatalogued slots
  for (var k1 in WIDGET_PLUGIN_MAP) { if (!pluginMap[k1]) pluginMap[k1] = WIDGET_PLUGIN_MAP[k1]; }
  for (var k2 in WIDGET_NAME_TO_PLUGIN) { if (!nameToPlugin[k2]) nameToPlugin[k2] = WIDGET_NAME_TO_PLUGIN[k2]; }
  for (var k3 in WIDGET_NAME_TO_SLOTID) { if (!nameToSlot[k3]) nameToSlot[k3] = WIDGET_NAME_TO_SLOTID[k3]; }
  for (var s = 0; s < DW_ALL_SLOTS.length; s++) {
    if (slots.indexOf(DW_ALL_SLOTS[s]) === -1) slots.push(DW_ALL_SLOTS[s]);
  }

  return {
    slots: slots,
    pluginMap: pluginMap,
    nameToPlugin: nameToPlugin,
    nameToSlot: nameToSlot
  };
}

// ── Dashboard section collapse persistence ─────────────────────────────
// Shares the WidgetsPanel pattern: localStorage-backed, idempotent on
// re-mount so a collapsed section stays collapsed across SPA view swaps.
var DW_COLLAPSE_KEY = 'td_dw_section_collapse';
var _dwCollapsed = {};
(function _loadDwCollapse() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(DW_COLLAPSE_KEY);
      if (raw) _dwCollapsed = JSON.parse(raw) || {};
    }
  } catch (_) {}
})();
function _saveDwCollapse() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DW_COLLAPSE_KEY, JSON.stringify(_dwCollapsed));
    }
  } catch (_) {}
}

function _registerDashboardProfiles() {
  if (typeof window.WidgetRegistry !== 'object' ||
      typeof window.WidgetRegistry.setProfile !== 'function') return;

  var slotToWidget = {};
  for (var wName in WIDGET_NAME_TO_SLOTID) {
    if (WIDGET_NAME_TO_SLOTID.hasOwnProperty(wName)) {
      slotToWidget[WIDGET_NAME_TO_SLOTID[wName]] = wName;
    }
  }
  slotToWidget['slot-map'] = 'DashboardMap';

  var focusMap = (typeof window !== 'undefined' && window.WIDGET_FOCUS_MAP) || {};

  var profile_welcome = [];
  var profile_returning = [];
  var profile_active = [];

  for (var slotId in focusMap) {
    if (!focusMap.hasOwnProperty(slotId)) continue;
    var contexts = focusMap[slotId];
    var widgetName = slotToWidget[slotId];
    if (!widgetName) continue;
    if (contexts.indexOf('first-time') !== -1) profile_welcome.push(widgetName);
    if (contexts.indexOf('returning') !== -1) profile_returning.push(widgetName);
    if (contexts.indexOf('active') !== -1) profile_active.push(widgetName);
  }

  window.WidgetRegistry.setProfile('at-dashboard-welcome', profile_welcome);
  window.WidgetRegistry.setProfile('at-dashboard-returning', profile_returning);
  window.WidgetRegistry.setProfile('at-dashboard-active', profile_active);
}

// Helper: true when the slot has a rendered, visible widget card.
// Uses the .widget chrome root as the single source of truth for
// "this isn't just an empty slot — there's actual widget markup here."
function _slotHasVisibleWidget(el) {
  if (!el || el.style.display === 'none') return false;
  var widgetEl = el.querySelector(':scope > .widget');
  if (!widgetEl) return false;
  if (widgetEl.style.display === 'none') return false;
  // Collapsed widgets (data-widget-state="mini") should not count
  // toward section totals — their content is hidden.
  if (widgetEl.getAttribute && widgetEl.getAttribute('data-widget-state') === 'mini') return false;
  return true;
}
// on the current dashboard profile. Uses mountProfile() to mount profile
// widgets and clear non-profile slots, then applies user visibility
// overrides and plugin-disabled checks.
//
// Called from DashboardView mount AND from WidgetsPanel.softToggle
// so the dashboard reflects visibility / profile changes without remounting.
function globalArrangeDashboardWidgets() {
  var focusGrid = document.getElementById('dw-focus-grid');
  var secGrid = document.getElementById('dw-secondary-grid');
  if (!focusGrid || !secGrid) return;

  _registerDashboardProfiles();

  // Re-apply the current profile to the focus grid only (non-profile
  // widgets stay in the secondary grid via mountSlots).
  var profileName = determineDashboardProfile();
  if (typeof window.WidgetRegistry === 'object' &&
      typeof window.WidgetRegistry.mountProfile === 'function') {
    try {
      var focusGridEl = document.getElementById('dw-focus-grid');
      if (focusGridEl) {
        window.WidgetRegistry.mountProfile(
          focusGridEl,
          profileName,
          { locale: detectLocale() }
        );
      }
    } catch (_) { /* best-effort */ }
  }
  // Mount ALL widget slots — they all start in the focus grid.
  // The visibility loop below moves non-focus slots to secondary.
  // MountSlots must run on the focus grid (where slots live) BEFORE
  // the move, otherwise secondary-grid slots stay empty.
  if (typeof window.WidgetRegistry === 'object' &&
      typeof window.WidgetRegistry.mountSlots === 'function') {
    try {
      if (focusGridEl) {
        window.WidgetRegistry.mountSlots(focusGridEl, { locale: detectLocale() });
      }
      var secGridEl = document.getElementById('dw-secondary-grid');
      if (secGridEl && secGridEl.children.length) {
        window.WidgetRegistry.mountSlots(secGridEl, { locale: detectLocale() });
      }
    } catch (_) { /* best-effort */ }
  }

  var dyn = _resolveDynamicWidgetSurfaces();
  var allSlots = dyn.slots;
  var pluginMap = dyn.pluginMap;

  // Read user visibility overrides from WidgetPanel (td_widget_visibility).
  var visOverride = {};
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_widget_visibility');
      if (raw) visOverride = JSON.parse(raw) || {};
    }
  } catch (_) {}

  // Plugin-driven visibility: hide widgets whose associated plugin is
  // disabled.
  function _isWidgetPluginEnabled(slotId) {
    var pluginId = pluginMap[slotId];
    if (!pluginId) return true;
    var ls = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
    if (ls && ls.getItem('plugin_' + pluginId) === 'false') return false;
    if (typeof window.globalGetUserTier === 'function') {
      var tier = window.globalGetUserTier();
      var cat = (typeof window.globalGetPluginCatalog === 'function')
        ? window.globalGetPluginCatalog().find(function (p) { return p.id === pluginId; })
        : null;
      if (cat && cat.tier === 'pro' && tier !== 'pro') return false;
    }
    return true;
  }

  var profileWidgets = [];
  if (typeof window.WidgetRegistry === 'object' && typeof window.WidgetRegistry.getProfile === 'function') {
    profileWidgets = window.WidgetRegistry.getProfile(profileName) || [];
  }
  var profileSet = {};
  for (var pw = 0; pw < profileWidgets.length; pw++) {
    profileSet[profileWidgets[pw]] = true;
  }

  // Apply visibility overrides and plugin-disabled checks to all slots,
  // and move focus vs secondary slots to their respective grid containers.
  allSlots.forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    var wName = el.getAttribute('data-widget');
    var isFocus = wName && profileSet[wName];

    if (isFocus) {
      if (el.parentNode !== focusGrid) focusGrid.appendChild(el);
    } else {
      if (el.parentNode !== secGrid) secGrid.appendChild(el);
    }

    if (!_isWidgetPluginEnabled(id)) {
      // Plugin disabled: fully remove widget content, don't just hide it.
      el.innerHTML = '';
      if (el.style) el.style.display = 'none';    } else if (visOverride[id] === false) {
        if (el.style) el.style.display = 'none';
      } else {
      if (el.style) el.style.display = '';
    }
  });

  // Update counts (only count visible slots with a rendered widget card).
  var fCount = 0, sCount = 0;
  focusGrid.querySelectorAll('[data-widget-cat]').forEach(function (el) {
    if (_slotHasVisibleWidget(el)) fCount++;
  });
  secGrid.querySelectorAll('[data-widget-cat]').forEach(function (el) {
    if (_slotHasVisibleWidget(el)) sCount++;
  });
  var fc = document.getElementById('dw-focus-count');
  if (fc) fc.textContent = String(fCount);
  var sc = document.getElementById('dw-secondary-count');
  if (sc) sc.textContent = String(sCount);
  var secWrap = document.getElementById('dw-secondary-wrap');
  if (secWrap) secWrap.classList.toggle('dw-section-empty', sCount === 0);

  // ── Section collapse — wire click handlers (once per page load) ──
  var focusHead = document.getElementById('dw-focus-head');
  var secHead = document.getElementById('dw-secondary-head');
  if (focusHead && !focusHead.dataset.dwCollapseWired) {
    focusHead.dataset.dwCollapseWired = 'true';
    focusHead.addEventListener('click', function () {
      var wrap = document.getElementById('dw-focus-wrap');
      if (!wrap) return;
      var isNowCollapsed = !wrap.classList.contains('collapsed');
      wrap.classList.toggle('collapsed');
      // UX3: aria-expanded + title for screen readers and discoverability
      wrap.setAttribute('aria-expanded', isNowCollapsed ? 'false' : 'true');
      var cntEl = document.getElementById('dw-focus-count');
      var n = (cntEl && parseInt(cntEl.textContent, 10)) || 0;
      focusHead.title = wrap.classList.contains('collapsed')
        ? (n + ' widget' + (n !== 1 ? 's' : '') + ' hidden — click to expand')
        : 'Click to collapse this section';
      _dwCollapsed.focus = wrap.classList.contains('collapsed');
      _saveDwCollapse();
    });
  }
  if (secHead && !secHead.dataset.dwCollapseWired) {
    secHead.dataset.dwCollapseWired = 'true';
    secHead.addEventListener('click', function () {
      var wrap = document.getElementById('dw-secondary-wrap');
      if (!wrap) return;
      var isNowCollapsed = !wrap.classList.contains('collapsed');
      wrap.classList.toggle('collapsed');
      // UX3: aria-expanded + title for screen readers and discoverability
      wrap.setAttribute('aria-expanded', isNowCollapsed ? 'false' : 'true');
      var cntEl = document.getElementById('dw-secondary-count');
      var n = (cntEl && parseInt(cntEl.textContent, 10)) || 0;
      secHead.title = wrap.classList.contains('collapsed')
        ? (n + ' widget' + (n !== 1 ? 's' : '') + ' hidden — click to expand')
        : 'Click to collapse this section';
      _dwCollapsed.secondary = wrap.classList.contains('collapsed');
      _saveDwCollapse();
    });
  }

  // B12: Show empty state when all widgets are hidden
  // (all plugins disabled + all user-hidden).
  var dwZone = document.getElementById('dashboard-widget-zone');
  if (dwZone) {
    var existingEmpty = document.getElementById('dw-empty-state-msg');
    if (fCount === 0 && sCount === 0) {
      if (!existingEmpty) {
        var emptyDiv = document.createElement('div');
        emptyDiv.id = 'dw-empty-state-msg';
        emptyDiv.className = 'dw-empty-state';
        emptyDiv.setAttribute('role', 'status');
        emptyDiv.innerHTML = '<div class="dw-empty-icon">📭</div><p class="dw-empty-text" data-i18n="dashboard.empty.allHidden">No widgets are visible. Enable widgets in Preferences or Widgets panel to see them here.</p><button type="button" class="dw-empty-cta" onclick="if(typeof window.globalRightInspector===\'object\'&&typeof window.globalRightInspector.mountPanel===\'function\')window.globalRightInspector.mountPanel(\'widgets\')">⚙ Manage Widgets</button>';
        dwZone.appendChild(emptyDiv);
      }
    } else if (existingEmpty) {
      existingEmpty.remove();
    }
  }
  // Apply persisted collapse state (after widgets are arranged).
  var focusWrap = document.getElementById('dw-focus-wrap');
  if (_dwCollapsed.focus && focusWrap) focusWrap.classList.add('collapsed');
  if (_dwCollapsed.secondary && secWrap) secWrap.classList.add('collapsed');

  // Hide active-trip-only widgets (TripPrep, TripQuick) when no trip
  // is in progress. These widgets show idle/empty content when mounted
  // without a draft, which is misleading — hiding them entirely is
  // cleaner. Respect explicit user visibility overrides from WidgetPanel
  // so the gallery's Active/Hidden toggle is honored.
  if (profileName !== 'at-dashboard-active') {
    var _tripSlots = ['slot-trip-prep', 'slot-trip-quick'];
    for (var _ts = 0; _ts < _tripSlots.length; _ts++) {
      var _tsEl = document.getElementById(_tripSlots[_ts]);
      if (_tsEl && visOverride[_tripSlots[_ts]] === undefined) {
        _tsEl.style.display = 'none';
      }
    }
  }

  // ── Widget click → Full panel wiring ──────────────────────────
  // After mounting, attach one delegated click handler on each widget grid
  // so clicking a widget card (not its interactive children) opens its
  // "Full" version in the right inspector panel.
  _wireWidgetFullPanelClicks();

  // Refresh canvas tools to reflect current widget visibility.
  try { globalUpdateCanvasTools(); } catch (_) { /* best-effort */ }
}

/**
 * Wire delegated click handlers on widget grid containers so clicking a
 * widget card (background, not interactive elements) opens its "Full"
 * version in the right inspector panel.
 * Idempotent — uses a data attribute to prevent double-wiring.
 */
function _wireWidgetFullPanelClicks() {
  if (typeof document === 'undefined') return;
  var grids = document.querySelectorAll('.dashboard-widget-grid');
  for (var gi = 0; gi < grids.length; gi++) {
    var grid = grids[gi];
    if (grid.getAttribute('data-dw-fp-wired') === 'true') continue;
    grid.setAttribute('data-dw-fp-wired', 'true');
    grid.addEventListener('click', function (ev) {
      // Walk up from the click target to find a [data-widget] ancestor
      // (the widget slot). If none found, ignore.
      var target = ev && ev.target;
      if (!target) return;
      var slot = target.closest ? target.closest('[data-widget]') : null;
      if (!slot) return;

      // Ignore clicks on interactive elements inside the widget
      // (buttons, inputs, labels, links, selects, textareas, checkboxes).
      // We intentionally do NOT check [role=button] here because some widgets
      // (e.g. Achievements) use role="button" on their card for accessibility,
      // and we still want the click-to-open-Full-panel behavior for those.
      var interactive = target.closest ? target.closest('button, input, label, a, select, textarea, [class*=btn], [class*=cta], [class*=checkbox]') : null;
      if (interactive) return;

      var widgetName = slot.getAttribute('data-widget');
      if (!widgetName) return;

      // Open the Full panel (best-effort).
      try {
        globalOpenWidgetFullPanel(widgetName);
      } catch (_) { /* best-effort */ }
    });
  }
}

/**
 * Open the "Full" version of a dashboard widget in the right inspector panel.
 *
 * Resolution priority:
 *   1. Dedicated inspector panel (e.g. 'weather' for Conditions,
 *      'gear-closet' for GearCloset) — uses known mapping.
 *   2. WidgetRegistry Full variant (e.g. 'AchievementsFull') — mounts the
 *      Full widget as a temporary inspector panel.
 *   3. No Full variant found — no-op (widget keeps existing behavior).
 *
 * @param {string} widgetName — the data-widget name (e.g. "Conditions", "Achievements")
 * @returns {boolean} — true if a panel was opened
 */
function globalOpenWidgetFullPanel(widgetName) {
  if (!widgetName || typeof window === 'undefined') return false;

  // ── Step 1: known dedicated inspector panels ────────────────
  var PANEL_MAP = {
    'Weather': 'weather',
    'GearCloset': 'gear-closet',
    'Map': 'map',
    'LunarPhase': 'lunar',
    'FavouritesRotor': 'favourites',
    'DiscoveryRotor': 'discovery',
    'TripHistory': 'trip-history',
    'UserLocation': 'set-location',
  };
  var panelId = PANEL_MAP[widgetName];
  if (panelId && window.globalRightInspector &&
      typeof window.globalRightInspector.mountPanel === 'function') {
    var registered = window.globalRightInspector.getPanel(panelId);
    if (registered) {
      return window.globalRightInspector.mountPanel(panelId);
    }
  }

  // ── Step 2: WidgetRegistry Full variant ─────────────────────
  var fullName = widgetName + 'Full';
  if (window.WidgetRegistry && typeof window.WidgetRegistry.hasMeta === 'function' &&
      window.WidgetRegistry.hasMeta(fullName)) {
    var fullWidget = window.WidgetRegistry.get(fullName);
    if (fullWidget && typeof fullWidget.mount === 'function' &&
        window.globalRightInspector &&
        typeof window.globalRightInspector.registerPanel === 'function' &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      // Register a temporary panel adapter if not already registered.
      if (!window.globalRightInspector.getPanel(fullName)) {
        window.globalRightInspector.registerPanel(fullName, {
          mount: function (slotEl, props) {
            fullWidget.mount(slotEl, props || {});
          },
          unmount: function (slotEl) {
            if (typeof fullWidget.unmount === 'function') {
              fullWidget.unmount(slotEl);
            }
          }
        });
      }
      return window.globalRightInspector.mountPanel(fullName);
    }
  }

  // ── Step 3: convention-based mount function ─────────────────
  var mountFn = window['mount' + widgetName + 'Full'];
  if (typeof mountFn === 'function' && window.globalRightInspector &&
      typeof window.globalRightInspector.registerPanel === 'function') {
    if (!window.globalRightInspector.getPanel(fullName)) {
      window.globalRightInspector.registerPanel(fullName, {
        mount: function (slotEl, props) {
          mountFn(slotEl, props || {});
        },
        unmount: function (slotEl) {
          var unmountFn = window['unmount' + widgetName + 'Full'];
          if (typeof unmountFn === 'function') unmountFn(slotEl);
        }
      });
    }
    return window.globalRightInspector.mountPanel(fullName);
  }

  return false;
}

if (typeof window !== 'undefined') {
  window.globalOpenWidgetFullPanel = globalOpenWidgetFullPanel;
}

// UX7: Canvas title default changed from empty to "Overview" — the hero
// greeting already carries the "Dashboard" context, so the canvas head
// title adds horizontal rhythm without repeating the obvious.
// mount time). Kept as separate consts so the hero test surface remains
// stable + widget slot IDs are visibly anchored in their own block.

// D.10 PR-N — Hero More-actions dropdown handler. Self-invoking; uses
// MutationObserver to detect when the ⋯ button is added to the DOM
// (handles SPA view swaps correctly). The `dataset.d10Wired` flag prevents
// double-wiring on the button; the `document.__d10DocWired` flag prevents
// document-level listener stacking across HMR / re-include. Tab/Escape/
// ArrowUp/Down/Home/End follow the WAI-ARIA menu pattern. Focus management:
// open() only steals focus to the first menuitem when the trigger was
// activated via keyboard (mouse clicks leave focus alone, WCAG 2.4.3).
(function tdWireHeroMoreDropdown() {
  // Early-return in non-DOM environments (vm.runInContext test sandboxes
  // mock document with only getElementById — no body tree, no events).
  // The IIFE observes document.body for new mount nodes + attaches document
  // event listeners; both are useless without a real DOM surface. Per-button
  // wiring is a no-op until the button is added to a real DOM (the test
  // doesn't trigger any user interaction that requires the listener).
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (!document.body || typeof document.body.appendChild !== 'function') return;
  var DRAFT_KEY = 'td_shell_designer_draft';
  function hasDraft() {
    try { return !!(window.localStorage && window.localStorage.getItem(DRAFT_KEY)); } catch (_) { return false; }
  }
  function getBtn() { return document.getElementById('dashboard-hero-more-btn'); }
  function getMenu() { return document.getElementById('dashboard-hero-more-menu'); }
  function visibleMenuItems() {
    var menu = getMenu();
    if (!menu) return [];
    return Array.prototype.filter.call(
      menu.querySelectorAll('.dashboard-dropdown-item'),
      function (it) { return !it.hidden; }
    );
  }
  function open(stealFocus) {
    var btn = getBtn(), menu = getMenu();
    if (!btn || !menu) return;
    // Pre-open state: hide Resume Draft item if no draft saved BEFORE
    // unhiding the menu (avoids the brief flicker of "both items then
    // Resume hides" the previous version had).
    var resumeItem = menu.querySelector('#dashboard-btn-resume');
    if (resumeItem) resumeItem.hidden = !hasDraft();
    btn.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
    // Focus first visible menuitem only on keyboard activation (WCAG 2.4.3:
    // mouse activation should not change focus). The flag is set by the
    // btn keydown handler and cleared after the click.
    if (stealFocus) {
      var first = visibleMenuItems()[0];
      if (first) try { first.focus(); } catch (_) {}
    }
  }
  function close(returnFocus) {
    var btn = getBtn(), menu = getMenu();
    if (!btn || !menu) return;
    btn.setAttribute('aria-expanded', 'false');
    menu.hidden = true;
    if (returnFocus) try { btn.focus(); } catch (_) {}
  }
  function wireDropdown(btn) {
    if (!btn || btn.dataset.d10Wired === 'true') return;
    var menu = document.getElementById('dashboard-hero-more-menu');
    if (!menu) return;
    btn.dataset.d10Wired = 'true';
    // Mark keyboard activation BEFORE the click fires. Browsers dispatch
    // click on Enter/Space; the keydown handler fires first so the flag
    // is set in time for the click handler to read it.
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar' ||
          e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        btn.dataset.activateViaKbd = 'true';
      }
    });
    // Toggle on trigger click. No e.stopPropagation — the outside-click
    // listener already guards on btn.contains(target).
    btn.addEventListener('click', function () {
      var viaKbd = btn.dataset.activateViaKbd === 'true';
      btn.dataset.activateViaKbd = '';
      if (btn.getAttribute('aria-expanded') === 'true') close();
      else open(viaKbd);
    });
    // Clicking a menu item closes the menu + returns focus to trigger.
    menu.addEventListener('click', function (e) {
      var t = e.target;
      if (t && typeof t.closest === 'function') {
        var item = t.closest('.dashboard-dropdown-item');
        if (item && !item.hidden) close(true);
      }
    });
  }
  // Initial pass (in case dashboard is already mounted when IIFE runs).
  var initialBtn = getBtn();
  if (initialBtn) wireDropdown(initialBtn);
  // UX9: Pre-set Resume Draft hidden state at init so the dropdown
  // item reflects draft existence before first ⋯ click.
  var menuEl = getMenu();
  if (menuEl) {
    var resumeItem = menuEl.querySelector('#dashboard-btn-resume');
    if (resumeItem) resumeItem.hidden = !hasDraft();
  }
  // Document-level listeners — attached ONCE per page load via the
  // document.__d10DocWired flag. Prevents HMR / re-include stacking.
  // Each fire re-queries the latest btn/menu refs so SPA view swaps
  // with new mount nodes Just Work.
  if (!document.__d10DocWired) {
    document.__d10DocWired = true;
    document.addEventListener('click', function (e) {
      var btn = getBtn(), menu = getMenu();
      if (!btn || !menu) return;
      if (btn.getAttribute('aria-expanded') !== 'true') return;
      if (menu.contains(e.target) || btn.contains(e.target)) return;
      close();
    });
    document.addEventListener('keydown', function (e) {
      var btn = getBtn(), menu = getMenu();
      if (!btn || !menu) return;
      // Tab closes the menu (returns focus to trigger) when open —
      // WAI-ARIA menu pattern. Shift+Tab also closes.
      if (e.key === 'Tab' && btn.getAttribute('aria-expanded') === 'true') {
        close(true);
        return;
      }
      if (btn.getAttribute('aria-expanded') !== 'true') return;
      if (e.key === 'Escape') { close(true); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        var items = visibleMenuItems();
        if (!items.length) return;
        var idx = items.indexOf(document.activeElement);
        // Linear clamp at both ends (no wrap — matches ARIA Authoring
        // Practices for menubar / menu patterns). ArrowDown at last stays;
        // ArrowUp at first stays.
        if (e.key === 'ArrowDown') idx = (idx < 0 ? 0 : Math.min(idx + 1, items.length - 1));
        else if (e.key === 'ArrowUp') idx = (idx <= 0 ? 0 : idx - 1);
        else if (e.key === 'Home') idx = 0;
        else if (e.key === 'End') idx = items.length - 1;
        try { items[idx].focus(); } catch (_) {}
      }
    });
  }
  // MutationObserver: detect when the button is added to DOM (SPA view swap).
  if (typeof MutationObserver !== 'undefined') {
    var observer = new MutationObserver(function () {
      var btn = getBtn();
      if (btn && btn.dataset.d10Wired !== 'true') wireDropdown(btn);
    });
    observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
  } else {
    // Fallback: poll (older browsers without MutationObserver).
    var attempts = 0;
    var interval = setInterval(function () {
      attempts++;
      var btn = getBtn();
      if (btn) wireDropdown(btn);
      if (attempts > 50) clearInterval(interval);
    }, 100);
  }
})();var CANVAS_HEAD_TEMPLATE = '<div class="canvas-head"><h2 class="canvas-title" data-i18n="dashboard.canvas.title">Overview</h2>'
  + '<div class="canvas-tools" id="dashboard-canvas-tools">'
  + '<span class="canvas-filters">'
  + '<button type="button" class="pill on" data-filter="all" aria-pressed="true" data-i18n="dashboard.canvas.filter.all"></button>'
  + '<span id="dw-cat-pills"></span>'
  + '</span>'
  + '<button type="button" class="pill pill-customize" id="dashboard-btn-customize" aria-label="Customize dashboard widgets" data-i18n="dashboard.canvas.customize">⚙ Customize</button>'
  + '</div></div>';

// ── Dynamic canvas tools builder ─────────────────────────────────────
// globalUpdateCanvasTools() — Rebuilds filter pills and widget counts
// based on which categories have widgets currently visible in both the
// focus and secondary grids. Called from globalArrangeDashboardWidgets()
// and at mount time so the tools bar always reflects real widget state.
// Idempotent — safe to call repeatedly.
function globalUpdateCanvasTools() {
  if (typeof document === 'undefined') return;
  var tools = document.getElementById('dashboard-canvas-tools');
  if (!tools) return;

  // Read widget visibility state from localStorage (matches td_widget_visibility
  // consumed by globalArrangeDashboardWidgets).
  var visOverride = {};
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_widget_visibility');
      if (raw) visOverride = JSON.parse(raw) || {};
    }
  } catch (_) {}

  // Collect all widget slots with data-widget-cat from both grids.
  var focusGrid = document.getElementById('dw-focus-grid');
  var secGrid = document.getElementById('dw-secondary-grid');
  if (!focusGrid || !secGrid) return;

  var allWidgetSlots = [];
  [focusGrid, secGrid].forEach(function (grid) {
    var slots = grid.querySelectorAll('[data-widget-cat]');
    for (var s = 0; s < slots.length; s++) {
      allWidgetSlots.push(slots[s]);
    }
  });

  // Count visible widgets and discover unique categories.
  var catSet = {};
  var visibleCount = 0;
  for (var i = 0; i < allWidgetSlots.length; i++) {
    var slot = allWidgetSlots[i];
    var isVisible = _slotHasVisibleWidget(slot);
    var slotId = slot.id;
    var isOverridden = visOverride[slotId] === false;
    if (isVisible && !isOverridden) {
      visibleCount++;
      var cats = (slot.getAttribute('data-widget-cat') || '').split(/\s+/);
      for (var c = 0; c < cats.length; c++) {
        var cat = cats[c].trim();
        if (cat) catSet[cat] = (catSet[cat] || 0) + 1;
      }
    }
  }

  // Derive category display names and icons.
  var CAT_META = {
    'cond': { label: 'Conditions', icon: '🌤️' },
    'gear': { label: 'Gear', icon: '🎒' },
    'activity': { label: 'Activity', icon: '🏔️' }
  };

  // Build dynamic category pills — only for categories that have visible widgets.
  var catKeys = Object.keys(catSet);
  var pillsHtml = '';
  for (var j = 0; j < catKeys.length; j++) {
    var ck = catKeys[j];
    var meta = CAT_META[ck] || { label: ck.charAt(0).toUpperCase() + ck.slice(1), icon: '📊' };
    var currentFilter = tools.getAttribute('data-active-filter') || 'all';
    var isOn = currentFilter === ck;
    pillsHtml += '<button type="button" class="pill' + (isOn ? ' on' : '') + '" data-filter="' + ck + '" aria-pressed="' + (isOn ? 'true' : 'false') + '">'
      + meta.icon + ' ' + meta.label + ' <span class="cat-count">' + catSet[ck] + '</span>'
      + '</button>';
  }

  var catContainer = document.getElementById('dw-cat-pills');
  if (catContainer) {
    // UX4: Avoid destructive pill rebuild on every render. If the pill
    // HTML hasn't changed (same categories, same counts), skip the
    // innerHTML assignment — preserves focus for keyboard users and
    // avoids unnecessary DOM thrash.
    if (catContainer.innerHTML !== pillsHtml) {
      catContainer.innerHTML = pillsHtml;
    }
  }

  // ── Wire the customize button to open the Widget Panel ──
  // Note: the button is also wired in globalMountDashboardView via
  // heroRoot.querySelector for mock DOM compatibility. This path is
  // a fallback for when globalUpdateCanvasTools is called standalone
  // (e.g. from WidgetsPanel.softToggle via globalArrangeDashboardWidgets).
  var customizeBtn = document.getElementById('dashboard-btn-customize');
  if (customizeBtn && typeof customizeBtn.getAttribute === 'function' && customizeBtn.getAttribute('data-dw-customize-wired') !== 'true') {
    if (typeof customizeBtn.setAttribute === 'function') customizeBtn.setAttribute('data-dw-customize-wired', 'true');
    customizeBtn.addEventListener('click', function () {
      try {
        var opened = false;
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          opened = window.globalRightInspector.mountPanel('widgets');
        }
        if (!opened && typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('widgets');
          opened = true;
        }
        if (!opened && typeof window !== 'undefined' && typeof window.globalRenderWidgetGallery === 'function') {
          var container = document.getElementById('widgets-inline-container');
          if (container) {
            window.globalRenderWidgetGallery(container, { view: container.dataset.view || 'grid', category: container.dataset.category || 'all' });
            opened = true;
          }
        }
        if (!opened && typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          window.globalShowToast('Widgets', 'Widget panel is not available right now.', { variant: 'warning', duration: 3000 });
        }
      } catch (_) { /* best-effort */ }
    });
  }

  // ── Wire filter pill click (delegated via tools container) ──
  if (!tools.dataset.dwFilterWired) {
    tools.dataset.dwFilterWired = 'true';
    tools.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.getAttribute) return;
      var filter = t.getAttribute('data-filter');
      if (!filter) return;

      // Toggle pill active states + aria-pressed.
      var allPills = tools.querySelectorAll('.pill[data-filter]');
      for (var p = 0; p < allPills.length; p++) {
        var active = allPills[p] === t;
        allPills[p].classList.toggle('on', active);
        allPills[p].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      tools.setAttribute('data-active-filter', filter);

      // Read visibility overrides (same contract as globalArrangeDashboardWidgets).
      // Hidden widgets must stay hidden even when their category is active.
      var visOverride = {};
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          var rawVis = window.localStorage.getItem('td_widget_visibility');
          if (rawVis) visOverride = JSON.parse(rawVis) || {};
        }
      } catch (_) {}

      // Filter slots in BOTH grids (focus + secondary).
      var grids = document.querySelectorAll('.dashboard-widget-grid');
      for (var g = 0; g < grids.length; g++) {
        var slots = grids[g].querySelectorAll('[data-widget-cat]');
        for (var s = 0; s < slots.length; s++) {
          var slot = slots[s];
          var slotId = slot.id;
          var isHidden = visOverride[slotId] === false;
          var hasVisibleWidget = _slotHasVisibleWidget(slot);
          if (filter === 'all') {
            slot.style.display = (isHidden || !hasVisibleWidget) ? 'none' : '';
          } else {
            var cats = slot.getAttribute('data-widget-cat') || '';
            var matches = cats.indexOf(filter) !== -1;
            slot.style.display = (matches && !isHidden && hasVisibleWidget) ? '' : 'none';
          }
        }
      }

      // Recalculate section counts to reflect filtered widget state.
      var fCountAfter = 0, sCountAfter = 0;
      var focusGridAfter = document.getElementById('dw-focus-grid');
      var secGridAfter = document.getElementById('dw-secondary-grid');
      if (focusGridAfter) {
        focusGridAfter.querySelectorAll('[data-widget-cat]').forEach(function (el) {
          if (_slotHasVisibleWidget(el)) fCountAfter++;
        });
      }
      if (secGridAfter) {
        secGridAfter.querySelectorAll('[data-widget-cat]').forEach(function (el) {
          if (_slotHasVisibleWidget(el)) sCountAfter++;
        });
      }
      var fcAfter = document.getElementById('dw-focus-count');
      if (fcAfter) fcAfter.textContent = String(fCountAfter);
      var scAfter = document.getElementById('dw-secondary-count');
      if (scAfter) scAfter.textContent = String(sCountAfter);
    });
  }
}
if (typeof window !== 'undefined') {
  window.globalUpdateCanvasTools = globalUpdateCanvasTools;
}

// --- P2.12: Hero-to-header split ---
// HERO_TEMPLATE is mounted into the shell's #shell-header slot (grid-area: "header").
// DASHBOARD_HEADER_TEMPLATE  → just HERO_TEMPLATE (rendered into #shell-header).
// DASHBOARD_CANVAS_TEMPLATE → CANVAS_HEAD + WIDGET_GRID (rendered into #shell-canvas).
// DASHBOARD_TEMPLATE         → concatenation of both (kept for the no-shell fallback).
var DASHBOARD_HEADER_TEMPLATE = HERO_TEMPLATE;
var DASHBOARD_CANVAS_TEMPLATE = '<div class="dashboard-canvas-zone">' + CANVAS_HEAD_TEMPLATE + WIDGET_GRID_TEMPLATE + '<div id="welcome-inline-container"></div>' + '</div>';
var DASHBOARD_TEMPLATE = '<div class="dashboard-canvas-zone">' + CANVAS_HEAD_TEMPLATE + HERO_TEMPLATE + WIDGET_GRID_TEMPLATE + '<div id="welcome-inline-container"></div>' + '</div>';

// ─── Shell slot helpers ────────────────────────────────────────────────────
// P2.12 cross-view helper: clear the shell's #shell-header slot so the
// dashboard's hero doesn't persist when the user navigates to a view
// that doesn't render the hero (Trip Designer, Active Trip, future views).
// Idempotent and best-effort — safe to call before a mount that will
// re-populate the slot (dashboard re-mount is a no-op since the hero is
// rewritten immediately after). Exposed on window so ActiveTripView +
// TripDesignerView can import-style it without a deep DI refactor.
function globalClearShellHeader() {
  var hdr = document.getElementById('shell-header');
  if (hdr && typeof hdr.innerHTML === 'string') hdr.innerHTML = '';
}
if (typeof window !== 'undefined') window.globalClearShellHeader = globalClearShellHeader;



var SUPPORTED_LOCALES = ['en', 'es'];

// Default locale — align with src/views/index-shell.html <html lang="...">
// decision (en is the dev locale; es folds in via the same Object.assign).
function detectLocale() {
  // Fallback chain: explicit td_locale storage > navigator.language slice(0, 2)
  // > 'en'. Non-{en, es} prefixes (e.g., 'zh', 'fr') drop to 'en' per the
  // current SUPPORTED_LOCALES allowlist. Adding a new locale means adding
  // it to the allowlist AND shipping matching keys in DashboardView.html's
  // inline i18nDict.
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage && window.localStorage.getItem('td_locale');
    if (stored && SUPPORTED_LOCALES.indexOf(stored) !== -1) return stored;
  } catch (_) { /* localStorage may be unavailable in tests / private browsing */ }
  if (typeof navigator !== 'undefined' && navigator && navigator.language) {
    const lang = String(navigator.language).slice(0, 2).toLowerCase();
    if (SUPPORTED_LOCALES.indexOf(lang) !== -1) return lang;
  }
  // Fallback: also check window.navigator. In a real browser, `navigator`
  // and `window.navigator` are the same object — but in vm.runInContext
  // sandboxes the global `navigator` is undefined while `window.navigator`
  // can be present (tests set `window.navigator = { language: ... }` to
  // simulate browser env). This branch keeps detectLocale working in both.
  try {
    if (window.navigator && window.navigator.language) {
      const lang = String(window.navigator.language).slice(0, 2).toLowerCase();
      if (SUPPORTED_LOCALES.indexOf(lang) !== -1) return lang;
    }
  } catch (_) { /* swallow */ }
  return 'en';
}

/**
 * Pick the (gradient class, emoji) pair for the current hour.
 * - morning:    05:00 ≤ h < 12:00  → sunrise palette
 * - afternoon:  12:00 ≤ h < 18:00  → midday palette
 * - evening:    else               → sunset palette
 *
 * @param {number} [hour] - 0..23. Defaults to the current wall-clock hour.
 * @returns {{className: string, emoji: string, i18nKey: string}}
 */
function resolveTimeOfDay(hour) {
  const h = typeof hour === 'number' ? hour : (typeof Date !== 'undefined' ? new Date().getHours() : 12);
  if (h >= 5 && h < 12) {
    return { className: 'dashboard-greeting-morning', emoji: '☀️', i18nKey: 'dashboard.hero.greeting.morning' };
  }
  if (h >= 12 && h < 18) {
    return { className: 'dashboard-greeting-afternoon', emoji: '🌤️', i18nKey: 'dashboard.hero.greeting.afternoon' };
  }
  return { className: 'dashboard-greeting-evening', emoji: '🌙', i18nKey: 'dashboard.hero.greeting.evening' };
}

/**
 * P2.6 PR-N: delegate hero-stats reads to UserStatsRepository.
 *
 * Before P2.6 this function iterated localStorage keys (td_user_stats →
 * td_trips → td_trip_logs) and produced a minimal {tripsCount, totalKm,
 * level} shape. Now it delegates to UserStatsRepository.get() which does
 * the same localStorage-cascade internally (plus the MongoDB-refresh path)
 * and returns the full aggregate shape. The subset extraction here keeps
 * the existing hero contract stable so no consumer code changes are needed.
 *
 * @returns {{tripsCount: number, totalKm: number, level: string}}
 */
function globalGetDashboardHeroStats() {
  const defaults = { tripsCount: 0, totalKm: 0, level: 'Scout' };
  if (typeof window === 'undefined') return defaults;
  try {
    const repo = window.UserStatsRepository;
    if (repo && typeof repo.get === 'function') {
      const full = repo.get();
      if (full && typeof full === 'object') {
        return {
          tripsCount: Number(full.tripsCount) || 0,
          totalKm: Number(full.totalKm) || 0,
          level: typeof full.level === 'string' ? full.level : defaults.level,
        };
      }
    }
  } catch (_) { /* fall through to defaults */ }
  return defaults;
}

// ── Hero detail helpers ──────────────────────────────────────────────────
function applyI18n(rootHtml, locale) {
  // WARNING: regex-based HTML mutator (limitation per code-reviewer
  // closeout). Works for DASHBOARD_TEMPLATE because the template is FLAT —
  // no nested children inside [data-i18n] spans, no mixed tag levels. If
  // DASHBOARD_TEMPLATE ever gains nested elements inside a data-i18n span
  // (e.g., `<button><span data-i18n="x">y</span> more</button>`), the
  // regex would match the outer span and swallow the trailing text.
  // Migration path: replace this with a DOM walker (parse rootHtml via
  // DOMParser, walk [data-i18n] nodes, serialize back).
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
  const dict = window.i18nDict;

  let out = rootHtml;
  // [data-i18n="key"] pattern.
  out = out.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_match, tag, attrsBefore, key, attrsAfter, inner) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
      return '<' + tag + attrsBefore + ' data-i18n="' + key + '"' + attrsAfter + '>' + value + '</' + tag + '>';
    }
  );
  // [data-i18n="..."] self-closing variant (button spans wrapped around the i18n).
  out = out.replace(
    /<span([^>]*)data-i18n="([^"]+)"([^>]*)><\/span>/gi,
    function (_match, before, key, after) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || '';
      return '<span' + before + ' data-i18n="' + key + '"' + after + '>' + value + '</span>';
    }
  );
  return out;
}

/**
 * Mount the WelcomeHero + 3-widget grid into a canvas slot. Idempotent:
 * re-mounting cleanly replaces prior innerHTML before re-applying.
 *
 * Orchestrator sequence:
 *   1. Compute time-of-day, hero stats, locale.
 *   2. Build the localized DASHBOARD_TEMPLATE (hero + empty widget slots).
 *   3. Set canvas innerHTML (hero renders with locale strings; slots empty).
 *   4. Mutate post-render DOM (hero emoji, greeting, stats data-bind spans).
 *   5. Wire hero action buttons (Resume/Import aria-disabled, Plan gated).
 *   6. Call each widget's mount() with its slot element + props (if registered).
 *
 * @param {Element} canvasEl - the #shell-canvas container
 * @param {{dateHour?: number, stats?: object, locale?: string, quickActionDrafts?: number}} [props]
 */
function globalMountDashboardView(canvasEl, props) {
  props = props || {};
  if (!canvasEl) return;

  // ── Mode normalization on mount ─────────────────────────────────────
  // When localStorage's `td_shell_mode` carries 'deployed' from a prior
  // active-trip session (user closed the tab mid-trip), ShellMode.init()
  // lands here in 'deployed' WITHOUT firing _notify() — so the rail
  // subscriber would otherwise paint DEPLOYED_TABS over dashboard
  // content. Forced set('dashboard') flips currentMode + persists +
  // fires all mode subscribers synchronously. Idempotent — no-op when
  // already 'dashboard', so the I.2 listener's microtask re-mount stays
  // zero-overhead (its inner set('dashboard') returns false, no notify,
  // no second microtask — verified safe, not a loop).
  if (typeof window !== 'undefined' && window.globalShellMode &&
      typeof window.globalShellMode.set === 'function') {
    window.globalShellMode.set('dashboard');
  }

  // Clear the shell header slot so the header row collapses to 0 height,
  // making the shell rail span from topbar to footer (consistent with
  // TripDesignerView behavior — see TripDesignerView.mjs mount()).
  try { window.globalClearShellHeader(); } catch (_) { /* best-effort */ }

  const time = resolveTimeOfDay(props.dateHour);
  const stats = props.stats || globalGetDashboardHeroStats();
  const locale = props.locale || detectLocale();

  // Use the concatenated DASHBOARD_TEMPLATE (hero + canvas head + widgets)
  // so all content lives inside the canvas. The header slot stays empty,
  // collapsing the header grid row to 0 — the rail fills topbar-to-footer.
  const template = DASHBOARD_TEMPLATE;

  // Apply i18n first so the final innerHTML is locale-correct.
  const localized = applyI18n(template, locale);

  // Insert into the canvas.
  canvasEl.innerHTML = localized;

  // Hero elements are now inline in the canvas — scope all lookups here.
  const heroRoot = canvasEl;

  // Mutate the post-render DOM:
  // - Add the time-of-day gradient class to the h1.
  // - Set the hero emoji.
  // - Fill in the stats data-bind spans.
  // P2.12: hero lives in #shell-header when the slot is present, so all
  // hero-scoped queries go through `heroRoot` (headerEl || canvasEl).
  const h1 = heroRoot.querySelector('#dashboard-hero-heading');
  if (h1) {
    // Strip placeholder class + apply the time-of-day class.
    h1.className = time.className;
    // Use the locale-resolved greeting text from i18nDict.
    try {
      const greeting = window.i18nDict && window.i18nDict[time.i18nKey]
        && (window.i18nDict[time.i18nKey][locale] || window.i18nDict[time.i18nKey].en);
      if (greeting) h1.textContent = greeting;
    } catch (_) { /* fallback — leave the rendered text as-is */ }
  }
  const emojiEl = heroRoot.querySelector('[data-bind="hero-emoji"]');
  if (emojiEl) {
    let weatherEmoji = null;
    try {
      const wCurrent = (window.lastApiResult && window.lastApiResult.weather && window.lastApiResult.weather.current)
        ? window.lastApiResult.weather.current
        : null;
      if (wCurrent && wCurrent.condition) {
        let isNight = false;
        if (typeof window.globalIsNight === 'function') {
          isNight = window.globalIsNight(window.lastApiResult.weather);
        }
        const temp = (typeof wCurrent.temp === 'number') ? wCurrent.temp : null;
        if (typeof window.globalGetWeatherEmoji === 'function') {
          weatherEmoji = window.globalGetWeatherEmoji(wCurrent.condition, isNight, temp);
        }
      }
    } catch (_) { /* fallback */ }
    emojiEl.textContent = weatherEmoji || time.emoji;
  }
  const kmEl = heroRoot.querySelector('[data-bind="total-km"]');
  if (kmEl) kmEl.textContent = String(stats.totalKm);

  // Banners rendering logic based on active scenario or real state
  if (typeof window.globalRenderScenarioBanners === 'function') {
    try {
      window.globalRenderScenarioBanners(heroRoot, '.dashboard-hero-card', 'dashboard', canvasEl);
    } catch (_) { /* swallow — non-blocking */ }
  }

  // ── Active-trip context swap ─────────────────────────────────────
  // Widgets are no longer hidden based on trip state — they move between
  // Focus and Everything else sections via globalArrangeDashboardWidgets().
  // Hero chip + CTA still adapt to active-trip context.
  const atDraft = globalGetDesignerDraft();
  const atScenario = (typeof window !== 'undefined' && window.localStorage)
    ? (window.localStorage.getItem('mock_scenario') || 'none') : 'none';
  const atActive = !!atDraft;
  let canvasRoot = canvasEl;
  if (!canvasRoot && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    try { canvasRoot = document.getElementById('shell-canvas'); } catch (_) { canvasRoot = null; }
  }
  if (canvasRoot && canvasRoot.classList && typeof canvasRoot.classList.toggle === 'function') {
    canvasRoot.classList.toggle('dashboard-active-trip', atActive);
  }
  // Toggle active-mode visual on the hero card itself.
  var activeHeroCard = heroRoot.querySelector('.dashboard-hero-card');
  if (activeHeroCard && activeHeroCard.classList && typeof activeHeroCard.classList.toggle === 'function') {
    activeHeroCard.classList.toggle('dashboard-hero-active', atActive);
  }
  // Hero trip-chip + CTA swap.
  const isEl = function (n) {
    return n && typeof n.querySelector === 'function' && typeof n.setAttribute === 'function';
  };
  const tripChip = heroRoot.querySelector('.dashboard-trip-chip');
  const distChip = heroRoot.querySelector('.dashboard-dist-chip');
  const activeDurationChip = heroRoot.querySelector('.dashboard-active-duration-chip');
  const activeGearChip = heroRoot.querySelector('.dashboard-active-gear-chip');
  const completedChip = heroRoot.querySelector('.dashboard-completed-chip');
  const starterChip = heroRoot.querySelector('.dashboard-starter-chip');
  const planCta = heroRoot.querySelector('#dashboard-btn-plan-new');
  // UX1: plan-first button consolidated into plan-new — text changes
  // dynamically via the CTA visibility logic below.

  if (atActive) {
    if (isEl(tripChip)) {
      tripChip.hidden = false;
      const chipText = tripChip.querySelector('[data-bind="active-trip-chip"]');
      let label = atDraft ? (atDraft.origin || atDraft.activity || 'Active trip') : 'Active trip';
      const homeName = _resolveHomeLocationName();
      if (homeName && /^[^A-Za-z\u00C0-\u024F]*$/.test(String(label))) {
        label = homeName;
      }
      if (chipText && typeof chipText.textContent !== 'undefined') chipText.textContent = 'Active: ' + label;
    }
    if (isEl(activeDurationChip)) {
      activeDurationChip.hidden = false;
      const durText = activeDurationChip.querySelector('[data-bind="active-trip-duration"]');
      if (durText) {
        const days = atDraft && atDraft.durationDays ? atDraft.durationDays : 4;
        durText.textContent = days + ' Day' + (days === 1 ? '' : 's');
      }
    }
    if (isEl(activeGearChip)) {
      activeGearChip.hidden = false;
      const gearText = activeGearChip.querySelector('[data-bind="active-trip-gear"]');
      if (gearText) {
        const act = atDraft && (atDraft.activity || atDraft.origin) ? (atDraft.activity || atDraft.origin) : 'Pack';
        gearText.textContent = act + ' gear';
      }
    }
    // Replace the generic greeting with trip-aware hero.
    try {
      const hero = buildActiveTripHero(atDraft, locale);
      const h1El = heroRoot.querySelector('#dashboard-hero-heading');
      if (h1El && hero.greeting) {
        h1El.textContent = hero.greeting;
        // Preserve time-of-day gradient class set during initial greet.
      }
      const subEl = heroRoot.querySelector('[data-bind="hero-sub"]');
      if (subEl && hero.sub) subEl.textContent = hero.sub;
    } catch (_) { /* best-effort */ }
    if (distChip) distChip.hidden = true;
    if (completedChip) completedChip.hidden = true;
    if (starterChip) starterChip.hidden = true;
  } else {
    if (isEl(tripChip)) tripChip.hidden = true;
    if (activeDurationChip) activeDurationChip.hidden = true;
    if (activeGearChip) activeGearChip.hidden = true;
    if (distChip) distChip.hidden = false;
  }

  // ── Scenario-specific chip visibility ─────────────────────────────
  // last-trip-chip: shown when user has trip history and no active trip.
  // newuser-chip: shown when 0 trips are saved AND no active trip.
  const lastTripChip = heroRoot.querySelector('.dashboard-last-trip-chip');
  const newuserChip = heroRoot.querySelector('.dashboard-newuser-chip');
  const subEl = heroRoot.querySelector('[data-bind="hero-sub"]');
  let tripsCount = 0;
  try {
    const stats = globalGetDashboardHeroStats();
    tripsCount = stats.tripsCount || 0;
  } catch (_) { /* best-effort */ }
  const isNewUser = (tripsCount === 0 && !atActive);
  const hasHistory = (tripsCount > 0 && !atActive);

  if (isNewUser) {
    if (newuserChip) newuserChip.hidden = false;
    if (starterChip) starterChip.hidden = false;
    if (lastTripChip) lastTripChip.hidden = true;
    if (completedChip) completedChip.hidden = true;
    // New-user greeting: different sub-quote
    if (subEl) {
      try {
        const dict = window.i18nDict;
        if (dict && dict['dashboard.hero.subquote.newuser']) {
          // UX10: Template now carries the default text via data-i18n;
          // this setter only overrides when the i18n dict has a value.
          var i18nValue = dict['dashboard.hero.subquote.newuser'][locale];
          if (i18nValue) subEl.textContent = i18nValue;
        }
      } catch (_) { /* best-effort */ }
    }
  } else if (hasHistory) {
    if (lastTripChip) lastTripChip.hidden = false;
    if (completedChip) completedChip.hidden = false;
    if (newuserChip) newuserChip.hidden = true;
    if (starterChip) starterChip.hidden = true;

    if (isEl(completedChip)) {
      const compText = completedChip.querySelector('[data-bind="completed-trips-text"]');
      if (compText) compText.textContent = tripsCount + ' trip' + (tripsCount === 1 ? '' : 's') + ' logged';
    }
    // Populate last-trip-chip with most recent trip name
    if (lastTripChip) {
      try {
        var lastTripText = lastTripChip.querySelector('[data-bind="last-trip-text"]');
        if (lastTripText) {
          var logs = [];
          try {
            var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
            if (raw) {
              var parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) logs = parsed;
            }
          } catch (_) {}
          if (logs.length) {
            var sorted = logs.slice().sort(function (a, b) {
              var ta = (b && (b.completedAt || b.endTs || b.startTs || 0)) || 0;
              var tb = (a && (a.completedAt || a.endTs || a.startTs || 0)) || 0;
              return ta - tb;
            });
            var recent = sorted[0];
            if (recent) {
              var name = recent.activity || recent.name || recent.locationName || 'Trip';
              lastTripText.textContent = 'Last trip: ' + name;
            }
          }
        }
      } catch (_) { /* best-effort */ }
    }
  } else {
    if (lastTripChip) lastTripChip.hidden = true;
    if (newuserChip) newuserChip.hidden = true;
    if (completedChip) completedChip.hidden = true;
    if (starterChip) starterChip.hidden = true;
  }

  // ── Consolidated CTA visibility ───────────────────────────────────
  // Logic:
  //   • Active trip present → show BOTH "Resume Trip" (#dashboard-btn-resume-trip)
  //     and "Plan New Trip" (#dashboard-btn-plan-new). The plan-new button is
  //     restyled as a destructive/orange warning (see .dashboard-plan-cta.warn)
  //     because starting a new trip discards the in-progress one.
  //   • New user (no stored trips, no active trip) → "Plan Your First Trip"
  //     (same button, text updated via data-i18n swap on #dw-plan-cta-label).
  //   • Everyone else (has history or default) → "Plan New Trip" (normal).
  const resumeCta = heroRoot.querySelector('#dashboard-btn-resume-trip');
  const planWarnIco = (planCta && typeof planCta.querySelector === 'function') ? planCta.querySelector('.plan-warn-ico') : null;
  function _setWarn(on) {
    if (planCta) planCta.classList.toggle('warn', !!on);
    if (planWarnIco) planWarnIco.hidden = !on;
  }
  if (atActive) {
    if (isEl(planCta)) { planCta.hidden = false; planCta.setAttribute('aria-label', 'Plan a new trip — your active trip will be discarded'); }
    if (isEl(resumeCta)) resumeCta.hidden = false;
    _setWarn(true);
  } else {
    // UX1: plan-first button consolidated into plan-new — both new-user
    // ("Plan Your First Trip") and returning ("Plan New Trip") profiles
    // use the same primary CTA. The greeting copy already differentiates.
    if (isEl(planCta)) { planCta.hidden = false; planCta.setAttribute('aria-label', 'Plan new trip — opens Trip Designer'); }
    if (isEl(resumeCta)) resumeCta.hidden = true;
    _setWarn(false);
  }

  // Wire hero action buttons.
  // Wire action buttons. Use planNew.addEventListener (NOT the global
  // typeof addEventListener === 'function' check) — the latter fails in
  // vm.runInContext test sandboxes that don't expose addEventListener as a
  // global, even though mock nodes do expose it per-instance. Checking the
  // element's own method is also more semantically correct.
  // P2.12: hero buttons live in #shell-header when slot is present, so
  // query through heroRoot (headerEl || canvasEl) — same probes as above.
  // P2.10-fix v3 — SINGLE SOURCE OF TRUTH: flip the shell mode. The onChange
  // listener in TripDesignerView.mjs handles the actual mount so the Trip
  // Designer never renders twice. Stale-mode guard: if a prior session left
  // localStorage `td_shell_mode = 'designing'`, shellMode.set() returns false
  // (idempotent no-op) and the onChange listener never fires — in that narrow
  // case we mount directly, exactly once.
  function startNewTrip() {
    var changed = false;
    if (typeof window !== 'undefined' && window.globalShellMode &&
        typeof window.globalShellMode.set === 'function') {
      try { changed = window.globalShellMode.set('designing'); } catch (e) {
        if (window.console && window.console.warn) {
          window.console.warn('[DashboardView] shellMode.set("designing") failed:', e && e.message);
        }
      }
    }
    if (!changed && typeof window !== 'undefined' &&
        typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvasEl);
    }
  }

  // Discard the in-progress trip before starting a fresh one. Defensive:
  // only clears the canonical draft key (mirrors ActiveTripView reset).
  function discardActiveTrip() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('td_shell_designer_draft');
      }
    } catch (_) { /* best-effort */ }
  }

  const planNew = heroRoot.querySelector('#dashboard-btn-plan-new');
  if (planNew && typeof planNew.addEventListener === 'function') {
    planNew.addEventListener('click', function () {
      // When an active trip is in progress, warn the user that starting a
      // new trip discards the current one — offer Continue anyway / Cancel.
      if (atActive) {
        try {
          if (typeof window.globalShowConfirmDialogV2 === 'function') {
            var tripName = (atDraft && (atDraft.origin || atDraft.activity)) || 'your active trip';
            window.globalShowConfirmDialogV2(
              'Start a new trip?',
              'This will discard ' + tripName + '. Your progress, route, and plan for this trip will be lost. Continue anyway?',
              'Continue anyway',
              'Cancel',
              function () { discardActiveTrip(); startNewTrip(); },
              '⚠️',
              '#ef4444',
              'danger'
            );
            return;
          }
        } catch (_) { /* fall through to direct start if dialog unavailable */ }
      }
      startNewTrip();
    });
  }

  // UX1: plan-first button removed — plan-new handles both new-user
  // and returning CTA (both call startNewTrip()).

  // Resume Trip → jump straight back into the active trip (deployed mode).
  const resumeCta2 = heroRoot.querySelector('#dashboard-btn-resume-trip');
  if (resumeCta2 && typeof resumeCta2.addEventListener === 'function') {
    resumeCta2.addEventListener('click', function () {
      try {
        if (typeof window !== 'undefined' && window.globalShellMode &&
            typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('deployed');
        }
      } catch (_) { /* best-effort */ }
    });
  }
  // ── P2.8: Wire Resume Draft + Import CSV click handlers ──────────────────────
  // Resume Draft: enabled when at least one draft exists; click loads the
  // most recent draft + switches to the setup tab + shows a confirmation
  // toast. Disabled state stays aria-disabled so screen readers announce it.
  const resumeBtn = heroRoot.querySelector('#dashboard-btn-resume');
  if (resumeBtn && typeof resumeBtn.addEventListener === 'function') {
    let draftsCount = 0;
    let mostRecentName = '';
    try {
      const draft = globalGetDesignerDraft();
      if (draft) {
        draftsCount = 1;
        mostRecentName = draft.origin || draft.activity || '';
      }
    } catch (_) { /* swallow — fall through to disabled state */ }
    if (draftsCount > 0) {
      if (typeof resumeBtn.removeAttribute === 'function') { resumeBtn.removeAttribute('aria-disabled'); }
      resumeBtn.setAttribute('title', 'Resume your ' + draftsCount + ' saved draft' + (draftsCount === 1 ? '' : 's'));
      resumeBtn.addEventListener('click', function () {
        try {
          // P2.10: resume the most recent draft by populating Trip Designer
          // form state BEFORE switching modes. Without this the designer
          // opens with an empty form — the draft only hydrates AFTER the
          // user clicks CREATE TRIP (which writes to localStorage).
          if (typeof window !== 'undefined') {
            try {
              // Ensure the state singleton exists before populating.
              // If this is the first application boot and no prior Trip
              // Designer interaction has called tdGetState(), the state
              // singleton won't exist yet. Create it now so the draft
              // values aren't silently dropped.
              if (!window.__tripDesignerState) {
                window.__tripDesignerState = {
                  origin: '', destination: '', activity: '', intensity: '',
                  crew: '', startDate: '', durationDays: 4, forecastSource: '', completeFields: {},
                };
              }
              var draftRaw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
              if (draftRaw) {
                var draft = JSON.parse(draftRaw);
                var st = window.__tripDesignerState;
                // If the state singleton already exists, merge the draft
                // values so the designer form shows the saved trip.
                if (st && typeof st === 'object' && draft && typeof draft === 'object') {
                  st.origin = draft.origin || '';
                  st.destination = draft.destination || '';
                  st.activity = draft.activity || '';
                  st.intensity = draft.intensity || '';
                  st.crew = draft.crew || '';
                  st.startDate = draft.startDate || '';
                  st.durationDays = typeof draft.durationDays === 'number' ? draft.durationDays : 4;
                  st.forecastSource = draft.forecastSource || '';
                }
              }
            } catch (_) { /* best-effort — draft may be missing or malformed */ }
          }
          // P2.10-fix v3 — SINGLE SOURCE OF TRUTH: flip shell mode.
          // The TripDesignerView.onChange listener mounts the canvas.
          // Stale-mode guard: if mode was already 'designing', mount
          // directly (the onChange listener was never invoked at init).
          var resumeChanged = false;
          if (typeof window !== 'undefined' && window.globalShellMode &&
              typeof window.globalShellMode.set === 'function') {
            try { resumeChanged = window.globalShellMode.set('designing'); } catch (_) { /* best-effort */ }
          }
          if (!resumeChanged && typeof window !== 'undefined' &&
              typeof window.globalMountTripDesignerView === 'function') {
            window.globalMountTripDesignerView(canvasEl);
          }
          if (typeof window.globalShowToast === 'function') {
            var label = mostRecentName ? 'Resume draft: ' + mostRecentName : 'Resumed your most recent draft';
            try { window.globalShowToast(label, 'success'); } catch (_) { /* best-effort */ }
          }
        } catch (_) { /* swallow */ }
      });
    } else {
      // No drafts — set aria-disabled + reinforce the explanatory title.
      // The D.10 IIFE's open() hides the menu item the first time the
      // user clicks ⋯ (via the hasDraft() pre-open check), so no
      // mount-time visibility tweak is needed. Keeping this branch
      // minimal ensures mount() and the IIFE don't double-manage state.
      resumeBtn.setAttribute('aria-disabled', 'true');
      resumeBtn.setAttribute('title', 'No saved draft — start a new trip to begin');
    }
  }

  // Import CSV: always enabled; click delegates to the existing
  // window.globalClickSelectFile() (defined in src/components/AllGearManager.html)
  // which opens the file picker that drives window.GearDataImporter.parseCSV.
  // Show a confirmation toast after the picker opens.
  const importBtn = heroRoot.querySelector('#dashboard-btn-import');
  if (importBtn && typeof importBtn.addEventListener === 'function') {
    if (typeof importBtn.removeAttribute === 'function') { importBtn.removeAttribute('aria-disabled'); }
    importBtn.setAttribute('title', 'Import gear or trip data from a CSV file');
    importBtn.addEventListener('click', function () {
      if (typeof window.globalClickSelectFile === 'function') {
        try { window.globalClickSelectFile(); } catch (_) { /* best-effort */ }
        if (typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('Pick a CSV file to import', 'info'); } catch (_) {}
        }
      } else if (typeof window !== 'undefined' && !window.__dashboardImportWarnEmitted) {
        // Defensive: in tests / minimal envs globalClickSelectFile may not
        // exist. Warn-once mirrors the P2.1 plan-new gate pattern.
        window.__dashboardImportWarnEmitted = true;
        if (window.console && window.console.warn) {
          window.console.warn('[DashboardView] Import CSV click: window.globalClickSelectFile not available in this environment');
        }
      }
    });
  }

  // ── Widget orchestration (via WidgetRegistry profile) ────────────
  // Uses mountProfile to mount only the widgets relevant to the current
  // dashboard state (welcome, returning, active). Non-profile widgets
  // are cleared from the DOM. Per-widget errors are isolated — one bad
  // mount doesn't block others. Global props (locale) are passed to
  // every widget; per-slot overrides via data-widget-props JSON attribute.
  // Scope to the focus grid only so widgets destined for Everything Else
  // don't get unmounted on initial mount (they move in globalArrangeDashboardWidgets).
  // ── Attach ⋯ action menu to each widget slot ────────────────────
  // Provides hide, collapse/expand, and settings actions per widget.
  // Must run AFTER WidgetRegistry mounts so slots have innerHTML.
  if (typeof window.widgetActionMenu === 'object' &&
      typeof window.widgetActionMenu.attach === 'function') {
    var menuSlots = canvasEl.querySelectorAll('[data-widget]');
    var dyn = _resolveDynamicWidgetSurfaces();
    for (var mi = 0; mi < menuSlots.length; mi++) {
      var ms = menuSlots[mi];
      // B13: Skip hidden widgets — don't attach action menu to
      // plugin-disabled or user-hidden slots (no innerHTML = empty).
      if (ms.style.display === 'none' || !ms.innerHTML.trim()) continue;
      var widgetName = ms.getAttribute('data-widget');
      if (widgetName) {
        // Derive plugin ID from dynamic map (falls back to static WIDGET_NAME_TO_PLUGIN).
        var pluginId = dyn.nameToPlugin[widgetName] || WIDGET_NAME_TO_PLUGIN[widgetName] || null;
        // Derive slot ID from dynamic map (falls back to ms.id or static WIDGET_NAME_TO_SLOTID).
        var slotId = ms.id || dyn.nameToSlot[widgetName] || WIDGET_NAME_TO_SLOTID[widgetName] || null;
        window.widgetActionMenu.attach(ms, widgetName, pluginId, slotId);
      }
    }
  }

  // ── Arrange widgets into Focus / Everything else sections ────────
  // Mirrors ActiveTripView's globalArrangeOverviewSections(). Must run
  // AFTER all widget mounts so slots have populated innerHTML.
  try { globalArrangeDashboardWidgets(); } catch (_) { /* best-effort */ }

  // Dynamic canvas tools — builds context-aware filter pills based on
  // visible widget categories and wires the customize button to open
  // the Widget Panel. Called from globalMountDashboardView AND from
  // globalArrangeDashboardWidgets() so pills always reflect reality.
  try { globalUpdateCanvasTools(); } catch (_) { /* swallow — non-blocking */ }

  // PR-S.2 — General [data-sheet] trigger wiring for elements in the canvas
  try {
    const targets = [canvasEl];

    targets.forEach(function (rootEl) {
      if (!rootEl) return;
      const elements = rootEl.querySelectorAll('[data-sheet]');
      elements.forEach(function (el) {
        if (el.dataset.sheetWired === 'true') return;
        const sheetId = el.getAttribute('data-sheet');
        const target = el.getAttribute('data-sheet-target');
        const openOpts = target ? { section: target } : {};

        const openHandler = function (e) {
          e.preventDefault();
          if (sheetId === 'preferences') {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('preferences', openOpts);
            } else if (typeof window.globalOpenPreferencesModal === 'function') {
              window.globalOpenPreferencesModal(target || 'general');
            }
          } else if (sheetId === 'gear-closet' || sheetId === 'gear') {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('gear-closet', openOpts);
            } else if (typeof window.globalOpenGearClosetInline === 'function') {
              window.globalOpenGearClosetInline();
            }
          } else {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel(sheetId, openOpts);
            }
          }
        };

        el.addEventListener('click', openHandler);
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
            openHandler(e);
          }
        });
        el.dataset.sheetWired = 'true';
      });
    });
  } catch (_) { /* swallow */ }

  // ── First-time welcome dialog (inline on dashboard) ───────────────────
  // If this is the first time the user enters the dashboard and they have
  // signed in once but never completed the welcome dialog, render the 4-step
  // onboarding wizard inline inside #welcome-inline-container.
  // Guarded by isWelcomeActive so we never double-show if handleFirstRun
  // already raised the welcome modal during boot.
  try {
    if (!window.isWelcomeActive &&
        typeof window.showImportSampleDataDialog === 'function') {
      var welcomed = false;
      try { welcomed = window.localStorage.getItem('has_seen_welcome_message') === 'true'; } catch (_) {}
      var signedIn = false;
      try { signedIn = window.localStorage.getItem('td_signed_in_once') === 'true'; } catch (_) {}
      if (!welcomed && signedIn) {
        window.showImportSampleDataDialog();
      }
    }
  } catch (_) { /* non-blocking */ }

}

/**
 * Tear down the hero + widgets. Sets innerHTML to empty string so the
 * canvas slot is reclaimable by another view (TripDesignerView in P3,
 * ActiveTripView in P4). Idempotent.
 *
 * @param {Element} canvasEl
 */
function globalUnmountDashboardView(canvasEl) {
  if (!canvasEl) return;
  // ── Detach ⋯ action menu from each widget slot ──────────────────
  // Must run BEFORE unmounting (so menu elements are still accessible).
  if (typeof window.widgetActionMenu === 'object' &&
      typeof window.widgetActionMenu.detach === 'function') {
    var detachSlots = canvasEl.querySelectorAll('[data-widget]');
    for (var di = 0; di < detachSlots.length; di++) {
      window.widgetActionMenu.detach(detachSlots[di]);
    }
  }

  // Teardown via WidgetRegistry — calls each widget's unmount before
  // clearing (gives widgets a chance to clean up timers / listeners).
  if (typeof window.WidgetRegistry === 'object' &&
      typeof window.WidgetRegistry.unmountSlots === 'function') {
    window.WidgetRegistry.unmountSlots(canvasEl);
  } else {
    canvasEl.innerHTML = '';
  }
}

///
/// refresh(data) — live-update hero stats + widget data. Used when
/// localStorage changes (e.g., user adds a trip). Re-mounts the whole
/// canvas for simplicity; widgets get fresh data via their own
/// refresh(slotEl, data) hooks.
/// function globalRefreshDashboardView(data)
///   - data.stats: { tripsCount, totalKm, level } — overrides localStorage
///   - data.trip: most recent trip log (for LastAdventureWidget refresh)
///   - data.weather: weather data (for ConditionsWidget refresh)
///
/// R11: Debounced at 300ms to coalesce rapid successive calls (e.g.
///      from multiple widget refresh hooks) into a single re-mount.
///      The immediate path is `_globalRefreshDashboardViewImmediate`.
///
var _dashboardRefreshTimer = null;
var _DASHBOARD_REFRESH_DEBOUNCE_MS = 300;

function globalRefreshDashboardView(data) {
  if (typeof window === 'undefined') return;

  // R11: Debounce rapid successive calls into a single re-mount.
  // Each call resets the timer, so only the last call within the
  // window actually triggers the full DOM rebuild.
  if (_dashboardRefreshTimer !== null) {
    clearTimeout(_dashboardRefreshTimer);
  }
  _dashboardRefreshTimer = setTimeout(function () {
    _dashboardRefreshTimer = null;
    _globalRefreshDashboardViewImmediate(data);
  }, _DASHBOARD_REFRESH_DEBOUNCE_MS);
}

function _globalRefreshDashboardViewImmediate(data) {
  if (typeof window === 'undefined') return;
  const canvasEl = (window.document && window.document.getElementById)
    ? window.document.getElementById('shell-canvas')
    : null;
  if (!canvasEl) return;
  // P2.6: trigger a fresh aggregation from MongoDB before re-mounting.
  // Non-blocking — the mount uses the existing cache (get()) while
  // refresh() updates the cache for the NEXT mount.
  const repo = window.UserStatsRepository;
  if (repo && typeof repo.refresh === 'function') {
    try { repo.refresh(); } catch (_) { /* best-effort */ }
  }
  // Re-mount the hero (stats will refresh from data.stats || UserStatsRepository).
  const props = {};
  if (data && data.stats) props.stats = data.stats;
        // B8: Preserve scroll position before re-mount (innerHTML reset
  // destroys the DOM, which resets scroll to top). Capture scrollY first,
  // then restore after the mount completes.
  var savedScrollY = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : 0;
  globalMountDashboardView(canvasEl, props);
  // Restore scroll after the browser has laid out the new content.
  if (savedScrollY > 0) {
    try {
      window.requestAnimationFrame(function () {
        window.scrollTo(0, savedScrollY);
      });
    } catch (_) { /* best-effort */ }
  }
  // Push data to widgets via their own refresh hooks (defensive).
  if (data && data.weather && typeof window.refreshConditionsWidget === 'function') {
    try { window.refreshConditionsWidget(canvasEl.querySelector('#slot-conditions'), { weather: data.weather }); } catch (_) {}
  }
}

// ─── Auto-registration ─────────────────────────────────────────────────────
//
// Register with the shell registry on module init. Per the Slot Registry
// contract (src/shell/registry.mjs), this happens at module evaluation
// time — BEFORE globalMountShell() executes globalShellRegistry.executeAll().
// Order in src/views/index-shell.html (after the chrome mounts) ensures
// this slot registration lands LAST in execution order but BEFORE mount
// (because each include becomes a separate <script>/style block in the
// rendered page, scripts run in source order before mount()).

if (typeof window !== 'undefined') {
  // Expose the mount contract on window so P3/P4 + tests can introspect /
  // override.
  window.globalMountDashboardView = globalMountDashboardView;
  window.globalArrangeDashboardWidgets = globalArrangeDashboardWidgets;
  window.globalUnmountDashboardView = globalUnmountDashboardView;
  window.globalRefreshDashboardView = globalRefreshDashboardView;
  window._globalRefreshDashboardViewImmediate = _globalRefreshDashboardViewImmediate;  // R11: exposed for testability
  window.globalGetDashboardHeroStats = globalGetDashboardHeroStats;
  window.determineDashboardProfile = determineDashboardProfile;

  // ── Register dashboard profiles dynamically from plugin focus maps ─
  // Reads WIDGET_FOCUS_MAP (generated by build-plugin-catalog.mjs from
  // plugin-surfaces.json5) and builds the 3 dashboard profiles:
  //   'first-time' → at-dashboard-welcome
  //   'returning'  → at-dashboard-returning
  //   'active'     → at-dashboard-active
  // Registration happens at module init so mount() can use
  // mountProfile() immediately. When WIDGET_FOCUS_MAP is unavailable
  // (edge envs like tests), profiles are set to empty arrays.
  _registerDashboardProfiles();

  // Register as the canvas mount. Single-slot pattern: only one view owns
  // the canvas per active shell session. P3.1 (TripDesignerView) and
  // P4.1 (ActiveTripView) must call `globalShellRegistry.unregister(
  // 'canvas')` BEFORE registering their own mount — the registry throws
  // on duplicate per src/shell/registry.mjs#Option C. Once P3.x / P4.x
  // land the canonical pattern becomes a per-mode canvas dispatcher
  // (proposal/implementation_roadmap.md §P3 §Q4 + §P4 §OCP). For P2.1
  // v1, owner-by-mount simplifies the mental model.
  if (window.globalShellRegistry && typeof window.globalShellRegistry.register === 'function') {
    try {
      window.globalShellRegistry.register('canvas', globalMountDashboardView);
    } catch (e) {
      // Slot already registered (e.g. test re-load). Per the Option C loud-
      // failure contract, surface to console without overwriting.
      // eslint-disable-next-line no-console
      console.warn('[DashboardView] canvas slot already registered, skipping', e && e.message);
    }
  }

  // I.2 PR-N — Dashboard↔Active Trip round-trip.
  // When the shell mode changes back to 'dashboard' (e.g. user clicks
  // Back in ActiveTripView), re-register the dashboard as the canvas
  // mount + refresh stats from MongoDB + re-mount. Without this
  // listener, the canvas stays empty after ActiveTripView clears it
  // (globalActiveTripOnModeChange clears #shell-canvas on non-deployed
  // modes but nothing re-mounts the dashboard).
  //
  // CRITICAL: the re-mount is deferred via Promise.resolve().then(fn)
  // (microtask) so it runs AFTER all registered onChange listeners have
  // fired their synchronous work for this mode flip. ActiveTripView's
  // listener clears #shell-canvas on non-deployed modes — if we mount
  // synchronously, our mount fires first (DashboardView registered
  // before ActiveTripView) and then ActiveTripView wipes it. Microtask
  // scheduling (Promise.resolve().then) is preferred over setTimeout(0)
  // for determinism: microtasks always run before the next macrotask,
  // vs setTimeout(0)'s 4ms minimum delay on nested timers in browsers.
  // (A.1 — consolidated the previous duplicate docblock into this single
  // canonical version; both occurrences previously said "Dashboard↔Active
  // Trip round-trip" without the Promise.resolve().then reference.)
  if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
    window.globalShellMode.onChange(function (mode) {
      if (mode !== 'dashboard') return;
      Promise.resolve().then(function () {
        try {
          var canvasEl = (typeof document !== 'undefined' && document.getElementById)
            ? document.getElementById('shell-canvas') : null;
          if (!canvasEl) return;
          // Re-register the dashboard as the canvas owner.
          // ActiveTripView / TripDesignerView may have unregistered us.
          try { window.globalShellRegistry.unregister('canvas'); } catch (_) {}
          try { window.globalShellRegistry.register('canvas', globalMountDashboardView); } catch (_) {}
          // Refresh stats from MongoDB.
          var repo = window.UserStatsRepository;
          if (repo && typeof repo.refresh === 'function') {
            try { repo.refresh(); } catch (_) {}
          }
          var achRepo = window.AchievementRepository;
          if (achRepo && typeof achRepo.refresh === 'function') {
            try { achRepo.refresh(); } catch (_) {}
          }
          globalMountDashboardView(canvasEl);
        } catch (_) { /* best-effort */ }
      });
    });
  }
}
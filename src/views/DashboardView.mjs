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
    return (draft && typeof draft === 'object' && (draft.origin || draft.activity)) ? draft : null;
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
      const until = (sr - nowMin) <= nowMin + (1440 - ss) ? (sr - nowMin) : (sr - nowMin);
      return { phase: 'pre-dawn', daylightLeft: fmt(ss - sr), until: fmt(sr - nowMin) };
    }
    return { phase: 'night', daylightLeft: fmt(sr + 1440 - ss), until: fmt(sr + 1440 - nowMin) };
  } catch (_) { return null; }
}

var HERO_TEMPLATE = `
<section class="dashboard-hero" aria-labelledby="dashboard-hero-heading">
  <div class="dashboard-hero-card">
    <div class="dashboard-hero-greeting">
      <div class="dashboard-hero-emoji" data-bind="hero-emoji">☀️</div>
      <h1 id="dashboard-hero-heading" data-bind="hero-greeting" data-i18n-key="dashboard.hero.greeting.placeholder">GOOD DAY, SCOUT</h1>
      <p class="dashboard-hero-sub" data-bind="hero-sub" data-i18n="dashboard.hero.subquote.standard"></p>
        <div class="dashboard-hero-meta" role="group" aria-label="Trip status chips">
          <span class="dashboard-chip dashboard-dist-chip">
            <span class="emoji" aria-hidden="true">🏔️</span>
            <span class="num" data-bind="total-km">0</span>
            <span data-i18n="dashboard.hero.chip.totalDist"></span>
          </span>
          <span class="dashboard-chip dashboard-trip-chip" hidden>
            <span class="dot" style="background:var(--palette-success,#10b981);"></span>
            <span data-bind="active-trip-chip">Active trip</span>
          </span>
          <span class="dashboard-chip dashboard-last-trip-chip" hidden>
            <span aria-hidden="true">🗓️</span>
            <span data-bind="last-trip-text">Last trip · —</span>
          </span>
          <span class="dashboard-chip dashboard-newuser-chip" hidden>
            <span aria-hidden="true">✨</span>
            <span data-i18n="dashboard.hero.chip.newuser"></span>
          </span>
        </div>
      </div>
      <div class="dashboard-hero-actions">
        <button type="button" class="dashboard-qa-btn dashboard-qa-primary dashboard-plan-cta" id="dashboard-btn-plan-new"
                aria-label="Plan new trip — opens Trip Designer">
          <span class="plan-warn-ico" aria-hidden="true" hidden>⚠️</span>
          <span data-i18n="dashboard.hero.action.plan"></span>
        </button>
        <button type="button" class="dashboard-qa-btn dashboard-qa-primary dashboard-plan-first-cta" id="dashboard-btn-plan-first" hidden
                aria-label="Plan your first trip — opens Trip Designer">
          <span data-i18n="dashboard.hero.action.planFirst"></span>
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
  <div class="dw-section" id="dw-focus-wrap">
    <div class="dw-section-head" id="dw-focus-head">
      <span class="lbl"><span class="ic" aria-hidden="true">🎯</span> Focus</span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="dw-focus-count">--</span>
      <span class="dw-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="dashboard-widget-grid" id="dw-focus-grid">
      <div id="slot-conditions" class="grid-span-1" data-widget-cat="cond" data-widget-tint="blue"></div>
      <div id="slot-skyline" class="grid-span-1" data-widget-cat="cond" data-widget-tint="amber"></div>
      <div id="slot-last-adventure" class="grid-span-1" data-widget-cat="activity" data-widget-tint="green"></div>
      <div id="slot-stats" class="grid-span-1" data-widget-cat="gear activity" data-widget-tint="purple"></div>
      <div id="slot-inspiration" class="grid-span-2 widget featured" data-widget-cat="activity" data-widget-tint="amber"></div>
      <div id="slot-tips" class="grid-span-1" data-widget-cat="gear activity cond" data-widget-tint="teal"></div>
      <div id="slot-trip-prep" class="grid-span-1 widget featured" data-widget-cat="activity" data-widget-tint="indigo"></div>
      <div id="slot-trip-quick" class="grid-span-1 widget featured" data-widget-cat="activity" data-widget-tint="emerald"></div>
      <div id="slot-history" class="grid-span-1" data-widget-cat="activity" data-widget-tint="slate"></div>
      <div id="slot-lunar-phase" class="grid-span-1" data-widget-cat="activity" data-widget-tint="blue"></div>
      <div id="slot-gear-checklist" class="grid-span-1" data-widget-cat="gear" data-widget-tint="emerald"></div>
      <div id="slot-gear-closet" class="grid-span-1" data-widget-cat="gear" data-widget-tint="purple"></div>
      <div id="slot-mission-tips" class="grid-span-1" data-widget-cat="activity" data-widget-tint="amber"></div>
      <div id="slot-favourites-rotor" class="grid-span-1" data-widget-cat="activity cond" data-widget-tint="cyan"></div>
      <div id="slot-discovery-rotor" class="grid-span-1" data-widget-cat="activity cond" data-widget-tint="amber"></div>
      <div id="slot-sponsor" class="grid-span-1" data-widget-cat="activity" data-widget-tint="rose"></div>
    </div>
  </div>
  <!-- 📂 Everything else section -->
  <div class="dw-section" id="dw-secondary-wrap">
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
  'slot-favourites-rotor', 'slot-discovery-rotor', 'slot-sponsor'];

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
};

// Focus IDs by context — mirrors ActiveTrip's globalOverviewFocusIDs().
// Planning (no trip): discover/plan widgets. Active trip: execution widgets.
function dwFocusIDs(atActive) {
  if (atActive) {
    return ['slot-conditions', 'slot-trip-prep', 'slot-trip-quick'];
  }    return ['slot-conditions', 'slot-last-adventure', 'slot-stats',
    'slot-inspiration', 'slot-tips', 'slot-history'];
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

// Moves widget slots between #dw-focus-grid and #dw-secondary-grid based
// on the current dashboard context (active trip vs planning). Mirrors
// ActiveTripView's globalArrangeOverviewSections() pattern.
// - Focus widgets go to the focus grid in priority order
// - Non-focus widgets go to secondary with reduced opacity
// - Slots whose td_widget_visibility is false are hidden (display:none)
// - Slots whose associated plugin is disabled are hidden (display:none)
// - Updates section count badges; hides empty secondary section
// - Wires section head collapse toggles (persisted to localStorage)
//
// Called from DashboardView mount AND from WidgetsPanel.softToggle
// so the dashboard reflects visibility changes without remounting.
function globalArrangeDashboardWidgets() {
  var focusGrid = document.getElementById('dw-focus-grid');
  var secGrid = document.getElementById('dw-secondary-grid');
  if (!focusGrid || !secGrid) return;

  var atDraft = globalGetDesignerDraft();
  var atActive = !!atDraft;
  var focusIDs = dwFocusIDs(atActive);

  // Read user visibility overrides from WidgetPanel (td_widget_visibility).
  // Grid widget IDs in WidgetPanel (e.g. 'slot-conditions') match slot IDs.
  var visOverride = {};
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_widget_visibility');
      if (raw) visOverride = JSON.parse(raw) || {};
    }
  } catch (_) {}

  // Plugin-driven visibility: hide widgets whose associated plugin is
  // disabled. Falls back to visible when the plugin catalog / tier helper
  // is unavailable (early boot, test envs).
  function _isWidgetPluginEnabled(slotId) {
    var pluginId = WIDGET_PLUGIN_MAP[slotId];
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

  // Move focus widgets into the focus grid, in order.
  // Skip user-hidden widgets (td_widget_visibility = false) and
  // disabled-plugin widgets.
  focusIDs.forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    if (visOverride[id] === false) {
      if (el.style) el.style.display = 'none';
      return;
    }
    if (!_isWidgetPluginEnabled(id)) {
      if (el.style) el.style.display = 'none';
      return;
    }
    if (el.parentNode !== focusGrid) {
      if (el.style) el.style.display = '';
      focusGrid.appendChild(el);
    }
  });

  // Everything else goes to secondary, in display order.
  // Skip user-hidden widgets (td_widget_visibility = false) and
  // disabled-plugin widgets.
  DW_ALL_SLOTS.forEach(function (id) {
    if (focusIDs.indexOf(id) !== -1) return; // already in focus
    var el = document.getElementById(id);
    if (!el) return;
    if (visOverride[id] === false) {
      if (el.style) el.style.display = 'none';
      return;
    }
    if (!_isWidgetPluginEnabled(id)) {
      if (el.style) el.style.display = 'none';
      return;
    }
    if (el.parentNode !== secGrid) {
      if (el.style) el.style.display = '';
      secGrid.appendChild(el);
    }
  });

  // Update counts (only count visible slots, not user-hidden ones).
  var fCount = 0, sCount = 0;
  focusGrid.querySelectorAll('[data-widget-cat]').forEach(function (el) {
    if (el.style.display !== 'none') fCount++;
  });
  secGrid.querySelectorAll('[data-widget-cat]').forEach(function (el) {
    if (el.style.display !== 'none') sCount++;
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
      wrap.classList.toggle('collapsed');
      _dwCollapsed.focus = wrap.classList.contains('collapsed');
      _saveDwCollapse();
    });
  }
  if (secHead && !secHead.dataset.dwCollapseWired) {
    secHead.dataset.dwCollapseWired = 'true';
    secHead.addEventListener('click', function () {
      var wrap = document.getElementById('dw-secondary-wrap');
      if (!wrap) return;
      wrap.classList.toggle('collapsed');
      _dwCollapsed.secondary = wrap.classList.contains('collapsed');
      _saveDwCollapse();
    });
  }

  // Apply persisted collapse state (after widgets are arranged).
  var focusWrap = document.getElementById('dw-focus-wrap');
  if (_dwCollapsed.focus && focusWrap) focusWrap.classList.add('collapsed');
  if (_dwCollapsed.secondary && secWrap) secWrap.classList.add('collapsed');
}

// DASHBOARD_TEMPLATE = HERO_TEMPLATE + WIDGET_GRID_TEMPLATE (concatenated at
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
})();var CANVAS_HEAD_TEMPLATE = '<div class="canvas-head"><h2 class="canvas-title" data-i18n="dashboard.canvas.title"></h2><div class="canvas-tools" id="dashboard-canvas-tools"><button type="button" class="pill on" data-filter="all" data-i18n="dashboard.canvas.filter.all"></button><button type="button" class="pill" data-filter="cond" data-i18n="dashboard.canvas.filter.cond"></button><button type="button" class="pill" data-filter="gear" data-i18n="dashboard.canvas.filter.gear"></button><button type="button" class="pill" data-filter="activity" data-i18n="dashboard.canvas.filter.activity"></button></div></div>';

// --- P2.12: Hero-to-header split ---
// HERO_TEMPLATE is mounted into the shell's #shell-header slot (grid-area: "header").
// DASHBOARD_HEADER_TEMPLATE  → just HERO_TEMPLATE (rendered into #shell-header).
// DASHBOARD_CANVAS_TEMPLATE → CANVAS_HEAD + WIDGET_GRID (rendered into #shell-canvas).
// DASHBOARD_TEMPLATE         → concatenation of both (kept for the no-shell fallback).
var DASHBOARD_HEADER_TEMPLATE = HERO_TEMPLATE;
var DASHBOARD_CANVAS_TEMPLATE = '<div class="dashboard-canvas-zone">' + CANVAS_HEAD_TEMPLATE + WIDGET_GRID_TEMPLATE + '</div>';
var DASHBOARD_TEMPLATE = '<div class="dashboard-canvas-zone">' + CANVAS_HEAD_TEMPLATE + HERO_TEMPLATE + WIDGET_GRID_TEMPLATE + '</div>';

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
    /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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
  if (emojiEl) emojiEl.textContent = time.emoji;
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
  const planCta = heroRoot.querySelector('#dashboard-btn-plan-new');
  const planFirstCta = heroRoot.querySelector('#dashboard-btn-plan-first');
  if (atActive) {
    if (isEl(tripChip)) {
      tripChip.hidden = false;
      const chipText = tripChip.querySelector('[data-bind="active-trip-chip"]');
      const label = atDraft ? (atDraft.origin || atDraft.activity || 'Active trip') : 'Active trip';
      if (chipText && typeof chipText.textContent !== 'undefined') chipText.textContent = 'Active: ' + label;
    }
    // Replace the generic greeting with trip-aware hero.
    try {
      const hero = buildActiveTripHero(atDraft, locale);
      const h1El = heroRoot.querySelector('#dashboard-hero-heading');
      if (h1El && hero.greeting) {
        h1El.textContent = hero.greeting;
        h1El.className = '';
      }
      const subEl = heroRoot.querySelector('[data-bind="hero-sub"]');
      if (subEl && hero.sub) subEl.textContent = hero.sub;
    } catch (_) { /* best-effort */ }
    if (distChip) distChip.hidden = true;
  } else {
    if (isEl(tripChip)) tripChip.hidden = true;
    if (distChip) distChip.hidden = false;
  }

  // ── Scenario-specific chip visibility ─────────────────────────────
  // last-trip-chip: shown in has-history / non-active default scenarios.
  // newuser-chip: shown in new-user scenario.
  // First CTA: shown in new-user scenario.
  const lastTripChip = heroRoot.querySelector('.dashboard-last-trip-chip');
  const newuserChip = heroRoot.querySelector('.dashboard-newuser-chip');
  const subEl = heroRoot.querySelector('[data-bind="hero-sub"]');
  let tripsCount = 0;
  try {
    const stats = globalGetDashboardHeroStats();
    tripsCount = stats.tripsCount || 0;
  } catch (_) { /* best-effort */ }
  const isNewUser = (atScenario === 'new-user') || (tripsCount === 0 && atScenario === 'none' && !atActive);
  const hasHistory = (atScenario === 'has-history') || (tripsCount > 0 && atScenario === 'none' && !atActive);

  if (isNewUser) {
    if (newuserChip) newuserChip.hidden = false;
    if (lastTripChip) lastTripChip.hidden = true;
    // New-user greeting: different sub-quote
    if (subEl) {
      try {
        const dict = window.i18nDict;
        if (dict && dict['dashboard.hero.subquote.newuser']) {
          subEl.textContent = dict['dashboard.hero.subquote.newuser'][locale] || dict['dashboard.hero.subquote.newuser'].en || '';
        }
      } catch (_) { /* best-effort */ }
    }
  } else if (hasHistory) {
    if (lastTripChip) lastTripChip.hidden = false;
    if (newuserChip) newuserChip.hidden = true;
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
  }

  // ── Consolidated CTA visibility ───────────────────────────────────
  // Logic:
  //   • Active trip present → show BOTH "Resume Trip" (#dashboard-btn-resume-trip)
  //     and "Plan New Trip" (#dashboard-btn-plan-new). The plan-new button is
  //     restyled as a destructive/orange warning (see .dashboard-plan-cta.warn)
  //     because starting a new trip discards the in-progress one.
  //   • New user (no stored trips, no active trip) → "Plan Your First Trip".
  //   • Everyone else (has history or default) → "Plan New Trip" (normal).
  // `hidden` is set explicitly on every branch so only the intended CTA(s)
  // show ([hidden] is re-asserted via CSS so display:inline-flex can't leak).
  const resumeCta = heroRoot.querySelector('#dashboard-btn-resume-trip');
  const planWarnIco = planCta ? planCta.querySelector('.plan-warn-ico') : null;
  function _setWarn(on) {
    if (planCta) planCta.classList.toggle('warn', !!on);
    if (planWarnIco) planWarnIco.hidden = !on;
  }
  if (atActive) {
    if (isEl(planFirstCta)) planFirstCta.hidden = true;
    if (isEl(planCta)) { planCta.hidden = false; planCta.setAttribute('aria-label', 'Plan a new trip — your active trip will be discarded'); }
    if (isEl(resumeCta)) resumeCta.hidden = false;
    _setWarn(true);
  } else if (isNewUser) {
    if (isEl(planFirstCta)) planFirstCta.hidden = false;
    if (isEl(planCta)) planCta.hidden = true;
    if (isEl(resumeCta)) resumeCta.hidden = true;
    _setWarn(false);
  } else {
    if (isEl(planFirstCta)) planFirstCta.hidden = true;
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

  // Resume Trip → jump straight back into the active trip (deployed mode).
  const resumeCta2 = heroRoot.querySelector('#dashboard-btn-resume-trip');
  if (resumeCta2 && typeof resumeCta2.addEventListener === 'function') {
    resumeCta.addEventListener('click', function () {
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

  // ── Widget orchestration ────────────────────────────────────────
  // Each widget's mount() reads its own slot's data, applies its own
  // i18n walker, and wires its own click handlers. Defensive (typeof
  // === 'function') so a missing widget .mjs (build-pipeline hiccup,
  // future refactor) doesn't crash the whole dashboard. Widgets also
  // accept props (dateHour, stats, locale, draftsCount) so tests can
  // inject deterministic data without faking localStorage / services.
  //
  // The orchestrator hands each widget the same locale the hero used,
  // so locale toggling (en ↔ es) propagates uniformly.
  if (typeof window.mountConditionsWidget === 'function') {
    try {
      window.mountConditionsWidget(
        canvasEl.querySelector('#slot-conditions'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] ConditionsWidget mount failed:', e && e.message);
      }
    }
  }
  if (typeof window.mountSkylineWidget === 'function') {
    try {
      window.mountSkylineWidget(
        canvasEl.querySelector('#slot-skyline'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] SkylineWidget mount failed:', e && e.message);
      }
    }
  }
  if (typeof window.mountLastAdventureWidget === 'function') {
    try {
      window.mountLastAdventureWidget(
        canvasEl.querySelector('#slot-last-adventure'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] LastAdventureWidget mount failed:', e && e.message);
      }
    }
  }

  // ── P2.2 closeout — 3 more widgets (Inspiration, Stats, Activity) ───
  if (typeof window.mountInspirationWidget === 'function') {
    try {
      window.mountInspirationWidget(
        canvasEl.querySelector('#slot-inspiration'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] InspirationWidget mount failed:', e && e.message);
      }
    }
  }
  if (typeof window.mountLifetimeStatsWidget === 'function') {
    try {
      window.mountLifetimeStatsWidget(
        canvasEl.querySelector('#slot-stats'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] LifetimeStatsWidget mount failed:', e && e.message);
      }
    }
  }
  // ── Tips widget (the "Today's Tips" onboarding widget) ────────────
  if (typeof window.mountTipsWidget === 'function') {
    try {
      window.mountTipsWidget(
        canvasEl.querySelector('#slot-tips'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] TipsWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Sponsor widget (the "Enjoying Trip Dialed?" card, lives in the grid
  //    now that the right inspector drawer is retired) ────────────────
  if (typeof window.mountTripHistoryWidget === 'function') {
    try {
      window.mountTripHistoryWidget(
        canvasEl.querySelector('#slot-history'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] TripHistoryWidget mount failed:', e && e.message);
      }
    }
  }
  if (typeof window.mountSponsorWidget === 'function') {
    try {
      window.mountSponsorWidget(
        canvasEl.querySelector('#slot-sponsor'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] SponsorWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Favourites rotor widget (rotating hero-card showcase of saved places) ──
  if (typeof window.mountFavouritesRotorWidget === 'function') {
    try {
      window.mountFavouritesRotorWidget(
        canvasEl.querySelector('#slot-favourites-rotor')
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] FavouritesRotorWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Trip-prep + trip-quick always mounted (no conditional).
  // When no active trip, they render in "Everything else" section.
  if (typeof window.globalMountTripPrepWidget === 'function') {
    try {
      window.globalMountTripPrepWidget(
        canvasEl.querySelector('#slot-trip-prep'),
        { draft: atDraft, canvas: canvasRoot }
      );
    } catch (_) { /* best-effort */ }
  }
  if (typeof window.globalMountTripQuickWidget === 'function') {
    try {
      window.globalMountTripQuickWidget(
        canvasEl.querySelector('#slot-trip-quick'),
        { draft: atDraft, canvas: canvasRoot }
      );
    } catch (_) { /* best-effort */ }
  }

  // ── Discovery rotor widget (🧭 amber/gold distance-sorted showcase) ──
  if (typeof window.mountDiscoveryRotorWidget === 'function') {
    try {
      window.mountDiscoveryRotorWidget(
        canvasEl.querySelector('#slot-discovery-rotor')
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] DiscoveryRotorWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Lunar Phase widget (🌙 moon phase + illumination) ─────────────
  if (typeof window.mountLunarPhaseWidget === 'function') {
    try {
      window.mountLunarPhaseWidget(
        canvasEl.querySelector('#slot-lunar-phase'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] LunarPhaseWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Gear Checklist widget (✅ essential gear checklist) ───────────
  if (typeof window.mountGearChecklistWidget === 'function') {
    try {
      window.mountGearChecklistWidget(
        canvasEl.querySelector('#slot-gear-checklist'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] GearChecklistWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Gear Closet widget (🎒 gear status + CTA) ────────────────────
  if (typeof window.mountGearClosetWidget === 'function') {
    try {
      window.mountGearClosetWidget(
        canvasEl.querySelector('#slot-gear-closet'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] GearClosetWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Mission Tips widget (💡 rotating UL tips) ────────────────────
  if (typeof window.mountMissionTipsWidget === 'function') {
    try {
      window.mountMissionTipsWidget(
        canvasEl.querySelector('#slot-mission-tips'),
        { locale: locale }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] MissionTipsWidget mount failed:', e && e.message);
      }
    }
  }

  // ── Arrange widgets into Focus / Everything else sections ────────
  // Mirrors ActiveTripView's globalArrangeOverviewSections(). Must run
  // AFTER all widget mounts so slots have populated innerHTML.
  try { globalArrangeDashboardWidgets(); } catch (_) { /* best-effort */ }

  // --- P2.5 polish --- canvas head filter pills + Customize.

  // D.3 PR-N — Filter pills: click toggles `.on` + filters BOTH widget grids.
  // Each widget slot has a `data-widget-cat` attribute listing its categories
  // (space-separated). The filter pill's `data-filter` value matches against
  // these categories. "all" shows everything in both sections.
  try {
    const tools = canvasEl.querySelector('#dashboard-canvas-tools');
    if (tools) {
      tools.addEventListener('click', function (ev) {
        const t = ev.target;
        if (!t || !t.getAttribute) return;
        const filter = t.getAttribute('data-filter');
        if (!filter) return;
        const allPills = tools.querySelectorAll('.pill[data-filter]');
        for (let i = 0; i < allPills.length; i++) {
          const p = allPills[i];
          if (p === t) p.classList.add('on');
          else p.classList.remove('on');
        }
        // Filter slots in BOTH grids (focus + secondary).
        var grids = canvasEl.querySelectorAll('.dashboard-widget-grid');
        for (var g = 0; g < grids.length; g++) {
          const slots = grids[g].querySelectorAll('[data-widget-cat]');
          for (let j = 0; j < slots.length; j++) {
            const slot = slots[j];
            if (filter === 'all') {
              slot.style.display = '';
            } else {
              const cats = slot.getAttribute('data-widget-cat') || '';
              slot.style.display = cats.indexOf(filter) !== -1 ? '' : 'none';
            }
          }
        }
      });
    }
  } catch (_) { /* swallow — non-blocking */ }

  // D.4 PR-N — Customize button: opens the Preferences panel in the
  // inspector slot (or falls back to the legacy preferences modal).
  const customizeBtn = heroRoot.querySelector('#dashboard-btn-customize');
  if (customizeBtn && typeof customizeBtn.addEventListener === 'function') {
    customizeBtn.addEventListener('click', function () {
      try {
        if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('preferences', { section: 'dashboard' });
        } else if (typeof window.globalOpenPreferencesModal === 'function') {
          window.globalOpenPreferencesModal('general');
        } else if (typeof window.globalOpenPreferencesInline === 'function') {
          window.globalOpenPreferencesInline('general');
        }
      } catch (_) { /* best-effort */ }
    });
  }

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
  // Defensive: call each widget's unmount before clearing the canvas
  // (their slots disappear with the innerHTML wipe, but explicit
  // unmount gives widgets a chance to clean up timers / listeners).
  if (typeof window.unmountConditionsWidget === 'function') {
    try { window.unmountConditionsWidget(canvasEl.querySelector('#slot-conditions')); } catch (_) {}
  }
  if (typeof window.unmountSkylineWidget === 'function') {
    try { window.unmountSkylineWidget(canvasEl.querySelector('#slot-skyline')); } catch (_) {}
  }
  if (typeof window.unmountLastAdventureWidget === 'function') {
    try { window.unmountLastAdventureWidget(canvasEl.querySelector('#slot-last-adventure')); } catch (_) {}
  }

  if (typeof window.unmountInspirationWidget === 'function') {
    try { window.unmountInspirationWidget(canvasEl.querySelector('#slot-inspiration')); } catch (_) {}
  }
  if (typeof window.unmountLifetimeStatsWidget === 'function') {
    try { window.unmountLifetimeStatsWidget(canvasEl.querySelector('#slot-stats')); } catch (_) {}
  }
  if (typeof window.unmountTipsWidget === 'function') {
    try { window.unmountTipsWidget(canvasEl.querySelector('#slot-tips')); } catch (_) {}
  }
  if (typeof window.unmountTripHistoryWidget === 'function') {
    try { window.unmountTripHistoryWidget(canvasEl.querySelector('#slot-history')); } catch (_) {}
  }
  if (typeof window.unmountSponsorWidget === 'function') {
    try { window.unmountSponsorWidget(canvasEl.querySelector('#slot-sponsor')); } catch (_) {}
  }
  if (typeof window.unmountLunarPhaseWidget === 'function') {
    try { window.unmountLunarPhaseWidget(canvasEl.querySelector('#slot-lunar-phase')); } catch (_) {}
  }
  if (typeof window.unmountGearChecklistWidget === 'function') {
    try { window.unmountGearChecklistWidget(canvasEl.querySelector('#slot-gear-checklist')); } catch (_) {}
  }
  if (typeof window.unmountGearClosetWidget === 'function') {
    try { window.unmountGearClosetWidget(canvasEl.querySelector('#slot-gear-closet')); } catch (_) {}
  }
  if (typeof window.unmountMissionTipsWidget === 'function') {
    try { window.unmountMissionTipsWidget(canvasEl.querySelector('#slot-mission-tips')); } catch (_) {}
  }
  if (typeof window.unmountLunarPhaseWidget === 'function') {
    try { window.unmountLunarPhaseWidget(canvasEl.querySelector('#slot-lunar-phase')); } catch (_) {}
  }
  if (typeof window.unmountGearChecklistWidget === 'function') {
    try { window.unmountGearChecklistWidget(canvasEl.querySelector('#slot-gear-checklist')); } catch (_) {}
  }
  if (typeof window.unmountGearClosetWidget === 'function') {
    try { window.unmountGearClosetWidget(canvasEl.querySelector('#slot-gear-closet')); } catch (_) {}
  }
  if (typeof window.unmountMissionTipsWidget === 'function') {
    try { window.unmountMissionTipsWidget(canvasEl.querySelector('#slot-mission-tips')); } catch (_) {}
  }
  if (typeof window.unmountFavouritesRotorWidget === 'function') {
    try { window.unmountFavouritesRotorWidget(canvasEl.querySelector('#slot-favourites-rotor')); } catch (_) {}
  }
  if (typeof window.unmountDiscoveryRotorWidget === 'function') {
    try { window.unmountDiscoveryRotorWidget(canvasEl.querySelector('#slot-discovery-rotor')); } catch (_) {}
  }
  if (typeof window.unmountTripPrepWidget === 'function') {
    try { window.unmountTripPrepWidget(canvasEl.querySelector('#slot-trip-prep')); } catch (_) {}
  }
  if (typeof window.unmountTripQuickWidget === 'function') {
    try { window.unmountTripQuickWidget(canvasEl.querySelector('#slot-trip-quick')); } catch (_) {}
  }

  canvasEl.innerHTML = '';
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
function globalRefreshDashboardView(data) {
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
  globalMountDashboardView(canvasEl, props);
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
  window.globalGetDashboardHeroStats = globalGetDashboardHeroStats;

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
          // Refresh stats from MongoDB before re-mounting so the hero
          // chips + lifetime stats reflect the latest trip data.
          var repo = window.UserStatsRepository;
          if (repo && typeof repo.refresh === 'function') {
            try { repo.refresh(); } catch (_) { /* best-effort */ }
          }
          // Also refresh achievements from the latest trip logs.
          var achRepo = window.AchievementRepository;
          if (achRepo && typeof achRepo.refresh === 'function') {
            try { achRepo.refresh(); } catch (_) { /* best-effort */ }
          }
          globalMountDashboardView(canvasEl);
        } catch (_) { /* best-effort */ }
      }, 0);
    });
  }
}
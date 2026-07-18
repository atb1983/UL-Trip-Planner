/**
 * DashboardView.mjs — P2.1 PR-N — WelcomeHero + 3-widget orchestrator.
 * =========================================================================
 *
 * Owns the shell's canvas slot via globalShellRegistry. Mounts:
 *   1. The WelcomeHero block from proposal/dashboard_mockup.html
 *      (time-of-day greeting + sub-quote + 5 meta chips + 3 actions).
 *   2. A 3-col responsive widget grid containing (6 widgets total):
 *      - QuickActionWidget   (CTA card — opens Trip Designer)
 *      - ConditionsWidget    (live weather preview + empty state)
 *      - LastAdventureWidget (most recent trip card + empty state)
 *      - InspirationWidget   (curated featured gradient card · span 2)
 *      - LifetimeStatsWidget (4 stat rows: distance/elevation/longest/weight)
 *      - RecentActivityWidget (activity feed with empty-state CTA)
 *
 * Widget SRP: each widget is its own file (SRP + OCP per roadmap line
 * 223-228). Adding a 7th widget = drop a new .mjs file + 1-line call
 * in the orchestrator below + 1 include in index-shell.html.
 *
 * Mount contract:
 *   globalMountDashboardView(canvasEl, props = {}) → fills canvasEl.innerHTML
 *     - props.dateHour (number 0-23): overrides new Date().getHours() for tests
 *     - props.stats (object): overrides localStorage reads ({ tripsCount, totalKm, level })
 *     - props.locale ('en'|'es'): default: detectLocale()
 *     - props.quickActionDrafts (number): override TripLogsRepository.getDrafts()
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
 *         src/views/widgets/{QuickActionWidget,ConditionsWidget,LastAdventureWidget,
 *                            InspirationWidget,LifetimeStatsWidget,RecentActivityWidget}.tests.js
 */

// ─── Templates ──────────────────────────────────────────────────────────────
// Hero block lives at the top of the canvas (grid-area: header via .dashboard-hero
// class). Widget grid lives below (3-col responsive).

// --- P2.7 PR-N: delegate achievements to AchievementRepository ---------
// Before P2.7, the 12 badges were hardcoded with 7 earned / 5 locked.
// Now AchievementRepository.computeFromLogs(logs) evaluates each badge
// against the user's actual trip history. The emoji + titleKey metadata
// still lives here for the grid renderer (keeps display separate from
// business logic).
function globalGetDashboardAchievements() {
  // Default emoji + titleKey map — used when AchievementRepository is
  // not available (pre-load, test sandbox, build failure).
  var DEFAULTS = [
    { id: 'first_trip',      emoji: '\uD83E\uDD7E', titleKey: 'dashboard.inspector.achievements.badges.first_trip'      },
    { id: 'ten_trips',       emoji: '\uD83D\uDD1F', titleKey: 'dashboard.inspector.achievements.badges.ten_trips'       },
    { id: 'hundred_km',      emoji: '\uD83D\uDCAF', titleKey: 'dashboard.inspector.achievements.badges.hundred_km'       },
    { id: 'ul_pioneer',      emoji: '\u26A1',       titleKey: 'dashboard.inspector.achievements.badges.ul_pioneer'       },
    { id: 'pathfinder',      emoji: '\uD83E\uDDED', titleKey: 'dashboard.inspector.achievements.badges.pathfinder'      },
    { id: 'multi_day',       emoji: '\uD83C\uDF19', titleKey: 'dashboard.inspector.achievements.badges.multi_day'       },
    { id: 'storm_watcher',   emoji: '\u26C8\uFE0F', titleKey: 'dashboard.inspector.achievements.badges.storm_watcher'   },
    { id: 'pioneer',         emoji: '\uD83D\uDD12', titleKey: 'dashboard.inspector.achievements.badges.pioneer'         },
    { id: 'five_hundred_km', emoji: '\uD83D\uDD12', titleKey: 'dashboard.inspector.achievements.badges.five_hundred_km' },
    { id: 'summit_master',   emoji: '\uD83D\uDD12', titleKey: 'dashboard.inspector.achievements.badges.summit_master'   },
    { id: 'year_round',      emoji: '\uD83D\uDD12', titleKey: 'dashboard.inspector.achievements.badges.year_round'      },
    { id: 'legend',          emoji: '\uD83D\uDD12', titleKey: 'dashboard.inspector.achievements.badges.legend'          },
  ];

  if (typeof window === 'undefined') {
    return DEFAULTS.map(function (d) { return { id: d.id, emoji: d.emoji, titleKey: d.titleKey, earned: false }; });
  }

  try {
    var repo = window.AchievementRepository;
    if (repo && typeof repo.getAll === 'function') {
      var badges = repo.getAll();
      if (Array.isArray(badges) && badges.length > 0) return badges;
    }
  } catch (_) { /* fall through to defaults */ }

  return DEFAULTS.map(function (d) { return { id: d.id, emoji: d.emoji, titleKey: d.titleKey, earned: false }; });
}

var TIPS = [
  { id: 'preset',  ico: '\uD83E\uDD7E', bodyKey: 'dashboard.inspector.tips.preset.body'  },
  { id: 'home',    ico: '\uD83D\uDCCD', bodyKey: 'dashboard.inspector.tips.home.body'    },
  { id: 'weather', ico: '\uD83D\uDD11', bodyKey: 'dashboard.inspector.tips.weather.body' },
];
function globalGetDashboardTips() { return TIPS.slice(); }

// Best-effort probe for an OpenWeather API key. Mirrors the same defensive
// pattern used by ConditionsWidget / globalGetDashboardHeroStats so a
// missing surface (test sandbox, private browsing, localStorage quota
// errors) doesn't throw.
function globalHasOpenWeatherKey() {
  if (typeof window === 'undefined') return false;
  try {
    const keys = window.localStorage && window.localStorage.getItem('td_api_keys');
    if (keys) {
      try {
        const parsed = JSON.parse(keys);
        if (parsed && typeof parsed === 'object' && parsed.openweather && String(parsed.openweather).trim()) return true;
      } catch (_) { /* parse errors fall through to legacy */ }
    }
    const legacy = window.localStorage && window.localStorage.getItem('openweather_key');
    if (legacy && String(legacy).trim()) return true;
  } catch (_) { /* swallow */ }
  return false;
}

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

var HERO_TEMPLATE = `
<section class="dashboard-hero" aria-labelledby="dashboard-hero-heading">
  <div class="dashboard-hero-card">
    <div class="dashboard-hero-greeting">
      <div class="dashboard-hero-emoji" data-bind="hero-emoji">☀️</div>
      <h1 id="dashboard-hero-heading" data-bind="hero-greeting" data-i18n-key="dashboard.hero.greeting.placeholder">GOOD DAY, SCOUT</h1>
      <p class="dashboard-hero-sub" data-i18n="dashboard.hero.subquote.standard"></p>
      <div class="dashboard-hero-meta" role="group" aria-label="Trip status chips">
        <span class="dashboard-chip ok" aria-label="Tracker online">
          <span class="dot" aria-hidden="true"></span>
          <span data-i18n="dashboard.hero.chip.tracker"></span>
        </span>
        <span class="dashboard-chip">
          <span class="emoji" aria-hidden="true">🏔️</span>
          <span class="num" data-bind="total-km">0</span>
          <span data-i18n="dashboard.hero.chip.totalDist"></span>
        </span>
        <button type="button" class="dashboard-chip dashboard-chip-toggle" id="dashboard-hero-details-toggle" aria-expanded="false" aria-controls="dashboard-hero-details-row">
          <span data-i18n="dashboard.hero.toggle.details">Details</span>
          <span class="caret" aria-hidden="true">▾</span>
        </button>
      </div>
      <div class="hero-details-row" id="dashboard-hero-details-row" hidden aria-hidden="true">
        <span class="dashboard-chip">
          <span class="emoji" aria-hidden="true">📊</span>
          <span class="num" data-bind="trips-count">0</span>
          <span data-i18n="dashboard.hero.chip.trips"></span>
        </span>
        <span class="dashboard-chip">
          <span class="emoji" aria-hidden="true">🏆</span>
          <span class="num" data-bind="level">Scout</span>
        </span>
        <span class="dashboard-chip" data-i18n-chip="home">
          <span class="emoji" aria-hidden="true">📍</span>
          <span data-i18n="dashboard.hero.chip.home"></span>
        </span>
        <span class="dashboard-chip" id="dashboard-hero-location-chip">
          <span class="emoji" aria-hidden="true">📍</span>
          <span data-bind="hero-location">--</span>
        </span>
          <span class="dashboard-chip" id="dashboard-hero-sunrise-chip">
            <span class="emoji" aria-hidden="true">☀️</span>
            <span data-i18n="dashboard.hero.chip.sunrise"></span> <span data-bind="hero-sunrise">--:--</span>
          </span>
        <span class="dashboard-chip" id="dashboard-hero-sync-chip">
          <span data-bind="hero-sync">synced</span>
        </span>
      </div>
    </div>
    <div class="dashboard-hero-actions">
      <button type="button" class="dashboard-qa-btn dashboard-qa-primary" id="dashboard-btn-plan-new"
              aria-label="Plan new trip — opens Trip Designer">
        <span data-i18n="dashboard.hero.action.plan"></span>
      </button>
      <div class="dashboard-hero-more">
        <button type="button" class="dashboard-qa-btn dashboard-hero-more-btn" id="dashboard-hero-more-btn" aria-label="More actions" aria-haspopup="menu" aria-expanded="false">⋯</button>
        <div class="dashboard-dropdown-menu" id="dashboard-hero-more-menu" role="menu" hidden>
          <button type="button" class="dashboard-dropdown-item" role="menuitem" id="dashboard-btn-resume"><span data-i18n="dashboard.hero.action.resume"></span></button>
          <button type="button" class="dashboard-dropdown-item" role="menuitem" id="dashboard-btn-import"><span data-i18n="dashboard.hero.action.import"></span></button>
        </div>
      </div>
    </div>
  </div>
</section>
`;

// Empty slot divs — each widget's mount() fills its slot's innerHTML.
// IDs are stable so future test mocks (and P3.x hot-reload) can target them.
//
// Row wrappers (added in P2.2 closeout). Row 1 carries the 3 P2.1 widgets
// in equal columns (1fr 1fr 1fr). Row 2 carries the 3 P2.2 widgets with
// Inspiration as the featured card (2fr 1fr 1fr — Inspiration gets 50%
// width, Stats + Activity get 25% each). The .feature-row modifier class
// tells the row to use the fractional-width spec instead of the equal
// spec, so we don't need a per-slot grid-column: span 2 — which would
// strand the Activity slot on a 2nd sub-row inside the row's auto-flow.
var WIDGET_GRID_TEMPLATE = `
<div class="dashboard-widget-grid" id="dashboard-widget-grid">
  <div class="dashboard-widget-row">
    <div id="slot-quick-action" data-widget-cat="gear activity"></div>
    <div id="slot-conditions" data-widget-cat="cond"></div>
    <div id="slot-last-adventure" data-widget-cat="activity"></div>
  </div>
  <div class="dashboard-widget-row feature-row">
    <div id="slot-inspiration" data-widget-cat="activity"></div>
    <div id="slot-stats" data-widget-cat="gear activity"></div>
    <div id="slot-history" data-widget-cat="cond activity"></div>
  </div>
</div>
`;

// DASHBOARD_TEMPLATE = HERO_TEMPLATE + WIDGET_GRID_TEMPLATE (concatenated at
// mount time). Kept as separate consts so the hero test surface remains
// stable + widget slot IDs are visibly anchored in their own block.

// D.9 PR-N — Hero Details toggle handler. Self-invoking; uses
// MutationObserver to detect when the toggle button is added to the DOM
// (handles SPA view swaps correctly). The `dataset.d9Wired` flag prevents
// double-wiring on repeated observer triggers. Always persists to
// localStorage regardless of viewport (mobile still forces-collapsed on
// initial load via checkMobile()).
(function tdWireHeroDetailsToggle() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  var STORAGE_KEY = 'dashboard_hero_details_expanded';
  function checkMobile() {
    return (typeof window !== 'undefined' && typeof window.matchMedia === 'function')
      ? window.matchMedia('(max-width: 600px)').matches
      : false;
  }
  function applyInitialState(btn, row) {
    var mobile = checkMobile();
    var stored = false;
    if (!mobile) {
      try { stored = window.localStorage && window.localStorage.getItem(STORAGE_KEY) === 'true'; } catch (_) {}
    }
    btn.setAttribute('aria-expanded', stored ? 'true' : 'false');
    row.hidden = !stored;
    row.setAttribute('aria-hidden', stored ? 'false' : 'true');
  }
  function wireToggle(btn) {
    if (!btn || btn.dataset.d9Wired === 'true') return;
    var row = document.getElementById('dashboard-hero-details-row');
    if (!row) return;
    applyInitialState(btn, row);
    btn.addEventListener('click', function () {
      var expanded = btn.getAttribute('aria-expanded') === 'true';
      var next = !expanded;
      btn.setAttribute('aria-expanded', next ? 'true' : 'false');
      row.hidden = !next;
      row.setAttribute('aria-hidden', next ? 'false' : 'true');
      // Always persist — the toggle remembers its state regardless of viewport.
      try { window.localStorage.setItem(STORAGE_KEY, next ? 'true' : 'false'); } catch (_) {}
    });
    btn.dataset.d9Wired = 'true';
  }
  // Initial pass (in case the dashboard is already mounted when the IIFE runs).
  var initialBtn = document.getElementById('dashboard-hero-details-toggle');
  if (initialBtn) wireToggle(initialBtn);
  // MutationObserver: detect when the button is added to DOM (SPA view swap).
  if (typeof MutationObserver !== 'undefined') {
    var observer = new MutationObserver(function () {
      var btn = document.getElementById('dashboard-hero-details-toggle');
      if (btn && btn.dataset.d9Wired !== 'true') wireToggle(btn);
    });
    observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
  } else {
    // Fallback: poll (older browsers without MutationObserver).
    var attempts = 0;
    var interval = setInterval(function () {
      attempts++;
      var btn = document.getElementById('dashboard-hero-details-toggle');
      if (btn) wireToggle(btn);
      if (attempts > 50) clearInterval(interval);
    }, 100);
  }
})();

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
})();// --- P2.5 polish: canvas head (filter pills + Customize) + 4-card inspector pane ---
// CANVAS_HEAD_TEMPLATE is composed ABOVE the hero so the orchestrator
// can show the dashboard title + filter pills above the welcome hero.
// DASH_INSPECTOR_TEMPLATE is the 4-card right column (Lifetime Stats,
// Achievements, Today's Tips, Sponsor).
var CANVAS_HEAD_TEMPLATE = '<div class="canvas-head"><h2 class="canvas-title" data-i18n="dashboard.canvas.title"></h2><div class="canvas-tools" id="dashboard-canvas-tools"><button type="button" class="pill on" data-filter="all" data-i18n="dashboard.canvas.filter.all"></button><button type="button" class="pill" data-filter="cond" data-i18n="dashboard.canvas.filter.cond"></button><button type="button" class="pill" data-filter="gear" data-i18n="dashboard.canvas.filter.gear"></button><button type="button" class="pill" data-filter="activity" data-i18n="dashboard.canvas.filter.activity"></button><button type="button" class="pill pill-customize" id="dashboard-btn-customize" data-i18n="dashboard.canvas.customize"></button></div></div>';
var LIFETIME_STATS_CARD_TEMPLATE = '<div class="insp-card"><div class="insp-head"><div class="h"><span class="emoji">\ud83c\udfc6</span><span class="title" data-i18n="dashboard.inspector.lifetimeStats.title"></span></div><span class="ic" data-i18n="dashboard.inspector.lifetimeStats.tier"></span></div><div class="stat-row"><span class="lbl" data-i18n="dashboard.inspector.lifetimeStats.trips"></span><span class="val"><strong data-bind="insp-stats-trips">0</strong></span></div><div class="stat-row"><span class="lbl" data-i18n="dashboard.inspector.lifetimeStats.distance"></span><span class="val"><strong data-bind="insp-stats-distance">0</strong><span class="u">km</span></span></div><div class="stat-row"><span class="lbl" data-i18n="dashboard.inspector.lifetimeStats.elevation"></span><span class="val"><strong data-bind="insp-stats-elevation">0</strong><span class="u">m</span></span></div><div class="stat-row"><span class="lbl" data-i18n="dashboard.inspector.lifetimeStats.longest"></span><span class="val"><strong data-bind="insp-stats-longest">0</strong><span class="u">d</span></span></div><div class="stat-row"><span class="lbl" data-i18n="dashboard.inspector.lifetimeStats.ulBase"></span><span class="val"><strong data-bind="insp-stats-ul-base">0</strong><span class="u">kg</span></span></div><div class="stat-row"><span class="lbl" data-i18n="dashboard.inspector.lifetimeStats.activeSince"></span><span class="val"><strong data-bind="insp-stats-active-since">--</strong></span></div></div>';
var ACHIEVEMENTS_CARD_TEMPLATE = '<div class="insp-card"><div class="insp-head"><div class="h"><span class="emoji">\ud83c\udfc5</span><span class="title" data-i18n="dashboard.inspector.achievements.title"></span></div><span class="ic"><span data-bind="ach-count-earned">7</span> <span data-i18n="dashboard.inspector.achievements.counter"></span></span></div><div class="ach-grid" role="list" id="dash-ach-grid"></div></div>';
var TIPS_CARD_TEMPLATE = '<div class="insp-card"><div class="insp-head"><div class="h"><span class="emoji">\ud83d\udca1</span><span class="title" data-i18n="dashboard.inspector.tips.title"></span></div><span class="ic" data-i18n="dashboard.inspector.tips.pill"></span></div><div class="tip" data-bind="tip-item" data-tip-id="preset"><span class="tip-ico">\ud83e\udd7e</span><div class="tip-body" data-bind="tip-body" data-i18n="dashboard.inspector.tips.preset.body"></div></div><div class="tip" data-bind="tip-item" data-tip-id="home"><span class="tip-ico">\ud83d\udccd</span><div class="tip-body" data-bind="tip-body" data-i18n="dashboard.inspector.tips.home.body"></div></div><div class="tip" data-bind="tip-item" data-tip-id="weather"><span class="tip-ico">\ud83d\udd11</span><div class="tip-body" data-bind="tip-body" data-i18n="dashboard.inspector.tips.weather.body"></div></div></div>';
var SPONSOR_CARD_TEMPLATE = '<div class="insp-card sponsor-card"><div class="sponsor-row"><div class="sponsor-emoji">☕</div><div class="sponsor-body"><div class="sponsor-title" data-i18n="dashboard.inspector.sponsor.title"></div><p class="sponsor-sub" data-i18n="dashboard.inspector.sponsor.body"></p></div><a class="sponsor-cta" id="dash-sponsor-link" target="_blank" rel="noopener" data-i18n-href="dashboard.inspector.sponsor.url"><span data-i18n="dashboard.inspector.sponsor.cta"></span></a></div></div>';
// Scoped name (DASH_*) avoids `var DASH_INSPECTOR_TEMPLATE` collision with the
// same-named `var DASH_INSPECTOR_TEMPLATE` declared in TripDesignerView.mjs.
// Vite's minifier rewrites both `var`s to `const` in public/index.html,
// which produces `SyntaxError: redeclaration of const DASH_INSPECTOR_TEMPLATE`
// at console-load time. Scoping the name prevents the collision.
var DASH_INSPECTOR_TEMPLATE = LIFETIME_STATS_CARD_TEMPLATE + ACHIEVEMENTS_CARD_TEMPLATE + TIPS_CARD_TEMPLATE + SPONSOR_CARD_TEMPLATE;

// --- P2.11: Inspector slot migration ---
// When the shell's #shell-inspector slot is available, the dashboard renders
// the canvas only (full width) and pushes the 4-card inspector into the
// shell slot via globalRightInspector.setContent() + .open(). This matches
// proposal/dashboard_mockup.html where the inspector is a shell-level grid
// column (grid-template-columns: 56px 1fr 420px).
//
// When the slot is missing (test sandbox, minimal env), the fallback template
// wraps the canvas + inspector in .dashboard-view-wrapper (the pre-P2.11
// 2-col layout) so the dashboard never shows a blank right pane.

// --- P2.12: Hero-to-header split ---
// HERO_TEMPLATE is now mounted into the shell's dedicated #shell-header
// slot (grid-area: "header", spans all 3 columns above rail/canvas/inspector)
// instead of staying inside the canvas column. Mirrors
// proposal/dashboard_mockup.html's `<section class="hero">` which sits
// above the rail/canvas/inspector row. Without this split the inspector
// column — a sibling of canvas in the same grid row — extends to the
// top of the canvas row, visually "taking space" of the hero even though
// they share zero pixels.
//
// DASHBOARD_HEADER_TEMPLATE  → just HERO_TEMPLATE (rendered into #shell-header).
// DASHBOARD_CANVAS_TEMPLATE → CANVAS_HEAD + WIDGET_GRID (rendered into #shell-canvas).
// DASHBOARD_TEMPLATE         → concatenation of both (kept for the no-shell fallback).
var DASHBOARD_HEADER_TEMPLATE = HERO_TEMPLATE;
var DASHBOARD_CANVAS_TEMPLATE = '<div class="dashboard-canvas-zone">' + CANVAS_HEAD_TEMPLATE + WIDGET_GRID_TEMPLATE + '</div>';
var DASHBOARD_TEMPLATE = '<div class="dashboard-canvas-zone">' + CANVAS_HEAD_TEMPLATE + HERO_TEMPLATE + WIDGET_GRID_TEMPLATE + '</div>';
var DASHBOARD_TEMPLATE_FALLBACK = '<div class="dashboard-view-wrapper">' + DASHBOARD_TEMPLATE + '<aside id="dashboard-inspector" class="dashboard-inspector">' + DASH_INSPECTOR_TEMPLATE + '</aside></div>';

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
function getHomeLocationName() {
  if (typeof window === 'undefined' || !window.localStorage) return '--';
  try {
    var name = window.localStorage.getItem('user_location_name');
    if (name) return name;
    var legacy = window.localStorage.getItem('td_home_location');
    if (legacy) {
      var loc = JSON.parse(legacy);
      return loc.city || loc.name || '--';
    }
  } catch (_) {}
  return '--';
}

function computeSunrise() {
  try {
    var lat = null, lon = null;
    try {
      var coordRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          lat = coord.lat; lon = coord.lon;
        }
      }
    } catch (_) {}
    if (lat === null) {
      try {
        var locRaw = window.localStorage && window.localStorage.getItem('td_home_location');
        if (locRaw) {
          var loc = JSON.parse(locRaw);
          if (loc && typeof loc.lat === 'number' && typeof loc.lon === 'number') {
            lat = loc.lat; lon = loc.lon;
          }
        }
      } catch (_) {}
    }
    if (lat === null || lon === null) return null;
    var now = new Date();
    var rad = Math.PI / 180;
    var start = new Date(now.getFullYear(), 0, 0);
    var dayOfYear = Math.floor((now - start) / 86400000);
    var decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
    var latRad = lat * rad;
    var declRad = decl * rad;
    var cosHA = -Math.tan(latRad) * Math.tan(declRad);
    if (cosHA < -1) return null;
    if (cosHA > 1) return null;
    var ha = Math.acos(cosHA) / rad;
    var haHours = ha / 15;
    var tzOffset = -now.getTimezoneOffset() / 60;
    var sunriseH = 12 - haHours + (tzOffset - lon / 15);
    if (sunriseH < 0) sunriseH += 24;
    if (sunriseH >= 24) sunriseH -= 24;
    var hrs = Math.floor(sunriseH);
    var mins = Math.floor((sunriseH - hrs) * 60);
    var ampm = hrs >= 12 ? 'PM' : 'AM';
    var h12 = hrs % 12 || 12;
    return h12 + ':' + (mins < 10 ? '0' : '') + mins + ' ' + ampm;
  } catch (_) { return null; }
}

/**
 * Walk [data-i18n] elements inside `rootHtml` and replace textContent with
 * the locale-resolved string. Also resolves [data-i18n-key] (used for the
 * hero heading because its className + text both need to change per
 * time-of-day — the key is computed at runtime).
 *
 * Pure substring replace — cheap, no DOM traversal needed. Sufficient
 * because DASHBOARD_TEMPLATE has no nested elements with textContent.
 *
 * @param {string} rootHtml - the HTML to mutate
 * @param {string} locale - 'en' | 'es'
 * @returns {string} - the replaced HTML
 */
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
      return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
    }
  );
  // [data-i18n="..."] self-closing variant (button spans wrapped around the i18n).
  out = out.replace(
    /<span([^>]*)data-i18n="([^"]+)"([^>]*)><\/span>/gi,
    function (_match, before, key, after) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || '';
      return '<span' + before + after + '>' + value + '</span>';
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

  const time = resolveTimeOfDay(props.dateHour);
  const stats = props.stats || globalGetDashboardHeroStats();
  const locale = props.locale || detectLocale();

  // --- P2.11: Inspector slot migration ---
  // Prefer the shell's #shell-inspector grid column. Fallback to inline
  // rendering inside .dashboard-view-wrapper when the slot is missing.
  const hasInspectorSlot = (typeof window !== 'undefined' && window.globalRightInspector && window.globalRightInspector.container);
  // --- P2.12: Hero-to-header slot probe ---
  // When the shell's #shell-header slot is present, the canvas template
  // is split (hero goes to header, canvas head + widgets stay in canvas).
  // Header-less envs (test sandbox, pre-shell legacy) keep the original
  // concatenated DASHBOARD_TEMPLATE so all selectors still resolve
  // inside the canvas element exactly as before.
  const hasShellHeaderSlot = !!document.getElementById('shell-header');
  const template = hasInspectorSlot
    ? (hasShellHeaderSlot ? DASHBOARD_CANVAS_TEMPLATE : DASHBOARD_TEMPLATE)
    : DASHBOARD_TEMPLATE_FALLBACK;

  // Apply i18n first so the final innerHTML is locale-correct.
  const localized = applyI18n(template, locale);

  // --- P2.12: Hero-to-header split — write the hero into #shell-header ---
  // The shell's #shell-header slot's grid-area ("header") spans all 3
  // columns above the rail/canvas/inspector row, so the rendered hero
  // sits ABOVE the inspector in pure CSS — the inspector no longer
  // extends upward into the hero's vertical extent. Cleared first to
  // avoid stacking a stale banner from a prior dashboard mount (e.g.
  // mode flip + re-mount without full page reload).
  const headerEl = document.getElementById('shell-header');
  if (headerEl) {
    try {
      headerEl.innerHTML = applyI18n(DASHBOARD_HEADER_TEMPLATE, locale);
    } catch (_) {
      try { headerEl.innerHTML = DASHBOARD_HEADER_TEMPLATE; } catch (_) { /* best-effort */ }
    }
    try {
      headerEl.querySelectorAll('.dashboard-active-trip-banner').forEach(function (n) {
        if (n && n.parentNode) n.parentNode.removeChild(n);
      });
    } catch (_) { /* non-blocking */ }
  }

  // Insert into the canvas.
  canvasEl.innerHTML = localized;

  // Post-render hero query root: scope hero-scope lookups to wherever
  // the hero actually lives. With shell header slot → headerEl;
  // fallback / no-shell envs → canvasEl (hero still inline there).
  const heroRoot = headerEl || canvasEl;

  // If the inspector slot is available, push the inspector content there
  // and open the slot. The shell's CSS handles the 420px width transition.
  let inspectorRoot = null;
  if (hasInspectorSlot) {
    try {
      window.globalRightInspector.setContent(DASH_INSPECTOR_TEMPLATE);
      window.globalRightInspector.open();
      inspectorRoot = window.globalRightInspector.container;
      // Apply the dashboard-inspector class so the card + scrollbar CSS
      // in DashboardView.html applies to the shell slot too.
      if (inspectorRoot && typeof inspectorRoot.classList.add === 'function') {
        inspectorRoot.classList.add('dashboard-inspector');
      }
    } catch (_) { /* fall through to fallback query below */ }
  }
  // Query root for inspector wiring:
  //   slot path    → #shell-inspector (full DOM, nested querySelector works)
  //   fallback path → canvasEl (inspector is inline inside canvas, mock
  //                   container supports nested selectors unlike the
  //                   makeMockNode proxy returned by querySelector)
  const inspectorQueryRoot = hasInspectorSlot ? inspectorRoot : canvasEl;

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
  const tripsEl = heroRoot.querySelector('[data-bind="trips-count"]');
  if (tripsEl) tripsEl.textContent = String(stats.tripsCount);
  const kmEl = heroRoot.querySelector('[data-bind="total-km"]');
  if (kmEl) kmEl.textContent = String(stats.totalKm);
  const levelEl = heroRoot.querySelector('[data-bind="level"]');
  if (levelEl) levelEl.textContent = stats.level;

  // Populate expanded hero detail chips.
  const locationEl = heroRoot.querySelector('#dashboard-hero-location-chip [data-bind="hero-location"]');
  if (locationEl) locationEl.textContent = getHomeLocationName();
  const sunriseEl = heroRoot.querySelector('#dashboard-hero-sunrise-chip [data-bind="hero-sunrise"]');
  if (sunriseEl) {
    var sunrise = computeSunrise();
    if (sunrise) sunriseEl.textContent = sunrise;
  }
  const syncEl = heroRoot.querySelector('#dashboard-hero-sync-chip [data-bind="hero-sync"]');
  if (syncEl) syncEl.textContent = 'synced';

  // Banners rendering logic based on active scenario or real state
  try {
    const mockScenario = (window.localStorage && window.localStorage.getItem('mock_scenario')) || 'none';
    
    // Clear any existing banners first
    if (headerEl) {
      headerEl.querySelectorAll('.dashboard-active-trip-banner, .setup-banner').forEach(function (n) {
        if (n && n.parentNode) n.parentNode.removeChild(n);
      });
    }

    const heroCard = heroRoot.querySelector('.dashboard-hero-card');
    if (heroCard && heroCard.parentNode) {
      let showActiveTrip = (mockScenario === 'active-trip') || (mockScenario === 'none' && globalGetDesignerDraft());
      let showNoLocation = (mockScenario === 'no-location') || (mockScenario === 'none' && getHomeLocationName() === '--');
      let showApiKey = (mockScenario === 'missing-key') || (mockScenario === 'none' && !globalHasOpenWeatherKey());
      let showNewUser = (mockScenario === 'new-user') || (mockScenario === 'none' && stats.tripsCount === 0);

      // If a mock scenario is set, show only that one.
      if (mockScenario !== 'none') {
        showActiveTrip = (mockScenario === 'active-trip');
        showNoLocation = (mockScenario === 'no-location');
        showApiKey = (mockScenario === 'missing-key');
        showNewUser = (mockScenario === 'new-user');
      }

      if (showActiveTrip) {
        const banner = document.createElement('div');
        banner.className = 'dashboard-active-trip-banner';
        banner.setAttribute('role', 'status');
        banner.setAttribute('aria-live', 'polite');
        const draft = globalGetDesignerDraft() || { origin: 'Sierra Loop', activity: 'hiking' };
        let titleText = 'Trip in progress';
        let subText = 'Your trip is active — check the briefing, pack your gear, or add journal entries.';
        let ctaText = 'Resume Trip';
        try {
          if (window.i18nDict) {
            const t1 = window.i18nDict['dashboard.activeTrip.title'];
            if (t1) titleText = (t1[locale] || t1.en || titleText);
            const t2 = window.i18nDict['dashboard.activeTrip.sub'];
            if (t2) subText = (t2[locale] || t2.en || subText);
            const t3 = window.i18nDict['dashboard.activeTrip.cta'];
            if (t3) ctaText = (t3[locale] || t3.en || ctaText);
          }
        } catch (_) { /* use English defaults */ }
        banner.innerHTML = '<span class="atb-emoji" aria-hidden="true">🗺️</span>' +
          '<div class="atb-body"><div class="atb-title">' + titleText + '</div>' +
          '<div class="atb-sub">' + subText + '</div></div>' +
          '<button type="button" class="atb-cta">' + ctaText + '</button>';
        const ctaBtn = banner.querySelector('.atb-cta');
        if (ctaBtn) {
          ctaBtn.addEventListener('click', function () {
            try {
              if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
                window.globalShellMode.set('deployed');
              }
            } catch (_) {}
          });
        }
        heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
      }
      
      if (showNoLocation) {
        const banner = document.createElement('div');
        banner.className = 'setup-banner setup-banner--loc';
        banner.id = 'no-location-banner';
        banner.setAttribute('role', 'status');
        banner.style.display = 'flex';
        banner.style.alignItems = 'center';
        banner.style.gap = '14px';
        banner.style.padding = '14px 20px';
        banner.style.borderRadius = '12px';
        banner.style.marginTop = '10px';
        banner.style.background = 'linear-gradient(135deg, rgba(251,191,36,0.10) 0%, rgba(245,158,11,0.05) 100%)';
        banner.style.border = '1px solid rgba(251,191,36,0.28)';
        
        banner.innerHTML = '<div class="setup-banner-icon" style="font-size:20px;">📍</div>' +
          '<div class="setup-banner-body" style="flex:1; min-width:0;"><div class="setup-banner-title" style="font-family:\'Outfit\'; font-weight:800; font-size:13px; color:#fff;">Set your home base to unlock local forecasts</div>' +
          '<div class="setup-banner-sub" style="font-size:11px; color:var(--text-mute, #888); margin-top:1px;">We use it for sunrise/sunset, nearby trailheads, and weather on this dashboard.</div></div>' +
          '<div class="setup-banner-actions" style="display:flex; gap:8px; align-items:center;">' +
          '<button type="button" class="setup-banner-btn" style="background: linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%); color:#000; border:none; padding:6px 12px; border-radius:6px; font-weight:700; cursor:pointer;">📍 Set location</button>' +
          '<button type="button" class="setup-banner-dismiss" style="background:transparent; border:none; color:var(--text-mute, #888); cursor:pointer; font-size:14px; margin-left:10px;">✕</button></div>';
        
        const ctaBtn = banner.querySelector('.setup-banner-btn');
        if (ctaBtn) {
          ctaBtn.addEventListener('click', function () {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('preferences', { section: 'sec-support' });
            }
          });
        }
        const dismissBtn = banner.querySelector('.setup-banner-dismiss');
        if (dismissBtn) {
          dismissBtn.addEventListener('click', function () { banner.style.display = 'none'; });
        }
        heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
      }
      
      if (showApiKey) {
        const banner = document.createElement('div');
        banner.className = 'setup-banner setup-banner--key';
        banner.id = 'apikey-banner';
        banner.setAttribute('role', 'status');
        banner.style.display = 'flex';
        banner.style.alignItems = 'center';
        banner.style.gap = '14px';
        banner.style.padding = '14px 20px';
        banner.style.borderRadius = '12px';
        banner.style.marginTop = '10px';
        banner.style.background = 'linear-gradient(135deg, rgba(239,68,68,0.10) 0%, rgba(251,146,60,0.05) 100%)';
        banner.style.border = '1px solid rgba(239,68,68,0.28)';
        
        banner.innerHTML = '<div class="setup-banner-icon" style="font-size:20px;">🔑</div>' +
          '<div class="setup-banner-body" style="flex:1; min-width:0;"><div class="setup-banner-title" style="font-family:\'Outfit\'; font-weight:800; font-size:13px; color:#fff;">Weather Forecast plugin needs an OpenWeather API key</div>' +
          '<div class="setup-banner-sub" style="font-size:11px; color:var(--text-mute, #888); margin-top:1px;">Add a key in Preferences → Integrations to unlock live temperatures and condition updates.</div></div>' +
          '<div class="setup-banner-actions" style="display:flex; gap:8px; align-items:center;">' +
          '<button type="button" class="setup-banner-btn" style="background: linear-gradient(135deg, #f87171 0%, #ef4444 100%); color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:700; cursor:pointer;">🔑 Add API key</button>' +
          '<button type="button" class="setup-banner-dismiss" style="background:transparent; border:none; color:var(--text-mute, #888); cursor:pointer; font-size:14px; margin-left:10px;">✕</button></div>';
        
        const ctaBtn = banner.querySelector('.setup-banner-btn');
        if (ctaBtn) {
          ctaBtn.addEventListener('click', function () {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('preferences', { section: 'sec-network' });
            }
          });
        }
        const dismissBtn = banner.querySelector('.setup-banner-dismiss');
        if (dismissBtn) {
          dismissBtn.addEventListener('click', function () { banner.style.display = 'none'; });
        }
        heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
      }
      
      if (showNewUser) {
        const banner = document.createElement('div');
        banner.className = 'setup-banner setup-banner--new';
        banner.id = 'new-user-banner';
        banner.setAttribute('role', 'status');
        banner.style.display = 'flex';
        banner.style.alignItems = 'center';
        banner.style.gap = '14px';
        banner.style.padding = '14px 20px';
        banner.style.borderRadius = '12px';
        banner.style.marginTop = '10px';
        banner.style.background = 'linear-gradient(135deg, rgba(6,182,212,0.1) 0%, rgba(16,185,129,0.05) 100%)';
        banner.style.border = '1px solid rgba(6,182,212,0.28)';
        
        banner.innerHTML = '<div class="setup-banner-icon" style="font-size:20px;">👋</div>' +
          '<div class="setup-banner-body" style="flex:1; min-width:0;"><div class="setup-banner-title" style="font-family:\'Outfit\'; font-weight:800; font-size:13px; color:#fff;">Welcome to Trip Dialed!</div>' +
          '<div class="setup-banner-sub" style="font-size:11px; color:var(--text-mute, #888); margin-top:1px;">Get started by customizing your gear closet, adding your adventure partners, or creating a trip.</div></div>' +
          '<div class="setup-banner-actions" style="display:flex; gap:8px; align-items:center;">' +
          '<button type="button" class="setup-banner-btn" style="background: linear-gradient(135deg, #06b6d4 0%, #0891b2 100%); color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:700; cursor:pointer;">🗺️ Plan a Trip</button>' +
          '<button type="button" class="setup-banner-dismiss" style="background:transparent; border:none; color:var(--text-mute, #888); cursor:pointer; font-size:14px; margin-left:10px;">✕</button></div>';
        
        const ctaBtn = banner.querySelector('.setup-banner-btn');
        if (ctaBtn) {
          ctaBtn.addEventListener('click', function () {
            if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
              window.globalShellMode.set('designing');
            }
          });
        }
        const dismissBtn = banner.querySelector('.setup-banner-dismiss');
        if (dismissBtn) {
          dismissBtn.addEventListener('click', function () { banner.style.display = 'none'; });
        }
        heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
      }
    }
  } catch (_) { /* swallow — non-blocking */ }

  // Wire hero action buttons.
  // Wire action buttons. Use planNew.addEventListener (NOT the global
  // typeof addEventListener === 'function' check) — the latter fails in
  // vm.runInContext test sandboxes that don't expose addEventListener as a
  // global, even though mock nodes do expose it per-instance. Checking the
  // element's own method is also more semantically correct.
  // P2.12: hero buttons live in #shell-header when slot is present, so
  // query through heroRoot (headerEl || canvasEl) — same probes as above.
  const planNew = heroRoot.querySelector('#dashboard-btn-plan-new');
  if (planNew && typeof planNew.addEventListener === 'function') {
    planNew.addEventListener('click', function () {
      // P2.10-fix v3 — SINGLE SOURCE OF TRUTH: flip the shell mode.
      // The onChange listener in TripDesignerView.mjs handles the
      // actual mount so the Trip Designer never renders twice.
      //
      // Stale-mode guard: if a prior session left localStorage
      // `td_shell_mode = 'designing'`, shellMode.set() returns false
      // (idempotent no-op) and the onChange listener never fires.
      // In that narrow case we mount directly — exactly once.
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
  // so locale toggling (en ↔ es) propagates uniformly. Drafts count
  // is read defensively from window.TripLogsRepository and passed to
  // QuickActionWidget as a prop override.
  let quickActionDrafts = props.quickActionDrafts;
  if (typeof quickActionDrafts !== 'number') {
    try {
      const draft = globalGetDesignerDraft();
      if (draft) quickActionDrafts = 1;
    } catch (_) { /* leave undefined → widget falls back to 0 */ }
  }

  if (typeof window.mountQuickActionWidget === 'function') {
    try {
      window.mountQuickActionWidget(
        canvasEl.querySelector('#slot-quick-action'),
        { locale: locale, draftsCount: quickActionDrafts }
      );
    } catch (e) {
      if (window.console && window.console.warn) {
        window.console.warn('[DashboardView] QuickActionWidget mount failed:', e && e.message);
      }
    }
  }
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


  // --- P2.5 polish --- canvas head filter pills + Customize + inspector pane wiring.

  // D.3 PR-N — Filter pills: click toggles `.on` + filters widget grid.
  // Each widget slot has a `data-widget-cat` attribute listing its categories
  // (space-separated). The filter pill's `data-filter` value matches against
  // these categories. "all" shows everything.
  try {
    const tools = canvasEl.querySelector('#dashboard-canvas-tools');
    const grid = canvasEl.querySelector('#dashboard-widget-grid');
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
        // Filter widget slots by category.
        if (grid) {
          const slots = grid.querySelectorAll('[data-widget-cat]');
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
  const customizeBtn = canvasEl.querySelector('#dashboard-btn-customize');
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

  // Inspector pane post-mount: achievements grid + lifetime stats + tips
  // + sponsor href. Defensive try/catch wraps so any DOM mutation failure
  // doesn't crash the whole dashboard mount. Queries target `inspectorQueryRoot`
  // (either #shell-inspector or canvasEl in the fallback path).

  // Achievements grid: the grid container (#dash-ach-grid) is empty in
  // ACHIEVEMENTS_CARD_TEMPLATE; we render the 12 badges here by walking
  // ACHIEVEMENTS and assigning `.earned` vs `.locked` classes by data.
  try {
    const grid = inspectorQueryRoot ? inspectorQueryRoot.querySelector('#dash-ach-grid') : null;
    if (grid) {
      const items = globalGetDashboardAchievements();
      let earnedCount = 0;
      let html = '';
      for (let i = 0; i < items.length; i++) {
        const a = items[i];
        if (a.earned) earnedCount++;
        const cls = a.earned ? 'ach earned' : 'ach locked';
        // Resolve title from i18nDict if present (defensive).
        let titleText = a.id;
        try {
          if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[a.titleKey]) {
            const dict = window.i18nDict[a.titleKey];
            titleText = (dict && (dict[locale] || dict.en)) || a.id;
          }
        } catch (_) { /* ignore */ }
        html += '<div class="' + cls + '" data-bind="ach-item" data-id="' + a.id + '" role="listitem" tabindex="0" aria-label="' + titleText + '" title="' + titleText + '">' + a.emoji + '</div>';
      }
      grid.innerHTML = html;
      const earnedEl = inspectorQueryRoot ? inspectorQueryRoot.querySelector('[data-bind="ach-count-earned"]') : null;
      if (earnedEl) earnedEl.textContent = String(earnedCount);
    }
  } catch (_) { /* swallow */ }

  // P2.6 PR-N: Lifetime stats inspector — populate all 6 stat rows from
  // UserStatsRepository. Before P2.6 only trips + distance were filled
  // (from heroStats); elevation / longest / UL base / active-since were
  // template defaults. Now the full repo shape drives every row.
  try {
    const repo = window.UserStatsRepository;
    const full = (repo && typeof repo.get === 'function') ? repo.get() : null;
    const setIns = function (bind, val) {
      const el = inspectorQueryRoot ? inspectorQueryRoot.querySelector('[data-bind="' + bind + '"]') : null;
      if (el) el.textContent = String(val != null ? val : (bind === 'insp-stats-active-since' ? '--' : '0'));
    };
    if (full) {
      setIns('insp-stats-trips',        full.tripsCount);
      setIns('insp-stats-distance',     full.totalKm);
      setIns('insp-stats-elevation',    full.totalElevation);
      setIns('insp-stats-longest',      full.longestTripDays);
      setIns('insp-stats-ul-base',      full.avgBaseWeight);
      setIns('insp-stats-active-since', full.activeSince ? full.activeSince.slice(0, 10) : '--');
    }
  } catch (_) { /* swallow */ }

  // Tips — the applyI18n pass already filled each body with the locale-
  // resolved string. The weather tip has 2 variants: one with the call-to-
  // action ("needs OpenWeather key"), one for when the key IS set. We probe
  // globalHasOpenWeatherKey() and swap the body variant when a key is set.
  try {
    if (globalHasOpenWeatherKey()) {
      const weatherTipBody = inspectorQueryRoot ? inspectorQueryRoot.querySelector('[data-tip-id="weather"] [data-bind="tip-body"]') : null;
      if (weatherTipBody && window.i18nDict) {
        const variant = window.i18nDict['dashboard.inspector.tips.weather.body.hasKey'];
        if (variant) {
          weatherTipBody.innerHTML = (variant[locale] || variant.en || '');
        }
      }
    }
  } catch (_) { /* swallow */ }

  // Sponsor CTA href — applyI18n doesn't process data-i18n-href, so we
  // resolve the href manually here using the same i18n lookup pattern.
  try {
    const sponsorLink = inspectorQueryRoot ? inspectorQueryRoot.querySelector('#dash-sponsor-link') : null;
    if (sponsorLink && window.i18nDict && window.i18nDict['dashboard.inspector.sponsor.url']) {
      const urlDict = window.i18nDict['dashboard.inspector.sponsor.url'];
      const url = urlDict[locale] || urlDict.en || '#';
      sponsorLink.setAttribute('href', url);
    }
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
  if (typeof window.unmountQuickActionWidget === 'function') {
    try { window.unmountQuickActionWidget(canvasEl.querySelector('#slot-quick-action')); } catch (_) {}
  }
  if (typeof window.unmountConditionsWidget === 'function') {
    try { window.unmountConditionsWidget(canvasEl.querySelector('#slot-conditions')); } catch (_) {}
  }
  if (typeof window.unmountLastAdventureWidget === 'function') {
    try { window.unmountLastAdventureWidget(canvasEl.querySelector('#slot-last-adventure')); } catch (_) {}
  }
  if (typeof window.unmountTripHistoryWidget === 'function') {
    try { window.unmountTripHistoryWidget(canvasEl.querySelector('#slot-history')); } catch (_) {}
  }
  if (typeof window.unmountInspirationWidget === 'function') {
    try { window.unmountInspirationWidget(canvasEl.querySelector('#slot-inspiration')); } catch (_) {}
  }
  if (typeof window.unmountLifetimeStatsWidget === 'function') {
    try { window.unmountLifetimeStatsWidget(canvasEl.querySelector('#slot-stats')); } catch (_) {}
  }

  // --- P2.11: Close the inspector slot so it doesn't retain stale content ---
  if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
    try { window.globalRightInspector.close(); } catch (_) { /* best-effort */ }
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
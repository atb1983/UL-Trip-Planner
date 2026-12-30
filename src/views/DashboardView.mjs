/**
 * DashboardView.mjs — P2.1 PR-N — WelcomeHero + 3-widget orchestrator.
 * =========================================================================
 *
 * Owns the shell's canvas slot via globalShellRegistry. Mounts:
 *   1. The WelcomeHero block from proposal/dashboard_mockup.html
 *      (time-of-day greeting + sub-quote + 5 meta chips + 3 actions).
 *   2. A responsive widget grid containing:
 *      - InspirationWidget   (curated featured gradient card)
 *      - LifetimeStatsWidget (4 stat rows: distance/elevation/longest/weight)
 *      - TripHistoryWidget   (consolidates Recent Activity + Last Adventure)
 *      - TipsWidget          (onboarding cards)
 *      - SponsorWidget       (support card)
 *      - TripDialerWidget (active-trip state)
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
 *         src/views/widgets/{InspirationWidget,LifetimeStatsWidget,TripHistoryWidget,
 *                            TipsWidget,SponsorWidget,TripDialerWidget,TripQuickWidget}.tests.js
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
    // A DRAFT IS A TRIP ONLY WHEN THE USER PRESSED CREATE TRIP (user rule
    // 2026-11: "if the user didn't press the create trip CTA, that trip is
    // considered a discarded trip. we cannot resume a trip that hasn't been
    // confirmed as created trip"). This reader answered "is there a trip?" from
    // its own keys, so restarting the app offered Resume for a form that had
    // merely been typed into (user report 2026-11-18). The predicate lives with
    // the marker — the created-trip contract in js/views/trip-designer/draft.mjs
    // — and the inline branch is the same rule for the case where the dashboard
    // is the first surface evaluated.
    if (typeof window.tdDraftIsCreated === 'function') {
      try { if (!window.tdDraftIsCreated(draft)) return null; } catch (_) { /* fall through to the local rule */ }
    } else if (draft.created !== true && !(draft.created === undefined && typeof draft.savedAt === 'string')) {
      return null;
    }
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

/**
 * A trip LENGTH as copy: whole days plus the hours the fraction carries.
 *
 * `durationDays` is a stored FRACTION — an overnight plan keeps the distance
 * to sunrise, and a picker-confirmed 6.59-day plan keeps the exact 6d 14h the
 * user asked for — so printing it raw put "DAY 1 OF 6.59" in the hero heading
 * (user report). Rounding it instead (the canonical `formatDuration` answer)
 * would read "7 days" and quietly change the length the user chose, which the
 * remaining-days line below then contradicts.
 *
 * So the hero states the length the user actually entered: DAYS and HOURS,
 * hours dropped when the fraction carries none (a whole-day plan must not
 * grow a meaningless "0h"), and a sub-day length in hours alone — the same
 * "hours below a day" rule `formatDuration` uses, one step finer above it.
 *
 * NOT `TripSummaryChips.formatDuration`: that is the whole-DAY vocabulary, and
 * its `Math.round` is load-bearing — `tdTripEndDate` derives the trip's END
 * from the same round, so rounding here would state a length the trip's ending
 * contradicts. This helper only renders what is stored.
 *
 * Locale-aware in the same shape as its callers' inline strings.
 */
function _heroTripLength(days, locale) {
  var _t = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? function(k,f,v){var r=window.globalT(k,v); return r&&r!==k?r:(f==null?k:(v&&typeof f==='string'?Object.keys(v).reduce(function(o,kk){return o.split('{'+kk+'}').join(String(v[kk]));},f):f));} : function(k,f){return f==null?k:f;};
  if (typeof days !== 'number' || !isFinite(days) || days <= 0) return '';
  var es = locale === 'es';
  var wholeDays = Math.floor(days);
  var hours = Math.round((days - wholeDays) * 24);
  if (hours >= 24) { wholeDays += 1; hours -= 24; }
  if (wholeDays <= 0) return Math.round(days * 24) + 'h';
  var dayWord = wholeDays === 1
    ? (es ? ('1 ' + _t('dashboard.hero.day', 'día')) : ('1 ' + _t('dashboard.hero.day', 'day')))
    : (wholeDays + ' ' + (es ? _t('dashboard.hero.days', 'días') : _t('dashboard.hero.days', 'days')));
  if (hours <= 0) return dayWord;
  return dayWord + ' ' + hours + 'h';
}

function buildActiveTripHero(draft, locale, nowOverride) {
  var _t = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? function(k,f,v){var r=window.globalT(k,v); return r&&r!==k?r:(f==null?k:(v&&typeof f==='string'?Object.keys(v).reduce(function(o,kk){return o.split('{'+kk+'}').join(String(v[kk]));},f):f));} : function(k,f){return f==null?k:f;};
  locale = (locale === 'es') ? 'es' : 'en';
  var out = { greeting: 'ACTIVE TRIP', sub: '' };
  if (!draft || typeof draft !== 'object') return out;
  
  // Use the explicit trip name if available — auto-generated by TripDesignerView
  // or set by the user. ONE resolver: TripSummaryChips.resolveHeroTripName is
  // the same rule the Active Trip hero runs (user request 2026-11-18), so the
  // two heroes cannot name one trip differently. The inline chain below is the
  // no-component fallback only.
  var name = '';
  try {
    if (typeof window !== 'undefined' && window.TripSummaryChips
        && typeof window.TripSummaryChips.resolveHeroTripName === 'function') {
      name = window.TripSummaryChips.resolveHeroTripName(draft, locale) || '';
    }
  } catch (_) { name = ''; }
  if (!name) {
    name = _friendlyTripName(draft.tripName || _formatCoords(draft.origin) || _formatCoords(draft.destination) || draft.activity || (locale === 'es' ? 'Tu viaje' : 'Your trip')) || (locale === 'es' ? 'Tu viaje' : 'Your trip');
    var homeName = _resolveHomeLocationName();
    if (homeName && /^[^A-Za-z\u00C0-\u024F]*$/.test(String(name))) {
      name = homeName;
    }
  }
  var startRaw = draft.startDate;
  var startMs = NaN;
  try { if (startRaw) { var d = new Date(startRaw); if (!isNaN(d.getTime())) startMs = d.getTime(); } } catch (_) {}
  var dur = (typeof draft.durationDays === 'number' && draft.durationDays > 0) ? draft.durationDays : NaN;
  // `nowOverride` lets the live re-render (and its test) ask what the line says
  // at a different instant — the sub is a countdown, not a snapshot.
  var now = (nowOverride instanceof Date) ? nowOverride : new Date();

  var dayNum = NaN, totalDays = dur;
  if (!isNaN(startMs)) {
    var startDay = new Date(startMs); startDay.setHours(0, 0, 0, 0);
    var today = new Date(now); today.setHours(0, 0, 0, 0);
    var diffDays = Math.round((today.getTime() - startDay.getTime()) / 86400000);
    if (diffDays >= 0) {
      dayNum = Math.min(diffDays + 1, (isNaN(totalDays) ? diffDays + 1 : totalDays));
    }
  }

  // ── Short trip helpers ──
  // When durationDays < 1, convert to hours for a more meaningful display.
  var shortTripHours = null;
  if (!isNaN(dur) && dur < 1) {
    shortTripHours = Math.round(dur * 24);
    if (shortTripHours < 1) shortTripHours = 1;
  }

  // ── Greeting (locale-aware) ──
  if (!isNaN(startMs) && now.getTime() < startMs) {
    var ms = startMs - now.getTime();
    var days = Math.floor(ms / 86400000);
    var hrs = Math.floor((ms % 86400000) / 3600000);
    var mins = Math.floor((ms % 3600000) / 60000);
    // Human-friendly departure countdown: days → hours+minutes → minutes → now.
    // The day count is the FULL days remaining (floor), never rounded up —
    // the Active Trip hero shows the exact "Starts in 1d 13:02:11" countdown,
    // so a rounded-up "DEPARTS IN 2 DAYS" would contradict it (user request).
    var dep;
    if (days > 0) {
      dep = days + ' ' + _t('dashboard.hero.daysUpper', locale === 'es' ? 'DÍAS' : 'DAYS');
    } else if (hrs > 0) {
      dep = hrs + 'H ' + mins + 'M';
    } else if (mins > 1) {
      dep = mins + ' ' + _t('dashboard.hero.minutesUpper', locale === 'es' ? 'MINUTOS' : 'MINUTES');
    } else {
      dep = _t('dashboard.hero.momentsUpper', locale === 'es' ? 'AHORA MISMO' : 'MOMENTS');
    }
    out.greeting = _t('dashboard.hero.departsIn', locale === 'es' ? 'SALE EN' : 'DEPARTS IN') + ' ' + dep + ' · ' + name.toUpperCase();
  } else if (!isNaN(dayNum) && shortTripHours && !isNaN(totalDays)) {
    out.greeting = _t('dashboard.hero.today', locale === 'es' ? 'HOY' : 'TODAY') + ' · ' + name.toUpperCase() + ' (' + shortTripHours + 'h)';
  } else if (!isNaN(dayNum) && !isNaN(totalDays)) {
    out.greeting = _t('dashboard.hero.dayUpper', locale === 'es' ? 'DÍA' : 'DAY') + ' ' + dayNum + ' ' + _t('dashboard.hero.ofUpper', locale === 'es' ? 'DE' : 'OF') + ' '
      + _heroTripLength(totalDays, locale) + ' · ' + name.toUpperCase();
  } else if (!isNaN(dayNum)) {
    out.greeting = _t('dashboard.hero.dayUpper', locale === 'es' ? 'DÍA' : 'DAY') + ' ' + dayNum + ' · ' + name.toUpperCase();
  } else {
    out.greeting = _t('dashboard.hero.activeTripUpper', locale === 'es' ? 'VIAJE ACTIVO' : 'ACTIVE TRIP') + ' · ' + name.toUpperCase();
  }

  // ── Sub line ──
  // ONE owner: TripSummaryChips.buildHeroSubline — the SAME builder the Active
  // Trip hero renders in `.ha-sub`. Both heroes therefore state the daylight
  // window, the remaining length and the route in the same words, and a round
  // trip reads `A ↔ B` on both. The builder keeps the countdown branch for a
  // trip that has not started yet.
  out.sub = '';
  try {
    if (window.TripSummaryChips && typeof window.TripSummaryChips.buildHeroSubline === 'function') {
      out.sub = window.TripSummaryChips.buildHeroSubline(draft, { now: now, locale: locale }) || '';
    }
  } catch (_) { /* no chip component loaded — the greeting still stands */ }

  return out;
}

// Format raw coordinates ("38.983,-3.930") to 2-decimal display.
// Passes through named locations unchanged. Mirrors the TripDesignerView
// tdFormatLocation pattern for consistency across the app.
//
// The PARSE is the owner's (`RouteUiHelpers.coordinatePair`); the two-decimal
// rounding is the hero's own, because the trip name is set in large type and has
// always shown two. The old copy accepted COMMA only and capped longitude at
// three digits, so a semicolon or space separated pair — which every other
// surface reads as coordinates — reached the hero as raw text.
function _formatCoords(value) {
  if (!value || typeof value !== 'string') return value;
  var s = String(value).trim();
  if (!s) return s;
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  var pair = RU && typeof RU.coordinatePair === 'function' ? RU.coordinatePair(s) : null;
  if (pair) return pair.lat.toFixed(2) + ', ' + pair.lon.toFixed(2);
  return s;
}

// Strip the internal no-server-geocoder marker token anywhere it appears in
// a displayed name (e.g. "Outing in (no-server-geocoder)" stored in an older
// draft) — mirrors the MapPanel / SetLocationPicker / FavouritesPanel display
// strip so the hero never leaks the placeholder text.
function _friendlyTripName(value) {
  var s = String(value || '').replace(/\(\s*no-server-geocoder\s*\)/gi, '')
    .replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').trim();
  return s;
}

// Rotating hero sub-quote for returning users: deterministic per day
// (day-of-month across the bilingual set) so the dashboard doesn't repeat
// the same sentence on every visit. The template's data-i18n fallback is the
// first quote; this override runs after mount.
var HERO_SUB_QUOTE_KEYS = [
  'dashboard.hero.subquote.standard',
  'dashboard.hero.subquote.alt2',
  'dashboard.hero.subquote.alt3',
  'dashboard.hero.subquote.alt4',
  'dashboard.hero.subquote.alt5'
];
function _pickHeroSubQuote(locale) {
  try {
    var dict = window.i18nDict || {};
    var key = HERO_SUB_QUOTE_KEYS[new Date().getDate() % HERO_SUB_QUOTE_KEYS.length];
    var entry = dict[key];
    if (entry) return entry[locale] || entry.en || '';
  } catch (_) { /* fall back to the template default */ }
  return '';
}

// The hero's #dw-chips-hint teases the chip row painted DIRECTLY above it, so
// its crew half must be the label that chip already carries — 'Solo' / 'N
// people'. It used to print `atDraft.crew` raw and capitalise the first
// character, and a draft's crew is a comma-separated list of MEMBER IDS, not
// copy: the dashboard read "hike · __self__" (user report), i.e. a storage
// token printed where two words of English were expected, right above a chip
// that said "Solo". Ask the chip row's own formatter, at CALL time (the
// DashboardView and TripSummaryChips includes have no fixed order against each
// other). With no chip row loaded there is nothing to tease, so the part is
// dropped rather than printed as an id.
function _heroCrewHintLabel(crew) {
  try {
    var tsc = window.TripSummaryChips;
    if (tsc && typeof tsc.formatCrew === 'function') return tsc.formatCrew(crew);
  } catch (_) { /* no chip row — omit the part */ }
  return '';
}

// Resolve a flat dashboard.* dialog key through window.i18nDict for the
// active locale ({en, es} object entries, populated by DashboardView.html +
// merged bridge keys). Falls back to the English fallback when the dict or
// locale entry is unavailable.
function _dialogT(key, fallback) {
  try {
    if (typeof window === 'undefined' || !window.i18nDict) return fallback;
    var entry = window.i18nDict[key];
    if (entry) return entry[detectLocale()] || entry.en || fallback;
  } catch (_) { /* fall back to the English default */ }
  return fallback;
}

// What the home base is CALLED — the real place name when reverse-geocoding
// resolved one, otherwise the localized word "Home".
//
// It used to be this file's own answer, and it had two faults: `loc.name` is
// returned RAW, so a home whose name was never resolved ("38.9839, -3.9305", a
// legitimate stored state) printed as its own coordinates; and its second
// fallback was a coordinate pair TO ONE DECIMAL used as a label, which is the
// same problem wearing a hat. The shared seam owns the rule now, and the word
// stays here because the store holds no copy — this surface passes its own
// localized fallback.
function _resolveHomeLocationName() {
  try {
    var store = window.globalLocationStore;
    if (store && typeof store.homeLabel === 'function') {
      return store.homeLabel({ fallback: _dialogT('location.home.label', 'Home') });
    }
  } catch (_) {}
  return '';
}

// The hero home-location chip used to read the home base once at mount and
// never again, so after the user changed base in the topbar / Set Location
// panel the chip still showed the old city (user report: topbar said "Base",
// chip still "📍 London"). Re-derive the chip when the shared home-location
// store announces a change (same seam the topbar badge uses).
var _dashHomeLocationUnsub = null;

function _refreshDashboardHomeChip() {
  if (typeof document === 'undefined' || !document.querySelector) return;
  var homeChipEl = document.querySelector('.dashboard-home-chip');
  if (!homeChipEl) return;
  var activeTrip = false;
  try {
    var rootEl = document.querySelector('.dashboard-canvas-zone');
    activeTrip = !!(rootEl && rootEl.classList && rootEl.classList.contains('dashboard-active-trip'));
  } catch (_) { /* best-effort */ }
  var homeName = _resolveHomeLocationName();
  if (homeName && !activeTrip) {
    homeChipEl.hidden = false;
    var homeTextEl = homeChipEl.querySelector('[data-bind="home-chip-text"]');
    if (homeTextEl) homeTextEl.textContent = homeName;
  } else {
    homeChipEl.hidden = true;
  }
}

// ── Live hero clock lines ──────────────────────────────────────────────
// Both hero lines are readings of the CLOCK, and both used to be written once
// at mount: the sub ("Sunrise in 39m") froze (user report: "the 39m doesn't
// update") and so did the greeting, which for an active trip IS a countdown
// ("DEPARTS IN 8 MINUTES · LEISURELY WALK IN LONDON") — it still read 8
// minutes an hour later (user report: "this is not dynamic"). One interval
// re-derives the greeting, the sub, and the time-of-day class/glyph — never a
// full hero re-render, so the chips, focus and the welcome animation are
// untouched. It re-arms on every hero mount, and stops itself when the hero it
// was armed for leaves the DOM.
var _heroSubTimer = null;
var _heroSubWiring = null;

function _stopHeroSubTicker() {
  if (_heroSubTimer != null) {
    try { clearInterval(_heroSubTimer); } catch (_) { /* no timer seam */ }
    _heroSubTimer = null;
  }
  _heroSubWiring = null;
}

function _startHeroSubTicker(heroRoot, draft, locale) {
  _stopHeroSubTicker();
  if (!heroRoot || !draft || typeof setInterval !== 'function') return;
  var wiring = { root: heroRoot, draft: draft, locale: locale };
  _heroSubWiring = wiring;
  var tick = function () {
    try {
      // A re-mount supersedes this ticker: the wiring object is the identity.
      if (_heroSubWiring !== wiring) return;
      if (!wiring.root || wiring.root.isConnected === false) { _stopHeroSubTicker(); return; }
      var hero = buildActiveTripHero(wiring.draft, wiring.locale);
      var subEl = wiring.root.querySelector('[data-bind="hero-sub"]');
      if (subEl && hero.sub) {
        if (subEl.innerHTML !== undefined) subEl.innerHTML = hero.sub;
        else if (subEl.textContent !== undefined) subEl.textContent = hero.sub;
        if (subEl && subEl.nodeType !== 1 && 'textContent' in subEl) subEl.textContent = subEl.innerHTML != null ? subEl.innerHTML : hero.sub;
      }
      // The greeting counts down too. Re-stamp it from the SAME builder the
      // mount used, so the two can never disagree about the trip.
      var greetEl = wiring.root.querySelector('[data-bind="hero-greeting"]');
      if (greetEl && hero.greeting && greetEl.textContent !== hero.greeting) {
        greetEl.textContent = hero.greeting;
      }
      // …and the palette/glyph follow the hour: crossing 12:00 or 18:00 used to
      // keep yesterday's afternoon gradient until the next remount.
      var time = resolveTimeOfDay();
      if (greetEl && greetEl.className !== time.className) greetEl.className = time.className;
      var emojiEl = wiring.root.querySelector('[data-bind="hero-emoji"]');
      if (emojiEl) {
        var glyph = _heroWeatherGlyph() || time.emoji;
        if (glyph && emojiEl.textContent !== glyph) emojiEl.textContent = glyph;
        emojiEl.__tdTimeOfDayGlyph = time.emoji;
      }
    } catch (_) { /* a clock tick must never throw into the page */ }
  };
  _heroSubTimer = setInterval(tick, 30000);
}

var HERO_TEMPLATE = `
<section class="dashboard-hero" aria-labelledby="dashboard-hero-heading">
  <div class="dashboard-hero-card">
    <div class="dashboard-hero-greeting">
      <div class="dashboard-hero-header-row">
        <div class="dashboard-hero-emoji" data-bind="hero-emoji">☀️</div>
        <h1 id="dashboard-hero-heading" data-bind="hero-greeting" data-i18n-key="dashboard.hero.greeting.placeholder">HELLO, SCOUT</h1>
      </div>
      <p class="dashboard-hero-sub" data-bind="hero-sub" data-i18n="dashboard.hero.subquote.standard">Plan your next trip — forecast, pack list and stats come together here.</p>
        <div class="dashboard-hero-meta" role="group" aria-label="Trip status chips" data-i18n-aria-label="dashboard.hero.tripStatusChipsAria" aria-live="polite">
          <!-- User request: when a trip is active, the dashboard hero mirrors
               the Active Trip hero's CANONICAL trip-summary chip row (location ·
               activity · crew · start · duration) so both hero strips read the
               SAME way (TripSummaryChips.mjs component). Hydrated via
               TripSummaryChips.syncChips(draft) — the SAME function the Active
               Trip hero calls — so every chip carries the same vocabulary, the
               same canonical icons, and the same durationType styling. Hidden
               by default; the active-trip branch reveals only the chips with
               real values, and the no-trip branch hides the whole row. -->
          <div class="dashboard-trip-chips" id="dashboard-trip-chips">
            <!-- User request: fewer hero pills — date + duration merge into
                 one pill and activity + distance into another (same pairing
                 as the Active Trip hero). Children keep the canonical
                 data-chip/data-stat hooks; the dashboard hydration calls the
                 shared AT pairing pass (atSyncChipPairs) to sync visibility. -->
            <span class="trip-chip" data-chip="location" hidden data-i18n-title="dashboard.tooltip.tripLocation"><span class="trip-chip-ico" aria-hidden="true" style="color:#38bdf8">${(window.UL_ICONS || {}).svgPin || ''}</span><span class="trip-chip-txt"></span></span>
            <span class="trip-chip-pair" data-chip-pair="activity-dist" hidden>
              <span class="trip-chip" data-chip="activity" hidden data-i18n-title="dashboard.tooltip.tripActivity"><span class="trip-chip-ico" aria-hidden="true" style="color:#34d399">${(window.UL_ICONS || {}).svgFootprints || (window.UL_ICONS || {}).svgRoute || ''}</span><span class="trip-chip-txt"></span></span>
              <!-- Intensity sits inside the activity-dist pair (user request):
                   activity · intensity · distance read as one unit. Driven by
                   the shared atHydrateHeroStat / atSyncChipPairs seams. -->
              <span class="trip-chip ha-stat" data-stat="intensity" hidden data-i18n-title="dashboard.tooltip.statIntensity"><span class="trip-chip-ico" aria-hidden="true" style="color:#fbbf24">${(window.UL_ICONS || {}).svgFlame || (window.UL_ICONS || {}).svgActivity || ''}</span><span class="trip-chip-txt" data-bind="at-hero-intensity"></span></span>
              <span class="trip-chip ha-stat" data-stat="distance" hidden data-i18n-title="dashboard.tooltip.statDistance"><span class="trip-chip-ico" aria-hidden="true" style="color:#22d3ee">${(window.UL_ICONS || {}).svgRuler || ''}</span><span class="trip-chip-txt" data-bind="at-hero-distance"></span></span>
            </span>
            <span class="trip-chip" data-chip="crew" hidden data-i18n-title="dashboard.tooltip.tripCrew"><span class="trip-chip-ico" aria-hidden="true" style="color:#a78bfa">${(window.UL_ICONS || {}).svgUser || ''}</span><span class="trip-chip-txt"></span></span>
            <span class="trip-chip-pair" data-chip-pair="when" hidden>
              <span class="trip-chip" data-chip="start" hidden data-i18n-title="dashboard.tooltip.tripStart"><span class="trip-chip-ico" aria-hidden="true" style="color:#60a5fa">${(window.UL_ICONS || {}).svgCalendar || ''}</span><span class="trip-chip-txt"></span></span>
              <span class="trip-chip td-rng-chip td-rng-type" data-chip="duration" hidden data-i18n-title="dashboard.tooltip.tripDurationChip"><span class="trip-chip-ico" aria-hidden="true" style="color:#94a3b8">${(window.UL_ICONS || {}).svgClock || ''}</span><span class="trip-chip-txt"></span></span>
            </span>
            <!-- PR-N: dashboard status chips share the canonical .trip-chip
                 pill chrome (TripSummaryChips.mjs component / _shared-ui.css)
                 so every chip row in the app reads the same way. The
                 dashboard-* classes keep the status semantics + the .ok /
                 .dot / .num modifier styling. -->

            <!-- Active-trip hero stat badges (user request): when a trip is
                 active the dashboard hero mirrors the Active Trip hero's extra
                 badges (day · intensity · distance · elevation · BPW · SOS).
                 They use the SAME .ha-stat / data-stat contract as the AT hero,
                 so the shared AT hydrators (atHydrateHeroStat / atHydrateHeroBpw
                 / atHydrateHeroSos) drive them scoped to the dashboard hero —
                 ActiveTripView.mjs loads before DashboardView.mjs in the shell.
                 All start hidden; the active-trip branch reveals the ones with
                 real values. (TODO: these live INSIDE #dashboard-trip-chips so
                 they ride the same hover-reveal group as the summary chips.) -->
            <span class="trip-chip ha-stat" data-stat="elevation" hidden data-i18n-title="dashboard.tooltip.statElevation"><span class="trip-chip-ico" aria-hidden="true" style="color:#a3e635">${(window.UL_ICONS || {}).svgMountain || ''}</span><span class="trip-chip-txt" data-bind="at-hero-elevation"></span></span>
            <span class="trip-chip ha-stat" data-stat="bpw" hidden data-i18n-title="dashboard.tooltip.statBpw"><span class="trip-chip-ico" aria-hidden="true" style="color:#f59e0b"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6V5a3 3 0 0 1 6 0v1"></path><path d="M6 8a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"></path><path d="M9 12h6"></path><path d="M9 16h4"></path></svg></span><span class="trip-chip-txt" data-bind="at-hero-bpw"></span></span>
            <span class="trip-chip ha-stat" data-stat="hydration" hidden data-i18n-title="dashboard.tooltip.statHydration"><span class="trip-chip-ico" aria-hidden="true" style="color:#34d399"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 3v6a2 2 0 0 0 4 0V3"></path><path d="M10 9v12"></path><path d="M17 3v18"></path><path d="M17 3c1.6 2 1.6 5 0 7"></path></svg></span><span class="trip-chip-txt" data-bind="at-hero-hydration"></span></span>

          </div>

          <!-- Dashboard stat chips (km logged · home · last trip · completed
               trips): on the WELCOME hero (no active trip) these hide until
               the banner is hovered — same hover-reveal effect as the
               trip-summary row above, with the #dw-chips-hint teaser visible
               before hover (user request). Wrapped so the CSS can collapse /
               reveal the whole group; individual visibility is still driven
               by the per-chip scenario logic below. The newuser prompt stays
               a static sibling (it is guidance copy, not a stat). -->
          <div class="dashboard-stat-chips" id="dashboard-stat-chips" hidden>
            <span class="trip-chip dashboard-chip dashboard-dist-chip" data-i18n-title="dashboard.tooltip.totalKm">
              <span class="emoji" aria-hidden="true" style="color:#22d3ee">${(window.UL_ICONS || {}).svgRoute || (window.UL_ICONS || {}).svgMountain || ''}</span>
              <span class="num" data-bind="total-km">0</span>
              <span data-i18n="dashboard.hero.chip.tracker"></span>
            </span>
            <span class="trip-chip dashboard-chip dashboard-home-chip" hidden data-i18n-title="dashboard.tooltip.homeBase">
              <span class="trip-chip-ico" aria-hidden="true" style="color:#38bdf8">${(window.UL_ICONS || {}).svgPin || ''}</span>
              <span data-bind="home-chip-text"></span>
            </span>
            <span class="trip-chip dashboard-chip dashboard-last-trip-chip" hidden data-i18n-title="dashboard.tooltip.lastTrip">
              <span aria-hidden="true" style="color:#94a3b8">${(window.UL_ICONS || {}).svgBook || ''}</span>
              <span data-bind="last-trip-text"></span>
            </span>
            <span class="trip-chip dashboard-chip dashboard-completed-chip" hidden data-i18n-title="dashboard.tooltip.completedTrips">
              <span aria-hidden="true" style="color:#fbbf24">${(window.UL_ICONS || {}).svgTrophy || ''}</span>
              <span data-bind="completed-trips-text"></span>
            </span>
            <span class="trip-chip dashboard-chip dashboard-newuser-chip" hidden data-i18n-title="dashboard.tooltip.newUser">
              <span aria-hidden="true" style="color:#a78bfa">${(window.UL_ICONS || {}).svgSparkle || ''}</span>
              <span data-i18n="dashboard.hero.chip.newuser"></span>
            </span>
          </div>
        </div>
      </div>
      <!-- The telemetry capsule (weather + trip timer) lives ONLY on the
           Active Trip hero — the dashboard hero does not render it (user
           request 2026-09: too much chrome; the capsule belongs to the trip
           view). -->
      <div class="dashboard-hero-actions">
        <button type="button" class="ul-cta ul-cta--primary dashboard-resume-cta" id="dashboard-btn-resume-trip" hidden
                data-i18n-aria-label="dashboard.hero.action.resumeAria"
                aria-label="Resume your active trip">
          <span aria-hidden="true">${(window.UL_ICONS && window.UL_ICONS.svgPlay) || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 5v14l10-7z"></path></svg>'}</span>
          <span data-i18n="dashboard.hero.action.resume">Resume Trip</span>
        </button>
        <button type="button" class="ul-cta ul-cta--primary dashboard-plan-cta" id="dashboard-btn-plan-new"
                data-i18n-aria-label="dashboard.hero.action.planAria"
                aria-label="Plan new trip — opens Trip Designer">
          <span class="dashboard-cta-hint" id="dashboard-cta-hint" aria-hidden="true"><span data-i18n="dashboard.hero.ctaHint.startHere">Start here</span></span>
          <span data-i18n="dashboard.hero.action.plan" id="dw-plan-cta-label"></span>
        </button>
        <div class="dashboard-demo-weather-note" id="dashboard-demo-weather-note" hidden>
          <span class="dashboard-demo-weather-note__icon" aria-hidden="true">⚠️</span>
          <span class="dashboard-demo-weather-note__text" data-i18n="dashboard.hero.demoWeather.note">Using demo weather — add an OpenWeather key for real forecast &amp; warnings.</span>
          <button type="button" class="dashboard-demo-weather-note__btn" id="dashboard-demo-weather-note-btn" data-i18n="dashboard.hero.demoWeather.action">Add key</button>
        </div>
      </div>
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
      <span class="lbl"><span class="ic" aria-hidden="true">${(window.UL_ICONS || {}).svgTarget || ''}</span> <span data-i18n="dashboard.section.focus">Focus</span></span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="dw-focus-count">--</span>
      <span class="dw-sec-tools">
        <button type="button" class="dw-sec-tool" data-dw-sec-action="expand" data-i18n-aria-label="dashboard.widgets.expandAll" data-i18n-title="dashboard.widgets.expandAll" aria-label="Expand all widgets" title="Expand all">${(window.UL_ICONS || {}).svgExpandAll || ''}</button>
        <button type="button" class="dw-sec-tool" data-dw-sec-action="collapse" data-i18n-aria-label="dashboard.widgets.collapseAll" data-i18n-title="dashboard.widgets.collapseAll" aria-label="Collapse all widgets" title="Collapse all">${(window.UL_ICONS || {}).svgCollapseAll || ''}</button>
      </span>
      <span class="dw-chevron" aria-hidden="true">${(window.UL_ICONS || {}).svgChevronDown || ''}</span>
    </div>
    <div class="dashboard-widget-grid" id="dw-focus-grid">
      <!-- User request (2026-08): Trip Dialer lives on the dashboard focus
           section too — highest-priority slot, first in the grid. The AT
           mounts the same widget in slot-trip-dialer-at with trip context;
           here it renders the prep dial when a draft exists and the idle
           launch prompt otherwise (system-tier, always-on). -->
      <div id="slot-trip-dialer" data-widget="TripDialer" class="grid-span-1" data-widget-cat="planning" data-widget-tint="slate-light"></div>
      <div id="slot-forecast" data-widget="Forecast" class="grid-span-1" data-widget-cat="weather" data-widget-tint="sky"></div>
      <div id="slot-saved-routes" data-widget="SavedRoutes" class="grid-span-1" data-widget-cat="planning" data-widget-tint="emerald-light"></div>
      <div id="slot-skyline" data-widget="Skyline" class="grid-span-1" data-widget-cat="weather" data-widget-tint="amber"></div>
      <div id="slot-inspiration" data-widget="Inspiration" class="grid-span-1" data-widget-cat="planning" data-widget-tint="orange"></div>
      <!-- Travel Tips belongs to the travelHelper plugin (the retired tips
           plugin was merged into it, user decision 2026-10-18), so the tint is
           that plugin's amber-light — audit:widget-tints holds this attribute
           to fixtures/plugin-surfaces.json5. The slot id is unchanged, so saved
           td_widget_visibility and every dashboard layout list keep working. -->
      <div id="slot-tips" data-widget="Tips" class="grid-span-1" data-widget-cat="planning" data-widget-tint="amber-light"></div>
      <!-- No Travel Helper card (user request 2026-10-17: "remove the
           travelhelperwidget it is not in used"). The plugin's own card slot
           (slot-travel-helper) stays retired: its surfaces are the rail tab,
           the sheet and (since 2026-10-18) the two rotating-tips widgets, and
           the panel already carries both actions (Emergency SOS and "I have a
           problem") in the panel hero. -->
      <!-- User request: My Notes lives in "Everything else" (dw-secondary-grid),
           not the Focus grid. -->
      <!-- User request: Trip Preparation is an Active-Trip widget ONLY — no
           dashboard slot (the AT mounts it in slot-trip-dialer-at / via the
           TripDialerFull inspector panel with trip context). -->

      <div id="slot-history" data-widget="TripHistory" class="grid-span-1" data-widget-cat="trips" data-widget-tint="gray"></div>
      <!-- User request: Trip Journal is an Active-Trip widget ONLY — no
           dashboard slot (the AT canvas mounts it in slot-summary-at as the
           read-only recap once the trip finishes; the rail + hero 📓 chip
           remain the journal's tool surfaces). -->
      <div id="slot-lunar-phase" data-widget="LunarPhase" class="grid-span-1" data-widget-cat="celestial" data-widget-tint="indigo"></div>
<!-- Calendar (Pro \`calendar\` plugin) — a dashboard grid widget, one grid
            column like every sibling card (user request: "it should use 1
            slot"; the summary + CTA fit a single column). The tint is the
            plugin's own cyan: a theme \`indigo\` here would collide with the
            Lunar Phase card next to it (\`audit:widget-plugins\` check 6). The
            span is declared once in fixtures/plugin-surfaces.json5 — keep the
            two in step or the catalogue-created slot disagrees with this one. -->
      <div id="slot-calendar" data-widget="Calendar" class="grid-span-1" data-widget-cat="planning" data-widget-tint="cyan"></div>
      <div id="slot-gear-closet" data-widget="GearCloset" class="grid-span-1" data-widget-cat="gear" data-widget-tint="red-light"></div>
      <!-- User requests: Gear Pack AND Pack Weight are Active-Trip widgets
           ONLY — neither is declared on the dashboard grid (the AT mounts
           them in slot-gearpack-at / at-insp-pack-weight with trip
           context). -->
      <!-- User request: Elevation Profile is an Active-Trip widget ONLY —
           no dashboard slot (the AT mounts it in slot-elevation-at with
           trip context). -->
      <div id="slot-hydration" data-widget="HydrationTracker" class="grid-span-1" data-widget-cat="activity" data-widget-tint="sky-light"></div>
      <!-- User request: Trip Insights & Warnings is an Active-Trip widget
           ONLY — no dashboard slot (the AT mounts it in slot-insights-at
           with its trip context). -->
      <!-- User request: Trail Tips is an Active-Trip widget ONLY — no
           dashboard slot (the AT mounts it in slot-mission-tips-at with
           trip context). -->
      <div id="slot-support" data-widget="Support" class="grid-span-1" data-widget-cat="discovery" data-widget-tint="slate"></div>
      <div id="slot-sponsor" data-widget="Sponsor" class="grid-span-1" data-widget-cat="discovery" data-widget-tint="rose"></div>
      <div id="slot-achievements" data-widget="Achievements" class="grid-span-1" data-widget-cat="gear" data-widget-tint="yellow"></div>
      <div id="slot-map" data-widget="DashboardMap" class="grid-span-1" data-widget-cat="weather" data-widget-tint="emerald"></div>
      <div id="slot-celestial-outlook" data-widget="CelestialOutlook" class="grid-span-1" data-widget-cat="celestial" data-widget-tint="violet"></div>
    </div>
    <!-- AT-37 parity (user request): per-section empty state — shown only
         when the Focus grid has no visible widget card. Synced by
         _syncDashboardSectionEmptyStates on arrange + filter changes. -->
    <div class="dw-section-empty-state" id="dw-focus-empty" hidden aria-hidden="true">
      <span class="dw-section-empty-ic" aria-hidden="true">${(window.UL_ICONS || {}).svgTarget || ''}</span>
      <span class="dw-section-empty-txt" data-i18n="dashboard.empty.focus">No focus items configured.</span>
    </div>
  </div>
  <!-- 📂 Everything else section -->
  <!-- AT-37 parity: the section head stays visible when the grid empties —
       the empty-state message below replaces the old whole-section hide. -->
  <div class="dw-section" id="dw-secondary-wrap" aria-expanded="true">
    <div class="dw-section-head" id="dw-secondary-head">
      <span class="lbl"><span class="ic" aria-hidden="true">${(window.UL_ICONS || {}).svgFolder || ''}</span> <span data-i18n="dashboard.section.everythingElse">Everything else</span></span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="dw-secondary-count">0</span>
      <span class="dw-sec-tools">
        <button type="button" class="dw-sec-tool" data-dw-sec-action="expand" data-i18n-aria-label="dashboard.widgets.expandAll" data-i18n-title="dashboard.widgets.expandAll" aria-label="Expand all widgets" title="Expand all">${(window.UL_ICONS || {}).svgExpandAll || ''}</button>
        <button type="button" class="dw-sec-tool" data-dw-sec-action="collapse" data-i18n-aria-label="dashboard.widgets.collapseAll" data-i18n-title="dashboard.widgets.collapseAll" aria-label="Collapse all widgets" title="Collapse all">${(window.UL_ICONS || {}).svgCollapseAll || ''}</button>
      </span>
      <span class="dw-chevron" aria-hidden="true">${(window.UL_ICONS || {}).svgChevronDown || ''}</span>
    </div>
    <div class="dashboard-widget-grid" id="dw-secondary-grid">
      <div id="slot-notes" data-widget="Notes" class="grid-span-1" data-widget-cat="planning" data-widget-tint="slate-light"></div>
      <!-- User request (2026-11): Lifetime Telemetry is a read-only record, not
           a planning surface, so it belongs in "Everything else" instead of the
           Focus grid. The slot id is unchanged — saved visibility, the widget
           state map and catalogue reconciliation all key off it. -->
      <div id="slot-stats" data-widget="LifetimeStats" class="grid-span-1" data-widget-cat="gear" data-widget-tint="purple"></div>
    </div>
    <div class="dw-section-empty-state" id="dw-secondary-empty" hidden aria-hidden="true">
      <span class="dw-section-empty-ic" aria-hidden="true">${(window.UL_ICONS || {}).svgFolder || ''}</span>
      <span class="dw-section-empty-txt" data-i18n="dashboard.empty.secondary">No additional items configured.</span>
    </div>
  </div>
</div>
`;

// Canonical widget slot IDs in display priority order.
var DW_ALL_SLOTS = ['slot-trip-dialer', 'slot-forecast', 'slot-saved-routes', 'slot-skyline',
  'slot-inspiration', 'slot-tips', 'slot-notes', 'slot-stats',
  'slot-history', 'slot-calendar',
  'slot-lunar-phase', 'slot-gear-closet', 'slot-hydration',
  'slot-support', 'slot-sponsor',
  'slot-achievements', 'slot-map', 'slot-celestial-outlook'];

// Widget slot → plugin ID mapping. Widgets whose plugin is disabled are
// hidden from the dashboard. System-tier slots (notes, support) are
// always-on; the Trip Dialer is a basic toggleable plugin (user request
// 2026-08) so its slot gates on the `tripDialer` toggle.
// NOTE: this static map is only a FALLBACK — at runtime the authoritative
// slot→plugin ownership comes from window.pluginList (generated from
// fixtures/plugin-surfaces.json5) via _resolveDynamicWidgetSurfaces().
var WIDGET_PLUGIN_MAP = {
  'slot-trip-dialer': 'tripDialer',
  'slot-forecast': 'weather',
  'slot-saved-routes': 'map',
  'slot-skyline': 'sky',
  'slot-stats': 'lifetime',
  'slot-inspiration': 'discovery',
  // Trail Tips' plugin was retired into travelHelper (2026-10-18) — the slot
  // keeps its id, but its owner is the advice plugin now.
  'slot-tips': 'travelHelper',
  'slot-notes': 'system',
  'slot-history': 'history',
  'slot-support': 'system',
  'slot-sponsor': 'sponsorslideshow',
  'slot-achievements': 'achievements',
  'slot-map': 'map',
  'slot-celestial-outlook': 'celestial',
  'slot-gear-closet': 'gearManager',
  'slot-hydration': 'weather',
  'slot-calendar': 'calendar',
};

// Widget name (data-widget attribute) → plugin ID for Settings action.
// Built by reversing WIDGET_PLUGIN_MAP slot IDs into their display names.
var WIDGET_NAME_TO_PLUGIN = {
  'TripDialer': 'tripDialer',
  'Forecast': 'weather',
  'SavedRoutes': 'map',
  'Skyline': 'sky',
  'LifetimeStats': 'lifetime',
  'Inspiration': 'discovery',
  'Tips': 'travelHelper',
  'TravelHelper': 'travelHelper',
  'Notes': 'system',
  'TripHistory': 'history',
  'Support': 'system',
  'Sponsor': 'sponsorslideshow',
  'LunarPhase': 'lunar',
  'Achievements': 'achievements',
  'Map': 'map',
  // User request: Pitch Guide is an Active-Trip widget ONLY — no dashboard
  // slot, so no dashboard name→plugin entry (AT mounts it via its own
  // profiles / the pitch inspector panel).
  'GearCloset': 'gearManager',
  'HydrationTracker': 'weather',
};

// Widget name (data-widget attribute) → slot ID for hide persistence.
// Maps the display name to the canonical slot ID used by DW_ALL_SLOTS
// and globalArrangeDashboardWidgets.
var WIDGET_NAME_TO_SLOTID = {
  'TripDialer': 'slot-trip-dialer',
  'Forecast': 'slot-forecast',
  'SavedRoutes': 'slot-saved-routes',
  'Skyline': 'slot-skyline',
  'LifetimeStats': 'slot-stats',
  'Inspiration': 'slot-inspiration',
  'Tips': 'slot-tips',
  'Notes': 'slot-notes',

  'TripHistory': 'slot-history',
  'LunarPhase': 'slot-lunar-phase',
  'Calendar': 'slot-calendar',
  'GearCloset': 'slot-gear-closet',
  'Support': 'slot-support',
  'Sponsor': 'slot-sponsor',
  'Achievements': 'slot-achievements',
  'Map': 'slot-map',
  'CelestialOutlook': 'slot-celestial-outlook',
  'GearCloset': 'slot-gear-closet',
  'HydrationTracker': 'slot-hydration',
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
// The DOM templates provide the stable shell, while this catalogue supplies
// new dashboard slots, ownership, span, and taxonomy at runtime.
var DASHBOARD_SLOT_WIDGET_NAMES = {
  'slot-trip-dialer': 'TripDialer',
  'slot-forecast': 'Forecast',
  'slot-saved-routes': 'SavedRoutes',
  'slot-skyline': 'Skyline',
  'slot-stats': 'LifetimeStats',
  'slot-inspiration': 'Inspiration',
  'slot-tips': 'Tips',
  'slot-notes': 'Notes',
  'slot-history': 'TripHistory',
  'slot-calendar': 'Calendar',
  'slot-lunar-phase': 'LunarPhase',
  'slot-gear-closet': 'GearCloset',
  'slot-hydration': 'HydrationTracker',
  'slot-support': 'Support',
  'slot-sponsor': 'Sponsor',
  'slot-achievements': 'Achievements',
  'slot-map': 'DashboardMap',
  'slot-celestial-outlook': 'CelestialOutlook',
  'slot-water-radar': 'NearbyTrails',
  'slot-weather-timeline': 'WeatherTimeline'
};
var DASHBOARD_SLOT_CATEGORIES = {
  'slot-trip-dialer': 'planning', 'slot-forecast': 'weather', 'slot-saved-routes': 'planning', 'slot-skyline': 'weather',
  'slot-stats': 'gear', 'slot-inspiration': 'planning',  'slot-tips': 'planning', 'slot-notes': 'planning', 'slot-history': 'trips', 'slot-calendar': 'planning', 'slot-lunar-phase': 'celestial',
  'slot-gear-closet': 'gear', 'slot-hydration': 'activity',
  'slot-support': 'discovery', 'slot-sponsor': 'discovery',
  'slot-achievements': 'gear', 'slot-map': 'weather', 'slot-celestial-outlook': 'celestial',
  'slot-water-radar': 'activity', 'slot-weather-timeline': 'weather'
};

function _resolveDynamicWidgetSurfaces() {
  var catalog = (typeof window !== 'undefined' && (window.pluginList || (typeof window.globalGetPluginCatalog === 'function' && window.globalGetPluginCatalog()))) || [];
  // The standalone widget catalogue is a safe fallback in hosts that load
  // the shell before the generated plugin catalogue.
  if (!Array.isArray(catalog) || catalog.length === 0) {
    var widgetCatalogue = (typeof window !== 'undefined' && window.__WIDGETS_CATALOGUE) || [];
    catalog = [{ id: '', surfaces: { widget: widgetCatalogue.map(function (w) {
      return { slot: w.id, dataWidget: DASHBOARD_SLOT_WIDGET_NAMES[w.id], span: 1,
        tint: '', label: w.label, category: w.category, pluginId: w.pluginId };
    }) } }];
  }

  var slots = [];
  var descriptors = [];
  var pluginMap = {};
  var nameToPlugin = {};
  var nameToSlot = {};

  for (var i = 0; i < catalog.length; i++) {
    var p = catalog[i];
    if (p && p.surfaces && Array.isArray(p.surfaces.widget)) {
      for (var j = 0; j < p.surfaces.widget.length; j++) {
        var w = p.surfaces.widget[j];
        // `*-at` IDs are Active Trip gallery aliases, not dashboard slots.
        if (!w || !w.slot || /-at$/.test(w.slot)) continue;
        if (slots.indexOf(w.slot) === -1) slots.push(w.slot);
        if (p.id) pluginMap[w.slot] = p.id;
        var widgetName = w.dataWidget || DASHBOARD_SLOT_WIDGET_NAMES[w.slot] ||
          (w.label ? w.label.replace(/\s+/g, '') : null);
        if (widgetName) {
          nameToSlot[widgetName] = w.slot;
          if (p.id) nameToPlugin[widgetName] = p.id;
          if (!descriptors.some(function (d) { return d.id === w.slot; })) {
            descriptors.push({
              id: w.slot,
              name: widgetName,
              category: w.category || DASHBOARD_SLOT_CATEGORIES[w.slot] || 'activity',
              span: w.span || 1,
              className: 'grid-span-' + Math.max(1, Math.min(3, Number(w.span) || 1))
            });
          }
        }
      }
    }
  }

  // Fallback / merge static defaults for uncatalogued slots.
  for (var k1 in WIDGET_PLUGIN_MAP) { if (!pluginMap[k1]) pluginMap[k1] = WIDGET_PLUGIN_MAP[k1]; }
  for (var k2 in WIDGET_NAME_TO_PLUGIN) { if (!nameToPlugin[k2]) nameToPlugin[k2] = WIDGET_NAME_TO_PLUGIN[k2]; }
  for (var k3 in WIDGET_NAME_TO_SLOTID) { if (!nameToSlot[k3]) nameToSlot[k3] = WIDGET_NAME_TO_SLOTID[k3]; }
  for (var s = 0; s < DW_ALL_SLOTS.length; s++) {
    if (slots.indexOf(DW_ALL_SLOTS[s]) === -1) slots.push(DW_ALL_SLOTS[s]);
  }

  return {
    slots: slots,
    descriptors: descriptors,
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
// Once-only guard for the plugin-toggle grid refresh (module init wires
// the bus + storage listeners exactly once — the bus accumulates).
var _dashPluginRefreshWired = false;
var _dashPluginToggledUnsub = null;
var _dashReapplyQueued = false;
(function _loadDwCollapse() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(DW_COLLAPSE_KEY);
      if (raw) _dwCollapsed = JSON.parse(raw) || {};
    }
  } catch (_) {}
  // Default the "Everything else" (secondary) section to EXPANDED on first
  // visit (user request: the section header should be open by default). It
  // used to default to collapsed, which hid the whole secondary grid behind a
  // chevron the reader had no reason to look for.
  //
  // Returning users keep whatever they chose: `_saveDwCollapse` runs only from
  // the section click handlers, so a persisted `secondary: true` is an actual
  // collapse, not leftover defaults. Only a genuinely unset key takes this
  // default — which is why the check is `hasOwnProperty`, not a truthiness
  // test (explicit `false` must survive).
  if (!Object.prototype.hasOwnProperty.call(_dwCollapsed, 'secondary')) {
    _dwCollapsed.secondary = false;
  }
})();
function _saveDwCollapse() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DW_COLLAPSE_KEY, JSON.stringify(_dwCollapsed));
    }
  } catch (_) {}
}

// ── Dashboard widget mini/expanded state persistence ─────────────────────
var DW_WIDGET_STATE_KEY = 'td_dw_widget_mini_state';
var _dwWidgetStates = {};
// Load persisted widget mini-states on init.
(function _loadDwWidgetStates() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(DW_WIDGET_STATE_KEY);
      if (raw) _dwWidgetStates = JSON.parse(raw) || {};
    }
  } catch (_) {}
})();
function _saveDwWidgetStates() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DW_WIDGET_STATE_KEY, JSON.stringify(_dwWidgetStates));
    }
  } catch (_) {}
}

function _registerDashboardProfiles() {
  if (typeof window.WidgetRegistry !== 'object' ||
      typeof window.WidgetRegistry.setProfile !== 'function') return;

  // Scenario 1a: First-Time User (No Trips Logged, No Active Trip)
  // User requests: My Notes AND Today's Tips live in "Everything else",
  // not Focus. User request (2026-08): the Trip Dialer leads the Focus
  // section on EVERY dashboard profile — including the welcome/new-user
  // profile — as the highest-priority slot (its idle state is the launch
  // prompt for the first trip).
  // User request: Celestial Outlook lives in "Everything else" — every profile's
  // Focus grid stays without the celestial-event widget.
  var profile_welcome = ['TripDialer', 'Forecast', 'Inspiration'];

  // Scenario 1b: Trip Active in Progress
  // User requests: Trip Score, Gear Pack AND Trip Insights & Warnings are
  // Active-Trip widgets, not dashboard ones. User request (2026-08): the
  // Trip Dialer IS a dashboard widget again — it leads the Focus section
  // (prep dial while a draft is loaded).
  var profile_active = ['TripDialer', 'Forecast'];

  // Scenario 1c: Past Trips Logged, No Active Trip (Returning User)
  // Trip Dialer leads Focus here too — its idle state is the launch prompt
  // for the next trip (user request 2026-08).
  // User request: My Notes lives in "Everything else", not Focus.
  // LifetimeStats left this list (user request 2026-11): it is a record, not a
  // planning surface, so it renders in "Everything else" on every profile.
  var profile_returning = ['TripDialer', 'Forecast', 'Inspiration'];

  window.WidgetRegistry.setProfile('at-dashboard-welcome', profile_welcome);
  window.WidgetRegistry.setProfile('at-dashboard-returning', profile_returning);
  window.WidgetRegistry.setProfile('at-dashboard-active', profile_active);
}

  // ── Default widget state (product default, user spec) ────────────────
  // The Focus section renders EXPANDED by default; the "Everything else"
  // section renders COLLAPSED (mini) — ALL of them, including Support
  // (user request: every Everything-else widget starts collapsed).
  // Per-widget entries in td_widget_state always win; this default only
  // fills gaps for widgets the user has never toggled. Once the user
  // expands/collapses a widget via its ⋯ menu (or its header, which toggles
  // too), that choice persists and is respected.
  //
  // Focus returns 'expanded', NOT `undefined`, and the difference is the whole
  // point: the caller treats a value as an instruction and `undefined` as "leave
  // the slot alone". Returning `undefined` meant the documented default was
  // never applied to anything — a Focus slot that mounted or re-rendered mini
  // (an async widget re-rendering its own DOM, a slot carried over already
  // collapsed) stayed mini on a first visit, with no user preference involved
  // and nothing driving it back (user report: "elements in focus canvas by
  // default the first time we open the app should be expanded"). A default that
  // is stated but never applied is not a default.
  function _defaultWidgetState(widgetName, inFocus) {
    return inFocus ? 'expanded' : 'mini';
  }

// Helper: true when the slot has a rendered, visible widget card.
// Uses the .widget chrome root as the single source of truth for
// "this isn't just an empty slot — there's actual widget markup here."
function _slotHasVisibleWidget(el) {
  if (!el || el.style.display === 'none') return false;
  var widgetEl = el.querySelector(':scope > .widget');
  if (!widgetEl) return false;
  if (widgetEl.style.display === 'none') return false;
  // Mini (collapsed) widgets ARE visible — setWidgetState keeps the header
  // (.w-h) and hides only the body children, so a compact card remains on
  // screen. They count toward section totals and filter counts; otherwise
  // the no-trips default (everything mini) would report "0" for sections
  // that are visibly full of cards.
  return true;
}

/**
 * Reorder a dashboard widget grid's direct [data-widget] slot children to
 * match the persisted custom order (td_widget_order). Stable: slots not
 * listed in the order keep their current relative order at the end.
 *
 * Exposed on window as _applyWidgetOrderToGrid so the unit test can
 * exercise it without the full arrange pipeline.
 * @param {HTMLElement} grid — #dw-focus-grid or #dw-secondary-grid
 * @param {string[]} order — ordered array of canonical slot IDs
 */
function _applyWidgetOrderToGrid(grid, order) {
  if (!grid || typeof grid.appendChild !== 'function') return;
  if (!order || !Array.isArray(order) || !order.length) return;
  var idxMap = {};
  for (var i = 0; i < order.length; i++) idxMap[order[i]] = i;
  var slots = [];
  var kids = grid.children;
  if (!kids) return;
  for (var j = 0; j < kids.length; j++) {
    var kid = kids[j];
    if (kid && kid.getAttribute && kid.getAttribute('data-widget')) {
      // Only direct children already in this grid get reordered.
      if (kid.parentNode === grid) slots.push(kid);
    }
  }
  slots.sort(function (a, b) {
    var ia = idxMap[a.id] === undefined ? 1e9 : idxMap[a.id];
    var ib = idxMap[b.id] === undefined ? 1e9 : idxMap[b.id];
    return ia - ib;
  });
  // Only re-append when the order actually changed. appendChild() on a node
  // that is already in place still removes and re-inserts it, which cancels
  // and restarts every CSS animation in its subtree: the Inspiration hero's
  // entrance replayed on each arrange pass, so the card visibly flashed while
  // its first idea loaded (user report). A settled grid is left untouched.
  var current = [];
  for (var c = 0; c < kids.length; c++) {
    var currentKid = kids[c];
    if (currentKid && currentKid.getAttribute && currentKid.getAttribute('data-widget') &&
        currentKid.parentNode === grid) {
      current.push(currentKid);
    }
  }
  var settled = current.length === slots.length;
  for (var s = 0; settled && s < slots.length; s++) {
    if (current[s] !== slots[s]) settled = false;
  }
  if (settled) return;
  for (var k = 0; k < slots.length; k++) grid.appendChild(slots[k]);
}

/**
 * Lead "Everything else" with the Inspiration card when it lives there.
 *
 * The scenario order only positions the slots it names; `slot-inspiration` is
 * absent from `DW_SCENARIO_SECONDARY_ORDER` (it is a Focus card on the welcome
 * and returning profiles), so whenever it DOES land in the secondary grid it
 * kept whatever position the DOM/reconcile pass left it in. User request: it
 * is the card that suggests where to go next, so it is important enough to
 * lead that section rather than sit in taxonomy order.
 *
 * Runs AFTER both ordering branches (scenario order and a saved
 * `td_widget_order`), because an explicit drag order would otherwise demote it
 * again. No-op when the slot is absent or already first, so every other
 * profile and every grid without the card are unaffected.
 * @param {HTMLElement} grid — #dw-secondary-grid
 */
function _promoteSecondaryInspiration(grid) {
  if (!grid || typeof grid.insertBefore !== 'function' || typeof grid.querySelector !== 'function') return;
  var slot = null;
  try { slot = grid.querySelector('#slot-inspiration'); } catch (_) { return; }
  if (!slot || slot.parentNode !== grid) return;
  var first = grid.firstElementChild || null;
  if (first === slot) return;
  try { grid.insertBefore(slot, first); } catch (_) { /* best-effort */ }
}

/**
 * B12 — Sync the "all widgets hidden" empty state into the widget zone.
 * Extracted from globalArrangeDashboardWidgets so it is unit-testable and
 * guarded: a missing DOM API (test sandboxes, odd hosts) can never break
 * the arrange flow. When fCount + sCount are both 0 (all plugins disabled
 * + all user-hidden), a friendly 📭 card is appended with a CTA that opens
 * the Widgets panel. When any widget becomes visible again, the card is
 * removed.
 *
 * The CTA is wired via addEventListener (no inline onclick per AGENTS.md
 * no-inline-scripts rule — also immune to build-pipeline \' escaping).
 *
 * Exposed on window as _syncDashboardEmptyState for tests.
 * @param {HTMLElement} zoneEl — #dashboard-widget-zone
 * @param {number} fCount — visible widgets in the focus grid
 * @param {number} sCount — visible widgets in the secondary grid
 */
function _syncDashboardEmptyState(zoneEl, fCount, sCount) {
  if (!zoneEl || typeof zoneEl.querySelector !== 'function') return;
  var existingEmpty = zoneEl.querySelector('#dw-empty-state-msg');
  if (fCount === 0 && sCount === 0) {
    if (!existingEmpty) {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;
      var emptyDiv = document.createElement('div');
      emptyDiv.id = 'dw-empty-state-msg';
      emptyDiv.className = 'dw-empty-state';
      emptyDiv.setAttribute('role', 'status');
      // Resolve the strings at creation time: this node is appended AFTER
      // the i18n walkers run (mount-time applyI18n + bridge's
      // DOMContentLoaded pass), so data-i18n alone would leave English
      // fallback text for non-en locales. Read the dict directly (same
      // shape as applyI18n: dict[key][locale] || dict[key].en). The
      // data-i18n attrs stay so a later globalReapplyI18n (locale toggle)
      // keeps them in sync.
      var locale = detectLocale();
      var emptyDict = (typeof window !== 'undefined' && window.i18nDict) ? window.i18nDict : null;
      var allHiddenText = (emptyDict && emptyDict['dashboard.empty.allHidden'] &&
        (emptyDict['dashboard.empty.allHidden'][locale] || emptyDict['dashboard.empty.allHidden'].en))
        || 'No widgets are visible. Enable widgets in Preferences or the Widgets panel to see them here.';
      var manageText = (emptyDict && emptyDict['dashboard.empty.manage'] &&
        (emptyDict['dashboard.empty.manage'][locale] || emptyDict['dashboard.empty.manage'].en))
        || '⚙ Manage Widgets';
      // B12 CTA migrated to the shared .ul-cta UI-kit spec (_buttons.css) —
      // the old .dw-empty-cta class was dropped by the migration and had no
      // CSS left. Keep .dw-empty-cta as a hook class for the querySelector
      // below and data-dw-empty-cta for wiring/tests (AGENTS.md UI-kit reuse).
      emptyDiv.innerHTML = '<div class="dw-empty-icon">📭</div><p class="dw-empty-text" data-i18n="dashboard.empty.allHidden">' + allHiddenText + '</p><button type="button" class="ul-cta ul-cta--primary dw-empty-cta" data-dw-empty-cta data-i18n="dashboard.empty.manage">' + manageText + '</button>';
      if (typeof zoneEl.appendChild !== 'function') return;
      zoneEl.appendChild(emptyDiv);
      var emptyCta = emptyDiv.querySelector ? emptyDiv.querySelector('.dw-empty-cta') : null;
      if (emptyCta && typeof emptyCta.addEventListener === 'function') {
        emptyCta.addEventListener('click', function () {
          if (typeof window !== 'undefined' && window.globalRightInspector &&
              typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('widgets'); } catch (_) {}
          }
        });
      }
    }
  } else if (existingEmpty && typeof existingEmpty.remove === 'function') {
    existingEmpty.remove();
  }
}

// AT-37 parity (user request): per-section empty states. Shown only when
// THAT section's grid has no visible widget card while the other section
// still has widgets. When BOTH grids are empty the whole-zone 📭 card
// (_syncDashboardEmptyState, with its Manage Widgets CTA) is shown instead
// — three stacked messages would be redundant.
//
// fCount / sCount are the visible-widget counts computed by the caller
// (arrange or filter path) with the shared _slotHasVisibleWidget predicate
// (mini/collapsed cards still count as visible).
function _dwSectionEmptyText(key, fallback) {
  try {
    var dict = (typeof window !== 'undefined' && window.i18nDict) ? window.i18nDict : null;
    var loc = (typeof detectLocale === 'function') ? detectLocale() : 'en';
    if (dict && dict[key] && (dict[key][loc] || dict[key].en)) return dict[key][loc] || dict[key].en;
  } catch (_) {}
  return fallback;
}

// Re-read the visible-widget counts from the DOM and re-sync both section
// counts and the empty-state messages. Ran after paint-first widgets mount
// (td:view-widgets-mounted): at mount time the secondary grid is still empty
// because those cards are queued for the next frame, so the initial count
// read 0 and showed the empty state beside populated cards.
function _refreshDashboardCounts() {
  if (typeof document === 'undefined') return;
  var focusGrid = document.getElementById('dw-focus-grid');
  var secGrid = document.getElementById('dw-secondary-grid');
  if (!focusGrid || !secGrid) return;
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
  try { _syncDashboardEmptyState(document.getElementById('dashboard-widget-zone'), fCount, sCount); } catch (_) { /* best-effort */ }
  try { _syncDashboardSectionEmptyStates(fCount, sCount); } catch (_) { /* best-effort */ }
}

function _syncDashboardSectionEmptyStates(fCount, sCount) {
  if (typeof document === 'undefined') return;
  var bothEmpty = fCount === 0 && sCount === 0;
  var focusEmpty = document.getElementById('dw-focus-empty');
  if (focusEmpty) {
    var focusTxt = (typeof focusEmpty.querySelector === 'function') ? focusEmpty.querySelector('.dw-section-empty-txt') : null;
    if (focusTxt) focusTxt.textContent = _dwSectionEmptyText('dashboard.empty.focus', 'No focus items configured.');
    var focusShown = fCount === 0 && !bothEmpty;
    if (focusShown) {
      focusEmpty.removeAttribute('hidden');
      focusEmpty.setAttribute('aria-hidden', 'false');
    } else {
      focusEmpty.setAttribute('hidden', '');
      focusEmpty.setAttribute('aria-hidden', 'true');
    }
  }
  var secEmpty = document.getElementById('dw-secondary-empty');
  if (secEmpty) {
    var secTxt = (typeof secEmpty.querySelector === 'function') ? secEmpty.querySelector('.dw-section-empty-txt') : null;
    if (secTxt) secTxt.textContent = _dwSectionEmptyText('dashboard.empty.secondary', 'No additional items configured.');
    var secShown = sCount === 0 && !bothEmpty;
    if (secShown) {
      secEmpty.removeAttribute('hidden');
      secEmpty.setAttribute('aria-hidden', 'false');
    } else {
      secEmpty.setAttribute('hidden', '');
      secEmpty.setAttribute('aria-hidden', 'true');
    }
  }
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

  // Reconcile the stable grid with catalogue-defined dashboard surfaces before
  // profiles mount. Newly registered surfaces receive a real slot; a slot
  // without a mount implementation is hidden by the shared registry seam,
  // never left as an empty grid item.
  var dyn = _resolveDynamicWidgetSurfaces();
  try {
    if (typeof window.WidgetRegistry === 'object' &&
        typeof window.WidgetRegistry.reconcileSlots === 'function') {
      window.WidgetRegistry.reconcileSlots(focusGrid, { descriptors: dyn.descriptors });
    }
  } catch (_) { /* best-effort — static slots still arrange */ }

  _registerDashboardProfiles();

  // Re-apply the current profile to the focus grid only (non-profile
  // widgets stay in the secondary grid via mountSlots).
  var profileName = determineDashboardProfile();
  // Return transitions (previousMode set, current dashboard) mount every
  // widget together so the dashboard arrives as ONE right-to-left surface
  // instead of cards appearing one frame at a time. Initial boot keeps the
  // paint-first queue.
  var _dashAsyncWidgets = !(typeof window !== 'undefined' &&
    window.globalShellMode && window.globalShellMode.previousMode &&
    window.globalShellMode.currentMode === 'dashboard');
  if (typeof window.WidgetRegistry === 'object' &&
      typeof window.WidgetRegistry.mountProfile === 'function') {
    // WAM (⋯) is preserved across arrange passes: mountProfile/mountSlots
    // run with skipMounted so already-live widgets keep their DOM (and WAM).
    // The idempotent attach loop below + WAM's self-heal/deferred reapply
    // cover async widget re-renders that wipe innerHTML. (The old blanket
    // detach-reattach caused a visible flash on every redundant arrange.)
    try {
      var focusGridEl = document.getElementById('dw-focus-grid');
      if (focusGridEl) {
        window.WidgetRegistry.mountProfile(
          focusGridEl,
          profileName,
          { locale: detectLocale() },
          { skipMounted: true, async: _dashAsyncWidgets, priority: ['TripDialer', 'Forecast'] }
        );
      }
    } catch (_) { /* best-effort */ }
  }
  var allSlots = dyn.slots;
  var pluginMap = dyn.pluginMap;

  // Read user visibility overrides from WidgetPanel (td_widget_visibility).
  // PR-R3.1: prefer the canonical WidgetPersistence adapter.
  var visOverride = {};
  try {
    if (typeof window !== 'undefined' && window.WidgetPersistence &&
        typeof window.WidgetPersistence.load === 'function') {
      visOverride = window.WidgetPersistence.load();
    } else if (typeof window !== 'undefined' && window.localStorage) {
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

  // User request: Today's Tips (slot-tips) stays in "Everything else" on
  // the welcome profile too — it never joins the Focus grid.
  // User request: Celestial Outlook (slot-celestial-outlook) also lives in "Everything
  // else" — removed from the Focus grid on every profile.
  var DW_SCENARIO_FOCUS_ORDER = {
    'at-dashboard-welcome': ['slot-trip-dialer', 'slot-forecast', 'slot-inspiration'],
    'at-dashboard-active': ['slot-trip-dialer', 'slot-forecast'],
    'at-dashboard-returning': ['slot-trip-dialer', 'slot-forecast', 'slot-inspiration']
  };

  // EVERYTHING ELSE, IN PRIORITY ORDER — and the ROUTE leads it before a trip
  // exists (user request 2026-11-30: "Route widget should be higher priority
  // than right now … when the user still hasn't started the trip yet"). Before
  // departure the route is the decision every other planning card follows
  // (weather along it, the pack for it, the mileage estimate), so it sits first
  // in the planning section instead of behind notes and the calendar.
  var DW_SCENARIO_SECONDARY_ORDER = {
    'at-dashboard-welcome': [
      'slot-saved-routes', 'slot-notes', 'slot-stats', 'slot-calendar',
      'slot-gear-closet', 'slot-skyline', 'slot-achievements',
      'slot-lunar-phase', 'slot-tips', 'slot-celestial-outlook', 'slot-support', 'slot-sponsor'
    ],
    'at-dashboard-active': [
      'slot-gear-closet', 'slot-map', 'slot-calendar', 'slot-stats',
      'slot-skyline', 'slot-celestial-outlook', 'slot-hydration',
      'slot-saved-routes', 'slot-tips', 'slot-notes', 'slot-support', 'slot-sponsor', 'slot-achievements'
    ],
    'at-dashboard-returning': [
      'slot-notes', 'slot-stats',
      'slot-history', 'slot-calendar', 'slot-saved-routes', 'slot-gear-closet', 'slot-achievements',
      'slot-skyline', 'slot-lunar-phase', 'slot-tips', 'slot-celestial-outlook', 'slot-support', 'slot-sponsor', 'slot-map'
    ]
  };

  // Slots that are OFF unless the user turns them on (Customize writes
  // td_widget_visibility[slot] = true, which is checked ABOVE this list, so an
  // explicit choice always wins). Support the App joins them on every profile
  // (user request): it is a donation card, not a planning surface, and it was
  // sitting in the default dashboard. It stays available in Customize.
  // Gear Closet joins them (user request: "hide by default for new users"):
  // on a fresh dashboard it was one more card competing with the trip-dialer /
  // forecast focus, and nothing in it is actionable before a pack exists. It
  // is still listed in Customize, and the explicit override above wins — a
  // reader who already turned it on keeps it.
  // Today's Tips joins them too (user request: "hide widget by default"): the
  // tip rotation is onboarding copy, not a planning surface, and a fresh
  // dashboard should not spend a card on it. Still listed in Customize, and an
  // explicit override wins for a reader who already turned it on.
  var DW_SCENARIO_HIDDEN_SLOTS = {
    'at-dashboard-welcome': [
      'slot-history', 'slot-stats', 'slot-gear-closet', 'slot-tips', 'slot-support'
    ],
    'at-dashboard-active': [
      'slot-history', 'slot-inspiration', 'slot-gear-closet', 'slot-tips', 'slot-support'
    ],
    'at-dashboard-returning': [
      'slot-gear-closet', 'slot-tips', 'slot-support'
    ]
  };

  var scenarioHidden = DW_SCENARIO_HIDDEN_SLOTS[profileName] || [];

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
      if (el.style) el.style.display = 'none';
    } else if (visOverride[id] === false) {
      if (el.style) el.style.display = 'none';
    } else if (visOverride[id] === true) {
      if (el.style) el.style.display = '';
    } else if (scenarioHidden.indexOf(id) !== -1) {
      if (el.style) el.style.display = 'none';
    } else {
      if (el.style) el.style.display = '';
    }
  });

  // Mount non-profile widgets that were cleared by mountProfile and moved
  // to the secondary grid. This runs AFTER the visibility loop so widgets
  // that the plugin system or user hid (display:none) are still correct.
  try {
    if (typeof window.WidgetRegistry === 'object' &&
        typeof window.WidgetRegistry.mountSlots === 'function') {
      window.WidgetRegistry.mountSlots(secGrid, { locale: detectLocale() }, { skipMounted: true, async: _dashAsyncWidgets });
    }
  } catch (_) { /* best-effort */ }

  // Hide missing/unavailable direct slots after all mounts. This final pass
  // is important because a missing slot has no widget chrome but is still a
  // CSS-grid item; the reconciler turns it into a zero-layout display:none
  // item while retaining it for lazy registration/plugin re-enable.
  try {
    if (typeof window.WidgetRegistry === 'object' &&
        typeof window.WidgetRegistry.reconcileSlots === 'function') {
      window.WidgetRegistry.reconcileSlots(focusGrid, { visibility: visOverride, restoreUnavailable: false });
      window.WidgetRegistry.reconcileSlots(secGrid, { visibility: visOverride, restoreUnavailable: false });
    }
  } catch (_) { /* best-effort */ }

  // ── Apply the persisted custom display order (td_widget_order) ──
  // Sort the slots within each grid by the user's order from the
  // Customize dashboard popover. Best-effort: an absent order (default
  // catalogue priority), a missing adapter, or a mock DOM without
  // appendChild are all no-ops.
  try {
    var orderList = null;
    if (typeof window !== 'undefined' && window.WidgetPersistence &&
        typeof window.WidgetPersistence.loadOrder === 'function') {
      orderList = window.WidgetPersistence.loadOrder();
    } else if (typeof window !== 'undefined' && window.localStorage) {
      var orderRaw = window.localStorage.getItem('td_widget_order');
      if (orderRaw) {
        try { orderList = JSON.parse(orderRaw); } catch (_) { orderList = null; }
      }
    }
    if (Array.isArray(orderList) && orderList.length) {
      _applyWidgetOrderToGrid(focusGrid, orderList);
      _applyWidgetOrderToGrid(secGrid, orderList);
    } else {
      // Default scenario order per matrix
      if (DW_SCENARIO_FOCUS_ORDER[profileName]) {
        _applyWidgetOrderToGrid(focusGrid, DW_SCENARIO_FOCUS_ORDER[profileName]);
      }
      if (DW_SCENARIO_SECONDARY_ORDER[profileName]) {
        _applyWidgetOrderToGrid(secGrid, DW_SCENARIO_SECONDARY_ORDER[profileName]);
      }
    }
  } catch (_) { /* best-effort — never block arrange */ }

  // User request: Inspiration leads "Everything else" whenever it is available
  // in that section. Applied after the ordering block (both branches) so the
  // card outranks taxonomy order AND a saved drag order; a profile that keeps
  // it in Focus, or a grid that does not contain it, is untouched.
  _promoteSecondaryInspiration(secGrid);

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
  // The secondary section stays visible when empty — the per-section
  // empty-state message (synced below) replaces the old whole-section
  // hide (dw-section-empty class removed in AT-37 parity).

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

  // ── Per-section widget expand/collapse ──
  // Persistence key matches WidgetActionMenu (td_widget_state) so the
  // section-level collapse/expand survives reloads.
  var DW_WIDGET_STATE_KEY = 'td_widget_state';
  function dwReadWidgetState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(DW_WIDGET_STATE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) { return {}; }
  }
  function dwWriteWidgetState(state) {
    try { window.localStorage.setItem(DW_WIDGET_STATE_KEY, JSON.stringify(state || {})); } catch (_) {}
  }

  var secTools = document.querySelectorAll('.dw-sec-tools');
  secTools.forEach(function (tools) {
    tools.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-dw-sec-action]') : null;
      if (!btn) return;
      e.stopPropagation();
      var head = tools.closest('.dw-section-head');
      if (!head) return;
      var gridId = head.id.replace('-head', '-grid');
      var grid = document.getElementById(gridId);
      if (!grid) return;
      var action = btn.getAttribute('data-dw-sec-action');
      var newState = action === 'collapse' ? 'mini' : 'expanded';
      var widgets = grid.querySelectorAll('[data-widget]');
      var state = dwReadWidgetState();
      widgets.forEach(function (w) {
        var widgetName = w.getAttribute('data-widget');
        if (widgetName) state[widgetName] = newState;
        // Collapse/expand through the canonical WidgetRegistry seam so the
        // mini/expanded state is mirrored on the .widget wrapper + persisted
        // (td_widget_state) exactly like the per-widget ⋯ menu. The bare
        // .collapsed class has no visual effect on widget slots.
        if (typeof window !== 'undefined' && window.WidgetRegistry &&
            typeof window.WidgetRegistry.setWidgetState === 'function') {
          window.WidgetRegistry.setWidgetState(w, newState);
        } else {
          w.classList.toggle('collapsed', newState === 'mini');
        }
      });
      dwWriteWidgetState(state);
    });
  });

  // B12: Show empty state when all widgets are hidden
  // (all plugins disabled + all user-hidden).
  // Guarded so a missing DOM API (test sandboxes, odd hosts) can never
  // break the arrange flow — the empty state is best-effort chrome.
  try {
    _syncDashboardEmptyState(document.getElementById('dashboard-widget-zone'), fCount, sCount);
  } catch (_) { /* best-effort — never block arrange */ }
  // AT-37 parity: per-section empty states (Focus / Everything else).
  try { _syncDashboardSectionEmptyStates(fCount, sCount); } catch (_) { /* best-effort */ }
  // Paint-first widgets mount on the next frame — re-count when they land so
  // the counts and empty states never stay at the pre-mount "0".
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !document.__dwWidgetsMountedWired) {
    document.__dwWidgetsMountedWired = true;
    document.addEventListener('td:view-widgets-mounted', function () {
      try { _refreshDashboardCounts(); } catch (_) { /* best-effort */ }
    });
  }
  // Apply persisted collapse state (after widgets are arranged).
  // P5.13 — also sync aria-expanded to the visual state. Without this,
  // the template's default aria-expanded="true" + P5.13's .collapsed class
  // would announce "expanded" to screen readers while the widgets are
  // visually hidden. The click handler keeps aria-expanded in sync on
  // toggle, so only the FIRST-LOAD path needs the explicit sync.
  var focusWrap = document.getElementById('dw-focus-wrap');
  if (_dwCollapsed.focus && focusWrap) {
    focusWrap.classList.add('collapsed');
    focusWrap.setAttribute('aria-expanded', 'false');
  }
  // secWrap mirrors focusWrap (dw-secondary-wrap). It must be DECLARED before
  // use: while it was referenced but never declared, the `&& secWrap` below
  // evaluated an undeclared identifier on every arrange, threw a
  // ReferenceError, and aborted the function BEFORE the WAM ⋯ attach loop
  // further down — leaving every dashboard widget without its action menu.
  var secWrap = document.getElementById('dw-secondary-wrap');
  if (_dwCollapsed.secondary && secWrap) {
    secWrap.classList.add('collapsed');
    secWrap.setAttribute('aria-expanded', 'false');
  }



  // ── Widget click → Full panel wiring ──────────────────────────
  // After mounting, attach one delegated click handler on each widget grid
  // so clicking a widget card (not its interactive children) opens its
  // "Full" version in the right inspector panel.
  _wireWidgetFullPanelClicks();

  // ── Re-attach ⋯ action menu to each widget slot ────────────────
  // Must run AFTER all mounts so slots have innerHTML. The defensive
  // detach above cleared any stale WAM, and mountProfile/mountSlots
  // re-populated slot.innerHTML. This re-attach loop replaces the one
  // that was in globalMountDashboardView (which ran BEFORE widgets were
  // mounted, injecting into empty slots that mountProfile immediately
  // wiped). Lives here so WAM survives standalone calls too.
  if (typeof window.widgetActionMenu === 'object' &&
      typeof window.widgetActionMenu.attach === 'function') {
    var menuSlots = document.querySelectorAll('#dw-focus-grid [data-widget], #dw-secondary-grid [data-widget]');
    for (var mi = 0; mi < menuSlots.length; mi++) {
      var ms = menuSlots[mi];
      if (ms.style.display === 'none') continue;
      var widgetName = ms.getAttribute('data-widget');
      if (widgetName) {
        // Reuse dyn from the visibility loop above (same _resolveDynamicWidgetSurfaces call)
        var pluginId = dyn.nameToPlugin[widgetName] || WIDGET_NAME_TO_PLUGIN[widgetName] || null;
        var slotId = ms.id || dyn.nameToSlot[widgetName] || WIDGET_NAME_TO_SLOTID[widgetName] || null;
        window.widgetActionMenu.attach(ms, widgetName, pluginId, slotId);
      }
    }
  }

  // ── Deferred widget-state re-apply ──────────────────────────
  // Async widgets (Forecast, Inspiration, etc.) re-render
  // their DOM via cachedRpc().then(...) AFTER the initial mount, which
  // wipes the data-widget-state-hidden attributes AND the WAM ⋯ menu
  // (both set by the attach loop above). Re-apply persisted mini state
  // + re-attach WAM after async renders have settled.
  //
  // Two-pass: first at 500ms catches most async renders; second at
  // 1500ms catches stragglers on slow connections.
  var _reapplyMiniState = function () {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var raw = window.localStorage.getItem('td_widget_state');
      var state = {};
      if (raw) {
        try { state = JSON.parse(raw); } catch (_) { state = {}; }
      }
      if (!state || typeof state !== 'object') state = {};
    var allSlots = document.querySelectorAll('#dw-focus-grid [data-widget], #dw-secondary-grid [data-widget]');
    // Hoisted once: the default widget state depends on which grid each
    // slot currently lives in (Focus = expanded, Everything else = mini).
    var focusGridEl = document.getElementById('dw-focus-grid');
    for (var ri = 0; ri < allSlots.length; ri++) {
        var rs = allSlots[ri];
        var rn = rs.getAttribute('data-widget');
        if (!rn || !rs.isConnected || rs.style.display === 'none') continue;

        // ── Mini-state re-apply ──────────────────────────
        // Persisted per-widget entries (td_widget_state) always win. In the
        // welcome (no trips) profile, untouched widgets fall back to the
        // product default: mini for everything in "Everything else"
        // (including Support — user request).
        // The profile is re-read fresh (not the arrange-time closure) so a
        // deferred pass can never collapse widgets on a dashboard that has
        // since gained an active trip.
        // The WidgetRegistry gate guards ONLY the mini-state block — the
        // WAM re-attach below must stay independent (AT parity) so async
        // renders can never permanently wipe the ⋯ menu when WidgetRegistry
        // happens to be unavailable at re-apply time.
        if (typeof window.WidgetRegistry === 'object' &&
            typeof window.WidgetRegistry.setWidgetState === 'function') {
          // Desired state, BOTH DIRECTIONS. A persisted entry is the user's own
          // answer and wins either way; the product default (Focus expanded,
          // "Everything else" collapsed) only fills a slot the user never
          // touched. Section membership comes from the LIVE grid placement
          // (arrange already moved each slot into its final grid before this
          // re-applies state), so the default adapts to every profile.
          var desired = Object.prototype.hasOwnProperty.call(state, rn) &&
            (state[rn] === 'mini' || state[rn] === 'expanded')
            ? state[rn]
            : _defaultWidgetState(rn, rs.parentNode === focusGridEl);

          // Only a real disagreement is applied: writing the state back on
          // every pass would fight the slot's MutationObserver re-assert
          // (WidgetRegistry re-collapses a mini slot whose children are
          // replaced) and the async widget re-renders.
          var wrapper = rs.querySelector(':scope > .widget');
          var currentState = (wrapper && wrapper.getAttribute('data-widget-state')) ||
            rs.getAttribute('data-widget-state');
          var isMiniNow = currentState === 'mini' ||
            !!(wrapper && wrapper.classList && wrapper.classList.contains('widget-mini'));

          // The EXPANDED half is what was missing: a user who expanded a
          // widget that "Everything else" collapses by default had
          // td_widget_state[rn] === 'expanded' honoured nowhere — this pass
          // only ever collapsed — so the next reload (or the very next async
          // re-render, which re-mounts the slot at its default) put it back to
          // mini. That is the reported "we are not saving the expanded state".
          if (desired === 'mini' && !isMiniNow) {
            rs.removeAttribute('data-widget-state');
            window.WidgetRegistry.setWidgetState(rs, 'mini');
          } else if (desired === 'expanded' && isMiniNow) {
            window.WidgetRegistry.setWidgetState(rs, 'expanded');
          }
        }

        // ── WAM re-attach (async renders wipe the ⋯ menu) ─
        // Independent of the WidgetRegistry gate above (AT parity): whether
        // or not the registry was available, async renders still wiped the
        // trigger, so re-attach whenever the ⋯ is missing.
        if (!rs.querySelector('.wam-trigger') &&
            typeof window.widgetActionMenu === 'object' &&
            typeof window.widgetActionMenu.attach === 'function') {
          rs.removeAttribute('data-wam-wired');
          var pid = (rs.id && WIDGET_PLUGIN_MAP[rs.id]) || WIDGET_NAME_TO_PLUGIN[rn] || null;
          window.widgetActionMenu.attach(rs, rn, pid, rs.id || null);
        }
      }
    } catch (_) { /* best-effort */ }
  };
  // Run once synchronously so the initial paint is already compact
  // (async widgets re-render after this; the deferred passes re-apply).
  try { _reapplyMiniState(); } catch (_) { /* best-effort */ }
  setTimeout(_reapplyMiniState, 500);
  setTimeout(_reapplyMiniState, 1500);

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
      var interactive = target.closest ? target.closest('button, input, label, a, select, textarea, [class*=btn], [class*=cta], [class*=checkbox], .wam-menu') : null;
      if (interactive) return;

      var widgetName = slot.getAttribute('data-widget');
      if (!widgetName) return;

      // Open the Full panel (best-effort). Celestial Outlook passes the
      // currently-shown event so the full panel can highlight it.
      try {
        var selProps = {};
        if (widgetName === 'CelestialOutlook' && slot._neEvents && slot._neEvents.length) {
          selProps = { selected: slot._neEvents[slot._neRotationIndex % slot._neEvents.length].name };
        }
        globalOpenWidgetFullPanel(widgetName, selProps);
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
 * @param {string} widgetName — the data-widget name (e.g. "Forecast", "Achievements")
 * @returns {boolean} — true if a panel was opened
 */
/* The widgets whose "full view" is a DEDICATED INSPECTOR PANEL rather than a
 * `<Name>Full` variant. Module scope, and ONE owner: both the opener (step 1 of
 * `globalOpenWidgetFullPanel`) and the predicate above resolve through it, so
 * the two cannot disagree about where a widget's full view lives — which is
 * exactly how the expand button went missing on two of these.
 *
 * 'Forecast' is deliberately NOT mapped — clicking the Forecast widget opens the
 * dedicated ForecastFull variant (step 2) instead of the generic weather panel.
 */
var PANEL_MAP = {
  'Weather': 'weather',
  'GearCloset': 'gear-closet',
  'Map': 'map',
  'DashboardMap': 'map',
  'SavedRoutes': 'saved-routes',
  'LunarPhase': 'lunar',
  'Skyline': 'skytime',
  'TripHistory': 'trip-history',
  'LifetimeStats': 'stats',
  'Achievements': 'achievements',
  // The Celestial Outlook card's full view is CelestialOutlookPanel, registered
  // as the `celestial` inspector panel (index-shell.html). It had no mapping, so
  // the ⛶ resolved through neither step and the card never offered one.
  'CelestialOutlook': 'celestial',
  // The radar strip's Favourites cell and the dashboard advisor's "add a
  // favourite" CTA both open by widget name; without an entry the lookup fell
  // through to a `FavouritesFull` widget that does not exist, so the tap did
  // nothing. The rail panel IS that full view.
  'Favourites': 'favourites',
  // The Inspiration card's expand opened InspirationFull, whose body is a
  // curated placeholder list (Chamonix, Yosemite, …) whenever the user has no
  // saved places. The card exists to configure WHICH sources feed it, so its
  // full view is the insp-cfg panel (user request).
  'Inspiration': 'inspiration-config',
  // The Calendar card's ⛶ resolved through step 2 to `CalendarFull`, the
  // widget's expanded CARD — a list of trips — while the calendar itself (the
  // month grid, week view and agenda that ARE the full view) lives in this
  // panel. The dashboards's ✕-to-close reader pressed ⛶ and got a bigger copy
  // of the card beside it instead of the calendar (user report: the maximised
  // panel should show the calendar).
  'Calendar': 'calendar',
};

/**
 * Does this widget have a Full variant that opens in the right panel?
 *
 * THE PREDICATE `globalOpenWidgetFullPanel` already answers by side effect, so
 * asking it a question meant firing an open. This is the same resolution
 * REPEATED as a pure question, over the SAME three steps that function resolves:
 *
 *   1. a dedicated inspector panel named by `PANEL_MAP` and REGISTERED,
 *   2. WidgetRegistry has meta + a mountable widget named `<Name>Full`,
 *   3. a legacy `window.mount<Name>Full` function exists.
 *
 * Step 1 was once excluded here — the reasoning being that those widgets open a
 * panel which is not their `<Name>Full` variant, so the button would promise one
 * thing and deliver another. That read the button's promise as "the Full widget"
 * when it is "this widget's full view", and the panel IS that view: it is what
 * the widget's own body click opens. The exclusion's one real job was to stop a
 * button appearing for a view that cannot open, and asking whether the panel is
 * REGISTERED does that job directly.
 *
 * The consumer is the widget header's expand button, which is rendered only
 * when this returns true, so a widget with no resolvable full view never gets a
 * dead affordance. Kept next to `globalOpenWidgetFullPanel` on purpose: the two
 * must agree about what "full" means, so they live in one file and resolve
 * through one `PANEL_MAP`.
 *
 * @param {string} widgetName
 * @returns {boolean}
 */
function globalHasWidgetFullPanel(widgetName) {
  if (!widgetName || typeof window === 'undefined') return false;
  /* Step 1 — a DEDICATED INSPECTOR PANEL is a full view too.

     This used to be excluded, on the reasoning that those widgets "open a
     dedicated inspector panel that is not their Full variant" and several
     already own a rail entry that opens the same panel — so the expand button
     would have promised the Full widget and delivered something else. The
     second half of that sentence was the mistake: the button's promise is
     "open this widget's full view", and the panel IS that view — it is what the
     widget's own body click already opens, with the same title and the same
     content. Withholding the button meant Trip History and Celestial Outlook
     offered a way into their full view from the card BODY while the affordance
     every other widget shows for the same action was missing (user report:
     "Trip history widget is missing [⛶] … same with the Celestial outlook
     widget").

     The question asked here is whether the panel is REGISTERED, not whether the
     map names it: a declared id whose panel module never mounted would be a
     dead button, which is the failure the original exclusion was right to
     avoid. */
  var mappedPanel = PANEL_MAP[widgetName];
  if (mappedPanel && window.globalRightInspector &&
      typeof window.globalRightInspector.getPanel === 'function') {
    try { if (window.globalRightInspector.getPanel(mappedPanel)) return true; } catch (_) { /* fall through */ }
  }
  // Step 2 — registry Full variant.
  var fullName = widgetName + 'Full';
  try {
    if (window.WidgetRegistry &&
        typeof window.WidgetRegistry.hasMeta === 'function' &&
        window.WidgetRegistry.hasMeta(fullName)) {
      var fullWidget = window.WidgetRegistry.get(fullName);
      if (fullWidget && typeof fullWidget.mount === 'function') return true;
    }
  } catch (_) { /* fall through to step 3 */ }
  // Step 3 — legacy convention mount function.
  try {
    if (typeof window['mount' + fullName] === 'function') return true;
  } catch (_) { /* no */ }
  return false;
}

function globalOpenWidgetFullPanel(widgetName, extraProps) {
  if (!widgetName || typeof window === 'undefined') return false;
  extraProps = extraProps || {};

  // Surface context (user request): the full panel must respect the surface
  // it was opened from. On the Active Trip canvas (shell mode 'deployed')
  // the Trip Dialer full panel is the mission/readiness inspector; the
  // dashboard gets the app-level logic hub. Previously hardcoded to
  // 'dashboard', so opening the panel from the AT canvas showed dashboard
  // logic in the right panel (user report: "if we are in the active trip we
  // only should show active trip related tabs and content").
  var shellMode = '';
  try {
    shellMode = (window.globalShellMode && window.globalShellMode.currentMode) || '';
  } catch (_) {}
  var surfaceProp = shellMode === 'deployed' ? 'active' : 'dashboard';
  // Trip Dialer NEVER opens its right panel from the trail (user request
  // 2026-12-06: "never show the trip dialer right panel if we are in the active
  // trip"). The canvas card's tap used to reach it with `surface: 'active'`
  // (user request 2026-11-29) — but the Active Trip view already states the trip
  // in full beside the card, so the sheet was a second, native-looking copy of
  // the same trip on the same screen. The PHONE COMPANION refuses it too: that
  // shell is the field card, not a planning surface. InspectorSlot.mountPanel
  // refuses the same ids as a backstop, so no other caller can reopen it.
  if (widgetName === 'TripDialer' && (shellMode === 'deployed' || shellMode === 'field')) return false;

  // ── Step 1: known dedicated inspector panels ────────────────
  var panelId = PANEL_MAP[widgetName];
  if (panelId && window.globalRightInspector &&
      typeof window.globalRightInspector.mountPanel === 'function') {
    var registered = window.globalRightInspector.getPanel(panelId);
    if (registered) {
      // `expand` states what the request IS: a full view. A panel whose sheet
      // opens on a condensed digest (Calendar) reveals its full sheet with it;
      // panels without such a mode ignore the prop and are unchanged.
      return window.globalRightInspector.mountPanel(panelId, Object.assign({ surface: surfaceProp, expand: true }, extraProps));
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
      return window.globalRightInspector.mountPanel(fullName, Object.assign({ surface: surfaceProp }, extraProps));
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
    return window.globalRightInspector.mountPanel(fullName, Object.assign({ surface: surfaceProp }, extraProps));
  }

  return false;
}

if (typeof window !== 'undefined') {
  window.globalOpenWidgetFullPanel = globalOpenWidgetFullPanel;
  window.globalHasWidgetFullPanel = globalHasWidgetFullPanel;
  // B12 test hook — empty-state sync is exposed so the test suite can
  // exercise the fCount===0 && sCount===0 branch directly.
  window._syncDashboardEmptyState = _syncDashboardEmptyState;
  // AT-37 test hook — per-section empty-state sync (Focus / Everything
  // else) exposed for the same reason.
  window._syncDashboardSectionEmptyStates = _syncDashboardSectionEmptyStates;
  // Re-count hook — run after paint-first widgets mount (async queue drain).
  window._refreshDashboardCounts = _refreshDashboardCounts;
  // PR: custom widget order — test hook for the grid reorder helper.
  window._applyWidgetOrderToGrid = _applyWidgetOrderToGrid;
  window._promoteSecondaryInspiration = _promoteSecondaryInspiration;
  // Exposed for tests: dashboard default widget state (Focus expanded,
  // Everything else mini, including Support) — user spec, see
  // _defaultWidgetState above.
  window._defaultWidgetState = _defaultWidgetState;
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
  // A draft is offered for resume only when it is a CREATED trip (user report:
  // the hero's ⋯ menu offered "Resume draft" for a form the user had merely
  // looked at). The predicate lives with the marker — the created-trip contract
  // in js/views/trip-designer/draft.mjs. The storage read below stays as the
  // pre-module fallback and applies the same `created` / legacy-`savedAt` test.
  function hasDraft() {
    try {
      if (typeof window.tdReadCreatedDraft === 'function') return !!window.tdReadCreatedDraft();
      return isCreatedDraft(readRawDraft());
    } catch (_) { return false; }
  }
  function readRawDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }
  // The created-trip predicate. The designer's own seam when it is loaded, else
  // the same rule inline — the marker, or a legacy blob the deployed writer
  // stamped with `savedAt` (draft.mjs holds the full contract and the migration
  // note; this fallback exists because the dashboard can be the first surface on
  // screen, before the designer's includes have evaluated).
  function isCreatedDraft(d) {
    if (!d || typeof d !== 'object') return false;
    try {
      if (typeof window.tdDraftIsCreated === 'function') return !!window.tdDraftIsCreated(d);
    } catch (_) { /* fall through to the local rule */ }
    return d.created === true || (d.created === undefined && typeof d.savedAt === 'string');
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
})();// Dashboard canvas head removed — no standalone title row.

// Layout: [ chip ] [ rail: All · category pills ] [ ⚙ Customize ] — the chip
// reveals the FILTER ROW only; Customize sits outside the rail and is
// therefore always visible, collapsed or not.
// The bar has an id of its OWN (canvas-filters-bar is shared with the Active
// Trip canvas): every collapse helper below resolves this bar by id, so the
// dashboard can never toggle the trip canvas' bar and vice versa.
var CANVAS_FILTERS_BAR_TEMPLATE = '<div class="canvas-filters-bar" id="dashboard-filters-bar">'
  // Collapsed display: the chip is the ONLY always-visible control and it owns
  // the rail to its right. The rail is hidden by DEFAULT in CSS (the base
  // .canvas-filters-rail rule) — expanded is the opt-in state — so a page with
  // no JS, no storage, or private-mode storage renders collapsed instead of
  // flashing the whole rail and then snapping shut. Nothing is hidden from AT:
  // the chip carries aria-expanded + aria-controls for the rail, Escape and a
  // click outside collapse it, and the chip's .cat-count keeps reading out how
  // many widgets the ACTIVE filter is showing (synced by
  // globalUpdateCanvasTools) so a collapsed bar never hides a live filter.
  + '<span class="canvas-filters">'
  + '<button type="button" class="canvas-filters-ctrl" id="dashboard-filters-ctrl" aria-expanded="false" aria-controls="dw-cat-pills-wrap">'
  + '<span class="ctrl-ico" aria-hidden="true">◂</span>'
  + '<span data-i18n="dashboard.canvas.filter.label">Filters</span>'
  + '<span class="cat-count" id="dashboard-filters-count">0</span>'
  + '</button>'
  + '</span>'
  // Customize pill (was in CANVAS_HEAD_TEMPLATE before P5.10). The
  // wrapper retains id="dashboard-canvas-tools" so the canonical
  // globalUpdateCanvasTools() ID-query + the 6 DashboardView.tests.js
  // assertions on that ID stay green untouched.
  + '<div class="canvas-tools" id="dashboard-canvas-tools">'
  // The rail: the All pill + #dw-cat-pills (filled by globalUpdateCanvasTools).
  // It deliberately lives INSIDE #dashboard-canvas-tools — the delegated pill
  // handler and the tests both query pills through that id, and keeping the
  // rail a child of the bar's tool row is what puts it to the right of the chip.
  + '<span class="canvas-filters-rail" id="dw-cat-pills-wrap">'
  // The All pill shows a literal label + its count. data-i18n lives on the
  // inner label span (NOT the button) so the i18n walker's textContent write
  // never wipes the .cat-count sibling (user request: pill labeled All).
  + '<button type="button" class="pill on" data-filter="all" aria-pressed="true">'
  + '<span data-i18n="dashboard.canvas.filter.all">All</span> <span class="cat-count">0</span>'
  + '</button>'
  + '<span id="dw-cat-pills"></span>'
  + '</span>'
  // Customize stays OUT of the rail (user decision, after trying it inside):
  // it is an ACTION, not a filter, and it was unreachable the moment the chip
  // collapsed the row. It never changes the active filter — the delegated pill
  // handler resolves `.pill[data-filter]` — and its contract is untouched: the
  // standard .ul-cta (UI-kit), id="dashboard-btn-customize" for
  // globalUpdateCanvasTools() + the DashboardView.tests.js assertions, and only
  // bar-spacing CSS in DashboardView.html (.canvas-tools .ul-cta).
  + '<button type="button" class="canvas-tools-customize" id="dashboard-btn-customize" aria-label="Customize dashboard widgets" data-i18n-aria-label="dashboard.canvas.customize" title="Customize dashboard widgets" data-i18n-title="dashboard.canvas.customize" aria-haspopup="true" aria-expanded="false">'
+ '<span class="canvas-tools-customize-dots" aria-hidden="true"><span></span><span></span><span></span></span>'
+ '</button>'
  + '</div>'
  + '</div>';

// ── Collapsed filter bar ──────────────────────────────────────────────────
// One owner: the chip (#dashboard-filters-ctrl) toggles ONE rail
// (#dw-cat-pills-wrap). State is the storage flag — the DOM classes are a
// render of it, never a second source of truth:
//   - collapsed is the default (missing key, private mode, read throw)
//   - _dwInitFiltersBar re-asserts it on every canvas rebuild, because the
//     arrange pass replaces the bar element
//   - the chip's count (.cat-count) is written by globalUpdateCanvasTools, the
//     same pass that owns the pills, so a collapsed bar still shows how many
//     widgets the active filter is showing
// The rail is never detached — aria-controls/aria-expanded describe it, so
// assistive tech can always reach the pills without expanding first.
var DASHBOARD_FILTERS_BAR_ID = 'dashboard-filters-bar';
var DASHBOARD_FILTERS_EXPANDED_KEY = 'td_filtersBarExpanded';

// Resolve the bar by ID, not by the shared .canvas-filters-bar class: the
// Active Trip canvas renders a bar with the same class, and a class lookup
// would let this view's chip toggle that view's rail.
function _dwFiltersBarEl() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  return document.getElementById(DASHBOARD_FILTERS_BAR_ID);
}

function _dwFiltersCollapsed() {
  if (typeof window === 'undefined') return true;
  try {
    var v = window.localStorage && window.localStorage.getItem(DASHBOARD_FILTERS_EXPANDED_KEY);
    return v !== 'true';
  } catch (_) {
    return true;
  }
}

function _dwSetFiltersBarExpanded(expanded) {
  var next = expanded === true;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Write only on a real change — the arrange pass re-asserts this on
      // every rebuild and a per-pass localStorage write is pure churn.
      var stored = next ? 'true' : 'false';
      if (window.localStorage.getItem(DASHBOARD_FILTERS_EXPANDED_KEY) !== stored) {
        window.localStorage.setItem(DASHBOARD_FILTERS_EXPANDED_KEY, stored);
      }
    }
  } catch (_) { /* private mode / read-only storage — state stays in-memory */ }
  var bar = _dwFiltersBarEl();
  if (bar && bar.classList) {
    bar.classList.toggle('canvas-filters-bar--collapsed', !next);
    bar.classList.toggle('canvas-filters-bar--expanded', next);
  }
  if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    var ctrl = document.getElementById('dashboard-filters-ctrl');
    if (ctrl && typeof ctrl.setAttribute === 'function') ctrl.setAttribute('aria-expanded', next ? 'true' : 'false');
  }
}

// One Escape + one outside-click listener per document, not per mount: both
// re-resolve the bar and chip by id on every call, so a canvas rebuild is
// handled without stacking a listener on each arrange pass.
var _dwFiltersEscapeHandler = null;
var _dwFiltersOutsideHandler = null;

function _dwInitFiltersBar() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  var bar = _dwFiltersBarEl();
  if (!bar) return;
  var ctrl = document.getElementById('dashboard-filters-ctrl');
  if (!ctrl || typeof ctrl.addEventListener !== 'function') return;

  // Re-assert the stored preference BEFORE the once-per-element early return:
  // the arrange pass has just replaced the bar, so the classes have to be
  // reapplied even though the listeners below are already bound.
  _dwSetFiltersBarExpanded(!_dwFiltersCollapsed());

  if (bar.dataset && bar.dataset.dwFiltersWired === 'true') return;
  if (bar.dataset) bar.dataset.dwFiltersWired = 'true';

  ctrl.addEventListener('click', function () {
    _dwSetFiltersBarExpanded(!(bar.classList && bar.classList.contains('canvas-filters-bar--expanded')));
  });

  if (typeof document.addEventListener !== 'function') return;
  if (!_dwFiltersEscapeHandler) {
    // Escape collapses and hands focus back to the chip, so a keyboard user
    // never ends up focused on a hidden pill.
    _dwFiltersEscapeHandler = function (e) {
      if (!e || e.key !== 'Escape') return;
      var b = _dwFiltersBarEl();
      if (!b || !b.classList || !b.classList.contains('canvas-filters-bar--expanded')) return;
      _dwSetFiltersBarExpanded(false);
      var c = document.getElementById('dashboard-filters-ctrl');
      if (c && typeof c.focus === 'function') c.focus();
    };
    document.addEventListener('keydown', _dwFiltersEscapeHandler, true);
  }
  if (!_dwFiltersOutsideHandler) {
    // Clicking anywhere outside the bar collapses it. Deliberately NOT a blur
    // handler on the chip: the rail's pills are focusable siblings, so blur
    // fires the moment a user clicks a pill to pick a filter.
    _dwFiltersOutsideHandler = function (e) {
      var b = _dwFiltersBarEl();
      if (!b || !b.classList || !b.classList.contains('canvas-filters-bar--expanded')) return;
      var t = e && e.target;
      if (t && typeof b.contains === 'function' && b.contains(t)) return;
      _dwSetFiltersBarExpanded(false);
    };
    document.addEventListener('click', _dwFiltersOutsideHandler, true);
  }
}

// ── Dynamic canvas tools builder ─────────────────────────────────────
// globalUpdateCanvasTools() — Rebuilds filter pills and widget counts
// based on which categories have widgets currently visible in both the
// focus and secondary grids. Called from globalArrangeDashboardWidgets()
// and at mount time so the tools bar always reflects real widget state.
// Idempotent — safe to call repeatedly.
function globalUpdateCanvasTools() {
  if (typeof document === 'undefined') return;
  var tools = document.getElementById('dashboard-canvas-tools');
  // P5.11 — toolsBar is the wider wrapper that holds BOTH the filter pills
  // (in #dw-cat-pills) AND canvas-tools (which holds the Customize button).
  // Before P5.8 the filter pills were children of canvas-tools, so a delegated
  // listener on tools caught them. After P5.8 + P5.10 the filter pills live
  // in a SIBLING span (#dw-cat-pills inside .canvas-filters) — clicks no longer
  // bubble into canvas-tools. Attaching the listener to toolsBar (= the
  // common ancestor) restores the delegation. tools is still used below for
  // state attribute lookup + Customize button wiring.
  var toolsBar = _dwFiltersBarEl();
  if (!tools) return;
  // The chip/rail wiring lives here because this function IS the canvas's
  // "state just changed" seam — it runs on mount and after every arrange, i.e.
  // exactly when the bar element has been rebuilt and needs re-binding.
  try { _dwInitFiltersBar(); } catch (_) { /* best-effort — the bar is chrome */ }

  // Read widget visibility state (matches td_widget_visibility consumed by
  // globalArrangeDashboardWidgets). PR-R3.1: prefer the canonical adapter.
  var visOverride = {};
  try {
    if (typeof window !== 'undefined' && window.WidgetPersistence &&
        typeof window.WidgetPersistence.load === 'function') {
      visOverride = window.WidgetPersistence.load();
    } else if (typeof window !== 'undefined' && window.localStorage) {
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
  // i18nKey must match a 'dashboard.canvas.filter.*' entry in the view dict
  // (DashboardView.html). The pill builder only emits a [data-i18n] span when
  // i18nKey exists — an unknown category keeps its plain English fallback
  // label instead of risking the i18n walker writing a raw key string.
  var CAT_META = {
    'weather': { label: 'Weather', icon: '🌤️', i18nKey: 'dashboard.canvas.filter.weather' },
    'planning': { label: 'Planning', icon: '📋', i18nKey: 'dashboard.canvas.filter.planning' },
    'trips': { label: 'Trips', icon: '🏔️', i18nKey: 'dashboard.canvas.filter.trips' },
    'discovery': { label: 'Discovery', icon: '🧭', i18nKey: 'dashboard.canvas.filter.discovery' },
    'gear': { label: 'Gear', icon: '🎒', i18nKey: 'dashboard.canvas.filter.gear' },
    'celestial': { label: 'Celestial', icon: '🌙', i18nKey: 'dashboard.canvas.filter.celestial' },
    'activity': { label: 'Activity', icon: '📊', i18nKey: 'dashboard.canvas.filter.activity' }
  };

  // Build dynamic category pills — only for categories that have visible widgets.
  var catKeys = Object.keys(catSet);
  var pillsHtml = '';
  for (var j = 0; j < catKeys.length; j++) {
    var ck = catKeys[j];
    var meta = CAT_META[ck] || { label: ck.charAt(0).toUpperCase() + ck.slice(1), icon: '📊' };
    var currentFilter = tools.getAttribute('data-active-filter') || 'all';
    var isOn = currentFilter === ck;
    // Category pills follow the All-pill pattern: a translatable label wrapped
    // in a [data-i18n] span, with the count as a sibling span (so the i18n
    // walker's textContent assignment can never wipe it). Categories without
    // a dict key render their plain label without the span.
    //
    // The label text is resolved NOW, at build time, from the active locale —
    // the hook stays so the document walker still owns the string, but the
    // markup this function emits is already correct for the locale in effect.
    // That is what lets the rebuild skip a walk of its own: it used to call
    // globalReapplyI18n() here to translate what it had just injected, which
    // closed a cycle with globalArrangeDashboardWidgets (measured at ~1,400
    // nested passes and a 38.8s frame gap per language switch) and which the
    // shell's re-entrancy guard now turns into a silent no-op. Resolving here
    // means there is nothing left to re-walk, and it also makes the innerHTML
    // comparison below stable: both sides are in the active locale instead of
    // English-vs-translated, so a filter-bar rebuild stops thrashing.
    var labelText = meta.label;
    if (meta.i18nKey && typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var resolvedLabel = window.globalT(meta.i18nKey);
      if (resolvedLabel && resolvedLabel !== meta.i18nKey) labelText = resolvedLabel;
    }
    var labelHtml = meta.i18nKey
      ? '<span data-i18n="' + meta.i18nKey + '">' + labelText + '</span>'
      : labelText;
    pillsHtml += '<button type="button" class="pill' + (isOn ? ' on' : '') + '" data-filter="' + ck + '" aria-pressed="' + (isOn ? 'true' : 'false') + '">'
      + meta.icon + ' ' + labelHtml + ' <span class="cat-count">' + catSet[ck] + '</span>'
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
      // No walk here on purpose. The markup is already in the active locale
      // (labels resolved above), so re-entering globalReapplyI18n() would
      // re-run the whole widget-grid arrange that produced this call — the
      // cycle measured at ~1,400 nested passes per language switch.
    }
  }

  // Update the "All" pill counter and active state.
  var currentFilter = tools.getAttribute('data-active-filter') || 'all';
  var allPill = toolsBar.querySelector('.pill[data-filter="all"]');
  if (allPill) {
    var allOn = currentFilter === 'all';
    if (allOn && !allPill.classList.contains('on')) {
      allPill.classList.add('on');
      allPill.setAttribute('aria-pressed', 'true');
    } else if (!allOn && allPill.classList.contains('on')) {
      allPill.classList.remove('on');
      allPill.setAttribute('aria-pressed', 'false');
    }
    var allCount = allPill.querySelector('.cat-count');
    if (allCount) {
      allCount.textContent = visibleCount;
    }
  }

  // Chip readout — the collapsed bar's ONLY state signal. It shows the count
  // of widgets the ACTIVE filter is showing (All → every visible widget) and
  // tints the chip while a category filter is on, so closing the rail never
  // hides the fact that the canvas is filtered.
  var filtersChip = document.getElementById('dashboard-filters-ctrl');
  if (filtersChip) {
    if (filtersChip.classList) filtersChip.classList.toggle('canvas-filters-ctrl--on', currentFilter !== 'all');
    var chipCount = document.getElementById('dashboard-filters-count');
    if (chipCount) {
      var shownCount = String(currentFilter === 'all' ? visibleCount : (catSet[currentFilter] || 0));
      if (chipCount.textContent !== shownCount) chipCount.textContent = shownCount;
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
        // Dashboard widget-visibility popover (DashboardCustomizeMenu.mjs)
        // — lists every available widget in the same order + sections as
        // the rendered dashboard (🎯 Focus → 📂 Everything else) with a
        // visible toggle. Falls back to the full Widgets panel when the
        // popover can't open (e.g. not on the dashboard canvas).
        if (typeof window !== 'undefined' && typeof window.globalOpenDashboardCustomize === 'function') {
          opened = window.globalOpenDashboardCustomize(customizeBtn) === true;
        }
        if (!opened && typeof window !== 'undefined' && window.globalRightInspector &&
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
            // No hard-coded view/category here — persisted/group-by
            // defaults resolve inside globalRenderWidgetGallery.
            window.globalRenderWidgetGallery(container, {});
            opened = true;
          }
        }
        if (!opened && typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          window.globalShowToast((window.globalT&&window.globalT('widget.gallery.title','Widget Gallery'))||'Widget Gallery', (window.globalT&&window.globalT('toast.widget.panelUnavailable','Widget panel is not available right now.'))||'Widget panel is not available right now.', { variant: 'warning', duration: 3000 });
        }
      } catch (_) { /* best-effort */ }
    });
  }

  // ── Wire filter pill click (delegated via tools container) ──
  if (toolsBar && !toolsBar.dataset.dwFilterWired) {
    toolsBar.dataset.dwFilterWired = 'true';
    toolsBar.addEventListener('click', function (ev) {
      var t = ev.target;
      // Resolve the pill even when the click lands on its label/count spans
      // (the [data-i18n] label and .cat-count are siblings inside the
      // button). Without closest(), a click on the label text silently did
      // nothing and the All pill kept its highlight (user request).
      var pill = null;
      if (t && typeof t.closest === 'function') {
        try { pill = t.closest('.pill[data-filter]'); } catch (_) {}
      }
      if (!pill && t && t.getAttribute && t.getAttribute('data-filter')) {
        pill = t;
      }
      if (!pill) return;
      var filter = pill.getAttribute('data-filter');
      if (!filter) return;

      // Toggle pill active states + aria-pressed.
      var allPills = toolsBar.querySelectorAll('.pill[data-filter]');
      for (var p = 0; p < allPills.length; p++) {
        var active = allPills[p] === pill;
        allPills[p].classList.toggle('on', active);
        allPills[p].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      tools.setAttribute('data-active-filter', filter);

      // Read visibility overrides (same contract as globalArrangeDashboardWidgets).
      // Hidden widgets must stay hidden even when their category is active.
      // PR-R3.1: prefer the canonical WidgetPersistence adapter.
      var visOverride = {};
      try {
        if (typeof window !== 'undefined' && window.WidgetPersistence &&
            typeof window.WidgetPersistence.load === 'function') {
          visOverride = window.WidgetPersistence.load();
        } else if (typeof window !== 'undefined' && window.localStorage) {
          var rawVis = window.localStorage.getItem('td_widget_visibility');
          if (rawVis) visOverride = JSON.parse(rawVis) || {};
        }
      } catch (_) {}

      // Before filtering: reset slots to visible so _slotHasVisibleWidget's
      // el.style.display check isn't cascaded by the previous filter.
      // Only reset slots that have widget content (a .widget child) — slots
      // that were intentionally emptied by their own mount logic (e.g.
      // TripQuick when no draft exists) should stay hidden.
      var grids = document.querySelectorAll('.dashboard-widget-grid');
      for (var gr = 0; gr < grids.length; gr++) {
        var slotsReset = grids[gr].querySelectorAll('[data-widget-cat]');
        for (var sr = 0; sr < slotsReset.length; sr++) {
          var slot = slotsReset[sr];
          // Only reset if slot has actual widget content mounted.
          if (slot.querySelector(':scope > .widget')) {
            slot.style.display = '';
          } else if (slot.style.display !== 'none') {
            // Slot has no widget chrome — hide it (it was intentionally
            // emptied by its widget's mount logic, e.g. active-trip-only
            // widgets when no trip is in progress).
            slot.style.display = 'none';
          }
        }
      }

      // Filter slots in BOTH grids (focus + secondary).
      for (var g = 0; g < grids.length; g++) {
        var slots = grids[g].querySelectorAll('[data-widget-cat]');
        for (var s = 0; s < slots.length; s++) {
          var slot = slots[s];
          var slotId = slot.id;
          var isHidden = visOverride[slotId] === false;
          var hasVisibleWidget = _slotHasVisibleWidget(slot);
          if (filter === 'all') {
            // Reset unconditionally — don't check _slotHasVisibleWidget here
            // because a prior category filter would have set display:none on
            // non-matching slots, making hasVisibleWidget return false and
            // preventing "All" from ever restoring them.
            slot.style.display = isHidden ? 'none' : '';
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
      // AT-37 parity: the filter can empty a section (or fill it back) —
      // keep the per-section empty states in sync with what's on screen.
      try { _syncDashboardSectionEmptyStates(fCountAfter, sCountAfter); } catch (_) { /* best-effort */ }
    });
  }
}
if (typeof window !== 'undefined') {
  window.globalUpdateCanvasTools = globalUpdateCanvasTools;
}

// --- P2.12: Hero-to-header split ---
// HERO_TEMPLATE is mounted into the shell's #shell-header slot (grid-area: "header").
// DASHBOARD_HEADER_TEMPLATE  → just HERO_TEMPLATE (rendered into #shell-header).
// DASHBOARD_CANVAS_TEMPLATE → WIDGET_GRID (rendered into #shell-canvas).
// DASHBOARD_TEMPLATE         → HERO + FILTERS_BAR + WIDGET_GRID (no-shell fallback).
var DASHBOARD_HEADER_TEMPLATE = HERO_TEMPLATE;
var DASHBOARD_CANVAS_TEMPLATE = '<div class="dashboard-canvas-zone">' + WIDGET_GRID_TEMPLATE + '</div>';
var DASHBOARD_TEMPLATE = '<div class="dashboard-canvas-zone">' + HERO_TEMPLATE + CANVAS_FILTERS_BAR_TEMPLATE + WIDGET_GRID_TEMPLATE + '</div>';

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
 * The hero's current-weather glyph, or '' when there is nothing real to show.
 *
 * The hero already preferred the live condition, but it read it ONCE during
 * mount — and the weather lands after that, so a dashboard opened cold kept
 * the time-of-day fallback glyph (the reported "always 🌤️") for the rest of
 * the session. Splitting the decision out lets the `weather:updated` listener
 * re-stamp it with no second copy of the icon vocabulary: the glyph itself
 * comes from window.globalGetWeatherEmoji (GlobalCore), the same resolver the
 * weather chips and the AT hero use.
 *
 * @returns {string} an emoji, or '' when no live condition is available
 */
function _heroWeatherGlyph() {
  try {
    const w = (window.lastApiResult && window.lastApiResult.weather) || null;
    const cur = (w && w.current) || null;
    if (!cur || !cur.condition) return '';
    if (typeof window.globalGetWeatherEmoji !== 'function') return '';
    let isNight = false;
    if (typeof window.globalIsNight === 'function') isNight = !!window.globalIsNight(w);
    const temp = (typeof cur.temp === 'number') ? cur.temp : null;
    return window.globalGetWeatherEmoji(cur.condition, isNight, temp) || '';
  } catch (_) {
    return '';
  }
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
  // [data-i18n-title="key"] → title="value" (keeps data-i18n-title for re-walk).
  out = out.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n-title="([^"]+)"([^>]*?)>/gi,
    function (_match, tag, attrsBefore, key, attrsAfter) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || '';
      return '<' + tag + attrsBefore + ' data-i18n-title="' + key + '" title="' + value + '"' + attrsAfter + '>';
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
  // Hoist tripsCount + totalKm early so they're available throughout
  // the function (both the dist chip check and isNewUser/hasHistory
  // logic reference them — must be before the atActive check's else
  // branch which uses them for distChip visibility).
  var tripsCount = (typeof stats.tripsCount === 'number' ? stats.tripsCount : 0);
  var totalKm = (typeof stats.totalKm === 'number' ? stats.totalKm : 0);
  const locale = props.locale || detectLocale();

  // Use the concatenated DASHBOARD_TEMPLATE (hero + canvas head + widgets)
  // so all content lives inside the canvas. The header slot stays empty,
  // collapsing the header grid row to 0 — the rail fills topbar-to-footer.
  const template = DASHBOARD_TEMPLATE;

  // Apply i18n first so the final innerHTML is locale-correct.
  const localized = applyI18n(template, locale);

  // Insert into the canvas.
  canvasEl.innerHTML = localized;

  // Navigation transition (user request): returning to the Dashboard is a
  // BACK navigation — it slides in from the right moving left (user request
  // 2026-12-23).
  try {
    if (typeof window.globalAnimateCanvasEnter === 'function') {
      window.globalAnimateCanvasEnter();
    }
  } catch (_) { /* best-effort */ }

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
      var greeting = window.i18nDict && window.i18nDict[time.i18nKey]
        && (window.i18nDict[time.i18nKey][locale] || window.i18nDict[time.i18nKey].en);
      if (greeting) {
        var _lvl = (stats && stats.level) ? String(stats.level) : 'Scout';
        var _lvlKey = 'panel.stats.level.' + _lvl.toLowerCase();
        var _lvlLabel = (window.globalT && window.globalT(_lvlKey) !== _lvlKey) ? window.globalT(_lvlKey) : _lvl;
        h1.textContent = greeting.replace('{level}', _lvlLabel);
      }
    } catch (_) { /* fallback — leave the rendered text as-is */ }
  }
  const emojiEl = heroRoot.querySelector('[data-bind="hero-emoji"]');
  if (emojiEl) {
    // The weather may land AFTER this mount (the fetch is async), so the
    // glyph is re-stamped by the `weather:updated` listener below. Until a
    // real condition exists the time-of-day glyph stands.
    emojiEl.textContent = _heroWeatherGlyph() || time.emoji;
    emojiEl.__tdTimeOfDayGlyph = time.emoji;
  }
  // Re-stamp on a real weather arrival (user request: the hero showed the
  // time-of-day glyph all session). Both documented channels are wired —
  // the window event the briefing card uses and the bus event the AT hero
  // listens for — so whichever the provider publishes, the icon follows.
  try {
    if (typeof window.addEventListener === 'function') {
      const onWeather = function () {
        const el = heroRoot.querySelector('[data-bind="hero-emoji"]');
        if (!el) return;
        const glyph = _heroWeatherGlyph();
        if (glyph) el.textContent = glyph;
      };
      window.addEventListener('weather:updated', onWeather);
      // Release the listener when the slot is re-rendered by the shell.
      if (heroRoot && heroRoot.__tdHeroWeatherOff) {
        try { window.removeEventListener('weather:updated', heroRoot.__tdHeroWeatherOff); } catch (_) {}
      }
      heroRoot.__tdHeroWeatherOff = onWeather;
    }
  } catch (_) { /* best-effort */ }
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
  const distChip = heroRoot.querySelector('.dashboard-dist-chip');
  const completedChip = heroRoot.querySelector('.dashboard-completed-chip');
  const planCta = heroRoot.querySelector('#dashboard-btn-plan-new');
  // UX1: plan-first button consolidated into plan-new — text changes
  // dynamically via the CTA visibility logic below.

  if (atActive) {
    // Canonical TripSummaryChips mirror (user request): when a trip is active,
    // hydrate the dashboard hero's trip-summary chip row with the SAME draft
    // values the Active Trip hero shows (location · activity · crew · start ·
    // duration). TripSummaryChips.syncChips is the canonical helper — the AT
    // hero uses it too — so vocabulary, icons, and the durationType styling
    // are guaranteed to stay in lock-step. The container is hidden until at
    // least one chip surfaces, so the row never renders as empty pills.
    try {
      var tripChipsEl = heroRoot.querySelector('#dashboard-trip-chips');
      if (tripChipsEl && window.TripSummaryChips && typeof window.TripSummaryChips.syncChips === 'function') {
        // Build the values payload from the draft the AT hero is also using —
        // exact same fields, exact same formatters, no custom re-derivation.
        var tripChipValues = {
          location: atDraft ? (atDraft.originName || atDraft.origin || '') : '',
          activity: atDraft ? (atDraft.activity || '') : '',
          customActivityName: atDraft ? (atDraft.customActivityName || '') : '',
          crew: atDraft ? (atDraft.crew || '') : '',
          startDate: atDraft ? (atDraft.startDate || '') : '',
          durationDays: atDraft && typeof atDraft.durationDays === 'number' ? atDraft.durationDays : null,
          // The trip's SHAPE, in every spelling a draft may carry it. Without
          // it the dashboard hero chip labelled an overnight plan through the
          // length ladder — "⚡ Quick Trip · 14h" for a trip that camps
          // (user report). TripSummaryChips.resolveDurationSource owns the
          // rule, so this surface never has to re-derive it.
          durationSource: atDraft ? atDraft.durationSource : '',
          tripType: atDraft ? atDraft.tripType : '',
          duration: atDraft ? atDraft.duration : '',
          activityIcon: atDraft ? (atDraft.activityIcon || '') : '',
          durationType: atDraft ? (atDraft.durationType || '') : '',
          // The same shape fact the Active Trip hero states, from the same
          // draft, so the two hero rows cannot disagree about a round trip.
          roundTrip: atDraft ? !!atDraft.roundTrip : false
        };
        window.TripSummaryChips.syncChips(tripChipsEl, tripChipValues);
        // Reveal the row only if at least one chip was hydrated (syncChips
        // toggles display on the container, but the wrapper also needs to
        // un-hide so the row is visible at all).
        var hasAnyChip = false;
        try {
          var inner = tripChipsEl.querySelectorAll('[data-chip]');
          for (var ci = 0; ci < inner.length; ci++) {
            if (inner[ci] && !inner[ci].hidden) { hasAnyChip = true; break; }
          }
        } catch (_) { /* defensive */ }
        tripChipsEl.hidden = !hasAnyChip;

      }
    } catch (_) { /* cosmetic — never block the hero swap */ }

    // Replace the generic greeting with trip-aware hero.
    try {
      const hero = buildActiveTripHero(atDraft, locale);
      const h1El = heroRoot.querySelector('#dashboard-hero-heading');
      if (h1El && hero.greeting) {
        h1El.textContent = hero.greeting;
        // Preserve time-of-day gradient class set during initial greet.
      }
      const subEl = heroRoot.querySelector('[data-bind="hero-sub"]');
      if (subEl && hero.sub) {
        if (subEl.innerHTML !== undefined) subEl.innerHTML = hero.sub;
        else if (subEl.textContent !== undefined) subEl.textContent = hero.sub;
        if (subEl && subEl.nodeType !== 1 && 'textContent' in subEl) subEl.textContent = subEl.innerHTML != null ? subEl.innerHTML : hero.sub;
      }
      // Keep the countdown live while this hero is on screen.
      _startHeroSubTicker(heroRoot, atDraft, locale);
    } catch (_) { /* best-effort */ }
    // Hero stat badges mirror (user request): hydrate the SAME .ha-stat
    // badges the Active Trip hero shows (day · intensity · distance ·
    // elevation · BPW · SOS) via the shared AT hydrators scoped to the
    // dashboard hero root. Each call is guarded so the dashboard never
    // hard-depends on the AT module's include order; badges with no value
    // stay hidden (the AT hydrators hide empty stats).
    try {
      if (typeof window.atHydrateHeroStat === 'function') {
        // Effort grade: the ONE shared resolver (window.EffortGrade, the
        // sanctioned bridge onto js/services/EffortGrade.mjs) so the badge is
        // never blank and never disagrees with the designer or the Conditions
        // card when the activity implies a grade. This used to read
        // `atDraft.intensity` raw, which left the badge empty on a draft whose
        // grade was implied by its activity. The designer's tdIntensityFor
        // delegate is the same answer, kept as a fallback for a boot where the
        // designer modules loaded but the service include did not.
        const _eg = window.EffortGrade;
        const intensityVal = (_eg && typeof _eg.effortGrade === 'function')
          ? _eg.effortGrade(atDraft || {})
          : ((typeof window.tdIntensityFor === 'function') ? window.tdIntensityFor(atDraft || {}) : '');
        var _intKey = ({ low: 'designer.what.intensity.low', mod: 'designer.what.intensity.mod', high: 'designer.what.intensity.high', veryHigh: 'designer.what.intensity.veryHigh', 'very-high': 'designer.what.intensity.veryHigh' })[intensityVal] || '';
        var _intLabel = intensityVal ? (((typeof window !== 'undefined' && window.globalT && _intKey && window.globalT(_intKey, null)) || '') !== _intKey && _intKey ? window.globalT(_intKey, intensityVal) : (intensityVal.charAt(0).toUpperCase() + intensityVal.slice(1))) : '';
        window.atHydrateHeroStat(heroRoot, 'intensity', _intLabel);
        // Same label as the Active Trip hero's chip — the shared seam rounds
        // the stored precision off (a computed route printed
        // "209.32070000000002 km") and applies the user's distance unit. The
        // inline fallback keeps the badge honest if the AT module loaded
        // without the helper.
        // Same reading as the Active Trip hero: the canonical trip-distance
        // value (manual/route number, else the measured chain) rather than the
        // deployed draft's field alone — a measured trip stores 0 there, which
        // hid this chip on both heroes (user report 2026-11-17).
        const _distKm = (function () {
          try {
            if (typeof window.tdTripDistanceLabel === 'function'
                && typeof window.tdTripDistanceLabel.km === 'function') {
              const km = Number(window.tdTripDistanceLabel.km(atDraft));
              if (isFinite(km) && km > 0) return km;
            }
          } catch (_) { /* fall through to the stored field */ }
          return (atDraft && typeof atDraft.distance === 'number' && atDraft.distance > 0)
            ? atDraft.distance : 0;
        })();
        const _distLabel = (typeof window.atHeroDistanceLabel === 'function')
          ? window.atHeroDistanceLabel(_distKm)
          : (_distKm > 0 ? String(Math.round(_distKm)) + ' km' : '');
        window.atHydrateHeroStat(heroRoot, 'distance', _distLabel);
        window.atHydrateHeroStat(heroRoot, 'elevation', '');
      }
      if (typeof window.atHydrateHeroBpw === 'function') window.atHydrateHeroBpw(heroRoot);
      if (typeof window.atHydrateHeroSos === 'function') {
        window.atHydrateHeroSos(heroRoot);
        if (typeof window.atWireHeroSosChip === 'function') window.atWireHeroSosChip(heroRoot);
      }
      // Merged hero pills (user request): after the chip + stat hydration
      // the shared AT pairing pass syncs the date+duration / activity+
      // distance pair visibility (no-op when the AT module isn't loaded).
      if (typeof window.atSyncChipPairs === 'function') {
        try { window.atSyncChipPairs(heroRoot); } catch (_) { /* cosmetic */ }
      }
    } catch (_) { /* badges are cosmetic — never block the hero swap */ }
    if (distChip) distChip.hidden = true;
    if (completedChip) completedChip.hidden = true;
    // Hide home chip during active trip (redundant with trip context).
    const homeChip = document.querySelector('.dashboard-home-chip');
    if (homeChip) homeChip.hidden = true;
  } else {
    // No active trip → the sub is the static greeting/quote, not a countdown.
    _stopHeroSubTicker();
    // Canonical TripSummaryChips row mirrors the AT hero when a trip is
    // active. Without a draft there's nothing to summarise, so hide the
    // whole row (no placeholder pills).
    try {
      var tripChipsEl2 = heroRoot.querySelector('#dashboard-trip-chips');
      if (tripChipsEl2) tripChipsEl2.hidden = true;
      // The welcome-hero teaser (#dw-chips-hint) is NOT hidden here — the
      // stat-chip hover gate below owns its visibility (it only shows when
      // there are stats to reveal, and it is already `hidden` by default).
    } catch (_) { /* best-effort */ }
    // Show dist chip only when user has actual stats (not a brand-new user).
    if (distChip) distChip.hidden = (tripsCount === 0 && totalKm === 0);

    // ── Home-location chip ────────────────────────────────────
    // Shown when no active trip and user has a home location set.
    // Displays city name + time-of-day weather emoji.
    const homeChipEl = document.querySelector('.dashboard-home-chip');
    if (homeChipEl) {
      const homeName = _resolveHomeLocationName();
      if (homeName) {
        homeChipEl.hidden = false;
        const homeTextEl = homeChipEl.querySelector('[data-bind="home-chip-text"]');
        if (homeTextEl) {
          homeTextEl.textContent = homeName;
        }
      } else {
        homeChipEl.hidden = true;
      }
    }
  }

  // ── Scenario-specific chip visibility ─────────────────────────────
  // last-trip-chip: shown when user has trip history and no active trip.
  // newuser-chip: shown when 0 trips are saved AND no active trip.
  const lastTripChip = heroRoot.querySelector('.dashboard-last-trip-chip');
  const newuserChip = heroRoot.querySelector('.dashboard-newuser-chip');
  const subEl = heroRoot.querySelector('[data-bind="hero-sub"]');
  // tripsCount and totalKm are already hoisted from stats above.
  const isNewUser = (tripsCount === 0 && !atActive);
  const hasHistory = (tripsCount > 0 && !atActive);

  if (isNewUser) {
    if (newuserChip) newuserChip.hidden = false;
    if (lastTripChip) lastTripChip.hidden = true;
    if (completedChip) completedChip.hidden = true;
    // New-user greeting: different sub-quote + welcome animation
    if (subEl) {
      try {
        const dict = window.i18nDict;
        if (dict && dict['dashboard.hero.subquote.newuser']) {
          // UX10: Template now carries the default text via data-i18n;
          // this setter only overrides when the i18n dict has a value.
          var i18nValue = dict['dashboard.hero.subquote.newuser'][locale];
          if (i18nValue) {
            // Same hardening as the rotating quote: unbind data-i18n so a
            // later i18n.apply() pass cannot overwrite the welcome quote.
            if (typeof subEl.removeAttribute === 'function') subEl.removeAttribute('data-i18n');
            subEl.textContent = i18nValue;
          }
        }
      } catch (_) { /* best-effort */ }
    }
    // Add a one-time welcome animation to the hero card.
    var heroCard = heroRoot.querySelector('.dashboard-hero-card');
    if (heroCard) {
      heroCard.classList.add('dashboard-hero-welcome');
      heroCard.addEventListener('animationend', function () {
        heroCard.classList.remove('dashboard-hero-welcome');
      }, { once: true });
    }
  } else if (hasHistory) {
    if (lastTripChip) lastTripChip.hidden = false;
    if (completedChip) completedChip.hidden = false;
    if (newuserChip) newuserChip.hidden = true;
    if (isEl(completedChip)) {
      const compText = completedChip.querySelector('[data-bind="completed-trips-text"]');
      if (compText) compText.textContent = ((typeof window !== 'undefined' && window.globalT && window.globalT(tripsCount === 1 ? 'dashboard.insights.tripLogged' : 'dashboard.insights.tripsLogged', tripsCount === 1 ? '{n} trip logged' : '{n} trips logged')) || (tripsCount === 1 ? '{n} trip logged' : '{n} trips logged')).replace('{n}', String(tripsCount));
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
              lastTripText.textContent = ((typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('dashboard.hero.lastTrip') || 'Last trip: ' : 'Last trip: ') + name;
            }
          }
        }
      } catch (_) { /* best-effort */ }
    }
  } else {
    if (lastTripChip) lastTripChip.hidden = true;
    if (newuserChip) newuserChip.hidden = true;
    if (completedChip) completedChip.hidden = true;
  }

  // ── Welcome-hero stat-chip hover gate ──────────────────────────────
  // On the welcome hero (no active trip) stat chips hide until the banner
  // is hovered, with #dw-chips-hint visible at rest. The new-user prompt is
  // part of this group so it participates in the same hover/reveal layout
  // and does not overlap (TODO 25).
  const statWrap = heroRoot.querySelector('#dashboard-stat-chips');
  const hintBox2 = heroRoot.querySelector('#dw-chips-hint');
  if (statWrap) {
    if (atActive) {
      statWrap.hidden = true;
    } else {
      let anyChipVisible = false;
      try {
        const statChipsEls = statWrap.querySelectorAll('.trip-chip');
        for (let si = 0; si < statChipsEls.length; si++) {
          const ch = statChipsEls[si];
          if (!ch || ch.hidden) continue;
          anyChipVisible = true;
        }
      } catch (_) { /* defensive */ }
      statWrap.hidden = !anyChipVisible;
      // User request (2026-11): the stat chips are ALWAYS on the welcome hero,
      // so the #dw-chips-hint teaser that stood in for them at rest has nothing
      // left to stand in for. It stays hidden rather than printing a second copy
      // of the pills sitting directly above it.
    }
  }

  // ── Rotating hero sub-quote (returning users) ────────────────────
  // No active trip and not a brand-new user: rotate the sub-line through a
  // small bilingual set by day-of-month instead of repeating one sentence.
  if (!atActive && !isNewUser && subEl) {
    const quote = _pickHeroSubQuote(locale);
    if (quote) {
      // Drop the data-i18n binding so a later i18n.apply() pass (e.g. locale
      // switch) can't clobber the rotated quote back to the standard one.
      if (typeof subEl.removeAttribute === 'function') subEl.removeAttribute('data-i18n');
      subEl.textContent = quote;
    }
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
  // The hero CTA wiring runs outside the module's `_t` closure, so resolve the
  // two labels through the same global translator with an English fallback.
  function _heroAria(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var translated = window.globalT(key);
        if (translated && translated !== key) return translated;
      }
    } catch (_) { /* fall back to English */ }
    return fallback;
  }
  const resumeCta = heroRoot.querySelector('#dashboard-btn-resume-trip');
  function _setWarn(on) {
    if (planCta) planCta.classList.toggle('warn', !!on);
  }

  // ── "START here" attention glow (plan state, no active trip) ────────
  // After the hero renders, the primary Plan New Trip CTA glows amber for
  // a few seconds with a '👇 Start here' badge floating above it — same
  // pattern as the Trip Designer's Quick Presets gate hint. Decorative
  // (aria-hidden) and auto-dismissing (adds .dash-cta-hint-out → fades
  // up out of the way); skipped in the warn state, where the destructive
  // orange pulse already owns the CTA's attention. Re-arm guard: a fresh
  // mount clears any prior timer/classes so the glow restarts cleanly.
  // The badge arm/clear logic lives in the shared module-scope helpers
  // (globalClearDashboardStartHere / globalArmDashboardStartHere) so a
  // pending welcome dialog can suppress it and re-arm it when the welcome
  // is dismissed. The helpers locate the mounted hero by element id and
  // self-guard: they no-op while window.isWelcomeActive is truthy.
  if (atActive) {
    if (isEl(planCta)) {
      planCta.hidden = false;
      planCta.setAttribute('aria-label', _heroAria('dashboard.hero.action.planActiveAria',
        'Plan a new trip — your active trip will be discarded'));
    }
    if (isEl(resumeCta)) resumeCta.hidden = false;
    _setWarn(true);
    window.globalClearDashboardStartHere();
    _dashSyncDemoWeatherNote(false);
  } else {
    // UX1: plan-first button consolidated into plan-new — both new-user
    // ("Plan Your First Trip") and returning ("Plan New Trip") profiles
    // use the same primary CTA. The greeting copy already differentiates.
    if (isEl(planCta)) {
      planCta.hidden = false;
      planCta.setAttribute('aria-label', _heroAria('dashboard.hero.action.planAria', 'Plan new trip — opens Trip Designer'));
    }
    if (isEl(resumeCta)) resumeCta.hidden = true;
    _setWarn(false);
    window.globalArmDashboardStartHere();
    _dashSyncDemoWeatherNote(_dashMissingWeatherKey());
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
  // A completed trip keeps its confirm-state marker so the summary can
  // render after finish. Clear that completed-only marker before entering a
  // fresh designer session; otherwise the later Active Trip mount can see
  // `tripState: 'complete'` before the new draft exists and show the old
  // summary. Do not clear ordinary dashboard state when no completed trip is
  // present.
  function clearCompletedTripBeforeNewTrip() {
    var completed = false;
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var confirmRaw = window.localStorage.getItem('td_active_trip_confirm_state');
      if (confirmRaw) {
        var confirmState = JSON.parse(confirmRaw);
        completed = !!(confirmState && confirmState.tripState === 'complete');
      }
      completed = completed || window.localStorage.getItem('is_mission_completed') === 'true';
      completed = completed || !!window.localStorage.getItem('mission_completed_at');
      if (completed) discardActiveTrip();
    } catch (_) { /* best-effort — designer entry must still proceed */ }
  }

  // One sound per action, through the app's ONE sound surface (the
  // NotificationCenter facade that owns the AudioContext and the master
  // toggle). Best-effort: a host without Web Audio just hears nothing, and a
  // muted user is respected by playSound itself.
  function _playSfx(type) {
    try {
      if (typeof window !== 'undefined' && window.NotificationCenter &&
          typeof window.NotificationCenter.playSound === 'function') {
        return window.NotificationCenter.playSound(type);
      }
    } catch (_) { /* sound is decoration — never break the entry flow */ }
    return false;
  }

  // Loading state for the hero CTAs: the shell swaps the whole canvas for the
  // designer or active trip, so the button that was pressed disappears with
  // the old view. Mark it busy (spinner + repeat-click lock) before the swap.
  function _setDashCtaBusy(btn, busy) {
    if (!btn) return;
    try {
      if (busy) {
        if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-busy', 'true');
      } else if (typeof btn.removeAttribute === 'function') {
        btn.removeAttribute('aria-busy');
      } else if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-busy', 'false');
      }
    } catch (_) { /* decorative state — never block navigation */ }
  }

  // `opts.sfx` lets a caller that DISCARDED something on the way hear that
  // instead of the create sound — two sounds at once read as noise, and the
  // discard is the event the user just confirmed.
  function startNewTrip(opts) {
    if (planCta && typeof planCta.getAttribute === 'function' &&
        planCta.getAttribute('aria-busy') === 'true') return;
    _setDashCtaBusy(planCta, true);
    clearCompletedTripBeforeNewTrip();
    var changed = false;
    var mounted = false;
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
      try {
        window.globalMountTripDesignerView(canvasEl);
        mounted = true;
      } catch (e) {
        _setDashCtaBusy(planCta, false);
        throw e;
      }
    }
    if (!changed && !mounted) _setDashCtaBusy(planCta, false);
    _playSfx((opts && opts.sfx) || 'create');
  }

  // Discard the in-progress trip before starting a fresh one. Clears the
  // FULL canonical trip-state set (draft + confirm state + journal + legacy
  // mission flags + lastApiResult) via ActiveTripView's shared teardown so
  // the next trip can never resurrect the previous one's data. The key
  // list is consumed from ActiveTripView's exported AT_ACTIVE_TRIP_KEYS
  // (single source of truth — no mirrored copy to drift). The minimal
  // inline fallback only covers the load-order edge where the AT module
  // hasn't evaluated yet; once it has, both the helper AND the key list
  // are authoritative.
  function discardActiveTrip() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (typeof window.atClearActiveTripState === 'function') {
          // The canonical teardown already removes td_shell_designer_draft
          // (it's the first key in AT_ACTIVE_TRIP_KEYS) — single call only.
          window.atClearActiveTripState(false);
        } else {
          // ONE list, published by its owner (ActiveTripView declares
          // AT_ACTIVE_TRIP_KEYS and exports it on every shell page). This
          // surface keeps NO copy: the last one here had drifted to 11 of 32
          // keys, so the on-trail stores, review flags and pitch marker could
          // survive a discard. With no published list there is nothing to
          // name, and only the in-memory projections are reset below —
          // storage cleanup needs the owner, which the shell always loads.
          var keys = Array.isArray(window.AT_ACTIVE_TRIP_KEYS) ? window.AT_ACTIVE_TRIP_KEYS : [];
          for (var ki = 0; ki < keys.length; ki++) {
            try { window.localStorage.removeItem(keys[ki]); } catch (_) {}
          }
          // Keep the load-order fallback aligned with the canonical teardown:
          // storage cleanup alone is insufficient if legacy in-memory mirrors
          // were populated before ActiveTripView became available.
          // forget(), NOT clear(): the comment above explains this teardown exists
          // because storage cleanup was not always reached, so it must reset the
          // in-memory projections WITHOUT rewriting what is on disk.
          try { (globalThis.TripLifecycle || window.TripLifecycle).forget(); } catch (_) {}
          try { (globalThis.ApiResults || window.ApiResults).clear(); } catch (_) {}
        }
      }
    } catch (_) { /* best-effort */ }
  }

  const demoNoteBtn = heroRoot.querySelector('#dashboard-demo-weather-note-btn');
  if (demoNoteBtn && typeof demoNoteBtn.addEventListener === 'function') {
    demoNoteBtn.addEventListener('click', function (e) {
      try { if (e && e.preventDefault) e.preventDefault(); } catch (_) {}
      _dashOpenWeatherApiKey();
    });
  }

  const planNew = heroRoot.querySelector('#dashboard-btn-plan-new');
  if (planNew && typeof planNew.addEventListener === 'function') {
    planNew.addEventListener('click', function () {
      // When an active trip is in progress, warn the user that starting a
      // new trip discards the current one — offer Continue anyway / Cancel.
      if (atActive) {
        try {
          // Single source of truth: globalConfirmTripCreation (ModalsController)
          // owns the discard gate + gconfirm-card dialog for EVERY trip-creation
          // entry point (Plan New Trip, Inspiration CTA, celestial Plan Trip…).
          // Its confirm path runs the canonical atClearActiveTripState teardown
          // before onProceed — identical to discardActiveTrip() below. The
          // inline dialog stays as a defensive fallback for load-order edges
          // where the gate module hasn't evaluated yet.
          if (typeof window.globalConfirmTripCreation === 'function') {
            window.globalConfirmTripCreation(startNewTrip);
            return;
          }
        } catch (_) { /* fall through to inline dialog fallback */ }
        try {
          if (typeof window.globalShowConfirmDialogV2 === 'function') {
            var tripLabel = '';
            if (atDraft) {
              tripLabel = atDraft.origin || atDraft.originName || '';
              if (!tripLabel) tripLabel = atDraft.activity || '';
              if (!tripLabel) tripLabel = _dialogT('dashboard.dialog.newTrip.activeTrip', 'your active trip');
            } else {
              tripLabel = _dialogT('dashboard.dialog.newTrip.activeTrip', 'your active trip');
            }
            var newTripTitle = _dialogT('dashboard.dialog.newTrip.title', 'Start a new trip?');
            var bodyTemplate = _dialogT(
              'dashboard.dialog.newTrip.body',
              'This will discard {trip}. Your progress, route, and plan for this trip will be lost. Continue anyway?'
            );
            var bodyText = bodyTemplate.replace('{trip}', tripLabel);
            window.globalShowConfirmDialogV2(
              newTripTitle,
              bodyText,
              _dialogT('dashboard.dialog.newTrip.continue', 'Continue anyway'),
              _dialogT('dashboard.dialog.newTrip.cancel', 'Cancel'),
              // The reader confirmed a DISCARD here, so that is the sound —
              // startNewTrip would otherwise layer the create pair on top.
              function () { discardActiveTrip(); startNewTrip({ sfx: 'discard' }); }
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
      if (typeof resumeCta2.getAttribute === 'function' &&
          resumeCta2.getAttribute('aria-busy') === 'true') return;
      _setDashCtaBusy(resumeCta2, true);
      try {
        if (typeof window !== 'undefined' && window.globalShellMode &&
            typeof window.globalShellMode.set === 'function') {
          var changed = window.globalShellMode.set('deployed');
          if (changed === false) _setDashCtaBusy(resumeCta2, false);
        } else {
          _setDashCtaBusy(resumeCta2, false);
        }
      } catch (_) {
        _setDashCtaBusy(resumeCta2, false);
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
          // Flag this as an explicit Resume so the designer mount keeps
          // the pre-populated draft values + expanded roadmap — every
          // other entry resets leftover state (fresh-entry guarantee,
          // see globalMountTripDesignerView). Cleared again in `finally`
          // so a failed flow can never leave a stale flag that would
          // make a later NEW-trip mount skip its fresh-entry reset.
          if (typeof window !== 'undefined') { window.__tdResumePending = true; }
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
              // The CREATED trip or nothing (same predicate as hasDraft): a
              // prefill/scratch draft must not be able to prefill the form as
              // if it were the trip the user resumed.
              var draft = readRawDraft();
              if (isCreatedDraft(draft)) {
                var st = window.__tripDesignerState;
                // If the state singleton already exists, merge the draft
                // values so the designer form shows the saved trip. The
                // What section always starts fresh (user request):
                // activity/intensity are intentionally NOT restored — the
                // designer starts the What section blank on mount.
                if (st && typeof st === 'object' && draft && typeof draft === 'object') {
                  st.origin = draft.origin || '';
                  st.destination = draft.destination || '';
                  st.crew = draft.crew || '';
                  st.startDate = draft.startDate || '';
                  st.durationDays = typeof draft.durationDays === 'number' ? draft.durationDays : 4;
                  // …and the SHAPE travels with the length (the canonical
                  // reader, with its rule inlined for a partial boot). An
                  // overnight trip's stored length is the fractional distance
                  // to the next sunrise, so seeding only the number restored it
                  // as a day trip: the Conditions card ended it at that evening's
                  // sunset ("Dec 7 08:00 → Dec 7 17:26") while the Active Trip,
                  // which reads the draft, ended it at the next sunrise
                  // ("Dec 7 08:00 → Dec 8 08:35") — one trip, two windows, for a
                  // plan the dialog itself called Overnight (user report
                  // 2026-12-06).
                  st.durationSource = (typeof window.tdDraftDurationSource === 'function')
                    ? window.tdDraftDurationSource(draft)
                    : ((draft.durationSource === 'overnight' || draft.tripType === 'overnight') ? 'overnight' : '');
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
        finally {
          // Never leave a stale resume flag behind (see above): a failed
          // flow must not make a later new-trip mount skip its
          // fresh-entry reset.
          if (typeof window !== 'undefined') { window.__tdResumePending = false; }
        }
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
          try { window.globalShowToast((window.globalT&&window.globalT('toast.import.pickCsv','Pick a CSV file to import'))||'Pick a CSV file to import', 'info'); } catch (_) {}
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

  // ── Widget orchestration ─────────────────────────────────────────
  // The SINGLE widget-mount seam is globalArrangeDashboardWidgets()
  // below: it resolves the current profile (welcome/returning/active),
  // calls WidgetRegistry.mountProfile for focus-grid widgets, mounts the
  // secondary-grid slots, applies visibility/plugin gates, re-attaches
  // the WAM menu and re-applies persisted collapse state. Per-widget
  // errors are isolated inside the registry — one bad mount doesn't
  // block others. It must run AFTER the canvas innerHTML is populated
  // so the slots exist. (No separate mountProfile call happens here —
  // doing so would mount every focus widget a second time and double
  // the boot-time re-render work.)
  try { globalArrangeDashboardWidgets(); } catch (_) { /* best-effort */ }

  // Keep the hero home-location chip in step with home-base changes.
  try {
    if (_dashHomeLocationUnsub) { try { _dashHomeLocationUnsub(); } catch (_) {} _dashHomeLocationUnsub = null; }
    var _onDashHomeLocation = function () { try { _refreshDashboardHomeChip(); } catch (_) {} };
    if (window.globalLocationStore && typeof window.globalLocationStore.onChange === 'function') {
      _dashHomeLocationUnsub = window.globalLocationStore.onChange(_onDashHomeLocation);
    }
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('homeLocationChanged', _onDashHomeLocation);
      var _prevLocUnsub = _dashHomeLocationUnsub;
      _dashHomeLocationUnsub = function () {
        if (typeof _prevLocUnsub === 'function') { try { _prevLocUnsub(); } catch (_) {} }
        try { window.removeEventListener('homeLocationChanged', _onDashHomeLocation); } catch (_) {}
      };
    }
  } catch (_) { /* best-effort */ }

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

  // ── First-time welcome dialog is handled by handleFirstRun in the boot
  //    flow (Onboarding_Handler.html). It opens as a shared-modal overlay
  //    via showImportSampleDataDialog(). The dashboard does NOT re-trigger
  //    it here to avoid double-show. ──

  // Trip weather envelope — resolved on the DASHBOARD boot too, not only when
  // the Trip Designer opens. The envelope is the trip's overall weather
  // (coldest low, peak wind, route-wide hazards) and the dashboard is where a
  // trip is chosen, not just where it is walked, so this is the first place
  // the answer can be worth having: the Gear Pack card and the Forecast widget
  // mount on this canvas and read it, and until now a user who picked a trip
  // here and never opened the designer got the ORIGIN's weather with no
  // route-wide hazards at all.
  //
  // The same owner, the same published answer, the same "never blocks mount"
  // bargain as the Active Trip prime (atPrimeTripEnvelope). Reading the draft
  // through the dashboard's own reader keeps the "which trip is this" rule in
  // one place — including its staleness check, so a month-old draft does not
  // spend a fetch here either.
  try {
    if (typeof window !== 'undefined' && typeof window.TripEnvelope === 'function') {
      var _envDraft = globalGetDesignerDraft();
      if (_envDraft) window.TripEnvelope(_envDraft);
    }
  } catch (_) { /* best-effort — an unresolved envelope never blocks the dashboard */ }

  // One-time Pro upsell after a basic user creates their first trip and
  // returns to the dashboard (TODO). Persisted so it appears only once.
  try { _maybeShowFirstTripProUpsell(); } catch (_) { /* best-effort */ }

}

function _maybeShowFirstTripProUpsell() {
  try {
    if (typeof window === 'undefined') return;
    var tier = 'basic';
    try {
      if (typeof window.globalGetUserTier === 'function') tier = String(window.globalGetUserTier() || 'basic');
      else if (window.localStorage && window.localStorage.getItem('user_tier') === 'pro') tier = 'pro';
    } catch (_) { tier = 'basic'; }
    if (tier === 'pro') return;

    var stats = (typeof globalGetDashboardHeroStats === 'function') ? globalGetDashboardHeroStats() : null;
    var tripsCount = stats && typeof stats.tripsCount === 'number' ? stats.tripsCount : 0;
    if (!(tripsCount >= 1)) return;

    var seenKey = 'td_dashboard_pro_upsell_first_trip_seen';
    if (window.localStorage && window.localStorage.getItem(seenKey) === '1') return;

    // Avoid stacking on first-run onboarding/import modal flows.
    try {
      if (window._smcModalStack && window._smcModalStack.length > 0) return;
    } catch (_) {}

    var locale = (function () {
      try { return (typeof detectLocale === 'function' ? detectLocale() : 'en') || 'en'; } catch (_) { return 'en'; }
    })();
    var t = function (key, fallback) {
      try {
        if (typeof window.globalT === 'function') return window.globalT(key, fallback);
        var d = window.i18nDict && window.i18nDict[key];
        if (d && typeof d === 'object') return d[locale] || d.en || fallback;
      } catch (_) {}
      return fallback;
    };

    var title = t('dashboard.upsell.firstTrip.title', 'Trip saved — want more tools?');
    var body = t('dashboard.upsell.firstTrip.body', 'Switch to Advanced to unlock more tools. You choose which plugins to turn on.');
    var cta = t('dashboard.upsell.firstTrip.cta', 'Change to ADVANCED');
    var later = t('dashboard.upsell.firstTrip.later', 'Maybe later');
    var _proBadge = '<span style="display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;background:rgba(167,139,250,0.18);border:1px solid rgba(167,139,250,0.45);color:#c4b5fd;font-weight:800;font-size:11px;letter-spacing:0.04em;vertical-align:baseline;">PRO</span>';
    var _safeBody = String(body).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\bPRO\b/g, _proBadge).replace(/\bPro\b/g, _proBadge);
    var bodyHtml = '<p style="margin:0;line-height:1.6;color:var(--text-secondary,#94a3b8);font-size:13px;">' + _safeBody + '</p>';

    var modalId = 'dashboard-first-trip-pro-upsell';
    var openUpgrade = function () {
      try { if (window.localStorage) window.localStorage.setItem(seenKey, '1'); } catch (_) {}
      try { if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal(modalId); } catch (_) {}
      try {
        if (typeof window.globalOpenPreferencesModal === 'function') window.globalOpenPreferencesModal('plan');
        else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('preferences', { section: 'plan' });
        }
      } catch (_) {}
    };
    var dismiss = function () {
      try { if (window.localStorage) window.localStorage.setItem(seenKey, '1'); } catch (_) {}
      try { if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal(modalId); } catch (_) {}
    };

    if (typeof window.globalShowSharedModal === 'function') {
      // Mark seen immediately so a remount/race cannot show the upsell twice.
      try { if (window.localStorage) window.localStorage.setItem(seenKey, '1'); } catch (_) {}
      window.globalShowSharedModal({
        id: modalId,
        icon: '✨',
        title: title,
        bodyHtml: bodyHtml,
        footerHtml: '<div class="smc-actions" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">'
          + '<button type="button" class="btn-cancel smc-btn" data-smc-upsell-later="1">' + later.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') + '</button>'
          + '<button type="button" class="btn-ok smc-btn smc-btn-primary" data-smc-upsell-upgrade="1">' + cta.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') + '</button>'
          + '</div>',
        hideDefaultFooter: true,
        dismissible: true,
        onClose: function () { try { if (window.localStorage) window.localStorage.setItem(seenKey, '1'); } catch (_) {} }
      });
      // Wire footer actions after modal mounts.
      setTimeout(function () {
        try {
          var overlay = document.getElementById(modalId) || document.querySelector('[data-smc-id="' + modalId + '"]') || document;
          var laterBtn = overlay.querySelector ? overlay.querySelector('[data-smc-upsell-later]') : null;
          var upBtn = overlay.querySelector ? overlay.querySelector('[data-smc-upsell-upgrade]') : null;
          if (laterBtn) laterBtn.addEventListener('click', dismiss, { once: true });
          if (upBtn) upBtn.addEventListener('click', openUpgrade, { once: true });
        } catch (_) {}
      }, 0);
      return;
    }

    // Fallback: toast-only nudge (no blocking modal available).
    try {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(title + ' ' + body, 'info', 7000);
        if (window.localStorage) window.localStorage.setItem(seenKey, '1');
      }
    } catch (_) {}
  } catch (_) { /* best-effort */ }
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
  // Clear the "START here" attention timer so a later re-mount re-arms
  // cleanly and a stale dismiss can't touch a re-rendered hero.
  window.globalClearDashboardStartHere();
  // Unregister the plugin:toggled listener to avoid leaking across view transitions.
  if (_dashPluginToggledUnsub) {
    try { _dashPluginToggledUnsub(); } catch (_) {}
    _dashPluginToggledUnsub = null;
  }
  // Unregister the home-location listener (hero home chip refresh).
  if (_dashHomeLocationUnsub) {
    try { _dashHomeLocationUnsub(); } catch (_) {}
    _dashHomeLocationUnsub = null;
  }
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
///   - data.weather: weather data (pushed to the canvas via remount)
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

// ── "START here" CTA attention helpers ─────────────────────────────────
// Shared arm/clear for the Plan New Trip "👇 Start here" badge. Routed from
// the mount (plan state) AND from the welcome-dialog dismissal handlers so
// the badge only appears AFTER the welcome dialog is dismissed, never behind
// or under it. Located via element id so they stay idempotent across
// re-mounts; the module-level timer lets clear() cancel an in-flight
// auto-dismiss from any caller (e.g. a later welcome dialog opening).
var DASH_CTA_ATTENTION_MS = 4800; // matches TD_GATE_HINT_DISMISS_MS
var _dashCtaAttentionTimer = null;
var DASH_START_HERE_MAX_SHOWS = 2; // only show to new users a couple of times
var DASH_START_HERE_KEY = 'td_dash_start_here_shown';
function _dashStartHereShownCount() {
  try { return parseInt(window.localStorage.getItem(DASH_START_HERE_KEY) || '0', 10) || 0; } catch (_) { return 0; }
}
function _dashStartHereIncrShown() {
  try { window.localStorage.setItem(DASH_START_HERE_KEY, String(_dashStartHereShownCount() + 1)); } catch (_) {}
}

// ── "Start here" spotlight (user request) ─────────────────────────────
// While the attention badge is armed, a full-screen dim draws the eye to
// the badge + its Plan New Trip CTA. The dim element IS a transparent
// "hole" positioned over the targets; its huge spread box-shadow darkens
// everything around them (the classic spotlight technique — no
// clip-path/fill-rule quirks). Purely visual: pointer-events: none, so it
// never blocks a click. Shown every time the badge arms; hidden by every
// path that removes the badge (clear / auto-dismiss / view unmount — the
// unmount calls globalClearDashboardStartHere). The hole rect is
// re-computed on scroll/resize while visible, and the whole thing lives
// under #shell's modal layer (z-index: 4000 < modal 4900+), above the
// canvas content (hero z-30). Appended to #shell so it dies with the
// workspace and is never trapped by #shell-canvas's transform animation.
var _dashSpotlight = null; // { el, targets, settleTimer }
function _dashSpotlightHost() {
  if (typeof document === 'undefined') return null;
  return document.getElementById('shell') || document.body || document.documentElement;
}
function _dashSpotlightSync() {
  var sp = _dashSpotlight;
  if (!sp || !sp.el || typeof window === 'undefined') return;
  var rects = [];
  for (var i = 0; i < sp.targets.length; i++) {
    var t = sp.targets[i];
    if (!t || typeof t.getBoundingClientRect !== 'function') continue;
    var r = t.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    rects.push(r);
  }
  if (!rects.length) return;
  var pad = 16;
  var left = Math.max(0, Math.min.apply(null, rects.map(function (r) { return r.left; })) - pad);
  var top = Math.max(0, Math.min.apply(null, rects.map(function (r) { return r.top; })) - pad);
  var right = Math.min(window.innerWidth, Math.max.apply(null, rects.map(function (r) { return r.right; })) + pad);
  var bottom = Math.min(window.innerHeight, Math.max.apply(null, rects.map(function (r) { return r.bottom; })) + pad);
  sp.el.style.left = left + 'px';
  sp.el.style.top = top + 'px';
  sp.el.style.width = Math.max(0, right - left) + 'px';
  sp.el.style.height = Math.max(0, bottom - top) + 'px';
}
function _dashSpotlightShow(targets) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  _dashSpotlightHide();
  var host = _dashSpotlightHost();
  if (!host) return;
  var el = document.createElement('div');
  el.className = 'cta-spotlight';
  el.setAttribute('aria-hidden', 'true');
  host.appendChild(el);
  _dashSpotlight = { el: el, targets: targets || [] };
  // Click-outside dismiss (user request — same contract as the Trip
  // Designer spotlight): clicking anywhere OUTSIDE the highlighted
  // CTA/badge zone clears the DIM overlay only. The '👇 Start here'
  // badge + CTA attention stay — they still own their auto-dismiss
  // timer / welcome-dialog clear. The dim element is pointer-events:
  // none, so this listens for clicks on document capture.
  function _dashDocClick(ev) {
    var spNow = _dashSpotlight;
    if (!spNow || !ev) return;
    var target = ev.target;
    if (!target || typeof target.closest !== 'function') return;
    for (var di = 0; di < spNow.targets.length; di++) {
      var zone = spNow.targets[di];
      if (zone && zone.contains && zone.contains(target)) return;
    }
    _dashSpotlightHide();
  }
  _dashSpotlight.docClick = _dashDocClick;
  document.addEventListener('click', _dashDocClick, true);
  _dashSpotlightSync();
  window.addEventListener('scroll', _dashSpotlightSync, true);
  window.addEventListener('resize', _dashSpotlightSync);
  // Kick a frame so the fade-in transition plays after the element is
  // in the DOM, then re-sync once the badge's own fade/bounce settles.
  requestAnimationFrame(function () {
    if (el.isConnected) el.classList.add('is-on');
  });
  _dashSpotlight.settleTimer = setTimeout(_dashSpotlightSync, 420);
}
function _dashSpotlightHide() {
  var sp = _dashSpotlight;
  _dashSpotlight = null;
  if (!sp || !sp.el) return;
  if (typeof window !== 'undefined') {
    window.removeEventListener('scroll', _dashSpotlightSync, true);
    window.removeEventListener('resize', _dashSpotlightSync);
    if (sp.settleTimer) { try { clearTimeout(sp.settleTimer); } catch (_) {} }
  }
  if (sp.docClick && typeof document !== 'undefined') {
    document.removeEventListener('click', sp.docClick, true);
  }
  var el = sp.el;
  el.classList.remove('is-on');
  // Drop after the fade-out (matches the CSS 0.4s) so a rapid re-show
  // never stacks stale elements.
  setTimeout(function () {
    if (el.parentNode) el.parentNode.removeChild(el);
  }, 450);
}
function _dashMissingWeatherKey() {
  try {
    if (typeof window === 'undefined') return false;
    var PKA = window.PluginKeyAvailability;
    if (PKA && typeof PKA.computeStatus === 'function') {
      var weatherEnabled = true;
      try {
        var pm = window.PluginManager;
        if (pm && typeof pm.isEnabled === 'function') weatherEnabled = pm.isEnabled('weather') !== false;
      } catch (_) {}
      if (!weatherEnabled) return false;
      var st = PKA.computeStatus('weather');
      return !!(st && st.available === false);
    }
    var statusMap = window.__apiKeyStatus || {};
    var entry = statusMap.openweather;
    return !!(entry && entry.configured === false);
  } catch (_) { return false; }
}

function _dashSyncDemoWeatherNote(show) {
  if (typeof document === 'undefined') return;
  var note = document.getElementById('dashboard-demo-weather-note');
  if (!note) return;
  note.hidden = !show;
}

function _dashOpenWeatherApiKey() {
  try {
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
    if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
      window.globalOpenPreferencesModal('apikeys');
      return;
    }
  } catch (_) {}
}

function globalClearDashboardStartHere() {
  if (_dashCtaAttentionTimer) {
    try { clearTimeout(_dashCtaAttentionTimer); } catch (_) {}
    _dashCtaAttentionTimer = null;
  }
  if (typeof document === 'undefined') return;
  _dashSpotlightHide();
  var cta = document.getElementById('dashboard-btn-plan-new');
  var hint = document.getElementById('dashboard-cta-hint');
  if (cta && cta.classList) cta.classList.remove('attention');
  if (hint && hint.classList) hint.classList.add('dash-cta-hint-out');
}
function globalArmDashboardStartHere() {
  if (typeof document === 'undefined') return;
  // Suppressed while a welcome dialog is up — re-armed once it is dismissed.
  if (window.isWelcomeActive) return;
  var cta = document.getElementById('dashboard-btn-plan-new');
  var hint = document.getElementById('dashboard-cta-hint');
  if (!cta || !hint) return; // hero not mounted yet
  // Active trip → destructive warn state owns the CTA's attention.
  if (cta.classList && cta.classList.contains('warn')) { globalClearDashboardStartHere(); return; }
  // Persistence: only show the "Start here" badge to new users a couple of
  // times; once they've seen it enough it becomes noise. After DASH_START_HERE_MAX_SHOWS
  // views we skip the arm entirely so the badge never appears again.
  if (_dashStartHereShownCount() >= DASH_START_HERE_MAX_SHOWS) return;
  globalClearDashboardStartHere();
  cta.classList.add('attention');
  hint.classList.remove('dash-cta-hint-out');
  hint.classList.add('show');
  _dashStartHereIncrShown();
  // Spotlight: dim the whole screen except the badge + its CTA so the
  // first action is unmissable. cta = bright hole; hint rides above it.
  _dashSpotlightShow([cta, hint]);
  _dashCtaAttentionTimer = setTimeout(function () {
    _dashCtaAttentionTimer = null;
    cta.classList.remove('attention');
    hint.classList.add('dash-cta-hint-out');
    _dashSpotlightHide();
  }, DASH_CTA_ATTENTION_MS);
}

if (typeof window !== 'undefined') {
  // Expose the mount contract on window so P3/P4 + tests can introspect /
  // override.
  window.globalMountDashboardView = globalMountDashboardView;
  window.globalGetDesignerDraft = globalGetDesignerDraft;
  window.globalClearDashboardStartHere = globalClearDashboardStartHere;
  window.globalArmDashboardStartHere = globalArmDashboardStartHere;
  window.globalArrangeDashboardWidgets = globalArrangeDashboardWidgets;
  window.globalUnmountDashboardView = globalUnmountDashboardView;
  window.globalRefreshDashboardView = globalRefreshDashboardView;
  window._globalRefreshDashboardViewImmediate = _globalRefreshDashboardViewImmediate;  // R11: exposed for testability
  window.globalGetDashboardHeroStats = globalGetDashboardHeroStats;
  window.determineDashboardProfile = determineDashboardProfile;

  // ── Register dashboard profiles at module init ──────────────────
  // Returning/active profiles are derived from WIDGET_FOCUS_MAP
  // (generated by build-plugin-catalog.mjs from plugin-surfaces.json5):
  //   'returning'  → at-dashboard-returning
  //   'active'     → at-dashboard-active

  // The welcome profile is a hard no-trips product default
  // (Forecast → CelestialOutlook → Tips), NOT derived from the focus map.
  // Registration happens at module init so mount() can use
  // mountProfile() immediately. When WIDGET_FOCUS_MAP is unavailable
  // (edge envs like tests), returning/active profiles are empty arrays.
  _registerDashboardProfiles();

  // ── Plugin toggles re-apply the dashboard grid ───────────────────
  // WidgetRegistry gates every widget mount by its owning plugin, so
  // enabling/disabling an extension in Preferences must refresh the grid
  // immediately (widgets appear/disappear). Two seams: the same-tab
  // canonical `plugin:toggled` bus event (emitted by PreferencesPanel)
  // and the cross-tab `plugin_*` storage event. globalArrangeDashboardWidgets
  // no-ops when the dashboard grids aren't mounted, so this is safe while
  // Trip Designer / Active Trip own the canvas. Wired exactly once at
  // module init (the bus accumulates listeners — never re-register).
  if (!_dashPluginRefreshWired) {
    _dashPluginRefreshWired = true;
    var _dashReapplyPluginLayout = function () {
      // Coalesce rapid triggers (boot plugin hydration, burst toggles,
      // data:updated storms) into a single arrange pass — avoids the
      // visible multi-flash caused by redundant DOM moves/WAM reattach.
      if (_dashReapplyQueued) return;
      _dashReapplyQueued = true;
      var _run = function () {
        _dashReapplyQueued = false;
        try { globalArrangeDashboardWidgets(); } catch (_) { /* best-effort */ }
        try { globalUpdateCanvasTools(); } catch (_) { /* best-effort */ }
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(_run);
      else setTimeout(_run, 16);
    };
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
        typeof window.globalAppEventBus.on === 'function') {
      try { _dashPluginToggledUnsub = window.globalAppEventBus.on('plugin:toggled', _dashReapplyPluginLayout); } catch (_) {}
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      try {
        window.addEventListener('storage', function (e) {
          var k = (e && e.key) || '';
          if (k.indexOf('plugin_') === 0) _dashReapplyPluginLayout();
        });
      } catch (_) {}
    }
    // Dependency-refresh rule (user request): when a widget's depended
    // plugin refreshes its data (PluginEventBus data:updated), the widget
    // must re-render too. The registry's dependsOn meta declares the
    // widget→plugin graph (never plugin→plugin, so it cannot cycle); here
    // we re-run the same idempotent layout re-apply that plugin toggles
    // already use. A busy guard coalesces bursts (several widgets can read
    // the same plugin) and prevents re-entrancy if a re-mount triggers
    // another data:updated (the graph is static, so this is belt-and-
    // suspenders against any future dynamic dependency).
    var _dashDepRefreshBusy = false;
    var _dashDepRefreshQueued = false;
    var _dashDepRefresh = function (pluginId) {
      if (typeof window === 'undefined' || !window.WidgetRegistry ||
          typeof window.WidgetRegistry.pluginHasDependents !== 'function' ||
          !window.WidgetRegistry.pluginHasDependents(pluginId)) return;
      if (_dashDepRefreshBusy) { _dashDepRefreshQueued = true; return; }
      _dashDepRefreshBusy = true;
      try { _dashReapplyPluginLayout(); } catch (_) { /* best-effort */ }
      _dashDepRefreshBusy = false;
      if (_dashDepRefreshQueued) {
        _dashDepRefreshQueued = false;
        try { _dashDepRefresh(pluginId); } catch (_) { /* best-effort */ }
      }
    };
    if (typeof window !== 'undefined' && window.PluginEventBus &&
        typeof window.PluginEventBus.onAny === 'function') {
      try {
        window.PluginEventBus.onAny(function (pluginId, eventType) {
          if (eventType !== 'data:updated') return;
          _dashDepRefresh(pluginId);
        });
      } catch (_) {}
    }
  }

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
      // (console.warn is a sanctioned operational channel — see PR-R5.8.)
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
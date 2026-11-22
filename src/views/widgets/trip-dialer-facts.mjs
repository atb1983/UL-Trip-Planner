/**
 * trip-dialer-facts.mjs — ONE owner for the Trip Dialer's dashboard suggestion
 * facts: the two dismissal stores, and the rule table that says what a
 * dashboard suggestion is called and what its button opens.
 *
 * WHY THIS FILE EXISTS (audit AUDIT_SEPT_2026 §7.1, D13 — PR-SEP-9).
 *
 * The compact dialer (`TripDialerWidget.mjs`) OWNS the dashboard rule engine:
 * `buildDashboardSuggestions` emits seventeen rules. The full widget
 * (`TripDialerFullWidget.mjs`) renders those same rules as its Proactive
 * Advisor feed, and it used to answer for them from its OWN two hand-written
 * tables — a rule-id → tag/heading map and an if/else action router.
 *
 * Two copies of a hand-maintained list is a promise to keep them equal, and it
 * was broken: the copies covered thirteen of the seventeen. Four rules reached
 * the feed with no copy of their own, which produced three separate symptoms:
 *
 *   1. a card labelled with its own machine id — the fallback branch uppercased
 *      the rule (`api_key_missing` → "API KEY MISSING") instead of naming it;
 *   2. an action button that fell off the end of the if/else chain, so clicking
 *      it DISMISSED the card and opened nothing — and a dismissal is silent and
 *      permanent, so the suggestion never came back;
 *   3. for the rules that *were* covered, the two copies had already drifted in
 *      behaviour: `nearby_celestial_event` escalated to the full sky view in the
 *      compact widget but opened only the condensed panel here, and
 *      `gear_closet_empty`'s secondary "Import" button routed to the same
 *      branch as its primary, so it opened the closet instead of the importer.
 *
 * The rule is the same one this repo applies everywhere else (AGENTS.md §4.1):
 * one judgement, one owner. This module is that owner. Both widgets read it, so
 * a rule added to the engine is renderable and actionable the day it is
 * emitted, and the completeness check in `TripDialerFullWidget.tests.js` fails
 * if a rule is ever added here and not there.
 *
 * The two dismissal STORES stay separate — they encode a real distinction
 * (app-level vs trip-bound, the latter reset by a trip fingerprint). Only the
 * accessors are shared. Do not merge the keys.
 */
'use strict';

// ── the two dismissal stores ────────────────────────────────────────────────

const TRIP_DISMISSED_KEY = 'td_guide_dismissed_suggestions';
const DASHBOARD_DISMISSED_KEY = 'td_guide_dashboard_dismissed';

function _readList(key) {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem(key);
    if (!raw) return [];
    var list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function _addToList(key, id) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    var list = _readList(key);
    if (list.indexOf(id) === -1) {
      list.push(id);
      window.localStorage.setItem(key, JSON.stringify(list));
    }
  } catch (_) {}
}

function _clearList(key) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try { window.localStorage.removeItem(key); } catch (_) {}
}

/** Trip-bound dismissals (the Active-Trip feed). */
export function readDismissed() { return _readList(TRIP_DISMISSED_KEY); }
export function isSuggestionDismissed(id) { return readDismissed().indexOf(id) !== -1; }
export function dismissSuggestionId(id) { _addToList(TRIP_DISMISSED_KEY, id); }
export function restoreAllSuggestions() { _clearList(TRIP_DISMISSED_KEY); }

/** App-level dismissals (the dashboard feed) — a separate store on purpose. */
export function readDashboardDismissed() { return _readList(DASHBOARD_DISMISSED_KEY); }
export function isDashboardSuggestionDismissed(id) {
  return readDashboardDismissed().indexOf(id) !== -1;
}
export function dismissDashboardSuggestionId(id) { _addToList(DASHBOARD_DISMISSED_KEY, id); }
export function restoreAllDashboardSuggestions() { _clearList(DASHBOARD_DISMISSED_KEY); }

// ── the tips marker (audit D14, PR-SEP-10) ─────────────────────────────────
// "Has this user actually been shown a tip?" is a fact the TIPS plugin owns and
// the dialer borrows. Before this, the dialer read a key nothing in the tree
// had ever written, so the nudge could never clear except by being dismissed —
// and the dismissal is itself the lie, because the app went on believing Tips
// had never been opened.
//
// The store is a `string[]` of tip `key`s rather than a boolean because a list
// is the honest shape: it survives the tip pool being filtered by tier, season
// and trip, and it can answer "which of these has this user already seen"
// without a second key. The dialer only needs the count.

const TIPS_VIEWED_KEY = 'td_tips_viewed';

// The documented shape is `string[]`, so the heal is SHAPE-aware rather than
// merely "is it an array": a hand-edited or legacy `[1, 2]` must not read as
// "two tips seen" and clear the nudge. Non-strings are dropped; duplicates
// collapse, so a list that grew a repeated key cannot inflate the count.
function _readTipKeyList() {
  var out = [];
  var raw = _readList(TIPS_VIEWED_KEY);
  for (var i = 0; i < raw.length; i++) {
    if (typeof raw[i] !== 'string' || !raw[i]) continue;
    if (out.indexOf(raw[i]) === -1) out.push(raw[i]);
  }
  return out;
}

/** How many distinct tips this user has been shown. Absent ⇒ 0. */
export function readTipsViewed() { return _readTipKeyList().length; }

/** The tip keys themselves, for a caller that needs more than the count. */
export function readViewedTips() { return _readTipKeyList(); }

/** Record that a tip was shown. Additive, and idempotent per tip. */
export function markTipViewed(tipKey) {
  if (!tipKey) return;
  _addToList(TIPS_VIEWED_KEY, String(tipKey));
}

// ── the achievement cache (audit D15, PR-SEP-10) ───────────────────────────
// The dialer borrows the badge count from `AchievementRepository`, which caches
// its result in `td_achievements`. The contract is documented in that
// repository (`AchievementRepository.mjs:15`) and written at its `:251-252`:
//
//     { …, earned: !!(state && state.earned), earnedAt: … | null }
//
// Both dialers used to count `unlocked === true || completed === true || a.date`
// — three fields the owner does not write. That is not a wrong number, it is a
// DEAD RULE: `achievements_unlocked` (fires at 3) could never fire, and the
// full widget's "N / M Badges" telemetry reported 0 earned for every user in
// the app at every badge count.
//
// So the predicate below reads the OWNER's fields and only the owner's fields.
// There is deliberately no compatibility branch for the retired spellings: they
// were never written by anything, so there is nothing to be compatible with,
// and a "belt and braces" extra spelling would re-open exactly the drift this
// finding is about.

const ACHIEVEMENTS_KEY = 'td_achievements';

/** Is this badge row earned, in the owner's own vocabulary? */
export function isBadgeEarned(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.earned === true) return true;
  // `earnedAt` is the owner's second signal on the same fact, so a stamp with
  // no boolean still means the badge was earned.
  return !!(row.earnedAt && typeof row.earnedAt === 'string' && row.earnedAt);
}

/** The cached badge rows, or `[]` when the cache is absent or malformed. */
export function readAchievements() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem(ACHIEVEMENTS_KEY);
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) { return []; }
}

/** How many badges the user has earned. Neutral 0 when the cache is absent. */
export function readAchievementCount() {
  var rows = readAchievements();
  var n = 0;
  for (var i = 0; i < rows.length; i++) {
    if (isBadgeEarned(rows[i])) n++;
  }
  return n;
}

// ── shared forward seams ───────────────────────────────────────────────────
// These were private helpers in the compact widget. They are destinations in
// the table below, and the compact widget's trip-surface cards use them too, so
// they are named exports rather than closures.

// Enter the Trip Designer, preferring the Active Trip's own back button so the
// designer opens with the draft the user was looking at.
export function openTripDesigner() {
  if (typeof document !== 'undefined') {
    var btn = document.getElementById('at-btn-back-designer');
    if (btn && typeof btn.click === 'function') {
      btn.click();
      return;
    }
  }
  if (typeof window !== 'undefined') {
    window.__tdEditActivePending = true;
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('designing');
    } else if (typeof window.globalReturnToDesigner === 'function') {
      window.globalReturnToDesigner();
    } else if (typeof window.globalReturnToDashboard === 'function') {
      window.globalReturnToDashboard();
    }
  }
}

// The Celestial Outlook FULL view is the single sky surface for the retired
// dedicated panel, so every route into it escalates: the inspector's fullscreen
// mount, then the condensed panel marked fullscreen, then the widget full panel.
export function openCelestialOutlookFullPanel() {
  if (typeof window === 'undefined') return;
  if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
    try {
      if (window.globalRightInspector.mountPanel('celestial', null, { fullscreen: true }) !== false) return;
    } catch (_) { /* fall through to the globalShowPanel route */ }
  }
  try {
    if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('celestial');
      if (typeof document !== 'undefined') {
        var host = document.getElementById('shell-inspector');
        var wrapper = host ? host.querySelector('.rail-sheet-wrapper') : null;
        if (wrapper && wrapper.classList) wrapper.classList.add('fullscreen');
      }
      return;
    }
  } catch (_) {}
  try {
    if (typeof window.globalOpenWidgetFullPanel === 'function') window.globalOpenWidgetFullPanel('Celestial');
  } catch (_) {}
}

// ── the rule table ─────────────────────────────────────────────────────────
// `tag` is the mono chip (English by design — it is code-style chrome, like
// the mockup's TRIP DRAFT / CELESTIAL chips). `heading` is the localized card
// title, resolved through the caller's `_t` under `i18nKey`.
//
// `open()` performs the seam work and returns true when it should NOT escalate
// further. Every destination below is the compact widget's own (it owns the
// engine), moved verbatim — including its `else if` fallback order, which is
// load-bearing: `globalShowPanel('location')` is unregistered and no-ops, which
// is why `no_home_location` routes to 'set-location'.

// ── Plan in the Window: the measured span becomes the trip's LENGTH ────────
// The compact widget OWNS the scan and leaves its answer here; the rule's
// `open()` runs from a click and must not measure anything again. One module,
// one holder, consumed once — no window global for it (AGENTS.md §4.1).
var _pendingWindowSpan = null;

export function setPendingWeatherWindow(span) {
  _pendingWindowSpan = (span && typeof span.startOffset === 'number'
    && typeof span.hours === 'number' && span.hours > 0)
    ? { startOffset: span.startOffset, hours: span.hours }
    : null;
}

function _takePendingWindowSpan() {
  var s = _pendingWindowSpan;
  _pendingWindowSpan = null;
  return s;
}

// Write the window's length through the designer's OWN duration writer, and
// select Custom (the trip has no preset: it was just created by this click).
// The designer mounts on the shell-mode flip and again on its setTimeout retry,
// so the write is retried until the canvas exists — never a second copy of the
// duration logic, only the canonical seam.
function _seedDesignerDuration(hours) {
  if (!(hours > 0)) return;
  var days = Math.round((hours / 24) * 10000) / 10000;
  var attempts = 0;
  var apply = function () {
    attempts++;
    try {
      var w = _win();
      if (typeof w.tdSetDuration !== 'function') return false;
      var canvas = (typeof document !== 'undefined') ? document.getElementById('shell-canvas') : null;
      if (!canvas) return false;
      w.tdSetDuration(canvas, days, '');
      if (typeof w.tdSelectCustomPreset === 'function') w.tdSelectCustomPreset(canvas);
      return true;
    } catch (_) { return false; }
  };
  if (apply()) return;
  if (typeof setTimeout !== 'function') return;
  setTimeout(function () {
    if (!apply() && attempts < 4) setTimeout(apply, 80);
  }, 0);
}

function _mountFirst(seams) {
  for (var i = 0; i < seams.length; i++) {
    try {
      if (typeof seams[i].call === 'function' && seams[i]()) return true;
    } catch (_) {}
  }
  return false;
}

function _win() {
  return (typeof window !== 'undefined' && window) || {};
}

// Resume the LIVE trip: flip the shell to deployed (a live trip is a canvas,
// not a panel), falling back to the Active Trip panel when the shell seam is
// absent. Shared by the ACTIVE TRIP card AND the draft card's Continue
// Planning — both resume the trip rather than opening the Trip Designer (the
// designer stays the hero's own "Resume Draft" path).
function resumeLiveTrip() {
  return _mountFirst([
    function () { return _win().globalShellMode && _win().globalShellMode.set('deployed'); },
    function () { return _win().globalShowPanel && _win().globalShowPanel('activetrip'); },
  ]);
}

export const DASHBOARD_ADVISOR_RULES = {

  draft_in_progress: {
    tag: 'TRIP DRAFT', heading: 'Trip Draft in Progress',
    // Resume Trip resumes the live trip (deployed), NOT the Trip Designer —
    // the hero already owns Resume Draft → designer, so this card no longer
    // duplicates that route (user request).
    open: function () { return resumeLiveTrip(); },
  },
  all_set_ready: {
    tag: 'ALL SET', heading: 'Ready for Your Next Trip',
    open: function () { openTripDesigner(); },
  },
  weather_planning_window: {
    tag: 'WEATHER WINDOW', heading: 'Clear Weather Window',
    // Plan in the Window is the same forward seam as all_set_ready: the card
    // points at a clear window to start in, and the designer is where you start.
    // The window's own LENGTH rides along as the new trip's duration — the card
    // promised a window, so the form it opens says how long that window runs
    // (user request 2026-11). The span was measured when the card rendered; a
    // click cannot re-scan the forecast.
    open: function () {
      var span = _takePendingWindowSpan();
      openTripDesigner();
      if (span) _seedDesignerDuration(span.hours);
      return true;
    },
  },
  active_trip_inprogress: {
    tag: 'ACTIVE TRIP', heading: 'Trip is Live',
    open: function () { return resumeLiveTrip(); },
  },
  no_home_location: {
    tag: 'SETUP BASE', heading: 'No Home Location',
    open: function () {
      _mountFirst([
        function () {
          return _win().globalRightInspector
            && _win().globalRightInspector.mountPanel
            && _win().globalRightInspector.mountPanel('set-location');
        },
        function () { return _win().globalShowPanel && _win().globalShowPanel('set-location'); },
      ]);
    },
  },
  default_home_location: {
    tag: 'SETUP BASE', heading: 'Update Home Location',
    open: function () {
      _mountFirst([
        function () {
          return _win().globalRightInspector
            && _win().globalRightInspector.mountPanel
            && _win().globalRightInspector.mountPanel('set-location');
        },
        function () { return _win().globalShowPanel && _win().globalShowPanel('set-location'); },
      ]);
    },
  },
  gear_closet_empty: {
    tag: 'GEAR CLOSET', heading: 'Gear Closet Empty',
    open: function () {
      _win().globalOpenWidgetFullPanel && _win().globalOpenWidgetFullPanel('GearCloset');
    },
    // The card's SECONDARY button. It used to route to the same branch as the
    // primary, so "⬆️ Import" opened the closet instead of the importer. The
    // reroute then called `globalOpenImportDialog`, which is defined NOWHERE
    // as a global — the only function of that name is a method on
    // `window.globalBucketActions` (the favourites list's CSV/JSON import) —
    // so the guard was false and the button silently did nothing. The real
    // importer is the same three-seam chain the Gear Closet's own
    // "📥 Import Data" button (.gc-ov-import in GearClosetPanel) uses: the
    // onboarding import dialog with expectedType 'gear', then the post-parse
    // confirmation modal, then the file-picker trigger (which itself re-opens
    // the onboarding dialog). No onComplete: the closet passes its private
    // list refresher, while this surface has no closet list to refresh, so
    // the dialog's own default (reload after a successful import) applies.
    open2: function () {
      var w = _win();
      var importOpts = { expectedType: 'gear' };
      if (typeof w.globalOpenOnboardingImportDialog === 'function') {
        w.globalOpenOnboardingImportDialog(importOpts);
      } else if (typeof w.globalShowImportDialog === 'function') {
        w.globalShowImportDialog();
      } else if (typeof w.globalClickSelectFile === 'function') {
        w.globalClickSelectFile();
      }
    },
  },
  favourites_empty: {
    tag: 'FAVOURITES', heading: 'No Favourites Saved',
    open: function () {
      // The CTA promises the list it is talking about, so it mounts that panel
      // directly (user request: the CTA must open the Favourites full panel).
      // `globalShowPanel` only navigates the shell and returns undefined, so
      // leading with it made the click look successful whether or not a panel
      // appeared.
      _mountFirst([
        function () {
          return _win().globalRightInspector
            && _win().globalRightInspector.mountPanel
            && _win().globalRightInspector.mountPanel('favourites');
        },
        function () { return _win().globalOpenWidgetFullPanel && _win().globalOpenWidgetFullPanel('Favourites'); },
        function () { return _win().globalShowPanel && _win().globalShowPanel('favourites'); },
      ]);
    },
  },
  no_saved_routes: {
    tag: 'SAVED ROUTES', heading: 'No Saved Routes',
    open: function () {
      _mountFirst([
        function () {
          return _win().globalRightInspector
            && _win().globalRightInspector.mountPanel
            && _win().globalRightInspector.mountPanel('saved-routes');
        },
        function () { return _win().globalOpenWidgetFullPanel && _win().globalOpenWidgetFullPanel('SavedRoutes'); },
        function () { return _win().globalShowPanel && _win().globalShowPanel('saved-routes'); },
      ]);
    },
  },
  profile_incomplete: {
    tag: 'PROFILE', heading: 'Profile Incomplete',
    open: function () {
      _mountFirst([
        function () {
          return _win().globalRightInspector
            && _win().globalRightInspector.mountPanel
            && _win().globalRightInspector.mountPanel('profile');
        },
        function () { return _win().globalShowPanel && _win().globalShowPanel('profile'); },
      ]);
    },
  },
  tips_not_started: {
    tag: 'TIPS', heading: 'Travel Tips',
    open: function () { _win().globalOpenWidgetFullPanel && _win().globalOpenWidgetFullPanel('Tips'); },
  },
  achievements_unlocked: {
    tag: 'ACHIEVEMENTS', heading: 'Achievements Unlocked',
    open: function () {
      _mountFirst([
        function () { return _win().globalShowPanel && _win().globalShowPanel('achievements'); },
        function () { return _win().globalOpenWidgetFullPanel && _win().globalOpenWidgetFullPanel('Achievements'); },
      ]);
    },
  },
  nearby_celestial_event: {
    tag: 'CELESTIAL', heading: 'Stargazing Window',
    open: function () { openCelestialOutlookFullPanel(); },
  },
  plugins_discover: {
    tag: 'PLUGINS', heading: 'Plugins Switched Off',
    open: function () {
      // Basic users cannot enable plugins at all, so "Manage Plugins" would
      // land them on a list of locked toggles. Their card says "upgrade" (see
      // the widget's copy), and this is the canonical in-app upsell action the
      // Profile panel's button uses — not a second purchase flow.
      var proTier = true;
      try {
        if (typeof _win().globalIsProUser === 'function') proTier = !!_win().globalIsProUser();
        else if (typeof _win().globalGetUserTier === 'function') proTier = _win().globalGetUserTier() === 'pro';
      } catch (_) { proTier = true; }
      if (!proTier) {
        var upsold = _mountFirst([function () {
          if (typeof _win().__phase141DoUpsell !== 'function') return false;
          _win().__phase141DoUpsell('plugins');
          return true;
        }]);
        if (upsold) return;
      }
      _mountFirst([
        function () { return _win().globalOpenPreferencesModal && _win().globalOpenPreferencesModal('plugins'); },
        function () {
          return _win().globalRightInspector
            && _win().globalRightInspector.mountPanel
            && _win().globalRightInspector.mountPanel('preferences', { section: 'plugins' });
        },
        function () { return _win().globalShowPanel && _win().globalShowPanel('preferences'); },
      ]);
    },
  },
  trip_history: {
    tag: 'TRIP HISTORY', heading: 'Past Trips',
    open: function () {
      _mountFirst([
        function () { return _win().globalShowPanel && _win().globalShowPanel('history'); },
        function () { return _win().globalOpenWidgetFullPanel && _win().globalOpenWidgetFullPanel('TripHistory'); },
      ]);
    },
  },
  more_items: {
    tag: 'MORE', heading: 'More Setup Items',
    open: function () {
      _mountFirst([
        function () { return _win().globalOpenPreferencesModal && _win().globalOpenPreferencesModal('preferences'); },
        function () {
          return _win().globalRightInspector
            && _win().globalRightInspector.mountPanel
            && _win().globalRightInspector.mountPanel('preferences');
        },
        function () { return _win().globalShowPanel && _win().globalShowPanel('preferences'); },
      ]);
    },
  },
  api_key_missing: {
    tag: 'API KEY', heading: 'Connect API Key',
    // Same job as the topbar's "Add weather key" pill, so same destination:
    // the canonical flow opens Preferences → API Keys with the OpenWeather
    // provider FOCUSED. This card used to stop at the Preferences panel, leaving
    // the user to find the field the card had just asked for (user report:
    // "Connect API Key should do the same as Add weather key").
    open: function () {
      _mountFirst([
        function () { return _win().globalOpenWeatherApiKeyConfig && _win().globalOpenWeatherApiKeyConfig(); },
        function () { return _win().DemoDataDialog && typeof _win().DemoDataDialog.openApiKeyConfig === 'function' && _win().DemoDataDialog.openApiKeyConfig('openweather'); },
        function () { return _win().globalOpenPreferencesModal && _win().globalOpenPreferencesModal('apikeys'); },
        function () { return _win().globalShowPanel && _win().globalShowPanel('preferences'); },
      ]);
    },
  },
  appearance_personalize: {
    tag: 'APPEARANCE', heading: 'Personalize Dashboard',
    open: function () {
      _mountFirst([
        function () { return _win().globalOpenPreferencesModal && _win().globalOpenPreferencesModal('preferences'); },
        function () { return _win().globalShowPanel && _win().globalShowPanel('preferences'); },
      ]);
    },
  },
};

/** The i18n key a rule's heading resolves through. */
export function advisorHeadingKey(rule) {
  return 'dashboard.widget.tripDialerFull.advisorHead_' + rule;
}

/**
 * The tag/heading for a rule. A rule with no table entry is a BUG, not a
 * styling choice — so it says so in the copy rather than quietly rendering a
 * machine-derived id that looks deliberate.
 */
export function advisorMeta(rule, translate) {
  var entry = DASHBOARD_ADVISOR_RULES[rule];
  if (entry) {
    return {
      tag: entry.tag,
      heading: translate(advisorHeadingKey(rule), entry.heading),
    };
  }
  var r = String(rule || '').replace(/[_-]+/g, ' ').trim();
  return {
    tag: r ? r.toUpperCase() : 'SYSTEM',
    heading: r || 'Suggestion',
    missing: true,
  };
}

/**
 * Dismiss a rule and open its destination. `slot` is 'primary' | 'secondary'.
 * Returns true when a destination was opened, so a caller can tell a routed
 * click from one that fell through a table with no entry — which is the defect
 * this module exists to make impossible, so it is reported rather than hidden.
 */
export function runDashboardAdvisorAction(rule, slot) {
  var entry = DASHBOARD_ADVISOR_RULES[rule];
  if (!entry) return false;
  if (slot === 'secondary') {
    if (typeof entry.open2 !== 'function') return false;
    dismissDashboardSuggestionId(rule);
    entry.open2();
    return true;
  }
  dismissDashboardSuggestionId(rule);
  entry.open();
  return true;
}

// ── Hydration & Nutrition plan facts ────────────────────────────────────────
//
// The Trip Dialer's readiness row and any other surface that summarises the
// meal/water plan ask THESE two questions, through the bridges that already own
// the answers — never a second read of the plan stores:
//   • the water target, from the canonical HydrationScenarioCalculator bridge —
//     `tripPlanResult`, the frozen plan a started trip recommends else the
//     engine on the trip draft, which is the same number the Hydration Tracker,
//     the Gear Pack and the AT card show;
//   • the planned servings, from MealLibrary's per-trip selection.
//
// Both return 0 when the bridge or the plan is absent: these functions answer
// "what is planned", and an unreadable plan is not a plan. A caller that needs
// to distinguish "unknown" from "nothing" must ask the bridge directly.
export function readHydrationTargetL(draft) {
  try {
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return 0;
    var hsc = window.HydrationScenarioCalculator;
    var r = null;
    if (typeof hsc.tripPlanResult === 'function') {
      r = hsc.tripPlanResult(draft || {});
    } else {
      if (typeof hsc.tripDraftScenario !== 'function' || typeof hsc.calculate !== 'function') return 0;
      r = hsc.calculate(hsc.tripDraftScenario(draft || {}));
    }
    var litres = (r && typeof r.totalWater === 'number') ? r.totalWater : 0;
    return litres > 0 ? Math.round(litres * 10) / 10 : 0;
  } catch (_) { return 0; }
}

export function readPlannedMealServings(draft) {
  try {
    if (typeof window === 'undefined') return 0;
    var M = window.MealLibrary;
    if (!M || typeof M.getSelection !== 'function') return 0;
    var key = (typeof M.surfaceTripKey === 'function') ? M.surfaceTripKey(draft || {})
      : (typeof M.mealTripKey === 'function' ? M.mealTripKey(draft || {}) : null);
    var sel = key ? M.getSelection(key) : null;
    if (!sel || typeof sel !== 'object') return 0;
    var total = 0;
    for (var id in sel) {
      if (!Object.prototype.hasOwnProperty.call(sel, id)) continue;
      var n = Number(sel[id]);
      if (n > 0) total += n;
    }
    return total;
  } catch (_) { return 0; }
}

export function readHnpPlanSummary(draft) {
  return { water: readHydrationTargetL(draft), meals: readPlannedMealServings(draft) };
}

// ── Dashboard radar facts (ONE descriptor, ONE reader per fact) ─────────────
//
// The compact dialer's 4-cell strip and the full widget's telemetry grid report
// the SAME facts — home base, gear closet, saved routes, favourites, trip
// history, achievements, the SOS contact and the crew. They had already drifted
// twice: Favourites wore 📍 on one surface and 🌟 on the other, and only one of
// them gated its cards on the owning plugin. So the FACT lives here, once:
//   • which facts exist and in what order (the pool the 4-cell floor fills from),
//   • the icon, the label key, the widget whose panel the cell opens,
//   • the owning plugin (a fact whose plugin is off is skipped, never shown
//     dangling), and
//   • the reader — the ONE implementation of each count.
// A surface keeps its own chrome (a compact `.tele-cell` vs a
// `.tp-full-tele-card`) and its own secondary copy; it must not keep its own
// fact. Readers below take no arguments and never throw: a missing store
// degrades to the neutral value (0 / ''), so an absent plugin store reads as
// empty rather than as an error.

// The home base name. `fallback` is the caller's word for a home that is SET
// but has no resolved name (never for a home that is not set at all).
//
// GlobalLocationStore.homeLabel() answers first when the bridge exists, because
// it is the owner of the three branches — no home (`''`), a named home, and a
// nameless-but-set home (the fallback word) — and its coordinate-pair guard is
// what stops a stored "38.9838, -3.9305" from being printed under a Home Base
// label (user report). Reading `user_location_name` directly is the fallback
// for surfaces where that bridge is absent, not a second opinion.
export function readRadarHomeBase(fallback) {
  try {
    var store = window.globalLocationStore;
    if (store && typeof store.homeLabel === 'function') {
      var label = store.homeLabel({ fallback: fallback });
      return label == null ? '' : String(label).trim();
    }
  } catch (_) {}
  try {
    var loc = window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function'
      ? window.globalLocationStore.getHomeLocationFlat()
      : null;
    if (loc && loc.name) return String(loc.name).trim();
  } catch (_) {}
  try {
    var name = window.localStorage && window.localStorage.getItem('user_location_name');
    if (name && String(name).trim()) return String(name).trim();
  } catch (_) {}
  return '';
}

// The SOS channel (td_user_profile → emergencyName/emergencyPhone).
export function readRadarEmergencyContact() {
  if (typeof window === 'undefined' || !window.localStorage) return { name: '', phone: '' };
  try {
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      return {
        name: String(parsed.emergencyName || '').trim(),
        phone: String(parsed.emergencyPhone || '').trim()
      };
    }
  } catch (_) {}
  return { name: '', phone: '' };
}

// The gear closet's own count, through the ordered chain both dialers use: the
// canonical store accessor, then the closet store's `count()`, then the one key
// that exists.
export function readRadarGearCount() {
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getGearCount === 'function') {
      var c = window.appDataStore.getGearCount();
      if (typeof c === 'number') return c;
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.gearClosetStore &&
        typeof window.gearClosetStore.count === 'function') {
      var n = window.gearClosetStore.count();
      if (typeof n === 'number') return n;
    }
  } catch (_) {}
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    var raw = window.localStorage.getItem('td_gear_closet');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && typeof parsed === 'object') return Object.keys(parsed).length;
    }
  } catch (_) {}
  return 0;
}

// Saved routes: count + summed distance (km). `td_saved_routes` is the key
// SavedRoutesPanel writes; the two older spellings are read so a user whose
// library predates the rename is not told their routes are gone.
export function readRadarRouteSummary() {
  var out = { count: 0, km: 0 };
  if (typeof window === 'undefined' || !window.localStorage) return out;
  try {
    var raw = window.localStorage.getItem('td_saved_routes')
      || window.localStorage.getItem('saved_routes_list')
      || window.localStorage.getItem('saved_routes');
    if (!raw) return out;
    var parsed = JSON.parse(raw);
    var list = Array.isArray(parsed) ? parsed
      : (parsed && typeof parsed === 'object' ? Object.keys(parsed).map(function (k) { return parsed[k]; }) : []);
    out.count = list.length;
    for (var i = 0; i < list.length; i++) {
      var d = Number(list[i] && list[i].distance);
      if (isFinite(d) && d > 0) out.km += d;
    }
    out.km = Math.round(out.km * 10) / 10;
  } catch (_) {}
  return out;
}

export function readRadarFavouriteCount() {
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getFavourites === 'function') {
      var f = window.appDataStore.getFavourites();
      if (Array.isArray(f)) return f.length;
    }
  } catch (_) {}
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    var raw = window.localStorage.getItem('td_favourite_places')
      || window.localStorage.getItem('saved_favorite_places')
      || window.localStorage.getItem('favourite_locations')
      || window.localStorage.getItem('favourites');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && typeof parsed === 'object') return Object.keys(parsed).length;
    }
  } catch (_) {}
  return 0;
}

// Completed-trip history. The real history lives under the key cascade every
// stats surface reads (UserStatsRepository, StatsPanel, AchievementRepository,
// AchievementsPanel), in this order, taking the first non-empty array. The
// in-memory repository is preferred so this fact and the dashboard hero cannot
// disagree about the same number; `td_trip_history` and `lastApiResult.trips`
// are NOT in the list because nothing ever writes them.
export var RADAR_TRIP_HISTORY_KEYS = [
  'trip_dialed_pastLogs_cache',
  'mission_history_logs',
  'td_trips',
  'td_trip_logs',
  'td_past_trips',
];
export function readRadarTripCount() {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    var repo = window.UserStatsRepository;
    if (repo && typeof repo.get === 'function') {
      var stats = repo.get();
      if (stats && typeof stats.tripsCount === 'number' && stats.tripsCount > 0) {
        return stats.tripsCount;
      }
    }
  } catch (_) {}
  try {
    for (var ki = 0; ki < RADAR_TRIP_HISTORY_KEYS.length; ki++) {
      var raw = window.localStorage.getItem(RADAR_TRIP_HISTORY_KEYS[ki]);
      if (!raw) continue;
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
      if (parsed && typeof parsed === 'object') {
        var inner = parsed.logs || parsed.trips;
        if (Array.isArray(inner) && inner.length > 0) return inner.length;
      }
    }
  } catch (_) {}
  return 0;
}

// Active crew roster (humans `type:'explorer'` + pets `type:'partner'`, the
// CrewPanel convention). appDataStore preferred, localStorage fallback;
// inactive members (`isActive === false`) are excluded.
export function readRadarCrewMembers() {
  var members = null;
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getCrewMembers === 'function') {
      var m = window.appDataStore.getCrewMembers();
      if (Array.isArray(m)) members = m;
    }
  } catch (_) {}
  if (!members && typeof window !== 'undefined' && window.localStorage) {
    try {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        var raw = window.localStorage.getItem(key);
        var parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) list = list.concat(parsed);
      });
      members = list;
    } catch (_) {}
  }
  if (!Array.isArray(members)) return [];
  var active = [];
  for (var i = 0; i < members.length; i++) {
    var cm = members[i];
    if (cm && cm.isActive !== false) active.push(cm);
  }
  return active;
}

export function readRadarCrewHumans() {
  var out = [];
  var members = readRadarCrewMembers();
  for (var i = 0; i < members.length; i++) {
    if (members[i].type !== 'partner') out.push(members[i]);
  }
  return out;
}

export function readRadarCrewPets() {
  var out = [];
  var members = readRadarCrewMembers();
  for (var i = 0; i < members.length; i++) {
    if (members[i].type === 'partner') out.push(members[i]);
  }
  return out;
}

// Crew size for the radar: 1 (you, alone = "Solo") unless humans are set. A
// pet is company, not a second traveller, so pets do not raise this number.
export function readRadarCrewCount() {
  var humans = readRadarCrewHumans().length;
  return humans > 0 ? humans : 1;
}

// The descriptor. Order is the pool the 4-cell floor is filled from: plugin
// facts first, then core facts (a surplus of core facts is what keeps the strip
// at four cells on any plugin set). `target` is the widget whose panel the cell
// opens, and is absent on purpose where no single panel exists — the surfaces
// then render an inert cell instead of a button that opens something unrelated.
export var DASHBOARD_RADAR_FACTS = [
  {
    key: 'home', icon: '📍', plugin: null, target: null,
    label: ['dashboard.widget.tripDialer.radarHomeBase', 'Home Base'],
    read: function (t) {
      var name = readRadarHomeBase(t('location.home.label', 'Home'));
      return { ok: !!name, text: name || t('dashboard.widget.tripDialer.radarNotSet', 'Not set') };
    }
  },
  {
    key: 'gear', icon: '🎒', plugin: 'gearManager', target: 'GearCloset',
    label: ['dashboard.widget.tripDialer.radarGearCloset', 'Gear Closet'],
    read: function (t) {
      var n = readRadarGearCount();
      var text = n > 0
        ? (n === 1
            ? t('dashboard.widget.tripDialer.radarItemOne', '1 Item')
            : t('dashboard.widget.tripDialer.radarItems', '{n} Items', { n: n }))
        : t('dashboard.widget.tripDialer.radarItemsEmpty', '0 Items ⚠️');
      return { ok: n > 0, count: n, text: text };
    }
  },
  {
    key: 'routes', icon: '🗺️', plugin: 'map', target: 'SavedRoutes',
    label: ['dashboard.widget.tripDialer.radarSavedRoutes', 'Saved Routes'],
    read: function (t) {
      var r = readRadarRouteSummary();
      var text;
      if (r.count > 0) {
        if (r.count === 1 && r.km > 0) text = t('dashboard.widget.tripDialer.radarRouteKmOne', '1 Route ({km} km)', { km: r.km });
        else if (r.km > 0) text = t('dashboard.widget.tripDialer.radarRoutesKm', '{n} Routes ({km} km)', { n: r.count, km: r.km });
        else if (r.count === 1) text = t('dashboard.widget.tripDialer.radarRouteOne', '1 Route');
        else text = t('dashboard.widget.tripDialer.radarRoutes', '{n} Routes', { n: r.count });
      } else {
        text = t('dashboard.widget.tripDialer.radarRoutesNone', 'No routes');
      }
      return { ok: r.count > 0, count: r.count, text: text };
    }
  },
  {
    key: 'favourites', icon: '🌟', plugin: 'locations', target: 'Favourites',
    label: ['dashboard.widget.tripDialer.radarFavourites', 'Favourites'],
    read: function (t) {
      var n = readRadarFavouriteCount();
      var text = n > 0
        ? (n === 1
            ? t('dashboard.widget.tripDialer.radarSpotOne', '1 Spot')
            : t('dashboard.widget.tripDialer.radarSpots', '{n} Spots', { n: n }))
        : t('dashboard.widget.tripDialer.radarSpotsNone', 'No spots');
      return { ok: n > 0, count: n, text: text };
    }
  },
  {
    key: 'history', icon: '📜', plugin: null, target: 'TripHistory',
    label: ['dashboard.widget.tripDialer.radarTripHistory', 'Trip History'],
    read: function (t) {
      var n = readRadarTripCount();
      var text = n > 0
        ? (n === 1
            ? t('dashboard.widget.tripDialer.radarTripOne', '1 Trip')
            : t('dashboard.widget.tripDialer.radarTrips', '{n} Trips', { n: n }))
        : t('dashboard.widget.tripDialer.radarTripsNone', 'No trips');
      return { ok: n > 0, count: n, text: text };
    }
  },
  {
    key: 'achievements', icon: '🏅', plugin: 'achievements', target: 'Achievements',
    label: ['dashboard.widget.tripDialer.radarAchievements', 'Achievements'],
    read: function (t) {
      var n = readAchievementCount();
      var text = n > 0
        ? (n === 1
            ? t('dashboard.widget.tripDialer.radarUnlockedOne', '1 Unlocked')
            : t('dashboard.widget.tripDialer.radarUnlocked', '{n} Unlocked', { n: n }))
        : t('dashboard.widget.tripDialer.radarUnlockedNone', 'None yet');
      return { ok: n > 0, count: n, text: text };
    }
  },
  {
    key: 'sos', icon: '🚨', plugin: 'travelHelper', target: null,
    label: ['dashboard.widget.tripDialer.radarEmergency', 'Emergency Contact'],
    read: function (t) {
      var contact = readRadarEmergencyContact();
      var name = (contact && contact.name) ? String(contact.name) : '';
      return { ok: !!name, text: name || t('dashboard.widget.tripDialer.radarNotSet', 'Not set') };
    }
  },
  {
    key: 'crew', icon: '👥', plugin: 'adventureTeam', target: null,
    label: ['dashboard.widget.tripDialer.radarCrew', 'Crew'],
    read: function (t) {
      var n = readRadarCrewCount();
      return {
        ok: true, // Solo is a complete, healthy crew - never a warn state.
        count: n,
        text: n > 1
          ? t('dashboard.widget.tripDialer.radarCrewN', '{n} Crew', { n: n })
          : t('dashboard.widget.tripDialer.radarSolo', 'Solo')
      };
    }
  }
];

// Read the facts a surface should show. `opts`:
//   • t(localeKey, fallback, vars) — the caller's translator, so every surface
//     renders the fact with its own locale wiring;
//   • isPluginEnabled(id) — a fact whose plugin is off is SKIPPED, not shown
//     dangling (skipping does not consume a slot);
//   • maxCells — stop after N facts (the compact strip's floor/fixed count).
// Returns [{ key, icon, plugin, target, label, value, count, ok, tone }].
export function readDashboardRadarFacts(opts) {
  opts = opts || {};
  var t = (typeof opts.t === 'function') ? opts.t : function (_key, fallback, vars) {
    var out = String(fallback == null ? '' : fallback);
    if (vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) out = out.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
    return out;
  };
  var enabled = (typeof opts.isPluginEnabled === 'function') ? opts.isPluginEnabled : function () { return true; };
  var max = (typeof opts.maxCells === 'number' && opts.maxCells > 0) ? Math.floor(opts.maxCells) : 0;
  var facts = [];
  for (var i = 0; i < DASHBOARD_RADAR_FACTS.length; i++) {
    if (max && facts.length >= max) break;
    var f = DASHBOARD_RADAR_FACTS[i];
    if (f.plugin && !enabled(f.plugin)) continue;
    var r = f.read(t) || {};
    var n = Number(r.count);
    facts.push({
      key: f.key,
      icon: f.icon,
      plugin: f.plugin,
      target: f.target,
      label: t(f.label[0], f.label[1]),
      value: String(r.text == null ? '' : r.text),
      count: isFinite(n) ? n : 0,
      ok: !!r.ok,
      tone: r.ok ? 'is-succ' : 'is-warn'
    });
  }
  return facts;
}

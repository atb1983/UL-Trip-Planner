/**
 * ActiveTripView state management — P4.1/P4.2 PR-N
 * ================================================
 *
 * Extracted from ActiveTripView.mjs per docs/god-file-decomposition-plan.md:
 *   1. State/data access — localStorage keys, confirmation state, draft reading,
 *      trail-launched flag, plugin checks, gear/journal access.
 *   2. Pure renderers — (in renderers.mjs)
 *   3. Event wiring/UI behavior — (in mount.mjs)
 *   4. Thin index — ActiveTripView.mjs (remaining)
 *
 * Uses `var`/`function` (not `var`/`var`) because this module is inlined
 * into a classic `<script>` block via the GAS-style include pipeline.
 * stripEsmKeywords strips `export ` prefix but preserves declarations.
 */

// ── Persistence keys ──────────────────────────────────────────────────────────

// ── The trip's effort grade — ONE resolver, read through its bridge ──────────
//
// "How hard is this trip?" is answered app-wide by js/services/EffortGrade.mjs:
// activity → grade (walk low, hike mod, cycle high, run veryHigh), `custom` → the user's
// own customIntensity, and only when there is NO activity to ask, the stored
// `intensity` mirror. The shell loads that module as
// `<script type="module" src="/js/services/EffortGrade.mjs">` and it attaches
// window.EffortGrade, so the include-pipeline surfaces in this view (the score,
// the hero badge, hydration, route pacing, the advisories) read the SAME rule
// instead of each carrying a copy — which is how one trip used to be graded two
// ways (see the service's header for the audit).
//
// Reading state is this module's job, so the one read lives here and the rest
// of the view asks these two functions. A partial boot that never loaded the
// service degrades to the resolver's OWN default rather than re-deriving from
// the activity: every surface then states the same thing, which is the whole
// point of having one grade, instead of each quietly guessing its own.

/** The shared resolver, or null when the module is not loaded. */
export function effortGradeApi() {
  try {
    var g = (typeof window !== 'undefined') ? window.EffortGrade : null;
    if (g && typeof g.effortGrade === 'function') return g;
  } catch (_) { /* not loaded */ }
  return null;
}

/** The trip's effort grade: 'low' | 'mod' | 'high' (never blank). */
export function effortGradeOf(draft) {
  var g = effortGradeApi();
  return g ? g.effortGrade(draft) : 'mod';
}

/** True for a high-output trip (cycle, or a custom activity the user graded high); use isVeryHighEffortTrip for run/veryHigh. */

/** True for a very-high-output trip (run, or a custom activity the user graded veryHigh). */
export function isVeryHighEffortTrip(draft) {
  var g = effortGradeApi();
  return g ? g.isVeryHighEffort(draft) : false;
}

/** True for a high-output trip (cycle, or a custom activity the user graded
 *  High) — the predicate the score's heat/cold ladders, hydration and the
 *  thermal advisories all share. */
export function isHighEffortTrip(draft) {
  var g = effortGradeApi();
  return g ? g.isHighEffort(draft) : false;
}

// ── Confirmation state machine ────────────────────────────────────────────────

export function getConfirmState() {
  return tdTripConfirmState;
}

export function setConfirmState(state) {
  tdTripConfirmState = state;
}

export function loadConfirmState() {
  try {
    var raw = window.localStorage && window.localStorage.getItem(AT_CONFIRM_STATE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return { weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' };
}

export function saveConfirmState() {
  if (!tdTripConfirmState) return;
  try {
    window.localStorage.setItem(AT_CONFIRM_STATE_KEY, JSON.stringify(tdTripConfirmState));
  } catch (_) {}
}

// ── Trail-launched flag ──────────────────────────────────────────────────────

export function getTrailLaunched() {
  return tdTrailLaunched;
}

export function loadTrailLaunched() {
  try {
    return !!(window.localStorage && window.localStorage.getItem(AT_TRAIL_LAUNCHED_KEY));
  } catch (_) { return false; }
}

export function setTrailLaunched(v) {
  tdTrailLaunched = !!v;
  try {
    if (window.localStorage) {
      if (tdTrailLaunched) window.localStorage.setItem(AT_TRAIL_LAUNCHED_KEY, '1');
      else window.localStorage.removeItem(AT_TRAIL_LAUNCHED_KEY);
    }
  } catch (_) {}
}

// ── Plugin enablement check ──────────────────────────────────────────────────

export function isPluginEnabled(id) {
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.globalIsPluginEnabled === 'function') {
        return !!window.globalIsPluginEnabled(id);
      }
      if (window.localStorage) {
        var val = window.localStorage.getItem('plugin_' + id);
        if (val === 'false') return false;
        if (val === 'true') return true;
      }
    }
  } catch (_) {}
  return true;
}

// ── Trip draft access ────────────────────────────────────────────────────────

export function readTripDraft() {
  if (typeof window === 'undefined') return null;
  try {
    var raw = window.localStorage && window.localStorage.getItem(AT_DRAFT_KEY);
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (parsed.origin && parsed.activity && parsed.startDate) return parsed;
      }
    }
  } catch (_) {}
  return null;
}

export function readRawTripDraft() {
  if (typeof window === 'undefined') return null;
  try {
    var raw = window.localStorage && window.localStorage.getItem(AT_DRAFT_KEY);
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (_) {}
  return null;
}

export function resolveTripSummaryDraft() {
  var draft = readTripDraft();
  if (draft) return draft;
  try {
    var raw = window.localStorage && (window.localStorage.getItem('mission_history_logs') ||
      window.localStorage.getItem('trip_dialed_pastLogs_cache'));
    if (raw) {
      var logs = JSON.parse(raw);
      if (Array.isArray(logs) && logs.length && logs[0] && logs[0].missionParams) {
        return logs[0].missionParams;
      }
    }
  } catch (_) {}
  return null;
}

// ── Gear access ──────────────────────────────────────────────────────────────

export function readGearItems() {
  if (typeof window === 'undefined') return [];
  try {
    var repo = window.GearRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) return all;
    }
  } catch (_) {}
  return [];
}

// ── Journal / briefing notes ─────────────────────────────────────────────────

export function saveJournalEntry(text, moodEmoji) {
  try {
    var raw = window.localStorage.getItem(AT_JOURNAL_NOTES_KEY);
    var entries = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(entries)) entries = [];
    entries.unshift({ text, mood: moodEmoji || '📝', time: Date.now(), createdAt: new Date().toISOString() });
    window.localStorage.setItem(AT_JOURNAL_NOTES_KEY, JSON.stringify(entries.slice(0, 50)));
    try {
      var activeCanvas = document.getElementById('shell-canvas');
      if (activeCanvas) hydrateHeroTools(activeCanvas);
    } catch (_) {}
  } catch (_) {}
}

export function readBriefingNotes() {
  try {
    var raw = window.localStorage.getItem(AT_JOURNAL_NOTES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_) { return []; }
}

// ── Location formatting ──────────────────────────────────────────────────────

export function formatLocation(value, fallback) {
  if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
    return window.tdFormatLocation(value, fallback);
  }
  if (!value) return fallback || '';
  var s = String(value).trim();
  if (!s) return fallback || '';
  var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) {
      // The home base answers with its NAME, then with the localized
      // "Home base" — never with coordinates, and never with a bare English
      // literal in a Spanish card. `homeNameFor` is this module's own name
      // reader (the same one `placeLabel` uses), so the two agree by
      // construction; the word is the fallback for a home that was never
      // reverse-geocoded.
      var homeName = homeNameFor(lat, lon);
      if (homeName) return homeName;
      if (typeof resolveHomeLocation === 'function') {
        var home = resolveHomeLocation();
        if (home && typeof home.lat === 'number' && typeof home.lon === 'number'
            && Math.abs(home.lat - lat) < 0.005 && Math.abs(home.lon - lon) < 0.005) {
          return atHomeBaseWord();
        }
      }
      return lat.toFixed(2) + ', ' + lon.toFixed(2);
    }
  }
  return s;
}

function resolveHomeLocation() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('home-v2_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) {}
  return null;
}

/** The localized word for the saved home base. Mirrors `_atT` in
 *  ActiveTripView.mjs (window.i18nDict + td_locale) rather than importing it:
 *  this module is inlined into a classic script and must not gain an import.
 *  Falls back to English when no dict is loaded yet. */
function atHomeBaseWord() {
  try {
    if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict['location.homeBase']) {
      var entry = window.i18nDict['location.homeBase'];
      var loc = 'en';
      try { loc = (window.localStorage && window.localStorage.getItem('td_locale')) || 'en'; } catch (_) { loc = 'en'; }
      return entry[loc] || entry.en || 'Home base';
    }
  } catch (_) { /* no dict yet */ }
  return 'Home base';
}

export function placeLabel(mp) {
  var candidates = [mp.originName, mp.cityInput, mp.origin];
  for (var i = 0; i < candidates.length; i++) {
    var s = (candidates[i] == null) ? '' : String(candidates[i]).trim();
    if (!s) continue;
    var m = s.match(/^(-?\d{1,2}\.?\d*)\s*[,;]\s*(-?\d{1,3}\.?\d*)\s*$/);
    if (m) {
      var lat = parseFloat(m[1]);
      var lon = parseFloat(m[2]);
      if (!isNaN(lat) && !isNaN(lon)) {
        var homeName = homeNameFor(lat, lon);
        if (homeName) return { label: homeName, isCoords: false };
        return { label: lat.toFixed(2) + ', ' + lon.toFixed(2), isCoords: true };
      }
    }
    return { label: s, isCoords: false };
  }
  return { label: '', isCoords: false };
}

function homeNameFor(lat, lon) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    var raw = window.localStorage.getItem('user_location_coords');
    var name = String(window.localStorage.getItem('user_location_name') || '').trim();
    if (!raw || !name) return '';
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number' &&
        Math.abs(c.lat - lat) < 0.01 && Math.abs(c.lon - lon) < 0.01) return name;
  } catch (_) {}
  return '';
}

// ── Trip window helpers ──────────────────────────────────────────────────────





// ── Weather aggregation ──────────────────────────────────────────────────────





// ── Helper for template binding ──────────────────────────────────────────────

export function setBind(canvas, key, value) {
  if (!canvas || !key) return;
  if (value === undefined || value === null) return;
  try {
    var el = canvas.querySelector('[data-bind="' + key + '"]');
    if (el) {
      try { el.textContent = String(value); } catch (_) {}
    }
  } catch (_) {}
}

// ── Hydration helpers (referenced by saveJournalEntry) ──────────────────────

function hydrateHeroTools(canvas) {
  // Placeholder — actual implementation in renderers.mjs
  // This avoids a circular dependency; the real function will be
  // re-exported from renderers.mjs and patched in mount.mjs
}

export { hydrateHeroTools };
/**
 * JournalWidget.mjs — Main canvas & dashboard Trip Journal widget.
 * ================================================================
 * Matches proposal/journal-widget-mockup.html 1:1.
 *
 * BaseWidget Compliant with Harmonic Chromatic Spectrum Palette Order:
 *   1. Cyan (#06b6d4)    — Trail Moments Timeline
 *   2. Blue (#38bdf8)    — Vibe, Energy & Sleep
 *   3. Indigo (#6366f1)  — Activity & Movement
 *   4. Purple (#a855f7)  — Adventure Crew & Morale
 *   5. Pink (#ec4899)    — Links, GPX & Photos
 *   6. Red (#ef4444)     — Story Narrative & Tags
 *   7. Orange (#f97316)  — Weather: Forecast
 *   8. Amber (#f59e0b)   — Gear: Plan
 *   9. Green (#10b981)   — Hydration & Nutrition
 *   10. Slate            — Pitch & Camp Comfort (pitch plugin on)
 *
 * Features & AGENTS.md Compliance:
 *   - Clean default day state (no fake hardcoded numbers; shows "Not set").
 *   - Safe unit formatting avoiding double unit duplication (e.g. "5.2 kg kg").
 *   - Vertically centered Cover Photo label and input row without downward displacement.
 *   - Immediate live cover photo preview icon/thumbnail update on URL input.
 *   - Mini (200px compact card), Basic (single column), and Expanded (2-column layout).
 *   - Collapsible Progressive TOC sidebar with status indicators (done ✓, warn !).
 *   - Working One-Tap Quick Log chips with timestamps and instant DOM updates.
 *   - Interactive Links, GPX & Photos management (Add / Edit / Remove).
 *   - 44×44px accessible touch target sizing across all buttons and controls.
 *   - Full keyboard navigation and ARIA attributes (role="button", aria-expanded).
 *   - Bilingual English/Spanish i18n support.
 *   - Zero inline styles, safe DOM construction.
 *
 * Public API:
 *   mountJournalWidget(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   unmountJournalWidget(slotEl) -> clears slot
 */

'use strict';

// ── Shared Helpers & Storage Interface ───────────────────────────────────

var STORAGE_KEY = 'td_active_trip_journal';
var CURRENT_SCHEMA_VERSION = 1;

var I18N_DICT = {
  en: {
    widgetTitle: 'Trip Journal',
    activeFieldLog: 'Active Field Log',
    coverPhotoLabel: 'Cover Photo:',
    progressiveToc: 'Progressive TOC',
    oneTapLog: '1-Tap Log:',
    done: 'Done',
    notSet: 'Not set',
    rating: 'Rating',
    sleep: 'Sleep',
    energy: 'Energy',
    distance: 'Distance',
    elevation: 'Elevation',
    moving: 'Moving',
    add: '+ Add',
    addLink: '+ Add Link',
    planned: 'Planned',
    actual: 'Actual',
    water: 'Water',
    electrolytes: 'Electrolytes',
    calories: 'Calories',
    protein: 'Protein',
    food: 'Food',
    sec1Toc: '2. Vibe & Rating',
    sec2Toc: '3. Activity',
    sec3Toc: '1. Moments',
    sec4Toc: '4. Adventure Crew',
    sec5Toc: '5. Links & Photos',
    sec6Toc: '6. Story & Notes',
    sec7Toc: '7. Weather Feedback',
    sec8Toc: '8. Gear Plan',
    sec9Toc: '9. Hydration',
    sec10Toc: '10. Pitch & Camp',
    sec1Title: 'Vibe, Energy & Sleep',
    sec2Title: 'Activity & Movement',
    sec3Title: 'Trail Moments Timeline',
    sec4Title: 'Adventure Crew & Morale',
    sec5Title: 'Links, GPX & Photos',
    sec6Title: 'Story Narrative & Tags',
    sec7Title: 'Weather: Forecast',
    sec8Title: 'Gear: Plan',
    sec9Title: 'Hydration & Nutrition',
    sec10Title: 'Pitch & Camp Comfort',
    pitchGroundLbl: 'Ground',
    pitchWindLbl: 'Wind Shelter',
    pitchNoiseLbl: 'Quiet',
    pitchSleepLbl: 'Slept Well',
    autofillTitle: 'Autofill this day from what you\'ve logged',
    nextIncomplete: 'Next: Adventure Crew'
  },
  es: {
    widgetTitle: 'Diario de Ruta',
    activeFieldLog: 'Bitácora Activa de Campo',
    coverPhotoLabel: 'Foto de Portada:',
    progressiveToc: 'Índice Progresivo',
    oneTapLog: 'Registro 1-Toque:',
    done: 'Listo',
    notSet: 'Sin definir',
    rating: 'Puntuación',
    sleep: 'Sueño',
    energy: 'Energía',
    distance: 'Distancia',
    elevation: 'Desnivel',
    moving: 'En Movimiento',
    add: '+ Añadir',
    addLink: '+ Añadir Enlace',
    planned: 'Planificado',
    actual: 'Real',
    water: 'Agua',
    electrolytes: 'Electrolitos',
    calories: 'Calorías',
    protein: 'Proteína',
    food: 'Comida',
    sec1Toc: '2. Estado y Puntuación',
    sec2Toc: '3. Actividad',
    sec3Toc: '1. Momentos Clave',
    sec4Toc: '4. Equipo y Acompañantes',
    sec5Toc: '5. Enlaces y Fotos',
    sec6Toc: '6. Narrativa y Notas',
    sec7Toc: '7. Clima: Pronóstico vs Real',
    sec8Toc: '8. Equipo: Plan',
    sec9Toc: '9. Hidratación',
    sec10Toc: '10. Campamento y Confort',
    sec1Title: 'Estado de Ánimo y Sueño',
    sec2Title: 'Actividad y Movimiento',
    sec3Title: 'Línea de Tiempo de Momentos',
    sec4Title: 'Equipo y Compañeros',
    sec5Title: 'Enlaces, GPX y Fotos',
    sec6Title: 'Reflexiones y Etiquetas',
    sec7Title: 'Clima: Pronóstico',
    sec8Title: 'Equipo: Plan',
    sec9Title: 'Hidratación y Nutrición',
    sec10Title: 'Campamento y Confort',
    pitchGroundLbl: 'Terreno',
    pitchWindLbl: 'Resguardo',
    pitchNoiseLbl: 'Tranquilidad',
    pitchSleepLbl: 'Buen Descanso',
    autofillTitle: 'Autocompletar este día con lo registrado',
    nextIncomplete: 'Siguiente: Equipo y Compañeros'
  }
};

/**
 * The active locale. Canonical source is `localStorage.td_locale` (the same
 * key js/i18n-bridge.mjs::tdGetLocale reads, which globalT uses). The previous
 * implementation read `window.currentLang`, which NOTHING in the app ever
 * writes — so this returned 'en' for every user and the entire Spanish
 * dictionary below was dead (audit 2026-09 J4). `currentLang` is kept only as
 * a legacy host override, consulted after the canonical key.
 * @returns {'en'|'es'}
 */
function _locale() {
  var lang = '';
  try {
    if (typeof window !== 'undefined') {
      if (window.localStorage) {
        var saved = window.localStorage.getItem('td_locale');
        if (saved === 'es' || saved === 'en') lang = saved;
      }
      if (!lang && (window.currentLang === 'es' || window.currentLang === 'en')) {
        lang = window.currentLang;
      }
    }
  } catch (_) { /* no localStorage — fall through to English */ }
  return lang === 'es' ? 'es' : 'en';
}

function _getDict() {
  return I18N_DICT[_locale()] || I18N_DICT.en;
}

function _generateId(prefix) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.generateId === 'function') {
    return window.JournalService.generateId(prefix);
  }
  prefix = prefix || 'id';
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 7);
}

// Display label for a stored day key ("D0", "D1", …) — the journal shows
// human 1-based day numbers, so D0 renders as "Day 1". Storage keys stay
// untouched (they index state.days and trip archives).
function _dayLabel(dayKey) {
  var n = parseInt(String(dayKey || '').replace(/[^0-9]/g, ''), 10);
  return (isNaN(n) ? String(dayKey || '') : 'Day ' + (n + 1));
}

// The day's calendar date for the day-nav subtext ('Sat 19'), from the trip's
// start — the archived trip when one is passed, else the live designer draft.
// Delegates to the ONE implementation (JournalService.dayDateLabel) so the nav
// and the PDF day pills always read the same date (user request: "we got D1 so
// we need to add a subtext 'Sat 19'"). Empty when the trip has no start.
function _dayDateLabel(dayKey, trip) {
  try {
    var svc = (typeof window !== 'undefined') ? window.JournalService : null;
    if (svc && typeof svc.dayDateLabel === 'function') {
      var start = (typeof svc.readTripStartRaw === 'function') ? svc.readTripStartRaw(trip) : '';
      return svc.dayDateLabel(dayKey, start) || '';
    }
  } catch (_) { /* no bridge → no date, never a guessed one */ }
  return '';
}

function _createEmptyDay(dayKey, title) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.createEmptyDay === 'function') {
    return window.JournalService.createEmptyDay(dayKey, title);
  }
  return {
    title: title || '',
    rating: 0,
    mood: '',
    sleep: '',
    energy: '',
    crewMorale: '',
    crewNotes: '',
    distance: '',
    elevation: '',
    movingTime: '',
    avgPace: '',
    terrain: '',
    waterConsumed: '',
    electrolytes: '',
    springsFound: '',
    hydrationNotes: '',
    plannedWeight: '',
    actualWeight: '',
    gearDelta: '',
    gearNotes: '',
    predictedCondition: '',
    predictedMinTemp: '',
    predictedMaxTemp: '',
    actualCondition: '',
    actualMinTemp: '',
    actualMaxTemp: '',
    weatherNotes: '',
    links: [],
    notes: '',
    tags: [],
    moments: [],
    pitchGround: '',
    pitchWind: '',
    pitchNoise: '',
    pitchSleep: '',
    hazards: []
  };
}

// THE RECORD THE EDITOR IS WRITING BACK INTO, when the Edit Journal modal was
// opened over a finished trip (null for a live trip). The finish teardown clears
// the live journal, so a record's log is edited here and has to land back in the
// record — otherwise the change lived only in a key the NEXT trip owns.
var _archiveEntry = null;

/** EVERY day map an archived record carries, merged into one.
 *  A record can hold its days in more than one home at once (`entry.journal.days`
 *  is the finish path's, `entry.days` is the top-level map other readers use).
 *  Taking only the first home dropped the other days on a write, so every home
 *  contributes and the journal home wins for a day they both name.
 */
function _archiveDaysOf(entry) {
  if (!entry || typeof entry !== 'object') return null;
  var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : null;
  var rv = (entry.review && typeof entry.review === 'object') ? entry.review : null;
  var homes = [entry.journal, entry.journalData, mp && mp.journal, rv && rv.journal,
    entry.days, mp && mp.days, rv && rv.days];
  var out = null;
  for (var i = 0; i < homes.length; i++) {
    var h = homes[i];
    if (!h || typeof h !== 'object' || Array.isArray(h)) continue;
    var days = h.days || h;
    if (!days || typeof days !== 'object' || Array.isArray(days)) continue;
    var keys = Object.keys(days);
    if (!keys.length) continue;
    if (!out) out = {};
    for (var k = 0; k < keys.length; k++) {
      if (!Object.prototype.hasOwnProperty.call(out, keys[k])) out[keys[k]] = days[keys[k]];
    }
  }
  return out;
}

/** The record with this journal state written into it: the finish path's home
 *  (`journal`) AND the top-level day map, because readers look at both
 *  (`atJournalPayloadOf` resolves `entry.days` first; the summary reads
 *  `trip.days`). Days the edit did not touch are carried over, never dropped.
 */
function _archiveNextOf(entry, state) {
  var next = {};
  for (var k in entry) { if (Object.prototype.hasOwnProperty.call(entry, k)) next[k] = entry[k]; }
  var home = (entry.journal && typeof entry.journal === 'object' && !Array.isArray(entry.journal)) ? entry.journal : {};
  var journal = {};
  for (var hk in home) { if (Object.prototype.hasOwnProperty.call(home, hk)) journal[hk] = home[hk]; }
  for (var sk in state) {
    if (!Object.prototype.hasOwnProperty.call(state, sk) || sk === 'days') continue;
    journal[sk] = state[sk];
  }
  var days = _archiveDaysOf(entry) || {};
  var daysNext = {};
  for (var dk in days) { if (Object.prototype.hasOwnProperty.call(days, dk)) daysNext[dk] = days[dk]; }
  var stateDays = state.days || {};
  for (var ek in stateDays) { if (Object.prototype.hasOwnProperty.call(stateDays, ek)) daysNext[ek] = stateDays[ek]; }
  journal.days = daysNext;
  next.journal = journal;
  next.days = daysNext;
  // A rename belongs to the TRIP, not to the journal: the record's title is
  // what history, the summary and the wrap cards read. Only a state that
  // carries a name can rename the record.
  if (Object.prototype.hasOwnProperty.call(state, 'tripName')) {
    next.tripName = state.tripName;
    next.title = state.tripName;
  }
  // The record says it was edited after the trip — the same stamp the pack audit
  // and the post-trip note write (js/trip-record-edit.mjs reads
  // `editedAfterTripAt`). A correction is allowed; an invisible one is not.
  next.editedAfterTripAt = Date.now();
  return next;
}

/** Write the editor's state back into the archived record through the ONE
 *  archived-write seam (`atUpdateArchivedTrip`, which replaces the entry in
 *  place across both history stores). A record that cannot be found is left
 *  alone — the live save has already landed, and an input handler must never
 *  throw over a missing record. Returns how many stores were updated.
 */
function _writeArchiveRecord(state) {
  if (!_archiveEntry || !state || typeof state !== 'object') return 0;
  var updater = (typeof window !== 'undefined' && typeof window.atUpdateArchivedTrip === 'function')
    ? window.atUpdateArchivedTrip : null;
  if (!updater) return 0;
  try {
    var next = _archiveNextOf(_archiveEntry, state);
    var wrote = updater(next, _archiveEntry);
    // Keep the in-memory target in step, so the NEXT save matches in place too.
    if (wrote) _archiveEntry = next;
    return wrote;
  } catch (_) { return 0; }
}

/** The journal's trip-name field IS the trip's name (user request: renaming it
 *  in the journal must repaint the Active Trip hero and the Trip Summary banner,
 *  not only the journal header). Both read the canonical designer draft
 *  (`atHydrateHeaderFromDraft` → `atReadRawTripDraft`; the summary's
 *  `_getDraft`), so the typed name is written there through the ONE draft-key
 *  seam and every live surface is re-hydrated from it. Never throws: an input
 *  handler must not break the editor over a malformed draft.
 */
function _syncTripName(raw) {
  var name = String(raw == null ? '' : raw).trim();
  var wrote = false;
  try {
    var ls = (typeof window !== 'undefined') ? window.localStorage : null;
    var key = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
      ? window.tdDraftKey() : 'td_shell_designer_draft';
    var rawDraft = (ls && key) ? ls.getItem(key) : null;
    if (rawDraft) {
      var draft = JSON.parse(rawDraft);
      if (draft && typeof draft === 'object' && !Array.isArray(draft)) {
        draft.tripName = name;
        // Typed by the user — no longer the designer's generated seed, which
        // tripname.mjs would otherwise re-derive over the user's own name.
        draft.tripNameAuto = false;
        ls.setItem(key, JSON.stringify(draft));
        wrote = true;
      }
    }
  } catch (_) { /* malformed draft — the journal save has already landed */ }
  // Repaint the hero now: it is mounted beside the journal and reads this draft.
  try {
    if (typeof window !== 'undefined' && typeof window.atHydrateHeaderFromDraft === 'function' &&
        typeof document !== 'undefined' && document) {
      // Whole document: the hydrator resolves the one hero + title node and
      // must not depend on which slot currently hosts them.
      window.atHydrateHeaderFromDraft(document);
    }
  } catch (_) { /* the hero repaint is best-effort */ }
  // Other mounted surfaces (Trip Summary) re-read the draft on this event.
  try {
    if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function' &&
        typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('trip:renamed', { detail: { name: name } }));
    }
  } catch (_) {}
  return wrote;
}

function _readState() {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.readJournalState === 'function') {
    return window.JournalService.readJournalState();
  }
  var state = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) state = JSON.parse(raw);
    }
  } catch (_) {}

  if (!state || !state.days) {
    state = {
      version: CURRENT_SCHEMA_VERSION,
      tripName: '',
      tripDesc: '',
      tripPhotoUrl: '',
      activeDay: 'D0',
      days: { D0: _createEmptyDay('D0') }
    };
  }
  if (typeof state.tripName !== 'string') state.tripName = '';
  if (typeof state.tripDesc !== 'string') state.tripDesc = '';
  if (typeof state.tripPhotoUrl !== 'string') state.tripPhotoUrl = '';
  if (!state.activeDay) state.activeDay = 'D0';
  if (!state.days[state.activeDay]) state.days[state.activeDay] = _createEmptyDay(state.activeDay);
  return state;
}

function _saveState(state) {
  if (!state || typeof state !== 'object') return;
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.saveJournalState === 'function') {
    window.JournalService.saveJournalState(state);
  } else {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        state.version = CURRENT_SCHEMA_VERSION;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
    } catch (_) {}
  }
  // Over a finished trip the same edit belongs to the RECORD: the live key is
  // the next trip's, so writing only there loses the change.
  _writeArchiveRecord(state);
  // Notify the Trip Journal Companion (side card) that a field changed so it
  // re-synthesizes from the shared journal state (user request: the modal
  // side card was never updating while the main canvas was edited).
  try {
    if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('journal:saved', { detail: {} }));
    }
  } catch (_) {}
}

function _formatNumber(val) {
  if (val === '' || val == null) return null;
  var clean = String(val).replace(/[^0-9.-]/g, '').trim();
  if (!clean) return null;
  var num = parseFloat(clean);
  return isNaN(num) ? null : num;
}

function _formatUnit(val, unit, fallback) {
  fallback = fallback || 'Not set';
  var n = _formatNumber(val);
  if (n === null) return fallback;
  return n + (unit ? ' ' + unit : '');
}

function _formatElevation(val, fallback) {
  fallback = fallback || 'Not set';
  var n = _formatNumber(val);
  if (n === null) return fallback;
  var sign = n > 0 ? '+' : '';
  return sign + Number(n).toLocaleString() + ' m';
}

function _formatTime(val, fallback) {
  fallback = fallback || 'Not set';
  var n = _formatNumber(val);
  if (n === null) return fallback;
  var h = Math.floor(n);
  var m = Math.round((n - h) * 60);
  return h + 'h ' + (m < 10 ? '0' : '') + m + 'm';
}

function _calculateDelta(planned, actual) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.calculateGearDelta === 'function') {
    return window.JournalService.calculateGearDelta(planned, actual);
  }
  var p = _formatNumber(planned);
  var a = _formatNumber(actual);
  if (p === null || a === null) return '';
  var diff = a - p;
  var sign = diff > 0 ? '+' : '';
  return sign + diff.toFixed(1) + ' kg';
}

function _esc(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Trip context for prefill + 1-Tap chips (user request) ──────────────
// The journal reads the SAME canonical trip draft the designer writes
// (td_shell_designer_draft — JournalService.hydrateJournalFromTrip relies
// on it too), so the editor's trip banner can prefill and the quick-log
// chips can reflect what the trip actually involves (activity, overnight
// camping, hydration plan, forecast rain). Never throws: absence of the
// draft simply yields null and the editor renders its defaults.
function _readJournalTripDraft() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) { return null; }
}

// Curated outdoor cover-photo pool for the 🎲 random button (stable Unsplash
// URLs — same remote-image convention the default journal cover uses).
var JOURNAL_COVER_POOL = [
  'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1486870591958-9b9d0d1dda99?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1447752875215-b2761acb3c5d?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=900&q=80'
];

// Overnight plan: fractional duration (< 1 day) that crosses midnight and
// ends early morning spans two calendar days (journal needs D0 and D1).
function _isOvernightJournalDraft(draft) {
  if (!draft || typeof draft !== 'object') return false;
  if (draft.durationSource === 'overnight' || draft.tripType === 'overnight' ||
      draft.duration === 'overnight' || draft.isOvernight || draft.stayOvernight) return true;
  var days = draft.durationDays;
  if (typeof days !== 'number' || !isFinite(days) || days <= 0 || days >= 1) return false;
  if (!draft.startDate) return false;
  var start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return false;
  var end = new Date(start.getTime() + Math.round(days * 1440) * 60000);
  var sameDay = end.getFullYear() === start.getFullYear() &&
    end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
  return !sameDay && end.getHours() >= 4 && end.getHours() < 12;
}

function _plannedJournalDayCount(draft) {
  var count = 1;
  if (draft && typeof draft.durationDays === 'number' && isFinite(draft.durationDays)) {
    count = Math.max(1, Math.min(14, Math.round(draft.durationDays)));
  }
  if (_isOvernightJournalDraft(draft)) count = Math.max(count, 2);
  return count;
}

// Builds the 1-Tap Quick Log chips for the ACTIVE trip (user request): the
// chips shown must be relevant to the trip's own properties instead of a
// fixed five. Rules stay conservative — each chip only appears when the trip
// plausibly involves it (activity, overnight duration, hydration plan,
// forecast rain). With NO trip context the full default pool renders so the
// field log still offers quick entries out of the box.
function _journalQuickChips(draft, dayData) {
  draft = draft || {};
  dayData = dayData || {};
  var act = String(draft.activity || '').toLowerCase();
  var dur = (typeof draft.durationDays === 'number' && isFinite(draft.durationDays)) ? draft.durationDays : null;
  var cond = String(dayData.predictedCondition || dayData.actualCondition || '').toLowerCase();
  var unknown = !act && dur === null && !draft.hydrationTarget && !draft.waterSources && !draft.electrolytes;
  var wet = /rain|drizzle|shower|snow|storm|sleet|thunder/i.test(cond);
  var isSummit = /hike|trek|trail|backpack|walk|mountaineer|summit|climb|scrambl/i.test(act);
  var isCycle = /cycl|bike|mtb|gravel|spin/i.test(act);
  var isWater = /paddle|kayak|canoe|raft|packraft|swim|row/i.test(act);
  var overnight = _isOvernightJournalDraft(draft) || /camp|bivouac|bivy|overnight|shelter/i.test(act) || (dur !== null && dur >= 1 && isSummit);
  var hasHydrationPlan = !!(draft.hydrationTarget || draft.waterSources || draft.electrolytes ||
    dayData.electrolytes || dayData.hydrationNotes || dayData.waterConsumed);

  var chips = [
    { icon: '⚡', label: 'Good Vibe', text: 'Felt strong & energized' }
  ];
  if (unknown || isSummit) chips.push({ icon: '🏔️', label: 'Summit Reached', text: 'Pass summit reached' });
  if (unknown || overnight) chips.push({ icon: '⛺', label: 'Camp Pitched', text: 'Camp pitched & secured' });
  if (unknown || hasHydrationPlan || isWater || wet) chips.push({ icon: '💧', label: 'Cold Spring Refill', text: 'Clean cold spring refilled' });
  if (unknown || wet || isWater) chips.push({ icon: '🌧️', label: 'Rain Started', text: 'Rain started — pack covers on' });
  if (isCycle && !unknown) chips.push({ icon: '🚵', label: 'Long Climb Done', text: 'Grinded a long climb' });
  return chips;
}

// ── Editor context helpers (plugin gates, day-trip sleep, delta copy) ──

// Hand the app's prefilled value over to the user (JournalService
// .claimPrefilledValues): the moment they supply a field, that field stops
// counting as "app-seeded", so its section can be logged. Provenance used to
// be permanent — a filled Hydration section stayed un-ticked on the section
// pills while this widget's own card said "Done", because the card tested for
// a value and the pills tested for a value the USER owns (user report).
//
// ONLY call this from a write the user caused (an input event, a pill tap, a
// submit, an explicit Autofill). Calling it from a render/mount path would
// re-open the audit-2026-09 J2 bug: an untouched day opening already ticked.
function _claimField(day, field) {
  try {
    var svc = (typeof window !== 'undefined') ? window.JournalService : null;
    if (svc && typeof svc.claimPrefilledValues === 'function') {
      svc.claimPrefilledValues(day, Array.isArray(field) ? field : [field]);
    }
  } catch (_) { /* provenance is best-effort — never block a save */ }
}

function _pluginEnabled(id) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(id);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + id) !== 'false';
    }
  } catch (_) {}
  return true;
}

// A "day trip" (no overnight on trail) comes from the trip draft: camping
// activities are always overnight; otherwise only fractional durations
// (same-day out & back) count as a day trip. No draft → keep the full
// editor (sleep question included).
// Best-effort context attached to every logged moment (user request): the
// trip's area (destination/origin from the draft — the closest "where"
// available offline) and the day's calendar date (trip start + day offset,
// falling back to today when no start date exists).
function _momentCtx(activeDayKey) {
  var draft = _readJournalTripDraft() || {};
  var location = String(draft.destinationName || draft.destination || draft.originName || draft.origin || '').trim();
  var date = '';
  try {
    var idx = parseInt(String(activeDayKey || '').replace(/[^0-9]/g, ''), 10);
    var startMs = Date.parse(draft.startDate || '');
    var d = (!isNaN(startMs) && !isNaN(idx)) ? new Date(startMs + idx * 86400000) : new Date();
    if (!isNaN(d.getTime())) date = (d.getMonth() + 1) + '/' + d.getDate();
  } catch (_) { date = ''; }
  return { location: location, date: date };
}

function _tripIsDayTrip(draft) {
  draft = draft || null;
  if (!draft || typeof draft !== 'object') return false;
  if (_isOvernightJournalDraft(draft)) return false;
  var act = String(draft.activity || '').toLowerCase();
  if (/camp|bivouac|bivy|overnight|shelter/i.test(act)) return false;
  if (typeof draft.durationDays === 'number' && isFinite(draft.durationDays)) {
    return draft.durationDays < 1;
  }
  return false;
}

// Direction-aware copy for the gear delta box (actual − planned). Returns a
// { text, dir } pair: dir is '' (no data), 'under', 'even', or 'over'.
function _deltaRead(deltaVal) {
  if (!deltaVal) return { text: '', dir: '' };
  var n = _formatNumber(deltaVal);
  if (n === null) return { text: '', dir: '' };
  if (n === 0) return { text: '0.0 kg', dir: 'even' };
  if (n < 0) return { text: deltaVal, dir: 'under' };
  return { text: deltaVal, dir: 'over' };
}

function _tt(en, es) {
  return (_locale() === 'es' && es) ? es : en;
}

// ── Gear delta copy (actual − planned), direction-aware ─────────────
function _gearDeltaMsg(deltaVal, dict) {
  var r = _deltaRead(deltaVal);
  if (!r.dir) return _tt('No weight delta calculated', 'Sin diferencia de peso calculada');
  var amt = String(r.text);
  if (r.dir === 'under') return _tt('\u2713 Under planned weight by ' + amt, '\u2713 ' + amt + ' por debajo de lo planeado');
  if (r.dir === 'even') return _tt('On planned weight', 'En el peso planeado');
  return _tt('\u26a0\ufe0f Over planned weight by ' + amt, '\u26a0\ufe0f ' + amt + ' sobre lo planeado');
}
function _gearDeltaVal(deltaVal, dict) {
  return deltaVal || '--';
}

/** The Gear card's "no plan" sentence. Same shape as the Hydration card's, but
 *  it names THIS plan's owner — the checklist — because that is where the
 *  planned weight comes from and where the reader has to go to set it. */
function _gearNoPlanMsg() {
  return _tt('No planned weight — pack the checklist to set it',
    'Sin peso planificado — completa la lista de equipo para definirlo');
}

// ── The Hydration & Nutrition plan, as section 9 needs it ───────────
//
// Section 9's rows are not the user's invention: water, electrolytes, calories,
// protein and food kg are all seeded from the Hydration & Nutrition plan
// (JournalService.hydrateJournalFromTrip -> hydPlan). The card therefore has to
// NAME that plan and compare the day against it, or it is five sliders with no
// question attached (user request: the section should mention meals and needs
// the same plan-vs-actual delta as the gear card, and must not appear at all
// when the plugin is off).
//
// The numbers come from the ONE scenario seam the planner itself uses
// (`HydrationScenarioCalculator.calculate(tripDraftScenario(draft))` — the same
// call the journal's seeding and the full-panel HNP tab make), never from a
// second copy of the formula. The meal picks come from the ONE library seam
// (`MealLibrary.getSelection`), exactly as `_jfHydrationPayload` reads them.
// The plan's water figure: the HUMAN share of the scenario's demand, per day
// for a multi-day trip — not the human + pets trip total. `hydrationTarget` (the
// field this preferred) has no writer any more, so reading it here let the card
// state 0.5 L over a pack row saying 0.4 L for one trip (user report: "they are
// differing"). ONE rule, used by the record's scenario and the live one, so the
// two can never disagree about the same plan.
function _planWaterOf(scen) {
  if (!scen || typeof scen !== 'object') return null;
  if (typeof scen.waterPerDay === 'number' && scen.waterPerDay > 0
      && typeof scen.tripDays === 'number' && scen.tripDays > 1) return scen.waterPerDay;
  if (typeof scen.humanWater === 'number' && scen.humanWater > 0) return scen.humanWater;
  if (typeof scen.totalWater === 'number' && scen.totalWater > 0) return scen.totalWater;
  return null;
}

// `record` is the archived trip when the journal is open over one (the summary
// audit, the Edit Journal modal): that record's own plan and picks ARE the
// trip's answer. The live seams below are keyed by the CURRENT trip, so over a
// finished trip they answered with the next trip's bucket — section 9 read
// "No meals picked — choose them in the Hydration & Nutrition planner" on a
// trip the planner had filled (user report 2026-11).
function _hydrationPlanTargets(record) {
  record = record || _archiveEntry;
  var out = { water: null, electrolytes: null, calories: null, protein: null, foodKg: null, meals: [] };
  var draft = {};
  try { draft = _readJournalTripDraft() || {}; } catch (_) { draft = {}; }
  // THE RECORD'S FINISH SNAPSHOT FIRST (the same `review.hnp` the full panel's
  // HNP tab reads, and that the finish path captured while the plan still
  // described THIS trip).
  var rec = null;
  try {
    if (record && typeof record === 'object') {
      if (record.review && record.review.hnp && typeof record.review.hnp === 'object') rec = record.review.hnp;
      else if (record.hnp && typeof record.hnp === 'object') rec = record.hnp;
    }
  } catch (_) { rec = null; }
  var recScen = (rec && rec.scenario && typeof rec.scenario === 'object' && !rec.scenario.warning)
    ? rec.scenario : null;
  var scen = recScen;
  if (!scen) {
    try {
      var calc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      if (calc && typeof calc.calculate === 'function') {
        var input = (typeof calc.tripDraftScenario === 'function') ? calc.tripDraftScenario(draft) : draft;
        var liveScen = calc.calculate(input) || {};
        // `warning` is the calculator saying it could not derive a scenario; a
        // half-filled scenario would put invented numbers beside the day.
        if (!liveScen.warning) scen = liveScen;
      }
    } catch (_) { /* no calculator yet → the targets stay unknown, not zero */ }
  }
  if (scen) {
    out.water = _formatNumber(_planWaterOf(scen));
    out.electrolytes = _formatNumber(scen.electrolytes);
    out.calories = _formatNumber(scen.humanCalories != null ? scen.humanCalories : scen.totalCalories);
    out.protein = _formatNumber(scen.protein);
    out.foodKg = _formatNumber(scen.foodKg);
  }
  // The planner's per-day water target is the draft's own field; the scenario
  // can be unavailable on early boot while the draft already knows it.
  if (out.water == null && typeof draft.hydrationTarget === 'number' && draft.hydrationTarget > 0) {
    out.water = draft.hydrationTarget;
  }
  // THE RECORD'S OWN PICKS, before the live bucket is asked.
  var recMeals = (rec && Array.isArray(rec.meals)) ? rec.meals : [];
  for (var rmi = 0; rmi < recMeals.length; rmi++) {
    var rMeal = recMeals[rmi] || {};
    var rMealName = String(rMeal.name || '');
    if (!rMealName) continue;
    out.meals.push({
      name: rMealName,
      servings: Number(rMeal.servings) || 1,
      icon: rMeal.icon || '🍽️'
    });
  }
  if (out.meals.length) return out;
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    if (M && typeof M.getSelection === 'function' && typeof M.listLibrary === 'function') {
      // THE BUCKET THE PLANNER WROTE TO (user report: the card said "No meals
      // picked — choose them in the Hydration & Nutrition planner" over a trip
      // that HAD a plan). The panel and the rail badge resolve picks through the
      // CREATED trip draft (`tdReadCreatedDraft`); this card derived the key from
      // the raw designer draft, whose fingerprint changes the moment a field is
      // edited, so the lookup landed on an empty bucket and the plan read as
      // blank. Both are asked, in that order — the first bucket with picks wins,
      // and a trip with genuinely no picks still says so.
      var chosen = null;
      var _drafts = [];
      try {
        if (typeof window.tdReadCreatedDraft === 'function') _drafts.push(window.tdReadCreatedDraft());
      } catch (_cd) { /* no created draft on this host */ }
      _drafts.push(draft);
      for (var _di = 0; _di < _drafts.length && chosen == null; _di++) {
        var key = '';
        try {
          key = (typeof M.surfaceTripKey === 'function') ? M.surfaceTripKey(_drafts[_di] || {})
            : ((typeof M.mealTripKey === 'function') ? M.mealTripKey(_drafts[_di] || {}) : '');
        } catch (_k) { key = ''; }
        if (!key) continue;
        var _picks = {};
        try { _picks = M.getSelection(key) || {}; } catch (_g) { _picks = {}; }
        if (_picks && Object.keys(_picks).length) chosen = _picks;
      }
      if (chosen == null) chosen = {};
      var lib = [];
      try { lib = M.listLibrary() || []; } catch (_l) { lib = []; }
      var byId = {};
      for (var i = 0; i < lib.length; i++) {
        if (lib[i] && lib[i].id) byId[String(lib[i].id)] = lib[i];
      }
      var ids = Object.keys(chosen);
      for (var n = 0; n < ids.length; n++) {
        var servings = Number(chosen[ids[n]]) || 0;
        var entry = byId[String(ids[n])];
        if (!(servings > 0) || !entry) continue;
        var nm = String((entry.en && entry.en.name) || entry.name || '');
        if (!nm) continue;
        out.meals.push({ name: nm, servings: servings, icon: entry.icon || '🍽️' });
      }
    }
  } catch (_) { out.meals = []; }
  return out;
}

/** Plan vs logged for one row of the Hydration card, as { msg, val, dir }. */
function _planVsActual(plan, logged, opts) {
  opts = opts || {};
  var unit = opts.unit || '';
  var ints = opts.round === 'int';
  // `round: 2` is for units the app states to two decimals (kg — the pack's own
  // weights read "2.63", so a delta that said "2.6" would look like a
  // different number). Everything else keeps the 1-decimal default.
  var dp = (opts.round === 2) ? 2 : 1;
  var scale = Math.pow(10, dp);
  var fmt = function (n) {
    var v = ints ? Math.round(n) : Math.round(n * scale) / scale;
    return String(v) + (unit ? ' ' + unit : '');
  };
  var p = _formatNumber(plan);
  var a = _formatNumber(logged);
  if (p == null) {
    return {
      msg: opts.noPlanMsg || _tt('No plan target — set it in the Hydration & Nutrition planner',
        'Sin objetivo — configúralo en el planificador Hidratación y Nutrición'),
      val: '--',
      dir: ''
    };
  }
  if (a == null) {
    return {
      msg: _tt('Plan ' + fmt(p) + ' · nothing logged yet', 'Plan ' + fmt(p) + ' · aún sin registrar'),
      val: '--',
      dir: ''
    };
  }
  var diff = a - p;
  var abs = Math.abs(ints ? Math.round(diff) : Math.round(diff * scale) / scale);
  if (!abs) {
    return { msg: _tt('On plan · ' + fmt(p), 'Según el plan · ' + fmt(p)), val: fmt(0), dir: 'even' };
  }
  var val = (diff > 0 ? '+' : '\u2212') + fmt(abs);
  var msg = diff > 0
    ? _tt('Over plan by ' + fmt(abs) + ' · plan ' + fmt(p), 'Por encima del plan en ' + fmt(abs) + ' · plan ' + fmt(p))
    : _tt('Under plan by ' + fmt(abs) + ' · plan ' + fmt(p), 'Por debajo del plan en ' + fmt(abs) + ' · plan ' + fmt(p));
  return { msg: msg, val: val, dir: diff > 0 ? 'over' : 'under' };
}

/** The FORECAST (the planner's own `predicted*` seed) against the day's
 *  recorded temperatures: ONE short sentence plus the deviation badge beside
 *  it (user request 2026-11-20: the old line was "too verbose and
 *  complicated" — it repeated the delta the badge already showed, then printed
 *  the forecast range twice, e.g. "Δ 0°C vs forecast · Forecast
 *  +11°C…+15°C → +11°C…+15°C"). The number lives in the badge; the
 *  sentence only says how the day landed. A missing forecast or reading still
 *  states which one is missing instead of inventing a delta. */
function _weatherPlanVsActual(dd, d) {
  dd = dd || {};
  d = d || {};
  function num(v) {
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function temp(v) {
    if (v == null) return '';
    var n = Math.round(v);
    return (n > 0 ? '+' : '') + n + '\u00B0C';
  }
  function range(lo, hi) {
    if (lo != null && hi != null) return temp(lo) + '\u2026' + temp(hi);
    return temp(lo != null ? lo : hi);
  }
  var pMin = num(dd.predictedMinTemp);
  var pMax = num(dd.predictedMaxTemp);
  var aMin = num(dd.actualMinTemp);
  var aMax = num(dd.actualMaxTemp);
  var noPlan = _tt('No forecast recorded', 'Sin previsi\u00F3n');
  if (pMin == null && pMax == null) {
    return { msg: noPlan, val: d.notSet };
  }
  var planStr = _tt('Forecast', 'Previsi\u00F3n') + ' ' + range(pMin, pMax);
  if (aMin == null && aMax == null) {
    return { msg: planStr, val: d.notSet };
  }
  var dMin = (pMin != null && aMin != null) ? (aMin - pMin) : null;
  var dMax = (pMax != null && aMax != null) ? (aMax - pMax) : null;
  var worst = 0;
  if (dMin != null && Math.abs(dMin) > Math.abs(worst)) worst = dMin;
  if (dMax != null && Math.abs(dMax) > Math.abs(worst)) worst = dMax;
  // ONE signed spelling for the deviation, used by the sentence and by the
  // badge, so the two can never round or sign it differently.
  var deltaTxt = (worst > 0 ? '+' : (worst < 0 ? '\u2212' : '')) + Math.abs(Math.round(worst)) + '\u00B0C';
  // INSIDE THE BAND THE READER STILL GETS THE NUMBER (user request: "show the
  // delta against the seeded forecast instead of saying 'On plan'").
  var onPlan = Math.abs(worst) <= 2;
  var head = onPlan
    ? _tt('On forecast', 'Seg\u00FAn la previsi\u00F3n')
    : (worst < 0 ? _tt('Colder than forecast', 'M\u00E1s fr\u00EDo que la previsi\u00F3n')
      : _tt('Warmer than forecast', 'M\u00E1s c\u00E1lido que la previsi\u00F3n'));
  return {
    // One short sentence. The badge carries the number and the two ranges are
    // already on this card's own sliders, so repeating either here is noise.
    msg: head,
    val: deltaTxt
  };
}



/** The Meals block of section 9: the plan's own picks, named. */
function _hydrationMealsHtml(targets) {
  var meals = (targets && Array.isArray(targets.meals)) ? targets.meals : [];
  var countTxt;
  var chips = '';
  if (meals.length) {
    var servings = 0;
    for (var i = 0; i < meals.length; i++) {
      var s = Number(meals[i].servings) || 1;
      servings += s;
      chips += '<span class="jw-hyd-meal-chip"><span aria-hidden="true">' + _esc(meals[i].icon || '🍽️') + '</span>' +
        _esc(meals[i].name) + (s > 1 ? ' <b>×' + s + '</b>' : '') + '</span>';
    }
    countTxt = _tt(
      meals.length + (meals.length === 1 ? ' meal' : ' meals') + ' · ' + servings + (servings === 1 ? ' serving' : ' servings'),
      meals.length + (meals.length === 1 ? ' comida' : ' comidas') + ' · ' + servings + (servings === 1 ? ' ración' : ' raciones'));
  } else {
    countTxt = _tt('No meals picked — choose them in the Hydration & Nutrition planner',
      'Sin comidas elegidas — elígelas en el planificador Hidratación y Nutrición');
  }
  var kcal = _formatNumber(targets && targets.calories);
  if (kcal != null && meals.length) countTxt += ' · ' + Math.round(kcal) + ' kcal';
  return '<div class="jw-hyd-meals" id="jw-hyd-meals">' +
    '<div class="jw-hyd-meals-head">' +
      '<span class="jw-hyd-meals-lbl"><span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 3v6a2 2 0 0 0 4 0V3"></path><path d="M10 9v12"></path><path d="M17 3v18"></path><path d="M17 3c1.6 2 1.6 5 0 7"></path></svg></span> ' + _esc(_tt('Meals', 'Comidas')) + '</span>' +
      '<span class="jw-hyd-meals-val" id="jw-hyd-meals-val">' + _esc(countTxt) + '</span>' +
    '</div>' +
    (chips ? '<div class="jw-hyd-meals-list">' + chips + '</div>' : '') +
  '</div>';
}

// ── Story tags: contextual suggestions + chip render ────────────────
function _journalTagSuggestions(dayData, draft) {
  dayData = dayData || {}; draft = draft || {};
  var out = [];
  var mood = String(dayData.mood || '').toLowerCase();
  var act = String(draft.activity || dayData.terrain || '').toLowerCase();
  var cond = String(dayData.predictedCondition || dayData.actualCondition || '').toLowerCase();
  var camping = /camp|bivouac|bivy|overnight|shelter|backpack/i.test(act);
  if (camping) out.push('overnight');
  else if (act) out.push('dayhike');
  if (/great|good|epic/.test(mood)) out.push('goodvibes');
  if (/tired|rough/.test(mood)) out.push('toughday');
  if (/rain|storm|snow|drizzle/i.test(cond)) out.push('wetconditions');
  if (/clear|sun/i.test(cond)) out.push('clearskies');
  var dest = draft.destinationName || draft.destination || draft.originName || draft.origin || '';
  var word = String(dest).trim().split(/\s+/)[0];
  if (word && word.length > 2) out.push(word.toLowerCase().replace(/[^a-z0-9]/g, ''));
  if (Number(dayData.rating) >= 4) out.push('highlight');
  var seen = {};
  var res = [];
  for (var i = 0; i < out.length; i++) {
    var t = out[i];
    if (t && !seen[t]) { seen[t] = 1; res.push(t); }
  }
  return res.slice(0, 6);
}

function _momentMetaHtml(location, date) {
  if (!location && !date) return '';
  return '<span class="moment-meta">' + (location ? '📍 ' + _esc(location) + (date ? ' · ' : '') : '') + (date ? '📅 ' + _esc(date) : '') + '</span>';
}

function _renderJournalTags(tags, suggestions) {
  tags = Array.isArray(tags) ? tags : [];
  suggestions = Array.isArray(suggestions) ? suggestions : [];
  var html = '<div class="jw-tags-current" id="jw-tags-current">';
  if (tags.length === 0) html += '<span class="jw-tags-empty">' + _esc(_tt('No tags yet — tap a suggestion below', 'Aún sin etiquetas — toca una sugerencia')) + '</span>';
  for (var i = 0; i < tags.length; i++) {
    html += '<span class="jw-tag-chip">#' + _esc(tags[i]) +
      '<button type="button" class="jw-tag-remove" data-tag-remove="' + _esc(tags[i]) + '" aria-label="' + _esc(_tt('Remove tag', 'Quitar etiqueta')) + '">✕</button></span>';
  }
  html += '</div>';
  if (suggestions.length > 0) {
    html += '<div class="jw-tag-sug-lbl">' + _esc(_tt('Suggestions', 'Sugerencias')) + '</div><div class="jw-tag-sugs">';
    for (var j = 0; j < suggestions.length; j++) {
      html += '<button type="button" class="jw-tag-sug" data-tag-add="' + _esc(suggestions[j]) + '">#' + _esc(suggestions[j]) + '</button>';
    }
    html += '</div>';
  }
  return html;
}

// ── Editor DOM tweaks: plugin gates, day-trip sleep row, persisted collapse ──
function _journalApplyEditorTweaks(slotEl, opts) {
  opts = opts || {};
  try {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var hidden = {};
    if (opts.crew === false) hidden.crew = 1;
    if (opts.weather === false) hidden.weather = 1;
    if (opts.gear === false) hidden.gear = 1;
    // Hydration & Nutrition IS the Hydration & Nutrition plan's surface: every row
    // in it (water, electrolytes, calories, protein, food) is a field that plan
    // seeds and the meal planner explains. With the plugin off there is no plan
    // to compare against, so the section must not render at all (user report).
    if (opts.hydration === false) hidden.hydration = 1;
    if (opts.pitch === false) hidden.pitch = 1;
    var arts = slotEl.querySelectorAll('article.jcard[data-sec-key]');
    for (var i = 0; i < arts.length; i++) {
      var k = arts[i].getAttribute('data-sec-key');
      if (hidden[k]) { if (arts[i].parentNode) arts[i].parentNode.removeChild(arts[i]); continue; }
      if (opts.collapsedKeys && opts.collapsedKeys.indexOf(k) !== -1) {
        arts[i].classList.add('collapsed');
        var h = arts[i].querySelector('.jcard-head');
        if (h) h.setAttribute('aria-expanded', 'false');
      }
    }
    if (opts.sleepOn === false) {
      var sr = slotEl.querySelector('#jw-sleep-row');
      if (sr && sr.parentNode) sr.parentNode.removeChild(sr);
    }
    var navs = slotEl.querySelectorAll('.jw-toc-link');
    for (var j = 0; j < navs.length; j++) {
      var href = navs[j].getAttribute('href') || '';
      var m = href.match(/sec-(\d+)/);
      if (m) {
        var keyMap = { 1: 'moments', 2: 'vibe', 3: 'activity', 4: 'crew', 5: 'links', 6: 'story', 7: 'weather', 8: 'gear', 9: 'hydration', 10: 'pitch' };
        if (hidden[keyMap[parseInt(m[1], 10)]] && navs[j].parentNode) navs[j].parentNode.removeChild(navs[j]);
      }
    }
  } catch (_) {}
}

// ── Pitch & Camp Comfort section (pitch plugin) ─────────────────────
var PITCH_ROW_DEFS = [
  { field: 'pitchGround', labelEn: 'Ground Comfort', labelEs: 'Confort del Terreno', options: [['Comfortable', 'Cómodo', '😌'], ['Slightly uneven', 'Algo desnivelado', '🪨'], ['Rocky', 'Rocoso', '⛰️'], ['Wet / soggy', 'Húmedo', '💧']] },
  { field: 'pitchWind', labelEn: 'Wind Shelter', labelEs: 'Resguardo del Viento', options: [['Sheltered', 'Resguardado', '🌲'], ['Partly sheltered', 'Semi-resguardado', '🍃'], ['Exposed', 'Expuesto', '💨']] },
  { field: 'pitchNoise', labelEn: 'Night Noise', labelEs: 'Ruido Nocturno', options: [['Very quiet', 'Muy silencioso', '🔕'], ['Some noise', 'Algún ruido', '🌿'], ['Noisy', 'Ruidoso', '🚗']] },
  { field: 'pitchSleep', labelEn: 'Night Sleep', labelEs: 'Descanso Nocturno', options: [['Slept great', 'Dormí genial', '😴'], ['Woke a few times', 'Me desperté varias veces', '🌙'], ['Rough night', 'Mala noche', '😖']] }
];
function _pitchIntro(dict) {
  return '<div class="jw-pitch-intro">' + _esc(_tt('How was the campsite and your night?', '¿Cómo estaba el campamento y tu noche?')) + '</div>';
}
function _pitchMarkup(dayData, dict) {
  dayData = dayData || {};
  // The card asks how the NIGHT at camp went, so a same-day trip has nothing
  // to answer and must not offer it (user request: "show this section if
  // overnight trip"). `_tripIsDayTrip` is the editor's canonical test and
  // answers false with no draft, which keeps the card for an unknown trip.
  if (_tripIsDayTrip(_readJournalTripDraft())) return '';
  var any = !!_sectionDoneByKey(dayData).pitch;
  var html = '<article class="jcard expandable tint-10-slate" id="sec-10" data-sec-key="pitch">' +
    '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
      '<div class="jcard-head-left">' +
        '<span class="sec-num">10</span><span class="icon">⛺</span><h3>' + _esc(dict.sec10Title) + '</h3>' +
      '</div>' +
      '<span class="badge ' + (any ? 'done' : '') + '">' + (any ? _esc(dict.done) : _esc(dict.notSet)) + '</span>' +
      '<span class="chevron" aria-hidden="true">▾</span>' +
    '</div>' +
    '<div class="jcard-body" data-pitch-grp>' +
    _pitchIntro(dict) +
    '<div class="jw-pitch-grid">';
  for (var i = 0; i < PITCH_ROW_DEFS.length; i++) {
    var row = PITCH_ROW_DEFS[i];
    html +=    '<div class="picker-row jwd-pitch-row">' +
      '<span class="picker-lbl">' + _esc(_tt(row.labelEn, row.labelEs)) + '</span>' +
      '<div class="jw-pitch-opts">';
    for (var o = 0; o < row.options.length; o++) {
      var en = row.options[o][0]; var es = row.options[o][1]; var em = row.options[o][2];
      html += '<button type="button" class="jw-pitch-opt' + (dayData[row.field] === en ? ' active' : '') +
        '" data-pitch-field="' + row.field + '" data-pitch-val="' + _esc(en) + '">' +
        '<span class="pill-emo" aria-hidden="true">' + em + '</span>' + _esc(_tt(en, es)) + '</button>';
    }
    html += '</div></div>';
  }
  html += '</div></div>' +
    '<button type="button" class="note-toggle-btn" data-note="n10" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
    '<div class="note-drawer" id="n10"><textarea id="jw-pitch-notes" placeholder="' + _esc(_tt('Camp comfort notes…', 'Notas de confort del campamento…')) + '">' + _esc(dayData.pitchNotes || '') + '</textarea></div>' +
    '</article>';
  return html;
}

// TOC label + chroma + the two externally-targeted ids, keyed by the
// CANONICAL section key. The dict keys keep their historical `secN` names
// (which do not match render position — see the journal audit J12), but the
// ORDER now comes from the canonical model rather than a second hardcoded
// list, so the sidebar, the body numbering and the completeness ticks can no
// longer drift apart.
var TOC_META_BY_KEY = {
  moments:   { dictKey: 'sec3Toc',  chroma: 1 },
  vibe:      { dictKey: 'sec1Toc',  chroma: 2, active: true },
  activity:  { dictKey: 'sec2Toc',  chroma: 3 },
  crew:      { dictKey: 'sec4Toc',  chroma: 4 },
  links:     { dictKey: 'sec5Toc',  chroma: 5, domId: 'toc-links' },
  story:     { dictKey: 'sec6Toc',  chroma: 6 },
  weather:   { dictKey: 'sec7Toc',  chroma: 7 },
  gear:      { dictKey: 'sec8Toc',  chroma: 8 },
  hydration: { dictKey: 'sec9Toc',  chroma: 9 },
  pitch:     { dictKey: 'sec10Toc', chroma: 10 }
};
var TOC_DOM_IDS_BY_KEY = { moments: 'toc-moments' };

/**
 * The progressive TOC sidebar. `done` per entry comes from the canonical
 * section model (audit 2026-09 J3); the GEAR entry keeps its `warn` state
 * when the day has a plan-vs-actual weight delta.
 * @param {object} dict     resolved widget dictionary
 * @param {object} dayData
 * @param {string} deltaVal gear delta string ('' when not calculable)
 * @returns {string} HTML
 */
// Render order, matching JournalService.JOURNAL_SECTIONS. Kept locally so the
// sidebar always renders (the service bridge can be absent during the
// pre-load race, and a missing bridge must never blank the section list).
var TOC_ORDER = ['moments', 'vibe', 'activity', 'crew', 'links', 'story', 'weather', 'gear', 'hydration', 'pitch'];

/**
 * The canonical per-section completeness map for a day, keyed by
 * `JOURNAL_SECTIONS` key — ONE model decides this
 * (JournalService.sectionStatusForDay), so the TOC, the section cards and the
 * section pills can never disagree. The cards used to run their own presence
 * tests, which read "Done" for a value the APP had seeded on a day the user
 * had not logged (user report: a filled Hydration section showed Done on the
 * card but stayed un-ticked on the section pills).
 *
 * An absent bridge yields an empty map (everything un-ticked) rather than a
 * second guess at the rules.
 * @param {object} dayData
 * @returns {Object<string, boolean>}
 */
function _sectionDoneByKey(dayData) {
  var out = {};
  try {
    var svc = (typeof window !== 'undefined') ? window.JournalService : null;
    if (!svc || typeof svc.sectionStatusForDay !== 'function') return out;
    var status = svc.sectionStatusForDay(dayData || {}, _pluginEnabled);
    var list = status.sections || [];
    for (var i = 0; i < list.length; i++) out[list[i].key] = !!list[i].done;
  } catch (_) { out = {}; }
  return out;
}

function _tocNavHtml(dict, dayData, deltaVal) {
  var svc = (typeof window !== 'undefined' && window.JournalService) ? window.JournalService : null;
  var doneByKey = _sectionDoneByKey(dayData);
  // The enabled-plugin set decides which entries appear, exactly as the
  // canonical model decides which sections count.
  var order = (svc && Array.isArray(svc.JOURNAL_SECTIONS))
    ? svc.JOURNAL_SECTIONS.map(function (x) { return x.key; })
    : TOC_ORDER;

  var html = '<!-- Chromatic Mini-TOC Sidebar (Collapsible) -->' +
    '<nav class="jw-toc-sidebar" id="jw-toc-sidebar-el" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.sectionsAria', 'Journal sections')) || 'Journal sections')) + '">' +
      '<div class="jw-toc-head">' +
        '<span>' + _esc(dict.progressiveToc) + '</span>' +
        '<button type="button" class="jw-toc-collapse-toggle" id="jw-toc-collapse-btn" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.toggleTocAria', 'Toggle TOC Sidebar')) || 'Toggle TOC Sidebar')) + '" title="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.toggleTocTitle', 'Collapse / Expand TOC')) || 'Collapse / Expand TOC')) + '">▾</button>' +
      '</div>';
  for (var i = 0; i < order.length; i++) {
    var key = order[i];
    var meta = TOC_META_BY_KEY[key];
    if (!meta) continue;
    // `gate` is the canonical plugin id; the sidebar hides a section whose
    // plugin is off, matching the section articles the editor strips.
    var gate = (svc && Array.isArray(svc.JOURNAL_SECTIONS))
      ? (svc.JOURNAL_SECTIONS[i] || {}).gate
      : ({ crew: 'adventureTeam', weather: 'weather', gear: 'gearManager', pitch: 'pitch' })[key];
    if (gate && !_pluginEnabled(gate)) continue;
    // The Pitch entry follows its card: a same-day trip has no night to log,
    // so the sidebar must not offer a jump to a section that is not there.
    if (key === 'pitch' && _tripIsDayTrip(_readJournalTripDraft())) continue;
    var done = !!doneByKey[key];
    var cls = 'jw-toc-link';
    if (meta.active) cls += ' active';
    if (done) cls += ' done';
    if (key === 'gear' && !done && deltaVal) cls += ' warn';
    var domId = meta.domId || TOC_DOM_IDS_BY_KEY[key];
    html += '<a href="#sec-' + (i + 1) + '" class="' + cls + '"' +
      (domId ? ' id="' + domId + '"' : '') + '>' +
      '<span class="dot" style="color:var(--td-chroma-' + meta.chroma + '); background:var(--td-chroma-' + meta.chroma + ')"></span>' +
      '<span>' + _esc(dict[meta.dictKey]) + '</span></a>';
  }
  return html + '</nav>';
}

function _mountJournalSummaryEdit(slotEl, props, dict, state, activeDayKey, dayData) {
  var tripName = state.tripName || (dict.widgetTitle || 'Trail Journal');
  var ratingVal = Number(dayData.rating) || 5;
  var distNum = _formatNumber(dayData.distance) || '';
  var elevNum = _formatNumber(dayData.elevation) || '';
  var moodStr = dayData.mood || 'Epic';
  var notesStr = dayData.notes || '';
  var actualWt = _formatNumber(dayData.actualWeight) || '';
  var plannedWt = _formatNumber(dayData.plannedWeight) || '';

  var html = '<div class="journal-summary-card jsc-edit-mode" style="padding:16px;">' +
    '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">' +
      '<div style="display:flex; align-items:center; gap:8px;">' +
        '<span style="font-size:16px;">✏️</span>' +
        '<strong style="font-size:13px; color:#fff;">Edit Day Log (' + _esc(_dayLabel(activeDayKey)) + ')</strong>' +
      '</div>' +
      '<button type="button" class="panel-btn panel-btn-ghost panel-btn-sm" data-jse-action="cancel" style="padding:2px 8px; font-size:11px;">✕ Cancel</button>' +
    '</div>' +
    '<form id="jsc-inline-form" style="display:flex; flex-direction:column; gap:10px;">' +
      '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">' +
        '<div>' +
          '<label style="font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8);">Trail Mood</label>' +
          '<input type="text" name="mood" value="' + _esc(moodStr) + '" class="jfe-input" style="width:100%; padding:6px 8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:11.5px;" />' +
        '</div>' +
        '<div>' +
          '<label style="font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8);">Rating (1-5 ★)</label>' +
          '<input type="number" name="rating" min="1" max="5" step="0.5" value="' + ratingVal + '" class="jfe-input" style="width:100%; padding:6px 8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:11.5px;" />' +
        '</div>' +
        '<div>' +
          '<label style="font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8);">Distance (km)</label>' +
          '<input type="number" name="distance" step="0.1" value="' + distNum + '" placeholder="12.0" class="jfe-input" style="width:100%; padding:6px 8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:11.5px;" />' +
        '</div>' +
        '<div>' +
          '<label style="font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8);">Elevation (m)</label>' +
          '<input type="number" name="elevation" value="' + elevNum + '" placeholder="450" class="jfe-input" style="width:100%; padding:6px 8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:11.5px;" />' +
        '</div>' +
      '</div>' +
      '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">' +
        '<div>' +
          '<label style="font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8);">Distance (km)</label>' +
          '<input type="number" name="distance" step="0.1" value="' + distNum + '" placeholder="12.0" class="jfe-input" style="width:100%; padding:6px 8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:11.5px;" />' +
        '</div>' +
        '<div>' +
          '<label style="font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8);">Elevation (m)</label>' +
          '<input type="number" name="elevation" value="' + elevNum + '" placeholder="450" class="jfe-input" style="width:100%; padding:6px 8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:11.5px;" />' +
        '</div>' +
      '</div>' +
      '<div>' +
        '<label style="font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8);">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.fieldReflections', 'Field Reflections / Highlights')) || 'Field Reflections / Highlights') + '</label>' +
        '<textarea name="notes" rows="3" class="jfe-input" style="width:100%; padding:6px 8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:11.5px; resize:vertical;">' + _esc(notesStr) + '</textarea>' +
      '</div>' +
      '<div style="display:flex; gap:8px; margin-top:4px;">' +
        '<button type="submit" class="jf-btn jf-btn-primary" style="flex:1; padding:8px; background:#10b981; border-color:#10b981; color:#fff; font-weight:700; font-size:11.5px;">💾 ' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.saveLog', 'Save Log')) || 'Save Log') + '</button>' +
        '<button type="button" class="jf-btn jf-btn-secondary" data-jse-action="cancel" style="padding:8px 12px; font-size:11.5px;">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.cancel', 'Cancel')) || 'Cancel') + '</button>' +
      '</div>' +
      '<div class="jf-actions" style="margin-top:6px; border-top:1px solid rgba(255,255,255,0.1); padding-top:6px;">' +
        '<button type="button" class="jf-btn jf-btn-ghost" id="jsc-export-log-btn" style="padding:6px 10px; font-size:11px;">📤 ' + _esc(_tt('Export log', 'Exportar registro')) + '</button>' +
      '</div>' +
    '</form>' +
  '</div>';

  slotEl.innerHTML = html;

  // Wire Cancel
  var cancelBtns = slotEl.querySelectorAll('[data-jse-action="cancel"]');
  for (var ci = 0; ci < cancelBtns.length; ci++) {
    cancelBtns[ci].addEventListener('click', function() {
      _mountJournalSummaryWidget(slotEl, props, dict, state, activeDayKey, dayData);
    });
  }

  // Wire Export
  var exportBtn = slotEl.querySelector('#jsc-export-log-btn');
  if (exportBtn) {
    exportBtn.addEventListener('click', function () {
      var text = _exportJournalText(state, activeDayKey, dict);
      _downloadTextBlob(text, 'journal-' + _esc(activeDayKey) + '.txt');
    });
  }

  // Wire Submit
  var form = slotEl.querySelector('#jsc-inline-form');
  if (form) {
    form.addEventListener('submit', function(e) {
      if (e && e.preventDefault) e.preventDefault();
      var formData = new FormData(form);
      dayData.mood = formData.get('mood') || moodStr;
      dayData.rating = parseFloat(formData.get('rating')) || ratingVal;
      dayData.distance = parseFloat(formData.get('distance')) || distNum;
      dayData.elevation = parseFloat(formData.get('elevation')) || elevNum;
      dayData.notes = formData.get('notes') || '';
      // The inline summary form only submits these five fields, so it claims
      // only those — the rest of the day's prefills stay the app's.
      _claimField(dayData, ['mood', 'rating', 'distance', 'elevation', 'notes']);

      state.days[activeDayKey] = dayData;
      _saveState(state);

      if (typeof window !== 'undefined') {
        if (typeof window.globalShowToast === 'function') {
          try { window.globalShowToast((window.globalT&&window.globalT('toast.journal.saved','Trip log saved ✓'))||'Trip log saved ✓'); } catch (_) {}
        }
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          try { window.dispatchEvent(new CustomEvent('journal:saved', { detail: { day: activeDayKey, data: dayData } })); } catch (_) {}
        }
      }

      _mountJournalSummaryWidget(slotEl, props, dict, state, activeDayKey, dayData);
    });
  }
}

function _mountJournalSummaryWidget(slotEl, props, dict, state, activeDayKey, dayData) {
  // ARCHIVED trip (props.trip — Trip Details opened from the history surfaces):
  // `state` is the LIVE trip's journal, so a preview that ignores props.trip
  // renders the current session's days under the requested trip's title. The
  // full companion (_mountJournalFullSummary) already prefers the archived
  // days; the same rule applies here — the trip's own day entry WINS and its
  // day keys define the row. Day switching on an archived trip is view-only:
  // it must not write the browsed day back into the live journal.
  var trip = (props && (props.trip || props.tripObj)) || null;
  var isHistorical = !!trip;
  var tripDayKeys = null;
  if (trip) {
    if (trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
      tripDayKeys = Object.keys(trip.days);
    } else if (Array.isArray(trip.days) && trip.days.length) {
      tripDayKeys = trip.days.map(function (_, di) { return 'D' + (di + 1); });
    }
    if (tripDayKeys && tripDayKeys.length && tripDayKeys.indexOf(activeDayKey) < 0) {
      activeDayKey = tripDayKeys[0];
    }
    if (trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
      var tDay = trip.days[activeDayKey];
      if (tDay && typeof tDay === 'object') {
        var merged = {};
        var mk;
        for (mk in dayData) { if (Object.prototype.hasOwnProperty.call(dayData, mk)) merged[mk] = dayData[mk]; }
        var tk;
        for (tk in tDay) { if (Object.prototype.hasOwnProperty.call(tDay, tk)) merged[tk] = tDay[tk]; }
        dayData = merged;
      }
    }
  }
  var tripName = (trip && (trip.name || trip.title || trip.activity || trip.locationName))
    || state.tripName || (dict.widgetTitle || 'Trail Journal');
  var tripPhoto = (trip && (trip.photoUrl || trip.coverPhoto || trip.photo))
    || state.tripPhotoUrl || 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=900&q=80';
  var ratingVal = Number(dayData.rating) || 0;
  var deltaVal = _calculateDelta(dayData.plannedWeight, dayData.actualWeight);
  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];

  // ── The trip's FORECAST, on the summary card ─────────────────────────────
  // The card states the walk, the pack delta and the water; the sky the day was
  // planned for is the trip's own premise and belongs beside them (user request:
  // "carry the trip forecast into the Journal Summary"). The doors are the
  // editor's — the day's own predicted rows first, then the live trip's forecast
  // cache through the ONE seam, then the weather an archived record captured —
  // so the summary cannot describe a forecast the Weather card never had.
  var forecastDay = {};
  for (var fdk in dayData) {
    if (Object.prototype.hasOwnProperty.call(dayData, fdk)) forecastDay[fdk] = dayData[fdk];
  }
  // ARCHIVED: the record's own captured weather, and nothing else. A live seed
  // here would paint the current trip's forecast over a closed one.
  if (trip) _seedWeatherFromRecord(forecastDay, trip);
  else _seedWeatherFromTripPlan(forecastDay, activeDayKey);
  var fcMin = _formatNumber(forecastDay.predictedMinTemp);
  var fcMax = _formatNumber(forecastDay.predictedMaxTemp);
  var fcCondTxt = String(forecastDay.predictedCondition || '').trim();
  var forecastHtml = '';
  if (fcCondTxt || fcMin != null || fcMax != null) {
    var fcRangeTxt = (fcMin != null || fcMax != null)
      ? (fcMin != null ? Math.round(fcMin) + '\u00B0' : '--')
        + '\u2026' + (fcMax != null ? Math.round(fcMax) + '\u00B0' : '--')
      : '';
    // …and how far the day landed from it, through the SAME seam the Weather
    // card uses — one delta rule, two surfaces.
    var fcHasReading = _formatNumber(forecastDay.actualMinTemp) != null
      || _formatNumber(forecastDay.actualMaxTemp) != null;
    var fcDeltaTxt = fcHasReading ? _weatherPlanVsActual(forecastDay, dict).val : '';
    forecastHtml = '<div class="jsc-forecast-line" role="group" aria-label="' +
        _esc(_tt('Trip forecast', 'Previsi\u00F3n del viaje')) + '">' +
      '<span class="jsc-fc-label">\uD83C\uDF24\uFE0F ' + _esc(_tt('Forecast', 'Previsi\u00F3n')) + '</span>' +
      (fcCondTxt ? '<span class="jsc-fc-cond">' + _esc(fcCondTxt) + '</span>' : '') +
      (fcRangeTxt ? '<span class="jsc-fc-range">' + _esc(fcRangeTxt) + '</span>' : '') +
      (fcDeltaTxt ? '<span class="jsc-fc-delta">\u0394 ' + _esc(fcDeltaTxt) + '</span>' : '') +
      '</div>';
  }

  var dayKeys = (tripDayKeys && tripDayKeys.length) ? tripDayKeys : Object.keys(state.days || {}).sort();
  if (dayKeys.length === 0) dayKeys = ['D0', 'D1', 'D2'];

  var daysRowHtml = '<div class="jsc-days-row">';
  for (var i = 0; i < dayKeys.length; i++) {
    var k = dayKeys[i];
    var d = state.days[k] || {};
    var distStr = _formatNumber(d.distance) != null ? _formatNumber(d.distance).toFixed(1) + 'k' : '--';
    var isAct = (k === activeDayKey);
    daysRowHtml += '<button type="button" class="jsc-day-chip ' + (isAct ? 'active' : '') + '" data-jsc-day="' + _esc(k) + '">' +
      _esc(_dayLabel(k)) + ' <span class="km">' + _esc(distStr) + (isAct ? ' ★' : '') + '</span>' +
      '</button>';
  }
  daysRowHtml += '</div>';

  var highlightText = dayData.notes || (moments.length > 0 ? moments[moments.length - 1].text : 'Field log summary active. Tap to inspect details in the side panel.');
  var highlightTime = (moments.length > 0 && moments[moments.length - 1].time) ? moments[moments.length - 1].time : 'Logged';

  var html = '<div class="journal-summary-card" id="jsc-card-root" role="region" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.trailJournalSummaryAria', 'Trail Journal Summary')) || 'Trail Journal Summary')) + '">' +
    '<!-- Photo Banner Header -->' +
    '<div class="jsc-cover-banner" style="background-image:url(\'' + _esc(tripPhoto) + '\');">' +
      '<div class="jsc-cover-overlay"></div>' +
      '<div class="jsc-cover-content">' +
        '<div class="jsc-trip-badge-wrap">' +
          '<div class="jsc-icon-badge">📓</div>' +
          '<div class="jsc-banner-titles">' +
            '<h3>' + _esc(tripName) + '</h3>' +
            '<p>' + _esc(_dayLabel(activeDayKey)) + ' · ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.tripSummary', 'Trip Summary')) || 'Trip Summary')) + '</p>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:6px;">' +
          (isHistorical ? '' : '<button type="button" class="jsc-btn-edit" data-jsc-action="edit" title="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.editLog', 'Edit Log')) || 'Edit Log')) + '" style="background:rgba(255,255,255,0.15); border:1px solid rgba(255,255,255,0.25); color:#fff; border-radius:99px; padding:3px 9px; font-size:10.5px; font-weight:700; cursor:pointer;">✏️ ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('common.edit', 'Edit')) || 'Edit')) + '</button>') +
          '<div class="jsc-status-pill"><span>★</span><span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.summary', 'Summary')) || 'Summary')) + '</span></div>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- Body -->' +
    '<div class="jsc-body">' +
      daysRowHtml +

      '<!-- Sparkline Elevation Strip -->' +
      '<div class="jsc-sparkline-strip">' +
        '<div class="jsc-sparkline-data">' +
          '<span class="jsc-spark-label">⛰️ Elevation</span>' +
          '<span class="jsc-spark-val">' + _esc(_formatElevation(dayData.elevation, '--')) + '</span>' +
        '</div>' +
        '<svg class="jsc-svg-chart" viewBox="0 0 200 40" preserveAspectRatio="none">' +
          '<defs><linearGradient id="jscGrad" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#06b6d4" stop-opacity="0.4"/><stop offset="100%" stop-color="#06b6d4" stop-opacity="0.0"/></linearGradient></defs>' +
          '<path d="M0,35 Q30,30 60,18 T120,8 T160,22 T200,28 L200,40 L0,40 Z" fill="url(#jscGrad)"/>' +
          '<path d="M0,35 Q30,30 60,18 T120,8 T160,22 T200,28" fill="none" stroke="#06b6d4" stroke-width="2.5" stroke-linecap="round"/>' +
          '<circle cx="120" cy="8" r="3.5" fill="#38bdf8" stroke="#fff" stroke-width="1.5"/>' +
        '</svg>' +
        '<div class="jsc-sparkline-data" style="text-align:right;">' +
          '<span class="jsc-spark-label">Rating</span>' +
          '<span class="jsc-spark-val" style="color:#facc15; font-size:13px;">' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★' : '--') + '</span>' +
        '</div>' +
      '</div>' +

      '<!-- Highlight Snippet Box -->' +
      '<div class="jsc-highlight-box">' +
        '<div class="jsc-highlight-meta">' +
          '<span class="jsc-vibe-badge">🔥 ' + _esc(dayData.mood || 'Trail Vibe') + '</span>' +
          '<span class="jsc-time">' + _esc(highlightTime) + '</span>' +
        '</div>' +
        '<p class="jsc-quote">"' + _esc(highlightText.length > 140 ? highlightText.substring(0, 140) + '…' : highlightText) + '"</p>' +
      '</div>' +

      '<!-- Key Metrics Grid -->' +
      '<div class="jsc-metrics-grid">' +
        '<div class="jsc-metric-card"><div class="jsc-metric-label">📏 Distance</div><div class="jsc-metric-val cyan">' + _esc(_formatUnit(dayData.distance, 'km', '--')) + '</div></div>' +
        '<div class="jsc-metric-card"><div class="jsc-metric-label">⛰️ Gain</div><div class="jsc-metric-val green">' + _esc(_formatElevation(dayData.elevation, '--')) + '</div></div>' +
        '<div class="jsc-metric-card"><div class="jsc-metric-label">🎒 Delta</div><div class="jsc-metric-val amber">' + _esc(deltaVal || '--') + '</div></div>' +
        '<div class="jsc-metric-card"><div class="jsc-metric-label">💧 Water</div><div class="jsc-metric-val">' + _esc(_formatUnit(dayData.waterConsumed, 'L', '--')) + '</div></div>' +
      '</div>' +
      forecastHtml +
    '</div>' +

    '<!-- Footer -->' +
    '<div class="jsc-footer">' +
      '<div class="jsc-tags-row">' +
        '<span class="jsc-mini-tag">📸 ' + links.length + ' Photos</span>' +
        '<span class="jsc-mini-tag">📍 ' + moments.length + ' Waypoints</span>' +
      '</div>' +
      '<div class="jsc-cta-link" data-jsc-action="inspect-panel">' +
        '<span>Inspect Summary Panel</span>' +
        '<span>→</span>' +
      '</div>' +
    '</div>' +
  '</div>';

  slotEl.innerHTML = html;

  // Wire Day Chip Clicks
  var dayBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jsc-day]') : [];
  for (var db = 0; db < dayBtns.length; db++) {
    (function(btn) {
      if (btn && btn.addEventListener) {
        btn.addEventListener('click', function(e) {
          if (e && e.stopPropagation) e.stopPropagation();
          var targetDay = btn.getAttribute('data-jsc-day');
          if (targetDay) {
            // Live journal: the chosen day is a user preference worth keeping.
            // Archived trip: view-only — writing here would stamp the browsed
            // archived day onto the CURRENT trip's journal.
            if (!isHistorical) {
              state.activeDay = targetDay;
              _saveState(state);
            }
            mountJournalWidget(slotEl, Object.assign({}, props, { activeDay: targetDay }));
          }
        });
      }
    })(dayBtns[db]);
  }

  // Wire Edit Button Clicks
  var editBtn = slotEl.querySelector ? slotEl.querySelector('[data-jsc-action="edit"]') : null;
  if (editBtn && editBtn.addEventListener) {
    editBtn.addEventListener('click', function(e) {
      if (e && e.stopPropagation) e.stopPropagation();
      // Active Trip canvas cards are summary-only. Their Edit action opens
      // the existing full Journal editor instead of creating an inline
      // second editor inside the canvas grid.
      if (props.activeTripSummary && typeof window !== 'undefined' &&
          typeof window.globalShowPanel === 'function') {
        try {
          window.globalShowPanel('journal', {
            mode: 'edit',
            tool: true,
            activeDay: activeDayKey,
            opener: editBtn,
          });
          return;
        } catch (_) {}
      }
      // Preserve the standalone/dashboard widget's established inline edit
      // behavior for surfaces that do not opt into Active Trip parity.
      _mountJournalSummaryEdit(slotEl, props, dict, state, activeDayKey, dayData);
    });
  }

  // Wire Card / CTA Click to open Right Inspector in Summary Mode
  var cardRoot = slotEl.querySelector ? slotEl.querySelector('#jsc-card-root') : null;
  if (cardRoot && cardRoot.addEventListener) {
    cardRoot.addEventListener('click', function(e) {
      var target = e.target;
      if (target && (target.closest('[data-jsc-day]') || target.closest('[data-jsc-action="edit"]'))) return;
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try {
          window.globalRightInspector.mountPanel('journal', { mode: 'summary', activeDay: activeDayKey, readOnly: true });
        } catch (_) {}
      }
    });
  }
}

function _exportJournalText(state, activeDayKey, dict) {
  var d = state.days && state.days[activeDayKey];
  if (!d) return '';
  var lines = [];
  lines.push('Trip Journal — ' + (state.tripName || dict.widgetTitle || '') + ' :: ' + activeDayKey);
  lines.push('Mood: ' + (d.mood || '-'));
  lines.push('Rating: ' + (Number(d.rating) || '-') + ' / 5');
  lines.push('Distance: ' + _formatUnit(d.distance, 'km', '-'));
  lines.push('Elevation: ' + _formatElevation(d.elevation, '-'));
  lines.push('Moving time: ' + _formatTime(d.movingTime, '-'));
  lines.push('Sleep: ' + _formatUnit(d.sleep, 'h', '-'));
  lines.push('Energy: ' + _formatUnit(d.energy, '%', '-'));
  lines.push('Actual weight: ' + _formatUnit(d.actualWeight, 'kg', '-'));
  lines.push('Notes: ' + (d.notes || '-'));
  if (Array.isArray(d.moments) && d.moments.length > 0) {
    lines.push('Moments:');
    d.moments.forEach(function(m){ lines.push('  - ' + (m.time || '') + ' ' + (m.icon || '') + ' ' + (m.text || '')); });
  }
  if (Array.isArray(d.tags) && d.tags.length > 0) {
    lines.push('Tags:');
    d.tags.forEach(function(t){ lines.push('  - #' + t); });
  }
  if (Array.isArray(d.hazards) && d.hazards.length > 0) {
    lines.push('Hazards:');
    d.hazards.forEach(function(h){ lines.push('  - 🚩 ' + h); });
  }
  return lines.join('\n') + '\n';
}

function _downloadTextBlob(text, filename) {
  try {
    var blob = new window.Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = window.URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || 'journal-export.txt';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(function () {
      document.body.removeChild(a);
      try { window.URL.revokeObjectURL(url); } catch (_) {}
    }, 0);
  } catch (_) {}
}

/**
 * THE RECORD'S OWN JOURNAL, when the caller hands one over.
 *
 * A finished trip's live journal is cleared at finish, so the editor the wrap
 * hub opens would render an empty day — every field "Not set" — over a trip
 * whose log was saved in its archive entry (user request: "keep this panel, we
 * only need to fill it in with the data we saved during the trip"). The seed
 * is normalized exactly like storage is, so every field exists and no render
 * path can read `undefined`.
 */
function _seedState(journal) {
  if (!journal || typeof journal !== 'object') return null;
  try {
    if (typeof window !== 'undefined' && window.JournalService &&
        typeof window.JournalService.migrateJournalState === 'function') {
      var migrated = window.JournalService.migrateJournalState(journal);
      if (migrated && migrated.days && Object.keys(migrated.days).length) return migrated;
    }
  } catch (_) { /* the local normalizer below answers */ }
  var days = (journal.days && typeof journal.days === 'object' && !Array.isArray(journal.days))
    ? journal.days : null;
  if (!days || !Object.keys(days).length) return null;
  var out = {
    version: CURRENT_SCHEMA_VERSION,
    // A record can carry the name under any of the archive's aliases; the same
    // reader the summary uses, so the journal cannot open nameless over a trip
    // the summary named.
    tripName: journal.tripName || journal.title || journal.name || '',
    tripDesc: journal.tripDesc || journal.desc || journal.description || '',
    tripPhotoUrl: journal.tripPhotoUrl || journal.photoUrl || journal.coverPhoto || '',
    activeDay: journal.activeDay || '',
    days: {}
  };
  for (var k in days) {
    if (!Object.prototype.hasOwnProperty.call(days, k)) continue;
    out.days[k] = Object.assign(_createEmptyDay(k), days[k] || {});
  }
  if (!out.activeDay || !out.days[out.activeDay]) out.activeDay = Object.keys(out.days)[0];
  return out;
}

/** A finished trip's WEATHER, for the editor's Weather card (user request:
 *  "we need to fill in this with the real conditions"). The record keeps the
 *  snapshot the finish path captured (`weather` / `missionParams.weather` /
 *  `review.weather`), so a journal opened over that record states the trip's
 *  own condition and temperatures instead of four empty controls. Only blanks
 *  are filled, and only the FORECAST rows: the actual rows stay the user's to
 *  confirm. A live mount has no record and is untouched.
 */
function _seedWeatherFromRecord(dayData, entry) {
  if (!dayData || typeof dayData !== 'object' || !entry || typeof entry !== 'object') return;
  if (dayData.predictedCondition && _formatNumber(dayData.predictedMinTemp) != null &&
      _formatNumber(dayData.predictedMaxTemp) != null) return;
  var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : {};
  var rv = (entry.review && typeof entry.review === 'object') ? entry.review : {};
  var wx = entry.weather || mp.weather || rv.weather || entry || null;
  if (Array.isArray(wx)) wx = wx[0];
  if (!wx || typeof wx !== 'object') return;
  // Shapes in the wild: the weather bridge's `{ current }`, a payload's `daily`
  // list, the planner's `{ peak, cold }`, and this widget's own
  // `{ condition, tempMin, tempMax }`. Reading only the first is why a trip
  // whose forecast WAS in hand still opened the card at "No forecast recorded".
  var daily = Array.isArray(wx.daily) ? wx.daily : (Array.isArray(wx.days) ? wx.days : null);
  var cur = (wx.current && typeof wx.current === 'object' && !Array.isArray(wx.current)) ? wx.current
    : ((daily && daily[0]) || wx);
  var peak = (cur.peak && typeof cur.peak === 'object') ? cur.peak : {};
  var cold = (cur.cold && typeof cur.cold === 'object') ? cur.cold : {};
  var cond = cur.condition || peak.condition || wx.condition || '';
  var hiRaw = cur.tempMax != null ? cur.tempMax
    : (cur.high != null ? cur.high
      : (peak.temp != null ? peak.temp
        : (cur.temp != null ? cur.temp : (wx.tempHigh != null ? wx.tempHigh : wx.tempMax))));
  var loRaw = cur.lo != null ? cur.lo
    : (cur.tempMin != null ? cur.tempMin
      : (cold.temp != null ? cold.temp : (wx.tempLow != null ? wx.tempLow : wx.lo)));
  var hi = _formatNumber(hiRaw);
  var lo = _formatNumber(loRaw);
  if (!dayData.predictedCondition && cond) dayData.predictedCondition = String(cond);
  if (_formatNumber(dayData.predictedMinTemp) == null && lo != null) {
    dayData.predictedMinTemp = String(Math.round(lo));
  }
  if (_formatNumber(dayData.predictedMaxTemp) == null && hi != null) {
    dayData.predictedMaxTemp = String(Math.round(hi));
  }
}

/** A LIVE trip whose forecast the designer already fetched: fill the Weather
 *  card's FORECAST rows from that same cache (user report: the card opened
 *  "Not set" with "No forecast recorded" beside it over a trip the Conditions
 *  card was already forecasting). The resolution lives in ONE seam —
 *  JournalService.tripWeatherSeed — so this card and the hydration seed cannot
 *  state two different forecasts. Only BLANKS are filled, and only the
 *  predicted rows: the card reads those as "Forecast", never as a logged
 *  reading, and anything the user confirmed stays.
 */
function _seedWeatherFromTripPlan(dayData, dayKey) {
  if (!dayData || typeof dayData !== 'object') return;
  try {
    if (typeof window === 'undefined' || !window.JournalService
        || typeof window.JournalService.tripWeatherSeed !== 'function') return;
    var idx = parseInt(String(dayKey == null ? 'D0' : dayKey).replace(/^D/, ''), 10);
    var seed = window.JournalService.tripWeatherSeed(_readJournalTripDraft(), idx || 0);
    if (!seed || typeof seed !== 'object') return;
    if (!dayData.predictedCondition && seed.condition) dayData.predictedCondition = String(seed.condition);
    if (_formatNumber(dayData.predictedMinTemp) == null && seed.minTemp) {
      dayData.predictedMinTemp = String(seed.minTemp);
    }
    if (_formatNumber(dayData.predictedMaxTemp) == null && seed.maxTemp) {
      dayData.predictedMaxTemp = String(seed.maxTemp);
    }
  } catch (_) { /* no draft / no cache — the card stays honestly empty */ }
}

function mountJournalWidget(slotEl, props) {
  props = props || {};
  if (!slotEl) return;

  // User request: the Journal widget is the journal plugin's surface — with
  // the plugin disabled it must not render (same gate the registry applies
  // to the dashboard slot and the JournalFull companion applies).
  try {
    var _jOn = true;
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      _jOn = !!window.globalIsPluginEnabled('journal');
    } else if (typeof window !== 'undefined' && window.localStorage) {
      _jOn = window.localStorage.getItem('plugin_journal') !== 'false';
    }
    if (!_jOn) {
      slotEl.innerHTML = '';
      return;
    }
  } catch (_) {}

  var dict = _getDict();
  // The record this editor writes back into, when it was opened over an
  // archived trip (the Edit Journal modal hands it over). A live mount has none.
  _archiveEntry = (props._archiveEntry && typeof props._archiveEntry === 'object') ? props._archiveEntry : null;
  // A caller-supplied journal (an archived trip's saved log) is the state; the
  // live key is only the fallback. See `_seedState`.
  // The record this journal describes. A summary/audit mount passes the
  // ARCHIVED trip as `trip`; older callers pass its journal as `journal`.
  var _tripRecord = (props && props.trip && typeof props.trip === 'object') ? props.trip : null;
  var _seedArgs = (props && props.journal)
    ? props.journal
    : ((_tripRecord && (_tripRecord.days || _tripRecord.journal)) ? _tripRecord : null);
  var state = _seedState(_seedArgs);
  if (!state) state = _readState();
  // IDENTITY from the record, never invented.
  //
  // Finishing a trip clears the in-flight keys (`journal_draft` among them), so
  // opening the journal from the summary audit used to show an empty name and
  // description over a trip that had both (user report 2026-11: "before I
  // finished the trip I did have the trip name … when I open it from the summary
  // audit it is not showing"). The aliases are the ones the summary header
  // reads, so the two surfaces cannot disagree about what the trip is called.
  // The record's own fields first, then the nests a finished trip's entry
  // carries them under (the summary header reads the same set). `tripDesc` is
  // LAST for the description: it is the record's auto-composed
  // "<activity> · <origin>" line, so a real user description always wins.
  if (_tripRecord) {
    var _recMp = (_tripRecord.missionParams && typeof _tripRecord.missionParams === 'object') ? _tripRecord.missionParams : {};
    var _recRv = (_tripRecord.review && typeof _tripRecord.review === 'object') ? _tripRecord.review : {};
    var _recJ = (_tripRecord.journal && typeof _tripRecord.journal === 'object') ? _tripRecord.journal : {};
    var _recField = function (keys) {
      var homes = [_tripRecord, _recJ, _recMp, _recRv];
      for (var hi = 0; hi < homes.length; hi++) {
        for (var ki = 0; ki < keys.length; ki++) {
          var v = homes[hi] && homes[hi][keys[ki]];
          if (v != null && v !== '') return String(v);
        }
      }
      return '';
    };
    if (!state.tripName) state.tripName = _recField(['tripName', 'title', 'name', 'origin']);
    if (!state.tripDesc) state.tripDesc = _recField(['desc', 'description', 'tripDesc']);
    if (!state.tripPhotoUrl) state.tripPhotoUrl = _recField(['tripPhotoUrl', 'photoUrl', 'coverPhoto', 'photo']);
  }
  var activeDayKey = props.activeDay || state.activeDay || 'D0';
  if (!state.days[activeDayKey]) {
    state.days[activeDayKey] = _createEmptyDay(activeDayKey);
  }
  var dayData = state.days[activeDayKey];
  // Over a finished trip the record's own conditions fill the Weather card;
  // on a LIVE trip the mission payload the app already fetched is the same
  // thing, so the card states the forecast instead of four empty controls.
  _seedWeatherFromRecord(dayData,
    _archiveEntry || ((typeof window !== 'undefined') ? window.lastApiResult : null));
  // …and a LIVE trip's own cached forecast (the designer's Conditions card
  // already fetched it). This is what makes the card open with the reading the
  // planner shows, instead of four "Not set" controls. NOT over an archived
  // subject: a closed trip's sky is the one its own entry captured, and reading
  // the live cache here painted TODAY'S forecast over a finished trip — the
  // same session-isolation rule the day pills follow.
  if (!_archiveEntry && !props.trip && !props.tripObj) {
    _seedWeatherFromTripPlan(dayData, activeDayKey);
  }

  // Plugin gates + day-trip detection (canonical journal-section visibility).
  var _gearOn = _pluginEnabled('gearManager');
  var _weatherOn = _pluginEnabled('weather');
  var _crewOn = _pluginEnabled('adventureTeam');
  var _pitchOn = _pluginEnabled('pitch');
  // The canonical plugin id (fixtures/plugin-surfaces.json5), NOT 'hydration' —
  // that is a weather sidebar tab, not a plugin, and gating on it would be
  // always-true. globalIsPluginEnabled() resolves `requires: ['weather']`
  // recursively, so turning the forecast off still hides the planner.
  var _hydrationOn = _pluginEnabled('hydrationNutrition');
  var _sleepOn = !_tripIsDayTrip(_readJournalTripDraft());
  var _collapsedKeys = Array.isArray(dayData.sectionsCollapsed) ? dayData.sectionsCollapsed.slice() : [];

  // ── Summary / Read-Only Mode ──
  // When outside ActiveTrip (dashboard / gallery) with no explicit mode,
  // default to summary so the widget renders the compact card instead of
  // the full editor.
  var hasActiveTrip = false;
  try {
    if (typeof window !== 'undefined' && window.lastApiResult) hasActiveTrip = true;
    if (!hasActiveTrip && window && window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state')) hasActiveTrip = true;
  } catch (_) {}
  if (!hasActiveTrip && props.mode == null && props.readOnly != true && props.summary != true) {
    props = Object.assign({}, props, { mode: 'summary', readOnly: true });
  }
  if (props.mode === 'summary' || props.readOnly === true || props.summary === true) {
    _mountJournalSummaryWidget(slotEl, props, dict, state, activeDayKey, dayData);
    return;
  }

  var title = dayData.title || (activeDayKey + ' — Daily Log');
  var ratingVal = Number(dayData.rating) || 0;

  // fullPanel = the chrome-less viewport surface (the Edit Journal modal's
  // main canvas — set by journalOpenEditModal). The modal owns its own title
  // bar, so the generic widget header (.w-h "Trip Journal … ⋯") is omitted
  // there (user request) instead of stacking a second header.
  var fullPanel = props.fullPanel === true;
  var headerHtml = fullPanel
    ? ''
    : ((typeof window !== 'undefined' && window.BaseWidget && typeof window.BaseWidget.header === 'function')
      ? window.BaseWidget.header('📓', dict.widgetTitle, null, { titleId: 'jw-title', i18nKey: 'widget.title.journal' })
      : ('<div class="w-h">' +
          '<div class="w-h-left">' +
            '<span class="w-emoji" aria-hidden="true">📓</span>' +
            '<h2 class="w-title" id="jw-title">' + _esc(dict.widgetTitle) + '</h2>' +
            '<span class="w-meta">' + _esc(dict.activeFieldLog) + '</span>' +
          '</div>' +
          '<div class="w-controls">' +
            '<button type="button" class="w-ctrl-btn" title="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.common.options', 'Widget Options')) || 'Widget Options')) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.common.options', 'Widget Options')) || 'Widget Options')) + '">⋯</button>' +
          '</div>' +
        '</div>'));

  var coverHtml = state.tripPhotoUrl && (state.tripPhotoUrl.indexOf('http://') === 0 || state.tripPhotoUrl.indexOf('https://') === 0 || state.tripPhotoUrl.indexOf('data:image/') === 0)
    ? '<img src="' + _esc(state.tripPhotoUrl) + '" alt="Cover" />'
    : '<span class="photo-ico" id="trip-cover-ico">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span>';

  var latestMoment = dayData.moments && dayData.moments.length > 0
    ? dayData.moments[dayData.moments.length - 1]
    : null;

  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];
  var tags = Array.isArray(dayData.tags) ? dayData.tags : [];

  var sleepNum = _formatNumber(dayData.sleep);
  var energyNum = _formatNumber(dayData.energy);
  var distanceNum = _formatNumber(dayData.distance);
  var elevationNum = _formatNumber(dayData.elevation);
  var movingNum = _formatNumber(dayData.movingTime);
  var minTempNum = _formatNumber(dayData.actualMinTemp);
  var maxTempNum = _formatNumber(dayData.actualMaxTemp);
  // PREFILL FROM THE FORECAST (user request: "prefill the forecast data if
  // available (min and max temp and the condition (rainy, gust etc)"). The
  // planner already knows what the day was forecast to do, so the card opens
  // with that reading rather than four empty controls. The forecast's OWN
  // wording ("Rainy", "Sunny", "Partly cloudy") is mapped onto the card's four
  // tokens — the pills used to light only on an exact canonical match, which is
  // why a seeded "Rainy" left every pill dark.
  var fcCondRaw = dayData.actualCondition || dayData.predictedCondition || '';
  var fcPill = _weatherPillFrom(fcCondRaw);
  var fcMin = (dayData.actualMinTemp != null && dayData.actualMinTemp !== '')
    ? dayData.actualMinTemp : dayData.predictedMinTemp;
  var fcMax = (dayData.actualMaxTemp != null && dayData.actualMaxTemp !== '')
    ? dayData.actualMaxTemp : dayData.predictedMaxTemp;
  var fcMinNum = _formatNumber(fcMin);
  var fcMaxNum = _formatNumber(fcMax);
  // A prefill is NOT a log: the badge says so until the user records anything.
  // An EMPTY predicted field is not a prefill — `'' != null` used to make this
  // true, so an untouched card showed a "Forecast" badge over four empty
  // controls while the box beside it said "No forecast recorded" (user report).
  // …and the PROVENANCE decides it, not which row the value landed on: the
  // hydration seeds the forecast onto the ACTUAL rows (marked in
  // `day.prefilled`), so a card filled that way showed "Not set" over its own
  // numbers — the same lie, one row over.
  var weatherSeedPrefilled = !!(dayData.prefilled && typeof dayData.prefilled === 'object'
    && ((dayData.prefilled.actualCondition && dayData.prefilled.actualCondition !== '')
      || (dayData.prefilled.actualMinTemp != null && dayData.prefilled.actualMinTemp !== '')
      || (dayData.prefilled.actualMaxTemp != null && dayData.prefilled.actualMaxTemp !== '')));
  // (The badge template gives `secDone.weather` precedence, so this flag only
  // has to answer "is what is shown the app's seed?" — never the log state.)
  var weatherPrefilled = weatherSeedPrefilled
    || (!dayData.actualCondition && !dayData.actualMinTemp && !dayData.actualMaxTemp
      && !!(dayData.predictedCondition || fcMinNum != null || fcMaxNum != null));
  var plannedWeightNum = _formatNumber(dayData.plannedWeight);
  var actualWeightNum = _formatNumber(dayData.actualWeight);
  // Section 8's plan-vs-actual sentence (one slider + a delta box, like section
  // 9). The PLAN is `day.plannedWeight` — the pack's own weight, seeded from the
  // checklist — so it is stated in words here rather than dragged a second time.
  var gearPlanActual = _planVsActual(dayData.plannedWeight, dayData.actualWeight,
    { unit: 'kg', round: 2, noPlanMsg: _gearNoPlanMsg() });
  // Section 7's plan-vs-actual, in the same amber box: the FORECAST the planner
  // seeded against the temperatures the day recorded. Every plan-vs-actual
  // question on this panel now answers in one shape, and the box is what keeps
  // the two temperature sliders honest — a slider cannot say "warmer than
  // forecast" by itself.
  var weatherPlanActual = _weatherPlanVsActual(dayData, dict);
  var waterNum = _formatNumber(dayData.waterConsumed);
  var electroNum = _formatNumber(dayData.electrolytes);
  var calNum = _formatNumber(dayData.nutritionCalories);
  var protNum = _formatNumber(dayData.nutritionProtein);
  var foodNum = _formatNumber(dayData.nutritionFoodKg);

  var deltaVal = _calculateDelta(dayData.plannedWeight, dayData.actualWeight);
  // Section 9's plan seam, read ONCE so the rendered card and the live delta
  // handler can never disagree about what the plan said.
  var hydTargets = _hydrationPlanTargets(_archiveEntry || _tripRecord);
  var waterDelta = _planVsActual(hydTargets.water, dayData.waterConsumed, { unit: 'L' });
  var kcalDelta = _planVsActual(hydTargets.calories, dayData.nutritionCalories, { unit: 'kcal', round: 'int' });
  var hydMealsHtml = _hydrationMealsHtml(hydTargets);

  // Progressive TOC sidebar — omitted on the full-panel surface (user
  // request): the modal owns its chrome and the sections stack in one
  // column (the Trip Journal Companion already provides quick-jump pills).
  //
  // Built from the ONE canonical section model (JournalService
  // .sectionStatusForDay) so the tick marks agree with the full panel and the
  // Active-Trip chip. Previously each entry hardcoded its own predicate, and
  // the `done` set disagreed with both other surfaces for the same day
  // (audit 2026-09 J3).
  var tocNavHtml = fullPanel ? '' : _tocNavHtml(dict, dayData, deltaVal);
  // ONE completeness model for every "Done / Not set" badge below: the section
  // cards must not run their own presence tests (see _sectionDoneByKey).
  var secDone = _sectionDoneByKey(dayData);

  // 1-Tap chips derived from the trip's properties (activity / overnight /
  // hydration plan / forecast) — full pool when no trip context exists.
  var quickChips = _journalQuickChips(_readJournalTripDraft(), dayData);
  var quickChipsHtml = '';
  for (var qc = 0; qc < quickChips.length; qc++) {
    quickChipsHtml += '<button type="button" class="ql-chip" data-quick-icon="' + _esc(quickChips[qc].icon) + '" data-quick-text="' + _esc(quickChips[qc].text) + '">' +
      _esc(quickChips[qc].icon + ' ' + quickChips[qc].label) + '</button>';
  }

  // Finish Trip strip — omitted on the full-panel surface (user request):
  // the modal has its own footer and completing the trip lives with the
  // Active Trip hero CTA + Wrap hub, not inside the journal editor.
  var autofillBtnHtml = '<button type="button" class="jw-autofill-btn" id="jw-autofill-btn" title="' + _esc(dict.autofillTitle) + '" aria-label="' + _esc(dict.autofillTitle) + '">' +
    '<img class="jw-autofill-ico" src="assets/svg/robot.svg" alt="" draggable="false">' +
    '<span>' + _esc(_tt('Autofill', 'Autocompletar')) + '</span>' +
  '</button>';

  var finishStripHtml = fullPanel
    ? ''
    : ('<!-- ── Finish Trip Action Banner (Active Trip Step 4) ── -->' +
      '<div class="jw-finish-trip-strip" style="display:flex; justify-content:space-between; align-items:center; padding:12px 14px; background:linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(6, 182, 212, 0.08) 100%); border:1px solid rgba(16, 185, 129, 0.35); border-radius:10px; margin-top:12px;">' +
        '<div>' +
          '<strong style="font-size:12px; color:#fff; display:block;">🏁 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.finish.readyTitle', 'Ready to wrap up?')) || 'Ready to wrap up?')) + '</strong>' +
          '<span style="font-size:10.5px; color:var(--text-secondary,#94a3b8);">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.finish.readyDesc', 'Finalize logbook entries & view complete trip debrief.')) || 'Finalize logbook entries & view complete trip debrief.')) + '</span>' +
        '</div>' +
        '<button type="button" class="jw-finish-btn" id="jw-finish-mission-btn" style="padding:8px 14px; border-radius:8px; font-weight:800; font-size:11.5px; color:#fff; background:linear-gradient(135deg,#10b981,#059669); border:1px solid #34d399; cursor:pointer; display:inline-flex; align-items:center; gap:6px; box-shadow:0 4px 14px rgba(16,185,129,0.25);">' +
          '<span>🏁</span>' +
          '<span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.finish.action', 'Finish Trip')) || 'Finish Trip')) + '</span>' +
        '</button>' +
      '</div>');

  var bodyHtml = '<div class="jw-panel">' +
    '<!-- 1. Mini State View -->' +
    '<div class="jw-mini-view">' +
      '<div class="jw-mini-top-row">' +
        '<span class="jw-mini-trip-title">' + _esc(state.tripName || title) + '</span>' +
        '<span class="jw-mini-day-badge">' + _esc(_dayLabel(activeDayKey)) + ' ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.active', 'Active')) || 'Active')) + '</span>' +
      '</div>' +
      '<div class="jw-mini-stat-grid">' +
        '<div class="jw-mini-stat-tile"><div class="jw-mini-stat-lbl">' + _esc(dict.rating) + '</div><div class="jw-mini-stat-val">' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★' : '--') + '</div></div>' +
        '<div class="jw-mini-stat-tile"><div class="jw-mini-stat-lbl">' + _esc(dict.distance) + '</div><div class="jw-mini-stat-val accent">' + _esc(_formatUnit(dayData.distance, 'km', '--')) + '</div></div>' +
        '<div class="jw-mini-stat-tile"><div class="jw-mini-stat-lbl">' + _esc(dict.elevation) + '</div><div class="jw-mini-stat-val">' + _esc(_formatElevation(dayData.elevation, '--')) + '</div></div>' +
        '<div class="jw-mini-stat-tile"><div class="jw-mini-stat-lbl">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.delta', 'Delta')) || 'Delta')) + '</div><div class="jw-mini-stat-val green">' + _esc(deltaVal || '--') + '</div></div>' +
      '</div>' +
      '<div class="jw-mini-recent-moment">' +
        '<span>📍</span><span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + (latestMoment ? _esc(latestMoment.text + ' (' + latestMoment.time + ')') : _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.noMomentsYet', 'No moments logged yet')) || 'No moments logged yet'))) + '</span>' +
      '</div>' +
    '</div>' +

    '<!-- 2. Trip Header Banner (Editable Title, Desc & Photo URL) -->' +
    '<div class="jw-trip-banner-box">' +
      '<div class="jw-trip-photo-preview" id="trip-cover-preview" title="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.tripCoverPhoto', 'Trip Cover Photo')) || 'Trip Cover Photo')) + '">' + coverHtml + '</div>' +
      '<div class="jw-trip-info-fields">' +
        '<input type="text" class="jw-trip-name-input" id="trip-name-input" value="' + _esc(state.tripName || '') + '" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.tripNamePlaceholder', 'Trip Name...')) || 'Trip Name...')) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.tripTitle', 'Trip Title')) || 'Trip Title')) + '" />' +
        '<textarea class="jw-trip-desc-input" id="trip-desc-input" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.tripDescPlaceholder', 'Trip description, objectives, strategy...')) || 'Trip description, objectives, strategy...')) + '">' + _esc(state.tripDesc || '') + '</textarea>' +
        '<div class="jw-trip-photo-row">' +
          '<label for="trip-photo-url-input" class="jw-photo-label">' + _esc(dict.coverPhotoLabel) + '</label>' +
          '<input type="text" class="jw-trip-photo-input" id="trip-photo-url-input" value="' + _esc(state.tripPhotoUrl || '') + '" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.imageUrlPlaceholder', 'Paste image URL (https://images.unsplash.com/...)')) || 'Paste image URL (https://images.unsplash.com/...)')) + '" />' +
          '<button type="button" class="jw-photo-random-btn" id="trip-photo-random-btn" title="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.randomCoverPhoto', 'Random cover photo')) || 'Random cover photo')) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.randomCoverPhoto', 'Random cover photo')) || 'Random cover photo')) + '">🎲</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<!-- 3. Journal Layout (' + (fullPanel ? 'Full Panel Single Column' : 'TOC Sidebar + Canvas') + ') -->' +
    '<div class="jw-layout' + (fullPanel ? ' jw-layout-full-panel' : '') + '" id="jw-main-layout">' +

      tocNavHtml +

      '<!-- Canvas Main Column -->' +
      '<div class="jw-canvas">' +

        '<!-- Top Day Nav Bar -->' +
        '<div class="jw-top-bar">' +
          '<div class="jw-topbar-left">' +
            '<div class="jw-top-bar-title" id="active-day-display-title">📅 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.activeDayLog', 'Active Day Log')) || 'Active Day Log')) + ' (' + _esc(_dayLabel(activeDayKey)) + ')</div>' +
            autofillBtnHtml +
          '</div>' +
          '<div class="day-nav" id="jw-day-nav-container">';

  var dayKeys = Object.keys(state.days || {});
  if (dayKeys.indexOf('D0') === -1) dayKeys.unshift('D0');
  for (var dk = 0; dk < dayKeys.length; dk++) {
    var k = dayKeys[dk];
    // Two lines inside the same 44px target: the day number and its calendar
    // date, so a multi-day log says WHICH Saturday a day is without opening it.
    var dayDate = _dayDateLabel(k, props && (props.trip || props.tripObj));
    bodyHtml += '<button type="button" class="day-btn ' + (activeDayKey === k ? 'active' : '') + '" data-day="' + _esc(k) + '" aria-label="' + _esc(_dayLabel(k) + (dayDate ? ' · ' + dayDate : '')) + '">' +
      '<span class="day-btn-lbl">' + _esc(_dayLabel(k)) + '</span>' +
      (dayDate ? '<span class="day-btn-date">' + _esc(dayDate) + '</span>' : '') +
      '</button>';
  }
  bodyHtml +=
          '</div>' +
          '</div>' +
        '</div>' +

        '<!-- ── 1. Cyan: Key Trail Moments ── -->' +
        '<article class="jcard expandable tint-1-cyan" id="sec-1" data-sec-key="moments">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">1</span><span class="icon">📸</span><h3>' + _esc(dict.sec3Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (moments.length > 0 ? 'done' : '') + '" id="moments-count-badge">' + (moments.length > 0 ? _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.loggedCount', '{n} logged')) || '{n} logged').replace('{n}', String(moments.length))) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            '<!-- One-Tap Quick Log Bar (inside the Trail Moments card) -->' +
            '<div class="quick-log-bar">' +
              '<span class="ql-lbl">' + _esc(dict.oneTapLog) + '</span>' +
              '<div class="ql-chips" id="ql-chips-wrap">' + quickChipsHtml + '</div>' +
            '</div>' +
            '<div id="moments-container">';

  if (moments.length === 0) {
    bodyHtml += '<div id="jw-moments-empty" style="padding:8px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.noTrailMomentsYet', 'No trail moments logged yet. Tap a 1-Tap Log chip above or add below.')) || 'No trail moments logged yet. Tap a 1-Tap Log chip above or add below.')) + '</div>';
  } else {
    for (var mi = 0; mi < moments.length; mi++) {
      var m = moments[mi];
      bodyHtml += '<div class="moment-item" data-moment-row="' + _esc(m.id) + '">' +
        '<span>' + _esc(m.icon || '📍') + '</span>' +
        '<span style="flex:1;">' + _esc(m.text || '') + _momentMetaHtml(m.location, m.date) + '</span>' +
        '<span class="time-chip">' + _esc(m.time || '') + '</span>' +
        '<button type="button" class="moment-del-btn" data-moment-del-id="' + _esc(m.id) + '" title="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.deleteMoment', 'Delete moment')) || 'Delete moment')) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.deleteMoment', 'Delete moment')) || 'Delete moment')) + '">✕</button>' +
        '</div>';
    }
  }

  bodyHtml += '</div>' +
            '<div class="jw-custom-moment-bar">' +
              '<input type="text" id="custom-moment-input" class="jw-custom-moment-input" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.customMomentPlaceholder', 'Custom moment (e.g. river crossing, wildlife)...')) || 'Custom moment (e.g. river crossing, wildlife)...')) + '" />' +
              '<button type="button" id="custom-moment-add-btn" class="jw-custom-moment-btn">' + _esc(dict.add) + '</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n3" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n3">' +
            '<textarea placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.momentReflectionsPlaceholder', 'Moment reflections…')) || 'Moment reflections…')) + '"></textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 2. Blue: Vibe, Energy & Sleep ── -->' +
        '<article class="jcard expandable tint-2-blue" id="sec-2" data-sec-key="vibe">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">2</span><span class="icon">⚡</span><h3>' + _esc(dict.sec1Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (secDone.vibe ? 'done' : '') + '">' + (secDone.vibe ? _esc(dict.done) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            '<div class="pill-grid" id="jw-mood-grid">' +
              '<button type="button" class="pill-btn ' + (dayData.mood === 'Great' ? 'active' : '') + '" data-mood="Great"><span class="pill-emo">🤩</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.mood.great', 'Great')) || 'Great')) + '</button>' +
              '<button type="button" class="pill-btn ' + (dayData.mood === 'Good' ? 'active' : '') + '" data-mood="Good"><span class="pill-emo">😊</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.mood.good', 'Good')) || 'Good')) + '</button>' +
              '<button type="button" class="pill-btn ' + (dayData.mood === 'Okay' ? 'active' : '') + '" data-mood="Okay"><span class="pill-emo">😐</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.mood.okay', 'Okay')) || 'Okay')) + '</button>' +
              '<button type="button" class="pill-btn ' + (dayData.mood === 'Tired' ? 'active' : '') + '" data-mood="Tired"><span class="pill-emo">😓</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.mood.tired', 'Tired')) || 'Tired')) + '</button>' +
            '</div>' +
            '<div class="picker-row picker-row-row">' +
              '<span class="picker-lbl">' + _esc(dict.rating) + '</span>' +
              '<div class="jw-star-ctl">' +
                '<div class="star-row" id="star-picker-grp" role="group" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.ratingStars', 'Rating Stars')) || 'Rating Stars')) + '">' +
                  '<button type="button" class="star-btn ' + (ratingVal >= 1 ? 'active' : '') + '" data-star="1" aria-label="1 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.star', 'star')) || 'star')) + '">★</button>' +
                  '<button type="button" class="star-btn ' + (ratingVal >= 2 ? 'active' : '') + '" data-star="2" aria-label="2 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.stars', 'stars')) || 'stars')) + '">★</button>' +
                  '<button type="button" class="star-btn ' + (ratingVal >= 3 ? 'active' : '') + '" data-star="3" aria-label="3 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.stars', 'stars')) || 'stars')) + '">★</button>' +
                  '<button type="button" class="star-btn ' + (ratingVal >= 4 ? 'active' : '') + '" data-star="4" aria-label="4 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.stars', 'stars')) || 'stars')) + '">★</button>' +
                  '<button type="button" class="star-btn ' + (ratingVal >= 5 ? 'active' : '') + '" data-star="5" aria-label="5 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.stars', 'stars')) || 'stars')) + '">★</button>' +
                '</div>' +
                '<span class="slider-val jw-star-val" id="star-score-val">' + (ratingVal > 0 ? ratingVal.toFixed(1) : _esc(dict.notSet)) + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="picker-row" id="jw-sleep-row">' +
              '<span class="picker-lbl">' + _esc(dict.sleep) + '</span>' +
              '<div class="jw-slider-wrap">' +
                '<input type="range" class="slider-ctl" id="jw-sleep-slider" min="0" max="12" step="0.5" value="' + (sleepNum != null ? sleepNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.sleepHours', 'Sleep hours')) || 'Sleep hours')) + '" />' +
                '<span class="slider-val">' + _esc(_formatUnit(dayData.sleep, 'h', dict.notSet)) + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="picker-row picker-row-row">' +
              '<span class="picker-lbl">' + _esc(dict.energy) + '</span>' +
              '<div class="jw-slider-wrap">' +
                '<input type="range" class="slider-ctl" id="jw-energy-slider" min="0" max="100" step="5" value="' + (energyNum != null ? energyNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.energyLevel', 'Energy level')) || 'Energy level')) + '" />' +
                '<span class="slider-val">' + _esc(_formatUnit(dayData.energy, '%', dict.notSet)) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n1" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n1">' +
            '<textarea id="jw-entry-title" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.moodTrailPlaceholder', 'Mood / trail reflections…')) || 'Mood / trail reflections…')) + '">' + _esc(dayData.title || '') + '</textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 3. Indigo: Activity & Movement Metrics ── -->' +
        '<article class="jcard expandable tint-3-indigo" id="sec-3" data-sec-key="activity">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">3</span><span class="icon">🏃</span><h3>' + _esc(dict.sec2Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (secDone.activity ? 'done' : '') + '">' + (secDone.activity ? _esc(dict.done) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            '<div class="picker-row picker-row-row">' +
              '<span class="picker-lbl">' + _esc(dict.distance) + '</span>' +
              '<div class="jw-slider-wrap">' +
                '<input type="range" class="slider-ctl" id="jw-distance-slider" min="0" max="50" step="0.1" value="' + (distanceNum != null ? distanceNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.distanceKm', 'Distance km')) || 'Distance km')) + '" />' +
                '<span class="slider-val">' + _esc(_formatUnit(dayData.distance, 'km', dict.notSet)) + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.elevation) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-elevation-slider" min="0" max="3000" step="50" value="' + (elevationNum != null ? elevationNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.elevationM', 'Elevation m')) || 'Elevation m')) + '" />' +
              '<span class="slider-val">' + _esc(_formatElevation(dayData.elevation, dict.notSet)) + '</span>' +
            '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.moving) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-moving-slider" min="0" max="14" step="0.25" value="' + (movingNum != null ? movingNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.movingTimeH', 'Moving time h')) || 'Moving time h')) + '" />' +
              '<span class="slider-val">' + _esc(_formatTime(dayData.movingTime, dict.notSet)) + '</span>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n2" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n2">' +
            '<textarea placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.terrainNotesPlaceholder', 'Terrain / route condition notes…')) || 'Terrain / route condition notes…')) + '">' + _esc(dayData.notes || '') + '</textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 4. Purple: Adventure Crew & Morale ── -->' +
        '<article class="jcard expandable tint-4-purple" id="sec-4" data-sec-key="crew">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">4</span><span class="icon">👥</span><h3>' + _esc(dict.sec4Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (secDone.crew ? 'done' : '') + '" id="jw-crew-badge">' + (secDone.crew ? _esc(dict.done) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            '<div class="pill-grid" id="jw-crew-grid">' +
              '<button type="button" class="pill-btn ' + (dayData.crewMorale === 'Fired Up' ? 'active' : '') + '" data-crew-morale="Fired Up"><span class="pill-emo">🔥</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.crew.firedUp', 'Fired Up')) || 'Fired Up')) + '</button>' +
              '<button type="button" class="pill-btn ' + (dayData.crewMorale === 'Solid Pace' ? 'active' : '') + '" data-crew-morale="Solid Pace"><span class="pill-emo">🤝</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.crew.solidPace', 'Solid Pace')) || 'Solid Pace')) + '</button>' +
              '<button type="button" class="pill-btn ' + (dayData.crewMorale === 'Relaxed' ? 'active' : '') + '" data-crew-morale="Relaxed"><span class="pill-emo">😌</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.crew.relaxed', 'Relaxed')) || 'Relaxed')) + '</button>' +
              '<button type="button" class="pill-btn ' + (dayData.crewMorale === 'Fatigued' ? 'active' : '') + '" data-crew-morale="Fatigued"><span class="pill-emo">😴</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.crew.fatigued', 'Fatigued')) || 'Fatigued')) + '</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n4" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n4">' +
            '<textarea id="jw-crew-notes" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.crewNotesPlaceholder', 'Companion & pet hydration / pacing notes…')) || 'Companion & pet hydration / pacing notes…')) + '">' + _esc(dayData.crewNotes || '') + '</textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 5. Pink: External Links, GPX & Photos ── -->' +
        '<article class="jcard expandable tint-5-pink" id="sec-5" data-sec-key="links">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">5</span><span class="icon">🔗</span><h3>' + _esc(dict.sec5Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (links.length > 0 ? 'done' : '') + '" id="links-count-badge">' + (links.length > 0 ? links.length + ' ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT(links.length === 1 ? 'widget.journal.linkSingular' : 'widget.journal.linkPlural', links.length === 1 ? 'link' : 'links')) || (links.length === 1 ? 'link' : 'links'))) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            '<div id="links-container">';

  if (links.length === 0) {
    bodyHtml += '<div id="jw-links-empty" style="padding:6px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.noLinks', 'No activity or photo links added yet. Add one below.')) || 'No activity or photo links added yet. Add one below.')) + '</div>';
  } else {
    for (var li = 0; li < links.length; li++) {
      var lk = links[li];
      bodyHtml += '<div class="link-item-row" data-link-row="' + _esc(lk.id) + '">' +
        '<span class="link-provider-badge">' + _esc(lk.provider || '🔗 Link') + '</span>' +
        '<span class="link-url-text">' + _esc(lk.url || '') + '</span>' +
        '<button type="button" class="link-del-btn" data-link-del-id="' + _esc(lk.id) + '" title="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.deleteLink', 'Delete link')) || 'Delete link')) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.deleteLink', 'Delete link')) || 'Delete link')) + '">✕</button>' +
        '</div>';
    }
  }

  bodyHtml += '</div>' +
            '<div class="link-add-bar">' +
              '<select class="link-select-input" id="link-provider-select">' +
                '<option value="🏃 Strava">🏃 Strava</option>' +
                ((typeof window !== 'undefined' && ((typeof window.globalIsUserDeveloper === 'function' && window.globalIsUserDeveloper()) || !!(window.__userIdentity && window.__userIdentity.isDeveloper))) ? '<option value="⌚ Garmin">⌚ Garmin</option>' : '') +
                '<option value="🗺️ AllTrails">🗺️ AllTrails</option>' +
                '<option value="🧭 Komoot">🧭 Komoot</option>' +
                '<option value="📍 Gaia GPS">📍 Gaia GPS</option>' +
                '<option value="📷 Photos">📷 Photos</option>' +
                '<option value="🍎 iCloud">🍎 iCloud</option>' +
                '<option value="📁 GPX File">📁 GPX File</option>' +
                '<option value="🌐 Link">🌐 Link</option>' +
              '</select>' +
              '<input type="text" class="link-url-input" id="link-url-input" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.linkPlaceholder', 'Paste activity URL or photo album link...')) || 'Paste activity URL or photo album link...')) + '" />' +
              '<button type="button" class="link-add-cta" id="link-add-btn">' + _esc(dict.addLink) + '</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n5" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n5">' +
            '<textarea placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.photoNotesPlaceholder', 'Photo album or cloud notes…')) || 'Photo album or cloud notes…')) + '"></textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 6. Red: Story, Narrative & Tags ── -->' +
        '<article class="jcard expandable tint-6-red" id="sec-6" data-sec-key="story">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">6</span><span class="icon">✏️</span><h3>' + _esc(dict.sec6Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (secDone.story ? 'done' : '') + '" id="jw-story-badge">' + (secDone.story ? _esc(dict.done) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            '<textarea class="jw-story-textarea" id="jw-notes-input" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.storyPlaceholder', 'Field reflections, route insights, camp story…')) || 'Field reflections, route insights, camp story…')) + '">' + _esc(dayData.notes || '') + '</textarea>' +
                    '<div class="jw-tags-box" id="jw-tags-box">' + _renderJournalTags(tags, _journalTagSuggestions(dayData, _readJournalTripDraft())) + '</div>' +
            '<div class="jw-tag-custom-bar">' +
              '<input type="text" class="jw-tag-custom-input" id="jw-tag-custom-input" placeholder="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addYourOwnTag', 'Add your own tag…')) || 'Add your own tag…') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addCustomTag', 'Add custom tag')) || 'Add custom tag') + '" />' +
              '<button type="button" class="jw-tag-custom-add" id="jw-tag-custom-add" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addCustomTag', 'Add custom tag')) || 'Add custom tag') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.add', 'Add')) || 'Add') + '</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n6" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n6">' +
            '<textarea placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.hashtagsPlaceholder', 'Hashtags (#whitney, #pct)…')) || 'Hashtags (#whitney, #pct)…')) + '"></textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 7. Orange: Weather Feedback (Forecast vs Actual) ── -->' +
        '<article class="jcard expandable tint-7-orange" id="sec-7" data-sec-key="weather">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">7</span><span class="icon">⛅</span><h3>' + _esc(dict.sec7Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (secDone.weather ? 'done' : '') + '" id="jw-weather-badge">' + (secDone.weather ? _esc(dict.done) : (weatherPrefilled ? _esc(_tt('Forecast', 'Previsi\u00F3n')) : _esc(dict.notSet))) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            '<div class="pill-grid" id="jw-weather-grid">' +
              '<button type="button" class="pill-btn ' + (fcPill === 'Clear' ? 'active' : '') + '" data-actual-weather="Clear"><span class="pill-emo">☀️</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.weather.clear', 'Clear')) || 'Clear')) + '</button>' +
              '<button type="button" class="pill-btn ' + (fcPill === 'Mixed' ? 'active' : '') + '" data-actual-weather="Mixed"><span class="pill-emo">⛅</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.weather.mixed', 'Mixed')) || 'Mixed')) + '</button>' +
              '<button type="button" class="pill-btn ' + (fcPill === 'Rain' ? 'active' : '') + '" data-actual-weather="Rain"><span class="pill-emo">' + ((window.UL_ICONS || {}).svgCloudRain || '') + '</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.weather.rain', 'Rain')) || 'Rain')) + '</button>' +
              '<button type="button" class="pill-btn ' + (fcPill === 'Gusts' ? 'active' : '') + '" data-actual-weather="Gusts"><span class="pill-emo">💨</span>' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.weather.gusts', 'Gusts')) || 'Gusts')) + '</button>' +
            '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.minTemp', 'Min Temp')) || 'Min Temp')) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-min-temp-slider" min="-10" max="30" step="1" value="' + (fcMinNum != null ? fcMinNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.minTempAria', 'Min temp')) || 'Min temp')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(fcMin, '°C', dict.notSet)) + '</span>' +
            '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.maxTemp', 'Max Temp')) || 'Max Temp')) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-max-temp-slider" min="0" max="45" step="1" value="' + (fcMaxNum != null ? fcMaxNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.maxTempAria', 'Max temp')) || 'Max temp')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(fcMax, '°C', dict.notSet)) + '</span>' +
            '</div>' +
            '<div class="jw-gear-delta-box jw-hyd-delta">' +
              '<span id="jw-weather-delta-msg">' + _esc(weatherPlanActual.msg) + '</span>' +
              '<span class="jw-gear-delta-val" id="jw-weather-delta-badge">' + _esc(weatherPlanActual.val) + '</span>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n7" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n7">' +
            '<textarea id="jw-weather-notes" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.weatherNotesPlaceholder', 'Sky clarity / wind observations…')) || 'Sky clarity / wind observations…')) + '">' + _esc(dayData.weatherNotes || '') + '</textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 8. Amber: Gear: Plan vs Actual Delta ── -->' +
        '<article class="jcard expandable tint-8-amber" id="sec-8" data-sec-key="gear">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">8</span><span class="icon">🎒</span><h3>' + _esc(dict.sec8Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (_deltaRead(deltaVal).dir === 'over' ? 'warn' : (_deltaRead(deltaVal).dir ? 'done' : '')) + '" id="jw-gear-delta-badge-head">' + (deltaVal ? _esc(deltaVal) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            // ONE SLIDER, like the Hydration card. The PLAN is not a field the
            // user drags on the day: it is the pack's own weight, seeded from
            // the checklist into `day.plannedWeight`, so it belongs in the
            // delta's sentence — a second control for it could disagree with
            // the pack the trip actually carried, and the card shipped with two
            // sliders that said the same number twice. Only the ACTUAL carried
            // weight is the day's own measurement.
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.actual) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-actual-weight-slider" min="0" max="15" step="0.1" value="' + (actualWeightNum != null ? actualWeightNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.actualKgAria', 'Actual kg')) || 'Actual kg')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(dayData.actualWeight, 'kg', dict.notSet)) + '</span>' +
            '</div>' +
            '<div class="jw-gear-delta-box jw-hyd-delta">' +
              '<span id="jw-gear-delta-msg">' + _esc(gearPlanActual.msg) + '</span>' +
              '<span class="jw-gear-delta-val" id="jw-gear-delta-badge">' + _esc(gearPlanActual.val) + '</span>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n8" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n8">' +
            '<textarea id="jw-gear-notes" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.gearLessonsPlaceholder', 'Gear MVP & dead weight lessons…')) || 'Gear MVP & dead weight lessons…')) + '">' + _esc(dayData.gearNotes || '') + '</textarea>' +
          '</div>' +
        '</article>' +

        '<!-- ── 9. Green: Hydration & Nutrition ── -->' +
        '<article class="jcard expandable tint-9-green" id="sec-9" data-sec-key="hydration">' +
          '<div class="jcard-head" role="button" tabindex="0" aria-expanded="true">' +
            '<div class="jcard-head-left">' +
              '<span class="sec-num">9</span><span class="icon">🍽️</span><h3>' + _esc(dict.sec9Title) + '</h3>' +
            '</div>' +
            '<span class="badge ' + (secDone.hydration ? 'done' : '') + '" id="jw-hydration-badge">' + (secDone.hydration ? _esc(dict.done) : _esc(dict.notSet)) + '</span>' +
            '<span class="chevron" aria-hidden="true">▾</span>' +
          '</div>' +
          '<div class="jcard-body">' +
            hydMealsHtml +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.water) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-water-slider" min="0" max="6" step="0.1" value="' + (waterNum != null ? waterNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.waterLitersAria', 'Water liters')) || 'Water liters')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(dayData.waterConsumed, 'L', dict.notSet)) + '</span>' +
            '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.electrolytes) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-electrolytes-slider" min="0" max="10" step="1" value="' + (electroNum != null ? electroNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.electrolyteTabsAria', 'Electrolyte tabs')) || 'Electrolyte tabs')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(dayData.electrolytes, 'tabs', dict.notSet)) + '</span>' +
            '</div>' +
            // Plan vs logged, the same box the Gear card uses — the plan's water
            // target against what the day actually recorded.
            '<div class="jw-gear-delta-box jw-hyd-delta">' +
              '<span id="jw-hyd-delta-msg">' + _esc(waterDelta.msg) + '</span>' +
              '<span class="jw-gear-delta-val" id="jw-hyd-delta-badge">' + _esc(waterDelta.val) + '</span>' +
            '</div>' +
            '<div class="jw-nutrition-kicker">' + _esc(_tt('Nutrition', 'Nutrición')) + '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.calories) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-calories-slider" min="0" max="4000" step="50" value="' + (calNum != null ? calNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.caloriesKcalAria', 'Calories kcal')) || 'Calories kcal')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(dayData.nutritionCalories, 'kcal', dict.notSet)) + '</span>' +
            '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.protein) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-protein-slider" min="0" max="300" step="5" value="' + (protNum != null ? protNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.proteinGramsAria', 'Protein grams')) || 'Protein grams')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(dayData.nutritionProtein, 'g', dict.notSet)) + '</span>' +
            '</div>' +
            '<div class="picker-row">' +
              '<span class="picker-lbl">' + _esc(dict.food) + '</span>' +
              '<input type="range" class="slider-ctl" id="jw-food-slider" min="0" max="6" step="0.1" value="' + (foodNum != null ? foodNum : 0) + '" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.foodWeightKgAria', 'Food weight kg')) || 'Food weight kg')) + '" />' +
              '<span class="slider-val">' + _esc(_formatUnit(dayData.nutritionFoodKg, 'kg', dict.notSet)) + '</span>' +
            '</div>' +
            // …and the same comparison for the day's energy, since calories are
            // seeded from the plan too (protein and food kg stay un-deltad: the
            // plan states them, the day records them, and a second percentage
            // would be a third number to reconcile).
            '<div class="jw-gear-delta-box jw-hyd-delta">' +
              '<span id="jw-cal-delta-msg">' + _esc(kcalDelta.msg) + '</span>' +
              '<span class="jw-gear-delta-val" id="jw-cal-delta-badge">' + _esc(kcalDelta.val) + '</span>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="note-toggle-btn" data-note="n9" title="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '" aria-label="' + ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.addNote', 'Add note')) || 'Add note') + '">+</button>' +
          '<div class="note-drawer" id="n9">' +
            '<textarea id="jw-hydration-notes" placeholder="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.waterSourceNotesPlaceholder', 'Water source flow reliability notes…')) || 'Water source flow reliability notes…')) + '">' + _esc(dayData.hydrationNotes || '') + '</textarea>' +
          '</div>' +
        '</article>' +
        _pitchMarkup(dayData, dict) +

        finishStripHtml +

      '</div>' +
    '</div>' +
  '</div>';

  if (fullPanel) {
    // Full-panel (modal main): no generic widget header — the surface owns
    // its own title bar, so the wrapper skips headerHtml and the jw-title
    // anchor. aria-label carries the accessible name instead.
    slotEl.innerHTML = '<div class="widget journal-widget jw-full-panel" data-widget-state="expanded" role="region" aria-label="' + _esc(dict.widgetTitle) + '">' + bodyHtml + '</div>';
  } else if (typeof window !== 'undefined' && window.BaseWidget && typeof window.BaseWidget.container === 'function') {
    slotEl.innerHTML = window.BaseWidget.container(headerHtml + bodyHtml, 'journal-widget', { labelledBy: 'jw-title' });
  } else {
    slotEl.innerHTML = '<div class="widget journal-widget" data-widget-state="expanded" role="region" aria-labelledby="jw-title">' + headerHtml + bodyHtml + '</div>';
  }

  // Apply visibility rules + persisted collapse state to the rendered DOM.
  _journalApplyEditorTweaks(slotEl, {
    gear: _gearOn, weather: _weatherOn, crew: _crewOn, pitch: _pitchOn,
    hydration: _hydrationOn,
    sleepOn: _sleepOn, collapsedKeys: _collapsedKeys
  });

  // ── WIRING & TARGETED DOM UPDATES ──────────────────────────────────

  // 1-Tap Quick Log chips are bound by CONTAINER delegation (user report:
  // clicking a chip did nothing) and are wired FIRST so a later wiring
  // failure can never leave the chips dead. Each click adds the chip's
  // moment to the active day.
  var quickChipsWrap = slotEl.querySelector('#ql-chips-wrap');
  if (quickChipsWrap) {
    quickChipsWrap.addEventListener('click', function (e) {
      var chip = (e && e.target && e.target.closest) ? e.target.closest('.ql-chip') : null;
      if (!chip) return;
      var icon = chip.getAttribute('data-quick-icon') || '📍';
      var text = chip.getAttribute('data-quick-text') || chip.textContent.trim();
      _addMoment(icon, text);
    });
  }

  // 🎲 Random cover photo (user request): one tap swaps the cover for a
  // random curated outdoor photo so the journal never needs a pasted URL.
  var randomPhotoBtn = slotEl.querySelector('#trip-photo-random-btn');
  if (randomPhotoBtn) {
    randomPhotoBtn.addEventListener('click', function () {
      var pick = JOURNAL_COVER_POOL[Math.floor(Math.random() * JOURNAL_COVER_POOL.length)];
      state.tripPhotoUrl = pick;
      _saveState(state);
      var input = slotEl.querySelector('#trip-photo-url-input');
      if (input) input.value = pick;
      _updateCoverPreview(pick);
      _notifyCompanionUpdate();
    });
  }

  var _cachedInspectorSlot = null;
  // Live header-badge sync (user request: badges stayed on "Not set" after
  // editing — sliders/pills/stars/notes updated the value labels but never
  // recomputed the card's header badge). Runs through _notifyCompanionUpdate
  // because every editor mutation funnels there. Mirroring the exact mount
  // predicates keeps a fresh render == post-edit state. Count badges
  // (moments/links) and the gear-delta head badge have their own live
  // updaters, so those are left alone here.
  function _syncCardBadges() {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    // Re-read the LIVE current day (state.activeDay may have changed since
    // this closure captured dayData — e.g. a day switch remounts the widget
    // and then notifies through this stale closure, so writing the captured
    // dayData would stamp the WRONG day's values onto the new DOM).
    var live = dayData;
    try {
      if (state && state.days && state.activeDay && state.days[state.activeDay]) {
        live = state.days[state.activeDay];
      }
    } catch (_) {}
    var setBadge = function (secKey, done) {
      try {
        var art = slotEl.querySelector('article.jcard[data-sec-key="' + secKey + '"]');
        if (!art) return;
        var badge = art.querySelector('.jcard-head .badge');
        if (!badge) return;
        badge.textContent = done ? dict.done : dict.notSet;
        badge.className = 'badge ' + (done ? 'done' : '');
      } catch (_) { /* cosmetic */ }
    };
    // Same canonical model as the badges the mount rendered — the side-card
    // sync used to re-implement the presence tests, so a live edit could put
    // the two copies of the same badge back out of step.
    var liveDone = _sectionDoneByKey(live);
    setBadge('vibe', !!liveDone.vibe);
    setBadge('activity', !!liveDone.activity);
    setBadge('crew', !!liveDone.crew);
    setBadge('story', !!liveDone.story);
    setBadge('weather', !!liveDone.weather);
    setBadge('hydration', !!liveDone.hydration);
  }

  function _notifyCompanionUpdate() {
    _syncCardBadges();
    if (typeof window !== 'undefined') {
      if (!_cachedInspectorSlot || !_cachedInspectorSlot.isConnected) {
        _cachedInspectorSlot = document.querySelector('#at-insp-journal, #at-canvas-inspector-journal, #slot-journal-side, #slot-journal-inspector');
      }
      if (_cachedInspectorSlot && typeof window.mountJournalFull === 'function') {
        window.mountJournalFull(_cachedInspectorSlot);
      }
    }
  }

  // Collapsible Progressive TOC Sidebar Toggle
  var tocSidebarEl = slotEl.querySelector('#jw-toc-sidebar-el');
  var mainLayoutEl = slotEl.querySelector('#jw-main-layout');
  var tocCollapseBtn = slotEl.querySelector('#jw-toc-collapse-btn');
  if (tocCollapseBtn && tocSidebarEl && mainLayoutEl) {
    tocCollapseBtn.addEventListener('click', function () {
      tocSidebarEl.classList.toggle('toc-collapsed');
      mainLayoutEl.classList.toggle('toc-collapsed-layout');
    });
  }

  // TOC links smooth scroll and uncollapse
  var tocLinks = slotEl.querySelectorAll('.jw-toc-link');
  tocLinks.forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      tocLinks.forEach(function (l) { l.classList.remove('active'); });
      link.classList.add('active');
      var href = link.getAttribute('href');
      if (href) {
        var targetCard = slotEl.querySelector(href);
        if (targetCard) {
          if (targetCard.classList.contains('collapsed')) {
            targetCard.classList.remove('collapsed');
            var h = targetCard.querySelector('.jcard-head');
            if (h) h.setAttribute('aria-expanded', 'true');
          }
          targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
  });

  // Cover Photo Preview Updating Helper
  var tripCoverPreview = slotEl.querySelector('#trip-cover-preview');
  function _updateCoverPreview(url) {
    if (!tripCoverPreview) return;
    tripCoverPreview.innerHTML = '';
    url = (url || '').trim();
    if (url && (url.indexOf('http://') === 0 || url.indexOf('https://') === 0 || url.indexOf('data:image/') === 0)) {
      // Show placeholder while image loads to avoid unstyled alt text flash
      var placeholder = document.createElement('span');
      placeholder.className = 'photo-ico';
      placeholder.id = 'trip-cover-ico';
      placeholder.textContent = (window.UL_ICONS || {}).svgMountain || '🏔️';
      tripCoverPreview.appendChild(placeholder);

      var img = document.createElement('img');
      img.alt = 'Cover';
      img.src = url;
      img.style.display = 'none'; // Hide until loaded
      img.addEventListener('load', function () {
        // Swap placeholder with loaded image
        if (placeholder.parentNode === tripCoverPreview) {
          tripCoverPreview.removeChild(placeholder);
        }
        img.style.display = '';
      });
      img.addEventListener('error', function () {
        // On error, keep placeholder (already showing)
        if (img.parentNode === tripCoverPreview) {
          tripCoverPreview.removeChild(img);
        }
      });
      tripCoverPreview.appendChild(img);
    } else {
      var span = document.createElement('span');
      span.className = 'photo-ico';
      span.id = 'trip-cover-ico';
      span.textContent = (window.UL_ICONS || {}).svgMountain || '🏔️';
      tripCoverPreview.appendChild(span);
    }
  }

  // Trip-Level Metadata Wiring
  var tripNameInput = slotEl.querySelector('#trip-name-input');
  if (tripNameInput) {
    tripNameInput.addEventListener('input', function () {
      state.tripName = this.value;
      _saveState(state);
      // The trip's name is not the journal's private field: the hero and the
      // summary read the canonical draft, so a rename is written there too.
      _syncTripName(this.value);
      _notifyCompanionUpdate();
    });
  }

  var tripDescInput = slotEl.querySelector('#trip-desc-input');
  if (tripDescInput) {
    tripDescInput.addEventListener('input', function () {
      state.tripDesc = this.value;
      _saveState(state);
      _notifyCompanionUpdate();
    });
  }

  var tripPhotoInput = slotEl.querySelector('#trip-photo-url-input');
  if (tripPhotoInput) {
    tripPhotoInput.addEventListener('input', function () {
      state.tripPhotoUrl = this.value.trim();
      _saveState(state);
      _updateCoverPreview(state.tripPhotoUrl);
      _notifyCompanionUpdate();
    });
  }

  // Collapsible Card Headers
  function _toggleCard(card) {
    if (!card) return;
    card.classList.toggle('collapsed');
    var isExpanded = !card.classList.contains('collapsed');
    var head = card.querySelector('.jcard-head');
    if (head) head.setAttribute('aria-expanded', String(isExpanded));
    _persistCollapseState();
  }

  // User request: collapse/expand toggles persist per day across remounts
  // (day switch, autofill, companion refresh) so the journal never resets.
  function _persistCollapseState() {
    try {
      var list = [];
      var all = slotEl.querySelectorAll ? slotEl.querySelectorAll('article.jcard[data-sec-key]') : [];
      for (var i = 0; i < all.length; i++) {
        if (all[i].classList && all[i].classList.contains('collapsed')) {
          var k = all[i].getAttribute('data-sec-key');
          if (k) list.push(k);
        }
      }
      dayData.sectionsCollapsed = list;
      _saveState(state);
    } catch (_) {}
  }

  slotEl.querySelectorAll('.jcard.expandable .jcard-head').forEach(function (head) {
    head.addEventListener('click', function () {
      _toggleCard(head.closest('.jcard'));
    });
    head.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        _toggleCard(head.closest('.jcard'));
      }
    });
  });

  // Day Navigation
  var dayNav = slotEl.querySelector('#jw-day-nav-container');
  if (dayNav) {
    dayNav.addEventListener('click', function (e) {
      var btn = e.target.closest('.day-btn');
      if (!btn) return;
      var d = btn.getAttribute('data-day');
      if (!d) return;
      state.activeDay = d;
      if (!state.days) state.days = {};
      if (!state.days[d]) {
        state.days[d] = _createEmptyDay(d);
      }
      _saveState(state);
      mountJournalWidget(slotEl, props);
      _notifyCompanionUpdate();
    });
  }

  // Star Rating
  var starBtns = slotEl.querySelectorAll('#star-picker-grp .star-btn');
  var starScoreVal = slotEl.querySelector('#star-score-val');
  starBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var rating = parseInt(btn.getAttribute('data-star'), 10) || 0;
      dayData.rating = rating;
      _claimField(dayData, 'rating');
      _saveState(state);
      starBtns.forEach(function (b) {
        var val = parseInt(b.getAttribute('data-star'), 10) || 0;
        if (val <= rating) b.classList.add('active');
        else b.classList.remove('active');
      });
      if (starScoreVal) starScoreVal.textContent = rating > 0 ? rating.toFixed(1) : dict.notSet;
      _notifyCompanionUpdate();
    });
  });

  // Mood Grid
  var moodGrid = slotEl.querySelector('#jw-mood-grid');
  if (moodGrid) {
    moodGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-mood]');
      if (!btn) return;
      var mood = btn.getAttribute('data-mood');
      dayData.mood = mood;
      _claimField(dayData, 'mood');
      _saveState(state);

      var allBtns = moodGrid.querySelectorAll('[data-mood]');
      allBtns.forEach(function (b) {
        if (b.getAttribute('data-mood') === mood) b.classList.add('active');
        else b.classList.remove('active');
      });
      _notifyCompanionUpdate();
    });
  }

  // Range Sliders
  // `afterFn` (optional) runs after the value is written and saved — section 9
  // uses it to re-render its plan-vs-actual boxes live, so the delta cannot sit
  // stale beside a slider the user just dragged.
  function _bindSlider(id, propName, formatFn, afterFn) {
    var slider = slotEl.querySelector(id);
    if (!slider) return;
    slider.addEventListener('input', function () {
      dayData[propName] = this.value;
      _claimField(dayData, propName);
      _saveState(state);
      var valEl = this.parentElement.querySelector('.slider-val');
      if (valEl) {
        valEl.textContent = formatFn ? formatFn(this.value) : this.value;
      }
      if (typeof afterFn === 'function') { try { afterFn(this.value); } catch (_) {} }
      _notifyCompanionUpdate();
    });
  }

  _bindSlider('#jw-sleep-slider', 'sleep', function (v) { return _formatUnit(v, 'h', dict.notSet); });
  _bindSlider('#jw-energy-slider', 'energy', function (v) { return _formatUnit(v, '%', dict.notSet); });
  _bindSlider('#jw-distance-slider', 'distance', function (v) { return _formatUnit(v, 'km', dict.notSet); });
  _bindSlider('#jw-elevation-slider', 'elevation', function (v) { return _formatElevation(v, dict.notSet); });
  _bindSlider('#jw-moving-slider', 'movingTime', function (v) { return _formatTime(v, dict.notSet); });

  /** A forecast's own wording onto the card's four pill tokens.
   *  "Rainy" / "Sunny" / "Partly cloudy" are the strings the planner stores; the
   *  pills only ever light on Clear / Mixed / Rain / Gusts, so an unmapped
   *  forecast left every pill dark while the stored value was correct. */
  function _weatherPillFrom(cond) {
    var c = String(cond || '').toLowerCase();
    if (!c) return '';
    if (/rain|shower|drizzle|storm|thunder|snow|sleet|hail/.test(c)) return 'Rain';
    if (/gust|wind|gale|squall/.test(c)) return 'Gusts';
    if (/clear|sun|bright|fair/.test(c)) return 'Clear';
    if (/mixed|partly|cloud|overcast|fog|haze|mist/.test(c)) return 'Mixed';
    return '';
  }

  // Section 8: Gear Weight Sliders & Delta
  function _updateGearDelta() {
    dayData.gearDelta = _calculateDelta(dayData.plannedWeight, dayData.actualWeight);
    var r = _deltaRead(dayData.gearDelta);
    // The same sentence the render built, recomputed from the day's CURRENT
    // values: dragging the actual-weight slider moves the delta against the
    // plan, which never moves (it is the pack's own weight).
    var pva = _planVsActual(dayData.plannedWeight, dayData.actualWeight,
      { unit: 'kg', round: 2, noPlanMsg: _gearNoPlanMsg() });
    var msg = slotEl.querySelector('#jw-gear-delta-msg');
    if (msg) msg.textContent = pva.msg;
    var badge = slotEl.querySelector('#jw-gear-delta-badge');
    if (badge) badge.textContent = pva.val;
    var headBadge = slotEl.querySelector('#jw-gear-delta-badge-head');
    if (headBadge) {
      headBadge.textContent = dayData.gearDelta ? dayData.gearDelta : dict.notSet;
      headBadge.className = 'badge ' + (r.dir === 'over' ? 'warn' : (r.dir ? 'done' : ''));
    }
  }

  var actualSlider = slotEl.querySelector('#jw-actual-weight-slider');
  if (actualSlider) {
    actualSlider.addEventListener('input', function () {
      dayData.actualWeight = this.value;
      _claimField(dayData, 'actualWeight');
      _saveState(state);
      var valEl = this.parentElement.querySelector('.slider-val');
      if (valEl) valEl.textContent = _formatUnit(this.value, 'kg', dict.notSet);
      _updateGearDelta();
      _notifyCompanionUpdate();
    });
  }

  // Section 9: Hydration Sliders
  // Plan vs logged is recomputed from `hydTargets` (read at mount) and the day's
  // CURRENT value, so dragging a slider moves the delta even though the plan's
  // own number never changes.
  function _updateHydDeltas() {
    var w = _planVsActual(hydTargets.water, dayData.waterConsumed, { unit: 'L' });
    var wm = slotEl.querySelector('#jw-hyd-delta-msg');
    if (wm) wm.textContent = w.msg;
    var wb = slotEl.querySelector('#jw-hyd-delta-badge');
    if (wb) wb.textContent = w.val;
    var k = _planVsActual(hydTargets.calories, dayData.nutritionCalories, { unit: 'kcal', round: 'int' });
    var km = slotEl.querySelector('#jw-cal-delta-msg');
    if (km) km.textContent = k.msg;
    var kb = slotEl.querySelector('#jw-cal-delta-badge');
    if (kb) kb.textContent = k.val;
  }
  _bindSlider('#jw-water-slider', 'waterConsumed', function (v) { return _formatUnit(v, 'L', dict.notSet); }, _updateHydDeltas);
  _bindSlider('#jw-electrolytes-slider', 'electrolytes', function (v) { return _formatUnit(v, 'tabs', dict.notSet); });
  _bindSlider('#jw-calories-slider', 'nutritionCalories', function (v) { return _formatUnit(v, 'kcal', dict.notSet); }, _updateHydDeltas);
  _bindSlider('#jw-protein-slider', 'nutritionProtein', function (v) { return _formatUnit(v, 'g', dict.notSet); });
  _bindSlider('#jw-food-slider', 'nutritionFoodKg', function (v) { return _formatUnit(v, 'kg', dict.notSet); });

  // Story tags: add suggestion / remove chip + live badge + persistence.
  var tagsBox = slotEl.querySelector('#jw-tags-box');
  if (tagsBox) {
    tagsBox.addEventListener('click', function (e) {
      var tgt = e && e.target;
      if (!tgt || typeof tgt.closest !== 'function') return;
      var addBtn = tgt.closest('[data-tag-add]');
      var remBtn = tgt.closest('[data-tag-remove]');
      var tag = addBtn ? addBtn.getAttribute('data-tag-add') : (remBtn ? remBtn.getAttribute('data-tag-remove') : '');
      if (!tag) return;
      if (!Array.isArray(dayData.tags)) dayData.tags = [];
      if (addBtn) {
        if (dayData.tags.indexOf(tag) === -1) dayData.tags.push(tag);
      } else {
        dayData.tags = dayData.tags.filter(function (x) { return x !== tag; });
      }
      _saveState(state);
      var box = slotEl.querySelector('#jw-tags-box');
      if (box) box.innerHTML = _renderJournalTags(dayData.tags, _journalTagSuggestions(dayData, _readJournalTripDraft()));
      var sb = slotEl.querySelector('#jw-story-badge');
      if (sb) {
        var has = (dayData.notes && String(dayData.notes).trim()) || (dayData.tags && dayData.tags.length > 0);
        sb.textContent = has ? dict.done : dict.notSet;
        sb.className = 'badge ' + (has ? 'done' : '');
      }
      _notifyCompanionUpdate();
    });
  }  // Custom tag input: persist custom tags independently of suggestions.
  var customTagInput = slotEl.querySelector('#jw-tag-custom-input');
  var customTagAddBtn = slotEl.querySelector('#jw-tag-custom-add');
  if (customTagInput && customTagAddBtn) {
    var addCustomTag = function () {
      var v = String(customTagInput.value || '').trim().replace(/^#/, '');
      if (!v) return;
      if (!Array.isArray(dayData.tags)) dayData.tags = [];
      var key = v.toLowerCase();
      if (dayData.tags.map(function(t){return String(t).toLowerCase();}).indexOf(key) === -1) {
        dayData.tags.push(v);
        _saveState(state);
        var box = slotEl.querySelector('#jw-tags-box');
        if (box) box.innerHTML = _renderJournalTags(dayData.tags, _journalTagSuggestions(dayData, _readJournalTripDraft()));
        var sb = slotEl.querySelector('#jw-story-badge');
        if (sb) {
          var has = (dayData.notes && String(dayData.notes).trim()) || (dayData.tags && dayData.tags.length > 0);
          sb.textContent = has ? dict.done : dict.notSet;
          sb.className = 'badge ' + (has ? 'done' : '');
        }
        _notifyCompanionUpdate();
      }
      customTagInput.value = '';
    };
    customTagAddBtn.addEventListener('click', addCustomTag);
    customTagInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addCustomTag(); }
    });
  }

  // Pitch & Camp Comfort answers.
  var pitchGrp = slotEl.querySelector('[data-pitch-grp]');
  if (pitchGrp) {
    pitchGrp.addEventListener('click', function (e) {
      var btn = e && e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-pitch-val]') : null;
      if (!btn) return;
      var field = btn.getAttribute('data-pitch-field');
      var val = btn.getAttribute('data-pitch-val');
      if (!field) return;
      dayData[field] = val;
      _claimField(dayData, field);
      _saveState(state);
      var group = btn.parentElement;
      var opts = group.querySelectorAll ? group.querySelectorAll('.jw-pitch-opt') : [];
      for (var pi = 0; pi < opts.length; pi++) {
        opts[pi].classList[opts[pi].getAttribute('data-pitch-val') === val ? 'add' : 'remove']('active');
      }
      var anyP = !!_sectionDoneByKey(dayData).pitch;
      var pBadge = slotEl.querySelector('#sec-10 .jcard-head .badge');
      if (pBadge) {
        pBadge.textContent = anyP ? dict.done : dict.notSet;
        pBadge.className = 'badge ' + (anyP ? 'done' : '');
      }
      _notifyCompanionUpdate();
    });
  }
  var pitchNotesTa = slotEl.querySelector('#jw-pitch-notes');
  if (pitchNotesTa) {
    pitchNotesTa.addEventListener('input', function () {
      dayData.pitchNotes = this.value;
      _claimField(dayData, 'pitchNotes');
      _saveState(state);
      _notifyCompanionUpdate();
    });
  }

  // Autofill option pools — canonical values that mirror the pill options
  // rendered in the editor, so a filled day always re-mounts with the right
  // pill highlighted (user request: autofill should pick a vibe, a crew
  // morale, a random cover photo, tags, etc. instead of the same fixed
  // defaults every run).
  var MOOD_OPTS = ['Great', 'Good', 'Okay', 'Tired'];
  var CREW_OPTS = ['Fired Up', 'Solid Pace', 'Relaxed', 'Fatigued'];
  var WEATHER_OPTS = ['Clear', 'Mixed', 'Rain', 'Gusts'];
  var EXTRA_TAG_POOL = ['sunrise', 'sunset', 'ridge', 'waterfall', 'wildlife', 'viewpoint', 'goldenhour', 'steepclimb', 'rivercrossing', 'campsite'];
  // Plausible per-activity day metrics (km / m gain / moving hours) used to
  // seed the Activity & Movement section from the trip draft. Ranges keep
  // single days credible; the daily distance is derived from the planned
  // activity + duration when the draft doesn't carry an exact estimate.
  var ACTIVITY_METRICS = {
    hike:      { km: [8, 22],    up: [400, 1200], hrs: [4, 8] },
    walk:      { km: [5, 14],    up: [100, 500],  hrs: [2, 5] },
    trek:      { km: [12, 26],   up: [600, 1400], hrs: [5, 9] },
    backpack:  { km: [12, 26],   up: [500, 1300], hrs: [5, 9] },
    cycle:     { km: [30, 90],   up: [300, 1200], hrs: [3, 7] },
    bike:      { km: [30, 90],   up: [300, 1200], hrs: [3, 7] },
    trail:     { km: [6, 18],    up: [200, 900],  hrs: [2, 6] },
    run:       { km: [5, 16],    up: [100, 600],  hrs: [1, 3] },
    mountaineer: { km: [6, 16],  up: [700, 1600], hrs: [5, 10] },
    paddle:    { km: [8, 24],    up: [0, 60],     hrs: [3, 7] },
    kayak:     { km: [8, 24],    up: [0, 60],     hrs: [3, 7] },
    default:   { km: [6, 18],    up: [200, 800],  hrs: [3, 7] }
  };
  function _randBetween(min, max, roundTo) {
    roundTo = roundTo || 1;
    var raw = min + Math.random() * (max - min);
    return Math.round(raw / roundTo) * roundTo;
  }
  function _pickOne(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  // Purple robot Autofill: fills the rest of the day plausibly WITHOUT
  // overwriting anything the user already entered or selected. When a field
  // is empty the pick comes from a varied but internally-consistent pool so
  // two days never autofill to the identical clone. Sections the editor
  // gates off (crew/pitch/sleep) are skipped when those plugins/rows are off.
  function _autofillJournalDay() {
    var draft = _readJournalTripDraft() || {};
    var touched = [];
    var act = String(draft.activity || dayData.terrain || '').toLowerCase();

    // 1) Pick a trail vibe when the day has none (user request: autofill
    //    chooses a mood). "Great/Good" days are the norm — "Okay/Tired"
    //    only when the trip's own context suggests it.
    var mood = String(dayData.mood || '');
    if (!mood) {
      var tough = /hike|trek|backpack|mountaineer|summit|climb/i.test(act) &&
        (typeof draft.durationDays === 'number' && draft.durationDays >= 2);
      if (tough) mood = _pickOne(['Good', 'Great', 'Good', 'Okay']);
      else if (act) mood = _pickOne(['Great', 'Great', 'Good']);
      else mood = _pickOne(MOOD_OPTS);
      dayData.mood = mood;
      touched.push(_tt('vibe', 'estado de ánimo'));
    }
    var moodL = mood.toLowerCase();
    var moodHi = /great|epic/.test(moodL);
    var moodMid = /good/.test(moodL);
    var moodLow = /tired|rough|fatigued/.test(moodL);

    // 2) Energy / sleep / rating bands that FOLLOW the picked vibe (the old
    //    code hardcoded 70 / '7' / 4 for mood-less days and stale values for
    //    the rest — a "Tired" day could keep 80 energy).
    if (!dayData.energy) {
      dayData.energy = moodLow ? String(_randBetween(30, 55, 5))
        : (moodMid ? String(_randBetween(60, 75, 5))
          : (moodHi ? String(_randBetween(75, 95, 5))
            : String(_randBetween(50, 70, 5))));
      touched.push(dict.energy);
    }
    if (!dayData.sleep && _sleepOn) {
      dayData.sleep = moodLow ? String(_randBetween(5, 6.5, 0.5))
        : (moodMid ? String(_randBetween(6, 7.5, 0.5))
          : String(_randBetween(7, 8.5, 0.5)));
      touched.push(dict.sleep);
    }
    if (!dayData.rating) {
      dayData.rating = moodLow ? 2
        : (moodMid ? 4
          : (moodHi ? 5
            : (moodL === 'okay' ? 3 : 4)));
      touched.push(dict.rating);
    }

    // 3) Activity & Movement. When the trip draft carries a planned distance
    //    it is split across the planned days (the draft's distance is the
    //    WHOLE route, but this journal entry is ONE day); without one, a
    //    per-day band for the planned activity seeds the day. The editor
    //    expects km.
    var draftKm = null;
    if (typeof draft.estimatedDistance === 'number' && isFinite(draft.estimatedDistance) && draft.estimatedDistance > 0) {
      draftKm = draft.estimatedDistance;
    } else if (typeof draft.distance === 'number' && isFinite(draft.distance) && draft.distance > 0) {
      draftKm = draft.distance;
    }
    var plannedDays = _plannedJournalDayCount(draft);
    if (draftKm != null && plannedDays > 1) draftKm = draftKm / plannedDays;
    var metricKey = 'default';
    var keys = Object.keys(ACTIVITY_METRICS);
    for (var mk = 0; mk < keys.length; mk++) {
      if (act.indexOf(keys[mk]) !== -1) { metricKey = keys[mk]; break; }
    }
    var met = ACTIVITY_METRICS[metricKey] || ACTIVITY_METRICS.default;
    if (!dayData.distance) {
      dayData.distance = draftKm != null && draftKm > 0
        ? String(Math.round(draftKm * 10) / 10)
        : String(_randBetween(met.km[0], met.km[1], 0.5));
      touched.push(dict.distance);
    }
    if (!dayData.elevation) {
      dayData.elevation = String(_randBetween(met.up[0], met.up[1], 50));
      touched.push(dict.elevation);
    }
    if (!dayData.movingTime) {
      var distH = parseFloat(String(dayData.distance)) || met.km[1];
      var hrsLow = Math.max(1, Math.round(distH / 6));
      var hrsHi = Math.min(12, Math.max(hrsLow + 1, Math.round(distH / 2.5)));
      dayData.movingTime = String(_randBetween(hrsLow, hrsHi, 0.25));
      touched.push(dict.moving);
    }
    if (!dayData.terrain) {
      var terrainMap = [
        [/paddle|kayak|canoe|raft|swim/, 'River / Lake'],
        [/cycl|bike|mtb|gravel|spin/, 'Paved / Gravel'],
        [/trail|walk/, 'Easy Trail'],
        [/hike|trek|backpack|mountaineer|summit|climb|scrambl/, 'Mountain Trail'],
        [/run|jog/, 'Trail / Dirt']
      ];
      for (var ti = 0; ti < terrainMap.length; ti++) {
        if (terrainMap[ti][0].test(act)) { dayData.terrain = terrainMap[ti][1]; break; }
      }
    }

    // 4) Story: a narrative that references the vibe (varied phrasing) plus
    //    contextual tags from the suggestions + a touch of randomness.
    if (!dayData.notes) {
      var name = state.tripName || draft.tripName || '';
      var head = name ? name + ' — ' : '';
      var notesPool;
      if (moodLow) {
        notesPool = [
          _tt('A grinding day; the body asked for more than the trail gave. Pushed through and adjusted pace.', 'Día duro; el cuerpo pidió más de lo que el sendero dio. Aguante y ajusté el ritmo.'),
          _tt('Low energy from the start — kept moving in short bursts and saved the legs for tomorrow.', 'Poca energía desde el inicio: avancé a ratos y guardé fuerzas para mañana.')
        ];
      } else if (moodL === 'okay') {
        notesPool = [
          _tt('A steady, unspectacular day on trail — solid mileage and no drama.', 'Un día estable sin sobresaltos: buen kilometraje y sin contratiempos.'),
          _tt('Neither great nor bad — just a long, honest day of trail miles.', 'Ni genial ni malo: simplemente un día largo y honesto de sendero.')
        ];
      } else if (moodMid) {
        notesPool = [
          _tt('Good day out — clean trail flow, a few picture stops, and a rhythm that kept the miles easy.', 'Buen día: buen ritmo en el sendero, alguna parada para fotos y una cadencia que hizo fáciles los kilómetros.'),
          _tt('Solid day with steady legs and great light through the afternoon.', 'Jornada sólida con piernas estables y una luz magnífica por la tarde.')
        ];
      } else {
        notesPool = [
          _tt('A strong day — great energy, big views, and the kind of trail flow that makes the miles disappear.', 'Gran jornada: energía alta, vistas enormes y un ritmo que hizo volar los kilómetros.'),
          _tt('One of those days where everything clicked — weather, legs, and the trail all cooperated.', 'De esos días en que todo encaja: el tiempo, las piernas y el sendero cooperaron.')
        ];
      }
      dayData.notes = head + _pickOne(notesPool);
      touched.push(_tt('story narrative', 'narrativa'));
    }
    if ((!Array.isArray(dayData.tags) || dayData.tags.length === 0) && dayData.notes) {
      var sug = _journalTagSuggestions(dayData, draft);
      // Sprinkle a couple of extra topical tags so two days don't get the
      // exact same tag cloud, then cap at 5 and de-dupe.
      var pool = sug.concat(EXTRA_TAG_POOL);
      var want = Math.min(5, Math.max(3, pool.length));
      var seen = {};
      var tagsOut = [];
      var guard = 0;
      while (tagsOut.length < want && pool.length > 0 && guard < 30) {
        guard++;
        var pick = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        var key = String(pick || '').toLowerCase();
        if (pick && !seen[key]) { seen[key] = 1; tagsOut.push(pick); }
      }
      dayData.tags = tagsOut;
      touched.push(_tt('tags', 'etiquetas'));
    }

    // 5) Cover photo (user request: autofill picks a random photo when the
    //    journal has none). Honors a draft-planned photo first, then the
    //    curated random pool (same pool as the 🎲 button).
    if (!state.tripPhotoUrl && draft.coverPhotoUrl && /^https?:\/\//.test(String(draft.coverPhotoUrl))) {
      state.tripPhotoUrl = draft.coverPhotoUrl;
      touched.push(_tt('cover photo', 'foto de portada'));
    } else if (!state.tripPhotoUrl && !draft.coverPhotoUrl) {
      state.tripPhotoUrl = _pickOne(JOURNAL_COVER_POOL);
      touched.push(_tt('cover photo', 'foto de portada'));
    }

    // 6) Trail moments — seed the timeline from the same context-aware
    //    quick-log chips the user can tap, capped at two (user request:
    //    autofill fills the day so the journal doesn't open empty). Only
    //    when the user logged no moment yet, and only with a chip whose
    //    context applies (activity / overnight / wet).
    if (!Array.isArray(dayData.moments) || dayData.moments.length === 0) {
      var chipPool = _journalQuickChips(draft, dayData);
      var seedCount = Math.min(2, chipPool.length);
      if (seedCount > 0) {
        var shuffle = chipPool.slice();
        for (var si = shuffle.length - 1; si > 0; si--) {
          var sj = Math.floor(Math.random() * (si + 1));
          var tmp = shuffle[si]; shuffle[si] = shuffle[sj]; shuffle[sj] = tmp;
        }
        var newMoments = [];
        for (var ci = 0; ci < seedCount; ci++) {
          var chip = shuffle[ci];
          var ctx = _momentCtx(activeDayKey);
          var d = new Date();
          var hh = String(d.getHours()).padStart(2, '0');
          var mm = String(d.getMinutes()).padStart(2, '0');
          newMoments.push({
            id: _generateId('mom'),
            time: hh + ':' + mm,
            icon: chip.icon || '📍',
            text: chip.text,
            location: ctx.location || '',
            date: ctx.date || ''
          });
        }
        dayData.moments = newMoments;
        touched.push(dict.sec3Title);
      }
    }

    // 7) Weather: prefer the actual forecast the planner seeded; otherwise a
    //    canonical condition pill + temperature band consistent with it.
    if (!dayData.actualCondition) {
      dayData.actualCondition = dayData.predictedCondition || _pickOne(WEATHER_OPTS);
      touched.push(dict.sec7Title);
    }
    if (!dayData.actualMinTemp || !dayData.actualMaxTemp) {
      if (!dayData.actualMinTemp) {
        dayData.actualMinTemp = dayData.predictedMinTemp != null ? dayData.predictedMinTemp
          : String(_randBetween(4, 12, 1));
      }
      if (!dayData.actualMaxTemp) {
        dayData.actualMaxTemp = dayData.predictedMaxTemp != null ? dayData.predictedMaxTemp
          : String(_randBetween(16, 26, 1));
      }
      if (touched.indexOf(dict.sec7Title) === -1) touched.push(dict.sec7Title);
    }
    if (!dayData.actualWeight) {
      if (dayData.plannedWeight) {
        dayData.actualWeight = dayData.plannedWeight;
        touched.push(dict.sec8Title);
      } else if (draft.totalPackWeight) {
        dayData.actualWeight = String(draft.totalPackWeight);
        touched.push(dict.sec8Title);
      } else if (draft.totalWeight) {
        dayData.actualWeight = String(draft.totalWeight);
        touched.push(dict.sec8Title);
      }
    }
    var hydTouched = false;
    if (!dayData.waterConsumed) {
      dayData.waterConsumed = draft.hydrationTarget != null ? String(draft.hydrationTarget)
        : (moodHi || moodMid ? String(_randBetween(2, 3.5, 0.5)) : String(_randBetween(1.5, 2.5, 0.5)));
      hydTouched = true;
    }
    if (!dayData.electrolytes) {
      dayData.electrolytes = draft.electrolytes != null ? String(draft.electrolytes)
        : (moodLow ? String(_randBetween(2, 4, 1)) : String(_randBetween(1, 3, 1)));
      hydTouched = true;
    }
    if (hydTouched) touched.push(dict.sec9Title);

    // Nutrition (user request): same plan the Hydration & Nutrition widget
    // computes — calories / protein / food weight per day — filled when the
    // journal's own prefill left a row blank (an old saved journal, or a field
    // the trip had nothing to seed). A PRISTINE journal is no longer the
    // precondition: JournalService seeds per field and never rewrites a value
    // the user wrote.
    if (!dayData.nutritionCalories || !dayData.nutritionProtein || !dayData.nutritionFoodKg) {
      try {
        if (typeof window !== 'undefined' && window.HydrationScenarioCalculator &&
            typeof window.HydrationScenarioCalculator.calculate === 'function') {
          var hydIn = (typeof window.HydrationScenarioCalculator.tripDraftScenario === 'function')
            ? window.HydrationScenarioCalculator.tripDraftScenario(draft)
            : draft;
          var hydOut = window.HydrationScenarioCalculator.calculate(hydIn) || {};
          var nutriTouched = false;
          if (!dayData.nutritionCalories && (hydOut.humanCalories || hydOut.totalCalories)) {
            var kcalV = Math.round(hydOut.humanCalories || hydOut.totalCalories);
            if (kcalV > 0) { dayData.nutritionCalories = String(kcalV); nutriTouched = true; }
          }
          if (!dayData.nutritionProtein && hydOut.protein) {
            dayData.nutritionProtein = String(hydOut.protein);
            nutriTouched = true;
          }
          if (!dayData.nutritionFoodKg && hydOut.foodKg) {
            dayData.nutritionFoodKg = String(Math.round(hydOut.foodKg * 100) / 100);
            nutriTouched = true;
          }
          if (nutriTouched && touched.indexOf(dict.sec9Title) === -1) touched.push(dict.sec9Title);
        }
      } catch (_) {}
    }

    if (_crewOn && !dayData.crewMorale) {
      dayData.crewMorale = moodLow ? _pickOne(['Relaxed', 'Fatigued'])
        : (moodMid ? _pickOne(['Solid Pace', 'Relaxed'])
          : (moodHi ? _pickOne(['Fired Up', 'Solid Pace']) : _pickOne(CREW_OPTS)));
      touched.push(dict.sec4Title);
    }

    if (_pitchOn && (!dayData.pitchGround || !dayData.pitchWind || !dayData.pitchNoise || !dayData.pitchSleep)) {
      // Draw each unanswered pitch row from its own canonical option set
      // (PITCH_ROW_DEFS), with a mild tilt toward the "good night" picks.
      for (var pr = 0; pr < PITCH_ROW_DEFS.length; pr++) {
        var pf = PITCH_ROW_DEFS[pr].field;
        if (dayData[pf]) continue;
        var good = PITCH_ROW_DEFS[pr].options[0][0];
        var rest = PITCH_ROW_DEFS[pr].options.slice(1).map(function (o) { return o[0]; });
        dayData[pf] = Math.random() < 0.6 ? good : _pickOne(rest);
      }
      touched.push(dict.sec10Title);
    }

    // Autofill is an explicit user action over the whole day, so the values it
    // leaves behind are the user's (they asked for them) — the section pills
    // and this widget's own badges must agree about that.
    if (typeof window !== 'undefined' && window.JournalService &&
        typeof window.JournalService.claimPrefilledValues === 'function') {
      try { window.JournalService.claimPrefilledValues(dayData); } catch (_) {}
    }
    _saveState(state);
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      try {
        // Re-read the LIVE day (the closure's ratingVal/dayData may be stale
        // after a remount) so the toast is honest. "Complete" mirrors the
        // editor's completion gates — links stay optional.
        var liveDay = state.days && state.days[state.activeDay] ? state.days[state.activeDay] : dayData;
        var lRating = Number(liveDay.rating) || 0;
        var lWater = _formatNumber(liveDay.waterConsumed);
        var lElectro = _formatNumber(liveDay.electrolytes);
        var dayIsComplete = !!(
          lRating > 0 &&
          _formatNumber(liveDay.distance) != null &&
          Array.isArray(liveDay.moments) && liveDay.moments.length > 0 &&
          (liveDay.crewMorale || !_crewOn) &&
          liveDay.notes &&
          liveDay.actualCondition &&
          (lWater != null || lElectro != null || _formatNumber(liveDay.nutritionCalories) != null || liveDay.hydrationNotes)
        );
        var toastMsg;
        if (touched.length > 0) {
          if (dayIsComplete) {
            toastMsg = _tt('Autofilled ✨ Day looks complete.', 'Autocompletado ✨ El día está completo.');
          } else {
            toastMsg = _tt('Autofilled: ', 'Autocompletado: ') + touched.join(', ');
          }
        } else {
          toastMsg = dayIsComplete
            ? _tt('Day already looks complete ✨', 'Este día ya está completo ✨')
            : _tt('Nothing to autofill', 'Nada que autocompletar');
        }
        window.globalShowToast(toastMsg);
      } catch (_) {}
    }
    mountJournalWidget(slotEl, props);
    _notifyCompanionUpdate();
  }
  var autofillBtn = slotEl.querySelector('#jw-autofill-btn');
  if (autofillBtn) {
    autofillBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      _autofillJournalDay();
    });
  }

  // Section 7: Weather Sliders & Pills
  function _updateWeatherDelta() {
    var pva = _weatherPlanVsActual(dayData, dict);
    var m = slotEl.querySelector('#jw-weather-delta-msg');
    if (m) m.textContent = pva.msg;
    var b = slotEl.querySelector('#jw-weather-delta-badge');
    if (b) b.textContent = pva.val;
  }
  _bindSlider('#jw-min-temp-slider', 'actualMinTemp', function (v) { return _formatUnit(v, '°C', dict.notSet); }, _updateWeatherDelta);
  _bindSlider('#jw-max-temp-slider', 'actualMaxTemp', function (v) { return _formatUnit(v, '°C', dict.notSet); }, _updateWeatherDelta);

  var weatherGrid = slotEl.querySelector('#jw-weather-grid');
  if (weatherGrid) {
    weatherGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-actual-weather]');
      if (!btn) return;
      var w = btn.getAttribute('data-actual-weather');
      dayData.actualCondition = w;
      _claimField(dayData, 'actualCondition');
      _saveState(state);

      var allBtns = weatherGrid.querySelectorAll('[data-actual-weather]');
      allBtns.forEach(function (b) {
        if (b.getAttribute('data-actual-weather') === w) b.classList.add('active');
        else b.classList.remove('active');
      });
      _notifyCompanionUpdate();
    });
  }

  // Section 4: Crew Morale Pills
  var crewGrid = slotEl.querySelector('#jw-crew-grid');
  if (crewGrid) {
    crewGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-crew-morale]');
      if (!btn) return;
      var morale = btn.getAttribute('data-crew-morale');
      dayData.crewMorale = morale;
      _claimField(dayData, 'crewMorale');
      _saveState(state);

      var allBtns = crewGrid.querySelectorAll('[data-crew-morale]');
      allBtns.forEach(function (b) {
        if (b.getAttribute('data-crew-morale') === morale) b.classList.add('active');
        else b.classList.remove('active');
      });
      _notifyCompanionUpdate();
    });
  }

  // Contextual Note Drawers (+)
  slotEl.querySelectorAll('.note-toggle-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var noteId = btn.getAttribute('data-note');
      var drawer = slotEl.querySelector('#' + noteId);
      if (drawer) {
        drawer.classList.toggle('open');
        if (drawer.classList.contains('open')) {
          var ta = drawer.querySelector('textarea');
          if (ta) setTimeout(function () { ta.focus(); }, 60);
        }
      }
    });
  });

  // Textarea binds
  function _bindTextarea(id, propName) {
    var ta = slotEl.querySelector(id);
    if (!ta) return;
    ta.addEventListener('input', function () {
      dayData[propName] = this.value;
      _claimField(dayData, propName);
      _saveState(state);
      _notifyCompanionUpdate();
    });
  }
  _bindTextarea('#jw-entry-title', 'title');
  _bindTextarea('#jw-notes-input', 'notes');
  _bindTextarea('#jw-crew-notes', 'crewNotes');
  _bindTextarea('#jw-gear-notes', 'gearNotes');
  _bindTextarea('#jw-weather-notes', 'weatherNotes');
  _bindTextarea('#jw-hydration-notes', 'hydrationNotes');

  // Moments Append & Delete
  var momentsContainer = slotEl.querySelector('#moments-container');
  var momentsCountBadge = slotEl.querySelector('#moments-count-badge');

  function _updateMomentsCountBadge() {
    if (momentsCountBadge) {
      var count = Array.isArray(dayData.moments) ? dayData.moments.length : 0;
      momentsCountBadge.textContent = count > 0 ? ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.loggedCount', '{n} logged')) || '{n} logged').replace('{n}', String(count)) : dict.notSet;
      momentsCountBadge.className = 'badge ' + (count > 0 ? 'done' : '');
    }
  }

  function _addMoment(icon, text) {
    if (!text) return;
    if (!Array.isArray(dayData.moments)) dayData.moments = [];
    var now = new Date();
    var timeStr = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    var ctx = _momentCtx(activeDayKey);
    var newM = { id: _generateId('mom'), time: timeStr, icon: icon || '📍', text: text, location: ctx.location || '', date: ctx.date || '' };
    dayData.moments.push(newM);
    _saveState(state);

    var emptyMsg = slotEl.querySelector('#jw-moments-empty');
    if (emptyMsg) emptyMsg.remove();

    var row = document.createElement('div');
    row.className = 'moment-item flash-added';
    row.setAttribute('data-moment-row', newM.id);

    var icoSpan = document.createElement('span');
    icoSpan.textContent = newM.icon;
    var txtSpan = document.createElement('span');
    txtSpan.style.flex = '1';
    var txtWrap = document.createElement('span');
    txtWrap.textContent = newM.text;
    txtSpan.appendChild(txtWrap);
    if (newM.location || newM.date) {
      var metaSpan = document.createElement('span');
      metaSpan.className = 'moment-meta';
      metaSpan.textContent = (newM.location ? '📍 ' + newM.location + ' · ' : '📅 ') + (newM.date || '');
      txtSpan.appendChild(metaSpan);
    }
    var timeSpan = document.createElement('span');
    timeSpan.className = 'time-chip';
    timeSpan.textContent = newM.time;
    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'moment-del-btn';
    delBtn.setAttribute('data-moment-del-id', newM.id);
    delBtn.setAttribute('aria-label', 'Delete moment');
    delBtn.textContent = '✕';

    row.appendChild(icoSpan);
    row.appendChild(txtSpan);
    row.appendChild(timeSpan);
    row.appendChild(delBtn);
    momentsContainer.appendChild(row);

    _updateMomentsCountBadge();
    setTimeout(function () { row.classList.remove('flash-added'); }, 1200);
    _notifyCompanionUpdate();
  }



  // Custom Moment Add
  var customMomInput = slotEl.querySelector('#custom-moment-input');
  var customMomBtn = slotEl.querySelector('#custom-moment-add-btn');
  if (customMomBtn && customMomInput) {
    var doAddMom = function () {
      var val = customMomInput.value.trim();
      if (!val) return;
      _addMoment('📍', val);
      customMomInput.value = '';
    };
    customMomBtn.addEventListener('click', doAddMom);
    customMomInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddMom();
    });
  }

  if (momentsContainer) {
    momentsContainer.addEventListener('click', function (e) {
      var delBtn = e.target.closest('[data-moment-del-id]');
      if (!delBtn) return;
      var momId = delBtn.getAttribute('data-moment-del-id');
      if (Array.isArray(dayData.moments)) {
        dayData.moments = dayData.moments.filter(function (m) { return m.id !== momId; });
        _saveState(state);

        var row = momentsContainer.querySelector('[data-moment-row="' + momId + '"]');
        if (row) row.remove();
        _updateMomentsCountBadge();

        if (dayData.moments.length === 0) {
          momentsContainer.innerHTML = '<div id="jw-moments-empty" style="padding:8px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">No trail moments logged yet. Tap a 1-Tap Log chip above or add below.</div>';
        }
        _notifyCompanionUpdate();
      }
    });
  }

  // Links Add & Delete
  var linksContainer = slotEl.querySelector('#links-container');
  var linksCountBadge = slotEl.querySelector('#links-count-badge');
  var linkAddBtn = slotEl.querySelector('#link-add-btn');
  var linkUrlInput = slotEl.querySelector('#link-url-input');
  var linkProvSelect = slotEl.querySelector('#link-provider-select');

  function _updateLinksCountBadge() {
    if (linksCountBadge) {
      var count = Array.isArray(dayData.links) ? dayData.links.length : 0;
      var linkWord = (count === 1)
        ? (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.linkSingular', 'link')) || 'link'))
        : (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.linkPlural', 'links')) || 'links'));
      linksCountBadge.textContent = count > 0 ? (count + ' ' + linkWord) : dict.notSet;
      linksCountBadge.className = 'badge ' + (count > 0 ? 'done' : '');
    }
  }

  if (linkAddBtn && linkUrlInput && linkProvSelect && linksContainer) {
    var doAddLink = function () {
      var url = linkUrlInput.value.trim();
      if (!url) return;
      var prov = linkProvSelect.value || '🔗 Link';
      if (!Array.isArray(dayData.links)) dayData.links = [];
      var newL = { id: _generateId('lnk'), provider: prov, url: url };
      dayData.links.push(newL);
      _saveState(state);

      var emptyMsg = slotEl.querySelector('#jw-links-empty');
      if (emptyMsg) emptyMsg.remove();

      var row = document.createElement('div');
      row.className = 'link-item-row';
      row.setAttribute('data-link-row', newL.id);

      var provSpan = document.createElement('span');
      provSpan.className = 'link-provider-badge';
      provSpan.textContent = newL.provider;

      var urlSpan = document.createElement('span');
      urlSpan.className = 'link-url-text';
      urlSpan.textContent = newL.url;

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'link-del-btn';
      delBtn.setAttribute('data-link-del-id', newL.id);
      delBtn.setAttribute('aria-label', 'Delete link');
      delBtn.textContent = '✕';

      row.appendChild(provSpan);
      row.appendChild(urlSpan);
      row.appendChild(delBtn);
      linksContainer.appendChild(row);

      _updateLinksCountBadge();
      linkUrlInput.value = '';
      _notifyCompanionUpdate();
    };
    linkAddBtn.addEventListener('click', doAddLink);
    linkUrlInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAddLink();
    });
  }

  if (linksContainer) {
    linksContainer.addEventListener('click', function (e) {
      var delBtn = e.target.closest('[data-link-del-id]');
      if (!delBtn) return;
      var linkId = delBtn.getAttribute('data-link-del-id');
      if (Array.isArray(dayData.links)) {
        dayData.links = dayData.links.filter(function (l) { return l.id !== linkId; });
        _saveState(state);

        var row = linksContainer.querySelector('[data-link-row="' + linkId + '"]');
        if (row) row.remove();
        _updateLinksCountBadge();

        if (dayData.links.length === 0) {
          linksContainer.innerHTML = '<div id="jw-links-empty" style="padding:6px; font-size:11.5px; color:var(--text-tertiary,#64748b); font-style:italic; text-align:center;">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.journal.noLinks', 'No activity or photo links added yet. Add one below.')) || 'No activity or photo links added yet. Add one below.')) + '</div>';
        }
        _notifyCompanionUpdate();
      }
    });
  }

  // Complete / Finish Mission Action
  var finishBtn = slotEl.querySelector('#jw-finish-mission-btn');
  if (finishBtn) {
    finishBtn.addEventListener('click', function () {
      var _doFinish = function () {
        if (typeof window.globalFinishMission === 'function') {
          try { window.globalFinishMission(); } catch (_) {}
        }
        if (typeof window.globalHandleDebriefStep === 'function') {
          try { window.globalHandleDebriefStep(); } catch (_) {}
        }
        if (typeof window.globalShowPanel === 'function') {
          try { window.globalShowPanel('summary'); } catch (_) {}
        }
        if (typeof window.atApplyStepWidgetLayout === 'function') {
          try {
            var canvas = document.getElementById('at-canvas');
            if (canvas) window.atApplyStepWidgetLayout(canvas, 'summary');
          } catch (_) {}
        }
      };

      // Shared finish-confirm (user request): the SAME full trip-summary
      // preview every finish surface uses (window.atShowFinishPreview — the
      // modal shows exactly how the trip will be recorded, with Cancel /
      // Complete). Falls back to the legacy compact confirm dialogs below
      // when the preview seam isn't available (early load / headless), so
      // the finish action can never silently skip confirmation.
      var _previewShown = false;
      if (typeof window !== 'undefined' && typeof window.atShowFinishPreview === 'function') {
        try { _previewShown = !!window.atShowFinishPreview({ onFinish: _doFinish }); } catch (_) {}
      }
      if (!_previewShown && typeof window.globalShowDeleteConfirmModal === 'function') {
        window.globalShowDeleteConfirmModal({
          title: 'Complete Trip',
          message: 'Mark this trip as complete and view full summary debrief?',
          confirmLabel: 'Complete',
          onConfirm: _doFinish
        });
      } else if (!_previewShown && typeof window.globalShowConfirmDialogV2 === 'function') {
        // Modern fallback: the canonical dialog (ModalsController) is always
        // available — don't skip the confirmation when the legacy modal isn't.
        window.globalShowConfirmDialogV2({
          title: 'Complete Trip',
          message: 'Mark this trip as complete and view full summary debrief?',
          confirmLabel: 'Complete',
          cancelLabel: 'Cancel',
          onConfirm: _doFinish
        });
      } else if (!_previewShown) {
        _doFinish();
      }
    });
  }
}

function unmountJournalWidget(slotEl) {
  // The write-back target belongs to the mount that received it.
  _archiveEntry = null;
  if (slotEl) slotEl.innerHTML = '';
}

// ── Global & Registry Registration ────────────────────────────────────────

if (typeof window !== 'undefined') {
  window.mountJournalWidget = mountJournalWidget;
  window.unmountJournalWidget = unmountJournalWidget;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('Journal', {
      name: 'Trip Journal',
      category: 'trips',
      icon: '📓',
      mount: mountJournalWidget,
      unmount: unmountJournalWidget
    });
  }
}

export { mountJournalWidget, unmountJournalWidget };

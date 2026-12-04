/**
 * js/camp-checklist.mjs — ONE Camp Checklist dialog for every pitch surface.
 * =========================================================================
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * Three surfaces offer a camp checklist — the compact Pitch widget, the pitch
 * drawer, and the Pitch Guide — and each one used to carry its own copy. The
 * copies are gone. The bridge is `window.CampChecklist`; nothing else may open
 * a camp dialog.
 *
 * DESIGN
 * ------
 *  - `<dialog>` + `showModal()` (top layer), styles injected once into `<head>`.
 *  - One step = one real `<button aria-pressed>` (44px tall, keyboard-native).
 *  - A tick repaints the list, not the dialog; focus returns to the pressed row.
 *  - Storage is mode-scoped and read through TripDialedStorage so keys are
 *    namespaced; legacy flat documents are still READ and retired on first write.
 *    Document shape is unchanged: `{ "<dayIndex>": { "<itemKey>": true } }`.
 *  - Modes:
 *      - setup (default): evening/camp setup routine, storage `td_pitch_camp_checklist`.
 *      - lift: break-camp/departure routine for no-camp/lift days, storage
 *        `td_pitch_break_camp_checklist` (separate so setup ticks are preserved).
 *  - This tracks the user's own routine only — no trip/pack/score writes.
 */

/** Camp setup steps (evening), in the order they are actually done. */
export var ITEMS = [
  { key: 'pitch', icon: 'svgCamp', labelKey: 'campChecklist.item.pitch', label: 'Pitch the tent' },
  { key: 'sleep', icon: 'svgMoon', labelKey: 'campChecklist.item.sleep', label: 'Set up the sleeping system' },
  { key: 'water', icon: 'svgDroplet', labelKey: 'campChecklist.item.water', label: 'Filter & store water' },
  { key: 'cook', icon: 'svgMeal', labelKey: 'campChecklist.item.cook', label: 'Cook dinner' },
  { key: 'food', icon: 'svgBox', labelKey: 'campChecklist.item.food', label: 'Hang / store food' },
  { key: 'wash', icon: 'svgDroplet', labelKey: 'campChecklist.item.wash', label: 'Wash up away from water' },
  { key: 'gear', icon: 'svgBox', labelKey: 'campChecklist.item.gear', label: 'Stage gear for the morning' },
  { key: 'layers', icon: 'svgThermometer', labelKey: 'campChecklist.item.layers', label: 'Lay out warm layers' }
];

/** Break-camp / lift-tent steps for a no-camp departure day. */
export var LIFT_ITEMS = [
  { key: 'breakfast', icon: 'svgMeal', labelKey: 'campChecklist.lift.item.breakfast', label: 'Breakfast and refill water' },
  { key: 'packSleep', icon: 'svgBox', labelKey: 'campChecklist.lift.item.packSleep', label: 'Pack sleeping system' },
  { key: 'strikeTent', icon: 'svgCamp', labelKey: 'campChecklist.lift.item.strikeTent', label: 'Take down and pack shelter' },
  { key: 'trash', icon: 'svgSparkle', labelKey: 'campChecklist.lift.item.trash', label: 'Collect trash and check campsite' },
  { key: 'layersLift', icon: 'svgThermometer', labelKey: 'campChecklist.lift.item.layers', label: 'Dress for departure conditions' },
  { key: 'finalCheck', icon: 'svgCheck', labelKey: 'campChecklist.lift.item.finalCheck', label: 'Final gear check and depart' }
];

/** Storage documents (mode-scoped). Shape unchanged: `{ "<dayIndex>": { "<itemKey>": true } }`. */
export var STORAGE_KEY = 'td_pitch_camp_checklist';
export var LIFT_STORAGE_KEY = 'td_pitch_break_camp_checklist';

var MODES = {
  setup: {
    mode: 'setup',
    items: ITEMS,
    storageKey: STORAGE_KEY,
    titleKey: 'campChecklist.title',
    title: 'Camp Setup Checklist',
    titleIcon: 'svgCamp',
    allDoneKey: 'campChecklist.allDone',
    allDone: 'All set for tonight \u2713',
    progressAriaKey: 'campChecklist.progressAria',
    progressAria: 'Camp setup progress',
    itemsAriaKey: 'campChecklist.itemsLabel',
    itemsAria: 'Camp setup steps'
  },
  lift: {
    mode: 'lift',
    items: LIFT_ITEMS,
    storageKey: LIFT_STORAGE_KEY,
    titleKey: 'campChecklist.lift.title',
    title: 'Break Camp Checklist',
    titleIcon: 'svgBox',
    allDoneKey: 'campChecklist.lift.allDone',
    allDone: 'Ready to depart \u2713',
    progressAriaKey: 'campChecklist.lift.progressAria',
    progressAria: 'Break camp progress',
    itemsAriaKey: 'campChecklist.lift.itemsLabel',
    itemsAria: 'Break camp steps'
  }
};

function _modeOf(modeOrOpts) {
  if (modeOrOpts && typeof modeOrOpts === 'object') modeOrOpts = modeOrOpts.mode;
  return (modeOrOpts === 'lift') ? MODES.lift : MODES.setup;
}

var _CC_FALLBACK_ICONS = {
  svgDroplet: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s6 6.4 6 10.3A6 6 0 0 1 6 13.8c0-3.9 6-10.3 6-10.3z"></path></svg>',
  svgSunrise: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 19h18"></path><path d="M7 19a5 5 0 0 1 10 0"></path><path d="M12 8V3"></path><path d="M9.5 5.5 12 3l2.5 2.5"></path></svg>',
  svgClock: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5"></circle><path d="M12 7.5V12l3 2"></path></svg>'
};

function _ccTint(key, mode) {
  var isLift = mode === 'lift';
  var map = {
    pitch:      { fg: '#06b6d4', bg: 'rgba(6,182,212,0.14)' },
    sleep:      { fg: '#a78bfa', bg: 'rgba(167,139,250,0.14)' },
    water:      { fg: '#38bdf8', bg: 'rgba(56,189,248,0.14)' },
    cook:       { fg: '#fb923c', bg: 'rgba(251,146,60,0.14)' },
    food:       { fg: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
    wash:       { fg: '#22d3ee', bg: 'rgba(34,211,238,0.14)' },
    gear:       { fg: '#94a3b8', bg: 'rgba(148,163,184,0.14)' },
    layers:     { fg: '#f87171', bg: 'rgba(248,113,113,0.14)' },
    breakfast:  { fg: '#fb923c', bg: 'rgba(251,146,60,0.14)' },
    packSleep:  { fg: '#a78bfa', bg: 'rgba(167,139,250,0.14)' },
    strikeTent: { fg: '#06b6d4', bg: 'rgba(6,182,212,0.14)' },
    trash:      { fg: '#34d399', bg: 'rgba(52,211,153,0.14)' },
    layersLift: { fg: '#f87171', bg: 'rgba(248,113,113,0.14)' },
    finalCheck: { fg: '#10b981', bg: 'rgba(16,185,129,0.14)' }
  };
  return map[key] || (isLift ? { fg: '#f59e0b', bg: 'rgba(245,158,11,0.14)' } : { fg: '#06b6d4', bg: 'rgba(6,182,212,0.14)' });
}

function _iconHtml(name, fallback) {
  try {
    if (name && typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[name]) {
      return '<span class="cc-svg" aria-hidden="true">' + window.UL_ICONS[name] + '</span>';
    }
  } catch (_) {}
  var fbSvg = (name && _CC_FALLBACK_ICONS[name]) ? _CC_FALLBACK_ICONS[name] : '';
  return '<span class="cc-svg" aria-hidden="true">' + (fbSvg || _esc(fallback || '')) + '</span>';
}

// Which days camp (`{ [dayIndex]: true }`), from the schedule seam — explicit
// schedule, else the one the trip's own window derives. It used to read only
// the SAVED schedule, so a draft without one had no per-day mode at all and the
// dialog put the evening routine on every tab: day 2 of a two-day trip showed
// "Camp Setup Checklist" on the morning it breaks camp (user report
// 2026-12-04: "if day 2 is a camp break, show the camp break version").
function _campDaySet(draft) {
  try {
    var api = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
    if (api && typeof api.campDaySet === 'function') return api.campDaySet(draft);
  } catch (_) { /* fall through to the local read */ }
  var camps = (draft && draft.itinerarySchedule && Array.isArray(draft.itinerarySchedule.overnightCamps))
    ? draft.itinerarySchedule.overnightCamps : null;
  if (!camps || !camps.length) return null;
  var set = {};
  for (var i = 0; i < camps.length; i++) {
    var c = camps[i]; if (!c) continue;
    var day = (c.dayIndex != null) ? Number(c.dayIndex) : Number(c.nightIndex);
    if (isFinite(day)) set[day] = true;
  }
  return set;
}

/**
 * The routine a given day opens with: `'setup'` for a night under canvas,
 * `'lift'` for a departure morning. Exported so the day tabs and the dialog
 * title are decided by the same answer, and so a test can ask the question
 * without building a DOM.
 */
export function dayModeFor(draft, dayIndex) {
  var set = _campDaySet(draft);
  if (!set) return 'setup';
  return set[dayIndex] ? 'setup' : 'lift';
}

function _dayMode(dayIndex) {
  if (_forceMode) return _forceMode;
  if (!_campSet) return MODES.setup;
  return _campSet[dayIndex] ? MODES.setup : MODES.lift;
}

/** Day tabs are rendered synchronously, so a nonsense `durationDays` (a unit
 *  mix-up, a hand-edited draft) must not ask for thousands of them. A camp is
 *  days, not seasons. */
export var DAY_CAP = 31;

var CSS_ID = 'cc-camp-css';

// ── i18n ────────────────────────────────────────────────────────────────
function _t(key, fallback, vars) {
  var s = (fallback != null) ? fallback : key;
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) s = v;
    }
  } catch (_) { /* dictionary not installed yet — the shipped text stands */ }
  if (vars) {
    for (var k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        s = s.split('{' + k + '}').join(String(vars[k]));
      }
    }
  }
  return s;
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Storage ─────────────────────────────────────────────────────────────
function _store() {
  if (typeof window === 'undefined') return null;
  var api = window.TripDialedStorage;
  return (api && typeof api.get === 'function' && typeof api.set === 'function') ? api : null;
}

/** Read the whole checklist document for a mode. */
export function readState(modeOrOpts) {
  var m = _modeOf(modeOrOpts);
  var doc = null;
  var api = _store();
  try {
    if (api) doc = api.get(m.storageKey, null);
    else if (window.localStorage) doc = JSON.parse(window.localStorage.getItem(m.storageKey) || 'null');
  } catch (_) { doc = null; }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return {};
  var known = {};
  for (var i = 0; i < m.items.length; i++) known[m.items[i].key] = true;
  var out = {};
  for (var d in doc) {
    if (!Object.prototype.hasOwnProperty.call(doc, d)) continue;
    var day = doc[d];
    if (!day || typeof day !== 'object' || Array.isArray(day)) continue;
    var ticks = {};
    var any = false;
    for (var k in day) {
      if (!Object.prototype.hasOwnProperty.call(day, k)) continue;
      if (day[k] === true && known[k]) { ticks[k] = true; any = true; }
    }
    if (any) out[d] = ticks;
  }
  return out;
}

/** Write the checklist document for a mode. */
export function writeState(state, modeOrOpts) {
  var m = _modeOf(modeOrOpts);
  var doc = (state && typeof state === 'object' && !Array.isArray(state)) ? state : {};
  var api = _store();
  try {
    if (api) api.set(m.storageKey, doc, { migrate: true });
    else if (window.localStorage) window.localStorage.setItem(m.storageKey, JSON.stringify(doc));
  } catch (_) { /* private mode / quota — tick still shows for this session */ }
}

/** Tick or untick one step on one day. Pure. */
export function toggleItem(state, dayIndex, itemKey) {
  var doc = (state && typeof state === 'object' && !Array.isArray(state)) ? state : {};
  var day = String(dayIndex == null ? 0 : dayIndex);
  var key = String(itemKey || '');
  var next = {};
  for (var d in doc) {
    if (!Object.prototype.hasOwnProperty.call(doc, d)) continue;
    var ticks = {};
    for (var k in doc[d]) {
      if (Object.prototype.hasOwnProperty.call(doc[d], k)) ticks[k] = true;
    }
    next[d] = ticks;
  }
  if (!key) return next;
  if (!next[day]) next[day] = {};
  if (next[day][key]) {
    delete next[day][key];
    if (!Object.keys(next[day]).length) delete next[day];
  } else {
    next[day][key] = true;
  }
  return next;
}

/** Reset one day. Pure. */
export function resetDay(state, dayIndex) {
  var doc = (state && typeof state === 'object' && !Array.isArray(state)) ? state : {};
  var day = String(dayIndex == null ? 0 : dayIndex);
  var next = {};
  for (var d in doc) {
    if (!Object.prototype.hasOwnProperty.call(doc, d) || d === day) continue;
    next[d] = doc[d];
  }
  return next;
}

function _countDayFor(items, ticks) {
  var n = 0;
  for (var i = 0; i < items.length; i++) if (ticks && ticks[items[i].key]) n++;
  return n;
}

/** Progress for ONE day. `modeOrOpts` defaults to setup. */
export function dayProgress(state, dayIndex, modeOrOpts) {
  var m = _modeOf(modeOrOpts);
  var doc = (state && typeof state === 'object') ? state : {};
  var ticks = doc[String(dayIndex == null ? 0 : dayIndex)] || {};
  var done = _countDayFor(m.items, ticks);
  var total = m.items.length;
  return { done: done, total: total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** Progress for the whole trip. `modeOrOpts` defaults to setup. */
export function progress(state, dayCountValue, modeOrOpts) {
  var m = _modeOf(modeOrOpts);
  var doc = (state && typeof state === 'object') ? state : {};
  var days = Math.max(1, Math.min(DAY_CAP, Math.round(Number(dayCountValue) || 1)));
  var total = m.items.length * days;
  var done = 0;
  for (var d = 0; d < days; d++) done += _countDayFor(m.items, doc[String(d)] || {});
  return { done: done, total: total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** How many nights the dialog offers. Reads the same overnight signals as the
 *  rail and the pack, so a trip cannot be overnight there and a day hike here. */
export function dayCount(draft) {
  var d = (draft && typeof draft === 'object') ? draft : {};
  var days = 1;
  var dur = Number(d.durationDays);
  var nights = Number(d.nights);
  if (isFinite(dur) && dur > 1) days = Math.round(dur);
  else if (isFinite(nights) && nights > 0) days = Math.round(nights);
  else if (d.tripType === 'overnight' || d.duration === 'overnight') days = 2;
  return Math.max(1, Math.min(DAY_CAP, days));
}

function _draft() {
  try {
    if (typeof window !== 'undefined' && typeof window.atReadTripDraft === 'function') {
      return window.atReadTripDraft() || null;
    }
  } catch (_) { /* the draft is a nice-to-have here */ }
  return null;
}

// ── Styles (injected once, into <head>) ─────────────────────────────────
// The dialog's own rules. They live HERE rather than in a widget's slot or a
// panel's stylesheet for one reason: those were the copies that went missing.
// Everything is scoped to `.cc-*`, so nothing global moves.
// The dialog box IS the layer: a fixed, viewport-sized grid that centres the
// card, with the dim coming from `::backdrop` (the native, full-viewport one).
// An explicit 100vw/100dvh is deliberate — a <dialog> in the top layer is
// otherwise sized to its content, which left the box 591px tall in a 720px
// window and made a press on the dim miss the dialog element entirely.
var CSS = ''
  + '.cc-modal{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;display:grid;place-items:center;overscroll-behavior:contain}'
  + '.cc-modal::backdrop{background:rgba(0,0,0,0.62)}'
  + '.cc-modal[open]{display:grid}'
  // A host without showModal gets no ::backdrop, so the dialog carries the dim
  // itself (`.is-fallback` is set in the open path).
  + '.cc-modal.is-fallback{background:rgba(0,0,0,0.62);z-index:var(--z-camp-modal,100039)}'
  + '.cc-card{width:100%;max-width:430px;margin:16px;max-height:min(88dvh,720px);display:flex;flex-direction:column;background:rgba(15,23,42,0.98);border:1px solid rgba(255,255,255,0.1);border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,0.5);overflow:hidden;font-family:Inter,system-ui,sans-serif}'
  + '.cc-head{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.06)}'
  + '.cc-title{margin:0;flex:1 1 auto;min-width:0;display:inline-flex;align-items:center;gap:8px;font-family:Sora,Inter,sans-serif;font-size:13.5px;font-weight:800;color:var(--text-primary,#f8fafc)}'
  + '.cc-title .cc-svg{display:inline-flex;color:var(--accent,#06b6d4);font-size:16px;line-height:1}'
  + '.cc-title .cc-svg svg,.cc-ico .cc-svg svg{width:1em;height:1em;stroke:currentColor;fill:none}'
  + '.cc-head-count{flex:none;font:800 11px/1 Inter,system-ui,sans-serif;color:var(--text-tertiary,#94a3b8);font-variant-numeric:tabular-nums}'
  + '.cc-close{flex:none;font-family:inherit;margin:0;width:44px;height:44px;display:grid;place-items:center;border-radius:10px;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-size:16px;line-height:1;cursor:pointer}'
  + '.cc-close:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.06)}'
  + '.cc-close:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.cc-days{display:flex;gap:4px;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,0.06);background:rgba(255,255,255,0.02);overflow-x:auto}'
  + '.cc-day{flex:1 0 auto;min-width:58px;min-height:44px;margin:0;padding:6px 8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-family:inherit;cursor:pointer}'
  + '.cc-day:hover{background:rgba(255,255,255,0.05)}'
  + '.cc-day[aria-selected="true"]{background:rgba(6,182,212,0.14);border-color:rgba(6,182,212,0.42)}'
  + '.cc-day:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.cc-day-name{font-size:10.5px;font-weight:800}'
  + '.cc-day[aria-selected="true"] .cc-day-name{color:var(--accent,#06b6d4)}'
  + '.cc-day-pct{font:700 9px/1 var(--font-mono,monospace);color:var(--text-tertiary,#94a3b8);font-variant-numeric:tabular-nums}'
  + '.cc-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px}'
  + '.cc-progress{display:flex;align-items:center;gap:10px;margin:0 0 10px}'
  + '.cc-bar{flex:1 1 auto;height:6px;border-radius:999px;background:rgba(255,255,255,0.09);overflow:hidden}'
  + '.cc-fill{display:block;height:100%;border-radius:inherit;background:var(--accent,#06b6d4);transition:width 0.18s ease}'
  + '.cc-card.is-complete .cc-fill{background:var(--success,#10b981)}'
  + '.cc-progress-txt{flex:none;font:800 11px/1.2 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);font-variant-numeric:tabular-nums}'
  + '.cc-trip-line{margin:0 0 8px;font:600 10.5px/1.3 Inter,system-ui,sans-serif;color:var(--text-tertiary,#94a3b8)}'
  + '.cc-list{display:flex;flex-direction:column;gap:4px}'
  + '.cc-row{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;margin:0;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.07);background:rgba(255,255,255,0.02);color:var(--text-primary,#f8fafc);font:600 12.5px/1.3 Inter,system-ui,sans-serif;text-align:left;cursor:pointer}'
  + '.cc-row:hover{background:rgba(255,255,255,0.06)}'
  + '.cc-row:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.cc-row[aria-pressed="true"]{opacity:0.72}'
  + '.cc-row[aria-pressed="true"] .cc-lbl{text-decoration:line-through}'
  + '.cc-ico{flex:none;display:inline-flex;align-items:center;justify-content:center;font-size:15px;line-height:1;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);width:26px;height:26px;border-radius:7px}'
  + '.cc-day.is-lift .cc-day-name{color:var(--warning,#f59e0b)}'
  + '.cc-lbl{flex:1 1 auto;min-width:0}'
  + '.cc-check{flex:none;width:18px;height:18px;border-radius:5px;border:1.5px solid rgba(148,163,184,0.55);display:grid;place-items:center;font-size:11px;font-weight:900;color:transparent;transition:background 0.15s ease,border-color 0.15s ease}'
  + '.cc-row[aria-pressed="true"] .cc-check{background:var(--success,#10b981);border-color:var(--success,#10b981);color:#04150d}'
  + '.cc-tips{margin-top:10px;border:1px solid rgba(255,255,255,0.08);border-radius:10px;background:rgba(255,255,255,0.02);overflow:hidden}'
  + '.cc-tips-toggle{width:100%;margin:0;border:0;background:transparent;cursor:pointer;display:flex;align-items:center;gap:8px;padding:10px 12px;min-height:44px;font:700 11.5px/1.3 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);text-align:left}'
  + '.cc-tips-toggle:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.04)}'
  + '.cc-tips-toggle:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px}'
  + '.cc-tips-ico{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:999px;border:1px solid rgba(52,211,153,0.45);color:var(--success,#10b981);font-size:11px;font-weight:800;flex:none}'
  + '.cc-tips-chev{margin-left:auto;color:var(--text-tertiary,#94a3b8);transition:transform 0.15s ease}'
  + '.cc-tips.is-open .cc-tips-chev{transform:rotate(180deg)}'
  + '.cc-tips-body{padding:0 12px 10px 12px;border-top:1px solid rgba(255,255,255,0.06)}'
  + '.cc-tips-body[hidden]{display:none}'
  + '.cc-tip{margin:8px 0 0;font:500 11px/1.45 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8)}'
  + '.cc-tip strong{color:var(--text-primary,#f8fafc);font-weight:700}'
  + '.cc-foot{display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,0.06)}'
  + '.cc-all-done{flex:1 1 auto;min-width:0;font:800 11px/1.3 Inter,system-ui,sans-serif;color:var(--success,#10b981)}'
  + '.cc-all-done[hidden]{display:none}'
  + '.cc-reset{margin:0;min-height:44px;padding:8px 12px;border-radius:9px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
  + '.cc-reset:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.09)}'
  + '.cc-reset:disabled{opacity:0.45;cursor:default}'
  + '.cc-reset:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.cc-done{margin:0 0 0 auto;min-height:44px;padding:8px 16px;border-radius:9px;border:1px solid rgba(52,211,153,0.45);background:rgba(52,211,153,0.16);color:#d1fae5;font:800 11.5px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
  + '.cc-done:hover{filter:brightness(1.12)}'
  + '.cc-done:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '@media (max-width:400px){.cc-modal{padding:8px}.cc-card{max-height:92vh}}'
  + '@media (prefers-reduced-motion:reduce){.cc-row,.cc-check,.cc-fill,.cc-day{transition:none}}';

function _injectCss() {
  if (typeof document === 'undefined') return;
  try {
    if (document.getElementById(CSS_ID)) return;
    var head = document.head || document.documentElement;
    if (!head || typeof head.appendChild !== 'function') return;
    var style = document.createElement('style');
    style.id = CSS_ID;
    style.textContent = CSS;
    head.appendChild(style);
  } catch (_) { /* the dialog still opens; only its paint is at risk */ }
}

// ── The dialog ──────────────────────────────────────────────────────────
var _dlg = null;        // the open <dialog>, or null
var _returnFocus = null;
var _activeDay = 0;
var _days = 1;
var _state = {};        // active-day ticks cache
var _refs = null;
var _ctx = MODES.setup; // active-day mode context
var _draftRef = null;
var _campSet = null;    // { [dayIndex]: true } for camp nights, or null if unknown
var _forceMode = null;  // explicit mode override (or null for per-day)

function _itemLabel(item) {
  return _t(item.labelKey, item.label);
}

function _dayLabel(index, mode) {
  var m = mode || MODES.setup;
  if (m.mode === 'lift') return _t('widget.pitch.liftDay', 'Day {n} (break camp)', { n: index + 1 });
  return _t('widget.pitch.day', 'Day {n}', { n: index + 1 });
}

function _readDayState(dayIndex, mode) {
  var m = mode || _dayMode(dayIndex);
  var doc = readState(m);
  return doc[String(dayIndex == null ? 0 : dayIndex)] || {};
}

function _writeDayState(dayIndex, mode, dayTicks) {
  var m = mode || _dayMode(dayIndex);
  var doc = readState(m);
  var dayKey = String(dayIndex == null ? 0 : dayIndex);
  var next = {};
  for (var d in doc) { if (Object.prototype.hasOwnProperty.call(doc, d) && d !== dayKey) next[d] = doc[d]; }
  if (dayTicks && Object.keys(dayTicks).length) next[dayKey] = dayTicks;
  writeState(next, m);
  return next;
}

function _syncActiveState() {
  _ctx = _dayMode(_activeDay);
  _state = readState(_ctx);
}

function _tipsHtml() {
  var tips = (_ctx.mode === 'lift')
    ? [
        { k: 'campChecklist.tip.lnt.trash', f: 'Leave No Trace: pack out all trash, food scraps, and micro-trash. Do a final sweep of the campsite before you go.' },
        { k: 'campChecklist.tip.lift.sleepDry', f: 'Before packing your sleeping bag or quilt, air it out and let condensation dry so it doesn’t get stored wet. Keep it in a dry liner or bag.' },
        { k: 'campChecklist.tip.lift.shelterDry', f: 'Shake out and dry the shelter when possible; pack wet fabric separately from your sleep system and dry clothing.' },
        { k: 'campChecklist.tip.lift.water', f: 'Refill and treat water for the next stretch, away from camp and water sources when possible.' }
      ]
    : [
        { k: 'campChecklist.tip.lnt.general', f: 'Leave No Trace: camp on durable surfaces, minimize impact, and pack out everything you bring in.' },
        { k: 'campChecklist.tip.sleepDry', f: 'Keep your sleeping bag or quilt dry: vent the shelter to reduce condensation, avoid cooking inside, and change out of damp layers before getting in.' },
        { k: 'campChecklist.tip.waterDistance', f: 'Collect, filter, and wash at least 60 m / 200 ft (about 70 steps) from water sources and camp when possible.' },
        { k: 'campChecklist.tip.foodStore', f: 'Store food and scented items securely and away from your sleeping area; follow local wildlife and bear guidance.' }
      ];
  var html = '';
  for (var i = 0; i < tips.length; i++) {
    html += '<p class="cc-tip">• ' + _esc(_t(tips[i].k, tips[i].f)) + '</p>';
  }
  return html;
}

function _listHtml() {
  var ticks = _state[String(_activeDay)] || {};
  var html = '';
  for (var i = 0; i < _ctx.items.length; i++) {
    var it = _ctx.items[i];
    var on = !!ticks[it.key];
    var tint = _ccTint(it.key, _ctx.mode);
    html += '<button type="button" class="cc-row" data-cc-key="' + _esc(it.key) + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<span class="cc-ico" aria-hidden="true" style="color:' + tint.fg + ';background:' + tint.bg + ';width:26px;height:26px;border-radius:7px;">' + _iconHtml(it.icon, '') + '</span>' +
      '<span class="cc-lbl">' + _esc(_itemLabel(it)) + '</span>' +
      '<span class="cc-check" aria-hidden="true">' + (on ? '\u2713' : '') + '</span>' +
    '</button>';
  }
  return html;
}

function _daysHtml() {
  var html = '';
  for (var d = 0; d < _days; d++) {
    var m = _dayMode(d);
    var doc = readState(m);
    var p = dayProgress(doc, d, m);
    html += '<button type="button" class="cc-day' + (m.mode === 'lift' ? ' is-lift' : '') + '" role="tab" data-cc-day="' + d + '"' +
      ' aria-selected="' + (d === _activeDay ? 'true' : 'false') + '"' +
      ' tabindex="' + (d === _activeDay ? '0' : '-1') + '">' +
      '<span class="cc-day-name">' + _esc(_dayLabel(d, m)) + '</span>' +
      '<span class="cc-day-pct">' + p.pct + '%</span>' +
    '</button>';
  }
  return html;
}

function _tripProgressSummary() {
  var done = 0, total = 0;
  for (var d = 0; d < _days; d++) {
    var m = _dayMode(d);
    var p = dayProgress(readState(m), d, m);
    done += p.done; total += p.total;
  }
  return { done: done, total: total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** Repaint the parts that change. Dialog nodes keep identity/focus. */
function _paint(focusKey) {
  if (!_refs) return;
  _syncActiveState();
  var day = dayProgress(_state, _activeDay, _ctx);
  var trip = _tripProgressSummary();
  if (_refs.title) {
    var titleTint = _ctx.mode === 'lift' ? '#f59e0b' : '#06b6d4';
    _refs.title.innerHTML = '<span style="color:' + titleTint + ';display:inline-flex;">' + _iconHtml(_ctx.titleIcon, '') + '</span> ' + _esc(_t(_ctx.titleKey, _ctx.title));
  }
  if (_refs.barWrap) _refs.barWrap.setAttribute('aria-label', _esc(_t(_ctx.progressAriaKey, _ctx.progressAria)));
  if (_refs.list) {
    _refs.list.innerHTML = _listHtml();
    _refs.list.setAttribute('aria-label', _esc(_t(_ctx.itemsAriaKey, _ctx.itemsAria)));
  }
  if (_refs.days) {
    _refs.days.innerHTML = _daysHtml();
    _refs.days.hidden = _days <= 1;
  }
  if (_refs.bar) {
    _refs.bar.setAttribute('aria-valuenow', String(day.pct));
    _refs.filly.style.width = day.pct + '%';
  }
  if (_refs.count) {
    _refs.count.textContent = _t('campChecklist.progress', '{done} of {total} done',
      { done: day.done, total: day.total });
  }
  if (_refs.headCount) _refs.headCount.textContent = day.done + ' / ' + day.total;
  if (_refs.tripLine) {
    if (_days > 1) {
      _refs.tripLine.hidden = false;
      _refs.tripLine.textContent = _t('campChecklist.tripProgress', 'Whole trip: {done} of {total} steps',
        { done: trip.done, total: trip.total });
    } else {
      _refs.tripLine.hidden = true;
      _refs.tripLine.textContent = '';
    }
  }
  if (_refs.card) _refs.card.classList.toggle('is-complete', day.pct === 100);
  if (_refs.allDone) {
    var all = day.pct === 100;
    _refs.allDone.hidden = !all;
    if (all) _refs.allDone.textContent = _t(_ctx.allDoneKey, _ctx.allDone);
  }
  if (_refs.tipsTitle) _refs.tipsTitle.textContent = _t('campChecklist.tips.title', 'Leave No Trace & camp tips');
  if (_refs.tipsBody) _refs.tipsBody.innerHTML = _tipsHtml();
  if (_refs.reset) _refs.reset.disabled = day.done === 0;
  if (focusKey && _refs.list) {
    try {
      var next = _refs.list.querySelector('[data-cc-key="' + String(focusKey).replace(/"/g, '') + '"]');
      if (next && typeof next.focus === 'function') next.focus();
    } catch (_) { /* focus is a courtesy */ }
  }
}

function _cleanup() {
  var dlg = _dlg;
  _dlg = null;
  _refs = null;
  _ctx = MODES.setup;
  _draftRef = null;
  _campSet = null;
  _forceMode = null;
  _state = {};
  if (!dlg) return;
  try { if (typeof dlg.close === 'function' && dlg.open) dlg.close(); } catch (_) {}
  try { if (dlg.parentNode) dlg.parentNode.removeChild(dlg); } catch (_) {}
  try {
    if (_returnFocus && typeof _returnFocus.focus === 'function') _returnFocus.focus();
  } catch (_) { /* the trigger may be gone */ }
  _returnFocus = null;
}

/** Close the checklist, if one is open. */
export function close() {
  _cleanup();
}

/** Is a checklist on screen? */
export function isOpen() {
  return !!_dlg;
}

/**
 * Open the camp checklist for this trip.
 *
 * @param {{draft?:object, day?:number, trigger?:Element, mode?:'setup'|'lift'}} [opts]
 * @returns {boolean} whether a dialog is now on screen.
 */
export function open(opts) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  var o = opts || {};
  // ONE dialog at a time. `_dlg` is only trusted when still in the document/open.
  if (_dlg) {
    var alive = false;
    try { alive = _dlg.isConnected !== false && (_dlg.open || _dlg.classList.contains('is-fallback')); } catch (_) { alive = false; }
    if (alive) {
      try { if (o.trigger) _refs && _refs.close && _refs.close.focus(); } catch (_) {}
      return true;
    }
    _dlg = null;
    _refs = null;
    _ctx = MODES.setup;
  }
  _injectCss();

  var draft = (o.draft && typeof o.draft === 'object') ? o.draft : _draft();
  _draftRef = draft;
  _campSet = _campDaySet(draft);
  // Per-day mode from schedule when known; else honor explicit mode (or setup).
  _forceMode = _campSet ? null : _modeOf(o.mode);
  _days = dayCount(draft);
  _activeDay = Math.max(0, Math.min(_days - 1, Math.round(Number(o.day) || 0)));
  _returnFocus = o.trigger || null;
  _syncActiveState();

  var dlg = document.createElement('dialog');
  dlg.className = 'cc-modal';
  dlg.setAttribute('aria-labelledby', 'cc-title');
  dlg.innerHTML =
    '<div class="cc-card">' +
      '<header class="cc-head">' +
        '<h2 class="cc-title" id="cc-title"></h2>' +
        '<span class="cc-head-count" id="cc-head-count" aria-hidden="true"></span>' +
        '<button type="button" class="cc-close" data-cc-close aria-label="' + _esc(_t('common.close', 'Close')) + '">\u2715</button>' +
      '</header>' +
      '<div class="cc-days" role="tablist" aria-label="' + _esc(_t('campChecklist.daysLabel', 'Days')) + '"' + (_days > 1 ? '' : ' hidden') + '></div>' +
      '<div class="cc-body">' +
        '<div class="cc-progress">' +
          '<div class="cc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"' +
            ' aria-label="' + _esc(_t(_ctx.progressAriaKey, _ctx.progressAria)) + '"><span class="cc-fill" style="width:0%"></span></div>' +
          '<span class="cc-progress-txt" id="cc-progress-txt" aria-live="polite"></span>' +
        '</div>' +
        '<p class="cc-trip-line" id="cc-trip-line" hidden></p>' +
        '<div class="cc-list" role="group" aria-label="' + _esc(_t(_ctx.itemsAriaKey, _ctx.itemsAria)) + '"></div>' +
        '<div class="cc-tips" data-cc-tips>' +
          '<button type="button" class="cc-tips-toggle" data-cc-tips-toggle aria-expanded="false" aria-controls="cc-tips-body">' +
            '<span class="cc-tips-ico" aria-hidden="true">?</span>' +
            '<span class="cc-tips-title"></span>' +
            '<span class="cc-tips-chev" aria-hidden="true">▾</span>' +
          '</button>' +
          '<div class="cc-tips-body" id="cc-tips-body" hidden></div>' +
        '</div>' +
      '</div>' +
      '<footer class="cc-foot">' +
        '<button type="button" class="cc-reset" data-cc-reset>\u21BA ' + _esc(_t('widget.pitch.resetDay', 'Reset day')) + '</button>' +
        '<span class="cc-all-done" data-cc-alldone hidden></span>' +
        '<button type="button" class="cc-done" data-cc-done>' + _esc(_t('campChecklist.done', 'Done')) + '</button>' +
      '</footer>' +
    '</div>';

  _refs = {
    card: dlg.querySelector('.cc-card'),
    title: dlg.querySelector('#cc-title'),
    close: dlg.querySelector('[data-cc-close]'),
    list: dlg.querySelector('.cc-list'),
    days: dlg.querySelector('.cc-days'),
    barWrap: dlg.querySelector('.cc-bar'),
    bar: dlg.querySelector('.cc-bar'),
    filly: dlg.querySelector('.cc-fill'),
    count: dlg.querySelector('#cc-progress-txt'),
    headCount: dlg.querySelector('#cc-head-count'),
    tripLine: dlg.querySelector('#cc-trip-line'),
    allDone: dlg.querySelector('[data-cc-alldone]'),
    reset: dlg.querySelector('[data-cc-reset]'),
    tips: dlg.querySelector('[data-cc-tips]'),
    tipsToggle: dlg.querySelector('[data-cc-tips-toggle]'),
    tipsTitle: dlg.querySelector('.cc-tips-title'),
    tipsBody: dlg.querySelector('.cc-tips-body')
  };

  // ONE delegated click owner on the dialog: every control is inside it, and the
  // list/tabs are repainted on every tick — a listener per row would be a
  // listener more per tick.
  dlg.addEventListener('click', function (ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('[data-cc-tips-toggle]')) {
      if (_refs && _refs.tips && _refs.tipsToggle && _refs.tipsBody) {
        var open = !_refs.tips.classList.contains('is-open');
        _refs.tips.classList.toggle('is-open', open);
        _refs.tipsToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        _refs.tipsBody.hidden = !open;
      }
      return;
    }
    if (t.closest('[data-cc-close]') || t.closest('[data-cc-done]')) { _cleanup(); return; }
    var reset = t.closest('[data-cc-reset]');
    if (reset) {
      _syncActiveState();
      _state = resetDay(_state, _activeDay);
      writeState(_state, _ctx);
      _paint();
      return;
    }
    var dayBtn = t.closest('[data-cc-day]');
    if (dayBtn) {
      _activeDay = Math.max(0, Math.min(_days - 1, parseInt(dayBtn.getAttribute('data-cc-day'), 10) || 0));
      _paint();
      try { var active = _refs.days.querySelector('[aria-selected="true"]'); if (active) active.focus(); } catch (_) {}
      return;
    }
    var row = t.closest('[data-cc-key]');
    if (row) {
      _syncActiveState();
      var key = row.getAttribute('data-cc-key') || '';
      _state = toggleItem(_state, _activeDay, key);
      writeState(_state, _ctx);
      _paint(key);
      return;
    }
    // The dialog box fills the viewport, so a press on the dim IS a press on the
    // dialog element itself — the backdrop behaviour, without a second node.
    if (ev.target === dlg) _cleanup();
  });

  // Escape, two ways round. `cancel` is the native signal and is the one that
  // survives a browser that swallows the keydown; the explicit keydown is what
  // closes on a host where the dialog is NOT the modal (the no-showModal
  // fallback has no cancel at all). Both call the same cleanup, which is
  // idempotent (`_dlg` is dropped first).
  dlg.addEventListener('cancel', function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    _cleanup();
  });
  dlg.addEventListener('keydown', function (ev) {
    if (!ev || ev.key !== 'Escape') return;
    if (ev.preventDefault) ev.preventDefault();
    _cleanup();
  });
  dlg.addEventListener('close', function () { _cleanup(); });

  dlg.addEventListener('keydown', function (ev) {
    // Arrow keys move between the night tabs, as in any tablist.
    if (!ev || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
    var t = ev.target;
    if (!t || typeof t.closest !== 'function' || !t.closest('[data-cc-day]')) return;
    if (ev.preventDefault) ev.preventDefault();
    var step = ev.key === 'ArrowRight' ? 1 : -1;
    _activeDay = (_activeDay + step + _days) % _days;
    _paint();
    try { var active = _refs.days.querySelector('[aria-selected="true"]'); if (active) active.focus(); } catch (_) {}
  });

  _dlg = dlg;
  // In the document FIRST: `showModal()` throws InvalidStateError on a
  // detached element ("the element is not connected"), so appending only in
  // the fallback branch made every open silently take the fallback path — an
  // `open`-attributed div-ish layer instead of the real modal the CSS assumes
  // (top layer, native focus trap, native `cancel`).
  try { document.body.appendChild(dlg); } catch (_) { _dlg = null; return false; }
  var shown = false;
  if (typeof dlg.showModal === 'function') {
    try { dlg.showModal(); shown = true; } catch (_) { shown = false; }
  }
  if (!shown) {
    // A host without showModal still gets a real, reachable layer: the rules are
    // ours and already injected, and the z-band is stated by the stylesheet.
    try { dlg.classList.add('is-fallback'); } catch (_) {}
    try { dlg.setAttribute('open', ''); } catch (_) {}
  }

  _paint();
  // Focus the first step, not the close button: the dialog's purpose is the
  // list, and Tab from there reaches ✕/Reset/Done in one press.
  try {
    var first = _refs.list.querySelector('.cc-row') || _refs.close;
    if (first && typeof first.focus === 'function') first.focus();
  } catch (_) { /* a host without focus support still shows the dialog */ }
  return true;
}

/* The bridge the classic includes use (the two pitch widgets and the guide).
 * A module script cannot be imported by a GAS-style include, so the one
 * implementation is published here — recorded in the window-namespace repo
 * baseline like every other deliberate global. */
if (typeof window !== 'undefined') {
  window.CampChecklist = {
    ITEMS: ITEMS,
    LIFT_ITEMS: LIFT_ITEMS,
    STORAGE_KEY: STORAGE_KEY,
    LIFT_STORAGE_KEY: LIFT_STORAGE_KEY,
    DAY_CAP: DAY_CAP,
    open: open,
    close: close,
    isOpen: isOpen,
    dayCount: dayCount,
    readState: readState,
    writeState: writeState,
    toggleItem: toggleItem,
    resetDay: resetDay,
    dayProgress: dayProgress,
    progress: progress
  };
}

export default {
  ITEMS: ITEMS,
  LIFT_ITEMS: LIFT_ITEMS,
  open: open,
  close: close,
  isOpen: isOpen,
  dayCount: dayCount,
  readState: readState,
  writeState: writeState,
  toggleItem: toggleItem,
  resetDay: resetDay,
  dayProgress: dayProgress,
  progress: progress
};

/**
 * js/camp-checklist.mjs — ONE Camp Setup Checklist, for every surface that
 * offers one.
 * =========================================================================
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * Three surfaces offer a camp checklist — the compact Pitch widget, the pitch
 * drawer, and the Pitch Guide — and each one used to carry its own copy: its
 * own items, its own storage reader, its own dialog, its own day tabs, its own
 * Escape handler, its own z-index. Three copies of a checklist is three
 * checklists: a tick made in one could not be seen in another, and a fix to the
 * dialog had to be made three times (it was reported dead three times, and the
 * third report was against the copy that had been missed). The copies are gone.
 *
 * The bridge is `window.CampChecklist`. The pitch widgets and the guide are
 * classic includes and cannot import an ES module, so — exactly like
 * `js/gear-care.mjs` and its `window.GearCare` — this module publishes one
 * object for them. Nothing else may open a camp dialog.
 *
 * DESIGN
 * ------
 *  - `<dialog>` + `showModal()`: the TOP LAYER. That is what makes the dialog
 *    reachable no matter what the shell is doing — no z-index to lose, no
 *    stacking context to be trapped in, no fixed-position overlay to be painted
 *    over. The old fixed-div copy depended on a `--z-camp-modal` band and on its
 *    stylesheet surviving a slot repaint; this one depends on neither. The
 *    full-viewport dialog box carries the dim itself, so the appearance is the
 *    same whether or not `::backdrop` is styled.
 *  - Its styles are injected ONCE into `<head>` (`#cc-camp-css`) and never ride
 *    a widget slot, so a re-render cannot strip them.
 *  - One step = one real `<button aria-pressed>` in a list, 44px tall, so the
 *    tick is keyboard-native (Enter/Space, a focus ring that moves with the
 *    keyboard) rather than a div with a click handler.
 *  - Progress is stated, not implied: the active day's bar and count, plus the
 *    whole trip's count when the trip has more than one night.
 *  - A tick repaints the LIST, not the dialog: the close button, the tabs and
 *    the footer keep their nodes and their focus, and the row you just pressed
 *    takes focus back.
 *  - Storage is `td_pitch_camp_checklist`, read through TripDialedStorage so the
 *    key is namespaced from now on; the legacy flat document is still READ (so
 *    existing ticks survive) and is retired on the first write (`migrate: true`).
 *    The document shape is unchanged: `{ "<dayIndex>": { "<itemKey>": true } }`.
 *  - Advice only in the sense that matters: this list tracks the user's own
 *    evening routine. It writes nothing but that document — no trip, no pack,
 *    no score.
 */

/** The eight steps of making camp, in the order they are actually done. */
export var ITEMS = [
  { key: 'pitch', ico: '\u26FA', labelKey: 'campChecklist.item.pitch', label: 'Pitch the tent' },
  { key: 'sleep', ico: '\uD83D\uDECC', labelKey: 'campChecklist.item.sleep', label: 'Set up the sleeping system' },
  { key: 'water', ico: '\uD83D\uDCA7', labelKey: 'campChecklist.item.water', label: 'Filter & store water' },
  { key: 'cook', ico: '\uD83C\uDF73', labelKey: 'campChecklist.item.cook', label: 'Cook dinner' },
  { key: 'food', ico: '\uD83D\uDC3B', labelKey: 'campChecklist.item.food', label: 'Hang / store food' },
  { key: 'wash', ico: '\uD83E\uDDFC', labelKey: 'campChecklist.item.wash', label: 'Wash up away from water' },
  { key: 'gear', ico: '\uD83C\uDF92', labelKey: 'campChecklist.item.gear', label: 'Stage gear for the morning' },
  { key: 'layers', ico: '\uD83E\uDDE5', labelKey: 'campChecklist.item.layers', label: 'Lay out warm layers' }
];

/** The document this module owns. Shapes are documented at the top. */
export var STORAGE_KEY = 'td_pitch_camp_checklist';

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
      if (v) s = v;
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

/** The whole document, with anything that is not `{ day: { item: true } }`
 *  dropped. A malformed or array-shaped document reads as empty rather than as
 *  a crash on the first tick. */
export function readState() {
  var doc = null;
  var api = _store();
  try {
    if (api) doc = api.get(STORAGE_KEY, null);
    else if (window.localStorage) doc = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
  } catch (_) { doc = null; }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return {};
  var known = {};
  for (var i = 0; i < ITEMS.length; i++) known[ITEMS[i].key] = true;
  var out = {};
  for (var d in doc) {
    if (!Object.prototype.hasOwnProperty.call(doc, d)) continue;
    var day = doc[d];
    if (!day || typeof day !== 'object' || Array.isArray(day)) continue;
    var ticks = {};
    var any = false;
    for (var k in day) {
      if (!Object.prototype.hasOwnProperty.call(day, k)) continue;
      // Only the eight steps exist. A key from an older list (or a hand-edited
      // document) is NOT progress: counting it would report a night as further
      // along than the list can show.
      if (day[k] === true && known[k]) { ticks[k] = true; any = true; }
    }
    if (any) out[d] = ticks;
  }
  return out;
}

/** Write the document. Through TripDialedStorage when it is on the page, so the
 *  key is namespaced and the legacy flat copy is retired on this first write. */
export function writeState(state) {
  var doc = (state && typeof state === 'object' && !Array.isArray(state)) ? state : {};
  var api = _store();
  try {
    if (api) api.set(STORAGE_KEY, doc, { migrate: true });
    else if (window.localStorage) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
  } catch (_) { /* private mode / quota — the tick still shows for this session */ }
}

/** Tick or untick one step on one day. Pure: returns the NEW document. */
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
    // An emptied night leaves the document: the stored shape is "nights that
    // have a tick", so unticking the last one is the same document as never
    // having ticked it (and the reader's Reset does not leave husks behind).
    if (!Object.keys(next[day]).length) delete next[day];
  } else {
    next[day][key] = true;
  }
  return next;
}

/** Reset one day. Pure: returns the NEW document. */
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

function _countDay(day, ticks) {
  var n = 0;
  for (var i = 0; i < ITEMS.length; i++) if (ticks[ITEMS[i].key]) n++;
  return n;
}

/** How far through ONE day the reader is. */
export function dayProgress(state, dayIndex) {
  var doc = (state && typeof state === 'object') ? state : {};
  var ticks = doc[String(dayIndex == null ? 0 : dayIndex)] || {};
  var done = _countDay(dayIndex, ticks);
  var total = ITEMS.length;
  return { done: done, total: total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** How far through the TRIP the reader is (every night counts). */
export function progress(state, dayCountValue) {
  var doc = (state && typeof state === 'object') ? state : {};
  var days = Math.max(1, Math.min(DAY_CAP, Math.round(Number(dayCountValue) || 1)));
  var total = ITEMS.length * days;
  var done = 0;
  for (var d = 0; d < days; d++) done += _countDay(d, doc[String(d)] || {});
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
  + '.cc-title{margin:0;flex:1 1 auto;min-width:0;font-family:Sora,Inter,sans-serif;font-size:13.5px;font-weight:800;color:var(--text-primary,#f8fafc)}'
  + '.cc-head-count{flex:none;font:800 11px/1 Inter,system-ui,sans-serif;color:var(--text-tertiary,#94a3b8);font-variant-numeric:tabular-nums}'  + '.cc-close{flex:none;font-family:inherit;margin:0;width:44px;height:44px;display:grid;place-items:center;border-radius:10px;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-size:16px;line-height:1;cursor:pointer}'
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
  + '.cc-ico{flex:none;font-size:15px;line-height:1}'
  + '.cc-lbl{flex:1 1 auto;min-width:0}'
  + '.cc-check{flex:none;width:18px;height:18px;border-radius:5px;border:1.5px solid rgba(148,163,184,0.55);display:grid;place-items:center;font-size:11px;font-weight:900;color:transparent;transition:background 0.15s ease,border-color 0.15s ease}'
  + '.cc-row[aria-pressed="true"] .cc-check{background:var(--success,#10b981);border-color:var(--success,#10b981);color:#04150d}'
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
var _state = {};
var _refs = null;

function _itemLabel(item) {
  return _t(item.labelKey, item.label);
}

function _dayLabel(index) {
  return _t('widget.pitch.day', 'Day {n}', { n: index + 1 });
}

function _listHtml() {
  var ticks = _state[String(_activeDay)] || {};
  var html = '';
  for (var i = 0; i < ITEMS.length; i++) {
    var it = ITEMS[i];
    var on = !!ticks[it.key];
    html += '<button type="button" class="cc-row" data-cc-key="' + _esc(it.key) + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<span class="cc-ico" aria-hidden="true">' + it.ico + '</span>' +
      '<span class="cc-lbl">' + _esc(_itemLabel(it)) + '</span>' +
      '<span class="cc-check" aria-hidden="true">' + (on ? '\u2713' : '') + '</span>' +
    '</button>';
  }
  return html;
}

function _daysHtml() {
  var html = '';
  for (var d = 0; d < _days; d++) {
    var p = dayProgress(_state, d);
    html += '<button type="button" class="cc-day" role="tab" data-cc-day="' + d + '"' +
      ' aria-selected="' + (d === _activeDay ? 'true' : 'false') + '"' +
      ' tabindex="' + (d === _activeDay ? '0' : '-1') + '">' +
      '<span class="cc-day-name">' + _esc(_dayLabel(d)) + '</span>' +
      '<span class="cc-day-pct">' + p.pct + '%</span>' +
    '</button>';
  }
  return html;
}

/** Repaint the parts that change. The dialog's nodes are NOT rebuilt: the close
 *  button, the tabs and the footer keep their identity, and the row just pressed
 *  takes focus back by its key (focus is the keyboard user's position in the
 *  list — losing it on every tick made the checklist unusable without a mouse). */
function _paint(focusKey) {
  if (!_refs) return;
  var day = dayProgress(_state, _activeDay);
  var trip = progress(_state, _days);
  if (_refs.list) _refs.list.innerHTML = _listHtml();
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
    if (all) _refs.allDone.textContent = _t('campChecklist.allDone', 'All set for tonight \u2713');
  }
  if (_refs.reset) _refs.reset.disabled = day.done === 0;
  if (focusKey && _refs.list) {
    try {
      var next = _refs.list.querySelector('[data-cc-key="' + String(focusKey).replace(/"/g, '') + '"]');
      if (next && typeof next.focus === 'function') next.focus();
    } catch (_) { /* focus is a courtesy, not a correctness gate */ }
  }
}

function _cleanup() {
  var dlg = _dlg;
  _dlg = null;
  _refs = null;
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
 * @param {{draft?:object, day?:number, trigger?:Element}} [opts]
 *   `trigger` is the control that was pressed: focus returns to it on close.
 * @returns {boolean} whether a dialog is now on screen.
 */
export function open(opts) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  var o = opts || {};
  // ONE dialog at a time, whichever surface asked: a second open from the other
  // button would otherwise stack a duplicate the user has to dismiss twice.
  //
  // `_dlg` is only trusted when the node is still IN THE DOCUMENT and open. A
  // host that tears the layer down on Escape (the inspector's own dialogs, a
  // panel unmount, a global Escape handler) removes the node without going
  // through `_cleanup`, leaving this module holding a dead reference — and an
  // early return on that reference wedged the dialog for the rest of the
  // session: Escape closed it, and the button then did nothing ("Escape closes
  // it and leaves nothing behind" passed while "open it again" hung).
  if (_dlg) {
    var alive = false;
    try { alive = _dlg.isConnected !== false && (_dlg.open || _dlg.classList.contains('is-fallback')); } catch (_) { alive = false; }
    if (alive) {
      try { if (o.trigger) _refs && _refs.close && _refs.close.focus(); } catch (_) {}
      return true;
    }
    _dlg = null;
    _refs = null;
  }
  _injectCss();

  var draft = (o.draft && typeof o.draft === 'object') ? o.draft : _draft();
  _days = dayCount(draft);
  _state = readState();
  _activeDay = Math.max(0, Math.min(_days - 1, Math.round(Number(o.day) || 0)));
  _returnFocus = o.trigger || null;

  var dlg = document.createElement('dialog');
  dlg.className = 'cc-modal';
  dlg.setAttribute('aria-labelledby', 'cc-title');
  dlg.innerHTML =
    '<div class="cc-card">' +
      '<header class="cc-head">' +
        // Its OWN key: `widget.pitch.campChecklist` is the BUTTON label ("Camp
        // Checklist"), and a dialog titled with the button's words read as the
        // same thing twice. This one names the thing itself.
        '<h2 class="cc-title" id="cc-title">\u26FA ' + _esc(_t('campChecklist.title', 'Camp Setup Checklist')) + '</h2>' +
        '<span class="cc-head-count" id="cc-head-count" aria-hidden="true"></span>' +
        '<button type="button" class="cc-close" data-cc-close aria-label="' + _esc(_t('common.close', 'Close')) + '">\u2715</button>' +
      '</header>' +
      '<div class="cc-days" role="tablist" aria-label="' + _esc(_t('campChecklist.daysLabel', 'Nights')) + '"' + (_days > 1 ? '' : ' hidden') + '></div>' +
      '<div class="cc-body">' +
        '<div class="cc-progress">' +
          '<div class="cc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"' +
            ' aria-label="' + _esc(_t('campChecklist.progressAria', 'Camp setup progress')) + '"><span class="cc-fill" style="width:0%"></span></div>' +
          '<span class="cc-progress-txt" id="cc-progress-txt" aria-live="polite"></span>' +
        '</div>' +
        '<p class="cc-trip-line" id="cc-trip-line" hidden></p>' +
        '<div class="cc-list" role="group" aria-label="' + _esc(_t('campChecklist.itemsLabel', 'Camp setup steps')) + '"></div>' +
      '</div>' +
      '<footer class="cc-foot">' +
        '<button type="button" class="cc-reset" data-cc-reset>\u21BA ' + _esc(_t('widget.pitch.resetDay', 'Reset day')) + '</button>' +
        '<span class="cc-all-done" data-cc-alldone hidden></span>' +
        '<button type="button" class="cc-done" data-cc-done>' + _esc(_t('campChecklist.done', 'Done')) + '</button>' +
      '</footer>' +
    '</div>';

  _refs = {
    card: dlg.querySelector('.cc-card'),
    close: dlg.querySelector('[data-cc-close]'),
    list: dlg.querySelector('.cc-list'),
    days: dlg.querySelector('.cc-days'),
    bar: dlg.querySelector('.cc-bar'),
    filly: dlg.querySelector('.cc-fill'),
    count: dlg.querySelector('#cc-progress-txt'),
    headCount: dlg.querySelector('#cc-head-count'),
    tripLine: dlg.querySelector('#cc-trip-line'),
    allDone: dlg.querySelector('[data-cc-alldone]'),
    reset: dlg.querySelector('[data-cc-reset]')
  };

  // ONE delegated click owner on the dialog: every control is inside it, and the
  // list/tabs are repainted on every tick — a listener per row would be a
  // listener more per tick.
  dlg.addEventListener('click', function (ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('[data-cc-close]') || t.closest('[data-cc-done]')) { _cleanup(); return; }
    var reset = t.closest('[data-cc-reset]');
    if (reset) {
      _state = resetDay(_state, _activeDay);
      writeState(_state);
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
      var key = row.getAttribute('data-cc-key') || '';
      _state = toggleItem(_state, _activeDay, key);
      writeState(_state);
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
    STORAGE_KEY: STORAGE_KEY,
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

/**
 * js/camp-checklist.mjs — end-of-day camp setup checklist (PR-TF.10).
 * ============================================================================
 *
 * Canonical engine for the end-of-day camp setup routine: a small persisted
 * checklist of setup tasks (pitch tent, filter water, cook, hang food, …)
 * the hiker ticks off as they set up camp. Deliberately decoupled from the
 * giant GearPack surface: this module owns the default tasks, persistence,
 * toggle/progress/reset math, and a self-contained `render()` a caller can
 * drop into any slot (the Gear Pack interactive mount, an Active Trip card,
 * …) without touching that surface's own render pipeline.
 *
 * Persistence: `td_camp_checklist` — a JSON `{ [taskKey]: true|false }` map,
 * stored via the canonical `window.TripDialedStorage` when available, else a
 * direct localStorage fallback (same convention as NotesWidget). Versioned
 * under the v1 storage namespace; malformed values fall back to defaults.
 * This is an app-owned key (no user data is ever renamed).
 *
 * API:
 *   CampChecklist.defaultTasks()            → [{ key, icon, label, labelEs }]
 *   CampChecklist.read()                    → { [key]: bool } (merged defaults)
 *   CampChecklist.toggle(key) → { state, progress }
 *   CampChecklist.reset()    → clears stored map (all unchecked)
 *   CampChecklist.progress(state)           → { done, total, pct }
 *   CampChecklist.render(slotEl, opts)      → mounts a compact card (own CSS,
 *                                             delegated handler, persisted)
 *   CampChecklist.unmount(slotEl)
 *
 * `render` escapes every label (they're translated fallbacks, but the output
 * boundary is still escaped), uses `role="checkbox"` + `aria-checked` rows
 * with button semantics, and keeps the card self-contained (no dependencies
 * on the host surface's CSS). It is safe to call on every re-mount (idempotent
 * wipe + rebuild).
 *
 * `window.CampChecklist` is attached so classic-script callers can use it —
 * same UMD bridge convention as js/units.mjs. Keep this file free of
 * `import`/`export` statements (GAS include-pipeline inlines it).
 */

(function () {
  'use strict';

  var STORAGE_KEY = 'td_camp_checklist';

  // Canonical end-of-day tasks (keys are stable identifiers; labels are
  // English + Spanish so render() can localize without an i18n dependency).
  var DEFAULT_TASKS = [
    { key: 'pitch',  icon: '⛺', label: 'Pitch tent', labelEs: 'Montar la tienda' },
    { key: 'sleep',  icon: '🛌', label: 'Set up sleeping system', labelEs: 'Preparar sistema de sueño' },
    { key: 'water',  icon: '💧', label: 'Filter & store water', labelEs: 'Filtrar y guardar agua' },
    { key: 'cook',   icon: '🍳', label: 'Cook dinner', labelEs: 'Cocinar la cena' },
    { key: 'food',   icon: '🐻', label: 'Hang / store food', labelEs: 'Colgar / guardar comida' },
    { key: 'wash',   icon: '🧼', label: 'Wash up away from water', labelEs: 'Lavarse lejos del agua' },
    { key: 'gear',   icon: '🎒', label: 'Stage gear for morning', labelEs: 'Preparar equipo para mañana' },
    { key: 'layers', icon: '🧥', label: 'Lay out warm layers', labelEs: 'Dejar ropa de abrigo a mano' }
  ];

  function _readStore() {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
        return window.TripDialedStorage.get(STORAGE_KEY, null);
      }
    } catch (_) { /* fall through to localStorage */ }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      }
    } catch (_) { /* malformed — treated as absent */ }
    return null;
  }

  function _writeStore(state) {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(STORAGE_KEY, state, { migrate: true });
        return;
      }
    } catch (_) { /* fall through */ }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
    } catch (_) { /* storage unavailable */ }
  }

  function defaultTasks() { return DEFAULT_TASKS.slice(); }

  /** Read the persisted state merged over defaults (missing keys → false). */
  function read() {
    var stored = _readStore();
    var out = {};
    DEFAULT_TASKS.forEach(function (t) { out[t.key] = false; });
    if (stored && typeof stored === 'object') {
      DEFAULT_TASKS.forEach(function (t) {
        if (typeof stored[t.key] === 'boolean') out[t.key] = stored[t.key];
      });
    }
    return out;
  }

  /** Toggle one task; persists and returns { state, progress }. */
  function toggle(key) {
    var state = read();
    if (!(key in state)) return { state: state, progress: progress(state) };
    state[key] = !state[key];
    _writeStore(state);
    return { state: state, progress: progress(state) };
  }

  /** Clear the stored map so every task returns to unchecked (keeps defaults). */
  function reset() {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.remove === 'function') {
        window.TripDialedStorage.remove(STORAGE_KEY);
      } else if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch (_) { /* best-effort */ }
    return read();
  }

  function progress(state) {
    state = state || read();
    var done = 0, total = 0;
    DEFAULT_TASKS.forEach(function (t) {
      total += 1;
      if (state[t.key] === true) done += 1;
    });
    var pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { done: done, total: total, pct: pct };
  }

  // ── Self-contained renderer ─────────────────────────────────────────────
  var CSS = ''
    + '.cc-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;margin-top:10px;padding:12px 14px;border:1px solid var(--border,#2a3450);border-radius:14px;background:rgba(255,255,255,.02)}'
    + '.cc-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}'
    + '.cc-title{font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc)}'
    + '.cc-progress{margin-left:auto;font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8)}'
    + '.cc-track{height:5px;border-radius:99px;background:rgba(255,255,255,.06);overflow:hidden;margin-bottom:10px}'
    + '.cc-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,var(--accent,#06b6d4),#38bdf8);transition:width .35s ease}'
    + '.cc-row{display:flex;align-items:center;gap:10px;padding:7px 6px;border-radius:9px;cursor:pointer;color:var(--text-primary,#f8fafc)}'
    + '.cc-row:hover{background:rgba(255,255,255,.04)}'
    + '.cc-ico{flex:none;font-size:15px;opacity:.9}'
    + '.cc-label{font-size:12.5px;font-weight:600}'
    + '.cc-check{flex:none;width:18px;height:18px;border-radius:6px;border:1.5px solid rgba(148,163,184,.5);display:grid;place-items:center;font-size:11px;color:transparent;transition:all .15s ease;margin-left:auto}'
    + '.cc-row.is-done .cc-check{background:var(--success,#10b981);border-color:var(--success,#10b981);color:#04150d}'
    + '.cc-row.is-done .cc-label{color:var(--text-tertiary,#64748b);text-decoration:line-through}'
    + '.cc-reset{border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:800;padding:4px 10px;border-radius:8px;cursor:pointer;margin-top:8px}'
    + '.cc-reset:hover{color:var(--text-primary,#f8fafc)}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _locale() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('td_locale') === 'es' ? 'es' : 'en';
      }
    } catch (_) {}
    return 'en';
  }

  function _label(task) { return _locale() === 'es' ? (task.labelEs || task.label) : task.label; }

  /**
   * Mount a compact camp-checklist card into slotEl. Idempotent: a
   * previously-mounted card is replaced, but the slot's OTHER content is
   * never touched (the card often sits below a larger widget, e.g. the
   * Gear Pack). Renders its own CSS + rows with a delegated click handler;
   * toggles persist through the engine. Returns the card element.
   */
  function render(slotEl, opts) {
    opts = opts || {};
    if (!slotEl) return null;
    try {
      var _prior = slotEl.querySelector && slotEl.querySelector('.cc-root');
      if (_prior && _prior.parentNode) _prior.parentNode.removeChild(_prior);
    } catch (_) {}
    var state = read();
    var p = progress(state);

    var rows = '';
    DEFAULT_TASKS.forEach(function (t) {
      var done = state[t.key] === true;
      rows += '<div class="cc-row' + (done ? ' is-done' : '') + '" data-cc-key="' + t.key + '" role="checkbox" aria-checked="' + done + '" tabindex="0">'
        + '<span class="cc-ico" aria-hidden="true">' + _esc(t.icon) + '</span>'
        + '<span class="cc-label">' + _esc(_label(t)) + '</span>'
        + '<span class="cc-check" aria-hidden="true">&#10003;</span>'
        + '</div>';
    });

    var card = document.createElement('div');
    card.className = 'cc-root';
    card.innerHTML = '<style>' + CSS + '</style>'
      + '<div class="cc-head"><span class="cc-title">' + _esc(opts.title || '🏕️ End-of-day camp setup') + '</span>'
      + '<span class="cc-progress">' + p.done + '/' + p.total + '</span></div>'
      + '<div class="cc-track" aria-hidden="true"><div class="cc-fill" style="width:' + p.pct + '%"></div></div>'
      + rows
      + '<button type="button" class="cc-reset" data-cc-reset="1">' + _esc(opts.resetLabel || '↺ Reset') + '</button>';
    slotEl.appendChild(card);

    card.addEventListener('click', function (ev) {
      var tgt = ev.target;
      if (!tgt || !tgt.closest) return;
      var row = tgt.closest('[data-cc-key]');
      if (row) {
        var r = toggle(row.getAttribute('data-cc-key'));
        // Re-render in place without losing focus: update rows from state.
        updateDom(card, r.state, r.progress);
        return;
      }
      if (tgt.closest('[data-cc-reset]')) {
        reset();
        updateDom(card, read(), progress(read()));
      }
    });
    card.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var row = ev.target && ev.target.closest ? ev.target.closest('[data-cc-key]') : null;
      if (!row) return;
      ev.preventDefault();
      var r = toggle(row.getAttribute('data-cc-key'));
      updateDom(card, r.state, r.progress);
    });

    function updateDom(cardEl, state2, p2) {
      var progressEl = cardEl.querySelector('.cc-progress');
      var fillEl = cardEl.querySelector('.cc-fill');
      if (progressEl) progressEl.textContent = p2.done + '/' + p2.total;
      if (fillEl) fillEl.style.width = p2.pct + '%';
      var rows2 = cardEl.querySelectorAll('.cc-row');
      for (var i = 0; i < rows2.length; i++) {
        var key = rows2[i].getAttribute('data-cc-key');
        var done = state2[key] === true;
        rows2[i].classList.toggle('is-done', done);
        rows2[i].setAttribute('aria-checked', String(done));
      }
    }

    return card;
  }

  function unmount(slotEl) {
    if (!slotEl) return;
    try {
      var card = slotEl.querySelector('.cc-root');
      if (card && card.parentNode) card.parentNode.removeChild(card);
    } catch (_) { /* best-effort */ }
  }

  var CampChecklist = {
    defaultTasks: defaultTasks,
    read: read,
    toggle: toggle,
    reset: reset,
    progress: progress,
    render: render,
    unmount: unmount,
    STORAGE_KEY: STORAGE_KEY
  };

  if (typeof window !== 'undefined') {
    window.CampChecklist = CampChecklist;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CampChecklist;
  }
})();
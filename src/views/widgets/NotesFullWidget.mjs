/**
 * NotesFullWidget.mjs — inspector My Notes panel.
 * ===============================================
 * Full inspector version of NotesWidget. Shows EVERY saved note with its
 * date (newest first) and the same add / check-off / remove / reset
 * interactions, sharing the `td_notes` persistence so the canvas widget
 * and this panel always agree.
 *
 * The list is user data that survives trip changes — it is not reset when
 * a new trip starts (removed only on logout / account reset per the
 * storage manifest).
 *
 * Mount: window.mountNotesFull(slotEl, props)
 * NO `import`/`export` of window helpers — GAS include-pipeline gotcha.
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

  'use strict';

  var NOTES_STORAGE_KEY = 'td_notes';
  var NOTES_EMOJI = ['📌', '✅', '⚠️', '🔥', '💧', '🎒'];

  var FULL_CSS = ''
    + '.at-insp-notes{display:flex;flex-direction:column;gap:10px}'
    + '.at-insp-notes .nt-add{display:flex;flex-direction:column;gap:6px}'
    + '.at-insp-notes .nt-chips{display:flex;gap:4px;flex-wrap:wrap}'
    + '.at-insp-notes .nt-emoji-chip{width:34px;height:34px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.04);font-size:15px;line-height:1;cursor:pointer;padding:0;transition:all 0.15s ease}'
    + '.at-insp-notes .nt-emoji-chip:hover{border-color:rgba(255,255,255,0.25);transform:translateY(-1px)}'
    + '.at-insp-notes .nt-emoji-chip[aria-pressed="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18);box-shadow:0 0 8px rgba(6,182,212,0.25)}'
    + '.at-insp-notes .nt-emoji-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
    + '.at-insp-notes .nt-add-row{display:flex;gap:6px;align-items:center}'
    + '.at-insp-notes .nt-input{flex:1;min-width:0;height:36px;padding:0 10px;font-size:12px;color:var(--text-primary,#f8fafc);background:rgba(15,23,42,0.6);border:1px solid rgba(255,255,255,0.12);border-radius:9px;transition:border-color 0.15s ease}'
    + '.at-insp-notes .nt-input:focus{outline:none;border-color:var(--accent,#06b6d4)}'
    + '.at-insp-notes .nt-input::placeholder{color:var(--text-tertiary,#64748b)}'
    + '.at-insp-notes .nt-list{display:flex;flex-direction:column;gap:6px;max-height:46vh;overflow-y:auto;padding-right:2px}'
    + '.at-insp-notes .nt-row{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,0.08);background:rgba(15,23,42,0.5);transition:border-color 0.15s ease;cursor:pointer}'
    + '.at-insp-notes .nt-row:hover{border-color:rgba(255,255,255,0.18)}'
    + '.at-insp-notes .nt-check{width:15px;height:15px;flex-shrink:0;accent-color:var(--accent,#06b6d4);cursor:pointer;margin:0}'
    + '.at-insp-notes .nt-emoji{font-size:14px;line-height:1;flex-shrink:0;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4))}'
    + '.at-insp-notes .nt-body-txt{flex:1;min-width:0}'
    + '.at-insp-notes .nt-text{display:block;font-size:12px;font-weight:650;line-height:1.35;color:var(--text-primary,#f8fafc);word-break:break-word;transition:all 0.15s ease}'
    + '.at-insp-notes .nt-when{display:block;margin-top:2px;font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);font-family:var(--font-mono,monospace)}'
    + '.at-insp-notes .nt-row.done .nt-text{text-decoration:line-through;opacity:0.5;color:var(--text-tertiary,#64748b)}'
    + '.at-insp-notes .nt-row.done .nt-when{opacity:0.6}'
    + '.at-insp-notes .nt-del{width:22px;height:22px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;border-radius:6px;color:var(--text-tertiary,#64748b);font-size:14px;line-height:1;cursor:pointer;padding:0;transition:all 0.15s ease}'
    + '.at-insp-notes .nt-del:hover{color:var(--critical,#f87171);background:rgba(248,113,113,0.12)}'
    + '.at-insp-notes .nt-del:focus-visible{outline:2px solid var(--critical,#f87171);outline-offset:1px}'
    + '.at-insp-notes .nt-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}'
    + '.at-insp-notes .nt-count{font-size:10px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px}'
    + '.at-insp-notes .nt-empty{text-align:center;padding:16px 6px 8px;font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5}'
    + '.at-insp-notes .nt-empty-ic{display:block;font-size:26px;margin-bottom:6px;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.5))}'
    + '.at-insp-notes .nt-note{font-size:10px;line-height:1.5;color:var(--text-tertiary,#64748b);background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:9px;padding:7px 10px}';

  var TEMPLATE =
    '<style>' + FULL_CSS + '</style>' +
    '<div class="at-insp-panel" data-panel-name="notes" id="at-insp-notes" role="region" aria-labelledby="at-insp-notes-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">📝</span>' +
        '<span class="at-insp-panel-title" id="at-insp-notes-title">My Notes</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-notes-badge">0</span>' +
      '</div>' +
      '<div class="at-insp-notes" id="at-insp-notes-body"></div>' +
    '</div>';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
    } catch (_) { /* pre-boot / tests — keep fallback */ }
    return fallback || key;
  }

  // ── Persistence (canonical adapter with legacy flat-key fallback) ──────

  function _readNotes() {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage &&
          typeof window.TripDialedStorage.get === 'function') {
        var v = window.TripDialedStorage.get(NOTES_STORAGE_KEY, []);
        if (Array.isArray(v)) return v;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(NOTES_STORAGE_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch (_) { /* private mode / quota */ }
    return [];
  }

  function _writeNotes(notes) {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage &&
          typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(NOTES_STORAGE_KEY, notes, { migrate: true });
        return;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
      }
    } catch (_) { /* private mode / quota */ }
  }

  function _newNote(emoji, text) {
    return {
      id: 'nt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      emoji: emoji || NOTES_EMOJI[0],
      text: String(text || '').trim(),
      done: false,
      createdAt: new Date().toISOString()
    };
  }

  function _openCount(notes) {
    var n = 0;
    for (var i = 0; i < notes.length; i++) { if (!notes[i].done) n++; }
    return n;
  }

  // Date + hour for the full listing (newest-first). Today/Yesterday stay
  // friendly relative labels; older notes show the absolute date + hour.
  function _formatWhen(ts) {
    if (typeof ts !== 'number' && typeof ts !== 'string') return '';
    var d;
    try {
      d = new Date(ts);
      if (isNaN(d.getTime())) return '';
    } catch (_) { return ''; }
    try {
      var diff = Date.now() - d.getTime();
      var day = 24 * 60 * 60 * 1000;
      if (diff >= 0 && diff < day) return _t('widget.notes.today', 'Today') + ' · ' + _pad(d.getHours()) + ':' + _pad(d.getMinutes());
      if (diff >= 0 && diff < 2 * day) return _t('widget.notes.yesterday', 'Yesterday') + ' · ' + _pad(d.getHours()) + ':' + _pad(d.getMinutes());
      var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      var base = months[d.getMonth()] + ' ' + d.getDate();
      if (d.getFullYear() !== new Date().getFullYear()) base += ' ' + d.getFullYear();
      return base + ' · ' + _pad(d.getHours()) + ':' + _pad(d.getMinutes());
    } catch (_) { return ''; }
  }

  function _pad(n) { return String(n).padStart(2, '0'); }

  function _renderBody(slotEl, props, notes) {
    var bodyEl = slotEl.querySelector('#at-insp-notes-body');
    if (!bodyEl) return;
    var titleEl = slotEl.querySelector('#at-insp-notes-title');
    if (titleEl) titleEl.textContent = _t('widget.title.notes', 'My Notes');
    var badgeEl = slotEl.querySelector('[data-bind="at-insp-notes-badge"]');
    if (badgeEl) badgeEl.textContent = String(notes.length) + ' · ' + _openCount(notes) + ' open';

    // Newest first for the dated full listing.
    var sorted = notes.slice().sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    var chips = '';
    for (var e = 0; e < NOTES_EMOJI.length; e++) {
      chips += '<button type="button" class="nt-emoji-chip" data-nt-emoji="' + NOTES_EMOJI[e] + '"' + (e === 0 ? ' aria-pressed="true"' : '') + ' aria-label="' + _esc(NOTES_EMOJI[e]) + '">' + NOTES_EMOJI[e] + '</button>';
    }

    var html = ''
      + '<div class="nt-add">'
      + '<div class="nt-chips" role="group" aria-label="' + _esc(_t('widget.notes.emojiPick', 'Pick an emoji')) + '">' + chips + '</div>'
      + '<div class="nt-add-row">'
      + '<input type="text" class="nt-input" id="at-insp-notes-input" maxlength="140" placeholder="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '" aria-label="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '">'
      + '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm" data-nt-add>+' + _esc(_t('widget.notes.add', 'Add')) + '</button>'
      + '</div>'
      + '</div>';

    if (!sorted.length) {
      html += '<div class="nt-empty"><span class="nt-empty-ic" aria-hidden="true">🗒️</span>'
        + _esc(_t('widget.notes.empty', 'No notes yet. Add a reminder or to-do for this trip.'))
        + '</div>';
    } else {
      html += '<div class="nt-list" id="at-insp-notes-list">';
      for (var i = 0; i < sorted.length; i++) {
        var n = sorted[i];
        html += '<div class="nt-row' + (n.done ? ' done' : '') + '" data-nt-id="' + _esc(n.id) + '">'
          + '<input type="checkbox" class="nt-check" data-nt-toggle="' + _esc(n.id) + '"' + (n.done ? ' checked' : '') + ' aria-label="' + _esc(_t('widget.notes.doneAria', 'Mark as done')) + '">'
          + '<span class="nt-emoji" aria-hidden="true">' + _esc(n.emoji || NOTES_EMOJI[0]) + '</span>'
          + '<span class="nt-body-txt">'
          + '<span class="nt-text">' + _esc(n.text) + '</span>'
          + '<span class="nt-when">' + _esc(_formatWhen(n.createdAt)) + '</span>'
          + '</span>'
          + '<button type="button" class="nt-del" data-nt-del="' + _esc(n.id) + '" aria-label="' + _esc(_t('widget.notes.removeAria', 'Remove note')) + '" title="Remove">×</button>'
          + '</div>';
      }
      html += '</div>';
    }

    html += '<div class="nt-foot">'
      + '<span class="nt-count">' + _openCount(notes) + ' ' + _t('widget.notes.open', 'open') + ' · ' + notes.length + ' ' + _t('widget.notes.total', 'total') + '</span>'
      + '<button type="button" class="ul-cta ul-cta--ghost ul-cta--sm" data-nt-reset>↺ ' + _esc(_t('widget.notes.reset', 'Reset')) + '</button>'
      + '</div>'
      + '<div class="nt-note">' + _esc(_t('widget.notes.persistNote', 'Your notes are saved with your account and stay across trips.')) + '</div>';

    bodyEl.innerHTML = html;
    _wire(slotEl, props, notes);
  }

  function _confirmReset(slotEl, props, notes) {
    var doReset = function () {
      _writeNotes([]);
      mountNotesFull(slotEl, props);
    };
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: _t('widget.notes.resetTitle', 'Clear all notes?'),
          message: _t('widget.notes.resetMsg', 'This removes every note in your list. This cannot be undone.'),
          confirmLabel: _t('widget.notes.resetConfirm', 'Clear notes'),
          cancelLabel: _t('widget.notes.resetCancel', 'Cancel'),
          type: 'danger',
          onConfirm: doReset
        });
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
        window.globalShowConfirmDialog(
          _t('widget.notes.resetTitle', 'Clear all notes?'),
          _t('widget.notes.resetMsg', 'This removes every note in your list. This cannot be undone.'),
          _t('widget.notes.resetConfirm', 'Clear notes'),
          _t('widget.notes.resetCancel', 'Cancel'),
          doReset
        );
        return;
      }
    } catch (_) { /* dialog helper threw — fall through to inline confirm */ }
    var btn = slotEl.querySelector('[data-nt-reset]');
    if (!btn) return;
    btn.textContent = '✓ ' + _t('widget.notes.resetTapAgain', 'Tap again to clear');
    btn.setAttribute('data-nt-reset-armed', '1');
    setTimeout(function () {
      if (btn && btn.parentNode) {
        btn.textContent = '↺ ' + _t('widget.notes.reset', 'Reset');
        btn.removeAttribute('data-nt-reset-armed');
      }
    }, 3000);
  }

  function _wire(slotEl, props, notes) {
    if (!slotEl) return;
    var state = { emoji: NOTES_EMOJI[0] };

    var chips = slotEl.querySelectorAll('.nt-emoji-chip');
    for (var c = 0; c < chips.length; c++) {
      chips[c].addEventListener('click', function () {
        state.emoji = this.getAttribute('data-nt-emoji') || NOTES_EMOJI[0];
        for (var ci = 0; ci < chips.length; ci++) {
          chips[ci].setAttribute('aria-pressed', chips[ci] === this ? 'true' : 'false');
        }
      });
    }

    var input = slotEl.querySelector('#at-insp-notes-input');
    var addNote = function () {
      var text = input ? input.value : '';
      if (!text || !String(text).trim()) {
        if (input) input.focus();
        return;
      }
      notes.push(_newNote(state.emoji, text));
      _writeNotes(notes);
      _renderBody(slotEl, props, notes);
    };
    var addBtn = slotEl.querySelector('[data-nt-add]');
    if (addBtn) addBtn.addEventListener('click', addNote);
    if (input) {
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); addNote(); }
      });
    }

    var listEl = slotEl.querySelector('#at-insp-notes-list');
    if (listEl) {
      listEl.addEventListener('click', function (ev) {
        var t = ev.target;
        var toggleId = t.getAttribute && t.getAttribute('data-nt-toggle');
        if (toggleId) {
          for (var i = 0; i < notes.length; i++) {
            if (notes[i].id === toggleId) { notes[i].done = !notes[i].done; break; }
          }
          _writeNotes(notes);
          _renderBody(slotEl, props, notes);
          return;
        }
        var delId = t.getAttribute && t.getAttribute('data-nt-del');
        if (delId) {
          var next = notes.filter(function (n) { return n.id !== delId; });
          _writeNotes(next);
          _renderBody(slotEl, props, next);
          return;
        }
      });
    }

    var resetBtn = slotEl.querySelector('[data-nt-reset]');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (resetBtn.getAttribute('data-nt-reset-armed') === '1') {
          _writeNotes([]);
          mountNotesFull(slotEl, props);
          return;
        }
        _confirmReset(slotEl, props, notes);
      });
    }
  }

  function mountNotesFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var notes = props.notes ? JSON.parse(JSON.stringify(props.notes)) : _readNotes();
    _renderBody(slotEl, props, notes);
  }

  function unmountNotesFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.NotesFullTemplate = TEMPLATE;
    window.mountNotesFull = mountNotesFull;
    window.unmountNotesFull = unmountNotesFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('NotesFull', {
        mount: mountNotesFull,
        unmount: unmountNotesFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountNotesFull, unmountNotesFull };

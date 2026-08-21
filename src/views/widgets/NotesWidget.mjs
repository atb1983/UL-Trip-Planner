/**
 * NotesWidget.mjs — My Notes / My List mini widget.
 * ==================================================
 * Base-plugin widget that lets the user keep a simple list of notes
 * (reminders / to-dos) for a trip: each row has an emoji + text and a
 * checkbox that strikes the line out when done. A reset button clears
 * the whole list (with an inline confirm).
 *
 * Persistence: stored under `td_notes` through the canonical
 * TripDialedStorage adapter (namespaced `tripdialed.storage.v1.td_notes`,
 * legacy flat-key fallback). Notes are USER data that survive trip
 * changes — the list is not reset when a new trip starts (it only leaves
 * the browser on logout / account reset, per the storage manifest).
 *
 * Note shape: { id, emoji, text, done, createdAt } — createdAt (ISO)
 * powers the date column in the full inspector version (NotesFullWidget).
 *
 * Mount contract:
 *   window.mountNotesWidget(slotEl, props)
 *   window.unmountNotesWidget(slotEl)
 *   window.refreshNotesWidget(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

'use strict';

var NOTES_STORAGE_KEY = 'td_notes';

var NOTES_EMOJI = ['📌', '✅', '⚠️', '🔥', '💧', '🎒'];

var NOTES_CSS = ''
  + '.nt-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.nt-mini-preview{display:none;align-items:center;gap:8px;padding:6px 4px;font-size:11px;}'
  + '[data-widget-state="mini"] .nt-body{display:none!important;}'
  + '[data-widget-state="mini"] .nt-mini-preview{display:flex!important;}'
  // Add area — emoji chips on their OWN wrap row (never squeezed next to
  // the input), input + Add button aligned on a second row. The two-row
  // layout is robust in narrow widget slots and keeps everything aligned.
  + '.nt-add{display:flex;flex-direction:column;gap:6px;margin-top:4px;}'
  + '.nt-chips{display:flex;gap:4px;flex-wrap:wrap;}'
  + '.nt-emoji-chip{width:34px;height:34px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;border:1px solid var(--border-subtle,rgba(255,255,255,0.1));background:rgba(255,255,255,0.04);font-size:15px;line-height:1;cursor:pointer;padding:0;transition:all 0.15s ease;}'
  + '.nt-emoji-chip:hover{border-color:rgba(255,255,255,0.25);transform:translateY(-1px);}'
  + '.nt-emoji-chip[aria-pressed="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18);box-shadow:0 0 8px rgba(6,182,212,0.25);}'
  + '.nt-emoji-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  + '.nt-add-row{display:flex;gap:6px;align-items:center;}'
  + '.nt-input{flex:1;min-width:0;height:36px;padding:0 10px;font-size:12px;color:var(--text-primary,#f8fafc);background:rgba(15,23,42,0.6);border:1px solid var(--border-subtle,rgba(255,255,255,0.12));border-radius:9px;transition:border-color 0.15s ease;}'
  + '.nt-input:focus{outline:none;border-color:var(--accent,#06b6d4);}'
  + '.nt-input::placeholder{color:var(--text-tertiary,#64748b);}'
  // Notes list.
  + '.nt-list{display:flex;flex-direction:column;gap:5px;margin-top:8px;max-height:230px;overflow-y:auto;padding-right:2px;}'
  + '.nt-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:9px;border:1px solid var(--border-subtle,rgba(255,255,255,0.08));background:rgba(15,23,42,0.5);transition:border-color 0.15s ease,opacity 0.15s ease;cursor:pointer;min-height:36px;}'
  + '.nt-row:hover{border-color:rgba(255,255,255,0.18);}'
  + '.nt-check{width:16px;height:16px;flex-shrink:0;accent-color:var(--accent,#06b6d4);cursor:pointer;margin:0;}'
  + '.nt-emoji{font-size:14px;line-height:1;flex-shrink:0;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4));}'
  + '.nt-text{flex:1;min-width:0;font-size:12px;font-weight:650;line-height:1.35;color:var(--text-primary,#f8fafc);word-break:break-word;transition:all 0.15s ease;}'
  + '.nt-row.done .nt-text{text-decoration:line-through;opacity:0.5;color:var(--text-tertiary,#64748b);}'
  + '.nt-del{width:28px;height:28px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;border-radius:7px;color:var(--text-tertiary,#64748b);font-size:14px;line-height:1;cursor:pointer;padding:0;transition:all 0.15s ease;}'
  + '.nt-del:hover{color:var(--critical,#f87171);background:rgba(248,113,113,0.12);}'
  + '.nt-del:focus-visible{outline:2px solid var(--critical,#f87171);outline-offset:1px;}'
  // Footer — reset + open count.
  + '.nt-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;}'
  + '.nt-count{font-size:10px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px;}'
  + '.nt-empty{text-align:center;padding:14px 6px 8px;font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5;}'
  + '.nt-empty-ic{display:block;font-size:24px;margin-bottom:6px;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.5));}';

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

// ── Persistence (canonical adapter with legacy flat-key fallback) ────────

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

function _openCount(notes) {
  var n = 0;
  for (var i = 0; i < notes.length; i++) { if (!notes[i].done) n++; }
  return n;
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

// ── Rendering ─────────────────────────────────────────────────────────────

function _renderHeader() {
  var title = _t('widget.title.notes', 'My Notes');
  var meta = '<span class="nt-head-count" data-bind="nt-head-count" style="color:var(--accent,#06b6d4);background:rgba(6,182,212,0.14);border:1px solid rgba(6,182,212,0.3);font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;">0</span>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('📝', title, meta, { titleId: 'notes-widget-title' });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">📝</span><span class="w-title" id="notes-widget-title">' + _esc(title) + '</span>' + meta + '</div>';
}

function _renderMiniPreview(notes) {
  var open = _openCount(notes);
  var total = notes.length;
  return '<div class="nt-mini-preview" aria-hidden="true">'
    + '<span style="font-size:15px;">📝</span>'
    + '<strong style="font-size:11px;color:var(--text-primary,#f8fafc);">' + _t('widget.title.notes', 'My Notes') + '</strong>'
    + '<span style="margin-left:auto;font-size:10.5px;font-weight:800;color:var(--text-secondary,#94a3b8);font-family:var(--font-mono,monospace);">' + open + '/' + total + ' open</span>'
    + '</div>';
}

function _renderRows(notes) {
  if (!notes.length) {
    return '<div class="nt-empty"><span class="nt-empty-ic" aria-hidden="true">🗒️</span>'
      + _esc(_t('widget.notes.empty', 'No notes yet. Add a reminder or to-do for this trip.'))
      + '</div>';
  }
  var html = '';
  for (var i = 0; i < notes.length; i++) {
    var n = notes[i];
    html += '<div class="nt-row' + (n.done ? ' done' : '') + '" data-nt-id="' + _esc(n.id) + '">'
      + '<input type="checkbox" class="nt-check" data-nt-toggle="' + _esc(n.id) + '"' + (n.done ? ' checked' : '') + ' aria-label="' + _esc(_t('widget.notes.doneAria', 'Mark as done')) + '">'
      + '<span class="nt-emoji" aria-hidden="true">' + _esc(n.emoji || NOTES_EMOJI[0]) + '</span>'
      + '<span class="nt-text">' + _esc(n.text) + '</span>'
      + '<button type="button" class="nt-del" data-nt-del="' + _esc(n.id) + '" aria-label="' + _esc(_t('widget.notes.removeAria', 'Remove note')) + '" title="Remove">×</button>'
      + '</div>';
  }
  return '<div class="nt-list" id="nt-list">' + html + '</div>';
}

function _renderBody(notes) {
  var chips = '';
  for (var e = 0; e < NOTES_EMOJI.length; e++) {
    chips += '<button type="button" class="nt-emoji-chip" data-nt-emoji="' + NOTES_EMOJI[e] + '"' + (e === 0 ? ' aria-pressed="true"' : '') + ' aria-label="' + _esc(NOTES_EMOJI[e]) + '">' + NOTES_EMOJI[e] + '</button>';
  }
  return '<div class="nt-body">'
    + '<div class="nt-add">'
    + '<div class="nt-chips" role="group" aria-label="' + _esc(_t('widget.notes.emojiPick', 'Pick an emoji')) + '">' + chips + '</div>'
    + '<div class="nt-add-row">'
    + '<input type="text" class="nt-input" id="nt-input" maxlength="140" placeholder="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '" aria-label="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '">'
    + '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm nt-add-btn" data-nt-add>+' + _esc(_t('widget.notes.add', 'Add')) + '</button>'
    + '</div>'
    + '</div>'
    + _renderRows(notes)
    + '<div class="nt-foot">'
    + '<span class="nt-count" data-bind="nt-count"></span>'
    + '<button type="button" class="ul-cta ul-cta--ghost ul-cta--sm nt-reset" data-nt-reset>↺ ' + _esc(_t('widget.notes.reset', 'Reset')) + '</button>'
    + '</div>'
    + '</div>';
}

function _renderAll(notes) {
  var header = _renderHeader();
  var mini = _renderMiniPreview(notes);
  var body = _renderBody(notes);
  var inner = header + mini + body;
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.container === 'function') {
    return '<style>' + NOTES_CSS + '</style>' +
      window.BaseWidget.container(inner, 'nt-widget', { labelledBy: 'notes-widget-title' });
  }
  return '<style>' + NOTES_CSS + '</style>'
    + '<div class="widget nt-widget" role="region" aria-labelledby="notes-widget-title">' + inner + '</div>';
}

function _refreshChrome(slotEl, notes) {
  if (!slotEl) return;
  var headCount = slotEl.querySelector('[data-bind="nt-head-count"]');
  if (headCount) headCount.textContent = String(notes.length);
  var footCount = slotEl.querySelector('[data-bind="nt-count"]');
  if (footCount) {
    var open = _openCount(notes);
    footCount.textContent = open + ' ' + _t('widget.notes.open', 'open') + ' · ' + notes.length + ' ' + _t('widget.notes.total', 'total');
  }
}

function _confirmReset(slotEl, props) {
  var doReset = function () {
    _writeNotes([]);
    mountNotesWidget(slotEl, props);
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
  // No dialog helper (test VM / pre-boot) → two-step inline confirm.
  var btn = slotEl.querySelector('.nt-reset');
  if (!btn) return;
  btn.textContent = '✓ ' + _t('widget.notes.resetTapAgain', 'Tap again to clear');
  btn.classList.add('nt-reset-armed');
  btn.setAttribute('data-nt-reset-armed', '1');
  setTimeout(function () {
    if (btn && btn.parentNode) {
      btn.textContent = '↺ ' + _t('widget.notes.reset', 'Reset');
      btn.classList.remove('nt-reset-armed');
      btn.removeAttribute('data-nt-reset-armed');
    }
  }, 3000);
}

function mountNotesWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var notes = props.notes ? JSON.parse(JSON.stringify(props.notes)) : _readNotes();

  slotEl.innerHTML = _renderAll(notes);
  _refreshChrome(slotEl, notes);

  var state = { emoji: NOTES_EMOJI[0], armedReset: false };

  // Emoji chip selection.
  var chips = slotEl.querySelectorAll('.nt-emoji-chip');
  for (var c = 0; c < chips.length; c++) {
    chips[c].addEventListener('click', function () {
      state.emoji = this.getAttribute('data-nt-emoji') || NOTES_EMOJI[0];
      for (var ci = 0; ci < chips.length; ci++) {
        chips[ci].setAttribute('aria-pressed', chips[ci] === this ? 'true' : 'false');
      }
    });
  }

  var input = slotEl.querySelector('#nt-input');

  var addNote = function () {
    var text = input ? input.value : '';
    if (!text || !String(text).trim()) {
      if (input) { input.focus(); }
      return;
    }
    notes.push(_newNote(state.emoji, text));
    _writeNotes(notes);
    mountNotesWidget(slotEl, props);
  };

  var addBtn = slotEl.querySelector('[data-nt-add]');
  if (addBtn) addBtn.addEventListener('click', addNote);
  if (input) {
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addNote(); }
    });
  }

  // Row interactions — toggle done / remove.
  var listEl = slotEl.querySelector('.nt-list');
  if (listEl) {
    listEl.addEventListener('click', function (ev) {
      var t = ev.target;
      var toggleId = t.getAttribute && t.getAttribute('data-nt-toggle');
      if (toggleId) {
        for (var i = 0; i < notes.length; i++) {
          if (notes[i].id === toggleId) { notes[i].done = !notes[i].done; break; }
        }
        _writeNotes(notes);
        mountNotesWidget(slotEl, props);
        return;
      }
      var delId = t.getAttribute && t.getAttribute('data-nt-del');
      if (delId) {
        notes = notes.filter(function (n) { return n.id !== delId; });
        _writeNotes(notes);
        mountNotesWidget(slotEl, props);
        return;
      }
    });
  }

  // Reset — confirm dialog when available, else two-step inline.
  var resetBtn = slotEl.querySelector('[data-nt-reset]');
  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      if (resetBtn.getAttribute('data-nt-reset-armed') === '1') {
        _writeNotes([]);
        mountNotesWidget(slotEl, props);
        return;
      }
      _confirmReset(slotEl, props);
    });
  }
}

function unmountNotesWidget(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

function refreshNotesWidget(slotEl) {
  if (!slotEl) return;
  mountNotesWidget(slotEl, {});
}

if (typeof window !== 'undefined') {
  window.mountNotesWidget = mountNotesWidget;
  window.unmountNotesWidget = unmountNotesWidget;
  window.refreshNotesWidget = refreshNotesWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('Notes', {
      mount: mountNotesWidget,
      unmount: unmountNotesWidget,
      refresh: refreshNotesWidget
    });
  }
}

export {
  mountNotesWidget,
  unmountNotesWidget,
  refreshNotesWidget,
  _readNotes,
  _writeNotes
};

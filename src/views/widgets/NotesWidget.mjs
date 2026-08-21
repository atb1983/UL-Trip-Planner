/**
 * NotesWidget.mjs — My Notes / My List mini widget.
 * ==================================================
 * Base-plugin widget that lets the user keep a simple list of notes
 * (reminders / to-dos) for a trip: each row has an emoji + text and a
 * checkbox that strikes the line out when done. A reset button clears
 * the whole list (with an inline confirm).
 *
 * v2 reskin (proposal/my-notes-v2-mockup.html): panel-head header with an
 * icon box + "N · M open" mono badge + collapse tool, one aligned add row
 * (emoji picker popover button + input + priority segmented + Add), two-line
 * note rows (text over a mono meta line with date + priority badge), a
 * hover-reveal delete button, an icon + title + desc empty state, a
 * collapsed mini preview ("N / M open"), and a footer progress bar + reset.
 *
 * Persistence: stored under `td_notes` through the canonical
 * TripDialedStorage adapter (namespaced `tripdialed.storage.v1.td_notes`,
 * legacy flat-key fallback). Notes are USER data that survive trip
 * changes — the list is not reset when a new trip starts (it only leaves
 * the browser on logout / account reset, per the storage manifest).
 *
 * Note shape: { id, emoji, text, done, createdAt, priority } — priority
 * defaults to 'medium' for backward compatibility. createdAt (ISO)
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
  // Header — icon box + title + "N · M open" mono badge + section tools.
  + '.nt-widget .w-h{display:flex;align-items:center;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--border-subtle,rgba(255,255,255,0.08));margin-bottom:10px;}'
  + '.nt-widget .w-h .w-emoji{width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);font-size:16px;line-height:1;flex-shrink:0;}'
  + '.nt-widget .w-h .w-title{font-family:var(--font-display,"Sora",sans-serif);font-weight:700;font-size:14px;letter-spacing:-0.01em;text-transform:none;color:var(--text-primary,#f8fafc);flex:1;}'
  + '.nt-widget .w-h .nt-head-count{font-size:11px;font-weight:700;color:var(--text-accent,#22d3ee);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);padding:3px 10px;border-radius:999px;font-family:var(--font-mono,monospace);letter-spacing:-0.01em;margin-left:auto;white-space:nowrap;}'
  // Mini (collapsed) preview — 18px emoji + bold title + mono stat.
  + '.nt-mini-preview{display:none;align-items:center;gap:8px;padding:10px 14px;font-size:12px;cursor:pointer;transition:background 0.12s ease;}'
  + '[data-widget-state="mini"] .nt-mini-preview{display:flex!important;}'
  + '[data-widget-state="mini"] .nt-body{display:none!important;}'
  + '.nt-mini-preview:hover{background:rgba(255,255,255,0.02);}'
  + '.nt-mini-emoji{font-size:18px;line-height:1;flex-shrink:0;}'
  + '.nt-mini-title{font-weight:700;color:var(--text-primary,#f8fafc);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
  + '.nt-mini-stat{font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);font-family:var(--font-mono,monospace);white-space:nowrap;}'
  // Add area — a single aligned row: emoji picker button (opens a small
  // popover with the emoji choices + the priority group), the note input,
  // and the Add button. All three row controls share the 36px row height
  // so the row stays aligned in narrow widget slots.
  + '.nt-add{display:flex;flex-direction:column;gap:6px;margin-top:4px;}'
  + '.nt-add-row{display:flex;gap:6px;align-items:center;}'
  + '.nt-emoji-wrap{position:relative;flex-shrink:0;}'
  // margin:0 on every row button — neutralizes the legacy unscoped
  // `button { margin-top: 25px }` from _forms.css that pushed the emoji
  // picker / priority segments / options down out of the add row (the
  // same leak .ul-cta documents).
  + '.nt-emoji-btn{width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border-radius:9px;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));background:rgba(15,23,42,0.6);font-size:16px;line-height:1;cursor:pointer;padding:0;margin:0;transition:border-color 0.15s ease,background 0.15s ease;flex-shrink:0;}'
  + '.nt-emoji-btn:hover{border-color:rgba(255,255,255,0.25);background:rgba(255,255,255,0.08);}'
  + '.nt-emoji-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  + '.nt-emoji-btn[aria-expanded="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18);}'
  + '.nt-emoji-pop{position:absolute;top:calc(100% + 6px);left:0;z-index:70;display:none;min-width:148px;padding:8px;border-radius:10px;background:var(--surface-2,#0f1624);border:1px solid var(--border-subtle,rgba(255,255,255,0.14));box-shadow:0 12px 32px rgba(0,0,0,0.5);}'
  + '.nt-emoji-pop.open{display:block;}'
  + '.nt-emoji-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;}'
  + '.nt-emoji-opt{width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;border:1px solid transparent;background:transparent;font-size:17px;line-height:1;cursor:pointer;padding:0;margin:0;transition:background 0.15s ease,border-color 0.15s ease;}'
  + '.nt-emoji-opt:hover{background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.12);}'
  + '.nt-emoji-opt[aria-pressed="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18);}'
  + '.nt-emoji-opt:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  // Priority group inside the popover (user request): a labeled section
  // under the emoji grid with a divider. Segments share the popover width.
  + '.nt-pop-priority{margin-top:8px;padding-top:8px;border-top:1px solid var(--border-subtle,rgba(255,255,255,0.1));}'
  + '.nt-pop-priority-label{display:block;margin-bottom:6px;font-size:8.5px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:var(--text-tertiary,#64748b);}'
  + '.nt-priority-segmented{display:flex;width:100%;height:34px;border-radius:8px;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));background:rgba(15,23,42,0.6);overflow:hidden;flex-shrink:0;}'
  + '.nt-priority-seg{flex:1;min-width:0;height:100%;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;cursor:pointer;font-size:13px;margin:0;padding:0;transition:all 0.12s ease;position:relative;}'
  + '.nt-priority-seg:hover{background:rgba(255,255,255,0.05);}'
  + '.nt-priority-seg.active[data-priority="high"]{background:rgba(239,68,68,0.14);color:var(--critical,#ef4444);}'
  + '.nt-priority-seg.active[data-priority="medium"]{background:rgba(245,158,11,0.14);color:var(--warning,#f59e0b);}'
  + '.nt-priority-seg.active[data-priority="low"]{background:rgba(16,185,129,0.14);color:var(--success,#10b981);}'
  + '.nt-priority-seg:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;z-index:1;}'
  // Notes list — two-line rows: text over a mono meta line (date + priority).
  + '.nt-list{display:flex;flex-direction:column;gap:5px;margin-top:8px;max-height:230px;overflow-y:auto;padding-right:2px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.08) transparent;}'
  + '.nt-list::-webkit-scrollbar{width:4px;}'
  + '.nt-list::-webkit-scrollbar-track{background:transparent;}'
  + '.nt-list::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.08);border-radius:999px;}'
  + '.nt-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:9px;border:1px solid var(--border-subtle,rgba(255,255,255,0.08));background:rgba(255,255,255,0.015);transition:border-color 0.15s ease,opacity 0.15s ease;cursor:pointer;min-height:36px;}'
  + '.nt-row:hover{border-color:rgba(255,255,255,0.18);background:rgba(255,255,255,0.03);}'
  + '.nt-row.done{opacity:0.5;}'
  + '.nt-check{width:18px;height:18px;flex-shrink:0;accent-color:var(--accent,#06b6d4);cursor:pointer;margin-top:1px;border-radius:5px;}'
  + '.nt-emoji{font-size:15px;line-height:1;flex-shrink:0;margin-top:1px;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4));}'
  + '.nt-content{flex:1;min-width:0;}'
  + '.nt-text{display:block;font-size:13px;font-weight:600;line-height:1.4;color:var(--text-primary,#f8fafc);word-break:break-word;transition:all 0.2s ease;}'
  + '.nt-row.done .nt-text{text-decoration:line-through;color:var(--text-tertiary,#64748b);}'
  + '.nt-meta{display:flex;align-items:center;gap:8px;margin-top:3px;font-size:10.5px;font-weight:600;color:var(--text-tertiary,#64748b);font-family:var(--font-mono,monospace);letter-spacing:0.01em;}'
  + '.nt-row.done .nt-meta{opacity:0.5;}'
  + '.nt-when{white-space:nowrap;}'
  + '.nt-priority-badge{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;padding:2px 7px;border-radius:4px;line-height:1.3;}'
  + '.nt-priority-badge.high{color:var(--critical,#ef4444);background:rgba(239,68,68,0.12);}'
  + '.nt-priority-badge.medium{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12);}'
  + '.nt-priority-badge.low{color:var(--success,#10b981);background:rgba(16,185,129,0.12);}'
  // Delete button — revealed on row hover / focus.
  + '.nt-del{width:26px;height:26px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;border-radius:6px;color:var(--text-tertiary,#64748b);font-size:16px;line-height:1;cursor:pointer;padding:0;opacity:0;transition:all 0.15s ease;}'
  + '.nt-row:hover .nt-del{opacity:1;}'
  + '.nt-del:hover{color:var(--critical,#f87171);background:rgba(248,113,113,0.12);}'
  + '.nt-del:focus-visible{opacity:1;outline:2px solid var(--critical,#f87171);outline-offset:1px;}'
  // Empty state — icon + title + desc.
  + '.nt-empty{text-align:center;padding:14px 6px 8px;}'
  + '.nt-empty-ic{font-size:24px;margin-bottom:6px;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.5));display:block;}'
  + '.nt-empty-title{font-size:13px;font-weight:700;color:var(--text-secondary,#94a3b8);margin-bottom:4px;}'
  + '.nt-empty-desc{font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5;max-width:240px;margin:0 auto;}'
  // Footer — progress bar + reset.
  + '.nt-foot{display:flex;align-items:center;gap:10px;margin-top:8px;}'
  + '.nt-foot-progress{display:flex;align-items:center;gap:6px;flex:1;max-width:160px;}'
  // .nt-reset — hug the "↺ Reset" label (same width leak as .nt-add-btn:
  // the legacy unscoped `input, select, button { width: 100% }` rule from
  // _forms.css stretches the button full-row; width:auto restores
  // content-fit and margin:0 kills the legacy button margin-top leak).
  + '.nt-reset{flex-shrink:0;width:auto;max-width:100%;margin:0;}'
  + '.nt-foot-progress .nt-progress-bar{flex:1;height:3px;background:rgba(255,255,255,0.06);border-radius:999px;overflow:hidden;min-width:40px;}'
  + '.nt-foot-progress .nt-progress-fill{height:100%;background:linear-gradient(90deg,var(--accent,#06b6d4),var(--text-accent,#22d3ee));border-radius:999px;transition:width 0.4s cubic-bezier(0.4,0,0.2,1);}'
  + '.nt-foot-progress .nt-progress-text{font-size:10px;font-weight:700;color:var(--text-accent,#22d3ee);font-family:var(--font-mono,monospace);min-width:28px;text-align:right;}' ;

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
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

function _newNote(emoji, text, priority) {
  return {
    id: 'nt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    emoji: emoji || NOTES_EMOJI[0],
    text: String(text || '').trim(),
    done: false,
    createdAt: new Date().toISOString(),
    priority: priority || 'medium'
  };
}

function _pad(n) { return String(n).padStart(2, '0'); }

// Date + hour for the meta line. Today/Yesterday stay friendly relative
// labels; older notes show the absolute date + hour.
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

// ── Rendering ─────────────────────────────────────────────────────────────

function _renderHeader(notes) {
  var title = _t('widget.title.notes', 'My Notes');
  var open = _openCount(notes);
  var total = notes.length;
  var badge = '<span class="nt-head-count" data-bind="nt-head-count">'
    + total + ' · ' + open + ' ' + _esc(_t('widget.notes.open', 'open'))
    + '</span>';
  // User request: no header section-tools row — the .widget-actions /
  // .nt-sec-tools collapse button was removed (the dashboard's section
  // tools own collapse/expand now).
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('📝', title, '', {
      titleId: 'notes-widget-title',
      metaHtml: badge
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">📝</span>'
    + '<span class="w-title" id="notes-widget-title">' + _esc(title) + '</span>'
    + badge + '</div>';
}

function _renderMiniPreview(notes) {
  var open = _openCount(notes);
  var total = notes.length;
  return '<div class="nt-mini-preview" aria-hidden="true">'
    + '<span class="nt-mini-emoji">📝</span>'
    + '<span class="nt-mini-title">' + _esc(_t('widget.title.notes', 'My Notes')) + '</span>'
    + '<span class="nt-mini-stat">' + open + ' / ' + total + ' ' + _esc(_t('widget.notes.open', 'open')) + '</span>'
    + '</div>';
}

function _renderEmpty(hasNotes) {
  var title = hasNotes
    ? _t('widget.notes.noMatchTitle', 'No notes match')
    : _t('widget.notes.emptyTitle', 'No notes yet');
  var desc = hasNotes
    ? _t('widget.notes.noMatchDesc', 'Try a different filter or add a new note above.')
    : _t('widget.notes.emptyDesc', 'Add reminders or to-dos for this trip above.');
  return '<div class="nt-empty">'
    + '<span class="nt-empty-ic" aria-hidden="true">🗒️</span>'
    + '<div class="nt-empty-title">' + _esc(title) + '</div>'
    + '<div class="nt-empty-desc">' + _esc(desc) + '</div>'
    + '</div>';
}

function _renderRows(notes) {
  if (!notes.length) {
    return _renderEmpty(false);
  }
  var html = '';
  for (var i = 0; i < notes.length; i++) {
    var n = notes[i];
    var pri = n.priority === 'high' ? 'high' : (n.priority === 'low' ? 'low' : 'medium');
    var priLabel = pri === 'high' ? 'HIGH' : (pri === 'low' ? 'LOW' : 'MED');
    html += '<div class="nt-row' + (n.done ? ' done' : '') + '" data-nt-id="' + _esc(n.id) + '">'
      + '<input type="checkbox" class="nt-check" data-nt-toggle="' + _esc(n.id) + '"' + (n.done ? ' checked' : '') + ' aria-label="' + _esc(_t('widget.notes.doneAria', 'Mark as done')) + '">'
      + '<span class="nt-emoji" aria-hidden="true">' + _esc(n.emoji || NOTES_EMOJI[0]) + '</span>'
      + '<span class="nt-content">'
      + '<span class="nt-text">' + _esc(n.text) + '</span>'
      + '<span class="nt-meta">'
      + '<span class="nt-when">' + _esc(_formatWhen(n.createdAt)) + '</span>'
      + '<span class="nt-priority-badge ' + pri + '">' + priLabel + '</span>'
      + '</span>'
      + '</span>'
      + '<button type="button" class="nt-del" data-nt-del="' + _esc(n.id) + '" aria-label="' + _esc(_t('widget.notes.removeAria', 'Remove note')) + '" title="Remove">×</button>'
      + '</div>';
  }
  return '<div class="nt-list" id="nt-list">' + html + '</div>';
}

function _renderBody(notes) {
  var opts = '';
  for (var e = 0; e < NOTES_EMOJI.length; e++) {
    opts += '<button type="button" class="nt-emoji-opt" data-nt-emoji="' + NOTES_EMOJI[e] + '"' + (e === 0 ? ' aria-pressed="true"' : '') + ' aria-label="' + _esc(NOTES_EMOJI[e]) + '">' + NOTES_EMOJI[e] + '</button>';
  }
  var emojiPick = _esc(_t('widget.notes.emojiPick', 'Pick an emoji'));
  var priorityAria = _esc(_t('widget.notes.priorityAria', 'Note priority'));
  return '<div class="nt-body">'
    + '<div class="nt-add">'
    + '<div class="nt-add-row">'
    + '<span class="nt-emoji-wrap">'
    + '<button type="button" class="nt-emoji-btn" data-nt-emoji-btn aria-haspopup="listbox" aria-expanded="false" aria-label="' + emojiPick + '">' + NOTES_EMOJI[0] + '</button>'
    + '<div class="nt-emoji-pop" data-nt-emoji-pop role="listbox" aria-label="' + emojiPick + '">'
    + '<div class="nt-emoji-grid">' + opts + '</div>'
    // Priority group (user request): the priority segmented control moved
    // out of the add row and into the emoji popover, so the compose row is
    // emoji button + input + Add. Pick emoji AND priority in one popover
    // session — clicks inside the popover keep it open (the document
    // closer ignores them), a choice/outside click/Escape dismisses it.
    + '<div class="nt-pop-priority">'
    + '<span class="nt-pop-priority-label">' + _esc(_t('widget.notes.priority', 'Priority')) + '</span>'
    + '<div class="nt-priority-segmented" id="nt-priority" role="group" aria-label="' + priorityAria + '">'
    + '<button type="button" class="nt-priority-seg active" data-priority="high" title="High">🔴</button>'
    + '<button type="button" class="nt-priority-seg" data-priority="medium" title="Medium">🟡</button>'
    + '<button type="button" class="nt-priority-seg" data-priority="low" title="Low">🟢</button>'
    + '</div>'
    + '</div>'
    + '</div>'
    + '</span>'
    + '<input type="text" class="nt-input" id="nt-input" maxlength="140" placeholder="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '" aria-label="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '">'
    + '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm nt-add-btn" data-nt-add>+ ' + _esc(_t('widget.notes.add', 'Add')) + '</button>'
    + '</div>'
    + '</div>'
    + _renderRows(notes)
    + '<div class="nt-foot">'
    + '<div class="nt-foot-progress">'
    + '<div class="nt-progress-bar"><div class="nt-progress-fill" id="nt-progress" style="width:0%"></div></div>'
    + '<span class="nt-progress-text" id="nt-progress-text">0%</span>'
    + '</div>'
    + '<button type="button" class="ul-cta ul-cta--ghost ul-cta--sm nt-reset" data-nt-reset>↺ ' + _esc(_t('widget.notes.reset', 'Reset')) + '</button>'
    + '</div>'
    + '</div>';
}

function _renderAll(notes) {
  var header = _renderHeader(notes);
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
  if (headCount) {
    headCount.textContent = String(notes.length) + ' · ' + _openCount(notes) + ' ' + _t('widget.notes.open', 'open');
  }
  var open = _openCount(notes);
  var total = notes.length;
  var pct = total ? Math.round((open / total) * 100) : 0;
  var progressFill = slotEl.querySelector('#nt-progress');
  var progressText = slotEl.querySelector('#nt-progress-text');
  if (progressFill) progressFill.style.width = pct + '%';
  if (progressText) progressText.textContent = pct + '%';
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

  // A previous mount (or an unmount that only wiped innerHTML) may have left
  // a document-level popover closer registered — clear it before re-wiring
  // so the old listeners can never leak into the next mount.
  if (typeof slotEl._ntCloseEmojiPop === 'function') {
    try { slotEl._ntCloseEmojiPop(); } catch (_) {}
  }

  slotEl.innerHTML = _renderAll(notes);
  _refreshChrome(slotEl, notes);

  var state = { emoji: NOTES_EMOJI[0], armedReset: false };

  // Emoji picker: a single button opens a small popover with the emoji
  // choices (saves widget state vs a permanent chip row). Selection sets
  // the pending emoji + the button label; Escape / outside-click / choice
  // close the popover. The closer is stored on the slot so re-mounts and
  // unmounts always unregister the document listeners.
  var emojiBtn = slotEl.querySelector('.nt-emoji-btn');
  var emojiPop = slotEl.querySelector('.nt-emoji-pop');
  var emojiPickLabel = _t('widget.notes.emojiPick', 'Pick an emoji');

  function closeEmojiPop() {
    if (!emojiPop) return;
    if (typeof emojiPop.classList !== 'undefined' && typeof emojiPop.classList.remove === 'function') {
      emojiPop.classList.remove('open');
    }
    if (emojiBtn && typeof emojiBtn.setAttribute === 'function') {
      emojiBtn.setAttribute('aria-expanded', 'false');
    }
    if (typeof document !== 'undefined') {
      if (typeof document.removeEventListener === 'function') {
        document.removeEventListener('click', onEmojiDocClick, true);
        document.removeEventListener('keydown', onEmojiPopKey, true);
      }
    }
  }
  function onEmojiPopKey(ev) {
    if (ev && ev.key === 'Escape') {
      closeEmojiPop();
      if (emojiBtn && typeof emojiBtn.focus === 'function') {
        try { emojiBtn.focus(); } catch (_) {}
      }
    }
  }
  // Outside-click closer. The popover now hosts the priority group too
  // (user request), so clicks INSIDE it (priority segments) must keep it
  // open — only clicks outside the popover/button dismiss it. Emoji
  // selection still closes explicitly in its own delegated handler.
  function onEmojiDocClick(ev) {
    var t = ev && ev.target;
    if (t && typeof t.closest === 'function') {
      try {
        if (t.closest('.nt-emoji-pop') || t.closest('.nt-emoji-btn')) return;
      } catch (_) {}
    }
    closeEmojiPop();
  }

  if (emojiBtn && emojiPop && typeof emojiBtn.addEventListener === 'function') {
    emojiBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var isOpen = emojiPop.classList && typeof emojiPop.classList.contains === 'function'
        ? emojiPop.classList.contains('open') : false;
      if (isOpen) { closeEmojiPop(); return; }
      if (typeof emojiPop.classList.add === 'function') emojiPop.classList.add('open');
      emojiBtn.setAttribute('aria-expanded', 'true');
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('click', onEmojiDocClick, true);
        document.addEventListener('keydown', onEmojiPopKey, true);
      }
    });
    // Selection — delegated on the pop grid so re-rendered options stay wired.
    emojiPop.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      var opt = t && typeof t.getAttribute === 'function' ? t : null;
      if (!opt || !opt.getAttribute('data-nt-emoji')) return;
      var chosen = opt.getAttribute('data-nt-emoji');
      state.emoji = chosen || NOTES_EMOJI[0];
      if (emojiBtn && typeof emojiBtn.textContent !== 'undefined') {
        emojiBtn.textContent = state.emoji;
        if (typeof emojiBtn.setAttribute === 'function') {
          emojiBtn.setAttribute('aria-label', emojiPickLabel + ' (' + state.emoji + ')');
        }
      }
      var opts = emojiPop.querySelectorAll('.nt-emoji-opt');
      for (var oi = 0; oi < opts.length; oi++) {
        if (typeof opts[oi].setAttribute === 'function') {
          opts[oi].setAttribute('aria-pressed', opts[oi] === opt ? 'true' : 'false');
        }
      }
      closeEmojiPop();
    });
  }
  slotEl._ntCloseEmojiPop = closeEmojiPop;

  // Section tools were removed (user request) — collapse/expand is owned
  // by the dashboard section tools via WidgetRegistry.setWidgetState.

  var input = slotEl.querySelector('#nt-input');

  var addNote = function () {
    var text = input ? input.value : '';
    if (!text || !String(text).trim()) {
      if (input) { input.focus(); }
      return;
    }
    var prioritySeg = slotEl.querySelector('#nt-priority');
    var activePri = prioritySeg ? prioritySeg.querySelector('.nt-priority-seg.active') : null;
    var priority = activePri ? activePri.getAttribute('data-priority') : 'medium';
    notes.push(_newNote(state.emoji, text, priority));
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

  // Priority segmented control.
  var prioritySeg = slotEl.querySelector('#nt-priority');
  if (prioritySeg) {
    prioritySeg.addEventListener('click', function (ev) {
      var seg = ev.target.closest && ev.target.closest('.nt-priority-seg');
      if (!seg) return;
      var allSegs = prioritySeg.querySelectorAll('.nt-priority-seg');
      for (var si = 0; si < allSegs.length; si++) allSegs[si].classList.remove('active');
      seg.classList.add('active');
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
  if (!slotEl) return;
  // Unregister any open emoji-popover document listeners before clearing.
  if (typeof slotEl._ntCloseEmojiPop === 'function') {
    try { slotEl._ntCloseEmojiPop(); } catch (_) {}
    slotEl._ntCloseEmojiPop = null;
  }
  slotEl.innerHTML = '';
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

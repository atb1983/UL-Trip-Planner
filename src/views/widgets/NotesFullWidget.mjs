/**
 * NotesFullWidget.mjs — inspector My Notes panel.
 * ===============================================
 * Full inspector version of NotesWidget. Shows EVERY saved note with its
 * date (newest first) and the same add / check-off / remove / reset
 * interactions, sharing the `td_notes` persistence so the canvas widget
 * and this panel always agree.
 *
 * v2 reskin (proposal/my-notes-v2-mockup.html): the panel head carries an
 * icon box + "N · M open" mono badge; the body leads with a filter bar
 * (All / Open / Done / High chips + a search input) then the aligned add
 * row, two-line note rows (text over a mono meta line with date + priority
 * badge), a hover-reveal delete button, an icon + title + desc empty state,
 * and a footer with progress + "N open · M total · saved with account"
 * count + reset.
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

  function _noteEmojiIcon(emojiChar) {
    var em = emojiChar || NOTES_EMOJI[0];
    var key = '';
    if (em === '📌') key = 'svgPin';
    else if (em === '✅') key = 'svgCheck';
    else if (em === '⚠️') key = 'svgAlert';
    else if (em === '🔥') key = 'svgFlame';
    else if (em === '💧') key = 'svgCloudRain';
    else if (em === '🎒') {
      var backpackSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6.5a3 3 0 0 1 6 0V8H9V6.5z"></path><path d="M6 8h12v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8z"></path><path d="M9 12h6"></path><path d="M10 12v2"></path></svg>';
      return backpackSvg + '<span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">' + _esc(em) + '</span>';
    }
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    var svg = (key && icons[key]) ? icons[key] : '';
    if (!svg) return _esc(em);
    return svg + '<span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">' + _esc(em) + '</span>';
  }

  var FILTERS = [
    { id: 'all', key: 'widget.notes.filterAll', fallback: 'All' },
    { id: 'open', key: 'widget.notes.filterOpen', fallback: 'Open' },
    { id: 'done', key: 'widget.notes.filterDone', fallback: 'Done' },
    { id: 'high', key: 'widget.notes.filterHigh', fallback: 'High' }
  ];

  var FULL_CSS = ''
    + '.at-insp-notes{display:flex;flex-direction:column;gap:10px}'
    // Panel head — icon box + title + "N · M open" mono badge.
    + '.at-insp-notes .at-insp-panel-head{display:flex;align-items:center;gap:10px;justify-content:flex-start;margin-bottom:12px}'
    + '.at-insp-notes .at-insp-panel-icon{width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);font-size:16px;line-height:1;flex-shrink:0}'
    + '.at-insp-notes .at-insp-panel-title{flex:1;font-family:var(--font-display,"Sora",sans-serif);font-weight:700;font-size:14px;letter-spacing:-0.01em;text-transform:none;color:var(--text-primary,#f8fafc)}'
    + '.at-insp-notes .at-insp-panel-badge{font-size:11px;font-weight:700;color:var(--text-accent,#22d3ee);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);padding:3px 10px;border-radius:999px;font-family:var(--font-mono,monospace);letter-spacing:-0.01em;white-space:nowrap}'
    // Filter bar — chips + search.
    + '.nt-filter-bar{display:flex;gap:6px;align-items:center;flex-wrap:wrap}'
    // Legacy `button` reset (AGENTS.md §5): chips must stay inline-flex and
    // fit their content — a stray width:100%/margin rule must not stack them.
    + '.nt-filter-chip{flex:0 0 auto;width:auto;max-width:100%;margin:0;box-sizing:border-box;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));background:transparent;color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;font-family:inherit;letter-spacing:0.01em}'
    + '.nt-filter-chip:hover{border-color:rgba(255,255,255,0.2);color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.04)}'
    + '.nt-filter-chip.active{background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.3);color:var(--text-accent,#22d3ee)}'
    + '.nt-search{flex:1;min-width:120px;width:auto;height:30px;margin:0;padding:0 10px 0 30px;font-size:12px;font-family:inherit;font-weight:500;color:var(--text-primary,#f8fafc);background:rgba(15,23,42,0.6);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:8px;transition:border-color 0.15s ease;background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'14\' height=\'14\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%2364748b\' stroke-width=\'2\'%3E%3Ccircle cx=\'11\' cy=\'11\' r=\'7\'/%3E%3Cline x1=\'21\' y1=\'21\' x2=\'16.65\' y2=\'16.65\'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:9px center}'
    + '.nt-search::placeholder{color:var(--text-tertiary,#64748b);font-weight:500}'
    + '.nt-search:focus{outline:none;border-color:var(--accent,#06b6d4);box-shadow:0 0 0 2px rgba(6,182,212,0.12)}'
    // Add area — one aligned row: emoji popover button + input + priority + Add.
    + '.at-insp-notes .nt-add{display:flex;flex-direction:column;gap:6px}'
    + '.at-insp-notes .nt-add-row{display:flex;gap:6px;align-items:center;height:36px}'
    + '.at-insp-notes .nt-add-row>*{height:36px;min-height:36px;box-sizing:border-box}'
    + '.at-insp-notes .nt-emoji-wrap{position:relative;flex-shrink:0}'
    + '.at-insp-notes .nt-emoji-btn{width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border-radius:9px;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));background:rgba(15,23,42,0.6);font-size:16px;line-height:1;cursor:pointer;padding:0;transition:border-color 0.15s ease,background 0.15s ease;flex-shrink:0;position:relative}'
    + '.at-insp-notes .nt-emoji-btn:hover{border-color:rgba(255,255,255,0.25);background:rgba(255,255,255,0.08)}'
    + '.at-insp-notes .nt-emoji-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
    + '.at-insp-notes .nt-emoji-btn[aria-expanded="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18)}'
    + '.at-insp-notes .nt-emoji-pop{position:absolute;top:calc(100% + 6px);left:0;z-index:70;display:none;min-width:148px;padding:8px;border-radius:10px;background:var(--surface-2,#0f1624);border:1px solid var(--border-subtle,rgba(255,255,255,0.14));box-shadow:0 12px 32px rgba(0,0,0,0.5)}'
    + '.at-insp-notes .nt-emoji-pop.open{display:block}'
    + '.at-insp-notes .nt-emoji-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}'
    + '.at-insp-notes .nt-emoji-opt{width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;border:1px solid transparent;background:transparent;font-size:17px;line-height:1;cursor:pointer;padding:0;transition:background 0.15s ease,border-color 0.15s ease;color:var(--text-secondary,#94a3b8);position:relative}'
    + '.at-insp-notes .nt-emoji-opt svg,.at-insp-notes .nt-emoji-btn svg{width:18px;height:18px;display:block}'
    + '.at-insp-notes .nt-emoji svg{width:16px;height:16px;display:block}'
    + '.at-insp-notes .nt-emoji-opt:hover{background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.12);color:var(--text-primary,#f8fafc)}'
    + '.at-insp-notes .nt-emoji-opt[aria-pressed="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18);color:var(--accent-cyan,#22d3ee)}'
    + '.at-insp-notes .nt-emoji-opt:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
    + '.at-insp-notes .nt-input{flex:1;min-width:0;height:36px;padding:0 12px;font-size:13px;font-weight:500;color:var(--text-primary,#f8fafc);background:rgba(15,23,42,0.6);border:1px solid var(--border-subtle,rgba(255,255,255,0.12));border-radius:8px;transition:border-color 0.15s ease,box-shadow 0.15s ease}'
    + '.at-insp-notes .nt-add-btn{flex-shrink:0;width:auto;max-width:100%;margin:0}'
    + '.at-insp-notes .nt-input:focus{outline:none;border-color:var(--accent,#06b6d4);box-shadow:0 0 0 3px rgba(6,182,212,0.12)}'
    + '.at-insp-notes .nt-input::placeholder{color:var(--text-tertiary,#64748b);font-weight:500}'
    // Priority group inside the popover (user request): labeled section
    // under the emoji grid; segments share the popover width.
    + '.at-insp-notes .nt-pop-priority{margin-top:8px;padding-top:8px;border-top:1px solid var(--border-subtle,rgba(255,255,255,0.1))}'
    + '.at-insp-notes .nt-pop-priority-label{display:block;margin-bottom:6px;font-size:8.5px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.at-insp-notes .nt-priority-segmented{display:flex;width:100%;height:34px;border-radius:8px;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));background:rgba(15,23,42,0.6);overflow:hidden;flex-shrink:0}'
    + '.at-insp-notes .nt-priority-seg{flex:1;min-width:0;height:100%;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;cursor:pointer;font-size:13px;transition:all 0.12s ease;position:relative}'
    + '.at-insp-notes .nt-priority-seg:hover{background:rgba(255,255,255,0.05)}'
    + '.at-insp-notes .nt-priority-seg.active[data-priority="high"]{background:rgba(239,68,68,0.14);color:var(--critical,#ef4444)}'
    + '.at-insp-notes .nt-priority-seg.active[data-priority="medium"]{background:rgba(245,158,11,0.14);color:var(--warning,#f59e0b)}'
    + '.at-insp-notes .nt-priority-seg.active[data-priority="low"]{background:rgba(16,185,129,0.14);color:var(--success,#10b981)}'
    + '.at-insp-notes .nt-priority-seg:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;z-index:1}'
    // Note list — two-line rows: text over a mono meta line (date + priority).
    + '.at-insp-notes .nt-list{display:flex;flex-direction:column;gap:5px;max-height:46vh;overflow-y:auto;padding-right:2px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.08) transparent}'
    + '.at-insp-notes .nt-list::-webkit-scrollbar{width:4px}'
    + '.at-insp-notes .nt-list::-webkit-scrollbar-track{background:transparent}'
    + '.at-insp-notes .nt-list::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.08);border-radius:999px}'
    + '.at-insp-notes .nt-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:9px;border:1px solid var(--border-subtle,rgba(255,255,255,0.08));background:rgba(255,255,255,0.015);transition:border-color 0.15s ease,opacity 0.15s ease;cursor:pointer;min-height:36px}'
    + '.at-insp-notes .nt-row:hover{border-color:rgba(255,255,255,0.18);background:rgba(255,255,255,0.03)}'
    + '.at-insp-notes .nt-row.done{opacity:0.5}'
    + '.at-insp-notes .nt-check{width:18px;height:18px;flex-shrink:0;accent-color:var(--accent,#06b6d4);cursor:pointer;margin-top:1px;border-radius:5px}'
    + '.at-insp-notes .nt-emoji{font-size:15px;line-height:1;flex-shrink:0;margin-top:1px;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4))}'
    + '.at-insp-notes .nt-content{flex:1;min-width:0;overflow:hidden}'
    + '.at-insp-notes .nt-text{display:block;font-size:13px;font-weight:600;line-height:1.4;color:var(--text-primary,#f8fafc);word-break:break-word;overflow-wrap:anywhere;transition:all 0.2s ease}'
    + '.at-insp-notes .nt-row.done .nt-text{text-decoration:line-through;color:var(--text-tertiary,#64748b)}'
    + '.at-insp-notes .nt-meta{display:flex;align-items:center;gap:8px;margin-top:3px;font-size:10.5px;font-weight:600;color:var(--text-tertiary,#64748b);font-family:var(--font-mono,monospace);letter-spacing:0.01em}'
    + '.at-insp-notes .nt-row.done .nt-meta{opacity:0.5}'
    + '.at-insp-notes .nt-when{white-space:nowrap}'
    + '.at-insp-notes .nt-priority-badge{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;padding:2px 7px;border-radius:4px;line-height:1.3}'
    + '.at-insp-notes .nt-priority-badge.high{color:var(--critical,#ef4444);background:rgba(239,68,68,0.12)}'
    + '.at-insp-notes .nt-priority-badge.medium{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12)}'
    + '.at-insp-notes .nt-priority-badge.low{color:var(--success,#10b981);background:rgba(16,185,129,0.12)}'
    + '.at-insp-notes .nt-del{width:26px;height:26px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;border:none;background:transparent;border-radius:6px;color:var(--text-tertiary,#64748b);font-size:16px;line-height:1;cursor:pointer;padding:0;opacity:0;transition:all 0.15s ease}'
    + '.at-insp-notes .nt-row:hover .nt-del{opacity:1}'
    + '.at-insp-notes .nt-del:hover{color:var(--critical,#f87171);background:rgba(248,113,113,0.12)}'
    + '.at-insp-notes .nt-del:focus-visible{opacity:1;outline:2px solid var(--critical,#f87171);outline-offset:1px}'
    // Empty state — icon + title + desc.
    + '.at-insp-notes .nt-empty{text-align:center;padding:14px 6px 8px}'
    + '.at-insp-notes .nt-empty-ic{font-size:24px;margin-bottom:6px;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.5));display:block}'
    + '.at-insp-notes .nt-empty-title{font-size:13px;font-weight:700;color:var(--text-secondary,#94a3b8);margin-bottom:4px}'
    + '.at-insp-notes .nt-empty-desc{font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5;max-width:240px;margin:0 auto}'
    // Footer — progress + count + reset.
    + '.at-insp-notes .nt-foot{display:flex;align-items:center;gap:10px}'
    // Legacy `button` reset: the Reset action fits its content (the count
    // already carries margin-left:auto, so the pair stays right-aligned).
    + '.at-insp-notes [data-nt-reset]{flex-shrink:0;width:auto;max-width:100%;margin:0}'
    + '.at-insp-notes .nt-foot-progress{display:flex;align-items:center;gap:6px;flex:1;max-width:160px}'
    + '.at-insp-notes .nt-progress-bar{flex:1;height:3px;background:rgba(255,255,255,0.06);border-radius:999px;overflow:hidden;min-width:40px}'
    + '.at-insp-notes .nt-progress-fill{height:100%;background:linear-gradient(90deg,var(--accent,#06b6d4),var(--text-accent,#22d3ee));border-radius:999px;transition:width 0.4s cubic-bezier(0.4,0,0.2,1)}'
    + '.at-insp-notes .nt-progress-text{font-size:10px;font-weight:700;color:var(--text-accent,#22d3ee);font-family:var(--font-mono,monospace);min-width:28px;text-align:right}'
    + '.at-insp-notes .nt-count{font-size:10.5px;font-weight:700;color:var(--text-tertiary,#64748b);font-family:var(--font-mono,monospace);letter-spacing:0.02em;margin-left:auto;white-space:nowrap}';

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

  // ── Persistence (canonical adapter with legacy flat-key fallback) ──────

  function _readNotes() {
    try {
      var arr = null;
      if (typeof window !== 'undefined' && window.TripDialedStorage &&
          typeof window.TripDialedStorage.get === 'function') {
        var v = window.TripDialedStorage.get(NOTES_STORAGE_KEY, []);
        if (Array.isArray(v)) arr = v;
      }
      if (!arr && typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(NOTES_STORAGE_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) arr = parsed;
        }
      }
      if (!Array.isArray(arr)) return [];
      var changed = false;
      for (var i = 0; i < arr.length; i++) {
        var n = arr[i];
        if (!n || typeof n !== 'object') continue;
        if (n.id == null || String(n.id) === '') {
          n.id = 'nt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + i;
          changed = true;
        }
        if (!n.createdAt) { n.createdAt = new Date().toISOString(); changed = true; }
        if (!n.emoji) { n.emoji = NOTES_EMOJI[0]; changed = true; }
        if (typeof n.text !== 'string') { n.text = String(n.text == null ? '' : n.text); changed = true; }
      }
      if (changed) _writeNotes(arr);
      return arr;
    } catch (_) { /* private mode / quota */ }
    return [];
  }

  function _writeNotes(notes) {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage &&
          typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(NOTES_STORAGE_KEY, notes, { migrate: true });
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          try { window.dispatchEvent(new CustomEvent('notes:changed', { detail: { notes: notes } })); } catch (_) {}
        }
        return;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          try { window.dispatchEvent(new CustomEvent('notes:changed', { detail: { notes: notes } })); } catch (_) {}
        }
      }
    } catch (_) { /* private mode / quota */ }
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

  function _openCount(notes) {
    var n = 0;
    for (var i = 0; i < notes.length; i++) { if (!notes[i].done) n++; }
    return n;
  }

  function _pad(n) { return String(n).padStart(2, '0'); }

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

  // Accent-/case-insensitive search (user request 2026-11-30), through the app's
  // ONE fold; the inline copy covers a mount without the shell bridge.
  function _foldSearch(value) {
    var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
    if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
    var s = String(value == null ? '' : value);
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
    return s.toLowerCase().trim();
  }

  function _matches(n, filter, query) {
    if (filter === 'open' && n.done) return false;
    if (filter === 'done' && !n.done) return false;
    if (filter === 'high' && n.priority !== 'high') return false;
    var q = _foldSearch(query);
    if (q && _foldSearch(n.text || '').indexOf(q) === -1) return false;
    return true;
  }

  function _renderEmpty(hasNotes) {
    var title = hasNotes
      ? _t('widget.notes.noMatchTitle', 'No notes match')
      : _t('widget.notes.emptyTitle', 'No notes yet');
    var desc = hasNotes
      ? _t('widget.notes.noMatchDesc', 'Try a different filter or add a new note above.')
      : _t('widget.notes.emptyDesc', 'Add reminders or to-dos for this trip above.');
    return '<div class="nt-empty">'
      + '<span class="nt-empty-ic" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="4" width="16" height="16" rx="2"></rect><path d="M8 9h8"></path><path d="M8 13h8"></path><path d="M8 17h5"></path></svg></span>'
      + '<div class="nt-empty-title">' + _esc(title) + '</div>'
      + '<div class="nt-empty-desc">' + _esc(desc) + '</div>'
      + '</div>';
  }

  function _rowHtml(n) {
    var pri = n.priority === 'high' ? 'high' : (n.priority === 'low' ? 'low' : 'medium');
    var priLabel = pri === 'high' ? 'HIGH' : (pri === 'low' ? 'LOW' : 'MED');
    return '<div class="nt-row' + (n.done ? ' done' : '') + '" data-nt-id="' + _esc(n.id) + '">'
      + '<input type="checkbox" class="nt-check" data-nt-toggle="' + _esc(n.id) + '"' + (n.done ? ' checked' : '') + ' aria-label="' + _esc(_t('widget.notes.doneAria', 'Mark as done')) + '">'
      + '<span class="nt-emoji" aria-hidden="true">' + _noteEmojiIcon(n.emoji || NOTES_EMOJI[0]) + '</span>'
      + '<span class="nt-content">'
      + '<span class="nt-text">' + _esc(n.text) + '</span>'
      + '<span class="nt-meta">'
      + '<span class="nt-when">' + _esc(_formatWhen(n.createdAt)) + '</span>'
      + '<span class="nt-priority-badge ' + pri + '">' + priLabel + '</span>'
      + '</span>'
      + '</span>'
      + '<button type="button" class="nt-del" data-nt-del="' + _esc(n.id) + '" aria-label="' + _esc(_t('widget.notes.removeAria', 'Remove note')) + '" title="' + _esc(_t('widget.notes.removeAria', 'Remove note')) + '">×</button>'
      + '</div>';
  }

  // Filter state lives on the slot so re-renders (add / toggle / remove)
  // preserve the user's active filter + search query.
  function _getState(slotEl) {
    if (!slotEl) return { filter: 'all', query: '' };
    if (!slotEl._ntFullState) slotEl._ntFullState = { filter: 'all', query: '' };
    return slotEl._ntFullState;
  }

  function _updateStats(slotEl, notes) {
    var badgeEl = slotEl.querySelector('[data-bind="at-insp-notes-badge"]');
    if (badgeEl) badgeEl.textContent = String(notes.length) + ' · ' + _openCount(notes) + ' ' + _t('widget.notes.open', 'open');
    var countEl = slotEl.querySelector('.nt-count');
    if (countEl) {
      // User request: the footer count is "N open · M total" — the
      // "saved with account" suffix was dropped (noise, notes are not
      // synced per-account in the UI).
      countEl.textContent = _openCount(notes) + ' ' + _t('widget.notes.open', 'open')
        + ' · ' + notes.length + ' ' + _t('widget.notes.total', 'total');
    }
    var open = _openCount(notes);
    var total = notes.length;
    // Progress = share of COMPLETED notes (user request: checking off the
    // last note must read 100%, not 0% — open/total was inverted).
    var pct = total ? Math.round(((total - open) / total) * 100) : 0;
    var progressFill = slotEl.querySelector('#at-insp-notes-progress');
    var progressText = slotEl.querySelector('#at-insp-notes-progress-text');
    if (progressFill) progressFill.style.width = pct + '%';
    if (progressText) progressText.textContent = pct + '%';
  }

  // Re-render only the note list + footer stats (used by filter chips and
  // the search box so typing keeps focus). The body's other static chrome
  // (filter bar, add row, footer) stays untouched.
  function _renderList(slotEl, props, notes) {
    var listEl = slotEl.querySelector('#at-insp-notes-list');
    if (!listEl) return;
    var st = _getState(slotEl);
    var sorted = notes.slice().sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    var query = String(st.query || '').trim().toLowerCase();
    var filtered = sorted.filter(function (n) { return _matches(n, st.filter, query); });
    listEl.innerHTML = filtered.length
      ? filtered.map(_rowHtml).join('')
      : _renderEmpty(notes.length > 0);
    _updateStats(slotEl, notes);
  }

  function _renderBody(slotEl, props, notes) {
    // A previous render (or mount) may have left a document-level popover
    // closer registered — clear it before re-rendering so the old listeners
    // can never leak into the fresh body.
    if (typeof slotEl._ntCloseEmojiPop === 'function') {
      try { slotEl._ntCloseEmojiPop(); } catch (_) {}
      slotEl._ntCloseEmojiPop = null;
    }
    var bodyEl = slotEl.querySelector('#at-insp-notes-body');
    if (!bodyEl) return;
    var titleEl = slotEl.querySelector('#at-insp-notes-title');
    if (titleEl) titleEl.textContent = _t('widget.title.notes', 'My Notes');
    var st = _getState(slotEl);

    // Filter bar — All / Open / Done / High chips + search input.
    var chips = '';
    for (var c = 0; c < FILTERS.length; c++) {
      var f = FILTERS[c];
      chips += '<button type="button" class="nt-filter-chip' + (st.filter === f.id ? ' active' : '') + '" data-nt-filter="' + f.id + '"' + (st.filter === f.id ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + _esc(_t(f.key, f.fallback)) + '</button>';
    }

    var opts = '';
    for (var e = 0; e < NOTES_EMOJI.length; e++) {
      var em = NOTES_EMOJI[e];
      opts += '<button type="button" class="nt-emoji-opt" data-nt-emoji="' + _esc(em) + '"' + (e === 0 ? ' aria-pressed="true"' : '') + ' aria-label="' + _esc(em) + '">' + _noteEmojiIcon(em) + '</button>';
    }
    var emojiPick = _esc(_t('widget.notes.emojiPick', 'Pick an emoji'));
    var searchVal = _esc(String(st.query || ''));

    // Newest first for the dated full listing (filter applied live).
    var sorted = notes.slice().sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    var query = String(st.query || '').trim().toLowerCase();
    var filtered = sorted.filter(function (n) { return _matches(n, st.filter, query); });

    var priorityAria = _esc(_t('widget.notes.priorityAria', 'Note priority'));
    var html = ''
      + '<div class="nt-filter-bar" id="at-insp-notes-filter-bar">'
      + chips
      + '<input type="text" class="nt-search" id="at-insp-notes-search" placeholder="' + _esc(_t('widget.notes.search', 'Search notes…')) + '" value="' + searchVal + '" aria-label="' + _esc(_t('widget.notes.search', 'Search notes…')) + '">'
      + '</div>'
      + '<div class="nt-add">'
      + '<div class="nt-add-row">'
      + '<span class="nt-emoji-wrap">'
      + '<button type="button" class="nt-emoji-btn" data-nt-emoji-btn aria-haspopup="listbox" aria-expanded="false" aria-label="' + emojiPick + '">' + _noteEmojiIcon(NOTES_EMOJI[0]) + '</button>'
      + '<div class="nt-emoji-pop" data-nt-emoji-pop role="listbox" aria-label="' + emojiPick + '">'
      + '<div class="nt-emoji-grid">' + opts + '</div>'
      // Priority group (user request): moved into the emoji popover so the
      // compose row is emoji + input + Add; pick emoji AND priority in one
      // popover session (clicks inside keep it open).
      + '<div class="nt-pop-priority">'
      + '<span class="nt-pop-priority-label">' + _esc(_t('widget.notes.priority', 'Priority')) + '</span>'
      + '<div class="nt-priority-segmented" id="at-insp-notes-priority" role="group" aria-label="' + priorityAria + '">'
      + '<button type="button" class="nt-priority-seg active" data-priority="high" title="High">🔴</button>'
      + '<button type="button" class="nt-priority-seg" data-priority="medium" title="Medium">🟡</button>'
      + '<button type="button" class="nt-priority-seg" data-priority="low" title="Low">🟢</button>'
      + '</div>'
      + '</div>'
      + '</div>'
      + '</span>'
      + '<input type="text" class="nt-input" id="at-insp-notes-input" maxlength="140" placeholder="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '" aria-label="' + _esc(_t('widget.notes.placeholder', 'Add a note…')) + '">'
      + '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm nt-add-btn" data-nt-add>+ ' + _esc(_t('widget.notes.add', 'Add')) + '</button>'
      + '</div>'
      + '</div>'
      + (filtered.length
          ? '<div class="nt-list" id="at-insp-notes-list">' + filtered.map(_rowHtml).join('') + '</div>'
          : '<div class="nt-list" id="at-insp-notes-list">' + _renderEmpty(notes.length > 0) + '</div>')
      + '<div class="nt-foot">'
      + '<div class="nt-foot-progress">'
      + '<div class="nt-progress-bar"><div class="nt-progress-fill" id="at-insp-notes-progress" style="width:0%"></div></div>'
      + '<span class="nt-progress-text" id="at-insp-notes-progress-text">0%</span>'
      + '</div>'
      + '<span class="nt-count"></span>'
      + '<button type="button" class="ul-cta ul-cta--ghost ul-cta--sm" data-nt-reset>↺ ' + _esc(_t('widget.notes.reset', 'Reset')) + '</button>'
      + '</div>';

    bodyEl.innerHTML = html;
    _updateStats(slotEl, notes);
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
    var st = _getState(slotEl);

    // Emoji picker: one button opens a small popover with the choices; the
    // selected emoji feeds the next note. Escape / outside-click / a choice
    // close it; the closer is stored on the panel slot so re-renders and
    // unmounts always unregister the document listeners.
    var emojiBtn = slotEl.querySelector('.nt-emoji-btn');
    var emojiPop = slotEl.querySelector('.nt-emoji-pop');
    var emojiPickLabel = _t('widget.notes.emojiPick', 'Pick an emoji');

    function closeEmojiPop() {
      if (!emojiPop) return;
      if (emojiPop.classList && typeof emojiPop.classList.remove === 'function') {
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
    // Outside-click closer — clicks INSIDE the popover (the priority group
    // lives there now) keep it open; emoji selection closes explicitly in
    // its own delegated handler below.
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
        var opt = (t && t.closest) ? t.closest('.nt-emoji-opt') : null;
        if ((!opt || !opt.getAttribute || !opt.getAttribute('data-nt-emoji')) && t && t.getAttribute && t.getAttribute('data-nt-emoji')) {
          opt = t;
        }
        if (!opt || !opt.getAttribute || !opt.getAttribute('data-nt-emoji')) return;
        var chosen = opt.getAttribute('data-nt-emoji');
        state.emoji = chosen || NOTES_EMOJI[0];
        if (emojiBtn) {
          emojiBtn.innerHTML = _noteEmojiIcon(state.emoji);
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

    // Priority segmented control (lives inside the emoji popover): clicking
    // a segment sets the pending priority for the next note. The popover
    // stays open — the user picks emoji AND priority in one session, then
    // outside-click/Escape dismisses.
    var prioritySeg = slotEl.querySelector('#at-insp-notes-priority');
    if (prioritySeg && typeof prioritySeg.addEventListener === 'function') {
      prioritySeg.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var seg = ev.target.closest && ev.target.closest('.nt-priority-seg');
        if (!seg) return;
        var allSegs = prioritySeg.querySelectorAll('.nt-priority-seg');
        for (var si = 0; si < allSegs.length; si++) allSegs[si].classList.remove('active');
        seg.classList.add('active');
      });
    }

    // Filter chips — set the active filter, repaint chips, re-render list.
    var filterBar = slotEl.querySelector('#at-insp-notes-filter-bar');
    if (filterBar && typeof filterBar.addEventListener === 'function') {
      filterBar.addEventListener('click', function (ev) {
        var t = ev && ev.target;
        var chip = t && typeof t.getAttribute === 'function' ? t : null;
        if (!chip || !chip.getAttribute('data-nt-filter')) return;
        st.filter = chip.getAttribute('data-nt-filter');
        var all = filterBar.querySelectorAll('.nt-filter-chip');
        for (var ci = 0; ci < all.length; ci++) {
          var on = all[ci].getAttribute('data-nt-filter') === st.filter;
          all[ci].classList.toggle('active', on);
          all[ci].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        _renderList(slotEl, props, notes);
      });
    }

    // Search — live filter without losing focus.
    var searchEl = slotEl.querySelector('#at-insp-notes-search');
    if (searchEl && typeof searchEl.addEventListener === 'function') {
      searchEl.addEventListener('input', function () {
        st.query = searchEl.value || '';
        _renderList(slotEl, props, notes);
      });
    }

    var input = slotEl.querySelector('#at-insp-notes-input');
    var addNote = function () {
      var text = input ? input.value : '';
      if (!text || !String(text).trim()) {
        if (input) input.focus();
        return;
      }
      var prioritySeg = slotEl.querySelector('#at-insp-notes-priority');
      var activePri = prioritySeg ? prioritySeg.querySelector('.nt-priority-seg.active') : null;
      var priority = activePri ? activePri.getAttribute('data-priority') : 'medium';
      notes.push(_newNote(state.emoji, text, priority));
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

    // Priority segmented control.
    var prioritySeg = slotEl.querySelector('#at-insp-notes-priority');
    if (prioritySeg) {
      prioritySeg.addEventListener('click', function (ev) {
        var seg = ev.target.closest && ev.target.closest('.nt-priority-seg');
        if (!seg) return;
        var allSegs = prioritySeg.querySelectorAll('.nt-priority-seg');
        for (var si = 0; si < allSegs.length; si++) allSegs[si].classList.remove('active');
        seg.classList.add('active');
      });
    }

    var listEl = slotEl.querySelector('#at-insp-notes-list');
    if (listEl) {
      listEl.addEventListener('click', function (ev) {
        var t = ev.target;
        var toggleEl = (t && t.closest) ? t.closest('[data-nt-toggle]') : null;
        var toggleId = toggleEl && toggleEl.getAttribute ? toggleEl.getAttribute('data-nt-toggle') : (t && t.getAttribute && t.getAttribute('data-nt-toggle'));
        if (toggleId != null && toggleId !== '') {
          for (var i = 0; i < notes.length; i++) {
            if (String(notes[i].id) === String(toggleId)) { notes[i].done = !notes[i].done; break; }
          }
          _writeNotes(notes);
          _renderBody(slotEl, props, notes);
          return;
        }
        var delEl = (t && t.closest) ? t.closest('[data-nt-del]') : null;
        var delId = delEl && delEl.getAttribute ? delEl.getAttribute('data-nt-del') : (t && t.getAttribute && t.getAttribute('data-nt-del'));
        if (delId != null) {
          var next = notes.filter(function (n) { return String(n.id) !== String(delId); });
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
    if (slotEl._ntFullState) { /* keep filter/search across remounts within the same slot */ }
    slotEl.innerHTML = TEMPLATE;
    var notes = props.notes ? JSON.parse(JSON.stringify(props.notes)) : _readNotes();
    _renderBody(slotEl, props, notes);
  }

  function unmountNotesFull(slotEl) {
    if (!slotEl) return;
    // Unregister any open emoji-popover document listeners before clearing.
    if (typeof slotEl._ntCloseEmojiPop === 'function') {
      try { slotEl._ntCloseEmojiPop(); } catch (_) {}
      slotEl._ntCloseEmojiPop = null;
    }
    slotEl.innerHTML = '';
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

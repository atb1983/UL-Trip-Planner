/**
 * JournalFullWidget.mjs — Enhanced Journal panel for the active trip inspector.
 * ==============================================================================
 *
 * Expanded version of the quick-add note widget with:
 *   - Quick Note card (mood selector + text input)
 *   - Today's Notes timeline
 *   - Previous Day entries
 *   - Scrollable entry list with mood indicators
 *
 * Data sources:
 *   - Journal notes:  window.atReadJournalNotes() -> array of { text, createdAt, mood }
 *   - Persistence:    window.atWriteJournalNotes(array)
 *   - Trip draft:     window.atReadTripDraft()
 *
 * Mount contract:
 *   window.mountJournalFull(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   window.unmountJournalFull(slotEl) -> clears slot
 */

  'use strict';

  // ── Helpers ──────────────────────────────────────────────────────────────

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _getNotes() {
    try {
      if (typeof window !== 'undefined' && window.atReadJournalNotes) {
        var notes = window.atReadJournalNotes();
        return Array.isArray(notes) ? notes : [];
      }
    } catch (_) {}
    return [];
  }

  function _saveNotes(notes) {
    try {
      if (typeof window !== 'undefined' && window.atWriteJournalNotes) {
        window.atWriteJournalNotes(notes);
      }
    } catch (_) {}
  }

  function _formatTime(iso) {
    try {
      if (typeof window !== 'undefined' && window.atFormatJournalTime) {
        return window.atFormatJournalTime(iso);
      }
    } catch (_) {}
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var h = d.getHours();
    var m = d.getMinutes();
    var ampm = h >= 12 ? 'PM' : 'AM';
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    return h + ':' + String(m).padStart(2, '0') + ' ' + ampm;
  }

  function _isToday(iso) {
    if (!iso) return false;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return false;
    var now = new Date();
    return d.getFullYear() === now.getFullYear() &&
           d.getMonth() === now.getMonth() &&
           d.getDate() === now.getDate();
  }

  function _isYesterday(iso) {
    if (!iso) return false;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return false;
    var yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return d.getFullYear() === yesterday.getFullYear() &&
           d.getMonth() === yesterday.getMonth() &&
           d.getDate() === yesterday.getDate();
  }

  // ── Inject CSS ───────────────────────────────────────────────────────────

  var _cssInjected = false;

  function _injectCSS() {
    if (_cssInjected) return;
    _cssInjected = true;
    var css =
      '.jf-panel { font-family:\'Inter\',-apple-system,BlinkMacSystemFont,sans-serif;color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;gap:10px;padding:12px; }' +
      '.jf-card { background:var(--glass-strong,rgba(7,10,19,0.75));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-lg,16px);padding:14px 16px;box-shadow:var(--shadow-card,0 8px 32px rgba(0,0,0,0.3));backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px); }' +
      '.jf-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:10px; }' +
      '.jf-head-l { display:flex;align-items:center;gap:8px; }' +
      '.jf-head-icon { font-size:16px; }' +
      '.jf-head-title { font-family:\'Outfit\',sans-serif;font-weight:800;font-size:11px;letter-spacing:1px;text-transform:uppercase; }' +
      '.jf-badge { font-size:8px;font-weight:800;padding:1px 5px;border-radius:3px;letter-spacing:0.4px; }' +
      '.jf-badge-green { background:rgba(16,185,129,0.12);color:var(--success,#10b981); }' +
      '.jf-badge-cyan { background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4); }' +
      '.jf-ic { background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.06);padding:3px 9px;border-radius:99px;font-size:9.5px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;font-family:inherit; }' +
      '.jf-ic:hover { color:var(--text-primary,#f8fafc);border-color:rgba(255,255,255,0.15);background:rgba(255,255,255,0.08); }' +
      '.jf-chip { display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:99px;font-size:8px;font-weight:700;letter-spacing:0.3px;border:1px solid rgba(255,255,255,0.06);background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8); }' +
      // Mood
      '.jf-mood { display:flex;gap:6px;margin-bottom:10px; }' +
      '.jf-mood-btn { width:32px;height:32px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.08);background:transparent;font-size:16px;cursor:pointer;transition:all 0.15s;display:flex;align-items:center;justify-content:center;padding:0;font-family:inherit; }' +
      '.jf-mood-btn:hover { border-color:rgba(255,255,255,0.2);background:rgba(255,255,255,0.04); }' +
      '.jf-mood-btn.active { border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.1);box-shadow:0 0 6px rgba(6,182,212,0.2); }' +
      // Input
      '.jf-input-row { display:flex;gap:6px;margin-bottom:4px; }' +
      '.jf-input { flex:1;padding:7px 10px;border-radius:var(--radius-sm,8px);border:1px solid rgba(255,255,255,0.08);background:rgba(0,0,0,0.2);color:var(--text-primary,#f8fafc);font-size:11px;font-family:inherit;outline:none; }' +
      '.jf-input::placeholder { color:var(--text-tertiary,#64748b); }' +
      '.jf-input:focus { border-color:var(--accent,#06b6d4); }' +
      '.jf-add-btn { padding:7px 12px;border-radius:var(--radius-sm,8px);border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;transition:all 0.15s;white-space:nowrap; }' +
      '.jf-add-btn:hover { background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.5); }' +
      // Entry
      '.jf-entry { padding:8px 10px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);margin-bottom:6px; }' +
      '.jf-entry:last-child { margin-bottom:0; }' +
      '.jf-entry-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:4px; }' +
      '.jf-entry-mood { font-size:12px; }' +
      '.jf-entry-time { font-size:8px;color:var(--text-tertiary,#64748b);font-weight:700;letter-spacing:0.3px; }' +
      '.jf-entry-text { font-size:11px;line-height:1.5;color:var(--text-secondary,#94a3b8); }' +
      '.jf-entry-text strong { color:var(--text-primary,#f8fafc); }' +
      '.jf-empty { font-size:11px;color:var(--text-tertiary,#64748b);padding:10px 0;text-align:center; }' +
      '.jf-empty strong { color:var(--text-secondary,#94a3b8); }' +
      // Trip Log (structured ratings)
      '.jf-log-fields { display:flex;flex-direction:column;gap:6px;margin-bottom:10px; }' +
      '.jf-log-row { display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 9px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px; }' +
      '.jf-log-label { font-size:8.5px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px; }' +
      '.jf-log-chips { display:inline-flex;gap:3px; }' +
      '.jf-rate-chip { width:22px;height:20px;padding:0;border-radius:5px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.03);color:var(--text-tertiary,#64748b);font-size:9px;font-weight:800;cursor:pointer;font-family:inherit;transition:all 0.12s; }' +
      '.jf-rate-chip:hover { border-color:rgba(255,255,255,0.2);color:var(--text-primary,#f8fafc); }' +
      '.jf-rate-chip.active { background:rgba(6,182,212,0.16);border-color:rgba(6,182,212,0.45);color:var(--accent,#06b6d4);box-shadow:0 0 6px rgba(6,182,212,0.2); }' +
      // Ratings strip inside timeline entries
      '.jf-ratings { display:flex;flex-wrap:wrap;gap:4px 9px;margin:5px 0 2px; }' +
      '.jf-rating { display:inline-flex;align-items:center;gap:4px;font-size:7.5px;font-weight:800;color:var(--text-tertiary,#64748b);letter-spacing:0.3px;text-transform:uppercase; }' +
      '.jf-rating-dots { display:inline-flex;gap:2px; }' +
      '.jf-rating-dots i { width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,0.15); }' +
      '.jf-rating-dots i.on { background:var(--accent,#06b6d4); }';

    var styleEl = document.createElement('style');
    styleEl.textContent = css;
    styleEl.setAttribute('data-jf-css', '');
    document.head.appendChild(styleEl);
  }

  // ── Build entries HTML ───────────────────────────────────────────────────

  var MOODS = ['🤩', '😊', '😐', '😴', '😤'];

  // Trip Log structured fields (mirrors JournalService's trip-log shape:
  // vibe, comfort, forecast accuracy, gear, terrain, navigation). Each
  // entry can carry an optional `ratings` object { key: 1..5 }.
  var LOG_FIELDS = [
    { key: 'vibe',     label: 'Vibe' },
    { key: 'comfort',  label: 'Comfort' },
    { key: 'forecast', label: 'Forecast' },
    { key: 'gear',     label: 'Gear' },
    { key: 'terrain',  label: 'Terrain' },
    { key: 'nav',      label: 'Nav' }
  ];

  function _ratingDots(v) {
    var s = '';
    for (var di = 0; di < 5; di++) {
      s += '<i' + (di < v ? ' class="on"' : '') + '></i>';
    }
    return s;
  }

  function _buildRatingsStrip(note) {
    if (!note || !note.ratings) return '';
    var out = '<div class="jf-ratings">';
    for (var i = 0; i < LOG_FIELDS.length; i++) {
      var f = LOG_FIELDS[i];
      var v = note.ratings[f.key];
      if (v >= 1 && v <= 5) {
        out += '<span class="jf-rating" title="' + f.label + ': ' + v + '/5">' +
          '<span>' + f.label + '</span><span class="jf-rating-dots">' + _ratingDots(v) + '</span></span>';
      }
    }
    out += '</div>';
    return out;
  }

  function _buildEntryHtml(note) {
    var mood = note.mood || '😊';
    return '<div class="jf-entry">' +
      '<div class="jf-entry-head">' +
        '<span class="jf-entry-mood">' + mood + '</span>' +
        '<span class="jf-entry-time">' + _esc(_formatTime(note.createdAt)) + '</span>' +
      '</div>' +
      _buildRatingsStrip(note) +
      '<div class="jf-entry-text">' + _esc(note.text || '') + '</div>' +
    '</div>';
  }

  function _buildLogRow(field) {
    var chips = '';
    for (var c = 1; c <= 5; c++) {
      chips += '<button type="button" class="jf-rate-chip" data-jf-rate="' + c + '" aria-pressed="false" role="radio" aria-checked="false" title="' + field.label + ' ' + c + '/5">' + c + '</button>';
    }
    return '<div class="jf-log-row" data-jf-field="' + field.key + '">' +
      '<span class="jf-log-label">' + field.label + '</span>' +
      '<span class="jf-log-chips" role="radiogroup" aria-label="' + field.label + '">' + chips + '</span>' +
    '</div>';
  }

  function _buildLogCardHtml() {
    var rows = '';
    for (var i = 0; i < LOG_FIELDS.length; i++) rows += _buildLogRow(LOG_FIELDS[i]);
    return '' +
      '<div class="jf-card" id="jf-log-card">' +
        '<div class="jf-head">' +
          '<div class="jf-head-l">' +
            '<span class="jf-head-icon">📊</span>' +
            '<span class="jf-head-title">Trip Log</span>' +
          '</div>' +
          '<span class="jf-chip">Rate your day</span>' +
        '</div>' +
        '<div class="jf-log-fields" id="jf-log-fields">' + rows + '</div>' +
        '<div class="jf-input-row">' +
          '<input type="text" class="jf-input" id="jf-log-note" placeholder="💬 Day note (optional)…" autocomplete="off">' +
          '<button type="button" class="jf-add-btn" id="jf-log-save">💾 Save log</button>' +
        '</div>' +
      '</div>';
  }

  function _buildEntriesHtml(notes, filterFn) {
    if (!notes || !notes.length) {
      return '<div class="jf-empty"><strong>No notes yet.</strong> Start journaling above!</div>';
    }
    var filtered = [];
    for (var i = 0; i < notes.length; i++) {
      if (!filterFn || filterFn(notes[i])) {
        filtered.push(notes[i]);
      }
    }
    if (!filtered.length) {
      return '<div class="jf-empty">No entries for this period.</div>';
    }
    // Sort newest first
    filtered.sort(function (a, b) {
      var da = new Date(a.createdAt || 0).getTime();
      var db = new Date(b.createdAt || 0).getTime();
      return db - da;
    });
    var html = '';
    for (var j = 0; j < filtered.length; j++) {
      html += _buildEntryHtml(filtered[j]);
    }
    return html;
  }

  function _getMoodFromState(state) {
    var saved = state && state._lastMood;
    for (var mi = 0; mi < MOODS.length; mi++) {
      if (MOODS[mi] === saved) return saved;
    }
    return '😊';
  }

  // ── Main mount ───────────────────────────────────────────────────────────

  function mountJournalFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    _injectCSS();

    var notes = _getNotes();
    var todayNotes = [];
    var yesterdayNotes = [];
    var olderNotes = [];

    for (var ni = 0; ni < notes.length; ni++) {
      var n = notes[ni];
      var iso = n.createdAt || '';
      if (_isToday(iso)) todayNotes.push(n);
      else if (_isYesterday(iso)) yesterdayNotes.push(n);
      else olderNotes.push(n);
    }

    // Count entries for badges
    var todayCount = todayNotes.length;
    var yesterdayCount = yesterdayNotes.length;
    var todayHtml = _buildEntriesHtml(todayNotes);
    var yesterdayHtml = _buildEntriesHtml(yesterdayNotes);
    var olderHtml = _buildEntriesHtml(olderNotes);

    var template =
      // ── Quick Note ─────────────────────────────────
      '<div class="jf-card">' +
        '<div class="jf-head">' +
          '<div class="jf-head-l">' +
            '<span class="jf-head-icon">📝</span>' +
            '<span class="jf-head-title">Quick Note</span>' +
          '</div>' +
          '<span class="jf-ic" data-bind="jf-source">local</span>' +
        '</div>' +

        '<div class="jf-mood" id="jf-mood-row" role="radiogroup" aria-label="Current mood">' +
          (function () {
            var mHtml = '';
            var activeMood = _getMoodFromState(notes.length ? notes : {});
            for (var mi = 0; mi < MOODS.length; mi++) {
              var isActive = MOODS[mi] === activeMood;
              mHtml += '<button type="button" class="jf-mood-btn' + (isActive ? ' active' : '') + '" role="radio" aria-checked="' + isActive + '" data-jf-mood="' + mi + '" title="' + MOODS[mi] + '">' + MOODS[mi] + '</button>';
            }
            return mHtml;
          })() +
        '</div>' +

        '<div class="jf-input-row">' +
          '<input type="text" class="jf-input" id="jf-note-input" placeholder="💭 Trip context, observations, route notes…" autocomplete="off">' +
          '<button type="button" class="jf-add-btn" id="jf-add-btn">📝 Add Note</button>' +
        '</div>' +
      '</div>' +

      // ── Trip Log (structured ratings) ──────────────
      _buildLogCardHtml() +

      // ── Today's Notes ──────────────────────────────
      '<div class="jf-card">' +
        '<div class="jf-head">' +
          '<div class="jf-head-l">' +
            '<span class="jf-head-icon">📋</span>' +
            '<span class="jf-head-title">Today\'s Notes</span>' +
            '<span class="jf-badge jf-badge-green">' + todayCount + ' entries</span>' +
          '</div>' +
          '<span class="jf-chip" style="border-color:rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">Today</span>' +
        '</div>' +
        '<div id="jf-today-entries">' + todayHtml + '</div>' +
      '</div>' +

      // ── Previous Day ───────────────────────────────
      (yesterdayCount > 0 || olderNotes.length > 0 ?
        '<div class="jf-card" id="jf-prev-card">' +
          '<div class="jf-head">' +
            '<div class="jf-head-l">' +
              '<span class="jf-head-icon">📖</span>' +
              '<span class="jf-head-title">Previous</span>' +
              '<span class="jf-badge">' + (yesterdayCount + olderNotes.length) + ' entries</span>' +
            '</div>' +
            (yesterdayCount > 0 && olderNotes.length === 0 ?
              '<span class="jf-ic">Yesterday</span>' : '') +
          '</div>' +
          '<div id="jf-prev-entries">' +
            (yesterdayCount > 0 ? yesterdayHtml : '') +
            (olderNotes.length > 0 ? olderHtml : '') +
          '</div>' +
        '</div>' : '');

    slotEl.innerHTML = '<div class="jf-panel" id="jf-panel">' + template + '</div>';

    // ── Wire events ──────────────────────────────────
    var panel = slotEl.querySelector('#jf-panel');
    if (!panel) return;

    // Quick add note
    var addBtn = panel.querySelector('#jf-add-btn');
    var input = panel.querySelector('#jf-note-input');
    var moodRow = panel.querySelector('#jf-mood-row');

    function getActiveMood() {
      var activeBtn = moodRow ? moodRow.querySelector('.jf-mood-btn.active') : null;
      if (activeBtn) {
        var idx = parseInt(activeBtn.getAttribute('data-jf-mood'), 10);
        return MOODS[idx] || '😊';
      }
      return '😊';
    }

    // ── Trip Log wiring ───────────────────────────────
    var logFields = panel.querySelector('#jf-log-fields');
    var logSave = panel.querySelector('#jf-log-save');
    var logNote = panel.querySelector('#jf-log-note');

    if (logFields) {
      // Rating chips: single-select within each row (radio semantics).
      logFields.addEventListener('click', function (e) {
        var chip = e.target && e.target.closest ? e.target.closest('.jf-rate-chip') : null;
        if (!chip) return;
        var row = chip.parentNode;
        var siblings = row.querySelectorAll('.jf-rate-chip');
        for (var si = 0; si < siblings.length; si++) {
          siblings[si].classList.remove('active');
          siblings[si].setAttribute('aria-checked', 'false');
          siblings[si].setAttribute('aria-pressed', 'false');
        }
        chip.classList.add('active');
        chip.setAttribute('aria-checked', 'true');
        chip.setAttribute('aria-pressed', 'true');
      });
    }

    if (logSave && logFields) {
      function saveLog() {
        var ratings = {};
        var rows = logFields.querySelectorAll('.jf-log-row');
        for (var ri = 0; ri < rows.length; ri++) {
          var activeChip = rows[ri].querySelector('.jf-rate-chip.active');
          if (activeChip) {
            var fieldKey = rows[ri].getAttribute('data-jf-field');
            ratings[fieldKey] = parseInt(activeChip.getAttribute('data-jf-rate'), 10) || 0;
          }
        }
        var hasAny = Object.keys(ratings).length > 0;
        var note = logNote ? logNote.value.trim() : '';
        if (!hasAny && !note) return;
        var allNotes = _getNotes();
        allNotes.push({
          text: note || 'Day log',
          createdAt: new Date().toISOString(),
          mood: getActiveMood(),
          log: true,
          ratings: hasAny ? ratings : null
        });
        _saveNotes(allNotes);
        slotEl.innerHTML = '';
        mountJournalFull(slotEl, props);
      }
      logSave.addEventListener('click', saveLog);
      if (logNote) {
        logNote.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            saveLog();
          }
        });
      }
    }

    function saveNote() {
      if (!input || !addBtn) return;
      var text = input.value.trim();
      if (!text) return;
      var allNotes = _getNotes();
      allNotes.push({
        text: text,
        createdAt: new Date().toISOString(),
        mood: getActiveMood()
      });
      _saveNotes(allNotes);

      // Re-render to update the timeline
      slotEl.innerHTML = '';
      mountJournalFull(slotEl, props);
    }

    if (addBtn && input) {
      addBtn.addEventListener('click', saveNote);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveNote();
        }
      });
    }

    // Mood toggle
    if (moodRow) {
      var moodBtns = moodRow.querySelectorAll('.jf-mood-btn');
      for (var mbi = 0; mbi < moodBtns.length; mbi++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var siblings = btn.parentNode.querySelectorAll('.jf-mood-btn');
            for (var si = 0; si < siblings.length; si++) {
              siblings[si].classList.remove('active');
              siblings[si].setAttribute('aria-checked', 'false');
            }
            btn.classList.add('active');
            btn.setAttribute('aria-checked', 'true');
          });
        })(moodBtns[mbi]);
      }
    }

    // Keyboard support
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        var moodTarget = e.target.closest('.jf-mood-btn');
        if (moodTarget) {
          e.preventDefault();
          moodTarget.click();
          return;
        }
      }
    });
  }

  function unmountJournalFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Register ─────────────────────────────────────────────────────────────

  if (typeof window !== 'undefined') {
    window.JournalFullTemplate = null;
    window.mountJournalFull = mountJournalFull;
    window.unmountJournalFull = unmountJournalFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('JournalFull', {
        mount: mountJournalFull,
        unmount: unmountJournalFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountJournalFull, unmountJournalFull };

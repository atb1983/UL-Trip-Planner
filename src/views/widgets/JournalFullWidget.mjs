/**
 * JournalFullWidget.mjs — Quick Add Note + Latest Note sidebar panel.
 * ========================================================================
 * Extracted from ActiveTripView.mjs AT_JOURNAL_SIDEBAR_TEMPLATE +
 * atWireJournalSidebar + atRenderLatestNote.
 *
 * Mount contract:
 *   window.mountJournalFull(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   window.unmountJournalFull(slotEl) -> clears slot
 *
 * Dependencies (window-level, shared with ActiveTripView):
 *   window.atReadJournalNotes() -> array of { text, createdAt }
 *   window.atWriteJournalNotes(array)
 *   window.atFormatJournalTime(iso) -> string
 *   window.globalQuickAddNote() for the Add Note button
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div data-panel-name="journal" id="at-insp-journal">' +
    '<div class="at-insp-journal-card" id="at-journal-input-card" role="region" aria-labelledby="at-journal-input-title">' +
      '<div class="at-insp-journal-head">' +
        '<div class="h">' +
          '<span class="emoji" aria-hidden="true">\uD83D\uDCD3</span>' +
          '<span class="title" id="at-journal-input-title">Quick Add Note</span>' +
        '</div>' +
        '<span class="ic" data-bind="at-journal-source">local</span>' +
      '</div>' +
      '<div class="at-insp-journal-mood" id="at-insp-mood-row" role="radiogroup" aria-label="Current mood">' +
        '<button class="at-insp-mood-btn" role="radio" aria-checked="false" data-mood="great" title="Great">\uD83E\uDD29</button>' +
        '<button class="at-insp-mood-btn active" role="radio" aria-checked="true" data-mood="good" title="Good">\uD83D\uDE0A</button>' +
        '<button class="at-insp-mood-btn" role="radio" aria-checked="false" data-mood="okay" title="Okay">\uD83D\uDE10</button>' +
        '<button class="at-insp-mood-btn" role="radio" aria-checked="false" data-mood="tired" title="Tired">\uD83D\uDE13</button>' +
      '</div>' +
      '<div class="at-insp-journal-input">' +
        '<input type="text" id="at-journal-input" aria-label="Trip journal note" ' +
          'placeholder="\uD83D\uDCAD Trip context, observations, route notes\u2026" />' +
        '<button type="button" id="at-journal-add">\uD83D\uDCD3 Add Note</button>' +
      '</div>' +
    '</div>' +
    '<div class="at-insp-journal-card" id="at-latest-note" role="region" aria-labelledby="at-latest-note-title">' +
      '<div class="at-insp-journal-head">' +
        '<div class="h">' +
          '<span class="emoji" aria-hidden="true">\uD83D\uDCDD</span>' +
          '<span class="title" id="at-latest-note-title">Latest Note</span>' +
        '</div>' +
        '<span class="ic" data-bind="at-latest-note-time">Today</span>' +
      '</div>' +
      '<div class="at-latest-note" data-bind="at-latest-note-body">' +
        '<div class="empty"><strong>No notes yet.</strong> Add your first observation from the field above or use the <strong>\uD83D\uDCD3 Journal</strong> panel later.</div>' +
      '</div>' +
    '</div>' +
    '</div>';

  function mountJournalFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    // Wire the mood toggle buttons
    var moodRow = document.getElementById('at-insp-mood-row');
    if (moodRow) {
      var moodBtns = moodRow.querySelectorAll('.at-insp-mood-btn');
      for (var mi = 0; mi < moodBtns.length; mi++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            // Uncheck all siblings
            var siblings = btn.parentNode.querySelectorAll('.at-insp-mood-btn');
            for (var si = 0; si < siblings.length; si++) {
              siblings[si].classList.remove('active');
              siblings[si].setAttribute('aria-checked', 'false');
            }
            btn.classList.add('active');
            btn.setAttribute('aria-checked', 'true');
          });
        })(moodBtns[mi]);
      }
    }

    // Wire the note input + Add button
    var addBtn = document.getElementById('at-journal-add');
    var input = document.getElementById('at-journal-input');
    if (addBtn && input) {
      function saveNote() {
        var text = input.value.trim();
        if (!text) return;
        var notes = [];
        if (typeof window !== 'undefined' && window.atReadJournalNotes) {
          try { notes = window.atReadJournalNotes(); } catch (_) {}
        }
        if (!Array.isArray(notes)) notes = [];
        notes.push({ text: text, createdAt: new Date().toISOString() });
        if (typeof window !== 'undefined' && window.atWriteJournalNotes) {
          try { window.atWriteJournalNotes(notes); } catch (_) {}
        }
        // Re-render the latest note using ActiveTripView's shared handler
        try { if (typeof window !== 'undefined' && window.atRenderLatestNote) window.atRenderLatestNote(); } catch (_) {}
        input.value = '';
        addBtn.textContent = '\u2713 Saved';
        setTimeout(function () { addBtn.textContent = '\uD83D\uDCD3 Add Note'; }, 1500);
      }

      addBtn.addEventListener('click', saveNote);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveNote();
        }
      });
    }

    // Render the latest note using ActiveTripView's shared handler
    try { if (typeof window !== 'undefined' && window.atRenderLatestNote) window.atRenderLatestNote(); } catch (_) {}
  }

  function unmountJournalFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.JournalFullTemplate = TEMPLATE;
    window.mountJournalFull = mountJournalFull;
    window.unmountJournalFull = unmountJournalFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('JournalFull', {
        mount: mountJournalFull,
        unmount: unmountJournalFull
      });
    }
  }
})();

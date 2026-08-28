/**
 * js/waypoint-notes.mjs — Waypoint quick-notes (PR-TF.5).
 * =========================================================================
 * Quick notes on waypoints (water flow, campsite quality, trail hazards) —
 * text only, per product decision: NO photo uploads and NO community share.
 * Notes live on the waypoint object (`wp.notes`) and persist wherever the
 * waypoint list persists (module state + saved routes via
 * SavedRoutesPanel.saveRoute, which serializes the waypoint array wholesale).
 *
 * Pure + unit-tested; HTML builders own their own escaping so display
 * surfaces can't forget it (notes are user-controlled text — escape at the
 * output boundary). Exposed as ESM named exports AND `window.WaypointNote`
 * (classic bridge, same pattern as CampChecklist / BarometricTrend).
 */

'use strict';

var MAX_NOTE_LENGTH = 280;

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Trim + cap a note; returns '' when empty (caller may delete the key). */
function normalizeNote(text) {
  if (text == null) return '';
  var s = String(text).trim();
  if (s.length > MAX_NOTE_LENGTH) s = s.slice(0, MAX_NOTE_LENGTH);
  return s;
}

/** True when the waypoint carries a non-empty note. */
function hasNote(wp) {
  return !!(wp && typeof wp.notes === 'string' && wp.notes.trim());
}

/**
 * Display line HTML for an existing note (escaped). Returns '' when absent.
 * @param {string|undefined} note raw note text
 * @param {object} [opts] { prefix?: string } — prefix is trusted markup
 *        (defaults to a 📝 emoji span); note text is ALWAYS escaped.
 */
function noteRowHtml(note, opts) {
  if (!note || !String(note).trim()) return '';
  opts = opts || {};
  var prefix = opts.prefix != null ? opts.prefix : '<span aria-hidden="true">📝</span>';
  return '<div class="mp-wp-note">' + prefix + '<span class="mp-wp-note-text">' + _esc(String(note)) + '</span></div>';
}

/**
 * Inline editor markup (used inside a waypoint list item while editing).
 * Values are trusted labels from the caller (i18n'd); the TEXTAREA value is
 * escaped so the existing note survives re-render safely.
 * @param {string} existingNote raw note text
 * @param {object} labels { placeholder, save, cancel, deleteNote? }
 */
function editorHtml(existingNote, labels) {
  labels = labels || {};
  var del = labels.deleteNote
    ? '<button type="button" class="mp-wp-note-del" data-note-action="delete" title="' + _esc(labels.deleteNote) + '" aria-label="' + _esc(labels.deleteNote) + '">🗑️</button>'
    : '';
  return '<div class="mp-wp-note-editor">'
    + '<textarea class="mp-wp-note-input" maxlength="' + MAX_NOTE_LENGTH + '" rows="2" placeholder="' + _esc(labels.placeholder || 'Note…') + '" aria-label="' + _esc(labels.placeholder || 'Waypoint note') + '">' + _esc(existingNote || '') + '</textarea>'
    + '<div class="mp-wp-note-editor-actions">'
    + del
    + '<button type="button" class="mp-wp-note-cancel" data-note-action="cancel">' + _esc(labels.cancel || 'Cancel') + '</button>'
    + '<button type="button" class="mp-wp-note-save" data-note-action="save">' + _esc(labels.save || 'Save note') + '</button>'
    + '</div></div>';
}

var WaypointNote = {
  MAX_NOTE_LENGTH: MAX_NOTE_LENGTH,
  normalizeNote: normalizeNote,
  hasNote: hasNote,
  noteRowHtml: noteRowHtml,
  editorHtml: editorHtml
};

if (typeof window !== 'undefined') {
  window.WaypointNote = WaypointNote;
}

export {
  WaypointNote,
  normalizeNote,
  hasNote,
  noteRowHtml,
  editorHtml
};

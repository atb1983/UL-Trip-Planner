/**
 * js/trip-record-edit.mjs — the two doors a FINISHED trip is allowed to open.
 * ===========================================================================
 *
 * A finished trip is read-only on purpose: the journal, the dead-weight audit
 * and the meal log are the RECORD, and a record you can quietly rewrite is
 * worth less than one you cannot. But "frozen with no way back" is the wrong
 * end of that rule — the thing you remembered on the drive home, or the
 * dead-weight answer you never had time to give on the hill, has no home at
 * all. So a finished trip gets exactly two doors, and this module is both:
 *
 *   • APPEND a note  (`appendNote`) — a timestamped, append-only line. It is
 *     never mixed into the journal's day entries, so no arithmetic moves:
 *     `atArchivedJournalCount` still counts what was logged on the trail, the
 *     score still says what it said, and the summary still totals what it
 *     totalled. The notes live under their own key (`postTripNotes`) and are
 *     labelled as added after the trip, because that is what they are.
 *
 *   • AUDIT the pack (`setUnused`) — reopen the trip's own gear list and change
 *     the used/unused answer per item. This is the review the user may not have
 *     had time for on trail. The dead weight it produces is DERIVED from those
 *     flags (`deadWeightKg`), never stored as an independent number that could
 *     drift from the rows above it.
 *
 *   • SAY WHY (`setReason`) — the answer to "so why did it come home unused?".
 *     It is written on that ITEM's row (`review.gear[i].reason`), so the note
 *     travels with the thing it is about instead of landing in a trip-wide
 *     journal where the next reader cannot tell which item it describes. Same
 *     row, same stamp, same derived totals.
 *
 * BOTH stamp `editedAfterTripAt`, which every surface reads
 * (`editedAfterTrip`) to say "edited after the trip" next to the number. That
 * stamp is the honest half: a correction is allowed, an invisible one is not.
 *
 * What this module will NOT do — by design, and each refusal is a decision:
 *   - it never touches `score`, the trip stats, the distance/duration or the
 *     hazards. Reopening the audit changes the PACK's verdict, not the trip's
 *     recorded outcome;
 *   - it never edits or deletes an existing note (append-only, so a note cannot
 *     be quietly rewritten later);
 *   - it never invents a row: `setUnused` answers null when the name is not in
 *     the record instead of appending one the trip never carried.
 *
 * Purity: every function takes an entry and returns a NEW entry (deep copy) —
 * nothing here mutates its argument, so a caller can decide what to save and a
 * test can assert the input is untouched.
 *
 * Loaded like `js/trip-record.mjs`: a plain IIFE attached to `window` (and
 * `globalThis`, so Node tests see the same bridge) by a module script in
 * index-shell.html. No import/export keywords, so it also survives the GAS
 * include pipeline and `stripEsm`.
 */

(function () {
  'use strict';

  // A note is a sentence or two, not an essay. Bounded on write so a pasted
  // document cannot bloat every history read (the whole log is one JSON value).
  var MAX_NOTE_CHARS = 2000;
  // The list is bounded too: this is a "the thing I forgot" door, not a second
  // journal. Past this, further notes are refused rather than silently dropped.
  var MAX_NOTES = 50;
  // A reason is one line of hindsight, not a second note: bounded so a row
  // cannot turn a history list into an essay, and short enough to read in the
  // row it belongs to.
  var MAX_REASON_CHARS = 280;

  function _clone(entry) {
    if (!entry || typeof entry !== 'object') return null;
    try {
      return JSON.parse(JSON.stringify(entry));
    } catch (_) {
      return null;
    }
  }

  function _now(now) {
    var n = Number(now);
    return isFinite(n) && n > 0 ? Math.round(n) : Date.now();
  }

  /** The trip's gear rows, in record order — `[]` for an entry that carries no
   *  pack (a trip finished before the review snapshot existed). */
  function gearRows(entry) {
    var review = (entry && entry.review && typeof entry.review === 'object') ? entry.review : null;
    var gear = (review && Array.isArray(review.gear)) ? review.gear : null;
    if (!gear) return [];
    var out = [];
    for (var i = 0; i < gear.length; i++) {
      var r = gear[i];
      if (!r || typeof r !== 'object') continue;
      var name = String(r.name == null ? '' : r.name).trim();
      if (!name) continue;
      out.push({
        name: name,
        cat: String(r.cat || 'Other'),
        g: Number(r.g) || 0,
        worn: r.worn === true,
        unused: r.unused === true,
        ico: String(r.ico || ''),
        // "Why did it come home unused?" — empty string when no answer was
        // given, so every reader can test one value instead of three shapes.
        reason: String(r.reason == null ? '' : r.reason)
      });
    }
    return out;
  }

  /** Dead weight, DERIVED from the rows: the grams of everything marked unused.
   *  kg, because that is the unit this audit has always reported in (the field
   *  name says so — see `atDeadWeightSnapshot`). */
  function deadWeightKg(entry) {
    var rows = gearRows(entry);
    var g = 0;
    for (var i = 0; i < rows.length; i++) if (rows[i].unused) g += rows[i].g;
    return g / 1000;
  }

  /** The trip's notes added after it was logged, oldest first. */
  function notes(entry) {
    var list = (entry && Array.isArray(entry.postTripNotes)) ? entry.postTripNotes : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!n || typeof n !== 'object') continue;
      var text = String(n.text == null ? '' : n.text).trim();
      if (!text) continue;
      out.push({ text: text, at: Number(n.at) || 0 });
    }
    return out;
  }

  /** When the record was last changed through one of these doors, or null. */
  function editedAt(entry) {
    var at = Number(entry && entry.editedAfterTripAt);
    return isFinite(at) && at > 0 ? Math.round(at) : null;
  }

  function editedAfterTrip(entry) {
    return editedAt(entry) !== null;
  }

  /**
   * Append one note. Returns the NEW entry (plus the note it appended) or null
   * when there is nothing to append — an empty/whitespace body, a record that
   * is already at the cap, or an entry that is not an object.
   *
   * The text is stored trimmed and capped, and `at` is the write time, so a
   * later reader can always say when it was added. Nothing else on the entry
   * changes but the stamp.
   */
  function appendNote(entry, text, now) {
    var body = String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
    if (!body) return null;
    if (body.length > MAX_NOTE_CHARS) body = body.slice(0, MAX_NOTE_CHARS).trim();
    if (!body) return null;
    var next = _clone(entry);
    if (!next) return null;
    var list = Array.isArray(next.postTripNotes) ? next.postTripNotes.slice() : [];
    if (list.length >= MAX_NOTES) return null;
    var at = _now(now);
    var note = { text: body, at: at };
    list.push(note);
    next.postTripNotes = list;
    next.editedAfterTripAt = at;
    return { entry: next, note: note };
  }

  /**
   * Set one row's used/unused answer and stamp the edit. Returns the NEW entry,
   * or null when the name is not in the record (never invents a row) or the
   * entry carries no pack.
   *
   * Matching is by name, case- and space-insensitive, because a record's row
   * name is the checklist row name and a caller may hand it back with different
   * casing — the same normalization the gear storage seams apply.
   */
  function setUnused(entry, name, unused, now) {
    var want = String(name == null ? '' : name).trim().toLowerCase();
    if (!want) return null;
    var next = _clone(entry);
    if (!next) return null;
    var review = (next.review && typeof next.review === 'object') ? next.review : null;
    var gear = (review && Array.isArray(review.gear)) ? review.gear : null;
    if (!gear) return null;
    var found = false;
    for (var i = 0; i < gear.length; i++) {
      var r = gear[i];
      if (!r || typeof r !== 'object') continue;
      if (String(r.name == null ? '' : r.name).trim().toLowerCase() !== want) continue;
      r.unused = unused === true;
      found = true;
    }
    if (!found) return null;
    var at = _now(now);
    // The audit's own answer time travels with it: a review that was reopened
    // is a review that happened later than the trip, and the record says so.
    next.review.auditedAt = at;
    next.editedAfterTripAt = at;
    return next;
  }

  /**
   * Set (or CLEAR) one row's reason for not being used. Returns the NEW entry,
   * or null when the name is not in the record or the entry carries no pack.
   *
   * An empty body deletes the key rather than storing `''`: a stored empty
   * string reads as "a reason was given" to every `reason ? …` reader, so the
   * only honest way to clear an answer is to remove it. The edit is stamped
   * like every other door on this module, and nothing but that row's `reason`
   * moves — the used/unused flag is a separate answer and stays put.
   */
  function setReason(entry, name, text, now) {
    var want = String(name == null ? '' : name).trim().toLowerCase();
    if (!want) return null;
    var body = String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
    if (body.length > MAX_REASON_CHARS) body = body.slice(0, MAX_REASON_CHARS).trim();
    var next = _clone(entry);
    if (!next) return null;
    var review = (next.review && typeof next.review === 'object') ? next.review : null;
    var gear = (review && Array.isArray(review.gear)) ? review.gear : null;
    if (!gear) return null;
    var found = false;
    for (var i = 0; i < gear.length; i++) {
      var r = gear[i];
      if (!r || typeof r !== 'object') continue;
      if (String(r.name == null ? '' : r.name).trim().toLowerCase() !== want) continue;
      if (body) r.reason = body;
      else delete r.reason;
      found = true;
    }
    if (!found) return null;
    var at = _now(now);
    next.review.auditedAt = at;
    next.editedAfterTripAt = at;
    return next;
  }

  var TripRecordEdit = {
    MAX_NOTE_CHARS: MAX_NOTE_CHARS,
    MAX_NOTES: MAX_NOTES,
    MAX_REASON_CHARS: MAX_REASON_CHARS,
    setReason: setReason,
    gearRows: gearRows,
    deadWeightKg: deadWeightKg,
    notes: notes,
    editedAt: editedAt,
    editedAfterTrip: editedAfterTrip,
    appendNote: appendNote,
    setUnused: setUnused
  };

  if (typeof window !== 'undefined') window.TripRecordEdit = TripRecordEdit;
  if (typeof globalThis !== 'undefined') globalThis.TripRecordEdit = TripRecordEdit;
})();

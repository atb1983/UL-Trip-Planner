/**
 * history-review-doors.tests.js — Trip History's ONE door per trip row.
 *
 * User request 2026-11: "remove the pack and hydration buttons, those aren't
 * needed". A history row now has a single door — View details / Inspect — and
 * Trip Details owns its own tab switching, so the row no longer repeats two of
 * its tabs as buttons. The review RECORDS are untouched: the drawer's Pack and
 * Hydration & Nutrition tabs still read them.
 *
 * So this file pins the removal, in the direction that can fail: every row
 * carries exactly one door, the removed per-tab doors never come back silently,
 * and a trip with no record is still reachable (it has a door onto the trip, it
 * just has no record to open).
 *
 * The list is driven through `HistoryPanel.getContent`, i.e. the real renderer,
 * not a source regex: re-adding a duplicated tab button turns these red.
 *
 * Run: node src/panels/history-review-doors.tests.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'HistoryPanel.mjs'), 'utf8');

/** A trip as the finish path archives it, with its own review record. */
const WITH_RECORD = {
  _id: 't-new',
  date: '2026-08-14',
  name: 'Sierra Loop',
  review: {
    gear: [
      { name: 'Tent 2P', cat: 'Shelter', g: 1800, unused: false, worn: false },
      { name: 'Puffy Jacket', cat: 'Clothing', g: 630, unused: true, worn: false },
    ],
    hnp: { meals: [{ name: 'Overnight oats', icon: '🥣', servings: 2 }], days: [{ date: '2026-08-14', items: ['Overnight oats'] }], consumed: 1 },
  },
};

/** A trip finished before the record existed: nothing to review, still listed. */
const WITHOUT_RECORD = { _id: 't-old', date: '2026-07-01', name: 'Old Trip' };

/** HNP only: a record with no pack half must not produce a second door either. */
const HNP_ONLY = {
  _id: 't-mid',
  date: '2026-07-20',
  name: 'Quiet Walk',
  review: { hnp: { meals: [{ name: 'Bar', icon: '🍫', servings: 1 }], days: [], consumed: 0 } },
};

function render(trips) {
  const storage = {};
  const win = {
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    // §the panel's copy seam; without it the render throws rather than falling back
    _sharedPanel: { t: (key, fallback) => fallback },
    UL_ICONS: {},
    TripLogsRepository: { getAll: () => trips.slice() },
    globalIsPluginEnabled: () => false,
  };
  const sb = { window: win, console, Date, JSON, Math, String, Number, Object, Array, parseInt, parseFloat, isNaN };
  vm.createContext(sb);
  vm.runInContext(SRC, sb, { filename: 'HistoryPanel.mjs' });
  return String(win.HistoryPanel.getContent({}) || '');
}

test('a record-bearing trip offers ONE door and no duplicated tab button', () => {
  const html = render([WITH_RECORD]);
  assert.match(html, /data-trip-open="1" data-trip-idx="0"/,
    'the row keeps its single View details door');
  assert.doesNotMatch(html, /data-trip-detail-tab=/,
    'the per-trip pack / water & food doors stay removed (user request 2026-11)');
  assert.doesNotMatch(html, /🎒 Pack|💧 Water & food/,
    'and their labels are gone from the row, not just their attributes');
});

test('every listed trip gets exactly one door — the record does not add a second', () => {
  const html = render([WITH_RECORD, WITHOUT_RECORD, HNP_ONLY]);
  const doors = html.match(/data-trip-open="1"/g) || [];
  assert.equal(doors.length, 3, 'one door per listed trip, got ' + doors.length);
  // The record-bearing trip must not carry MORE than the plain one.
  const withRecord = render([WITH_RECORD]);
  assert.equal((withRecord.match(/data-trip-open="1"/g) || []).length, 1,
    'the pack / hydration record does not multiply the doors');
});

// ── The card's sub line: its own markup, and a place, not a position ───────
// User report 2026-11-27: the card printed "&lt;span class=\"hist-inline-ico\"…"
// as TEXT above "38.9838, -3.9307". `sub` is markup (the pin is inline SVG) and
// its other consumers already render it as such; the card escaped it. And a
// coordinate pair is a position, not a place name, so it no longer earns the
// pin line at all.
test('the card sub line renders its icon and never a coordinate dump', () => {
  const placed = { _id: 't-place', date: '2026-09-02', name: 'Ridge Camp', locationName: 'Sierra de Gredos', activity: 'hike', crew: ['<b>Ana</b>'] };
  const placedHtml = render([placed]);
  assert.match(placedHtml, /class="hist-card-sub"><span class="hist-inline-ico"/,
    'the pin renders as an icon inside the sub line');
  assert.doesNotMatch(placedHtml, /&lt;span/,
    'and the tag itself is not printed as text');
  assert.match(placedHtml, /Sierra de Gredos/, 'the place is named');
  assert.match(placedHtml, /&lt;b&gt;Ana/, 'crew names are escaped at the build boundary');

  const coordsTrip = { _id: 't-coords', date: '2026-11-27', name: '38.9838, -3.9307', locationName: '38.9838, -3.9307', activity: 'walk' };
  const coordsHtml = render([coordsTrip]);
  assert.doesNotMatch(coordsHtml, /38\.9838, -3\.9307/, 'no raw 4-decimal coordinate pair on the card');
  assert.doesNotMatch(coordsHtml, /hist-card-sub/, 'a position is not used as the place line');
  assert.match(coordsHtml, /38\.98, -3\.93/, 'the title still names the trip by its rounded position');
});

test('a trip with no record is still listed and still reachable', () => {
  const html = render([WITH_RECORD, WITHOUT_RECORD]);
  assert.match(html, /Old Trip/, 'the older trip is still listed');
  assert.match(html, /data-trip-open="1" data-trip-idx="1"/,
    'it keeps the same single door as every other row — Trip Details decides what it can show');
});

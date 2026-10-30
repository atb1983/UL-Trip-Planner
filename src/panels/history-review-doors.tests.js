/**
 * history-review-doors.tests.js — Trip History's per-trip review doors.
 *
 * User request: "give Trip History a per-trip pack and HNP review door so older
 * trips can show their own record".
 *
 * The record lives ON the archived entry (`entry.review`, written at finish), so
 * the row can know whether this trip has one BEFORE anything opens. Two facts
 * are tested here, and they are the two that matter:
 *
 *   1. a trip WITH a record gets a door per record it actually carries (pack,
 *      water & food, or both), and the door names the Trip Details TAB so it
 *      lands on the record instead of the briefing;
 *   2. a trip WITHOUT a record gets no door at all — a button that opens an
 *      empty card teaches the user the feature is broken, and that is the
 *      honest-empty-state call this asserts.
 *
 * The list is driven through `HistoryPanel.getContent`, i.e. the real renderer,
 * not a source regex: deleting the door from the card turns these red.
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

/** A trip finished before the record existed: nothing to review. */
const WITHOUT_RECORD = { _id: 't-old', date: '2026-07-01', name: 'Old Trip' };

/** HNP only: the pack door must not be offered over a record with no pack. */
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

test('a trip with a record gets a door for each record it carries', () => {
  const html = render([WITH_RECORD, WITHOUT_RECORD]);
  assert.match(html, /data-trip-detail-tab="gear" data-trip-idx="0"/,
    'the pack door names the Trip Details gear tab (and this entry)');
  assert.match(html, /data-trip-detail-tab="hnp" data-trip-idx="0"/,
    'the water & food door names the HNP tab');
  assert.match(html, /🎒 Pack/, 'the pack door is labelled');
  assert.match(html, /💧 Water & food/, 'and the HNP door is labelled');
});

test('a trip with no record gets NO door, rather than a door onto an empty card', () => {
  const html = render([WITH_RECORD, WITHOUT_RECORD]);
  assert.match(html, /Old Trip/, 'the older trip is still listed');
  assert.doesNotMatch(html, /data-trip-detail-tab="[a-z]+" data-trip-idx="1"/,
    'but it offers no review it does not have');
});

test('only the doors the record supports are offered', () => {
  const html = render([HNP_ONLY, WITHOUT_RECORD]);
  assert.match(html, /data-trip-detail-tab="hnp" data-trip-idx="0"/,
    'an HNP-only record still gets its water & food door');
  assert.doesNotMatch(html, /data-trip-detail-tab="gear" data-trip-idx="0"/,
    'and no pack door is invented over a record with no pack');
});

test('the grid card is no longer a button, so its doors are not nested inside one', () => {
  // User request: move the card's button role onto an inner CTA. Interactive
  // content inside `role="button"` is invalid — a screen reader announces the
  // card and never reaches the doors in its footer — so the card is now a plain
  // container with the mouse target class, and the keyboard/AT path is the real
  // "View details" button in that footer.
  const html = render([WITH_RECORD, WITHOUT_RECORD]);
  assert.doesNotMatch(html, /class="hist-card[^"]*"[^>]*role="button"/,
    'the card carries no button role');
  assert.doesNotMatch(html, /class="hist-card[^"]*"[^>]*tabindex=/,
    'and is not a tab stop of its own');
  assert.match(html, /<button type="button" class="hist-card-cta" data-trip-open="1" data-trip-idx="0"/,
    'the CTA is a real button that names its trip');
  assert.match(html, /aria-label="View details for Sierra Loop"/,
    'and it carries the accessible name the card used to hold');
  assert.match(html, /class="hist-card trip-item-clickable/,
    'the card keeps the class the mouse handler binds to');
});

test('the door routes the TAB, so it lands on the record rather than the briefing', () => {
  // The markup above names the tab; this pins that the handler READS it. Together
  // they are the whole contract — a door that names a tab and then drops it opens
  // the same trip on the wrong tab, which is indistinguishable from a broken door.
  assert.match(SRC, /closest\('\[data-trip-detail-tab\], \[data-trip-open\]'\)/,
    'the delegated handler looks for the door (and the card\u2019s own CTA)');
  assert.match(SRC, /_openTripDetailSubpanel\(allTrips\[di\], door\.getAttribute\('data-trip-detail-tab'\) \|\| undefined\)/,
    'and passes that tab into Trip Details');
  assert.match(SRC, /if \(tab === 'gear' \|\| tab === 'hnp'\) props\.tab = tab;/,
    'which only forwards the two tabs Trip Details can open on a record');
  assert.match(SRC, /if \(b\.hasAttribute && b\.hasAttribute\('data-trip-detail-tab'\)\) return;/,
    'and the table\u2019s Inspect handler stands aside, so both do not open the trip');
});

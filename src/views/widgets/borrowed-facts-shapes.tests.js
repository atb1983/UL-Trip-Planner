/**
 * borrowed-facts-shapes.tests.js — PR-SEP-10, audit D14 + D15.
 *
 * The dialer is the app's most aggressive consumer of other plugins' stores,
 * and it reads two of them in a shape their owners never write. Both readings
 * are DEAD RULES rather than wrong numbers, which is why nobody reported them:
 * a rule that can never fire looks exactly like a rule whose condition is
 * simply not met.
 *
 *   D15 `td_achievements` — the owner writes one dialect and both readers ask
 *        for another. `AchievementRepository` writes every badge row as
 *        `{ …, earned: !!(state && state.earned), earnedAt: … }`
 *        (`src/repositories/AchievementRepository.mjs:251-252`, contract at
 *        `:15`). Both dialers counted `unlocked === true || completed === true
 *        || a.date` — three fields the owner does not write — so
 *        `achievements_unlocked` (fires at 3) never fired, and the full
 *        widget's "N / M Badges" telemetry reported 0 earned for every user in
 *        the app, at every badge count.
 *
 *   D14 `td_tips_viewed` — the reader exists, the rule fires while it is 0, and
 *        NOTHING in the tree has ever written it, so the "Haven't checked the
 *        travel tips yet?" nudge could never clear except by being dismissed —
 *        and the dismissal is itself the lie, because the app still believes
 *        Tips has never been opened.
 *
 * The lesson both halves share is that a *missing writer* and a *wrong
 * dialect* are invisible from the reader's side. So these tests assert the
 * WRITER and the OWNER'S SHAPE, not the reader's return value: a reader-only
 * assertion cannot tell "written" from "injected as fixture state", which is
 * precisely the trap the four existing `td_tips_viewed` fixtures sit in.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const FACTS = read('src/views/widgets/trip-dialer-facts.mjs');
const DIALER = read('src/views/widgets/TripDialerWidget.mjs');
const FULL = read('src/views/widgets/TripDialerFullWidget.mjs');
const REPO = read('src/repositories/AchievementRepository.mjs');
const STORAGE = read('js/trip-dialed-storage.mjs');
const TIPS_SURFACES = [
  'src/views/widgets/TipsWidget.mjs',
  'src/views/widgets/TipsFullWidget.mjs',
  'src/views/widgets/TrailTipsWidget.mjs',
  'src/views/widgets/TrailTipsFullWidget.mjs',
].map(read);

// Load the real module so the tests exercise the shipped predicate, not a
// transcription of it. The module is browser-safe ESM (window is probed), so
// it imports cleanly under node. Loaded lazily: this file is CommonJS (the
// repo's test convention) and node refuses `require` beside top-level await.
let MOD = null;
async function facts() {
  if (!MOD) {
    MOD = await import('file://' + path.join(ROOT, 'src/views/widgets/trip-dialer-facts.mjs'));
  }
  return MOD;
}

// ── a localStorage stub, so the store is observable the way the app sees it ──
function withStorage(store, fn) {
  const prev = {};
  const had = {};
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  for (const k of ['localStorage', 'window']) {
    had[k] = k in globalThis;
    prev[k] = globalThis[k];
  }
  globalThis.localStorage = ls;
  globalThis.window = globalThis.window || globalThis;
  globalThis.window.localStorage = ls;
  try { return fn(); } finally {
    for (const k of ['localStorage', 'window']) {
      if (had[k]) globalThis[k] = prev[k]; else delete globalThis[k];
    }
  }
}

// ═══ D15 — the achievement cache, read in the owner's shape ═══════════════

test('the predicate is the OWNER\'s shape, not the retired dialect', async () => {
  const { isBadgeEarned } = await facts();
  // Premise first: the owner writes `earned`/`earnedAt` and none of the three
  // fields the old readers asked for. If a future owner changes its contract,
  // this test says so instead of quietly passing against a stale dialect.
  assert.match(REPO, /earned: !!\(state && state\.earned\)/,
    'AchievementRepository no longer writes `earned` — the readers must move with it');
  assert.match(REPO, /earnedAt:/, 'the owner no longer writes `earnedAt`');
  assert.doesNotMatch(REPO, /unlocked:/, 'the owner grew an `unlocked` field — check whether the readers still need fixing');
});

test('a badge is earned by the owner\'s fields, and only by them', async () => {
  const { isBadgeEarned } = await facts();
  assert.equal(isBadgeEarned({ earned: true, earnedAt: '2025-01-05T00:00:00Z' }), true);
  assert.equal(isBadgeEarned({ earned: false, earnedAt: null }), false);
  assert.equal(isBadgeEarned({ earnedAt: '2025-01-05T00:00:00Z' }), true, 'an earnedAt stamp is the owner\'s second signal');
  assert.equal(isBadgeEarned({}), false);
  assert.equal(isBadgeEarned(null), false);
  // THE DEFECT. Each of these is what a real row looks like to the old
  // predicate, and each of them made the app report a badge the user never
  // earned.
  assert.equal(isBadgeEarned({ unlocked: true, completed: true, date: '2025-01-05' }), false,
    'the retired dialect must not still count as earned — that is the drift D15 is');
  assert.equal(isBadgeEarned({ unlocked: false, completed: false }), false);
});

test('the count answers the owner\'s shape, so the badge rule can fire', async () => {
  const { readAchievements, readAchievementCount } = await facts();
  withStorage({ td_achievements: JSON.stringify([
    { id: 'first_trip', name: 'First Steps', earned: true, earnedAt: '2025-01-05T00:00:00Z' },
    { id: 'ten_trips', name: 'Ten Trips', earned: true, earnedAt: '2025-02-05T00:00:00Z' },
    { id: 'hundred_trips', name: 'Hundred Trips', earned: false, earnedAt: null },
  ]) }, () => {
    assert.equal(readAchievementCount(), 2, 'two earned badges out of three rows');
    // The rule fires at 3, so the boundary is the whole point of this test.
    assert.equal(readAchievements().length, 3, 'the total is the row count, not the earned count');
  });
});

test('a cache full of retired-dialect rows counts zero (the shipped state)', async () => {
  const { readAchievementCount } = await facts();
  // What every real user actually has in localStorage today. Under the old
  // predicate this counted 3 and the suggestion fired; the correct answer is
  // the number the owner can prove.
  withStorage({ td_achievements: JSON.stringify([
    { id: 'a', unlocked: true }, { id: 'b', completed: true }, { id: 'c', date: '2025-01-01' },
  ]) }, () => {
    assert.equal(readAchievementCount(), 0);
  });
});

test('neither dialer carries its own achievement predicate', () => {
  // D15's second half: two readers, two copies. The one predicate lives in the
  // shared owner (PR-SEP-9's module), so a change to the badge contract lands
  // once. A `unlocked`/`completed`/`date` test anywhere is the drift returning.
  for (const [name, src] of [['TripDialerWidget', DIALER], ['TripDialerFullWidget', FULL]]) {
    assert.doesNotMatch(src, /\.unlocked\s*===|\.completed\s*===/,
      name + ' still counts the retired dialect — D15 is back');
    assert.doesNotMatch(src, /function readAchievementCount/,
      name + ' declares its own readAchievementCount instead of importing the owner\'s');
  }
  assert.match(FACTS, /export function readAchievementCount/,
    'the shared owner must be the one that exports the reader');
  assert.match(DIALER, /readAchievementCount[,\s]/,
    'the compact dialer reads the owner\'s accessor');
  assert.match(FULL, /isBadgeEarned/,
    'the full widget uses the owner\'s predicate for its badge telemetry');
});

// ═══ D14 — the tips marker, which nothing ever wrote ══════════════════════

test('the marker key is registered as user-owned, so the account boundary wipes it', () => {
  // The reader was in the tree and the key was not in the registry, so a
  // signed-out user carried "tips I have read" into the next account — the
  // exact undeclared-state class AGENTS.md §4.3 rules out.
  assert.match(STORAGE, /'td_tips_viewed'/,
    'td_tips_viewed is not in USER_OWNED_KEYS — it is undeclared user state');
});

test('marking a tip actually WRITES the store (not just returns a value)', async () => {
  const { markTipViewed, readTipsViewed } = await facts();
  // The anti-no-op floor the spec asks for: assert the STORE, because the four
  // existing tests inject `td_tips_viewed` as fixture state and a
  // reader-only assertion could not tell that from a real write.
  const store = {};
  withStorage(store, () => {
    assert.equal(readTipsViewed(), 0, 'precondition: nothing viewed yet');
    markTipViewed('weatherKey');
    assert.ok('td_tips_viewed' in store, 'the marker was never written to storage');
    assert.deepEqual(JSON.parse(store.td_tips_viewed), ['weatherKey']);
    assert.equal(readTipsViewed(), 1);
    // A second, different tip is additive, and a repeat is not a duplicate —
    // the shape is a set held as a list.
    markTipViewed('extensions');
    markTipViewed('weatherKey');
    assert.deepEqual(JSON.parse(store.td_tips_viewed), ['weatherKey', 'extensions']);
    assert.equal(readTipsViewed(), 2);
  });
});

test('a malformed marker heals to empty instead of throwing or counting', async () => {
  const { readTipsViewed } = await facts();
  for (const bad of ['{', 'null', '{}', '"nope"', '[1,2]']) {
    withStorage({ td_tips_viewed: bad }, () => {
      assert.equal(readTipsViewed(), 0, 'malformed ' + JSON.stringify(bad) + ' must read as 0');
    });
  }
});

test('every tips surface records the tip it showed', () => {
  // The writer is the half that never existed. Each of the four surfaces must
  // call the shared marker, so the nudge can clear whichever one the user
  // actually reached.
  for (const [i, src] of TIPS_SURFACES.entries()) {
    assert.match(src, /markTipViewed/,
      'tips surface #' + i + ' never records a tip — the nudge can never clear from here');
  }
});

test('the widget records on ENGAGEMENT, never on mount', () => {
  // The reason this is not simply "record whenever a tip renders".
  //
  // `TipsWidget` is visible by DEFAULT — `RailMounts` treats a catalogue entry
  // with no `hideDefault` as active (`:1578`,
  // `visMap.hasOwnProperty(w.id) ? !!visMap[w.id] : !w.hideDefault`), and
  // `registerMeta('Tips')` sets no `hideDefault`. So the widget mounts on every
  // dashboard visit, and a write on mount would clear "Haven't checked the
  // travel tips yet?" for every user on their first page load — replacing a
  // dead rule with a rule that dies before it is ever read.
  //
  // The engagement signal is the card's existing `mouseenter` (it already
  // pauses the rotation), and the full panels, which mount only when the user
  // opens them.
  for (const name of ['TipsWidget', 'TrailTipsWidget']) {
    const src = read('src/views/widgets/' + name + '.mjs');
    const mount = src.slice(src.indexOf('function mount'));
    // The write must be reachable from an event handler, not the mount path.
    assert.ok(
      /mouseenter[\s\S]{0,400}markTipViewed|markTipViewed[\s\S]{0,400}mouseenter/.test(mount),
      name + ': the marker is not wired to the card\'s engagement signal');
  }
  for (const name of ['TipsFullWidget', 'TrailTipsFullWidget']) {
    const src = read('src/views/widgets/' + name + '.mjs');
    assert.match(src, /markTipViewed/,
      name + ': the full panel mounts on explicit open, which IS the engagement');
  }
});

test('the nudge reads the same marker its plugin writes', () => {
  // One key, one accessor: the rule and the writer must not drift onto
  // different spellings, which is the D8 shape this repo already gate-guards.
  assert.doesNotMatch(DIALER, /function readTipsViewed/,
    'the compact dialer declares its own readTipsViewed instead of importing the owner\'s');
  assert.match(FACTS, /export function readTipsViewed/);
  assert.match(FACTS, /export function markTipViewed/);
  assert.match(DIALER, /readTipsViewed/);
});

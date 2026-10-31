/**
 * gear-closet-stale-fetch.tests.js — "shows 0 for a few seconds, then a fetch
 * brings the deleted items back".
 *
 * NOT a failed delete. The delete succeeds locally the moment it is confirmed
 * (which is why the closet shows 0), and the SERVER delete is still in flight
 * when a read that started earlier resolves. That read answers with the rows it
 * saw BEFORE those deletes committed, and it was applied unconditionally.
 *
 * The sequence, measured in the code rather than inferred:
 *   1. a panel mounts and fires `getGearLibraryFull`, setting `_gearFetched`
 *      so nothing re-fires it;
 *   2. the user deletes; the local copy is pruned at once and the server
 *      deletes are issued — the closet correctly shows 0;
 *   3. the request from step 1 resolves with the pre-delete rows, and
 *      `updateWithItems` writes them straight back
 *      (`window.cachedGearItems = items; _persistCloset(items);`);
 *   4. the items are back, and the server now agrees they should be gone, so
 *      nothing corrects it until the next full reload.
 *
 * This is why the existing guards could not see it. D10's refusal path only
 * runs on a REJECTION, and nothing rejected here; the `persisted` check only
 * runs when the delete itself answers, and the delete answered fine. Both
 * guards are about the delete, and this failure is entirely about the READ.
 *
 * The fix is a mutation EPOCH in the store — the one writer — which a fetch
 * captures before it goes out and re-checks on resolve. A token and not a
 * timestamp, because the ordering that matters is the ordering of writes on
 * this one device, and there is exactly one writer.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const STORE = path.join(ROOT, 'src', 'stores', 'gearClosetStore.mjs');
const CLOSET = path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs');
const OPTIMIZER = path.join(ROOT, 'src', 'panels', 'GearOptimizerPanel.mjs');
const STORE_SRC = fs.readFileSync(STORE, 'utf8');
const CLOSET_SRC = fs.readFileSync(CLOSET, 'utf8');
const OPT_SRC = fs.readFileSync(OPTIMIZER, 'utf8');

/** Load the real store into a sandbox and return it with a recording storage. */
async function loadStore(initial) {
  const mod = await import('file://' + STORE);
  const store = {};
  const win = {
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
  };
  // The module reads `window` at call time and publishes its own bridge, so a
  // per-call swap is enough to point it at this sandbox's storage.
  const prevWin = globalThis.window;
  const prevStore = globalThis.localStorage;
  globalThis.window = win;
  globalThis.localStorage = win.localStorage;
  if (initial) { win.cachedGearItems = initial; }
  try {
    return { s: mod.gearClosetStore, storage: store, win };
  } finally {
    globalThis.window = prevWin;
    globalThis.localStorage = prevStore;
  }
}

/** Run `fn` with the store bound to a fresh sandbox window. */
function withWindow(win, fn) {
  const prevWin = globalThis.window;
  const prevStore = globalThis.localStorage;
  globalThis.window = win;
  globalThis.localStorage = win.localStorage;
  try { return fn(); } finally {
    globalThis.window = prevWin;
    globalThis.localStorage = prevStore;
  }
}

test('a token goes stale as soon as anything is written', async () => {
  const { s, win } = await loadStore([{ name: 'Tent' }]);
  withWindow(win, () => {
    const token = s.mutationToken();
    assert.equal(s.isTokenCurrent(token), true, 'a fresh token is current');
    // The delete. This is the ONLY moment the closet correctly shows 0.
    s.write([{ name: 'Stove' }]);
    assert.equal(s.isTokenCurrent(token), false,
      'the token must go stale on a write — this is the whole guard');
  });
});

test('the reported sequence: a fetch in flight, then a delete, then its resolve', async () => {
  const { s, win } = await loadStore([
    { name: 'Tent' }, { name: 'Stove' }, { name: 'Sack' },
  ]);
  withWindow(win, () => {
    // 1. the panel mounts and starts a read
    const token = s.mutationToken();
    // ...the server is asked, and will answer with what it had at that moment
    const inFlightAnswer = [{ name: 'Tent' }, { name: 'Stove' }, { name: 'Sack' }];

    // 2. the user deletes all three. Local prune is immediate.
    s.write([]);
    assert.equal(s.read().length, 0, 'precondition: the closet is empty after the delete');

    // 3. the in-flight read resolves with the pre-delete rows
    if (s.isTokenCurrent(token)) s.write(inFlightAnswer);

    assert.equal(s.read().length, 0,
      'the deleted items came back: a stale read was allowed to overwrite a confirmed delete');
  });
});

test('a read that nothing overtook still applies', async () => {
  // The guard must not become "never apply a fetch", which would strand the
  // closet at whatever it happened to hold.
  const { s, win } = await loadStore([{ name: 'Tent' }]);
  withWindow(win, () => {
    const token = s.mutationToken();
    const answer = [{ name: 'Tent' }, { name: 'Rope' }];
    if (s.isTokenCurrent(token)) s.write(answer);
    assert.equal(s.read().length, 2, 'a fresh fetch must still be applied');
  });
});

test('the epoch lives in the store, so every surface shares one ordering', async () => {
  // If the guard were a module-local in one panel, a second surface's fetch
  // would still land on top of a delete made elsewhere — which is the same bug
  // with a different panel name. The one writer owns the ordering.
  assert.match(STORE_SRC, /mutationToken/,
    'the store must expose mutationToken — the guard belongs to the writer');
  assert.match(STORE_SRC, /isTokenCurrent/,
    'the store must expose isTokenCurrent');
  const write = /function write\(items\) \{[\s\S]*?\n\}/.exec(STORE_SRC);
  assert.ok(write, 'write() not found');
  assert.match(write[0], /epoch\s*\+=\s*1/,
    'write() must bump the epoch, or the token never goes stale');
});

test('the closet discards a fetch a mutation overtook', () => {
  assert.match(CLOSET_SRC, /mutationToken\(\)/,
    'the closet does not capture the epoch before its fetch — the race is unguarded');
  assert.match(CLOSET_SRC, /isTokenCurrent\(/,
    'the closet never re-checks the epoch on resolve');
  // The guard must sit BEFORE the write, or it guards nothing.
  const check = CLOSET_SRC.indexOf('isTokenCurrent(fetchToken)');
  const apply = CLOSET_SRC.indexOf('updateWithItems(items)');
  assert.ok(check > -1 && apply > -1, 'both halves must be present');
  assert.ok(check < apply,
    'the staleness check must run BEFORE the result is applied, or it guards nothing');
});

test('a stale read is RE-ISSUED once, not silently dropped', () => {
  // The guard above protects a confirmed write from a stale read. On its own
  // it also wedged the panel: the save dialog fires `gearClosetStore.refresh()`
  // (a write ⇒ new epoch) and THEN asks the panel to re-read, so the panel's
  // read captures a token the save's own refresh invalidates and its answer was
  // dropped. The panel had already repainted from the old cache, so the
  // gear-closet EMPTY STATE stayed on screen until the sheet was closed and
  // reopened (user report: "I added a new item but 'Your Gear Closet is empty'
  // remains unless I close and open again"). Re-reading with a FRESH token
  // keeps the correctness rule (a stale answer is never applied) without
  // stranding the surface.
  const check = CLOSET_SRC.indexOf('isTokenCurrent(fetchToken)');
  assert.ok(check > -1, 'the staleness check must still be present');
  const guarded = CLOSET_SRC.slice(check, check + 1600);
  assert.match(guarded, /attempt\s*<\s*1/, 'a stale resolve must retry (bounded to one re-read)');
  assert.match(guarded, /fetchLibrary\(attempt \+ 1\)/, 'the retry must re-issue the read, capturing a new epoch');
  // Bounded: a re-issued read that ALSO loses its race must not loop.
  assert.doesNotMatch(guarded, /attempt\s*<\s*[2-9]/, 'the retry must be bounded to a single re-read');
});

test('the optimizer no longer writes the closet global behind the store', () => {
  // Two problems, one line. The raw `window.cachedGearItems = data` is a SECOND
  // owner of the store's global — the exact class the store exists to remove —
  // and it is fed by a fetch with no staleness guard, so the optimizer could
  // resurrect a deleted closet too.
  const sites = [...OPT_SRC.matchAll(/window\.API\.rpc\('getGearLibraryFull'\)/g)];
  assert.equal(sites.length, 2, 'expected 2 optimizer fetch sites; found ' + sites.length);
  for (const [i, m] of sites.entries()) {
    // The token is captured BEFORE the request goes out, so the window has to
    // start before the call — a slice anchored on the call itself would report
    // a correct implementation as unguarded.
    const win = OPT_SRC.slice(Math.max(0, m.index - 500), m.index + 1200);
    assert.match(win, /mutationToken\(/,
      'optimizer fetch #' + i + ' has no epoch guard');
    assert.match(win, /isTokenCurrent\(/,
      'optimizer fetch #' + i + ' never re-checks the epoch');
  }
  // The raw global assignment survives only as a no-store fallback, which is
  // the pre-boot case; it must not be the primary path.
  const raw = [...OPT_SRC.matchAll(/window\.cachedGearItems\s*=\s*data/g)];
  for (const m of raw) {
    const before = OPT_SRC.slice(Math.max(0, m.index - 400), m.index);
    assert.match(before, /gearClosetStore/,
      'a raw `cachedGearItems = data` write is no longer guarded by a store fallback — '
      + 'it is a second owner of the global again');
  }
});

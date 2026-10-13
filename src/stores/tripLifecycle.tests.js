/**
 * tripLifecycle.tests.js — the ONE owner of the trip lifecycle.
 *
 * WHY THIS EXISTS. `window.isMissionLocked` had six writers in thirteen places
 * and `window.isMissionCompleted` had five, and not one of those places was a
 * field assignment — every one was a transition, re-spelled by hand as a flag
 * write plus a localStorage write. The flag and its persisted copy are the same
 * fact and nothing kept them together.
 *
 * These tests cover the store's contract AND pin that the six former writers
 * actually route through it. A silent seventh writer is the failure mode this
 * file exists to end.
 *
 * Run: node src/stores/tripLifecycle.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// ─── SimpleTester (the repo's in-house, no-dependency pattern) ──────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const SRC_PATH = path.join(__dirname, 'tripLifecycle.mjs');
const SRC = fs.readFileSync(SRC_PATH, 'utf8');
const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * Count writes the way audit:global-ownership counts them: comments stripped
 * first, then a literal `window.X =` (never `==`/`===`/`=>`). The comment pass is
 * not optional — see group 10, where this store's own header quotes the retired
 * `window.isMissionLocked = true` twice on purpose.
 */
const stripped = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:"'`\\])\/\/.*$/gm, '$1');
const windowWrites = (src) => stripped(src).split('\n')
  .filter((l) => /window\.(isMissionLocked|isMissionCompleted)\s*=(?![=>])/.test(l));

/**
 * Five of the six used to write the pair as TRANSITIONS. GlobalCore is the
 * sixth and is different in kind: its two assignments are the DECLARATION that
 * makes the properties exist before this module loads, so they stay — and the
 * test below holds them to that, rather than quietly letting a seventh writer
 * hide behind the exemption.
 */
const FORMER_WRITERS = [
  'src/controllers/DashboardController.html',
  'src/controllers/NavigationController.html',
  'src/views/DashboardView.mjs',
  'src/views/JournalView.html',
  'src/views/ActiveTripView.mjs',
];
const DECLARATION_SITE = 'src/utils/GlobalCore.html';

/** A localStorage stand-in that records nothing and pretends to work. */
function fakeStorage(seed) {
  const map = Object.assign({}, seed || {});
  return {
    getItem: (k) => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    removeItem: (k) => { delete map[k]; },
    _dump: () => Object.assign({}, map),
  };
}

async function load() {
  return import(pathToFileURL(SRC_PATH).href);
}

function withStore(mod, seed) {
  const target = { isMissionLocked: false, isMissionCompleted: false };
  const storage = fakeStorage(seed);
  const store = mod.createTripLifecycle({ target, storage });
  return { target, storage, store };
}

// ─── the contract ──────────────────────────────────────────────────────────

async function main() {
  const t = new SimpleTester();
  const mod = await load();

  await t.group('1. the two flags are projections of ONE three-state lifecycle', (g) => {
    const { target, store } = withStore(mod);
    g.assert(store.state() === 'none', 'nothing set → none');

    store.lock();
    g.assert(store.state() === 'locked', 'lock() → locked');
    g.assert(target.isMissionLocked === true && target.isMissionCompleted === false,
      'and the projections agree');

    store.complete();
    g.assert(store.state() === 'completed', 'complete() → completed');
    g.assert(target.isMissionCompleted === true, 'and the completed projection is set');
    g.assert(target.isMissionLocked === false, 'and the trip is no longer deployed');

    store.clear();
    g.assert(store.state() === 'none', 'clear() → none');
    g.assert(target.isMissionLocked === false && target.isMissionCompleted === false,
      'and both projections are cleared');
  });

  await t.group('2. every transition writes the flag AND its key together', (g) => {
    // The whole defect: the flag and the persisted copy are the same fact, and
    // nothing kept them together. Check both halves after each transition.
    const { target, storage, store } = withStore(mod);

    store.lock();
    g.assert(target.isMissionLocked === true, 'lock(): flag set');
    g.assert(storage.getItem('is_mission_locked') === 'true', 'lock(): key set');
    g.assert(storage.getItem('is_mission_completed') === null, 'lock(): does not invent completion');

    store.unlock();
    g.assert(target.isMissionLocked === false, 'unlock(): flag cleared');
    g.assert(storage.getItem('is_mission_locked') === null, 'unlock(): key removed');

    store.complete();
    g.assert(target.isMissionCompleted === true, 'complete(): flag set');
    g.assert(storage.getItem('is_mission_completed') === 'true', 'complete(): key set');

    store.clear();
    g.assert(storage.getItem('is_mission_locked') === null, 'clear(): locked key removed');
    g.assert(storage.getItem('is_mission_completed') === null, 'clear(): completed key removed');
  });

  await t.group('3. unlock() keeps completion — "finished" is a valid state', (g) => {
    // locked=false, completed=true is NOT a contradiction; it is the finished
    // trip. unlock() clearing completion would silently un-finish a journey.
    const { target, store } = withStore(mod);
    store.complete();
    store.unlock();
    g.assert(store.state() === 'completed', 'unlock() on a finished trip leaves it completed');
    g.assert(target.isMissionCompleted === true, 'and the projection still says so');
  });

  await t.group('4. lock() will not resurrect a finished trip', (g) => {
    // locked && completed was REPRESENTABLE before this module and nothing
    // prevented it. Owning the lifecycle means making it unreachable.
    const { target, storage, store } = withStore(mod);
    store.complete();
    store.lock();
    g.assert(store.state() === 'completed', 'lock() on a completed trip is a no-op');
    g.assert(target.isMissionLocked === false, 'it does not set the locked flag');
    g.assert(storage.getItem('is_mission_locked') === null, 'nor persist a lock');

    // …and the other direction. `complete()` on a STILL-LOCKED trip used to
    // preserve the locked projection, which re-persisted a lock the finish
    // flow's teardown had just removed — so finishing a trip left
    // is_mission_locked='true' beside is_mission_completed='true'. A finished
    // trip is not a deployed one, so the lock goes with it.
    const live = withStore(mod);
    live.store.lock();
    live.store.complete();
    g.assert(live.store.state() === 'completed', 'completing a live trip completes it');
    g.assert(live.storage.getItem('is_mission_locked') === null,
      'and the lock key is GONE — the finish teardown must not be undone by the completion');
    g.assert(live.storage.getItem('is_mission_completed') === 'true', 'while completion persists');
  });

  await t.group('5. isLocked() is belt-and-braces, and says so', (g) => {
    // The one call site that needed it did it by hand:
    //   if (window.isMissionLocked === true || persistedLocked) return;
    const { target, storage, store } = withStore(mod, { is_mission_locked: 'true' });
    g.assert(store.isLocked() === true, 'a persisted lock counts as locked, flag or no flag');
    g.assert(target.isMissionLocked === false, 'even though the in-memory flag is still false');
    g.assert(store.isCompleted() === false, 'and it is not confused with completion');

    target.isMissionLocked = true;
    storage.removeItem('is_mission_locked');
    g.assert(store.isLocked() === true, 'and the mirror alone counts too');
  });

  await t.group('6. restoreFromStorage() adopts the durable keys at boot', (g) => {
    // Without this, a reload reads isMissionLocked === false while
    // is_mission_locked is still 'true' — the half-written pair itself.
    const { target, store } = withStore(mod, { is_mission_locked: 'true' });
    g.assert(store.restoreFromStorage() === 'locked', 'a persisted lock restores to locked');
    g.assert(target.isMissionLocked === true, 'and the projection is adopted');

    const empty = withStore(mod, { is_mission_completed: 'true' });
    g.assert(empty.store.restoreFromStorage() === 'completed', 'a persisted completion restores to completed');
    g.assert(empty.target.isMissionLocked === false, 'and does not invent a lock');

    const nothing = withStore(mod, {});
    g.assert(nothing.store.restoreFromStorage() === 'none', 'no keys → none');
  });

  await t.group('7. forget() resets memory WITHOUT touching storage', (g) => {
    // The legacy teardown that exists because storage cleanup was not always
    // reached. It must be distinguishable from clear() by name AND by effect.
    const { target, storage, store } = withStore(mod, { is_mission_locked: 'true' });
    store.restoreFromStorage();
    g.assert(store.forget() === 'none', 'forget() drops the in-memory projections');
    g.assert(target.isMissionLocked === false, 'the flag is cleared');
    g.assert(storage.getItem('is_mission_locked') === 'true', 'but the key SURVIVES — that is the point');
  });

  await t.group('8. blocked storage degrades, it does not throw', (g) => {
    const target = { isMissionLocked: false, isMissionCompleted: false };
    const store = mod.createTripLifecycle({ target, storage: null });
    let threw = false;
    try { store.lock(); store.clear(); } catch (_) { threw = true; }
    g.assert(!threw, 'no storage → transitions still work');
    g.assert(target.isMissionLocked === false, 'and the in-memory flag is still authoritative');
  });

  await t.group('9. subscribe reports transitions', (g) => {
    const { store } = withStore(mod);
    const seen = [];
    const off = store.subscribe((next) => seen.push(next));
    store.lock();
    store.complete();
    off();
    store.clear();
    g.assert(seen.length === 2, 'only changes before unsubscribe are reported');
    g.assert(seen[0] === 'locked' && seen[1] === 'completed', 'and they carry the NEW state');
  });

  await t.group('10. the two flags are written in exactly ONE place in the app', (g) => {
    // Everything below counts WRITES the way audit:global-ownership counts them:
    // comments stripped first, then a literal `window.X =`. Stripping is not
    // pedantry — it is load-bearing on BOTH sides of this group. The store's own
    // header quotes the old hand-rolled `window.isMissionLocked = true` twice to
    // document the class this module removes, so a comment-blind scan reports four
    // writers and fails a tree that has one; and a comment-blind scan for the
    // DECLARATION site reads a prose sentence naming the old spelling as code.
    // The gate strips comments for the same reason and for the same bug.
    const inStore = stripped(SRC).split('\n')
      .filter((l) => /^\s*target\.(isMissionLocked|isMissionCompleted)\s*=/.test(l));
    g.assert(inStore.length === 2,
      'tripLifecycle.mjs assigns each projection exactly once through the seam (found ' + inStore.length + ')');

    for (const rel of FORMER_WRITERS) {
      const own = windowWrites(read(rel));
      g.assert(own.length === 0,
        rel + ' no longer writes either flag itself (found ' + own.length + ')');
    }

    // The declaration site is exempt from the migration but NOT from counting:
    // it must still be exactly the two seeds, and no transition.
    //
    // The seeds are `var`, not `window.X = false`, and that is load-bearing rather
    // than cosmetic. A top-level `var` in a classic script creates the same window
    // property, so behaviour is identical — but `window.X = …` is what
    // audit:global-ownership counts as a WRITE, and with the declaration written
    // that way the one owned value still measured two writers and the split count
    // never fell. `var` makes the distinction the gate is built on — a declaration
    // is not a writer — visible in the source. `lastApiResult`, ten lines above in
    // the same file, already does exactly this and says why.
    const decl = stripped(read(DECLARATION_SITE));
    const declLines = decl.split('\n')
      .filter((l) => /\b(?:var|let|const)\s+(isMissionLocked|isMissionCompleted)\s*=/.test(l));
    g.assert(declLines.length === 2,
      DECLARATION_SITE + ' still declares exactly the two flags (found ' + declLines.length + ')');
    g.assert(declLines.every((l) => /=\s*false\s*;/.test(l)),
      'and both are seeded false — the property must exist, the lifecycle must not be decided here');
    g.assert(windowWrites(decl).length === 0,
      DECLARATION_SITE + ' assigns no window.isMission* itself — a declaration is not a writer');

    // …and the ONE writer, measured the same way the gate measures it: a literal
    // `window.X =` in the store's publish block. This is what makes the ownership
    // claim checkable rather than asserted — if that pair ever moves, or the store
    // stops publishing them, this fails instead of the tree quietly growing a
    // second writer again.
    const storeLines = windowWrites(stripped(SRC));
    g.assert(storeLines.length === 2,
      'tripLifecycle.mjs publishes both projections literally, once each (found ' + storeLines.length + ')');
    g.assert(storeLines.every((l) => /^window\.(isMissionLocked|isMissionCompleted)\s*=/.test(l.trim())),
      'and both are the store\'s own publish block, not something it merely calls');
  });

  await t.group('11. the five former writers go through the seam', (g) => {
    for (const rel of FORMER_WRITERS) {
      const src = read(rel);
      g.assert(/TripLifecycle/.test(src), rel + ' references the sanctioned bridge');
      g.assert(/\b(?:TripLifecycle|tripLifecycle)\s*\)?\s*\.\s*(lock|unlock|complete|clear|forget|restoreFromStorage)\s*\(/.test(src)
        || /tripLifecycle\s*\.\s*(lock|unlock|complete|clear|forget|restoreFromStorage)\s*\(/.test(src),
        rel + ' calls a transition (lock/unlock/complete/clear/forget), not a field write');
    }
    // GlobalCore is the exception, and deliberately so: its two `var` seeds are
    // the DECLARATION that makes the property exist before the store loads
    // (Onboarding_Shell reads the bare identifiers earlier). It must not call a
    // transition — that would be a lifecycle decision, not a declaration.
    const core = read(DECLARATION_SITE);
    g.assert(!/TripLifecycle/.test(core),
      'GlobalCore does not reference the bridge at all — it only declares the properties');
  });

  await t.group('12. the store is loaded, and consumers resolve it at CALL time', (g) => {
    const shell = read('src/views/index-shell.html');
    // It used to be a GAS-style `<?!= include('src/stores/tripLifecycle.mjs') ?>` in
    // the body and was migrated to a real ESM `import '/js/stores/tripLifecycle.mjs'`
    // alongside lastApiResult. The assertion still looked for the include form
    // and went red against the migrated shell. What the contract actually needs
    // is "the shell loads the module exactly once, by either path" — the body
    // include was DELETED rather than shadowed, so both halves are checked.
    g.assert(/import '\/js\/stores\/tripLifecycle\.mjs';/.test(shell),
      'index-shell.html imports src/stores/tripLifecycle.mjs as an ESM module');
    g.assert(!/include\('src\/stores\/tripLifecycle\.mjs'\)/.test(shell),
      'and the classic body include it replaced is gone, not shadowed (one load, one path)');

    for (const rel of FORMER_WRITERS) {
      const src = read(rel);
      g.assert(!/^\s*(var|let|const)\s+\w+\s*=\s*(window|globalThis)\.TripLifecycle/m.test(src),
        rel + ' does not capture the seam at evaluation time');
    }
  });

  await t.group('13. the module survives the classic include + the namespace baseline', (g) => {
    const stripped = SRC
      .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
      .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
      .replace(/^\s*export\s+/gm, '');
    g.assert(!/^\s*(export|import)\s/m.test(stripped), 'the stripped classic form has no ESM keywords');
    // Must be a STATEMENT check: a plain /export default/ matches this file's own
    // comment explaining why the module has none.
    g.assert(!/^\s*export\s+default\b/m.test(SRC), 'and the module carries no `export default` statement');

    const baseline = JSON.parse(read('scripts/window-namespace-repo-baseline.json'));
    const entry = baseline.files['src/stores/tripLifecycle.mjs'];
    g.assert(!!entry, 'window-namespace baseline records this file');
    g.assert(!!entry && entry.indexOf('TripLifecycle') >= 0, 'and the TripLifecycle bridge');
  });

  process.exit(t.report() ? 0 : 1);
}

main();

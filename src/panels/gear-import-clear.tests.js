/**
 * gear-import-clear.tests.js — PR-SEP-6b, audit D7, the half that loses data.
 *
 * Routing four symmetric writers onto one seam is tidiness. This is the finding
 * underneath it.
 *
 * `td_gear_closet` and `trip_dialed_master_gear_cache` are ONE value in TWO keys.
 * `ImportDialog`'s "Replace" mode cleared only the PRIMARY. And the store reads
 *
 *     raw = ls.getItem(KEY) || ls.getItem(MIRROR_KEY)
 *
 * — so the next read fell straight through to the mirror and handed the whole
 * pre-import closet back. "Replace" silently did not replace: the global was
 * cleared, the primary was cleared, and the app then read the OLD items as if
 * the clear had never happened, and the import merged into them.
 *
 * That is the same shape as the 67/53 incident, reached through a one-sided
 * clear instead of a one-sided write. It is a behaviour test rather than a
 * source pin: it drives the REAL store against a fake localStorage, so it fails
 * if the fallback order or the clear ever changes, not merely if a line is
 * edited.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const STORE = fs.readFileSync(path.join(ROOT, 'src', 'stores', 'gearClosetStore.mjs'), 'utf8');
const IMPORT = fs.readFileSync(path.join(ROOT, 'src', 'components', 'ImportDialog.html'), 'utf8');
const DATA = fs.readFileSync(path.join(ROOT, 'src', 'components', 'gearClosetData.mjs'), 'utf8');

/** A localStorage stand-in with a real, inspectable map. */
function fakeLs(initial) {
  const m = new Map(Object.entries(initial || {}));
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

/** The real store, bound to a fake window. */
function loadStore(ls) {
  const win = { localStorage: ls };
  const src = STORE
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, 'void ')
    .replace(/^\s*export\s+(?=(function|const|let|var))/gm, '');
  return new Function('window', src + '\n; return { read: read, readPersisted: readPersisted, write: write };')(win);
}

const OLD = [{ id: '1', name: 'Old Tent' }];
const IMPORTED = [{ id: '2', name: 'New Tent' }];

test('the store falls through to the MIRROR when the primary is gone', () => {
  // This is the mechanism, stated first so the rest of the file reads as
  // "and therefore…". Proved against the real store, not asserted in prose.
  const ls = fakeLs({ trip_dialed_master_gear_cache: JSON.stringify(OLD) });
  const store = loadStore(ls);
  const got = store.read();
  assert.equal(got.length, 1);
  assert.equal(got[0].name, 'Old Tent',
    'a mirror-only store must still read — this fallback is why the one-sided clear mattered');
});

test('a one-sided clear does NOT replace: the old closet comes back (the defect)', () => {
  const ls = fakeLs({
    td_gear_closet: JSON.stringify(OLD),
    trip_dialed_master_gear_cache: JSON.stringify(OLD),
  });
  const store = loadStore(ls);
  // What "Replace" used to do: clear the global and the primary only.
  ls.removeItem('td_gear_closet');
  // …and then read, as the panel and the import both do.
  const afterClear = store.read();
  assert.equal(afterClear.length, 1);
  assert.equal(afterClear[0].name, 'Old Tent',
    'this assertion documents the BUG: a one-sided clear leaves the old closet readable');
  assert.notDeepEqual(afterClear, IMPORTED);
});

test('clearing BOTH keys replaces: nothing resurrects', () => {
  const ls = fakeLs({
    td_gear_closet: JSON.stringify(OLD),
    trip_dialed_master_gear_cache: JSON.stringify(OLD),
  });
  const store = loadStore(ls);
  ls.removeItem('td_gear_closet');
  ls.removeItem('trip_dialed_master_gear_cache');
  const after = store.read();
  assert.deepEqual(after, [], 'with both keys gone the closet is genuinely empty');
  // And the imported list is what the user should then see.
  store.write(IMPORTED);
  const written = store.read();
  assert.equal(written.length, 1);
  assert.equal(written[0].name, 'New Tent');
});

test('the import’s Replace mode clears BOTH keys', () => {
  const at = IMPORT.indexOf('clearFirst && currentCategory');
  assert.notEqual(at, -1, 'the Replace-mode clear is missing');
  const seg = IMPORT.slice(at, at + 2600);
  assert.match(seg, /removeItem\('td_gear_closet'\)/, 'the primary must still be cleared');
  assert.match(seg, /removeItem\('trip_dialed_master_gear_cache'\)/,
    'the MIRROR must be cleared too — omitting it is the defect this test exists for');
  // The two clears must be in the same block; one in a sibling branch would
  // leave the same hole somewhere else.
  const blockEnd = seg.indexOf('\n      }');
  assert.ok(blockEnd > 0 && seg.indexOf("removeItem('trip_dialed_master_gear_cache')") < blockEnd,
    'both clears must live in the same Replace-mode block');
});

test('Replace mode comes from the mode radios, not a second checkbox', () => {
  // User request: remove the dialog's "Delete current gear data after a
  // successful import" checkbox. Replace mode already had a home — the
  // preview step's merge-vs-replace radios — so the dialog must not ship a
  // second control that can disagree with them.
  assert.equal(IMPORT.indexOf('onboarding-clear-first'), -1,
    'the legacy replace-mode checkbox is gone');
  assert.match(IMPORT, /function isClearFirst\(\) \{\s*return chosenImportMode === 'delete';/,
    'replace mode reads the one mode choice');
  assert.doesNotMatch(IMPORT, /applyImportModeToCheckbox/,
    'no seam writes a removed checkbox');
});

test('every clear in the app removes both keys', () => {
  // The asymmetry is the defect, so it is checked wherever a clear happens —
  // not only at the site that was wrong. `gearClosetData.mjs` already did it
  // twice, and it is pinned so the pattern cannot regress there either.
  // The invariant is EQUAL COUNTS, not "a clear must exist". Asserting that
  // every file clears at least once encoded an assumption about the current
  // shape of a file this work does not own — and it fired the moment a
  // concurrent refactor removed those clears entirely (0 and 0, which is
  // perfectly consistent). A file with no clears cannot violate lockstep; a
  // file with one clear and no mirror can, and that is the bug.
  for (const [name, src] of [['ImportDialog.html', IMPORT], ['gearClosetData.mjs', DATA]]) {
    const clears = [...src.matchAll(/removeItem\('td_gear_closet'\)/g)].length;
    const mirror = [...src.matchAll(/removeItem\('trip_dialed_master_gear_cache'\)/g)].length;
    assert.equal(mirror, clears,
      name + ': removes ' + clears + ' primary key(s) but only ' + mirror +
      ' mirror key(s) — a one-sided clear resurrects the old closet');
  }
});

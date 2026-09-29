/**
 * gear-closet-read-chain.tests.js — PR-SEP-6c, audit D7.
 *
 * Seven surfaces read the closet as `td_gear_closet || td_all_gear`. Four
 * others read `td_gear_closet || trip_dialed_master_gear_cache`, which is what
 * gearClosetStore reads. So the app had two answers to "what is in my closet",
 * differing in the FALLBACK key rather than the primary — invisible until the
 * primary is empty, at which point seven surfaces would show a stale closet
 * while the closet panel itself showed none.
 *
 * What made it a hazard rather than a legacy nicety: **nothing writes
 * `td_all_gear`** — not the app, not the server, not the storage registry. Any
 * value under it is a fossil of an older version, so every read of it could only
 * ever return stale data.
 *
 * It could not simply be deleted, though: a device whose only copy of the closet
 * ever lived under that key would lose it. So the store now reads it LAST and
 * migrates it forward once, and the seven readers read the canonical pair.
 *
 * These are the two properties that matter, asserted over the WHOLE tree rather
 * than per-file, because the defect was never that a file was wrong — it was
 * that the files disagreed with each other.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const KEY = 'td_gear_closet';
const MIRROR = 'trip_dialed_master_gear_cache';
const LEGACY = 'td_all_gear';

function filesWith(needle, dir) {
  try {
    return execFileSync('grep', ['-rl', needle, dir, '--include=*.mjs', '--include=*.html'],
      { encoding: 'utf8' }).trim().split('\n').filter(Boolean).map(rel).filter((f) => f && !/tests?/.test(f));
  } catch (e) { return (e.stdout || '').trim().split('\n').filter(Boolean).map(rel); }
}

// grep is given an ABSOLUTE path, so it returns absolute paths; callers join
// them onto ROOT, which double-prefixed. Return ROOT-relative instead — the
// first version read paths that did not exist.
function rel(f) { return f.startsWith(ROOT) ? f.slice(ROOT.length + 1) : f; }

test('no surface reads the dead legacy key any more', () => {
  const offenders = filesWith(`getItem('${LEGACY}')`, path.join(ROOT, 'src'))
    .concat(filesWith(`getItem('${LEGACY}')`, path.join(ROOT, 'js')));
  assert.deepEqual(offenders, [],
    'surfaces still read ' + LEGACY + ', which nothing writes: ' + offenders.join(', '));
});

test('nothing writes the legacy key either (the reason it is a hazard)', () => {
  // Stated as a test, not an assumption: if a writer ever reappears, the
  // "dead key" reasoning above is void and this needs revisiting.
  const writers = filesWith(`setItem('${LEGACY}'`, path.join(ROOT, 'src'))
    .concat(filesWith(`setItem('${LEGACY}'`, path.join(ROOT, 'js')));
  assert.deepEqual(writers, [],
    LEGACY + ' is being written again: ' + writers.join(', ') + ' — revisit the migration reasoning');
});

test('the store reads the legacy key LAST, never ahead of the canonical pair', () => {
  const s = fs.readFileSync(path.join(ROOT, 'src', 'stores', 'gearClosetStore.mjs'), 'utf8');
  // The store reads through its own constants (KEY / MIRROR_KEY / LEGACY_KEY),
  // not literals — the first version searched for the literal string and could
  // not find its own subject.
  const primaryAt = s.indexOf('getItem(KEY)');
  const mirrorAt = s.indexOf('getItem(MIRROR_KEY)');
  const legacyAt = s.indexOf('getItem(LEGACY_KEY)');
  assert.ok(primaryAt > -1 && mirrorAt > -1 && legacyAt > -1, 'the read chain is missing a key');
  assert.ok(primaryAt < mirrorAt, 'the primary key must be read first');
  assert.ok(mirrorAt < legacyAt,
    LEGACY + ' must be the LAST resort — reading it before the canonical pair would ' +
    'resurrect stale data for a closet that is legitimately empty');
});

test('a legacy-only device is migrated forward, not dropped', () => {
  // The safety half. Deleting the fallback without this would have been data
  // loss traded for tidiness: a device whose only closet ever lived under the
  // legacy key would have found it gone.
  const s = fs.readFileSync(path.join(ROOT, 'src', 'stores', 'gearClosetStore.mjs'), 'utf8');
  assert.match(s, /fromLegacy && parsed && parsed\.length/,
    'a legacy read must trigger the forward migration');
  const mig = s.slice(s.indexOf('if (fromLegacy'));
  assert.match(mig, /setItem\(KEY, json\)/, 'the migration must write the primary key');
  assert.match(mig, /setItem\(MIRROR_KEY, json\)/, 'and the mirror — the pair stays in lockstep');
});

test('every closet reader now uses ONE chain', () => {
  // The whole point: no two surfaces may answer the question differently.
  const readers = filesWith(`getItem('${KEY}'`, path.join(ROOT, 'src'))
    .concat(filesWith(`getItem('${KEY}'`, path.join(ROOT, 'js')));
  assert.ok(readers.length >= 10, 'expected the readers to still be there, found ' + readers.length);
  const wrong = [];
  for (const f of readers) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    // Every chain that reads the primary must fall back to the mirror.
    for (const m of s.matchAll(new RegExp(`getItem\\('${KEY}'\\)([^;]{0,120})`, 'g'))) {
      const after = m[1];
      if (after.includes(`getItem('${MIRROR}'`) || after.includes('getItem(MIRROR_KEY)')) continue;
      if (/^\s*(\)|;|\s*$)/.test(after)) continue;   // reads the primary alone — fine
      wrong.push(f);
    }
  }
  assert.deepEqual([...new Set(wrong)], [],
    'these read the primary and then something OTHER than the mirror: ' + [...new Set(wrong)].join(', '));
});

test('the two keys are still written as a pair everywhere they are written', () => {
  // The migration added a write site; it must not have introduced an asymmetry.
  const writers = filesWith(`setItem('${KEY}'`, path.join(ROOT, 'src'))
    .concat(filesWith(`setItem('${KEY}'`, path.join(ROOT, 'js')));
  for (const f of writers) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const a = (s.match(new RegExp(`setItem\\('${KEY}'`, 'g')) || []).length;
    const b = (s.match(new RegExp(`setItem\\('${MIRROR}'`, 'g')) || []).length;
    assert.equal(a, b, f + ': writes ' + a + ' primary but ' + b + ' mirror — asymmetric');
  }
});

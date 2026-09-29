/**
 * GearClosetPanel.persist-pair.tests.js — the closet's TWO storage keys must
 * never be written apart.
 *
 * WHY (user report: "I deleted all the gear closet items (67) and the app showed
 * that everything was removed… next time I open the app I still see like 53
 * items in the gear closet"): the closet is persisted under BOTH
 * `td_gear_closet` and `trip_dialed_master_gear_cache`, and `_readItems` falls
 * back from the first to the second. A writer that updated only the FIRST key
 * re-diverged a pair the delete had just cleared, and because the read PREFERS
 * the first key, the resurrected half was the one that won on the next boot.
 *
 * The delete paths already wrote both; the background-resolve writer and the
 * item-merge writer did not. Both now go through `_persistCloset`, the one
 * writer for the pair.
 *
 * This is a SOURCE invariant, deliberately: the failure is a property of the
 * file, not of one render, and a runtime test would only exercise whichever
 * path it happened to call. It fails if any `setItem('td_gear_closet', …)` is
 * not immediately followed by the cache key — which is the exact shape that let
 * a confirmed delete come back.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, 'GearClosetPanel.mjs');
const KEY = "setItem('td_gear_closet'";
const CACHE = "setItem('trip_dialed_master_gear_cache'";

test('no writer updates td_gear_closet without the cache key beside it', () => {
  const src = fs.readFileSync(SRC, 'utf8');
  const lines = src.split('\n');
  const offenders = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf(KEY) === -1) continue;
    // `_persistCloset` is the one writer for the pair and is allowed to name
    // the primary key on its own; every OTHER site must pair it.
    const fnStart = lines.slice(0, i).reverse().findIndex((l) => /^  function /.test(l));
    const fnName = fnStart === -1 ? '' : (lines[i - fnStart] || '').trim();
    if (/_persistCloset/.test(fnName)) continue;
    // The cache write must be close behind: the two are a pair, not a coincidence.
    const window = lines.slice(i, i + 4).join('\n');
    if (window.indexOf(CACHE) === -1) {
      offenders.push((i + 1) + ': ' + lines[i].trim().slice(0, 90));
    }
  }
  assert.deepEqual(offenders, [],
    'every td_gear_closet write must be paired with trip_dialed_master_gear_cache ' +
    '(an unpaired write is what resurrected a deleted closet on the next boot):\n' +
    offenders.join('\n'));
});

test('the pair is read with the same precedence the writer keeps', () => {
  const src = fs.readFileSync(SRC, 'utf8');
  assert.ok(
    /getItem\('td_gear_closet'\)\s*\|\|\s*window\.localStorage\.getItem\('trip_dialed_master_gear_cache'\)/.test(src),
    'the read still prefers td_gear_closet — the precedence the writer pair relies on',
  );
});

test('an EMPTY cachedGearItems does not shadow the persisted closet', () => {
  // The read rule the export bug exposed. `Array.isArray([])` is true, so the
  // old guard let an emptied in-memory global shadow storage forever: the panel
  // displayed items from elsewhere while every `_readItems()` caller - including
  // the exporter - got []. Pinned on the source because the failure is a
  // property of the guard, not of one render.
  const src = fs.readFileSync(SRC, 'utf8');
  assert.ok(
    /Array\.isArray\(window\.cachedGearItems\) && window\.cachedGearItems\.length/.test(src),
    'the cachedGearItems fast path is guarded on LENGTH, not just isArray - an empty ' +
    'global must fall through to the persisted copy or the export reads empty',
  );
});

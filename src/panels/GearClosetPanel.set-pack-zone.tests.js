/**
 * GearClosetPanel.set-pack-zone.tests.js — the write the Pack Load Map asks for.
 *
 * The load map's "Move to" control cannot perform the move itself, and the
 * reason is the whole point of this suite: a gear item's edit payload is a FULL
 * field set, not a patch. `editGearItemServer` mirrors whatever row it is handed
 * into the Master Gear sheet, so a caller that sent `{ name, packZone }` would
 * blank the item's category, subcategory, weight, brand — every column it did
 * not know about. That is why the control calls `GearClosetPanel.setPackZone`
 * and this panel builds the payload through its own `_itemToEditVocabulary`.
 *
 * So these assertions are about the PAYLOAD as much as the zone: the object
 * handed to the transport must be the vocabulary the panel built (identical
 * object, every field intact), the local cache and the persisted pair must be
 * written through the panel's own seams, and every refusal path must return
 * false WITHOUT writing anything.
 *
 * Behavioural, not source-shaped: the function body is extracted and run
 * against stubs, the same way the other closet suites reach a seam inside the
 * module's IIFE. A source regex would pass on a function that no longer runs.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');

/** The braces-block that follows `marker`, so the test runs the REAL body. */
function bodyOf(src, marker) {
  const at = src.indexOf(marker);
  assert.notEqual(at, -1, 'not found in GearClosetPanel.mjs: ' + marker);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
  }
  throw new Error('unbalanced block: ' + marker);
}

const BODY = bodyOf(SRC, 'setPackZone: function (name, zone)');

/** A version of the whole edit vocabulary — every field the sheets mirror
 *  writes. The test asserts the zone change cannot cost any of them. */
function fullVocabulary(item) {
  return {
    item: item.name,
    name: item.name,
    category: item.category,
    subcategory: item.subcategory,
    weight: item.weight,
    weightType: item.weightType,
    brand: item.brand,
    notes: item.notes,
    activity: item.activity,
    essential: item.essential,
    packZone: item.packZone,
    layer: item.layer,
    qty: item.qty,
    owned: item.owned,
    consumable: item.consumable,
    worn: item.worn,
  };
}

/**
 * Run the extracted body with stubs for everything it reaches for. `opts.items`
 * is what `_readItems` returns; `opts.api` absent means no transport at all,
 * which is the offline path.
 */
function makeSeam(opts = {}) {
  const calls = { persisted: [], notified: 0, rpc: [], mounted: 0 };
  const items = opts.items || [];
  const vocabs = [];
  const win = { cachedGearItems: null };
  if (opts.api !== false) {
    win.API = {
      rpc: function (method, name, payload) {
        calls.rpc.push({ method: method, name: name, payload: payload });
        return Promise.resolve({ ok: true });
      },
    };
  }
  if (opts.slotEl) win.GearClosetPanel = { _slotEl: opts.slotEl };

  const fn = new Function(
    'window', '_readItems', '_itemToEditVocabulary', '_persistCloset',
    '_notifyGearChanged', 'mount',
    'return function setPackZone(name, zone) {' + BODY + '};',
  )(
    win,
    function () {
      if (opts.readThrows) throw new Error('storage exploded');
      return items;
    },
    function (it) {
      const v = fullVocabulary(it);
      vocabs.push(v);
      return v;
    },
    function (list) { calls.persisted.push(list); },
    function () { calls.notified += 1; },
    function () { calls.mounted += 1; },
  );

  return { fn, calls, win, items, vocabs };
}

const TENT = {
  name: 'Tent', category: 'Shelter', subcategory: 'Tents', weight: 1800,
  weightType: 'g', brand: 'Big Agnes', notes: 'two pegs bent', activity: 'Backpacking',
  essential: true, packZone: 'core', layer: 'block', qty: 1, owned: true,
  consumable: false, worn: false,
};

test('a move writes the zone through the panel\'s own cache and pair writer', () => {
  const s = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))] });
  const ok = s.fn('Tent', 'lid');

  assert.equal(ok, true, 'a row the closet holds must report the move succeeded');
  assert.equal(s.items[0].packZone, 'lid', 'the item carries the new zone');
  assert.equal(s.win.cachedGearItems, s.items,
    'the cached list the closet AND the map read must be the same array, updated in place');
  assert.equal(s.calls.persisted.length, 1,
    'exactly one persist — a second writer of the pair is the bug that resurrected a deleted closet');
  assert.equal(s.calls.persisted[0], s.items, 'persisted the list it just changed, not a copy');
  assert.equal(s.calls.notified, 1, 'the closet tells its listeners once, so the map repaints');
});

test('the transport gets the FULL edit vocabulary, not a packZone patch', () => {
  const s = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))] });
  s.fn('Tent', 'lid');

  assert.equal(s.calls.rpc.length, 1, 'one remote write');
  const call = s.calls.rpc[0];
  assert.equal(call.method, 'editGearItemServer', 'the closet\'s own item-edit method');
  assert.equal(call.name, 'Tent', 'addressed by name, which is what that method takes');
  assert.equal(call.payload, s.vocabs[0],
    'the payload must BE the vocabulary the panel built — a hand-built object here is how columns get blanked');
  assert.equal(call.payload.packZone, 'lid', 'and it carries the move');

  // The fields a partial payload would silently clear. Asserted by VALUE, so a
  // vocabulary that stops shipping one of them fails here rather than in a
  // user's sheet.
  for (const key of ['category', 'subcategory', 'weight', 'weightType', 'brand', 'notes']) {
    assert.equal(call.payload[key], TENT[key], key + ' must survive the move');
  }
});

test('an empty zone means "no opinion" — the layer decides again', () => {
  const s = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))] });
  assert.equal(s.fn('Tent', ''), true, 'clearing a zone is a move, not a refusal');
  assert.equal(s.vocabs[0].packZone, undefined,
    'an empty zone must reach the payload as undefined, not as the string "" — ' +
    'the sheets mirror would otherwise persist a bogus zone id');
  assert.equal(s.items[0].packZone, undefined, 'and the local item agrees');
});

test('a zone is normalised, so a decorated value cannot become a second zone id', () => {
  const s = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))] });
  s.fn('Tent', '  LiD  ');
  assert.equal(s.items[0].packZone, 'lid', 'trimmed and lowercased at the seam');
});

test('a row the closet does not hold is refused without a write', () => {
  const s = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))] });
  const ok = s.fn('Trekking Poles', 'lid');

  assert.equal(ok, false, 'a plan-derived placeholder cannot be moved');
  assert.equal(s.calls.persisted.length, 0, 'nothing persisted');
  assert.equal(s.calls.notified, 0, 'nothing announced');
  assert.equal(s.calls.rpc.length, 0, 'and no remote write for a row that is not there');
  assert.equal(s.items[0].packZone, 'core', 'the real item is untouched');
});

test('an empty closet is refused rather than treated as a match', () => {
  const s = makeSeam({ items: [] });
  assert.equal(s.fn('Tent', 'lid'), false);
  assert.equal(s.calls.persisted.length, 0);
  assert.equal(s.calls.rpc.length, 0);
});

test('a failed read fails closed', () => {
  const s = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))], readThrows: true });
  assert.equal(s.fn('Tent', 'lid'), false, 'a throwing read must not look like success');
  assert.equal(s.calls.rpc.length, 0);
});

test('offline, the local write still lands', () => {
  const s = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))], api: false });
  assert.equal(s.fn('Tent', 'lid'), true,
    'no transport must not lose a move the user asked for — the cache is the source of truth until the next fetch');
  assert.equal(s.items[0].packZone, 'lid');
  assert.equal(s.calls.persisted.length, 1);
});

test('the panel is remounted only when it is on screen', () => {
  const off = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))] });
  off.fn('Tent', 'lid');
  assert.equal(off.calls.mounted, 0,
    'with no mounted slot the move must not try to render into nothing');

  const on = makeSeam({ items: [JSON.parse(JSON.stringify(TENT))], slotEl: { id: 'slot' } });
  on.fn('Tent', 'lid');
  assert.equal(on.calls.mounted, 1, 'a visible closet repaints with the new zone');
});

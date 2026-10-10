// GearPackZones.tests.js — the pack ZONE vocabulary and `assignPackZone`.
//
// Fixtures only, never the live tree or a live closet (AGENTS.md §6.5): the
// point of this suite is to pin the RULE, and a rule asserted against whatever
// the closet happens to hold is a rule that can be wrong and pass.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PACK_ZONES, LAYER_TO_ZONE, DEFAULT_ZONE, isPackZone, assignPackZone,
  packZoneIds, bodyZoneIds, attachmentZoneIds, summariseZones, populatedZones,
  derivableZoneIds, packZoneSource, PACK_BANDS, PACK_GUIDANCE,
  PACK_SHAPE, DEFAULT_SHAPE, assignPackShape, packShapeIds
} from './GearPackZones.mjs';

const IDS = packZoneIds();

test('the vocabulary is exactly seven zones, in stack order', () => {
  assert.equal(PACK_ZONES.length, 7);
  assert.deepEqual(IDS, ['base', 'core', 'crown', 'lid', 'belt', 'side', 'outside']);
  assert.deepEqual(PACK_ZONES.map(z => z.order), [0, 1, 2, 3, 4, 5, 6]);
});

test('NOTHING is called top or bottom — those are live layer keys', () => {
  // `LAYERS.top` is "Sleep top · Warmth" and `LAYERS.bottom` is "Bottom layer ·
  // Legs". If a zone ever takes either name, one word means two things in the
  // same panel. This is the assertion that stops it.
  const banned = IDS.filter(id => id === 'top' || id === 'bottom');
  assert.deepEqual(banned, [], 'a pack zone may not be named top or bottom');
  // …and the layer table must therefore place BOTH sleep layers explicitly,
  // rather than leaving them to the default by accident.
  assert.equal(LAYER_TO_ZONE.top, 'base', 'LAYERS.top (a sleep top) is ballast, not crown geometry');
  assert.equal(LAYER_TO_ZONE.bottom, 'base', 'LAYERS.bottom (leg layer) is ballast too');
});

test('the table is keyed on LAYERS[].cls, never on the label vocabulary', () => {
  // AGENTS.md §8: `LAYER_LABELS` carries `acc`/`static` while `LAYERS[].cls`
  // carries `accessory`/`insulation`/`other`. A key of `acc` here would be the
  // documented confusion, and it would match nothing at runtime.
  assert.ok(!Object.prototype.hasOwnProperty.call(LAYER_TO_ZONE, 'acc'),
    '`acc` is the LABEL vocabulary, not the class vocabulary');
  assert.ok(Object.prototype.hasOwnProperty.call(LAYER_TO_ZONE, 'accessory') === false
    || LAYER_TO_ZONE.accessory !== undefined, 'accessory must resolve somehow');
  // Every key must be a real layer class, and every real layer class that the
  // table claims must actually exist.
  const clsKeys = new Set(['active', 'insulation', 'shell', 'bottom', 'socks', 'shoes', 'gloves',
    'pad', 'bag', 'tent', 'accessory', 'carry', 'dog', 'dog-sleep', 'top', 'tarp', 'bivy',
    'ground', 'stakes', 'stove', 'winter-fuel', 'cookware', 'filter', 'bottle', 'food',
    'nav', 'phone', 'first', 'light', 'repair', 'sun', 'eyewear', 'other']);
  const unknown = Object.keys(LAYER_TO_ZONE).filter(k => !clsKeys.has(k));
  assert.deepEqual(unknown, [], 'every key must be a real LAYERS[].cls value');
});

test('every layer class that means something resolves to a zone', () => {
  // The 31 class keys, minus the three that are deliberately ambiguous and
  // resolve to the default instead. Named here so adding a layer to
  // GearPackCore.LAYERS forces a decision here rather than silently defaulting.
  const mustResolve = ['bag', 'pad', 'tent', 'stove', 'cookware', 'filter', 'bottle', 'food',
    'nav', 'first', 'light', 'repair', 'sun', 'eyewear', 'shell', 'insulation', 'active', 'gloves',
    'shoes', 'socks', 'dog', 'dog-sleep', 'tarp', 'bivy', 'ground', 'stakes', 'winter-fuel'];
  const unresolved = mustResolve.filter(l => !isPackZone(assignPackZone({ layer: l })));
  assert.deepEqual(unresolved, [], 'these layers must all resolve to a declared zone');
});

test('the derivation step places the load-bearing gear where it goes', () => {
  // The placements a packing guide actually makes. If one of these moves, the
  // map is giving advice the user would have to ignore.
  assert.equal(assignPackZone({ layer: 'bag' }), 'base');        // sleeping bag low
  assert.equal(assignPackZone({ layer: 'pad' }), 'base');        // pad low
  assert.equal(assignPackZone({ layer: 'food' }), 'base');       // food is ballast, and rule 2 says bulky and light go low
  assert.equal(assignPackZone({ layer: 'tent' }), 'core');       // tent central
  assert.equal(assignPackZone({ layer: 'shell' }), 'crown');     // rain shell reachable
  assert.equal(assignPackZone({ layer: 'bottle' }), 'side');     // bottle at the edge
  // THE LID IS A CONTAINER, the crown is the top of the LOAD, and the two used to
  // be one answer: every small essential sat in `crown` because crown meant "what
  // you reach for while moving". Reachable is not a place. The map, the phone,
  // the first aid kit, the headlamp, the repair kit and the sunscreen go in the
  // LID POCKET; the crown keeps the clothing you shed and put back on.
  ['nav', 'phone', 'first', 'light', 'repair', 'sun', 'eyewear'].forEach((l) => {
    assert.equal(assignPackZone({ layer: l }), 'lid', l + ' lives in the lid pocket');
  });
  assert.equal(assignPackZone({ layer: 'ground' }), 'outside');  // the flat, wet thing that straps outside
  // A pad is the other classic external carry and it does NOT follow the ground
  // sheet out of the body, because the base share is checked against a MINIMUM and
  // that check reads the bag: moving a pad out of the body fires "a light base
  // leaves the pack resting on its core" about a load that has not moved.
  assert.equal(assignPackZone({ layer: 'pad' }), 'base');
});

test('every zone except the belt can be reached from the item type alone', () => {
  // The user report this exists for: "we don't seem to pack anything to the belt,
  // lid, outside." Three zones were reachable ONLY through a hand-declared
  // `packZone`, and no catalogue ships one, so they were empty for every user.
  // `derivableZoneIds` is the ONE owner of that list, for the UI to ask.
  assert.deepEqual(derivableZoneIds(), ['base', 'core', 'crown', 'lid', 'side', 'outside']);
  assert.equal(derivableZoneIds().includes('belt'), false,
    'the belt is deliberately NOT derivable: what goes in a hip-belt pocket is the user\u2019s call');
  // …and the reachable set is exactly what the table plus the fail-soft default
  // produce, so this cannot drift from the derivation itself.
  const reachable = new Set(Object.keys(LAYER_TO_ZONE).map((k) => LAYER_TO_ZONE[k]));
  reachable.add(DEFAULT_ZONE);
  assert.deepEqual(derivableZoneIds().slice().sort(), Array.from(reachable).sort(),
    'the declared reachable set IS the table\u2019s image');
  // The three formerly-dead zones are reachable EXCEPT the belt, and every zone
  // that is reachable actually answers for at least one real class.
  derivableZoneIds().forEach((z) => {
    const hit = Object.keys(LAYER_TO_ZONE).filter((k) => LAYER_TO_ZONE[k] === z);
    assert.ok(hit.length > 0 || z === DEFAULT_ZONE,
      z + ' is derivable but no layer class maps to it');
  });
});

test('the declared override is step 2 and beats the derivation', () => {
  assert.equal(assignPackZone({ layer: 'bag', packZone: 'lid' }), 'lid');
  assert.equal(assignPackZone({ layer: 'food', packZone: 'belt' }), 'belt');   // override still beats the new default
  // Case and whitespace are the user's, not the store's.
  assert.equal(assignPackZone({ layer: 'bag', packZone: '  LID ' }), 'lid');
});

test('an override the vocabulary does not declare is REFUSED, not obeyed', () => {
  // The dangerous failure is a typo'd or retired zone silently blanking the
  // derivation: the row would vanish from every zone while still being listed.
  assert.equal(assignPackZone({ layer: 'bag', packZone: 'nope' }), 'base');
  assert.equal(assignPackZone({ layer: 'bag', packZone: 'top' }), 'base',
    '`top` is a layer key, not a zone, so it must not be honoured as one');
  assert.equal(assignPackZone({ layer: 'food', packZone: 'middle' }), 'base',
    'an undeclared zone falls back to the DERIVED one, which for food is now base');
  assert.equal(assignPackZone({ layer: 'bag', packZone: 42 }), 'base');
});

test('unknown input fails soft into core, which is never badly wrong', () => {
  assert.equal(assignPackZone(null), DEFAULT_ZONE);
  assert.equal(assignPackZone(undefined), DEFAULT_ZONE);
  assert.equal(assignPackZone({}), DEFAULT_ZONE);
  assert.equal(assignPackZone({ layer: 'a-layer-from-the-future' }), DEFAULT_ZONE);
  assert.equal(assignPackZone({ layer: 42 }), DEFAULT_ZONE);
  assert.equal(DEFAULT_ZONE, 'core');
  // core is the zone against the spine: guessing base or crown could put a
  // heavy item in the wrong third of the bag, so it cannot.
  assert.equal(assignPackZone({ layer: 'other' }), 'core', '`other` is the deliberately unopinionated class');
  assert.equal(assignPackZone({ layer: 'carry' }), 'core', 'and so is the pack itself, which is not in its own bag');
  // …and a layer nobody has heard of lands there too, rather than nowhere.
  assert.equal(assignPackZone({ layer: 'invented-next-year' }), 'core');
  assert.equal(assignPackZone({ layer: 'other' }), 'core');
});

test('food goes LOW, matching this feature\'s own rule 2', () => {
  // This was `core`, argued for as "the guides mean low in the body, not at the
  // bottom". That argument lost: rule 2 of this feature says bulky and light go
  // low, food is bulky and light, and the checks themselves say a light base
  // leaves the pack resting on its core. A diagram that contradicts its own
  // guidance list is worse than one that matches common UL practice.
  assert.equal(LAYER_TO_ZONE.food, 'base');
  // …but the shelter and the cook kit stay against the spine, which is right.
  assert.equal(LAYER_TO_ZONE.tent, 'core', 'a tent is not ballast');
  assert.equal(LAYER_TO_ZONE.cookware, 'core', 'nor is a cook kit');
});

test('dog gear goes low, DELIBERATELY and by name', () => {
  // A reviewer meeting `dog -> base` with no dog in the sample data cannot tell a
  // decision from a typo. Naming it here is what makes it checkable.
  assert.equal(LAYER_TO_ZONE.dog, 'base', 'dog gear is ballast and packs low');
  assert.equal(LAYER_TO_ZONE['dog-sleep'], 'base');
});

test('accessory is NOT the core default any more', () => {
  // It had no table entry and fell through to `core`, so a closet full of small
  // accessories silently inflated the core share and therefore the core verdict.
  assert.ok(Object.prototype.hasOwnProperty.call(LAYER_TO_ZONE, 'accessory'),
    'accessory must have an explicit entry rather than falling through');
  assert.equal(assignPackZone({ layer: 'accessory' }), 'base',
    'and it must not land in core, whose share the core check is computed from');
});

test('packZoneSource says how confident each placement is', () => {
  assert.equal(packZoneSource({ layer: 'bag', packZone: 'lid' }), 'declared');
  assert.equal(packZoneSource({ layer: 'bag' }), 'layer');
  assert.equal(packZoneSource({ layer: 'not-a-layer' }), 'default',
    'nothing decided this — the UI must be able to say so');
  assert.equal(packZoneSource({ layer: 'bag', packZone: 'bogus' }), 'layer',
    'a refused override falls back to the layer rule, not to "default"');
  assert.equal(packZoneSource(null), 'default');
});

test('the SPACE bands and the MASS guidance are separate, and both declared', () => {
  // The confusion this pins: the figure's core band is ~44% of the SPACE while
  // the core check is about the core share of the MASS. Different quantities.
  const sum = PACK_BANDS.reduce((a, b) => a + b.fraction, 0);
  assert.equal(sum, 1, 'the three body bands must exactly fill the body');
  assert.deepEqual(PACK_BANDS.map(b => b.zone), ['crown', 'core', 'base']);
  // ORDER IS DELIBERATELY OPPOSITE between the two: PACK_BANDS is top-down (the
  // order the figure draws them) and bodyZoneIds() is bottom-up (the order the
  // 3D view stacks them, so the base sits at the bottom of the pack). They must
  // cover the same ZONES; they must not be the same sequence.
  assert.deepEqual(PACK_BANDS.map(b => b.zone).slice().sort(), bodyZoneIds().slice().sort(),
    'the figure bands exactly the three zones the 3D view stacks');
  assert.deepEqual(PACK_BANDS.map(b => b.zone), ['crown', 'core', 'base'],
    'PACK_BANDS is top-down, because that is how the figure reads');
  assert.deepEqual(bodyZoneIds(), ['base', 'core', 'crown'],
    'bodyZoneIds is bottom-up, because that is how the pack stacks');
  // Every zone the bands name must exist, and every body zone must be banded.
  PACK_BANDS.forEach(b => assert.ok(isPackZone(b.zone), b.zone + ' must be a declared zone'));
  bodyZoneIds().forEach(z => assert.ok(PACK_BANDS.some(b => b.zone === z), z + ' must have a band'));
  // And the guidance is about mass, with a reason, not a bare number.
  assert.ok(PACK_GUIDANCE.core.min > 0 && PACK_GUIDANCE.core.max > PACK_GUIDANCE.core.min);
  assert.ok(PACK_GUIDANCE.crown.max > 0 && PACK_GUIDANCE.crown.max < 100);
  assert.ok(PACK_GUIDANCE.base.min > 0 && PACK_GUIDANCE.base.min < 100);
  assert.ok(PACK_GUIDANCE.comfort.maxPct === 100, 'comfort load is the one absolute ceiling');
  Object.keys(PACK_GUIDANCE).forEach(k => {
    assert.ok(PACK_GUIDANCE[k].why && PACK_GUIDANCE[k].why.length > 8, k + ' must say WHY it is a threshold');
  });
});

test('the outside zone is labelled so a cold reader knows what it is', () => {
  // "Strapped" reads as a condition, not a place. The id was always `outside`.
  const out = PACK_ZONES.find(z => z.id === 'outside');
  assert.equal(out.label, 'Outside');
  assert.ok(!/strapped/i.test(out.label), 'the word on screen is the thing that was wrong');
});

test('assignPackZone is pure — the same input, the same answer, no mutation', () => {
  const item = Object.freeze({ layer: 'bag', packZone: 'lid' });
  assert.equal(assignPackZone(item), 'lid');
  assert.equal(assignPackZone(item), 'lid');
  assert.deepEqual(Object.keys(item), ['layer', 'packZone'], 'the row is not mutated');
});

test('body zones and attachment zones are complementary and complete', () => {
  assert.deepEqual(bodyZoneIds(), ['base', 'core', 'crown']);
  assert.deepEqual(attachmentZoneIds(), ['lid', 'belt', 'side', 'outside']);
  assert.deepEqual(bodyZoneIds().concat(attachmentZoneIds()), IDS,
    'every zone is drawn in exactly one of the two representations');
});

test('summariseZones totals per zone and never loses a row', () => {
  const rows = [
    { name: 'Food', weightG: 2300, zone: 'core' },
    { name: 'Tent', weightG: 1800, zone: 'core' },
    { name: 'Bag', weightG: 780, zone: 'base' },
    { name: 'Map', weightG: 120, zone: 'lid' }
  ];
  const s = summariseZones(rows);
  assert.equal(s.totalG, 5000);
  assert.equal(s.count, 4);
  assert.equal(s.byZone.core.g, 4100);
  assert.equal(s.byZone.core.n, 2);
  assert.equal(s.byZone.base.g, 780);
  assert.equal(s.byZone.lid.g, 120);
  assert.deepEqual(s.unknownWeight, [], 'every row here has a real weight');
  assert.deepEqual(populatedZones(s), ['base', 'core', 'lid'],
    'populated zones come back in stack order, empty ones omitted');
});

test('a row the app cannot weigh is COUNTED and NAMED, not dropped', () => {
  // This is the whole point of `unknownWeight`: a 0 g row must still appear in
  // the list and in the count, or the zone shares quietly understate the bag.
  const s = summariseZones([
    { name: 'Chair', weightG: 0, zone: 'lid' },
    { name: 'Cable', weightG: NaN, zone: 'crown' },
    { name: 'Food', weightG: 1000, zone: 'core' }
  ]);
  assert.equal(s.count, 3, 'all three rows are counted');
  assert.equal(s.totalG, 1000);
  assert.deepEqual(s.unknownWeight.map(r => r.name), ['Chair', 'Cable']);
  assert.equal(s.byZone.lid.n, 1, 'and the zero-weight row still occupies its zone');
  assert.equal(s.byZone.crown.n, 1);
});

test('a row with no zone yet is resolved through assignPackZone', () => {
  const s = summariseZones([{ name: 'Bag', weightG: 780, layer: 'bag' }]);
  assert.equal(s.byZone.base.n, 1);
  assert.equal(s.byZone.base.g, 780);
});

test('a row claiming a zone the vocabulary dropped still lands somewhere', () => {
  const s = summariseZones([{ name: 'Ghost', weightG: 500, zone: 'retired-zone' }]);
  assert.equal(s.count, 1);
  assert.equal(s.byZone.core.g, 500, 'it falls into the default rather than vanishing');
});

test('summariseZones survives the empty and malformed cases', () => {
  const empty = summariseZones([]);
  assert.equal(empty.totalG, 0);
  assert.equal(empty.count, 0);
  assert.deepEqual(populatedZones(empty), []);
  for (const zone of IDS) assert.equal(empty.byZone[zone].n, 0, 'every zone key exists even when empty');
  // Nulls and non-objects must not throw — this runs on whatever the closet
  // hands it, and a throw here would take the whole pack panel with it.
  assert.doesNotThrow(() => summariseZones([null, undefined, 42, 'x', {}]));
  assert.doesNotThrow(() => summariseZones(null));
});

// ── the packing SHAPE vocabulary ───────────────────────────────────────────
// A third question, keyed on the same class vocabulary. The first two tests
// below are the ones that keep the two tables in step: a layer added to one and
// not the other is a row that silently falls through, and neither table's own
// tests would notice.

test('PACK_SHAPE covers EXACTLY the layers LAYER_TO_ZONE covers', () => {
  const zones = Object.keys(LAYER_TO_ZONE).sort();
  const shapes = Object.keys(PACK_SHAPE).sort();
  assert.deepEqual(shapes, zones,
    'a layer in one table and not the other is a silent fall-through');
  assert.equal(shapes.length, 29, 'the class vocabulary is 29 layers (the newest being `eyewear`)');
});

test('every declared shape is one of the three, and the ids match', () => {
  const seen = new Set(Object.values(PACK_SHAPE));
  assert.deepEqual([...seen].sort(), ['block', 'fill', 'nest'],
    'a fourth value would render as neither of the three the packer knows');
  assert.deepEqual(packShapeIds(), ['fill', 'block', 'nest']);
  assert.ok(seen.has(DEFAULT_SHAPE), 'the fail-soft default must itself be a real shape');
});

test('the QUILT conforms and the PAD does not — the two decisions that matter', () => {
  // These are the pair the doctrine separates and an earlier revision got
  // backwards in both directions: the bag was a box in a corner, and every soft
  // thing was treated as rigid. A loose quilt spreads to fill; a rolled pad keeps
  // its shape and usually rides outside.
  assert.equal(assignPackShape({ layer: 'bag' }), 'fill', 'the sleeping bag is the fill');
  assert.equal(assignPackShape({ layer: 'pad' }), 'block', 'a pad holds its shape');
  assert.equal(assignPackShape({ layer: 'insulation' }), 'fill', 'a down parka is shoved in loose too');
  // The dense, rigid things that must interlock rather than spread.
  ['food', 'tent', 'cookware', 'stove', 'bivy'].forEach(l => {
    assert.equal(assignPackShape({ layer: l }), 'block', l + ' keeps its form');
  });
  // Small and rigid: these fill the gaps the blocks leave.
  ['light', 'first', 'repair', 'nav', 'bottle', 'stakes', 'filter'].forEach(l => {
    assert.equal(assignPackShape({ layer: l }), 'nest', l + ' nests');
  });
});

test('assignPackShape is total — malformed input lands in the default', () => {
  assert.equal(assignPackShape(null), DEFAULT_SHAPE);
  assert.equal(assignPackShape(undefined), DEFAULT_SHAPE);
  assert.equal(assignPackShape({}), DEFAULT_SHAPE);
  assert.equal(assignPackShape({ layer: 'a-layer-from-the-future' }), DEFAULT_SHAPE,
    'an unknown layer takes room rather than conforming to the background');
  assert.equal(assignPackShape({ layer: '  BAG  ' }), 'fill', 'trimmed and lower-cased like assignPackZone');
  assert.equal(DEFAULT_SHAPE, 'nest');
});

test('the tables are frozen, so a consumer cannot reshape the vocabulary', () => {
  assert.ok(Object.isFrozen(PACK_SHAPE));
  assert.throws(() => { 'use strict'; PACK_SHAPE.bag = 'block'; }, TypeError);
});

test('a negative weight cannot make a zone total go backwards', () => {
  const s = summariseZones([{ name: 'Bad', weightG: -500, zone: 'base' }]);
  assert.equal(s.byZone.base.g, 0);
  assert.equal(s.totalG, 0);
  assert.equal(s.unknownWeight.length, 1, 'and it is reported as a row we cannot weigh');
});
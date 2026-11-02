#!/usr/bin/env node
/**
 * Gear care: the facts a trip contributes, and the plan those facts produce.
 *
 * These are the rules, tested where they live — no DOM, no storage. A surface
 * test would only prove the modal opens; the questions that decide whether the
 * advice is RIGHT ("does an overnight trip get the sleep system?", "does a
 * synthetic puffy get the down instructions?") are answered here.
 */
import {
  plan, planForTrip, factsFromTrip, CARE_ORDER,
  DONE_KEY, stepId, tripKeyOf, doneMap, setDone, clearDone, progressOf, itemProgress
} from './gear-care.mjs';

let pass = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass++; } catch (err) { fails.push(name + ' — ' + err.message); }
}
function eq(a, b, msg) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) throw new Error((msg || 'values differ') + ' — got ' + sa + ', want ' + sb);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }

const ids = (list) => list.map((i) => i.id);

t('a day hike with nothing special carries no care items', () => {
  const items = planForTrip({
    draft: { activity: 'hike', durationDays: 0.1 },
    gearNames: ['Daypack 20-25 L', 'Sun Hat / Cap', 'Trail Pants / Shorts']
  });
  eq(ids(items), [], 'a day pack asks for no aftercare');
});

t('overnight brings the sleep system and the down item', () => {
  const items = planForTrip({ draft: { durationDays: 2, activity: 'hike' }, gearNames: [] });
  ok(ids(items).indexOf('sleep') !== -1, 'overnight plan includes the tent/sleep system');
  ok(ids(items).indexOf('down') !== -1, 'overnight plan includes the down item');
});

t('a down sleeping bag is recognized by its material, not by the word jacket', () => {
  const downBag = planForTrip({ draft: {}, gearNames: ['Down Sleeping Bag 0C'] });
  ok(ids(downBag).indexOf('down') !== -1, 'down sleeping bag → down care');
  const synthetic = planForTrip({ draft: {}, gearNames: ['Synthetic Puffy Jacket'] });
  eq(ids(synthetic).indexOf('down'), -1, 'a synthetic puffy must NOT get the down instructions');
});

t('wet weather brings the membrane item even with no shell in the list', () => {
  const items = planForTrip({ draft: {}, gearNames: [], wet: true });
  ok(ids(items).indexOf('membrane') !== -1, 'a wet trip asks for the membrane care');
});

t('the activity is a fact about the TRIP, from any shape the record holds it in', () => {
  // A walking trip whose closet happens to hold a bike lock or a bike tool was
  // handed chain-and-brake advice (user report: "it is showing some cycling
  // advice when the trip is just walking activity"): the bare word "bike" in
  // the gear list was enough to call the trip a ride.
  eq(ids(planForTrip({
    draft: { activity: 'hike' },
    gearNames: ['Bike lock', 'Bike multi-tool', 'Daypack 20-25 L']
  })).indexOf('bike'), -1, 'a hike stays a hike, whatever the closet holds');
  ok(ids(planForTrip({ draft: { activity: ['Cycling'] }, gearNames: [] })).indexOf('bike') !== -1,
    'an activity stored as a LIST still counts');
  ok(ids(planForTrip({ draft: { missionParams: { activity: 'Mountain biking' } }, gearNames: [] })).indexOf('bike') !== -1,
    'and so does one nested in the mission params');
});

t('a bike trip gets drivetrain care; a hike does not', () => {
  ok(ids(planForTrip({ draft: { activity: 'cycling' }, gearNames: [] })).indexOf('bike') !== -1,
    'cycling activity → bike care');
  eq(ids(planForTrip({ draft: { activity: 'hike' }, gearNames: [] })).indexOf('bike'), -1,
    'hiking activity → no bike care');
  ok(ids(planForTrip({ draft: {}, gearNames: ['Dog Collapsible Bowl'] })).indexOf('companion') !== -1,
    'a companion in the pack list → companion care');
});

t('every item carries a stable id, an icon, both locales’ keys and shipped English text', () => {
  const items = planForTrip({ draft: { durationDays: 2, activity: 'cycling' }, gearNames: ['Down Jacket', 'Waterproof Shell', 'Trail Boots'], wet: true });
  ok(items.length >= 5, 'the full trip gets a full plan (got ' + items.length + ')');
  const order = CARE_ORDER;
  let last = -1;
  for (const it of items) {
    ok(order.indexOf(it.id) !== -1, 'unknown id ' + it.id);
    ok(order.indexOf(it.id) > last, 'items follow CARE_ORDER (' + ids(items).join(',') + ')');
    last = order.indexOf(it.id);
    ok(it.icon && it.icon.length, it.id + ' has an icon');
    ok(/^care\.[a-z]+\.title$/.test(it.titleKey), it.id + ' has a title key');
    ok(/^care\.[a-z]+\.why$/.test(it.whyKey), it.id + ' has a why key');
    ok(it.steps.length >= 2, it.id + ' has at least two steps');
    for (const s of it.steps) {
      ok(/^care\.[a-z]+\.[a-z0-9]+$/.test(s.key), it.id + ' step key shape: ' + s.key);
      ok(s.text && s.text.length > 20, it.id + ' step carries readable English text');
    }
  }
});

t('the plan is pure — same facts, same plan, and the input is not mutated', () => {
  const facts = factsFromTrip({ draft: { durationDays: 2 }, gearNames: ['Down Quilt'] });
  const snapshot = JSON.stringify(facts);
  eq(plan(facts), plan(facts), 'two calls agree');
  eq(JSON.stringify(facts), snapshot, 'facts are not mutated');
});

t('factsFromTrip ignores non-name fields in the gear list', () => {
  const facts = factsFromTrip({ draft: {}, gearNames: [{ name: 'Trail Boots', wt: '900 g' }, null, 42] });
  ok(facts.boots === true, 'boots recognized from an object row');
  ok(facts.cycling === false, 'a numeric row contributes nothing');
});

t('a 12-hour day trip is not overnight; a 2-day trip is', () => {
  ok(factsFromTrip({ draft: { durationDays: 0.5 } }).overnight === false, '12h day trip stays a day trip');
  ok(factsFromTrip({ draft: { durationDays: 2 } }).overnight === true, '2-day trip is overnight');
});

// ── PROGRESS: the ticks a reader leaves on the plan ──────────────────────
//
// The store is TripDialedStorage's (js/trip-dialed-storage.mjs), so a fake with
// the same two verbs is enough to prove the CONTRACT: one document, keyed by
// trip, bounded, and never the caller's object.
function installFakeStorage() {
  const data = new Map();
  globalThis.window = {
    TripDialedStorage: {
      get: (k, fallback) => (data.has(k) ? JSON.parse(data.get(k)) : fallback),
      set: (k, v) => { data.set(k, JSON.stringify(v)); },
    },
  };
  return data;
}

const careItems = planForTrip({ draft: { durationDays: 2 }, gearNames: ['Down Sleeping Bag'] });

t('a tick is filed per trip and comes back ticked', () => {
  const data = installFakeStorage();
  const key = tripKeyOf({ id: 'trip-a' });
  eq(key, 'trip-a', 'the record id is the trip key');
  eq(progressOf(careItems, key), { done: 0, total: careItems.reduce((n, i) => n + i.steps.length, 0), pct: 0 },
    'an untouched plan starts at zero');
  setDone(key, stepId(careItems[0].id, 0), true);
  ok(doneMap(key)[stepId(careItems[0].id, 0)] === true, 'the step reads back ticked');
  ok(progressOf(careItems, key).done === 1, 'and the progress counts it');
  ok(doneMap('trip-b')[stepId(careItems[0].id, 0)] === undefined, 'another trip is untouched');
  ok(data.has(DONE_KEY), 'the document is written under the module\u2019s own key');
});

t('unticking and resetting both leave the plan clean', () => {
  installFakeStorage();
  const key = 'trip-c';
  setDone(key, stepId(careItems[0].id, 0), true);
  setDone(key, stepId(careItems[0].id, 0), false);
  eq(progressOf(careItems, key).done, 0, 'unticking removes the step');
  setDone(key, stepId(careItems[0].id, 1), true);
  clearDone(key);
  eq(doneMap(key), {}, 'Reset forgets the trip\u2019s ticks');
  eq(progressOf(careItems, key).done, 0, 'and the progress with it');
});

t('progress counts only steps THIS plan has', () => {
  installFakeStorage();
  const key = 'trip-d';
  // A step id the plan no longer contains (the trip stopped being wet, say).
  setDone(key, 'membrane:0', true);
  const dry = planForTrip({ draft: {}, gearNames: ['Trail Boots'] });
  eq(progressOf(dry, key).done, 0, 'a stale tick is not reported as progress');
  eq(itemProgress(dry[0], doneMap(key)), { done: 0, total: dry[0].steps.length },
    'nor counted inside an item');
});

t('a caller cannot mutate the store through doneMap', () => {
  installFakeStorage();
  const key = 'trip-e';
  setDone(key, stepId(careItems[0].id, 0), true);
  const copy = doneMap(key);
  copy[stepId(careItems[0].id, 0)] = false;
  ok(doneMap(key)[stepId(careItems[0].id, 0)] === true, 'the stored tick survives a mutated copy');
});

t('the document is bounded, and a trip key falls back to name + start date', () => {
  const data = installFakeStorage();
  for (let i = 0; i < 30; i++) setDone('trip-' + i, 'down:0', true);
  const doc = JSON.parse(data.get(DONE_KEY));
  ok(Object.keys(doc).length <= 24, 'at most the cap of trips is kept (got ' + Object.keys(doc).length + ')');
  ok(!doc['trip-0'], 'the oldest trips fall off first');
  eq(tripKeyOf({ name: 'Ridge', startDate: '2026-11-01' }), 'Ridge|2026-11-01', 'name + start date');
  eq(tripKeyOf({}), 'current', 'no identity at all → current');
});

process.stdout.write('\n' + pass + ' passed, ' + fails.length + ' failed\n');
if (fails.length) {
  for (const f of fails) process.stdout.write('  ✗ ' + f + '\n');
  process.exit(1);
}

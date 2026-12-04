#!/usr/bin/env node
/**
 * Camp checklist: the ONE list, its nights, and its tick document.
 *
 * The dialog is a DOM surface (the pitch widget's suite and the Chromium spec
 * cover the press); what is tested HERE is the part that decides whether the
 * checklist is right: how many nights a trip offers, what a tick writes, and
 * what a malformed document or a legacy flat key reads as.
 */
import {
  ITEMS, STORAGE_KEY, DAY_CAP, dayCount, dayProgress, progress,
  toggleItem, resetDay, readState, writeState, dayModeFor
} from './camp-checklist.mjs';
import { campDaySet } from './trip-itinerary-schedule.mjs';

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

/** A TripDialedStorage stand-in: same two verbs, JSON values, records writes. */
function installStorage(seedDoc) {
  const rows = new Map();
  const writes = [];
  const legacy = seedDoc === undefined ? null : seedDoc;
  if (legacy !== null) rows.set(STORAGE_KEY, JSON.stringify(legacy));
  globalThis.window = {
    TripDialedStorage: {
      get: function (key, fallback) {
        return rows.has(key) ? JSON.parse(rows.get(key)) : fallback;
      },
      set: function (key, value, opts) {
        rows.set(key, JSON.stringify(value));
        writes.push({ key: key, opts: opts || null, value: value });
      },
    },
  };
  return { rows, writes };
}

t('the checklist is eight named steps, in the order they are done', () => {
  eq(ITEMS.length, 8, 'eight steps');
  const keys = ITEMS.map((i) => i.key);
  eq(keys, ['pitch', 'sleep', 'water', 'cook', 'food', 'wash', 'gear', 'layers'], 'stable keys and order');
  for (const it of ITEMS) {
    ok(it.icon && it.icon.length, it.key + ' has an icon');
    ok(/^campChecklist\.item\./.test(it.labelKey), it.key + ' has an i18n key');
    ok(it.label && it.label.length > 4, it.key + ' ships readable English');
  }
});

t('nights come from the trip, clamped to a sane maximum', () => {
  eq(dayCount({}), 1, 'no draft → one night');
  eq(dayCount({ durationDays: 3 }), 3, 'durationDays wins');
  eq(dayCount({ nights: 2 }), 2, 'else nights');
  eq(dayCount({ tripType: 'overnight' }), 2, 'else an overnight trip is two nights');
  eq(dayCount({ durationDays: 0.2 }), 1, 'a day hike is one night, never zero');
  eq(dayCount({ durationDays: 900 }), DAY_CAP, 'a unit mix-up is clamped to ' + DAY_CAP);
  eq(dayCount({ durationDays: NaN, nights: '3' }), 3, 'a numeric string still counts');
});

t('day 2 of a trip that ends that morning opens the BREAK-CAMP routine', () => {
  installStorage({});
  globalThis.window.TripItinerarySchedule = { campDaySet };
  globalThis.window.tdTripEndDate = () => new Date('2026-12-06T07:00:00');
  // The user's own trip: overnight walk, 22:04 Fri → 07:00 Sun — one camp
  // night and a departure morning (user report 2026-12-04: "if day 2 is a camp
  // break, show the camp break version of the checklist!").
  const walk = { startDate: '2026-12-04', startTime: '22:04', durationDays: 2 };
  eq(dayModeFor(walk, 0), 'setup', 'the camp night opens the evening routine');
  eq(dayModeFor(walk, 1), 'lift', 'the last morning opens the break-camp routine');
  // Three days: the middle day still camps, only the last morning lifts.
  globalThis.window.tdTripEndDate = () => new Date('2026-12-06T17:00:00');
  const threeDay = { startDate: '2026-12-04', startTime: '09:00', durationDays: 3 };
  eq(dayModeFor(threeDay, 1), 'setup', 'a full middle day camps again');
  eq(dayModeFor(threeDay, 2), 'lift', 'its last morning lifts');
});

t('a trip that camps nowhere keeps the setup routine', () => {
  installStorage({});
  globalThis.window.TripItinerarySchedule = { campDaySet };
  globalThis.window.tdTripEndDate = () => new Date('2026-12-04T16:00:00');
  eq(dayModeFor({ startDate: '2026-12-04', startTime: '08:00', durationDays: 0.4 }, 0), 'setup',
    'an unknown/absent schedule never invents a departure morning');
});

t('a tick is pure, flips, and is filed by DAY', () => {
  installStorage({});
  const none = {};
  const one = toggleItem(none, 0, 'pitch');
  eq(none, {}, 'the input document is not mutated');
  eq(one, { 0: { pitch: true } }, 'day 0 gains the tick');
  eq(toggleItem(one, 0, 'pitch'), {}, 'a second press removes it');
  eq(toggleItem(one, 1, 'pitch'), { 0: { pitch: true }, 1: { pitch: true } },
    'the same step on another night is its own tick');
  eq(toggleItem(one, 0, ''), { 0: { pitch: true } }, 'an empty key changes nothing');
});

t('progress counts the active night, and the whole trip separately', () => {
  installStorage({});
  let doc = {};
  doc = toggleItem(doc, 0, 'pitch');
  doc = toggleItem(doc, 0, 'water');
  eq(dayProgress(doc, 0), { done: 2, total: 8, pct: 25 }, 'two of eight on night one');
  eq(dayProgress(doc, 1), { done: 0, total: 8, pct: 0 }, 'night two is untouched');
  eq(progress(doc, 1), { done: 2, total: 8, pct: 25 }, 'a one-night trip counts that night');
  eq(progress(doc, 2), { done: 2, total: 16, pct: 13 }, 'a two-night trip counts both');
  eq(progress(doc, 0).total, 8, 'a nonsense night count still measures one night');
});

t('Reset clears ONE night and keeps the others', () => {
  installStorage({});
  let doc = toggleItem(toggleItem({}, 0, 'pitch'), 1, 'cook');
  eq(resetDay(doc, 0), { 1: { cook: true } }, 'night two survives a night-one reset');
  eq(resetDay(doc, 5), doc, 'resetting an untouched night changes nothing');
});

t('the document is written through the namespaced store, legacy key retired', () => {
  const store = installStorage({ 0: { pitch: true } });
  const doc = readState();
  eq(doc, { 0: { pitch: true } }, 'an existing flat document still reads (ticks survive the move)');
  writeState(toggleItem(doc, 1, 'cook'));
  const last = store.writes[store.writes.length - 1];
  eq(last.key, STORAGE_KEY, 'written under the module\u2019s own key');
  ok(last.opts && last.opts.migrate === true, 'and the write retires the legacy flat copy');
  eq(readState(), { 0: { pitch: true }, 1: { cook: true } }, 'the new document round-trips');
});

t('a malformed or historical document reads as empty instead of crashing', () => {
  for (const bad of [[], 'nope', 42, null, { 0: 'x' }, { 0: [] }]) {
    installStorage(bad);
    eq(readState(), {}, 'refused: ' + JSON.stringify(bad));
  }
  installStorage({ 0: { pitch: true, bogus: 'yes' }, bad: { x: true } });
  eq(readState(), { 0: { pitch: true } }, 'non-true ticks and unusable days are dropped');
});

process.stdout.write('\n' + pass + ' passed, ' + fails.length + ' failed\n');
if (fails.length) {
  for (const f of fails) process.stdout.write('  ✗ ' + f + '\n');
  process.exit(1);
}

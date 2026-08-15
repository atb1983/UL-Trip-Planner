/**
 * JournalService.tests.js — Unit test suite for JournalService.
 */

'use strict';

var test = require('node:test');
var assert = require('node:assert');

test('JournalService schema & state management', async function (t) {
  var {
    createEmptyDay,
    migrateJournalState,
    calculateGearDelta,
    countSectionsNeedingAttention,
    generateId
  } = await import('./JournalService.mjs');

  await t.test('generateId creates unique stable IDs with prefix', function () {
    var id1 = generateId('mom');
    var id2 = generateId('mom');
    assert.ok(id1.startsWith('mom_'));
    assert.ok(id2.startsWith('mom_'));
    assert.notStrictEqual(id1, id2);
  });

  await t.test('createEmptyDay returns clean defaults without hardcoded numbers', function () {
    var day = createEmptyDay('D0');
    assert.strictEqual(day.rating, 0);
    assert.strictEqual(day.distance, '');
    assert.strictEqual(day.elevation, '');
    assert.strictEqual(day.sleep, '');
    assert.strictEqual(day.energy, '');
    assert.deepStrictEqual(day.moments, []);
    assert.deepStrictEqual(day.links, []);
    assert.deepStrictEqual(day.tags, []);
  });

  await t.test('migrateJournalState handles legacy keys, trip metadata and missing fields', function () {
    var legacy = {
      tripName: 'Pacific Crest Trail',
      tripDesc: 'Section A hike',
      tripPhotoUrl: 'https://images.unsplash.com/photo-123',
      activeDay: 'D1',
      days: {
        D1: {
          title: 'Pass Summit',
          weatherCondition: 'Rain',
          rating: '4.5',
          moments: [{ icon: '⛰️', text: 'Summit', time: '12:00' }]
        }
      }
    };
    var migrated = migrateJournalState(legacy);
    assert.strictEqual(migrated.version, 1);
    assert.strictEqual(migrated.tripName, 'Pacific Crest Trail');
    assert.strictEqual(migrated.tripDesc, 'Section A hike');
    assert.strictEqual(migrated.tripPhotoUrl, 'https://images.unsplash.com/photo-123');
    assert.strictEqual(migrated.activeDay, 'D1');
    assert.strictEqual(migrated.days.D1.title, 'Pass Summit');
    assert.strictEqual(migrated.days.D1.actualCondition, 'Rain');
    assert.strictEqual(migrated.days.D1.rating, 4.5);
    assert.strictEqual(migrated.days.D1.moments.length, 1);
    assert.ok(migrated.days.D1.moments[0].id.startsWith('mom_'));
  });

  await t.test('calculateGearDelta computes correct difference', function () {
    assert.strictEqual(calculateGearDelta('5.2 kg', '4.9 kg'), '-0.3 kg');
    assert.strictEqual(calculateGearDelta('5.0 kg', '5.5 kg'), '+0.5 kg');
    assert.strictEqual(calculateGearDelta('', '5.0 kg'), '');
  });

  await t.test('countSectionsNeedingAttention returns appropriate count', function () {
    var emptyDay = createEmptyDay('D0');
    assert.strictEqual(countSectionsNeedingAttention(emptyDay), 10);

    var partiallyFilled = createEmptyDay('D0');
    partiallyFilled.title = 'Day 0 Hike';
    partiallyFilled.rating = 4.0;
    partiallyFilled.distance = '10 km';
    assert.strictEqual(countSectionsNeedingAttention(partiallyFilled), 8);
  });
});

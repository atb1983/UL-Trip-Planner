/**
 * gear-exporter.csv.tests.js — the CSV export must not depend on a global that
 * is only installed by another surface.
 *
 * WHY (user report: "export gear closet still not working" / it reported nothing
 * to export while 41 items were on screen): `_buildCsv` delegated the entire
 * build to `window.globalExportGearLibraryToCsv`, which is installed by
 * `src/components/gearClosetData.mjs` — a file included ONLY inside the classic
 * `AllGearManager.html` include and absent from the built output. The Gear
 * Closet PANEL is an ESM module that reaches the exporter without that surface
 * ever loading, so the delegate was normally missing. The failure then toasted
 * "Gear export unavailable" and, immediately after, the misleading
 * "Nothing to export".
 *
 * The exporter already HOLDS the items (the panel hands them to `start`), so the
 * build needs no global. The column contract is the one
 * `gearClosetData.mjs` writes, kept byte-for-byte so a CSV from here and one from
 * the classic include stay interchangeable for a round-trip import — including
 * the backpack fields, which is the part a naive rewrite loses.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const EXPORTER = path.join(ROOT, 'js', 'gear-exporter.mjs');
const CLASSIC = path.join(ROOT, 'src', 'components', 'gearClosetData.mjs');

/** The header list both implementations must agree on. */
function headersOf(src, re) {
  const m = re.exec(src);
  assert.ok(m, 'headers block not found in ' + path.basename(src));
  return m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
}

test('the CSV column contract is IDENTICAL to the classic include', () => {
  const classic = headersOf(fs.readFileSync(CLASSIC, 'utf8'), /const headers = \[([^\]]+)\]/);
  const exporter = headersOf(fs.readFileSync(EXPORTER, 'utf8'), /var CSV_HEADERS = \[([\s\S]*?)\];/);
  assert.deepEqual(exporter, classic,
    'a CSV from the exporter and one from the classic include must be interchangeable ' +
    'for a round-trip import — including isBackpack / capacityL / comfortWeightG');
});

test('the CSV build does not require a global installed by another surface', () => {
  const src = fs.readFileSync(EXPORTER, 'utf8');
  const buildCsv = src.slice(src.indexOf('function _buildCsv('), src.indexOf('function _buildPdf('));
  assert.ok(buildCsv.length > 50, '_buildCsv was sliced out of the source');
  assert.ok(
    buildCsv.indexOf('globalExportGearLibraryToCsv') === -1,
    '_buildCsv must build from the items it already holds, not delegate to a global ' +
    'that only the classic AllGearManager include installs',
  );
});

test('the EMPTY case reports only its own message (it never also says "unavailable")', () => {
  // The old code toasted "Gear export unavailable" and then, from _runExport,
  // "Nothing to export" for the SAME failure — a missing delegate produced two
  // contradictory messages. The empty list is now its own branch that returns
  // immediately, so the two conditions can never both speak.
  const src = fs.readFileSync(EXPORTER, 'utf8');
  const buildCsv = src.slice(src.indexOf('function _buildCsv('), src.indexOf('function _buildPdf('));
  const emptyAt = buildCsv.indexOf("panel.gear.export.none");
  const unavailableAt = buildCsv.indexOf("panel.gear.export.unavailable");
  assert.ok(emptyAt !== -1 && unavailableAt !== -1, 'both failure branches are present');
  const between = buildCsv.slice(emptyAt, unavailableAt);
  assert.ok(
    /return false;/.test(between),
    'the empty-list branch returns before the download branch — so an empty closet ' +
    'never also reports the export as unavailable',
  );
});

test('the backpack fields survive into the CSV (a round-trip needs them)', () => {
  const src = fs.readFileSync(EXPORTER, 'utf8');
  for (const field of ['isBackpack', 'capacityL', 'comfortWeightG']) {
    assert.ok(
      src.indexOf("it." + field) !== -1,
      field + ' is written from the item, so an owned pack round-trips (docs/backpack-gear-feature.md §5.2)');
  }
});

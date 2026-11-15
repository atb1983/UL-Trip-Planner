/**
 * SafetyCard.tests.js — the offline abort-help artefact.
 *
 * Run: node src/services/SafetyCard.tests.js
 */

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; } else { failed++; console.log('  ✗ ' + msg); }
}

(async function main() {
  const mod = await import(pathToFileURL(path.join(__dirname, 'SafetyCard.mjs')).href);
  const { buildSafetyCard, formatDd, formatDms } = mod;

  console.log('\ncoordinate formats');
  assert(formatDd(38.91234, -3.98766) === '38.9123, -3.9877', 'DD is 4 dp (got ' + formatDd(38.91234, -3.98766) + ')');
  assert(formatDd(null, 1) === '' && formatDd(1, undefined) === '', 'missing half → empty, never 0');
  assert(formatDms(38.9123, -3.9876).indexOf('N') !== -1
    && formatDms(38.9123, -3.9876).indexOf('W') !== -1, 'DMS carries hemispheres');
  assert(formatDms(-33.5, 151.2).indexOf('S') !== -1
    && formatDms(-33.5, 151.2).indexOf('E') !== -1, 'southern/eastern hemispheres');

  console.log('\ncard with everything');
  const card = buildSafetyCard({
    tripName: 'Sierra Loop',
    lastArrival: { name: 'Fuente del Prado', time: '08:58' },
    coords: { lat: 38.9123, lon: -3.9876 },
    progress: '2 / 4 stops',
    plannedReturn: '15:10',
    contact: { name: 'Maria', phone: '+34 600 123 456' }
  });
  const keys = card.lines.map((l) => l.key);
  assert(card.ok === true, 'ok');
  assert(keys.indexOf('trip') !== -1 && keys.indexOf('lastCheckIn') !== -1, 'trip + last check-in');
  assert(keys.indexOf('coordinates') !== -1 && keys.indexOf('coordinatesDms') !== -1, 'both coordinate formats');
  assert(card.hasCoords === true, 'hasCoords');
  assert(card.hasContact === true, 'hasContact');
  assert(card.smsText.indexOf('Coordinates (DMS)') === -1, 'SMS carries one coordinate format');
  assert(card.smsText.indexOf('+34 600 123 456') !== -1, 'SMS carries the contact number');
  assert(card.smsText.indexOf('Sierra Loop') !== -1, 'SMS names the trip');

  console.log('\ncard without a contact or coords');
  const bare = buildSafetyCard({ tripName: 'Walk' });
  assert(bare.hasContact === false && bare.hasCoords === false, 'no invented contact/coords');
  assert(bare.lines.length === 1 && bare.lines[0].key === 'trip', 'only the trip line remains');
  assert(bare.ok === true, 'still usable');

  console.log('\nempty input');
  const empty = buildSafetyCard({});
  assert(empty.ok === false && empty.smsText === '', 'nothing to say → ok:false');

  console.log('\ntranslations are the caller\'s labels');
  const es = buildSafetyCard({
    tripName: 'Vuelta',
    contact: { name: 'Ana', phone: '600' },
    labels: { contact: 'Contacto de emergencia', trip: 'Viaje' }
  });
  assert(es.smsText.indexOf('Contacto de emergencia') !== -1, 'label override reaches the SMS');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})();

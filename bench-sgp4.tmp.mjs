import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sgp4 = require('sgp4');
const { twoline2rv, propogate, gstime, eciToEcf, topocentric, topocentricToLookAngles } = sgp4;

const fs = require('fs');
const lines = fs.readFileSync('/tmp/starlink-tle.txt', 'utf8').split('\n').filter(Boolean);
const sats = [];
for (let i = 0; i + 2 < lines.length; i += 3) {
  if (!lines[i].trim() || lines[i+1].startsWith('1 ') === false) continue;
  try { sats.push(twoline2rv(lines[i+1], lines[i+2], sgp4.wgs84())); } catch (e) {}
}
console.log('sats parsed:', sats.length);

const observerGd = { latitude: 39.7392 * Math.PI/180, longitude: -104.9903 * Math.PI/180, height: 1.6 };
const start = Date.now();
const startDate = new Date('2026-09-10T03:00:00Z');
let hits = 0;
// Sample every 60s for 4 hours (241 samples) over all sats — measure throughput
for (const satrec of sats) {
  for (let m = 0; m < 241; m++) {
    const t = new Date(startDate.getTime() + m * 60000);
    const pv = propogate(satrec, t.getUTCFullYear(), t.getUTCMonth()+1, t.getUTCDate(),
      t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds() + t.getUTCMilliseconds()/1000);
    if (!pv || !pv.position) continue;
    const gmst = gstime(t);
    const ecf = eciToEcf(pv.position, gmst);
    const topo = topocentric(observerGd, ecf);
    const look = topocentricToLookAngles(topo);
    if (look.elevation > 0.1745) hits++;
  }
}
const elapsed = Date.now() - start;
console.log(`propogate+topo: ${sats.length*241} samples in ${elapsed}ms = ${(sats.length*241/elapsed).toFixed(0)}/s`);
// Extrapolate full 24h: 10713 sats * 1441 samples
const full = sats.length * 1441;
console.log(`full 24h estimate: ${(full / (sats.length*241/elapsed) / 1000).toFixed(1)}s`);

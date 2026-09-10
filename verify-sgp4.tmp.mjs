import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sgp4 = require('sgp4');
const { twoline2rv, propogate, gstime, eciToEcf, topocentric, topocentricToLookAngles } = sgp4;

// Real STARLINK-1008 TLE
const tle1 = '1 44714U 19074B   26252.59199772  .00054670  00000+0  56767-3 0  9992';
const tle2 = '2 44714  53.1486  20.3866 0002669  67.4256 292.7042 15.64120146377369';
const satrec = twoline2rv(tle1, tle2, sgp4.wgs84());

// Observer: Denver (39.7392N, 104.9903W, 1.6km)
const observerGd = { latitude: 39.7392 * Math.PI/180, longitude: -104.9903 * Math.PI/180, height: 1.6 };

const date = new Date('2026-09-10T03:00:00Z');
const pv = propogate(satrec, date.getUTCFullYear(), date.getUTCMonth()+1, date.getUTCDate(),
  date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds() + date.getUTCMilliseconds()/1000);
if (!pv || !pv.position) { console.log('no position'); process.exit(1); }

const gmst = gstime(date);
const ecf = eciToEcf(pv.position, gmst);
const topo = topocentric(observerGd, ecf);
const look = topocentricToLookAngles(topo);
console.log('elevation deg:', (look.elevation * 180/Math.PI).toFixed(2));
console.log('azimuth deg:', (look.azimuth * 180/Math.PI).toFixed(2));
console.log('range km:', look.range_sat.toFixed(0));

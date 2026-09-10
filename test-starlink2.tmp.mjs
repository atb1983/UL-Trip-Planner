import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { StarlinkDataService } = require('./server/services/StarlinkDataService.js');

const fs = require('fs');
const tleText = fs.readFileSync('/tmp/starlink-tle.txt', 'utf8');
const satcat = JSON.parse(fs.readFileSync('/tmp/starlink-all.json', 'utf8'));
const decaying = JSON.parse(fs.readFileSync('/tmp/decaying.json', 'utf8'));

const service = new StarlinkDataService({
  externalFetch: async (url, opts) => {
    if (url.includes('gp.php?GROUP')) return { text: tleText, json: () => { throw new Error('n/a'); } };
    if (url.includes('SPECIAL=DECAYING')) return { text: JSON.stringify(decaying), json: () => decaying };
    return { text: JSON.stringify(satcat), json: () => satcat };
  },
  logger: console,
});

const start = Date.now();
const res = await service.getStarlinkData({ lat: 39.7392, lon: -104.9903 });
console.log('elapsed ms:', Date.now() - start);
console.log('fleet:', JSON.stringify(res.fleet));
console.log('reEntries:', res.reEntries.length, res.reEntries.slice(0,3).map(r=>r.name).join(', '));
console.log('passes:', res.passes.passes.length);
for (const p of res.passes.passes.slice(0, 3)) {
  console.log(`  ${p.name} #${p.noradId} peak=${p.maxElev}° az=${p.azimuth}° dur=${p.durationMin}min at ${p.time}`);
}

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { StarlinkDataService } = require('./server/services/StarlinkDataService.js');

const fs = require('fs');
// Use cached files to avoid hammering CelesTrak
const tleText = fs.readFileSync('/tmp/starlink-tle.txt', 'utf8');

// Stub externalFetch to serve cached data
const service = new StarlinkDataService({
  externalFetch: async (url, opts) => {
    if (url.includes('gp.php')) return { text: tleText, json: () => { throw new Error('n/a'); } };
    const satcat = JSON.parse(fs.readFileSync('/tmp/starlink-satcat.json', 'utf8'));
    return { text: JSON.stringify(satcat), json: () => satcat };
  },
  logger: console,
});

const start = Date.now();
const res = await service.getStarlinkData({ lat: 39.7392, lon: -104.9903 });
const elapsed = Date.now() - start;
console.log('elapsed ms:', elapsed);
console.log('fleet:', JSON.stringify(res.fleet));
console.log('reEntries count:', res.reEntries.length);
console.log('passes count:', res.passes.passes.length);
for (const p of res.passes.passes.slice(0, 5)) {
  console.log(`  ${p.name} #${p.noradId} peak=${p.maxElev}° az=${p.azimuth}° dur=${p.durationMin}min at ${p.time}`);
}

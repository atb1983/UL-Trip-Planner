import fs from 'fs';
const { GearKit } = await import('../.freebuff/tmp-before/GearKit.mjs');
const prof = await import('../scripts/gear-axis-profile.mjs');
const rendered = prof.renderShapeTrims(prof.shapeProfiles(GearKit));
const doc = fs.readFileSync('docs/gear-optimizer-engine.md', 'utf8');
const sec = doc.slice(doc.indexOf('### 15.3'), doc.indexOf('### 15.4'));
console.log('BEFORE my change — §15.3 missing lines:');
rendered.split('\n').filter((l) => sec.indexOf(l) === -1).forEach((l) => console.log('  MISSING: ' + l));

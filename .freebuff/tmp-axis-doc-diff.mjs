import fs from 'fs';
import { GearKit } from '../src/services/GearKit.mjs';
const prof = await import('../scripts/gear-axis-profile.mjs');
const doc = fs.readFileSync('docs/gear-optimizer-engine.md', 'utf8');
const profiles = prof.axisProfiles(GearKit);
const shapes = prof.shapeProfiles(GearKit);
const check = (label, rendered, sec) => {
  const lines = rendered.split('\n');
  const missing = lines.filter((l) => sec.indexOf(l) === -1);
  console.log('\n════ ' + label + ' — ' + lines.length + ' lines, ' + missing.length + ' missing');
  missing.forEach((l) => console.log('  MISSING: ' + l));
  console.log('--- rendered ---');
  lines.forEach((l) => console.log(l));
};
check('14.2', prof.renderTable(profiles), doc.slice(doc.indexOf('### 14.2'), doc.indexOf('### 14.3')));
check('15.3', prof.renderShapeTrims(shapes), doc.slice(doc.indexOf('### 15.3'), doc.indexOf('### 15.4')));

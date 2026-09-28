// Re-runnable patch: panel-content.tests.js keeps its 'Static / Carry'
// expectations after the 'Camp Layer' → 'Static' rename (the file is being
// rewritten by another process, so this is applied as a script rather than a
// one-shot edit).
//   usage: node .freebuff/gop-sub-static-patch.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'src/panels/panel-content.tests.js';
let src = readFileSync(FILE, 'utf8');
const before = src;
const notes = [];

const replaceAll = (from, to, why) => {
  if (!src.includes(from)) { notes.push('absent: ' + why); return; }
  const n = src.split(from).length - 1;
  src = src.split(from).join(to);
  notes.push(`x${n} ${why}`);
};

// The engine label is one word now, and the test asserts it verbatim.
replaceAll("'Static / Carry'", "'Static'", 'label literal in an expectation');
replaceAll('Static/Carry', 'Static', 'label in a message/comment');

// The header assertion: the header must name the layer AND never the retired
// token (the old form only asserted the two absent strings, which a rename
// would satisfy vacuously).
replaceAll(
  "t.assert(headerText.indexOf('Static') === -1 && headerText.indexOf('Camp Layer') === -1,",
  "t.assert(headerText.indexOf('Static') !== -1 && headerText.indexOf('Camp Layer') === -1,",
  'header assertion checks the positive too');

if (src !== before) {
  writeFileSync(FILE, src);
  console.log('[gop-sub-static-patch] updated ' + FILE);
} else {
  console.log('[gop-sub-static-patch] already applied (no change)');
}
for (const n of notes) console.log('  · ' + n);

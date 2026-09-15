// One-time codemod: make every source read in panel-content.tests.js
// EOL-agnostic, so LF-written regexes actually match on a CRLF checkout.
const fs = require('fs');
const p = 'src/panels/panel-content.tests.js';
const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);

const anchor = lines.findIndex((l) => /const vm = require\('vm'\);/.test(l));
if (anchor < 0) throw new Error('anchor not found');

const helper = [
  '',
  '/**',
  ' * Read a source file for structural assertions.',
  ' *',
  ' * Every regex below is written with `\\n`, so a CRLF working tree silently',
  ' * made nine assertions in the map/preview + pick-flow block fail while the',
  ' * behavior they pin was correct (measured: normalizing the reads takes this',
  ' * suite from 3312/9 to 3321/0 with nothing else changed). Normalizing here —',
  ' * once, for every read — keeps the assertions readable and the gate honest.',
  ' */',
  'const readSrc = (file, enc = \'utf8\') => fs.readFileSync(file, enc).replace(/\\r\\n/g, \'\\n\');',
];
lines.splice(anchor + 1, 0, ...helper);

let replaced = 0;
for (let i = anchor + helper.length + 1; i < lines.length; i++) {
  if (lines[i].includes('fs.readFileSync(')) {
    const before = lines[i];
    lines[i] = lines[i].split('fs.readFileSync(').join('readSrc(');
    if (lines[i] !== before) replaced += before.split('fs.readFileSync(').length - 1;
  }
}
fs.writeFileSync(p, lines.join('\n'));
console.log('inserted helper at line', anchor + 2, '| rewrote', replaced, 'read sites');
const leftover = lines.filter((l) => l.includes('fs.readFileSync(')).length;
console.log('remaining fs.readFileSync sites:', leftover, '(should be 1: the helper itself)');

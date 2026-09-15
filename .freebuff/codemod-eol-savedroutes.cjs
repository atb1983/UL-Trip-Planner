/**
 * One-time codemod: make every source read in SavedRoutesPanel.tests.js
 * EOL-agnostic, the same fix already applied to panel-content.tests.js.
 *
 * Two assertions in that suite are written with `\n` and read a CRLF file, so
 * they fail while the behavior they pin is correct (measured: `var existing = …
 * querySelector('.map-fit-zoom-btn')…;\n if (existing) return existing;` is
 * false raw / true normalized, and the activity-picker toggle regex is the
 * same). Every read in the file is `utf8` — verified: 46 of 46.
 */
const fs = require('fs');
const p = 'src/panels/SavedRoutesPanel.tests.js';
const original = fs.readFileSync(p);
const crlf = original.toString('utf8').includes('\r\n');
const lines = original.toString('utf8').replace(/\r\n/g, '\n').split('\n');

const anchor = lines.findIndex((l) => /^const vm = require\('vm'\);/.test(l));
if (anchor < 0) throw new Error('anchor not found');

const helper = [
  '',
  '/**',
  ' * Read a source file for structural assertions.',
  ' *',
  ' * The regexes below are written with `\\n`, so on a CRLF working tree two',
  ' * assertions silently failed while the behavior they pin was correct',
  ' * (measured: normalizing the reads takes this suite from 373/2 to 375/0 with',
  ' * nothing else changed). Normalizing here — once, for every read — keeps the',
  ' * assertions readable and the gate honest. Same helper as panel-content.tests.js.',
  ' */',
  "const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc).replace(/\\r\\n/g, '\\n');",
];
lines.splice(anchor + 1, 0, ...helper);

let replaced = 0;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('fs.readFileSync(') && !lines[i].includes("enc = 'utf8'")) {
    const before = lines[i];
    lines[i] = lines[i].split('fs.readFileSync(').join('readSrc(');
    replaced += before.split('fs.readFileSync(').length - 1;
  }
}

const out = lines.join('\n');
fs.writeFileSync(p, crlf ? out.replace(/\n/g, '\r\n') : out);
console.log('inserted helper at line', anchor + 2, '| rewrote', replaced, 'read sites');
console.log('remaining fs.readFileSync sites:', lines.filter((l) => l.includes('fs.readFileSync(')).length, '(should be 1: the helper itself)');

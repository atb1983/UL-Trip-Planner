'use strict';
/**
 * .freebuff/codemod-mappanel-eol.cjs — one mechanical change to
 * src/panels/MapPanel.tests.js: every source read goes through the repo's
 * `readSrc` helper (EOL-normalized), so the `\n`-based contract regexes can
 * actually match on a CRLF checkout. Same helper as SavedRoutesPanel.tests.js
 * and panel-content.tests.js.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.resolve(__dirname, '..', 'src', 'panels', 'MapPanel.tests.js');
let src = fs.readFileSync(FILE, 'utf8');
const before = crypto.createHash('sha256').update(src).digest('hex').slice(0, 12);

const ANCHOR = "const fs = require('fs');\r\nconst path = require('path');\r\nconst vm = require('vm');\r\n";
if (src.indexOf(ANCHOR) === -1) { console.error('anchor not found — aborting'); process.exit(1); }

const HELPER = ANCHOR
  + '\r\n/**\r\n'
  + ' * Read a source file for structural assertions.\r\n'
  + ' *\r\n'
  + ' * The contract regexes below are written with `\\n`, and this checkout is CRLF\r\n'
  + ' * (core.autocrlf=true) — so a `\\n` pattern silently never matched and eight\r\n'
  + ' * assertions sat red while the behavior they pin was correct (the same defect\r\n'
  + ' * SavedRoutesPanel.tests.js and panel-content.tests.js already normalize away).\r\n'
  + ' * Normalizing here — once, for every read — keeps the gates honest.\r\n'
  + ' */\r\n'
  + "const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc).replace(/\\r\\n/g, '\\n');\r\n";

src = src.replace(ANCHOR, HELPER);

const calls = (src.match(/fs\.readFileSync\(/g) || []).length;
src = src.split('fs.readFileSync(').join('readSrc(');
// The helper's own body was rewritten by that replacement — put it back.
src = src.replace("const readSrc = (file, enc = 'utf8') => readSrc(file, enc).replace(/\\r\\n/g, '\\n');",
  "const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc).replace(/\\r\\n/g, '\\n');");

fs.writeFileSync(FILE, src);
const after = crypto.createHash('sha256').update(fs.readFileSync(FILE, 'utf8')).digest('hex').slice(0, 12);
console.log('rewrote ' + calls + ' read call sites (was ' + before + ', now ' + after + ')');
console.log('remaining raw fs.readFileSync: ' + ((fs.readFileSync(FILE, 'utf8').match(/fs\.readFileSync\(/g) || []).length));

/* scratch repair: the first pass trusted a JS state machine that desynced, so
 * some insertions used the wrong quote character for the string they sit in.
 * Recompute the enclosing string from quote parity on the line and fix. */
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(mjs|js|html)$/.test(e.name) && !/\.tests\.js$/.test(e.name)) files.push(p);
  }
};
for (const d of ['src', 'js', 'Utils']) if (fs.existsSync(d)) walk(d);

const count = (s, ch) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === ch) n++;
  }
  return n;
};

const EXPR = /(["']) \+ \(\(window\.UL_ICONS \|\| \{\}\)\.(svg\w+) \|\| ''\) \+ (["'])/g;
const TPL = /\$\{\(window\.UL_ICONS \|\| \{\}\)\.(svg\w+) \|\| ''\}/g;
const notes = [];
for (const f of files) {
  let src = fs.readFileSync(f, 'utf8');
  let out = '';
  let last = 0;
  let m;
  EXPR.lastIndex = 0;
  while ((m = EXPR.exec(src))) {
    const [full, open, key, close] = m;
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const line = src.slice(lineStart, m.index);
    const sq = count(line, "'") % 2 === 1;
    const dq = count(line, '"') % 2 === 1;
    let want = null;
    if (sq && !dq) want = "'";
    else if (dq && !sq) want = '"';
    if (want && (open !== want || close !== want)) {
      out += src.slice(last, m.index) + want + ' + ((window.UL_ICONS || {}).' + key + " || '') + " + want;
      last = m.index + full.length;
      notes.push('FIXED quotes ' + f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + '  ' + open + '->' + want);
      continue;
    }
    if (!want) notes.push('AMBIGUOUS  ' + f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + ' (sq=' + sq + ' dq=' + dq + ')');
    else notes.push('ok        ' + f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key);
  }
  out += src.slice(last);
  src = out;
  // template form: if the line is not inside a template literal, the `${}` is literal text
  out = '';
  last = 0;
  TPL.lastIndex = 0;
  while ((m = TPL.exec(src))) {
    const key = m[1];
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const line = src.slice(lineStart, m.index);
    const ticks = count(line, '`') % 2 === 1;
    if (ticks) { notes.push('ok        tpl ' + f + ':' + (src.slice(0, m.index).split('\n').length)); continue; }
    const sq = count(line, "'") % 2 === 1;
    const dq = count(line, '"') % 2 === 1;
    const want = sq && !dq ? "'" : (dq && !sq ? '"' : null);
    if (!want) { notes.push('AMBIGUOUS tpl ' + f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + ' (sq=' + sq + ' dq=' + dq + ')'); continue; }
    out += src.slice(last, m.index) + want + ' + ((window.UL_ICONS || {}).' + key + " || '') + " + want;
    last = m.index + m[0].length;
    notes.push('FIXED tpl ' + f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + ' -> ' + want);
  }
  out += src.slice(last);
  if (APPLY && out !== fs.readFileSync(f, 'utf8')) fs.writeFileSync(f, out);
}
for (const n of notes) console.log(n);
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + ' — fixed=' + notes.filter((n) => n.startsWith('FIXED')).length + ' ambiguous=' + notes.filter((n) => n.startsWith('AMBIG')).length);

/* scratch verify/fix: the earlier passes guessed the string context. This walks
 * the file with a tokenizer that understands JS comments, all three string
 * kinds, template `${}` interpolation and (heuristically) regex literals, then
 * checks every chrome-icon insertion against the state it is actually in. */
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');

const uiKit = fs.readFileSync('src/utils/UiKit.html', 'utf8');
const KEYS = ['svgTrash', 'svgEye', 'svgEyeOff', 'svgThermometer', 'svgMountain', 'svgCamp', 'svgBeach', 'svgMap'];
const LITERALS = {};
for (const k of KEYS) {
  const m = new RegExp('\\b' + k + ": '([\\s\\S]*?)',\\n").exec(uiKit);
  LITERALS[k] = m[1].replace(/'\s*\n\s*\+\s*'/g, '').replace(/' \+ '/g, '');
}

/* state per character: 'html' | 'code' | 'sq' | 'dq' | 'tpl' | 'regex' | 'comment' */
function tokenize(text, isHtml) {
  const st = new Array(text.length).fill(isHtml ? 'html' : 'code');
  const tplStack = [];
  let i = 0;
  let state = isHtml ? 'html' : 'code';
  const prevMeaningful = () => {
    for (let j = i - 1; j >= 0; j--) {
      const c = text[j];
      if (!/\s/.test(c) && st[j] !== 'comment') return c;
    }
    return '';
  };
  while (i < text.length) {
    const ch = text[i];
    const two = text.slice(i, i + 2);
    if (state === 'comment') {
      st[i] = 'comment';
      if (ch === '/' && text[i - 1] === '*') state = 'code';
      i++;
      continue;
    }
    if (state === 'html') {
      st[i] = 'html';
      if (isHtml && two === '<!--') {
        const end = text.indexOf('-->', i);
        const stop = end === -1 ? text.length : end + 3;
        for (let k = i; k < stop; k++) st[k] = 'comment';
        i = stop;
        continue;
      }
      if (isHtml && text.slice(i, i + 7).toLowerCase() === '<script') {
        const gt = text.indexOf('>', i);
        if (gt === -1) break;
        i = gt + 1;
        state = 'code';
        continue;
      }
      i++;
      continue;
    }
    st[i] = state;
    if (state === 'regex') {
      if (ch === '\\') { st[i + 1] = 'regex'; i += 2; continue; }
      if (ch === '/') state = 'code';
      i++;
      continue;
    }
    if (state === 'sq' || state === 'dq') {
      if (ch === '\\') { st[i + 1] = state; i += 2; continue; }
      if ((state === 'sq' && ch === "'") || (state === 'dq' && ch === '"')) state = 'code';
      i++;
      continue;
    }
    if (state === 'tpl') {
      if (ch === '\\') { st[i + 1] = 'tpl'; i += 2; continue; }
      if (two === '${') { st[i] = 'tpl'; st[i + 1] = 'tpl'; tplStack.push(1); state = 'code'; i += 2; continue; }
      if (ch === '`') { state = 'code'; i++; continue; }
      i++;
      continue;
    }
    // code
    if (two === '//') { const end = text.indexOf('\n', i); const stop = end === -1 ? text.length : end; for (let k = i; k < stop; k++) st[k] = 'comment'; i = stop; continue; }
    if (two === '/*') { st[i] = st[i + 1] = 'comment'; i += 2; state = 'comment'; continue; }
    if (ch === "'") { state = 'sq'; i++; continue; }
    if (ch === '"') { state = 'dq'; i++; continue; }
    if (ch === '`') { state = 'tpl'; i++; continue; }
    if (ch === '}') {
      if (tplStack.length) { tplStack[tplStack.length - 1]--; if (tplStack[tplStack.length - 1] === 0) { tplStack.pop(); state = 'tpl'; i++; continue; } }
      i++;
      continue;
    }
    if (ch === '{' && tplStack.length) { tplStack[tplStack.length - 1]++; i++; continue; }
    if (ch === '/') {
      const p = prevMeaningful();
      if (!p || !/[)\]}\w$'"`]/.test(p)) {
        let j = i + 1, closed = false;
        while (j < text.length && text[j] !== '\n') {
          if (text[j] === '\\') { j += 2; continue; }
          if (text[j] === '/') { closed = true; break; }
          j++;
        }
        if (closed) { for (let k = i; k <= j; k++) st[k] = 'regex'; i = j + 1; state = 'code'; continue; }
      }
      i++;
      continue;
    }
    if (isHtml && text.slice(i, i + 9).toLowerCase() === '</script>') { i += 9; state = 'html'; continue; }
    i++;
  }
  return st;
}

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

const EXPR = /(['"]) \+ \(\(window\.UL_ICONS \|\| \{\}\)\.(svg\w+) \|\| ''\) \+ (['"])/g;
const TPLFORM = /\$\{\(window\.UL_ICONS \|\| \{\}\)\.(svg\w+) \|\| ''\}/g;

const fix = (state, key) => {
  if (state === 'sq') return "' + ((window.UL_ICONS || {})." + key + " || '') + '";
  if (state === 'dq') return '" + ((window.UL_ICONS || {}).' + key + " || '') + \"";
  if (state === 'tpl') return '${(window.UL_ICONS || {}).' + key + " || ''}";
  if (state === 'code') return "' + ((window.UL_ICONS || {})." + key + " || '') + '"; // bare code: concatenation
  return null;
};

let bad = 0;
let sites = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const isHtml = /\.html$/.test(f);
  if (!/UL_ICONS \|\| \{\}\)\.svg(Trash|Eye|EyeOff|Thermometer|Mountain|Camp|Beach|Map)|ul-ico-svg/.test(src)) continue;
  const st = tokenize(src, isHtml);
  const edits = [];
  let m;
  EXPR.lastIndex = 0;
  while ((m = EXPR.exec(src))) {
    const [full, open, key, close] = m;
    const state = st[m.index];
    sites++;
    const want = fix(state, key);
    if (want === null || want.startsWith(full)) continue;
    edits.push({ index: m.index, len: full.length, text: want, note: f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + '  in ' + state + '  was ' + open + '..' + close });
  }
  TPLFORM.lastIndex = 0;
  while ((m = TPLFORM.exec(src))) {
    const [full, key] = m;
    const state = st[m.index];
    sites++;
    const want = fix(state, key);
    if (want === null || want === full) continue;
    edits.push({ index: m.index, len: full.length, text: want, note: f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + '  in ' + state + '  (was ${})' });
  }
  for (const k of KEYS) {
    let from = 0;
    for (;;) {
      const at = src.indexOf(LITERALS[k], from);
      if (at === -1) break;
      from = at + LITERALS[k].length;
      const state = st[at];
      sites++;
      if (state === 'html') continue;
      const want = fix(state, k);
      if (want === null) { console.log('UNKNOWN STATE ' + f + ':' + (src.slice(0, at).split('\n').length) + '  ' + k + ' -> ' + state); bad++; continue; }
      edits.push({ index: at, len: LITERALS[k].length, text: want, note: f + ':' + (src.slice(0, at).split('\n').length) + '  ' + k + '  LITERAL in ' + state });
    }
  }
  if (!edits.length) continue;
  edits.sort((a, b) => b.index - a.index);
  let out = src;
  for (const e of edits) { out = out.slice(0, e.index) + e.text + out.slice(e.index + e.len); console.log('FIX ' + e.note); bad++; }
  if (APPLY) fs.writeFileSync(f, out);
}
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + ' — ' + sites + ' insertion sites inspected, ' + bad + ' needing a fix');

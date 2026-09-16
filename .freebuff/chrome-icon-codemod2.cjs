/* scratch codemod pass 2: icon-position pictographs -> inline SVG.
 * Context is decided by (a) whether the position is inside a <script> region of
 * an HTML file, and (b) quote parity on the line (unescaped quote count odd =
 * that quote opened the string we are in). */
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const MAP = [
  [/\u{1F5D1}/u, 'svgTrash'],
  [/\u{1F441}/u, 'svgEye'],
  [/\u{1F648}/u, 'svgEyeOff'],
  [/\u{1F321}/u, 'svgThermometer'],
  [/\u{1F3D4}/u, 'svgMountain'],
  [/\u{26F0}/u, 'svgMountain'],
  [/\u{1F3D5}/u, 'svgCamp'],
  [/\u{1F3D6}/u, 'svgBeach'],
  [/\u{1F5FA}/u, 'svgMap'],
];
const POS = new RegExp('>\\s*(' + MAP.map(([re]) => re.source).join('|') + ')\\uFE0F?\\s*<', 'u');

const uiKit = fs.readFileSync('src/utils/UiKit.html', 'utf8');
const literalSvg = (key) => {
  const m = new RegExp("\\b" + key + ": '([\\s\\S]*?)',\\n").exec(uiKit);
  if (!m) throw new Error('icon not found: ' + key);
  return m[1].replace(/' \+\n\s+'/g, '').replace(/' \+ '/g, '').replace(/^'|'$/g, '');
};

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

const countUnescaped = (s, ch) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === ch) n++;
  }
  return n;
};
const inScript = (src, at) => {
  const before = src.slice(0, at);
  const opens = (before.match(/<script\b/g) || []).length;
  const closes = (before.match(/<\/script>/g) || []).length;
  return opens > closes;
};

for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const isHtml = /\.html$/.test(f);
  let out = '';
  let last = 0;
  let m;
  let changed = 0;
  POS.lastIndex = 0;
  while ((m = POS.exec(src))) {
    const key = MAP.find(([re]) => re.test(m[1]))[1];
    const at = m.index + 1 + (m[0].length - m[0].trimStart().length - 1); // first chars after '>'
    const js = !isHtml || inScript(src, m.index);
    let repl;
    if (!js) repl = literalSvg(key);
    else {
      const lineStart = src.lastIndexOf('\n', m.index) + 1;
      const line = src.slice(lineStart, m.index);
      const sq = countUnescaped(line, "'") % 2 === 1;
      const dq = countUnescaped(line, '"') % 2 === 1;
      const tpl = countUnescaped(line, '`') % 2 === 1;
      const odd = [sq && "'", dq && '"', tpl && '`'].filter(Boolean);
      if (odd.length !== 1) {
        console.log('AMBIGUOUS ' + f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + '  odd=' + odd.join('') + '  js=' + js);
        out += src.slice(last, m.index + m[0].length);
        last = m.index + m[0].length;
        continue;
      }
      const q = odd[0];
      if (q === '`') repl = '${(window.UL_ICONS || {}).' + key + " || ''}";
      else repl = q + ' + ((window.UL_ICONS || {}).' + key + " || '') + " + q;
    }
    console.log('OK ' + f + ':' + (src.slice(0, m.index).split('\n').length) + '  ' + key + '  ' + (js ? 'js' : 'html'));
    out += src.slice(last, m.index + 1) + repl;
    last = m.index + m[0].length - 1;
    changed++;
  }
  out += src.slice(last);
  if (changed && APPLY) fs.writeFileSync(f, out);
}
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + '  ' + files.length + ' files scanned');

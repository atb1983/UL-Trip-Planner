/* scratch: pictographs used as an element's SOLE text content (icon position in markup) */
const fs = require('fs');
const path = require('path');

const PICTO = /[\u{1F5D1}\u{1F441}\u{1F321}\u{1F3D4}\u{26F0}\u{1F5FA}\u{1F648}\u{1F5DC}\u{1F3D5}\u{1F3D6}]/u;
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
    if (/\.(mjs|js|html)$/.test(e.name) && !/\.tests\.js$/.test(e.name)) files.push(p);
  }
};
for (const d of ['src', 'js', 'Utils']) if (fs.existsSync(d)) walk(d);

const COPY_FILES = ['js/i18n-dict.mjs', 'src/components/PluginCatalog.generated.html'];
// element text position: `>ICON<` with only whitespace / closing-tag scaffolding around
const re = new RegExp('>(\\s*' + PICTO.source + '\\uFE0F?\\s*)<', 'gu');
const out = [];
for (const f of files) {
  if (COPY_FILES.includes(f)) continue;
  const src = fs.readFileSync(f, 'utf8');
  const lines = src.split('\n');
  lines.forEach((ln, i) => {
    const g = new RegExp(re.source, 'gu');
    let m;
    while ((m = g.exec(ln))) out.push({ f, l: i + 1, line: ln.trim().slice(0, 150) });
  });
}
console.log('MARKUP ICON positions:', out.length);
const byFile = {};
for (const h of out) byFile[h.f] = (byFile[h.f] || 0) + 1;
for (const [f, n] of Object.entries(byFile).sort((a, b) => b[1] - a[1])) console.log('  ' + String(n).padStart(3) + '  ' + f);
console.log('\n--- occurrences ---');
for (const h of out) console.log(h.f + ':' + h.l + '  ' + h.line);

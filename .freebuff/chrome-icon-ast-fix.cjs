/* scratch: acorn-driven fix. Any `' + ((window.UL_ICONS || {}).svgX || '') + '`
 * that the parser sees inside a template literal is visible junk text — the
 * quasi must use `${...}` instead. Also catches the same shape inside a plain
 * string literal (report only: that needs the string's own quote). */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const APPLY = process.argv.includes('--apply');
const RE = /(['"]?)\s*\+\s*\(\(window\.UL_ICONS \|\| \{\}\)\.(svg\w+) \|\| ''\)\s*\+\s*(['"]?)/g;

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

const parse = (code) => {
  for (const opts of [{ sourceType: 'module' }, { sourceType: 'script' }]) {
    try {
      return acorn.parse(code, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, allowHashBang: true, ...opts });
    } catch { /* try next */ }
  }
  return null;
};

function walkAst(node, cb) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((n) => walkAst(n, cb)); return; }
  if (typeof node.type === 'string') cb(node);
  for (const k of Object.keys(node)) {
    if (k === 'type' || k === 'start' || k === 'end' || k === 'loc') continue;
    walkAst(node[k], cb);
  }
}

let total = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  if (!src.includes('UL_ICONS')) continue;
  const isHtml = /\.html$/.test(f);
  const masked = isHtml ? src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' ')) : src;
  const regions = [];
  if (isHtml) {
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(masked))) regions.push(m[2]);
  } else regions.push(masked);

  const edits = [];
  for (const code of regions) {
    const ast = parse(code);
    if (!ast) continue;
    walkAst(ast, (node) => {
      if (node.type === 'TemplateLiteral') {
        for (const q of node.quasis) {
          const hits = [...q.value.raw.matchAll(RE)];
          for (const h of hits) {
            edits.push({
              offset: q.start + h.index,
              len: h[0].length,
              text: '${(window.UL_ICONS || {}).' + h[2] + " || ''}",
              note: h[2] + ' in template quasi',
            });
          }
        }
      } else if (node.type === 'Literal' && typeof node.value === 'string' && RE.test(node.value)) {
        console.log('MANUAL ' + f + '  ' + node.value.slice(0, 80) + ' … is a plain string literal');
      }
      RE.lastIndex = 0;
    });
  }
  if (!edits.length) continue;
  // note: region offsets for HTML need the script's absolute position
  if (isHtml) {
    // recompute with absolute bases
    edits.length = 0;
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(masked))) {
      const bodyStart = m.index + m[0].indexOf('>', m[0].indexOf(m[1])) + 1;
      const ast = parse(m[2]);
      if (!ast) continue;
      walkAst(ast, (node) => {
        if (node.type !== 'TemplateLiteral') return;
        for (const q of node.quasis) {
          for (const h of [...q.value.raw.matchAll(RE)]) {
            edits.push({ offset: bodyStart + q.start + h.index, len: h[0].length, text: '${(window.UL_ICONS || {}).' + h[2] + " || ''}", note: h[2] + ' in template quasi' });
          }
        }
      });
    }
  }
  edits.sort((a, b) => b.offset - a.offset);
  let out = src;
  for (const e of edits) {
    total++;
    console.log('FIX  ' + f + ':' + (src.slice(0, e.offset).split('\n').length) + '  ' + e.note);
    out = out.slice(0, e.offset) + e.text + out.slice(e.offset + e.len);
  }
  if (APPLY) fs.writeFileSync(f, out);
}
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + ' — ' + total + ' junk scaffold(s)');

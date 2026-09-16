/* scratch: authoritative check. If an icon scaffold landed INSIDE a string or
 * template literal it becomes visible text — a real parser tells us. acorn
 * walks every literal/template quasi; HTML inline scripts are parsed the way
 * check-inline-scripts.mjs extracts them (comments stripped first). */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const APPLY = process.argv.includes('--apply');
const JUNK = /\(\(window\.UL_ICONS \|\| \{\}\)\.(svg\w+) \|\| ''\)/g;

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

const stripHtmlComments = (html) => html.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));

function literalsWithJunk(code, base, file) {
  let ast;
  try {
    ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
  } catch (e) {
    try {
      ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' });
    } catch (e2) {
      console.log('PARSE FAIL ' + file + ': ' + e2.message);
      return [];
    }
  }
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (typeof node.type !== 'string') return;
    if (node.type === 'TemplateLiteral') {
      for (const q of node.quasis) {
        const m = q.value.raw.match(JUNK);
        if (m) found.push({ start: base + q.start + 1, key: m[1], kind: 'template quasi' });
      }
    } else if (node.type === 'Literal' && typeof node.value === 'string') {
      const m = node.value.match(JUNK);
      if (m) found.push({ start: base + node.start + 1, key: m[1], kind: 'string literal' });
    }
    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc') continue;
      visit(node[k]);
    }
  };
  visit(ast);
  return found;
}

let junk = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  if (!src.includes('UL_ICONS')) continue;
  const hits = [];
  if (/\.html$/.test(f)) {
    const masked = stripHtmlComments(src);
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(masked))) {
      const bodyStart = m.index + m[0].indexOf('>', m[0].indexOf(m[1])) + 1;
      hits.push(...literalsWithJunk(m[2], bodyStart, f));
    }
    // non-script HTML text must not carry the scaffold either
    const textOnly = masked.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (x) => x.replace(/[^\n]/g, ' '));
    JUNK.lastIndex = 0;
    let jm;
    while ((jm = JUNK.exec(textOnly))) {
      hits.push({ start: jm.index, key: jm[1], kind: 'html text' });
    }
  } else {
    hits.push(...literalsWithJunk(src, 0, f));
  }
  if (!hits.length) continue;
  let out = src;
  hits.sort((a, b) => b.start - a.start);
  for (const h of hits) {
    const line = src.slice(0, h.start).split('\n').length;
    junk++;
    // the scaffold is inside a literal: for a template use interpolation, for a
    // plain string the literal must be closed and re-opened around it
    let repl;
    if (h.kind === 'html text') repl = null;
    else if (h.kind === 'template quasi') repl = '${(window.UL_ICONS || {}).' + h.key + " || ''}";
    else {
      // string literal: which quote opened it?
      const before = out.slice(Math.max(0, h.start - 40000), h.start);
      const open = /"([^"]*)$/.test(before) ? '"' : (/'([^']*)$/.test(before) ? "'" : null);
      repl = open ? open + ' + ((window.UL_ICONS || {}).' + h.key + " || '') + " + open : null;
    }
    console.log((repl ? 'FIX  ' : 'MANUAL ') + f + ':' + line + '  ' + h.key + '  inside ' + h.kind);
    if (!repl) continue;
    // replace the whole scaffold (which currently reads ` + ((...) || '') + ` variants)
    const full = new RegExp("(['\"`])?\\s*\\+\\s*\\(\\(window\\.UL_ICONS \\|\\| \\{\\}\\)\\." + h.key + " \\|\\| ''\\)\\s*\\+\\s*(['\"`])?", 'g');
    const seg = out.slice(h.start - 4, h.start + 120);
    const fixedSeg = seg.replace(full, repl);
    if (fixedSeg === seg) { console.log('    (scaffold not matched textually)'); continue; }
    out = out.slice(0, Math.max(0, h.start - 4)) + fixedSeg + out.slice(h.start - 4 + seg.length);
  }
  if (APPLY) fs.writeFileSync(f, out);
}
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + ' — ' + junk + ' scaffold(s) found inside literals');

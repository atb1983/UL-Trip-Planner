/* scratch codemod: an element's sole content must not be a pictograph (chrome
 * icon) — swap it for the UL_ICONS inline SVG, in the shape the site's context
 * needs. Run with --apply to write; default is a dry run. */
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
  [/\u{1F5DC}/u, 'svgClamp'],
];
const PICTO = new RegExp('(' + MAP.map(([re]) => re.source).join('|') + ')\\uFE0F?', 'u');

const literalSvg = (key) => {
  const src = fs.readFileSync('src/utils/UiKit.html', 'utf8');
  const m = new RegExp("\\b" + key + ": '([\\s\\S]*?)',\\n").exec(src);
  if (!m) throw new Error('icon not found in UiKit: ' + key);
  return m[1].replace(/' \+\n\s+'/g, '').replace(/' \+ '/g, '').replace(/^'|'$/g, '');
};

const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(mjs|js|html)$/.test(e.name) && !/\.tests\.js$/.test(e.name)) out.push(p);
  }
  return out;
};
const files = [];
for (const d of ['src', 'js', 'Utils']) if (fs.existsSync(d)) walk(d, files);

/* Classify every character of the file: html text, or a JS string state. */
function contextAt(text, isHtml) {
  const ctx = new Array(text.length).fill('html');
  let i = 0;
  let state = isHtml ? 'html' : 'code';
  let lineComment = false;
  while (i < text.length) {
    const ch = text[i];
    const two = text.slice(i, i + 2);
    if (state === 'html') {
      if (isHtml && text.slice(i, i + 7) === '<script') {
        const gt = text.indexOf('>', i);
        if (gt === -1) break;
        for (let k = i; k <= gt; k++) ctx[k] = 'html';
        i = gt + 1;
        state = 'code';
        continue;
      }
      ctx[i] = 'html';
      i++;
      continue;
    }
    // JS states
    ctx[i] = state;
    if (lineComment) {
      if (ch === '\n') lineComment = false;
      i++;
      continue;
    }
    if (two === '//') { lineComment = true; ctx[i] = state; ctx[i + 1] = state; i += 2; continue; }
    if (two === '/*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      for (let k = i; k < stop; k++) ctx[k] = state;
      i = stop;
      continue;
    }
    if (state === 'code') {
      if (ch === "'") { state = 'sq'; i++; continue; }
      if (ch === '"') { state = 'dq'; i++; continue; }
      if (ch === '`') { state = 'tpl'; i++; continue; }
      if (isHtml && text.slice(i, i + 9) === '</script>') {
        for (let k = i; k < i + 9; k++) ctx[k] = 'code';
        i += 9;
        state = 'html';
        continue;
      }
      i++;
      continue;
    }
    if (ch === '\\') { ctx[i] = state; i += 2; continue; }
    if ((state === 'sq' && ch === "'") || (state === 'dq' && ch === '"') || (state === 'tpl' && ch === '`')) {
      state = 'code';
      i++;
      continue;
    }
    i++;
  }
  return ctx;
}

const report = [];
for (const f of files) {
  const raw = fs.readFileSync(f, 'utf8');
  const isHtml = /\.html$/.test(f);
  const ctx = contextAt(raw, isHtml);
  let out = '';
  let i = 0;
  let changed = 0;
  while (i < raw.length) {
    const rest = raw.slice(i);
    const m = PICTO.exec(rest);
    if (!m) { out += rest; break; }
    const at = i + m.index;
    // require the icon to sit between `>` and `<` (element text position)
    const before = raw.slice(Math.max(0, at - 2), at);
    const afterCh = raw.slice(at + m[0].length, at + m[0].length + 1);
    if (!/>\s?$/.test(before.replace(/\s/g, ' ')) || !/^\s?</.test(afterCh)) {
      out += rest.slice(0, m.index + m[0].length);
      i = at + m[0].length;
      continue;
    }
    const key = MAP.find(([re]) => re.test(m[1]))[1];
    const where = ctx[at];
    let repl;
    if (where === 'html') repl = literalSvg(key);
    else if (where === 'sq') repl = "' + ((window.UL_ICONS || {})." + key + " || '') + '";
    else if (where === 'dq') repl = '" + ((window.UL_ICONS || {}).' + key + " || '') + \"";
    else if (where === 'tpl') repl = '${(window.UL_ICONS || {}).' + key + " || ''}";
    else { report.push('SKIP (js code) ' + f + ':' + raw.slice(0, at).split('\n').length + '  ' + m[1]); out += rest.slice(0, m.index + m[0].length); i = at + m[0].length; continue; }
    report.push('OK  ' + f + ':' + raw.slice(0, at).split('\n').length + '  ' + m[1] + ' -> ' + key + ' [' + where + ']');
    out += rest.slice(0, m.index) + repl;
    i = at + m[0].length;
    changed++;
  }
  if (changed && APPLY) fs.writeFileSync(f, out);
}
for (const r of report) console.log(r);
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + ' — ' + report.filter((r) => r.startsWith('OK')).length + ' rewritten, ' + report.filter((r) => r.startsWith('SKIP')).length + ' skipped');

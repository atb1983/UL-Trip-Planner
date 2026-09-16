/* scratch pass 3: icon positions of the MIGRATED families -> inline SVG.
 * Handles both spellings (literal glyph and `\uXXXX` / `\u{...}` escape) and
 * picks the replacement shape from the real parse: HTML text -> literal SVG,
 * JS string -> UL_ICONS scaffold in that string's own quote kind. */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const APPLY = process.argv.includes('--apply');

/* the families this app has migrated to inline SVG */
const MIGRATED = [
  [0x26F0, 0x26F0, 'svgMountain'], // ⛰
  [0x1F321, 0x1F321, 'svgThermometer'], // 🌡
  [0x1F324, 0x1F324, 'svgCloudSun'], // 🌤
  [0x1F327, 0x1F327, 'svgCloudRain'], // 🌧
  [0x1F32C, 0x1F32C, 'svgWind'], // 🌬
  [0x1F3D4, 0x1F3D4, 'svgMountain'], // 🏔
  [0x1F3D5, 0x1F3D5, 'svgCamp'], // 🏕
  [0x1F3D6, 0x1F3D6, 'svgBeach'], // 🏖
  [0x1F441, 0x1F441, 'svgEye'], // 👁
  [0x1F5D1, 0x1F5D1, 'svgTrash'], // 🗑
  [0x1F5FA, 0x1F5FA, 'svgMap'], // 🗺
];
const keyFor = (cp) => (MIGRATED.find(([lo, hi]) => cp >= lo && cp <= hi) || [])[2];

const uiKit = fs.readFileSync('src/utils/UiKit.html', 'utf8');
const literalSvg = (key) => {
  const m = new RegExp('\\b' + key + ": '([\\s\\S]*?)',\\n").exec(uiKit);
  if (!m) throw new Error('no such icon in UiKit: ' + key);
  return m[1].replace(/'\s*\n\s*\+\s*'/g, '');
};
const scaffold = (key, quote) => (quote === '`'
  ? '${(window.UL_ICONS || {}).' + key + " || ''}"
  : quote + ' + ((window.UL_ICONS || {}).' + key + " || '') + " + quote);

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

const blankComments = (text, isHtml) => text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(isHtml ? /<!--[\s\S]*?-->/g : /$^/g, (m) => m.replace(/[^\n]/g, ' '));

/* literal glyphs and escape spellings, with their RAW spans */
function scanGlyphs(text) {
  const out = [];
  const re = /\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})/g;
  const decoded = [];
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i);
    if (cp >= 0x2000 && !(cp >= 0xD800 && cp <= 0xDFFF)) {
      decoded.push({ cp, rawStart: i, rawEnd: i + String.fromCodePoint(cp).length });
      if (cp >= 0x10000) i++;
    }
  }
  // collapse surrogate escape pairs into single codepoints
  let m;
  const escapes = [];
  while ((m = re.exec(text))) {
    const cp = m[1] ? parseInt(m[1], 16) : parseInt(m[2], 16);
    escapes.push({ cp, rawStart: m.index, rawEnd: m.index + m[0].length });
  }
  for (let i = 0; i < escapes.length; i++) {
    const e = escapes[i];
    const lo = e.cp >= 0xD800 && e.cp <= 0xDBFF;
    const hi = escapes[i + 1] && escapes[i + 1].cp >= 0xDC00 && escapes[i + 1].cp <= 0xDFFF;
    if (lo && hi) {
      const cp = 0x10000 + ((e.cp - 0xD800) << 10) + (escapes[i + 1].cp - 0xDC00);
      out.push({ cp, rawStart: e.rawStart, rawEnd: escapes[i + 1].rawEnd });
      i++;
      continue;
    }
    if (lo || hi) continue;
    out.push(e);
  }
  return decoded.concat(out).sort((a, b) => a.rawStart - b.rawStart);
}

/* string context per offset, from the real parse of each script region */
function contextsFor(file, text) {
  const isHtml = /\.html$/.test(file);
  const regions = [];
  if (isHtml) {
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(text))) {
      const base = m.index + m[0].indexOf('>', m[0].indexOf(m[1])) + 1;
      regions.push({ base, code: m[2] });
    }
  } else regions.push({ base: 0, code: text });
  const nodes = [];
  for (const r of regions) {
    let ast = null;
    for (const o of [{ sourceType: 'module' }, { sourceType: 'script' }]) {
      try { ast = acorn.parse(r.code, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, ...o }); break; } catch { /* next */ }
    }
    if (!ast) continue;
    const visit = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(visit); return; }
      if (typeof n.type !== 'string') return;
      if (n.type === 'TemplateLiteral') for (const q of n.quasis) nodes.push({ start: r.base + q.start, end: r.base + q.end, quote: '`' });
      else if (n.type === 'Literal' && typeof n.value === 'string') nodes.push({ start: r.base + n.start, end: r.base + n.end, quote: r.code[n.start] });
      for (const k of Object.keys(n)) {
        if (['type', 'start', 'end', 'loc'].includes(k)) continue;
        visit(n[k]);
      }
    };
    visit(ast);
  }
  return { isHtml, nodes, regions };
}

let converted = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const isHtml = /\.html$/.test(f);
  const masked = blankComments(src, isHtml);
  const glyphs = scanGlyphs(masked).filter((g) => keyFor(g.cp));
  if (!glyphs.length) continue;
  const { nodes, regions } = contextsFor(f, src);
  const edits = [];
  for (const g of glyphs) {
    // icon position test on the masked text (escapes are zero-visible, so look
    // at the nearest non-space characters around the raw span)
    let a = g.rawStart - 1;
    while (a >= 0 && /\s/.test(masked[a])) a--;
    let b = g.rawEnd;
    // a selector immediately after the glyph may be an escape: skip it
    const sel = /^\\u(FE0F|\{FE0F\})/i.test(masked.slice(b));
    if (sel) b += masked.slice(b).match(/^\\u(FE0F|\{FE0F\})/i)[0].length;
    else if (masked.codePointAt(b) === 0xFE0F) b += 1;
    while (b < masked.length && /\s/.test(masked[b])) b++;
    if (masked[a] !== '>' || masked[b] !== '<') continue;
    const key = keyFor(g.cp);
    const host = nodes.find((n) => g.rawStart >= n.start && g.rawStart < n.end);
    const inScript = regions.some((r) => g.rawStart >= r.base && g.rawStart < r.base + r.code.length);
    // host = the string/template the parser put this offset in; without one the
    // glyph is markup text, which takes the literal SVG.
    const repl = host ? scaffold(key, host.quote) : literalSvg(key);
    edits.push({ start: g.rawStart, end: g.rawEnd, repl, note: f + ':' + (src.slice(0, g.rawStart).split('\n').length) + '  ' + key + '  ' + (host ? 'string ' + host.quote : 'html') });
  }
  if (!edits.length) continue;
  edits.sort((x, y) => y.start - x.start);
  let out = src;
  for (const e of edits) {
    out = out.slice(0, e.start) + e.repl + out.slice(e.end);
    converted++;
    console.log('OK ' + e.note);
  }
  if (APPLY) fs.writeFileSync(f, out);
}
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + ' — ' + converted + ' icon position(s)');

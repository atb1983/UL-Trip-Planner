const fs = require('fs');
const dict = fs.readFileSync('js/i18n-dict.mjs', 'utf8');

function blockKeys(src, locale) {
  const start = src.indexOf('\n  ' + locale + ': {');
  if (start < 0) return null;
  const i = src.indexOf('{', start);
  let depth = 0, end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) { end = j; break; } }
  }
  const body = src.slice(i, end);
  const keys = new Set();
  const re = /^\s*'([^']+)':/gm;
  let m;
  while ((m = re.exec(body))) keys.add(m[1]);
  return keys;
}

const en = blockKeys(dict, 'en');
const es = blockKeys(dict, 'es');
console.log('en keys:', en && en.size, '| es keys:', es && es.size);
if (en && es) {
  const onlyEn = [...en].filter((k) => !es.has(k));
  const onlyEs = [...es].filter((k) => !en.has(k));
  console.log('only EN:', onlyEn.length ? onlyEn.join(', ') : '(none)');
  console.log('only ES:', onlyEs.length ? onlyEs.join(', ') : '(none)');
}

const src = fs.readFileSync('src/panels/MapPanel.mjs', 'utf8');
const used = new Set();
let m;
const re = /_t\(\s*'([^']+)'/g;
while ((m = re.exec(src))) used.add(m[1]);
const missing = [...used].filter((k) => en && !en.has(k));
console.log('MapPanel _t keys:', used.size, '| missing from en:', missing.length ? missing.join(', ') : '(none)');

function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function val(locale, key) {
  const at = dict.indexOf('\n  ' + locale + ': {');
  const body = dict.slice(at);
  const r = new RegExp("\\s*'" + esc(key) + "':\\s*'((?:[^'\\\\]|\\\\.)*)'");
  const mm = r.exec(body);
  return mm ? mm[1] : null;
}

let drift = 0, noEn = 0, noEs = 0;
const re2 = /_t\(\s*'([^']+)'\s*,\s*'((?:[^'\\]|\\.)*)'/g;
const seen = new Set();
let m2;
while ((m2 = re2.exec(src))) {
  const key = m2[1], fb = m2[2];
  if (seen.has(key)) continue;
  seen.add(key);
  const enV = val('en', key);
  const esV = val('es', key);
  if (enV == null) { noEn++; console.log('  NO EN VALUE [' + key + ']'); }
  else if (enV !== fb) { drift++; console.log('  fallback drift [' + key + '] inline="' + fb + '" en="' + enV + '"'); }
  if (esV == null) { noEs++; console.log('  NO ES VALUE [' + key + ']'); }
}
console.log('checked inline-fallback keys:', seen.size, '| drift:', drift, '| missing EN:', noEn, '| missing ES:', noEs);

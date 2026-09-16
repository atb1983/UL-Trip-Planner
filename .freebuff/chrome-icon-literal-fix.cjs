/* scratch: the literal form was extracted badly (the UiKit value is a JS string
 * built with `' + '` line joins), so raw source landed in static markup. Find
 * the raw form and replace it with the joined literal. */
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const uiKit = fs.readFileSync('src/utils/UiKit.html', 'utf8');
const KEYS = ['svgTrash', 'svgEye', 'svgEyeOff', 'svgThermometer', 'svgMountain', 'svgCamp', 'svgBeach', 'svgMap'];
const RAW = {};
const CLEAN = {};
for (const k of KEYS) {
  const m = new RegExp('\\b' + k + ": '([\\s\\S]*?)',\\n").exec(uiKit);
  RAW[k] = m[1];
  CLEAN[k] = m[1].replace(/'\s*\n\s*\+\s*'/g, '').replace(/' \+ '/g, '');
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

for (const f of files) {
  if (f === 'src/utils/UiKit.html') continue;
  let src = fs.readFileSync(f, 'utf8');
  let touched = 0;
  for (const k of KEYS) {
    if (!src.includes(RAW[k])) continue;
    const n = src.split(RAW[k]).length - 1;
    src = src.split(RAW[k]).join(CLEAN[k]);
    console.log('REPAIR ' + f + '  ' + k + '  x' + n);
    touched += n;
  }
  if (touched && APPLY) fs.writeFileSync(f, src);
}
console.log((APPLY ? 'APPLIED' : 'DRY RUN') + ' — ' + files.length + ' files scanned');

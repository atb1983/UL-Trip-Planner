import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SCAN_ROOTS = ['src', 'js', 'Utils', 'server'];
const SKIP = new Set(['node_modules', 'public', 'vendor', '.git', '.freebuff', '.kilo', 'dist', 'build', 'coverage']);

function walk(dir, out = []) {
  let ents; try { ents = readdirSync(dir); } catch { return out; }
  for (const e of ents) {
    if (SKIP.has(e)) continue;
    const p = join(dir, e);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out);
    else if (/\.(mjs|js|html)$/.test(e)) out.push(p);
  }
  return out;
}

// A regex LITERAL body that parses "number , number": two capture groups that
// each match a signed decimal, separated by something that accepts a comma or
// a semicolon (optionally with whitespace).
const COORD_PAIR = /\(\s*-?\\?d[^()]{0,24}\)\s*(\[[^\]]{0,12}\]|\\s\*[;,]\s\*|,\s*)[^\/()]{0,10}?\(\s*-?\\?d[^()]{0,24}\)/;

const files = [];
for (const r of SCAN_ROOTS) walk(join(ROOT, r), files);
let n = 0;
for (const abs of files) {
  const rel = relative(ROOT, abs).split('\\').join('/');
  const src = readFileSync(abs, 'utf8');
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\/((?:\\.|\[(?:\\.|[^\]])*\]|[^/])+?)\/[gimsuy]*/g)) {
      if (!COORD_PAIR.test(m[1])) continue;
      // the separator must actually admit a comma or semicolon
      const sep = m[1].match(/\[[^\]]{0,12}\]|\\s\*[;,]\s\*|,/g) || [];
      if (!sep.some((s) => /[;,]/.test(s))) continue;
      console.log(`${rel}:${i + 1}  /${m[1]}/`);
      n++;
    }
  });
}
console.log('total', n);

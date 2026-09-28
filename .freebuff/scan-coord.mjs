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

export function scanRegexLiterals(src) {
  const out = [];
  let i = 0, line = 1, prev = '';
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; }
      i += 2; continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; i++;
      while (i < n && src[i] !== q) { if (src[i] === '\\') i++; else if (src[i] === '\n') line++; i++; }
      i++; prev = 'x'; continue;
    }
    if (c === '/') {
      const isDiv = /[)\]}]/.test(prev) || /[A-Za-z0-9_$]/.test(prev);
      if (!isDiv) {
        let j = i + 1, body = '', inClass = false, ok = true;
        for (; j < n; j++) {
          const d = src[j];
          if (d === '\\') { body += d + (src[j + 1] || ''); j++; continue; }
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) break;
          else if (d === '\n') { ok = false; break; }
          body += d;
        }
        if (ok) {
          out.push({ body, line });
          j++; while (j < n && /[a-z]/.test(src[j])) j++;
          i = j; prev = 'x'; continue;
        }
      }
      i++; prev = '/'; continue;
    }
    prev = c; i++;
  }
  return out;
}

/** Capture-group spans, tolerating one level of nesting (`(?:…)`). */
function groups(body) {
  const spans = [];
  const stack = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { while (i < body.length && body[i] !== ']') { if (body[i] === '\\') i++; i++; } continue; }
    if (c === '(') {
      if (body[i + 1] !== '?') stack.push(i);
      else if (body[i + 2] === ':' || body[i + 2] === '=' || body[i + 2] === '!' || body[i + 2] === '<') { stack.push(-1); }
      else stack.push(-1);
      continue;
    }
    if (c === ')') {
      const start = stack.pop();
      if (start >= 0) spans.push([start, i + 1]);
    }
  }
  return spans.sort((a, b) => a[0] - b[0]);
}

/** A coordinate PAIR: the FIRST two capture groups are each numeric, nothing
 *  but anchors/whitespace precedes the first, and what sits between them
 *  admits a comma or a semicolon.
 *
 *  Narrow on purpose. "number, number" also describes a DATE
 *  (`(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):…)`) and an rgba()
 *  literal, and a loose sweep would baseline those as coordinates forever.
 *  Only groups 1 and 2 are considered, so a date is judged on its own two
 *  fields — which are separated by `/`, not a comma. An UNANCHORED pair still
 *  counts: `(-?\d+(?:\.\d+)?)\s*,\s*(-?…)` is a real coordinate parser and
 *  the one shape a "must be anchored" rule would most dangerously miss. */
export function isCoordPair(body) {
  const g = groups(body);
  const nums = g.filter(([a, b]) => /\\d/.test(body.slice(a, b)));
  if (nums.length < 2) return false;
  const [a1, b1] = nums[0];
  const [a2, b2] = nums[1];
  if (!/^[\^\s]*$/.test(body.slice(0, a1))) return false;
  const between = body.slice(b1, a2);
  if (nums.length > 2 && g.indexOf(nums[1]) !== 1) { /* keep going */ }
  return /,/.test(between) || /;/.test(between);
}

const files = [];
for (const r of SCAN_ROOTS) walk(join(ROOT, r), files);
let n = 0;
for (const abs of files) {
  const rel = relative(ROOT, abs).split('\\').join('/');
  for (const { body, line } of scanRegexLiterals(readFileSync(abs, 'utf8'))) {
    if (!isCoordPair(body)) continue;
    console.log(`${rel}:${line}  /${body}/`);
    n++;
  }
}
console.log('total', n);

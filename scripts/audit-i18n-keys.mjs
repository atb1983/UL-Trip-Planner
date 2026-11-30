#!/usr/bin/env node
/**
 * audit-i18n-keys.mjs — referenced i18n keys must exist in the catalog.
 *
 * A translated dictionary is only useful if the UI actually points at keys that
 * exist. This audit finds statically referenced keys and fails when any are
 * missing from `js/i18n-dict.mjs` (both locales are covered by
 * audit:i18n-locale-parity, so presence in either locale block means the key is
 * in the catalog here — we load the dict module and check the union).
 *
 * It is intentionally conservative: it only reports LITERAL, statically-known
 * keys. Dynamic/template/computed keys are skipped (not provable here) rather
 * than guessed, so the gate stays high-signal.
 *
 * Sources scanned (app source, not generated public/ mirrors except where source
 * lives): data-i18n* attributes in .html/.mjs/.js, and literal globalT/resolveText/
 * lookupKey/t calls with a string key argument in JS/MJS/HTML script contexts.
 *
 * Usage: node scripts/audit-i18n-keys.mjs [--json]
 * Exit 0 when clean, 1 on missing keys.
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DICT_PATH = path.join(ROOT, 'js', 'i18n-dict.mjs');

const SCAN_ROOTS = ['src', 'js', 'scripts', 'server', 'proposal', 'fixtures'];
const EXCLUDE_DIRS = new Set(['node_modules', '.git', 'public', '.freebuff', 'desktop', 'mobile']);
const TEXT_EXTS = new Set(['.mjs', '.js', '.html', '.htm']);
const SKIP_FILES = new Set([
  path.join('js', 'i18n-dict.mjs'),
]);

/**
 * A literal that is CONCATENATED (`'panel.map.pointType' + label`) is a key
 * PREFIX, not a key: the complete key is only known at runtime. Reporting the
 * prefix is a false positive and, worse, it teaches people to ignore the gate.
 * Skipping it cannot hide a fully-missing key — the prefix is never used as a
 * complete key at that site.
 */
function isConcatPrefix(line, end) {
  return /^\s*\+/.test(line.slice(end));
}

function walk(dir, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    if (EXCLUDE_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    const rel = path.relative(ROOT, full);
    if (e.isDirectory()) { walk(full, out); continue; }
    if (!e.isFile()) continue;
    if (!TEXT_EXTS.has(path.extname(e.name))) continue;
    if (SKIP_FILES.has(rel)) continue;
    out.push({ full, rel });
  }
}

async function loadCatalog() {
  const mod = await import(pathToFileURL(DICT_PATH).href);
  const dict = mod.default || mod.i18nDict || mod;
  const keys = new Set();
  for (const loc of ['en', 'es']) {
    const block = (dict && dict[loc]) || {};
    for (const k of Object.keys(block)) keys.add(k);
  }
  return keys;
}

function isPlausibleKey(key) {
  if (!key) return false;
  if (/[${}`]/.test(key)) return false; // dynamic/template
  if (/\s/.test(key)) return false;
  if (/\\/.test(key)) return false; // escaped regex in test strings
  if (key.endsWith('.')) return false; // dynamic prefix: t('foo.bar.' + x)
  // Must look like an i18n key: segments separated by dots, no regex/code chars.
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(key)) return false;
  if (!key.includes('.')) return false; // our catalog is flat dotted keys
  // Avoid obvious code fragments matched by broad regexes.
  if (/[()\[\]|*+?!=<>]/.test(key)) return false;
  // Known dynamic-prefix stems used as key + suffix in source.
  if (/^widget\.gearPack\.loadmap\.(body_|zone_)/.test(key)) return false;
  if (/^panel\.gearOptimizer\.role$/.test(key)) return false;
  return true;
}

function addRef(map, key, rel, line, kind) {
  key = String(key || '').trim();
  if (!isPlausibleKey(key)) return;
  if (!map.has(key)) map.set(key, []);
  const arr = map.get(key);
  if (arr.length < 8) arr.push({ rel, line, kind });
}

function isTestFile(rel) {
  return /\.tests?\./.test(rel) || /(^|\/)tests?\//.test(rel) || rel.startsWith('scripts/testing/');
}

function scanFile(file, refs) {
  let src;
  try { src = fs.readFileSync(file.full, 'utf8'); } catch (_) { return; }
  if (isTestFile(file.rel)) return; // tests may reference fake/missing keys intentionally
  const lines = src.split('\n');
  // data-i18n* attributes: data-i18n="key", data-i18n-title="key" etc.
  const attrRe = /data-i18n(?:-[a-z-]+)?\s*=\s*(["'])([^"'<>\n]+?)\1/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    attrRe.lastIndex = 0;
    while ((m = attrRe.exec(line))) {
      if (isConcatPrefix(line, m.index + m[0].length)) continue;
      addRef(refs, m[2].trim(), file.rel, i + 1, 'attr');
    }
  }
  // Literal key calls: globalT('key'), resolveText('key', ...), lookupKey('key', ...)
  const callRe = /\b(?:window\.globalT|globalThis\.globalT|globalT|resolveText|lookupKey)\s*\(\s*(["'])([^"'\n]+?)\1/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    callRe.lastIndex = 0;
    while ((m = callRe.exec(line))) {
      if (isConcatPrefix(line, m.index + m[0].length)) continue;
      addRef(refs, m[2].trim(), file.rel, i + 1, 'call');
    }
  }
  // Common local helpers in app code: _t('key', ...), t('key', 'fallback'),
  // and component-scoped helpers like _atT/_atBriefingT/_atSosT that take
  // (dottedKey, fallback[, vars]). Require a dotted key to avoid noise.
  const helperRe = /\b(?:_t|gt|i18n\.t|this\.t|[A-Za-z_]\w*T)\s*\(\s*(["'])([A-Za-z0-9_.-]+(?:\.[A-Za-z0-9_.-]+)+)\1/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    helperRe.lastIndex = 0;
    while ((m = helperRe.exec(line))) {
      if (isConcatPrefix(line, m.index + m[0].length)) continue;
      addRef(refs, m[2].trim(), file.rel, i + 1, 'call');
    }
  }
}

async function main() {
  const wantJson = process.argv.includes('--json');
  const catalog = await loadCatalog();
  const files = [];
  for (const r of SCAN_ROOTS) {
    const full = path.join(ROOT, r);
    if (fs.existsSync(full)) walk(full, files);
  }
  const refs = new Map();
  for (const f of files) scanFile(f, refs);

  const missing = [];
  for (const [key, locs] of refs.entries()) {
    if (!catalog.has(key)) missing.push({ key, refs: locs });
  }
  missing.sort((a, b) => a.key.localeCompare(b.key));

  if (wantJson) {
    console.log(JSON.stringify({ missing }, null, 2));
  } else {
    if (missing.length === 0) {
      console.log('✓ audit-i18n-keys: all statically referenced keys exist (' + refs.size + ' unique key(s) referenced).');
    } else {
      console.log('✗ audit-i18n-keys: ' + missing.length + ' missing key(s) referenced in source:');
      for (const m of missing.slice(0, 80)) {
        const where = m.refs.map(r => r.rel + ':' + r.line).join(', ');
        console.log('  - ' + m.key + '  (' + where + ')');
      }
      if (missing.length > 80) console.log('  ... and ' + (missing.length - 80) + ' more');
    }
  }
  process.exit(missing.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[audit-i18n-keys] failed:', err && err.stack || err);
  process.exit(1);
});

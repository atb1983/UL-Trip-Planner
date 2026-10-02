#!/usr/bin/env node
/**
 * audit-i18n-locale-parity.mjs — the two halves of "is this translated?"
 *
 * A dictionary with Spanish entries in it is not a translated app, and the two
 * ways that fails are invisible to a reader who only works in one language:
 *
 *  1. A KEY that exists in one locale and not the other. HARD, no baseline: the
 *     correct answer is zero, because a missing key is not a wording choice, it is
 *     a string the other language cannot render at all. This is the half worth
 *     being strict about, so it has no escape hatch.
 *
 *  2. A key whose Spanish is BYTE-IDENTICAL to its English. This is where the
 *     judgement lives: `km`, `Wikipedia`, `°C · km · g`, a password placeholder and
 *     a brand name are all correctly identical, while `Recommended` sitting in
 *     the Spanish block while five sibling keys say `Recomendado` is a bug. So it
 *     is BASELINED and the gate fails on GROWTH only — the standard trade this
 *     repo uses elsewhere (see AGENTS.md §5.5).
 *
 * The baseline is a RECORD, never a reference: it lists the keys, and like the
 * other baselines here it is excluded from its own search corpus so writing a
 * candidate's path into it cannot make the next run believe that candidate is
 * inbound (the `dead-source` lesson, §8).
 *
 * Usage:  node scripts/audit-i18n-locale-parity.mjs [--update] [--json]
 * Exit 0 when clean, 1 on findings.
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DICT = path.join(ROOT, 'js', 'i18n-dict.mjs');
const BASELINE = path.join(ROOT, 'scripts', 'i18n-locale-parity-baseline.json');
const SELF = path.basename(fileURLToPath(import.meta.url));

/**
 * Pull one locale block out by BRACE MATCHING from `locale: {`.
 *
 * The first cut of this read the block with a fixed line range (`en` up to the
 * line `es:` appears on), which silently mis-attributes every key added above
 * that line by a concurrent edit — the audit would then report a clean tree while
 * comparing the English block against half the Spanish one. Brace matching
 * cannot drift when lines are inserted.
 */
function localeEntries(src, locale) {
  const at = src.indexOf('\n  ' + locale + ': {');
  if (at < 0) throw new Error('locale block not found: ' + locale);
  const open = src.indexOf('{', at);
  let depth = 0, i = open, end = -1;
  for (; i < src.length; i++) {
    const ch = src[i];
    // Skip over strings and comments so a brace inside a value cannot unbalance
    // the count — Spanish copy contains apostrophes and braces ({n} placeholders).
    if (ch === '/' && src[i + 1] === '*') { const c = src.indexOf('*/', i + 2); if (c < 0) break; i = c + 1; continue; }
    if (ch === '/' && src[i + 1] === '/') { const c = src.indexOf('\n', i); if (c < 0) break; i = c; continue; }
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch; i++;
      while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) break;
        i++;
      }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end < 0) throw new Error('unbalanced locale block: ' + locale);
  const body = src.slice(open + 1, end);
  const out = new Map();
  /* Only FLAT entries, and BOTH quote styles. A single-quoted-only pattern is a
     silent under-report: the English block writes values like "Today's Tips" with
     DOUBLE quotes precisely because they contain an apostrophe, so a
     single-quoted regex quietly drops every one of them — and then reports the
     Spanish block as holding keys English does not have. The backreference makes
     the two ends of each pair agree, and the key and the value may be quoted
     independently. */
  const unq = (v) => v.replace(/\\'/g, "'").replace(/\\"/g, '"');
  /* The VALUE is matched as two explicit alternatives, one per quote style, each
     excluding only ITS OWN quote character. The earlier version shared one content
     class that excluded both, so a double-quoted value containing an apostrophe
     — "Today's Tips", which is exactly why the English block uses double quotes at
     all — could not match and was dropped, and the gate then reported the SPANISH
     block as holding seventeen keys English lacks. Two alternatives is what makes
     the two quote styles independent of one another. */
  const re = /(['"])([A-Za-z0-9_.\-\/ ]*?)\1\s*:\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g;
  let m;
  while ((m = re.exec(body))) {
    const key = m[2];
    const val = m[3] !== undefined ? m[3] : m[4];
    if (!out.has(key)) out.set(key, unq(val === undefined ? '' : val));
  }
  return out;
}

function readBaseline() {
  if (!fs.existsSync(BASELINE)) return { identical: [] };
  try { return JSON.parse(fs.readFileSync(BASELINE, 'utf8')); } catch (_) { return { identical: [] }; }
}

function main() {
  const argv = process.argv.slice(2);
  const src = fs.readFileSync(DICT, 'utf8');
  const en = localeEntries(src, 'en');
  const es = localeEntries(src, 'es');
  const base = readBaseline();
  const baselined = new Set(base.identical || []);

  // ── half 1: a key in one locale only. HARD. ──
  const missingInEs = [...en.keys()].filter((k) => !es.has(k)).sort();
  const missingInEn = [...es.keys()].filter((k) => !en.has(k)).sort();

  // ── half 2: identical values. Growth only. ──
  const identical = [...es.keys()].filter((k) => en.has(k) && en.get(k) === es.get(k)).sort();
  const growth = identical.filter((k) => !baselined.has(k));
  const reduced = [...baselined].filter((k) => !identical.includes(k));

  // Anti-no-op floors. A sweep that suddenly finds nothing usually means the
  // parser stopped matching, which is indistinguishable from a clean dict.
  const floors = { en: 2000, es: 2000, identicalFloor: 20 };
  const floorFails = [];
  if (en.size < floors.en) floorFails.push('EN entries ' + en.size + ' < ' + floors.en);
  if (es.size < floors.es) floorFails.push('ES entries ' + es.size + ' < ' + floors.es);
  if (identical.length < floors.identicalFloor) floorFails.push('identical values ' + identical.length + ' < ' + floors.identicalFloor);

  if (argv.includes('--update')) {
    fs.writeFileSync(BASELINE, JSON.stringify({
      note: 'ES values byte-identical to EN that are deliberately identical: units, proper nouns, brands, placeholders, emoji and format templates. Values here are ACCEPTED; growth beyond this list fails the gate. Recorded by audit-i18n-locale-parity.mjs.',
      identical,
    }, null, 1) + '\n');
    console.log('[i18n-parity] baseline recorded — ' + identical.length + ' accepted identical value(s)');
    if (reduced.length) console.log('[i18n-parity] no longer identical (safe to drop from the baseline): ' + reduced.join(', '));
    return 0;
  }

  const report = {
    scanned: { en: en.size, es: es.size },
    missingInEs, missingInEn, growth, floorFails,
    identicalCount: identical.length,
    baselinedCount: baselined.size,
  };

  if (argv.includes('--json')) { console.log(JSON.stringify(report, null, 2)); }
  else {
    console.log('[i18n-parity] scanned ' + en.size + ' English and ' + es.size + ' Spanish keys (' + identical.length + ' identical values, ' + baselined.size + ' accepted)');
    for (const k of missingInEn) console.log('  ✗ [missing-en] ' + k + ' — has Spanish, no English');
    for (const k of missingInEs) console.log('  ✗ [missing-es] ' + k + ' — has English, no Spanish');
    for (const k of growth) console.log('  ✗ [untranslated] ' + k + ' — ES is byte-identical to EN and is not on the accepted list');
    for (const f of floorFails) console.log('  ✗ [anti-no-op] ' + f + ' — the sweep itself may have stopped matching');
  }

  const failed = missingInEn.length + missingInEs.length + growth.length + floorFails.length;
  if (failed) {
    if (!argv.includes('--json')) {
      console.log('✗ audit-i18n-locale-parity: ' + failed + ' finding(s).');
      console.log('  A deliberately identical value is not a bug — units, proper nouns, brands and placeholders belong on the');
      console.log('  accepted list: node ' + SELF + ' --update   (only after checking the value really should be identical.)');
    }
    process.exit(1);
  }
  console.log('✓ audit-i18n-locale-parity: both locales cover every key, and no new value is an English copy.');
  return 0;
}

process.exit(main());
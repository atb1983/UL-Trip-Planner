#!/usr/bin/env node
/**
 * scripts/check-agents-manual.mjs — is AGENTS.md ONE manual, or two?
 * ============================================================================
 *
 * WHAT IT CATCHES, AND WHY IT IS NOT HYPOTHETICAL
 *
 * `AGENTS.md` shipped at **906 lines with a duplicated region** (committed at
 * `a598de48`), against 553 lines of actual content. Nothing about that is
 * visible while editing: the file renders, every section number is plausible,
 * and the two copies sit far enough apart that a reader lands on the same
 * paragraph twice and concludes the manual is simply long. It was repaired by
 * hand, and a hand repair is a repair with no gate: the same commit shape would
 * pass every other check in `check:all`, because none of them read this file.
 *
 * The duplication is only half the damage. The seam lands MID-BULLET — the copy
 * was cut inside a paragraph, so the resumed region begins with an orphaned
 * tail (`A sweep that read no names … not agreeing.), \`window.PendingDeletes\` (the
 * ONE "a delete the next read must`) and the line it interrupted is a code span
 * cut in half. A duplicated document and a spliced one are different failures
 * with different fixes, so they are measured separately below.
 *
 * WHAT IT MEASURES — and what each signal was measured AGAINST
 *
 *   copy.title        exactly one H1. The manual has one title by definition.
 *   copy.heading      a heading whose normalized text occurs twice. A section
 *                     that exists twice is a section that will be edited once.
 *   copy.block        a run of >= 2 consecutive non-empty lines (>= 60 chars
 *                     normalized) that occurs twice. This is the signal that
 *                     caught the shipped file: 0 here, **123** in the duplicate.
 *   copy.bullet       a normalized bullet of >= 60 chars that occurs twice:
 *                     **64** in the duplicate.
 *   splice.backtick   a paragraph with an ODD number of backticks. A code span
 *                     never spans lines in this file, so an odd count is a span
 *                     cut in half — the splice's signature. (It also found two
 *                     REAL defects in the repaired file, both fixed: a deleted
 *                     closing backtick on the hi/lo bullet and a stray `)` at
 *                     the end of the Services bullet.)
 *   splice.fragment   a bullet whose first character is lowercase — the shape a
 *                     hand-pasted fragment takes.
 *   splice.dangling   a paragraph ending on `,` `;` or `:`.
 *
 * WHAT IT DELIBERATELY DOES NOT CLAIM
 *
 * Four candidate signals were measured and DROPPED, because they fired on the
 * repaired file and so could not distinguish anything (a gate that reports the
 * healthy tree is a gate nobody reads):
 *
 *   * "a continuation line starting lowercase after a completed sentence" —
 *     2 findings in the repaired file AND 2 in the duplicate.
 *   * "an unbalanced closing paren" — 21 vs 28: `1)` enumerations and parens
 *     spanning lines dominate the signal.
 *   * "a bullet whose text is a prefix of another bullet" — 0 and 0; the
 *     shipped seam truncated a CONTINUATION line, not a bullet.
 *   * a line-count or byte ceiling — it would fail every legitimate addition,
 *     which is how a ceiling stops being read.
 *
 * So the honest contract is duplication + structural integrity, not prose. The
 * gate cannot tell a clumsy sentence from a cut one, and claiming otherwise is
 * how a lint ends up with a suppression list.
 *
 * THE ANTI-NO-OP FLOOR
 *
 * A sweep that reads nothing is not a clean tree. The file must actually look
 * like the manual (>= 200 lines, >= 40 bullets, >= 10 headings, >= 2 KB) or the
 * gate FAILS with `floor`, so pointing it at the wrong path, a truncated file, or
 * an empty string cannot pass. `scanned` is printed on every run for the same
 * reason.
 *
 * USAGE
 *
 *   node scripts/check-agents-manual.mjs             # gate (exit 1 on any finding)
 *   node scripts/check-agents-manual.mjs --json
 *   node scripts/check-agents-manual.mjs --agents <path>
 *
 * `--agents <path>` exists so the self-test can point this gate at FIXTURES —
 * including the pre-repair duplicate — instead of mutating the live manual to
 * find out whether it fires. `scripts/check-agents-manual.tests.js` does that.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const argIdx = process.argv.indexOf('--agents');
const EXPLICIT = argIdx > -1 && process.argv[argIdx + 1] ? path.resolve(process.argv[argIdx + 1]) : null;
const AGENTS = EXPLICIT || path.join(ROOT, 'AGENTS.md');
const AS_JSON = process.argv.includes('--json');

/** The manual must still look like the manual, or a clean verdict is meaningless. */
const FLOORS = { lines: 200, bullets: 40, headings: 10, bytes: 2048 };
// A block shorter than this is a shared bullet lead, not a duplicated section.
const MIN_BLOCK_LINES = 2;
const MIN_BLOCK_CHARS = 60;
const MIN_BULLET_CHARS = 60;

const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const countOf = (s, re) => (s.match(re) || []).length;

/**
 * Group the file into paragraphs: a bullet plus its indented continuation
 * lines. This is the unit both integrity signals need — a code span or a
 * sentence that was cut lands INSIDE one of these, and measuring per line
 * misses a bullet whose last continuation line is the fragment.
 */
function paragraphs(lines) {
  const out = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*[-*]\s+/.test(line)) {
      if (cur) out.push(cur);
      cur = { line: i + 1, parts: [line] };
    } else if (cur && /^\s{2,}\S/.test(line) && line.trim()) {
      cur.parts.push(line);
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function scanAgentsManual(text) {
  const findings = [];
  const lines = text.split('\n');
  const paras = paragraphs(lines);

  const scanned = {
    lines: lines.length,
    bytes: Buffer.byteLength(text, 'utf8'),
    bullets: paras.length,
    headings: lines.filter((l) => /^#{1,6} /.test(l)).length,
    h1: lines.filter((l) => /^# /.test(l)).length,
  };

  // ── copy: two manuals in one file ──────────────────────────────────────
  if (scanned.h1 !== 1) {
    findings.push({
      rule: 'copy.title',
      line: lines.findIndex((l) => /^# /.test(l)) + 1,
      detail: `expected exactly one H1 title, found ${scanned.h1}`,
    });
  }

  const byHeading = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = /^#{1,6}\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    const key = norm(m[1]);
    if (!key) continue;
    if (!byHeading.has(key)) byHeading.set(key, []);
    byHeading.get(key).push(i + 1);
  }
  for (const [key, where] of byHeading) {
    if (where.length < 2) continue;
    findings.push({
      rule: 'copy.heading',
      line: where[1],
      detail: `section "${key}" appears ${where.length}× (lines ${where.join(', ')}) — a section that exists twice is one that will be edited once`,
    });
  }

  // Blocks: consecutive non-empty lines, stopping at a heading so a section is
  // never glued to the next one. The shipped duplicate had 123 of these.
  const byBlock = new Map();
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const block = [lines[i]];
    let j = i + 1;
    while (j < lines.length && lines[j].trim() && !/^#{1,6}\s/.test(lines[j])) {
      block.push(lines[j]);
      j += 1;
    }
    if (block.length < MIN_BLOCK_LINES) continue;
    const key = norm(block.join('\n'));
    if (key.length < MIN_BLOCK_CHARS) continue;
    if (!byBlock.has(key)) byBlock.set(key, []);
    byBlock.get(key).push({ line: i + 1, lines: block.length });
  }
  let duplicatedBlockLines = 0;
  for (const [key, where] of byBlock) {
    if (where.length < 2) continue;
    const extra = where.slice(1).reduce((a, b) => a + b.lines, 0);
    duplicatedBlockLines += extra;
    findings.push({
      rule: 'copy.block',
      line: where[1].line,
      detail: `${where.length}× the same ${where[0].lines}-line block (lines ${where.map((w) => w.line).join(', ')}; ${extra} duplicated lines): "${key.slice(0, 70)}…"`,
    });
  }

  // Bullets: the same paragraph written twice. Reported separately from blocks
  // because a duplicated BULLET is the unit an editor actually merges, and it
  // is what "the same contract is stated twice" looks like.
  const byBullet = new Map();
  for (const p of paras) {
    const key = norm(p.parts.join(' ').replace(/^\s*[-*]\s+/, ''));
    if (key.length < MIN_BULLET_CHARS) continue;
    if (!byBullet.has(key)) byBullet.set(key, []);
    byBullet.get(key).push(p.line);
  }
  for (const [key, where] of byBullet) {
    if (where.length < 2) continue;
    findings.push({
      rule: 'copy.bullet',
      line: where[1],
      detail: `the same bullet appears ${where.length}× (lines ${where.join(', ')}): "${key.slice(0, 70)}…"`,
    });
  }

  // ── splice: one bullet cut mid-sentence ─────────────────────────────────
  for (const p of paras) {
    const raw = p.parts.join('\n');
    const ticks = countOf(raw, /`/g);
    if (ticks % 2) {
      findings.push({
        rule: 'splice.backtick',
        line: p.line,
        detail: `${ticks} backticks — an odd count is a code span cut in half (a span never crosses a line here)`,
      });
    }
    const m = /^\s*[-*]\s+(\S)/.exec(p.parts[0]);
    if (m && m[1] >= 'a' && m[1] <= 'z') {
      findings.push({
        rule: 'splice.fragment',
        line: p.line,
        detail: `bullet starts with "${m[1]}" — the shape a mid-sentence fragment takes when it was pasted as a bullet`,
      });
    }
    const tail = p.parts[p.parts.length - 1].trim();
    if (/[,;:]$/.test(tail)) {
      findings.push({
        rule: 'splice.dangling',
        line: p.line,
        detail: `bullet ends on "${tail.slice(-1)}" — the sentence was cut here`,
      });
    }
  }

  // ── the anti-no-op floor ────────────────────────────────────────────────
  const short = [];
  if (scanned.lines < FLOORS.lines) short.push(`lines ${scanned.lines} < ${FLOORS.lines}`);
  if (scanned.bytes < FLOORS.bytes) short.push(`bytes ${scanned.bytes} < ${FLOORS.bytes}`);
  if (scanned.bullets < FLOORS.bullets) short.push(`bullets ${scanned.bullets} < ${FLOORS.bullets}`);
  if (scanned.headings < FLOORS.headings) short.push(`headings ${scanned.headings} < ${FLOORS.headings}`);
  if (short.length) {
    findings.push({
      rule: 'floor',
      line: 1,
      detail: `this does not look like the manual (${short.join('; ')}) — a sweep that read almost nothing is not a clean tree, so the RIGHT path matters`,
    });
  }

  return { findings, scanned, duplicatedBlockLines };
}

// ── CLI ────────────────────────────────────────────────────────────────────
function main() {
  if (!fs.existsSync(AGENTS)) {
    console.error(`[agents-manual] no such file: ${AGENTS}`);
    process.exit(2);
  }
  const text = fs.readFileSync(AGENTS, 'utf8');
  const result = scanAgentsManual(text);
  const { findings, scanned, duplicatedBlockLines } = result;

  if (AS_JSON) {
    console.log(JSON.stringify({
      file: path.relative(ROOT, AGENTS) || AGENTS,
      ok: findings.length === 0,
      scanned,
      duplicatedBlockLines,
      findings,
    }, null, 2));
    process.exit(findings.length ? 1 : 0);
  }

  const label = path.relative(ROOT, AGENTS) || AGENTS;
  console.log(`[agents-manual] ${label} — ${scanned.lines} lines, ${scanned.bullets} bullets, ${scanned.headings} headings, ${scanned.h1} title`);
  if (!findings.length) {
    console.log('[agents-manual] OK — one copy of the manual, no bullet spliced mid-sentence');
    process.exit(0);
  }
  console.log(`[agents-manual] ${findings.length} finding(s)`);
  for (const f of findings) {
    console.log(`  ✗ [${f.rule}] ${label}:${f.line} — ${f.detail}`);
  }
  const copies = findings.filter((f) => f.rule.startsWith('copy.'));
  const splices = findings.filter((f) => f.rule.startsWith('splice.'));
  if (copies.length) console.log(`  · ${copies.length} copy finding(s), ${duplicatedBlockLines} duplicated block line(s)`);
  if (splices.length) console.log(`  · ${splices.length} splice finding(s)`);
  if (findings.some((f) => f.rule === 'floor')) {
    console.log('  · the floor fired: is --agents pointing at the manual, or at a truncated file?');
  }
  process.exit(1);
}

// Only run as a CLI; importing the scan (the self-test does) must not exit.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}

export { paragraphs, FLOORS };
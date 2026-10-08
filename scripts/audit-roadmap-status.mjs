#!/usr/bin/env node
/**
 * scripts/audit-roadmap-status.mjs — PR-R5.x
 * ==============================================
 * Validates docs/00-index/ROADMAP_STATUS.json5 against:
 *   1. JSON5 shape: parses, `prs` is an array, every entry has id/title/status/owners/evidence.
 *   2. Status enum: only `done | partial | open`.
 *   3. Owner classes: only `S | D | P | B`.
 *   4. Cross-reference (forward): when the remediation roadmap markdown is
 *      present, every `#### PR-` heading in it has a matching entry in the
 *      status file. The markdown roadmap was retired (commit d888853);
 *      docs/00-index/ROADMAP_STATUS.json5 is now the source of truth, so its absence
 *      is not an error — only the status file is required.
 *   5. Cross-reference (reverse): when the roadmap is present, every PR id in
 *      the status file appears somewhere in its text, so a removed/renamed PR
 *      cannot leave a stale status entry behind.
 *   6. Evidence existence: every evidence path listed for `done` or
 *      `partial` PRs must exist on disk (an `open` PR may leave evidence
 *      empty — it is not yet implemented).
 *   7. Duplicate ids are rejected.
 *
 * Exit 0: clean  |  Exit 1: violations found
 *
 * Usage: node scripts/audit-roadmap-status.mjs
 *
 * Wired into: npm run audit:roadmap-status
 * Referenced from: check:all and check:gates (via package.json)
 */

import { readFileSync, existsSync } from 'fs';
import { join, resolve } from 'path';

const PROJECT_ROOT = resolve(import.meta.dirname, '..');
const STATUS_FILE = join(PROJECT_ROOT, 'docs', '00-index', 'ROADMAP_STATUS.json5');
const ROADMAP_FILE = join(PROJECT_ROOT, 'docs', 'architecture-security-ux-remediation-roadmap.md');

const ALLOWED_STATUS = new Set(['done', 'partial', 'open']);
const ALLOWED_OWNERS = new Set(['S', 'D', 'P', 'B']);

// JSON5 parse strategy (matches scripts/validate-config.mjs): the status file
// uses double-quoted keys/values with // comments and trailing commas, so a
// comment/trailing-comma strip + JSON.parse is sufficient.
function stripJson5Comments(src) {
  return src
    .replace(/\/\/[^\n]*/g, '')
    .replace(/,\s*([}\]])/g, '$1');
}

function loadJson5(filePath) {
  const raw = readFileSync(filePath, 'utf8');
  return JSON.parse(stripJson5Comments(raw));
}

function extractRoadmapPrHeadings(roadmapSrc) {
  const ids = new Set();
  const re = /^####\s+(PR-R[0-9]+\.[0-9]+)/gm;
  let m;
  while ((m = re.exec(roadmapSrc)) !== null) ids.add(m[1]);
  return ids;
}

// All PR ids mentioned anywhere in the roadmap. The roadmap references active
// PRs as `PR-Rx.y` (headings, §5 order, §7 metrics) but completed PRs in the
// §1.1 summary table appear as `Rx.y` without the `PR-` prefix. Accept both
// forms so a stale status entry for a removed PR is caught regardless of how
// the roadmap writes it.
function extractRoadmapAllPrIds(roadmapSrc) {
  const ids = new Set();
  const re = /(?:PR-)?R[0-9]+\.[0-9]+/g;
  let m;
  while ((m = re.exec(roadmapSrc)) !== null) {
    // Normalize to the canonical PR-Rx.y id form.
    ids.add('PR-' + m[0].replace(/^PR-/, ''));
  }
  return ids;
}

function main() {
  const violations = [];

  // 0. Status file is required; the markdown roadmap is optional (retired).
  if (!existsSync(STATUS_FILE)) {
    console.error('[FAIL] Missing docs/00-index/ROADMAP_STATUS.json5');
    process.exit(1);
  }
  const roadmapPresent = existsSync(ROADMAP_FILE);

  // 1. Parse
  let data;
  try {
    data = loadJson5(STATUS_FILE);
  } catch (e) {
    console.error('[FAIL] docs/00-index/ROADMAP_STATUS.json5 does not parse: ' + e.message);
    process.exit(1);
  }

  if (!data || !Array.isArray(data.prs)) {
    console.error('[FAIL] docs/00-index/ROADMAP_STATUS.json5 must have a top-level `prs` array');
    process.exit(1);
  }

  const byId = new Map();
  for (const pr of data.prs) {
    if (!pr || typeof pr !== 'object') {
      violations.push('prs[] contains a non-object entry');
      continue;
    }
    const { id, title, status, owners, evidence } = pr;

    // id
    if (typeof id !== 'string' || !/^PR-R[0-9]+\.[0-9]+$/.test(id)) {
      violations.push(`Invalid PR id: ${JSON.stringify(id)}`);
      continue;
    }
    if (byId.has(id)) {
      violations.push(`Duplicate PR id: ${id}`);
      continue;
    }

    // title
    if (typeof title !== 'string' || title.trim() === '') {
      violations.push(`${id}: missing title`);
    }

    // status
    if (!ALLOWED_STATUS.has(status)) {
      violations.push(`${id}: invalid status "${status}" (allowed: ${[...ALLOWED_STATUS].join(', ')})`);
    }

    // owners
    if (!Array.isArray(owners) || owners.length === 0) {
      violations.push(`${id}: owners must be a non-empty array`);
    } else {
      for (const o of owners) {
        if (!ALLOWED_OWNERS.has(o)) violations.push(`${id}: invalid owner "${o}" (allowed: ${[...ALLOWED_OWNERS].join(', ')})`);
      }
    }

    // evidence
    if (!Array.isArray(evidence)) {
      violations.push(`${id}: evidence must be an array`);
    } else {
      for (const p of evidence) {
        if (typeof p !== 'string' || p.trim() === '') {
          violations.push(`${id}: empty evidence path`);
          continue;
        }
        if (!existsSync(join(PROJECT_ROOT, p))) {
          violations.push(`${id}: evidence file missing on disk: ${p}`);
        }
      }
      if ((status === 'done' || status === 'partial') && evidence.length === 0) {
        violations.push(`${id}: status "${status}" requires at least one evidence path`);
      }
    }

    byId.set(id, pr);
  }

  // 4-5. Cross-reference checks run only when the retired roadmap is present.
  let roadmapHeadings = new Set();
  if (roadmapPresent) {
    const roadmapSrc = readFileSync(ROADMAP_FILE, 'utf8');
    roadmapHeadings = extractRoadmapPrHeadings(roadmapSrc);
    for (const h of [...roadmapHeadings].sort()) {
      if (!byId.has(h)) {
        violations.push(`Roadmap heading ${h} has no entry in docs/00-index/ROADMAP_STATUS.json5`);
      }
    }

    // Reverse cross-reference: status entries must still be referenced in the roadmap.
    const roadmapAllIds = extractRoadmapAllPrIds(roadmapSrc);
    for (const id of [...byId.keys()].sort()) {
      if (!roadmapAllIds.has(id)) {
        violations.push(`Status entry ${id} is not referenced anywhere in the roadmap — remove it or re-add the PR`);
      }
    }
  }

  // Report
  if (violations.length > 0) {
    console.error(`audit:roadmap-status — ${violations.length} violation(s):`);
    for (const v of violations) console.error('  ✗ ' + v);
    console.error('\nFix docs/00-index/ROADMAP_STATUS.json5 (status enum: done|partial|open; owners: S|D|P|B; evidence must exist on disk).');
    process.exit(1);
  }

  const crossRef = roadmapPresent
    ? `, ${roadmapHeadings.size} roadmap headings, all cross-referenced both ways`
    : ', markdown roadmap retired — cross-reference checks skipped';
  console.log(`audit:roadmap-status — OK (${data.prs.length} PRs${crossRef}, evidence verified)`);
  process.exit(0);
}

main();

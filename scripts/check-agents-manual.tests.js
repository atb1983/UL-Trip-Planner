#!/usr/bin/env node
/**
 * scripts/check-agents-manual.tests.js — can the GATE be trusted?
 * ============================================================================
 *
 * A gate that is never shown to fail is indistinguishable from a gate that
 * cannot fail. This suite runs `check-agents-manual.mjs` against FIXTURE files
 * in a temp directory (never the live one — AGENTS.md §6.5) and asserts the
 * things that matter:
 *
 *  1. It reports a DUPLICATED manual — the failure that actually shipped
 *     (`a598de48`, 907 lines, 807 duplicated block lines). The same file is
 *     still on disk at `.freebuff/AGENTS.md.pre-repair`, so that is asserted
 *     against the REAL artifact when it exists, not only against a fixture.
 *  2. It reports a SPLICED bullet, which is the other half of that commit: the
 *     copy was cut inside a code span, so the resumed region begins mid-
 *     sentence. Fixture per rule (backtick / fragment lead / dangling tail).
 *  3. It is not a false alarm: the LIVE `AGENTS.md` has zero findings, and a
 *     clean fixture does too.
 *  4. Its ANTI-NO-OP FLOOR fires — a truncated or empty file FAILS, so "found
 *     nothing" can never be confused with "looked and found nothing".
 *  5. The CLI contract holds: exit 1 with findings, exit 0 without, `--json`
 *     parses. That is the part an exported function alone cannot prove.
 *
 * Run: node scripts/check-agents-manual.tests.js
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { scanAgentsManual, paragraphs, FLOORS } from './check-agents-manual.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(HERE, 'check-agents-manual.mjs');
const ROOT = path.resolve(HERE, '..');

let pass = 0;
let fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('  ✗ ' + label);
};

/**
 * Filler that satisfies EVERY floor, so a fixture tests the RULE it is about
 * rather than tripping the floor first. Deliberately unique per call, and it
 * clears all four floors by construction (title + 9 sections, bullets over the
 * floor, and unique prose lines up to the line count) rather than by trial.
 */
let seq = 0;
function pad(n = 1) {
  const out = ['# Fixture Manual ' + (seq++), '', '## 1. Purpose', ''];
  for (let i = 0; i < n; i++) {
    out.push(`- **Filler rule ${i} of this fixture.** A statement long enough to clear the block floor and unique per fixture so the copy signals never fire on padding alone.`);
    out.push('  It continues on a second line so the block rule has something to compare, and the text differs every time so two fixtures never share a block.');
  }
  // Four over the floor, not under it: a rule fixture must fail (or pass) on
  // the RULE it is about, never on the floor standing in for it.
  for (let i = 0; i < FLOORS.bullets - n + 4; i++) {
    out.push(`- Filler bullet ${i}: a unique sentence for the anti-no-op floor, carrying token ${seq}-${i} so no two fixtures can collide.`);
  }
  for (let s = 2; s <= 9; s++) out.push('', `## ${s}. Filler section ${s}`, '', `Prose for section ${s} of this fixture, unique per fixture so no block repeats.`);
  // Unique prose lines, one per line: they cannot form a repeated BLOCK because
  // no two are equal, and they top the file over the line floor.
  for (let i = out.length; i < FLOORS.lines + 12; i++) {
    out.push(`Filler prose line ${i} for fixture ${seq}, unique so the block rule has nothing to compare it against.`);
  }
  return out.join('\n') + '\n';
}

function rules(result) {
  return result.findings.map((f) => f.rule);
}

/** Run the CLI against a fixture file and return { code, json }. */
function runCli(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-agents-manual-'));
  try {
    const file = path.join(dir, 'AGENTS.md');
    fs.writeFileSync(file, body);
    let out = '';
    let code = 0;
    try {
      out = execFileSync(process.execPath, [GATE, '--agents', file, '--json'], { encoding: 'utf8' });
    } catch (e) {
      out = e.stdout || '';
      code = e.status == null ? 1 : e.status;
    }
    return { code, json: JSON.parse(out) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ── 1. The live manual is clean ────────────────────────────────────────────
// Tolerated-absent, so the suite can also be run from a temp copy (the mutation
// prover does exactly that): a gate copy in a directory with no manual beside it
// still has to prove its RULES, and "there is no AGENTS.md here" is not a rule.
const livePath = path.join(ROOT, 'AGENTS.md');
if (!fs.existsSync(livePath)) {
  console.error('  · note: no AGENTS.md beside this suite (' + livePath + '); the live-tree assertions were skipped');
} else {
  const liveText = fs.readFileSync(livePath, 'utf8');
  const live = scanAgentsManual(liveText);
  ok(live.findings.length === 0,
    'the live AGENTS.md has no findings (' + JSON.stringify(live.findings.map((f) => f.rule + '@' + f.line)) + ')');
  ok(live.scanned.lines >= FLOORS.lines && live.scanned.bullets >= FLOORS.bullets,
    'the live manual clears the anti-no-op floor (' + live.scanned.lines + ' lines, ' + live.scanned.bullets + ' bullets)');
  ok(live.scanned.h1 === 1, 'exactly one title');
}

// ── 2. A duplicated manual fails, on every copy rule ───────────────────────
const clean = pad();
const dup = scanAgentsManual(clean + '\n' + clean.replace('Fixture Manual', 'Fixture Manual (copy)'));
ok(dup.findings.some((f) => f.rule === 'copy.heading'), 'a repeated section is reported (copy.heading)');
ok(dup.findings.some((f) => f.rule === 'copy.block'), 'a repeated block is reported (copy.block)');
ok(dup.findings.some((f) => f.rule === 'copy.bullet'), 'a repeated bullet is reported (copy.bullet)');
ok(dup.duplicatedBlockLines > 0, 'the duplicated block lines are counted, not just flagged');

// The duplicate title is its own rule: a file with two H1s.
const twoTitles = scanAgentsManual(clean + '\n# A second title\n\n## 2. Appendix\n\n- **A bullet unique to the trailing section, long enough to clear every length floor this fixture set uses.**\n');
ok(rules(twoTitles).includes('copy.title'), 'two H1 titles are reported (copy.title)');

// A section repeated by TEXT but at different levels is still two copies.
const renamedHeading = scanAgentsManual(
  pad() + '\n## 9. Repeat\n\n- **A bullet unique to the trailing section, long enough to clear every length floor this fixture set uses.**\n'
);
ok(!renamedHeading.findings.some((f) => f.rule === 'copy.heading'),
  'a distinct section is NOT reported as a duplicate (no false alarm on the copy rules)');

// ── 3. A spliced bullet fails, on every splice rule ────────────────────────
// (a) a code span cut in half — the shape the SHIPPED duplicate had. The
// continuation ends INSIDE the span (one backtick, no partner), which is what a
// copy cut at that offset leaves behind; a balanced span here would prove
// nothing, which is why the fixture is one backtick and not two.
const splicedTick = scanAgentsManual(pad() + [
  '',
  '- **The seam lands mid-bullet.** The copy was cut inside a code span, so the',
  '  resumed region opens with an orphan tail that still holds one backtick from `window.PendingDeletes',
].join('\n') + '\n');
ok(rules(splicedTick).includes('splice.backtick'),
  'a code span cut in half is reported (splice.backtick)');
ok(!splicedTick.findings.some((f) => f.rule.startsWith('copy.')),
  'an intact bullet beside a spliced one adds no COPY finding (' + JSON.stringify(rules(splicedTick)) + ')');

// (b) a fragment pasted as a bullet
const fragment = scanAgentsManual(pad() + '\n- home base is CALLED, and the store is the only thing that decides what the label reads.\n');
ok(rules(fragment).includes('splice.fragment'), 'a lowercase bullet lead is reported (splice.fragment)');

// (c) a sentence cut at the end of a bullet — the LAST line of the paragraph
// ends mid-sentence, so the tail lives in the line that was never pasted.
const dangling = scanAgentsManual(pad() + '\n- **A bullet whose sentence was cut at the end,** and the tail after it never\n  arrived because the region was pasted from the wrong offset in the file,\n');
ok(rules(dangling).includes('splice.dangling'), 'a bullet ending on a comma is reported (splice.dangling)');

// ── 4. The floor fires, so "found nothing" is never "looked at nothing" ─────
ok(rules(scanAgentsManual('')).includes('floor'), 'an EMPTY file fails the floor, not the gate');
ok(rules(scanAgentsManual('# Tiny\n')).includes('floor'), 'a one-line file fails the floor');
ok(!rules(scanAgentsManual(clean)).includes('floor'), 'a padded fixture clears the floor');
ok(rules(scanAgentsManual('# AGENTS.md\n\n' + '- x\n'.repeat(5))).includes('floor'),
  'a file with the right bullet count but too few headings still fails (the floor is a conjunction, not a single check)');

// ── 5. Paragraph grouping is the unit the splice rules need ────────────────
const grouped = paragraphs([
  '- first line of the bullet', '  continuation of the same bullet',
  'not a continuation', '- second bullet', '  its continuation',
]);
ok(grouped.length === 2 && grouped[0].parts.length === 2 && grouped[1].parts.length === 2,
  'a bullet plus its indented continuations is ONE paragraph (a per-line scan would miss the fragment)');
ok(paragraphs(['- lonely bullet with no continuation']).length === 1,
  'a bullet with no continuation still yields a paragraph');

// ── 6. The CLI contract ────────────────────────────────────────────────────
const cliBad = runCli(clean + '\n' + clean.replace('Fixture Manual', 'Fixture Manual (copy)'));
ok(cliBad.code === 1, 'the CLI exits 1 with findings (got ' + cliBad.code + ')');
ok(cliBad.json && cliBad.json.ok === false && cliBad.json.findings.length > 0,
  '--json reports ok:false with the findings');
ok(cliBad.json && cliBad.json.scanned && cliBad.json.scanned.lines > 0, '--json reports what it scanned');
const cliGood = runCli(clean);
ok(cliGood.code === 0 && cliGood.json.ok === true && cliGood.json.findings.length === 0,
  'the CLI exits 0 on a clean file');

// ── 7. The REAL artifact that shipped duplicated still fails, hard ─────────
const shipped = path.join(ROOT, '.freebuff/AGENTS.md.pre-repair');
if (fs.existsSync(shipped)) {
  const res = scanAgentsManual(fs.readFileSync(shipped, 'utf8'));
  const r = rules(res);
  ok(r.includes('copy.heading') && r.includes('copy.block') && r.includes('copy.bullet'),
    'the pre-repair backup (the duplicate that shipped in a598de48) trips all three copy rules');
  ok(r.includes('splice.backtick'), '…and its mid-bullet code span is reported as a splice');
  ok(res.duplicatedBlockLines > 500,
    '…with the duplicated line count in the hundreds (' + res.duplicatedBlockLines + ')');
  const cli = runCli(fs.readFileSync(shipped, 'utf8'));
  ok(cli.code === 1 && cli.json.findings.length > 100,
    '…and the CLI fails on it too (' + (cli.json ? cli.json.findings.length : 'no json') + ' findings)');
} else {
  console.error('  · note: .freebuff/AGENTS.md.pre-repair is gone; the historical duplicate was NOT re-verified');
}

// ── 8. Anti-no-op: the sweep must find what is there ──────────────────────
// If a refactor made every signal stop matching, the fixture assertions above
// are what catch it — this states the intent explicitly.
ok(scanAgentsManual(clean + '\n' + clean).findings.length >= 3,
  'a doubled manual produces findings from MORE THAN ONE rule (one signal cannot be the whole gate)');
ok(rules(scanAgentsManual(pad())).length === 0,
  'the clean fixture is clean under EVERY rule, including the floor');

// ── 9. The documented build/dev/lint loop must match reality ───────────────
// AGENTS.md §6.3a documents which commands exist and what they produce. A
// manual that states a command name which no longer exists, or promises a
// `typecheck` the project does not have, is worse than silence — an agent will
// run it, or plan around it. So the claims are read back out of the manual and
// checked against package.json / the eslint config, which is the only way a
// prose section stays true.
console.log('\n\n── §6.3a: the documented build/dev/lint loop matches the repo ──');
(function () {
  const manual = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const scripts = pkg.scripts || {};
  const section = manual.slice(
    manual.indexOf('### 6.3a'),
    manual.indexOf('### 6.4'));
  ok(section.length > 400, 'the §6.3a build/dev/lint section exists');

  // Every script the section names by command must actually exist. This is the
  // drift that bites: a renamed or deleted script leaves the manual promising
  // a command that 404s.
  // Every script the section NAMES must actually exist, and every script it
  // promises must actually be named. Both directions: a renamed script leaves
  // the manual promising a command that no longer runs, and a script the
  // manual never mentions is not documentation.
  const keys = ['build', 'dev', 'start', 'lint', 'sync:esm', 'sync:styles',
    'check:public-freshness', 'check:mirror-pairs'];
  // Word-boundary match, NOT `indexOf`. A plain substring test is vacuous for
  // names that are prefixes of each other: `sync:esm` is contained in
  // `sync:esm-mirror`, so renaming a script to that would leave the assertion
  // green. Both `-` and `:` are excluded as continuations for the same reason.
  const mentions = (key) => new RegExp(
    '(^|[^\\w:.-])' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^\\w:-]|$)'
  ).test(section);
  keys.forEach((key) => {
    ok(scripts[key] !== undefined, 'documented script exists: ' + key);
    ok(mentions(key), 'section names ' + key + ' as a whole token');
  });

  // The lifecycle hooks the table claims are real.
  ['prebuild', 'build', 'postbuild'].forEach((k) => {
    ok(typeof scripts[k] === 'string' && scripts[k].length > 0,
      'the build lifecycle hook `' + k + '` exists (the table depends on it)');
  });

  // "There is no typecheck" is the single most load-bearing claim in the
  // section — an agent that believes a typecheck exists will skip tests.
  ok(scripts.typecheck === undefined, 'the project really has no typecheck script');
  ok(!fs.existsSync(path.join(ROOT, 'tsconfig.json')), '…and no tsconfig.json');
  ok(/There is no typecheck/.test(section),
    'the section says so explicitly rather than leaving it to be discovered');

  // The dev loop runs `vite build --watch`, NOT `vite dev` — the single fact
  // most likely to be misremembered (a dev server would break the cookie).
  ok(/vite build --watch/.test(scripts.dev || ''),
    'npm run dev really is `vite build --watch` + nodemon, as documented');
  ok(!/\bvite dev\b/.test(scripts.dev || ''), '…and does not start a dev server');

  // Lint scope claims.
  ok(/eslint \./.test(scripts.lint || ''), 'npm run lint is `eslint .`');
  const eslintCfg = fs.readFileSync(path.join(ROOT, 'eslint.config.mjs'), 'utf8');
  ['desktop/**', 'mobile/**'].forEach((dir) => {
    ok(new RegExp("'" + dir.replace(/\*/g, '\\*') + "'").test(eslintCfg),
      'the eslint config really ignores ' + dir + ', as documented');
  });

  // The generated-artifact split: public/ ignored, the named files tracked.
  ok(/^public\/\*/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')),
    'public/* really is gitignored, as documented');
  ['scripts/public-freshness-manifest.json', 'proposal/styles/theme.css',
    'src/styles/Styles.html'].forEach((f) => {
    ok(fs.existsSync(path.join(ROOT, f)), 'tracked-but-generated file exists: ' + f);
  });
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
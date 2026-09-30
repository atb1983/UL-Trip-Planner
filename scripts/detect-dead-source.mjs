/**
 * scripts/detect-dead-source.mjs — tracked source nothing reaches
 * ============================================================================
 *
 * The counterpart to `prune-sourceless-served.mjs`, for the SOURCE tree. The 23
 * pruned files were the visible end of a question the repo could not answer:
 * which tracked modules does nothing load? A file is invisible to a static
 * reference count in this codebase for six structural reasons, so a naive sweep
 * is guaranteed to report live code as dead.
 *
 * WHAT COUNTS AS A REFERENCE (and why each is here)
 *
 *   path suffix      `js/widgets/TodayWidget.mjs` and `TodayWidget` both match.
 *                    The bare name is only trusted when it is UNIQUE in the tree —
 *                    `header.mjs` and `templates.mjs` exist in several
 *                    directories, and matching those bare would make every file
 *                    look referenced.
 *   include closure  `src/views/index-shell.html` pulls in its includes by a
 *                    SPEC ('src/components/Example', resolved as-written then
 *                    `+ '.html'`), never by an `import` — so an HTML fragment
 *                    with no importer anywhere is still loaded. Reused from
 *                    `public-freshness-map.mjs` rather than reimplemented, so the
 *                    resolver cannot drift from the build's.
 *   mirror/compose   `MIRROR_RULES` / `COMPOSED` / `GENERATED_SOURCES` name
 *                    sources that are pulled into a bundle.
 *   test discovery   a `*.tests.js` is an ENTRY, discovered by
 *                    `run-all-tests.mjs`, never imported. Treating it as dead
 *                    would delete the entire test suite.
 *   scripts          package.json references files by name in ways no import
 *                    statement reveals.
 *
 * WHAT IS NOT A PROOF
 *
 * A file reached only by a DYNAMIC expression — `import(await pick())`,
 * `glob`, a registry keyed by string concatenation — cannot be found by any
 * static count. So a CLEAN result is evidence, not proof, and every candidate is
 * printed with the tier and the reason rather than deleted by this script. The
 * script never deletes; that is the point of the tiers.
 *
 * THE GATE (`--baseline`, wired as `npm run audit:dead-source`)
 *
 * Left as a reporter, this answers the question only on the day someone asks.
 * The failure it exists to prevent is much more ordinary than a legacy file
 * being deleted: a file SURVIVING after the feature that loaded it was retired.
 * `Footer.html` sat unreferenced for its whole life and nobody noticed, because
 * nothing was watching.
 *
 * So `--baseline` compares the candidate list against
 * `scripts/dead-source-baseline.json` and fails only on GROWTH — the same shape
 * as `audit:gas-style` and `audit:attr-escaping`, and for the same reason: a
 * migration lowers the count and never breaks the build, while a NEW unreferenced
 * file breaks it immediately. `--update` re-records after a deliberate change.
 *
 * ANTI-NO-OP FLOOR
 *
 * A sweep that silently stops matching is indistinguishable from a clean tree,
 * which is how `audit:global-ownership` came to report "no global gained a
 * writer" for a file that had stopped publishing anything. Two guards:
 *   1. Zero candidates is a BROKEN SWEEP only when the baselined files are STILL
 *      ON DISK — the sweep is failing to see files that exist. When they are
 *      genuinely GONE, the sweep is right and the repository just got cleaner,
 *      which must PASS (a growth-only gate that fails when the debt is paid is
 *      a gate that punishes the fix). Telling those two apart was measured, not
 *      assumed: a "must never be zero" rule fired on deleting the last dead
 *      file, and read as a broken sweep when nothing was wrong.
 *   2. `scanned` must not collapse. NOTE the tolerance: an EXACT floor is wrong,
 *      because deleting a file legitimately lowers the count, so an exact floor
 *      fails the gate on the very cleanup it exists to enable — measured while
 *      proving this gate, where removing one dead file tripped it. A 10% band
 *      catches a lost tree (726 → 0) while surviving an ordinary deletion.
 *
 * A BASELINE IS A RECORD OF FINDINGS, NEVER A REFERENCE
 *
 * `scripts/` is part of the search corpus, so `--update` writing a candidate's
 * path into `dead-source-baseline.json` made the NEXT run read that JSON as an
 * inbound reference. The candidate then vanished, the anti-no-op floor read a
 * clean tree, and the gate passed having detected nothing. Baselines are
 * excluded from the corpus by suffix, and that exclusion is proven by M4 in
 * `.freebuff/mutate-dead-source-gate.mjs`.
 *
 * Usage:
 *   node scripts/detect-dead-source.mjs            # all tiers, report only
 *   node scripts/detect-dead-source.mjs --tier high
 *   node scripts/detect-dead-source.mjs --json
 *   node scripts/detect-dead-source.mjs --baseline   # GATE: fails on growth
 *   node scripts/detect-dead-source.mjs --update     # rewrite the baseline
 */

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, buildPairs, collectIncludeClosure, MIRROR_RULES, COMPOSED, GENERATED_SOURCES, FILE_MIRRORS } from './public-freshness-map.mjs';

const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json');
const GATE = args.includes('--baseline');
const UPDATE = args.includes('--update');
const BASELINE_PATH = path.join(ROOT, 'scripts', 'dead-source-baseline.json');
const tierIdx = args.indexOf('--tier');
const TIER = tierIdx >= 0 ? args[tierIdx + 1] : null;

// The app code, not the build tooling or the shells: those have their own trees
// and their own gates (AGENTS.md §1.1), and mixing them hides the answer.
const ROOTS = ['src', 'js'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'public', 'fixtures', 'docs', 'proposal', '.kilo', '.freebuff', 'coverage', 'dist']);
const CODE_EXT = /\.(mjs|js|html|css)$/;

const files = [];
for (const root of ROOTS) {
  (function walk(rel) {
    const abs = path.join(ROOT, rel);
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(rel, e.name)); continue; }
      if (!e.isFile() || !CODE_EXT.test(e.name)) continue;
      files.push(path.join(rel, e.name).split(path.sep).join('/'));
    }
  })(root);
}

// Every declared source, however it is reached.
const declared = new Set();
for (const rule of [...MIRROR_RULES, ...FILE_MIRRORS, ...COMPOSED, ...GENERATED_SOURCES]) {
  for (const key of ['from', 'source', 'entry', 'sources', 'inputs', 'files']) {
    const v = rule[key];
    if (typeof v === 'string') declared.add(v);
    else if (Array.isArray(v)) v.forEach((x) => typeof x === 'string' && declared.add(x));
  }
}
for (const pair of buildPairs()) declared.add(pair.source);

// The include closure: the shell and every composed entry pull fragments in by
// spec, and that is a reference no `import` statement records.
const includeRoots = new Set(['src/views/index-shell.html']);
for (const c of COMPOSED) {
  if (typeof c.entry === 'string') includeRoots.add(c.entry);
}
const included = new Set();
const unresolvedIncludes = new Set();
for (const root of includeRoots) {
  // Returns { files, unresolved } — `unresolved` is the interesting half here: an
  // include spec that resolves to nothing is a broken edge the reference count
  // would otherwise read as "nothing loads this file".
  const closure = collectIncludeClosure(root);
  for (const f of closure.files) included.add(f);
  for (const u of closure.unresolved) unresolvedIncludes.add(root + ' -> ' + u);
}

// A bare basename is only evidence when it identifies exactly one file.
const byBase = new Map();
for (const f of files) {
  const b = path.basename(f, path.extname(f));
  if (!byBase.has(b)) byBase.set(b, []);
  byBase.get(b).push(f);
}

// The searchable corpus: every code file outside the roots, so a reference from
// a test, a server route or a script still counts.
const corpusFiles = [];
(function walkAll(rel) {
  const abs = path.join(ROOT, rel);
  let entries;
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walkAll(path.join(rel, e.name)); continue; }
    if (!e.isFile() || !/\.(mjs|js|html|json|json5|css)$/.test(e.name)) continue;
    const rel2 = path.join(rel, e.name).split(path.sep).join('/');
    // A BASELINE IS A RECORD OF FINDINGS, NEVER A REFERENCE. This exclusion is
    // load-bearing, and its absence was measured, not imagined: `scripts/` is
    // part of the corpus, so `--update` writing a candidate's path into
    // `dead-source-baseline.json` made the NEXT run read that JSON as an inbound
    // reference. The candidate then vanished, the anti-no-op floor read a clean
    // tree, and the gate passed having detected nothing — the exact
    // indistinguishable-from-passing failure mode `audit:global-ownership` was
    // measured being fooled by. Excluded by SUFFIX, so any sibling baseline
    // (`attr-escaping-baseline.json`, `gas-style-baseline.json`, …) is covered
    // too, not just this script's own.
    if (/-baseline\.json5?$/.test(rel2)) continue;
    corpusFiles.push(rel2);
  }
})('');
const corpus = corpusFiles.map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const scriptText = Object.values(pkg.scripts || {}).join('\n');

const rows = [];
for (const f of files) {
  // 1. Reached by construction.
  if (declared.has(f) || included.has(f)) continue;
  // 2. A test file is an entry point.
  if (/\.tests?\.(mjs|js)$/.test(f) || /\.spec\.mjs$/.test(f)) continue;
  // 3. Named in a package script.
  if (scriptText.includes(f) || scriptText.includes(path.basename(f))) continue;

  const base = path.basename(f, path.extname(f));
  const refs = [];
  for (const [cf, text] of corpus) {
    if (cf === f) continue;
    if (text.includes(f)) { refs.push(cf + ' (by path)'); continue; }
    // The bare name, only if it is unique in the tree.
    if (byBase.get(base)?.length === 1 && new RegExp('\\b' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(text)) {
      refs.push(cf + ' (by name)');
    }
  }
  if (refs.length) continue;

  let size = 0;
  try { size = fs.statSync(path.join(ROOT, f)).size; } catch (_) { /* vanished */ }
  // Tier is a statement about how EASY it is to be wrong, not about size:
  //   high   — a leaf under a retired feature, no bridge, no registry entry
  //   medium — a file whose name suggests a plugin/registry contract
  const looksRegistered = /Registry|Catalogue|index\.|plugin|Plugin/.test(f);
  rows.push({ file: f, bytes: size, tier: looksRegistered ? 'medium' : 'high' });
}

rows.sort((a, b) => (a.tier === b.tier ? b.bytes - a.bytes : a.tier === 'high' ? -1 : 1));

// ---- baseline / gate -------------------------------------------------------
// `files` is a LIST, not a count. Counts let one file dying mask another being
// born in the same run — the exact "growth" the other baselines guard against is
// per-file there, and a dead FILE is the unit that matters here.
function readBaseline() {
  try { return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')); } catch (_) { return null; }
}

if (UPDATE || GATE) {
  const prior = readBaseline();
  const names = rows.map((r) => r.file).sort();
  const priorNames = new Set(prior && Array.isArray(prior.files) ? prior.files : []);

  if (UPDATE) {
    const payload = {
      version: 1,
      updated: new Date().toISOString(),
      $comment: [
        'Unreferenced tracked source reported by `npm run audit:dead-source`',
        '(scripts/detect-dead-source.mjs). The gate fails only on GROWTH: an entry here is a file',
        'nothing in src/, js/, the shell include closure, the build records or the test discovery',
        'reaches, so adding one is a mistake to look at, and REMOVING one is progress the gate',
        'reports. An entry is NOT a deletion instruction — a dynamic import, a glob or a',
        'string-built registry key is invisible to a static count, so each one carries a note',
        'explaining why it is tolerated. `scanned` is the anti-no-op floor: a sweep that stopped',
        'matching must fail, not pass.',
      ].join('\n'),
      scannedFloor: files.length,
      files: names,
    };
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + '\n');
    console.log(`[dead-source] baseline rewritten: ${names.length} candidate(s), ${files.length} scanned`);
    process.exit(0);
  }

  const problems = [];
  // Zero candidates means two very different things, and conflating them is how
  // a growth gate becomes noise: either the baselined files are STILL THERE and
  // the sweep has lost them (broken), or they are genuinely GONE and the repo
  // just got cleaner (fine — pass, and nudge to re-record).
  const stillOnDisk = [...priorNames].filter((f) => fs.existsSync(path.join(ROOT, f)));
  if (priorNames.size && !names.length && stillOnDisk.length) {
    problems.push(`the sweep found ZERO candidates but ${stillOnDisk.length} baselined file(s) still `
      + `exist on disk (e.g. ${stillOnDisk[0]}) — the sweep has lost them, which is a BROKEN sweep, not a clean tree`);
  }
  if (!names.length && priorNames.size && !stillOnDisk.length) {
    console.log('all ' + priorNames.size + ' baselined candidate(s) were removed from the tree — '
      + 'that is progress; re-record with `npm run audit:dead-source:update`');
  }
  // A 10% band, so an ordinary deletion lowers the count harmlessly while a lost
  // tree (which takes it toward zero) is still a failure.
  const FLOOR_BAND = 0.10;
  if (prior && typeof prior.scannedFloor === 'number') {
    const min = Math.floor(prior.scannedFloor * (1 - FLOOR_BAND));
    if (files.length < min) {
      problems.push(`scanned ${files.length} source file(s), below ${min} (10% under the recorded `
        + `${prior.scannedFloor}) — roots were narrowed or a regex lost the tree`);
    }
  }
  const added = names.filter((f) => !priorNames.has(f));

  if (JSON_OUT) {
    console.log(JSON.stringify({ scanned: files.length, candidates: rows, added, problems }, null, 2));
  } else {
    console.log(`[dead-source] scanned ${files.length} tracked source file(s) in ${ROOTS.join(', ')}`);
    if (added.length) {
      console.log(`\nNEW unreferenced file(s) — ${added.length}:`);
      for (const f of added) {
        const r = rows.find((x) => x.file === f);
        console.log(`  ${String(r.bytes).padStart(7)}  ${f}`);
      }
    } else {
      console.log('no new unreferenced files (candidate count unchanged)');
    }
    for (const p of problems) console.log(`\nBROKEN SWEEP — ${p}`);
  }

  // Growth fails. Shrinkage, and a clean tree at/above the floor, pass.
  process.exit(added.length || problems.length ? 1 : 0);
}

if (JSON_OUT) {
  console.log(JSON.stringify({ roots: ROOTS, scanned: files.length, candidates: rows }, null, 2));
} else {
  for (const t of ['high', 'medium']) {
    const group = rows.filter((r) => r.tier === t && (!TIER || TIER === t));
    if (!group.length) continue;
    console.log('\n== ' + t.toUpperCase() + ' confidence (' + group.length + ') ==');
    for (const r of group) {
      console.log('  ' + String(r.bytes).padStart(7) + '  ' + r.file);
    }
  }
  const bytes = rows.reduce((a, r) => a + r.bytes, 0);
  console.log('\nscanned ' + files.length + ' source files in ' + ROOTS.join(', ') + '; '
    + rows.length + ' with no inbound reference (' + (bytes / 1024).toFixed(0) + ' KB)');
  console.log('This script DELETES NOTHING. A clean result is evidence, not proof: a module reached by a');
  console.log('dynamic import, a glob, or a string-built registry key is invisible to any static count.');
  if (unresolvedIncludes.size) {
    console.log('\nWARNING — include specs that resolve to nothing (a broken edge, and a hole in the'
      + ' reference count above):');
    for (const u of unresolvedIncludes) console.log('  ' + u);
  }
}

process.exit(0);
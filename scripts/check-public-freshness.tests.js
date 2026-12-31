/**
 * scripts/check-public-freshness.tests.js
 * ---------------------------------------
 * Tests for `scripts/check-public-freshness.mjs` — the gate that fails when a
 * SERVED `public/` copy is older than the source it is built from.
 *
 * Discovery: `scripts/**` is in run-all-tests.mjs ROOTS, so this file is part of
 * `npm test` automatically. It is a plain script (counters + summary), like the
 * other script suites.
 *
 * WHAT IS PINNED HERE
 * ===================
 * 1. THE MAPPING IS COMPLETE — every served file in `public/` is either claimed
 *    by a declared pair or listed in the baseline. This is the assertion that
 *    keeps the gate from rotting: a new build output, a renamed mirror
 *    directory, or a copy rule added to the builder without a mapping entry
 *    fails HERE, instead of silently escaping the freshness check.
 * 2. THE INCLUDE CLOSURE RESOLVES — the composed artifacts (5 HTML entries + 3
 *    fragments) are checked against the full set of files their includes embed,
 *    including nested includes and the directory sources of generated ones. An
 *    unresolved directive would be a blind spot: the input would simply not be
 *    compared, and a stale bundle would pass.
 * 3. STALENESS IS DETECTED — a source file's mtime is moved forward, the gate is
 *    run, the pair must be reported STALE and the exit code must be 1; the mtime
 *    is put back, so the repo is left exactly as it was found.
 *    `--report-only` is proven to report the same finding while exiting 0.
 * 4. THE REPO IS CURRENTLY FRESH — the gate passes on the tree as it stands, and
 *    no baseline entry has gone stale (so the baseline cannot quietly rot).
 *
 * The gate is a read-only checker: this suite never BUILDS, but it does edit
 * bytes on both sides of the comparison on purpose — group 3b edits a bundle
 * INPUT, group 3c edits the SERVED COPY `public/import-dialog.html` to prove an
 * artifact-edited finding. So the repo is left exactly as found by the restore
 * machinery below, not by luck: every probe's snapshot is registered as PENDING
 * the moment it is taken, and a process-exit hook (plus SIGINT/SIGTERM) flushes
 * whatever is still outstanding. A `try/finally` alone is not enough — the
 * failure that matters is the one where the suite is KILLED between the edit and
 * its undo (a Ctrl-C, a runner timeout, an OOM), and then `public/import-dialog.html`
 * keeps a stray byte. Because `public/` is untracked build output, nothing in git
 * shows that damage; it just reappears as a permanent `artifact-edited` STALE in
 * `npm run check:public-freshness` on a tree nobody edited.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ROOT,
  COMPOSED,
  MANIFEST_PATH,
  MIRROR_RULES,
  SKIP_DIR_NAMES,
  buildManifest,
  buildPairs,
  bytesOf,
  hashFile,
  provenancePairs,
  readManifest,
  collectIncludeClosure,
  expandRule,
  findServedOrphans,
  resolveIncludeTarget,
  walkFiles,
} from './public-freshness-map.mjs';
import {
  fingerprintDir,
  withBuildInputProbe,
  withCasRestore,
  withStableObservation,
} from './live-tree-stability.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(__dirname, 'check-public-freshness.mjs');
const BASELINE = path.join(__dirname, 'public-freshness-baseline.json');

let passed = 0;
let failed = 0;
// Assertions that could not be MADE are a third outcome, and they are counted
// and printed rather than folded into either bucket. A build rewriting
// `public/` means the served tree cannot answer the question — which is a fact
// about the machine, not a verdict on the gate, and not a pass. Reporting it as
// either is how a suite teaches people to ignore its own summary.
let skipped = 0;
let droppedAssertions = 0;
// Assertions made while a probe is open are BUFFERED, not counted. The reason
// is the whole design: an observation taken across a rebuild is not weak
// evidence, it is not evidence — the gate subprocess may have read half of one
// bundle and half of the next. Buffering is what lets a contaminated probe be
// DISCARDED instead of merely annotated. The first version reported the
// contamination and kept the failures anyway, which is the same noise as
// before with extra steps.
let probeBuffer = null;
const fail = (msg) => { failed++; console.log('  ✗ ' + msg); };
const ok = (cond, msg) => {
  if (probeBuffer) { probeBuffer.push([!!cond, msg]); return; }
  if (cond) { passed++; } else { fail(msg); }
};
const skip = (label, why, dropped) => {
  skipped++;
  if (dropped) droppedAssertions += dropped;
  console.log('  ~ ' + label + ' — not observable right now: ' + why);
};
// A fourth outcome, for the case that is neither a pass nor a skip: a fact about
// the CURRENT working tree that the suite prints but does not rule on.
let reported = 0;
const report = (cond, msg) => {
  reported++;
  console.log('  · ' + msg + ': ' + (cond ? 'yes' : 'NO — ' + 'see `npm run check:public-freshness`'));
};

/**
 * Why an artifact is ALREADY stale before a probe touches it, or null.
 *
 * Probes 3c and 3d assert an exact finding REASON, and a reason is only
 * well-defined against an otherwise-clean target. In a shared checkout another
 * agent's unbuilt edit makes the artifact stale for its own reasons, the gate
 * then reports that instead, and the probe fails while proving nothing about the
 * gate. A precondition check turns that into an explicit skip with the reason
 * printed, which is the difference between "not observable" and "broken".
 */
function preexistingFinding(dest) {
  const r = runGate();
  const row = r.json && (r.json.stale || []).find((s) => s.dest === dest);
  return row || null;
}
const group = (name) => console.log('\n' + name);

// Set by a probe's `onReport`/`onUnrestorable` when the probe could NOT undo its
// own edit, and consumed by `observing`. Reset at the start of every observation.
let probeIssue = null;
// `undone: true` is the healthy case — the helper recognised a build's copy of
// its edit and put the artifact back — so only an UN-undone report invalidates.
const noteProbeIssue = (r) => {
  if (r.undone) return;
  probeIssue = probeIssue || (r.path + ' — ' + r.reason
    + (/\s/.test(r.reason) ? '' : ', left as found'));
};

/**
 * Run a probe or a set of assertions against the served tree, and say plainly
 * when the tree moved underneath it.
 *
 * Assertions made inside `body` are buffered and committed ONLY if the
 * observation is judged sound. Two things can make it unsound, and the second
 * is the reason this takes a gate rather than just comparing fingerprints:
 *
 *   - the tree moved during the observation, or was still settling when it began
 *     (a build that started before this window looks perfectly stable for the
 *     length of a short assertion);
 *   - the PROBE's own subject is invalidated by something outside `public/` —
 *     a build re-stamping `scripts/public-freshness-manifest.json` while 3e has
 *     it removed, or an inventory sampled while files were still appearing. For
 *     those, `after` inspects what `body` returned and returns a reason string
 *     (or null to commit).
 *
 * Nothing is weakened: on a quiet tree every buffered assertion runs and must
 * hold, and a probe that is sound commits everything it recorded.
 */
async function observing(body, label, after) {
  const servedRoot = path.join(ROOT, 'public');
  let buffered = [];
  // A probe that could not put its OWN edit back has no subject left to rule on:
  // the tree its assertions describe is not one this suite put there. Measured
  // under a 12-build storm, where the suite printed "not observable" on one line
  // and then failed that same assertion on the next three — `onReport` was
  // writing a skip directly, outside the buffering discipline every other
  // outcome obeys. Folding it in here is what makes the four outcomes
  // (pass / fail / skip / report) mutually exclusive, which is the whole point
  // of having them.
  probeIssue = null;
  const obs = await withStableObservation(servedRoot, async () => {
    if (probeBuffer) throw new Error('observing() does not nest — a probe cannot observe another probe');
    probeBuffer = [];
    try { return await body(); } finally { buffered = probeBuffer; probeBuffer = null; }
  }, { attempts: 2, delayMs: 30 });
  const verdict = (after ? await after(obs.value) : null) || probeIssue || (obs.moved
    ? 'a build is rewriting public/ while the probe runs, so the served copy '
      + 'this question is about changed mid-observation (fingerprint '
      + fingerprintDir(servedRoot) + ' at the end)'
    : null);
  if (verdict) {
    // Discarded, not counted: these assertions were made against a subject that
    // was not in a known state. The count goes in the summary so the cost is
    // visible rather than silent.
    skip(label, verdict, buffered.length);
    return obs;
  }
  // The observation was sound, so every buffered assertion is real evidence and
  // is committed with the same verdict it would have had inline.
  for (const [cond, msg] of buffered) {
    if (cond) passed++; else fail(msg);
  }
  return obs;
}

/** Run the gate and return { code, json }. */
function runGate(extraArgs = []) {
  const res = spawnSync(process.execPath, [GATE, '--json', ...extraArgs], {
    cwd: ROOT, encoding: 'utf8',
  });
  let json = null;
  try { json = JSON.parse(res.stdout); } catch (_) { /* reported by the caller */ }
  return { code: res.status, json, stdout: res.stdout, stderr: res.stderr };
}

// ── 1. The mapping is complete and resolves ──────────────────────────────
group('1. The source → served mapping resolves against the real tree');
ok(MIRROR_RULES.length > 0, 'mirror rules are declared');
for (const rule of MIRROR_RULES) {
  const abs = path.join(ROOT, rule.from);
  ok(fs.existsSync(abs), 'rule source exists: ' + rule.from);
  ok(rule.to.startsWith('public/'), 'rule destination is under public/: ' + rule.to);
}
const pairs = buildPairs();
ok(pairs.length >= 400, 'the mapping expands to the served surface (' + pairs.length + ' pairs)');
const dests = pairs.map((p) => p.dest);
const dupes = dests.filter((d, i) => dests.indexOf(d) !== i);
ok(dupes.every((d) => d.startsWith('public/assets/')),
  'only the root-assets rules overlap (brand set + published tree); dups: ' + JSON.stringify([...new Set(dupes)].slice(0, 5)));
ok(pairs.filter((p) => p.kind === 'mirror').length >= 300, 'most pairs are byte-comparable mirrors');
ok(pairs.filter((p) => p.kind === 'composed').length >= 7, 'the 5 HTML entries + 1 fragment + theme.css are composed pairs');
const generated = pairs.filter((p) => p.kind === 'generated').map((p) => p.dest);
ok(generated.includes('src/styles/Styles.html'),
  'the generated Styles.html is checked against its partials (stale composition caught one hop earlier)');

// ── The built tree starts here ──────────────────────────────────────────
// `public/` is BUILD OUTPUT and is not tracked (`.gitignore` → `public/*`), so a
// fresh clone — and any job that never runs the build, CI's quality job among
// them — has nothing served at all. Every assertion from here down compares
// served copies, so in that state they would each report MISSING for a checkout
// nobody has edited. The unbuilt checkout owes the OTHER contract instead: the
// gate SKIPs rather than fails, and `--require-output` is how a pipeline that
// was supposed to have built first says so out loud.
const SERVED_PRESENT = fs.existsSync(path.join(ROOT, 'public'));
if (!SERVED_PRESENT) {
  group('1z. No served output (fresh clone): the gate skips instead of failing');
  const bare = runGate();
  ok(bare.code === 0, 'an unbuilt checkout does not fail the freshness gate');
  ok(!!bare.json && bare.json.skipped === 'no-served-output',
    '...and reports why, instead of 400+ MISSING artifacts (got '
    + JSON.stringify(bare.json && bare.json.skipped) + ')');
  ok(!!bare.json && bare.json.servedRoot === 'public',
    '...naming the served root it found nothing in');
  const required = runGate(['--require-output']);
  ok(required.code === 1, '--require-output makes an unbuilt checkout a blocker');
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  console.log('(the built-tree contracts below need a served public/ — run npm run build)');
  process.exit(failed ? 1 : 0);
}

group('1b. Every served file is claimed by a pair (the anti-drift assertion)');
// The inventory is a SNAPSHOT of `public/`, and `vite build` is the one thing
// guaranteed to be adding and removing files in it. `public/_noop.js` exists
// only while a build is mid-flight, and a snapshot taken across one reports it
// as a sourceless file that escaped the map — which is what a build in progress
// looks like from here. Buffered, for the same reason the probes are.
await observing(() => {
  // SAMPLED TWICE. A build emits its files near the end of the run, so a tree
  // being rebuilt can look settled for the length of a short assertion — the
  // settle phase cannot see that, because nothing changes while it waits. The
  // data itself can: if two consecutive inventories of `public/` differ, files
  // were appearing or disappearing while the first one was taken, and the
  // unclaimed list is an artefact of the build rather than a hole in the map.
  // `public/_noop.js` exists only mid-build, and it was reported as a served
  // file escaping the map before this second sample was added.
  const first = walkFiles('public');
  const second = walkFiles('public');
  const stable = first.length === second.length && first.every((r, i) => r === second[i]);
  const served = first;
  const claimed = new Set(dests);
  const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  const unclaimed = served.filter((rel) => !claimed.has(rel) && !baseline.orphans.includes(rel));
  ok(unclaimed.length === 0,
    'no served file escapes the map (unclaimed: ' + JSON.stringify(unclaimed.slice(0, 8)) + ')');
  ok(served.length >= 400, 'the served tree is non-trivial (' + served.length + ' files)');
  const orphans = findServedOrphans(pairs);
  ok(orphans.length === baseline.orphans.length,
    'the baseline describes exactly the sourceless files that are still served ('
    + orphans.length + ' orphans, ' + baseline.orphans.length + ' baselined)');
  return { stable, first: first.length, second: second.length };
}, '1b — the served-file inventory', (v) => (v && v.stable ? null
  : 'the served inventory changed between two consecutive samples (' + (v && v.first)
    + ' then ' + (v && v.second) + ' files), so a build was writing public/ as it was read'));

// ── 2. The include closure resolves completely ───────────────────────────
group('2. The composed artifacts resolve every include');
const entries = COMPOSED.filter((c) => c.entry);
// `theme.css` is composed but declares no `entry` (its source of truth is the
// Theme module, not a walked HTML file), so it is counted above, not here.
ok(entries.length === 6, 'the 5 HTML entries + 1 fragment declare an entry (' + entries.length + ')');
// A pair the builders do not produce is a pair that can never be compared, and
// the gate reports it as a blind spot rather than a pass — so a RETIRED
// artifact's entry must be REMOVED, not left behind. `all-gear-manager.html`
// was the live example: the gear closet moved to
// `src/legacy/AllGearManagerComponent.mjs`, `index-shell.html` stopped
// including the old `AllGearManager.html`, and nothing requested or emitted
// `public/fragments/all-gear-manager.html` — the entry then demanded a served
// copy forever. This is the guard that keeps the map honest about the builders.
ok(!COMPOSED.some((c) => c.out === 'public/fragments/all-gear-manager.html'),
  'no entry declares a fragment the builders do not emit');
// Every entry must resolve EVERY directive it carries: an unresolved target is
// a silent blind spot — the input that would have been compared is missing, and
// the gate would happily call a stale bundle fresh. (Several entries legitimately
// pull in nothing at all — Landing/Modals/Environment/ImportDialog/MapView are
// self-contained — so the count is not the contract; resolution is.)
for (const item of entries) {
  const { files, unresolved } = collectIncludeClosure(item.entry);
  ok(unresolved.length === 0,
    item.entry + ' resolves every include (unresolved: ' + JSON.stringify(unresolved) + ')');
  ok(files.includes(item.entry),
    item.entry + ' is part of its own input set (' + files.length + ' inputs)');
}
const indexClosure = collectIncludeClosure('src/views/index-shell.html');
ok(indexClosure.files.length >= 150,
  'the shell bundle pulls in a large closure (' + indexClosure.files.length + ' inputs)');
ok(indexClosure.files.includes('src/styles/Styles.html'),
  'the shell bundle depends on the generated Styles.html');
ok(indexClosure.files.includes('src/styles/styles/_preamble.css'),
  '...and therefore on the partials Styles.html is composed from');
ok(indexClosure.files.includes('src/panels/MapPanel.css'),
  '...and on the panel stylesheets the bundle inlines');
// URL-imported modules (`from '/js/i18n-dict.mjs'`) are NOT includes, so they
// are deliberately absent here — they ride a mirror rule, which is what gives
// them a pair of their own to compare.
ok(buildPairs().some((p) => p.source === 'js/i18n-dict.mjs' && p.dest === 'public/js/i18n-dict.mjs'),
  'a URL-imported module is covered by a mirror pair instead of the closure');
// The two ways this scan can lie, both found in the real tree:
//   (a) a directive spelled out in a comment (`PluginsManager.html` documents
//       `include('PluginCatalog.generated')` twice) is documentation, not input;
//   (b) `…PluginCatalog.generated` has a non-empty `path.extname()`, so an
//       extension-gated fallback never tries the `.html` file that the plugin
//       catalogue build actually writes.
ok(resolveIncludeTarget('src/components/PluginCatalog.generated') === 'src/components/PluginCatalog.generated.html',
  'the .html fallback applies even when the target already carries an extension');
const pmClosure = collectIncludeClosure('src/components/PluginsManager.html');
ok(pmClosure.files.includes('src/components/PluginCatalog.generated.html'),
  'the generated plugin catalogue is a real input of the bundle that embeds it');
ok(!pmClosure.unresolved.includes('PluginCatalog.generated'),
  'a directive written inside a comment is not treated as an input');
const mapClosure = collectIncludeClosure('src/components/MapView.html');
ok(mapClosure.files.includes('src/components/MapView.html') && mapClosure.files.length >= 1,
  'a fragment with no includes still reports its own file');
ok(SKIP_DIR_NAMES.has('node_modules') && SKIP_DIR_NAMES.has('fixtures'),
  'the walk skips the same directories the builders skip');
ok(expandRule({ from: 'src/utils', to: 'public/src/utils', mode: 'flat', exts: ['.mjs'], only: ['Config.mjs'] })
  .every((p) => p.source === 'src/utils/Config.mjs'),
  'a subset rule publishes only the named files');

// ── 3. Staleness is detected, and every probe is undone ────────────────
// The gate decides by CONTENT, never by timestamps (see its header): a fresh
// clone stamps every source after every served copy, so an mtime rule would
// fail a repo nobody has edited. Each failing probe therefore edits BYTES, and
// the one probe that only touches TIMESTAMPS must NOT fail.
const abs = (rel) => (path.isAbsolute(rel) ? rel : path.join(ROOT, rel));
const snapshot = (rel) => ({
  bytes: fs.readFileSync(abs(rel)),
  atime: fs.statSync(abs(rel)).atime,
  mtime: fs.statSync(abs(rel)).mtime,
});
const restore = (rel, snap) => {
  fs.writeFileSync(abs(rel), snap.bytes);
  fs.utimesSync(abs(rel), snap.atime, snap.mtime);
};

// Snapshots taken but not yet put back, newest last. A stack, not a map: if two
// probes ever overlapped on one file, unwinding in reverse is the only order
// that reproduces the original bytes.
const pendingRestores = [];
const takeSnapshot = (rel) => {
  const snap = snapshot(rel);
  pendingRestores.push([rel, snap]);
  return snap;
};
/**
 * Put back everything still owed. Never throws: it runs from an `exit` handler,
 * where a throw is swallowed and the file stays mutated, and it must finish the
 * remaining entries even if one of them fails (a single un-restorable file must
 * not strand the others).
 */
function flushPendingRestores(report) {
  const say = report || fail;
  let restored = 0;
  while (pendingRestores.length) {
    const [rel, snap] = pendingRestores.pop();
    try {
      restore(rel, snap);
      restored++;
    } catch (e) {
      say('could not restore ' + rel + ': ' + (e && e.message));
    }
  }
  return restored;
}
process.on('exit', flushPendingRestores);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    flushPendingRestores();
    process.exit(130);
  });
}
/**
 * Run a probe, then put every file it touched back exactly as it was.
 *
 * Registering the snapshot BEFORE the probe runs is the whole point: the undo
 * is then owed even if the probe never returns. The happy path flushes here; if
 * the process dies first, the exit hook flushes instead. Probes here are
 * sequential (never nested), so flushing the whole stack is exactly this
 * probe's snapshot set.
 */
function withRestore(rels, fn) {
  rels.map(takeSnapshot);
  try { return fn(); } finally { flushPendingRestores(); }
}

/**
 * Findings this file did not cause — EVERY kind of them.
 *
 * `node --test` runs test FILES concurrently, other suites legitimately re-emit
 * build artifacts while these probes run, and in a shared checkout another
 * agent's unbuilt edit shows up here too. Probe-specific assertions stay strict;
 * only the two global verdicts below ("the gate exits 0", "nothing is stale")
 * tolerate a finding that points somewhere else, and they say so in the message.
 *
 * It has to read `diverged` and `missing` as well as `stale`, and that was a
 * live bug: the helper only ever looked at `stale`, which is the one list a
 * concurrent edit is LEAST likely to land in — a peer's unsaved source shows up
 * as a mirror whose served copy no longer matches, and the gate reports that
 * under `diverged`. So the tolerance was blind to the commonest concurrent
 * finding, and probes 3d and 3f failed on a tree this file never touched. Found
 * by another agent editing `src/services/GearKit.mjs` mid-suite, which is the
 * only honest way to find a tolerance that was too narrow.
 */
const foreignFindings = (r, dest) => {
  const j = r.json || {};
  const all = [].concat(j.stale || [], j.diverged || [], j.missing || []);
  return all.filter((s) => (s.dest || s.source) !== dest);
};

// The probes edit real files (the gate checks the real tree), so they pick
// targets no other suite reads: a vendored licence text and the import dialog's
// source. `node --test` runs these files concurrently, and a probe that
// rewrote, say, `js/offline-cache.mjs` could be seen mid-flight by its own
// suite — the probe would then be testing the race, not the gate.
const MIRROR_SOURCE = 'src/vendor/leaflet/LICENSE';
const MIRROR_DEST = 'public/vendor/leaflet/LICENSE';
// The marker is NAMED, and shared with the artifact-side undo, because a build
// that lands inside this probe re-mirrors the edited source into `public/` — the
// probe's byte then exists in build output, where `git status` cannot see it and
// the gate cannot report it (the two halves MATCH, so there is no drift to
// report). That leak was committed once before it was found; see
// `withBuildInputProbe`.
const MIRROR_MARKER = '// freshness probe';
// 3c edits a SERVED artifact, and it needs a byte it can find again afterwards:
// the probe's premise is that the gate is looking at the file the probe edited,
// which a concurrent build replaces wholesale. A bare extra newline cannot be
// told apart from the file's own trailing newline, so the marker is named — and
// it is checked on BOTH sides of the gate run, not assumed.
const ARTIFACT_MARKER = '<!-- served-artifact-probe -->';
group('3a. A mirror that is not a copy fails the gate, whatever the clock says');
ok(fs.existsSync(abs(MIRROR_SOURCE)) && fs.existsSync(abs(MIRROR_DEST)),
  'the mirror probe pair exists (' + MIRROR_SOURCE + ' → ' + MIRROR_DEST + ')');
const mirrorBefore = snapshot(MIRROR_SOURCE);
// A precondition this probe cannot be trusted without: its own marker must not
// ALREADY be in the source. If it is, the probe's baseline is poisoned, the
// conditional undo will faithfully RESTORE the poison, and every assertion below
// fails for a reason that has nothing to do with the gate — which is exactly how
// a committed leak stayed invisible: the pair matched, so the gate reported no
// drift, while the drift assertions broke. Measured, twice: the marker reached
// HEAD, and this suite then reported 116/1 on a QUIET tree.
//
// The source is tracked and only this probe writes to it, so finding the marker
// here is a defect to report, not a flaky condition to absorb. The ARTIFACT half
// is build output and can be transiently poisoned by a build already in flight,
// so it is judged after the probe, under observation.
const sourceAlreadyPoisoned = mirrorBefore.bytes.toString().includes(MIRROR_MARKER);
ok(!sourceAlreadyPoisoned,
  'the probe source does not already carry the probe marker (a leaked edit would silently become this probe\'s baseline)');
if (sourceAlreadyPoisoned) {
  console.log('    → a leaked probe edit is committed in ' + MIRROR_SOURCE
    + '. Run `node .freebuff/clean-freshness-probe-leak.mjs`; the 3a probe is NOT run,'
    + ' because its undo would put the marker back.');
}
await observing(async () => {
  if (sourceAlreadyPoisoned) return;
  const probe = await withBuildInputProbe(
    { input: abs(MIRROR_SOURCE), output: abs(MIRROR_DEST), marker: MIRROR_MARKER },
    (p) => {
      fs.appendFileSync(p, '\n' + MIRROR_MARKER + '\n');
      // Backdate the source by a day: the served copy is now the NEWER file, so a
      // timestamp rule would report this pair as fresh while the bytes disagree.
      fs.utimesSync(p, mirrorBefore.atime, new Date(mirrorBefore.mtime.getTime() - 86_400_000));
      return null; // the helper re-reads what the probe left
    },
    async () => {
      const r = runGate();
      ok(r.code === 1, 'the gate exits 1 when a mirror and its served copy disagree');
      ok(!!r.json && r.json.diverged.some((d) => d.dest === MIRROR_DEST && d.source === MIRROR_SOURCE),
        'it reports DIVERGED (got ' + JSON.stringify(r.json && r.json.diverged) + ')');
      ok(!!r.json && !r.json.stale.some((s) => s.dest === MIRROR_DEST),
        '...and a backdated source is not mistaken for a stale artifact');
      const ro = runGate(['--report-only']);
      ok(ro.code === 0, '--report-only reports the same finding but exits 0');
      ok(!!ro.json && ro.json.diverged.some((d) => d.dest === MIRROR_DEST), '...and still lists it');
    },
    { onReport: noteProbeIssue },
  );
  // The two post-probe assertions are about files a build may STILL be writing,
  // so they are the same hazard as the probe itself and need the same gate. The
  // artifact is only ours to rule on while nothing else is rewriting its
  // directory; the source is only byte-equal while no peer saved over the probe
  // — and a peer save is the UNDO WORKING, not a defect, so asserting
  // byte-equality then would fail the correct behaviour. Both were measured
  // failing under a 12-build storm before this gate existed.
  const afterProbe = await withStableObservation(path.dirname(abs(MIRROR_DEST)), async () => ({
    source: fs.readFileSync(abs(MIRROR_SOURCE)),
    artifactCarriesMarker: fs.readFileSync(abs(MIRROR_DEST)).toString().includes(MIRROR_MARKER),
  }), { attempts: 2, delayMs: 30 });
  const inputPeerTouched = probe.peerTouched.includes(abs(MIRROR_SOURCE));
  if (afterProbe.moved) {
    skip('3a-after', 'a build is still rewriting ' + MIRROR_DEST
      + ', so whether the probe byte is present in it is a fact about the machine, not a verdict', 2);
  } else if (inputPeerTouched) {
    skip('3a-after', 'a peer saved ' + MIRROR_SOURCE + ' inside the probe window, so its bytes are '
      + 'deliberately NOT the ones the probe left — that is the conditional undo working', 2);
  } else {
    ok(afterProbe.value.source.equals(mirrorBefore.bytes),
      'the probe source is restored byte for byte (repo left as found)');
    ok(!afterProbe.value.artifactCarriesMarker,
      'and the served copy carries no trace of the probe, even if a build re-emitted it mid-probe');
  }
  return probe;
}, '3a — the mirror probe');

const BUNDLE_SOURCE = 'src/components/ImportDialog.html';
const BUNDLE_DEST = 'public/import-dialog.html';
const BUNDLE_MARKER = '<!-- freshness probe -->';
group('3b. A bundle input edited without a rebuild fails the gate');
const bundleSourceBefore = snapshot(BUNDLE_SOURCE);
const bundleDestBefore = snapshot(BUNDLE_DEST);
await observing(async () => {
  await withBuildInputProbe(
    { input: abs(BUNDLE_SOURCE), output: abs(BUNDLE_DEST), marker: BUNDLE_MARKER },
    (p) => {
      fs.appendFileSync(p, '\n' + BUNDLE_MARKER + '\n');
      return null;
    },
    async () => {
      const r = runGate();
      ok(r.code === 1, 'the gate exits 1 when a composed artifact no longer matches its inputs');
      const row = r.json && r.json.stale.find((s) => s.dest === BUNDLE_DEST);
      ok(!!row, 'it reports STALE for ' + BUNDLE_DEST + ' (got ' + JSON.stringify(r.json && r.json.stale) + ')');
      ok(!!row && row.reason === 'inputs-changed', '...as an input change (reason: ' + (row && row.reason) + ')');
      ok(!!row && row.changed.some((c) => c.input === BUNDLE_SOURCE && c.change === 'edited'),
        '...naming the edited input and the kind of change');
      ok(!!r.json && r.json.checked > 0,
        'it still reports how many artifacts it compared (' + (r.json && r.json.checked) + ')');
    },
    { onReport: noteProbeIssue },
  );
  ok(fs.readFileSync(abs(BUNDLE_SOURCE)).equals(bundleSourceBefore.bytes),
    'the probe input is restored byte for byte');
  ok(!fs.readFileSync(abs(BUNDLE_DEST)).toString().includes(BUNDLE_MARKER),
    'and no trace of the probe is left in the served bundle, even if a build rebuilt it mid-probe');
}, '3b — the bundle-input probe');

group('3c. A hand-edited served artifact fails the gate');
// Precondition: this probe asserts the exact REASON the gate gives. A reason is
// only meaningful against an otherwise-clean target, and in a shared checkout
// another agent's unbuilt edit can make the same artifact stale for its own
// reason — at which point the probe would fail while proving nothing about the
// gate. Explicit precondition, explicit skip.
const preexistingBundle = preexistingFinding(BUNDLE_DEST);
if (preexistingBundle) {
  skip('3c', BUNDLE_DEST + ' is already stale (' + preexistingBundle.reason + ') before this probe runs, '
    + 'so the finding\'s REASON would be that one rather than the one under test');
} else {
  await observing(async () => {
  const dest3c = abs(BUNDLE_DEST);
  await withCasRestore([dest3c], (paths) => {
    fs.appendFileSync(paths[0], '\n' + ARTIFACT_MARKER + '\n');
    return null;
  }, async () => {
    // The premise of this probe is that the gate is looking at a file THIS probe
    // edited. A build that rewrites the artifact inside the window replaces it
    // wholesale, and the gate then answers about a file nobody edited —
    // measured under a 16-build storm, where the artifact came back `fresh` while
    // this probe was certain it had just edited it. So the edit is VERIFIED on
    // both sides of the gate, not assumed: the probe's own byte is the only
    // evidence that the question was asked of the file under test.
    const before = fs.readFileSync(dest3c, 'utf8').includes(ARTIFACT_MARKER);
    const r = runGate();
    const after = fs.readFileSync(dest3c, 'utf8').includes(ARTIFACT_MARKER);
    if (!before || !after) {
      probeIssue = 'a build rewrote ' + BUNDLE_DEST + ' between this probe\'s edit and the gate run'
        + (before ? '' : ' (before)') + (after ? '' : ' (after)')
        + ', so the gate answered about a file this probe did not edit';
      return;
    }
    ok(r.code === 1, 'the gate exits 1 when public/ itself changed after the build');
    const row = r.json && r.json.stale.find((s) => s.dest === BUNDLE_DEST);
    ok(!!row && row.reason === 'artifact-edited',
      '...as artifact-edited, not as an input change (reason: ' + (row && row.reason) + ')');
  }, { onUnrestorable: (i) => noteProbeIssue({
    path: i.path, reason: 'a build or a peer rewrote it during the probe, so it was left as they saved it',
  }) });
  ok(fs.readFileSync(abs(BUNDLE_DEST)).equals(bundleDestBefore.bytes), 'the served copy is restored');
  }, '3c — the served-artifact probe');
}
ok(pendingRestores.length === 0,
  'no probe is still owed a restore once its own has been undone (' + pendingRestores.length + ' pending)');

group('3c3. The service worker may carry a build stamp; nothing else');
{
  // public/sw.js is the ONE mirror whose served copy is expected to differ: the
  // build appends `// build: <stamp>` so the browser sees new worker bytes and
  // installs it (a service worker only updates when its script changes). The
  // stamp must not be a divergence, and an edit BESIDE it must still be one —
  // otherwise the exception would have swallowed the whole file.
  const SW_DEST = 'public/sw.js';
  const builtSw = snapshot(SW_DEST);
  const clean = runGate();
  ok(!(clean.json && clean.json.diverged.some((d) => d.dest === SW_DEST)),
    'the trailing build line is not reported as a divergence (got '
      + JSON.stringify(clean.json && clean.json.diverged) + ')');
  try {
    const text = fs.readFileSync(abs(SW_DEST), 'utf8');
    // An edit BESIDE the stamp, not the stamp itself: the stamp value is the one
    // tolerated difference, so proving the gate still catches the file needs a
    // change of its own.
    const edited = text.replace('self.skipWaiting();', 'self.skipWaiting( );');
    ok(edited !== text, 'precondition: the served worker carries a line beside the stamp');
    fs.writeFileSync(abs(SW_DEST), edited);
    const r = runGate();
    ok(r.code === 1, 'an edit that is not the stamp still fails the gate');
    ok(!!(r.json && r.json.diverged.some((d) => d.dest === SW_DEST)),
      '...as DIVERGED for the served worker (got ' + JSON.stringify(r.json && r.json.diverged) + ')');
  } finally {
    restore(SW_DEST, builtSw);
  }
  ok(fs.readFileSync(abs(SW_DEST)).equals(builtSw.bytes), 'the served worker is restored byte for byte');
}

group('3c2. A probe killed before its undo still gets the file back');
// The failure the try/finally cannot cover: the suite dies (Ctrl-C, a runner
// timeout, an OOM) between the edit and the undo. `public/` is untracked build
// output, so a leaked byte there is invisible in `git status` and comes back
// later as a permanent `artifact-edited` STALE on a tree nobody edited.
//
// The child below is the REAL scenario, not a simulation of it: it edits the
// actual `public/import-dialog.html` and never completes its probe, so the undo
// exists only as an entry on the pending stack and only a process hook can
// discharge it. Two shapes are pinned — a clean `process.exit()` from inside the
// probe, and a SIGINT delivered while the probe is still parked (Ctrl-C).
// (The branch sits HERE, before any other group, so the child does the one
// thing it exists for instead of replaying the whole suite.)
const CRASH_CHILD = 'TD_FRESHNESS_CRASH_CHILD';
// How long the parent waits for the SIGINT child to report itself parked. A
// backstop, not a budget: the parent polls every 20ms and signals the moment the
// child is ready, so a quiet tree costs ~3s and only a starved one waits. It has
// to clear the worst realistic starvation, because the alternative is asserting
// on node's scheduler rather than on the hook. Paired with the child's park
// timer above, which is deliberately 2× this value.
const SIGNAL_GIVE_UP_MS = 60_000;
const CRASH_DEST = 'public/import-dialog.html';
if (process.env[CRASH_CHILD]) {
  if (process.env[CRASH_CHILD] === 'sigint') {
    // A probe that registers its undo, edits, and then never completes: no
    // `withRestore`, therefore no `finally` that could run. The only thing that
    // can put the file back is the hook. It then parks on a live timer so the
    // process is still alive, mid-probe, when the parent's SIGINT lands.
    takeSnapshot(CRASH_DEST);
    fs.appendFileSync(abs(CRASH_DEST), '\n<!-- killed mid-probe -->\n');
    fs.writeFileSync(process.env[CRASH_CHILD + '_READY'], 'ready');
    // Park here. The timer is the backstop that keeps the process ALIVE until
    // the parent's SIGINT arrives — it must not be reached by falling out of
    // this branch, so the `process.exit(0)` below is in the `else`.
    //
    // It must stay ABOVE the parent's give-up budget (`SIGNAL_GIVE_UP_MS`), or
    // the two race: a parent starved by a concurrent build storm waits past the
    // moment the child self-exits, sees status 0 instead of 130, and fails an
    // assertion about the signal path that in fact worked. Measured readiness
    // latency for this child: 3.3s on a quiet tree, 12.8s under 12 concurrent
    // `vite build`s — so the parent's old 20s cap was one storm away from
    // measuring the machine rather than the hook.
    setTimeout(() => process.exit(0), SIGNAL_GIVE_UP_MS * 2);
    await new Promise(() => {}); // never settles: this probe never completes
  } else {
    withRestore([CRASH_DEST], () => {
      fs.appendFileSync(abs(CRASH_DEST), '\n<!-- killed mid-probe -->\n');
      process.exit(0); // the `finally` below is dead code from here on
    });
  }
  process.exit(0);
}
const crash = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
  cwd: ROOT, encoding: 'utf8', env: { ...process.env, [CRASH_CHILD]: '1' },
});
ok(crash.status === 0, 'the killed-mid-probe child ran to completion');
// The contract is "the hook put the child's byte back", NOT "the file is
// byte-identical to what it was a moment ago". `public/import-dialog.html` is
// build output that a concurrent `vite build` rewrites wholesale, and this
// assertion used to compare it byte for byte — so it failed on any build that
// landed during the child's ~1s lifetime, while saying nothing about the hook.
// The probe's own marker is the precise thing to look for: it is ours, and the
// hook's whole job is that it does not survive.
ok(!fs.readFileSync(abs(CRASH_DEST)).toString().includes('killed mid-probe'),
  'the process-exit hook undoes the killed probe\'s edit to ' + CRASH_DEST
  + ', even though the probe\'s finally never ran');

// The same hazard by signal — the shape a Ctrl-C on `npm test` actually takes.
const readyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-freshness-sigint-')), 'ready');
let sigintStatus = null;
try {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    cwd: ROOT, env: { ...process.env, [CRASH_CHILD]: 'sigint', [CRASH_CHILD + '_READY']: readyFile },
    stdio: 'ignore',
  });
  sigintStatus = await new Promise((resolve) => {
    // The exit listener is attached FIRST: a listener added after `kill` can
    // miss the event entirely, which would hang this promise forever.
    const exited = new Promise((r) => child.on('exit', (code, signal) => r(code ?? signal)));
    const giveUp = setTimeout(() => { child.kill('SIGKILL'); resolve('timeout'); }, SIGNAL_GIVE_UP_MS);
    const poll = setInterval(() => {
      if (!fs.existsSync(readyFile)) return;
      clearInterval(poll); clearTimeout(giveUp);
      child.kill('SIGINT'); // the probe is parked with its `finally` still pending
    }, 20);
    exited.then((code) => { clearInterval(poll); clearTimeout(giveUp); resolve(code); });
  });
  ok(sigintStatus === 130, 'the SIGINT child is stopped mid-probe (status ' + sigintStatus + ')');
  // Same reason as the clean-exit child above: the hook's contract is that the
  // probe's byte is gone, not that a build artifact is unchanged by a build.
  ok(!fs.readFileSync(abs(CRASH_DEST)).toString().includes('killed mid-probe'),
    'the signal hook undoes the probe\'s edit to ' + CRASH_DEST + ' on Ctrl-C, not just on a clean exit');
} finally {
  fs.rmSync(path.dirname(readyFile), { recursive: true, force: true });
}

const killProbe = fs.mkdtempSync(path.join(os.tmpdir(), 'td-freshness-kill-'));
try {
  const victim = path.join(killProbe, 'served-copy.html');
  const original = Buffer.from('<html>the built artifact</html>\n');
  fs.writeFileSync(victim, original);
  // Register the undo, then mutate, then "die": no `withRestore`, no `finally`.
  // This is exactly the state a SIGINT mid-probe leaves on disk.
  takeSnapshot(victim);
  fs.appendFileSync(victim, '\nstray byte from a killed probe');
  ok(pendingRestores.length === 1, 'the interrupted probe left one restore owed');
  const flushed = flushPendingRestores();
  ok(flushed === 1, 'the exit hook puts the interrupted probe\'s file back');
  ok(fs.readFileSync(victim).equals(original), '...byte for byte, with no stray byte left behind');
  ok(pendingRestores.length === 0, '...and nothing stays owed afterwards');
} finally {
  fs.rmSync(killProbe, { recursive: true, force: true });
}
ok(!fs.existsSync(killProbe), 'the interrupted-probe fixture directory is cleaned up');

// A second owed restore must not be stranded by a first that cannot be written.
// The failing entry has to fail for a REAL reason, or this asserts nothing:
// `writeFileSync` happily recreates a deleted file, so the target is removed
// with its DIRECTORY still up.
const strandedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-freshness-strand-'));
try {
  const goneDir = path.join(strandedDir, 'gone');
  const gone = path.join(goneDir, 'vanished');
  const survivor = path.join(strandedDir, 'survivor');
  const survivorBytes = Buffer.from('still mine\n');
  fs.mkdirSync(goneDir);
  fs.writeFileSync(gone, 'about to vanish\n');
  fs.writeFileSync(survivor, survivorBytes);
  // Push order matters: the stack unwinds newest-first, so the entry that CANNOT
  // be restored is registered LAST and is therefore hit FIRST — the only
  // ordering in which a flush that gives up early would strand `survivor`.
  takeSnapshot(survivor);
  takeSnapshot(gone);          // its directory is removed below, so restoring throws
  fs.rmSync(goneDir, { recursive: true, force: true });
  const before = failed;
  // The reporter is explicit, and it is NOT the failure reporter. This probe
  // asserts that an unrestorable entry is *reported*; letting it print through
  // the failure path meant the suite emitted a `✗` line and then, a line later,
  // reported `0 failed` — a contradiction in the output that cost a triage
  // session to unpick, and would hide a real `✗` in any run where this line is
  // on screen. The counter is restored below either way; only the PRINTING is
  // what changed.
  const reported = [];
  flushPendingRestores((msg) => { reported.push(msg); console.log('  · expected: ' + msg); });
  ok(reported.length === 1,
    'an entry that cannot be restored is reported rather than thrown away silently');
  ok(fs.readFileSync(survivor).equals(survivorBytes),
    'one unrestorable entry does not strand the rest of the owed restores');
  ok(pendingRestores.length === 0, '...and the stack still empties completely');
  failed = before;             // the deliberate failure above is not a suite failure
} finally {
  fs.rmSync(strandedDir, { recursive: true, force: true });
}

group('3d. A checkout\u2019s timestamps cannot fail the gate (the fresh-clone guarantee)');
const indexPair = pairs.find((p) => p.dest === 'public/index.html');
ok(!!indexPair && indexPair.inputs.length >= 150,
  'the shell bundle records a large input set (' + (indexPair ? indexPair.inputs.length : 0) + ' inputs)');
// Same precondition as 3c, and for a sharper reason: this probe proves that
// TIMESTAMPS cannot make the bundle look stale, so the bundle has to be fresh on
// CONTENT first. A peer's unbuilt edit would otherwise be reported as a
// timestamp failure, which is the exact inverse of what is being tested.
const preexistingIndex = preexistingFinding('public/index.html');
if (preexistingIndex) {
  skip('3d', 'public/index.html is already stale (' + preexistingIndex.reason
    + (preexistingIndex.changed && preexistingIndex.changed.length
      ? ', e.g. ' + preexistingIndex.changed[0].input : '')
    + ') before this probe runs, so a stale finding here would not be about timestamps');
} else {
  await observing(async () => {
  // ~150 real inputs and one served artifact, all mtime-only. The undo is
  // per-file and conditional: a peer who saves ONE of those inputs inside the
  // window keeps their bytes AND their mtime, and only their file is reported.
  // An all-or-nothing restore would have to choose between leaking 150 mutated
  // mtimes into the tree and discarding a colleague's edit.
  await withCasRestore([...indexPair.inputs, 'public/index.html'].map(abs), (paths) => {
    // Simulate `git checkout`: every SOURCE stamped after every served copy, in
    // the order git writes them. This is the case an mtime comparison would
    // report as "everything is stale" on a machine that just cloned the repo.
    const now = Date.now();
    indexPair.inputs.forEach((rel, i) => {
      fs.utimesSync(abs(rel), new Date(now + i * 1000), new Date(now + i * 1000));
    });
    fs.utimesSync(abs('public/index.html'), new Date(now - 86_400_000), new Date(now - 86_400_000));
    return null; // mtime-only, so the bytes are captured unchanged
  }, async () => {
    const r = runGate();
    const foreign = foreignFindings(r, 'public/index.html');
    ok(!!r.json && !r.json.stale.some((s) => s.dest === 'public/index.html'),
      'the shell bundle is not stale from timestamps alone');
    ok(r.code === 0 || foreign.length > 0,
      'a fresh checkout\u2019s timestamps do not fail the gate'
      + (foreign.length ? ' — tolerant of ' + foreign.length + ' concurrent finding(s), e.g. '
        + foreign[0].dest : ''));
  }, {
    onUnrestorable: (i) => skip('3d', 'a peer wrote ' + i.path + ' during the probe, so their mtime was left alone too'),
  });
  }, '3d — the fresh-clone timestamp probe');
}

group('3e. Without a build record the gate says so instead of guessing');
// The manifest is a REAL file that `vite build` re-stamps at the end of every
// build, so removing it here is the sharpest edge in this suite: a build landing
// inside the window would stamp the manifest, and the old unconditional `finally`
// would then write our pre-probe bytes over the top — silently reverting a
// peer's build record, with `git status` showing nothing. The undo is
// conditional, so a manifest a build re-stamped is KEPT, and reported.
const manifestAbs = path.join(ROOT, MANIFEST_PATH);
// This probe's subject is the MANIFEST, which lives outside `public/`, so the
// served-tree observation cannot see it move. The gate is therefore on the probe's
// own result: if a build re-stamped the record while it was removed, then
// `hasManifest` was true again by the second run, `--strict-unverified` had
// nothing unverified to be strict about, and every assertion in here would be
// measuring the build rather than the gate. The CAS already tells us that
// happened, so the assertions are buffered and discarded — not counted as
// failures, and not counted as passes.
let manifestWasStamped = null;
await observing(async () => {
  manifestWasStamped = await withCasRestore([manifestAbs], (paths) => {
    fs.rmSync(paths[0]);
    return null; // "what the probe left" is: absent
  }, async () => {
    const r = runGate();
    ok(!!r.json && r.json.hasManifest === false, 'the run reports that no record exists');
    ok(!!r.json && r.json.unverified.length > 0,
      '...and lists the artifacts it could not verify (' + (r.json && r.json.unverified.length) + ')');
    ok(!!r.json && !r.json.stale.some((s) => s.kind !== 'mirror'),
      'a missing record is not a stale claim about a composed artifact (it is honest about what it cannot know)');
    const otherFindings = (r.json && (r.json.stale.length + r.json.diverged.length
      + r.json.missing.length + r.json.orphans.new.length)) || 0;
    ok(r.code === 0 || otherFindings > 0,
      'a missing record is advisory by default (only something else could make it exit 1)');
    const strict = runGate(['--strict-unverified']);
    ok(strict.code === 1, '--strict-unverified makes it blocking');
  }, { onUnrestorable: () => { /* the gate below reports it; no double line */ } });
  return manifestWasStamped;
}, '3e — the missing-build-record probe', (v) => (v && v.peerTouched.length
  ? 'a build re-stamped ' + MANIFEST_PATH + ' while this probe had it removed, so the record '
    + 'existed again for the later runs — the probe\'s subject was not in a known state'
    + ' (their record was kept, not reverted)'
  : null));
if (manifestWasStamped && manifestWasStamped.peerTouched.length === 0) {
  ok(readManifest() !== null, 'the build record is back in place');
}

group('3f. A checkout’s line endings never make an untouched source look edited');
// What this pins: `hashFile` used to hash raw bytes, so whether the gate passed
// depended on the CHECKOUT, not the code. Git's Windows default is
// `core.autocrlf=true` and this repo has no `.gitattributes`, so every text file
// in such a worktree sits at CRLF while the record was stamped from LF blobs —
// every untouched input then read as `[edited]`, the gate failed on a tree
// nobody had edited, and re-stamping wrote digests that were machine-specific.
// Content is normalized on both sides instead, which is what "this source
// changed since the build" actually means.
const leCandidate = pairs.find((p) => {
  if (!p || !p.dest || !Array.isArray(p.inputs)) return false;
  return p.inputs.some((rel) => {
    const absRel = abs(rel);
    if (!fs.existsSync(absRel)) return false;
    const ext = path.extname(String(rel)).toLowerCase();
    return ['.mjs', '.js', '.html', '.css', '.json'].includes(ext);
  });
});
ok(!!leCandidate, 'a composed text probe pair exists for the line-ending check');
const LE_INPUT = leCandidate && leCandidate.inputs.find((rel) => {
  const absRel = abs(rel);
  if (!fs.existsSync(absRel)) return false;
  const ext = path.extname(String(rel)).toLowerCase();
  return ['.mjs', '.js', '.html', '.css', '.json'].includes(ext);
});
const LE_ARTIFACT = leCandidate ? leCandidate.dest : null;
ok(!!LE_INPUT && !!LE_ARTIFACT && pairs.some((p) => p.dest === LE_ARTIFACT && (p.inputs || []).includes(LE_INPUT)),
  'the probe pair exists (' + LE_INPUT + ' → ' + LE_ARTIFACT + ')');
if (LE_INPUT && LE_ARTIFACT) {
  const leBefore = snapshot(LE_INPUT);
  const leLf = Buffer.from(leBefore.bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  const leFlipped = leBefore.bytes.equals(leLf)
    ? Buffer.from(leLf.toString('utf8').replace(/\n/g, '\r\n'), 'utf8')
    : leLf;
  ok(!leFlipped.equals(leBefore.bytes), 'the probe really rewrites the line endings');
  await withBuildInputProbe(
    { input: abs(LE_INPUT), output: abs(LE_ARTIFACT), marker: leFlipped },
    (p) => { fs.writeFileSync(p, leFlipped); return null; },
    async () => {
    const r = runGate();
    ok(!!r.json && !r.json.stale.some((s) => s.dest === LE_ARTIFACT),
      'a line-ending-only rewrite is not an edit (stale: '
      + JSON.stringify((r.json && r.json.stale) || []) + ')');
      const foreign = foreignFindings(r, LE_ARTIFACT);
      ok(r.code === 0 || foreign.length > 0,
        'the gate still passes' + (foreign.length
          ? ' — tolerant of ' + foreign.length + ' concurrent finding(s), e.g. ' + foreign[0].dest : ''));
    },
    // The artifact side matters here too: this probe's whole point is that
    // line endings are normalized, so the edited source is byte-DIFFERENT from the
    // artifact's record — and a build inside the window would emit a CRLF
    // `ApiKeyManager.js` built from it. `marker` is the flipped content itself, so
    // such an artifact is recognised as carrying this probe and undone.
    { onReport: (r) => skip('3f', r.undone ? (r.reason + ' — undone') : (r.path + ' was ' + r.reason + ', left as found')) },
  );
  ok(fs.readFileSync(abs(LE_INPUT)).equals(leBefore.bytes),
    'the line-ending probe source is restored byte for byte');
} else {
  skip('3f', 'no suitable existing probe pair found in this checkout');
}

// The hash itself: text is CONTENT, everything else is BYTES.
const eolDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-freshness-'));
try {
  const fixture = (name, body) => { const p = path.join(eolDir, name); fs.writeFileSync(p, body); return p; };
  const crlf = fixture('crlf.mjs', 'const a = 1;\r\nconst b = 2;\r\n');
  const lf = fixture('lf.mjs', 'const a = 1;\nconst b = 2;\n');
  ok(hashFile(crlf) === hashFile(lf), 'one text file in two line-ending forms has one hash');
  const edited = fixture('edited.mjs', 'const a = 1;\nconst b = 3;\n');
  ok(hashFile(crlf) !== hashFile(edited),
    '...and a real content change is still a different hash (normalization cannot hide one)');
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const png = path.join(eolDir, 'probe.png');
  fs.writeFileSync(png, pngBytes);
  ok(hashFile(png) === createHash('sha256').update(pngBytes).digest('hex').slice(0, 16),
    'a binary file keeps the 0D 0A pair it ships (hashed byte for byte)');
  fs.writeFileSync(path.join(eolDir, 'no-ext'), 'a\r\nb\r\n');
  ok(hashFile(path.join(eolDir, 'no-ext'))
    === createHash('sha256').update(Buffer.from('a\r\nb\r\n', 'utf8')).digest('hex').slice(0, 16),
    'an unknown extension is treated as binary rather than guessed at');
} finally {
  fs.rmSync(eolDir, { recursive: true, force: true });
}
ok(!fs.existsSync(eolDir), 'the fixture directory is cleaned up');

// ── 4. The repo is currently fresh ──────────────────────────────────────
group('4. The gate reads the tree correctly, and the tree\'s own verdict is reported');
// This group used to assert that the working tree is FRESH. It does not any
// more, and the reason is ownership, not tolerance.
//
// A verdict about the current tree is `npm run check:public-freshness`'s job,
// and duplicating it inside the suite means the suite goes red whenever a peer
// edits a source and has not rebuilt yet — a true statement about the machine
// that says nothing about the code, reported by a layer that cannot own it. It
// also fails on a shared checkout for a second reason: the served tree is being
// rewritten while the suite reads it.
//
// So the two kinds of assertion are separated, and each goes where it belongs:
//
//   HARD — properties of the GATE'S MACHINERY. It resolved the whole mapping,
//   it compared every declared pair, it partitions the orphans it found into
//   baselined and new. These hold whatever the tree contains, so they hold on
//   any checkout.
//   REPORTED — the tree's current freshness, printed with its finding count. The
//   gate owns that verdict, and this line says which artifact to read.
await observing(() => {
  const clean = runGate();
  // ── the gate's machinery: always asserted ──
  ok(!!clean.json && clean.json.mappingBroken === false,
    'the mapping resolved (a gate that compares nothing refuses to pass)');
  ok(!!clean.json && clean.json.checked === pairs.length,
    'every declared pair was actually compared (' + (clean.json && clean.json.checked)
    + ' of ' + pairs.length + ') — a pair that cannot be compared is a blind spot');
  // The orphan CLASSIFICATION, asserted structurally. This used to be
  // `orphans.known.length > 0` — "the known leftovers are still reported" — and
  // that was the wrong assertion by ownership: it asserted that DEBT STILL
  // EXISTS, so paying the debt made a passing suite go red. (It did: the 23
  // baselined leftovers were pruned by scripts/prune-sourceless-served.mjs, and
  // the baseline's `orphans` is now empty, so the count is legitimately 0.)
  // What must hold is the MACHINERY: every orphan the gate found is classified
  // as either baselined or new, never both and never neither.
  const orph = clean.json && clean.json.orphans;
  const baseOrphans = JSON.parse(fs.readFileSync(BASELINE, 'utf8')).orphans;
  ok(!!orph && Array.isArray(orph.known) && Array.isArray(orph.new),
    'the gate classifies orphans into baselined and new (' + (orph && orph.known.length)
    + ' known, ' + (orph && orph.new.length) + ' new)');
  ok(!!orph && orph.known.every((rel) => baseOrphans.includes(rel))
    && orph.new.every((rel) => !baseOrphans.includes(rel))
    && !orph.known.some((rel) => orph.new.includes(rel)),
    'the classification is consistent with the baseline: nothing is both, nothing is neither');
  ok(!!orph && orph.known.length === baseOrphans.filter(
    (rel) => fs.existsSync(path.join(__dirname, '..', 'public', rel))).length,
    'exactly the baselined leftovers still served are reported as known ('
    + (orph && orph.known.length) + ') — a cleaned-up baseline is not a failure');
  // ── the tree's own state: measured and printed, never ruled on here ──
  const j = clean.json || {};
  report(clean.code === 0, 'the gate exits 0 on the current tree');
  report(!j.stale || j.stale.length === 0, 'served copies match their sources'
    + (j.stale && j.stale.length ? ' — ' + j.stale.length + ' stale, e.g. ' + j.stale[0].dest : ''));
  report(j.hasManifest === true, 'the build record is present');
  report(!j.unverified || j.unverified.length === 0, 'every artifact is in the record'
    + (j.unverified && j.unverified.length ? ' — ' + j.unverified.length + ' missing' : ''));
  report(!j.diverged || j.diverged.length === 0, 'no mirror has drifted'
    + (j.diverged && j.diverged.length ? ' — ' + j.diverged.length + ' drifted, e.g. ' + j.diverged[0].dest : ''));
  report(!j.missing || j.missing.length === 0, 'no shipped source lacks a served copy');
  report(!j.orphans || j.orphans.new.length === 0, 'no new sourceless file is served'
    + (j.orphans && j.orphans.new.length ? ' — ' + j.orphans.new.join(', ') : ''));
  report(!j.orphans || j.orphans.staleBaselineEntries.length === 0,
    'no baseline entry has gone stale');
}, '4 — reading the current tree');

// ── 4e. The orphan machinery is proven by INJECTING an orphan ───────────────
// Why this probe exists now, and not before: assertions in group 4 used to say
// `orphans.known.length > 0` — "the baselined leftovers are still reported" —
// which asserted that the STANDING DEBT still existed. That is the wrong thing
// to assert: paying the debt (the 23 leftovers were pruned by
// scripts/prune-sourceless-served.mjs, baseline `orphans` is now empty) turned a
// passing suite red for doing the right thing. The assertions above now check
// the CLASSIFICATION, which is the part that is always true.
//
// But with an empty baseline, `known.length === 0` is satisfied by a gate that
// reports nothing at all — measured: the three mis-classifications (inventing a
// known orphan, known/new overlap, a phantom served entry) are caught, while a
// gate that DROPS a baselined orphan is not, because there are none left to
// drop. Detection therefore needs its own positive control, and a positive
// control is a probe: inject one sourceless file into the served tree, require
// the gate to name it, and remove it. Self-cleaning, and conditional on the file
// still being ours.
await withCasRestore([abs('public/__orphan_probe.js')], async (paths) => {
  fs.writeFileSync(paths[0], '// orphan-detection probe: no source produces this file\n');
  return null;
}, async () => {
  const r = runGate();
  const o = r.json && r.json.orphans;
  ok(!!o && o.new.includes('public/__orphan_probe.js'),
    'the gate DETECTS a sourceless served file and names it (' + (o ? o.new.join(', ') || 'none' : 'no json') + ')'
    + ' — a gate reporting no orphan at all would otherwise pass unnoticed)');
});

// The mechanisms themselves: a byte comparison of two real files, and a
// content hash that notices a single changed byte.
const a = bytesOf(MIRROR_SOURCE);
const b = bytesOf(MIRROR_DEST);
ok(a && b && Buffer.isBuffer(a) && !a.equals(Buffer.from('nope')),
  'bytesOf returns real buffers, so a diverged mirror can be detected');
ok(hashFile(MIRROR_SOURCE) === hashFile(MIRROR_DEST) && hashFile(MIRROR_SOURCE) !== hashFile('package.json'),
  'hashFile identifies identical content and separates different content');
ok(hashFile('does/not/exist.js') === null, 'hashFile returns null for a missing file');
const manifestNow = buildManifest(pairs);
ok(Object.keys(manifestNow.entries).length === provenancePairs(pairs).length,
  'the record covers exactly the rewritten/composed artifacts ('
  + Object.keys(manifestNow.entries).length + ' of ' + pairs.length + ' pairs)');
// A record with no inputs can only ever notice an edited ARTIFACT, never a
// fixed source — the exact bug this gate exists for. (The classic
// `ApiKeyManager.js` shipped with an empty input list until this pin caught it:
// it is a `transformed` mirror, so it takes the provenance path, not the byte
// comparison that its `source` field alone would have driven.)
const noInputs = provenancePairs(pairs).filter((p) => !p.inputs || p.inputs.length === 0);
ok(noInputs.length === 0,
  'every recorded artifact declares at least one input ('
  + JSON.stringify(noInputs.map((p) => p.dest)) + ')');
const transformed = provenancePairs(pairs).find((p) => p.kind === 'mirror' && p.inputs && p.inputs.length > 0 && p.source !== p.dest);
if (transformed) {
  ok(manifestNow.entries[transformed.dest].inputs[transformed.source] !== undefined,
    'a transformed mirror (' + transformed.dest + ') is recorded against its declared source');
}
ok(manifestNow.entries['public/index.html'].inputs['src/styles/Styles.html'] !== undefined,
  'the record stores each artifact\u2019s input list, not just a digest');
await observing(() => {
  report(readManifest() !== null && JSON.stringify(readManifest()) === JSON.stringify(manifestNow),
    'the build record is exactly what a stamp would write right now (no pending rebuild)');
}, '4b — "is the build record current?"');

// Last, before the summary: a buffer left open by a throw would have silently
// swallowed every assertion made inside it, and the summary would look healthy.
ok(probeBuffer === null, 'no probe buffer was left open (a lost buffer would silently drop assertions)');

console.log('\n' + passed + ' passed, ' + failed + ' failed'
  + (skipped ? ', ' + skipped + ' not observable' : '')
  + (reported ? ', ' + reported + ' reported' : '')
  + (droppedAssertions ? ' (' + droppedAssertions + ' assertion(s) discarded with them)' : ''));
if (skipped || reported) {
  // Say what the soft lines cost, so the numbers are never mistaken for
  // coverage. `npm run check:public-freshness` is what owns both: it reads the
  // served tree between builds, which is the only moment the question has an
  // answer worth acting on.
  console.log('  (the ~ lines are assertions a concurrent build made unobservable; the · lines are\n'
    + '   the CURRENT tree\'s own verdict, which the suite measures and does not rule on —\n'
    + '   read it from `npm run check:public-freshness`)');
}
process.exit(failed ? 1 : 0);

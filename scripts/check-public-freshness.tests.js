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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(__dirname, 'check-public-freshness.mjs');
const BASELINE = path.join(__dirname, 'public-freshness-baseline.json');

let passed = 0;
let failed = 0;
const fail = (msg) => { failed++; console.log('  ✗ ' + msg); };
const ok = (cond, msg) => { if (cond) { passed++; } else { fail(msg); } };
const group = (name) => console.log('\n' + name);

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
const served = walkFiles('public');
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
function flushPendingRestores() {
  let restored = 0;
  while (pendingRestores.length) {
    const [rel, snap] = pendingRestores.pop();
    try {
      restore(rel, snap);
      restored++;
    } catch (e) {
      fail('could not restore ' + rel + ': ' + (e && e.message));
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
 * Findings this file did not cause. `node --test` runs test FILES
 * concurrently, and other suites legitimately re-emit build artifacts while
 * these probes run (`scripts/build-theme-css.tests.js`, for one, rewrites an
 * intermediate). Probe-specific assertions stay strict; only the two global
 * verdicts below ("the gate exits 0", "nothing is stale") tolerate a finding
 * that points somewhere else, and they say so in the message when they do.
 */
const foreignFindings = (r, dest) => ((r.json && r.json.stale) || []).filter((s) => s.dest !== dest);

// The probes edit real files (the gate checks the real tree), so they pick
// targets no other suite reads: a vendored licence text and the import dialog's
// source. `node --test` runs these files concurrently, and a probe that
// rewrote, say, `js/offline-cache.mjs` could be seen mid-flight by its own
// suite — the probe would then be testing the race, not the gate.
const MIRROR_SOURCE = 'src/vendor/leaflet/LICENSE';
const MIRROR_DEST = 'public/vendor/leaflet/LICENSE';
group('3a. A mirror that is not a copy fails the gate, whatever the clock says');
ok(fs.existsSync(abs(MIRROR_SOURCE)) && fs.existsSync(abs(MIRROR_DEST)),
  'the mirror probe pair exists (' + MIRROR_SOURCE + ' → ' + MIRROR_DEST + ')');
const mirrorBefore = snapshot(MIRROR_SOURCE);
withRestore([MIRROR_SOURCE], () => {
  fs.appendFileSync(abs(MIRROR_SOURCE), '\n// freshness probe\n');
  // Backdate the source by a day: the served copy is now the NEWER file, so a
  // timestamp rule would report this pair as fresh while the bytes disagree.
  fs.utimesSync(abs(MIRROR_SOURCE), mirrorBefore.atime, new Date(mirrorBefore.mtime.getTime() - 86_400_000));
  const r = runGate();
  ok(r.code === 1, 'the gate exits 1 when a mirror and its served copy disagree');
  ok(!!r.json && r.json.diverged.some((d) => d.dest === MIRROR_DEST && d.source === MIRROR_SOURCE),
    'it reports DIVERGED (got ' + JSON.stringify(r.json && r.json.diverged) + ')');
  ok(!!r.json && !r.json.stale.some((s) => s.dest === MIRROR_DEST),
    '...and a backdated source is not mistaken for a stale artifact');
  const ro = runGate(['--report-only']);
  ok(ro.code === 0, '--report-only reports the same finding but exits 0');
  ok(!!ro.json && ro.json.diverged.some((d) => d.dest === MIRROR_DEST), '...and still lists it');
});
ok(fs.readFileSync(abs(MIRROR_SOURCE)).equals(mirrorBefore.bytes),
  'the probe source is restored byte for byte (repo left as found)');

const BUNDLE_SOURCE = 'src/components/ImportDialog.html';
const BUNDLE_DEST = 'public/import-dialog.html';
group('3b. A bundle input edited without a rebuild fails the gate');
const bundleSourceBefore = snapshot(BUNDLE_SOURCE);
const bundleDestBefore = snapshot(BUNDLE_DEST);
withRestore([BUNDLE_SOURCE], () => {
  fs.appendFileSync(abs(BUNDLE_SOURCE), '\n<!-- freshness probe -->\n');
  const r = runGate();
  ok(r.code === 1, 'the gate exits 1 when a composed artifact no longer matches its inputs');
  const row = r.json && r.json.stale.find((s) => s.dest === BUNDLE_DEST);
  ok(!!row, 'it reports STALE for ' + BUNDLE_DEST + ' (got ' + JSON.stringify(r.json && r.json.stale) + ')');
  ok(!!row && row.reason === 'inputs-changed', '...as an input change (reason: ' + (row && row.reason) + ')');
  ok(!!row && row.changed.some((c) => c.input === BUNDLE_SOURCE && c.change === 'edited'),
    '...naming the edited input and the kind of change');
  ok(!!r.json && r.json.checked > 0,
    'it still reports how many artifacts it compared (' + (r.json && r.json.checked) + ')');
});
ok(fs.readFileSync(abs(BUNDLE_SOURCE)).equals(bundleSourceBefore.bytes),
  'the probe input is restored byte for byte');
ok(fs.readFileSync(abs(BUNDLE_DEST)).equals(bundleDestBefore.bytes),
  'the served copy was never written by the gate (it only reads)');

group('3c. A hand-edited served artifact fails the gate');
withRestore([BUNDLE_DEST], () => {
  fs.appendFileSync(abs(BUNDLE_DEST), '\n');
  const r = runGate();
  ok(r.code === 1, 'the gate exits 1 when public/ itself changed after the build');
  const row = r.json && r.json.stale.find((s) => s.dest === BUNDLE_DEST);
  ok(!!row && row.reason === 'artifact-edited',
    '...as artifact-edited, not as an input change (reason: ' + (row && row.reason) + ')');
});
ok(fs.readFileSync(abs(BUNDLE_DEST)).equals(bundleDestBefore.bytes), 'the served copy is restored');
ok(pendingRestores.length === 0,
  'no probe is still owed a restore once its own has been undone (' + pendingRestores.length + ' pending)');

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
    // Park here. The 30s timer is the backstop that keeps the process ALIVE
    // until the parent's SIGINT arrives — it must not be reached by falling
    // out of this branch, so the `process.exit(0)` below is in the `else`.
    setTimeout(() => process.exit(0), 30_000);
    await new Promise(() => {}); // never settles: this probe never completes
  } else {
    withRestore([CRASH_DEST], () => {
      fs.appendFileSync(abs(CRASH_DEST), '\n<!-- killed mid-probe -->\n');
      process.exit(0); // the `finally` below is dead code from here on
    });
  }
  process.exit(0);
}
const crashBefore = fs.readFileSync(abs(CRASH_DEST));
const crash = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
  cwd: ROOT, encoding: 'utf8', env: { ...process.env, [CRASH_CHILD]: '1' },
});
ok(crash.status === 0, 'the killed-mid-probe child ran to completion');
ok(fs.readFileSync(abs(CRASH_DEST)).equals(crashBefore),
  'the process-exit hook restores ' + CRASH_DEST + ' even though the probe\'s finally never ran');
ok(!fs.readFileSync(abs(CRASH_DEST)).toString().includes('killed mid-probe'),
  '...with no trace of the killed probe left in the served copy');

// The same hazard by signal — the shape a Ctrl-C on `npm test` actually takes.
const sigintBefore = fs.readFileSync(abs(CRASH_DEST));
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
    const giveUp = setTimeout(() => { child.kill('SIGKILL'); resolve('timeout'); }, 20_000);
    const poll = setInterval(() => {
      if (!fs.existsSync(readyFile)) return;
      clearInterval(poll); clearTimeout(giveUp);
      child.kill('SIGINT'); // the probe is parked with its `finally` still pending
    }, 20);
    exited.then((code) => { clearInterval(poll); clearTimeout(giveUp); resolve(code); });
  });
  ok(sigintStatus === 130, 'the SIGINT child is stopped mid-probe (status ' + sigintStatus + ')');
  ok(fs.readFileSync(abs(CRASH_DEST)).equals(sigintBefore),
    'the signal hook restores ' + CRASH_DEST + ' on Ctrl-C, not just on a clean exit');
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
  flushPendingRestores();      // `gone` throws; `survivor` must still be restored
  ok(failed > before,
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
withRestore([...indexPair.inputs, 'public/index.html'], () => {
  // Simulate `git checkout`: every SOURCE stamped after every served copy, in
  // the order git writes them. This is the case an mtime comparison would
  // report as "everything is stale" on a machine that just cloned the repo.
  const now = Date.now();
  indexPair.inputs.forEach((rel, i) => {
    fs.utimesSync(abs(rel), new Date(now + i * 1000), new Date(now + i * 1000));
  });
  fs.utimesSync(abs('public/index.html'), new Date(now - 86_400_000), new Date(now - 86_400_000));
  const r = runGate();
  const foreign = foreignFindings(r, 'public/index.html');
  ok(!!r.json && !r.json.stale.some((s) => s.dest === 'public/index.html'),
    'the shell bundle is not stale from timestamps alone');
  ok(r.code === 0 || foreign.length > 0,
    'a fresh checkout\u2019s timestamps do not fail the gate'
    + (foreign.length ? ' — tolerant of ' + foreign.length + ' concurrent finding(s), e.g. '
      + foreign[0].dest : ''));
});

group('3e. Without a build record the gate says so instead of guessing');
const manifestBytes = fs.readFileSync(path.join(ROOT, MANIFEST_PATH));
const manifestMtime = fs.statSync(path.join(ROOT, MANIFEST_PATH)).mtime;
try {
  fs.rmSync(path.join(ROOT, MANIFEST_PATH));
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
} finally {
  fs.writeFileSync(path.join(ROOT, MANIFEST_PATH), manifestBytes);
  fs.utimesSync(path.join(ROOT, MANIFEST_PATH), manifestMtime, manifestMtime);
}
ok(readManifest() !== null, 'the build record is back in place');

group('3f. A checkout’s line endings never make an untouched source look edited');
// What this pins: `hashFile` used to hash raw bytes, so whether the gate passed
// depended on the CHECKOUT, not the code. Git's Windows default is
// `core.autocrlf=true` and this repo has no `.gitattributes`, so every text file
// in such a worktree sits at CRLF while the record was stamped from LF blobs —
// every untouched input then read as `[edited]`, the gate failed on a tree
// nobody had edited, and re-stamping wrote digests that were machine-specific.
// Content is normalized on both sides instead, which is what "this source
// changed since the build" actually means.
const LE_INPUT = 'src/legacy/ApiKeyManager.mjs';
const LE_ARTIFACT = 'public/ApiKeyManager.js';
ok(pairs.some((p) => p.dest === LE_ARTIFACT && (p.inputs || []).includes(LE_INPUT)),
  'the probe pair exists (' + LE_INPUT + ' → ' + LE_ARTIFACT + ')');
const leBefore = snapshot(LE_INPUT);
const leLf = Buffer.from(leBefore.bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
const leFlipped = leBefore.bytes.equals(leLf)
  ? Buffer.from(leLf.toString('utf8').replace(/\n/g, '\r\n'), 'utf8')
  : leLf;
ok(!leFlipped.equals(leBefore.bytes), 'the probe really rewrites the line endings');
withRestore([LE_INPUT], () => {
  fs.writeFileSync(abs(LE_INPUT), leFlipped);
  const r = runGate();
  ok(!!r.json && !r.json.stale.some((s) => s.dest === LE_ARTIFACT),
    'a line-ending-only rewrite is not an edit (stale: '
    + JSON.stringify((r.json && r.json.stale) || []) + ')');
  const foreign = foreignFindings(r, LE_ARTIFACT);
  ok(r.code === 0 || foreign.length > 0,
    'the gate still passes' + (foreign.length
      ? ' — tolerant of ' + foreign.length + ' concurrent finding(s), e.g. ' + foreign[0].dest : ''));
});
ok(fs.readFileSync(abs(LE_INPUT)).equals(leBefore.bytes),
  'the line-ending probe source is restored byte for byte');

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
group('4. The tree as committed passes the gate');
const clean = runGate();
ok(clean.code === 0, 'the gate passes on the current tree');
ok(!!clean.json && clean.json.mappingBroken === false,
  'the mapping resolved (a gate that compares nothing refuses to pass)');
ok(!!clean.json && clean.json.stale.length === 0,
  'every served copy still matches the sources it was built from '
  + JSON.stringify((clean.json && clean.json.stale) || []));
ok(!!clean.json && clean.json.hasManifest === true && clean.json.manifestPath === MANIFEST_PATH,
  'the build record is present and is the committed one (' + MANIFEST_PATH + ')');
ok(!!clean.json && clean.json.unverified.length === 0,
  'no artifact is missing from the record: ' + JSON.stringify((clean.json && clean.json.unverified) || []));
ok(!!clean.json && clean.json.checked === pairs.length,
  'every declared pair was actually compared (' + (clean.json && clean.json.checked)
  + ' of ' + pairs.length + ') — a pair that cannot be compared is a blind spot');
ok(!!clean.json && clean.json.diverged.length === 0,
  'no mirror has drifted from its source: ' + JSON.stringify((clean.json && clean.json.diverged) || []));
ok(!!clean.json && clean.json.missing.length === 0,
  'every shipped source has a served copy: ' + JSON.stringify((clean.json && clean.json.missing) || []));
ok(!!clean.json && clean.json.orphans.new.length === 0,
  'no NEW sourceless file is served: ' + JSON.stringify((clean.json && clean.json.orphans.new) || []));
ok(!!clean.json && clean.json.orphans.staleBaselineEntries.length === 0,
  'no baseline entry has gone stale (the baseline cannot rot quietly)');
ok(!!clean.json && clean.json.orphans.known.length > 0,
  'the known leftovers are still reported (' + (clean.json && clean.json.orphans.known.length) + ')');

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
ok(manifestNow.entries['public/ApiKeyManager.js'].inputs['src/legacy/ApiKeyManager.mjs'] !== undefined,
  'the rewritten classic ApiKeyManager.js is recorded against its ESM source');
ok(manifestNow.entries['public/index.html'].inputs['src/styles/Styles.html'] !== undefined,
  'the record stores each artifact\u2019s input list, not just a digest');
ok(readManifest() !== null && JSON.stringify(readManifest()) === JSON.stringify(manifestNow),
  'the committed record is exactly what a stamp would write right now (no pending rebuild)');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

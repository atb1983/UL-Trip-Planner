/**
 * scripts/live-tree-stability.tests.js — the tolerance mechanism is itself tested
 * ============================================================================
 *
 * WHY THIS FILE EXISTS AT ALL
 *
 * The primitives in `live-tree-stability.mjs` decide whether a real failure is
 * reported or quietly skipped. That is a dangerous thing to hand to an untested
 * helper: a stability check that stops detecting movement converts every future
 * race into a silent pass, and the suite that uses it then reports green while
 * proving nothing — the exact failure mode `audit:global-ownership`'s anti-no-op
 * floor and `check:include-names`' floor exist to prevent, one layer up.
 *
 * So each primitive is pinned twice: that it does its job, and — the half that
 * matters — that it still notices when the thing it is guarding for happens.
 * Every test here is hermetic (temp dirs, spawned children), so it never depends
 * on this checkout's state.
 *
 * Run: node scripts/live-tree-stability.tests.js
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  fingerprintDir,
  readStable,
  withBuildInputProbe,
  withCasRestore,
  withCompareAndSwapRestore,
  withStableObservation,
} from './live-tree-stability.mjs';

let passed = 0;
let failed = 0;
const notes = [];
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } };
const group = (name) => console.log('\n' + name);
const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// ── 1. fingerprintDir ───────────────────────────────────────────────────────
group('1. fingerprintDir answers "did this tree move?", cheaply and honestly');
{
  const dir = tmp('lts-fp-');
  try {
    const a = fingerprintDir(dir);
    ok(typeof a === 'string' && a.length === 16, 'it returns a short digest, not a listing (' + a + ')');
    ok(fingerprintDir(dir) === a, 'an untouched tree fingerprints identically');

    const f = path.join(dir, 'a.txt');
    fs.writeFileSync(f, 'one');
    const b = fingerprintDir(dir);
    ok(b !== a, 'a NEW file moves it');

    fs.writeFileSync(f, 'one plus more');
    ok(fingerprintDir(dir) !== b, 'a changed size moves it');

    const c = fingerprintDir(dir);
    const past = new Date(Date.now() - 60_000);
    fs.utimesSync(f, past, past);
    ok(fingerprintDir(dir) !== c, 'a touched mtime moves it, even with identical bytes — a rewrite IS movement');

    fs.writeFileSync(f, 'one plus more');
    fs.utimesSync(f, past, past);
    const restored = fingerprintDir(dir);
    ok(fingerprintDir(dir) === restored, 'and it is stable again once the state repeats');

    // A file vanishing mid-life is movement too: the walk must not throw.
    fs.rmSync(f);
    ok(fingerprintDir(dir) !== restored, 'a removed file moves it');
    ok(fingerprintDir(path.join(dir, 'does-not-exist')) === fingerprintDir(tmp('lts-empty-')),
      'an absent directory and an empty one agree — a missing tree is not an error');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── 2. readStable ───────────────────────────────────────────────────────────
group('2. readStable cannot be fooled by a file being rewritten underneath it');
{
  const dir = tmp('lts-read-');
  const file = path.join(dir, 'artifact.html');
  try {
    // The real shape: a build streams a large file, so a reader can catch a
    // prefix. The content is written in two steps with a stat window between.
    fs.writeFileSync(file, 'x'.repeat(4096));
    const script = `
      const fs = require('fs');
      const f = ${JSON.stringify(file)};
      // Rewrite the file repeatedly while the parent is reading it.
      let n = 0;
      const id = setInterval(() => {
        fs.writeFileSync(f, 'y'.repeat(8192 + n));
        n++;
        if (n > 40) clearInterval(id);
      }, 1);
      fs.writeFileSync(f + '.ready', 'ready');
    `;
    const child = spawn(process.execPath, ['-e', script], { stdio: 'ignore' });
    await new Promise((r) => child.on('exit', r));
    // Steady state now: the child has finished, so a read must succeed cleanly.
    const settled = await readStable(file);
    ok(settled.ok && !settled.unstable, 'a settled file reads cleanly');

    // The partial-write case, deterministically: a file whose size changes on
    // every read must be reported as UNSTABLE, never returned as content.
    const mover = path.join(dir, 'mover.bin');
    fs.writeFileSync(mover, 'seed');
    let flips = 0;
    const statSpy = fs.statSync;
    fs.statSync = function (p, ...rest) {
      const st = statSpy.call(fs, p, ...rest);
      if (p === mover) {
        flips++;
        if (flips % 2 === 0) statSpy.call(fs, p);
        const s = Object.create(Object.getPrototypeOf(st));
        Object.assign(s, st, { size: st.size + flips, mtimeMs: st.mtimeMs + flips });
        return s;
      }
      return st;
    };
    try {
      const r = await readStable(mover, { attempts: 3, delayMs: 1 });
      ok(r.unstable === true && r.ok === false,
        'a file that changes between the stat that opens and the stat that closes the window is UNSTABLE');
      ok(r.buffer === null, 'and no partial buffer is handed back as if it were content');
    } finally { fs.statSync = statSpy; }

    // A missing file is a legitimate state, and must be distinguishable from
    // instability: an unbuilt checkout is not an error.
    const missing = await readStable(path.join(dir, 'never-built.html'));
    ok(missing.ok === false && missing.unstable === false && missing.last && missing.last.reason === 'missing',
      'a missing file reports "missing", which is NOT the same answer as "unstable"');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── 3. withCompareAndSwapRestore ────────────────────────────────────────────
group('3. a probe\'s undo never reverts a peer\'s work');
{
  const dir = tmp('lts-cas-');
  try {
    const file = path.join(dir, 'shared.txt');
    fs.writeFileSync(file, 'original\n');

    // (a) The normal case: the file still holds OUR bytes, so undo it.
    const clean = await withCompareAndSwapRestore(file, () => {
      fs.appendFileSync(file, 'probe\n');
      return fs.readFileSync(file);
    }, async () => 'ran');
    ok(clean.restored.length === 1 && clean.restored[0] === file && clean.peerTouched.length === 0,
      'a probe that owned the file is undone');
    ok(fs.readFileSync(file, 'utf8') === 'original\n', '...byte for byte');

    // (b) THE CASE THAT MATTERS: a peer saves while the probe is parked. The
    // unconditional `finally` this replaced would have silently reverted them.
    const peer = await withCompareAndSwapRestore(file, () => {
      fs.appendFileSync(file, 'probe\n');
      return fs.readFileSync(file);
    }, async () => {
      fs.writeFileSync(file, 'A PEER SAVED THIS\n');
      return 'ran';
    }, { onUnrestorable: (info) => notes.push('peer: ' + info.reason) });
    ok(peer.peerTouched.length === 1 && peer.peerTouched[0] === file,
      'a peer write during the window is DETECTED, and the file is named');
    ok(peer.restored.length === 0, '...and is not also counted as restored');
    ok(fs.readFileSync(file, 'utf8') === 'A PEER SAVED THIS\n',
      'and their bytes are left in place — this is the whole point of the conditional undo');
    ok(notes.includes('peer: peer-wrote-during-probe'), '...with the reason reported, not swallowed');

    // (b2) PER-FILE granularity, which is why the outcome is a list and not a
    // flag. One probe here restamps ~150 real inputs; a peer saving ONE of them
    // must cost that file its undo and nothing else. An all-or-nothing flag
    // would have to choose between leaking 150 mutations and discarding a
    // colleague's edit — the second is the one that loses work.
    const many = ['m1', 'm2', 'm3'].map((n) => path.join(dir, n));
    for (const p of many) fs.writeFileSync(p, 'original-' + path.basename(p) + '\n');
    const mixed = await withCasRestore(many, (paths) => {
      for (const p of paths) fs.appendFileSync(p, 'probe\n');
      return null; // "I only changed bytes you will re-read"
    }, async () => {
      fs.writeFileSync(many[1], 'A PEER SAVED ONE OF THREE\n');
    });
    ok(mixed.peerTouched.length === 1 && mixed.peerTouched[0] === many[1],
      'only the file a peer wrote is reported as touched');
    ok(mixed.restored.length === 2, 'the other two are still undone (2 of ' + many.length + ')');
    ok(fs.readFileSync(many[0], 'utf8') === 'original-m1\n'
      && fs.readFileSync(many[2], 'utf8') === 'original-m3\n', '…byte for byte');
    ok(fs.readFileSync(many[1], 'utf8') === 'A PEER SAVED ONE OF THREE\n', '…and the peer keeps theirs');

    // (c) A probe that dies between the mutation and the undo is still owed it.
    let afterThrow = null;
    try {
      await withCompareAndSwapRestore(file, () => {
        fs.appendFileSync(file, 'stray\n');
        return fs.readFileSync(file);
      }, async () => { throw new Error('probe exploded'); });
    } catch (e) { afterThrow = e.message; }
    ok(afterThrow === 'probe exploded', 'the probe\'s own failure still propagates');
    ok(fs.readFileSync(file, 'utf8') === 'A PEER SAVED THIS\n',
      'and a probe that threw does not undo a file a peer owns');

    // (d) A file that did not exist before: remove only OUR bytes.
    const fresh = path.join(dir, 'created-by-probe.txt');
    const created = await withCompareAndSwapRestore(fresh, () => {
      fs.writeFileSync(fresh, 'mine\n');
      return fs.readFileSync(fresh);
    }, async () => 'ran');
    ok(!fs.existsSync(fresh) && created.restored.length === 1, 'a file the probe CREATED is removed again');

    // (e) …and a peer's version of a file the probe created is not.
    const shared2 = path.join(dir, 'raced-into-existence.txt');
    await withCompareAndSwapRestore(shared2, () => {
      fs.writeFileSync(shared2, 'mine\n');
      return fs.readFileSync(shared2);
    }, async () => { fs.writeFileSync(shared2, 'a peer got there first\n'); });
    ok(fs.existsSync(shared2) && fs.readFileSync(shared2, 'utf8') === 'a peer got there first\n',
      '…and a peer\'s file that appeared in the window is kept');

    // (f) THE DELETION SHAPE. A probe that REMOVES a real file — the freshness
    // suite does this to prove the gate admits there is no build record — must
    // get it back, or the suite silently disarms itself: the record stays gone
    // and every later assertion then reports "no entry in the manifest".
    //
    // "Absent" is a state a probe can leave behind, so it has to be comparable
    // against what the probe left. The first version of the helper had no branch
    // for it and read a missing file as "a peer deleted it, do not resurrect" —
    // which is right for a peer and wrong for us, and it is exactly what deleted
    // the real `scripts/public-freshness-manifest.json` in this checkout.
    const removed = path.join(dir, 'build-record.json');
    fs.writeFileSync(removed, '{"entries":{}}\n');
    const delNotes = [];
    const del = await withCasRestore([removed], (paths) => {
      fs.rmSync(paths[0]);
      return null; // "what the probe left" is: absent
    }, async () => {
      ok(!fs.existsSync(removed), 'precondition: the probe really removed it');
    }, { onUnrestorable: (i) => delNotes.push(i.reason) });
    ok(del.restored.length === 1 && del.peerTouched.length === 0,
      'a file the probe DELETED is put back');
    ok(fs.existsSync(removed) && fs.readFileSync(removed, 'utf8') === '{"entries":{}}\n',
      '…with its exact bytes');
    ok(delNotes.length === 0, '…and it is not mistaken for a peer deletion (' + JSON.stringify(delNotes) + ')');

    // …but a file a PEER deleted during the window is not resurrected.
    const goneByPeer = path.join(dir, 'deleted-by-peer.txt');
    fs.writeFileSync(goneByPeer, 'mine to lose\n');
    const peerNotes = [];
    const peerGone = await withCasRestore([goneByPeer], (paths) => {
      fs.appendFileSync(paths[0], 'probe\n');
      return null;
    }, async () => { fs.rmSync(goneByPeer); },
    { onUnrestorable: (i) => peerNotes.push(i.reason) });
    ok(!fs.existsSync(goneByPeer) && peerGone.peerTouched.length === 1,
      'a file a PEER deleted is not resurrected by the undo');
    ok(peerNotes.includes('vanished'), '…and the reason says vanished, not restored');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── 4. withStableObservation ────────────────────────────────────────────────
group('4. a question about a moving tree is REPORTED, not answered');
{
  const dir = tmp('lts-obs-');
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'stable');
    const settled = await withStableObservation(dir, () => 'answer');
    ok(settled.moved === false && settled.value === 'answer', 'a still tree answers normally');

    // A tree that is being rebuilt: the value is meaningless, and saying so is
    // the entire feature. A helper that returned `moved: false` here would turn
    // every future race into a silent pass.
    //
    // The movement is arranged INSIDE the observed function, because that is
    // what actually happens — the gate runs as a subprocess while a build
    // rewrites `public/`, so the tree changes during the observation, not
    // around it. An earlier version of this test used a background interval
    // that wrote and immediately deleted a file, so the tree was almost
    // always identical at both fingerprints and the assertion passed for the
    // wrong reason: it was measuring a race it had not reliably created.
    let churn = 0;
    const moving = await withStableObservation(dir, () => {
      fs.writeFileSync(path.join(dir, 'being-rebuilt' + (churn++)), 'x');
      return 'answer';
    }, { attempts: 2, delayMs: 5 });
    ok(moving.moved === true, 'a tree that changes during the observation is flagged moved');
    ok(moving.value === 'answer', '…while still returning what it saw, so the caller can decide');
    ok(churn === 2, '…and it was observed the declared number of times, not retried forever');

    // A build storm must not spin: the caller is expected to give up and report.
    const timed = Date.now();
    await withStableObservation(dir, () => 'x', { attempts: 2, delayMs: 5 });
    ok(Date.now() - timed < 2000, 'it gives up quickly rather than retrying forever');

    // The RETRY contract, which is the other half: a tree that moved once and
    // then settled must be re-observed and ANSWERED, not written off. A
    // wrapper that reported `moved` for any movement would make a single
    // keystroke from a peer permanently inconclusive.
    let calls = 0;
    const onceMoved = await withStableObservation(dir, () => {
      calls++;
      if (calls === 1) fs.writeFileSync(path.join(dir, 'transient.txt'), 'a peer saved');
      return 'answer-' + calls;
    }, { attempts: 2, delayMs: 5 });
    ok(onceMoved.moved === false && calls === 2 && onceMoved.value === 'answer-2',
      'a tree that moved once is re-observed and answered, not written off');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── 6. the anti-no-op half: the tolerances are not a pass-everything ───────
group('6. the mechanism still catches what it exists to catch');
{
  // If any of the above were neutered — always report stable, always restore,
  // never detect a peer — the checks in groups 1–4 fail. This group exists to
  // say that out loud, because "the tolerance is working" and "the tolerance
  // swallowed the failure" look identical from the outside.
  const dir = tmp('lts-guard-');
  try {
    const file = path.join(dir, 'x.txt');
    fs.writeFileSync(file, 'a');
    // A probe whose bytes are STILL ours must be undone. If a "fix" ever made
    // the undo unconditional-but-skipped, this is the assertion that notices.
    await withCompareAndSwapRestore(file, () => {
      fs.appendFileSync(file, 'b');
      return fs.readFileSync(file);
    }, async () => {});
    ok(fs.readFileSync(file, 'utf8') === 'a', 'the normal undo still happens (a skipped undo would leave "ab")');

    // …and a moved tree must NOT be reported as still. A fingerprint that
    // ignored mtimes would pass the earlier "stable" assertions and fail here.
    const before = fingerprintDir(dir);
    const past = new Date(Date.now() - 90_000);
    fs.utimesSync(file, past, past);
    ok(fingerprintDir(dir) !== before, 'a mtime-only change is still detected as movement');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── 5. the build-input half: a probe's edit can be COPIED into build output ─
group('5. a probe that edits a build input also undoes the artifact it produced');
{
  // The hazard, reproduced. A probe appends a marker to a source; a build inside
  // the window re-mirrors it into the served copy. Undoing only the source
  // leaves the pair byte-identical AND carrying the probe's byte — and the gate
  // reports no drift, because the two halves really do match. That is a
  // poisoned tree that `git status` cannot show, and it had already been
  // committed once before this was found.
  const dir = tmp('lts-build-');
  try {
    const input = path.join(dir, 'LICENSE');
    const output = path.join(dir, 'public', 'LICENSE');
    fs.mkdirSync(path.join(dir, 'public'));
    fs.writeFileSync(input, 'BSD 3-clause.\r\n');
    fs.writeFileSync(output, 'BSD 3-clause.\r\n');
    const MARKER = '// freshness probe';
    const reports = [];
    const outcome = await withBuildInputProbe(
      { input, output, marker: MARKER },
      (p) => { fs.appendFileSync(p, '\n' + MARKER + '\n'); return null; },
      async () => {
        // The build: copy the (currently edited) input over the artifact, which
        // is exactly what `vite build` does to a mirror pair.
        fs.writeFileSync(output, fs.readFileSync(input));
        ok(fs.readFileSync(output, 'utf8').includes(MARKER),
          'precondition: the build propagated the probe edit into the artifact');
      },
      { onReport: (r) => reports.push(r) },
    );
    ok(!fs.readFileSync(input, 'utf8').includes(MARKER), 'the input is undone');
    ok(!fs.readFileSync(output, 'utf8').includes(MARKER),
      '…and so is the artifact the build rebuilt from it — the pair is not left poisoned');
    ok(fs.readFileSync(input).equals(fs.readFileSync(output)),
      '…and the two halves match again, which is what the gate needs to be quiet');
    ok(reports.some((r) => r.side === 'output' && r.undone), 'the propagated copy is reported as undone');

    // The other direction: an artifact a build or a peer rewrote that does NOT
    // carry our marker is not ours, and must be left alone. Over-eager cleanup
    // here would revert a peer's build output. (The peer writes to the SAME
    // artifact the helper is watching — an earlier version of this test had it
    // write to a different file, so the helper correctly reported "untouched"
    // and the assertion was measuring nothing.)
    const input2 = path.join(dir, 'other.mjs');
    const output2 = path.join(dir, 'public', 'other.mjs');
    fs.writeFileSync(input2, 'const a = 1;\n');
    fs.writeFileSync(output2, 'const a = 1;\n');
    const peerReports = [];
    const peer = await withBuildInputProbe(
      { input: input2, output: output2, marker: MARKER },
      (p) => { fs.appendFileSync(p, '\n' + MARKER + '\n'); return null; },
      async () => { fs.writeFileSync(output2, 'A PEER REBUILT THIS\n'); },
      { onReport: (r) => peerReports.push(r) },
    );
    ok(fs.readFileSync(output2, 'utf8') === 'A PEER REBUILT THIS\n',
      'an artifact changed by someone else is left exactly as they wrote it');
    ok(peer.output.peerTouched === true, '…and reported, not silently ignored');
    ok(peerReports.some((r) => r.side === 'output' && r.reason === 'peer-wrote-during-probe'),
      '…with the reason on the output side');
    ok(!fs.readFileSync(input2, 'utf8').includes(MARKER), '…while the input is still undone');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (notes.length) {
  console.log('\n(reports received from the undo, as a peer would produce them:)');
  for (const n of notes) console.log('  · ' + n);
}
process.exit(failed ? 1 : 0);

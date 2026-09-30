/**
 * scripts/live-tree-stability.mjs — how a test looks at a tree someone else is building
 * ============================================================================
 *
 * THE PROBLEM THIS SOLVES, MEASURED
 *
 * `scripts/check-public-freshness.tests.js` and `scripts/build-stamp.tests.js`
 * are the two suites that assert on the BUILT `public/` tree, and in a checkout
 * that other agents share they fail for reasons that have nothing to do with the
 * code under test. Reproduced deliberately — a 30-iteration `vite build` loop
 * running beside the suites, three rounds:
 *
 *   ✗ the gate exits 1 when a mirror and its served copy disagree
 *   ✗ the gate exits 1 when public/ itself changed after the build
 *   ✗ the shell bundle is not stale from timestamps alone
 *   ✗ the gate passes on the current tree
 *   ✗ no NEW sourceless file is served: ["public/_noop.js"]
 *
 * Two DIFFERENT hazards are in that list, and conflating them is how this gets
 * "fixed" by making a suite stop asserting anything:
 *
 *   1. OBSERVATION RACES. A build rewrites `public/` and `vite build`'s own
 *      output plugin re-stamps `scripts/public-freshness-manifest.json` while
 *      the suite is reading them. The suite's question ("is the served tree
 *      current?") gets answered mid-rewrite. The evidence is in the findings
 *      themselves: `public/_noop.js` exists only while a build is running, and
 *      the "inputs-changed" rows name source files a peer had just saved.
 *
 *   2. THE TESTS MUTATE SHARED STATE. This is the dangerous one, because it
 *      damages other people rather than merely confusing this run. The suite
 *      appends to a real app source (`src/components/ImportDialog.html`),
 *      rewrites a real source's line endings, removes the REAL
 *      `public-freshness-manifest.json`, restamps ~150 real mtimes, and edits
 *      files under `public/`. Every one of those used a `finally` that
 *      restored the snapshot UNCONDITIONALLY — so when a writer saved a file
 *      inside the probe's window, the restore silently reverted their work, and
 *      `git status` showed a clean tree because the suite had put it back.
 *      A test that can discard a colleague's edit is worse than a flaky test.
 *
 * WHAT THIS MODULE PROVIDES
 *
 *   fingerprintDir()        — a cheap, stable identity for a directory tree
 *   readStable()            — a single-file read that cannot catch a partial write
 *   withCompareAndSwapRestore()  — a mutation whose undo NEVER clobbers a peer
 *   withStableObservation() — retry-then-report for a question about a moving tree
 *
 * The policy they implement, which is the repo's own (see the currency note in
 * build-stamp.tests.js: "A test that fires on a colleague's keystroke is a test
 * people learn to ignore, and the fix for that is never to make it louder"):
 *
 *   - An assertion about a tree that is CURRENTLY MOVING is not a finding, and
 *     is never reported as one. It is reported as a measurement, in words, and
 *     the caller skips it.
 *   - An assertion that is decidable regardless of who is writing — the gate's
 *     LOGIC, proved against a probe this suite owns — stays hard, always.
 *   - A test's undo is conditional. Restoring only when the bytes are still the
 *     ones the probe wrote is the difference between undoing a probe and
 *     reverting a peer.
 *
 * `scripts/live-tree-stability.tests.js` is the suite for this module, and it
 * asserts the failure modes too: that a partial write is retried rather than
 * parsed, and that a peer's write during a probe window is preserved rather than
 * overwritten. A tolerance that has not been shown to still catch a real
 * violation is indistinguishable from a disabled check.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A cheap identity for a directory tree: every file's path, size and mtime.
 *
 * Deliberately NOT content-hashed. The question is "did anything move while I
 * looked?", and a stat of 475 files answers that in milliseconds where 475
 * content hashes would not — and this runs on every observation. A tree that
 * was rewritten with byte-identical content is not a tree that invalidated the
 * observation; a tree whose mtimes all changed is, even if the answer would
 * come out the same.
 */
export function fingerprintDir(absDir) {
  const parts = [];
  const walk = (dir, prefix) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, e.name);
      const rel = prefix ? prefix + '/' + e.name : e.name;
      if (e.isDirectory()) { walk(abs, rel); continue; }
      if (!e.isFile()) continue;
      try {
        const st = fs.statSync(abs);
        parts.push(rel + ':' + st.size + ':' + st.mtimeMs);
      } catch (_) { /* vanished mid-walk — itself movement, and the next pass sees it */ }
    }
  };
  walk(absDir, '');
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16);
}

/**
 * Read a file without being able to catch it mid-write.
 *
 * A build does not rewrite `public/index.html` in place atomically: the
 * observation is only valid if the file did not change between the stat that
 * opened the window and the stat that closed it. Retry while it does.
 *
 * Returns `{ ok, buffer, unstable }`. `unstable` means the file kept changing
 * for every attempt — the caller must treat that as "no observation available",
 * never as a pass and never as a failure. A missing file is `ok: false` with
 * `reason: 'missing'`, which is a legitimate state (an unbuilt checkout), so it
 * is reported distinctly from instability.
 */
export async function readStable(absFile, opts = {}) {
  const attempts = opts.attempts ?? 6;
  const delayMs = opts.delayMs ?? 20;
  for (let i = 0; i < attempts; i++) {
    let before, buffer, after;
    try {
      before = fs.statSync(absFile);
      buffer = fs.readFileSync(absFile);
      after = fs.statSync(absFile);
    } catch (e) {
      if (e && e.code === 'ENOENT') {
        // NOT instability, and the distinction is load-bearing: an unbuilt
        // checkout has no `public/index.html` at all, which is a legitimate
        // state the caller handles by skipping ("absent output is not a
        // failure"). Retrying a file that is reliably absent only turns a
        // known answer into a timeout.
        return { ok: false, buffer: null, unstable: false, attempts: 1, last: { ok: false, reason: 'missing' } };
      }
      return { ok: false, buffer: null, unstable: false, attempts: i + 1, last: { ok: false, reason: 'unreadable', error: e } };
    }
    if (before.size === after.size && before.mtimeMs === after.mtimeMs) {
      return { ok: true, buffer, unstable: false, attempts: i + 1 };
    }
    await sleep(delayMs);
  }
  return { ok: false, buffer: null, unstable: true, attempts, last: { ok: false, reason: 'changed-during-read' } };
}

/**
 * Mutate real files for the duration of a probe, and undo them WITHOUT ever
 * clobbering a peer.
 *
 * The contract, and the reason it is not a plain try/finally:
 *
 *   - The snapshot is taken before the mutation, so a probe that dies between
 *     the two is still owed its undo.
 *   - The undo is applied per file, and only to a file that still holds the
 *     bytes THIS probe left. If it does not, a peer wrote it during the
 *     window, and restoring the snapshot would silently delete their work. In
 *     that case the peer's bytes are left alone and the file is named in
 *     `peerTouched`.
 *
 * Per-file, not all-or-nothing, because the probes are mixed: one edits a byte
 * in a single source, another restamps the mtime of ~150 inputs. A peer saving
 * one of those 150 must cost the suite that ONE file's undo, not the other 149.
 *
 * `paths` is one absolute path or an array of them. `mutate(paths)` returns the
 * bytes it wrote for each path (a map), or `undefined` to have them re-read.
 * `run(snapshots)` receives the snapshots and may return anything.
 */
export async function withCasRestore(paths, mutate, run, opts = {}) {
  const onUnrestorable = opts.onUnrestorable || (() => {});
  const list = Array.isArray(paths) ? paths : [paths];
  // The outcome object is BUILT BEFORE the undo and returned after it. The first
  // version returned a fresh object literal from inside `try`, which meant the
  // flags describing the undo — including `peerTouched`, the one a caller acts
  // on — were computed before the `finally` that decides them could run. The
  // undo still happened; the REPORT of it was a lie, which is worse: a caller
  // that trusts `peerTouched: false` assumes it owns the file back.
  const outcome = {
    result: undefined,
    restored: [],
    peerTouched: [],
    unrestorable: [],
  };
  const snapshots = new Map();
  for (const p of list) {
    let bytes = null, mode = 0o644, times = null;
    try {
      const st = fs.statSync(p);
      mode = st.mode;
      times = { atime: st.atime, mtime: st.mtime };
      bytes = fs.readFileSync(p);
    } catch (e) {
      // A file that is not there can still be probed (create-then-delete); there
      // is simply nothing to compare against, which the caller is told.
      outcome.unrestorable.push({ path: p, reason: 'no-original', error: e });
      onUnrestorable({ path: p, reason: 'no-original', error: e });
    }
    snapshots.set(p, { bytes, mode, times });
  }

  let mine = null;
  try {
    mine = (await mutate(list)) || null;
    // Normalize the one-path form. `mutate` returns a map of path → bytes, but
    // for a single file a Buffer is the obvious thing to hand back, and the
    // single-path wrapper exists precisely so that call site reads as a
    // sentence. Without this, a lone Buffer would be looked up by key, miss,
    // and be read as "the probe wrote nothing" — which sends a file that is
    // holding the probe's bytes down the PEER branch and leaves it mutated.
    if (Buffer.isBuffer(mine)) mine = list.length === 1 ? { [list[0]]: mine } : null;
    if (mine !== null && (typeof mine !== 'object' || Array.isArray(mine))) mine = null;
    // …and otherwise CAPTURE what the probe left, immediately, rather than
    // treating "no map returned" as "no bytes changed". Those are different
    // claims, and conflating them makes every probe that lets the helper do the
    // reading (or that only touched mtimes) look like a peer write and never
    // get undone — the file stays mutated and the suite pays for it on the next
    // run as a phantom finding.
    if (mine === null) {
      mine = {};
      for (const p of list) {
        try { mine[p] = fs.readFileSync(p); } catch (_) { mine[p] = null; }
      }
    }
    outcome.result = await run(Object.fromEntries(snapshots));
  } finally {
    for (const p of list) {
      const snap = snapshots.get(p);
      const written = mine ? (mine[p] ?? null) : null;
      let current = null;
      try { current = fs.readFileSync(p); } catch (_) { current = null; }
      try {
        if (snap.bytes === null) {
          // We created something that did not exist: remove only OUR bytes, and
          // leave a peer's version alone.
          if (current !== null && written !== null && current.equals(written)) {
            fs.rmSync(p, { force: true });
            outcome.restored.push(p);
          } else if (current !== null) {
            outcome.peerTouched.push(p);
            onUnrestorable({ path: p, reason: 'peer-wrote-during-probe' });
          }
        } else if (written === null) {
          // THE PROBE DELETED IT. Absent is a state it can leave behind, so it
          // has to be comparable — otherwise "the file is gone" is read as
          // "a peer removed it" and the probe's own deletion is never undone.
          // (This is the shape `check-public-freshness`'s 3e probe uses: it
          // removes the real build record to prove the gate admits there is
          // none, and leaving it removed silently disarms every later
          // assertion in the suite.)
          if (current === null) {
            fs.writeFileSync(p, snap.bytes, { mode: snap.mode });
            if (snap.times) {
              try { fs.utimesSync(p, snap.times.atime, snap.times.mtime); } catch (_) { /* best effort */ }
            }
            outcome.restored.push(p);
          } else {
            // A peer re-created it while the probe had it removed.
            outcome.peerTouched.push(p);
            outcome.unrestorable.push({ path: p, reason: 'peer-recreated-during-probe' });
            onUnrestorable({ path: p, reason: 'peer-recreated-during-probe' });
          }
        } else if (current === null) {
          // The file is gone, and the probe did not delete it: a peer removed
          // it, so it must not be resurrected.
          outcome.peerTouched.push(p);
          outcome.unrestorable.push({ path: p, reason: 'vanished' });
          onUnrestorable({ path: p, reason: 'vanished' });
        } else if (current.equals(written)) {
          // Still exactly what this probe left: the normal case, and the only
          // one we undo. A probe that only touched mtimes captured the same
          // bytes here, so it is still equal and its mtimes get restored.
          fs.writeFileSync(p, snap.bytes, { mode: snap.mode });
          if (snap.times) {
            try { fs.utimesSync(p, snap.times.atime, snap.times.mtime); } catch (_) { /* best effort */ }
          }
          outcome.restored.push(p);
        } else {
          // A peer wrote here while the probe was parked. Their bytes are not
          // ours to revert — this is the whole reason the undo is conditional.
          outcome.peerTouched.push(p);
          outcome.unrestorable.push({ path: p, reason: 'peer-wrote-during-probe' });
          onUnrestorable({ path: p, reason: 'peer-wrote-during-probe' });
        }
      } catch (e) {
        outcome.unrestorable.push({ path: p, reason: 'write-failed', error: e });
        onUnrestorable({ path: p, reason: 'write-failed', error: e });
      }
    }
  }
  return outcome;
}

/** One path, for the common case. Same contract, no array handling at the call site. */
export function withCompareAndSwapRestore(absFile, mutate, run, opts = {}) {
  return withCasRestore(absFile, mutate, run, opts);
}

/**
 * A probe that edits a real BUILD INPUT, including the artifact a concurrent
 * build may have rebuilt from it.
 *
 * This is a hazard the plain CAS restore does not cover, and it was found by
 * measurement rather than by reasoning. `check-public-freshness`'s 3a probe
 * appends a marker line to `src/vendor/leaflet/LICENSE` to prove the gate reports
 * DIVERGED. A `vite build` that lands inside the probe window re-mirrors that
 * file, so the EDIT IS COPIED INTO BUILD OUTPUT: the served copy ends up holding
 * the probe's byte. Undoing only the input then leaves the pair byte-identical
 * AND poisoned — and the gate, quite correctly, reports no drift, because the
 * two halves match. Every later assertion about drift fails against a tree nobody
 * edited, and the damage is invisible in `git status` because `public/` is
 * untracked. It had already been committed once before this was found.
 *
 * The rule: the artifact is ours to undo only while it carries our marker. That
 * is what makes the undo safe in both directions —
 *
 *   artifact contains the marker  → a build propagated our edit → restore it
 *   artifact changed, no marker   → not ours → leave it, and say so
 *
 * @param {object} spec
 * @param {string} spec.input    absolute path of the source being edited
 * @param {string} spec.output   absolute path of the served artifact it produces
 * @param {string|Buffer} spec.marker  the bytes this probe introduces, so the
 *   artifact can be recognised as carrying our edit
 */
export async function withBuildInputProbe(spec, mutateInput, run, opts = {}) {
  const onReport = opts.onReport || (() => {});
  const { input, output, marker } = spec;
  const needle = Buffer.isBuffer(marker) ? marker : Buffer.from(String(marker), 'utf8');

  const outputBefore = (() => {
    try { return fs.readFileSync(output); } catch (_) { return null; }
  })();

  const outcome = await withCasRestore([input], (paths) => mutateInput(paths[0]), run, {
    onUnrestorable: (i) => onReport({ path: i.path, reason: i.reason, side: 'input' }),
  });

  // Now the half nobody remembers: the artifact.
  let outputAfter = null;
  try { outputAfter = fs.readFileSync(output); } catch (_) { outputAfter = null; }
  outcome.output = { restored: false, peerTouched: false, reason: null };
  if (outputBefore === null || outputAfter === null) {
    if (outputBefore !== null && outputAfter === null) {
      // A build does not delete artifacts mid-run; something else did. Leave it.
      outcome.output.peerTouched = true;
      outcome.output.reason = 'vanished';
      onReport({ path: output, reason: 'vanished', side: 'output' });
    }
  } else if (outputAfter.equals(outputBefore)) {
    // Untouched — the normal case when no build ran inside the window.
  } else if (outputAfter.includes(needle)) {
    // A build copied our edit into the artifact. Undo it: the artifact is
    // carrying a byte no user and no source ever had.
    fs.writeFileSync(output, outputBefore);
    outcome.output.restored = true;
    onReport({
      path: output,
      reason: 'a build re-emitted the probe edit from ' + input,
      side: 'output',
      undone: true,
    });
  } else {
    // The artifact changed and it is not ours. Leave it exactly as it is: a
    // build or a peer wrote it, and the next build settles it.
    outcome.output.peerTouched = true;
    outcome.output.reason = 'peer-wrote-during-probe';
    onReport({ path: output, reason: 'peer-wrote-during-probe', side: 'output' });
  }
  return outcome;
}


/**
 * Ask a question about a tree that someone else may be rebuilding.
 *
 * Three steps, and the first one is the one that was missing. A build that is
 * ALREADY RUNNING when the observation starts — it created its output file
 * before the first fingerprint and has not written again yet — looks perfectly
 * stable for the length of a short assertion, and its half-emitted tree then
 * answers the question with something that was never true. So the window opens
 * with a SETTLE phase: fingerprint, wait, fingerprint again, and do not proceed
 * while the two disagree. `settleMs` is 0 for a caller that only cares about
 * change across its own work.
 *
 * Then `fn` runs, and the directory is fingerprinted again. If it moved, the
 * answer describes a tree that no longer exists, so it is retried once. If it is
 * STILL moving, the caller is told `moved: true` and is expected to REPORT the
 * observation and skip the assertion — because "a build is running right now" is
 * a fact about the machine, not a verdict on the code.
 *
 * `attempts` defaults to 2: one retry is enough to ride out an ordinary
 * rebuild, and a suite that spins here is a suite that has stopped testing.
 */
export async function withStableObservation(absDir, fn, opts = {}) {
  const attempts = opts.attempts ?? 2;
  const delayMs = opts.delayMs ?? 50;
  const settleMs = opts.settleMs ?? 40;
  // Settle: refuse to start while the tree is still being written.
  let quiescent = fingerprintDir(absDir);
  if (settleMs > 0) {
    await sleep(settleMs);
    const again = fingerprintDir(absDir);
    if (again !== quiescent) {
      // A build is in flight. Report rather than measure: the attempt budget
      // below would otherwise be spent re-running `fn` against a tree that is
      // still moving, which is exactly the noise this exists to avoid.
      return { value: undefined, moved: true, attempts: 0, unsettled: true };
    }
    quiescent = again;
  }
  let before = quiescent;
  let value;
  for (let i = 0; i < attempts; i++) {
    value = await fn();
    const after = fingerprintDir(absDir);
    if (before === after) return { value, moved: false, attempts: i + 1 };
    before = after;
    if (i + 1 < attempts) await sleep(delayMs);
  }
  return { value, moved: true, attempts };
}

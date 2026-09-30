#!/usr/bin/env node
/**
 * scripts/build-stamp.mjs — WHICH BUILD IS THIS TAB?
 * ============================================================================
 *
 * THE INCIDENT THIS EXISTS FOR
 *
 * A user reported the Category Distribution card still blinking and still
 * reading `0g` on every row, and pasted the DOM. The current sources provably
 * cannot produce that DOM: the weight seam cannot return 0 for a classified
 * item, and the no-rebuild path means the card node is never recreated. The
 * tab was running **modules that had already evaluated** — an ES module is
 * never re-fetched in an open page, so a tab open across a build keeps the
 * code it started with, forever, and a reload is the only thing that changes
 * it. Diagnosing that cost two full measurement rounds and a wrong
 * hypothesis, because **nothing in the running app could say which build it
 * was**. "Are you on the latest build?" was unanswerable from the tab.
 *
 * So: the build states its own identity, once, in the document, and the boot
 * log prints it.
 *
 * WHAT THE ID IS
 *
 * A content hash over **every source the build actually serves**, taken from
 * the repo's own source→served pair inventory (`public-freshness-map.mjs`'s
 * `buildPairs()` — the same 475 pairs `check:public-freshness` verifies). That
 * choice is the whole design:
 *
 *   - It changes iff a SERVED artifact's source changes. That is precisely the
 *     question a stale tab raises, and it is answered by content, not by the
 *     clock or by `git status` — an mtime rule fires on every `git checkout`
 *     and a commit id is worse than useless here, since the commit does not
 *     change while a tab keeps running the previous build.
 *   - It does NOT change when a file that never ships is edited (a test, a
 *     plugin behind a disabled flag). A stamp that moved for irrelevant edits
 *     would train people to ignore it, which is how a stamp dies.
 *
 * Sources are read at `buildStart`, before the output is written, so the id
 * describes the build being produced rather than the previous one.
 *
 * THE GIT COMMIT IS A LABEL, NOT THE ID
 *
 * It is included because a person reading a support report wants a commit to
 * look up. It is read straight off `.git/HEAD` (and `packed-refs`) rather than
 * by shelling out: no subprocess, no PATH dependency — on this machine `git`
 * is not even on the default PATH — and a build must never fail because a
 * version-control binary is missing. A missing or unreadable HEAD yields
 * `null`, never a throw.
 *
 * FAILURE IS DEGRADED, NEVER FATAL
 *
 * Every entry point here is wrapped by its caller and returns a stamp with
 * `id: null` when it cannot compute one. A build that cannot hash its inputs
 * must still produce a build; a document that cannot name its build must still
 * boot. The absence is REPORTED, not hidden: `__buildReport()` distinguishes
 * "no stamp" from "stamped", because the ambiguity is the whole problem.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildPairs, hashFile } from './public-freshness-map.mjs';

// `fileURLToPath`, never `new URL(import.meta.url).pathname`: this checkout
// lives under a path with a SPACE in it, and the URL form returns it
// percent-encoded (`UL%20Trip%20Planner`), so ROOT would point at a directory
// that does not exist and every hash would read as `missing` — a stamp that
// looks computed and is quietly meaningless. `public-freshness-map.mjs` uses
// the same call for the same reason.
const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '..');

/** Short enough to read aloud in a bug report, long enough not to collide. */
const ID_LEN = 12;

/**
 * The identity of the served output: one hash over every declared source, with
 * its PATH in the digest so that adding, removing or renaming a source moves
 * the id even when no byte of content changed (the input SET is part of the
 * identity — the same reasoning `fingerprintOf` already documents for the
 * freshness manifest).
 *
 * Pairs are sorted before hashing so the digest is independent of the order
 * `buildPairs()` happens to walk the tree in.
 *
 * An EMPTY inventory is `null`, never a hash: `sha256('')` is a real, stable,
 * perfectly confident-looking digest of nothing at all, and a stamp built from
 * it would report the same id for every build that failed to enumerate its
 * sources. Absent is the honest answer; `e3b0c442` is the lie.
 *
 * `hash` is injectable so the sensitivity/specificity contract can be measured
 * against a synthetic inventory. That is not a testing convenience: proving
 * "a change to a served source moves the id" the obvious way means EDITING a
 * real source file mid-suite, which is a race with every other suite and with
 * the mirror sync — it passed here purely on timing, and a test that mutates
 * the tree is a test that will one day leave the tree modified.
 */
function computeBuildId(pairs, { hash = hashFile } = {}) {
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const lines = [];
  for (const pair of pairs) {
    const inputs = pair.inputs && pair.inputs.length
      ? pair.inputs
      : (pair.source ? [pair.source] : []);
    for (const rel of Array.from(new Set(inputs)).sort()) {
      const h = hash(rel);
      // A source that cannot be read is a MISSING input, not a silent skip:
      // it is digested as `path:missing` so the id still moves, and so the
      // stamp never claims a completeness the build does not have.
      lines.push(rel + ':' + (h == null ? 'missing' : h));
    }
  }
  lines.sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, ID_LEN);
}

/**
 * The commit, read off disk. Resolves `ref: refs/heads/x` through
 * `refs/heads/x`, then through `packed-refs`. Deliberately not `git rev-parse`:
 * no subprocess, no PATH, and no chance of a build failing on a machine whose
 * git lives somewhere unusual.
 */
function readGitCommit(root) {
  try {
    const gitDir = path.join(root, '.git');
    let head;
    try {
      head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    } catch (_) {
      return null; // no .git here (a CI export, a tarball) — not an error
    }
    if (head.startsWith('ref: ')) {
      const ref = head.slice(5).trim();
      try {
        return fs.readFileSync(path.join(gitDir, ref), 'utf8').trim().slice(0, 12) || null;
      } catch (_) { /* fall through to packed-refs */ }
      try {
        const packed = fs.readFileSync(path.join(gitDir, 'packed-refs'), 'utf8');
        for (const line of packed.split('\n')) {
          if (!line || line.startsWith('#') || line.startsWith('^')) continue;
          const at = line.indexOf(' ');
          if (at === -1) continue;
          if (line.slice(at + 1).trim() === ref) return line.slice(0, at).trim().slice(0, 12);
        }
      } catch (_) { /* no packed-refs */ }
      return null;
    }
    // A detached HEAD holds the commit directly.
    return /^[0-9a-f]{7,40}$/i.test(head) ? head.slice(0, 12) : null;
  } catch (_) {
    return null;
  }
}

/**
 * The whole stamp. `mode` is the app mode the build ran in, so a report can
 * tell a development render (which carries no stamp) from a production bundle
 * without guessing from the URL or the port.
 *
 * `gitRoot` is named for what it does. The id ALWAYS describes the repository
 * this script lives in — the pair inventory is resolved against the module's
 * own root and cannot be retargeted — so the only directory a caller can
 * choose is the one the commit LABEL is read from. It used to be called
 * `root`, which quietly implied the id followed it; a parameter that does not
 * do what its name says is worse than no parameter, because the next caller
 * trusts it.
 */
export function computeBuildStamp({ gitRoot = ROOT, mode = 'production' } = {}) {
  let id = null;
  let sources = 0;
  try {
    const pairs = buildPairs();
    sources = pairs.length;
    id = computeBuildId(pairs);
  } catch (_) {
    id = null; // degraded, never fatal — see the header
  }
  return {
    id,
    short: id ? id.slice(0, 7) : null,
    commit: readGitCommit(gitRoot),
    mode,
    sources,
  };
}

/**
 * `</` is escaped so a value can never close the script element early, and the
 * whole payload is `JSON.stringify`'d rather than concatenated by hand: this
 * string is injected into every HTML bundle, and a hand-rolled object literal
 * is exactly the place a stray quote becomes a page that will not parse.
 */
export function buildStampScript(stamp) {
  const json = JSON.stringify(stamp || { id: null })
    .replace(/<\//g, '<\\/');
  return '<script>window.__BUILD_STAMP=' + json + ';</script>';
}

/** The same stamp as a `<meta>` tag, so it is readable from the served HTML
 *  without executing anything (curl, a header inspector, a support paste). */
export function buildStampMeta(stamp) {
  if (!stamp || !stamp.id) return '';
  return '<meta name="td-build" content="'
    + String(stamp.id).replace(/[<>"']/g, '')
    + '">';
}

// ── CLI: `node scripts/build-stamp.mjs` prints the current stamp. ──────────
// Deliberately dependency-free so it can be pasted into a terminal on a
// machine mid-incident, where the question is "what WOULD a build stamp say
// right now?" — which is how you check a tab's stamp against the tree.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(SELF)) {
  const stamp = computeBuildStamp({ mode: process.argv[2] || 'production' });
  console.log(JSON.stringify(stamp, null, 2));
}

export { computeBuildId, readGitCommit, ID_LEN };

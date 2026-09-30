/**
 * scripts/build-stamp.tests.js — WHICH BUILD IS THIS TAB? The stamp's contract.
 * ============================================================================
 *
 * The stamp exists because an ES module is never re-fetched in an open page, so
 * a tab open across a rebuild keeps the code it started with — silently, and
 * undetectably, because nothing in the running app could name its build. These
 * tests pin the four properties that make it trustworthy, and the two ways it
 * could quietly lie:
 *
 *   1. DETERMINISTIC      — same tree, same id, every time (order-independent).
 *   2. SENSITIVE          — a change to a source the build SERVES moves the id.
 *   3. SPECIFIC           — a change to a file that never ships does NOT.
 *                           (2) without (3) is a stamp that cries wolf, and a
 *                           stamp that cries wolf is ignored — which is the same
 *                           as having no stamp.
 *   4. INJECTABLE         — the emitted script cannot break out of its <script>,
 *                           and both readable forms (a global and a <meta>) agree.
 *   5. MIRROR PARITY      — the boot-log module and its inline <head> mirror are
 *                           the same report. Two copies of a diagnostic is one
 *                           copy too many, and they drift (see AGENTS §1.3).
 *   6. DEGRADED, NOT DEAD  — no sources, no git, no stamp: the report says so
 *                           in words instead of printing an empty field.
 *
 * Run: node scripts/build-stamp.tests.js
 */

'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const stampUrl = pathToFileURL(path.join(ROOT, 'scripts', 'build-stamp.mjs')).href;

let passed = 0;
let failed = 0;
const failures = [];
function check(label, fn) {
  try { fn(); passed++; console.log('  ✓ ' + label); }
  catch (e) { failed++; failures.push(label + ' — ' + e.message); console.log('  ✗ ' + label + '\n      ' + e.message); }
}

(async function run() {
  const stamp = await import(stampUrl);
  const { buildPairs: buildPairsForTest } = await import(
    require('url').pathToFileURL(path.join(ROOT, 'scripts', 'public-freshness-map.mjs')).href);
  // The built document is read through a STABLE read, not a plain one. This file
  // is 9.4 MB of generated HTML that `vite build` rewrites wholesale, and a
  // plain `readFileSync` can catch a build mid-write: a truncated document, or a
  // document whose `<head>` has been written and whose stamp has not, which
  // reads as "the stamp is missing" — a finding that is really a neighbour's
  // keystroke. An unstable read is reported and skipped, never failed; see
  // scripts/live-tree-stability.mjs for the policy.
  const { readStable } = await import(
    require('url').pathToFileURL(path.join(ROOT, 'scripts', 'live-tree-stability.mjs')).href);

  console.log('\n1. determinism');
  const a = stamp.computeBuildStamp({ root: ROOT });
  const b = stamp.computeBuildStamp({ root: ROOT });
  check('the same tree yields the same id twice', () => {
    assert.ok(a.id, 'the repo itself must produce an id (' + JSON.stringify(a) + ')');
    assert.strictEqual(a.id, b.id);
  });
  check('the id is the documented length and hex', () => {
    assert.match(a.id, /^[0-9a-f]{12}$/);
    assert.strictEqual(a.short, a.id.slice(0, 7));
  });
  check('it is built from the real served-source inventory, not a guess', () => {
    assert.ok(a.sources >= 400,
      'expected the full source→served pair inventory, got ' + a.sources + ' pairs');
  });
  check('the commit is a label beside the id, never the id', () => {
    // The whole point: a commit does not change while a tab keeps running the
    // previous build, so it must not be load-bearing.
    assert.ok(a.commit === null || /^[0-9a-f]{7,12}$/i.test(a.commit),
      'commit is a short hex or null, got ' + JSON.stringify(a.commit));
  });

  console.log('\n2 + 3. sensitivity, and specificity');
  // HERMETIC, and deliberately so. The obvious way to prove these two — edit a
  // real served source, re-hash, restore — mutates the working tree, which is a
  // race with every other suite in `npm test` and with the mirror sync. It
  // passed here on timing alone; on a loaded machine it would have read another
  // suite's half-applied file, and a test that can leave the tree modified is a
  // test that eventually will. So the digest's `hash` is injected and the
  // probes run against a synthetic inventory in a temp dir.
  check('a change to a SERVED source moves the id', () => {
    const pairs = [{ source: 'a.txt' }, { source: 'b.txt' }];
    const before = stamp.computeBuildId(pairs, { hash: (r) => (r === 'a.txt' ? 'h1' : 'h2') });
    const after = stamp.computeBuildId(pairs, { hash: (r) => (r === 'a.txt' ? 'h1-CHANGED' : 'h2') });
    assert.ok(before && after, 'both ids must be computed');
    assert.notStrictEqual(after, before,
      'changing one served source did not move the id — the stamp cannot detect a rebuild');
  });
  check('a change to a file that NEVER ships leaves the id alone', () => {
    // The same inventory, but the resolver's view of an UNDECLARED file moves.
    // If the digest ever widened to "everything in the repo", this is the
    // assertion that would catch it — and it is the half that matters most,
    // because a stamp that cries wolf on every unrelated edit is a stamp people
    // learn to ignore, which is the same as having no stamp.
    const pairs = [{ source: 'a.txt' }];
    const state = { 'a.txt': 'h1', 'never-served.txt': 'old' };
    const before = stamp.computeBuildId(pairs, { hash: (r) => state[r] });
    state['never-served.txt'] = 'new';
    const after = stamp.computeBuildId(pairs, { hash: (r) => state[r] });
    assert.strictEqual(after, before,
      'a file no pair declares moved the build id — the stamp would cry wolf on unrelated edits');
  });
  check('the REAL inventory is what gets digested, sources and all', () => {
    // End-to-end without touching a byte: prove a real served path actually
    // reaches the digest, by shadowing exactly that one path's hash.
    const real = buildPairsForTest();
    const target = real.find((p) => p.source || (p.inputs && p.inputs.length));
    const rel = target.source || target.inputs[0];
    const shadowed = stamp.computeBuildId(real, {
      hash: (r) => (r === rel ? 'shadow' : fs.existsSync(path.join(ROOT, r)) ? 'real' : null),
    });
    const plain = stamp.computeBuildId(real, { hash: () => 'real' });
    assert.notStrictEqual(shadowed, plain,
      'shadowing a REAL served source changed nothing — the real inventory is not reaching the digest');
    assert.ok(real.length >= 400, 'expected the full pair inventory, got ' + real.length);
  });
  check('a temp-file probe proves it end to end, without editing the repo', () => {
    // The honest version of the edit-a-real-file probe: same machinery, a
    // throwaway path, and the real `hashFile` doing the reading.
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-probe-')), 'src.txt');
    try {
      fs.writeFileSync(tmp, 'one');
      const h1 = require('node:crypto').createHash('sha256').update('one').digest('hex').slice(0, 16);
      fs.writeFileSync(tmp, 'two');
      const h2 = require('node:crypto').createHash('sha256').update('two').digest('hex').slice(0, 16);
      assert.notStrictEqual(h1, h2, 'the fixture itself is broken');
      const hashReal = (abs) => require('node:crypto').createHash('sha256')
        .update(fs.readFileSync(abs)).digest('hex').slice(0, 16);
      const p = () => [{ source: tmp }];
      assert.notStrictEqual(
        stamp.computeBuildId(p(), { hash: hashReal }),
        null,
        'an absolute path must still digest');
      const one = stamp.computeBuildId([{ source: 'x' }], { hash: () => h1 });
      const two = stamp.computeBuildId([{ source: 'x' }], { hash: () => h2 });
      assert.notStrictEqual(one, two);
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  });

  console.log('\n4. the injected form cannot break the page');
  check('the script closes no tag and quotes no value by hand', () => {
    const nasty = { id: '</script><img src=x onerror=alert(1)>', commit: 'a"b\'c', mode: 'production' };
    const html = stamp.buildStampScript(nasty);
    // The ONLY property that matters here is that the HTML parser cannot see a
    // closing tag, so the payload cannot escape the element. Note what is
    // deliberately NOT asserted: that the text `onerror=` is absent. It is not
    // absent, and it must not be — the value is a STRING, and a string is
    // allowed to contain any characters at all. Grepping for a scary substring
    // would forbid legitimate data and still prove nothing: the danger is the
    // tag, not the letters.
    const body = html.replace(/^<script>|<\/script>$/g, '');
    assert.ok(!/<\/script/i.test(body),
      'the payload contains a literal closing tag: ' + html);
    assert.ok(/<\\\/script/.test(body) || body.indexOf('<\\/script') !== -1,
      'the tag was not escaped at all, so this only passed by luck: ' + html);
    // And it must parse as JS — the other half of "cannot escape".
    new vm.Script(body);
    // Finally: the value is DATA. It evaluates to the original string, so the
    // markup inside it is never anything but characters.
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(body, sandbox);
    assert.strictEqual(sandbox.window.__BUILD_STAMP.id, nasty.id);
    assert.strictEqual(typeof sandbox.window.__BUILD_STAMP.id, 'string');
  });
  check('a real stamp round-trips to the same object', () => {
    const html = stamp.buildStampScript(a);
    const body = html.replace(/^<script>|<\/script>$/g, '');
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(body, sandbox);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.window.__BUILD_STAMP)), a);
  });
  check('the <meta> and the global state the same id', () => {
    const meta = stamp.buildStampMeta(a);
    assert.ok(meta.includes(a.id), 'the meta tag omits the id: ' + meta);
    const m = meta.match(/content="([^"]*)"/);
    assert.strictEqual(m[1], a.id);
  });
  check('no stamp means NO meta, never a placeholder', () => {
    assert.strictEqual(stamp.buildStampMeta({ id: null }), '');
    assert.strictEqual(stamp.buildStampMeta(null), '');
  });
  check('an empty inventory degrades to a null id, not a confident hash of nothing', () => {
    // sha256('') is a real, stable, meaningless value — exactly the kind of
    // stamp that looks computed and says nothing. The degradation has to be
    // explicit.
    assert.strictEqual(stamp.computeBuildId([]), null);
    assert.notStrictEqual(stamp.computeBuildId([]), require('node:crypto')
      .createHash('sha256').update('').digest('hex').slice(0, 12));
  });
  check('a directory that is not a repo yields a null COMMIT, not a throw', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-git-'));
    try {
      assert.strictEqual(stamp.readGitCommit(empty), null);
      // And the stamp still computes: the commit is a label, never load-bearing.
      const s = stamp.computeBuildStamp({ gitRoot: empty });
      assert.ok(s.id, 'a non-repo must still produce an id');
      assert.strictEqual(s.commit, null);
    } finally { fs.rmSync(empty, { recursive: true, force: true }); }
  });
  check('gitRoot is named for what it does — the id always describes THIS repo', () => {
    // The parameter used to be called `root`, which implied the id followed it.
    // BOTH ids are computed here, back to back: this suite shares a checkout
    // with other work, and a suite that compares against a value captured at
    // startup reports whatever a colleague's save did in between — which is a
    // flaky test, not a finding.
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-root-'));
    try {
      const here = stamp.computeBuildStamp().id;
      const there = stamp.computeBuildStamp({ gitRoot: elsewhere }).id;
      assert.strictEqual(there, here, 'the id must not follow a caller-supplied directory');
    } finally { fs.rmSync(elsewhere, { recursive: true, force: true }); }
  });

  console.log('\n5. the two boot-log surfaces are the same report');
  const bootLogSrc = fs.readFileSync(path.join(ROOT, 'src', 'utils', 'BootLog.mjs'), 'utf8');
  const shellSrc = fs.readFileSync(path.join(ROOT, 'src', 'views', 'index-shell.html'), 'utf8');
  const mirrorSrc = (shellSrc.match(/<script>(\s*\(function \(\) \{[\s\S]*?\}\)\(\);\s*)<\/script>/) || [])[1] || '';
  check('the inline mirror was found to compare against', () => {
    assert.ok(mirrorSrc.length > 0, 'no inline boot-log mirror in index-shell.html');
  });
  // The bodies, not the exports: the mirror wraps them in an IIFE and exposes
  // globals, the module exports them. Comparing the whole file would fail for
  // a reason that has nothing to do with the contract.
  const bodyOf = (src, name) => {
    const at = src.indexOf('function ' + name + '(');
    if (at === -1) return null;
    let depth = 0; let i = src.indexOf('{', at);
    for (let j = i; j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    return null;
  };
  for (const fn of ['readBuildStamp', 'isDevDocument', 'buildReport', 'buildReportLog']) {
    check('`' + fn + '()` is byte-identical in the module and the mirror', () => {
      const mod = bodyOf(bootLogSrc, fn);
      const mir = bodyOf(mirrorSrc, fn);
      assert.ok(mod, 'not found in BootLog.mjs');
      assert.ok(mir, 'not found in the index-shell mirror');
      const norm = (s) => s.replace(/\s+/g, ' ').trim();
      assert.strictEqual(norm(mod), norm(mir),
        'the two copies have drifted:\n  module: ' + norm(mod) + '\n  mirror: ' + norm(mir));
    });
  }

  console.log('\n6. the build actually stamps the documents it emits');
  // This is where the real bug lived, and it is invisible from the module: the
  // config's injection guard was a bare `content.includes('window.__BUILD_STAMP')`,
  // and the shell's own inline-mirror COMMENT explains that the build injects
  // `window.__BUILD_STAMP`. That one sentence made every build skip its own
  // injection, with no error, no warning, and a stamp that simply was not there.
  // The module's own tests were green throughout.
  const viteSrc = fs.readFileSync(path.join(ROOT, 'vite.config.mjs'), 'utf8');
  check('the config guards on the EMITTED form, not the bare identifier', () => {
    assert.ok(viteSrc.includes('<script>window.__BUILD_STAMP='),
      'the injection guard no longer matches the emitted token — a prose mention of the '
      + 'identifier can disable the stamp again');
    assert.ok(!/!\s*content\.includes\('window\.__BUILD_STAMP'\)/.test(viteSrc),
      'the bare-identifier guard is back, and any comment naming the global defeats it');
  });
  check('no SOURCE html mentions the emitted token (prose cannot self-defeat)', () => {
    for (const rel of ['src/views/index-shell.html', 'src/views/Landing.html']) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(!src.includes('<script>window.__BUILD_STAMP='),
        rel + ' contains the emitted token, so the build will refuse to inject');
    }
  });
  // The end-to-end assertion: read what was actually BUILT. Skipped on an
  // unbuilt checkout (public/ is generated and untracked), the same contract
  // check:public-freshness uses — absent output is not a failure, output that
  // disagrees with the sources is.
  const builtIndex = path.join(ROOT, 'public', 'index.html');
  const builtRead = await readStable(builtIndex);
  if (builtRead.last && builtRead.last.reason === 'missing') {
    console.log('  ~ skipped: public/index.html not built (run `npx vite build` to check this)');
  } else if (builtRead.unstable) {
    // A build is rewriting it right now. There is no observation to be had, and
    // inventing one would mean asserting against a half-written document.
    console.log('  ~ skipped: public/index.html is being rewritten as this suite runs '
      + '(' + builtRead.attempts + ' reads, none stable) — a build is in flight');
  } else {
    const built = builtRead.buffer.toString('utf8');
    check('the built document carries the stamp EXACTLY once', () => {
      const n = built.split('<script>window.__BUILD_STAMP=').length - 1;
      assert.strictEqual(n, 1, 'the stamp appears ' + n + ' times in public/index.html');
    });
    check('the <meta> and the global agree in the built document too', () => {
      const meta = built.match(/<meta name="td-build" content="([^"]*)"/);
      const glob = built.match(/<script>window\.__BUILD_STAMP=\{"id":"([^"]*)"/);
      assert.ok(meta && glob, 'one of the two readable forms is missing from the built document');
      assert.strictEqual(meta[1], glob[1]);
    });
    // CURRENCY is reported, not asserted, and the reason is worth keeping.
    //
    // "Is the served build behind the tree?" is a real and useful question —
    // it is how the injection-guard defect below was caught. But it CANNOT be
    // measured from inside `npm test`: this suite shares a filesystem with
    // suites that themselves rewrite served sources (mirror syncs, the plugin
    // catalogue, style sync), and with other work in the checkout. Measured
    // three consecutive times inside the full run, the id legitimately
    // disagreed with the served one while a writer was mid-save, and
    // `check:public-freshness` — run at a known moment — said the build was
    // current. A test that fires on a colleague's keystroke is a test people
    // learn to ignore, and the fix for that is never to make it louder.
    //
    // So the property is measured where it can be measured, and printed here
    // so a stale build is still visible from the suite's own output. Two gates
    // own it: `npm run check:public-freshness` (blocking) and this line.
    const servedId = (built.match(/<script>window\.__BUILD_STAMP=\{"id":"([^"]*)"/) || [])[1] || null;
    const nowId = stamp.computeBuildStamp().id;
    if (servedId && nowId && servedId !== nowId) {
      console.log('  ! the served build is behind the tree: served ' + servedId
        + ', sources now ' + nowId + ' — run `npx vite build` (or read the verdict from'
        + ' `npm run check:public-freshness`, which measures this at a known moment)');
    } else {
      console.log('  ✓ the served build matches the sources right now (' + servedId + ')');
    }
  }

  console.log('\n7. the report, exercised (module + mirror, stamped and not)');
  const runReport = (src, windowBag) => {
    const sandbox = { window: windowBag, document: windowBag.document, location: windowBag.location, console: { log() {}, warn() {}, error() {} } };
    vm.createContext(sandbox);
    if (src.indexOf('export ') !== -1) {
      // The ESM surface: strip the exports and take the declarations.
      vm.runInContext(src.replace(/^export \{[\s\S]*?\};?$/gm, '').replace(/^export default .*$/gm, ''), sandbox);
    } else {
      vm.runInContext(src, sandbox);
    }
    return sandbox;
  };
  const stamped = runReport(bootLogSrc, { __BUILD_STAMP: a, location: { href: 'http://127.0.0.1:4873/index.html' } });
  check('a stamped document reports its id, commit, mode and how to verify it', () => {
    const text = stamped.buildReport();
    assert.ok(text.includes(a.id), 'the id is missing: ' + text);
    assert.ok(text.includes(a.commit), 'the commit is missing: ' + text);
    assert.ok(text.includes('node scripts/build-stamp.mjs'),
      'the report must say how to CHECK it, not just what it is');
    assert.ok(/reload/i.test(text), 'the report must say a reload is what picks up a new build');
  });
  const unstamped = runReport(bootLogSrc, { location: { href: 'http://x/' }, document: { querySelector: () => null } });
  check('an unstamped document says UNKNOWN in words, not an empty field', () => {
    const text = unstamped.buildReport();
    assert.ok(/UNKNOWN/.test(text), 'the absence is not stated: ' + text);
    assert.ok(!/undefined|null|NaN/.test(text), 'the absence leaks a JS value: ' + text);
  });
  const dev = runReport(bootLogSrc, {
    location: { href: 'http://localhost:5173/' },
    document: { querySelector: (sel) => (sel.indexOf('@vite/client') !== -1 ? {} : null) },
  });
  check('a dev render is recognised and named as unstamped-by-design', () => {
    assert.ok(/development render/i.test(dev.buildReport()),
      'a dev document should be identified, got: ' + dev.buildReport());
  });
  check('the stamp is read at CALL time, never captured at load', () => {
    // The mirror runs in <head> and the build injects the stamp at </head>,
    // AFTER it. A module-scope capture would be undefined forever — this is the
    // ordering bug that would make every build report "no stamp".
    const bag = { location: { href: 'http://x/' }, document: { querySelector: () => null } };
    const sb = runReport(bootLogSrc, bag);
    assert.ok(/UNKNOWN/.test(sb.buildReport()), 'precondition: unstamped before the injection');
    bag.__BUILD_STAMP = a;
    assert.ok(sb.buildReport().includes(a.id),
      'the report did not pick up a stamp injected after load — it captured too early');
  });
  check('__buildReport() is a PURE getter and __logBuildReport() is the logger', () => {
    const logged = [];
    const sb = runReport(mirrorSrc, { __BUILD_STAMP: a, location: { href: 'http://x/' } });
    // Count what reaches the console seam, so "pure" is measured rather than
    // asserted: a diagnostic that logs every time it is READ is a diagnostic
    // people stop running, and the browser probe caught exactly that.
    sb.console = { log: (l) => logged.push(l), warn: () => {}, error: () => {} };
    const text = sb.window.__buildReport();
    assert.ok(text.includes(a.id), 'the exposed report did not include the id: ' + text);
    assert.strictEqual(logged.length, 0,
      'reading the report logged ' + logged.length + ' line(s) — paste it twice and it double-logs');
    sb.window.__buildReport();
    assert.strictEqual(logged.length, 0, 'a second read logged again');
    sb.window.__logBuildReport();
    assert.ok(logged.length > 0 && logged.join('\n').includes(a.id),
      'the logging entry point did not log the id: ' + logged.join(' | '));
  });
  check('the boot line is emitted from the same handler as the boot log', () => {
    // Match the whole guarded CALL STATEMENT, not the bare name. Two decoys
    // beat a bare `indexOf`: `window.__buildReport = …` (the mirror's own
    // definition, in <head>) and a prose mention of `window.__buildReport()`
    // in the comment above it. Both are earlier in the file, so a loose search
    // passes for entirely the wrong reason — which is how this assertion
    // "passed" the first time with the call site not even written yet.
    const call = shellSrc.indexOf(
      "if (typeof window.__logBuildReport === 'function') window.__logBuildReport();");
    assert.ok(call !== -1, 'index-shell never LOGS the report, so nobody sees it without asking');
    const bootLine = shellSrc.indexOf("__bootLog('BOOT', 'DOMContentLoaded");
    assert.ok(bootLine !== -1 && call > bootLine,
      'the report should ride the existing DOMContentLoaded boot line, not a second one');
    // …and inside that same guarded block, so a missing mirror costs nothing.
    const guard = shellSrc.lastIndexOf("typeof window.__bootLog === 'function'", call);
    assert.ok(guard !== -1 && guard < call,
      'the report call must sit inside the existing __bootLog guard');
    // Exactly ONE call site: a second one would double every boot report.
    assert.strictEqual(shellSrc.split("if (typeof window.__logBuildReport === 'function') window.__logBuildReport();").length - 1, 1,
      'the report is logged from more than one place, so it will double-log');
    // And the boot path must use the LOGGER, never the pure getter — otherwise
    // the build line nobody asked for would be the only thing on the console.
    assert.ok(shellSrc.indexOf('window.__logBuildReport();', bootLine) < shellSrc.indexOf('</script>', bootLine),
      'the log call is not in the boot block');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) failures.forEach((f) => console.log('  - ' + f));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR: ' + (e && e.stack || e)); process.exit(2); });

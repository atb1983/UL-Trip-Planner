/**
 * lastApiResult.tests.js — the ONE owner of window.lastApiResult.
 *
 * WHY THIS EXISTS. `window.lastApiResult` was the app's most-read split global
 * (32 readers) and one of the six with the most writers (6 files), with no
 * stated invariant: it meant "the current result", "null when there is none",
 * and "an empty object one widget made so it could read a field" — sometimes in
 * the same file, ten lines apart.
 *
 * These tests cover the store's contract AND pin that the six former writers
 * actually route through it. A silent seventh writer is the failure mode this
 * file exists to end, so the source assertions matter as much as the unit tests.
 *
 * Run: node src/stores/lastApiResult.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

// ─── SimpleTester (the repo's in-house, no-dependency pattern) ──────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const SRC_PATH = path.join(__dirname, 'lastApiResult.mjs');
const SRC = fs.readFileSync(SRC_PATH, 'utf8');
const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** The six files that used to publish `window.lastApiResult` themselves. */
const FORMER_WRITERS = [
  'src/controllers/DashboardController.html',
  'src/services/HydrationService.mjs',
  'src/views/DashboardView.mjs',
  'src/views/JournalView.html',
  'src/views/ActiveTripView.mjs',
  'src/views/widgets/GearPackCore.mjs',
];

/**
 * Five of the six now PUBLISH through the seam. JournalView is the odd one:
 * its only write was a preinit guard (`if (typeof window.lastApiResult ===
 * 'undefined') window.lastApiResult = null;`) that existed because the property
 * did not exist yet. It now does — GlobalCore declares it and the store owns
 * it — so the guard was dead, and keeping even a defensive version would have
 * been an EVALUATION-TIME READ of a global the store owns, which is exactly the
 * include-order coupling audit:include-order exists to prevent. It is removed
 * rather than defended.
 */
const SEAM_CONSUMERS = FORMER_WRITERS.filter((f) => f !== 'src/views/JournalView.html');

/**
 * Line numbers at which `needle` is referenced while the file EVALUATES, i.e.
 * outside every function/arrow/method body.
 *
 * Deliberately the same approximation `scripts/audit-include-order.mjs` makes
 * (no JS parser is declared as a dependency): strings, comments and brace
 * nesting are tracked, and `function`, `=>` and a `name(…)` method head open a
 * deferred body. Capturing the seam INSIDE a function is correct and happens at
 * call time; only a capture at evaluation time is an include-order coupling.
 */
function capturedAtEvaluationTime(src, needle) {
  // An .html file is HTML with JS islands. Scanning the markup as JS corrupts
  // the brace stack (a '<' or a '<!--' comment shifts every frame), which made
  // this helper report 38 phantom evaluation-time hits in JournalView.html.
  // So: for .html, scan ONLY the bodies of <script> blocks.
  let text = src;
  if (/\.html$/i.test(SRC_PATH) || /<script/i.test(src.slice(0, 4000))) {
    text = (src.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) || [])
      .map((b) => b.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, ''))
      .join('\n');
  }
  const hits = [];
  const deferred = [false];
  const opensBody = (before) =>
    /(?:function\b[^{]*|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)\s*$/.test(before)
    || /(?:^|[;,{]\s*)(?:async\s+|static\s+|get\s+|set\s+|\*\s*)*[A-Za-z_$][\w$]*\s*\([^()]*\)\s*\{\s*$/.test(before);
  let i = 0;
  let line = 1;
  while (i < text.length) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (two === '//') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; continue; }
    if (two === '/*') { const e = text.indexOf('*/', i); i = e < 0 ? text.length : e + 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < text.length) { if (text[j] === '\\') { j += 2; continue; } if (text[j] === c) break; j++; }
      i = j + 1;
      continue;
    }
    if (c === '{') {
      deferred.push(opensBody(text.slice(Math.max(0, i - 200), i)) || deferred[deferred.length - 1]);
      i++; continue;
    }
    if (c === '}') { if (deferred.length > 1) deferred.pop(); i++; continue; }
    if (!deferred[deferred.length - 1] && text.startsWith(needle, i)) hits.push(line);
    if (c === '\n') line++;
    i++;
  }
  return hits;
}

/** Load the store as a real ES module, with an injected mirror target. */
async function load() {
  const mod = await import(pathToFileURL(SRC_PATH).href);
  return mod;
}

/** A fresh store over a plain object standing in for `window`. */
function withStore(mod, initial) {
  const target = {};
  const store = mod.createLastApiResult(
    ('initial' in arguments) || initial !== undefined ? { target, initial } : { target });
  return { target, store };
}

// ─── the contract ──────────────────────────────────────────────────────────

async function main() {
  const t = new SimpleTester();
  const mod = await load();

  await t.group('1. set() publishes, and the mirror is the same object', (g) => {
    const { target, store } = withStore(mod);
    const result = { totalList: ['a'], deployedAt: 123 };
    store.set(result);

    g.assert(store.get() === result, 'get() returns what was set');
    g.assert(target.lastApiResult === result, 'the legacy mirror holds it too');
    // Identity, not equality: DashboardController mutates `.deployedAt` AFTER
    // publishing, and 32 readers must see that mutation.
    target.lastApiResult.deployedAt = 456;
    g.assert(store.get().deployedAt === 456, 'post-publish in-place mutation is visible through the owner');
  });

  await t.group('2. clear() is the only representation of "no result"', (g) => {
    const { target, store } = withStore(mod);
    store.set({ a: 1 });
    g.assert(store.clear() === null, 'clear() returns null');
    g.assert(store.get() === null, 'get() is null afterwards');
    g.assert(target.lastApiResult === null, 'the mirror is nulled, not left stale');
    g.assert('lastApiResult' in target, 'the mirror key still EXISTS (readers do `typeof x === undefined`)');

    store.set(undefined);
    g.assert(store.get() === null, 'set(undefined) normalises to null, so "cleared" has one representation');
  });

  await t.group('3. ensureObject() replaces the guard that used to poison the shared record', (g) => {
    const { target, store } = withStore(mod);
    // This is the defect GearPackCore had: a local null-guard that published {}
    // for every OTHER reader, turning "no trip" into a truthy empty trip.
    store.set(null);
    const o = store.ensureObject();
    g.assert(o && typeof o === 'object', 'ensureObject() hands back an object');
    g.assert(store.get() === o, 'and the owner agrees');

    const real = { totalList: ['x'] };
    store.set(real);
    g.assert(store.ensureObject() === real, 'a real result is returned untouched, never replaced by {}');

    store.set('a string, which is not an object');
    g.assert(typeof store.ensureObject() === 'object', 'a non-object result is replaced rather than handed back');
  });

  await t.group('4. update() keeps the mirror in step with a read-modify-write', (g) => {
    const { target, store } = withStore(mod);
    store.set({ deployedAt: 1 });
    const out = store.update((r) => { r.deployedAt = 2; });
    g.assert(out.deployedAt === 2, 'the mutator saw the current object');
    g.assert(target.lastApiResult.deployedAt === 2, 'the mirror shows the mutation');

    // A mutator that RETURNS a replacement is honoured — both shapes exist in
    // this codebase's habits and neither is a mistake.
    store.update(() => ({ deployedAt: 3, replaced: true }));
    g.assert(store.get().replaced === true, 'a returned replacement is published');
    g.assert(target.lastApiResult === store.get(), 'and mirrored');
  });

  await t.group('5. subscribe/unsubscribe', (g) => {
    const { store } = withStore(mod);
    const seen = [];
    const off = store.subscribe((v, prev) => seen.push([prev, v]));
    store.set({ a: 1 });
    store.clear();
    off();
    store.set({ a: 2 });
    g.assert(seen.length === 2, 'only changes before unsubscribe notified');
    g.assert(seen[0][1].a === 1, 'carries the new value');
    g.assert(seen[1][1] === null, 'carries a clear too');

    // A throwing subscriber must not take the publisher down with it.
    const unsub = store.subscribe(() => { throw new Error('boom'); });
    let threw = false;
    try { store.set({ a: 3 }); } catch (_) { threw = true; }
    unsub();
    g.assert(!threw, 'one throwing subscriber does not break the write');
  });

  await t.group('6. the mirror is written in exactly ONE place in the app', (g) => {
    // Inside this module, the mirror is assigned once, inside mirror().
    const assigns = SRC.split('\n').filter((l) => /^\s*(window|target)\.lastApiResult\s*=[^=]/.test(l));
    g.assert(assigns.length === 1,
      'lastApiResult.mjs assigns the mirror exactly once (found ' + assigns.length + ')');

    for (const rel of FORMER_WRITERS) {
      const src = read(rel);
      const own = src.split('\n')
        .filter((l) => /window\.lastApiResult\s*=(?![=>])/.test(l))
        .filter((l) => !/^\s*(\/\/|\*)/.test(l));
      g.assert(own.length === 0,
        rel + ' no longer publishes window.lastApiResult itself (found ' + own.length + ')');
    }
  });

  await t.group('7. every former writer now goes through the seam', (g) => {
    for (const rel of SEAM_CONSUMERS) {
      const src = read(rel);
      // The consumers resolve once and call: some call straight off the bridge
      // ((globalThis.ApiResults || window.ApiResults).set(…)) and one binds a
      // local first (`const apiResults = globalThis.ApiResults || window.ApiResults`
      // in GearPackCore). Both are legitimate, so assert BOTH halves: the file
      // reaches the bridge, AND it calls one of the four owner methods. Matching
      // only `ApiResults.set(` would have passed for the wrong reason on the
      // aliased file and failed on the resolve-once ones.
      g.assert(/ApiResults/.test(src), rel + ' references the sanctioned bridge');
      g.assert(/\b(?:ApiResults|apiResults)\s*\)?\s*\.\s*(set|clear|ensureObject|update)\s*\(/.test(src)
        || /apiResults\s*\.\s*(set|clear|ensureObject|update)\s*\(/.test(src),
        rel + ' calls one of the owner methods (set/clear/ensureObject/update)');
    }
    // JournalView must now reference NOTHING that implies a second owner.
    const journal = read('src/views/JournalView.html');
    g.assert(!/ApiResults\s*\.\s*(set|clear|ensureObject|update)/.test(journal),
      'JournalView.html publishes nothing at all — its preinit is gone');
  });

  await t.group('8. the store is loaded before any writer can call it', (g) => {
    const shell = read('src/views/index-shell.html');
    const includeLine = shell.split('\n').findIndex((l) => /include\('src\/stores\/lastApiResult\.mjs'\)/.test(l));
    g.assert(includeLine >= 0, 'index-shell.html includes src/stores/lastApiResult.mjs');

    // The module must survive BOTH strips: the build's `stripEsmKeywords`, and
    // the LOCAL re-implementations of it that live in test sandboxes. The build
    // drops a bare `export { … }`; a suite that only removes the `export `
    // PREFIX does not, so `export { a as b }` reaches that sandbox as
    // `{ a as b };` — not valid JavaScript, so the whole block fails to parse
    // and every assertion in a suite that merely LOADS this module reports
    // `group threw: Unexpected identifier 'as'`. Measured: 190 failures in
    // ActiveTripView.tests.js, naming neither this file nor a line.
    //
    // The rule is therefore stricter than "it parses in the build": carry no
    // export clause at all. The public seams are `window.ApiResults` and the
    // `window.lastApiResult` mirror, and nothing imports a named export.
    g.assert(!/^\s*export\s*\{/m.test(SRC),
      'the module carries NO export clause — a suite-local stripEsm that only drops the `export ` '
        + 'prefix would leave `{ a as b };` in the block and fail every suite that loads this module');
    g.assert(!/^\s*export\s+default\b/m.test(SRC),
      'the module carries no `export default` either (`default x;` is not a statement)');
    // …and the local binding can never be the colliding name itself.
    const localDecl = /^(?:export\s+)?(const|let|var|class|function)\s+([A-Za-z_$][\w$]*)/gm;
    for (const m of SRC.matchAll(localDecl)) {
      g.assert(m[2] !== 'lastApiResult',
        'no column-0 binding in this module is named `lastApiResult` — GlobalCore.html owns that '
          + 'declaration, and two classic scripts share one global lexical environment (the crash this '
          + 'module shipped once: "redeclaration of non-configurable global property lastApiResult")');
    }

    // The load is only safe if every consumer CALLS the seam at call time. An
    // evaluation-time read of window.ApiResults would be a real include-order
    // dependency — which audit:include-order would (correctly) fail on.
    for (const rel of SEAM_CONSUMERS) {
      const src = read(rel);
      g.assert(capturedAtEvaluationTime(src, 'ApiResults').length === 0,
        rel + ' does not capture the seam at evaluation time (found '
          + capturedAtEvaluationTime(src, 'ApiResults').length + ')');
    }
  });

  await t.group('9. no evaluation-time read of the mirrored global remains', (g) => {
    // JournalView.html used to preinit it with a top-level
    // `if (typeof window.lastApiResult === 'undefined') window.lastApiResult = null;`
    // which is an evaluation-time READ of a global the store owns — the exact
    // include-order coupling audit:include-order measures.
    const journal = read('src/views/JournalView.html');
    g.assert(!/typeof window\.lastApiResult === 'undefined'/.test(journal),
      'JournalView.html no longer preinitializes the global at evaluation time');
  });

  await t.group('10. the module publishes the sanctioned bridge', (g) => {
    g.assert(/window\.ApiResults\s*=/.test(SRC), 'the bridge is published on window');
    const baseline = JSON.parse(read('scripts/window-namespace-repo-baseline.json'));
    g.assert(!!baseline.files['src/stores/lastApiResult.mjs'],
      'window-namespace baseline records this file');
    const ownerBaseline = baseline.files['src/stores/lastApiResult.mjs'];
    g.assert(ownerBaseline.indexOf('ApiResults') >= 0,
      'the baseline records the ApiResults bridge for this owner');
    g.assert(ownerBaseline.indexOf('lastApiResult') >= 0,
      'and the mirrored record, so the one remaining writer is expected');

    // The ESM shape must survive stripEsmKeywords: this module is inlined into
    // a CLASSIC <script> block, where `export default x;` → `default x;` is not
    // a statement and silently kills every symbol in the block.
    const stripped = SRC
      .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
      .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
      .replace(/^\s*export\s+/gm, '');
    g.assert(!/^\s*(export|import)\s/m.test(stripped), 'the stripped classic form has no ESM keywords left');
  });

  process.exit(t.report() ? 0 : 1);
}

main();

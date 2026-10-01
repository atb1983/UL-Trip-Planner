#!/usr/bin/env node
/**
 * scripts/audit-include-order.mjs — does include ORDER matter, and is that recorded?
 * ============================================================================
 *
 * WHY THIS EXISTS
 *
 * `scripts/check-index-shell-graph.mjs` already walks this include graph and
 * fails on a cycle or an unresolvable include. It deliberately says nothing
 * about ORDER — and order is the one property of this pipeline that has no
 * contract at all. `src/views/index-shell.html` holds 189 include directives;
 * the emitted document keeps them in source order; a classic `<script>` runs
 * when the parser reaches it. So a value that file A publishes at evaluation
 * time and file B reads at its own evaluation time is a REAL ordering
 * requirement, it is invisible in every gate this repo owns, and it fails only
 * as a blank screen in someone's browser.
 *
 * WHAT IT MEASURES
 *
 * An order COUPLING: include A publishes `window.X` while A is EVALUATING, and
 * a later include B reads `window.X` while B is EVALUATING. "While evaluating"
 * is the whole trick, and it is what separates this from a useless name-reuse
 * sweep. Measured on this tree, the same crude scan over every identifier
 * reports 116,826 pairs — because every panel mentions every other panel's
 * names somewhere inside a function. Only a read that actually RUNS while its
 * include evaluates can be broken by moving a line.
 *
 * THE ANSWER IS ONE. 189 includes, and exactly one execution-time coupling:
 *
 *     src/panels/_shared-panel.mjs  →  src/panels/HistoryPanel.mjs
 *     window._sharedPanel
 *
 * HistoryPanel.mjs line 36 captures the value while it evaluates —
 * `var S = typeof window !== 'undefined' ? window._sharedPanel : null;` — and
 * `S` is then used for the rest of the file. Move `_shared-panel.mjs` below it
 * and `S` is null FOREVER: no exception, no console error, just a panel that
 * quietly lost its shared i18n and rendering helpers. That order is
 * load-bearing and was documented nowhere.
 *
 * So the interesting output of this gate is not a backlog of 224 couplings. It
 * is the evidence that the pipeline is in far better shape than it looks — and
 * the one place where it is not, named and pinned.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 *
 * It does not reorder anything and it does not assert a "correct" order. There
 * is no hand-maintained list of 189 positions, because such a list would rot on
 * every edit while proving nothing. Failing on the GROWTH of a measured set is
 * the honest version of the bargain the other baselined gates make.
 *
 * ANTI-NO-OP FLOOR + KNOWN PROBES
 *
 * A sweep that quietly measures less is worse than no sweep: it retires the
 * question. With a candidate set of one, an aggregate floor is close to
 * meaningless, so the named probes ARE the floor — see RESOLUTION_PROBES and
 * COUPLING_PROBES below, and the two ways this gate was measured getting it
 * wrong before it got it right.
 *
 * Usage:
 *   node scripts/audit-include-order.mjs            # gate (exit 1 on growth)
 *   node scripts/audit-include-order.mjs --json
 *   node scripts/audit-include-order.mjs --list 30
 *   node scripts/audit-include-order.mjs --probes   # list the KNOWN PROBES
 *   node scripts/audit-include-order.mjs --update   # deliberate re-record
 *
 * `--update` is for a DELIBERATE reduction after real de-coupling work. It is
 * never part of a build or a gate run.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHELL = path.join(ROOT, 'src', 'views', 'index-shell.html');
const BASELINE_PATH = path.join(ROOT, 'scripts', 'include-order-baseline.json');

const INCLUDE_RE = /<\?!=\s*include\('([^']+)'\s*\)\s*;\s*\?>/g;

/**
 * KNOWN PROBES — the anti-no-op floor, in two kinds.
 *
 * The candidate set on this tree is ONE pair, so an aggregate floor is close to
 * meaningless here: any threshold low enough to be honest sits below the noise
 * of a scanner that has stopped seeing. These named probes are therefore the
 * floor, and they come in two kinds because two different scanners can break.
 *
 * RESOLUTION probes pin include SPEC -> RESOLVED FILE. These exist because this
 * gate did get that wrong, measurably: 'include('src/views/DashboardView')' looks
 * like it should reach 'DashboardView.mjs', but 'resolveIncludes()' tries the
 * spec as written and only then appends '.html', so it resolves to
 * 'DashboardView.html' — a different file. A resolver that guessed
 * extensions in the other order produced a confident, entirely fictitious
 * finding that the shell inlines the same module twice. A gate that resolves
 * differently from the build measures a document nobody ships.
 *
 * COUPLING probes pin the one real order dependency this tree has.
 */
const RESOLUTION_PROBES = [
  { spec: 'src/views/DashboardView', file: 'src/views/DashboardView.html', why: 'extension-less spec falls back to .html, NOT .mjs' },
  { spec: 'src/views/DashboardView.mjs', file: 'src/views/DashboardView.mjs', why: 'the explicit-spec form reaches the module' },
  { spec: 'src/views/ActiveTripView', file: 'src/views/ActiveTripView.html', why: 'same fallback, second view' },
  { spec: 'src/utils/Logger.mjs', file: 'src/utils/Logger.mjs', why: 'an explicit .mjs spec resolves to itself' },
  { spec: 'src/panels/_shared-panel.mjs', file: 'src/panels/_shared-panel.mjs', why: 'the sole producer of the one order coupling' },
  { spec: 'src/panels/HistoryPanel.mjs', file: 'src/panels/HistoryPanel.mjs', why: 'the sole consumer of it' },
  { spec: 'src/styles/Styles.html', file: 'src/styles/Styles.html', why: 'an explicit .html spec resolves to itself' },
];

const COUPLING_PROBES = [
  {
    producer: 'src/panels/_shared-panel.mjs',
    consumer: 'src/panels/HistoryPanel.mjs',
    global: '_sharedPanel',
    why: 'THE one real order dependency: HistoryPanel.mjs line 36 CAPTURES '
      + 'window._sharedPanel into a top-level var S while it evaluates, so '
      + 'moving _shared-panel.mjs below it would leave every shared helper null '
      + 'PERMANENTLY and silently — no throw, just a panel that quietly lost '
      + 'its i18n and rendering helpers. This order is load-bearing and '
      + 'undocumented; the probe is the documentation.',
  },
];

/* ───────────────────────────── the include graph ───────────────────────── */

/** Each include, in document order, with the script kind that encloses it. A
 *  `.mjs` inside `<script type="module">` has its OWN scope: its top-level
 *  bindings are not globals and only an explicit `window.X =` publishes
 *  anything — which is why publications below are read from window assignments
 *  only, never from `const`/`function` names. */
function collectIncludes(shellSrc) {
  // walk <script …> / </script> so each include knows the block it sits in
  const marks = [];
  const tagRe = /<script([^>]*)>|<\/script>/g;
  let t;
  while ((t = tagRe.exec(shellSrc))) {
    marks.push({ at: t.index, open: t[0] !== '</script>', attrs: t[1] || '' });
  }
  // Walk the tags with an explicit stack so each include is attributed to the
  // block that ENCLOSES it. The first draft used findIndex over the tag list,
  // which returns the first block before the include rather than the containing
  // one, and so reported module-block includes as classic.
  const enclosingAt = (offset) => {
    const stack = [];
    for (const mk of marks) {
      if (mk.at >= offset) break;
      if (mk.open) stack.push(mk); else stack.pop();
    }
    return stack.length ? stack[stack.length - 1] : null;
  };

  const out = [];
  INCLUDE_RE.lastIndex = 0;
  let m;
  while ((m = INCLUDE_RE.exec(shellSrc))) {
    const block = enclosingAt(m.index);
    out.push({
      order: out.length,
      line: shellSrc.slice(0, m.index).split('\n').length,
      spec: m[1],
      module: !!(block && /type\s*=\s*["']module["']/.test(block.attrs)),
    });
  }
  return out;
}

/**
 * Resolve an include spec EXACTLY as `resolveIncludes()` in
 * server/build-legacy-pipeline.js does, because a gate that resolves
 * differently from the build measures a document nobody ships. That function
 * tries the spec as written, and only on failure appends `.html` — it never
 * appends `.mjs`. So `include('src/views/DashboardView')` is
 * `DashboardView.html`, a different file from `DashboardView.mjs`; an earlier
 * draft of this gate resolved extension-first and wrongly concluded the shell
 * inlines the same module twice.
 */
function resolveSpec(spec) {
  const asIs = path.join(ROOT, spec);
  try { if (fs.statSync(asIs).isFile()) return spec; } catch (_) { /* fall through */ }
  try { if (fs.statSync(asIs + '.html').isFile()) return spec + '.html'; } catch (_) { /* unresolved */ }
  return null;
}

/* ─────────────────────── which offsets RUN while the include runs ───────── */

/**
 * Build a mask over `src`: 1 where code executes as part of evaluating this
 * include, 0 where it is only DEFINED (a function or arrow body, a class or
 * object method) and therefore runs later, if ever.
 *
 * Deliberately a tokeniser, not a parser: the repo declares no JS parser
 * dependency, and every other gate here is dependency-free. It tracks strings,
 * template literals, comments, and brace nesting, and treats `function`,
 * `=>`, and a `name(…)` method head as opening a deferred body.
 */
function executionMask(src) {
  const n = src.length;
  const mask = new Uint8Array(n);
  const deferred = [false];
  let i = 0;
  const opensBody = (before) =>
    /(?:function\b[^{]*|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)\s*$/.test(before)
    // an object/class method head: `name(args) {` or `async name(args) {`
    || /(?:^|[;,{]\s*)(?:async\s+|static\s+|get\s+|set\s+|\*\s*)*[A-Za-z_$][\w$]*\s*\([^()]*\)\s*\{\s*$/.test(before);

  while (i < n) {
    const c = src[i];
    const two = src.slice(i, i + 2);
    if (two === '//') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (two === '/*') { const e = src.indexOf('*/', i); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === c) break;
        // a template literal's ${ … } is real code, but it is still deferred
        // when it sits inside a body the mask has already closed over; the
        // simplest honest reading is to skip the literal whole.
        j++;
      }
      i = j + 1;
      continue;
    }
    if (c === '{') {
      const isBody = opensBody(src.slice(Math.max(0, i - 200), i));
      deferred.push(isBody || deferred[deferred.length - 1]);
      mask[i] = deferred[deferred.length - 1] ? 0 : 1;
      i++;
      continue;
    }
    if (c === '}') { if (deferred.length > 1) deferred.pop(); mask[i] = deferred[deferred.length - 1] ? 0 : 1; i++; continue; }
    mask[i] = deferred[deferred.length - 1] ? 0 : 1;
    i++;
  }
  return mask;
}

const JS_RE = /\.(mjs|js)$/;

/** Globals an include PUBLISHES while it evaluates, and globals it READS while
 *  it evaluates. Only `window.X` / `globalThis.X` count: a module include's own
 *  top-level bindings are not globals, and a classic include's `const`/`function`
 *  names are file-local to the single concatenated classic scope, which is a
 *  different (also real) question this gate does not claim to answer. */
function publications(src, mask) {
  const out = new Set();
  for (const m of src.matchAll(/(?:^|[^\w$.])(?:window|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?![=>])/g)) {
    if (mask[m.index] === 1) out.add(m[1]);
  }
  return out;
}
function readsAtExec(src, mask) {
  const out = new Set();
  for (const m of src.matchAll(/(?:^|[^\w$.])(?:window|globalThis)\.([A-Za-z_$][\w$]*)/g)) {
    if (mask[m.index] === 1) out.add(m[1]);
  }
  return out;
}

function measure() {
  const shellSrc = fs.readFileSync(SHELL, 'utf8');
  const includes = collectIncludes(shellSrc).map((inc) => {
    const file = resolveSpec(inc.spec);
    let src = '';
    let mask = null;
    if (file && JS_RE.test(file)) {
      src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      mask = executionMask(src);
    }
    return { ...inc, file, src, mask };
  });

  const pairs = new Map(); // "producerconsumerglobal" -> record
  for (let b = 0; b < includes.length; b++) {
    const consumer = includes[b];
    if (!consumer.mask) continue;
    const read = readsAtExec(consumer.src, consumer.mask);
    if (!read.size) continue;
    for (let a = 0; a < b; a++) {
      const producer = includes[a];
      if (!producer.mask) continue;
      for (const g of publications(producer.src, producer.mask)) {
        if (!read.has(g)) continue;
        const key = producer.spec + '::' + consumer.spec + '::' + g;
        pairs.set(key, {
          producer: producer.spec, consumer: consumer.spec, global: g,
          producer_module: producer.module, consumer_module: consumer.module,
          producer_line: producer.line, consumer_line: consumer.line,
        });
      }
    }
  }
  const unresolved = includes.filter((i) => !i.file).map((i) => ({ spec: i.spec, line: i.line }));
  return { includes, unresolved, pairs: [...pairs.values()].sort((x, y) => (x.producer + x.consumer + x.global).localeCompare(y.producer + y.consumer + y.global)) };
}

/* ───────────────────────────────── the gate ─────────────────────────────── */

function readBaseline() {
  try { return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')); } catch (_) { return null; }
}

function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const listN = args.includes('--list') ? Number(args[args.indexOf('--list') + 1] || 30) : 0;

  const { includes, unresolved, pairs } = measure();
  const keys = new Set(pairs.map((p) => p.producer + '::' + p.consumer + '::' + p.global));

  // ── ANTI-NO-OP FLOOR ────────────────────────────────────────────────────
  // Three invariants, all measured rather than assumed. If any collapses, the
  // scanner broke — it did not find a cleaner tree — and a gate that passes on
  // that reports "no order coupling" with total confidence and no evidence.
  if (includes.length < 150) {
    console.error('[audit-include-order] only ' + includes.length + ' includes parsed from index-shell.html'
      + ' (this tree has ~189). The include scanner is broken — refusing to pass vacuously.');
    process.exit(1);
  }
  if (unresolved.length) {
    console.error('[audit-include-order] ' + unresolved.length + ' include(s) resolve to NO file, which'
      + '\n  means this gate and resolveIncludes() disagree about resolution:');
    for (const u of unresolved.slice(0, 10)) console.error('    ' + u.spec + '  (index-shell.html L' + u.line + ')');
    process.exit(1);
  }
  if (pairs.length < 1) {
    console.error('[audit-include-order] zero execution-time order couplings found, but this tree has'
      + '\n  one. The evaluation-time scanner is broken — refusing to pass vacuously.');
    process.exit(1);
  }

  // ── KNOWN PROBES ────────────────────────────────────────────────────────
  const missedResolutions = RESOLUTION_PROBES.filter((p) => {
    const hit = includes.find((i) => i.spec === p.spec);
    return !hit || hit.file !== p.file;
  });
  const missedCouplings = COUPLING_PROBES.filter((p) => !keys.has(p.producer + '::' + p.consumer + '::' + p.global));
  const missed = [
    ...missedResolutions.map((p) => ({ kind: 'resolution', what: p.spec + ' → ' + p.file + ' (' + p.why + ')' })),
    ...missedCouplings.map((p) => ({ kind: 'coupling', what: p.producer + ' → ' + p.consumer + ' (window.' + p.global + ')' })),
  ];

  if (args.includes('--probes')) {
    console.log('[audit-include-order] ' + RESOLUTION_PROBES.length + ' resolution probes, '
      + COUPLING_PROBES.length + ' coupling probe(s):');
    for (const p of RESOLUTION_PROBES) {
      const hit = includes.find((i) => i.spec === p.spec);
      console.log('  ' + (hit && hit.file === p.file ? '✓' : '✗') + '  ' + p.spec.padEnd(34)
        + ' → ' + (hit ? hit.file : '(unresolved)').padEnd(32) + p.why);
    }
    for (const p of COUPLING_PROBES) {
      console.log('  ' + (keys.has(p.producer + '::' + p.consumer + '::' + p.global) ? '✓' : '✗')
        + '  ' + p.producer + '  →  ' + p.consumer + '  (window.' + p.global + ')');
    }
    process.exit(0);
  }

  if (args.includes('--update') || !readBaseline()) {
    if (!args.includes('--update')) {
      console.error('[audit-include-order] no baseline at scripts/include-order-baseline.json.');
      console.error('  Record one deliberately:  node scripts/audit-include-order.mjs --update');
      process.exit(1);
    }
    fs.writeFileSync(BASELINE_PATH, JSON.stringify({
      version: 1,
      note: 'Execution-time include-order COUPLINGS (candidate set, not verdicts): include A '
        + 'publishes window.X while A evaluates and a later include B reads window.X while B '
        + 'evaluates. Fail on GROWTH; re-record only after real de-coupling work.',
      includes: includes.length,
      candidates: pairs.length,
      pairs,
    }, null, 2) + '\n');
    console.log('[audit-include-order] baseline recorded: ' + pairs.length
      + ' order candidates over ' + includes.length + ' includes.');
    console.log('  Re-recording is only legitimate after couplings are actually removed.');
    process.exit(0);
  }

  const baseline = readBaseline();
  const baseKeys = new Set((baseline.pairs || []).map((p) => p.producer + '::' + p.consumer + '::' + p.global));
  const growth = pairs.filter((p) => !baseKeys.has(p.producer + '::' + p.consumer + '::' + p.global));
  const gone = (baseline.pairs || []).filter((p) => !keys.has(p.producer + '::' + p.consumer + '::' + p.global));

  // A large unexplained FALL is a finding, not progress: a debt count that
  // shrinks because the scanner broke is indistinguishable from one that shrank
  // because someone de-coupled.
  const baseCount = Number(baseline.candidates) || baseKeys.size;
  const drop = baseCount - pairs.length;
  const DROP_TOLERANCE = Math.max(10, Math.round(baseCount * 0.1));
  const suspiciousDrop = drop > DROP_TOLERANCE;

  if (asJson) {
    console.log(JSON.stringify({
      includes: includes.length, candidates: pairs.length, baseline_candidates: baseCount,
      probes_checked: RESOLUTION_PROBES.length + COUPLING_PROBES.length,
      probes_missed: missed.map((p) => p.kind + ': ' + p.what),
      growth, removed: gone.length, suspicious_drop: suspiciousDrop,
    }, null, 2));
  } else {
    console.log('[audit-include-order] ' + includes.length + ' includes · ' + pairs.length
      + ' execution-time order candidates (baseline ' + baseCount + ')');
    console.log('  ' + (missed.length ? missed.length + ' of '
      + (RESOLUTION_PROBES.length + COUPLING_PROBES.length) + ' known probes NOT measured'
      : 'all ' + (RESOLUTION_PROBES.length + COUPLING_PROBES.length) + ' known probes measured'));
    if (gone.length) console.log('  ' + gone.length + ' candidate(s) no longer measured — progress; re-record deliberately.');
    if (listN) {
      console.log('\n  coupling by global:');
      const byG = new Map();
      for (const p of pairs) byG.set(p.global, (byG.get(p.global) || 0) + 1);
      for (const [g, n] of [...byG].sort((a, b) => b[1] - a[1]).slice(0, listN)) {
        console.log('    ' + String(n).padStart(3) + '  window.' + g);
      }
    }
  }

  if (missed.length) {
    console.error('\n✗ audit-include-order: ' + missed.length + ' known probe(s) this tree satisfies are no'
      + '\n  longer MEASURED — the scanner, not the tree, changed:');
    for (const p of missed) console.error('    [' + p.kind + ']  ' + p.what);
    console.error('\n  No total can see a regression bounded to one include; that is what these probes are.');
    console.error('  A resolution probe failing means this gate stopped resolving the way the BUILD does.');
    console.error('  If a coupling was removed DELIBERATELY, drop or retarget the probe in the same change.');
    process.exit(1);
  }

  if (suspiciousDrop) {
    console.error('\n✗ audit-include-order: the candidate count FELL by ' + drop + ' (' + baseCount
      + ' → ' + pairs.length + '), past the tolerance of ' + DROP_TOLERANCE + '.'
      + '\n  That is what a BROKEN SCANNER looks like, and it is not progress on its own.'
      + '\n  If couplings were genuinely removed, re-record deliberately:'
      + '\n    node scripts/audit-include-order.mjs --update');
    process.exit(1);
  }

  if (growth.length) {
    console.error('\n✗ audit-include-order: ' + growth.length + ' NEW execution-time order coupling(s):');
    for (const p of growth.slice(0, 25)) {
      console.error('    ' + p.producer + '  →  ' + p.consumer + '   (window.' + p.global + ')');
    }
    console.error('\n  One of these means a file now READS AT EVALUATION TIME something an EARLIER'
      + '\n  include publishes — i.e. it works only because of where it sits in this file.'
      + '\n  Move the read inside a function, or publish through an explicit module import,'
      + '\n  or — if the order really is required — record it as a probe above with a reason.');
    process.exit(1);
  }

  if (!asJson) console.log('✓ audit-include-order: no new order coupling (baseline holds).');
  process.exit(0);
}

main();

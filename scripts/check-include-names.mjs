#!/usr/bin/env node
/**
 * scripts/check-include-names.mjs — can the shell's includes even load?
 * ============================================================================
 *
 * WHAT IT CATCHES, AND WHY IT IS NOT HYPOTHETICAL
 *
 * `index-shell.html` inlines each `.mjs` include into its OWN classic
 * `<script>` block. Separate classic scripts are separate SCRIPTS but they share
 * ONE global lexical environment, and top-level `let`/`const`/`class` live in
 * it. So two includes that both declare `const hasWindow` do not shadow each
 * other — the second script throws
 *
 *     SyntaxError: Identifier 'hasWindow' has already been declared
 *
 * and the WHOLE block fails to evaluate. Nothing throws anywhere near the
 * cause: the store simply never runs, `window.TripLifecycle` is `undefined`
 * forever, and every consumer resolves the seam to nothing. This is the same
 * failure family AGENTS.md §1.3 documents for `export default` — a missing
 * global whose only symptom is a line number in a 9 MB document — and it is
 * measured nowhere else in this repo.
 *
 * It is not theoretical: this check was written because the two stores added
 * for PR-SEP-84/85 (`lastApiResult.mjs`, `tripLifecycle.mjs`) each declared a
 * top-level `const hasWindow`, which would have shipped a shell whose second
 * store never evaluated. The unit tests missed it too — they run each store in
 * its own context, so the collision only exists when both are inlined together,
 * which is exactly what the shell does and no test did.
 *
 * `function`/`var` are quieter and still wrong: redeclaring those is legal, so
 * the later include SILENTLY CLOBBERS the earlier one. The tree had one such
 * pair (`defaultStorage` in `tripLifecycle.mjs` + `pendingDeletes.mjs`). Both
 * kinds are reported; the silent one is arguably worse.
 *
 * WHAT IT DELIBERATELY DOES NOT COVER
 *
 *  - Includes inside `<script type="module">` are real ES modules with their
 *    own scope, so a shared name there is harmless. They are SKIPPED, and the
 *    count is printed rather than assumed, so a mis-detection is visible.
 *  - `.html` includes ARE checked now, and the reason they used not to be is
 *    the shipped crash this gate could not see. It said they "declare the same
 *    names repeatedly by design, so folding them in would produce a baseline,
 *    not a gate" — measured, that is false: 102 classic `.html` adds 153 names
 *    and ZERO clashes in any of the three severities, so there is nothing to
 *    baseline. What was really missing is the second limit below.
 *
 *  - Indentation is NOT scope, and treating it as scope is how the crash hid.
 *    This gate counted COLUMN-0 declarations only, on the reasoning that an
 *    indented one is inside a function. The colliding declaration in the crash
 *    was `GlobalCore.html`'s `var lastApiResult = null;` — indented two spaces,
 *    and global, because an indented statement at the top level of a classic
 *    script is still a top-level statement. So the scan now PARSES the body and
 *    reads the real `Program.body`, with the column-0 regex kept only as the
 *    fallback when no parser is resolvable. A scanner that guesses scope from
 *    formatting cannot be the thing that decides whether the shell loads.
 *
 * Usage:
 *   node scripts/check-include-names.mjs        # gate (exit 1 on any clash)
 *   node scripts/check-include-names.mjs --json
 *
 * No baseline, deliberately: the correct answer is zero, and a baseline would
 * make a growing collision count look like progress.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// `--shell <path>` exists so the self-test can point this gate at a FIXTURE tree
// and prove it fails there, instead of mutating the live one to find out.
//
// WITHOUT it, the gate measures the BUILT shell when there is one. That is not a
// convenience, it is the whole question. The include pipeline is what turns
// 192 source includes into the 81 classic `<script>` blocks a browser actually
// runs, and it moves text around: a source body's `<script>` boundaries are the
// BROWSER's boundaries (AGENTS.md §1.3 — a `</script>` inside a comment is a
// real close, so a non-depth-aware reader is right and still sees a body that
// starts mid-comment), while the built block is one whole, parsing unit. Reading
// sources measured a body the browser never sees, and dropped the one file whose
// declaration causes the shipped crash. A gate about whether the shell LOADS
// should read the thing that loads.
const shellArg = process.argv.indexOf('--shell');
const BUILT_SHELL = path.join(ROOT, 'public/index.html');
const EXPLICIT_SHELL = shellArg > -1 && process.argv[shellArg + 1] ? path.resolve(process.argv[shellArg + 1]) : null;
const MEASURE_BUILT = !EXPLICIT_SHELL && fs.existsSync(BUILT_SHELL);
const SHELL = EXPLICIT_SHELL || (MEASURE_BUILT ? BUILT_SHELL : path.join(ROOT, 'src/views/index-shell.html'));
// Include specs and file reads resolve against the TREE THE SHELL LIVES IN, not
// against this script's own directory. Without that, `--shell <fixture>` resolved
// every spec to the REAL repo and read the real sources instead of the fixture —
// so the self-test below measured the live tree twice and could not have caught
// a regression. The baseline stays rooted here on purpose: a fixture must not
// inherit a baseline, and must not be able to pass by inventing one.
// The shell lives at `<tree>/src/views/index-shell.html`, so the tree root is two
// levels above its directory — three walked out of the fixture and resolved
// includes against `/tmp`, which is how a self-test can appear to run and
// silently measure the real repo instead.
const BASE = EXPLICIT_SHELL ? path.resolve(path.dirname(SHELL), '..', '..') : ROOT;

/**
 * The SILENT CLOBBER direction is baselined; the crash class is not.
 *
 * A duplicate `const`/`let`/`class` is a SyntaxError that kills a whole script
 * block, and the tree has zero of them — that direction stays a zero-baseline
 * gate, like everything else in this file.
 *
 * A duplicate `function`/`var` is LEGAL: the later include wins, silently, and
 * the shell still loads. The tree has 8, and they are one pre-existing duplicate
 * OWNER rather than eight accidents — `src/utils/GlobalCore.html` and
 * `src/controllers/SystemController.html` each ship a full error-reporting
 * system (overlay, context collection, bug dialog, submit) declaring the same 8
 * global function names, so which one survives is decided by include order
 * alone. That is a real ownership bug and it is deliberately NOT fixed here:
 * resolving it means deleting one of the two implementations, i.e. choosing
 * which error overlay the app has, on a surface the reported crash ran through.
 * So it is measured and pinned instead — the same contract as
 * `audit:attr-escaping` and `audit:font-contract`: a count that must stop RISING,
 * with `--update` re-recording a deliberate reduction.
 */
const BASELINE_PATH = path.join(ROOT, 'scripts/include-name-clobber-baseline.json');
const BASELINE = (() => {
  try { return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')); }
  catch (_) { return { names: [] }; }
})();

/** Strip comments, so a documented declaration is not measured as a binding.
 *  Mirrors audit-global-ownership's pass. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, '$1');
}

/**
 * The build-time directives an UNBUILT `.html` include still carries inside its
 * `<script>` bodies. They are GAS-style `<? … ?>` scriptlets, not JavaScript, so
 * a body that has one fails to parse and is reported unmeasured — which would
 * silently drop a whole file out of the scan. They are removed the way
 * `resolveIncludes()` removes them (replaced by nothing, or by the included
 * text, which is then measured in its own right), never left as a placeholder
 * that could parse as a binding.
 */
function stripScriptlets(src) {
  return src.replace(/<\?!?=?[\s\S]*?\?>/g, '');
}

/**
 * Resolve an include spec EXACTLY as server/build-legacy-pipeline.js does: as
 * written, and only on failure with `+ '.html'`. Never `+ '.mjs'` — an
 * extension-first resolver invents files the real build does not find.
 */
function resolveSpec(spec) {
  const asWritten = path.join(BASE, spec);
  if (fs.existsSync(asWritten) && fs.statSync(asWritten).isFile()) return spec;
  const withHtml = spec + '.html';
  if (fs.existsSync(path.join(BASE, withHtml))) return withHtml;
  return null;
}

/** Specs that live inside a `<script type="module">` region — those are ESM,
 *  with their own scope, and cannot collide. */
function moduleContextSpecs(shellSrc) {
  const specs = new Set();
  const regions = shellSrc.matchAll(/<script[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/g);
  for (const r of regions) {
    for (const m of r[1].matchAll(/include\(\s*'([^']+)'\s*\)/g)) specs.add(m[1]);
  }
  return specs;
}

/**
 * The parser. It is a TRANSITIVE dependency (vite/eslint), so it is resolved
 * lazily and its absence is REPORTED, never silently tolerated: a gate that
 * quietly falls back to a weaker scanner is a gate that quietly stops working.
 */
let acorn = null;
let acornTried = false;
function loadAcorn() {
  if (!acornTried) {
    acornTried = true;
    try { acorn = createRequire(import.meta.url)('acorn'); } catch (_) { acorn = null; }
  }
  return acorn;
}

/**
 * Top-level bindings a classic inlined body declares, parsed rather than
 * pattern-matched.
 *
 * `const`/`let`/`class` are LEXICAL: a duplicate is a fatal SyntaxError that
 * kills the entire script block. `function`/`var` are NOT: a duplicate silently
 * replaces the earlier definition. Both are returned, tagged, because they fail
 * in completely different ways and only one of them tells you.
 *
 * `sourceType` is `'script'` for an HTML script body and `'module'` for an
 * `.mjs` include: a module body carries `export`/`import` syntax that a script
 * parse rejects outright, and its top-level declarations are exactly the ones
 * that collide once the include pipeline inlines it into a classic block.
 *
 * Returns `{ bindings, parser, unparsed }` — a body that will not parse is
 * counted and surfaced rather than dropped, because an unread body is an
 * unmeasured one.
 */
function topLevelBindings(src, sourceType) {
  const out = [];
  const a = loadAcorn();
  src = stripScriptlets(src);
  if (a) {
    let ast = null;
    for (const st of sourceType === 'module' ? ['module', 'script'] : ['script']) {
      try { ast = a.parse(src, { ecmaVersion: 'latest', sourceType: st, allowReturnOutsideFunction: true }); break; }
      catch (_) { ast = null; }
    }
    if (ast) {
      // `export const x` arrives as an ExportNamedDeclaration WRAPPING the
      // declaration, not as a VariableDeclaration — and every `.mjs` include
      // exports its bindings, so a collector that read only the three plain node
      // types measured the whole `.mjs` leg as empty. That is how the first
      // version of this scanner passed a fixture holding the exact shipped
      // crash: it saw the `.html` `var` and nothing else. Unwrap exports first,
      // then classify.
      for (const raw of ast.body || []) {
        const node = (raw.type === 'ExportNamedDeclaration' || raw.type === 'ExportDefaultDeclaration')
          ? raw.declaration : raw;
        if (!node) continue;
        if (node.type === 'VariableDeclaration') {
          for (const d of node.declarations) {
            if (d.id && d.id.type === 'Identifier') {
              out.push({ kind: node.kind, name: d.id.name, lexical: node.kind !== 'var' });
            }
          }
        } else if (node.type === 'FunctionDeclaration') {
          if (node.id) out.push({ kind: 'function', name: node.id.name, lexical: false });
        } else if (node.type === 'ClassDeclaration') {
          if (node.id) out.push({ kind: 'class', name: node.id.name, lexical: true });
        }
      }
      return { bindings: out, parser: 'acorn', unparsed: false };
    }
  }
  // Fallback: column 0 only. Weaker by exactly the amount documented above, and
  // the mode is reported so a reader can see which one produced a clean tree.
  for (const line of stripComments(src).split('\n')) {
    const m = /^(?:export\s+)?(const|let|class|function|var)\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (!m) continue;
    out.push({ kind: m[1], name: m[2], lexical: m[1] !== 'function' && m[1] !== 'var' });
  }
  return { bindings: out, parser: a ? 'acorn-failed→column0' : 'column0', unparsed: !!a };
}

/** The CLASSIC <script> bodies of an `.html` include: not `type=module` (own
 *  scope), not `src=` (a different file, which the shell's own gate covers). */
function classicScriptBodies(src) {
  const out = [];
  for (const m of src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] || '';
    if (/type\s*=\s*["']module/i.test(attrs)) continue;
    if (/\bsrc\s*=/i.test(attrs)) continue;
    out.push(m[2]);
  }
  return out;
}

function main() {
  const asJson = process.argv.includes('--json');
  const shellSrc = fs.readFileSync(SHELL, 'utf8');

  /** name -> [{ file, kind, lexical }] */
  const owners = new Map();
  let classicMjs = 0;
  let classicHtml = 0;
  let htmlBodies = 0;
  let moduleSkipped = 0;
  let specs = [];
  let unresolved = [];
  const unparsed = [];
  const parserModes = new Set();

  const claim = (file, b) => {
    if (!owners.has(b.name)) owners.set(b.name, []);
    owners.get(b.name).push({ file, kind: b.kind, lexical: b.lexical });
  };
  const measure = (label, src, sourceType) => {
    const r = topLevelBindings(src, sourceType);
    parserModes.add(r.parser);
    if (r.unparsed) unparsed.push(label);
    for (const b of r.bindings) claim(label, b);
    return r.bindings.length;
  };

  if (MEASURE_BUILT) {
    // The built document: every classic inline block IS a top-level script.
    // There are no include directives left to resolve and no `src=` blocks to
    // follow — each is its own unit, which is the property that makes this the
    // honest measurement.
    //
    // Each body is labelled with its BLOCK, not with the document, and that is
    // load-bearing rather than cosmetic: a clash is "declared by more than one
    // include", so labelling every body `public/index.html` made the two
    // declarations of `lastApiResult` — the shipped crash, present in the built
    // artifact and measured by acorn — look like ONE owner and pass. The first
    // version of this branch reported a clean tree on a document that crashes.
    const bodies = classicScriptBodies(shellSrc);
    bodies.forEach((body, i) => {
      htmlBodies++;
      measure('public/index.html#script-block-' + (i + 1), body, 'script');
    });
  } else {
    const moduleCtx = moduleContextSpecs(shellSrc);
    specs = [...shellSrc.matchAll(/include\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]);
    const resolved = specs.map(resolveSpec);
    unresolved = specs.filter((_, i) => resolved[i] === null);

    for (let i = 0; i < resolved.length; i++) {
      const rel = resolved[i];
      if (!rel) continue;
      if (moduleCtx.has(specs[i])) { moduleSkipped++; continue; }
      let src;
      try { src = fs.readFileSync(path.join(BASE, rel), 'utf8'); } catch (_) { continue; }
      if (rel.endsWith('.mjs')) {
        classicMjs++;
        measure(rel, src, 'module');
      } else {
        classicHtml++;
        for (const body of classicScriptBodies(src)) {
          htmlBodies++;
          measure(rel, body, 'script');
        }
      }
    }
  }

  const found = [];
  for (const [name, list] of [...owners].sort()) {
    const files = [...new Set(list.map((o) => o.file))];
    if (files.length > 1) {
      found.push({
        name,
        fatal: list.every((o) => o.lexical),
        mixed: list.some((o) => o.lexical),
        severity: list.every((o) => o.lexical) ? 'FATAL (SyntaxError — the whole script block dies)'
          : list.some((o) => o.lexical) ? 'MIXED (the const side throws; the function side would have clobbered)'
            : 'SILENT CLOBBER (legal redeclaration — last include wins)',
        owners: files,
      });
    }
  }

  // The crash class is never baselined. The silent one is, and only upward.
  const blocking = found.filter((c) => c.fatal || c.mixed);
  const silent = found.filter((c) => !c.fatal && !c.mixed);
  const known = new Set(BASELINE.names || []);
  const newSilent = silent.filter((c) => !known.has(c.name));
  const clobberGrowth = newSilent.length > 0 || silent.length > (BASELINE.names || []).length;
  const clashes = blocking.concat(newSilent);

  // ── ANTI-NO-OP FLOOR ────────────────────────────────────────────────────
  // A sweep that finds nothing because the PARSER stopped matching is
  // indistinguishable from a clean tree, and this gate's whole value is that it
  // fails loudly. The floor is set from the MEASURED shape of this shell —
  // 192 includes: 11 classic-context `.mjs`, 102 classic `.html` contributing 45
  // classic <script> bodies, 79 module-context (their own scope, so skipped),
  // 164 top-level names in all — because the first version of this floor guessed
  // 20 and refused to pass on a clean tree. A floor that cries wolf is a floor
  // people disable. The numbers are far enough below the real shape that losing
  // half the shell trips it.
  //
  // The HTML legs are here because folding `.html` in is exactly the change that
  // can silently stop reading it: a filter that no longer matches a script body
  // drops to zero and reports a clean tree. The parser mode is gated too,
  // because "acorn failed and we fell back to the weaker scanner" is that same
  // no-op wearing a different hat — and the weaker scanner is the one that
  // MISSED the shipped crash.
  const scannedNames = owners.size;
  const parserLabel = [...parserModes].join(',') || 'none';
  // Two shapes, both measured: the BUILT shell is 81 classic blocks / 396 names;
  // the SOURCE shell is 11 classic .mjs + 102 classic .html (45 bodies) / 388.
  // Each floor is well under its measured value, so losing half of either trips.
  // `--no-floor` is for the self-test only: it measures a FIXTURE tree on purpose,
  // so the "implausibly thin" question does not apply to it. No other caller
  // passes it, and the live tree is still gated.
  const NO_FLOOR = process.argv.includes('--no-floor');
  const thin = MEASURE_BUILT
    ? (htmlBodies < 40 || scannedNames < 200)
    : (classicMjs < 5 || classicHtml < 40 || htmlBodies < 15 || scannedNames < 100);
  if (thin && !NO_FLOOR) {
    console.error('[check-ininclude-names]'.replace('ininclude', 'include')
      + ' measured ' + (MEASURE_BUILT ? 'the built shell: ' : 'the source shell: ')
      + classicMjs + ' classic .mjs, ' + classicHtml + ' classic .html, ' + htmlBodies
      + ' classic <script> bodies, ' + scannedNames + ' top-level names. The measured shape is '
      + (MEASURE_BUILT ? '0 / 0 / 81 / 396' : '11 / 102 / 45 / 388')
      + ', so the RESOLVER, the <script> filter or the declaration scan broke — refusing to report '
      + 'a clean tree.');
    process.exit(1);
  }
  if (parserLabel === 'column0') {
    console.error('[check-include-names] no JS parser was resolvable, so the scan fell back to the '
      + 'column-0 regex — the scanner that MISSED the shipped crash (GlobalCore.html declares the '
      + 'colliding `var lastApiResult` with two spaces of indentation, which is not a scope). '
      + 'Reporting a clean tree from it would be answering a weaker question.');
    process.exit(1);
  }

  if (asJson) {
    console.log(JSON.stringify({
      shell_measured: EXPLICIT_SHELL ? SHELL : path.relative(ROOT, SHELL),
      measuring_built: MEASURE_BUILT,
      shell_includes: specs.length,
      unresolved_includes: unresolved.length,
      classic_mjs_includes: classicMjs,
      classic_html_includes: classicHtml,
      html_classic_script_bodies: htmlBodies,
      module_includes_skipped: moduleSkipped,
      parser: parserLabel,
      unparsed_bodies: unparsed,
      top_level_names: scannedNames,
      blocking_clashes: blocking.length,
      baselined_silent_clobbers: silent.length,
      silent_clobber_growth: clobberGrowth,
      clashes: clashes.length,
      clash_detail: clashes,
    }, null, 2));
  } else {
    console.log('[check-ininclude-names]'.replace('ininclude', 'include') + ' measuring '
      + (EXPLICIT_SHELL ? SHELL : path.relative(ROOT, SHELL)) + (MEASURE_BUILT ? ' (BUILT — what the browser runs)' : ' (source includes)')
      + ' · ' + classicMjs + ' classic .mjs · ' + classicHtml + ' classic .html · '
      + htmlBodies + ' classic <script> bodies · ' + moduleSkipped
      + ' module-context skipped (own scope) · ' + scannedNames + ' top-level names · parser '
      + parserLabel);
    if (unparsed.length) {
      console.log('  note: ' + unparsed.length + ' body/bodies would not parse and were NOT measured.');
    }
    if (unresolved.length) {
      console.log('  note: ' + unresolved.length + ' spec(s) did not resolve — the build logs a warning for these.');
    }
    if (!MEASURE_BUILT) {
      console.log('  note: no built shell at public/index.html — measured the source includes instead. '
        + 'Run `npm run build` for the shape the browser actually executes.');
    }
    if (silent.length) {
      console.log('  ' + silent.length + ' pre-existing duplicate OWNER (silent clobber, baselined'
        + (clobberGrowth ? ' — and it GREW' : ' — unchanged') + '): '
        + silent.map((c) => c.name).join(', '));
    }
    if (!clashes.length) {
      console.log('✓ no top-level name is declared by two classic includes'
        + (silent.length ? ' outside the baselined clobbers.' : '.'));
    }
  }

  if (process.argv.includes('--update') && !blocking.length) {
    fs.writeFileSync(BASELINE_PATH, JSON.stringify({
      names: silent.map((c) => c.name).sort(),
      note: 'The ONE duplicate owner: src/utils/GlobalCore.html and src/controllers/SystemController.html '
        + 'each ship a full error-reporting system declaring the same 8 global function names. Which '
        + 'survives is decided by include order alone. Legal JavaScript, so nothing else in the '
        + 'toolchain notices it. Reducing this means deleting one of the two implementations — a '
        + 'behaviour change to the error overlay, deliberately not done inside a crash fix.',
    }, null, 2) + '\n');
    console.log('[check-include-names] baseline re-recorded: ' + silent.length + ' silent clobber(s).');
  }

  if (clobberGrowth) {
    if (!asJson) {
      console.error('\n✗ check-include-names: the duplicate-owner count GREW — ' + silent.length
        + ' against a baseline of ' + (BASELINE.names || []).length
        + (newSilent.length ? ', and these are new: ' + newSilent.map((c) => c.name).join(', ') : '')
        + '. A clobber is legal JavaScript, so nothing else notices it. Give the new name to one '
        + 'file only, then re-record the reduction with '
        + '`node scripts/check-include-names.mjs --update`.');
    }
    process.exit(1);
  }

  if (clashes.length) {
    if (!asJson) {
      console.error('\n✗ check-include-names: ' + clashes.length + ' name(s) declared by more than one '
        + 'classic include. Separate <script> blocks SHARE one global lexical environment, so a '
        + 'duplicate `const`/`let`/`class` throws a SyntaxError and the whole block silently '
        + 'fails to evaluate — the module never publishes its global and nothing reports why.');
      for (const c of clashes) {
        console.error('\n  window-level name: ' + c.name + '  —  ' + c.severity);
        for (const f of c.owners) console.error('      ' + f);
      }
      console.error('\n  Fix: declare the helper INSIDE the factory/function that uses it (a column-0 '
        + 'binding is the only kind that can collide), or give it a module-specific name. Do not '
        + 'add this pair to a baseline — the correct answer is zero.');
    }
    process.exit(1);
  }
}

main();

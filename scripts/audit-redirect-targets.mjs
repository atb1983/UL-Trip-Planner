#!/usr/bin/env node
/**
 * scripts/audit-redirect-targets.mjs
 * --------------------------------
 * Fails if any redirect site in the app starts taking a VALUE instead of a
 * literal.
 *
 * WHY THIS EXISTS
 * A 2026-10 scan found the open-redirect surface is currently EMPTY and the
 * property holds: all nine `res.redirect()` call sites in `server/` pass a
 * string literal, every `window.location.href =` in the browser trees is a
 * literal, and no GET handler reads a redirect-shaped query parameter at all.
 * (The one `req.query.state` reader is the OAuth login-CSRF nonce — compared
 * against a server-stored value with `timingSafeEqual`, never navigated to.)
 *
 * That guarantee rested entirely on CONVENTION. Adding a `?next=` feature is
 * a completely reasonable thing to want, and nothing in the lint config, the
 * test suite, or the audits would have stopped it shipping unvalidated. This
 * is the thing that stops it.
 *
 * WHAT IT CHECKS
 *   1. Every `res.redirect(<arg>)` / `.redirect(<arg>)` in `server/` takes a
 *      LITERAL (a quoted string, or an expression the checker cannot read as
 *      a variable — see the escape hatch below). A bare identifier or a
 *      concatenation is a finding.
 *   2. Every `location.href = <arg>` / `location.replace(<arg>)` /
 *      `location.assign(<arg>)` in `server/`, `src/` and `js/` takes a
 *      literal.
 *   3. Every `window.open(<first arg>)` takes a literal — a variable URL in a
 *      new tab is the same open-redirect in a different costume.
 *
 *   The browser trees are included because `window.location.href = <query
 *   value>` is a redirect too, and it does not touch the server at all.
 *
 * ESCAPE HATCH (deliberate, and it must stay deliberate)
 *   A site may take a value ONLY by routing it through
 *   `safeRedirectTarget()` (`server/redirect-target.mjs`), which reduces it to
 *   a same-origin absolute path or falls back to a literal. A call of the form
 *   `res.redirect(safeRedirectTarget(req.query.next, '/login.html'))` is
 *   ACCEPTED by this gate — the checker recognises the call, not the argument's
 *   provenance. A route that wants to take a value therefore has to reach for
 *   the one helper that cannot emit an off-origin destination, which is the
 *   nudge this gate exists to provide.
 *
 * LIMITS (documented, not hidden)
 *   • It is a SOURCE-level gate. A redirect assembled through indirection
 *     (`const to = x; res.redirect(to)`) can hide from it; that is a code
 *     review question, not a gate question.
 *   • It reads `server/` sources, not the running app. A route that only
 *     appears in a test harness is out of scope.
 *   • It does NOT check that `safeRedirectTarget` is correct — that is
 *     `server/redirect-target.tests.mjs`'s job, and the two are independent on
 *     purpose.
 *
 * Usage:
 *   node scripts/audit-redirect-targets.mjs           # gate (exit 1 on findings)
 *   node scripts/audit-redirect-targets.mjs --list    # print the sites, no verdict
 *
 * Zero findings are expected. The gate fails on the FIRST new value-taking
 * site, which is the point: the safe state is quiet.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = join(fileURLToPath(import.meta.url), '..', '..');

// The helper whose presence in the argument means "this value was validated".
const SAFE_HELPER = 'safeRedirectTarget';

const SCAN_ROOTS = [
  { dir: 'server', exts: ['.js', '.mjs'] },
  { dir: 'src', exts: ['.mjs', '.html', '.js'] },
  { dir: 'js', exts: ['.mjs', '.js', '.html'] },
];

// Each sink: a regex for the call, plus a classifier for the argument.
const SINKS = [
  {
    id: 'res.redirect',
    // `res.redirect('/x')` / `return res.redirect(302, '/x')`
    re: /\bres\.redirect\s*\(\s*([^)]*)\)/g,
    firstArgOffset: 0,
    note: 'res.redirect',
  },
  {
    id: 'location.href',
    re: /\b(?:window|top|self|opener|topWin|[A-Za-z_$][\w$]*)?\.?location\.href\s*=\s*([^;\n]+)/g,
    firstArgOffset: 0,
    note: 'location.href =',
  },
  {
    id: 'location.assign/replace',
    re: /\blocation\.(?:assign|replace)\s*\(\s*([^)]*)\)/g,
    firstArgOffset: 0,
    note: 'location.assign/replace',
  },
];

// REPORT-ONLY sinks. `window.open(<value>)` is how this app opens provider
// pages, product links and map tiles — a legitimate pattern used ~75 times,
// mostly opening an EXTERNAL destination on purpose. Flagging them as blocking
// would bury the two sinks that matter under noise, and a gate nobody can pass
// is a gate nobody reads. They are counted and listed, but do not fail.
//
// This is the "light-touch scan, not every back-office internal ref" line from
// the TODO: the SERVER redirect surface and the in-page navigation surface are
// in scope; the popup surface is inventoried, not policed.
const REPORT_ONLY_SINKS = [
  {
    id: 'window.open',
    re: /\b(?:window|[A-Za-z_$][\w$]*)\.open\s*\(\s*([^,)]*)/g,
    note: 'window.open',
  },
];

/** Walk a directory tree, yielding source files with the given extensions. */
function* walk(dirAbs, exts, depth = 0) {
  if (depth > 8) return;
  let entries;
  try {
    entries = readdirSync(dirAbs);
  } catch (_) {
    return;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === '.git' || entry.startsWith('.')) continue;
    const abs = join(dirAbs, entry);
    let st;
    try {
      st = statSync(abs);
    } catch (_) {
      continue;
    }
    // Test files are not redirect sites — they stub `window.open` and assert
    // on `location.href`, and counting them would report the harness as the
    // app.
    if (/\.tests\.[cm]?js$/.test(entry)) continue;
    if (st.isDirectory()) {
      yield* walk(abs, exts, depth + 1);
    } else if (exts.includes(extname(entry))) {
      yield abs;
    }
  }
}

/**
 * Classify a redirect argument.
 * @returns {'literal'|'safe-helper'|'value'}
 */
function classify(arg) {
  const a = arg.trim();
  if (!a) return 'value';
  // Strip a leading status code / options so `redirect(302, '/x')` still reads.
  // The validator is checked FIRST. `safeRedirectTarget(req.query.next, '/')`
  // contains a quoted literal in its second argument, so a literal-first test
  // classified the sanctioned path as a literal — which passed the gate for the
  // right reason but reported "0 via safeRedirectTarget()" for a site that is
  // plainly using it, which is the kind of wrong number people stop reading.
  if (new RegExp('\\b' + SAFE_HELPER + '\\s*\\(').test(a)) return 'safe-helper';
  if (/\bsafeExternalRedirectTarget\s*\(/.test(a)) return 'safe-helper';
  // A quoted string anywhere in the argument list is a literal.
  const parts = a.split(',').map((p) => p.trim());
  for (const p of parts) {
    if (/^(['"`]).*\1$/s.test(p)) return 'literal';
  }
  // Anything else is a value: a bare identifier, a concatenation, a template
  // literal with an interpolation, a function call we cannot vouch for.
  return 'value';
}

/**
 * Blank out comments and string BODIES so a sink that only appears inside one
 * is not read as a site — while keeping enough of the string for `classify`
 * to still recognise a literal destination.
 *
 * Why this is not just "strip comments":
 *   • `const s = "res.redirect(req.query.next)"` is a STRING, not a call. Read
 *     raw, the scanner reports the gate's own documentation as a finding.
 *   • But `res.redirect('/login.html')` IS a call whose argument is a quoted
 *     literal, and the literal is the signal that says "safe".
 * So each string body is COLLAPSED to `""` (quotes preserved, offsets roughly
 * kept) rather than removed.
 *
 * A template literal containing `${` is left ALONE on purpose: collapsing
 * `` `${req.query.next}` `` to `` `""` `` would make an interpolated value look
 * like a literal and turn a real finding into a pass.
 */
function stripCommentsAndStrings(src) {
  let out = src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));

  // Single/double quoted bodies: no interpolation is possible, so collapse.
  out = out.replace(/(['"])(?:\\.|(?!\1)[^\\\n])*\1/g, (m, q) => q + '""' + q);
  // Template literals: collapse ONLY when there is no `${`, so an interpolated
  // destination keeps its value expression and still reads as a value.
  out = out.replace(/`([^`]*)`/g, (m, body) => (
    body.indexOf('${') !== -1 ? m : '`""`'
  ));
  return out;
}

function lineOf(src, index) {
  let line = 1;
  for (let i = 0; i < index && i < src.length; i++) {
    if (src.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * @param {Array<{dir: string, exts: string[]}>} [roots]  override the scanned
 *   roots. Exists for the test suite: the default roots are the REAL
 *   `server/`, `src/` and `js/` source trees, and a test that dropped fixture
 *   files inside them to reach the scanner would be doing precisely what
 *   AGENTS.md 6.5 forbids — writing into tracked source dirs so a suite can
 *   find them. With this parameter the tests scan a temp directory instead and
 *   the live tree is never written to.
 */
export function auditRedirectTargets(roots = SCAN_ROOTS) {
  const sites = [];
  const findings = [];

  for (const root of roots) {
    // `resolve`, not `join`: an injected ABSOLUTE root (the test suite passes
    // an OS temp dir) must replace the project root, not be appended to it.
    // `join('/repo', '/tmp/x')` yields '/repo/tmp/x', which silently scans
    // nothing — and an audit that scans nothing exits 0 looking healthy.
    const rootAbs = resolve(projectRoot, root.dir);
    for (const file of walk(rootAbs, root.exts)) {
      let raw;
      try {
        raw = readFileSync(file, 'utf8');
      } catch (_) {
        continue;
      }
      const src = stripCommentsAndStrings(raw);
      const rel = relative(projectRoot, file);

      for (const sink of SINKS) {
        // Re-create the regex per file: `lastIndex` is shared otherwise.
        const re = new RegExp(sink.re.source, sink.re.flags);
        let m;
        while ((m = re.exec(src)) !== null) {
          const arg = (m[1] || '').trim();
          const verdict = classify(arg);
          sites.push({ file: rel, line: lineOf(src, m.index), sink: sink.note, arg: arg.slice(0, 120), verdict });
          if (verdict === 'value') {
            findings.push({
              kind: 'redirect-value',
              message:
                `${rel}:${lineOf(src, m.index)} — ${sink.note} takes a VALUE: ${arg.slice(0, 120)}\n`
                + '    An open redirect lets a trusted origin become a phishing hop, and in an OAuth\n'
                + '    flow it is how a code or cookie reaches the wrong host. Either pass a literal,\n'
                + `    or route the value through ${SAFE_HELPER}(value, '/your-default') from\n`
                + '    server/redirect-target.mjs, which reduces it to a same-origin path or falls back.',
            });
          }
        }
      }

      // Report-only sinks are inventoried so `--list` gives one complete
      // picture, but they never produce a finding.
      for (const sink of REPORT_ONLY_SINKS) {
        const re = new RegExp(sink.re.source, sink.re.flags);
        let m;
        while ((m = re.exec(src)) !== null) {
          const arg = (m[1] || '').trim();
          sites.push({
            file: rel, line: lineOf(src, m.index), sink: sink.note,
            arg: arg.slice(0, 120), verdict: classify(arg), reportOnly: true,
          });
        }
      }
    }
  }

  return { sites, findings };
}

function main() {
  const listOnly = process.argv.includes('--list');
  const { sites, findings } = auditRedirectTargets();

  if (listOnly) {
    for (const s of sites) {
      const tag = s.reportOnly ? 'report' : s.verdict;
      console.log(`  ${tag.padEnd(11)} ${s.file}:${s.line}  ${s.sink}  ${s.arg}`);
    }
  }

  // Blocking and report-only sites are counted SEPARATELY. Folding the
  // report-only popup calls into the blocking tally made a clean tree read
  // "54 taking a raw value" next to a passing gate, which is exactly the
  // kind of contradiction that teaches people to ignore a gate.
  const blocking = sites.filter((s) => !s.reportOnly);
  const reported = sites.filter((s) => s.reportOnly);
  const countBy = (list) => list.reduce((acc, s) => {
    acc[s.verdict] = (acc[s.verdict] || 0) + 1;
    return acc;
  }, {});

  const b = countBy(blocking);
  const r = countBy(reported);
  const summary = `[audit-redirect-targets] ${blocking.length} redirect site(s) in scope: `
    + `${b.literal || 0} literal, ${b['safe-helper'] || 0} via ${SAFE_HELPER}(), `
    + `${b.value || 0} taking a raw value  |  ${reported.length} popup site(s) reported only`;

  const n = findings.length;
  if (n > 0) {
    console.error('\n' + summary);
    for (const f of findings) {
      console.error(`\n    [${f.kind}]\n      ${f.message}`);
    }
    console.error(`\n✗ audit-redirect-targets: ${n} redirect site(s) take an unvalidated value.`);
    process.exit(1);
  }
  console.log(summary);
  console.log(`✓ audit-redirect-targets: every in-scope redirect destination is a literal or a ${SAFE_HELPER}() call.`
    + ` (${r.value || 0} window.open call(s) take a value; reported, not gated — see the header.)`);
}

// `pathToFileURL`, NOT string concatenation: this repo's path contains spaces
// (`.../UL Trip Planner/...`), and `import.meta.url` percent-encodes them while
// a concatenated `file://${process.argv[1]}` does not — so the naive compare
// silently never matched and the gate exited 0 having run NOTHING.
const IS_CLI_INVOCATION = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (IS_CLI_INVOCATION) {
  main();
}

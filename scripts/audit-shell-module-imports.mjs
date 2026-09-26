#!/usr/bin/env node
/**
 * audit-shell-module-imports.mjs — every by-path module request must be
 * answerable in the Vite DEV server.
 * =============================================================================
 *
 * The app shell does not import its root-level ESM entries by package name; it
 * asks for them BY PATH. `src/utils/GlobalCore.html` emits
 * `<script type="module" src="src/utils/Config.mjs">` and the shell's module
 * block does `import '/src/utils/WeatherGrades.mjs'`. A path-requested module
 * has to be answerable in BOTH serving modes, and the two answers live in
 * different files:
 *
 *   outside dev — server/bootstrap/middleware.mjs mounts the build mirror
 *                 (public/src/**), which covers a whole DIRECTORY, so any
 *                 mirrored file is served.
 *   in dev      — nothing covers a directory. `server/bootstrap/vite.mjs`
 *                 registers one explicit `sendRootFile` route per entry, and
 *                 Vite itself will only read a path that `server.fs.allow`
 *                 permits and that the `ul-dev-url-resolve` plugin maps.
 *
 * Missing the dev side does not degrade — it fails silently and totally. Vite
 * answers the read with **403**, a refused import never throws, so the module
 * simply never evaluates: the file's side effects (window.WeatherGrades) never
 * happen and every consumer quietly falls back to a private copy of whatever
 * the module was supposed to own. That is how WeatherGrades.mjs shipped a dev
 * 403 while production was perfect, and how the app looked "unified only in
 * intent". Nothing in the test suite or the other gates noticed, because the
 * URL is a runtime request, not a reference anything resolves at build time.
 *
 * This audit closes that class of bug by making the two dev answers DERIVABLE:
 *
 *   1. Scan the source tree for by-path module requests — a `<script
 *      type="module" src=…>` attribute, a static `import … from '/…'`, a bare
 *      `import '/…'`, or `import('/…')`.
 *   2. Follow each request's STATIC IMPORT CLOSURE. This is the half that is
 *      easy to miss: Config.mjs is requested by path, but the browser only
 *      learns `/src/utils/Theme.mjs` from Config.mjs's own relative
 *      `import { THEME } from './Theme.mjs'`, resolved against the module's
 *      directory. A closure file needs the same allow-list entries as a
 *      directly-requested one, and no by-path scan of the HTML would ever see
 *      it. (Files under public/ are skipped: `public/js` is allow-listed as a
 *      whole directory, so its closure is covered by construction.)
 *   3. Ask the two dev answers whether each URL is actually serviceable —
 *      the resolver plugin is CALLED, not pattern-matched, and the fs.allow
 *      check is the real path-containment test, so a config refactor cannot
 *      silently turn this gate into a no-op.
 *
 * It reads vite.config.mjs as a MODULE (via dynamic import) rather than
 * regexing it, so the gate tracks the real configuration.
 *
 * Fails (exit 1) on any by-path request the dev server cannot answer.
 * Run: npm run audit:shell-module-imports
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VITE_BOOTSTRAP = path.join(ROOT, 'server', 'bootstrap', 'vite.mjs');
const VITE_CONFIG = path.join(ROOT, 'vite.config.mjs');

// Source roots that can ship a by-path request. `fixtures/` holds data, and
// `public/` is build OUTPUT (never scanned as source).
const SOURCE_ROOTS = ['src'];
const SOURCE_EXTENSIONS = new Set(['.html', '.mjs', '.js']);
const SKIP_DIRECTORIES = new Set(['node_modules', 'public', '.git', '.freebuff', '.kilo', 'fixtures']);

// ── Comment stripping ───────────────────────────────────────────────────────
// A by-path request is code; prose that NAMES one is not. src/sw.js and
// src/components/MapView.html both document `/src/utils/Config.mjs` in
// comments, and a gate that reads its own documentation as a finding is worse
// than no gate. `//` is only treated as a comment when it cannot be the tail of
// a URL scheme (`https://` must survive, or a same-line href would be eaten).
function stripComments(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, (match, lead) => lead);
}

// A by-path module request. `src="…"` is relative to the document, so a
// document-root-relative value ("src/utils/Config.mjs") is a path request too.
const REQUEST_PATTERNS = [
  { kind: 'script-src', re: /<script[^>]*\btype\s*=\s*["']module["'][^>]*\bsrc\s*=\s*["']([^"']+)["']/g },
  { kind: 'script-src', re: /<script[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*\btype\s*=\s*["']module["']/g },
  { kind: 'import-from', re: /\bimport\s+[^'"();]*?from\s*["'](\/[^"']+)["']/g },
  { kind: 'import-bare', re: /\bimport\s+["'](\/[^"']+)["']/g },
  { kind: 'import-dynamic', re: /\bimport\s*\(\s*["'](\/[^"']+)["']\s*\)/g }
];

// The closure walk needs the static import SPECIFIERS of a module, including
// relative ones (which become same-origin absolute URLs at runtime).
const STATIC_IMPORT_RE = /\bimport\s+(?:[^'"();]*?from\s*)?["']([^"']+)["']/g;

function walkSourceFiles() {
  const output = [];
  const stack = SOURCE_ROOTS.map((root) => path.join(ROOT, root));
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.') {
        if (SKIP_DIRECTORIES.has(entry.name)) continue;
      }
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(abs);
      } else if (entry.isFile()) {
        const base = entry.name;
        if (base.endsWith('.tests.js') || base.endsWith('.tests.mjs')) continue;
        if (SOURCE_EXTENSIONS.has(path.extname(base))) output.push(abs);
      }
    }
  }
  return output;
}

/** The URL the BROWSER requests, given a raw specifier found in a file. */
function toRequestUrl(specifier) {
  if (/^https?:\/\//i.test(specifier)) return null;   // off-origin, not our problem
  if (specifier.startsWith('/')) return specifier;
  return null;                                        // relative: only meaningful in the closure walk
}

/** Resolve a specifier found in `fromFile` the way the browser would. */
function resolveSpecifier(specifier, fromFile) {
  if (/^https?:\/\//i.test(specifier)) return null;
  if (specifier.startsWith('/')) {
    return { url: specifier, file: path.join(ROOT, specifier.replace(/^\/+/, '')) };
  }
  if (!specifier.startsWith('.')) return null;         // bare specifier: not a by-path request
  const fromDir = path.dirname(path.relative(ROOT, fromFile));
  const url = '/' + path.posix.join(fromDir.split(path.sep).join('/'), specifier);
  return { url, file: path.join(ROOT, url.replace(/^\/+/, '')) };
}

export async function loadDevAnswers() {
  const config = (await import(pathToFileURL(VITE_CONFIG).href)).default;
  const allow = (config.server && config.server.fs.allow) || [];
  const plugins = config.plugins || [];
  const resolver = plugins.find((plugin) => plugin && plugin.name === 'ul-dev-url-resolve');

  // sendRootFile registers a real Express route that answers BEFORE the Vite
  // middleware, so it needs no fs.allow entry at all.
  const bootstrapSource = stripComments(fs.readFileSync(VITE_BOOTSTRAP, 'utf8'));
  const servedDirectly = new Set();
  for (const match of bootstrapSource.matchAll(/sendRootFile\(\s*['"]([^'"]+)['"]/g)) {
    servedDirectly.add(match[1]);
  }

  return { allow, resolver, servedDirectly };
}

function isAllowedPath(allow, absolutePath) {
  return allow.some((entry) => {
    const resolved = path.resolve(ROOT, entry);
    if (resolved === absolutePath) return true;
    const relative = path.relative(resolved, absolutePath);
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  });
}

/**
 * Can the dev server answer this URL? Mirrors the real resolution order:
 * the sendRootFile route first (it pre-empts Vite), then the resolver plugin
 * plus an fs.allow check on whatever it mapped to.
 */
export function diagnoseUrl(url, answers) {
  if (answers.servedDirectly.has(url)) return { ok: true, via: 'sendRootFile' };

  if (!answers.resolver || typeof answers.resolver.resolveId !== 'function') {
    return { ok: false, via: null, why: 'no ul-dev-url-resolve plugin in vite.config.mjs' };
  }
  const mapped = answers.resolver.resolveId(url);
  if (!mapped) {
    return { ok: false, via: null, why: 'ul-dev-url-resolve does not map this URL' };
  }
  const mappedPath = path.resolve(String(mapped));
  if (!fs.existsSync(mappedPath)) {
    return { ok: false, via: null, why: 'resolves to ' + path.relative(ROOT, mappedPath) + ', which does not exist' };
  }
  if (!isAllowedPath(answers.allow, mappedPath)) {
    return { ok: false, via: null, why: 'server.fs.allow does not permit ' + path.relative(ROOT, mappedPath) };
  }
  return { ok: true, via: 'fs.allow' };
}

/**
 * Every by-path module request the dev server cannot answer.
 *
 * Returns `{ requested, findings }`: `requested` maps each discovered URL to the
 * places that ask for it (so a failure names its provenance, and a review can
 * see the closure), `findings` is the subset the dev server would 403.
 */
export async function findUnservableImports() {
  const answers = await loadDevAnswers();
  const findings = [];
  const requested = new Map();   // url -> Set of "file (kind)"

  // 1. Every by-path request in the sources.
  for (const file of walkSourceFiles()) {
    const source = stripComments(fs.readFileSync(file, 'utf8'));
    for (const { kind, re } of REQUEST_PATTERNS) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(source))) {
        // A document-relative src ("src/utils/Config.mjs") resolves against
        // the page root, so normalise it to the absolute URL form.
        const raw = match[1];
        const url = raw.startsWith('/') ? raw : '/' + raw.replace(/^\.\//, '');
        if (!requested.has(url)) requested.set(url, new Set());
        requested.get(url).add(path.relative(ROOT, file) + ' (' + kind + ')');
      }
    }
  }

  // 2. The static-import closure of each request. A relative import inside a
  //    module the shell pulled in by path becomes its own absolute URL, and it
  //    needs the same dev answers — with nothing in the HTML to hint at it.
  const closureSeen = new Set();
  const queue = Array.from(requested.keys());
  while (queue.length) {
    const url = queue.shift();
    if (closureSeen.has(url)) continue;
    closureSeen.add(url);
    const { file } = resolveSpecifier(url, path.join(ROOT, 'index.html'));
    if (!file || !fs.existsSync(file)) continue;
    // public/** is allow-listed by whole directory, so its closure is covered
    // by construction — walking ~130 mirrored modules would prove nothing.
    const insidePublic = path.relative(path.join(ROOT, 'public'), file);
    if (insidePublic === '' || (!insidePublic.startsWith('..') && !path.isAbsolute(insidePublic))) continue;
    const source = stripComments(fs.readFileSync(file, 'utf8'));
    STATIC_IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = STATIC_IMPORT_RE.exec(source))) {
      const resolved = resolveSpecifier(match[1], file);
      if (!resolved) continue;
      if (requested.has(resolved.url)) continue;
      requested.set(resolved.url, new Set([path.relative(ROOT, file) + ' (static import of ' + match[1] + ')']));
      queue.push(resolved.url);
    }
  }

  // 3. Ask the dev server about each one.
  for (const [url, origins] of Array.from(requested.entries()).sort()) {
    const verdict = diagnoseUrl(url, answers);
    if (verdict.ok) {
      if (process.env.AUDIT_VERBOSE) console.log('  ok   ' + url + '  [' + verdict.via + ']');
    } else {
      findings.push({ url, origins: Array.from(origins), why: verdict.why });
    }
  }

  return { requested, findings, answers };
}

async function main() {
  const { requested, findings } = await findUnservableImports();

  if (findings.length) {
    console.log('[audit:shell-module-imports] FAIL — ' + findings.length + ' by-path module request(s) the dev server cannot answer:');
    for (const finding of findings) {
      console.log('  • ' + finding.url);
      console.log('      ' + finding.why);
      console.log('      requested by: ' + finding.origins.join('; '));
    }
    console.log('');
    console.log('  A by-path module request needs at least ONE working dev answer. Measured on a');
    console.log('  real dev server: sendRootFile alone serves it, fs.allow + ul-dev-url-resolve');
    console.log('  alone serve it, and with NEITHER Vite answers 403 — and because a refused');
    console.log('  import never throws, the module simply never evaluates. To fix, add the URL to');
    console.log('  the one list that fits:');
    console.log('    • server/bootstrap/vite.mjs — sendRootFile(\'' + findings[0].url + '\', …)');
    console.log('      (serves from live source, and answers before Vite is consulted at all)');
    console.log('    • or vite.config.mjs — server.fs.allow + the ul-dev-url-resolve branch');
    console.log('  Outside dev it is already served by the public/src mirror mount; the build');
    console.log('  mirror list in vite.config.mjs is the third place to keep in step.');
    process.exit(1);
  }

  console.log('[audit:shell-module-imports] OK — ' + requested.size +
    ' by-path module request(s), all answerable by the dev server');
}

// Only act as a CLI when invoked directly; the companion test imports the
// finder instead (`scripts/audit-shell-module-imports.tests.mjs`), matching
// scripts/audit-map-entrypoint.tests.mjs.
const invokedDirectly = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error('[audit:shell-module-imports] ERROR:', error && error.message ? error.message : error);
    process.exit(1);
  });
}

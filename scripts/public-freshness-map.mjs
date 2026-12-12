/**
 * scripts/public-freshness-map.mjs
 * --------------------------------
 * The source → served mapping that `scripts/check-public-freshness.mjs` reads.
 *
 * WHY THIS EXISTS
 * ===============
 * `public/` is generated output (AGENTS.md §1.2) and is NOT tracked (the repo's
 * `.gitignore` ignores `public/*`) — so a source fixed in `src/` or `js/` whose
 * `public/` copy was never re-emitted ships the OLD file to whatever serves a
 * built tree. Nothing in the toolchain noticed: the audits read `src/`, the
 * tests read `src/`, and the served copy is a different file. This module
 * states, in one place, which served file comes from which source(s), so the
 * gate can compare them and fail loudly instead of shipping stale bytes.
 *
 * HOW FRESHNESS IS DECIDED
 * ========================
 * CONTENT, not clocks. A plain mtime comparison cannot survive a fresh clone:
 * `git checkout` stamps every file with the checkout time in index order, so
 * `src/` routinely lands a second after `public/` and the whole tree would read
 * as stale on a machine that just cloned it. Two content rules replace it:
 *   • a byte-identical mirror is compared to its source directly (equal bytes =
 *     fresh, different bytes = diverged, whatever the timestamps say);
 *   • everything whose bytes the build REWRITES or COMPOSES is compared against
 *     `scripts/public-freshness-manifest.json`, a record the build writes
 *     holding each artifact's input list and content hashes. A copy that no
 *     longer matches its recorded inputs was not rebuilt after that edit —
 *     order-independent, clone-proof, and it also catches the case mtimes can
 *     never see: a stale artifact COMMITTED in the same change as its source.
 *
 * The copy inventory mirrors `vite.config.mjs`'s `ul-static-files` plugin (the
 * builder) and `server/build-legacy-pipeline.js` (the legacy builder), which
 * stay the source of truth for WHAT is built. Nothing here writes a file: this
 * is a read-only description, and the gate keeps it honest from both sides —
 * a rule whose destination has no source is a MISSING pair, and a served file
 * no rule claims is an ORPHAN (see `findServedOrphans`).
 *
 * THREE KINDS OF PAIR
 * ===================
 *   • `mirror`   — a byte-identical copy (js/ → public/js/, panels, widgets,
 *                  services, stores, utils, vendor, assets). Staleness is a plain
 *                  mtime comparison, and the content should match byte for
 *                  byte too (except the few `transformed` ones).
 *   • `composed` — an artifact the builder COMPOSES from many inputs (the 5
 *                  HTML bundles, the 3 lazy fragments, theme.css). Its inputs
 *                  are an include closure, so the newest input decides.
 *   • `generated`— a generated SOURCE (Styles.html from its partials, the
 *                  plugin catalogue from its fixture). Same bug one hop
 *                  earlier: a stale generated source silently feeds the
 *                  artifact that embeds it.
 *
 * mtime, not content, is the right signal for the last two: the builder
 * rewrites them wholesale, so "the output is older than its newest input"
 * means "the build did not run after that edit". For mirrors the gate checks
 * content as well, because a copy is supposed to be identical.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// The build's own comment pass, so an include written as documentation (many
// source files spell the directive out in a JSDoc/HTML-header example) is NOT
// mistaken for a real input. Reusing the pipeline's helper — the same one
// scripts/audit-html-orphans.mjs uses — is what keeps this scan honest
// without re-implementing comment parsing.
import { escapeIncludeDirectivesInComments } from '../server/legacy/template-strip-helpers.mjs';

/** Project root — derived from THIS file, never from `process.cwd()`, so the
 *  gate behaves the same from any working directory (npm scripts, CI, IDE). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Directories the `js/` mirror never walks into. Mirrors the build's own
 *  SKIP_DIRS (vite.config.mjs `walkJs` + scripts/sync-esm-mirrors.mjs) so the
 *  gate and the builders agree on what counts as canonical source. */
export const SKIP_DIR_NAMES = new Set(['node_modules', '.git', 'dist', 'fixtures', '.vscode', '.kilo', '.freebuff']);

const isTestFile = (name) => /\.tests\.js$/.test(name);
const isDotFile = (name) => name.startsWith('.');

/** Every file under `dirRel`, as root-relative POSIX paths. Symlinks are
 *  skipped (the builders skip them too — following one is how a recursive copy
 *  can loop), dotfiles are skipped (`.DS_Store` is not built output), and
 *  `filter` gets the file name only. Missing directories yield nothing: a rule
 *  pointing at a moved directory shows up as MISSING/OFFSET pairs, not a
 *  crash. */
export function walkFiles(dirRel, { filter = null, skipDirNames = SKIP_DIR_NAMES } = {}) {
  const abs = path.join(ROOT, dirRel);
  if (!fs.existsSync(abs)) return [];
  const out = [];
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir)) {
      if (isDotFile(name)) continue;
      const childAbs = path.join(dir, name);
      let stat;
      try { stat = fs.lstatSync(childAbs); } catch (_) { continue; }
      if (stat.isSymbolicLink()) continue;
      const childRel = rel ? rel + '/' + name : name;
      if (stat.isDirectory()) {
        if (skipDirNames.has(name)) continue;
        walk(childAbs, childRel);
      } else if (stat.isFile() && (!filter || filter(name))) {
        out.push(childRel);
      }
    }
  };
  // Paths come back ROOT-relative (`public/js/x.mjs`, `js/views/y.mjs`) so every
  // caller can feed them straight into mtime/bytes lookups and set-compare them
  // against a pair's `dest` without a second prefixing convention.
  walk(abs, dirRel.replace(/\/$/, ''));
  return out;
}

/**
 * The mirror rules, in the builder's order. `from`/`to` are root-relative
 * directories; `mode` is 'tree' (recurse) or 'flat' (top level only).
 *   • `exts`   — which source extensions are copied.
 *   • `only`   — an explicit name list (the builder publishes a SUBSET of the
 *                source directory under this destination).
 *   • `transformed` — the builder rewrites the bytes (stripEsmKeywords), so the
 *                gate compares mtimes only.
 */
export const MIRROR_RULES = [
  // js/** → public/js/** (recursive; the runtime ESM + classic module mirror).
  { from: 'js', to: 'public/js', mode: 'tree', exts: ['.js', '.mjs'] },
  // Panels/widgets/services/utils/components are REAL ESM modules imported by URL,
  // so each lives in its own mirror directory rather than in the inline module block.
  { from: 'src/panels', to: 'public/js/panels', mode: 'flat', exts: ['.mjs'] },
  { from: 'src/views/widgets', to: 'public/js/widgets', mode: 'flat', exts: ['.mjs'] },
  { from: 'src/services', to: 'public/js/services', mode: 'tree', exts: ['.mjs'] },
  { from: 'src/stores', to: 'public/js/stores', mode: 'flat', exts: ['.mjs'] },
  { from: 'src/utils', to: 'public/js/utils', mode: 'flat', exts: ['.mjs'] },
  { from: 'src/components', to: 'public/js/components', mode: 'flat', exts: ['.mjs'] },
  { from: 'Utils', to: 'public/Utils', mode: 'flat', exts: ['.mjs'] },
  // The one /src/ URL surface the shell requests verbatim (see AGENTS.md §1.2):
  // a PUBLISHED SUBSET of src/utils, served from its own path shape.
  { from: 'src/utils', to: 'public/src/utils', mode: 'flat', exts: ['.mjs'], only: ['Config.mjs', 'Theme.mjs', 'WeatherGrades.mjs'] },
  // Vendored runtime assets (Leaflet, the Open-Meteo layer) — copied whole.
  { from: 'src/vendor', to: 'public/vendor', mode: 'tree' },
  // Hand-editable source assets (SVGs, fonts, the import guide) — copied whole.
  { from: 'src/assets', to: 'public/assets', mode: 'tree' },
  // Brand SVGs live at the repo root `assets/`; the named set is what the
  // builder copies, so each one must have a served copy.
  {
    from: 'assets',
    to: 'public/assets',
    mode: 'flat',
    only: ['robot.svg', 'support robot.svg', 'world robot.svg', 'start trip.svg', 'logo.svg',
      'dashboard - full robot.svg', 'widget robot.svg'],
  },
  // The rest of the root `assets/` tree — favicons, OG images, fonts, the web
  // manifest, the import-guide SVGs. The builder does NOT copy these (only the
  // brand set above), so their served copies were placed once and are refreshed
  // by hand; without this rule an edit to `assets/favicon.svg` would never
  // reach the browser and nothing would say so. `publishedOnly` keeps the rule
  // honest about the files that deliberately do not ship (README.md, the
  // favicon data-uri scratch file): when a root asset IS published, its served
  // copy must not be older than it.
  { from: 'assets', to: 'public/assets', mode: 'tree', publishedOnly: true },
];

/** Single-file mirrors: [source, destination, opts?]. */
export const FILE_MIRRORS = [
  ['_redirects', 'public/_redirects'],
  // `stamped`: the build appends a `// build: <stamp>` line to the served copy so
  // the browser sees new worker bytes and reinstalls (a service worker only
  // updates when its script changes — see vite.config.mjs). The pair is still a
  // mirror: it is compared after that one trailing line is removed.
  ['src/sw.js', 'public/sw.js', { stamped: true }],
  ['src/presenters/PluginsPresenter.js', 'public/src/presenters/PluginsPresenter.js'],
  // The compatibility URL keeps its classic-script name while its payload is
  // generated from the canonical ESM source (stripEsmKeywords) — mtime only.
  ['src/legacy/ApiKeyManager.mjs', 'public/ApiKeyManager.js', { transformed: true }],
];

/**
 * Composed artifacts: the builder reads these INPUTS and emits one output.
 * `entry` is the file the include walk starts from; `withFixtures` adds every
 * `fixtures/*.json5` single-source-of-truth (inlined into the bundle by the
 * pipeline) — the landing page skips them, exactly as the builder does.
 * The 5 entries + 1 fragment mirror `vite.config.mjs` HTML_BUNDLES and
 * `server/build-legacy-pipeline.js` FRAGMENTS (the authority for both — a
 * pair this list declares but no builder emits is a blind spot the gate
 * reports as "could not be compared", never as a pass).
 *
 * `public/fragments/all-gear-manager.html` was removed from here: the gear
 * closet was migrated to `src/legacy/AllGearManagerComponent.mjs`, which is
 * inlined into the main module block, and `src/components/AllGearManager.html`
 * is no longer included by `index-shell.html` nor listed in the builder's
 * FRAGMENTS, so nothing requests or produces that fragment. Declaring the pair
 * anyway made the gate report a MISSING served copy forever. The dead source
 * file is left on disk deliberately: retiring it is a separate change, and a
 * tracked file this writer did not create is not this gate's to remove.
 */
export const COMPOSED = [
  { out: 'public/index.html', entry: 'src/views/index-shell.html', withFixtures: true },
  { out: 'public/landing.html', entry: 'src/views/Landing.html', withFixtures: false },
  { out: 'public/modals.html', entry: 'src/controllers/ModalsController.html', withFixtures: true },
  { out: 'public/environment.html', entry: 'src/views/EnvironmentView.html', withFixtures: true },
  { out: 'public/import-dialog.html', entry: 'src/components/ImportDialog.html', withFixtures: true },
  { out: 'public/fragments/map-view.html', entry: 'src/components/MapView.html' },
  // theme.css is emitted by scripts/build-theme-css.mjs into
  // proposal/styles/theme.css and then mirrored — so the SOURCE of truth is
  // the Theme module, and a `vite build` that skips `build:theme` leaves a
  // stale stylesheet behind (exactly the class of bug this gate is for).
  // `proposal/styles/theme.css` is deliberately NOT listed: it is that build's
  // OWN output (an intermediate), so hashing it would make this artifact look
  // stale every time anything re-emits it — `scripts/build-theme-css.tests.js`
  // does exactly that, concurrently, under `node --test`.
  {
    out: 'public/styles/theme.css',
    inputs: ['src/utils/Theme.mjs', 'scripts/build-theme-css.mjs'],
  },
];

/**
 * Generated SOURCES: a source file that a `build:*` script writes. They are
 * inputs to the composed artifacts above, so a stale one is the same bug one
 * hop earlier (`Styles.html` is embedded in index.html; the plugin catalogue is
 * embedded in index.html and modals.html).
 */
export const GENERATED_SOURCES = [
  { out: 'src/styles/Styles.html', inputs: ['src/styles/styles', 'scripts/rebuild-styles.mjs'] },
  {
    out: 'src/components/PluginCatalog.generated.html',
    inputs: ['fixtures/plugin-surfaces.json5', 'scripts/build-plugin-catalog.mjs'],
  },
];

/** Include directives that sweep WHOLE directories into a bundle, keyed by the
 *  included file. `src/styles/Styles.html` is the generated composition of the
 *  partials, so editing a partial must rebuild the bundle that embeds it. */
const INCLUDED_DIR_SOURCES = {
  'src/styles/Styles.html': ['src/styles/styles'],
};

/** Extra file inputs for a specific INCLUDED file (the generated sources it is
 *  composed from, e.g. the plugin catalogue's fixture). */
const INCLUDED_FILE_SOURCES = {
  'src/components/PluginCatalog.generated.html': ['fixtures/plugin-surfaces.json5'],
};

// The leading `<` is REQUIRED: `escapeIncludeDirectivesInComments` rewrites a
// comment example to `&lt;?!= include('X') ?>`, and demanding the raw `<`
// prefix is what stops that escaped text from matching (the build's own regex
// and scripts/audit-html-orphans.mjs both rely on this).
const INCLUDE_DIRECTIVE_RE = /<\?!= include\(['"]([^'"]+)['"]\)/g;

// Candidate suffixes for a target, in the order
// scripts/audit-html-orphans.mjs tries them. The build itself only falls back
// to `.html` (AGENTS.md §1.3), but the source tree also carries extensionless
// includes naming `.mjs`/`.js` files — the gate must see those as inputs too.
const INCLUDE_EXT_FALLBACKS = ['.html', '.mjs', '.js'];

/**
 * Resolve one `include('X')` target to a real file, root-relative.
 *
 * Every candidate is tried REGARDLESS of `path.extname()`, because a target
 * such as `src/components/PluginCatalog.generated` has a non-empty extension
 * (`.generated`) and still needs the `.html` fallback — that being exactly the
 * file `npm run build:plugins` writes. Order: literal path, then the suffixes.
 */
export function resolveIncludeTarget(target) {
  const candidates = [target];
  for (const ext of INCLUDE_EXT_FALLBACKS) candidates.push(target + ext);
  for (const rel of candidates) {
    const abs = path.join(ROOT, rel);
    try {
      if (fs.statSync(abs).isFile()) return rel;
    } catch (_) { /* keep trying */ }
  }
  return null;
}

/**
 * Walk the include graph from `entryRel`, returning every file the bundle
 * embeds (plus the directory/file sources the included generated files are
 * composed from). Nested resolution only follows HTML — an included `.mjs` is
 * inlined verbatim by the pipeline, so it has no further includes of its own.
 * Unresolved targets are returned rather than thrown: the gate reports them,
 * and its test asserts the real entries resolve completely (a silent miss here
 * would be a silent blind spot in the freshness check).
 */
export function collectIncludeClosure(entryRel) {
  const files = new Set();
  const unresolved = new Set();
  const visit = (rel) => {
    if (files.has(rel)) return;
    files.add(rel);
    for (const dir of INCLUDED_DIR_SOURCES[rel] || []) {
      for (const f of walkFiles(dir)) files.add(f);
    }
    for (const f of INCLUDED_FILE_SOURCES[rel] || []) files.add(f);
    if (!/\.html?$/i.test(rel)) return;
    let content;
    try { content = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (_) { return; }
    // Comments first (see INCLUDE_DIRECTIVE_RE), then matchAll over the escaped
    // text — `matchAll` takes its own iterator, so recursion into `visit()`
    // cannot clobber the outer scan the way a shared /g regex would (index
    // state is shared, and re-entering rewinds it mid-iteration).
    const scanned = escapeIncludeDirectivesInComments(content);
    for (const m of scanned.matchAll(INCLUDE_DIRECTIVE_RE)) {
      const resolved = resolveIncludeTarget(m[1]);
      if (!resolved) { unresolved.add(m[1]); continue; }
      visit(resolved);
    }
  };
  visit(entryRel);
  return { files: Array.from(files).sort(), unresolved: Array.from(unresolved).sort() };
}

/** Is this source file one the builder ships? (extension + not a test file) */
const matchesExts = (name, exts) => (exts || []).some((ext) => name.endsWith(ext));

/**
 * Expand a rule into concrete [source, destination] pairs.
 * Returns root-relative POSIX paths for both sides.
 */
export function expandRule(rule) {
  const files = rule.mode === 'tree'
    ? walkFiles(rule.from, { filter: (n) => !isTestFile(n) && (rule.exts ? matchesExts(n, rule.exts) : true) })
    : (() => {
      const abs = path.join(ROOT, rule.from);
      if (!fs.existsSync(abs)) return [];
      return fs.readdirSync(abs)
        .filter((n) => !isDotFile(n) && !isTestFile(n)
          && fs.statSync(path.join(abs, n)).isFile()
          && (rule.exts ? matchesExts(n, rule.exts) : true))
        .sort();
    })();
  return files
    .filter((rel) => (rule.only ? rule.only.includes(path.posix.basename(rel)) : true))
    .map((rel) => ({
      // A tree rule keeps the path below `from`; a flat rule publishes the
      // basename (the builders are flat here on purpose — see the ESM mirror
      // comment in vite.config.mjs).
      source: rule.mode === 'tree' ? rel : rule.from + '/' + path.posix.basename(rel),
      dest: rule.mode === 'tree'
        ? rule.to + '/' + rel.slice(rule.from.length).replace(/^\//, '')
        : rule.to + '/' + path.posix.basename(rel),
    }))
    // `publishedOnly` rules compare a source against a served copy that ALREADY
    // exists — they never report MISSING, because the builder decides what
    // ships from that directory (see the root assets rule).
    .filter((pair) => !rule.publishedOnly || fs.existsSync(path.join(ROOT, pair.dest)));
}

/** Every pair the gate checks: mirrors first (byte-comparable), then composed
 *  artifacts and generated sources (mtime against their newest input). */
export function buildPairs() {
  const pairs = [];
  for (const rule of MIRROR_RULES) {
    for (const { source, dest } of expandRule(rule)) {
      pairs.push({ kind: 'mirror', block: 'mirror', source, dest, contents: true, fix: 'npm run build' });
    }
  }
  for (const [source, dest, opts] of FILE_MIRRORS) {
    const transformed = !!(opts && opts.transformed);
    pairs.push({
      kind: 'mirror', block: 'mirror', source, dest,
      contents: !transformed, stamped: !!(opts && opts.stamped), fix: 'npm run build',
      // A transformed mirror cannot be byte-compared (the build rewrites it),
      // so it is judged by provenance like a composed artifact — which means it
      // must carry an `inputs` list, not just `source`, or its record would
      // hold nothing to compare and a fixed source could go unnoticed.
      inputs: transformed ? [source] : undefined,
    });
  }
  for (const item of COMPOSED) {
    let inputs;
    if (item.entry) {
      const closure = collectIncludeClosure(item.entry);
      inputs = closure.files.slice();
      if (item.withFixtures) inputs.push(...walkFiles('fixtures', { filter: (n) => n.endsWith('.json5') }));
    } else {
      inputs = item.inputs.slice();
    }
    // A directory input means "everything under it" (a generated source's
    // composition parts); expand before comparing mtimes.
    const expanded = inputs.flatMap((rel) => {
      const abs = path.join(ROOT, rel);
      try {
        return fs.statSync(abs).isDirectory() ? walkFiles(rel) : [rel];
      } catch (_) { return []; }
    });
    pairs.push({
      kind: 'composed', block: 'composed', dest: item.out, inputs: expanded,
      contents: false, fix: item.out.endsWith('theme.css') ? 'npm run build:theme && npm run build' : 'npm run build',
    });
  }
  for (const item of GENERATED_SOURCES) {
    const expanded = item.inputs.flatMap((rel) => {
      const abs = path.join(ROOT, rel);
      try {
        return fs.statSync(abs).isDirectory() ? walkFiles(rel) : [rel];
      } catch (_) { return []; }
    });
    pairs.push({
      kind: 'generated', block: 'generated', dest: item.out, inputs: expanded, contents: false,
      fix: item.out.endsWith('Styles.html') ? 'npm run sync:styles' : 'npm run build:plugins',
    });
  }
  return pairs;
}

/**
 * The build-written provenance record. It lives beside the gate (the repo's
 * convention for a baseline the audit reads) rather than in `public/`, so a
 * deployment does not serve a map of the repo's own source paths.
 */
export const MANIFEST_PATH = 'scripts/public-freshness-manifest.json';

/** Hashes are truncated to 16 hex chars: enough that a changed byte cannot
 *  collide, short enough that the manifest stays readable in review. */
const HASH_LEN = 16;

/**
 * Extensions whose bytes are TEXT. Line endings are normalized inside these
 * before hashing (see `hashFile`); everything else — images, fonts, archives,
 * wasm — is hashed byte for byte, because a 0D 0A pair is data there and
 * rewriting it would corrupt it.
 */
const TEXT_EXTENSIONS = new Set([
  '.css', '.csv', '.htm', '.html', '.js', '.json', '.json5', '.jsx', '.map',
  '.md', '.mjs', '.cjs', '.svg', '.ts', '.tsx', '.txt', '.webmanifest', '.xml',
  '.yaml', '.yml',
]);

/** CRLF → LF, byte-wise (no decode/encode, so nothing can be re-encoded). */
function normalizeEol(bytes) {
  if (bytes.indexOf(13) < 0) return bytes; // no CR anywhere: already normalized
  const out = Buffer.allocUnsafe(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (byte === 13 && bytes[i + 1] === 10) continue; // drop the CR of a CRLF pair
    out[n++] = byte;
  }
  return out.subarray(0, n);
}

/**
 * sha256 of a file's content, or null when it is missing/unreadable.
 *
 * CONTENT, not bytes: a text file's line endings are normalized first, because
 * whether a worktree is CRLF or LF is decided by the checkout, not by the code.
 * This repo has no `.gitattributes` and Git's Windows default is
 * `core.autocrlf=true`, so every text file in a Windows worktree sits at CRLF
 * while the record was stamped from LF blobs — hashing raw bytes made every
 * untouched input read as `[edited]` and turned this gate, which is blocking in
 * `check:all`, into a failure on a tree nobody had edited. Normalizing BOTH
 * sides is what makes the comparison mean "this source changed since the build":
 * a line-ending-only rewrite is a checkout artifact, and it can neither hide a
 * real edit (every other byte still counts) nor fake one.
 */
export function hashFile(relOrAbs) {
  const abs = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(ROOT, relOrAbs);
  try {
    const bytes = fs.readFileSync(abs);
    const content = TEXT_EXTENSIONS.has(path.extname(abs).toLowerCase()) ? normalizeEol(bytes) : bytes;
    return createHash('sha256').update(content).digest('hex').slice(0, HASH_LEN);
  } catch (_) { return null; }
}

/**
 * Pairs whose freshness is decided by PROVENANCE rather than by a direct byte
 * comparison: a `transformed` mirror (the build rewrites its bytes) and every
 * composed / generated artifact (its bytes are a composition, so there is no
 * single source file to compare against).
 */
export function provenancePairs(pairs) {
  const all = pairs || buildPairs();
  return all.filter((p) => p.kind !== 'mirror' || !p.contents);
}

/**
 * Content fingerprint of one artifact: every input by path AND hash (sorted, so
 * the result is deterministic), plus the artifact's own bytes when asked. The
 * input SET is part of the fingerprint on purpose — a new include, a new
 * partial, or a deleted fixture changes the artifact too, and a hash-only
 * comparison would miss it.
 */
export function fingerprintOf(pair, { includeDest = false } = {}) {
  const inputs = {};
  for (const rel of Array.from(new Set(pair.inputs || [])).sort()) {
    const h = hashFile(rel);
    if (h) inputs[rel] = h;
  }
  const out = { inputs };
  if (includeDest) out.dest = hashFile(pair.dest);
  return out;
}

/** The manifest the build writes (pure — nothing here touches disk). */
export function buildManifest(pairs) {
  const entries = {};
  for (const pair of provenancePairs(pairs)) {
    const fp = fingerprintOf(pair, { includeDest: true });
    entries[pair.dest] = {
      kind: pair.kind,
      fix: pair.fix,
      dest: fp.dest,
      inputs: fp.inputs,
    };
  }
  return { version: 1, entries };
}

/** Read the manifest; null when it is absent or unreadable. */
export function readManifest() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_PATH), 'utf8'));
    return raw && raw.version === 1 && raw.entries ? raw : null;
  } catch (_) { return null; }
}

/**
 * Write the manifest, but ONLY when its content changes. A `vite build --watch`
 * rebuilds on every keystroke, and rewriting an identical file would leave a
 * permanently modified file in `git status` for a dev who changed nothing.
 * Returns `{ written, entries }`.
 */
export function writeManifest({ pairs } = {}) {
  const manifest = buildManifest(pairs);
  const abs = path.join(ROOT, MANIFEST_PATH);
  const next = JSON.stringify(manifest, null, 2) + '\n';
  let prev = null;
  try { prev = fs.readFileSync(abs, 'utf8'); } catch (_) { prev = null; }
  if (prev === next) return { written: false, entries: Object.keys(manifest.entries).length };
  fs.writeFileSync(abs, next, 'utf8');
  return { written: true, entries: Object.keys(manifest.entries).length };
}

/**
 * What changed between a recorded fingerprint and the tree right now. Returns
 * one row per input that was added, removed or edited, so the gate can name the
 * edit instead of printing a timestamp comparison nobody can act on.
 */
export function diffFingerprint(recorded, current) {
  const changes = [];
  const rec = (recorded && recorded.inputs) || {};
  const cur = (current && current.inputs) || {};
  for (const rel of Object.keys(cur)) {
    if (!(rel in rec)) changes.push({ input: rel, change: 'added' });
    else if (rec[rel] !== cur[rel]) changes.push({ input: rel, change: 'edited' });
  }
  for (const rel of Object.keys(rec)) {
    if (!(rel in cur)) changes.push({ input: rel, change: 'removed' });
  }
  return changes.sort((a, b) => a.input.localeCompare(b.input));
}

/** mtime in ms, or null when the path does not exist. */
export function mtimeOf(relOrAbs) {
  const abs = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(ROOT, relOrAbs);
  try { return fs.statSync(abs).mtimeMs; } catch (_) { return null; }
}

/** Read a file as a Buffer, or null when it is missing/unreadable. */
export function bytesOf(relOrAbs) {
  const abs = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(ROOT, relOrAbs);
  try { return fs.readFileSync(abs); } catch (_) { return null; }
}

/**
 * Served files that NO pair claims. `emptyOutDir: false` means a renamed or
 * deleted source leaves its old copy in `public/` forever, where it is still
 * served — the reverse half of the staleness question, and the reason a served
 * URL can outlive its source with nobody noticing.
 */
export function findServedOrphans(pairs, { ignore = [] } = {}) {
  const claimed = new Set(pairs.map((p) => p.dest));
  const served = walkFiles('public');
  return served.filter((rel) => !claimed.has(rel) && !ignore.includes(rel)).sort();
}

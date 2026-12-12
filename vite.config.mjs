/**
 * Vite configuration — Tier 1 toolchain migration
 * ===============================================
 *
 * Goal: replace the custom `node server/build-html.js` build script
 * with `vite build`, producing functionally equivalent output for the
 * 5 entry HTMLs + 2 lazy-loaded fragments + static asset copies.
 *
 * Architecture
 * ------------
 * The HTML pipeline (resolve `<?!= include('X') ?>` directives, strip
 * the 3 heavy lazy-loadable components, inline the 5 JSON5 SOTs) lives
 * entirely in `server/build-html.js`. This config wires those helpers
 * into Vite plugins.
 *
 * Vite is BUILD-ONLY in Phase 1A. The dev server is `node
 * server/server.js` (with `nodemon` for restart-on-change). The
 * `npm run dev` script runs `vite build --watch` in parallel with
 * `nodemon server/server.js` so source changes trigger a rebuild +
 * server restart automatically. A Vite dev server (port 5173) is a
 * Phase 2 deliverable: it needs the cookie-scoping problem solved
 * (browser doesn't send the Node session cookie to a different port).
 *
 * Build output goes to `public/` (with `emptyOutDir: false` so existing
 * static assets like `_redirects` and `assets/` are preserved). The
 * `closeBundle` hook handles the static asset copies.
 *
 * Why explicit emitFile for HTMLs
 * ------------------------------
 * Vite's multi-page `rollupOptions.input` uses the SOURCE HTML's
 * basename as the output filename (e.g. `Dialog.html` → `Dialog.html`),
 * not the input key. To get the legacy build's filenames
 * (`Dialog.html` → `index.html`, etc.), we take the HTMLs OUT of
 * `rollupOptions.input` and emit them as assets via `this.emitFile`
 * with the desired filename. A dummy `scripts/vite-noop.js` (moved out
 * of the project root to avoid URL collision with user-facing routes)
 * satisfies Vite's requirement that `input` is non-empty.
 */

import { defineConfig } from 'vite';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
// The source → served inventory + the build record `check:public-freshness`
// reads. This build is the only thing that knows WHICH sources produced the
// served bytes, so it records them here (see Plugin 4 below).
import { writeManifest } from './scripts/public-freshness-map.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
// vite.config.mjs lives at the project root, so __dirname IS the project root.
const projectRoot = path.dirname(__filename);

// Pull helpers from the legacy build script. The require.main check in
// build-html.js means this does NOT trigger a build at config-load
// time — it just gives us the helper functions.
const {
  resolveBundleFromString,
  resolveIncludes,
  FRAGMENTS,
  COMPONENTS_DIR,
  PUBLIC_DIR,
  stripEsmKeywords,
  escapeIncludeDirectivesInComments
} = require('./server/build-legacy-pipeline.js');

// The build stamp: a content hash over every source the build serves, injected
// into each HTML bundle so a running tab can report which build it loaded
// (scripts/build-stamp.mjs for the rationale — the short version is that an ES
// module is never re-fetched in an open page, so a stale tab is invisible
// without it). `require` of an ESM module works here because the module has no
// top-level await, and the whole thing is wrapped: a config that cannot load
// the stamp still builds, it just does not stamp.
let buildStampModule = null;
try {
  buildStampModule = require('./scripts/build-stamp.mjs');
} catch (_) {
  buildStampModule = null;
}

// 5 entry HTMLs. Each is read at build start, run through
// resolveBundleFromString, and emitted as an asset with the desired
// output filename. The `output` field here MUST match the legacy
// build's filename so the existing public/ URL surface stays
// stable.
const HTML_BUNDLES = [
  { input: 'src/views/index-shell.html',            output: 'index.html',         skipSOTs: false },
  { input: 'src/views/Landing.html',                output: 'landing.html',       skipSOTs: true  },
  { input: 'src/controllers/ModalsController.html',          output: 'modals.html',        skipSOTs: false },
  { input: 'src/views/EnvironmentView.html',  output: 'environment.html',   skipSOTs: false },
  { input: 'src/components/ImportDialog.html', output: 'import-dialog.html', skipSOTs: false }
];

// ──────────────────────────────────────────────────────────────────
// Plugin 1: HTML emission (buildStart + generateBundle, build only)
// ──────────────────────────────────────────────────────────────────
//
// `buildStart` reads all 5 source HTMLs and runs each through
// `resolveBundleFromString` (strips the 3 heavy includes, resolves
// remaining nested includes, inlines the 5 JSON5 SOTs). The resolved
// content is stashed on the IIFE-scoped `resolvedHtmls` for the
// `generateBundle` hook to emit with the correct filename.
//
// The IIFE pattern (state in a closure, NOT on `this`) is critical:
// Vite's plugin context (`this`) does not reliably preserve custom
// property assignments between hooks in v6 — `this.resolvedHtmls = {}`
// in `buildStart` can come back as `undefined` in `generateBundle`.
// The closure is module-scoped so it survives across hooks within a
// single build, and is reset on every `buildStart` so watch-mode
// rebuilds don't leak state from a prior build.
//
// P0.1 PR-N: every HTML entry also gets a
// `<link rel="stylesheet" href="styles/theme.css">` tag injected
// into <head> immediately before resolution completes, so the
// generated `public/styles/theme.css` (mirrored by
// `ul-static-files.closeBundle` from `src/styles/theme.css`)
// loads BEFORE `Styles.html` and any component-level <style>
// blocks. This is the single load-bearing dependency for the
// `--palette-*` / `--semantic-*` / `--gear-*-color` /
// `--atmosphere-*` / `--viz-*-*` design tokens emitted by
// `scripts/build-theme-css.mjs`. Fragments don't get the injection
// (they inherit styles from the parent page).
const htmlEmitPlugin = (() => {
  let resolvedHtmls = null;
  let appMode = 'development';
  return {
    name: 'ul-html-emit',
    apply: 'build',
    configResolved(config) {
      appMode = config.isProduction ? 'production' : (config.mode || 'development');
    },
    buildStart() {
      resolvedHtmls = {};
      // P0.1 PR-N: theme.css link injected right before </head> if
      // present. Implemented as a string replace rather than a parser
      // walk because (a) the replace target is unambiguous (</head>
      // appears exactly once per HTML entry), (b) AST manipulation
      // would force a parser dependency for zero functional gain,
      // (c) the existing build pipeline already does string-level
      // include resolution so this matches the prevailing style.
      // Guarded by `.includes('</head>')` so the worst-case silent
      // failure is "no token CSS available" — never a broken page.
      const THEME_LINK = '<link rel="stylesheet" href="styles/theme.css">';
      // PR-R5.8: app-mode stamp so the client logger
      // (src/utils/Logger.mjs → resolveLevel) can suppress info/debug in
      // production builds. `config.isProduction` is Vite's canonical build
      // mode flag (true for the default `vite build` regardless of any
      // ambient NODE_ENV); `configResolved` fires before `buildStart`.
      // Dev-server renders (via server/legacy/render-template.mjs)
      // intentionally have no stamp.
      const APP_MODE_STAMP = `<script>window.__APP_MODE=${JSON.stringify(appMode)};</script>`;
      // WHICH BUILD IS THIS TAB? A content hash over every source the build
      // serves (scripts/build-stamp.mjs, reading the same pair inventory the
      // freshness gate verifies). Injected here, before the output is written,
      // so it describes the build being produced rather than the previous one.
      //
      // It exists because an ES module is never re-fetched in an open page: a
      // tab open across a build keeps the code it started with, and NOTHING in
      // the running app could say so. The stamp makes "are you on the latest
      // build?" answerable from the tab, which is the question a stale-module
      // report turns on.
      //
      // Two guards, both deliberate: the id is a HASH OF SOURCES, not a clock
      // and not the commit (the commit does not change while a tab keeps
      // running the previous build, and an mtime rule fires on every checkout);
      // and the whole computation is wrapped, because a build that cannot hash
      // its inputs must still produce a build. Degraded, the stamp is simply
      // absent — and `__buildReport()` says so rather than guessing.
      let BUILD_STAMP_SCRIPTS = '';
      try {
        if (buildStampModule) {
          const stamp = buildStampModule.computeBuildStamp({ gitRoot: projectRoot, mode: appMode });
          if (stamp && stamp.id) {
            BUILD_STAMP_SCRIPTS = buildStampModule.buildStampMeta(stamp)
              + buildStampModule.buildStampScript(stamp);
          }
        }
      } catch (_) {
        BUILD_STAMP_SCRIPTS = ''; // a stamp is never worth a failed build
      }
      for (const bundle of HTML_BUNDLES) {
        const inputPath = path.resolve(projectRoot, bundle.input);
        let content = resolveBundleFromString(
          fs.readFileSync(inputPath, 'utf8'),
          { skipSOTs: bundle.skipSOTs }
        );
        if (content.includes('</head>') && !content.includes('href="styles/theme.css"')) {
          content = content.replace('</head>', `${THEME_LINK}\n</head>`);
        }
        if (content.includes('</head>') && !content.includes('<script>window.__APP_MODE=')) {
          content = content.replace('</head>', `${APP_MODE_STAMP}\n</head>`);
        }
        // The guard matches the EMITTED form (`<script>window.__BUILD_STAMP=`),
        // never the bare identifier. A bare `content.includes('window.__BUILD_STAMP')`
        // is defeated by the shell's own documentation — the inline mirror's
        // comment explains that the build injects `window.__BUILD_STAMP`, and
        // that sentence alone made the build skip the injection on every
        // document, silently, with no error anywhere.
        if (BUILD_STAMP_SCRIPTS && content.includes('</head>')
            && !content.includes('<script>window.__BUILD_STAMP=')) {
          content = content.replace('</head>', `${BUILD_STAMP_SCRIPTS}\n</head>`);
        }
        resolvedHtmls[bundle.output] = content;
      }
    },
    generateBundle() {
      if (!resolvedHtmls) return;
      for (const [filename, content] of Object.entries(resolvedHtmls)) {
        this.emitFile({
          type: 'asset',
          fileName: filename,
          source: content
        });
      }
    }
  };
})();

// ──────────────────────────────────────────────────────────────────
// Plugin 2: Fragment emission (generateBundle, build only)
// ──────────────────────────────────────────────────────────────────
//
// Mirrors the legacy `buildFragment` loop. For each of the 2
// fragments, we read the source HTML, resolve its nested includes,
// and emit it as an asset. Fragments are JS-only — no SOTs inlined
// here (the main bundle has them).
const fragmentsEmitPlugin = (() => {
  let resolvedFragments = null;
  return {
    name: 'ul-fragments-emit',
    apply: 'build',
    buildStart() {
      resolvedFragments = {};
      for (const frag of FRAGMENTS) {
        const inputPath = path.join(COMPONENTS_DIR, frag.source);
        if (!fs.existsSync(inputPath)) continue;
        let content = fs.readFileSync(inputPath, 'utf8');
        content = resolveIncludes(content, COMPONENTS_DIR);
        resolvedFragments[frag.output] = content;
      }
    },
    generateBundle() {
      if (!resolvedFragments) return;
      for (const [filename, content] of Object.entries(resolvedFragments)) {
        this.emitFile({
          type: 'asset',
          fileName: filename,
          source: content
        });
      }
    }
  };
})();

// ──────────────────────────────────────────────────────────────────
// Plugin 3: Static asset copy (closeBundle, build only)
// ──────────────────────────────────────────────────────────────────
//
// Mirrors the file-copy block at the end of `build()` in
// server/build-html.js. We can't lean on Vite's `publicDir` because
// the source dir (project root) overlaps with `outDir` (public/) —
// Vite would refuse to delete-and-copy into itself. Manual copies are
// safer and let us reuse the same source-of-truth logic.

// Atomic file shipping. `npm run dev` runs `vite build --watch` next to
// the Express server, so a reader can request a `public/` file while a
// rebuild is mid-write. A plain `copyFileSync` truncates-then-fills the
// destination in place, exposing a half-written (or briefly missing)
// module to that reader. Writing to a temp file in the same directory
// and `renameSync`-ing over the target is atomic on POSIX (and Node's
// rename uses MOVEFILE_REPLACE_EXISTING on Windows): a concurrent
// request sees either the old file or the complete new one, never a
// truncated fragment or an HTML 404 fallback for a just-deleted file.
// Every copy below goes through these helpers so the watch-mode rebuild
// can never serve an inconsistent `public/`.
function atomicCopyFile(src, dest) {
  const dir = path.dirname(dest);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(dest)}.tmp-${process.pid}-${Date.now()}`);
  try {
    fs.copyFileSync(src, tmp);
    fs.renameSync(tmp, dest);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) { /* best-effort cleanup */ }
    throw err;
  }
}

function atomicWriteFile(dest, contents) {
  const dir = path.dirname(dest);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(dest)}.tmp-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(tmp, contents, 'utf8');
    fs.renameSync(tmp, dest);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) { /* best-effort cleanup */ }
    throw err;
  }
}

const staticFilesPlugin = {
  name: 'ul-static-files',
  apply: 'build',
  async closeBundle() {
    // Clean up the dummy _noop chunk that Vite emits as a side-effect
    // of the dummy `rollupOptions.input` (we need a non-empty input
    // to satisfy Vite, but the resulting empty chunk must NOT ship to
    // public/). With `entryFileNames: '[name].js'` the file is
    // `_noop.js`, but we also sweep `_noop` (no extension) so a
    // future config change can't accidentally leave a stray file in
    // public/. Runs before the copies below so a stale _noop from a
    // prior build doesn't survive a failed rebuild.
    for (const candidate of ['_noop.js', '_noop']) {
      const p = path.join(PUBLIC_DIR, candidate);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }

    // js/ (recursive) → public/js/ — Phase 51 PR-N1 update.
    // Phase 51 PR-N1: the original implementation only walked the
    // `js/` directory flat (`fs.readdirSync(jsDir)`), which silently
    // skipped any subdirectory like `js/shared-modal/`. The first
    // ESM extraction (Phase 51 PR-N1, this PR) introduced a feature
    // subdirectory under `js/`. Replace the flat walk with a
    // recursive one so any future `js/<feature>/` also gets mirrored.
    // SKIP_DIRS / SKIP_FILES mirror `scripts/audit-test-coverage.mjs`
    // so the audit and the build agree on what counts as canonical
    // source. *.tests.js files in subdirectories are excluded by the
    // extension filter (matching the original top-level behaviour).
    const jsDir = path.join(projectRoot, 'js');
    if (fs.existsSync(jsDir)) {
      const publicJsDir = path.join(PUBLIC_DIR, 'js');
      if (!fs.existsSync(publicJsDir)) fs.mkdirSync(publicJsDir, { recursive: true });
      // Recursive walker matching the Phase 8j audit convention:
      // `*.js` or `*.mjs`, NOT `*.tests.js`, in any subdirectory
      // under `js/` except `node_modules` / `.git` / `dist` /
      // `fixtures` (mirrors audit-test-coverage.mjs:142-158 SKIP_DIRS
      // set). Keeps the source-of-truth invariant: anything published
      // to `public/js/` is a runtime-shippable canonical source.
      const SKIP_JS_SUBDIRS = new Set(['node_modules', '.git', '.git', 'dist', 'fixtures', '.vscode']);
      const copyJsFile = (absPath, relPath) => {
        const target = path.join(publicJsDir, relPath);
        atomicCopyFile(absPath, target);
      };
      const walkJs = (dir, rel = '') => {
        for (const name of fs.readdirSync(dir)) {
          const abs = path.join(dir, name);
          // Phase 51 PR-N1 update: use `lstatSync` (not `statSync`) so
          // symlinks are detected rather than followed. The previous
          // `statSync` followed symlinks, which means a malicious or
          // accidental symlink like `js/shared-modal/loop -> ../shared-modal`
          // would infinite-recurse to OOM. `lstatSync` returns info
          // about the link itself, so `isSymbolicLink()` can short-circuit
          // before `statSync` accidentally dereferences a chain. Cheap
          // insurance for the recursion that's been newly introduced.
          let s;
          try { s = fs.lstatSync(abs); } catch (_) { continue; }
          if (s.isSymbolicLink()) continue;
          const child = rel ? `${rel}/${name}` : name;
          if (s.isDirectory()) {
            if (SKIP_JS_SUBDIRS.has(name)) continue;
            walkJs(abs, child);
          } else if (s.isFile() && (name.endsWith('.js') || name.endsWith('.mjs')) && !name.endsWith('.tests.js')) {
            copyJsFile(abs, child);
          }
        }
      };
      walkJs(jsDir);
    }
    // Root-level client scripts → public/
    // src/utils/Config.mjs and src/utils/Theme.mjs join the list in Phase 1D/2 so the
    // production bundle's `<script type="module" src="src/utils/Config.mjs">`
    // tag (added in src/utils/GlobalCore.html) resolves at runtime to a real
    // file in public/. In dev mode Vite's middleware already serves
    // root-level files; staticFilesPlugin only matters for
    // `vite build` → `public/`.
    // PR-TF.27: vendored Open-Meteo weather-map-layer build
    // (src/vendor/om-weather-map-layer.js, generated by
    // scripts/build-om-vendor.mjs) → public/vendor/. mapLeaflet lazy-loads
    // it from /vendor/om-weather-map-layer.js on first rain-overlay toggle;
    // same-origin (no CDN) so it also passes the strictest CSP (script-src 'self').
    ['src/vendor/om-weather-map-layer.js'].forEach(file => {
      const src = path.join(projectRoot, file);
      if (fs.existsSync(src)) {
        const dest = path.join(PUBLIC_DIR, 'vendor', path.basename(file));
        atomicCopyFile(src, dest);
      }
    });
    // offline-map proposal §0.1: vendored Leaflet 1.9.4 (BSD-2-Clause,
    // src/vendor/leaflet/) → public/vendor/leaflet/. mapLeaflet lazy-loads
    // it from /vendor/leaflet/leaflet.js so the SW's static cache covers it
    // offline (CDN scripts are network-only for the SW) — same pattern as
    // the Open-Meteo vendor file above.
    ['leaflet.js', 'leaflet.css', 'LICENSE'].forEach(file => {
      const src = path.join(projectRoot, 'src', 'vendor', 'leaflet', file);
      if (fs.existsSync(src)) {
        const dest = path.join(PUBLIC_DIR, 'vendor', 'leaflet', file);
        atomicCopyFile(src, dest);
      }
    });
    ['layers.png', 'layers-2x.png', 'marker-icon.png', 'marker-icon-2x.png', 'marker-shadow.png'].forEach(file => {
      const src = path.join(projectRoot, 'src', 'vendor', 'leaflet', 'images', file);
      if (fs.existsSync(src)) {
        const dest = path.join(PUBLIC_DIR, 'vendor', 'leaflet', 'images', file);
        atomicCopyFile(src, dest);
      }
    });
    // PR-TF.2 (slice 1): offline service worker → public/sw.js (module
    // worker; imports /js/offline-cache.mjs from the js/ mirror).
    // THE WORKER'S BYTES MUST CHANGE EVERY BUILD. A browser installs a new
    // service worker only when the script's bytes differ, and it re-reads the
    // worker's imports only at install — so a copy that never changes leaves
    // every installed browser on the FIRST build's `CACHE_VERSION`, answering
    // `/js/widgets/*.mjs` from `td-static-<old>` (stale-while-revalidate) for
    // whole sessions. That is how a rebuilt `public/` still drew the previous
    // card (user report 2026-12-12: "still showing the wrong water and food
    // values" straight after a build). The stamp line below makes the install
    // fire, and the new `CACHE_VERSION` then drops the old shell/static caches.
    ['src/sw.js'].forEach(file => {
      const src = path.join(projectRoot, file);
      if (fs.existsSync(src)) {
        const dest = path.join(PUBLIC_DIR, path.basename(file));
        let stamp = '';
        try {
          stamp = fs.readFileSync(path.join(projectRoot, 'src', 'utils', 'ver.html'), 'utf8').trim();
        } catch (_) { stamp = ''; }
        // PREPENDED, not appended: sw.js derives its cache names from this
        // constant at module evaluation, so it must be defined before the code
        // that reads it (a trailing `const` would sit in the temporal dead zone).
        atomicWriteFile(dest, 'const __TD_BUILD_STAMP__ = ' + JSON.stringify(stamp || String(Date.now())) + ';\n'
          + fs.readFileSync(src, 'utf8'));
      }
    });
    ['src/presenters/PluginsPresenter.js', 'src/utils/Config.mjs', 'src/utils/Theme.mjs', 'src/utils/WeatherGrades.mjs'].forEach(file => {
      const src = path.join(projectRoot, file);
      if (fs.existsSync(src)) {
        const dest = path.join(PUBLIC_DIR, file);
        atomicCopyFile(src, dest);
      }
    });
    // PR-R4.5 Slice 1: widget .mjs modules → public/js/widgets/.
    // index-shell.html imports them as `/js/widgets/<Name>.mjs` (root-absolute,
    // same runtime contract as `/js/*` from the js/ mirror above). The
    // `express.static('/js')` mount in server/bootstrap/middleware.mjs serves
    // this directory, and the dev Vite middleware serves the same path from
    // the project root. Mirroring here (instead of inlining the IIFEs into the
    // shared module block) is what makes each widget a real ESM module with
    // its own scope — see docs/architecture-security-ux-remediation-roadmap.md PR-R4.5.
    const widgetsSrc = path.join(projectRoot, 'src', 'views', 'widgets');
    if (fs.existsSync(widgetsSrc)) {
      const publicWidgetsDir = path.join(PUBLIC_DIR, 'js', 'widgets');
      fs.mkdirSync(publicWidgetsDir, { recursive: true });
      for (const wf of fs.readdirSync(widgetsSrc)) {
        if (!wf.endsWith('.mjs') || wf.endsWith('.tests.js')) continue;
        atomicCopyFile(path.join(widgetsSrc, wf), path.join(publicWidgetsDir, wf));
      }
    }
    // Services: src/services/**/*.mjs → public/js/services/.
    // Services are real ESM modules imported by consumers via
    // `/js/services/<Name>.mjs` (root-absolute, same runtime contract as
    // `/js/widgets/*`). Consumers in the shell module blocks and the widgets
    // dedupe on this single URL, so there is exactly one module instance and
    // no window.ServiceName attachment (AGENTS.md §8). Mirroring here keeps
    // services out of the inline include pipeline, whose shared module scope
    // cannot express real imports. `ul-dev-url-resolve` + `fs.allow` already
    // map `/js/*` → `public/js/*` in dev.
    //
    // FirstAidKit (src/services/FirstAidKit.mjs) is included here so the
    // Travel Helper first-aid bridge can import it as a real ESM module from
    // index-shell.html. It is the only kit-composition module in the app, so
    // the mirror also keeps that surface out of the classic include pipeline.
    const servicesSrc = path.join(projectRoot, 'src', 'services');
    if (fs.existsSync(servicesSrc)) {
      const publicServicesDir = path.join(PUBLIC_DIR, 'js', 'services');
      fs.mkdirSync(publicServicesDir, { recursive: true });
      const copyServicesRecursive = (srcDir, destDir) => {
        for (const sf of fs.readdirSync(srcDir)) {
          const srcPath = path.join(srcDir, sf);
          const destPath = path.join(destDir, sf);
          if (fs.statSync(srcPath).isDirectory()) {
            fs.mkdirSync(destPath, { recursive: true });
            copyServicesRecursive(srcPath, destPath);
          } else if (sf.endsWith('.mjs') && !sf.endsWith('.tests.js')) {
            atomicCopyFile(srcPath, destPath);
          }
        }
      };
      copyServicesRecursive(servicesSrc, publicServicesDir);
    }
    // Utils: src/utils/*.mjs → public/js/utils/
    const utilsSrc = path.join(projectRoot, 'src', 'utils');
    if (fs.existsSync(utilsSrc)) {
      const publicUtilsDir = path.join(PUBLIC_DIR, 'js', 'utils');
      fs.mkdirSync(publicUtilsDir, { recursive: true });
      for (const uf of fs.readdirSync(utilsSrc)) {
        if (!uf.endsWith('.mjs') || uf.endsWith('.tests.js')) continue;
        atomicCopyFile(path.join(utilsSrc, uf), path.join(publicUtilsDir, uf));
      }
    }
    // Root Utils: Utils/*.mjs → public/Utils/
    const rootUtilsSrc = path.join(projectRoot, 'Utils');
    if (fs.existsSync(rootUtilsSrc)) {
      const publicRootUtilsDir = path.join(PUBLIC_DIR, 'Utils');
      fs.mkdirSync(publicRootUtilsDir, { recursive: true });
      for (const uf of fs.readdirSync(rootUtilsSrc)) {
        if (!uf.endsWith('.mjs') || uf.endsWith('.tests.js')) continue;
        atomicCopyFile(path.join(rootUtilsSrc, uf), path.join(publicRootUtilsDir, uf));
      }
    }
    // Panels: src/panels/*.mjs → public/js/panels/. Same contract as
    // widgets/services — a panel converted to a real ESM module is imported
    // as `/js/panels/<Name>.mjs` (root-absolute) instead of being inlined
    // into the shared module block (legacy-gas-runtime-findings P3).
    const panelsSrc = path.join(projectRoot, 'src', 'panels');
    if (fs.existsSync(panelsSrc)) {
      const publicPanelsDir = path.join(PUBLIC_DIR, 'js', 'panels');
      fs.mkdirSync(publicPanelsDir, { recursive: true });
      for (const pf of fs.readdirSync(panelsSrc)) {
        if (!pf.endsWith('.mjs') || pf.endsWith('.tests.js')) continue;
        atomicCopyFile(path.join(panelsSrc, pf), path.join(publicPanelsDir, pf));
      }
    }

    // Components: src/components/*.mjs → public/js/components/. Runtime ESM
    // modules imported by URL as `/js/components/<Name>.mjs` (same contract as
    // widgets/panels/services/utils). TripDialerWidget and other consumers
    // import these directly; without this mirror the browser gets a 404 (and a
    // SW "unexpected error" when the fetch strategy rejects on the miss).
    const componentsSrc = path.join(projectRoot, 'src', 'components');
    if (fs.existsSync(componentsSrc)) {
      const publicComponentsDir = path.join(PUBLIC_DIR, 'js', 'components');
      fs.mkdirSync(publicComponentsDir, { recursive: true });
      for (const cf of fs.readdirSync(componentsSrc)) {
        if (!cf.endsWith('.mjs') || cf.endsWith('.tests.js')) continue;
        atomicCopyFile(path.join(componentsSrc, cf), path.join(publicComponentsDir, cf));
      }
    }
    // Stores: src/stores/*.mjs → public/js/stores/. The shell module block
    // imports the two trip-store owners as `/js/stores/<Name>.mjs`
    // (root-absolute, same contract as widgets/services/panels). Without
    // this mirror the import 404s and the `window.TripLifecycle` /
    // `window.ApiResults` bridge never installs — the classic boot code
    // then throws at `load` ("can't access property restoreFromStorage of
    // undefined"). Paired in scripts/public-freshness-map.mjs.
    const storesSrc = path.join(projectRoot, 'src', 'stores');
    if (fs.existsSync(storesSrc)) {
      const publicStoresDir = path.join(PUBLIC_DIR, 'js', 'stores');
      fs.mkdirSync(publicStoresDir, { recursive: true });
      for (const sf of fs.readdirSync(storesSrc)) {
        if (!sf.endsWith('.mjs') || sf.endsWith('.tests.js')) continue;
        atomicCopyFile(path.join(storesSrc, sf), path.join(publicStoresDir, sf));
      }
    }
    // Keep the authenticated /ApiKeyManager.js compatibility URL stable,
    // while generating its classic-script payload from the canonical ESM
    // source. This mirrors the legacy pipeline's source-to-public transform.
    const apiKeyManagerSource = path.join(projectRoot, 'DEPRECATED', 'src', 'legacy', 'ApiKeyManager.mjs');
    if (fs.existsSync(apiKeyManagerSource)) {
      atomicWriteFile(
        path.join(PUBLIC_DIR, 'ApiKeyManager.js'),
        stripEsmKeywords(fs.readFileSync(apiKeyManagerSource, 'utf8'))
      );
    }
    // CSS files matching Styles*|Theme*|Typography* → public/
    const cssFiles = fs.readdirSync(projectRoot).filter(f => {
      const isCss = f.endsWith('.css');
      const isStylesHtml = f.endsWith('.html') && f.includes('Styles');
      return (isCss || isStylesHtml) &&
        (f.includes('Styles') || f.includes('Theme') || f.includes('Typography'));
    });
    cssFiles.forEach(file => {
      atomicCopyFile(path.join(projectRoot, file), path.join(PUBLIC_DIR, file));
    });
    // Source assets (src/assets/**) → public/assets/.
    // Keeps hand-editable SVGs, images, etc. in the source tree while
    // shipping them alongside the existing manually-managed public/assets/.
    const assetsSrc = path.join(projectRoot, 'src', 'assets');
    if (fs.existsSync(assetsSrc)) {
      const publicAssetsDir = path.join(PUBLIC_DIR, 'assets');
      fs.mkdirSync(publicAssetsDir, { recursive: true });
      const copyAssetRecursive = (srcDir, destDir) => {
        for (const name of fs.readdirSync(srcDir)) {
          const srcPath = path.join(srcDir, name);
          const destPath = path.join(destDir, name);
          if (fs.statSync(srcPath).isDirectory()) {
            fs.mkdirSync(destPath, { recursive: true });
            copyAssetRecursive(srcPath, destPath);
          } else {
            atomicCopyFile(srcPath, destPath);
          }
        }
      };
      copyAssetRecursive(assetsSrc, publicAssetsDir);
    }
    // Trip Dialer brand SVGs (root assets/ → public/assets/). The root
    // `assets/` dir is the source of truth for the robot/mission SVGs used
    // by the Trip Designer + Trip Dialer surfaces (`/assets/<name>.svg`);
    // ship them alongside src/assets/** so the URLs resolve at runtime.
    const brandAssetsDir = path.join(projectRoot, 'assets');
    if (fs.existsSync(brandAssetsDir)) {
      const brandAssets = ['robot.svg', 'support robot.svg', 'world robot.svg', 'start trip.svg', 'logo.svg', 'dashboard - full robot.svg', 'widget robot.svg'];
      const brandPublicDir = path.join(PUBLIC_DIR, 'assets');
      fs.mkdirSync(brandPublicDir, { recursive: true });
      brandAssets.forEach((name) => {
        const src = path.join(brandAssetsDir, name);
        if (fs.existsSync(src)) atomicCopyFile(src, path.join(brandPublicDir, name));
      });
    }
    // P0.1 PR-N: src/styles/theme.css → public/styles/theme.css.
    // Generated artifact derived from src/utils/Theme.mjs (not hand-edited).
    // `scripts/build-theme-css.mjs` regenerates it during prebuild; this
    // mirror step ships it to `public/` so the HTML entries (which get the
    // <link> tag injected by `ul-html-emit.buildStart`) actually have a real
    // stylesheet to fetch at runtime.
    const themeSrc = path.join(projectRoot, 'src', 'styles', 'theme.css');
    if (fs.existsSync(themeSrc)) {
      const themeDest = path.join(PUBLIC_DIR, 'styles', 'theme.css');
      atomicCopyFile(themeSrc, themeDest);
    } else {
      // Warn loudly if source is missing. Without this, `vite build` alone
      // (skipping `npm run prebuild`) silently produced HTMLs that reference a
      // 404'd stylesheet. The proper path is `npm run prebuild` (which runs
      // `build:theme` first).
      console.warn(
        '[ul-static-files] src/styles/theme.css not found — HTML entries will reference a 404 stylesheet. ' +
        'Run `npm run build:theme` (or `npm run prebuild`) to regenerate.'
      );
    }
    // _redirects → public/
    const redirectsPath = path.join(projectRoot, '_redirects');
    if (fs.existsSync(redirectsPath)) {
      atomicCopyFile(redirectsPath, path.join(PUBLIC_DIR, '_redirects'));
    }
  }
};

// ──────────────────────────────────────────────────────────────────
// Vite config
// ──────────────────────────────────────────────────────────────────
//
// `publicDir: false` disables Vite's default public-dir copy because
// the source (project root) and the build output (public/) overlap —
// Vite would refuse to copy public/ into itself anyway. The static
// asset copy is handled by `ul-static-files` instead.
//
// `appType: 'mpa'` disables Vite's SPA index.html fallback. We don't
// have a Vite dev server, but if one is added in Phase 2, this keeps
// it honest about the multi-page nature of the app (no implicit
// rewrite of `/` to `/index.html`).
//
// The `/^https?:/` external stops Vite from trying to bundle absolute
// URLs (e.g. CDN scripts in the leaf HTMLs); the `/^\/js\//` and the
// two root-level client scripts stay as raw `<script src>` references
// pointing at the files in public/, which `ul-static-files` writes.
export default defineConfig({
  root: projectRoot,
  server: {
    allowedHosts: ['ul-trip-planner.onrender.com'],
    // Phase 25 PR-N: tell Vite's dev resolver about public/js/* so <script
    // type="module" src="/js/focus-trap.mjs"> (and the sibling .mjs
    // files: live-region.mjs, skip-link.mjs, storage-keys.mjs, Storage.mjs)
    // resolve cleanly during pre-transform. Without this, Vite fires
    // `Failed to load url /js/focus-trap.mjs (resolved id: ...). Does
    // the file exist?` before Express's static-mount can serve the file.
    // The `projectRoot` variable is defined at the top of this config
    // (const projectRoot = path.dirname(__filename);) so it's in scope
    // here — use it for cross-platform path correctness on Windows.
    // Phase 38 PR-N: Vite's server.fs.allow was previously restricted to
    // `public/js`, but the project's `<script type="module" src="src/utils/Config.mjs">`
    // tags (see src/utils/GlobalCore.html:25 and Dialog.html) reference `src/utils/Config.mjs`
    // and `src/utils/Theme.mjs` directly from project root, NOT from `public/js`.
    // That restriction triggered `Failed to load url /src/utils/Config.mjs (resolved
    // id: /<projectRoot>/src/utils/Config.mjs). Does the file exist?` on every dev
    // boot, because Vite's pre-transform pipeline tries to read the file
    // to fingerprint it but fs.allow guards blocked the read.
    //
    // The `ul-dev-url-resolve` plugin (added in Phase 35 PR-N) maps
    // `/js/*` + `/fragments/*` URLs to their real `public/` paths. That
    // handles src/utils/Config.mjs's RELATIVE imports (e.g. `./src/utils/Theme.mjs`) once
    // the entry point loads. But src/utils/Config.mjs ITSELF, loaded directly
    // as `/src/utils/Config.mjs` from `<script type="module" src="src/utils/Config.mjs">`,
    // still needs fs.allow to permit the read.
    //
    // Fix (Phase 38 PR-N, reviewer-tightened): include ONLY the two
    // specific project-root ESM entry points (src/utils/Config.mjs, src/utils/Theme.mjs)
    // in fs.allow, NOT a blanket `projectRoot` entry. A previous draft
    // of this PR widened the allowlist to `projectRoot` itself, which
    // would have let Vite serve any project-root file via a crafted
    // URL in dev (`/package.json`, `/.env` if present, `/.git/config`,
    // `/scripts/...`, archived migration plans, etc.). The narrower
    // allowlist below keeps the dev server blind to everything outside
    // the required entry points. If a future HTML entry point
    // references another project-root file directly, ADD it to this
    // list (and to the plugin's resolveId branch below) explicitly
    // rather than widening to `projectRoot`. We also keep `public/js`
    // so any `/js/*` requests that bypass the resolver plugin still
    // work. The build's
    // `rollupOptions.external: [/^\/js\//, /^\/fragments\//]` regex
    // means the production bundle never reads through this dev-only
    // allowlist (staticFilesPlugin mirrors the same files into
    // public/ at build time).
    fs: {
      allow: [
        path.resolve(projectRoot, 'src/utils/Config.mjs'),
        path.resolve(projectRoot, 'src/utils/Theme.mjs'),
        // The shell module block imports this BY PATH
        // (`import '/src/utils/WeatherGrades.mjs'` in
        // src/views/index-shell.html). Outside dev the built mirror answers it
        // (staticFilesPlugin below + the /src/utils mount); in dev this entry
        // is what stops Vite answering the read with 403 and the importing
        // module silently never evaluating. Keep in step with
        // `ul-dev-url-resolve` below and the `sendRootFile` list in
        // server/bootstrap/vite.mjs.
        path.resolve(projectRoot, 'src/utils/WeatherGrades.mjs'),
        path.resolve(projectRoot, 'public/js'),
        // Phase 144 PR-N: serve the fixtures/ directory in dev, mirroring
        // server/bootstrap/middleware.mjs's bounded /fixtures/:filename route
        // (public-fixtures allowlist) for dev/prod parity. The old sample-gear
        // CSV fetch is gone (user request 2026-08 — sample gear is generated
        // client-side), but the rule-system CSVs + JSON5 SOTs remain public
        // fixtures. Any future addition of files under fixtures/ must be
        // reviewed under the assumption that they are publicly readable.
        path.resolve(projectRoot, 'fixtures')
      ]
    }
  },

  publicDir: false,
  appType: 'mpa',

  build: {
    outDir: 'public',
    emptyOutDir: false,
    minify: true,  // Phase 1A-complete: enable esbuild (JS) + Lightning CSS (CSS) minification. PostCSS with autoprefixer runs before minification (see postcss.config.mjs).
    rollupOptions: {
      // Dummy input to satisfy Vite's "input required" check. The
      // `scripts/vite-noop.js` file is empty (a build-infrastructure
      // placeholder, NOT user code). The empty chunk Vite would emit
      // for it is cleaned up by `ul-static-files.closeBundle` so it
      // never lands in public/.
      input: { '_noop': path.resolve(projectRoot, 'scripts', 'vite-noop.js') },
      external: [
        /^\/js\//,
        /^\/PluginsPresenter\.js$/,
        // Phase 1D/2: src/utils/Config.mjs and src/utils/Theme.mjs are root-level ESM modules
        // loaded as `<script type="module" src="src/utils/Config.mjs">` from
        // src/utils/GlobalCore.html. Vite's dev middleware serves them from the
        // project root; `staticFilesPlugin` mirrors them into public/
        // for production builds. Marking them external tells the Rollup
        // build to leave the imports as raw `<script src>` references
        // rather than bundling them — important because src/utils/Config.mjs's
        // Node-only `await import('./server/config-loader.mjs')` branch
        // (loadJson5 helper, guarded by `typeof window`) would otherwise
        // pull server/config-loader.mjs into the client bundle.
        /^\/Config\.mjs$/,
        /^\/Theme\.mjs$/,
        /^https?:/
      ],
      output: {
        // Keep original filenames — no hashing in Phase 1A. The legacy
        // build emitted un-hashed files and the existing public/ URLs
        // depend on that (for example the authenticated `/ApiKeyManager.js` compatibility route).
        //
        // `entryFileNames: '[name].js'` (not just `'[name]'`) is
        // deliberate: the only entry is the dummy `_noop` input
        // (see the comment on `input` above), and emitting it as
        // `_noop.js` (rather than a bare `_noop`) gives the
        // `ul-static-files` cleanup hook a stable, extension-bearing
        // filename to target.
        entryFileNames: '[name].js',
        chunkFileNames: '[name].js',
        assetFileNames: '[name][extname]'
      }
    }
  },

  // ────────────────────────────────────────────────────────────────
  // Plugin 4: Public-freshness build record (closeBundle, build only)
  // ────────────────────────────────────────────────────────────────
  // `public/` is what the server hands the browser, so a source edit whose
  // served copy was never rebuilt ships the OLD bytes — invisible to
  // every other audit, which reads `src/`. This records each
  // rewritten/composed artifact's input list and content hashes into
  // `scripts/public-freshness-manifest.json`, which `npm run
  // check:public-freshness` compares against the tree. A CONTENT record rather
  // than mtimes on purpose: `git checkout` stamps every source after `public/`,
  // so a timestamp rule fails a fresh clone (and CI), while a record also
  // catches a stale artifact committed alongside its source fix. Ordering is
  // safe because the HTML bundles/fragments are emitted during the write phase
  // (above) and this plugin is last, so `closeBundle` sees the final bytes.
  plugins: [
    htmlEmitPlugin,
    fragmentsEmitPlugin,
    staticFilesPlugin,
    {
      name: 'ul-public-freshness-manifest',
      apply: 'build',
      closeBundle() {
        try {
          const { written, entries } = writeManifest();
          if (written) {
            console.log('[public-freshness] build recorded — ' + entries
              + ' artifact(s) stamped in scripts/public-freshness-manifest.json');
          }
        } catch (err) {
          // Never fail a build over the record: the gate reports a missing or
          // stale record itself, and throwing here would mask the build error.
          console.warn('[public-freshness] could not write the build record:', err && err.message);
        }
      },
    },

    // Phase 35 PR-N: URL→file resolver for `/js/*` and `/fragments/*`.
    // Vite's pre-transform pipeline tries to resolve `<script
    // type="module" src="/js/focus-trap.mjs">` references against the
    // project root, which doesn't have a `/js/` directory (the real
    // files live at `<projectRoot>/public/js/`). The earlier
    // `server.fs.allow: [public/js]` fix in `server:` above permits
    // the read but doesn't change the URL→file mapping, so Vite
    // still fires `Failed to load url /js/focus-trap.mjs (resolved
    // id: /js/focus-trap.mjs). Does the file exist?` on every dev
    // boot. A `resolveId` plugin with `enforce: 'pre'` intercepts
    // the resolution chain before Vite's default resolver, mapping
    // `/js/*` and `/fragments/*` URLs to their real paths in
    // `public/`. `apply: 'serve'` keeps the plugin dev-only (the
    // build's `rollupOptions.external: [/^\/js\//, ...]` regex
    // already handles the production case). Query strings (?v=123)
    // and hash fragments (#foo) are stripped before the match so
    // Vite's cache-busting suffixes resolve correctly. Relative
    // imports inside `/js/*` files (e.g. `./live-region.mjs`) are
    // NOT matched here (no leading `/js/`) — Vite's default
    // resolver handles them relative to the just-resolved file.
    // Path resolution uses `path.resolve` for cross-platform safety
    // (Windows backslash normalization).
    {
      name: 'ul-dev-url-resolve',
      apply: 'serve',
      enforce: 'pre',
      resolveId(source) {
        const cleanUrl = source.split('?')[0].split('#')[0];
        if (cleanUrl.startsWith('/js/') || cleanUrl.startsWith('/fragments/')) {
          return path.resolve(projectRoot, 'public', cleanUrl.slice(1));
        }
        // Phase 38 PR-N: top-level project-root ESM modules referenced
        // directly by HTML entry points. List them explicitly so the
        // dev server only serves files the HTMLs actually request
        // (NOT a blanket projectRoot-open, which would expose
        // /package.json, /.env, /.git, /scripts/, archived migration
        // plans, etc.). Each entry MUST mirror an fs.allow entry
        // above, otherwise fs.allow will reject the read after resolveId
        // returns the path. Phase 36's relative imports inside src/utils/Config.mjs
        // (e.g. `./src/utils/Theme.mjs`) are handled by Vite's default resolver
        // AFTER this plugin maps the entry to a real path; the
        // matching resolveId calls for those relatives are produced
        // by Vite itself once it knows the entry file's directory.
        if (cleanUrl === '/src/utils/Config.mjs' || cleanUrl === '/src/utils/Theme.mjs' ||
            cleanUrl === '/src/utils/WeatherGrades.mjs') {
          return path.resolve(projectRoot, cleanUrl.slice(1));
        }
        return null;
      }
    }
  ]
});

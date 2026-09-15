'use strict';
/**
 * scripts/map-leaflet-test-stack.cjs — test-only loader for the shared map module.
 * ==============================================================================
 *
 * src/components/mapLeaflet.js is the classic map CORE; the extracted seams
 * live in real ESM modules under js/components/map-leaflet/ (entry: index.mjs)
 * and EXTEND window.mapLeaflet after the core runs. In the page that split is
 * two load steps — the classic include, then the module block.
 *
 * Test sandboxes have no module loader, so this helper reproduces that order in
 * one source string: the host source, then the seam stack bundled the same way
 * the trip designer's ESM graph is bundled for its suite
 * (scripts/bundle-trip-designer-test.cjs). A sandbox that runs `source()` sees
 * exactly the complete window.mapLeaflet surface the page builds.
 *
 * Use `source()` for sandboxes AND for source-level assertions about the map
 * seam (the members are no longer all in the host file).
 *
 * For a per-seam unit test use `loadSeam(entry, win)` + `coreWindow()`: they
 * run ONE module (bundled, so its relative imports resolve) against a
 * CORE-stamped `window.mapLeaflet`, which is exactly the contract every seam
 * registers into — see js/components/map-leaflet/*.tests.js.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const bundler = require('./bundle-trip-designer-test.cjs');

const ROOT = bundler.findRepoRoot(__dirname);
const HOST_PATH = path.join(ROOT, 'src', 'components', 'mapLeaflet.js');
const ENTRY_PATH = path.join(ROOT, 'js', 'components', 'map-leaflet', 'index.mjs');

let cached = null;

/** Classic host source + the bundled ESM seam stack, in page load order. */
function source() {
  if (cached === null) {
    cached = (fs.readFileSync(HOST_PATH, 'utf8')
      + '\n;\n/* ── ESM seam stack (js/components/map-leaflet/index.mjs) ── */\n'
      + bundler.build(ENTRY_PATH, ROOT)
      + '\n'
    // Consumers assert against this text with `\n` regexes; normalizing the
    // checkout's EOL here keeps them honest on a CRLF working tree without
    // every caller remembering to normalize.
    ).replace(/\r\n/g, '\n');
  }
  return cached;
}

/**
 * A window whose `window.mapLeaflet` is a CORE-stamped surface — the object the
 * seam modules are allowed to extend (the host stamps its own object with a
 * non-enumerable `__mapLeafletCore`; see js/components/map-leaflet/surface.mjs).
 * `members` seeds the surface, so a seam that reads a core member can be given
 * a stub for it.
 */
function coreWindow(members) {
  const surface = Object.assign({}, members || {});
  Object.defineProperty(surface, '__mapLeafletCore', {
    value: true, enumerable: false, configurable: true,
  });
  return {
    mapLeaflet: surface,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    console: { log() {}, warn() {}, error() {} },
    navigator: {},
  };
}

/**
 * Load ONE seam module into a fresh vm sandbox and return its window.
 *
 * `entry` is repo-relative (e.g. 'js/components/map-leaflet/routes.mjs'); it is
 * bundled first so the module's relative imports resolve, exactly like the
 * page does. `win` defaults to `coreWindow()`. The bundler re-exposes the
 * module's top-level names on the window, so a test can call both the surface
 * members (`win.mapLeaflet.x`) and the module's own exports (`win.x`).
 */
function loadSeam(entry, win, extraGlobals) {
  const winObj = win || coreWindow();
  // Browser fidelity: a sandbox global (e.g. the Leaflet `L` the seams read as
  // `window.L`) is also a property of `window`, so a seam can reach it either
  // way and neither read silently becomes undefined in a test.
  if (extraGlobals) Object.assign(winObj, extraGlobals);
  const sandbox = Object.assign({
    window: winObj,
    document: {
      head: { appendChild() {} },
      body: { contains: () => true, appendChild() {}, removeChild() {} },
      getElementById: () => null,
      createElement: () => ({ appendChild() {}, setAttribute() {}, click() {} }),
    },
    console: { log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    Blob: function Blob() {},
  }, extraGlobals || {});
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(bundler.build(path.join(ROOT, entry), ROOT), sandbox, { filename: entry });
  return winObj;
}

module.exports = { source, loadSeam, coreWindow, HOST_PATH, ENTRY_PATH, ROOT };

'use strict';

/**
 * CelestialOutlookPanel.dom.tests.js — the panel's RENDERED structure.
 *
 * The source-level suite can only see the strings a renderer emits; it cannot
 * see the tree they become. That distinction is exactly where the reported bug
 * lived: `_celestialPanelBuildBodyHtml` closed `#cel-view-grid-container` from
 * INSIDE its group loop, so the grid's "no results" note, every group after the
 * first, and the whole Table view were emitted as siblings of the container
 * instead of children. Nothing in the source read as wrong.
 *
 * So this suite renders the real panel body in a sandbox, walks the resulting
 * markup as a tag stack, and asserts:
 *   1. the emitted tags BALANCE (no stray or mismatched close),
 *   2. Cards / Grid / Table all hang off `.cel-full-root`,
 *   3. each view's "no results" note is a child of its OWN view container, so a
 *      filter that matches nothing can only ever print one sentence, on the
 *      view the user is looking at,
 *   4. the root states the active view, so the markup alone shows one surface.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PANEL = path.join(__dirname, 'CelestialOutlookPanel.mjs');

function renderBodyHtml() {
  const source = fs.readFileSync(PANEL, 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const noop = () => {};
  const win = {
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    matchMedia: () => ({ matches: false, addEventListener: noop }),
    location: { href: 'http://localhost/', search: '' },
    navigator: { language: 'en-US', userAgent: 'node' },
    document: { documentElement: {}, body: { contains: () => true }, addEventListener: noop },
    console: { log: noop, warn: noop, error: noop, info: noop, debug: noop },
  };
  win.window = win;
  win.globalThis = win;
  win.self = win;
  win.lastApiResult = null;
  const shared = {
    t: (key, fallback) => (typeof fallback === 'string' ? fallback : key),
    tFormat: (key, fallback) => fallback,
    esc: (v) => String(v),
  };
  // The shared panel helper is a wide surface; anything this render does not
  // exercise degrades to an empty string instead of throwing.
  win._sharedPanel = new Proxy(shared, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol') return undefined;
      return () => '';
    },
  });
  const ctx = vm.createContext(win);
  vm.runInContext(source + '\n;globalThis.__celBody = _celestialPanelBuildBodyHtml;', ctx, { filename: PANEL });
  const built = ctx.__celBody({});
  assert.ok(built && typeof built.html === 'string' && built.html.length > 0,
    'precondition: the panel body renders markup');
  return built.html;
}

/** Walk the markup as a tag stack: ancestry per id, plus every imbalance. */
function walkHtml(html) {
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const stack = [];
  const parentsOf = {};
  const problems = [];
  // Attribute values may contain ">", so the attribute run is quoted-aware.
  const re = /<(\/?)([a-zA-Z][^\s\/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/)?>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrs = m[3] || '';
    if (closing) {
      const open = stack.pop();
      if (!open) problems.push('stray </' + tag + '>');
      else if (open.tag !== tag) problems.push('</' + tag + '> closes <' + open.tag + '> #' + (open.id || '?'));
      continue;
    }
    const id = (attrs.match(/\bid="([^"]*)"/) || [])[1] || null;
    const cls = (attrs.match(/\bclass="([^"]*)"/) || [])[1] || '';
    if (id) parentsOf[id] = stack.map((n) => n.id || n.cls || n.tag);
    if (m[4] !== '/' && !VOID.has(tag)) stack.push({ tag, id, cls });
  }
  stack.forEach((n) => problems.push('unclosed <' + n.tag + '> #' + (n.id || n.cls || '')));
  return { parentsOf, problems };
}

const html = renderBodyHtml();
const { parentsOf, problems } = walkHtml(html);

assert.deepStrictEqual(problems, [],
  'the rendered panel markup balances (no stray or mismatched close tag): ' + problems.join(' | '));

const FULL_ROOT = 'sheet-full-only cel-full-root';
['cel-view-cards-container', 'cel-view-grid-container', 'cel-view-table-container'].forEach((id) => {
  assert.deepStrictEqual(parentsOf[id], [FULL_ROOT],
    '#' + id + ' is a child of .cel-full-root, so the view CSS and layout reach it (got: ['
      + (parentsOf[id] || []).join(' > ') + '])');
});

assert.deepStrictEqual(parentsOf['cel-grid-empty'], [FULL_ROOT, 'cel-view-grid-container'],
  'the grid\'s "no results" note lives inside the grid view container');
assert.deepStrictEqual(parentsOf['cel-table-empty'], [FULL_ROOT, 'cel-view-table-container'],
  'the table\'s "no results" note lives inside the table view container, so it cannot show on top of another view');

const rootTag = html.match(/<div class="sheet-full-only cel-full-root"([^>]*)>/);
assert.ok(rootTag, 'the full-view root is rendered');
assert.match(rootTag[1], /data-cel-view="(cards|grid|table)"/,
  'the rendered root states which of the three views is live (got: ' + rootTag[1].trim() + ')');

// ONE vocabulary for the three view names. `_buildCelViewButtons` renders the
// chips and owns the EN + ES strings; the mount path's VIEW_CYCLE used to carry
// its own `label` copy that nothing read, and it had already drifted - the Grid
// entry was a hardcoded English string with no Spanish value, and the Cards
// fallback read "Cards" where the renderer's own fallback says "3D Flow". A
// dead second copy of the same three words is a drift source, not a safety net.
const viewCycle = (fs.readFileSync(PANEL, 'utf8').match(/var VIEW_CYCLE = \[[\s\S]*?\];/) || [''])[0];
assert.ok(viewCycle, 'precondition: the mount path still declares VIEW_CYCLE');
assert.ok(!/\blabel\s*:/.test(viewCycle),
  'VIEW_CYCLE carries no label copy; _buildCelViewButtons is the one owner of the view vocabulary'
    + ' (got: ' + viewCycle.replace(/\s+/g, ' ') + ')');
['_buildCelViewButtons'].forEach((owner) => {
  assert.ok(new RegExp('function ' + owner).test(fs.readFileSync(PANEL, 'utf8')),
    'precondition: ' + owner + ' is still the renderer that owns those labels');
});

// ── Restoring markup must restore BEHAVIOUR ───────────────────────────────
// The cold-cache branch wipes the featured / grid / table containers to
// skeleton markup and then puts the original HTML STRING back. A string carries
// no listeners, so a restore that stops there leaves fully visible cards whose
// Inspect buttons, table rows and tonight tiles are all inert. The wiring is
// therefore one re-runnable function that the restore calls again.
//
// This is a structural guard, not a behavioural one: what it pins is that a
// single named seam exists and that BOTH the mount and the restore go through
// it, so a future edit cannot quietly re-inline the wiring and leave the
// restore path behind. The behaviour itself is exercised in a real browser
// (a real click on a real card button opens the celestial-detail sub-panel).
const mountSrc = fs.readFileSync(PANEL, 'utf8');
assert.ok(/function _wireInteractiveRows\(\)/.test(mountSrc),
  'the row/card/tile listeners live in ONE re-runnable function');

const restoreBlock = (mountSrc.match(/function restoreEmptyState\(\)\s*\{[\s\S]*?\n {4}\}/) || [''])[0];
assert.ok(restoreBlock,
  'precondition: the cold-cache branch still has a restoreEmptyState()');
assert.ok(/_wireInteractiveRows\(\)/.test(restoreBlock),
  'restoreEmptyState() re-attaches the listeners it just discarded by restoring markup'
    + ' (got: ' + restoreBlock.replace(/\s+/g, ' ').slice(0, 160) + ')');
assert.ok(/_wireInteractiveRows\(\);/.test(mountSrc.split('function restoreEmptyState')[0].slice(-400))
  || /_wireInteractiveRows\(\);\s*\n\s*\/\/ Tap-through/.test(mountSrc),
  'the mount still wires the freshly rendered DOM once, through the same seam');

// The TABLE half of the same restore path.
//
// `_wireInteractiveRows()` deliberately skips table rows — they belong to
// `_wireTableRows()` — so re-attaching only that helper left the restored
// table completely inert on a cold cache: every row, and every Inspect button
// inside it, did nothing, and the sort headers were dead too. The skeleton's
// `tableEl.innerHTML = …` had already detached the `<table>`, which left the
// mount-scoped `tableTbody` null and `sortHeaders` empty; restoring the markup
// does NOT bring those variables back. The restore must therefore re-resolve
// them and re-run the table wiring.
//
// Structural guard for the same reason as above; the behaviour is exercised in
// e2e/celestial-table-inspect.spec.mjs (a real cold-cache open, then a real
// click on a real table Inspect button opens the celestial-detail sub-panel).
assert.match(mountSrc, /function _wireSortHeaders\(\)/,
  'the sort-header listeners live in ONE re-runnable function');
assert.ok(/tableTbody\s*=\s*[^;]*querySelector\('#cel-view-table tbody'\)/.test(restoreBlock),
  'restoreEmptyState() re-resolves tableTbody — the skeleton detached the <table>, so the mount-scoped handle points at nothing'
    + ' (got: ' + restoreBlock.replace(/\s+/g, ' ').slice(0, 200) + ')');
assert.ok(/sortHeaders\s*=\s*[^;]*querySelectorAll\('\.cel-sort-th'\)/.test(restoreBlock),
  'restoreEmptyState() re-resolves the sort headers the same way');
assert.ok(/_wireTableRows\(\)/.test(restoreBlock),
  'restoreEmptyState() re-attaches the table-row listeners it just discarded');
assert.ok(/_wireSortHeaders\(\)/.test(restoreBlock),
  'restoreEmptyState() re-attaches the restored sort headers');

console.log('CelestialOutlookPanel.dom.tests.js: rendered structure is balanced and single-view');
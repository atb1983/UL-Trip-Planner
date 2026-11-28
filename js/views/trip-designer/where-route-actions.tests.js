// The designer's route ⋯ menu is portaled to <body> while it is open.
//
// User report 2026-11-28: "the popover shows behind other elements of the
// screen". The menu used to be `position: absolute` inside the WHERE section's
// own stacking context, so raising the bar's z-index could never beat the map
// canvas / section cards painted beside it — it kept rendering underneath them.
// `tdInitRouteMoreMenu` now moves the panel to <body> on open and places it
// with `position: fixed` in viewport coordinates (the same fix the designer's
// preset popover documents), then puts it back when it closes so the buttons
// keep their ids, handlers and place in the row.
//
// These checks drive the real disclosure with a fake DOM: the opener only needs
// addEventListener, getBoundingClientRect, style, hidden and a parent/child
// relationship, so the placement and the restore are measured, not asserted
// from source text.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The module is ESM (one import of the shared trip-point owner); the test runs
// it in a vm context, so the import line is dropped — nothing else top-level
// needs a module scope.
const src = fs.readFileSync(path.join(__dirname, 'where-route-actions.mjs'), 'utf8')
  .replace(/^import\s[^\n]*\n/m, '');

let passed = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (e) {
    failures.push(name + ' \u2014 ' + e.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

/**
 * Build the fake page. `rect` is the ⋯ button's box; the menu measures
 * 214x180, so the numbers below are arithmetic, not magic.
 */
function buildPage(rect) {
  const doc = {
    body: null,
    _listeners: {},
    addEventListener(type, fn) { this._listeners[type] = fn; },
    querySelectorAll() { return []; },
  };
  const body = {
    _children: [],
    appendChild(node) { node.parentNode = this; this._children.push(node); return node; },
  };
  body.parentNode = doc;
  doc.body = body;

  const bar = {
    _children: [],
    insertBefore(node, ref) {
      node.parentNode = this;
      this._children.push(node);
      return node;
    },
  };

  const attrs = {};
  const btnHandlers = {};
  const btn = {
    hidden: false,
    _tdMoreWired: false,
    parentNode: bar,
    getBoundingClientRect: () => rect,
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    focus() { attrs._focused = 'true'; },
    addEventListener(type, fn) { btnHandlers[type] = fn; },
    contains: () => false,
  };

  const menuHandlers = {};
  const menu = {
    hidden: true,
    parentNode: bar,
    nextSibling: null,
    style: {},
    offsetWidth: 214,
    offsetHeight: 180,
    _children: [],
    addEventListener(type, fn) { menuHandlers[type] = fn; },
    querySelectorAll() { return []; },
    contains: () => false,
  };
  bar._children.push(menu);

  const canvasEl = { querySelector: (sel) => (sel === '#td-route-more-btn' ? btn : (sel === '#td-route-more-menu' ? menu : null)) };

  const sandbox = {
    document: doc,
    window: { innerWidth: 1200, innerHeight: 800, addEventListener() {} },
    console,
  };
  vm.runInNewContext(src, sandbox);
  return { sandbox, doc, body, bar, btn, menu, canvasEl, attrs, btnHandlers, menuHandlers };
}

const clickEvent = () => ({ stopPropagation() {}, preventDefault() {} });

await check('opening the menu portals it to <body> and anchors it fixed under ⋯', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());

  assert.equal(p.menu.hidden, false, 'the panel is shown');
  assert.equal(p.menu.parentNode, p.body, 'the panel left the bar (a z-index inside that context could never win)');
  assert.equal(p.menu.style.position, 'fixed', 'and is positioned against the viewport');
  assert.equal(p.menu.style.zIndex, '100200', 'above the sheet chrome, like the preset popover');
  assert.equal(p.menu.style.left, '686px', 'right-aligned to ⋯ (900 - 214)');
  assert.equal(p.menu.style.top, '306px', 'just below it (300 + 6)');
  assert.equal(p.attrs['aria-expanded'], 'true', 'the disclosure says it is open');
});

await check('closing returns it to the bar and clears the viewport anchoring', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  p.btnHandlers.click(clickEvent());

  assert.equal(p.menu.hidden, true, 'the panel is hidden again');
  assert.equal(p.menu.parentNode, p.bar, 'and lives in the bar again, where the next render expects it');
  assert.equal(p.menu.style.position, '', 'no stale fixed positioning is left behind');
  assert.equal(p.menu.style.left, '' , 'nor its coordinates');
  assert.equal(p.attrs['aria-expanded'], 'false', 'the disclosure says it is closed');
});

await check('a menu near the bottom edge flips above the opener instead of off screen', async () => {
  const p = buildPage({ left: 864, right: 900, top: 744, bottom: 780, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  // 780 + 6 + 180 = 966 > 792 available → flip above: 744 - 180 - 6.
  assert.equal(p.menu.style.top, '558px', 'placed above ⋯ (got ' + p.menu.style.top + ')');
});

await check('a press inside the portaled menu is not treated as an outside click', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  // The document listener is the transient-surface dismisser. A press on
  // something the menu does NOT contain closes it…
  const outside = p.doc._listeners.click;
  assert.equal(typeof outside, 'function', 'an outside press is watched for');
  outside({ target: { id: 'somewhere-else' } });
  assert.equal(p.menu.hidden, true, 'a press outside dismisses the transient panel');

  // …while a press ON an item is inside — it must reach the button's own
  // handler, so the dismisser has to know the menu left the bar.
  p.btnHandlers.click(clickEvent());
  p.menu.contains = (t) => !!t && t.id === 'an-item-inside-the-menu';
  outside({ target: { id: 'an-item-inside-the-menu' } });
  assert.equal(p.menu.hidden, false, 'a press on one of its items keeps the menu open for the action');
});

await check('an item-set change closes through the menu owner (no stranded panel on <body>)', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  assert.equal(typeof p.menu._tdCloseMore, 'function', 'the menu exposes the one closer other modules must use');
  p.menu._tdCloseMore(false);
  assert.equal(p.menu.parentNode, p.bar, 'closing through it restores the panel too');
  assert.equal(p.menu.hidden, true, 'and hides it');
});

if (failures.length) {
  process.stdout.write('\n' + failures.length + ' failed:\n');
  for (const f of failures) process.stdout.write('  - ' + f + '\n');
  process.exit(1);
}
process.stdout.write('\nwhere-route-actions: ' + passed + ' passed\n');

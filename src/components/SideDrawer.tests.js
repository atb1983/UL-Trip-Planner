'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULE_PATH = path.join(__dirname, 'SideDrawer.mjs');
const CSS_PATH = path.join(__dirname, 'SideDrawer.css');

function loadSideDrawer() {
  const win = {};
  const sandbox = { window: win, console };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(MODULE_PATH, 'utf8'), sandbox, { filename: 'SideDrawer.mjs' });
  return win.SideDrawer;
}

test('SideDrawer class builders cover open, collapsed, auto-hide, off and enter states', () => {
  const SD = loadSideDrawer();
  assert.equal(SD.layoutClass({ open: true, collapsed: false, autoHide: false }),
    'td-side-drawer-layout td-side-drawer-layout--open');
  assert.equal(SD.layoutClass({ open: true, collapsed: true, autoHide: false }),
    'td-side-drawer-layout td-side-drawer-layout--collapsed');
  assert.equal(SD.layoutClass({ open: true, collapsed: false, autoHide: true }),
    'td-side-drawer-layout td-side-drawer-layout--open td-side-drawer-layout--autohide');
  assert.equal(SD.layoutClass({ open: true, collapsed: false, autoHide: false, right: true }),
    'td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--open');
  assert.equal(SD.layoutClass({ open: false, collapsed: false, autoHide: true }),
    'td-side-drawer-layout td-side-drawer-layout--off');
  assert.equal(SD.drawerClass({ enter: true, collapsed: true }),
    'td-side-drawer td-side-drawer--enter td-side-drawer--collapsed');
  assert.equal(SD.drawerClass({}), 'td-side-drawer');
});

test('SideDrawer state persistence reads and writes canonical 1/0 values with defaults', () => {
  const SD = loadSideDrawer();
  const store = {};
  const storage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = v; },
  };
  const cfg = {
    storage,
    collapsedKey: 'td_test_collapsed',
    autoHideKey: 'td_test_autohide',
    defaultCollapsed: true,
    defaultAutoHide: false,
  };
  assert.equal(JSON.stringify(SD.readState(cfg)), JSON.stringify({ collapsed: true, autoHide: false }));
  SD.writeState(cfg, { collapsed: false, autoHide: true });
  assert.equal(store.td_test_collapsed, '0');
  assert.equal(store.td_test_autohide, '1');
  assert.equal(JSON.stringify(SD.readState(cfg)), JSON.stringify({ collapsed: false, autoHide: true }));
  storage.setItem('td_test_collapsed', 'true');
  storage.setItem('td_test_autohide', 'false');
  assert.equal(JSON.stringify(SD.readState(cfg)), JSON.stringify({ collapsed: true, autoHide: false }));
});

test('SideDrawer bind wires canonical data attributes without stealing panel IDs', () => {
  const SD = loadSideDrawer();
  const calls = [];
  const makeNode = (action) => ({
    getAttribute: (name) => (name === 'data-td-side-drawer' ? action : null),
    addEventListener: (type, fn) => { if (type === 'click') calls.push({ action, fn }); },
  });
  const nodes = ['reveal', 'collapse', 'autohide', 'close', 'expand'].map(makeNode);
  const root = { querySelectorAll: (sel) => (sel === '[data-td-side-drawer]' ? nodes : []) };
  const bound = SD.bind(root, {
    onReveal: () => calls.push('onReveal'),
    onCollapse: () => calls.push('onCollapse'),
    onAutoHide: () => calls.push('onAutoHide'),
    onClose: () => calls.push('onClose'),
    onExpand: () => calls.push('onExpand'),
  });
  assert.equal(bound, true);
  assert.deepEqual(calls.map((c) => c.action), ['reveal', 'collapse', 'autohide', 'close', 'expand']);
  calls.forEach((c) => c.fn({ preventDefault() {} }));
  assert.deepEqual(calls.slice(5), ['onReveal', 'onCollapse', 'onAutoHide', 'onClose', 'onExpand']);
});

test('SideDrawer CSS owns the desktop grid, rail, hover/focus reveal and reduced motion', () => {
  const css = fs.readFileSync(CSS_PATH, 'utf8');
  assert.match(css, /@media \(min-width: 1100px\)/);
  assert.match(css, /\.td-side-drawer-layout--open\s*\{\s*grid-template-columns:\s*minmax\(var\(--td-side-drawer-width-min,\s*280px\),\s*var\(--td-side-drawer-width-max,\s*340px\)\)\s+minmax\(0,\s*1fr\)/);
  assert.match(css, /\.td-side-drawer-layout > \.td-side-drawer-main\s*\{[\s\S]{0,80}grid-column:\s*2/);
  assert.match(css, /\.td-side-drawer-layout--right\.td-side-drawer-layout--open\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(/);
  assert.match(css, /\.td-side-drawer-layout--right > \.td-side-drawer-main\s*\{\s*grid-column:\s*1/);
  assert.match(css, /\.td-side-drawer-layout--right > \.td-side-drawer\s*\{\s*grid-column:\s*2/);
  assert.match(css, /\.td-side-drawer-layout > \.td-side-drawer\s*\{[\s\S]{0,80}grid-column:\s*1/);
  // Nested layouts: a right drawer's placement must not reach the main/drawer
  // pair of an inner left layout (e.g. the HNP meal plan inside the sim layout).
  assert.doesNotMatch(css, /\.td-side-drawer-layout--right \.td-side-drawer(?:-main)?\s*\{/);
  assert.match(css, /\.td-side-drawer--collapsed/);
  assert.match(css, /\.td-side-drawer-layout--open\.td-side-drawer-layout--autohide:has\(\.td-side-drawer:hover\)/);
  assert.match(css, /\.td-side-drawer-layout--open\.td-side-drawer-layout--autohide:has\(\.td-side-drawer__top :focus\)/);
  assert.match(css, /\.td-side-drawer-layout--open\.td-side-drawer-layout--autohide:has\(\.td-side-drawer__body :focus\)/);
  assert.match(css, /\.td-side-drawer__reveal\s*\{/);
  assert.match(css, /\.td-side-drawer-layout--autohide\.td-side-drawer-layout--open[\s\S]{0,300}\.td-side-drawer__reveal\s*\{\s*display: flex;/);
  assert.match(css, /\.td-side-drawer-layout \.td-side-drawer\.td-side-drawer--collapsed\s*\{[\s\S]{0,400}background:\s*transparent/);
  assert.match(css, /\.td-side-drawer-layout \.td-side-drawer\.td-side-drawer--collapsed\s*\{[\s\S]{0,300}padding:\s*0;/);
  assert.match(css, /\.td-side-drawer-layout \.td-side-drawer\.td-side-drawer--collapsed\s*\{[\s\S]{0,400}width:\s*var\(--td-side-drawer-rail-width/);
  assert.match(css, /\.td-side-drawer--collapsed \.td-side-drawer__title-wrap[\s\S]{0,600}display:\s*none/);
  assert.match(css, /\.td-side-drawer--collapsed \.td-side-drawer__toggle::after[\s\S]{0,300}background:\s*linear-gradient\(to bottom/);
  assert.match(css, /@media \(min-width: 1100px\)[\s\S]*?\.td-side-drawer--collapsed\s*\{[\s\S]{0,160}height:\s*calc\(100vh - 96px\)/);
  assert.match(css, /\.td-side-drawer__toggle\s*\{/);
  assert.match(css, /\.td-side-drawer__action\s*\{/);
  assert.match(css, /\.td-side-drawer__action--autohide\[aria-pressed="true"\]/);
  assert.match(css, /\.td-side-drawer__action--close:hover/);
  assert.match(css, /\.td-side-drawer\[hidden\]\s*\{\s*display: none !important;\s*\}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('SideDrawer actions builds the canonical auto-hide, collapse and close cluster', () => {
  const SD = loadSideDrawer();
  const html = SD.actions({
    autoHide: true,
    collapsed: false,
    bodyId: 'test-body',
    labels: { autoHide: 'Auto-hide drawer', collapse: 'Collapse panel', close: 'Close panel' },
    ids: { autoHide: 'btn-autohide', collapse: 'btn-collapse', close: 'btn-close' },
    close: true,
  });
  assert.match(html, /class="td-side-drawer__action td-side-drawer__action--autohide is-on[^"]*" id="btn-autohide" data-td-side-drawer="autohide" aria-pressed="true"/);
  assert.match(html, /class="td-side-drawer__action td-side-drawer__action--collapse[^"]*" id="btn-collapse" data-td-side-drawer="collapse" aria-expanded="true" aria-controls="test-body"/);
  assert.match(html, /class="td-side-drawer__action td-side-drawer__action--close[^"]*" id="btn-close" data-td-side-drawer="close"/);
  assert.match(html, /aria-label="Auto-hide drawer"/);
  assert.match(html, /aria-label="Close panel"/);
  const collapseOnly = SD.actions({ autoHide: false, close: false, labels: { collapse: 'Collapse x' } });
  assert.equal((collapseOnly.match(/<button/g) || []).length, 1);
  assert.match(collapseOnly, /data-td-side-drawer="collapse"/);
});

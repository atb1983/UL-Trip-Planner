/**
 * Debug 2: reproduce group-toggle disable using the panel-content harness mock.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PANEL_DIR = path.join(__dirname, '..', 'panels');

// Copy the exact harness helpers (createMockElement etc.) by loading them via
// the test file's own exports is not possible (it runs tests), so re-implement
// the same mock (already validated by the existing suite).
function createMockElement(tagName) {
  const el = {
    tagName: (tagName || 'DIV').toUpperCase(),
    _innerHTML: '',
    _textContent: '',
    children: [],
    classList: {
      _classes: new Set(),
      add(c) { this._classes.add(c); },
      remove(c) { this._classes.delete(c); },
      contains(c) { return this._classes.has(c); },
      toggle(c, v) { if (v === undefined) v = !this.contains(c); if (v) this.add(c); else this.remove(c); },
    },
    attributes: {},
    style: {},
    _dataset: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; },
    hasAttribute(k) { return this.attributes[k] !== undefined; },
    removeAttribute(k) { delete this.attributes[k]; },
    get dataset() { return this._dataset; },
    addEventListener(evt, fn) {
      if (!this._listeners) this._listeners = {};
      if (!this._listeners[evt]) this._listeners[evt] = [];
      this._listeners[evt].push(fn);
    },
    dispatchEvent(event) {
      const type = typeof event === 'string' ? event : (event && event.type);
      if (this._listeners && this._listeners[type]) {
        this._listeners[type].slice().forEach(fn => fn.call(this, event));
      }
    },
    querySelector(sel) { const all = this.querySelectorAll(sel); return all.length ? all[0] : null; },
    querySelectorAll(sel) {
      const results = [];
      function walk(node) {
        if (!node || !node.children) return;
        for (const child of node.children) {
          let match = false;
          if (sel.startsWith('#') && child.getAttribute('id') === sel.slice(1)) match = true;
          else if (sel.startsWith('.') && child.classList.contains(sel.slice(1))) match = true;
          else if (sel.toLowerCase() === child.tagName.toLowerCase()) match = true;
          if (match) results.push(child);
          walk(child);
        }
      }
      walk(this);
      return results;
    },
    closest(sel) {
      let curr = this;
      while (curr) {
        if (sel.startsWith('.') && curr.classList && curr.classList.contains(sel.slice(1))) return curr;
        if (sel.startsWith('#') && curr.getAttribute && curr.getAttribute('id') === sel.slice(1)) return curr;
        curr = curr.parentElement;
      }
      return null;
    },
    appendChild(child) { if (child) { child.parentElement = this; this.children.push(child); } return child; },
    scrollIntoView() {},
    contains() { return true; },
    focus() {},
    get isConnected() { return true; },
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._textContent || this._innerHTML; },
    set(val) { this._textContent = String(val); this._innerHTML = String(val); },
  });
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._innerHTML; },
    set(val) {
      this._innerHTML = String(val);
      this._textContent = String(val);
      this.children = [];
      const VOID_TAGS = { br: 1, img: 1, input: 1, hr: 1, meta: 1, link: 1, area: 1, base: 1, col: 1, embed: 1, source: 1, track: 1, wbr: 1 };
      const tagRegex = /<(\/?)([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
      const stack = [this];
      let match;
      let lastIdx = 0;
      while ((match = tagRegex.exec(this._innerHTML)) !== null) {
        if (match.index > lastIdx && stack.length) {
          const rawTxt = this._innerHTML.slice(lastIdx, match.index).trim();
          if (rawTxt) stack[stack.length - 1]._textContent = (stack[stack.length - 1]._textContent || '') + rawTxt;
        }
        lastIdx = match.index + match[0].length;
        const isClosing = match[1] === '/';
        const childTag = match[2].toLowerCase();
        const childAttrs = match[3] || '';
        if (isClosing) { if (stack.length > 1) stack.pop(); continue; }
        const childEl = createMockElement(childTag);
        const parent = stack[stack.length - 1];
        childEl.parentElement = parent;
        const idMatch = /id=["']([^"']+)["']/i.exec(childAttrs);
        if (idMatch) childEl.setAttribute('id', idMatch[1]);
        const classMatch = /class=["']([^"']+)["']/i.exec(childAttrs);
        if (classMatch) classMatch[1].split(/\s+/).forEach(c => c && childEl.classList.add(c));
        const idxMatch = /data-idx=["']([^"']+)["']/i.exec(childAttrs);
        if (idxMatch) childEl.setAttribute('data-idx', idxMatch[1]);
        const attrRe = /([a-z][a-z0-9-]*)="([^"]*)"/gi;
        let attrMatch;
        while ((attrMatch = attrRe.exec(childAttrs)) !== null) childEl.setAttribute(attrMatch[1], attrMatch[2]);
        const bareRe = /\s(hidden|checked|selected|disabled|multiple|readonly|required|autofocus|open)(?=[\s>]|$)/gi;
        let bareMatch;
        while ((bareMatch = bareRe.exec(childAttrs)) !== null) childEl.setAttribute(bareMatch[1], '');
        const valueMatch = /value=["']([^"']*)["']/i.exec(childAttrs);
        if (valueMatch) childEl.value = valueMatch[1];
        parent.children.push(childEl);
        if (!VOID_TAGS[childTag] && !/\/\s*$/.test(childAttrs)) stack.push(childEl);
      }
    },
  });
  return el;
}

const storage = {};
const ls = {
  getItem: (k) => (k in storage ? storage[k] : null),
  setItem: (k, v) => { storage[k] = String(v); },
  removeItem: (k) => { delete storage[k]; },
};

const doc = {
  createElement: (t) => createMockElement(t),
  head: { appendChild: () => {} },
  body: createMockElement('body'),
  getElementById: () => null,
  addEventListener: () => {},
  _clickListeners: [],
  addEventListener: function (t, fn) { if (t === 'click') this._clickListeners.push(fn); },
};

const mockWindow = {
  localStorage: ls,
  document: doc,
  console: { log: () => {}, warn: () => {}, error: () => {} },
  TripLogsRepository: {
    getAll: () => [
      { name: 'North Peak', locationName: 'Banff', km: 12.5, elevationGain: 620, durationHrs: 5.5, date: '2026-07-20' },
      { name: 'South Loop', locationName: 'Yosemite', km: 8, date: '2026-03-10' },
      { name: 'East Ridge', locationName: 'Alps', distanceKm: 22, elevation: 1400, durationDays: 2, date: '2025-09-01' },
    ],
  },
  UserStatsRepository: { get: () => ({}) },
  globalAppEventBus: { emit: () => {} },
  _sharedPanel: {
    t: (k, f) => f || '',
    buildHeroBanner: (o) => '<div class="shared-hero">' + ((o && o.title) || 'hero') + '</div>',
    buildEmptyState: (o) => '<div class="shared-empty">' + ((o && o.title) || 'empty') + '</div>',
    buildOpenFullBtn: (id, label, icon) => '<button type="button" class="panel-open-full-btn" id="' + id + '"><span>' + (icon || '⛶') + '</span> ' + (label || '') + '</button>',
    buildViewToggle: (l1, l2, active) => '<div class="panel-view-toggle" role="group" aria-label="View mode">' +
      '<button class="panel-view-chip' + (active === 'grid' ? ' active' : '') + '" data-view="grid" type="button">' + l1 + '</button>' +
      '<button class="panel-view-chip' + (active === 'table' ? ' active' : '') + '" data-view="table" type="button">' + l2 + '</button></div>',
    wireViewToggle: () => {},
    wireOpenFullBtn: () => {},
    wireSearch: () => {},
    wireCatChips: () => {},
    wireCardClicks: () => {},
    applyI18n: () => {},
  },
  Event: function (t) { this.type = t; },
};

function loadPanel(file) {
  const src = fs.readFileSync(path.join(PANEL_DIR, file), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const sandbox = {
    console, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: () => {},
    document: doc, window: mockWindow, Event: mockWindow.Event, localStorage: ls,
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: file });
  return mockWindow;
}

const win = loadPanel('HistoryPanel.mjs');
const slotEl = doc.createElement('div');
doc.body.appendChild(slotEl);
win.HistoryPanel.mount(slotEl);

function click(el) {
  const ev = { type: 'click', stopPropagation: () => {}, target: el };
  el.dispatchEvent(ev);
  // Also fire document listeners (outside-click close) like the browser.
  doc._clickListeners.slice().forEach(fn => fn(ev));
}

let grid = slotEl.querySelector('#hist-view-grid-container');
console.log('M1 grouping-on:', grid.classList.contains('hist-grouping-on'), '| stored:', storage['td_hist_group']);

// Open ⋯
click(slotEl.querySelector('#hist-overflow-btn'));
const popover = slotEl.querySelector('#hist-overflow-popover');
console.log('popover hidden after open:', popover.hasAttribute('hidden'));

// Click the group toggle (disable)
const toggle = slotEl.querySelector('#hist-group-toggle');
console.log('toggle aria-checked:', toggle.getAttribute('aria-checked'));
click(toggle);

// Re-read after remount (the toggle handler re-mounts the panel)
grid = slotEl.querySelector('#hist-view-grid-container');
console.log('after toggle → grouping-on:', grid.classList.contains('hist-grouping-on'), '| stored:', storage['td_hist_group']);

// Reopen popover, click toggle again (re-enable)
click(slotEl.querySelector('#hist-overflow-btn'));
const toggle2 = slotEl.querySelector('#hist-group-toggle');
console.log('reopen toggle aria-checked:', toggle2.getAttribute('aria-checked'));
click(toggle2);
grid = slotEl.querySelector('#hist-view-grid-container');
console.log('after re-enable → grouping-on:', grid.classList.contains('hist-grouping-on'), '| stored:', storage['td_hist_group']);

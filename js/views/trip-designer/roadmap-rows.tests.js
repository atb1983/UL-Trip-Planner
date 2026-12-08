// A LONG ROAD BREAKS INTO ROWS (user request 2026-12-08)
// ======================================================
// The designer's road is one strip: with enough stops the far end runs off the
// panel, so a long trip looked like a short one. `tdRenderRouteRoadmap` now caps
// a row and draws a BREAK between rows — a dashed rule with the word for it.
//
// The contract pinned here is structural, because that is what broke: every
// stop renders exactly once, rows never leave a lone node on its own row (a row
// of one reads as a second journey), and the seam sits BETWEEN two rows.
//
// Run: node js/views/trip-designer/roadmap-rows.tests.js

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The module is ESM (one import of the shared trip-point owner); this harness
// runs it in a vm, so the import line goes — nothing else top-level needs it.
const src = fs.readFileSync(path.join(__dirname, 'location.mjs'), 'utf8')
  .replace(/^import\s[^\n]*\n/gm, '');

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  \u2713 ' + name);
  } catch (e) {
    failures.push(name + ' \u2014 ' + e.message);
    console.log('  \u2717 ' + name);
  }
}

/** The smallest DOM the renderer touches. */
function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    className: '', textContent: '', style: {}, hidden: false, attrs: {}, _children: [],
    classList: {
      _set: {},
      add(n) { this._set[n] = true; },
      remove(n) { delete this._set[n]; },
      toggle(n, on) {
        if (on === undefined) { if (this._set[n]) delete this._set[n]; else this._set[n] = true; }
        else if (on) this._set[n] = true;
        else delete this._set[n];
      },
      contains(n) { return !!this._set[n]; },
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    appendChild(c) { this._children.push(c); c.parentNode = this; return c; },
    removeChild(c) { const i = this._children.indexOf(c); if (i >= 0) this._children.splice(i, 1); return c; },
    addEventListener() {},
    focus() {},
    getBoundingClientRect() { return { left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10 }; },
  };
  Object.defineProperty(el, 'firstChild', { get() { return this._children[0] || null; } });
  Object.defineProperty(el, 'childNodes', { get() { return this._children; } });
  return el;
}

/** A filled location pill, the shape `_pushSlot` reads. */
function pill(label) {
  const p = makeEl('button');
  p.classList.add('filled');
  const txt = makeEl('span');
  txt.textContent = label;
  p.querySelector = (sel) => (sel === '.td-pill-text' ? txt : null);
  return p;
}

/** Render the road with `stopCount` stops between a start and an end. */
function render(stopCount) {
  const track = makeEl('div');
  const root = makeEl('div');
  root.querySelector = (sel) => (sel === '#td-roadmap-track' ? track : null);
  const stops = [];
  for (let i = 0; i < stopCount; i++) stops.push(pill('Stop ' + (i + 1)));
  const stopsHost = { querySelectorAll: (sel) => (sel === '.td-location-pill' ? stops : []) };
  const origin = pill('Start');
  const dest = pill('End');
  const canvasEl = {
    querySelector(sel) {
      if (sel === '#td-route-roadmap') return root;
      if (sel === '#td-roadmap-track') return track;
      if (sel === '#td-pill-origin') return origin;
      if (sel === '#td-pill-dest') return dest;
      if (sel === '#td-extra-dests') return stopsHost;
      return null;
    },
  };
  const sandbox = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp, setTimeout, clearTimeout,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.document = {
    activeElement: null,
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, getElementById() { return null; },
    createElement: makeEl,
  };
  sandbox.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  sandbox.tdResolveBadgeText = (key, fallback) => fallback;
  sandbox.tdI18nFmt = (key, fallback) => fallback;
  sandbox.tdStopCapState = () => ({ destSet: true });
  sandbox.tdGetState = () => ({});
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  sandbox.tdRenderRouteRoadmap(canvasEl, {});
  return track;
}

const rowsOf = (track) => track._children.filter((c) => c.className === 'td-roadmap-row');
const breaksOf = (track) => track._children.filter((c) => c.className === 'td-roadmap-break');
function nodesOf(el) {
  let n = 0;
  for (const c of el._children) if (String(c.className).indexOf('td-roadmap-node') === 0) n++;
  return n;
}
/** Every node in the whole road, across its rows. */
function totalNodes(track) {
  return rowsOf(track).reduce((sum, row) => sum + nodesOf(row), 0);
}

check('a short road is ONE row and no break', () => {
  const track = render(0);
  assert.equal(rowsOf(track).length, 1, 'start + end is a single row');
  assert.equal(breaksOf(track).length, 0, 'nothing to break on a two-node road');
  assert.equal(track.classList.contains('is-multi-row'), false, 'and the strip keeps its single-line layout');
  assert.equal(nodesOf(rowsOf(track)[0]), 2);
});

check('past the row cap the road breaks into rows, seam BETWEEN them', () => {
  const track = render(7); // start + 7 stops + end = 9 nodes
  assert.equal(rowsOf(track).length, 2, 'nine nodes are two rows');
  assert.equal(breaksOf(track).length, 1, 'with exactly one break');
  assert.equal(track.classList.contains('is-multi-row'), true);
  assert.equal(totalNodes(track), 9, 'every stop still renders exactly once');
  assert.deepEqual(track._children.map((c) => c.className),
    ['td-roadmap-row', 'td-roadmap-break', 'td-roadmap-row'],
    'the break sits between the rows, not above or below them');
});

check('no row is left carrying a single node', () => {
  // Six nodes would be 5 + 1; the cap gives 4 + 2 instead.
  const track = render(4);
  const sizes = rowsOf(track).map(nodesOf);
  assert.deepEqual(sizes, [4, 2], 'got rows of ' + JSON.stringify(sizes));
});

check('the break says what it is, and is not read out as content', () => {
  const track = render(7);
  const brk = breaksOf(track)[0];
  const txt = brk._children.find((c) => c.className === 'td-roadmap-break-text');
  assert.equal(txt.textContent, 'Route continues');
  assert.equal(brk.getAttribute('role'), 'presentation');
});

console.log('\njs/views/trip-designer/roadmap-rows: ' + passed + ' passed, ' + failures.length + ' failed');
failures.forEach((f) => console.log('  \u2717 ' + f));
process.exitCode = failures.length ? 1 : 0;

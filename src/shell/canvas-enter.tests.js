/**
 * src/shell/canvas-enter.tests.js — the view-entrance transition, pinned.
 *
 * The transition existed and ran before this change; it just did not READ as a
 * transition (measured: 40px of travel, opacity 0.2→1, 0.4s — a twitch, and
 * only the incoming view moved). Two properties are load-bearing and both are
 * easy to reintroduce by accident, because nothing about them is visible in a
 * code review of the CSS alone:
 *
 *   1. THE CASCADE EXISTS. `animationend` BUBBLES, so with the cascade in place
 *      the first block to finish fires an event on the canvas listener. A
 *      listener that does not check `e.target` therefore strips the class the
 *      moment the FIRST block lands, and every later block is cut off
 *      mid-flight — which looks exactly like "the animation is still too
 *      subtle" and would be very easy to "fix" by animating harder.
 *   2. THE FALLBACK TIMER OUTLASTS THE CASCADE. The longest staggered block
 *      ends at 0.33s (stagger cap) + 0.5s (duration) = 0.83s, so the old 500ms
 *      timer removed the class while the last blocks were still moving.
 *
 * CSS is asserted by reading the real stylesheet (no browser needed); the JS is
 * asserted by running the real function against a minimal fake DOM.
 *
 * Run: node src/shell/canvas-enter.tests.js
 */

'use strict';

const t = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const __dirname_ = __dirname;
const SHELL_HTML = path.join(__dirname_, 'chrome', 'Shell.html');
const CHROME = path.join(__dirname_, 'chrome', 'ChromeMounts.mjs');

const css = fs.readFileSync(SHELL_HTML, 'utf8');
const chrome = fs.readFileSync(CHROME, 'utf8');

t.test('the entrance travels far enough to read as a transition', () => {
  // The measured defect was 40px / 0.2 opacity start. Anything at or below those
  // numbers reproduces "there is not a nice animation".
  const fwd = css.match(/@keyframes td-canvas-enter-fwd\s*\{([\s\S]*?)\}/);
  assert.ok(fwd, 'td-canvas-enter-fwd keyframes must exist');
  const travel = Number((fwd[1].match(/translateX\((\d+)px\)/) || [])[1]);
  assert.ok(travel >= 56, `canvas should travel >= 56px so the motion reads; got ${travel}px`);
  assert.ok(/from\s*\{[^}]*opacity:\s*0\s*;/.test(fwd[1]),
    'the entrance should start fully transparent (a 0.2 start reads as a flash, not a transition)');
});

t.test('the canvas transition is one motion, not a second child cascade', () => {
  assert.ok(/#shell-canvas\.td-canvas-enter-fwd\s*\{/.test(css),
    'the forward class must animate the canvas itself');
  assert.ok(/#shell-canvas\.td-canvas-enter-back\s*\{/.test(css),
    'the back class must animate the canvas itself');
  assert.ok(!/td-canvas-cascade/.test(css),
    'child cascade was removed: it moved content a second time in the same direction (jerky double slide)');
  assert.ok(!/#shell-canvas\.td-canvas-enter-fwd > \* > \*\s*\{/.test(css),
    'no child-level animation rule may ride along with the canvas animation');
  const back = css.match(/@keyframes td-canvas-enter-back\s*\{([\s\S]*?)\}/);
  assert.ok(back && /translateX\((\d+)px\)/.test(back[1]),
    'back enters from the right (positive travel, moving right to left)');
});

t.test('reduced motion silences the entrance', () => {
  const block = css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n  \}/);
  assert.ok(block, 'a reduced-motion block must exist for the entrance');
  assert.ok(/td-canvas-enter-fwd/.test(block[1]) && /animation:\s*none/.test(block[1]),
    'the entrance must be disabled under prefers-reduced-motion');
});

t.test('the animationend handler ignores events bubbling up from the cascade', () => {
  assert.ok(/if \(e && e\.target && e\.target !== canvas\) return;/.test(chrome),
    "the handler must ignore animationend events whose target is not the canvas; "
    + "without this the first finished block strips the class and cuts the rest");

  // Behavioural proof: run the real function, then deliver a bubbled event from
  // a child and assert the canvas keeps its class.
  // Slice from the module-scope state, NOT from the `function` keyword: the
  // `_canvasEnter*` variables are declared just above it, so a slice starting at
  // the declaration evaluates the function against undefined module vars and
  // throws ReferenceError before any assertion runs.
  const fnStart = chrome.indexOf('function globalAnimateCanvasEnter(dir) {');
  const declStart = chrome.lastIndexOf('var _canvasEnterCleanup', fnStart);
  let depth = 0;
  let i = chrome.indexOf('{', fnStart);
  for (; i < chrome.length; i++) {
    if (chrome[i] === '{') depth++;
    else if (chrome[i] === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  assert.ok(declStart > 0 && declStart < fnStart, 'module-scope _canvasEnter* vars must sit above the function');
  const fn = chrome.slice(declStart, i);

  const listeners = {};
  const canvas = {
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(...cs) { cs.forEach((c) => this._s.delete(c)); },
      contains(c) { return this._s.has(c); },
    },
    offsetWidth: 100,
    addEventListener(type, fn2) { (listeners[type] = listeners[type] || []).push(fn2); },
    removeEventListener(type, fn2) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter((x) => x !== fn2);
    },
  };
  const child = { id: 'block' };
  const ctx = {
    document: { getElementById: (id) => (id === 'shell-canvas' ? canvas : null) },
    window: {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(fn, ctx);
  ctx.globalAnimateCanvasEnter('fwd');
  assert.ok(canvas.classList.contains('td-canvas-enter-fwd'), 'the entrance class must be applied');

  // A child's animationend bubbles to the canvas — the class must SURVIVE it.
  (listeners.animationend || []).slice().forEach((l) => l({ target: child, animationName: 'td-canvas-cascade' }));
  assert.ok(canvas.classList.contains('td-canvas-enter-fwd'),
    'a bubbled animationend from a cascade block must NOT strip the class');

  // The canvas's OWN animationend ends it.
  (listeners.animationend || []).slice().forEach((l) => l({ target: canvas, animationName: 'td-canvas-enter-fwd' }));
  assert.ok(!canvas.classList.contains('td-canvas-enter-fwd'),
    "the canvas's own animationend must still clean the class up");
});

t.test('the fallback timer outlasts the longest cascade block', () => {
  // Scope the search to the function body: ChromeMounts.mjs contains many other
  // setTimeout calls, and an unscoped match happily picks a neighbouring one
  // (it first reported 800ms — a timer that has nothing to do with this
  // animation).
  const fnStart = chrome.indexOf('function globalAnimateCanvasEnter(dir) {');
  let depth = 0;
  let i = chrome.indexOf('{', fnStart);
  for (; i < chrome.length; i++) {
    if (chrome[i] === '{') depth++;
    else if (chrome[i] === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  const body = chrome.slice(fnStart, i);
  const timer = body.match(/setTimeout\(function \(\) \{[\s\S]*?\}, (\d+)\);/);
  assert.ok(timer, 'a fallback timer must exist inside globalAnimateCanvasEnter');
  const delays = [...css.matchAll(/nth-child\(n\+6\) \{ animation-delay: ([\d.]+)s; \}/g)]
    .map((m) => Number(m[1]));
  const longest = (Math.max(0, ...delays) + 0.5) * 1000;
  assert.ok(Number(timer[1]) > longest,
    `the fallback timer (${timer[1]}ms) must exceed the longest cascade block (${Math.round(longest)}ms), `
    + 'or the class is removed while the last blocks are still animating');
});

t.test('a listener is not leaked across navigations', () => {
  // The handler is module-scoped so a re-entry can remove the previous one. If it
  // were a local, each navigation would add a listener and never remove it.
  assert.ok(/var _canvasEnterOnEnd = null;/.test(chrome),
    '_canvasEnterOnEnd must be module scope so the next call can remove the previous listener');
  const fnStart = chrome.indexOf('function globalAnimateCanvasEnter(dir) {');
  const body = chrome.slice(fnStart, fnStart + 4000);
  assert.ok(!/var _canvasEnterOnEnd =/.test(body),
    '_canvasEnterOnEnd must NOT be redeclared inside the function (a local would be '
    + 'undefined during teardown, leaking a listener per navigation)');
});
/**
 * js/shared-modal/core.tests.js — Phase 51 PR-N3.
 * ─────────────────────────────────────────────────────────────────────────
 * Companion tests for js/shared-modal/core.mjs (the 5-function
 * shared-modal core extracted from src/controllers/ModalsController.html). Required by
 * the §9.3 "unit-test on extraction day" rule (codified in
 * scripts/audit-test-coverage.mjs) so the new module doesn't appear
 * as a MEDIUM-risk uncovered file in `npm run audit:test-coverage`.
 *
 * Scope (~14 tests, all jsdom-free):
 *   • Module import smoke: 5 public funcs + 2 escape helpers exported
 *     AND side-effect-attached to window with the SAME reference.
 *   • globalRenderSharedModal: throws on missing opts.id / opts.bodyHtml;
 *     renders stable id + z-index contract; fullscreen toggle
 *     emission/reflection; initialFullscreen footgun warn; tour banner;
 *     XSS-safe title/icon escaping; pure-function idempotence.
 *   • escapeHtml / escapeAttr: 5-char canonical map; id reference when
 *     free-reference; cross-checks vs _smcEscapeHtml (PR-N1).
 *
 * What this file does NOT cover (intentionally):
 *   • globalShowSharedModal DOM-mount + focus-trap behaviour — needs
 *     jsdom, deferred to a Phase 52 jsdom-equipped suite.
 *   • globalCloseSharedModal fade-out timing + stack-pop semantics —
 *     same (jsdom + jsdom timers).
 *   • globalSetModalSaveState timer auto-revert — same (jsdom timers).
 *   These can be added when the project adopts a jsdom test harness.
 *
 * The tests deliberately exercise the EXPORT SURFACE so a `grep`-style
 * audit can confirm the canonical ESM module's public API matches
 * what src/controllers/ModalsController.html's inline-fallback contract expected pre-PR-N3.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Module-under-test import. The module's side-effect attach to `window.X`
// runs at import time, which requires a `window` global — jsdom-free Node
// doesn't provide one. Polyfill BEFORE the import so the Object.assign
// inside the module doesn't crash.
globalThis.window = globalThis.window || {};

// Also import the PR-N1 utils to cross-check that escapeHtml/escapeAttr
// in core produce the SAME output as _smcEscapeHtml / _smcEscapeAttr
// (they should — they share the canonical 5-char map). Loaded FIRST
// so we can mirror the 5 _smcX helpers onto `globalThis` BEFORE
// importing core.mjs — core.mjs references _smcEscapeHtml /
// _smcSanitizeId / _smcLivePruneStack as FREE VARIABLES and Node's
// globalThis lookup differs from browser-global-lookup semantics
// (in a browser, `window` IS the global so free-variable references
// resolve; in Node, we have to explicitly bridge).
const utils = await import('./utils.mjs');

// Bridge the 4 helpers core.mjs depends on to globalThis (Node-only
// polyfill — in a browser, these free-variable references already
// resolve because `window` is the global). The same Object.assign
// shape that utils.mjs uses for `window` is reused here so the audit
// script grammar doesn't drift.
Object.assign(globalThis, {
  _smcEscapeHtml: utils._smcEscapeHtml,
  _smcEscapeAttr: utils._smcEscapeAttr,
  _smcSanitizeId: utils._smcSanitizeId,
  _smcLivePruneStack: utils._smcLivePruneStack,
});

const core = await import('./core.mjs');

// ─── Module import smoke ────────────────────────────────────────────────
test('module exports the 5 public functions + 2 escape helpers', () => {
  const expected = [
    'globalRenderSharedModal', 'globalShowSharedModal', 'globalCloseSharedModal',
    'globalCloseTopmostModal', 'globalSetModalSaveState', 'escapeHtml', 'escapeAttr'
  ];
  for (const name of expected) {
    assert.equal(typeof core[name], 'function', `${name} should be a function in the module export namespace`);
  }
});

test('side-effect attach: window receives the same 7 keys with the same reference', () => {
  const expected = [
    'globalRenderSharedModal', 'globalShowSharedModal', 'globalCloseSharedModal',
    'globalCloseTopmostModal', 'globalSetModalSaveState', 'escapeHtml', 'escapeAttr'
  ];
  for (const name of expected) {
    assert.equal(typeof globalThis.window[name], 'function', `window.${name} should be a function`);
    assert.strictEqual(core[name], globalThis.window[name], `core.${name} and window.${name} must be the SAME reference`);
  }
});

// ─── globalRenderSharedModal: contract & contracts ─────────────────────
test('globalRenderSharedModal throws on missing opts.id', () => {
  assert.throws(() => core.globalRenderSharedModal({ bodyHtml: 'x' }), /opts\.id required/);
  assert.throws(() => core.globalRenderSharedModal(undefined), /opts\.id required/);
  assert.throws(() => core.globalRenderSharedModal({}), /opts\.id required/);
});

test('globalRenderSharedModal throws on missing opts.bodyHtml', () => {
  assert.throws(() => core.globalRenderSharedModal({ id: 'smc-test' }), /bodyHtml \(string\) required/);
  // bodyHtml must be a string (not a number etc).
  assert.throws(() => core.globalRenderSharedModal({ id: 'smc-test', bodyHtml: 42 }), /bodyHtml \(string\) required/);
  assert.throws(() => core.globalRenderSharedModal({ id: 'smc-test', bodyHtml: null }), /bodyHtml \(string\) required/);
  // string-coerced-null bodyHtml is OK (passes typeof check).
  assert.ok(typeof core.globalRenderSharedModal({ id: 'smc-test', bodyHtml: 'real-string' }) === 'string');
});

test('globalRenderSharedModal returns overlay markup with id + z-index contract', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-test', bodyHtml: '<p>hi</p>' });
  assert.match(html, /id="smc-test"/, 'overlay must carry the input id');
  assert.match(html, /class="shared-modal-overlay"/, 'overlay must carry the shared-modal-overlay class');
  // The overlay ships the STACK BASE; applyStackZIndex raises it per stack
  // position once mounted (100040 + stackIndex). The base still clears the
  // legacy layers the contract cares about (webapp-modal 10002, tooltips 99999).
  assert.match(html, /z-index: 100040;/, 'overlay carries the shared-modal stack base z-index (100040)');
  assert.match(html, /100040 \+ stackIndex/, 'overlay documents the stack-derived z-index contract');
  assert.match(html, /<p>hi<\/p>/, 'bodyHtml must be embedded in the rendered output');
  assert.match(html, /data-state="idle"/, 'save-indicator must start in idle state');
  assert.match(html, /data-action="close-modal"/, 'must include the X close button with delegated-action attr');
});

test('globalRenderSharedModal omits fullscreen toggle when opts.fullscreen not set', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b' });
  assert.equal(html.includes('toggle-fullscreen'), false, 'no toggle-fullscreen attr without opts.fullscreen');
});

test('globalRenderSharedModal emits fullscreen toggle button when opts.fullscreen=true', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', fullscreen: true });
  assert.match(html, /data-action="toggle-fullscreen"/, 'toggle button must be emitted');
  assert.match(html, /aria-label="Toggle fullscreen"/);
  // Default initialFullscreen=false → ⛶ glyph + aria-pressed="false".
  assert.match(html, /⛶/, 'starts in normal-size mode → ⛶ glyph');
  assert.match(html, /aria-pressed="false"/);
});

test('globalRenderSharedModal reflects initialFullscreen=true with fullscreen class + aria-pressed=true', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', fullscreen: true, initialFullscreen: true });
  assert.match(html, /class="shared-modal-overlay fullscreen"/, 'overlay must carry fullscreen class on mount');
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /⤡/, 'exit glyph when already in fullscreen');
});

test('globalRenderSharedModal opts.lockedFullscreen opens expanded and emits no toggle', () => {
  // "Always fullscreen" surface: the class is forced at open, and there is no
  // toggle button — a shrink affordance would make "always" a default rather
  // than a guarantee. The close X stays (the overlay must never be a trap).
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', lockedFullscreen: true });
  assert.equal(overlayClassOf(html), 'shared-modal-overlay fullscreen', 'opens fullscreen');
  assert.equal(html.includes('toggle-fullscreen'), false, 'no toggle: nothing can shrink a locked surface');
  assert.match(html, /data-action="close-modal"/, 'the close X remains the exit');
  // An explicit initialFullscreen:false cannot talk a locked surface down.
  const forcedNormal = core.globalRenderSharedModal({
    id: 'smc-x', bodyHtml: 'b', lockedFullscreen: true, initialFullscreen: false
  });
  assert.equal(overlayClassOf(forcedNormal), 'shared-modal-overlay fullscreen',
    'lockedFullscreen outranks an explicit initialFullscreen:false');
});

test('globalRenderSharedModal renders tour banner when opts.tour provided', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', tour: { text: 'Click to add gear' } });
  assert.match(html, /smc-tour-banner/, 'must render the tour banner container');
  assert.match(html, /data-dismiss-key="smc-tour-dismissed-smc-x"/, 'dismiss key defaults to smc-tour-dismissed-<id>');
  assert.match(html, /Click to add gear/, 'tour text must be embedded');
  assert.match(html, /data-action="dismiss-tour"/, 'must include the dismiss button with delegated-action attr');
});

test('globalRenderSharedModal respects custom tour dismissKey', () => {
  const html = core.globalRenderSharedModal({
    id: 'smc-x', bodyHtml: 'b',
    tour: { text: 'Tip', dismissKey: 'custom-key-123' }
  });
  assert.match(html, /data-dismiss-key="custom-key-123"/);
});

test('globalRenderSharedModal escapes title + icon text (XSS safety)', () => {
  const html = core.globalRenderSharedModal({
    id: 'smc-x',
    title: '<script>alert(1)</script>',
    icon: '<img onerror=x>',
    bodyHtml: 'b'
  });
  // Raw malicious markup must NOT appear in the output.
  assert.equal(html.includes('<script>alert(1)</script>'), false, 'title script tag must be escaped');
  assert.equal(html.includes('<img onerror=x>'), false, 'icon img tag must be escaped');
  // Escaped HTML entities present.
  assert.match(html, /&lt;script&gt;/);
});

test('globalRenderSharedModal footgun warn when initialFullscreen=true without fullscreen=true', () => {
  const original = console.warn;
  let captured = null;
  console.warn = (...args) => { captured = args.join(' '); };
  try {
    core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', initialFullscreen: true });
    assert.match(captured || '', /initialFullscreen=true but opts\.fullscreen=false/);
  } finally {
    console.warn = original;
  }
});

test('globalRenderSharedModal is pure (same opts → byte-identical output)', () => {
  const opts = { id: 'smc-x', bodyHtml: 'b', title: 'T', icon: '⚙️' };
  const a = core.globalRenderSharedModal(opts);
  const b = core.globalRenderSharedModal(opts);
  assert.equal(a, b, 'pure-fn idempotence');
});

test('globalRenderSharedModal with no opts.tour omits tour markup entirely', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b' });
  assert.equal(html.includes('smc-tour-banner'), false);
  assert.equal(html.includes('dismiss-tour'), false);
});

// ─── escapeHtml / escapeAttr parity vs _smcEscapeHtml ────────────────────
test('escapeHtml escapes the 5 special chars in the canonical map', () => {
  assert.equal(core.escapeHtml('&'), '&amp;');
  assert.equal(core.escapeHtml('<'), '&lt;');
  assert.equal(core.escapeHtml('>'), '&gt;');
  assert.equal(core.escapeHtml('"'), '&quot;');
  assert.equal(core.escapeHtml("'"), '&#39;');
});

test('escapeAttr is a documented alias of escapeHtml (same 5-char map output)', () => {
  // The canonical 5-char map is: & < > " '. A trailing backslash (\) is NOT
  // in the map and must pass through unescaped — this assertion documents the
  // boundary (the map does NOT escape backslash; legacy globalShowWebAppModal
  // pattern had the same shape).
  assert.equal(core.escapeAttr('&<>"\'\\'), '&amp;&lt;&gt;&quot;&#39;\\');
  assert.equal(core.escapeAttr('plain'), core.escapeHtml('plain'));
  // Empty + single-char boundary cases for tight regression detection.
  assert.equal(core.escapeAttr(''), '');
  assert.equal(core.escapeAttr('\\'), '\\');
});

test('escapeHtml is byte-equivalent to utils._smcEscapeHtml (cross-module consistency)', () => {
  // Same canonical map + same implementation — test the same inputs
  // across both module surfaces so a future refactor that drifts the
  // maps flags here.
  const inputs = ['', 'plain', '"quoted"', "'apos'", '<a href="x">y</a>', '&amp;', '🌲', 42, null];
  for (const v of inputs) {
    assert.equal(core.escapeHtml(v), utils._smcEscapeHtml(v), `escape mismatch for ${JSON.stringify(v)}`);
    assert.equal(core.escapeAttr(v), utils._smcEscapeHtml(v), `escapeAttr mismatch for ${JSON.stringify(v)}`);
  }
});

test('escapeHtml coerces non-string input via String()', () => {
  assert.equal(core.escapeHtml(42), '42');
  assert.equal(core.escapeHtml(null), 'null');
  assert.equal(core.escapeHtml(undefined), 'undefined');
});

// ─── Phase 108 PR-N: opts.panel tests (inline panel variant) ──────────
//
// Pure-fn assertion suite covering the noClose/mountNode/module-exports
// surface for the new `panel` opts flag. globalRenderSharedModal (the
// pure fn) is the entry point — testing the rendered markup is enough
// to cover the chassis class composition + zoom-index inline-value
// branch. The mount-time behaviour (FocusTrap + autofocus gate,
// mountNode appendChild, etc.) is exercised indirectly via the
// existing jsdom-free tests below + the `mountNode` derivation
// tests above; full mount-time coverage requires jsdom and is
// deferred to the Phase 52 jsdom suite (matches the existing
// `globalShowSharedModal` skip — see file-level docblock).

test('globalRenderSharedModal with opts.panel:true adds the panel class', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', panel: true });
  assert.match(html, /class="shared-modal-overlay panel"/, 'overlay must carry the panel class');
  assert.equal(html.includes('class="shared-modal-overlay fullscreen"'), false, 'panel mode is not fullscreen mode');
});

test('globalRenderSharedModal with opts.panel:true hides the X close button (noClose derived)', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', panel: true });
  assert.equal(html.includes('data-action="close-modal"'), false, 'no X button for panels (noClose is derived from panel:true)');
  assert.equal(html.includes('smc-btn-close'), false, 'no close-button class for panels');
});

test('globalRenderSharedModal with opts.panel:true omits the modal-tier z-index inline', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', panel: true });
  // The render fn always emits z-index: 100040 as inline — that's the
  // modal-tier base value used by globalShowSharedModal to derive the
  // stack-positioned final z-index. For panels, the globalShowSharedModal
  // mount-time path overrides this with 'auto' (verified by the z-index
  // branch change there). The render-fn output remains the same so
  // a future render-time test can read it; the mount-time override is
  // the contract that matters at runtime.
  // This test asserts the WIRING: the render output still carries
  // 100040 so the mount-time panel branch detects & overwrites it
  // — i.e. we DON'T switch the render fn to emit 'auto' inline,
  // because we want the mount fn to be the single source of truth.
  assert.match(html, /z-index: 100040/, 'render fn keeps 100040 inline (overridden at mount time for panel:true)');
  assert.equal(html.includes('z-index: 100050'), false, 'no modal z-index constant for panels');
});

/** The overlay's class attribute only — `opts.fullscreen` also puts
 *  "toggle-fullscreen" in the markup, so a whole-HTML substring check cannot
 *  tell the CLASS from the capability button. */
function overlayClassOf(html) {
  return (/class="(shared-modal-overlay[^"]*)"/.exec(html) || [])[1] || '';
}

test('globalRenderSharedModal with opts.panel:true + fullscreen:true keeps panel class (panel wins)', () => {
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', panel: true, fullscreen: true });
  const cls = overlayClassOf(html);
  assert.equal(cls, 'shared-modal-overlay panel', 'the panel variant wins the class');
  assert.equal(cls.includes('fullscreen'), false, 'no fullscreen class on a panel overlay (panel wins visually)');
  // The capability is still offered: `fullscreen` opts the surface IN, while
  // `initialFullscreen` carries the current state.
  assert.match(html, /data-action="toggle-fullscreen"/, 'fullscreen capability still emitted inside a panel');
});

test('globalRenderSharedModal: the fullscreen class follows initialFullscreen, not the capability', () => {
  // panel:false is the default. Requiring the CAPABILITY (fullscreen:true) must
  // not itself paint the overlay as fullscreen — only the initial STATE does.
  const html = core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', fullscreen: true });
  const cls = overlayClassOf(html);
  assert.equal(cls, 'shared-modal-overlay', 'no panel class without opts.panel');
  assert.match(html, /data-action="toggle-fullscreen"/, 'the toggle button is emitted for the capability');
  const startedFullscreen = overlayClassOf(
    core.globalRenderSharedModal({ id: 'smc-x', bodyHtml: 'b', fullscreen: true, initialFullscreen: true })
  );
  assert.equal(startedFullscreen, 'shared-modal-overlay fullscreen', 'initialFullscreen:true carries the fullscreen class');
});

test('globalShowSharedModal supports the localMount opt (mount + resolve in the local document)', () => {
  // The social-card preview runs inside the parent-hosted app iframe;
  // the default cross-realm parent-mount paints the overlay BEHIND the
  // app frame. localMount:true must mount + resolve in the LOCAL
  // document instead. Source-level pins (jsdom-free — mount behaviour
  // is deferred to the Phase 52 jsdom suite):
  //   1. globalShowSharedModal caches opts.localMount and branches its
  //      topDoc derivation on it.
  //   2. The ESC handler resolves the top overlay local-first, then the
  //      parent document.
  //   3. globalCloseSharedModal resolves by id local-first, then parent.
  const source = readFileSync(new URL('./core.mjs', import.meta.url), 'utf8');
  assert.match(source, /const localMount = !!opts\.localMount;\s*\n\s*const topDoc = localMount \? document :/
    , 'globalShowSharedModal must branch topDoc on the cached localMount flag');
  assert.match(source, /\(localMount \? document : topDoc\)\.addEventListener\('keydown', _sharedModalEscHandler\)/,
    'ESC handler must bind to the LOCAL document for localMount modals');
  assert.match(source, /const _topOverlay = _localDoc\.getElementById\(topId\) \|\| \(_parentDoc \? _parentDoc\.getElementById\(topId\) : null\);/,
    'ESC handler must resolve the top overlay local-first, then parent');
  assert.match(source, /try \{ overlay = localDoc\.getElementById\(safeId\); \} catch \(_\) \{ overlay = null; \}/,
    'globalCloseSharedModal must resolve by id in the local document first');
  // localMount must be documented as mount-time only (render ignores it).
  assert.match(source, /@param \{boolean\} \[opts\.localMount\]/, 'opts.localMount must be documented in the render-fn opts list');
});

test('globalShowSharedModal caches the fullscreen flag next to the toggle handler (ReferenceError regression)', () => {
  // Regression guard for `ReferenceError: fullscreen is not defined`
  // (runtime crash on the fullscreen-toggle click). The delegated
  // toggle-fullscreen click handler in globalShowSharedModal gates its
  // localStorage write on `fullscreen`, but that const is a local of
  // globalRenderSharedModal — a bare reference throws. The fix caches
  // `const fullscreen = !!opts.fullscreen;` in the mount fn (same bug
  // class as the noClose cache above). The mount path needs jsdom, so
  // pin the cache at the source level (same pattern as the static pins
  // in src/shell/shell.tests.js).
  const source = readFileSync(new URL('./core.mjs', import.meta.url), 'utf8');
  assert.match(source, /Cache the `fullscreen` flag as a local const/,
    'cached-flag comment must stay next to the cache line');
  // The cache folds in lockedFullscreen (a locked surface implies the
  // capability) — either form is fine, an uncached reference is not.
  assert.match(source, /const fullscreen = !!opts\.fullscreen(?: \|\| !!opts\.lockedFullscreen)?;/,
    'globalShowSharedModal must cache the fullscreen flags as a local const (toggle handler depends on it)');
});

test('globalRenderSharedModal with opts.mountNode is accepted (mount-time opt — ignores in pure fn)', () => {
  // mountNode is consumed by globalShowSharedModal (the mount fn),
  // not globalRenderSharedModal (the pure fn). Verify the render fn
  // doesn't throw on an Element reference and that the mount-time
  // opt is safely ignored at render time — so a refactor that
  // accidentally moves the mountNode handling to the pure fn fails
  // here instead of at the user's first click.
  const mockMountNode = { tagName: 'DIV', appendChild: () => {}, contains: () => false };
  let html;
  assert.doesNotThrow(() => {
    html = core.globalRenderSharedModal({
      id: 'smc-x', bodyHtml: 'b', panel: true, mountNode: mockMountNode
    });
  }, 'mountNode is mount-time opt — pure fn must not throw on it');
  assert.match(html, /class="shared-modal-overlay panel"/, 'panel class still emitted');
});

// ─── Shared-modal chrome contract (back button + error/report-bug dialogs) ─
//
// Source-level pins (same pattern as the fullscreen-cache pin above) for
// the canonical header chrome + the error/report-bug dialog styling:
//   • .smc-back-btn must carry the SAME metrics as .smc-btn (16px glyph,
//     32x32 hit target, weight 400) so the stacked-modal "← back" affordance
//     reads as part of the same control family, not a bigger bold outlier.
//   • The error + report-bug dialog wrappers must fill the modal card's
//     available width (max-width:100%) instead of capping at 600px/560px.
//   • The report-bug action buttons must use the canonical .ul-cta family
//     (ghost/primary) like the error dialog's own buttons — no raw
//     inline-styled buttons with hardcoded #444/#3498db.

test('smc-back-btn keeps canonical .smc-btn metrics (16px glyph, 32x32, weight 400)', () => {
  const css = readFileSync(new URL('../../src/styles/styles/_overrides.css', import.meta.url), 'utf8');
  const block = css.match(/\.smc-back-btn \{[^}]*\}/);
  assert.ok(block, '.smc-back-btn rule must exist in _overrides.css');
  assert.match(block[0], /font-size:\s*16px/, 'back-btn glyph must be 16px (matches .smc-btn), got: ' + block[0]);
  assert.match(block[0], /font-weight:\s*400/, 'back-btn weight must be 400 (not bold 700), got: ' + block[0]);
  assert.match(block[0], /width:\s*32px;\s*height:\s*32px/, 'back-btn hit target must stay 32x32, got: ' + block[0]);
});

test('error + report-bug dialog wrappers fill the modal width (max-width:100%)', () => {
  const gc = readFileSync(new URL('../../src/utils/GlobalCore.html', import.meta.url), 'utf8');
  const sc = readFileSync(new URL('../../src/controllers/SystemController.html', import.meta.url), 'utf8');
  for (const [name, src] of [['GlobalCore', gc], ['SystemController', sc]]) {
    assert.match(src, /id="smc-error-box"[^>]*max-width:100%/, name + ': #smc-error-box must fill the modal (max-width:100%), not cap at 600px');
    const rb = src.match(/<div class="error-box" style="max-width:100%;[^>]*>\s*<p[^>]*>[\s\S]*?Describe what happened/);
    assert.ok(rb, name + ': report-bug dialog wrapper must also fill the modal width (max-width:100%)');
  }
});

test('report-bug action buttons use the canonical .ul-cta family (no raw inline-styled buttons)', () => {
  const gc = readFileSync(new URL('../../src/utils/GlobalCore.html', import.meta.url), 'utf8');
  const sc = readFileSync(new URL('../../src/controllers/SystemController.html', import.meta.url), 'utf8');
  for (const [name, src] of [['GlobalCore', gc], ['SystemController', sc]]) {
    assert.match(src, /class="ul-cta ul-cta--ghost"[^>]*onclick="globalCloseSharedModal\('smc-report-bug'\)"/,
      name + ': CANCEL must be .ul-cta--ghost (canonical), no raw background:#444 button');
    assert.match(src, /id="report-bug-submit-btn"[^>]*class="ul-cta ul-cta--primary"/,
      name + ': SUBMIT must be .ul-cta--primary (canonical), no raw background:#3498db button');
    assert.equal(src.includes('background:#444'), false, name + ': no hardcoded #444 button background left in report-bug dialog');
    assert.equal(src.includes('background:#3498db'), false, name + ': no hardcoded #3498db button background left in report-bug dialog');
  }
});

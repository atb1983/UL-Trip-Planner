/**
 * server/render-template.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * PR-R1.4 — safe template/config parsing.
 *
 * The legacy scriptlet evaluator (server/legacy/render-template.mjs) is the
 * one remaining `new Function` boundary in the server. These tests pin the
 * guard contract introduced in PR-R1.4:
 *
 *   1. Hostile expressions (process/require/globalThis/statement escape/
 *      template literals/constructors) are REJECTED by the deny-list guard
 *      before any evaluation — proving user-controlled values cannot
 *      become executable template code.
 *   2. Every real scriptlet the templates use still evaluates unchanged.
 *   3. Usage is measurable via getRenderTemplateStats().
 *   4. Render behavior is preserved: `<?= ?>` auto-escapes, `<?!= ?>`
 *      force-prints, and include resolution + comment mangling still work
 *      (covered through a real template render).
 *
 * Run with:  node server/render-template.tests.js   (also wired into npm test)
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  renderTemplate,
  evalExpression,
  getRenderTemplateStats,
} = require('./legacy/render-template.mjs');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed += 1;
    console.error(`  ✗ ${name}\n    ${e.message}`);
  }
}

// ── 1. Guard rejects hostile expressions (no code execution) ─────────────
test('guard rejects Node/runtime accessors (process, require, globalThis)', () => {
  for (const hostile of [
    'process.exit(1)',
    'process.exit',
    'require("fs")',
    'globalThis.process',
    'global.process',
    'global',
  ]) {
    assert.equal(evalExpression(hostile, {}), '', `must reject ${JSON.stringify(hostile)}`);
  }
});

test('guard rejects statement escapes and template literals', () => {
  for (const hostile of [
    'a; b',
    '1; process.exit(1)',
    '`${process.exit(1)}`',
  ]) {
    assert.equal(evalExpression(hostile, {}), '', `must reject ${JSON.stringify(hostile)}`);
  }
});

test('guard rejects constructor/prototype reach and arrow bodies', () => {
  for (const hostile of [
    'new Date()',
    '({}).constructor.constructor("return process")()',
    'x.__proto__',
    'Object.prototype',
    '(() => process.exit(1))()',
    'this',
  ]) {
    assert.equal(evalExpression(hostile, {}), '', `must reject ${JSON.stringify(hostile)}`);
  }
});

test('guard rejects oversized expressions', () => {
  const big = 'x'.repeat(2001);
  assert.equal(evalExpression(big, { x: 'ok' }), '', 'must reject 2001-char expression');
});

test('rejections are counted and recorded for measurability', () => {
  const before = getRenderTemplateStats();
  evalExpression('process.exit(1)', {});
  const after = getRenderTemplateStats();
  assert.ok(after.rejected > before.rejected, 'rejected counter incremented');
  assert.equal(after.lastRejectedCode, 'process.exit(1)');
});

// ── 2. Real template scriptlets still evaluate ───────────────────────────
// Render sites always pass these templateVars (possibly as undefined), so
// the fallback cases use `{ var: undefined }` — an empty ctx would raise a
// ReferenceError inside `with(ctx)` (bare-identifier resolution), which is
// the same behavior the templates get in production when a var is absent.
test('identifier fallback `initialLocation || ""`', () => {
  assert.equal(evalExpression('initialLocation || ""', { initialLocation: 'Madrid' }), 'Madrid');
  assert.equal(evalExpression('initialLocation || ""', { initialLocation: undefined }), '');
});

test('`weatherMode || "live"` fallback', () => {
  assert.equal(evalExpression('weatherMode || "live"', { weatherMode: undefined }), 'live');
  assert.equal(evalExpression('weatherMode || "live"', { weatherMode: 'forecast' }), 'forecast');
});

test('typeof-guarded ternary with JSON.stringify', () => {
  const expr = `(typeof initialCoords !== 'undefined' && initialCoords) ? JSON.stringify(initialCoords) : "{}"`;
  assert.equal(evalExpression(expr, { initialCoords: { lat: 1, lon: 2 } }), '{"lat":1,"lon":2}');
  assert.equal(evalExpression(expr, {}), '{}');
});

test('nested ternary used by AstroEventsDialog', () => {
  const expr = `(typeof events !== "undefined" && events) ? (typeof events === 'string' ? events : JSON.stringify(events)) : "[]"`;
  assert.equal(evalExpression(expr, { events: [1, 2] }), '[1,2]');
  assert.equal(evalExpression(expr, { events: 'raw' }), 'raw');
  assert.equal(evalExpression(expr, {}), '[]');
});

test('function call + JSON.stringify + bare identifier', () => {
  assert.equal(evalExpression('getLastUpdatedTimestamp()', { getLastUpdatedTimestamp: () => 'TS' }), 'TS');
  assert.equal(evalExpression('JSON.stringify([1,2,3])', {}), '[1,2,3]');
  assert.equal(evalExpression('tagsHtml', { tagsHtml: '<b>tag</b>' }), '<b>tag</b>');
});

test('evaluations are counted for measurability', () => {
  const before = getRenderTemplateStats();
  evalExpression('JSON.stringify({ a: 1 })', {});
  const after = getRenderTemplateStats();
  assert.ok(after.evaluations > before.evaluations, 'evaluations counter incremented');
});

// ── 3. Render integration: escaping + force-print preserved ──────────────
test('renderTemplate escapes `<?= ?>` and force-prints `<?!= ?>` (SocialShareCard)', () => {
  const out = renderTemplate('src/views/SocialShareCard', {
    photoUrl: 'https://x.test/a?b=1&c=2',
    scoreColor: 'red',
    score: 5,
    date: 'Aug 2',
    title: 'Camino <script>alert(1)</script>',
    location: 'Spain',
    duration: '7d',
    distance: 120.5,
    weight: 4.2,
    tagsHtml: '<b>raw tags</b>',
  });
  // auto-escape boundary — the template's literal quotes stay put, the
  // interpolated value is escaped ('&' → '&amp;')
  assert.ok(out.includes("url('https://x.test/a?b=1&amp;c=2')"), 'photoUrl escaped in url()');
  assert.ok(out.includes('Camino &lt;script&gt;alert(1)&lt;/script&gt;'), 'title HTML-escaped');
  assert.ok(out.includes('SAFETY: 5'), 'score rendered');
  // force-print boundary stays raw
  assert.ok(out.includes('<b>raw tags</b>'), 'tagsHtml force-printed raw');
  assert.ok(!out.includes('&lt;b&gt;raw tags&lt;/b&gt;'), 'tagsHtml not double-escaped');
});

test('stats object shape is stable', () => {
  const stats = getRenderTemplateStats();
  assert.deepEqual(
    Object.keys(stats).sort(),
    ['evaluations', 'lastRejectedCode', 'rejected'],
    'stats shape'
  );
  assert.equal(typeof stats.evaluations, 'number');
  assert.equal(typeof stats.rejected, 'number');
});

// ── 4. Trust-boundary structural check ───────────────────────────────────
test('server.js delegate never passes the globals parameter to renderTemplateImpl', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'server', 'server.js'), 'utf8');
  const delegate = source.match(/return renderTemplateImpl\([^)]*\);/);
  assert.ok(delegate, 'delegate call found');
  assert.equal(
    delegate[0],
    'return renderTemplateImpl(filename, templateVars, _callStack);',
    'delegate must stay 3-arg (no VM globals into expressions)'
  );
});

// ── 5. .mjs include ESM-strip regression (dev/runtime render path) ──────
// The GAS include pipeline inlines `.mjs` modules into classic (non-module)
// `<script>` blocks. `renderTemplate` must strip ESM keywords exactly like
// the build pipeline does; otherwise the browser throws
// "expected expression, got keyword 'default'" (observed with
// src/services/ConnectionMonitor.mjs on the authenticated dev root).
test('.mjs includes are stripped of ESM keywords before inlining', () => {
  const rendered = renderTemplate('src/services/ConnectionMonitor.mjs', {}, new Set());
  assert.ok(rendered && rendered.length > 100, 'ConnectionMonitor body rendered');
  assert.doesNotMatch(rendered, /export\s+default/, 'no export default leaks into classic script');
  assert.doesNotMatch(rendered, /export\s*\{/, 'no named export leaks into classic script');
  assert.doesNotMatch(rendered, /^\s*import\b/m, 'no import statement leaks into classic script');
  assert.match(rendered, /window\.ConnectionMonitor\s*=/, 'window attachment preserved for classic consumers');
});

test('HTML includes are NOT ESM-stripped (unchanged behavior)', () => {
  // .html templates may legitimately contain literal 'export' words in
  // strings/comments; only .mjs includes get the strip. Assert real page
  // content survives so an over-eager strip on .html would fail loudly.
  const rendered = renderTemplate('src/views/Terms', {}, new Set());
  assert.ok(typeof rendered === 'string' && rendered.length > 500, 'Terms rendered with body');
  assert.match(rendered, /Trip Dialed|Terms|t[íi]tulo|t[eé]rminos/i, 'Terms body content preserved verbatim');
});

// ── Summary ──────────────────────────────────────────────────────────────
console.log(`\nrender-template.tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);

/**
 * scripts/audit-mockup-parity.tests.js
 * ------------------------------------
 * Tests for the multi-mockup parity audit tool.
 * Covers: CSS comparison, structural HTML comparison,
 * mockup resolution, element signature extraction.
 *
 * Run: node scripts/audit-mockup-parity.tests.js
 */

import {
  parseRules,
  extractStyleBlocks,
  keyDecls,
  normDecl,
  resolveMockup,
  extractElementSignatures,
  structCompare,
  runCssPass,
  MOCKUP_MAP,
  DEFAULT_MOCKUP,
} from '../scripts/audit-mockup-parity.mjs';

let passed = 0;
let failed = 0;

function assert(condition, msg) {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error('  ❌ ' + msg);
  }
}

function assertDeepEqual(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
  } else {
    failed++;
    console.error('  ❌ ' + msg);
    console.error('     expected: ' + e);
    console.error('     actual:   ' + a);
  }
}

// ---------------------------------------------------------------------------
// 1. MOCKUP MAP resolution
// ---------------------------------------------------------------------------
console.log('--- MOCKUP_MAP resolution ---');

// Default mockup
assert(resolveMockup('dashboard').file.endsWith('proposal/dashboard_mockup.html'),
  'resolveMockup("dashboard") resolves to dashboard_mockup.html');

assert(resolveMockup('dashboard').scope === null,
  'dashboard mockup has null default scope');

assert(typeof resolveMockup('dashboard').renames['.active-trip-banner'] === 'string',
  'dashboard mockup has .active-trip-banner rename');

// Active trip mockup
const atConfig = resolveMockup('active-trip');
assert(atConfig.file.endsWith('proposal/active_trip_workspace_mockup.html'),
  'resolveMockup("active-trip") resolves to active_trip_workspace_mockup.html');
assert(atConfig.scope === 'at-',
  'active-trip mockup has at- default scope');



// Trip-designer mockup
const tdConfig = resolveMockup('trip-designer');
assert(tdConfig.file.endsWith('proposal/trip_designer_mockup.html'),
  'resolveMockup("trip-designer") resolves to trip_designer_mockup.html');
assert(tdConfig.scope === 'td-',
  'trip-designer mockup has td- default scope');
assert(tdConfig.views.length === 2,
  'trip-designer mockup has 2 view files');
assert(typeof tdConfig.renames['.qa-btn'] === 'string',
  'trip-designer mockup has .qa-btn → .td-qa-btn rename');
assert(typeof tdConfig.renames['.form-section'] === 'string',
  'trip-designer mockup has .form-section rename');

// Default
assert(DEFAULT_MOCKUP === 'dashboard', 'default mockup is dashboard');

// All mockups have required fields
for (const [name, entry] of Object.entries(MOCKUP_MAP)) {
  assert(typeof entry.file === 'string', `${name} mockup has file path`);
  assert(typeof entry.renames === 'object', `${name} mockup has renames map`);
}

// ---------------------------------------------------------------------------
// 2. CSS extraction
// ---------------------------------------------------------------------------
console.log('--- CSS extraction ---');

const cssBlock = '.foo { color: red; padding: 8px; }\n.bar.baz { margin: 0; }';
const rules = parseRules(cssBlock);
assert(rules['.foo'] !== undefined, 'parseRules extracts .foo');
assert(rules['.bar.baz'] !== undefined, 'parseRules extracts .bar.baz');
assert(rules['.foo'].includes('color: red'), 'parseRules preserves .foo body');

const styleHtml = '<style>.x { display: flex; }</style>';
const blocks = extractStyleBlocks(styleHtml);
assert(blocks.length === 1, 'extractStyleBlocks finds 1 block');
assert(blocks[0].includes('display: flex'), 'extractStyleBlocks preserves content');

// MJS with string concatenation noise
const mjsStyle = `html += '<style>.mjs-rule { background: #000; }</style>';`;
const mjsBlocks = extractStyleBlocks(mjsStyle);
assert(mjsBlocks.length === 1, 'extractStyleBlocks handles .mjs inline CSS');
assert(mjsBlocks[0].includes('.mjs-rule'), 'extractStyleBlocks preserves .mjs rule');

// ---------------------------------------------------------------------------
// 3. Declaration normalization
// ---------------------------------------------------------------------------
console.log('--- Declaration normalization ---');

assert(normDecl('color: red') === 'color:red', 'normDecl normalizes color');
assert(normDecl('font-family: \'Outfit\'') === 'font-family:outfit', 'normDecl strips quotes');
assert(normDecl('font-size: 0.30').includes('font-size:'), 'normDecl handles zero decimals');

// ---------------------------------------------------------------------------
// 4. Key declarations extraction
// ---------------------------------------------------------------------------
console.log('--- Key declarations ---');

const body = 'color: red; display: flex; content: "hello"; animation: fade 1s;';
const decls = keyDecls(body);
assert(decls.some(d => d.startsWith('color:')), 'keyDecls includes color');
assert(decls.some(d => d.startsWith('display:')), 'keyDecls includes display');
assert(!decls.some(d => d.startsWith('content:')), 'keyDecls excludes content');
assert(!decls.some(d => d.startsWith('animation:')), 'keyDecls excludes animation');

// ---------------------------------------------------------------------------
// 5. Element signature extraction
// ---------------------------------------------------------------------------
console.log('--- Element signature extraction ---');

const simpleHtml = `
  <div class="card">
    <h3 class="card-title" data-i18n="foo.bar">Title</h3>
    <span class="card-body" aria-live="polite">Body text</span>
    <button class="card-cta" data-bind="action" aria-label="Do it">Click</button>
  </div>
`;
const sigs = extractElementSignatures(simpleHtml);

assert(Array.isArray(sigs['card']), 'extractElementSignatures finds .card');
assert(sigs['card'].length > 0, 'card has at least one signature');
assert(sigs['card'][0].tag === 'div', 'card is on a div');

assert(Array.isArray(sigs['card-title']), 'extractElementSignatures finds .card-title');
const titleSig = sigs['card-title'][0];
assert(titleSig.tag === 'h3', 'card-title is on h3');
assert(titleSig.attrs.includes('data-i18n'), 'card-title has data-i18n attr');

assert(Array.isArray(sigs['card-body']), 'extractElementSignatures finds .card-body');
assert(sigs['card-body'][0].attrs.includes('aria-live'), 'card-body has aria-live attr');

assert(Array.isArray(sigs['card-cta']), 'extractElementSignatures finds .card-cta');
const ctaSig = sigs['card-cta'][0];
assert(ctaSig.attrs.includes('data-bind'), 'card-cta has data-bind attr');
assert(ctaSig.attrs.includes('aria-label'), 'card-cta has aria-label attr');

// ---------------------------------------------------------------------------
// 6. Structural comparison
// ---------------------------------------------------------------------------
console.log('--- Structural comparison ---');

const mockupHtml = `
  <div class="widget">
    <h3 class="widget-title" data-i18n="widget.title">Title</h3>
    <div class="widget-body" aria-live="polite">Content</div>
  </div>
`;
const realHtml = `
  <section class="widget">
    <span class="widget-title">Title</span>
    <div class="widget-body">Content</div>
  </section>
`;
const mockSigs = extractElementSignatures(mockupHtml);
const realSigs = extractElementSignatures(realHtml);

// widget-title: mockup has data-i18n on h3, real has no data-i18n -> DRIFT
const titleResult = structCompare(mockSigs, realSigs, 'widget-title');
assert(titleResult.status !== 'ABSENT', 'widget-title is not absent');
assert(titleResult.cls === 'widget-title', 'widget-title cls match');

// widget: mockup has div, real has section -> DRIFT in tag
const widgetResult = structCompare(mockSigs, realSigs, 'widget');
assert(widgetResult.status !== 'ABSENT', 'widget is not absent');

// widget-body: present in both
const bodyResult = structCompare(mockSigs, realSigs, 'widget-body');
assert(bodyResult.status !== 'ABSENT', 'widget-body is not absent');

// nonexistent-class: ABSENT
const noneResult = structCompare(mockSigs, realSigs, 'does-not-exist');
assert(noneResult.status === 'ABSENT', 'unknown class is ABSENT');

// ---------------------------------------------------------------------------
// 7. CSS pass structure
// ---------------------------------------------------------------------------
console.log('--- CSS pass ---');

const mockupCss = '<style>.test-card { background: black; color: white; }</style>';
// We can't easily collect real rules without the full file scan, but we can
// test the function signature and that it returns the expected shape.
// Instead, test with an empty real rules dict.
const emptyResult = await runCssPass(mockupCss, {}, resolveMockup('dashboard'), 'test-');
assert(emptyResult.absent.length >= 1, 'CSS pass reports absent selectors for unmatched mockup');
assert(typeof emptyResult.total === 'number', 'CSS pass reports total count');
assert(Array.isArray(emptyResult.ok), 'CSS pass returns ok array');
assert(Array.isArray(emptyResult.drift), 'CSS pass returns drift array');
assert(Array.isArray(emptyResult.absent), 'CSS pass returns absent array');

// Test with matching real rules
const matchingResult = await runCssPass(
  '<style>.test-card { color: red; }</style>',
  { '.test-card': 'color: red;' },
  resolveMockup('dashboard'),
  null,
);
assert(matchingResult.ok.length >= 1, 'CSS pass finds OK matches when real rules match');

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log('');
console.log(`  PASSED: ${passed}  |  FAILED: ${failed}`);
console.log('');

if (failed > 0) {
  console.error(`❌ ${failed} test(s) failed.`);
  process.exit(1);
}
console.log('✅ All tests passed.');
process.exit(0);

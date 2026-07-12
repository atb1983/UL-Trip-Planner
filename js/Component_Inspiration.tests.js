/**
 * Unit tests for `Component_Inspiration.js` — focused on the Phase-13.2
 * bug fix: hide the Plan button (and the card's click/keyboard handler)
 * when an inspiration suggestion has no usable coordinates.
 *
 * Earlier revisions used `!isTip` to gate every "is this card
 * clickable?" decision. That's wrong on a non-tip card whose `place`
 * object exists but has no `lat` / `lon` — typically the
 * `{ name: 'Dark Sky Area' }` fallback that slips past
 * `__isUsablePlace` in src/components/Inspiration.html when the user has
 * zero favorites + zero discovery places. Clicking that card
 * unconditionally called
 * `window.globalSelectLocation('Dark Sky Area', 'null', 'null', ...)`
 * and silently corrupted the next-plan state.
 *
 * The fix introduces `isActionable = !isTip && lat !== 'null' && lon
 * !== 'null'` and gates ALL FOUR of: the tooltip, the a11y role/tab
 * index, the onclick, the onkeydown, AND the Plan button itself.
 *
 * Test strategy: load the source via `vm.runInContext` with a minimal
 * `THEME` stub so we don't need GAS globals (PropertiesService,
 * UrlFetchApp, etc) just to read the renderer. This matches the
 * project's minimal-deps test style (see src/services/MissionWindowServiceTests.js
 * and api.service.tests.js — both avoid jest/vitest/node:test).
 *
 * Run with:    node js/Component_Inspiration.tests.js
 *              npm test  (parent package.json script runs this in
 *                         addition to api.service.tests.js)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — minimal no-deps test runner. Mirrors the style of
// src/services/MissionWindowServiceTests.js + api.service.tests.js so the project
// stays on a single in-house harness.
// ─────────────────────────────────────────────────────────────────────────

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Load the source file into an isolated VM context with minimal globals.
// We only need THEME — InspirationComponent.render doesn't reach for any
// GAS globals or browser APIs.
// ─────────────────────────────────────────────────────────────────────────

const sandbox = {
  console,
  // The renderer reads THEME.GEAR_CATEGORIES['navigation'].color for an
  // unused `navColor` const in render(); provide a stub so the lookup
  // resolves without a ReferenceError.
  THEME: { GEAR_CATEGORIES: { 'navigation': { color: '#3498db' } } }
};
vm.createContext(sandbox);
const source = fs.readFileSync(path.join(__dirname, '..', 'Component_Inspiration.mjs'), 'utf8');
// The source declares `InspirationComponent` with `const`, which is
// captured by the SCRIPT's lexical scope only (per Node's vm semantics);
// it does NOT propagate to the contextObject (sandbox). To make the
// renderer accessible from outside the script boundary, append an
// explicit assignment to `globalThis`. Inside the VM `globalThis` IS
// the sandbox, so this single line bridges script-scope-out to sandbox.
// The RHS `InspirationComponent` still resolves within the same
// runInContext call because top-level const bindings are visible to
// any inner code that runs in that script.
const exportedSource = source + '\n;globalThis.InspirationComponent = InspirationComponent;\n';
vm.runInContext(exportedSource, sandbox);

const InspirationComponent = sandbox.InspirationComponent;
if (!InspirationComponent || typeof InspirationComponent.render !== 'function') {
  console.error('FATAL: failed to load InspirationComponent from Component_Inspiration.js');
  process.exit(2);
}

// ─────────────────────────────────────────────────────────────────────────
// Fixtures — keep these tiny and explicit so a future maintainer
// reading the tests can see exactly what shape each branch expects.
// ─────────────────────────────────────────────────────────────────────────

const BASE_CHOICE = {
  badge: '🌲 ADVENTURE IDEA',
  icon: '🥾',
  text: 'Hey! Wanna explore somewhere new?',
  img: 'https://images.unsplash.com/test.jpg',
  activity: 'Hiking 🏔️',
  time: '2',
  travelLabel: '<span class="inspiration-travel-pill">📍 Local</span>'
};

// ─────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ── 1. The bug regression: non-tip + null coords → no Plan button
  await tester.group('InspirationComponent.render — Plan button hidden when coords missing', (t) => {
    const choice = { ...BASE_CHOICE, place: { name: 'Dark Sky Area', lat: null, lon: null } };
    const html = InspirationComponent.render(choice);
    t.assert(html && html.length > 0,
      'card body still RENDERS (no regression of the early-return guard)');
    t.assert(!/.insp-cta-btn/.test(html),
      'Plan button class `.insp-cta-btn` is NOT present when lat/lon are null');
    t.assert(!/PLAN/.test(html),
      'literal "PLAN" text is NOT present when lat/lon are null');
    t.assert(!/globalSelectLocation/.test(html),
      'card onclick/onkeydown handlers are NOT attached when lat/lon are null (was the original bug — silently firing with name/null/null params)');
    t.assert(!/aria-label=.Plan trip at ..*/.test(html),
      'no OUTER-card aria-label="Plan trip at ..." either (the tab index on featured-inspiration-card would route Enter/Space to a non-existent handler; tight regex avoids matching the inner settings/refresh buttons which legitimately keep role=button)');
    t.assert(html.includes('Dark Sky Area'),
      'place.name still appears in the rendered card body (user sees what the idea is, just can\'t Plan)');
  });

  // ── 2. Strong denied: TIPs are non-actionable too (defense-in-depth
  await tester.group('InspirationComponent.render — TIP cards never show Plan', (t) => {
    const choice = {
      ...BASE_CHOICE, type: 'TIP', badge: '💡 ULTRALIGHT WISDOM',
      text: 'Alpha Direct fleece is the best warmth-to-weight ratio for active layers.',
      place: { name: 'Irrelevant', lat: 40.4, lon: -3.7 }, // TIPs ignore place but include anyway
      activity: 'Planning 📋', time: '0'
    };
    const html = InspirationComponent.render(choice);
    t.assert(html.includes('Alpha Direct fleece'),
      'TIP card body renders the wisdom text');
    t.assert(!/globalSelectLocation/.test(html),
      'TIP card has no globalSelectLocation handler');
    t.assert(!/PLAN/.test(html),
      'TIP card has no Plan button');
  });

  // ── 3. Positive: non-tip + valid coords DOES show Plan
  await tester.group('InspirationComponent.render — Plan button visible when coords present', (t) => {
    const choice = { ...BASE_CHOICE, place: { name: 'Chamonix, FR', lat: 45.9237, lon: 6.8694 } };
    const html = InspirationComponent.render(choice);
    t.assert(html.includes('insp-cta-btn'),
      'Plan button class `.insp-cta-btn` IS present when coords are valid');
    t.assert(html.includes('PLAN'),
      '"PLAN" text IS present when coords are valid');
    t.assert(/globalSelectLocation/.test(html),
      'card click/keyboard handlers ARE attached when coords are valid');
    t.assert(html.includes('Chamonix'),
      'placeName appears in the rendered HTML');
    t.assert(/aria-label="Plan trip at Chamonix, FR"/.test(html),
      'a11y aria-label points at the placeName');
  });

  // ── 4. Edge case — coord exactly 0 is preserved by the `!= null` ternary
  await tester.group('InspirationComponent.render — coordinate 0 is preserved (not coerced to "null")', (t) => {
    // Null Island at lat=0/lon=0 (in the Atlantic). Unlikely but valid.
    const choice = { ...BASE_CHOICE, place: { name: 'Null Island', lat: 0, lon: 0 } };
    const html = InspirationComponent.render(choice);
    t.assert(html.includes('insp-cta-btn'),
      'Plan button IS rendered when lat=0/lon=0 (the `!= null` ternary preserves zero instead of coercing to "null")');
    t.assert(/\b0, 0\b/.test(html),
      'the tooltip displays `0, 0` literally (not `null, null`)');
  });

  // ── 5. Partial coords — only lat missing should still hide the button
  await tester.group('InspirationComponent.render — only lat or only lon missing → button hidden', (t) => {
    const onlyLat = { ...BASE_CHOICE, place: { name: 'Half', lat: 45, lon: null } };
    const onlyLon = { ...BASE_CHOICE, place: { name: 'Half', lat: null, lon: 6 } };
    t.assert(!/insp-cta-btn/.test(InspirationComponent.render(onlyLat)),
      'only lat missing → Plan button hidden');
    t.assert(!/insp-cta-btn/.test(InspirationComponent.render(onlyLon)),
      'only lon missing → Plan button hidden');
  });

  // ── 6. Early-return guard still applies: place = null OR placeholder name
  await tester.group('InspirationComponent.render — early-return guard still applies for structural nulls', (t) => {
    const nullPlace = { ...BASE_CHOICE, place: null };
    t.assert(InspirationComponent.render(nullPlace) === '',
      'place === null → empty string (the pre-existing guard still wins)');
    const placeholder = { ...BASE_CHOICE, place: { name: 'Current Base' } };
    t.assert(InspirationComponent.render(placeholder) === '',
      'place.name === "Current Base" → empty string (placeholder still filtered before render)');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => {
    console.error('Test runner crashed:', err);
    process.exit(2);
  });

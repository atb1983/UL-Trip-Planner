/**
 * GearClosetPanel.gear-repository.tests.js — PR-SEP-8c, audit D9.
 *
 * The panel claimed a "local mirror" it maintained through `window.GearRepository`
 * on every delete and on duplicate. No such mirror exists: nothing attaches
 * `window.GearRepository` in the running app, and the only definition anywhere
 * is the widget-PREVIEW stub (`src/components/WidgetsPanel.html:2300`), which
 * exposes ONLY `getAll()`.
 *
 * So the three WRITE branches were dead in the running app — `deleteItem`,
 * `createItem` and `save` were never functions on anything reachable. D9's
 * harm was not the dead bytes: the code named a second source of truth, and
 * `cachedGearItems` is the only local one — the same mechanism D1, D2 and D10
 * lean on to *look* like they worked. A claim of a second source is how the real
 * one stops being checked.
 *
 * The READ fallback is a different case and is deliberately KEPT: the preview
 * stub has `getAll()`, so it fires there and returns three fake items, while in
 * the running app it never fires. One test pins each of those two facts
 * separately, because conflating them is what a careless "remove it all" would
 * do.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PANEL = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');
const PREVIEW = fs.readFileSync(
  path.join(ROOT, 'src', 'components', 'WidgetsPanel.html'), 'utf8');

const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');
const panel = strip(PANEL);

test('the three dead WRITE branches are gone', () => {
  for (const m of ['GearRepository.deleteItem', 'GearRepository.createItem', 'GearRepository.save']) {
    assert.doesNotMatch(panel, new RegExp(m.replace('.', '\\.')),
      m + ' is still called — the mirror it claims to maintain does not exist');
  }
});

test('the panel makes no GearRepository WRITE at all', () => {
  const writes = [...panel.matchAll(/GearRepository\.\w+\s*\(/g)].map((m) => m[0]);
  // The only permitted use is the read, which is the preview-reachable one.
  const reads = writes.filter((w) => !/getAll/.test(w));
  assert.deepEqual(reads, [],
    'the panel must not WRITE through GearRepository: ' + reads.join(', '));
});

test('the read fallback is KEPT — it is not dead everywhere', () => {
  // Removing this would change widget-preview behaviour, which is not what D9
  // asks for. The distinction is the point of this suite.
  // The code holds the global in `repo` and calls `repo.getAll()`, so the shape
  // is `repo.getAll` — not `GearRepository.getAll`. The first version of this
  // assertion looked for the latter and failed on correct code.
  assert.match(panel, /var repo = window\.GearRepository;/,
    'the global must still be read');
  assert.match(panel, /typeof repo\.getAll === 'function'/,
    'the getAll read must remain — the preview stub exposes it, so it is reachable there');
});

test('the claim is recorded, so the branch is not misread as a second source', () => {
  // Asserted on the RAW source: `panel` is comment-stripped, so it can never
  // see the very documentation this test checks for. The first version failed
  // on correct code for exactly that reason.
  const at = PANEL.indexOf('var repo = window.GearRepository;');
  assert.ok(at > -1, 'the read fallback moved');
  const before = PANEL.slice(Math.max(0, at - 1000), at);
  assert.match(before, /PREVIEW|preview/i,
    'the read fallback must say WHERE it can fire, or the next reader assumes a mirror');
  assert.match(before, /running app/i,
    'and that it is dead in the running app — the distinction is the whole finding');
});

test('the preview stub really does expose only getAll', () => {
  // The premise the removal rests on, asserted rather than assumed. If a
  // deleteItem ever appears on the stub, these branches were NOT dead and this
  // suite's reasoning needs revisiting.
  const at = PREVIEW.indexOf('window.GearRepository = {');
  assert.ok(at > -1, 'the preview stub is gone — re-verify the premise');
  const brace = PREVIEW.indexOf('{', at);
  let depth = 0, end = brace;
  for (let i = brace; i < PREVIEW.length; i += 1) {
    if (PREVIEW[i] === '{') depth += 1;
    else if (PREVIEW[i] === '}') { depth -= 1; if (depth === 0) { end = i; break; } }
  }
  const stub = PREVIEW.slice(brace, end);
  assert.match(stub, /getAll/, 'the stub provides getAll (which is why the read is reachable)');
  for (const m of ['deleteItem', 'createItem', 'save']) {
    assert.doesNotMatch(stub, new RegExp(m),
      'the stub now has ' + m + ' — the removed branches were NOT dead');
  }
});

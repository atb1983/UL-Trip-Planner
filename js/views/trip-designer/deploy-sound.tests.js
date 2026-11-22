/**
 * deploy-sound.tests.js — CREATE TRIP says WHICH moment it is.
 *
 * User request 2026-11-22: "if all green when we create the trip we need a
 * distinct sound (if that plugin is enabled) it must be different than any
 * others".
 *
 * The deploy handler is one closure inside a 1,900-line wiring module that needs
 * a live canvas, so this pins the CONTRACT at the two seams that carry the
 * behaviour instead of mounting the form:
 *
 *  1. the handler plays 'ready' when tdAllRequiredComplete(state) is true and
 *     keeps 'fanfare' otherwise, gated on the Notifications plugin (the plugin
 *     that owns sound) — and no unconditional fanfare survives beside it;
 *  2. the 'ready' recipe is NOT a copy: it is the only four-note figure and the
 *     only one in D major, checked against the real recipe table rather than
 *     against a remembered name. A duplicated sound is the one thing the request
 *     forbids, and a name check cannot see it.
 *
 * Run: node js/views/trip-designer/deploy-sound.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  \u2713 ' + name);
  } catch (err) {
    failed++;
    console.log('  \u2717 ' + name + '\n      ' + (err && err.message));
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

const ROOT = path.join(__dirname, '..', '..', '..');
const WIRING = fs.readFileSync(path.join(__dirname, 'wiring.mjs'), 'utf8');
const NC = fs.readFileSync(path.join(ROOT, 'src', 'components', 'NotificationCenter.html'), 'utf8');

// ── The recipes, as the player defines them ─────────────────────────────────
const recipesStart = NC.indexOf('var SOUND_RECIPES');
const recipesEnd = NC.indexOf('var _audioCtx', recipesStart);
assert(recipesStart > -1 && recipesEnd > recipesStart, 'the recipe table is still in NotificationCenter');
const recipesBlock = NC.slice(recipesStart, recipesEnd);
const recipes = [...recipesBlock.matchAll(/([a-zA-Z]+):\s*\[([^\]]*)\]/g)].map((m) => ({
  name: m[1],
  body: m[2].replace(/\s+/g, ''),
  tones: (m[2].match(/\bt:/g) || []).length,
  hz: (m[2].match(/f:\s*([\d.]+)/g) || []).map((s) => Number(s.replace(/[^\d.]/g, ''))),
}));

console.log('\ndeploy-sound.tests.js — the CREATE TRIP ready sound\n');

check('the recipe table was actually read', function () {
  assert(recipes.length >= 8,
    'expected the whole vocabulary, got ' + recipes.length + ' recipe(s)');
  assert(recipes.some((r) => r.name === 'ready'), 'and it contains the ready sound');
});

check('the ready sound is not any other sound', function () {
  const ready = recipes.filter((r) => r.name === 'ready')[0];
  const others = recipes.filter((r) => r.name !== 'ready');
  assert(!others.some((r) => r.body === ready.body),
    'no other recipe has the same note sequence');
  assert(!others.some((r) => r.hz.join(',') === ready.hz.join(',')),
    'and none shares its exact frequencies');
  assert(!others.some((r) => r.tones === ready.tones),
    'it is the only ' + ready.tones + '-note figure (others: '
      + others.map((r) => r.name + ':' + r.tones).join(', ') + ')');
  assert(ready.hz[0] === 587.33 && ready.hz[ready.hz.length - 1] === 1174.66,
    'a D5 → D6 landing (got ' + ready.hz.join(' → ') + ')');
});

check('every recipe is distinct from every other', function () {
  const seen = {};
  recipes.forEach(function (r) {
    assert(!seen[r.body], 'recipes "' + seen[r.body] + '" and "' + r.name + '" are identical');
    seen[r.body] = r.name;
  });
});

check('the handler asks for ready only when every required field is green', function () {
  assert(/tdAllRequiredComplete\(state\)/.test(WIRING),
    'the handler asks the ONE completion seam, like the green bar and the enabled CTA');
  assert(/playSound\(_tdAllGreen \? 'ready' : 'fanfare'\)/.test(WIRING),
    'and plays ready for a complete trip, fanfare otherwise');
});

check('the sound is gated on the plugin that owns it', function () {
  assert(/tdIsPluginEnabled\('notifications'\)/.test(WIRING),
    'the Notifications plugin is asked before the sound is played');
  assert(/_tdSoundOn\s*&&[\s\S]{0,400}playSound\(/.test(WIRING),
    'and the play is guarded by that answer, so a disabled plugin stays silent');
});

check('no unconditional fanfare survives beside it', function () {
  const calls = WIRING.match(/playSound\('fanfare'\)/g) || [];
  assert(calls.length === 0,
    'a bare playSound(\'fanfare\') would sound over a NOT-ready trip (found ' + calls.length + ')');
});

process.stdout.write('\n' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);

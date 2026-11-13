/**
 * DiscoveryPanel.types.tests.js — the feed paints the PLACE'S TYPE, not a bucket.
 *
 * WHY THIS EXISTS. Both discovery providers send a coarse filter bucket
 * (`nature` / `historic` / `tourist` / `landmark`) plus a precise `type`
 * (Camp, Peak, Landmark … from `server/discovery-type.mjs`). The merge used to
 * read only the bucket, so a campsite and a castle both landed in the same
 * generic category and the feed said nothing about what the place was (user
 * report 2026-11-13). `Other` was also renamed to `Location`, because a
 * campsite is not "other".
 *
 * The real `_mergeLandmarks` is extracted and executed against a minimal
 * storage, so this pins the shipped function and not a copy of its rules.
 *
 * Run: node src/panels/DiscoveryPanel.types.tests.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const RAW = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'DiscoveryPanel.mjs'), 'utf8');

/** Comments blanked so source probes read code, not prose about code. */
function code(src) {
  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    const two = src.slice(i, i + 2);
    if (two === '/*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; out += ' '; continue; }
    if (two === '//' && src[i - 1] !== ':' && src[i - 1] !== '"' && src[i - 1] !== "'") {
      const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; out += ' '; continue;
    }
    out += src[i];
  }
  return out;
}
const SRC = code(RAW);

/** The balanced `function NAME(...) {…}` declaration, as source text. */
function fnSource(name) {
  const at = SRC.indexOf('function ' + name + '(');
  assert.notEqual(at, -1, 'not found: function ' + name);
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') {
      depth -= 1;
      if (depth === 0) return SRC.slice(at, i + 1);
    }
  }
  throw new Error('unbalanced block for ' + name);
}

// The panel's shared category list (src/panels/_shared-panel.mjs). Injected
// because the merge resolves a provider type against it.
const SORTED_CATS = ['Beach', 'Camp', 'Desert', 'Lake', 'Landmark', 'Location', 'Peak', 'Trail', 'Viewpoint'];

function makeStorage(seed) {
  const store = Object.assign({}, seed || {});
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

/** The real merge, executed with the panel's own dependency shapes. */
function loadMerge(storage, options) {
  const opts = options || {};
  let merge = fnSource('_mergeLandmarks');
  if (opts.ignoreType) {
    const before = merge;
    merge = merge.replace(/knownCat\(lm\.type\) \|\| /, '');
    assert.notEqual(merge, before, 'mutation: the type preference was removable');
  }
  const sandbox = {
    window: { localStorage: storage },
    console,
    Date,
    SORTED_CATS: SORTED_CATS,
    _readDismissed: function () { return {}; },
    _readPlaces: function () { return []; },
    _catImage: function () { return 'stub.jpg'; },
  };
  vm.createContext(sandbox);
  vm.runInContext(merge, sandbox, { filename: 'DiscoveryPanel.merge.mjs' });
  return sandbox._mergeLandmarks;
}

function landmark(props) {
  return Object.assign({ name: 'Spot', lat: 40.01, lon: -3.01 }, props);
}

function mergedCategory(props, options) {
  const storage = makeStorage({});
  const merge = loadMerge(storage, options);
  const result = merge([landmark(props)]);
  assert.equal(result.places.length, 1, 'the spot merges');
  return result.places[0].category;
}

test('a campsite paints as Camp, not as the generic bucket', () => {
  assert.equal(mergedCategory({ category: 'tourist', type: 'Camp' }), 'Camp',
    'the provider said Camp and the feed must say Camp');
});

test('a landmark paints as Landmark', () => {
  assert.equal(mergedCategory({ category: 'landmark', type: 'Landmark' }), 'Landmark',
    'the provider said Landmark');
  assert.equal(mergedCategory({ category: 'historic', type: 'Landmark' }), 'Landmark',
    'a historic landmark keeps its type over the coarse bucket');
});

test('a peak paints as Peak', () => {
  assert.equal(mergedCategory({ category: 'nature', type: 'Peak' }), 'Peak');
});

test('without a provider type the coarse bucket still answers', () => {
  assert.equal(mergedCategory({ category: 'nature' }), 'Trail', 'nature falls back to Trail');
  assert.equal(mergedCategory({ category: 'historic' }), 'Landmark', 'historic falls back to Landmark');
});

test('nothing classified → Location (the renamed bucket, never Other)', () => {
  assert.equal(mergedCategory({}), 'Location', 'an unclassified spot is a Location');
  assert.equal(mergedCategory({ category: 'landmark' }), 'Landmark',
    'a bare landmark bucket is still a Landmark, not the generic bucket');
  assert.equal(mergedCategory({ type: 'Other' }), 'Location', 'a legacy Other type maps to Location');
});

test('the feed never writes the retired bucket', () => {
  // `p.category === 'Other'` is the MIGRATION test for a feed saved before the
  // rename — reading it is right; writing or defaulting to it is not.
  assert.equal(SRC.indexOf("p.category = 'Other'"), -1, 'the panel never writes Other');
  assert.equal(SRC.indexOf("|| 'Other'"), -1, 'no default falls back to Other');
  assert.equal(SRC.indexOf("CAT_HERO['Other']"), -1, 'no lookup still names Other');
  assert.notEqual(SRC.indexOf("catMap[lm.category] || 'Location'"), -1,
    'the merge defaults to Location');
});

test('mutation proof: ignoring the provider type collapses to the bucket', () => {
  assert.equal(mergedCategory({ category: 'tourist', type: 'Camp' }, { ignoreType: true }), 'Landmark',
    'without the type preference a campsite reads as the tourist bucket — the assertions above depend on it');
});

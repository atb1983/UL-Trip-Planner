/**
 * GearEditDialog.activities.tests.js
 *
 * Best-For-Activity availability in the gear item dialog (user request):
 * - With the "Activities Customisation" plugin OFF only the "Any Activity"
 *   pill shows (specific activities are hidden — user request).
 * - With the plugin ON only activities the user left enabled
 *   (activity_<Label> !== 'false') show, plus a custom-activity pill when
 *   one is defined (flat customActivityName key OR designer's
 *   td_custom_activity JSON — same two seams as tdHasCustomActivity).
 * - The plugin is Pro-tier (fails closed via globalGetUserTier): a stale
 *   'true' flag without a pro tier behaves like OFF.
 * - Stored selections whose pills are hidden are pruned from the hidden
 *   edit-gear-best-activity value, falling back to 'any'.
 *
 * The harness extracts the dialog's inline <script> (same as
 * gearAutofill.tests.js loadDialog), stubs globalShowSharedModal to capture
 * bodyHtml, and drives window.globalShowEditGearModal directly.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert');

const DIALOG_SRC = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');
const SCRIPT_MATCH = DIALOG_SRC.match(/<script type="module">([\s\S]*?)<\/script>/);
assert.ok(SCRIPT_MATCH, 'GearEditDialog.html has an inline <script type="module"> block');

function makeDoc() {
  return {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    documentElement: { dataset: {} },
  };
}

function makeLs(seed) {
  const store = Object.assign({}, seed);
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

function openDialog(seed, itemData, tier) {
  let captured = null;
  const fakeDoc = makeDoc();
  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    localStorage: makeLs(seed),
    document: fakeDoc,
    JSON,
    Math,
    Set,
    Array,
    String,
    Number,
    Boolean,
    parseInt,
    parseFloat,
    isNaN,
    Storage: { agm: { getWeightUnit: () => 'g' } },
    setTimeout: () => {},
    window: null,
  };
  if (tier !== undefined) sandbox.__tier = tier;
  sandbox.window = sandbox;
  sandbox.globalSplitGearMultiValue = (v) =>
    String(v == null ? '' : v).split(';').map((s) => s.trim()).filter(Boolean);
  sandbox.globalEscapeEditGearTag = (v) => String(v);
  sandbox.globalDisplayablePhotoUrl = () => false;
  sandbox.globalValidProductUrl = () => false;
  sandbox.globalGetActiveDocument = () => fakeDoc;
  sandbox.globalShowSharedModal = (opts) => { captured = opts; };
  // Pro-tier gate: the Activities plugin fails closed for non-pro users.
  // Default the stub to 'pro' so plugin-ON cases exercise the pill logic;
  // CASE 8 overrides it to exercise the non-pro fail-closed path.
  sandbox.globalGetUserTier = () => sandbox.__tier || 'pro';
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
  sandbox.window.globalShowEditGearModal(itemData, () => {});
  assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
  return { html: captured.bodyHtml, opts: captured };
}

function pillIds(bodyHtml) {
  return (bodyHtml.match(/data-act="([^"]+)"/g) || [])
    .map((s) => s.replace('data-act="', '').replace('"', ''));
}

function hiddenActivityValue(bodyHtml) {
  const m = bodyHtml.match(/id="edit-gear-best-activity" value="([^"]*)"/);
  return m ? m[1] : null;
}

// ── CASE 1: plugin OFF (non-pro tier, no plugin flag) → only the Any
// Activity pill, untouched stored value ──
{
  const { html: body } = openDialog({}, { name: 'x' }, 'basic');
  assert.deepEqual(
    pillIds(body),
    ['any'],
    'plugin off hides the specific activity pills'
  );
  assert.strictEqual(hiddenActivityValue(body), 'any', 'fresh create defaults to any');
}

// ── CASE 2: plugin ON + Run disabled + flat custom → filtered + custom pill ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Run: 'false', customActivityName: 'Kayaking' },
    { name: 'x', bestForActivity: 'running' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'walk', 'cycling', 'custom'],
    'plugin on hides disabled Run and appends the custom activity pill'
  );
  assert.ok(body.includes('>✨ Kayaking</button>'), 'custom pill carries the user name');
  assert.strictEqual(
    hiddenActivityValue(body),
    'any',
    'stored running is pruned (pill hidden) and falls back to any'
  );
}

// ── CASE 3: plugin ON + Hike disabled, stored hiking;walk → walk survives ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Hike: 'false' },
    { name: 'x', bestForActivity: 'hiking;walk' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'walk', 'cycling', 'running'],
    'plugin on hides disabled Hike'
  );
  assert.strictEqual(hiddenActivityValue(body), 'walk', 'only hidden hiking is pruned');
}

// ── CASE 4: designer td_custom_activity JSON seam also counts ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', td_custom_activity: JSON.stringify({ name: 'Trail Running', intensity: 'high' }) },
    { name: 'x' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'walk', 'cycling', 'running', 'custom'],
    'designer custom-activity seam surfaces the custom pill'
  );
  assert.ok(body.includes('>✨ Trail Running</button>'), 'custom pill shows the designer name');
}

// ── CASE 6: plugin explicitly OFF hides all specific activity pills ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'false', activity_Run: 'false' },
    { name: 'x', bestForActivity: 'hiking;walk' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any'],
    'plugin explicitly off shows only the Any Activity pill'
  );
  assert.strictEqual(hiddenActivityValue(body), 'any', 'hidden pills are pruned and fall back to any');
}

// ── CASE 8: plugin is Pro-tier — a stale 'true' flag without a pro tier
// behaves like OFF (fails closed), and a pro tier re-enables the pills ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Run: 'false' },
    { name: 'x', bestForActivity: 'walk' },
    'basic'
  );
  assert.deepEqual(
    pillIds(body),
    ['any'],
    'non-pro tier fails closed: stale true flag still hides the specific pills'
  );
  assert.strictEqual(hiddenActivityValue(body), 'any', 'pruned to any for non-pro');
}

// ── CASE 5: custom pill is active when stored value already has it ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Walk: 'false', customActivityName: 'Paddling' },
    { name: 'x', bestForActivity: 'custom' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'cycling', 'running', 'custom'],
    'walk hidden, custom shown'
  );
  assert.ok(
    body.includes('class="act-pill active" data-act="custom"'),
    'stored custom selection renders active'
  );
  assert.strictEqual(hiddenActivityValue(body), 'custom', 'custom selection survives');
}

// ── CASE 7: modal contract — fullscreen toggle on, persistence-driven ──
{
  const { opts } = openDialog({}, { name: 'x' });
  assert.strictEqual(opts.fullscreen, true, 'fullscreen toggle button (⛶) is emitted');
  assert.ok(
    !Object.prototype.hasOwnProperty.call(opts, 'initialFullscreen'),
    'no explicit initialFullscreen so the smc-fs-gear-edit-modal-overlay persisted choice drives the open state'
  );
}

// ── CASE 8: prefilled CREATE maps canonical taxonomy keys onto the emoji'd
// pills — Shelter + Cook & Hydration (the Gear Optimizer's category rail
// passes bare keys) must light up their pill AND open the layer's
// subcategory row. Regression: the pillById map previously lacked both, so
// those categories opened with NO active pill and the sub prefill was
// silently dropped.
{
  const openPrefilled = (prefill) => {
    let captured = null;
    const fakeDoc = makeDoc();
    const sandbox = {
      console: { log: () => {}, warn: () => {}, error: () => {} },
      localStorage: makeLs({}),
      document: fakeDoc,
      JSON, Math, Set, Array, String, Number, Boolean, parseInt, parseFloat, isNaN,
      Storage: { agm: { getWeightUnit: () => 'g' } },
      setTimeout: () => {},
      window: null,
    };
    sandbox.window = sandbox;
    sandbox.globalSplitGearMultiValue = (v) =>
      String(v == null ? '' : v).split(';').map((s) => s.trim()).filter(Boolean);
    sandbox.globalEscapeEditGearTag = (v) => String(v);
    sandbox.globalDisplayablePhotoUrl = () => false;
    sandbox.globalValidProductUrl = () => false;
    sandbox.globalGetActiveDocument = () => fakeDoc;
    sandbox.globalShowSharedModal = (opts) => { captured = opts; };
    sandbox.globalGetUserTier = () => 'pro';
    vm.createContext(sandbox);
    vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
    sandbox.window.globalShowAddGearModalWithPrefilledItem(prefill, () => {});
    assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
    return captured.bodyHtml;
  };

  const shelter = openPrefilled({ category: 'Shelter', subcategory: 'Tent' });
  assert.ok(
    shelter.includes('class="cat-pill active" data-cat="Shelter ⛺"'),
    'Shelter prefill activates the Shelter ⛺ pill (bare taxonomy key mapped)'
  );
  assert.ok(
    /class="sub-pill active" data-sub="Tent"/.test(shelter),
    'Shelter prefill opens the Tent subcategory row (layer prefill not dropped)'
  );

  const cook = openPrefilled({ category: 'Cook & Hydration', subcategory: 'Stove' });
  assert.ok(
    cook.includes('class="cat-pill active" data-cat="Cook & Hydration 🍳"'),
    'Cook & Hydration prefill activates the Cook & Hydration 🍳 pill'
  );
  assert.ok(
    /class="sub-pill active" data-sub="Stove"/.test(cook),
    'Cook & Hydration prefill opens the Stove subcategory row'
  );  const clothing = openPrefilled({ category: 'Clothing', subcategory: 'Socks' });
  assert.ok(
    clothing.includes('class="cat-pill active" data-cat="Clothing 🧥"')
      && /class="sub-pill active" data-sub="Socks"/.test(clothing),
    'Clothing prefill still maps onto the emoji pill + Socks sub row'
  );
}

// ── CASE 9: a fresh Create defaults to the FIRST main category (user
// request). globalShowAddGearModal — the "➕ Create New Gear Item" entry
// from the Gear Closet — previously seeded 'Essentials 🧭', so the dialog
// opened with the wrong pill active. It must now open with the first main
// category pill (Clothing 🧥) selected, matching the at-least-one fallback
// inside globalShowEditGearModal.
{
  let captured = null;
  const fakeDoc = makeDoc();
  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    localStorage: makeLs({}),
    document: fakeDoc,
    JSON, Math, Set, Array, String, Number, Boolean, parseInt, parseFloat, isNaN,
    Storage: { agm: { getWeightUnit: () => 'g' } },
    setTimeout: () => {},
    window: null,
  };
  sandbox.window = sandbox;
  sandbox.globalSplitGearMultiValue = (v) =>
    String(v == null ? '' : v).split(';').map((s) => s.trim()).filter(Boolean);
  sandbox.globalEscapeEditGearTag = (v) => String(v);
  sandbox.globalDisplayablePhotoUrl = () => false;
  sandbox.globalValidProductUrl = () => false;
  sandbox.globalGetActiveDocument = () => fakeDoc;
  sandbox.globalShowSharedModal = (opts) => { captured = opts; };
  sandbox.globalGetUserTier = () => 'pro';
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
  sandbox.window.globalShowAddGearModal(() => {});
  assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
  const body = captured.bodyHtml;

  const activeCat = (body.match(/class="cat-pill active" data-cat="([^"]+)"/g) || []);
  assert.ok(
    activeCat.length === 1 && activeCat[0].indexOf('Clothing 🧥') !== -1,
    'fresh Create opens with exactly the FIRST main category active (got ' + JSON.stringify(activeCat) + ')'
  );
  assert.ok(
    body.indexOf('class="cat-pill active" data-cat="Essentials 🧭"') === -1,
    'Essentials is no longer the default for a fresh Create'
  );
  assert.strictEqual(
    (body.match(/id="edit-gear-category" value="([^"]*)"/) || [])[1],
    'Clothing 🧥',
    'hidden category input seeds the first main category'
  );
  // The first subcategory of the first main category auto-selects too.
  assert.ok(
    /class="sub-pill active"/.test(body),
    'the first main category auto-selects its first subcategory row'
  );
}

// ── CASE 10: SINGLE-select main category + sub, with the optional
// secondary ("also fits") category (user request). The dialog allows
// exactly ONE main + ONE sub; legacy ';'-joined values collapse to their
// first. The secondary toggle stores its own single category + sub.
{
  // Fresh create: exactly one active cat pill, no secondary section, the
  // secondary hidden inputs start empty.
  const fresh = openDialog({}, { name: 'x' });
  const activeCats = (fresh.html.match(/class="cat-pill active" data-cat="([^"]+)"/g) || []);
  assert.ok(
    activeCats.length === 1 && activeCats[0].indexOf('Clothing 🧥') !== -1,
    'fresh create has EXACTLY ONE active main category (got ' + JSON.stringify(activeCats) + ')'
  );
  assert.ok(
    /class="sub-pill active"/.test(fresh.html) && (fresh.html.match(/class="sub-pill active"/g) || []).length === 1,
    'fresh create has EXACTLY ONE active subcategory'
  );
  assert.ok(
    fresh.html.indexOf('gear-secondary-enabled') !== -1 && !/gear-secondary-enabled" checked/.test(fresh.html),
    'the secondary category toggle renders and starts OFF'
  );
  assert.strictEqual(
    (fresh.html.match(/id="edit-gear-secondary-category" value="([^"]*)"/) || [])[1],
    '',
    'secondary category hidden input starts empty'
  );

  // Legacy multi-value migration: ';'-joined categories/subs collapse to
  // the FIRST value (the whole pipeline already resolved to the first).
  const legacy = openDialog({}, {
    name: 'Legacy Pants',
    category: 'Clothing 🧥;Sleep 🛌',
    subcategory: ['Clothing 🧥>Bottoms;Clothing 🧥>Shell', 'Sleep 🛌>Bottoms'],
  });
  const legacyCats = (legacy.html.match(/class="cat-pill active" data-cat="([^"]+)"/g) || []);
  assert.ok(
    legacyCats.length === 1 && legacyCats[0].indexOf('Clothing 🧥') !== -1,
    'legacy multi-category collapses to the FIRST main category (got ' + JSON.stringify(legacyCats) + ')'
  );
  assert.strictEqual(
    (legacy.html.match(/id="edit-gear-category" value="([^"]*)"/) || [])[1],
    'Clothing 🧥',
    'hidden category input holds a single value after migration'
  );
  assert.strictEqual(
    (legacy.html.match(/id="edit-gear-subcategory" value="([^"]*)"/) || [])[1],
    'Clothing 🧥>Bottoms',
    'legacy multi-sub collapses to the FIRST sub token'
  );

  // Secondary: a stored secondaryCategory expands the section, lights the
  // secondary pill + sub, and seeds the hidden inputs (the pants case).
  const sec = openDialog({}, {
    name: 'Hiking Pants',
    category: 'Clothing 🧥',
    subcategory: ['Clothing 🧥>Bottoms'],
    secondaryCategory: 'Sleep 🛌',
    secondarySubcategory: 'Sleep 🛌>Bottoms',
  });
  assert.ok(
    /gear-secondary-enabled" checked/.test(sec.html),
    'stored secondaryCategory checks the also-fits toggle'
  );
  assert.ok(
    sec.html.indexOf('gear-secondary-body') !== -1 && sec.html.indexOf('id="gearSecondaryBody" hidden') === -1,
    'the secondary body is visible when a secondary is stored'
  );
  assert.ok(
    /class="cat-pill active" data-cat="Sleep 🛌"/.test(sec.html),
    'the secondary category pill (Sleep) renders active'
  );
  assert.ok(
    /class="sub-pill active" data-sub="Bottoms"/.test(sec.html),
    'the secondary subcategory pill (Bottoms) renders active'
  );
  assert.strictEqual(
    (sec.html.match(/id="edit-gear-secondary-category" value="([^"]*)"/) || [])[1],
    'Sleep 🛌',
    'secondary category hidden input seeds Sleep'
  );
  assert.strictEqual(
    (sec.html.match(/id="edit-gear-secondary-subcategory" value="([^"]*)"/) || [])[1],
    'Sleep 🛌>Bottoms',
    'secondary sub hidden input seeds the Sleep>Bottoms token'
  );
  // A secondary equal to the primary is dropped (can't cross-list the same
  // category twice) and the secondary pills EXCLUDE the primary.
  const same = openDialog({}, {
    name: 'x', category: 'Clothing 🧥',
    secondaryCategory: 'Clothing 🧥', secondarySubcategory: 'Clothing 🧥>Bottoms',
  });
  assert.strictEqual(
    (same.html.match(/id="edit-gear-secondary-category" value="([^"]*)"/) || [])[1],
    '',
    'a secondary equal to the primary is dropped'
  );
  const secPills = (sec.html.match(/gearSecondaryCats[\s\S]*?<\/div>/)[0].match(/class="cat-pill[^"]*" data-cat="([^"]+)"/g) || []);
  assert.ok(
    !secPills.some((p) => p.indexOf('Clothing 🧥') !== -1),
    'the secondary picker excludes the primary category'
  );
}

console.log('GearEditDialog.activities.tests.js: all assertions passed');

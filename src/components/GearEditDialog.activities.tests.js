/**
 * GearEditDialog.activities.tests.js
 *
 * Best-For-Activity availability in the gear item dialog (user request):
 * - With the "Activities Customisation" plugin OFF only the "Any Activity"
 *   pill shows (specific activities are hidden — user request).
 * - With the plugin ON only activities the user left enabled
 *   (activity_<Label> !== 'false') show, plus a custom-activity pill when
 *   one is defined. The definition has ONE store and ONE writer
 *   (js/custom-activity.mjs), reached through its frozen `window.CustomActivity`
 *   bridge; the cases below seed the LEGACY flat key on purpose, which also
 *   exercises the one-way migration.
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

function makeEl(id) {
  const attrs = {};
  const classes = new Set();
  const handlers = {};
  return {
    id,
    innerText: '',
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const on = (force === undefined) ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    addEventListener(t, fn) { handlers[t] = fn; },
    fire(t) { if (handlers[t]) handlers[t]({ stopPropagation() {} }); },
  };
}

function makeDoc() {
  // Every lookup is answered with null: the dialog's wirings are null-safe, and
  // the disclosure nodes they used to need went with the Usage & details bar.
  const els = {};
  const want = [];
  return {
    _els: els,
    getElementById: (id) => {
      if (want.indexOf(id) === -1) return null;
      if (!els[id]) els[id] = makeEl(id);
      return els[id];
    },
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

/**
 * Load the ONE owner of the custom activity into a sandbox (js/custom-activity.mjs).
 *
 * This dialog is an INLINED include, so it reaches the definition through the
 * owner's frozen `window.CustomActivity` bridge rather than reading storage itself
 * (PR-SEP-91 / D20). A sandbox that seeds `customActivityName` WITHOUT running the
 * real module leaves that bridge undefined, the dialog answers its no-bridge branch,
 * and a seeded legacy activity silently stops producing a pill — which is what these
 * cases measured. Running the REAL owner is what makes them describe shipped
 * behaviour, and because the seeds below are the legacy flat key, it is also what
 * proves the one-way migration serves an old device.
 */
function loadCustomActivityOwner(sandbox) {
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', '..', 'js', 'custom-activity.mjs'), 'utf8'
  ).replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
  vm.runInContext(src, sandbox, { filename: 'custom-activity.mjs' });
}

/**
 * Load the REAL GearTaxonomy owner into a sandbox (src/services/GearTaxonomy.mjs).
 * The create prefill asks it for the category that OWNS a pre-filled layer
 * (`correctedCategoryPair`), so loading the real module — rather than a stub —
 * is what proves the dialog and the taxonomy agree about the parent. It has no
 * imports, so stripping the one `export { … }` runs it in the vm context, where
 * it attaches itself to `window.GearTaxonomy` exactly as it does in the app.
 */
function loadGearTaxonomy(sandbox) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'GearTaxonomy.mjs'), 'utf8')
    .replace(/^\s*export\s*\{[^}]*\};\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  vm.runInContext(src, sandbox, { filename: 'GearTaxonomy.mjs' });
}

function openDialog(seed, itemData, tier, icons) {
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
  // Canonical GearTaxonomy bridge (the dialog reads it at render time for
  // subcategory ORDER + category tints). Minimal stub mirroring the real
  // palette so the tint assertions below pin the canonical colors.
  sandbox.GearTaxonomy = {
    normalizeCategory: (raw) => ({
      'Backpack 🎒': 'Backpack', 'Clothing 🧥': 'Clothing', 'Companion 🐕': 'Companion',
      'Sleep 🛌': 'Sleep', 'Shelter ⛺': 'Shelter', 'Cook & Hydration 🍳': 'Cook & Hydration',
      'Essentials 🧭': 'Essentials', 'Other 📦': 'Other',
    })[String(raw)] || String(raw),
    color: (k) => ({
      Backpack: '#94a3b8', Clothing: '#38bdf8', Companion: '#52d399', Sleep: '#a78bfa',
      Shelter: '#60a5fa', 'Cook & Hydration': '#f472b6', Essentials: '#f59e0b', Other: '#94a3b8',
    })[k] || '#94a3b8',
    subs: () => [],
    // A test can ask the REAL chrome path without loading the registry: the
    // dialog only calls these two seams, exactly as it does in the app.
    iconSvg: (id) => (icons && icons[String(id)]) || '',
    subIconSvg: (parent, sub) => (icons && icons[String(parent) + '>' + String(sub)]) || '',
  };
  vm.createContext(sandbox);
  loadCustomActivityOwner(sandbox);
  vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
  sandbox.window.globalShowEditGearModal(itemData, () => {});
  assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
  return { html: captured.bodyHtml, opts: captured, doc: fakeDoc, ls: sandbox.localStorage };
}

function pillIds(bodyHtml) {
  return (bodyHtml.match(/data-act="([^"]+)"/g) || [])
    .map((s) => s.replace('data-act="', '').replace('"', ''));
}

function hiddenActivityValue(bodyHtml) {
  const m = bodyHtml.match(/id="edit-gear-best-activity" value="([^"]*)"/);
  return m ? m[1] : null;
}

// ── CASE 1: basic tier, no plugin flag → every activity pill, untouched
// stored value (activities are core, not tiered) ──
{
  const { html: body } = openDialog({}, { name: 'x' }, 'basic');
  assert.deepEqual(
    pillIds(body),
    ['any', 'walk', 'hiking', 'cycling', 'running'],
    'basic tier still gets every activity pill'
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
    ['any', 'walk', 'hiking', 'cycling', 'custom'],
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
    ['any', 'walk', 'hiking', 'cycling', 'running', 'custom'],
    'designer custom-activity seam surfaces the custom pill'
  );
  assert.ok(body.includes('>✨ Trail Running</button>'), 'custom pill shows the designer name');
}

// ── CASE 6: a stale plugin flag no longer hides the pills; only the
// per-activity toggle does ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'false', activity_Run: 'false' },
    { name: 'x', bestForActivity: 'hiking;walk' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'walk', 'hiking', 'cycling'],
    'stale plugin flag is ignored; disabled Run is still hidden'
  );
  assert.strictEqual(hiddenActivityValue(body), 'hiking;walk', 'enabled selections survive');
}

// ── CASE 8: activities are not Pro-tier — a basic user gets the pills ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Run: 'false' },
    { name: 'x', bestForActivity: 'walk' },
    'basic'
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'walk', 'hiking', 'cycling'],
    'basic tier gets every enabled activity pill'
  );
  assert.strictEqual(hiddenActivityValue(body), 'walk', 'selection survives');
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
    loadCustomActivityOwner(sandbox);
    // The REAL taxonomy owner, not a stub: Backpack's subcategory set lives
    // there (the dialog's own row carries none), and the point of this case is
    // that the two agree — a stub with `subs: () => []` would keep the
    // reconciliation a no-op and could never notice it dropping every sub.
    loadGearTaxonomy(sandbox);
    vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
    sandbox.window.globalShowAddGearModalWithPrefilledItem(prefill, () => {});
    assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
    return captured.bodyHtml;
  };

  const shelter = openPrefilled({ category: 'Shelter', subcategory: 'Tent' });
  assert.ok(
    /class="cat-pill active"[^>]*data-cat="Shelter ⛺"/.test(shelter),
    'Shelter prefill activates the Shelter ⛺ pill (bare taxonomy key mapped)'
  );
  assert.ok(
    /class="sub-pill active" data-sub="Tent"/.test(shelter),
    'Shelter prefill opens the Tent subcategory row (layer prefill not dropped)'
  );

  const cook = openPrefilled({ category: 'Cook & Hydration', subcategory: 'Stove' });
  assert.ok(
    /class="cat-pill active"[^>]*data-cat="Cook & Hydration 🍳"/.test(cook),
    'Cook & Hydration prefill activates the Cook & Hydration 🍳 pill'
  );
  assert.ok(
    /class="sub-pill active" data-sub="Stove"/.test(cook),
    'Cook & Hydration prefill opens the Stove subcategory row'
  );
  // The row publishes ONE target for eating (user request: "remove nutrition"):
  // 'Nutrition' and 'Food' named the same job — the closet's Food column, the
  // engine's `food` role and the pack's Food Rations row all answer for either.
  // Asserted on the RENDERED row, because the pills the user sees are built
  // from this list whenever the GearTaxonomy bridge is absent (this sandbox),
  // and a taxonomy-only assertion would pass while the fallback still drew it.
  assert.ok(!/data-sub="Nutrition"/.test(cook),
    'the Cook & Hydration row renders no Nutrition sub pill');
  assert.ok(/data-sub="Food"/.test(cook),
    '…and keeps the Food pill — the retired value is migrated onto it, not dropped');
  const clothing = openPrefilled({ category: 'Clothing', subcategory: 'Socks' });
  assert.ok(
    /class="cat-pill active"[^>]*data-cat="Clothing 🧥"/.test(clothing)
      && /class="sub-pill active" data-sub="Socks"/.test(clothing),
    'Clothing prefill still maps onto the emoji pill + Socks sub row'
  );
  // Backpack-as-gear: the dedicated 'Backpack 🎒' main category was added to
  // mainCats AFTER the pillById prefilled maps — a canonical 'Backpack'
  // prefill must still canonicalize to the emoji pill (previously it fell
  // through to the bare key, so the pill never lit and the stored category
  // kept the un-canonical form).
  // The Essentials row renders the phone's sub as 'Mobile' (user request: "add
  // a mobile sub category") and only ONCE: the sub is the single filing target
  // for the engine's `phone` role, so a second pill for the same role would let
  // the matrix draw that requirement twice. Asserted on the RENDERED row.
  const mobile = openPrefilled({ category: 'Essentials', subcategory: 'Mobile' });
  assert.ok(/class="sub-pill active" data-sub="Mobile"/.test(mobile),
    'the Essentials row renders the Mobile sub pill, active on a Mobile prefill');
  assert.ok(!/data-sub="Phone"/.test(mobile),
    '…and no separate Phone pill — one sub, one role');

  const backpack = openPrefilled({ category: 'Backpack' });
  assert.ok(
    /class="cat-pill active"[^>]*data-cat="Backpack 🎒"/.test(backpack),
    'Backpack prefill canonicalizes to the Backpack 🎒 pill (bare tax key mapped)'
  );

  // Backpack's subcategory set is CANONICAL, not local (user report 2026-11:
  // the subcategory chip said "No subcategories" over a category the closet
  // groups by subcategory). The dialog row carries no subs for Backpack, and
  // the reconciliation used to map the four canonical ids onto that empty list
  // and filter every one away — an empty row, a disabled chip and a category
  // that looked unfillable.
  const bpSubs = openPrefilled({ category: 'Backpack' });
  assert.ok(/class="sub-pill active" data-sub="Pack"/.test(bpSubs),
    'the Backpack row offers its canonical subcategories, Pack first (auto-selected)');
  assert.ok(/data-sub="Pack Liner"/.test(bpSubs)
    && /data-sub="Waterproof Cover"/.test(bpSubs)
    && /data-sub="Other"/.test(bpSubs),
    '…including the liner, the cover and the honest Other');
  assert.ok(!/No subcategories/.test(bpSubs),
    'the subcategory chip no longer claims the category has none');

  // NOTES prefill (user report 2026-10-17: filing the Travel Helper's first aid
  // kit left the item's Notes field empty, so the kit's "what to bring" plan was
  // lost). The seam used to drop it — every non-name field it did not know about
  // was simply not read here.
  const NO_NOTES = /<textarea[^>]*id="edit-gear-desc"[^>]*><\/textarea>/;
  const noted = openPrefilled({
    name: 'First Aid Kit', category: 'Essentials', subcategory: 'First Aid',
    desc: 'What to bring\n\u2022 Sterile Gauze Pads (2-pack) \u00d72\n\u2022 Tape'
  });
  assert.ok(
    /<textarea[^>]*id="edit-gear-desc"[^>]*>What to bring\n\u2022 Sterile Gauze Pads \(2-pack\) \u00d72\n\u2022 Tape<\/textarea>/.test(noted),
    'a desc prefill lands in the Notes field, line breaks and all'
  );
  assert.ok(!NO_NOTES.test(noted), 'so the Notes field is not left empty when the caller supplied notes');
  // A prefill that carries no notes still opens with an empty field — the new
  // branch must not invent one.
  assert.ok(NO_NOTES.test(openPrefilled({ name: 'No Notes Item', category: 'Shelter' })),
    'and a prefill without notes leaves the Notes field empty');
  // Markup in a caller-supplied note is TEXT: the textarea escapes it, so a
  // stray tag can never break out of the field.
  const hostile = openPrefilled({
    name: 'XSS Probe', category: 'Shelter', desc: '</textarea><img src=x onerror=alert(1)>'
  });
  assert.ok(hostile.indexOf('&lt;/textarea&gt;&lt;img src=x onerror=alert(1)&gt;') >= 0,
    'and markup in a note is escaped into the textarea, not rendered');
  assert.ok(hostile.indexOf('<img src=x') < 0, 'so no tag from the note survives as markup');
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
  loadCustomActivityOwner(sandbox);
  vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
  sandbox.window.globalShowAddGearModal(() => {});
  assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
  const body = captured.bodyHtml;

  const activeCat = (body.match(/class="cat-pill active"[^>]*data-cat="([^"]+)"/g) || []);
  assert.ok(
    activeCat.length === 1 && activeCat[0].indexOf('Clothing 🧥') !== -1,
    'fresh Create opens with exactly the FIRST main category active (got ' + JSON.stringify(activeCat) + ')'
  );
  assert.ok(
    !/class="cat-pill active"[^>]*data-cat="Essentials 🧭"/.test(body),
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

// ── CASE 10: SINGLE-select main category + sub (user request). The dialog
// allows exactly ONE main + ONE sub; legacy ';'-joined values collapse to
// their first.
{
  // Fresh create: exactly one active cat pill, no secondary section, the
  // secondary hidden inputs start empty.
  const fresh = openDialog({}, { name: 'x' });
  const activeCats = (fresh.html.match(/class="cat-pill active"[^>]*data-cat="([^"]+)"/g) || []);
  assert.ok(
    activeCats.length === 1 && activeCats[0].indexOf('Clothing 🧥') !== -1,
    'fresh create has EXACTLY ONE active main category (got ' + JSON.stringify(activeCats) + ')'
  );
  assert.ok(
    /class="sub-pill active"/.test(fresh.html) && (fresh.html.match(/class="sub-pill active"/g) || []).length === 1,
    'fresh create has EXACTLY ONE active subcategory'
  );

  // Legacy multi-value migration: ';'-joined categories/subs collapse to
  // the FIRST value (the whole pipeline already resolved to the first).
  const legacy = openDialog({}, {
    name: 'Legacy Pants',
    category: 'Clothing 🧥;Sleep 🛌',
    subcategory: ['Clothing 🧥>Bottoms;Clothing 🧥>Shell', 'Sleep 🛌>Bottoms'],
  });
  const legacyCats = (legacy.html.match(/class="cat-pill active"[^>]*data-cat="([^"]+)"/g) || []);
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

  // Backpack-as-gear (docs/backpack-gear-feature.md): the dialog exposes the
  // conditional Backpack Specs drawer + isBackpack flag; a flagged item
  // renders it OPEN with Carry forced (weight-type hidden input = 0).
  const bp = openDialog({}, {
    name: 'Osprey Aether 60', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack',
    isBackpack: true, capacityL: 60, comfortWeightG: 12000, weightType: 0,
  });
  assert.ok(bp.html.indexOf('id="edit-gear-is-backpack" value="1"') !== -1,
    'backpack item renders the hidden isBackpack flag = 1');
  assert.ok(bp.html.indexOf('id="backpack-specs-group"') !== -1
    && bp.html.indexOf('id="edit-gear-capacity"') !== -1
    && bp.html.indexOf('id="edit-gear-comfort-weight"') !== -1,
    'backpack item renders the Backpack Specs drawer (capacity + comfort weight inputs)');
  assert.ok(/value="60"[^>]*id="edit-gear-capacity"|id="edit-gear-capacity"[^>]*value="60"/.test(bp.html),
    'capacity input carries the stored 60 L');
  assert.ok(bp.html.indexOf('id="edit-gear-weight-type" value="0"') !== -1,
    'backpack forces Base Weight (Carry) in the hidden weight-type input');
  // DEEP LINK (user request: the Load Map's "comfort load unknown" hint must
  // let the reader EDIT the pack and highlight the comfort field). The dialog
  // takes an optional third argument, reveals the drawer, rings the chip and
  // puts the caret in its input; the ring is a static rule, so reduced motion
  // has nothing to disable.
  assert.ok(/globalShowEditGearModal = function \(itemData, onSaveCallback, opts\)/.test(DIALOG_SRC),
    'the gear dialog accepts the optional focus options');
  assert.ok(/opts\.focusField === 'comfortWeight'/.test(DIALOG_SRC)
    && /getElementById\('bp-comfort-chip'\)/.test(DIALOG_SRC)
    && /classList\.add\('emc-field-flash'\)/.test(DIALOG_SRC)
    && /getElementById\('bp-comfort-val'\)/.test(DIALOG_SRC),
    'and a comfort deep link rings + focuses the comfort field');
  assert.ok(/\.edit-modal-card \.emc-field-flash \{/.test(DIALOG_SRC),
    'the ring has its own rule (static outline, no animation)');
  // Category pills carry their canonical GearTaxonomy tint (same palette as
  // the Gear Closet group headers); Backpack — dialog-only, outside the
  // canonical enum — takes the accent as its identity color.
  assert.ok(/--cat-tint:#38bdf8[^>]*data-cat="Clothing 🧥"/.test(bp.html),
    'Clothing pill is tinted with the canonical Clothing color');
  assert.ok(/--cat-tint:#a78bfa[^>]*data-cat="Sleep 🛌"/.test(bp.html),
    'Sleep pill is tinted with the canonical Sleep color');
  assert.ok(/--cat-tint:var\(--accent, #06b6d4\)[^>]*data-cat="Backpack 🎒"/.test(bp.html),
    'Backpack pill uses the accent identity color');
  assert.ok(/--cat-tint:#f59e0b[^>]*data-cat="Essentials 🧭"/.test(bp.html),
    'Essentials pill is tinted with the canonical Essentials color');
  // Canonical chrome: when the taxonomy publishes stroke marks, the pill keeps
  // the label but the emoji is replaced by its own icon slot. The emoji labels
  // above are the no-registry fallback, not the shipped presentation.
  const iconDialog = openDialog({}, {
    name: 'Merino Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks',
  }, undefined, {
    'Clothing 🧥': '<svg class="tax-shirt"></svg>',
    'Clothing 🧥>Socks': '<svg class="tax-socks"></svg>',
  });
  assert.ok(/<span class="emc-pill-ico" aria-hidden="true"><svg class="tax-shirt"><\/svg><\/span><span class="emc-pill-txt">Clothing<\/span>/.test(iconDialog.html),
    'the active category pill draws its canonical stroke mark beside a plain label');
  assert.ok(/<span class="emc-pill-ico" aria-hidden="true"><svg class="tax-socks"><\/svg><\/span><span class="emc-pill-txt">Socks<\/span>/.test(iconDialog.html),
    'the subcategory pill draws its own stroke mark too');
  // Canonical SUBCATEGORY tint (user request 2026-11-25): the same
  // GearTaxonomy.subColor shade the closet group band paints, on the pill
  // itself so the icon + active surface follow it.
  assert.ok(/data-sub="Socks" data-parent="Clothing 🧥" data-multi-val="Clothing 🧥>Socks" aria-pressed="[a-z]+" style="--cat-tint:#[0-9a-f]{6}"/.test(iconDialog.html),
    'the subcategory pill carries its canonical shade as --cat-tint');
  const bpTintDialog = openDialog({}, { name: 'Osprey Aether 60', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack' });
  assert.ok(bpTintDialog.html.indexOf('style="--cat-tint:var(--accent, #06b6d4)"') !== -1,
    'a dialog-only parent (Backpack) still degrades to the accent identity');
  assert.ok(/id="gear-category-summary"><span class="emc-pill-ico"/.test(iconDialog.html)
    && /id="gear-subcategory-summary"><span class="emc-pill-ico"/.test(iconDialog.html),
    'the picker summaries carry the same marks as the pills');
  // Non-backpack items keep the drawer hidden + flag empty.
  const nonBp = openDialog({}, { name: 'Merino Baselayer', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer' });
  assert.ok(nonBp.html.indexOf('id="edit-gear-is-backpack" value="1"') === -1,
    'non-backpack item has no forced isBackpack flag');
  assert.ok(nonBp.html.indexOf('id="backpack-specs-group" hidden') !== -1,
    'non-backpack item renders the Backpack Specs drawer HIDDEN');
  // Legacy item whose NAME matches the backpack regex is still CLASSIFIED as a
  // backpack (migration shim — no flag needed), but the specs drawer answers a
  // narrower question: capacity/comfort belong to a `Pack` subcategory.
  const legacyBp = openDialog({}, { name: 'Deuter 60+10 Backpack', category: 'Essentials 🧭' });
  assert.ok(legacyBp.html.indexOf('id="edit-gear-is-backpack" value="1"') !== -1,
    'legacy backpack name (no flag) is still classified as a backpack');
  assert.ok(legacyBp.html.indexOf('id="backpack-specs-group" hidden') !== -1,
    'a name-classified backpack without the Pack subcategory is not asked for specs');

  // The Backpack CATEGORY is not the pack: a Pack Liner / Waterproof Cover /
  // Other item is a backpack for Carry purposes but has no capacity or comfort
  // load to state (user report 2026-11: a pack liner was asked for capacity).
  ['Backpack 🎒>Pack Liner', 'Backpack 🎒>Waterproof Cover', 'Backpack 🎒>Other'].forEach(sub => {
    const otherBp = openDialog({}, { name: 'Trash Compactor Liner', category: 'Backpack 🎒', subcategory: sub });
    assert.ok(otherBp.html.indexOf('id="backpack-specs-group" hidden') !== -1,
      'specs are hidden for ' + sub);
    assert.ok(otherBp.html.indexOf('id="edit-gear-is-backpack" value="1"') !== -1,
      'but ' + sub + ' is still a backpack (Counts As locked to Carry)');
  });
  const packSub = openDialog({}, { name: 'Osprey Exos 48', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack' });
  assert.ok(packSub.html.indexOf('id="backpack-specs-group" hidden') === -1,
    'the Pack subcategory does show the specs drawer');

  // Create-flow audit (2026-11): the item name is the dialog's ONLY mandatory
  // field. It has to say so at a glance (mark + one legend) and to AT
  // (required/aria-required, aria-describedby, role="alert"), and the labels
  // use the canonical stroke registry rather than ad-hoc emoji.
  const createForm = openDialog({}, {});
  assert.ok(/id="gear-name-group"[\s\S]{0,300}?class="field-label is-required"[\s\S]{0,300}?class="emc-req"[^>]*>\*</.test(createForm.html),
    'the item name label carries the required mark');
  assert.ok(/id="edit-gear-name"[^>]*aria-required="true"[^>]*aria-describedby="edit-gear-name-error"/.test(createForm.html)
    || /aria-required="true"[^>]*aria-describedby="edit-gear-name-error"/.test(createForm.html),
    'the name input states the requirement and points AT at its error');
  assert.ok(/id="edit-gear-name-error"[^>]*role="alert"/.test(createForm.html),
    'the name error is a live region, not a hidden span');
  assert.ok(createForm.html.indexOf('class="emc-form-legend"') !== -1,
    'the form says once that everything except the name is optional');
  assert.ok(/class="emc-lbl-ico"/.test(createForm.html) || DIALOG_SRC.indexOf('_uiIcon(') !== -1,
    'field labels are drawn from the stroke-icon registry');
  assert.ok(DIALOG_SRC.indexOf('🎒 Backpack Specs') === -1,
    'the specs label no longer carries an emoji');
  assert.ok(DIALOG_SRC.indexOf('_setGearNameInvalid(topDoc, true)') !== -1
    && DIALOG_SRC.indexOf("nameInput.style.borderColor = 'var(--critical, #ef4444)'") === -1,
    'the empty-name state is a persistent class, not a 1.2s inline-style flash');

  // Polish (2026-08-31): the backpack-name regex is a SINGLE _isBackpackName
  // helper (no drifted copies), and the live drawer sync must NOT classify
  // from the hidden flag itself — that self-reference made the flag
  // permanently stuck once set (picking Essentials>Pack then a different sub
  // could never clear it). The clear branch reads the explicit
  // _editingGearItemData.isBackpack, the sub token and the name regex only.
  assert.ok(DIALOG_SRC.indexOf('function _isBackpackName') !== -1
    && DIALOG_SRC.indexOf('_BP_NAME_RE') !== -1 && DIALOG_SRC.indexOf('_BP_NAME_EXCLUDE_RE') !== -1,
    'dialog ships ONE shared _isBackpackName helper (name + exclude regex)');
  // The drawer's live gate is the SUB token, not the classification: reusing
  // `isBp` there is exactly what showed capacity/comfort to every item filed
  // under the Backpack category.
  assert.ok(DIALOG_SRC.indexOf('backpackSpecsGroup.hidden = !isPack') !== -1,
    'the specs drawer is gated on the Pack subcategory, not on isBackpack');
  assert.ok(DIALOG_SRC.indexOf('id="backpack-specs-group" ${_bpBySub ? \'\' : \'hidden\'}') !== -1,
    'the initial render gates the drawer on the same sub token');
  assert.ok(DIALOG_SRC.indexOf('const explicitBp = !!(window._editingGearItemData') !== -1
    && DIALOG_SRC.indexOf('const isBp = explicitBp || bpByCat || isPack || bpByName') !== -1
    && !/const isBp = !!\(backpackFlagInput/.test(DIALOG_SRC),
    'drawer sync classifies from explicit flag + category + sub + name ONLY (hidden flag is not self-referential)');

}

// ── CASE 11: a pre-filled LAYER decides its own category. A create launched
// with a subcategory but no usable category must not be re-parented to a
// fabricated `Clothing 🧥` — that is exactly how `Clothing 🧥>Sun Protection`
// was stored, the mispair the pack then rendered in the wrong section. The
// prefill asks the taxonomy (loaded as the REAL module) which category OWNS
// the layer, and only falls to the first main category when there is no layer
// to place at all.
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
    loadCustomActivityOwner(sandbox);
    // The REAL owner of the category/subcategory rule (not a stub) — the point
    // of this case is that the dialog and the taxonomy agree about the parent.
    loadGearTaxonomy(sandbox);
    assert.ok(
      sandbox.window.GearTaxonomy && typeof sandbox.window.GearTaxonomy.correctedCategoryPair === 'function',
      'the REAL GearTaxonomy bridge is loaded (the prefill needs correctedCategoryPair)'
    );
    vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
    sandbox.window.globalShowAddGearModalWithPrefilledItem(prefill, () => {});
    assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
    return captured.bodyHtml;
  };
  const activeCatOf = (body) => (body.match(/class="cat-pill active"[^>]*data-cat="([^"]+)"/) || [])[1];
  const hiddenCat = (body) => (body.match(/id="edit-gear-category" value="([^"]*)"/) || [])[1];
  const hiddenSub = (body) => (body.match(/id="edit-gear-subcategory" value="([^"]*)"/) || [])[1];

  // (1) no category + a layer owned by Essentials → Essentials, never Clothing.
  const sun = openPrefilled({ subcategory: 'Sun Protection' });
  assert.strictEqual(activeCatOf(sun), 'Essentials 🧭',
    'a Sun Protection layer with no category opens on its OWNER (Essentials)');
  assert.strictEqual(hiddenCat(sun), 'Essentials 🧭', 'the stored category is the owner too');
  assert.strictEqual(hiddenSub(sun), 'Essentials 🧭>Sun Protection', 'the sub is re-parented under the owner');

  // (2) a STALE category + a layer that belongs elsewhere → corrected.
  const stale = openPrefilled({ category: 'Clothing', subcategory: 'Sun Protection' });
  assert.strictEqual(activeCatOf(stale), 'Essentials 🧭',
    'a stale Clothing prefill is corrected to the layer’s owner');
  assert.strictEqual(hiddenSub(stale), 'Essentials 🧭>Sun Protection', 'and the stored sub matches');

  // (3) an already-consistent pair is left exactly as it arrived.
  assert.strictEqual(activeCatOf(openPrefilled({ category: 'Shelter', subcategory: 'Tent' })), 'Shelter ⛺',
    'a consistent Shelter>Tent prefill is left alone');
  assert.strictEqual(activeCatOf(openPrefilled({ category: 'Clothing', subcategory: 'Socks' })), 'Clothing 🧥',
    'a layer the given category owns is left alone');

  // (4) no category + an UNPLACEABLE layer → the catch-all, not a Clothing guess.
  const unowned = openPrefilled({ subcategory: 'Ankle Liner' });
  assert.strictEqual(activeCatOf(unowned), 'Other 📦',
    'an unplaceable layer with no category lands in the catch-all, never Clothing');

  // (5) a truly empty create still opens on the first main category (the
  // documented user request this case must not regress).
  assert.strictEqual(activeCatOf(openPrefilled({})), 'Clothing 🧥',
    'a category-less, layer-less create still opens on the first main category');

  // Source contract + anti-no-op floor: the prefill consults the taxonomy and
  // ships the catch-all branch. A sweep that found neither would read clean.
  assert.ok(DIALOG_SRC.indexOf('correctedCategoryPair(') !== -1,
    'the create prefill consults GearTaxonomy.correctedCategoryPair');
  assert.ok(DIALOG_SRC.indexOf("'Other 📦'") !== -1,
    'the unplaceable-layer fallback is the catch-all bucket');
}

// ── CASE: the dialog opens on the row's OWN category, never on a default ──
// User report 2026-11-25: an item the closet badges as "Sleep · Sleep pad"
// ("as this is a sleep -> pad") opened the editor with no category selected and
// the subcategory picker disabled. The category cell can carry the whole pair,
// or be absent entirely, while the SUBCATEGORY still names its parent.
{
  const { html: body } = openDialog({}, {
    name: 'Naturehike Sleeping Pad R 5.8',
    category: 'Sleep 🛌>Pad',
    subcategory: 'Sleep 🛌>Pad',
  });
  assert.ok(/class="cat-pill active"[^>]*data-cat="Sleep 🛌"/.test(body),
    'a category cell carrying the whole pair opens on its PARENT pill');
  assert.ok(body.indexOf('id="edit-gear-category" value="Sleep 🛌"') !== -1,
    'and the form will save the parent category, not the pair');
  assert.ok(/class="sub-pill active"[^>]*data-sub="Pad"/.test(body),
    'the Pad subcategory pill is preselected from the same token');
  assert.ok(body.indexOf('id="edit-gear-subcategory" value="Sleep 🛌>Pad"') !== -1,
    'and the hidden subcategory value keeps the canonical pair');
}
{
  const { html: body } = openDialog({}, {
    name: 'Naturehike Sleeping Pad R 5.8',
    subcategory: 'Sleep 🛌>Pad',
  });
  assert.ok(/class="cat-pill active"[^>]*data-cat="Sleep 🛌"/.test(body),
    'a MISSING category is resolved from the subcategory token (Sleep -> Pad), not defaulted to Clothing');
  assert.ok(body.indexOf('id="edit-gear-category" value="Clothing 🧥"') === -1,
    '…and the fresh-create default never overwrites that answer');
  assert.ok(/class="sub-pill active"[^>]*data-sub="Pad"/.test(body),
    'the subcategory chip is enabled and shows Pad');
}

// ── Usage & details: the disclosure bar is gone, the fields stay.
// The collapsible "Usage & details" header was removed (user request: it is no
// longer needed), so temperature, activity, tags and notes sit directly in the
// form instead of behind a toggle that could hide them.
{
  const fresh = openDialog({}, { name: 'x' });
  assert.ok(fresh.html.indexOf('advanced-toggle-trigger') === -1,
    'no disclosure trigger is rendered');
  assert.ok(fresh.html.indexOf('adv-toggle') === -1,
    'nor the badge/arrow chrome the bar carried');
  assert.ok(fresh.html.indexOf('id="advanced-drawer"') === -1,
    'and no collapsed drawer wraps the fields');
  assert.ok(fresh.html.indexOf('class="usage-details-fields"') !== -1,
    'the usage & details fields render directly in the form');
  assert.ok(DIALOG_SRC.indexOf('advanced-toggle-bar') === -1,
    'the bar has no markup or styling left in the dialog source');

  // The optional-section captions were removed to cut density; the controls
  // keep explicit accessible names instead.
  assert.ok(/id="best-temp-chip"[^>]*aria-label="Best for temperature"/.test(fresh.html),
    'the temperature chip keeps an accessible name');
  assert.ok(/id="best-activity-chip"[^>]*aria-label="Best for activity"/.test(fresh.html),
    'the activity chip keeps an accessible name');
  assert.ok(/id="edit-gear-desc"[^>]*aria-label="(Notes|Notas)"/.test(fresh.html),
    'the notes textarea keeps an accessible name');
}

// ── Picker popovers: dialog semantics, real empty states, no empty boxes ──
// Audit findings: the summary-chip pickers announced aria-haspopup
// without the dialog role they promised; a category with no subcategories
// still opened a full-width popover containing one italic line; the popover
// surface had no height cap (so a tall picker grew past the modal edge) and
// the >18°C pill shipped a male ordinal (\u00ba) instead of °C.
{
  const fresh = openDialog({}, { name: 'x' });
  const html = fresh.html;
  // Five: category, subcategory, Counts As (user request: it became a picker
  // in the summary row), temp and activity.
  assert.ok((html.match(/class="popover-box emc-picker-popover[^"]*"[^>]*role="dialog"/g) || []).length === 5,
    'all five picker popovers are dialogs (aria-haspopup="dialog" must be true)');
  assert.ok(/id="gear-category-chip"[^>]*aria-controls="gear-category-popover"/.test(html)
    && /id="gear-subcategory-chip"[^>]*aria-controls="gear-subcategory-popover"/.test(html)
    && /id="gear-counts-as-chip"[^>]*aria-controls="gear-counts-as-popover"/.test(html)
    && /id="best-temp-chip"[^>]*aria-controls="best-temp-popover"/.test(html)
    && /id="best-activity-chip"[^>]*aria-controls="best-activity-popover"/.test(html),
    'each trigger names the popover it opens');
  // The default create lands on Clothing, which HAS subcategories — the
  // popover must carry the real option row and no empty-state block.
  assert.ok(/id="gear-subcategory-popover"[\s\S]*?id="categorySubRow"/.test(html),
    'a category with subcategories renders the real subcategory row');
  assert.ok(!/id="gear-subcategory-popover"[\s\S]*?emc-picker-empty/.test(html),
    'and no empty-state block is rendered when there is something to pick');

  // Source contract: no-subcategory categories disable the chip and state the
  // answer instead of opening an empty box.
  assert.ok(/const subPickerDisabled = !activeMainCat \|\| activeSubList\.length === 0;/.test(DIALOG_SRC),
    'the subcategory chip state is driven by the subcategory list');
  assert.ok(/id="gear-subcategory-chip"[\s\S]{0,260}?\$\{subPickerDisabled \? 'disabled' : ''\}/.test(DIALOG_SRC),
    'and a category with no subcategories disables the trigger');
  // The answer resolves through the dialog's ONE text resolver now (it used to
  // be an English literal), so the chip states the same thing in either locale
  // instead of falling through to "Choose subcategory". The intent of the
  // assertion is unchanged; only the literal it is written against is.
  assert.ok(/return _gearEditT\('gear\.edit\.noSubcategories'/.test(DIALOG_SRC),
    'the summary states \u201cNo subcategories\u201d rather than \u201cChoose subcategory\u201d');
  assert.ok(/id="gear-subcategory-body"/.test(DIALOG_SRC)
    && DIALOG_SRC.indexOf('category-sub-row emc-picker-options') !== -1
    && DIALOG_SRC.indexOf('emc-picker-empty') !== -1
    && DIALOG_SRC.indexOf('_subPickerEmptyHtml') !== -1,
    'the popover body is either the option row or a real empty state');

  // Density/affordance floors: 44px triggers, and a popover that cannot grow
  // past the viewport it lives in.
  const pickerChipCss = (DIALOG_SRC.match(/\.edit-modal-card \.emc-picker-chip\{[^}]*\}/) || [''])[0];
  assert.ok(/min-height:44px/.test(pickerChipCss),
    'picker chips meet the 44px touch-target baseline');
  const popoverCss = (DIALOG_SRC.match(/\.edit-modal-card \.popover-box \{[\s\S]*?\n  \}/) || [''])[0];
  assert.ok(/max-width:\s*calc\(100vw - 40px\)/.test(popoverCss)
    && /max-height:\s*min\(70vh, 480px\)/.test(popoverCss)
    && /overflow-y:\s*auto/.test(popoverCss),
    'popovers cap their width/height and scroll inside the viewport');

  assert.ok(DIALOG_SRC.indexOf('&gt;18º') === -1 && DIALOG_SRC.indexOf('18º') === -1,
    'temperature pills use degrees (no male ordinal)');
}

console.log('GearEditDialog.activities.tests.js: all assertions passed');

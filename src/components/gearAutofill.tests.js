/**
 * gearAutofill.tests.js — regression tests for the Gear Edit dialog's
 * 🪄 Auto-Fill (detectRecommendations + globalAutoRecommendGearFields).
 *
 * The matcher must resolve REAL product names (brands + product lines), not
 * just textbook keywords: 'Therm-a-Rest NeoAir XLite NXT' is a sleeping pad
 * even though it never says "pad". It must also never recommend a category
 * that has no pill in the modal, and the Auto-Fill toast must only fire on
 * an explicit click (force=true), not on blur.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadDialog() {
  const source = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');
  const scriptMatch = source.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'GearEditDialog.html has an inline <script type="module"> block');
  // The Gear Detection Service ships first (same order as index-shell.html)
  // — detectRecommendations now delegates to it.
  const serviceSrc = fs.readFileSync(path.join(__dirname, 'gear-detection.mjs'), 'utf8');

  const fakeDoc = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    documentElement: { dataset: {} },
  };
  const window = {
    parent: { document: fakeDoc },
    document: fakeDoc,
    globalAddEditGearTag: () => {},
    globalShowToast: () => {},
    globalShowSharedModal: () => {},
  };
  window.window = window;
  // No-op timer stubs: globalShowEditGearModal defers focus/mount work via
  // setTimeout (all guarded by `if (input)` in the dialog, null in this
  // sandbox), and no-op timers keep the test process from lingering.
  const sandbox = { window, console, document: fakeDoc, localStorage: undefined, Storage: undefined, setTimeout: () => {}, clearTimeout: () => {} };
  vm.createContext(sandbox);
  vm.runInContext(serviceSrc, sandbox, { filename: 'gear-detection.mjs' });
  vm.runInContext(scriptMatch[1], sandbox, { filename: 'GearEditDialog.html' });
  return { window, sandbox, fakeDoc };
}

/** A fake querySelector target that records every click. */
function makeClickable() {
  return { clicked: 0, click() { this.clicked += 1; } };
}

/**
 * A real-element-shaped field mock: style + removeAttribute + a working
 * classList (add/remove/toggle/contains) so the dialog's avatar-preview,
 * url-chip sync, and tag flows don't crash the test (AGENTS.md mock parity
 * — the dialog touches these on real DOM elements).
 */
function makeFieldMock() {
  const el = {
    value: '',
    innerText: '',
    textContent: '',
    style: {},
    _klass: '',
    _attrs: {},
    classList: {
      contains(c) { return el._klass.split(/\s+/).indexOf(c) !== -1; },
      add(...cs) { for (const c of cs) { if (!el.classList.contains(c)) el._klass = (el._klass + ' ' + c).trim(); } },
      remove(...cs) { el._klass = el._klass.split(/\s+/).filter((c) => !cs.includes(c)).join(' '); },
      toggle(c, force) {
        if (force === true) { el.classList.add(c); return true; }
        if (force === false) { el.classList.remove(c); return false; }
        if (el.classList.contains(c)) { el.classList.remove(c); return false; }
        el.classList.add(c); return true;
      },
    },
    setAttribute(n, v) { el._attrs[n] = String(v); },
    getAttribute(n) { return n in el._attrs ? el._attrs[n] : null; },
    removeAttribute(n) { delete el._attrs[n]; },
  };
  return el;
}

async function run() {
  // ── 1. Real-world product-name battery ─────────────────────────────
  const { window } = loadDialog();
  const rec = (name) => window.detectRecommendations(name);
  // Arrays are created inside the VM (different realm) — normalize via JSON.
  const norm = (v) => JSON.parse(JSON.stringify(v));

  // [name, category, subCategory, tags] — subCategory must mirror the gear
  // dialog's taxonomy so Auto-Fill picks the exact subcategory (user request).
  const cases = [
    ['Therm-a-Rest NeoAir XLite NXT', 'Sleep 🛌', 'Pad', ['sleep', 'pad']],
    ['Nemo Tensor Insulated Pad', 'Sleep 🛌', 'Pad', ['sleep', 'pad']],
    ['Sea to Summit Aeros Pillow', 'Sleep 🛌', 'Pad', ['sleep', 'pad']],
    ['MSR Hubba Hubba 2 Tent', 'Shelter ⛺', 'Tent', ['sleep', 'shelter']],
    ['Zpacks Duplex Tent', 'Shelter ⛺', 'Tent', ['sleep', 'shelter']],
    ['Big Agnes Copper Spur HV UL2', 'Shelter ⛺', 'Tent', ['sleep', 'shelter']],
    ['Enlightened Equipment Revelation Quilt', 'Sleep 🛌', 'Bag', ['sleep', 'insulation']],
    // Backpack-as-gear (docs/backpack-gear-feature.md): a real backpack now
    // resolves to the dialog's dedicated 'Backpack 🎒' main category (no
    // subs) so the Backpack Specs drawer opens with the category itself.
    ['Osprey Exos 58 Backpack', 'Backpack 🎒', '', ['essentials', 'carry']],
    ['Patagonia Nano Puff Jacket', 'Clothing 🧥', 'Active Layer', ['clothing', 'insulation']],
    ['Sawyer Squeeze Water Filter', 'Cook & Hydration 🍳', 'Filter', ['nutrition', 'water']],
    ['Soto Windmaster Stove', 'Cook & Hydration 🍳', 'Stove', ['nutrition', 'kitchen']],
    ['MSR Isobutane Four-Season Fuel Mix', 'Cook & Hydration 🍳', 'Winter Fuel', ['nutrition', 'kitchen']],
    ['Sea to Summit X-Pot', 'Cook & Hydration 🍳', 'Cookware', ['nutrition', 'kitchen']],
    ['Anker PowerCore 10000', 'Essentials 🧭', 'Headlamp', ['essentials', 'power']],
    ['Goal Zero Flip 24', 'Essentials 🧭', 'Headlamp', ['essentials', 'power']],
    ['Nitecore NU25 Headlamp', 'Essentials 🧭', 'Headlamp', ['essentials', 'power']],
    ['Sawyer Picaridin Lotion', 'Essentials 🧭', 'First Aid', ['essentials', 'safety']],
    ['CuloClean Bidet', 'Essentials 🧭', 'First Aid', ['essentials', 'safety']],
    ['Deuce of Spades Trowel', 'Essentials 🧭', 'Repair', ['essentials', 'repair']],
    ['Gossamer Gear LT5 Trekking Poles', 'Essentials 🧭', 'Repair', ['essentials', 'repair']],
    ['Garmin inReach Mini 2', 'Essentials 🧭', 'Navigation', ['essentials', 'navigation']],
    ['Zoleo Satellite Communicator', 'Essentials 🧭', 'Navigation', ['essentials', 'navigation']],
  ];
  cases.forEach(([name, category, subCategory, tags], i) => {
    const r = rec(name);
    assert.equal(r.category, category, `case ${i}: ${name} → category`);
    assert.equal(r.subCategory, subCategory, `case ${i}: ${name} → subCategory`);
    assert.deepEqual(norm(r.tags), tags, `case ${i}: ${name} → tags`);
  });

  // No recommendation is ever a category without a modal pill.
  assert.equal(rec('Something Totally Unknown').category, '', 'unknown name → no category');

  // Word-boundary guard: 'spades' must not match \bpad\b.
  assert.equal(rec('Deuce of Spades Trowel').category, 'Essentials 🧭', 'spades does not trip the pad matcher');

  // ── 2. Auto-Fill click behavior + toast ────────────────────────────
  {
    const { window, fakeDoc } = loadDialog();
    const nameInput = { value: 'MSR Hubba Hubba 2 Tent' };
    const toasts = [];
    const addedTags = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = (t) => addedTags.push(t);

    const catPill = makeClickable();
    const wtOpt = makeClickable();
    // Multi-select Auto-Fill clears the current category set first, so the
    // mock group needs querySelectorAll + a working hidden input.
    const catGroup = makeClickable();
    catGroup.querySelectorAll = () => [];
    const catInput = makeFieldMock();
    catInput.value = ''; // new-item default cleared by Auto-Fill
    // Subcategory row stubs: the guarded main-pill click auto-selects the
    // FIRST sub of the previously-selected category ('Sleep 🛌>Pad' — a
    // legacy parent). Auto-Fill must clear ALL stale tokens (even from a
    // different parent) and apply the detected sub ('Shelter ⛺>Tent').
    const subRow = makeClickable();
    subRow.querySelectorAll = () => [];
    const subInput = makeFieldMock();
    subInput.value = 'Sleep 🛌>Pad'; // stale token from a prior (legacy) parent
    fakeDoc.getElementById = (id) => {
      if (id === 'edit-gear-category') return catInput;
      if (id === 'edit-gear-subcategory') return subInput;
      if (id === 'categorySubRow') return subRow;
      return nameInput;
    };
    fakeDoc.querySelector = (sel) => {
      if (sel.includes('.category-pills-row .cat-pill')) return catPill;
      if (sel === '.category-pills-row') return catGroup;
      if (sel.includes('.wt-option')) return wtOpt;
      return null;
    };

    // Explicit click (force=true) → fills + toasts a summary. The photo
    // lookup is awaited (no transport stub → resolves '' without a photo).
    await window.globalAutoRecommendGearFields(true);
    assert.equal(catPill.clicked, 1, 'category pill is clicked');
    assert.equal(wtOpt.clicked, 1, 'weight-type option is clicked');
    assert.equal(subInput.value, 'Shelter ⛺>Tent', 'subcategory replaces stale tokens from another parent');
    assert.deepEqual(addedTags, ['sleep', 'shelter'], 'tags are added');
    assert.equal(toasts.length, 1, 'exactly one toast on explicit click');
    assert.ok(toasts[0].msg.includes('🪄 Auto-filled'), 'toast announces what was filled');
    assert.ok(toasts[0].msg.includes('Shelter ⛺'), 'toast lists the category');
    assert.ok(toasts[0].msg.includes('Sub-category: Tent'), 'toast lists the subcategory');
    assert.equal(toasts[0].type, 'success', 'toast type is success');
  }

  // ── 2b. Multi-select toggle semantics ──────────────────────────────
  {
    const { window } = loadDialog();

    // Split/join round-trips.
    assert.deepEqual(JSON.parse(JSON.stringify(window.globalSplitGearMultiValue('a;b;b; c'))), ['a', 'b', 'c'], 'split dedupes + trims');
    assert.deepEqual(JSON.parse(JSON.stringify(window.globalSplitGearMultiValue('any'))), ['any'], 'split keeps any');
    assert.deepEqual(JSON.parse(JSON.stringify(window.globalSplitGearMultiValue(''))), [], 'split of empty is empty');
    assert.equal(window.globalJoinGearMultiValue(['a', 'b']), 'a;b', 'join multiple with ;');
    assert.equal(window.globalJoinGearMultiValue(['any', 'b']), 'any', 'any wins over concrete values');
    assert.equal(window.globalJoinGearMultiValue([]), 'any', 'empty set joins to any');
    assert.equal(window.globalJoinGearMultiValue(['a']), 'a', 'single value stays clean');

    // Toggle: adding a concrete value drops 'any'.
    const pills = ['any', 'range15_18', 'range5_8'].map(v => {
      const p = makeFieldMock();
      p.setAttribute('data-multi-val', v);
      return p;
    });
    const group = { querySelectorAll: () => pills };
    const input = makeFieldMock();
    input.value = 'any';
    let joined = window.globalToggleGearMultiPill(group, 'range15_18', input);
    assert.equal(joined, 'range15_18', 'first concrete pick clears any');
    joined = window.globalToggleGearMultiPill(group, 'range5_8', input);
    assert.equal(joined, 'range15_18;range5_8', 'second concrete pick unions');
    assert.equal(pills[1].classList.contains('active'), true, 'picked pill is active');
    assert.equal(pills[0].getAttribute('aria-pressed'), 'false', 'any pill is not pressed');
    joined = window.globalToggleGearMultiPill(group, 'any', input);
    assert.equal(joined, 'any', 'picking any clears the union');
    joined = window.globalToggleGearMultiPill(group, 'range15_18', input);
    joined = window.globalToggleGearMultiPill(group, 'range15_18', input);
    assert.equal(joined, 'any', 'toggling the same concrete value off returns any');
  }

  {
    // Blur (force=false) → fills but stays SILENT.
    const { window, fakeDoc } = loadDialog();
    const nameInput = { value: 'Nemo Tensor Insulated Pad' };
    const toasts = [];
    const addedTags = [];
    const catPill = makeClickable();
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = (t) => addedTags.push(t);
    fakeDoc.getElementById = (id) => {
      // Sub-application is not this case's focus — keep the sub ids null so
      // the guarded sub-apply branch stays off-screen (no stray toggles).
      if (id === 'categorySubRow' || id === 'edit-gear-subcategory') return null;
      return nameInput;
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? catPill : null);
    window.globalAutoRecommendGearFields();
    assert.equal(catPill.clicked, 1, 'blur still auto-fills');
    assert.equal(toasts.length, 0, 'no toast on blur');
    assert.deepEqual(addedTags, ['sleep', 'pad'], 'blur still adds tags');
  }

  {
    // Blur must NOT fill the rich extras (brand / weight grams) — those
    // apply ONLY on an explicit 🪄 Auto-Fill click (force=true). Regression
    // for the user request: typing a product name must not auto-fill grams
    // or brand until Auto-Fill is clicked. The name still gets its light
    // recommendations (category etc.) on blur.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    const fields = {};
    const requested = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = () => true;
    fakeDoc.getElementById = (id) => {
      requested.push(id);
      if (id === 'edit-gear-name') return { value: 'adidas t shirt merino blue' };
      if (id === 'categorySubRow' || id === 'edit-gear-subcategory') return null;
      if (!fields[id]) fields[id] = makeFieldMock();
      return fields[id];
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    window.globalAutoRecommendGearFields();
    // The rich extras block is gated on force=true, so the brand + weight
    // fields are never even QUERIED on the silent blur path.
    assert.equal(requested.indexOf('edit-gear-brand'), -1, 'blur does NOT touch the brand field');
    assert.equal(requested.indexOf('edit-gear-weight'), -1, 'blur does NOT touch the weight/grams field');
    assert.equal(toasts.length, 0, 'blur stays silent (no toast)');
  }

  {
    // Empty name + explicit click → warning toast, nothing else.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    const clicked = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    fakeDoc.getElementById = () => ({ value: '   ' });
    fakeDoc.querySelector = (sel) => { clicked.push(sel); return null; };
    window.globalAutoRecommendGearFields(true);
    assert.equal(toasts.length, 1, 'empty-name toast fires');
    assert.equal(toasts[0].type, 'warning', 'empty-name toast type');
    assert.equal(clicked.length, 0, 'no pill queried for an empty name');
  }

  {
    // Unknown name + explicit click → info toast explaining no match.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    fakeDoc.getElementById = () => ({ value: 'Something Totally Unknown' });
    fakeDoc.querySelector = () => null;
    window.globalAutoRecommendGearFields(true);
    assert.equal(toasts.length, 1, 'no-match toast fires');
    assert.equal(toasts[0].type, 'info', 'no-match toast type');
    assert.ok(toasts[0].msg.includes("Couldn't auto-detect"), 'no-match toast explains');
  }

  {
    // Blur gate: a manual category pick disables silent blur auto-fill.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    const catPill = makeClickable();
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = () => true;
    window._editingGearItemData = { tags: [] };
    fakeDoc.getElementById = (id) => {
      // Sub-application is not this case's focus — keep the sub ids null.
      if (id === 'categorySubRow' || id === 'edit-gear-subcategory') return null;
      return { value: 'MSR Hubba Hubba 2 Tent' };
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? catPill : null);

    window._gearManualCategory = true;   // user clicked a category pill earlier
    window.globalMaybeAutoRecommendOnBlur();
    assert.equal(catPill.clicked, 0, 'blur auto-fill suppressed after manual category pick');
    assert.equal(toasts.length, 0, 'no toast when blur auto-fill is suppressed');

    window._gearManualCategory = false;  // fresh modal (reset by globalShowEditGearModal)
    window.globalMaybeAutoRecommendOnBlur();
    assert.equal(catPill.clicked, 1, 'blur auto-fill fires when no manual category pick');
    assert.equal(toasts.length, 0, 'blur auto-fill stays silent (no toast)');
  }

  {
    // Regression (user request): editing an EXISTING item must never be
    // re-detected on blur. The name field is auto-focused on open, so
    // clicking Save blurs it FIRST and the old code re-ran detection,
    // clobbering manual overrides (Best For Temp → 'any' reverted to the
    // detected range, or a cleared photo re-filled) right before the save
    // read the hidden inputs — "we cannot override an item".
    const { window, fakeDoc } = loadDialog();
    const catPill = makeClickable();
    window.globalAddEditGearTag = () => true;
    window._editingGearItemData = { name: 'MSR Hubba Hubba 2 Tent', category: 'Sleep 🛌', bestForTemp: 'any' };
    fakeDoc.getElementById = (id) => {
      if (id === 'categorySubRow' || id === 'edit-gear-subcategory') return null;
      return { value: 'MSR Hubba Hubba 2 Tent' };
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? catPill : null);
    window._gearManualCategory = false;
    window.globalMaybeAutoRecommendOnBlur();
    assert.equal(catPill.clicked, 0, 'blur auto-fill suppressed for an existing-item edit');

    // Prefilled ADD flow (_forceCreate) is a NEW item — blur auto-fill stays
    // available to fill the remaining fields.
    window._editingGearItemData = { name: 'MSR Hubba Hubba 2 Tent', _forceCreate: true };
    window.globalMaybeAutoRecommendOnBlur();
    assert.equal(catPill.clicked, 1, 'blur auto-fill still fires for a _forceCreate add');
  }

  {
    // Tag dedupe: already-present tags are not reported in the toast.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    const addedTags = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    // Stub dedupes like the real globalAddEditGearTag (returns true only when new).
    window.globalAddEditGearTag = (t) => {
      if (window._editingGearItemData.tags.includes(t)) return false;
      window._editingGearItemData.tags.push(t);
      return true;
    };
    fakeDoc.getElementById = () => ({ value: 'Osprey Exos 58 Backpack' });
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    window._editingGearItemData = { tags: ['pack'] }; // 'carry' not present yet
    await window.globalAutoRecommendGearFields(true);
    assert.equal(toasts.length, 1, 'dedupe toast fires');
    assert.ok(toasts[0].msg.includes('Tags: essentials, carry'), 'only newly-added tags are reported');
    assert.ok(!toasts[0].msg.includes('Tags: pack, carry'), 'existing tags are not over-reported');
  }

  {
    // Backpack Auto-Fill (user request): '20L backpack osprey' → the new
    // Backpack category + capacity parsed from the name + comfort weight
    // derived from capacity (the zone thresholds follow in the drawer hint).
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = () => true;
    window._editingGearItemData = { name: '20L backpack osprey', tags: [] };
    const els = {};
    const mkEl = () => ({
      value: '', innerText: '', textContent: '',
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      getAttribute: () => null, setAttribute() {}, querySelectorAll: () => [],
    });
    fakeDoc.getElementById = (id) => { if (!els[id]) els[id] = mkEl(); return els[id]; };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    els['edit-gear-name'] = { value: '20L backpack osprey' };
    await window.globalAutoRecommendGearFields(true);
    assert.equal(els['edit-gear-capacity'].value, '20', 'capacity auto-filled from the name');
    assert.equal(els['bp-capacity-val'].innerText, '20 L', 'capacity chip updated');
    assert.equal(els['edit-gear-comfort-weight'].value, '5000', 'comfort weight auto-filled (grams)');
    assert.equal(els['bp-comfort-val'].innerText, '5 kg', 'comfort chip updated');
    assert.equal(els['edit-gear-weight'].value, '690', 'backpack weight estimate applied (20 × 22 + 250)');
    const msg = toasts[toasts.length - 1].msg;
    assert.ok(msg.includes('Capacity: 20 L'), 'toast reports the parsed capacity');
    assert.ok(msg.includes('Comfort: ~5 kg'), 'toast reports the estimated comfort weight');
    assert.ok(msg.includes('UL <3'), 'toast reports the ultralight threshold (half of comfort)');
    assert.ok(msg.includes('heavy >5'), 'toast reports the overweight threshold (above comfort)');
  }

  {
    // Auto-Fill never clobbers a manually-entered backpack spec: a pre-filled
    // capacity / comfort weight stay untouched even when the name matches.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = () => true;
    window._editingGearItemData = { name: 'Osprey Exos 58 Backpack', tags: [] };
    const els = {};
    const mkEl = () => ({
      value: '', innerText: '', textContent: '',
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      getAttribute: () => null, setAttribute() {}, querySelectorAll: () => [],
    });
    fakeDoc.getElementById = (id) => { if (!els[id]) els[id] = mkEl(); return els[id]; };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    els['edit-gear-name'] = { value: 'Osprey Exos 58 Backpack' };
    els['edit-gear-capacity'] = { value: '65' };
    els['edit-gear-comfort-weight'] = { value: '16000' };
    await window.globalAutoRecommendGearFields(true);
    assert.equal(els['edit-gear-capacity'].value, '65', 'manual capacity preserved (58 parsed from name is ignored)');
    assert.equal(els['edit-gear-comfort-weight'].value, '16000', 'manual comfort weight preserved');
    assert.ok(!toasts[toasts.length - 1].msg.includes('Capacity:'), 'no capacity toast when already set');
  }

  {
    // Real tag functions (NOT stubbed): duplicates are never allowed — the
    // dedupe is case-insensitive and every added tag is trimmed + lowercased,
    // so Auto-Fill can never repeat a tag no matter the casing.
    const { window } = loadDialog();
    window._editingGearItemData = { tags: ['ultralight'] };
    assert.equal(window.globalAddEditGearTag('ultralight'), false, 'exact duplicate is rejected');
    assert.equal(window.globalAddEditGearTag('Ultralight'), false, 'case-variant duplicate is rejected');
    assert.equal(window.globalAddEditGearTag('  Packable  '), true, 'new tag is added');
    assert.deepEqual(JSON.parse(JSON.stringify(window._editingGearItemData.tags)), ['ultralight', 'packable'],
      'added tags are trimmed + lowercased');
    assert.equal(window.globalAddEditGearTag('PACKABLE'), false, 'uppercase variant of an existing tag is rejected');
    assert.equal(window.globalAddEditGearTag('  '), false, 'blank tag is rejected');
    assert.deepEqual(JSON.parse(JSON.stringify(window._editingGearItemData.tags)), ['ultralight', 'packable'],
      'no duplicates accumulate');
    // Removing a bubble normalizes the incoming text too.
    window.globalRemoveEditGearTag('ULTRALIGHT');
    assert.deepEqual(JSON.parse(JSON.stringify(window._editingGearItemData.tags)), ['packable'],
      'remove matches stored lowercase tags case-insensitively');
  }

  {
    // Repeated Auto-Fill runs never repeat tags (real dedupe path through
    // globalAddEditGearTag, not a stub).
    const { window, fakeDoc } = loadDialog();
    fakeDoc.getElementById = () => ({ value: 'MSR Hubba Hubba 2 Tent' });
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    window._editingGearItemData = { tags: [] };
    window.globalShowToast = () => {};
    window.globalAutoRecommendGearFields(true);
    window.globalAutoRecommendGearFields(true); // second run must not duplicate
    assert.deepEqual(JSON.parse(JSON.stringify(window._editingGearItemData.tags)),
      ['sleep', 'shelter'], 'two Auto-Fill runs produce the same unique tag set');
  }

  {
    // Open-time normalization collapses legacy ';'-joined strings, mixed-case
    // and duplicated entries into one clean lowercase list (user request).
    const { window } = loadDialog();
    window.globalShowEditGearModal({ name: 'Legacy Item', tags: 'sleep;Sleep;insulation;shelter;sleep;-' }, () => {});
    assert.deepEqual(JSON.parse(JSON.stringify(window._editingGearItemData.tags)),
      ['sleep', 'insulation', 'shelter'], 'open path normalizes + dedupes string tags');
  }

  {
    // Regression (user request): an ARRAY element that still carries a
    // ';'-joined blob (the sheets mirror writes tags ';'-joined; a one-sided
    // comma split could surface the whole list as ONE element) must collapse
    // into its parts — otherwise the dedupe below misses and the list
    // doubles on the next Auto-Fill/save. The category label must also not
    // survive as a tag (it is its own field, and the old repository push
    // leaked 'Clothing 🧥'-style labels).
    const { window } = loadDialog();
    window.globalShowEditGearModal({
      name: 'Blob Item', category: 'Clothing 🧥',
      tags: ['clothing;insulation', 'Clothing 🧥', 'clothing'],
    }, () => {});
    assert.deepEqual(JSON.parse(JSON.stringify(window._editingGearItemData.tags)),
      ['clothing', 'insulation'],
      'open path splits blob array elements, dedupes, and drops the category label');
  }

  {
    // Rich detection extras (brand / weight / photo / product link) from
    // the Gear Detection Service. The fake doc returns per-id field mocks
    // so the extras apply; only untouched fields are filled. The photo is
    // the ACTUAL first-match image URL from the server-owned adapter (user
    // request) — never a Google Images search link anymore.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    const fields = {};
    const photoLookups = [];
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = () => true;
    // Stub of the same-origin transport the dialog uses (js/api.service.mjs
    // apiRequest → GET /api/providers/image-search).
    window.API = {
      apiRequest: async (endpoint) => {
        photoLookups.push(endpoint);
        return { imageUrl: 'https://images.example.com/pants.jpg' };
      },
    };
    fakeDoc.getElementById = (id) => {
      if (id === 'edit-gear-name') return { value: 'adidas t shirt merino blue' };
      // Sub-application is not this case's focus — keep the sub ids null.
      if (id === 'categorySubRow' || id === 'edit-gear-subcategory') return null;
      if (!fields[id]) fields[id] = makeFieldMock();
      return fields[id];
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    await window.globalAutoRecommendGearFields(true);

    assert.equal(fields['edit-gear-brand'].value, 'Adidas', 'brand is auto-filled');
    assert.equal(fields['edit-gear-weight'].value, '150', 'weight estimate auto-filled in g (hidden field is always grams)');
    assert.equal(fields['weight-display-val'].innerText, '150', 'weight chip shows the estimate (g mode)');
    assert.equal(fields['weight-display-unit'].innerText, 'g', 'weight chip unit follows the tracked unit');
    assert.equal(fields['popover-img-url'].value, 'https://images.example.com/pants.jpg', 'photo gets the ACTUAL first-match image URL from the server adapter');
    assert.equal(fields['edit-gear-img'].value, 'https://images.example.com/pants.jpg', 'hidden img mirrors the found photo');
    assert.equal(photoLookups.length, 1, 'photo lookup hits the server adapter exactly once');
    assert.ok(photoLookups[0].includes('/providers/image-search?q='), 'photo lookup goes through the server-owned adapter');
    // User request: the query must not be DOUBLE-encoded (gear-detection's
    // `query` is already URL-encoded — re-encoding made the server search
    // Openverse for literal '%20' and return a generic first match).
    assert.ok(!photoLookups[0].includes('%2520'), 'photo query is not double-encoded (single %20 on the wire)');
    assert.ok(!fields['popover-img-url'].value.includes('google.com'), 'no Google Images search link is stored');
    assert.ok(fields['popover-prod-url'].value.startsWith('https://www.google.com/search?q='), 'product link filled');
    assert.ok(toasts[0].msg.includes('Brand: Adidas'), 'toast lists the brand');
    assert.ok(toasts[0].msg.includes('Weight: ~150 g'), 'toast lists the weight estimate');
    assert.ok(toasts[0].msg.includes('Photo'), 'toast lists the photo');
    assert.ok(toasts[0].msg.includes('Link'), 'toast lists the product link');
  }

  {
    // Extras never clobber fields the user already filled.
    const { window, fakeDoc } = loadDialog();
    const fields = {};
    window.globalShowToast = () => {};
    window.globalAddEditGearTag = () => true;
    window.API = {
      apiRequest: async () => ({ imageUrl: 'https://images.example.com/pants.jpg' }),
    };
    fakeDoc.getElementById = (id) => {
      if (id === 'edit-gear-name') return { value: 'adidas t shirt merino blue' };
      if (id === 'edit-gear-brand') return { value: 'My Own Brand' };
      if (id === 'edit-gear-weight') return { value: '320' };
      // Sub-application is not this case's focus — keep the sub ids null.
      if (id === 'categorySubRow' || id === 'edit-gear-subcategory') return null;
      if (!fields[id]) fields[id] = makeFieldMock();
      return fields[id];
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    await window.globalAutoRecommendGearFields(true);

    assert.equal(fields['edit-gear-brand'], undefined, 'existing brand is never overwritten');
    assert.equal(fields['edit-gear-weight'], undefined, 'existing weight is never overwritten');
    assert.equal(fields['popover-img-url'].value, 'https://images.example.com/pants.jpg', 'empty photo field still receives the real first-match image');
  }

  {
    // Photo lookup finds NO direct image (user request): the avatar button
    // gets a visible warning state and a warning toast, so the user knows
    // the photo didn't auto-fill and can paste a direct image URL manually.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    const fields = {};
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = () => true;
    window.API = { apiRequest: async () => ({ imageUrl: '' }) };
    fakeDoc.getElementById = (id) => {
      if (id === 'edit-gear-name') return { value: 'adidas t shirt merino blue' };
      if (id === 'categorySubRow' || id === 'edit-gear-subcategory') return null;
      if (!fields[id]) fields[id] = makeFieldMock();
      return fields[id];
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    await window.globalAutoRecommendGearFields(true);

    assert.equal(fields['popover-img-url'].value, '', 'no photo URL is stored when the lookup finds nothing');
    const avatar = fields['avatar-btn'];
    assert.ok(avatar && avatar.classList.contains('avatar-photo-warn'),
      'avatar button carries the photo-miss warning class when no image is found');
    assert.ok(toasts.some((t) => t.type === 'warning' && /No photo found/.test(t.msg)),
      'a warning toast explains the photo miss and how to fix it');
  }

  // ── 9. Weight fine-tune range by category (user request) ───────────
  // Clothing / Companion / Essentials get a tight 0–1.5 kg slider range;
  // any heavy category (Sleep, Shelter, Cook & Hydration, Other) widens it
  // to 0–5 kg. Evaluated straight from the dialog's inline script so the
  // helper + constants stay in sync with what the popover actually uses.
  {
    const src = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');
    const m = src.match(/const _GEAR_LIGHT_MAX_G[\s\S]*?return anyHeavy \? _GEAR_WIDE_MAX_G : _GEAR_LIGHT_MAX_G;\n  \};/);
    assert.ok(m, 'weight-range helper block present in the dialog script');
    const sandbox = {};
    vm.createContext(sandbox);
    // Expose the helper via a function that closes over the block's consts
    // (top-level const bindings don't land on the sandbox global object).
    vm.runInContext(m[0] + '\nthis.__maxForCats = (cats) => _gearWeightMaxForCats(cats);', sandbox);

    assert.equal(sandbox.__maxForCats(['Clothing 🧥']), 1500, 'Clothing → tight 1.5 kg range');
    assert.equal(sandbox.__maxForCats(['Companion 🐕', 'Essentials 🧭']), 1500, 'Companion + Essentials → tight 1.5 kg range');
    assert.equal(sandbox.__maxForCats(['Sleep 🛌']), 5000, 'Sleep → full 5 kg range');
    assert.equal(sandbox.__maxForCats(['Shelter ⛺', 'Clothing 🧥']), 5000, 'any heavy category widens the range (multi-select)');
    assert.equal(sandbox.__maxForCats('Essentials 🧭'), 1500, 'string input (single category) handled');
  }

  // ── 9b. Photo popover empty state shows the DETECTED category emoji
  // (user request): when the URL is empty the preview renders the current
  // category's icon (Sleep 🛌 → 🛌) instead of an empty frame, with the 📷
  // camera until a category is picked/Auto-Filled.
  {
    const src = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');
    assert.ok(src.includes('id="popover-img-empty"'), 'photo popover has the empty-state placeholder element');
    assert.ok(src.includes('id="popover-img-empty-emoji"'), 'empty-state placeholder has an emoji slot');
    assert.ok(src.includes('id="popover-img-empty-label"'), 'empty-state placeholder has a label slot');
    const m = src.match(/const _gearCategoryEmoji = function[\s\S]*?\n  \};/);
    assert.ok(m, '_gearCategoryEmoji helper block present in the dialog script');
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(m[0] + '\nthis.__catEmoji = (l) => _gearCategoryEmoji(l);', sandbox);
    assert.equal(sandbox.__catEmoji('Sleep 🛌'), '🛌', 'Sleep → 🛌');
    assert.equal(sandbox.__catEmoji('Cook & Hydration 🍳'), '🍳', 'Cook & Hydration → 🍳');
    assert.equal(sandbox.__catEmoji('Clothing 🧥'), '🧥', 'Clothing → 🧥');
    assert.equal(sandbox.__catEmoji(''), '📷', 'no category → camera icon fallback');
  }

  // ── 10. Tag suggestions are category-strict (user request) ──────────
  // With Clothing selected, cooking/camping tags must NOT be suggested;
  // subcategory selection adds even more specific tags; no selection falls
  // back to the small generic pool.
  {
    const { window, fakeDoc } = loadDialog();
    const box = { hidden: false, innerHTML: '' };
    const categoryInput = { value: 'Clothing 🧥' };
    const subInput = { value: 'Clothing 🧥>Active Layer' };
    window.parent.document = {
      getElementById: (id) => {
        if (id === 'edit-gear-tag-suggestions') return box;
        if (id === 'edit-gear-category') return categoryInput;
        if (id === 'edit-gear-subcategory') return subInput;
        return null;
      },
    };
    window._editingGearItemData = { tags: ['warm'] };
    window._allAvailableGearTags = ['cooking', 'ultralight', 'dog'];

    // Clothing + Active Layer: only clothing / sub-layer tags + library.
    window.globalRenderEditGearTagSuggestions();
    const tags1 = Array.from(box.innerHTML.matchAll(/data-suggest="([^"]+)"/g), (m) => m[1]);
    assert.ok(tags1.length > 0, 'suggestions render for Clothing');
    assert.ok(!tags1.includes('cooking') && !tags1.includes('camping') && !tags1.includes('kitchen'),
      'Clothing item never gets cooking/camping/kitchen tags (got ' + tags1.join(',') + ')');
    assert.ok(tags1.includes('apparel') && tags1.includes('merino'), 'clothing pool tags are suggested');
    assert.ok(tags1.includes('base-layer') && tags1.includes('moisture-wicking'),
      'Active Layer subcategory adds specific tags');
    assert.ok(!tags1.includes('cooking') && !tags1.includes('dog') && !tags1.includes('ultralight'),
      'library tags unrelated to Clothing are filtered out (cooking/dog/ultralight)');

    // Cook & Hydration: cooking tags appear, clothing ones don't.
    categoryInput.value = 'Cook & Hydration 🍳';
    subInput.value = 'Cook & Hydration 🍳>Stove';
    box.innerHTML = '';
    window.globalRenderEditGearTagSuggestions();
    const tags2 = Array.from(box.innerHTML.matchAll(/data-suggest="([^"]+)"/g), (m) => m[1]);
    assert.ok(tags2.includes('cooking') && tags2.includes('kitchen'), 'cook pool tags are suggested');
    assert.ok(tags2.includes('canister') && tags2.includes('boil-time'), 'Stove subcategory adds specific tags');
    assert.ok(!tags2.includes('merino') && !tags2.includes('apparel'), 'no clothing tags for a cook item');

    // No category selection → generic fallback, still never cooking.
    categoryInput.value = '';
    subInput.value = '';
    box.innerHTML = '';
    window.globalRenderEditGearTagSuggestions();
    const tags3 = Array.from(box.innerHTML.matchAll(/data-suggest="([^"]+)"/g), (m) => m[1]);
    assert.ok(tags3.length > 0, 'generic fallback still offers tags with no selection');
    assert.ok(!tags3.includes('cooking'), 'generic fallback never includes cooking');

    // Already-added tags are never re-suggested ('warm' is in the pool AND
    // already in _editingGearItemData.tags).
    categoryInput.value = 'Clothing 🧥';
    box.innerHTML = '';
    window.globalRenderEditGearTagSuggestions();
    const tags4 = Array.from(box.innerHTML.matchAll(/data-suggest="([^"]+)"/g), (m) => m[1]);
    assert.ok(!tags4.includes('warm'), 'already-added tag is excluded from suggestions');
  }

  // ── 11. NotFoundError hardening (user report: "Child to insert before
  // is not a child of this node") ────────────────────────────────────────
  // The gear-edit save-error insert and the rule-row clone insert must
  // never throw when the reference node was detached by a re-render —
  // both fall back to appendChild.
  {
    const dialogSrc = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');
    const actionsSrc = fs.readFileSync(path.join(__dirname, 'gearLogicActions.mjs'), 'utf8');
    assert.ok(/firstChild\.parentNode === footer/.test(dialogSrc),
      'save-error insert guards that the reference node is still a footer child');
    assert.ok(/footer\.appendChild\(errEl\)/.test(dialogSrc),
      'save-error insert falls back to appendChild when the reference is stale');
    assert.ok(/next\.parentNode === sourceRow\.parentNode/.test(actionsSrc),
      'rule-row clone insert guards that the reference node is still a sibling');
    assert.ok(/sourceRow\.parentNode\.appendChild\(clone\)/.test(actionsSrc),
      'rule-row clone insert falls back to appendChild when the reference is stale');
  }

  // ── 12. Capacity popover: ONE scrollable pill line + a range slider
  //        replace the free-text number input (user request: "make this a
  //        bit more compact so when we show it, the scrollview of the
  //        container does not need to jump"). The 8 preset pills wrap to two
  //        rows at 270px (doubling the popover height); the number input row
  //        added a third block. Both retire — presets stay one line
  //        (horizontally scrollable) and 1–200 L fine-tuning rides a slider
  //        with a live readout, wired through the same _bpSetCapacity seam
  //        the pills use (so autofill, pills and slider cannot disagree).
  {
    const dialogSrc = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');
    assert.ok(/id="bp-capacity-range"[^>]*type="range"|type="range"[^>]*id="bp-capacity-range"/.test(dialogSrc)
      || (dialogSrc.includes('id="bp-capacity-range"') && dialogSrc.includes('type="range"')),
      'capacity popover ships a range slider (bp-capacity-range)');
    assert.ok(/id="bp-capacity-range"[^>]*min="1"[^>]*max="200"|min="1"[^>]*max="200"[^>]*id="bp-capacity-range"/.test(dialogSrc)
      || /id="bp-capacity-range" min="1" max="200"/.test(dialogSrc),
      'the capacity slider spans the retired input\'s 1–200 L bounds');
    assert.ok(!dialogSrc.includes('id="bp-capacity-custom"'),
      'the free-text capacity number input is gone');
    assert.ok(dialogSrc.includes('bp-preset-pills--scroll" id="bp-capacity-presets"')
      || dialogSrc.includes('bp-preset-pills bp-preset-pills--scroll" id="bp-capacity-presets"'),
      'capacity presets ride the one-line scrollable row class');
    assert.ok(dialogSrc.includes('id="bp-capacity-readout"'),
      'the slider ships a live capacity readout');
    assert.ok(dialogSrc.includes('bp-capacity-range') && dialogSrc.includes("getElementById('bp-capacity-range')"),
      'wiring reads the range slider');
    assert.ok(!dialogSrc.includes("getElementById('bp-capacity-custom')"),
      'no stale listener reads the retired number input');
    assert.ok(dialogSrc.includes('flex-wrap: nowrap') && dialogSrc.includes('overflow-x: auto'),
      'the one-line pill row is actually nowrap + horizontally scrollable in CSS');
    assert.ok(!dialogSrc.includes('.bp-custom-row'),
      'the retired custom-row CSS left no dead rule behind');
  }

  console.log('gearAutofill.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('gearAutofill.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

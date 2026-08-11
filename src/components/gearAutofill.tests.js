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
  const scriptMatch = source.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'GearEditDialog.html has an inline <script> block');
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
  const sandbox = { window, console, document: fakeDoc, localStorage: undefined, Storage: undefined };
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

function run() {
  // ── 1. Real-world product-name battery ─────────────────────────────
  const { window } = loadDialog();
  const rec = (name) => window.detectRecommendations(name);
  // Arrays are created inside the VM (different realm) — normalize via JSON.
  const norm = (v) => JSON.parse(JSON.stringify(v));

  const cases = [
    ['Therm-a-Rest NeoAir XLite NXT', 'Sleep 🛌', ['sleep', 'pad']],
    ['Nemo Tensor Insulated Pad', 'Sleep 🛌', ['sleep', 'pad']],
    ['Sea to Summit Aeros Pillow', 'Sleep 🛌', ['sleep', 'pad']],
    ['MSR Hubba Hubba 2 Tent', 'Sleep 🛌', ['sleep', 'shelter']],
    ['Zpacks Duplex Tent', 'Sleep 🛌', ['sleep', 'shelter']],
    ['Big Agnes Copper Spur HV UL2', 'Sleep 🛌', ['sleep', 'shelter']],
    ['Enlightened Equipment Revelation Quilt', 'Sleep 🛌', ['sleep', 'insulation']],
    ['Osprey Exos 58 Backpack', 'Essentials 🧭', ['essentials', 'carry']],
    ['Patagonia Nano Puff Jacket', 'Clothing 🧥', ['clothing', 'insulation']],
    ['Sawyer Squeeze Water Filter', 'Nutrition 🍳', ['nutrition', 'water']],
    ['Soto Windmaster Stove', 'Nutrition 🍳', ['nutrition', 'kitchen']],
    ['Sea to Summit X-Pot', 'Nutrition 🍳', ['nutrition', 'kitchen']],
    ['Anker PowerCore 10000', 'Essentials 🧭', ['essentials', 'power']],
    ['Goal Zero Flip 24', 'Essentials 🧭', ['essentials', 'power']],
    ['Nitecore NU25 Headlamp', 'Essentials 🧭', ['essentials', 'power']],
    ['Sawyer Picaridin Lotion', 'Essentials 🧭', ['essentials', 'safety']],
    ['CuloClean Bidet', 'Essentials 🧭', ['essentials', 'safety']],
    ['Deuce of Spades Trowel', 'Essentials 🧭', ['essentials', 'repair']],
    ['Gossamer Gear LT5 Trekking Poles', 'Essentials 🧭', ['essentials', 'repair']],
    ['Garmin inReach Mini 2', 'Essentials 🧭', ['essentials', 'navigation']],
    ['Zoleo Satellite Communicator', 'Essentials 🧭', ['essentials', 'navigation']],
  ];
  cases.forEach(([name, category, tags], i) => {
    const r = rec(name);
    assert.equal(r.category, category, `case ${i}: ${name} → category`);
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
    fakeDoc.getElementById = (id) => (id === 'edit-gear-category' ? catInput : nameInput);
    fakeDoc.querySelector = (sel) => {
      if (sel.includes('.category-pills-row .cat-pill')) return catPill;
      if (sel === '.category-pills-row') return catGroup;
      if (sel.includes('.wt-option')) return wtOpt;
      return null;
    };

    // Explicit click (force=true) → fills + toasts a summary.
    window.globalAutoRecommendGearFields(true);
    assert.equal(catPill.clicked, 1, 'category pill is clicked');
    assert.equal(wtOpt.clicked, 1, 'weight-type option is clicked');
    assert.deepEqual(addedTags, ['sleep', 'shelter'], 'tags are added');
    assert.equal(toasts.length, 1, 'exactly one toast on explicit click');
    assert.ok(toasts[0].msg.includes('🪄 Auto-filled'), 'toast announces what was filled');
    assert.ok(toasts[0].msg.includes('Sleep 🛌'), 'toast lists the category');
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
    fakeDoc.getElementById = () => nameInput;
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? catPill : null);
    window.globalAutoRecommendGearFields();
    assert.equal(catPill.clicked, 1, 'blur still auto-fills');
    assert.equal(toasts.length, 0, 'no toast on blur');
    assert.deepEqual(addedTags, ['sleep', 'pad'], 'blur still adds tags');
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
    fakeDoc.getElementById = () => ({ value: 'MSR Hubba Hubba 2 Tent' });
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
    window.globalAutoRecommendGearFields(true);
    assert.equal(toasts.length, 1, 'dedupe toast fires');
    assert.ok(toasts[0].msg.includes('Tags: essentials, carry'), 'only newly-added tags are reported');
    assert.ok(!toasts[0].msg.includes('Tags: pack, carry'), 'existing tags are not over-reported');
  }

  {
    // Rich detection extras (brand / weight / photo search / product link)
    // from the Gear Detection Service. The fake doc returns per-id field
    // mocks so the extras apply; only untouched fields are filled.
    const { window, fakeDoc } = loadDialog();
    const toasts = [];
    const fields = {};
    window.globalShowToast = (msg, type) => toasts.push({ msg, type });
    window.globalAddEditGearTag = () => true;
    fakeDoc.getElementById = (id) => {
      if (id === 'edit-gear-name') return { value: 'adidas t shirt merino blue' };
      if (!fields[id]) fields[id] = makeFieldMock();
      return fields[id];
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    window.globalAutoRecommendGearFields(true);

    assert.equal(fields['edit-gear-brand'].value, 'Adidas', 'brand is auto-filled');
    assert.equal(fields['edit-gear-weight'].value, '150', 'weight estimate auto-filled in g');
    assert.equal(fields['weight-display-val'].innerText, '150', 'weight display shows the estimate');
    assert.ok(fields['popover-img-url'].value.startsWith('https://www.google.com/search?q='), 'photo search URL filled');
    assert.ok(fields['popover-img-url'].value.includes('tbm=isch'), 'photo URL is a Google Images search');
    assert.ok(fields['popover-prod-url'].value.startsWith('https://www.google.com/search?q='), 'product link filled');
    assert.ok(!fields['popover-img-url'].value.includes(' '), 'photo URL is URL-encoded (no raw spaces)');
    assert.ok(toasts[0].msg.includes('Brand: Adidas'), 'toast lists the brand');
    assert.ok(toasts[0].msg.includes('Weight: ~150 g'), 'toast lists the weight estimate');
    assert.ok(toasts[0].msg.includes('Photo search'), 'toast lists the photo search');
    assert.ok(toasts[0].msg.includes('Link'), 'toast lists the product link');
  }

  {
    // Extras never clobber fields the user already filled.
    const { window, fakeDoc } = loadDialog();
    const fields = {};
    window.globalShowToast = () => {};
    window.globalAddEditGearTag = () => true;
    fakeDoc.getElementById = (id) => {
      if (id === 'edit-gear-name') return { value: 'adidas t shirt merino blue' };
      if (id === 'edit-gear-brand') return { value: 'My Own Brand' };
      if (id === 'edit-gear-weight') return { value: '320' };
      if (!fields[id]) fields[id] = makeFieldMock();
      return fields[id];
    };
    fakeDoc.querySelector = (sel) => (sel.includes('.category-pills-row') ? makeClickable() : null);
    window.globalAutoRecommendGearFields(true);

    assert.equal(fields['edit-gear-brand'], undefined, 'existing brand is never overwritten');
    assert.equal(fields['edit-gear-weight'], undefined, 'existing weight is never overwritten');
    assert.ok(fields['popover-img-url'].value.includes('tbm=isch'), 'empty photo field still receives the search URL');
  }

  console.log('gearAutofill.tests.js: all assertions passed');
}

if (require.main === module) run();

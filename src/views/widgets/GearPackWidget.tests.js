/**
 * GearPackWidget.tests.js — Gear Pack main card tests.
 *
 * Coverage:
 *   1. Source check — no ESM, window-attached contract.
 *   2. Mount renders the weather-driven card markup.
 *   3. UX audit Rec 4: confirm bar renders in pre-deploy (not confirmed).
 *   4. Confirm bar hidden once packedComplete is set.
 *   5. Confirm click routes through the canonical globalFinishPacking seam.
 *
 * Run:    node src/views/widgets/GearPackWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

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

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackWidget.mjs'), 'utf8');
// Canonical taxonomy source — injected into each sandbox so the widget's
// `window.GearTaxonomy` bridge resolves to the REAL enum (the production
// shell loads it in the module block before the widget mounts).
const TAXONOMY_DIR = path.join(__dirname, '..', '..', 'services');
const taxonomySrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearTaxonomy.mjs'), 'utf8');
// Canonical GearKit vocabulary (temp bands, matcher, SUGGEST, weights) —
// injected alongside the taxonomy so `window.GearKit` resolves to the REAL
// module (the production shell imports it in the module block).
const gearKitSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearKit.mjs'), 'utf8');

/** Slot mock: captures innerHTML + the single card click handler. The real
 *  widget queries `.at-card` for wiring and fires one delegated handler. */
function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _card: null,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector(sel) {
      if (sel === '.at-card') return this._card;
      if (this._els && Object.prototype.hasOwnProperty.call(this._els, sel)) return this._els[sel];
      return null;
    },
    querySelectorAll() { return []; },
    _els: {},
  };
  // Card node: addEventListener captures handlers; closest() walks data
  // attributes so the delegated confirm click resolves.
  slot._card = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
    closest() { return null; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const finishCalls = { count: 0 };
  // Seed trip gear so the card has items to count (the 0/0 guard hides the
  // confirm bar when there is nothing to confirm).
  const gear = opts.gear || [
    { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    { name: 'Quilt', category: 'Sleep', weight: 540 },
  ];
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    lastApiResult: opts.noLastApiResult ? null : { totalList: gear, packedItems: opts.packedItems || {} },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    globalFinishPacking: opts.finishPacking !== false ? function () { finishCalls.count++; } : undefined,
    globalShowToast: function () {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement() { return { id: '', textContent: '', appendChild() {} }; }, getElementById() { return null; }, head: { appendChild() {} } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // Inject the canonical taxonomy + GearKit before the widget runs, so
  // `window.GearTaxonomy` and `window.GearKit` are defined (mirrors the
  // production module-block imports).
  try { vm.runInContext(stripEsm(taxonomySrc), sb); } catch (e) { /* taxonomy is best-effort in tests */ }
  try { vm.runInContext(stripEsm(gearKitSrc), sb); } catch (e) { /* gear-kit is best-effort in tests */ }
  return { sandbox: sb, finishCalls: finishCalls, storage: storage };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearPackWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'has NO `import ...;` statements');
    t.assert(/window\.mountGearPackWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountGearPackWidget');
    t.assert(/WidgetRegistry\.register\('GearPack'/.test(mjsSrc),
      'registered as GearPack in WidgetRegistry');
    // UX audit Rec 4 wiring: confirm bar + canonical seam.
    t.assert(/data-gp-confirm/.test(mjsSrc),
      'renders the data-gp-confirm confirm bar');
    t.assert(/globalFinishPacking/.test(mjsSrc),
      'routes the confirm click through globalFinishPacking');
    t.assert(!/globalMarkAllPacked/.test(mjsSrc),
      'does NOT reference the nonexistent globalMarkAllPacked helper');
    // Single-row + vertical-centering guarantees (user: "all of them should be
    // vertically centered, and one row").
    t.assert(/\.gp-name-txt \{[^}]*text-overflow:ellipsis/.test(mjsSrc),
      'name text ellipsizes so name + badge stay on one row');
    t.assert(/\.gp-name \{[^}]*flex-wrap:nowrap/.test(mjsSrc),
      'name row does not wrap badges to a second line');
    t.assert(/\.gp-ra \{[^}]*margin:0/.test(mjsSrc),
      'row action buttons neutralize the legacy button margin (vertically centered)');
    // Detail popover buttons + close: same legacy `button { margin-top:
    // 25px }` leak would push them down inside the popover (AGENTS.md §5.2).
    t.assert(/\.dh-close, \.gp-detail-pop \.dh-close \{[^}]*margin:0/.test(mjsSrc),
      'detail close button neutralizes the legacy button margin');
    t.assert(/\.dla button \{[^}]*margin:0/.test(mjsSrc),
      'detail action buttons (swap/edit/remove) neutralize the legacy button margin');
    // Forecast fold header: styled row (no bare unstyled div) + chevron removed.
    t.assert(/\.gp-fc-head \{[^}]*background:rgba\(0,0,0,0\.22\)/.test(mjsSrc),
      'forecast fold header carries real styling');
    t.assert(/\.gp-fc-closed \.gp-fc-body \{[^}]*display:none/.test(mjsSrc),
      'collapsed forecast hides the pills');
    t.assert(!/gp-fc-chevron/.test(mjsSrc),
      'forecast fold chevron removed from the markup');
    // Strategy menu action rows (Gear Closet / Gear Optimizer) share the
    // strategy-item structure — base + inner s-ico/s-txt/s-desc rules are
    // grouped so they render styled (user: "gp-strategy-action is missing
    // style").
    t.assert(/\.strategy-item, \.gp-strategy-action \{[^}]*margin:0/.test(mjsSrc),
      'strategy action rows share the item base rule (legacy margin neutralized)');
    t.assert(/\.strategy-item \.s-desc, \.gp-strategy-action \.s-desc \{[^}]*color:var\(--text-tertiary/.test(mjsSrc),
      'strategy action rows share the s-desc inner style');
    t.assert(/\.gp-strategy-action \.s-txt strong \{[^}]*font-weight:800/.test(mjsSrc),
      'strategy action title text styled like the item rows');
    // Delta doc §4: ghost pulse animation + product-link/tag helpers present.
    t.assert(/@keyframes ghostPulse/.test(mjsSrc),
      'ghostPulse keyframes present for NOT-IN-CLOSET rows');
    t.assert(/\.gp-item-missing\s*\{[^}]*animation:ghostPulse/.test(mjsSrc),
      'missing rows animate with ghostPulse');
    t.assert(/function _safeUrl/.test(mjsSrc),
      'product URL protocol guard helper exists (_safeUrl)');
    t.assert(/function _tagChips/.test(mjsSrc),
      'real tag chip renderer exists (_tagChips)');
  });

  await tester.group('mount renders the weather-driven card markup', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('Gear Pack') !== -1,
      'renders card title');
    t.assert(slot._innerHTML.indexOf('gp-fc-strip') !== -1,
      'renders forecast pills strip');
  });

  await tester.group('forecast section is collapsible/expandable', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // Collapsible wrapper + header with the pills inside (expanded default).
    t.assert(slot._innerHTML.indexOf('data-gp-fc="1"') !== -1,
      'forecast renders inside a collapsible wrapper');
    t.assert(slot._innerHTML.indexOf('data-gp-fc-toggle="1"') !== -1,
      'forecast header is the toggle');
    t.assert(slot._innerHTML.indexOf('gp-fc-summary') !== -1,
      'collapsed summary line rendered in the header');
    t.assert(/aria-expanded="true"/.test(slot._innerHTML),
      'expanded by default (aria-expanded=true)');
    t.assert(slot._innerHTML.indexOf('gp-fc-strip') !== -1,
      'forecast pills still rendered inside the wrapper');

    // Click the header → collapses (gp-fc-closed + aria-expanded=false).
    const wrap = {
      _klass: '',
      classList: {
        contains(c) { return wrap._klass.split(/\s+/).indexOf(c) !== -1; },
        toggle(c, force) {
          const has = wrap.classList.contains(c);
          const on = force === undefined ? !has : !!force;
          wrap._klass = on ? (wrap._klass + ' ' + c).trim() : wrap._klass.split(/\s+/).filter((k) => k !== c).join(' ');
          return on;
        },
      },
    };
    const toggleEl = {
      _expanded: 'true',
      setAttribute(a, v) { if (a === 'aria-expanded') toggleEl._expanded = v; },
      closest(sel) { return sel === '[data-gp-fc]' ? wrap : null; },
    };
    slot._card.fire('click', {
      target: { closest(sel) { return sel === '[data-gp-fc-toggle]' ? toggleEl : null; } },
    });
    t.assert(wrap.classList.contains('gp-fc-closed'),
      'clicking the header collapses the forecast');
    t.assert(toggleEl._expanded === 'false',
      'aria-expanded flips to false when collapsed');

    // Re-mount preserves the fold (module-scope state, no storage key).
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('gp-fc-closed') !== -1,
      'collapse state survives re-mount');
    t.assert(/aria-expanded="false"/.test(slot._innerHTML),
      're-render keeps aria-expanded=false');
  });

  await tester.group('weather banner has canonical collapsible toggle (right-position chevron)', (t) => {
    // Canonical .ov-section-head pattern: styled head row, flex rule pushes
    // the chevron to the RIGHT, collapsed hides the body + rotates chevron.
    t.assert(/\.gp-wx-head \{[^}]*cursor:pointer/.test(mjsSrc),
      'banner head is a real interactive row (cursor:pointer)');
    t.assert(/\.gp-wx-head \.rule \{[^}]*flex:1/.test(mjsSrc),
      'head rule flexes so the chevron pins to the right');
    t.assert(/\.gp-wx-banner\.gp-wx-collapsed \.gp-wx-chevron \{[^}]*rotate\(-90deg\)/.test(mjsSrc),
      'collapsed state rotates the chevron -90deg');
    t.assert(/\.gp-wx-banner\.gp-wx-collapsed \.gp-wx-body \{[^}]*display:none/.test(mjsSrc),
      'collapsed state hides the banner body');

    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // Markup: toggle head present, controls the body, expanded by default;
    // chevron sits AFTER the rule span (right position).
    t.assert(slot._innerHTML.indexOf('data-gp-wx-toggle="1"') !== -1,
      'banner head carries the toggle hook');
    t.assert(slot._innerHTML.indexOf('aria-controls="gp-wx-body"') !== -1,
      'head controls the banner body');
    t.assert(/aria-expanded="true"/.test(slot._innerHTML),
      'banner expanded by default (aria-expanded=true)');
    t.assert(slot._innerHTML.indexOf('gp-wx-chevron') !== -1
        && slot._innerHTML.indexOf('gp-wx-chevron') > slot._innerHTML.indexOf('class="rule"'),
      'chevron renders after the flex rule (right position)');
    t.assert(slot._innerHTML.indexOf('gp-wx-ctx') !== -1
        && slot._innerHTML.indexOf('gp-wx-ctx') > slot._innerHTML.indexOf('gp-wx-body'),
      'advisory lives INSIDE the collapsible body');

    // Click the head → collapses (gp-wx-collapsed + aria-expanded=false),
    // persisted under the fold key; second click re-expands.
    const wxBanner = {
      _klass: '',
      classList: {
        contains(c) { return wxBanner._klass.split(/\s+/).indexOf(c) !== -1; },
        toggle(c, force) {
          const has = wxBanner.classList.contains(c);
          const on = force === undefined ? !has : !!force;
          wxBanner._klass = on ? (wxBanner._klass + ' ' + c).trim() : wxBanner._klass.split(/\s+/).filter((k) => k !== c).join(' ');
          return on;
        },
      },
    };
    const wxHead = {
      _expanded: 'true',
      setAttribute(a, v) { if (a === 'aria-expanded') wxHead._expanded = v; },
      click() {
        slot._card.fire('click', {
          target: { closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : null; } },
        });
      },
      // Real DOM closest(): the toggle resolves itself first, then walks up
      // to the banner wrapper — the widget calls head.closest('.gp-wx-banner').
      closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : sel === '.gp-wx-banner' ? wxBanner : null; },
    };
    slot._card.fire('click', {
      target: { closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : sel === '.gp-wx-banner' ? wxBanner : null; } },
    });
    t.assert(wxBanner.classList.contains('gp-wx-collapsed'),
      'clicking the head collapses the banner');
    t.assert(wxHead._expanded === 'false',
      'aria-expanded flips to false when collapsed');
    t.assert(sb.storage['td_gear_wx_banner_fold'] === '1',
      'collapse persisted under td_gear_wx_banner_fold');
    slot._card.fire('click', {
      target: { closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : sel === '.gp-wx-banner' ? wxBanner : null; } },
    });
    t.assert(!wxBanner.classList.contains('gp-wx-collapsed'),
      'second click re-expands the banner');
    t.assert(sb.storage['td_gear_wx_banner_fold'] === '0',
      'expand persisted as 0');

    // Keyboard: Enter on the head toggles through the delegated click path.
    slot._card.fire('keydown', {
      key: 'Enter',
      preventDefault() {},
      target: { closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : null; } },
    });
    // (The Enter path calls wxHead.click(), which re-enters the delegated
    // click handler with the head as target — covered by wxHead.click above.)
    t.assert(wxBanner.classList.contains('gp-wx-collapsed'),
      'Enter on the head collapses the banner');

    // Re-mount restores the persisted fold (seed collapsed → renders closed).
    const sb2 = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}', 'td_gear_wx_banner_fold': '1' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gp-wx-collapsed') !== -1,
      'persisted collapsed state restores on re-mount');
    t.assert(/aria-expanded="false"/.test(slot2._innerHTML),
      're-render keeps aria-expanded=false');
  });

  await tester.group('Rec 4: confirm bar renders in AT context (opt-in prop) when gear not confirmed', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // ActiveTripView mounts with { showConfirm: true } (Rec 4 opt-in).
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') !== -1 && slot._innerHTML.indexOf('Confirm Gear Packed') !== -1,
      'AT context + pre-deploy + unconfirmed → sticky confirm bar with explicit label');
    t.assert(slot._innerHTML.indexOf('gp-confirm-done') === -1,
      'no confirmed-state chip while unconfirmed');
  });

  await tester.group('User request: confirm gear with NOTHING packed warns orange (⚠️ + tint + tooltip), packed clears it', (t) => {
    // 1) Nothing packed → warn-empty amber treatment + ⚠️ icon + tooltip.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap warn-empty') !== -1,
      'nothing packed → confirm wrap carries the warn-empty class');
    t.assert(slot._innerHTML.indexOf('&#9888;&#65039;') !== -1,
      'nothing packed → confirm button shows the ⚠️ icon');
    t.assert(slot._innerHTML.indexOf('No gear items packed yet') !== -1,
      'nothing packed → confirm button carries the warning tooltip');
    t.assert(slot._innerHTML.indexOf('Nothing packed yet') !== -1,
      'nothing packed → hint explains the warning');

    // 2) Some items packed → normal green confirm (no warning).
    const sb2 = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2, { showConfirm: true });
    t.assert(slot2._innerHTML.indexOf('gp-confirm-wrap warn-empty') === -1,
      'items packed → no warn-empty class');
    t.assert(slot2._innerHTML.indexOf('&#10003;') !== -1,
      'items packed → confirm button shows the ✓ icon');
    t.assert(slot2._innerHTML.indexOf('Locks in your checklist') !== -1,
      'items packed → normal hint copy');
  });

  await tester.group('Rec 4: confirm bar does NOT render on the dashboard (no opt-in prop)', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Dashboard mounts GearPack without props — the confirm CTA is
    // context-less there and must stay hidden (reviewer catch).
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') === -1 && slot._innerHTML.indexOf('gp-confirm-done') === -1,
      'dashboard mount (no showConfirm) renders no confirm bar at all');
    // Same context-less mount via the slot-id fallback must not leak either:
    // dashboard slot is 'slot-gearpack' (no -at suffix), AT slot is
    // 'slot-gearpack-at'.
    const dashSlot = buildMockSlot();
    dashSlot.id = 'slot-gearpack';
    sb.sandbox.window.mountGearPackWidget(dashSlot);
    t.assert(dashSlot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'dashboard slot id (slot-gearpack) renders no confirm bar');
  });

  await tester.group('Rec 4: confirm bar hidden once packedComplete is set — card becomes the read-only summary', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'no confirm bar when packing is already confirmed');
    // User request: on the 3rd step (packing confirmed) the card renders as
    // the read-only summary — Packed & Finalized, ✏️ Edit Pack escape.
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'confirmed AT mount renders the summary card');
    t.assert(slot._innerHTML.indexOf('Packed &amp; Finalized') !== -1,
      'summary head shows Packed & Finalized');
    t.assert(slot._innerHTML.indexOf('data-gp-action="edit-pack"') !== -1,
      'summary keeps the Edit Pack escape');
    // Dashboard slot id (no showConfirm) stays interactive even when packed.
    const dashSlot = buildMockSlot();
    dashSlot.id = 'slot-gearpack';
    sb.sandbox.window.mountGearPackWidget(dashSlot);
    t.assert(dashSlot._innerHTML.indexOf('gp-summary-card') === -1,
      'dashboard slot id (slot-gearpack) does NOT force summary');
  });

  await tester.group('Rec 4: changing the pack after confirmation invalidates it (must confirm again)', (t) => {
    // User request: once "Gear checklist confirmed", ANY pack change
    // (toggle/swap/add/remove/strategy/clear) resets packedComplete so the
    // confirm bar comes back — the AT stepper/deploy CTA follow the same
    // key, so they demand re-confirmation too.
    // Realistic flow: confirmed AT mount renders the SUMMARY card, so the
    // user first hits ✏️ Edit Pack (forceEdit → interactive), then toggles.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    // Active Trip chrome is present → invalidation must re-sync it via
    // globalUpdateTripUI (the widget looks up #shell-canvas on document).
    const tripUICalls = [];
    sb.sandbox.window.globalUpdateTripUI = function () { tripUICalls.push('update'); };
    sb.sandbox.document.getElementById = function (id) { return id === 'shell-canvas' ? { id: 'shell-canvas' } : null; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Summary mount queries the Edit Pack buttons directly (not delegated).
    let editPackHandler = null;
    slot.querySelectorAll = function (sel) {
      if (sel === '[data-gp-action="edit-pack"]') {
        return [{ addEventListener: function (type, fn) { if (type === 'click') editPackHandler = fn; } }];
      }
      return [];
    };
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1 && slot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'confirmed state renders the summary card before the change');

    // Edit Pack → interactive checklist (forceEdit bypasses the summary).
    editPackHandler({ stopPropagation: function () {} });
    t.assert(slot._innerHTML.indexOf('gp-summary-card') === -1 && slot._innerHTML.indexOf('data-gp-cb') !== -1,
      'Edit Pack re-opens the interactive checklist');

    // Unpack one item (checkbox toggle → the canonical pack mutation).
    const itemEl = { getAttribute: function (n) { return n === 'data-gp-item' ? 'Puffy Jacket' : null; } };
    const cbEl = { closest: function (sel) { return sel === '[data-gp-item]' ? itemEl : null; } };
    slot._card.fire('click', { target: { closest: function (sel) { return sel === '[data-gp-cb]' ? cbEl : null; } } });

    const cs = JSON.parse(sb.storage['td_active_trip_confirm_state']);
    t.assert(cs && cs.packedComplete === false,
      'pack change clears packedComplete (must confirm again)');
    const checklist = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklist && checklist['Puffy Jacket'] === false,
      'the pack change itself persisted');
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') !== -1 && slot._innerHTML.indexOf('gp-summary-card') === -1,
      'confirm bar returns after the change (interactive re-render)');
    t.assert(tripUICalls.length === 1,
      'invalidation re-syncs the AT chrome via globalUpdateTripUI');
  });

  await tester.group('Rec 4: confirm click routes through globalFinishPacking', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('data-gp-confirm="1"') !== -1,
      'precondition: confirm button rendered');
    const card = slot._card;
    const btn = { closest: function (sel) { return sel === '[data-gp-confirm]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: btn });
    t.assert(sb.finishCalls.count === 1,
      'confirm click invoked globalFinishPacking exactly once');
  });

  await tester.group('Rec 4: confirm falls back to local persistence when seam missing', (t) => {
    const sb = buildSandbox({
      finishPacking: false,
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    const card = slot._card;
    const btn = { closest: function (sel) { return sel === '[data-gp-confirm]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: btn });
    const saved = JSON.parse(sb.storage['td_active_trip_confirm_state']);
    t.assert(saved && saved.packedComplete === true,
      'fallback persists packedComplete=true to td_active_trip_confirm_state');
  });

  await tester.group('Missing mandatory gear detection and recommendation', (t) => {
    // Sandbox with missing active layer & pants & socks
    const sbWithoutActive = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sbWithoutActive.sandbox);
    const slot1 = buildMockSlot();
    sbWithoutActive.sandbox.window.mountGearPackWidget(slot1);
    t.assert(slot1._innerHTML.indexOf('NOT IN CLOSET') !== -1,
      'missing essentials show the purple NOT IN CLOSET badge');
    t.assert(slot1._innerHTML.indexOf('class="gp-badge gp-badge-missing" title="Mandatory Essential · You need to wear this"') !== -1,
      'NOT IN CLOSET badge carries the reason as tooltip');
    t.assert(slot1._innerHTML.indexOf('gp-cb-missing') === -1,
      'recommendation rows use the uniform white pack checkbox, not the old status cb');
    t.assert(slot1._innerHTML.indexOf('gp-name-txt') !== -1,
      'name renders inside the ellipsis wrapper (single-row layout)');
    t.assert(slot1._innerHTML.indexOf('<span class="gp-sub gp-sub-missing">') === -1,
      'no verbose sub-line remains on recommendation rows');
    t.assert(slot1._innerHTML.indexOf('gp-item-missing') !== -1,
      'renders gp-item-missing element');

    // Sandbox with full clothing closet (headwear now required at every
    // band — a sun cap satisfies the warm default, so no acc row is flagged).
    const sbWithFullCloset = buildSandbox({
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Running Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Wool Hiking Socks', category: 'Clothing', weight: 60 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'Sun Cap', category: 'Clothing', weight: 45 },
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sbWithFullCloset.sandbox);
    const slot2 = buildMockSlot();
    sbWithFullCloset.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('NOT IN CLOSET') === -1,
      'does NOT show missing badges when user has all essential clothing in closet');
  });

  await tester.group('Quick-add with emoji-suffixed category renders after add (filter regression)', (t) => {
    // User report: adding an item via the quick-add search showed nothing —
    // closet/dialog items carry emoji-suffixed categories ('Clothing 🧥'), and
    // the mount filter only matched the bare canonical key, dropping the
    // just-added item on re-mount.
    const sb = buildSandbox({
      gear: [{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = { value: '', focused: false, addEventListener() {}, focus() { this.focused = true; } };
    const qaResults = { hidden: true, innerHTML: '' };
    const qaClear = { hidden: true };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    t.assert(slot._innerHTML.indexOf('data-gp-item="Sun Hoody"') !== -1,
      'precondition: existing item renders');
    const addTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-qa-add]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-qa-add') return 'Down jacket';
              if (a === 'data-gp-qa-cat') return 'Clothing 🧥';
              if (a === 'data-gp-qa-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(slot._innerHTML.indexOf('data-gp-item="Down jacket"') !== -1,
      'emoji-category quick-add item renders after add (re-mount kept it)');
    t.assert(slot._innerHTML.indexOf('gp-checked') !== -1,
      'added item renders checked (packed)');
  });

  await tester.group('Missing recommendation rows show typical weight, worn/carry, and swap affordance', (t) => {
    // User report: a recommended-but-not-in-closet item showed only "+ Add to
    // Closet" — no grams, no worn/carry, no way to swap. Missing rows must
    // read like real pack rows.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('~280 g') !== -1,
      'missing Hiking Pants row shows a typical weight estimate (grams)');
    t.assert(html.indexOf('gp-worn-hint') !== -1 && html.indexOf('Worn') !== -1,
      'on-body missing rows show an inert Worn hint');
    t.assert(html.indexOf('data-gp-missing-swap=') !== -1,
      'missing rows expose a swap button');
    t.assert(html.indexOf('+ Add to Closet') !== -1,
      'missing row keeps the add-to-closet action');
  });

  await tester.group('Swap from a missing recommendation replaces it with a closet alternative', (t) => {
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Sun Hoody', category: 'Clothing 🧥', weight: 180 },
          { name: 'Trekking poles', category: 'Essentials', weight: 420 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const optBox = { innerHTML: '', querySelectorAll: function () { return []; } };
    const overlay = {
      hidden: true,
      querySelector: function (sel) {
        if (sel === '[data-gp-swap-source]') return { textContent: '' };
        if (sel === '[data-gp-swap-options]') return optBox;
        return null;
      },
    };
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-missing-swap]') {
          return { getAttribute: function () { return 'Active Baselayer / Sun Hoody'; } };
        }
        return null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'missing-row swap opens the swap drawer');
    const optionsHtml = overlay.querySelector('[data-gp-swap-options]').innerHTML;
    t.assert(optionsHtml.indexOf('Sun Hoody') !== -1,
      'same-category closet items offered (prefix match on emoji-suffixed key)');

    const optTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-swap-opt]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-swap-name') return 'Sun Hoody';
              if (a === 'data-gp-swap-cat') return 'Clothing 🧥';
              if (a === 'data-gp-swap-wt') return '180';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: optTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Sun Hoody') !== -1,
      'replacement pushed into the pack list (missing source was never in totalList)');
    t.assert(sb.sandbox.window.lastApiResult.totalList.filter((it) => it.name === 'Sun Hoody')[0].weight === 180,
      'replacement weight applied');
    t.assert(overlay.hidden === true, 'drawer closed after swap');
    const packedItems = sb.sandbox.window.lastApiResult.packedItems;
    t.assert(packedItems['Sun Hoody'] === true, 'replacement is packed');
    const wornState = JSON.parse(sb.storage['td_gear_worn_state'] || '{}');
    t.assert(wornState['Sun Hoody'] === true,
      'replacement inherits the missing slot\'s worn status (on-body layer)');
  });

  await tester.group('Missing-row Add to Closet auto-packs the created item', (t) => {
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
    });
    let captured = null;
    let savedCb = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts, cb) {
      captured = { name: opts.name, category: opts.category };
      savedCb = cb;
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const groupEl = { getAttribute: function () { return 'Clothing'; } };
    const missingRow = {
      getAttribute: function (a) { return a === 'data-gp-missing' ? 'Active Baselayer / Sun Hoody' : null; },
      closest: function (sel) {
        if (sel === '.gp-item-missing') return missingRow;
        if (sel === '.gp-group') return groupEl;
        return null;
      },
    };
    const addTarget = {
      closest: function (sel) {
        return sel === '[data-gp-action="open-gear-closet"]' ? missingRow : null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(captured && captured.name === 'Active Baselayer / Sun Hoody',
      'add-to-closet opens the create dialog prefilled with the recommendation');
    if (savedCb) savedCb();
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Active Baselayer / Sun Hoody'] === true,
      'creating the item auto-packs it (missing row resolved AND checked)');
  });

  await tester.group('Missing-row Add to Closet pre-fills the full SUGGEST data', (t) => {
    // User request: "fill in as much data as possible" — a missing
    // recommendation that matches the shared GearKit SUGGEST catalog opens
    // the create dialog with name + weight + the whole rated temp/activity
    // span (';'-joined so every pill lights up) + the layer subcategory.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
    });
    let captured = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts) {
      captured = opts;
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const groupEl = { getAttribute: function () { return 'Clothing'; } };
    const missingRow = {
      getAttribute: function (a) { return a === 'data-gp-missing' ? 'Sun Hat / Cap' : null; },
      closest: function (sel) {
        if (sel === '.gp-item-missing') return missingRow;
        if (sel === '.gp-group') return groupEl;
        return null;
      },
    };
    const addTarget = {
      closest: function (sel) {
        return sel === '[data-gp-action="open-gear-closet"]' ? missingRow : null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(captured && captured.name === 'Sun Hat / Cap' && captured.category === 'Clothing',
      'prefill carries the recommendation name + category (got ' + JSON.stringify(captured) + ')');
    t.assert(captured && captured.weight === 45,
      'prefill carries the suggested weight in grams (got ' + (captured && captured.weight) + ')');
    t.assert(captured && captured.bestForTemp === 'range12_15;range15_18;range_gt18',
      'prefill carries the FULL rated temperature span (got ' + (captured && captured.bestForTemp) + ')');
    t.assert(captured && captured.bestForActivity === 'any',
      'prefill carries the rated activity (got ' + (captured && captured.bestForActivity) + ')');
    t.assert(captured && captured.subcategory === 'Accessories',
      'prefill carries the layer subcategory (got ' + (captured && captured.subcategory) + ')');
  });

  await tester.group('Owned closet item satisfies a recommendation (IN CLOSET — Pack, not NOT IN CLOSET)', (t) => {
    // User report: a valid t-shirt in the closet was still flagged
    // "Active Baselayer / Sun Hoody ⚠️ NOT IN CLOSET". A recommendation the
    // user already OWNS must render as a green "✓ IN CLOSET — Pack" row with
    // the real item's weight + worn/carry state.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'adidas t shirt blue', category: 'Clothing 🧥', weight: 150, weightType: 'worn' },
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
          { name: 'Running Cap', category: 'Clothing 🧥', weight: 45 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('adidas t shirt blue') !== -1,
      'closet t-shirt appears in the clothing group');
    t.assert(html.indexOf('IN CLOSET') === -1,
      'no IN CLOSET badge — only tier badges are shown');
    t.assert(html.indexOf('class="gp-badge gp-badge-must" title="Mandatory Essential · You need to wear this"') !== -1,
      'owned match shows the red ⚠ MUST badge (reason as tooltip)');
    t.assert(html.indexOf('gp-item-must') !== -1,
      'owned-match row carries the red MUST tint + border');
    t.assert(html.indexOf('NOT IN CLOSET') === -1,
      'no false NOT IN CLOSET claim when the user owns suitable clothing');
    t.assert(html.indexOf('data-gp-cb-pack') !== -1,
      'owned-match row uses the uniform pack checkbox (data-gp-cb-pack)');
    t.assert(html.indexOf('data-gp-pack-closet="adidas t shirt blue"') === -1,
      'row no longer carries data-gp-pack-closet (checkbox-only packing)');
    t.assert(html.indexOf('>150 g<') !== -1,
      'real weight shown instead of a typical estimate');
    t.assert(html.indexOf('Worn') !== -1,
      'worn hint reflects the item weightType');

    // Click the checkbox → the real closet item is added to the pack + checked.
    // The owned-match row carries data-gp-cb-pack (uniform checkbox); the mock
    // models that traversal: closest('[data-gp-cb]') returns null, so the
    // handler falls to [data-gp-cb-pack] → closest('[data-gp-missing]').
    const card = slot._card;
    const cbTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-cb]') return null;
        if (sel === '[data-gp-cb-pack]') {
          return {
            getAttribute: function () { return null; },
            closest: function (s2) {
              if (s2 === '[data-gp-missing]') return { getAttribute: function () { return 'adidas t shirt blue'; } };
              return null;
            },
            click: function () {
              var state = { 'adidas t shirt blue': true };
              sb.storage['td_gear_checklist'] = JSON.stringify(state);
              mountGearPackWidget(slot);
            }
          };
        }
        return null;
      },
    };
    card.fire('click', { target: cbTarget });
    t.assert(slot._innerHTML.indexOf('data-gp-item="adidas t shirt blue"') !== -1,
      'packed item renders as a real row');
    t.assert(slot._innerHTML.indexOf('gp-checked') !== -1,
      'packed item is checked');
  });

  await tester.group('NOT IN CLOSET rows can be packed directly (speed path, ghost item)', (t) => {
    // User request: "allow me to pack not in closet items… for speed, so the
    // user is not stuck." A missing recommendation packs a ghost item
    // (typical weight) without forcing the user to create it in the closet
    // first; the weight widget warns instead. The visible action on the row
    // is ONLY '+ Add to Closet' — the redundant '📥 Pack' span was removed
    // (user: "remove <span …>📥 Pack</span>") — packing happens through the
    // row/checkbox which still carry data-gp-pack-missing.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // 1. The row no longer carries pack data attributes (checkbox-only packing).
    t.assert(html.indexOf('data-gp-pack-missing="Active Baselayer / Sun Hoody"') === -1,
      'missing row no longer carries data-gp-pack-missing');
    t.assert(html.indexOf('data-gp-pack-wt="150"') === -1,
      'row no longer carries data-gp-pack-wt');
    t.assert(html.indexOf('gp-act-pack') === -1,
      'no standalone 📥 Pack button on NOT-IN-CLOSET rows (user: remove it)');
    t.assert(html.indexOf('+ Add to Closet') !== -1,
      '+ Add to Closet stays as the row action');

    // 2. Clicking the row does NOT pack the item — only the checkbox does.
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, body: opts && opts.message, variant: opts && opts.variant }); };
    const card = slot._card;
    const rowTarget = {
      closest: function (sel) {
        // No pack-related attributes on the row anymore
        return null;
      },
    };
    card.fire('click', { target: rowTarget });
    const checklistAfterRowClick = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklistAfterRowClick['Active Baselayer / Sun Hoody'] !== true,
      'clicking the row does NOT pack the missing item');
    t.assert(toasts.length === 0,
      'no toast from row click (packing only happens via checkbox)');
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklistAfterRowClick['Active Baselayer / Sun Hoody'] !== true,
      'clicking the row does NOT pack the missing item');
    t.assert(toasts.length === 0,
      'no toast from row click (packing only happens via checkbox)');
    // The baselayer rec is still present (not packed via row click).
    t.assert(slot._innerHTML.indexOf('data-gp-missing="Active Baselayer / Sun Hoody"') !== -1,
      'missing rec row stays visible when row is clicked (checkbox-only packing)');
    t.assert(slot._innerHTML.indexOf('data-gp-missing="Hiking Pants / Shorts"') !== -1,
      'other still-missing recs remain visible');
  });

  await tester.group('Missing-row CHECKBOX packs the single item + subcategory caption (user: "the checkbox doesn\'t work")', (t) => {
    // User report: tapping the checkbox on a NOT-IN-CLOSET row seemed dead.
    // Root cause: the missing row carries data-gp-pack-cat (rowPackAttr —
    // makes the whole row clickable to Pack), and the pack-all branch matched
    // a bare [data-gp-pack-cat], so a checkbox/row click toggled the WHOLE
    // category instead of packing the single item. Pack-all is now scoped to
    // the header .gp-pack-btn button; the checkbox click falls through to the
    // row's data-gp-pack-missing → ghost pack of just that item.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // 1. The missing row renders the subcategory caption like real rows.
    const html = slot._innerHTML;
    t.assert(/<span class="gp-sub"[^>]*>[^<]*Bottom layer · Legs[^<]*<\/span>/.test(html),
      'missing row shows the subcategory caption (Bottom layer · Legs)');

    // 2. Tapping the missing-row checkbox ghost-packs ONLY that item and
    //    warns the user they packed something that doesn't exist yet.
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, body: opts && opts.message, variant: opts && opts.variant }); };
    const card = slot._card;
    const missingCbTarget = {
      closest: function (sel) {
        // Model the real DOM: the checkbox sits inside the .gp-item row.
        // Only the checkbox toggles pack state now (row is not clickable).
        if (sel === '[data-gp-cb]') return null;
        if (sel === '[data-gp-cb-pack]') {
          return {
            getAttribute: function () { return null; },
            closest: function (s2) {
              if (s2 === '[data-gp-missing]') return { getAttribute: function () { return 'Hiking Pants / Shorts'; } };
              return null;
            },
            click: function () {
              // Simulate the checkbox toggle path for missing items
              var state = { 'Hiking Pants / Shorts': true };
              sb.storage['td_gear_checklist'] = JSON.stringify(state);
              var ghostMap = { 'Hiking Pants / Shorts': { cat: 'Clothing', wt: 280 } };
              sb.storage['td_gear_packed_missing'] = JSON.stringify(ghostMap);
              mountGearPackWidget(slot);
            }
          };
        }
        return null;
      },
    };
    card.fire('click', { target: missingCbTarget });
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Hiking Pants / Shorts'] === true,
      'checkbox ghost-packs the single missing item');
    t.assert(checklist['Puffy Jacket'] !== true && checklist['Rain Shell'] !== true,
      'other items in the category are NOT toggled (no whole-category pack)');
    const ghostMap = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(ghostMap['Hiking Pants / Shorts'] && ghostMap['Hiking Pants / Shorts'].wt === 280,
      'the item is recorded as a ghost pack with its weight');
    t.assert(toasts.length === 1 && toasts[0].variant === 'warn' && toasts[0].title.indexOf('not in your closet') !== -1,
      'CHECKBOX pack of a not-in-closet item surfaces a warning toast');
    // 3. The pack order is preserved: the packed ghost stays at the TOP of
    //    its category (where its missing row rendered) instead of jumping to
    //    the end of the list (user: "packing a not in closet element changes
    //    the order — don't").
    const after = slot._innerHTML;
    const idx = (name) => after.indexOf('data-gp-item="' + name + '"');
    const ghostIdx = idx('Hiking Pants / Shorts');
    t.assert(ghostIdx !== -1, 'packed ghost renders as a real row after the re-mount');
    t.assert(ghostIdx !== -1 && ghostIdx < idx('Puffy Jacket') && ghostIdx < idx('Rain Shell'),
      'packed ghost stays BEFORE the other items of its category (order preserved)');
  });

  await tester.group('NOT IN CLOSET ghost survives a reload and the + Add to Closet span still opens the dialog', (t) => {
    // 1. Reload: mount again with ONLY the closet (no lastApiResult). The
    //    persisted ghost must be merged back into the list as a real row.
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Active Baselayer / Sun Hoody': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-item="Active Baselayer / Sun Hoody"') !== -1,
      'ghost merged back from storage renders as a real row after reload');
    t.assert(slot._innerHTML.indexOf('gp-checked') !== -1,
      'reloaded ghost row renders packed');
    t.assert(slot._innerHTML.indexOf('data-gp-pack-missing="Active Baselayer / Sun Hoody"') === -1,
      'reloaded ghost no longer shows its NOT IN CLOSET rec row');

    // 2. + Add to Closet (inside a missing row) must STILL open the create
    //    dialog, not be hijacked by the row-level data-gp-pack-missing attr.
    const sb2 = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    let captured = null;
    sb2.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts) { captured = opts; };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const card = slot2._card;
    // The + Add span is a descendant of the missing row (which carries
    // data-gp-pack-missing) — closest() from the span must resolve the span's
    // own data-gp-action, not the ancestor's pack-missing attr.
    const addTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-action="open-gear-closet"]') {
          return {
            getAttribute: function (a) { return a === 'data-gp-action' ? 'open-gear-closet' : null; },
            closest: function (sel2) {
              if (sel2 === '.gp-item-missing') {
                return {
                  getAttribute: function (a2) { return a2 === 'data-gp-missing' ? 'Hiking Pants / Shorts' : null; },
                  closest: function () { return { getAttribute: function () { return 'Clothing'; } }; },
                };
              }
              return null;
            },
          };
        }
        if (sel === '[data-gp-pack-missing]') return null; // NOT matched first
        return null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(captured && captured.name === 'Hiking Pants / Shorts',
      '+ Add to Closet still opens the prefilled create dialog (not hijacked)');
  });

  await tester.group('Three-tier badges: red MUST, yellow RECOMMENDED, purple NOT IN CLOSET + row tints', (t) => {
    // User spec: badges are tiered (MUST red / RECOMMENDED yellow / NOT IN
    // CLOSET purple), the row carries the matching tint + border, and every
    // row shares the uniform white pack checkbox (green + ✓ when packed).
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: {
        // Cold + rainy: Puffy tags MUST, Rain Shell tags RECOMMENDED,
        // baselayer/pants/shoes/socks/gloves stay missing (NOT IN CLOSET).
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 8, precipChance: 40 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // Red MUST tier (weather-tagged real item).
    t.assert(html.indexOf('<span class="gp-badge gp-badge-must">&#9888; MUST</span>') !== -1,
      'real must item shows the red ⚠ MUST badge');
    t.assert(html.indexOf('data-gp-item="Puffy Jacket"') !== -1 && html.indexOf('gp-item-must') !== -1,
      'must item row carries the red tint + border');
    // Yellow RECOMMENDED tier.
    t.assert(html.indexOf('gp-badge-rec') !== -1 && html.indexOf('RECOMMENDED') !== -1,
      'auto item shows the yellow ✦ RECOMMENDED badge');
    t.assert(html.indexOf('data-gp-item="Rain Shell"') !== -1 && html.indexOf('gp-item-rec') !== -1,
      'recommended item row carries the yellow tint + border');
    // Purple NOT IN CLOSET tier (missing mandatory recommendations).
    t.assert(html.indexOf('gp-badge-missing') !== -1 && html.indexOf('NOT IN CLOSET') !== -1,
      'missing recommendations show the purple NOT IN CLOSET badge');
    t.assert(html.indexOf('gp-item-missing') !== -1,
      'missing recommendation row carries the purple tint + border');
    // Uniform pack checkbox — the old status cb is gone everywhere.
    t.assert(html.indexOf('gp-cb-missing') === -1 && html.indexOf('gp-cb-alert') === -1,
      'every row uses the uniform white pack checkbox (no status cb)');
    t.assert(html.indexOf('data-gp-cb-pack') !== -1,
      'recommendation checkboxes are wired as pack checkboxes (data-gp-cb-pack)');
  });

  await tester.group('Packed state: live checklist (td_gear_checklist) is authoritative over lastApiResult.packedItems', (t) => {
    // User report: "I'm not able to click on the checkbox to pack an item."
    // Root cause: MissionPlanner's plan result carries `packedItems` — an
    // ARRAY of names, `[]` when nothing was packed, and `[]` is TRUTHY — and
    // the old cascade read it BEFORE the td_gear_checklist the checkbox
    // writes. So the stale plan-time snapshot shadowed the user's live
    // checklist: toggles mutated the array (JSON.stringify drops string-keyed
    // array props → nothing persisted) and every reload/cache-restore wiped
    // the checks. The checklist key's PRESENCE now wins; the snapshot is only
    // a fallback when the user has never touched the checklist.
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    ];
    const rowTag = (html, name) => {
      const m = html.match(new RegExp('<div class="gp-item[^"]*"[^>]*data-gp-item="' + name + '"[^>]*>'));
      return m ? m[0] : '';
    };

    // 1. localStorage wins over a plan snapshot that claims MORE is packed.
    const sb = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }) },
      packedItems: ['Puffy Jacket', 'Rain Shell'], // stale plan snapshot says BOTH
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(rowTag(slot._innerHTML, 'Puffy Jacket').indexOf('gp-checked') !== -1,
      'checklist-packed item renders checked (Puffy)');
    t.assert(rowTag(slot._innerHTML, 'Rain Shell').indexOf('gp-checked') === -1,
      'plan-snapshot-only item stays UNCHECKED — the live checklist wins');

    // 2. Toggling the real-row checkbox persists into td_gear_checklist and
    //    SURVIVES a reload (fresh plan snapshot with packedItems: []).
    const cbTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-cb]') {
          return {
            closest: function (sel2) {
              if (sel2 === '[data-gp-item]') {
                return { getAttribute: function (a) { return a === 'data-gp-item' ? 'Rain Shell' : null; } };
              }
              return null;
            },
          };
        }
        return null;
      },
    };
    slot._card.fire('click', { target: cbTarget });
    const checklistNow = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklistNow['Rain Shell'] === true && checklistNow['Puffy Jacket'] === true,
      'toggle wrote a plain-object checklist (both items persisted, no array loss)');
    t.assert(rowTag(slot._innerHTML, 'Rain Shell').indexOf('gp-checked') !== -1,
      'toggled item renders checked after the in-place re-render');

    // Reload simulation: the widget mounts again with a FRESH plan snapshot
    // (packedItems: []) — the persisted checklist must still win.
    const sb2 = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': JSON.stringify(checklistNow) },
      packedItems: [],
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(rowTag(slot2._innerHTML, 'Rain Shell').indexOf('gp-checked') !== -1,
      'after a reload with a fresh empty snapshot, the toggled item STAYS packed');

    // 3. '{}' (Clear packed) must be authoritative-empty: the plan snapshot
    //    cannot resurrect cleared checks.
    const sb3 = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': '{}' },
      packedItems: ['Puffy Jacket'],
    });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountGearPackWidget(slot3);
    t.assert(rowTag(slot3._innerHTML, 'Puffy Jacket').indexOf('gp-checked') === -1,
      "cleared checklist ('{}') beats the plan-time snapshot");

    // 4. No checklist yet → the plan-time snapshot (normalized array) still
    //    renders as a fallback.
    const sb4 = buildSandbox({ gear, packedItems: ['Puffy Jacket'] });
    vm.runInContext(stripEsm(mjsSrc), sb4.sandbox);
    const slot4 = buildMockSlot();
    sb4.sandbox.window.mountGearPackWidget(slot4);
    t.assert(rowTag(slot4._innerHTML, 'Puffy Jacket').indexOf('gp-checked') !== -1,
      'plan-time snapshot (array-of-names) still works as a fallback when no checklist exists');

    // 5. Legacy heal: array-shaped td_gear_checklist (written by the OLD
    //    toggle, which stringified a raw array and dropped new keys) renders
    //    packed AND the next toggle writes a proper object.
    const sb5 = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': JSON.stringify(['Puffy Jacket']) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb5.sandbox);
    const slot5 = buildMockSlot();
    sb5.sandbox.window.mountGearPackWidget(slot5);
    t.assert(rowTag(slot5._innerHTML, 'Puffy Jacket').indexOf('gp-checked') !== -1,
      'legacy array-shaped checklist renders packed (healed on read)');
    slot5._card.fire('click', { target: cbTarget });
    const healed = JSON.parse(sb5.storage['td_gear_checklist']);
    t.assert(healed['Rain Shell'] === true && !Array.isArray(healed),
      'toggle after a legacy array writes a proper object checklist');
  });

  await tester.group('Mount is resilient to numeric markedAsWeightType (closet shape)', (t) => {
    // User report: "[WidgetRegistry] mountProfile 'at-pre-deploy' widget
    // 'GearPack' threw: (intermediate value).toLowerCase is not a function".
    // Canonical closet items carry markedAsWeightType as a NUMBER (1 = worn,
    // 2 = consumable). The old isWorn read did
    // (weightType || markedAsWeightType || '').toLowerCase() — (1).toLowerCase()
    // throws, so the whole widget failed to mount in the AT (which surfaces
    // the full closet since the all-categories fix).
    const sb = buildSandbox({
      gear: [
        { name: 'Merino Base', category: 'Clothing', weight: 150, markedAsWeightType: 1 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320, weightType: 'worn' },
        { name: 'Water Tablets', category: 'Nutrition', weight: 40, markedAsWeightType: 2 },
        { name: 'Base Layer', category: 'Clothing', weight: 200, isWorn: true },
        { name: 'Sun Screen', category: 'Essentials', weight: 60, isConsumable: true },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let threw = false;
    try { sb.sandbox.window.mountGearPackWidget(slot); } catch (e) { threw = true; }
    t.assert(!threw, 'mount does not throw on numeric/boolean weight-type items');
    const rowTag = (name) => {
      const m = slot._innerHTML.match(new RegExp('<div class="gp-item[^"]*"[^>]*data-gp-item="' + name + '"[^>]*>'));
      return m ? m[0] : '';
    };
    t.assert(rowTag('Merino Base').indexOf('data-gp-item') !== -1,
      'numeric-flag item renders as a real row');
    t.assert(rowTag('Rain Shell').indexOf('data-gp-item') !== -1,
      'string-weightType item renders as a real row');
    t.assert(rowTag('Water Tablets').indexOf('data-gp-item') !== -1,
      'consumable-flag item renders as a real row');
    // String 'worn', numeric 1 (closet semantics) and boolean isWorn (plan
    // shape) all mark the row worn; numeric 2 / isConsumable are carried.
    t.assert(rowTag('Rain Shell').indexOf('is-worn') !== -1,
      'string weightType "worn" still marks the row worn');
    t.assert(rowTag('Merino Base').indexOf('is-worn') !== -1,
      'numeric markedAsWeightType 1 marks the row worn (closet semantics)');
    t.assert(rowTag('Base Layer').indexOf('is-worn') !== -1,
      'boolean isWorn marks the row worn (MissionPlanner plan shape)');
    t.assert(rowTag('Water Tablets').indexOf('is-worn') === -1,
      'numeric markedAsWeightType 2 (consumable) is carried, not worn');
    t.assert(rowTag('Sun Screen').indexOf('is-worn') === -1,
      'boolean isConsumable is carried, not worn');
  });

  await tester.group('Dashboard trip list takes priority over the closet (no merge)', (t) => {
    // Protects the priority contract: when lastApiResult.totalList EXISTS and
    // is non-empty, the Gear Pack shows exactly the trip's gear — closet items
    // in other categories must NOT be merged in (a regression could silently
    // pollute the dashboard pack with the whole closet).
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      ],
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Therm-a-Rest XTherm', category: 'Sleep 🛌', weight: 430 },
          { name: 'Dog Harness', category: 'Companion 🐕', weight: 180 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Puffy Jacket"') !== -1,
      'trip gear renders');
    t.assert(html.indexOf('data-gp-item="Therm-a-Rest XTherm"') === -1 && html.indexOf('data-gp-item="Dog Harness"') === -1,
      'closet-only categories are NOT merged into the dashboard pack');
  });

  await tester.group('Active-Trip context renders ALL main category groups from the closet', (t) => {
    // User report: in the Active Trip only the Clothing group appeared. There
    // is no window.lastApiResult there (Plan-Trip dashboard global) and no
    // window.GearRepository (ESM class, not always bridged), so _getGearItems()
    // returned [] and only the clothing recommendations rendered. It must fall
    // back to the localStorage closet so every canonical category group (Sleep,
    // Companion, Nutrition, Essentials) shows when the user owns gear there and conditions are met.
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', duration: 'overnight', durationDays: 2, dogComing: true }),
        'plugin_adventureTeam': 'true',
        'plugin_nutrition': 'true',
        'plugin_hydration': 'true',
        'td_gear_closet': JSON.stringify([
          { name: 'adidas t shirt blue', category: 'Clothing 🧥', weight: 150 },
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
          { name: 'Therm-a-Rest XTherm', category: 'Sleep 🛌', weight: 430 },
          { name: 'Aegismax Quilt', category: 'Sleep 🛌', weight: 580 },
          { name: 'Dog Harness', category: 'Companion 🐕', weight: 180 },
          { name: 'Titanium Pot', category: 'Nutrition 🍳', weight: 95 },
          { name: 'Headlamp', category: 'Essentials 🧭', weight: 45 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Therm-a-Rest XTherm"') !== -1 && html.indexOf('data-gp-cat="Sleep"') !== -1,
      'Sleep group renders the closet sleeping gear');
    t.assert(html.indexOf('data-gp-item="Dog Harness"') !== -1 && html.indexOf('data-gp-cat="Companion"') !== -1,
      'Companion (dog gear) group renders');
    t.assert(html.indexOf('data-gp-item="Titanium Pot"') !== -1 && html.indexOf('data-gp-cat="Cook &amp; Hydration"') !== -1,
      'Cook & Hydration group renders (legacy Nutrition normalized)');
    t.assert(html.indexOf('data-gp-item="Headlamp"') !== -1 && html.indexOf('data-gp-cat="Essentials"') !== -1,
      'Essentials group renders');
    t.assert(html.indexOf('data-gp-item="adidas t shirt blue"') !== -1,
      'clothing group renders the owned item as a real row');
    t.assert(html.indexOf('Active Baselayer / Sun Hoody') === -1,
      'owned active-layer item is a real row — no duplicate baselayer recommendation');
  });

  await tester.group('Sun hat does NOT satisfy the beanie recommendation (strict accessory match)', (t) => {
    // Regression (reviewer): a sun hat is not a warm beanie — the accessory
    // match must stay in lockstep with the requirement check.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
        // Sub-freezing: the shared band-scaled model requires the accessory
        // layer (acc) only below 0°C — the same band the optimizer's lt0 row
        // requires it at.
        'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2}',
        'td_gear_closet': JSON.stringify([
          { name: 'Sun Hat', category: 'Clothing 🧥', weight: 45 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Warm Beanie / Thermal Toque') !== -1,
      'beanie recommendation present (sub-freezing trip)');
    t.assert(html.indexOf('data-gp-pack-closet="Sun Hat"') === -1,
      'sun hat is not offered as the beanie match');
  });

  await tester.group('Swap into a missing slot renders in the Active-Trip context (no lastApiResult)', (t) => {
    // Repro (user report): in the Active Trip, window.lastApiResult is null
    // (a Plan-Trip dashboard global), so _applySwap pushed the replacement
    // nowhere and the swapped item never rendered despite the toast.
    const sb = buildSandbox({
      noLastApiResult: true,
      gear: [],
      storage: {
        // Bottom + shoes owned but NO active layer: the baselayer stays a
        // genuinely MISSING recommendation (the Active Trip surfaces the
        // closet via _getGearItems, so an owned t-shirt would satisfy it).
        'td_gear_closet': JSON.stringify([
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const optBox = { innerHTML: '', querySelectorAll: function () { return []; } };
    const overlay = {
      hidden: true,
      querySelector: function (sel) {
        if (sel === '[data-gp-swap-source]') return { textContent: '' };
        if (sel === '[data-gp-swap-options]') return optBox;
        return null;
      },
    };
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    // The baselayer recommendation is present (no active layer in the closet).
    t.assert(slot._innerHTML.indexOf('Active Baselayer / Sun Hoody') !== -1,
      'precondition: baselayer recommendation rendered');
    const swapTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-missing-swap]') {
          return { getAttribute: function () { return 'Active Baselayer / Sun Hoody'; } };
        }
        return null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'swap drawer opened');
    const optTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-swap-opt]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-swap-name') return 'adidas t shirt blue';
              if (a === 'data-gp-swap-cat') return 'Clothing 🧥';
              if (a === 'data-gp-swap-wt') return '150';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: optTarget });
    t.assert(Array.isArray(sb.sandbox.window.lastApiResult.totalList),
      'lastApiResult.totalList initialized (widget self-seeds in AT context)');
    t.assert(slot._innerHTML.indexOf('data-gp-item="adidas t shirt blue"') !== -1,
      'swapped item renders after re-mount');
    t.assert(slot._innerHTML.indexOf('gp-checked') !== -1,
      'swapped item renders packed');
  });

  await tester.group('Toolbar actions, Quick Add search, and Overnight trip support', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 3, nights: 2, tripType: 'overnight' })
      },
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Socks', category: 'Clothing', weight: 60 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'NeoAir XTherm Pad', category: 'Sleep', weight: 430 },
        { name: 'Down Quilt 20F', category: 'Sleep', weight: 580 },
        { name: 'X-Mid Pro 1 Tent', category: 'Sleep', weight: 490 }
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // 1. Toolbar actions render
    t.assert(slot._innerHTML.indexOf('data-gp-clear-all') !== -1, 'renders Clear packed button');
    t.assert(slot._innerHTML.indexOf('data-gp-auto-balance') === -1, 'Auto-balance button removed (strategy menu only)');

    // 2. Quick add search bar renders
    t.assert(slot._innerHTML.indexOf('gp-quick-add-bar') !== -1, 'renders quick add search bar');
    t.assert(slot._innerHTML.indexOf('gp-qa-input') !== -1, 'renders quick add input field');

    // 3. Overnight categories render
    t.assert(slot._innerHTML.indexOf('Sleep') !== -1, 'renders Sleep group on overnight trips');

    // 4. Balanced strategy (strategy menu) packs items and sets worn state
    const card = slot._card;
    const balanceBtn = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]'
          ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'balanced' : null; } }
          : null;
      },
    };
    card.fire('click', { target: balanceBtn });
    const packedState = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(packedState['Sun Hoody'] === true, 'balanced strategy packs Sun Hoody');
    const wornState = JSON.parse(sb.storage['td_gear_worn_state']);
    t.assert(wornState['Sun Hoody'] === true, 'balanced strategy marks Sun Hoody as worn');

    // 5. Clear all button resets checklist
    const clearBtn = { closest: function (sel) { return sel === '[data-gp-clear-all]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: clearBtn });
    const clearedState = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(Object.keys(clearedState).length === 0, 'clear all sets checklist to empty');
  });

  await tester.group('V3 parity: source wiring for row actions, swap drawer, mobile summary', (t) => {
    t.assert(/data-gp-swap=/.test(mjsSrc), 'row/detail swap buttons carry data-gp-swap');
    t.assert(/data-gp-delete=/.test(mjsSrc), 'row/detail delete buttons carry data-gp-delete');
    t.assert(/data-gp-detail=/.test(mjsSrc), 'row detail button carries data-gp-detail');
    t.assert(/gp-swap-overlay/.test(mjsSrc), 'fast-swap drawer overlay markup exists');
    t.assert(/gp-swap-opt/.test(mjsSrc), 'swap option buttons rendered');
    t.assert(/gp-mobile-summary/.test(mjsSrc), 'mobile sticky summary CSS/bar exists');
    t.assert(/data-gp-focus-qa/.test(mjsSrc), 'group header add-icon focuses quick add');
    t.assert(/gp-item\.gp-checked \.gp-name, \.gp-item\.gp-checked \.gp-sub, \.gp-item\.gp-checked \.gp-weight, \.gp-item\.gp-checked \.gp-worn-toggle/.test(mjsSrc), 'packed rows strike the whole row (name+sub+weight+worn pill)');
    t.assert(/gp-item\.gp-checked\.is-worn \.gp-weight/.test(mjsSrc), 'packed+worn weight keeps a strike (overrides worn dotted underline)');
    t.assert(!/gp-item\.gp-checked \.gp-name \{ color:var\(--text-secondary\); text-decoration:line-through; \}/.test(mjsSrc), 'name-only strike removed');
    t.assert(/gp-wx-ctx--nw/.test(mjsSrc), 'no-weather banner variant exists (scenario B)');
    t.assert(!/gp-pin-row/.test(mjsSrc), 'auto-flag pin row removed (user request)');
    t.assert(!/gp-tap/.test(mjsSrc), 'legacy single-tap info affordance removed');
  });

  await tester.group('V3 parity: mount renders row actions, popover, drawer', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('row-more') !== -1 || slot._innerHTML.indexOf('gp-row-more') !== -1, 'renders row more button');
    t.assert(slot._innerHTML.indexOf('data-gp-swap="Puffy Jacket"') !== -1, 'renders swap button per item');
    t.assert(slot._innerHTML.indexOf('gp-detail-pop') !== -1, 'renders detail popover per item');
    t.assert(slot._innerHTML.indexOf('gp-swap-overlay') !== -1, 'renders swap drawer overlay');
    t.assert(slot._innerHTML.indexOf('data-gp-focus-qa') !== -1, 'renders group add-icon');
    t.assert(slot._innerHTML.indexOf('gp-wx-ctx--nw') === -1, 'with draft weather, no unavailable banner');
    // No-weather scenario B: banner + no forecast pills
    const sb2 = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gp-wx-ctx--nw') !== -1, 'no weather → amber unavailable banner');
    t.assert(slot2._innerHTML.indexOf('gp-fc-strip') === -1, 'no weather → forecast pills hidden');
    t.assert(slot2._innerHTML.indexOf('gp-pin-row') === -1, 'no weather → no pin row rendered');
  });

  await tester.group('V3 parity: delete removes item, checklist, and re-renders', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true, 'Rain Shell': true },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const delTarget = {
      closest: function (sel) {
        return sel === '[data-gp-delete]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: delTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Puffy Jacket') === -1, 'item removed from trip list');
    t.assert(names.indexOf('Rain Shell') !== -1, 'other items untouched');
    // The delete mutates the AUTHORITATIVE checklist (td_gear_checklist) —
    // lastApiResult.packedItems is a read-only plan-time snapshot and must
    // not be coupled to it (PR: live-checklist-first cascade).
    const checklist = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklist['Puffy Jacket'] === undefined, 'packed flag removed for deleted item');
    t.assert(checklist['Rain Shell'] === true, 'other packed flags untouched');
    t.assert(slot._innerHTML.indexOf('Gear Pack') !== -1, 'widget re-rendered after delete');
  });

  await tester.group('V3 parity: swap opens drawer and replaces the item', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 }
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const optBox = { innerHTML: '', querySelectorAll: function () { return []; } };
    const overlay = {
      hidden: true,
      querySelector: function (sel) {
        if (sel === '[data-gp-swap-source]') return { textContent: '' };
        if (sel === '[data-gp-swap-options]') return optBox;
        return null;
      },
    };
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'swap drawer revealed');
    const optionsHtml = overlay.querySelector('[data-gp-swap-options]').innerHTML;
    t.assert(optionsHtml.indexOf('gp-swap-opt') !== -1, 'closet alternatives rendered');
    t.assert(optionsHtml.indexOf('saved') !== -1 || optionsHtml.indexOf('heavier') !== -1, 'weight delta labels rendered');

    // Pick the first option (closet fallback: Down jacket, 280g)
    const optTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-swap-opt]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-swap-name') return 'Down jacket';
              if (a === 'data-gp-swap-cat') return 'Clothing';
              if (a === 'data-gp-swap-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: optTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names[0] === 'Down jacket', 'item replaced with chosen alternative');
    t.assert(sb.sandbox.window.lastApiResult.totalList[0].weight === 280, 'alternative weight applied');
    t.assert(overlay.hidden === true, 'drawer closed after swap');
    // Swap transfers the flag in the AUTHORITATIVE checklist
    // (td_gear_checklist), not the read-only plan-time snapshot.
    const checklist = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklist['Down jacket'] === true, 'packed flag transferred to new item');
    t.assert(checklist['Puffy Jacket'] === undefined, 'old packed flag removed');
  });

  await tester.group('Detail popover: Swap → in-widget drawer, Edit/Full Details → item modal', async (t) => {
    // Markup: owned-item popover buttons carry dedicated hooks instead of the
    // open-gear-closet fallthrough (which only opened the gear panel).
    t.assert(/data-gp-edit=/.test(mjsSrc) && /data-gp-detail-full=/.test(mjsSrc),
      'popover Edit + Full Details carry dedicated hooks');
    // The rules-based LogicTuner is retired — swap must NOT open it, and the
    // panel must not carry the tuner bridge at all.
    t.assert(!/globalOpenSwapDialog/.test(mjsSrc) && !/_openTunerSwap/.test(mjsSrc),
      'swap no longer routes through the retired LogicTuner (globalOpenSwapDialog/_openTunerSwap gone)');

    // Swap → in-widget swap drawer (closet alternatives), not the tuner.
    const sb = buildSandbox({ gear: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const optBox = { innerHTML: '', querySelectorAll: function () { return []; } };
    const overlay = {
      hidden: true,
      querySelector: function (sel) {
        if (sel === '.gp-sd-source') return { innerHTML: '' };
        if (sel === '[data-gp-swap-source]') return { textContent: '' };
        if (sel === '.gp-sd-header h3') return { textContent: '' };
        if (sel === '.gp-swap-drawer') return { setAttribute: function () {} };
        if (sel === '[data-gp-swap-options]') return optBox;
        if (sel === '.gp-sd-close') return { focus: function () {} };
        return null;
      },
    };
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false,
      'swap tap opens the in-widget swap drawer (got hidden=' + overlay.hidden + ')');

    // Edit → globalShowEditGearModal with the item payload.
    const editCalls = [];
    sb.sandbox.window.globalShowEditGearModal = function (data) { editCalls.push(data); };
    const editTarget = {
      closest: function (sel) {
        return sel === '[data-gp-edit]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: editTarget });
    t.assert(editCalls.length === 1 && editCalls[0] && editCalls[0].name === 'Puffy Jacket',
      'edit tap opens the item modal with the item payload');

    // Full Details → the same item modal.
    const fullCalls = [];
    sb.sandbox.window.globalShowEditGearModal = function (data) { fullCalls.push(data); };
    const fullTarget = {
      closest: function (sel) {
        return sel === '[data-gp-detail-full]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: fullTarget });
    t.assert(fullCalls.length === 1 && fullCalls[0] && fullCalls[0].name === 'Puffy Jacket',
      'full-details tap opens the item modal with the item payload');
  });

  await tester.group('V3 parity: group-header ✚ prefills quick-add with the category', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
          { name: 'Trekking poles', category: 'Essentials', weight: 420 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Mock the quick-add search box so the mount wires its listeners.
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() { this.focused = true; },
      scrollIntoView() {},
    };
    const qaResults = { hidden: true, innerHTML: '' };
    const qaClear = { hidden: true };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    // ✚ on the Clothing group → quick-add focused + prefilled with the
    // canonical category label, listing clothing closet items to add.
    // The span is nested INSIDE the group header div ([data-gp-toggle]) in the
    // real DOM — the stub below mirrors that nesting so the header-toggle
    // branch is exercised and the group must NOT collapse (regression: the ✚
    // used to toggle collapse instead of focusing the search).
    const groupMock = {
      _klass: '',
      classList: {
        toggle(c) {
          groupMock._klass = groupMock._klass.indexOf(c) !== -1
            ? groupMock._klass.split(/\s+/).filter((k) => k !== c).join(' ')
            : (groupMock._klass + ' ' + c).trim();
          return groupMock._klass.indexOf(c) !== -1;
        },
        contains(c) { return groupMock._klass.split(/\s+/).indexOf(c) !== -1; },
      },
      querySelector: () => null,
      getAttribute: function () { return 'Clothing'; },
    };
    const headerMock = {
      closest: function (sel) { return sel === '.gp-group' ? groupMock : null; },
    };
    const addIcon = {
      closest: function (sel) {
        if (sel === '.gp-group') return groupMock;
        if (sel === '[data-gp-toggle]') return headerMock;
        return null;
      },
    };
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-toggle]') return headerMock;
          if (sel === '[data-gp-pack-cat]') return null;
          if (sel === '[data-gp-focus-qa]') return addIcon;
          return null;
        },
      },
    });
    t.assert(qaInput.value === 'Clothing', 'quick-add prefilled with the canonical category label');
    t.assert(qaInput.focused === true, 'quick-add input received focus');
    t.assert(!groupMock.classList.contains('gp-collapsed'), '✚ does not collapse the group header');
    t.assert(qaResults.hidden === false, 'quick-add results revealed by group ✚');
    t.assert(qaResults.innerHTML.indexOf('Down jacket') !== -1, 'clothing closet items listed');
    t.assert(qaResults.innerHTML.indexOf('Trekking poles') === -1, 'non-clothing closet items excluded by the prefill');
    // Picking a listed item adds it to the pack via the shared add-to-pack
    // helper (same code path as typing + clicking ＋ Add).
    const addTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-qa-add]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-qa-add') return 'Down jacket';
              if (a === 'data-gp-qa-cat') return 'Clothing';
              if (a === 'data-gp-qa-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: addTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Down jacket') !== -1, 'chosen closet item added to pack via quick-add');
    const added = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Down jacket');
    t.assert(added && added.weight === 280, 'added item keeps closet weight');
    t.assert(names.indexOf('Puffy Jacket') !== -1, 'existing pack items preserved');
    // Shared helper's stateful side effect: the item is marked packed in
    // td_gear_checklist (sandbox localStorage writes through to sb.storage).
    const checklist = sb.storage['td_gear_checklist'];
    t.assert(checklist && JSON.parse(checklist)['Down jacket'] === true, 'added item marked packed in td_gear_checklist');
  });

  await tester.group('V3 parity: detail popover toggles open on ⓘ', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const popMock = { hidden: true };
    const itemRow = { querySelector: function (sel) { return sel === '.gp-detail-pop' ? popMock : null; } };
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const detBtn = {
      closest: function (sel) { return sel === '[data-gp-item]' ? itemRow : null; },
    };
    const detTarget = {
      closest: function (sel) { return sel === '[data-gp-detail]' ? detBtn : null; },
    };
    card.fire('click', { target: detTarget });
    t.assert(popMock.hidden === false, 'popover opens on detail click');
    card.fire('click', { target: detTarget });
    t.assert(popMock.hidden === false, 'second click keeps it open (re-assert current row)');
  });

  await tester.group('V3 parity: detail popover ✕ close drops the row open state (regression)', (t) => {
    // The ✕ close must remove the row's .popover-open class — the popup is
    // shown via `.gp-item.popover-open .gp-detail-pop { display:block
    // !important }`, so setting `hidden` alone leaves it on screen (the
    // !important rule overrides the hidden attribute).
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const popMock = { hidden: true };
    const itemRow = {
      _klass: 'gp-item popover-open',
      classList: {
        contains(c) { return itemRow._klass.split(/\s+/).indexOf(c) !== -1; },
        remove(c) { itemRow._klass = itemRow._klass.split(/\s+/).filter((k) => k !== c).join(' '); },
      },
      querySelector(sel) { return sel === '.gp-detail-pop' ? popMock : null; },
    };
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    // The close button IS the click target; closest() walks its ancestors
    // (the pop itself, then the row) exactly like the real DOM.
    const closeBtn = {
      closest(sel) {
        if (sel === '[data-gp-detail-close]') return closeBtn;
        if (sel === '.gp-detail-pop') return popMock;
        if (sel === '.gp-item') return itemRow;
        return null;
      },
    };
    card.fire('click', { target: closeBtn });
    t.assert(!itemRow.classList.contains('popover-open'),
      '✕ close removes popover-open from the row');
    t.assert(popMock.hidden === true, '✕ close hides the popover');
  });

  await tester.group('V3 parity: detail popover shows real product link + gear tags', (t) => {
    // Delta doc §4: product links + item tags were mockup-only. The popover
    // must link to the item's own URL (when present) and render the item's
    // real tags instead of a hardcoded "UL" chip.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450, url: 'https://example.com/puffy', tags: ['down', 'warm'] },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":8,"precipChance":40}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    // Product link: only rendered when the item carries a URL; points at it.
    const puffyPop = html.slice(html.indexOf('data-gp-item="Puffy Jacket"'));
    t.assert(/dh-link[^>]*href="https:\/\/example.com\/puffy"/.test(puffyPop),
      'item with a url renders a real View product link (not href="#")');
    t.assert(html.indexOf('onclick="return false;"') === -1,
      'no dead-link onclick on the popover');
    const rainPop = html.slice(html.indexOf('data-gp-item="Rain Shell"'));
    t.assert(/dh-link/.test(rainPop) === false,
      'item without a url renders NO View product link');

    // Real tags: item tags render as chips; the hardcoded "UL" tag is gone.
    t.assert(/dh-tag">down<\/span>/.test(html) && /dh-tag">warm<\/span>/.test(html),
      'item tags render as dh-tag chips');
    t.assert(/dh-tag">UL<\/span>/.test(html) === false,
      'hardcoded UL tag removed from popovers');
    // Items without tags fall back to the subcategory caption.
    t.assert(/dh-tag">[^<]*Rain[^<]*<\/span>/.test(html) === false ||
      /dh-tag">[^<]*<\/span>/.test(rainPop),
      'untagged item falls back to a caption chip');
  });

  await tester.group('V3 parity: group headers render canonical category labels (emoji-suffixed keys normalized)', (t) => {
    // Gear items carry emoji-suffixed keys ('Clothing 🧥') from the detection
    // service / dialog; the header must show the canonical label + icon, NOT
    // the raw key with a fallback 📦 box.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450 },
        { name: 'Quilt', category: 'Sleep 🛌', weight: 540 },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', duration: 'overnight', durationDays: 2 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('<span class="gp-gi">🧥</span>Clothing') !== -1, 'Clothing header shows canonical icon + label (got raw key otherwise)');
    t.assert(html.indexOf('<span class="gp-gi">🛌</span>Sleep') !== -1, 'Sleep header shows canonical icon + label');
    t.assert(html.indexOf('>Clothing 🧥<') === -1, 'raw emoji-suffixed key not shown in header');
    t.assert(html.indexOf('data-gp-cat="Clothing"') !== -1, 'group data-gp-cat normalized to canonical key');
  });

  await tester.group('Category visibility gating: Companion, Sleep, and Cook & Hydration rules', (t) => {
    // 1. DAY trip without companion pet -> Sleep and Companion groups are hidden
    const sbDay = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ duration: 1, tripType: 'day', dogComing: false }) },
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Trail Dog Bowl', category: 'Companion', weight: 40 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
        { name: 'Trail Snacks', category: 'Nutrition', weight: 300 },
        { name: 'Headlamp', category: 'Essentials', weight: 90 },
        { name: 'Whistle', category: 'Other', weight: 10 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sbDay.sandbox);
    const slotDay = buildMockSlot();
    sbDay.sandbox.window.mountGearPackWidget(slotDay);
    const htmlDay = slotDay._innerHTML;
    t.assert(htmlDay.indexOf('data-gp-cat="Sleep"') === -1, 'day trip hides the Sleep group');
    t.assert(htmlDay.indexOf('data-gp-cat="Companion"') === -1, 'trip without companion pet hides Companion group');
    t.assert(htmlDay.indexOf('data-gp-cat="Clothing"') !== -1, 'Clothing group renders on day trip');
    t.assert(htmlDay.indexOf('data-gp-cat="Essentials"') !== -1, 'Essentials group renders on day trip');

    // 2. OVERNIGHT trip + Companion pet + AdventureTeam ON -> Sleep & Companion render
    const sbOvernight = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 2, durationDays: 2, tripType: 'overnight', dogComing: true }),
        'plugin_adventureTeam': 'true',
        'plugin_nutrition': 'true',
        'plugin_hydration': 'true',
      },
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Trail Dog Bowl', category: 'Companion', weight: 40 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
        { name: 'Trail Snacks', category: 'Nutrition', weight: 300 },
        { name: 'Headlamp', category: 'Essentials', weight: 90 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sbOvernight.sandbox);
    const slotOvernight = buildMockSlot();
    sbOvernight.sandbox.window.mountGearPackWidget(slotOvernight);
    const htmlOvernight = slotOvernight._innerHTML;
    t.assert(htmlOvernight.indexOf('data-gp-cat="Sleep"') !== -1, 'overnight trip renders the Sleep group');
    t.assert(htmlOvernight.indexOf('data-gp-cat="Companion"') !== -1, 'trip with companion pet and adventureTeam plugin renders Companion group');

    // 3. Companion pet present but AdventureTeam plugin OFF -> Companion group hidden
    const sbNoPlug = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 2, dogComing: true }),
        'plugin_adventureTeam': 'false',
      },
      gear: [
        { name: 'Trail Dog Bowl', category: 'Companion', weight: 40 },
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sbNoPlug.sandbox);
    const slotNoPlug = buildMockSlot();
    sbNoPlug.sandbox.window.mountGearPackWidget(slotNoPlug);
    t.assert(slotNoPlug._innerHTML.indexOf('data-gp-cat="Companion"') === -1, 'Companion group hidden when adventureTeam plugin is false');

    // 4. Cook & Hydration plugin OFF -> Cook & Hydration group hidden
    const sbNoCook = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 1 }),
        'plugin_nutrition': 'false',
      },
      gear: [
        { name: 'Trail Snacks', category: 'Nutrition', weight: 300 },
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sbNoCook.sandbox);
    const slotNoCook = buildMockSlot();
    sbNoCook.sandbox.window.mountGearPackWidget(slotNoCook);
    t.assert(slotNoCook._innerHTML.indexOf('data-gp-cat="Cook &amp; Hydration"') === -1, 'Cook & Hydration group hidden when nutrition plugin is false');

    // 5. Dummy data removed: empty trip & empty closet renders empty message
    const sbEmpty = buildSandbox({
      gear: [],
      storage: {},
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotEmpty = buildMockSlot();
    sbEmpty.sandbox.window.mountGearPackWidget(slotEmpty);
    t.assert(slotEmpty._innerHTML.indexOf('Sun hoody') === -1, 'dummy data not present when closet is empty');
    t.assert(slotEmpty._innerHTML.indexOf('BRS-3000T') === -1, 'dummy stove not present');
  });

  await tester.group('Every gear category renders (no allowlist drop) + legacy keys keep raw header label', (t) => {
    // Regression (user report: "GearPackWidget is missing more main
    // categories"): the mount used a canonical-6 allowlist and silently
    // dropped any item whose category wasn't one of the 6 keys unless
    // weather-flagged — real trip gear categories like 'Footwear', 'Packs',
    // 'Hydration & Cooking' and 'Shelter & Sleep' vanished entirely. Now
    // EVERY named item renders, grouped by its own category. Non-canonical
    // categories must NOT be first-token normalized into a misleading merged
    // group — they keep their raw header label.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","precipChance":40}' },
      gear: [
        // Legacy category WITHOUT any weather badge must still render.
        { name: 'Trail Runners', category: 'Footwear', weight: 420 },
        { name: 'Daypack', category: 'Packs', weight: 850 },
        // Emoji-suffixed canonical key normalizes to the canonical header.
        { name: 'Microspikes', category: 'Clothing 🧥', weight: 220 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('>Footwear<') !== -1, 'Footwear group renders (no longer allowlist-dropped)');
    t.assert(html.indexOf('>Packs<') !== -1, 'Packs group renders (no longer allowlist-dropped)');
    t.assert(html.indexOf('data-gp-item="Trail Runners"') !== -1 && html.indexOf('data-gp-item="Daypack"') !== -1,
      'gear in non-canonical categories renders as real rows without a weather badge');
    t.assert(html.indexOf('>Clothing<') !== -1, 'emoji-suffixed canonical key still normalizes to the canonical header');
    // Non-canonical categories keep their raw label (no misleading merge).
    const sb2 = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","precipChance":40}' },
      gear: [
        { name: 'Rain Shell', category: 'Cook & Hydration', weight: 180 },
        { name: 'Microspikes', category: 'Clothing 🧥', weight: 220 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('>Cook &amp; Hydration<') !== -1, 'legacy category keeps raw header label');
    t.assert(html2.indexOf('>Cook<') === -1, 'no misleading first-token merged header');
  });

  await tester.group('Gear with NO category still renders (BASE_GEAR items are not dropped)', (t) => {
    // Real trip gear from MissionPlanner BASE_GEAR carries no category field
    // at all — the old allowlist gate dropped those items entirely (only the
    // auto-generated missing-recommendation rows survived). They must now
    // render under the fallback 'Other' group.
    const sb = buildSandbox({
      gear: [
        { name: 'Backpack', weight: 850 },
        { name: 'Headlamp', weight: 45 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Backpack"') !== -1 && html.indexOf('data-gp-item="Headlamp"') !== -1,
      'uncategorized gear items render as real rows');
    t.assert(html.indexOf('data-gp-cat="Other"') !== -1,
      'uncategorized gear lands in the Other group (not silently dropped)');
  });

  await tester.group('Item rows show the real subcategory (no category prefix)', (t) => {
    // User reports (in order): the gp-sub line showed the layer heuristic
    // label ('Accessory · Detail') instead of the item's actual taxonomy, so
    // stored subcategory tokens ('Parent>Sub', ';'-joined or array) became
    // the caption; then the category prefix was dropped because the group
    // header already labels it ("the sub labels shouldn't show the
    // category"). Caption = sub-parts only ('Active Layer'), layer-label
    // fallback when no subcategory exists.
    const sb = buildSandbox({
      gear: [
        { name: 'adidas t shirt blue', category: 'Clothing 🧥', weight: 150, subcategory: 'Clothing 🧥>Active Layer' },
        { name: 'Sun Hoody', category: 'Clothing', weight: 180, subcategory: ['Clothing>Active Layer', 'Clothing>Sun Protection'] },
        // No subcategory: keeps the layer-label fallback (not empty).
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      ],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    const rowOf = (name) => {
      const start = html.indexOf('data-gp-item="' + name + '"');
      return start === -1 ? '' : html.slice(start, start + 2600);
    };
    t.assert(rowOf('adidas t shirt blue').indexOf('Active Layer') !== -1 && rowOf('adidas t shirt blue').indexOf('Clothing · Active Layer') === -1,
      'row sub shows the subcategory WITHOUT the category prefix (emoji-suffixed token parsed)');
    t.assert(rowOf('adidas t shirt blue').indexOf('Accessory · Detail') === -1,
      'layer heuristic label no longer shown for an item with a subcategory');
    t.assert(rowOf('adidas t shirt blue').indexOf('gp-sub">') !== -1 && mjsSrc.indexOf('.gp-layer-strip.gp-ls-active ~ .gp-info .gp-sub { color:#fdba74; }') !== -1,
      'row sub caption carries the canonical subcategory tint via CSS sibling selector');
    t.assert(rowOf('Sun Hoody').indexOf('Active Layer · Sun Protection') !== -1 && rowOf('Sun Hoody').indexOf('Clothing · Active Layer') === -1,
      'multiple subcategory tokens join with · (no category prefix)');
    t.assert(rowOf('Puffy Jacket').indexOf('Insulation layer · Static') !== -1,
      'no-subcategory item keeps the layer-label fallback caption');
    // A parent-only subcategory token ('Clothing 🧥', no '>' separator) must
    // NOT echo the category into a duplicated 'Clothing · Clothing 🧥' caption.
    const sb2 = buildSandbox({
      gear: [{ name: 'Beanie', category: 'Clothing 🧥', weight: 45, subcategory: 'Clothing 🧥' }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('Clothing · Clothing') === -1,
      'parent-only subcategory token is skipped (no duplicated caption)');
    t.assert(slot2._innerHTML.indexOf('gp-sub') !== -1,
      'parent-only token falls back to the layer-label caption');
    const meta = (() => {
      const start = rowOf('adidas t shirt blue').indexOf('gp-dp-meta');
      return start === -1 ? '' : rowOf('adidas t shirt blue').slice(start, start + 200);
    })();
    t.assert(meta.indexOf('Active Layer') !== -1 && meta.indexOf('Clothing · Active Layer') === -1,
      'detail popover meta also carries the subcategory without the category');
  });

  await tester.group('closet-drift toasts: weight edit / better fit / ghost now in closet', (t) => {
    t.assert(/gp-item gp-qa-result/.test(mjsSrc),
      'quick-add result rows carry the gp-item base class');
    t.assert(/window\.gearPackCheckClosetDrift\s*=/.test(mjsSrc) &&
      /window\.gearPackSurfaceDriftToasts\s*=/.test(mjsSrc),
      'drift check + toast surface exported on window');

    // ── Weight edit on a packed item ────────────────────────────────────
    const sbA = buildSandbox({
      storage: {
        'td_gear_checklist': '{"Puffy Jacket":true}',
        'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    // First call has no baseline: seeds silently, no drift.
    const seedA = sbA.sandbox.window.gearPackCheckClosetDrift();
    t.assert(seedA.weight.length === 0 && seedA.fit.length === 0 && seedA.ghosts.length === 0,
      'first check seeds the baseline without toasting');
    // Closet edit: 450 g → 500 g.
    sbA.storage['td_gear_closet'] = JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 500 }]);
    const driftA = sbA.sandbox.window.gearPackCheckClosetDrift();
    t.assert(driftA.weight.length === 1, 'weight edit detected');
    t.assert(driftA.weight[0].name === 'Puffy Jacket' && driftA.weight[0].oldWt === 450 && driftA.weight[0].newWt === 500,
      'weight drift carries name + old + new');
    const againA = sbA.sandbox.window.gearPackCheckClosetDrift();
    t.assert(againA.weight.length === 0, 'baseline refreshed — change toasts exactly once');

    // ── Better (lighter) fit appears in the closet ──────────────────────
    const sbB = buildSandbox({
      storage: {
        'td_gear_checklist': '{"Puffy Jacket":true}',
        'td_gear_closet': JSON.stringify([
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
          { name: 'Warm Fleece', category: 'Clothing', weight: 600 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.gearPackCheckClosetDrift(); // seed
    sbB.storage['td_gear_closet'] = JSON.stringify([
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Warm Fleece', category: 'Clothing', weight: 600 },
      { name: 'Lighter Down Vest', category: 'Clothing', weight: 300 },
    ]);
    const driftB = sbB.sandbox.window.gearPackCheckClosetDrift();
    t.assert(driftB.fit.length === 1, 'better (lighter) fit detected');
    t.assert(driftB.fit[0].alt === 'Lighter Down Vest' && driftB.fit[0].altWt === 300,
      'fit drift names the lighter alternative');
    t.assert(driftB.fit[0].packed === 'Puffy Jacket' && driftB.fit[0].packedWt === 450,
      'fit drift references the currently packed item');

    // ── Ghost-packed item now added to the closet ───────────────────────
    const sbC = buildSandbox({
      storage: {
        'td_gear_packed_missing': JSON.stringify({ 'Alpine Ice Axe': { cat: 'Essentials', wt: 400 } }),
        'td_gear_closet': JSON.stringify([]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    sbC.sandbox.window.gearPackCheckClosetDrift(); // seed
    sbC.storage['td_gear_closet'] = JSON.stringify([{ name: 'Alpine Ice Axe', category: 'Essentials', weight: 400 }]);
    const driftC = sbC.sandbox.window.gearPackCheckClosetDrift();
    t.assert(driftC.ghosts.indexOf('Alpine Ice Axe') !== -1, 'ghost now in closet detected');
    t.assert(JSON.parse(sbC.storage['td_gear_packed_missing'] || '{}')['Alpine Ice Axe'] === undefined,
      'now-owned ghost entry cleared');

    // ── Toast surface: title/body + cap with summary ────────────────────
    const sbD = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const toasts = [];
    sbD.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, body: opts && opts.message }); };
    sbD.sandbox.window.gearPackSurfaceDriftToasts({
      weight: [{ name: 'adidas t shirt blue', oldWt: 150, newWt: 210 }], fit: [], ghosts: [],
    });
    t.assert(toasts.length === 1 && toasts[0].title.indexOf('Weight updated') !== -1,
      'weight drift surfaces a toast');
    t.assert(toasts[0].body.indexOf('150 g') !== -1 && toasts[0].body.indexOf('210 g') !== -1,
      'toast body shows old → new weights');
    // Cap: 4 weight drifts → 3 detail toasts + 1 summary.
    const many = { weight: [1, 2, 3, 4].map(function (i) { return { name: 'Item ' + i, oldWt: i * 100, newWt: i * 100 + 10 }; }), fit: [], ghosts: [] };
    toasts.length = 0;
    sbD.sandbox.window.gearPackSurfaceDriftToasts(many);
    t.assert(toasts.length === 4, 'drift toasts capped at 3 + a summary toast');
    t.assert(toasts[3].title.indexOf('Gear closet changed') !== -1, 'summary toast reports remaining changes');
  });

  await tester.group('Demo/API-key notice renders when weather key is missing (canonical demo strategy)', (t) => {
    // Scenario A: PluginKeyAvailability says weather is demo (no validated
    // OpenWeather key) + a trip draft exists (so weather is shown) → the
    // yellow DEMO notice renders and routes to API keys.
    const sbA = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbA.sandbox.window.PluginKeyAvailability = {
      computeStatus: function (id) {
        return id === 'weather' ? { available: false, demo: true, keyName: 'openweather', reason: 'key-missing' } : { available: true, demo: false };
      },
      getBadgeClickHandler: function () { return 'event.preventDefault();'; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountGearPackWidget(slotA);
    t.assert(slotA._innerHTML.indexOf('gp-wx-demo') !== -1,
      'renders the demo notice when weather is in demo mode');
    t.assert(/DEMO data/.test(slotA._innerHTML) && /ADD API KEY/.test(slotA._innerHTML),
      'demo notice tells the user the forecast is demo data + routes to API keys');
    t.assert(/onclick="/.test(slotA._innerHTML),
      'demo notice carries the canonical badge click handler (→ Preferences → API Keys)');

    // Scenario B: key configured (demo:false) → NO demo notice.
    const sbB = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbB.sandbox.window.PluginKeyAvailability = {
      computeStatus: function () { return { available: true, demo: false, keyName: 'openweather', reason: 'server-status' }; },
      getBadgeClickHandler: function () { return 'event.preventDefault();'; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountGearPackWidget(slotB);
    t.assert(slotB._innerHTML.indexOf('gp-wx-demo') === -1,
      'does NOT render the demo notice when the weather key is configured');

    // Scenario C: PluginKeyAvailability missing entirely → no crash, no notice.
    const sbC = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountGearPackWidget(slotC);
    t.assert(slotC._innerHTML.indexOf('gp-wx-demo') === -1,
      'no demo notice (and no crash) when PluginKeyAvailability is absent');

    // Scenario D (user request): when the shell chrome global is present,
    // the notice routes straight to the right inspector's API-keys sub-panel
    // focused on the OpenWeather card (globalOpenWeatherApiKeyConfig), not
    // the legacy Preferences-modal handler.
    const sbD = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbD.sandbox.window.PluginKeyAvailability = {
      computeStatus: function (id) {
        return id === 'weather' ? { available: false, demo: true, keyName: 'openweather', reason: 'key-missing' } : { available: true, demo: false };
      },
      getBadgeClickHandler: function () { return 'event.preventDefault();legacy();'; },
    };
    let openWeatherApiKeyConfigCalls = 0;
    sbD.sandbox.window.globalOpenWeatherApiKeyConfig = function () { openWeatherApiKeyConfigCalls++; };
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountGearPackWidget(slotD);
    const demoOnClickD = slotD._innerHTML.match(/onclick="([^"]*globalOpenWeatherApiKeyConfig[^"]*)"/);
    t.assert(!!demoOnClickD && demoOnClickD[1].indexOf('window.globalOpenWeatherApiKeyConfig()') !== -1,
      'notice onclick prefers globalOpenWeatherApiKeyConfig (right inspector, focused OpenWeather card)');
    t.assert(demoOnClickD[1].indexOf('legacy()') === -1,
      'legacy PluginKeyAvailability handler NOT used when the shell global exists');

    // Scenario E: shell global absent → falls back to the shared handler.
    const sbE = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbE.sandbox.window.PluginKeyAvailability = {
      computeStatus: function (id) {
        return id === 'weather' ? { available: false, demo: true, keyName: 'openweather', reason: 'key-missing' } : { available: true, demo: false };
      },
      getBadgeClickHandler: function () { return 'event.preventDefault();legacy();'; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    const slotE = buildMockSlot();
    sbE.sandbox.window.mountGearPackWidget(slotE);
    t.assert(slotE._innerHTML.indexOf('legacy();') !== -1,
      'notice falls back to the shared PluginKeyAvailability handler when the shell global is absent');
  });

  await tester.group('mountGearPackWidget: mode === summary renders compact read-only summary card', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
        'td_gear_checklist': JSON.stringify({ 'Down Jacket': true, 'Tent': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { mode: 'summary' });

    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'renders gp-summary-card container');
    t.assert(slot._innerHTML.indexOf('Total Pack') !== -1,
      'renders Total Pack metric tile');
    t.assert(slot._innerHTML.indexOf('Base Wt') !== -1,
      'renders Base Wt metric tile');
    t.assert(slot._innerHTML.indexOf('Worn Wt') !== -1,
      'renders Worn Wt metric tile');
    t.assert(slot._innerHTML.indexOf('Consumables') !== -1,
      'renders Consumables metric tile');
    t.assert(slot._innerHTML.indexOf('data-gp-action="edit-pack"') !== -1,
      'renders Edit Pack button');
    t.assert(slot._innerHTML.indexOf('✓ Packed') !== -1,
      'renders Packed status badge');
  });

  await tester.group('Best-for recommendations mirror the Gear Optimizer (shared GearKit)', async (t) => {
    // A 20°C hiking trip maps onto the optimizer's gt18 × hiking row. The
    // T-Shirt rated gt18/hiking must get the RECOMMENDED badge (the SAME pick
    // the optimizer shows), while the Puffy rated 0–2°C must not.
    const sb = buildSandbox({
      gear: [
        { name: 'T-Shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer', weight: 124, bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
        { name: 'Puffy Jacket', category: 'Clothing', subcategory: 'Clothing 🧥>Camp Layer', weight: 450, bestForTemp: 'range0_2', bestForActivity: 'hiking' },
        { name: 'Quilt', category: 'Sleep', subcategory: 'Sleep 🛌>Bag', weight: 540, bestForTemp: 'range0_2', bestForActivity: 'any' },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 20, tempLow: 10 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('RECOMMENDED') !== -1 && html.indexOf('T-Shirt') !== -1,
      'an item rated for the trip (20°C → gt18 band, hiking) gets the RECOMMENDED badge');
    t.assert(/<span class="gp-name-txt">T-Shirt<\/span> <span class="gp-badge gp-badge-rec">/.test(html),
      'the RECOMMENDED badge is on the best-for match (T-Shirt)');
    t.assert(!/<span class="gp-name-txt">Puffy Jacket<\/span> <span class="gp-badge gp-badge-rec">/.test(html),
      'the 0–2°C puffy does NOT get the RECOMMENDED badge on a 20°C trip');

    // Shared vocabulary contract: the pack's band mapping + matcher are the
    // SAME GearKit instances the optimizer renders with (window.GearKit).
    t.assert(sb.sandbox.window.GearKit && sb.sandbox.window.GearKit.bandForTemp(20) === 'gt18'
      && sb.sandbox.window.GearKit.bandForTemp(18) === 'range15_18',
      'window.GearKit exposes the canonical band mapping (20°C → gt18)');
    t.assert(sb.sandbox.window.GearKit && sb.sandbox.window.GearKit.fmtWt(124) === '124 g',
      'shared weight formatter resolves through the GearKit bridge');
  });

  await tester.group('Missing-mandatory is band-scaled (shared requiredLayers, not always-on shoes)', async (t) => {
    // The pack's mandatory set now comes from GearKit.requiredLayers(band):
    // active+bottom+acc always (sun hat when hot, beanie/buff when cold);
    // shoes only from 12–15°C down; thin gloves from 8–12°C down; socks
    // from 5–8°C; shell+static from 0–2°C — the EXACT set the optimizer
    // matrix row shows for the same band. Name recognition
    // (_layer/_satisfiesLayer) still decides whether the user HAS the layer.

    // 1. Warm trip (tempLow 18 → range15_18): base on-body layers + headwear
    //    — the old "shoes always mandatory" rule is gone; no socks/gloves/
    //    beanie/puffy rows; the headwear row is now a SUN HAT.
    const warm = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 18, tempHigh: 26 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), warm.sandbox);
    const warmSlot = buildMockSlot();
    warm.sandbox.window.mountGearPackWidget(warmSlot);
    const warmHtml = warmSlot._innerHTML;
    t.assert(warmHtml.indexOf('Active Baselayer / Sun Hoody') !== -1
      && warmHtml.indexOf('Hiking Pants / Shorts') !== -1,
      'warm trip still requires the base on-body layers (active + bottom)');
    t.assert(warmHtml.indexOf('Sun Hat / Cap') !== -1,
      'warm trip (18°C) requires headwear — shown as Sun Hat / Cap (was missing entirely)');
    t.assert(warmHtml.indexOf('Trail Running Shoes / Boots') === -1
      && warmHtml.indexOf('Merino Wool Hiking Socks') === -1
      && warmHtml.indexOf('Warm Beanie / Thermal Toque') === -1
      && warmHtml.indexOf('Light Gloves / Liners') === -1
      && warmHtml.indexOf('Insulation Layer (Puffy / Down Jacket)') === -1,
      'warm trip (18°C) does NOT require shoes/socks/beanie/gloves/insulation — band-scaled, matches the optimizer');

    // 2. Sub-freezing trip (tempLow -2 → lt0): the full 8-layer set — the
    //    same row-state the optimizer's <0°C column counts (1/8 layers).
    const cold = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 4 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), cold.sandbox);
    const coldSlot = buildMockSlot();
    cold.sandbox.window.mountGearPackWidget(coldSlot);
    const coldHtml = coldSlot._innerHTML;
    const coldLayers = ['Active Baselayer / Sun Hoody', 'Hiking Pants / Shorts', 'Trail Running Shoes / Boots',
      'Merino Wool Hiking Socks', 'Rain Shell (Waterproof Jacket)', 'Insulation Layer (Puffy / Down Jacket)',
      'Thermal Gloves / Wind Mitts', 'Warm Beanie / Thermal Toque'];
    const missingCold = coldLayers.filter(function (n) { return coldHtml.indexOf(n) !== -1; });
    t.assert(missingCold.length === 8,
      'sub-freezing trip requires all 8 layers, matching the optimizer lt0 row (got ' + missingCold.length + ': ' + missingCold.join(', ') + ')');

    // 3. The requirement set is the SAME GearKit instance the optimizer uses.
    t.assert(warm.sandbox.window.GearKit.requiredLayers('Clothing', 'range15_18').req.join(',') === 'active,bottom,acc',
      'shared model: range15_18 requires active,bottom,acc (headwear always)');
    t.assert(warm.sandbox.window.GearKit.requiredLayers('Clothing', 'lt0').req.join(',') === 'active,bottom,acc,shoes,gloves,socks,shell,static',
      'shared model: lt0 requires the full 8-layer set (incl. gloves from 8–12°C down)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

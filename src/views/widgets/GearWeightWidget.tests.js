/**
 * GearWeightWidget.tests.js — V2 Weight Breakdown side card tests (mockup parity).
 *
 * Coverage:
 *   1. Static source check (imports the canonical pack helpers from
 *      GearPackCore, window attach, registry register).
 *   2. Mount renders the mockup v2 anatomy: BPW hero display, 3 segment
 *      weight bars, pack progress card, Confirm CTA.
 *   3. Empty pack keeps the normal confirm (the pack is optional, so 0/N
 *      confirms like any other count — no amber "must pack first" state).
 *   4. Closet fallback: packed closet items count on the Active Trip view.
 *   5. Ghost-only pack computes weight and is not flagged empty.
 *   6. Ghost-packed warning: packed items not in the closet are flagged.
 *   7. Ghost warning respects the checklist + real rows.
 *   8. BPW crossing under 4.5 kg celebrates the hero number (mockup scaleCelebrate).
 *   9. Clearing a heavy pack does NOT celebrate (empty-pack guard).
 *  10. Wiring: Pack All / Unpack All / Confirm CTA mutate the pack state via
 *      the canonical GearPackCore seams.
 *  11. Unmount clears slot.
 *
 * Run:    node src/views/widgets/GearWeightWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'), 'utf8');
// GearPackCore.mjs is the canonical pack helper source (ghost map, confirm
// state, checklist writes); the sandbox injects the stripped source so the
// widget's import resolves in tests.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
// GearPackRender.mjs — the weight card's 🎒 Summary button opens its modal
// with the SAME canonical _buildPackSummaryModalHtml the Gear Pack uses, so
// the sandbox must inject the render source too (it imports core, stripped).
const renderSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackRender.mjs'), 'utf8');
// GearLogicCore service — the card's UL base-pack target (UL_BASE_TARGET_GRAMS)
// is read from the canonical constants rather than a local 4500 literal, so the
// REAL service source is injected (the shell's module block loads it first).
const gearLogicSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearLogicCore.mjs'), 'utf8');
// The collapsible-card switch has ONE owner (js/card-toggle.mjs); the card's
// own ▾ and its wiring both come from there. Inject the real module so these
// tests exercise the shared collapse logic rather than a stand-in.
const cardToggleSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'card-toggle.mjs'), 'utf8');

function buildMockSlot(opts) {
  opts = opts || {};
  const handlers = {};
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  // For wiring tests: querySelector returns a stub element that captures
  // addEventListener handlers keyed by selector, so tests can fire clicks.
  if (opts.wire) {
    slot.querySelector = function (sel) {
      if (!handlers[sel]) {
        const _attrs = {};
        const _classes = new Set();
        handlers[sel] = {
          _handlers: {},
          addEventListener(type, fn) { this._handlers[type] = fn; },
          getAttribute(k) { return Object.prototype.hasOwnProperty.call(_attrs, k) ? _attrs[k] : null; },
          setAttribute(k, v) { _attrs[k] = String(v); },
          classList: {
            contains(c) { return _classes.has(c); },
            toggle(c) { if (_classes.has(c)) { _classes.delete(c); return false; } _classes.add(c); return true; },
            add(c) { _classes.add(c); },
            remove(c) { _classes.delete(c); },
          },
        };
      }
      return handlers[sel];
    };
    slot._handlers = handlers;
  }
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  // The PRODUCT default is `recommended` (an absent key resolves to it), and
  // these groups assert against the pack UNIVERSE the weight/badge surfaces
  // share, which is the union `recommended` builds - so the fixture states the
  // mode it means. A case that wants another mode passes its own key, which is
  // left alone, and the absent-key default itself is pinned in
  // GearPackWidget.tests.js.
  //
  // MUTATED IN PLACE, not merged into a copy: groups hold the storage object
  // they passed in and read writes back off that same reference.
  const storage = opts.storage || {};
  if (!('td_gear_pack_strategy' in storage)) storage['td_gear_pack_strategy'] = 'recommended';
  const lastApiResult = opts.lastApiResult || null;
  const writes = {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); writes[k] = String(v); },
      removeItem(k) { delete storage[k]; writes[k] = null; },
    },
    lastApiResult: lastApiResult,
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      createElement() { return { id: '', textContent: '', appendChild() {} }; },
      getElementById() { return null; },
      querySelector() { return null; },
      head: { appendChild() {} },
    },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // Inject the canonical GearPackCore source before the widget so the
  // widget's `import { _getGhostPacked, ... }` resolves in the sandbox.
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort in tests */ }
  // GearPackRender (canonical _buildPackSummaryModalHtml for the Summary modal).
  try { vm.runInContext(stripEsm(renderSrc), sb); } catch (e) { /* best-effort in tests */ }
  // GearLogicCore (canonical UL targets). The widget imports GearLogicCore
  // directly, so stripEsm leaves the name unresolved and the real source must
  // be injected.
  try { vm.runInContext(stripEsm(gearLogicSrc), sb); } catch (e) { /* best-effort in tests */ }
  // card-toggle.mjs — must load BEFORE GearPackRender, which uses
  // `cardToggleButtonHtml` for the pack advisory's caption.
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* best-effort in tests */ }
  return { sandbox: sb, storage: storage, writes: writes };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearWeightWidget.mjs: static source check', (t) => {
    t.assert(/import \{[^}]*_getGhostPacked[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical ghost reader from /js/widgets/GearPackCore.mjs');
    t.assert(/import \{[^}]*gearPackChecklistMutation[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc)
      && !/\b_writeChecklist\s*\(/.test(mjsSrc)
      && /gearPackChecklistMutation\('packAll'\)/.test(mjsSrc)
      && /gearPackChecklistMutation\('unpackAll'\)/.test(mjsSrc),
      'routes Pack All and Unpack All through the canonical GearPackCore mutation seam');
    t.assert(/import \{[^}]*_readConfirmState[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _readConfirmState (Confirm CTA seam)');
    t.assert(/import \{[^}]*_persistConfirm[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _persistConfirm (Confirm CTA seam)');
    t.assert(/window\.mountGearWeightWidget\s*=/.test(mjsSrc), 'mount attached to window');
    t.assert(/window\.unmountGearWeightWidget\s*=/.test(mjsSrc), 'unmount attached to window');
    t.assert(/WidgetRegistry\.register\('GearWeight'/.test(mjsSrc), 'registry registration');
    t.assert(/td_gear_packed_missing/.test(coreSrc),
      'the canonical ghost-packed map reader (td_gear_packed_missing) lives in GearPackCore');
    t.assert(mjsSrc.indexOf('function _getGhostPacked') === -1,
      'the ghost reader is NOT duplicated in the widget (single source of truth)');
    t.assert(mjsSrc.indexOf('gw-ghost-warn') === -1 && mjsSrc.indexOf('_ghostWarnHtml') === -1,
      'the NOT-IN-CLOSET banner MOVED to the pack advisory — no second copy here');
    // Mockup v2 anatomy (user request: match the sidebar mockup).
    t.assert(/gw-bpw-hero/.test(mjsSrc), 'renders the BPW hero display (bpw-hero-display)');
    // Dedup audit (user): the ⚡ SUB-4.5KG flag, the DIALED UL/OVER UL/PACK
    // EMPTY head badge and the dialed tip repeated the 4.5 kg UL state — the
    // hero target-delta note is the single delta statement now. The UL badge
    // (user request, #56) is a COMPACT goal pill with a how-to-reach tooltip,
    // distinct from the removed duplicate chrome.
    t.assert(!/SUB-4\.5KG/.test(mjsSrc) && !/\.gw-status/.test(mjsSrc) && !/\.gw-bpw-flag/.test(mjsSrc),
      'the duplicated SUB-4.5KG flag / status badge CSS is gone');
    t.assert(/gw-note-under/.test(mjsSrc) && /gw-note-over/.test(mjsSrc),
      'the hero target-delta notes remain (single state statement)');
    // Audit O2: this card's target is the BASE pack weight, the Pack Weight
    // cards' target is the TOTAL packed weight (5.0 kg). The base target is no
    // longer a constant either — it is the SELECTED backpack's (comfort load,
    // else 100 g per litre), resolved through the SAME helper the advisory
    // beside it uses, so the two cards can never state different targets.
    t.assert(!/=\s*4500\b/.test(mjsSrc),
      'no assigned 4500 literal — the base-pack target comes from the selected pack');
    t.assert(/import \{[^}]*_bpTargetG[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'imports the shared target resolver from GearPackRender');
    t.assert(/var targetUl = _bpTargetG\(packedBp\)/.test(mjsSrc),
      'targets the packed backpack through _bpTargetG');
    t.assert(/targetKg = \(targetUl \/ 1000\)\.toFixed\(1\)/.test(mjsSrc),
      'the displayed target text is derived from the resolved target');
    t.assert(!/gw-bpw-badge/.test(mjsSrc),
      'no status pill — the target-delta note is the only statement of over/under');
    t.assert(/gw-wbars/.test(mjsSrc), 'renders the 3-segment weight bars stack');
    t.assert(/gw-progress-card/.test(mjsSrc), 'renders the pack progress card');
    t.assert(/data-gw-pack-all/.test(mjsSrc) && /data-gw-unpack-all/.test(mjsSrc),
      'Pack All / Unpack All buttons are wired');
    t.assert(/data-gw-confirm/.test(mjsSrc), 'Confirm CTA is wired');
    t.assert(/\.gw-confirm-lbl \{[\s\S]*?text-transform:uppercase/.test(mjsSrc),
      'confirm CTA label renders uppercase (user request)');
    // Summary button (user: "summary button doesn't work") — the old chain
    // called non-existent globals; it now opens the shared pack summary.
    t.assert(/import \{[^}]*_buildPackSummaryModalHtml[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'imports the canonical _buildPackSummaryModalHtml from GearPackRender');
    t.assert(!/globalOpenPackSummaryModal/.test(mjsSrc) && !/globalShowPackSummary/.test(mjsSrc) && !/td:pack-summary/.test(mjsSrc),
      'the dead global-open summary chain is gone');
    // Reskin (user request): hover-reactive styles + reduced-motion guard.
    t.assert(/\.gw-bpw-hero:hover/.test(mjsSrc) && /\.gw-card:hover/.test(mjsSrc) && /\.gw-wbar:hover/.test(mjsSrc),
      'hero, card and weight bars are reactive to hover');
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc),
      'CSS has a @media prefers-reduced-motion block');
    // BPW hero number: big mono display (stays on one line) + unit sits
    // beside it; the note below carries the target delta.
    t.assert(/\.gw-bpw-num[\s\S]*?font-size:30px/.test(mjsSrc),
      'BPW hero number uses the mockup big mono display');
    t.assert(/\.gw-bpw-value[\s\S]*?display:flex[\s\S]*?align-items:baseline/.test(mjsSrc),
      'hero number + kg unit sit on one baseline');
    t.assert(mjsSrc.indexOf("' gw-warn'") === -1 && mjsSrc.indexOf('" gw-warn"') === -1,
      'the empty-state value no longer emits class="gw-val gw-warn"');
    // Packed backpack on the hero (user request): avatar + capacity + the
    // pack's own weight, via the shared carry-item rule. The weight chip is
    // the number alone — the old "UL " prefix duplicated the hero badge.
    t.assert(/import \{[^}]*_isCarryItem[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _isCarryItem (same pack detection as the Edit Pack advisory)');
    t.assert(/import \{[^}]*_thumb[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the shared _thumb avatar fallback');
    t.assert(/import \{[^}]*_safeUrl[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports _safeUrl for any pack product image (http/https only)');
    t.assert(/function _packedBackpack\(/.test(mjsSrc) && /gw-bpw-pack-meta/.test(mjsSrc),
      'detects a packed backpack and renders the hero pack meta strip');
    t.assert(/\.gw-bpw-pack-av/.test(mjsSrc) && /\.gw-bpw-pack-cap/.test(mjsSrc) && /\.gw-bpw-pack-wt/.test(mjsSrc),
      'hero pack avatar + capacity + weight styles exist');
    t.assert(/\.gw-bpw-label \{/.test(mjsSrc) && !/gw-bpw-top/.test(mjsSrc),
      'the label stands alone on its row (its badge wrapper went with the badge)');
    t.assert(!/gw-bpw-pack-sep/.test(mjsSrc) && !/gw-bpw-pack-ul/.test(mjsSrc),
      'separator spans and the redundant UL chip class are gone (CSS gap + pack-wt)');
  });

  await tester.group('the card collapses on the CANONICAL toggle (one owner, one rule set)', (t) => {
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;

    // Same `.br-card-toggle` the Briefing / Active Trip / pack-advisory cards
    // use — one collapse pattern, one stylesheet rule, one wiring owner.
    t.assert(html.indexOf('class="br-card-toggle"') !== -1,
      'the weight card carries the CANONICAL .br-card-toggle, not a second pattern');
    t.assert(/import \{[^}]*cardToggleButtonHtml[^}]*wireCardToggle[^}]*\} from '\/js\/card-toggle\.mjs'/.test(mjsSrc),
      'both the markup and the wiring come from the shared owner (js/card-toggle.mjs)');
    t.assert(html.indexOf('class="br-card-toggle"') > html.indexOf('class="gw-head"')
      && html.indexOf('class="br-card-toggle"') < html.indexOf('class="gw-bpw-hero"'),
      'the toggle sits INSIDE the head, before the body it collapses');
    const label = /aria-label="([^"]*)"/.exec(html);
    t.assert(!!label && label[1].length > 0,
      'the toggle has a non-empty accessible name naming THIS card');
    t.assert(/key: 'td_gw_weight_card_expanded'/.test(mjsSrc) && /keep: '\.gw-head'/.test(mjsSrc),
      'its OWN storage key, and the head is the element spared while collapsed');

    // Behavioural, through the real owner (the harness has no DOM, so the
    // card is hand-built the way the Active Trip tests build theirs): a
    // collapsed card hides everything but its head, and the state survives
    // the re-render every pack change triggers — this card is rebuilt from
    // innerHTML on each mount, so a once-only wiring would spring open.
    function fakeCard() {
      const btn = { textContent: '', _attrs: {}, _handlers: {},
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        addEventListener(t, fn) { this._handlers[t] = fn; } };
      const mk = (cls) => ({
        classList: { contains: (c) => cls.indexOf(c) !== -1 },
        matches: (sel) => String(sel).split(',').some((p) => cls.indexOf(p.trim().replace(/^\./, '')) !== -1),
        style: {}
      });
      const children = [mk('gw-head'), mk('gw-bpw-hero'), mk('gw-progress-card')];
      return { children: children, btn: btn, card: { children: children, querySelector: (s) => (s === '.br-card-toggle' ? btn : null) } };
    }
    const f = fakeCard();
    t.assert(sb.sandbox.wireCardToggle(f.card, { card: f.card, key: 'td_gw_weight_card_expanded', keep: '.gw-head' }) === true,
      'the shared owner wires this card');
    t.assert(f.btn.textContent === '▾' && f.btn.getAttribute('aria-expanded') === 'true',
      'a MISSING key means expanded');
    f.btn._handlers.click({ stopPropagation() {} });
    t.assert(f.btn.textContent === '▸' && f.btn.getAttribute('aria-expanded') === 'false'
      && !f.children[0].style.display
      && f.children[1].style.display === 'none'
      && f.children[2].style.display === 'none',
      'collapsing hides the hero + progress card and KEEPS the head reachable');
    t.assert(sb.storage['td_gw_weight_card_expanded'] === '0',
      'the collapsed weight card persists under its own key');
    const f2 = fakeCard();
    sb.sandbox.wireCardToggle(f2.card, { card: f2.card, key: 'td_gw_weight_card_expanded', keep: '.gw-head' });
    t.assert(f2.btn.getAttribute('aria-expanded') === 'false' && f2.children[1].style.display === 'none',
      'a re-mounted card re-applies the stored collapsed state (numbers keep updating underneath)');
  });

  await tester.group('a WORN and a CONSUMABLE ghost land in their OWN bars (not the carry bar)', (t) => {
    // The breakdown's three bars are read from each row's type. `_withGhostRows`
    // rebuilds a packed placeholder from the ghost store, and it used to copy
    // only the name, the category and the weight — so the ghost's own
    // `weightType` was DROPPED, and a placeholder the user had explicitly
    // packed as Worn or Consumable fell through to the carry bar. Their grams
    // were in the card, in the wrong segment (user report: the Weight Breakdown
    // cannot show worn ghost items even when they are marked as such, nor the
    // consumables).
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Sun Hoody': true, 'Freeze-Dried Meal': true }),
        'td_gear_packed_missing': JSON.stringify({
          'Sun Hoody': { cat: 'Clothing', wt: 180, weightType: 'worn' },
          'Freeze-Dried Meal': { cat: 'Cook & Hydration', wt: 320, weightType: 'consumable' },
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    const barValue = (label) => {
      const at = html.indexOf(label);
      if (at === -1) return '';
      const seg = html.slice(at, at + 400);
      const m = seg.match(/([0-9,]+) g<\/span>/);
      return m ? m[1] : '';
    };
    t.assert(/NOT IN CLOSET|Sun Hoody/.test(html) || barValue('Worn &amp; Carried') !== '',
      'PRECONDITION: the ghosts are in the card at all');
    t.assert(barValue('Worn &amp; Carried') === '180',
      'the WORN ghost adds 180 g to the Worn bar (got ' + barValue('Worn &amp; Carried') + ' g)');
    t.assert(barValue('Consumables Food/Water') === '320',
      'the CONSUMABLE ghost adds 320 g to the Consumables bar (got ' + barValue('Consumables Food/Water') + ' g)');
    t.assert(barValue('Packable Base') === '1,200',
      'and neither one leaks into the carry bar (got ' + barValue('Packable Base') + ' g)');
    // The BPW hero is CARRY only (worn + consumable excluded) — so a ghost that
    // leaked into carry would have inflated it too. 1,200 g = the tent alone.
    t.assert(html.indexOf('>1.20</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'the BPW hero still counts the carry bar only — a worn ghost never inflates it');
  });

  await tester.group('a TYPED weight override moves this card\'s segments', (t) => {
    // The card read `item.weight` directly, so a weight the user typed into the
    // gear pack applied on every other surface and was silently dropped here —
    // the same pack weighed two different amounts depending on which card you
    // looked at. gearResolvedWeight is the one seam (typed override → row weight
    // → engine estimate).
    function mountWith(overrides) {
      const sb = buildSandbox({
        lastApiResult: {
          totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }],
        },
        storage: {
          'td_gear_checklist': JSON.stringify({ Tent: true }),
          'td_gear_packed_missing': JSON.stringify({}),
          'td_gear_pack_weight_overrides': JSON.stringify(overrides),
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearWeightWidget(slot);
      return slot._innerHTML;
    }
    const barValue = (html, label) => {
      const at = html.indexOf(label);
      if (at === -1) return '';
      const m = html.slice(at, at + 400).match(/([0-9,]+) g<\/span>/);
      return m ? m[1] : '';
    };

    const html = mountWith({ 'Tent': 900 });
    t.assert(barValue(html, 'Packable Base') === '900',
      'the typed override reaches the carry bar (got ' + barValue(html, 'Packable Base') + ' g)');
    t.assert(html.indexOf('>0.90</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'and the BPW hero, which measures the same carry grams');

    // A zero or negative override is not a usable weight; the seam falls
    // through to the row's own (the sibling readers guard on `> 0` too).
    const junk = mountWith({ 'Tent': 0 });
    t.assert(barValue(junk, 'Packable Base') === '1,200',
      'a 0 override falls through to the row weight, never zeroes the pack (got '
        + barValue(junk, 'Packable Base') + ' g)');
  });

  // The reported regression: a PACKED derived row carries no ghost. Pack All
  // deliberately never ghosts the plan-derived rows (a ghost rendered them
  // twice), so the checklist entry plus the mount's PUBLICATION are their only
  // form — and a list built from plan ∪ closet ∪ ghosts dropped their grams
  // from this card the moment they were ticked, while the progress pair beside
  // them counted the rows (user report: "I packed those elements, they are
  // consumables, but the Weight Breakdown is not showing that or counting
  // them, nor the summary").
  await tester.group('a PACKED derived row (published, no ghost) lands in the Consumables bar', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({
          Tent: true,
          'Water Carry 1.0L': true, 'Food Rations 0.28kg': true, 'Electrolyte Tabs x2': true,
        }),
        'td_gear_packed_missing': JSON.stringify({}),
      },
    });
    // Exactly what GearPackWidget publishes after drawing the rows — the
    // weight and the Counts-As travel with them (see _setRenderedExtraRows).
    sb.sandbox._setRenderedExtraRows([
      { name: 'Water Carry 1.0L', weight: 700, weightType: 'consumable', _derivedHydration: true },
      { name: 'Food Rations 0.28kg', weight: 280, weightType: 'consumable', _derivedHydration: true },
      { name: 'Electrolyte Tabs x2', weight: 10, weightType: 'consumable', _derivedHydration: true },
    ]);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    const barValue = (label) => {
      const at = html.indexOf(label);
      if (at === -1) return '';
      const seg = html.slice(at, at + 400);
      const m = seg.match(/([0-9,]+) g<\/span>/);
      return m ? m[1] : '';
    };
    t.assert(barValue('Consumables Food/Water') === '990',
      'the three packed derived rows add 990 g to the Consumables bar (got '
        + (barValue('Consumables Food/Water') || 'no value') + ' g)');
    t.assert(barValue('Packable Base') === '1,200',
      'their grams never leak into the carry bar (got ' + barValue('Packable Base') + ' g)');
    t.assert(html.indexOf('>1.20</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'the BPW hero still counts the carry bar only (1.20 kg = the tent alone)');
    t.assert(html.indexOf('4 of 4 Packed (100%)') !== -1,
      'the progress pair beside the bars counts the same rows (4 of 4)');
    // And a row that was NEVER packed stays weightless advice: the same
    // publication with only Tent ticked must not claim any consumable grams.
    const unpackedSb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_gear_packed_missing': JSON.stringify({}),
      },
    });
    unpackedSb.sandbox._setRenderedExtraRows([
      { name: 'Water Carry 1.0L', weight: 700, weightType: 'consumable', _derivedHydration: true },
    ]);
    vm.runInContext(stripEsm(mjsSrc), unpackedSb.sandbox);
    const slot2 = buildMockSlot();
    unpackedSb.sandbox.window.mountGearWeightWidget(slot2);
    const html2 = slot2._innerHTML;
    const at2 = html2.indexOf('Consumables Food/Water');
    const seg2 = at2 === -1 ? '' : html2.slice(at2, at2 + 400);
    const m2 = seg2.match(/([0-9,]+) g<\/span>/);
    t.assert(m2 && m2[1] === '0',
      'an UNPACKED derived row adds no grams — it is advice, not weight (got '
        + (m2 ? m2[1] : 'no value') + ' g)');
  });

  await tester.group('the WHOLE plan counts once — its water in, its two water shares out', (t) => {
    // User report 2026-12-13: "in the weight breakdown the water is not counted
    // perhaps, make sure we count the whole hydration and nutrition group
    // (don't count twice the pet water or water for cooking as it is already
    // added to the water carry)". The card read the plan MIRROR alone, so a
    // trip whose plan lived in the checklist counted its meals and none of its
    // water.
    // The bar states grams under a kilo and kilos above it (`_fmtWt`), so the
    // test reads the bar's own value span rather than a fixed unit.
    const barOf = (html, label) => {
      const at = html.indexOf(label);
      if (at === -1) return '';
      const seg = html.slice(at, at + 400);
      const m = seg.match(/gw-wbar-val">([^<]+)</);
      return m ? m[1].trim() : '';
    };
    const mountWith = (storage, extra, list) => {
      const sb = buildSandbox({ storage: storage, lastApiResult: list ? { totalList: list } : null });
      if (extra) extra(sb);
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearWeightWidget(slot);
      return slot._innerHTML;
    };
    const TENT = { name: 'Tent', weight: 1200, weightType: 'carry' };

    // The plan as the trip states it: three meals, the water carry, the tabs,
    // the animals' food — plus the two SHARES the plan prints under Water Carry.
    const html = mountWith({
      'td_gear_checklist': JSON.stringify({}),
      'td_gear_packed_missing': JSON.stringify({}),
      'td_gear_plan_rows': JSON.stringify([
        { d: 'Porridge in a cup', w: 90 },
        { d: 'Trail mix & jerky', w: 280 },
        { d: 'Chocolate milk & dried banana', w: 220 },
        { d: 'Water Carry 1.0L', w: 1000 },
        { d: 'Cook & soak water 0.3L', w: 300 },
        { d: 'Pet Water 0.1L', w: 100 },
        { d: 'Electrolyte Tabs x2', w: 10 },
        { d: 'Pet Food 0.02kg', w: 20 },
      ]),
    });
    t.assert(barOf(html, 'Consumables Food/Water') === '1.62 kg',
      'THE REPORT: meals 590 + water 1,000 + tabs 10 + pet food 20 = 1.62 kg (got '
        + (barOf(html, 'Consumables Food/Water') || 'no value') + ')');
    t.assert(barOf(html, 'Consumables Food/Water') !== '2.02 kg',
      'and the two water shares are NOT added on top of the water carry');

    // The same plan held by the CHECKLIST's own rows (an older build wrote
    // them): this surface counted none of its water before.
    const inChecklist = mountWith({
      'td_gear_checklist': JSON.stringify({}),
      'td_gear_packed_missing': JSON.stringify({}),
    }, null, [
      TENT,
      { name: 'Water Carry 1.0L', weight: 1000, weightType: 'consumable' },
      { name: 'Cook & soak water 0.3L', weight: 300, weightType: 'consumable' },
      { name: 'Electrolyte Tabs x2', weight: 10, weightType: 'consumable' },
      { name: 'Pet Food 0.02kg', weight: 20, weightType: 'consumable' },
    ]);
    t.assert(barOf(inChecklist, 'Consumables Food/Water') === '1.03 kg',
      'a plan held by the list counts its water once, and never its cook-water share (got '
        + (barOf(inChecklist, 'Consumables Food/Water') || 'no value') + ')');

    // …and a PACKED plan row is not counted twice: once in the checklist loop,
    // once in the plan block.
    const packed = mountWith({
      'td_gear_checklist': JSON.stringify({ 'Water Carry 1.0L': true }),
      'td_gear_packed_missing': JSON.stringify({}),
      'td_gear_plan_rows': JSON.stringify([{ d: 'Water Carry 1.0L', w: 1000 }]),
    }, (sb) => sb.sandbox._setRenderedExtraRows([
      { name: 'Water Carry 1.0L', weight: 1000, weightType: 'consumable', _derivedHydration: true },
    ]), [TENT, { name: 'Water Carry 1.0L', weight: 1000, weightType: 'consumable' }]);
    t.assert(barOf(packed, 'Consumables Food/Water') === '1.00 kg',
      'a PACKED water row is counted once, not once per source (got '
        + (barOf(packed, 'Consumables Food/Water') || 'no value') + ')');
  });

  await tester.group('mount renders the mockup v2 anatomy (BPW hero + bars + progress + CTA)', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
          { name: 'Fuel', weight: 300, weightType: 'consumable' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true, Jacket: true, Fuel: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Weight Breakdown') !== -1, 'renders the card title');
    // BPW hero: carry weight only (worn + consumable excluded).
    t.assert(html.indexOf('Base Pack Weight (BPW)') !== -1, 'renders the BPW hero label');
    t.assert(html.indexOf('>1.20</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'BPW hero shows 1.20 kg (1200 g carry only)');
    t.assert(html.indexOf('gw-bpw-num') !== -1, 'renders the big BPW number');
    t.assert(html.indexOf('SUB-4.5KG') === -1 && html.indexOf('gw-bpw-flag') === -1,
      'no duplicated ⚡ SUB-4.5KG flag / legacy badge');
    t.assert(html.indexOf('gw-bpw-badge') === -1 && html.indexOf('gw-bpw-top') === -1,
      'no status pill and no pill wrapper — the note is the one state statement');
    t.assert(html.indexOf('3300 g under the 4.5 kg target') !== -1,
      'hero note states the delta and the target once (3300 g under the 4.5 kg target)');
    t.assert(html.indexOf('UL Dialed') === -1 && html.indexOf('High mobility secured') === -1,
      'the repeating dialed tip is gone (hero note already says it)');
    // 3 segment weight bars.
    t.assert(html.indexOf('Packable Base') !== -1, 'renders the Packable Base bar');
    t.assert(html.indexOf('Worn &amp; Carried') !== -1, 'renders the Worn & Carried bar');
    t.assert(html.indexOf('Consumables Food/Water') !== -1, 'renders the Consumables bar');
    t.assert(html.indexOf('1.20 kg') !== -1, 'base bar value = 1.20 kg');
    t.assert(html.indexOf('400 g') !== -1, 'worn bar value = 400 g');
    t.assert(html.indexOf('300 g') !== -1, 'consumable bar value = 300 g');
    t.assert(html.indexOf('gw-wbar-fill') !== -1, 'weight bars render gradient fills');
    // Pack progress card: 3 of 3 packed.
    t.assert(html.indexOf('3 of 3 Packed (100%)') !== -1, 'progress status = 3 of 3 Packed (100%)');
    t.assert(html.indexOf('Pack All') !== -1 && html.indexOf('Unpack All') !== -1,
      'renders Pack All / Unpack All buttons');
    // Order + badges (user request): Summary LAST; Pack/Unpack carry
    // gw-pp-badge counters; Summary is a list viewer with no badge.
    const actI = html.indexOf('gw-pp-actions');
    const pAll = html.indexOf('data-gw-pack-all', actI);
    const uAll = html.indexOf('data-gw-unpack-all', actI);
    const sum = html.indexOf('data-gw-summary', actI);
    t.assert(pAll !== -1 && uAll !== -1 && sum !== -1 && pAll < uAll && uAll < sum,
      'action order is Pack All → Unpack All → Summary (Summary last)');
    t.assert(/data-gw-pack-all[\s\S]*?gw-pp-badge/.test(html.slice(actI))
      && /data-gw-unpack-all[\s\S]*?gw-pp-badge/.test(html.slice(actI)),
      'Pack All + Unpack All carry count badges');
    const sumBtnEnd = html.indexOf('</button>', sum);
    t.assert(sum !== -1 && sumBtnEnd !== -1
      && html.slice(sum, sumBtnEnd).indexOf('gw-pp-badge') === -1,
      'Summary does not carry a count badge');
    t.assert(html.indexOf('&#9989; Pack All') === -1
      && html.indexOf('&#128260; Unpack All') === -1
      && html.indexOf('&#128203; Summary') === -1
      && html.indexOf('🎒 Pack All') === -1
      && html.indexOf('📋 Summary') === -1,
      'pack action labels do not stack duplicate emoji icons');
    // Confirm CTA: fully packed → locked dialed state.
    t.assert(html.indexOf('Confirm gear packed (3/3)') !== -1, 'full pack → Confirm gear packed CTA');
    t.assert(html.indexOf('gw-confirm-btn dialed') !== -1, 'full pack → dialed (emerald) CTA state');
    t.assert(html.indexOf('gw-confirm-btn warning') === -1, 'full pack → NOT the warning state');
    // The action buttons must not LOOK disabled while they are live. Their base
    // was rgba(255,255,255,0.05) on a 0.1 border in --text-secondary — the same
    // treatment the advice card identified as the disabled look (spec §9.1o) —
    // and the modal disables its four buttons INDEPENDENTLY, so the group class
    // could not carry the fix. Each role states its own instead.
    t.assert(/class="gw-pack-btn gw-pack-btn--write" data-gw-pack-all/.test(html),
      'Pack All carries the write treatment (it is the forward change)');
    t.assert(/class="gw-pack-btn gw-pack-btn--reverse" data-gw-unpack-all/.test(html),
      'Unpack All carries the reverse treatment (it undoes)');
    t.assert(/class="gw-pack-btn" data-gw-summary/.test(html),
      'Summary stays on the plain raised surface — a viewer, not a write');
    // The card's SHAPE is the checklist footer's (user request: "the layout
    // should be similar … the gear pack checklist footer wins"): a state line
    // carrying the sentence AND the bar, then one actions line carrying the bulk
    // pair, the viewer and the confirm — not a third row for the CTA.
    const stateLine = html.slice(html.indexOf('gw-pp-line--state'),
      html.indexOf('gw-pp-line--acts'));
    t.assert(stateLine.indexOf('gw-pp-status') !== -1 && stateLine.indexOf('gw-pp-track') !== -1,
      'line 1 states the sentence and the bar together (got ' + stateLine.slice(0, 120) + ')');
    const actsLine = html.slice(html.indexOf('gw-pp-line--acts'), html.indexOf('</button>', html.indexOf('data-gw-confirm')));
    t.assert(actsLine.indexOf('gw-pp-actions') !== -1 && actsLine.indexOf('data-gw-confirm') !== -1,
      'line 2 carries the bulk pair, the viewer and the confirm');
    t.assert(html.indexOf('gw-confirm-wrap') === -1 && html.indexOf('gw-confirm-subtext') === -1,
      'and the CTA no longer sits in its own stacked block with a caption under it');
    t.assert(/data-gw-confirm title="Locks in your checklist and unlocks Start Trip\."/.test(html),
      'its explanation travels in the tooltip, the way the checklist footer states it');
    // Anchored on the rule's opening quote: an unanchored `\.gw-pack-btn \{`
    // also matches the `.gw-pp-actions.is-disabled .gw-pack-btn {` rule that is
    // written ABOVE it, and read the wrong declaration.
    const btnCss = /('\.gw-pack-btn \{[^}]*\})/.exec(mjsSrc);
    t.assert(!!btnCss && btnCss[1].indexOf('--text-primary') !== -1
      && !/background:rgba\(255,255,255,0\.05\)/.test(btnCss[1]),
      'the ENABLED base is a raised surface in primary text, not the old grey '
        + '(got: ' + (btnCss && btnCss[1]) + ')');
    const disCss = /('\.gw-pack-btn:disabled\s*,[^']*')/.exec(mjsSrc);
    t.assert(!!disCss && disCss[1].indexOf('--text-tertiary') !== -1,
      'a disabled button states itself, so one dead button cannot wear the live treatment');
  });

  await tester.group('empty pack keeps the normal confirm (pack is optional, no amber)', (t) => {
    // Nothing packed -> the progress bar is 0% and the confirm CTA stays the
    // NORMAL green confirm. There is no amber "must pack first" state: the
    // gear pack is optional, so confirming an empty pack is legitimate (user
    // request: "we can confirm gear with 0 items, this is optional, not
    // mandatory, remove the 1 element must be packed validation"). The PACK
    // EMPTY head badge was removed in the dedup audit (progress + tip carry
    // the empty state).
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {}, // nothing packed
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('PACK EMPTY') === -1,
      'empty pack → no PACK EMPTY badge (dedup — progress row + tip carry it)');
    t.assert(html.indexOf('gw-note-warn') === -1, 'empty pack → no gw-note-warn rendered');
    t.assert(html.indexOf('0 of 1 Packed (0%)') !== -1, 'empty pack → progress 0 of 1 Packed (0%)');
    t.assert(html.indexOf('Confirm gear packed (0/1)') !== -1, 'empty pack → Confirm CTA says Confirm gear packed (0/1)');
    t.assert(html.indexOf('gw-confirm-btn dialed') !== -1
      && html.indexOf('gw-confirm-btn warning') === -1,
      'empty pack → Confirm CTA is the normal green confirm, NOT the amber warning state');
    t.assert(html.indexOf('gw-tip-warn') === -1,
      'empty pack → no tip here any more; the warn treatment belongs to the pack advisory card');
    t.assert(html.indexOf('gw-warn') === -1,
      'empty pack → NO legacy gw-warn pill class on a value (user request)');
    t.assert(html.indexOf('DIALED UL') === -1 && html.indexOf('SUB-4.5KG') === -1,
      'empty pack → no misleading Dialed badge / flag');
    t.assert(html.indexOf('gw-bpw-badge') === -1,
      'empty pack → the UL status badge is hidden (nothing to evaluate yet)');
    t.assert(html.indexOf('gw-bpw-note') === -1 || !/gw-bpw-note">\s*<\/div>/.test(html),
      'empty pack → no empty note wrapper div');

    // Contrast: a packed item drops the warning (badge returns to under/over).
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearWeightWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('PACK EMPTY') === -1 && slot2._innerHTML.indexOf('Pack is empty') === -1,
      'packed item → no amber empty warning');

    t.assert(slot2._innerHTML.indexOf('1 of 1 Packed (100%)') !== -1,
      'packed item → progress 1 of 1');
  });

  await tester.group('packed backpack on the BPW hero (avatar + capacity + pack weight)', (t) => {
    // Packed backpack with capacity + photo: hero grows has-pack, shows the
    // avatar, the litre chip and the pack's own weight.
    const packedSb = buildSandbox({
      lastApiResult: {
        totalList: [
          {
            name: 'Osprey Exos 58',
            weight: 1530,
            weightType: 0,
            isBackpack: true,
            capacityL: 58,
            imageUrl: 'https://cdn.example.com/exos58.jpg',
          },
          { name: 'Tent', weight: 1200, weightType: 'carry' },
        ],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Osprey Exos 58': true, Tent: true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), packedSb.sandbox);
    const packedSlot = buildMockSlot();
    packedSb.sandbox.window.mountGearWeightWidget(packedSlot);
    const packedHtml = packedSlot._innerHTML;
    t.assert(packedHtml.indexOf('gw-bpw-hero has-pack') !== -1,
      'packed backpack → hero carries has-pack');
    t.assert(packedHtml.indexOf('gw-bpw-pack-av has-img') !== -1
      && packedHtml.indexOf('src="https://cdn.example.com/exos58.jpg"') !== -1,
      'avatar prefers the pack product image when http(s) is present');
    t.assert(packedHtml.indexOf('data-gw-bpw-pack="1"') !== -1,
      'hero meta strip is present (data-gw-bpw-pack)');
    t.assert(packedHtml.indexOf('Osprey Exos 58') !== -1,
      'meta line names the packed backpack');
    t.assert(packedHtml.indexOf('58 L') !== -1,
      'meta line states the pack capacity');
    t.assert(/gw-bpw-pack-wt[^>]*>1\.53 kg</.test(packedHtml)
      || (packedHtml.indexOf('1.53 kg') !== -1 && packedHtml.indexOf('UL 1.53 kg') === -1),
      'meta line states the pack weight (item.weight) without a redundant UL prefix');
    t.assert(packedHtml.indexOf('gw-bpw-pack-cap') !== -1 && packedHtml.indexOf('gw-bpw-pack-wt') !== -1,
      'capacity + weight chips use their dedicated classes');
    t.assert(packedHtml.indexOf('gw-bpw-pack-sep') === -1,
      'separators are CSS gap, not dotted spans');

    // UNPACKED BACKPACK STILL STATES ITSELF (user request 2026-12-13: "even if
    // we don't pack this, we need to load the info of this pack in the weight
    // breakdown"). The hero names the pack the LIST carries; the tick is a
    // separate fact, so the avatar, the litres and the pack weight stay.
    const clearSb = buildSandbox({
      lastApiResult: {
        totalList: [{
          name: 'Osprey Exos 58',
          weight: 1530,
          weightType: 0,
          isBackpack: true,
          capacityL: 58,
        }],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Osprey Exos 58': false }) },
    });
    vm.runInContext(stripEsm(mjsSrc), clearSb.sandbox);
    const clearSlot = buildMockSlot();
    clearSb.sandbox.window.mountGearWeightWidget(clearSlot);
    const clearHtml = clearSlot._innerHTML;
    t.assert(clearHtml.indexOf('gw-bpw-hero has-pack') !== -1,
      'an unpacked pack on the list still states the pack on the hero');
    t.assert(clearHtml.indexOf('data-gw-bpw-pack') !== -1
      && clearHtml.indexOf('gw-bpw-pack-av') !== -1
      && clearHtml.indexOf('Osprey Exos 58') !== -1
      && clearHtml.indexOf('58 L') !== -1,
      'unpacked pack → avatar and meta strip (name + capacity) stay');

    // Name-only pack (no capacity, no photo): emoji avatar + weight only —
    // never invent a litre figure.
    const nameOnlySb = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Granite Peak Backpack', weight: 900, weightType: 'carry' }],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Granite Peak Backpack': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), nameOnlySb.sandbox);
    const nameSlot = buildMockSlot();
    nameOnlySb.sandbox.window.mountGearWeightWidget(nameSlot);
    const nameHtml = nameSlot._innerHTML;
    t.assert(nameHtml.indexOf('gw-bpw-hero has-pack') !== -1
      && nameHtml.indexOf('gw-bpw-pack-av') !== -1
      && nameHtml.indexOf('has-img') === -1,
      'name-only pack → emoji avatar (no product image)');
    t.assert(nameHtml.indexOf('&#127890;') !== -1 || nameHtml.indexOf('🎒') !== -1
      || /gw-bpw-pack-av[^>]*>[^<]*pack/i.test(nameHtml) || nameHtml.indexOf('gw-bpw-pack-av') !== -1,
      'emoji avatar renders for a pack name (shared _thumb)');
    t.assert((nameHtml.indexOf('900 g') !== -1 || nameHtml.indexOf('0.90 kg') !== -1)
      && nameHtml.indexOf('UL 900 g') === -1,
      'weight chip still states the item weight (no UL prefix)');
    t.assert(!/gw-bpw-pack-cap/.test(nameHtml),
      'no capacity chip when the item carries no capacityL');

    // A name-only pack that STATES its size is measured; a hip belt no longer
    // stands in for the trip's pack when the pack is also on the checklist
    // (user report 2026-11-20: a 150 g running belt headlined a 2.31 kg pack).
    const loneBeltSb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Running Belt 1 L', weight: 150, category: 'Backpack 🎒', isBackpack: true }] },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Running Belt 1 L': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), loneBeltSb.sandbox);
    const loneBeltSlot = buildMockSlot();
    loneBeltSb.sandbox.window.mountGearWeightWidget(loneBeltSlot);
    const loneBeltHtml = loneBeltSlot._innerHTML;
    t.assert(loneBeltHtml.indexOf('gw-bpw-pack-cap') !== -1 && loneBeltHtml.indexOf('1 L') !== -1,
      'a pack whose NAME states its size states it (1 L) — nothing invented, nothing hidden');

    const twoPacksSb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Running Belt 1 L', weight: 150, category: 'Backpack 🎒', isBackpack: true },
          { name: 'Kestrel 28', weight: 1200, isBackpack: true, capacityL: 28 },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Running Belt 1 L': true, 'Kestrel 28': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), twoPacksSb.sandbox);
    const twoPacksSlot = buildMockSlot();
    twoPacksSb.sandbox.window.mountGearWeightWidget(twoPacksSlot);
    const twoPacksHtml = twoPacksSlot._innerHTML;
    t.assert(twoPacksHtml.indexOf('Kestrel 28') !== -1 && twoPacksHtml.indexOf('Running Belt 1 L') === -1,
      'the hero names the pack that can carry the load, not the hip belt');

    // Non-backpack-only pack: Tent alone never grows has-pack.
    const noBpSb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), noBpSb.sandbox);
    const noBpSlot = buildMockSlot();
    noBpSb.sandbox.window.mountGearWeightWidget(noBpSlot);
    t.assert(noBpSlot._innerHTML.indexOf('gw-bpw-hero has-pack') === -1
      && noBpSlot._innerHTML.indexOf('data-gw-bpw-pack') === -1,
      'no backpack on the checklist → hero unchanged');
  });

  await tester.group('the hero names a pack that is ON this trip\'s checklist (never a closet-only one)', (t) => {
    // User report 2026-12-13: the hero stated "Waist Black Sport Belt · 48 L ·
    // 86 g" while the gear checklist held only a different belt. The card's
    // item list is the gear UNIVERSE (plan ∪ the whole owned closet), so the
    // unticked-pack fallback answered with any carry item the user owns — a bag
    // that appears on no checklist row stated its litres as the trip's pack.
    // The pack must be a row of THIS trip's list: ticked OR added-but-unticked.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Waist Black Sport Belt', weight: 86, category: 'Backpack \uD83C\uDF92', isBackpack: true, capacityL: 48, imageUrl: 'https://cdn.example.com/belt.jpg' },
          { name: 'Invisible Travel Waist Belt', weight: 26, category: 'Backpack \uD83C\uDF92' },
          { name: 'Tent', weight: 1200, weightType: 'carry' },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Invisible Travel Waist Belt': false, Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Waist Black Sport Belt') === -1,
      'a closet pack that is on NO checklist row never headlines the hero');
    t.assert(html.indexOf('gw-bpw-hero has-pack') === -1 && html.indexOf('data-gw-bpw-pack') === -1,
      'no pack on the checklist → the hero states no pack');
    t.assert(html.indexOf('gw-bpw-pack-cap') === -1 && html.indexOf('48 L') === -1,
      'no capacity is borrowed from the off-list pack');

    // The pack the LIST does state still answers while it is unticked, and it
    // beats the off-list bag even though that bag states more litres.
    const sbOn = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Waist Black Sport Belt', weight: 86, category: 'Backpack \uD83C\uDF92', isBackpack: true, capacityL: 48 },
          { name: 'Kestrel 28', weight: 1200, isBackpack: true, capacityL: 28 },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Kestrel 28': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbOn.sandbox);
    const slotOn = buildMockSlot();
    sbOn.sandbox.window.mountGearWeightWidget(slotOn);
    const htmlOn = slotOn._innerHTML;
    t.assert(htmlOn.indexOf('gw-bpw-hero has-pack') !== -1
      && htmlOn.indexOf('Kestrel 28') !== -1
      && htmlOn.indexOf('28 L') !== -1,
      'an added-but-unticked pack on the list still states itself');
    t.assert(htmlOn.indexOf('Waist Black Sport Belt') === -1,
      'the off-list 48 L belt does not out-rank the pack this trip carries');
  });

  await tester.group('closet fallback: packed closet items count on the Active Trip view (no lastApiResult)', (t) => {
    // User report: "Pack is empty" always showed even with items packed.
    // window.lastApiResult.totalList is a Plan-Trip dashboard global — on the
    // Active Trip view it is absent, so the card used to resolve [] and flag
    // an empty pack. The card now falls back to the owned closet (the same
    // source GearPackWidget uses) so packed closet items are counted.
    const sb = buildSandbox({
      // NO lastApiResult — Active Trip view
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
          { name: 'Fuel', weight: 300, weightType: 'consumable' },
        ]),
        'td_gear_checklist': JSON.stringify({ Tent: true, Jacket: true, Fuel: true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Pack is empty') === -1,
      'packed closet items → NO "Pack is empty" warning');
    t.assert(html.indexOf('PACK EMPTY') === -1,
      'packed closet items → no PACK EMPTY badge');
    t.assert(html.indexOf('>1.20</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'BPW hero = 1.20 kg from the closet (carry only)');
    t.assert(html.indexOf('3 of 3 Packed (100%)') !== -1,
      'progress counts the 3 packed closet items');
    t.assert(html.indexOf('Weight Breakdown') !== -1,
      'card still renders');

    // The EMPTY state is now "the trip has no gear at all" — no closet, no
    // plan, no checklist. A closet item the user has not packed is a REAL,
    // actionable row ("0 of 1 Packed"), not a vacant 0/0: that is the point of
    // the count covering the pack list (user report: the badge counted only
    // the recommended items while the list showed the closet rows they had
    // ticked). The 0/0 guard below is therefore kept for a genuinely empty
    // trip, and the old "a closet is not a checklist" premise is retired.
    const sbEmpty = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1200, weightType: 'carry' }]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slot2 = buildMockSlot();
    sbEmpty.sandbox.window.mountGearWeightWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gw-tip-warn') === -1,
      'nothing packed (even with a closet) states its empty-load advice in the advisory card, not here');
    t.assert(slot2._innerHTML.indexOf('0 of 0 Packed (0%)') === -1,
      'an unpacked closet item is never a vacant 0 of 0 row');
    t.assert(slot2._innerHTML.indexOf('0 of 1 Packed (0%)') !== -1,
      'an unpacked closet item is a REAL row: the closet is part of the trip list');
    t.assert(slot2._innerHTML.indexOf('No items in your checklist yet') === -1,
      'a closet item means the trip is not empty, so the empty copy stays off');

    // The genuinely empty trip: no closet, no plan, no checklist. The row names
    // what is missing, the confirm CTA drops its pair, and the actions have no
    // subject at all (user request: "class=\"gw-pp-actions\" disable this if no
    // items are in our gear checklist yet").
    const sbNothing = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sbNothing.sandbox);
    const slotNothing = buildMockSlot();
    sbNothing.sandbox.window.mountGearWeightWidget(slotNothing);
    t.assert(slotNothing._innerHTML.indexOf('No items in your checklist yet') !== -1,
      'a trip with no gear at all names what is missing in the progress row');
    t.assert(slotNothing._innerHTML.indexOf('gw-confirm-lbl">Confirm gear packed<') !== -1
      && slotNothing._innerHTML.indexOf('(0/0)') === -1,
      'the confirm CTA states the action without a vacant pair');
    const actionsHtml = /<div class="gw-pp-actions[^>]*>([\s\S]*?)<\/div>/.exec(slotNothing._innerHTML);
    const groupTag = /<div class="gw-pp-actions[^"]*"[^>]*>/.exec(slotNothing._innerHTML);
    t.assert(!!groupTag && groupTag[0].indexOf('is-disabled') !== -1,
      'a trip with no gear at all marks the action group disabled (got ' + (groupTag && groupTag[0]) + ')');
    t.assert(!!groupTag && groupTag[0].indexOf('Add gear in Edit Pack to pack a list first') !== -1,
      'and the group states why it is disabled');
    t.assert(!!actionsHtml && (actionsHtml[1].match(/ disabled /g) || []).length === 3,
      'all three buttons carry the real disabled attribute ('
        + (actionsHtml ? (actionsHtml[1].match(/ disabled /g) || []).length : 'no-group') + '/3)');
    t.assert(!!actionsHtml && (actionsHtml[1].match(/aria-disabled="true"/g) || []).length === 3,
      'and announce it to assistive tech');

    // The SAME card with a checklist entry keeps them enabled — `emptyPack`
    // (nothing PACKED yet) is exactly the state Pack All exists for.
    const sbUnpacked = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1200, weightType: 'carry' }]),
        'td_gear_checklist': JSON.stringify({ Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbUnpacked.sandbox);
    const slot3 = buildMockSlot();
    sbUnpacked.sandbox.window.mountGearWeightWidget(slot3);
    t.assert(slot3._innerHTML.indexOf('is-disabled') === -1 && slot3._innerHTML.indexOf(' disabled ') === -1,
      'one checklist entry (nothing packed yet) leaves the actions clickable');

    // The pack LIST decides the denominator (user report: the badge counted
    // only the recommended items). One packed item out of a 3-item trip reads
    // 1 of 3 — the number now describes the rows the user can see and tick.
    const sbOneOfOne = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
          { name: 'Fuel', weight: 300, weightType: 'consumable' },
        ]),
        'td_gear_checklist': JSON.stringify({ Tent: true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbOneOfOne.sandbox);
    const slotOneOfOne = buildMockSlot();
    sbOneOfOne.sandbox.window.mountGearWeightWidget(slotOneOfOne);
    t.assert(slotOneOfOne._innerHTML.indexOf('1 of 3 Packed (33%)') !== -1
      && slotOneOfOne._innerHTML.indexOf('Confirm gear packed (1/3)') !== -1,
      'a 3-item trip with 1 item packed reads 1 of 3 (the count matches the visible list)');
    t.assert(slotOneOfOne._innerHTML.indexOf('data-gw-pack-all') !== -1
      && slotOneOfOne._innerHTML.indexOf('>Pack All<') !== -1
      && slotOneOfOne._innerHTML.indexOf('<span class="gw-pp-badge" aria-hidden="true">2</span>') !== -1,
      'Pack All counts the 2 remaining rows of that same list');

    // An added-but-unpacked row (the planner writes FALSE) counts in the total
    // and not in the packed count — that is what makes the pair informative.
    const sbAdded = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1200, weightType: 'carry' }]),
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Food Rations 0.50kg': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbAdded.sandbox);
    const slotAdded = buildMockSlot();
    sbAdded.sandbox.window.mountGearWeightWidget(slotAdded);
    t.assert(slotAdded._innerHTML.indexOf('1 of 2 Packed (50%)') !== -1
      && slotAdded._innerHTML.indexOf('Confirm gear packed (1/2)') !== -1,
      'an added-not-packed checklist row is in the total, not in the packed count (1 of 2)');
  });

  await tester.group('packed state resolves through the canonical name key (audit O4)', (t) => {
    // The checklist is keyed by the name an item was packed under; this card's
    // item list is plan ∪ closet, so the same item can arrive under a twin name
    // (emoji suffix / case / punctuation). A raw `packed[name] === true` lookup
    // read it as UNPACKED here while the checklist row showed ticked.
    const MUT = 'td_gear_checklist';

    // Checklist key carries the emoji; the listed closet name does not.
    const sbEmojiKey = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', weight: 500, weightType: 'carry' }]),
        [MUT]: JSON.stringify({ 'Puffy Jacket 🧥': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmojiKey.sandbox);
    const slotEmojiKey = buildMockSlot();
    sbEmojiKey.sandbox.window.mountGearWeightWidget(slotEmojiKey);
    t.assert(slotEmojiKey._innerHTML.indexOf('Pack is empty') === -1,
      'emoji-suffixed checklist key still counts the item (no "Pack is empty")');
    t.assert(slotEmojiKey._innerHTML.indexOf('>0.50</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'BPW hero = 0.50 kg — the packed item is in the carry total');
    t.assert(slotEmojiKey._innerHTML.indexOf('1 of 1 Packed (100%)') !== -1,
      'progress reads 1 of 1 Packed');

    // Reverse: the listed name carries the emoji, the checklist key does not.
    const sbEmojiName = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket 🧥', weight: 500, weightType: 'carry' }]),
        [MUT]: JSON.stringify({ 'Puffy Jacket': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmojiName.sandbox);
    const slotEmojiName = buildMockSlot();
    sbEmojiName.sandbox.window.mountGearWeightWidget(slotEmojiName);
    t.assert(slotEmojiName._innerHTML.indexOf('Pack is empty') === -1,
      'emoji-suffixed ITEM name still resolves the plain checklist key (no "Pack is empty")');
    t.assert(slotEmojiName._innerHTML.indexOf('>0.50</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'reverse direction: BPW hero = 0.50 kg, the item is in the carry total');

    // Guard: normalization must not over-match unrelated items.
    const sbOther = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent 2', weight: 1200, weightType: 'carry' }]),
        [MUT]: JSON.stringify({ Tent: true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbOther.sandbox);
    const slotOther = buildMockSlot();
    sbOther.sandbox.window.mountGearWeightWidget(slotOther);
    t.assert(slotOther._innerHTML.indexOf('>0.00</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'a DIFFERENT item name (Tent 2 vs Tent) contributes NO packed weight');
    t.assert(slotOther._innerHTML.indexOf('1 of 2 Packed (50%)') !== -1,
      'the two names stay two rows and only the packed one counts (no over-match)');

    // The card must not look the packed flag up by raw name again.
    t.assert(mjsSrc.indexOf('packed[name] === true') === -1 && mjsSrc.indexOf('packed[hName]') === -1,
      'no raw packed-name lookup remains in the widget (goes through _packedKeyHas)');
    t.assert(/import \{[^}]*_packedKeySet[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _packedKeySet from GearPackCore');
  });

  await tester.group('the Base Pack Weight advice has ONE home — the pack advisory card', (t) => {
    // This card used to own the advice behind a ⓘ popover, which said the
    // same thing as the pack advisory card rendered directly beneath it in the
    // Edit Pack modal ("select items in the checklist to calculate your Base
    // Pack Weight…"). The advice moved into that card; what stays here is what
    // only this card can state — the BPW figure, the UL badge and the one
    // target-delta note (user: "integrate… so we only have the latter").
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 6000, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({ wire: true });
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gw-bpw-info') === -1 && html.indexOf('data-gw-bpw-info-pop') === -1
      && html.indexOf('gw-bpw-info') === -1 && html.indexOf('gw-tip') === -1,
      'no ⓘ affordance, no tip popover and no tip styling hooks in the weight card');
    t.assert(html.indexOf('Select items in the checklist') === -1
      && html.indexOf('Only worn / consumable gear packed') === -1
      && html.indexOf('Heaviest carry') === -1
      && html.indexOf('Over the UL target') === -1,
      'none of the four advice states is restated here — they are the advisory card\'s chips');
    t.assert(html.indexOf('gw-bpw-num') !== -1 && html.indexOf('6.00') !== -1,
      'the card still states the BPW itself (the one thing only it can say)');
    t.assert(slot._handlers['[data-gw-bpw-info]'] === undefined
      && slot._handlers['[data-gw-bpw-info-pop]'] === undefined,
      'and wires no popover handlers');
    // The owner is the pack advisory card: it computes the advice through the
    // canonical GearLogicCore seam rather than a private weight loop.
    const renderSrc = fs.readFileSync(path.join(__dirname, 'GearPackRender.mjs'), 'utf8');
    t.assert(renderSrc.indexOf('window.GearLogicCore') !== -1
      && renderSrc.indexOf('computePackWeightSummary') !== -1,
      'the advisory card computes the Base Pack Weight through the shared GearLogicCore seam');
    t.assert(renderSrc.indexOf("widget.gearPack.advisory.selectToCalculate") !== -1,
      'and renders the empty-checklist warning that used to live in the popover');
    t.assert(mjsSrc.indexOf('GearLogicCore.computePackWeightSummary') === -1,
      'this card does not grow a second copy of that advice');
    t.assert(mjsSrc.indexOf('infoPopHtml') === -1 && mjsSrc.indexOf('gw-bpw-info-pop') === -1
      && !/key: 'td_gw_advice_pop'/.test(mjsSrc),
      'and the retired popover machinery is gone from the source, not merely unreferenced');
  });

  await tester.group('ghost-only pack computes weight and is not flagged empty (no lastApiResult)', (t) => {
    // A pack that consists ONLY of ghost-packed NOT-IN-CLOSET items (common
    // in Recommended mode on the Active Trip view): the ghost map holds the
    // weights and the checklist marks them packed. The card must inject them
    // as rows so the pack isn't flagged empty and the weight is counted.
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Pack is empty') === -1,
      'ghost-packed item → NOT flagged as empty pack');

    t.assert(html.indexOf('450 g') !== -1,
      'ghost weight (450 g) counted in the Packable Base bar');

    // Ghost already backed by a real closet row must NOT be double-counted.
    const sbResolved = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Down Parka', weight: 450, weightType: 'carry' }]),
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbResolved.sandbox);
    const slot2 = buildMockSlot();
    sbResolved.sandbox.window.mountGearWeightWidget(slot2);
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('Pack is empty') === -1, 'resolved ghost pack not empty');
    t.assert(html2.indexOf('gw-ghost-warn') === -1,
      'resolved ghost renders no banner here either (it lives in the pack advisory)');
    t.assert(html2.indexOf('450 g') !== -1,
      'resolved ghost counted ONCE (450 g) — no double count');
  });

await tester.group('the NOT-IN-CLOSET warning has MOVED to the pack advisory (not here)', (t) => {
    // The warning is advice about the PACK, and it used to render inside this
    // Weight card — which stated the same fact twice for one pack (side stack +
    // Edit Pack modal) and put pack advice in a component that owns weight.
    // It now lives in the pack's own advisory card, so it is asserted ABSENT
    // here: a second copy would be the regression.
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Active Baselayer / Sun Hoody': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('gw-ghost-warn') === -1,
      'the Weight card no longer renders the NOT-IN-CLOSET banner');
    t.assert(html.indexOf('not in your gear closet yet') === -1,
      'and none of its copy (the advisory owns the wording now)');
    t.assert(html.indexOf('data-gw-ghost-view') === -1,
      'no View-all button here — it moved with the row');
    // The ghost WEIGHT is still this card's job: the item is still counted.
    t.assert(html.indexOf('150 g') !== -1 || html.indexOf('1,350') !== -1,
      'the ghost item\u2019s weight is still counted in this card\u2019s bars');
  });

  await tester.group('Summary button opens the shared packed-items summary modal (fix)', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
          { name: 'Fuel', weight: 300, weightType: 'consumable' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true, Jacket: true, Fuel: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({ wire: true });
    sb.sandbox.window.mountGearWeightWidget(slot);

    // Rich document stub so the modal can mount + close (same as the ghost
    // summary modal tests).
    const ov = {
      _html: '', _handlers: {}, _parent: null,
      className: '',
      set innerHTML(v) { this._html = String(v); },
      get innerHTML() { return this._html; },
      setAttribute() {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      querySelector() { return null; },
      focus() {},
      get parentNode() { return this._parent; },
      set parentNode(v) { this._parent = v; },
    };
    const bodyNode = {
      _children: [],
      appendChild(node) { this._children.push(node); node.parentNode = this; },
      removeChild(node) { const i = this._children.indexOf(node); if (i !== -1) this._children.splice(i, 1); node.parentNode = null; },
    };
    sb.sandbox.document.createElement = function () { return ov; };
    sb.sandbox.document.body = bodyNode;

    const summaryBtn = slot._handlers['[data-gw-summary]'];
    t.assert(summaryBtn && typeof summaryBtn._handlers.click === 'function', 'Summary button wired');
    let stopped = false;
    summaryBtn._handlers.click({ stopPropagation() { stopped = true; } });
    t.assert(stopped, 'Summary click stops propagation so a parent handler cannot immediately close it');
    t.assert(bodyNode._children.length === 1, 'summary modal mounts on <body>');
    t.assert(ov.innerHTML.indexOf('Packed Items Summary') !== -1
      && ov.innerHTML.indexOf('pack-summary-modal') !== -1
      && ov.innerHTML.indexOf('summary-cat-section') !== -1
      && ov.innerHTML.indexOf('gw-summary-modal') === -1,
      'the weight card uses the same canonical pack-summary modal view');
    t.assert(ov.innerHTML.indexOf('In Bag') !== -1 && ov.innerHTML.indexOf('Worn') !== -1
      && ov.innerHTML.indexOf('Consumed') !== -1 && ov.innerHTML.indexOf('Total') !== -1,
      'modal shows the shared weight metrics (In Bag / Worn / Consumed / Total)');
    t.assert(ov.innerHTML.indexOf('Tent') !== -1 && ov.innerHTML.indexOf('Jacket') !== -1 && ov.innerHTML.indexOf('Fuel') !== -1,
      'modal lists the packed items');
    t.assert(ov.innerHTML.indexOf('1.20') !== -1, 'modal shows the carry weight (1.20 kg)');

    // Backdrop click closes the modal.
    ov._handlers.click({ target: ov });
    t.assert(bodyNode._children.length === 0, 'backdrop click closes the summary modal');

    // Empty pack → the shared builder's empty note.
    const sbEmpty = buildSandbox({ lastApiResult: { totalList: [] }, storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotEmpty = buildMockSlot({ wire: true });
    sbEmpty.sandbox.window.mountGearWeightWidget(slotEmpty);
    sbEmpty.sandbox.document.createElement = function () { return ov; };
    sbEmpty.sandbox.document.body = bodyNode;
    slotEmpty._handlers['[data-gw-summary]']._handlers.click();
    t.assert(ov.innerHTML.indexOf('Nothing packed yet') !== -1,
      'empty pack → summary modal shows the shared empty note');
    ov._handlers.click({ target: ov });
  });

  await tester.group('the Summary lists every PACKED row \u2014 a ghost placeholder included (user report)', (t) => {
    // User report: "I have elements packed but I don't see them in the summary",
    // pressing the Edit Pack modal footer's `data-gw-summary` button.
    //
    // Measured cause: the footer opens THIS host with the gear UNIVERSE
    // (`_getGearItems()` = plan \u222A closet), and a ghost-packed NOT-IN-CLOSET row
    // is in neither \u2014 so `_packSummaryModel` had no row to iterate and dropped
    // it silently, weights and totals included (the same dialog lists it
    // correctly when the pack's own canvas overlay opens it, because that list
    // already carries ghost rows: the same dialog disagreed with itself
    // depending on who opened it).
    //
    // The host now merges ghosts into whatever list it is handed
    // (`_withGhostRows`), which is why this test calls the host DIRECTLY with
    // the footer's arguments rather than a button: the seam is the host, not the
    // button, and both callers inherit the fix.
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, Softshell: true }),
        // wt: 0 on purpose — a ghost's weight is `_ghostWeight`'s decision, not
        // the placeholder's, and a 0 g row is still a row the user packed.
        'td_gear_packed_missing': JSON.stringify({ Softshell: { cat: 'Clothing', wt: 0 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const ov = {
      _html: '', _handlers: {}, _parent: null,
      className: '',
      set innerHTML(v) { this._html = String(v); },
      get innerHTML() { return this._html; },
      setAttribute() {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      querySelector() { return null; },
      focus() {},
      get parentNode() { return this._parent; },
      set parentNode(v) { this._parent = v; },
    };
    const bodyNode = {
      _children: [],
      appendChild(node) { this._children.push(node); node.parentNode = this; },
      removeChild(node) { const i = this._children.indexOf(node); if (i !== -1) this._children.splice(i, 1); node.parentNode = null; },
    };
    sb.sandbox.document.createElement = function () { return ov; };
    sb.sandbox.document.body = bodyNode;

    // Exactly what the Edit Pack modal footer's Summary button sends.
    const universe = sb.sandbox._getGearItems();
    t.assert(universe.map((i) => i.name || i.item).indexOf('Softshell') === -1,
      'precondition: the universe handed over really does NOT contain the ghost');
    sb.sandbox.window._gwOpenPackSummary(universe, { Tent: true, Softshell: true });
    const html = ov.innerHTML;
    t.assert(html.indexOf('Softshell') !== -1 && html.indexOf('Tent') !== -1,
      'the summary lists every PACKED row \u2014 the ghost no longer vanishes');
    t.assert(html.indexOf('NOT IN CLOSET') !== -1 &&
      html.indexOf('Packed as a placeholder') !== -1,
      'the placeholder says so, with the pack row\'s own badge and tooltip (not listed as if it were in the closet)');
    t.assert((html.match(/summary-item-row/g) || []).length === 2,
      'both rows are counted exactly once \u2014 a ghost is never doubled');

    // A list that ALREADY carries the ghost (the pack canvas path) is unchanged.
    const withGhost = universe.concat([{ name: 'Softshell', _name: 'Softshell', weight: 320, _ghost: true }]);
    sb.sandbox.window._gwOpenPackSummary(withGhost, { Tent: true, Softshell: true });
    t.assert((ov.innerHTML.match(/summary-item-row/g) || []).length === 2 &&
      (ov.innerHTML.match(/Softshell/g) || []).length === 1,
      'a list that already carries the ghost row is untouched (no second copy, no double weight)');
    ov._handlers.click({ target: ov });
  });

  await tester.group('the Summary carries the DEAD WEIGHT, and only once a row has been marked (user request)', (t) => {
    // User request: "include the dead weight in the summary … so add if the user
    // has an item marked as USED or NOT USED".
    //
    // `td_gear_used_state` is the pack's ONE used/unused map (GearPackCore owns
    // it), and the rule this group pins is the pack's own: an entry that is
    // strictly `false` is dead weight, `true` is used, and NO entry means the
    // reader has not decided — which is why the box is absent until something
    // is flagged rather than printing `0 g` on every pack.
    const openSummary = (used, items) => {
      const storage = { td_gear_checklist: JSON.stringify({ Tent: true, Stove: true }) };
      if (used) storage.td_gear_used_state = JSON.stringify(used);
      const sb = buildSandbox({
        lastApiResult: {
          totalList: items || [
            { name: 'Tent', category: 'Shelter', weight: 1200 },
            { name: 'Stove', category: 'Cook', weight: 300 },
          ],
        },
        storage: storage,
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const ov = {
        _html: '', _handlers: {}, _parent: null,
        className: '',
        set innerHTML(v) { this._html = String(v); },
        get innerHTML() { return this._html; },
        setAttribute() {},
        addEventListener(type, fn) { this._handlers[type] = fn; },
        querySelector() { return null; },
        focus() {},
        get parentNode() { return this._parent; },
        set parentNode(v) { this._parent = v; },
      };
      const bodyNode = {
        _children: [],
        appendChild(node) { this._children.push(node); node.parentNode = this; },
        removeChild(node) { const i = this._children.indexOf(node); if (i !== -1) this._children.splice(i, 1); node.parentNode = null; },
      };
      sb.sandbox.document.createElement = function () { return ov; };
      sb.sandbox.document.body = bodyNode;
      sb.sandbox.window._gwOpenPackSummary(sb.sandbox._getGearItems(), { Tent: true, Stove: true });
      return { html: ov.innerHTML, fmt: sb.sandbox._fmtWt, ov: ov };
    };

    const boxes = (html) => (html.match(/class="summary-metric-box/g) || []).length;

    // (1) NOTHING MARKED → the ribbon is the four weight buckets it always was.
    const unmarked = openSummary(null);
    t.assert(boxes(unmarked.html) === 4 && unmarked.html.indexOf('Dead weight') === -1,
      'an undecided pack shows no dead-weight box \u2014 four buckets, as before');
    t.assert((unmarked.html.match(/role-unused/g) || []).length === 0,
      'and no row wears the unused chip');

    // (2) A ROW MARKED UNUSED → the box appears with the flagged weight, BEFORE
    // the Total box (the print re-theme accents `:last-child`, which is Total's).
    const oneUnused = openSummary({ Tent: false });
    t.assert(boxes(oneUnused.html) === 5 && oneUnused.html.indexOf('Dead weight') !== -1,
      'one flagged row brings the box in');
    t.assert(oneUnused.html.indexOf('Dead weight') < oneUnused.html.indexOf('Total'),
      'and it sits BEFORE Total, which owns the accent');
    t.assert(oneUnused.html.indexOf(oneUnused.fmt(1200)) !== -1,
      'the box states the weight of the unused row (' + oneUnused.fmt(1200) + ')');
    t.assert((oneUnused.html.match(/role-unused/g) || []).length === 1
      && oneUnused.html.indexOf('>Unused<') !== -1,
      'and the ROW it counts says so, so the total is traceable to a line');
    // Computed per ROW, not by a look-ahead over the whole list: the sections
    // are ordered by category, so `Stove` can follow the chip's markup without
    // being the row it belongs to.
    const unusedRows = oneUnused.html.split('summary-item-row')
      .filter((seg) => seg.indexOf('role-unused') !== -1);
    t.assert(unusedRows.length === 1 && unusedRows[0].indexOf('Tent') !== -1,
      'and the chip is on the FLAGGED row itself, not merely somewhere in the list');

    // (3) EVERYTHING MARKED USED → the box stays (the reader HAS decided) and
    // reports none, which is a result rather than a default.
    const allUsed = openSummary({ Tent: true, Stove: true });
    t.assert(boxes(allUsed.html) === 5 && allUsed.html.indexOf('Dead weight') !== -1,
      'a marked-and-all-used pack keeps the box \u2014 the flags exist');
    t.assert(allUsed.html.indexOf('>None<') !== -1,
      'and it reports none, which is the honest answer');
    t.assert((allUsed.html.match(/role-unused/g) || []).length === 0,
      'with no unused row to mark');

    // (4) THE NORMALISED LOOKUP. The map's key is whatever the row was called
    // when it was toggled; the row asks its own normalised name, so a decorated
    // key still finds its row instead of silently reporting 0 g.
    const decorated = openSummary({ '\ud83c\udfD2\ufe0f Tent': false });
    t.assert(boxes(decorated.html) === 5
      && decorated.html.indexOf('Dead weight') !== -1
      && decorated.html.indexOf(decorated.fmt(1200)) !== -1,
      'a decorated key still flags its row (the lookup is normalised, not raw)');

    oneUnused.ov._handlers.click({ target: oneUnused.ov });
    allUsed.ov._handlers.click({ target: allUsed.ov });
  });

  await tester.group('BPW crossing under 4.5 kg celebrates the hero number (mockup scaleCelebrate)', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Tent', weight: 6000, weightType: 'carry' }],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, opts: opts }); };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();

    // 1. First render is OVER the target — no celebration.
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('1500 g over the 4.5 kg target') !== -1,
      'over-target pack shows the over-delta note (single state statement)');
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') === -1,
      'no celebration while still over target');
    t.assert(slot._innerHTML.indexOf('gw-bpw-badge') === -1
      && slot._innerHTML.indexOf('gw-note-over') !== -1
      && slot._innerHTML.indexOf('>Over<') === -1,
      'over target → the note alone states it, in the over treatment');

    // 2. User packs/lights down to under the target → celebrate class + toast.
    sb.sandbox.window.lastApiResult.totalList[0].weight = 3000;
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') !== -1,
      'crossing under 4.5 kg adds the celebrate class to the hero');
    t.assert(slot._innerHTML.indexOf('1500 g under the 4.5 kg target') !== -1,
      'under-target pack shows the under-delta note (single state statement)');
    t.assert(slot._innerHTML.indexOf('gw-bpw-badge') === -1
      && slot._innerHTML.indexOf('gw-note-under') !== -1,
      'under target → the note alone states it, in the under treatment');
    t.assert(toasts.length === 1 && toasts[0].title.indexOf('under 4.5 kg') !== -1,
      'crossing fires the Dialed toast exactly once');

    // 3. Re-render while STILL under → no repeated celebration/toast.
    sb.sandbox.window.lastApiResult.totalList[0].weight = 2000;
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') === -1,
      'staying under the target does not re-celebrate');
    t.assert(toasts.length === 1,
      'no duplicate toast on subsequent under-target renders');
  });

  await tester.group('clearing a heavy pack does NOT celebrate (empty-pack guard)', (t) => {
    const storage = { 'td_gear_checklist': JSON.stringify({ Tent: true }) };
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 6000, weightType: 'carry' }] },
      storage: storage,
    });
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, opts: opts }); };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();

    // 1. Heavy pack → over target.
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('1500 g over the 4.5 kg target') !== -1,
      'heavy pack shows the over-delta note (single state statement)');

    // 2. User clears the pack (checklist empty) → 0 g carries, which reads as
    //    "under" — but an empty pack must NOT celebrate (audit catch: the
    //    old over→under check fired Dialed! on an empty pack).
    storage['td_gear_checklist'] = JSON.stringify({});
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('0 of 1 Packed (0%)') !== -1,
      'cleared pack renders the empty progress state');
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') === -1,
      'empty pack after over does NOT celebrate the hero');
    t.assert(toasts.length === 0,
      'clearing a heavy pack does NOT fire the Dialed toast');
  });

  // The weight card's badge counts `gearPackChecklistProgress` — the checklist
  // ∪ the plan's derived rows — while its old Pack All called the mutation with
  // NO names, and that branch packs Core's gear universe, a collection with no
  // plan rows in it. So the badge promised "4 remaining" and the Water Carry /
  // Electrolyte Tabs / Pet Water / Pet Food the card lists stayed unticked (user
  // report: "doesn't pack the water why? pack all should pack everything that is
  // in the gear checklist"). The press now asks the checklist widget's own bulk
  // write, the one that reads the drawn rows.
  await tester.group('wiring: Pack All packs the plan rows the badge counts', (t) => {
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {},
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // The checklist widget publishes `window.gearPackChecklistProgress` as a
    // CALLABLE bridge with properties (its progress read is the function). This
    // card's progress row reads the imported Core seam, so the stub stands in
    // for the widget that would be mounted beside it.
    let bridgeCalls = 0;
    const bridgeStub = function () { return { packed: 0, total: 4, pct: 0 }; };
    bridgeStub.packAll = function () {
      bridgeCalls++;
      return { count: 4 };
    };
    sb.sandbox.window.gearPackChecklistProgress = bridgeStub;
    const slot = buildMockSlot({ wire: true });
    sb.sandbox.window.mountGearWeightWidget(slot);
    slot._handlers['[data-gw-pack-all]']._handlers.click();
    t.assert(bridgeCalls === 1,
      'Pack All asks the checklist pack\u2019s bulk write (the list with the plan rows drawn in it); calls: ' + bridgeCalls);
    t.assert(!sb.storage['td_gear_checklist'],
      'and does not fall through to the name-less mutation, which packs the gear universe instead of the list on screen');
  });

  await tester.group('wiring: Pack All / Unpack All / Confirm CTA mutate pack state via canonical seams', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({ wire: true });
    sb.sandbox.window.mountGearWeightWidget(slot);

    // Pack All → checklist gains every CHECKLIST-universe name (plan rows +
    // existing checklist entries), never the whole closet.
    const packAll = slot._handlers['[data-gw-pack-all]'];
    t.assert(packAll && typeof packAll._handlers.click === 'function',
      'Pack All button captured a click handler');
    packAll._handlers.click();
    const afterAll = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(afterAll['Tent'] === true && afterAll['Jacket'] === true,
      'Pack All writes every checklist-universe item name to the checklist');

    // Unpack All → checklist cleared.
    const unpackAll = slot._handlers['[data-gw-unpack-all]'];
    t.assert(unpackAll && typeof unpackAll._handlers.click === 'function',
      'Unpack All button captured a click handler');
    unpackAll._handlers.click();
    const afterNone = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    // UNPACK IS NOT DELETE (user report 2026-12-10): the ticks clear and the
    // rows stay, so the checklist still lists the gear the trip carries.
    t.assert(Object.keys(afterNone).length > 0
      && Object.keys(afterNone).every((k) => afterNone[k] === false),
      'Unpack All untickes every row and keeps them (got ' + JSON.stringify(afterNone) + ')');

    // Confirm CTA: partial pack → persists packedComplete via _persistConfirm
    // (no globalFinishPacking in this context).
    sb.storage['td_gear_checklist'] = JSON.stringify({ Tent: true, Jacket: true });
    sb.sandbox.window.mountGearWeightWidget(slot);
    const confirm = slot._handlers['[data-gw-confirm]'];
    t.assert(confirm && typeof confirm._handlers.click === 'function',
      'Confirm CTA captured a click handler');
    confirm._handlers.click();
    const cs = JSON.parse(sb.storage['td_active_trip_confirm_state'] || '{}');
    t.assert(cs.packedComplete === true,
      'Confirm CTA persists packedComplete via _persistConfirm');

    // Confirm CTA with NOTHING packed → confirms anyway. The gear pack is
    // OPTIONAL, so there is no "must pack one item" gate (user request: "we can
    // confirm gear with 0 items, this is optional, not mandatory, remove the 1
    // element must be packed validation").
    const sbEmpty = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {},
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotE = buildMockSlot({ wire: true });
    sbEmpty.sandbox.window.mountGearWeightWidget(slotE);
    const confirmE = slotE._handlers['[data-gw-confirm]'];
    confirmE._handlers.click();
    const csEmpty = JSON.parse(sbEmpty.storage['td_active_trip_confirm_state'] || '{}');
    t.assert(csEmpty.packedComplete === true,
      'empty pack Confirm persists packedComplete — an empty pack is a legit confirm');

    // The card re-mounts after its own buttons, but a pack changed on ANOTHER
    // surface (pack canvas / Edit Pack modal / quick-add) does not re-mount it.
    // Confirming must still work with a now-empty checklist — the pack is
    // optional, so there is no stale-count guard to trip.
    const sbStale = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    let staleFinished = false;
    sbStale.sandbox.window.globalFinishPacking = function () { staleFinished = true; };
    vm.runInContext(stripEsm(mjsSrc), sbStale.sandbox);
    const slotStale = buildMockSlot({ wire: true });
    sbStale.sandbox.window.mountGearWeightWidget(slotStale);
    t.assert(slotStale._innerHTML.indexOf('(1/1)') !== -1 || slotStale._innerHTML.indexOf('1/1') !== -1,
      'the card painted a packed count to confirm against (got: '
        + (slotStale._innerHTML.match(/gw-confirm-lbl">[^<]*/) || ['?'])[0] + ')');
    // Another surface empties the checklist. This card is NOT re-mounted, so its
    // button keeps the DOM it was wired with.
    sbStale.storage['td_gear_checklist'] = JSON.stringify({});
    const staleConfirm = slotStale._handlers['[data-gw-confirm]'];
    staleConfirm._handlers.click();
    t.assert(staleFinished === true,
      'a confirm pressed after the checklist was emptied ELSEWHERE still confirms (the pack is optional)');

    // Confirm CTA routes through globalFinishPacking when present (the real
    // app seam the Gear Pack confirm bar uses).
    const sbGP = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    let finished = false;
    sbGP.sandbox.window.globalFinishPacking = function () { finished = true; };
    vm.runInContext(stripEsm(mjsSrc), sbGP.sandbox);
    const slotG = buildMockSlot({ wire: true });
    sbGP.sandbox.window.mountGearWeightWidget(slotG);
    slotG._handlers['[data-gw-confirm]']._handlers.click();
    t.assert(finished === true,
      'Confirm CTA calls globalFinishPacking when the seam is available');

    // A mount that passes `onConfirmed` (the Edit Pack modal's side dock) is told
    // the confirm landed, so IT can dismiss the surface this widget cannot reach
    // — the full-screen gear checklist modal. A standalone mount (AT side stack,
    // dashboard) passes nothing, so this is a no-op there.
    const sbDock = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    let dockConfirmed = 0;
    vm.runInContext(stripEsm(mjsSrc), sbDock.sandbox);
    const slotDock = buildMockSlot({ wire: true });
    sbDock.sandbox.window.mountGearWeightWidget(slotDock, { onConfirmed: function () { dockConfirmed++; } });
    slotDock._handlers['[data-gw-confirm]']._handlers.click();
    t.assert(dockConfirmed === 1,
      'Confirm calls props.onConfirmed so a hosting surface (the Edit Pack modal) can dismiss itself');
  });

  // The user's own pack — an 18 L fastpacking vest that states its size in its
  // NAME and fills no comfort figure — must measure against 18 × 100 g = 1.8 kg,
  // not the 4.5 kg ultralight constant (user request 2026-11-25: "it should be
  // based on the liters of the backpack and the comfortable parametres of that
  // backpack (if filled)").
  await tester.group('the BPW target is the packed pack\u2019s (litres, else comfort)', (t) => {
    const packName = 'Backpack Black/Blue Aonijie Running 18L Fastpacking';
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: packName, weight: 325, weightType: 0, isBackpack: true }] },
      storage: { 'td_gear_checklist': JSON.stringify({ [packName]: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('under the 1.8 kg target') !== -1,
      '18 L pack → 1.8 kg target (got ' + (html.match(/gw-note-[a-z]+">[^<]+/) || ['missing'])[0] + ')');
    t.assert(html.indexOf('4.5 kg target') === -1,
      '…and never the hardcoded ultralight constant');

    // A FILLED comfort load outranks the litre ratio — it is the maker's own
    // number for what the pack carries well.
    const sbComfy = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Osprey Exos 45', weight: 1000, weightType: 0, isBackpack: true, capacityL: 45, comfortWeightG: 3000 }] },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Osprey Exos 45': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbComfy.sandbox);
    const slotComfy = buildMockSlot();
    sbComfy.sandbox.window.mountGearWeightWidget(slotComfy);
    t.assert(slotComfy._innerHTML.indexOf('under the 3.0 kg target') !== -1,
      'filled comfort load outranks litres (got ' + (slotComfy._innerHTML.match(/gw-note-[a-z]+">[^<]+/) || ['missing'])[0] + ')');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    sb.sandbox.window.unmountGearWeightWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount empties the slot');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

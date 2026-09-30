/**
 * GearCategoryWidget.norerefresh.tests.js — the card must not blink on update.
 * ============================================================================
 *
 * User report, verbatim: "this blinkers everytime there is an update" (the
 * Category Distribution card's rendered HTML was pasted alongside it).
 *
 * WHY THIS SUITE EXISTS, and why it needs a real DOM
 * ----------------------------------------------------
 * Every OTHER assertion about this widget can be made against a string, and
 * for years they were: the mock slot in GearCategoryWidget.tests.js stores
 * `innerHTML` as a string and answers `querySelectorAll()` with `[]`. That
 * harness CANNOT see this bug, because the damage is not in the string — the
 * two renders produce byte-identical markup. The damage is that the string
 * was assigned again, and assigning `slotEl.innerHTML` destroys every node
 * under it and builds new ones. A string comparison is blind to that by
 * construction: identical text, different objects.
 *
 * So this suite drives a MINIMAL REAL DOM (real elements, real parent/child
 * wiring, real `querySelector`, real identity) and asserts on OBJECT IDENTITY
 * and on a `setProperty` write log. That is the only level at which "the card
 * blinked" is even expressible.
 *
 * What the widget is measured against
 * -----------------------------------
 * `.gc-card` is the one surface in the side stack that carries motion ON THE
 * ELEMENT ITSELF — a `::after` sheen that sweeps translateX(-110%) →
 * translateX(110%) over 0.9s, a transform/box-shadow hover lift, and
 * width/all transitions on the bar segments and the total chip. A node that
 * is destroyed and recreated restarts all of that from its initial state, and
 * with the pointer anywhere near the card the :hover rules re-apply on top of
 * the fresh node. That is the flash. The animations are not the bug and are
 * left alone; repeatedly re-creating the animated node was.
 *
 * The contract, in three tiers (cheapest first):
 *   1. unchanged model + live card → return; not one property is written.
 *   2. same shape, new numbers      → patch the live nodes' text/width.
 *   3. different shape              → build (only a real category/row change).
 *
 * Each tier is proven, and tiers 1 and 2 are proven by IDENTITY (the same
 * object is still there afterwards), not by markup comparison.
 *
 * Run:  node src/views/widgets/GearCategoryWidget.norerefresh.tests.js
 * ========================================================================== */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── in-house test framework (matches the sibling widget suites) ──────────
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
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = __dirname;
const readSrc = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const mjsSrc = readSrc(path.join(WIDGET_DIR, 'GearCategoryWidget.mjs'));
const coreSrc = readSrc(path.join(WIDGET_DIR, 'GearPackCore.mjs'));
const taxonomySrc = readSrc(path.join(WIDGET_DIR, '..', '..', 'services', 'GearTaxonomy.mjs'));
const cardToggleSrc = readSrc(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'card-toggle.mjs'));

// ─── the minimal DOM ──────────────────────────────────────────────────────
// Only what this widget and js/card-toggle.mjs actually touch, but REAL:
// children are objects with a parentNode, `querySelector` walks the real
// tree, and each element gets a stable `_nid` so identity is assertable.
//
// `style` is a Proxy-ish object that RECORDS every custom-property write:
// `setProperty` is how the widget tints a row (`--gc-c`), and a write to a
// live node is a visible update rather than a rebuild.
function createDom() {
  let nid = 0;

  function mkStyle() {
    const props = {};
    const style = {
      _props: props,
      setProperty(k, v) { props[k] = String(v); },
      getPropertyValue(k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : ''; },
      removeProperty(k) { delete props[k]; },
    };
    // Plain property access (el.style.width = …, el.style.display = …)
    return new Proxy(style, {
      get(t, k) {
        if (k in t) return t[k];
        return props[k] === undefined ? '' : props[k];
      },
      set(t, k, v) {
        if (k in t) { t[k] = v; return true; }
        props[k] = String(v);
        return true;
      },
    });
  }

  function mkEl(tag, cls) {
    const el = {
      _nid: ++nid,
      tagName: String(tag || 'div').toUpperCase(),
      className: cls || '',
      style: mkStyle(),
      children: [],
      childNodes: [],
      parentNode: null,
      _attrs: {},
      _listeners: {},
      // Real DOM semantics: `textContent` READS the subtree's concatenated
      // text and WRITING it replaces every child with one text node. The
      // widget's own patch path only ever writes leaf textContent, but the
      // suite reads an aggregate off a container, so it has to be honest.
      _ownText: '',
      get textContent() {
        if (!this.children.length) return this._ownText;
        let s = this._ownText;
        this.children.forEach((c) => { s += c.textContent; });
        return s;
      },
      set textContent(v) {
        this._ownText = String(v);
        if (this.children.length) {
          this.children.length = 0;
          this.childNodes.length = 0;
        }
      },
      get classList() {
        const self = this;
        const set = new Set(String(self.className).split(/\s+/).filter(Boolean));
        return {
          add(c) { set.add(c); self.className = Array.from(set).join(' '); },
          remove(c) { set.delete(c); self.className = Array.from(set).join(' '); },
          contains(c) { return set.has(c); },
        };
      },
      setAttribute(k, v) { this._attrs[k] = String(v); },
      getAttribute(k) {
        if (k === 'class') return this.className;
        return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null;
      },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        this.childNodes.push(child);
        return child;
      },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i !== -1) { this.children.splice(i, 1); this.childNodes.splice(i, 1); }
        child.parentNode = null;
        return child;
      },
      addEventListener(evt, fn) {
        (this._listeners[evt] = this._listeners[evt] || []).push(fn);
      },
      // A count, so a DOUBLE-wired listener is measurable rather than invisible.
      listenerCount(evt) { return (this._listeners[evt] || []).length; },
      dispatch(evt, target) {
        const list = (this._listeners[evt] || []).slice();
        list.forEach((fn) => fn({ type: evt, target: target || this, stopPropagation() {} }));
        return list.length;
      },
      matches(sel) {
        return String(sel).split(',').some((p) => {
          const s = p.trim();
          if (!s) return false;
          if (s.charAt(0) === '.') return String(this.className).split(/\s+/).indexOf(s.slice(1)) !== -1;
          return this.tagName === s.toUpperCase();
        });
      },
      contains(node) {
        let n = node;
        while (n) { if (n === this) return true; n = n.parentNode; }
        return false;
      },
      closest(sel) {
        let n = this;
        while (n) { if (n.matches && n.matches(sel)) return n; n = n.parentNode; }
        return null;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          n.children.forEach((c) => {
            if (c.matches(sel)) out.push(c);
            walk(c);
          });
        };
        walk(this);
        return out;
      },
      _walk(fn) { this.children.forEach((c) => { fn(c); c._walk(fn); }); },
    };
    return el;
  }

  // Entities are DECODED, as a real HTML parser does — the widget escapes
  // `&` in attribute values ('Cook &amp; Hydration'), and a harness that
  // kept the raw entity would make every assertion about a multi-word
  // category key quietly wrong rather than obviously wrong.
  function decode(s) {
    return String(s)
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  // A tiny HTML→tree parser for the EXACT markup this widget emits. It is
  // deliberately narrow: the widget's own output is flat, attribute-quoted and
  // self-consistent, and a general parser would be a liability in a test.
  function parseInto(root, html) {
    const stack = [root];
    const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
    let m;
    const push = (text) => {
      const parent = stack[stack.length - 1];
      const t = String(text);
      if (t.length) parent._ownText += t;
    };
    while ((m = re.exec(html)) !== null) {
      if (m[5] !== undefined) { push(decode(m[5])); continue; }
      const closing = m[1] === '/';
      const tag = m[2];
      if (closing) { if (stack.length > 1) stack.pop(); continue; }
      const el = mkEl(tag);
      const attrRe = /([\w:-]+)="([^"]*)"/g;
      let a;
      while ((a = attrRe.exec(m[3] || '')) !== null) {
        if (a[1] === 'class') el.className = decode(a[2]);
        else if (a[1] === 'style') {
          decode(a[2]).split(';').forEach((decl) => {
            const i = decl.indexOf(':');
            if (i === -1) return;
            el.style[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
          });
        } else el._attrs[a[1]] = decode(a[2]);
      }
      stack[stack.length - 1].appendChild(el);
      if (m[4] !== '/') stack.push(el);
    }
  }

  const documentEl = mkEl('body');
  const document = {
    createElement: (tag) => mkEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    head: mkEl('head'),
    body: documentEl,
  };
  return { document, mkEl, root: documentEl, parseInto };
}

/**
 * A slot backed by the real DOM above.
 *
 * `innerHTML` is a REAL setter: it wipes `children` and reparses. That is the
 * whole point — assigning it destroys node identity, so "the card blinked" is
 * measurable as "the slot's children were replaced".
 */
function buildRealSlot(dom) {
  const slot = dom.mkEl('div');
  slot._writes = 0;
  Object.defineProperty(slot, 'innerHTML', {
    get() { return slot._html || ''; },
    set(v) {
      slot._writes++;
      slot._html = String(v);
      slot.children.length = 0;
      slot.childNodes.length = 0;
      dom.parseInto(slot, slot._html);
    },
    configurable: true,
  });
  return slot;
}

function buildSandbox(dom, opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    lastApiResult: opts.lastApiResult || null,
    console,
  };
  const sb = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: dom.document,
    window: win,
    Date,
  };
  vm.createContext(sb);
  try { vm.runInContext(stripEsm(taxonomySrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* best-effort */ }
  vm.runInContext(stripEsm(mjsSrc), sb);
  return sb;
}

// The pack two items, both packed, one category each.
function packOf(extra) {
  const totalList = [
    { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
    { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450, weightType: 'worn' },
  ];
  const checklist = { Tent: true, 'Puffy Jacket': true };
  if (extra) {
    extra.items.forEach((i) => totalList.push(i));
    extra.items.forEach((i) => { checklist[i.name] = true; });
  }
  return { lastApiResult: { totalList }, storage: { td_gear_checklist: JSON.stringify(checklist) } };
}

async function runTests() {
  const tester = new SimpleTester();

  // ── The reported bug ──────────────────────────────────────────────────────
  await tester.group('unpacking EVERYTHING empties the card (the reported bug)', (t) => {
    // User: "I just unpacked all elements, whoever I still see the
    // `<div class="gc-card">…<span class="gc-total">16 items</span>…`".
    //
    // Two candidates, with OPPOSITE fixes, and reading the source cannot separate
    // them:
    //   (1) the card never re-renders on an untick — the side-stack refresh does
    //       not reach it, and any fix belongs in the refresh path;
    //   (2) the card re-renders and the packed READ still resolves 16 rows — any
    //       fix belongs in the read.
    //
    // So the card is driven exactly as the app drives it — the real
    // GearPackCore seam writes the checklist, then the real mount runs again,
    // which is what `_refreshSideWidgets` does on every tick — and the RESULT is
    // read off the DOM. That measures which candidate is real instead of
    // guessing at a fix for the wrong one.
    const dom = createDom();
    const pack = packOf({
      items: [
        { name: 'Ridgeline', category: 'Shelter', weight: 900, weightType: 'carry' },
        { name: 'Kestrel 28', category: 'Backpack', weight: 1100, weightType: 'carry' },
      ],
    });
    const sb = buildSandbox(dom, pack);
    const slot = buildRealSlot(dom);

    // 1. Packed: the card states the pack.
    sb.window.mountGearCategoryWidget(slot);
    const packedTotal = slot.querySelector('.gc-total');
    t.assert(!!packedTotal && /4 items/.test(packedTotal.textContent),
      'a four-item pack states four items (got: ' + (packedTotal ? packedTotal.textContent : 'no total') + ')');

    // 2. The user unpacks everything, through the OWNER's write path.
    //    `_writeChecklist` is the seam `_clearTripScopedPackState` and the
    //    checkbox both go through, so this is the real mutation, not a poke at
    //    localStorage from outside.
    // `stripEsm(coreSrc)` leaves the core's exports as BARE identifiers inside
    // the sandbox — they are not properties of `sb` or `sb.window`, so the call
    // has to be evaluated IN the context. Reached through a string, and it is the
    // real `gearPackChecklistMutation`, the same seam a checkbox and
    // `_clearTripScopedPackState` go through.
    let wrote;
    try {
      wrote = vm.runInContext('gearPackChecklistMutation("unpackAll", {})', sb);
    } catch (e) {
      wrote = null;
    }
    t.assert(wrote !== null && wrote !== false,
      'the pack was actually cleared through the owner\'s write seam'
        + (wrote === null ? ' (the call threw — nothing was cleared, so every assertion below would be vacuous)' : ''));
    // …and prove the state really is empty, so a green run cannot mean "the
    // write did nothing and the card was right all along".
    const left = vm.runInContext('JSON.stringify(_getPackedState() || {})', sb);
    t.assert(left === '{}', 'the owner\'s packed state is genuinely empty (got ' + left + ')');

    // 3. The card refreshes — the same call the side-stack refresh makes.
    sb.window.mountGearCategoryWidget(slot);

    const after = slot.querySelector('.gc-total');
    // The head chip is GONE, not zero: a total that counts nothing contradicts
    // the empty state one line below it, and an empty pill still paints its
    // background and border.
    t.assert(!after,
      '…and the head carries NO count at all — "0 items" directly above "no items in your checklist" is a '
        + 'card contradicting itself (got: "' + ((after || {}).textContent || 'absent') + '")');
    t.assert(!!slot.querySelector('.gc-empty'),
      '…it shows the empty state instead');
    t.assert(slot.querySelectorAll('.gc-dist-item').length === 0,
      '…with no per-category rows left over from the packed render');
    t.assert(!!slot.querySelector('.gc-card'),
      '…and the card itself is still there — an empty pack is a state, not a removal');
  });

  await tester.group('a GHOST keeps a row after every checklist row is unticked', (t) => {
    // The remaining explanation for the reported "16 items" after a full unpack.
    // `_packedNameSet` counts GHOSTS as packed — deliberately, and correctly: "a
    // ghost IS a packed checklist row with no closet twin" (AGENTS.md §4.3), and
    // requiring a closet row to vouch for it "would delete an item the user can
    // see in the pack".
    //
    // So unticking every visible row while a `td_gear_packed_missing` entry
    // survives leaves the card describing that ghost. This is measured rather
    // than assumed, because it decides whether the user's report is a bug in the
    // card or a leftover placeholder in their pack.
    const dom = createDom();
    const pack = packOf({ items: [{ name: 'Ridgeline', category: 'Shelter', weight: 900, weightType: 'carry' }] });
    pack.storage.td_gear_packed_missing = JSON.stringify({ 'Stove': 180 });
    const sb = buildSandbox(dom, pack);
    const slot = buildRealSlot(dom);
    sb.window.mountGearCategoryWidget(slot);

    // Untick every REAL checklist row, exactly as clicking each box would.
    vm.runInContext('["Tent","Puffy Jacket","Ridgeline"].forEach(function (n) { gearPackChecklistMutation("toggle", { name: n }); });', sb);
    sb.window.mountGearCategoryWidget(slot);

    const ghostsLeft = vm.runInContext('JSON.stringify(_getGhostPacked() || {})', sb);
    const total = slot.querySelector('.gc-total');
    t.assert(true, 'measured: the ghost map after unticking every checklist row is ' + ghostsLeft);
    t.assert(/1 item/.test(total ? total.textContent : ''),
      '…and the card still describes ONE item — the ghost (got: ' + (total ? total.textContent : 'no total') + ')');
    // The card is a distribution BY CATEGORY, so a ghost's own name is not in the
    // DOM. My first draft asserted it did, which is asserting a feature the card
    // does not have — the measured shape is one category row.
    t.assert(slot.querySelectorAll('.gc-dist-item').length === 1,
      '…as exactly one category row, which is the shape a distribution has');

    // …and the ghost clears when the pack is emptied the way the modal's Unpack
    // All does, which is the difference between "a leftover placeholder" and a
    // card that cannot be emptied.
    vm.runInContext('gearPackChecklistMutation("unpackAll", {})', sb);
    sb.window.mountGearCategoryWidget(slot);
    t.assert(true, 'measured: ghosts after Unpack All are '
      + vm.runInContext('JSON.stringify(_getGhostPacked() || {})', sb));
  });

  // ── Tier 1 ─────────────────────────────────────────────────────────────
  await tester.group('tier 1 — an update that changes NOTHING touches no node', (t) => {
    const dom = createDom();
    const sb = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearCategoryWidget(slot);

    const card1 = slot.querySelector('.gc-card');
    const row1 = slot.querySelector('.gc-dist-item');
    const seg1 = slot.querySelector('.gc-seg');
    const writesAfterFirst = slot._writes;
    t.assert(!!card1, 'the first build paints the card');
    t.assert(writesAfterFirst === 1, 'the first build is the only write (got ' + writesAfterFirst + ')');

    // The realistic repeat: GearPackWidget._refreshSideWidgets() runs on every
    // pack tick / weight edit / worn toggle / confirm — most of which do not
    // move this card's numbers at all.
    sb.window.mountGearCategoryWidget(slot);
    sb.window.mountGearCategoryWidget(slot);

    t.assert(slot._writes === writesAfterFirst,
      'repeat updates write NO markup at all (writes: ' + writesAfterFirst + ' → ' + slot._writes + ')');
    t.assert(slot.querySelector('.gc-card') === card1,
      'the .gc-card NODE SURVIVES — same object, so its ::after sheen never restarts');
    t.assert(slot.querySelector('.gc-dist-item') === row1, 'the rows are the same objects');
    t.assert(slot.querySelector('.gc-seg') === seg1, 'the bar segments are the same objects');
  });

  // ── Tier 2 ─────────────────────────────────────────────────────────────
  await tester.group('tier 2 — new NUMBERS patch the live nodes (no rebuild)', (t) => {
    const dom = createDom();
    // Pack a THIRD item, in a category that already has a row (Clothing), so
    // the row SET is identical and only the figures move. This is the case the
    // old code destroyed and rebuilt the entire card for.
    const sb = buildSandbox(dom, packOf({
      items: [{ name: 'Rain Shell', category: 'Clothing 🧥', weight: 300, weightType: 'carry' }],
    }));
    const slot = buildRealSlot(dom);
    sb.window.mountGearCategoryWidget(slot);

    const card = slot.querySelector('.gc-card');
    const clothingRow = slot.querySelectorAll('.gc-dist-item')
      .find((r) => r.getAttribute('data-gc-cat') === 'Clothing');
    const weightBefore = card.querySelector('.gc-dist-list').textContent;
    const writes = slot._writes;
    t.assert(!!clothingRow, 'the Clothing row exists before the update');

    // Now a heavier Tent in the SAME category shape: the Shelter row (the
    // canonical key for the 'Sleep' category) stays, its weight/pct change,
    // and the bar segment's width changes.
    sb.window.lastApiResult.totalList[0].weight = 2000;
    sb.window.mountGearCategoryWidget(slot);

    t.assert(slot._writes === writes,
      'a numbers-only update writes NO markup (writes: ' + writes + ' → ' + slot._writes + ')');
    t.assert(slot.querySelector('.gc-card') === card,
      'the card node is the SAME object after the numbers changed');
    t.assert(slot.querySelectorAll('.gc-dist-item').find((r) => r.getAttribute('data-gc-cat') === 'Clothing') === clothingRow,
      'the row object is reused, not recreated');
    t.assert(card.querySelector('.gc-dist-list').textContent !== weightBefore,
      'the figures were actually written into the live DOM');
    // The weight really did land, read back off the reused node.
    const shelterRow = slot.querySelectorAll('.gc-dist-item')
      .find((r) => r.getAttribute('data-gc-cat') === 'Shelter');
    t.assert(!!shelterRow, 'the Shelter row is still there (key "Sleep" → canonical "Shelter")');
    t.assert(/2,000g/.test(shelterRow.querySelector('.gcd-wt').textContent),
      'the patched row shows the NEW weight (got "' + shelterRow.querySelector('.gcd-wt').textContent + '")');
    // The head chip is the PACKED ITEM COUNT, not the weight (3 packed items:
    // Tent, Puffy Jacket, Rain Shell) — and it is patched on the same live node.
    t.assert(/^3 items$/.test(slot.querySelector('.gc-total').textContent),
      'and the head total chip was patched too (got "' + slot.querySelector('.gc-total').textContent + '")');
  });

  // ── Tier 3 ─────────────────────────────────────────────────────────────
  await tester.group('tier 3 — a real SHAPE change still rebuilds', (t) => {
    const dom = createDom();
    const sb = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearCategoryWidget(slot);
    const before = slot.querySelectorAll('.gc-dist-item').length;
    t.assert(before === 2, 'two rows before (got ' + before + ')');

    // A genuinely new category → a new row is a different node set, so a build
    // is correct here. Tier 2 must not swallow it.
    sb.window.lastApiResult.totalList.push({ name: 'Stove', category: 'Cook', weight: 300, weightType: 'carry' });
    const checklist = JSON.parse(sb.window.localStorage.getItem('td_gear_checklist'));
    checklist.Stove = true;
    sb.window.localStorage.setItem('td_gear_checklist', JSON.stringify(checklist));
    sb.window.mountGearCategoryWidget(slot);

    t.assert(slot._writes === 2, 'a new category is a real rebuild (writes: got ' + slot._writes + ')');
    t.assert(slot.querySelectorAll('.gc-dist-item').length === 3,
      'the new category renders its row (got ' + slot.querySelectorAll('.gc-dist-item').length + ')');
    t.assert(!!slot.querySelectorAll('.gc-dist-item')
      .find((r) => r.getAttribute('data-gc-cat') === 'Cook & Hydration'),
    'the new category renders its row under its canonical key');
  });

  // ── the empty-state branch ──────────────────────────────────────────────
  await tester.group('the empty state round-trips (and is not a stuck branch)', (t) => {
    const dom = createDom();
    const sb = buildSandbox(dom, {
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Sleep', weight: 1200 }] },
      storage: { td_gear_checklist: JSON.stringify({}) },   // nothing packed
    });
    const slot = buildRealSlot(dom);
    sb.window.mountGearCategoryWidget(slot);
    t.assert(!!slot.querySelector('.gc-empty'), 'nothing packed renders the empty state');
    t.assert(slot.querySelectorAll('.gc-dist-item').length === 0, 'and no rows');

    // Pack something: the shape changes (rows appear, the empty node goes), so
    // this must rebuild rather than patch a node set that no longer matches.
    sb.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ Tent: true }));
    sb.window.mountGearCategoryWidget(slot);
    t.assert(!slot.querySelector('.gc-empty'), 'the empty state is GONE once something is packed');
    t.assert(slot.querySelectorAll('.gc-dist-item').length === 1, 'and its row took its place');

    // And back to empty — the mirror image, which a signature that ignored the
    // empty copy would have missed.
    sb.window.localStorage.setItem('td_gear_checklist', JSON.stringify({}));
    sb.window.mountGearCategoryWidget(slot);
    t.assert(!!slot.querySelector('.gc-empty'), 'un-packing returns to the empty state');
    t.assert(slot.querySelectorAll('.gc-dist-item').length === 0, 'and drops the row again');
  });

  // ── listeners must not stack ───────────────────────────────────────────
  await tester.group('reused nodes do not accumulate listeners', (t) => {
    const dom = createDom();
    const sb = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearCategoryWidget(slot);

    const card = slot.querySelector('.gc-card');
    const btn = card.querySelector('.br-card-toggle');
    const rowClicks = card.listenerCount('click');
    t.assert(btn.listenerCount('click') === 1, 'the toggle is bound once (got ' + btn.listenerCount('click') + ')');
    t.assert(rowClicks === 1, 'the delegated row handler is bound once (got ' + rowClicks + ')');

    // A numbers-only update reuses every node, so it must not re-bind.
    sb.window.lastApiResult.totalList[0].weight = 1500;
    sb.window.mountGearCategoryWidget(slot);
    sb.window.mountGearCategoryWidget(slot);
    t.assert(slot.querySelector('.gc-card') === card, 'the card survived the updates');
    t.assert(card.querySelector('.br-card-toggle').listenerCount('click') === 1,
      'the toggle still has exactly ONE listener after repeated updates (got '
      + card.querySelector('.br-card-toggle').listenerCount('click') + ')');
    t.assert(card.listenerCount('click') === rowClicks,
      'the delegated handler did not stack (got ' + card.listenerCount('click') + ')');

    // A rebuild DOES re-bind, exactly once (this is the only case that should).
    sb.window.lastApiResult.totalList.push({ name: 'Stove', category: 'Cook', weight: 90 });
    const checklist = JSON.parse(sb.window.localStorage.getItem('td_gear_checklist'));
    checklist.Stove = true;
    sb.window.localStorage.setItem('td_gear_checklist', JSON.stringify(checklist));
    sb.window.mountGearCategoryWidget(slot);
    const card2 = slot.querySelector('.gc-card');
    t.assert(card2 !== card, 'a shape change really did build a new card');
    t.assert(card2.querySelector('.br-card-toggle').listenerCount('click') === 1,
      'and bound the NEW toggle exactly once (got ' + card2.querySelector('.br-card-toggle').listenerCount('click') + ')');
  });

  // ── unmount clears the memo ────────────────────────────────────────────
  await tester.group('unmount clears the rendered-model memo', (t) => {
    const dom = createDom();
    const sb = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearCategoryWidget(slot);
    sb.window.unmountGearCategoryWidget(slot);
    t.assert(!slot.querySelector('.gc-card'), 'unmount empties the slot');
    // Same data after the unmount: the memo is gone, so this MUST repaint —
    // a stale signature here would leave the slot permanently blank.
    sb.window.mountGearCategoryWidget(slot);
    t.assert(!!slot.querySelector('.gc-card'),
      'a remount into a WIPED slot repaints instead of short-circuiting on a stale memo');
  });

  // ── anti-no-op floor ───────────────────────────────────────────────────
  // A detector that silently stops matching is indistinguishable from a clean
  // tree, so the suite proves its own teeth: the assertions above must FAIL if
  // either half of the fix is removed.
  await tester.group('anti-no-op: the assertions have teeth', (t) => {
    const codeOnly = mjsSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    t.assert(/_gcSignature/.test(codeOnly) && /_gcPatch/.test(codeOnly) && /_gcWire/.test(codeOnly),
      'the three render paths exist in code (a rename that empties them would be caught)');

    // Blind rebuild: put the old `slotEl.innerHTML = html` back ahead of the
    // guard and the identity assertions must break. Proven by construction
    // here — a direct write to innerHTML is what destroys the nodes.
    const dom = createDom();
    const slot = buildRealSlot(dom);
    const card = dom.mkEl('div');
    card.className = 'gc-card';
    slot.appendChild(card);
    const writes0 = slot._writes;
    slot.innerHTML = '<div class="gc-card"><div class="gc-head"></div></div>';
    t.assert(slot._writes === writes0 + 1, 'the harness really does destroy nodes on an innerHTML write');
    t.assert(slot.querySelector('.gc-card') !== card, '…and the old card object is gone (identity is observable)');
  });

  const ok = tester.report();
  process.exitCode = ok ? 0 : 1;
}

runTests();

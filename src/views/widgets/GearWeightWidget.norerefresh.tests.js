/**
 * GearWeightWidget.norerefresh.tests.js — the Weight Breakdown must not blink on update.
 * =====================================================================================
 *
 * User report, verbatim: the Gear Checklist panel "got several widgets ... when I
 * change something in 1, the other widget need[s] to fully refresh so there[’]s
 * lots of blinking".
 *
 * WHY THIS SUITE NEEDS A REAL DOM
 * -------------------------------
 * Every other assertion about this widget can be made against a string, and for
 * years they were: GearWeightWidget.tests.js stores `innerHTML` as a string and
 * answers `querySelector()` with `null`. That harness CANNOT see this bug,
 * because the two renders produce byte-identical markup. The damage is not in
 * the string — the damage is that the string was ASSIGNED AGAIN, and assigning
 * `slotEl.innerHTML` destroys every node under it and builds new ones. A string
 * comparison is blind to that by construction: identical text, different
 * objects. The hero’s pack `<img>` reloads, the collapse state and hover state
 * reset, and the panel’s right column visibly refills on every checklist tick.
 *
 * So this suite drives a MINIMAL REAL DOM (real elements, real parent/child
 * wiring, real `querySelector`/`querySelectorAll`, real identity, a real
 * `innerHTML` setter that wipes and reparses) and asserts on OBJECT IDENTITY.
 * That is the only level at which “the card blinked” is even expressible.
 *
 * The contract, three tiers, cheapest first:
 *   1. unchanged model + live card → return; not one node is touched.
 *   2. same shape, new numbers      → write the numbers into the live nodes.
 *   3. different shape              → build (badge/note/packed-pack/empty state
 *                                     came or went).
 *
 * Tiers 1 and 2 are proven by IDENTITY (the same object is still there
 * afterwards), not by markup comparison.
 *
 * Run:  node src/views/widgets/GearWeightWidget.norerefresh.tests.js
 * ========================================================================== */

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
const mjsSrc = readSrc(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'));
const coreSrc = readSrc(path.join(WIDGET_DIR, 'GearPackCore.mjs'));
const renderSrc = readSrc(path.join(WIDGET_DIR, 'GearPackRender.mjs'));
const gearLogicSrc = readSrc(path.join(WIDGET_DIR, '..', '..', 'services', 'GearLogicCore.mjs'));
const cardToggleSrc = readSrc(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'card-toggle.mjs'));

// ─── the minimal DOM ──────────────────────────────────────────────────────
// Real elements with a parentNode, a real tree walk for querySelector, and a
// stable `_nid` so identity is assertable. `style` records plain-property and
// setProperty writes, because the patch path moves bar widths through it.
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
    return new Proxy(style, {
      get(t, k) { if (k in t) return t[k]; return props[k] === undefined ? '' : props[k]; },
      set(t, k, v) { if (k in t) { t[k] = v; return true; } props[k] = String(v); return true; },
    });
  }

  // Entities are DECODED, as a real HTML parser does — the widget emits `&#9650;`
  // and `&#10003;` inside the UL badge, and a harness that kept them raw would
  // make every assertion about the badge’s text quietly wrong.
  function decode(s) {
    return String(s)
      .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  /**
   * A narrow HTML→tree parser for the markup THIS widget emits.
   * Bare attributes (`data-gw-pack-all` with no value) are real in this widget’s
   * output and in browsers, so the attribute scan must tolerate them — a parser
   * that only accepts `name="value"` silently drops the button and would make
   * every footer assertion vacuous.
   */
  function parseInto(root, html) {
    const stack = [root];
    const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s>/]+(?:\s*=\s*"[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      if (m[5] !== undefined) {
        const t = String(m[5]);
        if (t.length) stack[stack.length - 1]._ownText += decode(t);
        continue;
      }
      if (m[1] === '/') { if (stack.length > 1) stack.pop(); continue; }
      const el = mkEl(m[2]);
      const attrRe = /([^\s=/]+)(?:\s*=\s*"([^"]*)")?/g;
      let a;
      while ((a = attrRe.exec(m[3] || '')) !== null) {
        const name = a[1];
        const value = a[2] === undefined ? '' : decode(a[2]);
        if (name === 'class') el.className = value;
        else if (name === 'style') {
          value.split(';').forEach((decl) => {
            const i = decl.indexOf(':');
            if (i === -1) return;
            el.style[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
          });
        } else el._attrs[name] = value;
      }
      stack[stack.length - 1].appendChild(el);
      if (m[4] !== '/') stack.push(el);
    }
  }

  function matches(el, sel) {
    return String(sel).split(',').some((part) => {
      let rest = part.trim();
      if (!rest) return false;
      let ok = true;
      const tagMatch = /^[a-zA-Z][\w-]*/.exec(rest);
      if (tagMatch) {
        if (el.tagName !== tagMatch[0].toUpperCase()) ok = false;
        rest = rest.slice(tagMatch[0].length);
      }
      rest = rest.replace(/\.([\w-]+)/g, (mm, c) => {
        if (String(el.className).split(/\s+/).indexOf(c) === -1) ok = false;
        return '';
      });
      rest = rest.replace(/\[([\w:-]+)(?:="([^"]*)")?\]/g, (mm, name, value) => {
        const has = name === 'class'
          ? !!el.className
          : Object.prototype.hasOwnProperty.call(el._attrs, name);
        const actual = name === 'class' ? el.className : el._attrs[name];
        if (!has) ok = false;
        else if (value !== undefined && String(actual) !== String(value)) ok = false;
        return '';
      });
      if (rest.trim()) return false; // unsupported syntax → no match
      return ok;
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
      _ownText: '',
      _html: '',
      get textContent() {
        if (!this.children.length) return this._ownText;
        let s = this._ownText;
        this.children.forEach((c) => { s += c.textContent; });
        return s;
      },
      set textContent(v) {
        this._ownText = String(v);
        if (this.children.length) { this.children.length = 0; this.childNodes.length = 0; }
      },
      // A REAL innerHTML: assigning it destroys the subtree and reparses. This
      // is the property the whole suite exists to measure.
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v);
        this.children.length = 0;
        this.childNodes.length = 0;
        this._ownText = '';
        parseInto(this, this._html);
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
      removeAttribute(k) { delete this._attrs[k]; },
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
      matches(sel) { return matches(this, sel); },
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
    };
    return el;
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
  return { document, mkEl, root: documentEl };
}

/**
 * A slot backed by the real DOM above, with a COUNTED `innerHTML` setter —
 * "the card blinked" is measured as "this slot’s markup was assigned again".
 */
function buildRealSlot(dom) {
  const slot = dom.mkEl('div');
  const desc = Object.getOwnPropertyDescriptor(slot, 'innerHTML');
  slot._writes = 0;
  Object.defineProperty(slot, 'innerHTML', {
    get() { return desc.get.call(slot); },
    set(v) { slot._writes++; desc.set.call(slot, v); },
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
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(renderSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(gearLogicSrc), sb); } catch (e) { /* best-effort */ }
  vm.runInContext(stripEsm(mjsSrc), sb);
  return { sb, storage };
}

/**
 * A pack in which the FIRST item is a real Backpack. That matters: the hero
 * picks the first PACKED carry item, so keeping the backpack first and always
 * packed means “pack one more thing” (tier 2) moves the numbers without moving
 * which pack the hero names — which is exactly the case the old code rebuilt
 * the card for.
 */
function packOf() {
  const totalList = [
    { name: 'Kestrel 28', category: 'Backpack', weight: 1100, weightType: 'carry', isBackpack: true },
    { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
    { name: 'Ridgeline', category: 'Shelter', weight: 1500, weightType: 'carry' },
    { name: 'Puffy Jacket', category: 'Clothing', weight: 450, weightType: 'worn' },
  ];
  return { lastApiResult: { totalList }, storage: { td_gear_checklist: JSON.stringify({ 'Kestrel 28': true, Tent: true, 'Puffy Jacket': true }) } };
}

async function runTests() {
  const tester = new SimpleTester();

  // ── Tier 1 ────────────────────────────────────────────────────────────────
  await tester.group('tier 1 — an update that changes NOTHING touches no node', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearWeightWidget(slot);

    const card1 = slot.querySelector('.gw-card');
    const num1 = slot.querySelector('.gw-bpw-num');
    const bars1 = slot.querySelectorAll('.gw-wbar');
    const writesAfterFirst = slot._writes;
    t.assert(!!card1, 'the first build paints the card');
    t.assert(bars1.length === 3, 'the first build paints the three weight bars (got ' + bars1.length + ')');
    t.assert(writesAfterFirst === 1, 'the first build is the only write (got ' + writesAfterFirst + ')');

    // The realistic repeat: the Edit Pack modal’s companion refresh, the side
    // stack refresh and the AT side panel all call this on every checklist tick,
    // weight edit, worn toggle, confirm and mode switch — most of which do not
    // move this card’s numbers at all.
    sb.window.mountGearWeightWidget(slot);
    sb.window.mountGearWeightWidget(slot);

    t.assert(slot._writes === writesAfterFirst,
      'repeat updates write NO markup at all (writes: ' + writesAfterFirst + ' → ' + slot._writes + ')');
    t.assert(slot.querySelector('.gw-card') === card1,
      'the .gw-card NODE SURVIVES — the hero <img> does not reload and the collapse state is not reset');
    t.assert(slot.querySelector('.gw-bpw-num') === num1, 'the BPW number is the same object');
    t.assert(slot.querySelectorAll('.gw-wbar')[0] === bars1[0], 'the bar segments are the same objects');
  });

  // ── Tier 2 ────────────────────────────────────────────────────────────────
  await tester.group('tier 2 — new NUMBERS patch the live nodes (no rebuild)', (t) => {
    const dom = createDom();
    const pack = packOf();
    const { sb } = buildSandbox(dom, pack);
    const slot = buildRealSlot(dom);
    sb.window.mountGearWeightWidget(slot);

    const card1 = slot.querySelector('.gw-card');
    const num1 = slot.querySelector('.gw-bpw-num');
    const status1 = slot.querySelector('.gw-pp-status');
    const baseBar1 = slot.querySelectorAll('.gw-wbar')[0].querySelector('.gw-wbar-val');
    const packAll1 = slot.querySelector('[data-gw-pack-all]');
    const writesAfterFirst = slot._writes;
    const numBefore = num1.textContent;
    const baseBefore = baseBar1.textContent;
    t.assert(/2\.30/.test(numBefore), 'precondition: the hero reads the packed base weight (got ' + numBefore + ')');

    // The pack the user actually changes: one more item is ticked. Everything
    // about the card’s SHAPE is identical; only the figures move.
    vm.runInContext('gearPackChecklistMutation("set", { name: "Ridgeline", packed: true })', sb);
    sb.window.mountGearWeightWidget(slot);

    t.assert(slot._writes === writesAfterFirst,
      'a numbers-only update writes NO markup (writes: ' + writesAfterFirst + ' → ' + slot._writes + ')');
    t.assert(slot.querySelector('.gw-card') === card1,
      'the card element survives the update — this is the blink the user reported');
    t.assert(slot.querySelector('.gw-bpw-num') === num1, 'the hero number is patched in place, not replaced');
    t.assert(slot.querySelector('.gw-pp-status') === status1, 'the progress row is patched in place');
    t.assert(slot.querySelector('[data-gw-pack-all]') === packAll1,
      'the Pack All button is the same node — its handler is not re-wired');
    t.assert(packAll1.listenerCount('click') === 1,
      'and it carries exactly ONE click listener after the update (got ' + packAll1.listenerCount('click') + ')');
    t.assert(num1.textContent !== numBefore,
      'the hero number actually moved (got ' + numBefore + ' → ' + num1.textContent + ')');
    t.assert(baseBar1.textContent !== baseBefore
      && /3[.,]?80 kg|3[.,]?800 g/.test(baseBar1.textContent),
      'the Packable Base bar states the new total (got ' + baseBefore + ' → ' + baseBar1.textContent + ')');
    t.assert(/of 4 Packed/.test(status1.textContent),
      'the progress row states the new fraction (got ' + status1.textContent + ')');
  });

  await tester.group('tier 2 — a collapsed card STAYS collapsed across a patch', (t) => {
    const dom = createDom();
    const pack = packOf();
    // The user collapsed the card: its own key, own owner (js/card-toggle.mjs).
    pack.storage.td_gw_weight_card_expanded = '0';
    const { sb } = buildSandbox(dom, pack);
    const slot = buildRealSlot(dom);
    sb.window.mountGearWeightWidget(slot);

    const card1 = slot.querySelector('.gw-card');
    const hero1 = slot.querySelector('.gw-bpw-hero');
    t.assert(hero1.style.display === 'none',
      'precondition: the collapsed card hides the body it does not keep (got "' + hero1.style.display + '")');

    vm.runInContext('gearPackChecklistMutation("set", { name: "Ridgeline", packed: true })', sb);
    sb.window.mountGearWeightWidget(slot);

    t.assert(slot.querySelector('.gw-card') === card1 && slot.querySelector('.gw-bpw-hero') === hero1,
      'the patch keeps the very same nodes');
    t.assert(hero1.style.display === 'none',
      'and the card is still collapsed — a patch may never spring the card open (got "' + hero1.style.display + '")');
  });

  // ── Tier 3 ────────────────────────────────────────────────────────────────
  await tester.group('tier 3 — a SHAPE change rebuilds (the empty state comes and goes)', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearWeightWidget(slot);

    const card1 = slot.querySelector('.gw-card');
    const writesAfterFirst = slot._writes;
    t.assert(!slot.querySelector('.gw-bpw-badge'),
      'precondition: no status pill — the note is the one statement');
    t.assert(!!slot.querySelector('.gw-bpw-note'), 'precondition: and it carries the target delta');
    t.assert(!!slot.querySelector('[data-gw-bpw-pack]'), 'precondition: and the packed-backpack meta strip');

    // Unpacking everything removes the badge, the note AND the pack meta — the
    // node set is genuinely different, so this is a build, not an edit.
    vm.runInContext('gearPackChecklistMutation("unpackAll", {})', sb);
    sb.window.mountGearWeightWidget(slot);

    t.assert(slot._writes === writesAfterFirst + 1,
      'the shape change IS a build (writes: ' + writesAfterFirst + ' → ' + slot._writes + ')');
    t.assert(slot.querySelector('.gw-card') !== card1, 'a genuinely new card is painted');
    t.assert(!slot.querySelector('.gw-bpw-badge'),
      'no status pill appears for an empty pack (it was removed as a duplicate)');
    t.assert(!slot.querySelector('.gw-bpw-note'), 'the delta note is gone with it');
    t.assert(!slot.querySelector('[data-gw-bpw-pack]'), 'and so is the packed-backpack strip');
    t.assert(!!slot.querySelector('.gw-card'), 'the card itself is still there — an empty pack is a state, not a removal');
  });

  // ── The guard must not be fooled by a non-DOM slot ────────────────────────
  await tester.group('a stub slot never takes the cheap paths (the guard asks the DOM)', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearWeightWidget(slot);
    const writesAfterFirst = slot._writes;

    // A slot that answers querySelector with something that cannot be patched
    // (no querySelectorAll). Repeating the mount must still paint, or a cached
    // signature would silently skip the only render this slot can get.
    const realQs = slot.querySelector.bind(slot);
    slot.querySelector = (sel) => (sel === '.gw-card' ? { querySelector: () => null } : realQs(sel));
    vm.runInContext('gearPackChecklistMutation("set", { name: "Ridgeline", packed: true })', sb);
    sb.window.mountGearWeightWidget(slot);
    t.assert(slot._writes === writesAfterFirst + 1,
      'a card that cannot be patched is rebuilt rather than skipped (writes: ' + writesAfterFirst + ' → ' + slot._writes + ')');
  });

  await tester.group('unmount drops the memo so a remount always paints', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, packOf());
    const slot = buildRealSlot(dom);
    sb.window.mountGearWeightWidget(slot);
    sb.window.unmountGearWeightWidget(slot);
    t.assert(slot.innerHTML === '', 'unmount empties the slot');
    const writesAfterUnmount = slot._writes;
    sb.window.mountGearWeightWidget(slot);
    t.assert(slot._writes === writesAfterUnmount + 1,
      'a remount into a wiped slot paints instead of trusting a stale signature (writes: '
        + writesAfterUnmount + ' → ' + slot._writes + ')');
    t.assert(!!slot.querySelector('.gw-card'), 'and the card is back');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
